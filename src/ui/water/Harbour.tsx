import { useState } from 'react'
import { Anchor, Check, Circle, Fish as FishIcon, Lock, Medal, Sailboat, ShipWheel, Swords, Waves } from 'lucide-react'
import type { Engine } from '@/game/engine'
import type { Journey } from '@/game/journey'
import { CRAFT_CAP, CRAFT_INFO, CRAFTS, craftShare, craftXpAt, freshSea, levelOf, type Craft, type SeaSave } from '@/game/water/skills'
import { BAITS, FISHES, LEGENDS, weigh, type Fish } from '@/game/water/species'
import { HUNTS } from '@/game/water/waters'
import { allJobs, boardAt, jobsOf, type Job } from '@/game/water/jobs'
import { HEATS, heatOf, MEDALS, trialsOf, type Trial } from '@/game/water/regatta'
import { islands } from '@/game/world'
import './water.css'

const secs = (t: number) => (t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : `${t.toFixed(1)} s`)
const LOOK = {
  sail: { craft: 'helm', tag: 'Regatta', Icon: Sailboat }, tour: { craft: 'helm', tag: 'Grand tour', Icon: ShipWheel },
  slalom: { craft: 'helm', tag: 'Slalom', Icon: Sailboat }, fleet: { craft: 'helm', tag: 'Great-ship cup', Icon: ShipWheel },
  swim: { craft: 'swim', tag: 'Open-water swim', Icon: Waves }, dive: { craft: 'dive', tag: 'Freedive', Icon: Anchor },
} as const
/** A trial of a kind with no look of its own still gets a card */
const lookOf = (t: Trial) => (LOOK as Partial<Record<string, (typeof LOOK)[keyof typeof LOOK]>>)[t.kind] ?? { craft: t.craft, tag: 'Sea trial', Icon: Sailboat }
const tint = (c: Craft) => ({ ['--craft' as string]: CRAFT_INFO[c].color })
const Won = ({ medal }: { medal: number }) => (medal ? <span className={'won-medal m' + medal} title={MEDALS[medal as 1 | 2 | 3]}><Medal />{MEDALS[medal as 1 | 2 | 3]}</span> : null)

function TrialCard({ t, game, go }: { t: Trial; game: Engine; go: (fn: () => void) => void }) {
  const w = game.sim.water, had = w.save.trials[t.id], look = lookOf(t), shut = w.regatta.locked(t), medal = had?.medal ?? 0, heat = heatOf(had)
  return (
    <article className="trial" style={tint(look.craft)}>
      <small><look.Icon />{look.tag} · {Math.round(t.length)} m{heat > 0 && ` · ${HEATS[heat]}`}<Won medal={medal} /></small>
      <h3>{t.name}</h3>
      <p>{t.blurb}</p>
      <div className="pars">
        {(['g', 's', 'b'] as const).map((k, n) => (
          <span key={k} className={medal >= 3 - n ? 'won' : ''}><i className={k} />{secs(t.par[n])}</span>
        ))}
      </div>
      <footer>
        <button disabled={!!shut} onClick={() => go(() => w.regatta.begin(t.id))}>{shut ? shut : had ? 'Go again' : t.kind === 'dive' ? 'Dive' : 'To the start'}</button>
        {!!had?.best && <em>Best {secs(had.best)}</em>}
      </footer>
    </article>
  )
}

/** One person's ask from the sea, with how far along you are */
function Ask({ job, had }: { job: Job; had: number | undefined }) {
  const paid = had === -1, n = paid ? job.goal : had ?? 0
  return (
    <article className={'job' + (paid ? ' done' : '')} style={tint(job.craft)}>
      <header><b>{job.name}</b><em>{paid ? <><Check /> paid</> : `${job.gold} guanín`}</em></header>
      <p><small>{job.giver}</small> “{paid ? job.thanks : job.text}”</p>
      <footer><i><b style={{ width: `${(n / job.goal) * 100}%` }} /></i><span>{n}/{job.goal}</span></footer>
    </article>
  )
}

