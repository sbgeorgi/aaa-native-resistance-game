import type { CSSProperties } from 'react'
import { weapons } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID,
  BASE_BY_ID,
  RARITY_COLORS,
  SET_BY_ID,
  UNIQUE_BY_ID,
  compareItemWithEquipped,
  type HookId,
  type ItemInstance,
  type JourneyLike,
  type Slot,
  type StatKey,
} from '@/game/items'

// Tooltip and comparison (layout ported from attempt B ui/armory/ItemTooltipCard.tsx, fields rewritten to ItemInstance; SPEC2 §9.1).

// Flat stats read as points; every other stat is a percent (SPEC2 §4).
const FLAT = new Set<StatKey>(['spirit', 'stamina', 'lifeOnHit'])
export const STAT_LABEL: Record<StatKey, string> = {
  dmgInc: 'damage',
  critChance: 'critical chance',
  critDamage: 'critical damage',
  attackSpeed: 'attack speed',
  parryWindow: 'parry window',
  riposteDmg: 'riposte damage',
  blockMit: 'block mitigation',
  dmgRed: 'damage reduction',
  lifeInc: 'maximum life',
  spirit: 'spirit',
  stamina: 'stamina',
  moveSpeed: 'move speed',
  staminaRegen: 'stamina regeneration',
  staminaCostRed: 'stamina cost reduction',
  spiritCostRed: 'spirit cost reduction',
  lifeOnHit: 'life on hit',
  lifeRegen: 'life regeneration',
  goldFind: 'gold found',
  magicFind: 'magic find',
  xpGain: 'experience gained',
  stormGain: 'storm gain',
}
// Hook effects as the hooks apply them (items/uniques.ts, SPEC2 §6.6 and lead H12/H15).
const HOOK_TEXT: Record<HookId, string> = {
  parry_window_plus: 'Widens the parry window.',
  riposte_x3: 'Ripostes strike for ×3.2 instead of ×2.1.',
  rear_bonus_1_5: 'Strikes from behind deal ×1.5.',
  sunburst_power_plus: 'Sunburst hits ×1.25 harder.',
  storm_double: 'Storm gain is doubled.',
  block_full: 'Blocks absorb far more of a blow.',
  slip_stamina: 'A slip restores 24 stamina instead of 14.',
  sail_speed_plus: 'Your vessel sails 15% faster.',
  xp_gold_split: 'Raises experience and guanín from every source.',
  shockwave_on_knock: 'Knockdowns release a solar shockwave.',
  kill_pulse: 'Each kill adds 1 storm.',
  life_on_kill: 'Each kill restores 4 life.',
  feint_refund_crit: 'A successful feint refunds stamina and makes the next strike critical.',
  tide_grapple_pulse: 'Grapple heals also pulse damage around you.',
}

const num = (v: number) => String(Math.round(v * 10) / 10)
const statLine = (stat: StatKey, value: number) =>
  `${value < 0 ? '−' : '+'}${num(Math.abs(value))}${FLAT.has(stat) ? '' : '%'} ${STAT_LABEL[stat]}`

export function itemName(it: ItemInstance) {
  const base = BASE_BY_ID[it.baseId]?.name ?? it.baseId
  if (it.uniqueId && UNIQUE_BY_ID[it.uniqueId]) return UNIQUE_BY_ID[it.uniqueId].name
  if (it.setId && SET_BY_ID[it.setId]) return `${SET_BY_ID[it.setId].name} ${base}`
  return base
}

const row: CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: '0.8em' }
const section: CSSProperties = { padding: '0.55em 0', borderTop: '1px solid var(--line)' }
const tag: CSSProperties = { color: 'var(--muted)', fontSize: '0.8em', whiteSpace: 'nowrap' }

export function ItemTooltipCard({
  item,
  j,
  equipped = false,
  slot,
}: {
  item: ItemInstance
  j: Pick<JourneyLike, 'equipped' | 'level'>
  equipped?: boolean
  slot?: Slot // the slot being compared against (ring2), default: the slot the item would take
}) {
  const base = BASE_BY_ID[item.baseId],
    c = RARITY_COLORS[item.rarity],
    unique = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined,
    set = item.setId ? SET_BY_ID[item.setId] : undefined,
    worn = set ? Object.values(j.equipped).filter((e) => e?.setId === set.id).length : 0,
    cmp = equipped ? null : compareItemWithEquipped(j, item, slot),
    imp = base?.implicit
  return (
    <div style={{ border: `1px solid ${c.border}`, background: 'rgba(8, 14, 13, 0.82)', fontSize: '0.92em' }}>
      <div style={{ padding: '0.6em 0.8em', background: `linear-gradient(180deg, ${c.bg}, transparent)` }}>
        <h3 style={{ color: c.hex, margin: 0, fontSize: '1.1em' }}>{itemName(item)}</h3>
        <div style={{ ...row, ...tag }}>
          <span>
            {c.label} {base?.name ?? item.baseId}
          </span>
          <span>
            iLvl {item.ilvl} ·{' '}
            <b style={{ color: base && j.level < base.reqLevel ? '#ff7a6b' : undefined }}>Req {base?.reqLevel ?? 1}</b>
          </span>
        </div>
      </div>
      <div style={{ padding: '0 0.8em 0.4em' }}>
        {imp && (
          <div style={{ ...section, ...row }}>
            <span>
              {imp.kind === 'weaponPower'
                ? `${weapons[imp.weaponIndex]?.power ?? 0} power · ${weapons[imp.weaponIndex]?.school ?? ''}`
                : statLine(imp.stat, imp.value)}
            </span>
            <span style={tag}>IMPLICIT</span>
          </div>
        )}
        {(unique?.mods.length || item.affixes.length > 0) && (
          <div style={section}>
            {unique?.mods.map((m) => (
              <div key={'u' + m.stat} style={{ ...row, color: c.hex }}>
                <span>{statLine(m.stat, m.value)}</span>
              </div>
            ))}
            {item.affixes.map((a, i) => {
              const f = AFFIX_FAMILY_BY_ID[a.family]
              return (
                <div key={i} style={row}>
                  <span>{f ? statLine(f.stat, a.value) : a.family}</span>
                  <span style={{ ...tag, color: a.tier >= 7 ? c.hex : tag.color }}>
                    {a.side === 'prefix' ? 'P' : 'S'}·T{a.tier}
                  </span>
                </div>
              )
            })}
          </div>
        )}
        {unique && <div style={{ ...section, color: c.hex }}>✦ {HOOK_TEXT[unique.hook]}</div>}
        {set && (
          <div style={section}>
            <div style={{ color: c.hex, fontWeight: 700 }}>
              {set.name} ({worn}/{set.allowedBases.length})
            </div>
            {(
              [
                [2, set.twoPiece],
                [3, set.threePiece],
              ] as const
            ).map(([n, mods]) => (
              <div key={n} style={{ color: worn >= n ? c.hex : 'var(--muted)' }}>
                ({n}) {mods.map((m) => statLine(m.stat, m.value)).join(' · ')}
              </div>
            ))}
          </div>
        )}
        {cmp && (
          <div style={{ ...section, display: 'flex', flexWrap: 'wrap', gap: '0.3em 0.9em' }}>
            <span style={{ ...tag, width: '100%' }}>If equipped</span>
            {cmp.length ? (
              cmp.map((d) => (
                <span key={d.stat} style={{ color: d.delta > 0 ? '#6fe39a' : '#ff7a6b' }}>
                  {statLine(d.stat, d.delta)}
                </span>
              ))
            ) : (
              <span style={{ color: 'var(--muted)' }}>No stat change</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
