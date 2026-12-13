import * as T from "three";
import type { WeaponId } from "@/lib/catalog";
import type { GameAssets } from "./assets";

/** Build a crisp, detailed 3D handheld weapon attached to an actor's right hand. */
export function buildWeaponMesh(id: WeaponId, assets: GameAssets): T.Group {
  const g = new T.Group();
  const wood = assets.materials.timber;
  const gold = assets.materials.gold;
  const iron = assets.materials.iron;
  const flint = new T.MeshStandardMaterial({ color: 0x525866, roughness: 0.35, metalness: 0.35 });
  const jade = new T.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x0d9488,
    emissiveIntensity: 1.4,
    roughness: 0.18,
    metalness: 0.2,
  });

  if (id === "tidecall") {
    const shaft = new T.Mesh(new T.CylinderGeometry(0.028, 0.036, 1.85, 8), wood);
    shaft.position.y = 0.45;
    const collar = new T.Mesh(new T.TorusGeometry(0.055, 0.016, 8, 14), gold);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.28;
    const crystal = new T.Mesh(new T.OctahedronGeometry(0.11, 0), jade);
    crystal.scale.set(0.75, 1.65, 0.75);
    crystal.position.y = 1.48;
    const ring = new T.Mesh(new T.TorusGeometry(0.13, 0.012, 8, 16), gold);
    ring.position.y = 1.44;
    g.add(shaft, collar, crystal, ring);
  } else if (id === "macana") {
    const grip = new T.Mesh(new T.CylinderGeometry(0.03, 0.035, 0.45, 8), wood);
    grip.position.y = 0.05;
    const blade = new T.Mesh(new T.BoxGeometry(0.16, 0.92, 0.045), wood);
    blade.position.y = 0.68;
    const band = new T.Mesh(new T.BoxGeometry(0.18, 0.06, 0.06), gold);
    band.position.y = 0.28;
    g.add(grip, blade, band);
    for (let i = 0; i < 4; i++) {
      for (const s of [-1, 1]) {
        const tooth = new T.Mesh(new T.ConeGeometry(0.032, 0.09, 4), flint);
        tooth.rotation.z = -s * Math.PI / 2;
        tooth.position.set(s * 0.1, 0.42 + i * 0.18, 0);
        g.add(tooth);
      }
    }
  } else if (id === "azagaya") {
    const shaft = new T.Mesh(new T.CylinderGeometry(0.022, 0.026, 2.25, 8), wood);
    shaft.position.y = 0.65;
    const tip = new T.Mesh(new T.ConeGeometry(0.055, 0.28, 5), flint);
    tip.position.y = 1.88;
    const wrap = new T.Mesh(new T.CylinderGeometry(0.034, 0.034, 0.14, 8), assets.materials.crimsonCloth);
    wrap.position.y = 1.66;
    g.add(shaft, tip, wrap);
  } else if (id === "bow") {
    const curve = new T.CatmullRomCurve3([
      new T.Vector3(0, -0.62, -0.14),
      new T.Vector3(0, -0.25, 0.06),
      new T.Vector3(0, 0, 0.09),
      new T.Vector3(0, 0.25, 0.06),
      new T.Vector3(0, 0.62, -0.14),
    ]);
    const arc = new T.Mesh(new T.TubeGeometry(curve, 16, 0.024, 6, false), wood);
    const str = new T.Mesh(
      new T.CylinderGeometry(0.004, 0.004, 1.24, 4),
      new T.MeshBasicMaterial({ color: 0xf5ead6 })
    );
    str.position.set(0, 0, -0.14);
    const wrap = new T.Mesh(new T.CylinderGeometry(0.032, 0.032, 0.16, 8), gold);
    wrap.position.set(0, 0, 0.09);
    g.add(arc, str, wrap);
    g.rotation.y = Math.PI / 2;
  } else if (id === "dagger") {
    const hilt = new T.Mesh(new T.CylinderGeometry(0.024, 0.028, 0.2, 7), wood);
    const guard = new T.Mesh(new T.BoxGeometry(0.14, 0.025, 0.04), gold);
    guard.position.y = 0.1;
    const blade = new T.Mesh(new T.ConeGeometry(0.05, 0.38, 4), flint);
    blade.scale.set(1.1, 1, 0.35);
    blade.position.y = 0.3;
    g.add(hilt, guard, blade);
  } else if (id === "cutlass") {
    const hilt = new T.Mesh(new T.CylinderGeometry(0.024, 0.028, 0.22, 8), wood);
    const cup = new T.Mesh(new T.SphereGeometry(0.08, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), gold);
    cup.rotation.x = Math.PI;
    cup.position.y = 0.12;
    const steel = new T.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.94 });
    const blade = new T.Mesh(new T.BoxGeometry(0.055, 0.98, 0.014), steel);
    blade.position.set(0, 0.62, 0.02);
    blade.rotation.x = 0.06;
    g.add(hilt, cup, blade);
  } else if (id === "arquebus") {
    const stock = new T.Mesh(new T.BoxGeometry(0.075, 0.95, 0.1), wood);
    stock.position.y = 0.22;
    const barrel = new T.Mesh(new T.CylinderGeometry(0.026, 0.032, 1.35, 10), iron);
    barrel.position.set(0, 0.55, 0.045);
    const muzzle = new T.Mesh(new T.CylinderGeometry(0.044, 0.026, 0.12, 10), gold);
    muzzle.position.set(0, 1.22, 0.045);
    g.add(stock, barrel, muzzle);
    g.rotation.x = 0.35;
  }

  g.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = true;
  });
  return g;
}

