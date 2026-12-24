import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Anchor, ArrowLeft, ArrowRight, ArrowUp, Fish as FishIcon, Flame, Medal, Navigation2, ShipWheel, Target, Waves, Wind } from 'lucide-react'
import { Key } from '@/ui/Ornaments'
import type { Simulation } from '@/game/simulation'
import type { Action } from '@/game/catalog'
import { gustAt } from '@/game/marine'
import { SHOTS } from '@/game/water/gunnery'
import { MEDALS, HEATS, behind, inBoat } from '@/game/water/regatta'
import { CRAFT_INFO, craftShare, levelOf, type Craft } from '@/game/water/skills'
import { weigh } from '@/game/water/species'
import { angle, clamp, delta, dist } from '@/game/world'
import './water.css'

const secs = (t: number) => (t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : t.toFixed(1))
/** A gun deck with an enemy to fight */
const gunDeck = (s: Simulation) => s.sailing && s.j.aboard >= 4 && s.combat.live.some((m) => m.boat)
/** Where the thumb buttons are (water.css uses the same query) there are no keys to name */
export const onTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse), (max-width: 680px)').matches
/** The thumb button that does what a key does, as it is written on the button */
function thumb(s: Simulation, a: Action) {
  const rig = s.sailing && s.j.aboard >= 4
  if (rig && (a === 'crouch' || a === 'storm')) return a === 'crouch' ? 'Haul' : 'Ease'
  const names: Partial<Record<Action, string>> = { sprint: s.sailing ? 'Paddle' : s.diving ? 'Kick' : 'Stroke', tidecall: s.water.line.dive ? 'Ears' : s.water.angling.active ? 'Reel' : 'Wave', sunburst: 'Port', call: 'Stbd', jump: s.sailing ? 'Brace' : 'Jump', dive: s.swimming ? 'Dive' : 'Board', eat: 'Eat', interact: 'Tap', dodge: s.diving ? 'Dash' : 'Surge', forward: 'stick up', back: 'stick down', left: 'stick left', right: 'stick right' }
  return names[a] ?? s.key(a)
}
/** The game's own lines name keys: on touch they name the buttons instead. Left and right stay, "A" is a word */
export function plain(s: Simulation, text: string) {
  if (!onTouch()) return text
  text = text.replace(/hold \S+ port\s+\/\s+\S+ starboard/i, 'hold Port or Stbd').replace(/\S+\s{2}Wave strike/, 'Wave strike').replace(/\S+ to clear them/, 'tap Ears to clear them').replace(/\S+ clears your ears/, 'Ears clears them')
  for (const a of ['sunburst', 'call', 'tidecall', 'dive', 'sprint', 'jump', 'forward', 'back', 'eat', 'interact'] as const) text = text.replace(new RegExp(`(?<!\\p{L})${s.key(a).replace(/\W/g, '\\$&')}(?!\\p{L})`, 'gu'), thumb(s, a))
  return text
}
/** A key cap, or on touch the name of the button */
const Cap = ({ s, a }: { s: Simulation; a: Action }) => (onTouch() ? <b>{thumb(s, a)}</b> : <Key>{s.key(a)}</Key>)
/** True while the game's brief is already saying it */
const said = (s: Simulation, start: RegExp) => s.notice.time > 0 && start.test(s.notice.title)

/** Classes for the play HUD around the water HUD: what it has to put away while the sea has the player's attention */
export function seaClass(s: Simulation) {
  const w = s.water, kind = w.regatta.run ? 'race' : w.line.dive ? 'line' : w.angling.active ? 'fish' : gunDeck(s) ? 'guns' : w.busy ? 'guns' : ''
  // nothing can hurt you in a race, on the line or with a rod out: the orbs and the bar step aside
  const calm = kind !== '' && kind !== 'guns' && !s.inBattle && !s.drowning
  return (kind ? ` at-sea sea-${kind}` : '') + (calm ? ' sea-calm' : '') + (w.regatta.result && !w.regatta.run ? ' sea-result' : '')
}

