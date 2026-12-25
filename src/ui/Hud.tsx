import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Anchor, BookOpen, ChevronDown, ChevronUp, ChevronsDown, Crosshair, Footprints, Map as MapIcon, Menu, Mouse, MoveUp, PackageOpen } from 'lucide-react'
import type { Engine, Frame } from '@/game/engine'
import { has, maxHp, maxSpirit, maxStamina, objective, target, timeStamp } from '@/game/journey'
import { EXTENT, angle, clamp, delta, dist } from '@/game/world'
import { acts, campaign } from '@/game/missions'
import { TIDE_TIERS } from '@/game/progression'
import type { Control, Input } from '@/game/input'
import { FOODS, items, weapons } from '@/game/catalog'
import { RARITY_COLORS } from '@/game/items'
import { STASH_MAX } from '@/game/items/migrate'
import { moveHint, pickTip, zoneHint } from '@/game/ui-rules'
import { ownsNode } from '@/game/skills'
import { GoldDiamond, Key, Sun } from './Ornaments'
import { DelveMap, roman } from './delve/DelveMap'
import { BOON_GLYPH } from './delve/Boon'
import { boonById, omenById } from '@/game/delve/rules'
import { ZoneStar } from './ZoneStar'
import { tellText } from './hud/tell'
import { plain, seaClass, WaterHud } from './water/WaterHud'
import { noteFind } from './delve/finds'
import { header } from '@/game/places'
import { LORE } from '@/game/delve/lore'
import './hud/fight.css'
import { ActionBar, Art, Cool } from './hud/ActionBar'
import { Banner, Board, BossBar, Buffs, DropBanner, Feed, Flow, Streak } from './hud/Notices'
import { Orb } from './hud/Orb'
import { CombatText } from './hud/CombatText'
import { uiZoom } from '@/game/governor'
import { barView, bossOf, compassPins, liftPlates, newGear, pinClass, sawGear, SCHOOL_ART, xpShare } from './hud/view'

