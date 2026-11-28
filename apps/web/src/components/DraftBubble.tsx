import type { ReactNode } from 'react'
import type { Outcome, RecordKind, StarRecord } from '../api'
import type { FlowSource } from '../flow'
import { OUTCOME_LABEL } from '../flow'
import { formatDateTime, KIND_LABEL } from '../starUtils'
import { Flow } from './Flow'

const OUTCOMES: Outcome[] = ['success', 'failure', 'unknown']

type Props = {
  record: FlowSource
  outcome: Outcome
  onOutcomeChange?: (next: Outcome) => void
  kind: RecordKind
  topic: string
  // 記到既有事件時的主題；null 代表新的事件
  existingTopic: string | null
  // 既有事件上一次的紀錄：幫助當下比對上次做出的判斷與結果
  lastRecord?: StarRecord | null
  onNewStar: () => void
  // AI 觀點：匯入 AI 對話時 AI 回答的摘要（沒有就是空字串）；要修改請用「展開編輯」
  aiAnswer?: string
  // 日期等欄位
  children: ReactNode
}

// 對話裡 AI 整理出來的草稿：直接顯示這件事的脈絡，會隨補充與回答即時更新
export function DraftBubble({
  record,
  outcome,
  onOutcomeChange,
  kind,
  topic,
  existingTopic,
  lastRecord,
  onNewStar,
  aiAnswer = '',
  children,
}: Props) {
  return (
    <section className="followup" aria-label="AI 整理結果">
      <div className="followup__info">
        <span className={`record__kind record__kind--${kind}`}>{KIND_LABEL[kind]}</span>
        <p className="followup__topic">{existingTopic ?? topic}</p>
        {existingTopic !== null && (
          <p className="followup__sub">
            記到以前遇過的事
            {/* AI 可能把不同的事併在一起，讓使用者一鍵改回新的事件 */}
            <button type="button" className="link-button" onClick={onNewStar}>
              改記成新的事件
            </button>
          </p>
        )}
      </div>
      {existingTopic !== null && lastRecord && (
        <div className="prev-judgment" aria-label="上次的判斷參考">
          <div className="prev-judgment__head">
            <span>上次紀錄（{formatDateTime(lastRecord.occurredAt)}）</span>
            <span className={`compare__outcome compare__outcome--${lastRecord.outcome}`}>{OUTCOME_LABEL[lastRecord.outcome]}</span>
          </div>
          {lastRecord.viewpoint?.trim() && <p>判斷：{lastRecord.viewpoint.trim()}</p>}
          {lastRecord.conclusion?.trim() && <p>行動：{lastRecord.conclusion.trim()}</p>}
          {!lastRecord.viewpoint?.trim() && !lastRecord.conclusion?.trim() && <p>起因：{lastRecord.problem}</p>}
        </div>
      )}
      <Flow compact record={record} outcome={outcome} />
      {onOutcomeChange && (
        <div className="followup__outcome" role="group" aria-label="快速切換結果">
          <span className="followup__outcome-label">結果</span>
          {OUTCOMES.map((value) => (
            <button
              key={value}
              type="button"
              className={outcome === value ? 'chip chip--on' : 'chip'}
              aria-pressed={outcome === value}
              onClick={() => onOutcomeChange(value)}
            >
              {OUTCOME_LABEL[value]}
            </button>
          ))}
        </div>
      )}
      {aiAnswer.trim() !== '' && (
        <div className="ai-view">
          <span className="ai-view__label">AI 觀點</span>
          <p className="ai-view__text">{aiAnswer.trim()}</p>
          <span className="ai-view__note">AI 說的，不算你自己的思考。</span>
        </div>
      )}
      {children}
    </section>
  )
}
