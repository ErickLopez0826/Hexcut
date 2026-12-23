import { Check, CircleAlert, Download, LogIn, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AiAccount, AiProvider } from '../../shared/ipc.ts'
import { ai, useAi } from '../aiStore.ts'
import './aiconnect.css'

interface ProviderInfo {
  name: string
  program: string
  requirement: string
}

const PROVIDERS: Record<AiProvider, ProviderInfo> = {
  claude: {
    name: 'Claude',
    program: 'Claude Code',
    requirement: 'Necesita una suscripción o cuenta de Anthropic.'
  },
  gemini: {
    name: 'Gemini',
    program: 'Antigravity CLI',
    requirement: 'Necesita una cuenta de Google.'
  }
}

type StepState = 'done' | 'active' | 'pending'

interface StepProps {
  number: number
  state: StepState
  title: string
  note?: string
  children?: ReactNode
}

function Step({ number, state, title, note, children }: StepProps) {
  return (
    <li className={`ai-connect-step is-${state} chamfer`}>
      <span className="ai-connect-step-hex hexagon" aria-hidden="true">
        {state === 'done' ? <Check size={11} strokeWidth={2.6} /> : number}
      </span>
      <div className="ai-connect-step-body">
        <span className="ai-connect-step-title">{title}</span>
        {note && <p className="ai-connect-step-note">{note}</p>}
        {children && <div className="ai-connect-step-actions">{children}</div>}
      </div>
    </li>
  )
}

