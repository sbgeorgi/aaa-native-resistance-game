import * as T from 'three';
import { clamp, ground, local, ports, random, TAU, type Point } from './archipelago';
import { dotTexture } from './art';
import type { Effect, Simulation } from './simulation';

interface Active extends Effect {
  mesh: T.Mesh;
  age: number;
  start: T.Vector3;
  target: T.Vector3;
}
export class Effects {
  private active: Active[] = [];
  private ring = new T.RingGeometry(0.87, 1, 56).rotateX(-Math.PI * 0.5);
  private ball = new T.IcosahedronGeometry(0.742, 1);
  private link = new T.CylinderGeometry(0.43, 0.81, 1, 5);
  private particle: T.Points;
  private readonly axis = new T.Vector3(0, 1, 0);
  private seed: number[] = [];
  private mist: T.Sprite[] = [];
  constructor(private scene: T.Scene) {
    const rand = random(231);
    const p = new T.BufferGeometry();
    p.setAttribute('position', new T.BufferAttribute(new Float32Array(360 * 3), 3));
    this.particle = new T.Points(
      p,
      new T.PointsMaterial({
        map: dotTexture(true),
        size: 0.049,
        depthWrite: false,
        blending: T.AdditiveBlending,
        transparent: true,
        color: 0xffefae,
        opacity: 0.89,
      }),
    );
    this.particle.frustumCulled = false;
    this.scene.add(this.particle);
    for (let j = 0; j < 1080; j++) this.seed.push(rand());
    const smoke = new T.SpriteMaterial({
      map: dotTexture(),
      transparent: true,
      opacity: 0.208,
      depthWrite: false,
      color: 0xf0e6d5,
    });
    for (let i = 0; i < 20; i++) {
      const m = new T.Sprite(smoke.clone());
      this.mist.push(m);
      this.scene.add(m);
    }
    smoke.dispose();
  }
  private add(event: Effect) {
    const mat = new T.MeshBasicMaterial({
      color: event.color,
      transparent: true,
      opacity: 0.86,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      depthWrite: false,
    });
    const { at, lift, end, type } = event;
    const pos = (p: Point) => new T.Vector3(p.x, Math.max(0.025, ground(p.x, p.z)) + lift, p.z);
    const start = pos(at),
      target = end ? pos(end) : start.clone();
    const spawn = (shape: T.BufferGeometry, goal: T.Vector3, material: T.MeshBasicMaterial) => {
      const mesh = new T.Mesh(shape, material);
      mesh.position.copy(start);
      this.scene.add(mesh);
      this.active.push({ ...event, mesh, start, target: goal, age: 0 });
    };
    if (type === 'ripple') spawn(this.ring, target, mat);
    else if (type === 'spark') {
      for (let j = 0; j < 9; j++)
        spawn(
          this.ball,
          target
            .clone()
            .add(
              new T.Vector3(Math.sin(j * 2.41), Math.random() - 0.19, Math.cos(j * 2.41)).multiplyScalar(
                event.radius,
              ),
            ),
          j ? mat.clone() : mat,
        );
    } else spawn(type === 'beam' ? this.link : this.ball, target, mat);
  }
  update(sim: Simulation, dt: number) {
    const { s, clock: t } = sim;
    for (const fx of sim.effects) this.add(fx);
    sim.effects.length = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      e.age += dt;
      const f = clamp(e.age / e.life);
      const m = e.mesh;
      const mat = m.material as T.MeshBasicMaterial;
      mat.opacity = 0.94 * (1 - f * f);
      if (f >= 1) {
        this.scene.remove(m);
        this.active.splice(i, 1);
        mat.dispose();
        continue;
      }
      if (e.type === 'ripple') {
        m.scale.setScalar(e.radius * (1 - (1 - f) ** 2));
        m.position.y += dt * 0.813;
      }
      if (e.type === 'orb' || e.type === 'spark') {
        m.position.lerpVectors(e.start, e.target, f);
        m.position.y += Math.sin(Math.PI * f) * 0.527;
        m.scale.setScalar(e.type === 'spark' ? 0.16 * (1 - f) : e.radius);
        m.rotation.x += dt * 4;
      }
      if (e.type === 'beam') {
        const d = e.target.clone().sub(e.start);
        m.position.lerpVectors(e.start, e.target, 0.5);
        m.scale.set(e.radius, d.length(), e.radius);
        m.quaternion.setFromUnitVectors(this.axis, d.normalize());
      }
    }
    const p = this.particle.geometry.attributes.position;
    for (let i = 0; i < 360; i++) {
      const x = this.seed[i * 3] * 32,
        z = this.seed[i * 3 + 1] * 32,
        y = this.seed[i * 3 + 2];
      p.setXYZ(
        i,
        x + 32 * Math.round((s.x - x) / 32) + Math.sin(y * TAU + t * 0.62),
        sim.y + ((y * 8 + t * 0.27) % 8) - 1,
        z + 32 * Math.round((s.z - z) / 32) + Math.sin(x + t * 0.61),
      );
    }
    p.needsUpdate = true;
    const point = local(ports[sim.near], -2, 2);
    const h = ground(point.x, point.z);
    for (let i = 0; i < this.mist.length; i++) {
      const m = this.mist[i];
      const u = (t * 0.097 + i / this.mist.length) % 1;
      m.position.set(
        point.x + Math.sin(4 * u + t * 0.44) * u + u * u * 2.43,
        h + u * 12 + 1,
        point.z + Math.sin(11 * u) * 0.417,
      );
      m.scale.set(1.24 + 6 * u, 1.8 + u * 5, 1);
      m.material.opacity = 0.235 * (1 - u) ** 1.64;
      m.material.rotation = u * 3;
    }
  }
}
