import { Columns3, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { deleteStar, getRelated, getStar, setStarConcepts, updateRecord, updateStar } from '../api'
import type { RecordChanges, RelatedStar, StarChanges, StarDetail, StarRecord } from '../api'
import { flowSteps } from '../flow'
import { knownStar, takeStarDetail } from '../starCache'
import { formatDateTime, KIND_LABEL } from '../starUtils'
import { Flow } from './Flow'

type Props = {
  starId: string
  onClose: () => void
  onChanged: () => void
  // 打開相似事件的並排對比
  onCompare: (starId: string) => void
  onOpenStar: (starId: string) => void
}

const CONCEPT_MAX = 20
const CONCEPT_LIMIT = 8

type RecordItemProps = {
  record: StarRecord
  selected: boolean
  onSelect: () => void
  // 儲存「換角度」後呼叫；失敗時丟出錯誤，由這裡顯示
  onSaveMindset: (changes: RecordChanges) => Promise<void>
}

function RecordItem({ record, selected, onSelect, onSaveMindset }: RecordItemProps) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState('')

  const startEdit = () => {
    setText(record.mindset ?? '')
    setError('')
    setEditing(true)
  }

  const saveEdit = async () => {
    try {
      const next = text.trim()
      await onSaveMindset({ mindset: next === '' ? null : next })
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
    }
  }

  return (
    <li className={selected ? 'record record--on' : 'record'}>
      <div className="record__meta">
        <span className="record__date">{formatDateTime(record.occurredAt)}</span>
        <span className={`record__kind record__kind--${record.kind}`}>{KIND_LABEL[record.kind]}</span>
      </div>
      <button type="button" className="record__select" aria-pressed={selected} onClick={onSelect}>
        {record.problem}
        <span className="record__steps">{flowSteps(record).length} 步</span>
      </button>
      {(record.aiAnswer ?? '').trim() !== '' && (
        <div className="ai-view">
          <span className="ai-view__label">AI 觀點</span>
          <p className="ai-view__text">{(record.aiAnswer ?? '').trim()}</p>
        </div>
      )}
      {editing ? (
        <div className="field record__edit">
          <span className="field__label">換角度</span>
          <textarea
            className="field__control"
            rows={2}
            aria-label="換角度補充"
            value={text}
            placeholder="補充（選填）"
            onChange={(e) => setText(e.target.value)}
          />
          {error && <p className="form-error">{error}</p>}
          <div className="category-add">
            <button type="button" className="button" onClick={() => void saveEdit()}>
              儲存
            </button>
            <button type="button" className="button" onClick={() => setEditing(false)}>
              取消
            </button>
          </div>
        </div>
      ) : (
        selected && (
          <button type="button" className="chip" onClick={startEdit}>
            補上換角度
          </button>
        )
      )}
    </li>
  )
}