/** Grand Cacique's Caney — ceremonial rectangular hall with soaring palm-thatch roof. */
export function buildCaney(assets: GameAssets): T.Group {
  const g = new T.Group();
  const { timber, thatch, carvedZemi, gold } = assets.materials;
  const plinth = new T.Mesh(new T.BoxGeometry(13.5, 0.9, 9.2), carvedZemi);
  plinth.position.y = 0.45;
  g.add(plinth);
  // Hardwood colonnade
  for (let ix = -2; ix <= 2; ix++) {
    for (const sz of [-1, 1]) {
      const post = new T.Mesh(new T.CylinderGeometry(0.22, 0.28, 4.4, 8), timber);
      post.position.set(ix * 2.8, 3.0, sz * 3.8);
      g.add(post);
    }
  }
  // Woven back/side wall slats
  const back = new T.Mesh(new T.BoxGeometry(11.6, 3.2, 0.25), timber);
  back.position.set(0, 2.5, -3.7);
  g.add(back);
  // Steep hipped thatch roof
  const roof = new T.Mesh(new T.ConeGeometry(10.6, 6.2, 4), thatch);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.18, 1, 0.86);
  roof.position.y = 8.1;
  g.add(roof);
  // Golden guanín crest finials
  for (const sx of [-2.2, 2.2]) {
    const fin = new T.Mesh(new T.OctahedronGeometry(0.38, 0), gold);
    fin.position.set(sx, 11.2, 0);
    g.add(fin);
  }
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

