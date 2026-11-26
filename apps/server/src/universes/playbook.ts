// 把「主持人推理手冊」案例庫轉成 StarBrain 的唯讀宇宙。
// 來源是案例庫自己建好的 frontend/dist/playbook.js、data.js 與手冊 Markdown；這裡只讀、只轉換，內容不改寫

export const UNIVERSE_FORMAT = 1

export type EntryKind = 'HP' | 'HE' | 'U'

export type UniverseEntry = {
  id: string
  kind: EntryKind
  title: string
  summary: string
  version: string
  body: string
  // 條目本身的性質（手冊開頭說明：每條模式是助手推論）
  nature: string
  // 內文與補充裡引用、而且在卡片資料裡找得到的卡片
  cardIds: string[]
  // 內文提到的其他條目
  related: string[]
  supplements: { title: string; version: string; body: string }[]
}

export type UniverseCard = {
  id: string
  episode: number
  sourceId: string
  publicationDate: string
  start: number
  end: number
  summary: string
  summaryNature: string
  // 說法的性質；有多個成分時合併成「、」分隔
  claimType: string
  tags: string[]
  conditions: string
  uncertainties: string
  verification: string
  reviewStatus: string | null
  support: string
  alternative: string
  refutation: string
}

export type Universe = {
  format: number
  id: string
  title: string
  // 衍生檔說明：不要手改，重新匯入會覆寫
  derived: string
  importedAt: string
  source: {
    // 手冊本身的標題（宇宙的名稱可以另外取）
    title: string
    playbookVersion: string
    playbookBuiltAt: string
    cardsBuiltAt: string
    cardsUpdated: string
    episodeCount: number
    files: { path: string; sha256: string }[]
  }
  notes: {
    // 手冊開頭的性質說明原文
    nature: string
    citedNature: string
    markers: { mark: string; meaning: string }[]
  }
  entries: UniverseEntry[]
  // 每一版加入的條目與案例線；畫面上一版是一團星雲
  versions: { version: string; entryIds: string[]; cases: { id: string; title: string }[] }[]
  trials: { title: string; result: string }[]
  cardCount: number
}

type RawPlaybook = {
  built_at: string
  latest_version: string
  entries: { id: string; kind: string; title: string; summary: string; version: string; body: string }[]
  supplements: { target: string; title: string; version: string; body: string }[]
  cases: { id: string; title: string; version: string }[]
  trials: { title: string; result?: string; path?: string }[]
}

type RawLibrary = {
  updated: string
  built_at: string
  episode_count: number
  cards: Record<string, unknown>[]
}

// window.PLAYBOOK_DATA = {...}; 這種檔案：取出等號後面的物件當 JSON 解析，不執行檔案
export function parseWindowData(text: string, name: string): unknown {
  const prefix = `window.${name}`
  const head = text.indexOf(prefix)
  const start = text.indexOf('{', head)
  const end = text.lastIndexOf('}')
  if (head === -1 || start === -1 || end < start) throw new Error(`找不到 ${prefix} 的資料`)
  return JSON.parse(text.slice(start, end + 1))
}

// 卡片編號：A-EP507-01、B-EXP-EP628-03、C2-EP698-03 等；前面不能接著其他編號（例如 C02-U14 裡的 U14 不是條目）
const CARD_ID = /(?<![\w-])[A-Z][A-Z0-9]*(?:-EXP)?-EP\d+-\d+(?![\w-])/g
const ENTRY_ID = /(?<![\w-])(?:HP\d{2}|HE\d{2}|U\d{1,2})(?![\w-])/g

export const findCardIds = (text: string) => [...new Set(text.match(CARD_ID) ?? [])]
export const findEntryIds = (text: string) => [...new Set(text.match(ENTRY_ID) ?? [])]

// 陣列或物件欄位轉成一段文字（和案例庫前端的顯示方式一致）
function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).join('；')
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>
    return [item.nature, item.speaker, item.content].filter(Boolean).join('／')
  }
  return value === undefined || value === null ? '' : String(value)
}

function claimType(card: Record<string, unknown>) {
  const parts = Array.isArray(card.claim_components) ? card.claim_components : [card.claim_type]
  return [...new Set(parts.map((part) => (part && typeof part === 'object' ? text((part as { nature?: unknown }).nature) : text(part))))]
    .filter(Boolean)
    .join('、')
}

