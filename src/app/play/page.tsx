import { Suspense } from 'react'
import { Play } from './Play'
import './game.css'
import '@/app/campaign/skin-fx.css'

export const metadata = { title: 'Tideborn Playtest' }

// The address is read in the browser: the live page is a static export and has no server to read it.
export default function PlayPage() {
  return <Suspense><Play /></Suspense>
}
