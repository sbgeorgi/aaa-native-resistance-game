import { useEffect, type RefObject } from 'react'

// Focus moves into an overlay when it mounts (unless something inside already has it) and goes back to the opener when it unmounts.
// Moving from one overlay to the next remounts the container: the old one hands its opener on for the rest of that React flush.
let carried: Element | null = null

export function useModalFocus(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = ref.current
    const now = document.activeElement
    const opener = now && now !== document.body ? now : carried
    if (box && !box.contains(now)) box.focus()
    return () => {
      carried = opener
      queueMicrotask(() => (carried = null)) // passive cleanups and the next mount run in one flush, before this
      // the opener may be gone (the HUD unmounts under an overlay) or still inert behind the next overlay: only a live element takes focus
      if (opener instanceof HTMLElement && opener.isConnected && !box?.contains(opener)) opener.focus()
    }
  }, [ref])
}
