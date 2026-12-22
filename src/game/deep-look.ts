// 0.26 How the sea floor looks from inside it: fog by the eye's depth, and one patch that drains the colour with depth
import * as T from 'three'
import { HOLE, type DeepSite } from './deep-sites'
import { mix, smooth, type Point } from './world'

/** Caustic time for every tinted material; DeepView sets it */
export const deepClock = { value: 0 }

const TMP = new T.Color()
/** Writes the water's colour into `color` and returns the FogExp2 density. `near` finds the blue hole, `silt` is Deep.boss.silt */
export function deepFog(color: T.Color, eye: Point & { y: number }, near?: readonly DeepSite[], silt = 0) {
  const thick = 1 + .8 * silt
  if (near && eye.y < -12)
    for (const a of near)
      if (a.kind === 'hole' && Math.hypot(eye.x - a.x, eye.z - a.z) < HOLE.r + 1) {
        color.setHex(0x04121c)
        return .075 * thick
      }
  const mid = smooth(-4, -6, eye.y), low = smooth(-10, -12, eye.y)
  color.setHex(0x1f8f9a).lerp(TMP.setHex(0x144b5a), mid).lerp(TMP.setHex(0x0b2a3c), low)
  return mix(mix(.034, .046, mid), .058, low) * thick
}

/** rgb *= exp(-k * depth), plus caustics that are gone by 10 m. Chains with a patch the material already has */
export function deepTint(m: T.Material) {
  if (m.userData.deepTint) return
  m.userData.deepTint = true
  const before = m.onBeforeCompile, key = m.customProgramCacheKey()
  m.onBeforeCompile = (s, renderer) => {
    before.call(m, s, renderer)
    s.uniforms.deepTime = deepClock
    s.vertexShader = 'varying vec3 vDeep;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  vec4 deepP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  deepP = instanceMatrix * deepP;
  #endif
  vDeep = (modelMatrix * deepP).xyz;`)
    s.fragmentShader = 'uniform float deepTime;\nvarying vec3 vDeep;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `float deepY = max(0.0, -vDeep.y);
  vec2 deepQ = vDeep.xz * 1.9 + vDeep.y * 0.6;
  float deepA = sin(deepQ.x + 1.7 * sin(deepQ.y * 0.7 + deepTime * 0.9));
  float deepB = sin(deepQ.y * 1.1 - 1.5 * sin(deepQ.x * 0.6 - deepTime * 0.7));
  float deepC = pow(1.0 - 0.5 * abs(deepA + deepB), 5.0) * smoothstep(0.05, 0.8, deepY) * (1.0 - smoothstep(3.0, 10.0, deepY));
  outgoingLight += vec3(0.22, 0.68, 0.74) * diffuseColor.rgb * deepC * 0.8;
  outgoingLight *= exp(-vec3(0.14, 0.04, 0.02) * deepY);
  #include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'deep|' + key
}
