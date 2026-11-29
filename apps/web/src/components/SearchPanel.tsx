import { Columns3, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getGraph, getSettings, listRecords, saveSettings } from '../api'
import type { Graph, StarRecord } from '../api'
import { OUTCOME_LABEL } from '../flow'
import { SAVED_VIEW_NAME_MAX, SAVED_VIEWS_KEY, SAVED_VIEWS_MAX, parseSavedViews } from '../savedViews'
import type { SavedView, SearchFilter } from '../savedViews'
import { classifyRecord, formatDateTime, KIND_LABEL } from '../starUtils'

type Props = {
  open: boolean
  onClose: () => void
  onOpenStar: (starId: string, recordId?: string) => void
  // 把篩出來的事件放進思維決策比較
  onCompare: (starIds: string[]) => void
  refreshKey: number
}

type Filter = SearchFilter
type RawRecord = Omit<StarRecord, 'kind'>

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'judged', label: '有判斷／結論' },
  { value: 'noConclusion', label: '還沒有結論' },
  { value: 'failure', label: '未成功' },
  { value: 'fastFailure', label: '快思考失敗' },
  { value: 'tracking', label: '追蹤中' },
  { value: 'due', label: '到期待判定' },
]

// 比較一次最多放幾件事（和思維決策比較的上限一致）
const COMPARE_MAX = 6

