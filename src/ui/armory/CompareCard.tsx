import { ArrowUp } from 'lucide-react'
import type { CSSProperties } from 'react'
import { weapons } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID,
  ASPECT_BY_ID,
  BASE_BY_ID,
  COND_LABEL,
  FLAT_STATS,
  RARITY_COLORS,
  SET_BY_ID,
  STAT_LABEL,
  UNIQUE_BY_ID,
  itemMods,
  itemPower,
  mwMult,
  procText,
  targetSlot,
  weaponPower,
  type CondId,
  type ItemInstance,
  type JourneyLike,
  type Slot,
  type StatKey,
} from '@/game/items'
import { DeltaPill } from '../Ornaments'
import { aspectEffect, cap, itemName, rollPos, slotName } from './ItemTooltipCard'
import './compare-b.css'

// The compare surface of mockup B ("Navigator's Ledger"): ONE diff table, rows = stat families, columns Equipped | Candidate | Delta.
// ItemTooltipCard mounts it next to the card (CSS decides which one shows: compare-b.css hides the card while the table is on), so the
// 023 "If equipped" block stays as the a-side. Pure view over itemMods(): the same numbers the aggregate and the stat sheet read.

type Cell = { v: number; tier?: number; pct?: number } // pct = roll position 0..1 of the affix behind the number (Alt)
type Row = { key: string; label: string; flat: boolean; eq?: Cell; cd?: Cell; delta: number }
type WornJ = Pick<JourneyLike, 'equipped' | 'level'>

const r1 = (v: number) => Math.round(v * 10) / 10 || Math.round(v * 100) / 100
const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '\u2212' : '')
const fmt = (flat: boolean, v: number, signed = true) => (signed ? sign(r1(v)) : '') + Math.abs(r1(v)) + (flat ? '' : '%')

/** The worn piece a candidate would replace, or undefined (empty slot, or the card is of the worn piece itself). */
export function wornFor(j: WornJ, item: ItemInstance, slot?: Slot): ItemInstance | undefined {
  if (!BASE_BY_ID[item.baseId]) return undefined
  const w = j.equipped[slot ?? targetSlot(j.equipped, item)]
  return w && w.uid !== item.uid ? w : undefined
}

// One item's contribution per stat family (stat + condition): base, affixes, tempers, fixed mods, aspect and gems summed.
type Tally = Cell & { stat: StatKey; when?: CondId; name?: string } // name: a tenet, which is no plain modifier
function tally(item: ItemInstance, at: Slot): Map<string, Tally> {
  const out = new Map<string, Tally>()
  for (const m of itemMods(item, at)) {
    const k = m.stat + '|' + (m.when ?? '')
    out.set(k, { stat: m.stat, ...(m.when ? { when: m.when } : {}), v: (out.get(k)?.v ?? 0) + m.value })
  }
  for (const a of item.affixes) {
    const f = AFFIX_FAMILY_BY_ID[a.family],
      c = f && out.get(f.stat + '|' + (f.when ?? ''))
    if (c && c.tier === undefined) Object.assign(c, { tier: a.tier, pct: rollPos(a) })
  }
  const imp = BASE_BY_ID[item.baseId]?.implicit
  if (imp?.kind === 'weaponPower') out.set('wpower|', { stat: 'dmgInc', v: Math.round(weaponPower(item, imp.weaponIndex)) }) // not a stat mod
  item.affixes.forEach((a, i) => {
    const f = AFFIX_FAMILY_BY_ID[a.family]
    if (f?.group === 'tenet')
      out.set('tenet|' + f.id, { stat: f.stat ?? 'dmgInc', name: f.label ?? f.id, v: Math.round(a.value * mwMult(item, i) * 100) / 100, tier: a.tier, pct: rollPos(a) })
  })
  return out
}