/** Elevated Barbacoa Storehouse — the persistent shared storage vault. */
export function buildBarbacoaVault(assets: GameAssets): T.Group {
  const g = new T.Group();
  const { timber, thatch, gold } = assets.materials;
  for (const sx of [-1.4, 1.4]) {
    for (const sz of [-1.1, 1.1]) {
      const leg = new T.Mesh(new T.CylinderGeometry(0.14, 0.17, 2.6, 7), timber);
      leg.position.set(sx, 1.3, sz);
      g.add(leg);
    }
  }
  const deck = new T.Mesh(new T.BoxGeometry(3.4, 0.22, 2.7), timber);
  deck.position.y = 1.05;
  const roof = new T.Mesh(new T.ConeGeometry(2.9, 1.65, 4), thatch);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 3.25;
  // Ornate bound vault chest on deck
  const chest = new T.Mesh(new T.BoxGeometry(1.45, 0.85, 0.9), timber);
  chest.position.set(0, 1.58, 0);
  const lid = new T.Mesh(new T.CylinderGeometry(0.45, 0.45, 1.48, 10, 1, false, 0, Math.PI), timber);
  lid.rotation.z = Math.PI / 2;
  lid.position.set(0, 2.0, 0);
  const clasp = new T.Mesh(new T.BoxGeometry(0.24, 0.28, 0.12), gold);
  clasp.position.set(0, 1.72, 0.48);
  g.add(deck, roof, chest, lid, clasp);
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

/** Timber coastal watchtower. */
export function buildWatchtower(assets: GameAssets): T.Group {
  const g = new T.Group();
  const { timber, thatch } = assets.materials;
  for (const sx of [-1.4, 1.4]) {
    for (const sz of [-1.4, 1.4]) {
      const leg = new T.Mesh(new T.CylinderGeometry(0.16, 0.24, 7.6, 7), timber);
      leg.position.set(sx * 0.9, 3.8, sz * 0.9);
      leg.rotation.z = sx * 0.04;
      leg.rotation.x = -sz * 0.04;
      g.add(leg);
    }
  }
  const plat = new T.Mesh(new T.BoxGeometry(3.4, 0.28, 3.4), timber);
  plat.position.y = 6.9;
  const roof = new T.Mesh(new T.ConeGeometry(2.9, 2.1, 6), thatch);
  roof.position.y = 9.4;
  g.add(plat, roof);
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

/** Sacred giant Ceiba mother-tree with buttress roots and sweeping emerald canopy. */
export function buildCeibaTree(assets: GameAssets): T.Group {
  const g = new T.Group();
  const bark = new T.MeshStandardMaterial({
    map: assets.textures.timber,
    color: 0x6f5a44,
    roughness: 0.9,
  });
  const trunk = new T.Mesh(new T.CylinderGeometry(1.15, 2.1, 13, 10), bark);
  trunk.position.y = 6.5;
  g.add(trunk);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const root = new T.Mesh(new T.ConeGeometry(0.95, 4.8, 5), bark);
    root.position.set(Math.cos(a) * 1.65, 1.8, Math.sin(a) * 1.65);
    root.rotation.z = Math.cos(a) * 0.35;
    root.rotation.x = -Math.sin(a) * 0.35;
    g.add(root);
  }
  const leafMat = new T.MeshStandardMaterial({
    color: 0x2f6f3b,
    roughness: 0.78,
    map: assets.textures.leaves,
  });
  const clusters: [number, number, number, number][] = [
    [0, 14.5, 0, 6.2],
    [-4.8, 12.8, 2.2, 4.4],
    [4.6, 13.0, -1.8, 4.6],
    [1.8, 13.4, 4.5, 4.2],
    [-2.4, 12.6, -4.4, 4.3],
    [0, 17.2, 0, 4.0],
  ];
  for (const [cx, cy, cz, r] of clusters) {
    const c = new T.Mesh(new T.DodecahedronGeometry(r, 1), leafMat);
    c.scale.set(1.15, 0.62, 1.15);
    c.position.set(cx, cy, cz);
    g.add(c);
  }
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

/** Three-pointed carved Zemí trigonolito shrine altar. */
export function buildZemiAltar(assets: GameAssets, awakened: boolean): { group: T.Group; crystal: T.Mesh } {
  const g = new T.Group();
  const { carvedZemi, gold } = assets.materials;
  const base = new T.Mesh(new T.CylinderGeometry(2.3, 2.8, 0.75, 8), carvedZemi);
  base.position.y = 0.38;
  const step = new T.Mesh(new T.CylinderGeometry(1.5, 1.9, 0.65, 8), carvedZemi);
  step.position.y = 1.05;
  // Iconic three-pointed trigonolito silhouette
  const stone = new T.Mesh(new T.ConeGeometry(1.05, 1.9, 3), carvedZemi);
  stone.position.y = 2.25;
  stone.scale.set(1.25, 1, 0.68);
  const ring = new T.Mesh(new T.TorusGeometry(1.45, 0.07, 8, 24), gold);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.45;
  const cMat = new T.MeshStandardMaterial({
    color: awakened ? 0x2dd4bf : 0xf59e0b,
    emissive: awakened ? 0x14b8a6 : 0xb45309,
    emissiveIntensity: awakened ? 2.1 : 0.85,
    roughness: 0.15,
    metalness: 0.25,
  });
  const crystal = new T.Mesh(new T.OctahedronGeometry(0.42, 0), cMat);
  crystal.position.y = 3.85;
  crystal.scale.set(0.75, 1.45, 0.75);
  g.add(base, step, stone, ring, crystal);
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return { group: g, crystal };
}

/** Treasure chest with hinged lid that opens when looted. */
export function buildChest(assets: GameAssets): { group: T.Group; lid: T.Group } {
  const g = new T.Group();
  const { timber, gold } = assets.materials;
  const box = new T.Mesh(new T.BoxGeometry(1.2, 0.65, 0.78), timber);
  box.position.y = 0.325;
  const bandL = new T.Mesh(new T.BoxGeometry(0.1, 0.68, 0.82), gold);
  bandL.position.set(-0.38, 0.34, 0);
  const bandR = bandL.clone();
  bandR.position.x = 0.38;
  const lidPivot = new T.Group();
  lidPivot.position.set(0, 0.65, -0.39);
  const lidMesh = new T.Mesh(new T.BoxGeometry(1.24, 0.28, 0.82), timber);
  lidMesh.position.set(0, 0.14, 0.39);
  const lock = new T.Mesh(new T.BoxGeometry(0.2, 0.22, 0.08), gold);
  lock.position.set(0, 0.02, 0.82);
  lidPivot.add(lidMesh, lock);
  g.add(box, bandL, bandR, lidPivot);
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return { group: g, lid: lidPivot };
}

/** Colonial stone fortress (Fuerte Hierro) — walls, 4 bastions, gatehouse, grand keep, banners, cannons. */
export function buildFortress(assets: GameAssets): { group: T.Group; colliders: { x: number; z: number; r: number }[] } {
  const g = new T.Group();
  const { fortStone, timber, iron, crimsonCloth, gold } = assets.materials;
  const colliders: { x: number; z: number; r: number }[] = [];

  const addWall = (x: number, z: number, w: number, h: number, d: number) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), fortStone);
    m.position.set(x, h / 2 - 0.5, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    // Merlons (crenellations)
    const alongX = w > d;
    const span = alongX ? w : d;
    const count = Math.floor(span / 3.4);
    for (let i = 0; i < count; i++) {
      const off = -span / 2 + 1.7 + i * 3.4;
      const mer = new T.Mesh(new T.BoxGeometry(alongX ? 1.5 : d + 0.3, 1.1, alongX ? d + 0.3 : 1.5), fortStone);
      mer.position.set(alongX ? x + off : x, h + 0.05, alongX ? z : z + off);
      mer.castShadow = true;
      g.add(mer);
    }
    const steps = Math.max(2, Math.ceil(span / 3.2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps - 0.5;
      colliders.push({
        x: alongX ? x + t * w : x,
        z: alongX ? z : z + t * d,
        r: Math.min(w, d) * 0.55,
      });
    }
  };

  // Perimeter curtain walls (leaving southern arched gate open!)
  addWall(-24, 30, 26, 7.5, 3.2);
  addWall(24, 30, 26, 7.5, 3.2);
  addWall(0, -34, 74, 8.5, 3.4);
  addWall(-36, -2, 3.2, 7.8, 66);
  addWall(36, -2, 3.2, 7.8, 66);

  // Gatehouse arch lintel
  const lintel = new T.Mesh(new T.BoxGeometry(22, 3.2, 4.2), fortStone);
  lintel.position.set(0, 9.2, 30);
  lintel.castShadow = true;
  g.add(lintel);

  // 4 cylindrical corner bastions with crimson banners & cannons
  for (const [bx, bz] of [
    [-36, 30],
    [36, 30],
    [-36, -34],
    [36, -34],
  ]) {
    const tower = new T.Mesh(new T.CylinderGeometry(6.8, 7.6, 11.5, 12), fortStone);
    tower.position.set(bx, 5.2, bz);
    tower.castShadow = tower.receiveShadow = true;
    g.add(tower);
    colliders.push({ x: bx, z: bz, r: 7.4 });
    const pole = new T.Mesh(new T.CylinderGeometry(0.1, 0.12, 6.5, 6), timber);
    pole.position.set(bx, 13.8, bz);
    const flag = new T.Mesh(new T.PlaneGeometry(3.8, 2.0), crimsonCloth);
    flag.position.set(bx + 1.9, 15.6, bz);
    g.add(pole, flag);
    // Cannon on parapet
    const barrel = new T.Mesh(new T.CylinderGeometry(0.24, 0.36, 2.6, 10), iron);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 11.3, bz + (bz > 0 ? 5.8 : -5.8));
    g.add(barrel);
  }

  // Grand Governor's Keep (north terrace)
  const keep = new T.Mesh(new T.BoxGeometry(24, 15, 16), fortStone);
  keep.position.set(0, 7.5, -22);
  keep.castShadow = keep.receiveShadow = true;
  const keepRoof = new T.Mesh(new T.ConeGeometry(16, 5.5, 4), crimsonCloth);
  keepRoof.rotation.y = Math.PI / 4;
  keepRoof.scale.set(1.15, 1, 0.8);
  keepRoof.position.set(0, 17.6, -22);
  const spire = new T.Mesh(new T.OctahedronGeometry(0.9, 0), gold);
  spire.position.set(0, 21.2, -22);
  g.add(keep, keepRoof, spire);
  for (let ix = -2; ix <= 2; ix++) {
    colliders.push({ x: ix * 5, z: -22, r: 4.5 });
  }

  // Courtyard cobblestone pad
  const court = new T.Mesh(new T.BoxGeometry(68, 0.35, 60), fortStone);
  court.position.set(0, 0.05, -2);
  court.receiveShadow = true;
  g.add(court);

  // Supply crates & barracks
  for (const [cx, cz] of [
    [-22, 8],
    [-20, 10],
    [22, 6],
    [24, 9],
  ]) {
    const crate = new T.Mesh(new T.BoxGeometry(2.1, 1.6, 2.1), timber);
    crate.position.set(cx, 0.9, cz);
    crate.castShadow = crate.receiveShadow = true;
    g.add(crate);
    colliders.push({ x: cx, z: cz, r: 1.4 });
  }

  return { group: g, colliders };
}

