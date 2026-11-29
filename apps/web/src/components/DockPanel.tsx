import {
  Check,
  ChevronDown,
  ChevronRight,
  CloudOff,
  ExternalLink,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { deleteIdea, draftAiProfile, finalizeAiProfile, getSettings, organizeIdeas, pinnedFirst, saveSettings, updateIdea } from '../api'
import type { Idea } from '../api'
import { formatSourceLabel, isSafeHttpUrl, shortIdeaDate } from '../ideaUtils'
import { queuedMessage, sendIdea, useOutbox } from '../outbox'
import type { OutboxItem } from '../outbox'
import { ConfirmDialog, PromptDialog } from './ConfirmDialog'
import { IdeaTabs } from './IdeaTabs'
import { ProfileDialog } from './ProfileDialog'
import { RichText } from './RichText'

type QueuedIdea = Extract<OutboxItem, { kind: 'idea' }>
type StatusFilter = 'open' | 'done'
type SourceFilter = 'all' | 'web' | 'manual' | 'hub'

type Props = {
  open: boolean
  onClose: () => void
  ideas: Idea[]
  onIdeasChanged: () => Promise<void>
  onOrganize: (ideas: Idea[]) => void
  aiEnabled: boolean
  // 切到想法收件匣
  onOpenInbox?: () => void
}

const LONG_TEXT = 160
const MAX_TEXT = 5000
const UNSORTED_KEY = '__unsorted__'
const NEW_TOPIC = '__new__'

const isLongText = (text: string) => text.length > LONG_TEXT || text.split('\n').length > 5
const shortTitle = (text: string) => (text.length > 20 ? `${text.slice(0, 20)}…` : text)

const matchesQuery = (idea: Idea, query: string) => {
  if (!query) return true
  const q = query.toLowerCase()
  return [idea.text, idea.note, idea.sourceTitle, idea.sourceUrl, idea.topic].some(
    (field) => typeof field === 'string' && field.toLowerCase().includes(q),
  )
}

const matchesSource = (idea: Idea, sourceFilter: SourceFilter) => {
  if (sourceFilter === 'web') return idea.sourceUrl !== null
  if (sourceFilter === 'manual') return idea.source === 'manual' && idea.sourceUrl === null
  if (sourceFilter === 'hub') return idea.source === 'hub'
  return true
}

// 資訊停駐站：寬版置中工作區，集中管理網頁摘錄、Aru 匯入與手記靈感
export function DockPanel({ open, onClose, ideas, onIdeasChanged, onOrganize, aiEnabled, onOpenInbox }: Props) {
  const [draftText, setDraftText] = useState('')
  const [metaOpen, setMetaOpen] = useState(false)
  const [draftUrl, setDraftUrl] = useState('')
  const [draftTitle, setDraftTitle] = useState('')
  const [draftTopic, setDraftTopic] = useState('')
  const [draftNote, setDraftNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [topicFilter, setTopicFilter] = useState<string>('all')

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editNote, setEditNote] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [quickNote, setQuickNote] = useState('')

  const [refreshing, setRefreshing] = useState(false)
  const [organizing, setOrganizing] = useState(false)
  const [aiContext, setAiContext] = useState('')
  const [profile, setProfile] = useState<{ summary: string; question: string | null } | null>(null)
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    confirmLabel?: string
    danger?: boolean
    action: () => void
  } | null>(null)
  const [promptIdea, setPromptIdea] = useState<Idea | null>(null)

  const queued = useOutbox().filter((item): item is QueuedIdea => item.kind === 'idea')

  useEffect(() => {
    if (!open) {
      setProfile(null)
      setEditingId(null)
      setEditingNoteId(null)
      setConfirmState(null)
      setPromptIdea(null)
      setSelectedIds(new Set())
      setError('')
      setNotice('')
      return
    }
    let active = true
    getSettings()
      .then((settings) => {
        if (active) setAiContext(typeof settings.aiContext === 'string' ? settings.aiContext : '')
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [open])

  // 開啟停駐站時監聽視窗聚焦與分頁可見性，切回即自動同步
  useEffect(() => {
    if (!open) return
    const sync = () => void onIdeasChanged()
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync()
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [open, onIdeasChanged])

  // 非編輯／非子彈窗狀態按 Escape 關閉停駐站
  useEffect(() => {
    if (!open || editingId || editingNoteId || confirmState || promptIdea) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (profile) setProfile(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, editingId, editingNoteId, confirmState, promptIdea, profile, onClose])

  const openIdeas = useMemo(() => ideas.filter((idea) => idea.doneAt === null), [ideas])
  const doneIdeas = useMemo(() => ideas.filter((idea) => idea.doneAt !== null), [ideas])
  const webClipCount = useMemo(() => openIdeas.filter((idea) => idea.sourceUrl !== null).length, [openIdeas])

  // 所有既有主題名稱（跨狀態收集，方便快速切換與輸入自動補全）
  const allTopics = useMemo(() => {
    const names = new Set<string>()
    for (const idea of ideas) {
      if (idea.topic) names.add(idea.topic)
    }
    return [...names]
  }, [ideas])

  const statusIdeas = statusFilter === 'open' ? openIdeas : doneIdeas

  // 依目前狀態統計各主題數量（與未分類數量）
  const { topicEntries, unsortedCount } = useMemo(() => {
    const counts = new Map<string, number>()
    let unsorted = 0
    for (const idea of statusIdeas) {
      if (idea.topic) counts.set(idea.topic, (counts.get(idea.topic) ?? 0) + 1)
      else unsorted++
    }
    return { topicEntries: [...counts.entries()], unsortedCount: unsorted }
  }, [statusIdeas])

  const filteredIdeas = useMemo(() => {
    const trimmed = query.trim()
    return pinnedFirst(statusIdeas).filter((idea) => {
      if (!matchesSource(idea, sourceFilter)) return false
      if (topicFilter === UNSORTED_KEY && idea.topic !== null) return false
      if (topicFilter !== 'all' && topicFilter !== UNSORTED_KEY && idea.topic !== topicFilter) return false
      return matchesQuery(idea, trimmed)
    })
  }, [statusIdeas, sourceFilter, topicFilter, query])

  const visibleSelected = useMemo(
    () => filteredIdeas.filter((idea) => selectedIds.has(idea.id)),
    [filteredIdeas, selectedIds],
  )

  if (!open) return null

  const run = async (action: () => Promise<unknown>) => {
    setError('')
    setNotice('')
    try {
      await action()
      await onIdeasChanged()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗')
      return false
    }
  }

  const handleRefresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    setError('')
    try {
      await onIdeasChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '重新整理失敗')
    } finally {
      setRefreshing(false)
    }
  }

  const submitDraft = async () => {
    const text = draftText.trim()
    if (!text || submitting) return
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      const result = await sendIdea(text, {
        topic: draftTopic,
        sourceUrl: draftUrl,
        sourceTitle: draftTitle,
        note: draftNote,
      })
      setDraftText('')
      setDraftUrl('')
      setDraftTitle('')
      setDraftTopic('')
      setDraftNote('')
      if (result === 'queued') {
        setNotice(queuedMessage())
      } else {
        await onIdeasChanged()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '停駐失敗')
    } finally {
      setSubmitting(false)
    }
  }

  const onCaptureKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      void submitDraft()
    }
  }

  const reclassify = async () => {
    setOrganizing(true)
    try {
      const result = await organizeIdeas(true)
      await onIdeasChanged()
      setNotice(`已分類 ${result.assigned} 則${result.remaining > 0 ? `，還有 ${result.remaining} 則沒分到` : ''}`)
      if (result.error) setError(result.error)
    } catch (err) {
      setError(err instanceof Error ? err.message : '分類失敗')
    } finally {
      setOrganizing(false)
    }
  }

  const startOrganize = async () => {
    setError('')
    setNotice('')
    let context = aiContext
    try {
      const settings = await getSettings()
      context = typeof settings.aiContext === 'string' ? settings.aiContext : ''
      setAiContext(context)
    } catch {
      // 讀不到設定時沿用目前狀態
    }
    if (context.trim()) {
      setConfirmState({
        title: '重新分類停駐項目',
        message: '用目前的背景說明重新分類所有停駐中的項目？手動調整過的主題會被覆蓋。',
        action: () => void reclassify(),
      })
      return
    }
    setOrganizing(true)
    try {
      setProfileError('')
      setProfile(await draftAiProfile())
    } catch (err) {
      setError(err instanceof Error ? err.message : '無法產生背景說明')
    } finally {
      setOrganizing(false)
    }
  }

  const confirmProfile = async (summary: string, answer: string) => {
    if (!profile) return
    setProfileBusy(true)
    setProfileError('')
    try {
      let final = summary.trim()
      if (answer.trim() && profile.question) {
        final = (await finalizeAiProfile({ summary: final, question: profile.question, answer: answer.trim() })).summary
      }
      await saveSettings({ aiContext: final })
      setAiContext(final)
      setProfile(null)
      await reclassify()
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : '儲存失敗')
    } finally {
      setProfileBusy(false)
    }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const moveTopic = (idea: Idea, value: string) => {
    if (value === NEW_TOPIC) {
      setPromptIdea(idea)
      return
    }
    void run(() => updateIdea(idea.id, { topic: value === '' ? null : value }))
  }

  const startEditCard = (idea: Idea) => {
    setError('')
    setEditingNoteId(null)
    setEditingId(idea.id)
    setEditText(idea.text)
    setEditNote(idea.note ?? '')
  }

  const saveEditCard = async (idea: Idea) => {
    const trimmedText = editText.trim()
    if (!trimmedText) return
    const nextNote = editNote.trim() || null
    if (trimmedText === idea.text && nextNote === idea.note) {
      setEditingId(null)
      return
    }
    if (await run(() => updateIdea(idea.id, { text: trimmedText, note: nextNote }))) {
      setEditingId(null)
    }
  }

  const startEditNote = (idea: Idea) => {
    setError('')
    setEditingId(null)
    setEditingNoteId(idea.id)
    setQuickNote(idea.note ?? '')
  }

  const saveQuickNote = async (idea: Idea) => {
    const nextNote = quickNote.trim() || null
    if (nextNote === idea.note) {
      setEditingNoteId(null)
      return
    }
    if (await run(() => updateIdea(idea.id, { note: nextNote }))) {
      setEditingNoteId(null)
    }
  }

  const batchSetDone = async (done: boolean) => {
    if (visibleSelected.length === 0) return
    const targets = [...visibleSelected]
    const ok = await run(async () => {
      for (const item of targets) await updateIdea(item.id, { done })
    })
    if (ok) setSelectedIds(new Set())
  }

  const removeIdea = (idea: Idea) => {
    setConfirmState({
      title: '刪除停駐項目',
      message: `確定要刪除「${shortTitle(idea.text)}」嗎？`,
      confirmLabel: '刪除',
      danger: true,
      action: () =>
        void run(async () => {
          await deleteIdea(idea.id)
          setSelectedIds((prev) => {
            if (!prev.has(idea.id)) return prev
            const next = new Set(prev)
            next.delete(idea.id)
            return next
          })
        }),
    })
  }

  const renderQueuedCard = (item: QueuedIdea) => (
    <article key={item.clientRef} className="dock-card dock-card--queued">
      <header className="dock-card__head">
        <span className="dock-card__badge dock-card__badge--queued">
          <CloudOff size={12} /> 待送出
        </span>
        {item.body.topic && <span className="dock-card__badge">{item.body.topic}</span>}
        <span className="dock-card__date">{shortIdeaDate(item.body.createdAt)}</span>
      </header>
      <p className="dock-card__text">{item.body.text}</p>
      {item.body.sourceUrl && (
        <div className="dock-card__source">
          <ExternalLink size={13} />
          <span>{formatSourceLabel(item.body.sourceUrl, item.body.sourceTitle)}</span>
        </div>
      )}
      {item.body.note && (
        <div className="dock-card__note">
          <span className="dock-card__note-label">我的想法</span>
          <p className="dock-card__note-text">{item.body.note}</p>
        </div>
      )}
    </article>
  )

  const renderCard = (idea: Idea) => {
    const done = idea.doneAt !== null
    const selected = selectedIds.has(idea.id)
    const editing = editingId === idea.id
    const editingNote = editingNoteId === idea.id
    const long = isLongText(idea.text)
    const expanded = expandedIds.has(idea.id)

    return (
      <article
        key={idea.id}
        className={['dock-card', selected && 'dock-card--selected', done && 'dock-card--done', idea.pinnedAt && !done && 'dock-card--pinned'].filter(Boolean).join(' ')}
      >
        <header className="dock-card__head">
          <label className="dock-card__check">
            <input
              type="checkbox"
              checked={selected}
              aria-label={`選取「${shortTitle(idea.text)}」`}
              onChange={() => toggleSelect(idea.id)}
            />
          </label>
          {idea.sourceUrl !== null && <span className="dock-card__badge dock-card__badge--web">網頁摘錄</span>}
          {idea.source === 'hub' && <span className="dock-card__badge dock-card__badge--aru">Aru</span>}
          {idea.source === 'manual' && idea.sourceUrl === null && <span className="dock-card__badge">靈感</span>}
          <select
            className="dock-card__topic"
            aria-label={`調整「${shortTitle(idea.text)}」的主題`}
            value={idea.topic ?? ''}
            onChange={(e) => moveTopic(idea, e.target.value)}
          >
            <option value="">未分類</option>
            {allTopics.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value={NEW_TOPIC}>＋ 新主題…</option>
          </select>
          <span className="dock-card__date">{shortIdeaDate(idea.createdAt)}</span>
          {!done && (
            <button
              type="button"
              className={idea.pinnedAt ? 'icon-button dock-card__pin is-on' : 'icon-button dock-card__pin'}
              aria-label={idea.pinnedAt ? `取消置頂「${shortTitle(idea.text)}」` : `置頂「${shortTitle(idea.text)}」`}
              aria-pressed={idea.pinnedAt !== null}
              onClick={() => void run(() => updateIdea(idea.id, { pinned: idea.pinnedAt === null }))}
            >
              {idea.pinnedAt ? <PinOff size={15} /> : <Pin size={15} />}
            </button>
          )}
        </header>

        {editing ? (
          <div
            className="dock-card__editor"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setEditingId(null)
              }
            }}
          >
            <textarea
              className="field__control"
              aria-label="編輯內容"
              autoFocus
              rows={4}
              maxLength={MAX_TEXT}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
            />
            <textarea
              className="field__control"
              aria-label="編輯想法備註"
              placeholder="我的想法／備註（選填）"
              rows={2}
              maxLength={MAX_TEXT}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
            />
            <div className="dock-card__editor-actions">
              <button type="button" className="button" disabled={editText.trim() === ''} onClick={() => void saveEditCard(idea)}>
                儲存
              </button>
              <button type="button" className="button button--plain" onClick={() => setEditingId(null)}>
                取消
              </button>
            </div>
          </div>
        ) : (
          <>
            <RichText className={['dock-card__text', long && !expanded && 'dock-card__text--clamp'].filter(Boolean).join(' ')} text={idea.text} />
            {long && (
              <button type="button" className="idea__more" aria-expanded={expanded} onClick={() => toggleExpand(idea.id)}>
                {expanded ? '收起' : '顯示全文'}
              </button>
            )}

            {idea.sourceUrl &&
              (isSafeHttpUrl(idea.sourceUrl) ? (
                <a className="dock-card__source" href={idea.sourceUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={13} />
                  <span>{formatSourceLabel(idea.sourceUrl, idea.sourceTitle)}</span>
                </a>
              ) : (
                <div className="dock-card__source">
                  <ExternalLink size={13} />
                  <span>{formatSourceLabel(idea.sourceUrl, idea.sourceTitle)}</span>
                </div>
              ))}

            <div className="dock-card__note">
              {editingNote ? (
                <div
                  className="dock-card__note-editor"
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setEditingNoteId(null)
                    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault()
                      void saveQuickNote(idea)
                    }
                  }}
                >
                  <textarea
                    className="field__control"
                    aria-label="我的想法或備註"
                    placeholder="記下這段內容帶給你的想法…"
                    autoFocus
                    rows={2}
                    maxLength={MAX_TEXT}
                    value={quickNote}
                    onChange={(e) => setQuickNote(e.target.value)}
                  />
                  <div className="dock-card__editor-actions">
                    <button type="button" className="button" onClick={() => void saveQuickNote(idea)}>
                      儲存備註
                    </button>
                    <button type="button" className="button button--plain" onClick={() => setEditingNoteId(null)}>
                      取消
                    </button>
                  </div>
                </div>
              ) : idea.note ? (
                <div className="dock-card__note-view">
                  <div className="dock-card__note-head">
                    <span className="dock-card__note-label">我的想法</span>
                    <button
                      type="button"
                      className="dock-card__note-edit"
                      aria-label={`編輯「${shortTitle(idea.text)}」的備註`}
                      onClick={() => startEditNote(idea)}
                    >
                      <Pencil size={12} /> 編輯
                    </button>
                  </div>
                  <p className="dock-card__note-text">{idea.note}</p>
                </div>
              ) : (
                <button type="button" className="dock-card__add-note" onClick={() => startEditNote(idea)}>
                  ＋ 補上想法
                </button>
              )}
            </div>
          </>
        )}

        <footer className="dock-card__actions">
          <button type="button" className="button" onClick={() => onOrganize([idea])}>
            整理成事件
          </button>
          {!editing && (
            <button type="button" className="button button--plain" onClick={() => startEditCard(idea)}>
              編輯
            </button>
          )}
          <button
            type="button"
            className="button button--plain"
            onClick={() => void run(() => updateIdea(idea.id, { done: !done }))}
          >
            {done ? '恢復' : '已消化'}
          </button>
          <button
            type="button"
            className="icon-button dock-card__delete"
            aria-label={`刪除「${shortTitle(idea.text)}」`}
            onClick={() => removeIdea(idea)}
          >
            <Trash2 size={15} />
          </button>
        </footer>
      </article>
    )
  }

  return (
    <div className="overlay overlay--center overlay--dock" onClick={onClose}>
      <section className="panel dock" role="dialog" aria-label="資訊停駐站" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header dock__header">
          <div className="dock__title-group">
            <h2>資訊停駐站</h2>
            {onOpenInbox && <IdeaTabs current="dock" onSwitch={onOpenInbox} />}
            <p className="dock__summary">
              停駐中 {openIdeas.length} 則 · 網頁摘錄 {webClipCount} 則
            </p>
          </div>
          <div className="dock__head-actions">
            <button
              type="button"
              className="button button--plain dock__head-btn"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : undefined} />
              <span>重新整理</span>
            </button>
            {aiEnabled && (
              <button
                type="button"
                className="button dock__head-btn"
                disabled={organizing || openIdeas.length === 0}
                onClick={() => void startOrganize()}
              >
                <Sparkles size={15} />
                <span>{organizing ? 'AI 分類中…' : '整理分類'}</span>
              </button>
            )}
            <button type="button" className="icon-button" aria-label="關閉" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="dock__capture">
          <textarea
            className="field__control dock__capture-text"
            aria-label="快速停駐內容"
            placeholder="停駐一段網頁摘錄、重點或臨時靈感…（Ctrl+Enter 送出）"
            rows={3}
            maxLength={MAX_TEXT}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={onCaptureKeyDown}
          />
          <div className="dock__capture-bar">
            <button
              type="button"
              className="dock__capture-toggle"
              aria-expanded={metaOpen}
              onClick={() => setMetaOpen((prev) => !prev)}
            >
              {metaOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span>附帶來源網址、網頁標題、想法備註或主題</span>
            </button>
            <button
              type="button"
              className="button dock__capture-submit"
              disabled={draftText.trim() === '' || submitting}
              onClick={() => void submitDraft()}
            >
              {submitting ? '停駐中…' : '停駐'}
            </button>
          </div>
          {metaOpen && (
            <div className="dock__capture-meta">
              <label className="field">
                <span className="field__label">來源網址</span>
                <input
                  type="url"
                  className="field__control"
                  placeholder="https://..."
                  value={draftUrl}
                  onChange={(e) => setDraftUrl(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">網頁標題</span>
                <input
                  type="text"
                  className="field__control"
                  placeholder="文章或頁面標題（選填）"
                  maxLength={300}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">主題</span>
                <input
                  type="text"
                  className="field__control"
                  list="dock-topic-options"
                  placeholder="主題名稱（選填）"
                  maxLength={30}
                  value={draftTopic}
                  onChange={(e) => setDraftTopic(e.target.value)}
                />
                <datalist id="dock-topic-options">
                  {allTopics.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
              <label className="field dock__capture-note">
                <span className="field__label">想法備註</span>
                <textarea
                  className="field__control"
                  placeholder="記下為什麼存下這段內容或初步觀點…"
                  rows={2}
                  maxLength={MAX_TEXT}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        {error && <p className="form-error">{error}</p>}
        {notice && <p className="panel__hint dock__notice">{notice}</p>}

        {profile && (
          <ProfileDialog
            summary={profile.summary}
            question={profile.question}
            busy={profileBusy}
            error={profileError}
            onConfirm={(summary, answer) => void confirmProfile(summary, answer)}
            onCancel={() => setProfile(null)}
          />
        )}

        <div className="dock__filters">
          <div className="dock__filter-top">
            <div className="search-panel__bar dock__search">
              <Search size={16} className="search-panel__icon" />
              <input
                type="search"
                className="field__control search-panel__input"
                aria-label="搜尋停駐項目"
                placeholder="搜尋內容、備註、來源標題、網址或主題…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="segmented" role="tablist" aria-label="消化狀態">
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'open'}
                className={statusFilter === 'open' ? 'segmented__item segmented__item--on' : 'segmented__item'}
                onClick={() => setStatusFilter('open')}
              >
                停駐中（{openIdeas.length}）
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'done'}
                className={statusFilter === 'done' ? 'segmented__item segmented__item--on' : 'segmented__item'}
                onClick={() => setStatusFilter('done')}
              >
                已消化（{doneIdeas.length}）
              </button>
            </div>
          </div>

          <div className="dock__chip-row" aria-label="來源篩選">
            {(
              [
                ['all', '全部'],
                ['web', '網頁摘錄'],
                ['manual', '手動靈感'],
                ['hub', '來自 Aru'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={sourceFilter === key ? 'chip chip--on' : 'chip'}
                onClick={() => setSourceFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="dock__chip-row" aria-label="主題篩選">
            <button
              type="button"
              className={topicFilter === 'all' ? 'chip chip--on' : 'chip'}
              onClick={() => setTopicFilter('all')}
            >
              全部主題（{statusIdeas.length}）
            </button>
            <button
              type="button"
              className={topicFilter === UNSORTED_KEY ? 'chip chip--on' : 'chip'}
              onClick={() => setTopicFilter(UNSORTED_KEY)}
            >
              未分類（{unsortedCount}）
            </button>
            {topicEntries.map(([name, count]) => (
              <button
                key={name}
                type="button"
                className={topicFilter === name ? 'chip chip--on' : 'chip'}
                onClick={() => setTopicFilter(name)}
              >
                {name}（{count}）
              </button>
            ))}
          </div>
        </div>

        {visibleSelected.length > 0 && (
          <div className="dock__batch" role="region" aria-label="批次操作">
            <span className="dock__batch-count">已選 {visibleSelected.length} 則</span>
            <div className="dock__batch-actions">
              <button
                type="button"
                className="button"
                onClick={() => {
                  onOrganize(visibleSelected)
                  setSelectedIds(new Set())
                }}
              >
                合併整理成事件
              </button>
              <button type="button" className="button button--plain" onClick={() => void batchSetDone(statusFilter === 'open')}>
                <Check size={14} /> {statusFilter === 'open' ? '批次標為已消化' : '批次恢復停駐'}
              </button>
              <button type="button" className="button button--plain" onClick={() => setSelectedIds(new Set())}>
                取消選取
              </button>
            </div>
          </div>
        )}

        {queued.length > 0 && <div className="dock__grid dock__grid--queued">{queued.map(renderQueuedCard)}</div>}

        {filteredIdeas.length === 0 ? (
          <p className="panel__hint dock__empty">
            {ideas.length === 0 ? '停駐站目前是空的，貼上摘錄或記下第一個靈感吧。' : '沒有符合目前篩選條件的項目。'}
          </p>
        ) : (
          <div className="dock__grid">{filteredIdeas.map(renderCard)}</div>
        )}
      </section>

      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? '確定'}
        danger={confirmState?.danger}
        onConfirm={() => {
          const action = confirmState?.action
          setConfirmState(null)
          action?.()
        }}
        onCancel={() => setConfirmState(null)}
      />
      <PromptDialog
        open={promptIdea !== null}
        title="新主題名稱"
        placeholder="輸入主題名稱（30 字內）"
        maxLength={30}
        confirmLabel="套用"
        onSubmit={(topic) => {
          const target = promptIdea
          setPromptIdea(null)
          if (target) void run(() => updateIdea(target.id, { topic }))
        }}
        onCancel={() => setPromptIdea(null)}
      />
    </div>
  )
}