/** The beat of paddle, arm or fin: tap when the light crosses the notch */
function Beat({ s, word }: { s: Simulation; word: string }) {
  const reg = s.water.regatta, run = reg.run, horn = run?.phase === 'count' && run.trial.kind !== 'dive'
  const k = s.water.stroke, w = s.water.window, fresh = k.since < 0.35
  const surge = !!run && inBoat(run.trial), ready = surge && run.phase === 'go' && reg.charge >= 0.5
  return (
    <div className={'wh-beat' + (fresh ? (k.last < 0 ? ' miss' : k.last > 0.8 ? ' perfect' : ' good') : '')} aria-hidden>
      <div className="wh-track">
        <i className="wh-notch" style={{ width: `${w * 200}%` }} />
        <i className="wh-light" style={{ left: `${50 + k.off * 100}%` }} />
      </div>
      <div className="wh-rhythm"><i style={{ width: `${k.rhythm * 100}%` }} /></div>
      {surge && (
        // the surge meter, named (a second bare bar read as more rhythm): past the mark, half of it is yours to spend
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '-3px 26px 4px', color: ready ? '#ffcf62' : '#cfe3e0', font: '800 10px/1 Manrope, sans-serif', textShadow: '0 1px 3px #000' }}>
          <Flame size={12} />SURGE
          <div className="wh-rhythm" style={{ position: 'relative', flex: 1, height: 7, margin: 0 }}>
            <i style={{ width: `${reg.charge * 100}%`, background: ready ? '#ffcf62' : '#6f9aa0' }} />
            <b style={{ position: 'absolute', left: '50%', top: 0, width: 2, height: '100%', background: '#f4ecd9' }} />
          </div>
        </div>
      )}
      <small>
        {fresh && !horn ? (
          <>{!onTouch() && <Cap s={s} a="sprint" />} {k.last < 0 ? 'Off the beat' : k.last > 0.8 ? 'Clean stroke' : 'Good'}</>
        ) : ready ? (
          <>{onTouch() ? 'Tap ' : ''}<Cap s={s} a="dodge" />{onTouch() ? '' : ' Surge'}</>
        ) : onTouch() ? (
          <>Tap <Cap s={s} a="sprint" /> {horn ? 'as the horn sounds' : 'on the light'}</>
        ) : (
          <><Cap s={s} a="sprint" /> {horn ? 'Tap as the horn sounds' : `${word} on the light`}</>
        )}
      </small>
    </div>
  )
}

/** A great ship's sheets: where the wind is, how the sail lies (the light) and where it draws best (the band) */
function Trim({ s }: { s: Simulation }) {
  const m = s.marine, wind = m.wind, off = m.trim - wind.desired, on = m.groove > 0.5
  const word = Math.abs(wind.relative) < 0.55 ? 'In irons · turn off the wind' : !m.manual ? 'The crew trims' : off > 0.05 ? 'Haul in' : off < -0.05 ? 'Ease out' : on ? `In the groove · +${Math.round(m.groove * 12)}%` : 'Hold her there'
  return (
    <div className={'wh-beat wh-trim' + (on ? ' perfect' : '')}>
      <div className="wh-track" aria-hidden>
        <i className="wh-notch" style={{ left: `${wind.desired * 100}%`, width: '14%' }} />
        <i className="wh-light" style={{ left: `${m.trim * 100}%` }} />
      </div>
      <div className="wh-rhythm" aria-hidden><i style={{ width: `${m.groove * 100}%` }} /></div>
      <small>
        <ArrowUp size={14} style={{ rotate: `${wind.relative + Math.PI}rad`, verticalAlign: '-2px' }} aria-label="Wind" /> {word}
        {!onTouch() && <> · <Cap s={s} a="crouch" /> Haul <Cap s={s} a="storm" /> Ease{s.water.regatta.run && <> · <Cap s={s} a="sprint" /> Full sail</>}</>}
      </small>
    </div>
  )
}

