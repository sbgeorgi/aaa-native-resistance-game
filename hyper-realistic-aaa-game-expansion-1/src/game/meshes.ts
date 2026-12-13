import * as T from "three";
import { cloneArayaNode, type GameAssets } from "./assets";
import { clamp, lerp } from "./terrain";
import type { EnemyArchetype, WeaponId } from "./types";

export interface CharacterRig {
  root: T.Group;
  figure: T.Object3D;
  weaponSocket: T.Group;
  setWeapon: (id: WeaponId | null) => void;
  setTint: (hex: number, emissiveHex?: number, emissiveIntensity?: number) => void;
  update: (
    dt: number,
    time: number,
    speed: number,
    opts: {
      swim?: boolean;
      jump?: number;
      boat?: boolean;
      attack?: number;
      attackKind?: "melee" | "ranged" | "magic";
      hurt?: number;
      shield?: boolean;
      dead?: number;
      floorY?: number;
      charge?: number;
    }
  ) => void;
}

export function createWeaponMesh(id: WeaponId, glowTex: T.Texture): T.Group {
  const g = new T.Group();
  const wood = new T.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.72, metalness: 0.05 });
  const darkWood = new T.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.65, metalness: 0.08 });
  const obsidian = new T.MeshStandardMaterial({ color: 0x161925, roughness: 0.16, metalness: 0.75 });
  const gold = new T.MeshStandardMaterial({ color: 0xf4b942, roughness: 0.28, metalness: 0.88 });
  const steel = new T.MeshStandardMaterial({ color: 0xdce4ee, roughness: 0.2, metalness: 0.92 });
  const aqua = new T.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x14b8a6,
    emissiveIntensity: 1.4,
    roughness: 0.18,
    metalness: 0.2,
  });

  if (id === "tidecall_staff") {
    const shaft = new T.Mesh(new T.CylinderGeometry(0.032, 0.042, 1.85, 8), wood);
    shaft.position.y = 0.55;
    g.add(shaft);
    for (const ry of [0.25, 0.95, 1.28]) {
      const band = new T.Mesh(new T.TorusGeometry(0.046, 0.012, 6, 12), gold);
      band.rotation.x = Math.PI / 2;
      band.position.y = ry;
      g.add(band);
    }
    const crown = new T.Mesh(new T.TorusGeometry(0.14, 0.022, 8, 16), gold);
    crown.position.y = 1.52;
    g.add(crown);
    const orb = new T.Mesh(new T.OctahedronGeometry(0.095, 1), aqua);
    orb.position.y = 1.52;
    orb.name = "weapon_orb";
    g.add(orb);
    const halo = new T.Sprite(
      new T.SpriteMaterial({
        map: glowTex,
        color: 0x5eead4,
        transparent: true,
        opacity: 0.75,
        blending: T.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.scale.setScalar(0.55);
    halo.position.y = 1.52;
    g.add(halo);
  } else if (id === "macana_club") {
    const handle = new T.Mesh(new T.CylinderGeometry(0.035, 0.04, 0.48, 8), darkWood);
    handle.position.y = 0.16;
    g.add(handle);
    const paddle = new T.Mesh(new T.BoxGeometry(0.18, 0.78, 0.055), wood);
    paddle.position.y = 0.72;
    g.add(paddle);
    const crest = new T.Mesh(new T.BoxGeometry(0.22, 0.08, 0.065), gold);
    crest.position.y = 0.36;
    g.add(crest);
    // Inlaid obsidian teeth along both edges
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) {
        const tooth = new T.Mesh(new T.BoxGeometry(0.045, 0.075, 0.02), obsidian);
        tooth.position.set(s * 0.105, 0.46 + i * 0.108, 0);
        g.add(tooth);
      }
    }
  } else if (id === "azagaya_spear") {
    const shaft = new T.Mesh(new T.CylinderGeometry(0.026, 0.03, 2.25, 8), wood);
    shaft.position.y = 0.72;
    g.add(shaft);
    const tip = new T.Mesh(new T.ConeGeometry(0.065, 0.34, 4), obsidian);
    tip.position.y = 1.98;
    tip.scale.set(1, 1, 0.45);
    g.add(tip);
    const wrap = new T.Mesh(new T.CylinderGeometry(0.042, 0.042, 0.16, 8), new T.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.8 }));
    wrap.position.y = 1.74;
    g.add(wrap);
    const feather = new T.Mesh(new T.BoxGeometry(0.04, 0.22, 0.01), new T.MeshStandardMaterial({ color: 0x2dd4bf, roughness: 0.6 }));
    feather.position.set(0.06, 1.66, 0);
    feather.rotation.z = -0.35;
    g.add(feather);
  } else if (id === "guayacan_bow") {
    const arc = new T.Mesh(new T.TorusGeometry(0.58, 0.026, 8, 22, Math.PI * 0.92), darkWood);
    arc.rotation.z = -Math.PI * 0.46;
    arc.rotation.y = Math.PI / 2;
    arc.position.set(0, 0.35, 0.12);
    g.add(arc);
    const grip = new T.Mesh(new T.CylinderGeometry(0.038, 0.038, 0.18, 8), gold);
    grip.position.set(0, 0.35, 0.12);
    g.add(grip);
    const str = new T.Mesh(
      new T.CylinderGeometry(0.005, 0.005, 1.12, 4),
      new T.MeshBasicMaterial({ color: 0xfef3c7 })
    );
    str.position.set(0, 0.35, -0.05);
    g.add(str);
  } else if (id === "atlatl_sling") {
    const board = new T.Mesh(new T.BoxGeometry(0.07, 0.72, 0.03), darkWood);
    board.position.y = 0.34;
    g.add(board);
    const hook = new T.Mesh(new T.ConeGeometry(0.04, 0.12, 6), gold);
    hook.position.set(0, 0.68, 0.04);
    hook.rotation.x = Math.PI * 0.4;
    g.add(hook);
    const dart = new T.Mesh(new T.CylinderGeometry(0.018, 0.02, 1.35, 6), gold);
    dart.position.set(0, 0.55, 0.06);
    g.add(dart);
    const glow = new T.Mesh(
      new T.OctahedronGeometry(0.06, 0),
      new T.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 1.5 })
    );
    glow.position.set(0, 1.24, 0.06);
    g.add(glow);
  } else if (id === "toledo_sabre") {
    const grip = new T.Mesh(new T.CylinderGeometry(0.026, 0.03, 0.24, 8), darkWood);
    grip.position.y = 0.08;
    g.add(grip);
    const guard = new T.Mesh(new T.TorusGeometry(0.085, 0.016, 8, 14, Math.PI * 1.25), gold);
    guard.position.set(0, 0.18, 0.02);
    guard.rotation.y = Math.PI / 2;
    g.add(guard);
    const blade = new T.Mesh(new T.BoxGeometry(0.022, 0.96, 0.072), steel);
    blade.position.set(0, 0.68, 0.01);
    blade.rotation.x = -0.06;
    g.add(blade);
    const tip = new T.Mesh(new T.ConeGeometry(0.042, 0.18, 4), steel);
    tip.scale.set(0.32, 1, 1);
    tip.position.set(0, 1.22, -0.02);
    tip.rotation.x = -0.06;
    g.add(tip);
  }

  g.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = true;
  });
  return g;
}

