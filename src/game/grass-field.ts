import * as T from 'three'
import { touchDecl, touchUniforms } from './foliage'
import type { Part } from './solids'
import { onPaving } from './temple-approach'
import { digSite, ground, groundGrid, type Point, type Site } from './world'
import { woodForm } from './wood-forms'

// Real blades of grass round the camera (0.29, desktop). One instanced mesh holds a square of clumps; the vertex shader lays each clump on
// the very triangles of the near ground tile (its heights and turf cover travel in one small float texture), so nothing is placed, culled or
// uploaded per frame. Blades lean with the wind, part round the hero, vanish where she cut them and stay off paving, courts and huts.
const STEP = 0.34, // metres between clumps
  BLADES = 11,
  ROWS = 3,
  KEEP_OUT = 32
export type Block = Point & { r: number; k?: string; tree?: unknown; parts?: Part[] }
export type Keep = { x: number; z: number; w: number; d: number; c: number; s: number; round: number; rank: number }
/** Where no grass may stand, as turned boxes with rounded corners, the nearest to `at` first: the whole floor of a hut, the footprint of
 *  every part that stands or lies on the ground, the circle of anything without parts. Trees keep none. Rocks come after all that is built:
 *  blades under them are mostly inside the stone */
export function keepOut(blocks: readonly Block[], at: Point, reach: number, room = KEEP_OUT) {
  const out: Keep[] = []
  const add = (x: number, z: number, w: number, d: number, c: number, s: number, round: number, later: number) => {
    const far = Math.hypot(x - at.x, z - at.z) - Math.hypot(w, d) - round
    if (far < reach) out.push({ x, z, w, d, c, s, round, rank: far + later })
  }
  for (const b of blocks) {
    if (b.tree || Math.abs(b.x - at.x) > reach + b.r || Math.abs(b.z - at.z) > reach + b.r) continue
    if (b.k === 'hut' || !b.parts) { // a ring of walls keeps its floor bare too
      if (b.r > 0 && b.r < 9) add(b.x, b.z, 0, 0, 1, 0, b.r * 0.96, 0)
      continue
    }
    for (const o of b.parts) {
      if (o.mould) { // grass grows up between roots and lies close along a log
        if (o.mould === woodForm('dead_tree_trunk_02')) add(o.x, o.z, o.size, 0.24 * o.size, o.c, o.s, 0, 1000)
        else if (o.mould !== woodForm('root_cluster_01')) add(o.x, o.z, 0, 0, 1, 0, b.r * 0.7, 1000)
        continue
      }
      // a roof or a rail overhead keeps nothing off; a thin post stands among the blades
      if (Math.hypot(o.w, o.d) + o.round < 0.25 || o.lo > ground(o) + 1) continue
      add(o.x, o.z, o.w, o.d, o.c, o.s, o.round, 0)
    }
  }
  out.sort((a, b) => a.rank - b.rank)
  if (out.length > room) out.length = room
  return out
}
/** Drawn by the hero's eye only: the sea's mirror camera keeps to layer 0 */
export const LAWN_LAYER = 1

