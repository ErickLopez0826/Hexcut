/**
 * WebGL2 directo para lo que necesita dos imágenes a la vez (transiciones de
 * gl-transitions) y para las miniaturas de la biblioteca.
 */
import { glParams } from '../../core/catalog/transitions.ts'
import { GRADE_GLSL, gradeUniforms } from './grade.ts'

const SOURCES = import.meta.glob<string>('../../../node_modules/gl-transitions/glsl3/*.glsl', {
  eager: true,
  query: '?raw',
  import: 'default'
})

const sourceOf = (name: string) => SOURCES[`../../../node_modules/gl-transitions/glsl3/${name}.glsl`]

const VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

const HEADER = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 hxColor;
`

const transitionShader = (body: string) => `${HEADER}
uniform sampler2D hxFrom;
uniform sampler2D hxTo;
uniform float progress;
uniform float ratio;
vec4 getFromColor(vec2 uv) { return texture(hxFrom, uv); }
vec4 getToColor(vec2 uv) { return texture(hxTo, uv); }
${body}
void main() { hxColor = vec4(transition(vUv).rgb, 1.0); }
`

const GRADE_SHADER = `${HEADER}
uniform sampler2D hxFrom;
${GRADE_GLSL}
void main() {
  vec4 px = texture(hxFrom, vUv);
  hxColor = vec4(grade(px.rgb, vUv), 1.0);
}
`

interface Program {
  program: WebGLProgram
  location(name: string): WebGLUniformLocation | null
}

export class GlKit {
  readonly canvas = new OffscreenCanvas(2, 2)
  private gl: WebGL2RenderingContext
  private programs = new Map<string, Program | null>()
  private linking = new Map<string, WebGLProgram>()
  private textures: [WebGLTexture, WebGLTexture]

  constructor() {
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true })
    if (!gl) throw new Error('WebGL2 no está disponible')
    this.gl = gl
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    this.textures = [this.texture(), this.texture()]
  }

  private texture() {
    const gl = this.gl
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return texture
  }

  private program(key: string, fragment: () => string | null): Program | null {
    const found = this.programs.get(key)
    if (found !== undefined) return found
    const pending = this.linking.get(key)
    if (pending) return this.finish(key, pending)
    const source = fragment()
    return this.finish(key, source ? this.link(source) : null)
  }

  /** Lanza la compilación; no espera al resultado. */
  private link(source: string): WebGLProgram {
    const gl = this.gl
    const program = gl.createProgram()
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.bindAttribLocation(program, 0, 'aPosition')
    gl.linkProgram(program)
    return program
  }

  private finish(key: string, program: WebGLProgram | null): Program | null {
    const gl = this.gl
    let found: Program | null = null
    if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const cache = new Map<string, WebGLUniformLocation | null>()
      found = {
        program,
        location: (name) => {
          if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name))
          return cache.get(name)!
        }
      }
    } else if (program) {
      console.warn(`Sombreador "${key}" no compila: ${gl.getProgramInfoLog(program)}`)
      gl.deleteProgram(program)
    }
    this.linking.delete(key)
    this.programs.set(key, found)
    return found
  }

  /** Deja lista una transición sin congelar la interfaz mientras compila. */
  async prepare(name: string): Promise<void> {
    const key = `t:${name}`
    const parallel = this.gl.getExtension('KHR_parallel_shader_compile')
    const source = sourceOf(name)
    if (this.programs.has(key) || !parallel || !source) return
    let program = this.linking.get(key)
    if (!program) this.linking.set(key, (program = this.link(transitionShader(source))))
    while (this.linking.has(key) && !this.gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
      await new Promise((done) => setTimeout(done, 8))
    }
    if (this.linking.has(key)) this.finish(key, program)
  }

  /** Sube una imagen como origen (0) o destino (1). */
  upload(slot: 0 | 1, source: TexImageSource) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + slot)
    gl.bindTexture(gl.TEXTURE_2D, this.textures[slot])
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }

  private draw(width: number, height: number) {
    const gl = this.gl
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    gl.viewport(0, 0, width, height)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private compileTransition(name: string) {
    return this.program(`t:${name}`, () => {
      const source = sourceOf(name)
      return source ? transitionShader(source) : null
    })
  }

  canTransition = (name: string) => this.compileTransition(name) !== null

  /** Mezcla las dos imágenes subidas y deja el resultado en `canvas`. Si el efecto falla, funde. */
  transition(name: string, progress: number, width: number, height: number) {
    const gl = this.gl
    const info = glParams(name)
    const compiled = this.compileTransition(name)
    const program = compiled ?? this.compileTransition('Fade')!
    gl.useProgram(program.program)
    gl.uniform1i(program.location('hxFrom'), 0)
    gl.uniform1i(program.location('hxTo'), 1)
    gl.uniform1f(program.location('progress'), progress)
    gl.uniform1f(program.location('ratio'), width / height)
    if (compiled && info) {
      const types = info.types as Record<string, string | undefined>
      for (const [key, value] of Object.entries(info.params as Record<string, unknown>)) {
        const at = program.location(key)
        const list = value as number[]
        switch (types[key]) {
          case 'float': gl.uniform1f(at, value as number); break
          case 'int':
          case 'bool': gl.uniform1i(at, Number(value)); break
          case 'vec2': gl.uniform2fv(at, list); break
          case 'ivec2': gl.uniform2iv(at, list); break
          case 'vec3': gl.uniform3fv(at, list); break
          case 'vec4': gl.uniform4fv(at, list); break
        }
      }
    }
    this.draw(width, height)
  }

  /** Aplica un filtro a la imagen subida en el origen. */
  grade(filterId: string, amount: number, width: number, height: number) {
    const gl = this.gl
    const program = this.program('grade', () => GRADE_SHADER)!
    gl.useProgram(program.program)
    gl.uniform1i(program.location('hxFrom'), 0)
    const u = gradeUniforms(filterId, amount)
    gl.uniform4fv(program.location('uBasic'), u.uBasic)
    gl.uniform4fv(program.location('uTonal'), u.uTonal)
    gl.uniform3fv(program.location('uGain'), u.uGain)
    gl.uniform3fv(program.location('uTone'), u.uTone)
    gl.uniform3fv(program.location('uShadows'), u.uShadows)
    gl.uniform3fv(program.location('uHighlights'), u.uHighlights)
    gl.uniform1f(program.location('uAmount'), u.uAmount)
    this.draw(width, height)
  }

  destroy() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
