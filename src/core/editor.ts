/**
 * Ejecuta comandos sobre el proyecto y guarda el historial. Sin dependencias de
 * la interfaz ni de Node, para poder probarlo aislado.
 */
import { enablePatches, produceWithPatches, applyPatches, type Patch } from 'immer'
import { assertAiAllowed, markAiEdits, unmarkHumanEdits } from './guard.ts'
import { COMMANDS, CommandError, type CommandDef, type CommandName, type CommandResult } from './commands.ts'
import { EPS, clipEnd, createProject, type Project } from './model.ts'

enablePatches()

export type Source = 'user' | 'ai'

export interface HistoryEntry {
  label: string
  source: Source
  patches: Patch[]
  inverse: Patch[]
  changed: string[]
  /** Entradas con la misma clave se fusionan (arrastrar un control, turno de IA). */
  mergeKey?: string
}

export interface ChangeEvent {
  project: Project
  changed: string[]
  source: Source
  label: string
  /** true cuando se creó o abrió otro proyecto. */
  replaced: boolean
}

export interface ExecuteOptions {
  source?: Source
  mergeKey?: string
  label?: string
}

const HISTORY_LIMIT = 300
const REPLACES_PROJECT: ReadonlySet<string> = new Set(['project.new', 'project.load'])

export class Editor {
  private state: Project
  private past: HistoryEntry[] = []
  private future: HistoryEntry[] = []
  private listeners = new Set<(e: ChangeEvent) => void>()

  constructor(initial: Project = createProject()) {
    this.state = initial
  }

  get project(): Project {
    return this.state
  }

  get history() {
    return { undo: this.past.map((e) => ({ label: e.label, source: e.source })), redoCount: this.future.length }
  }

  get canUndo() {
    return this.past.length > 0
  }

  get canRedo() {
    return this.future.length > 0
  }

  subscribe(listener: (e: ChangeEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  execute(name: CommandName | (string & {}), params: unknown = {}, options: ExecuteOptions = {}): CommandResult {
    const command = (COMMANDS as unknown as Record<string, CommandDef>)[name]
    if (!command) {
      throw new CommandError(`Comando desconocido "${name}". Disponibles: ${Object.keys(COMMANDS).join(', ')}`)
    }
    const parsed = command.params.safeParse(params)
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'params'}: ${i.message}`).join('; ')
      throw new CommandError(`Parámetros no válidos para ${name}: ${issues}`)
    }
    const source = options.source ?? 'user'
    let result: CommandResult = { changed: [] }
    let [next, patches, inverse] = produceWithPatches(this.state, (draft) => {
      result = command.run(draft, parsed.data)
      for (const track of draft.tracks) track.clips.sort((a, b) => a.start - b.start)
    })
    if (!patches.length) return result
    assertInvariants(next)
    if (source === 'ai') assertAiAllowed(this.state, next)

    const label = options.label ?? command.title
    const resets = REPLACES_PROJECT.has(name)
    if (!resets) {
      // La huella de la IA va en la misma entrada del historial: deshacer la restaura.
      const before = this.state
      const [marked, redo, undo] = produceWithPatches(next, (draft) => {
        if (source === 'ai') markAiEdits(before, draft, name)
        else unmarkHumanEdits(before, draft)
      })
      next = marked
      patches = [...patches, ...redo]
      inverse = [...undo, ...inverse]
    }
    this.commit(next, { label, source, patches, inverse, changed: result.changed, mergeKey: options.mergeKey }, resets)
    return result
  }

  private commit(next: Project, entry: HistoryEntry, resets = false) {
    this.state = next
    const last = this.past.at(-1)
    if (entry.mergeKey && last?.mergeKey === entry.mergeKey && !this.future.length) {
      last.patches.push(...entry.patches)
      last.inverse.unshift(...entry.inverse)
      last.changed = [...new Set([...last.changed, ...entry.changed])]
    } else {
      this.past.push(entry)
      if (this.past.length > HISTORY_LIMIT) this.past.shift()
    }
    this.future = []
    // Abrir o crear un proyecto no se puede deshacer.
    if (resets) this.past = []
    this.emit(entry.changed, entry.source, entry.label, resets)
  }

  /** Varios comandos como un único paso: si uno falla, no se aplica ninguno. */
  batch(commands: { name: string; params?: unknown }[], options: ExecuteOptions = {}): CommandResult[] {
    const replacing = commands.find((c) => REPLACES_PROJECT.has(c.name))
    if (replacing) throw new CommandError(`${replacing.name} no puede ir dentro de un lote: ejecútalo por separado`)
    const draft = new Editor(this.state)
    const results = commands.map((c, i) => {
      try {
        return draft.execute(c.name, c.params, { mergeKey: 'batch', source: options.source })
      } catch (error) {
        throw new CommandError(`Paso ${i + 1} (${c.name}): ${(error as Error).message}`)
      }
    })
    const entry = draft.past[0]
    if (!entry) return results
    const source = options.source ?? 'user'
    this.commit(draft.state, { ...entry, label: options.label ?? entry.label, source, mergeKey: options.mergeKey })
    return results
  }

  undo(source: Source = 'user'): boolean {
    const entry = this.past.at(-1)
    if (!entry) return false
    const previous = applyPatches(this.state, entry.inverse)
    if (source === 'ai') assertAiAllowed(this.state, previous)
    this.past.pop()
    this.state = previous
    this.future.push(entry)
    this.emit(entry.changed, 'user', `Deshacer: ${entry.label}`)
    return true
  }

  redo(source: Source = 'user'): boolean {
    const entry = this.future.at(-1)
    if (!entry) return false
    const next = applyPatches(this.state, entry.patches)
    if (source === 'ai') assertAiAllowed(this.state, next)
    this.future.pop()
    this.state = next
    this.past.push(entry)
    this.emit(entry.changed, 'user', `Rehacer: ${entry.label}`)
    return true
  }

  private emit(changed: string[], source: Source, label: string, replaced = false) {
    for (const l of this.listeners) l({ project: this.state, changed, source, label, replaced })
  }
}

function assertInvariants(p: Project) {
  for (const track of p.tracks) {
    for (let i = 0; i < track.clips.length; i++) {
      const clip = track.clips[i]!
      const prev = track.clips[i - 1]
      if (!(clip.duration > 0) || clip.start < -EPS) {
        throw new CommandError(`El clip ${clip.id} quedaría con un tiempo no válido`)
      }
      if (prev && clip.start < clipEnd(prev) - EPS) {
        throw new CommandError(`Los clips ${prev.id} y ${clip.id} quedarían superpuestos en "${track.name}"`)
      }
    }
  }
}