export function StarPanel({ starId, onClose, onChanged, onCompare, onOpenStar }: Props) {
  // 關聯圖裡已經有主題：先用它畫出面板，只有紀錄要等網路
  const [summary] = useState(() => knownStar(starId))
  const [star, setStar] = useState<StarDetail | null>(null)
  const [related, setRelated] = useState<RelatedStar[]>([])
  const [topic, setTopic] = useState(summary?.topic ?? '')
  const [goal, setGoal] = useState(summary?.goal ?? '')
  const [newConcept, setNewConcept] = useState('')
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [recordId, setRecordId] = useState<string | null>(null)

  const applyDetail = useCallback((detail: StarDetail) => {
    setStar(detail)
    setTopic(detail.topic)
    setGoal(detail.goal ?? '')
  }, [])

  // 儲存後的重新載入一律現抓
  const load = useCallback(async () => applyDetail(await getStar(starId)), [starId, applyDetail])

  // 相似事件載入失敗時，仍可看這件事本身
  const loadRelated = useCallback(() => {
    getRelated(starId)
      .then(setRelated)
      .catch(() => setRelated([]))
  }, [starId])

  useEffect(() => {
    // 第一次載入接手點下去時就開始抓的那一份
    let ignore = false
    takeStarDetail(starId)
      .then((detail) => !ignore && applyDetail(detail))
      .catch((err) => !ignore && setLoadError(err instanceof Error ? err.message : '無法載入事件'))
    return () => {
      ignore = true
    }
  }, [starId, applyDetail])

  useEffect(loadRelated, [loadRelated])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 儲存欄位變更；成功後重新載入並通知關聯圖更新，失敗時把訊息顯示在面板內
  const save = async (changes: StarChanges) => {
    setError('')
    try {
      await updateStar(starId, changes)
      await load()
      onChanged()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
      return false
    }
  }

  const saveTopic = () => {
    if (!star) return
    const next = topic.trim()
    if (next === star.topic) return setTopic(star.topic)
    if (!next) {
      setTopic(star.topic)
      return setError('主題不能是空的')
    }
    void save({ topic: next })
  }

  const saveGoal = () => {
    if (!star) return
    const next = goal.trim()
    if (next === (star.goal ?? '').trim()) return setGoal(star.goal ?? '')
    void save({ goal: next === '' ? null : next })
  }

  // 概念改動後，關聯圖的連線與相似事件都會變
  const saveConcepts = async (names: string[]) => {
    setError('')
    try {
      await setStarConcepts(starId, names)
      await load()
      loadRelated()
      onChanged()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
      return false
    }
  }

  const addConcept = async () => {
    const name = newConcept.trim()
    if (!star || !name) return
    if (await saveConcepts([...star.concepts.map((concept) => concept.name), name])) setNewConcept('')
  }

  const remove = async () => {
    if (!star) return
    if (!window.confirm(`刪除「${star.topic}」與它的 ${star.recordCount} 筆紀錄？`)) return
    setError('')
    try {
      await deleteStar(starId)
      onChanged()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗')
    }
  }

  // Enter 送出（輸入法組字中不算）；欄位有改動時 Esc 只還原欄位，不關掉面板
  const onFieldKey = (e: KeyboardEvent<HTMLElement>, dirty: boolean, revert: () => void) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      e.currentTarget.blur()
    } else if (e.key === 'Escape' && dirty) {
      e.stopPropagation()
      revert()
    }
  }

  // 預設選最新一筆；選的那筆被刪掉或不存在時也回到最新
  const selectedRecord = star ? (star.records.find((record) => record.id === recordId) ?? star.records[star.records.length - 1] ?? null) : null
  // 詳細資料還沒回來時，用關聯圖裡的基本資料先畫
  const head = star ?? summary ?? null

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" role="dialog" aria-label="事件" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2 className="star-panel__title">{head?.topic ?? '事件'}</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        {loadError && <p className="form-error">{loadError}</p>}
        {head && (
          <>
            {star && (
              <div className="concepts" aria-label="概念">
                {star.concepts.map((concept) => (
                  <span key={concept.id} className="concepts__chip">
                    {concept.name}
                    <button
                      type="button"
                      aria-label={`移除概念 ${concept.name}`}
                      onClick={() => void saveConcepts(star.concepts.filter((item) => item.id !== concept.id).map((item) => item.name))}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {star.concepts.length < CONCEPT_LIMIT && (
                  <input
                    className="concepts__input"
                    aria-label="加上概念"
                    placeholder={star.concepts.length === 0 ? '＋ 加上概念，例如：溝通落差' : '＋ 概念'}
                    maxLength={CONCEPT_MAX}
                    value={newConcept}
                    onChange={(e) => setNewConcept(e.target.value)}
                    onBlur={() => void addConcept()}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void addConcept()
                      } else if (e.key === 'Escape' && newConcept !== '') {
                        e.stopPropagation()
                        setNewConcept('')
                      }
                    }}
                  />
                )}
              </div>
            )}

            {!star && !loadError && <p className="panel__hint">載入中…</p>}
            {selectedRecord && <Flow key={selectedRecord.id} record={selectedRecord} outcome={selectedRecord.outcome} />}

            {error && <p className="form-error">{error}</p>}

            {related.length > 0 && (
              <section className="settings-section">
                <h3>相似事件</h3>
                <ul className="related">
                  {related.map((item) => (
                    <li key={item.star.id}>
                      <button type="button" className="link-button related__topic" onClick={() => onOpenStar(item.star.id)}>
                        {item.star.topic}
                      </button>
                      <span className="related__why">
                        {[item.shared.join('、'), item.linked ? '手動連結' : ''].filter(Boolean).join('｜') || '主題相近'}
                      </span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="button related__compare" onClick={() => onCompare(starId)}>
                  <Columns3 size={16} /> 並排對比，找盲區
                </button>
              </section>
            )}

            {star && star.records.length > 0 && (
              <section className="settings-section">
                <h3>紀錄（{star.records.length}）</h3>
                <ul className="record-list">
                  {[...star.records].reverse().map((record) => (
                    <RecordItem
                      key={record.id}
                      record={record}
                      selected={record.id === selectedRecord?.id}
                      onSelect={() => setRecordId(record.id)}
                      onSaveMindset={async (changes) => {
                        await updateRecord(record.id, changes)
                        await load()
                        onChanged()
                      }}
                    />
                  ))}
                </ul>
              </section>
            )}

            <section className="settings-section">
              <h3>編輯</h3>
              <label className="field star-panel__field">
                <span className="field__label">主題</span>
                <input
                  className="field__control"
                  value={topic}
                  maxLength={200}
                  disabled={!star}
                  onChange={(e) => setTopic(e.target.value)}
                  onBlur={saveTopic}
                  onKeyDown={(e) => onFieldKey(e, topic !== head.topic, () => setTopic(head.topic))}
                />
              </label>

              <label className="field star-panel__field">
                <span className="field__label">目標</span>
                <textarea
                  className="field__control"
                  rows={2}
                  value={goal}
                  placeholder="這件事想達成什麼？"
                  disabled={!star}
                  onChange={(e) => setGoal(e.target.value)}
                  onBlur={saveGoal}
                  onKeyDown={(e) => {
                    // 目標可以換行，用 Shift+Enter 換行，Enter 直接儲存
                    if (e.shiftKey && e.key === 'Enter') return
                    onFieldKey(e, goal !== (head.goal ?? ''), () => setGoal(head.goal ?? ''))
                  }}
                />
              </label>

              {star && (
                <button className="button button--danger star-panel__delete" onClick={() => void remove()}>
                  <Trash2 size={16} /> 刪除這件事
                </button>
              )}
            </section>
          </>
        )}
      </aside>
    </div>
  )
}