export function createGrassField(scene: T.Scene, clock: T.IUniform<number>, wind: T.IUniform<number>, rich: boolean) {
  const side = rich ? 112 : 88, reach = (side * STEP) / 2
  const pos: number[] = [], blade: number[] = [], idx: number[] = []
  let seed = 91
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  for (let b = 0; b < BLADES; b++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.62, info = [Math.cos(a) * r, Math.sin(a) * r, rnd() * 6.283, rnd()], base = pos.length / 3
    for (let k = 0; k <= ROWS; k++) {
      const t = k / ROWS
      if (k === ROWS) { pos.push(0, 1, 0); blade.push(...info) }
      else for (const x of [-1, 1]) { pos.push(x * (1 - t * t * 0.72), t, 0); blade.push(...info) }
      if (k > 0) {
        const p = base + (k - 1) * 2
        if (k === ROWS) idx.push(p, p + 1, p + 2)
        else idx.push(p, p + 1, p + 2, p + 2, p + 1, p + 3)
      }
    }
  }
  const geo = new T.InstancedBufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  geo.setAttribute('blade', new T.Float32BufferAttribute(blade, 4))
  geo.setIndex(idx)
  const cells = new Float32Array(side * side * 2)
  for (let j = 0, n = 0; j < side; j++) for (let i = 0; i < side; i++) { cells[n++] = i - side / 2; cells[n++] = j - side / 2 }
  geo.setAttribute('cell', new T.InstancedBufferAttribute(cells, 2))
  geo.instanceCount = side * side

  const blank = new T.DataTexture(new Float32Array(2), 1, 1, T.RGFormat, T.FloatType)
  blank.needsUpdate = true
  const u = {
    uLand: { value: blank as T.DataTexture },
    uBox: { value: new T.Vector4(0, 0, 2, 2) },
    uGrid: { value: new T.Vector2() },
    uMid: { value: new T.Vector2() },
    uOut: { value: Array.from({ length: KEEP_OUT }, () => new T.Vector4()) }, // middle and half sizes
    uTurn: { value: Array.from({ length: KEEP_OUT }, () => new T.Vector3(1, 0, -1)) }, // cosine, sine, corner
    grassClock: clock,
    grassWind: wind,
  }
  const mat = new T.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: T.DoubleSide, envMapIntensity: 0.62 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, touchUniforms)
    s.vertexShader = `
      attribute vec2 cell; attribute vec4 blade;
      uniform sampler2D uLand; uniform vec4 uBox; uniform vec2 uGrid, uMid; uniform vec4 uOut[${KEEP_OUT}]; uniform vec3 uTurn[${KEEP_OUT}]; uniform float grassClock, grassWind;
      ${touchDecl}
      varying vec3 vGrass; varying float vUp;
      vec4 gHash(vec2 p) { vec4 q = fract(vec4(p.xyxy) * vec4(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
      float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(gHash(i).x, gHash(i + vec2(1., 0.)).x, f.x), mix(gHash(i + vec2(0., 1.)).x, gHash(i + 1.).x, f.x), f.y); }
      // height, cover and slope on the ground tile's own two triangles
      vec2 landAt(vec2 p, out vec3 n) {
        ivec2 size = textureSize(uLand, 0);
        vec2 g = clamp((p - uBox.xy) / uBox.zw, vec2(0.), vec2(size) - 1.001), f = fract(g); ivec2 i = ivec2(g);
        vec2 a = texelFetch(uLand, i, 0).rg, b = texelFetch(uLand, i + ivec2(1, 0), 0).rg, c = texelFetch(uLand, i + ivec2(0, 1), 0).rg, d = texelFetch(uLand, i + ivec2(1), 0).rg;
        bool low = f.x + f.y < 1.;
        n = normalize(low ? vec3(a.r - b.r, uBox.z, a.r - c.r) : vec3(c.r - d.r, uBox.z, b.r - d.r));
        return vec2(low ? a.r + (b.r - a.r) * f.x + (c.r - a.r) * f.y : d.r + (c.r - d.r) * (1. - f.x) + (b.r - d.r) * (1. - f.y),
          mix(mix(a.g, b.g, f.x), mix(c.g, d.g, f.x), f.y));
      }
      ` + s.vertexShader
      .replace('#include <beginnormal_vertex>', `
        vec2 gc = uGrid + cell; vec4 r = gHash(gc), q = gHash(gc * 1.7 + blade.zw * 91.);
        float turn = r.z * 6.2831853; mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        vec2 root = (gc + .5 + (r.xy - .5) * .9 + spin * blade.xy) * ${STEP.toFixed(2)};
        vec3 landN; vec2 land = landAt(root, landN);
        float away = distance(root, uMid), t = position.y;
        // meadow patches: waist-to-shin drifts, short cropped turf, and bare spots where the ground shows
        float fine = gNoise(root * 1.25 + 5.);
        float cover = smoothstep(.26, .56, land.g + (q.x - .5) * .3 + (fine - .5) * .22) * step(r.w * .42, land.g);
        float grown = cover * (1. - smoothstep(${(reach * 0.62).toFixed(1)}, ${(reach * 0.97).toFixed(1)}, away + q.y * 1.5)) * smoothstep(.70, .84, landN.y);
        // nothing below runs for blades behind the lens, beyond the edge or on bare ground
        vec2 toRoot = root - cameraPosition.xz;
        if (dot(toRoot, uMid - cameraPosition.xz) < 0. && dot(toRoot, toRoot) > 4.) grown = 0.;
        if (grown > .004) {
        for (int i = 0; i < ${KEEP_OUT}; i++) {
          vec2 o = root - uOut[i].xy, q = abs(vec2(o.x * uTurn[i].x - o.y * uTurn[i].y, o.x * uTurn[i].y + o.y * uTurn[i].x)) - uOut[i].zw;
          grown *= smoothstep(0., .35, length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uTurn[i].z);
        }
        for (int i = 0; i < uCuts.length(); i++) if (uCuts[i].w > 0. && distance(root, uCuts[i].xy) < 1.) grown *= clamp((grassClock - uCuts[i].z - 40.) * .1, .12, 1.);
        }
        // blades behind the lens or on bare ground stop here: the noise below is most of the shader's cost
        vec3 grassP = vec3(root.x, -999., root.y), objectNormal = vec3(0., 1., 0.);
        vGrass = vec3(0.);
        if (grown > .004) {
        float drift = smoothstep(.24, .76, gNoise(root * .13) * .68 + gNoise(root * .41 + 17.) * .32);
        // some blades are seed stalks in the dry patches, some carry a flower where a drift of one colour blooms
        float dry = smoothstep(.45, .8, gNoise(root * .19 + 41.)), bloom = gNoise(root * .24 + 73.);
        float seed = step(.92 - .07 * dry, q.w) * step(.3, drift), flower = step(q.w, .12) * smoothstep(.66, .74, bloom);
        float tall = mix(.12, .36, drift) * mix(.55, 1.3, q.z) * (.82 + .36 * r.z) * grown;
        tall *= 1. + seed * .35;
        tall = mix(tall, mix(.17, .34, q.z) * (.7 + .6 * drift) * grown, flower);
        // round the hero the sward stays under a jaguar's knee, so foes and companion read
        if (uHero.w > 0.) tall = min(tall, mix(.15, .8, smoothstep(2.5, 7., distance(root, uHero.xz))) * (.75 + .5 * q.w));
        float yaw = turn + blade.z, bend = mix(.25, .95, q.x) * (1. - .7 * max(flower, seed * .5));
        vec2 lean = vec2(cos(yaw), sin(yaw));
        // gusts roll over the meadow in long fronts; each blade adds its own quick shiver
        float roll = root.x * .30 + root.y * .21 + gNoise(root * .11) * 4. - grassClock * 1.7;
        float front = pow(.5 + .5 * sin(roll), 3.), gust = (.18 + .95 * front) * (.45 + .4 * grassWind);
        vec2 blow = vec2(.82, .57) * gust * .66 + lean * sin(grassClock * 5.2 + q.x * 40.) * .06;
        vec2 rel = root - uHero.xz; float dd = length(rel) + .001;
        float press = uHero.w > 0. ? (1. - smoothstep(.18, .95, dd)) * (1. - smoothstep(.9, 1.8, abs(land.r - uHero.y))) : 0.;
                float eyeD = distance(vec3(root.x, land.r, root.y), cameraPosition);
        vec2 look = normalize(cameraPosition.xz - root + 1e-4), wide = normalize(vec2(-lean.y, lean.x) + vec2(-look.y, look.x) * 1.1);
        // the third ring of points is where a seed head or a flower swells
        float head = step(.5, t) * step(t, .9), top = step(.9, t);
        float thick = mix(.0050, .0096, q.y) * (1. + eyeD * .13) * step(.02, tall);
        float swell = mix(1., mix(.45, 1.7, head), seed) * mix(1., mix(.3, 2.1, head), flower);
        // a flower's top three points close up into a small round head on its stalk
        float rise = mix(t, step(.1, t) + (top - step(.1, t) * step(t, .5)) * .013 / max(tall, .05), flower);
        vec2 arc = (lean * bend * .62 + blow) * rise * rise * tall + rel / dd * press * .42 * rise;
        float side = position.x * thick * swell;
        grassP = vec3(root.x + arc.x + wide.x * side, land.r - .015 + rise * tall * (1. - .30 * bend * rise) * (1. - .62 * press), root.y + arc.y + wide.y * side);
        // lit as part of the sward, a little by its own face
        objectNormal = normalize(landN * .8 + vec3(lean.x, .15, lean.y) * .34 + vec3(0., .25, 0.));
        float tone = gNoise(root * .33 + 9.);
        vec3 lush = mix(vec3(.052, .112, .020), vec3(.158, .232, .038), clamp(tone * 1.5 - .25 + (q.x - .5) * .5, 0., 1.)), straw = mix(vec3(.20, .175, .056), vec3(.30, .255, .10), q.y);
        vGrass = mix(lush, straw, clamp(dry * .42 + step(.9, q.z) * .55, 0., 1.)) * mix(.46, 1.28, t) * (.86 + .28 * fine);
        // sun-bleached tips, seed heads, and the pale underside a passing gust turns up
        vGrass = mix(vGrass, straw * 1.2, smoothstep(.55, 1., t) * (.1 + .5 * dry));
        vGrass = mix(vGrass, straw * 1.12, seed * step(.5, t));
        float kind = gNoise(root * .07 + 131.);
        vec3 petal = kind < .46 ? vec3(.72, .70, .56) : kind < .62 ? vec3(.80, .52, .045) : kind < .72 ? vec3(.62, .13, .09) : vec3(.30, .20, .55);
        vGrass = mix(vGrass, petal * (.85 + .3 * q.y), flower * step(.5, t));
        vGrass *= 1. + .26 * front * t * (1. - flower);
        }
        vUp = t;
      `)
      .replace('#include <begin_vertex>', 'vec3 transformed = grassP;')
    s.fragmentShader = 'varying vec3 vGrass; varying float vUp;\n' + s.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vGrass;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularF90 = 0.10;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float deepIn = mix(.5, 1.12, smoothstep(0., .75, vUp));
        reflectedLight.indirectDiffuse *= deepIn; reflectedLight.indirectSpecular *= deepIn * .6;
        #if NUM_DIR_LIGHTS > 0
          // a blade held against the sun glows through
          float through = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction) * .5 + .5, 0., 1.), 4.);
          reflectedLight.directDiffuse += reflectedLight.directDiffuse * vec3(1.5, 1.35, .45) * through * smoothstep(.1, 1., vUp) * 1.4;
        #endif`)
  }
  mat.customProgramCacheKey = () => `grass-field31-${side}`
  const mesh = new T.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  mesh.visible = false
  mesh.layers.set(LAWN_LAYER)
  scene.add(mesh)

  let site = -1, next = 0
  const ahead = new T.Vector3()
  return {
    /** The near tile of an island is up: its heights and turf become the lawn's ground */
    ground(a: Site, tile: T.BufferGeometry, clearing?: Point) {
      if (site === a.id) return
      site = a.id
      const { rx, rz } = groundGrid(a), at = tile.getAttribute('position'), eco = tile.getAttribute('ecology'),
        step = at.getX(1) - at.getX(0), w = Math.round((2 * rx) / step) + 1, h = at.count / w, data = new Float32Array(w * h * 2),
        door = a.id < 8 ? digSite(a.id) : undefined
      for (let i = 0; i < at.count; i++) {
        const x = at.getX(i) + a.x, z = at.getZ(i) + a.z
        let turf = eco.getX(i) * (1 - Math.min(1, eco.getY(i) * 1.5)) * (1 - eco.getW(i))
        if (at.getY(i) < 1.6) turf *= 0
        if (clearing && Math.hypot(x - clearing.x, z - clearing.z) < 20) turf = 0
        if (door && Math.abs(x - door.x) < 40 && z < door.z + 4 && z > door.z - 34 && (onPaving(a.id, { x, z }) || onPaving(a.id, { x: x - 1.4, z }) || onPaving(a.id, { x: x + 1.4, z }))) turf = 0
        data[i * 2] = at.getY(i)
        data[i * 2 + 1] = turf
      }
      if (u.uLand.value !== blank) u.uLand.value.dispose()
      const land = new T.DataTexture(data, w, h, T.RGFormat, T.FloatType)
      land.needsUpdate = true
      u.uLand.value = land
      u.uBox.value.set(a.x - rx, a.z - rz, step, step)
    },
    site: () => site,
    update(cam: T.PerspectiveCamera, on: boolean, blocks: readonly Block[], now: number) {
      mesh.visible = on && site >= 0
      if (!mesh.visible) return
      cam.layers.enable(LAWN_LAYER)
      cam.getWorldDirection(ahead).setY(0)
      if (ahead.lengthSq() > 1e-6) ahead.normalize()
      const x = cam.position.x + ahead.x * reach * 0.66, z = cam.position.z + ahead.z * reach * 0.66
      u.uMid.value.set(x, z)
      u.uGrid.value.set(Math.floor(x / STEP), Math.floor(z / STEP))
      if (now < next && now > next - 1) return
      next = now + 0.4
      // huts, decks, wells and posts near by: the floor under them is trodden
      const near = keepOut(blocks, { x, z }, reach) // only what reaches into the square of grass
      for (let i = 0; i < KEEP_OUT; i++) {
        const o = near[i]
        u.uOut.value[i].set(o ? o.x : 0, o ? o.z : 0, o ? o.w : 0, o ? o.d : 0)
        u.uTurn.value[i].set(o ? o.c : 1, o ? o.s : 0, o ? o.round : -1)
      }
    },
  }
}
