import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { getGraph, listRecords } from '../api'
import type { GraphConcept, GraphStar, StarRecord } from '../api'
import { Heatmap } from './Heatmap'
import type { DayMark } from './Heatmap'
import { ReadCard } from './ReadCard'
import { bucketRecords, classifyRecord, dayKey, KIND_LABEL, rangeBounds, WEEKDAYS } from '../starUtils'
import type { TimelineRange } from '../starUtils'

type Props = {
  open: boolean
  onClose: () => void
  onOpenStar: (id: string, recordId?: string) => void
  // 紀錄有變動時加一，面板開著也會重新載入
  refreshKey: number
}

type TimelineRecord = Omit<StarRecord, 'kind'>

const RANGES: { value: TimelineRange; label: string }[] = [
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
  { value: '90', label: '90 天' },
  { value: 'year', label: '今年' },
  { value: 'all', label: '全部' },
  { value: 'custom', label: '自訂' },
]

const NO_CONCEPT = '__none__'

// 列表：一行一筆；閱讀：卡片先看判斷和行動，完整步驟可以展開
type View = 'list' | 'read'
const VIEWS: { value: View; label: string }[] = [
  { value: 'list', label: '列表' },
  { value: 'read', label: '閱讀' },
]
const VIEW_KEY = 'starbrain.timelineView'
const readView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'read' ? 'read' : 'list'
  } catch {
    return 'list'
  }
}

const pad2 = (value: number) => String(value).padStart(2, '0')
const clock = (iso: string) => {
  const date = new Date(iso)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}
