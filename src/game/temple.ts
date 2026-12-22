import * as T from 'three'
import type { Assets } from './assets'
import type { Dungeon } from './dungeon'
import { depthsArt, loadDepths, TEMPLE_SETS, type DepthAssets } from './depths/assets'
import { buildFx } from './depths/fx'
import { bakeField, glow, useField, type Field } from './depths/light'
import { buildStage } from './depths/stage'
import { DEPTH_THEMES } from './depths/themes'
import type { Simulation } from './simulation'

export type Chamber = ReturnType<typeof buildChamber>

export type ChamberHost = {
  canvas?: HTMLCanvasElement // the threshold painting covers it while the temple loads
  warm?: (hall: T.Group) => Promise<unknown> // compile shaders and upload textures before the first look
}

/** One temple floor. Returns at once; the hall fills and `field` appears when its library has loaded. */
export function buildChamber(scene: T.Scene, a: Assets, low: boolean, dungeon: Dungeon, host: ChamberHost = {}) {
  const hall = new T.Group()
  hall.visible = false
  scene.add(hall)
  const theme = DEPTH_THEMES[dungeon.site]
  const started = performance.now()
  let cover: HTMLDivElement | null = null
  if (host.canvas?.parentElement) {
    cover = document.createElement('div')
    cover.setAttribute('aria-label', `Entering the ${theme.name}`)
    cover.style.cssText = `position:absolute;inset:0;pointer-events:none;transition:opacity .45s;background:#050708 url(${depthsArt(TEMPLE_SETS[dungeon.site].art)}) center/cover no-repeat`
    host.canvas.after(cover)
  }
  const lift = () => {
    const c = cover
    cover = null
    if (!c) return
    c.style.opacity = '0'
    setTimeout(() => c.remove(), 500)
  }

  let depth: DepthAssets | null = null, stage: ReturnType<typeof buildStage> | null = null, fx: ReturnType<typeof buildFx> | null = null
  const extra: T.Texture[] = []
  let gone = false
  const chamber = {
    hall,
    dungeon,
    theme,
    field: null as Field | null,
    ready: false,
    entryMs: 0,
    update(s: Simulation) {
      hall.visible = s.below && chamber.ready
      useField(s.below ? chamber.field : null)
      if (!s.below || !chamber.ready) return
      glow.uNow.value = s.time
      glow.uHero.value.set(s.j.x, s.y + 1.1, s.j.z)
      glow.uCut.value = 1
      stage!.update(s)
      fx!.update(s)
    },
    dispose() {
      if (gone) return
      gone = true
      lift()
      useField(null)
      fx?.dispose()
      stage?.dispose()
      chamber.field?.dispose()
      extra.forEach((t) => t.dispose())
      depth?.dispose()
      hall.removeFromParent()
    },
  }

  const build = async () => {
    const plan = dungeon.plan
    const loader = new T.TextureLoader()
    const more = [...plan.props.map((p) => p.model), ...plan.urns.map((u) => u.model), ...(theme.roots ? ['root-single'] : [])]
    const [library, map, normalMap] = await Promise.all([
      loadDepths(dungeon.site, low, more),
      loader.loadAsync(depthsArt('mural-tide')),
      loader.loadAsync(depthsArt('mural-tide-normal')),
    ])
    map.colorSpace = T.SRGBColorSpace
    extra.push(map, normalMap)
    if (gone) return void (extra.forEach((t) => t.dispose()), library.dispose())
    depth = library
    stage = buildStage({ dungeon, depth, kit: a.models.sovereign, theme, mural: { map, normalMap }, low })
    hall.add(stage.group)
    fx = buildFx(hall, depth, low, dungeon)
    const field = bakeField(plan, theme)
    useField(field) // the shaders compile with the field bound
    await host.warm?.(hall).catch(() => {})
    if (gone) return field.dispose()
    chamber.field = field
    chamber.ready = true
    chamber.entryMs = Math.round(performance.now() - started)
    lift()
  }
  build().catch((e) => {
    console.error('temple', e)
    lift()
  })
  return chamber
}
