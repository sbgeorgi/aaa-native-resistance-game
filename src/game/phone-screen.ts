// How a phone is held: turned (the default) or upright. Tablets and computers never see any of this.
import type { Settings } from './catalog'

export type ScreenMode = NonNullable<Settings['screen']>

export const PORTRAIT = '(orientation: portrait)' // the same test the turned layout uses; a keyboard only shortens a page, so it cannot make this true

/** Touch first, with a short side no tablet has. screen.* does not shrink for a keyboard or an address bar */
export const isPhone = () =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 500

/** The whole decision: what to show, when to pause, when to lock */
export function phoneScreen(s: {
  phone: boolean
  mode?: ScreenMode // absent: never chosen, and counts as turned
  portrait: boolean
  playing: boolean // the world is loaded and has not failed
  paused?: boolean
  held?: boolean // the cue itself paused the game
  dialog?: boolean // a menu or a conversation is open, and owns the pause
}) {
  const turned = s.phone && s.mode !== 'upright', cue = turned && s.portrait && s.playing
  return {
    ask: s.phone && !s.mode, // the first-start choice, before play
    lock: turned, // on the tap that starts: full screen and landscape
    cue,
    pause: cue && !s.paused,
    resume: !cue && s.playing && !!s.held && !s.dialog, // never behind the error screen
  }
}

/** A double tap on Continue must not answer the question it has just opened */
export const seen = (shownAt: number, now: number) => now - shownAt >= 400

/** From a tap only. Android locks in full screen; iPhone has neither, so there the cue does the asking. Never an error */
export function turnPhone(box: HTMLElement | null) {
  const lock = () =>
    void (screen.orientation as (ScreenOrientation & { lock?: (to: string) => Promise<void> }) | undefined)?.lock?.('landscape').catch(() => {})
  if (document.fullscreenElement) lock()
  else box?.requestFullscreen?.().then(lock, () => {})
}

export function releasePhone() {
  try {
    screen.orientation?.unlock?.()
  } catch {}
}
