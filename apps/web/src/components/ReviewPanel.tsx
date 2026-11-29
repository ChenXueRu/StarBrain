import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { askUniverse, getChecks, getGraph, getReview, getWeeklyReview, listRecords, updateRecord } from '../api'
import type { Checks, Review, StarRecord, WeeklyReview } from '../api'
import { ReadCard } from './ReadCard'
import { TrackBlock } from './TrackBlock'

type Props = {
  open: boolean; onClose: () => void; onOpenStar: (id: string, recordId?: string) => void
  refreshKey: number; aiEnabled: boolean
  // 判定或延後了某個追蹤中的判斷：App 更新到期的數字
  onChecksChanged: () => void
}

// 舊事重現：每天固定挑一筆一個月以前的紀錄（同一天打開都是同一筆），提醒自己回頭看
const RESURFACE_DAYS = 30
function ResurfaceSection({ onOpenStar }: { onOpenStar: (id: string, recordId?: string) => void }) {
  const [picked, setPicked] = useState<{ record: Omit<StarRecord, 'kind'>; topic: string } | null | undefined>(undefined)
  useEffect(() => {
    let active = true
    const before = new Date(Date.now() - RESURFACE_DAYS * 86_400_000).toISOString()
    Promise.all([listRecords({ to: before }), getGraph()])
      .then(([records, graph]) => {
        if (!active) return
        if (records.length === 0) return setPicked(null)
        const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000)
        const record = records[today % records.length]
        setPicked({ record, topic: graph.stars.find((star) => star.id === record.starId)?.topic ?? '（事件已刪除）' })
      })
      .catch(() => active && setPicked(null))
    return () => {
      active = false
    }
  }, [])
  if (picked === undefined) return null
  return (
    <section className="review__section">
      <h3>舊事重現</h3>
      {picked === null ? (
        <p className="panel__hint">記滿一個月以後，這裡每天會挑一筆以前的紀錄讓你回頭看。</p>
      ) : (
        <>
          <p className="panel__hint">今天挑的是這一筆；現在回頭看，判斷還成立嗎？</p>
          <ReadCard record={picked.record} topic={picked.topic} onOpen={() => onOpenStar(picked.record.starId, picked.record.id)} />
        </>
      )}
    </section>
  )
}

const percent = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0)

