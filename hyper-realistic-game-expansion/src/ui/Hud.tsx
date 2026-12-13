'use client';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ArrowBigUp,
  Backpack,
  BookOpen,
  Camera,
  Flame,
  Hand,
  Heart,
  Menu,
  Package,
  Pause,
  Sparkles,
  Store,
  Sun,
  Waves,
} from 'lucide-react';
import type { Runtime } from '@/game/runtime';
import type { Simulation } from '@/game/simulation';
import {
  angle,
  cache,
  clamp,
  delta,
  dist,
  dock,
  ground,
  keeper,
  LIMIT,
  local,
  market,
  ports,
  shrine,
  TAU,
  towns,
  type Point,
} from '@/game/archipelago';
import { chart, mapScale } from '@/game/survey';
import { gifts, maxHp } from '@/game/tales';
import { Crest, Marker, SpiritIcon } from './Insignia';
import './hud.css';

function Radar({ sim, frame }: { sim: Simulation; frame: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const { s } = sim;
    const side = canvas.width,
      mid = side * 0.5,
      range = sim.sailing ? 211 : 81;
    ctx.clearRect(0, 0, side, side);
    ctx.save();
    ctx.fillStyle = '#16434b';
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(
      chart(),
      (s.x + LIMIT - range) * mapScale,
      (s.z + LIMIT - range) * mapScale,
      2 * range * mapScale,
      2 * range * mapScale,
      0,
      0,
      side,
      side,
    );
    const unit = mid / range;
    const dot = (p: Point, color: string, r: number, diamond = false, target = false) => {
      const d = dist(p, s);
      if (d > range && !target) return;
      const f = target && d > range * 0.87 ? (0.87 * range) / d : 1;
      ctx.save();
      ctx.translate((p.x - s.x) * unit * f + mid, (p.z - s.z) * unit * f + mid);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#102721';
      ctx.lineWidth = 2.3;
      if (diamond) {
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-r, -r, 2 * r, 2 * r);
        ctx.strokeRect(-r, -r, 2 * r, 2 * r);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };
    const a = sim.location;
    for (const b of towns[sim.near]) if (b.radius > 1.89) dot(b, '#c5a269', b.radius * unit);
    dot(cache(a), '#e2ab4f', 6, true);
    dot(market(a), '#eee1b1', 5);
    dot(dock(a), '#f5f1db', 5, true);
    dot(shrine(a), '#5aefe9', 7, true);
    dot(keeper(a), '#efdfaf', 4);
    for (const b of s.ships) dot(b, '#e5d1a3', b.big ? 8 : 4);
    for (const n of sim.rivals) if (n.hp > 0) dot(n, '#e44330', 7);
    dot(sim.dest, s.waypoint ? '#72fced' : '#ffd25c', 10, true, true);
    ctx.translate(mid, mid);
    ctx.rotate(s.yaw);
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(12, 14);
    ctx.lineTo(0, 9);
    ctx.lineTo(-12, 14);
    ctx.closePath();
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = '#0e2421';
    ctx.stroke();
    ctx.fillStyle = '#fff8e3';
    ctx.fill();
    ctx.restore();
  }, [sim, frame]);
  return (
    <button className="radar" title="World map · M" aria-label="World map" onClick={() => sim.pause('map')}>
      <canvas ref={ref} width="296" height="296" />
      <b>N</b>
      <kbd>M</kbd>
    </button>
  );
}
function CompassBar({ sim }: { sim: Simulation }) {
  const s = sim.s;
  const offset = (360 + (((s.yaw * 180) / Math.PI) % 360)) % 360;
  const target = clamp((delta(s.yaw, angle(s, sim.dest)) * 180) / Math.PI, -66, 66);
  return (
    <div className="bearing">
      <div className="bearing-strip">
        {Array.from({ length: 19 }, (_, i) => {
          const degrees = (Math.floor(offset / 7.5) + i - 9) * 7.5;
          const name = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][((degrees + 360) % 360) / 45];
          return (
            <i key={degrees} style={{ left: `${50 + (degrees - offset) * 0.74}%` }}>
              {name && <b>{name}</b>}
            </i>
          );
        })}
      </div>
      <span style={{ left: `${50 + target * 0.714}%` }} className={s.waypoint ? 'pin' : ''} />
    </div>
  );
}
function Stick({ sim }: { sim: Simulation }) {
  const center = useRef<HTMLSpanElement>(null);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const size = r.width * 0.35;
    const dx = (e.clientX - r.left - r.width * 0.5) / size,
      dz = (e.clientY - r.top - r.height * 0.5) / size;
    const rad = Math.hypot(dx, dz);
    const x = dx / Math.max(1, rad),
      z = dz / Math.max(1, rad);
    if (center.current) center.current.style.transform = `translate(${x * size}px,${z * size}px)`;
    sim.moveStick(x, z, rad > 1.06);
  };
  const reset = () => {
    if (center.current) center.current.style.transform = '';
    sim.moveStick(0, 0, false);
  };
  return (
    <div
      className="thumb"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={reset}
      onPointerCancel={reset}
    >
      <span ref={center} />
    </div>
  );
}
export function Hud({ game }: { game: Runtime }) {
  const [frame, draw] = useState(0);
  const sim = game.sim;
  const { s } = sim;
  useEffect(() => {
    const id = setInterval(() => draw((v) => (v + 1) % 100000), 83);
    return () => clearInterval(id);
  }, []);
  const d = dist(s, sim.dest);
  const location = game.view.project(sim.dest, s.met ? 2.68 : 2.29);
  const port = sim.location;
  const spots = [
    { p: cache(port), Icon: Package, title: 'Storehouse', lift: 1.85 },
    { p: market(port), Icon: Store, title: 'Market', lift: 3.52 },
    { p: local(port, -2, 2), Icon: Flame, title: 'Rest', lift: 1.94 },
    { p: shrine(port), Icon: Sparkles, title: 'Spirit gate', lift: 3.17 },
  ];
  const gift = gifts[s.gift];
  const prompt = sim.prompt;
  const start = sim.clock < 13 && !s.met && sim.settings.hints;
  const target = s.waypoint;
  const lead = sim.rivals.find((r) => r.boss && r.hp > 0);
  const safe = ground(s.x, s.z) > 0;
  const list = [
    { name: 'Satchel', key: 'I', panel: 'pack', icon: Backpack },
    { name: 'Journal', key: 'J', panel: 'journal', icon: BookOpen },
    { name: 'Pause', key: 'Esc', panel: 'pause', icon: Pause },
  ] as const;
  return (
    <div className={`hud ${game.sim.fallback ? 'chart-view' : ''}`}>
      <div className="edge-shade" />
      <div className="hurt" style={{ opacity: sim.hurt * 1.74 }} />
      <div className="top-left">
        <div className="vitals">
          <div className="sigil">
            <Crest />
          </div>
          <div>
            <div className="meter">
              <i style={{ width: `${(s.hp / maxHp(s)) * 100}%` }} />
              <Heart />
            </div>
            <div className="meter spirit">
              <i style={{ width: `${s.spirit}%` }} />
              <Waves />
            </div>
          </div>
        </div>
        <button className="questline" onClick={() => sim.pause('journal')} title="Open quest journal · J">
          <Marker />
          <span>
            <strong>{target ? 'Custom waypoint' : sim.objective.title}</strong>
            <small>{target?.label || sim.objective.task}</small>
          </span>
        </button>
      </div>
      <CompassBar sim={sim} />
      <nav className="hud-tools" aria-label="Journey tools">
        {list.map(({ name, key, icon: Icon, panel }) => (
          <button
            key={key}
            className="orb"
            title={`${name} · ${key}`}
            aria-label={name}
            onClick={() => sim.pause(panel)}
          >
            <Icon />
            <kbd>{key}</kbd>
          </button>
        ))}
      </nav>
      {sim.settings.fps && <span className="fps">{sim.fps} FPS</span>}
      {location.visible && d > 4 && (
        <div
          className={`world-label ${s.waypoint ? 'pin' : ''}`}
          style={{ left: location.x + '%', top: location.y + '%' }}
        >
          <span>{Math.round(d)} m</span>
          <Marker />
        </div>
      )}
      {sim.settings.hints &&
        !sim.rivals.some((n) => n.hp > 0 && dist(n, s) < 18) &&
        spots.map(({ p, Icon, title, lift }) => {
          const distance = dist(p, s);
          if (distance < 2.44 || distance > 21 || dist(p, sim.dest) < 3) return null;
          const m = game.view.project(p, lift);
          return m.visible && m.x > 6 && m.x < 94 && m.y > 23 && m.y < 82 ? (
            <div className="spot" key={title} style={{ left: `${m.x}%`, top: `${m.y}%` }}>
              <Icon />
              {distance < 10 && <b>{title}</b>}
            </div>
          ) : null;
        })}
      {sim.rivals.map((n) => {
        if (n.hp <= 0 || dist(n, s) > 34) return null;
        const p = game.view.project(n, 2.31);
        return p.visible ? (
          <div className="rival-bar" key={n.id} style={{ left: p.x + '%', top: p.y + '%' }}>
            <i style={{ width: clamp(n.hp / n.max) * 100 + '%' }} />
          </div>
        ) : null;
      })}
      {lead && (
        <div className="boss">
          <span>{lead.name}</span>
          <div>
            <i style={{ width: (lead.hp / lead.max) * 100 + '%' }} />
          </div>
        </div>
      )}
      {!lead && sim.areaTime > 0 && dist(s, ports[sim.near].harbor) < 131 && (
        <div key={sim.area} className="landfall">
          <span>
            {s.free.includes(sim.near) ? 'Free harbor' : sim.location.capital ? 'Trading port' : 'Island of'}
          </span>
          {sim.area}
        </div>
      )}
      <div className="aim" />
      <Radar sim={sim} frame={frame} />
      <div className="hud-foot">
        {sim.toastTime > 0 && (
          <div className="notification" role="status">
            {sim.toast}
          </div>
        )}
        {prompt && (
          <button className="action-call" onClick={() => sim.interact()}>
            <kbd>E</kbd>
            <Hand className="hand" />
            {prompt.label}
          </button>
        )}
        {!prompt && start && (
          <div className="field-hints">
            <span>
              <kbd>W A S D</kbd> Move
            </span>
            <span>
              <kbd>Drag</kbd> Look
            </span>
            <span>
              <kbd>Shift</kbd> Run
            </span>
            <span>
              <kbd>Space</kbd> Jump
            </span>
          </div>
        )}
        {!prompt && !start && sim.settings.hints && sim.rivals.length > 0 && (
          <div className="field-hints">
            <span>
              <kbd>F</kbd> {gift.name}
            </span>
            <span>
              <kbd>Q</kbd> Sunburst
            </span>
            <span>
              <kbd>G</kbd> Heal
            </span>
          </div>
        )}
        {!safe && !prompt && sim.swim && sim.settings.hints && (
          <span className="field-hints">Swim alongside a vessel to board</span>
        )}
      </div>
      <Stick sim={sim} />
      <div className="powers">
        <button className="orb mobile-action" title="Change perspective" onClick={() => sim.view()}>
          <Camera />
        </button>
        <button className="orb mobile-action hop" title="Jump" onPointerDown={() => sim.jump()}>
          <ArrowBigUp />
        </button>
        <button
          className="orb surge"
          disabled={sim.burst > 0 || s.spirit < 35}
          title="Sunburst · Q"
          onClick={() => sim.cast(true)}
        >
          {sim.burst > 0 ? <span>{Math.ceil(sim.burst)}</span> : <Sun />}
          <kbd>Q</kbd>
        </button>
        <button
          className="orb primary-power"
          title={`${gift.name} · F`}
          style={{ color: gift.color }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            sim.charging(true);
          }}
          onPointerUp={() => sim.charging(false)}
          onPointerCancel={() => sim.charging(false)}
          onLostPointerCapture={() => sim.charging(false)}
          onClick={(e) => {
            if (e.detail === 0) sim.cast();
          }}
        >
          <SpiritIcon n={s.gift} />
          <kbd>F</kbd>
        </button>
        <button
          className="cycle"
          onClick={() => sim.equip((s.gift + 1) % (s.gates.length ? 3 : 2))}
          title="Change spirit weapon · 1 / 2 / 3"
        >
          {gift.name}
          <i>›</i>
        </button>
      </div>
      {s.hp < maxHp(s) * 0.65 && (
        <button className="orb quick-heal" onClick={() => sim.heal()} title="Eat food · G">
          <Heart />
          <kbd>G</kbd>
        </button>
      )}
      <button className="touch-menu" aria-label="Menu" onClick={() => sim.pause('pause')}>
        <Menu />
      </button>
    </div>
  );
}
