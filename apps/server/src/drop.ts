// 資料夾收件匣：別的工具（例如 Gemini）把整理好的事件存成 SB_*.json 放進一個資料夾（可以是 Google Drive 電腦版同步的資料夾），
// 後端看到新檔就寫進資料庫，成功的移到 Processed/，失敗的移到 Failed/ 並留一份 .error.log。
// 和 App 在同一個程式裡寫入，不會有兩個程式搶同一個資料庫檔的問題
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, watch, writeFileSync } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from './db.js'
import { insertRow, now } from './http.js'
import { CONCEPT_NAME_MAX, STAR_CONCEPT_LIMIT, applyStarConcepts } from './routes/graph.js'

export const DROP_PATTERN = /^SB_.*\.json$/i
export const PROCESSED = 'Processed'
export const FAILED = 'Failed'
const TOPIC_MAX = 200
// 檔案最後一次變動後等多久才讀（雲端硬碟可能還在寫）
const SETTLE_MS = 2000
// 資料夾監聽在雲端硬碟上不一定可靠，另外定期掃一次；資料夾還沒出現（雲端硬碟晚啟動）時也靠這個重試
const RESCAN_MS = 60_000
const MAX_BYTES = 1_000_000

export type DropEntry = {
  topic: string
  concepts: string[]
  // 這一筆是誰、哪個時間點寫的（source 與 created_at 原文）；同檔名又同一筆的改寫版用來取代前一版。沒寫 created_at 時是 null
  revisionOf: string | null
  record: {
    problem: string
    awareness: string | null
    idea: string | null
    mindset: string | null
    thinking: string | null
    viewpoint: string | null
    conclusion: string | null
    outcome: 'success' | 'failure' | 'unknown'
    occurredAt: string
  }
}

// 空字串、null、空陣列一律當成沒填
function optionalText(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null
  if (Array.isArray(value)) {
    const parts = value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
    if (value.some((item) => typeof item !== 'string')) throw new Error(`「${field}」的陣列只能放文字`)
    return parts.length > 0 ? parts.join('、') : null
  }
  if (typeof value !== 'string') throw new Error(`「${field}」必須是文字`)
  return value.trim() || null
}

const clip = (text: string, max: number) => Array.from(text).slice(0, max).join('')

// 檔案內容 → 一筆紀錄。只要求合法的 JSON 物件與 title，其餘欄位都可以留白
export function parseDrop(text: string, fallbackTime = now()): DropEntry {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^﻿/, ''))
  } catch (err) {
    throw new Error(`不是合法的 JSON：${err instanceof Error ? err.message : err}`)
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('最外層必須是一個 JSON 物件')
  const item = data as Record<string, unknown>
  if (item.schema_version !== undefined && item.schema_version !== 1) throw new Error(`不支援的 schema_version：${String(item.schema_version)}`)
  const title = optionalText(item.title, 'title')
  if (!title) throw new Error('缺少 title')

  const concepts: string[] = []
  if (item.concepts !== undefined && item.concepts !== null) {
    if (!Array.isArray(item.concepts)) throw new Error('「concepts」必須是文字陣列')
    for (const raw of item.concepts) {
      if (typeof raw !== 'string') throw new Error('「concepts」必須是文字陣列')
      const name = clip(raw.trim(), CONCEPT_NAME_MAX)
      if (name && !concepts.some((other) => other.toLowerCase() === name.toLowerCase())) concepts.push(name)
    }
  }

  const outcome = item.outcome === undefined || item.outcome === null || item.outcome === '' ? 'unknown' : item.outcome
  if (outcome !== 'success' && outcome !== 'failure' && outcome !== 'unknown') throw new Error('「outcome」只能是 success、failure 或 unknown')

  let occurredAt = fallbackTime
  const created = optionalText(item.created_at, 'created_at')
  if (created) {
    if (Number.isNaN(Date.parse(created))) throw new Error(`「created_at」不是有效的日期時間：${created}`)
    occurredAt = new Date(created).toISOString()
  }

  const source = typeof item.source === 'string' ? item.source.trim() : ''
  return {
    topic: clip(title, TOPIC_MAX),
    concepts: concepts.slice(0, STAR_CONCEPT_LIMIT),
    revisionOf: created ? `${source}|${created}` : null,
    record: {
      // 起因沒寫時用標題，紀錄才有內容可看
      problem: optionalText(item.trigger, 'trigger') ?? title,
      awareness: optionalText(item.awareness, 'awareness'),
      idea: optionalText(item.first_thought, 'first_thought'),
      mindset: optionalText(item.perspectives, 'perspectives'),
      thinking: optionalText(item.deliberation, 'deliberation'),
      viewpoint: optionalText(item.judgment, 'judgment'),
      conclusion: optionalText(item.action_result, 'action_result'),
      outcome,
      occurredAt,
    },
  }
}

