import * as T from "three";
import { ISLANDS, SKERRIES, WORLD_SIZE } from "./data";
import type { IslandDef } from "./types";

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise(x: number, z: number, seed = 7): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm(x: number, z: number, seed = 7, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

export function getPathFactor(x: number, z: number, isl: IslandDef): number {
  const vx = isl.x + isl.villageOffset.x;
  const vz = isl.z + isl.villageOffset.z;
  const dx = isl.x + isl.dockOffset.x;
  const dz = isl.z + isl.dockOffset.z;
  const sx = isl.x + isl.shrineOffset.x;
  const sz = isl.z + isl.shrineOffset.z;
  const stx = isl.x + isl.storageOffset.x;
  const stz = isl.z + isl.storageOffset.z;
  const d1 = distToSegment(x, z, vx, vz, dx, dz);
  const d2 = distToSegment(x, z, vx, vz, sx, sz);
  const d3 = distToSegment(x, z, vx, vz, stx, stz);
  const d = Math.min(d1, d2, d3);
  return 1 - smoothstep(2.4, 5.8, d);
}

export function getIslandHeight(x: number, z: number, isl: IslandDef): number {
  const lx = x - isl.x;
  const lz = z - isl.z;
  const rawDist = Math.hypot(lx, lz);
  if (rawDist > isl.radius * 1.48) return -14;

  const angle = Math.atan2(lz, lx);
  const warp =
    (fbm(lx * 0.014, lz * 0.014, isl.seed, 3) - 0.5) * 0.36 +
    Math.sin(angle * 3 + isl.seed) * 0.08 +
    Math.cos(angle * 5 - isl.seed * 0.7) * 0.05;
  const effR = isl.radius * (1 + warp);
  const r = rawDist / effR;

  // Base shelf + island dome
  const shelf = 1 - smoothstep(0.68, 1.32, r);
  const dome = Math.pow(clamp(1 - r, 0, 1), 1.42);
  let h = -12 + shelf * 13.4 + dome * isl.peakHeight * 0.62;

  // Organic ridge & hill detail
  const n1 = fbm(x * 0.022, z * 0.022, isl.seed + 5, 4);
  const n2 = fbm(x * 0.06, z * 0.06, isl.seed + 19, 3);
  const ridge = 1 - Math.abs(n1 * 2 - 1);
  h += (n1 - 0.45) * 9.5 * clamp(1 - r * 0.92, 0, 1);
  h += (n2 - 0.5) * 2.2 * clamp(1 - r * 1.05, 0, 1);

  // Biome sculpting
  if (isl.biome === "volcanic") {
    // Dramatic twin volcanic peak & sunken glowing caldera on Maruva's northeast flank
    const px = lx - 38;
    const pz = lz + 26;
    const pd = Math.hypot(px, pz);
    const cone = Math.max(0, 1 - pd / 86);
    h += Math.pow(cone, 1.35) * 44;
    // Crater rim dip
    if (pd < 24) {
      const crater = 1 - smoothstep(6, 24, pd);
      h -= crater * 14;
    }
    h += ridge * 8 * clamp(1 - r * 1.1, 0, 1);
  } else if (isl.biome === "highland") {
    // Terraced limestone cliffs
    const hill = clamp(1 - Math.hypot(lx - 26, lz + 34) / 92, 0, 1);
    h += hill * hill * 26 + ridge * 6 * hill;
    if (h > 8) h = lerp(h, Math.round(h / 4.5) * 4.5, 0.25);
  } else if (isl.biome === "atoll") {
    // Shallow sparkling turquoise lagoon inside Guaní
    const lg = Math.hypot(lx - 44, lz - 18);
    if (lg < 46) {
      const basin = 1 - smoothstep(14, 46, lg);
      h = lerp(h, -1.35, basin * 0.88);
    }
    // Gentle sandy flats
    h = h > 1.5 ? lerp(h, 2.8 + (h - 1.5) * 0.45, 0.55) : h;
  } else if (isl.biome === "rainforest") {
    const mound = clamp(1 - Math.hypot(lx + 46, lz + 40) / 88, 0, 1);
    h += mound * mound * 18 + ridge * 4.5 * mound;
  } else if (isl.biome === "fortress") {
    // Broad flat headland plateau for Fortaleza del Sol
    const fd = Math.hypot(lx - isl.villageOffset.x, lz - isl.villageOffset.z);
    if (fd < 58) {
      const flat = 1 - smoothstep(34, 58, fd);
      h = lerp(h, 5.2, flat * 0.92);
    }
  } else if (isl.biome === "palm_coast") {
    // Gentle scenic ridge behind Yara
    const back = clamp(1 - Math.hypot(lx + 54, lz + 34) / 86, 0, 1);
    h += back * back * 16;
  }

  // Flatten village plaza smoothly
  const vd = Math.hypot(lx - isl.villageOffset.x, lz - isl.villageOffset.z);
  const villageH = isl.biome === "fortress" ? 5.2 : isl.biome === "atoll" ? 2.6 : 4.2;
  if (vd < 42) {
    const vf = 1 - smoothstep(22, 42, vd);
    h = lerp(h, villageH, vf * 0.88);
  }

  // Flatten shrine terrace
  const sd = Math.hypot(lx - isl.shrineOffset.x, lz - isl.shrineOffset.z);
  const shrineH =
    isl.biome === "volcanic"
      ? 16.5
      : isl.biome === "highland"
        ? 14.5
        : isl.biome === "atoll"
          ? 2.8
          : isl.biome === "fortress"
            ? 5.8
            : 10.5;
  if (sd < 24) {
    const sf = 1 - smoothstep(11, 24, sd);
    h = lerp(h, shrineH, sf * 0.92);
  }

  // Smooth beach approach at dock
  const dd = Math.hypot(lx - isl.dockOffset.x, lz - isl.dockOffset.z);
  if (dd < 26) {
    const df = 1 - smoothstep(8, 26, dd);
    h = lerp(h, 0.45, df * 0.82);
  }

  // Slightly smooth along connecting paths
  const pf = getPathFactor(x, z, isl);
  if (pf > 0.01 && h > 0.2) {
    h = lerp(h, Math.max(0.6, h * 0.96), pf * 0.35);
  }

  return h;
}

export function getTerrainHeight(x: number, z: number): number {
  let best = -14;
  for (let i = 0; i < ISLANDS.length; i++) {
    const h = getIslandHeight(x, z, ISLANDS[i]);
    if (h > best) best = h;
  }
  for (let i = 0; i < SKERRIES.length; i++) {
    const s = SKERRIES[i];
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < s.r * 1.45) {
      const t = 1 - smoothstep(0.15, 1.25, d / s.r);
      const n = fbm(x * 0.08, z * 0.08, s.seed, 2);
      const sh = -10 + t * (s.h + 10) * (0.72 + n * 0.55);
      if (sh > best) best = sh;
    }
  }
  return best;
}

