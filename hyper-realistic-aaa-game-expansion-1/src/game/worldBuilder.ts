import * as T from "three";
import { cloneArayaNode, type GameAssets } from "./assets";
import { ISLANDS } from "./data";
import {
  createBateyCourt,
  createFortress,
  createGrandCaney,
  createLootChest,
  createSeaSerpent,
  createShrineBeacon,
  createWaterfall,
} from "./meshes";
import { clamp, getPathFactor, getTerrainHeight, getTerrainNormal, makeRng, TAU } from "./terrain";

export interface WorldCollider {
  x: number;
  z: number;
  r: number;
}

export interface WorldChest {
  id: string;
  islandId: string;
  x: number;
  y: number;
  z: number;
  mesh: T.Group;
  looted: boolean;
  loot: Array<{ itemId: string; qty: number }>;
  gold: number;
  pearls: number;
}

export interface WorldShrine {
  islandId: string;
  name: string;
  x: number;
  y: number;
  z: number;
  beacon: T.Group;
  awakened: boolean;
}

export interface WorldVault {
  islandId: string;
  x: number;
  y: number;
  z: number;
  mesh: T.Group;
}

export interface WorldStall {
  islandId: string;
  x: number;
  y: number;
  z: number;
}

export interface WildlifeSystem {
  update: (time: number, dt: number, playerX: number, playerZ: number, night: number) => void;
}

export interface BuiltWorld {
  colliders: WorldCollider[];
  chests: WorldChest[];
  shrines: WorldShrine[];
  vaults: WorldVault[];
  stalls: WorldStall[];
  fireLights: T.PointLight[];
  banners: T.Object3D[];
  waterfall: T.Mesh | null;
  magmaMesh: T.Mesh | null;
  windUniform: { value: number };
  wildlife: WildlifeSystem;
}

function makeCrossCardGeo(w: number, h: number): T.BufferGeometry {
  const g1 = new T.PlaneGeometry(w, h);
  g1.translate(0, h / 2, 0);
  const g2 = g1.clone();
  g2.rotateY(Math.PI / 2);
  const g3 = g1.clone();
  g3.rotateY(Math.PI / 4);
  const pos = [
    ...Array.from(g1.attributes.position.array),
    ...Array.from(g2.attributes.position.array),
    ...Array.from(g3.attributes.position.array),
  ];
  const uv = [
    ...Array.from(g1.attributes.uv.array),
    ...Array.from(g2.attributes.uv.array),
    ...Array.from(g3.attributes.uv.array),
  ];
  const idx: number[] = [];
  for (let p = 0; p < 3; p++) {
    const o = p * 4;
    idx.push(o, o + 2, o + 1, o + 2, o + 3, o + 1);
  }
  const merged = new T.BufferGeometry();
  merged.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  merged.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  merged.setIndex(idx);
  merged.computeVertexNormals();
  return merged;
}

function makePalmTrunkGeo(): T.BufferGeometry {
  const curve = new T.CatmullRomCurve3([
    new T.Vector3(0, 0, 0),
    new T.Vector3(0.28, 2.8, 0.1),
    new T.Vector3(0.85, 6.2, 0.25),
    new T.Vector3(1.45, 9.6, 0.35),
  ]);
  const geo = new T.TubeGeometry(curve, 10, 0.26, 7, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = clamp(y / 9.6, 0, 1);
    const c = curve.getPoint(t);
    const taper = 1.25 - t * 0.65;
    pos.setX(i, c.x + (pos.getX(i) - c.x) * taper);
    pos.setZ(i, c.z + (pos.getZ(i) - c.z) * taper);
  }
  geo.computeVertexNormals();
  return geo;
}

