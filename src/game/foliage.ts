import * as T from 'three'
import { noise, rand, tau } from './world'
import { clearLens } from './materials'

// bar: the collision circle of this tree, so a model with a thick trunk can widen it. reach: drawn no farther than this (metres)
export type Scatter = { x: number; y: number; z: number; scale: number; yaw: number; light: number; bar?: { r: number; s?: number }; reach?: number }

// Sculpted ringed palm trunks with flared root buttress & 24 layered V-folded arched fronds.
export function palmGeometry(leaves: boolean) {
  const coords: number[] = [],
    uvs: number[] = [],
    colors: number[] = [],
    index: number[] = []
  const random = rand(2213)
  const vertex = (x: number, y: number, z: number, u: number, v: number, r: number, g = r, b = r) => {
    coords.push(x, y, z)
    uvs.push(u, v)
    colors.push(r, g, b)
  }
  if (!leaves) {
    const rings = 24,
      radial = 11
    for (let i = 0; i <= rings; i++) {
      const t = i / rings
      // Flared root buttress + subtle leaf-scar rings + swollen green-tinted crownshaft
      const buttress = Math.pow(Math.max(0, 1 - t * 6.5), 2) * 0.19
      const scar = (i % 2 === 0 ? 0.014 : -0.008) * (1 - t * 0.4)
      const crown = t > 0.9 ? (t - 0.9) * 0.48 : 0
      const r = 0.258 - t * 0.104 + buttress + scar + crown + random() * 0.01
      const ao = 0.64 + 0.34 * Math.min(1, t * 2.4) + (i % 2 === 0 ? 0.05 : -0.04)
      for (let j = 0; j <= radial; j++) {
        const a = (j * tau) / radial
        const rootFlute = buttress > 0.01 ? 1 + 0.16 * Math.sin(a * 5) * (buttress / 0.19) : 1
        const id = coords.length / 3
        const cr = t > 0.9 ? ao * 0.88 : ao
        const cg = t > 0.9 ? ao * 1.04 : ao * 0.97
        const cb = t > 0.9 ? ao * 0.78 : ao * 0.92
        vertex(
          1.25 * t * t + r * rootFlute * Math.sin(a),
          8.25 * t - 0.26,
          r * rootFlute * Math.cos(a),
          j / radial,
          4.5 * t,
          cr,
          cg,
          cb,
        )
        if (i > 0 && j > 0) {
          const stride = radial + 1
          index.push(id - stride - 1, id - stride, id - 1, id - 1, id - stride, id)
        }
      }
    }
    // Add a cluster of 5 coconuts nestled under the crownshaft
    for (let c = 0; c < 5; c++) {
      const ca = (c / 5) * tau + 0.3
      const cx = 1.25 + Math.cos(ca) * 0.22
      const cy = 7.62 + (c % 2) * 0.11
      const cz = Math.sin(ca) * 0.22
      const base = coords.length / 3
      const nr = 5, ns = 6
      for (let ri = 0; ri <= nr; ri++) {
        const phi = (ri / nr - 0.5) * Math.PI
        for (let si = 0; si <= ns; si++) {
          const th = (si / ns) * tau
          vertex(
            cx + 0.12 * Math.cos(phi) * Math.cos(th),
            cy + 0.14 * Math.sin(phi),
            cz + 0.12 * Math.cos(phi) * Math.sin(th),
            si / ns,
            ri / nr,
            0.55,
            0.58,
            0.34,
          )
        }
      }
      for (let ri = 0; ri < nr; ri++) {
        for (let si = 0; si < ns; si++) {
          const p = base + ri * (ns + 1) + si
          index.push(p, p + 1, p + ns + 1, p + 1, p + ns + 2, p + ns + 1)
        }
      }
    }
  } else {
    const fronds = 24
    const segs = 9
    for (let j = 0; j < fronds; j++) {
      const a = j * 2.39996 + random() * 0.18 // golden angle phyllotaxis
      const tier = j / (fronds - 1)
      const lift = 1.25 + tier * 3.85
      const droop = 6.2 - tier * 3.1
      const w = (tier > 0.78 ? 2.25 : tier < 0.18 ? 3.35 : 3.72) + random() * 1.05
      // Lower older fronds slightly warmer golden-olive; upper shoots fresh sunlit emerald
      const tone = 0.68 + 0.36 * tier
      const oldWarm = tier < 0.22 ? 1.16 : 1.0
      const oldGreen = tier < 0.22 ? 0.92 : 1.06
      for (let i = 0; i <= segs; i++) {
        const t = i / segs
        const mid = t * w
        const y = 7.9 + lift * t - droop * t * t
        const tipFade = 0.58 + t * 0.54
        for (let k = -1; k <= 1; k++) {
          const side = k * w * 0.215 * (1 - 0.18 * t * t) + Math.sin(t * 4.8 + j) * 0.14
          const id = coords.length / 3
          const vFold = -Math.abs(k) * (0.36 + 0.14 * t) + Math.sin(j * 1.7) * 0.08 * k
          vertex(
            1.25 + Math.sin(a) * mid + side * Math.cos(a),
            y + vFold,
            Math.cos(a) * mid - Math.sin(a) * side,
            (k + 1) * 0.5,
            t,
            tone * tipFade * oldWarm,
            tone * tipFade * oldGreen,
            tone * tipFade * 0.86,
          )
          if (i > 0 && k > -1) index.push(id - 4, id - 1, id - 3, id - 3, id - 1, id)
        }
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

// 3-card curved arched grass/fern/banana spray with rich root AO and sunlit tips
export function sprays(ratio: number) {
  const geometry = new T.BufferGeometry()
  const vertices: number[] = [],
    uv: number[] = [],
    index: number[] = [],
    colors: number[] = [],
    normals: number[] = []
  const cards = 3
  for (let j = 0; j < cards; j++) {
    const angle = (j * Math.PI) / cards
    const ca = Math.cos(angle), sa = Math.sin(angle)
    const rows = [0, 0.5, 1]
    const base = vertices.length / 3
    for (const y of rows) {
      const bend = y * y * 0.14 * (j % 2 === 0 ? 1 : -1)
      for (const x of [-0.5, 0.5]) {
        vertices.push(ca * x * ratio + sa * bend, y * (1 - 0.04 * y), sa * x * ratio - ca * bend)
        uv.push(x + 0.5, y)
        // rounded: the crossed cards shade as one soft mass, not as three flat sheets
        const nx = ca * x * 1.7, ny = 0.55 + (y - 0.5) * 0.9, nz = sa * x * 1.7, l = Math.hypot(nx, ny, nz)
        normals.push(nx / l, ny / l, nz / l)
        const shade = 0.3 + 0.82 * Math.pow(y, 0.85)
        colors.push(shade * (0.93 + y * 0.1), shade * 1.03, shade * 0.86)
      }
    }
    index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3)
    index.push(base + 2, base + 3, base + 4, base + 4, base + 3, base + 5)
  }
  geometry.setIndex(index)
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geometry
}

// Sculpted stratified coastal limestone boulder (subdiv 2 with natural bedding planes)
export function wildStone() {
  const g = new T.IcosahedronGeometry(1, 2)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const n1 = noise(x * 3.8 + 2.1, z * 3.4 + y * 2.2)
    const n2 = noise(x * 9.5 - 1.4, z * 8.7 + y * 6.3)
    const strata = 0.06 * Math.sin(y * 7.5 + n1 * 2.5)
    const s = 0.80 + n1 * 0.30 + n2 * 0.10 + strata
    const fy = y < -0.35 ? -0.35 + (y + 0.35) * 0.38 : y
    p.setXYZ(i, 1.06 * x * s, fy * 0.82 * s + 0.24, y * 0.12 + z * 0.74 * s)
  }
  g.computeVertexNormals()
  return g
}

// The jungle wall is one picture thousands of times over: each tree plate gets its own size and green, in drifts, a few standing tall.
// From its place alone, so nothing else in the scatter moves.
const WALL_GREENS = [[0.34, 0.5, 0.48], [0.44, 0.7, 0.92], [0.92, 0.95, 0.86], [0.94, 0.76, 0.4]] // deep, blue, leaf, olive
export function wallLook(x: number, z: number) {
  const hash = (k: number) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s) }
  const tall = hash(1) < 0.07, size = 0.66 + 0.46 * hash(2)
  const drift = noise(x * 0.055, z * 0.055) * 0.75 + hash(3) * 0.25
  const young = hash(4) < 0.07
  const tone = young ? [1.4, 1.24, 0.42] : WALL_GREENS[drift < 0.36 ? 0 : drift < 0.5 ? 1 : drift < 0.62 ? 2 : 3]
  const light = 0.86 + 0.28 * hash(5)
  return { w: tall ? 0.8 : size * (0.9 + 0.3 * hash(6)), h: tall ? 1.6 + 0.45 * hash(7) : size, tint: [tone[0] * light, tone[1] * light, tone[2] * light] as const }
}

