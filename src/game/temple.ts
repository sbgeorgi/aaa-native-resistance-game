import * as T from 'three'
import type { Assets } from './assets'
import type { Dungeon } from './dungeon'
import { depthsArt, loadDepths, TEMPLE_SETS, type DepthAssets } from './depths/assets'
import { buildFx } from './depths/fx'
import { bakeField, glow, bindField, type Field } from './depths/light'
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
  let below = true, failed = false
  // fight.css hides the HUD behind a cover labelled 'Entering': only while it loads in front of her, or the way out is gone too
  const mask = () => {
    if (!cover) return
    cover.style.display = below ? '' : 'none' // she may climb out while it loads, or after it failed
    cover.setAttribute('aria-label', `${below && !failed ? 'Entering' : 'The way into'} the ${theme.name}`)
  }
  if (host.canvas?.parentElement) {
    cover = document.createElement('div')
    cover.style.cssText = `position:absolute;inset:0;pointer-events:none;transition:opacity .45s;background:#050708 url(${depthsArt(TEMPLE_SETS[dungeon.site].art)}) center/cover no-repeat`
    mask()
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
  let gone = false, warming = false
  // everything a build made; also what a failed build leaves behind
  const free = () => {
    fx?.dispose()
    stage?.dispose()
    chamber.field?.dispose()
    extra.splice(0).forEach((t) => t.dispose())
    depth?.dispose()
    fx = stage = depth = chamber.field = null
  }
  const chamber = {
    hall,
    dungeon,
    theme,
    field: null as Field | null,
    ready: false,
    entryMs: 0,
    update(s: Simulation) {
      hall.visible = s.below && chamber.ready
      if (below !== s.below) (below = s.below), mask()
      bindField(s.below ? chamber.field : null)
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
      bindField(null)
      hall.removeFromParent()
      // three throws if a material goes while its compile is pending: build() frees once that settles
      if (!warming) free()
    },
  }

  const build = async () => {
    const plan = dungeon.plan
    const loader = new T.TextureLoader()
    const more = [...plan.props.map((p) => p.model), ...plan.urns.map((u) => u.model), ...(theme.roots ? ['root-single'] : [])]
    // settled one by one: whatever did arrive is given back when another did not
    const got = await Promise.allSettled([
      loadDepths(dungeon.site, low, more),
      loader.loadAsync(depthsArt('mural-tide')),
      loader.loadAsync(depthsArt('mural-tide-normal')),
    ])
    const [l, a1, a2] = got
    if (l.status !== 'fulfilled' || a1.status !== 'fulfilled' || a2.status !== 'fulfilled') {
      for (const r of got) if (r.status === 'fulfilled') r.value.dispose()
      throw got.find((r) => r.status === 'rejected')!.reason
    }
    const library = l.value, map = a1.value, normalMap = a2.value
    map.colorSpace = T.SRGBColorSpace
    extra.push(map, normalMap)
    if (gone) return void (extra.forEach((t) => t.dispose()), library.dispose())
    depth = library
    stage = buildStage({ dungeon, depth, kit: a.models.sovereign, theme, mural: { map, normalMap }, low })
    hall.add(stage.group)
    fx = buildFx(hall, depth, low, dungeon)
    const field = (chamber.field = bakeField(plan, theme))
    bindField(field) // the shaders compile with the field bound
    warming = true
    await host.warm?.(hall).catch(() => {})
    warming = false
    if (gone) return free()
    chamber.ready = true
    chamber.entryMs = Math.round(performance.now() - started)
    lift()
  }
  const run = () => void build().catch((e) => {
    console.error('temple', e)
    warming = false
    free()
    if (gone || !cover) return
    const retry = document.createElement('button')
    retry.textContent = 'The way down did not load. Try again'
    retry.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:auto;z-index:20;padding:14px 22px;font:600 16px Georgia,serif;color:#f4e7c8;background:#14100cee;border:1px solid #a4743a;border-radius:8px;cursor:pointer'
    retry.onclick = () => {
      retry.remove()
      failed = false
      mask()
      run()
    }
    cover.append(retry)
    failed = true
    mask()
  })
  run()
  return chamber
}
