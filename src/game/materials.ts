import * as T from 'three'

// Dither away only the leaf pixels that sit right against the camera lens (from the 0.13 Living World pass).
// Nothing is removed from the world; the camera simply stops filling the screen with one blurred frond.
// range: metres, or a GLSL float (a uniform) for a fade set at run time. A long range fades over its last 2.5 m only: a wide dithered band reads as halftone dots.
export function clearLens(fragment: string, range: number | string) {
  const far = typeof range === 'number' ? range.toFixed(2) : range
  return fragment.replace('#include <alphatest_fragment>', `
    #include <alphatest_fragment>
    float coverage = smoothstep(max(.28, ${far} - 2.5), ${far}, gl_FragCoord.w > 0.0 ? 1.0 / gl_FragCoord.w : 32.0);
    float lensPixel = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    if (coverage < lensPixel) discard;
  `)
}

// Lays a texture's light and dark over a flat-colour material from three sides, for models without UVs (the 0.20 site props).
// Only the texture's brightness against its own average (its smallest mip) is used, so the material keeps its colour and tone.
export const grained = new WeakMap<T.Material, { map: T.Texture; scale: number; depth: number }>() // what still-merge.ts bakes per part
export function grain(material: T.MeshStandardMaterial, map: T.Texture, scale: number, depth = 1) {
  grained.set(material, { map, scale, depth })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: map }
    shader.uniforms.grainScale = { value: scale }
    shader.uniforms.grainDepth = { value: depth }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 grainPoint;\nvarying vec3 grainAxis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngrainPoint = position; grainAxis = normal;')
    shader.fragmentShader = `varying vec3 grainPoint;\nvarying vec3 grainAxis;\nuniform sampler2D grainMap;\nuniform float grainScale, grainDepth;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>\n${grainShade('grainScale', 'grainDepth')}`)
  }
  // scale and depth are uniforms: every grained material shares one shader
  material.customProgramCacheKey = () => 'grain'
}
export const grainShade = (scale: string, depth: string) => `
      vec3 gw = pow(abs(normalize(grainAxis)), vec3(4.)); gw /= max(.0001, gw.x + gw.y + gw.z);
      vec3 gp = grainPoint * ${scale};
      vec3 gt = texture2D(grainMap, gp.zy).rgb * gw.x + texture2D(grainMap, gp.xz).rgb * gw.y + texture2D(grainMap, gp.xy).rgb * gw.z;
      float gl = dot(gt, vec3(.333)) / max(.02, dot(textureLod(grainMap, vec2(.5), 12.).rgb, vec3(.333)));
      diffuseColor.rgb *= mix(1., gl, ${depth});`