/** Raised conuco agricultural mound with green yuca sprouts. */
export function buildConucoMound(): T.Group {
  const g = new T.Group();
  const soil = new T.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.95 });
  const leaf = new T.MeshStandardMaterial({ color: 0x3f8c3a, roughness: 0.75 });
  const mound = new T.Mesh(new T.CylinderGeometry(1.1, 1.65, 0.55, 8), soil);
  mound.position.y = 0.22;
  mound.receiveShadow = true;
  g.add(mound);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    const stem = new T.Mesh(new T.ConeGeometry(0.38, 0.95, 5), leaf);
    stem.position.set(Math.cos(a) * 0.48, 0.78, Math.sin(a) * 0.48);
    stem.rotation.z = Math.cos(a) * 0.25;
    g.add(stem);
  }
  return g;
}

/** Luminous Hupia ancestral spirit. */
export function buildHupia(): T.Group {
  const g = new T.Group();
  const mat = new T.MeshStandardMaterial({
    color: 0x99f6e4,
    emissive: 0x2dd4bf,
    emissiveIntensity: 1.8,
    transparent: true,
    opacity: 0.78,
    roughness: 0.1,
  });
  const body = new T.Mesh(new T.CapsuleGeometry(0.32, 0.95, 6, 12), mat);
  body.position.y = 1.45;
  const head = new T.Mesh(new T.SphereGeometry(0.26, 10, 10), mat);
  head.position.y = 2.3;
  const halo = new T.Mesh(
    new T.TorusGeometry(0.48, 0.035, 8, 20),
    new T.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.85 })
  );
  halo.position.y = 2.35;
  halo.rotation.x = Math.PI / 2;
  g.add(body, head, halo);
  return g;
}

