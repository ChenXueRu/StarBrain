import type { Graph, GraphStar, Universe, UniverseEntryKind } from './api'

export const MINE = 'mine'
export const UNIVERSE_KEY = 'starbrain.universe'

export const KIND_NAME: Record<UniverseEntryKind, string> = { HP: '模式', HE: '反例', U: '使用方式' }

export const DISCLAIMER = '這裡是推測主持人怎麼想的推理，不是投資建議。「他怎麼想」是推理；事情是否成真，要看卡片的核驗狀態。'

// 大分區：StarBrain 自己依案例線歸的類（助手推論，不是手冊原有的分類），讓同一類的星系靠在一起。
// 對照表以案例線編號為準；不在表裡的案例線歸到「其他」，沒有案例線的版本（例如反例）依條目類別
export const REGIONS = [
  { id: 'industry', name: '產業題材' },
  { id: 'trade', name: '交易與風控' },
  { id: 'macro', name: '總經與政策' },
  { id: 'research', name: '研究與理財' },
  { id: 'counter', name: '反例' },
  { id: 'other', name: '其他' },
] as const
export type RegionId = (typeof REGIONS)[number]['id']

export const REGION_NOTE = '星系的大分區是 StarBrain 依案例線自己歸的類（助手推論），不是手冊原有的分類。'

const CASE_REGION: Record<string, RegionId> = {
  'PB-C02': 'industry',
  'PB-MEM': 'industry',
  'PB-PWR': 'industry',
  'PB-CPU': 'industry',
  'PB-COOL': 'industry',
  'PB-ASIC': 'industry',
  'PB-GB': 'industry',
  'PB-TSLA': 'industry',
  'PB-SW': 'industry',
  'PB-TSMC': 'industry',
  'PB-OPT': 'industry',
  'PB-PCB': 'industry',
  'PB-AAPL': 'industry',
  'PB-NVDA': 'industry',
  'PB-PAS': 'industry',
  'PB-NEW': 'industry',
  'PB-IC': 'industry',
  'PB-BIGTECH': 'industry',
  'PB-FDRY': 'industry',
  'PB-GAME': 'industry',
  'PB-NET': 'industry',
  'PB-CE': 'industry',
  'PB-RISK': 'trade',
  'PB-LEV': 'trade',
  'PB-TRADE': 'trade',
  'PB-RECENT': 'trade',
  'PB-RECENT2': 'trade',
  'PB-TWD': 'macro',
  'PB-CN': 'macro',
  'PB-TARIFF': 'macro',
  'PB-MAT': 'macro',
  'PB-MACRO': 'macro',
  'PB-VAL': 'research',
  'PB-FIN': 'research',
  'PB-RES': 'research',
}

type Version = Universe['versions'][number]
type Topic = { id: string; versions: Version[]; cases: Version['cases']; entryIds: string[] }

// 案例線編號：補充既有案例線的版本寫成「PB-MEM 補充」，取前面的編號
const caseKey = (id: string) => id.split(/\s/)[0]

// 主題（星系）：每一版新開的案例線是一個主題；只「補充」既有案例線的版本，併回那條案例線原本的主題；
// 沒有案例線的版本自成一個主題。同一版開了好幾條案例線時，資料裡沒寫哪條條目屬於哪條線，所以放在一起
export function topicsOf(universe: Universe): Topic[] {
  const topics: Topic[] = []
  const byCase = new Map<string, Topic>()
  for (const version of universe.versions) {
    if (version.entryIds.length === 0) continue
    const fresh = version.cases.filter((item) => !byCase.has(caseKey(item.id)))
    const existing = version.cases.length > 0 && fresh.length === 0 ? byCase.get(caseKey(version.cases[0].id)) : undefined
    if (existing) {
      existing.versions.push(version)
      existing.entryIds.push(...version.entryIds)
      continue
    }
    const topic: Topic = {
      id: fresh.length > 0 ? `t:${fresh.map((item) => caseKey(item.id)).join('+')}` : `v:${version.version}`,
      versions: [version],
      cases: fresh,
      entryIds: [...version.entryIds],
    }
    for (const item of fresh) byCase.set(caseKey(item.id), topic)
    topics.push(topic)
  }
  return topics
}

// 主題的大分區：案例線裡最多的那一類（一樣多時取前面的）；沒有案例線時，全是反例就是「反例」
function regionOf(universe: Universe, topic: Topic): RegionId {
  if (topic.cases.length === 0) {
    const kinds = new Set(universe.entries.filter((entry) => topic.entryIds.includes(entry.id)).map((entry) => entry.kind))
    return kinds.size === 1 && kinds.has('HE') ? 'counter' : 'other'
  }
  const count = new Map<RegionId, number>()
  for (const item of topic.cases) {
    const region = CASE_REGION[caseKey(item.id)] ?? 'other'
    count.set(region, (count.get(region) ?? 0) + 1)
  }
  return [...count.entries()].reduce((best, next) => (next[1] > best[1] ? next : best))[0]
}

