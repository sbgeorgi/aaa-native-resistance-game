// 0.26 Reef fish round the diver: five kinds in their own schools, circling a reef and scattering from the hero
import * as T from 'three'
import type { Simulation } from './simulation'
import { bare, dist, rand, step, tau, type Point } from './world'

/** Node in /deep/reef-fish.glb, how many, metres long, how far the school spreads, metres off the seabed, turns per second */
const KINDS: [string, number, number, number, number, number][] = [
  ['snapper', 26, .4, 2.6, 1.5, .3],
  ['sergeant', 24, .22, 1.9, .9, .24],
  ['tang', 20, .3, 2.4, .6, .2],
  ['parrot', 6, .55, 4.5, .4, .11],
  ['angel', 5, .4, 4, .5, .09],
]
const clock = { value: 0 }
export const FISH = KINDS.map((k) => k[0])

/** The tail beats and the head holds still */
export function swims<M extends T.Material>(m: M) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey()
  m.onBeforeCompile = (s, gl) => {
    before.call(m, s, gl)
    s.uniforms.fishTime = clock
    s.vertexShader = 'uniform float fishTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
  transformed.x += sin(fishTime * 9.0 - position.z * 4.5 + float(gl_InstanceID) * 2.4) * 0.09 * smoothstep(-0.3, 0.5, position.z);
  #endif`)
  }
  m.customProgramCacheKey = () => key + '|swims'
  return m
}

export class Shoal {
  private anchor: Point | null = null
  private seen = 0
  private taken = 0
  private shy = 2.6
  private readonly fish = KINDS.map(([, n], k) => {
    const rng = rand(7243 + k)
    return Array.from({ length: n }, () => ({ a: rng() * .9, u: rng() * 2 - 1, v: rng() * 2 - 1, h: rng(), size: .8 + rng() * .4 }))
  })
  private readonly at = new T.Object3D()

  constructor(readonly meshes: T.InstancedMesh[], private readonly share: number) {}

  sync(s: Simulation) {
    const j = s.j, t = s.time, on = s.diving || (s.field?.mode === 'fishing' && s.sailing)
    // one fish leaves the school per catch, until the hero leaves the water and it re-forms
    this.taken += Math.max(0, s.marine.catchCount - this.seen)
    this.seen = s.marine.catchCount
    for (const m of this.meshes) m.visible = on
    if (!on) return void ((this.anchor = null), (this.taken = 0))
    clock.value = t
    if (!this.anchor || dist(this.anchor, j) > 34) {
      const reef = s.deep.near.filter((a) => a.kind !== 'hole' && dist(a, j) < 26).sort((a, b) => dist(a, j) - dist(b, j))[0]
      this.anchor = reef ? { x: reef.x, z: reef.z } : step(j, s.facing, 8)
    }
    const o = this.at, c = this.anchor
    this.shy += ((s.inBattle ? 7.5 : 2.6) - this.shy) * .03
    const shy = this.shy
    KINDS.forEach(([, , long, spread, off, speed], k) => {
      const mesh = this.meshes[k], n = Math.ceil(this.fish[k].length * this.share) - (k ? 0 : Math.min(this.taken, 12))
      let shown = 0
      for (let i = 0; i < n; i++) {
        const f = this.fish[k][i], a = t * speed + k * tau / KINDS.length + f.a, ring = 5 + k * .9
        let x = c.x + Math.cos(a) * ring + f.u * spread, z = c.z + Math.sin(a) * ring * .8 + f.v * spread, turn = 0
        // a hand's reach away they dart aside; a fight clears the water as far as the camera stands
        const dx = x - j.x, dz = z - j.z, d = Math.hypot(dx, dz) || 1
        if (d < shy) (x += dx / d * (shy - d)), (z += dz / d * (shy - d)), (turn = Math.min(1.3, (shy - d) * .5))
        const floor = bare({ x, z })
        if (floor > -1) continue // no water to swim in
        const y = Math.min(-.45, floor + off + f.h * Math.min(2.2, -floor * .4) + Math.sin(t * .9 + f.h * tau) * .12)
        o.position.set(x, y, z)
        o.rotation.set(Math.cos(t * .9 + f.h * tau) * .08, Math.atan2(Math.sin(a) * ring, -Math.cos(a) * ring * .8) + turn + Math.sin(t * .7 + i) * .12, 0)
        o.scale.setScalar(long * f.size)
        o.updateMatrix()
        mesh.setMatrixAt(shown++, o.matrix)
      }
      mesh.count = shown
      mesh.instanceMatrix.needsUpdate = true
    })
  }
}