/** Maboya shadow fiend (mythical nocturnal/volcanic creature). */
export function buildMaboya(): T.Group {
  const g = new T.Group();
  const bodyMat = new T.MeshStandardMaterial({
    color: 0x18131f,
    emissive: 0x3b0764,
    emissiveIntensity: 0.65,
    roughness: 0.45,
    metalness: 0.3,
  });
  const eyeMat = new T.MeshBasicMaterial({ color: 0xff3b30 });
  const torso = new T.Mesh(new T.DodecahedronGeometry(0.72, 1), bodyMat);
  torso.scale.set(0.95, 1.45, 0.75);
  torso.position.y = 1.45;
  const head = new T.Mesh(new T.OctahedronGeometry(0.44, 1), bodyMat);
  head.position.y = 2.55;
  for (const s of [-1, 1]) {
    const horn = new T.Mesh(new T.ConeGeometry(0.11, 0.72, 5), bodyMat);
    horn.position.set(s * 0.28, 3.05, 0);
    horn.rotation.z = -s * 0.38;
    const eye = new T.Mesh(new T.SphereGeometry(0.075, 6, 6), eyeMat);
    eye.position.set(s * 0.16, 2.58, 0.34);
    const claw = new T.Mesh(new T.ConeGeometry(0.18, 1.1, 5), bodyMat);
    claw.position.set(s * 0.85, 1.35, 0.35);
    claw.rotation.x = 0.8;
    g.add(horn, eye, claw);
  }
  g.add(torso, head);
  g.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = true;
  });
  return g;
}