export type UniverseTopicItem = {
  id: string
  name: string
  region: RegionId
  regionName: string
  detail: string
  entryIds: string[]
}

// 供目錄與星圖共用的主題清單（依大分區排序，同一區照手冊順序）
export function universeTopics(universe: Universe): UniverseTopicItem[] {
  const topics = topicsOf(universe)
  const order: RegionId[] = REGIONS.map((item) => item.id)
  const regionName = (id: RegionId) => REGIONS.find((item) => item.id === id)!.name
  return topics
    .map((topic) => {
      const reg = regionOf(universe, topic)
      return {
        id: topic.id,
        name: topicName(universe, topic),
        region: reg,
        regionName: regionName(reg),
        detail: topicDetail(topic),
        entryIds: topic.entryIds,
      }
    })
    .sort((a, b) => order.indexOf(a.region) - order.indexOf(b.region))
}

// 手冊宇宙畫成關聯圖：每一條是一顆星，同一個主題的條目聚成一個星系，同一大分區的星系靠在一起；
// 內文互相提到的用虛線連起來。反例用警示色的環、使用方式用亮的星，和「我的宇宙」共用同一套畫法
export function universeGraph(universe: Universe): Graph {
  const topicItems = universeTopics(universe)
  const topicOf = new Map(topicItems.flatMap((topic) => topic.entryIds.map((id) => [id, topic.id] as const)))
  const stars: GraphStar[] = universe.entries.map((entry) => ({
    id: entry.id,
    topic: `${entry.id} ${entry.title}`,
    goal: null,
    groupId: null,
    createdAt: '',
    updatedAt: '',
    // 星的大小跟著出處卡片的數量（最多算到 6）
    recordCount: Math.min(6, Math.ceil(entry.cardIds.length / 3)),
    grade: 0,
    lit: entry.kind === 'U',
    slowCount: 0,
    fastCount: 0,
    incubatingCount: 0,
    successCount: entry.kind === 'U' ? 1 : 0,
    failureCount: 0,
    fastFailureCount: entry.kind === 'HE' ? 1 : 0,
    filledLayers: [],
    lastOccurredAt: null,
    conceptIds: topicOf.has(entry.id) ? [topicOf.get(entry.id)!] : [],
  }))
  const seen = new Set<string>()
  const links = universe.entries.flatMap((entry) =>
    entry.related.flatMap((other) => {
      const key = [entry.id, other].sort().join('|')
      if (seen.has(key)) return []
      seen.add(key)
      return [{ id: key, aId: entry.id, bId: other, note: null, createdAt: '' }]
    }),
  )
  const concepts = topicItems.map((topic) => ({
    id: topic.id,
    name: topic.name,
    detail: `${topic.regionName}｜${topic.detail}`,
    starCount: topic.entryIds.length,
    region: topic.region,
  }))
  const used = new Set(concepts.map((item) => item.region))
  return { stars, concepts, links, regions: REGIONS.filter((item) => used.has(item.id)).map(({ id, name }) => ({ id, name })) }
}

// 主題名稱：案例線取「：」前面的短名，例如「記憶體」；沒有案例線時用條目類別或第一條的標題
function topicName(universe: Universe, topic: Topic) {
  if (topic.cases.length > 0) return topic.cases.map((c) => c.title.split(/[：:]/)[0].trim()).join('／')
  const entries = universe.entries.filter((entry) => topic.entryIds.includes(entry.id))
  if (entries.length > 0 && entries.every((entry) => entry.kind === entries[0].kind) && entries[0].kind !== 'HP') return KIND_NAME[entries[0].kind]
  return entries[0]?.title.split(/[，：（(]/)[0].trim() || topic.versions[0].version
}

function topicDetail(topic: Topic) {
  const versions = topic.versions.map((item) => item.version).join('、')
  const first = topic.entryIds[0]
  const last = topic.entryIds[topic.entryIds.length - 1]
  return `${versions} 加入 · ${first === last ? first : `${first}～${last}`}`
}

// 內文的一小段：一般文字、粗體、程式碼、引用標記、卡片編號、條目編號
export type Token =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: Token[] }
  | { type: 'code'; text: string }
  | { type: 'mark'; text: string }
  | { type: 'card'; id: string }
  | { type: 'entry'; id: string }

