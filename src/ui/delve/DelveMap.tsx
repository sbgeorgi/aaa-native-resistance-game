import { useEffect, useRef } from 'react'
import { D, OX, OZ, PIT, SOLID, W } from '@/game/dungeon-plan'
import type { Simulation } from '@/game/simulation'
import './delve.css'

export const roman = (n: number) => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'][n - 1] ?? String(n)

const FLOORS = { seen: '#6b6249', live: '#a9702f', clear: '#2f6f66', unseen: '#4c4636' }
const MINI = 176, // canvas pixels
  REACH = 22, // metres from the hero to the mini map's edge
  MIN_W = 36, // the big chart's tightest frame, in metres
  MIN_H = 28,
  // the big chart is drawn on dark parchment, so its floors read lighter than the mini map's
  PARCHMENT = { seen: '#b29c6c', live: '#cf8c3a', clear: '#4a9484', unseen: '#8c7750' }

function draw(canvas: HTMLCanvasElement, sim: Simulation, big: boolean) {
  const g = canvas.getContext('2d'),
    dv = sim.delve,
    j = sim.j
  if (!g || !dv) return
  const plan = dv.dungeon.plan
  // the way into an unbroken secret stays off the chart
  const hidden = new Set(plan.gates.filter((x) => x.kind === 'cracked' && (dv.gates[x.id] ?? 0) < 0.5).map((x) => x.room))
  const known = (room: number) => dv.rooms[room] !== undefined && dv.rooms[room] !== 'unseen'
  const state = (n: number) => {
    const o = plan.owner[n]
    if (o >= 1000) {
      const l = plan.links[o - 1000]
      return !hidden.has(l.a) && !hidden.has(l.b) && (known(l.a) || known(l.b)) ? 'unseen' : null
    }
    return o >= 0 && known(o) ? dv.rooms[o] : null
  }
  let x0 = Math.floor(j.x - OX - REACH),
    z0 = Math.floor(j.z - OZ - REACH),
    x1 = x0 + 2 * REACH + 2,
    z1 = z0 + 2 * REACH + 2,
    s = MINI / (2 * REACH),
    ox = j.x - REACH, // world position of the canvas's top left corner
    oz = j.z - REACH
  if (big) {
    // framed on the rooms seen and the hero (a far objective waits on the rim), in the page's own shape
    let a = Math.floor(j.x - OX),
      b = Math.floor(j.z - OZ),
      c = a,
      d = b
    const take = (i: number, k: number) => {
      a = Math.min(a, i)
      c = Math.max(c, i)
      b = Math.min(b, k)
      d = Math.max(d, k)
    }
    for (let n = 0; n < W * D; n++) if (plan.grid[n] !== SOLID && state(n)) take(n % W, (n / W) | 0)
    const shape = canvas.clientWidth && canvas.clientHeight ? canvas.clientWidth / canvas.clientHeight : MIN_W / MIN_H
    let w = Math.max(MIN_W, c - a + 8),
      h = Math.max(MIN_H, d - b + 8)
    w = Math.round(Math.max(w, h * shape))
    h = Math.round(Math.max(h, w / shape))
    x0 = Math.floor((a + c - w) / 2)
    z0 = Math.floor((b + d - h) / 2)
    x1 = x0 + w
    z1 = z0 + h
    s = Math.max(4, Math.round(900 / w))
    ox = x0 + OX
    oz = z0 + OZ
    canvas.width = w * s
    canvas.height = h * s
  }
  g.clearRect(0, 0, canvas.width, canvas.height)
  const px = (x: number) => (x - ox) * s,
    pz = (z: number) => (z - oz) * s
  const solid = (i: number, k: number) => i < 0 || k < 0 || i >= W || k >= D || plan.grid[k * W + i] === SOLID
  if (big) {
    const { width: cw, height: ch } = canvas,
      paper = g.createRadialGradient(cw / 2, ch / 2, 0, cw / 2, ch / 2, Math.hypot(cw, ch) / 2)
    paper.addColorStop(0, '#5c4a2d')
    paper.addColorStop(1, '#2b2114')
    g.fillStyle = paper
    g.fillRect(0, 0, cw, ch)
    // rooms not yet seen, inked faintly: the outline only, and never a secret one
    g.lineWidth = Math.max(1, s / 8)
    g.strokeStyle = 'rgba(240, 218, 165, 0.3)'
    g.beginPath()
    for (let n = 0; n < W * D; n++) {
      const o = plan.owner[n]
      if (plan.grid[n] === SOLID || o < 0 || o >= 1000 || known(o) || hidden.has(o)) continue
      const i = n % W,
        k = (n / W) | 0,
        x = px(i + OX),
        y = pz(k + OZ),
        edge = (di: number, dk: number) => solid(i + di, k + dk) || plan.owner[n + dk * W + di] !== o
      if (edge(-1, 0)) g.moveTo(x, y), g.lineTo(x, y + s)
      if (edge(1, 0)) g.moveTo(x + s, y), g.lineTo(x + s, y + s)
      if (edge(0, -1)) g.moveTo(x, y), g.lineTo(x + s, y)
      if (edge(0, 1)) g.moveTo(x, y + s), g.lineTo(x + s, y + s)
    }
    g.stroke()
  }
  g.lineWidth = Math.max(1.5, s / 4)
  g.strokeStyle = '#e7cf9a'
  g.beginPath()
  for (let k = Math.max(0, z0); k < Math.min(D, z1); k++)
    for (let i = Math.max(0, x0); i < Math.min(W, x1); i++) {
      const n = k * W + i
      if (plan.grid[n] === SOLID) continue
      const st = state(n)
      if (!st) continue
      const x = px(i + OX),
        y = pz(k + OZ)
      g.fillStyle = plan.grid[n] === PIT ? '#14191a' : (big ? PARCHMENT : FLOORS)[st]
      g.fillRect(x, y, s + 0.6, s + 0.6)
      if (solid(i - 1, k)) g.moveTo(x, y), g.lineTo(x, y + s)
      if (solid(i + 1, k)) g.moveTo(x + s, y), g.lineTo(x + s, y + s)
      if (solid(i, k - 1)) g.moveTo(x, y), g.lineTo(x + s, y)
      if (solid(i, k + 1)) g.moveTo(x, y + s), g.lineTo(x + s, y + s)
    }
  g.stroke()
  g.strokeStyle = '#ff6a55'
  g.lineWidth = Math.max(3, s * 0.7)
  for (const gate of plan.gates) {
    if ((dv.gates[gate.id] ?? 0) >= 0.5 || gate.kind === 'cracked' || !gate.cells.some((n) => state(n))) continue
    const half = gate.width / 2,
      ax = gate.across ? half : 0,
      az = gate.across ? 0 : half
    g.beginPath()
    g.moveTo(px(gate.x - ax), pz(gate.z - az))
    g.lineTo(px(gate.x + ax), pz(gate.z + az))
    g.stroke()
  }
  // canvas pixels per screen pixel: the big chart's marks keep their size whatever it is fitted into
  const k = big ? Math.max(1, canvas.width / (canvas.clientWidth || canvas.width), canvas.height / (canvas.clientHeight || canvas.height)) : 1
  const diamond = (x: number, z: number, color: string, size = big ? 8 : 7) => {
    const r = size * k
    // a mark beyond the rim sits on it: on the round mini map as it is, on the chart as an arrow (below the atlas button)
    let dx = px(x) - canvas.width / 2,
      dy = pz(z) - canvas.height / 2
    const far = big
      ? Math.max(Math.abs(dx) / (canvas.width / 2 - 2 * r), Math.abs(dy) / (canvas.height / 2 - 2 * r - (dy < 0 ? 40 * k : 0)))
      : Math.hypot(dx, dy) / (MINI / 2 - 14)
    if (far > 1) (dx /= far), (dy /= far)
    const cx = canvas.width / 2 + dx,
      cy = canvas.height / 2 + dy
    g.save()
    g.translate(cx, cy)
    g.beginPath()
    if (big && far > 1) {
      g.rotate(Math.atan2(dy, dx))
      g.moveTo(1.6 * r, 0)
      g.lineTo(-r, -1.2 * r)
      g.lineTo(-r / 3, 0)
      g.lineTo(-r, 1.2 * r)
    } else {
      g.moveTo(0, -r)
      g.lineTo(r, 0)
      g.lineTo(0, r)
      g.lineTo(-r, 0)
    }
    g.closePath()
    g.fillStyle = color
    g.fill()
    g.lineWidth = 2
    g.strokeStyle = '#100c08'
    g.stroke()
    g.restore()
  }
  if (known(plan.riteRoom.id) && dv.rite && !dv.rite.solved) diamond(plan.riteRoom.x, plan.riteRoom.z, '#86e1d4')
  if (known(plan.wardenRoom.id) && dv.warden?.alive !== false && dv.run) diamond(plan.wardenRoom.x, plan.wardenRoom.z, '#ff6a55')
  if (big) diamond(plan.exit.x, plan.exit.z, '#f7efda', 6)
  if (dv.objective.at) diamond(dv.objective.at.x, dv.objective.at.z, '#ffd27a')
  if (big) {
    g.save()
    g.translate(px(j.x), pz(j.z))
    g.rotate(j.yaw) // north-up, as the surface map's needle
    g.scale(k, k)
    g.beginPath()
    g.moveTo(0, -14)
    g.lineTo(9, 10)
    g.lineTo(0, 5)
    g.lineTo(-9, 10)
    g.closePath()
    g.fillStyle = '#fff6e2'
    g.lineWidth = 2
    g.strokeStyle = '#100c08'
    g.fill()
    g.stroke()
    g.restore()
  }
}

/** North-up floor map with fog of war: a corner dial, or (big) every room seen so far */
export function DelveMap({ sim, big = false }: { sim: Simulation; big?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (canvas.current) draw(canvas.current, sim, big)
  })
  return <canvas ref={canvas} className={big ? 'delve-chart' : 'delve-map'} width={MINI} height={MINI} role="img" aria-label="Map of the floor you have seen" />
}