export function grove(
  parent: T.Group,
  geometry: T.BufferGeometry,
  material: T.Material,
  points: Scatter[],
  shadows: boolean,
) {
  if (!points.length) return Object.assign((_frustum: T.Frustum, _camera: T.Camera, _range: number) => {}, { hide: (_i: number) => {} })
  const obj = new T.InstancedMesh(geometry, material, points.length)
  const transform = new T.Object3D(),
    color = new T.Color()
  const looks = material.userData.wall ? points.map((p) => wallLook(p.x, p.z)) : null
  points.forEach(({ x, y, z, scale, yaw, light }, i) => {
    const look = looks?.[i], w = look?.w ?? 1, t = look?.tint
    transform.position.set(x, y, z)
    transform.rotation.y = yaw
    transform.scale.set(scale * w, scale * (look?.h ?? 1), scale * w)
    transform.updateMatrix()
    obj.setMatrixAt(i, transform.matrix)
    obj.setColorAt(
      i,
      color.setRGB(light * (0.91 + Math.abs(Math.sin(yaw)) * 0.12) * (t?.[0] ?? 1), light * 1.01 * (t?.[1] ?? 1), light * 0.92 * (t?.[2] ?? 1)),
    )
  })
  obj.castShadow = shadows
  obj.receiveShadow = true
  parent.add(obj)
  const transforms = obj.instanceMatrix.array.slice(),
    colors = obj.instanceColor!.array.slice()
  const sphere = new T.Sphere()
  const bounds = geometry.boundingSphere ?? (geometry.computeBoundingSphere(), geometry.boundingSphere!)
  // Flat precomputed world-space bounding spheres [cx, cy, cz, r] (eliminates per-frame applyMatrix4)
  const worldSpheres = new Float32Array(points.length * 4)
  let bakedParent = false
  let lastCx = 1e9, lastCy = 1e9, lastCz = 1e9, lastDx = 0, lastDy = 0, lastDz = 0, lastRange = -1, dirty = true
  const camDir = new T.Vector3()
  const bakeBounds = () => {
    const mw = parent.matrixWorld
    for (let j = 0; j < points.length; j++) {
      const p = points[j], tall = looks?.[j].h ?? 1
      sphere.center.set(p.x, p.y + bounds.center.y * p.scale * tall, p.z).applyMatrix4(mw)
      worldSpheres[j * 4] = sphere.center.x
      worldSpheres[j * 4 + 1] = sphere.center.y
      worldSpheres[j * 4 + 2] = sphere.center.z
      worldSpheres[j * 4 + 3] = (bounds.radius + Math.abs(bounds.center.x)) * p.scale * Math.max(1, tall, looks?.[j].w ?? 1) + 0.3
    }
    bakedParent = true
  }
  obj.frustumCulled = false
  const cull = (frustum: T.Frustum, camera: T.Camera, range: number) => {
    if (!parent.visible) return
    if (!bakedParent) bakeBounds()
    const cp = camera.position
    camera.getWorldDirection(camDir)
    if (!dirty && range === lastRange) {
      const dx = cp.x - lastCx, dy = cp.y - lastCy, dz = cp.z - lastCz
      if (dx * dx + dy * dy + dz * dz < 0.04 && camDir.x * lastDx + camDir.y * lastDy + camDir.z * lastDz > 0.9995) {
        return
      }
    }
    lastCx = cp.x; lastCy = cp.y; lastCz = cp.z
    lastDx = camDir.x; lastDy = camDir.y; lastDz = camDir.z
    lastRange = range; dirty = false
    const matDst = obj.instanceMatrix.array as Float32Array
    const colDst = obj.instanceColor!.array as Float32Array
    let write = 0
    for (let j = 0; j < points.length; j++) {
      const bi = j * 4
      const sx = worldSpheres[bi], sy = worldSpheres[bi + 1], sz = worldSpheres[bi + 2], sr = worldSpheres[bi + 3]
      const dx = sx - cp.x, dy = sy - cp.y, dz = sz - cp.z
      const d2 = dx * dx + dy * dy + dz * dz
      const far = Math.min(range, points[j].reach ?? range)
      if (d2 > far * far) continue
      if (d2 > 121) {
        sphere.center.set(sx, sy, sz)
        sphere.radius = sr
        if (!frustum.intersectsSphere(sphere)) continue
      }
      const mSrc = j * 16, mDst = write * 16
      for (let k = 0; k < 16; k++) matDst[mDst + k] = transforms[mSrc + k]
      const cSrc = j * 3, cDst = write * 3
      colDst[cDst] = colors[cSrc]; colDst[cDst + 1] = colors[cSrc + 1]; colDst[cDst + 2] = colors[cSrc + 2]
      write++
    }
    obj.count = write
    obj.instanceMatrix.clearUpdateRanges()
    obj.instanceMatrix.addUpdateRange(0, write * 16)
    obj.instanceColor!.clearUpdateRanges()
    obj.instanceColor!.addUpdateRange(0, write * 3)
    obj.visible = !!write
    obj.instanceMatrix.needsUpdate = obj.instanceColor!.needsUpdate = true
  }
  // Cut or felled: scale 0 in the snapshot the cull copies from (O(1), picked up by the next pass, nothing per frame)
  // i < 0 is a point dropped by a clearing and must not wrap to the last tree
  const hide = (i: number) => {
    if (i >= 0) {
      transforms.fill(0, i * 16, i * 16 + 3).fill(0, i * 16 + 4, i * 16 + 7).fill(0, i * 16 + 8, i * 16 + 11)
      dirty = true
    }
  }
  return Object.assign(cull, { hide })
}

