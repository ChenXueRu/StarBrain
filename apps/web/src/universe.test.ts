import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Universe } from './api'
import { blocks, clock, compactEntryBody, extractHowToUse, tokenize, universeGraph } from './universe'

const entry = (id: string, kind: 'HP' | 'HE' | 'U', version: string, related: string[] = [], cardIds: string[] = []) => ({
  id,
  kind,
  title: `條目 ${id}`,
  summary: '',
  version,
  body: '',
  nature: '助手推論',
  cardIds,
  related,
  supplements: [],
})

test('手冊宇宙轉成關聯圖：案例線是星系，補充併回原本的星系，依大分區排，互相提到的條目只連一次', () => {
  const universe = {
    entries: [
      entry('HP01', 'HP', 'v0.1', ['HE01'], ['A-EP001-01']),
      entry('HE01', 'HE', 'v0.2', ['HP01']),
      entry('U1', 'U', 'v0.3'),
      entry('HP02', 'HP', 'v0.4'),
      entry('HP03', 'HP', 'v0.5'),
    ],
    versions: [
      { version: 'v0.1', entryIds: ['HP01'], cases: [{ id: 'PB-MEM', title: '記憶體：從需求假說到週期後段' }] },
      { version: 'v0.2', entryIds: ['HE01'], cases: [] },
      { version: 'v0.3', entryIds: ['U1'], cases: [{ id: 'PB-TRADE', title: '他自己的交易方法' }] },
      { version: 'v0.4', entryIds: ['HP02'], cases: [{ id: 'PB-MEM 補充', title: '記憶體品項' }] },
      { version: 'v0.5', entryIds: ['HP03'], cases: [{ id: 'PB-ZZZ', title: '沒歸類的：x' }] },
      { version: 'v0.6', entryIds: [], cases: [{ id: 'PB-X', title: 'x' }] },
    ],
  } as unknown as Universe
  const graph = universeGraph(universe)
  assert.deepEqual(
    graph.concepts.map((item) => [item.id, item.name, item.detail, item.starCount, item.region]),
    [
      ['t:PB-MEM', '記憶體', '產業題材｜v0.1、v0.4 加入 · HP01～HP02', 2, 'industry'],
      ['t:PB-TRADE', '他自己的交易方法', '交易與風控｜v0.3 加入 · U1', 1, 'trade'],
      ['v:v0.2', '反例', '反例｜v0.2 加入 · HE01', 1, 'counter'],
      ['t:PB-ZZZ', '沒歸類的', '其他｜v0.5 加入 · HP03', 1, 'other'],
    ],
  )
  assert.deepEqual(
    graph.regions?.map((item) => item.name),
    ['產業題材', '交易與風控', '反例', '其他'],
  )
  assert.equal(graph.links.length, 1)
  const [hp, he, u, hp2] = graph.stars
  assert.equal(hp.topic, 'HP01 條目 HP01')
  assert.deepEqual(hp.conceptIds, ['t:PB-MEM'])
  assert.deepEqual(hp2.conceptIds, ['t:PB-MEM'])
  assert.equal(he.fastFailureCount, 1)
  assert.equal(u.successCount, 1)
})

test('內文的標記、卡片與條目編號', () => {
  assert.deepEqual(tokenize('**出處**：A-EP001-01 1:00【卡】；見 HP02、C02-U14 與 [手冊](../x.md)'), [
    { type: 'bold', children: [{ type: 'text', text: '出處' }] },
    { type: 'text', text: '：' },
    { type: 'card', id: 'A-EP001-01' },
    { type: 'text', text: ' 1:00' },
    { type: 'mark', text: '【卡】' },
    { type: 'text', text: '；見 ' },
    { type: 'entry', id: 'HP02' },
    { type: 'text', text: '、C02-U14 與 手冊' },
  ])
})

test('內文分段：清單、表格', () => {
  const result = blocks('- **一句話**：甲\n  1. 第一步\n\n| 日期 | 說法 |\n|---|---|\n| 2025 | 乙 |\n結尾')
  assert.deepEqual(result, [
    { type: 'item', depth: 0, marker: '•', text: '**一句話**：甲' },
    { type: 'item', depth: 1, marker: '1.', text: '第一步' },
    { type: 'table', head: ['日期', '說法'], rows: [['2025', '乙']] },
    { type: 'p', text: '結尾' },
  ])
})

test('時間碼', () => {
  assert.equal(clock(148.37), '2:28')
  assert.equal(clock(3725), '1:02:05')
})

test('速讀模式：濾掉出處與表格，保留核心推理；並可萃取補充的「怎麼用」', () => {
  const body = [
    '- **一句話**：先看純度。',
    '- **推論步驟**：拆 BOM → 看營收占比。',
    '- **出處**：EP619 22:31【機】。',
    '',
    '| 日期 | 集數 | 他怎麼說 |',
    '|---|---|---|',
    '| 2025-01-01 | EP500 | 範例 |',
    '',
    '**怎麼用**：',
    '1. 先看純度。',
    '2. 再看規模。',
  ].join('\n')
  const compact = compactEntryBody(body)
  assert.ok(compact.includes('先看純度'))
  assert.ok(compact.includes('拆 BOM'))
  assert.ok(!compact.includes('EP619'))
  assert.ok(!compact.includes('| 日期 |'))
  const how = extractHowToUse(body)
  assert.equal(how, '1. 先看純度。\n2. 再看規模。')
  assert.equal(extractHowToUse('沒有這一段'), null)
})
