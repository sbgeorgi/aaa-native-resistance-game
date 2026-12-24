import type { Combat } from '@/game/combat'
import type { CombatTell } from '@/game/combat-flow'
import { GLYPH } from '../ZoneStar'

// The words over a foe, one source for the campaign plates and the practice screen
export function tellText(t: CombatTell, c: Combat) {
  const now = t.kind === 'guard' && t.left <= c.parryWindow()
  const text = t.kind === 'dodge' ? (t.left < 0.35 || t.release ? 'Dodge' : 'Heavy')
    : t.kind === 'projectile' ? 'Shot' : t.kind === 'staggered' ? 'Staggered' : t.kind === 'exposed' ? 'Exposed'
      : `${now ? 'Parry' : 'Guard'} ${t.zone ? GLYPH[t.zone] : ''}`
  return { text, kind: now ? 'now' : t.kind }
}
