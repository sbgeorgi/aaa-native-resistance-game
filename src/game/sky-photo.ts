// The sky as photographed (0.30): three real panoramas (CC0, Poly Haven, packed by tools/scans/pack-scans.py) hold the upper half of the sky,
// horizon at the bottom edge. Day is trade-wind cumulus with its baked sun removed, so the game hangs its own; the golden hour turns with
// the game's sun, so its glow sits round the disc; the storm is a real overcast. One function serves the dome, the sea and the light probe.
export const SKY_GLSL = /* glsl */ `
  uniform sampler2D skyDay, skyGold, skyStorm;
  // a photograph clips: what was brighter than its white is given back, or lit clouds look like paper
  vec3 skyLight3(vec3 c, float gain) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return c * gain * (1.0 + 1.35 * smoothstep(0.5, 0.96, l) * l);
  }
  vec3 skyPhoto(vec3 d, vec3 sun, float sunset, float storm, float t) {
    float az = atan(d.x, -d.z) / 6.2831853, el = asin(clamp(d.y, 0.0, 1.0)) / 1.5707963, sunAz = atan(sun.x, -sun.z) / 6.2831853;
    el = 0.004 + 0.992 * el;
    float gold = smoothstep(0.2, 0.6, sunset), dark = smoothstep(0.08, 0.6, storm);
    vec3 c = vec3(0.0);
    if (gold < 0.999 && dark < 0.999) c = skyLight3(texture2D(skyDay, vec2(az + 0.12 + t * 0.00022, el)).rgb, 1.62) * vec3(0.90, 1.0, 1.05);
    if (gold > 0.001 && dark < 0.999) {
      // the picture's sun stands 7.9 degrees up: the heights are stretched so that it stands where the game's does
      float se = max(0.03, asin(clamp(sun.y, 0.0, 1.0)) / 1.5707963), eg = el < se ? el * 0.0878 / se : 0.0878 + (el - se) * 0.9122 / (1.0 - se);
      vec3 g = skyLight3(texture2D(skyGold, vec2(az - sunAz + 0.6069, eg)).rgb, 1.7);
      g *= mix(vec3(1.10, 0.97, 0.88), vec3(0.94, 0.99, 1.06), smoothstep(0.0, 0.5, el));
      c = mix(c, g, gold);
    }
    if (dark > 0.001) c = mix(c, texture2D(skyStorm, vec2(az - sunAz + 0.4692 + t * 0.0006, el)).rgb * vec3(0.50, 0.56, 0.63), dark);
    return c;
  }
`
