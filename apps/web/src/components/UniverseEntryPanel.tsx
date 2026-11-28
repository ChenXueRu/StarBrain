import { ArrowLeft, Bookmark, ChevronDown, ChevronLeft, ChevronRight, Lightbulb, Maximize2, Minimize2, X, Zap } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Universe } from '../api'
import {
  DISCLAIMER,
  KIND_NAME,
  compactEntryBody,
  extractHowToUse,
  readBoolPref,
  saveBoolPref,
  universeTopics,
} from '../universe'
import { UniverseText } from './UniverseText'

const QUICK_KEY = 'starbrain.universeQuick'
const WIDE_KEY = 'starbrain.universeWide'

type Props = {
  universe: Universe
  entryId: string
  canGoBack: boolean
  isBookmarked: boolean
  onBack: () => void
  onToggleBookmark: (entryId: string) => void
  onMarkRead: (entryId: string) => void
  onSaveIdea: (text: string) => Promise<void>
  onClose: () => void
  onOpenEntry: (id: string, pushHistory?: boolean) => void
  onOpenCard: (id: string) => void
}

// 手冊的一條：支援速讀／全文切換、補充折疊（收合仍顯示「怎麼用」）、寬版閱讀、同主題上下條翻頁、返回上一條、收藏與存到靈感
export function UniverseEntryPanel({
  universe,
  entryId,
  canGoBack,
  isBookmarked,
  onBack,
  onToggleBookmark,
  onMarkRead,
  onSaveIdea,
  onClose,
  onOpenEntry,
  onOpenCard,
}: Props) {
  const [quick, setQuick] = useState(() => readBoolPref(QUICK_KEY, false))
  const [wide, setWide] = useState(() => readBoolPref(WIDE_KEY, false))
  const [openSupps, setOpenSupps] = useState<Set<number>>(() => new Set())
  const [savingIdea, setSavingIdea] = useState(false)
  const [ideaSaved, setIdeaSaved] = useState(false)

  const entry = universe.entries.find((item) => item.id === entryId)
  const markers = useMemo(() => new Map(universe.notes.markers.map((item) => [item.mark, item.meaning])), [universe])
  const entryIds = useMemo(() => new Set(universe.entries.map((item) => item.id)), [universe])
  const topics = useMemo(() => universeTopics(universe), [universe])
  const cardMarker = markers.get('【卡】')

  // 找出此條目所屬的主題，用來做同主題的「上一條／下一條」連讀
  const nav = useMemo(() => {
    const topic = topics.find((item) => item.entryIds.includes(entryId))
    const list = topic ? topic.entryIds : universe.entries.map((item) => item.id)
    const index = list.indexOf(entryId)
    return {
      label: topic ? topic.name : universe.title,
      index,
      total: list.length,
      prevId: index > 0 ? list[index - 1] : null,
      nextId: index >= 0 && index < list.length - 1 ? list[index + 1] : null,
    }
  }, [topics, universe, entryId])

  // 換條目時：標記已讀、重設補充展開與存靈感狀態
  useEffect(() => {
    onMarkRead(entryId)
    setOpenSupps(new Set())
    setIdeaSaved(false)
  }, [entryId, onMarkRead])

  // Esc 關閉；方向鍵 ← / → 快速切換同主題上一條／下一條
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.querySelector('.ucard-overlay')) return
      if (e.key === 'Escape') {
        onClose()
      } else if (e.key === 'ArrowLeft' && nav.prevId && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        onOpenEntry(nav.prevId, false)
      } else if (e.key === 'ArrowRight' && nav.nextId && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        onOpenEntry(nav.nextId, false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onOpenEntry, nav.prevId, nav.nextId])

  if (!entry) return null

  const text = {
    markers,
    entryIds,
    onOpenCard,
    onOpenEntry: (id: string) => onOpenEntry(id, true),
  }

  const toggleQuick = () => {
    const next = !quick
    setQuick(next)
    saveBoolPref(QUICK_KEY, next)
  }

  const toggleWide = () => {
    const next = !wide
    setWide(next)
    saveBoolPref(WIDE_KEY, next)
  }

  const toggleSupp = (idx: number) => {
    setOpenSupps((prev) => {
      const next = new Set(prev)
      if (!next.delete(idx)) next.add(idx)
      return next
    })
  }

  const allSuppsOpen = entry.supplements.length > 0 && openSupps.size === entry.supplements.length
  const toggleAllSupps = () => {
    if (allSuppsOpen) setOpenSupps(new Set())
    else setOpenSupps(new Set(entry.supplements.map((_, idx) => idx)))
  }

  const saveToIdeas = async () => {
    if (savingIdea || ideaSaved) return
    setSavingIdea(true)
    try {
      await onSaveIdea(`【${universe.title} ${entry.id}】${entry.title}：${entry.summary}`)
      setIdeaSaved(true)
    } finally {
      setSavingIdea(false)
    }
  }

  const mainBody = quick ? compactEntryBody(entry.body) : entry.body

  return (
    <div className={wide ? 'overlay overlay--center' : 'overlay'} onClick={onClose}>
      <aside
        className={wide ? 'panel uentry uentry--wide' : 'panel uentry'}
        role="dialog"
        aria-label={`${entry.id} ${entry.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="panel__header">
          <div className="uentry__head-left">
            {canGoBack && (
              <button type="button" className="icon-button" aria-label="返回上一條" title="返回上一條" onClick={onBack}>
                <ArrowLeft size={18} />
              </button>
            )}
            <h2 className="star-panel__title">
              {entry.id}｜{entry.title}
            </h2>
          </div>
          <div className="uentry__head-actions">
            <button
              type="button"
              className="icon-button uentry__wide-btn"
              aria-label={wide ? '恢復側欄寬度' : '展開寬版閱讀'}
              title={wide ? '恢復側欄寬度' : '展開寬版閱讀'}
              onClick={toggleWide}
            >
              {wide ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            <button
              type="button"
              className={isBookmarked ? 'icon-button uindex__bookmark is-on' : 'icon-button uindex__bookmark'}
              aria-label={isBookmarked ? '取消收藏' : '收藏這條'}
              aria-pressed={isBookmarked}
              title={isBookmarked ? '取消收藏' : '收藏這條'}
              onClick={() => onToggleBookmark(entry.id)}
            >
              <Bookmark size={18} fill={isBookmarked ? 'currentColor' : 'none'} />
            </button>
            <button className="icon-button" aria-label="關閉" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="uentry__toolbar">
          <button
            type="button"
            className={quick ? 'chip chip--on' : 'chip'}
            aria-pressed={quick}
            onClick={toggleQuick}
          >
            <Zap size={13} /> {quick ? '速讀模式（開）' : '速讀模式'}
          </button>
          <button type="button" className="chip" disabled={savingIdea || ideaSaved} onClick={() => void saveToIdeas()}>
            <Lightbulb size={13} /> {ideaSaved ? '已存到我的靈感' : savingIdea ? '儲存中…' : '存到我的靈感'}
          </button>
        </div>

        <div className="uentry__badges">
          <span className={`ubadge ubadge--${entry.kind}`}>{KIND_NAME[entry.kind]}</span>
          <span className="ubadge">{entry.version} 加入</span>
          {entry.nature && <span className="ubadge ubadge--nature">性質：{entry.nature}</span>}
        </div>
        <p className="star-panel__summary">{entry.summary}</p>

        <section className="uentry__section">
          <h3>他怎麼想（推理）</h3>
          <UniverseText body={mainBody} {...text} />
        </section>

        {entry.supplements.length > 0 && (
          <section className="uentry__section">
            <div className="section-head">
              <h3>補充（{entry.supplements.length} 篇）</h3>
              <button type="button" className="chip" onClick={toggleAllSupps}>
                {allSuppsOpen ? '全部收合' : '全部展開'}
              </button>
            </div>
            <div className="usupp-list">
              {entry.supplements.map((item, idx) => {
                const isOpen = openSupps.has(idx)
                const howToUse = extractHowToUse(item.body)
                return (
                  <div key={`${item.version}-${item.title}`} className="usupp">
                    <button type="button" className="usupp__head" aria-expanded={isOpen} onClick={() => toggleSupp(idx)}>
                      {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      <span className="usupp__title">{item.title}</span>
                      <span className="ubadge">{item.version}</span>
                    </button>
                    {!isOpen && howToUse && (
                      <div className="usupp__takeaway">
                        <span className="usupp__takeaway-label">怎麼用</span>
                        <UniverseText body={howToUse} {...text} />
                      </div>
                    )}
                    {isOpen && (
                      <div className="usupp__body">
                        <UniverseText body={quick ? compactEntryBody(item.body) : item.body} {...text} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {!quick && entry.cardIds.length > 0 && (
          <section className="uentry__section">
            <h3>出處卡片：是否成真（{entry.cardIds.length} 張）</h3>
            <p className="panel__hint">點卡片看核驗狀態、成立條件與反證。{cardMarker && `【卡】＝${cardMarker}。`}</p>
            <div className="uentry__chips">
              {entry.cardIds.map((id) => (
                <button key={id} type="button" className="chip" onClick={() => onOpenCard(id)}>
                  {id}
                </button>
              ))}
            </div>
          </section>
        )}

        {entry.related.length > 0 && (
          <section className="uentry__section">
            <h3>相關條目</h3>
            <div className="uentry__chips">
              {entry.related.map((id) => {
                const other = universe.entries.find((item) => item.id === id)
                return (
                  <button key={id} type="button" className="chip" onClick={() => onOpenEntry(id, true)}>
                    {id} {other?.title}
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <nav className="uentry__nav" aria-label="條目翻頁">
          <button
            type="button"
            className="chip"
            disabled={!nav.prevId}
            onClick={() => nav.prevId && onOpenEntry(nav.prevId, false)}
          >
            <ChevronLeft size={14} /> 上一條
          </button>
          <span className="uentry__nav-pos">
            {nav.label} · {nav.index + 1} / {nav.total}
          </span>
          <button
            type="button"
            className="chip"
            disabled={!nav.nextId}
            onClick={() => nav.nextId && onOpenEntry(nav.nextId, false)}
          >
            下一條 <ChevronRight size={14} />
          </button>
        </nav>

        <p className="udisclaimer">{DISCLAIMER}</p>
      </aside>
    </div>
  )
}
