import * as T from 'three'

// Sun shadows with a real penumbra: crisp where a thing touches the ground, soft where it falls from high up (PCSS). The average height
// of what blocks the light is looked up first, then the filter widens with it; every tap follows the receiver's own slope, so a wide
// filter does not shade the surface with itself. It takes the place of three's fixed 3 x 3 filter in every lit material at once.
// Sizes are in map units for the sun's shadow camera in engine.ts: 68 m wide, 259 m deep.
const body = (search: number, taps: number) => /* glsl */ `
      float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float texel = 1.0 / shadowMapSize.x, blockers = 0.0, above = 0.0;
      for (int i = 0; i < ${search}; i++) {
        float a = turn + float(i) * 2.3999632, r = sqrt((float(i) + 0.5) / ${search}.0) * 0.0085;
        vec2 o = vec2(cos(a), sin(a)) * r;
        float z = unpackRGBAToDepth(textureLod(shadowMap, shadowCoord.xy + o, 0.0)), here = shadowCoord.z + dot(o, softSlope) - r * 0.05;
        if (z < here) { blockers += 1.0; above += here - z; }
      }
      if (blockers > 0.5) {
        float wide = clamp(above / blockers * 0.13, 1.1 * texel, 0.0095);
        shadow = 0.0;
        for (int i = 0; i < ${taps}; i++) {
          float a = turn + 1.3 + float(i) * 2.3999632, r = sqrt((float(i) + 0.5) / ${taps}.0) * wide;
          vec2 o = vec2(cos(a), sin(a)) * r;
          shadow += clamp((unpackRGBAToDepth(textureLod(shadowMap, shadowCoord.xy + o, 0.0)) - (shadowCoord.z + dot(o, softSlope) - r * 0.05)) * 6000.0 + 1.0, 0.0, 1.0);
        }
        shadow *= 1.0 / ${taps}.0;
      }
`
let on = false
/** Call before the first material compiles. rich: more taps, for the Cinematic setting. */
export function softShadows(rich: boolean) {
  if (on) return
  const chunk = T.ShaderChunk.shadowmap_pars_fragment
  const start = chunk.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), end = chunk.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', start)
  const slope = 'shadowCoord.z += shadowBias;'
  if (start < 0 || end < 0 || !chunk.includes(slope)) return console.warn('soft shadows: three changed its shadow chunk, its own filter stays')
  on = true
  T.ShaderChunk.shadowmap_pars_fragment = (chunk.slice(0, start) + '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\n' + body(rich ? 8 : 5, rich ? 18 : 11) + chunk.slice(end)).replace(slope, `${slope}
    // depth change per unit of map, from the screen: how the receiver leans toward the light
    vec3 softX = dFdx( shadowCoord.xyz ), softY = dFdy( shadowCoord.xyz );
    float softDet = softX.x * softY.y - softX.y * softY.x;
    vec2 softSlope = abs( softDet ) > 1e-14 ? clamp( vec2( softY.y * softX.z - softX.y * softY.z, softX.x * softY.z - softY.x * softX.z ) / softDet, -0.7, 0.7 ) : vec2( 0.0 );`)
}
