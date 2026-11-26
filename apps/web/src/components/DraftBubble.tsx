import type { ReactNode } from 'react'
import type { Outcome, RecordKind } from '../api'
import type { FlowSource } from '../flow'
import { KIND_LABEL } from '../starUtils'
import { Flow } from './Flow'

type Props = {
  record: FlowSource
  outcome: Outcome
  kind: RecordKind
  topic: string
  // 記到既有事件時的主題；null 代表新的事件
  existingTopic: string | null
  onNewStar: () => void
  // AI 觀點：匯入 AI 對話時 AI 回答的摘要（沒有就是空字串）；要修改請用「展開編輯」
  aiAnswer?: string
  // 日期等欄位
  children: ReactNode
}

// 對話裡 AI 整理出來的草稿：直接顯示這件事的脈絡，會隨補充與回答即時更新
export function DraftBubble({ record, outcome, kind, topic, existingTopic, onNewStar, aiAnswer = '', children }: Props) {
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
      <Flow compact record={record} outcome={outcome} />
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
