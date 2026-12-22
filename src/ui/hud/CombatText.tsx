'use client'
import { useEffect, useRef } from 'react'
import type { Engine } from '@/game/engine'
import type { Float } from '@/game/combat'
import { itemName, RARITIES_ORDER, rarityLabel } from '@/game/items'
import { dist } from '@/game/world'

// Floating combat numbers and the name plates over loot. Both move every frame, so they are pooled DOM nodes written straight from one
// requestAnimationFrame loop: no React state. All motion is timed by sim.time, so a pause or a stepped frame holds them still.
const LIFE_S = 1.15, NUMBERS = 28, PLATE_RANGE = 34
// A bigger pile would wall off the view: the best and nearest are named, the rest show by their light
const PLATES = 10, PLATES_NARROW = 5
// By RARITIES_ORDER, so rarity never reads by colour alone
const MARK = ['\u00b7', '\u25c6', '\u25c6\u25c6', '\u2605', '\u2605\u2605', '\u2756', '\u2726']

export const floatText = (f: Pick<Float, 'kind' | 'n' | 'word'>) => {
  const n = f.n >= 10000 ? `${(f.n / 1000).toFixed(1)}k` : f.n >= 0.5 ? String(Math.max(1, Math.round(f.n))) : ''
  if (f.word) return n ? `${f.word} ${n}` : f.word
  return f.kind === 'heal' ? `+${n}` : f.kind === 'hurt' ? `\u2212${n}` : f.kind === 'crit' ? `${n}!` : n
}

export function CombatText({ engine }: { engine: Engine }) {
  const root = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const live = useRef(engine)
  useEffect(() => {
    live.current = engine
  })
  useEffect(() => {
    const layer = root.current!, sky = top.current!, doc = layer.ownerDocument
    const still = doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)')
    const plates = Array.from({ length: PLATES }, () => {
      const el = doc.createElement('button'), chip = doc.createElement('span')
      el.type = 'button'
      el.className = 'ct-plate'
      el.tabIndex = -1 // walking over picks up too: the plates stay out of the tab order and never take the keyboard from the game
      el.hidden = true
      el.append(chip)
      el.addEventListener('contextmenu', (e) => e.preventDefault())
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        if (e.button !== 2) return
        // a plate over the fight must not swallow the guard
        const { input } = live.current.sim
        input.down('guard')
        doc.addEventListener('pointerup', () => input.up('guard'), { once: true })
      })
      el.addEventListener('click', () => void live.current.sim.takeLoot(el.dataset.uid!))
      layer.append(el)
      return { el, chip, uid: '', w: 0, h: 0 }
    })
    const numbers = Array.from({ length: NUMBERS }, () => {
      const el = doc.createElement('b')
      el.className = 'ct-num'
      el.hidden = true
      sky.append(el)
      return { el, text: '', kind: '', half: 0 }
    })
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const e = live.current, s = e.sim
      if (!s) return
      const W = layer.clientWidth, H = layer.clientHeight, calm = !s.j.settings.motion || !!still?.matches

      let used = 0
      const placed: { x: number; y: number; w: number; h: number }[] = []
      const near = s.groundItems
        .filter((g) => dist(s.j, g) <= PLATE_RANGE && (s.wanted(g.item) || s.combat.vision > 0) && s.time - (g.born ?? 0) >= 0.5)
        .map((g) => ({ g, rank: RARITIES_ORDER.indexOf(g.item.rarity), d: dist(s.j, g) }))
        .sort((a, b) => b.rank - a.rank || a.d - b.d)
      const most = W < 600 || H < 500 ? PLATES_NARROW : PLATES
      for (const { g, rank, d } of near) {
        if (used >= most) break
        const q = e.project(g, Math.max(0, s.floor(g)) + 1.35)
        if (!q.visible) continue
        const p = plates[used]
        p.el.hidden = false
        if (p.uid !== g.item.uid) {
          p.uid = p.el.dataset.uid = g.item.uid
          p.el.dataset.rarity = g.item.rarity
          p.chip.textContent = `${MARK[rank]} ${itemName(g.item)}`
          p.el.setAttribute('aria-label', `Pick up ${itemName(g.item)}, ${rarityLabel(g.item)}`)
          p.w = 0
        }
        if (!p.w) {
          p.w = p.el.offsetWidth
          p.h = p.el.offsetHeight
        }
        const x = Math.max(4, Math.min(W - p.w - 4, q.x * W - p.w / 2))
        let y = q.y * H - p.h
        // a plate that would sit on a better one climbs above it
        for (let i = 0; i < 14; i++) {
          const hit = placed.find((o) => x < o.x + o.w && o.x < x + p.w && y < o.y + o.h && o.y < y + p.h)
          if (!hit) break
          y = hit.y - p.h - 2
        }
        if (y < 0) continue // no room left above the pile: the slot is hidden below
        used++
        placed.push({ x, y, w: p.w, h: p.h })
        p.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
        p.el.style.opacity = String(Math.max(0.4, Math.min(1, 1.25 - d / PLATE_RANGE)))
        p.el.style.zIndex = String(rank)
      }
      for (let i = used; i < PLATES; i++) plates[i].el.hidden = true

      const on = s.j.settings.numbers !== false
      const seen = new Set<number>()
      // ids in the queue run without gaps, so id modulo the pool gives every live number its own node
      for (const f of on ? s.combat.floats : []) {
        const age = s.time - f.t
        if (age < 0 || age >= LIFE_S) continue
        const q = e.project(f, f.y)
        if (!q.visible) continue
        const slot = f.id % NUMBERS, p = numbers[slot], text = floatText(f), k = age / LIFE_S
        seen.add(slot)
        p.el.hidden = false
        if (p.text !== text || p.kind !== f.kind) {
          p.el.textContent = p.text = text
          p.el.className = `ct-num ${(p.kind = f.kind)}`
          p.half = p.el.offsetWidth / 2 + 4
        }
        const big = f.kind === 'crit'
        // a short punch in, then it drifts up and lets go
        const scale = calm ? 1 : age < 0.14 ? 1 + (big ? 1.2 : 0.6) * (1 - age / 0.14) : 1 - k * 0.14
        const x = Math.max(p.half, Math.min(W - p.half, q.x * W + ((f.id % 5) - 2) * 30))
        const y = q.y * H - (f.id % 3) * 24 - (calm ? 0 : (1 - (1 - k) * (1 - k)) * 52)
        p.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-50%) scale(${scale.toFixed(3)})`
        p.el.style.opacity = String(k < 0.65 ? 1 : (1 - k) / 0.35)
      }
      for (let i = 0; i < NUMBERS; i++) if (!seen.has(i)) numbers[i].el.hidden = true
    }
    draw()
    return () => {
      cancelAnimationFrame(raf)
      layer.replaceChildren()
      sky.replaceChildren()
    }
  }, [])
  // plates lie under the foe name plates, numbers over them
  return (
    <>
      <div ref={root} className="ct-layer" />
      <div ref={top} className="ct-layer ct-top" />
    </>
  )
}
