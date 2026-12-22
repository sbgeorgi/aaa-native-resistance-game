import { useId, type ReactNode } from 'react'
import { ArrowUp, ChevronLeft, ChevronRight, Compass, Diamond, X } from 'lucide-react'
import { ARMORY_ORNAMENTS } from '@/ui/armory/art'

export function Sun({ className = '' }: { className?: string }) {
  const id = useId().replaceAll(':', '')
  return (
    <svg className={className} viewBox="-61 -61 122 122" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2=".26" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="#ffdf9b" />
          <stop offset=".51" stopColor="#eac175" />
          <stop offset="1" stopColor="#c08a41" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 45})`}>
            <path
              d={
                i % 2
                  ? 'M-5-33 -4-40 -1-43 0-51 2-42 5-39 5-33Z'
                  : 'M-6-33 -6-39 -3-39 -3-46 0-58 3-46 3-39 6-39 6-33Z'
              }
            />
            <path d="M8-32 8-38 12-40 11-44 15-41 15-36 12-31ZM16-29 18-35 23-33 20-27Z" />
            <path d="M-7-21 -3-24 2-23 7-21 7-24 0-27 -7-24Z" />
          </g>
        ))}
      </g>
      <g stroke="currentColor" color="#edc479" strokeLinecap="round">
        <circle r="30.15" strokeWidth="3" />
        <circle r="20.7" strokeWidth="1.2" />
        <path
          strokeWidth="4.8"
          d="M0-1c-1 4 4 6 6 1 2-7-6-11-12-7-10 6-3 20 6 20 14 0 21-16 12-26C1-25-19-15-18 1c.5 12 10 19 20 19"
        />
      </g>
    </svg>
  )
}
export function Rule({ reverse = false, className = '' }: { reverse?: boolean; className?: string }) {
  return (
    <svg
      className={className}
      preserveAspectRatio="none"
      width="118"
      height="12"
      viewBox="0 0 118 12"
      fill="currentColor"
      style={{ transform: reverse ? 'scaleX(-1)' : undefined }}
      aria-hidden="true"
    >
      <path
        d="M0 6 88 5.2 94 6 88 6.8ZM94 6l4-2.5L103 6l-5 2.5Zm10 0 6-5 6 5-6 5Zm3 0 3 2 3-2-3-2Z"
        fillRule="evenodd"
      />
    </svg>
  )
}
export function Divider() {
  return (
    <div className="divider">
      <Rule />
      <i />
      <Rule reverse />
    </div>
  )
}
export function CompassRose({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="-20 -20 40 40"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <circle r="13.4" />
      <circle r="11.3" strokeWidth=".65" />
      <g strokeLinejoin="round" strokeWidth=".8">
        {Array.from({ length: 8 }, (_, k) => (
          <g key={k} transform={`rotate(${45 * k})`}>
            <path d={k % 2 ? 'M0-13 2.2-3.5H-2.2Z' : 'M0-19 3.2-3H-3.2Z'} />
            <path d={k % 2 ? 'M0-13V-2L-2-3Z' : 'M0-19V-2L-3.2-3Z'} fill="currentColor" />
          </g>
        ))}
      </g>
      <circle r="2.4" fill="currentColor" />
    </svg>
  )
}
export function GoldDiamond({ size = 18 }: { size?: number }) {
  return (
    <span className="gold-diamond">
      <Diamond size={size} strokeWidth={1.25} />
      <i />
    </span>
  )
}
export function Key({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>
}
export function Close({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" aria-label={label} className="close circle" onClick={onClick}>
      <X size={20} />
    </button>
  )
}
export function Stepper({
  name,
  value,
  options,
  change,
}: {
  name: string
  value: string
  options: string[]
  change: (v: string) => void
}) {
  const move = (d: number) => change(options[(options.indexOf(value) + d + options.length) % options.length])
  return (
    <div className="stepper">
      <button onClick={() => move(-1)} aria-label={'Previous ' + name}>
        <ChevronLeft />
      </button>
      <span>{value}</span>
      <button onClick={() => move(1)} aria-label={'Next ' + name}>
        <ChevronRight />
      </button>
    </div>
  )
}
export function Heading({ tag, title, children }: { tag: string; title: string; children?: ReactNode }) {
  return (
    <header className="section-head">
      <div>
        <p className="eyebrow">
          <Compass size={14} />
          {tag}
        </p>
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  )
}

// ---- Mockup B "Navigator's Ledger" primitives (styles: src/ui/theme-b.css). Single-line spirals, 1.5 px strokes, abstract only. ----
const spiral = (cx: number, cy: number, r0: number, r1: number, turns: number, a0 = 0) => {
  const n = Math.round(turns * 24)
  let d = ''
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      a = a0 + t * turns * 2 * Math.PI,
      r = r0 + (r1 - r0) * t
    d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`
  }
  return d
}
const ticks = (cx: number, cy: number, r0: number, r1: number, n: number, a0 = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = a0 + (i * 2 * Math.PI) / n
    return `M${(cx + r0 * Math.cos(a)).toFixed(2)} ${(cy + r0 * Math.sin(a)).toFixed(2)}L${(cx + r1 * Math.cos(a)).toFixed(2)} ${(cy + r1 * Math.sin(a)).toFixed(2)}`
  }).join('')
