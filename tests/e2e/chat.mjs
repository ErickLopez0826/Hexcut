// La conversación sobrevive al cambiar de IA y al volver a abrir el proyecto. Consume cuota real de Claude y Gemini.
// Uso: node tests/e2e/chat.mjs <carpeta>
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(join(out, 'userdata-chat'), { recursive: true, force: true })
// El chat solo se ve con una cuenta aceptada en este perfil.
mkdirSync(join(out, 'userdata-chat'), { recursive: true })
writeFileSync(join(out, 'userdata-chat', 'ai.json'), JSON.stringify({ claude: true, gemini: true }))
const launch = () =>
  _electron.launch({
    ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
    env: { ...process.env, HEXCUT_USER_DATA: join(out, 'userdata-chat'), HEXCUT_PORT: '0' }
  })
const errors = []
let failures = 0
const check = (label, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${label}${detail ? ` (${detail})` : ''}`)
}
let app, page

async function start() {
  app = await launch()
  page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.setViewportSize({ width: 1440, height: 900 })
}

async function ask(provider, message) {
  await page.getByRole('tab', { name: provider, exact: true }).click()
  await page.locator('.chat textarea').fill(message)
  const started = Date.now()
  await page.locator('.chat textarea').press('Enter')
  const stop = page.getByRole('button', { name: /Detener/ })
  await stop.waitFor({ timeout: 10_000 }).catch(() => {})
  await stop.waitFor({ state: 'detached', timeout: 240_000 })
  const reply = await page.locator('.chat-msg.assistant').last().innerText()
  console.log(`     ${provider} (${((Date.now() - started) / 1000).toFixed(1)} s): ${reply.replace(/\s+/g, ' ').slice(0, 200)}`)
  return reply
}

try {
  await start()
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  await page.getByText('Asistente IA').click()
  await ask('Claude', 'La palabra clave de este proyecto es "colibrí". No edites nada; responde solo: anotada.')
  const gemini = await ask('Gemini', '¿Cuál es la palabra clave de este proyecto? No edites nada; responde solo la palabra.')
  check('Gemini sabe lo hablado con Claude', /colibr/i.test(gemini))
  await ask('Gemini', 'Añade un marcador en el segundo 2 con la nota "revisar".')
  check('Gemini edita el proyecto', (await page.locator('.tl-marker').count()) === 1)
  const claude = await ask('Claude', 'Sin editar nada: ¿qué le pedí a Gemini que añadiera? Responde en una frase.')
  check('Claude sabe lo que hizo Gemini', /marcador/i.test(claude))
  const count = await page.locator('.chat-msg').count()
  check('ningún mensaje se borra al cambiar de IA', count === 8, `${count} mensajes`)

  await page.screenshot({ path: join(out, 'chat.png') })
  await page.waitForTimeout(800)
  await app.close()
  await start()
  await page.locator('.home-card').first().click()
  await page.getByText('Asistente IA').click()
  await page.waitForTimeout(800)
  const reopened = await page.locator('.chat-msg').count()
  check('la conversación sigue al reabrir el proyecto', reopened === count, `${reopened} mensajes`)
} catch (error) {
  failures++
  console.log('FALLO:', error.message.slice(0, 600))
  console.log(await page?.locator('.panel.right').innerText().catch(() => ''))
} finally {
  console.log('errores de consola:', errors.length ? errors.slice(0, 8) : 'ninguno')
  console.log(`fallos: ${failures}`)
  if (failures) process.exitCode = 1
  await app?.close().catch(() => {})
}
