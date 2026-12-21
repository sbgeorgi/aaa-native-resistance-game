'use client'
// The Armory bench (0.19): sockets and gems, aspects and the codex, tempering, masterwork; 0.24 currency, imbue and the Ember Brand.
import { Anvil, Lock, Plus, X } from 'lucide-react'
import { useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  AFFIX_FAMILY_BY_ID,
  ASPECTS,
  ASPECT_BY_ID,
  ASPECT_CATEGORIES,
  ASPECT_SLOTS,
  BASE_BY_ID,
  BRAND_ODDS,
  CRAFT_LIMIT,
  ORBS,
  OVERFLOW_MULT,
  UNIQUE_BY_ID,
  applyOrb,
  brandItem,
  enchantCandidates,
  enchantPick,
  enchantReveal,
  familyText,
  focusAffix,
  itemMods,
  polishAffix,
  sealAffix,
  type AffixFamilyId,
  type BrandOutcome,
  type OrbId,
  EXTRACT_ESSENCE,
  GEM_BY_ID,
  GEM_COMBINE_COUNT,
  GEM_KINDS,
  GEM_MAX_GRADE,
  INVOCATION_BY_ID,
  MANUAL_BY_ID,
  MATERIALS,
  MW_COST,
  MW_MAX_RANK,
  RARITY_COLORS,
  RITE_BY_ID,
  SLOTS,
  TEMPER_CHARGES,
  TEMPER_MANUALS,
  TEMPER_MAX,
  TEMPER_RARITIES,
  addSocket,
  combineGems,
  extractAspect,
  glyphWord,
  imprintAspect,
  imprintCost,
  learnManual,
  masterwork,
  modText,
  mwMult,
  mwResetCost,
  resetMasterwork,
  socketCap,
  socketInto,
  socketKind,
  temperCost,
  temperItem,
  unsocket,
  unsocketCost,
  type ForgeJourney,
  type GemKind,
  type ItemInstance,
  type Ok,
  type Slot,
} from '@/game/items'
import { MW_CRIT_PCT, MW_RANK_PCT } from '@/game/items/stats'
import type { AffixTag } from '@/game/items/types'
import { ANCESTRAL_MIN_ILVL } from '@/game/progression'
import { ItemIcon, StackIcon } from './ItemIcon'
import { ItemTooltipCard, accent, aspectEffect, brandText, cap, itemName, poolText, slotName, socketEffect, socketName, wordText } from './ItemTooltipCard'
import { ForgeHistory, type HistoryEntry } from './forge/History'
import './overlay.css'
import './forge.css'
import './forge-b.css'

export type ForgeTab = 'sockets' | 'aspects' | 'temper' | 'masterwork' | 'gems' | 'currency' | 'imbue' | 'brand'
const TABS: readonly { id: ForgeTab; label: string }[] = [
  { id: 'sockets', label: 'Sockets' },
  { id: 'gems', label: 'Gems' },
  { id: 'aspects', label: 'Aspects' },
  { id: 'temper', label: 'Temper' },
  { id: 'masterwork', label: 'Masterwork' },
  { id: 'currency', label: 'Currency' },
  { id: 'imbue', label: 'Imbue' },
  { id: 'brand', label: 'Brand' },
]
export const KIND_NAME: Record<GemKind, string> = { jade: 'Jade', pearl: 'Pearl', amber: 'Amber', obsidian: 'Obsidian', coral: 'Coral', larimar: 'Larimar', guanin: 'Guanín' }
const MAT_NAME: Record<string, string> = { gold: 'Guanín', ...Object.fromEntries(MATERIALS.map((m) => [m.id, m.name])) }
const round2 = (x: number) => Math.round(x * 100) / 100

// ---------- costs: always owned / needed, red when short ----------
export type Cost = { gold?: number; mats?: Record<string, number> }
const owned = (j: ForgeJourney, id: string) => (id === 'gold' ? j.gold : (j.inventory[id] ?? 0))
const costEntries = (cost: Cost): [string, number][] => [...(cost.gold ? ([['gold', cost.gold]] as [string, number][]) : []), ...Object.entries(cost.mats ?? {})]
const lacks = (j: ForgeJourney, cost: Cost) => costEntries(cost).some(([id, n]) => owned(j, id) < n)
export function CostLine({ j, cost }: { j: ForgeJourney; cost: Cost }) {
  return (
    <span className="fg-cost">
      {costEntries(cost).map(([id, n]) => (
        <span key={id} className={(owned(j, id) < n ? 'short' : '') + (id === 'gold' ? ' gold' : '')}>
          {MAT_NAME[id] ?? id} <span className="fg-own">{owned(j, id)} / </span>
          {n}
        </span>
      ))}
    </span>
  )
}
// A button with its cost (or the reason it is unavailable) written under the label, so it reads on touch and keyboard.
export function Act({ j, label, name, cost, why, onClick, quiet }: { j: ForgeJourney; label: string; name?: string; cost?: Cost; why?: string; onClick: () => void; quiet?: boolean }) {
  const blocked = !!why || (!!cost && lacks(j, cost))
  return (
    <button type="button" className={(quiet ? 'secondary' : 'primary') + ' fg-act'} disabled={blocked} aria-label={name} onClick={onClick}>
      <span className="btn-two">
        <span>{label}</span>
        {(why || cost) && <small>{why ?? (cost ? <CostLine j={j} cost={cost} /> : null)}</small>}
      </span>
    </button>
  )
}

