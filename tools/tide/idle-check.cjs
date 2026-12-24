// Self-check: tidebridge.exe stops by itself when nobody uses it, and only then.
// Run: node tools/tide/idle-check.cjs (under a minute). It starts five small runners side by side, one per case, each with its own pipe, ports
// and browser, so a runner in use is not touched, and a stand-in for the game server, so it needs no build and little memory.
const { spawn, execFileSync } = require('node:child_process')
const assert = require('node:assert')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const IDLE = 10
const HOLD = 25 // seconds each kind of use must keep it up: over twice IDLE
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000))
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const get = (port) => fetch(`http://127.0.0.1:${port}/`, { headers: { connection: 'close' } }).then((r) => r.text())

function pipe(name, cmd, args = {}) {
  return new Promise((resolve, reject) => {
    let text = ''
    const s = net.connect(`\\\\.\\pipe\\${name}`, () => s.write(JSON.stringify({ cmd, args }) + '\n'))
    s.on('data', (d) => { text += d; if (text.includes('\n')) { s.destroy(); resolve(JSON.parse(text)) } })
    s.on('error', reject).on('close', () => reject(new Error('pipe closed')))
  })
}

/** One client that says nothing. Its address comes from the browser's own file: asking the port for it would count as use for a while. */
async function cdpClient({ repo }) {
  const [port, where] = fs.readFileSync(path.join(repo, '.scratch/tide/chrome-profile/DevToolsActivePort'), 'utf8').trim().split(/\r?\n/)
  const ws = new WebSocket(`ws://127.0.0.1:${port}${where}`)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no CDP connection')) })
}

/** What someone does every 3 s (`use`), or once (`start`). Without either, it must stop. */
const CASES = [
  { what: 'only watched' },
  { what: 'an open, silent CDP client', start: cdpClient },
  { what: 'commands', use: (r) => pipe(r.pipe, 'slot_list') },
  { what: 'proxy requests', use: (r) => get(r.port + 1) },
  { what: 'requests to the game server', use: (r) => get(r.port) },
]

async function check({ what, start, use }, k) {
  const r = { pipe: `tide-idle-check-${process.pid}-${k}`, port: 3744 + 10 * k, repo: fs.mkdtempSync(path.join(os.tmpdir(), 'tide-idle-')) }
  fs.writeFileSync(path.join(r.repo, 'npx.cmd'), '@node "%~dp0server.cjs" %*\r\n')
  fs.writeFileSync(path.join(r.repo, 'server.cjs'), `require('node:fs').writeFileSync(__dirname + '/server.pid', String(process.pid))
require('node:http').createServer((q, r) => {
  if (q.url === '/hold') r.writeHead(200, { 'content-type': 'text/event-stream' }).write(':\\n\\n')
  else r.setHeader('content-type', 'text/html').end('<script>new EventSource("/hold")</script>')
}).listen(+process.argv.at(-1))`) // the page keeps a connection open, as the game does with `up --dev`: the runner's own browser is no user
  const env = { ...process.env, TIDE_PIPE: r.pipe }
  delete env.NoDefaultCurrentDirectoryInExePath // or cmd would not find the stand-in npx
  const args = ['--repo', r.repo, '--port', r.port, '--proxy-port', r.port + 1, '--ws-port', r.port + 2, '--cdp-port', 9744 + 10 * k]
  const bridge = spawn(path.join(__dirname, 'tidebridge.exe'), [...args, '--idle-secs', IDLE, '--software'].map(String), { env, stdio: 'ignore' })
  let ended = 0
  bridge.on('exit', () => { ended = Date.now() })
  try {
    let status
    for (let i = 0; i < 60 && !status; i++) {
      await sleep(0.5)
      status = await pipe(r.pipe, 'status').then((x) => x.data, () => null)
    }
    assert(status?.browserPid, 'did not start with a browser')
    const all = { bridge: bridge.pid, browser: status.browserPid, server: +fs.readFileSync(path.join(r.repo, 'server.pid'), 'utf8') }
    const up = () => !ended && Object.values(all).every(alive)
    assert(up(), 'not everything runs')
    const t0 = Date.now()
    if (start || use) {
      await start?.(r)
      for (; Date.now() - t0 < HOLD * 1000; await sleep(3)) {
        await use?.(r)
        assert(up(), 'stopped while in use')
      }
      await pipe(r.pipe, 'down')
    } else {
      while (!ended && Date.now() - t0 < 60_000) { // status must not keep it up
        await pipe(r.pipe, 'status').catch(() => {})
        await sleep(1)
      }
      assert(ended, 'still up without use')
      assert.match(fs.readFileSync(path.join(r.repo, '.scratch/tide/bridge.log'), 'utf8'), /stopped by itself/)
    }
    await sleep(1)
    for (const [name, pid] of Object.entries(all)) assert(!alive(pid), `${name} left running`)
    console.log(`ok    ${what}: ${start || use ? `stayed up ${HOLD} s, then ended by "down"` : `stopped by itself after ${Math.round((ended - t0) / 1000)} s`}, browser and server too`)
  } catch (e) {
    console.error(`FAIL  ${what}: ${e.message}`)
    process.exitCode = 1
  } finally {
    if (!ended) try { execFileSync('taskkill', ['/T', '/F', '/PID', String(bridge.pid)], { stdio: 'ignore' }) } catch {}
    await sleep(1)
    try { fs.rmSync(r.repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }) } catch {}
  }
}

Promise.all(CASES.map(check)).then(() => process.exit())
