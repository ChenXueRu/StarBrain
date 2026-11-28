import { Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getGraph, listRecords } from '../api'
import type { Graph, StarRecord } from '../api'
import { OUTCOME_LABEL } from '../flow'
import { classifyRecord, formatDateTime, KIND_LABEL } from '../starUtils'

type Props = {
  open: boolean
  onClose: () => void
  onOpenStar: (starId: string, recordId?: string) => void
  refreshKey: number
}

type Filter = 'all' | 'judged' | 'failure' | 'fastFailure'
type RawRecord = Omit<StarRecord, 'kind'>

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'judged', label: '有判斷／結論' },
  { value: 'failure', label: '未成功' },
  { value: 'fastFailure', label: '快思考失敗' },
]

// 我的宇宙全域快速搜尋：搜主題、概念、起因、判斷、行動與結果，點選直接跳到該筆紀錄
export function SearchPanel({ open, onClose, onOpenStar, refreshKey }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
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
  }, [records, graph, query, filter, starById, conceptById])

  if (!open) return null

  const loading = records === null || graph === null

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
        </div>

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
