import { useEffect, useRef, useState } from 'react'
import type { Object3D } from 'three'
import { BASE_BY_ID, RARITY_COLORS, type ItemInstance } from '@/game/items'

// Turntable preview of one item (canvas, lights and orbit ported from attempt B ui/armory/Item3DViewer.tsx). The mesh comes from
// gear-visual.ts, the same source as on the player: the item's forged GLB through its one-request cache when assets.ts maps one,
// else (or once that load failed) the procedural piece. Three and the loader are imported only when a preview opens.
type Status = 'loading' | 'forged' | 'procedural' | 'none' | 'failed'
const STATUS_TEXT: Record<Status, string> = {
  loading: 'Loading model…',
  forged: 'Drag to turn',
  procedural: 'Drag to turn',
  none: 'No 3D preview',
  failed: '3D preview unavailable',
}

export function Item3DViewer({ item, height = 180 }: { item: ItemInstance; height?: number }) {
  const host = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('loading')
  const { baseId, uniqueId, rarity } = item

  useEffect(() => {
    const el = host.current
    const base = BASE_BY_ID[baseId]
    if (!el || !base) return
    let alive = true,
      cleanup: (() => void) | undefined
    setStatus('loading')

    async function init(container: HTMLDivElement) {
      const [T, gv] = await Promise.all([import('three'), import('@/game/gear-visual')])
      if (!alive) return
      const scene = new T.Scene(),
        camera = new T.PerspectiveCamera(34, 1, 0.02, 40),
        renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.toneMapping = T.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.24
      const key = new T.DirectionalLight(0xffe6c2, 3.2)
      key.position.set(3.8, 5.2, 4.4)
      const rim = new T.DirectionalLight(RARITY_COLORS[rarity].beam, 2.8)
      rim.position.set(-4.2, 2.6, -3.4)
      const fill = new T.DirectionalLight(0x7beee0, 1.4)
      fill.position.set(0.6, -2.8, 3.2)
      scene.add(key, rim, fill, new T.HemisphereLight(0xd9f2ea, 0x3b352c, 2.2))
      renderer.domElement.style.width = renderer.domElement.style.height = '100%'
      renderer.domElement.setAttribute('aria-label', `3D view of ${base.name}`)
      container.replaceChildren(renderer.domElement)
      camera.position.set(0, 0.35, 3.25)
      camera.lookAt(0, 0, 0)

      const pivot = new T.Group()
      pivot.rotation.y = 0.45
      scene.add(pivot)
      // Only the procedural piece is ours to dispose; a forged clone shares geometry and materials with the gear-visual cache.
      let owned: Object3D | undefined,
        placed = false,
        frame = 0,
        dragging = false,
        px = 0,
        py = 0,
        last = 0
      const modelKey = gv.itemModelKey({ baseId, uniqueId })
      // Called each frame until it places a mesh; while the model is 'loading' this is a cache lookup, not a new request.
      const place = () => {
        const got = modelKey ? gv.requestForged(modelKey) : 'failed'
        if (got === 'loading') return
        placed = true
        const obj = got instanceof T.Group ? got.clone(true) : (owned = gv.procedural(base.slot, base, rarity))
        const box = new T.Box3().setFromObject(obj)
        if (box.isEmpty()) return setStatus('none') // weapons have no procedural piece here (actors.ts gear() draws them)
        const size = box.getSize(new T.Vector3()),
          span = 1.65 / Math.max(size.y, size.x * 0.92, size.z * 0.92, 0.01)
        obj.scale.multiplyScalar(span)
        obj.position.sub(box.getCenter(new T.Vector3()).multiplyScalar(span))
        pivot.add(obj)
        setStatus(got instanceof T.Group ? 'forged' : 'procedural')
      }
      const ro = new ResizeObserver(() => {
        const w = Math.max(1, container.clientWidth),
          h = Math.max(1, container.clientHeight)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        renderer.setSize(w, h, false)
      })
      ro.observe(container)
      const abort = new AbortController(),
        sig = { signal: abort.signal },
        canvas = renderer.domElement
      canvas.addEventListener(
        'pointerdown',
        (e) => {
          canvas.setPointerCapture(e.pointerId)
          dragging = true
          px = e.clientX
          py = e.clientY
        },
        sig,
      )
      canvas.addEventListener(
        'pointermove',
        (e) => {
          if (!dragging) return
          pivot.rotation.y += (e.clientX - px) * 0.013
          pivot.rotation.x = Math.max(-1.1, Math.min(1.1, pivot.rotation.x + (e.clientY - py) * 0.01))
          px = e.clientX
          py = e.clientY
        },
        sig,
      )
      canvas.addEventListener('lostpointercapture', () => (dragging = false), sig)
      const loop = (now: number) => {
        if (!placed) place()
        if (last && !dragging) pivot.rotation.y += Math.min(40, now - last) * 0.00065
        last = now
        renderer.render(scene, camera)
        frame = requestAnimationFrame(loop)
      }
      frame = requestAnimationFrame(loop)
      cleanup = () => {
        cancelAnimationFrame(frame)
        ro.disconnect()
        abort.abort()
        owned?.traverse((o) => {
          if (o instanceof T.Mesh) {
            o.geometry.dispose()
            for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose()
          }
        })
        renderer.dispose()
        renderer.forceContextLoss()
        canvas.remove()
      }
    }

    init(el).catch(() => {
      cleanup?.()
      cleanup = undefined
      if (alive) setStatus('failed')
    })
    return () => {
      alive = false
      cleanup?.()
    }
  }, [baseId, uniqueId, rarity])

  const c = RARITY_COLORS[rarity]
  return (
    <div
      style={{
        position: 'relative',
        height,
        flex: 'none',
        border: `1px solid ${c.border}`,
        boxShadow: `inset 0 0 42px ${c.hex}18`,
        background: 'radial-gradient(circle at 50% 45%, rgba(40, 60, 54, 0.55), rgba(6, 11, 10, 0.9))',
      }}
    >
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      <span style={{ position: 'absolute', left: 8, bottom: 6, fontSize: '0.75em', color: 'var(--muted)', pointerEvents: 'none' }}>
        {STATUS_TEXT[status]}
      </span>
    </div>
  )
}
