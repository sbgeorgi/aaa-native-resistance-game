import { useEffect, useRef, useState } from 'react'
import { Anchor, ArrowLeft, ArrowRight, Fish as FishIcon, Flame, Medal, ShipWheel, Target, Waves, Wind } from 'lucide-react'
import { Key } from '@/ui/Ornaments'
import type { Simulation } from '@/game/simulation'
import { SHOTS } from '@/game/water/gunnery'
import { MEDALS } from '@/game/water/regatta'
import { CRAFT_INFO, craftShare, levelOf, type Craft } from '@/game/water/skills'
import { weigh } from '@/game/water/species'
import { angle, clamp, delta, dist } from '@/game/world'
import './water.css'

const secs = (t: number) => (t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : t.toFixed(1))

/** The beat of paddle, arm or fin: tap when the light crosses the notch */
function Beat({ s, word }: { s: Simulation; word: string }) {
  const k = s.water.stroke, w = s.water.window, fresh = k.since < 0.35
  return (
    <div className={'wh-beat' + (fresh ? (k.last < 0 ? ' miss' : k.last > 0.8 ? ' perfect' : ' good') : '')} aria-hidden>
      <div className="wh-track">
        <i className="wh-notch" style={{ width: `${w * 200}%` }} />
        <i className="wh-light" style={{ left: `${50 + k.off * 100}%` }} />
      </div>
      <div className="wh-rhythm"><i style={{ width: `${k.rhythm * 100}%` }} /></div>
      <small>
        <Key>{s.key('sprint')}</Key> {fresh ? (k.last < 0 ? 'Off the beat' : k.last > 0.8 ? 'Clean stroke' : 'Good') : `${word} on the light`}
      </small>
    </div>
  )
}

function Race({ s }: { s: Simulation }) {
  const r = s.water.regatta.run!, t = r.trial, n = t.marks.length, dive = t.kind === 'dive', left = Math.ceil(-r.t), pace = r.t > 0 && r.next > 0 ? r.splits[r.next - 1] - (t.par[0] * r.next) / n : 0
  const along = (next: number, p: { x: number; z: number }) => {
    const a = next ? t.marks[next - 1] : t.start, b = t.marks[Math.min(next, n - 1)], leg = dist(a, b) || 1
    return clamp((next + clamp(1 - dist(p, b) / leg)) / n)
  }
  const goal = t.marks[r.next], turn = goal ? delta(s.sailing ? s.boatYaw : s.j.yaw, angle(s.j, goal)) : 0
  return (
    <>
      <div className="wh-race">
        <div className="wh-place">
          {t.rivals > 0 ? <><b>{r.place}</b><sup>{['st', 'nd', 'rd', 'th'][r.place - 1]}</sup><small>of {t.rivals + 1}</small></> : <><b>{r.next}</b><small>of {n}</small></>}
        </div>
        <div className="wh-clock">
          <span>{t.name}</span>
          <strong>{r.t < 0 ? '0.0' : secs(r.t + r.penalty)}</strong>
          <em className={pace > 0 ? 'slow' : 'fast'}>{r.next > 0 && r.t > 0 ? `${pace > 0 ? '+' : '−'}${Math.abs(pace).toFixed(1)} on gold` : `Gold ${secs(t.par[0])}`}</em>
        </div>
        <div className="wh-gates"><b>{Math.min(r.next + 1, n)}/{n}</b><small>{dive ? 'hoops' : 'gates'}</small></div>
        <div className="wh-course">
          {r.racers.map((o) => <i key={o.name} style={{ left: `${along(o.next, o) * 100}%`, background: '#' + o.color.toString(16).padStart(6, '0') }} title={o.name} />)}
          <i className="me" style={{ left: `${along(r.next, s.j) * 100}%` }} />
        </div>
      </div>
      {goal && Math.abs(turn) > 0.5 && r.t > 0 && <div className={'wh-turn ' + (turn > 0 ? 'right' : 'left')}>{turn > 0 ? <ArrowRight /> : <ArrowLeft />}<span>{Math.round(dist(s.j, goal))} m</span></div>}
      {r.phase === 'count' && left <= 3 && <div className="wh-count" key={left}>{left}</div>}
      {r.phase === 'go' && r.t < 0.9 && <div className="wh-count go">Go</div>}
      <ul className="wh-chips">
        {s.water.regatta.boost > 0 && <li className="hot"><Flame /> Surge</li>}
        {r.draft > 0.3 && <li><Wind /> In her wash</li>}
        {s.sailing && s.water.surf > 0.55 && <li className="hot"><Waves /> Riding the swell</li>}
        {s.sailing && s.water.surf < -0.6 && <li className="cold"><Waves /> Climbing</li>}
      </ul>
    </>
  )
}