export function createTidebornRig(
  assets: GameAssets,
  kind: "amana" | "villager" | "expedition",
  scale = 1.65,
  archetype?: EnemyArchetype
): CharacterRig {
  const root = new T.Group();
  const figure = assets.tideborn[kind].clone(true);
  const part = (name: string) => figure.getObjectByName(name) as T.Object3D | undefined;
  const torso = part("Torso")!;
  const head = part("Head")!;
  const braid = part("Braid");

  const mat = assets.materials.tidebornActor.clone();
  figure.traverse((m) => {
    if (m instanceof T.Mesh) {
      m.material = mat;
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  const sides = (["L", "R"] as const).map((label, i) => {
    const arm = part("Arm" + label)!;
    const hand = part("Hand" + label)!;
    const leg = part("Leg" + label)!;
    const foot = part("Foot" + label)!;
    arm.attach(hand);
    leg.attach(foot);
    torso.attach(arm);
    return { arm, hand, leg, foot, sign: i === 0 ? -1 : 1 };
  });
  torso.attach(head);
  if (braid) torso.attach(braid);

  // Boss/archetype visual flair (plumes, crowns, pauldrons, cloaks)
  if (archetype === "boss_vargas" || archetype === "boss_salazar" || archetype === "boss_toribio") {
    const plumeColor =
      archetype === "boss_vargas" ? 0xfbbf24 : archetype === "boss_salazar" ? 0xef4444 : 0xa855f7;
    const plume = new T.Mesh(
      new T.ConeGeometry(0.14, 0.42, 6),
      new T.MeshStandardMaterial({ color: plumeColor, roughness: 0.45, emissive: plumeColor, emissiveIntensity: 0.25 })
    );
    plume.position.set(0, 0.36, 0.05);
    plume.rotation.x = 0.35;
    head.add(plume);

    const cape = new T.Mesh(
      new T.BoxGeometry(0.46, 0.72, 0.04),
      new T.MeshStandardMaterial({ color: archetype === "boss_toribio" ? 0x3b0764 : 0x7f1d1d, roughness: 0.8 })
    );
    cape.position.set(0, -0.08, 0.18);
    cape.rotation.x = -0.14;
    torso.add(cape);
    mat.metalness = 0.45;
    mat.roughness = 0.42;
  } else if (archetype === "halberdier") {
    mat.color.setHex(0xd6d3d1);
    mat.metalness = 0.4;
    mat.roughness = 0.48;
  } else if (archetype === "arquebusier") {
    mat.color.setHex(0xfed7aa);
  }

  const weaponSocket = new T.Group();
  weaponSocket.position.set(0.03, -0.22, -0.04);
  weaponSocket.rotation.set(-Math.PI * 0.42, 0, 0);
  sides[1].hand.add(weaponSocket);

  // Tideborn rigs are authored ~1.75m tall with feet at y=0 and facing -Z
  figure.rotation.order = "YXZ";
  figure.rotation.y = Math.PI;
  figure.scale.setScalar(scale);
  const baseY = 0;
  figure.position.y = baseY;
  root.add(figure);

  const shadow = new T.Mesh(
    new T.PlaneGeometry(1.25 * scale, 1.25 * scale).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      map: assets.textures.shadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.75,
    })
  );
  shadow.position.y = 0.05;
  root.add(shadow);

  let phase = Math.random() * Math.PI * 2;
  let stride = 0;
  let currentWeapon: WeaponId | null = null;
  let baseEmissive = new T.Color(0x000000);
  let baseEmissiveI = 0;

  const setWeapon = (id: WeaponId | null) => {
    if (id === currentWeapon) return;
    currentWeapon = id;
    weaponSocket.clear();
    if (id) {
      const wm = createWeaponMesh(id, assets.textures.glow);
      wm.scale.setScalar(1 / scale);
      weaponSocket.add(wm);
    }
  };

  const setTint = (hex: number, emissiveHex?: number, emissiveIntensity = 0) => {
    mat.color.setHex(hex);
    if (emissiveHex !== undefined) {
      baseEmissive.setHex(emissiveHex);
      baseEmissiveI = emissiveIntensity;
    }
  };

  const update: CharacterRig["update"] = (dt, time, speed, opts) => {
    const swim = Boolean(opts.swim);
    const boat = Boolean(opts.boat);
    const air = opts.jump ?? 0;
    const dead = opts.dead ?? 0;
    const hurt = opts.hurt ?? 0;
    const atk = Math.sin(clamp(opts.attack ?? 0, 0, 1) * Math.PI);
    const charge = opts.charge ?? 0;

    stride = lerp(stride, clamp(speed / 5.2, 0, 1), clamp(dt * 12, 0, 1));
    phase += dt * (swim ? 4.5 : Math.min(16, 4.2 + speed * 1.45));
    const breathe = Math.sin(time * 2.5 + phase * 0.04);
    const step = Math.cos(phase) * stride;
    const swing = step * (0.62 + clamp(speed / 10, 0, 1) * 0.28);

    figure.position.y =
      baseY + Math.abs(step) * 0.09 + breathe * 0.012 - (boat ? 0.42 : 0) - (swim ? 0.35 : 0) - dead * 0.9;
    figure.rotation.x = swim ? -0.62 : dead * 1.15;
    figure.scale.setScalar(scale * (1 - dead * 0.45));

    torso.rotation.x = -0.04 - 0.16 * stride + breathe * 0.02 + hurt * 0.28 - (opts.attackKind === "melee" ? atk * 0.22 : 0);
    torso.rotation.y = -0.18 * step + atk * (opts.attackKind === "melee" ? 0.72 : 0.38);
    torso.rotation.z = 0.045 * step;

    head.rotation.x = 0.04 + 0.05 * stride;
    head.rotation.y = 0.12 * step - atk * 0.25 + Math.sin(time * 1.1) * 0.04;

    if (braid) {
      braid.rotation.x = -0.14 - 0.18 * stride + Math.sin(phase * 2) * 0.08 * stride;
      braid.rotation.z = 0.18 * step + 0.05 * breathe;
    }

    for (const { arm, hand, leg, foot, sign: s } of sides) {
      const kick = (1 + Math.sin(phase) * s) * 0.4 * stride;
      leg.rotation.x = boat ? 1.38 : s * swing + kick * 0.32 + Math.min(air, 0.6) * (s === 1 ? 0.55 : 1.15);
      leg.rotation.z = boat ? s * 0.28 : s * 0.06;
      foot.rotation.x = boat ? -1.15 : -0.05 - kick - 0.6 * clamp(air, 0, 1);

      arm.rotation.x = swim ? phase + (s < 0 ? Math.PI : 0) : -0.12 - s * swing * 0.82;
      arm.rotation.z = s * (0.12 + air * 0.65 + 0.02 * breathe);
      hand.rotation.x = 0.28 + stride * 0.48;

      if (boat) {
        arm.rotation.x = 0.68 + s * 0.22;
        hand.rotation.x = 0.78;
        arm.rotation.z = -s * 0.24;
      }
      if (s > 0) {
        if (charge > 0.05) {
          arm.rotation.x = lerp(arm.rotation.x, -1.65, charge);
          arm.rotation.z = lerp(arm.rotation.z, 0.55, charge);
        }
        if (atk > 0.01) {
          if (opts.attackKind === "melee") {
            arm.rotation.x = lerp(arm.rotation.x, 1.95, atk);
            arm.rotation.z = lerp(arm.rotation.z, -0.65, atk);
          } else {
            arm.rotation.x = lerp(arm.rotation.x, 1.48, atk);
            arm.rotation.z = lerp(arm.rotation.z, 0.22, atk);
          }
          hand.rotation.x = lerp(hand.rotation.x, 0.12, atk);
        }
      } else if (opts.shield) {
        arm.rotation.x = 1.15;
        arm.rotation.z = -0.85;
      }
    }

    mat.emissive.setRGB(
      baseEmissive.r * baseEmissiveI + hurt * 0.9 + (opts.shield ? 0.35 : 0),
      baseEmissive.g * baseEmissiveI + hurt * 0.22 + (opts.shield ? 0.28 : 0) + charge * 0.35,
      baseEmissive.b * baseEmissiveI + hurt * 0.06 + (opts.shield ? 0.08 : 0) + charge * 0.45
    );

    const orb = weaponSocket.getObjectByName("weapon_orb");
    if (orb) {
      orb.rotation.y = time * 2.6;
      orb.rotation.x = time * 1.4;
      const sc = 1 + charge * 0.8 + Math.sin(time * 5) * 0.08;
      orb.scale.setScalar(sc);
    }

    if (opts.floorY !== undefined) {
      shadow.visible = !swim && !boat && dead < 0.8 && opts.floorY > 0.05;
      shadow.position.y = opts.floorY - root.position.y + 0.06;
    } else {
      shadow.visible = !swim && !boat && dead < 0.8;
    }
  };

  return { root, figure, weaponSocket, setWeapon, setTint, update };
}

export function createArayaRig(
  assets: GameAssets,
  name: "hero" | "islander" | "invader",
  scale = 1.05
): CharacterRig {
  const root = new T.Group();
  const body = cloneArayaNode(assets, name);
  const mat = assets.materials.arayaPbr.clone();
  body.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = mat;
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const j = (part: string) => body.getObjectByName(name + part);
  const spine = j("Spine");
  const head = j("Head");
  const joints = (["L", "R"] as const).map((s) => ({
    arm: j("Arm" + s),
    hand: j("Low" + s),
    leg: j("Leg" + s),
    knee: j("Knee" + s),
  }));

  const weaponSocket = new T.Group();
  weaponSocket.position.set(0, -0.22, -0.05);
  weaponSocket.rotation.set(-Math.PI * 0.45, 0, 0);
  (joints[1].hand ?? body).add(weaponSocket);

  // Araya rigs are authored facing -Z with feet at y=0
  body.rotation.y = Math.PI;
  body.scale.setScalar(scale);
  root.add(body);

  const shadow = new T.Mesh(
    new T.PlaneGeometry(1.15, 1.0).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      map: assets.textures.shadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadow.position.y = 0.05;
  root.add(shadow);

  let stride = 0;
  let phase = Math.random() * Math.PI * 2;
  let currentWeapon: WeaponId | null = null;

  return {
    root,
    figure: body,
    weaponSocket,
    setWeapon: (id) => {
      if (id === currentWeapon) return;
      currentWeapon = id;
      weaponSocket.clear();
      if (id) {
        const wm = createWeaponMesh(id, assets.textures.glow);
        wm.scale.setScalar(0.95 / scale);
        weaponSocket.add(wm);
      }
    },
    setTint: (hex) => mat.color.setHex(hex),
    update: (dt, time, speed, opts) => {
      const swim = Boolean(opts.swim);
      const boat = Boolean(opts.boat);
      const atk = Math.sin(clamp(opts.attack ?? 0, 0, 1) * Math.PI);
      const hurt = opts.hurt ?? 0;
      const dead = opts.dead ?? 0;
      stride = lerp(stride, clamp(speed / 5, 0, 1), clamp(dt * 11, 0, 1));
      phase += dt * (speed > 6 ? 13 : 6.2 + stride * 3.5);
      const step = Math.sin(phase);
      const lift = Math.cos(phase);
      const idle = Math.sin(time * 2.2);

      body.position.y = stride * 0.06 * Math.abs(step) - (swim ? 0.55 : 0) - dead * 0.85;
      body.rotation.x = swim ? -0.45 : dead * 1.1;
      if (spine) {
        spine.rotation.set(-stride * 0.18 + hurt * 0.22 + idle * 0.015, step * stride * 0.16 - atk * 0.42, lift * stride * 0.04);
      }
      if (head) {
        head.rotation.set(stride * 0.12 + idle * 0.03, Math.sin(time * 0.7) * 0.08, 0);
      }
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const sw = s * step * stride;
        const { arm, hand, leg, knee } = joints[i];
        if (leg) leg.rotation.x = boat ? 1.3 : swim ? 0.65 + sw * 0.5 : sw * 0.68;
        if (knee) knee.rotation.x = boat ? -0.9 : swim ? -0.68 : -Math.max(0, s * lift) * stride * 0.85;
        if (arm) {
          arm.rotation.x = swim ? sw * 1.9 : boat ? 0.7 : -sw * 0.68 + 0.05;
          arm.rotation.z = s * (swim ? 1.25 : 0.14 + stride * 0.1);
          if (s === 1 && atk > 0.01) arm.rotation.x = lerp(arm.rotation.x, 1.65, atk);
        }
        if (hand) hand.rotation.x = boat ? 0.6 : 0.18 + stride * 0.4;
      }
      mat.emissive.setRGB(hurt * 0.75, hurt * 0.15 + (opts.shield ? 0.25 : 0), opts.shield ? 0.15 : 0);
      shadow.visible = !swim && !boat && dead < 0.8;
    },
  };
}

// Mythical creatures & spirits
export function createSpiritEntity(
  kind: "ciguapa" | "guije" | "zemi_guardian" | "mabuya",
  glowTex: T.Texture,
  stoneMat?: T.MeshStandardMaterial
): T.Group {
  const g = new T.Group();
  const palette = {
    ciguapa: { main: 0xa78bfa, glow: 0xc4b5fd, eye: 0x5eead4 },
    guije: { main: 0x10b981, glow: 0x6ee7b7, eye: 0xfef08a },
    zemi_guardian: { main: 0xd6b87c, glow: 0xfbbf24, eye: 0x38bdf8 },
    mabuya: { main: 0x1e1033, glow: 0x9333ea, eye: 0xf43f5e },
  }[kind];

  if (kind === "zemi_guardian") {
    const mat = stoneMat ? stoneMat.clone() : new T.MeshStandardMaterial({ color: palette.main, roughness: 0.7 });
    mat.emissive = new T.Color(0x78350f);
    mat.emissiveIntensity = 0.35;
    const base = new T.Mesh(new T.CylinderGeometry(1.1, 1.45, 0.9, 6), mat);
    base.position.y = 0.45;
    const body = new T.Mesh(new T.ConeGeometry(1.25, 2.8, 3), mat);
    body.position.y = 2.2;
    const core = new T.Mesh(
      new T.OctahedronGeometry(0.45, 1),
      new T.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 2.0 })
    );
    core.position.y = 2.1;
    core.name = "spirit_core";
    const ring = new T.Mesh(
      new T.TorusGeometry(1.45, 0.07, 8, 24),
      new T.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 1.2 })
    );
    ring.position.y = 2.1;
    ring.name = "spirit_ring";
    g.add(base, body, core, ring);
  } else {
    const bodyMat = new T.MeshStandardMaterial({
      color: palette.main,
      emissive: palette.glow,
      emissiveIntensity: kind === "mabuya" ? 0.55 : 0.85,
      roughness: 0.25,
      metalness: 0.15,
      transparent: true,
      opacity: kind === "mabuya" ? 0.9 : 0.86,
    });
    const torso = new T.Mesh(new T.CapsuleGeometry(kind === "guije" ? 0.34 : 0.28, kind === "guije" ? 0.65 : 1.05, 8, 14), bodyMat);
    torso.position.y = kind === "guije" ? 1.0 : 1.35;
    g.add(torso);
    const head = new T.Mesh(new T.SphereGeometry(kind === "guije" ? 0.28 : 0.24, 12, 12), bodyMat);
    head.position.y = kind === "guije" ? 1.65 : 2.15;
    g.add(head);

    if (kind === "ciguapa") {
      // Flowing luminous mane of hair
      const mane = new T.Mesh(
        new T.ConeGeometry(0.46, 1.85, 10),
        new T.MeshStandardMaterial({ color: 0x312e81, emissive: 0x6d28d9, emissiveIntensity: 0.45, roughness: 0.5 })
      );
      mane.position.set(0, 1.45, -0.16);
      g.add(mane);
    } else if (kind === "mabuya") {
      for (const s of [-1, 1]) {
        const horn = new T.Mesh(new T.ConeGeometry(0.08, 0.42, 6), bodyMat);
        horn.position.set(s * 0.18, 2.42, 0);
        horn.rotation.z = -s * 0.45;
        g.add(horn);
      }
    }

    const eyeMat = new T.MeshBasicMaterial({ color: palette.eye });
    for (const s of [-1, 1]) {
      const eye = new T.Mesh(new T.SphereGeometry(0.045, 6, 6), eyeMat);
      eye.position.set(s * 0.09, head.position.y + 0.03, 0.21);
      g.add(eye);
    }

    const ring = new T.Mesh(
      new T.TorusGeometry(0.85, 0.03, 6, 24),
      new T.MeshBasicMaterial({ color: palette.glow, transparent: true, opacity: 0.7 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.2;
    ring.name = "spirit_ring";
    g.add(ring);
  }

  const halo = new T.Sprite(
    new T.SpriteMaterial({
      map: glowTex,
      color: palette.glow,
      transparent: true,
      opacity: 0.65,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  );
  halo.scale.setScalar(kind === "zemi_guardian" ? 6.5 : 3.8);
  halo.position.y = kind === "zemi_guardian" ? 2.2 : 1.5;
  g.add(halo);

  return g;
}

export function createSeaSerpent(): { group: T.Group; segments: T.Mesh[] } {
  const group = new T.Group();
  const segments: T.Mesh[] = [];
  const scaleMat = new T.MeshStandardMaterial({
    color: 0x0d9488,
    emissive: 0x115e59,
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.35,
  });
  const crestMat = new T.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.5,
    roughness: 0.3,
    metalness: 0.7,
  });
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const r = i === 0 ? 2.2 : lerp(2.0, 0.45, t);
    const seg = new T.Mesh(new T.SphereGeometry(r, 12, 10), scaleMat);
    seg.scale.set(1, 0.9, 1.45);
    if (i % 2 === 0 && i < 13) {
      const fin = new T.Mesh(new T.ConeGeometry(r * 0.38, r * 1.45, 4), crestMat);
      fin.position.y = r * 1.1;
      fin.rotation.x = -0.35;
      seg.add(fin);
    }
    if (i === 0) {
      const snout = new T.Mesh(new T.ConeGeometry(1.4, 3.8, 8), scaleMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.z = 2.8;
      seg.add(snout);
      const eyeMat = new T.MeshBasicMaterial({ color: 0xfef08a });
      for (const s of [-1, 1]) {
        const eye = new T.Mesh(new T.SphereGeometry(0.28, 8, 8), eyeMat);
        eye.position.set(s * 1.35, 0.55, 1.2);
        seg.add(eye);
      }
    }
    group.add(seg);
    segments.push(seg);
  }
  return { group, segments };
}

// Historical Taíno Grand Caney (rectangular cacique council hall)
export function createGrandCaney(assets: GameAssets): T.Group {
  const g = new T.Group();
  const { timber, thatchRoof, stoneTemple } = assets.materials;
  const plinth = new T.Mesh(new T.BoxGeometry(12.5, 0.9, 8.2), stoneTemple);
  plinth.position.y = 0.45;
  plinth.receiveShadow = true;
  g.add(plinth);

  for (const sx of [-5.2, -2.6, 0, 2.6, 5.2]) {
    for (const sz of [-3.3, 3.3]) {
      const post = new T.Mesh(new T.CylinderGeometry(0.22, 0.26, 4.2, 8), timber);
      post.position.set(sx, 2.6, sz);
      post.castShadow = true;
      g.add(post);
    }
  }
  // Woven cane back & side walls (open welcoming front)
  const backWall = new T.Mesh(new T.BoxGeometry(10.6, 3.4, 0.22), timber);
  backWall.position.set(0, 2.4, -3.3);
  backWall.castShadow = true;
  g.add(backWall);

  // Steep pitched palm-thatch roof with crisp tiled UVs
  const roofGeo = new T.ConeGeometry(8.8, 5.2, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.scale(1.22, 1, 0.85);
  const ruv = roofGeo.attributes.uv;
  for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * 4, ruv.getY(i) * 2.5);
  const roof = new T.Mesh(roofGeo, thatchRoof);
  roof.position.y = 6.9;
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Golden sun medallion above doorway
  const sun = new T.Mesh(
    new T.TorusGeometry(0.75, 0.12, 8, 18),
    new T.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.45, metalness: 0.8, roughness: 0.3 })
  );
  sun.position.set(0, 4.7, 3.45);
  g.add(sun);
  return g;
}

