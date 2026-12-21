import { useId } from 'react'

// Vector lockup for the title (Mockup A): sun crest, TIDEBORN in Cinzel, rule + subtitle. `textLength` pins the glyph run to the artboard, so a late or
// missing font changes the tracking, never the width: no clipped or solid-block wordmark. Display width = --a-t-mark * 6.67 (72 px type at 1920, 52 at 390).
// Gradient stops stay inside the chrome-gold cap (sand to #c2a263): bright golds belong to items.
export function Wordmark({ className = '' }: { className?: string }) {
  const g = useId().replaceAll(':', '')
  return (
    <svg
      className={'wordmark-svg' + (className ? ' ' + className : '')}
      viewBox="0 0 480 160"
      role="img"
      aria-label="Tideborn: Sovereign Isles"
    >
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0.12" y2="1">
          <stop offset="0" stopColor="#f3e8d0" />
          <stop offset="0.55" stopColor="#dcc796" />
          <stop offset="1" stopColor="#c2a263" />
        </linearGradient>
      </defs>
      <image href="/armory2/ornaments/sun-crest.svg" x="220" y="0" width="40" height="40" />
      <text
        x="12"
        y="112"
        fontSize="72"
        textLength="456"
        lengthAdjust="spacing"
        fill={`url(#${g})`}
        className="wm-name"
      >
        TIDEBORN
      </text>
      <g className="wm-rule" fill="none" stroke="#c2a263">
        <path d="M12 143H98M382 143H468" strokeWidth="1" />
        <path d="M104 143 110 139 116 143 110 147ZM364 143 370 139 376 143 370 147Z" fill="#c2a263" stroke="none" />
      </g>
      <text x="240" y="149" fontSize="18" textLength="226" lengthAdjust="spacing" textAnchor="middle" className="wm-sub">
        SOVEREIGN ISLES
      </text>
    </svg>
  )
}
