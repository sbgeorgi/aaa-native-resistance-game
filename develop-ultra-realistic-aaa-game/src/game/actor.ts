import * as T from "three";
import type { WeaponId } from "@/lib/catalog";
import { type GameAssets, cloneArayaNode, injectRimLight } from "./assets";
import { buildWeaponMesh } from "./procedural";
import { clamp, lerp } from "./world";

export type RigKind = "amana" | "araya" | "villager" | "islander" | "expedition" | "invader";

export interface ActorPoseOpts {
  swim?: boolean;
  jump?: boolean;
  boat?: boolean;
  dodge?: number; // 0..1
  attack?: number; // 0..1
  attackStyle?: "cast" | "slash" | "thrust" | "bow" | "gun";
  hurt?: number; // 0..1
  dead?: number; // 0..1
  shield?: boolean;
  rowing?: number;
}

export class CharacterActor {
  readonly root = new T.Group();
  readonly figure = new T.Group();
  private readonly isArayaRig: boolean;
  private readonly torso: T.Object3D;
  private readonly head: T.Object3D;
  private readonly braid?: T.Object3D;
  private readonly armL: T.Object3D;
  private readonly armR: T.Object3D;
  private readonly handL: T.Object3D;
  private readonly handR: T.Object3D;
  private readonly legL: T.Object3D;
  private readonly legR: T.Object3D;
  private readonly footL: T.Object3D;
  private readonly footR: T.Object3D;
  private readonly mat: T.MeshStandardMaterial;
  private readonly shadow: T.Mesh;
  private readonly weaponMount = new T.Group();
  private readonly baseScale: number;
  private readonly assets: GameAssets;
  private currentWeapon: WeaponId | null = null;
  private phase = Math.random() * Math.PI * 2;
  private stride = 0;

