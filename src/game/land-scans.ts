import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// The ground's photoscans (0.29), packed by tools/scans/pack-scans.py from CC0 Poly Haven surfaces. Ten materials share two array
// textures, so the whole land costs two samplers: `colour` holds albedo + height, `detail` normal.xy + roughness + occlusion.
export const LAYERS = ['sand', 'wetsand', 'shore', 'grass', 'litter', 'soil', 'cliff', 'coral', 'moss', 'basalt'] as const
export type Layer = (typeof LAYERS)[number]
export const layerId = (name: Layer) => LAYERS.indexOf(name).toFixed(1)
export type LandScans = { colour: T.Texture; detail: T.Texture }

let cached: { gl: T.WebGLRenderer; fine: boolean; scans: Promise<LandScans> } | undefined

async function picture(url: string, size: number, srgb: boolean) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  const bitmap = await createImageBitmap(await res.blob(), {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
    resizeWidth: size,
    resizeHeight: size,
    resizeQuality: 'high',
  })
  const t = new T.Texture(bitmap)
  t.flipY = false
  t.generateMipmaps = false
  t.minFilter = t.magFilter = T.LinearFilter
  t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
  t.needsUpdate = true
  return { t, free: () => { t.dispose(); bitmap.close() } }
}

/** fine: 2048 px colour (Cinematic); else 1024 px, which already is one texel a pixel at the camera's distance on a 1440p screen */
export function loadLandScans(gl: T.WebGLRenderer, fine: boolean, progress: (n: number) => void = () => {}) {
  if (cached?.gl === gl && cached.fine === fine) return cached.scans
  const size = fine ? 2048 : 1024, small = 1024
  const make = (s: number, srgb: boolean) => {
    const rt = new T.WebGLArrayRenderTarget(s, s, LAYERS.length, { depthBuffer: false, type: T.UnsignedByteType, format: T.RGBAFormat })
    const t = rt.texture
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
    t.generateMipmaps = true
    t.minFilter = T.LinearMipmapLinearFilter
    t.magFilter = T.LinearFilter
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = Math.min(fine ? 12 : 6, gl.capabilities.getMaxAnisotropy())
    t.userData.sharedAsset = true
    return rt
  }
  const colour = make(size, true), detail = make(small, false)
  const blit = (body: string) =>
    new T.ShaderMaterial({
      uniforms: { a: { value: null }, b: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D a, b; varying vec2 vUv; void main(){ ${body} }`,
      depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false,
    })
  const toColour = blit('gl_FragColor = vec4(texture2D(a, vUv).rgb, texture2D(b, vUv).b);'),
    toDetail = blit('vec3 m = texture2D(b, vUv).rgb; gl_FragColor = vec4(texture2D(a, vUv).rg, m.g, m.r);')
  const scans = (async () => {
    const quad = new FullScreenQuad()
    let done = 0
    // four layers at a time: twenty decoded 2K pictures at once would be 350 MB
    const queue = LAYERS.map((name, i) => ({ name, i }))
    const work = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const at = `/textures/land/${job.name}`
        const [c, n, m] = await Promise.all([picture(`${at}-c.webp`, size, true), picture(`${at}-n.webp`, small, false), picture(`${at}-m.webp`, small, false)])
        const was = gl.getRenderTarget(), tone = gl.autoClear
        gl.autoClear = false
        toColour.uniforms.a.value = c.t; toColour.uniforms.b.value = m.t
        quad.material = toColour
        gl.setRenderTarget(colour, job.i)
        quad.render(gl)
        toDetail.uniforms.a.value = n.t; toDetail.uniforms.b.value = m.t
        quad.material = toDetail
        gl.setRenderTarget(detail, job.i)
        quad.render(gl)
        gl.setRenderTarget(was)
        gl.autoClear = tone
        for (const p of [c, n, m]) p.free()
        progress(++done / LAYERS.length)
      }
    }
    await Promise.all([work(), work(), work()])
    toColour.dispose(); toDetail.dispose(); quad.dispose()
    return { colour: colour.texture, detail: detail.texture }
  })()
  cached = { gl, fine, scans }
  scans.catch(() => { cached = undefined })
  return scans
}

// Shared GLSL. `scanLayer` hides the repeat: where a slow noise `k` crosses a step the tile is shifted, and the two shifts are joined
// along the relief instead of a soft fade. dx, dy: the unshifted coordinates' derivatives.
export const SCAN_GLSL = /* glsl */ `
  uniform sampler2DArray landC, landN;
  void scanLayer(float id, vec2 uv, vec2 dx, vec2 dy, float k, out vec4 c, out vec4 n) {
    float l = k * 9.0, i = floor(l), f = smoothstep(0.3, 0.7, l - i);
    vec2 oa = fract(sin(vec2(12.98, 78.23) * (i + 1.0)) * 437.58), ob = fract(sin(vec2(12.98, 78.23) * (i + 2.0)) * 437.58);
    if (f < 0.99) { c = textureGrad(landC, vec3(uv + oa, id), dx, dy); n = textureGrad(landN, vec3(uv + oa, id), dx, dy); }
    if (f > 0.01) {
      vec4 c2 = textureGrad(landC, vec3(uv + ob, id), dx, dy), n2 = textureGrad(landN, vec3(uv + ob, id), dx, dy);
      float w = f < 0.99 ? smoothstep(0.3, 0.7, f + (c2.a - c.a) * 1.6 * f * (1.0 - f)) : 1.0;
      c = f < 0.99 ? mix(c, c2, w) : c2;
      n = f < 0.99 ? mix(n, n2, w) : n2;
    }
  }
  // how far material b, with cover w, has come through a: their relief decides which stands on top
  float scanOver(float w, float ha, float hb) { return smoothstep(0.32, 0.68, w + (hb - ha) * 2.2 * w * (1.0 - w)); }
`