export function convertCard(card: Record<string, unknown>): UniverseCard {
  return {
    id: text(card.id),
    episode: Number(card.episode),
    sourceId: text(card.source_id),
    publicationDate: text(card.publication_date),
    start: Number(card.start),
    end: Number(card.end),
    summary: text(card.summary),
    summaryNature: text(card.summary_nature),
    claimType: claimType(card),
    tags: Array.isArray(card.tags) ? card.tags.map(text) : [],
    conditions: text(card.conditions),
    uncertainties: text(card.uncertainties),
    verification: text(card.verification),
    reviewStatus: card.review_status === undefined || card.review_status === null ? null : text(card.review_status),
    support: text(card.support),
    alternative: text(card.alternative_interpretation),
    refutation: text(card.refutation),
  }
}

// 手冊開頭的「性質：」說明與「引用標記」一節，原文照抄
export function readNotes(markdown: string) {
  const nature = markdown.match(/性質：([^\n]+)/)?.[1].trim() ?? ''
  const entryNature = nature.match(/本身是`([^`]+)`/)?.[1] ?? ''
  const citedNature = nature.match(/內容是`([^`]+)`/)?.[1] ?? ''
  const markers: { mark: string; meaning: string }[] = []
  const section = markdown.match(/\n## 引用標記\n([\s\S]*?)\n(?:---|## )/)?.[1] ?? ''
  for (const line of section.split('\n')) {
    const found = line.match(/^- (【[^】]+】)\s*(.+)$/)
    if (found) markers.push({ mark: found[1], meaning: found[2].trim() })
  }
  // 【卡】在後面的版本才補充定義
  for (const found of markdown.matchAll(/(【[^】]+】)＝([^\n]+?)。/g)) {
    if (!markers.some((item) => item.mark === found[1])) markers.push({ mark: found[1], meaning: found[2].trim() })
  }
  return { nature, entryNature, citedNature, markers }
}

const KINDS = new Set(['HP', 'HE', 'U'])

export type ConvertInput = {
  playbook: unknown
  library: unknown
  markdown: string
  files: { path: string; sha256: string }[]
  importedAt: string
  id?: string
  // 宇宙的名稱；不給就用手冊的標題
  title?: string
}

export function convertPlaybook({ playbook, library, markdown, files, importedAt, id = 'gooaye-playbook', title }: ConvertInput) {
  const book = playbook as RawPlaybook
  const lib = library as RawLibrary
  if (!Array.isArray(book?.entries) || !Array.isArray(lib?.cards)) throw new Error('手冊或卡片資料的格式不對')

  const cards = lib.cards.map(convertCard)
  const cardIds = new Set(cards.map((card) => card.id))
  const entryIds = new Set(book.entries.map((entry) => entry.id))
  const notes = readNotes(markdown)

  const entries: UniverseEntry[] = book.entries.map((entry) => {
    if (!KINDS.has(entry.kind)) throw new Error(`不認得的條目類別：${entry.id} ${entry.kind}`)
    const supplements = book.supplements
      .filter((item) => item.target === entry.id)
      .map(({ title, version, body }) => ({ title, version, body }))
    const all = [entry.body, ...supplements.map((item) => item.body)].join('\n')
    return {
      id: entry.id,
      kind: entry.kind as EntryKind,
      title: entry.title,
      summary: entry.summary,
      version: entry.version,
      body: entry.body,
      nature: notes.entryNature,
      cardIds: findCardIds(all).filter((card) => cardIds.has(card)),
      related: findEntryIds(all).filter((other) => other !== entry.id && entryIds.has(other)),
      supplements,
    }
  })

  // 版本依手冊出現的順序
  const order: string[] = []
  for (const item of [...book.entries, ...book.cases]) if (!order.includes(item.version)) order.push(item.version)
  const versions = order.map((version) => ({
    version,
    entryIds: book.entries.filter((entry) => entry.version === version).map((entry) => entry.id),
    cases: book.cases.filter((item) => item.version === version).map(({ id: caseId, title }) => ({ id: caseId, title })),
  }))

  const bookTitle = markdown.match(/^# (.+)$/m)?.[1].trim() ?? '推理手冊'
  const universe: Universe = {
    format: UNIVERSE_FORMAT,
    id,
    title: title ?? bookTitle,
    derived: '衍生檔：由 StarBrain 的匯入腳本從案例庫產生，請不要手動修改；手冊更新後重新匯入會整份覆寫。',
    importedAt,
    source: {
      title: bookTitle,
      playbookVersion: book.latest_version,
      playbookBuiltAt: book.built_at,
      cardsBuiltAt: lib.built_at,
      cardsUpdated: lib.updated,
      episodeCount: lib.episode_count,
      files,
    },
    notes: { nature: notes.nature, citedNature: notes.citedNature, markers: notes.markers },
    entries,
    versions,
    trials: book.trials.map((trial) => ({ title: trial.title, result: trial.result ?? '' })),
    cardCount: cards.length,
  }
  return { universe, cards }
}
