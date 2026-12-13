import * as T from "three";
import type { GameAssets } from "./assets";

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

interface RingWave {
  mesh: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  maxScale: number;
}

export class EffectsSystem {
  private readonly maxParticles = 700;
  private readonly particles: Particle[] = [];
  private readonly posAttr: T.BufferAttribute;
  private readonly colAttr: T.BufferAttribute;
  private readonly points: T.Points;
  private readonly rings: RingWave[] = [];
  private readonly fireflies: T.Points;
  private readonly rain: T.LineSegments;
  private readonly rainPos: Float32Array;
  private readonly scene: T.Scene;
  private readonly shieldMesh: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>;
  private readonly vortexMesh: T.Mesh<T.CylinderGeometry, T.MeshBasicMaterial>;
  private vortexLife = 0;
  private cursor = 0;
  private readonly scratchColor = new T.Color();

  constructor(scene: T.Scene, assets: GameAssets) {
    this.scene = scene;

    // Pooled GPU particle cloud (1 draw call for all sparks, splashes, magic, smoke, embers!)
    const positions = new Float32Array(this.maxParticles * 3);
    const colors = new Float32Array(this.maxParticles * 3);
    for (let i = 0; i < this.maxParticles; i++) {
      positions[i * 3 + 1] = -9999;
      this.particles.push({
        active: false,
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 1,
        gravity: 0,
        r: 1,
        g: 1,
        b: 1,
      });
    }
    const geo = new T.BufferGeometry();
    this.posAttr = new T.BufferAttribute(positions, 3);
    this.colAttr = new T.BufferAttribute(colors, 3);
    geo.setAttribute("position", this.posAttr);
    geo.setAttribute("color", this.colAttr);
    const mat = new T.PointsMaterial({
      size: 0.65,
      map: assets.textures.glow,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new T.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    // Cocuyo fireflies drifting near player at dusk/night
    const ffCount = 120;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      ffPos[i * 3] = (Math.random() - 0.5) * 70;
      ffPos[i * 3 + 1] = 1 + Math.random() * 6;
      ffPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const ffGeo = new T.BufferGeometry();
    ffGeo.setAttribute("position", new T.BufferAttribute(ffPos, 3));
    this.fireflies = new T.Points(
      ffGeo,
      new T.PointsMaterial({
        size: 0.45,
        color: 0xbef264,
        map: assets.textures.glow,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: T.AdditiveBlending,
      })
    );
    this.fireflies.frustumCulled = false;
    scene.add(this.fireflies);

    // Storm rain streaks
    const rCount = 360;
    this.rainPos = new Float32Array(rCount * 6);
    for (let i = 0; i < rCount; i++) {
      const rx = (Math.random() - 0.5) * 80;
      const ry = Math.random() * 32;
      const rz = (Math.random() - 0.5) * 80;
      this.rainPos[i * 6] = rx;
      this.rainPos[i * 6 + 1] = ry;
      this.rainPos[i * 6 + 2] = rz;
      this.rainPos[i * 6 + 3] = rx - 0.25;
      this.rainPos[i * 6 + 4] = ry - 1.4;
      this.rainPos[i * 6 + 5] = rz - 0.15;
    }
    const rGeo = new T.BufferGeometry();
    rGeo.setAttribute("position", new T.BufferAttribute(this.rainPos, 3));
    this.rain = new T.LineSegments(
      rGeo,
      new T.LineBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.38, depthWrite: false })
    );
    this.rain.visible = false;
    this.rain.frustumCulled = false;
    scene.add(this.rain);

    // Sunburst Aegis golden shield sphere
    this.shieldMesh = new T.Mesh(
      new T.SphereGeometry(1.35, 18, 14),
      new T.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        wireframe: false,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
      })
    );
    this.shieldMesh.visible = false;
    scene.add(this.shieldMesh);

    // Hurakán ultimate vortex cylinder
    this.vortexMesh = new T.Mesh(
      new T.CylinderGeometry(9.5, 2.2, 22, 20, 1, true),
      new T.MeshBasicMaterial({
        color: 0x2dd4bf,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
      })
    );
    this.vortexMesh.visible = false;
    scene.add(this.vortexMesh);
  }

  burst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 14,
    speed = 5,
    life = 0.55,
    gravity = -6
  ) {
    const c = this.scratchColor.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.maxParticles;
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI - Math.PI * 0.35;
      const sp = speed * (0.4 + Math.random() * 0.8);
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(a) * Math.cos(e) * sp;
      p.vy = Math.sin(e) * sp + 1.2;
      p.vz = Math.sin(a) * Math.cos(e) * sp;
      p.life = life * (0.65 + Math.random() * 0.6);
      p.maxLife = p.life;
      p.gravity = gravity;
      p.r = c.r;
      p.g = c.g;
      p.b = c.b;
    }
  }

  spawnRing(x: number, y: number, z: number, colorHex: number, maxScale = 12, duration = 0.65) {
    const mat = new T.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: T.DoubleSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const mesh = new T.Mesh(new T.RingGeometry(0.68, 1.0, 32), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.25, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, life: duration, maxLife: duration, maxScale });
  }

  triggerVortex(x: number, y: number, z: number) {
    this.vortexMesh.position.set(x, y + 9, z);
    this.vortexMesh.visible = true;
    this.vortexLife = 2.1;
  }

  update(
    dt: number,
    time: number,
    px: number,
    py: number,
    pz: number,
    shieldAlpha: number,
    nightFactor: number,
    isStorm: boolean,
    firePositions: { x: number; y: number; z: number }[]
  ) {
    // Emit gentle campfire / brazier sparks near player
    if (Math.random() < 0.45) {
      for (let i = 0; i < firePositions.length; i++) {
        const f = firePositions[i];
        if (Math.abs(f.x - px) > 75 || Math.abs(f.z - pz) > 75) continue;
        if (Math.random() < 0.35) {
          this.burst(f.x, f.y + 0.7, f.z, 0xff9f1c, 1, 1.4, 0.8, 1.8);
        }
      }
    }

    // Update particle pool
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        pos[i * 3 + 1] = -9999;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const k = p.life / p.maxLife;
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      col[i * 3] = p.r * k;
      col[i * 3 + 1] = p.g * k;
      col[i * 3 + 2] = p.b * k;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;

    // Expanding rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      const s = 0.8 + t * r.maxScale;
      r.mesh.scale.setScalar(s);
      r.mesh.material.opacity = (1 - t) * 0.85;
    }

    // Shield dome
    if (shieldAlpha > 0.01) {
      this.shieldMesh.visible = true;
      this.shieldMesh.position.set(px, py + 1.05, pz);
      this.shieldMesh.rotation.y = time * 1.4;
      this.shieldMesh.material.opacity = 0.18 + Math.sin(time * 8) * 0.05;
    } else {
      this.shieldMesh.visible = false;
    }

    // Hurakán vortex
    if (this.vortexLife > 0) {
      this.vortexLife -= dt;
      const k = Math.max(0, this.vortexLife / 2.1);
      this.vortexMesh.rotation.y += dt * 9.5;
      this.vortexMesh.scale.set(0.8 + (1 - k) * 0.6, 1, 0.8 + (1 - k) * 0.6);
      this.vortexMesh.material.opacity = Math.sin(k * Math.PI) * 0.42;
      if (this.vortexLife <= 0) this.vortexMesh.visible = false;
    }

    // Fireflies at night
    const ffMat = this.fireflies.material as T.PointsMaterial;
    ffMat.opacity = nightFactor * 0.85;
    this.fireflies.visible = nightFactor > 0.08;
    if (this.fireflies.visible) {
      this.fireflies.position.set(px, Math.max(0, py - 1), pz);
      this.fireflies.rotation.y = time * 0.05;
    }

    // Rain
    this.rain.visible = isStorm;
    if (isStorm) {
      this.rain.position.set(px, py, pz);
      for (let i = 0; i < this.rainPos.length; i += 6) {
        this.rainPos[i + 1] -= dt * 36;
        this.rainPos[i + 4] -= dt * 36;
        if (this.rainPos[i + 1] < -4) {
          const ny = 24 + Math.random() * 10;
          this.rainPos[i + 1] = ny;
          this.rainPos[i + 4] = ny - 1.4;
        }
      }
      (this.rain.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
    }
  }
}