const shortDay = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`

// 時間線：依日期排列的紀錄，上方是密度圖；可以用範圍與概念篩選
export function TimelinePanel({ open, onClose, onOpenStar, refreshKey }: Props) {
  const [range, setRange] = useState<TimelineRange>('30')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [concept, setConcept] = useState('')
  // 熱度日曆上點的那一天：只看那天的紀錄
  const [day, setDay] = useState<string | null>(null)
  const [view, setView] = useState<View>(readView)
  const switchView = (next: View) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // 存不了就只是下次不記得
    }
  }
  const [records, setRecords] = useState<TimelineRecord[] | null>(null)
  const [stars, setStars] = useState<GraphStar[]>([])
  const [concepts, setConcepts] = useState<GraphConcept[]>([])
  const [error, setError] = useState('')

  // 事件與概念只在開啟或資料變動時載入，換範圍不必重抓
  useEffect(() => {
    if (!open) return
    let active = true
    getGraph()
      .then((graph) => {
        if (!active) return
        setStars(graph.stars)
        setConcepts(graph.concepts)
      })
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : '無法載入事件'))
    return () => {
      active = false
    }
  }, [open, refreshKey])

  const bounds = rangeBounds(range, new Date(), { from: customFrom, to: customTo })
  const fromIso = bounds?.from?.toISOString() ?? ''
  const toIso = range === 'all' ? '' : (bounds?.to.toISOString() ?? '')
  const invalid = bounds === null

  useEffect(() => {
    if (!open || invalid) return
    let active = true
    setRecords(null)
    setError('')
    listRecords({ from: fromIso || undefined, to: toIso || undefined })
      .then((data) => active && setRecords(data))
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : '無法載入紀錄'))
    return () => {
      active = false
    }
  }, [open, invalid, fromIso, toIso, refreshKey])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const starById = useMemo(() => new Map(stars.map((star) => [star.id, star])), [stars])
  const conceptName = useMemo(() => new Map(concepts.map((item) => [item.id, item.name])), [concepts])
  if (!open) return null

  const shown = (records ?? [])
    .filter((record) => {
      if (concept === '') return true
      const owned = starById.get(record.starId)?.conceptIds ?? []
      return concept === NO_CONCEPT ? owned.length === 0 : owned.includes(concept)
    })
    .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : a.id < b.id ? 1 : -1))

  // 密度圖的起點：「全部」沒有下限，用最早一筆紀錄那天
  const earliest = shown.length > 0 ? new Date(shown[shown.length - 1].occurredAt) : null
  const chartFrom = bounds?.from ?? (earliest ? new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate()) : null)
  const chart = bounds && chartFrom ? bucketRecords(shown.map((record) => record.occurredAt), chartFrom, bounds.to) : null
  const maxCount = Math.max(1, ...(chart?.buckets.map((bucket) => bucket.count) ?? []))

  // 範圍在 4 週到一年之間用熱度日曆，太短或太長維持長條圖
  const span = bounds && chartFrom ? (bounds.to.getTime() - chartFrom.getTime()) / 86_400_000 : 0
  const heat = bounds && chartFrom && span >= 27 && span <= 371 ? { from: chartFrom, to: bounds.to } : null
  const counts = new Map<string, number>()
  const marks = new Map<string, DayMark>()
  for (const record of shown) {
    const key = dayKey(new Date(record.occurredAt))
    counts.set(key, (counts.get(key) ?? 0) + 1)
    const mark = marks.get(key) ?? { fast: 0, slow: 0, success: 0, failure: 0, fastFailure: 0 }
    const kind = classifyRecord(record)
    if (kind === 'fast') mark.fast++
    if (kind === 'slow') mark.slow++
    if (record.outcome === 'success') mark.success++
    if (record.outcome === 'failure') mark.failure++
    if (kind === 'fast' && record.outcome === 'failure') mark.fastFailure++
    marks.set(key, mark)
  }
  const listed = day ? shown.filter((record) => dayKey(new Date(record.occurredAt)) === day) : shown

  const days: { key: string; date: Date; items: TimelineRecord[] }[] = []
  for (const record of listed) {
    const date = new Date(record.occurredAt)
    const key = dayKey(date)
    const last = days[days.length - 1]
    if (last?.key === key) last.items.push(record)
    else days.push({ key, date, items: [record] })
  }

  const openStar = (id: string, recordId?: string) => {
    onClose()
    onOpenStar(id, recordId)
  }

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel timeline" role="dialog" aria-modal="true" aria-label="時間線" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>時間線</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        <div className="segmented timeline__view" role="group" aria-label="顯示方式">
          {VIEWS.map((item) => (
            <button key={item.value} type="button" aria-pressed={view === item.value} className={`segmented__item ${view === item.value ? 'segmented__item--on' : ''}`} onClick={() => switchView(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="timeline__filters">
          <label className="field">
            <span className="field__label">範圍</span>
            <select className="field__control" value={range} onChange={(e) => {
                setRange(e.target.value as TimelineRange)
                setDay(null)
              }}>
              {RANGES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">概念</span>
            <select className="field__control" value={concept} onChange={(e) => {
                setConcept(e.target.value)
                setDay(null)
              }}>
              <option value="">全部</option>
              {concepts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
              <option value={NO_CONCEPT}>還沒有概念</option>
            </select>
          </label>
        </div>
        {range === 'custom' && (
          <div className="timeline__custom">
            <label className="field">
              <span className="field__label">從</span>
              <input className="field__control" type="date" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">到</span>
              <input className="field__control" type="date" value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} />
            </label>
          </div>
        )}

        {invalid ? (
          <p className="form-error" role="alert">
            開始日期要早於或等於結束日期
          </p>
        ) : error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : records === null ? (
          <p role="status">載入中…</p>
        ) : (
          <>
            <p className="panel__hint">
              共 {shown.length} 筆紀錄{heat ? '（每日熱度，點一天只看那天）' : chart ? `（${chart.unit === 'day' ? '每日' : '每週，週一開始'}）` : ''}
            </p>
            {heat && shown.length > 0 && <Heatmap from={heat.from} to={heat.to} counts={counts} marks={marks} selected={day} onSelect={setDay} />}
            {day && (
              <button type="button" className="chip chip--on timeline__day-filter" onClick={() => setDay(null)}>
                只看 {shortDay(day)}（{listed.length} 筆）<X size={12} />
              </button>
            )}
            {!heat && chart && shown.length > 0 && (
              <div className="timeline__density">
                <svg
                  className="timeline__chart"
                  viewBox={`0 0 ${chart.buckets.length} 100`}
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`紀錄密度，最多一格 ${maxCount} 筆`}
                >
                  {chart.buckets.map((bucket, index) => {
                    const height = (bucket.count / maxCount) * 100
                    return (
                      <rect key={bucket.start} x={index + 0.1} y={100 - height} width={0.8} height={height} className="timeline__bar">
                        <title>{`${bucket.start}：${bucket.count} 筆`}</title>
                      </rect>
                    )
                  })}
                </svg>
                <div className="timeline__axis">
                  <span>{shortDay(chart.buckets[0].start)}</span>
                  <span>最多 {maxCount} 筆</span>
                  <span>{shortDay(chart.buckets[chart.buckets.length - 1].start)}</span>
                </div>
              </div>
            )}

            {shown.length === 0 ? (
              <p className="panel__hint">這段期間沒有紀錄</p>
            ) : (
              <ol className="timeline__days">
                {days.map((day) => (
                  <li key={day.key} className="timeline__day">
                    <h3 className="timeline__date">
                      {day.date.getFullYear()}/{pad2(day.date.getMonth() + 1)}/{pad2(day.date.getDate())} 週{WEEKDAYS[day.date.getDay()]}
                      <span className="timeline__count">{day.items.length} 筆</span>
                    </h3>
                    {view === 'read' ? (
                      <div className="read-list">
                        {day.items.map((record) => (
                          <ReadCard
                            key={record.id}
                            record={record}
                            topic={starById.get(record.starId)?.topic ?? '（事件已刪除）'}
                            concepts={(starById.get(record.starId)?.conceptIds ?? []).map((id) => conceptName.get(id) ?? '').filter(Boolean)}
                            onOpen={() => openStar(record.starId, record.id)}
                          />
                        ))}
                      </div>
                    ) : (
                    <ul className="timeline__list">
                      {day.items.map((record) => {
                        const kind = classifyRecord(record)
                        return (
                          <li key={record.id}>
                            <button type="button" className="timeline__item" onClick={() => openStar(record.starId, record.id)}>
                              <span className={`timeline__dot timeline__dot--${kind}`} aria-hidden="true" />
                              <span className="timeline__body">
                                <span className="timeline__meta">
                                  <strong className="timeline__topic">{starById.get(record.starId)?.topic ?? '（事件已刪除）'}</strong>
                                  <span className="timeline__time">{clock(record.occurredAt)}</span>
                                </span>
                                <span className="timeline__problem">{record.problem}</span>
                                <span className="timeline__tags">
                                  <span>{KIND_LABEL[kind]}</span>
                                </span>
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </aside>
    </div>
  )
}
