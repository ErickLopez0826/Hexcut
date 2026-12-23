// Descarga desde enlace, filtros de Medios, permisos y huella de la IA, y aspecto del chat.
// Uso: npm run build && node tests/e2e/agent-ui.mjs <carpeta> [--sin-red]
// Descarga el componente y un video corto de YouTube ("Me at the zoo"). El chat se simula: no gasta cuota.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
const offline = process.argv.includes('--sin-red')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const file = (name) => join(out, name)
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('escena.mp4'))
ffmpeg('-f', 'lavfi', '-i', 'smptebars=size=1280x720', '-frames:v', '1', file('barras.png'))
ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=300:duration=6', file('tono.mp3'))
ffmpeg('-f', 'lavfi', '-i', 'testsrc=size=640x360', '-frames:v', '1', file('carta.png'))

// El chat solo se ve con una cuenta aceptada en este perfil.
mkdirSync(file('userdata'), { recursive: true })
writeFileSync(file('userdata/ai.json'), JSON.stringify({ claude: true, gemini: true }))
const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
  env: { ...process.env, HEXCUT_USER_DATA: file('userdata'), HEXCUT_DOWNLOAD_DIR: file('descargas'), HEXCUT_PORT: '0' }
})
const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}

try {
  const page = await app.firstWindow()
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1440, height: 900 })
  const shot = (name) => page.screenshot({ path: file(`${name}.png`) })
  const wait = (ms) => page.waitForTimeout(ms)

  const infoFile = file('userdata/mcp.json')
  for (let i = 0; i < 100 && !existsSync(infoFile); i++) await new Promise((r) => setTimeout(r, 100))
  const { url, token } = JSON.parse(readFileSync(infoFile, 'utf8'))
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const raw = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 })
    return { error: Boolean(result.isError), text: result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') }
  }
  const call = async (name, args) => {
    const { error, text } = await raw(name, args)
    if (error) throw new Error(`${name}: ${text}`)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  const state = () => call('get_state', { detail: true })
  const clips = async () => (await state()).tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t })))
  const clipBox = (id) => page.locator(`.tl-clip[data-clip-id="${id}"]`)

  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await wait(400)

  // ---------- medios y filtros (importados por una persona: sin icono) ----------
  await app.evaluate(({ dialog }, paths) => (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths })), [file('escena.mp4'), file('barras.png'), file('tono.mp3')])
  await page.getByRole('button', { name: 'Importar' }).click()
  await page.locator('.asset-card').nth(2).waitFor()
  check('lo importado a mano no lleva icono de IA', (await page.locator('.asset-card [title="Añadido por la IA"]').count()) === 0)
  const filter = (name) => page.locator('.library').getByRole('button', { name: new RegExp(`^${name}`) }).or(page.locator('.library').getByRole('tab', { name: new RegExp(`^${name}`) })).or(page.locator('.library').getByRole('radio', { name: new RegExp(`^${name}`) })).first()
  for (const [name, expected] of [['Videos', 1], ['Imágenes', 1], ['Audio', 1], ['Todos', 3]]) {
    await filter(name).click()
    await wait(300)
    check(`filtro ${name}`, (await page.locator('.asset-card').count()) === expected, `${await page.locator('.asset-card').count()} tarjetas`)
    if (name === 'Audio') await shot('filtro-audio')
  }

  // ---------- descarga desde un enlace ----------
  if (!offline) {
    await page.getByRole('button', { name: 'Desde un enlace' }).click()
    const field = page.getByLabel('Enlace del video o audio')
    await field.fill('https://www.youtube.com/watch?v=jNQXAC9IVRw')
    await field.press('Enter')
    await page.getByRole('button', { name: 'Descargar' }).waitFor({ timeout: 180_000 })
    check('muestra el título del enlace', (await page.getByText('Me at the zoo').count()) > 0)
    await shot('enlace-resultado')
    await page.getByRole('button', { name: 'Descargar' }).click()
    await page.getByText(/ya está en Medios/).waitFor({ timeout: 300_000 })
    check('el video descargado aparece en Medios', (await page.locator('.asset-card').count()) === 4)
    const video = readdirSync(file('descargas')).find((n) => n.endsWith('.mp4'))
    check('el archivo queda en la carpeta de descargas', Boolean(video), video)

    await field.fill('youtube.com/watch?v=jNQXAC9IVRw')
    await field.press('Enter')
    await page.getByRole('button', { name: 'Descargar' }).waitFor({ timeout: 180_000 })
    await page.locator('.library').getByRole('button', { name: /^Audio$/ }).or(page.locator('.library').getByRole('radio', { name: /^Audio$/ })).or(page.locator('.library').getByRole('tab', { name: /^Audio$/ })).first().click()
    await page.getByRole('button', { name: 'Descargar' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.asset-card').length === 5, null, { timeout: 300_000 })
    check('también descarga solo el audio', readdirSync(file('descargas')).some((n) => n.endsWith('.m4a')))
    check('no quedan archivos a medias', !readdirSync(file('descargas')).some((n) => /\.(part|ytdl)$/.test(n)))

    await field.fill('https://example.com/nada')
    await field.press('Enter')
    await page.getByText(/no es compatible|no existe|no hay ningún|no se pudo|no está/i).first().waitFor({ timeout: 120_000 })
    await shot('enlace-error')
    check('un enlace sin video muestra el error', true)
    await field.fill('')
  }

  // ---------- huella de la IA ----------
  const assets = (await state()).assets
  const videoAsset = assets.find((a) => a.name === 'escena.mp4')
  const first = (await call('clip_add', { assetId: videoAsset.id, duration: 4 })).clipId
  const second = (await call('clip_add', { assetId: videoAsset.id, duration: 4 })).clipId
  const marks = (id) => clipBox(id).locator('.ai-mark').count()
  check('lo que crea la IA lleva icono', (await marks(first)) === 1)
  await clipBox(first).click()
  await page.keyboard.press('Control+d')
  await wait(500)
  const copy = (await clips()).find((c) => c.kind === 'video' && c.id !== first && c.id !== second)
  await call('clip_update', { clipIds: [second], filter: 'sepia' })
  check('lo que edita la IA queda anotado', (await clips()).find((c) => c.id === second).ai.includes('filtro'))
  const sticker = await call('media_import', { paths: [file('tono.mp3')] })
  check('lo que ya estaba importado no pasa a ser de la IA', !(await state()).assets.find((a) => a.id === sticker[0].assetId).ai)

  await call('media_import', { paths: [file('carta.png')] })
  await page.getByRole('tab', { name: 'Medios' }).click()
  check('lo que importa la IA lleva icono en Medios', (await page.locator('.asset-card [title="Añadido por la IA"]').count()) === 1)

  // ---------- permisos ----------
  await clipBox(second).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Proteger de la IA' }).or(page.getByRole('button', { name: 'Proteger de la IA' })).first().click()
  await wait(300)
  check('el clip protegido muestra un escudo', (await clipBox(second).locator('.ai-shield').count()) === 1)
  const denied = await raw('clip_update', { clipIds: [second], filter: 'none' })
  check('la IA no puede cambiar el clip protegido', denied.error && /protegido/.test(denied.text), denied.text.slice(0, 60))
  check('la IA no puede borrarlo', (await raw('clip_delete', { clipIds: [second] })).error)
  check('ni quitar la protección deshaciendo', (await raw('undo')).error)
  check('la IA ve que está protegido', (await clips()).find((c) => c.id === second).protected === true)
  check('el permiso no está entre las herramientas de la IA', !(await client.listTools()).tools.some((t) => /protect/.test(t.name)))
  const allowed = await raw('clip_update', { clipIds: [first], filter: 'sepia' })
  check('sí puede cambiar los demás', !allowed.error)

  const track = (await clips()).find((c) => c.id === first).track
  await page.locator('.tl-track-header', { hasText: track.name }).first().click({ button: 'right' })
  await page.getByText('Proteger la pista de la IA').click()
  await wait(300)
  check('la IA no puede añadir nada a la pista protegida', (await raw('clip_add', { assetId: videoAsset.id, trackId: track.id, start: 30, duration: 2 })).error)
  await shot('protegido')

  // Lo que la persona vuelve a cambiar pierde la marca.
  await call('seek', { time: 1 })
  await clipBox(first).click()
  await page.locator('.applied-list, .inspector').first().waitFor()
  await clipBox(first).click({ button: 'right' })
  await page.getByText('Quitar filtro, efectos y transición').click()
  await wait(400)
  check('al rehacerlo una persona, la marca de ese cambio desaparece', !((await clips()).find((c) => c.id === first).ai ?? []).includes('filtro'))
  void copy

  // ---------- panel de permisos ----------
  await page.getByText('Asistente IA').click()
  await page.getByRole('button', { name: 'Permisos de la IA' }).click()
  await wait(300)
  await shot('permisos')
  const perms = page.getByRole('region', { name: 'Permisos de la IA' })
  check('el panel muestra la pista protegida', (await perms.getByRole('switch', { name: track.name }).getAttribute('aria-checked')) === 'false')
  await perms.getByRole('switch', { name: track.name }).click()
  await wait(300)
  check('desde el panel se vuelve a permitir', !(await state()).tracks.find((t) => t.id === track.id).protected)
  await page.getByRole('button', { name: 'Permisos de la IA' }).click()

  // ---------- chat (simulado) ----------
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    ipcMain.removeHandler('chat:send')
    ipcMain.handle('chat:send', async () => {
      const send = (event) => BrowserWindow.getAllWindows()[0].webContents.send('chat:event', event)
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      void (async () => {
        await sleep(150)
        send({ type: 'text', text: 'Voy a revisar el video.' })
        for (const name of ['get_state', 'view', 'view', 'view', 'view', 'catalog', 'catalog', 'catalog']) {
          send({ type: 'tool', text: `mcp__hexcut__${name}` })
          await sleep(250)
        }
        await sleep(1200)
        send({
          type: 'text',
          text: '## Listo\n\nHice **tres cambios**:\n\n1. Corté el silencio del inicio.\n2. Añadí el título `HOLA`.\n3. Puse un filtro:\n   - intensidad 0.8\n\n> Puedes deshacerlo con Ctrl+Z.\n\n| Clip | Cambio |\n|---|---|\n| escena.mp4 | filtro |\n\n```\nunaPalabraLarguisimaSinEspaciosQueNoDebeEnsancharElPanelBajoNingunaCircunstancia_1234567890\n```\n<img src=x onerror="window.__inyectado=1">'
        })
        send({ type: 'done' })
      })()
    })
  })
  const input = page.locator('.chat-input')
  const height = (await input.boundingBox()).height
  check('la caja de escritura es grande', height >= 60, `${Math.round(height)} px`)
  await input.fill('Edita el video\ncon calma\npor favor\ny que quede bonito\ncon un título')
  await wait(200)
  check('crece al escribir', (await input.boundingBox()).height > height, `${Math.round((await input.boundingBox()).height)} px`)
  await input.press('Enter')
  await wait(1400)
  await shot('chat-trabajando')
  await page.getByText('Listo', { exact: false }).first().waitFor()
  await wait(600)
  const reply = page.locator('.chat-msg.assistant').last()
  const said = await reply.innerText()
  check('las herramientas repetidas salen en un solo bloque', (said.match(/Mirando el video/g) ?? []).length <= 1, said.split('\n').filter((l) => /Mirando|Consultando|pasos/.test(l)).join(' | '))
  check('el Markdown se ve con formato', (await reply.locator('li').count()) >= 3 && (await reply.locator('strong').count()) >= 1 && !said.includes('**'))
  check('el HTML de la IA no se interpreta', (await page.evaluate(() => window.__inyectado)) === undefined && (await reply.locator('img').count()) === 0)
  const overflow = () => page.locator('.chat-messages').evaluate((n) => n.scrollWidth - n.clientWidth)
  check('nada ensancha el panel', (await overflow()) <= 1)
  await shot('chat-respuesta')
  await page.setViewportSize({ width: 1100, height: 680 })
  await wait(600)
  const visible = (await page.locator('.chat-messages').boundingBox()).height
  check('a 1100×680 la conversación tiene sitio', visible >= 140, `${Math.round(visible)} px`)
  check('a 1100×680 nada se desborda', (await overflow()) <= 1)
  await shot('chat-1100')
  await page.getByRole('tab', { name: 'Medios' }).click()
  await page.getByRole('button', { name: 'Desde un enlace' }).click()
  await wait(500)
  await shot('medios-1100')
  await client.close()
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 900))
  await (await app.firstWindow()).screenshot({ path: file('fallo.png') }).catch(() => {})
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 10) : 'ninguno')
  console.log(`fallos: ${failures}`)
  if (failures) process.exitCode = 1
  await app.close().catch(() => {})
}
