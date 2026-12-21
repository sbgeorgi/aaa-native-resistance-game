#!/usr/bin/env node
'use strict'
// 8-slot simultaneous shared-world RTX 4060 swarm benchmark for Tideborn.
const fs = require('fs')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const { performance } = require('perf_hooks')

const ROOT = path.resolve(__dirname, '..', '..')
const TIDE_EXE = path.join(__dirname, 'tide.exe')
const SHOT_DIR = path.join(ROOT, '.scratch', 'tide', 'swarm-shots')

const args = process.argv.slice(2)
const flag = (name, dflt) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt
}
const SLOTS_N = Math.max(1, Math.min(16, Number(flag('--slots', '8'))))
const REPS = Math.max(1, Number(flag('--reps', '5')))
const OUT = flag('--out', path.join(ROOT, '.scratch', 'tide', 'bench-swarm.txt'))

const MODES = [
  { mode: 'duel', quality: 'Balanced', size: '1280x720' },
  { mode: 'sail', quality: 'Balanced', size: '1280x720' },
  { mode: 'wilds', quality: 'Balanced', size: '1280x720' },
  { mode: 'volcano', quality: 'Balanced', size: '1280x720' },
  { mode: 'falls', quality: 'Balanced', size: '960x540' },
  { mode: 'pack', quality: 'Balanced', size: '960x540' },
  { mode: 'muster', quality: 'Balanced', size: '960x540' },
  { mode: 'campaign', quality: 'Performance', size: '390x844' },
]

function runSync(argv) {
  const t0 = performance.now()
  const r = spawnSync(TIDE_EXE, argv, { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120000 })
  return { ms: performance.now() - t0, code: r.status ?? 1, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() }
}

function runAsync(argv) {
  return new Promise((resolve) => {
    const t0 = performance.now()
    const p = spawn(TIDE_EXE, argv, { cwd: ROOT, windowsHide: true })
    let stdout = '', stderr = ''
    p.stdout.on('data', (d) => { stdout += d })
    p.stderr.on('data', (d) => { stderr += d })
    p.on('close', (code) => resolve({ ms: performance.now() - t0, code: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() }))
    p.on('error', (e) => resolve({ ms: performance.now() - t0, code: 1, stdout: '', stderr: e.message }))
  })
}

function stats(vals) {
  if (!vals.length) return { min: 0, p50: 0, p95: 0, max: 0 }
  const s = [...vals].sort((a, b) => a - b)
  return {
    min: s[0],
    p50: s[Math.floor(s.length / 2)],
    p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))],
    max: s[s.length - 1],
  }
}

