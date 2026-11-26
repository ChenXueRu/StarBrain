import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { HttpError } from '../http.js'
import type { Universe, UniverseCard } from './playbook.js'

// 匯入的宇宙放在 <dir>/<id>/universe.json 與 cards.json；只讀，檔案換了（重新匯入）就重新載入
export const UNIVERSE_FILE = 'universe.json'
export const CARDS_FILE = 'cards.json'

type Loaded = { mtime: number; universe: Universe; cards: Map<string, UniverseCard> | null }

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

export function universeStore(dir: string | undefined) {
  const cache = new Map<string, Loaded>()

  const load = (id: string): Loaded => {
    if (!dir || !SAFE_ID.test(id)) throw new HttpError(404, '找不到這個宇宙')
    const file = join(dir, id, UNIVERSE_FILE)
    if (!existsSync(file)) throw new HttpError(404, '找不到這個宇宙')
    const mtime = statSync(file).mtimeMs
    const hit = cache.get(id)
    if (hit && hit.mtime === mtime) return hit
    const loaded = { mtime, universe: JSON.parse(readFileSync(file, 'utf8')) as Universe, cards: null }
    cache.set(id, loaded)
    return loaded
  }

  return {
    list() {
      if (!dir || !existsSync(dir)) return []
      return readdirSync(dir, { withFileTypes: true })
        .filter((item) => item.isDirectory() && SAFE_ID.test(item.name) && existsSync(join(dir, item.name, UNIVERSE_FILE)))
        .map((item) => {
          const { universe } = load(item.name)
          return {
            id: universe.id,
            title: universe.title,
            importedAt: universe.importedAt,
            source: universe.source,
            entryCount: universe.entries.length,
            cardCount: universe.cardCount,
          }
        })
    },
    get: (id: string) => load(id).universe,
    card(id: string, cardId: string) {
      const loaded = load(id)
      if (!loaded.cards) {
        const list = JSON.parse(readFileSync(join(dir!, id, CARDS_FILE), 'utf8')) as UniverseCard[]
        loaded.cards = new Map(list.map((card) => [card.id, card]))
      }
      const card = loaded.cards.get(cardId)
      if (!card) throw new HttpError(404, '找不到這張卡片')
      return card
    },
  }
}
