// Driver CDP da Tarefa 7.9.5 — automação real do Chrome (Flatpak) via
// DevTools Protocol, usando apenas Node >= 22 (fetch + WebSocket globais).
// Nenhuma dependência nova. Conduz o harness OPFS (opfs-harness.html)
// pelas etapas create -> (reinicia o navegador) -> reopen/reload ->
// duas abas -> final, esperando o título DONE793 que a página só define
// no resultado final de cada etapa. Escreve tudo em 793-cdp-results.json.
import { spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const PROFILE = path.join(homedir(), 'Downloads', 'chrome793-profile')
const PORT = 9223
const BASE = 'http://127.0.0.1:5195/mural/opfs-harness.html'
const OUT = '/tmp/opencode/793-cdp-results.json'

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
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.method ?? ''})`))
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

async function waitForDevtools(child) {
  const deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch { /* ainda subindo */ }
    await sleep(1000)
  }
  throw new Error(`DevTools não respondeu (filho vivo: ${child.exitCode === null})`)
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
  const version = await waitForDevtools(child)
  const browser = await connect(version.webSocketDebuggerUrl)
  return { child, browser, version }
}

async function killBrowser({ child, browser }) {
  try { await browser.send('Browser.close') } catch { /* já fechando */ }
  browser.close()
  await sleep(2000)
  try { process.kill(-child.pid, 'SIGTERM') } catch { /* processo já saiu */ }
  await sleep(1000)
  try { process.kill(-child.pid, 'SIGKILL') } catch { /* processo já saiu */ }
}

async function pageFromList(targetId) {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const target = targetId
    ? list.find((t) => t.id === targetId)
    : list.find((t) => t.type === 'page')
  if (!target) throw new Error('target de página não encontrado')
  const cdp = await connect(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  return cdp
}

async function evalText(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true })
  return res?.result?.value ?? ''
}

async function pollResult(cdp, timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs
  let lastText = ''
  while (Date.now() < deadline) {
    try {
      lastText = await evalText(cdp, `document.title === 'DONE793'
        ? (document.getElementById('result')?.textContent ?? '')
        : ''`)
      if (typeof lastText === 'string' && lastText.startsWith('RESULT_JSON:')) {
        return JSON.parse(lastText.slice('RESULT_JSON:'.length))
      }
    } catch { /* contexto destruído durante navegação/reload: tenta de novo */ }
    await sleep(500)
  }
  // Diagnóstico do último estado visível antes de desistir.
  try {
    const state = await evalText(cdp, `document.getElementById('result')?.textContent ?? document.title`)
    throw new Error(`timeout aguardando DONE793; último DOM: ${String(state).slice(0, 500)}`)
  } catch (error) {
    throw error instanceof Error && error.message.startsWith('timeout')
      ? error
      : new Error(`timeout aguardando DONE793; último texto: ${String(lastText).slice(0, 500)}`)
  }
}

async function runStep(cdp, url) {
  await cdp.send('Page.navigate', { url })
  return pollResult(cdp)
}

async function main() {
  const fresh = process.argv.includes('--fresh')
  if (fresh) rmSync(PROFILE, { recursive: true, force: true })
  const results = {}

  // Diag + create na 1ª instância do navegador.
  let handle = await launch()
  console.log('browser1:', handle.version.Browser)
  let page = await pageFromList()
  results.diagWorker = await runStep(page, `${BASE}?step=diag-worker`)
  console.log('diagWorker:', JSON.stringify(results.diagWorker))
  results.create = await runStep(page, `${BASE}?step=create`)
  console.log('create:', JSON.stringify(results.create))
  await killBrowser(handle)

  // Nova instância do navegador, mesmo perfil/diretório => mesmo OPFS.
  handle = await launch()
  console.log('browser2:', handle.version.Browser)
  page = await pageFromList()
  const expectParam = encodeURIComponent(
    JSON.stringify({ clientId: results.create.clientId, tx1: results.create.tx1 }),
  )
  results.reopen = await runStep(page, `${BASE}?step=reopen&expect=${expectParam}`)
  console.log('reopen:', JSON.stringify(results.reopen))
  results.reload = await runStep(page, `${BASE}?step=reload&expect=${expectParam}`)
  console.log('reload:', JSON.stringify(results.reload))

  // Duas abas simultâneas no mesmo navegador/perfil/origem.
  const { targetId } = await handle.browser.send('Target.createTarget', {
    url: `${BASE}?step=mtab-b`,
  })
  const pageB = await pageFromList(targetId)
  results.mtabA = await runStep(page, `${BASE}?step=mtab-a&partner=driver`)
  console.log('mtabA:', JSON.stringify(results.mtabA))
  results.mtabB = await pollResult(pageB, 60000)
  console.log('mtabB:', JSON.stringify(results.mtabB))

  results.final = await runStep(page, `${BASE}?step=final&expect=${expectParam}`)
  console.log('final:', JSON.stringify(results.final))

  await killBrowser(handle)
  writeFileSync(OUT, JSON.stringify(results, null, 2))
  console.log('saved:', OUT)
}

main().catch((error) => {
  console.error('DRIVER ERROR:', error)
  process.exitCode = 1
})
