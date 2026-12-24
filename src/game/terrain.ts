import * as T from 'three'
import { uSmoke } from './upscale'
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
        // the bed fades out before the grid ends, or its straight edge shows through the open sea
        if (y > -8) data[k] = Math.max(data[k], Math.round(clamp(0.8 + 0.1 * y) * clamp(Math.min(rx - Math.abs(i), rz - Math.abs(j)) / 30) * 255))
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
   float under = smoothstep(-0.05, 0.45, -gy); // the bed under water has its own pale colour, not the strand's

   // the lapping edge: a band that is wet, and a film of water that comes and goes on it
   float tide = 0.12 * sin(currentClock * 1.15 + gWorld.x * 0.12 + gWorld.z * 0.09);
   tWet = smoothstep(0.02 + tide, 0.62 + tide + cN3 * 0.25, gy);
   float film = (1.0 - smoothstep(-0.05, 0.22 + tide, gy)) * (1.0 - under); // only the lapping edge: the bed keeps its ripples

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
       float k = 1.0 / 3.1; // wind ripples read at about 3 m a tile
       vec2 q = gUV * k;
       if (shift > 0.01) q += slide * (textureGrad(landC, vec3(q, ${L('sand')}), dX * k, dY * k).a - 0.55) * 0.018 * shift;
       scanLayer(${L('sand')}, q, dX * k, dY * k, cN, gc, gn);
       float damp = (1.0 - smoothstep(0.35, 1.7, gy + (cN3 - 0.5) * 0.9)) * (1.0 - under);
       if (damp > 0.01) {
         scanLayer(${L('wetsand')}, gUV / 2.7, dX / 2.7, dY / 2.7, cN2, c, n);
         c.rgb *= vec3(1.06, 0.91, 0.58); // wet coral sand is warm brown, not grey
         gc = mix(gc, c, damp); gn = mix(gn, n, damp);
       }
       // shells, weed and driftwood crumbs: the strand line at the reach of the last tide, and the beach from afar
       vec4 far = textureGrad(landC, vec3(gUV / 13.0, ${L('shore')}), dX / 13.0, dY / 13.0);
       float wrack = smoothstep(0.55, 0.95, gy + cN3 * 0.7) * (1.0 - smoothstep(1.2, 2.1, gy + cN3 * 0.7));
       gc.rgb = mix(gc.rgb, far.rgb, mix(0.55, 0.03 + 0.45 * wrack, nearW));
       gc.rgb *= mix(vec3(1.10, 1.05, 0.95), vec3(1.05, 0.95, 0.78), upland * (0.6 + 0.4 * cN3)) * (0.93 + 0.16 * cN);
       vec2 drift = textureGrad(landN, vec3(gUV / 8.3 + 0.29, ${L('sand')}), dX / 8.3, dY / 8.3).xy - 0.5;
       gn.xy += drift * 1.1 * (1.0 - film) * (1.0 - damp * 0.6);
       // village ground: trodden earth in patches and dry leaf crumbs, so it is not an empty beach
       float lived = upland * (1.0 - turf);
       if (lived > 0.02) {
         float tread = lived * smoothstep(0.50, 0.74, cN2 * 0.5 + cN3 * 0.5);
         vec3 earth = textureGrad(landC, vec3(gUV / 2.9 + 0.17, ${L('soil')}), dX / 2.9, dY / 2.9).rgb;
         gc.rgb = mix(gc.rgb, earth * vec3(2.6, 2.3, 1.8), tread * 0.62);
         vec4 leaf = textureGrad(landC, vec3(gUV / 1.6 + 0.43, ${L('litter')}), dX / 1.6, dY / 1.6);
         float crumb = smoothstep(0.60, 0.72, leaf.a) * smoothstep(0.42, 0.66, cN * 0.45 + texture2D(cloudMap, gUV * 0.19).r * 0.55) * lived * nearW;
         gc.rgb = mix(gc.rgb, leaf.rgb * vec3(2.2, 1.8, 1.3), crumb * 0.9);
       }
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
     bend = vec3(b.x, 0.0, b.y) * (1.0 - 0.72 * film) * (1.0 - 0.55 * under) * mix(0.88, 1.0, max(turf, inland)); // full ripples under water read as corduroy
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
     float lush = mix(0.7, 1.0, turf) * (1.0 - step(0.02, biome.w)) * smoothstep(5.0, 11.0, gy + cN * 4.0); // stone under the rainwood
     float roots = 0.0;
     for (int a = 0; a < 3; a++) {
       float w = a == 0 ? an.x : a == 1 ? an.y : an.z;
       if (w < 0.06) continue;
       vec2 q = a == 0 ? gWorld.zy : a == 1 ? gWorld.xz : gWorld.xy, qx = a == 0 ? px.zy : a == 1 ? px.xz : px.xy, qy = a == 0 ? py.zy : a == 1 ? py.xz : py.xy;
       vec4 c, n;
       scanLayer(id, q * rs, qx * rs, qy * rs, cN, c, n);
       // the same rock four times larger: ledges and stains the small picture cannot hold
       vec3 far = textureGrad(landC, vec3(q * rs * 0.23 + 0.37, id), qx * rs * 0.23, qy * rs * 0.23).rgb;
       c.rgb = mix(c.rgb, far, mix(0.75, 0.36, nearW));
       float mossy = biome.w > 0.5 ? 0.0 : max(damp * (0.35 + 0.65 * up), lush * smoothstep(0.36, 0.64, cN2 * 0.42 + cN3 * 0.26 + up * 0.40 + (0.5 - c.a) * 0.45));
       if (lush > 0.02 && a != 1) {
         // roots hang down the face: thin wandering lines, stretched along the height
         float rv = texture2D(cloudMap, vec2(q.x * 0.085 + cN3 * 0.05, q.y * 0.011)).r;
         float rv2 = texture2D(cloudMap, vec2(q.x * 0.17 + 0.5 + cN * 0.04, q.y * 0.023)).g;
         roots += w * max(1.0 - smoothstep(0.008, 0.030, abs(rv - 0.5)), 0.75 * (1.0 - smoothstep(0.006, 0.022, abs(rv2 - 0.47))));
       }
       if (mossy > 0.03) {
         vec4 mc, mn;
         scanLayer(${L('moss')}, q * 0.3, qx * 0.3, qy * 0.3, cN2, mc, mn);
         mc.rgb *= mix(vec3(1.0), vec3(0.62, 1.02, 0.42) * (0.8 + 0.6 * cN3), lush);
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
     if (lush > 0.02) {
       rc.rgb *= mix(vec3(1.0), vec3(0.60, 0.62, 0.54), lush); // wet stone under the trees is dark
       rn.z = mix(rn.z, rn.z * (0.55 + 0.6 * cN2), lush);
       float fall = lush * smoothstep(0.40, 0.75, up) * smoothstep(0.40, 0.62, cN * 0.55 + cN3 * 0.45);
       if (fall > 0.02) {
         vec4 lc, ln;
         scanLayer(${L('litter')}, gUV / 2.6, dX / 2.6, dY / 2.6, cN2, lc, ln);
         float lw = scanOver(fall, rc.a, lc.a);
         rc = mix(rc, lc, lw); rn = mix(rn, ln, lw);
       }
       float rk = clamp(roots, 0.0, 1.0) * lush * smoothstep(0.30, 0.55, texture2D(cloudMap, gWorld.xz * 0.031 + gy * 0.013).g) * (1.0 - up * up);
       rc.rgb = mix(rc.rgb, vec3(0.105, 0.070, 0.038) * (0.6 + 1.1 * rn.w * cN3), rk * 0.88);
     }
     // the volcano: black basalt ribbed with gullies, ash on the flats, lava channels from the crown and fire in the cooled crust
     if (biome.w > 0.02) {
       float vw = smoothstep(0.02, 0.5, biome.w);
       vec2 d = gWorld.xz - summit.xy;
       float ang = atan(d.y, d.x), rad = max(length(d), 1.0), turn = ang * 0.159155;
       // gullies: ribs running down the cone, their slopes laid into the normal so the sun finds them
       float meander = (textureLod(cloudMap, vec2(rad * 0.009, turn * 7.0), 0.0).g - 0.5) * 0.3;
       vec2 ua = vec2(turn * 14.0 + meander, rad * 0.009), ub = vec2(turn * 41.0 + 0.37 + meander * 2.2, rad * 0.026);
       float fa = textureLod(cloudMap, ua, 0.0).r, fb = textureLod(cloudMap, ub, 0.0).g;
       float lean = (textureLod(cloudMap, ua + vec2(0.03, 0.0), 0.0).r - textureLod(cloudMap, ua - vec2(0.03, 0.0), 0.0).r) * 1.6
         + (textureLod(cloudMap, ub + vec2(0.03, 0.0), 0.0).g - textureLod(cloudMap, ub - vec2(0.03, 0.0), 0.0).g) * 0.7;
       rb += vec3(-d.y, 0.0, d.x) / rad * lean * vw;
       float flow = smoothstep(0.52, 0.66, fa * 0.6 + fb * 0.4);
       float lift = smoothstep(0.24, 0.78, rc.a);
       vec3 stone = vec3(dot(rc.rgb, vec3(0.333))) * mix(vec3(1.10, 0.90, 0.80), vec3(0.88, 0.92, 1.04), flow);
       stone *= mix(0.62, 1.50, lift) * mix(1.2, 0.45, flow) * (0.75 + 0.5 * cN2) * clamp(1.0 + lean * 0.55, 0.5, 1.7);
       float ash = smoothstep(0.50, 0.82, up) * smoothstep(0.36, 0.60, cN * 0.45 + cN3 * 0.35 + (0.5 - rc.a) * 0.5 + 0.1) * (1.0 - flow * 0.7);
       float grit = texture2D(cloudMap, gUV * 0.37).r;
       stone = mix(stone, vec3(0.165, 0.145, 0.132) * (0.7 + 0.6 * grit), ash);
       rc.rgb = mix(rc.rgb, stone, vw);
       rn.z = mix(rn.z, mix(mix(0.92, 0.74, flow), 0.98, ash), vw);
       rb *= mix(1.0, mix(1.5, 0.45, ash), vw);
       float heat = smoothstep(summit.z * 0.38, summit.z * 0.92, gy + (cN2 - 0.5) * 24.0);
       if (heat > 0.001) {
         float pulse = 0.78 + 0.22 * sin(currentClock * 1.3 + cN * 12.0 + rad * 0.11);
         // the cooled crust cracks into plates; only some patches of it still burn
         vec2 cp = (gWorld.xz + gy * 0.45 + vec2(cN, texture2D(cloudMap, gUV * 0.043).g) * 4.0) / 6.5;
         float line = lavaCrack(cp), wide = 0.05 + 0.09 * heat, soft = min(0.3, fwidth(line));
         float crack = 1.0 - smoothstep(wide * 0.6, wide + soft, line);
         float live = smoothstep(0.39, 0.50, texture2D(cloudMap, gWorld.xz * 0.011 + 0.2).r + heat * 0.12 - 0.04);
         // five channels wander down from the crown, their skin drifting with the flow
         float lane = turn * 5.0 + (textureLod(cloudMap, vec2(rad * 0.006, turn * 3.0), 0.0).r - 0.5) * 1.7;
         float off = abs(fract(lane) - 0.5) * rad * 1.2566;
         float bed = (1.1 + 2.4 * heat) * (0.6 + 0.8 * textureLod(cloudMap, vec2(rad * 0.021, floor(lane) * 0.31), 0.0).g);
         float river = (1.0 - smoothstep(bed * 0.45, bed, off)) * smoothstep(0.12, 0.45, heat) * smoothstep(8.0, 22.0, rad);
         float skin = smoothstep(0.36, 0.56, texture2D(cloudMap, vec2(off * 0.14 + floor(lane) * 0.2, rad * 0.12 - currentClock * 0.09)).r);
         float plates = smoothstep(0.06, 0.22, line) * (1.0 - skin * 0.7);
         float hot = heat * vw * max(crack * live * (1.0 - ash * 0.8), river * (1.0 - 0.85 * plates));
         float core = max((1.0 - smoothstep(0.0, wide * 0.55, line)) * live, river * (1.0 - smoothstep(0.0, bed * 0.5, off)) * skin * (1.0 - plates));
         landGlow = mix(vec3(1.5, 0.13, 0.01), vec3(3.6, 1.45, 0.22), core * heat) * hot * pulse;
         rc.rgb = mix(rc.rgb, vec3(0.012, 0.007, 0.005), clamp(max(river, (1.0 - smoothstep(0.0, wide * 2.6, line)) * live) * 1.2, 0.0, 1.0) * heat * vw * 0.75);
       }
     }
     float w = scanOver(stoneW, gc.a, rc.a);
     gc = mix(gc, rc, w); gn = mix(gn, rn, w);
     bend = mix(bend, rb * 1.25, w);
     tMixR = w;
   }
   tMixG = turf;

   float slick = (1.0 - step(0.02, biome.w)) * smoothstep(5.0, 11.0, gy + cN * 4.0) * smoothstep(0.985, 0.86, up) * (1.0 - farCliffs);
   if (slick > 0.02) {
     vec4 mc, mn, lc, ln;
     scanLayer(${L('moss')}, gUV / 3.4, dX / 3.4, dY / 3.4, cN, mc, mn);
     scanLayer(${L('litter')}, gUV / 2.4 + 0.31, dX / 2.4, dY / 2.4, cN2, lc, ln);
     gc.rgb *= mix(vec3(1.0), vec3(0.66, 0.66, 0.56), slick);
     float fall = scanOver(slick * smoothstep(0.40, 0.56, cN2 * 0.45 + cN3 * 0.55), gc.a, lc.a);
     gc = mix(gc, lc, fall); gn = mix(gn, ln, fall);
     float pad = scanOver(slick * smoothstep(0.34, 0.50, cN * 0.5 + texture2D(cloudMap, gUV * 0.033).r * 0.5), gc.a, mc.a);
     mc.rgb *= vec3(0.60, 1.05, 0.40) * (0.8 + 0.6 * cN3);
     gc = mix(gc, mc, pad); gn = mix(gn, mn, pad);
   }

   // ---- distant forest
   if (farCliffs > 0.001 && biome.w < 0.5) {
     vec3 canopy = texture2D(forest, (gPos.xz + vec2(0.47, -0.06) * gy) * 0.013, -1.0).rgb;
     vec3 jungle = canopy * vec3(0.92, 1.12, 0.9) + vec3(0.004, 0.011, 0.005);
     gc.rgb = mix(gc.rgb, jungle, farCliffs * mix(turf, smoothstep(0.32, 0.78, up) * 0.62, tMixR));
   }

   // ---- water on the ground
   float soak = 1.0 - tWet;
   // under water: bleached coral sand, near neutral, so the water above turns it turquoise
   vec3 pale = mix(mix(gc.rgb, vec3(dot(gc.rgb, vec3(0.2126, 0.7152, 0.0722))), 0.4) * vec3(0.80, 0.80, 0.73), gc.rgb * 0.58, tMixR) * (1.0 - 0.3 * clamp((wind - 1.0) * 0.6, 0.0, 1.0));
   gc.rgb = mix(gc.rgb * mix(vec3(1.0), mix(vec3(0.58, 0.47, 0.29), vec3(0.58), tMixR), soak), pale, under);
   landRough = clamp(mix(gn.z, mix(0.29, 0.08, film), soak * (1.0 - 0.45 * tMixR)), 0.07, 1.0);
   float gale = clamp((wind - 1.0) * 0.6, 0.0, 1.0);
   landRough = mix(max(landRough, 0.5 * gale), 0.92, under); // no hard glints on the bed or in a storm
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
     // the ripples are sunlight: gone at night and under a storm, faint where the water is ankle deep
     float caFade = (1.0 - smoothstep(16.0, 55.0, vDepth)) * smoothstep(0.15, 0.85, skyLight.w) * (1.0 - gale) * mix(0.3, 1.0, smoothstep(0.2, 1.8, -gy));
     if (caFade > 0.001) {
       // light focused by two sets of waves meets only where both are bright: thin moving lines on the bed's own colour
       // the green plane has the roundest lines; squared they stay thin, and a little mip bias takes the corners off
       float c1 = texture2D(caustMap, gWorld.xz * 0.23 + vec2(t * 0.036, -t * 0.028), 0.35).g, c2 = texture2D(caustMap, gWorld.zx * 0.185 - vec2(t * 0.029, t * 0.041), 0.35).g;
       float web = min(c1, c2);
       caustTerm = submerged * (soil * vec3(5.6, 6.6, 6.0) * web * web + vec3(0.004, 0.014, 0.016)) * caFade;
     }
   }
   diffuseColor.rgb = (soil * mix(1.0, biome.z, 0.6) * (1.0 + submerged * 0.35) + caustTerm) * exp(-vec3(0.2, 0.04, 0.025) * max(0.0, -gWorld.y));`

// Ceniza's highest ground: x, z and height
function summit() {
  const a = islands[6], { heights, rx, rz, w } = groundGrid(a)
  let at = 0
  for (let k = 1; k < heights.length; k++) if (heights[k] > heights[at]) at = k
  return new T.Vector3(a.x + (at % w) - rx, a.z + Math.floor(at / w) - rz, heights[at])
}

// Embers that fly up from the summit and slow steam above them; one draw each, moved on the GPU
function plume(scene: T.Scene, clock: T.IUniform<number>) {
  const s = summit(), top = new T.Vector3(s.x, s.z, s.y)
  for (const hot of [true, false]) {
    const n = hot ? 260 : 26, seed = new Float32Array(n * 4), rng = rand(hot ? 6161 : 7171)
    for (let k = 0; k < seed.length; k++) seed[k] = rng()
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3))
    geo.setAttribute('seed', new T.BufferAttribute(seed, 4))
    geo.boundingSphere = new T.Sphere(new T.Vector3(top.x, top.y + 30, top.z), 120)
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: hot ? T.AdditiveBlending : T.NormalBlending,
      uniforms: { clock, top: { value: top }, uSmoke },
      vertexShader: `uniform float uSmoke, clock; uniform vec3 top; attribute vec4 seed; varying float age; varying float fade; varying float turn;
        void main() {
          age = fract(clock * ${hot ? '(0.07 + seed.w * 0.09)' : '(0.018 + seed.w * 0.012)'} + seed.x);
          float a = seed.y * 6.283, r = sqrt(seed.z) * ${hot ? '34.0' : '11.0'};
          vec3 p = top + vec3(cos(a) * r, ${hot ? '-6.0 + age * (16.0 + seed.w * 30.0)' : '-2.0 + age * 62.0'}, sin(a) * r);
          p.x += ${hot ? 'sin(clock * 1.7 + seed.w * 40.0) * age * 3.0 + age * 9.0' : 'age * age * 34.0'};
          p.z += ${hot ? 'cos(clock * 1.3 + seed.y * 30.0) * age * 3.0' : 'age * age * 12.0'};
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(900.0, ${hot ? '(0.16 + seed.w * 0.2)' : '(7.0 + age * 24.0)'} * projectionMatrix[1][1] * 420.0 * uSmoke / -mv.z);
          fade = smoothstep(0.0, 0.16, age) * (1.0 - smoothstep(0.55, 1.0, age)) * ${hot ? '(1.0 - smoothstep(260.0, 520.0, -mv.z))' : 'smoothstep(14.0, 50.0, -mv.z) * (1.0 - smoothstep(500.0, 900.0, -mv.z))'};
          turn = seed.w * 6.283;
        }`,
      fragmentShader: `varying float age; varying float fade; varying float turn;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          ${hot
            ? `float d = 1.0 - smoothstep(0.25, 1.0, length(q));
          gl_FragColor = vec4(mix(vec3(4.0, 1.5, 0.25), vec3(1.6, 0.18, 0.02), age), d * fade);`
            : `float lump = 0.14 * sin(q.x * 5.0 + turn) * sin(q.y * 6.0 - turn * 2.0) + 0.09 * sin((q.x + q.y) * 11.0 + turn * 3.0);
          float d = 1.0 - smoothstep(0.25, 0.95, length(q) + lump);
          gl_FragColor = vec4(mix(vec3(0.42, 0.20, 0.11), vec3(0.30, 0.28, 0.28), smoothstep(0.0, 0.4, age)) * (1.0 - q.y * 0.3), d * fade * 0.30);`}
        }`,
    })
    const points = new T.Points(geo, mat)
    points.renderOrder = 6
    scene.add(points)
  }
}

function scannedLand(textures: Textures, scans: LandScans, clock: T.IUniform<number>, skyLight: T.IUniform<T.Vector4>, wind: T.IUniform<number>) {
  const mat = new T.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      currentClock: clock,
      forest: { value: textures.canopy },
      caustMap: { value: textures.caustics },
      cloudMap: { value: textures['cloud-noise'] },
      landC: { value: scans.colour },
      landN: { value: scans.detail },
      summit: { value: summit() },
      skyLight,
      wind,
    })
    for (const chunk of ['map_fragment', 'emissivemap_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'lights_fragment_end'])
      if (!s.fragmentShader.includes(`#include <${chunk}>`)) console.error('land shader chunk missing', chunk)
    const vary = 'varying vec3 gPos; varying vec3 gWorld; varying vec3 gNorm; varying vec4 biome; varying float vDepth;\n'
    s.vertexShader = vary + 'attribute vec4 ecology;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      gPos = position;
      gWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gNorm = normalize(mat3(modelMatrix) * objectNormal);
      biome = ecology;
      vDepth = length((modelViewMatrix * vec4(position, 1.0)).xyz);`)
    s.fragmentShader = vary + `uniform float currentClock; uniform sampler2D forest, caustMap, cloudMap; uniform vec3 summit; uniform vec4 skyLight; uniform float wind;
      vec3 landGlow = vec3(0.0);
      // distance to the nearest crack between cells of cooled lava
      float lavaCrack(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        float a = 8.0, b = 8.0;
        for (int y = -1; y <= 1; y++)
          for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y)), c = i + g;
            float d = length(g + fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5453) - f);
            if (d < a) { b = a; a = d; } else if (d < b) b = d;
          }
        return b - a;
      }
      float tWet = 1.0, tMixG = 0.0, tMixR = 0.0, landRough = 0.9, landAO = 1.0, landShade = 1.0; vec3 landBend = vec3(0.0);
      ${SCAN_GLSL}
      ` + s.fragmentShader
      .replace('#include <map_fragment>', GROUND)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += landGlow;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix) * landBend * 1.12);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= landShade * mix(1.0, landAO, 0.55);
        reflectedLight.directSpecular *= landShade * landAO;
        reflectedLight.indirectDiffuse *= landAO;
        reflectedLight.indirectSpecular *= landAO * mix(1.0, 0.35, tMixG * (1.0 - tMixR));`)
  }
  mat.customProgramCacheKey = () => 'island-scans-3'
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
  if (!fast) plume(scene, clock)
  const mat = scans && !fast ? scannedLand(textures, scans, clock, sun, wind) : landMaterial(textures, fast, clock)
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