// Triplanar world-space stone (0.13 Living World): no UV stretch on scaled boulders, damp moss in the low seams.
export function weatheredStone(albedo: T.Texture, normal: T.Texture, roughness: T.Texture, mottling: T.Texture,
  tone: number, density: number, compact: boolean) {
  const stone = new T.MeshStandardMaterial({ color: tone, roughness: .94, metalness: 0, envMapIntensity: .61 })
  stone.onBeforeCompile = (shader) => {
    shader.uniforms.stoneMap = { value: albedo }
    shader.uniforms.stoneNormal = { value: normal }
    shader.uniforms.stoneRough = { value: roughness }
    shader.uniforms.stoneCloud = { value: mottling }
    const vary = 'varying vec3 stonePoint; varying vec3 stoneAxis;\n'
    shader.vertexShader = vary + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 wp = vec4(transformed, 1.0);
      vec3 wn = objectNormal;
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
        wn = mat3(instanceMatrix) * wn;
      #endif
      stonePoint = (modelMatrix * wp).xyz;
      stoneAxis = normalize(mat3(modelMatrix) * wn);
      #include <project_vertex>
    `)
    shader.fragmentShader = vary + `uniform sampler2D stoneMap, stoneNormal, stoneRough, stoneCloud;\n` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 pStone = stonePoint * ${density.toFixed(3)};
      vec3 sw = pow(abs(normalize(stoneAxis)), vec3(5.0));
      sw /= max(.0001, dot(sw, vec3(1.0)));
      vec3 weather = texture2D(stoneMap, pStone.zy).rgb * sw.x + texture2D(stoneMap, pStone.xz).rgb * sw.y + texture2D(stoneMap, pStone.xy).rgb * sw.z;
      float darkSeams = texture2D(stoneCloud, stonePoint.xz * .063 + stonePoint.y * .061).r;
      float growth = smoothstep(.43,.74,darkSeams) * (.26 + .74 * clamp(stoneAxis.y,0.,1.));
      diffuseColor.rgb *= mix(weather, weather * vec3(.63,.79,.58), growth * .62);
    `)
    if (!compact) shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        float cracks = texture2D(stoneRough, pStone.zy).r * sw.x + texture2D(stoneRough, pStone.xz).r * sw.y + texture2D(stoneRough, pStone.xy).r * sw.z;
        roughnessFactor = clamp(.21+.72*cracks + .09*growth, .4, .98);
      `)
      .replace('#include <normal_fragment_maps>', `
        vec2 nsX = texture2D(stoneNormal, pStone.zy).rg*2.0-1.0;
        vec2 nsY = texture2D(stoneNormal, pStone.xz).rg*2.0-1.0;
        vec2 nsZ = texture2D(stoneNormal, pStone.xy).rg*2.0-1.0;
        vec3 grain = vec3(0., nsX.y, nsX.x)*sw.x + vec3(nsY.x,0.,nsY.y)*sw.y + vec3(nsZ.x,nsZ.y,0.)*sw.z;
        grain -= stoneAxis * dot(grain, stoneAxis);
        normal = normalize(normal + mat3(viewMatrix) * grain * .68);
      `)
  }
  stone.customProgramCacheKey = () => `tideborn-stone-${albedo.uuid}-${density}-${compact}`
  return stone
}

/** Rounds what was exported facet by facet: corners that share a place share a normal, unless their faces meet at more than `crease` radians. */
export function soften(g: T.BufferGeometry, crease = 1.12) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), index = g.index
  if (!p || !n || g.userData.softened) return
  g.userData.softened = true
  const corners = index ? index.count : p.count, faces = (corners / 3) | 0, at = (k: number) => (index ? index.getX(k) : k)
  // the cell size follows the model's own units (quantized files are not in metres)
  g.boundingBox ?? g.computeBoundingBox()
  const size = g.boundingBox!.getSize(new T.Vector3()), fine = 16384 / Math.max(size.x, size.y, size.z, 1e-6)
  // a plain open-addressed table: a Map here cost most of the load time
  let slots = 1
  while (slots < p.count * 2) slots *= 2
  const table = new Int32Array(slots), cell = new Int32Array(p.count * 3), group = new Uint32Array(p.count)
  let cells = 0
  for (let i = 0; i < p.count; i++) {
    const x = Math.round(p.getX(i) * fine), y = Math.round(p.getY(i) * fine), z = Math.round(p.getZ(i) * fine)
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (slots - 1)
    for (let id = table[h]; ; id = table[h]) {
      if (!id) { cell[cells * 3] = x; cell[cells * 3 + 1] = y; cell[cells * 3 + 2] = z; table[h] = ++cells; group[i] = cells - 1; break }
      if (cell[id * 3 - 3] === x && cell[id * 3 - 2] === y && cell[id * 3 - 1] === z) { group[i] = id - 1; break }
      h = (h + 1) & (slots - 1)
    }
  }
  const fn = new Float32Array(faces * 3), start = new Uint32Array(cells + 1)
  for (let f = 0; f < faces; f++) {
    const a = at(f * 3), b = at(f * 3 + 1), c = at(f * 3 + 2)
    const ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), uz = p.getZ(b) - p.getZ(a), vx = p.getX(c) - p.getX(a), vy = p.getY(c) - p.getY(a), vz = p.getZ(c) - p.getZ(a)
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1
    fn[f * 3] = x / l; fn[f * 3 + 1] = y / l; fn[f * 3 + 2] = z / l
    start[group[a] + 1]++; start[group[b] + 1]++; start[group[c] + 1]++
  }
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1]
  const list = new Uint32Array(faces * 3), fill = start.slice()
  for (let f = 0; f < faces; f++) for (let k = 0; k < 3; k++) list[fill[group[at(f * 3 + k)]]++] = f
  const out = new Float32Array(p.count * 3), limit = Math.cos(crease)
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i)
    let x = 0, y = 0, z = 0
    for (let k = start[group[i]]; k < start[group[i] + 1]; k++) {
      const f = list[k] * 3, d = fn[f] * nx + fn[f + 1] * ny + fn[f + 2] * nz
      // both sides of a sheet count toward the side that asks
      if (Math.abs(d) > limit) { const s = d < 0 ? -1 : 1; x += fn[f] * s; y += fn[f + 1] * s; z += fn[f + 2] * s }
    }
    const l = Math.sqrt(x * x + y * y + z * z)
    out[i * 3] = l > 1e-12 ? x / l : nx; out[i * 3 + 1] = l > 1e-12 ? y / l : ny; out[i * 3 + 2] = l > 1e-12 ? z / l : nz
  }
  g.setAttribute('normal', new T.BufferAttribute(out, 3))
}

// Fur and hide up close: a scan laid from three sides in the model's own rest space, so it rides along with a skinned body, with a soft
// rim of loose hairs. It fades out by 14 m, where a hair is far below a pixel. Chains any onBeforeCompile the material already has.
export function peltGrain(material: T.MeshStandardMaterial, map: T.Texture, normal: T.Texture, o: { scale: number; depth: number; relief: number; coat: boolean }) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey()
  const { scale, depth, relief, coat } = o, flank = coat ? 'yz' : 'zy' // coat: hair combed along the body (z), so the flanks turn the picture
  material.onBeforeCompile = (shader, gl) => {
    before.call(material, shader, gl)
    for (const chunk of ['begin_vertex', 'project_vertex']) if (!shader.vertexShader.includes(`#include <${chunk}>`)) throw new Error('peltGrain: no ' + chunk)
    for (const chunk of ['color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'lights_fragment_end']) if (!shader.fragmentShader.includes(`#include <${chunk}>`)) throw new Error('peltGrain: no ' + chunk)
    shader.uniforms.peltMap = { value: map }
    shader.uniforms.peltNormal = { value: normal }
    const vary = 'varying vec3 peltPoint; varying vec3 peltAxis; varying float peltFar;\n'
    shader.vertexShader = vary + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npeltPoint = position; peltAxis = normal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\npeltFar = -mvPosition.z;')
    shader.fragmentShader = `${vary}uniform sampler2D peltMap, peltNormal;\nvec3 peltW; float peltL = 1.; float peltOn = 0.;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        peltOn = 1. - smoothstep(6., 14., peltFar);
        peltW = pow(abs(normalize(peltAxis)), vec3(5.)); peltW /= max(.0001, peltW.x + peltW.y + peltW.z);
        if (peltOn > .01) {
          vec3 pp = peltPoint * ${scale.toFixed(3)};
          vec3 pt = texture2D(peltMap, pp.${flank}).rgb * peltW.x + texture2D(peltMap, pp.xz).rgb * peltW.y + texture2D(peltMap, pp.xy).rgb * peltW.z;
          peltL = dot(pt, vec3(.333)) / max(.02, dot(textureLod(peltMap, vec2(.5), 12.).rgb, vec3(.333)));
          diffuseColor.rgb *= mix(1., clamp(peltL, .3, 1.9), ${depth.toFixed(2)} * peltOn);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (1. - peltL) * .22 * peltOn, .08, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (peltOn > .01) {
          vec3 pq = peltPoint * ${scale.toFixed(3)};
          vec2 fx = texture2D(peltNormal, pq.${flank}).xy * 2. - 1., fy = texture2D(peltNormal, pq.xz).xy * 2. - 1., fz = texture2D(peltNormal, pq.xy).xy * 2. - 1.;
          vec3 fg = ${coat ? 'vec3(0., fx.x, fx.y)' : 'vec3(0., fx.y, fx.x)'} * peltW.x + vec3(fy.x, 0., fy.y) * peltW.y + vec3(fz.x, fz.y, 0.) * peltW.z;
          // tangent directions from the screen: right for a posed body, whose rest-space axes no longer match the view
          vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition), dr1 = dFdx(peltPoint), dr2 = dFdy(peltPoint);
          vec3 vb = dp1 * (dot(fg, dr1) / max(dot(dr1, dr1), 1e-9)) + dp2 * (dot(fg, dr2) / max(dot(dr2, dr2), 1e-9));
          float vl = length(vb); if (vl > 1e-6) { vb *= min(1., length(fg) / vl); normal = normalize(normal + (vb - normal * dot(vb, normal)) * ${relief.toFixed(2)} * peltOn); }
        }`)
    if (coat) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float fuzz = pow(1. - saturate(dot(nonPerturbedNormal, normalize(vViewPosition))), 3.) * clamp(peltL, .5, 1.6);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * fuzz * .55;
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * fuzz * .3 * saturate(dot(normal, directionalLights[0].direction) + .5);
        #endif`)
  }
  material.customProgramCacheKey = () => `${key}-pelt-${scale}-${depth}-${relief}-${coat}`
  return material
}
