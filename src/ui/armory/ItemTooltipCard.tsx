import { Anvil, Star } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { weapons } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID,
  ASPECT_BY_ID,
  BASE_BY_ID,
  EVENT_LABEL,
  GEM_BY_ID,
  INVOCATION_BY_ID,
  MANUAL_BY_ID,
  MW_MAX_RANK,
  RARITY_COLORS,
  RITE_BY_ID,
  SET_BY_ID,
  setIdOf,
  TEMPER_CHARGES,
  UNIQUE_BY_ID,
  UNIQUES,
  aspectValues,
  compareItemWithEquipped,
  effectText,
  fillText,
  glyphWord,
  itemArmor,
  itemName,
  itemPower,
  familyText,
  modText,
  mwMult,
  procText,
  rarityLabel,
  socketKind,
  statText,
  uniqueMods,
  weaponPower,
  type AspectDef,
  type CondId,
  type ForgeJourney,
  type HookId,
  type ItemInstance,
  type Slot,
  type StatKey,
} from '@/game/items'
import { STAT_LABEL } from '@/game/items/labels'
import { MW_CRIT_PCT } from '@/game/items/stats'
import type { Journey } from '@/game/journey'
import { rollRange, verdict } from './bag'
import { ItemIcon } from './ItemIcon'
import './forge.css'
import './loot.css'

// Tooltip and comparison (0.19: aspects, sockets, glyph words, tempers, masterwork, sets, uniques; SPEC2 §9.1).
export { STAT_LABEL, itemName }
// Hook effects as the hooks apply them (items/uniques.ts, SPEC2 §6.6 and lead H12/H15).
export const HOOK_TEXT: Record<HookId, string> = {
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

// ---------- shared helpers (the bench and the stat sheet read the same sentences) ----------
const n2 = (v: number) => String(Math.round(v * 100) / 100)
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const SLOT_NAME: Record<Slot, string> = {
  weapon: 'Weapon', offhand: 'Off-hand', helm: 'Helm', chest: 'Chest', gloves: 'Gloves', legs: 'Legs', boots: 'Boots', amulet: 'Amulet', ring1: 'Ring', ring2: 'Ring',
}
export const slotName = (s: Slot) => SLOT_NAME[s]
// Wrap every number of a sentence so the rolled values read in the accent colour.
export function accent(text: string): ReactNode {
  return text.split(/(\d+(?:\.\d+)?)/).map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))
}
// The effect of an aspect at a roll on a slot: its generated lines (or its filled {0} sentence) and a flavour line when it has one.
export function aspectEffect(def: AspectDef, roll: number, slot: Slot): { lines: string[]; flavour?: string } {
  const vals = aspectValues(def, roll, slot)
  if (def.text && /\{\d+\}/.test(def.text)) return { lines: [fillText(def.text, vals)] }
  const lines = (def.mods ?? []).map((m, i) => modText({ stat: m.stat, value: vals[i], ...(m.when ? { when: m.when } : {}) }))
  if (def.proc) lines.push(procText({ on: def.proc.on, effect: def.proc.effect, value: vals[def.mods?.length ?? 0], chance: def.proc.chance, cooldown: def.proc.cooldown }))
  return { lines, flavour: def.text }
}
export const socketName = (id: string) => GEM_BY_ID[id]?.name ?? RITE_BY_ID[id]?.name ?? INVOCATION_BY_ID[id]?.name ?? id
// What a socketed gem or glyph does in a slot (a glyph does the same everywhere).
export function socketEffect(id: string, slot: Slot): string {
  const g = GEM_BY_ID[id]
  if (g) return modText(g[socketKind(slot)])
  const r = RITE_BY_ID[id]
  if (r) return `gain ${n2(r.gain)} Offering ${EVENT_LABEL[r.on].toLowerCase()}${r.cooldown ? ` (${n2(r.cooldown)} s cooldown)` : ''}`
  const v = INVOCATION_BY_ID[id]
  if (v) return `at ${n2(v.cost)} Offering, ${effectText(v.effect, v.value)} (${n2(v.cooldown)} s cooldown)`
  return ''
}
export const wordText = (w: { rite: { id: string; name: string }; invocation: { id: string; name: string } }, slot: Slot) =>
  `${w.rite.name}: ${socketEffect(w.rite.id, slot)}; ${w.invocation.name}: ${socketEffect(w.invocation.id, slot)}`
