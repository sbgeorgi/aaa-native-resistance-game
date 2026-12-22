'use client'
// "Stats & Materials" sheet (0.19): every stat with its sources, attribute allocation and respec, the material counts.
import { ArrowLeft } from 'lucide-react'
import { useReducer, useState } from 'react'
import {
  ASPECTS,
  ATTR_KEYS,
  AWAKENINGS,
  MORE_CAP,
  MORE_CLASS_CAP,
  moreBreakdown,
  moreMult,
  ATTR_LABEL,
  ATTR_RULES,
  weaponPower,
  CAPS,
  COND_IDS,
  COND_LABEL,
  FLAT_STATS,
  GEM_KINDS,
  GLYPH_WORD_MAX,
  INVOCATIONS,
  MAIN_ATTR_DMG,
  MATERIALS,
  RITES,
  SCHOOL_ATTR,
  SETS,
  SLOTS,
  STAT_HELP,
  STAT_KEYS,
  STAT_LABEL,
  TEMPER_MANUALS,
  aggregateStats,
  allocateAttr,
  armorReduction,
  attrPointsLeft,
  glyphWord,
  headline,
  modText,
  procText,
  respecAttrs,
  respecCost,
  statText,
  type CondMod,
  type StatKey,
} from '@/game/items'
import { maxHp, type Journey } from '@/game/journey'
import { Act, KIND_NAME, useDialog } from './ForgeBench'
import { StackIcon } from './ItemIcon'
import { cap, slotName, wordText } from './ItemTooltipCard'
import './forge.css'
import './statsheet.css'

const round2 = (x: number) => Math.round(x * 100) / 100
const GROUPS: readonly { name: string; keys: readonly StatKey[] }[] = [
  { name: 'Offence', keys: ['dmgInc', 'critChance', 'critDamage', 'attackSpeed', 'skillDmg', 'poiseDmg', 'riposteDmg', 'cooldownRed', 'skillCrit', 'areaInc', 'execute', 'riposteCrit', 'dmgMore'] },
  { name: 'Defence', keys: ['armor', 'armorInc', 'dmgRed', 'blockMit', 'parryWindow', 'lifeInc', 'healInc', 'thorns', 'shieldDur', 'dodgeWindow', 'life'] },
  {
    name: 'Resources',
    keys: ['spirit', 'stamina', 'spiritRegen', 'staminaRegen', 'lifeRegen', 'staminaCostRed', 'spiritCostRed', 'lifeOnHit', 'lifeOnKill', 'spiritOnKill', 'staminaOnKill', 'offeringGain', 'stormGain'],
  },
  { name: 'Utility', keys: ['moveSpeed', 'goldFind', 'magicFind', 'xpGain'] },
]
const ALWAYS: readonly StatKey[] = ['dmgInc', 'armor', 'lifeInc'] // shown even at zero
const LABEL: Partial<Record<StatKey, string>> = { armorInc: 'Armor bonus', lifeInc: 'Maximum life', life: 'Flat life', dmgMore: 'More damage' }
const CLASS_LABEL = { weapon: 'Weapon', gear: 'Gear', set: 'Set', board: 'Currents board', skill: 'Skill', attr: 'Awakening' } as const
const label = (k: StatKey) => LABEL[k] ?? cap(STAT_LABEL[k])
const fmt = (k: StatKey, v: number) => `${round2(v)}${FLAT_STATS.has(k) ? '' : '%'}`