// 我的宇宙全域快速搜尋：搜主題、概念、起因、判斷、行動與結果，點選直接跳到該筆紀錄；篩選可以存起來，篩出來的事可以直接比較
export function SearchPanel({ open, onClose, onOpenStar, onCompare, refreshKey }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [conceptId, setConceptId] = useState('')
  const [views, setViews] = useState<SavedView[]>([])
  const [naming, setNaming] = useState(false)
  const [viewName, setViewName] = useState('')
  const [viewError, setViewError] = useState('')
  const [graph, setGraph] = useState<Graph | null>(null)
  const [records, setRecords] = useState<RawRecord[] | null>(null)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    setError('')
    Promise.all([getGraph(), listRecords()])
      .then(([g, r]) => {
        if (!active) return
        setGraph(g)
        setRecords(r)
      })
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : '無法載入搜尋資料'))
    getSettings()
      .then((settings) => active && setViews(parseSavedViews(settings[SAVED_VIEWS_KEY])))
      .catch(() => {})
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [open, refreshKey])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const starById = useMemo(() => new Map(graph?.stars.map((s) => [s.id, s]) ?? []), [graph])
  const conceptById = useMemo(() => new Map(graph?.concepts.map((c) => [c.id, c.name]) ?? []), [graph])

  const items = useMemo(() => {
    if (!records || !graph) return []
    const q = query.trim().toLowerCase()
    const terms = q ? q.split(/\s+/).filter(Boolean) : []
    const now = Date.now()
    return records
      .map((record) => {
        const star = starById.get(record.starId)
        const topic = star?.topic ?? '（事件已刪除）'
        const concepts = (star?.conceptIds ?? []).map((id) => conceptById.get(id) ?? '').filter(Boolean)
        const kind = classifyRecord(record)
        return { record, topic, concepts, kind }
      })
      .filter(({ record, topic, concepts, kind }) => {
        if (filter === 'judged' && !(record.viewpoint?.trim() || record.conclusion?.trim())) return false
        if (filter === 'failure' && record.outcome !== 'failure') return false
        if (filter === 'fastFailure' && !(kind === 'fast' && record.outcome === 'failure')) return false
        if (filter === 'noConclusion' && record.conclusion?.trim()) return false
        if (filter === 'tracking' && !(record.checkAt && record.verdict === null)) return false
        if (filter === 'due' && !(record.checkAt && record.verdict === null && Date.parse(record.checkAt) <= now)) return false
        if (conceptId && !(starById.get(record.starId)?.conceptIds ?? []).includes(conceptId)) return false
        if (terms.length === 0) return true
        const hay = [
          topic,
          ...concepts,
          record.problem,
          record.awareness ?? '',
          record.idea ?? '',
          record.mindset ?? '',
          record.thinking ?? '',
          record.viewpoint ?? '',
          record.conclusion ?? '',
        ]
          .join(' ')
          .toLowerCase()
        return terms.every((term) => hay.includes(term))
      })
      .sort((a, b) => (a.record.occurredAt < b.record.occurredAt ? 1 : a.record.occurredAt > b.record.occurredAt ? -1 : 0))
  }, [records, graph, query, filter, conceptId, starById, conceptById])

  if (!open) return null

  const loading = records === null || graph === null
  const filtered = query.trim() !== '' || filter !== 'all' || conceptId !== ''
  // 篩出來的事件（依最新的紀錄排序，同一件事只算一次）
  const starIds = [...new Set(items.map((item) => item.record.starId))].filter((id) => starById.has(id))

  const persistViews = async (next: SavedView[]) => {
    setViewError('')
    try {
      await saveSettings({ [SAVED_VIEWS_KEY]: next })
      setViews(next)
    } catch (err) {
      setViewError(err instanceof Error ? err.message : '無法儲存篩選')
    }
  }
  const saveView = async () => {
    const name = viewName.trim().slice(0, SAVED_VIEW_NAME_MAX)
    if (!name) return
    if (views.length >= SAVED_VIEWS_MAX) {
      setViewError(`最多存 ${SAVED_VIEWS_MAX} 個篩選`)
      return
    }
    await persistViews([...views, { id: crypto.randomUUID(), name, query: query.trim(), filter, conceptId }])
    setNaming(false)
    setViewName('')
  }
  const applyView = (view: SavedView) => {
    setQuery(view.query)
    setFilter(view.filter)
    setConceptId(view.conceptId && conceptById.has(view.conceptId) ? view.conceptId : '')
  }
  const isCurrent = (view: SavedView) => view.query === query.trim() && view.filter === filter && view.conceptId === conceptId

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel search-panel" role="dialog" aria-modal="true" aria-label="搜尋事件與判斷" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>搜尋事件與判斷</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        <div className="search-panel__bar">
          <Search size={16} className="search-panel__icon" aria-hidden="true" />
          <input
            ref={inputRef}
            className="field__control search-panel__input"
            type="search"
            aria-label="搜尋關鍵字"
            placeholder="搜主題、概念、起因、當初的判斷或結論…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {views.length > 0 && (
          <div className="search-panel__views" role="group" aria-label="我的篩選">
            {views.map((view) => (
              <span key={view.id} className={isCurrent(view) ? 'chip chip--on search-panel__view' : 'chip search-panel__view'}>
                <button type="button" onClick={() => applyView(view)}>
                  ★ {view.name}
                </button>
                <button type="button" className="search-panel__view-remove" aria-label={`刪除篩選「${view.name}」`} onClick={() => void persistViews(views.filter((other) => other.id !== view.id))}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="search-panel__filters" role="group" aria-label="快速篩選">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={filter === item.value ? 'chip chip--on' : 'chip'}
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
          {graph && graph.concepts.length > 0 && (
            <select className="field__control search-panel__concept" aria-label="概念" value={conceptId} onChange={(e) => setConceptId(e.target.value)}>
              <option value="">所有概念</option>
              {graph.concepts.map((concept) => (
                <option key={concept.id} value={concept.id}>
                  {concept.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {filtered && !loading && (
          <div className="search-panel__actions">
            {naming ? (
              <>
                <input
                  className="field__control search-panel__name"
                  autoFocus
                  maxLength={SAVED_VIEW_NAME_MAX}
                  aria-label="篩選名稱"
                  placeholder="取個名字，例如：沒結論的投資判斷"
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void saveView()}
                />
                <button type="button" className="chip chip--on" disabled={!viewName.trim()} onClick={() => void saveView()}>
                  儲存
                </button>
                <button type="button" className="chip" onClick={() => setNaming(false)}>
                  取消
                </button>
              </>
            ) : (
              <>
                {!views.some(isCurrent) && (
                  <button type="button" className="chip" onClick={() => setNaming(true)}>
                    ★ 存成我的篩選
                  </button>
                )}
                {starIds.length >= 2 && (
                  <button
                    type="button"
                    className="chip"
                    onClick={() => {
                      onClose()
                      onCompare(starIds.slice(0, COMPARE_MAX))
                    }}
                  >
                    <Columns3 size={13} /> 比較這 {Math.min(starIds.length, COMPARE_MAX)} 件事
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {viewError && <p className="form-error">{viewError}</p>}

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : loading ? (
          <p className="panel__hint" role="status">
            載入中…
          </p>
        ) : (
          <>
            <p className="panel__hint" aria-live="polite">
              找到 {items.length} 筆紀錄
            </p>
            {items.length === 0 ? (
              <p className="panel__hint">沒有符合的紀錄，換個關鍵字試試。</p>
            ) : (
              <ul className="search-panel__list">
                {items.slice(0, 80).map(({ record, topic, concepts, kind }) => (
                  <li key={record.id}>
                    <button
                      type="button"
                      className="search-panel__item"
                      onClick={() => {
                        onClose()
                        onOpenStar(record.starId, record.id)
                      }}
                    >
                      <div className="record__meta">
                        <strong className="search-panel__topic">{topic}</strong>
                        <span className={`compare__outcome compare__outcome--${record.outcome}`}>{OUTCOME_LABEL[record.outcome]}</span>
                        <span className={`record__kind record__kind--${kind}`}>{KIND_LABEL[kind]}</span>
                      </div>
                      <p className="search-panel__problem">{record.problem}</p>
                      {(record.viewpoint?.trim() || record.conclusion?.trim()) && (
                        <p className="search-panel__decision">
                          {record.viewpoint?.trim() ? `判斷：${record.viewpoint.trim()}` : `行動：${record.conclusion!.trim()}`}
                        </p>
                      )}
                      <div className="search-panel__foot">
                        <span>{formatDateTime(record.occurredAt)}</span>
                        {concepts.length > 0 && <span className="search-panel__concepts">{concepts.join(' · ')}</span>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </aside>
    </div>
  )
}
