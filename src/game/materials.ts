import * as T from 'three'

// Dither away only the leaf pixels that sit right against the camera lens (from the 0.13 Living World pass).
// Nothing is removed from the world; the camera simply stops filling the screen with one blurred frond.
// range: metres, or a GLSL float (a uniform) for a fade set at run time. A long range fades over its last 10 m only.
export function clearLens(fragment: string, range: number | string) {
  const far = typeof range === 'number' ? range.toFixed(2) : range
  return fragment.replace('#include <alphatest_fragment>', `
    #include <alphatest_fragment>
    float coverage = smoothstep(max(.28, ${far} - 10.), ${far}, gl_FragCoord.w > 0.0 ? 1.0 / gl_FragCoord.w : 32.0);
    float lensPixel = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    if (coverage < lensPixel) discard;
  `)
}

// Lays a texture's light and dark over a flat-colour material from three sides, for models without UVs (the 0.20 site props).
// Only the texture's brightness against its own average (its smallest mip) is used, so the material keeps its colour and tone.
export function grain(material: T.MeshStandardMaterial, map: T.Texture, scale: number, depth = 1) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: map }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 grainPoint;\nvarying vec3 grainAxis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngrainPoint = position; grainAxis = normal;')
    shader.fragmentShader = `varying vec3 grainPoint;\nvarying vec3 grainAxis;\nuniform sampler2D grainMap;\n${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 gw = pow(abs(normalize(grainAxis)), vec3(4.)); gw /= max(.0001, gw.x + gw.y + gw.z);
      vec3 gp = grainPoint * ${scale.toFixed(3)};
      vec3 gt = texture2D(grainMap, gp.zy).rgb * gw.x + texture2D(grainMap, gp.xz).rgb * gw.y + texture2D(grainMap, gp.xy).rgb * gw.z;
      float gl = dot(gt, vec3(.333)) / max(.02, dot(textureLod(grainMap, vec2(.5), 12.).rgb, vec3(.333)));
      diffuseColor.rgb *= mix(1., gl, ${depth.toFixed(2)});`)
  }
  material.customProgramCacheKey = () => `grain-${scale}-${depth}`
}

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
