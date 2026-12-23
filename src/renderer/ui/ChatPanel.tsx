import { CircleAlert, RotateCcw, Send, Sparkles, Square, UserRound } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { AiProvider } from '../../shared/ipc.ts'
import { useAi } from '../aiStore.ts'
import { bridge, saveChat, setUi, useUi } from '../app.ts'
import { AiConnect } from './AiConnect.tsx'
import { appendEvent, contextFor, finishTurn, loadChat, nextChatId, useChat } from '../chatStore.ts'
import { useModels } from '../modelStore.ts'
import { ModelPicker } from './ModelPicker.tsx'
import { usePermissions } from './AiPermissions.tsx'
import { ActivityGroup } from './chat/ActivityGroup.tsx'
import { groupMessageItems } from './chat/activity.ts'
import { MarkdownView } from './chat/MarkdownView.tsx'
import './chat.css'

const SUGGESTIONS = [
  'Quita los silencios',
  'Ponle un título al inicio',
  'Conviértelo a formato Reels',
  'Revisa el video y sugiere mejoras'
] as const

const TOOL_LABELS: Record<string, string> = {
  get_state: 'Revisando el proyecto',
  catalog: 'Consultando el catálogo',
  view: 'Mirando el video',
  batch: 'Aplicando varios cambios',
  media_import: 'Importando archivos',
  remove_silences: 'Quitando silencios',
  transcribe: 'Escuchando el audio',
  detect_scenes: 'Buscando escenas',
  sound_add: 'Poniendo un efecto de sonido',
  remove_background: 'Quitando el fondo',
  separate_audio: 'Separando el audio',
  subtitles_add: 'Escribiendo subtítulos',
  export_video: 'Exportando el video',
  project_save: 'Guardando el proyecto',
  translate_subtitles: 'Traduciendo subtítulos',
  clip_animate: 'Animando movimiento',
  clip_pose: 'Colocando en pantalla',
  clip_motionPoint: 'Ajustando el movimiento',
  project_open: 'Abriendo proyecto',
  project_new: 'Creando proyecto',
  project_settings: 'Cambiando ajustes',
  seek: 'Moviendo el cursor',
  undo: 'Deshaciendo',
  redo: 'Rehaciendo',
  asset_remove: 'Quitando recurso',
  track_add: 'Añadiendo pista',
  track_remove: 'Quitando pista',
  track_update: 'Cambiando pista',
  clip_add: 'Añadiendo clip',
  clip_addText: 'Añadiendo texto',
  clip_move: 'Moviendo clip',
  clip_trim: 'Recortando clip',
  clip_split: 'Cortando',
  clip_delete: 'Borrando clip',
  clip_duplicate: 'Duplicando clip',
  clip_speed: 'Cambiando velocidad',
  clip_update: 'Ajustando clip',
  clip_keyframes: 'Animando clip',
  clip_detachAudio: 'Separando audio',
  timeline_removeRanges: 'Quitando fragmentos',
  timeline_closeGaps: 'Cerrando huecos',
  timeline_moveClips: 'Moviendo clips',
  marker_add: 'Añadiendo marcador',
  marker_remove: 'Quitando marcador'
}

const NAMES: Record<AiProvider, string> = { claude: 'Claude', gemini: 'Gemini' }
const SCROLL_STICK_THRESHOLD = 36
const MIN_CONVERSATION_HEIGHT = 140
const TEXTAREA_BASE_MIN = 84
const TEXTAREA_ABS_MAX = 200
const TEXTAREA_FLOOR_MIN = 24

function formatToolLabel(rawName: string): string {
  const clean = rawName.replace(/^mcp__hexcut__/, '')
  return TOOL_LABELS[clean] ?? `Usando ${clean}`
}

