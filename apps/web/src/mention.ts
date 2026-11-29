// 寫字時打「@」挑一件既有的事：存檔後兩件事在關聯圖上連起來

export type MentionStar = { id: string; topic: string }

const QUERY_MAX = 20

// 游標前面是「@關鍵字」（中間沒有空白）時，回傳 @ 的位置與關鍵字；@ 前面必須是開頭或空白，email 之類的不算
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const match = before.match(/(^|\s)@([^\s@]{0,20})$/)
  if (!match) return null
  const query = match[2]
  if (Array.from(query).length > QUERY_MAX) return null
  return { start: caret - query.length - 1, query }
}

// 主題包含關鍵字的排前面（開頭就符合的最前面），最多幾筆
export function matchStars(stars: MentionStar[], query: string, limit = 6): MentionStar[] {
  const q = query.trim().toLowerCase()
  const scored = stars
    .map((star) => ({ star, at: q ? star.topic.toLowerCase().indexOf(q) : 0 }))
    .filter((item) => item.at >= 0)
  scored.sort((a, b) => (a.at === 0) === (b.at === 0) ? 0 : a.at === 0 ? -1 : 1)
  return scored.slice(0, limit).map((item) => item.star)
}

// 把「@關鍵字」換成「@主題 」，回傳新的文字與游標位置
export function applyMention(text: string, start: number, caret: number, topic: string) {
  const inserted = `@${topic} `
  return { text: text.slice(0, start) + inserted + text.slice(caret), caret: start + inserted.length }
}
