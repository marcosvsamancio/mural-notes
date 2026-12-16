// Driver CDP da Etapa 3 da Tarefa 7.10 — exercita o PWA real (dev server)
// via mecanismo DEV de diagnóstico, sem chamar o endpoint diretamente:
// toda escrita é local (execute/tx no PowerSync) e quem envia é o uploader
// já integrado ao serviço de sincronização.
//
// Uso: node tools/validation/e2e-710/driver.mjs --phase <e01|e02|e03|e04a|e04b-e05|e06>
// Credenciais são lidas de .env.test.local (nunca impressas). JWTs ficam
// apenas na sessão do perfil do navegador, em memória/sessão do processo.
import { spawn } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const phase = process.argv.includes('--phase')
  ? process.argv[process.argv.indexOf('--phase') + 1]
  : 'e01'
const BASE = 'http://127.0.0.1:5195/mural'
const PAGE = `${BASE}/diagnostico-persistencia`
const CRUD = 'd0571d2f-143b-46db-a451-8e4410410ab1'
const PRIVADO = 'cb842164-2089-4e40-8c05-0f14e77ce616'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function loadEnv(file) {
  const vals = {}
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const i = line.indexOf('=')
    if (i > 0 && !line.startsWith('#')) vals[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return vals
}
const envLocal = loadEnv('.env.local')
const cred = loadEnv('.env.test.local')

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    ws.onmessage = (event) => {
      let msg
      try { msg = JSON.parse(String(event.data)) } catch { return }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
        return
      }
      if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) void fn(msg.params)
      }
    }
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, [])
    this.listeners.get(method).push(fn)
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

async function launch(profileName, port) {
  const profile = path.join(homedir(), 'Downloads', profileName)
  const child = spawn('flatpak', [
    'run', 'com.google.Chrome',
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    '--remote-allow-origins=*',
    'about:blank',
  ], { detached: true, stdio: 'ignore' })
  let version
  const deadline = Date.now() + 90000
  while (Date.now() < deadline && !version) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) version = await res.json()
    } catch { /* subindo */ }
    if (!version) await sleep(1000)
  }
  if (!version) throw new Error('DevTools não respondeu')
  const browser = await connect(version.webSocketDebuggerUrl)
  return { child, browser, profile, port }
}

async function killBrowser({ child, browser }) {
  try { await browser.send('Browser.close') } catch { /* fechando */ }
  browser.close()
  await sleep(1500)
  try { process.kill(-child.pid, 'SIGTERM') } catch { /* saiu */ }
  await sleep(800)
  try { process.kill(-child.pid, 'SIGKILL') } catch { /* saiu */ }
}

async function newPage(browser, port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const target = list.find((t) => t.type === 'page')
  const page = await connect(target.webSocketDebuggerUrl)
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Network.enable')
  page.on('Page.javascriptDialogOpening', async () => {
    await page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => undefined)
  })
  return page
}

async function ev(page, expression) {
  const res = await page.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  })
  if (res?.exceptionDetails) {
    const desc = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text
    throw new Error(`avaliação falhou: ${String(desc).slice(0, 300)}`)
  }
  return res?.result?.value
}

async function waitFor(page, expression, label, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await ev(page, expression)
      if (last) return last
    } catch { /* navegação em curso */ }
    await sleep(700)
  }
  throw new Error(`timeout aguardando: ${label} (último: ${String(last).slice(0, 200)})`)
}

async function scrape(page) {
  return ev(page, `(() => {
    const text = document.body?.innerText ?? '';
    const findDd = (label) => {
      const dt = [...document.querySelectorAll('dt')].find((x) => x.textContent.includes(label));
      return dt?.nextElementSibling?.textContent?.trim() ?? null;
    };
    const logItems = [...document.querySelectorAll('li')]
      .map((li) => li.innerText.trim())
      .filter((t) => t.includes('· cartão ') && t.includes('—'));
    return JSON.stringify({
      url: location.href,
      queue: findDd('Fila de upload'),
      problems: findDd('Problemas (quarentena'),
      logTail: logItems.slice(0, 6),
      hasDevSection: text.includes('Diagnóstico DEV — uploader'),
      snippet: text.slice(0, 600),
    });
  })()`)
}

