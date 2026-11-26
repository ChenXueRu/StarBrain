import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getUniverseCard } from '../api'
import type { UniverseCard } from '../api'
import { clock } from '../universe'

type Props = {
  universeId: string
  cardId: string
  // 【卡】的說明，來自手冊的引用標記
  cardMarker?: string
  onClose: () => void
}

// 一張卡片：節目裡說了什麼（摘要與性質），以及「是否成真」——核驗到哪裡、成立條件、還可能怎麼解釋、什麼會推翻
export function UniverseCardPanel({ universeId, cardId, cardMarker, onClose }: Props) {
  const [card, setCard] = useState<UniverseCard | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let ignore = false
    getUniverseCard(universeId, cardId)
      .then((data) => !ignore && setCard(data))
      .catch((err) => !ignore && setError(err instanceof Error ? err.message : '無法載入卡片'))
    return () => {
      ignore = true
    }
  }, [universeId, cardId])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // 只關卡片，底下的條目留著
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const rows: [string, string | null][] = card
    ? [
        ['核驗', card.verification],
        ['審查', card.reviewStatus],
        ['不確定的地方', card.uncertainties],
        ['成立條件', card.conditions],
        ['其他解釋', card.alternative],
        ['什麼會推翻', card.refutation],
        ['依據', card.support],
      ]
    : []

  return (
    <div className="overlay overlay--center ucard-overlay" onClick={onClose}>
      <section className="panel ucard" role="dialog" aria-label={`卡片 ${cardId}`} onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>卡片 {cardId}</h2>
          <button className="icon-button" aria-label="關閉卡片" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {error && <p className="form-error">{error}</p>}
        {!card && !error && <p className="panel__hint">載入中…</p>}
        {card && (
          <>
            <p className="ucard__meta">
              EP{card.episode} · {card.publicationDate.slice(0, 10)} · {clock(card.start)}–{clock(card.end)} · {card.sourceId}
            </p>
            <h3 className="ucard__heading">節目裡怎麼說</h3>
            <div className="uentry__badges">
              {card.claimType && <span className="ubadge ubadge--nature">說法性質：{card.claimType}</span>}
              {card.summaryNature && <span className="ubadge">摘要性質：{card.summaryNature}</span>}
            </div>
            <p>{card.summary}</p>
            <h3 className="ucard__heading">是否成真</h3>
            <dl className="ucard__facts">
              {rows
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
            {card.tags.length > 0 && (
              <div className="uentry__chips">
                {card.tags.map((tag) => (
                  <span key={tag} className="ubadge">
                    {tag}
                  </span>
                ))}
              </div>
            )}
            {cardMarker && <p className="panel__hint">【卡】＝{cardMarker}。摘要是助手整理，不等於事情已經發生。</p>}
          </>
        )}
      </section>
    </div>
  )
}
