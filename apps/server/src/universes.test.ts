import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { createApp } from './app.js'
import { openDb } from './db.js'
import { convertPlaybook, findCardIds, findEntryIds, parseWindowData, readNotes } from './universes/playbook.js'

// 測試用的虛構手冊與卡片
const MARKDOWN = `# 測試推理手冊

建立日：2026-01-01｜版本：v0.1｜性質：每條模式本身是\`助手推論\`（從節目歸納），引用的節目內容是\`本人說法\`。

## 引用標記

- 【聽】使用者聽過原音。
- 【機】機器稿，沒人聽過。

---

## 模式

**引用標記補充**：【卡】＝已審卡片摘要（未核聽），後附卡片 ID。
`

const PLAYBOOK = {
  built_at: '2026-01-02T10:00:00+08:00',
  source: 'x.md',
  latest_version: 'v0.2',
  entries: [
    { id: 'HP01', kind: 'HP', title: '先看需求', summary: '一句話一', version: 'v0.1', body: '- **出處**：EP001 A-EP001-01 1:00【卡】；相關 HP02、C02-U14' },
    { id: 'HP02', kind: 'HP', title: '再看產能', summary: '一句話二', version: 'v0.1', body: '見 HP01；B-EXP-EP002-03 與不存在的 A-EP999-01' },
    { id: 'HE01', kind: 'HE', title: '反例', summary: '一句話三', version: 'v0.2', body: '沒有引用' },
  ],
  supplements: [{ target: 'HE01', title: 'HE01 補充', version: 'v0.2', body: '後來在 C2-EP003-02 又說了一次' }],
  cases: [{ id: 'PB-X', title: '虛構案例線', version: 'v0.1' }],
  trials: [{ title: '試跑 1', result: '命中 3 項', path: '../trial-01.md' }],
}

const LIBRARY = {
  updated: '2026-01-01',
  built_at: '2026-01-01T09:00:00+08:00',
  episode_count: 3,
  cards: [
    { id: 'A-EP001-01', episode: 1, source_id: 'S1', publication_date: '2025-01-01', start: 60, end: 90, summary: '摘要一', summary_nature: '助手推論', tags: ['甲'], claim_type: '本人說法', conditions: ['條件甲', '條件乙'], uncertainties: '未核聽', verification: '機器稿待核', support: 'S1 / EP001', alternative_interpretation: '可能聽錯', refutation: '原音不符就撤回', raw_text: '原始機器字詞' },
    { id: 'B-EXP-EP002-03', episode: 2, source_id: 'S2', publication_date: '2025-01-02', start: 0, end: 10, summary: '摘要二', summary_nature: '助手推論', tags: [], claim_type: '第三方轉述', claim_components: [{ nature: '第三方轉述' }, '本人說法'], conditions: '', uncertainties: '', verification: '', review_status: '文字審查完成', support: '', alternative_interpretation: '', refutation: '' },
    { id: 'C2-EP003-02', episode: 3, source_id: 'S3', publication_date: '2025-01-03', start: 5, end: 6, summary: '摘要三', summary_nature: '助手推論', tags: [], claim_type: '本人說法', conditions: '', uncertainties: '', verification: '', support: '', alternative_interpretation: '', refutation: '' },
  ],
}

const convert = () =>
  convertPlaybook({ playbook: PLAYBOOK, library: LIBRARY, markdown: MARKDOWN, files: [{ path: 'a', sha256: 'b' }], importedAt: '2026-01-03T00:00:00Z', id: 'test-book' })

