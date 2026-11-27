import { BookOpen, CalendarClock, ChartNoAxesColumn, CloudOff, Columns3, Lightbulb, Settings } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  getAiConfig,
  getInbox,
  getUniverse,
  isShowingCache,
  listUniverses,
  listIdeas,
  READ_TIMEOUT_MS,
  subscribeOffline,
  suggestConceptsWithAi,
  updateIdea,
} from './api'
import type { EntryResult, Idea, Universe, UniverseSummary } from './api'
import { ComparePanel } from './components/ComparePanel'
import type { CompareSource } from './components/ComparePanel'
import { Composer } from './components/Composer'
import { GraphView } from './components/GraphView'
import type { IdeaSeed, ImportSeed } from './components/Composer'
import { IdeasPanel } from './components/IdeasPanel'
import { ReviewPanel } from './components/ReviewPanel'
import { SettingsPanel } from './components/SettingsPanel'
import { StarPanel } from './components/StarPanel'
import { TimelinePanel } from './components/TimelinePanel'
import { UniverseCardPanel } from './components/UniverseCardPanel'
import { UniverseEntryPanel } from './components/UniverseEntryPanel'
import { UniversePanel } from './components/UniversePanel'
import { saveInboxCache } from './inbox'
import { RELAYED_MESSAGE, flushOutbox, queuedMessage, useOutbox } from './outbox'
import { readSharedText, stripShareParams } from './shareTarget'
import { prefetchStar } from './starCache'
import { MINE, readUniverseId, saveUniverseId, universeGraph } from './universe'

type ServerStatus = 'checking' | 'online' | 'offline'

// 匯入的宇宙的圖例：顏色沿用我的宇宙那一套
const UNIVERSE_LEGEND = [
  { key: '' as const, label: '模式' },
  { key: 'lit' as const, label: '使用方式' },
  { key: 'warn' as const, label: '反例' },
]
type Toast = { id: number; message: string; error: boolean }

