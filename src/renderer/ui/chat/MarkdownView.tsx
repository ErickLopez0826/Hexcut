import { Check, Copy } from 'lucide-react'
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  parseMarkdown,
  type MdBlock,
  type MdInline,
  type MdListBlock,
  type MdTableAlign
} from './markdown.ts'

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below if clipboard API is unavailable.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const handleCopy = () => {
    void copyText(code).then((ok) => {
      if (!ok) return
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    })
  }

  return (
    <div className="md-code-block chamfer">
      <div className="md-code-head">
        <span className="md-code-lang">{language || 'código'}</span>
        <button
          type="button"
          className={`md-code-copy ${copied ? 'is-copied' : ''}`}
          onClick={handleCopy}
          title={copied ? 'Código copiado' : 'Copiar código'}
          aria-label={copied ? 'Código copiado' : 'Copiar código'}
        >
          {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <pre className="md-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function renderInline(nodes: readonly MdInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>
      case 'break':
        return <br key={key} />
      case 'code':
        return (
          <code key={key} className="md-code-inline">
            {node.code}
          </code>
        )
      case 'strong':
        return <strong key={key}>{renderInline(node.children, key)}</strong>
      case 'em':
        return <em key={key}>{renderInline(node.children, key)}</em>
      case 'strike':
        return <del key={key}>{renderInline(node.children, key)}</del>
      case 'link':
        // Links are displayed as inert text without navigation.
        return (
          <span key={key} className="md-link">
            {renderInline(node.children, key)}
          </span>
        )
    }
  })
}

function renderList(block: MdListBlock, keyPrefix: string, depth: number): ReactNode {
  const depthClass = depth > 0 ? 'is-nested' : ''
  if (block.ordered) {
    return (
      <ol key={keyPrefix} className={`md-list md-list-ol ${depthClass}`} start={block.start}>
        {block.items.map((item, idx) => {
          const itemKey = `${keyPrefix}-li-${idx}`
          const num = block.start + idx
          return (
            <li key={itemKey} className="md-li md-li-ol">
              <span className="md-li-num" aria-hidden="true">
                {num}.
              </span>
              <div className="md-li-body">
                <span>{renderInline(item.children, itemKey)}</span>
                {item.sublists.map((sub, sIdx) => renderList(sub, `${itemKey}-sub-${sIdx}`, depth + 1))}
              </div>
            </li>
          )
        })}
      </ol>
    )
  }

  return (
    <ul key={keyPrefix} className={`md-list md-list-ul ${depthClass}`}>
      {block.items.map((item, idx) => {
        const itemKey = `${keyPrefix}-li-${idx}`
        return (
          <li key={itemKey} className="md-li md-li-ul">
            <span className="md-li-hex hexagon" aria-hidden="true" />
            <div className="md-li-body">
              <span>{renderInline(item.children, itemKey)}</span>
              {item.sublists.map((sub, sIdx) => renderList(sub, `${itemKey}-sub-${sIdx}`, depth + 1))}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function alignStyle(align: MdTableAlign | undefined): { textAlign: 'left' | 'center' | 'right' } | undefined {
  return align ? { textAlign: align } : undefined
}

function renderBlock(block: MdBlock, key: string): ReactNode {
  switch (block.type) {
    case 'heading': {
      if (block.children.length === 0) return null
      const content = renderInline(block.children, key)
      if (block.level === 1) return <h1 key={key} className="md-h md-h1">{content}</h1>
      if (block.level === 2) return <h2 key={key} className="md-h md-h2">{content}</h2>
      if (block.level === 3) return <h3 key={key} className="md-h md-h3">{content}</h3>
      if (block.level === 4) return <h4 key={key} className="md-h md-h4">{content}</h4>
      if (block.level === 5) return <h5 key={key} className="md-h md-h5">{content}</h5>
      return <h6 key={key} className="md-h md-h6">{content}</h6>
    }
    case 'paragraph':
      return (
        <p key={key} className="md-p">
          {renderInline(block.children, key)}
        </p>
      )
    case 'code':
      return <CodeBlock key={key} language={block.language} code={block.code} />
    case 'list':
      return renderList(block, key, 0)
    case 'blockquote':
      return (
        <blockquote key={key} className="md-quote">
          {block.blocks.map((child, idx) => renderBlock(child, `${key}-q-${idx}`))}
        </blockquote>
      )
    case 'hr':
      return <hr key={key} className="md-hr" />
    case 'table':
      return (
        <div key={key} className="md-table-wrap">
          <table className="md-table">
            <thead>
              <tr>
                {block.headers.map((cell, cIdx) => (
                  <th key={`${key}-th-${cIdx}`} style={alignStyle(block.alignments[cIdx])}>
                    {renderInline(cell, `${key}-th-${cIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            {block.rows.length > 0 && (
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr key={`${key}-tr-${rIdx}`}>
                    {row.map((cell, cIdx) => (
                      <td key={`${key}-td-${rIdx}-${cIdx}`} style={alignStyle(block.alignments[cIdx])}>
                        {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      )
  }
}

export const MarkdownView = memo(function MarkdownView({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text])
  if (blocks.length === 0) return null
  return <div className="md">{blocks.map((block, idx) => renderBlock(block, `b-${idx}`))}</div>
})
