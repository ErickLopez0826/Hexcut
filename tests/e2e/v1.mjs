// Recorte, selector de modelo, permisos, calidad de exportación, vista alejada y traductor.
// Uso: npm run build && node tests/e2e/v1.mjs <carpeta> [--sin-red]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const offline = process.argv.includes('--sin-red')
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'userdata'), { recursive: true })
const file = (name) => join(out, name)
writeFileSync(file('userdata/ai.json'), JSON.stringify({ claude: true, gemini: true }))
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=8', '-pix_fmt', 'yuv420p', file('video.mp4')])

const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
  env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_PORT: '0' }
})
const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1100, height: 680 })
  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name, args = {}, timeout = 600000) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout })
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const clips = async () => (await call('get_state', { detail: true })).tracks.flatMap((t) => t.clips)
  const shot = (name) => page.screenshot({ path: file(`${name}.png`) })
  const settle = () => page.waitForTimeout(500)

  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  const [{ assetId }] = await call('media_import', { paths: [file('video.mp4')] })
  await call('clip_add', { assetId })

  // ---- Recorte: cambiar de proporción no debe encoger ----
  await page.locator('.tl-clip').first().click()
  await page.getByRole('button', { name: 'Recortar imagen' }).first().click()
  await page.locator('.crop-box').waitFor()
  const ratio = (name) => page.locator('.crop-ratios').getByRole('radio', { name }).click()
  const size = async () => {
    const box = await page.locator('.crop-box').boundingBox()
    const frame = await page.locator('.crop-frame').boundingBox()
    return { w: box.width / frame.width, h: box.height / frame.height }
  }
  await ratio('1:1')
  const first = await size()
  for (const name of ['9:16', '4:5', '16:9', '9:16', '1:1']) await ratio(name)
  const again = await size()
  check('1:1 tras varios cambios mide lo mismo', Math.abs(again.w - first.w) < 0.01 && Math.abs(again.h - first.h) < 0.01, JSON.stringify([first, again]))
  await ratio('Original')
  const full = await size()
  check('«Original» vuelve a la imagen entera', full.w > 0.99 && full.h > 0.99, JSON.stringify(full))
  await page.keyboard.press('Escape')
  await settle()

  // ---- Selector de modelo y permisos ----
  await page.getByRole('button', { name: 'Asistente IA' }).click()
  await page.locator('.model-trigger').click()
  await page.locator('.model-dropdown').waitFor()
  await settle()
  const scroll = await page.locator('.model-dropdown').evaluate((el) => ({ content: el.scrollHeight, shown: el.clientHeight }))
  check('el desplegable de modelos no tiene barra vertical', scroll.content <= scroll.shown, JSON.stringify(scroll))
  const last = await page.locator('.model-option').last().boundingBox()
  const hit = await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('.model-option')), [last.x + last.width / 2, last.y + last.height - 3])
  check('la última opción se ve entera', hit && last.y + last.height <= 680)
  await page.locator('.model-option').last().click()
  check('se puede elegir la última', (await page.locator('.model-trigger').innerText()).includes('Haiku'))
  await page.locator('.model-trigger').click()
  check('ya no dice «Mejor para video»', (await page.getByText('Mejor para video').count()) === 0)
  await settle()
  await shot('01-modelos')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Permisos de la IA' }).click()
  await settle()
  check('permisos no muestra el selector de modelos', !(await page.locator('.model-picker').isVisible()))
  await shot('02-permisos')
  await page.getByRole('button', { name: 'Cerrar permisos' }).click()
  check('al cerrar vuelve el chat', await page.locator('.model-picker').isVisible())

  // ---- Exportar ----
  await page.getByRole('button', { name: 'Exportar', exact: true }).click()
  await page.getByRole('dialog').waitFor()
  await settle()
  const quality = await page.locator('[aria-labelledby="export-quality-label"] [role="radio"]').allInnerTexts()
  check('calidad de baja a alta', quality.map((t) => t.trim()).join(',') === 'Baja,Media,Alta', quality.join(','))
  await shot('03-exportar')
  await page.keyboard.press('Escape')
  await settle()

  // ---- Vista alejada ----
  const width = () => page.locator('.stage canvas').evaluate((c) => c.getBoundingClientRect().width)
  const before = await width()
  await page.getByRole('button', { name: /Tamaño de la vista/ }).click()
  await settle()
  check('alejar la vista deja margen', Math.abs((await width()) / before - 0.75) < 0.03)
  await page.getByRole('button', { name: /Tamaño de la vista/ }).click()
  await page.getByRole('button', { name: /Tamaño de la vista/ }).click()
  await page.getByRole('button', { name: /Tamaño de la vista/ }).click()
  await page.getByRole('button', { name: 'Pistas compactas' }).click()
  const track = await page.locator('.tl-track-header').first().boundingBox()
  check('pistas compactas', track.height <= 32, String(track.height))
  await shot('04-compactas')
  await page.getByRole('button', { name: 'Pistas compactas' }).click()

  // ---- Traducción ----
  const spanish = {
    segments: [
      { start: 0, end: 2, text: 'Hola, este es mi editor de video.' },
      { start: 2, end: 4, text: 'Hoy vamos a probar los subtítulos automáticos.' },
      { start: 4, end: 6, text: '¡No bajes! Tu suerte se va a acabar.' }
    ]
  }
  await call('subtitles_add', spanish)
  const subtitles = async () =>
    (await clips()).filter((c) => c.text).sort((a, b) => a.start - b.start).map((c) => c.text.content)
  if (!offline) {
    let started = Date.now()
    await call('translate_subtitles', { from: 'es', to: 'en' })
    const english = await subtitles()
    check('traduce al inglés', /video editor/i.test(english[0]) && /subtitles/i.test(english[1]), english.join(' / '))
    console.log(`     es→en con descarga: ${((Date.now() - started) / 1000).toFixed(0)} s`)
    await call('subtitles_add', spanish)
    started = Date.now()
    await call('translate_subtitles', { from: 'es', to: 'fr' })
    const french = await subtitles()
    check('traduce al francés pasando por el inglés', /vidéo/i.test(french[0]), french.join(' / '))
    console.log(`     es→fr: ${((Date.now() - started) / 1000).toFixed(0)} s`)

    // Desde la interfaz, donde la traducción es un solo paso de deshacer.
    await call('subtitles_add', spanish)
    await page.getByRole('tab', { name: 'Texto' }).click()
    await page.getByRole('button', { name: 'Traducir', exact: true }).click()
    await page.getByText('3 subtítulos traducidos').waitFor({ timeout: 120000 })
    check('el botón Traducir funciona', /video/i.test((await subtitles())[0]), (await subtitles())[0])
    await shot('05-traductor')
    await page.getByRole('button', { name: 'Deshacer' }).click()
    await settle()
    check('un solo deshacer recupera el español', (await subtitles())[0]?.startsWith('Hola'), (await subtitles())[0])
  }
