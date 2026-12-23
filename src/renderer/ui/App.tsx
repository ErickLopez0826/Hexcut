import { Cpu, FileOutput, LayoutGrid, Redo2, Save, Search, Undo2 } from 'lucide-react'
import { useEffect } from 'react'
import { FORMATS, type FormatId } from '../../core/model.ts'
import { actions, editor, run, seek, currentTime, setUi, togglePlay, useProject, useUi } from '../app.ts'
import { ChatPanel } from './ChatPanel.tsx'
import { CommandPalette } from './CommandPalette.tsx'
import { CropDialog } from './CropDialog.tsx'
import { Home } from './Home.tsx'
import { useLayout } from './layout.ts'
import { ContextMenu } from './Menu.tsx'
import { Splitter } from './Splitter.tsx'
import { SystemDialog } from './SystemDialog.tsx'
import { ExportDialog } from './ExportDialog.tsx'
import { Inspector } from './Inspector.tsx'
import { Library } from './Library.tsx'
import { Preview, toggleFullscreen } from './Preview.tsx'
import { ToolsBanner } from './ToolsBanner.tsx'
import { Timeline } from './Timeline.tsx'
import { Tip } from './Tip.tsx'
import { Select } from './controls/Select.tsx'
import { Tooltips } from './controls/Tooltips.tsx'
import { FORMAT_SELECT_OPTIONS } from './controls/format.tsx'
import './app.css'

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const ctrl = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      // En el menú de proyectos o recortando, los atajos del editor no actúan.
      const { screen, cropClipId } = useUi.getState()
      if (screen !== 'editor' || cropClipId) return
      if (ctrl && key === 'k') {
        e.preventDefault()
        return setUi({ paletteOpen: !useUi.getState().paletteOpen })
      }
      // Al escribir, los atajos no deben actuar.
      if (target.matches('input:not([type=range]), textarea, select')) return
      const frame = 1 / editor.project.settings.fps
      const handled = () => {
        if (ctrl && key === 'z') return e.shiftKey ? actions.redo() : actions.undo()
        if (ctrl && key === 'y') return actions.redo()
        if (ctrl && key === 's') return void actions.save()
        if (ctrl && key === 'o') return void actions.open()
        if (ctrl && key === 'i') return void actions.importFiles()
        if (ctrl && key === 'e') return setUi({ exportOpen: true })
        if (ctrl && key === 'd') return actions.duplicate()
        if (ctrl && key === 'c') return actions.copy()
        if (ctrl && key === 'v') return actions.paste()
        if (ctrl && key === 'a') return actions.select(editor.project.tracks.flatMap((t) => t.clips.map((c) => c.id)))
        if (ctrl) return false
        if (key === ' ') return togglePlay()
        if (key === 'f') return toggleFullscreen()
        if (key === 's') return actions.split()
        if (key === 'delete' || key === 'backspace') return actions.remove(e.shiftKey)
        if (key === 'arrowleft') return seek(currentTime() - (e.shiftKey ? 1 : frame))
        if (key === 'arrowright') return seek(currentTime() + (e.shiftKey ? 1 : frame))
        if (key === 'home') return seek(0)
        if (key === 'end') return seek(Number.MAX_SAFE_INTEGER)
        if (key === 'm') return void run('marker.add', { time: currentTime() })
        if (key === 'escape') return actions.select([])
        return false
      }
      if (handled() !== false) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function TopBar() {
  const project = useProject()
  return (
    <header className="topbar">
      <span className="logo hexagon" />
      <strong className="brand">Hexcut</strong>
      <Tip below title="Mis proyectos" text="Vuelve al menú principal; todo se guarda solo"><button className="btn ghost icon" onClick={() => void actions.goHome()} aria-label="Mis proyectos"><LayoutGrid size={16} /></button></Tip>
      <Tip below title="Guardar copia en un archivo" keys="Ctrl+S"><button className="btn ghost icon" onClick={() => void actions.save()} aria-label="Guardar copia"><Save size={16} /></button></Tip>
      <span className="divider" />
      <Tip below title="Deshacer" keys="Ctrl+Z"><button className="btn ghost icon" disabled={!editor.canUndo} onClick={actions.undo} aria-label="Deshacer"><Undo2 size={16} /></button></Tip>
      <Tip below title="Rehacer" keys="Ctrl+Y"><button className="btn ghost icon" disabled={!editor.canRedo} onClick={actions.redo} aria-label="Rehacer"><Redo2 size={16} /></button></Tip>
      <input
        className="project-name"
        aria-label="Nombre del proyecto"
        key={project.name}
        defaultValue={project.name}
        onBlur={(e) => e.target.value.trim() && e.target.value !== project.name && run('project.settings', { name: e.target.value.trim() })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span className="spacer" />
      <Tip below title="Tu equipo" text="Qué funciona en este ordenador y con qué requisitos"><button className="btn ghost icon" onClick={() => setUi({ systemOpen: true })} aria-label="Tu equipo"><Cpu size={16} /></button></Tip>
      <button className="btn ghost" onClick={() => setUi({ paletteOpen: true })}><Search size={14} /> Buscar acción <kbd>Ctrl K</kbd></button>
      <Select
        className="format"
        ariaLabel="Formato del video"
        value={project.settings.format}
        options={FORMAT_SELECT_OPTIONS}
        onChange={(value) => {
          const format = value as FormatId
          const vertical = FORMATS[format].height > FORMATS[format].width
          // Al pasar a vertical, el fondo difuminado evita las barras negras.
          run('project.settings', { format, fit: vertical ? 'blur' : 'contain' })
        }}
      />
      <button className="btn primary" onClick={() => setUi({ exportOpen: true })}><FileOutput size={15} /> Exportar</button>
    </header>
  )
}

export function App() {
  useShortcuts()
  const rightTab = useUi((s) => s.rightTab)
  const toast = useUi((s) => s.toast)
  const busy = useUi((s) => s.busy)
  const screen = useUi((s) => s.screen)
  const layout = useLayout()
  return (
    <>
    <div
      className="app"
      style={{ gridTemplateRows: `48px minmax(0, 1fr) ${layout.timeline}px` }}
      inert={screen === 'home'}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void actions.importFiles([...e.dataTransfer.files].map((f) => window.hexcut.pathForFile(f)))
      }}
    >
      <TopBar />
      <main className="workspace" style={{ gridTemplateColumns: `${layout.left}px minmax(0, 1fr) ${layout.right}px` }}>
        <div className="slot">
          <Library />
          <Splitter area="left" />
        </div>
        <Preview />
        <div className="slot">
        <aside className="panel right">
          <div className="panel-tabs">
            <button className={`btn ghost ${rightTab === 'props' ? 'active' : ''}`} onClick={() => setUi({ rightTab: 'props' })}>Propiedades</button>
            <button className={`btn ghost ${rightTab === 'chat' ? 'active' : ''}`} onClick={() => setUi({ rightTab: 'chat' })}>Asistente IA</button>
          </div>
          {rightTab === 'props' && <Inspector />}
          {/* El chat permanece montado para no perder la conversación. */}
          <ChatPanel hidden={rightTab !== 'chat'} />
        </aside>
        <Splitter area="right" />
        </div>
      </main>
      <div className="slot">
        <Timeline />
        <Splitter area="timeline" />
      </div>
      <ExportDialog />
      <SystemDialog />
      <CommandPalette />
      <CropDialog />
    </div>
      {screen === 'home' && (
        <div className="home-layer">
          <Home />
        </div>
      )}
      <ContextMenu />
      <ToolsBanner />
      <Tooltips />
      {busy && <div className="busy chamfer rise"><span className="spinner hexagon" />{busy}</div>}
      {toast && <div key={toast.id} className={`toast chamfer rise ${toast.kind}`} role="status">{toast.text}</div>}
    </>
  )
}