/** The board on every main island's pier: what the water has to offer here */
export function HarbourBoard({ game, site, close }: { game: Engine; site: number; close: () => void }) {
  const s = game.sim, w = s.water, a = w.ask(site), duties = w.duties(site), master = w.save.master.includes(site), tier = Math.min(3, (w.save.trials[`hunt:${site}`]?.medal ?? 0) + 1), legend = w.legend(site), met = legend && w.save.legends.includes(legend.id)
  const done = duties.filter((d) => d.done).length, spot = w.line.spot(site), line = w.save.lines?.[`line:${site}`], hunt = w.save.trials[`hunt:${site}`], asks = w.save.asks[site] ?? 0
  // the board closes first: the race, the line and the hunt all start with the world running
  const go = (fn: () => void) => { close(); fn() }
  return (
    <div className="panel-scroll harbour board">
      <header className="harbour-head">
        <h2>{islands[site].name}</h2>
        <div className="master" title={master ? 'Sea Master of this harbour' : 'Do all five and this harbour calls you Sea Master'}>
          <span><b>{master ? 'Sea Master' : `Sea Master ${done}/5`}</b><i><b style={{ width: `${(done / 5) * 100}%` }} /></i></span>
          <ul className="duties">{duties.map((d) => <li key={d.id} className={d.done ? 'done' : ''}>{d.done ? <Check /> : <Circle />}{d.name}</li>)}</ul>
        </div>
      </header>
      <div className="quay">
        <div className="trials">
          {trialsOf(site).map((t) => <TrialCard key={t.id} t={t} game={game} go={go} />)}
          <article className="trial" style={tint('angling')}>
            <small><FishIcon />Fisher’s ask · {a.gold} guanín</small>
            <h3>{a.fish.name}, {weigh(a.kg)}</h3>
            <p>
              {a.fish.where.includes('flat') ? 'Look in the shallows' : a.fish.where.includes('reef') ? 'Look over the reef' : 'Look in open water'}
              {a.fish.hours === 'dusk' ? ', at dawn or dusk.' : a.fish.hours === 'day' ? ', by day.' : '.'} {a.fish.note}
            </p>
            <div className="pars">
              <span className="won">Line holds {weigh(w.angling.line)}</span>
              {!!asks && <span className="won"><Check />{asks} done</span>}
            </div>
            <footer>
              <button onClick={() => go(() => { if (w.angling.ready().ok) w.angling.start(); else s.brief('Stand on the pier or in a boat, facing the water', 2.6) })}>Take up a line</button>
              {legend && <em className="legend" title={legend.tale}>{met ? <Check /> : <Lock />}{met ? `${legend.name} · ${weigh(legend.kg)}` : `${legend.name} · angling ${legend.level}`}</em>}
            </footer>
          </article>
          <article className="trial" style={tint('gunnery')}>
            <small><Swords />Corsair hunt · {['I', 'II', 'III'][tier - 1]}<Won medal={hunt?.medal ?? 0} /></small>
            <h3>{HUNTS[tier - 1]}</h3>
            <p>{s.j.ship.type >= 4 ? 'Seen off the harbour. Take your own ship out and clear the water.' : 'Seen off the harbour. The council lends you a ship with twelve guns until the water is clear.'}{w.bolder(site) > 0 && ' Each win brings them back stronger, and richer.'}</p>
            <div className="pars"><span className="won">{w.bounty(site)} guanín</span><span className="won">Ship parts</span></div>
            <footer>
              <button onClick={() => go(() => w.hunt(site))}>Cast off</button>
              {!!hunt?.best && <em>Best {secs(hunt.best)}</em>}
            </footer>
          </article>
        </div>
        <aside className="jobs">
          <h3>Asked of you</h3>
          {jobsOf(site).map((job) => <Ask key={job.id} job={job} had={w.save.jobs?.[job.id]} />)}
        </aside>
      </div>
      {spot && (
        <section className="deepline" style={tint('dive')}>
          <Anchor />
          <div><h3>The deep line</h3><small>Plates at {spot.plates.map((m) => Math.round(m)).join(' · ')} m. Clear your ears, touch, come back.</small></div>
          <div className="pars">
            {(['g', 's', 'b'] as const).map((k, n) => <span key={k} className={(line?.medal ?? 0) >= 3 - n ? 'won' : ''}><i className={k} />{secs(spot.par[n])}</span>)}
          </div>
          <Won medal={line?.medal ?? 0} />
          <button onClick={() => go(() => { if (!w.line.begin(site)) s.brief('Paddle out to the line buoy to go down', 3) })}>Go down</button>
        </section>
      )}
    </div>
  )
}

/** Side quests taken up anywhere, the ones still open first */
function SeaAsks({ v }: { v: SeaSave }) {
  const taken = allJobs().filter((job) => v.jobs?.[job.id] !== undefined), open = taken.filter((job) => v.jobs![job.id] >= 0), paid = taken.length - open.length
  return (
    <>
      <h2>Asked of you{paid ? <small>{paid} done</small> : null}</h2>
      {open.length ? (
        <div className="jobs wide">{open.map((job) => <Ask key={job.id} job={{ ...job, name: `${job.name} · ${islands[job.site].name}` }} had={v.jobs![job.id]} />)}</div>
      ) : (
        <p className="quiet">{taken.length ? 'Every ask you took up is done.' : 'Read a harbour board on any pier and its people will ask things of you.'}</p>
      )}
    </>
  )
}

