import { Anchor, Check, Circle, Fish as FishIcon, Lock, Sailboat, ShipWheel, Swords, Waves } from 'lucide-react'
import type { Engine } from '@/game/engine'
import type { Journey } from '@/game/journey'
import { CRAFT_CAP, CRAFT_INFO, CRAFTS, craftShare, craftXpAt, freshSea, levelOf, type Craft } from '@/game/water/skills'
import { FISHES, LEGENDS, weigh } from '@/game/water/species'
import { HUNTS } from '@/game/water/waters'
import { trialsOf, type Trial } from '@/game/water/regatta'
import { islands } from '@/game/world'
import './water.css'

const secs = (t: number) => (t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : `${t.toFixed(1)} s`)
const LOOK = {
  sail: { craft: 'helm', tag: 'Regatta', Icon: Sailboat }, tour: { craft: 'helm', tag: 'Grand tour', Icon: ShipWheel },
  swim: { craft: 'swim', tag: 'Open-water swim', Icon: Waves }, dive: { craft: 'dive', tag: 'Freedive', Icon: Anchor },
} as const
const tint = (c: Craft) => ({ ['--craft' as string]: CRAFT_INFO[c].color })

function TrialCard({ t, game, go }: { t: Trial; game: Engine; go: (fn: () => void) => void }) {
  const w = game.sim.water, had = w.save.trials[t.id], look = LOOK[t.kind], shut = w.regatta.locked(t), medal = had?.medal ?? 0
  return (
    <article className="trial" style={tint(look.craft)}>
      <look.Icon />
      <small>{look.tag} · {Math.round(t.length)} m</small>
      <h3>{t.name}</h3>
      <p>{t.blurb}</p>
      <div className="pars">
        {(['g', 's', 'b'] as const).map((k, n) => (
          <span key={k} className={medal >= 3 - n ? 'won' : ''}><i className={k} />{secs(t.par[n])}</span>
        ))}
        {!!had?.best && <span className="won">Best {secs(had.best)}</span>}
      </div>
      <button disabled={!!shut} onClick={() => go(() => w.regatta.begin(t.id))}>{shut ? shut : had ? 'Go again' : t.kind === 'dive' ? 'Dive' : 'To the start'}</button>
    </article>
  )
}

/** The board on every main island's pier: what the water has to offer here */
export function HarbourBoard({ game, site, close }: { game: Engine; site: number; close: () => void }) {
  const s = game.sim, w = s.water, a = w.ask(site), duties = w.duties(site), master = w.save.master.includes(site), tier = Math.min(3, (w.save.trials[`hunt:${site}`]?.medal ?? 0) + 1), legend = w.legend(site), met = legend && w.save.legends.includes(legend.id)
  // the board closes first: the race, the line and the hunt all start with the world running
  const go = (fn: () => void) => { close(); fn() }
  return (
    <div className="panel-scroll harbour">
      <div className="harbour-head">
        <div>
          <h2>{islands[site].name}</h2>
          <p>{master ? 'They call you Sea Master here. The board is still yours to better.' : 'Do the five things below and this harbour will call you Sea Master.'}</p>
        </div>
        <ul className="duties">{duties.map((d) => <li key={d.id} className={d.done ? 'done' : ''}>{d.done ? <Check /> : <Circle />}{d.name}</li>)}</ul>
      </div>
      <div className="trials">
        {trialsOf(site).map((t) => <TrialCard key={t.id} t={t} game={game} go={go} />)}
        <article className="trial" style={tint('angling')}>
          <FishIcon />
          <small>Fisher’s ask</small>
          <h3>{a.fish.name}, {weigh(a.kg)}</h3>
          <p>
            {a.fish.note} {a.fish.where.includes('flat') ? 'Look in the shallows' : a.fish.where.includes('reef') ? 'Look over the reef' : 'Look in open water'}
            {a.fish.hours === 'dusk' ? ', at dawn or dusk.' : a.fish.hours === 'day' ? ', by day.' : '.'}
          </p>
          <div className="pars"><span className="won">{a.gold} guanín</span><span className="won">Line holds {weigh(w.angling.line)}</span></div>
          <button onClick={() => go(() => { if (w.angling.ready().ok) w.angling.start(); else s.brief('Stand on the pier or in a boat, facing the water', 2.6) })}>Take up a line</button>
        </article>
        <article className="trial" style={tint('gunnery')}>
          <Swords />
          <small>Corsair hunt · {['I', 'II', 'III'][tier - 1]}</small>
          <h3>{HUNTS[tier - 1]}</h3>
          <p>{s.j.ship.type >= 4 ? 'Seen off the harbour. Take your own ship out and clear the water.' : 'Seen off the harbour. The council lends you a ship with twelve guns until the water is clear.'}</p>
          <div className="pars"><span className="won">{Math.round(70 * tier * (1 + site * 0.25))} guanín</span><span className="won">Ship parts</span></div>
          <button onClick={() => go(() => w.hunt(site))}>Cast off</button>
        </article>
        {legend && (
          <article className="trial" style={{ ['--craft' as string]: '#d9c9ff' }}>
            {met ? <Check /> : <Lock />}
            <small>Legend of these waters</small>
            <h3>{legend.name}</h3>
            <p>{legend.tale}</p>
            <div className="pars"><span className="won">{met ? `Taken · ${weigh(legend.kg)}` : `Comes to a shoal for an angler of level ${legend.level}`}</span></div>
          </article>
        )}
      </div>
    </div>
  )
}

