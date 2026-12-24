import * as T from 'three'

const PENDING = Symbol('shader still building')
type Program = { isReady(): boolean; getUniforms(): unknown }

/** The next frame, or a tenth of a second in a hidden tab, which has none */
export const beat = () => new Promise<void>((r) => { requestAnimationFrame(() => r()); setTimeout(r, 100) })

/** Draws until three frames in a row needed nothing new, or the time is up, so that play starts with its shaders built.
 *  `frame` draws one and says whether it was complete. */
export async function settle(frame: () => boolean, live: () => boolean, ms = 12000, wait = beat) {
  const end = performance.now() + ms
  for (let clean = 0; clean < 3 && live() && performance.now() < end; await wait()) clean = frame() ? clean + 1 : 0
}

/** Everything the scene draws passes here.
 *  1. No draw waits for a shader: what is still building joins the picture when it is done (every walking stall of 0.2 to 1.4 s was
 *     such a wait). Something already on screen keeps the old way, or it would blink.
 *  2. The shadow pass gets one depth material per kind of object: shared by plain, instanced and skinned things, three rebuilt its
 *     key at every change of kind.
 *  3. What lies under water stays out of the sea's mirror.
 *  Returns the switch for 1: a loading or paused picture may wait, the game may not. It answers with the draws left out
 *  since it was last asked. */
export function drawGate(gl: T.WebGLRenderer, scene: T.Scene, eye: () => T.Camera) {
  const programs = gl.info.programs as unknown as Program[], push = programs.push.bind(programs), draw = gl.renderBufferDirect.bind(gl)
  const drawn = new WeakMap<T.Object3D, WeakMap<T.Material, number>>() // on screen: the sides of each material it was drawn with
  const can = gl.extensions.has('KHR_parallel_shader_compile') // without it nothing says when a shader is built
  let armed = false, ready = false, skipped = 0
  programs.push = (...added) => {
    for (const p of added) {
      const real = p.getUniforms
      p.getUniforms = () => {
        if (armed && !p.isReady()) throw PENDING
        p.getUniforms = real
        return real.call(p)
      }
    }
    return push(...added)
  }

  const kinds = new Map<string, T.MeshDepthMaterial>()
  const kindOf = (m: T.MeshDepthMaterial, o: T.Object3D) => {
    const kind = (o as T.SkinnedMesh).isSkinnedMesh ? 1 : (o as T.InstancedMesh).isInstancedMesh ? 2 : (o as T.BatchedMesh).isBatchedMesh ? 3 : 0
    if (!kind) return m
    let own = kinds.get(m.uuid + kind)
    if (!own) kinds.set(m.uuid + kind, (own = m.clone()))
    own.side = m.side; own.visible = m.visible; own.map = m.map; own.alphaMap = m.alphaMap; own.alphaTest = m.alphaTest; own.wireframe = m.wireframe
    return own
  }

  // The mirror is cut off at the water: reefs, seagrass and wrecks below it were a third of its draws and showed nowhere
  const tops = new WeakMap<T.Object3D, { of: number; count: number; turns: number; box: T.Box3 }>(), hull = new T.Box3()
  const sunk = (o: T.Object3D) => {
    const m = o as T.InstancedMesh
    if (!m.isInstancedMesh || !m.count) return false
    let top = tops.get(o)
    if (!top) tops.set(o, (top = { of: -1, count: 0, turns: 0, box: new T.Box3() }))
    if (top.turns > 4) return false // its parts move: always drawn
    if (top.of !== m.instanceMatrix.version || top.count !== m.count) { m.computeBoundingBox(); top.box.copy(m.boundingBox!); top.of = m.instanceMatrix.version; top.count = m.count; top.turns++ }
    return hull.copy(top.box).applyMatrix4(o.matrixWorld).max.y < -0.3
  }

  gl.renderBufferDirect = (camera, sc, geometry, material, object, group) => {
    const shade = (sc as unknown) === null // three's shadow pass has no scene
    if (!shade && sc !== scene) return draw(camera, sc, geometry, material, object, group)
    if (!shade && camera !== eye() && sunk(object)) return
    if (shade && (material as T.MeshDepthMaterial).isMeshDepthMaterial && !object.customDepthMaterial) material = kindOf(material as T.MeshDepthMaterial, object)
    let worn = drawn.get(object)
    if (!worn) drawn.set(object, (worn = new WeakMap()))
    const sides = worn.get(material) ?? 0, side = 1 << material.side
    armed = ready && !(sides & side)
    try {
      draw(camera, sc, geometry, material, object, group)
      if (!(sides & side)) worn.set(material, sides | side)
    } catch (e) {
      if (e !== PENDING) throw e
      skipped++
    } finally {
      armed = false
    }
  }
  return (on: boolean) => { ready = on && can; const left = skipped; skipped = 0; return left }
}
