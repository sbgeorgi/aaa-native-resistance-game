import { useId, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Compass, Diamond, X } from 'lucide-react'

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
