import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  Anchor,
  Check,
  ChevronsRight,
  Compass,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Sailboat,
  Sparkles,
  Store,
  UserRound,
} from 'lucide-react';
import { clamp, dist, elder, finds, LIMIT, ports, type Point } from '@/game/archipelago';
import type { Simulation } from '@/game/simulation';
import { chart } from '@/game/survey';
import { stories, waypoints } from '@/game/tales';
import { Crest } from './Insignia';

type Pin = Point & { label: string };
export function Atlas({ sim, close }: { sim: Simulation; close: () => void }) {
  const { s } = sim;
  const [selected, select] = useState(sim.near);
  const [way, setWay] = useState<Pin | null>(s.waypoint);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<Point>({ x: 0, z: 0 });
  const ref = useRef<HTMLCanvasElement>(null);
  const origin = useRef<{ x: number; y: number; center: Point } | null>(null);
  const a = ports[selected],
    free = s.free.includes(selected);
  const points = waypoints(selected);
  if (selected === 0 && !s.met) Object.assign(points[0], elder);
  const pct = (n: number, v: number) => `${50 + ((n - v) / LIMIT) * 50 * zoom}%`;
  const position = (p: Point) => ({ left: pct(p.x, center.x), top: pct(p.z, center.z) });
  function pin(point: Pin | null) {
    sim.waypoint(point);
    setWay(point);
    sim.events.cue('found');
  }
  const bound = (n: number, z = zoom) => clamp(n, -LIMIT + LIMIT / z, LIMIT - LIMIT / z);
  function size(q: number) {
    const n = clamp(q, 1, 6);
    setZoom(n);
    setCenter({
      x: bound(zoom === 1 ? a.harbor.x : center.x, n),
      z: bound(zoom === 1 ? a.harbor.z : center.z, n),
    });
  }
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(chart(), 0, 0, canvas.width, canvas.height);
  }, []);
  function drag(e: PointerEvent<HTMLDivElement>, release: boolean) {
    const first = origin.current;
    if (!first) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const k = (LIMIT * 2) / rect.width / zoom;
    const dx = e.clientX - first.x,
      dy = e.clientY - first.y;
    if (Math.hypot(dx, dy) > 5) {
      setCenter({ x: bound(first.center.x - dx * k), z: bound(first.center.z - dy * k) });
    } else if (release)
      pin({
        label: 'Marked location',
        x: clamp(center.x + (e.clientX - rect.left - rect.width / 2) * k, -LIMIT, LIMIT),
        z: clamp(center.z + (e.clientY - rect.top - rect.height / 2) * k, -LIMIT, LIMIT),
      });
    if (release) origin.current = null;
  }
  return (
    <div className="atlas">
      <div
        className="map-square"
        onWheel={(e) => size(zoom * (e.deltaY > 0 ? 0.8 : 1.25))}
        onPointerDown={(e) => {
          origin.current = { x: e.clientX, y: e.clientY, center };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => drag(e, false)}
        onPointerUp={(e) => drag(e, true)}
        onPointerCancel={() => (origin.current = null)}
      >
        <canvas
          ref={ref}
          width="1024"
          height="1024"
          style={{
            width: zoom * 100 + '%',
            height: zoom * 100 + '%',
            left: pct(-LIMIT, center.x),
            top: pct(-LIMIT, center.z),
          }}
        />
        <div className="chart-grid" />
        <Crest className="stamp" />
        {ports.map((port, i) => (
          <button
            key={port.name}
            className={`map-port ${selected === i ? 'current' : ''} ${s.free.includes(i) ? 'free' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => select(i)}
            style={position(port.harbor)}
          >
            <span>{s.free.includes(i) ? <Check /> : <Anchor />}</span>
            <b>{port.name}</b>
          </button>
        ))}
        {finds.map((c) =>
          s.taken[c.id] ? null : (
            <button
              key={c.id}
              aria-label={`Track cargo on ${c.label}`}
              title={c.label + ' · Lost cargo'}
              className="map-find"
              style={position(c)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => pin({ x: c.x, z: c.z, label: c.label })}
            />
          ),
        )}
        <Sailboat className="map-player" style={position(s)} />
        {way && <MapPin className="map-pin" style={position(way)} />}
        <div className="map-zoom" onPointerDown={(e) => e.stopPropagation()}>
          <button aria-label="Zoom in" onClick={() => size(zoom * 1.5)} disabled={zoom >= 6}>
            <Plus />
          </button>
          <button aria-label="Zoom out" onClick={() => size(zoom / 1.5)} disabled={zoom <= 1}>
            <Minus />
          </button>
          <button aria-label="Reset chart" onClick={() => size(1)}>
            <RotateCcw />
          </button>
        </div>
      </div>
      <section className="map-key">
        <span className="eyebrow">
          {free ? 'Free harbor' : s.visited.includes(selected) ? 'Visited' : 'Uncharted port'} ·{' '}
          {Math.round(dist(s, a.harbor))} m
        </span>
        <h3>{a.name}</h3>
        <p>
          {free
            ? 'The landing was repelled. You may travel here from anywhere.'
            : `The fleet of ${stories[selected].boss} holds this stretch of coast.`}
        </p>
        <div className="map-sites">
          {points.map((p, i) => {
            const Icon = [UserRound, Sparkles, Anchor, Store][i];
            const marked = way?.label === p.label;
            return (
              <button key={i} onClick={() => pin(marked ? null : p)} className={marked ? 'marked' : ''}>
                <Icon />
                {i === 0
                  ? stories[selected].chief
                  : i === 1
                    ? s.gates.includes(selected)
                      ? 'Awakened gate'
                      : 'Spirit gate'
                    : i === 2
                      ? 'Landing pier'
                      : 'Storehouse'}
                {marked ? <Check /> : <MapPin />}
              </button>
            );
          })}
        </div>
        {way && (
          <button className="unpin" onClick={() => pin(null)}>
            <MapPin size={16} /> Clear waypoint
          </button>
        )}
        {free ? (
          <button
            className="gold-btn"
            onClick={() => {
              sim.travel(selected);
              close();
            }}
          >
            Fast travel <ChevronsRight />
          </button>
        ) : (
          <button
            className="gold-btn"
            onClick={() => {
              pin({ ...a.harbor, label: a.name });
              close();
            }}
          >
            Track port <Compass />
          </button>
        )}
        <small>Choose a port or tap the chart to set a waypoint. Zoom and drag to explore.</small>
      </section>
    </div>
  );
}