// One temper pool entry as a range: "+15–20% damage against elites".
export function poolText(e: { stat: StatKey; lo: number; hi: number; when?: CondId }): string {
  const rest = modText({ stat: e.stat, value: e.hi, ...(e.when ? { when: e.when } : {}) }).replace(/^[+-]?[\d.]+/, '')
  return `+${n2(e.lo)}–${n2(e.hi)}${rest}`
}

// Roll ranges show while Alt is held (touch screens always show them: character skin)
function useAlt() {
  const [alt, setAlt] = useState(false)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
        if (e.key !== 'Alt') return
        e.preventDefault() // Windows would move focus to the browser menu
        setAlt(e.type === 'keydown')
      },
      off = () => setAlt(false)
    window.addEventListener('keydown', on)
    window.addEventListener('keyup', on)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('keydown', on)
      window.removeEventListener('keyup', on)
      window.removeEventListener('blur', off)
    }
  }, [])
  return alt
}

function Verdict({ label, pct }: { label: string; pct: number }) {
  return (
    <span className={pct > 0 ? 'up' : pct < 0 ? 'down' : 'same'}>
      <b>
        <i aria-hidden>{pct > 0 ? '▲' : pct < 0 ? '▼' : '='}</i>
        {pct > 0 ? '+' : ''}
        {pct}%
      </b>
      {label}
    </span>
  )
}

function Line({ mark, tag, className, children }: { mark?: ReactNode; tag?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={'fgt-line' + (className ? ' ' + className : '')}>
      {mark}
      <span className="fgt-txt">{children}</span>
      {tag ? <span className="fgt-tag">{tag}</span> : null}
    </div>
  )
}