function Pad({ input }: { input: Input }) {
  const ref = useRef<HTMLDivElement>(null),
    [d, setD] = useState({ x: 0, y: 0 })
  function move(e: PointerEvent<HTMLDivElement>) {
    const el = ref.current
    if (!el?.hasPointerCapture(e.pointerId)) return
    const rect = el.getBoundingClientRect(),
      x = e.clientX - rect.x - rect.width * 0.5,
      y = e.clientY - rect.y - rect.height * 0.5
    const r = Math.max(rect.width * 0.31, Math.hypot(x, y))
    input.steer(x / r, -y / r)
    // the thumb past the rim sprints, until it comes well back inside
    const out = Math.hypot(x, y) / rect.width
    if (out > 0.5) input.down('sprint')
    else if (out < 0.4) input.up('sprint')
    setD({ x: (x * 34) / r, y: (y * 34) / r })
  }
  function end() {
    input.steer(0, 0)
    input.up('sprint')
    setD({ x: 0, y: 0 })
  }
  return (
    <div
      ref={ref}
      className="stick"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <i style={{ left: 50 + d.x + '%', top: 50 + d.y + '%' }} />
    </div>
  )
}
const DODGE_COST = 18 // simulation.ts refuses a dodge below this (Story mode dodges free)
function Hold({
  input,
  action,
  children,
  label,
  className = '',
  aim = false,
}: {
  input: Input
  action: Control
  children: ReactNode
  label: string
  className?: string
  aim?: boolean // dragging from the button aims the zone (touch Strike and Guard)
}) {
  const origin = useRef<{ x: number; y: number } | null>(null)
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={className}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        if (aim) origin.current = { x: e.clientX, y: e.clientY }
        input.down(action)
      }}
      onPointerMove={(e) => {
        if (origin.current && e.currentTarget.hasPointerCapture(e.pointerId))
          input.thumb(e.clientX - origin.current.x, e.clientY - origin.current.y)
      }}
      onPointerUp={() => {
        origin.current = null
        input.up(action)
      }}
      onPointerCancel={() => {
        origin.current = null
        input.up(action)
      }}
      onLostPointerCapture={() => {
        origin.current = null
        input.up(action)
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  )
}
/** What the water asks of a thumb: the beat, the line, the ears and the two broadsides, on the same input names as the keys */
function SeaButtons({ s }: { s: Engine['sim'] }) {
  const w = s.water, input = s.input, small = s.sailing && s.j.aboard < 4, deck = s.sailing && s.j.aboard >= 4 && s.combat.live.some((m) => m.boat)
  const rig = s.sailing && s.j.aboard >= 4 && !deck && !s.inBattle
  const fishing = w.angling.active, cast = small && !s.inBattle && !w.regatta.run && Math.abs(s.sailSpeed) <= 1.75
  // in a race, on the line or with a rod or guns out, water.css puts the land buttons away: these are then all the thumb has
  const busy = !!(w.regatta.run || w.line.dive || fishing || deck)
  if (!small && !deck && !rig && !s.swimming && !fishing) return null
  return (
    <div className="sea-actions">
      {(fishing || cast) && (
        <Hold input={input} action="tidecall" label={fishing ? 'Cast or reel the line' : 'Take up a line'}>
          {fishing ? 'Reel' : 'Fish'}
        </Hold>
      )}
      {cast && !fishing && (
        <Hold input={input} action="interact" label="Leave the boat">
          Land
        </Hold>
      )}
      {(small || s.swimming) && !fishing && (
        <Hold input={input} action="sprint" label="Stroke on the beat">
          {small ? 'Paddle' : s.diving ? 'Kick' : 'Stroke'}
        </Hold>
      )}
      {small && w.regatta.run && (
        <Hold input={input} action="dodge" label="Spend half the surge meter">
          Surge
        </Hold>
      )}
      {busy && s.swimming && (
        <Hold input={input} action="dive" label={s.diving ? 'Rise' : 'Dive'}>
          {s.diving ? 'Rise' : 'Dive'}
        </Hold>
      )}
      {w.line.dive && (
        <Hold input={input} action="tidecall" label="Clear your ears">
          Ears
        </Hold>
      )}
      {busy && s.diving && (
        <Hold input={input} action="dodge" label="Dash under water">
          Dash
        </Hold>
      )}
      {rig && !fishing && (
        <>
          <Hold input={input} action="storm" label="Ease the sail out">
            Ease
          </Hold>
          <Hold input={input} action="crouch" label="Haul the sail in">
            Haul
          </Hold>
        </>
      )}
      {deck && (
        <>
          <Hold input={input} action="call" label="Lay and fire the starboard guns">
            Stbd
          </Hold>
          <Hold input={input} action="sunburst" label="Lay and fire the port guns">
            Port
          </Hold>
          <Hold input={input} action="jump" label="Brace">
            Brace
          </Hold>
        </>
      )}
    </div>
  )
}
const LEAD_SHOW = 8 // seconds
export function Hud({ engine, frame, coached, seen }: { engine: Engine; frame: Frame; coached: () => void; seen: (tip: string) => void }) {
  const s = engine.sim,
    j = s.j,
    c = s.combat,
    input = s.input,
    // a run has its own goal; the story waypoint would point the needle back at an old spot
    active = s.delve?.run ? s.goal : target(j),
    t = s.task,
    objectiveText = objective(j),
    m = campaign[j.mission],
    compass = Math.round((j.yaw * 180) / Math.PI),
    heading = Math.round(compass / 15) * 15,
    weaponArt = SCHOOL_ART[weapons[j.weapon].school],
    boss = s.inBattle ? bossOf(c.mobs, j) : undefined,
    // the sea-gifted weapon and the tidecall draw on spirit (combat.ts action)
    dry = j.spirit < (c.chain ? 8 : 4) * (1 - c.gear().stats.spiritCostRed / 100),
    fresh = newGear(j),
    share = xpShare(j),
    stormNeed = ownsNode(j, 49) ? 60 : 100,
    floor = s.below ? s.delve : null,
    run = floor?.run // a story visit keeps the mission's own card
  // Phones: the quest card folds to its diamond after LEAD_SHOW s, and unfolds when there is news. A count going up is not news
  const text = run ? floor.objective.text : objectiveText,
    news = [j.mission, run?.depth, run?.seals, ...[text, ...s.errands.view.map((q) => q.name + q.step)].map((v) => v.replace(/\d+/g, ''))].join('|'),
    [lead, setLead] = useState({ news, at: s.time })
  if (lead.news !== news || lead.at > s.time) setLead({ news, at: s.time })
  const folded = s.time - lead.at > LEAD_SHOW
  const bearing = active ? delta(j.yaw, angle(j, active)) : 0,
    offset = clamp(bearing * 38, -48, 48)
  const marker = !s.delve?.run ? frame.marker : active && engine.project(active, Math.max(0.01, s.floor(active)) + 2.06)
  // the next gate of a race carries its own number and distance, out on the water
  const gate = s.water.regatta.goal, gateAt = gate && engine.project(gate, (gate.y || s.surface(gate)) + 3)
  // in a crowded hall plain foes keep their life bar and level but drop the name, so elites stay readable
  const crowd = frame.labels.filter((v) => v.danger).length > 3,
    nameless = (v: (typeof frame.labels)[number]) => crowd && !!v.danger && !v.rank && !v.warning
  const lift =
    typeof window === 'undefined'
      ? []
      : liftPlates(frame.labels.map((v) => (nameless(v) ? { ...v, name: '', tags: undefined } : v)), window.innerWidth / uiZoom(window.innerWidth, window.innerHeight), window.innerHeight / uiZoom(window.innerWidth, window.innerHeight))
  if (run) noteFind(run, s.life.drop, s.time)
  const afloat = (s.swimming || s.sailing) && !s.below && s.dying <= 0
  // a swimmer in mid-stroke is not offered the boat: it comes back the moment the arms rest
  const offered = !!s.prompt && !s.paused && !(s.swimming && s.prompt.label === 'Call your vessel' && (s.input.z > 0.1 || !!s.water.regatta.run))
  const prompt = offered && s.prompt && (
    s.prompt.hold ? (
      <div className="use-prompt">
        <Key>{s.prompt.key}</Key>
        {s.prompt.label}
      </div>
    ) : (
      <button className="use-prompt" onClick={s.prompt.use}>
        <Key>{s.prompt.key}</Key>
        {s.prompt.label}
      </button>
    )
  )
  const note = s.notice.time > 0 ? s.notice.title : '',
    // the boss bar already names the warden
    echo = !!boss && (note === (boss.title ?? boss.name) || note.startsWith(`${boss.title ?? boss.name} · Level`)),
    leash = note.startsWith('They will not leave this room'),
    // a captain's own words say more than the encounter line, which the gun line's hint already carries
    hailed = note.startsWith('Sea encounter') && !!s.life.banner
  // the gauntlet's warning is said once a run
  const [warned, setWarned] = useState<{ run: unknown; id: number } | null>(null)
  if (leash && run && warned?.run !== run) setWarned({ run, id: s.notice.id })
  const repeat = leash && !!warned && warned.run === run && warned.id !== s.notice.id
  const food = FOODS.find((k) => j.inventory[k]),
    bar = barView(s),
    bag = j.stash.length,
    cards = j.cache?.length ?? 0,
    pins = s.below ? [] : s.life.pins(120)
  const picked = pickTip(
    {
      hp: j.hp,
      maxHp: maxHp(j),
      food: !!food,
      shore: s.shoreAhead && !s.prompt, // a use prompt (board, talk) already owns the lower centre
      falling: !s.swimming && !s.glide && s.vy < -1.5 && s.y - s.floor(j) > 2.2,
      glideKnown: has(j, 'echoes_heard'),
      busy: s.inBattle || s.paused || s.dying > 0,
    },
    j.settings.tips ?? [],
    (a) => s.key(a),
  )
  // A tip stays up for 6 s once shown (a fall or a shoreline lasts less), then the settings remember it so it never returns
  const [tip, setTip] = useState(picked)
  if (picked && !tip) setTip(picked)
  const mark = useRef(seen)
  useEffect(() => {
    mark.current = seen
  })
  useEffect(() => {
    if (!tip) return
    const h = window.setTimeout(() => {
      mark.current(tip.id)
      setTip(null)
    }, 6000)
    return () => clearTimeout(h)
  }, [tip])
  const hints = s.time - s.recentMove > 5 || j.playtimeMs < 75000 || s.sailing || s.swimming
  // Where a point sits on the round map: 1.73 m to a percent, held at the rim beyond 71 m
  const spot = (p: { x: number; z: number }) => {
    const a = angle(j, p), d = Math.min(41, dist(j, p) / 1.73)
    return { left: `${50 + Math.sin(a) * d}%`, top: `${50 - Math.cos(a) * d}%` }
  }
  const mapStyle = {
    backgroundImage: 'url(/art/chart.webp)',
    backgroundSize: `${EXTENT / 1.73}% ${EXTENT / 1.73}%`,
    backgroundPosition: `${50 + (100 * j.x) / (EXTENT - 173)}% ${50 + (100 * j.z) / (EXTENT - 173)}%`,
  }

  return (
    <div
      className={
        'hud' +
        (s.inBattle ? ' fighting' : '') +
        (c.vision > 0 ? ' spirit-view' : '') +
        (s.y < -1.72 ? ' underwater' : '') +
        (j.settings.motion ? '' : ' still') +
        (afloat ? ' afloat' : '') +
        seaClass(s)
      }
    >
      <div className="hit-flash" style={{ opacity: clamp(c.flash * 2) }} />
      <div className="sky-shade" />
      <CombatText engine={engine} />
      <div className={'lead' + (folded ? ' folded' : '')}>
      <button className="quest" onClick={() => engine.pause('journal')} aria-label="Open quest journal">
        <span className="chapter-tag">
          <GoldDiamond size={17} />
          {run ? `Depth ${roman(run.depth)}` : m ? acts[m.act] : `${TIDE_TIERS[j.tide.tier].name} Tide`}
          {run && <em>Seals {run.seals}/2</em>}
        </span>
        {!run && <h2>{m?.name ?? 'Open Waters'}</h2>}
        <p>
          {run ? floor.objective.text.replace(/^Tide Seals \d\/2 · /, '') : objectiveText}
          {!run && !j.pin && t && t.count > 1 && (
            <b>
              {j.done + c.mobs.filter((e) => e.hp <= 0).length} / {t.count}
            </b>
          )}
        </p>
        {run && run.omens.length > 0 && (
          <span className="delve-omens">
            {run.omens.map((id) => (
              <i key={id} title={omenById(id)?.text}>
                {omenById(id)?.name}
              </i>
            ))}
          </span>
        )}
      </button>
      <Board sim={s} />
      <button
        className="lead-fold"
        aria-expanded={!folded}
        aria-label={folded ? 'Show quest' : 'Hide quest'}
        onClick={() => setLead({ news, at: folded ? s.time : -Infinity })}
      >
        {folded ? <GoldDiamond size={20} /> : <ChevronUp />}
      </button>
      </div>
      <div className="compass-bar">
        <div className="bearings">
          {Array.from({ length: 11 }, (_, k) => {
            const n = heading + (k - 5) * 15
            const text = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(((n / 45) % 8) + 8) % 8]
            return (
              <span key={k} style={{ left: 50 + (n - compass) * 0.66 + '%' }}>
                {text || '│'}
              </span>
            )
          })}
        </div>
        <i className="compass-tick" />
        {compassPins(pins, j).map(({ pin, at, d }) => (
          <i key={pin.id} className={pinClass(pin)} style={{ left: `${50 + at}%`, backgroundColor: pin.color }} title={`${pin.label} · ${Math.round(d)} m`} />
        ))}
        {active && !s.water.regatta.run && (
          <div className="needle" style={{ left: `${50 + offset}%` }}>
            <GoldDiamond size={17} />
            <em>{Math.round(dist(j, active))} m</em>
          </div>
        )}
      </div>
      <div className="quick-nav">
        <button title={`Atlas (${s.key('atlas')})`} aria-label="Atlas" onClick={() => engine.pause('atlas')}>
          <MapIcon />
        </button>
        <button
          title={`Inventory (${s.key('inventory')})`}
          aria-label={`Inventory, bag ${bag} of ${STASH_MAX}${fresh ? `, ${fresh} new` : ''}${cards ? ', War Cache waiting' : ''}`}
          className={'bag' + (bag >= STASH_MAX - 5 ? ' full' : '')}
          onClick={() => {
            sawGear(j)
            engine.pause('inventory')
          }}
        >
          <PackageOpen />
          {fresh > 0 && <mark>{fresh}</mark>}
          <em>
            {bag}/{STASH_MAX}
          </em>
          {cards > 0 && <i />}
        </button>
        {j.sea && !s.below && !s.water.busy && (
          <button title="Seamanship" aria-label="Seamanship" onClick={() => { if (!s.paused) (s.store(), s.menu({ type: 'harbour', value: -1 })) }}>
            <Anchor />
          </button>
        )}
        <button title="Pause" aria-label="Pause" onClick={() => engine.pause('pause')}>
          <Menu />
        </button>
      </div>
      {marker && marker.visible && !s.water.regatta.run && !s.water.angling.active && (j.settings.labels || c.vision > 0) && !s.inBattle && marker.d > 2 && (
        <div
          className={'objective-marker' + (j.pin ? ' pinned' : '')}
          style={{ left: marker.x * 100 + '%', top: marker.y * 100 + '%' }}
        >
          <GoldDiamond size={26} />
          <ChevronDown size={18} />
        </div>
      )}
      {gateAt && gateAt.visible && gateAt.d >= 8 && (
        <div className="gate-tag" style={{ left: gateAt.x * 100 + '%', top: `max(${gateAt.y * 100}%, 126px)` /* never under the race panel */ }}>
          {s.water.regatta.run!.next + 1}/{s.water.regatta.run!.trial.marks.length} · {gateAt.d} m
        </div>
      )}
      {frame.labels.map((v, k) => {
        const up = lift[k]
        // the top bar carries this foe's name and life; its plate keeps only the attack warning
        const barred = !!boss && v.danger && v.health === boss.hp / boss.max && v.name === (boss.title ?? boss.name)
        if (barred && !v.warning && !v.tell) return null
        const tell = v.tell, cue = tell && tellText(tell, c)
        return (
        <div
          className={'actor-label' + (v.warning ? ' hostile' : v.color ? ' loot' : '') + (v.rank ? ' ' + v.rank : '') + (nameless(v) ? ' nameless' : '')}
          key={k}
          style={{
            left: v.x * 100 + '%',
            top: v.y * 100 + '%',
            color: v.color,
            // A drop's plate shifts with its position, so a long name never leaves the screen.
            translate: v.color ? `${-v.x * 100}% -100%` : up ? `-50% calc(-100% - ${up}px)` : undefined,
          }}
        >
          {tell && <span className={`actor-tell tell-${cue!.kind}`}>{cue!.text}</span>}
          {barred ? (
            !tell && <span>!</span>
          ) : (
            <>
              <span>
                {v.warning && !tell ? '! ' : ''}
                {v.focused && <span className="actor-focus" aria-label="Focused target">&#9671;</span>}
                {v.level !== undefined && <em className={v.threat}>{v.level}</em>}
                {!nameless(v) && v.name}
              </span>
              {v.tags && <small>{v.tags}</small>}
              {v.danger && (
                <i>
                  <b style={{ width: 100 * (v.health || 0) + '%' }} />
                </i>
              )}
            </>
          )}
        </div>
        )
      })}
      {(c.guard || c.charge > 0 || s.first) && (
        <div className="crosshair">
          <i style={{ scale: 1 + clamp(c.charge) }} />
        </div>
      )}
      {/* afloat, the prompt is a line of the water's own column, so nothing lies on it */}
      <WaterHud sim={s}>{afloat && prompt}</WaterHud>
      {s.inBattle && !s.sailing && <ZoneStar c={c} showText={!frame.labels.some((v) => v.tell && v.warning)} />}
      <BossBar sim={s} />
      <Banner
        sim={s}
        // a room's title never crosses a boss fight, and the warden's room is not announced again over its body
        hide={(b) => !!floor && b.sub === header(j.cave) && (!!boss || (floor.warden?.alive === false && b.title === LORE[j.cave]?.rooms.boss))}
      />
      <Streak sim={s} />
      <Flow sim={s} />
      <div className="chart-corner">
        <button
          className={'hud-map' + (floor ? ' delving' : '')}
          aria-label={floor ? 'Floor chart' : 'World atlas'}
          style={s.below ? {} : mapStyle}
          onClick={() => engine.pause('atlas')}
        >
          {floor ? (
            <>
              <DelveMap sim={s} />
              <em>N</em>
              <i style={{ rotate: `${j.yaw}rad` }} />
            </>
          ) : s.below ? (
            <Sun />
          ) : (
            <>
              <em>N</em>
              <i style={{ rotate: `${j.yaw}rad` }} />
              {active && (
                <span style={spot(active)}>
                  <GoldDiamond size={12} />
                </span>
              )}
              {pins
                .filter((p) => (p.state === 'live' || dist(j, p) < 71) && !s.wilds.nearby.some((w) => w.id === p.id))
                .map((p) => (
                  <b key={p.id} className={pinClass(p)} style={{ ...spot(p), backgroundColor: p.color }} />
                ))}
              {s.groundItems.map(({ item, x, z }) =>
                item.rarity === 'normal' || item.rarity === 'magic' || dist(j, { x, z }) > 71 ? null : (
                  <b key={item.uid} className="mark g-loot" style={{ ...spot({ x, z }), backgroundColor: RARITY_COLORS[item.rarity].hex }} />
                ),
              )}
              {c.mobs.map((e, k) => (e.hp > 0 && dist(j, e) < 71 ? <b key={k} className="pack" style={spot(e)} /> : null))}
              {s.wilds.nearby.map((w) => (
                <b key={w.id} className={w.kind + (s.wilds.state(w.id) === 'spent' ? ' spent' : '')} style={spot(w)} />
              ))}
              {s.packs.nearby.map((p) => (
                <b key={p.spot.id} className={'pack ' + (p.rank ?? '')} style={spot(p.foes[0] ?? p.spot)} />
              ))}
            </>
          )}
        </button>
        <h3>{s.landName}</h3>
        <div className="hud-clock">
          {timeStamp(j)} <b>·</b> {s.weather}
        </div>
      </div>
      <div className="spoils">
        <DropBanner sim={s} />
        <Feed sim={s} />
      </div>
      <div className="dock">
        <Orb kind="life" name="Vitality" value={j.hp} max={maxHp(j)} still={!j.settings.motion} />
        <div className="dock-mid">
          <div className="buff-row">
            <Buffs sim={s} />
            {run && run.boons.length > 0 && (
              <ul className="buffs delve-boons" aria-label="Boons">
                {[...new Set(run.boons)].map((id) => {
                  const b = boonById(id),
                    n = run.boons.filter((x) => x === id).length
                  if (!b) return null
                  const Glyph = BOON_GLYPH[b.school],
                    label = `${b.name}${n > 1 ? ` ×${n}` : ''}: ${b.text}`
                  return (
                    <li key={id} data-school={b.school} title={label} aria-label={label}>
                      <Glyph aria-hidden />
                      {n > 1 && <b>{n}</b>}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <div className="gear-title">
            {s.sailing
              ? s.riding + ' · ' + Math.ceil(j.hull) + ' hull'
              : s.swimming
                ? s.diving
                  ? (s.deep.endless
                      ? 'Calm sea'
                      : s.deep.air
                        ? 'Breathing'
                        : (s.breath <= 6 ? 'Surface now · ' : s.breath <= 15 ? 'Low breath · ' : 'Breath · ') + Math.ceil(s.breath) + ' s') +
                    ` · ${Math.max(0, Math.round(-s.y))} m`
                  : 'Swimming'
                : s.climb
                  ? 'Climbing'
                  : c.guard
                    ? 'Guarding'
                    : j.weapon === 0 && c.chain
                      ? 'Stormsong'
                      : weapons[j.weapon].name}
          </div>
          <div
            className={'stamina' + (j.stamina < DODGE_COST && j.settings.difficulty !== 'Story' ? ' short' : '')}
            role="meter"
            aria-label="Stamina"
            aria-valuemin={0}
            aria-valuemax={Math.round(maxStamina(j))}
            aria-valuenow={Math.round(j.stamina)}
            title={`Stamina ${Math.round(j.stamina)} / ${Math.round(maxStamina(j))}`}
          >
            <i style={{ width: 100 * clamp(j.stamina / maxStamina(j)) + '%' }} />
          </div>
          <div className="powers">
            <ActionBar sim={s} view={bar} />
            <div className="gifts">
              {food && !bar.some((v) => v.id === food) && (
                <Hold
                  input={input}
                  action="eat"
                  label={`Eat · ${items[food].name} ×${j.inventory[food]}`}
                  className={'quick-food' + (j.hp < maxHp(j) * 0.5 ? ' low' : '')}
                >
                  <Art id={food} />
                  <b>{j.inventory[food]}</b>
                  <em>{s.key('eat')}</em>
                </Hold>
              )}
              <button
                className={'equipped' + (j.weapon === 0 && dry && !s.sailing ? ' dry' : '')}
                title={`Change equipment · ${weapons[j.weapon].name}`}
                aria-label={`Change equipment · ${weapons[j.weapon].name}${s.sailing ? '' : ' (' + s.key('swap') + ')'}`}
                onClick={() => {
                  input.cycle()
                }}
              >
                <Art skill={s.sailing ? 'anchor' : weaponArt} />
                {!s.sailing && <em>{s.key('swap')}</em>}
              </button>
              {has(j, 'p_drowned') && (
                <Hold input={input} action="tidecall" label="Tidecall" className={dry && !s.sailing ? 'dry' : ''}>
                  <Art skill="wave" />
                  <em>{s.key('tidecall')}</em>
                </Hold>
              )}
              {(s.flashback || has(j, 'court_aroa')) && (
                <Hold input={input} action="sunburst" label="Sunburst">
                  <Art skill="sun" />
                  <Cool left={c.cool.sunburst} />
                  <em>{s.key('sunburst')}</em>
                </Hold>
              )}
              {has(j, 'p_tideborn') && (
                <Hold input={input} action="vision" label="Spirit vision">
                  <Art skill="eye" />
                  <Cool left={c.cool.vision} />
                  <em>{s.key('vision')}</em>
                </Hold>
              )}
              {has(j, 'council_three') && (
                <Hold input={input} action="call" label="Conch call">
                  <Art skill="call" />
                  <Cool left={c.cool.call} />
                  <em>{s.key('call')}</em>
                </Hold>
              )}
              {has(j, 'herald_pact') && (
                <Hold input={input} action="storm" label={`Unbound storm ${Math.floor(j.storm)}%`} className={j.storm < stormNeed ? 'dry' : ''}>
                  <Art skill="vortex" />
                  <Cool left={c.cool.storm} />
                  <b>{Math.floor(j.storm)}%</b>
                  <em>{s.key('storm')}</em>
                </Hold>
              )}
            </div>
          </div>
          <div
            className="xp"
            role="meter"
            aria-label="Experience"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(share * 100)}
            title={`Level ${j.level} · ${Math.round(share * 100)}% to the next`}
          >
            <i style={{ width: share * 100 + '%' }} />
          </div>
        </div>
        <Orb kind="spirit" name="Spirit" value={j.spirit} max={maxSpirit(j)} still={!j.settings.motion} />
      </div>
      {!afloat && prompt}
      {t?.kind === 'race' && (
        <div className="race-timer">
          <span>First Catch</span>
          <b>{(s.time - s.raceTime).toFixed(1)} s</b>
        </div>
      )}
      {note && !echo && !repeat && !hailed && (
        // a temple's own name on arrival is already under the floor chart
        <div className={'game-toast' + (floor && note === s.landName ? ' arrival' : '') + (leash ? ' coach-line' : '') + (s.notice.title.startsWith('“') ? ' spoken' : '')} key={s.notice.id} role="status" aria-live="polite">
          {plain(s, note)}
        </div>
      )}
      {tip && <div className="hints tip" role="status">{tip.text}</div>}
      {hints && (
        <div className="hints">
          {s.inBattle && s.sailing ? (
            <>
              <span>
                <Key>
                  {s.key('sunburst')} {s.key('call')}
                </Key>{' '}
                {j.aboard < 4 ? 'Gifts' : 'Hold to lay guns'}
              </span>
              <span>
                <Key>{s.key('jump')}</Key> Brace
              </span>
              <span>
                <Key>{j.aboard < 4 ? s.key('tidecall') : s.key('eat')}</Key> {j.aboard < 4 ? 'Wave strike' : 'Patch the hull'}
              </span>
              <span>
                <Key>{s.key('dive')}</Key> Board when she is weak
              </span>
            </>
          ) : s.inBattle ? (
            <>
              <span>
                <Mouse /> Strike · hold to charge
              </span>
              <span>
                <Key>Right-click</Key> Guard
              </span>
              <span>
                <Key>{s.key('dodge')}</Key> Dodge
              </span>
              <span>
                <Key>{s.key('lock')}</Key> Focus
              </span>
              <span>
                <Key>{s.key('target')}</Key> Next foe
              </span>
              <span>
                <Key>{zoneHint()}</Key> Zones
              </span>
            </>
          ) : s.sailing ? (
            <>
              <span>
                <Key>
                  {s.key('forward')} {s.key('back')}
                </Key>{' '}
                Sail
              </span>
              <span>
                <Key>
                  {s.key('left')} {s.key('right')}
                </Key>{' '}
                Steer
              </span>
              <span>
                <Key>{s.key('sprint')}</Key> {j.aboard < 4 ? 'Tap on the beat' : 'Full sail'}
              </span>
              <span>
                <Key>{s.key('atlas')}</Key> Map
              </span>
            </>
          ) : (
            <>
              <span>
                <Key>{moveHint(j.settings.binds)}</Key> Move
              </span>
              <span>
                <Mouse /> Drag to look
              </span>
              <span>
                <Key>{s.key(s.swimming ? 'dive' : 'interact')}</Key> {s.diving ? 'Rise' : s.swimming ? 'Dive' : 'Interact'}
              </span>
              <span>
                <Key>{s.key('atlas')}</Key> Map
              </span>
            </>
          )}
        </div>
      )}
      <div className="touch-controls">
        <Pad input={input} />
        <div className="touch-actions">
          {s.inBattle && !s.swimming && !s.sailing && !s.glide && !s.climb && (
            <Hold input={input} action="kick" label="Front kick" className="touch-kick">
              <Footprints />
            </Hold>
          )}
          <Hold input={input} action={s.swimming ? 'dive' : 'jump'} label={s.diving ? 'Rise' : s.swimming ? 'Dive' : 'Jump'}>
            <MoveUp />
          </Hold>
          <Hold input={input} action="dodge" label="Dodge">
            <Art skill="dash" />
          </Hold>
          <Hold input={input} action="guard" label="Guard · drag to aim" aim>
            <Art skill="aegis" />
          </Hold>
          <Hold input={input} action="attack" label="Strike · drag to aim" aim>
            <Art skill={weaponArt} />
          </Hold>
        </div>
        <SeaButtons s={s} />
        {s.inBattle && (
          <Hold input={input} action="touchFocus" label="Focus" className="touch-focus">
            <Crosshair />
          </Hold>
        )}
        {!s.inBattle && !s.sailing && !s.swimming && (s.speed > 5.6 || s.act?.id === 'slide') && (
          <Hold input={input} action="crouch" label="Slide" className="touch-focus">
            <ChevronsDown />
          </Hold>
        )}
        {!j.settings.coached && j.playtimeMs < 60000 && (
          <button className="coach" onClick={coached}>
            Stick to move, past its rim to sprint · drag Strike or Guard to aim · tap a chest or a prompt to use it
            <b>Got it</b>
          </button>
        )}
        <button className="touch-journal" aria-label="Journal" onClick={() => engine.pause('journal')}>
          <BookOpen />
        </button>
      </div>
    </div>
  )
}
