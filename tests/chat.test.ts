import { describe, expect, it } from 'vitest'
import type { ChatItem } from '../src/renderer/chatStore.ts'
import {
  buildActivitySummary,
  formatLabelCount,
  formatStepCount,
  groupMessageItems,
  type ActivityBlock
} from '../src/renderer/ui/chat/activity.ts'
import { parseInline, parseMarkdown } from '../src/renderer/ui/chat/markdown.ts'

describe('parseMarkdown', () => {
  it('parses headings levels 1 through 6 and ignores hashtags without space', () => {
    const blocks = parseMarkdown('# Uno\n## Dos ##\n### Tres\n###### Seis\n#hashtag')
    expect(blocks).toEqual([
      { type: 'heading', level: 1, children: [{ type: 'text', text: 'Uno' }] },
      { type: 'heading', level: 2, children: [{ type: 'text', text: 'Dos' }] },
      { type: 'heading', level: 3, children: [{ type: 'text', text: 'Tres' }] },
      { type: 'heading', level: 6, children: [{ type: 'text', text: 'Seis' }] },
      { type: 'paragraph', children: [{ type: 'text', text: '#hashtag' }] }
    ])
  })

  it('parses bold, italic, bold+italic, strikethrough, and inline code without mangling snake_case', () => {
    const tokens = parseInline(
      'Usa **negrita**, *cursiva*, ***ambos***, ~~tachado~~, `clip_add` y remove_silences sin romper.'
    )
    expect(tokens).toEqual([
      { type: 'text', text: 'Usa ' },
      { type: 'strong', children: [{ type: 'text', text: 'negrita' }] },
      { type: 'text', text: ', ' },
      { type: 'em', children: [{ type: 'text', text: 'cursiva' }] },
      { type: 'text', text: ', ' },
      { type: 'strong', children: [{ type: 'em', children: [{ type: 'text', text: 'ambos' }] }] },
      { type: 'text', text: ', ' },
      { type: 'strike', children: [{ type: 'text', text: 'tachado' }] },
      { type: 'text', text: ', ' },
      { type: 'code', code: 'clip_add' },
      { type: 'text', text: ' y remove_silences sin romper.' }
    ])
  })

  it('handles nested emphasis and inline code inside bold spans', () => {
    const tokens = parseInline('**Texto con *cursiva* y `**literal**` dentro**')
    expect(tokens).toEqual([
      {
        type: 'strong',
        children: [
          { type: 'text', text: 'Texto con ' },
          { type: 'em', children: [{ type: 'text', text: 'cursiva' }] },
          { type: 'text', text: ' y ' },
          { type: 'code', code: '**literal**' },
          { type: 'text', text: ' dentro' }
        ]
      }
    ])

    const trailingTriple = parseInline('**negrita y *cursiva***')
    expect(trailingTriple).toEqual([
      {
        type: 'strong',
        children: [
          { type: 'text', text: 'negrita y ' },
          { type: 'em', children: [{ type: 'text', text: 'cursiva' }] }
        ]
      }
    ])
  })

  it('parses fenced code blocks with backticks and tildes preserving indentation', () => {
    const md = [
      '```ts',
      'function add(a: number, b: number) {',
      '  return a + b',
      '}',
      '```',
      '',
      '~~~json',
      '{"ok": true}',
      '~~~'
    ].join('\n')

    expect(parseMarkdown(md)).toEqual([
      {
        type: 'code',
        language: 'ts',
        code: 'function add(a: number, b: number) {\n  return a + b\n}',
        closed: true
      },
      {
        type: 'code',
        language: 'json',
        code: '{"ok": true}',
        closed: true
      }
    ])
  })

  it('parses unordered and ordered lists with multi-level nesting', () => {
    const md = [
      '- Primer paso',
      '  - Subpaso A',
      '  - Subpaso B',
      '    1. Detalle uno',
      '    2. Detalle dos',
      '- Segundo paso',
      '',
      '3. Tercero',
      '4. Cuarto'
    ].join('\n')

    expect(parseMarkdown(md)).toEqual([
      {
        type: 'list',
        ordered: false,
        start: 1,
        items: [
          {
            children: [{ type: 'text', text: 'Primer paso' }],
            sublists: [
              {
                type: 'list',
                ordered: false,
                start: 1,
                items: [
                  { children: [{ type: 'text', text: 'Subpaso A' }], sublists: [] },
                  {
                    children: [{ type: 'text', text: 'Subpaso B' }],
                    sublists: [
                      {
                        type: 'list',
                        ordered: true,
                        start: 1,
                        items: [
                          { children: [{ type: 'text', text: 'Detalle uno' }], sublists: [] },
                          { children: [{ type: 'text', text: 'Detalle dos' }], sublists: [] }
                        ]
                      }
                    ]
                  }
                ]
              }
            ]
          },
          { children: [{ type: 'text', text: 'Segundo paso' }], sublists: [] }
        ]
      },
      {
        type: 'list',
        ordered: true,
        start: 3,
        items: [
          { children: [{ type: 'text', text: 'Tercero' }], sublists: [] },
          { children: [{ type: 'text', text: 'Cuarto' }], sublists: [] }
        ]
      }
    ])
  })

  it('parses blockquotes, horizontal rules, and simple tables with alignment', () => {
    const md = [
      '> Nota **importante**',
      '> Segunda línea',
      '',
      '---',
      '',
      '| Clip | Inicio | Duración |',
      '| :--- | :---: | ---: |',
      '| Intro | 0:00 | 3.5s |',
      '| `a|b` \\| final | 0:03 | 5.0s |'
    ].join('\n')

    expect(parseMarkdown(md)).toEqual([
      {
        type: 'blockquote',
        blocks: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', text: 'Nota ' },
              { type: 'strong', children: [{ type: 'text', text: 'importante' }] },
              { type: 'break' },
              { type: 'text', text: 'Segunda línea' }
            ]
          }
        ]
      },
      { type: 'hr' },
      {
        type: 'table',
        headers: [
          [{ type: 'text', text: 'Clip' }],
          [{ type: 'text', text: 'Inicio' }],
          [{ type: 'text', text: 'Duración' }]
        ],
        alignments: ['left', 'center', 'right'],
        rows: [
          [
            [{ type: 'text', text: 'Intro' }],
            [{ type: 'text', text: '0:00' }],
            [{ type: 'text', text: '3.5s' }]
          ],
          [
            [
              { type: 'code', code: 'a|b' },
              { type: 'text', text: ' | final' }
            ],
            [{ type: 'text', text: '0:03' }],
            [{ type: 'text', text: '5.0s' }]
          ]
        ]
      }
    ])
  })

  it('parses links as inert link tokens, downgrades images to plain text, and never parses raw HTML', () => {
    const tokens = parseInline(
      'Consulta [la guía](https://example.com) y ![vista previa](https://evil.test/img.png) <script>alert(1)</script>'
    )
    expect(tokens).toEqual([
      { type: 'text', text: 'Consulta ' },
      { type: 'link', children: [{ type: 'text', text: 'la guía' }], url: 'https://example.com' },
      { type: 'text', text: ' y vista previa <script>alert(1)</script>' }
    ])
  })

  it('safely handles incomplete streaming markdown chunks without breaking or hanging', () => {
    // Unclosed fenced code block
    const unclosedFence = parseMarkdown('Ejemplo:\n```js\nconst x = 1')
    expect(unclosedFence).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'Ejemplo:' }] },
      { type: 'code', language: 'js', code: 'const x = 1', closed: false }
    ])

    // Unclosed inline syntax
    expect(parseInline('Esto es **importante y `parcial [enlace](https://ex')).toEqual([
      { type: 'text', text: 'Esto es **importante y `parcial [enlace](https://ex' }
    ])

    // Incomplete table (header + separator, no body rows yet)
    const partialTable = parseMarkdown('| A | B |\n| --- | --- |')
    expect(partialTable).toEqual([
      {
        type: 'table',
        headers: [[{ type: 'text', text: 'A' }], [{ type: 'text', text: 'B' }]],
        alignments: [null, null],
        rows: []
      }
    ])

    // Repeated delimiters must not cause catastrophic backtracking
    const noisy = '*'.repeat(120) + ' texto ' + '_'.repeat(120)
    const result = parseInline(noisy)
    expect(result.length).toBeGreaterThan(0)
  })
})

