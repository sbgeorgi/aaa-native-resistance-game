import type { CSSProperties } from 'react'

export function Sun({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="-64 -64 128 128" className={className} aria-hidden="true" fill="currentColor">
      {Array.from({ length: 12 }, (_, i) => (
        <g key={i} transform={`rotate(${i * 30})`}>
          {i % 3 === 0 ? (
            <>
              <path d="M-9-39v-5h4l5-18 5 18h4v5l-9 3z" fillRule="evenodd" />
              <path d="M-3-44l3-9 3 9-3 3z" fill="#322615" />
            </>
          ) : (
            <path d="M-7-39L0-53l7 14-7 3zm4-2h6l-3-6z" fillRule="evenodd" />
          )}
          <path d="M9-38l3-7v8z" />
        </g>
      ))}
      <g stroke="currentColor" fill="none">
        <circle r="33" strokeWidth="2.4" />
        <circle r="24.6" strokeWidth="2.7" />
        <circle r="28.8" strokeWidth="3.35" strokeDasharray="3.6 2.05" />
        <path
          d="M-1 1c-3.7-6.4 7-8 7-.5C6 13-12 11-12-1.5c0-16.7 31-17.3 29 3.9C15.2 22-13 27-20 6"
          strokeWidth="4.9"
        />
      </g>
      <path d="M-21 1c.3-16 12-23 23-22-14.8 5.2-17 8-20 22z" />
    </svg>
  )
}

export function Frieze() {
  return (
    <svg viewBox="0 0 254 28" width="254" fill="currentColor" aria-hidden="true">
      <path d="M0 14L158 12.7v2.6zM208 13h46v2h-46zM151 14l8-4 8 4-8 4z" />
      <path d="M167 14h9l7-7 7 7-7 7-4-4h-7zm19-8 5-5 13 13-13 13-5-5 8-8zm13-1 10 9-10 9h6l9-9-9-9z" />
      <path d="M143 12h-28l-7 2 7 2h28l5-2zm103 2 7-3v6z" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <header className="wordmark">
      <div className="emblem" aria-hidden="true">
        <Frieze />
        <Sun className="seal" />
        <Frieze />
      </div>
      <h1 aria-label="Tideborn">
        <span>T</span>idebor<span>n</span>
      </h1>
      <div className="game-subtitle">
        <i />
        Isles of Resistance
        <i />
      </div>
    </header>
  )
}

export function Rose({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="-19 -19 38 38"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth="1.65"
      aria-hidden="true"
    >
      <circle r="11.8" />
      {[0, 90, 180, 270].map((n) => (
        <g key={n} transform={`rotate(${n})`}>
          <path d="M-4-4L0-18 4-4" />
          <path d="M0-18V0L-4-4Z" fill="currentColor" stroke="none" />
          <path d="M4-4L10-10Z" />
        </g>
      ))}
      <circle r="2" />
    </svg>
  )
}

// Small foreground motes follow the breeze without moving the menu hit targets.
export function Motes() {
  return (
    <div className="motes" aria-hidden="true">
      {Array.from({ length: 39 }, (_, i) => (
        <i
          key={i}
          style={
            {
              left: `${(i * 31.13) % 98}%`,
              bottom: `${((i * 13.782) % 66) - 10}%`,
              '--flight': `${11 + (i % 9)}s`,
              '--start': `${-i * 3.41}s`,
              '--dot': `${1 + (i % 3) * 0.7}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}
