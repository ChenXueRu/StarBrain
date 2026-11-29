import { Columns3, Link2, Pencil, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { createLink, deleteLink, deleteRecord, deleteStar, getGraph, getRelated, getStar, setStarConcepts, updateRecord, updateStar } from '../api'
import type { GraphStar, Outcome, RecordChanges, RelatedStar, StarChanges, StarDetail, StarLink, StarRecord } from '../api'
import { OUTCOME_LABEL, STEPS, flowSteps } from '../flow'
import { knownStar, takeStarDetail } from '../starCache'
import { formatDateTime, KIND_LABEL } from '../starUtils'
import { ConfirmDialog } from './ConfirmDialog'
import { Flow } from './Flow'
import { TrackBlock, VERDICT_LABEL, isDue } from './TrackBlock'

type Props = {
  starId: string
  initialRecordId?: string | null
  onClose: () => void
  onChanged: () => void
  // 打開相似事件的並排對比
  onCompare: (starId: string) => void
  // 比較同一事件的歷次判斷
  onCompareHistory: (starId: string) => void
  onOpenStar: (starId: string, recordId?: string) => void
}

const CONCEPT_MAX = 20
const CONCEPT_LIMIT = 8
const OUTCOMES: Outcome[] = ['success', 'failure', 'unknown']

type RecordItemProps = {
  record: StarRecord
  selected: boolean
  onSelect: () => void
  onSaveRecord: (changes: RecordChanges) => Promise<void>
  onDeleteRecord: () => Promise<void>
}

function RecordItem({ record, selected, onSelect, onSaveRecord, onDeleteRecord }: RecordItemProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({
    problem: record.problem,
    awareness: record.awareness ?? '',
    idea: record.idea ?? '',
    mindset: record.mindset ?? '',
    thinking: record.thinking ?? '',
    viewpoint: record.viewpoint ?? '',
    conclusion: record.conclusion ?? '',
    outcome: record.outcome,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const startEdit = () => {
    setDraft({
      problem: record.problem,
      awareness: record.awareness ?? '',
      idea: record.idea ?? '',
      mindset: record.mindset ?? '',
      thinking: record.thinking ?? '',
      viewpoint: record.viewpoint ?? '',
      conclusion: record.conclusion ?? '',
      outcome: record.outcome,
    })
    setError('')
    setEditing(true)
  }

  const saveEdit = async () => {
    const problem = draft.problem.trim()
    if (!problem) {
      setError('起因不能是空的')
      return
    }
    setSaving(true)
    setError('')
    try {
      const opt = (v: string) => (v.trim() === '' ? null : v.trim())
      await onSaveRecord({
        problem,
        awareness: opt(draft.awareness),
        idea: opt(draft.idea),
        mindset: opt(draft.mindset),
        thinking: opt(draft.thinking),
        viewpoint: opt(draft.viewpoint),
        conclusion: opt(draft.conclusion),
        outcome: draft.outcome,
      })
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
    } finally {
      setSaving(false)
    }
  }

  const quickOutcome = async (next: Outcome) => {
    if (next === record.outcome || saving) return
    setSaving(true)
    setError('')
    try {
      await onSaveRecord({ outcome: next })
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新結果失敗')
    } finally {
      setSaving(false)
    }
  }

  const [confirmDelete, setConfirmDelete] = useState(false)

  const removeRecord = async () => {
    setConfirmDelete(false)
    setSaving(true)
    setError('')
    try {
      await onDeleteRecord()
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗')
      setSaving(false)
    }
  }

  const summaryParts = [
    record.viewpoint?.trim() ? `判斷：${record.viewpoint.trim()}` : '',
    record.conclusion?.trim() ? `行動：${record.conclusion.trim()}` : '',
  ].filter(Boolean)

  return (
    <li className={selected ? 'record record--on' : 'record'}>
      <div className="record__meta">
        <span className="record__date">{formatDateTime(record.occurredAt)}</span>
        <span className={`compare__outcome compare__outcome--${record.outcome}`}>{OUTCOME_LABEL[record.outcome]}</span>
        <span className={`record__kind record__kind--${record.kind}`}>{KIND_LABEL[record.kind]}</span>
        {record.verdict !== null ? (
          <span className={`track__badge track__badge--${record.verdict}`}>{VERDICT_LABEL[record.verdict]}</span>
        ) : (
          record.checkAt !== null && <span className={isDue(record) ? 'track__badge track__badge--due' : 'track__badge'}>{isDue(record) ? '到期' : '追蹤中'}</span>
        )}
      </div>
      <button type="button" className="record__select" aria-pressed={selected} onClick={onSelect}>
        {record.problem}
        <span className="record__steps">{flowSteps(record).length} 步</span>
      </button>
      {summaryParts.length > 0 && <p className="record__summary">{summaryParts.join('｜')}</p>}
      {(record.aiAnswer ?? '').trim() !== '' && (
        <div className="ai-view">
          <span className="ai-view__label">AI 觀點</span>
          <p className="ai-view__text">{(record.aiAnswer ?? '').trim()}</p>
        </div>
      )}
      {editing ? (
        <div className="record__edit">
          {STEPS.map(({ key, label, hint }) => (
            <label className="field" key={key}>
              <span className="field__label">{label}</span>
              <textarea
                className="field__control"
                rows={key === 'problem' ? 2 : 2}
                value={draft[key]}
                placeholder={hint}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <div className="record__quick-outcome" role="group" aria-label="結果">
            {OUTCOMES.map((value) => (
              <button
                key={value}
                type="button"
                className={draft.outcome === value ? 'chip chip--on' : 'chip'}
                aria-pressed={draft.outcome === value}
                onClick={() => setDraft({ ...draft, outcome: value })}
              >
                {OUTCOME_LABEL[value]}
              </button>
            ))}
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="category-add">
            <button type="button" className="button" disabled={saving} onClick={() => void saveEdit()}>
              {saving ? '儲存中…' : '儲存'}
            </button>
            <button type="button" className="button" disabled={saving} onClick={() => setEditing(false)}>
              取消
            </button>
          </div>
        </div>
      ) : (
        selected && (
          <div className="record__actions">
            <div className="record__quick-outcome" role="group" aria-label="快速更新結果">
              {OUTCOMES.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={record.outcome === value ? 'chip chip--on' : 'chip'}
                  aria-pressed={record.outcome === value}
                  disabled={saving}
                  onClick={() => void quickOutcome(value)}
                >
                  {OUTCOME_LABEL[value]}
                </button>
              ))}
            </div>
            <div className="record__action-row">
              <button type="button" className="chip" disabled={saving} onClick={startEdit}>
                <Pencil size={13} /> 編輯紀錄
              </button>
              <button type="button" className="chip chip--danger" disabled={saving} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={13} /> 刪除
              </button>
            </div>
            <TrackBlock tracking={record} outcome={record.outcome} onSave={onSaveRecord} />
            {error && <p className="form-error">{error}</p>}
          </div>
        )
      )}
      <ConfirmDialog
        open={confirmDelete}
        title="刪除紀錄"
        message="確定要刪除這筆紀錄嗎？刪除後無法復原。"
        confirmLabel="刪除"
        danger
        onConfirm={() => void removeRecord()}
        onCancel={() => setConfirmDelete(false)}
      />
    </li>
  )
}

export function StarPanel({ starId, initialRecordId = null, onClose, onChanged, onCompare, onCompareHistory, onOpenStar }: Props) {
  // 關聯圖裡已經有主題：先用它畫出面板，只有紀錄要等網路
  const [summary] = useState(() => knownStar(starId))
  const [star, setStar] = useState<StarDetail | null>(null)
  const [related, setRelated] = useState<RelatedStar[]>([])
  const [topic, setTopic] = useState(summary?.topic ?? '')
  const [goal, setGoal] = useState(summary?.goal ?? '')
  const [newConcept, setNewConcept] = useState('')
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [recordId, setRecordId] = useState<string | null>(initialRecordId)
  const [confirmDeleteStar, setConfirmDeleteStar] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkQuery, setLinkQuery] = useState('')
  const [linkNote, setLinkNote] = useState('')
  const [allStars, setAllStars] = useState<GraphStar[]>([])
  const [links, setLinks] = useState<StarLink[]>([])

  useEffect(() => {
    setRecordId(initialRecordId)
  }, [initialRecordId])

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
    getGraph()
      .then((g) => {
        setAllStars(g.stars)
        setLinks(g.links.filter((l) => l.aId === starId || l.bId === starId))
      })
      .catch(() => {})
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

  const addManualLink = async (otherId: string) => {
    setError('')
    try {
      await createLink(starId, otherId, linkNote.trim() || undefined)
      setLinkOpen(false)
      setLinkQuery('')
      setLinkNote('')
      loadRelated()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '連結失敗')
    }
  }

  const removeManualLink = async (otherId: string) => {
    const found = links.find((l) => (l.aId === starId && l.bId === otherId) || (l.bId === starId && l.aId === otherId))
    if (!found) return
    setError('')
    try {
      await deleteLink(found.id)
      loadRelated()
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '取消連結失敗')
    }
  }

  const remove = async () => {
    if (!star) return
    setConfirmDeleteStar(false)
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

            {star && (
              <section className="settings-section">
                <div className="section-head">
                  <h3>相似與關聯事件</h3>
                  <button type="button" className="chip" onClick={() => setLinkOpen((open) => !open)}>
                    <Link2 size={14} /> {linkOpen ? '收起' : '手動連結'}
                  </button>
                </div>
                {linkOpen && (
                  <div className="link-picker">
                    <input
                      type="search"
                      className="field__control"
                      aria-label="搜尋要連結的事件"
                      placeholder="搜尋要連結的事件…"
                      value={linkQuery}
                      onChange={(e) => setLinkQuery(e.target.value)}
                    />
                    <input
                      className="field__control"
                      aria-label="連結備註"
                      placeholder="關聯原因（選填，例如：都因時間壓力急著下決定）"
                      maxLength={200}
                      value={linkNote}
                      onChange={(e) => setLinkNote(e.target.value)}
                    />
                    <ul className="link-picker__list">
                      {allStars
                        .filter((other) => other.id !== starId && (!linkQuery.trim() || other.topic.toLowerCase().includes(linkQuery.trim().toLowerCase())))
                        .slice(0, 8)
                        .map((other) => (
                          <li key={other.id}>
                            <button type="button" className="link-picker__item" onClick={() => void addManualLink(other.id)}>
                              <span>{other.topic}</span>
                              <small>{other.recordCount} 次</small>
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
                {related.length > 0 ? (
                  <>
                    <ul className="related">
                      {related.map((item) => (
                        <li key={item.star.id}>
                          <button type="button" className="link-button related__topic" onClick={() => onOpenStar(item.star.id)}>
                            {item.star.topic}
                          </button>
                          <span className="related__why">
                            {[item.shared.join('、'), item.linked ? '手動連結' : ''].filter(Boolean).join('｜') || '主題相近'}
                            {item.linked && (
                              <button
                                type="button"
                                className="related__unlink"
                                aria-label={`移除與「${item.star.topic}」的手動連結`}
                                onClick={() => void removeManualLink(item.star.id)}
                              >
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <button type="button" className="button related__compare" onClick={() => onCompare(starId)}>
                      <Columns3 size={16} /> 並排對比，找盲區
                    </button>
                  </>
                ) : (
                  <p className="panel__hint">還沒有相連的事件。加上概念或手動連結，就能並排比較。</p>
                )}
              </section>
            )}

            {star && star.records.length > 0 && (
              <section className="settings-section">
                <div className="section-head">
                  <h3>紀錄（{star.records.length}）</h3>
                  {star.records.length >= 2 && (
                    <button type="button" className="chip" onClick={() => onCompareHistory(starId)}>
                      <Columns3 size={14} /> 比較歷次判斷
                    </button>
                  )}
                </div>
                <ul className="record-list">
                  {[...star.records].reverse().map((record) => (
                    <RecordItem
                      key={record.id}
                      record={record}
                      selected={record.id === selectedRecord?.id}
                      onSelect={() => setRecordId(record.id)}
                      onSaveRecord={async (changes) => {
                        await updateRecord(record.id, changes)
                        await load()
                        onChanged()
                      }}
                      onDeleteRecord={async () => {
                        await deleteRecord(record.id)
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
                <button className="button button--danger star-panel__delete" onClick={() => setConfirmDeleteStar(true)}>
                  <Trash2 size={16} /> 刪除這件事
                </button>
              )}
            </section>
          </>
        )}
      </aside>
      <ConfirmDialog
        open={confirmDeleteStar}
        title="刪除事件"
        message={star ? `確定要刪除「${star.topic}」與它的 ${star.recordCount} 筆紀錄嗎？` : ''}
        confirmLabel="刪除"
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDeleteStar(false)}
      />
    </div>
  )
}
