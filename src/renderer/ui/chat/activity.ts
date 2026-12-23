/**
 * Pure grouping and summarization for AI tool activity blocks.
 * Works directly on persisted ChatItem arrays (kind: 'tool') without migration.
 */
import type { ChatItem } from '../../chatStore.ts'

export interface ActivityRun {
  label: string
  count: number
}

export interface ActivityCount {
  label: string
  count: number
}

export interface ActivityBlock {
  kind: 'activity'
  /** Stable key derived from the first tool item in the group. */
  id: number
  /** Raw tool labels in chronological order. */
  steps: string[]
  /** Consecutive identical steps collapsed in chronological order. */
  runs: ActivityRun[]
  /** Aggregated counts per distinct label, ordered by count descending then first appearance. */
  counts: ActivityCount[]
  /** Label of the latest step in the group. */
  current: string
  /** Total number of tool invocations in this block. */
  total: number
  /** Compact Spanish summary for collapsed finished state. */
  summary: string
}

export type MessageBlock =
  | { kind: 'text'; id: number; text: string }
  | { kind: 'error'; id: number; text: string }
  | { kind: 'status'; id: number; text: string }
  | ActivityBlock

export function formatStepCount(total: number): string {
  return total === 1 ? '1 paso' : `${total} pasos`
}

export function formatLabelCount(label: string, count: number): string {
  return count > 1 ? `${label} ×${count}` : label
}

export function buildActivitySummary(counts: readonly ActivityCount[], total: number): string {
  const prefix = formatStepCount(total)
  if (counts.length === 0) return prefix
  const maxShown = 2
  const shown = counts.slice(0, maxShown).map((entry) => formatLabelCount(entry.label, entry.count))
  const remaining = counts.length - shown.length
  const detail = remaining > 0 ? `${shown.join(', ')} y ${remaining} más` : shown.join(', ')
  return `${prefix} · ${detail}`
}

function createActivityBlock(id: number, steps: readonly string[]): ActivityBlock {
  const runs: ActivityRun[] = []
  const countMap = new Map<string, { label: string; count: number; order: number }>()

  for (let i = 0; i < steps.length; i++) {
    const label = steps[i]!
    const prevRun = runs[runs.length - 1]
    if (prevRun && prevRun.label === label) {
      prevRun.count++
    } else {
      runs.push({ label, count: 1 })
    }

    const existing = countMap.get(label)
    if (existing) {
      existing.count++
    } else {
      countMap.set(label, { label, count: 1, order: i })
    }
  }

  const counts: ActivityCount[] = [...countMap.values()]
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.order - b.order))
    .map(({ label, count }) => ({ label, count }))

  const total = steps.length
  return {
    kind: 'activity',
    id,
    steps: [...steps],
    runs,
    counts,
    current: steps[steps.length - 1] ?? '',
    total,
    summary: buildActivitySummary(counts, total)
  }
}

/**
 * Groups consecutive tool items into single ActivityBlocks.
 * Empty or whitespace-only text items are ignored so they never split a tool sequence.
 */
export function groupMessageItems(items: readonly ChatItem[]): MessageBlock[] {
  const blocks: MessageBlock[] = []
  let pendingId: number | null = null
  let pendingSteps: string[] = []

  const flushTools = () => {
    if (pendingId === null || pendingSteps.length === 0) return
    blocks.push(createActivityBlock(pendingId, pendingSteps))
    pendingId = null
    pendingSteps = []
  }

  for (const item of items) {
    if (item.kind === 'tool') {
      if (pendingId === null) pendingId = item.id
      pendingSteps.push(item.label)
      continue
    }

    if (item.kind === 'text') {
      if (!item.text.trim()) continue
      flushTools()
      blocks.push({ kind: 'text', id: item.id, text: item.text })
      continue
    }

    flushTools()
    if (item.kind === 'error') {
      blocks.push({ kind: 'error', id: item.id, text: item.text })
    } else if (item.kind === 'status') {
      blocks.push({ kind: 'status', id: item.id, text: item.text })
    }
  }

  flushTools()
  return blocks
}
