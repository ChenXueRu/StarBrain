import { Hono } from 'hono'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { transaction } from '../db.js'
import { HttpError, deleteRow, getRow, insertRow, now, parseBody, toJson } from '../http.js'
import { findSimilarStars, loadStar } from './stars.js'
import { listStars } from './stars.js'

// 關聯圖：星體因共同的「概念」相連，也可以手動連結兩顆星體

export const CONCEPT_NAME_MAX = 20
// 一顆星體最多掛幾個概念
export const STAR_CONCEPT_LIMIT = 8
export const conceptName = z.string().trim().min(1).max(CONCEPT_NAME_MAX)
export const linkNote = z.string().trim().max(200)

const namesSchema = z.strictObject({ names: z.array(conceptName).max(STAR_CONCEPT_LIMIT) })
const renameSchema = z.strictObject({ name: conceptName })
const linkSchema = z.strictObject({ aId: z.string(), bId: z.string(), note: linkNote.optional() })

// 沒有任何星體的概念不保留
const dropOrphans = (db: DatabaseSync) => db.exec('DELETE FROM concepts WHERE id NOT IN (SELECT concept_id FROM star_concepts)')

export function starConcepts(db: DatabaseSync, starId: string) {
  return db
    .prepare('SELECT c.id, c.name FROM concepts c JOIN star_concepts sc ON sc.concept_id = c.id WHERE sc.star_id = ? ORDER BY c.name')
    .all(starId) as { id: string; name: string }[]
}

// 依名稱設定星體的概念（不分大小寫，沒有的就新增）。replace：以這份清單取代；add：加到現有的後面，超過上限的不加
export function setStarConcepts(db: DatabaseSync, starId: string, names: string[], mode: 'replace' | 'add') {
  getRow(db, 'stars', starId)
  return transaction(db, () => applyStarConcepts(db, starId, names, mode))
}

// 同上，但不自己開交易：給已經在交易裡的呼叫者（例如資料夾收件匣一次寫入紀錄與概念）
export function applyStarConcepts(db: DatabaseSync, starId: string, names: string[], mode: 'replace' | 'add') {
  if (mode === 'replace') db.prepare('DELETE FROM star_concepts WHERE star_id = ?').run(starId)
  let count = starConcepts(db, starId).length
  const time = now()
  for (const raw of names) {
    const name = raw.trim()
    if (!name || count >= STAR_CONCEPT_LIMIT) continue
    let concept = db.prepare('SELECT id FROM concepts WHERE name = ?').get(name) as { id: string } | undefined
    if (!concept) {
      concept = { id: randomUUID() }
      insertRow(db, 'concepts', { id: concept.id, name, createdAt: time, updatedAt: time })
    }
    const added = db.prepare('INSERT OR IGNORE INTO star_concepts (star_id, concept_id) VALUES (?, ?)').run(starId, concept.id)
    count += Number(added.changes)
  }
  dropOrphans(db)
  return starConcepts(db, starId)
}

export function loadGraph(db: DatabaseSync) {
  const byStar = new Map<string, string[]>()
  for (const row of db.prepare('SELECT star_id, concept_id FROM star_concepts').all()) {
    const list = byStar.get(row.star_id as string) ?? []
    list.push(row.concept_id as string)
    byStar.set(row.star_id as string, list)
  }
  return {
    stars: listStars(db).map((star) => ({ ...star, conceptIds: byStar.get(star.id as string) ?? [] })),
    concepts: db
      .prepare(
        'SELECT c.id, c.name, COUNT(sc.star_id) AS star_count FROM concepts c JOIN star_concepts sc ON sc.concept_id = c.id GROUP BY c.id ORDER BY c.name',
      )
      .all()
      .map(toJson),
    links: db.prepare('SELECT * FROM star_links ORDER BY created_at, id').all().map(toJson),
  }
}

// 一次最多列幾件相似事件
const RELATED_LIMIT = 6

