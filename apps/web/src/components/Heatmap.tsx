import { dayKey, WEEKDAYS } from '../starUtils'

type Props = {
  from: Date
  to: Date
  // 每天（dayKey）有幾筆紀錄
  counts: Map<string, number>
  // 每天的思考品質：快／慢思考幾筆、成功／未成功幾筆，以及「快思考＋未成功」幾筆（格子角落標紅點）
  marks?: Map<string, DayMark>
  selected: string | null
  onSelect: (key: string | null) => void
}

export type DayMark = { fast: number; slow: number; success: number; failure: number; fastFailure: number }

// 滑過或長按一天時的說明：「11/3：3 筆 · 慢思考 2、快思考 1 · 成功 1」
export function dayLabel(date: Date, count: number, mark?: DayMark) {
  const parts = [`${date.getMonth() + 1}/${date.getDate()}：${count} 筆`]
  if (mark) {
    const thinking = [mark.slow && `慢思考 ${mark.slow}`, mark.fast && `快思考 ${mark.fast}`].filter(Boolean).join('、')
    const result = [mark.success && `成功 ${mark.success}`, mark.failure && `未成功 ${mark.failure}`].filter(Boolean).join('、')
    if (thinking) parts.push(thinking)
    if (result) parts.push(result)
    if (mark.fastFailure) parts.push(`快思考＋未成功 ${mark.fastFailure}`)
  }
  return parts.join(' · ')
}

// 顏色分五級：沒有、1 筆，以及依最多那天切成三段
export function heatLevel(count: number, max: number) {
  if (count <= 0) return 0
  if (max <= 1) return 4
  return Math.min(4, 1 + Math.floor(((count - 1) / (max - 1)) * 3.999))
}

// 熱度日曆：一欄一週、一列一個星期幾，顏色越亮那天記得越多；點一天只看那天的紀錄，再點一次取消
export function Heatmap({ from, to, counts, marks, selected, onSelect }: Props) {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  start.setDate(start.getDate() - start.getDay())
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  const first = dayKey(from)
  const last = dayKey(to)
  const max = Math.max(1, ...counts.values())
  const cells: { key: string; date: Date; inRange: boolean }[] = []
  for (const date = new Date(start); date <= end || date.getDay() !== 0; date.setDate(date.getDate() + 1)) {
    const key = dayKey(date)
    cells.push({ key, date: new Date(date), inRange: key >= first && key <= last })
  }
  const weeks = Math.ceil(cells.length / 7)
  return (
    <div className="heatmap">
      <div className="heatmap__body">
        <div className="heatmap__weekdays" aria-hidden="true">
          {WEEKDAYS.map((name, index) => (
            <span key={name}>{index % 2 === 1 ? name : ''}</span>
          ))}
        </div>
        <div className="heatmap__grid" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(${weeks > 30 ? 3 : 6}px, 16px))`, gap: weeks > 30 ? 2 : 3 }} role="group" aria-label="每日紀錄熱度">
          {cells.map(({ key, date, inRange }) => {
            const count = counts.get(key) ?? 0
            const mark = marks?.get(key)
            const label = dayLabel(date, count, mark)
            return inRange ? (
              <button
                key={key}
                type="button"
                className={`heatmap__cell heatmap__cell--${heatLevel(count, max)}${mark?.fastFailure ? ' heatmap__cell--alert' : ''}${selected === key ? ' is-selected' : ''}`}
                title={label}
                aria-label={label}
                aria-pressed={selected === key}
                disabled={count === 0}
                onClick={() => onSelect(selected === key ? null : key)}
              />
            ) : (
              <span key={key} className="heatmap__cell heatmap__cell--out" aria-hidden="true" />
            )
          })}
        </div>
      </div>
      <div className="heatmap__legend" aria-hidden="true">
        少
        {[0, 1, 2, 3, 4].map((level) => (
          <span key={level} className={`heatmap__cell heatmap__cell--${level}`} />
        ))}
        多
        {marks && [...marks.values()].some((mark) => mark.fastFailure > 0) && (
          <>
            <span className="heatmap__cell heatmap__cell--2 heatmap__cell--alert heatmap__legend-alert" />
            快思考＋未成功
          </>
        )}
      </div>
    </div>
  )
}
