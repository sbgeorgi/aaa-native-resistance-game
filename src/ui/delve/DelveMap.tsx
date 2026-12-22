import { useEffect, useRef } from 'react'
import { D, OX, OZ, PIT, SOLID, W } from '@/game/dungeon-plan'
import type { Simulation } from '@/game/simulation'
import './delve.css'

export const roman = (n: number) => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'][n - 1] ?? String(n)

const FLOORS = { seen: '#6b6249', live: '#a9702f', clear: '#2f6f66', unseen: '#4c4636' }
const MINI = 176, // canvas pixels
  REACH = 22 // metres from the hero to the mini map's edge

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
    // the whole seen floor, framed tight
    let a = W,
      b = D,
      c = 0,
      d = 0
    for (let n = 0; n < W * D; n++)
      if (plan.grid[n] !== SOLID && state(n)) {
        a = Math.min(a, n % W)
        c = Math.max(c, n % W)
        b = Math.min(b, (n / W) | 0)
        d = Math.max(d, (n / W) | 0)
      }
    if (c < a) return
    ;[x0, z0, x1, z1] = [a - 3, b - 3, c + 4, d + 4]
    s = 8
    ox = x0 + OX
    oz = z0 + OZ
    canvas.width = (x1 - x0) * s
    canvas.height = (z1 - z0) * s
  }
  g.clearRect(0, 0, canvas.width, canvas.height)
  const px = (x: number) => (x - ox) * s,
    pz = (z: number) => (z - oz) * s
  const solid = (i: number, k: number) => i < 0 || k < 0 || i >= W || k >= D || plan.grid[k * W + i] === SOLID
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
      g.fillStyle = plan.grid[n] === PIT ? '#14191a' : FLOORS[st]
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
  const diamond = (x: number, z: number, color: string, r = big ? 11 : 7) => {
    // a mark beyond the mini map's rim sits on the rim, pointing the way
    let dx = px(x) - canvas.width / 2,
      dy = pz(z) - canvas.height / 2
    const far = Math.hypot(dx, dy) / (MINI / 2 - 14)
    if (!big && far > 1) (dx /= far), (dy /= far)
    const cx = canvas.width / 2 + dx,
      cy = canvas.height / 2 + dy
    g.beginPath()
    g.moveTo(cx, cy - r)
    g.lineTo(cx + r, cy)
    g.lineTo(cx, cy + r)
    g.lineTo(cx - r, cy)
    g.closePath()
    g.fillStyle = color
    g.fill()
    g.lineWidth = 2
    g.strokeStyle = '#100c08'
    g.stroke()
  }
  if (known(plan.riteRoom.id) && dv.rite && !dv.rite.solved) diamond(plan.riteRoom.x, plan.riteRoom.z, '#86e1d4')
  if (known(plan.wardenRoom.id) && dv.warden?.alive !== false && dv.run) diamond(plan.wardenRoom.x, plan.wardenRoom.z, '#ff6a55')
  if (big) diamond(plan.exit.x, plan.exit.z, '#f7efda', 8)
  if (dv.objective.at) diamond(dv.objective.at.x, dv.objective.at.z, '#ffd27a')
  if (big) {
    g.save()
    g.translate(px(j.x), pz(j.z))
    g.rotate(j.yaw) // north-up, as the surface map's needle
    g.beginPath()
    g.moveTo(0, -14)
    g.lineTo(9, 10)
    g.lineTo(0, 5)
    g.lineTo(-9, 10)
    g.closePath()
    g.fillStyle = '#fff6e2'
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
