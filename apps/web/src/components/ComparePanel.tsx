import { Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { compareWithAi, createIdea, getGraph, getRelated, getStar } from '../api'
import type { CompareAdvice, Graph, StarDetail, StarRecord } from '../api'
import { OUTCOME_LABEL, STEPS, compareInsights, skippedSteps, stepText } from '../flow'
import { formatDateTime, KIND_LABEL } from '../starUtils'

// 從哪裡進來：某件事（帶入它的相似事件）、某個概念（它底下的事件）、同一件事的歷次紀錄（historyStarId），或從上方選單（自己選）
// starIds：直接比較這幾件事（例如搜尋篩出來的）
export type CompareSource = { starId?: string; conceptId?: string; historyStarId?: string; starIds?: string[] }

type Props = {
  source: CompareSource
  onClose: () => void
  onOpenStar: (id: string, recordId?: string) => void
  aiEnabled: boolean
  // AI 的建議存成靈感之後呼叫
  onIdeaSaved: () => void
}

// 一次最多並排幾件事
const MAX = 6

// 思維決策比較：每一欄是一件事最新的一筆紀錄（或同一件事的歷次紀錄），每一段是一個步驟。
// 別件事走過、這件事跳過的步驟標成盲區；最上面的路徑條一眼看出每件事走了哪幾步
export function ComparePanel({ source, onClose, onOpenStar, aiEnabled, onIdeaSaved }: Props) {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [ids, setIds] = useState<string[] | null>(null)
  const [historyStar, setHistoryStar] = useState<StarDetail | null>(null)
  // 每件事最新的一筆紀錄；null 是還沒有紀錄
  const [records, setRecords] = useState(new Map<string, StarRecord | null>())
  const [picking, setPicking] = useState(false)
  const [pickQuery, setPickQuery] = useState('')
  const [error, setError] = useState('')
  // AI 找盲區：asking 是等待中，advice 是結果，saved 是已經存成靈感
  const [asking, setAsking] = useState(false)
  const [advice, setAdvice] = useState<CompareAdvice | null>(null)
  const [aiError, setAiError] = useState('')
  const [saved, setSaved] = useState(false)

  const isHistory = Boolean(source.historyStarId)

  useEffect(() => {
    let ignore = false
    const fail = (err: unknown) => !ignore && setError(err instanceof Error ? err.message : '無法載入比較')
    if (source.historyStarId) {
      setHistoryStar(null)
      getStar(source.historyStarId)
        .then((detail) => !ignore && setHistoryStar(detail))
        .catch(fail)
      return () => {
        ignore = true
      }
    }
    setHistoryStar(null)
    getGraph()
      .then((data) => {
        if (ignore) return
        setGraph(data)
        if (source.starIds) {
          setIds(source.starIds.filter((id) => data.stars.some((star) => star.id === id)).slice(0, MAX))
        } else if (source.conceptId) {
          setIds(data.stars.filter((star) => star.conceptIds.includes(source.conceptId!)).map((star) => star.id).slice(0, MAX))
        } else if (!source.starId) {
          setIds([])
          setPicking(true)
        }
      })
      .catch(fail)
    if (source.starId) {
      getRelated(source.starId)
        .then((related) => !ignore && setIds([source.starId!, ...related.map((item) => item.star.id)].slice(0, MAX)))
        .catch(fail)
    }
    return () => {
      ignore = true
    }
  }, [source])

  // 選到的事件還沒載入紀錄的，補抓
  useEffect(() => {
    if (isHistory) return
    let ignore = false
    for (const id of ids ?? []) {
      if (records.has(id)) continue
      getStar(id)
        .then((star) => !ignore && setRecords((map) => new Map(map).set(id, star.records[star.records.length - 1] ?? null)))
        .catch(() => !ignore && setRecords((map) => new Map(map).set(id, null)))
    }
    return () => {
      ignore = true
    }
  }, [ids, records, isHistory])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const topics = useMemo(() => new Map(graph?.stars.map((star) => [star.id, star.topic])), [graph])
  const conceptNames = useMemo(() => new Map(graph?.concepts.map((c) => [c.id, c.name])), [graph])
  const loading = isHistory ? historyStar === null : ids === null || graph === null || ids.some((id) => !records.has(id))
  const columns = isHistory
    ? (historyStar?.records.slice(-MAX) ?? []).map((record, index, list) => ({
        key: record.id,
        starId: historyStar!.id,
        recordId: record.id,
        topic: `第 ${(historyStar?.records.length ?? list.length) - list.length + index + 1} 次 · ${formatDateTime(record.occurredAt)}`,
        record,
      }))
    : (ids ?? []).flatMap((id) => {
        const record = records.get(id)
        return record ? [{ key: id, starId: id, recordId: record.id, topic: topics.get(id) ?? record.problem, record }] : []
      })
  const empty = isHistory ? 0 : (ids ?? []).filter((id) => records.get(id) === null).length
  const insights = compareInsights(columns.map((column) => column.record))

  const filteredStars = useMemo(() => {
    if (!graph) return []
    const q = pickQuery.trim().toLowerCase()
    if (!q) return graph.stars
    return graph.stars.filter((star) => {
      const concepts = star.conceptIds.map((id) => conceptNames.get(id) ?? '').join(' ')
      return `${star.topic} ${concepts}`.toLowerCase().includes(q)
    })
  }, [graph, pickQuery, conceptNames])

  // 換了要比較的事件，上一次的 AI 結果就不適用了
  useEffect(() => {
    setAdvice(null)
    setAiError('')
    setSaved(false)
  }, [ids, source.historyStarId])

  const ask = async () => {
    setAsking(true)
    setAiError('')
    setSaved(false)
    try {
      setAdvice(await compareWithAi(columns.map((column) => column.starId)))
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 沒有回應')
    } finally {
      setAsking(false)
    }
  }

  const saveIdea = async () => {
    if (!advice) return
    try {
      const text = `比較「${columns.map((column) => column.topic).join('、')}」：${advice.pattern} 下次試試：${advice.next}`
      await createIdea({ text, clientRef: crypto.randomUUID(), createdAt: new Date().toISOString() })
      setSaved(true)
      onIdeaSaved()
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '儲存失敗')
    }
  }

  const toggle = (id: string) =>
    setIds((list) => {
      const current = list ?? []
      if (current.includes(id)) return current.filter((item) => item !== id)
      return current.length >= MAX ? current : [...current, id]
    })

  return (
    <div className="overlay overlay--center" onClick={onClose}>
      <section className="compare" role="dialog" aria-label="思維決策比較" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>{isHistory && historyStar ? `歷次判斷對比：${historyStar.topic}` : '思維決策比較'}</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {error && <p className="form-error">{error}</p>}

        {!isHistory && graph && (
          <div className="compare__pick">
            <button type="button" className="chip" aria-expanded={picking} onClick={() => setPicking(!picking)}>
              {picking ? '收起選單' : `選擇事件（已選 ${ids?.length ?? 0} 件）`}
            </button>
            {picking && (
              <>
                {graph.concepts.length > 0 && (
                  <>
                    <p className="panel__hint">選一個概念，比較它底下的事件</p>
                    <div className="compare__chips">
                      {graph.concepts.map((concept) => (
                        <button
                          key={concept.id}
                          type="button"
                          className="chip"
                          onClick={() => {
                            setIds(graph.stars.filter((star) => star.conceptIds.includes(concept.id)).map((star) => star.id).slice(0, MAX))
                            setPicking(false)
                          }}
                        >
                          {concept.name}（{concept.starCount}）
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <p className="panel__hint">或自己勾選，最多 {MAX} 件</p>
                <input
                  type="search"
                  className="field__control compare__search"
                  aria-label="篩選事件"
                  placeholder="搜尋事件名稱或概念…"
                  value={pickQuery}
                  onChange={(e) => setPickQuery(e.target.value)}
                />
                <ul className="compare__stars">
                  {filteredStars.map((star) => {
                    const checked = ids?.includes(star.id) ?? false
                    return (
                      <li key={star.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && (ids?.length ?? 0) >= MAX}
                            onChange={() => toggle(star.id)}
                          />
                          {star.topic}
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>
        )}

        {loading && !error && <p className="panel__hint">載入中…</p>}
        {!loading && columns.length < 2 && (
          <p className="panel__hint">
            {source.starId && !picking ? '這件事還沒有相似的事件可以比較。' : ''}請選至少兩件有紀錄的事件。
          </p>
        )}
        {!loading && columns.length >= 2 && (
          <div className="compare__scroll">
            {insights.length > 0 && (
              <ul className="compare__insights" aria-label="觀察">
                {insights.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            {aiEnabled && !isHistory && (
              <div className="compare__ai">
                <button type="button" className="button" disabled={asking} onClick={() => void ask()}>
                  <Sparkles size={16} /> {asking ? 'AI 思考中…' : advice ? '再問一次' : '幫我找盲區'}
                </button>
                {aiError && <p className="form-error">{aiError}</p>}
                {advice && (
                  <>
                    <dl className="compare__advice">
                      <dt>共同模式</dt>
                      <dd>{advice.pattern}</dd>
                      <dt>關鍵差異</dt>
                      <dd>{advice.difference}</dd>
                      <dt>下次可以試</dt>
                      <dd>{advice.next}</dd>
                    </dl>
                    <button type="button" className="chip" disabled={saved} onClick={() => void saveIdea()}>
                      {saved ? '已存成靈感' : '存成靈感'}
                    </button>
                  </>
                )}
              </div>
            )}
            <div>
              <div className="compare__grid" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(150px, 1fr))` }}>
                {columns.map(({ key, starId, recordId, topic, record }) => (
                  <div key={key} className="compare__head">
                    <button type="button" className="link-button compare__topic" onClick={() => onOpenStar(starId, recordId)}>
                      {topic}
                    </button>
                    <div className="compare__badges">
                      <span className={`compare__outcome compare__outcome--${record.outcome}`}>{OUTCOME_LABEL[record.outcome]}</span>
                      <span className={`record__kind record__kind--${record.kind}`}>{KIND_LABEL[record.kind]}</span>
                    </div>
                    {/* 路徑條：七個步驟，走過的亮、沒走的空 */}
                    <div className="compare__path" role="img" aria-label={`走過：${STEPS.filter((step) => stepText(record, step.key)).map((step) => step.label).join('、')}`}>
                      {STEPS.map((step) => (
                        <span key={step.key} className={stepText(record, step.key) ? 'is-on' : ''} title={step.label} />
                      ))}
                    </div>
                  </div>
                ))}
                {STEPS.map((step) => {
                  const done = columns.filter((column) => stepText(column.record, step.key)).length
                  return [
                    <div key={step.key} className="compare__step">
                      <span>
                        {step.label}
                        <small>
                          {done}／{columns.length} 件
                        </small>
                      </span>
                    </div>,
                    ...columns.map((column) => {
                      const text = stepText(column.record, step.key)
                      const key = `${step.key}-${column.key}`
                      if (text) return (
                        <div key={key} className="compare__cell">
                          {text}
                        </div>
                      )
                      const skipped = skippedSteps(
                        column.record,
                        columns.filter((other) => other !== column).map((other) => other.record),
                      ).includes(step.key)
                      return skipped ? (
                        <div key={key} className="compare__cell compare__cell--skip">
                          跳過
                        </div>
                      ) : (
                        <div key={key} className="compare__cell compare__cell--none" aria-label="沒有" />
                      )
                    }),
                  ]
                })}
              </div>
            </div>
            <p className="panel__hint compare__hint">
              紅色虛線的「跳過」是別次走過、這次沒有走的步驟，可能是盲區。{isHistory ? '顯示此事件最近幾次紀錄的演變，左右滑動查看。' : '每件事取最新的一筆紀錄，左右滑動看其他事件。'}
              {empty > 0 && `另有 ${empty} 件還沒有紀錄，沒有列入。`}
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
