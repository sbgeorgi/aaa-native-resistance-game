'use strict'
const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')

const REPO = path.resolve(__dirname, '..', '..')
const TIDE = path.join(__dirname, 'tide.exe')
const OUT = path.join(REPO, '.scratch', 'tide', 'resp-shots')

function tide(args, slot) {
  const full = slot !== undefined ? ['--slot', String(slot), ...args] : args
  return new Promise((resolve, reject) => {
    execFile(TIDE, full, { cwd: REPO, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`tide ${full.join(' ')} failed: ${stderr || err.message}`))
      const txt = stdout.trim()
      try {
        resolve(txt ? JSON.parse(txt) : null)
      } catch {
        resolve(txt)
      }
    })
  })
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const t0 = Date.now()
  const specs = [
    { slot: 0, mode: 'landing', vp: '1280x720', shot: 'resp-slot-0-landing-1280x720.jpg' },
    { slot: 1, mode: 'landing', vp: '390x844', shot: 'resp-slot-1-landing-390x844.jpg' },
    { slot: 2, mode: 'title', vp: '1280x720', shot: 'resp-slot-2-title-1280x720.jpg' },
    { slot: 3, mode: 'title', vp: '390x844', shot: 'resp-slot-3-title-390x844.jpg' },
    { slot: 4, mode: 'campaign', vp: '844x390', shot: 'resp-slot-4-hud-844x390.jpg' },
    { slot: 5, mode: 'duel', vp: '1280x720', seed: true, panel: 'inventory', shot: 'resp-slot-5-inv-1280x720.jpg' },
    { slot: 6, mode: 'duel', vp: '390x844', seed: true, panel: 'inventory', shot: 'resp-slot-6-inv-390x844.jpg' },
    { slot: 7, mode: 'campaign', vp: '768x1024', panel: 'atlas', shot: 'resp-slot-7-atlas-768x1024.jpg' },
  ]

  // Open all 8 slots in parallel
  const openT0 = Date.now()
  const opened = await Promise.all(
    specs.map((s) => {
      const args = ['open', s.mode, '--viewport', s.vp]
      if (s.seed) args.push('--seed-armory')
      if (s.panel) args.push('--panel', s.panel)
      return tide(args, s.slot)
    }),
  )
  const openMs = Date.now() - openT0

  // Give HeroDoll / fonts / images a brief settle window for 3D UI previews
  await new Promise((r) => setTimeout(r, 1200))

  // Audit all slots cleanly first (default fine pointer), then verify CDP touch/coarse emulation + reset on slot 4
  const audits = await Promise.all(specs.map((s) => tide(['audit'], s.slot)))
  await tide(['emulate', '--touch', '--pointer', 'coarse'], 4)
  const audit4Touch = await tide(['audit'], 4)
  await tide(['emulate', '--reset'], 4)
  const audit4Reset = await tide(['audit'], 4)

  // Verify DOM summary, scroll, hover/click, and live viewport resize
  const [dom0, dom1, dom3, dom6] = await Promise.all([
    tide(['dom'], 0),
    tide(['dom'], 1),
    tide(['dom'], 3),
    tide(['dom'], 6),
  ])

  const scDown = await tide(['scroll', '--by', '400'], 1)
  const scTop = await tide(['scroll', 'top'], 1)

  const hoverRes = await tide(['hover', 'text=New Journey'], 3)
  const clickOpen = await tide(['click', 'text=Settings'], 3)
  const clickState = await tide(['state'], 3)
  await tide(['panel', 'close'], 3)

  const vpResized = await tide(['viewport', '430x932'], 6)
  const vpBack = await tide(['viewport', '390x844'], 6)

  // Capture DOM shots for all 8 slots (serialized inside bridge dom_shot_lock)
  const shotT0 = Date.now()
  const shots = await Promise.all(
    specs.map((s) => tide(['shot', path.join(OUT, s.shot), '--dom', '--q', '85'], s.slot)),
  )
  const fullShot = await tide(
    ['shot', path.join(OUT, 'resp-slot-1-landing-390x844-full.jpg'), '--full-page', '--q', '80'],
    1,
  )
  const shotMs = Date.now() - shotT0

  // Inspect WebGL2 contexts + HeroDoll width on slot 6
  const state6 = await tide(['state'], 6)
  const dollMetrics = await tide(
    ['eval', `(() => { const d = doc.querySelector('.av-doll'); const c = doc.querySelector('.av-doll-canvas'); const dr = d?.getBoundingClientRect(); const cr = c?.getBoundingClientRect(); return { doll: dr ? [Math.round(dr.width), Math.round(dr.height)] : null, canvas: cr ? [Math.round(cr.width), Math.round(cr.height)] : null, mw899: win.matchMedia('(max-width: 899px)').matches, mw560: win.matchMedia('(max-width: 560px)').matches } })()`],
    6,
  )

  const status = await tide(['status'])
  const logs = await tide(['logs', '50'])

  const summary = {
    openMs,
    shotMs,
    totalMs: Date.now() - t0,
    browserWsMB: status.browserWsMB,
    browserProcs: status.browserProcs,
    bridgeRssMB: status.bridgeRssMB,
    glContexts: state6?.gl?.contexts ?? null,
    uiStats: state6?.ui ?? null,
    emulateCheck: {
      touchCoarse: audit4Touch.media['(pointer: coarse)'],
      afterResetCoarse: audit4Reset.media['(pointer: coarse)'],
    },
    dollMetrics6: dollMetrics,
    domCounts: { s0: dom0.count, s1: dom1.count, s3: dom3.count, s6: dom6.count },
    scrollSlot1: { down: scDown.scrollY, top: scTop.scrollY, scrollH: scDown.scrollHeight },
    interactSlot3: { hover: hoverRes.tag, clicked: clickOpen.text, panelAfterClick: clickState.panel },
    viewportSlot6: { resized: `${vpResized.innerWidth}x${vpResized.innerHeight}`, back: `${vpBack.innerWidth}x${vpBack.innerHeight}` },
    fullPageShot: { width: fullShot.width, height: fullShot.height, bytes: fullShot.bytes },
    audits: audits.map((a, i) => ({
      slot: i,
      mode: specs[i].mode,
      vp: `${a.viewport.innerWidth}x${a.viewport.innerHeight}`,
      overflowX: a.scroll.overflowX,
      counts: a.counts,
      media: {
        mw899: a.media['(max-width: 899px)'],
        mw560: a.media['(max-width: 560px)'],
        landscape: a.media['(orientation: landscape)'],
        coarse: a.media['(pointer: coarse)'],
      },
      sampleOverflow: a.overflowElements.slice(0, 3),
      sampleCollisions: a.collisions.slice(0, 3),
      sampleCollapsed: a.collapsedWidgets.slice(0, 3),
    })),
    shots: shots.map((sh) => ({ path: path.basename(sh.path), w: sh.width, h: sh.height, bytes: sh.bytes })),
    consoleLogs: logs.logs,
  }
  console.log(JSON.stringify(summary, null, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
