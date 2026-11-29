import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSavedViews } from './savedViews'

test('存起來的篩選：不合格的項目略過，不認得的快速篩選當成全部', () => {
  assert.deepEqual(parseSavedViews('x'), [])
  assert.deepEqual(
    parseSavedViews([
      { id: 'a', name: ' 沒結論的事 ', query: '', filter: 'noConclusion', conceptId: '' },
      { id: 'b', name: '舊的', filter: 'nope' },
      { id: 'c', name: '  ' },
      { name: '沒有 id' },
      null,
    ]),
    [
      { id: 'a', name: '沒結論的事', query: '', filter: 'noConclusion', conceptId: '' },
      { id: 'b', name: '舊的', query: '', filter: 'all', conceptId: '' },
    ],
  )
})