function rowsOf(item: ItemInstance, worn: ItemInstance, at: Slot): Row[] {
  const a = tally(worn, at),
    b = tally(item, at),
    rows: Row[] = []
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const eq = a.get(k),
      cd = b.get(k),
      s = (cd ?? eq)!,
      wp = k === 'wpower|'
    rows.push({
      key: k,
      label: wp ? 'Weapon power' : (s.name ?? cap(STAT_LABEL[s.stat]) + (s.when ? ' ' + COND_LABEL[s.when] : '')),
      flat: wp || !!s.name || FLAT_STATS.has(s.stat),
      eq,
      cd,
      delta: Math.round((r1(cd?.v ?? 0) - r1(eq?.v ?? 0)) * 100) / 100, // of the rounded cells: 48.3 gone reads -48.3
    })
  }
  // scan the delta column: gains first, ties after, losses last; the larger move first inside each group
  const rank = (r: Row) => (r.delta > 0 ? 0 : r.delta === 0 ? 1 : 2)
  return rows.sort((x, y) => rank(x) - rank(y) || Math.abs(y.delta) - Math.abs(x.delta))
}

// Aspect and unique powers as text, for the side-by-side diff of the one thing the numbers cannot show.
function powerOf(item: ItemInstance, at: Slot): { name: string; lines: string[] } | null {
  const asp = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined,
    uniq = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined
  const lines = [...(asp && item.aspect ? aspectEffect(asp, item.aspect.roll, at).lines : []), ...(uniq?.procs?.map(procText) ?? [])]
  return asp || lines.length ? { name: asp?.name ?? uniq?.name ?? '', lines } : null
}

const dots = (item: ItemInstance) => item.sockets ?? []
const setCount = (j: WornJ, item: ItemInstance, at: Slot) =>
  item.setId ? Object.entries(j.equipped).filter(([s, e]) => s !== at && e?.setId === item.setId).length + 1 : 0

function Delta({ flat, v }: { flat: boolean; v: number }) {
  const dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat'
  return (
    <span className="cmp-d" data-dir={dir}>
      {dir === 'up' && <ArrowUp aria-hidden="true" />}
      {v === 0 ? '\u2013' : fmt(flat, v)}
    </span>
  )
}

function Val({ c, flat, alt }: { c?: Cell; flat: boolean; alt: boolean }) {
  if (!c) return <span className="cmp-none" aria-label="none">&mdash;</span>
  return (
    <>
      <span className="cmp-v">{fmt(flat, c.v, false)}</span>
      {alt && c.tier !== undefined && (
        <span className="cmp-q">
          T{c.tier} {Math.round((c.pct ?? 0) * 100)}%
        </span>
      )}
    </>
  )
}