export function ChatPanel({ hidden }: { hidden: boolean }) {
  const provider = useUi((s) => s.provider)
  const messages = useChat((s) => s.messages)
  const pendingProvider = useChat((s) => s.pending)
  const [draft, setDraft] = useState('')

  const panelRef = useRef<HTMLDivElement | null>(null)
  const headerRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)

  const responding = pendingProvider !== null
  const permissions = usePermissions()

  // Sin una cuenta aceptada no hay chat: se enseña cómo conectarla.
  const account = useAi((s) => s.accounts?.find((a) => a.provider === provider))
  const [showAccount, setShowAccount] = useState(false)
  const setup = !account?.connected || showAccount
  useEffect(() => setShowAccount(false), [provider])

  const groupedMessages = useMemo(
    () =>
      messages.map((msg) => ({
        msg,
        blocks: msg.role === 'assistant' ? groupMessageItems(msg.items) : []
      })),
    [messages]
  )

  const lastGrouped = groupedMessages[groupedMessages.length - 1]
  const hasLiveActivity =
    responding &&
    lastGrouped !== undefined &&
    lastGrouped.msg.role === 'assistant' &&
    lastGrouped.blocks.length > 0 &&
    lastGrouped.blocks[lastGrouped.blocks.length - 1]!.kind === 'activity'

  useEffect(
    () =>
      bridge.onChatEvent((event) => {
        const active = useChat.getState().pending
        // Eventos rezagados de una sesión detenida o de otro proyecto.
        if (!active) return
        if (event.type !== 'done') return appendEvent(active, event, formatToolLabel)
        finishTurn(active)
        void saveChat()
      }),
    []
  )

  const syncTextareaHeight = useCallback(() => {
    const textarea = inputRef.current
    const panel = panelRef.current
    if (!textarea) return

    let minHeight = TEXTAREA_BASE_MIN
    let maxHeight = TEXTAREA_ABS_MAX
    const panelHeight = panel?.clientHeight ?? 0

    if (panelHeight > 0) {
      const headerHeight = headerRef.current?.offsetHeight ?? 0
      const pickerEl = panel?.querySelector<HTMLElement>('.model-picker')
      const pickerHeight = pickerEl?.offsetHeight ?? 0
      const composerEl = composerRef.current
      const composerChrome = composerEl ? Math.max(0, composerEl.offsetHeight - textarea.offsetHeight) : 44
      const available = Math.max(
        TEXTAREA_FLOOR_MIN,
        panelHeight - headerHeight - pickerHeight - MIN_CONVERSATION_HEIGHT - composerChrome
      )
      const ratioCap = Math.floor(panelHeight * 0.35)
      maxHeight = Math.max(TEXTAREA_FLOOR_MIN, Math.min(TEXTAREA_ABS_MAX, ratioCap, available))
      minHeight = Math.min(TEXTAREA_BASE_MIN, maxHeight)
    }

    textarea.style.minHeight = `${minHeight}px`
    textarea.style.maxHeight = `${maxHeight}px`
    textarea.style.height = 'auto'
    const contentHeight = textarea.scrollHeight
    const targetHeight = Math.max(minHeight, Math.min(maxHeight, contentHeight))
    textarea.style.height = `${targetHeight}px`
    textarea.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden'

    // Si la caja crece estando al final, la conversación sigue al final.
    const list = scrollRef.current
    if (list && messages.length > 0 && stickToBottomRef.current) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages.length])

  useLayoutEffect(() => {
    if (hidden) return
    syncTextareaHeight()
  }, [draft, hidden, syncTextareaHeight])

  useEffect(() => {
    const panel = panelRef.current
    if (!panel || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!hidden) syncTextareaHeight()
    })
    observer.observe(panel)
    const picker = panel.querySelector<HTMLElement>('.model-picker')
    if (picker) observer.observe(picker)
    return () => observer.disconnect()
  }, [hidden, syncTextareaHeight])

  useEffect(() => {
    if (hidden) return
    const list = scrollRef.current
    if (!list) return
    if (messages.length === 0) {
      stickToBottomRef.current = true
      list.scrollTop = 0
      return
    }
    if (stickToBottomRef.current) {
      list.scrollTop = list.scrollHeight
    }
  }, [hidden, messages, responding])

  const handleScroll = () => {
    const list = scrollRef.current
    if (!list) return
    const distance = list.scrollHeight - list.scrollTop - list.clientHeight
    stickToBottomRef.current = distance <= SCROLL_STICK_THRESHOLD
  }

  const sendMessage = (raw: string) => {
    const text = raw.trim()
    if (!text || useChat.getState().pending) return
    const current = useUi.getState().provider
    const context = contextFor(current)
    stickToBottomRef.current = true
    setDraft('')
    useChat.setState((state) => ({
      pending: current,
      messages: [
        ...state.messages,
        { id: nextChatId(), role: 'user', provider: current, items: [{ id: nextChatId(), kind: 'text', text }] },
        { id: nextChatId(), role: 'assistant', provider: current, items: [] }
      ]
    }))

    // Si aún se están consultando los modelos, se espera para respetar lo elegido.
    const { load } = useModels.getState()
    void load()
      .then(() => bridge.chatSend(current, text, context, useModels.getState().choice[current]))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'No se pudo enviar el mensaje'
        appendEvent(current, { type: 'error', text: message }, formatToolLabel)
        finishTurn(current)
      })
  }

  const handleStop = () => {
    const active = useChat.getState().pending
    void bridge.chatStop()
    // Al detener, el proceso principal no envía 'done'.
    if (active) finishTurn(active)
    void saveChat()
  }

  const handleReset = () => {
    stickToBottomRef.current = true
    void bridge.chatReset()
    loadChat(null)
    void saveChat()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      sendMessage(draft)
    }
  }

  return (
    <div className={`chat ${setup ? 'setup' : ''} ${permissions.open ? 'permissions' : ''}`} ref={panelRef} style={hidden ? { display: 'none' } : undefined}>
      <div className="chat-header" ref={headerRef}>
        <div className="chat-providers chamfer" role="tablist" aria-label="Proveedor de IA">
          <button
            type="button"
            role="tab"
            aria-selected={provider === 'claude'}
            className={`btn ghost ${provider === 'claude' ? 'active' : ''}`}
            title="Usar Claude"
            onClick={() => setUi({ provider: 'claude' })}
          >
            Claude
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={provider === 'gemini'}
            className={`btn ghost ${provider === 'gemini' ? 'active' : ''}`}
            title="Usar Gemini"
            onClick={() => setUi({ provider: 'gemini' })}
          >
            Gemini
          </button>
        </div>
        {account?.connected && (
          <button
            type="button"
            className={`btn ghost icon ${showAccount ? 'active' : ''}`}
            onClick={() => setShowAccount((open) => !open)}
            title={`Cuenta conectada${account.account ? `: ${account.account}` : ''}`}
            aria-label="Cuenta de IA"
            aria-pressed={showAccount}
          >
            <UserRound size={14} aria-hidden="true" />
          </button>
        )}
        {permissions.button}
        <button
          type="button"
          className="btn ghost icon"
          onClick={handleReset}
          title="Nueva conversación: reinicia la sesión actual"
          aria-label="Nueva conversación"
        >
          <RotateCcw size={14} aria-hidden="true" />
        </button>
      </div>

      {permissions.panel}

      {setup && !permissions.open && <AiConnect provider={provider} />}

      <ModelPicker />

      <div className="chat-messages" ref={scrollRef} onScroll={handleScroll}>
        {messages.length === 0 ? (
          <div className="chat-empty chat-enter">
            <span className="chat-empty-mark hexagon" aria-hidden="true">
              <Sparkles size={15} />
            </span>
            <strong className="chat-empty-title">Asistente de edición</strong>
            <p className="chat-empty-desc">
              Pide cambios sobre la línea de tiempo. Puedes deshacer cualquier paso.
            </p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="btn chat-suggestion"
                  disabled={responding}
                  onClick={() => sendMessage(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          groupedMessages.map(({ msg, blocks }, msgIndex) => {
            if (msg.role === 'user') {
              const userText = msg.items
                .filter((item): item is Extract<typeof item, { kind: 'text' }> => item.kind === 'text')
                .map((item) => item.text)
                .join('\n')
              return (
                <div key={msg.id} className="chat-msg user chat-enter">
                  <div className="chat-bubble chamfer">
                    <div className="chat-user-text">{userText}</div>
                  </div>
                </div>
              )
            }

            if (blocks.length === 0) return null
            const isStreamingMessage = responding && msgIndex === groupedMessages.length - 1

            return (
              <div key={msg.id} className={`chat-msg assistant is-${msg.provider} chat-enter`}>
                <div className="chat-msg-head">
                  <span className={`chat-provider-hex hexagon is-${msg.provider}`} aria-hidden="true" />
                  <span className="chat-who">{NAMES[msg.provider]}</span>
                </div>
                <div className="chat-bubble chamfer">
                  {blocks.map((block, blockIndex) => {
                    if (block.kind === 'activity') {
                      const isLive = isStreamingMessage && blockIndex === blocks.length - 1
                      return <ActivityGroup key={block.id} block={block} active={isLive} />
                    }
                    if (block.kind === 'error') {
                      return (
                        <div key={block.id} className="chat-error" role="alert">
                          <CircleAlert size={13} aria-hidden="true" />
                          <span>{block.text}</span>
                        </div>
                      )
                    }
                    if (block.kind === 'status') {
                      return (
                        <div key={block.id} className="chat-status">
                          {block.text}
                        </div>
                      )
                    }
                    return <MarkdownView key={block.id} text={block.text} />
                  })}
                </div>
              </div>
            )
          })
        )}

        {responding && !hasLiveActivity && (
          <div className="chat-typing" role="status" aria-label="Respondiendo">
            <span className="chat-dot hexagon" aria-hidden="true" />
            <span className="chat-dot hexagon" aria-hidden="true" />
            <span className="chat-dot hexagon" aria-hidden="true" />
          </div>
        )}
      </div>

      <div className="chat-composer" ref={composerRef}>
        <div className="chat-composer-shell">
          <div className="chat-composer-box chamfer">
            <textarea
              ref={inputRef}
              className="chat-input"
              rows={1}
              aria-label="Mensaje para el asistente"
              placeholder={`Escribe a ${NAMES[provider]}…`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <div className="chat-actions">
              <span className="chat-hint">Enter envía · Mayús+Enter salto</span>
              {responding ? (
                <button
                  type="button"
                  className="btn chat-stop"
                  title="Detener la respuesta"
                  onClick={handleStop}
                >
                  <Square size={11} aria-hidden="true" />
                  <span>Detener</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary chat-send"
                  title="Enviar mensaje"
                  disabled={!draft.trim()}
                  onClick={() => sendMessage(draft)}
                >
                  <Send size={13} aria-hidden="true" />
                  <span>Enviar</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