export function ItemTooltipCard({
  item,
  j,
  equipped = false,
  slot,
  flash,
}: {
  item: ItemInstance
  j: ForgeJourney // every caller hands the live journey (the bench types it as ForgeJourney, and shows only worn or owned pieces)
  equipped?: boolean
  slot?: Slot // the slot being compared against (ring2), default: the slot the item would take
  flash?: { id: number; rows: readonly number[] } // rows (affixes, then tempers) to flash after a masterwork rank
}) {
  const base = BASE_BY_ID[item.baseId],
    c = RARITY_COLORS[item.rarity],
    at: Slot = slot ?? base?.slot ?? 'weapon',
    unique = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined,
    set = SET_BY_ID[setIdOf(item) ?? ''],
    wornIds = new Set(set ? Object.values(j.equipped).filter((e) => e && setIdOf(e) === set.id).map((e) => e?.baseId) : []),
    aspect = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined,
    word = glyphWord(item),
    armor = itemArmor(item),
    cmp = equipped || !base ? null : compareItemWithEquipped(j, item, slot),
    pct = equipped || !base ? null : verdict(j as Journey, item, slot),
    alt = useAlt(),
    imp = base?.implicit,
    crits = item.mw?.crits ?? [],
    tempers = item.tempers ?? [],
    sockets = item.sockets ?? [],
    glow = (i: number) => (flash?.rows.includes(i) ? ' fgt-flash' : ''),
    fkey = (i: number) => `${i}-${flash?.id ?? 0}`
  const type = [
    `${rarityLabel(item)} ${SLOT_NAME[at]}`,
    base?.weight ? cap(base.weight) : (base?.name ?? item.baseId),
    ...(base?.weight && (unique || set) ? [base.name] : []),
    `Item level ${item.ilvl}`,
  ].join(' · ')
  const aspectFx = aspect && item.aspect ? aspectEffect(aspect, item.aspect.roll, at) : null
  const tiers = set
    ? ([
        [2, set.twoPiece],
        [3, set.threePiece],
        [4, set.fourPiece ?? []],
        [5, set.fivePiece ?? []],
      ] as const).filter(([, mods]) => mods.length)
    : []
  const lowLevel = !!base && j.level < base.reqLevel
  // the headline: what the piece is bought for. A weapon its damage, armour its armour, jewellery its item power
  const [big, bigLabel] =
    imp?.kind === 'weaponPower'
      ? [Math.round(weaponPower(item, imp.weaponIndex)), `Damage · ${weapons[imp.weaponIndex]?.school ?? ''}`]
      : armor > 0
        ? [armor, 'Armor']
        : [itemPower(item), 'Item power']
  return (
    <div className={'fgt' + (alt ? ' alt' : '')} style={{ '--c': c.hex, '--cb': c.border, '--cbg': c.bg } as CSSProperties}>
      <header className="fgt-head">
        <span className="fgt-art">
          <ItemIcon item={item} size={84} />
        </span>
        <div className="fgt-band">
          <h3 className="fgt-name">{itemName(item)}</h3>
          {aspect && item.rarity === 'legendary' ? <div className="fgt-sub">{aspect.name}</div> : null}
        </div>
        <div className="fgt-type">{type}</div>
      </header>
      <div className="fgt-body">
        <div className="fgt-big">
          <span className="fgt-head-num">
            <b>{big}</b> {bigLabel}
          </span>
          {bigLabel !== 'Item power' && (
            <span>
              <b>{itemPower(item)}</b> Item power
            </span>
          )}
        </div>
        {pct && (
          <div className="fgt-verdict" role="group" aria-label="Against the worn piece">
            <Verdict label="Damage" pct={pct.damage} />
            <Verdict label="Toughness" pct={pct.toughness} />
          </div>
        )}
        {((imp && imp.kind !== 'weaponPower') || !!base?.extra?.length) && (
          <div className="fgt-g">
            {imp && imp.kind !== 'weaponPower' && <Line tag="Base">{modText(imp)}</Line>}
            {base?.extra?.map((m, i) => (
              <Line key={i} tag="Base">
                {modText(m)}
              </Line>
            ))}
          </div>
        )}
        {(unique?.mods.length || item.affixes.length > 0 || tempers.length > 0) && (
          <div className="fgt-g">
            {uniqueMods(item).map((m, i) => (
              <Line key={'u' + i} className="fgt-accent" tag="Fixed">
                {modText(m)}
              </Line>
            ))}
            {item.affixes.map((a, i) => {
              const f = AFFIX_FAMILY_BY_ID[a.family]
              const value = Math.round(a.value * mwMult(item, i) * 100) / 100
              const crit = crits.includes(i)
              return (
                <Line
                  key={fkey(i)}
                  className={(crit ? 'fgt-mwcrit' : '') + glow(i)}
                  mark={a.tier >= 8 ? <Star className="fgt-star" size={12} fill="currentColor" aria-hidden /> : undefined}
                  tag={`${a.side === 'prefix' ? 'P' : 'S'}·T${a.tier}${a.tier >= 8 ? ' greater' : ''}${crit ? ' MW +' + MW_CRIT_PCT * crits.filter((x) => x === i).length + '%' : ''}`}
                >
                  {f ? familyText(f, value) : a.family}
                  <span className="fgt-range">{rollRange(a.family, a.tier, mwMult(item, i))}</span>
                </Line>
              )
            })}
            {tempers.map((t, i) => {
              const e = MANUAL_BY_ID[t.manual]?.pool[t.index]
              const idx = item.affixes.length + i
              const value = Math.round(t.value * mwMult(item, idx) * 100) / 100
              return (
                <Line
                  key={fkey(idx)}
                  className={'fgt-temper' + (crits.includes(idx) ? ' fgt-mwcrit' : '') + glow(idx)}
                  mark={<Anvil className="fgt-anvil" size={12} aria-hidden />}
                  tag="tempered"
                >
                  {e ? modText({ stat: e.stat, value, ...(e.when ? { when: e.when } : {}) }) : t.manual}
                </Line>
              )
            })}
          </div>
        )}
        {sockets.length > 0 && (
          <div className="fgt-g">
            {sockets.map((id, i) => (
              <Line key={i} mark={<span className={'fgt-well' + (id ? ' on' : '')} aria-hidden />} className={id ? '' : 'fgt-dim'}>
                {id ? (
                  <>
                    <span className="fgt-sname">{socketName(id)}</span> {socketEffect(id, at)}
                  </>
                ) : (
                  'Empty socket'
                )}
              </Line>
            ))}
            {word && (
              <div className="fgt-word">
                <span className="fgt-tag">Glyph word</span> {wordText(word, at)}
              </div>
            )}
          </div>
        )}
        {aspect && aspectFx && item.aspect && (
          <div className="fgt-g fgt-accent">
            <div className="fgt-gh">
              {aspect.name} <span className="fgt-tag">roll {Math.round(item.aspect.roll * 100)}%</span>
            </div>
            {aspectFx.lines.map((l, i) => (
              <div key={i}>{accent(l)}</div>
            ))}
            {aspectFx.flavour && <div className="fgt-flav">{aspectFx.flavour}</div>}
          </div>
        )}
        {unique && (unique.procs?.length || unique.hook || unique.signature) && (
          <div className="fgt-g fgt-accent">
            {unique.mythic && <div className="fgt-gh">Mythic Power</div>}
            {unique.signature && <div>{accent(unique.signature)}</div>}
            {unique.procs?.map((p, i) => (
              <div key={i}>{accent(procText(p))}</div>
            ))}
            {unique.hook && <div>{HOOK_TEXT[unique.hook]}</div>}
          </div>
        )}
        {set && (
          <div className="fgt-g">
            <div className="fgt-gh fgt-accent">
              {set.name} ({wornIds.size}/{set.allowedBases.length})
            </div>
            <div className="fgt-pieces">
              {set.allowedBases.map((id) => (
                <span key={id} className={wornIds.has(id) ? 'on' : ''}>
                  {(set.uniquesOnly && UNIQUES.find((u) => u.set === set.id && u.baseId === id)?.name) || BASE_BY_ID[id]?.name || id}
                </span>
              ))}
            </div>
            {tiers.map(([n, mods]) => (
              <div key={n} className={wornIds.size >= n ? 'fgt-accent' : 'fgt-dim'}>
                ({n}) {mods.map(modText).join(', ')}
              </div>
            ))}
            {set.capstone?.length ? (
              <div className={wornIds.size >= set.allowedBases.length ? 'fgt-accent' : 'fgt-dim'}>
                (Full set) {set.capstone.map(procText).join(' ')}
              </div>
            ) : null}
          </div>
        )}
        <div className="fgt-g fgt-meta">
          {item.mw && item.mw.rank > 0 && (
            <span>
              Masterwork rank <b>{item.mw.rank}</b> / {MW_MAX_RANK}
            </span>
          )}
          {(tempers.length > 0 || item.temperLeft !== undefined) && (
            <span>
              Temper charges <b>{item.temperLeft ?? TEMPER_CHARGES}</b> / {TEMPER_CHARGES}
            </span>
          )}
          <span className={lowLevel ? 'fgt-low' : ''}>Requires level {base?.reqLevel ?? 1}</span>
        </div>
        {(unique?.text || set?.text) && <div className="fgt-g fgt-flav">{unique?.text ?? set?.text}</div>}
        {cmp && (
          <div className="fgt-g fgt-cmp">
            <span className="fgt-tag">If equipped</span>
            {cmp.length ? (
              cmp.map((d) => (
                <span key={d.stat} className={d.delta > 0 ? 'up' : 'down'}>
                  {statText(d.stat, d.delta)}
                </span>
              ))
            ) : (
              <span className="fgt-dim">No stat change</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
