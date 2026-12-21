import { Anvil, ArrowUp, Lock, Star } from 'lucide-react'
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
  SLOTS,
  TEMPER_CHARGES,
  UNIQUE_BY_ID,
  affixLevel,
  aspectValues,
  compareItemWithEquipped,
  computeStats,
  isSovereign,
  itemPerfection,
  rollQuality,
  effectText,
  fillText,
  glyphWord,
  itemArmor,
  itemPower,
  familyText,
  weaponPower,
  modText,
  mwMult,
  procText,
  socketKind,
  statText,
  type AffixRoll,
  type AspectDef,
  type BrandOutcome,
  type CondId,
  type HookId,
  type ItemInstance,
  type JourneyLike,
  type Slot,
  type StatKey,
} from '@/game/items'
import { itemName } from '@/game/ui-rules'
import { OVERFLOW_MULT } from '@/game/items/generate'
import { STAT_LABEL } from '@/game/items/labels'
import { MW_CRIT_PCT, lerp } from '@/game/items/stats'
import { HintBar, Pips, SetPips, rarityStyle } from '../Ornaments'
import { uiAttr } from '../direction'
import { ItemIcon } from './ItemIcon'
import './tooltip.css'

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

// What an Ember Brand left on the item (spec 5.4). The forge shows the same sentences beside the odds.
export const BRAND_TEXT: Record<BrandOutcome, string> = {
  line: 'An Ember line',
  socket: 'One socket beyond the maximum',
  overflow: `Overflow: every affix ×${OVERFLOW_MULT}`,
  scar: 'Scarred: one affix lost',
  ash: 'Ash: nothing changed',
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
export { itemName }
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

const affixValue = (it: ItemInstance, i: number) => Math.round(it.affixes[i].value * mwMult(it, i) * 100) / 100

// Alt held = the tier and roll-percent overlay. Window listeners, so it also works while the card is a hover tooltip (it takes no focus).
export function useAltHeld(): boolean {
  const [on, set] = useState(false)
  useEffect(() => {
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return
      e.preventDefault() // a lone Alt press would otherwise focus the browser menu
      set(down)
    }
    const dn = key(true),
      up = key(false),
      off = () => set(false)
    window.addEventListener('keydown', dn)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('keydown', dn)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', off)
    }
  }, [])
  return on
}

function Line({ mark, tag, className, style, children }: { mark?: ReactNode; tag?: ReactNode; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div className={'fgt-line' + (className ? ' ' + className : '')} style={style}>
      {mark}
      <span className="fgt-txt">{children}</span>
      {tag}
    </div>
  )
}
// An empty row that keeps two compared cards aligned.
const Ghost = () => (
  <div className="fgt-line fgt-ghost" aria-hidden>
    <span className="fgt-txt">&nbsp;</span>
  </div>
)
const Sec = ({ children }: { children: ReactNode }) => <div className="fgt-sec fgt-a a-eyebrow">{children}</div>
const Tag = ({ children }: { children: ReactNode }) => <span className="fgt-tag">{children}</span>

export type CardAlign = { fams: readonly string[]; fixed: number; tempers: number }