const INLINE =
  /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\([^)]*\)|(【[^】]{1,4}】)|(?<![\w-])([A-Z][A-Z0-9]*(?:-EXP)?-EP\d+-\d+)(?![\w-])|(?<![\w-])(HP\d{2}|HE\d{2}|U\d{1,2})(?![\w-])/g

export function tokenize(text: string): Token[] {
  const out: Token[] = []
  let last = 0
  const push = (value: string) => {
    if (!value) return
    const prev = out[out.length - 1]
    if (prev?.type === 'text') prev.text += value
    else out.push({ type: 'text', text: value })
  }
  for (const m of text.matchAll(INLINE)) {
    push(text.slice(last, m.index))
    last = m.index + m[0].length
    if (m[1] !== undefined) out.push({ type: 'bold', children: tokenize(m[1]) })
    else if (m[2] !== undefined) out.push({ type: 'code', text: m[2] })
    // 案例庫裡的相對連結在這裡打不開，只留文字
    else if (m[3] !== undefined) push(m[3])
    else if (m[4] !== undefined) out.push({ type: 'mark', text: m[4] })
    else if (m[5] !== undefined) out.push({ type: 'card', id: m[5] })
    else out.push({ type: 'entry', id: m[6] })
  }
  push(text.slice(last))
  return out
}

// 內文分成段落、清單項目與表格
export type Block =
  | { type: 'p'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'item'; depth: number; marker: string; text: string }
  | { type: 'table'; head: string[]; rows: string[][] }

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim())

export function blocks(body: string): Block[] {
  const out: Block[] = []
  const lines = body.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    if (line.trim().startsWith('|')) {
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(cells(lines[i]))
        i++
      }
      i--
      out.push({ type: 'table', head: rows[0] ?? [], rows: rows.slice(1) })
      continue
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/)
    if (heading) {
      out.push({ type: 'heading', text: heading[1] })
      continue
    }
    const item = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/)
    if (item) {
      out.push({ type: 'item', depth: Math.floor(item[1].length / 2), marker: item[2] === '*' || item[2] === '-' ? '•' : item[2], text: item[3] })
      continue
    }
    out.push({ type: 'p', text: line.trim() })
  }
  return out
}

// 卡片的起訖秒數 → 「2:28–4:32」
export function clock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export function readUniverseId(): string {
  try {
    return localStorage.getItem(UNIVERSE_KEY) ?? MINE
  } catch {
    return MINE
  }
}

export function saveUniverseId(id: string) {
  try {
    localStorage.setItem(UNIVERSE_KEY, id)
  } catch {
    // 存不了就只是下次回到我的宇宙
  }
}

// 速讀模式：濾掉冗長的出處行與節目佐證表格，只留核心推理（一句話、觸發訊號、推論步驟、成立條件、保留等）
export function compactEntryBody(body: string): string {
  const out: string[] = []
  for (const line of body.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) {
      out.push('')
      continue
    }
    if (trimmed === '---') continue
    if (trimmed.startsWith('|')) continue
    if (/^[-*]\s*\*\*出處\*\*/.test(trimmed)) continue
    out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// 從補充內容裡抓出「**怎麼用**」段落，收合或速讀時也能一眼看到實戰重點
export function extractHowToUse(body: string): string | null {
  const match = /\*\*怎麼用\*\*[：:]?\s*([\s\S]*)$/.exec(body)
  if (!match) return null
  const text = match[1].trim()
  return text || null
}

export type UniverseMarks = { read: string[]; bookmarked: string[] }

const marksKey = (universeId: string) => `starbrain.universeMarks.${universeId}`

export function readUniverseMarks(universeId: string): UniverseMarks {
  try {
    const raw = localStorage.getItem(marksKey(universeId))
    if (!raw) return { read: [], bookmarked: [] }
    const parsed = JSON.parse(raw) as Partial<UniverseMarks>
    return {
      read: Array.isArray(parsed.read) ? parsed.read.filter((x): x is string => typeof x === 'string') : [],
      bookmarked: Array.isArray(parsed.bookmarked) ? parsed.bookmarked.filter((x): x is string => typeof x === 'string') : [],
    }
  } catch {
    return { read: [], bookmarked: [] }
  }
}

export function saveUniverseMarks(universeId: string, marks: UniverseMarks) {
  try {
    localStorage.setItem(marksKey(universeId), JSON.stringify(marks))
  } catch {
    // 存不了就算了
  }
}

export function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key)
    if (value === '1') return true
    if (value === '0') return false
    return fallback
  } catch {
    return fallback
  }
}

export function saveBoolPref(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    // 忽略
  }
}