async function scrapeParsed(page) {
  return JSON.parse(await scrape(page))
}

async function fill(page, id, value) {
  await ev(page, `(() => {
    const el = document.getElementById('${id}');
    el.focus();
    let proto = el;
    let setter;
    while (proto && !setter) {
      setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      proto = Object.getPrototypeOf(proto);
    }
    if (setter) setter.call(el, '');
  })()`)
  await page.send('Input.insertText', { text: value })
}

async function setSelect(page, id, value) {
  await ev(page, `(() => {
    const el = document.getElementById('${id}');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(el, '${value}');
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return el.value;
  })()`)
}

async function selectSpace(page, spaceId) {
  await waitFor(page, `[...document.querySelectorAll('#dev-card-space option')].some((o) => o.value === '${spaceId}')`, 'opção do espaço CRUD', 60000)
  await setSelect(page, 'dev-card-space', spaceId)
}

async function clickButton(page, textFragment) {
  const found = await ev(page, `(() => {
    const b = [...document.querySelectorAll('button')]
      .find((x) => x.textContent.includes('${textFragment}'));
    if (!b || b.disabled) return false;
    b.click();
    return true;
  })()`)
  if (!found) throw new Error(`botão não encontrado/habilitado: ${textFragment}`)
}

async function login(page, email, password, expectSubPrefix) {
  await page.send('Page.navigate', { url: `${BASE}/entrar` })
  await waitFor(page, `!!document.getElementById('auth-email')`, 'campo de e-mail')
  await fill(page, 'auth-email', email)
  await fill(page, 'auth-password', password)
  const submitted = await ev(page, `(() => {
    const b = document.querySelector('button[type="submit"]');
    if (!b || b.disabled) return false;
    b.click();
    return true;
  })()`)
  if (!submitted) throw new Error('botão de submit do login não encontrado/habilitado')
  await waitFor(page, `!location.pathname.endsWith('/entrar') && !location.pathname.endsWith('/login')`, 'sair do login', 90000)
  // Confirma a identidade pela sessão persistida (sem imprimir o token).
  const sub = await ev(page, `(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.endsWith('-auth-token')) {
        try {
          const s = JSON.parse(localStorage.getItem(k));
          const uid = s?.currentSession?.user?.id ?? s?.user?.id;
          if (uid) return uid;
        } catch { /* próximo */ }
      }
    }
    return null;
  })()`)
  if (!sub || !String(sub).startsWith(expectSubPrefix)) {
    throw new Error(`sub inesperado após login: ${String(sub).slice(0, 8)}`)
  }
  console.log('login OK; sub prefixo confere:', String(sub).slice(0, 8))
  return sub
}

async function openDiagnostics(page) {
  await page.send('Page.navigate', { url: PAGE })
  await waitFor(page, `document.body.innerText.includes('Diagnóstico DEV — uploader')`, 'seção DEV', 90000)
  await waitFor(page, `!document.body.innerText.includes('Banco local ainda não disponível')`, 'banco disponível', 90000)
  await waitFor(
    page,
    `[...document.querySelectorAll('#dev-card-space option')].some((o) => o.value === '${CRUD}')`,
    'espaço CRUD nas opções (sync inicial)',
    180000,
  )
  const state = await scrapeParsed(page)
  console.log('diag inicial:', JSON.stringify({ queue: state.queue, problems: state.problems, url: state.url }))
  return state
}

async function waitQueue(page, predicate, label, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs
  let state
  while (Date.now() < deadline) {
    try { await clickButton(page, 'Atualizar estado') } catch { /* botão ocupado */ }
    await sleep(600)
    state = await scrapeParsed(page)
    const q = state.queue === null ? null : Number.parseInt(state.queue, 10)
    if (predicate(q)) return state
    await sleep(1000)
  }
  throw new Error(`timeout fila: ${label}; último estado: ${JSON.stringify(state).slice(0, 400)}`)
}

