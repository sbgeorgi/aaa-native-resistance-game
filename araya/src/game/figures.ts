import * as T from 'three'
import { type Assets, model, radial } from './assets'
import { clamp, lerp, type Point } from './geography'

let contact: T.MeshBasicMaterial | undefined

export class Figure {
  body: T.Mesh<T.BufferGeometry, T.MeshPhongMaterial>
  shade: T.Mesh
  mat: T.MeshPhongMaterial
  private spine: T.Object3D
  private head: T.Object3D
  private joints: { arm: T.Object3D; hand: T.Object3D; leg: T.Object3D; knee: T.Object3D }[]
  private pace = 0
  private stride = 0
  private foe: boolean
  swimming = false
  jumping = false
  sitting = false
  casting = 0
  recoil = 0

  constructor(assets: Assets, scene: T.Scene, name: 'hero' | 'invader' | 'islander', seed = 0) {
    this.body = model(assets, name)
    this.foe = name === 'invader'
    this.stride = seed * 12.41
    this.mat = this.body.material.clone()
    this.mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float edge = 1.0 - max(.0, dot(normalize(vViewPosition), normal));
        float sun = max(0.,dot(normal,normalize(mat3(viewMatrix)*vec3(-.56,.68,-.89))));
        outgoingLight += vec3(1.,.553,.18)*pow(edge,3.)*(.043+sun*.54);
        #include <opaque_fragment>
      `,
      )
    }
    if (this.foe) {
      this.mat.specular.setHex(0x393732)
      this.mat.shininess = 19
    }
    this.body.traverse((o) => {
      if (o instanceof T.Mesh) o.material = this.mat
      o.layers.set(1)
    })
    const joint = (part: string) => this.body.getObjectByName(name + part)!
    this.spine = joint('Spine')
    this.head = joint('Head')
    this.joints = ['L', 'R'].map((s) => ({
      arm: joint('Arm' + s),
      hand: joint('Low' + s),
      leg: joint('Leg' + s),
      knee: joint('Knee' + s),
    }))
    if (!contact)
      contact = new T.MeshBasicMaterial({
        map: radial(['#140900bb', '#180c0244', '#18080000']),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      })
    this.shade = new T.Mesh(new T.PlaneGeometry(1.16, 0.94).rotateX(-Math.PI / 2), contact)
    this.shade.layers.set(1)
    scene.add(this.body, this.shade)
  }

  hide() {
    this.shade.visible = this.body.visible = false
  }

  update(p: Point, floor: number, y: number, yaw: number, velocity: number, time: number, dt: number) {
    this.pace = lerp(this.pace, clamp(velocity / 3.42, 0, 1), Math.min(1, dt * 11))
    this.stride += dt * (velocity > 5 ? 13.45 : 6.52 + this.pace * 3.31)
    const walk = this.pace,
      step = Math.sin(this.stride),
      lift = Math.cos(this.stride)
    const idle = Math.sin(time * 2.15 + this.stride * 0.12)
    const cast = Math.sin(this.casting * Math.PI) ** 0.71
    const back = Math.sin(this.recoil * Math.PI)
    this.recoil = Math.max(0, this.recoil - dt * 3.8)
    this.casting = Math.max(0, this.casting - dt * 2.18)
    this.mat.emissive.setRGB(back * 0.55, back * 0.117 + cast * 0.065, cast * (this.foe ? 0.016 : 0.133))
    this.shade.visible = floor > 0.015 && !this.sitting
    this.shade.position.set(p.x, floor + 0.052, p.z)
    this.shade.rotation.y = -yaw
    this.body.visible = true
    this.body.position.set(p.x, y + walk * 0.054 * Math.abs(step), p.z)
    this.body.rotation.y = -yaw
    this.spine.rotation.set(
      -walk * 0.188 - back * -0.231 + idle * 0.014,
      step * walk * 0.165 - cast * 0.34,
      lift * walk * 0.046,
    )
    this.spine.position.y = 0.924 + idle * 0.009
    this.head.rotation.set(walk * 0.134 + idle * 0.041, Math.sin(time * 0.592) * 0.084, 0)
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1,
        swing = side * step * walk
      const { arm, hand, leg, knee } = this.joints[i]
      let thigh = swing * 0.67 - walk * 0.027,
        shin = -Math.max(0, side * lift) * walk * 0.879
      let shoulder = -swing * 0.68 + 0.053,
        elbow = 0.128 + walk * 0.45,
        roll = side * (0.112 + walk * 0.119)
      if (this.swimming) {
        thigh = 0.67 + swing * 0.52
        shin = -0.69
        roll = side * 1.344
        shoulder = swing * 2
        elbow = 0.15
        this.spine.rotation.x = -0.386
      } else if (this.sitting) {
        thigh = 1.32
        shin = -0.92
        shoulder = 0.72
        elbow = 0.61
      } else if (this.jumping) {
        thigh = 0.484 + side * 0.411
        shin = -0.923
        roll = side * 0.851
        shoulder = -0.37
      }
      if (side === 1 || this.foe) {
        shoulder = lerp(shoulder, 1.61, cast)
        elbow = lerp(elbow, 0.15, cast)
        roll += side * cast * 0.13
      } else roll -= cast * 0.56
      leg.rotation.x = thigh
      knee.rotation.x = shin
      arm.rotation.set(shoulder, -side * 0.16, roll)
      hand.rotation.x = elbow
    }
  }
}
