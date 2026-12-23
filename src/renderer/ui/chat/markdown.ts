/**
 * Pure Markdown parser for AI chat responses.
 * Produces an inert AST with no HTML rendering and safe handling of incomplete
 * streaming chunks from Claude and Gemini.
 */

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'strike'; children: MdInline[] }
  | { type: 'code'; code: string }
  | { type: 'link'; children: MdInline[]; url: string }
  | { type: 'break' }

export interface MdListItem {
  children: MdInline[]
  sublists: MdListBlock[]
}

export interface MdListBlock {
  type: 'list'
  ordered: boolean
  start: number
  items: MdListItem[]
}

export type MdTableAlign = 'left' | 'center' | 'right' | null

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MdInline[] }
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'code'; language: string; code: string; closed: boolean }
  | MdListBlock
  | { type: 'blockquote'; blocks: MdBlock[] }
  | { type: 'hr' }
  | {
      type: 'table'
      headers: MdInline[][]
      alignments: MdTableAlign[]
      rows: MdInline[][][]
    }

const MAX_BLOCK_DEPTH = 6
const MAX_INLINE_DEPTH = 6

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/
const HR_RE = /^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/
const BLOCKQUOTE_RE = /^ {0,3}> ?(.*)$/
const UL_ITEM_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/
const OL_ITEM_RE = /^([ \t]*)(\d{1,9})[.)][ \t]+(.*)$/
const TABLE_SEP_CELL_RE = /^:?-{1,}:?$/
const ESCAPABLE_CHARS = new Set(['\\', '`', '*', '_', '{', '}', '[', ']', '(', ')', '#', '+', '-', '.', '!', '|', '~'])

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false
  return /[a-zA-Z0-9\u00C0-\u024F]/.test(ch)
}

function measureIndent(raw: string): number {
  let width = 0
  for (let i = 0; i < raw.length; i++) {
    width += raw[i] === '\t' ? 2 : 1
  }
  return width
}

function isBlankLine(line: string): boolean {
  return line.trim().length === 0
}

function matchFenceOpen(line: string): { char: '`' | '~'; length: number; language: string } | null {
  const match = FENCE_OPEN_RE.exec(line)
  if (!match) return null
  const fence = match[1]!
  const info = match[2] ?? ''
  const char = fence[0] as '`' | '~'
  // Per CommonMark, backtick fence info strings cannot contain backticks.
  if (char === '`' && info.includes('`')) return null
  const language = info.trim().split(/\s+/)[0] ?? ''
  return { char, length: fence.length, language }
}

function isFenceClose(line: string, char: '`' | '~', minLength: number): boolean {
  let i = 0
  while (i < line.length && i < 3 && line[i] === ' ') i++
  let count = 0
  while (i < line.length && line[i] === char) {
    count++
    i++
  }
  if (count < minLength) return false
  while (i < line.length) {
    if (line[i] !== ' ' && line[i] !== '\t') return false
    i++
  }
  return true
}