// pillars (Tide Path) and ledger tabs; 24 x 24 box
export const GLYPHS = {
  wave: spiral(12, 9.5, 0.8, 6.2, 1.75) + 'M3 19.5q3-3 6 0t6 0t6 0',
  sun: spiral(12, 12, 0.8, 4.8, 1.5) + ticks(12, 12, 7.4, 10.2, 8),
  storm: spiral(8, 9, 0.6, 4.6, 1.5) + spiral(16, 15, 0.6, 4.6, 1.5, Math.PI),
  sea: spiral(12, 9, 0.8, 5.6, 1.6) + 'M4 18q8 4 16 0M7 21q5 2 10 0',
  offence: spiral(10, 10, 0.8, 6.2, 1.6) + 'M15.5 15.5 21 21',
  defence: spiral(12, 13.5, 0.8, 4.8, 1.5) + 'M4 11a8 8 0 0 1 16 0',
  resist: spiral(12, 12, 0.8, 4, 1.25) + 'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Z',
  utility: spiral(12, 12, 0.8, 4.4, 1.25) + ticks(12, 12, 7.6, 11, 4, -Math.PI / 2),
} as const
export type GlyphName = keyof typeof GLYPHS
export function SpiralGlyph({ name, className = '' }: { name: GlyphName; className?: string }) {
  return (
    <svg className={'b-glyph ' + className} viewBox="0 0 24 24" aria-hidden="true">
      <path d={GLYPHS[name]} />
    </svg>
  )
}
/** Compass-tick rule under a header (gold = chrome gold, never brighter). */
export function TickRule({ gold = false, className = '' }: { gold?: boolean; className?: string }) {
  return <i className={'b-rule' + (gold ? ' gold' : '') + (className ? ' ' + className : '')} aria-hidden="true" />
}
/** The one filled ornament: sun crest, title and Tide Path header only. */
export function Crest({ className = '' }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a 2 KB static svg
  return <img className={'b-crest ' + className} src={ARMORY_ORNAMENTS.sunCrest} alt="" aria-hidden="true" width={80} height={80} />
}
/** Small vector wordmark (Cinzel 600 via --b-display), top-left of the title. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <svg className={'b-wordmark ' + className} viewBox="0 0 280 59" role="img" aria-label="Tideborn: Sovereign Isles" fill="currentColor">
      <text x="1" y="34" fontFamily="var(--b-display, Cinzel, serif)" fontWeight="600" fontSize="36" textLength="277" lengthAdjust="spacing">
        TIDEBORN
      </text>
      <path d="M2 43.5H278" stroke="currentColor" strokeWidth="1" fill="none" opacity=".5" />
      <text x="2" y="57" fontFamily="var(--b-sans, Manrope, sans-serif)" fontWeight="700" fontSize="11" textLength="276" lengthAdjust="spacing" opacity=".9">
        SOVEREIGN ISLES
      </text>
    </svg>
  )
}
/** Labelled delta ("+12 Armor"). The arrow marks only a better value; a worse one is red, a tie is grey. */
export function DeltaPill({ delta, label = '', decimals = 0 }: { delta: number; label?: string; decimals?: number }) {
  const v = Number(delta.toFixed(decimals)),
    dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat'
  return (
    <span className="b-delta" data-dir={dir}>
      {dir === 'up' && <ArrowUp aria-hidden="true" />}
      {(v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toLocaleString('en-US')}
      {label && ' ' + label}
    </span>
  )
}
