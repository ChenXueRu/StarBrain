import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { blocks, tokenize } from '../universe'
import type { Token } from '../universe'

type Props = {
  body: string
  // 引用標記的說明（【卡】【機】…），滑過或長按會顯示
  markers: Map<string, string>
  entryIds: Set<string>
  onOpenCard: (id: string) => void
  onOpenEntry: (id: string) => void
}

// 手冊內文：只認清單、表格、粗體與編號，其餘照原文顯示；不用 innerHTML
export function UniverseText({ body, markers, entryIds, onOpenCard, onOpenEntry }: Props) {
  const inline = (tokens: Token[]): ReactNode =>
    tokens.map((token, i) => {
      switch (token.type) {
        case 'text':
          return <Fragment key={i}>{token.text}</Fragment>
        case 'bold':
          return <strong key={i}>{inline(token.children)}</strong>
        case 'code':
          return <code key={i}>{token.text}</code>
        case 'mark':
          return (
            <abbr key={i} className="utext__mark" title={markers.get(token.text) ?? token.text}>
              {token.text}
            </abbr>
          )
        case 'card':
          return (
            <button key={i} type="button" className="utext__ref utext__ref--card" onClick={() => onOpenCard(token.id)}>
              {token.id}
            </button>
          )
        case 'entry':
          return entryIds.has(token.id) ? (
            <button key={i} type="button" className="utext__ref" onClick={() => onOpenEntry(token.id)}>
              {token.id}
            </button>
          ) : (
            <Fragment key={i}>{token.id}</Fragment>
          )
      }
    })

  return (
    <div className="utext">
      {blocks(body).map((block, i) => {
        if (block.type === 'heading') return <h4 key={i}>{inline(tokenize(block.text))}</h4>
        if (block.type === 'p') return <p key={i}>{inline(tokenize(block.text))}</p>
        if (block.type === 'item')
          return (
            <p key={i} className="utext__item" style={{ paddingLeft: `${1.2 + block.depth * 1.2}em` }}>
              <span className="utext__bullet" style={{ left: `${block.depth * 1.2}em` }}>
                {block.marker}
              </span>
              {inline(tokenize(block.text))}
            </p>
          )
        return (
          <div key={i} className="utext__table">
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, j) => (
                    <th key={j}>{inline(tokenize(cell))}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, j) => (
                  <tr key={j}>
                    {row.map((cell, k) => (
                      <td key={k}>{inline(tokenize(cell))}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}