/** One harbour's line in the log; it opens to its trials, their times and a mark for the chart */
function HarbourRow({ j, v, site }: { j: Journey; v: SeaSave; site: number }) {
  const [open, setOpen] = useState(false), [, setMarks] = useState(0)
  const a = islands[site], master = v.master.includes(site), label = `${a.name} harbour board`, marked = j.pin?.label === label
  const won = ['sail', 'tour', 'slalom', 'fleet', 'swim', 'dive', 'hunt'].reduce((n, k) => n + (v.trials[`${k}:${site}`]?.medal ?? 0), 0)
  return (
    <li className={master ? 'done' : ''}>
      {/* the courses are only laid out once somebody looks */}
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{master ? <Check /> : <Circle />}{a.name} · {won}/21 medals</summary>
        {open && (
          <>
            <table>
              <tbody>
                {trialsOf(site).map((t) => {
                  const had = v.trials[t.id], heat = heatOf(had)
                  return (
                    <tr key={t.id}>
                      <th>{t.name}{heat > 0 && <small>{HEATS[heat]}</small>}</th>
                      <td>{had?.best ? secs(had.best) : 'not run'}</td>
                      {t.par.map((p, n) => <td key={n} className={(had?.medal ?? 0) >= 3 - n ? 'won' : ''}><i className={'gsb'[n]} />{secs(p)}</td>)}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <button disabled={marked} onClick={() => { j.pin = { ...boardAt(site), label }; setMarks((n) => n + 1) }}>{marked ? 'Marked on the chart' : 'Mark on chart'}</button>
          </>
        )}
      </details>
    </li>
  )
}

const WATERS = { flat: 'shallows', reef: 'reef', open: 'open water' } as const, WHEN = { any: 'any hour', day: 'day', dusk: 'dawn and dusk', night: 'night' } as const
/** Where, when, on what and how deep: what the log knows of a fish nobody has landed yet */
export const fishHint = (f: Fish) => [f.where.map((h) => WATERS[h]).join(', '), WHEN[f.hours], f.bait.map((b) => BAITS[b]).join(', '), `${f.depth[0]}-${f.depth[1]} m`].join(' · ')

/** The journal's Seamanship page: crafts, side quests, medals and the angler's log */
export function Seamanship({ j }: { j: Journey }) {
  const v = j.sea ?? freshSea()
  return (
    <div className="panel-scroll harbour log">
      <div className="crafts">
        {CRAFTS.map((c) => {
          const info = CRAFT_INFO[c], xp = v.xp[c], l = levelOf(xp)
          return (
            <section key={c} className="craft" style={tint(c)}>
              <header><h3>{info.name}</h3><b>{l}</b><small>{info.by}. {info.per}.</small><small className="craft-xp">{l < CRAFT_CAP ? `${Math.round(xp - craftXpAt(l))} / ${craftXpAt(l + 1) - craftXpAt(l)}` : 'Mastered'}</small></header>
              <div className="bar"><i style={{ width: `${craftShare(xp) * 100}%` }} /></div>
              <ul className="perks">{info.perks.map((p) => <li key={p.id} className={l >= p.level ? 'own' : ''}><b>{l >= p.level ? <Check /> : <Lock />}{p.name} · {p.level}</b>{p.text}</li>)}</ul>
            </section>
          )
        })}
      </div>
      <SeaAsks v={v} />
      <h2>Harbours</h2>
      <ul className="harbours">
        {islands.slice(0, 8).map((a) => <HarbourRow key={a.id} j={j} v={v} site={a.id} />)}
      </ul>
      <h2>Angler’s log<small>{FISHES.filter((f) => v.fish[f.id]).length}/{FISHES.length}</small></h2>
      <div className="fishlog">
        {FISHES.map((f) => {
          const had = v.fish[f.id]
          return (
            <figure key={f.id} className={had ? '' : 'unknown'}>
              <img src={`/water/log/${f.id}.webp`} alt="" loading="lazy" />
              <figcaption><b>{had ? f.name : f.taino}</b><small>{had ? `${had.n} landed · best ${weigh(had.best / 1000)}` : fishHint(f)}</small></figcaption>
            </figure>
          )
        })}
        {LEGENDS.filter((l) => v.legends.includes(l.id)).map((l) => (
          <figure key={l.id} className="legend"><img src={`/water/log/${l.fish}.webp`} alt="" loading="lazy" /><figcaption><b>{l.name}</b><small>{islands[l.site].name} · {weigh(l.kg)}</small></figcaption></figure>
        ))}
      </div>
    </div>
  )
}
