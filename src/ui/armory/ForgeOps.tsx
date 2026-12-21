'use client'
// The craft tabs of the bench (spec 5): orbs; polish, focus and enchant; seal and brand. Every rule and price lives in items/craft.ts:
// a button is priced and refused by running its own operation on a copy of the journey (probe), so nothing is written twice.
import { useState } from 'react'
import {
  AFFIX_FAMILY_BY_ID, BRAND_ODDS, CRAFT_LIMIT, MATERIALS, ORBS, applyOrb, brandItem, enchantCandidates, enchantPick, enchantReveal, familyText, focusAffix,
  mwMult, polishAffix, sealAffix, type AffixRoll, type ForgeJourney, type ItemInstance, type Ok, type OrbId,
} from '@/game/items'
import type { AffixTag } from '@/game/items/types'
import { Act, type Cost, type Ctx } from './ForgeBench'
import { StackIcon } from './ItemIcon'
import { BRAND_TEXT, accent, cap } from './ItemTooltipCard'
import { stackArt } from './art'
import './forge-ops.css'

export type OpsTab = 'orbs' | 'hone' | 'brand'
type Op = (c: ForgeJourney) => Ok

const PLENTY = 1e6
// What `op` would take from a journey that can afford anything, or why it refuses this item. craft.ts replaces items and never edits one
// in place, so a shallow copy keeps the real journey untouched.
export function probe(j: ForgeJourney, op: Op): { why?: string; cost: Cost } {
  const copy: ForgeJourney = {
    ...j,
    gold: 1e12,
    inventory: { ...j.inventory, ...Object.fromEntries(MATERIALS.map((m) => [m.id, PLENTY])) },
    equipped: { ...j.equipped },
    stash: [...j.stash],
  }
  const r = op(copy)
  if (!r.ok) return { why: cap(r.reason), cost: {} }
  const mats = Object.fromEntries(MATERIALS.map((m) => [m.id, PLENTY - copy.inventory[m.id]] as const).filter(([, n]) => n > 0))
  return { cost: { gold: 1e12 - copy.gold, mats } }
}

// Orb, what it does, what it takes.
const ORB_TEXT: Record<OrbId, readonly [string, string]> = {
  orb_transmute: ['Makes a plain piece magic.', 'Normal'],
  orb_augment: ['Adds the second affix.', 'Magic with one affix'],
  orb_alchemy: ['Makes a plain piece rare.', 'Normal'],
  orb_regal: ['Makes a magic piece rare and adds one affix.', 'Magic'],
  orb_exalt: ['Adds one affix.', 'Rare with room'],
  orb_chaos: ['Replaces one unsealed affix, each equally likely. It can come out worse.', 'Rare'],
  orb_annul: ['Removes one unsealed affix, each equally likely.', 'Magic or rare'],
  orb_scour: ['Strips every affix.', 'Magic or rare'],
  orb_ancestral: ['Rebuilds the piece as an Ancestral with a greater affix. A sealed affix stays.', 'Rare gloves, amulet or ring, item level 60+'],
  orb_divine: ['Rerolls every unsealed value inside its tier. Any can go down.', 'Magic or better'],
}
const TAG_LABEL: Record<AffixTag, string> = { off: 'Offence', def: 'Defence', spd: 'Speed', res: 'Resources', atr: 'Attributes', utl: 'Utility', eco: 'Fortune', ten: 'Tenet' }

const lineOf = (item: ItemInstance, a: AffixRoll, i = item.affixes.indexOf(a)) => {
  const f = AFFIX_FAMILY_BY_ID[a.family]
  return f ? familyText(f, Math.round(a.value * (i < 0 ? 1 : mwMult(item, i)) * 100) / 100) : a.family
}
const linesOf = (item: ItemInstance) => item.affixes.map((a, i) => lineOf(item, a, i))