// What the hero does to the plants (0.16): hero = where they stand (xyz, push radius w; w 0 = off), cuts = the last melee sweeps (x, z, clock time, on).
// Every foliage shader reads these two arrays by reference, so the per-frame cost is one Vector4 set.
export const CUTS = 12, CUT_LIFE = 40
export const touch = { hero: new T.Vector4(0, -999, 0, 0), cuts: Array.from({ length: CUTS }, () => new T.Vector4(0, 0, -99, 0)) }
let cutAt = 0
// Grass tufts whose root is within 1 m of the point vanish, then regrow over the last 10 s of CUT_LIFE
export const cutGrass = (x: number, z: number, time: number) => { touch.cuts[cutAt++ % CUTS].set(x, z, time, 1) }
export const touchUniforms = { uHero: { value: touch.hero }, uCuts: { value: touch.cuts } }
export const touchDecl = `uniform vec4 uHero; uniform vec4 uCuts[${CUTS}];\n`
// weight: a GLSL float expression, 0 at the root to 1 at the tip. Place after the wind so the push acts on the swayed vertex.
export const touchGlsl = (weight: string, clock: string, cut: boolean) => `
      if (uHero.w > 0.0) {
        vec3 wp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vec2 rel = wp.xz - uHero.xz;
        float dd = length(rel) + 0.001;
        float k = (1.0 - smoothstep(0.3, uHero.w, dd)) * (1.0 - smoothstep(1.2, 2.6, abs(wp.y - uHero.y - 0.6))) * (${weight});
        mat3 im = mat3(instanceMatrix);
        // world push (x, down, z) into the instance's own space: the instance is a yaw and a uniform scale
        transformed += transpose(im) * vec3(rel / dd * k * 0.62, -k * 0.28).xzy / max(dot(im[0], im[0]), 0.0001);
      }
      ${cut ? `{
        vec2 root = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
        float keep = 1.0;
        for (int c = 0; c < ${CUTS}; c++) {
          vec4 u = uCuts[c];
          float age = ${clock} - u.z;
          if (u.w > 0.0 && age >= 0.0 && age < ${CUT_LIFE}.0 && distance(root, u.xy) < 1.0) keep = min(keep, max(1.0 - smoothstep(0.0, 0.12, age), smoothstep(${CUT_LIFE - 10}.0, ${CUT_LIFE}.0, age)));
        }
        transformed *= keep;
      }` : ''}
`

