'use client'
// The 3D hero wearing the equipped gear, in the middle of the character screen (0.19). Its own small renderer and scene: the game's main
// renderer is never touched. The figure is built like createCast's player (same Amana model, rig, shawl, hair and `Weapon<i>` / `Back`
// mounts), so gear-visual.ts attachGear mounts on it exactly as in the game. Assets come from loadAssets' module cache (instant in a run).
import { useEffect, useRef, useState } from 'react'
import type * as THREE from 'three'
import { SLOTS, type ItemInstance, type Slot } from '@/game/items'
import './armory-visual.css'

type Equipped = Partial<Record<Slot, ItemInstance>>

export function HeroDoll({ equipped, weapon, className }: { equipped: Equipped; weapon: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null),
    latest = useRef({ equipped, weapon }),
    wear = useRef<((e: Equipped, w: number) => void) | undefined>(undefined),
    [ready, setReady] = useState(false)
  // Only what decides the look re-mounts the gear: a new equipped object with the same items costs nothing.
  const sig = SLOTS.map((s) => {
    const it = equipped[s]
    return it ? `${it.baseId}.${it.uniqueId ?? ''}.${it.rarity}` : ''
  }).join()
  useEffect(() => {
    latest.current = { equipped, weapon }
  })
  useEffect(() => {
    wear.current?.(latest.current.equipped, latest.current.weapon)
  }, [sig, weapon])

  useEffect(() => {
    const el = host.current
    if (!el) return
    let alive = true,
      cleanup: (() => void) | undefined

    async function init(container: HTMLDivElement) {
      const [T, assets, gv, { Actor }, { RoomEnvironment }] = await Promise.all([
        import('three'),
        import('@/game/assets'),
        import('@/game/gear-visual'),
        import('@/game/actor'),
        import('three/addons/environments/RoomEnvironment.js'),
      ])
      if (!alive) return
      // The engine's own compact test (engine.ts Engine.make), so loadAssets answers from its cache during a run
      const probe = document.createElement('canvas').getContext('webgl2'),
        info = probe?.getExtension('WEBGL_debug_renderer_info'),
        slow = !!info && /swiftshader|llvmpipe|software/i.test(String(probe!.getParameter(info.UNMASKED_RENDERER_WEBGL)))
      probe?.getExtension('WEBGL_lose_context')?.loseContext()
      const compact = slow || navigator.hardwareConcurrency <= 2 || matchMedia('(max-width:720px), (pointer:coarse)').matches
      const a = await assets.loadAssets(() => {}, compact)
      if (!alive) return

      const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }),
        canvas = renderer.domElement,
        scene = new T.Scene(),
        camera = new T.PerspectiveCamera(28, 1, 0.1, 30),
        pm = new T.PMREMGenerator(renderer)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setClearColor(0x000000, 0)
      renderer.toneMapping = T.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.12
      canvas.className = 'av-doll-canvas'
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', 'Your hero wearing the equipped gear. Drag to turn, double-click to face front.')
      container.replaceChildren(canvas)

      // Character-screen light: warm key from the front left, cool rim from behind, soft fill, a little environment for the metal.
      const key = new T.DirectionalLight(0xffd9a8, 3.1),
        rim = new T.DirectionalLight(0x78c4ff, 3.4),
        fill = new T.HemisphereLight(0xcfe6e0, 0x2a2218, 1.05)
      key.position.set(-2.4, 3.6, -3.4)
      rim.position.set(2.8, 2.4, 3.2)
      scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
      scene.environmentIntensity = 0.32
      pm.dispose()
      scene.add(key, rim, fill)

      // Dark stage disc with a thin gold rim; the actor adds its own soft contact shadow.
      const stageMat = new T.MeshStandardMaterial({ color: 0x1b1611, metalness: 0.3, roughness: 0.62 }),
        rimMat = new T.MeshBasicMaterial({ color: 0x9c7a44, transparent: true, opacity: 0.75 }),
        stage = new T.Mesh(new T.CylinderGeometry(0.56, 0.6, 0.05, 56), stageMat),
        stageRim = new T.Mesh(new T.TorusGeometry(0.585, 0.006, 6, 72).rotateX(Math.PI / 2), rimMat)
      stage.position.y = -0.025
      stageRim.position.y = 0.002
      scene.add(stage, stageRim)

      // The hero, as createCast builds the player
      const blob = assets.glowTexture(),
        hero = new Actor(a.models.amana, scene, blob, 1),
        kit = (k: string) => a.models.sovereign.getObjectByName(k)!.clone(),
        mantle = kit('Shawl'),
        hair = kit('Hairfall')
      hero.figure.getObjectByName('Torso')!.add(mantle)
      hero.figure.getObjectByName('Head')!.add(hair)
      mantle.scale.set(0.856, 0.86, 0.96)
      mantle.position.y = 0.061
      hair.scale.set(0.97, 1, 1.04)
      hero.root.scale.set(0.91, 1.025, 0.97)
      hair.traverse((o) => {
        if (o instanceof T.Mesh) o.material.roughness = 0.73
      })
      // Loadout groups `Weapon<i>` (actors.ts): attachGear mounts a forged weapon inside the one of its school. The stand-ins below show
      // when the model is not loaded or no weapon is worn (gear() in actors.ts, minus the sovereign's relief).
      const wood = new T.MeshStandardMaterial({ color: 0x864429, roughness: 0.78 }),
        metal = new T.MeshStandardMaterial({ color: 0xffda85, metalness: 0.45, roughness: 0.36 }),
        own: THREE.Mesh[] = []
      const stick = (g: THREE.Group, m: THREE.Material, z: number, r: number, len: number) => {
        const o = new T.Mesh(new T.CylinderGeometry(r * 0.8, r, len, 8), m)
        o.position.set(0.026, -0.26, z)
        o.rotation.x = Math.PI / 2
        own.push(o)
        g.add(o)
        return o
      }
      const loadout = Array.from({ length: 7 }, (_, i) => {
        const g = new T.Group()
        g.name = 'Weapon' + i
        if (i === 1 || i === 3) {
          const o = a.craft.getObjectByName(i === 1 ? 'CarvedClub' : 'IslandBow')!.clone()
          if (i === 1) o.position.y = 0.172
          else o.rotation.x = -0.19
          g.add(o)
        } else if (i === 0) stick(g, wood, 0.05, 0.026, 1.84)
        else {
          const n = i === 4 ? 0.25 : i === 6 ? 0.69 : i === 2 ? 1.62 : 1.09
          stick(g, wood, 0, 0.023, n)
          stick(g, metal, -n / 2, 0.05, 0.23).scale.x = 0.51
        }
        hero.figure.getObjectByName(i === 3 ? 'HandL' : 'HandR')!.add(g)
        return g
      })
      const back = new T.Object3D() // the sheath of a bow's off-hand (actors.ts)
      back.name = 'Back'
      back.position.set(0.02, 0.12, 0.29)
      back.rotation.set(-1.25, 0.35, 0)
      hero.figure.getObjectByName('Torso')!.add(back)
      wear.current = (e, w) => {
        loadout.forEach((g, i) => (g.visible = i === w))
        gv.attachGear(hero, e, w)
      }
      wear.current(latest.current.equipped, latest.current.weapon)

      // Frame the whole body with headroom; the distance also fits the width of a narrow container.
      const fit = () => {
        const w = Math.max(1, container.clientWidth),
          h = Math.max(1, container.clientHeight),
          th = Math.tan((camera.fov / 2) * (Math.PI / 180))
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        camera.position.set(0, 1.15, -Math.max(1.04 / th, 0.7 / (th * camera.aspect)))
        camera.lookAt(0, 0.9, 0)
      }
      const ro = new ResizeObserver(fit)
      ro.observe(container)
      fit()

      // Drag to turn (pointer events cover touch), double-click to face front again.
      let yaw = 0,
        target: number | undefined,
        dragging = false,
        px = 0,
        visible = true,
        shown = false,
        last = 0,
        clock = 0,
        raf = 0
      const abort = new AbortController(),
        sig = { signal: abort.signal }
      canvas.addEventListener(
        'pointerdown',
        (e) => {
          canvas.setPointerCapture(e.pointerId)
          dragging = true
          target = undefined
          px = e.clientX
        },
        sig,
      )
      canvas.addEventListener(
        'pointermove',
        (e) => {
          if (!dragging) return
          yaw += (e.clientX - px) * 0.012
          px = e.clientX
        },
        sig,
      )
      canvas.addEventListener('pointerup', () => (dragging = false), sig)
      canvas.addEventListener('lostpointercapture', () => (dragging = false), sig)
      canvas.addEventListener('dblclick', () => (target = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2), sig)
      const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
      io.observe(container)

      // At most 30 frames a second, none while the tab is hidden or the doll is off screen (the browser also pauses rAF in a hidden tab).
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop)
        if (document.hidden || !visible || now - last < 33) return
        const dt = Math.min(0.08, (now - last) / 1000 || 0.033)
        last = now
        clock += dt
        if (target !== undefined && !dragging) {
          yaw += (target - yaw) * Math.min(1, dt * 9)
          if (Math.abs(target - yaw) < 0.002) {
            yaw = target
            target = undefined
          }
        }
        hero.root.rotation.y = yaw
        hero.pose(dt, clock, 0, 0)
        renderer.render(scene, camera)
        if (!shown) {
          shown = true
          setReady(true)
        }
      }
      raf = requestAnimationFrame(loop)

      cleanup = () => {
        cancelAnimationFrame(raf)
        ro.disconnect()
        io.disconnect()
        abort.abort()
        wear.current = undefined
        gv.detachGear(hero) // our own procedural pieces; the forged clones share the gear cache
        scene.remove(hero.root)
        // Shared with the game and not ours: the rig geometry, the mantle and hair clones' materials, the forged and procedural caches.
        for (const c of hero.root.children) {
          if (c === hero.figure) {
            c.traverse((o) => {
              if (o instanceof T.SkinnedMesh) {
                o.skeleton.dispose()
                ;(o.material as THREE.Material).dispose() // the actor's own clone of the people material
              }
            })
          } else if (c instanceof T.Mesh) {
            c.geometry.dispose() // the contact shadow plane
            ;(c.material as THREE.Material).dispose()
          }
        }
        for (const o of own) o.geometry.dispose()
        wood.dispose()
        metal.dispose()
        blob.dispose()
        for (const o of [stage, stageRim]) o.geometry.dispose()
        stageMat.dispose()
        rimMat.dispose()
        scene.environment?.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
        canvas.remove()
      }
    }

    init(el).catch(() => {
      cleanup?.() // no WebGL or a failed load: the placeholder silhouette stays, quietly
      cleanup = undefined
    })
    return () => {
      alive = false
      cleanup?.()
    }
  }, [])

  return (
    <div className={`av-doll${className ? ' ' + className : ''}`} data-slots={Object.keys(equipped).length} data-weapon={weapon}>
      <div ref={host} className="av-doll-host" />
      {!ready && (
        <svg className="av-doll-ghost" viewBox="0 0 60 100" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
          <g fill="currentColor">
            <circle cx="30" cy="11" r="7.5" />
            <path d="M18 24 Q30 20 42 24 L45 52 L38 52 L37 94 L31 94 L30 62 L29 62 L28 94 L22 94 L21 52 L15 52 Z" />
            <ellipse cx="30" cy="97" rx="22" ry="2.4" opacity="0.6" />
          </g>
        </svg>
      )}
    </div>
  )
}
