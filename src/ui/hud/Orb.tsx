// A liquid resource globe in the carved ring: life on the left, spirit on the right
import { useEffect, useRef } from 'react'
import { uiZoom } from '@/game/governor'

const TONE = {
  life: { deep: '#3a0306', mid: '#85090c', top: '#ee4630', glow: '255,92,52' },
  spirit: { deep: '#032539', mid: '#075a78', top: '#2fd0d4', glow: '96,228,235' },
}
const S = 200 // drawing units; the canvas has more pixels on a dense or zoomed screen
type G = CanvasRenderingContext2D

function surface(g: G, level: number, t: number, amp: number, phase: number) {
  const top = S * (1 - level)
  g.beginPath()
  g.moveTo(0, S)
  for (let x = 0; x <= S; x += 5)
    g.lineTo(x, top + Math.sin(x * 0.045 + t * 1.9 + phase) * amp + Math.sin(x * 0.094 - t * 2.7 + phase) * amp * 0.55)
  g.lineTo(S, S)
  g.closePath()
}

function paint(g: G, kind: keyof typeof TONE, level: number, ghost: number, t: number) {
  const c = TONE[kind], glow = (a: number) => `rgba(${c.glow},${a})`
  const amp = level > 0.02 && level < 0.98 ? 4 : 0.6
  g.clearRect(0, 0, S, S)
  g.save()
  g.beginPath()
  g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2)
  g.clip()
  // the empty glass keeps a breath of its colour, so a drained orb never reads as a hole
  const dry = g.createRadialGradient(S / 2, S * 0.62, 4, S / 2, S / 2, S / 2)
  dry.addColorStop(0, c.deep)
  dry.addColorStop(1, '#0a0807')
  g.fillStyle = dry
  g.fillRect(0, 0, S, S)
  // what was just lost drains after the liquid has fallen
  if (ghost > level + 0.005) {
    surface(g, ghost, t, amp * 0.7, 1.3)
    g.fillStyle = kind === 'life' ? 'rgba(255,205,150,.5)' : 'rgba(205,245,255,.42)'
    g.fill()
  }
  surface(g, level, t * 0.8, amp * 1.3, 2.4)
  g.fillStyle = c.mid + 'b0'
  g.fill()
  surface(g, level, t, amp, 0)
  const body = g.createLinearGradient(0, S * (1 - level), 0, S)
  body.addColorStop(0, c.top)
  body.addColorStop(0.3, c.mid)
  body.addColorStop(1, c.deep)
  g.fillStyle = body
  g.fill()
  g.save()
  g.clip()
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 4; i++) {
    const x = S * (0.5 + 0.34 * Math.sin(t * (0.31 + i * 0.13) + i * 2.1)),
      y = S * (0.64 + 0.28 * Math.cos(t * (0.23 + i * 0.09) + i * 1.3)),
      r = g.createRadialGradient(x, y, 2, x, y, 44 + i * 9)
    r.addColorStop(0, glow(0.24))
    r.addColorStop(1, glow(0))
    g.fillStyle = r
    g.fillRect(0, 0, S, S)
  }
  g.fillStyle = glow(0.6)
  for (let i = 0; i < 12; i++) {
    const rise = (i * 37.7 + t * (9 + (i % 5) * 6)) % (S * level + 1)
    g.beginPath()
    g.arc(((i * 67.3) % (S - 30)) + 15 + Math.sin(t * 2 + i) * 3, S - rise, 1 + (i % 3) * 0.6, 0, Math.PI * 2)
    g.fill()
  }
  g.restore()
  if (level > 0.01 && level < 0.995) {
    surface(g, level, t, amp, 0)
    g.strokeStyle = glow(0.9)
    g.lineWidth = 2
    g.stroke()
  }
  // glass: dark rim, a broad highlight and a sharp one
  const shade = g.createRadialGradient(S / 2, S / 2, S * 0.29, S / 2, S / 2, S / 2)
  shade.addColorStop(0, 'rgba(0,0,0,0)')
  shade.addColorStop(1, 'rgba(0,0,0,.76)')
  g.fillStyle = shade
  g.fillRect(0, 0, S, S)
  for (const [x, y, rx, ry, a] of [[0.36, 0.25, 0.21, 0.12, 0.11], [0.31, 0.22, 0.05, 0.028, 0.42]]) {
    g.fillStyle = `rgba(255,255,255,${a})`
    g.beginPath()
    g.ellipse(S * x, S * y, S * rx, S * ry, -0.6, 0, Math.PI * 2)
    g.fill()
  }
  g.restore()
}

export function Orb({ kind, name, value, max, still }: { kind: keyof typeof TONE; name: string; value: number; max: number; still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    level = useRef(0),
    share = Math.max(0, Math.min(1, value / Math.max(1, max)))
  useEffect(() => {
    level.current = share
  }, [share])
  useEffect(() => {
    const g = canvas.current?.getContext('2d')
    if (!g) return
    // as many pixels as the orb covers on screen; setting the size also clears, so it comes before the first paint
    const k = Math.min(2, Math.max(1, devicePixelRatio * uiZoom(innerWidth, innerHeight)))
    g.canvas.width = g.canvas.height = S * k
    g.setTransform(k, 0, 0, k, 0, 0)
    const calm = still || matchMedia('(prefers-reduced-motion: reduce)').matches
    let shown = level.current, ghost = shown, last = 0, raf = 0
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (now - last < 32) return
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      shown += (level.current - shown) * (calm ? 1 : Math.min(1, dt * 9))
      ghost = calm || ghost < shown ? shown : ghost + (shown - ghost) * Math.min(1, dt * 1.6)
      paint(g, kind, shown, ghost, calm ? 0 : now / 1000)
    }
    paint(g, kind, shown, ghost, 0)
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [kind, still])
  const text = `${name} ${Math.round(value)} / ${Math.round(max)}`
  return (
    <div
      className={`orb orb-${kind}` + (kind === 'life' && share < 0.25 ? ' low' : '')}
      role="meter"
      tabIndex={0}
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      title={text}
    >
      <canvas ref={canvas} width={S} height={S} />
      <b aria-hidden>
        {Math.ceil(value)}
        <small>{Math.round(max)}</small>
      </b>
    </div>
  )
}