// 相似事件：共用概念的、手動連結的、主題文字相近的；各附最新一筆紀錄，讓畫面可以並排對比脈絡
export function loadRelated(db: DatabaseSync, starId: string) {
  const star = getRow(db, 'stars', starId)
  const found = new Map<string, { shared: string[]; linked: boolean; score: number }>()
  const entry = (id: string) => {
    if (!found.has(id)) found.set(id, { shared: [], linked: false, score: 0 })
    return found.get(id)!
  }
  const shared = db
    .prepare(
      `SELECT other.star_id, c.name FROM star_concepts mine
       JOIN star_concepts other ON other.concept_id = mine.concept_id AND other.star_id <> mine.star_id
       JOIN concepts c ON c.id = mine.concept_id
       WHERE mine.star_id = ? ORDER BY c.name`,
    )
    .all(starId) as { star_id: string; name: string }[]
  for (const row of shared) {
    const item = entry(row.star_id)
    item.shared.push(row.name)
    item.score += 10
  }
  for (const row of db.prepare('SELECT a_id, b_id FROM star_links WHERE a_id = ? OR b_id = ?').all(starId, starId)) {
    const item = entry((row.a_id === starId ? row.b_id : row.a_id) as string)
    item.linked = true
    item.score += 5
  }
  for (const { star: other, score } of findSimilarStars(db, star.topic as string, RELATED_LIMIT + 1)) {
    if (other.id !== starId) entry(other.id as string).score += score
  }
  const latest = db.prepare('SELECT * FROM records WHERE star_id = ? ORDER BY occurred_at DESC, created_at DESC, id DESC LIMIT 1')
  return [...found.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
    .slice(0, RELATED_LIMIT)
    .map(([id, { shared: names, linked }]) => {
      const { star: other, kinds } = loadStar(db, id)
      const row = latest.get(id)
      const record = row ? { ...toJson(row), kind: kinds.find((item) => item.id === row.id)?.kind } : null
      return { star: other, shared: names, linked, record }
    })
}

export function graphRoutes(db: DatabaseSync) {
  const app = new Hono()

  app.get('/', (c) => c.json(loadGraph(db)))

  app.get('/stars/:id/related', (c) => c.json(loadRelated(db, c.req.param('id'))))

  app.put('/stars/:id/concepts', async (c) => {
    const { names } = await parseBody(c, namesSchema)
    return c.json(setStarConcepts(db, c.req.param('id'), names, 'replace'))
  })

  // 改名；新名稱已經是另一個概念時，兩個合併成那一個
  app.patch('/concepts/:id', async (c) => {
    const id = c.req.param('id')
    getRow(db, 'concepts', id)
    const { name } = await parseBody(c, renameSchema)
    const same = db.prepare('SELECT id FROM concepts WHERE name = ? AND id <> ?').get(name, id) as { id: string } | undefined
    transaction(db, () => {
      if (same) {
        db.prepare('INSERT OR IGNORE INTO star_concepts (star_id, concept_id) SELECT star_id, ? FROM star_concepts WHERE concept_id = ?').run(same.id, id)
        db.prepare('DELETE FROM concepts WHERE id = ?').run(id)
      } else {
        db.prepare('UPDATE concepts SET name = ?, updated_at = ? WHERE id = ?').run(name, now(), id)
      }
    })
    return c.json(toJson(getRow(db, 'concepts', same?.id ?? id)))
  })

  app.delete('/concepts/:id', (c) => {
    deleteRow(db, 'concepts', c.req.param('id'))
    return c.body(null, 204)
  })

  // 手動連結兩顆星體；已經連過就回傳原本那一條
  app.post('/links', async (c) => {
    const body = await parseBody(c, linkSchema)
    if (body.aId === body.bId) throw new HttpError(400, '不能把星體連到自己')
    const [aId, bId] = [body.aId, body.bId].sort()
    for (const id of [aId, bId]) {
      if (!db.prepare('SELECT 1 FROM stars WHERE id = ?').get(id)) throw new HttpError(400, '找不到指定的星體')
    }
    const existing = db.prepare('SELECT * FROM star_links WHERE a_id = ? AND b_id = ?').get(aId, bId)
    if (existing) return c.json(toJson(existing))
    const id = randomUUID()
    insertRow(db, 'star_links', { id, aId, bId, note: body.note || null, createdAt: now() })
    return c.json(toJson(getRow(db, 'star_links', id)), 201)
  })

  app.delete('/links/:id', (c) => {
    deleteRow(db, 'star_links', c.req.param('id'))
    return c.body(null, 204)
  })

  return app
}
