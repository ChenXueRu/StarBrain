import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Universe, UniverseEntryKind } from '../api'
import { formatDateTime } from '../starUtils'
import { DISCLAIMER, KIND_NAME, REGION_NOTE } from '../universe'
import { Collapsible } from './Collapsible'

type Props = {
  universe: Universe
  onClose: () => void
  onOpenEntry: (id: string) => void
}

const KINDS: ('' | UniverseEntryKind)[] = ['', 'HP', 'HE', 'U']

// 手冊目錄：搜尋、依類別篩選，並列出版本來源、性質說明、引用標記、案例線與試跑紀錄
export function UniversePanel({ universe, onClose, onOpenEntry }: Props) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'' | UniverseEntryKind>('')

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const q = query.trim().toLowerCase()
  const matches = universe.entries.filter(
    (entry) =>
      (!kind || entry.kind === kind) &&
      (!q || [entry.id, entry.title, entry.summary, entry.body, ...entry.supplements.map((item) => item.body)].join(' ').toLowerCase().includes(q)),
  )
  const count = (k: UniverseEntryKind) => universe.entries.filter((entry) => entry.kind === k).length
  const { source } = universe

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" role="dialog" aria-label={`${universe.title}目錄`} onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>{universe.title}</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <p className="uabout__source">
          {source.title} {source.playbookVersion}（建置 {formatDateTime(source.playbookBuiltAt)}）· 卡片資料 {source.episodeCount} 集 {universe.cardCount} 張（建置{' '}
          {formatDateTime(source.cardsBuiltAt)}）· 匯入 {formatDateTime(universe.importedAt)}
        </p>
        <p className="udisclaimer">{DISCLAIMER}</p>

        <div className="uentry__chips" role="group" aria-label="條目類別">
          {KINDS.map((item) => (
            <button key={item || 'all'} type="button" className={kind === item ? 'chip chip--on' : 'chip'} aria-pressed={kind === item} onClick={() => setKind(item)}>
              {item ? `${KIND_NAME[item]} ${item}（${count(item)}）` : `全部（${universe.entries.length}）`}
            </button>
          ))}
        </div>
        <input
          className="uindex__search"
          type="search"
          value={query}
          placeholder="搜尋編號、標題或內容，例如 HP26、分母"
          aria-label="搜尋條目"
          onChange={(e) => setQuery(e.target.value)}
        />
        <p className="panel__hint" aria-live="polite">
          {matches.length} 條
        </p>
        <ul className="uindex">
          {matches.map((entry) => (
            <li key={entry.id}>
              <button type="button" onClick={() => onOpenEntry(entry.id)}>
                <span className="uindex__meta">
                  <strong>{entry.id}</strong>
                  <span className={`ubadge ubadge--${entry.kind}`}>{KIND_NAME[entry.kind]}</span>
                  <span className="ubadge">{entry.version}</span>
                </span>
                <span className="uindex__title">{entry.title}</span>
                <span className="uindex__summary">{entry.summary}</span>
              </button>
            </li>
          ))}
        </ul>

        <Collapsible title="性質與引用標記">
          {universe.notes.nature && <p>性質：{universe.notes.nature.replace(/`/g, '')}</p>}
          <dl className="ucard__facts">
            {universe.notes.markers.map((item) => (
              <div key={item.mark}>
                <dt>{item.mark}</dt>
                <dd>{item.meaning}</dd>
              </div>
            ))}
          </dl>
        </Collapsible>
        <Collapsible title={`版本與案例線（${universe.versions.length} 版）`}>
          <p className="panel__hint">{REGION_NOTE}</p>
          <ul className="uabout__list">
            {universe.versions.map((item) => (
              <li key={item.version}>
                <strong>{item.version}</strong> · {item.entryIds.length} 條
                {item.cases.length > 0 && ` · ${item.cases.map((c) => `${c.id} ${c.title}`).join('；')}`}
              </li>
            ))}
          </ul>
        </Collapsible>
        <Collapsible title={`試跑紀錄（${universe.trials.length} 次）`}>
          <ul className="uabout__list">
            {universe.trials.map((trial) => (
              <li key={trial.title}>
                {trial.title}
                {trial.result && <p className="panel__hint">{trial.result}</p>}
              </li>
            ))}
          </ul>
        </Collapsible>
        <p className="panel__hint">{universe.derived}</p>
      </aside>
    </div>
  )
}
