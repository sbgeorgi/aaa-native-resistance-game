import * as T from 'three';
import { Art, Batch, dotTexture, type Loadout } from './art';
import { clamp, dist, finds, ground, local, ports, step, towns, type Point } from './archipelago';
import type { Figure, Simulation } from './simulation';
import { gifts, supplies } from './tales';

class Rig {
  root: T.Object3D;
  parts: Record<string, T.Object3D> = {};
  used = false;
  constructor(
    group: T.Object3D,
    art: Art,
    readonly model: string,
    readonly simple: boolean,
  ) {
    const bright = model === 'Dreamray';
    this.root = simple
      ? new T.Mesh(art.shapes[model + 'Far'] || art.shape(model), art.woven)
      : art.models[model].clone(true);
    this.root.traverse((n) => {
      this.parts[n.name.slice(model.length + 1)] = n;
      if (n instanceof T.Mesh) {
        n.material = model === 'Araya' ? art.relief : bright ? art.glow : art.woven;
        n.castShadow = !simple && !bright;
        n.receiveShadow = true;
      }
    });
    group.add(this.root);
  }
  set(p: Point, y: number, dir: number, scale: number) {
    this.used = true;
    this.root.visible = true;
    this.root.position.set(p.x, y, p.z);
    this.root.rotation.set(0, -dir, 0);
    this.root.scale.setScalar(scale);
  }
  act(time: number, walk: number, speed: number, pose: number, swim = false, jump = false, run = false) {
    if (this.simple) return;
    const p = this.parts;
    if (!p.Hips) {
      if (p.L && p.R) {
        const rate =
          this.model === 'Parrot'
            ? 12
            : this.model === 'Turtle'
              ? 2.2
              : this.model === 'Dreamray'
                ? 1.7
                : 4.8;
        const flap = Math.sin(time * rate);
        p.L.rotation.z = -flap * 0.59;
        p.R.rotation.z = flap * 0.59;
      }
      return;
    }
    const swing = Math.sin(walk) * speed;
    const breath = Math.cos(time * 2.61) * 0.012;
    const hit = Math.sin(clamp(pose) * Math.PI);
    const r = run ? 1.31 : 0.88;
    const idle = 1 - speed;
    const hero = this.model === 'Araya';
    p.Hips.position.y = 0.913 + Math.abs(swing) * 0.068 + breath * 0.31;
    p.Hips.rotation.set(0, 0.11 * swing + 0.057 * idle, -0.024 * idle);
    p.Torso.rotation.set(
      swim ? -1.09 : -0.089 * speed + breath - 0.059 * hit,
      -0.174 * swing - 0.215 * hit + 0.079 * idle,
      -0.036 * swing,
    );
    p.Head.rotation.set(
      swim ? 0.88 : 0.042 * speed + breath,
      0.051 * Math.sin(time * 1.36) + 0.19 * idle,
      0.016 * Math.cos(time * 0.954),
    );
    for (const side of ['L', 'R']) {
      const sign = side === 'R' ? 1 : -1;
      const w = sign * swing;
      const leg = p['Leg' + side],
        calf = p['Calf' + side],
        arm = p['Arm' + side],
        hand = p['Hand' + side];
      leg.rotation.set(
        jump
          ? sign === 1
            ? 1.12
            : 0.24
          : swim
            ? -1.09 + 0.25 * w
            : 0.13 * speed + 0.622 * w * r + (0.042 - sign * 0.135) * idle,
        sign * 0.096,
        0.029 * sign + idle * (0.115 * sign + 0.022),
      );
      calf.rotation.x = jump
        ? -0.91
        : swim
          ? -0.42 + 0.21 * w
          : -0.11 * idle - 0.167 * speed - Math.max(0, -sign * Math.cos(walk)) * speed * r * 0.84;
      arm.rotation.set(
        swim
          ? 1.61 + 1.1 * w
          : jump
            ? 0.36 - 0.31 * w
            : -0.54 * w * r - 0.136 * speed + hit * 1.31 + idle * (-0.161 + 0.05 * sign),
        sign * -0.17,
        sign * (swim ? 1.12 : jump ? 0.807 : 0.019 + hit * 0.24 + 0.034 * Math.sin(time * 2.807)),
      );
      hand.rotation.set(
        swim ? 0.51 : 0.288 + 0.471 * speed * r + hit * 0.33 + 0.124 * w + 0.078 * idle * sign,
        0,
        -sign * 0.121,
      );
    }
    if (p.Locks)
      p.Locks.rotation.set(
        -0.049 - speed * 0.309,
        0.089 * Math.sin(time * 1.4),
        0.056 * Math.sin(time * 2.1) + (hero ? 0.106 : 0),
      );
    if (p.Sash)
      p.Sash.rotation.set(
        -0.054 - speed * 0.51 - 0.061 * Math.sin(time * 3.47),
        0.075 * Math.sin(time * 3.11),
        swing * 0.22,
      );
  }
}
export class Cast {
  private player: Rig;
  private focuses: T.Object3D[] = [];
  private figures = new Map<string, Rig>();
  private root = new T.Group();
  private boats: Record<string, Batch> = {};
  private shade: Batch;
  private drops: Record<string, Batch> = {};
  private cargo: Batch;
  private sunShadow: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;
  private specks: Batch;
  private flames: Batch;
  private windows: T.Sprite[] = [];
  private aura: T.Sprite;
  private home = new T.PointLight(0xff913c, 14, 8);
  private halo: T.Sprite;
  private spirit: T.Sprite;
  constructor(
    scene: T.Scene,
    private art: Art,
    private top: (x: number, z: number) => number,
  ) {
    scene.add(this.root);
    this.player = new Rig(this.root, art, 'Araya', false);
    for (const key of ['TideFocus', 'SolarFocus', 'StormFocus']) {
      const focus = this.art.models[key].clone(true);
      this.focuses.push(focus);
      this.player.parts.HandR.add(focus);
    }
    for (const name of ['Canoe', 'Ship', 'ShipFar'])
      this.boats[name] = new Batch(this.root, art.shape(name), art.woven, 34, name !== 'ShipFar');
    const dot = dotTexture();
    const dark = new T.MeshBasicMaterial({
      color: 0x10130a,
      map: dot,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.shade = new Batch(this.root, new T.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5), dark, 72);
    for (const key of ['guava', 'cassava', 'shell', 'jade', 'herb', 'fiber'])
      this.drops[key] = new Batch(this.root, art.shape(key), art.woven, 51, true);
    this.cargo = new Batch(this.root, art.shape('Chest'), art.woven, 18, true);
    // Projected silhouette under the player even when dynamic shadows are disabled.
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const pen = canvas.getContext('2d')!;
    pen.filter = 'blur(5px)';
    pen.fillStyle = '#ffffff';
    pen.strokeStyle = '#ffffff';
    pen.lineWidth = 13;
    pen.lineCap = 'round';
    pen.beginPath();
    pen.ellipse(64, 147, 21, 49, 0, 0, Math.PI * 2);
    pen.fill();
    pen.beginPath();
    pen.arc(64, 211, 14, 0, Math.PI * 2);
    pen.fill();
    for (const side of [-1, 1]) {
      pen.beginPath();
      pen.moveTo(64 + side * 9, 115);
      pen.lineTo(64 + side * 19, 13);
      pen.moveTo(64 + side * 17, 179);
      pen.lineTo(64 + side * 33, 107);
      pen.stroke();
    }
    const decal = new T.MeshBasicMaterial({
      map: new T.CanvasTexture(canvas),
      color: 0x0e1715,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.sunShadow = new T.Mesh(new T.PlaneGeometry(1, 1, 4, 9), decal);
    this.sunShadow.frustumCulled = false;
    this.root.add(this.sunShadow);
    this.specks = new Batch(
      this.root,
      new T.OctahedronGeometry(0.044),
      new T.MeshBasicMaterial({ color: 0xfff8b4 }),
      115,
    );
    this.flames = new Batch(
      this.root,
      new T.IcosahedronGeometry(0.09),
      new T.MeshBasicMaterial({ color: 0xffaf4b }),
      90,
    );
    function light() {
      return new T.Sprite(
        new T.SpriteMaterial({
          map: dot,
          blending: T.AdditiveBlending,
          depthWrite: false,
          opacity: 0.897,
          color: 0xffb654,
        }),
      );
    }
    for (let i = 0; i < 13; i++) {
      const lantern = light();
      this.root.add(lantern);
      this.windows.push(lantern);
    }
    this.aura = light();
    this.halo = light();
    this.spirit = light();
    this.root.add(this.aura, this.halo, this.spirit, this.home);
  }
  private show(n: Figure, time: number, small: boolean, stun = 0, variant = 0) {
    let rig = this.figures.get(n.id);
    if (!rig || rig.simple !== small || rig.model !== n.model) {
      if (rig) this.root.remove(rig.root);
      rig = new Rig(this.root, this.art, n.model, small);
      this.figures.set(n.id, rig);
      if (n.model === 'Captain' && !small) {
        const crest = this.art.models[['SolarCrest', 'StormCrest', 'CoralCrest'][variant % 3]].clone(true);
        crest.scale.setScalar(1 + Math.floor(variant / 3) * 0.071);
        rig.parts.Head.add(crest);
      }
    }
    const align = ['Raider', 'Captain', 'Weaver', 'Keeper', 'Iguana', 'Crab'].includes(n.model);
    const y = align ? this.top(n.x, n.z) + 0.031 : n.y;
    rig.set(n, y, n.dir, n.size);
    rig.act(time + n.phase, time * 6.34 + n.phase, clamp(n.speed), n.pose * 2.6);
    rig.root.rotation.z = stun * 0.74;
    if (!['Frigate', 'Parrot', 'Dreamray', 'Turtle'].includes(n.model))
      this.shade.add(n.x - 0.11, y + 0.041, n.z + 0.23, -0.21, n.size * 1.48, 1, n.size * 2.36);
  }
  update(sim: Simulation, level: Loadout, base: number) {
    const { s, clock: t } = sim;
    const lightMode = level === 'low';
    const aboard = s.ships[s.boat];
    this.shade.clear();
    const pos = aboard?.big ? step(s, aboard.yaw, -8.44) : s;
    const y = aboard?.big ? 4.636 : base;
    this.player.set(pos, y, s.face, 1);
    this.player.act(
      t,
      sim.walk,
      sim.sailing ? 0 : sim.moving,
      sim.attack * 3,
      sim.swim,
      sim.air,
      sim.running,
    );
    this.player.root.visible = !sim.settings.first;
    for (const [id, focus] of this.focuses.entries()) {
      focus.visible = id === s.gift && !sim.swim;
      if (focus.visible) {
        focus.position.set(0.136, -0.308 + 0.019 * Math.sin(t * 2), -0.091);
        focus.rotation.set(0.13, 0.37 * Math.cos(t * 1.61), t * 0.61 + sim.attack * 4);
        focus.scale.setScalar(0.68 + sim.attack);
      }
    }
    this.aura.visible = !sim.settings.first && (s.gift !== 0 || sim.shield > 0 || sim.attack > 0);
    if (this.aura.visible) {
      const point = this.player.parts.HandR.localToWorld(new T.Vector3(0.136, -0.312, -0.091));
      this.aura.position.copy(point);
      this.aura.scale.setScalar(sim.shield > 0 ? 2.28 : 0.49 + sim.attack * 1.83);
      this.aura.material.color.set(sim.shield > 0 ? '#ffcb5f' : gifts[s.gift].color);
    }
    this.sunShadow.visible = !sim.swim && !sim.sailing;
    if (this.sunShadow.visible) {
      this.shade.add(s.x, y + 0.035, s.z, 0, 1.23, 1, 1.49);
      const attr = this.sunShadow.geometry.attributes.position;
      const uv = this.sunShadow.geometry.attributes.uv;
      this.sunShadow.material.opacity = lightMode ? 0.51 : 0.16;
      const direction = 0.194 + (((s.sun + 16.34) % 24) * Math.PI) / 12;
      const c = Math.cos(direction),
        sn = Math.sin(direction);
      for (let i = 0; i < attr.count; i++) {
        const lateral = (uv.getX(i) - 0.5) * 1.54,
          along = (1 - uv.getY(i)) * 3.68 - 0.21;
        const x = s.x + lateral * c - along * sn,
          z = s.z + along * c + lateral * sn;
        attr.setXYZ(i, x, this.top(x, z) + 0.024, z);
      }
      attr.needsUpdate = true;
    }
    this.figures.forEach((v) => (v.used = false));
    for (const n of sim.villagers) {
      const d = dist(n, s);
      if (d < (lightMode ? 75 : 115)) this.show(n, t, d > (lightMode ? 9 : 19));
    }
    for (const r of sim.rivals)
      if (r.hp > 0) this.show(r, t, dist(r, s) > (r.boss ? 48 : lightMode ? 16 : 39), r.stun, sim.near);
    for (const a of sim.animals)
      if (dist(a, s) < (a.species === 1 ? 283 : a.species === 5 ? 137 : 67)) this.show(a, t, false);
    for (const [key, obj] of this.figures)
      if (!obj.used) {
        this.root.remove(obj.root);
        this.figures.delete(key);
      }
    for (const v of Object.values(this.boats)) v.clear();
    for (const [i, b] of s.ships.entries()) {
      const d = dist(b, s);
      if (d > 843) continue;
      const name = b.big ? (d > (lightMode ? 135 : 261) ? 'ShipFar' : 'Ship') : 'Canoe';
      this.boats[name].add(b.x, 0.094 * Math.sin(t * 1.37 + i * 0.47), b.z, -b.yaw, 1);
    }
    for (const v of Object.values(this.boats)) v.commit();
    this.shade.commit();
    for (const batch of Object.values(this.drops)) batch.clear();
    this.specks.clear();
    this.cargo.clear();
    const tint = new T.Color();
    for (const c of finds)
      if (!s.taken[c.id] && dist(c, s) < 165) {
        const y = this.top(c.x, c.z);
        this.cargo.add(c.x, y, c.z, -c.yaw, 1.18);
        this.specks.add(c.x, y + 2.44 + 0.13 * Math.sin(t * 2), c.z, t, 4, 8, 4);
      }
    this.cargo.commit();
    for (const [i, k] of supplies.entries()) {
      if (k.port !== sim.near || s.taken[k.id] > s.seconds) continue;
      const d = dist(k, s);
      if (d > 34) continue;
      const y = this.top(k.x, k.z) + 0.069;
      this.drops[k.item]?.add(k.x, y, k.z, i * 3.45, 1.16);
      if (d < 17) this.specks.add(k.x, y + 0.495 + 0.051 * Math.sin(t * 3 + i), k.z, t, 0.81, 1.64, 0.81);
    }
    for (const batch of Object.values(this.drops)) batch.commit();
    this.specks.commit();
    this.flames.clear();
    const a = ports[sim.near],
      p = local(a, -2, 2);
    this.halo.visible = dist(p, s) < 100;
    this.home.visible = this.halo.visible && (!lightMode || s.sun > 17.8 || s.sun < 6.9);
    if (this.halo.visible) {
      const h = ground(p.x, p.z);
      this.home.position.set(p.x, h + 1.53, p.z);
      this.home.intensity = 29 + Math.sin(t * 16) * 3;
      this.halo.position.set(p.x, h + 0.831, p.z);
      this.halo.scale.setScalar(2.52 + 0.34 * Math.sin(t * 6));
      for (let i = 0; i < 17; i++) {
        const v = (t * 0.981 + i * 0.7431) % 1;
        const u = (1 - v) * 0.446;
        this.flames.add(
          p.x + Math.cos(i * 34) * u,
          h + v * 1.037 + 0.314,
          p.z + Math.sin(i * 46) * u,
          t,
          u * 2 + 0.37,
          3 - 2 * v,
          u * 2 + 0.372,
          tint.set(i % 3 === 0 ? 0xffe27b : 0xff591f),
        );
      }
    }
    this.flames.commit();
    const night = clamp(Math.max(s.sun - 17.4, 6.7 - s.sun));
    const lights = towns[sim.near];
    let id = 0;
    if (night > 0)
      for (const b of lights) {
        if (
          id >= this.windows.length ||
          dist(b, s) > 99 ||
          !['Hut', 'Hall', 'Stall', 'Customs'].includes(b.type)
        )
          continue;
        const l = this.windows[id++];
        const p = step(b, b.yaw, -(b.type === 'Hut' ? 3.16 : b.type === 'Stall' ? 1.13 : 4.14) * b.scale);
        l.visible = true;
        l.position.set(p.x, this.top(b.x, b.z) + 1.308, p.z);
        l.scale.set(2.875, 3.44, 1);
        l.material.opacity = night * (0.6 + 0.06 * Math.sin(t * 12 + b.x));
      }
    for (; id < this.windows.length; id++) this.windows[id].visible = false;
    const g = a.grove;
    this.spirit.visible = dist(g, s) < 149;
    this.spirit.position.set(g.x, ground(g.x, g.z) + 2.47 + Math.sin(2 * t) * 0.4, g.z);
    this.spirit.scale.setScalar(s.gates.includes(sim.near) ? 4.06 : 2.1);
    this.spirit.material.color.set(0x3ffff6);
  }
}