function isHorizontalRule(line: string): boolean {
  return HR_RE.test(line)
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const match = HEADING_RE.exec(line)
  if (!match) return null
  const hashes = match[1]!
  const rest = match[2] ?? ''
  // Require space or end-of-line after hashes so "#tag" stays plain text.
  if (rest.length === 0 && line.trim().length > hashes.length) return null
  const cleaned = rest.replace(/[ \t]+#+[ \t]*$/, '').trim()
  return { level: hashes.length as 1 | 2 | 3 | 4 | 5 | 6, text: cleaned }
}

interface ListMarker {
  indent: number
  ordered: boolean
  start: number
  text: string
}

function matchListMarker(line: string): ListMarker | null {
  if (isHorizontalRule(line)) return null
  const ul = UL_ITEM_RE.exec(line)
  if (ul) {
    return {
      indent: measureIndent(ul[1]!),
      ordered: false,
      start: 1,
      text: ul[3] ?? ''
    }
  }
  const ol = OL_ITEM_RE.exec(line)
  if (ol) {
    return {
      indent: measureIndent(ol[1]!),
      ordered: true,
      start: Number.parseInt(ol[2]!, 10) || 1,
      text: ol[3] ?? ''
    }
  }
  return null
}

function splitTableRow(line: string): string[] | null {
  if (!line.includes('|')) return null
  const trimmed = line.trim()
  if (!trimmed) return null

  const cells: string[] = []
  let current = ''
  let inCode = false
  let i = 0
  const start = trimmed.startsWith('|') ? 1 : 0
  const end = trimmed.endsWith('|') && !trimmed.endsWith('\\|') ? trimmed.length - 1 : trimmed.length

  for (i = start; i < end; i++) {
    const ch = trimmed[i]!
    if (ch === '\\' && i + 1 < end && trimmed[i + 1] === '|') {
      current += '|'
      i++
      continue
    }
    if (ch === '`') {
      inCode = !inCode
      current += ch
      continue
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  cells.push(current.trim())

  return cells.length > 0 ? cells : null
}

function parseTableSeparator(line: string): MdTableAlign[] | null {
  const cells = splitTableRow(line)
  if (!cells || cells.length === 0) return null
  const alignments: MdTableAlign[] = []
  for (const cell of cells) {
    const clean = cell.trim()
    if (!TABLE_SEP_CELL_RE.test(clean)) return null
    const left = clean.startsWith(':')
    const right = clean.endsWith(':')
    if (left && right) alignments.push('center')
    else if (right) alignments.push('right')
    else if (left) alignments.push('left')
    else alignments.push(null)
  }
  return alignments
}

function isTableStart(lines: readonly string[], index: number): boolean {
  if (index + 1 >= lines.length) return false
  const headerCells = splitTableRow(lines[index]!)
  if (!headerCells || headerCells.length === 0) return false
  const alignments = parseTableSeparator(lines[index + 1]!)
  if (!alignments) return false
  return alignments.length === headerCells.length
}

function startsSpecialBlock(lines: readonly string[], index: number): boolean {
  const line = lines[index]!
  if (isBlankLine(line)) return true
  if (matchFenceOpen(line)) return true
  if (isHorizontalRule(line)) return true
  if (matchHeading(line)) return true
  if (BLOCKQUOTE_RE.test(line)) return true
  if (matchListMarker(line)) return true
  if (isTableStart(lines, index)) return true
  return false
}

function parseList(
  lines: readonly string[],
  startIndex: number,
  baseIndent: number,
  depth: number
): { block: MdListBlock; nextIndex: number } {
  const first = matchListMarker(lines[startIndex]!)!
  const ordered = first.ordered
  const start = first.start
  const items: MdListItem[] = []
  let i = startIndex

  while (i < lines.length) {
    const line = lines[i]!
    if (isBlankLine(line)) {
      let peek = i + 1
      while (peek < lines.length && isBlankLine(lines[peek]!)) peek++
      if (peek >= lines.length) break
      const nextMarker = matchListMarker(lines[peek]!)
      if (!nextMarker || nextMarker.indent < baseIndent) break
      if (nextMarker.indent === baseIndent && nextMarker.ordered !== ordered) break
      i = peek
      continue
    }

    const marker = matchListMarker(line)
    if (marker) {
      if (marker.indent < baseIndent) break
      if (marker.indent > baseIndent) {
        if (items.length === 0 || depth >= MAX_BLOCK_DEPTH) break
        const nested = parseList(lines, i, marker.indent, depth + 1)
        items[items.length - 1]!.sublists.push(nested.block)
        i = nested.nextIndex
        continue
      }
      if (marker.ordered !== ordered) break

      const textLines = [marker.text]
      i++

      // Consume continuation lines belonging to this list item.
      while (i < lines.length) {
        const cont = lines[i]!
        if (isBlankLine(cont)) break
        if (matchFenceOpen(cont) || isHorizontalRule(cont) || matchHeading(cont) || BLOCKQUOTE_RE.test(cont)) break
        const contMarker = matchListMarker(cont)
        if (contMarker) break
        const contIndent = measureIndent(cont.match(/^[ \t]*/)![0]!)
        if (contIndent > baseIndent) {
          textLines.push(cont.trim())
          i++
          continue
        }
        break
      }

      items.push({
        children: parseInline(textLines.join('\n')),
        sublists: []
      })
      continue
    }

    break
  }

  return {
    block: { type: 'list', ordered, start, items },
    nextIndex: i
  }
}

function parseBlocks(lines: readonly string[], depth: number): MdBlock[] {
  const blocks: MdBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]!

    if (isBlankLine(line)) {
      i++
      continue
    }

    // Fenced code block (closed or unclosed while streaming)
    const fence = matchFenceOpen(line)
    if (fence) {
      const codeLines: string[] = []
      let closed = false
      i++
      while (i < lines.length) {
        if (isFenceClose(lines[i]!, fence.char, fence.length)) {
          closed = true
          i++
          break
        }
        codeLines.push(lines[i]!)
        i++
      }
      blocks.push({
        type: 'code',
        language: fence.language,
        code: codeLines.join('\n'),
        closed
      })
      continue
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // ATX heading
    const heading = matchHeading(line)
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        children: parseInline(heading.text)
      })
      i++
      continue
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length) {
        const qm = BLOCKQUOTE_RE.exec(lines[i]!)
        if (!qm) break
        quoteLines.push(qm[1] ?? '')
        i++
      }
      const innerBlocks =
        depth < MAX_BLOCK_DEPTH
          ? parseBlocks(quoteLines, depth + 1)
          : [{ type: 'paragraph' as const, children: parseInline(quoteLines.join('\n')) }]
      blocks.push({ type: 'blockquote', blocks: innerBlocks })
      continue
    }

    // Simple GFM pipe table
    if (isTableStart(lines, i)) {
      const headerCells = splitTableRow(lines[i]!)!
      const alignments = parseTableSeparator(lines[i + 1]!)!
      const colCount = headerCells.length
      const headers = headerCells.map((cell) => parseInline(cell))
      const rows: MdInline[][][] = []
      i += 2

      while (i < lines.length) {
        const rowLine = lines[i]!
        if (isBlankLine(rowLine) || !rowLine.includes('|')) break
        if (matchFenceOpen(rowLine) || isHorizontalRule(rowLine) || matchHeading(rowLine) || BLOCKQUOTE_RE.test(rowLine)) {
          break
        }
        const rawCells = splitTableRow(rowLine)
        if (!rawCells) break
        const normalized: MdInline[][] = []
        for (let c = 0; c < colCount; c++) {
          normalized.push(parseInline(rawCells[c] ?? ''))
        }
        rows.push(normalized)
        i++
      }

      blocks.push({ type: 'table', headers, alignments, rows })
      continue
    }

    // Unordered or ordered list (with nesting)
    const listMarker = matchListMarker(line)
    if (listMarker) {
      const parsed = parseList(lines, i, listMarker.indent, depth)
      blocks.push(parsed.block)
      i = parsed.nextIndex
      continue
    }

    // Paragraph: collect lines until blank line or next block construct
    const paraLines: string[] = [line]
    i++
    while (i < lines.length && !startsSpecialBlock(lines, i)) {
      paraLines.push(lines[i]!)
      i++
    }
    blocks.push({
      type: 'paragraph',
      children: parseInline(paraLines.join('\n'))
    })
  }

  return blocks
}

