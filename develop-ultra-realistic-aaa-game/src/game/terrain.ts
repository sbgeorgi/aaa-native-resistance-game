import * as T from "three";
import { type GameAssets, cloneArayaNode } from "./assets";
import {
  buildBarbacoaVault,
  buildCaney,
  buildCeibaTree,
  buildChest,
  buildConucoMound,
  buildFortress,
  buildWatchtower,
  buildZemiAltar,
} from "./procedural";
import {
  ISLANDS,
  SKERRIES,
  type IslandDef,
  clamp,
  getHeight,
  getSlope,
  isPath,
  islandPierPos,
  makeRng,
  smoothstep,
} from "./world";

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface ShrineNode {
  id: string;
  islandId: string;
  name: string;
  x: number;
  y: number;
  z: number;
  crystal: T.Mesh;
  beacon: T.Mesh;
}

export interface ChestNode {
  key: string;
  x: number;
  y: number;
  z: number;
  tier: "common" | "rare" | "mythic";
  lid: T.Group;
  opened: boolean;
}

export interface VaultNode {
  islandId: string;
  x: number;
  y: number;
  z: number;
}

export interface ForageNode {
  key: string;
  x: number;
  y: number;
  z: number;
  itemId: string;
  mesh: T.Group;
  collected: boolean;
}

export interface BuiltWorld {
  group: T.Group;
  colliders: Collider[];
  shrines: ShrineNode[];
  chests: ChestNode[];
  vaults: VaultNode[];
  forages: ForageNode[];
  fires: { x: number; y: number; z: number }[];
  windUniform: { value: number };
  lavaMesh: T.Mesh | null;
}