export function getTerrainNormal(x: number, z: number, out = new T.Vector3()): T.Vector3 {
  const e = 0.8;
  const hL = getTerrainHeight(x - e, z);
  const hR = getTerrainHeight(x + e, z);
  const hD = getTerrainHeight(x, z - e);
  const hU = getTerrainHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

export function getNearestIsland(x: number, z: number): { island: IslandDef | null; dist: number } {
  let best: IslandDef | null = null;
  let bestD = Infinity;
  for (const isl of ISLANDS) {
    const d = Math.hypot(x - isl.x, z - isl.z) - isl.radius;
    if (d < bestD) {
      bestD = d;
      best = isl;
    }
  }
  return { island: bestD < 55 ? best : null, dist: bestD };
}

export function buildBathymetryTexture(resolution = 512): T.DataTexture {
  const data = new Uint8Array(resolution * resolution * 4);
  for (let j = 0; j < resolution; j++) {
    const z = (j / (resolution - 1) - 0.5) * WORLD_SIZE;
    for (let i = 0; i < resolution; i++) {
      const x = (i / (resolution - 1) - 0.5) * WORLD_SIZE;
      const h = getTerrainHeight(x, z);
      // Map height [-14, +4] -> [0, 255], where 0 = deep, ~198 = shoreline (h=0)
      const norm = clamp((h + 14) / 18, 0, 1);
      const idx = (j * resolution + i) * 4;
      const v = Math.round(norm * 255);
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, resolution, resolution, T.RGBAFormat);
  tex.minFilter = T.LinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface TerrainTextures {
  sand: T.Texture;
  grass: T.Texture;
  rock: T.Texture;
  volcanic: T.Texture;
  stoneTemple: T.Texture;
  sandBump: T.Texture;
}

export function createTerrainMaterial(textures: TerrainTextures): T.MeshStandardMaterial {
  const mat = new T.MeshStandardMaterial({
    map: textures.sand,
    bumpMap: textures.sandBump,
    bumpScale: 0.22,
    roughness: 0.88,
    metalness: 0.02,
    vertexColors: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrass = { value: textures.grass };
    shader.uniforms.uRock = { value: textures.rock };
    shader.uniforms.uVolcanic = { value: textures.volcanic };
    shader.uniforms.uStone = { value: textures.stoneTemple };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aSplat;
        varying vec4 vSplat;
        varying vec3 vWorldPos;
        varying float vSlope;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSplat = aSplat;
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = wp.xyz;
        vSlope = clamp(1.0 - normal.y, 0.0, 1.0);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uGrass;
        uniform sampler2D uRock;
        uniform sampler2D uVolcanic;
        uniform sampler2D uStone;
        varying vec4 vSplat;
        varying vec3 vWorldPos;
        varying float vSlope;`
      )
      .replace(
        "#include <map_fragment>",
        `
        vec2 uvA = vWorldPos.xz * 0.14;
        vec2 uvB = vWorldPos.xz * 0.043;
        vec3 cSand = mix(texture2D(map, uvA).rgb, texture2D(map, uvB).rgb, 0.35);
        vec3 cGrass = mix(texture2D(uGrass, uvA * 0.92).rgb, texture2D(uGrass, uvB * 1.15).rgb, 0.38);
        vec3 cRock = mix(texture2D(uRock, uvA * 0.78).rgb, texture2D(uRock, uvB * 0.9).rgb, 0.4);
        vec3 cVolc = mix(texture2D(uVolcanic, uvA * 0.85).rgb, texture2D(uVolcanic, uvB).rgb, 0.35);
        vec3 cStone = texture2D(uStone, vWorldPos.xz * 0.22).rgb;

        // Subtle macro variation to defeat tiling
        float macro = sin(vWorldPos.x * 0.031) * cos(vWorldPos.z * 0.029) * 0.08 + 0.96;
        cGrass *= vec3(0.92, 1.04, 0.86) * macro;
        cSand *= vec3(1.06, 1.01, 0.92);

        // vSplat: x=grass, y=rock, z=volcanic, w=path/stone
        vec3 blended = cSand;
        blended = mix(blended, cGrass, clamp(vSplat.x, 0.0, 1.0));
        blended = mix(blended, cRock, clamp(vSplat.y, 0.0, 1.0));
        blended = mix(blended, cVolc, clamp(vSplat.z, 0.0, 1.0));
        blended = mix(blended, mix(cSand * vec3(0.82, 0.72, 0.58), cStone, 0.48), clamp(vSplat.w, 0.0, 1.0));

        // Wet shoreline darkening & sheen
        float wet = 1.0 - smoothstep(-0.2, 0.95, vWorldPos.y);
        blended *= mix(1.0, 0.62, wet);

        // Subtle underwater turquoise tint for seabed edges
        float sub = 1.0 - smoothstep(-4.5, -0.1, vWorldPos.y);
        blended = mix(blended, vec3(0.08, 0.42, 0.46), sub * 0.55);

        diffuseColor.rgb *= blended;
        `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        float wetR = 1.0 - smoothstep(-0.15, 0.85, vWorldPos.y);
        roughnessFactor = mix(roughnessFactor, 0.18, wetR);`
      );
  };
  return mat;
}

export function buildIslandMesh(
  isl: IslandDef,
  material: T.MeshStandardMaterial,
  segments = 112
): T.Mesh {
  const span = isl.radius * 2.95;
  const geo = new T.PlaneGeometry(span, span, segments, segments).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const splat = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const wx = pos.getX(i) + isl.x;
    const wz = pos.getZ(i) + isl.z;
    const wy = getIslandHeight(wx, wz, isl);
    pos.setXYZ(i, wx, wy, wz);
  }

  // Cull deep underwater triangles to keep GPU vertex/fragment load minimal for 160 FPS
  const idx = geo.index!;
  const kept: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    const b = idx.getX(i + 1);
    const c = idx.getX(i + 2);
    if (Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) > -5.5) {
      kept.push(a, b, c);
    }
  }
  geo.setIndex(kept);
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  for (let i = 0; i < count; i++) {
    const wx = pos.getX(i);
    const wy = pos.getY(i);
    const wz = pos.getZ(i);
    const ny = norm.getY(i);
    const slope = 1 - clamp(ny, 0, 1);

    const n = fbm(wx * 0.05, wz * 0.05, isl.seed + 91, 2);
    const grassW =
      smoothstep(1.35 + n * 0.6, 3.1 + n * 0.8, wy) * (1 - smoothstep(0.28, 0.56, slope));
    let rockW = smoothstep(0.24, 0.52, slope) + smoothstep(22, 34, wy) * 0.55;
    let volcW = 0;
    if (isl.biome === "volcanic") {
      const pd = Math.hypot(wx - (isl.x + 38), wz - (isl.z - 26));
      volcW = clamp(smoothstep(10, 26, wy) * 0.85 + (1 - smoothstep(30, 82, pd)) * 0.6, 0, 1);
      rockW *= 0.4;
    } else if (isl.biome === "fortress") {
      const fd = Math.hypot(wx - (isl.x + isl.villageOffset.x), wz - (isl.z + isl.villageOffset.z));
      if (fd < 38) {
        splat[i * 4 + 3] = Math.max(splat[i * 4 + 3], (1 - smoothstep(24, 38, fd)) * 0.85);
      }
    }
    const pathW = getPathFactor(wx, wz, isl) * smoothstep(0.4, 1.5, wy);
    const sd = Math.hypot(wx - (isl.x + isl.shrineOffset.x), wz - (isl.z + isl.shrineOffset.z));
    const shrineStone = (1 - smoothstep(9, 16, sd)) * 0.95;

    splat[i * 4 + 0] = clamp(grassW * (1 - pathW * 0.85), 0, 1);
    splat[i * 4 + 1] = clamp(rockW, 0, 1);
    splat[i * 4 + 2] = clamp(volcW, 0, 1);
    splat[i * 4 + 3] = clamp(Math.max(splat[i * 4 + 3], pathW, shrineStone), 0, 1);

    // Subtle baked AO + sunlit peak warmth
    const ao = clamp(0.72 + ny * 0.32 - slope * 0.18 + (n - 0.5) * 0.1, 0.52, 1.08);
    colors[i * 3 + 0] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }

  geo.setAttribute("color", new T.BufferAttribute(colors, 3));
  geo.setAttribute("aSplat", new T.BufferAttribute(splat, 4));
  const mesh = new T.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = `island_${isl.id}`;
  return mesh;
}

