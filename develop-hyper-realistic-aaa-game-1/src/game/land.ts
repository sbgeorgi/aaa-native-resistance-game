import { wildHeight, wildTerrain } from './wild-chart'
import * as T from 'three'
import { beach, clamp, elevation, local, mix, noise, smooth, towns, world, type Point } from './world'
import type { Textures } from './assets'

export const size = 204
const stride = size + 1
type Barrier = Point & { r: number }
export type Building = {
  kind: 'bohio' | 'pier' | 'stall' | 'temple' | 'column' | 'fire'
  u: number
  v: number
  h: number
  yaw: number
  scale: number
}

export class Island {
  readonly site: number
  readonly heights = new Float32Array(stride * stride)
  readonly ao = new Float32Array(stride * stride).fill(1)
  readonly structures: Building[] = []
  readonly barriers: Barrier[] = []
  private wallCells = new Map<number, Barrier[]>()
  readonly temple: number[]
  readonly dock: number
  constructor(site: number) {
    this.site = site
    const { temple, dock, homes, fire, stall } = towns[site]
    this.temple = temple
    this.dock = dock
    for (let i = 0; i < this.heights.length; i++) {
      this.heights[i] = elevation(site, (i % stride) - size / 2, Math.floor(i / stride) - size / 2)
    }
    const [tu, tv] = temple
    const add = (kind: Building['kind'], u: number, v: number, yaw = 0, scale = 1, h = this.bare(u, v)) => {
      this.structures.push({ kind, u, v, yaw, scale, h })
    }
    add('pier', 62, dock, 0, 1, 0)
    add('temple', tu, tv, 0, 1, 2.4)
    this.contact(tu, tv, 12, 0.46)
    for (const s of [-1, 1]) {
      for (const j of [-1, 1]) this.wall(tu + s * 2.814, tv + j * 2.8, 0.64)
      for (const j of [0, 1, 2]) {
        const u = tu + s * (4.5 + 0.53 * j),
          v = tv + 11 + j * 4.1
        const blocked =
          v > 39 ||
          homes.some(([x, z]) => Math.hypot(x - u, z - v) < 5) ||
          Math.hypot(u - stall[0], v - stall[1]) < 4
        if (!blocked) {
          const scale = 1 - j * 0.167
          add('column', u, v, s * 0.16, scale)
          this.contact(u, v, 2.45, 0.47)
          this.wall(u, v, 0.72 * scale)
        }
      }
    }
    this.wall(tu, tv - 1.15, 1.54)
    homes.forEach(([u, v, yaw, scale]) => {
      add('bohio', u, v, yaw, scale)
      this.contact(u, v, 6.66 * scale, 0.72)
      for (let i = 1; i <= 23; i++) {
        const a = (i / 24) * Math.PI * 2 + yaw
        this.wall(u + Math.sin(a) * scale * 3, v + Math.cos(a) * scale * 3, 0.205 * scale)
      }
    })
    add('fire', fire[0], fire[1])
    this.contact(fire[0], fire[1], 2.6, 0.84)
    this.wall(fire[0], fire[1], 0.65)
    add('stall', stall[0], stall[1], stall[2])
    this.contact(stall[0], stall[1], 3.7, 0.64)
    for (let j = -2; j <= 2; j++) {
      const a = stall[2]
      this.wall(
        stall[0] + Math.sin(a) + Math.cos(a) * 0.72 * j,
        stall[1] + Math.cos(a) - Math.sin(a) * 0.72 * j,
        0.46,
      )
    }
  }
  wall(u: number, v: number, r: number) {
    const wall = { ...world(this.site, u, v), r }
    this.barriers.push(wall)
    for (let x = Math.floor((wall.x - r - 1) / 8); x <= Math.floor((wall.x + r + 1) / 8); x++)
      for (let z = Math.floor((wall.z - r - 1) / 8); z <= Math.floor((wall.z + r + 1) / 8); z++) {
        const id = x + z * 2048
        if (!this.wallCells.has(id)) this.wallCells.set(id, [])
        this.wallCells.get(id)!.push(wall)
      }
  }
  nearbyWalls(x: number, z: number) {
    return this.wallCells.get(Math.floor(x / 8) + Math.floor(z / 8) * 2048) ?? []
  }
  contact(u: number, v: number, r: number, strength: number) {
    for (let y = Math.max(0, Math.floor(v + size / 2 - r)); y <= Math.min(size, v + size / 2 + r); y++) {
      for (let x = Math.max(0, Math.floor(u + size / 2 - r)); x <= Math.min(size, u + size / 2 + r); x++) {
        const f = smooth(1 - Math.hypot(x - size / 2 - u, y - size / 2 - v) / r)
        this.ao[y * stride + x] *= 1 - strength * f
      }
    }
  }
  // Physics and seafloor shading use the same heights as the tessellated ground.
  bare(u: number, v: number) {
    const x = u + size / 2,
      z = v + size / 2
    if (x < 0 || x >= size || z < 0 || z >= size) return -9
    const ix = Math.floor(x),
      iz = Math.floor(z),
      dx = x - ix,
      dz = z - iz
    const k = iz * stride + ix,
      h = this.heights
    return dx + dz < 1
      ? h[k] + dx * (h[k + 1] - h[k]) + dz * (h[k + stride] - h[k])
      : h[k + stride + 1] +
          (1 - dx) * (h[k + stride] - h[k + stride + 1]) +
          (1 - dz) * (h[k + 1] - h[k + stride + 1])
  }
  floor(p: Point) {
    if (Math.abs(p.x-towns[this.site].x)>102 || Math.abs(p.z-towns[this.site].z)>102) return wildHeight(p.x,p.z)
    const { x: u, z: v } = local(this.site, p)
    let h = this.bare(u, v)
    if (u >= 61.9 && u <= 78.2 && Math.abs(v - this.dock) < 1.63) h = Math.max(h, 0.79)
    const x = Math.abs(u - this.temple[0]),
      z = v - this.temple[1]
    if (x < 2.51 && z >= 3.96 && z < 12.05) {
      h = Math.max(h, 2.4 + clamp((12 - z) / 7.98) * 4.3 + (x > 2.05 ? 0.27 : 0))
    } else if (Math.max(x, Math.abs(z)) < 7.82) {
      const step = Math.min(5, 1 + Math.floor((7.82 - Math.max(x, Math.abs(z))) / 0.86))
      h = Math.max(h, 2.4 + 0.86 * step)
    }
    for (const structure of this.structures) {
      if (
        structure.kind === 'bohio' &&
        (u - structure.u) ** 2 + (v - structure.v) ** 2 < (structure.scale * 3.04) ** 2
      )
        h = structure.h + 0.108 * structure.scale
    }
    return h
  }
  path(u: number, v: number) {
    const [tu, tv] = this.temple
    const road = 40 + Math.sin(0.157 * v + this.site) * 3.9
    const a = Math.abs(u - road) + Math.max(0, Math.abs(v) - 24)
    const b = Math.abs(v - this.dock + 2.53 * Math.sin((u - 62) * 0.146)) + Math.max(0, 37 - u)
    const c = Math.abs(u - tu) + Math.max(0, Math.abs(v - tv - 12) - 9)
    return Math.min(a, b, c)
  }
  open(u: number, v: number, radius: number) {
    const [tu, tv] = this.temple
    if (Math.abs(u - tu) < 8 + radius && Math.abs(v - tv) < 8 + radius) return false
    if (
      u > 46 &&
      u < 66 &&
      Math.abs(v) < 31 &&
      u < 60 &&
      radius > 0.75 &&
      (this.site !== 0 || Math.abs(v) < 20)
    )
      return false
    if (this.site === 0 && Math.hypot(u - 54, v - 24) < radius + 3) return false
    if (this.path(u, v) < 1.51 + radius) return false
    return !this.structures.some((item) => {
      const w =
        item.kind === 'bohio'
          ? item.scale * 3.1
          : item.kind === 'stall'
            ? 1.98
            : item.kind === 'column'
              ? 0.59
              : 1.2
      return (item.u - u) ** 2 + (item.v - v) ** 2 < (radius + w) ** 2
    })
  }
  ground(textures: Textures) {
    const geometry = new T.PlaneGeometry(size, size, size, size).rotateX(-Math.PI / 2)
    const pos = geometry.getAttribute('position')
    const weights = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.heights[i])
    geometry.computeVertexNormals()
    const normals = geometry.getAttribute('normal')
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i)
      const rough = noise(x * 0.33, z * 0.33),
        depth = beach(this.site, x, z)
      let g = smooth((depth - 8.8 + rough * 3.55) / 5.8)
      g *= 0.064 + 0.935 * smooth((this.path(x, z) + rough * 1.3 - 1.65) / 2.18)
      const stone = smooth((0.829 - normals.getY(i) + 0.15 * rough) * 3.68)
      const shade = 0.76 + noise(x * 0.051, z * 0.051) * 0.31 + rough * 0.11
      weights.set([g, stone, this.ao[i] * shade], 3 * i)
    }
    geometry.setAttribute('biome', new T.BufferAttribute(weights, 3))
    const mat = new T.MeshLambertMaterial()
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.sandMap = { value: textures.sand }
      shader.uniforms.grassMap = { value: textures.grass }
      shader.uniforms.rockMap = { value: textures.rock }
      const varying = 'varying vec3 vGround; varying vec3 vBiome;\n'
      shader.vertexShader =
        varying +
        'attribute vec3 biome;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        vBiome = biome;
        vGround = position;
      `,
        )
      shader.fragmentShader =
        varying +
        'uniform sampler2D sandMap, grassMap, rockMap;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
        vec2 uvGround = vGround.xz;
        vec3 detail = texture2D(grassMap,uvGround*.293).rgb;
        float lush = smoothstep(.18,.82,vBiome.x+detail.r*.68-.065);
        vec3 moss = detail * vec3(1.29,1.77,.98) + vec3(.003,.007,.0);
        vec3 sand = texture2D(sandMap,uvGround*.163).rgb * vec3(.957,.921,.824);
        sand *= mix(vec3(.64,.562,.46),vec3(1.),smoothstep(.07,.435,vGround.y));
        vec3 crag = texture2D(rockMap,(uvGround + vGround.y*vec2(.269,.718))*.103).rgb;
        crag *= mix(vec3(.65,.74,.63),vec3(.72,.81,.78),smoothstep(0.,27.,vGround.y));
        diffuseColor.rgb = mix(mix(sand,moss,lush),crag*.91,vBiome.y) * vBiome.z;
      `,
        )
    }
    const mesh = new T.Mesh(geometry, mat)
    mesh.receiveShadow = true
    // Keep a continuous height field at the shore, but skip interior vertices
    // on distant islands instead of submitting the entire grid every frame.
    const reduced = (skip: number) => {
      const indices: number[] = []
      for (let j = 0; j < size; j += skip)
        for (let i = 0; i < size; i += skip) {
          const a = j * stride + i,
            b = a + stride * skip
          if (
            Math.max(this.heights[a], this.heights[b], this.heights[a + skip], this.heights[b + skip]) < -0.23
          )
            continue
          indices.push(a, b, a + skip, a + skip, b, b + skip)
        }
      return new T.Uint16BufferAttribute(indices, 1)
    }
    const levels = [reduced(1), reduced(2), reduced(4)]
    return { mesh, setDetail: (level: number) => geometry.setIndex(levels[level]) }
  }
}

