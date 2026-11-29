import type { StarRecord } from '../api'
import { OUTCOME_LABEL, flowSteps } from '../flow'
import { classifyRecord, formatDateTime, KIND_LABEL } from '../starUtils'
import { RichText } from './RichText'
import { VERDICT_LABEL, isDue } from './TrackBlock'

type Props = {
  record: Omit<StarRecord, 'kind'>
  topic: string
  concepts?: string[]
  onOpen: () => void
}

// 閱讀用的卡片：先看判斷和行動，完整的思考步驟按一下才展開；結果與追蹤的判定標在上面
export function ReadCard({ record, topic, concepts = [], onOpen }: Props) {
  const kind = classifyRecord(record)
  const steps = flowSteps(record)
  const viewpoint = record.viewpoint?.trim()
  const conclusion = record.conclusion?.trim()
  return (
    <article className="read-card">
      <div className="record__meta">
        <button type="button" className="read-card__topic" onClick={onOpen}>
          {topic}
        </button>
        <span className="read-card__time">{formatDateTime(record.occurredAt)}</span>
      </div>
      <div className="read-card__badges">
        <span className={`compare__outcome compare__outcome--${record.outcome}`}>{OUTCOME_LABEL[record.outcome]}</span>
        <span className={`record__kind record__kind--${kind}`}>{KIND_LABEL[kind]}</span>
        {record.verdict ? (
          <span className={`track__badge track__badge--${record.verdict}`}>{VERDICT_LABEL[record.verdict]}</span>
        ) : (
          record.checkAt && <span className={isDue(record) ? 'track__badge track__badge--due' : 'track__badge'}>{isDue(record) ? '到期' : '追蹤中'}</span>
        )}
        {concepts.map((name) => (
          <span key={name} className="read-card__concept">
            {name}
          </span>
        ))}
      </div>
      {viewpoint || conclusion ? (
        <>
          {viewpoint && (
            <div className="read-card__main">
              <span className="read-card__label">判斷</span>
              <RichText text={viewpoint} />
            </div>
          )}
          {conclusion && (
            <div className="read-card__sub">
              <span className="read-card__label">行動與結果</span>
              <RichText text={conclusion} />
            </div>
          )}
        </>
      ) : (
        <RichText className="read-card__main" text={record.problem} />
      )}
      {record.verdictNote && <p className="track__note">事後：{record.verdictNote}</p>}
      {steps.length > 1 && (
        <details className="read-card__steps">
          <summary>完整的思考步驟（{steps.length} 步）</summary>
          <dl>
            {steps.map((step) => (
              <div key={step.key}>
                <dt>{step.label}</dt>
                <dd>
                  <RichText text={step.text} />
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </article>
  )
}
