// Mide los tirones al bajar por el catálogo de transiciones: fotogramas largos y tareas que bloquean.
// Uso: node tests/e2e/scroll.mjs <carpeta>
import { rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const out = resolve(process.argv[2])
rmSync(join(out, 'userdata-scroll'), { recursive: true, force: true })
const app = await _electron.launch({
  ...(process.env.HEXCUT_EXE ? { executablePath: process.env.HEXCUT_EXE, args: [] } : { args: ['.'] }),
  env: { ...process.env, HEXCUT_USER_DATA: join(out, 'userdata-scroll'), HEXCUT_PORT: '0' }
})
const errors = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => (m.type() === 'error' || /no compila/.test(m.text())) && errors.push(m.text().slice(0, 200)))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Crear primer proyecto' }).click()
  for (const [tab, pass] of [['Transiciones', 'primera bajada'], ['Transiciones', 'segunda bajada'], ['Filtros', 'filtros'], ['Efectos', 'efectos'], ['Texto', 'texto']]) {
    await page.locator('.library [role=tab]', { hasText: tab }).click()
    await page.waitForTimeout(tab === 'Transiciones' ? 1000 : 0)
    await page.evaluate(() => {
      document.querySelector('.library .panel-body').scrollTop = 0
      const stats = (window.__stats = { frames: [], tasks: [], running: true })
      new PerformanceObserver((list) => stats.tasks.push(...list.getEntries().map((e) => e.duration))).observe({ type: 'longtask' })
      let last = performance.now()
      const tick = (now) => {
        stats.frames.push(now - last)
        last = now
        if (stats.running) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const body = await page.locator('.library .panel-body').boundingBox()
    await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2)
    // Como una rueda de ratón girada sin parar, hasta llegar al final.
    for (let i = 0; i < 700; i++) {
      await page.mouse.wheel(0, 120)
      await page.waitForTimeout(25)
      if (i % 20 === 19) {
        const done = await page.evaluate(() => {
          const el = document.querySelector('.library .panel-body')
          return el.scrollTop + el.clientHeight >= el.scrollHeight - 2 && !document.querySelector('.lib-sentinel')
        })
        if (done) break
      }
    }
    await page.waitForTimeout(1500)
    const r = await page.evaluate(() => {
      const s = window.__stats
      s.running = false
      const sorted = [...s.frames].sort((a, b) => a - b)
      return {
        fotogramas: sorted.length,
        p99: Math.round(sorted[Math.floor(sorted.length * 0.99)]),
        peor: Math.round(sorted.at(-1)),
        tirones: s.frames.filter((f) => f > 50).length,
        lentos: s.frames.map((f, i) => [i, Math.round(f)]).filter(([, f]) => f > 50).slice(0, 10).join(' '),
        oculta: document.visibilityState,
        bloqueos: s.tasks.length,
        bloqueadoMs: Math.round(s.tasks.reduce((a, b) => a + b, 0)),
        tarjetas: document.querySelectorAll('.library .lib-card').length
      }
    })
    console.log(pass.padEnd(16), JSON.stringify(r))
    await page.screenshot({ path: join(out, `scroll-${tab}.png`) })
    if (r.tirones) process.exitCode = 1
  }

  // La animación al pasar el ratón: dos capturas de la misma tarjeta deben diferir.
  await page.locator('.library [role=tab]', { hasText: 'Transiciones' }).click()
  const card = page.locator('.library .lib-card').nth(8)
  await card.hover()
  await page.waitForTimeout(700)
  const first = await card.screenshot()
  await page.waitForTimeout(350)
  const second = await card.screenshot({ path: join(out, 'hover.png') })
  console.log('animación al pasar el ratón:', first.equals(second) ? 'NO se mueve' : 'se mueve')
  if (first.equals(second)) process.exitCode = 1
} catch (error) {
  console.log('FALLO:', error.message.slice(0, 500))
  process.exitCode = 1
} finally {
  console.log('errores:', errors.length ? errors.slice(0, 5) : 'ninguno')
  await app.close()
}