// 追蹤的判斷：到期的逐一判定；之後要檢查的列出日期；累積的判定依信心分組，看自己準不準
function ChecksSection({ onOpenStar, onChanged }: { onOpenStar: (id: string, recordId?: string) => void; onChanged: () => void }) {
  const [checks, setChecks] = useState<Checks | null>(null)
  const [error, setError] = useState('')
  const load = () =>
    getChecks()
      .then(setChecks)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '無法載入追蹤的判斷'))
  useEffect(() => {
    void load()
  }, [])
  if (error) return <p className="form-error" role="alert">{error}</p>
  if (!checks) return null
  const judged = checks.total.right + checks.total.wrong
  return (
    <section className="review__section">
      <h3>追蹤的判斷</h3>
      {checks.due.length === 0 && checks.tracking === 0 && judged + checks.total.unsure === 0 && (
        <p className="panel__hint">還沒有追蹤中的判斷。打開一件事、選一筆紀錄，按「追蹤這個判斷」設定信心與回來檢查的時間。</p>
      )}
      {checks.due.length > 0 && <h4>到期了 · {checks.due.length}</h4>}
      <ul className="review__list">
        {checks.due.map((item) => (
          <li key={item.recordId} className="review__check">
            <button className="review__item" onClick={() => onOpenStar(item.starId, item.recordId)}>
              <strong>{item.topic}</strong>
              <span>{item.viewpoint ?? item.conclusion ?? item.problem}</span>
            </button>
            <TrackBlock
              tracking={item}
              outcome={item.outcome}
              onSave={async (changes) => {
                await updateRecord(item.recordId, changes)
                await load()
                onChanged()
              }}
            />
          </li>
        ))}
      </ul>
      {checks.stale.length > 0 && (
        <>
          <h4>超過 14 天還沒有結論</h4>
          <p className="panel__hint">這幾筆還不知道結果，也沒設追蹤；有結果了就打開標上，還要等的話就設個回來檢查的時間。</p>
          <ul className="review__list">
            {checks.stale.map((item) => (
              <li key={item.recordId} className="review__check">
                <button className="review__item" onClick={() => onOpenStar(item.starId, item.recordId)}>
                  <strong>{item.topic}</strong>
                  <span>{new Date(item.occurredAt).toLocaleDateString('zh-TW')}</span>
                  <span>{item.viewpoint ?? item.conclusion ?? item.problem}</span>
                </button>
                <TrackBlock
                  tracking={item}
                  onSave={async (changes) => {
                    await updateRecord(item.recordId, changes)
                    await load()
                    onChanged()
                  }}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {checks.upcoming.length > 0 && (
        <>
          <h4>之後要檢查 · {checks.tracking - checks.due.length}</h4>
          <ul className="review__list">
            {checks.upcoming.map((item) => (
              <li key={item.recordId}>
                <button className="review__item" onClick={() => onOpenStar(item.starId, item.recordId)}>
                  <strong>{item.topic}</strong>
                  <span>
                    {new Date(item.checkAt).toLocaleDateString('zh-TW')} 檢查{item.confidence !== null ? ` · 信心 ${item.confidence}%` : ''}
                  </span>
                  <span>{item.viewpoint ?? item.conclusion ?? item.problem}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {judged + checks.total.unsure > 0 && (
        <>
          <h4>準不準</h4>
          <p>
            判定 {judged + checks.total.unsure} 次：猜對 {checks.total.right}、猜錯 {checks.total.wrong}、說不準 {checks.total.unsure}
            {judged > 0 && `；扣掉說不準，猜對 ${percent(checks.total.right, judged)}%`}
          </p>
          <p className="panel__hint">信心和實際猜對的比例越接近，代表你對自己有多少把握估得越準。</p>
          <ul className="calibration">
            {checks.buckets.map((bucket) => {
              const count = bucket.right + bucket.wrong
              return (
                <li key={bucket.label}>
                  <span className="calibration__label">信心 {bucket.label}</span>
                  <span className="calibration__bar" role="img" aria-label={`猜對 ${bucket.right} 次，猜錯 ${bucket.wrong} 次`}>
                    <span className="calibration__right" style={{ width: `${percent(bucket.right, count)}%` }} />
                  </span>
                  <span className="calibration__value">{count ? `${percent(bucket.right, count)}%` : '—'}（{count} 次）</span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
const shortDate = (iso: string) => {
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()}`
}
function Ratio({ slow, fast }: { slow: number; fast: number }) {
  const total = slow + fast
  const percent = total ? Math.round(slow / total * 100) : 0
  return <div>
    <p className="review__legend">慢思考 {slow}（{percent}%）・快思考 {fast}（{total ? 100 - percent : 0}%）</p>
    <div className="review__ratio" role="img" aria-label={`慢思考 ${slow} 筆，快思考 ${fast} 筆`}>
      <span className="review__slow" style={{ width: `${total ? slow / total * 100 : 0}%` }} />
      <span className="review__fast" style={{ width: `${total ? fast / total * 100 : 0}%` }} />
    </div>
  </div>
}

export function ReviewPanel({ open, onClose, onOpenStar, refreshKey, aiEnabled, onChecksChanged }: Props) {
  const [days, setDays] = useState(30)
  const [review, setReview] = useState<Review | null>(null)
  const [weekly, setWeekly] = useState<WeeklyReview | null>(null)
  const [error, setError] = useState('')
  const [weeklyError, setWeeklyError] = useState('')
  const [answer, setAnswer] = useState('')
  const [aiError, setAiError] = useState('')
  const [asking, setAsking] = useState(false)
  const aiRequest = useRef(0)

  useEffect(() => {
    if (!open) return
    let active = true
    setReview(null)
    setError('')
    getReview(days).then((data) => { if (active) setReview(data) })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : '無法載入回顧') })
    return () => { active = false }
  }, [open, days, refreshKey])

  useEffect(() => {
    aiRequest.current++
    setAnswer('')
    setAiError('')
    setAsking(false)
    if (!open) return
    let active = true
    setWeekly(null)
    setWeeklyError('')
    getWeeklyReview().then((data) => { if (active) setWeekly(data) })
      .catch((err: unknown) => { if (active) setWeeklyError(err instanceof Error ? err.message : '無法載入本週回顧') })
    return () => { active = false; aiRequest.current++ }
  }, [open, refreshKey])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const ask = async () => {
    const request = ++aiRequest.current
    setAsking(true)
    setAnswer('')
    setAiError('')
    try {
      const result = await askUniverse('請根據這週的紀錄寫一段回顧：哪裡用了慢思考、哪裡用了快思考、哪些地方該停下來想，以及下週可以加強什麼。', 7)
      if (request === aiRequest.current) setAnswer(result.answer)
    } catch (err) {
      if (request === aiRequest.current) setAiError(err instanceof Error ? err.message : '無法產生回顧')
    } finally {
      if (request === aiRequest.current) setAsking(false)
    }
  }
  const maxCount = Math.max(1, ...(review?.byTime.buckets.map((bucket) => bucket.slow + bucket.fast) ?? []))
  const openStar = (id: string, recordId?: string) => { onClose(); onOpenStar(id, recordId) }

  return <div className="overlay" onClick={onClose}>
    <aside className="panel review" role="dialog" aria-modal="true" aria-label="回顧" onClick={(e) => e.stopPropagation()}>
      <header className="panel__header">
        <h2>回顧</h2>
        <button className="icon-button" aria-label="關閉" onClick={onClose}><X size={20} /></button>
      </header>
      <ChecksSection onOpenStar={openStar} onChanged={onChecksChanged} />
      <ResurfaceSection onOpenStar={openStar} />
      <section className="review__section review__weekly">
        <h3>本週</h3>
        <p className="panel__hint">最近 7 天，與前 7 天比較</p>
        {weeklyError ? <p className="form-error" role="alert">{weeklyError}</p> : !weekly ? <p role="status">載入中…</p> : <>
          <p>共 {weekly.current.records} 筆紀錄（上週 {weekly.previous.records}）</p>
          <p>慢思考 {weekly.current.slow}（上週 {weekly.previous.slow}）</p>
          <p>快思考 {weekly.current.fast}（上週 {weekly.previous.fast}）</p>
          <h4>新的事件 · {weekly.newStars.length}</h4>
          {weekly.newStars.map((star) => <button className="review__link" key={star.starId} onClick={() => openStar(star.starId)}>{star.topic}</button>)}
          <p>快思考失敗 {weekly.fastFailures} 次</p>
        </>}
        {aiEnabled && <>
          <button className="button" disabled={asking} onClick={() => void ask()}>{asking ? 'AI 正在撰寫…' : '請 AI 寫本週回顧'}</button>
          {aiError && <p className="form-error" role="alert">{aiError}</p>}
          {answer && <p className="review__answer" role="status">{answer}</p>}
        </>}
      </section>
      <div className="segmented" role="group" aria-label="回顧期間">
        {[7, 30, 90].map((value) => <button key={value} aria-pressed={days === value} className={`segmented__item ${days === value ? 'segmented__item--on' : ''}`} onClick={() => setDays(value)}>{value} 天</button>)}
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : !review ? <p role="status">載入中…</p> : <>
        <section className="review__section">
          <h3>快慢思考比例</h3>
          {review.totals.slow + review.totals.fast === 0 ? <p className="panel__hint">這段期間還沒有快慢思考的紀錄</p> : <Ratio slow={review.totals.slow} fast={review.totals.fast} />}
          <p className="panel__hint">另有 {review.totals.incubating} 筆背景思考中</p>
          <h4>依時間（{review.byTime.unit === 'day' ? '每日' : '每週，週一開始'}）</h4>
          <div className="review__chart" aria-label="快慢思考時間分布">
            {review.byTime.buckets.map((bucket) => <div className="review__column" key={bucket.start} title={`${bucket.start}：慢思考 ${bucket.slow}、快思考 ${bucket.fast}、背景思考中 ${bucket.incubating}`}>
              <div className="review__column-bars" role="img" aria-label={`${bucket.start}：慢思考 ${bucket.slow} 筆，快思考 ${bucket.fast} 筆`}>
                <span className="review__fast" style={{ height: `${bucket.fast / maxCount * 100}%` }} />
                <span className="review__slow" style={{ height: `${bucket.slow / maxCount * 100}%` }} />
              </div>
              <span className="review__tick">{Number(bucket.start.slice(5, 7))}/{Number(bucket.start.slice(8))}</span>
            </div>)}
          </div>
          <p className="review__legend"><span className="review__slow-text">■ 慢思考</span>　<span className="review__fast-text">■ 快思考</span></p>
        </section>
        <section className="review__section">
          <h3>該停下來想的地方</h3>
          <p className="panel__hint">快思考＋失敗</p>
          {!review.fastFailures.length && <p className="panel__hint">這段期間沒有快思考失敗的紀錄</p>}
          <ul className="review__list">{review.fastFailures.map((record) => <li key={record.recordId}>
            <button className="review__item" onClick={() => openStar(record.starId, record.recordId)}>
              <strong>{record.topic}</strong><span>{shortDate(record.occurredAt)}</span>
              <span>{record.problem}</span><span>{record.idea ?? '未填想法'} → {record.conclusion ?? '未填結論'}</span>
            </button>
          </li>)}</ul>
        </section>
        <section className="review__section">
          <h3>已內化的技能</h3><p className="panel__hint">快思考＋成功</p>
          {!review.internalized.length && <p className="panel__hint">這段期間還沒有快思考成功的紀錄</p>}
          <ul className="review__list">{review.internalized.map((star) => <li key={star.starId}><button className="review__item" onClick={() => openStar(star.starId)}><strong>{star.topic}</strong><span>成功 {star.fastSuccess} 次</span></button></li>)}</ul>
        </section>
      </>}
    </aside>
  </div>
}
