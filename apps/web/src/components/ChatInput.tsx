import { LoaderCircle, Mic, MicOff, SendHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { applyMention, matchStars, mentionQuery } from '../mention'
import type { MentionStar } from '../mention'

const MAX_HEIGHT = 160

type Props = {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel: string
  maxLength: number
  disabled?: boolean
  // 送出中：送出鈕顯示轉圈並停用
  sending?: boolean
  sendLabel: string
  canSend: boolean
  // 語音輸入；瀏覽器不支援時不顯示麥克風
  speech: { supported: boolean; listening: boolean; toggle: () => void }
  // 放在輸入框前面的按鈕（例如展開／收合）
  leading?: ReactNode
  // 打「@」挑一件既有的事（只有記錄時有）
  // load：還沒有事件清單時（例如關聯圖還沒載入）補抓一次
  mention?: { stars: MentionStar[]; onPick: (star: MentionStar) => void; load?: () => void }
}

// 對話窗底部的輸入列：會隨內容長高的輸入框、麥克風與送出鈕（Ctrl／Cmd+Enter 由外層表單處理）
export function ChatInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  maxLength,
  disabled,
  sending,
  sendLabel,
  canSend,
  speech,
  leading,
  mention,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // 游標位置：判斷是不是正在打「@關鍵字」
  const [caret, setCaret] = useState<number | null>(null)
  const [active, setActive] = useState(0)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
  }, [value])

  const query = mention && caret !== null && !closed ? mentionQuery(value, caret) : null
  const options = query && mention ? matchStars(mention.stars, query.query) : []
  const loaded = useRef(false)
  const needStars = !!query && !!mention && mention.stars.length === 0
  useEffect(() => {
    if (!needStars || loaded.current) return
    loaded.current = true
    mention?.load?.()
  }, [needStars, mention])
  const pick = (star: MentionStar) => {
    if (!query || caret === null || !mention) return
    const next = applyMention(value, query.start, caret, star.topic)
    onChange(next.text)
    mention.onPick(star)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(next.caret, next.caret)
    })
  }
  const track = (el: HTMLTextAreaElement) => setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : null)

  return (
    <div className="composer__row">
      {options.length > 0 && (
        <ul className="mention" role="listbox" aria-label="連到哪一件事">
          {options.map((star, index) => (
            <li key={star.id}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={index === active ? 'mention__item is-active' : 'mention__item'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(star)}
              >
                @{star.topic}
              </button>
            </li>
          ))}
        </ul>
      )}
      {leading}
      <textarea
        ref={ref}
        className="composer__input"
        aria-label={ariaLabel}
        placeholder={placeholder}
        rows={1}
        maxLength={maxLength}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value)
          track(e.target)
          setActive(0)
          setClosed(false)
        }}
        onSelect={(e) => track(e.currentTarget)}
        onBlur={() => setCaret(null)}
        onKeyDown={(e) => {
          if (options.length === 0) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((index) => (index + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault()
            e.stopPropagation()
            pick(options[Math.min(active, options.length - 1)])
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            setClosed(true)
          }
        }}
      />
      {speech.supported && (
        <button
          type="button"
          className={speech.listening ? 'icon-button composer__mic composer__mic--on' : 'icon-button composer__mic'}
          aria-label={speech.listening ? '停止語音輸入' : '語音輸入'}
          aria-pressed={speech.listening}
          disabled={disabled}
          onClick={speech.toggle}
        >
          {speech.listening ? <MicOff size={20} /> : <Mic size={20} />}
        </button>
      )}
      <button className="icon-button composer__send" type="submit" aria-label={sendLabel} disabled={!canSend || sending}>
        {sending ? <LoaderCircle size={20} className="spin" /> : <SendHorizontal size={20} />}
      </button>
    </div>
  )
}