export function ItemTooltipCard({
  item,
  j,
  equipped = false,
  slot,
  flash,
  alt,
  role,
  vs,
  align,
  hints,
}: {
  item: ItemInstance
  j: Pick<JourneyLike, 'equipped' | 'level'>
  equipped?: boolean
  slot?: Slot // the slot being compared against (ring2), default: the slot the item would take
  flash?: { id: number; rows: readonly number[] } // rows (affixes, then tempers) to flash after a masterwork rank
  alt?: boolean // force the tier overlay on or off (default: while Alt is held)
  role?: 'equipped' | 'candidate' // set by CompareCard: labels the card, marks rows against `vs`, drops the "If equipped" block and the footer
  vs?: ItemInstance // the other card of a comparison
  align?: CardAlign // the affix rows of both cards, so equal families sit on the same line
  hints?: readonly (readonly [key: ReactNode, label: string])[] // footer key hints (default: Alt tiers); [] hides the footer
}) {
  const held = useAltHeld(),
    showAlt = alt ?? held
  const base = BASE_BY_ID[item.baseId],
    c = RARITY_COLORS[item.rarity],
    at: Slot = slot ?? base?.slot ?? 'weapon',
    unique = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined,
    set = item.setId ? SET_BY_ID[item.setId] : undefined,
    wornIds = new Set(set ? Object.values(j.equipped).filter((e) => e?.setId === set.id).map((e) => e?.baseId) : []),
    aspect = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined,
    word = glyphWord(item),
    armor = itemArmor(item),
    cmp = equipped || role || !base ? null : compareItemWithEquipped(j, item, slot),
    imp = base?.implicit,
    crits = item.mw?.crits ?? [],
    tempers = item.tempers ?? [],
    sockets = item.sockets ?? [],
    mythic = !!unique?.mythic,
    sovereign = isSovereign(item),
    // a tenet counts once, the highest worn roll (stats.ts): ask the aggregate with this piece in its place
    wornAt = SLOTS.find((s) => j.equipped[s]?.uid === item.uid),
    tenetSlot = wornAt ?? at,
    idle = new Set(
      item.affixes.some((a) => AFFIX_FAMILY_BY_ID[a.family]?.group === 'tenet')
        ? computeStats(wornAt ? j.equipped : { ...j.equipped, [at]: item }).tenets.filter((t) => t.slot === tenetSlot && !t.active).map((t) => t.family)
        : [],
    ),
    glow = (i: number) => (flash?.rows.includes(i) ? ' fgt-flash' : ''),
    fkey = (i: number) => `${i}-${flash?.id ?? 0}`
  const type = [
    base?.weight ? cap(base.weight) : (base?.name ?? item.baseId),
    ...(base?.weight && (unique || set) ? [base.name] : []),
    `Item level ${item.ilvl}`,
  ].join(' · ')
  const aspectFx = aspect && item.aspect ? aspectEffect(aspect, item.aspect.roll, at) : null
  const tiers = set
    ? ([
        [2, set.twoPiece],
        [3, set.threePiece],
        [5, set.fivePiece ?? []],
      ] as const).filter(([, mods]) => mods.length)
    : []
  const lowLevel = !!base && j.level < base.reqLevel
  const greater = item.affixes.some((a) => a.tier >= 8)
  // Affix rows: the item's own order, or the shared family order of a comparison with a ghost row where this card has no such family.
  const order: (number | null)[] = align
    ? align.fams.map((f) => {
        const i = item.affixes.findIndex((a) => a.family === f)
        return i < 0 ? null : i
      })
    : item.affixes.map((_, i) => i)
  const mark = (i: number): 'up' | 'down' | 'new' | 'lost' | '' => {
    if (!role || !vs) return ''
    const o = vs.affixes.findIndex((x) => x.family === item.affixes[i].family)
    if (o < 0) return role === 'candidate' ? 'new' : 'lost'
    if (role === 'equipped') return ''
    const d = affixValue(item, i) - affixValue(vs, o)
    return d > 0 ? 'up' : d < 0 ? 'down' : ''
  }
  const pad = (n: number, have: number, key: string) => Array.from({ length: Math.max(0, n - have) }, (_, i) => <Ghost key={key + i} />)
  let ranged = 0 // a ranged unique mod reads the item's next uRolls entry, as stats.ts itemMods does
  const fixedMods = (unique?.mods ?? []).map(({ lo, hi, ...m }) => (lo !== undefined && hi !== undefined ? { ...m, value: lerp(lo, hi, item.uRolls?.[ranged++] ?? 0.5) } : m))
  const ember = item.brand?.line ? EMBER_LINE_BY_ID[item.brand.line] : undefined
  const hasAffixBlock = !!(fixedMods.length || item.affixes.length || tempers.length || align)
  const foot = hints ?? [['Alt', 'Tiers']]
  const roleLabel = role === 'equipped' ? 'Currently equipped' : role === 'candidate' ? 'Candidate' : ''
  return (
    <div
      className={'fgt a-frame' + (showAlt ? ' alt' : '') + (role ? ' ' + role : '')}
      {...uiAttr('tooltip')}
      data-rarity={item.rarity}
      data-mythic={mythic || undefined}
      data-sovereign={sovereign || undefined}
      style={{ '--c': c.hex, '--cb': c.border, ...rarityStyle(item.rarity), ...(mythic ? { '--c': '#ff9d5c', '--cb': '#c2562c' } : null) } as CSSProperties}
    >
      {roleLabel && <div className="fgt-role fgt-a a-eyebrow">{roleLabel}</div>}
      <header className="fgt-head" style={{ background: `linear-gradient(180deg, ${c.bg}, transparent)` }}>
        <span className="fgt-art fgt-a a-well" data-rarity={item.rarity} aria-hidden>
          <ItemIcon item={item} size={48} />
        </span>
        <div className="fgt-id">
          <div className="fgt-eyebrow fgt-a a-eyebrow">
            {mythic ? 'Mythic' : sovereign ? `Sovereign ${c.label}` : c.label} {SLOT_NAME[at]}
          </div>
          <h3 className={'fgt-name' + (item.rarity === 'unique' ? ' a-nameplate' : '')}>{itemName(item)}</h3>
          {aspect && item.rarity === 'legendary' ? <div className="fgt-sub">{aspect.name}</div> : null}
          {set ? <SetPips worn={wornIds.size} total={set.allowedBases.length} /> : null}
          <div className="fgt-type">{type}</div>
          {(item.brand || item.sealed || item.fav) && (
            <div className="fgt-marks">
              {item.brand && <Tag>Branded</Tag>}
              {item.sealed && <Tag>Sealed</Tag>}
              {item.fav && <Tag>Favorite</Tag>}
            </div>
          )}
        </div>
      </header>
      <div className="fgt-body">
        <div className="fgt-big" data-sec="big">
          <span>
            <b>{itemPower(item)}</b> Item power
            {greater && <Star className="fgt-gstar" size={14} fill="currentColor" aria-label="Greater affix" />}
          </span>
          {armor > 0 && (
            <span>
              <b>{armor}</b> Armor
            </span>
          )}
        </div>
        {(imp || base?.extra?.length) && (
          <div className="fgt-g" data-sec="inherent">
            <Sec>Inherent</Sec>
            {imp && (
              <Line tag={<Tag>Base</Tag>}>
                {imp.kind === 'weaponPower'
                  ? `${Math.round(weaponPower(item, imp.weaponIndex))} power · ${weapons[imp.weaponIndex]?.school ?? ''}`
                  : modText(imp)}
              </Line>
            )}
            {base?.extra?.map((m, i) => (
              <Line key={i} tag={<Tag>Base</Tag>}>
                {modText(m)}
              </Line>
            ))}
          </div>
        )}
        {hasAffixBlock && (
          <div className="fgt-g" data-sec="affixes">
            <Sec>{unique ? 'Unique Affixes' : 'Affixes'}</Sec>
            {fixedMods.map((m, i) => (
              <Line key={'u' + i} className="fgt-accent" tag={<Tag>Fixed</Tag>}>
                {modText(m)}
              </Line>
            ))}
            {align && pad(align.fixed, fixedMods.length, 'gu')}
            {order.map((i, k) => {
              if (i === null) return <Ghost key={'g' + k} />
              const a = item.affixes[i],
                f = AFFIX_FAMILY_BY_ID[a.family],
                value = affixValue(item, i),
                crit = crits.includes(i),
                m = mark(i),
                frac = rollQuality(a),
                sealed = item.sealed === a.family,
                inactive = idle.has(a.family),
                pct = Math.round(frac * 100),
                n = Math.max(1, Math.min(5, Math.ceil(frac * 5)))
              return (
                <Line
                  key={fkey(i)}
                  className={'fgt-affix' + (crit ? ' fgt-mwcrit' : '') + glow(i) + (m ? ' fgt-' + m : '') + (inactive ? ' fgt-idle' : '')}
                  style={{ '--roll': frac } as CSSProperties}
                  mark={
                    sealed ? <Lock className="fgt-star" size={12} aria-label="Sealed" /> : a.tier >= 8 ? <Star className="fgt-star" size={12} fill="currentColor" aria-hidden /> : undefined
                  }
                  tag={
                    <>
                      {m === 'up' && <ArrowUp className="fgt-arrow" size={12} aria-label="Better than equipped" />}
                      {m === 'new' && <span className="fgt-newtag">New</span>}
                      <span className="fgt-tag a-tier fgt-tier" title={a.tier >= 8 ? 'Greater' : undefined}>
                        {showAlt ? (a.side === 'prefix' ? 'P·' : 'S·') : ''}T{a.tier}
                      </span>
                      {crit && <span className="fgt-tag fgt-mw">MW +{MW_CRIT_PCT * crits.filter((x) => x === i).length}%</span>}
                      <span className="fgt-roll fgt-a">
                        {showAlt ? <b className="fgt-pct" title={`Affix level ${affixLevel(a).toFixed(1)}`}>{pct}% · {affixLevel(a).toFixed(1)}</b> : <Pips n={n} label={`Roll ${n} of 5, ${pct}%`} />}
                      </span>
                    </>
                  }
                >
                  {f ? familyText(f, value) : a.family}
                  {f?.group === 'tenet' && <small className="fgt-tenet">{inactive ? 'Tenet, inactive: a higher roll counts' : 'Tenet'}</small>}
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
                  tag={<Tag>tempered</Tag>}
                >
                  {e ? modText({ stat: e.stat, value, ...(e.when ? { when: e.when } : {}) }) : t.manual}
                </Line>
              )
            })}
            {align && pad(align.tempers, tempers.length, 'gt')}
          </div>
        )}
        {sockets.length > 0 && (
          <div className="fgt-g" data-sec="sockets">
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
                <Tag>Glyph word</Tag> {wordText(word, at)}
              </div>
            )}
          </div>
        )}
        {aspect && aspectFx && item.aspect && (
          <div className="fgt-g fgt-accent fgt-pow" data-sec="power">
            <Sec>Aspect Power</Sec>
            <div className="fgt-gh">
              {aspect.name} <Tag>roll {Math.round(item.aspect.roll * 100)}%</Tag>
            </div>
            {aspectFx.lines.map((l, i) => (
              <div key={i}>{accent(l)}</div>
            ))}
            {aspectFx.flavour && <div className="fgt-flav">{aspectFx.flavour}</div>}
          </div>
        )}
        {unique && (unique.procs?.length || unique.hook || unique.signature) && (
          <div className="fgt-g fgt-accent fgt-pow" data-sec="power2">
            <Sec>{mythic ? 'Mythic Power' : 'Unique Power'}</Sec>
            {unique.signature && <div className="fgt-sig">{accent(unique.signature)}</div>}
            {unique.procs?.map((p, i) => (
              <div key={i}>{accent(procText(p))}</div>
            ))}
            {unique.hook && <div>{HOOK_TEXT[unique.hook]}</div>}
          </div>
        )}
        {item.brand && (
          <div className="fgt-g fgt-brand" data-sec="brand">
            <Sec>Ember Brand</Sec>
            {ember ? (
              <>
                <div className="fgt-gh">{ember.name}</div>
                <div>{ember.mods.map(modText).join(', ')}</div>
              </>
            ) : (
              <div>{BRAND_TEXT[item.brand.o]}</div>
            )}
          </div>
        )}
        {set && (
          <div className="fgt-g" data-sec="set">
            <div className="fgt-gh fgt-accent">
              {set.name} ({wornIds.size}/{set.allowedBases.length})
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
        <div className="fgt-g fgt-meta" data-sec="meta">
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
          {item.affixes.length > 0 && (
            <span>
              Roll quality <b>{itemPerfection(item)}%</b>
            </span>
          )}
          <span className={lowLevel ? 'fgt-low' : ''}>Requires level {base?.reqLevel ?? 1}</span>
        </div>
        {(unique?.text || set?.text) && (
          <div className="fgt-g fgt-flav" data-sec="flavour">
            {unique?.text ?? set?.text}
          </div>
        )}
        {cmp && (
          <div className="fgt-g fgt-cmp" data-sec="cmp">
            <Tag>If equipped</Tag>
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
      {!role && foot.length > 0 && <HintBar hints={foot} />}
    </div>
  )
}