// Ceremonial Batey stone ball court
export function createBateyCourt(assets: GameAssets): T.Group {
  const g = new T.Group();
  const { stoneTemple } = assets.materials;
  const w = 13;
  const l = 19;
  for (let i = -4; i <= 4; i++) {
    for (const s of [-1, 1]) {
      const h = 1.1 + ((i * 7 + (s > 0 ? 3 : 1)) & 3) * 0.35;
      const slab = new T.Mesh(new T.BoxGeometry(0.55, h, 1.35), stoneTemple);
      slab.position.set(s * (w / 2), h / 2 - 0.1, i * (l / 9));
      slab.rotation.y = ((i % 3) - 1) * 0.08;
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);
    }
  }
  // Center carved stone ring
  const ring = new T.Mesh(new T.TorusGeometry(1.9, 0.16, 6, 20).rotateX(Math.PI / 2), stoneTemple);
  ring.position.y = 0.08;
  ring.receiveShadow = true;
  g.add(ring);
  return g;
}

// Spanish Colonial Fortaleza del Sol stone citadel
export function createFortress(assets: GameAssets): T.Group {
  const g = new T.Group();
  const { fortWall, timber } = assets.materials;
  const bannerMat = new T.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.7, side: T.DoubleSide });
  const ironMat = new T.MeshStandardMaterial({ color: 0x27272a, roughness: 0.4, metalness: 0.85 });
  const half = 28;
  const wallH = 6.8;
  const wallT = 2.6;

  const tiledBox = (sx: number, sy: number, sz: number, scale = 0.28) => {
    const geo = new T.BoxGeometry(sx, sy, sz);
    const uv = geo.attributes.uv;
    const nrm = geo.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nrm.getX(i));
      const ny = Math.abs(nrm.getY(i));
      const u = uv.getX(i);
      const v = uv.getY(i);
      if (nx > 0.5) uv.setXY(i, u * sz * scale, v * sy * scale);
      else if (ny > 0.5) uv.setXY(i, u * sx * scale, v * sz * scale);
      else uv.setXY(i, u * sx * scale, v * sy * scale);
    }
    return geo;
  };

  // 4 curtain walls (west wall has wide gate opening toward dock)
  const addWall = (x: number, z: number, lenX: number, lenZ: number) => {
    const m = new T.Mesh(tiledBox(lenX, wallH, lenZ), fortWall);
    m.position.set(x, wallH / 2 - 0.4, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    // Merlons (crenellations)
    const steps = Math.max(2, Math.floor(Math.max(lenX, lenZ) / 3.8));
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps - 0.5;
      const mer = new T.Mesh(new T.BoxGeometry(lenX > lenZ ? 1.6 : wallT + 0.2, 1.1, lenZ > lenX ? 1.6 : wallT + 0.2), fortWall);
      mer.position.set(x + (lenX > lenZ ? t * lenX : 0), wallH + 0.15, z + (lenZ > lenX ? t * lenZ : 0));
      mer.castShadow = true;
      g.add(mer);
    }
  };
  addWall(0, -half, half * 2, wallT);
  addWall(0, half, half * 2, wallT);
  addWall(half, 0, wallT, half * 2);
  addWall(-half, -17, wallT, 22);
  addWall(-half, 17, wallT, 22);

  // Gatehouse arch beam
  const lintel = new T.Mesh(new T.BoxGeometry(3.4, 2.2, 13), fortWall);
  lintel.position.set(-half, wallH + 0.4, 0);
  lintel.castShadow = true;
  g.add(lintel);

  // 4 corner bastion watchtowers with banners & cannons
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * half;
      const tz = sz * half;
      const tower = new T.Mesh(new T.CylinderGeometry(4.4, 5.1, 10.6, 8), fortWall);
      tower.position.set(tx, 4.9, tz);
      tower.castShadow = true;
      tower.receiveShadow = true;
      g.add(tower);

      const cap = new T.Mesh(new T.ConeGeometry(4.9, 3.2, 8), new T.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.8 }));
      cap.position.set(tx, 11.8, tz);
      cap.castShadow = true;
      g.add(cap);

      const pole = new T.Mesh(new T.CylinderGeometry(0.08, 0.08, 5.2, 6), timber);
      pole.position.set(tx, 15.2, tz);
      g.add(pole);
      const flag = new T.Mesh(new T.PlaneGeometry(3.4, 1.8), bannerMat);
      flag.position.set(tx + 1.7, 16.6, tz);
      flag.name = "fort_banner";
      g.add(flag);

      // Bronze/iron cannon barrel
      const cannon = new T.Mesh(new T.CylinderGeometry(0.24, 0.36, 2.6, 10), ironMat);
      cannon.rotation.z = Math.PI / 2;
      cannon.position.set(tx + sx * 3.4, 7.6, tz + sz * 1.2);
      g.add(cannon);
    }
  }

  // Central keep behind courtyard
  const keep = new T.Mesh(tiledBox(15, 11.5, 12), fortWall);
  keep.position.set(13, 5.4, 0);
  keep.castShadow = true;
  keep.receiveShadow = true;
  g.add(keep);
  const keepRoof = new T.Mesh(new T.ConeGeometry(11.5, 4.5, 4), new T.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.8 }));
  keepRoof.rotation.y = Math.PI / 4;
  keepRoof.position.set(13, 13.3, 0);
  g.add(keepRoof);

  return g;
}

