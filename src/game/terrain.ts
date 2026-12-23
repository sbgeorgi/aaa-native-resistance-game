import * as T from 'three'
import {
  bare,
  clamp,
  dist,
  groundGrid,
  islands,
  nearSite,
  noise,
  rand,
  road,
  smooth,
  type Point,
  type Site,
} from './world'
import { makeOcean, makeWake, SEA_MAP, seabirds } from './sea'
import { trailAt } from './flora-trails'
import type { Textures } from './assets'
import { createGrassField } from './grass-field'
import { layerId as L, SCAN_GLSL, type LandScans } from './land-scans'

// Coast data shared with shaders. Cached across Engine resets / shared-world slots (avoids re-rasterizing 1.96M pixels).
let cachedOceanDepth: T.DataTexture | null = null
export function oceanDepth() {
  if (cachedOceanDepth) return cachedOceanDepth
  const size = SEA_MAP,
    data = new Uint8Array(size * size)
  for (const a of islands) {
    const { heights, rx, rz, w } = groundGrid(a)
    for (let j = -rz; j <= rz; j += 2)
      for (let i = -rx; i <= rx; i += 2) {
        const y = heights[(rz + j) * w + i + rx],
          k = Math.floor((a.z + j) / 2 + size / 2) * size + Math.floor((a.x + i) / 2 + size / 2)
        if (y > -8) data[k] = Math.max(data[k], Math.round(clamp(0.8 + 0.1 * y) * 255))
      }
  }
  const texture = new T.DataTexture(data, size, size, T.RedFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  texture.userData.sharedAsset = true
  cachedOceanDepth = texture
  return texture
}

// The scanned ground (0.29, desktop): ten photoscans joined by their relief. Beach, wet strand, turf, leaf litter and trodden soil lie flat;
// cliff, coral rock, mossy rock and basalt are laid on from the two sides that face the pixel most. Near the camera the relief shifts the
// picture (parallax) and shades itself (occlusion), so grit, leaves and cracks have depth without one more triangle.
const GROUND = /* glsl */ `
   vec3 toEye = normalize(cameraPosition - gWorld);
   vec2 gUV = gWorld.xz;
   vec2 dX = dFdx(gUV), dY = dFdy(gUV);
   float cN = texture2D(cloudMap, gUV * 0.0117).r, cN2 = texture2D(cloudMap, gUV * 0.0043 + 0.31).g, cN3 = texture2D(cloudMap, gUV * 0.071 + 0.7).r;
   float nearW = 1.0 - smoothstep(46.0, 120.0, vDepth);
   float up = clamp(gNorm.y, 0.0, 1.0);
   float gy = gPos.y;

   // the lapping edge: a band that is wet, and a film of water that comes and goes on it
   float tide = 0.12 * sin(currentClock * 1.15 + gWorld.x * 0.12 + gWorld.z * 0.09);
   tWet = smoothstep(0.02 + tide, 0.62 + tide + cN3 * 0.25, gy);
   float film = 1.0 - smoothstep(-0.05, 0.22 + tide, gy);

   // ---- what lies here
   float turf = smoothstep(0.2, 0.74, biome.x + (cN3 - 0.5) * 0.42);
   float upland = smoothstep(1.7, 4.4, gy + cN * 1.4);
   float inland = smoothstep(2.4, 5.4, gy + cN * 2.0) * max(smoothstep(0.10, 0.42, biome.x + (cN3 - 0.5) * 0.3), 0.62 * smoothstep(0.50, 0.70, cN2 * 0.6 + cN3 * 0.4)); // villages and paths are trodden coral sand with earth showing through; soil starts where things grow
   float litterW = turf * smoothstep(0.44, 0.62, cN2 * 0.55 + cN * 0.45) * smoothstep(2.5, 7.0, gy) * 0.92;
   float rockW = clamp(biome.y * 1.12 + smoothstep(0.80, 0.62, up) * 0.75, 0.0, 1.0);

   vec4 gc = vec4(0.4, 0.33, 0.24, 0.5), gn = vec4(0.5, 0.5, 0.9, 1.0);
   vec3 bend = vec3(0.0);
   float shift = (1.0 - smoothstep(7.0, 18.0, vDepth));
   vec2 slide = toEye.xz / max(0.28, abs(toEye.y));

   if (rockW < 0.985) {
     // bare ground: beach below, trodden soil inland
     vec4 c, n;
     if (inland < 0.98) {
       float k = 1.0 / 2.3;
       vec2 q = gUV * k;
       if (shift > 0.01) q += slide * (textureGrad(landC, vec3(q, ${L('sand')}), dX * k, dY * k).a - 0.55) * 0.018 * shift;
       scanLayer(${L('sand')}, q, dX * k, dY * k, cN, gc, gn);
       float damp = 1.0 - smoothstep(0.35, 1.7, gy + (cN3 - 0.5) * 0.9);
       if (damp > 0.01) {
         scanLayer(${L('wetsand')}, gUV / 2.7, dX / 2.7, dY / 2.7, cN2, c, n);
         gc = mix(gc, c, damp); gn = mix(gn, n, damp);
       }
       // shells, weed and driftwood crumbs: the strand line at the reach of the last tide, and the beach from afar
       vec4 far = textureGrad(landC, vec3(gUV / 13.0, ${L('shore')}), dX / 13.0, dY / 13.0);
       float wrack = smoothstep(0.55, 0.95, gy + cN3 * 0.7) * (1.0 - smoothstep(1.2, 2.1, gy + cN3 * 0.7));
       gc.rgb = mix(gc.rgb, far.rgb, mix(0.72, 0.30 + 0.35 * wrack, nearW));
       gc.rgb *= mix(vec3(1.05, 1.0, 0.90), vec3(0.84, 0.66, 0.47), upland * (0.72 + 0.28 * cN3)) * (0.92 + 0.2 * cN); // feet and hearths brown the sand of a village
     }
     if (inland > 0.02) {
       float k = 1.0 / 1.9;
       vec2 q = gUV * k;
       if (shift > 0.01) q += slide * (textureGrad(landC, vec3(q, ${L('soil')}), dX * k, dY * k).a - 0.5) * 0.03 * shift;
       scanLayer(${L('soil')}, q, dX * k, dY * k, cN, c, n);
       c.rgb *= vec3(1.06, 1.02, 0.80);
       c.rgb = mix(c.rgb, c.rgb * vec3(1.62, 1.46, 1.22), smoothstep(0.35, 0.0, biome.x)); // worn paths are dry and pale
       float w = scanOver(inland, gc.a, c.a);
       gc = mix(gc, c, w); gn = mix(gn, n, w);
     }
     if (turf > 0.01) {
       float k = 1.0 / 2.2;
       vec2 q = gUV * k;
       if (shift > 0.01) q += slide * (textureGrad(landC, vec3(q, ${L('grass')}), dX * k, dY * k).a - 0.5) * 0.03 * shift;
       scanLayer(${L('grass')}, q, dX * k, dY * k, cN, c, n);
       vec3 far = textureGrad(landC, vec3(gUV / 17.0, ${L('grass')}), dX / 17.0, dY / 17.0).rgb;
       c.rgb = mix(c.rgb, far, mix(0.7, 0.28, nearW));
       // meadows run from deep green in the hollows to straw on the dry shoulders
       c.rgb *= mix(vec3(0.94, 1.26, 0.84), vec3(1.62, 1.42, 1.04), smoothstep(0.3, 0.72, cN2 * 0.6 + cN * 0.4));
       if (litterW > 0.01) {
         vec4 lc, ln;
         float kl = 1.0 / 2.8;
         vec2 ql = gUV * kl;
         if (shift > 0.01) ql += slide * (textureGrad(landC, vec3(ql, ${L('litter')}), dX * kl, dY * kl).a - 0.5) * 0.034 * shift;
         scanLayer(${L('litter')}, ql, dX * kl, dY * kl, cN2, lc, ln);
         float w = scanOver(litterW, c.a, lc.a);
         c = mix(c, lc, w); n = mix(n, ln, w);
       }
       float w = scanOver(turf, gc.a, c.a);
       gc = mix(gc, c, w); gn = mix(gn, n, w);
     }
     vec2 b = gn.xy * 2.0 - 1.0;
     bend = vec3(b.x, 0.0, b.y) * (1.0 - 0.72 * film) * mix(0.62, 1.0, max(turf, inland)); // sand slumps: softer than turf
   }

   // ---- rock
   float farCliffs = smoothstep(34.0, 132.0, vDepth) * smoothstep(2.0, 6.5, gy);
   float stoneW = max(rockW, biome.w);
   if (stoneW > 0.015) {
     vec3 an = pow(abs(gNorm), vec3(5.0)); an /= an.x + an.y + an.z;
     vec3 px = dFdx(gWorld), py = dFdy(gWorld);
     float coast = 1.0 - smoothstep(3.0, 9.0, gy + cN * 4.0), damp = smoothstep(0.46, 0.66, cN2 * 0.5 + cN * 0.3 + up * 0.28);
     float id = biome.w > 0.5 ? ${L('basalt')} : coast > 0.5 ? ${L('coral')} : ${L('cliff')};
     float rs = biome.w > 0.5 ? 0.27 : 0.235;
     vec4 rc = vec4(0.0), rn = vec4(0.0);
     vec3 rb = vec3(0.0);
     for (int a = 0; a < 3; a++) {
       float w = a == 0 ? an.x : a == 1 ? an.y : an.z;
       if (w < 0.06) continue;
       vec2 q = a == 0 ? gWorld.zy : a == 1 ? gWorld.xz : gWorld.xy, qx = a == 0 ? px.zy : a == 1 ? px.xz : px.xy, qy = a == 0 ? py.zy : a == 1 ? py.xz : py.xy;
       vec4 c, n;
       scanLayer(id, q * rs, qx * rs, qy * rs, cN, c, n);
       // the same rock four times larger: ledges and stains the small picture cannot hold
       vec3 far = textureGrad(landC, vec3(q * rs * 0.23 + 0.37, id), qx * rs * 0.23, qy * rs * 0.23).rgb;
       c.rgb = mix(c.rgb, far, mix(0.75, 0.36, nearW));
       float mossy = biome.w > 0.5 ? 0.0 : damp * (0.35 + 0.65 * up);
       if (mossy > 0.03) {
         vec4 mc, mn;
         scanLayer(${L('moss')}, q * 0.3, qx * 0.3, qy * 0.3, cN2, mc, mn);
         float m = scanOver(mossy, c.a, mc.a);
         c = mix(c, mc, m); n = mix(n, mn, m);
       }
       vec2 b = n.xy * 2.0 - 1.0;
       rc += c * w; rn += n * w;
       rb += (a == 0 ? vec3(0.0, b.y, b.x) : a == 1 ? vec3(b.x, 0.0, b.y) : vec3(b.x, b.y, 0.0)) * w;
     }
     float sum = (an.x < 0.06 ? 0.0 : an.x) + (an.y < 0.06 ? 0.0 : an.y) + (an.z < 0.06 ? 0.0 : an.z);
     rc /= sum; rn /= sum; rb /= sum;
     // bedding: beds of a cliff differ in tone and stand proud by turns
     float strata = sin(gy * 1.25 + cN * 5.0 + cN3 * 1.4);
     rc.rgb *= 1.0 + 0.11 * strata * (1.0 - up);
     float w = scanOver(stoneW, gc.a, rc.a);
     gc = mix(gc, rc, w); gn = mix(gn, rn, w);
     bend = mix(bend, rb * 1.25, w);
     tMixR = w;
   }
   tMixG = turf;

   // ---- distant forest
   if (farCliffs > 0.001 && biome.w < 0.5) {
     vec3 canopy = texture2D(forest, (gPos.xz + vec2(0.47, -0.06) * gy) * 0.013, -1.0).rgb;
     vec3 jungle = canopy * vec3(0.92, 1.12, 0.9) + vec3(0.004, 0.011, 0.005);
     gc.rgb = mix(gc.rgb, jungle, farCliffs * mix(turf, smoothstep(0.32, 0.78, up) * 0.62, tMixR));
   }

   // ---- water on the ground
   float soak = 1.0 - tWet;
   gc.rgb *= mix(vec3(1.0), mix(vec3(0.40, 0.385, 0.36), vec3(0.62), tMixR), soak);
   landRough = clamp(mix(gn.z, mix(0.34, 0.10, film), soak * (1.0 - 0.45 * tMixR)), 0.07, 1.0);
   landAO = mix(1.0, gn.w * mix(1.0, smoothstep(-0.05, 0.5, gc.a), 0.45), 0.92) * mix(1.0, biome.z, 0.35);
   landBend = bend * (1.0 - smoothstep(70.0, 260.0, vDepth));

   vec3 soil = gc.rgb;
   // drifting cloud shadows
   float cShadow = smoothstep(0.46, 0.76, texture2D(cloudMap, gWorld.xz * 0.0018 + vec2(currentClock * 0.0042, currentClock * 0.0019)).r);
   landShade = 1.0 - cShadow * 0.34 * smoothstep(-0.2, 1.5, gy);

   // the sea bed: moving light, and red lost first with depth
   float t = currentClock;
   float submerged = (1.0 - smoothstep(-0.75, -0.04, gy)) * smoothstep(-13.5, -0.9, gy);
   vec3 caustTerm = vec3(0.0);
   if (submerged > 0.001) {
     float caFade = 1.0 - smoothstep(26.0, 68.0, vDepth);
     if (caFade > 0.001) {
       // light focused by two sets of waves meets only where both are bright: thin moving lines on the bed's own colour
       float c1 = texture2D(caustMap, gWorld.xz * 0.21 + vec2(t * 0.036, -t * 0.028)).r, c2 = texture2D(caustMap, gWorld.zx * 0.17 - vec2(t * 0.029, t * 0.041)).r;
       caustTerm = submerged * (soil * vec3(3.9, 4.9, 4.7) * min(c1, c2) + vec3(0.010, 0.031, 0.033)) * caFade;
     }
   }
   diffuseColor.rgb = (soil * mix(1.0, biome.z, 0.6) * (1.0 + submerged * 0.35) + caustTerm) * exp(-vec3(0.14, 0.04, 0.02) * max(0.0, -gWorld.y));`

function scannedLand(textures: Textures, scans: LandScans, clock: T.IUniform<number>) {
  const mat = new T.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      currentClock: clock,
      forest: { value: textures.canopy },
      caustMap: { value: textures.caustics },
      cloudMap: { value: textures['cloud-noise'] },
      landC: { value: scans.colour },
      landN: { value: scans.detail },
    })
    const vary = 'varying vec3 gPos; varying vec3 gWorld; varying vec3 gNorm; varying vec4 biome; varying float vDepth;\n'
    s.vertexShader = vary + 'attribute vec4 ecology;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      gPos = position;
      gWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gNorm = normalize(mat3(modelMatrix) * objectNormal);
      biome = ecology;
      vDepth = length((modelViewMatrix * vec4(position, 1.0)).xyz);`)
    s.fragmentShader = vary + `uniform float currentClock; uniform sampler2D forest, caustMap, cloudMap;
      float tWet = 1.0, tMixG = 0.0, tMixR = 0.0, landRough = 0.9, landAO = 1.0, landShade = 1.0; vec3 landBend = vec3(0.0);
      ${SCAN_GLSL}
      ` + s.fragmentShader
      .replace('#include <map_fragment>', GROUND)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix) * landBend * 1.12);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= landShade * mix(1.0, landAO, 0.55);
        reflectedLight.directSpecular *= landShade * landAO;
        reflectedLight.indirectDiffuse *= landAO;
        reflectedLight.indirectSpecular *= landAO * mix(1.0, 0.35, tMixG * (1.0 - tMixR));`)
  }
  mat.customProgramCacheKey = () => 'island-scans-1'
  return mat
}

