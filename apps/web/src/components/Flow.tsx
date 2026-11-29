import type { Outcome } from '../api'
import { OUTCOME_LABEL, flowSteps } from '../flow'
import type { FlowSource } from '../flow'
import { RichText } from './RichText'

type Props = {
  record: FlowSource
  // 有結果才顯示在最後；還不知道就不顯示
  outcome?: Outcome
  // compact：對話裡的草稿預覽，字小一點
  compact?: boolean
}

// 一件事的來龍去脈：由上而下的步驟，只畫有內容的
export function Flow({ record, outcome, compact }: Props) {
  const steps = flowSteps(record)
  return (
    <ol className={compact ? 'flow flow--compact' : 'flow'} aria-label="事件脈絡">
      {steps.map((step) => (
        <li key={step.key} className="flow__step">
          <span className="flow__label">{step.label}</span>
          <RichText className="flow__text" text={step.text} />
        </li>
      ))}
      {outcome && outcome !== 'unknown' && (
        <li className={`flow__step flow__step--${outcome}`}>
          <span className="flow__label">結果</span>
          <p className="flow__text">{OUTCOME_LABEL[outcome]}</p>
        </li>
      )}
    </ol>
  )
}
