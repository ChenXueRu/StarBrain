import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { richTokens } from '../richText'
import type { RichToken } from '../richText'
import { blocks } from '../universe'

type Props = { text: string; className?: string }

const inline = (tokens: RichToken[]): ReactNode =>
  tokens.map((token, i) => {
    switch (token.type) {
      case 'text':
        return <Fragment key={i}>{token.text}</Fragment>
      case 'bold':
        return <strong key={i}>{inline(token.children)}</strong>
      case 'code':
        return <code key={i}>{token.text}</code>
      case 'link':
        return (
          <a key={i} href={token.url} target="_blank" rel="noopener noreferrer">
            {token.text}
          </a>
        )
    }
  })

// 自己寫的文字：每一行是一段，「- 」「1. 」開頭的是清單，「# 」開頭的是小標；不用 innerHTML
export function RichText({ text, className }: Props) {
  return (
    <div className={className ? `rich ${className}` : 'rich'}>
      {blocks(text).map((block, i) => {
        if (block.type === 'heading') return <p key={i} className="rich__heading">{inline(richTokens(block.text))}</p>
        if (block.type === 'item')
          return (
            <p key={i} className="rich__item" style={{ paddingLeft: `${1.2 + block.depth * 1.2}em` }}>
              <span className="rich__bullet" style={{ left: `${block.depth * 1.2}em` }}>
                {block.marker}
              </span>
              {inline(richTokens(block.text))}
            </p>
          )
        if (block.type === 'table') return <p key={i}>{[block.head, ...block.rows].map((row) => row.join('｜')).join('\n')}</p>
        return <p key={i}>{inline(richTokens(block.text))}</p>
      })}
    </div>
  )
}
