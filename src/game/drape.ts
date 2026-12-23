import * as T from 'three'
import { Spring, clamp } from './physics'

export const clothClock = { value: 0 }
const Q = new T.Quaternion(), V = new T.Vector3()

// Cloth and hair held along a top edge. The free end hangs where gravity and the air push it, seen from the body that carries it,
// so it trails at a run, swings over the head in a roll and lies along the ground with a fallen body. It bends along an arc: its length never changes.
export class Drape {
  private readonly bend = { value: new T.Vector3() } // pitch away from the back, roll to the right, wave strength
  private readonly pitch = new Spring()
  private readonly side = new Spring()
  private readonly at = new T.Vector3()
  // `top`: where it is held, `length`: how far it hangs, both in the piece's own space; `drag`: how easily air lifts it
  constructor(private readonly piece: T.Object3D, top: number, length: number, private readonly drag = 1) {
    const held = { value: new T.Vector2(top, length) } // uniforms, not numbers in the source: every garment shares one shader
    piece.traverse((m) => {
      if (!(m instanceof T.Mesh)) return
      const from = m.material as T.MeshStandardMaterial,
        mat = from.clone(),
        key = from.customProgramCacheKey()
      mat.onBeforeCompile = (s, gl) => {
        from.onBeforeCompile(s, gl)
        s.uniforms.uBend = this.bend
        s.uniforms.uClock = clothClock
        s.uniforms.uHeld = held
        s.vertexShader = 'uniform vec3 uBend; uniform float uClock; uniform vec2 uHeld;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float hang = clamp((uHeld.x - position.y) / uHeld.y, 0.0, 1.15), far = hang * uHeld.y, behind = mix(0.15, 1.0, smoothstep(-0.1, 0.1, position.z));
        float wave = (sin(uClock * 7.3 + position.x * 7.0 - hang * 4.2) * 0.12 + sin(uClock * 4.7 - position.x * 4.0 - hang * 2.6) * 0.09) * uBend.z;
        float a = (uBend.x + wave) * hang * behind, b = uBend.y * hang * behind, s1 = abs(a) < 0.01 ? 1.0 : sin(a) / a;
        transformed.y += far * (1.0 - s1 * cos(b * 0.5)); transformed.z += far * (abs(a) < 0.01 ? a * 0.5 : (1.0 - cos(a)) / a); transformed.x += far * sin(b * 0.5);`)
      }
      mat.customProgramCacheKey = () => key + '|drape'
      m.material = mat
    })
  }
  // vel: how fast the body moves through the air (m/s); wind: 0 calm .. 2 storm; slack: 1 in air, under 1 in water where cloth floats
  step(dt: number, vel: T.Vector3, wind = 1, weight = 1) {
    this.piece.parent!.getWorldQuaternion(Q).invert()
    // carried elsewhere in one step (a respawn, a voyage): the cloth starts at rest there, not in the fallen body's bend
    const jumped = this.piece.getWorldPosition(V).distanceToSquared(this.at) > 9
    this.at.copy(V)
    const speed = vel.length(), push = (0.05 + speed * 0.011) * this.drag
    V.set(-vel.x * push, -weight - vel.y * push, -vel.z * push).applyQuaternion(Q)
    const up = Math.hypot(V.y, V.z) < 0.02 ? 0 : Math.atan2(V.z, -V.y)
    // twice the lean of the pull: the arc's chord points along the pull, its tip further on. A pull straight up may flip sign, so stay on the side it is on.
    const pitch = clamp((up < -2 ? up + Math.PI * 2 : up) * 2, -0.35, 3), roll = clamp(Math.atan2(V.x, Math.hypot(V.y, V.z)) * 2, -1.2, 1.2)
    if (jumped) { this.pitch.set(pitch); this.side.set(roll) }
    this.bend.value.set(this.pitch.step(pitch, 1.9, 0.5, dt), this.side.step(roll, 1.7, 0.5, dt), (0.25 + speed * 0.12) * wind)
  }
}