function landMaterial(textures: Textures, fast: boolean, clock: T.IUniform<number>) {
  const mat = fast
    ? new T.MeshLambertMaterial()
    : new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0.0, envMapIntensity: 0.78 })
  mat.onBeforeCompile = (s) => {
    s.uniforms.currentClock = clock
    for (const [id, texture] of Object.entries({
      forest: textures.canopy,
      sandMap: textures.sand,
      grassMap: textures.grass,
      rockMap: textures.rock,
      limeMap: textures.limestone,
      sandN: textures['sand-normal'],
      rockN: textures['rock-normal'],
      grassN: textures['grass-normal'],
      sandR: textures['sand-rough'],
      rockR: textures['rock-rough'],
      caustMap: textures.caustics,
      cloudMap: textures['cloud-noise'],
    }))
      s.uniforms[id] = { value: texture }
    const vary = 'varying vec3 gPos; varying vec3 gWorld; varying vec3 gNorm; varying vec4 biome; varying float vDepth;\n'
    s.vertexShader =
      vary +
      'attribute vec4 ecology;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
    gPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    gWorld = wp.xyz;
    gNorm = normalize(mat3(modelMatrix) * objectNormal);
    biome = ecology;
    vDepth = length((modelViewMatrix * vec4(position, 1.0)).xyz);`,
      )
    s.fragmentShader =
      vary +
      `uniform float currentClock;
       uniform sampler2D forest, sandMap, grassMap, rockMap, limeMap, sandN, rockN, grassN, sandR, rockR, caustMap, cloudMap;
       float tWet = 1.0; float tMixG = 0.0; float tMixR = 0.0; vec3 tTriW = vec3(0.0, 1.0, 0.0);
       // A photo's light and dark against its own average (its smallest mip): laid over a colour it adds the photo's detail, not its tone.
       float landGrain(sampler2D photo, vec2 uv, vec2 dx, vec2 dy) {
         return dot(textureGrad(photo, uv, dx, dy).rgb, vec3(0.333)) / max(0.02, dot(textureLod(photo, vec2(0.5), 12.0).rgb, vec3(0.333)));
       }
      ` +
      s.fragmentShader.replace(
        '#include <map_fragment>',
        `
   vec2 uvG = gPos.xz;
   // Triplanar blending weights for steep cliffs (eliminates stretched rock UVs!)
   vec3 an = abs(gNorm);
   tTriW = pow(an, vec3(4.0));
   tTriW /= max(0.0001, tTriW.x + tTriW.y + tTriW.z);

   // Dual-scale anti-tiling grass & sand sampling
   vec3 grassNear = texture2D(grassMap, uvG * 0.28).rgb;
   vec3 grassFar  = texture2D(grassMap, uvG * 0.067 + vec2(0.37, 0.19)).rgb;
   vec3 detail = mix(grassNear, grassFar, 0.42);

   vec3 sandNear = texture2D(sandMap, uvG * 0.19).rgb;
   vec3 sandFar  = texture2D(sandMap, uvG * 0.043 + vec2(0.61, 0.23)).rgb;
   vec3 sand = mix(sandNear, sandFar, 0.38) * vec3(1.02, 0.94, 0.83);

   // Subtle micro-sparkle coral sand grains in close-up
   float grain = fract(sin(dot(floor(uvG * 38.0), vec2(12.9898, 78.233))) * 43758.5453);
   sand += vec3(0.04, 0.036, 0.028) * smoothstep(0.92, 1.0, grain) * (1.0 - smoothstep(4.0, 22.0, vDepth));

   // Dynamic lapping wet-sand shoreline band (darkened albedo + mirror-glossy roughness below)
   float tide = 0.12 * sin(currentClock * 1.15 + gWorld.x * 0.12 + gWorld.z * 0.09);
   tWet = smoothstep(0.04 + tide, 0.78 + tide, gPos.y);
   sand *= mix(vec3(0.46, 0.43, 0.37), vec3(1.0), tWet);

   // Height-blended grass transition with warm tropical loam edge
   float grassH = biome.x + (detail.r - 0.35) * 0.62;
   tMixG = smoothstep(0.18, 0.76, grassH);
   float loamBand = smoothstep(0.08, 0.34, grassH) * (1.0 - smoothstep(0.34, 0.62, grassH));
   vec3 moss = (detail + vec3(0.008, 0.014, 0.004)) * vec3(0.94, 1.52, 0.78);
   // Subtle golden-olive patch variation across meadows
   float patchN = texture2D(cloudMap, gWorld.xz * 0.008).r;
   moss *= mix(vec3(0.84, 0.94, 0.80), vec3(1.16, 1.08, 0.86), patchN);

   // Triplanar cliff rock blended with coastal limestone strata (early-out skips 4 fetches on flat sand/grass)
   vec3 rock = vec3(0.45);
   if (biome.y > 0.001 || biome.w > 0.001) {
     float rs = 0.115;
     vec3 rockX = texture2D(rockMap, gPos.zy * rs).rgb;
     vec3 rockY = texture2D(rockMap, gPos.xz * rs).rgb;
     vec3 rockZ = texture2D(rockMap, gPos.xy * rs).rgb;
     rock = rockX * tTriW.x + rockY * tTriW.y + rockZ * tTriW.z;
     float strata = 0.5 + 0.5 * sin(gPos.y * 1.35 + patchN * 3.0);
     if (strata > 0.001 && gPos.y > 1.0) {
       vec3 lime = texture2D(limeMap, vec2(uvG.x + uvG.y, gPos.y * 1.6) * 0.08).rgb;
       rock = mix(rock, lime * vec3(0.96, 0.94, 0.88), strata * 0.32 * smoothstep(1.0, 14.0, gPos.y));
     }
   }

   // Distant jungle canopy synthesis on steep ridges (early-out skips fetch within 34 m)
   float farCliffs = smoothstep(34.0, 132.0, vDepth) * smoothstep(2.0, 6.5, gPos.y);
   if (farCliffs > 0.001) {
     vec3 canopy = texture2D(forest, (gPos.xz + vec2(0.47, -0.06) * gPos.y) * 0.013, -1.0).rgb;
     vec3 jungle = canopy * vec3(1.10, 1.24, 1.18) + vec3(0.006, 0.014, 0.008);
     moss = mix(moss, jungle, farCliffs);
     rock = mix(rock, rock * 0.48 + jungle * 0.62, farCliffs * smoothstep(0.32, 0.78, gNorm.y));
   }
   rock *= mix(vec3(0.84, 0.88, 0.78), vec3(0.72, 0.78, 0.74), smoothstep(0.5, 44.0, gPos.y));

   // Height-blended cliff transition (rock pokes crisply through grass!)
   tMixR = clamp((biome.y + max(0.0, rock.g - 0.18) * biome.y * 1.15) * (1.0 - farCliffs * 0.42), 0.0, 1.0);
   vec3 loam = vec3(0.28, 0.21, 0.14);
   vec3 soil = mix(sand, moss, tMixG);
   soil = mix(soil, loam, loamBand * 0.28 * (1.0 - tMixR));
   soil = mix(soil, rock, tMixR);

   // Volcanic basalt on Ceniza (biome.w)
   soil = mix(soil, rock * vec3(0.26, 0.24, 0.25), biome.w);

   ${fast ? '' : `
   // Close-range detail (0.21): within 24 m each ground photo is laid on again about five times smaller, so sand shows grain,
   // turf shows blades and the cliff rock (one photo over 8.7 m) shows its cracks. Only the pixels near the camera pay for it.
   float nearD = 1.0 - smoothstep(6.0, 24.0, vDepth);
   if (nearD > 0.0) {
     vec3 px = dFdx(gPos), py = dFdy(gPos);
     float wR = max(tMixR, biome.w), wS = (1.0 - tMixG) * (1.0 - wR), wG = tMixG * (1.0 - wR), fineD = 0.0;
     // wind ripples: fainter on the wet strand and in drifts of trodden sand, so a beach is not combed from end to end
     float rip = mix(0.3, 1.0, tWet) * mix(0.4, 1.0, smoothstep(0.34, 0.6, textureLod(cloudMap, gWorld.xz * 0.031, 0.0).r));
     if (wS > 0.02) fineD += wS * rip * (landGrain(sandMap, gPos.xz * 0.97, px.xz * 0.97, py.xz * 0.97) - 1.0) * 3.0;
     if (wG > 0.02) fineD += wG * (landGrain(grassMap, gPos.xz * 1.37, px.xz * 1.37, py.xz * 1.37) - 1.0) * 0.8;
     if (wR > 0.02) fineD += wR * (landGrain(rockMap, gPos.zy * 0.53, px.zy * 0.53, py.zy * 0.53) * tTriW.x
       + landGrain(rockMap, gPos.xz * 0.53, px.xz * 0.53, py.xz * 0.53) * tTriW.y
       + landGrain(rockMap, gPos.xy * 0.53, px.xy * 0.53, py.xy * 0.53) * tTriW.z - 1.0);
     soil *= 1.0 + clamp(fineD * 1.3, -0.5, 0.6) * nearD;
   }`}

   // Drifting cloud shadows across island slopes
   float cShadow = smoothstep(0.46, 0.76, texture2D(cloudMap, gWorld.xz * 0.0018 + vec2(currentClock * 0.0042, currentClock * 0.0019)).r);
   soil *= 1.0 - cShadow * 0.22 * smoothstep(-0.2, 1.5, gPos.y);

   // Animated Voronoi optical caustics on submerged seabed (early-out skips 2 fetches on dry land)
   float t = currentClock;
   float submerged = (1.0 - smoothstep(-0.75, -0.04, gPos.y)) * smoothstep(-13.5, -0.9, gPos.y);
   vec3 aqua = vec3(0.22, 0.68, 0.74);
   vec3 caustTerm = vec3(0.0);
   if (submerged > 0.001) {
     float caFade = 1.0 - smoothstep(26.0, 68.0, vDepth);
     if (caFade > 0.001) {
       vec3 ca1 = texture2D(caustMap, gWorld.xz * 0.16 + vec2(t * 0.036, -t * 0.028)).rgb;
       vec3 ca2 = texture2D(caustMap, gWorld.xz * 0.23 - vec2(t * 0.029, t * 0.041)).rgb;
       float caust = (ca1.r * 0.6 + ca2.g * 0.55);
       caustTerm = submerged * aqua * (0.045 + 0.34 * caust) * caFade;
     }
   }
   diffuseColor.rgb = (soil * biome.z * (1.0 + submerged * 0.16) + caustTerm) * exp(-vec3(0.14, 0.04, 0.02) * max(0.0, -gWorld.y));`,
      )
    if (!fast) {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
   // Early-out normal sampling skips up to 4-5 unused texture fetches per pixel
   float nFade = 1.0 - smoothstep(55.0, 220.0, vDepth);
   vec3 nrm = vec3(0.0, 0.0, 1.0);
   if (nFade > 0.001) {
     vec3 nSand = (tMixG < 0.999 && tMixR < 0.999) ? texture2D(sandN, gPos.xz * 0.19).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
     vec3 nGrass = (tMixG > 0.001 && tMixR < 0.999) ? texture2D(grassN, gPos.xz * 0.28).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
     vec3 nRock = vec3(0.0, 0.0, 1.0);
     if (tMixR > 0.001) {
       float nrs = 0.115;
       vec3 nRockX = texture2D(rockN, gPos.zy * nrs).xyz * 2.0 - 1.0;
       vec3 nRockY = texture2D(rockN, gPos.xz * nrs).xyz * 2.0 - 1.0;
       vec3 nRockZ = texture2D(rockN, gPos.xy * nrs).xyz * 2.0 - 1.0;
       nRock = nRockX * tTriW.x + nRockY * tTriW.y + nRockZ * tTriW.z;
     }
     nrm = mix(mix(nSand, nGrass, tMixG), nRock, tMixR);
   }
   vec3 change = vec3(-nrm.x, nrm.z - 1.0, nrm.y) * mix(mix(0.6, 0.62, tMixG), 1.05, tMixR) * nFade;
   // the same close-range layer for the relief, so the grain and cracks catch the sun
   float nearN = 1.0 - smoothstep(6.0, 24.0, vDepth);
   if (nearN > 0.0) {
     vec3 px = dFdx(gPos), py = dFdy(gPos);
     float wR = max(tMixR, biome.w), wS = (1.0 - tMixG) * (1.0 - wR), wG = tMixG * (1.0 - wR);
     vec2 fineN = vec2(0.0);
     float rip = mix(0.3, 1.0, tWet) * mix(0.4, 1.0, smoothstep(0.34, 0.6, textureLod(cloudMap, gWorld.xz * 0.031, 0.0).r));
     if (wS > 0.02) fineN += wS * rip * 0.55 * (textureGrad(sandN, gPos.xz * 0.97, px.xz * 0.97, py.xz * 0.97).xy * 2.0 - 1.0);
     if (wG > 0.02) fineN += wG * 0.45 * (textureGrad(grassN, gPos.xz * 1.37, px.xz * 1.37, py.xz * 1.37).xy * 2.0 - 1.0);
     if (wR > 0.02) fineN += wR * 0.8 * ((textureGrad(rockN, gPos.zy * 0.53, px.zy * 0.53, py.zy * 0.53).xy * 2.0 - 1.0) * tTriW.x
       + (textureGrad(rockN, gPos.xz * 0.53, px.xz * 0.53, py.xz * 0.53).xy * 2.0 - 1.0) * tTriW.y
       + (textureGrad(rockN, gPos.xy * 0.53, px.xy * 0.53, py.xy * 0.53).xy * 2.0 - 1.0) * tTriW.z);
     change += vec3(-fineN.x, 0.0, fineN.y) * nearN * 1.3;
   }
   normal = normalize(normal + mat3(viewMatrix) * change);`,
      )
      s.fragmentShader = s.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
   float rSand = texture2D(sandR, gPos.xz * 0.19).r;
   float rRock = texture2D(rockR, gPos.xz * 0.115).r;
   float rBase = mix(mix(rSand, 0.86, tMixG), rRock, tMixR);
   // Wet shoreline sand & tide-washed coastal rocks gleam with sky reflections!
   float wetGloss = mix(0.14, 1.0, tWet);
   roughnessFactor = clamp(rBase * wetGloss, 0.12, 0.98);`,
      )
    }
  }
  mat.customProgramCacheKey = () => (fast ? 'islandLO-v3' : 'islandPBR-v3')
  return mat
}

// A main island's near tile is some 290 000 vertices, so it is made in steps (0.26): update() runs a few a frame, tile() runs them all
function tile(a: Site, skip: number, mat: T.Material) {
  const job = tiler(a, skip, mat)
  let step = job.next()
  while (!step.done) step = job.next()
  return step.value
}
export function* tiler(a: Site, skip: number, mat: T.Material): Generator<undefined, T.Mesh, undefined> {
  const { heights, rx, rz, w } = groundGrid(a),
    xs = Math.ceil((2 * rx) / skip),
    zs = Math.ceil((2 * rz) / skip)
  // the lattice PlaneGeometry would lay, filled in place (building it takes one long step of its own)
  const geo = new T.BufferGeometry(),
    pos = new T.BufferAttribute(new Float32Array((xs + 1) * (zs + 1) * 3), 3),
    normals = new T.BufferAttribute(new Float32Array(pos.count * 3), 3),
    uv = new T.BufferAttribute(new Float32Array(pos.count * 2), 2)
  geo.setAttribute('position', pos)
  geo.setAttribute('normal', normals)
  geo.setAttribute('uv', uv)
  const eco = new Float32Array(pos.count * 4)
  if (skip <= 3) trailAt(a, a.x, a.z) // lays the island's paths once
  yield
  for (let k = 0; k < pos.count; k++) {
    if (k % 4000 === 3999) yield
    const col = k % (xs + 1), row = (k - col) / (xs + 1)
    uv.setXY(k, col / xs, 1 - row / zs)
    const x = Math.round((col * 2 * rx) / xs - rx),
      z = Math.round((row * 2 * rz) / zs - rz),
      i = (z + rz) * w + x + rx,
      y = heights[i]
    pos.setXYZ(k, x, y, z)
    // the slope across one tile step either side, off the height grid (computeVertexNormals walks the whole tile in one go)
    const sx = (heights[i + Math.min(skip, rx - x)] - heights[i - Math.min(skip, x + rx)] || 0) / (2 * skip),
      sz = (heights[i + Math.min(skip, rz - z) * w] - heights[i - Math.min(skip, z + rz) * w] || 0) / (2 * skip),
      len = Math.hypot(sx, 1, sz)
    normals.setXYZ(k, -sx / len, 1 / len, -sz / len)
    const gravel = noise(x * 0.34 + a.id, z * 0.34),
      moss = noise(x * 0.053, z * 0.056),
      // the island's paths are worn into the near tiles only; 10 m vertices could not show them
      r = skip > 3 ? road(a, x, z) : Math.min(road(a, x, z), trailAt(a, a.x + x, a.z + z) + 0.4)
    const grass =
      smooth(0.68, 2.65, y + gravel * 0.52) * (0.042 + 0.958 * smooth(1.21, 3.48, r + gravel * 1.32 - 0.6))
    const normal =
      2 / Math.sqrt(4 + (heights[i + 1] - heights[i - 1]) ** 2 + (heights[i + w] - heights[i - w]) ** 2)
    const rock =
      (smooth(0.89, 0.59, (normal || 1) - gravel * 0.102) + 0.17 * smooth(4, 20, y)) * smooth(0.34, 3.4, r)
    const ao = clamp(
      1 - (heights[i - 1] + heights[i + 1] + heights[i - w] + heights[i + w] - 4 * y || 0) * 0.28,
      0.56,
      1.05,
    )
    eco[4 * k] = grass
    eco[4 * k + 1] = rock
    eco[4 * k + 2] = (0.69 + moss * 0.28 + gravel * 0.098) * ao
    eco[4 * k + 3] = a.id === 6 ? smooth(3, 36, y) * 0.97 : 0
  }
  geo.setAttribute('ecology', new T.BufferAttribute(eco, 4))
  // triangles above the deep, filed by 28 m square so the ones out of view are left out of the index
  const buckets = new Map<number, { bounds: T.Box3; idx: number[] }>(), corner = [0, 0, 0]
  let total = 0
  for (let t = 0; t < xs * zs * 2; t++) {
    if (t % 8000 === 7999) yield
    // two triangles a square, split on the diagonal the collision grid uses
    const cell = t >> 1, p0 = cell + Math.floor(cell / xs), below = p0 + xs + 1
    corner[0] = t & 1 ? below : p0
    corner[1] = t & 1 ? below + 1 : below
    corner[2] = p0 + 1
    const p = corner[0]
    if (!(pos.getY(p) > -13.8 || pos.getY(corner[1]) > -13.8 || pos.getY(corner[2]) > -13.8)) continue
    const id = Math.floor(pos.getX(p) / 28) * 100 + Math.floor(pos.getZ(p) / 28)
    let bucket = buckets.get(id)
    if (!bucket) {
      bucket = { bounds: new T.Box3(), idx: [] }
      buckets.set(id, bucket)
    }
    for (let l = 0; l < 3; l++) {
      const n = corner[l]
      bucket.idx.push(n)
      const x = pos.getX(n) + a.x,
        y = pos.getY(n),
        z = pos.getZ(n) + a.z
      const { min, max } = bucket.bounds
      min.x = Math.min(x, min.x)
      min.y = Math.min(y, min.y)
      min.z = Math.min(z, min.z)
      max.x = Math.max(x, max.x)
      max.y = Math.max(y, max.y)
      max.z = Math.max(z, max.z)
    }
    total += 3
  }
  yield
  const all = new Uint32Array(total)
  let at = 0
  for (const { idx } of buckets.values()) {
    all.set(idx, at)
    at += idx.length
  }
  geo.setIndex(new T.BufferAttribute(all, 1))
  const mesh = new T.Mesh(geo, mat)
  mesh.position.set(a.x, 0, a.z)
  mesh.receiveShadow = true
  if (total > 36000) {
    const chunks = Array.from(buckets.values()),
      front = new T.Frustum(),
      mat4 = new T.Matrix4(),
      tmpDir = new T.Vector3()
    let h1 = 0, h2 = 0, lastCx = 1e9, lastCy = 1e9, lastCz = 1e9, lastDx = 0, lastDy = 0, lastDz = 0
    mesh.userData.clip = (cam: T.PerspectiveCamera) => {
      const cp = cam.position
      cam.getWorldDirection(tmpDir)
      const dx = cp.x - lastCx, dy = cp.y - lastCy, dz = cp.z - lastCz
      if (dx * dx + dy * dy + dz * dz < 0.09 && tmpDir.x * lastDx + tmpDir.y * lastDy + tmpDir.z * lastDz > 0.999) return
      lastCx = cp.x; lastCy = cp.y; lastCz = cp.z
      lastDx = tmpDir.x; lastDy = tmpDir.y; lastDz = tmpDir.z
      front.setFromProjectionMatrix(mat4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
      let nh1 = 2166136261 | 0, nh2 = 0
      for (let i = 0; i < chunks.length; i++) {
        if (front.intersectsBox(chunks[i].bounds)) {
          nh1 = Math.imul(nh1 ^ (i + 1), 16777619)
          nh2 = (nh2 + 1) | 0
        }
      }
      if (nh1 === h1 && nh2 === h2) return
      h1 = nh1; h2 = nh2
      let n = 0
      const idx = geo.index!
      const arr = idx.array as Uint16Array | Uint32Array
      for (let i = 0; i < chunks.length; i++) {
        if (front.intersectsBox(chunks[i].bounds)) {
          arr.set(chunks[i].idx, n)
          n += chunks[i].idx.length
        }
      }
      geo.setDrawRange(0, n)
      idx.clearUpdateRanges()
      idx.addUpdateRange(0, n)
      idx.needsUpdate = true
    }
  }
  return mesh
}

// 3-plane crossed volumetric canopy card for rich 3D distant jungle silhouette (no flat paper billboards!)
function crossedCrownGeometry() {
  const pos: number[] = [], uvs: number[] = [], cols: number[] = [], idx: number[] = []
  const planes = 3
  for (let p = 0; p < planes; p++) {
    const a = (p / planes) * Math.PI
    const ca = Math.cos(a), sa = Math.sin(a)
    const base = pos.length / 3
    for (const [vx, vy] of [[-0.82, -0.18], [0.82, -0.18], [-0.82, 1.08], [0.82, 1.08]]) {
      pos.push(vx * ca, vy, vx * sa)
      uvs.push(vx > 0 ? 1 : 0, vy > 0 ? 1 : 0)
      const shade = vy > 0 ? 1.05 : 0.48
      cols.push(shade * 0.96, shade, shade * 0.90)
    }
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(cols, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function createTerrain(
  scene: T.Scene,
  textures: Textures,
  clock: T.IUniform<number>,
  sun: T.IUniform<T.Vector4>,
  tint: T.IUniform<T.Color>,
  wind: T.IUniform<number>,
  fast: boolean,
  scans?: LandScans,
  lawnOf?: { rich: boolean; clearing?: Point },
) {
  const lawn = lawnOf && !fast ? createGrassField(scene, clock, wind, lawnOf.rich) : null
  const keels = Array.from({ length: 4 }, () => new T.Vector4(3600, 3600, 0, 0))
  const wake = makeWake(fast)
  const depth = oceanDepth(),
    [surf, sky, reflect] = makeOcean(textures, depth, clock, keels, sun, tint, wind, wake, fast)
  scene.add(surf, sky)
  const flock = seabirds(scene)
  const mat = scans && !fast ? scannedLand(textures, scans, clock) : landMaterial(textures, fast, clock)
  const crown = fast ? new T.PlaneGeometry(1.6, 1.26).translate(0, 0.432, 0) : crossedCrownGeometry()
  const foliage = new T.MeshStandardMaterial({
    map: textures.tree,
    alphaTest: 0.36,
    color: 0x9ab58d,
    roughness: 0.78,
    vertexColors: !fast,
    side: T.DoubleSide,
  })
  const tiles = islands.map((site) => {
    const low = tile(site, site.id >= 26 ? 4 : site.id >= 8 ? 6 : 10, mat)
    scene.add(low)
    const rng = rand(site.id * 3913 + 7),
      trees = new T.InstancedMesh(crown, foliage, fast ? 380 : 1240),
      dummy = new T.Object3D(),
      tintCol = new T.Color()
    let n = 0
    for (let k = 0; k < trees.count; k++) {
      const x = site.x + (rng() - 0.5) * site.rx * 1.98,
        z = site.z + (rng() - 0.5) * site.rz * 1.98,
        h = bare({ x, z }, site)
      if (
        h < 2 ||
        (site.id === 6 && h > 46) ||
        (site.id < 8 && Math.abs(x - site.x) < 70 && z < site.z - site.rz + 69)
      )
        continue
      const scale = site.id >= 26 ? 4 : site.id >= 8 ? 6 : 10
      const { rx, rz } = groundGrid(site),
        du = (rx * 2) / Math.ceil((2 * rx) / scale),
        dv = (rz * 2) / Math.ceil((2 * rz) / scale)
      const dx = (x - site.x + rx) % du,
        dz = (z - site.z + rz) % dv
      const qx = x - dx,
        qz = z - dz,
        sample = (u: number, v: number) => bare({ x: qx + du * u, z: qz + dv * v }, site)
      const base =
        dx / du + dz / dv < 1
          ? sample(0, 0) +
            ((sample(1, 0) - sample(0, 0)) * dx) / du +
            ((sample(0, 1) - sample(0, 0)) * dz) / dv
          : sample(1, 1) +
            (sample(0, 1) - sample(1, 1)) * (1 - dx / du) +
            (sample(1, 0) - sample(1, 1)) * (1 - dz / dv)
      dummy.position.set(x, Math.min(h - 1, base - 1.14), z)
      dummy.scale.setScalar(4.7 + rng() * 6.2)
      dummy.rotation.y = 6.28 * rng()
      dummy.updateMatrix()
      trees.setMatrixAt(n, dummy.matrix)
      const v = 0.80 + rng() * 0.34
      trees.setColorAt(n, tintCol.setRGB(v * (0.92 + rng() * 0.14), v, v * (0.86 + rng() * 0.12)))
      n++
    }
    trees.count = n
    if (trees.instanceColor) trees.instanceColor.needsUpdate = true
    scene.add(trees)
    return { site, low, trees, high: null as T.Mesh | null, job: null as ReturnType<typeof tiler> | null }
  })
  return {
    keels,
    wake,
    depth,
    sky,
    reflect,
    update(p: Point, night: boolean, cam: T.PerspectiveCamera, blocks: readonly { x: number; z: number; r: number }[] = [], lush = true) {
      const nearest = nearSite(p)
      if (lawn) {
        const under = tiles.find((t) => t.site === nearest)?.high
        if (under && lawn.site() !== nearest.id) lawn.ground(nearest, under.geometry, lawnOf?.clearing)
        lawn.update(cam, lush && !!under && lawn.site() === nearest.id, blocks, clock.value)
      }
      for (const group of tiles) {
        const { site, low } = group,
          d = dist(p, site) - Math.max(site.rx, site.rz)
        const nearby = d < (site.id < 8 ? 112 : 78) || (nearest === site && d < 180)
        group.trees.visible = d > 23 && d < (fast ? 390 : 580)
        if (nearby && !group.high) {
          // a few steps a frame on the way in (the 10 m tile stands meanwhile); all at once when it is already underfoot
          const job = (group.job ??= tiler(site, site.id >= 8 || !fast ? 2 : 3, mat)), start = performance.now()
          let step = job.next()
          while (!step.done && (d < 24 || performance.now() - start < 8)) step = job.next()
          if (step.done) {
            group.high = step.value
            group.job = null
            scene.add(group.high)
          }
        }
        low.visible = !(nearby && group.high) && d < (fast ? 455 : 760)
        if (group.high) {
          group.high.visible = nearby
          if (nearby) group.high.userData.clip?.(cam)
          else if (d > 420) {
            scene.remove(group.high)
            group.high.geometry.dispose()
            group.high = null
          }
        }
      }
      flock(clock.value, night ? 4100 : p.x, p.z)
    },
  }
}
