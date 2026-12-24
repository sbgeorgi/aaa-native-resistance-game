// Compact = phones/tablets and weak CPUs: no composer, light models, lower pixel budget. One rule for every loader: two that
// differ load the whole game twice. ?gfx=full or ?gfx=light overrides the guess (remote desktop, or a check without a GPU)
let software: boolean | undefined
export function softwareGPU() {
  if (software !== undefined) return software
  const probe = document.createElement('canvas').getContext('webgl2'),
    info = probe?.getExtension('WEBGL_debug_renderer_info')
  software = !!info && /swiftshader|llvmpipe|software/i.test(String(probe!.getParameter(info.UNMASKED_RENDERER_WEBGL)))
  probe?.getExtension('WEBGL_lose_context')?.loseContext()
  return software
}
export function isCompactDevice() {
  const gfx = new URLSearchParams(location.search).get('gfx')
  return gfx === 'light' || (gfx !== 'full' && (softwareGPU() || navigator.hardwareConcurrency <= 2 || matchMedia('(max-width:720px), (pointer:coarse)').matches))
}