/** Parse a Markdown document into an inert block AST. */
export function parseMarkdown(source: string): MdBlock[] {
  if (!source) return []
  const normalized = source.replace(/\r\n?/g, '\n')
  return parseBlocks(normalized.split('\n'), 0)
}

function pushText(out: MdInline[], text: string) {
  if (!text) return
  const prev = out[out.length - 1]
  if (prev && prev.type === 'text') prev.text += text
  else out.push({ type: 'text', text })
}

/** Find closing delimiter while skipping escaped characters and inline code spans. */
function findClosingDelimiter(
  text: string,
  from: number,
  delimiter: string,
  requireWordBoundaryEnd: boolean
): number {
  const len = delimiter.length
  let i = from

  while (i <= text.length - len) {
    const ch = text[i]!
    if (ch === '\\' && i + 1 < text.length) {
      i += 2
      continue
    }
    if (ch === '`') {
      let ticks = 0
      while (i + ticks < text.length && text[i + ticks] === '`') ticks++
      const closeTick = findClosingBackticks(text, i + ticks, ticks)
      if (closeTick !== -1) {
        i = closeTick + ticks
        continue
      }
      i += ticks
      continue
    }
    if (text.startsWith(delimiter, i)) {
      const before = i > 0 ? text[i - 1] : undefined
      const after = text[i + len]
      // For **... *...*** allow the inner single-char delimiter to claim the first char of a triple run.
      if (len === 2 && after === delimiter[0] && text[i + len + 1] !== delimiter[0]) {
        i++
        continue
      }
      const notBlankBefore = before !== undefined && !/\s/.test(before)
      const boundaryOk = !requireWordBoundaryEnd || !isWordChar(after)
      const notPartOfLongerRun = len === 1 ? after !== delimiter && before !== delimiter : true
      if (notBlankBefore && boundaryOk && notPartOfLongerRun && i > from) {
        return i
      }
    }
    i++
  }

  return -1
}