async function setOffline(page, offline) {
  await page.send('Network.emulateNetworkConditions', offline
    ? { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }
    : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
}

function cardIdFromLog(state) {
  const joined = (state.logTail ?? []).join('\n')
  const match = joined.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)
  return match ? match[0] : null
}

async function main() {
  if (phase === 'e01') {
    rmSync(path.join(homedir(), 'Downloads', 'chrome710-A-profile'), { recursive: true, force: true })
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page = await newPage(handle.browser, handle.port)
      await login(page, cred.TEST_USER_A_EMAIL, cred.TEST_USER_A_PASSWORD, '46622739')
      await openDiagnostics(page)
      await selectSpace(page, CRUD)
      await fill(page, 'dev-card-title', 'E01 cartão')
      await fill(page, 'dev-card-body', 'fixture E01')
      await clickButton(page, 'Criar cartão de teste')
      await sleep(2000)
      let state = await scrapeParsed(page)
      console.log('apos criar:', JSON.stringify({ queue: state.queue, log: state.logTail?.[0] }))
      state = await waitQueue(page, (q) => q === 0, 'drenar E01', 120000)
      console.log('E01 drenada:', JSON.stringify({ queue: state.queue, problems: state.problems, log0: state.logTail?.[0] }))
      console.log('E01_CARD_ID:', cardIdFromLog(state))
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e01verify') {
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page = await newPage(handle.browser, handle.port)
      await openDiagnostics(page)
      await clickButton(page, 'Atualizar estado')
      await sleep(1200)
      const state = await scrapeParsed(page)
      console.log('E01VERIFY:', JSON.stringify({
        queue: state.queue,
        problems: state.problems,
        snippetHasE01: (state.snippet ?? '').includes('T7.10 DEV E01 cartão'),
      }))
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e02') {
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page = await newPage(handle.browser, handle.port)
      await openDiagnostics(page)
      await waitFor(page, `[...document.querySelectorAll('#dev-edit-select option')].some((o) => o.textContent.includes('E01 cartão'))`, 'card E01 na lista de edição', 120000)
      const cardId = await ev(page, `(() => {
        const sel = document.getElementById('dev-edit-select');
        const opt = [...sel.options].find((o) => o.textContent.includes('E01 cartão'));
        return opt ? opt.value : null;
      })()`)
      if (!cardId) {
        const opts = await ev(page, `[...document.querySelectorAll('#dev-edit-select option')].map((o) => o.textContent + '=' + o.value).join(' | ')`)
        const body = await ev(page, `document.body.innerText.slice(0, 2500)`)
        console.log('E02 opcoes:', opts)
        console.log('E02 body:', body.replace(/\n{2,}/g, '\n').slice(0, 2000))
        throw new Error('card E01 não encontrado na lista de edição')
      }
      console.log('E02_CARD_ID:', cardId)
      await setSelect(page, 'dev-edit-select', cardId)
      await fill(page, 'dev-edit-title', 'E01 cartão editado')
      await clickButton(page, 'Salvar edição')
      const state = await waitQueue(page, (q) => q === 0, 'drenar E02', 120000)
      console.log('E02 drenada:', JSON.stringify({ queue: state.queue, problems: state.problems, log0: state.logTail?.[0] }))
      console.log('E02_CARD_ID:', cardId)
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e03') {
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page = await newPage(handle.browser, handle.port)
      await openDiagnostics(page)
      await setOffline(page, true)
      console.log('offline aplicado via CDP')
      await sleep(1500)
      await selectSpace(page, CRUD)
      await fill(page, 'dev-card-title', 'E03 offline')
      await fill(page, 'dev-card-body', 'criado offline')
      await clickButton(page, 'Criar cartão de teste')
      let state = await waitQueue(page, (q) => q !== null && q > 0, 'fila pendente offline (criação)', 60000)
      const cardId = cardIdFromLog(state)
      console.log('E03 offline apos criar:', JSON.stringify({ queue: state.queue, cardId, log0: state.logTail?.[0] }))
      if (!cardId) throw new Error('card E03 não identificado no log')
      await setSelect(page, 'dev-edit-select', cardId)
      await fill(page, 'dev-edit-title', 'E03 offline editado')
      await clickButton(page, 'Salvar edição')
      await sleep(3000)
      state = await scrapeParsed(page)
      console.log('E03 offline apos editar:', JSON.stringify({ queue: state.queue, problems: state.problems }))
      const pendingOffline = Number.parseInt(state.queue ?? '-1', 10)
      await setOffline(page, false)
      console.log('conectividade restaurada')
      state = await waitQueue(page, (q) => q === 0, 'drenar E03 pos-reconexao', 180000)
      console.log('E03 drenada:', JSON.stringify({ queue: state.queue, problems: state.problems, log0: state.logTail?.[0] }))
      console.log('E03_CARD_ID:', cardId)
      console.log('E03_PENDENTE_OFFLINE:', pendingOffline)
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e04a') {
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page = await newPage(handle.browser, handle.port)
      await openDiagnostics(page)
      await selectSpace(page, CRUD)
      await clickButton(page, 'Criar par multi-espaço')
      const state = await waitQueue(page, (q) => q === 0, 'drenar E04a (quarentena completa)', 120000)
      console.log('E04a estado:', JSON.stringify({ queue: state.queue, problems: state.problems, log0: state.logTail?.[0] }))
      await page.send('Page.navigate', { url: `${BASE}/ajustes` })
      await sleep(4000)
      const text = await ev(page, `document.body.innerText.slice(0, 3000)`)
      console.log('E04a ajustes contem multiple-spaces:', String(text).includes('multiple-spaces'))
      console.log('E04a ajustes contem Em quarentena:', String(text).includes('Em quarentena'))
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e04b-e05') {
    rmSync(path.join(homedir(), 'Downloads', 'chrome710-B-profile'), { recursive: true, force: true })
    const handle = await launch('chrome710-B-profile', 9227)
    try {
      const page = await newPage(handle.browser, handle.port)
      await login(page, cred.TEST_USER_B_EMAIL, cred.TEST_USER_B_PASSWORD, '4e24eff8')
      await openDiagnostics(page)
      // E05 primeiro: download do CRUD (cards de A) e ausencia do PRIVADO.
      const titles = await ev(page, `(() => {
        const optTexts = [...document.querySelectorAll('#dev-edit-select option')].map((o) => o.textContent);
        return JSON.stringify(optTexts);
      })()`)
      console.log('E05_B_cards_dev_visiveis:', titles)
      const spacesText = await ev(page, `document.body.innerText.includes('TESTE 7.9.9 — PRIVADO')`)
      console.log('E05_B_ve_PRIVADO_na_lista:', spacesText)
      // E04b: escrita em PRIVADO via UUID informado -> rejeicao permanente do servidor.
      await fill(page, 'dev-card-custom-space', PRIVADO)
      await fill(page, 'dev-card-title', 'E04 não membro')
      await fill(page, 'dev-card-body', 'fixture E04b')
      await clickButton(page, 'Criar cartão de teste')
      const state = await waitQueue(page, (q) => q === 0, 'drenar E04b (rejeicao registrada)', 120000)
      console.log('E04b estado:', JSON.stringify({ queue: state.queue, problems: state.problems, log0: state.logTail?.[0] }))
      await page.send('Page.navigate', { url: `${BASE}/ajustes` })
      await sleep(4000)
      const text = await ev(page, `document.body.innerText.slice(0, 3000)`)
      console.log('E04b ajustes contem Rejeitada pelo servidor:', String(text).includes('Rejeitada pelo servidor'))
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e05verify') {
    const handle = await launch('chrome710-B-profile', 9227)
    try {
      const page = await newPage(handle.browser, handle.port)
      await openDiagnostics(page)
      let foundE01 = false
      for (let attempt = 0; attempt < 90 && !foundE01; attempt += 1) {
        try { await clickButton(page, 'Atualizar estado') } catch { /* ocupado */ }
        await sleep(2000)
        foundE01 = await ev(page, `[...document.querySelectorAll('#dev-edit-select option')].some((o) => o.textContent.includes('T7.10 DEV E01'))`)
      }
      console.log('E05VERIFY_B_encontrou_E01:', foundE01)
      if (!foundE01) throw new Error('cards de A não baixados para B no prazo')
      await clickButton(page, 'Atualizar estado')
      await sleep(1200)
      const titles = await ev(page, `(() => {
        const optTexts = [...document.querySelectorAll('#dev-edit-select option')].map((o) => o.textContent);
        return JSON.stringify(optTexts);
      })()`)
      console.log('E05VERIFY_B_cards_dev_visiveis:', titles)
      const state = await scrapeParsed(page)
      console.log('E05VERIFY_B_estado:', JSON.stringify({ queue: state.queue, problems: state.problems }))
      const body = await ev(page, `document.body.innerText.slice(0, 2500)`)
      console.log('E05VERIFY_B_ve_PRIVADO:', String(body).includes('TESTE 7.9.9 — PRIVADO'))
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e06verify') {
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page1 = await newPage(handle.browser, handle.port)
      await openDiagnostics(page1)
      const { targetId } = await handle.browser.send('Target.createTarget', { url: PAGE })
      const list = await (await fetch(`http://127.0.0.1:${handle.port}/json/list`)).json()
      const target = list.find((t) => t.id === targetId)
      const page2 = await connect(target.webSocketDebuggerUrl)
      await page2.send('Page.enable'); await page2.send('Runtime.enable'); await page2.send('Network.enable')
      await waitFor(page2, `document.body.innerText.includes('Diagnóstico DEV — uploader')`, 'diag aba2 verify', 90000)
      let found = false
      for (let attempt = 0; attempt < 60 && !found; attempt += 1) {
        try { await clickButton(page2, 'Atualizar estado') } catch { /* ocupada */ }
        await sleep(1500)
        found = await ev(page2, `[...document.querySelectorAll('#dev-edit-select option')].some((o) => o.textContent.includes('E06 duas abas'))`)
      }
      const opts = await ev(page2, `[...document.querySelectorAll('#dev-edit-select option')].map((o) => o.textContent).join(' | ')`)
      const state2 = await scrapeParsed(page2)
      console.log('E06VERIFY aba2 encontrou E06:', found, '| opções:', opts, '| fila aba2:', state2.queue)
    } finally { await killBrowser(handle) }
    return
  }

  if (phase === 'e06') {
    const handle = await launch('chrome710-A-profile', 9226)
    try {
      const page1 = await newPage(handle.browser, handle.port)
      await openDiagnostics(page1)
      const { targetId } = await handle.browser.send('Target.createTarget', { url: PAGE })
      const list = await (await fetch(`http://127.0.0.1:${handle.port}/json/list`)).json()
      const target = list.find((t) => t.id === targetId)
      const page2 = await connect(target.webSocketDebuggerUrl)
      await page2.send('Page.enable'); await page2.send('Runtime.enable'); await page2.send('Network.enable')
      page2.on('Page.javascriptDialogOpening', async () => {
        await page2.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => undefined)
      })
      await waitFor(page2, `document.body.innerText.includes('Diagnóstico DEV — uploader')`, 'diag aba2', 90000)
      console.log('E06 aba2 aberta no mesmo perfil/contexto')
      await selectSpace(page1, CRUD)
      await fill(page1, 'dev-card-title', 'E06 duas abas')
      await fill(page1, 'dev-card-body', 'fixture E06')
      await clickButton(page1, 'Criar cartão de teste')
      const s1 = await waitQueue(page1, (q) => q === 0, 'drenar E06 aba1', 120000)
      const cardId = cardIdFromLog(s1)
      console.log('E06 aba1 drenada:', JSON.stringify({ queue: s1.queue, cardId }))
      await clickButton(page2, 'Atualizar estado')
      await sleep(1000)
      const s2 = await scrapeParsed(page2)
      console.log('E06 aba2 ve E06:', JSON.stringify(s2).includes('E06 duas abas'), 'fila aba2:', s2.queue)
      console.log('E06_CARD_ID:', cardId)
    } finally { await killBrowser(handle) }
    return
  }

  throw new Error(`fase desconhecida: ${phase}`)
}

main().catch((error) => {
  console.error('DRIVER ERROR:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
