#!/usr/bin/env node
// Puente stdio → Hexcut, para clientes MCP externos:
//   claude mcp add hexcut -- node <ruta>/mcp/stdio.mjs
//   agy mcp add hexcut -- node <ruta>/mcp/stdio.mjs
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const base = process.env.APPDATA ?? join(homedir(), '.config')
const file = process.env.HEXCUT_MCP_FILE ?? join(base, 'Hexcut', 'mcp.json')

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)

async function forward(line) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  try {
    const { url, token } = JSON.parse(readFileSync(file, 'utf8'))
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream'
      },
      body: line
    })
    if (response.status === 202) return
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    send(await response.json())
  } catch (error) {
    if (message.id !== undefined) {
      send({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32000, message: `No se pudo conectar con Hexcut. Abre la aplicación. (${error.message})` }
      })
    }
  }
}

createInterface({ input: process.stdin }).on('line', (line) => line.trim() && void forward(line))
