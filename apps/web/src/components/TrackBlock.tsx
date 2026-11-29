import { useState } from 'react'
import type { Outcome, RecordChanges, Tracking, Verdict } from '../api'

type Props = {
  tracking: Tracking
  // 這筆紀錄目前的結果；還不知道時，判定猜對／猜錯可以順便標上
  outcome?: Outcome
  onSave: (changes: RecordChanges) => Promise<void>
}

export const VERDICT_LABEL: Record<Verdict, string> = { right: '猜對了', wrong: '猜錯了', unsure: '說不準' }
const CONFIDENCES = [
  { value: 60, label: '有點把握 60%' },
  { value: 75, label: '蠻有把握 75%' },
  { value: 90, label: '很有把握 90%' },
]
const PERIODS = [
  { months: 1, label: '1 個月' },
  { months: 3, label: '3 個月' },
  { months: 6, label: '半年' },
  { months: 12, label: '1 年' },
]

// 從今天往後推幾個月（月底不夠天就落在那個月的最後一天）
export function monthsLater(months: number, from = new Date()) {
  const date = new Date(from)
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
  return date.toISOString()
}

const shortDate = (iso: string) => {
  const date = new Date(iso)
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}
const toDateInput = (iso: string) => {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export const isDue = (tracking: Tracking, now = Date.now()) =>
  tracking.checkAt !== null && tracking.verdict === null && Date.parse(tracking.checkAt) <= now

// 一筆紀錄的追蹤：設定信心與回來檢查的時間；到期（或提早）判定猜對、猜錯或說不準，也可以再等一段時間
const VERDICT_OUTCOME: Partial<Record<Verdict, Outcome>> = { right: 'success', wrong: 'failure' }

export function TrackBlock({ tracking, outcome, onSave }: Props) {
  const [setting, setSetting] = useState(false)
  const [confidence, setConfidence] = useState<number | null>(tracking.confidence ?? 75)
  const [checkAt, setCheckAt] = useState(() => tracking.checkAt ?? monthsLater(3))
  const [note, setNote] = useState(tracking.verdictNote ?? '')
  // 判斷對、結果卻不如預期也是有的，所以可以取消
  const [syncOutcome, setSyncOutcome] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async (changes: RecordChanges) => {
    setSaving(true)
    setError('')
    try {
      await onSave(changes)
      setSetting(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
    } finally {
      setSaving(false)
    }
  }

  if (setting) {
    return (
      <div className="track track--form">
        <p className="track__title">追蹤這個判斷</p>
        <div className="track__chips" role="group" aria-label="信心">
          {CONFIDENCES.map((item) => (
            <button key={item.value} type="button" className={confidence === item.value ? 'chip chip--on' : 'chip'} aria-pressed={confidence === item.value} onClick={() => setConfidence(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="track__chips" role="group" aria-label="什麼時候回來檢查">
          {PERIODS.map((item) => (
            <button key={item.months} type="button" className="chip" onClick={() => setCheckAt(monthsLater(item.months))}>
              {item.label}後
            </button>
          ))}
          <input
            className="track__date"
            type="date"
            aria-label="檢查日期"
            value={toDateInput(checkAt)}
            onChange={(e) => e.target.value && setCheckAt(new Date(`${e.target.value}T09:00:00`).toISOString())}
          />
        </div>
        <p className="panel__hint">
          {shortDate(checkAt)} 回來檢查{confidence !== null ? `，信心 ${confidence}%` : ''}
        </p>
        {error && <p className="form-error">{error}</p>}
        <div className="track__chips">
          <button type="button" className="button" disabled={saving} onClick={() => void save({ confidence, checkAt, verdict: null })}>
            {saving ? '儲存中…' : '開始追蹤'}
          </button>
          <button type="button" className="button" disabled={saving} onClick={() => setSetting(false)}>
            取消
          </button>
        </div>
      </div>
    )
  }

  if (tracking.verdict !== null) {
    return (
      <div className={`track track--${tracking.verdict}`}>
        <p className="track__title">
          判定：{VERDICT_LABEL[tracking.verdict]}
          {tracking.verdictAt && <span className="track__meta">（{shortDate(tracking.verdictAt)}）</span>}
          {tracking.confidence !== null && <span className="track__meta">當時信心 {tracking.confidence}%</span>}
        </p>
        {tracking.verdictNote && <p className="track__note">{tracking.verdictNote}</p>}
        {error && <p className="form-error">{error}</p>}
        <button type="button" className="chip" disabled={saving} onClick={() => void save({ verdict: null, verdictNote: null })}>
          重新判定
        </button>
      </div>
    )
  }

  if (tracking.checkAt === null) {
    return (
      <button type="button" className="chip track__start" onClick={() => setSetting(true)}>
        追蹤這個判斷
      </button>
    )
  }

  const due = isDue(tracking)
  return (
    <div className={due ? 'track track--due' : 'track'}>
      <p className="track__title">
        {due ? '到期了，回頭看看這個判斷' : '追蹤中'}
        <span className="track__meta">
          {shortDate(tracking.checkAt)} 檢查{tracking.confidence !== null ? ` · 信心 ${tracking.confidence}%` : ''}
        </span>
      </p>
      <textarea className="field__control track__input" rows={2} value={note} placeholder="結果如何？（選填）" onChange={(e) => setNote(e.target.value)} />
      {outcome === 'unknown' && (
        <label className="track__sync">
          <input type="checkbox" checked={syncOutcome} onChange={(e) => setSyncOutcome(e.target.checked)} />
          同時把這筆紀錄的結果標成「成功」（猜對）或「未成功」（猜錯）
        </label>
      )}
      {error && <p className="form-error">{error}</p>}
      <div className="track__chips" role="group" aria-label="判定">
        {(['right', 'wrong', 'unsure'] as const).map((value) => (
          <button key={value} type="button" className={`chip track__verdict track__verdict--${value}`} disabled={saving} onClick={() => {
              const next = VERDICT_OUTCOME[value]
              void save({ verdict: value, verdictNote: note.trim() || null, ...(outcome === 'unknown' && syncOutcome && next ? { outcome: next } : {}) })
            }}>
            {VERDICT_LABEL[value]}
          </button>
        ))}
        <button type="button" className="chip" disabled={saving} onClick={() => void save({ checkAt: monthsLater(3) })}>
          再等 3 個月
        </button>
        <button type="button" className="chip" disabled={saving} onClick={() => void save({ checkAt: null, confidence: null })}>
          取消追蹤
        </button>
      </div>
    </div>
  )
}