async function runWorker(slot) {
  const cfg = MODES[slot % MODES.length]
  const lat = { open: [], step: [], state: [], eval: [], jpg: [], png: [], dom: [] }
  let ops = 0, fails = 0
  const errors = []
  const jpgPath = path.join(SHOT_DIR, `slot-${slot}-${cfg.mode}.jpg`)
  const pngPath = path.join(SHOT_DIR, `slot-${slot}-${cfg.mode}.png`)
  const domPath = path.join(SHOT_DIR, `slot-${slot}-${cfg.mode}-dom.jpg`)

  const op = await runAsync(['--slot', String(slot), 'open', cfg.mode, '--quality', cfg.quality, '--viewport', cfg.size])
  ops++; lat.open.push(op.ms)
  if (op.code !== 0) { fails++; errors.push(`s${slot} open: ${op.stdout || op.stderr}`) }

  for (let r = 0; r < REPS; r++) {
    const stp = await runAsync(['--slot', String(slot), 'step', '6'])
    ops++; lat.step.push(stp.ms)
    if (stp.code !== 0) { fails++; errors.push(`s${slot} r${r} step: ${stp.stdout || stp.stderr}`) }

    const st = await runAsync(['--slot', String(slot), 'state'])
    ops++; lat.state.push(st.ms)
    if (st.code !== 0) { fails++; errors.push(`s${slot} r${r} state: ${st.stdout || st.stderr}`) }

    const ev = await runAsync(['--slot', String(slot), 'eval', `({slot:slot.slot,mode:slot.mode,seq:slot.frameSeq})`])
    ops++; lat.eval.push(ev.ms)
    if (ev.code !== 0 || !ev.stdout.includes(`"slot":${slot}`)) { fails++; errors.push(`s${slot} r${r} eval: ${ev.stdout || ev.stderr}`) }

    const j = await runAsync(['--slot', String(slot), 'shot', jpgPath, '--q', '85'])
    ops++; lat.jpg.push(j.ms)
    if (j.code !== 0 || !fs.existsSync(jpgPath) || fs.statSync(jpgPath).size < 1000) {
      fails++; errors.push(`s${slot} r${r} jpg: ${j.stdout || j.stderr}`)
    }

    if (r === 0 || r === REPS - 1) {
      const p = await runAsync(['--slot', String(slot), 'shot', pngPath])
      ops++; lat.png.push(p.ms)
      if (p.code !== 0 || !fs.existsSync(pngPath) || fs.statSync(pngPath).size < 2000) {
        fails++; errors.push(`s${slot} r${r} png: ${p.stdout || p.stderr}`)
      }
    }
    if (r === REPS - 1) {
      const d = await runAsync(['--slot', String(slot), 'shot', domPath, '--dom', '--q', '82'])
      ops++; lat.dom.push(d.ms)
      if (d.code !== 0 || !fs.existsSync(domPath) || fs.statSync(domPath).size < 2000) {
        fails++; errors.push(`s${slot} r${r} dom: ${d.stdout || d.stderr}`)
      }
    }
  }
  return { slot, cfg, ops, fails, errors, lat, jpgPath, pngPath, domPath }
}

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  const lines = []
  const log = (s) => { console.log(s); lines.push(s) }
  log(`=== TIDEBORN ${SLOTS_N}-SLOT RTX 4060 SWARM BENCH @ ${new Date().toISOString()} reps=${REPS} ===`)

  const st0 = runSync(['status'])
  log(`STATUS_BEFORE: ${st0.stdout}`)

  // Parallel swarm across all slots simultaneously
  const tWall = performance.now()
  const results = await Promise.all(Array.from({ length: SLOTS_N }, (_, i) => runWorker(i)))
  const wallMs = performance.now() - tWall
  const totalOps = results.reduce((a, r) => a + r.ops, 0)
  const totalFails = results.reduce((a, r) => a + r.fails, 0)

  log(`\nSWARM AGGREGATE: ops=${totalOps} fails=${totalFails} wall=${wallMs.toFixed(0)}ms throughput=${(totalOps * 1000 / Math.max(1, wallMs)).toFixed(1)} ops/sec`)
  for (const r of results) {
    const o = stats(r.lat.open).p50.toFixed(1)
    const st = stats(r.lat.step).p50.toFixed(1)
    const s = stats(r.lat.state).p50.toFixed(1)
    const e = stats(r.lat.eval).p50.toFixed(1)
    const j = stats(r.lat.jpg).p50.toFixed(1)
    const p = stats(r.lat.png).p50.toFixed(1)
    const d = stats(r.lat.dom).p50.toFixed(1)
    const jkb = fs.existsSync(r.jpgPath) ? (fs.statSync(r.jpgPath).size / 1024).toFixed(1) : '0'
    log(`  slot=${r.slot} ${r.cfg.mode.padEnd(8)} ${r.cfg.size.padEnd(9)} ops=${r.ops} fails=${r.fails} | open=${o}ms step=${st}ms state=${s}ms eval=${e}ms jpg=${j}ms(${jkb}KB) png=${p}ms dom=${d}ms`)
    for (const err of r.errors) log(`    ERR: ${err}`)
  }

  // GPU render throughput benchmarks (1 slot and all N slots round-robin)
  const b1 = runSync(['--slot', '0', 'bench', '--frames', '120', '--slots', '1'])
  log(`\nRTX_BENCH_1SLOT: ${b1.stdout}`)
  const bN = runSync(['--slot', '0', 'bench', '--frames', '120', '--slots', String(SLOTS_N)])
  log(`RTX_BENCH_${SLOTS_N}SLOT: ${bN.stdout}`)

  // Single-slot latency & batch benchmark
  const eval1 = []
  const shotCached = []
  const state1 = []
  for (let i = 0; i < 10; i++) {
    eval1.push(runSync(['--slot', '0', 'eval', '1+1']).ms)
    state1.push(runSync(['--slot', '0', 'state']).ms)
    shotCached.push(runSync(['--slot', '0', 'shot', path.join(SHOT_DIR, 'cached.jpg')]).ms)
  }
  const batchInput = Array.from({ length: 10 }, () => 'eval 1+1').join('\n') + '\n'
  const tb0 = performance.now()
  spawnSync(TIDE_EXE, ['--slot', '0', '--batch'], { cwd: ROOT, input: batchInput, encoding: 'utf8', windowsHide: true })
  const batchMs = performance.now() - tb0
  log(`\nSINGLE_SLOT_LAT: state_p50=${stats(state1).p50.toFixed(1)}ms eval_p50=${stats(eval1).p50.toFixed(1)}ms shot_cached_p50=${stats(shotCached).p50.toFixed(1)}ms batch_10x_eval=${batchMs.toFixed(1)}ms(${(batchMs / 10).toFixed(2)}ms/op)`)

  const st1 = runSync(['status'])
  log(`STATUS_AFTER: ${st1.stdout}`)

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, lines.join('\n') + '\n', 'utf8')
  if (totalFails > 0) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