function createTerrainMaterial(assets: GameAssets, volcanic: boolean): T.MeshStandardMaterial {
  const mat = new T.MeshStandardMaterial({
    map: volcanic ? assets.textures.obsidian : assets.textures.sand,
    normalMap: volcanic ? assets.textures.obsidianNormal : assets.textures.sandNormal,
    normalScale: new T.Vector2(0.85, 0.85),
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.65,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrass = { value: assets.textures.grass };
    shader.uniforms.uRock = { value: volcanic ? assets.textures.obsidian : assets.textures.rock };
    shader.uniforms.uVolcanic = { value: volcanic ? 1.0 : 0.0 };
    shader.vertexShader =
      `varying float vWorldY;\n` +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;`
      );
    shader.fragmentShader =
      `uniform sampler2D uGrass;
       uniform sampler2D uRock;
       uniform float uVolcanic;
       varying float vWorldY;\n` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
          vec3 sandCol = diffuseColor.rgb * mix(vec3(1.04, 0.95, 0.82), vec3(0.55, 0.52, 0.5), uVolcanic);
          vec3 grassCol = texture2D(uGrass, vMapUv * 0.72).rgb * mix(vec3(0.95, 1.08, 0.86), vec3(0.45, 0.52, 0.36), uVolcanic);
          vec3 rockCol = texture2D(uRock, vMapUv * 0.68).rgb * mix(vec3(0.95, 0.92, 0.88), vec3(0.65, 0.62, 0.64), uVolcanic);
          float gMask = clamp(vColor.r, 0.0, 1.0);
          float rMask = clamp(vColor.g, 0.0, 1.0);
          float ao    = clamp(vColor.b, 0.25, 1.0);
          vec3 blended = mix(sandCol, grassCol, gMask);
          blended = mix(blended, rockCol, rMask);
          // Wet darkened shoreline sand
          float wet = 1.0 - smoothstep(-0.2, 1.15, vWorldY);
          blended *= mix(1.0, 0.58, wet);
          diffuseColor.rgb = blended * ao;
          `
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
           float wetR = 1.0 - smoothstep(-0.1, 1.05, vWorldY);
           roughnessFactor = mix(roughnessFactor, 0.14, wetR);`
        );
  };
  mat.customProgramCacheKey = () => (volcanic ? "terrain_volc_v1" : "terrain_trop_v1");
  return mat;
}

function buildIslandMesh(isl: IslandDef, mat: T.MeshStandardMaterial, segs: number): T.Mesh {
  const span = isl.radius * 2.85;
  const geo = new T.PlaneGeometry(span, span, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + isl.x;
    const wz = pos.getZ(i) + isl.z;
    const wy = getHeight(wx, wz);
    pos.setXYZ(i, wx, wy, wz);
    uv.setXY(i, wx * 0.14, wz * 0.14);
  }
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wy = pos.getY(i);
    const wz = pos.getZ(i);
    const ny = norm.getY(i);
    const slope = 1 - ny;
    const path = isPath(isl, wx, wz);

    let grass = smoothstep(1.65, 3.6, wy) * (1 - smoothstep(0.18, 0.42, slope)) * (1 - path * 0.92);
    if (isl.biome === "volcano") grass *= 1 - smoothstep(10, 22, wy);
    if (isl.biome === "fortress") grass *= 0.25;
    const rock = clamp(smoothstep(0.16, 0.38, slope) + (isl.biome === "volcano" ? smoothstep(12, 24, wy) * 0.85 : 0), 0, 1);
    const ao = clamp(0.72 + ny * 0.28 - (path * 0.08), 0.45, 1.0);
    colors[i * 3] = grass;
    colors[i * 3 + 1] = rock;
    colors[i * 3 + 2] = ao;
  }
  geo.setAttribute("color", new T.BufferAttribute(colors, 3));

  // Cull deep underwater triangles for high FPS
  const idx = geo.index!;
  const kept: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    const b = idx.getX(i + 1);
    const c = idx.getX(i + 2);
    if (Math.max(pos.getY(a), pos.getY(b), pos.getY(c)) > -4.8) kept.push(a, b, c);
  }
  geo.setIndex(kept);

  const mesh = new T.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function buildSkerryMesh(sx: number, sz: number, sr: number, mat: T.MeshStandardMaterial): T.Mesh {
  const span = sr * 3.1;
  const geo = new T.PlaneGeometry(span, span, 22, 22);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + sx;
    const wz = pos.getZ(i) + sz;
    const wy = getHeight(wx, wz);
    pos.setXYZ(i, wx, wy, wz);
    uv.setXY(i, wx * 0.16, wz * 0.16);
  }
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const wy = pos.getY(i);
    const slope = 1 - norm.getY(i);
    colors[i * 3] = smoothstep(2.0, 4.2, wy) * (1 - smoothstep(0.18, 0.36, slope));
    colors[i * 3 + 1] = smoothstep(0.14, 0.35, slope);
    colors[i * 3 + 2] = 0.9;
  }
  geo.setAttribute("color", new T.BufferAttribute(colors, 3));
  const mesh = new T.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Build a curved swaying palm trunk + multi-frond crown for instancing. */
function makePalmTrunkGeo(): T.BufferGeometry {
  const geo = new T.CylinderGeometry(0.14, 0.34, 8.5, 7, 6);
  geo.translate(0, 4.25, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = y / 8.5;
    p.setX(i, p.getX(i) + t * t * 1.45);
  }
  geo.computeVertexNormals();
  return geo;
}

function makePalmCrownGeo(): T.BufferGeometry {
  const frondCount = 7;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vOff = 0;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const segs = 4;
    const len = 3.9 + (f % 2) * 0.5;
    const w = 0.95;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = t * len;
      const droop = Math.sin(t * Math.PI * 0.72) * 1.25 - t * t * 1.85;
      const hw = w * (1 - t * 0.55) * (s === 0 ? 0.35 : 1);
      const px = 1.45 + ca * dist;
      const pz = sa * dist;
      const py = 8.4 + droop;
      positions.push(px - sa * hw, py, pz + ca * hw);
      uvs.push(0, t);
      positions.push(px + sa * hw, py, pz - ca * hw);
      uvs.push(1, t);
    }
    for (let s = 0; s < segs; s++) {
      const a = vOff + s * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    vOff += (segs + 1) * 2;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeCrossCardGeo(w: number, h: number): T.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let c = 0; c < 2; c++) {
    const a = c * (Math.PI / 2);
    const dx = Math.cos(a) * (w * 0.5);
    const dz = Math.sin(a) * (w * 0.5);
    const base = c * 4;
    pos.push(-dx, 0, -dz, dx, 0, dz, -dx, h, -dz, dx, h, dz);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildArchipelago(scene: T.Scene, assets: GameAssets, lightweight: boolean): BuiltWorld {
  const group = new T.Group();
  const colliders: Collider[] = [];
  const shrines: ShrineNode[] = [];
  const chests: ChestNode[] = [];
  const vaults: VaultNode[] = [];
  const forages: ForageNode[] = [];
  const fires: { x: number; y: number; z: number }[] = [];
  const windUniform = { value: 0 };
  let lavaMesh: T.Mesh | null = null;

  const tropMat = createTerrainMaterial(assets, false);
  const volcMat = createTerrainMaterial(assets, true);

  // Subtle sandy seafloor plane for shallow transparency depth
  const seabed = new T.Mesh(
    new T.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x052836 })
  );
  seabed.position.y = -11.5;
  group.add(seabed);

  const segs = lightweight ? 56 : 96;
  for (const isl of ISLANDS) {
    group.add(buildIslandMesh(isl, isl.biome === "volcano" ? volcMat : tropMat, segs));
  }
  for (const sk of SKERRIES) {
    group.add(buildSkerryMesh(sk.x, sk.z, sk.r, tropMat));
  }

  // Helper to place a mesh cleanly at terrain height
  const place = (obj: T.Object3D, x: number, z: number, yaw = 0, scale = 1, yOffset = 0, colR = 0) => {
    const y = getHeight(x, z) + yOffset;
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    obj.scale.setScalar(scale);
    group.add(obj);
    if (colR > 0) colliders.push({ x, z, r: colR * scale });
    return y;
  };

  // Populate each island's architecture, districts, shrines, vaults, chests, and forages
  for (const isl of ISLANDS) {
    const rng = makeRng(isl.seed * 97);
    const px = isl.x + isl.plazaOffset.x;
    const pz = isl.z + isl.plazaOffset.z;
    const sx = isl.x + isl.shrineOffset.x;
    const sz = isl.z + isl.shrineOffset.z;

    // 1. Harbor Pier(s)
    const pier = islandPierPos(isl);
    const pierObj = assets.tideborn.pier.clone(true);
    pierObj.position.set(pier.x, 0.15, pier.z);
    pierObj.rotation.y = -isl.harborAngle + Math.PI * 0.5;
    pierObj.scale.setScalar(1.25);
    group.add(pierObj);

    if (isl.biome === "capital" || isl.biome === "tropical") {
      // Second pier for bustling GTA-scale harbor
      const a2 = isl.harborAngle + 0.24;
      const p2x = isl.x + Math.cos(a2) * isl.radius * 0.78;
      const p2z = isl.z + Math.sin(a2) * isl.radius * 0.78;
      const pier2 = cloneArayaNode(assets, "pier");
      pier2.position.set(p2x, 0.12, p2z);
      pier2.rotation.y = -a2 + Math.PI * 0.5;
      pier2.scale.setScalar(1.2);
      group.add(pier2);
    }

    // 2. Shrine / Temple on ridge
    if (isl.biome !== "fortress" && isl.biome !== "volcano") {
      const temple =
        isl.biome === "capital" || isl.biome === "highland"
          ? assets.tideborn.temple.clone(true)
          : cloneArayaNode(assets, "temple");
      place(temple, sx, sz, -isl.harborAngle, isl.biome === "capital" ? 1.25 : 1.05, -0.35, 0);
      // Flanking carved columns / monoliths
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const col = i % 2 === 0 ? assets.tideborn.column.clone(true) : cloneArayaNode(assets, "pillar");
        place(col, sx + Math.cos(a) * 10.5, sz + Math.sin(a) * 10.5, a, 1.05, -0.2, 0.7);
      }
    }

    const altar = buildZemiAltar(assets, false);
    const altarX = isl.biome === "volcano" ? isl.x + 28 : sx + (isl.biome === "fortress" ? 0 : 0);
    const altarZ = isl.biome === "volcano" ? isl.z - 6 : sz + (isl.biome === "fortress" ? 8 : 0);
    const altarY = place(altar.group, altarX, altarZ, 0, 1.0, 0, 1.8);
    // Tall ethereal beacon shown in Spirit Vision (or faintly always for navigation)
    const beacon = new T.Mesh(
      new T.CylinderGeometry(0.18, 0.55, 42, 8, 1, true),
      new T.MeshBasicMaterial({
        color: 0x2dd4bf,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
      })
    );
    beacon.position.set(altarX, altarY + 21, altarZ);
    group.add(beacon);
    shrines.push({
      id: `shrine_${isl.id}`,
      islandId: isl.id,
      name: isl.shrineName,
      x: altarX,
      y: altarY,
      z: altarZ,
      crystal: altar.crystal,
      beacon,
    });

    // 3. Biome-specific settlement
    if (isl.biome === "fortress") {
      const fort = buildFortress(assets);
      const fy = getHeight(isl.x, isl.z);
      fort.group.position.set(isl.x, fy, isl.z);
      group.add(fort.group);
      for (const c of fort.colliders) colliders.push({ x: isl.x + c.x, z: isl.z + c.z, r: c.r });
      // Courtyard braziers
      for (const [bx, bz] of [
        [-12, 18],
        [12, 18],
        [-12, -8],
        [12, -8],
      ]) {
        const br = cloneArayaNode(assets, "brazier");
        const by = place(br, isl.x + bx, isl.z + bz, 0, 1.2, 0.1, 0.6);
        fires.push({ x: isl.x + bx, y: by + 0.6, z: isl.z + bz });
      }
    } else if (isl.biome === "volcano") {
      // Glowing molten lava pool in the summit caldera!
      const lx = isl.x + isl.peakOffset.x;
      const lz = isl.z + isl.peakOffset.z;
      const ly = getHeight(lx, lz) + 1.8;
      lavaMesh = new T.Mesh(
        new T.CircleGeometry(15, 24).rotateX(-Math.PI / 2),
        new T.MeshBasicMaterial({ color: 0xff5a1f })
      );
      lavaMesh.position.set(lx, ly, lz);
      group.add(lavaMesh);
      fires.push({ x: lx, y: ly + 1, z: lz });
      // Obsidian monolith ring near landing shrine
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spire = new T.Mesh(new T.ConeGeometry(1.1, 6 + rng() * 5, 5), assets.materials.obsidian);
        place(spire, altarX + Math.cos(a) * 14, altarZ + Math.sin(a) * 14, rng() * 6, 1, 2.2, 1.0);
      }
    } else {
      // Indigenous Taíno-inspired settlement!
      // Ceremonial Batey stone ring in the plaza
      const bateyR = isl.biome === "capital" ? 13.5 : 8.2;
      const ringCount = isl.biome === "capital" ? 14 : 8;
      for (let i = 0; i < ringCount; i++) {
        const a = (i / ringCount) * Math.PI * 2;
        // Leave openings for main avenue
        if (Math.abs(Math.sin(a - isl.harborAngle)) < 0.25) continue;
        const stone = new T.Mesh(new T.BoxGeometry(1.1, 1.6 + (i % 2) * 0.45, 0.45), assets.materials.carvedZemi);
        place(stone, px + Math.cos(a) * bateyR, pz + Math.sin(a) * bateyR, -a + Math.PI / 2, 1, 0.65, 0.55);
      }

      // Central plaza campfire
      const fire = assets.tideborn.fire.clone(true);
      const fy = place(fire, px, pz, 0, 1.15, 0, 0.8);
      fires.push({ x: px, y: fy, z: pz });

      // Grand Cacique's Caney (on capital & highland)
      if (isl.biome === "capital") {
        const caney = buildCaney(assets);
        place(caney, px - 18, pz + 16, 0.72, 1.0, -0.1, 5.2);
        // Sacred giant Ceiba tree anchoring the capital
        const ceiba = buildCeibaTree(assets);
        place(ceiba, px + 24, pz + 18, 0.4, 1.05, -0.3, 2.2);
        // Twin watchtowers overlooking the bay
        place(buildWatchtower(assets), px + 34, pz - 18, 0.3, 1, -0.1, 1.6);
        place(buildWatchtower(assets), px - 8, pz - 38, -0.4, 1, -0.1, 1.6);
      }

      // Barbacoa Storage Vault in every friendly village!
      const vx = px + Math.cos(isl.harborAngle + 1.4) * (bateyR + 5.5);
      const vz = pz + Math.sin(isl.harborAngle + 1.4) * (bateyR + 5.5);
      const vy = place(buildBarbacoaVault(assets), vx, vz, -isl.harborAngle, 1, -0.05, 1.8);
      vaults.push({ islandId: isl.id, x: vx, y: vy, z: vz });

      // Market stalls, weaver looms & pottery clusters (combining BOTH games' props!)
      const stallCount = isl.biome === "capital" ? 5 : 2;
      for (let i = 0; i < stallCount; i++) {
        const a = isl.harborAngle - 0.9 + i * 0.42;
        const dist = bateyR + 5.2 + (i % 2) * 3.5;
        const mx = px + Math.cos(a) * dist;
        const mz = pz + Math.sin(a) * dist;
        if (getHeight(mx, mz) < 1.5) continue;
        const stall = i % 2 === 0 ? assets.tideborn.stall.clone(true) : cloneArayaNode(assets, "weaver");
        place(stall, mx, mz, -a, 1.0, -0.05, 1.6);
        const pots = cloneArayaNode(assets, "pots");
        place(pots, mx + 2.2, mz + 1.1, rng() * 6, 1.0, 0, 0.4);
      }

      // Clustered Bohío neighborhoods (24 in Aroa-Yara capital, 9–11 in other towns)
      const homeTarget = isl.biome === "capital" ? 24 : 10;
      let placedHomes = 0;
      for (let attempt = 0; attempt < homeTarget * 6 && placedHomes < homeTarget; attempt++) {
        const ring = placedHomes < homeTarget * 0.45 ? bateyR + 11 + rng() * 10 : bateyR + 22 + rng() * 22;
        const a = rng() * Math.PI * 2;
        const hx = px + Math.cos(a) * ring;
        const hz = pz + Math.sin(a) * ring;
        const hh = getHeight(hx, hz);
        if (hh < 1.8 || hh > 7.8) continue;
        if (getSlope(hx, hz).steep > 0.34) continue;
        if (isPath(isl, hx, hz) > 0.45) continue;
        if (Math.hypot(hx - sx, hz - sz) < 15) continue;
        if (colliders.some((c) => Math.hypot(c.x - hx, c.z - hz) < c.r + 4.4)) continue;
        const useAraya = placedHomes % 2 === 0;
        const bohio = useAraya ? cloneArayaNode(assets, "bohio") : assets.tideborn.bohio.clone(true);
        const sc = 0.88 + rng() * 0.38;
        place(bohio, hx, hz, rng() * Math.PI * 2, sc, -0.15, 2.9);
        // Occasional warm brazier outside doorway
        if (placedHomes % 4 === 0) {
          const br = cloneArayaNode(assets, "brazier");
          const by = place(br, hx + 3.4, hz + 1.2, 0, 0.9, 0, 0.35);
          fires.push({ x: hx + 3.4, y: by + 0.5, z: hz + 1.2 });
        }
        placedHomes++;
      }

      // Conuco raised yuca garden plots (also serve as forageables!)
      const farmCount = isl.biome === "capital" || isl.biome === "cliff" ? 7 : 4;
      for (let i = 0; i < farmCount; i++) {
        const a = isl.harborAngle + 2.3 + (i - farmCount / 2) * 0.22;
        const d = bateyR + 18 + (i % 3) * 4.5;
        const fx = px + Math.cos(a) * d;
        const fz = pz + Math.sin(a) * d;
        if (getHeight(fx, fz) < 1.9) continue;
        const mound = buildConucoMound();
        const my = place(mound, fx, fz, rng() * 6, 1, -0.05, 0);
        const itemPool = ["yuca_root", "guava", "cohoba_leaf", "coconut"];
        forages.push({
          key: `forage_${isl.id}_${i}`,
          x: fx,
          y: my,
          z: fz,
          itemId: itemPool[i % itemPool.length],
          mesh: mound,
          collected: false,
        });
      }
    }

    // 4. Treasure chests on each island (2–3 per island)
    const chestSpots = [
      { a: isl.harborAngle + 1.9, r: isl.radius * 0.52, tier: "common" as const },
      { a: isl.harborAngle - 2.1, r: isl.radius * 0.58, tier: "rare" as const },
      {
        a: isl.harborAngle + 3.05,
        r: isl.radius * 0.35,
        tier: isl.biome === "fortress" || isl.biome === "volcano" ? ("mythic" as const) : ("rare" as const),
      },
    ];
    chestSpots.forEach((cs, idx) => {
      const cx = isl.x + Math.cos(cs.a) * cs.r;
      const cz = isl.z + Math.sin(cs.a) * cs.r;
      if (getHeight(cx, cz) < 1.0) return;
      const ch = buildChest(assets);
      const cy = place(ch.group, cx, cz, rng() * 6, 1, 0, 0.7);
      chests.push({ key: `chest_${isl.id}_${idx}`, x: cx, y: cy, z: cz, tier: cs.tier, lid: ch.lid, opened: false });
    });
  }

  // Secret chests on outer skerries!
  SKERRIES.forEach((sk, i) => {
    if (!sk.hasChest) return;
    const ch = buildChest(assets);
    const cy = place(ch.group, sk.x, sk.z, i * 1.1, 1.05, 0, 0.7);
    chests.push({ key: `chest_skerry_${i}`, x: sk.x, y: cy, z: sk.z, tier: "rare", lid: ch.lid, opened: false });
  });

  // 5. High-density INSTANCED vegetation & boulders (single draw call per layer = blazing 160 FPS!)
  const palmMatrices: T.Matrix4[] = [];
  const bananaMatrices: T.Matrix4[] = [];
  const fernMatrices: T.Matrix4[] = [];
  const grassMatrices: T.Matrix4[] = [];
  const rockMatrices: T.Matrix4[] = [];
  const dummy = new T.Object3D();
  const rng = makeRng(4242);

  const densityScale = lightweight ? 0.45 : 1.0;

  for (const isl of ISLANDS) {
    const tries = Math.round((isl.biome === "capital" ? 420 : isl.biome === "volcano" ? 180 : 320) * densityScale);
    for (let i = 0; i < tries; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * isl.radius * 0.94;
      const x = isl.x + Math.cos(a) * r;
      const z = isl.z + Math.sin(a) * r;
      const y = getHeight(x, z);
      if (y < 0.75) continue;
      if (isPath(isl, x, z) > 0.35) continue;
      if (isl.biome === "fortress" && Math.hypot(x - isl.x, z - isl.z) < 46) continue;
      if (colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 2.2)) continue;
      const sl = getSlope(x, z).steep;

      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);

      if (sl > 0.42 || (isl.biome === "volcano" && y > 9)) {
        const sc = 0.8 + rng() * 2.4;
        dummy.scale.set(sc * 1.2, sc * 0.85, sc);
        dummy.updateMatrix();
        rockMatrices.push(dummy.matrix.clone());
      } else if (isl.biome !== "volcano" && rng() < 0.28 && y < 16) {
        const sc = 0.82 + rng() * 0.62;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        palmMatrices.push(dummy.matrix.clone());
      } else if (isl.biome !== "volcano" && rng() < 0.26 && y > 2.2) {
        const sc = 0.9 + rng() * 0.8;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        bananaMatrices.push(dummy.matrix.clone());
      } else if (rng() < 0.42 && y > 2.0) {
        const sc = 0.8 + rng() * 0.9;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        fernMatrices.push(dummy.matrix.clone());
      } else if (y > 2.1 && isl.biome !== "volcano") {
        const sc = 0.85 + rng() * 0.95;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        grassMatrices.push(dummy.matrix.clone());
      }
    }
  }

  // Skerry palms & rocks for gorgeous ocean silhouettes
  for (const sk of SKERRIES) {
    for (let i = 0; i < 6; i++) {
      const a = rng() * Math.PI * 2;
      const r = 3 + rng() * sk.r * 0.55;
      const x = sk.x + Math.cos(a) * r;
      const z = sk.z + Math.sin(a) * r;
      const y = getHeight(x, z);
      if (y < 1.2) continue;
      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, rng() * 6.28, 0);
      dummy.scale.setScalar(0.85 + rng() * 0.45);
      dummy.updateMatrix();
      palmMatrices.push(dummy.matrix.clone());
    }
  }

  const addWind = (mat: T.MeshStandardMaterial, amp: number) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = windUniform;
      shader.vertexShader =
        `uniform float uWind;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           float sway = max(0.0, position.y) * ${amp.toFixed(4)};
           float wPhase = 0.0;
           #ifdef USE_INSTANCING
             wPhase = instanceMatrix[3][0] * 0.25 + instanceMatrix[3][2] * 0.19;
           #endif
           transformed.x += sin(uWind * 1.45 + wPhase + position.y * 0.4) * sway;
           transformed.z += cos(uWind * 1.15 + wPhase) * sway * 0.7;`
        );
    };
    mat.customProgramCacheKey = () => `wind_${amp}`;
  };

  const makeInstanced = (geo: T.BufferGeometry, mat: T.Material, mats: T.Matrix4[], shadow = false) => {
    if (mats.length === 0) return;
    const im = new T.InstancedMesh(geo, mat, mats.length);
    for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = shadow && !lightweight;
    im.receiveShadow = true;
    group.add(im);
  };

  const trunkMat = new T.MeshStandardMaterial({
    map: assets.textures.timber,
    color: 0x9c7f62,
    roughness: 0.88,
  });
  addWind(trunkMat, 0.032);
  const crownMat = new T.MeshStandardMaterial({
    map: assets.textures.frond,
    color: 0x7bc156,
    alphaTest: 0.35,
    side: T.DoubleSide,
    roughness: 0.72,
  });
  addWind(crownMat, 0.048);
  makeInstanced(makePalmTrunkGeo(), trunkMat, palmMatrices, true);
  makeInstanced(makePalmCrownGeo(), crownMat, palmMatrices, true);

  const bananaMat = new T.MeshStandardMaterial({
    map: assets.textures.banana,
    alphaTest: 0.38,
    side: T.DoubleSide,
    roughness: 0.78,
  });
  addWind(bananaMat, 0.055);
  makeInstanced(makeCrossCardGeo(3.2, 3.6), bananaMat, bananaMatrices, false);

  const fernMat = new T.MeshStandardMaterial({
    map: assets.textures.fern,
    alphaTest: 0.38,
    side: T.DoubleSide,
    roughness: 0.82,
  });
  addWind(fernMat, 0.06);
  makeInstanced(makeCrossCardGeo(1.9, 1.4), fernMat, fernMatrices, false);

  const tuftMat = new T.MeshStandardMaterial({
    map: assets.textures.grassTuft,
    alphaTest: 0.35,
    side: T.DoubleSide,
    roughness: 0.86,
  });
  addWind(tuftMat, 0.09);
  makeInstanced(makeCrossCardGeo(1.4, 0.95), tuftMat, grassMatrices, false);

  const rockMat = new T.MeshStandardMaterial({
    map: assets.textures.rock,
    normalMap: assets.textures.rockNormal,
    roughness: 0.86,
  });
  makeInstanced(new T.DodecahedronGeometry(1.15, 0), rockMat, rockMatrices, true);

  scene.add(group);
  return { group, colliders, shrines, chests, vaults, forages, fires, windUniform, lavaMesh };
}