describe('activity grouping', () => {
  it('groups consecutive tools into one block even across empty or whitespace-only text', () => {
    const items: ChatItem[] = [
      { id: 1, kind: 'tool', label: 'Mirando el video' },
      { id: 2, kind: 'text', text: '   ' },
      { id: 3, kind: 'tool', label: 'Mirando el video' },
      { id: 4, kind: 'text', text: '\n\t\n' },
      { id: 5, kind: 'tool', label: 'Mirando el video' },
      { id: 6, kind: 'tool', label: 'Mirando el video' },
      { id: 7, kind: 'text', text: 'Ya revisé los planos.' }
    ]

    const blocks = groupMessageItems(items)
    expect(blocks).toHaveLength(2)

    const activity = blocks[0] as ActivityBlock
    expect(activity.kind).toBe('activity')
    expect(activity.id).toBe(1)
    expect(activity.total).toBe(4)
    expect(activity.current).toBe('Mirando el video')
    expect(activity.runs).toEqual([{ label: 'Mirando el video', count: 4 }])
    expect(activity.counts).toEqual([{ label: 'Mirando el video', count: 4 }])
    expect(activity.summary).toBe('4 pasos · Mirando el video ×4')

    expect(blocks[1]).toEqual({ kind: 'text', id: 7, text: 'Ya revisé los planos.' })
  })

  it('builds the expected compact summary when there are repeated and additional steps', () => {
    const items: ChatItem[] = [
      { id: 1, kind: 'tool', label: 'Mirando el video' },
      { id: 2, kind: 'tool', label: 'Mirando el video' },
      { id: 3, kind: 'tool', label: 'Consultando el catálogo' },
      { id: 4, kind: 'tool', label: 'Mirando el video' },
      { id: 5, kind: 'tool', label: 'Mirando el video' },
      { id: 6, kind: 'tool', label: 'Añadiendo clip' },
      { id: 7, kind: 'tool', label: 'Cortando' }
    ]

    const blocks = groupMessageItems(items)
    expect(blocks).toHaveLength(1)

    const activity = blocks[0] as ActivityBlock
    expect(activity.summary).toBe('7 pasos · Mirando el video ×4, Consultando el catálogo y 2 más')
    // Chronological runs preserve exact order while collapsing adjacent repeats.
    expect(activity.runs).toEqual([
      { label: 'Mirando el video', count: 2 },
      { label: 'Consultando el catálogo', count: 1 },
      { label: 'Mirando el video', count: 2 },
      { label: 'Añadiendo clip', count: 1 },
      { label: 'Cortando', count: 1 }
    ])
    expect(activity.current).toBe('Cortando')
  })

  it('separates tool groups when real text, errors, or status messages appear between them', () => {
    const items: ChatItem[] = [
      { id: 1, kind: 'tool', label: 'Revisando el proyecto' },
      { id: 2, kind: 'text', text: 'Voy a cortar el silencio.' },
      { id: 3, kind: 'tool', label: 'Quitando silencios' },
      { id: 4, kind: 'error', text: 'El clip no tiene audio' },
      { id: 5, kind: 'tool', label: 'Revisando el proyecto' }
    ]

    const blocks = groupMessageItems(items)
    expect(blocks.map((b) => b.kind)).toEqual(['activity', 'text', 'activity', 'error', 'activity'])
    expect((blocks[0] as ActivityBlock).summary).toBe('1 paso · Revisando el proyecto')
    expect((blocks[2] as ActivityBlock).summary).toBe('1 paso · Quitando silencios')
    expect((blocks[4] as ActivityBlock).summary).toBe('1 paso · Revisando el proyecto')
  })

  it('handles single steps, helper formatters, and empty or whitespace-only messages', () => {
    expect(formatStepCount(1)).toBe('1 paso')
    expect(formatStepCount(5)).toBe('5 pasos')
    expect(formatLabelCount('Mirando el video', 1)).toBe('Mirando el video')
    expect(formatLabelCount('Mirando el video', 4)).toBe('Mirando el video ×4')
    expect(
      buildActivitySummary(
        [
          { label: 'Mirando el video', count: 3 },
          { label: 'Consultando el catálogo', count: 1 }
        ],
        4
      )
    ).toBe('4 pasos · Mirando el video ×3, Consultando el catálogo')

    expect(groupMessageItems([])).toEqual([])
    expect(groupMessageItems([{ id: 1, kind: 'text', text: '   \n  ' }])).toEqual([])
  })
})
