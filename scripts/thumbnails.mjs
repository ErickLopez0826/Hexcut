// Genera las miniaturas de transiciones y efectos para que la biblioteca no tenga que dibujarlas al vuelo.
// Ejecutar después de cambiar esos catálogos: node scripts/thumbnails.mjs
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { build } from 'vite'

const work = mkdtempSync(join(tmpdir(), 'hexcut-thumbs-'))
const assets = resolve('src/renderer/assets')
try {
  await build({
    configFile: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: work,
      emptyOutDir: false,
      minify: false,
      lib: { entry: resolve('scripts/thumbnails.entry.ts'), formats: ['iife'], name: 'thumbnails', fileName: () => 'page.js' }
    }
  })
  writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><body><script src="page.js"></script>')
  writeFileSync(
    join(work, 'main.cjs'),
    `const { app, BrowserWindow } = require('electron')
app.whenReady().then(() => new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } }).loadFile(${JSON.stringify(join(work, 'index.html'))}))`
  )
  const app = await _electron.launch({ args: [join(work, 'main.cjs'), `--user-data-dir=${join(work, 'profile')}`] })
  try {
    const page = await app.firstWindow()
    page.on('pageerror', (e) => console.error(e.message))
    page.on('console', (m) => /no compila/.test(m.text()) && console.error(m.text().slice(0, 200)))
    await page.waitForFunction(() => window.result, null, { timeout: 600_000 })
    const result = await page.evaluate(() => window.result)
    mkdirSync(assets, { recursive: true })
    const layouts = {}
    for (const [name, { image, ...layout }] of Object.entries(result)) {
      const bytes = Buffer.from(image.split(',')[1], 'base64')
      writeFileSync(join(assets, `${name}.webp`), bytes)
      layouts[name] = layout
      console.log(`${name}: ${layout.ids.length} miniaturas, ${(bytes.length / 1024).toFixed(0)} KB`)
    }
    writeFileSync(join(assets, 'thumbs.json'), JSON.stringify(layouts))
  } finally {
    await app.close()
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}