export function CompareCard({ item, worn, j, slot, alt = false }: { item: ItemInstance; worn: ItemInstance; j: WornJ; slot?: Slot; alt?: boolean }) {
  const at: Slot = slot ?? targetSlot(j.equipped, item),
    base = BASE_BY_ID[item.baseId],
    c = RARITY_COLORS[item.rarity],
    pw = itemPower(item),
    pe = itemPower(worn),
    pct = Math.round(((pw - pe) / Math.max(1, pe)) * 100),
    dir = pw > pe ? 'up' : pw < pe ? 'down' : 'flat',
    rows = rowsOf(item, worn, at),
    pe_ = powerOf(worn, at),
    pc_ = powerOf(item, at),
    unique = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined,
    flavour = unique?.text ?? (item.setId ? SET_BY_ID[item.setId]?.text : undefined),
    sockets = dots(item).length > 0 || dots(worn).length > 0,
    sets = item.setId || worn.setId
  return (
    <section
      className="cmp-b"
      data-rarity={item.rarity}
      aria-label={`${itemName(item)} compared with ${itemName(worn)}`}
      style={{ '--rc': c.hex, '--rb': c.border, '--rbg': c.bg } as CSSProperties}
    >
      <header className="cmp-top">
        <div className="cmp-eye">
          {unique?.mythic ? 'Mythic' : c.label} {slotName(at)} · Item level {item.ilvl} · <span className={j.level < (base?.reqLevel ?? 1) ? 'fgt-low' : ''}>Requires level {base?.reqLevel ?? 1}</span>
        </div>
        <h3 className="cmp-name">{itemName(item)}</h3>
        <div className="cmp-vs">
          Replaces <b style={{ color: RARITY_COLORS[worn.rarity].hex }}>{itemName(worn)}</b>
        </div>
        <div className="cmp-up" data-dir={dir}>
          <b>{dir === 'up' ? 'Upgrade' : dir === 'down' ? 'Downgrade' : 'Sidegrade'}</b>
          <span className="cmp-pct">{pct === 0 ? '0%' : sign(pct) + Math.abs(pct) + '%'}</span>
          <span className="b-meter" aria-hidden="true">
            <i style={{ '--v': Math.min(1, Math.abs(pct) / 30) } as CSSProperties} />
          </span>
        </div>
      </header>
      <table className="cmp-table">
        <thead>
          <tr>
            <th scope="col">Stat</th>
            <th scope="col">Equipped</th>
            <th scope="col">Candidate</th>
            <th scope="col">Delta</th>
          </tr>
        </thead>
        <tbody>
          <tr className="cmp-head" data-dir={dir}>
            <th scope="row">Item power</th>
            <td>
              <span className="cmp-v">{pe}</span>
            </td>
            <td>
              <span className="cmp-v b-tick" key={pw}>
                {pw}
              </span>
            </td>
            <td>
              <DeltaPill delta={pw - pe} />
            </td>
          </tr>
          {rows.map((r) => (
            <tr key={r.key} data-dir={r.delta > 0 ? 'up' : r.delta < 0 ? 'down' : 'flat'} className={!r.cd ? 'cmp-lost' : !r.eq ? 'cmp-new' : ''}>
              <th scope="row">
                <span className={!r.cd ? 'b-lost' : ''}>{r.label}</span>
                {!r.eq && <span className="cmp-tag"> new</span>}
              </th>
              <td className={!r.cd ? 'b-lost' : ''}>
                <Val c={r.eq} flat={r.flat} alt={alt} />
              </td>
              <td>
                <Val c={r.cd} flat={r.flat} alt={alt} />
              </td>
              <td>
                <Delta flat={r.flat} v={r.delta} />
              </td>
            </tr>
          ))}
          {sockets && (
            <tr data-dir="flat">
              <th scope="row">Sockets</th>
              <td>
                <Wells ids={dots(worn)} />
              </td>
              <td>
                <Wells ids={dots(item)} />
              </td>
              <td>
                <span className="cmp-d" data-dir="flat">{'\u2013'}</span>
              </td>
            </tr>
          )}
          {sets && (
            <tr data-dir="flat">
              <th scope="row">Set pieces</th>
              <td>{worn.setId ? <SetCell j={j} item={worn} at={at} /> : <span className="cmp-none">&mdash;</span>}</td>
              <td>{item.setId ? <SetCell j={j} item={item} at={at} /> : <span className="cmp-none">&mdash;</span>}</td>
              <td>
                <span className="cmp-d" data-dir="flat">{'\u2013'}</span>
              </td>
            </tr>
          )}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="cmp-empty">
                No stat family differs.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {(pe_ || pc_) && (
        <div className="cmp-pow">
          <div className="cmp-sec">Power</div>
          <div className="cmp-pcol">
            <div className={pe_ ? '' : 'cmp-none'}>
              {pe_ ? (
                <>
                  <b>{pe_.name}</b>
                  {pe_.lines.map((l, i) => (
                    <div key={i}>{l}</div>
                  ))}
                </>
              ) : (
                '\u2014'
              )}
            </div>
            <div className={pc_ ? 'cmp-cand' : 'cmp-none'}>
              {pc_ ? (
                <>
                  <b>{pc_.name}</b>
                  {pc_.lines.map((l, i) => (
                    <div key={i}>{l}</div>
                  ))}
                </>
              ) : (
                '\u2014'
              )}
            </div>
          </div>
        </div>
      )}
      {flavour && <div className="cmp-flav">{flavour}</div>}
      <footer className="cmp-foot">
        <span>
          <kbd className="b-key">Alt</kbd> tiers
        </span>
      </footer>
    </section>
  )
}

function Wells({ ids }: { ids: readonly (string | null)[] }) {
  return ids.length ? (
    <span className="cmp-wells" role="img" aria-label={`${ids.filter(Boolean).length} of ${ids.length} sockets filled`}>
      {ids.map((id, i) => (
        <i key={i} className={id ? 'on' : ''} />
      ))}
    </span>
  ) : (
    <span className="cmp-none">&mdash;</span>
  )
}

function SetCell({ j, item, at }: { j: WornJ; item: ItemInstance; at: Slot }) {
  const set = item.setId ? SET_BY_ID[item.setId] : undefined
  return set ? (
    <span className="cmp-v">
      {set.allowedBases.length ? setCount(j, item, at) + '/' + set.allowedBases.length : ''}
    </span>
  ) : null
}
