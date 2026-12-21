import { Anvil, Star } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { weapons } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID,
  ASPECT_BY_ID,
  BASE_BY_ID,
  EMBER_LINE_BY_ID,
  EVENT_LABEL,
  GEM_BY_ID,
  INVOCATION_BY_ID,
  MANUAL_BY_ID,
  MW_MAX_RANK,
  RARITY_COLORS,
  RITE_BY_ID,
  SET_BY_ID,
  TEMPER_CHARGES,
  UNIQUE_BY_ID,
  aspectValues,
  compareItemWithEquipped,
  computeStats,
  effectText,
  fillText,
  glyphWord,
  isSovereign,
  itemArmor,
  itemMods,
  itemPerfection,
  itemPower,
  weaponPower,
  familyText,
  modText,
  mwMult,
  procText,
  socketKind,
  statText,
  type AffixRoll,
  type AspectDef,
  type CondId,
  type HookId,
  type ItemInstance,
  type JourneyLike,
  type Slot,
  type StatKey,
} from '@/game/items'
import { valueRange } from '@/game/items/generate'
import { STAT_LABEL } from '@/game/items/labels'
import { MW_CRIT_PCT } from '@/game/items/stats'
import { DeltaPill } from '../Ornaments'
import { CompareCard, wornFor } from './CompareCard'
import './overlay.css'
import './tooltip.css'
import './tooltip-b.css'

// Tooltip and comparison (0.19: aspects, sockets, glyph words, tempers, masterwork, sets, uniques; SPEC2 §9.1).
export { STAT_LABEL }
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
// "Aspect of the Counterstrike" on a Macana reads "Macana of the Counterstrike"; "Cacique's Aspect" reads "Cacique's Macana".
export function itemName(it: ItemInstance) {
  const base = BASE_BY_ID[it.baseId]?.name ?? it.baseId
  if (it.uniqueId && UNIQUE_BY_ID[it.uniqueId]) return UNIQUE_BY_ID[it.uniqueId].name
  if (it.setId && SET_BY_ID[it.setId]) return `${SET_BY_ID[it.setId].name} ${base}`
  const asp = it.aspect ? ASPECT_BY_ID[it.aspect.id] : undefined
  if (asp && it.rarity === 'legendary') {
    const of = /^Aspect of (.+)$/.exec(asp.name)
    if (of) return `${base} of ${of[1]}`
    const poss = /^(.+) Aspect$/.exec(asp.name)
    if (poss) return `${poss[1]} ${base}`
  }
  return base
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

// The Ember Brand as one line; the bench, the history and the card say the same words.
const BRAND_WORD = { line: 'a line', socket: 'an extra socket', overflow: 'Overflow', scar: 'Scarred', ash: 'ash' } as const
export function brandText(b: NonNullable<ItemInstance['brand']>): string {
  const line = b.line ? EMBER_LINE_BY_ID[b.line] : undefined
  return `Ember Brand: ${line ? `${line.name} (${line.mods.map(modText).join(', ')})` : BRAND_WORD[b.o]}`
}

// Where an affix value sits inside its own tier range, 0..1 (an unknown family or tier reads 0). After 0.24 merges this is `rollQuality` in items/stats.
export function rollPos(a: AffixRoll): number {
  const f = AFFIX_FAMILY_BY_ID[a.family],
    r = f ? valueRange(f, a.tier) : null
  return r && r[1] > r[0] ? Math.min(1, Math.max(0, (a.value - r[0]) / (r[1] - r[0]))) : 0
}
const rollRange = (a: AffixRoll): string => {
  const f = AFFIX_FAMILY_BY_ID[a.family],
    r = f ? valueRange(f, a.tier) : null
  return r ? `${Math.round(r[0] * 10) / 10}\u2013${Math.round(r[1] * 10) / 10}` : ''
}
// Alt shows tiers and roll bars. The caller may drive it (alt prop); otherwise the card listens for the key itself while it is on screen.
function useAlt(prop?: boolean): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (prop !== undefined) return
    const on = (e: KeyboardEvent) => e.key === 'Alt' && setHeld(e.type === 'keydown'),
      off = () => setHeld(false)
    window.addEventListener('keydown', on)
    window.addEventListener('keyup', on)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('keydown', on)
      window.removeEventListener('keyup', on)
      window.removeEventListener('blur', off)
    }
  }, [prop])
  return prop ?? held
}

