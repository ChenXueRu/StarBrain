import assert from 'node:assert/strict'
import { test } from 'node:test'
import { richTokens } from './richText'

test('粗體、程式碼、連結與裸網址；網址結尾的標點不算', () => {
  assert.deepEqual(richTokens('先看 **營收** 再看 `EPS`'), [
    { type: 'text', text: '先看 ' },
    { type: 'bold', children: [{ type: 'text', text: '營收' }] },
    { type: 'text', text: ' 再看 ' },
    { type: 'code', text: 'EPS' },
  ])
  assert.deepEqual(richTokens('來源 https://example.com/a?b=1。'), [
    { type: 'text', text: '來源 ' },
    { type: 'link', text: 'https://example.com/a?b=1', url: 'https://example.com/a?b=1' },
    { type: 'text', text: '。' },
  ])
  assert.deepEqual(richTokens('[報告](https://example.com/r)'), [{ type: 'link', text: '報告', url: 'https://example.com/r' }])
  // 不是 http(s) 的不變連結
  assert.deepEqual(richTokens('javascript:alert(1)'), [{ type: 'text', text: 'javascript:alert(1)' }])
})
