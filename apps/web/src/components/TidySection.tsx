import { useState } from 'react'
import { getGraph, renameConcept, setStarConcepts, tidyConceptsWithAi } from '../api'
import type { ConceptSuggestion } from '../api'
import { aiErrorMessage } from '../aiUtils'
import { Collapsible } from './Collapsible'

type Props = {
  // 套用一項建議後，關聯圖要重抓
  onChanged: () => void
}

const describe = (item: ConceptSuggestion) => {
  switch (item.kind) {
    case 'mergeConcept':
      return `把概念「${item.fromName}」合併進「${item.toName}」`
    case 'renameConcept':
      return `概念「${item.from}」改名為「${item.name}」`
    case 'addConcept':
      return `「${item.topic}」加上概念「${item.name}」`
    case 'removeConcept':
      return `「${item.topic}」拿掉概念「${item.name}」`
  }
}

// 設定面板裡的「整理我的宇宙」：請 AI 檢查所有事件與概念，列出建議；每一項都由使用者決定要不要套用，建議本身不改資料
export function TidySection({ onChanged }: Props) {
  const [items, setItems] = useState<ConceptSuggestion[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    setBusy(true)
    setError('')
    try {
      setItems((await tidyConceptsWithAi()).suggestions)
    } catch (err) {
      setItems(null)
      setError(aiErrorMessage(err, '整理失敗'))
    } finally {
      setBusy(false)
    }
  }

  const remove = (item: ConceptSuggestion) => setItems((list) => (list ?? []).filter((other) => other !== item))

  // 套用時以目前的資料為準：前面套用過的合併或改名可能已經換掉概念的名稱
  const applyOne = async (item: ConceptSuggestion) => {
    const graph = await getGraph()
      const nameOf = (id: string) => graph.concepts.find((concept) => concept.id === id)?.name
      if (item.kind === 'mergeConcept') {
        const target = nameOf(item.toId)
        if (!nameOf(item.fromId) || !target) throw new Error('這個概念已經不在了，略過這一項')
        // 改成已有的名稱就是合併
        await renameConcept(item.fromId, target)
      } else if (item.kind === 'renameConcept') {
        if (!nameOf(item.conceptId)) throw new Error('這個概念已經不在了，略過這一項')
        await renameConcept(item.conceptId, item.name)
      } else {
        const star = graph.stars.find((other) => other.id === item.starId)
        if (!star) throw new Error('這件事已經不在了，略過這一項')
        const names = star.conceptIds.map(nameOf).filter((name): name is string => !!name)
        if (item.kind === 'addConcept') {
          if (!names.some((name) => name.toLowerCase() === item.name.toLowerCase())) await setStarConcepts(star.id, [...names, item.name])
        } else {
          const drop = nameOf(item.conceptId) ?? item.name
          await setStarConcepts(
            star.id,
            names.filter((name) => name !== drop),
          )
        }
      }
  }

  const apply = async (item: ConceptSuggestion) => {
    setBusy(true)
    setError('')
    try {
      await applyOne(item)
      remove(item)
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '套用失敗')
    } finally {
      setBusy(false)
    }
  }

  // 依序套用全部；失敗的留在清單上，其餘照樣套用
  const applyAll = async () => {
    if (!items || items.length === 0) return
    setBusy(true)
    setError('')
    const failed: ConceptSuggestion[] = []
    for (const item of items) {
      try {
        await applyOne(item)
      } catch {
        failed.push(item)
      }
    }
    setItems(failed)
    if (failed.length > 0) setError(`有 ${failed.length} 項套用不了（概念或事件可能已經被前面的調整換掉），留在下面`)
    onChanged()
    setBusy(false)
  }

  return (
    <Collapsible title="整理我的宇宙">
      <p className="panel__hint">讓 AI 檢查所有事件與概念，建議合併重複的概念、改名、替事件補上或拿掉概念；每一項都由你決定要不要套用。</p>
      <div className="structure-actions">
        <button className="button" disabled={busy} onClick={() => void run()}>
          {busy && items === null ? '整理中…' : items === null ? '整理我的宇宙' : '重新檢查'}
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
      {items !== null && items.length === 0 && <p className="panel__hint">目前沒有需要調整的地方。</p>}
      {items !== null && items.length > 1 && (
        <div className="structure-actions">
          <button className="button" disabled={busy} onClick={() => void applyAll()}>
            {busy ? '套用中…' : `全部套用（${items.length} 項）`}
          </button>
        </div>
      )}
      {items !== null && items.length > 0 && (
        <ul className="tidy">
          {items.map((item, index) => (
            <li key={index} className="tidy__item">
              <p>{describe(item)}</p>
              {item.reason && <p className="tidy__reason">{item.reason}</p>}
              <div className="tidy__actions">
                <button className="button" disabled={busy} onClick={() => void apply(item)}>
                  套用
                </button>
                <button className="button" disabled={busy} onClick={() => remove(item)}>
                  略過
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Collapsible>
  )
}
