import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { openDb } from './db.js'
import { FAILED, PROCESSED, parseDrop, processDropFile, startDropWatcher } from './drop.js'

// 虛構的範例內容
const FULL = {
  schema_version: 1,
  title: '週末要不要去露營',
  concepts: ['休閒', '天氣', '休閒'],
  trigger: '朋友週五才約',
  awareness: '',
  first_thought: null,
  perspectives: ['正反比較', '', '換位思考'],
  deliberation: '比較下雨的機率與裝備',
  judgment: '',
  action_result: '改成下週再去',
  source: 'gemini',
  created_at: '2026-11-26T21:17:00+08:00',
}

const quiet = () => {}

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'sb-drop-'))
}

describe('資料夾收件匣', () => {
  test('欄位對應：留白都存成 NULL，觀點陣列合成一段', () => {
    const entry = parseDrop(JSON.stringify(FULL))
    assert.equal(entry.topic, '週末要不要去露營')
    assert.deepEqual(entry.concepts, ['休閒', '天氣'])
    assert.deepEqual(entry.record, {
      problem: '朋友週五才約',
      awareness: null,
      idea: null,
      mindset: '正反比較、換位思考',
      thinking: '比較下雨的機率與裝備',
      viewpoint: null,
      conclusion: '改成下週再去',
      outcome: 'unknown',
      occurredAt: '2026-11-26T13:17:00.000Z',
    })
  })

  test('只有 title 也可以；起因留白時用 title', () => {
    const entry = parseDrop('﻿{"title":"只有標題","concepts":[],"perspectives":[]}', '2026-01-01T00:00:00.000Z')
    assert.equal(entry.record.problem, '只有標題')
    assert.equal(entry.record.mindset, null)
    assert.equal(entry.record.occurredAt, '2026-01-01T00:00:00.000Z')
  })

  test('不合法的內容', () => {
    assert.throws(() => parseDrop('{"title": '), /不是合法的 JSON/)
    assert.throws(() => parseDrop('[]'), /JSON 物件/)
    assert.throws(() => parseDrop('{"title":"  "}'), /缺少 title/)
    assert.throws(() => parseDrop('{"title":"a","schema_version":2}'), /schema_version/)
    assert.throws(() => parseDrop('{"title":"a","created_at":"昨天"}'), /created_at/)
    assert.throws(() => parseDrop('{"title":"a","concepts":"一個"}'), /concepts/)
  })

  test('匯入、移到 Processed、同內容不重複、同主題記到同一顆星、概念沿用', () => {
    const dir = tempDir()
    const db = openDb(':memory:')
    try {
      writeFileSync(join(dir, 'SB_1.json'), JSON.stringify(FULL))
      const first = processDropFile(db, dir, 'SB_1.json', quiet)
      assert.ok(first.ok)
      assert.ok(existsSync(join(dir, PROCESSED, 'SB_1.json')))
      assert.ok(!existsSync(join(dir, 'SB_1.json')))
      const record = db.prepare('SELECT * FROM records').get() as Record<string, unknown>
      assert.equal(record.source, 'ai')
      assert.equal(record.awareness, null)
      assert.equal(record.mindset, '正反比較、換位思考')
      assert.deepEqual(
        db.prepare('SELECT c.name FROM concepts c JOIN star_concepts sc ON sc.concept_id = c.id ORDER BY c.name').all().map((row) => row.name),
        ['休閒', '天氣'].sort(),
      )

      // 同一份內容再放一次：不新增紀錄，檔案一樣移走（同名加時間）
      writeFileSync(join(dir, 'SB_1.json'), JSON.stringify(FULL))
      const again = processDropFile(db, dir, 'SB_1.json', quiet)
      assert.ok(again.ok && again.result.duplicate)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number }).n, 1)
      assert.equal(readdirSync(join(dir, PROCESSED)).length, 2)

      // 同主題、不同內容：記到同一顆星，既有概念沿用（不分大小寫）
      writeFileSync(join(dir, 'SB_2.json'), JSON.stringify({ title: '週末要不要去露營', concepts: ['天氣', '預算'], action_result: '去了' }))
      const second = processDropFile(db, dir, 'SB_2.json', quiet)
      assert.ok(second.ok && !second.result.isNewStar)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM stars').get() as { n: number }).n, 1)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM concepts').get() as { n: number }).n, 3)
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('AI 改寫同一筆（同檔名、同 source、同 created_at、內容不同）：取代前一版，不另開事件', () => {
    const dir = tempDir()
    const db = openDb(':memory:')
    try {
      writeFileSync(join(dir, 'SB_x.json'), JSON.stringify(FULL))
      assert.ok(processDropFile(db, dir, 'SB_x.json', quiet).ok)
      // 雲端硬碟同名時可能加上「 (1)」
      writeFileSync(join(dir, 'SB_x (1).json'), JSON.stringify({ ...FULL, title: '週末要不要去露營：改寫版', concepts: ['戶外'], action_result: '改成下個月' }))
      const revised = processDropFile(db, dir, 'SB_x (1).json', quiet)
      assert.ok(revised.ok && revised.result.revised && !revised.result.duplicate)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM stars').get() as { n: number }).n, 1)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number }).n, 1)
      assert.equal((db.prepare('SELECT topic FROM stars').get() as { topic: string }).topic, '週末要不要去露營：改寫版')
      assert.equal((db.prepare('SELECT conclusion FROM records').get() as { conclusion: string }).conclusion, '改成下個月')
      assert.deepEqual(
        db.prepare('SELECT c.name FROM concepts c JOIN star_concepts sc ON sc.concept_id = c.id').all().map((row) => row.name),
        ['戶外'],
      )

      // created_at 不同就是另一筆
      writeFileSync(join(dir, 'SB_x.json'), JSON.stringify({ ...FULL, title: '另一件事', created_at: '2026-11-27T10:00:00+08:00' }))
      const other = processDropFile(db, dir, 'SB_x.json', quiet)
      assert.ok(other.ok && !other.result.revised && other.result.isNewStar)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number }).n, 2)
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('失敗：移到 Failed 並寫 .error.log，資料庫不變', () => {
    const dir = tempDir()
    const db = openDb(':memory:')
    try {
      writeFileSync(join(dir, 'SB_bad.json'), '{"concepts":["a"]}')
      const result = processDropFile(db, dir, 'SB_bad.json', quiet)
      assert.ok(!result.ok)
      assert.ok(existsSync(join(dir, FAILED, 'SB_bad.json')))
      assert.match(readFileSync(join(dir, FAILED, 'SB_bad.error.log'), 'utf8'), /缺少 title/)
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM stars').get() as { n: number }).n, 0)
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('監看：啟動時處理既有檔案，之後的新檔也會處理；不符合檔名的不動', async () => {
    const dir = tempDir()
    const db = openDb(':memory:')
    writeFileSync(join(dir, 'SB_old.json'), JSON.stringify({ title: '啟動前就在' }))
    writeFileSync(join(dir, 'notes.json'), JSON.stringify({ title: '不是 SB_ 開頭' }))
    let imported = 0
    const stop = startDropWatcher(db, dir, () => imported++, quiet)
    try {
      writeFileSync(join(dir, 'SB_new.json'), JSON.stringify({ title: '啟動後放進來' }))
      const deadline = Date.now() + 8000
      while (imported < 2 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100))
      assert.equal(imported, 2)
      assert.deepEqual(readdirSync(join(dir, PROCESSED)).sort(), ['SB_new.json', 'SB_old.json'])
      assert.ok(existsSync(join(dir, 'notes.json')))
    } finally {
      stop()
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