/** Ciguapa elusive jungle spirit guardian. */
export function buildCiguapa(): T.Group {
  const g = new T.Group();
  const skin = new T.MeshStandardMaterial({
    color: 0x3b2c2a,
    emissive: 0x0f766e,
    emissiveIntensity: 0.35,
    roughness: 0.55,
  });
  const mane = new T.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
  const eye = new T.MeshBasicMaterial({ color: 0xfbbf24 });
  const body = new T.Mesh(new T.CapsuleGeometry(0.28, 1.0, 6, 10), skin);
  body.position.y = 1.05;
  const hair = new T.Mesh(new T.ConeGeometry(0.52, 1.65, 8), mane);
  hair.position.set(0, 1.1, -0.14);
  const head = new T.Mesh(new T.SphereGeometry(0.24, 10, 10), skin);
  head.position.y = 1.9;
  for (const s of [-1, 1]) {
    const e = new T.Mesh(new T.SphereGeometry(0.048, 6, 6), eye);
    e.position.set(s * 0.09, 1.92, 0.2);
    g.add(e);
  }
  g.add(body, hair, head);
  return g;
}

/** Guabancex's Herald — colossal coiled storm-serpent mythical boss. */
export function buildStormSerpent(): { group: T.Group; segments: T.Mesh[] } {
  const g = new T.Group();
  const segments: T.Mesh[] = [];
  const scaleMat = new T.MeshStandardMaterial({
    color: 0x0f3d4c,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.75,
    roughness: 0.25,
    metalness: 0.55,
  });
  const crestMat = new T.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  for (let i = 0; i < 12; i++) {
    const r = Math.max(0.32, 1.25 - i * 0.075);
    const seg = new T.Mesh(new T.DodecahedronGeometry(r, 1), scaleMat);
    seg.position.set(0, 3.8 + Math.sin(i * 0.6) * 0.8, -i * 1.45);
    seg.castShadow = true;
    if (i === 0) {
      // Crowned dragon-serpent head
      seg.scale.set(1.1, 0.9, 1.5);
      for (const s of [-1, 1]) {
        const horn = new T.Mesh(new T.ConeGeometry(0.24, 1.6, 5), crestMat);
        horn.position.set(s * 0.68, 0.9, -0.3);
        horn.rotation.z = -s * 0.45;
        horn.rotation.x = -0.35;
        const eye = new T.Mesh(new T.SphereGeometry(0.18, 8, 8), new T.MeshBasicMaterial({ color: 0xfef08a }));
        eye.position.set(s * 0.55, 0.25, 0.85);
        seg.add(horn, eye);
      }
    } else if (i % 2 === 0) {
      const fin = new T.Mesh(new T.ConeGeometry(0.22, 0.9, 4), crestMat);
      fin.position.y = r * 0.95;
      seg.add(fin);
    }
    g.add(seg);
    segments.push(seg);
  }
  return { group: g, segments };
}