export function OpsTabs({ c, tab }: { c: Ctx; tab: OpsTab }) {
  const { j, item, run, fresh } = c
  const [diff, setDiff] = useState<{ lost: string[]; won: string[] } | null>(null)
  const [confirm, setConfirm] = useState(false)
  // the bench promises a locked piece stays as it is (craft.ts itself only refuses Annul on one)
  const look = (op: Op) => (item.locked ? { why: 'Locked', cost: {} as Cost } : probe(j, op))
  function apply(r: () => Ok, ok: string | ((r: Ok) => string)) {
    const before = linesOf(item),
      res = r()
    if (!run(res, typeof ok === 'string' ? ok : ok(res))) return
    const now = fresh()
    if (!now) return
    const after = linesOf(now)
    setDiff({ lost: before.filter((l) => !after.includes(l)), won: after.filter((l) => !before.includes(l)) })
  }
  // one priced button per operation
  const act = (label: string, op: Op, ok: string, key: string = label) => {
    const p = look(op)
    return <Act key={key} j={j} label={label} cost={p.cost} why={p.why} onClick={() => apply(() => op(j), ok)} />
  }
  const change = diff && (diff.lost.length > 0 || diff.won.length > 0) && (
    <div className="fg-detail fg-diff" role="status">
      <div className="fg-dh">Last change</div>
      {diff.lost.map((l, i) => (
        <div key={'-' + i} className="fg-dl lost">
          − {l}
        </div>
      ))}
      {diff.won.map((l, i) => (
        <div key={'+' + i} className="fg-dl won">
          + {l}
        </div>
      ))}
    </div>
  )
  const branded = item.brand && <p className="fg-hint">This piece is branded. It takes no further craft.</p>

  if (tab === 'orbs')
    return (
      <div className="fg-tab fg-ops">
        {branded}
        {change}
        <ul className="fg-orbs" aria-label="Orbs">
          {ORBS.map((o) => {
            const art = stackArt(o.id),
              [effect, takes] = ORB_TEXT[o.id],
              p = look((x) => applyOrb(x, item.uid, o.id))
            return (
              <li key={o.id} data-orb={o.id} className={p.why || !j.inventory[o.id] ? 'off' : undefined}>
                <span className="fg-orbart" aria-hidden>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a static matted webp from /public */}
                  {art ? <img src={art.src} alt="" /> : <StackIcon id={o.id} size={44} />}
                </span>
                <span className="fg-orbtext">
                  <b>
                    {o.name} <i>×{j.inventory[o.id] ?? 0}</i>
                  </b>
                  <small>{effect}</small>
                  <small>Applies to: {takes}</small>
                </span>
                <Act j={j} label="Apply" cost={p.cost} why={p.why} onClick={() => apply(() => applyOrb(j, item.uid, o.id), `${o.name} applied`)} />
              </li>
            )
          })}
        </ul>
      </div>
    )

  const cx = item.cx ?? { pol: 0, foc: 0, enc: 0, n: 0, pend: undefined }
  if (tab === 'hone') {
    const offer = cx.pend ? enchantCandidates(item, cx.pend, j.weapon) : []
    const old = item.affixes.find((a) => a.family === cx.pend)
    return (
      <div className="fg-tab fg-ops">
        {branded}
        {change}
        {cx.pend ? (
          <section className="fg-detail" aria-label="Enchant offer">
            <div className="fg-dh">Enchant offer: choose one</div>
            <p className="fg-hint">Replaces: {old ? lineOf(item, old) : cx.pend}. Other crafts wait until you choose.</p>
            <div className="fg-offer">
              {offer.map((a, i) => (
                <button key={a.family} type="button" className="fg-opt" onClick={() => apply(() => enchantPick(j, item.uid, i as 0 | 1 | 2), 'Enchanted')}>
                  <span className="fg-opt-t">
                    <b>{accent(lineOf(item, a, -1))}</b> <small>Tier {a.tier}</small>
                  </span>
                </button>
              ))}
              <button type="button" className="secondary fg-mini" onClick={() => apply(() => enchantPick(j, item.uid, 'keep'), 'Kept the old affix')}>
                Keep the old one
              </button>
            </div>
          </section>
        ) : (
          <>
            <div className="fg-dh">
              Polish <small>{cx.pol} / {CRAFT_LIMIT.pol}</small>
            </div>
            <p className="fg-hint">Rerolls one value inside its tier and keeps the better one.</p>
            <div className="fg-oplist">
              {item.affixes.map((a) => act(`Polish: ${lineOf(item, a)}`, (x) => polishAffix(x, item.uid, a.family), 'Polished', 'p' + a.family))}
              {!item.affixes.length && <p className="fg-hint">No affix to polish.</p>}
            </div>
            <div className="fg-dh">
              Focus <small>{cx.foc} / {CRAFT_LIMIT.foc}</small>
            </div>
            <p className="fg-hint">Adds one affix of a kind, or swaps a random unsealed one of another kind when there is no room.</p>
            <div className="fg-oplist fg-tags">
              {(Object.keys(TAG_LABEL) as AffixTag[]).map((t) => act(TAG_LABEL[t], (x) => focusAffix(x, item.uid, t), `${TAG_LABEL[t]} focus`, 'f' + t))}
            </div>
            <div className="fg-dh">
              Enchant <small>{cx.enc} / {CRAFT_LIMIT.enc}</small>
            </div>
            <p className="fg-hint">Offers three affixes in place of one. You pay before you see them, and you may keep the old one.</p>
            <div className="fg-oplist">
              {item.affixes.map((a) => act(`Enchant: ${lineOf(item, a)}`, (x) => enchantReveal(x, item.uid, a.family), 'Choose an offer', 'e' + a.family))}
              {!item.affixes.length && <p className="fg-hint">No affix to replace.</p>}
            </div>
          </>
        )}
      </div>
    )
  }

  const brand = look((x) => brandItem(x, item.uid))
  return (
    <div className="fg-tab fg-ops">
      {branded}
      {change}
      <div className="fg-dh">Seal</div>
      <p className="fg-hint">One sealed affix survives Riptide, Obsidian Shard, Focus, Pearl of Returning and the Ancestral rebuild.</p>
      <div className="fg-oplist">
        {item.sealed
          ? act('Unseal', (x) => sealAffix(x, item.uid, null), 'Unsealed')
          : item.affixes.map((a) => act(`Seal: ${lineOf(item, a)}`, (x) => sealAffix(x, item.uid, a.family), 'Sealed', 's' + a.family))}
      </div>
      <div className="fg-dh">Ember Brand</div>
      <p className="fg-hint">One roll, once. A branded piece keeps only lock, junk, favorite, gems and salvage.</p>
      <ul className="fg-odds" aria-label="Brand odds">
        {BRAND_ODDS.map(([o, p]) => (
          <li key={o}>
            <span>{BRAND_TEXT[o]}</span>
            <b>{Math.round(p * 100)}%</b>
          </li>
        ))}
      </ul>
      {confirm ? (
        <div className="fg-oplist">
          <Act
            j={j}
            label="Confirm brand"
            cost={brand.cost}
            why={brand.why}
            onClick={() => {
              setConfirm(false)
              const res = brandItem(j, item.uid)
              apply(() => res, res.outcome ? `Branded. ${BRAND_TEXT[res.outcome]}` : '')
            }}
          />
          <button type="button" className="secondary fg-mini" onClick={() => setConfirm(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <Act j={j} label="Brand this piece" cost={brand.cost} why={brand.why} onClick={() => setConfirm(true)} />
      )}
    </div>
  )
}