const STATUS_LABEL: Record<ServerStatus, string> = {
  checking: '連線中',
  online: '已連線',
  offline: '後端未連線',
}

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [ideasOpen, setIdeasOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [aiEnabled, setAiEnabled] = useState(false)
  const [seed, setSeed] = useState<IdeaSeed | null>(null)
  const [importSeed, setImportSeed] = useState<ImportSeed | null>(null)
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [status, setStatus] = useState<ServerStatus>('checking')
  const [refreshKey, setRefreshKey] = useState(0)
  const [starId, setStarId] = useState<string | null>(null)
  // 正在並排對比相似事件的那件事
  const [compare, setCompare] = useState<CompareSource | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<number>(undefined)
  // 多宇宙：我的宇宙（可以記錄）與匯入的唯讀宇宙（例如推理手冊）
  const [universes, setUniverses] = useState<UniverseSummary[]>([])
  const [universeId, setUniverseId] = useState(readUniverseId)
  const [universe, setUniverse] = useState<Universe | null>(null)
  const [universeError, setUniverseError] = useState('')
  const [entryId, setEntryId] = useState<string | null>(null)
  const [cardId, setCardId] = useState<string | null>(null)
  const [indexOpen, setIndexOpen] = useState(false)
  const inUniverse = universeId !== MINE

  // 啟動時、回到前景、網路恢復時，以及每 60 秒檢查一次後端
  useEffect(() => {
    const check = () => {
      fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
        .then((res) => setStatus(res.ok ? 'online' : 'offline'))
        .catch(() => setStatus('offline'))
    }
    check()
    const timer = window.setInterval(check, 60_000)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', check)
    }
  }, [])

  // 連不到電腦時畫面上是 service worker 的快取資料，只能看不能改
  const showingCache = useSyncExternalStore(subscribeOffline, isShowingCache)

  // 電腦關機時問不到伺服器，所以連得上時先把手機收件匣的網址與 PUT_TOKEN 記在這台裝置
  useEffect(() => {
    if (status !== 'online') return
    getInbox()
      .then((info) => saveInboxCache(info.url, info.putToken))
      .catch(() => {})
  }, [status])

  const reloadIdeas = useCallback(async () => {
    try {
      setIdeas(await listIdeas())
    } catch {
      // 同上
    }
  }, [])

  useEffect(() => {
    void reloadIdeas()
  }, [reloadIdeas])

  const reloadAiConfig = useCallback(async () => {
    try {
      const config = await getAiConfig()
      setAiEnabled(config.provider !== 'none')
    } catch {
      // 後端未連線時保留目前設定
    }
  }, [])

  useEffect(() => {
    void reloadAiConfig()
  }, [reloadAiConfig])

  // 連得上時取得匯入的宇宙清單；記住的宇宙已經不在了就回到我的宇宙
  useEffect(() => {
    if (status !== 'online') return
    listUniverses()
      .then((list) => {
        setUniverses(list)
        setUniverseId((id) => (id === MINE || list.some((item) => item.id === id) ? id : MINE))
      })
      .catch(() => {})
  }, [status])

  useEffect(() => {
    setUniverse(null)
    setUniverseError('')
    if (universeId === MINE) return
    let ignore = false
    getUniverse(universeId)
      .then((data) => !ignore && setUniverse(data))
      .catch((err) => !ignore && setUniverseError(err instanceof Error ? err.message : '無法載入這個宇宙'))
    return () => {
      ignore = true
    }
  }, [universeId])

  const universeData = useMemo(() => (universe ? universeGraph(universe) : undefined), [universe])

  const switchUniverse = (id: string) => {
    saveUniverseId(id)
    setUniverseId(id)
    setEntryId(null)
    setCardId(null)
    setIndexOpen(false)
    setTimelineOpen(false)
    setIdeasOpen(false)
    setSettingsOpen(false)
    setReviewOpen(false)
    setCompare(null)
    setStarId(null)
  }
  const openEntry = useCallback((id: string) => {
    setIndexOpen(false)
    setSettingsOpen(false)
    setCardId(null)
    setEntryId(id)
  }, [])
  const closeEntry = useCallback(() => setEntryId(null), [])
  const closeCard = useCallback(() => setCardId(null), [])
  const closeIndex = useCallback(() => setIndexOpen(false), [])

  // 每次打開收件匣都重抓一次，常駐的 PWA 才不會看到舊資料
  useEffect(() => {
    if (ideasOpen) void reloadIdeas()
  }, [ideasOpen, reloadIdeas])

  // PWA 捷徑 /?panel=ideas：開啟收件匣後把參數從網址拿掉
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('panel') !== 'ideas') return
    setIdeasOpen(true)
    url.searchParams.delete('panel')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [])

  // PWA 分享目標（Android 從別的 App 分享文字過來）/?share=1&title&text&url：
  // 在輸入框打開「匯入 AI 對話」並帶入分享的文字，再把參數從網址拿掉
  useEffect(() => {
    const shared = readSharedText(window.location.search)
    if (shared === null) return
    if (shared !== '') setImportSeed({ key: Date.now(), text: shared })
    const url = new URL(window.location.href)
    window.history.replaceState(null, '', url.pathname + stripShareParams(url.search) + url.hash)
  }, [])

  const openPanel = (panel: 'ideas' | 'settings' | 'review' | 'timeline') => {
    setTimelineOpen(panel === 'timeline')
    setIdeasOpen(panel === 'ideas')
    setSettingsOpen(panel === 'settings')
    setReviewOpen(panel === 'review')
    setStarId(null)
    setEntryId(null)
    setIndexOpen(false)
  }
  // 只用到 setState，所以參照固定：關聯圖（memo）不會因為開關面板而重繪
  const openStar = useCallback((id: string) => {
    prefetchStar(id) // 面板一掛上就接手，不必等面板繪出來才開始抓
    setTimelineOpen(false)
    setIdeasOpen(false)
    setSettingsOpen(false)
    setReviewOpen(false)
    setCompare(null)
    setStarId(id)
  }, [])
  const closeReview = useCallback(() => setReviewOpen(false), [])
  const closeTimeline = useCallback(() => setTimelineOpen(false), [])

  const closeIdeas = useCallback(() => setIdeasOpen(false), [])

  const notify = useCallback((message: string, error = false) => {
    window.clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), message, error })
    toastTimer.current = window.setTimeout(() => setToast(null), 3000)
  }, [])

  // 一則或同一主題的多則想法整理成一筆紀錄後，全部標為完成
  const onIdeaDone = async (ideaIds: string[]) => {
    try {
      for (const id of ideaIds) await updateIdea(id, { done: true })
      await reloadIdeas()
      setSeed((current) => (current?.ids.some((id) => ideaIds.includes(id)) ? null : current))
    } catch (err) {
      notify(err instanceof Error ? err.message : '紀錄已儲存，但想法無法標為完成', true)
    }
  }

  const refreshStars = useCallback(() => setRefreshKey((key) => key + 1), [])

  const queue = useOutbox()

  // 把離線時暫存的資料依序送出；manual 代表使用者按了按鈕，仍然連不上時要給回饋
  const flush = useCallback(
    async (manual = false) => {
      const { sent, rejected, stopped, relayed } = await flushOutbox()
      // 送得出去就代表連得上，狀態燈不必等下一次檢查
      if (sent > 0) setStatus('online')
      else if (stopped) setStatus('offline')
      if (sent > 0) {
        refreshStars()
        void reloadIdeas()
      }
      if (rejected.length > 0) {
        const failed = `有一筆暫存資料無法送出：${rejected[0]}`
        notify(sent > 0 ? `已送出 ${sent} 筆暫存資料；${failed}` : failed, true)
      } else if (sent > 0) {
        notify(`已送出 ${sent} 筆暫存資料`)
      } else if (relayed) {
        notify(RELAYED_MESSAGE)
      } else if (manual && stopped) {
        notify('還是連不到電腦，稍後會再自動重試', true)
      }
    },
    [notify, refreshStars, reloadIdeas],
  )

  // 開啟 App、網路恢復、回到前景時送出；還有暫存資料時每 30 秒再試一次
  useEffect(() => {
    const onOnline = () => void flush()
    const onVisible = () => document.visibilityState === 'visible' && void flush()
    void flush()
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [flush])

  const hasQueue = queue.length > 0
  const relayedCount = queue.filter((item) => item.relayedAt).length
  const queueLabel = `${queue.length} 筆待送出${relayedCount > 0 ? `（其中 ${relayedCount} 筆已送到雲端收件匣）` : ''}，點一下重試`
  useEffect(() => {
    if (!hasQueue) return
    const timer = window.setInterval(() => void flush(), 30_000)
    return () => window.clearInterval(timer)
  }, [hasQueue, flush])

  const onSaved = ({ star, isNewStar, duplicate }: EntryResult) => {
    notify(isNewStar ? `已記下新的事件「${star.topic}」` : `已記到「${star.topic}」`)
    refreshStars()
    // 請 AI 標上概念，讓這件事在關聯圖上和相似的事連起來；失敗一律安靜，之後可以手動加
    if (aiEnabled && !duplicate) {
      suggestConceptsWithAi(star.id)
        .then(refreshStars)
        .catch(() => {})
    }
    // 這次連得上，順便把先前暫存的資料送出
    if (hasQueue) void flush()
  }

  // 還原或匯入之後，所有資料都換了，全部重抓
  const onDataReplaced = (message: string) => {
    void reloadIdeas()
    void reloadAiConfig()
    refreshStars()
    notify(message)
  }

  const closeStar = useCallback(() => setStarId(null), [])
  const closeCompare = useCallback(() => setCompare(null), [])
  const compareStar = useCallback((id: string) => setCompare({ starId: id }), [])
  const compareConcept = useCallback((id: string) => setCompare({ conceptId: id }), [])

  const openIdeaCount = ideas.filter((idea) => idea.doneAt === null).length

  return (
    <div className="app">
      {!inUniverse && (
        <GraphView key={MINE} refreshKey={refreshKey} selectedStarId={starId} onOpenStar={openStar} onCompareConcept={compareConcept} />
      )}
      {inUniverse && universeData && (
        <GraphView key={universeId} refreshKey={0} selectedStarId={entryId} onOpenStar={openEntry} data={universeData} legend={UNIVERSE_LEGEND} spread={1.6} />
      )}
      {inUniverse && !universeData && <p className="graph__empty">{universeError || '載入宇宙中…'}</p>}

      <header className="topbar">
        <span className="brand">StarBrain</span>
        <span className={`status status--${status}`} title={STATUS_LABEL[status]} aria-label={STATUS_LABEL[status]} />
        {(universes.length > 0 || inUniverse) && (
          <select className="topbar__universe" aria-label="切換宇宙" value={universeId} onChange={(e) => switchUniverse(e.target.value)}>
            <option value={MINE}>我的宇宙</option>
            {universes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
            {inUniverse && !universes.some((item) => item.id === universeId) && <option value={universeId}>{universe?.title ?? universeId}</option>}
          </select>
        )}
        {showingCache && <span className="topbar__offline">離線（唯讀）</span>}
        {hasQueue && (
          <span className="topbar__outbox">
            <button
              className="icon-button"
              aria-label={queueLabel}
              title={queueLabel}
              onClick={() => void flush(true)}
            >
              <CloudOff size={20} />
            </button>
            <span className="badge">{queue.length > 99 ? '99+' : queue.length}</span>
          </span>
        )}
        {inUniverse && (
          <button className="icon-button" aria-label="目錄" title="目錄" disabled={!universe} onClick={() => setIndexOpen(true)}>
            <BookOpen size={20} />
          </button>
        )}
        {!inUniverse && (
          <>
            <span className="topbar__ideas">
              <button className="icon-button" aria-label="想法收件匣" onClick={() => openPanel('ideas')}>
                <Lightbulb size={20} />
              </button>
              {openIdeaCount > 0 && <span className="badge">{openIdeaCount > 99 ? '99+' : openIdeaCount}</span>}
            </span>
            <button className="icon-button" aria-label="時間線" onClick={() => openPanel('timeline')}>
              <CalendarClock size={20} />
            </button>
            <button className="icon-button" aria-label="思維決策比較" title="思維決策比較" onClick={() => setCompare({})}>
              <Columns3 size={20} />
            </button>
            <button className="icon-button" aria-label="回顧" onClick={() => openPanel('review')}>
              <ChartNoAxesColumn size={20} />
            </button>
          </>
        )}
        <button className="icon-button" aria-label="設定" onClick={() => openPanel('settings')}>
          <Settings size={20} />
        </button>
      </header>

      {toast && (
        <div key={toast.id} className={toast.error ? 'toast toast--error' : 'toast'} role="status">
          {toast.message}
        </div>
      )}

      {universe && indexOpen && <UniversePanel universe={universe} onClose={closeIndex} onOpenEntry={openEntry} />}
      {universe && entryId && (
        <UniverseEntryPanel universe={universe} entryId={entryId} onClose={closeEntry} onOpenEntry={openEntry} onOpenCard={setCardId} />
      )}
      {universe && cardId && (
        <UniverseCardPanel
          universeId={universe.id}
          cardId={cardId}
          cardMarker={universe.notes.markers.find((item) => item.mark === '【卡】')?.meaning}
          onClose={closeCard}
        />
      )}

      {!inUniverse && (
        <Composer
          aiEnabled={aiEnabled}
          onOpenSettings={() => openPanel('settings')}
          seed={seed}
          importSeed={importSeed}
          onIdeaDone={onIdeaDone}
          onIdeaSaved={(queued) => {
            notify(queued ? queuedMessage() : '靈感已存下')
            if (!queued) void reloadIdeas()
          }}
          onSaved={onSaved}
          onQueued={() => notify(queuedMessage())}
          onError={(message) => notify(message, true)}
        />
      )}

      <IdeasPanel
        open={ideasOpen}
        onClose={closeIdeas}
        ideas={ideas}
        onIdeasChanged={reloadIdeas}
        aiEnabled={aiEnabled}
        onOrganize={(items) => {
          setSeed({ key: Date.now(), ids: items.map((idea) => idea.id), text: items.map((idea) => idea.text).join('\n') })
          setIdeasOpen(false)
          setSettingsOpen(false)
          setStarId(null)
        }}
      />

      <TimelinePanel open={timelineOpen} onClose={closeTimeline} onOpenStar={openStar} refreshKey={refreshKey} />

      <ReviewPanel open={reviewOpen} onClose={closeReview} onOpenStar={openStar} refreshKey={refreshKey} aiEnabled={aiEnabled} />


      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onAiChanged={reloadAiConfig}
        onDataReplaced={onDataReplaced}
      />

      {starId && (
        <StarPanel
          key={starId}
          starId={starId}
          onClose={closeStar}
          onChanged={refreshStars}
          onCompare={compareStar}
          onOpenStar={openStar}
        />
      )}

      {compare && (
        <ComparePanel
          source={compare}
          onClose={closeCompare}
          onOpenStar={openStar}
          aiEnabled={aiEnabled}
          onIdeaSaved={() => {
            notify('靈感已存下')
            void reloadIdeas()
          }}
        />
      )}
    </div>
  )
}
