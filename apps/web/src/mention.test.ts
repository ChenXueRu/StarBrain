import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyMention, matchStars, mentionQuery } from './mention'

const stars = [
  { id: 'a', topic: '報告被主管退回' },
  { id: 'b', topic: '主管臨時改需求' },
  { id: 'c', topic: '健身計畫中斷' },
]

test('@ 關鍵字：只認開頭或空白後面的 @', () => {
  assert.deepEqual(mentionQuery('跟上次 @主管', 7), { start: 4, query: '主管' })
  assert.deepEqual(mentionQuery('@', 1), { start: 0, query: '' })
  assert.equal(mentionQuery('寄到 a@b.com', 11), null)
  assert.equal(mentionQuery('@主管 已經打完空白', 12), null)
})

test('挑選與插入', () => {
  assert.deepEqual(
    matchStars(stars, '主管').map((star) => star.id),
    ['b', 'a'],
  )
  assert.equal(matchStars(stars, '').length, 3)
  const applied = applyMention('跟上次 @主管 很像', 4, 7, '報告被主管退回')
  assert.deepEqual(applied, { text: '跟上次 @報告被主管退回  很像', caret: 13 })
})
