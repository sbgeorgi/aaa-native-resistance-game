'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Compass,
  CornerDownLeft,
  Feather,
  Gamepad2,
  Maximize,
  Minimize,
  Play,
  Settings2,
  Settings as Cog,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Wordmark } from './Insignia';
import type { Settings } from '@/game/tales';

export type TitleAction = 'new' | 'continue' | 'controls' | 'settings' | 'credits';
type Props = {
  ready: boolean;
  canContinue: boolean;
  settings: Settings;
  choose: (action: TitleAction) => void;
  toggle: () => void;
  hover: () => void;
};
export function Hints() {
  return (
    <div className="key-help">
      <span>
        <kbd>
          <ArrowUp />
        </kbd>
        <kbd>
          <ArrowDown />
        </kbd>{' '}
        Navigate
      </span>
      <span>
        <kbd>
          <CornerDownLeft />
        </kbd>{' '}
        Select
      </span>
    </div>
  );
}
export function WindowTools({ sound, toggle }: { sound: boolean; toggle: () => void }) {
  const [full, setFull] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const check = () => setFull(!!document.fullscreenElement);
    check();
    document.addEventListener('fullscreenchange', check);
    return () => document.removeEventListener('fullscreenchange', check);
  }, []);
  const expand = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setNotice('Fullscreen is unavailable in this window');
      setTimeout(() => setNotice(''), 3000);
    }
  };
  return (
    <div className="window-tools">
      {notice && (
        <span className="window-notice" role="status">
          {notice}
        </span>
      )}
      <button
        className="orb"
        title={sound ? 'Mute audio' : 'Enable audio'}
        aria-label={sound ? 'Mute audio' : 'Enable audio'}
        onClick={toggle}
      >
        {sound ? <Volume2 /> : <VolumeX />}
      </button>
      <button
        className="orb fullscreen"
        title={full ? 'Exit fullscreen' : 'Fullscreen'}
        aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}
        onClick={expand}
      >
        {full ? <Minimize /> : <Maximize />}
      </button>
    </div>
  );
}
export function Embers() {
  return (
    <div className="embers" aria-hidden="true">
      {Array.from({ length: 58 }, (_, i) => (
        <i
          key={i}
          style={
            {
              '--dx': `${((i * 57) % 135) - 42}px`,
              '--sz': `${1 + ((i * 7) % 7.1) * 0.47}px`,
              left: `${(i * 43) % 98}%`,
              bottom: `${((i * 67) % 83) - 17}%`,
              animationDuration: `${(i % 8) + 6}s`,
              animationDelay: `${-((i * 43.8) % 15)}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
export function Title({ ready, canContinue, settings, choose, toggle, hover }: Props) {
  const [selected, setSelected] = useState(0);
  const buttons: { name: TitleAction; text: string; icon: typeof Settings2 }[] = [
    ...(canContinue ? [{ name: 'continue' as const, text: 'Continue', icon: Play }] : []),
    { name: 'new', text: 'New Game', icon: Compass },
    { name: 'settings', text: 'Settings', icon: Cog },
    { name: 'controls', text: 'Controls', icon: Gamepad2 },
    { name: 'credits', text: 'Credits', icon: Feather },
  ];
  const index = Math.min(selected, buttons.length - 1);
  useEffect(() => {
    if (!ready) return;
    const key = (e: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 's', 'S', 'w', 'W'].includes(e.key)) {
        e.preventDefault();
        hover();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        setSelected(
          (index + (['ArrowDown', 's', 'S'].includes(e.key) ? 1 : buttons.length - 1)) % buttons.length,
        );
      } else if (
        (e.key === 'Enter' || e.code === 'Space') &&
        !e.repeat &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault();
        choose(buttons[index].name);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <section
      className={`title-screen ${canContinue ? 'has-save' : ''}`}
      aria-label="Main menu"
      inert={!ready}
    >
      <div className="title-composition">
        <Wordmark />
        <nav className="title-options" aria-label="Game menu">
          {buttons.map(({ name, text, icon: Icon }, i) => (
            <button
              type="button"
              key={name}
              className={`game-entry ${index === i ? 'selected' : ''}`}
              onPointerMove={() => {
                if (index !== i) {
                  setSelected(i);
                  hover();
                }
              }}
              onFocus={() => setSelected(i)}
              onClick={() => choose(name)}
            >
              <Icon strokeWidth={1.65} />
              <span>{text}</span>
              <span className="entry-tip" aria-hidden="true">
                <i />
                <b />
                <i />
              </span>
            </button>
          ))}
        </nav>
      </div>
      <Hints />
      <WindowTools sound={settings.sound} toggle={toggle} />
    </section>
  );
}
