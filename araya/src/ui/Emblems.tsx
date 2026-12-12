import type { CSSProperties } from 'react'

export function Sun({ rays = 16, className = '' }: { rays?: number; className?: string }) {
  return (
    <svg className={className} aria-hidden="true" viewBox="-48 -48 96 96" fill="currentColor">
      {Array.from({ length: rays }, (_, i) => (
        <g key={i} transform={`rotate(${(i * 360) / rays})`}>
          <path d={i % 2 ? 'M-2.7 -28L0 -38L2.7 -28Z' : 'M-3.7 -28L-3.3 -34L0 -44L3.3 -34L3.7 -28L0 -31Z'} />
          <path d="M0 -18.6L-1.5 -21L0 -23.9L1.5 -21Z" />
        </g>
      ))}
      <g fill="none" stroke="currentColor">
        <circle r="26.2" strokeWidth="2.1" />
        <circle r="16.6" strokeWidth="2.2" />
        <path
          d="M.7 -12.8C-8.6 -12.8 -14 -6 -12 2S-1 14 6 10.6S16 -2.5 8.6 -7.6S-7.6 -8.6 -7.4 .7S4.9 8.3 5 1.2S-1.8 -3 -1 -.45"
          strokeWidth="3.5"
          strokeLinecap="square"
        />
      </g>
    </svg>
  )
}

export function Glyph({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 40 40" fill="none" stroke="currentColor">
      <path
        d="M20 2L23 8L20 11L17 8ZM20 38L17 32L20 29L23 32ZM2 20L8 17L11 20L8 23ZM38 20L32 23L29 20L32 17Z"
        fill="currentColor"
        stroke="none"
      />
      <path strokeWidth="1.8" d="M20 5L35 20L20 35L5 20Z" />
      <path d="M20 11L29 20L20 29L11 20Z" strokeWidth="1.5" />
      <path d="M20 15L24 20L20 25L16 20Z" fill="currentColor" />
    </svg>
  )
}

export function Filigree({ flip = false, style }: { flip?: boolean; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 119 18"
      aria-hidden="true"
      fill="currentColor"
      className={flip ? 'filigree mirror' : 'filigree'}
      style={style}
    >
      <path d="M0 9L64 8L70 9L64 10ZM103 9L119 7V11ZM65 9L71 6L76 9L71 12ZM82 9L87 6L92 9L87 12Z" />
      <path
        d="M77 9L87 2L97 9L87 16ZM90 2L100 9L90 16M96 2L106 9L96 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.15"
      />
    </svg>
  )
}

export function Logo() {
  return (
    <h1 className="brand" aria-label="Araya: Tides of Resistance">
      <span className="crest">
        <Filigree />
        <Sun />
        <Filigree flip />
      </span>
      <span className="wordmark">Araya</span>
      <span className="subline">
        <i />
        Tides of Resistance
        <i />
      </span>
    </h1>
  )
}
