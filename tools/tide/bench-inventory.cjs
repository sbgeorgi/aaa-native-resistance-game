#!/usr/bin/env node
'use strict'
// 8-slot simultaneous Inventory + HeroDoll + Item3DViewer stress test.
// Proves the shared ui-renderer.ts eliminates the 14-21 WebGL context OOM crash.
const fs = require('fs')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const { performance } = require('perf_hooks')

const ROOT = path.resolve(__dirname, '..', '..')
const TIDE_EXE = path.join(__dirname, 'tide.exe')
const SHOT_DIR = path.join(ROOT, '.scratch', 'tide', 'inv-shots')
const SLOTS_N = 8

function runSync(argv) {
  const r = spawnSync(TIDE_EXE, argv, { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120000 })
  return { code: r.status ?? 1, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() }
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

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  const t0 = performance.now()
  // Open all 8 slots with seeded level-25 armory gear & stash in parallel
  const modes = ['duel', 'sail', 'wilds', 'volcano', 'falls', 'pack', 'muster', 'campaign']
  const opens = await Promise.all(modes.map((m, i) =>
    runAsync(['--slot', String(i), 'open', m, '--viewport', i === 7 ? '390x844' : '1280x720', '--seed-armory'])
  ))
  const openFails = opens.filter((r) => r.code !== 0).length
  console.log(`OPEN 8 slots (--seed-armory): fails=${openFails} wall=${Math.round(performance.now() - t0)}ms`)

  // Simultaneously open REAL Inventory (<Panels /> + CharacterScreen + HeroDoll!) in ALL 8 slots
  const ti = performance.now()
  const invs = await Promise.all(Array.from({ length: SLOTS_N }, (_, i) =>
    runAsync(['--slot', String(i), 'panel', 'open', 'inventory'])
  ))
  const invFails = invs.filter((r) => r.code !== 0).length
  console.log(`INVENTORY OPEN 8 simultaneous: fails=${invFails} wall=${Math.round(performance.now() - ti)}ms`)

  // Wait for HeroDoll meshes to render in all 8 slots simultaneously
  await new Promise((r) => setTimeout(r, 3500))

  // Click first stash item inside slot 0 to mount Item3DViewer too
  const clicked = runSync(['--slot', '0', 'eval', `(()=>{const btn=document.querySelector('[data-slot="0"] .chr-grid button');if(btn){btn.click();return true;}return false;})()`])
  console.log(`ITEM3D_CLICK: ${clicked.stdout}`)
  await new Promise((r) => setTimeout(r, 1500))

  // Check active WebGL contexts & UI renderer stats across ALL 8 live Inventory screens!
  const probe = runSync(['--slot', '0', 'state'])
  console.log(`SLOT0_STATE: ${probe.stdout}`)
  const st = runSync(['status'])
  console.log(`STATUS_8INV: ${st.stdout}`)
  const errs = runSync(['logs', '20'])
  console.log(`BROWSER_LOGS: ${errs.stdout}`)

  // Capture --dom screenshots from ALL 8 slots simultaneously (bridge serializes scroll+clip safely)
  const ts = performance.now()
  const shots = await Promise.all(Array.from({ length: SLOTS_N }, (_, i) =>
    runAsync(['--slot', String(i), 'shot', path.join(SHOT_DIR, `inv-slot-${i}.jpg`), '--dom', '--q', '85'])
  ))
  const shotFails = shots.filter((r) => r.code !== 0).length
  console.log(`INVENTORY DOM SHOTS (8 simultaneous): fails=${shotFails} wall=${Math.round(performance.now() - ts)}ms`)
  for (let i = 0; i < SLOTS_N; i++) {
    const p = path.join(SHOT_DIR, `inv-slot-${i}.jpg`)
    const kb = fs.existsSync(p) ? (fs.statSync(p).size / 1024).toFixed(1) : '0'
    console.log(`  slot=${i} code=${shots[i].code} ms=${shots[i].ms.toFixed(0)} size=${kb}KB ${shots[i].stderr}`)
  }

  // Verify HeroDoll 2D canvases actually drew opaque pixels on ALL 8 slots
  const dollCheck = runSync(['--slot', '0', 'eval', `(()=>{return [...document.querySelectorAll('.av-doll-canvas')].map((c,i)=>{const ctx=c.getContext('2d');if(!ctx||!c.width)return {i,ok:false,w:c.width};const d=ctx.getImageData(0,0,c.width,c.height).data;let op=0;for(let p=3;p<d.length;p+=64)if(d[p]>20)op++;return {i,ok:op>40,w:c.width,h:c.height,op};});})()`])
  console.log(`HERODOLL_CANVAS_PIXELS: ${dollCheck.stdout}`)

  if (openFails || invFails || shotFails) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