function findClosingBackticks(text: string, from: number, count: number): number {
  let i = from
  while (i < text.length) {
    if (text[i] === '`') {
      let run = 0
      while (i + run < text.length && text[i + run] === '`') run++
      if (run === count) return i
      i += run
      continue
    }
    i++
  }
  return -1
}

function parseBracketedLink(
  text: string,
  openBracket: number
): { label: string; url: string; endIndex: number } | null {
  let depth = 0
  let i = openBracket
  let closeBracket = -1

  while (i < text.length) {
    const ch = text[i]!
    if (ch === '\\' && i + 1 < text.length) {
      i += 2
      continue
    }
    if (ch === '`') {
      let ticks = 0
      while (i + ticks < text.length && text[i + ticks] === '`') ticks++
      const closeTick = findClosingBackticks(text, i + ticks, ticks)
      if (closeTick !== -1) {
        i = closeTick + ticks
        continue
      }
      i += ticks
      continue
    }
    if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) {
        closeBracket = i
        break
      }
    }
    i++
  }

  if (closeBracket === -1 || text[closeBracket + 1] !== '(') return null

  let parenDepth = 0
  let closeParen = -1
  let j = closeBracket + 2
  while (j < text.length) {
    const ch = text[j]!
    if (ch === '\n') return null
    if (ch === '\\' && j + 1 < text.length) {
      j += 2
      continue
    }
    if (ch === '(') parenDepth++
    else if (ch === ')') {
      if (parenDepth === 0) {
        closeParen = j
        break
      }
      parenDepth--
    }
    j++
  }

  if (closeParen === -1) return null
  return {
    label: text.slice(openBracket + 1, closeBracket),
    url: text.slice(closeBracket + 2, closeParen).trim(),
    endIndex: closeParen + 1
  }
}

