import type { Outcome, RecordKind } from './api'

// 事件的脈絡：一筆紀錄走過的步驟。只顯示有內容的，所以每件事的步驟數不一樣

export const STEPS = [
  { key: 'problem', label: '起因', hint: '發生了什麼' },
  { key: 'awareness', label: '察覺', hint: '我察覺到什麼' },
  { key: 'idea', label: '第一念頭', hint: '第一個冒出的念頭（直覺）' },
  { key: 'mindset', label: '換角度', hint: '我用什麼角度去看' },
  { key: 'thinking', label: '推敲', hint: '實際推敲、比較選項' },
  { key: 'viewpoint', label: '判斷', hint: '我的判斷' },
  { key: 'conclusion', label: '行動與結果', hint: '最後做了什麼／產出' },
] as const

export type StepKey = (typeof STEPS)[number]['key']

export type FlowSource = Partial<Record<StepKey, string | null>> & { mindsetFrameworks?: string[] }

export const OUTCOME_LABEL: Record<Outcome, string> = { success: '成功', failure: '未成功', unknown: '還不知道' }

// 換角度包含選用的思維框架：「換位思考、正反比較｜補充文字」
export function stepText(record: FlowSource, key: StepKey): string {
  const text = (record[key] ?? '').trim()
  if (key !== 'mindset') return text
  return [(record.mindsetFrameworks ?? []).join('、'), text].filter((part) => part !== '').join('｜')
}

export function flowSteps(record: FlowSource) {
  return STEPS.map(({ key, label }) => ({ key, label, text: stepText(record, key) })).filter((step) => step.text !== '')
}

// 對比時的盲區：這一筆跳過、但其他事件至少有一件走過的步驟
export function skippedSteps(record: FlowSource, others: FlowSource[]): StepKey[] {
  return STEPS.map(({ key }) => key).filter(
    (key) => stepText(record, key) === '' && others.some((other) => stepText(other, key) !== ''),
  )
}

// 幾件相似的事放在一起看：有幾件沒有換角度或推敲就行動（快思考），其中幾件結果不如預期
export function patternSummary(records: { kind: RecordKind; outcome: Outcome }[]): string | null {
  const acted = records.filter((record) => record.kind !== 'incubating')
  if (acted.length < 2) return null
  const fast = acted.filter((record) => record.kind === 'fast')
  if (fast.length === 0) return `這 ${acted.length} 件事都有停下來換角度或推敲。`
  const failed = fast.filter((record) => record.outcome === 'failure').length
  const tail = failed > 0 ? `，其中 ${failed} 件結果不如預期` : ''
  return `這 ${acted.length} 件事裡有 ${fast.length} 件沒有換角度或推敲就行動${tail}。`
}

// 比較版面的觀察：只看每個步驟有沒有走、結果如何，不靠 AI。最多回傳四句
export function compareInsights(records: (FlowSource & { kind: RecordKind; outcome: Outcome })[]): string[] {
  if (records.length < 2) return []
  const lines: string[] = []
  const summary = patternSummary(records)
  if (summary) lines.push(summary)
  const has = (record: FlowSource, key: StepKey) => stepText(record, key) !== ''
  const failed = records.filter((record) => record.outcome === 'failure')
  const succeeded = records.filter((record) => record.outcome === 'success')
  // 起因每件事都有，不用比
  for (const { key, label } of STEPS.slice(1)) {
    const done = records.filter((record) => has(record, key)).length
    if (done === 0) {
      lines.push(`這 ${records.length} 件事都沒有「${label}」，可能是共同的盲區。`)
    } else if (failed.length > 0 && failed.every((record) => !has(record, key)) && succeeded.some((record) => has(record, key))) {
      const kept = succeeded.filter((record) => has(record, key)).length
      lines.push(`未成功的 ${failed.length} 件都跳過「${label}」；成功的 ${succeeded.length} 件裡有 ${kept} 件走過這一步。`)
    }
  }
  if (failed.length === 0 && succeeded.length === 0) lines.push('這幾件事都還沒有記下結果，補上之後才看得出成功與未成功差在哪一步。')
  return lines.slice(0, 4)
}
