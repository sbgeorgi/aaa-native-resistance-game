import type { CSSProperties } from 'react';
import { Sun, Waves, Wind, Zap } from 'lucide-react';
import { items, kinds, type Item } from '@/game/tales';

export function Crest({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="-76 -73 152 142" className={className} aria-hidden="true" fill="currentColor">
      <g>
        {Array.from({ length: 24 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 15})`}>
            {i % 3 === 0 ? (
              <path fillRule="evenodd" d="M0-71 6-49 0-43-6-49ZM0-61 2-50 0-48-2-50Z" />
            ) : (
              <path d="m0-56 3 9-3 3-3-3Z" />
            )}
          </g>
        ))}
      </g>
      <circle r="41" stroke="currentColor" fill="none" strokeWidth="2.4" />
      <circle r="36" stroke="currentColor" fill="none" strokeWidth="2" strokeDasharray="2 3.66" />
      <path d="M-32 6C-38-16-19-33 1-33c16 0 31 12 32 32-5-12-12-17-19-17C0-18-3 0-15 4Q-22 8-32 6M-31 11Q-15 17-4 4C4-5 8-15 17-12c15 4 12 24 1 26C7 17 3 6 10 2c4-2 8 1 5 5 7-1 3-10-3-8C1 3 3 18 16 19c6 0 11-2 15-8C22 36-9 23-13 23Q-25 23-31 11M-14 27q14 3 25 2-13 7-25-2" />
    </svg>
  );
}
export function Divider({ star = false }: { star?: boolean }) {
  return (
    <span className="divider" aria-hidden="true">
      <i />
      {star ? <Crest /> : <b />}
      <i />
    </span>
  );
}
export function Wordmark() {
  return (
    <div className="wordmark">
      <div className="seal">
        <Crest />
      </div>
      <h1>
        <span className="visually-hidden">Araya</span>
        <span className="letters" aria-hidden="true" />
      </h1>
      <div className="subtitle">
        <i />
        Isles of Resistance
        <i />
      </div>
    </div>
  );
}
export function SpiritIcon({ n, size = 24 }: { n: number; size?: number }) {
  const Icon = [Waves, Sun, Zap][n] || Wind;
  return <Icon size={size} strokeWidth={1.6} />;
}
export function ItemIcon({ item, size = 38, style }: { item: Item; size?: number; style?: CSSProperties }) {
  const n = kinds.indexOf(item);
  return (
    <i
      className="item-art"
      role="img"
      aria-label={items[item].name}
      style={
        {
          '--size': size + 'px',
          backgroundPosition: `${(n % 3) * 50}% ${Math.floor(n / 3) * 50}%`,
          ...style,
        } as CSSProperties
      }
    />
  );
}
export function Marker({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 36 44" width="26" height="32" fill="none" aria-hidden="true">
      <path
        d="M18 3 33 21 18 40 3 21Z"
        stroke="currentColor"
        strokeWidth="2.25"
        fill="#221a0b"
        fillOpacity=".61"
      />
      <path d="M18 9 27 21 18 33 9 21Z" fill="currentColor" />
      <path d="m18 17 4 5h-8Z" fill="#613910" />
    </svg>
  );
}
