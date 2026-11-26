import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareInsights, flowSteps, patternSummary, skippedSteps, stepText } from './flow'

const slow = { problem: '報告被退回', idea: '他沒看懂', mindset: '', mindsetFrameworks: ['換位思考'], viewpoint: '結論先寫', conclusion: '通過' }
const fast = { problem: '客戶需求誤解', idea: '他說不清楚', mindset: null, thinking: '  ', conclusion: '照原樣重做' }

test('flowSteps：只留有內容的步驟，順序固定；換角度包含框架名稱', () => {
  assert.deepEqual(flowSteps(slow).map((step) => step.label), ['起因', '第一念頭', '換角度', '判斷', '行動與結果'])
  assert.equal(stepText(slow, 'mindset'), '換位思考')
  assert.equal(stepText({ mindset: '站在主管立場', mindsetFrameworks: ['換位思考', '正反比較'] }, 'mindset'), '換位思考、正反比較｜站在主管立場')
  assert.deepEqual(flowSteps(fast).map((step) => step.key), ['problem', 'idea', 'conclusion'])
})

test('skippedSteps：自己跳過、別件事走過的步驟才算盲區', () => {
  assert.deepEqual(skippedSteps(fast, [slow]), ['mindset', 'viewpoint'])
  assert.deepEqual(skippedSteps(slow, [fast]), [])
  assert.deepEqual(skippedSteps(fast, []), [])
})

test('patternSummary：統計沒有換角度或推敲就行動的件數；不到兩件不歸納', () => {
  assert.equal(patternSummary([{ kind: 'fast', outcome: 'failure' }]), null)
  assert.equal(
    patternSummary([
      { kind: 'fast', outcome: 'failure' },
      { kind: 'fast', outcome: 'success' },
      { kind: 'slow', outcome: 'success' },
      { kind: 'incubating', outcome: 'unknown' },
    ]),
    '這 3 件事裡有 2 件沒有換角度或推敲就行動，其中 1 件結果不如預期。',
  )
  assert.equal(
    patternSummary([
      { kind: 'slow', outcome: 'success' },
      { kind: 'slow', outcome: 'failure' },
    ]),
    '這 2 件事都有停下來換角度或推敲。',
  )
})

test('compareInsights：找出未成功的事共同跳過的步驟、大家都沒走的步驟，以及還沒有結果的情況', () => {
  const base = { problem: '事', awareness: '有', idea: '有', mindset: '', thinking: '', viewpoint: '有', conclusion: '有' }
  const lines = compareInsights([
    { ...base, kind: 'fast', outcome: 'failure' },
    { ...base, thinking: '比較了三個選項', kind: 'slow', outcome: 'success' },
  ])
  assert.ok(lines[0].includes('1 件沒有換角度或推敲就行動'))
  assert.ok(lines.some((line) => line.includes('都沒有「換角度」')))
  assert.ok(lines.some((line) => line.includes('未成功的 1 件都跳過「推敲」') && line.includes('有 1 件走過')))

  const unknown = compareInsights([
    { ...base, kind: 'fast', outcome: 'unknown' },
    { ...base, kind: 'fast', outcome: 'unknown' },
  ])
  assert.ok(unknown.some((line) => line.includes('還沒有記下結果')))
  assert.ok(unknown.length <= 4)
  assert.deepEqual(compareInsights([{ ...base, kind: 'fast', outcome: 'failure' }]), [])
})
