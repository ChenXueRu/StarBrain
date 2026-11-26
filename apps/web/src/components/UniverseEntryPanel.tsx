import { X } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import type { Universe } from '../api'
import { DISCLAIMER, KIND_NAME } from '../universe'
import { UniverseText } from './UniverseText'

type Props = {
  universe: Universe
  entryId: string
  onClose: () => void
  onOpenEntry: (id: string) => void
  onOpenCard: (id: string) => void
}

// 手冊的一條：上半是「他怎麼想」（推理），下半是出處卡片，點進去看「是否成真」
export function UniverseEntryPanel({ universe, entryId, onClose, onOpenEntry, onOpenCard }: Props) {
  const entry = universe.entries.find((item) => item.id === entryId)
  const markers = useMemo(() => new Map(universe.notes.markers.map((item) => [item.mark, item.meaning])), [universe])
  const entryIds = useMemo(() => new Set(universe.entries.map((item) => item.id)), [universe])
  const cardMarker = markers.get('【卡】')

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!entry) return null
  const text = { markers, entryIds, onOpenCard, onOpenEntry }

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel uentry" role="dialog" aria-label={`${entry.id} ${entry.title}`} onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2 className="star-panel__title">
            {entry.id}｜{entry.title}
          </h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="uentry__badges">
          <span className={`ubadge ubadge--${entry.kind}`}>{KIND_NAME[entry.kind]}</span>
          <span className="ubadge">{entry.version} 加入</span>
          {entry.nature && <span className="ubadge ubadge--nature">性質：{entry.nature}</span>}
        </div>
        <p className="star-panel__summary">{entry.summary}</p>

        <section className="uentry__section">
          <h3>他怎麼想（推理）</h3>
          <UniverseText body={entry.body} {...text} />
          {entry.supplements.map((item) => (
            <div key={`${item.version}-${item.title}`} className="uentry__supplement">
              <h4>
                {item.title} <span className="ubadge">{item.version}</span>
              </h4>
              <UniverseText body={item.body} {...text} />
            </div>
          ))}
        </section>

        {entry.cardIds.length > 0 && (
          <section className="uentry__section">
            <h3>出處卡片：是否成真（{entry.cardIds.length} 張）</h3>
            <p className="panel__hint">點卡片看核驗狀態、成立條件與反證。{cardMarker && `【卡】＝${cardMarker}。`}</p>
            <div className="uentry__chips">
              {entry.cardIds.map((id) => (
                <button key={id} type="button" className="chip" onClick={() => onOpenCard(id)}>
                  {id}
                </button>
              ))}
            </div>
          </section>
        )}

        {entry.related.length > 0 && (
          <section className="uentry__section">
            <h3>相關條目</h3>
            <div className="uentry__chips">
              {entry.related.map((id) => {
                const other = universe.entries.find((item) => item.id === id)
                return (
                  <button key={id} type="button" className="chip" onClick={() => onOpenEntry(id)}>
                    {id} {other?.title}
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <p className="udisclaimer">{DISCLAIMER}</p>
      </aside>
    </div>
  )
}