/** The journal's Seamanship page: crafts, medals and the angler's log */
export function Seamanship({ j }: { j: Journey }) {
  const v = j.sea ?? freshSea()
  return (
    <div className="panel-scroll harbour">
      <div className="crafts">
        {CRAFTS.map((c) => {
          const info = CRAFT_INFO[c], xp = v.xp[c], l = levelOf(xp)
          return (
            <section key={c} className="craft" style={tint(c)}>
              <header><h3>{info.name}</h3><b>{l}</b><small>{info.by}. {info.per}.</small><small style={{ flex: 'none' }}>{l < CRAFT_CAP ? `${Math.round(xp - craftXpAt(l))} / ${craftXpAt(l + 1) - craftXpAt(l)}` : 'Mastered'}</small></header>
              <div className="bar"><i style={{ width: `${craftShare(xp) * 100}%` }} /></div>
              <ul className="perks">{info.perks.map((p) => <li key={p.id} className={l >= p.level ? 'own' : ''}><b>{p.name} · {p.level}</b>{p.text}</li>)}</ul>
            </section>
          )
        })}
      </div>
      <h2>Harbours</h2>
      <ul className="duties">
        {islands.slice(0, 8).map((a) => {
          const won = ['sail', 'tour', 'swim', 'dive', 'hunt'].reduce((n, k) => n + (v.trials[`${k}:${a.id}`]?.medal ?? 0), 0)
          return <li key={a.id} className={v.master.includes(a.id) ? 'done' : ''}>{v.master.includes(a.id) ? <Check /> : <Circle />}{a.name} · {won}/15</li>
        })}
      </ul>
      <h2>Angler’s log</h2>
      <div className="fishlog">
        {FISHES.map((f) => {
          const had = v.fish[f.id]
          return (
            <figure key={f.id} className={had ? '' : 'unknown'}>
              <img src={`/water/log/${f.id}.webp`} alt="" loading="lazy" />
              <figcaption><b>{had ? f.name : f.taino}</b><small>{had ? `${had.n} landed · best ${weigh(had.best / 1000)}` : `${f.where.map((h) => ({ flat: 'shallows', reef: 'reef', open: 'open water' })[h]).join(', ')}`}</small></figcaption>
            </figure>
          )
        })}
        {LEGENDS.filter((l) => v.legends.includes(l.id)).map((l) => (
          <figure key={l.id}><img src={`/water/log/${l.fish}.webp`} alt="" loading="lazy" /><figcaption><b>{l.name}</b><small>{islands[l.site].name} · {weigh(l.kg)}</small></figcaption></figure>
        ))}
      </div>
    </div>
  )
}
