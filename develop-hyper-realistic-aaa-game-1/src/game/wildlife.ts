import * as T from 'three'
import type { Assets } from './assets'
import { distance, towns, world, type Gear, type Point } from './world'

export function addIslandLife(scene: T.Scene, assets: Assets, player: T.Group) {
  const creatures = towns.map((town, i) => {
    const turtle = assets.craft.getObjectByName('ReefTurtle')!.clone()
    const origin = world(i, i === 2 ? 74 : 68, town.dock + 8)
    turtle.scale.setScalar(i === 2 ? 2.4 : 1.2)
    if (i === 2)
      turtle.traverse((o) => {
        if (o instanceof T.Mesh)
          o.material = new T.MeshStandardMaterial({
            color: 0x88e0c4,
            emissive: 0x279a8e,
            emissiveIntensity: 0.8,
            roughness: 0.26,
            transparent: true,
            opacity: 0.86,
          })
      })
    scene.add(turtle)
    return { turtle, origin, phase: i * 1.87 }
  })
  const bow = assets.craft.getObjectByName('IslandBow')!.clone(),
    club = assets.craft.getObjectByName('CarvedClub')!.clone()
  player.getObjectByName('HandL')?.add(bow)
  player.getObjectByName('HandR')?.add(club)
  bow.rotation.x = -0.19
  club.position.y = 0.17
  return (t: number, p: Point, gear: Gear) => {
    bow.visible = gear === 'bow'
    club.visible = gear === 'club'
    creatures.forEach(({ turtle, origin, phase }) => {
      turtle.visible = distance(p, origin) < 95
      if (!turtle.visible) return
      const a = t * 0.093 + phase
      turtle.position.set(
        origin.x + Math.cos(a) * 2.7,
        -0.075 + Math.sin(t * 1.13 + phase) * 0.078,
        origin.z + Math.sin(a) * 2.7,
      )
      turtle.rotation.set(Math.sin(a * 5) * 0.052, -a + Math.PI, Math.cos(a) * 0.075)
    })
  }
}
