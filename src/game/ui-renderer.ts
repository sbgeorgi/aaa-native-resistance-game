import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

/**
 * Shared pooled WebGL2 renderer for all UI preview widgets (HeroDoll, Item3DViewer).
 * Previously every HeroDoll mount created a probe context + a 2nd WebGLRenderer + PMREM,
 * and every Item3DViewer mount created a 3rd WebGLRenderer — causing 14–21 active WebGL2
 * contexts across 7 parallel tabs and crashing the shared headless Chrome process.
 * Now ALL HeroDoll and Item3DViewer instances share ONE WebGL2 context and ONE cached
 * RoomEnvironment PMREM texture, blitting each frame onto a lightweight 2D <canvas>.
 */

let sharedRenderer: T.WebGLRenderer | null = null
let sharedEnvRT: T.WebGLRenderTarget | null = null
let refCount = 0
let curW = 0
let curH = 0
let curDpr = 1
let cachedCompact: boolean | null = null

export function isCompactDevice(): boolean {
  if (cachedCompact !== null) return cachedCompact
  const probe = document.createElement('canvas').getContext('webgl2')
  const info = probe?.getExtension('WEBGL_debug_renderer_info')
  const slow =
    !!info && /swiftshader|llvmpipe|software/i.test(String(probe!.getParameter(info.UNMASKED_RENDERER_WEBGL)))
  probe?.getExtension('WEBGL_lose_context')?.loseContext()
  cachedCompact =
    slow ||
    navigator.hardwareConcurrency <= 2 ||
    (typeof matchMedia === 'function' && matchMedia('(max-width:720px), (pointer:coarse)').matches)
  return cachedCompact
}

export function getUiRenderer(): T.WebGLRenderer {
  if (!sharedRenderer) {
    sharedRenderer = new T.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
    sharedRenderer.outputColorSpace = T.SRGBColorSpace
    sharedRenderer.toneMapping = T.ACESFilmicToneMapping
    sharedRenderer.setClearColor(0x000000, 0)
    curW = 0
    curH = 0
    curDpr = 0
  }
  return sharedRenderer
}

export function acquireUiRenderer(): T.WebGLRenderer {
  refCount++
  return getUiRenderer()
}

export function releaseUiRenderer() {
  refCount = Math.max(0, refCount - 1)
  // Intentionally keep the single shared UI WebGL context warm so reopening Inventory
  // or switching slots never stalls on context creation or PMREM recompilation.
}

export function getRoomEnvironment(): T.Texture {
  const renderer = getUiRenderer()
  if (!sharedEnvRT) {
    const pm = new T.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    sharedEnvRT = pm.fromScene(room, 0.04)
    room.dispose()
    pm.dispose()
  }
  return sharedEnvRT.texture
}

export function renderUiPreview(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  targetCanvas: HTMLCanvasElement,
  ctx2d: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  exposure: number,
) {
  const renderer = getUiRenderer()
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pxW = Math.max(1, Math.round(cssW * dpr))
  const pxH = Math.max(1, Math.round(cssH * dpr))

  if (targetCanvas.width !== pxW || targetCanvas.height !== pxH) {
    targetCanvas.width = pxW
    targetCanvas.height = pxH
  }
  if (curW !== cssW || curH !== cssH || curDpr !== dpr) {
    curW = cssW
    curH = cssH
    curDpr = dpr
    renderer.setPixelRatio(dpr)
    renderer.setSize(cssW, cssH, false)
  }
  renderer.toneMappingExposure = exposure
  renderer.setClearColor(0x000000, 0)
  renderer.render(scene, camera)

  ctx2d.clearRect(0, 0, pxW, pxH)
  ctx2d.drawImage(renderer.domElement, 0, 0, pxW, pxH)
}

export function uiRendererStats() {
  return {
    active: Boolean(sharedRenderer),
    refCount,
    hasEnv: Boolean(sharedEnvRT),
    programs: sharedRenderer?.info.programs?.length ?? 0,
  }
}