export function AiConnect({ provider }: { provider: AiProvider }) {
  const accounts = useAi((s) => s.accounts)
  const working = useAi((s) => s.working)
  const error = useAi((s) => s.error)

  const [refreshing, setRefreshing] = useState(false)
  const mountedRef = useRef(true)

  const runRefresh = useCallback(() => {
    setRefreshing(true)
    void ai
      .refresh()
      .catch((err: unknown) => {
        const message =
          err instanceof Error
            ? err.message.replace(/^.*?Error: /, '')
            : 'No se pudo comprobar el estado de la IA.'
        useAi.setState({ error: message })
      })
      .finally(() => {
        if (mountedRef.current) setRefreshing(false)
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    runRefresh()

    const onFocus = () => {
      if (useAi.getState().working === null) runRefresh()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      mountedRef.current = false
      window.removeEventListener('focus', onFocus)
    }
  }, [runRefresh])

  const info = PROVIDERS[provider]
  const isWorking = working === provider

  const workingNotice = isWorking && (
    <div className="ai-connect-working chamfer" role="status" aria-live="polite">
      <span className="ai-connect-working-hex hexagon" aria-hidden="true" />
      <span>Comprobando…</span>
    </div>
  )

  const errorNotice = error && (
    <div className="ai-connect-error" role="alert">
      <CircleAlert size={14} aria-hidden="true" />
      <span>{error}</span>
    </div>
  )

  const footer = (
    <div className="ai-connect-footer">
      <button
        type="button"
        className="btn ghost ai-connect-refresh"
        disabled={isWorking || refreshing}
        title="Vuelve a comprobar si el programa o la sesión ya están listos en este equipo"
        onClick={runRefresh}
      >
        <RefreshCw
          size={12}
          className={refreshing ? 'ai-connect-spin' : undefined}
          aria-hidden="true"
        />
        <span>Volver a comprobar</span>
      </button>
    </div>
  )

  if (accounts === null) {
    return (
      <section className="ai-connect" aria-busy="true" aria-label={`Conectar ${info.name}`}>
        <div className="ai-connect-inner ai-connect-loading rise">
          <div className="ai-connect-loader" aria-hidden="true">
            <span className="ai-connect-loader-hex hexagon" />
            <span className="ai-connect-loader-hex hexagon" />
            <span className="ai-connect-loader-hex hexagon" />
          </div>
          <p className="ai-connect-loading-text" role="status">
            Buscando tu IA en este equipo…
          </p>
          {workingNotice}
          {errorNotice}
          {footer}
        </div>
      </section>
    )
  }

  const account: AiAccount = accounts.find((item) => item.provider === provider) ?? {
    provider,
    installed: false,
    signedIn: false,
    connected: false
  }

  return (
    <section className="ai-connect" aria-busy={isWorking} aria-label={`Conecta tu ${info.name}`}>
      <div className="ai-connect-inner rise">
        <header className="ai-connect-head">
          <div className="ai-connect-title-row">
            <span className={`ai-connect-mark hexagon is-${provider}`} aria-hidden="true" />
            <h2 className="ai-connect-title">{account.connected ? `Tu cuenta de ${info.name}` : `Conecta tu ${info.name}`}</h2>
          </div>
          <p className="ai-connect-sub">
            Se usa tu propia cuenta y tu cuota; Hexcut no guarda contraseñas ni claves.
          </p>
        </header>

        {account.connected && (
          <div className="ai-connect-card chamfer">
            <div className="ai-connect-card-head">
              <span className="ai-connect-step-hex hexagon is-done-hex" aria-hidden="true">
                <Check size={11} strokeWidth={2.6} />
              </span>
              <span className="ai-connect-card-title">Conectado</span>
            </div>
            {account.account && (
              <div className="ai-connect-account chamfer" title={account.account}>
                {account.account}
              </div>
            )}
            <button
              type="button"
              className="btn ai-connect-action"
              disabled={isWorking}
              title={`Hexcut deja de usar ${info.name}. No cierra tu sesión en ${info.program}`}
              onClick={() => void ai.disconnect(provider)}
            >
              Dejar de usar en Hexcut
            </button>
            <button
              type="button"
              className="ai-connect-link"
              disabled={isWorking}
              title={`Abre una terminal para iniciar sesión con otra cuenta de ${info.name}`}
              onClick={() => ai.setup(provider, 'login')}
            >
              Entrar con otra cuenta
            </button>
          </div>
        )}

        {!account.installed && (
          <ol className="ai-connect-steps">
            <Step
              number={1}
              state="active"
              title={`Instalar ${info.program}`}
              note="Se abre una ventana de PowerShell con el instalador oficial."
            >
              <button
                type="button"
                className="btn primary ai-connect-action"
                disabled={isWorking}
                title={`Abre PowerShell con el instalador oficial de ${info.program}`}
                onClick={() => ai.setup(provider, 'install')}
              >
                <Download size={13} aria-hidden="true" />
                <span>Instalar {info.program}</span>
              </button>
            </Step>
            <Step number={2} state="pending" title="Iniciar sesión" note={info.requirement} />
            <Step number={3} state="pending" title="Conectar" />
          </ol>
        )}

        {!account.connected && account.installed && account.signedIn === false && (
          <ol className="ai-connect-steps">
            <Step number={1} state="done" title={`Instalar ${info.program}`} />
            <Step
              number={2}
              state="active"
              title="Iniciar sesión"
              note={`${info.requirement} Se abrirá una terminal para entrar.`}
            >
              <button
                type="button"
                className="btn primary ai-connect-action"
                disabled={isWorking}
                title={`Abre una terminal para iniciar sesión en ${info.program}`}
                onClick={() => ai.setup(provider, 'login')}
              >
                <LogIn size={13} aria-hidden="true" />
                <span>Iniciar sesión</span>
              </button>
            </Step>
            <Step number={3} state="pending" title="Conectar" />
          </ol>
        )}

        {!account.connected && account.installed && account.signedIn === true && (
          <div className="ai-connect-card chamfer">
            <div className="ai-connect-card-head">
              <span className="ai-connect-step-hex hexagon is-done-hex" aria-hidden="true">
                <Check size={11} strokeWidth={2.6} />
              </span>
              <span className="ai-connect-card-title">Sesión encontrada en este equipo</span>
            </div>
            {account.account && (
              <div className="ai-connect-account chamfer" title={account.account}>
                {account.account}
              </div>
            )}
            <button
              type="button"
              className="btn primary ai-connect-action"
              disabled={isWorking}
              title={`Comprueba y activa esta cuenta de ${info.name} en Hexcut`}
              onClick={() => void ai.connect(provider)}
            >
              Usar esta cuenta
            </button>
            <button
              type="button"
              className="ai-connect-link"
              disabled={isWorking}
              title={`Abre una terminal para iniciar sesión con otra cuenta de ${info.name}`}
              onClick={() => ai.setup(provider, 'login')}
            >
              Entrar con otra cuenta
            </button>
          </div>
        )}

        {!account.connected && account.installed && account.signedIn === null && (
          <ol className="ai-connect-steps">
            <Step number={1} state="done" title={`Instalar ${info.program}`} />
            <Step number={2} state="active" title="Iniciar sesión" note={info.requirement}>
              <button
                type="button"
                className="btn ai-connect-action"
                disabled={isWorking}
                title={`Abre una terminal para iniciar sesión en ${info.program}`}
                onClick={() => ai.setup(provider, 'login')}
              >
                <LogIn size={13} aria-hidden="true" />
                <span>Iniciar sesión</span>
              </button>
            </Step>
            <Step number={3} state="active" title="Conectar">
              <button
                type="button"
                className="btn primary ai-connect-action"
                disabled={isWorking}
                title={`Comprueba tu sesión de ${info.name} y la activa en Hexcut`}
                onClick={() => void ai.connect(provider)}
              >
                Ya inicié sesión, conectar
              </button>
            </Step>
          </ol>
        )}

        {workingNotice}
        {errorNotice}
        {footer}
      </div>
    </section>
  )
}