// PBR foliage shader with hierarchical wind gusts & warm backlit subsurface leaf translucency
// bend: 0 none, 1 the hero pushes it aside, 2 also cut by melee (grass)
// near: metres of view depth inside which the plate is dithered away (tree plates: real trees stand in for them up close)
export function canopy(map: T.Texture, clock: T.IUniform<number>, speed: number, bend = 0, near?: T.IUniform<number>) {
  const material = new T.MeshStandardMaterial({
    map,
    side: T.DoubleSide,
    alphaTest: 0.37,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.0,
    envMapIntensity: 0.65,
  })
  // tree plates start their fade at the lens; the banana plates' starts farther out
  const wall = !!near && near.value < 2
  material.userData.wall = wall
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock
    shader.uniforms.strength = { value: speed }
    if (bend) Object.assign(shader.uniforms, touchUniforms)
    if (near) shader.uniforms.plateNear = near
    shader.vertexShader =
      'uniform float clock; uniform float strength;\n' + (bend ? touchDecl : '') +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 instPos = instanceMatrix[3].xyz;
      float gust = sin(clock * 0.85 + instPos.x * 0.09 + instPos.z * 0.07) * 0.65 + 0.35;
      float sway = clock * 1.48 + instPos.x * 0.8 + 1.15 * instPos.z + position.z * 1.05;
      float flutter = sin(clock * 5.2 + position.x * 6.4 + position.z * 5.1) * 0.22;
      float w = uv.y * uv.y * strength;
      transformed.x += (sin(sway) * (0.7 + 0.6 * gust) + flutter) * w;
      transformed.y += sin(sway * 1.42) * w * 0.58;
      transformed.z += cos(sway * 0.92) * w * 0.42;
    ` + (bend ? touchGlsl('uv.y * uv.y', 'clock', bend > 1) : '')
      // the lawn stands low round the hero: a fight and its beasts read over it
      + (bend > 1 ? 'if (uHero.w > 0.0) transformed.y *= mix(0.5, 1.0, smoothstep(2.0, 6.5, distance((modelMatrix * vec4(instPos, 1.0)).xz, uHero.xz)));' : ''),
      )
    // half the wall is mirrored, two in five show the crown alone (no trunk, another outline), and every plate sinks into shade low down
    if (wall) shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
      float pick = fract(sin(dot(instanceMatrix[3].xz, vec2(41.3, 289.1))) * 4375.85);
      if (fract(pick * 7.0) > 0.5) vMapUv.x = 1.0 - vMapUv.x;
      if (pick < 0.4) vMapUv.y = 0.3 + vMapUv.y * 0.7;`)
      .replace('#include <color_vertex>', '#include <color_vertex>\n      vColor.rgb *= mix(0.26, 1.14, smoothstep(0.1, 0.82, uv.y));')
    for (const chunk of ['lights_physical_fragment', 'normal_fragment_begin', 'lights_fragment_end']) if (!shader.fragmentShader.includes(`#include <${chunk}>`)) throw new Error('canopy: no ' + chunk)
    shader.fragmentShader = (near ? 'uniform float plateNear;\n' : '') + clearLens(shader.fragmentShader, near ? 'plateNear' : 1.58)
      // a card seen edge-on is all Fresnel: uncapped it mirrors the sky and turns white
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n      material.specularF90 = 0.12;')
      // a leaf keeps its soft normal on both faces: flipped, a rounded card went black seen from behind
      .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1.0 : -1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace(
        '#include <lights_fragment_end>',
        `
      #include <lights_fragment_end>
      // light coming through the leaves: a little everywhere, a golden flare looking against the sun
      float sssRim = pow(1.0 - max(0.0, abs(dot(normal, normalize(vViewPosition)))), 2.2);
      #if NUM_DIR_LIGHTS > 0
        float through = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction) * 0.5 + 0.5, 0.0, 1.0), 4.0);
        float leafSun = clamp(directionalLights[0].color.g / 2.6, 0.1, 1.0); // by night there is little to let through
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.18, 1.32, 0.48) * (0.09 + 0.2 * sssRim) * leafSun;
        reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * vec3(1.3, 1.22, 0.36) * through * (0.17 + 0.16 * sssRim);
      #endif
    `,
      )
  }
  material.customProgramCacheKey = () => `canopy31-${speed.toFixed(2)}-${bend}-${near ? 1 : 0}-${wall ? 1 : 0}`
  return material
}