function scanInline(text: string, depth: number): MdInline[] {
  const out: MdInline[] = []
  let i = 0

  while (i < text.length) {
    const ch = text[i]!

    // Line break inside paragraph / list item
    if (ch === '\n') {
      out.push({ type: 'break' })
      i++
      continue
    }

    // Backslash escape
    if (ch === '\\' && i + 1 < text.length && ESCAPABLE_CHARS.has(text[i + 1]!)) {
      pushText(out, text[i + 1]!)
      i += 2
      continue
    }

    // Inline code span
    if (ch === '`') {
      let ticks = 0
      while (i + ticks < text.length && text[i + ticks] === '`') ticks++
      const close = findClosingBackticks(text, i + ticks, ticks)
      if (close !== -1) {
        let code = text.slice(i + ticks, close)
        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim().length > 0) {
          code = code.slice(1, -1)
        }
        out.push({ type: 'code', code })
        i = close + ticks
        continue
      }
      // Unclosed backticks while streaming: emit verbatim.
      pushText(out, text.slice(i, i + ticks))
      i += ticks
      continue
    }

    // Markdown image: NEVER load external or local images; render alt text only.
    if (ch === '!' && text[i + 1] === '[') {
      const parsed = parseBracketedLink(text, i + 1)
      if (parsed) {
        if (parsed.label.trim()) pushText(out, parsed.label)
        i = parsed.endIndex
        continue
      }
      pushText(out, '!')
      i++
      continue
    }

    // Markdown link: rendered as non-navigating text in the UI.
    if (ch === '[' && depth < MAX_INLINE_DEPTH) {
      const parsed = parseBracketedLink(text, i)
      if (parsed) {
        const children = parsed.label ? scanInline(parsed.label, depth + 1) : [{ type: 'text' as const, text: parsed.url }]
        out.push({ type: 'link', children, url: parsed.url })
        i = parsed.endIndex
        continue
      }
      pushText(out, '[')
      i++
      continue
    }

    // Emphasis / Strong / Strikethrough
    if (depth < MAX_INLINE_DEPTH) {
      // Bold + italic: ***...*** or ___...___
      if (text.startsWith('***', i) || text.startsWith('___', i)) {
        const delim = text.slice(i, i + 3)
        const isUnderscore = delim[0] === '_'
        const before = i > 0 ? text[i - 1] : undefined
        const next = text[i + 3]
        if (next && !/\s/.test(next) && (!isUnderscore || !isWordChar(before))) {
          const close = findClosingDelimiter(text, i + 3, delim, isUnderscore)
          if (close !== -1) {
            const inner = scanInline(text.slice(i + 3, close), depth + 1)
            out.push({ type: 'strong', children: [{ type: 'em', children: inner }] })
            i = close + 3
            continue
          }
        }
      }

      // Bold: **...** or __...__
      if (text.startsWith('**', i) || text.startsWith('__', i)) {
        const delim = text.slice(i, i + 2)
        const isUnderscore = delim[0] === '_'
        const before = i > 0 ? text[i - 1] : undefined
        const next = text[i + 2]
        if (next && !/\s/.test(next) && (!isUnderscore || !isWordChar(before))) {
          const close = findClosingDelimiter(text, i + 2, delim, isUnderscore)
          if (close !== -1) {
            out.push({ type: 'strong', children: scanInline(text.slice(i + 2, close), depth + 1) })
            i = close + 2
            continue
          }
        }
      }

      // Strikethrough: ~~...~~
      if (text.startsWith('~~', i)) {
        const next = text[i + 2]
        if (next && !/\s/.test(next)) {
          const close = findClosingDelimiter(text, i + 2, '~~', false)
          if (close !== -1) {
            out.push({ type: 'strike', children: scanInline(text.slice(i + 2, close), depth + 1) })
            i = close + 2
            continue
          }
        }
      }

      // Italic: *...* or _..._
      if (ch === '*' || ch === '_') {
        const isUnderscore = ch === '_'
        const before = i > 0 ? text[i - 1] : undefined
        const next = text[i + 1]
        if (next && next !== ch && !/\s/.test(next) && (!isUnderscore || !isWordChar(before))) {
          const close = findClosingDelimiter(text, i + 1, ch, isUnderscore)
          if (close !== -1) {
            out.push({ type: 'em', children: scanInline(text.slice(i + 1, close), depth + 1) })
            i = close + 1
            continue
          }
        }
      }
    }

    pushText(out, ch)
    i++
  }

  return out
}

/** Parse inline Markdown syntax into an inert token list. */
export function parseInline(text: string): MdInline[] {
  if (!text) return []
  return scanInline(text, 0)
}