export function buildSkerriesMesh(material: T.MeshStandardMaterial): T.Group {
  const group = new T.Group();
  for (const s of SKERRIES) {
    const span = s.r * 2.9;
    const geo = new T.PlaneGeometry(span, span, 28, 28).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    const splat = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const wx = pos.getX(i) + s.x;
      const wz = pos.getZ(i) + s.z;
      const d = Math.hypot(wx - s.x, wz - s.z);
      const t = 1 - smoothstep(0.15, 1.25, d / s.r);
      const n = fbm(wx * 0.08, wz * 0.08, s.seed, 2);
      const wy = -10 + t * (s.h + 10) * (0.72 + n * 0.55);
      pos.setXYZ(i, wx, wy, wz);
    }
    const idx = geo.index!;
    const kept: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      if (Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) > -4.5) kept.push(a, b, c);
    }
    geo.setIndex(kept);
    geo.computeVertexNormals();
    const norm = geo.attributes.normal;
    for (let i = 0; i < count; i++) {
      const wy = pos.getY(i);
      const slope = 1 - clamp(norm.getY(i), 0, 1);
      splat[i * 4 + 0] = smoothstep(2.2, 5.5, wy) * (1 - smoothstep(0.22, 0.45, slope));
      splat[i * 4 + 1] = smoothstep(0.18, 0.42, slope) + 0.35;
      splat[i * 4 + 2] = 0;
      splat[i * 4 + 3] = 0;
      const ao = 0.78 + norm.getY(i) * 0.25;
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao;
      colors[i * 3 + 2] = ao;
    }
    geo.setAttribute("color", new T.BufferAttribute(colors, 3));
    geo.setAttribute("aSplat", new T.BufferAttribute(splat, 4));
    const m = new T.Mesh(geo, material);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}