function Race({ s }: { s: Simulation }) {
  const r = s.water.regatta.run!, t = r.trial, n = t.marks.length, dive = t.kind === 'dive', boat = inBoat(t) || t.kind === 'fleet', left = Math.ceil(-r.t)
  const pace = r.t > 0 ? behind(r) : 0, gap = r.t > 3 ? s.water.regatta.gap() : null
  const along = (next: number, p: { x: number; z: number }) => {
    const a = next ? t.marks[next - 1] : t.start, b = t.marks[Math.min(next, n - 1)], leg = dist(a, b) || 1
    return clamp((next + clamp(1 - dist(p, b) / leg)) / n)
  }
  const goal = t.marks[r.next], yaw = s.sailing ? s.boatYaw : s.j.yaw, turn = goal ? delta(yaw, angle(s.j, goal)) : 0
  const gust = boat ? gustAt(s.j, s.time) : 0, wind = s.marine.wind
  return (
    <>
      <div className="wh-race wh-plate">
        <div className="wh-place">
          {t.rivals > 0 ? <><b>{r.place}</b><sup>{['st', 'nd', 'rd', 'th'][r.place - 1]}</sup><small>of {t.rivals + 1}</small></> : <><b>{r.next}</b><small>of {n}</small></>}
        </div>
        <div className="wh-clock">
          <span>{t.name}{r.heat > 0 && ` · ${HEATS[r.heat]}`}</span>
          <strong>{r.t < 0 ? '0.0' : secs(r.t + r.penalty)}</strong>
          <em className={pace > 0 ? 'slow' : 'fast'}>{r.next > 0 && r.t > 0 ? `${pace > 0 ? '+' : '−'}${Math.abs(pace).toFixed(1)} on ${r.best ? 'your best' : 'gold'}` : r.best ? `Best ${secs(r.best)}` : `Gold ${secs(t.par[0])}`}</em>
        </div>
        <div className="wh-gates"><b>{Math.min(r.next + 1, n)}<i>/{n}</i></b><small>{dive ? 'hoops' : 'gates'}</small></div>
        <div className="wh-course">
          {r.racers.map((o) => <i key={o.name} style={{ left: `${along(o.next, o) * 100}%`, background: '#' + o.color.toString(16).padStart(6, '0') }} title={o.name} />)}
          <i className="me" style={{ left: `${along(r.next, s.j) * 100}%` }} />
        </div>
        {goal && (
          <div className="wh-nav">
            <span><Navigation2 className="next" style={{ rotate: `${turn}rad` }} /><b>{Math.round(dist(s.j, goal))} m</b></span>
            {boat && <span className={'wind' + (gust > 0.15 ? ' gust' : gust < -0.12 ? ' lull' : '')}><ArrowUp style={{ rotate: `${delta(yaw, wind.from) + Math.PI}rad` }} /><b>{gust > 0.15 ? 'Gust' : gust < -0.12 ? 'Lull' : 'Wind'} {Math.round(wind.strength * (1 + gust))}</b></span>}
            {gap && <span><b>{Math.round(gap.m)} m</b> {gap.ahead ? 'behind' : 'ahead of'} {gap.name}</span>}
          </div>
        )}
      </div>
      {goal && Math.abs(turn) > 0.6 && r.t > 0 && <div className={'wh-turn ' + (turn > 0 ? 'right' : 'left')}>{turn > 0 ? <ArrowRight /> : <ArrowLeft />}<span>{Math.round(dist(s.j, goal))} m</span></div>}
      {r.phase === 'count' && left <= 3 && <div className="wh-count" key={left}>{left}</div>}
      {r.phase === 'go' && r.t < 0.9 && <div className="wh-count go">Go</div>}
      {r.launch && r.t > 0 && r.t < 2.4 && <div className={'wh-cue ' + r.launch}>{{ perfect: 'Perfect start', good: 'Good start', early: 'Too early' }[r.launch]}</div>}
      {t.kind === 'swim' && r.t > 2.4 && goal?.y && !s.diving && dist(s.j, goal) < 18 && <div className="wh-cue good">{!onTouch() && <Key>{s.key('dive')}</Key>} Dive for the hoop</div>}
    </>
  )
}

