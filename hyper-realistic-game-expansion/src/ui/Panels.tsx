import { useState } from 'react';
import {
  Backpack,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Gamepad2,
  House,
  Moon,
  Play,
  Settings as Cog,
  Sun,
  Sunrise,
  Sunset,
  X,
} from 'lucide-react';
import { clock, elapsed, items, stories, type Panel, type Settings } from '@/game/tales';
import type { Simulation } from '@/game/simulation';
import { ports } from '@/game/archipelago';
import { Crest, Divider } from './Insignia';
import { Atlas } from './Atlas';
import { Inventory, Journal, Market, Tabs } from './Records';
import './panels.css';

const titles: Record<Panel, string> = {
  settings: 'Settings',
  controls: 'Controls',
  credits: 'Credits',
  pause: 'Paused',
  confirm: 'New game',
  map: 'World map',
  journal: 'Journal',
  pack: 'Satchel',
  market: 'Village market',
  cache: 'Storehouse',
  rest: 'Campfire',
  dialog: '',
  victory: 'A free horizon',
};
const controls = [
  ['Move / sail', 'W A S D'],
  ['Look around', 'Drag / Arrows'],
  ['Run / full sail', 'Shift'],
  ['Jump', 'Space'],
  ['Spirit weapon', 'F / Click'],
  ['Sunburst', 'Q'],
  ['Change weapon', '1  2  3 / Wheel'],
  ['Interact / board', 'E'],
  ['Eat to heal', 'G'],
  ['Perspective', 'V'],
  ['World map', 'M'],
  ['Satchel', 'I / Tab'],
  ['Journal', 'J'],
  ['Controls', 'H'],
  ['Pause / back', 'Esc / P'],
];
function Guide() {
  const [page, setPage] = useState(0);
  return (
    <>
      <Tabs active={page} set={setPage} labels={['Keyboard & mouse', 'Touch']} />
      {page === 0 ? (
        <div className="control-list">
          {controls.map(([k, t]) => (
            <div key={k}>
              <span>{k}</span>
              <kbd>{t}</kbd>
            </div>
          ))}
        </div>
      ) : (
        <div className="prose-block">
          <h3>Move and explore</h3>
          <p>
            Slide the left stick to move. Push it to the edge to sprint. Drag anywhere on the landscape to
            look around. Tap the arrow to jump.
          </p>
          <h3>Spirit abilities</h3>
          <p>
            Hold the wave button to use the attuned spirit weapon. Tap its name to change it. The sun releases
            a burst and briefly protects you.
          </p>
          <h3>Travel and interact</h3>
          <p>
            Follow the gold marker. Tap a prompt near someone or something to interact. Board a vessel from
            the water or pier. Tap the round map to plan your route.
          </p>
        </div>
      )}
    </>
  );
}
function Options({ settings: s, change }: { settings: Settings; change: (v: Settings) => void }) {
  const [tab, set] = useState(0);
  const update = (patch: Partial<Settings>) => change({ ...s, ...patch });
  function toggle(label: string, k: 'sound' | 'invert' | 'first' | 'motion' | 'hints' | 'fps') {
    return (
      <div className="opt">
        <span>{label}</span>
        <button
          className={`toggle ${s[k] ? 'on' : ''}`}
          role="switch"
          aria-label={label}
          aria-checked={s[k]}
          onClick={() => update({ [k]: !s[k] })}
        >
          <i />
          {s[k] ? 'On' : 'Off'}
        </button>
      </div>
    );
  }
  function slider(label: string, k: 'volume' | 'look', min: number, max: number) {
    return (
      <label className="opt">
        <span>{label}</span>
        <div className="slider">
          <input
            type="range"
            aria-label={label}
            min={min}
            max={max}
            step="0.01"
            value={s[k]}
            onChange={(e) =>
              update({ [k]: Number(e.target.value), ...(k === 'volume' ? { sound: true } : {}) })
            }
          />
          <b>{Math.round(s[k] * 100)}%</b>
        </div>
      </label>
    );
  }
  return (
    <>
      <Tabs labels={['Display & audio', 'Gameplay']} active={tab} set={set} />
      {tab === 0 ? (
        <div className="options">
          <div className="opt quality">
            <span>Graphics</span>
            <select
              aria-label="Graphics quality"
              value={s.quality}
              onChange={(e) => update({ quality: e.target.value as Settings['quality'] })}
            >
              <option>Performance</option>
              <option>Balanced</option>
              <option>Cinematic</option>
            </select>
          </div>
          <small className="option-hint">
            {s.quality === 'Balanced'
              ? 'Adaptive resolution and detail for your device.'
              : s.quality === 'Performance'
                ? 'Reduced foliage and shadows. Best for high refresh rates.'
                : 'Denser vegetation, finer shadows and higher resolution.'}
          </small>
          {toggle('Show frame rate', 'fps')}
          {toggle('Ambient motion', 'motion')}
          {toggle('Sound', 'sound')}
          {slider('Master volume', 'volume', 0, 1)}
        </div>
      ) : (
        <div className="options">
          {toggle('First-person view', 'first')}
          {slider('Look sensitivity', 'look', 0.25, 2)}
          {toggle('Invert vertical look', 'invert')}
          {toggle('Control hints', 'hints')}
        </div>
      )}
      <div className="book-msg">
        <Check size={16} /> Settings save automatically
      </div>
    </>
  );
}
function Pause({
  sim,
  open,
  exit,
  close,
}: {
  sim: Simulation;
  open: (p: Panel) => void;
  exit: () => void;
  close: () => void;
}) {
  const links = [
    ['Resume', Play, close],
    ['World map', Compass, () => open('map')],
    ['Journal', BookOpen, () => open('journal')],
    ['Satchel', Backpack, () => open('pack')],
    ['Settings', Cog, () => open('settings')],
    ['Controls', Gamepad2, () => open('controls')],
    ['Save & quit', House, exit],
  ] as const;
  return (
    <div className="pause-list">
      <p>
        {sim.location.name} · {clock(sim.s.sun)} · {elapsed(sim.s.seconds)}
      </p>
      {links.map(([name, Icon, go]) => (
        <button key={name} onClick={go}>
          <Icon />
          {name}
          <ChevronRight />
        </button>
      ))}
    </div>
  );
}
function Dialogue({ sim, close }: { sim: Simulation; close: () => void }) {
  const speaker = sim.talkTo!;
  const t = stories[sim.near],
    s = sim.s;
  const accepted = s.accepted.includes(sim.near),
    complete = s.done.includes(sim.near),
    ready = (s.bag[t.item] || 0) >= t.count;
  const visitor = [
    `The round houses shade more than a single family. We share the work and the harvest.`,
    'Take the path up the hill. When you see a ray swimming through the air, look beneath it for a gate.',
    'Store what you find in the chest beside the plaza. The canoe crews will carry it to the other villages.',
    'A good pilot watches the birds. They gather where the water turns green above the reef.',
  ];
  const text = sim.intro
    ? t.lead
    : !speaker.lead
      ? visitor[Math.floor(speaker.phase * 2) % visitor.length]
      : complete
        ? 'The things you brought made a difference. There will always be a place for you by this fire.'
        : accepted && ready
          ? 'You found them! Take this knot of sunlight. Carry it close, and it will lend you its strength.'
          : t.ask;
  const action = sim.intro
    ? 'I will defend the shore'
    : !speaker.lead || complete
      ? 'Farewell'
      : !accepted
        ? 'Accept request'
        : ready
          ? 'Hand over supplies'
          : 'I will return';
  return (
    <div className="speech">
      <span className="eyebrow">{speaker.lead ? t.role : `Resident of ${sim.location.name}`}</span>
      <p>“{text}”</p>
      {!sim.intro && speaker.lead && !complete && (
        <div className="request">
          <b>{t.side}</b>
          <span>
            {items[t.item].name} · {s.bag[t.item] || 0} / {t.count}
          </span>
        </div>
      )}
      <button
        className="gold-btn"
        onClick={() => {
          sim.talk();
          close();
        }}
      >
        {action}
        <ChevronRight />
      </button>
    </div>
  );
}
function Fire({ sim, close }: { sim: Simulation; close: () => void }) {
  const times = [
    ['Dawn', 6.75, Sunrise],
    ['Midday', 12, Sun],
    ['Golden hour', 16.6, Sunset],
    ['Night', 21, Moon],
  ] as const;
  return (
    <div className="camp">
      <p>Rest to restore health and spirit. Choose when to wake.</p>
      {times.map(([t, h, Icon]) => (
        <button
          key={t}
          className="line-btn"
          onClick={() => {
            sim.rest(h);
            close();
          }}
        >
          <Icon />
          {t}
          <span>{clock(h)}</span>
        </button>
      ))}
    </div>
  );
}
export function PanelView({
  panel: p,
  open,
  game,
  settings,
  change,
  close,
  back,
  exit,
  restart,
}: {
  panel: Panel;
  open: (p: Panel) => void;
  game: Simulation | null;
  settings: Settings;
  change: (v: Settings) => void;
  close: () => void;
  back: () => void;
  exit: () => void;
  restart: () => void;
}) {
  return (
    <div
      className={`veil veil-${p}`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) back();
      }}
    >
      <section
        className={`folio f-${p} ${p === 'dialog' && game?.talkTo?.lead ? 'featured' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="panel-title"
      >
        {p === 'dialog' && game?.talkTo?.lead && (
          <figure
            className="character-art"
            style={{ backgroundImage: `url('/art/keeper-${game.near}.webp')` }}
            aria-label={game.talkTo.name}
          />
        )}
        <header>
          <button className="icon-btn close" onClick={back} aria-label="Close">
            <X />
          </button>
          <h2 id="panel-title">{p === 'dialog' ? game?.talkTo?.name : titles[p]}</h2>
          <Divider />
        </header>
        <div className="inside">
          {p === 'settings' && <Options settings={settings} change={change} />}
          {p === 'controls' && <Guide />}
          {p === 'credits' && (
            <div className="credits">
              <Crest />
              <h3>Araya</h3>
              <span className="eyebrow">Isles of Resistance</span>
              <p>
                A new journey inspired by the island adventures <em>Araya: Tides of Resistance</em> and{' '}
                <em>Tideborn: Isles of Resistance</em> by sbgeorgi.
              </p>
              <p>
                Original digital environments and characters built with Blender and Three.js. Procedural
                soundscape and generated key art.
              </p>
              <small>
                This is a fictional Caribbean archipelago, not a reconstruction of a specific community or
                historical battle.
              </small>
            </div>
          )}
          {p === 'confirm' && (
            <div className="confirm">
              <p>Starting a new game will replace your saved journey. Continue?</p>
              <div>
                <button className="line-btn" onClick={back}>
                  Cancel
                </button>
                <button className="gold-btn" onClick={restart}>
                  New game
                </button>
              </div>
            </div>
          )}
          {game && p === 'pause' && <Pause sim={game} open={open} exit={exit} close={close} />}
          {game && p === 'map' && <Atlas sim={game} close={close} />}
          {game && p === 'journal' && <Journal sim={game} close={close} />}
          {game && (p === 'pack' || p === 'cache') && <Inventory sim={game} storage={p === 'cache'} />}
          {game && p === 'market' && <Market sim={game} />}
          {game && p === 'dialog' && <Dialogue sim={game} close={close} />}
          {game && p === 'rest' && <Fire sim={game} close={close} />}
          {game && p === 'victory' && (
            <div className="speech">
              <span className="eyebrow">{ports.length} harbors liberated</span>
              <p>
                “See the fires, Araya? One on every shore. The passages are open. Come home when you are
                ready.”
              </p>
              <button className="gold-btn" onClick={close}>
                Keep exploring <ChevronRight />
              </button>
            </div>
          )}
        </div>
        {p !== 'pause' && (
          <footer>
            <button onClick={back}>
              <ChevronLeft />
              {p === 'dialog' ? 'Leave' : 'Back'} <kbd>Esc</kbd>
            </button>
          </footer>
        )}
      </section>
    </div>
  );
}
