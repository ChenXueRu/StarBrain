import type { FollowUpField, RecordKind } from './api'

export const KIND_LABEL: Record<RecordKind, string> = { fast: '快思考', slow: '慢思考', incubating: '背景思考中' }

type ClassifyInput = {
  viewpoint?: string | null
  conclusion?: string | null
  mindset?: string | null
  mindsetFrameworks?: string[]
  thinking?: string | null
}

const has = (value: string | null | undefined) => (value ?? '').trim() !== ''

// 和後端一致：觀點與結論都沒有 → 背景思考中；有思維（框架或文字）或思考 → 慢思考；其餘快思考
export function classifyRecord(record: ClassifyInput): RecordKind {
  if (!has(record.viewpoint) && !has(record.conclusion)) return 'incubating'
  if (has(record.mindset) || (record.mindsetFrameworks?.length ?? 0) > 0 || has(record.thinking)) return 'slow'
  return 'fast'
}

// AI 追問的節點順序，和後端一致
const FOLLOW_UP_ORDER: FollowUpField[] = ['awareness', 'idea', 'mindset', 'thinking', 'viewpoint', 'conclusion']

// 第一個還空著、使用者也沒跳過的節點；思維有文字或框架都算有內容。全部有了回傳 null
export function nextBlankField(nodes: Record<FollowUpField, string> & { mindsetFrameworks: string[] }, skip: FollowUpField[]) {
  const filled = (field: FollowUpField) => has(nodes[field]) || (field === 'mindset' && nodes.mindsetFrameworks.length > 0)
  return FOLLOW_UP_ORDER.find((field) => !skip.includes(field) && !filled(field)) ?? null
}

export function formatDateTime(iso: string) {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// ---- 時間線：範圍、分組與密度圖（一律用裝置的本地時區） ----

export type TimelineRange = '7' | '30' | '90' | 'year' | 'all' | 'custom'

const pad2 = (value: number) => String(value).padStart(2, '0')
export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

// 本地日期 YYYY-MM-DD
export const dayKey = (date: Date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const endOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999)
// YYYY-MM-DD 轉成本地當天 0 點；格式或日期不合法回 null
function parseDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return dayKey(date) === value ? date : null
}

// 範圍起訖（含當天）。from 為 null 代表不設下限；自訂範圍的日期不合法或起日晚於迄日時回 null
export function rangeBounds(
  range: TimelineRange,
  now: Date,
  custom: { from: string; to: string } = { from: '', to: '' },
): { from: Date | null; to: Date } | null {
  if (range === 'custom') {
    const from = custom.from ? parseDay(custom.from) : null
    const to = custom.to ? parseDay(custom.to) : null
    if ((custom.from && !from) || (custom.to && !to)) return null
    if (from && to && from > to) return null
    return { from, to: endOfDay(to ?? now) }
  }
  const to = endOfDay(now)
  if (range === 'all') return { from: null, to }
  if (range === 'year') return { from: new Date(now.getFullYear(), 0, 1), to }
  const from = startOfDay(now)
  from.setDate(from.getDate() - (Number(range) - 1))
  return { from, to }
}

const weekStart = (date: Date) => {
  const start = startOfDay(date)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

// 每日（範圍不超過 90 天）或每週（週一開始）的筆數；start 是該格第一天的 YYYY-MM-DD，沒有紀錄的格子也列出
export function bucketRecords(times: string[], from: Date, to: Date) {
  const days = Math.ceil((to.getTime() - from.getTime()) / 86_400_000)
  const unit: 'day' | 'week' = days > 90 ? 'week' : 'day'
  const keyOf = (date: Date) => dayKey(unit === 'week' ? weekStart(date) : date)
  const counts = new Map<string, number>()
  for (const time of times) {
    const date = new Date(time)
    if (date < from || date > to) continue
    counts.set(keyOf(date), (counts.get(keyOf(date)) ?? 0) + 1)
  }
  const buckets: { start: string; count: number }[] = []
  for (let cursor = unit === 'week' ? weekStart(from) : startOfDay(from); cursor <= to; cursor.setDate(cursor.getDate() + (unit === 'week' ? 7 : 1))) {
    const start = dayKey(cursor)
    buckets.push({ start, count: counts.get(start) ?? 0 })
  }
  return { unit, buckets }
}
