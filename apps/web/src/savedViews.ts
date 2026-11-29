// 存起來的篩選：搜尋的關鍵字、快速篩選與概念，取個名字之後一點就套用。存在伺服器的設定裡（鍵 savedViews），手機和電腦共用

export const SEARCH_FILTERS = ['all', 'judged', 'noConclusion', 'failure', 'fastFailure', 'tracking', 'due'] as const
export type SearchFilter = (typeof SEARCH_FILTERS)[number]

export type SavedView = { id: string; name: string; query: string; filter: SearchFilter; conceptId: string }

export const SAVED_VIEWS_KEY = 'savedViews'
export const SAVED_VIEW_NAME_MAX = 20
export const SAVED_VIEWS_MAX = 20

// 設定裡讀出來的內容不一定合格（舊版、手改），不合格的項目略過
export function parseSavedViews(value: unknown): SavedView[] {
  if (!Array.isArray(value)) return []
  const out: SavedView[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const view = item as Record<string, unknown>
    if (typeof view.id !== 'string' || typeof view.name !== 'string' || !view.name.trim()) continue
    const filter = SEARCH_FILTERS.includes(view.filter as SearchFilter) ? (view.filter as SearchFilter) : 'all'
    out.push({
      id: view.id,
      name: view.name.trim().slice(0, SAVED_VIEW_NAME_MAX),
      query: typeof view.query === 'string' ? view.query : '',
      filter,
      conceptId: typeof view.conceptId === 'string' ? view.conceptId : '',
    })
  }
  return out.slice(0, SAVED_VIEWS_MAX)
}
