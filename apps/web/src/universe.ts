import type { Graph, GraphStar, Universe, UniverseEntryKind } from './api'

export const MINE = 'mine'
export const UNIVERSE_KEY = 'starbrain.universe'

export const KIND_NAME: Record<UniverseEntryKind, string> = { HP: '模式', HE: '反例', U: '使用方式' }

export const DISCLAIMER = '這裡是推測主持人怎麼想的推理，不是投資建議。「他怎麼想」是推理；事情是否成真，要看卡片的核驗狀態。'

// 手冊宇宙畫成關聯圖：每一條是一顆星，同一版加入的條目聚成一團星雲，內文互相提到的用虛線連起來。
// 反例用警示色的環、使用方式用亮的星，和「我的宇宙」共用同一套畫法
export function universeGraph(universe: Universe): Graph {
  const versionOf = new Map(universe.versions.flatMap((item) => item.entryIds.map((id) => [id, `v:${item.version}`] as const)))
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
    conceptIds: versionOf.has(entry.id) ? [versionOf.get(entry.id)!] : [],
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
  return {
    stars,
    concepts: universe.versions
      .filter((item) => item.entryIds.length > 0)
      .map((item) => ({ id: `v:${item.version}`, name: topicName(universe, item), detail: topicDetail(item), starCount: item.entryIds.length })),
    links,
  }
}

type Version = Universe['versions'][number]

// 主題名稱：這一版的案例線（取「：」前面的短名，例如「記憶體」）；沒有案例線時用條目類別或第一條的標題
function topicName(universe: Universe, item: Version) {
  if (item.cases.length > 0) return item.cases.map((c) => c.title.split(/[：:]/)[0].trim()).join('／')
  const entries = universe.entries.filter((entry) => item.entryIds.includes(entry.id))
  if (entries.length > 0 && entries.every((entry) => entry.kind === entries[0].kind) && entries[0].kind !== 'HP') return KIND_NAME[entries[0].kind]
  return entries[0]?.title.split(/[，：（(]/)[0].trim() || item.version
}

function topicDetail(item: Version) {
  const first = item.entryIds[0]
  const last = item.entryIds[item.entryIds.length - 1]
  return `${item.version} 加入 · ${first === last ? first : `${first}～${last}`}`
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