describe('推理手冊轉換', () => {
  test('解析 window.X = {...} 檔案而不執行', () => {
    assert.deepEqual(parseWindowData('window.PLAYBOOK_DATA = {"a":1};\n', 'PLAYBOOK_DATA'), { a: 1 })
    assert.throws(() => parseWindowData('var x = 1', 'PLAYBOOK_DATA'))
  })

  test('找卡片與條目編號，不把 C02-U14 裡的 U14 當條目', () => {
    assert.deepEqual(findCardIds('A-EP001-01、B-EXP-EP002-03；C2-EP003-02'), ['A-EP001-01', 'B-EXP-EP002-03', 'C2-EP003-02'])
    assert.deepEqual(findEntryIds('HP01、HE10、U3，C02-U14 與 G33'), ['HP01', 'HE10', 'U3'])
  })

  test('手冊開頭的性質說明與引用標記照原文取出', () => {
    const notes = readNotes(MARKDOWN)
    assert.equal(notes.entryNature, '助手推論')
    assert.equal(notes.citedNature, '本人說法')
    assert.deepEqual(
      notes.markers.map((item) => item.mark),
      ['【聽】', '【機】', '【卡】'],
    )
  })

  test('條目、補充、版本與卡片', () => {
    const { universe, cards } = convert()
    assert.equal(universe.title, '測試推理手冊')
    assert.equal(universe.source.title, '測試推理手冊')
    assert.equal(convertPlaybook({ playbook: PLAYBOOK, library: LIBRARY, markdown: MARKDOWN, files: [], importedAt: '', title: '另取的名字' }).universe.title, '另取的名字')
    assert.equal(universe.source.playbookVersion, 'v0.2')
    assert.equal(universe.source.playbookBuiltAt, '2026-01-02T10:00:00+08:00')
    assert.equal(universe.source.cardsBuiltAt, '2026-01-01T09:00:00+08:00')
    const [hp01, hp02, he01] = universe.entries
    assert.equal(hp01.nature, '助手推論')
    assert.deepEqual(hp01.cardIds, ['A-EP001-01'])
    assert.deepEqual(hp01.related, ['HP02'])
    // 卡片資料裡沒有的編號不列
    assert.deepEqual(hp02.cardIds, ['B-EXP-EP002-03'])
    // 補充裡引用的卡片也算
    assert.deepEqual(he01.cardIds, ['C2-EP003-02'])
    assert.equal(he01.supplements[0].title, 'HE01 補充')
    assert.deepEqual(universe.versions, [
      { version: 'v0.1', entryIds: ['HP01', 'HP02'], cases: [{ id: 'PB-X', title: '虛構案例線' }] },
      { version: 'v0.2', entryIds: ['HE01'], cases: [] },
    ])
    assert.deepEqual(universe.trials, [{ title: '試跑 1', result: '命中 3 項' }])
    assert.equal(cards[0].conditions, '條件甲；條件乙')
    assert.equal(cards[1].claimType, '第三方轉述、本人說法')
    assert.equal(cards[1].reviewStatus, '文字審查完成')
    assert.equal(cards[0].reviewStatus, null)
    // 機器原詞不帶進來
    assert.ok(!('raw_text' in cards[0]) && !('rawText' in cards[0]))
  })

  test('唯讀 API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-universes-'))
    try {
      const { universe, cards } = convert()
      mkdirSync(join(dir, universe.id))
      writeFileSync(join(dir, universe.id, 'universe.json'), JSON.stringify(universe))
      writeFileSync(join(dir, universe.id, 'cards.json'), JSON.stringify(cards))
      const app = createApp(openDb(':memory:'), { universesDir: dir })
      const list = await (await app.request('/api/universes')).json()
      assert.equal(list.length, 1)
      assert.equal(list[0].entryCount, 3)
      assert.equal(list[0].source.playbookVersion, 'v0.2')
      const got = await (await app.request('/api/universes/test-book')).json()
      assert.equal(got.entries.length, 3)
      const card = await app.request('/api/universes/test-book/cards/A-EP001-01')
      assert.equal(card.status, 200)
      assert.equal((await card.json()).summary, '摘要一')
      assert.equal((await app.request('/api/universes/test-book/cards/A-EP999-01')).status, 404)
      assert.equal((await app.request('/api/universes/nope')).status, 404)
      assert.equal((await app.request('/api/universes/..%2F..')).status, 404)
      // 只能讀
      assert.equal((await app.request('/api/universes/test-book', { method: 'DELETE' })).status, 404)
      // 沒設定資料夾就沒有任何匯入的宇宙
      assert.deepEqual(await (await createApp(openDb(':memory:')).request('/api/universes')).json(), [])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
