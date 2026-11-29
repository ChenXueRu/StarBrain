// 自己寫的文字（紀錄、停駐站摘錄）的輕量排版：粗體、行內程式碼、網址自動變連結；段落、清單與換行由 blocks() 處理

export type RichToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: RichToken[] }
  | { type: 'code'; text: string }
  | { type: 'link'; text: string; url: string }

// **粗體**、`程式碼`、[文字](https://…)、裸網址（結尾的標點不算進網址）
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>「」『』（）]+[^\s<>「」『』（）.,;:!?。，、；：！？)\]'"])/g

export function richTokens(text: string): RichToken[] {
  const out: RichToken[] = []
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
    if (m[1] !== undefined) out.push({ type: 'bold', children: richTokens(m[1]) })
    else if (m[2] !== undefined) out.push({ type: 'code', text: m[2] })
    else if (m[3] !== undefined) out.push({ type: 'link', text: m[3], url: m[4] })
    else out.push({ type: 'link', text: m[5], url: m[5] })
  }
  push(text.slice(last))
  return out
}
