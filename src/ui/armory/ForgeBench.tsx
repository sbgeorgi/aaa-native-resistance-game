'use client'
// The Armory bench (0.19): sockets and gems, aspects and the codex, tempering, masterwork.
import { Anvil, Lock, Plus, Star, X } from 'lucide-react'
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
  EMBER_LINE_BY_ID,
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
  brandItem,
  combineGems,
  enchantCandidates,
  enchantPick,
  enchantReveal,
  extractAspect,
  familyText,
  fee,
  focusAffix,
  glyphWord,
  imprintAspect,
  imprintCost,
  isMythic,
  learnManual,
  masterwork,
  modText,
  mwMult,
  mwResetCost,
  polishAffix,
  resetMasterwork,
  sealAffix,
  socketCap,
  socketInto,
  socketKind,
  temperCost,
  temperItem,
  toggleFav,
  unsocket,
  unsocketCost,
  valueRange,
  type AffixTag,
  type BrandOutcome,
  type ForgeJourney,
  type GemKind,
  type ItemInstance,
  type Ok,
  type Slot,
} from '@/game/items'
import { MW_CRIT_PCT, MW_RANK_PCT } from '@/game/items/stats'
import { Item3DViewer } from './Item3DViewer'
import { ItemIcon, StackIcon } from './ItemIcon'
import { ItemTooltipCard, accent, aspectEffect, cap, itemName, poolText, slotName, socketEffect, socketName, wordText } from './ItemTooltipCard'
import './forge.css'

