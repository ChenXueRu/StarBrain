import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Universe } from './api'
import { blocks, clock, tokenize, universeGraph } from './universe'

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

test('手冊宇宙轉成關聯圖：版本是星雲，互相提到的條目只連一次', () => {
  const universe = {
    entries: [entry('HP01', 'HP', 'v0.1', ['HE01'], ['A-EP001-01']), entry('HE01', 'HE', 'v0.2', ['HP01']), entry('U1', 'U', 'v0.2')],
    versions: [
      { version: 'v0.1', entryIds: ['HP01'], cases: [{ id: 'PB-M', title: '記憶體：從需求假說到週期後段' }] },
      { version: 'v0.2', entryIds: ['HE01', 'U1'], cases: [] },
      { version: 'v0.3', entryIds: [], cases: [{ id: 'PB-X', title: 'x' }] },
    ],
  } as unknown as Universe
  const graph = universeGraph(universe)
  assert.deepEqual(
    graph.concepts.map((item) => [item.name, item.detail, item.starCount]),
    [
      ['記憶體', 'v0.1 加入 · HP01', 1],
      ['條目 HE01', 'v0.2 加入 · HE01～U1', 2],
    ],
  )
  assert.equal(graph.links.length, 1)
  const [hp, he, u] = graph.stars
  assert.equal(hp.topic, 'HP01 條目 HP01')
  assert.deepEqual(hp.conceptIds, ['v:v0.1'])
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