/** What is happening to your hull or your arms, in one line each */
function Chips({ s }: { s: Simulation }) {
  const w = s.water, r = w.regatta.run
  if (!r) return null
  return (
    <ul className="wh-chips">
      {r.shadow > 0.2 && <li className="warn"><Wind /> Wind shadow · steer clear</li>}
      {w.regatta.boost > 0 && <li className="hot"><Flame /> Surge</li>}
      {r.draft > 0.3 && <li><Wind /> In her wash</li>}
      {r.tide > 0.5 && <li><Waves /> In the tide lane</li>}
      {inBoat(r.trial) && w.surf > 0.55 && <li className="hot"><Waves /> Riding the swell</li>}
      {inBoat(r.trial) && w.surf < -0.6 && <li className="cold"><Waves /> Climbing</li>}
    </ul>
  )
}

function Outcome({ s }: { s: Simulation }) {
  const r = s.water.regatta.result!
  return (
    <div className={'wh-result wh-plate m' + r.medal} role="status">
      <Medal />
      <small>{r.trial.name}{r.heat > 0 && ` · ${HEATS[r.heat]}`}</small>
      <h3>{r.medal ? `${MEDALS[r.medal]}` : 'No medal'}</h3>
      <strong>{secs(r.time)}</strong>
      <p>
        {r.of > 1 ? `${['First', 'Second', 'Third', 'Fourth'][r.place - 1]} of ${r.of}` : 'Descent complete'}
        {r.penalty > 0 && ` · +${r.penalty} s penalty`}
        {r.best && ' · your best'}
      </p>
      {r.of > 1 && (
        <ol style={{ margin: '5px 0 0', padding: 0, listStyle: 'none', fontSize: 12.5, lineHeight: 1.3, fontVariantNumeric: 'tabular-nums' }}>
          {r.table.map((o) => (
            <li key={o.name} style={{ display: 'flex', justifyContent: 'space-between', color: o.me ? 'var(--gold)' : '#dbe4de', fontWeight: o.me ? 700 : 400 }}>
              <span>{o.name}</span>
              <span>{o.out ? '~' : ''}{secs(o.time)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="pay">{r.gold} guanín{r.medal > r.was && r.medal === 3 ? ' · sunstone' : ''}</p>
      {r.medal < 3 ? <em>{MEDALS[r.medal + 1]} at {secs(r.trial.par[2 - r.medal])}</em>
        : r.up ? <em>Next here: the {HEATS[r.heat + 1]}</em>
        : r.of > 1 && r.heat < HEATS.length - 1 && <em>Come first for the next heat</em>}
    </div>
  )
}

const MOODS = { run: 'Runs', dive: 'Dives', leap: 'Leaps', circle: 'Circles', spent: 'Tired' } as const
function Fishing({ s }: { s: Simulation }) {
  const a = s.water.angling, h = a.hooked, touch = onTouch()
  if (a.phase === 'landed' && a.last) {
    const c = a.last, best = s.water.save.fish[c.fish.id]?.best
    return (
      <div className="wh-catch wh-plate" role="status">
        <figure><img src={`/water/log/${c.fish.id}.webp`} alt="" />{c.record && !c.first && <mark>Record</mark>}</figure>
        <small>{c.legend ? 'A legend of the isles' : c.first ? 'First landed' : c.record ? 'New best' : c.fish.taino}</small>
        <h3>{c.legend?.name ?? c.fish.name}</h3>
        <strong>{weigh(c.kg)} <i>·</i> {Math.round(c.long * 100)} cm</strong>
        <p>{c.legend?.tale ?? c.fish.note}</p>
        <em>{c.fish.latin}{!c.record && best ? ` · your best ${weigh(best / 1000)}` : ''}</em>
      </div>
    )
  }
  if (a.phase !== 'fight' || !h) return null
  const load = clamp(h.load, 0, 1.15) / 1.15, lean = h.mood === 'spent' ? 0 : -h.side, right = lean > 0
  const say = h.mood === 'leap' ? `Give line (${touch ? thumb(s, 'back') : s.key('back')}) or it throws the hook` : h.mood === 'dive' ? (h.rocks ? `For the coral · reel or lean ${right ? 'right' : 'left'}` : 'It sounds deep · hold it') : h.mood === 'run' ? (a.tow > 0.4 ? 'It tows you · let it take line' : 'Let it take line') : h.mood === 'spent' ? 'Bring it in' : 'Gain line'
  return (
    <div className={'wh-fight wh-plate m-' + h.mood + (h.load > 0.9 || h.rub > 0.3 ? ' red' : h.load < 0.09 ? ' slack' : '')}>
      <h3>{h.side < 0 && lean !== 0 && <ArrowLeft />}{MOODS[h.mood]}{h.side > 0 && lean !== 0 && <ArrowRight />}</h3>
      <p>{say}</p>
      <div className="wh-arc">
        <svg viewBox="0 0 240 132" aria-hidden>
          <path className="arc" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} />
          <path className="arc slackzone" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} strokeDasharray="8 100" />
          <path className="arc sweet" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} strokeDasharray="0 26 40 100" />
          <path className="arc danger" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} strokeDasharray="0 78 22 100" />
          <path className="wh-needle" d="M120 116 L30 122 L120 128 Z" transform={`rotate(${load * 180} 120 122)`} />
          <circle cx="120" cy="122" r="8" className="wh-hub" />
        </svg>
        <div className="wh-line"><b>{h.out.toFixed(0)}</b> m out</div>
      </div>
      <div className="wh-bar" title="Its strength"><i style={{ width: `${h.breath * 100}%` }} /></div>
      <div className="wh-lean">
        <span className={lean && !right ? 'on' : ''}><ArrowLeft />{!touch && <Key>{s.key('left')}</Key>}</span>
        <em>{h.legend ? '???' : h.known || h.breath < 0.4 ? h.fish.name : h.kg > a.line ? 'Something heavy' : 'A fish'}</em>
        <span className={right ? 'on' : ''}>{!touch && <Key>{s.key('right')}</Key>}<ArrowRight /></span>
      </div>
      <small>{touch ? 'Hold Reel · stick down gives line' : <><Key>{s.key('tidecall')}</Key> reel · <Key>{s.key('back')}</Key> give line</>}</small>
    </div>
  )
}

/** The cast, the wait and the bite sit in the lower stack, so they can never cross the beat or the prompt */
function Cast({ s }: { s: Simulation }) {
  const a = s.water.angling
  if (a.phase !== 'ready' && a.phase !== 'aim' && a.phase !== 'wait' && a.phase !== 'take') return null
  return (
    <div className="wh-cast">
      {a.phase === 'aim' && <div className="wh-power"><i style={{ height: `${a.power * 100}%` }} /></div>}
      {a.phase === 'take' && <div className="wh-take">Strike!<Cap s={s} a="tidecall" /></div>}
      {a.phase !== 'take' && !said(s, /^(Line out|Over the shoal|Hold \S+ to cast)/) && (
        <small>
          {a.phase === 'ready' && <><Cap s={s} a="tidecall" /> hold to cast, let go at the top of the swing</>}
          {a.phase === 'aim' && 'Let go at the top of the swing'}
          {a.phase === 'wait' && (a.shade.on ? <>Its shadow shows its size · <Cap s={s} a="interact" /> leaves it</> : a.shoal ? 'Over a shoal · wait for the float to go under' : 'Wait for the float to go under · nibbles only tremble it')}
        </small>
      )}
    </div>
  )
}

function Rest({ s }: { s: Simulation }) {
  const calm = s.water.calm
  return s.swimming && !s.diving && calm > 0.05 && !s.water.regatta.run ? (
    <div className="wh-rest">{!said(s, /^(Rest to fill|Full lungs)/) && <small>{calm >= 1 ? 'Lungs full · dive' : 'Resting · breathe up'}</small>}<i><b style={{ width: `${calm * 100}%` }} /></i></div>
  ) : null
}

/** The side of a dive: depth tape with its plates, breath, and on the line the ears. Nothing over the middle */
function Depth({ s }: { s: Simulation }) {
  const w = s.water, d = w.line.dive, spot = d ? w.line.spot(d.site, d.hole) : null, plates = spot?.plates ?? [], had = d ? w.line.mark(d.site, d.hole) : undefined, bed = -s.floor(s.j)
  const air = s.breath + w.air, of = s.maxBreath + w.airMax, deep = Math.max(0, -s.y), low = air < 10 && !s.deep.endless
  const run = w.regatta.run, hoop = run?.trial.kind === 'dive' ? Math.max(0, -(run.trial.marks[run.next]?.y ?? 0)) : 0
  const max = plates.length ? Math.ceil((plates[plates.length - 1] + 4) / 5) * 5 : 30, c = 2 * Math.PI * 34
  const at = (m: number) => `${clamp(m / max) * 100}%`
  return (
    <div className={'wh-lungs' + (low ? ' low' : '')}>
      <div className="wh-depth wh-plate">
        <div className="wh-tape">
          {(plates.length ? [] : [5, 10, 15, 20, 25]).map((m) => <i key={m} style={{ top: at(m) }}>{m}</i>)}
          {plates.map((m, k) => <i key={m} className={'plate' + (d && k < d.plate ? ' touched' : '')} style={{ top: at(m) }}>{Math.round(m)}</i>)}
          {hoop > 0 && <u style={{ top: at(hoop) }} title="Next hoop" />}
          {bed > 1 && bed < max && <i title="The sea bed" style={{ top: at(bed), left: 0, right: 0, borderTop: '3px solid #c9a36a' }} />}
          {d && d.low > 0.5 && <s style={{ top: at(d.low) }} title="Deepest this dive" />}
          <span style={{ top: at(deep) }}><b>{deep.toFixed(1)}</b> m</span>
        </div>
        {had && <small className="wh-best">Best {MEDALS[had.medal as 0 | 1 | 2 | 3]}</small>}
        {d?.falling && <small className="wh-best">Falling · save air</small>}
      </div>
      <div className="wh-air">
        <svg viewBox="0 0 84 84" aria-label={`Breath ${Math.ceil(air)} seconds`}>
          <circle cx="42" cy="42" r="34" className="back" />
          <circle cx="42" cy="42" r="34" className="air" strokeDasharray={`${(s.deep.endless ? 1 : clamp(air / of)) * c} ${c}`} />
          {w.air > 0 && <circle cx="42" cy="42" r="28" className="extra" strokeDasharray={`${clamp(w.air / (w.airMax || 1)) * 2 * Math.PI * 28} 400`} />}
          <text x="42" y="47">{s.deep.endless ? '∞' : Math.ceil(air)}</text>
        </svg>
        <small>Breath</small>
        {d && (
          <div className={'wh-ears' + (d.ears > 1.05 ? ' hurt' : d.ears >= 0.5 ? ' now' : '')}>
            <div><i /><b style={{ bottom: `${clamp(d.ears / 1.4) * 100}%` }} /></div>
            <small>{d.ears > 1.05 ? 'Ears hurt' : d.ears >= 0.5 ? <>Clear <Cap s={s} a="tidecall" /></> : 'Ears'}</small>
          </div>
        )}
      </div>
    </div>
  )
}

/** A reload that fills as a ring: port and starboard read at a glance, on your deck and on hers */
function Ring({ share, r = 20 }: { share: number; r?: number }) {
  const c = 2 * Math.PI * r, size = r * 2 + 6, m = size / 2
  return (
    <svg className={'wh-ring' + (share >= 1 ? ' full' : '')} viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
      <circle cx={m} cy={m} r={r} className="back" />
      <circle cx={m} cy={m} r={r} className="load" strokeDasharray={`${clamp(share) * c} ${c}`} transform={`rotate(-90 ${m} ${m})`} />
    </svg>
  )
}

function Foes({ s }: { s: Simulation }) {
  const g = s.water.guns, foes = s.combat.live.filter((m) => m.boat)
  return (
    <ul className="wh-foes">
      {foes.map((m) => {
        const v = g.ship(m), d = dist(m, s.j), full = v.big ? 6.2 : 4.6
        const state = v.run > 0 && v.habit === 'close' ? 'Coming to ram' : v.tangle ? 'Grappled on' : m.wind > 0 ? 'Guns run out' : v.struck ? 'Struck her colours' : g.boardable(m) ? 'Weak enough to board' : v.fire > 0 ? 'Burning' : v.rudder < 0.5 ? 'Rudder shot away' : v.holes > 2 ? 'Taking water' : ''
        return (
          <li key={m.index} className={'wh-plate' + (m.wind > 0 ? ' fires' : '') + (g.boardable(m) ? ' weak' : '')}>
            <header><b>{v.captain ?? m.name}</b><em>{Math.round(d)} m</em></header>
            <i className="hull" title="Hull"><b style={{ width: `${clamp(m.hp / m.max) * 100}%` }} /></i>
            <div className="parts">
              {([['Sails', v.sails], ['Crew', v.crew], ['Rudder', v.rudder]] as const).map(([name, share]) => (
                <span key={name} className={name.toLowerCase()}><small>{name}</small><i><b style={{ width: `${clamp(share) * 100}%` }} /></i></span>
              ))}
            </div>
            <footer>
              <span className="guns" title="Her guns: port and starboard">{[0, 1].map((n) => <Ring key={n} r={6} share={1 - v.reload[n] / full} />)}</span>
              {v.holes > 0 && <span className="holes" title={`${v.holes} holes`}>{Array.from({ length: Math.min(6, v.holes) }, (_, k) => <i key={k} />)}</span>}
              <p>{state}</p>
            </footer>
          </li>
        )
      })}
    </ul>
  )
}

/** The deck's roll under the laid guns: the marker swings toward long as that side rises. The word says when to let go:
 *  marker in the green band (the shot falls where you laid it), or, for those who time the up-roll, while the deck is coming up */
function Roll({ at, up }: { at: number; up?: boolean }) {
  const go = up ?? Math.abs(at) < 0.3
  return (
    <div title="Deck roll" className="wh-gsay" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '5px 14px 7px' }}>
      <b style={{ fontSize: 17, lineHeight: 1.1, color: go ? '#8dffa6' : '#c9d6d2' }}>{go ? 'Fire now' : 'Wait'}</b>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#c9d6d2' }}>
        short
        <i style={{ position: 'relative', display: 'block', width: 190, height: 14, borderRadius: 7, border: '1.5px solid #ecd6a0', background: up ? '#2f9e52' : '#10262e', boxShadow: go ? '0 0 10px #7dff9e' : 'none' }}>
          {up === undefined && <b style={{ position: 'absolute', top: 0, bottom: 0, left: '36.5%', width: '27%', background: go ? '#46d06c' : '#2c7a46' }} />}
          <b style={{ position: 'absolute', top: -5, bottom: -5, width: 7, borderRadius: 4, background: '#fff', border: '1px solid #04141a', left: `calc(${50 + 45 * clamp(at, -1, 1)}% - 4.5px)`, transition: 'left .08s linear' }} />
        </i>
        long
      </span>
    </div>
  )
}

