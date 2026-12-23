// ¿Qué modelo del chat entiende mejor un video? Mismo video y misma petición para todos, dentro de la app.
// Consume cuota real de Claude y Gemini. Uso: npm run build && node tests/e2e/video-bench.mjs <carpeta> [filtro]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const only = process.argv[3]
mkdirSync(out, { recursive: true })
rmSync(join(out, 'userdata'), { recursive: true, force: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { cwd: out })

// 90 s con figuras breves sobre un fondo que no para de moverse, un parpadeo, un objeto que
// cruza la pantalla y un código en letra pequeña. Así no basta con detectar cambios de plano.
const shape = (name, color, inside) =>
  ffmpeg('-f', 'lavfi', '-i', `color=c=${color}:s=170x170,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(${inside},255,0)'`, '-frames:v', '1', name)
shape('rojo.png', '0xd0342c', 'lte(hypot(X-85,Y-85),84)')
shape('amarillo.png', '0xf1c40f', 'lte(hypot(X-85,Y-85),84)')
shape('triangulo.png', '0x27ae60', 'lte(abs(X-85),Y/2)')
shape('azul.png', '0x2e6fd0', '1')
shape('cuadrado.png', '0xd0342c', '1')
shape('gris.png', '0x8a94a6', '1')
shape('turquesa.png', '0x1f8a80', 'lte(hypot(X-85,Y-85),84)')
const between = (from, length) => `between(t,${from},${from + length})`
const layers = [
  // Distracciones en movimiento continuo.
  ['gris.png', 'mod(t*173,W+w)-w', '60+40*sin(t)', '1'],
  ['turquesa.png', 'W-mod(t*97,W+w)', '480+30*cos(t*2)', '1'],
  ['gris.png', '300+250*sin(t*0.9)', 'mod(t*121,H+h)-h', '1'],
  ['azul.png', '180', '220', between(8.3, 0.9)],
  ['cuadrado.png', '880', '400', between(23.6, 0.8)],
  ['triangulo.png', '540', '100', between(35.2, 0.8)],
  ['rojo.png', '560', '280', between(47.4, 0.8)],
  ['amarillo.png', 'W-(t-61)*(W+w)/3', '300', between(61, 3)],
  ['rojo.png', '150', '420', `${between(70.1, 0.35)}+${between(71.2, 0.35)}+${between(72.3, 0.35)}`]
]
const inputs = ['-f', 'lavfi', '-i', 'color=c=0x203040:s=1280x720:r=30:d=90']
let graph = ''
let last = '0:v'
layers.forEach(([image, x, y, enable], i) => {
  inputs.push('-loop', '1', '-i', image)
  graph += `[${last}][${i + 1}:v]overlay=x='${x}':y='${y}':enable='${enable}':shortest=1[v${i}];`
  last = `v${i}`
})
graph += `[${last}]drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='CODIGO K7-4QX':fontsize=22:fontcolor=0xd0d0d0:x=1040:y=680:enable='${between(82.4, 1.1)}',format=yuv420p[out]`
ffmpeg(...inputs, '-filter_complex', graph, '-map', '[out]', '-t', '90', '-c:v', 'libx264', 'prueba.mp4')

const near = (value, truth) => typeof value === 'number' && Math.abs(value - truth) <= 0.5
const CHECKS = {
  azul: (r) => near(r.azul, 8.3),
  cuadradoRojo: (r) => near(r.cuadradoRojo, 23.6),
  triangulo: (r) => near(r.triangulo, 35.2),
  circuloRojo: (r) => near(r.circuloRojo, 47.4),
  codigo: (r) => String(r.codigo).toUpperCase().replace(/[^A-Z0-9]/g, '').includes('K74QX'),
  amarillaHacia: (r) => /izq/i.test(String(r.amarillaHacia)),
  vecesCirculoRojo: (r) => r.vecesCirculoRojo === 4
}
const PROMPT = `Revisa el video de la línea de tiempo (varias cosas duran menos de un segundo y hay figuras grises y turquesas moviéndose todo el rato, que no cuentan). Averigua:
1. En qué segundo aparece cada una: el cuadrado azul, el cuadrado rojo, el triángulo verde y, por primera vez, el círculo rojo.
2. Cuántas veces en total aparece el círculo rojo.
3. Hacia qué lado se mueve el círculo amarillo.
4. Qué código aparece escrito en letra pequeña.
Añade un marcador justo donde aparece por primera vez el círculo rojo. Edita solo eso.
Termina con una única línea así (con tus datos), sin nada después:
RESULTADO {"azul":0,"cuadradoRojo":0,"triangulo":0,"circuloRojo":0,"vecesCirculoRojo":0,"amarillaHacia":"izquierda o derecha","codigo":"..."}`

mkdirSync(file('userdata'), { recursive: true })
writeFileSync(file('userdata/ai.json'), JSON.stringify({ claude: true, gemini: true }))
const app = await _electron.launch({ args: ['.'], env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' } })
const results = []
try {
  const page = await app.firstWindow()
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'bench', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 })
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await call('media_import', { paths: [file('prueba.mp4')], addToTimeline: true })
  const catalog = await page.evaluate(() => window.hexcut.chatModels())
  const contenders = Object.entries(catalog)
    .flatMap(([provider, models]) => models.map((m) => ({ provider, model: m.id, name: m.name })))
    .filter((c) => !only || c.model.includes(only))

  for (const contender of contenders) {
    const before = ((await call('get_state')).markers ?? []).length
    const started = Date.now()
    const answer = await page.evaluate(async ({ provider, model, prompt }) => {
      await window.hexcut.chatReset()
      const got = { text: '', tools: [], errors: [] }
      let off
      const done = new Promise((finish) => {
        const timer = setTimeout(() => { got.errors.push('sin respuesta en 8 minutos'); void window.hexcut.chatStop(); finish() }, 480_000)
        off = window.hexcut.onChatEvent((e) => {
          if (e.type === 'text') got.text += e.text
          if (e.type === 'tool') got.tools.push(e.text)
          if (e.type === 'error') got.errors.push(e.text.slice(0, 300))
          if (e.type === 'done') { clearTimeout(timer); finish() }
        })
      })
      await window.hexcut.chatSend(provider, prompt, undefined, { model, effort: 'medium' })
      await done
      off()
      return got
    }, { ...contender, prompt: PROMPT })
    const seconds = Math.round((Date.now() - started) / 1000)

    const markers = (await call('get_state')).markers ?? []
    const added = markers.slice(before)
    let reply = null
    try {
      reply = JSON.parse(/RESULTADO\s*(\{.*\})/s.exec(answer.text)[1].replace(/\}[^}]*$/, '}'))
    } catch {
      /* sin línea de resultado: puntúa 0 en esa parte */
    }
    const passed = Object.entries(CHECKS).filter(([, ok]) => reply && ok(reply)).map(([name]) => name)
    if (added.some((m) => near(m.time, 47.4))) passed.push('marcador')
    const score = passed.length
    for (let i = 0; i < added.length; i++) await call('undo')

    const row = { ...contender, score, passed, seconds, tools: answer.tools.length, reply, marker: added.map((m) => m.time), errors: answer.errors }
    results.push(row)
    console.log(JSON.stringify(row))
    writeFileSync(file('resultados.json'), JSON.stringify(results, null, 2))
  }
  await client.close()
} finally {
  await app.close().catch(() => {})
}
console.log('\nmodelo | puntos de 8 | segundos | herramientas')
for (const r of [...results].sort((a, b) => b.score - a.score || a.seconds - b.seconds)) console.log(`${r.name} | ${r.score} | ${r.seconds} | ${r.tools}`)
