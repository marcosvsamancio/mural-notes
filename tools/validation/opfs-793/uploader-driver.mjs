// Driver CDP mínimo da validação do uploader em navegador real (7.9.8):
// create (loop + quarentena sobre OPFS) -> fecha o Chrome -> verify
// (mesmo perfil/arquivo: clientId e quarentena persistem, fila drenada).
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const PROFILE = path.join(homedir(), 'Downloads', 'chrome793-uploader-profile')
const PORT = 9224
const BASE = 'http://127.0.0.1:5195/mural/opfs-harness.html'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.nextId = 1
    this.pending = new Map()
    ws.onmessage = (event) => {
      let msg
      try { msg = JSON.parse(String(event.data)) } catch { return }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      }
    }
  }
  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  close() { try { this.ws.close() } catch { /* noop */ } }
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error('websocket falhou'))
  })
  return new Cdp(ws)
}

async function launch() {
  const child = spawn('flatpak', [
    'run', 'com.google.Chrome',
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${PORT}`,
    '--remote-debugging-address=127.0.0.1',
    '--remote-allow-origins=*',
    'about:blank',
  ], { detached: true, stdio: 'ignore' })
  const deadline = Date.now() + 90000
  let version
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) { version = await res.json(); break }
    } catch { /* subindo */ }
    await sleep(1000)
  }
  if (!version) throw new Error('DevTools não respondeu')
  const browser = await connect(version.webSocketDebuggerUrl)
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const target = list.find((t) => t.type === 'page')
  const page = await connect(target.webSocketDebuggerUrl)
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  return { child, browser, page }
}

async function killBrowser({ child, browser }) {
  try { await browser.send('Browser.close') } catch { /* fechando */ }
  browser.close()
  await sleep(2000)
  try { process.kill(-child.pid, 'SIGTERM') } catch { /* saiu */ }
  await sleep(1000)
  try { process.kill(-child.pid, 'SIGKILL') } catch { /* saiu */ }
}

async function runStep(page, url) {
  await page.send('Page.navigate', { url })
  const deadline = Date.now() + 180000
  while (Date.now() < deadline) {
    try {
      const res = await page.send('Runtime.evaluate', {
        expression: `document.title === 'DONE793'
          ? (document.getElementById('result')?.textContent ?? '') : ''`,
        returnByValue: true,
      })
      const text = res?.result?.value ?? ''
      if (typeof text === 'string' && text.startsWith('RESULT_JSON:')) {
        return JSON.parse(text.slice('RESULT_JSON:'.length))
      }
    } catch { /* contexto em navegação */ }
    await sleep(500)
  }
  throw new Error(`timeout na etapa ${url}`)
}

async function main() {
  rmSync(PROFILE, { recursive: true, force: true })
  let handle = await launch()
  const created = await runStep(
    handle.page,
    `${BASE}?step=upload-persist&mode=create`,
  )
  console.log('upload-create:', JSON.stringify(created))
  await killBrowser(handle)

  handle = await launch()
  const verified = await runStep(
    handle.page,
    `${BASE}?step=upload-persist&mode=verify&expectClientId=${created.clientId}`,
  )
  console.log('upload-verify:', JSON.stringify(verified))
  await killBrowser(handle)
}

main().catch((error) => {
  console.error('DRIVER ERROR:', error)
  process.exitCode = 1
})
