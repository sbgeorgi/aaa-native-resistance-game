'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Runtime } from '@/game/runtime';
import { begin, defaults, layouts, validate, type Journey, type Panel, type Settings } from '@/game/tales';
import { Soundscape } from '@/game/sound';
import { Title, Embers, type TitleAction } from './Title';
import { Crest } from './Insignia';
import { PanelView } from './Panels';
import { Hud } from './Hud';
import './adventure.css';

const SAVE = 'araya.archipelago.v1',
  CONFIG = 'araya.options.v1';
function read(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}
function write(key: string, payload: string) {
  try {
    localStorage.setItem(key, payload);
    return true;
  } catch {
    return false;
  }
}
function options(): Settings {
  const o = read(CONFIG);
  const result = { ...defaults };
  if (o && typeof o === 'object') {
    for (const [k, value] of Object.entries(o))
      if (k in result && typeof value === typeof result[k as keyof Settings])
        Object.assign(result, { [k]: value });
    if (!layouts.includes(result.quality)) result.quality = 'Balanced';
    result.volume = Math.min(1, Math.max(0, result.volume));
    result.look = Math.min(2, Math.max(0.25, result.look));
  }
  return result;
}
export function Adventure() {
  const container = useRef<HTMLDivElement>(null),
    session = useRef<Runtime | null>(null);
  const audio = useRef(new Soundscape());
  const [settings, setSettings] = useState<Settings>(defaults);
  const [activeGame, showGame] = useState<Runtime | null>(null);
  const [state, display] = useState<'title' | 'loading' | 'playing' | 'fail'>('title');
  const [panels, setPanels] = useState<Panel[]>([]);
  const [load, progress] = useState({ fraction: 0, label: '' });
  const [saved, remember] = useState(false);
  const sync = useRef<Promise<unknown>>(Promise.resolve());
  const saveRef = useRef<Journey | null>(null);
  const launching = useRef(false);
  const soundArmed = useRef(false);
  const top = panels[panels.length - 1];
  const change = useCallback((o: Settings) => {
    setSettings(o);
    if (session.current) session.current.sim.settings = o;
    write(CONFIG, JSON.stringify(o));
    audio.current.sync(o);
    soundArmed.current = true;
  }, []);
  const accept = useCallback(() => {
    if (!soundArmed.current) audio.current.sync(settings);
    soundArmed.current = true;
    audio.current.play('choose');
  }, [settings]);
  const open = useCallback((p: Panel) => {
    session.current?.pause();
    setPanels((old) => [...old, p]);
    audio.current.play('choose');
  }, []);
  const close = useCallback(() => {
    setPanels([]);
    session.current?.resume();
    audio.current.play('hover');
  }, []);
  const back = useCallback(() => {
    if (panels.length <= 1) close();
    else {
      setPanels((p) => p.slice(0, -1));
      audio.current.play('hover');
    }
  }, [panels.length, close]);
  const save = useCallback(() => {
    const runtime = session.current;
    if (!runtime) return;
    const snapshot = runtime.sim.s;
    const payload = JSON.stringify(snapshot);
    saveRef.current = JSON.parse(payload);
    remember(true);
    const backup = write(SAVE, payload);
    sync.current = sync.current
      .then(async () => {
        const result = await fetch('/api/journey', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        });
        if (!result.ok) throw Error('Save unavailable');
      })
      .catch(() => {
        if (!backup) session.current?.sim.notify('Storage unavailable · Keep this window open');
      });
  }, []);
  useEffect(() => {
    const a = audio.current;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      setSettings(options());
      const cached = read(SAVE);
      if (validate(cached)) {
        saveRef.current = cached;
        remember(true);
      }
    });
    const load = fetch('/api/journey', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const entry = data?.save;
        if (
          live &&
          !launching.current &&
          !session.current &&
          validate(entry) &&
          (!saveRef.current || entry.savedAt > saveRef.current.savedAt)
        ) {
          saveRef.current = entry;
          remember(true);
          write(SAVE, JSON.stringify(entry));
        }
      })
      .catch(() => {});
    sync.current = load;
    const clock = setInterval(() => {
      if (!document.hidden) {
        const sim = session.current?.sim;
        a.update(!sim || sim.sailing || sim.swim || sim.y < 4);
      }
    }, 440);
    return () => {
      live = false;
      clearInterval(clock);
      session.current?.dispose();
      a.dispose();
    };
  }, []);
  useEffect(() => {
    if (!top) return;
    const keys = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (
        e.code === 'Escape' ||
        (top === 'pause' && e.code === 'KeyP') ||
        (top === 'map' && e.code === 'KeyM') ||
        (top === 'journal' && e.code === 'KeyJ') ||
        (top === 'pack' && ['KeyI', 'KeyB', 'Tab'].includes(e.code)) ||
        (top === 'controls' && e.code === 'KeyH')
      ) {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [top, back]);
  const exit = () => {
    if (session.current) {
      if (state === 'playing') session.current.sim.save();
      session.current.dispose();
      session.current = null;
    }
    container.current?.replaceChildren();
    showGame(null);
    setPanels([]);
    display('title');
    launching.current = false;
    accept();
  };
  async function launch(resume = false) {
    if (launching.current) return;
    launching.current = true;
    const journey = resume && saveRef.current ? structuredClone(saveRef.current) : begin();
    setPanels([]);
    display('loading');
    progress({ fraction: 0.018, label: 'Opening the sea chart' });
    try {
      const { Runtime } = await import('@/game/runtime');
      if (!container.current) return;
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-label', 'Island adventure. Move with WASD, drag to look, H for controls.');
      container.current.replaceChildren(canvas);
      const game = new Runtime(canvas, journey, settings, {
        cue: audio.current.play,
        settings: change,
        panel: open,
        save,
      });
      session.current = game;
      await game.init((fraction, label) => progress({ fraction, label }));
      if (session.current !== game) return;
      game.sim.save();
      showGame(game);
      display('playing');
      game.resume();
      audio.current.play('gate');
    } catch (err) {
      console.error('Journey initialization failed', err);
      display('fail');
    }
  }
  function choose(action: TitleAction) {
    accept();
    if (action === 'new') {
      if (saved) setPanels(['confirm']);
      else void launch();
    } else if (action === 'continue') void launch(true);
    else setPanels([action]);
  }
  const playing = state === 'playing';
  return (
    <main className={`adventure ${settings.motion ? '' : 'nowind'}`}>
      <div className="world" ref={container} aria-hidden={!playing} />
      {!playing && (
        <div className="backdrop" aria-hidden="true">
          {/* One optimized local texture. The natural aspect is important for framing the guardian. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="title-painting"
            src="/art/arrival.webp"
            alt=""
            width={1672}
            height={941}
            fetchPriority="high"
          />
          <div className="ambience" />
          <Embers />
        </div>
      )}
      {state === 'title' && (
        <Title
          canContinue={saved}
          ready={!top}
          settings={settings}
          choose={choose}
          hover={() => audio.current.play('hover')}
          toggle={() => {
            change({ ...settings, sound: !settings.sound });
            if (!settings.sound) setTimeout(() => audio.current.play('found'), 115);
          }}
        />
      )}
      {state === 'loading' && (
        <section className="voyage" role="status">
          <Crest />
          <h2>{load.label}</h2>
          <div
            role="progressbar"
            aria-valuenow={Math.floor(load.fraction * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: load.fraction * 100 + '%' }} />
          </div>
          <p>Follow the gold marker. Press H for controls.</p>
        </section>
      )}
      {state === 'fail' && (
        <section className="voyage">
          <Crest />
          <h2>The islands could not be loaded</h2>
          <p>Return to the menu to try again. Your previous save has not changed.</p>
          <button className="gold-btn" onClick={exit}>
            Main menu
          </button>
        </section>
      )}
      {playing && activeGame && !top && <Hud game={activeGame} />}
      {top && (
        <PanelView
          key={top}
          panel={top}
          open={open}
          game={activeGame?.sim || null}
          settings={settings}
          change={change}
          close={close}
          back={back}
          exit={exit}
          restart={() => void launch()}
        />
      )}
    </main>
  );
}