export type DropResult = { starId: string; recordId: string; isNewStar: boolean; duplicate: boolean; revised: boolean; concepts: string[] }

// 同一筆的識別：檔名（去掉雲端硬碟同名時加的「 (1)」）＋ source ＋ created_at
const revisionRef = (file: string, revisionOf: string) =>
  `drop-rev-${createHash('sha256')
    .update(`${file.replace(/ \(\d+\)(?=\.json$)/i, '').toLowerCase()}|${revisionOf}`)
    .digest('hex')
    .slice(0, 40)}`

// 寫入資料庫（一個交易）：主題完全相同（不分大小寫）的事件就記到那顆星底下，否則新增一顆星。
// 同一份內容重複放進來不會記兩次；AI 改寫同一筆（檔名、source、created_at 都一樣，內容不同）時，用新版本取代前一版，不另開事件
export function importDrop(db: DatabaseSync, entry: DropEntry, contentHash: string, file = ''): DropResult {
  // 舊的紀錄用內容雜湊當 client_ref
  const contentRef = `drop-${contentHash.slice(0, 40)}`
  const find = (ref: string) => db.prepare('SELECT id, star_id FROM records WHERE client_ref = ?').get(ref) as { id: string; star_id: string } | undefined
  const same = find(contentRef)
  if (same) return { starId: same.star_id, recordId: same.id, isNewStar: false, duplicate: true, revised: false, concepts: [] }
  const clientRef = file && entry.revisionOf ? revisionRef(file, entry.revisionOf) : contentRef
  const earlier = clientRef === contentRef ? undefined : find(clientRef)
  if (earlier) return reviseDrop(db, entry, earlier)
  return transaction(db, () => {
    const time = now()
    const same = db.prepare('SELECT id FROM stars WHERE lower(trim(topic)) = lower(?) ORDER BY created_at LIMIT 1').get(entry.topic) as
      | { id: string }
      | undefined
    const starId = same?.id ?? randomUUID()
    if (!same) insertRow(db, 'stars', { id: starId, topic: entry.topic, createdAt: time, updatedAt: time })
    else db.prepare('UPDATE stars SET updated_at = ? WHERE id = ?').run(time, starId)
    const recordId = randomUUID()
    insertRow(db, 'records', { id: recordId, starId, ...entry.record, source: 'ai', clientRef, createdAt: time, updatedAt: time })
    const concepts = entry.concepts.length > 0 ? applyStarConcepts(db, starId, entry.concepts, 'add').map((c) => c.name) : []
    return { starId, recordId, isNewStar: !same, duplicate: false, revised: false, concepts }
  })
}

// 改寫版取代前一版：紀錄內容整份換新；那顆星只有這一筆紀錄時，標題與概念也換成新版的，否則只補上新的概念
function reviseDrop(db: DatabaseSync, entry: DropEntry, earlier: { id: string; star_id: string }): DropResult {
  return transaction(db, () => {
    const time = now()
    const r = entry.record
    const previous = db.prepare('SELECT * FROM records WHERE id = ?').get(earlier.id) as Record<string, unknown>
    const unchanged =
      previous.problem === r.problem &&
      previous.awareness === r.awareness &&
      previous.idea === r.idea &&
      previous.mindset === r.mindset &&
      previous.thinking === r.thinking &&
      previous.viewpoint === r.viewpoint &&
      previous.conclusion === r.conclusion &&
      previous.outcome === r.outcome &&
      previous.occurred_at === r.occurredAt
    db.prepare(
      'UPDATE records SET problem = ?, awareness = ?, idea = ?, mindset = ?, thinking = ?, viewpoint = ?, conclusion = ?, outcome = ?, occurred_at = ?, updated_at = ? WHERE id = ?',
    ).run(r.problem, r.awareness, r.idea, r.mindset, r.thinking, r.viewpoint, r.conclusion, r.outcome, r.occurredAt, time, earlier.id)
    const only = (db.prepare('SELECT COUNT(*) AS n FROM records WHERE star_id = ?').get(earlier.star_id) as { n: number }).n === 1
    const topic = db.prepare('SELECT topic FROM stars WHERE id = ?').get(earlier.star_id) as { topic: string }
    if (only) db.prepare('UPDATE stars SET topic = ?, updated_at = ? WHERE id = ?').run(entry.topic, time, earlier.star_id)
    else db.prepare('UPDATE stars SET updated_at = ? WHERE id = ?').run(time, earlier.star_id)
    const concepts = only || entry.concepts.length > 0 ? applyStarConcepts(db, earlier.star_id, entry.concepts, only ? 'replace' : 'add').map((c) => c.name) : []
    return {
      starId: earlier.star_id,
      recordId: earlier.id,
      isNewStar: false,
      duplicate: unchanged && (!only || topic.topic === entry.topic),
      revised: true,
      concepts,
    }
  })
}