type Flash = { id: number; uid: string; rows: number[]; before: number[] }
type Ctx = {
  j: ForgeJourney
  item: ItemInstance
  at: Slot
  worn: boolean
  run: (r: Ok, ok?: string, cost?: Cost, odds?: string) => boolean
  fresh: () => ItemInstance | undefined
  setFlash: (f: Flash) => void
  flash?: Flash
}
// Every rolled number of an item after masterwork: affixes, then tempers (the order the tooltip flashes).
const mwValues = (it: ItemInstance) => [
  ...it.affixes.map((a, i) => round2(a.value * mwMult(it, i))),
  ...(it.tempers ?? []).map((t, i) => round2(t.value * mwMult(it, it.affixes.length + i))),
]

// ---------- sockets ----------
function SocketsTab({ c }: { c: Ctx }) {
  const { j, item, at, run } = c
  const [sel, setSel] = useState<number | null>(null)
  const sockets = item.sockets ?? []
  const max = socketCap(item)
  const idx = sockets.length ? (sel !== null && sel < sockets.length ? sel : Math.max(0, sockets.findIndex((s) => !s))) : -1
  const here = idx >= 0 ? sockets[idx] : null
  const word = glyphWord(item)
  const kindOrder = (id: string) => (GEM_BY_ID[id] ? GEM_KINDS.indexOf(GEM_BY_ID[id].kind) * 10 + (6 - GEM_BY_ID[id].grade) : RITE_BY_ID[id] ? 100 : 200)
  const stock = Object.entries(j.inventory)
    .filter(([id, n]) => n > 0 && (GEM_BY_ID[id] || RITE_BY_ID[id] || INVOCATION_BY_ID[id]))
    .sort((a, b) => kindOrder(a[0]) - kindOrder(b[0]))
  const why = (id: string) => {
    const g = GEM_BY_ID[id]
    if (g && j.level < g.reqLevel) return `Needs level ${g.reqLevel}`
    if (RITE_BY_ID[id] && sockets.some((s) => s && RITE_BY_ID[s])) return 'This item holds a rite'
    if (INVOCATION_BY_ID[id] && sockets.some((s) => s && INVOCATION_BY_ID[s])) return 'This item holds an invocation'
    return ''
  }
  if (max === 0 && sockets.length === 0) return <p className="fg-hint">A {slotName(at).toLowerCase()} cannot hold sockets.</p>
  return (
    <div className="fg-tab">
      <div className="fg-wells" role="group" aria-label="Sockets">
        {sockets.map((id, i) => (
          <button
            key={i}
            type="button"
            className={'fg-well' + (id ? ' on' : '') + (i === idx ? ' sel' : '')}
            aria-pressed={i === idx}
            aria-label={`Socket ${i + 1}: ${id ? socketName(id) : 'empty'}`}
            onClick={() => setSel(i)}
          >
            {id ? <StackIcon id={id} size={44} /> : <Plus size={22} aria-hidden />}
          </button>
        ))}
        {Array.from({ length: Math.max(0, max - sockets.length) }, (_, i) => (
          <span key={'x' + i} className="fg-well locked" aria-label="Socket not yet added" />
        ))}
      </div>
      <div className="fg-addrow">
        <span>
          Sockets <b>{sockets.length}</b> / {max}
        </span>
        <Act
          j={j}
          label="Add socket"
          quiet
          cost={{ mats: { prism: 1 } }}
          why={sockets.length >= max ? 'At the cap' : undefined}
          onClick={() => run(addSocket(j, item.uid), 'Socket added', { mats: { prism: 1 } })}
        />
      </div>
      {here ? (
        <div className="fg-detail">
          <div className="fg-dh">{socketName(here)}</div>
          <div className="fg-dl">{accent(socketEffect(here, at))}</div>
          <Act j={j} label="Remove" quiet cost={{ gold: unsocketCost(j.level) }} onClick={() => run(unsocket(j, item.uid, idx), `${socketName(here)} returned to the pack`, { gold: unsocketCost(j.level) })} />
        </div>
      ) : idx >= 0 ? (
        <div className="fg-detail">
          <div className="fg-dh">Socket {idx + 1}: choose what to set</div>
          {stock.length === 0 && <p className="fg-hint">No gems or glyphs in the pack.</p>}
          <ul className="fg-opts">
            {stock.map(([id, n]) => {
              const w = why(id)
              return (
                <li key={id}>
                  <button type="button" className="fg-opt" disabled={!!w} onClick={() => run(socketInto(j, item.uid, idx, id), `${socketName(id)} set`)}>
                    <StackIcon id={id} size={34} />
                    <span className="fg-opt-t">
                      <b>{socketName(id)}</b> <i>×{n}</i>
                      <small>{w ? <em className="short">{w}</em> : accent(socketEffect(id, at))}</small>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      {(max >= 2 || sockets.length >= 2) && (
        <p className="fg-hint">
          Glyph words: an item that holds one rite and one invocation spells a word. The rite earns Offering when its event happens; the invocation spends it. At most 2 words are
          active across your gear.
          {word && <span className="fg-live"> This item spells: {accent(wordText(word, at))}</span>}
        </p>
      )}
    </div>
  )
}

// ---------- gems ----------
function GemsTab({ c }: { c: Ctx }) {
  const { j, at, run } = c
  const [sel, setSel] = useState('')
  const kind = socketKind(at)
  const first = GEM_KINDS.flatMap((k) => [1, 2, 3, 4, 5].map((g) => `gem_${k}_${g}`)).find((id) => (j.inventory[id] ?? 0) > 0) ?? 'gem_jade_1'
  const pick = GEM_BY_ID[sel] ?? GEM_BY_ID[first]
  const KIND_LABEL = { weapon: 'Weapon', armor: 'Armour', jewelry: 'Jewellery' } as const
  return (
    <div className="fg-tab">
      <p className="fg-hint">
        Combine {GEM_COMBINE_COUNT} gems of one kind and grade into 1 of the next grade. A gem’s effect depends on where it sits.
      </p>
      {pick && (
        <div className="fg-detail">
          <div className="fg-dh">
            {pick.name} <small>requires level {pick.reqLevel}</small>
          </div>
          {(['weapon', 'armor', 'jewelry'] as const).map((k) => (
            <div key={k} className={'fg-dl' + (k === kind ? ' here' : ' fg-dim')}>
              {KIND_LABEL[k]}: {accent(modText(pick[k]))}
            </div>
          ))}
        </div>
      )}
      <div className="fg-gems">
        {GEM_KINDS.map((k) => (
          <div key={k} className="fg-gemrow">
            <div className="fg-gemkind">{KIND_NAME[k]}</div>
            {[1, 2, 3, 4, 5].map((g) => {
              const id = `gem_${k}_${g}`
              const n = j.inventory[id] ?? 0
              return (
                <div key={g} className="fg-gcell">
                  <button type="button" className={'fg-gem' + (pick?.id === id ? ' sel' : '') + (n ? '' : ' none')} aria-pressed={pick?.id === id} aria-label={`${GEM_BY_ID[id]?.name ?? id}, ${n} owned`} onClick={() => setSel(id)}>
                    <StackIcon id={id} size={34} />
                    <span>×{n}</span>
                  </button>
                  {g < GEM_MAX_GRADE ? (
                    <button type="button" className="secondary fg-mini" title={`${GEM_COMBINE_COUNT} → 1`} disabled={n < GEM_COMBINE_COUNT} onClick={() => run(combineGems(j, id), `${GEM_BY_ID[`gem_${k}_${g + 1}`]?.name ?? 'Gem'} made`)}>
                      Combine
                    </button>
                  ) : (
                    <span className="fg-top-grade">top</span>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------- aspects ----------
function AspectsTab({ c }: { c: Ctx }) {
  const { j, item, at, worn, run } = c
  const [confirm, setConfirm] = useState(false)
  const codex = j.codex ?? {}
  const known = ASPECTS.filter((a) => codex[a.id] !== undefined)
  const cost = imprintCost(item)
  const cost2: Cost = { gold: cost.gold, mats: { essence: cost.essence } }
  const here = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined
  const rarityOk = item.rarity === 'rare' || item.rarity === 'legendary'
  const extractWhy = item.rarity !== 'legendary' || !item.aspect ? 'Legendary items only' : worn ? 'Take it off first' : undefined
  return (
    <div className="fg-tab">
      <div className="fg-detail">
        <div className="fg-dh">{here ? here.name : 'No aspect on this item'}</div>
        {here && item.aspect && aspectEffect(here, item.aspect.roll, at).lines.map((l, i) => <div key={i} className="fg-dl">{accent(l)}</div>)}
        <div className="fg-dl fg-dim">
          Imprint cost: <CostLine j={j} cost={cost2} />
        </div>
        {item.rarity === 'legendary' && (
          <div className="fg-extract">
            {confirm ? (
              <>
                <span className="fg-warn">Destroys this item. Its aspect and roll go to the codex (+{EXTRACT_ESSENCE} Reef Essence).</span>
                <Act j={j} label="Confirm extract" why={extractWhy} onClick={() => { setConfirm(false); run(extractAspect(j, item.uid), 'Aspect stored in the codex') }} />
                <button type="button" className="secondary fg-mini" onClick={() => setConfirm(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <Act j={j} label="Extract aspect" quiet why={extractWhy} onClick={() => setConfirm(true)} />
            )}
          </div>
        )}
      </div>
      <div className="fg-codexhead">
        Codex <b>{known.length}</b> / {ASPECTS.length} found
      </div>
      {ASPECT_CATEGORIES.map((cat) => {
        const all = ASPECTS.filter((a) => a.category === cat)
        const got = all.filter((a) => codex[a.id] !== undefined)
        const fits = ASPECT_SLOTS[cat].includes(at)
        return (
          <section key={cat} className="fg-cat">
            <h4>
              {cap(cat)} <small>{got.length} / {all.length} · {ASPECT_SLOTS[cat].filter((s) => s !== 'ring2').map(slotName).join(', ')}</small>
            </h4>
            {all.map((a) => {
              const roll = codex[a.id]
              if (roll === undefined)
                return (
                  <div key={a.id} className="fg-asp unknown" aria-label={`Unknown ${cat} aspect`}>
                    <b>???</b>
                    <span>{cap(cat)} aspect</span>
                  </div>
                )
              const fx = aspectEffect(a, roll, fits ? at : ASPECT_SLOTS[cat][0])
              const why = item.locked ? 'Locked' : !rarityOk ? 'Rare or legendary only' : !fits ? `Not for ${slotName(at).toLowerCase()}` : undefined
              return (
                <div key={a.id} className={'fg-asp' + (item.aspect?.id === a.id ? ' on' : '')}>
                  <div className="fg-asp-t">
                    <b>{a.name}</b> <span className="fg-tag">roll {Math.round(roll * 100)}%</span>
                    <span className="b-meter fg-roll" aria-hidden style={{ '--v': roll } as CSSProperties}>
                      <i />
                    </span>
                    {fx.lines.map((l, i) => <div key={i}>{accent(l)}</div>)}
                  </div>
                  <button type="button" className="secondary fg-mini" disabled={!!why || lacks(j, cost2)} title={why} onClick={() => run(imprintAspect(j, item.uid, a.id), `${a.name} imprinted`, cost2)}>
                    {why ?? 'Imprint'}
                  </button>
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}

// ---------- tempering ----------
function TemperTab({ c }: { c: Ctx }) {
  const { j, item, at, run } = c
  const [man, setMan] = useState('')
  const known = (j.manuals ?? []).map((id) => MANUAL_BY_ID[id]).filter(Boolean)
  const unread = TEMPER_MANUALS.filter((m) => (j.inventory[m.id] ?? 0) > 0 && !(j.manuals ?? []).includes(m.id))
  const fitting = known.filter((m) => m.slots.includes(at))
  const pick = known.find((m) => m.id === man && m.slots.includes(at)) ?? fitting[0]
  const tempers = item.tempers ?? []
  const left = item.temperLeft ?? TEMPER_CHARGES
  const same = pick ? tempers.findIndex((t) => MANUAL_BY_ID[t.manual]?.category === pick.category) : -1
  const why = !TEMPER_RARITIES.includes(item.rarity)
    ? 'Rare or better only'
    : left < 1
      ? 'No charges left'
      : !pick
        ? 'Pick a manual'
        : same < 0 && tempers.length >= TEMPER_MAX
          ? 'Two tempers held: use a held category'
          : undefined
  return (
    <div className="fg-tab">
      <div className="fg-detail">
        <div className="fg-dh">
          Charges{' '}
          <span className="fg-pips" role="img" aria-label={`${left} of ${TEMPER_CHARGES} charges left`}>
            {Array.from({ length: TEMPER_CHARGES }, (_, i) => (
              <i key={i} className={i < left ? 'on' : ''} />
            ))}
          </span>
        </div>
        {tempers.length === 0 && <div className="fg-dl fg-dim">No tempers yet. At most {TEMPER_MAX}, from different categories; a manual of a held category rerolls that temper.</div>}
        {tempers.map((t, i) => {
          const m = MANUAL_BY_ID[t.manual]
          const e = m?.pool[t.index]
          return (
            <div key={i} className="fg-dl">
              <Anvil size={13} className="fg-anvil" aria-hidden /> {e ? accent(modText({ stat: e.stat, value: round2(t.value * mwMult(item, item.affixes.length + i)), ...(e.when ? { when: e.when } : {}) })) : t.manual}{' '}
              <span className="fg-tag">{m?.name} · {m ? cap(m.category) : ''}</span>
            </div>
          )
        })}
      </div>
      {unread.length > 0 && (
        <div className="fg-detail">
          <div className="fg-dh">Manuals in the pack</div>
          {unread.map((m) => (
            <div key={m.id} className="fg-learn">
              <span>{m.name} <span className="fg-tag">{cap(m.category)}</span></span>
              <button type="button" className="secondary fg-mini" onClick={() => run(learnManual(j, m.id), `Learned ${m.name}`)}>
                Learn
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="fg-manuals" role="group" aria-label="Known manuals">
        {known.length === 0 && <p className="fg-hint">No manuals learned. Find manuals in the field and learn them here.</p>}
        {known.map((m) => {
          const fit = m.slots.includes(at)
          return (
            <button key={m.id} type="button" className={'fg-man' + (pick?.id === m.id ? ' sel' : '')} aria-pressed={pick?.id === m.id} disabled={!fit} onClick={() => setMan(m.id)}>
              <b>{m.name}</b>
              <small>{fit ? cap(m.category) : `Does not fit ${slotName(at).toLowerCase()}`}</small>
            </button>
          )
        })}
      </div>
      {pick && (
        <div className="fg-detail">
          <div className="fg-dh">{pick.name}: one of these rolls</div>
          {pick.pool.map((e, i) => (
            <div key={i} className="fg-dl">{accent(poolText(e))}</div>
          ))}
          {same >= 0 && <div className="fg-dl fg-dim">Rerolls its {cap(pick.category)} temper.</div>}
        </div>
      )}
      <Act j={j} label={same >= 0 ? 'Reroll temper' : 'Temper'} cost={{ gold: temperCost(item), mats: { whetstone: 1 } }} why={why} onClick={() => {
        if (!pick) return
        const paid = { gold: temperCost(item), mats: { whetstone: 1 } } // priced before the item changes
        run(temperItem(j, item.uid, pick.id, Math.random), `${pick.name} tempered`, paid)
      }} />
    </div>
  )
}

// ---------- masterwork ----------
function MasterworkTab({ c }: { c: Ctx }) {
  const { j, item, run, fresh, setFlash, flash } = c
  const [confirm, setConfirm] = useState(false)
  const rank = item.mw?.rank ?? 0
  const crits = item.mw?.crits ?? []
  const rolled = item.affixes.length + (item.tempers?.length ?? 0)
  const next = MW_COST[rank]
  const values = mwValues(item)
  const lines = [
    // familyText also words the tenet affixes, which have no stat of their own
    ...item.affixes.map((a, i) => ({ text: AFFIX_FAMILY_BY_ID[a.family] ? familyText(AFFIX_FAMILY_BY_ID[a.family], values[i]) : a.family, i })),
    ...(item.tempers ?? []).map((t, k) => {
      const e = MANUAL_BY_ID[t.manual]?.pool[t.index],
        i = item.affixes.length + k
      return { text: e ? modText({ stat: e.stat, value: values[i], ...(e.when ? { when: e.when } : {}) }) : t.manual, i }
    }),
  ]
  const upgrade = () => {
    const before = mwValues(item)
    if (!run(masterwork(j, item.uid, Math.random), `Masterwork rank ${rank + 1}`, next ? { gold: next.gold, mats: next.mats as Record<string, number> } : undefined)) return
    const f = fresh()
    if (f) {
      const after = mwValues(f)
      setFlash({ id: Date.now(), uid: item.uid, rows: after.flatMap((v, i) => (v !== before[i] ? [i] : [])), before })
    }
  }
  return (
    <div className="fg-tab">
      <ol className="fg-track" aria-label={`Masterwork rank ${rank} of ${MW_MAX_RANK}`}>
        {Array.from({ length: MW_MAX_RANK }, (_, i) => {
          const n = i + 1
          const crit = n % 4 === 0
          return (
            <li key={n} className={(n <= rank ? 'done ' : n === rank + 1 ? 'next ' : '') + (crit ? 'crit' : '')} aria-current={n === rank + 1 ? 'step' : undefined}>
              <span>{n}</span>
              {crit && <small>+{MW_CRIT_PCT}%</small>}
            </li>
          )
        })}
      </ol>
      <p className="fg-hint">
        Each rank adds +{MW_RANK_PCT}% to every rolled affix and temper (now +{rank * MW_RANK_PCT}%). Ranks 4, 8 and 12 also boost one random affix by a further {MW_CRIT_PCT}%.
      </p>
      <div className="fg-detail">
        <div className="fg-dh">Rolled values</div>
        {lines.length === 0 && <div className="fg-dl fg-dim">This item has no rolled affix.</div>}
        {lines.map((l) => {
          const changed = flash?.uid === item.uid && flash.rows.includes(l.i)
          return (
            <div key={`${l.i}-${changed ? flash?.id : 0}`} className={'fg-dl fg-mwrow' + (changed ? ' fgt-flash' : '') + (crits.includes(l.i) ? ' crit' : '')}>
              {accent(l.text)}
              {changed && flash && <span className="fg-from"> was {flash.before[l.i]}</span>}
              {crits.includes(l.i) && <span className="fg-tag"> MW +{MW_CRIT_PCT * crits.filter((x) => x === l.i).length}%</span>}
            </div>
          )
        })}
      </div>
      <div className="fg-actions">
        <Act
          j={j}
          label={rank >= MW_MAX_RANK ? 'Top rank' : `Upgrade to rank ${rank + 1}`}
          cost={next && rank < MW_MAX_RANK ? { gold: next.gold, mats: next.mats as Record<string, number> } : undefined}
          why={rank >= MW_MAX_RANK ? 'At the top rank' : rolled === 0 ? 'No rolled affix to improve' : undefined}
          onClick={upgrade}
        />
        {confirm ? (
          <>
            <Act j={j} label="Confirm reset" quiet cost={{ gold: mwResetCost(item) }} onClick={() => { setConfirm(false); const paid = { gold: mwResetCost(item) }; run(resetMasterwork(j, item.uid), 'Masterwork cleared', paid) }} />
            <button type="button" className="secondary fg-mini" onClick={() => setConfirm(false)}>
              Keep it
            </button>
          </>
        ) : (
          <Act j={j} label="Reset masterwork" quiet cost={{ gold: mwResetCost(item) }} why={rank === 0 ? 'No ranks to clear' : undefined} onClick={() => setConfirm(true)} />
        )}
      </div>
    </div>
  )
}
// ---------- currency, imbue, brand ----------
const STOCK = 9999
const PURSE = 1_000_000_000
// Eligibility and price come from the real craft, run on a rich copy of the journey: no rule is written twice here.
function quote(j: ForgeJourney, item: ItemInstance, act: (copy: ForgeJourney) => Ok): { why?: string; cost?: Cost } {
  if (item.locked) return { why: 'Locked' }
  const copy = structuredClone(j)
  copy.gold = PURSE
  for (const m of MATERIALS) copy.inventory[m.id] = STOCK
  const r = act(copy)
  if (!r.ok) return { why: cap(r.reason) }
  const spent = MATERIALS.flatMap((m) => (copy.inventory[m.id] < STOCK ? [[m.id, STOCK - copy.inventory[m.id]] as const] : []))
  return { cost: { gold: PURSE - copy.gold, mats: Object.fromEntries(spent) } }
}

const affixLine = (item: ItemInstance, family: AffixFamilyId, value: number) => {
  const fam = AFFIX_FAMILY_BY_ID[family]
  const i = item.affixes.findIndex((a) => a.family === family)
  return fam ? familyText(fam, round2(value * (i >= 0 ? mwMult(item, i) : 1))) : family
}
// Everything a craft can change, one line each, for the before and after of the last action.
const craftLines = (it: ItemInstance, at: Slot) => [
  `Rarity: ${RARITY_COLORS[it.rarity].label}`,
  ...it.affixes.map((a) => affixLine(it, a.family, a.value)),
  ...(it.uniqueId ? itemMods(it, at).filter((m) => m.label === UNIQUE_BY_ID[it.uniqueId!]?.name).map(modText) : []),
  ...(it.bq !== undefined ? [`Base quality ${Math.round(it.bq * 100)}%`] : []),
  ...(it.brand ? [brandText(it.brand)] : []),
]
type Delta = { lost: string[]; gained: string[] }
function useCraft(c: Ctx) {
  const [delta, setDelta] = useState<Delta | null>(null)
  const craft = (act: () => Ok, ok: string, cost?: Cost, odds?: string) => {
    const before = craftLines(c.item, c.at)
    if (!c.run(act(), ok, cost, odds)) return
    const item = c.fresh()
    if (!item) return
    const after = craftLines(item, c.at)
    setDelta({ lost: before.filter((l) => !after.includes(l)), gained: after.filter((l) => !before.includes(l)) })
  }
  return { delta, craft }
}
function CraftDelta({ delta }: { delta: Delta | null }) {
  if (!delta) return null
  return (
    <div className="fg-detail fg-delta" role="status">
      <div className="fg-dh">Last change</div>
      {delta.lost.map((l, i) => (
        <div key={'l' + i} className="fg-dl lost">
          <s>{l}</s>
        </div>
      ))}
      {delta.gained.map((l, i) => (
        <div key={'g' + i} className="fg-dl gain">
          + {l}
        </div>
      ))}
      {!delta.lost.length && !delta.gained.length && <div className="fg-dl fg-dim">No line changed.</div>}
    </div>
  )
}

const ORB_TEXT: Record<OrbId, readonly [string, string]> = {
  orb_transmute: ['Adds one affix and makes the item Magic', 'Normal items'],
  orb_augment: ['Adds a second affix', 'Magic items with 1 affix'],
  orb_alchemy: ['Fills the item with affixes and makes it Rare', 'Normal items'],
  orb_regal: ['Makes the item Rare and adds one affix', 'Magic items'],
  orb_exalt: ['Adds one affix', 'Rare items with a free slot'],
  orb_chaos: ['Replaces one random unsealed affix; it can come out worse', 'Rare items'],
  orb_annul: ['Removes one random unsealed affix', 'Rare or Magic items'],
  orb_scour: ['Removes every affix', 'Magic or Rare items'],
  orb_ancestral: ['Rebuilds the item as Ancestral with a Greater affix', `Rare items of level ${ANCESTRAL_MIN_ILVL}+`],
  orb_divine: ['Rerolls values inside their tiers; any of them can drop', 'Magic or better items'],
}
function CurrencyTab({ c }: { c: Ctx }) {
  const { j, item } = c
  const { delta, craft } = useCraft(c)
  const [confirm, setConfirm] = useState<OrbId | null>(null)
  return (
    <div className="fg-tab">
      <CraftDelta delta={delta} />
      <ul className="fg-orbs">
        {ORBS.map((o) => {
          const q = quote(j, item, (copy) => applyOrb(copy, item.uid, o.id))
          const [effect, applies] = ORB_TEXT[o.id]
          return (
            <li key={o.id}>
              <StackIcon id={o.id} size={32} />
              <span className="fg-orb-t">
                <b>{o.name}</b> <i>×{j.inventory[o.id] ?? 0}</i>
                <small>
                  {effect}. {applies}.
                </small>
              </span>
              <Act
                j={j}
                label={confirm === o.id ? 'Confirm' : 'Apply'}
                name={`${confirm === o.id ? 'Confirm' : 'Apply'} ${o.name}${q.why ? `: ${q.why}` : ''}`}
                quiet
                cost={q.cost}
                why={q.why}
                onClick={() => {
                  // these two throw the old affixes away: ask once
                  if ((o.id === 'orb_scour' || o.id === 'orb_ancestral') && confirm !== o.id) return setConfirm(o.id)
                  setConfirm(null)
                  craft(() => applyOrb(j, item.uid, o.id), `${o.name} applied`, q.cost)
                }}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const FOCUS_TAGS: readonly (readonly [AffixTag, string])[] = [
  ['off', 'Offence'],
  ['def', 'Defence'],
  ['spd', 'Speed'],
  ['res', 'Resource'],
  ['atr', 'Attribute'],
  ['ten', 'Tenet'],
]
function ImbueTab({ c }: { c: Ctx }) {
  const { j, item } = c
  const { delta, craft } = useCraft(c)
  const [fam, setFam] = useState('')
  const [tag, setTag] = useState<AffixTag>('off')
  const pick = item.affixes.find((a) => a.family === fam) ?? item.affixes[0]
  const pend = item.cx?.pend
  const offers = pend ? enchantCandidates(item, pend, j.weapon).slice(0, 3) : []
  const sealed = !!pick && item.sealed === pick.family
  const pickText = pick ? affixLine(item, pick.family, pick.value) : ''
  const none = { why: 'No affix on this item', cost: undefined }
  const polish = pick ? quote(j, item, (x) => polishAffix(x, item.uid, pick.family)) : none
  const enchant = pick ? quote(j, item, (x) => enchantReveal(x, item.uid, pick.family)) : none
  const seal = pick ? quote(j, item, (x) => sealAffix(x, item.uid, sealed ? null : pick.family)) : none
  const focus = quote(j, item, (x) => focusAffix(x, item.uid, tag))
  const left = (used: number | undefined, max: number) => `${max - (used ?? 0)} of ${max} left`
  return (
    <div className="fg-tab">
      <CraftDelta delta={delta} />
      {pend && (
        <div className="fg-detail">
          <div className="fg-dh">Enchant: take one of three, or keep the old line</div>
          {offers.map((a, i) => (
            <button key={i} type="button" className="fg-opt" onClick={() => craft(() => enchantPick(j, item.uid, i as 0 | 1 | 2), 'Enchant taken')}>
              <span className="fg-opt-t">{accent(affixLine(item, a.family, a.value))}</span>
            </button>
          ))}
          <button type="button" className="fg-opt" onClick={() => craft(() => enchantPick(j, item.uid, 'keep'), 'Kept the old affix')}>
            <span className="fg-opt-t">Keep {affixLine(item, pend, item.affixes.find((a) => a.family === pend)?.value ?? 0)}</span>
          </button>
        </div>
      )}
      <div className="fg-detail">
        <div className="fg-dh">Affix to work on</div>
        {!item.affixes.length && <div className="fg-dl fg-dim">This item has no affix.</div>}
        {item.affixes.map((a) => (
          <button key={a.family} type="button" className={'fg-opt' + (pick?.family === a.family ? ' sel' : '')} aria-pressed={pick?.family === a.family} onClick={() => setFam(a.family)}>
            <span className="fg-opt-t">
              {accent(affixLine(item, a.family, a.value))}
              {item.sealed === a.family && <span className="fg-tag"> sealed</span>}
            </span>
          </button>
        ))}
      </div>
      <div className="fg-imbue">
        <div>
          <p className="fg-hint">Polish rerolls the value inside its tier and keeps the better one. {left(item.cx?.pol, CRAFT_LIMIT.pol)}.</p>
          <Act j={j} label="Polish" cost={polish.cost} why={polish.why} onClick={() => pick && craft(() => polishAffix(j, item.uid, pick.family), `Polished ${pickText}`, polish.cost)} />
        </div>
        <div>
          <p className="fg-hint">Enchant offers three affixes for this one. {left(item.cx?.enc, CRAFT_LIMIT.enc)}.</p>
          <Act j={j} label="Reveal offers" cost={enchant.cost} why={enchant.why} onClick={() => pick && craft(() => enchantReveal(j, item.uid, pick.family), 'Enchant offers revealed', enchant.cost, '1 of 3, or keep the old line')} />
        </div>
        <div>
          <p className="fg-hint">A sealed affix survives the orbs, Focus and Enchant. One per item.</p>
          <Act j={j} label={sealed ? 'Unseal' : 'Seal'} quiet cost={seal.cost} why={seal.why} onClick={() => pick && craft(() => sealAffix(j, item.uid, sealed ? null : pick.family), sealed ? 'Unsealed' : `Sealed ${pickText}`, seal.cost)} />
        </div>
        <div>
          <p className="fg-hint">Focus adds an affix of the chosen kind, or swaps another for it. {left(item.cx?.foc, CRAFT_LIMIT.foc)}.</p>
          <div className="fg-tags" role="group" aria-label="Focus kind">
            {FOCUS_TAGS.map(([id, label]) => (
              <button key={id} type="button" className="secondary fg-mini" aria-pressed={tag === id} onClick={() => setTag(id)}>
                {label}
              </button>
            ))}
          </div>
          <Act j={j} label="Focus" cost={focus.cost} why={focus.why} onClick={() => craft(() => focusAffix(j, item.uid, tag), 'Focused', focus.cost)} />
        </div>
      </div>
    </div>
  )
}

const BRAND_TEXT: Record<BrandOutcome, string> = {
  line: 'An Ember line joins the item',
  socket: 'One socket beyond the maximum',
  overflow: `Overflow: every affix value x${OVERFLOW_MULT}`,
  scar: 'Scar: one unsealed affix burns away',
  ash: 'Ash: nothing is gained',
}
const BRAND_LINE = BRAND_ODDS.map(([o, p]) => `${o} ${Math.round(p * 100)}%`).join(' · ')
function BrandTab({ c }: { c: Ctx }) {
  const { j, item } = c
  const { delta, craft } = useCraft(c)
  const [confirm, setConfirm] = useState(false)
  const q = quote(j, item, (x) => brandItem(x, item.uid))
  return (
    <div className="fg-tab">
      <CraftDelta delta={delta} />
      <div className="fg-detail">
        <div className="fg-dh">{item.brand ? brandText(item.brand) : 'Ember Brand'}</div>
        <p className="fg-warn">One roll, once. A branded item can never be crafted again.</p>
        <dl className="fg-odds" aria-label="Brand odds">
          {BRAND_ODDS.map(([o, p]) => (
            <div key={o}>
              <dt>{BRAND_TEXT[o]}</dt>
              <dd>{Math.round(p * 100)}%</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="fg-actions">
        <Act
          j={j}
          label={confirm ? 'Confirm: brand it for good' : 'Brand this item'}
          cost={q.cost}
          why={q.why}
          onClick={() => {
            if (!confirm) return setConfirm(true)
            setConfirm(false)
            craft(() => brandItem(j, item.uid), 'Ember Brand struck', q.cost, BRAND_LINE)
          }}
        />
        {confirm && (
          <button type="button" className="secondary fg-mini" onClick={() => setConfirm(false)}>
            Keep it
          </button>
        )}
      </div>
    </div>
  )
}

// Overlay behaviour shared with the stat sheet: focus the card on open, Escape closes (and is not passed on to the game).
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose // the host may pass a new function every render: read the latest, keep one listener and focus once
  })
  useEffect(() => {
    ref.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [])
  return ref
}

// ---------- the bench ----------
const costWords = (c: [string, number][]) => c.map(([id, n]) => `${n} ${MAT_NAME[id] ?? id}`).join(' · ')
const LOG_MAX = 40
let seq = 0 // row and message ids: a re-trigger key for the success sweep and a stable key for each history row
// j is the live journey; onChange is called after every successful mutation so the host re-renders and saves.
// Layout (mockup B): header line (title | tabs | Guanín | close), a satchel strip of the gear, then the operation of the open tab,
// the workpiece card and the craft history side by side (stacked on a phone), and one footer line of key hints.
export function ForgeBench({ j, uid, tab: tabProp, onChange, onClose }: { j: ForgeJourney; uid?: string; tab?: ForgeTab; onChange: () => void; onClose: () => void }) {
  const [pickUid, setPickUid] = useState<string | undefined>(undefined)
  const [tabPick, setTabPick] = useState<ForgeTab | undefined>(undefined)
  const [msg, setMsg] = useState<{ ok: boolean; text: string; n: number } | null>(null)
  const [flash, setFlash] = useState<Flash | undefined>(undefined)
  const [log, setLog] = useState<HistoryEntry[]>([])
  const [, bump] = useReducer((x: number) => x + 1, 0)
  const ref = useDialog(onClose)
  const tab = tabPick ?? tabProp ?? 'sockets'
  const wornItems = SLOTS.flatMap((s) => (j.equipped[s] ? [j.equipped[s] as ItemInstance] : []))
  const all = [...wornItems, ...j.stash]
  const cur = all.find((i) => i.uid === (pickUid ?? uid)) ?? all[0]
  const wornSlot = cur ? SLOTS.find((s) => j.equipped[s]?.uid === cur.uid) : undefined
  const at: Slot = wornSlot ?? (cur ? BASE_BY_ID[cur.baseId]?.slot : undefined) ?? 'weapon'

  const run = (r: Ok, ok?: string, cost?: Cost, odds?: string) => {
    const n = ++seq
    if (!r.ok) {
      setMsg({ ok: false, text: cap(r.reason) + '.', n })
      return false
    }
    setMsg(ok ? { ok: true, text: ok, n } : null)
    if (ok && cur) setLog((l) => [{ id: n, text: ok, item: itemName(cur), cost: cost ? costEntries(cost) : [], odds }, ...l].slice(0, LOG_MAX))
    bump()
    onChange()
    return true
  }
  const ctx: Ctx | null = cur
    ? { j, item: cur, at, worn: !!wornSlot, run, fresh: () => [...SLOTS.flatMap((s) => (j.equipped[s] ? [j.equipped[s] as ItemInstance] : [])), ...j.stash].find((i) => i.uid === cur.uid), setFlash, flash }
    : null
  const row = (it: ItemInstance, label: string): ReactNode => {
    const c = RARITY_COLORS[it.rarity]
    const sel = cur?.uid === it.uid
    return (
      <li key={it.uid}>
        <button
          type="button"
          title={itemName(it)}
          className={'fg-item' + (sel ? ' sel' : '')}
          aria-current={sel}
          onClick={() => { setPickUid(it.uid); setMsg(null); setFlash(undefined) }}
        >
          <span className={'fg-tile b-frame' + (sel ? ' on' : '')} data-rarity={it.rarity} style={{ '--rc': c.hex, '--rb': c.border, '--rbg': c.bg } as CSSProperties}>
            <ItemIcon item={it} size={40} />
          </span>
          <span className="fg-item-t">
            <b style={{ color: c.hex }}>{itemName(it)}</b>
            <small>{label}</small>
          </span>
          {it.locked && <Lock size={12} aria-label="Locked" />}
        </button>
      </li>
    )
  }
  return (
    <div className="fg-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fg-card" role="dialog" aria-modal="true" aria-labelledby="fg-bench-title" tabIndex={-1} ref={ref}>
        <header className="fg-top">
          <div className="fg-titlebox">
            <span className="fg-eyebrow">Armory</span>
            <h2 id="fg-bench-title">Crafting bench</h2>
          </div>
          {cur && ctx && (
            <div className="fg-tabs" role="tablist" aria-label="Bench">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" id={`fg-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="fg-panel" className={tab === t.id ? 'on' : ''} onClick={() => { setTabPick(t.id); setMsg(null) }}>
                  {t.label}
                </button>
              ))}
            </div>
          )}
          <span className="fg-gold">
            Guanín <b>{j.gold}</b>
          </span>
          <button type="button" className="fg-x" aria-label="Close the bench" onClick={onClose}>
            <X size={20} aria-hidden />
          </button>
        </header>
        <div className="fg-bench">
          <nav className="fg-list" aria-label="Gear to work on">
            {wornItems.length > 0 && <h3>Worn</h3>}
            <ul>{SLOTS.flatMap((s) => (j.equipped[s] ? [row(j.equipped[s] as ItemInstance, slotName(s) + (s.startsWith('ring') ? ' ' + s.slice(4) : ''))] : []))}</ul>
            {j.stash.length > 0 && <h3>Pack</h3>}
            <ul>{j.stash.map((it) => row(it, slotName(BASE_BY_ID[it.baseId]?.slot ?? 'weapon')))}</ul>
          </nav>
          {cur && ctx ? (
            <div className="fg-work">
              <div className="fg-tipcol b-corners">
                <div className="fg-tipin">
                  <ItemTooltipCard item={cur} j={j} equipped={!!wornSlot} slot={wornSlot ?? undefined} flash={flash?.uid === cur.uid ? flash : undefined} />
                </div>
              </div>
              <div className="fg-tabcol">
                {cur.locked && <p className="fg-note">This item is locked: the bench will not change it.</p>}
                {msg && (
                  <p key={msg.n} className={'fg-msg ' + (msg.ok ? 'good b-sweep' : 'bad')} role={msg.ok ? 'status' : 'alert'}>
                    {msg.text}
                  </p>
                )}
                <div id="fg-panel" role="tabpanel" aria-labelledby={`fg-tab-${tab}`} className="fg-panel">
                  {tab === 'sockets' && <SocketsTab key={cur.uid} c={ctx} />}
                  {tab === 'gems' && <GemsTab key={cur.uid} c={ctx} />}
                  {tab === 'aspects' && <AspectsTab key={cur.uid} c={ctx} />}
                  {tab === 'temper' && <TemperTab key={cur.uid} c={ctx} />}
                  {tab === 'masterwork' && <MasterworkTab key={cur.uid} c={ctx} />}
                  {tab === 'currency' && <CurrencyTab key={cur.uid} c={ctx} />}
                  {tab === 'imbue' && <ImbueTab key={cur.uid} c={ctx} />}
                  {tab === 'brand' && <BrandTab key={cur.uid} c={ctx} />}
                </div>
              </div>
              <ForgeHistory entries={log} fmt={costWords} />
            </div>
          ) : (
            <p className="fg-hint fg-empty">No gear to work on. Pick something up first.</p>
          )}
        </div>
        <footer className="fg-foot">
          <span>
            <kbd className="b-key">Esc</kbd> Close
          </span>
          <span>
            <kbd className="b-key">Tab</kbd> Next control
          </span>
          <span>
            <kbd className="b-key">Enter</kbd> Use
          </span>
          <span className="fg-legend">A cost in red: not enough yet</span>
        </footer>
      </div>
    </div>
  )
}