function Line({
  mark,
  tag,
  roll,
  range,
  className,
  children,
}: {
  mark?: ReactNode
  tag?: ReactNode
  roll?: number // 0..1 roll position (mockup B: a percent after the tier badge)
  range?: string // Alt: the tier's value range, drawn with a roll bar
  className?: string
  children: ReactNode
}) {
  return (
    <div className={'fgt-line' + (className ? ' ' + className : '')}>
      {mark}
      <span className="fgt-txt">{children}</span>
      {tag ? <span className="fgt-tag">{tag}</span> : null}
      {roll !== undefined ? <span className="fgt-roll bx">{Math.round(roll * 100)}%</span> : null}
      {roll !== undefined && range !== undefined ? (
        <span className="fgt-alt bx">
          <span className="b-meter" aria-hidden="true">
            <i style={{ '--v': roll } as CSSProperties} />
          </span>
          <span className="fgt-range">{range}</span>
        </span>
      ) : null}
    </div>
  )
}

export function ItemTooltipCard({
  item,
  j,
  equipped = false,
  slot,
  flash,
  alt: altProp,
  layout = 'card',
  pinned,
}: {
  item: ItemInstance
  j: Pick<JourneyLike, 'equipped' | 'level'>
  equipped?: boolean
  slot?: Slot // the slot being compared against (ring2), default: the slot the item would take
  flash?: { id: number; rows: readonly number[] } // rows (affixes, then tempers) to flash after a masterwork rank
  alt?: boolean // Alt held: tier ranges and roll bars (default: the card tracks the key itself)
  layout?: 'card' | 'table' // 'table' = only the compare table when a worn piece exists
  pinned?: boolean // the card is held open (Shift): it takes the pointer, and on a phone shows the Item | Compare tabs
}) {
  const alt = useAlt(altProp),
    [tab, setTab] = useState<'item' | 'diff'>('diff')
  const base = BASE_BY_ID[item.baseId],
    c = RARITY_COLORS[item.rarity],
    at: Slot = slot ?? base?.slot ?? 'weapon',
    unique = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined,
    set = item.setId ? SET_BY_ID[item.setId] : undefined,
    wornIds = new Set(set ? Object.values(j.equipped).filter((e) => e?.setId === set.id).map((e) => e?.baseId) : []),
    aspect = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined,
    word = glyphWord(item),
    armor = itemArmor(item),
    cmp = equipped || !base ? null : compareItemWithEquipped(j, item, slot),
    worn = equipped ? undefined : wornFor(j, item, slot),
    imp = base?.implicit,
    crits = item.mw?.crits ?? [],
    tempers = item.tempers ?? [],
    sockets = item.sockets ?? [],
    glow = (i: number) => (flash?.rows.includes(i) ? ' fgt-flash' : ''),
    fkey = (i: number) => `${i}-${flash?.id ?? 0}`
  const fixed = unique ? itemMods(item, at).filter((m) => m.label === unique.name) : [] // the rolled values of ranged mods
  // a tenet counts only at its highest roll: read it as worn (in its own slot when it already is)
  const wornAt = (equipped && (Object.keys(j.equipped) as Slot[]).find((s) => j.equipped[s]?.uid === item.uid)) || at
  const idle = new Set(
    item.affixes.some((a) => AFFIX_FAMILY_BY_ID[a.family]?.group === 'tenet')
      ? computeStats(equipped ? j.equipped : { ...j.equipped, [at]: item })
          .tenets.filter((t) => t.slot === wornAt && !t.active)
          .map((t) => t.family)
      : [],
  )
  const type = [
    `${unique?.mythic ? 'Mythic' : c.label} ${SLOT_NAME[at]}`,
    base?.weight ? cap(base.weight) : (base?.name ?? item.baseId),
    ...(base?.weight && (unique || set) ? [base.name] : []),
  ]
    .filter((part) => part !== itemName(item)) // a plain item is named after its base: say it once
    .join(' · ')
  const aspectFx = aspect && item.aspect ? aspectEffect(aspect, item.aspect.roll, at) : null
  const tiers = set
    ? ([
        [2, set.twoPiece],
        [3, set.threePiece],
        [5, set.fivePiece ?? []],
      ] as const).filter(([, mods]) => mods.length)
    : []
  const lowLevel = !!base && j.level < base.reqLevel
  const power = itemPower(item),
    hasMeta = (item.mw && item.mw.rank > 0) || tempers.length > 0 || item.temperLeft !== undefined
  const card = (
    <div
      className="fgt"
      data-rarity={item.rarity}
      data-alt={alt ? 'on' : 'off'}
      style={{ '--c': c.hex, '--cb': c.border, '--rc': c.hex, '--rb': c.border, '--rbg': c.bg } as CSSProperties}
    >
      <header className="fgt-head" style={{ background: `linear-gradient(180deg, ${c.bg}, transparent)` }}>
        <h3 className="fgt-name">{itemName(item)}</h3>
        {aspect && item.rarity === 'legendary' ? <div className="fgt-sub">{aspect.name}</div> : null}
        {isSovereign(item) && <div className="fgt-sub fgt-sov">Sovereign</div>}
        <div className="fgt-type">{type}</div>
        <div className="fgt-req">
          Item level {item.ilvl} · <span className={lowLevel ? 'fgt-low' : ''}>Requires level {base?.reqLevel ?? 1}</span> ·{' '}
          <span className="fgt-perf">
            Perfection <b>{itemPerfection(item)}%</b>
          </span>
        </div>
        {equipped && <span className="fgt-worn bx">Equipped</span>}
      </header>
      <div className="fgt-body">
        <div className="fgt-big">
          <span className="fgt-pow">
            <b>{power}</b> Item power
            {worn && (
              <span className="bx">
                {' '}
                <DeltaPill delta={power - itemPower(worn)} />
              </span>
            )}
          </span>
          {armor > 0 && (
            <span>
              <b>{armor}</b> Armor
            </span>
          )}
        </div>
        {(imp || base?.extra?.length) && (
          <div className="fgt-g">
            <div className="fgt-sec bx">Inherent</div>
            {imp && (
              <Line className="fgt-base" tag="Base">
                {imp.kind === 'weaponPower'
                  ? `${Math.round(weaponPower(item, imp.weaponIndex))} power · ${weapons[imp.weaponIndex]?.school ?? ''}`
                  : modText(imp)}
              </Line>
            )}
            {base?.extra?.map((m, i) => (
              <Line key={i} className="fgt-base" tag="Base">
                {modText(m)}
              </Line>
            ))}
          </div>
        )}
        {(unique?.mods.length || item.affixes.length > 0 || tempers.length > 0) && (
          <div className="fgt-g">
            {fixed.length ? <div className="fgt-sec bx">{unique?.mythic ? 'Mythic' : 'Unique'}</div> : null}
            {fixed.map((m, i) => {
              const def = unique?.mods[i]
              const ranged = def?.lo !== undefined && def.hi !== undefined
              return (
                <Line key={'u' + i} className="fgt-accent fgt-fixed" tag={ranged ? (alt ? `${def.lo}\u2013${def.hi}` : 'Rolled') : 'Fixed'}>
                  {modText(m)}
                </Line>
              )
            })}
            {item.affixes.map((a, i) => {
              const f = AFFIX_FAMILY_BY_ID[a.family]
              const value = Math.round(a.value * mwMult(item, i) * 100) / 100
              const crit = crits.includes(i)
              const off = idle.has(a.family)
              return (
                <Line
                  key={fkey(i)}
                  className={(crit ? 'fgt-mwcrit' : '') + (off ? ' fgt-dim' : '') + glow(i)}
                  mark={a.tier >= 8 ? <Star className="fgt-star" size={12} fill="currentColor" aria-hidden /> : undefined}
                  tag={
                    <>
                      {`${a.side === 'prefix' ? 'P' : 'S'}·T${a.tier}`}
                      {a.tier >= 8 && <span className="fgt-gw"> greater</span>}
                      {crit ? ` MW +${MW_CRIT_PCT * crits.filter((x) => x === i).length}%` : ''}
                      {item.sealed === a.family ? ' sealed' : ''}
                    </>
                  }
                  roll={rollPos(a)}
                  range={alt ? rollRange(a) : undefined}
                >
                  {f ? familyText(f, value) : a.family}
                  {off && <small className="fgt-idle"> inactive: a higher roll is worn</small>}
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
            <div className="fgt-sec bx">
              Sockets{' '}
              <span className="fgt-dots" aria-hidden="true">
                {sockets.map((id, i) => (
                  <i key={i} className={id ? 'on' : ''} />
                ))}
              </span>
            </div>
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
            <div className="fgt-sec bx">Power</div>
            <div className="fgt-gh">
              {aspect.name} <span className="fgt-tag">roll {Math.round(item.aspect.roll * 100)}%</span>
            </div>
            {aspectFx.lines.map((l, i) => (
              <div key={i}>{accent(l)}</div>
            ))}
            {aspectFx.flavour && <div className="fgt-flav">{aspectFx.flavour}</div>}
          </div>
        )}
        {item.brand && (
          <div className="fgt-g fgt-accent fgt-brand">
            <div>{brandText(item.brand)}</div>
          </div>
        )}
        {unique && (unique.procs?.length || unique.hook || unique.signature) && (
          <div className="fgt-g fgt-accent">
            <div className="fgt-sec bx">{unique.mythic ? 'Mythic power' : 'Unique power'}</div>
            {unique.signature && <div>{unique.signature}</div>}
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
            <div className="b-pips bx" aria-hidden="true">
              {set.allowedBases.map((id) => (
                <i key={id} className={wornIds.has(id) ? 'on' : ''} />
              ))}
            </div>
            <div className="fgt-pieces">
              {set.allowedBases.map((id) => (
                <span key={id} className={wornIds.has(id) ? 'on' : ''}>
                  {BASE_BY_ID[id]?.name ?? id}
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
        {hasMeta && (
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
          </div>
        )}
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
      <footer className="fgt-foot bx">
        <span>
          <kbd className="b-key">Alt</kbd> tiers
        </span>
        {pinned !== undefined && (
          <span>
            <kbd className="b-key">Shift</kbd> pin
          </span>
        )}
      </footer>
    </div>
  )
  const diff = worn ? <CompareCard item={item} worn={worn} j={j} slot={slot} alt={alt} /> : null
  if (layout === 'table' && diff) return diff
  return (
    <div className="fgt-stack" data-pinned={pinned ? 'true' : undefined} data-tab={pinned && worn ? tab : undefined}>
      {pinned && worn && (
        <div className="fgt-tabs bx" role="tablist" aria-label="Item or comparison">
          {(['item', 'diff'] as const).map((t) => (
            <button key={t} type="button" role="tab" className="b-tab" aria-selected={tab === t} onClick={() => setTab(t)}>
              {t === 'item' ? 'Item' : 'Compare'}
            </button>
          ))}
        </div>
      )}
      {card}
      {diff}
    </div>
  )
}