// 移到子資料夾；同名檔已存在就在檔名後面加時間
function moveTo(dir: string, file: string, folder: string) {
  const target = join(dir, folder)
  mkdirSync(target, { recursive: true })
  let dest = join(target, file)
  if (existsSync(dest)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    dest = join(target, `${basename(file, extname(file))}_${stamp}${extname(file)}`)
  }
  renameSync(join(dir, file), dest)
  return dest
}

// 處理一個檔案：成功移到 Processed/，失敗移到 Failed/ 並寫 .error.log
export function processDropFile(db: DatabaseSync, dir: string, file: string, log: (message: string) => void = console.log) {
  const path = join(dir, file)
  try {
    if (statSync(path).size > MAX_BYTES) throw new Error(`檔案太大（超過 ${MAX_BYTES} bytes）`)
    const buffer = readFileSync(path)
    const entry = parseDrop(buffer.toString('utf8'))
    const result = importDrop(db, entry, createHash('sha256').update(buffer).digest('hex'), file)
    moveTo(dir, file, PROCESSED)
    const what = result.revised ? '改寫版，取代同一筆的前一版' : result.isNewStar ? '新事件' : '記到既有事件'
    log(
      result.duplicate
        ? `資料夾收件匣：${file} 已經匯入過，只移到 ${PROCESSED}/`
        : `資料夾收件匣：已匯入 ${file}（${what}「${entry.topic}」${result.concepts.length ? `，概念 ${result.concepts.join('、')}` : ''}）`,
    )
    return { ok: true as const, result }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    try {
      const dest = moveTo(dir, file, FAILED)
      writeFileSync(`${dest.slice(0, -extname(dest).length)}.error.log`, `${new Date().toISOString()}\n${file}\n${message}\n`)
    } catch (moveErr) {
      // 檔案可能被雲端硬碟鎖住，下次掃描再試
      log(`資料夾收件匣：${file} 無法移動（${moveErr instanceof Error ? moveErr.message : moveErr}），稍後再試`)
      return { ok: false as const, error: message, retry: true }
    }
    log(`資料夾收件匣：${file} 匯入失敗，已移到 ${FAILED}/：${message}`)
    return { ok: false as const, error: message, retry: false }
  }
}

// 監聽資料夾：啟動時先掃一次，之後看到 SB_*.json 有變動就等它穩定 2 秒再處理；每分鐘也再掃一次
export function startDropWatcher(db: DatabaseSync, dir: string, onImported: () => void = () => {}, log: (message: string) => void = console.log) {
  const timers = new Map<string, NodeJS.Timeout>()
  let watcher: FSWatcher | null = null
  let warned = false

  const handle = (file: string) => {
    if (!DROP_PATTERN.test(file)) return
    clearTimeout(timers.get(file))
    timers.set(
      file,
      setTimeout(() => {
        timers.delete(file)
        if (!existsSync(join(dir, file))) return
        // 還在變大就再等一下
        const size = statSync(join(dir, file)).size
        setTimeout(() => {
          if (!existsSync(join(dir, file))) return
          if (statSync(join(dir, file)).size !== size) return handle(file)
          if (processDropFile(db, dir, file, log).ok) onImported()
        }, 300)
      }, SETTLE_MS),
    )
  }

  const scan = () => {
    if (!existsSync(dir)) {
      if (!warned) log(`資料夾收件匣：找不到 ${dir}，雲端硬碟可能還沒啟動，之後每分鐘再試`)
      warned = true
      watcher?.close()
      watcher = null
      return
    }
    warned = false
    for (const folder of [PROCESSED, FAILED]) mkdirSync(join(dir, folder), { recursive: true })
    if (!watcher) {
      try {
        watcher = watch(dir, (_event, name) => name && handle(name.toString()))
        watcher.on('error', () => {
          watcher?.close()
          watcher = null
        })
        log(`資料夾收件匣：監看 ${dir}`)
      } catch {
        watcher = null
      }
    }
    for (const file of readdirSync(dir)) if (!timers.has(file)) handle(file)
  }

  scan()
  const interval = setInterval(scan, RESCAN_MS)
  return () => {
    clearInterval(interval)
    watcher?.close()
    for (const timer of timers.values()) clearTimeout(timer)
  }
}
