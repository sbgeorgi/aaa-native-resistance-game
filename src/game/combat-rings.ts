import { Mesh, MeshBasicMaterial, RingGeometry, type Scene } from 'three'
import { SPECIES } from './bestiary'
import type { Simulation } from './simulation'
import { clamp } from './world'

export function combatRings(scene: Scene) {
  const ring = (inner: number, color: number) => {
    const geometry = new RingGeometry(inner, 1, 48).rotateX(-Math.PI / 2)
    const material = new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false })
    const mesh = new Mesh(geometry, material)
    mesh.visible = false
    scene.add(mesh)
    return mesh
  }
  const focus = ring(.88, 0xf1d69a), danger = ring(.965, 0xff7447)
  return {
    update(s: Simulation) {
      const c = s.combat, target = c.focus, incoming = c.incoming
      focus.visible = !!target && s.inBattle && !s.sailing && !s.swimming && target.y === undefined
      if (focus.visible && target) {
        const r = Math.max(.63, (target.size ?? 1) * .57)
        focus.position.set(target.x, s.floor(target) + .044, target.z)
        focus.scale.set(r, 1, r)
        focus.material.opacity = target.staggered > 0 ? .86 : .53
        focus.material.color.setHex(target.staggered > 0 ? 0x89e5cd : 0xf5d796)
      }
      const m = incoming?.foe, tell = incoming?.tell
      danger.visible = !!m && !!tell && tell.kind === 'dodge' && !tell.release && !m.script && !m.dash && !SPECIES[m.name]?.lunge && !s.below && !s.swimming
      if (danger.visible && m && tell) {
        const k = clamp(1 - tell.left / tell.total), r = 4.6
        danger.position.set(m.x, s.floor(m) + .066, m.z)
        danger.scale.set(r, 1, r)
        danger.material.opacity = .27 + .57 * k
      }
    },
    dispose() {
      for (const mesh of [focus, danger]) { scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose() }
    },
  }
}