function makePalmCrownGeo(): T.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const ang = (f / fronds) * TAU + (f % 2) * 0.18;
    const droop = 0.22 + (f % 3) * 0.22;
    const len = 3.8 + (f % 2) * 0.8;
    const w = 1.25;
    const segs = 4;
    const baseIdx = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = t * len;
      const y = Math.sin(t * Math.PI * 0.65) * 1.15 - t * t * len * droop;
      const hw = w * (1 - t * 0.55) * 0.5;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const px = cs * r;
      const pz = sn * r;
      positions.push(px - sn * hw, y, pz + cs * hw);
      positions.push(px + sn * hw, y, pz - cs * hw);
      uvs.push(0, 1 - t, 1, 1 - t);
      if (s < segs) {
        const o = baseIdx + s * 2;
        indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function buildWorldDetails(
  scene: T.Scene,
  assets: GameAssets,
  lootedIds: Set<string>,
  awakenedIds: Set<string>
): BuiltWorld {
  const colliders: WorldCollider[] = [];
  const chests: WorldChest[] = [];
  const shrines: WorldShrine[] = [];
  const vaults: WorldVault[] = [];
  const stalls: WorldStall[] = [];
  const fireLights: T.PointLight[] = [];
  const banners: T.Object3D[] = [];
  let waterfall: T.Mesh | null = null;
  let magmaMesh: T.Mesh | null = null;

  const place = (obj: T.Object3D, x: number, z: number, yaw = 0, scale = 1, yOffset = 0) => {
    const y = getTerrainHeight(x, z) + yOffset;
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    obj.scale.setScalar(scale);
    scene.add(obj);
    return y;
  };

  // Build each island's settlement, temple, pier, storage vault, props & chests
  for (const isl of ISLANDS) {
    const vx = isl.x + isl.villageOffset.x;
    const vz = isl.z + isl.villageOffset.z;
    const sx = isl.x + isl.shrineOffset.x;
    const sz = isl.z + isl.shrineOffset.z;
    const dx = isl.x + isl.dockOffset.x;
    const dz = isl.z + isl.dockOffset.z;
    const rng = makeRng(isl.seed * 7919);

    // Wooden pier from Tideborn GLB
    const pier = assets.tideborn.pier.clone(true);
    pier.position.set(dx, 0.25, dz);
    pier.rotation.y = isl.dockYaw;
    pier.scale.setScalar(1.35);
    scene.add(pier);

    // Shrine temple (alternate between Tideborn SunCourt and Araya Temple for richness)
    const temple =
      isl.biome === "rainforest" || isl.biome === "highland"
        ? cloneArayaNode(assets, "temple")
        : assets.tideborn.temple.clone(true);
    const ty = place(temple, sx, sz, rng() * 0.4 - 0.2, isl.biome === "volcanic" ? 1.25 : 1.05, -0.35);
    colliders.push({ x: sx, z: sz - 1.5, r: 2.2 });

    // Flanking carved columns / pillars
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const col = (k % 2 === 0 ? assets.tideborn.column : cloneArayaNode(assets, "pillar")).clone(true);
        const cx = sx + side * (6.2 + k * 0.8);
        const cz = sz + 10 + k * 4.8;
        place(col, cx, cz, side * 0.15, 1.05 - k * 0.08, -0.1);
        colliders.push({ x: cx, z: cz, r: 0.7 });
      }
    }

    // Glowing Shrine Beacon + Araya altar
    const altar = cloneArayaNode(assets, "altar");
    place(altar, sx, sz + 7.5, 0, 1.15, 0);
    const awakened = awakenedIds.has(isl.id);
    const beacon = createShrineBeacon(assets.textures.glow, awakened ? 0xfbbf24 : 0x2dd4bf);
    beacon.position.set(sx, getTerrainHeight(sx, sz + 7.5), sz + 7.5);
    scene.add(beacon);
    shrines.push({
      islandId: isl.id,
      name: isl.shrineName,
      x: sx,
      y: ty,
      z: sz + 7.5,
      beacon,
      awakened,
    });

    if (isl.biome === "fortress") {
      // Fortaleza del Sol stone citadel
      const fort = createFortress(assets);
      const fy = getTerrainHeight(vx, vz);
      fort.position.set(vx, fy, vz);
      scene.add(fort);
      fort.traverse((o) => {
        if (o.name === "fort_banner") banners.push(o);
      });
      // Corner tower colliders
      for (const s1 of [-1, 1]) {
        for (const s2 of [-1, 1]) {
          colliders.push({ x: vx + s1 * 28, z: vz + s2 * 28, r: 4.8 });
        }
      }
      colliders.push({ x: vx + 13, z: vz, r: 6.2 });
    } else {
      // Taíno Yucayeque (village) blending Araya + Tideborn bohíos
      const homeCount = isl.id === "yara" ? 7 : 5;
      for (let h = 0; h < homeCount; h++) {
        const ang = (h / homeCount) * TAU + 0.35;
        const dist = 16 + (h % 2) * 7.5 + rng() * 3;
        const hx = vx + Math.cos(ang) * dist;
        const hz = vz + Math.sin(ang) * dist;
        if (getTerrainHeight(hx, hz) < 1.2) continue;
        const hut = h % 2 === 0 ? assets.tideborn.bohio.clone(true) : cloneArayaNode(assets, "bohio");
        const sc = 0.92 + rng() * 0.28;
        place(hut, hx, hz, ang + Math.PI, sc, -0.35);
        colliders.push({ x: hx, z: hz, r: 3.1 * sc });

        // Authentic Araya clay pots near doorways
        if (h % 2 === 0) {
          const pots = cloneArayaNode(assets, "pots");
          place(pots, hx - Math.cos(ang) * 3.8, hz - Math.sin(ang) * 3.8, rng() * TAU, 1.0, 0);
        }
      }

      // Grand Caney & Batey court in Yara (capital) and Maruva
      if (isl.id === "yara") {
        const caney = createGrandCaney(assets);
        place(caney, vx - 2, vz - 12, 0.1, 1.05, -0.15);
        colliders.push({ x: vx - 2, z: vz - 12, r: 5.2 });

        const batey = createBateyCourt(assets);
        place(batey, vx + 30, vz + 22, 0.45, 0.95, 0);
      }

      // Weaver loom & harvest stall
      const stall = assets.tideborn.stall.clone(true);
      const stX = vx + 9;
      const stZ = vz + 6;
      const stY = place(stall, stX, stZ, -0.6, 1.05, -0.1);
      stalls.push({ islandId: isl.id, x: stX, y: stY, z: stZ });
      colliders.push({ x: stX, z: stZ, r: 1.8 });

      const weaver = cloneArayaNode(assets, "weaver");
      place(weaver, vx - 10, vz + 10, 0.8, 1.05, 0);

      // Pennant banner
      const pennant = cloneArayaNode(assets, "pennant");
      place(pennant, vx + 5, vz - 5, 0.2, 1.15, 0);
      banners.push(pennant);

      // Conuco raised agricultural mounds (yuca/cassava)
      const moundMat = new T.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.95 });
      const leafMat = new T.MeshStandardMaterial({ color: 0x3f8f3a, roughness: 0.75 });
      for (let m = 0; m < 6; m++) {
        const mx = vx - 26 + (m % 3) * 4.2;
        const mz = vz - 18 + Math.floor(m / 3) * 4.2;
        if (getTerrainHeight(mx, mz) < 1.8) continue;
        const mound = new T.Mesh(new T.CylinderGeometry(0.9, 1.45, 0.55, 8), moundMat);
        place(mound, mx, mz, 0, 1, 0.15);
        const sprout = new T.Mesh(new T.ConeGeometry(0.65, 1.25, 6), leafMat);
        place(sprout, mx, mz, rng() * TAU, 1, 0.85);
      }
    }

    // Central hearth fire + warm flickering light + braziers
    const fire = assets.tideborn.fire.clone(true);
    const fy = place(fire, vx, vz, 0, 1.2, -0.05);
    const fLight = new T.PointLight(0xff9442, 14, 24, 1.6);
    fLight.position.set(vx, fy + 1.8, vz);
    scene.add(fLight);
    fireLights.push(fLight);

    for (const s of [-1, 1]) {
      const br = cloneArayaNode(assets, "brazier");
      place(br, sx + s * 4.2, sz + 7.5, 0, 1.15, 0);
    }

    // Village Storage Vault Chest
    const vtx = isl.x + isl.storageOffset.x;
    const vtz = isl.z + isl.storageOffset.z;
    const vaultMesh = createLootChest(assets, true);
    const vty = place(vaultMesh, vtx, vtz, 0.4, 1.0, 0);
    vaults.push({ islandId: isl.id, x: vtx, y: vty, z: vtz, mesh: vaultMesh });

    // 3 Lootable treasure/supply chests per island
    const chestOffsets = [
      { ox: isl.shrineOffset.x + 11, oz: isl.shrineOffset.z - 6, rare: true },
      { ox: isl.dockOffset.x - 14, oz: isl.dockOffset.z + 12, rare: false },
      { ox: -isl.villageOffset.x * 0.7 - 28, oz: isl.villageOffset.z - 28, rare: true },
    ];
    chestOffsets.forEach((co, ci) => {
      const cx = isl.x + co.ox;
      const cz = isl.z + co.oz;
      const cy = getTerrainHeight(cx, cz);
      if (cy < 0.6) return;
      const id = `chest_${isl.id}_${ci}`;
      const mesh = createLootChest(assets, false);
      mesh.position.set(cx, cy, cz);
      mesh.rotation.y = rng() * TAU;
      const isLooted = lootedIds.has(id);
      if (isLooted) {
        const lid = mesh.getObjectByName("chest_lid");
        if (lid) lid.rotation.x = -1.1;
        const glow = mesh.getObjectByName("chest_glow");
        if (glow) glow.visible = false;
      }
      scene.add(mesh);
      chests.push({
        id,
        islandId: isl.id,
        x: cx,
        y: cy,
        z: cz,
        mesh,
        looted: isLooted,
        gold: co.rare ? 45 + Math.floor(rng() * 35) : 20 + Math.floor(rng() * 20),
        pearls: co.rare ? 2 + Math.floor(rng() * 3) : 1,
        loot: co.rare
          ? [
              { itemId: "obsidian_shard", qty: 2 },
              { itemId: isl.biome === "fortress" ? "toledo_steel" : "guanin_ingot", qty: 1 },
              { itemId: "yuca_tonic", qty: 1 },
            ]
          : [
              { itemId: "casabe_bread", qty: 2 },
              { itemId: "medicinal_herb", qty: 2 },
              { itemId: "obsidian_shard", qty: 1 },
            ],
      });
    });

    // Maruva volcanic caldera magma pool & cascading waterfall
    if (isl.biome === "volcanic") {
      const mx = isl.x + 38;
      const mz = isl.z - 26;
      const my = getTerrainHeight(mx, mz) + 0.6;
      magmaMesh = new T.Mesh(
        new T.CircleGeometry(15, 24).rotateX(-Math.PI / 2),
        new T.MeshStandardMaterial({
          color: 0xff4500,
          emissive: 0xff5a1f,
          emissiveIntensity: 2.2,
          roughness: 0.3,
        })
      );
      magmaMesh.position.set(mx, my, mz);
      scene.add(magmaMesh);
      const lavaLight = new T.PointLight(0xff5a1f, 32, 70, 1.4);
      lavaLight.position.set(mx, my + 8, mz);
      scene.add(lavaLight);
      fireLights.push(lavaLight);

      waterfall = createWaterfall(22, 6.2);
      waterfall.position.set(isl.x + 12, 16, isl.z + 24);
      waterfall.rotation.y = 0.35;
      scene.add(waterfall);
    }
  }

  // --- HIGH-FPS INSTANCED FOLIAGE & ROCKS ACROSS ALL 6 ISLANDS ---
  const palmMatrices: T.Matrix4[] = [];
  const crownMatrices: T.Matrix4[] = [];
  const treeMatrices: T.Matrix4[] = [];
  const bananaMatrices: T.Matrix4[] = [];
  const fernMatrices: T.Matrix4[] = [];
  const grassMatrices: T.Matrix4[] = [];
  const rockMatrices: T.Matrix4[] = [];
  const flowerMatrices: T.Matrix4[] = [];

  const dummy = new T.Object3D();
  const norm = new T.Vector3();

  for (const isl of ISLANDS) {
    const rng = makeRng(isl.seed * 31337);
    const vx = isl.x + isl.villageOffset.x;
    const vz = isl.z + isl.villageOffset.z;
    const sx = isl.x + isl.shrineOffset.x;
    const sz = isl.z + isl.shrineOffset.z;

    const clearOfStructures = (x: number, z: number, minV = 22) => {
      if (Math.hypot(x - vx, z - vz) < (isl.biome === "fortress" ? 36 : minV)) return false;
      if (Math.hypot(x - sx, z - sz) < 17) return false;
      if (getPathFactor(x, z, isl) > 0.25) return false;
      return true;
    };

    // Palms (curved trunk + 9-frond crown)
    const palmBudget = isl.biome === "fortress" ? 42 : isl.biome === "atoll" ? 110 : 96;
    let palmsPlaced = 0;
    for (let i = 0; i < palmBudget * 3 && palmsPlaced < palmBudget && palmMatrices.length < 950; i++) {
      const a = rng() * TAU;
      const r = Math.sqrt(rng()) * isl.radius * 0.96;
      const x = isl.x + Math.cos(a) * r;
      const z = isl.z + Math.sin(a) * r;
      const y = getTerrainHeight(x, z);
      if (y < 0.85 || y > 18) continue;
      getTerrainNormal(x, z, norm);
      if (norm.y < 0.72) continue;
      if (!clearOfStructures(x, z, 20)) continue;
      const sc = 0.82 + rng() * 0.62;
      const yaw = rng() * TAU;
      dummy.position.set(x, y - 0.2, z);
      dummy.rotation.set((rng() - 0.5) * 0.14, yaw, (rng() - 0.5) * 0.14);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      palmMatrices.push(dummy.matrix.clone());

      // Position crown at curved trunk tip (1.45, 9.6, 0.35)
      const tip = new T.Vector3(1.45, 9.5, 0.35).applyMatrix4(dummy.matrix);
      dummy.position.copy(tip);
      dummy.rotation.set(0, yaw + rng() * 0.5, 0);
      dummy.scale.setScalar(sc * (0.95 + rng() * 0.25));
      dummy.updateMatrix();
      crownMatrices.push(dummy.matrix.clone());
      palmsPlaced++;
    }

    // Broadleaf rainforest trees (cross-card alpha-cutout)
    const treeBudget = isl.biome === "rainforest" ? 135 : isl.biome === "volcanic" ? 80 : isl.biome === "atoll" ? 32 : 72;
    let treesPlaced = 0;
    for (let i = 0; i < treeBudget * 3 && treesPlaced < treeBudget; i++) {
      const a = rng() * TAU;
      const r = Math.sqrt(rng()) * isl.radius * 0.88;
      const x = isl.x + Math.cos(a) * r;
      const z = isl.z + Math.sin(a) * r;
      const y = getTerrainHeight(x, z);
      if (y < 2.6 || y > 28) continue;
      getTerrainNormal(x, z, norm);
      if (norm.y < 0.68 || !clearOfStructures(x, z, 23)) continue;
      dummy.position.set(x, y - 0.3, z);
      dummy.rotation.set(0, rng() * TAU, 0);
      dummy.scale.setScalar(0.85 + rng() * 0.85);
      dummy.updateMatrix();
      treeMatrices.push(dummy.matrix.clone());
      treesPlaced++;
    }

    // Banana, ferns, grass tufts, scarlet hibiscus flowers, coastal boulders
    for (let i = 0; i < 160; i++) {
      const a = rng() * TAU;
      const r = Math.sqrt(rng()) * isl.radius * 0.92;
      const x = isl.x + Math.cos(a) * r;
      const z = isl.z + Math.sin(a) * r;
      const y = getTerrainHeight(x, z);
      if (y < 1.6 || y > 26 || !clearOfStructures(x, z, 15)) continue;
      dummy.position.set(x, y - 0.08, z);
      dummy.rotation.set(0, rng() * TAU, 0);
      dummy.scale.setScalar(0.75 + rng() * 0.7);
      dummy.updateMatrix();
      if (i % 4 === 0) bananaMatrices.push(dummy.matrix.clone());
      else if (i % 4 === 1) fernMatrices.push(dummy.matrix.clone());
      else grassMatrices.push(dummy.matrix.clone());

      if (i % 7 === 0) {
        dummy.position.set(x + 0.6, y + 0.35, z - 0.4);
        dummy.scale.setScalar(0.55 + rng() * 0.45);
        dummy.updateMatrix();
        flowerMatrices.push(dummy.matrix.clone());
      }
    }

    for (let i = 0; i < 38; i++) {
      const a = rng() * TAU;
      const r = (0.35 + rng() * 0.72) * isl.radius;
      const x = isl.x + Math.cos(a) * r;
      const z = isl.z + Math.sin(a) * r;
      const y = getTerrainHeight(x, z);
      if (y < -0.6 || y > 35 || !clearOfStructures(x, z, 18)) continue;
      dummy.position.set(x, y - 0.25, z);
      dummy.rotation.set(rng() * 0.5, rng() * TAU, rng() * 0.5);
      dummy.scale.set(0.8 + rng() * 2.2, 0.6 + rng() * 1.6, 0.8 + rng() * 2.0);
      dummy.updateMatrix();
      rockMatrices.push(dummy.matrix.clone());
    }
  }

  const addInstanced = (
    geo: T.BufferGeometry,
    mat: T.Material,
    matrices: T.Matrix4[],
    castShadow = false
  ) => {
    if (matrices.length === 0) return;
    const im = new T.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = castShadow;
    im.receiveShadow = true;
    scene.add(im);
  };

  const windUniform = { value: 0 };
  const cutoutMat = (tex: T.Texture, color = 0xffffff, alphaTest = 0.42, sway = 0.18) => {
    const m = new T.MeshStandardMaterial({
      map: tex,
      color,
      alphaTest,
      side: T.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
    });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windUniform;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uWindTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
          float wPhase = instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
          float wAmp = clamp(abs(transformed.y) * 0.25 + length(transformed.xz) * 0.12, 0.0, 1.4) * ${sway.toFixed(2)};
          transformed.x += sin(uWindTime * 1.9 + wPhase + transformed.y * 0.4) * wAmp;
          transformed.z += cos(uWindTime * 1.5 + wPhase * 1.3) * wAmp * 0.7;
          #endif`
        );
    };
    return m;
  };

  addInstanced(makePalmTrunkGeo(), assets.materials.barkPalm, palmMatrices, true);
  addInstanced(makePalmCrownGeo(), cutoutMat(assets.textures.frond, 0xe8f5d8, 0.35), crownMatrices, true);
  addInstanced(makeCrossCardGeo(8.2, 9.6), cutoutMat(assets.textures.tree, 0xdcf0c8, 0.38), treeMatrices, true);
  addInstanced(makeCrossCardGeo(3.4, 3.6), cutoutMat(assets.textures.banana, 0xe2f4c4, 0.38), bananaMatrices, false);
  addInstanced(makeCrossCardGeo(2.2, 1.6), cutoutMat(assets.textures.fern, 0xd8f0c0, 0.38), fernMatrices, false);
  addInstanced(makeCrossCardGeo(1.7, 1.15), cutoutMat(assets.textures.grassTuft, 0xdcf2b8, 0.36), grassMatrices, false);
  addInstanced(
    new T.DodecahedronGeometry(0.95, 1),
    new T.MeshStandardMaterial({ map: assets.textures.rock, roughness: 0.88, metalness: 0.04 }),
    rockMatrices,
    true
  );
  addInstanced(
    new T.IcosahedronGeometry(0.38, 0),
    new T.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, emissiveIntensity: 0.25, roughness: 0.65 }),
    flowerMatrices,
    false
  );

  // --- LIVING WILDLIFE & MYTHIC SEA SERPENT ---
  const wildlife = createWildlife(scene, assets);

  return {
    colliders,
    chests,
    shrines,
    vaults,
    stalls,
    fireLights,
    banners,
    waterfall,
    magmaMesh,
    windUniform,
    wildlife,
  };
}