export function closestIsland(lands: Island[], p: Point) {
  let index = 0,
    d = Infinity
  for (let i = 0; i < lands.length; i++) {
    const sq = (p.x - towns[i].x) ** 2 + (p.z - towns[i].z) ** 2
    if (sq < d) {
      index = i
      d = sq
    }
  }
  return lands[index]
}

export function moveOnLand(land: Island, p: Point, dx: number, dz: number, radius: number, air: number) {
  let x = p.x + dx,
    z = p.z + dz
  for (const o of land.nearbyWalls(x, z)) {
    const u = x - o.x,
      v = z - o.z,
      r = o.r + radius
    const d2 = u * u + v * v
    if (d2 < r * r && d2 > 0) {
      const d = r / Math.sqrt(d2)
      x = o.x + u * d
      z = o.z + v * d
    }
  }
  const step = (q: Point) => land.floor(q) <= air + 0.58 || land.floor(q) <= 0.85
  if (!step({ x, z })) {
    if (step({ x, z: p.z })) z = p.z
    else if (step({ x: p.x, z })) x = p.x
    else return
  }
  p.x = clamp(x, -1200, 1200)
  p.z = clamp(z, -1200, 1200)
}

export function seaDepth(lands: Island[]) {
  const n = 2560,
    data = new Uint8Array(n * n)
  for (const land of lands) {
    const loc = towns[land.site]
    const cx = Math.round(loc.x + n / 2),
      cz = Math.round(loc.z + n / 2)
    for (let z = cz - 98; z < cz + 98; z++)
      for (let x = cx - 98; x < cx + 98; x++) {
        const p = local(land.site, { x: x - n / 2, z: z - n / 2 })
        const h = land.bare(p.x, p.z)
        const d = Math.min(size / 2 - Math.abs(p.x), size / 2 - Math.abs(p.z))
        data[z * n + x] = clamp(mix(-9, h, smooth(d / 8)) / 10 + 0.8) * 255
      }
  }
  for (const island of wildTerrain) {
    const r=Math.ceil(island.r*1.4)
    for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
      const x=island.x+dx,z=island.z+dz,ix=x+n/2,iz=z+n/2
      if(ix<0||ix>=n||iz<0||iz>=n)continue
      const k=iz*n+ix;data[k]=Math.max(data[k],clamp(wildHeight(x,z)/10+.8)*255)
    }
  }
  const tex = new T.DataTexture(data, n, n, T.RedFormat)
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}
