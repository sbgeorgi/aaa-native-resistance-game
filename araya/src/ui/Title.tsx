import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowDown, ArrowUp, CornerDownLeft, Maximize, Minimize, Volume2, VolumeX } from 'lucide-react'
import { rng, TAU } from '../game/geography'
import { sound } from '../game/sound'
import { Glyph, Logo } from './Emblems'

export type Choice = { label: string; run: () => void }

function Embers() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current!,
      ctx = c.getContext('2d')!
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const rand = rng(723)
    const flecks = Array.from({ length: 86 }, () => ({
      x: rand(),
      y: rand(),
      v: 0.014 + rand() * 0.038,
      range: 0.01 + rand() * 0.1,
      size: 0.4 + rand() ** 3 * 1.48,
      alpha: 0.22 + rand() * 0.73,
      phase: TAU * rand(),
    }))
    let frame = 0,
      last = 0
    const paint = (now: number) => {
      frame = requestAnimationFrame(paint)
      if (now - last < 32) return
      last = now
      const w = c.clientWidth,
        h = c.clientHeight,
        t = now * 0.001
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      ctx.clearRect(0, 0, w, h)
      if (w / h > 1.35 && w / h < 2.04) {
        ctx.shadowBlur = 5
        ctx.shadowColor = '#ffdc83'
        ctx.fillStyle = '#fff9bc'
        for (let i = 0; i < 64; i++) {
          const m = flecks[i],
            s = Math.sin(t * 2.71 + m.phase * 6)
          const center = w >= 2 * h ? 0.529 : 0.55
          const x = w * (center + (0.05 + 0.015 * m.x) * (m.x - 0.48))
          ctx.globalAlpha = Math.max(0, s) ** 6 * m.alpha * 0.62
          ctx.fillRect(x, h * (0.485 + 0.278 * m.y) + s, 2 + 6 * m.size, 0.66 + m.range * 7)
        }
      }
      for (const m of flecks) {
        const y = (m.y + 20 - ((t * m.v) % 1)) % 1
        const x = m.x + m.range * Math.sin(t * 0.21 + m.phase) + (1 - y) * 0.132
        const px = x * w,
          py = y * h
        ctx.globalAlpha =
          m.alpha *
          (0.63 + 0.36 * Math.sin(m.phase + t * 1.57)) *
          Math.min(1, y * 1.22) *
          (x > 0.36 && x < 0.7 ? 0.37 : 1)
        ctx.beginPath()
        ctx.ellipse(px, py, m.size * 0.71, m.size * 1.57, 0.64 + m.range * Math.sin(t), 0, TAU)
        ctx.shadowColor = '#ff6208'
        ctx.shadowBlur = m.size * 4
        ctx.fillStyle = m.size < 1 ? '#ffe4a1' : '#ffac46'
        ctx.fill()
      }
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas aria-hidden="true" ref={canvas} className="embers" />
}

export function Backdrop() {
  const picture = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const x = 1 - (e.clientX / window.innerWidth) * 2,
        y = 1 - (e.clientY / window.innerHeight) * 2
      if (picture.current) picture.current.style.transform = `translate3d(${x * 6.6}px,${y * 4.8}px,0)`
    }
    document.addEventListener('pointermove', move)
    return () => document.removeEventListener('pointermove', move)
  }, [])
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="picture" ref={picture}>
        <div className="picture-art">
          <svg className="distant-flock" viewBox="0 0 200 80" fill="currentColor">
            {[
              [17, 49, 1.29],
              [53, 33, 0.811],
              [92, 23, 1.02],
              [111, 37, 0.69],
              [144, 53, 0.79],
            ].map(([x, y, s], i) => (
              <g key={i} transform={`translate(${x},${y}) scale(${s}) rotate(${i % 2 ? 12 : -8})`}>
                <path
                  style={{ animationDelay: `-${i * 0.51}s` }}
                  d="M-9 -2Q-4 -3 0 0Q3 -4 9 -2Q4 -2 0 2Q-4 -2 -9 -2Z"
                />
              </g>
            ))}
          </svg>
        </div>
      </div>
      <div className="shade" />
      <Embers />
    </div>
  )
}