export function createLootChest(assets: GameAssets, isVault = false): T.Group {
  const g = new T.Group();
  const wood = assets.materials.timber.clone();
  wood.color.setHex(isVault ? 0x92400e : 0x6b3e1e);
  const trim = new T.MeshStandardMaterial({
    color: isVault ? 0x2dd4bf : 0xfbbf24,
    metalness: 0.82,
    roughness: 0.28,
    emissive: isVault ? 0x0f766e : 0x92400e,
    emissiveIntensity: 0.35,
  });
  const base = new T.Mesh(new T.BoxGeometry(isVault ? 2.1 : 1.35, isVault ? 1.05 : 0.72, isVault ? 1.25 : 0.88), wood);
  base.position.y = isVault ? 0.52 : 0.36;
  base.castShadow = true;
  g.add(base);
  const lid = new T.Mesh(new T.BoxGeometry(isVault ? 2.18 : 1.42, 0.32, isVault ? 1.32 : 0.94), wood);
  lid.position.y = isVault ? 1.18 : 0.86;
  lid.name = "chest_lid";
  lid.castShadow = true;
  g.add(lid);
  const clasp = new T.Mesh(new T.BoxGeometry(0.28, 0.32, 0.12), trim);
  clasp.position.set(0, isVault ? 0.98 : 0.68, isVault ? 0.65 : 0.46);
  g.add(clasp);
  for (const s of [-0.42, 0.42]) {
    const strap = new T.Mesh(new T.BoxGeometry(0.12, isVault ? 1.25 : 0.92, isVault ? 1.34 : 0.96), trim);
    strap.position.set(s * (isVault ? 1.5 : 1), isVault ? 0.65 : 0.46, 0);
    g.add(strap);
  }
  const shimmer = new T.Sprite(
    new T.SpriteMaterial({
      map: assets.textures.glow,
      color: isVault ? 0x5eead4 : 0xfde68a,
      transparent: true,
      opacity: 0.55,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  );
  shimmer.scale.setScalar(isVault ? 3.2 : 2.1);
  shimmer.position.y = isVault ? 1.45 : 1.05;
  shimmer.name = "chest_glow";
  g.add(shimmer);
  return g;
}

export function createShrineBeacon(glowTex: T.Texture, colorHex: number): T.Group {
  const g = new T.Group();
  const beamMat = new T.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.24,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const beam = new T.Mesh(new T.CylinderGeometry(0.35, 1.35, 38, 12, 1, true), beamMat);
  beam.position.y = 19;
  beam.name = "shrine_beam";
  g.add(beam);

  const crystal = new T.Mesh(
    new T.OctahedronGeometry(0.68, 0),
    new T.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 1.8,
      roughness: 0.15,
      metalness: 0.3,
    })
  );
  crystal.position.y = 2.6;
  crystal.name = "shrine_crystal";
  g.add(crystal);

  const glow = new T.Sprite(
    new T.SpriteMaterial({
      map: glowTex,
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.scale.setScalar(4.8);
  glow.position.y = 2.6;
  g.add(glow);
  return g;
}

export function createWaterfall(height = 24, width = 6.5): T.Mesh {
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float streak = sin(vUv.x * 28.0 + sin(vUv.y * 8.0 + uTime * 3.0)) * 0.5 + 0.5;
        float flow = fract(vUv.y * 3.5 + uTime * 1.65);
        float foam = smoothstep(0.35, 0.92, streak * 0.7 + sin(flow * 6.2831) * 0.3);
        float edge = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
        float base = smoothstep(0.0, 0.25, 1.0 - vUv.y);
        vec3 col = mix(vec3(0.18, 0.76, 0.82), vec3(0.95, 0.99, 1.0), foam * 0.78 + base * 0.35);
        gl_FragColor = vec4(col, (0.58 + foam * 0.32) * edge);
      }
    `,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height, 4, 12), mat);
  mesh.name = "maruva_waterfall";
  return mesh;
}