function Outcome({ s }: { s: Simulation }) {
  const r = s.water.regatta.result!
  return (
    <div className={'wh-result m' + r.medal} role="status">
      <Medal />
      <small>{r.trial.name}</small>
      <h3>{r.medal ? `${MEDALS[r.medal]}` : 'No medal'}</h3>
      <strong>{secs(r.time)}</strong>
      <p>
        {r.of > 1 ? `${['First', 'Second', 'Third', 'Fourth'][r.place - 1]} of ${r.of}` : 'Descent complete'}
        {r.penalty > 0 && ` · +${r.penalty} s penalty`}
        {r.best && ' · your best'}
      </p>
      <p className="pay">{r.gold} guanín{r.medal > r.was && r.medal === 3 ? ' · sunstone' : ''}</p>
      {r.medal < 3 && <em>{MEDALS[r.medal + 1]} at {secs(r.trial.par[2 - r.medal])}</em>}
    </div>
  )
}

function Fishing({ s }: { s: Simulation }) {
  const a = s.water.angling, h = a.hooked, key = s.key('tidecall')
  if (a.phase === 'landed' && a.last) {
    const c = a.last
    return (
      <div className="wh-catch" role="status">
        <small>{c.legend ? 'A legend of the isles' : c.first ? 'First landed' : c.record ? 'New best' : c.fish.taino}</small>
        <h3>{c.legend?.name ?? c.fish.name}</h3>
        <strong>{weigh(c.kg)} <i>·</i> {Math.round(c.long * 100)} cm</strong>
        <em>{c.fish.latin}</em>
        <p>{c.legend?.tale ?? c.fish.note}</p>
      </div>
    )
  }
  if (a.phase === 'fight' && h) {
    const load = clamp(h.load, 0, 1.15) / 1.15, lean = h.mood === 'spent' ? 0 : -h.side, right = lean > 0
    const say = h.mood === 'leap' ? `It leaps · ${s.key('back')} to give line` : h.mood === 'dive' ? 'It dives for the rocks · hold it' : h.mood === 'run' ? 'It runs · let it take line' : h.mood === 'spent' ? 'Spent · bring it in' : 'It circles · gain line'
    return (
      <div className={'wh-fight ' + h.mood + (h.load > 0.9 ? ' red' : h.load < 0.09 ? ' slack' : '')}>
        <svg viewBox="0 0 240 132" aria-hidden>
          <path className="arc" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} />
          <path className="arc slackzone" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} strokeDasharray="8 100" />
          <path className="arc sweet" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} strokeDasharray="0 26 40 100" />
          <path className="arc danger" d="M20 122 A100 100 0 0 1 220 122" pathLength={100} strokeDasharray="0 78 22 100" />
          <path className="wh-needle" d="M120 116 L30 122 L120 128 Z" transform={`rotate(${load * 180} 120 122)`} />
          <circle cx="120" cy="122" r="8" className="wh-hub" />
        </svg>
        <div className="wh-line"><b>{h.out.toFixed(0)}</b> m out</div>
        <div className="wh-bar" title="Its strength"><i style={{ width: `${h.breath * 100}%` }} /></div>
        <p>{say}</p>
        <div className="wh-lean">
          <span className={lean && !right ? 'on' : ''}><ArrowLeft /><Key>{s.key('left')}</Key></span>
          <em>{h.legend ? '???' : h.known || h.breath < 0.4 ? h.fish.name : h.kg > a.line ? 'Something heavy' : 'A fish'}</em>
          <span className={right ? 'on' : ''}><Key>{s.key('right')}</Key><ArrowRight /></span>
        </div>
        <small><Key>{key}</Key> reel · <Key>{s.key('left')} {s.key('right')}</Key> lean against the run · <Key>{s.key('back')}</Key> give line</small>
      </div>
    )
  }
  return (
    <div className="wh-cast">
      {a.phase === 'aim' && <div className="wh-power"><i style={{ height: `${a.power * 100}%` }} /></div>}
      {a.phase === 'take' && <div className="wh-take">Strike!<Key>{key}</Key></div>}
      <small>
        {a.phase === 'ready' && <><Key>{key}</Key> hold to cast, let go at the top of the swing</>}
        {a.phase === 'aim' && 'Let go at the top of the swing'}
        {a.phase === 'wait' && (a.shoal ? 'Over a shoal · wait for the float to go under' : 'Wait for the float to go under · nibbles only tremble it')}
      </small>
    </div>
  )
}

function Lungs({ s }: { s: Simulation }) {
  const w = s.water, max = s.maxBreath, air = s.breath + w.air, of = max + w.airMax, deep = Math.max(0, -s.y), low = s.breath + w.air < 10
  if (!s.diving) return s.swimming && w.calm > 0.05 ? (
    <div className="wh-rest"><i style={{ width: `${w.calm * 100}%` }} /><small>{w.calm >= 1 ? 'Lungs full · dive' : 'Resting · breathe up'}</small></div>
  ) : null
  const c = 2 * Math.PI * 34
  return (
    <div className={'wh-lungs' + (low && !s.deep.endless ? ' low' : '')}>
      <div className="wh-depth">
        <span style={{ top: `${clamp(deep / 28) * 100}%` }}><b>{deep.toFixed(1)}</b> m</span>
        {[5, 10, 15, 20, 25].map((d) => <i key={d} style={{ top: `${(d / 28) * 100}%` }}>{d}</i>)}
      </div>
      <svg viewBox="0 0 84 84" aria-label={`Breath ${Math.ceil(air)} seconds`}>
        <circle cx="42" cy="42" r="34" className="back" />
        <circle cx="42" cy="42" r="34" className="air" strokeDasharray={`${(s.deep.endless ? 1 : clamp(air / of)) * c} ${c}`} />
        {w.air > 0 && <circle cx="42" cy="42" r="28" className="extra" strokeDasharray={`${clamp(w.air / (w.airMax || 1)) * 2 * Math.PI * 28} 400`} />}
        <text x="42" y="47">{s.deep.endless ? '∞' : Math.ceil(air)}</text>
      </svg>
    </div>
  )
}

