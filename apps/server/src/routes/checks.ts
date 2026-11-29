import { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import { now } from '../http.js'

// 追蹤判斷：到期該回來檢查的判斷、之後要檢查的，以及判定累積下來的準確度（依信心分組，看自己準不準）

type CheckRow = {
  id: string
  star_id: string
  topic: string
  problem: string
  viewpoint: string | null
  conclusion: string | null
  occurred_at: string
  outcome: string
  confidence: number | null
  check_at: string
  verdict: string | null
  verdict_note: string | null
  verdict_at: string | null
}

const UPCOMING_LIMIT = 20
// 忘了設追蹤：記下超過這麼多天、還沒有結果也沒在追蹤的紀錄，挑最近幾筆提醒
export const STALE_DAYS = 14
const STALE_LIMIT = 5

const toItem = (row: CheckRow) => ({
  recordId: row.id,
  starId: row.star_id,
  topic: row.topic,
  problem: row.problem,
  viewpoint: row.viewpoint,
  conclusion: row.conclusion,
  occurredAt: row.occurred_at,
  outcome: row.outcome,
  confidence: row.confidence,
  checkAt: row.check_at,
  verdict: row.verdict,
  verdictNote: row.verdict_note,
  verdictAt: row.verdict_at,
})

// 信心分組：說不準（沒填）、50% 以下、51～70%、71～85%、86% 以上
export const CONFIDENCE_BUCKETS = [
  { label: '沒填信心', min: null, max: null },
  { label: '50% 以下', min: 0, max: 50 },
  { label: '51～70%', min: 51, max: 70 },
  { label: '71～85%', min: 71, max: 85 },
  { label: '86% 以上', min: 86, max: 100 },
] as const

export function loadChecks(db: DatabaseSync, at = now()) {
  const select = `SELECT r.id, r.star_id, s.topic, r.problem, r.viewpoint, r.conclusion, r.occurred_at, r.outcome, r.confidence, r.check_at,
    r.verdict, r.verdict_note, r.verdict_at FROM records r JOIN stars s ON s.id = r.star_id`
  const due = (db.prepare(`${select} WHERE r.check_at IS NOT NULL AND r.verdict IS NULL AND r.check_at <= ? ORDER BY r.check_at, r.id`).all(at) as CheckRow[]).map(toItem)
  const upcoming = (
    db.prepare(`${select} WHERE r.check_at IS NOT NULL AND r.verdict IS NULL AND r.check_at > ? ORDER BY r.check_at, r.id LIMIT ?`).all(at, UPCOMING_LIMIT) as CheckRow[]
  ).map(toItem)
  const staleBefore = new Date(Date.parse(at) - STALE_DAYS * 86_400_000).toISOString()
  const stale = (
    db
      .prepare(`${select} WHERE r.check_at IS NULL AND r.verdict IS NULL AND r.outcome = 'unknown' AND r.occurred_at <= ? ORDER BY r.occurred_at DESC, r.id LIMIT ?`)
      .all(staleBefore, STALE_LIMIT) as CheckRow[]
  ).map(toItem)
  const judged = db.prepare('SELECT confidence, verdict FROM records WHERE verdict IS NOT NULL').all() as { confidence: number | null; verdict: string }[]
  const count = (list: typeof judged) => ({
    right: list.filter((item) => item.verdict === 'right').length,
    wrong: list.filter((item) => item.verdict === 'wrong').length,
    unsure: list.filter((item) => item.verdict === 'unsure').length,
  })
  const buckets = CONFIDENCE_BUCKETS.map(({ label, min, max }) => ({
    label,
    ...count(judged.filter((item) => (min === null ? item.confidence === null : item.confidence !== null && item.confidence >= min && item.confidence <= max))),
  })).filter((bucket) => bucket.right + bucket.wrong + bucket.unsure > 0)
  const tracking = (db.prepare('SELECT COUNT(*) AS n FROM records WHERE check_at IS NOT NULL AND verdict IS NULL').get() as { n: number }).n
  return { due, upcoming, stale, tracking, total: count(judged), buckets }
}

export function checksRoutes(db: DatabaseSync) {
  const app = new Hono()
  app.get('/', (c) => c.json(loadChecks(db)))
  return app
}