export type ForgeTab = 'refine' | 'sockets' | 'aspects' | 'temper' | 'masterwork' | 'gems'
const TABS: readonly { id: ForgeTab; label: string }[] = [
  { id: 'sockets', label: 'Sockets' },
  { id: 'gems', label: 'Gems' },
  { id: 'refine', label: 'Refine' },
  { id: 'aspects', label: 'Aspects' },
  { id: 'temper', label: 'Temper' },
  { id: 'masterwork', label: 'Masterwork' },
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
        <span key={id} className={'fg-tile' + (owned(j, id) < n ? ' short' : '')}>
          {id === 'gold' ? (
            // eslint-disable-next-line @next/next/no-img-element -- a small kit picture
            <img className="av-icon" src="/ui/kit/sun.webp" width={28} height={28} alt="" />
          ) : (
            <StackIcon id={id} size={28} />
          )}
          <span>
            <b>
              {owned(j, id)} / {n}
            </b>
            <small>{MAT_NAME[id] ?? id}</small>
          </span>
        </span>
      ))}
    </span>
  )
}
// A button with its cost (or the reason it is unavailable) written under the label, so it reads on touch and keyboard.
export function Act({ j, label, cost, why, onClick, quiet }: { j: ForgeJourney; label: string; cost?: Cost; why?: string; onClick: () => void; quiet?: boolean }) {
  const blocked = !!why || (!!cost && lacks(j, cost))
  return (
    <button type="button" className={(quiet ? 'secondary' : 'primary') + ' fg-act'} disabled={blocked} onClick={onClick}>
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
  run: (r: Ok, ok?: string) => boolean
  flash?: Flash
}
// Every rolled number of an item after masterwork: affixes, then tempers (the order the tooltip flashes).
const mwValues = (it: ItemInstance) => [
  ...it.affixes.map((a, i) => round2(a.value * mwMult(it, i))),
  ...(it.tempers ?? []).map((t, i) => round2(t.value * mwMult(it, it.affixes.length + i))),
]

// ---------- before to after ----------
type DeltaRow = { key: string; label: ReactNode; now: ReactNode; after: ReactNode }
function Delta({ caption, rows }: { caption: string; rows: DeltaRow[] }) {
  return (
    <table className="fg-delta">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="fg-sr">Line</span>
          </th>
          <th scope="col">Now</th>
          <th scope="col">After</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row">{r.label}</th>
            <td>{r.now}</td>
            <td className="fg-after">{r.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ---------- refine: polish, enchant and seal one affix; focus and brand the whole item ----------
const FOCUS_TAGS: readonly { id: AffixTag; label: string }[] = [
  { id: 'off', label: 'Offence' },
  { id: 'def', label: 'Defence' },
  { id: 'spd', label: 'Speed' },
  { id: 'res', label: 'Resource' },
  { id: 'atr', label: 'Attribute' },
  { id: 'utl', label: 'Utility' },
  { id: 'eco', label: 'Fortune' },
  { id: 'ten', label: 'Tenet' },
]
const BRAND_TEXT: Record<BrandOutcome, string> = {
  line: 'an Ember line',
  socket: 'one socket beyond the maximum',
  overflow: 'every affix 10% stronger',
  scar: 'one affix burned away',
  ash: 'no change',
}
const affixLine = (family: string, value: number) => {
  const f = AFFIX_FAMILY_BY_ID[family]
  return accent(f ? familyText(f, value) : family)
}
// What a tier can roll, "a to b", for the table's After column
const tierText = (family: string, tier: number, from: number, k: number) => {
  const f = AFFIX_FAMILY_BY_ID[family]
  const range = f && valueRange(f, tier)
  if (!f || !range) return 'the same or higher'
  return accent(spanText(familyText(f, round2(from * k)), familyText(f, round2(Math.max(from, range[1]) * k))))
}
// two readings of one line that differ in one number read as "lo–hi"
const spanText = (a: string, b: string) => {
  const x = a.split(/(\d+(?:\.\d+)?)/),
    y = b.split(/(\d+(?:\.\d+)?)/),
    diff = x.flatMap((p, i) => (p !== y[i] ? [i] : []))
  if (!diff.length) return a
  if (x.length !== y.length || diff.length > 1) return `${a} to ${b}`
  x[diff[0]] += `–${y[diff[0]]}`
  return x.join('')
}
function RefineTab({ c }: { c: Ctx }) {
  const { j, item, run } = c
  const [sel, setSel] = useState(0)
  const [tag, setTag] = useState<AffixTag>('off')
  const [confirm, setConfirm] = useState(false)
  const heat = item.cx ?? { pol: 0, foc: 0, enc: 0, n: 0 }
  const rich = !['normal', 'magic'].includes(item.rarity)
  const rare = rich ? undefined : 'Rare or better only'
  const barred = item.locked ? 'Locked' : item.brand ? 'Branded' : undefined
  const armed = useRef(0)
  // what the piece really gives: masterwork scales each line
  const real = (value: number, i: number) => round2(value * mwMult(item, i))
  const left = (k: keyof typeof CRAFT_LIMIT) => CRAFT_LIMIT[k] - heat[k]
  if (heat.pend) {
    const at = item.affixes.findIndex((a) => a.family === heat.pend), old = item.affixes[at]
    const named = (family: string, value: number) => (AFFIX_FAMILY_BY_ID[family] ? familyText(AFFIX_FAMILY_BY_ID[family], value) : family)
    return (
      <div className="fg-tab">
        <p className="fg-hint">Take one of these in place of the old affix, or keep it. The price is paid.</p>
        {old && (
          <Delta
            caption="Enchant offer"
            rows={enchantCandidates(item, heat.pend, j.weapon).map((a, i) => ({
              key: a.family,
              label: (
                <button type="button" className="primary fg-mini" disabled={item.locked} aria-label={`Take ${named(a.family, real(a.value, at))}`} onClick={() => run(enchantPick(j, item.uid, i as 0 | 1 | 2), 'Enchanted')}>
                  Take
                </button>
              ),
              now: affixLine(old.family, real(old.value, at)),
              after: (
                <>
                  {affixLine(a.family, real(a.value, at))} <span className="fg-tag">T{a.tier}</span>
                </>
              ),
            }))}
          />
        )}
        <div className="fg-actions">
          <button type="button" className="secondary fg-mini" onClick={() => run(enchantPick(j, item.uid, 'keep'), 'Kept as it was')}>
            Keep the old affix
          </button>
        </div>
      </div>
    )
  }
  const idx = Math.min(sel, item.affixes.length - 1)
  const a = item.affixes[idx]
  const sealed = !!a && item.sealed === a.family
  return (
    <div className="fg-tab">
      {a ? (
        <>
          <div className="fg-pick" role="group" aria-label="Affix to work on">
            {item.affixes.map((x, i) => (
              <button key={x.family} type="button" className="fg-opt" aria-pressed={i === idx} onClick={() => setSel(i)}>
                <span>{affixLine(x.family, real(x.value, i))}</span>
                <span className="fg-tag">{item.sealed === x.family ? 'sealed' : `T${x.tier}`}</span>
              </button>
            ))}
          </div>
          <Delta
            caption="What each craft can give"
            rows={[
              { key: 'pol', label: `Polish · ${left('pol')} left`, now: affixLine(a.family, real(a.value, idx)), after: tierText(a.family, a.tier, a.value, mwMult(item, idx)) },
              { key: 'enc', label: `Enchant · ${left('enc')} left`, now: affixLine(a.family, real(a.value, idx)), after: 'your pick of 3 other affixes, or keep it' },
              { key: 'seal', label: 'Seal', now: sealed ? 'sealed' : 'open', after: sealed ? 'open again' : 'crafts skip this affix' },
            ]}
          />
          <div className="fg-actions">
            <Act j={j} label="Polish" cost={{ gold: Math.ceil(fee(item) * 1.35 ** heat.pol), mats: { sigil_shard: 1, tidestone: 1 } }} why={barred ?? (left('pol') < 1 ? 'No polishes left' : undefined)} onClick={() => run(polishAffix(j, item.uid, a.family), 'Polished')} />
            <Act j={j} label="Enchant" cost={{ gold: Math.ceil((150 + 20 * item.ilvl) * 1.6 ** heat.enc), mats: { essence: 1 } }} why={barred ?? rare ?? (sealed ? 'Sealed' : left('enc') < 1 ? 'No enchants left' : undefined)} onClick={() => run(enchantReveal(j, item.uid, a.family), 'Choose an affix')} />
            {sealed ? (
              <Act j={j} label="Unseal" quiet why={barred} onClick={() => run(sealAffix(j, item.uid, null), 'Seal lifted')} />
            ) : (
              <Act j={j} label="Seal" quiet cost={{ gold: fee(item), mats: { essence: 2 } }} why={barred ?? rare ?? (item.sealed ? 'One seal at a time' : undefined)} onClick={() => run(sealAffix(j, item.uid, a.family), 'Affix sealed')} />
            )}
          </div>
        </>
      ) : (
        <p className="fg-hint">This item has no affix to polish or enchant.</p>
      )}
      <div className="fg-detail">
        <div className="fg-dh">Focus: add an affix of a kind · {left('foc')} left</div>
        <div className="fg-chips" role="group" aria-label="Kind of affix">
          {FOCUS_TAGS.map((t) => (
            <button key={t.id} type="button" className="secondary fg-mini" aria-pressed={tag === t.id} onClick={() => setTag(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="fg-dl fg-dim">With no free slot it replaces one unsealed affix of another kind.</div>
        <Act j={j} label="Focus" cost={{ gold: Math.ceil(fee(item) * 1.35 ** heat.foc), mats: { essence: 1 } }} why={barred ?? rare ?? (left('foc') < 1 ? 'No focuses left' : undefined)} onClick={() => run(focusAffix(j, item.uid, tag), 'Focused')} />
      </div>
      <div className="fg-detail">
        <div className="fg-dh">Ember Brand: once, and no craft after it</div>
        {item.brand ? (
          <div className="fg-dl">
            Branded: {BRAND_TEXT[item.brand.o]}
            {item.brand.line ? ` (${EMBER_LINE_BY_ID[item.brand.line]?.name ?? item.brand.line})` : ''}.
          </div>
        ) : (
          <>
            <ul className="fg-odds">
              {BRAND_ODDS.map(([o, p]) => (
                <li key={o}>
                  <b>{Math.round(p * 100)}%</b> {BRAND_TEXT[o]}
                </li>
              ))}
            </ul>
            {/* a held Enter or a double click must not run through the confirmation */}
            <div className="fg-extract" onKeyDown={(e) => e.repeat && e.key === 'Enter' && e.preventDefault()}>
              <Act
                j={j}
                label={confirm ? 'Confirm the brand' : 'Brand'}
                quiet={!confirm}
                cost={{ gold: 2 * fee(item), mats: { ember_shard: 1 } }}
                why={item.locked ? 'Locked' : isMythic(item) ? 'A Mythic cannot be branded' : !['rare', 'legendary', 'set', 'unique'].includes(item.rarity) ? 'Rare, legendary, set or unique only' : undefined}
                onClick={() => {
                  if (!confirm) {
                    armed.current = Date.now()
                    return setConfirm(true)
                  }
                  if (Date.now() - armed.current < 500) return
                  setConfirm(false)
                  const r = brandItem(j, item.uid)
                  run(r, r.ok && r.outcome ? `The brand gave ${BRAND_TEXT[r.outcome]}` : undefined)
                }}
              />
              {confirm && (
                <button type="button" className="secondary fg-mini" onClick={() => setConfirm(false)}>
                  Not now
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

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
          onClick={() => run(addSocket(j, item.uid), 'Socket added')}
        />
      </div>
      {here ? (
        <div className="fg-detail">
          <div className="fg-dh">{socketName(here)}</div>
          <div className="fg-dl">{accent(socketEffect(here, at))}</div>
          <Act j={j} label="Remove" quiet cost={{ gold: unsocketCost(j.level) }} onClick={() => run(unsocket(j, item.uid, idx), `${socketName(here)} returned to the pack`)} />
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
        <Delta
          caption={`${pick.name}, requires level ${pick.reqLevel}`}
          rows={(['weapon', 'armor', 'jewelry'] as const).map((k) => {
            const next = pick.grade < GEM_MAX_GRADE ? GEM_BY_ID[`gem_${pick.kind}_${pick.grade + 1}`] : undefined
            return { key: k, label: <span className={k === kind ? 'fg-live' : undefined}>{KIND_LABEL[k]}</span>, now: accent(modText(pick[k])), after: next ? accent(modText(next[k])) : 'top grade' }
          })}
        />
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
  const [sel, setSel] = useState('')
  const codex = j.codex ?? {}
  const known = ASPECTS.filter((a) => codex[a.id] !== undefined)
  const cost = imprintCost(item)
  const cost2: Cost = { gold: cost.gold, mats: { essence: cost.essence } }
  const here = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined
  const rarityOk = item.rarity === 'rare' || item.rarity === 'legendary'
  const extractWhy = item.rarity !== 'legendary' || !item.aspect ? 'Legendary items only' : worn ? 'Take it off first' : undefined
  const fitsAt = (id: string) => ASPECT_SLOTS[ASPECT_BY_ID[id].category].includes(at)
  const chosen = known.find((a) => a.id === sel && fitsAt(a.id)) ?? known.find((a) => a.id !== item.aspect?.id && fitsAt(a.id))
  const lines = (id: string, roll: number) => aspectEffect(ASPECT_BY_ID[id], roll, at).lines.map((l, i) => <div key={i}>{accent(l)}</div>)
  const whyImprint = item.locked ? 'Locked' : !rarityOk ? 'Rare or legendary only' : !chosen ? 'No aspect in the codex fits' : undefined
  return (
    <div className="fg-tab">
      <div className="fg-detail">
        <Delta
          caption={chosen ? `Imprint ${chosen.name}` : here ? here.name : 'No aspect on this item'}
          rows={[
            { key: 'name', label: 'Aspect', now: here?.name ?? 'none', after: chosen?.name ?? '-' },
            {
              key: 'fx',
              label: 'Effect',
              now: here && item.aspect ? lines(here.id, item.aspect.roll) : '-',
              after: chosen ? lines(chosen.id, codex[chosen.id]) : '-',
            },
            ...(chosen ? [{ key: 'range', label: 'Range', now: '', after: <div className="fg-dim">{lines(chosen.id, 0)} to {lines(chosen.id, 1)}</div> }] : []),
          ]}
        />
        <div className="fg-actions">
          <Act j={j} label="Imprint" cost={cost2} why={whyImprint} onClick={() => chosen && run(imprintAspect(j, item.uid, chosen.id), `${chosen.name} imprinted`)} />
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
                    {fx.lines.map((l, i) => <div key={i}>{accent(l)}</div>)}
                  </div>
                  <button type="button" className="secondary fg-mini" aria-pressed={chosen?.id === a.id} disabled={!!why} title={why} onClick={() => setSel(a.id)}>
                    {why ?? (chosen?.id === a.id ? 'Chosen' : 'Choose')}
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
        <Delta
          caption={`${pick.name}: one of these rolls`}
          rows={pick.pool.map((e, i) => {
            const held = same >= 0 ? tempers[same] : undefined
            const old = held && MANUAL_BY_ID[held.manual]?.pool[held.index]
            return {
              key: String(i),
              label: cap(pick.category),
              now: held && old ? accent(modText({ stat: old.stat, value: round2(held.value * mwMult(item, item.affixes.length + same)), ...(old.when ? { when: old.when } : {}) })) : 'empty',
              after: accent(poolText(e)),
            }
          })}
        />
      )}
      <div className="fg-actions">
        <Act j={j} label={same >= 0 ? 'Reroll temper' : 'Temper'} cost={{ gold: temperCost(item), mats: { whetstone: 1 } }} why={why} onClick={() => pick && run(temperItem(j, item.uid, pick.id, Math.random), `${pick.name} tempered`)} />
      </div>
    </div>
  )
}

// ---------- masterwork ----------
function MasterworkTab({ c }: { c: Ctx }) {
  const { j, item, run, flash } = c
  const [confirm, setConfirm] = useState(false)
  const rank = item.mw?.rank ?? 0
  const crits = item.mw?.crits ?? []
  const rolled = item.affixes.length + (item.tempers?.length ?? 0)
  const next = MW_COST[rank]
  const values = mwValues(item)
  const lines = [
    ...item.affixes.map((a, i) => ({ stat: AFFIX_FAMILY_BY_ID[a.family]?.stat, when: AFFIX_FAMILY_BY_ID[a.family]?.when, value: values[i], i })),
    ...(item.tempers ?? []).map((t, k) => {
      const e = MANUAL_BY_ID[t.manual]?.pool[t.index]
      return { stat: e?.stat, when: e?.when, value: values[item.affixes.length + k], i: item.affixes.length + k }
    }),
  ]
  const upgrade = () => run(masterwork(j, item.uid, Math.random), `Masterwork rank ${rank + 1}`)
  // the next rank, and on a crit rank what the one lucky line would read
  const nextText = (l: (typeof lines)[number]) => {
    if (!l.stat || rank >= MW_MAX_RANK) return '-'
    const base = l.value / mwMult(item, l.i)
    const at = (cr: number[]) => accent(modText({ stat: l.stat!, value: round2(base * mwMult({ ...item, mw: { rank: rank + 1, crits: cr } }, l.i)), ...(l.when ? { when: l.when } : {}) }))
    return (rank + 1) % 4 ? at(crits) : <>{at(crits)}, or {at([...crits, l.i])}</>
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
      {lines.length === 0 ? (
        <p className="fg-hint">This item has no rolled affix.</p>
      ) : (
        <Delta
          caption="Rolled values"
          rows={lines.map((l) => {
            const changed = flash?.uid === item.uid && flash.rows.includes(l.i)
            const bonus = crits.filter((x) => x === l.i).length
            return {
              key: `${l.i}-${changed ? flash?.id : 0}`,
              label: bonus ? <span className="fg-tag">MW +{MW_CRIT_PCT * bonus}%</span> : '',
              now: (
                <span className={'fg-mwrow' + (changed ? ' fgt-flash' : '')}>
                  {l.stat ? accent(modText({ stat: l.stat, value: l.value, ...(l.when ? { when: l.when } : {}) })) : '?'}
                  {changed && flash && flash.before[l.i] !== undefined && <span className="fg-from"> was {flash.before[l.i]}</span>}
                </span>
              ),
              after: nextText(l),
            }
          })}
        />
      )}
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
            <Act j={j} label="Confirm reset" quiet cost={{ gold: mwResetCost(item) }} onClick={() => { setConfirm(false); run(resetMasterwork(j, item.uid), 'Masterwork cleared') }} />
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
// j is the live journey; onChange is called after every successful mutation so the host re-renders and saves.
export function ForgeBench({ j, uid, tab: tabProp, onChange, onClose }: { j: ForgeJourney; uid?: string; tab?: ForgeTab; onChange: () => void; onClose: () => void }) {
  const [pickUid, setPickUid] = useState<string | undefined>(undefined)
  const [tabPick, setTabPick] = useState<ForgeTab | undefined>(undefined)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [flash, setFlash] = useState<Flash | undefined>(undefined)
  const [strike, setStrike] = useState(0)
  const [, bump] = useReducer((x: number) => x + 1, 0)
  const ref = useDialog(onClose)
  const tab = tabPick ?? tabProp ?? 'sockets'
  const wornItems = SLOTS.flatMap((s) => (j.equipped[s] ? [j.equipped[s] as ItemInstance] : []))
  const all = [...wornItems, ...j.stash]
  const cur = all.find((i) => i.uid === (pickUid ?? uid)) ?? all[0]
  const wornSlot = cur ? SLOTS.find((s) => j.equipped[s]?.uid === cur.uid) : undefined
  const at: Slot = wornSlot ?? (cur ? BASE_BY_ID[cur.baseId]?.slot : undefined) ?? 'weapon'

  const find = (id: string) => [...SLOTS.flatMap((s) => (j.equipped[s] ? [j.equipped[s] as ItemInstance] : [])), ...j.stash].find((i) => i.uid === id)
  const run = (r: Ok, ok?: string) => {
    if (!r.ok) {
      setMsg({ ok: false, text: cap(r.reason) + '.' })
      return false
    }
    setMsg(ok ? { ok: true, text: ok } : null)
    setStrike((n) => n + 1)
    // the item is replaced, not edited: `cur` still holds the values from before
    const now = cur && find(cur.uid)
    if (cur && now) {
      const before = mwValues(cur)
      setFlash({ id: Date.now(), uid: cur.uid, rows: mwValues(now).flatMap((v, i) => (v !== before[i] ? [i] : [])), before })
    }
    bump()
    onChange()
    return true
  }
  const ctx: Ctx | null = cur
    ? { j, item: cur, at, worn: !!wornSlot, run, flash }
    : null
  const row = (it: ItemInstance, label: string): ReactNode => (
    <li key={it.uid}>
      <button type="button" title={itemName(it)} className={'fg-item' + (cur?.uid === it.uid ? ' sel' : '')} aria-current={cur?.uid === it.uid} onClick={() => { setPickUid(it.uid); setMsg(null); setFlash(undefined); setStrike(0) }}>
        <ItemIcon item={it} size={36} />
        <span className="fg-item-t">
          <b style={{ color: RARITY_COLORS[it.rarity].hex }}>{itemName(it)}</b>
          <small>{label}</small>
        </span>
        {it.fav && <Star size={12} className="fg-star" aria-label="Favourite" />}
        {it.locked && <Lock size={12} aria-label="Locked" />}
      </button>
    </li>
  )
  return (
    <div className="fg-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fg-card" role="dialog" aria-modal="true" aria-labelledby="fg-bench-title" tabIndex={-1} ref={ref}>
        <header className="fg-top">
          <div>
            <span className="fg-eyebrow">Armory</span>
            <h2 id="fg-bench-title">Crafting bench</h2>
          </div>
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
            {j.stash.length > 0 && <h3>Stash</h3>}
            <ul>{j.stash.map((it) => row(it, slotName(BASE_BY_ID[it.baseId]?.slot ?? 'weapon')))}</ul>
          </nav>
          {cur && ctx ? (
            <div className="fg-work">
              <div className="fg-tipcol">
                <div className="fg-stage" style={{ '--rc': RARITY_COLORS[cur.rarity].hex } as CSSProperties}>
                  <div className="fg-medal">
                    <div className="fg-view">
                      <Item3DViewer key={cur.uid} item={cur} height={188} />
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element -- the carved ring over the stage */}
                    <img className="fg-ring" src="/ui/kit/orb.webp" alt="" />
                    {strike > 0 && <i key={strike} className="fg-strike" aria-hidden />}
                  </div>
                  <button type="button" className="chr-btn fg-fav" aria-pressed={!!cur.fav} title="A favourite is never salvaged" onClick={() => run(toggleFav(j, cur.uid))}>
                    <Star size={16} aria-hidden /> Favourite
                  </button>
                </div>
                <ItemTooltipCard item={cur} j={j} equipped slot={wornSlot ?? undefined} flash={flash?.uid === cur.uid ? flash : undefined} />
              </div>
              <div className="fg-tabcol">
                <div className="fg-tabs" role="tablist" aria-label="Bench">
                  {TABS.map((t) => (
                    <button key={t.id} type="button" role="tab" id={`fg-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="fg-panel" className={tab === t.id ? 'on' : ''} onClick={() => { setTabPick(t.id); setMsg(null) }}>
                      {t.label}
                    </button>
                  ))}
                </div>
                {cur.locked && <p className="fg-note">This item is locked: the bench will not change it.</p>}
                {msg && (
                  <p className={'fg-msg ' + (msg.ok ? 'good' : 'bad')} role={msg.ok ? 'status' : 'alert'}>
                    {msg.text}
                  </p>
                )}
                <div id="fg-panel" role="tabpanel" aria-labelledby={`fg-tab-${tab}`} className="fg-panel">
                  {tab === 'sockets' && <SocketsTab key={cur.uid} c={ctx} />}
                  {tab === 'gems' && <GemsTab key={cur.uid} c={ctx} />}
                  {tab === 'refine' && <RefineTab key={cur.uid} c={ctx} />}
                  {tab === 'aspects' && <AspectsTab key={cur.uid} c={ctx} />}
                  {tab === 'temper' && <TemperTab key={cur.uid} c={ctx} />}
                  {tab === 'masterwork' && <MasterworkTab key={cur.uid} c={ctx} />}
                </div>
              </div>
            </div>
          ) : (
            <p className="fg-hint fg-empty">No gear to work on. Pick something up first.</p>
          )}
        </div>
      </div>
    </div>
  )
}