  constructor(
    assets: GameAssets,
    scene: T.Scene,
    kind: RigKind,
    opts: { scale?: number; tint?: number; metalness?: number; isBoss?: boolean; capeColor?: number } = {}
  ) {
    this.assets = assets;
    this.baseScale = opts.scale ?? 1;
    this.isArayaRig = kind === "araya" || kind === "islander" || kind === "invader";

    if (this.isArayaRig) {
      const nodeName = kind === "araya" ? "hero" : kind;
      const body = cloneArayaNode(assets, nodeName);
      this.mat = assets.materials.arayaActor.clone();
      if (opts.tint) this.mat.color.setHex(opts.tint);
      if (opts.metalness !== undefined) this.mat.metalness = opts.metalness;
      if (opts.isBoss) injectRimLight(this.mat, "vec3(1.0, 0.35, 0.25)", 0.55);
      body.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.material = this.mat;
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      const j = (p: string) => body.getObjectByName(nodeName + p) ?? body;
      this.torso = j("Spine");
      this.head = j("Head");
      this.armL = j("ArmL");
      this.armR = j("ArmR");
      this.handL = j("LowL");
      this.handR = j("LowR");
      this.legL = j("LegL");
      this.legR = j("LegR");
      this.footL = j("KneeL");
      this.footR = j("KneeR");
      this.figure.add(body);
    } else {
      const src =
        kind === "amana"
          ? assets.tideborn.amana
          : kind === "villager"
            ? assets.tideborn.villager
            : assets.tideborn.expedition;
      const body = src.clone(true);
      this.mat = assets.materials.tideActor.clone();
      if (opts.tint) this.mat.color.setHex(opts.tint);
      if (opts.metalness !== undefined) this.mat.metalness = opts.metalness;
      if (opts.isBoss) injectRimLight(this.mat, "vec3(1.0, 0.45, 0.2)", 0.55);
      body.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.material = this.mat;
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      const p = (n: string) => body.getObjectByName(n) ?? body;
      this.torso = p("Torso");
      this.head = p("Head");
      this.braid = body.getObjectByName("Braid") ?? undefined;
      this.armL = p("ArmL");
      this.armR = p("ArmR");
      this.handL = p("HandL");
      this.handR = p("HandR");
      this.legL = p("LegL");
      this.legR = p("LegR");
      this.footL = p("FootL");
      this.footR = p("FootR");
      // Parent joints cleanly like Tideborn's Actor
      this.armL.attach(this.handL);
      this.armR.attach(this.handR);
      this.legL.attach(this.footL);
      this.legR.attach(this.footR);
      this.torso.attach(this.armL);
      this.torso.attach(this.armR);
      this.torso.attach(this.head);
      if (this.braid) this.torso.attach(this.braid);
      this.figure.add(body);
    }

    // Optional villain cape & gilded crest for visual hierarchy
    if (opts.capeColor !== undefined) {
      const cape = new T.Mesh(
        new T.PlaneGeometry(0.72, 1.15),
        new T.MeshStandardMaterial({ color: opts.capeColor, roughness: 0.8, side: T.DoubleSide })
      );
      cape.position.set(0, 0.15, -0.24);
      cape.rotation.x = 0.18;
      this.torso.add(cape);
    }
    if (opts.isBoss) {
      const crown = new T.Mesh(new T.TorusGeometry(0.19, 0.035, 6, 12), assets.materials.gold);
      crown.rotation.x = Math.PI / 2;
      crown.position.set(0, 0.24, 0);
      this.head.add(crown);
    }

    // Weapon mount on right hand
    this.weaponMount.position.set(0, -0.18, 0.06);
    this.weaponMount.rotation.set(Math.PI * 0.42, 0, 0);
    this.handR.add(this.weaponMount);

    this.figure.scale.setScalar(this.baseScale);
    this.root.add(this.figure);

    this.shadow = new T.Mesh(
      new T.PlaneGeometry(1.3 * this.baseScale, 1.3 * this.baseScale).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: assets.textures.softShadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      })
    );
    this.shadow.position.y = 0.06;
    this.root.add(this.shadow);
    scene.add(this.root);
  }

  setWeapon(id: WeaponId | null) {
    if (this.currentWeapon === id) return;
    this.currentWeapon = id;
    while (this.weaponMount.children.length) {
      this.weaponMount.remove(this.weaponMount.children[0]);
    }
    if (id) {
      const mesh = buildWeaponMesh(id, this.assets);
      mesh.scale.setScalar(1 / Math.max(0.85, this.baseScale * 0.85));
      this.weaponMount.add(mesh);
    }
  }

  pose(dt: number, time: number, speed: number, opts: ActorPoseOpts = {}) {
    const swim = !!opts.swim;
    const boat = !!opts.boat;
    const jump = !!opts.jump;
    const dodge = opts.dodge ?? 0;
    const atk = Math.sin(clamp(opts.attack ?? 0, 0, 1) * Math.PI);
    const hurt = opts.hurt ?? 0;
    const dead = opts.dead ?? 0;

    this.stride = lerp(this.stride, clamp(speed / 4.2, 0, 1), clamp(dt * 10, 0, 1));
    this.phase += dt * (swim ? 4.4 : Math.min(15.5, 4.2 + speed * 1.45));

    const w = this.stride;
    const step = Math.sin(this.phase) * w;
    const lift = Math.cos(this.phase) * w;
    const breathe = Math.sin(time * 2.4 + this.phase * 0.05);

    this.figure.position.y = Math.abs(step) * 0.065 + breathe * 0.008 - (boat ? 0.34 : 0) - dead * 0.9;
    this.figure.rotation.x = swim ? -0.55 : dodge > 0 ? dodge * Math.PI * 2 : dead * 0.9;
    this.figure.scale.setScalar(this.baseScale * Math.max(0.01, 1 - dead * 0.65));

    this.torso.rotation.x = -0.05 - w * 0.16 + breathe * 0.02 + hurt * 0.25;
    this.torso.rotation.y = step * 0.16 + atk * (opts.attackStyle === "slash" ? 0.72 : 0.35);
    this.torso.rotation.z = lift * 0.04;

    this.head.rotation.x = 0.05 + w * 0.08;
    this.head.rotation.y = -step * 0.08 - atk * 0.22;

    if (this.braid) {
      this.braid.rotation.x = -0.14 - w * 0.22 + Math.sin(this.phase * 2) * 0.07 * w;
      this.braid.rotation.z = step * 0.18 + breathe * 0.05;
    }

    const applyLimb = (
      arm: T.Object3D,
      hand: T.Object3D,
      leg: T.Object3D,
      foot: T.Object3D,
      s: number
    ) => {
      const sw = s * step * 0.72;
      leg.rotation.x = boat ? 1.38 : jump ? 0.5 + s * 0.35 : sw;
      foot.rotation.x = boat ? -1.1 : jump ? -0.75 : -Math.max(0, s * lift) * 0.78;
      arm.rotation.x = swim ? this.phase + (s < 0 ? Math.PI : 0) : -sw * 0.85;
      arm.rotation.z = s * (0.12 + (jump ? 0.65 : 0) + breathe * 0.015);
      hand.rotation.x = 0.22 + w * 0.45;

      if (boat) {
        arm.rotation.x = 0.68 + (opts.rowing ?? 0) * 0.5;
        hand.rotation.x = 0.75;
      }

      if (s > 0 && atk > 0.01) {
        const style = opts.attackStyle ?? "cast";
        if (style === "slash") {
          arm.rotation.x = lerp(arm.rotation.x, 1.85 - atk * 1.6, atk);
          arm.rotation.z = lerp(arm.rotation.z, 0.9 - atk * 1.6, atk);
          hand.rotation.x = 0.3;
        } else if (style === "thrust") {
          arm.rotation.x = lerp(arm.rotation.x, 1.48, atk);
          hand.rotation.x = 0.05;
        } else if (style === "bow" || style === "gun") {
          arm.rotation.x = lerp(arm.rotation.x, 1.52, atk);
          hand.rotation.x = 0.1;
        } else {
          arm.rotation.x = lerp(arm.rotation.x, 1.62, atk);
          hand.rotation.x = 0.15;
        }
      } else if (s < 0 && (opts.attackStyle === "bow" || opts.attackStyle === "gun") && atk > 0.01) {
        arm.rotation.x = lerp(arm.rotation.x, 1.45, atk);
      }
    };

    applyLimb(this.armL, this.handL, this.legL, this.footL, -1);
    applyLimb(this.armR, this.handR, this.legR, this.footR, 1);

    // Emissive combat feedback (hurt crimson, shield gold, cast turquoise)
    const sh = opts.shield ? 0.32 : 0;
    this.mat.emissive.setRGB(
      hurt * 0.85 + sh * 0.9,
      hurt * 0.12 + sh * 0.65 + (opts.attackStyle === "cast" ? atk * 0.18 : 0),
      opts.attackStyle === "cast" ? atk * 0.28 : 0
    );

    this.shadow.visible = !swim && !boat && dead < 0.8;
  }

  dispose(scene: T.Scene) {
    scene.remove(this.root);
    this.mat.dispose();
  }
}
