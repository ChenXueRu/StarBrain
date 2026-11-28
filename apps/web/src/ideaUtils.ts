import type { Idea } from './api'

// 檢查網址是否為安全的 http(s) 連結，避免不可信的協定被渲染成可點擊外連
export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

// 優先顯示網頁標題，沒有標題時退回顯示網址主機名稱
export function formatSourceLabel(url: string, title: string | null | undefined): string {
  const trimmedTitle = title?.trim()
  if (trimmedTitle) return trimmedTitle
  try {
    return new URL(url).hostname || url
  } catch {
    return url
  }
}

export function shortIdeaDate(iso: string): string {
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

// 將單則或多則停駐想法（含摘錄內文、個人備註與來源）整理成送入事件輸入框的文字
export function formatIdeasForOrganize(items: Idea[]): string {
  return items
    .map((idea) => {
      const parts = [idea.text.trim()]
      const note = idea.note?.trim()
      if (note) parts.push(`我的想法：${note}`)
      const source = [idea.sourceTitle?.trim(), idea.sourceUrl?.trim()].filter(Boolean).join(' ')
      if (source) parts.push(`來源：${source}`)
      return parts.join('\n')
    })
    .join('\n\n')
}