// The three thresholds of one attribute and how far the next one is.
function Awakenings({ attr, total }: { attr: (typeof ATTR_KEYS)[number]; total: number }) {
  const next = AWAKENINGS[attr].find((a) => total < a.at)
  return (
    <div className="fg-awk">
      {next && (
        <>
          <p className="fg-awk-next">
            {total} / {next.at} to {next.name}
          </p>
          <progress value={total} max={next.at} aria-label={`${ATTR_LABEL[attr]}: ${next.at - total} points to ${next.name}`} />
        </>
      )}
      <ul className="fg-plain">
        {AWAKENINGS[attr].map((a) => (
          <li key={a.at} className={total >= a.at ? 'fg-lit' : 'fg-dim'}>
            <b>
              {a.at} {a.name}
            </b>{' '}
            {a.mods.map((m) => modText(m) + (m.main ? ' (main attribute only)' : '')).join(', ')}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function StatSheet({ j, onChange, onClose }: { j: Journey; onChange: () => void; onClose: () => void }) {
  const ref = useDialog(onClose)
  const [open, setOpen] = useState<StatKey | null>(null)
  const [msg, setMsg] = useState('')
  const [, bump] = useReducer((x: number) => x + 1, 0)
  const agg = aggregateStats(j) // the header, combat and life read this too: gear, attributes and the Currents board
  const stats = agg.stats
  const left = attrPointsLeft(j)
  const main = SCHOOL_ATTR[j.weapon]
  const power = weaponPower(j.equipped.weapon, j.weapon)
  const head = headline(stats, power, maxHp(j))
  const reduction = armorReduction(stats.armor, j.level)
  const act = (r: { ok: true } | { ok: false; reason: string }) => {
    if (!r.ok) return setMsg(cap(r.reason) + '.')
    setMsg('')
    bump()
    onChange()
  }
  // the best entry of each class multiplies; the rest are shown beaten (spec 2.3). Conditional and skill entries wait for their moment.
  const more = moreBreakdown(agg.more, new Set())
  const waiting = agg.more.filter((e) => e.when || e.skill)
  const product = moreMult(agg.more, new Set())
  const grouped = new Set(GROUPS.flatMap((g) => g.keys))
  const groups = GROUPS.map((g) =>
    g.name === 'Utility' ? { ...g, keys: [...g.keys, ...(Object.keys(STAT_KEYS) as StatKey[]).filter((k) => !grouped.has(k) && !(ATTR_KEYS as readonly string[]).includes(k))] } : g,
  ).map((g) => ({ ...g, keys: g.keys.filter((k) => agg.raw[k] !== 0 || ALWAYS.includes(k)) }))
  // conditional modifiers by condition, one line per stat
  const conds = COND_IDS.flatMap((when) => {
    const mods = agg.cond.filter((m) => m.when === when)
    if (!mods.length) return []
    const sums = new Map<StatKey, number>()
    mods.forEach((m: CondMod) => sums.set(m.stat, round2((sums.get(m.stat) ?? 0) + m.value)))
    return [{ when, text: [...sums].map(([stat, value]) => statText(stat, value)).join(', ') }]
  })
  const wordsSocketed = SLOTS.filter((s) => j.equipped[s] && glyphWord(j.equipped[s]!)).length
  const sets = SETS.flatMap((set) => {
    const worn = new Set(SLOTS.flatMap((s) => (j.equipped[s]?.setId === set.id ? [j.equipped[s]!.baseId] : [])))
    return worn.size ? [{ set, n: worn.size }] : []
  })
  const gemCount = (k: string, g: number) => j.inventory[`gem_${k}_${g}`] ?? 0
  const sum = (ids: readonly { id: string }[]) => ids.reduce((n, x) => n + (j.inventory[x.id] ?? 0), 0)
  const manuals = (j.manuals ?? []).filter((id) => TEMPER_MANUALS.some((m) => m.id === id)).length
  const codex = ASPECTS.filter((a) => j.codex?.[a.id] !== undefined).length

  return (
    <div className="fg-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fg-card wide" role="dialog" aria-modal="true" aria-labelledby="fg-sheet-title" tabIndex={-1} ref={ref}>
        <header className="fg-top">
          <div>
            <span className="fg-eyebrow">Character</span>
            <h2 id="fg-sheet-title">Stats &amp; Materials</h2>
          </div>
          <span className="fg-gold">
            Guanín <b>{j.gold}</b>
          </span>
          <button type="button" className="fg-x" aria-label="Back: close the stat sheet" onClick={onClose}>
            <ArrowLeft size={18} aria-hidden /> Back
          </button>
        </header>
        <div className="fg-sheet">
          <section className="fg-col" aria-labelledby="fg-attrs">
            <h3 id="fg-attrs">Attributes</h3>
            <p className="fg-points">
              Unspent points <b>{left}</b> <small>(1 a level)</small>
            </p>
            {ATTR_KEYS.map((k) => {
              const alloc = j.attrs?.[k] ?? 0
              const gear = agg.attrs[k] - alloc
              return (
                <div key={k} className={'fg-attr' + (main === k ? ' main' : '')}>
                  <div className="fg-attr-h">
                    <b>{ATTR_LABEL[k]}</b>
                    {main === k && <span className="fg-main">Main attribute</span>}
                    <span className="fg-attr-n">{agg.attrs[k]}</span>
                    <button type="button" className="secondary fg-plus" disabled={left < 1} aria-label={`Add a point to ${ATTR_LABEL[k]}`} onClick={() => act(allocateAttr(j, k, 1))}>
                      +
                    </button>
                  </div>
                  <div className="fg-attr-sub">
                    {alloc} allocated{gear ? ` + ${gear} from gear` : ''}
                  </div>
                  <div className="fg-attr-sub">
                    Each point: {ATTR_RULES[k].map((r) => statText(r.stat, r.per)).join(', ')}
                    {main === k ? `, ${statText('dmgInc', MAIN_ATTR_DMG)} (main attribute of your weapon)` : ''}
                  </div>
                  <Awakenings attr={k} total={agg.attrs[k]} />
                </div>
              )
            })}
            {msg && (
              <p className="fg-msg bad" role="alert">
                {msg}
              </p>
            )}
            <Act
              j={j}
              label="Respec attributes"
              quiet
              cost={{ gold: respecCost(j.level) }}
              why={ATTR_KEYS.some((k) => (j.attrs?.[k] ?? 0) > 0) ? undefined : 'No points to refund'}
              onClick={() => act(respecAttrs(j))}
            />
          </section>

          <section className="fg-col" aria-labelledby="fg-stats">
            <h3 id="fg-stats">Stats</h3>
            <div className="fg-head3">
              <span><b>{head.attack}</b> Attack</span>
              <span><b>{head.armor}</b> Armor</span>
              <span><b>{head.life}</b> Life</span>
            </div>
            {groups.map(
              (g) =>
                g.keys.length > 0 && (
                  <div key={g.name} className="fg-sgroup">
                    <h4>{g.name}</h4>
                    <ul>
                      {g.keys.map((k) => {
                        const src = agg.sources[k] ?? []
                        const capped = CAPS[k] !== undefined && agg.raw[k] > (CAPS[k] as number) - 1e-9
                        const tip = [STAT_HELP[k], ...src.map((s) => `${s.label}: ${statText(k, s.value)}${s.when ? ' ' + COND_LABEL[s.when] : ''}`)].filter(Boolean).join('\n')
                        return (
                          <li key={k}>
                            <button type="button" className="fg-stat" aria-expanded={open === k} title={tip} onClick={() => setOpen(open === k ? null : k)}>
                              <span>{label(k)}</span>
                              <b>
                                {fmt(k, stats[k])}
                                {capped && <em> (cap)</em>}
                              </b>
                            </button>
                            {k === 'armor' && (
                              <div className="fg-attr-sub">
                                Blocks {round2(reduction * 100)}% of a land hit at level {j.level}.
                              </div>
                            )}
                            {open === k && (
                              <div className="fg-src">
                                {STAT_HELP[k] && <p>{STAT_HELP[k]}</p>}
                                {capped && <p>Raw total {fmt(k, agg.raw[k])}; the cap is {fmt(k, CAPS[k] as number)}.</p>}
                                {k === 'dmgMore' ? (
                                  <p>The sources are listed under Damage multipliers below.</p>
                                ) : src.length === 0 ? (
                                  <p className="fg-dim">No source adds to this.</p>
                                ) : (
                                  <ul>
                                    {src.map((s, i) => (
                                      <li key={i} className={s.when ? 'fg-dim' : ''}>
                                        <span>{s.label}{s.when ? ` (${COND_LABEL[s.when]})` : ''}</span>
                                        <b>{fmt(k, s.value)}</b>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ),
            )}
            <div className="fg-sgroup">
              <h4>
                Damage multipliers{' '}
                <small>
                  ×{round2(product)} of ×{MORE_CAP} cap
                </small>
              </h4>
              {agg.more.length === 0 ? (
                <p className="fg-dim">None. Only the best source of each kind counts.</p>
              ) : (
                <ul className="fg-plain fg-more">
                  {(Object.keys(MORE_CLASS_CAP) as (keyof typeof MORE_CLASS_CAP)[]).flatMap((cls) =>
                    more
                      .filter((e) => e.cls === cls)
                      .map((e, i) => (
                        <li key={cls + i} className={e.beaten ? 'beaten' : undefined}>
                          <b>
                            {CLASS_LABEL[cls]} (up to {MORE_CLASS_CAP[cls]}%):
                          </b>{' '}
                          {e.value > 0 ? '+' : ''}
                          {e.value}% {e.source}
                          {e.beaten && <em> (beaten)</em>}
                        </li>
                      )),
                  )}
                  {waiting.map((e, i) => (
                    <li key={'w' + i} className="fg-dim">
                      <b>{CLASS_LABEL[e.cls]}:</b> {e.value > 0 ? '+' : ''}
                      {e.value}% {e.source} ({e.when ? COND_LABEL[e.when] : 'its own skill only'})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="fg-sgroup">
              <h4>Conditional</h4>
              {conds.length === 0 ? <p className="fg-dim">None.</p> : <ul className="fg-plain">{conds.map((c) => <li key={c.when}><b>{cap(COND_LABEL[c.when])}:</b> {c.text}</li>)}</ul>}
            </div>
            <div className="fg-sgroup">
              <h4>Effects</h4>
              {agg.procs.length === 0 ? <p className="fg-dim">None.</p> : <ul className="fg-plain">{agg.procs.map((p) => <li key={p.key}><b>{p.name}.</b> {procText(p.proc)}</li>)}</ul>}
            </div>
            <div className="fg-sgroup">
              <h4>Glyph words <small>{agg.words.length} / {GLYPH_WORD_MAX} active</small></h4>
              {agg.words.length === 0 && <p className="fg-dim">None. Socket one rite and one invocation in the same item.</p>}
              <ul className="fg-plain">{agg.words.map((w) => <li key={w.key}><b>{slotName(w.slot)}.</b> {wordText(w, w.slot)}</li>)}</ul>
              {wordsSocketed > GLYPH_WORD_MAX && (
                <p className="fg-warn">
                  {wordsSocketed} words are socketed; only {GLYPH_WORD_MAX} are active (the first by slot order). Take one out to choose which.
                </p>
              )}
            </div>
            <div className="fg-sgroup">
              <h4>Set bonuses</h4>
              {sets.length === 0 && <p className="fg-dim">None worn.</p>}
              {sets.map(({ set, n }) => (
                <div key={set.id} className="fg-setrow">
                  <b>{set.name} ({n}/{set.allowedBases.length})</b>
                  {([[2, set.twoPiece], [3, set.threePiece], [5, set.fivePiece ?? []]] as const)
                    .filter(([, mods]) => mods.length)
                    .map(([p, mods]) => (
                      <div key={p} className={n >= p ? 'fg-lit' : 'fg-dim'}>({p}) {mods.map(modText).join(', ')}</div>
                    ))}
                  {set.capstone?.length ? <div className={n >= set.allowedBases.length ? 'fg-lit' : 'fg-dim'}>(Full set) {set.capstone.map(procText).join(' ')}</div> : null}
                </div>
              ))}
            </div>
          </section>

          <section className="fg-col" aria-labelledby="fg-mats">
            <h3 id="fg-mats">Materials</h3>
            <ul className="fg-mats">
              {MATERIALS.map((m) => {
                const n = j.inventory[m.id] ?? 0
                return (
                  <li key={m.id} className={n ? '' : 'fg-dim'}>
                    <StackIcon id={m.id} size={28} />
                    <span>{m.name}</span>
                    <b>{n}</b>
                  </li>
                )
              })}
            </ul>
            <h4>Gems <small>grade 1 to 5</small></h4>
            <ul className="fg-gemsum">
              {GEM_KINDS.map((k) => (
                <li key={k}>
                  <span>{KIND_NAME[k]}</span>
                  <b>{[1, 2, 3, 4, 5].map((g) => gemCount(k, g)).join(' · ')}</b>
                </li>
              ))}
            </ul>
            <ul className="fg-gemsum">
              <li><span>Rites</span><b>{sum(RITES)}</b></li>
              <li><span>Invocations</span><b>{sum(INVOCATIONS)}</b></li>
            </ul>
            <h4>Collection</h4>
            <ul className="fg-gemsum">
              <li><span>Manuals known</span><b>{manuals} / {TEMPER_MANUALS.length}</b></li>
              <li><span>Aspects in the codex</span><b>{codex} / {ASPECTS.length}</b></li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