// ---- Movimiento ----
  await call('project_new', {})
  await settle()
  const [{ assetId: again2 }] = await call('media_import', { paths: [file('video.mp4')] })
  const moving = (await call('clip_add', { assetId: again2 })).clipId
  await call('clip_update', { clipIds: [moving], transform: { scale: 0.35, x: -0.25 } })
  await call('seek', { time: 0 })
  await page.locator('.tl-clip').first().click()
  await page.getByRole('button', { name: 'Propiedades' }).click()
  await page.getByRole('button', { name: 'Añadir movimiento' }).scrollIntoViewIfNeeded()
  await shot('06-sin-movimiento')
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  await settle()
  const get = async () => (await clips()).find((c) => c.id === moving)
  check('crea los dos puntos', (await get()).keyframes.x?.map((k) => k.time).join(',') === '0,2', JSON.stringify((await get()).keyframes.x))

  // Arrastrar el elemento en la vista previa define el destino.
  const canvas = await page.locator('.stage canvas').boundingBox()
  const at = (x, y) => [canvas.x + canvas.width * (0.5 + x), canvas.y + canvas.height * (0.5 + y)]
  await page.mouse.move(...at(-0.25, 0.05))
  await page.mouse.down()
  await page.mouse.move(...at(0.05, 0.1), { steps: 6 })
  await page.mouse.move(...at(0.25, 0.25), { steps: 6 })
  await page.mouse.up()
  await settle()
  const end = (await get()).keyframes
  check('arrastrar define el destino sin crear más puntos', end.x.length === 2 && Math.abs(end.x[1].value - 0.25) < 0.02 && Math.abs(end.y[1].value - 0.2) < 0.02, JSON.stringify([end.x, end.y]))
  check('el punto de partida no se toca', Math.abs(end.x[0].value + 0.25) < 0.001)
  check('dibuja la trayectoria', (await page.locator('.gizmo svg').count()) > 0)
  await shot('07-con-movimiento')

  // La exportación se mueve igual: el centro del elemento, al principio y al final.
  await call('export_video', { path: file('movimiento.mp4'), resolution: 360, overwrite: true })
  const centre = (second) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(second), '-i', file('movimiento.mp4'), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 24 })
    let sumX = 0
    let n = 0
    for (let i = 0; i < raw.length; i++) if (raw[i] > 40) (sumX += i % 640), n++
    return sumX / n / 640 - 0.5
  }
  const starts = centre(0)
  const ends = centre(4)
  check('el video exportado empieza y acaba donde se marcó', Math.abs(starts + 0.25) < 0.04 && Math.abs(ends - 0.25) < 0.04, `${starts.toFixed(2)} → ${ends.toFixed(2)}`)

  await page.getByRole('button', { name: 'Quitar movimiento' }).scrollIntoViewIfNeeded()
  await shot('08-puntos')
  await page.getByRole('button', { name: 'Quitar movimiento' }).click()
  await settle()
  check('quitar movimiento', !(await get()).keyframes.x)
  check('sin errores en la consola', !errors.length, errors.join(' | '))
  await client.close()
} catch (error) {
  check('la prueba llega al final', false, error.message)
} finally {
  await app.close()
  console.log(`fallos: ${failures}`)
  process.exit(failures ? 1 : 0)
}
