import * as T from 'three'
import { touchDecl, touchUniforms } from './foliage'
import { onPaving } from './temple-approach'
import { digSite, groundGrid, type Point, type Site } from './world'

// Real blades of grass round the camera (0.29, desktop). One instanced mesh holds a square of clumps; the vertex shader lays each clump on
// the very triangles of the near ground tile (its heights and turf cover travel in one small float texture), so nothing is placed, culled or
// uploaded per frame. Blades lean with the wind, part round the hero, vanish where she cut them and stay off paving, courts and huts.
const STEP = 0.34, // metres between clumps
  BLADES = 11,
  ROWS = 3,
  KEEP_OUT = 14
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
    uOut: { value: Array.from({ length: KEEP_OUT }, () => new T.Vector3(0, 0, -1)) },
    grassClock: clock,
    grassWind: wind,
  }
  const mat = new T.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: T.DoubleSide, envMapIntensity: 0.62 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, touchUniforms)
    s.vertexShader = `
      attribute vec2 cell; attribute vec4 blade;
      uniform sampler2D uLand; uniform vec4 uBox; uniform vec2 uGrid, uMid; uniform vec3 uOut[${KEEP_OUT}]; uniform float grassClock, grassWind;
      ${touchDecl}
      varying vec3 vGrass; varying float vUp;
      vec4 gHash(vec2 p) { vec4 q = fract(vec4(p.xyxy) * vec4(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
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
        // meadow patches: knee-high drifts, short cropped turf, and bare spots where the ground shows
        float drift = .5 + .5 * sin(root.x * .23 + 1.9 * sin(root.y * .13)) * cos(root.y * .27 + 1.3 * sin(root.x * .11));
        float fine = .5 + .5 * sin(root.x * 1.7 + 2. * sin(root.y * 1.1)) * sin(root.y * 1.9);
        float cover = smoothstep(.26, .56, land.g + (q.x - .5) * .3 + (fine - .5) * .14) * step(r.w * .42, land.g);
        float grown = cover * (1. - smoothstep(${(reach * 0.62).toFixed(1)}, ${(reach * 0.97).toFixed(1)}, away + q.y * 1.5)) * smoothstep(.70, .84, landN.y);
        // nothing below runs for blades behind the lens, beyond the edge or on bare ground
        vec2 toRoot = root - cameraPosition.xz;
        if (dot(toRoot, uMid - cameraPosition.xz) < 0. && dot(toRoot, toRoot) > 4.) grown = 0.;
        if (grown > .004) {
        for (int i = 0; i < ${KEEP_OUT}; i++) grown *= smoothstep(uOut[i].z, uOut[i].z + .35, distance(root, uOut[i].xy));
        for (int i = 0; i < uCuts.length(); i++) if (uCuts[i].w > 0. && distance(root, uCuts[i].xy) < 1.) grown *= clamp((grassClock - uCuts[i].z - 40.) * .1, .12, 1.);
        }
        float tall = mix(.17, .56, drift * drift) * mix(.55, 1.3, q.z) * grown;
        float yaw = turn + blade.z, bend = mix(.25, .95, q.w);
        vec2 lean = vec2(cos(yaw), sin(yaw));
        // gusts run over the meadow in fronts; each blade adds its own quick shiver
        float front = sin(grassClock * 1.25 + root.x * .31 + root.y * .24) * .5 + .5, gust = (.25 + .75 * front * front) * (.45 + .4 * grassWind);
        vec2 blow = vec2(.86, .5) * gust * .55 + lean * sin(grassClock * 5.2 + q.x * 40.) * .06;
        vec2 rel = root - uHero.xz; float dd = length(rel) + .001;
        float press = uHero.w > 0. ? (1. - smoothstep(.12, .78, dd)) * (1. - smoothstep(.9, 1.8, abs(land.r - uHero.y))) : 0.;
        vec2 arc = (lean * bend * .62 + blow) * t * t * tall + rel / dd * press * .30 * t;
        float eyeD = distance(vec3(root.x, land.r, root.y), cameraPosition);
        vec2 look = normalize(cameraPosition.xz - root + 1e-4), wide = normalize(vec2(-lean.y, lean.x) + vec2(-look.y, look.x) * 1.1);
        float thick = mix(.0042, .0085, q.y) * (1. + eyeD * .13) * step(.02, tall);
        vec3 grassP = vec3(root.x + arc.x + wide.x * position.x * thick, land.r - .015 + t * tall * (1. - .30 * bend * t) * (1. - .62 * press), root.y + arc.y + wide.y * position.x * thick);
        // lit as part of the sward, a little by its own face
        vec3 objectNormal = normalize(landN * .8 + vec3(lean.x, .15, lean.y) * .34 + vec3(0., .25, 0.));
        vec3 lush = mix(vec3(.070, .128, .022), vec3(.150, .215, .044), q.x), straw = mix(vec3(.25, .215, .085), vec3(.36, .29, .13), q.y);
        vGrass = mix(lush, straw, clamp(smoothstep(.5, .95, 1. - drift) * .5 + step(.86, q.w) * .8, 0., 1.)) * mix(.5, 1.36, t) * (.84 + .32 * fine);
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
  mat.customProgramCacheKey = () => `grass-field-${side}`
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
    update(cam: T.PerspectiveCamera, on: boolean, blocks: readonly { x: number; z: number; r: number; tree?: unknown }[], now: number) {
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
      // huts, wells and posts near by: the floor under them is trodden
      const near = blocks.filter((b) => b.r < 9 && Math.abs(b.x - x) < reach + b.r && Math.abs(b.z - z) < reach + b.r)
        .sort((a, b) => b.r - a.r || Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
      u.uOut.value.forEach((v, i) => (near[i] ? v.set(near[i].x, near[i].z, near[i].r * 0.96) : v.set(0, 0, -1)))
    },
  }
}
