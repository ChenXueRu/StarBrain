import { Columns3, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getGraph, listRecords, summarizeConceptWithAi } from '../api'
import type { ConceptSummary, Graph, StarRecord } from '../api'
import { aiErrorMessage } from '../aiUtils'
import { ReadCard } from './ReadCard'

type Props = {
  conceptId: string
  onClose: () => void
  onOpenStar: (starId: string, recordId?: string) => void
  onCompare: (conceptId: string) => void
  aiEnabled: boolean
  refreshKey: number
}

// 概念頁：這個概念底下所有的紀錄依時間排好（預設由舊到新，看想法怎麼變），上面是統計，也可以請 AI 整理
export function ConceptPanel({ conceptId, onClose, onOpenStar, onCompare, aiEnabled, refreshKey }: Props) {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [records, setRecords] = useState<Omit<StarRecord, 'kind'>[] | null>(null)
  const [error, setError] = useState('')
  const [newestFirst, setNewestFirst] = useState(false)
  const [summary, setSummary] = useState<ConceptSummary | null>(null)
  const [asking, setAsking] = useState(false)
  const [aiError, setAiError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([getGraph(), listRecords()])
      .then(([g, r]) => {
        if (!active) return
        setGraph(g)
        setRecords(r)
      })
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : '無法載入概念'))
    return () => {
      active = false
    }
  }, [conceptId, refreshKey])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const concept = graph?.concepts.find((item) => item.id === conceptId)
  const stars = graph?.stars.filter((star) => star.conceptIds.includes(conceptId)) ?? []
  const starById = new Map(stars.map((star) => [star.id, star]))
  const own = (records ?? []).filter((record) => starById.has(record.starId))
  const sorted = [...own].sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : 1) * (newestFirst ? -1 : 1))
  const count = (test: (record: (typeof own)[number]) => boolean) => own.filter(test).length

  const ask = async () => {
    setAsking(true)
    setAiError('')
    try {
      setSummary(await summarizeConceptWithAi(conceptId))
    } catch (err) {
      setAiError(aiErrorMessage(err, '整理失敗'))
    } finally {
      setAsking(false)
    }
  }

  const open = (starId: string, recordId: string) => {
    onClose()
    onOpenStar(starId, recordId)
  }

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel concept-page" role="dialog" aria-modal="true" aria-label="概念頁" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>{concept ? `概念「${concept.name}」` : '概念'}</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : !graph || !records ? (
          <p role="status">載入中…</p>
        ) : !concept ? (
          <p className="panel__hint">這個概念已經不在了。</p>
        ) : (
          <>
            <p className="concept-page__stats">
              {stars.length} 件事 · {own.length} 筆紀錄 · 成功 {count((r) => r.outcome === 'success')} · 未成功 {count((r) => r.outcome === 'failure')}
              {count((r) => r.verdict !== null) > 0 && ` · 判定猜對 ${count((r) => r.verdict === 'right')}、猜錯 ${count((r) => r.verdict === 'wrong')}`}
            </p>
            <div className="concept-page__actions">
              {stars.length >= 2 && (
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    onClose()
                    onCompare(conceptId)
                  }}
                >
                  <Columns3 size={13} /> 比較這 {stars.length} 件事
                </button>
              )}
              {aiEnabled && own.length > 0 && (
                <button type="button" className="chip" disabled={asking} onClick={() => void ask()}>
                  <Sparkles size={13} /> {asking ? 'AI 整理中…' : summary ? '重新整理' : '請 AI 整理這個概念'}
                </button>
              )}
              <button type="button" className="chip" aria-pressed={newestFirst} onClick={() => setNewestFirst((value) => !value)}>
                {newestFirst ? '最新的在上面' : '由舊到新'}
              </button>
            </div>
            {aiError && <p className="form-error">{aiError}</p>}
            {summary && (
              <div className="concept-page__summary" role="status">
                <p>
                  <span className="read-card__label">反覆出現的看法</span>
                  {summary.summary}
                </p>
                <p>
                  <span className="read-card__label">想法怎麼變</span>
                  {summary.evolution}
                </p>
              </div>
            )}
            {sorted.length === 0 ? (
              <p className="panel__hint">這個概念底下還沒有紀錄。</p>
            ) : (
              <div className="read-list">
                {sorted.map((record) => (
                  <ReadCard key={record.id} record={record} topic={starById.get(record.starId)?.topic ?? ''} onOpen={() => open(record.starId, record.id)} />
                ))}
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  )
}