function createWildlife(scene: T.Scene, assets: GameAssets): WildlifeSystem {
  const rng = makeRng(4049);

  // Soaring scarlet macaws & pelicans (instanced)
  const wingGeo = new T.BufferGeometry();
  const v = [
    0, 0, 0, -0.7, 0.22, 0.15, -1.25, 0.08, -0.05,
    0, 0, 0, -0.7, 0.22, 0.15, 0, 0, -0.45,
    0, 0, 0, 0.7, 0.22, 0.15, 1.25, 0.08, -0.05,
    0, 0, 0, 0.7, 0.22, 0.15, 0, 0, -0.45,
  ];
  wingGeo.setAttribute("position", new T.Float32BufferAttribute(v, 3));
  wingGeo.computeVertexNormals();
  const birdCount = 46;
  const birdMesh = new T.InstancedMesh(
    wingGeo,
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    birdCount
  );
  const birdData = Array.from({ length: birdCount }, (_, i) => {
    const isl = ISLANDS[i % ISLANDS.length];
    const isMacaw = i % 3 === 0;
    birdMesh.setColorAt(i, new T.Color(isMacaw ? 0xef4444 : i % 3 === 1 ? 0xfbbf24 : 0x334155));
    return {
      cx: isl.x + (rng() - 0.5) * 80,
      cz: isl.z + (rng() - 0.5) * 80,
      r: 24 + rng() * 68,
      y: 18 + rng() * 32,
      ang: rng() * TAU,
      spd: 0.16 + rng() * 0.22,
      phase: rng() * TAU,
      sc: isMacaw ? 0.95 : 1.2,
    };
  });
  if (birdMesh.instanceColor) birdMesh.instanceColor.needsUpdate = true;
  scene.add(birdMesh);

  // Pink Caribbean flamingos wading in Guaní & Yara shallows
  const flamingoGroup = new T.Group();
  const flMat = new T.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.6 });
  const legMat = new T.MeshBasicMaterial({ color: 0xfda4af });
  const flamingos: Array<{ g: T.Group; phase: number; baseY: number }> = [];
  const flSpots = [
    { cx: 514, cz: -92, count: 9 },
    { cx: -146, cz: 258, count: 5 },
    { cx: -322, cz: -102, count: 5 },
  ];
  for (const sp of flSpots) {
    for (let i = 0; i < sp.count; i++) {
      const fx = sp.cx + (rng() - 0.5) * 28;
      const fz = sp.cz + (rng() - 0.5) * 28;
      const fy = Math.max(-0.2, getTerrainHeight(fx, fz));
      if (fy > 1.4) continue;
      const fg = new T.Group();
      const body = new T.Mesh(new T.SphereGeometry(0.32, 8, 8), flMat);
      body.scale.set(1.3, 0.85, 0.85);
      body.position.y = 0.95;
      const neck = new T.Mesh(new T.CylinderGeometry(0.06, 0.08, 0.72, 6), flMat);
      neck.position.set(0.32, 1.32, 0);
      neck.rotation.z = -0.35;
      const head = new T.Mesh(new T.SphereGeometry(0.11, 6, 6), flMat);
      head.position.set(0.48, 1.62, 0);
      const leg = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.95, 4), legMat);
      leg.position.y = 0.48;
      fg.add(body, neck, head, leg);
      fg.position.set(fx, fy, fz);
      fg.rotation.y = rng() * TAU;
      flamingoGroup.add(fg);
      flamingos.push({ g: fg, phase: rng() * TAU, baseY: fy });
    }
  }
  scene.add(flamingoGroup);

  // Leaping reef dolphins & gliding sea turtles
  const dolphinMat = new T.MeshStandardMaterial({ color: 0x64748b, roughness: 0.25, metalness: 0.2 });
  const dolphins = Array.from({ length: 10 }, (_, i) => {
    const dg = new T.Group();
    const b = new T.Mesh(new T.CapsuleGeometry(0.38, 1.6, 6, 10), dolphinMat);
    b.rotation.x = Math.PI / 2;
    const fin = new T.Mesh(new T.ConeGeometry(0.24, 0.62, 4), dolphinMat);
    fin.position.set(0, 0.48, -0.1);
    fin.rotation.x = -0.45;
    dg.add(b, fin);
    scene.add(dg);
    return {
      g: dg,
      cx: -60 + (i % 5) * 95,
      cz: 140 - Math.floor(i / 5) * 280,
      r: 36 + rng() * 28,
      ang: rng() * TAU,
      spd: 0.28 + rng() * 0.14,
      phase: rng() * TAU,
    };
  });

  const turtleMat = new T.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.55 });
  const turtles = Array.from({ length: 8 }, (_, i) => {
    const tg = new T.Group();
    const shell = new T.Mesh(new T.SphereGeometry(0.58, 8, 6), turtleMat);
    shell.scale.set(1.1, 0.45, 1.35);
    const head = new T.Mesh(new T.SphereGeometry(0.2, 6, 6), new T.MeshStandardMaterial({ color: 0x65a30d }));
    head.position.set(0, 0.05, 0.85);
    tg.add(shell, head);
    scene.add(tg);
    const isl = i < 4 ? ISLANDS[4] : ISLANDS[0];
    return {
      g: tg,
      cx: isl.x + (i % 2 === 0 ? 96 : -96),
      cz: isl.z + (i % 3) * 18,
      r: 14 + rng() * 14,
      ang: rng() * TAU,
      spd: 0.12 + rng() * 0.08,
    };
  });

  // Atabey's Great Sea Serpent patrolling the outer northern trench
  const serpent = createSeaSerpent();
  scene.add(serpent.group);

  // Glowing Cocuyo fireflies & Hupia ancestral wisps (Points cloud around player)
  const wispCount = 120;
  const wispPos = new Float32Array(wispCount * 3);
  const wispSeed = Array.from({ length: wispCount }, () => ({
    ox: (rng() - 0.5) * 90,
    oy: 0.8 + rng() * 6.5,
    oz: (rng() - 0.5) * 90,
    ph: rng() * TAU,
  }));
  const wispGeo = new T.BufferGeometry();
  wispGeo.setAttribute("position", new T.BufferAttribute(wispPos, 3));
  const wispMat = new T.PointsMaterial({
    map: assets.textures.glow,
    color: 0x99f6e4,
    size: 0.65,
    transparent: true,
    opacity: 0.35,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const wisps = new T.Points(wispGeo, wispMat);
  wisps.frustumCulled = false;
  scene.add(wisps);

  const dummy = new T.Object3D();

  return {
    update: (time, _dt, playerX, playerZ, night) => {
      // Birds
      for (let i = 0; i < birdCount; i++) {
        const b = birdData[i];
        const a = b.ang + time * b.spd;
        dummy.position.set(b.cx + Math.cos(a) * b.r, b.y + Math.sin(time * 1.4 + b.phase) * 2.2, b.cz + Math.sin(a) * b.r);
        dummy.rotation.set(0, -a, Math.sin(a) * 0.25);
        dummy.scale.set(b.sc, b.sc * (0.45 + Math.sin(time * 7.5 + b.phase) * 0.85), b.sc);
        dummy.updateMatrix();
        birdMesh.setMatrixAt(i, dummy.matrix);
      }
      birdMesh.instanceMatrix.needsUpdate = true;

      // Flamingos gentle bob
      for (const f of flamingos) {
        f.g.rotation.z = Math.sin(time * 1.6 + f.phase) * 0.06;
        f.g.position.y = f.baseY + Math.sin(time * 2.2 + f.phase) * 0.03;
      }

      // Dolphins leaping arcs
      for (const d of dolphins) {
        const a = d.ang + time * d.spd;
        const arc = Math.sin(time * 1.9 + d.phase);
        const y = arc > 0.2 ? (arc - 0.2) * 3.8 : -0.6;
        d.g.position.set(d.cx + Math.cos(a) * d.r, y, d.cz + Math.sin(a) * d.r);
        d.g.rotation.set(-Math.cos(time * 1.9 + d.phase) * 0.55, -a + Math.PI / 2, 0);
      }

      // Sea turtles gliding calmly
      for (const tu of turtles) {
        const a = tu.ang + time * tu.spd;
        tu.g.position.set(tu.cx + Math.cos(a) * tu.r, -0.15 + Math.sin(time * 1.5 + a) * 0.08, tu.cz + Math.sin(a) * tu.r);
        tu.g.rotation.y = -a + Math.PI / 2;
      }

      // Atabey's Great Sea Serpent undulating along outer northern arc
      const sBaseAng = time * 0.055;
      const sRadius = 560;
      for (let i = 0; i < serpent.segments.length; i++) {
        const a = sBaseAng - i * 0.012;
        const seg = serpent.segments[i];
        const wave = Math.sin(time * 2.1 - i * 0.55) * 3.4;
        seg.position.set(Math.cos(a) * sRadius, wave - 0.5, -240 + Math.sin(a) * (sRadius * 0.55));
        seg.rotation.y = -a;
      }

      // Cocuyo fireflies & Hupia wisps (brighter at golden hour/dusk/night)
      wispMat.opacity = 0.22 + night * 0.68;
      wispMat.color.setHex(night > 0.4 ? 0x5eead4 : 0xfef08a);
      const arr = wispGeo.attributes.position as T.BufferAttribute;
      for (let i = 0; i < wispCount; i++) {
        const w = wispSeed[i];
        arr.setXYZ(
          i,
          playerX + w.ox + Math.sin(time * 0.9 + w.ph) * 2.5,
          Math.max(1.0, getTerrainHeight(playerX + w.ox, playerZ + w.oz)) + w.oy + Math.cos(time * 1.3 + w.ph) * 0.9,
          playerZ + w.oz + Math.cos(time * 0.8 + w.ph) * 2.5
        );
      }
      arr.needsUpdate = true;
    },
  };
}