/** Our guns in one slim line above the hot bar; a word over it only when it helps */
function Guns({ s }: { s: Simulation }) {
  const g = s.water.guns, all = g.shots(), touch = onTouch()
  // the how-to is said for the first two fights, the alarms always
  // a browser that blocks storage throws here: the hint then shows every time
  const [fought] = useState(() => { try { return +(localStorage.getItem('tideborn.gunfights') ?? 0) || 0 } catch { return 0 } })
  useEffect(() => { try { localStorage.setItem('tideborn.gunfights', String(fought + 1)) } catch {} }, [fought])
  const uproll = s.water.perk('uproll'), rising = (side: number) => uproll && g.rise * side > 0.004
  const told = g.verdict && s.time - g.verdict.at < 1.8 ? g.verdict : null
  // a ram or a grapple is told once, by the call at the top of the screen and on her plate
  const threat = g.incoming
  const say = threat && g.braced ? <b>Braced</b>
    : threat === 'firing' ? <>Incoming · hold <Cap s={s} a="jump" />{touch ? '' : ' to brace'}</>
    : threat ? <>Turn away, or hold <Cap s={s} a="jump" />{touch ? '' : ' to brace'}</>
    : g.alongside() ? (touch ? 'Board her now' : <><Key>{s.key('dive')}</Key> board her</>)
    : fought < 2 && !said(s, /^(Sea encounter|Hold )/) ? (all.length > 1 ? SHOTS[g.shot].hint : 'Hold a side to lay · let go to fire') : null
  return (
    <div className="wh-guns">
      {told && <small className="wh-gsay" style={{ color: told.n >= 4 ? '#9dffac' : '#fff3d2' }}><b>{told.text}</b>{told.text !== 'No one in the arc' && ` · ${told.n}/6`}</small>}
      {say && <small className="wh-gsay">{say}</small>}
      {g.aiming !== 0 && <Roll at={(g.roll * g.aiming) / 0.04} up={uproll ? rising(g.aiming) : undefined} />}
      <div className="wh-gline wh-plate">
        {([[-1, 'sunburst', 'Port'], [1, 'call', 'Starboard']] as const).map(([side, key, name], n) => {
          const busy = g.reload[n] > 0, reach = busy ? 0 : g.reach(side)
          return <span key={name} className={'wh-bank' + (g.aiming === side ? ' laid' : busy ? ' busy' : reach ? ' ready' : '')} title={`${name} guns ${g.aiming === side ? 'laid' : busy ? 'loading' : reach ? 'in arc' : 'out of arc'}`}>
            <span className="wh-dial"><Ring share={1 - g.reload[n] / g.full} r={9} />{!touch && <Key>{s.key(key)}</Key>}</span>
            {name}{reach > 0 && !g.aiming && <em>{Math.round(reach)} m</em>}
          </span>
        })}
        <div className="wh-shot">
          {g.aiming ? <b>{Math.round(g.range)} m · let go</b> : (
            <ul>
              {all.map((id) => <li key={id} className={id === g.shot ? 'on' : ''}>{SHOTS[id].name.replace(/ ?shot$/i, '')}</li>)}
              {all.length > 1 && !touch && <li className="swap"><Key>{s.key('swap')}</Key></li>}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

const ICON: Record<Craft, typeof Anchor> = { helm: ShipWheel, angling: FishIcon, swim: Waves, dive: Anchor, gunnery: Target }
function Gain({ s }: { s: Simulation }) {
  const g = s.water.gained
  if (!g || s.time - g.t > 3.4) return null
  const xp = s.water.save.xp[g.craft], Icon = ICON[g.craft], info = CRAFT_INFO[g.craft]
  return (
    <div className={'wh-gain wh-plate' + (g.up ? ' up' : '')} style={{ ['--craft' as string]: info.color }}>
      <Icon /><span>{info.name} <b>{levelOf(xp)}</b></span><i><b style={{ width: `${craftShare(xp) * 100}%` }} /></i><em>+{Math.round(g.n)}</em>
    </div>
  )
}

/** Everything the water asks the eye to follow. It draws nothing on dry land */
export function WaterHud({ sim: s, children }: { sim: Simulation; children?: ReactNode }) {
  const w = s.water, race = w.regatta.run, small = s.sailing && s.j.aboard < 4, guns = gunDeck(s), result = !race && !!w.regatta.result
  // the beat stays up while you paddle or swim in earnest, and fades when you drift
  const moving = (small || s.swimming) && s.input.z > 0.1 && !s.drowning, [seen, setSeen] = useState(false), idle = useRef(0)
  useEffect(() => {
    if (moving && !seen) setSeen(true)
    if (moving) idle.current = 0
    else if (seen && ++idle.current > 30) setSeen(false)
  })
  if (s.below || s.dying > 0) return null
  // a great ship out of a fight is sailed on her sheets
  const rig = s.sailing && s.j.aboard >= 4 && !s.inBattle && !guns && !w.angling.active && !s.drowning && (!result || moving)
  return (
    <div className={'water-hud' + seaClass(s)}>
      {race && <Race s={s} />}
      {result && <Outcome s={s} />}
      {w.angling.active && <Fishing s={s} />}
      <div className="wh-stack">
        {/* one column from the dock up: hull and arms, the cast, the rest, the beat and its hint, the prompt, the guns */}
        <Chips s={s} />
        {w.angling.active && <Cast s={s} />}
        <Rest s={s} />
        {!w.angling.active && !guns && (seen || race) && (!result || moving) && (small || s.swimming) && !s.drowning && <Beat s={s} word={small ? 'Paddle' : s.diving ? 'Kick' : 'Stroke'} />}
        {rig && <Trim s={s} />}
        {children}
        {guns && <Guns s={s} />}
      </div>
      {s.swimming && !s.drowning && (s.diving || w.line.dive) && <Depth s={s} />}
      {guns && <Foes s={s} />}
      <Gain s={s} />
    </div>
  )
}
