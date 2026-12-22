import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowUp,
  Anchor,
  Apple,
  BookOpen,
  ChevronDown,
  Crosshair,
  Eye,
  Feather,
  Hammer,
  Heart,
  Map as MapIcon,
  Menu,
  Mouse,
  MoveUp,
  PackageOpen,
  Shell,
  Shield,
  Slash,
  Sun as SunIcon,
  Sword,
  WandSparkles,
  Waves,
  Wind,
  Zap,
} from 'lucide-react'
import type { Engine, Frame } from '@/game/engine'
import { has, maxHp, maxSpirit, maxStamina, objective, target, timeStamp, xpTarget } from '@/game/journey'
import { angle, clamp, delta, dist } from '@/game/world'
import { acts, campaign } from '@/game/missions'
import { TIDE_TIERS } from '@/game/progression'
import type { Control, Input } from '@/game/input'
import { FOODS, items, weapons } from '@/game/catalog'
import { itemName, moveHint, pickTip, SMART_OFFER_LEVEL, zoneHint } from '@/game/ui-rules'
import { RARITIES_ORDER, RARITY_COLORS, rarityLabel } from '@/game/items'
import { pathPointsLeft } from '@/game/skills'
import { ItemIcon } from './armory/ItemIcon'
import { GoldDiamond, Key, Sun } from './Ornaments'
import { ZoneStar } from './ZoneStar'
import { gearArt, stackArt } from './armory/art'
import { uiAttr } from './direction'
import './shell-a.css'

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
    setD({ x: (x * 34) / r, y: (y * 34) / r })
  }
  function end() {
    input.steer(0, 0)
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
// One icon per weapon school (catalog order)
const schoolIcon: Record<string, ComponentType> = {
  Spirit: WandSparkles,
  Melee: Hammer,
  Reach: Slash,
  Ranged: Crosshair,
  Stealth: Feather,
  Sun: SunIcon,
  Guard: Sword,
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
  aim?: boolean // dragging from the button aims the attack zone (touch Strike)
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
// Name plates that would sit on each other are pushed upward, the nearest (lowest) one keeping its place
function stacked<T extends { x: number; y: number }>(drops: readonly T[]) {
  const placed: T[] = []
  const wide = typeof innerWidth === 'number' ? Math.max(0.14, 210 / innerWidth) : 0.14 // a plate is about 210 px, over half a phone
  for (const d of [...drops].sort((a, b) => b.y - a.y)) {
    let y = d.y
    while (placed.some((p) => Math.abs(p.x - d.x) < wide && Math.abs(p.y - y) < 0.06)) y -= 0.06
    placed.push({ ...d, y })
  }
  return placed
}
export function Hud({ engine, frame, coached, seen, filter }: { engine: Engine; frame: Frame; coached: () => void; seen: (tip: string) => void; filter: (mode: 'All' | 'Smart') => void }) {
  const s = engine.sim,
    j = s.j,
    c = s.combat,
    input = s.input,
    active = target(j),
    t = s.task,
    objectiveText = objective(j),
    m = campaign[j.mission],
    compass = Math.round((j.yaw * 180) / Math.PI),
    heading = Math.round(compass / 15) * 15,
    WeaponIcon = schoolIcon[weapons[j.weapon].school]
  const bearing = active ? delta(j.yaw, angle(j, active)) : 0,
    offset = clamp(bearing * 38, -48, 48)
  const { marker } = frame
  const food = FOODS.find((k) => j.inventory[k])
  const picked = pickTip(
    {
      hp: j.hp,
      maxHp: maxHp(j),
      food: !!food,
      shore: s.shoreAhead && !s.prompt, // a use prompt (board, talk) already owns the lower centre
      falling: !s.swimming && !s.glide && s.vy < -1.5 && s.y - s.floor(j) > 2.2,
      glideKnown: has(j, 'echoes_heard'),
      busy: s.inBattle || s.paused || s.dying > 0,
      etching: (j.inventory.orb_transmute ?? 0) > 0,
      spares: j.stash.length,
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
  const points = pathPointsLeft(j),
    calm = !s.inBattle && !s.paused && s.dying <= 0
  // The War Cache reveals itself once per new batch, a moment after the fight and never over one
  const cached = j.cache?.length ?? 0,
    pauser = useRef(engine)
  useEffect(() => {
    pauser.current = engine
  })
  useEffect(() => {
    if (!s.cacheDue() || !calm) return
    const h = window.setTimeout(() => {
      if (s.inBattle || s.paused) return
      s.cacheShown()
      pauser.current.pause('cache')
    }, 1500)
    return () => clearTimeout(h)
  }, [cached, calm, s])
  // the pickup toast shows the best piece of the last few seconds and counts the rest
  const got = s.pickups,
    best = got.time > 0 ? got.items.reduce((a, b) => (RARITIES_ORDER.indexOf(b.rarity) >= RARITIES_ORDER.indexOf(a.rarity) ? b : a)) : null
  const hints = s.time - s.recentMove > 5 || j.playtimeMs < 75000 || s.sailing || s.swimming
  // Mockup A: painted art for the Eat slot and the equipped weapon (lucide icons stay where no painting exists)
  const foodArt = food ? stackArt(food) : null,
    weaponArt = j.equipped.weapon ? gearArt(j.equipped.weapon) : null
  const xpMax = xpTarget(j),
    xpRatio = Number.isFinite(xpMax) ? clamp(j.xp / xpMax) : 1,
    lowHp = j.hp < maxHp(j) * 0.25
  const gauges = [
    { icon: <Heart key="hp" />, now: j.hp, max: maxHp(j), name: 'Vitality' },
    { icon: <Waves key="mp" />, now: j.spirit, max: maxSpirit(j), name: 'Spirit' },
    { icon: <Wind key="stamina" />, now: j.stamina, max: maxStamina(j), name: 'Stamina' },
  ]
  // life and spirit are numeric globes flanking the bar; stamina is the rail under it. --fill drives the liquid level.
  const gauge = (idx: number) => {
    const { icon, now, max, name } = gauges[idx]
    return (
      <div
        className={
          'gauge gauge-' +
          idx +
          (idx === 0 && now < max * 0.25 ? ' low' : '') +
          (idx === 2 && now < DODGE_COST && j.settings.difficulty !== 'Story' ? ' short' : '')
        }
        style={{ '--fill': clamp(now / max) } as CSSProperties}
        role="meter"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={Math.round(max)}
        aria-valuenow={Math.round(now)}
        title={`${name} ${Math.round(now)} / ${Math.round(max)}`}
      >
        {icon}
        <span>
          <i style={{ width: 100 * clamp(now / max) + '%' }} />
        </span>
        {idx < 2 && (
          <strong className="num">
            {Math.round(now)}
            <span className="max"> / {Math.round(max)}</span>
          </strong>
        )}
      </div>
    )
  }
  // Where a point sits on the round map: 1.73 m to a percent, held at the rim beyond 71 m
  const spot = (p: { x: number; z: number }) => {
    const a = angle(j, p), d = Math.min(41, dist(j, p) / 1.73)
    return { left: `${50 + Math.sin(a) * d}%`, top: `${50 - Math.cos(a) * d}%` }
  }
  const mapStyle = {
    backgroundImage: 'url(/art/chart.webp)',
    backgroundSize: '1560% 1560%',
    backgroundPosition: `${50 + (100 * j.x) / 2527}% ${50 + (100 * j.z) / 2527}%`,
  }

  return (
    <div
      {...uiAttr('hud')}
      className={
        'hud' +
        (s.inBattle ? ' fighting' : '') +
        (c.vision > 0 ? ' spirit-view' : '') +
        (s.y < -1.72 ? ' underwater' : '')
      }
    >
      <div className="hit-flash" style={{ opacity: clamp(c.flash * 2) }} />
      <div className="sky-shade" />
      {lowHp && <div className="low-vignette" />}
      <button className="quest a-frame" onClick={() => engine.pause('journal')} aria-label="Open quest journal">
        <span className="chapter-tag">
          <GoldDiamond size={17} />
          {j.roam ? `Expedition · ${TIDE_TIERS[j.tide.tier].name} Tide` : m ? acts[m.act] : 'Epilogue'}
        </span>
        <h2>{j.roam ? 'Free roam' : (m?.name ?? 'Open Waters')}</h2>
        <p>
          {objectiveText}
          {!j.pin && t && t.count > 1 && (
            <b>
              {j.done + c.mobs.filter((e) => e.hp <= 0).length} / {t.count}
            </b>
          )}
        </p>
        <span className="quest-keys" aria-hidden="true">
          <span>
            <Key>{s.key('atlas')}</Key> Atlas
          </span>
          <span>
            <Key>{s.key('inventory')}</Key> Pack
          </span>
          <span>
            <Key>{s.key('journal')}</Key> Journal
          </span>
        </span>
      </button>
      <div className="compass-bar">
        <div className="place">
          <h3>{s.landName}</h3>
          <span className="hud-clock">
            {timeStamp(j)} <b>·</b> {s.weather}
          </span>
          {active && <em className="place-dist">{Math.round(dist(j, active))} m</em>}
        </div>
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
        {active && (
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
          title={`Inventory (${s.key('inventory')})${points > 0 ? ` · ${points} path points to spend` : ''}`}
          aria-label="Inventory"
          onClick={() => engine.pause('inventory')}
        >
          <PackageOpen />
          {points > 0 && <b className="path-badge">{points}</b>}
        </button>
        <button title="Pause" aria-label="Pause" onClick={() => engine.pause('pause')}>
          <Menu />
        </button>
      </div>
      {marker && marker.visible && (j.settings.labels || c.vision > 0) && !s.inBattle && marker.d > 2 && (
        <div
          className={'objective-marker' + (j.pin ? ' pinned' : '')}
          style={{ left: marker.x * 100 + '%', top: marker.y * 100 + '%' }}
        >
          <GoldDiamond size={26} />
          <ChevronDown size={18} />
        </div>
      )}
      {stacked(frame.drops ?? []).map((d) => (
        <button
          key={d.uid}
          type="button"
          className={'loot-label' + (d.mythic ? ' mythic' : '')}
          style={{ left: d.x * 100 + '%', top: d.y * 100 + '%', '--x': clamp(d.x, 0, 1), '--rc': RARITY_COLORS[d.rarity].hex } as CSSProperties}
          aria-label={`Take ${d.name}, ${d.mythic ? 'Mythic' : d.rarity}, item level ${d.ilvl}${d.upgrade ? ', better than worn' : ''}`}
          disabled={d.d > 10 || s.inBattle}
          onClick={() => s.takeDrop(d.uid)}
        >
          {d.upgrade && <ArrowUp size={13} aria-hidden />}
          <span>{d.name}</span>
          <small>{d.ilvl}</small>
        </button>
      ))}
      {cached > 0 && (
        <button
          type="button"
          className="cache-call"
          disabled={s.inBattle}
          onClick={() => {
            s.cacheShown()
            engine.pause('cache')
          }}
        >
          War Cache{s.inBattle ? ' · after the fight' : ` · ${cached} cards`}
        </button>
      )}
      {!j.settings.lootFilter && j.level >= SMART_OFFER_LEVEL && calm && (
        <div className="loot-offer" role="group" aria-label="Loot filter">
          <p>
            Loot filter: <b>Smart</b> hides plain drops. Hold Alt to see everything.
          </p>
          <button type="button" className="a-btn primary" onClick={() => filter('Smart')}>
            Use Smart
          </button>
          <button type="button" className="a-btn" onClick={() => filter('All')}>
            Keep All
          </button>
        </div>
      )}
      {best && (
        <div className="loot-toast" key={got.id} role="status" aria-live="polite" style={{ '--rc': RARITY_COLORS[best.rarity].hex } as CSSProperties}>
          <ItemIcon item={best} size={44} />
          <div>
            <strong>{itemName(best)}</strong>
            <small>
              {rarityLabel(best).toLowerCase()}
              {got.items.length > 1 && ` · +${got.items.length - 1} more`}
              {got.vault > 0 && ` · ${got.vault} to vault`}
              {got.salvaged > 0 && ` · ${got.salvaged} salvaged`}
            </small>
          </div>
        </div>
      )}
      {frame.labels.map((v, k) => (
        <div
          className={'actor-label' + (v.warning ? ' hostile' : '')}
          key={k}
          style={{ left: v.x * 100 + '%', top: v.y * 100 + '%' }}
        >
          <span>
            {v.warning ? '! ' : ''}
            {v.name}
          </span>
          {v.danger && (
            <i>
              <b style={{ width: 100 * (v.health || 0) + '%' }} />
            </i>
          )}
        </div>
      ))}
      {(c.guard || c.charge > 0 || s.first) && (
        <div className="crosshair">
          <i style={{ scale: 1 + clamp(c.charge) }} />
        </div>
      )}
      {s.inBattle && <ZoneStar c={c} />}
      <div className="vitals">
        <button
          className="hud-map"
          aria-label="World atlas"
          style={s.below ? {} : mapStyle}
          onClick={() => engine.pause('atlas')}
        >
          {s.below ? (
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
              {s.wilds.nearby.map((w) => (
                <b key={w.id} className={w.kind + (s.wilds.state(w.id) === 'spent' ? ' spent' : '')} style={spot(w)} />
              ))}
            </>
          )}
        </button>
      </div>
      <div className="gear-hud">
        {(c.shield > 0 || c.counter > 0 || c.vision > 0) && (
          <div className="buff-row">
            {c.shield > 0 && (
              <span className="buff" role="img" aria-label="Shielded" title="Shielded">
                <Shield />
              </span>
            )}
            {c.counter > 0 && (
              <span className="buff" role="img" aria-label="Riposte ready" title="Riposte ready">
                <Sword />
              </span>
            )}
            {c.vision > 0 && (
              <span className="buff" role="img" aria-label="Spirit vision" title="Spirit vision">
                <Eye />
              </span>
            )}
          </div>
        )}
        {gauge(0)}
        <div className="bar-col">
        <div className="gear-title">
          {s.sailing
            ? s.riding + ' · ' + Math.ceil(j.hull) + ' hull'
            : s.swimming
              ? s.diving
                ? 'Breath · ' + Math.ceil(s.breath) + ' s'
                : 'Swimming'
              : s.climb
                ? 'Climbing'
                : c.guard
                  ? 'Guarding'
                  : j.weapon === 0 && c.chain
                    ? 'Stormsong'
                    : weapons[j.weapon].name}
        </div>
          <div className="powers">
          {food && (
            <Hold
              input={input}
              action="eat"
              label={`Eat · ${items[food].name} ×${j.inventory[food]}`}
              className={'quick-food' + (j.hp < maxHp(j) * 0.5 ? ' low' : '')}
            >
              {foodArt ? (
                // eslint-disable-next-line @next/next/no-img-element -- a static painted webp from /public
                <img className="slot-art" src={foodArt.src} alt="" draggable={false} />
              ) : <Apple />}
              <em>
                <span className="key-hint">{s.key('eat')} · </span>×{j.inventory[food]}
              </em>
            </Hold>
          )}
          <button
            className="equipped"
            title="Change equipment"
            aria-label={`Change equipment · ${weapons[j.weapon].name}${s.sailing ? '' : ', ' + (j.weapon + 1)}`}
            onClick={() => {
              input.cycle()
            }}
          >
            <span>
              {weaponArt ? (
                // eslint-disable-next-line @next/next/no-img-element -- a static painted webp from /public
                <img className="slot-art" src={weaponArt.src} alt="" draggable={false} />
              ) : <WeaponIcon />}
            </span>
            <em>{s.sailing ? <Anchor size={18} /> : String(j.weapon + 1)}</em>
          </button>
          {has(j, 'p_drowned') && (
            <Hold input={input} action="tidecall" label="Tidecall">
              <Waves />
              <em>{s.key('tidecall')}</em>
            </Hold>
          )}
          {(s.flashback || has(j, 'court_aroa')) && (
            <Hold input={input} action="sunburst" label="Sunburst">
              {c.cool.sunburst > 0 ? Math.ceil(c.cool.sunburst) : <SunIcon />}
              <em>{s.key('sunburst')}</em>
            </Hold>
          )}
          {has(j, 'p_tideborn') && (
            <Hold input={input} action="vision" label="Spirit vision">
              <Eye />
              <em>{s.key('vision')}</em>
            </Hold>
          )}
          {has(j, 'council_three') && (
            <Hold input={input} action="call" label="Conch call">
              <Shell />
              <em>{s.key('call')}</em>
            </Hold>
          )}
          {has(j, 'herald_pact') && (
            <Hold input={input} action="storm" label={`Unbound storm ${Math.floor(j.storm)}%`}>
              <Zap />
              <em>
                {s.key('storm')} · {Math.floor(j.storm)}%
              </em>
            </Hold>
          )}
          <button title="Inventory" aria-label={`Inventory (${s.key('inventory')})`} onClick={() => engine.pause('inventory')}>
            <PackageOpen />
            <em>{s.key('inventory')}</em>
          </button>
        </div>
          {gauge(2)}
          <div
            className="xp-rail"
            role="progressbar"
            aria-label="Experience"
            aria-valuemin={0}
            aria-valuemax={Number.isFinite(xpMax) ? xpMax : 1}
            aria-valuenow={Number.isFinite(xpMax) ? j.xp : 1}
            title={`Level ${j.level}`}
          >
            <i style={{ width: 100 * xpRatio + '%' }} />
          </div>
        </div>
        {gauge(1)}
      </div>
      {s.prompt && !s.paused && (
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
      )}
      {t?.kind === 'race' && (
        <div className="race-timer">
          <span>First Catch</span>
          <b>{(s.time - s.raceTime).toFixed(1)} s</b>
        </div>
      )}
      {s.notice.time > 0 && s.notice.title && (
        <div className="game-toast" key={s.notice.id} role="status" aria-live="polite">
          {s.notice.title}
        </div>
      )}
      {tip && <div className="hints tip" role="status">{tip.text}</div>}
      {hints && (
        <div className="hints">
          {s.inBattle ? (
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
                <Key>{s.key('sprint')}</Key> Full sail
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
                <Key>{s.key(s.swimming ? 'dive' : 'interact')}</Key> {s.swimming ? 'Dive' : 'Interact'}
              </span>
            </>
          )}
        </div>
      )}
      <div className="touch-controls">
        <Pad input={input} />
        <div className="touch-actions">
          <Hold input={input} action={s.swimming ? 'dive' : 'jump'} label={s.swimming ? 'Dive' : 'Jump'}>
            <MoveUp />
          </Hold>
          <Hold input={input} action="dodge" label="Dodge">
            <Wind />
          </Hold>
          <Hold input={input} action="guard" label="Guard">
            <Shield />
          </Hold>
          <Hold input={input} action="attack" label="Strike · drag to aim" aim>
            <Zap />
          </Hold>
        </div>
        {s.inBattle && (
          <Hold input={input} action="lock" label="Focus" className="touch-focus">
            <Crosshair />
          </Hold>
        )}
        {!j.settings.coached && j.playtimeMs < 60000 && (
          <button className="coach" onClick={coached}>
            Stick to move · drag Strike to aim · tap a prompt to interact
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
