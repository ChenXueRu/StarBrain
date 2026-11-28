import { Bookmark, Check, ChevronDown, ChevronRight, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Universe, UniverseEntry, UniverseEntryKind } from '../api'
import { formatDateTime } from '../starUtils'
import { DISCLAIMER, KIND_NAME, REGIONS, universeTopics } from '../universe'
import type { RegionId, UniverseMarks } from '../universe'
import { Collapsible } from './Collapsible'

type Props = {
  universe: Universe
  initialTopicId?: string | null
  marks: UniverseMarks
  onToggleBookmark: (entryId: string) => void
  onClose: () => void
  onOpenEntry: (id: string) => void
}

type Tab = 'topics' | 'all' | 'bookmarked'
const KINDS: ('' | UniverseEntryKind)[] = ['', 'HP', 'HE', 'U']

// 手冊目錄：依主題分組速覽、全部搜尋篩選、已收藏清單，並顯示已讀進度
export function UniversePanel({ universe, initialTopicId = null, marks, onToggleBookmark, onClose, onOpenEntry }: Props) {
  const [tab, setTab] = useState<Tab>('topics')
  const [region, setRegion] = useState<'' | RegionId>('')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'' | UniverseEntryKind>('')
  const [expandedTopics, setExpandedTopics] = useState<Set<string>>(() => (initialTopicId ? new Set([initialTopicId]) : new Set()))

  const topics = useMemo(() => universeTopics(universe), [universe])
  const entryById = useMemo(() => new Map(universe.entries.map((entry) => [entry.id, entry])), [universe])
  const readSet = useMemo(() => new Set(marks.read), [marks.read])
  const bookmarkedSet = useMemo(() => new Set(marks.bookmarked), [marks.bookmarked])

  useEffect(() => {
    if (!initialTopicId) return
    setTab('topics')
    setRegion('')
    setQuery('')
    setExpandedTopics(new Set([initialTopicId]))
  }, [initialTopicId])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const q = query.trim().toLowerCase()
  const matchEntry = (entry: UniverseEntry) =>
    (!kind || entry.kind === kind) &&
    (!q || [entry.id, entry.title, entry.summary, entry.body, ...entry.supplements.map((item) => item.body)].join(' ').toLowerCase().includes(q))

  const matches = useMemo(() => {
    const base = tab === 'bookmarked' ? universe.entries.filter((entry) => bookmarkedSet.has(entry.id)) : universe.entries
    return base.filter(matchEntry)
  }, [universe.entries, tab, bookmarkedSet, kind, q])

  const usedRegions = useMemo(() => {
    const set = new Set(topics.map((t) => t.region))
    return REGIONS.filter((r) => set.has(r.id))
  }, [topics])

  const visibleTopics = useMemo(() => {
    return topics.filter((topic) => {
      if (region && topic.region !== region) return false
      if (!q) return true
      if (topic.name.toLowerCase().includes(q) || topic.regionName.toLowerCase().includes(q)) return true
      return topic.entryIds.some((id) => {
        const entry = entryById.get(id)
        return entry ? matchEntry(entry) : false
      })
    })
  }, [topics, region, q, entryById, kind])

  const toggleTopic = (id: string) => {
    setExpandedTopics((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const count = (k: UniverseEntryKind) => universe.entries.filter((entry) => entry.kind === k).length
  const readCount = universe.entries.filter((entry) => readSet.has(entry.id)).length
  const { source } = universe

  const renderEntryRow = (entry: UniverseEntry) => {
    const isRead = readSet.has(entry.id)
    const isBookmarked = bookmarkedSet.has(entry.id)
    return (
      <li key={entry.id} className="uindex__row">
        <button type="button" className={isRead ? 'uindex__btn uindex__btn--read' : 'uindex__btn'} onClick={() => onOpenEntry(entry.id)}>
          <span className="uindex__meta">
            <strong>{entry.id}</strong>
            <span className={`ubadge ubadge--${entry.kind}`}>{KIND_NAME[entry.kind]}</span>
            <span className="ubadge">{entry.version}</span>
            {entry.supplements.length > 0 && <span className="ubadge">＋{entry.supplements.length} 補充</span>}
            {isRead && (
              <span className="uindex__read" title="已讀">
                <Check size={12} /> 已讀
              </span>
            )}
          </span>
          <span className="uindex__title">{entry.title}</span>
          <span className="uindex__summary">{entry.summary}</span>
        </button>
        <button
          type="button"
          className={isBookmarked ? 'icon-button uindex__bookmark is-on' : 'icon-button uindex__bookmark'}
          aria-label={isBookmarked ? `取消收藏 ${entry.id}` : `收藏 ${entry.id}`}
          aria-pressed={isBookmarked}
          onClick={() => onToggleBookmark(entry.id)}
        >
          <Bookmark size={16} fill={isBookmarked ? 'currentColor' : 'none'} />
        </button>
      </li>
    )
  }

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" role="dialog" aria-label={`${universe.title}目錄`} onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>{universe.title}</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        <p className="uabout__progress">
          已讀 <strong>{readCount}</strong> / {universe.entries.length} 條 · 已收藏 <strong>{bookmarkedSet.size}</strong> 條
        </p>

        <div className="segmented uindex__tabs" role="tablist" aria-label="瀏覽方式">
          <button type="button" role="tab" aria-selected={tab === 'topics'} className={`segmented__item ${tab === 'topics' ? 'segmented__item--on' : ''}`} onClick={() => setTab('topics')}>
            依主題（{topics.length}）
          </button>
          <button type="button" role="tab" aria-selected={tab === 'all'} className={`segmented__item ${tab === 'all' ? 'segmented__item--on' : ''}`} onClick={() => setTab('all')}>
            全部條目
          </button>
          <button type="button" role="tab" aria-selected={tab === 'bookmarked'} className={`segmented__item ${tab === 'bookmarked' ? 'segmented__item--on' : ''}`} onClick={() => setTab('bookmarked')}>
            已收藏（{bookmarkedSet.size}）
          </button>
        </div>

        <input
          className="uindex__search"
          type="search"
          value={query}
          placeholder="搜尋主題、編號、標題或內容，例如 記憶體、HP26"
          aria-label="搜尋條目"
          onChange={(e) => setQuery(e.target.value)}
        />

        {tab === 'topics' ? (
          <>
            <div className="uentry__chips" role="group" aria-label="大分區">
              <button type="button" className={region === '' ? 'chip chip--on' : 'chip'} aria-pressed={region === ''} onClick={() => setRegion('')}>
                全部分區
              </button>
              {usedRegions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={region === item.id ? 'chip chip--on' : 'chip'}
                  aria-pressed={region === item.id}
                  onClick={() => setRegion(item.id)}
                >
                  {item.name}
                </button>
              ))}
            </div>

            <div className="utopic-list">
              {visibleTopics.map((topic) => {
                const entries = topic.entryIds.map((id) => entryById.get(id)).filter((e): e is UniverseEntry => Boolean(e))
                const filteredEntries = q ? entries.filter((e) => topic.name.toLowerCase().includes(q) || matchEntry(e)) : entries
                const topicRead = entries.filter((e) => readSet.has(e.id)).length
                const isOpen = Boolean(q) || expandedTopics.has(topic.id)
                return (
                  <section key={topic.id} className={topic.id === initialTopicId ? 'utopic utopic--focus' : 'utopic'}>
                    <button type="button" className="utopic__head" aria-expanded={isOpen} onClick={() => toggleTopic(topic.id)}>
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <span className="utopic__title">
                        <strong>{topic.name}</strong>
                        <small>{topic.regionName} · {topic.detail}</small>
                      </span>
                      <span className="utopic__count">
                        {topicRead}/{entries.length}
                      </span>
                    </button>
                    {isOpen && <ul className="uindex utopic__entries">{filteredEntries.map(renderEntryRow)}</ul>}
                  </section>
                )
              })}
              {visibleTopics.length === 0 && <p className="panel__hint">沒有符合的主題或條目。</p>}
            </div>
          </>
        ) : (
          <>
            <div className="uentry__chips" role="group" aria-label="條目類別">
              {KINDS.map((item) => (
                <button key={item || 'all'} type="button" className={kind === item ? 'chip chip--on' : 'chip'} aria-pressed={kind === item} onClick={() => setKind(item)}>
                  {item ? `${KIND_NAME[item]} ${item}（${count(item)}）` : `全部（${universe.entries.length}）`}
                </button>
              ))}
            </div>
            <p className="panel__hint" aria-live="polite">
              {matches.length} 條
            </p>
            {matches.length === 0 ? (
              <p className="panel__hint">{tab === 'bookmarked' ? '還沒有收藏的條目，閱讀時點右上角書籤就能存起來。' : '沒有符合的條目。'}</p>
            ) : (
              <ul className="uindex">{matches.map(renderEntryRow)}</ul>
            )}
          </>
        )}

        <Collapsible title="來源與版本資訊">
          <p className="uabout__source">
            {source.title} {source.playbookVersion}（建置 {formatDateTime(source.playbookBuiltAt)}）· 卡片資料 {source.episodeCount} 集 {universe.cardCount} 張（建置{' '}
            {formatDateTime(source.cardsBuiltAt)}）· 匯入 {formatDateTime(universe.importedAt)}
          </p>
          <p className="udisclaimer">{DISCLAIMER}</p>
          {universe.notes.nature && <p>性質：{universe.notes.nature.replace(/`/g, '')}</p>}
          <dl className="ucard__facts">
            {universe.notes.markers.map((item) => (
              <div key={item.mark}>
                <dt>{item.mark}</dt>
                <dd>{item.meaning}</dd>
              </div>
            ))}
          </dl>
          <p className="panel__hint">{universe.derived}</p>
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
      </aside>
    </div>
  )
}