/** Animated wildlife builders (lightweight, charming, low-poly-clean). */
export function buildBird(color: number): { group: T.Group; wingL: T.Mesh; wingR: T.Mesh } {
  const g = new T.Group();
  const mat = new T.MeshStandardMaterial({ color, roughness: 0.7, side: T.DoubleSide });
  const body = new T.Mesh(new T.ConeGeometry(0.14, 0.65, 5), mat);
  body.rotation.x = Math.PI / 2;
  const wingGeo = new T.PlaneGeometry(0.75, 0.28);
  wingGeo.translate(0.36, 0, 0);
  const wingL = new T.Mesh(wingGeo, mat);
  wingL.rotation.x = -Math.PI / 2;
  wingL.scale.x = -1;
  const wingR = new T.Mesh(wingGeo, mat);
  wingR.rotation.x = -Math.PI / 2;
  g.add(body, wingL, wingR);
  return { group: g, wingL, wingR };
}

export function buildSeaTurtle(giant = false): T.Group {
  const g = new T.Group();
  const s = giant ? 4.2 : 1.0;
  const shell = new T.Mesh(
    new T.SphereGeometry(0.65 * s, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new T.MeshStandardMaterial({
      color: giant ? 0x059669 : 0x2f6846,
      emissive: giant ? 0x10b981 : 0x000000,
      emissiveIntensity: giant ? 0.55 : 0,
      roughness: 0.45,
    })
  );
  shell.scale.set(0.95, 0.55, 1.25);
  const head = new T.Mesh(
    new T.SphereGeometry(0.22 * s, 8, 8),
    new T.MeshStandardMaterial({ color: 0x4d7c52, roughness: 0.6 })
  );
  head.position.set(0, 0.08 * s, 0.88 * s);
  g.add(shell, head);
  for (const sx of [-1, 1]) {
    for (const sz of [-0.5, 0.45]) {
      const fin = new T.Mesh(
        new T.BoxGeometry(0.55 * s, 0.08 * s, 0.24 * s),
        new T.MeshStandardMaterial({ color: 0x3f6f48, roughness: 0.6 })
      );
      fin.position.set(sx * 0.72 * s, 0, sz * s);
      fin.rotation.y = -sx * sz * 0.5;
      g.add(fin);
    }
  }
  return g;
}

export function buildDolphin(): T.Group {
  const g = new T.Group();
  const mat = new T.MeshStandardMaterial({ color: 0x64748b, roughness: 0.28, metalness: 0.15 });
  const body = new T.Mesh(new T.CapsuleGeometry(0.32, 1.35, 6, 10), mat);
  body.rotation.x = Math.PI / 2;
  const fin = new T.Mesh(new T.ConeGeometry(0.2, 0.48, 4), mat);
  fin.position.set(0, 0.36, -0.05);
  fin.rotation.x = -0.35;
  const tail = new T.Mesh(new T.BoxGeometry(0.85, 0.08, 0.32), mat);
  tail.position.set(0, 0, -1.05);
  g.add(body, fin, tail);
  return g;
}

export function buildLandAnimal(kind: "iguana" | "hutia" | "boar"): T.Group {
  const g = new T.Group();
  if (kind === "iguana") {
    const mat = new T.MeshStandardMaterial({ color: 0x4d9a3e, roughness: 0.65 });
    const body = new T.Mesh(new T.CapsuleGeometry(0.14, 0.55, 5, 8), mat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.16;
    const tail = new T.Mesh(new T.ConeGeometry(0.08, 0.72, 5), mat);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(0, 0.14, -0.62);
    g.add(body, tail);
  } else if (kind === "hutia") {
    const mat = new T.MeshStandardMaterial({ color: 0x7c5a3c, roughness: 0.88 });
    const body = new T.Mesh(new T.SphereGeometry(0.24, 8, 7), mat);
    body.scale.set(0.85, 0.75, 1.25);
    body.position.y = 0.2;
    const head = new T.Mesh(new T.SphereGeometry(0.14, 7, 6), mat);
    head.position.set(0, 0.26, 0.28);
    g.add(body, head);
  } else {
    const mat = new T.MeshStandardMaterial({ color: 0x4a3428, roughness: 0.9 });
    const body = new T.Mesh(new T.CapsuleGeometry(0.36, 0.72, 6, 8), mat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.52;
    const head = new T.Mesh(new T.ConeGeometry(0.3, 0.52, 6), mat);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 0.52, 0.68);
    g.add(body, head);
  }
  g.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = true;
  });
  return g;
}
