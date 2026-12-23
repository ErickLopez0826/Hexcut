/** Botón de subtítulos automáticos y sus opciones, en la pestaña Texto. */
import { Captions, Languages } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LANGUAGE_NAMES, TRANSLATE_FROM, TRANSLATE_TO } from '../../core/translation.ts'
import { SUBTITLE_LABELS, recommendedSubtitles, resolveSubtitles, subtitleSpeed, type SubtitleChoice, type SystemInfo } from '../../shared/requirements.ts'
import { actions, setUi, useUi } from '../app.ts'
import { Select, type SelectOption } from './controls/Select.tsx'
import { Toggle } from './controls/Toggle.tsx'

const LANGUAGE_OPTIONS: SelectOption[] = [
  { value: 'auto', label: 'Detectar' },
  { value: 'es', label: 'Español' },
  { value: 'en', label: 'Inglés' },
  { value: 'pt', label: 'Portugués' },
  { value: 'fr', label: 'Francés' },
  { value: 'de', label: 'Alemán' },
  { value: 'it', label: 'Italiano' },
  { value: 'ja', label: 'Japonés' }
]

const languages = (list: readonly (keyof typeof LANGUAGE_NAMES)[]) => list.map((value) => ({ value, label: LANGUAGE_NAMES[value] }))

/** Traduce los subtítulos ya creados, en el propio equipo. */
function Translator() {
  const busy = useUi((s) => s.busy)
  const spoken = useUi((s) => s.subtitleLanguage)
  const [from, setFrom] = useState(spoken === 'auto' ? 'es' : spoken)
  const [to, setTo] = useState(spoken === 'en' ? 'es' : 'en')

  useEffect(() => {
    if (spoken !== 'auto') setFrom(spoken)
  }, [spoken])

  return (
    <div className="lib-translate">
      <span className="section-title">Traducir subtítulos</span>
      <div className="lib-translate-row">
        <Select ariaLabel="Traducir desde" value={from} options={languages(TRANSLATE_FROM)} onChange={setFrom} />
        <span aria-hidden="true">→</span>
        <Select ariaLabel="Traducir a" value={to} options={languages(TRANSLATE_TO)} onChange={setTo} />
      </div>
      <button
        type="button"
        className="btn lib-wide"
        disabled={busy !== null || from === to}
        title="Traduce en tu equipo los subtítulos que ya hay. La primera vez descarga el traductor (unos 120 MB por idioma)."
        onClick={() => void actions.autoTranslate(from, to)}
      >
        <Languages size={15} /> Traducir
      </button>
    </div>
  )
}

export function SubtitleOptions() {
  const busy = useUi((s) => s.busy)
  const language = useUi((s) => s.subtitleLanguage)
  const game = useUi((s) => s.subtitleGame)
  const quality = useUi((s) => s.subtitleQuality)
  const [system, setSystem] = useState<SystemInfo | null>(null)

  useEffect(() => {
    void window.hexcut.systemInfo().then(setSystem)
  }, [])

  const automatic = system ? ` (${SUBTITLE_LABELS[recommendedSubtitles(system)].toLowerCase()})` : ''
  const qualities: SelectOption[] = [
    { value: 'auto', label: `Automática${automatic}` },
    ...Object.entries(SUBTITLE_LABELS).map(([value, label]) => ({ value, label }))
  ]

  return (
    <>
      <button
        type="button"
        className="btn primary lib-wide"
        disabled={busy !== null}
        title="Escucha tus videos y escribe lo que se dice. Funciona en tu equipo, sin enviar nada a internet."
        onClick={() => void actions.autoSubtitles()}
      >
        <Captions size={15} /> Subtítulos automáticos
      </button>
      <div className="lib-language" title="Elige el idioma si la detección automática se equivoca">
        <label htmlFor="subtitle-language">Idioma del video</label>
        <Select
          id="subtitle-language"
          ariaLabel="Idioma del video"
          value={language}
          options={LANGUAGE_OPTIONS}
          onChange={(value) => actions.setSubtitleLanguage(value)}
        />
      </div>
      <div className="lib-language" title="Más calidad entiende mejor con ruido, pero pide más equipo">
        <label htmlFor="subtitle-quality">Calidad</label>
        <Select
          id="subtitle-quality"
          ariaLabel="Calidad de los subtítulos"
          value={quality}
          options={qualities}
          onChange={(value) => actions.setSubtitleQuality(value as SubtitleChoice)}
        />
      </div>
      {system && (
        <p className="lib-hint">
          {subtitleSpeed(system, resolveSubtitles(system, quality))}.{' '}
          <button type="button" className="lib-link" onClick={() => setUi({ systemOpen: true })}>
            Requisitos
          </button>
        </p>
      )}
      <Toggle
        label="Incluir voces del juego"
        title="En grabaciones con las voces aparte (Discord), subtitula también a los personajes y al narrador. Se entienden peor que a las personas"
        checked={game}
        onChange={(value) => actions.setSubtitleGame(value)}
      />
      <Translator />
    </>
  )
}
