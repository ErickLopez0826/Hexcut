/**
 * La conversación es una sola por proyecto, aunque se alterne entre Claude y Gemini.
 * Al cambiar, a la otra IA se le pasa lo que todavía no conoce.
 */
import { create } from 'zustand'
import type { AiProvider, ChatEvent } from '../shared/ipc.ts'

export type ChatItem =
  | { id: number; kind: 'text'; text: string }
  | { id: number; kind: 'tool'; label: string }
  | { id: number; kind: 'error'; text: string }
  | { id: number; kind: 'status'; text: string }

export interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  provider: AiProvider
  items: ChatItem[]
}

interface ChatState {
  messages: ChatMessage[]
  /** Cuántos mensajes conoce ya la sesión abierta de cada IA. */
  seen: Record<AiProvider, number>
  pending: AiProvider | null
}

export const useChat = create<ChatState>(() => ({ messages: [], seen: { claude: 0, gemini: 0 }, pending: null }))

let lastId = 0
export const nextChatId = () => ++lastId

const NAMES: Record<AiProvider, string> = { claude: 'Claude', gemini: 'Gemini' }
const CONTEXT_LIMIT = 12_000

function hasVisibleContent(items: readonly ChatItem[]): boolean {
  return items.some((item) => item.kind !== 'text' || item.text.trim().length > 0)
}

function summarizeMessageForContext(items: readonly ChatItem[]): string {
  const parts: string[] = []
  let pendingTool: { label: string; count: number } | null = null

  const flushTool = () => {
    if (!pendingTool) return
    parts.push(pendingTool.count > 1 ? `[${pendingTool.label} ×${pendingTool.count}]` : `[${pendingTool.label}]`)
    pendingTool = null
  }

  for (const item of items) {
    if (item.kind === 'tool') {
      if (pendingTool && pendingTool.label === item.label) {
        pendingTool.count++
      } else {
        flushTool()
        pendingTool = { label: item.label, count: 1 }
      }
      continue
    }
    if (item.kind === 'text') {
      if (!item.text.trim()) continue
      flushTool()
      parts.push(item.text)
    }
  }
  flushTool()
  return parts.join(' ')
}

/** Lo dicho desde la última vez que participó `provider`, como texto. */
export function contextFor(provider: AiProvider): string | undefined {
  const { messages, seen } = useChat.getState()
  const lines = messages.slice(seen[provider]).flatMap((m) => {
    const text = summarizeMessageForContext(m.items)
    return text ? [`${m.role === 'user' ? 'Usuario' : NAMES[m.provider]}: ${text}`] : []
  })
  return lines.length ? lines.join('\n').slice(-CONTEXT_LIMIT) : undefined
}

export function loadChat(json: string | null) {
  let messages: ChatMessage[] = []
  try {
    const parsed: unknown = json ? JSON.parse(json) : []
    if (Array.isArray(parsed)) messages = parsed as ChatMessage[]
  } catch {
    /* conversación ilegible: se empieza de cero */
  }
  lastId = messages.reduce((max, m) => Math.max(max, m.id, ...m.items.map((i) => i.id)), lastId)
  useChat.setState({ messages, seen: { claude: 0, gemini: 0 }, pending: null })
}

/** Añade un evento de la IA al último mensaje suyo. */
export function appendEvent(provider: AiProvider, event: ChatEvent, toolLabel: (name: string) => string) {
  const { messages } = useChat.getState()
  const next = [...messages]
  let target = next.at(-1)
  if (!target || target.role !== 'assistant') {
    target = { id: nextChatId(), role: 'assistant', provider, items: [] }
    next.push(target)
  } else {
    target = { ...target, items: [...target.items] }
    next[next.length - 1] = target
  }
  const last = target.items.at(-1)
  if (event.type === 'text') {
    if (!event.text) return
    if (last?.kind === 'text') {
      // Claude entrega bloques completos; Gemini, fragmentos que se concatenan.
      const gap = provider === 'claude' && !last.text.endsWith('\n') && !event.text.startsWith('\n') ? '\n' : ''
      target.items[target.items.length - 1] = { ...last, text: last.text + gap + event.text }
    } else target.items.push({ id: nextChatId(), kind: 'text', text: event.text })
  } else if (event.type === 'tool') target.items.push({ id: nextChatId(), kind: 'tool', label: toolLabel(event.text) })
  else if (event.type === 'error') target.items.push({ id: nextChatId(), kind: 'error', text: event.text })
  else if (event.type === 'status' && event.text) target.items.push({ id: nextChatId(), kind: 'status', text: event.text })
  else return
  useChat.setState({ messages: next })
}

/** La respuesta terminó (o se detuvo): se quita si quedó vacía. */
export function finishTurn(provider: AiProvider) {
  const { messages, seen } = useChat.getState()
  const last = messages.at(-1)
  const trimmed = last?.role === 'assistant' && !hasVisibleContent(last.items) ? messages.slice(0, -1) : messages
  useChat.setState({ messages: trimmed, pending: null, seen: { ...seen, [provider]: trimmed.length } })
}
