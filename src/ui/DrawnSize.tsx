'use client'
import { useEffect, useState } from 'react'
import { drawnNow } from '@/game/upscale'

/** The size the world is drawn at now, beside the resolution setting. */
export function DrawnSize() {
  const [text, set] = useState(drawnNow.text)
  useEffect(() => {
    const id = setInterval(() => set(drawnNow.text), 300)
    return () => clearInterval(id)
  }, [])
  return text ? <small> · {text}</small> : null
}