function Guns({ s }: { s: Simulation }) {
  const g = s.water.guns, foes = s.combat.live.filter((m) => m.boat), all = g.shots()
  return (
    <>
      <div className="wh-guns">
        {([[-1, 'sunburst', 'Port'], [1, 'call', 'Starboard']] as const).map(([side, key, name], n) => (
          <div key={name} className={'wh-bank' + (g.aiming === side ? ' laid' : g.reload[n] > 0 ? ' busy' : ' ready')}>
            <Key>{s.key(key)}</Key><span>{name}</span>
            <i><b style={{ width: `${(1 - g.reload[n] / g.full) * 100}%` }} /></i>
          </div>
        ))}
        <div className="wh-shot">
          <Target /><b>{g.aiming ? `${Math.round(g.range)} m` : SHOTS[g.shot].name}</b>
          <small>{g.aiming ? 'Let go to fire' : all.length > 1 ? <><Key>{s.key('swap')}</Key> {SHOTS[g.shot].hint}</> : 'Hold to lay · let go to fire'}</small>
        </div>
      </div>
      <ul className="wh-foes">
        {foes.map((m) => {
          const v = g.ship(m), d = dist(m, s.j)
          return (
            <li key={m.index} className={(m.wind > 0 ? 'fires ' : '') + (g.boardable(m) ? 'weak' : '')}>
              <header><b>{m.name}</b><em>{Math.round(d)} m</em></header>
              <div><small>Hull</small><i><b style={{ width: `${(m.hp / m.max) * 100}%` }} /></i></div>
              <div className="sails"><small>Sails</small><i><b style={{ width: `${v.sails * 100}%` }} /></i></div>
              <div className="crew"><small>Crew</small><i><b style={{ width: `${v.crew * 100}%` }} /></i></div>
              {m.wind > 0 ? <p>Guns run out · turn away or brace <Key>{s.key('jump')}</Key></p> : g.boardable(m) ? <p>{d < 12 ? <><Key>{s.key('dive')}</Key> board her</> : 'Weak enough to board'}</p> : v.fire > 0 ? <p>Burning</p> : v.holes > 2 ? <p>Taking water</p> : null}
            </li>
          )
        })}
      </ul>
    </>
  )
}

const ICON: Record<Craft, typeof Anchor> = { helm: ShipWheel, angling: FishIcon, swim: Waves, dive: Anchor, gunnery: Target }
function Gain({ s }: { s: Simulation }) {
  const g = s.water.gained
  if (!g || s.time - g.t > 3.4) return null
  const xp = s.water.save.xp[g.craft], Icon = ICON[g.craft], info = CRAFT_INFO[g.craft]
  return (
    <div className={'wh-gain' + (g.up ? ' up' : '')} style={{ ['--craft' as string]: info.color }}>
      <Icon /><span>{info.name} <b>{levelOf(xp)}</b></span><i><b style={{ width: `${craftShare(xp) * 100}%` }} /></i><em>+{Math.round(g.n)}</em>
    </div>
  )
}

/** Everything the water asks the eye to follow. It draws nothing on dry land */
export function WaterHud({ sim: s }: { sim: Simulation }) {
  const w = s.water, race = w.regatta.run, small = s.sailing && s.j.aboard < 4, guns = s.sailing && s.j.aboard >= 4 && s.combat.live.some((m) => m.boat)
  // the beat stays up while you paddle or swim in earnest, and fades when you drift
  const moving = (small || s.swimming) && s.input.z > 0.1 && !s.drowning, [seen, setSeen] = useState(false), idle = useRef(0)
  useEffect(() => {
    if (moving && !seen) setSeen(true)
    if (moving) idle.current = 0
    else if (seen && ++idle.current > 30) setSeen(false)
  })
  if (s.below || s.dying > 0) return null
  return (
    <div className="water-hud">
      {race && <Race s={s} />}
      {w.regatta.result && !race && <Outcome s={s} />}
      {w.angling.active && <Fishing s={s} />}
      {!w.angling.active && !guns && (seen || race) && (small || s.swimming) && !s.drowning && <Beat s={s} word={small ? 'Paddle' : s.diving ? 'Kick' : 'Stroke'} />}
      {s.swimming && !s.drowning && <Lungs s={s} />}
      {guns && <Guns s={s} />}
      <Gain s={s} />
    </div>
  )
}