export function MenuList({ choices, compact = false }: { choices: Choice[]; compact?: boolean }) {
  const [index, setIndex] = useState(0)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  function choose(i: number) {
    if (i === index) return
    setIndex(i)
    sound.play('move')
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const step = ['ArrowDown', 's', 'S'].includes(e.key)
        ? 1
        : ['ArrowUp', 'w', 'W'].includes(e.key)
          ? -1
          : 0
      if (step) {
        e.preventDefault()
        sound.start()
        const j = (index + step + choices.length) % choices.length
        choose(j)
        buttons.current[j]?.focus({ preventScroll: true })
      } else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        if (
          document.activeElement instanceof HTMLButtonElement &&
          !buttons.current.includes(document.activeElement)
        )
          return
        e.preventDefault()
        buttons.current[index]?.click()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <nav aria-label="Game menu" className={`menu-list${compact ? ' compact' : ''}`}>
      {choices.map(({ label, run }, i) => (
        <button
          key={label}
          ref={(el) => {
            buttons.current[i] = el
          }}
          className={`choice ${i === index ? 'chosen' : ''}`}
          type="button"
          onFocus={() => choose(i)}
          onPointerMove={() => choose(i)}
          onClick={() => {
            sound.start()
            sound.play('choose')
            run()
          }}
        >
          {i === index && (
            <motion.span
              className="swash"
              aria-hidden="true"
              initial={{ opacity: 0.62, scaleX: 0.84 }}
              animate={{ opacity: 1, scaleX: 1 }}
              transition={{ duration: 0.2 }}
            />
          )}
          <span className="pointer-mark">
            <Glyph />
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function Hints({ children }: { children?: ReactNode }) {
  return (
    <div className="key-guide flex items-center" aria-hidden="true">
      {children ?? (
        <>
          <span>
            <kbd>
              <ArrowUp />
            </kbd>
            <kbd>
              <ArrowDown />
            </kbd>
            Navigate
          </span>
          <span>
            <kbd>
              <CornerDownLeft />
            </kbd>
            Select
          </span>
        </>
      )}
    </div>
  )
}

type DisplayProps = { audible: boolean; mute: () => void; big: boolean; fullscreen: () => void }
export function Display({ audible, mute, big, fullscreen }: DisplayProps) {
  return (
    <div className="display flex items-center">
      <button
        title={audible ? 'Mute sound' : 'Enable sound'}
        aria-label={audible ? 'Mute sound' : 'Enable sound'}
        aria-pressed={audible}
        onClick={mute}
      >
        {audible ? <Volume2 /> : <VolumeX />}
      </button>
      <b />
      <button
        title={big ? 'Exit fullscreen' : 'Fullscreen'}
        aria-label={big ? 'Exit fullscreen' : 'Fullscreen'}
        onClick={fullscreen}
      >
        {big ? <Minimize /> : <Maximize />}
      </button>
    </div>
  )
}

export function Title({ choices, ...display }: { choices: Choice[] } & DisplayProps) {
  return (
    <motion.section
      className="title-view"
      aria-label="Title menu"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.42 }}
    >
      <div className={`title-content${choices.length > 4 ? ' continued' : ''}`}>
        <motion.div
          initial={{ opacity: 0.42, y: 9 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, ease: 'easeOut' }}
        >
          <Logo />
        </motion.div>
        <motion.div
          className="title-choices"
          initial={{ opacity: 0.4, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.56, ease: 'easeOut' }}
        >
          <MenuList choices={choices} compact={choices.length > 4} />
        </motion.div>
      </div>
      <footer className="main-footer flex items-center justify-between">
        <Hints />
        <Display {...display} />
      </footer>
    </motion.section>
  )
}
