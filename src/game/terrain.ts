import * as T from 'three'
import {
  bare,
  clamp,
  dist,
  groundGrid,
  islands,
  nearSite,
  noise,
  rand,
  road,
  smooth,
  type Point,
  type Site,
} from './world'
import { makeOcean, seabirds } from './sea'
import type { Textures } from './assets'

// Coast data shared with shaders. Rasterize only the bounding rectangles of the islands.
export function oceanDepth() {
  const size = 1400,
    data = new Uint8Array(size * size)
  for (const a of islands) {
    const { heights, rx, rz, w } = groundGrid(a)
    for (let j = -rz; j <= rz; j += 2)
      for (let i = -rx; i <= rx; i += 2) {
        const y = heights[(rz + j) * w + i + rx],
          k = Math.floor((a.z + j) / 2 + size / 2) * size + Math.floor((a.x + i) / 2 + size / 2)
        if (y > -8) data[k] = Math.max(data[k], Math.round(clamp(0.8 + 0.1 * y) * 255))
      }
  }
  const texture = new T.DataTexture(data, size, size, T.RedFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}
function landMaterial(textures: Textures, fast: boolean, clock: T.IUniform<number>) {
  const mat = fast
    ? new T.MeshLambertMaterial()
    : new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0 })
  mat.onBeforeCompile = (s) => {
    s.uniforms.currentClock = clock
    for (const [id, texture] of Object.entries({
      forest: textures.canopy,
      sandMap: textures.sand,
      grassMap: textures.grass,
      rockMap: textures.rock,
      sandN: textures['sand-normal'],
      rockN: textures['rock-normal'],
    }))
      s.uniforms[id] = { value: texture }
    const vary = 'varying vec3 gPos; varying vec4 biome; varying float vDepth;\n'
    s.vertexShader =
      vary +
      'attribute vec4 ecology;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
    gPos=position; biome=ecology;vDepth=length((modelViewMatrix*vec4(position,1.)).xyz);`,
      )
    s.fragmentShader =
      vary +
      'uniform float currentClock; uniform sampler2D forest,sandMap, grassMap, rockMap, sandN, rockN;\n' +
      s.fragmentShader.replace(
        '#include <map_fragment>',
        `
   vec2 uvG=gPos.xz;
   vec2 uvR=(uvG+gPos.y*vec2(.51,.732))*.102;
   vec3 detail=texture2D(grassMap,uvG*.236).rgb;
   float wet=smoothstep(.06,.64,gPos.y);
   float mixG=smoothstep(.18,.82,biome.x+detail.r*.7-.066);
   vec3 moss=(detail+vec3(.006,.012,.004))*vec3(.994,1.622,.88);
   vec3 sand=texture2D(sandMap,uvG*.143).rgb*vec3(.98,.921,.838);
   sand*=mix(vec3(.53,.51,.444),vec3(1.),wet);
   vec3 rock=texture2D(rockMap,uvR).rgb;
   float farCliffs=smoothstep(33.,127.,vDepth)*smoothstep(2.,6.,gPos.y);
   vec3 canopy=texture2D(forest,(gPos.xz+vec2(.47,-.06)*gPos.y)*.013,-1.1).rgb;
   vec3 jungle=canopy*vec3(1.16,1.22,1.36)+vec3(.005,.012,.008);
   moss=mix(moss,jungle,farCliffs);
   rock=mix(rock,rock*.47+jungle*.64,farCliffs);
   rock*=mix(vec3(.8,.88,.74),vec3(.69,.78,.71),smoothstep(.5,44.,gPos.y));
   float mixR=clamp((biome.y+max(0.,rock.g-.21)*biome.y)*(1.-farCliffs*.47),0.,1.);
   vec3 soil=mix(mix(sand,moss,mixG),rock,mixR);
   soil=mix(soil,rock*vec3(.285,.26,.262),biome.w);
   float t=currentClock*.89;
   float raysA=sin(uvG.x*1.56+t+sin(uvG.y*.86+t*.43)),raysB=cos(uvG.y*1.44-t*.89+cos(uvG.x*1.18+t*.36));
   float bands=pow(clamp(1.-abs(raysA+raysB*.84),0.,1.),5.);
   float submerged=(1.-smoothstep(-.88,-.09,gPos.y))*smoothstep(-13.,-1.1,gPos.y);
   vec3 aqua=vec3(.23,.64,.71);
   diffuseColor.rgb=soil*biome.z*(1.+submerged*.2)+submerged*aqua*(.052+.22*bands)*(1.-smoothstep(24.,58.,vDepth));`,
      )
    if (!fast)
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
   vec3 nrm=mix(texture2D(sandN,uvG*.143).xyz,texture2D(rockN,uvR).xyz,mixR)*2.-1.;
   vec3 change=vec3(-nrm.x,nrm.z-1.,nrm.y)*mix(.43,.77,mixR);
   normal=normalize(normal+mat3(viewMatrix)*change);`,
      )
  }
  mat.customProgramCacheKey = () => (fast ? 'islandLO' : 'islandPBR')
  return mat
}
function tile(a: Site, skip: number, mat: T.Material) {
  const { heights, rx, rz, w } = groundGrid(a),
    xs = Math.ceil((2 * rx) / skip),
    zs = Math.ceil((2 * rz) / skip)
  const geo = new T.PlaneGeometry(rx * 2, rz * 2, xs, zs).rotateX(-Math.PI / 2),
    pos = geo.getAttribute('position')
  const eco = new Float32Array(pos.count * 4)
  for (let k = 0; k < pos.count; k++) {
    const x = Math.round(pos.getX(k)),
      z = Math.round(pos.getZ(k)),
      i = (z + rz) * w + x + rx,
      y = heights[i]
    pos.setXYZ(k, x, y, z)
    const gravel = noise(x * 0.34 + a.id, z * 0.34),
      moss = noise(x * 0.053, z * 0.056),
      r = road(a, x, z)
    const grass =
      smooth(0.68, 2.65, y + gravel * 0.52) * (0.042 + 0.958 * smooth(1.21, 3.48, r + gravel * 1.32 - 0.6))
    const normal =
      2 / Math.sqrt(4 + (heights[i + 1] - heights[i - 1]) ** 2 + (heights[i + w] - heights[i - w]) ** 2)
    const rock =
      (smooth(0.89, 0.59, (normal || 1) - gravel * 0.102) + 0.17 * smooth(4, 20, y)) * smooth(0.34, 3.4, r)
    const ao = clamp(
      1 - (heights[i - 1] + heights[i + 1] + heights[i - w] + heights[i + w] - 4 * y || 0) * 0.25,
      0.6,
      1.03,
    )
    eco[4 * k] = grass
    eco[4 * k + 1] = rock
    eco[4 * k + 2] = (0.682 + moss * 0.282 + gravel * 0.098) * ao
    eco[4 * k + 3] = a.id === 6 ? smooth(3, 36, y) * 0.97 : 0
  }
  geo.setAttribute('ecology', new T.BufferAttribute(eco, 4))
  geo.computeVertexNormals()
  // Eliminate submerged triangles far from the coast. Swimming gets a finer ocean floor.
  const indices = geo.index!.array,
    visible = []
  for (let i = 0; i < indices.length; i += 3)
    if (pos.getY(indices[i]) > -13.8 || pos.getY(indices[i + 1]) > -13.8 || pos.getY(indices[i + 2]) > -13.8)
      visible.push(indices[i], indices[i + 1], indices[i + 2])
  geo.setIndex(visible)
  const mesh = new T.Mesh(geo, mat)
  mesh.position.set(a.x, 0, a.z)
  mesh.receiveShadow = true
  if (visible.length > 36000) {
    const buckets = new Map<number, { bounds: T.Box3; idx: number[] }>()
    for (let j = 0; j < visible.length; j += 3) {
      const p = visible[j],
        id = Math.floor(pos.getX(p) / 28) * 100 + Math.floor(pos.getZ(p) / 28)
      let bucket = buckets.get(id)
      if (!bucket) {
        bucket = { bounds: new T.Box3(), idx: [] }
        buckets.set(id, bucket)
      }
      for (let l = 0; l < 3; l++) {
        const n = visible[j + l]
        bucket.idx.push(n)
        const x = pos.getX(n) + a.x,
          y = pos.getY(n),
          z = pos.getZ(n) + a.z
        const { min, max } = bucket.bounds
        min.x = Math.min(x, min.x)
        min.y = Math.min(y, min.y)
        min.z = Math.min(z, min.z)
        max.x = Math.max(x, max.x)
        max.y = Math.max(y, max.y)
        max.z = Math.max(z, max.z)
      }
    }
    const chunks = Array.from(buckets.values()),
      front = new T.Frustum(),
      mat4 = new T.Matrix4()
    let signature = ''
    mesh.userData.clip = (cam: T.PerspectiveCamera) => {
      front.setFromProjectionMatrix(mat4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
      const shown = chunks.filter((k) => front.intersectsBox(k.bounds)),
        hash = shown.map((k) => k.idx[0]).join('/')
      if (hash === signature) return
      signature = hash
      let n = 0
      const idx = geo.index!
      for (const bin of shown) {
        idx.array.set(bin.idx, n)
        n += bin.idx.length
      }
      geo.setDrawRange(0, n)
      idx.clearUpdateRanges()
      idx.addUpdateRange(0, n)
      idx.needsUpdate = true
    }
  }
  return mesh
}
export function createTerrain(
  scene: T.Scene,
  textures: Textures,
  clock: T.IUniform<number>,
  sun: T.IUniform<T.Vector4>,
  tint: T.IUniform<T.Color>,
  wind: T.IUniform<number>,
  fast: boolean,
) {
  const keels = Array.from({ length: 4 }, () => new T.Vector4(3600, 3600, 0, 0))
  const depth = oceanDepth(),
    [surf, sky] = makeOcean(textures, depth, clock, keels, sun, tint, wind, fast)
  scene.add(surf, sky)
  const flock = seabirds(scene)
  const mat = landMaterial(textures, fast, clock)
  const crown = new T.PlaneGeometry(1.6, 1.26).translate(0, 0.432, 0),
    foliage = new T.MeshLambertMaterial({
      map: textures.tree,
      alphaTest: 0.38,
      color: 0x91aa88,
      side: T.DoubleSide,
    })
  const tiles = islands.map((site) => {
    const low = tile(site, site.id >= 26 ? 4 : site.id >= 8 ? 6 : 10, mat)
    scene.add(low)
    const rng = rand(site.id * 3913 + 7),
      trees = new T.InstancedMesh(crown, foliage, fast ? 380 : 1240),
      dummy = new T.Object3D()
    let n = 0
    for (let k = 0; k < trees.count; k++) {
      const x = site.x + (rng() - 0.5) * site.rx * 1.98,
        z = site.z + (rng() - 0.5) * site.rz * 1.98,
        h = bare({ x, z }, site)
      if (
        h < 2 ||
        (site.id === 6 && h > 46) ||
        (site.id < 8 && Math.abs(x - site.x) < 70 && z < site.z - site.rz + 69)
      )
        continue
      const scale = site.id >= 26 ? 4 : site.id >= 8 ? 6 : 10
      const { rx, rz } = groundGrid(site),
        du = (rx * 2) / Math.ceil((2 * rx) / scale),
        dv = (rz * 2) / Math.ceil((2 * rz) / scale)
      const dx = (x - site.x + rx) % du,
        dz = (z - site.z + rz) % dv
      const qx = x - dx,
        qz = z - dz,
        sample = (u: number, v: number) => bare({ x: qx + du * u, z: qz + dv * v }, site)
      const base =
        dx / du + dz / dv < 1
          ? sample(0, 0) +
            ((sample(1, 0) - sample(0, 0)) * dx) / du +
            ((sample(0, 1) - sample(0, 0)) * dz) / dv
          : sample(1, 1) +
            (sample(0, 1) - sample(1, 1)) * (1 - dx / du) +
            (sample(1, 0) - sample(1, 1)) * (1 - dz / dv)
      dummy.position.set(x, Math.min(h - 1, base - 1.14), z)
      dummy.scale.setScalar(4.7 + rng() * 6.2)
      dummy.rotation.y = 6.28 * rng()
      dummy.updateMatrix()
      trees.setMatrixAt(n++, dummy.matrix)
    }
    trees.count = n
    scene.add(trees)
    return { site, low, trees, high: null as T.Mesh | null }
  })
  return {
    keels,
    depth,
    sky,
    update(p: Point, night: boolean, cam: T.PerspectiveCamera) {
      const nearest = nearSite(p)
      for (const group of tiles) {
        const { site, low } = group,
          d = dist(p, site) - Math.max(site.rx, site.rz)
        const nearby = d < (site.id < 8 ? 112 : 78) || (nearest === site && d < 180)
        group.trees.visible = d > 23 && d < (fast ? 390 : 540)
        low.visible = !nearby && d < (fast ? 455 : 720)
        if (nearby && !group.high) {
          group.high = tile(site, site.id >= 8 || !fast ? 2 : 3, mat)
          scene.add(group.high)
        }
        if (group.high) {
          group.high.visible = nearby
          if (nearby) group.high.userData.clip?.(cam)
        }
      }
      flock(clock.value, night ? 4100 : p.x, p.z)
    },
  }
}
