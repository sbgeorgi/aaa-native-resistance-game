import type { Metadata } from 'next'
import { getScenario, isQuality, isScenario } from '@/lib/trials'
import { GamePlay } from '@/ui/lab/GamePlay'
import './game.css'
import '@/app/campaign/skin-fx.css'

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ mode?: string }> }): Promise<Metadata> {
  const { mode } = await searchParams
  return { title: `${getScenario(isScenario(mode) ? mode : 'sail').name} | Tideborn Playtest` }
}

export default async function PlayPage({ searchParams }: { searchParams: Promise<{ mode?: string; quality?: string; difficulty?: string }> }) {
  const { mode, quality, difficulty } = await searchParams
  return <GamePlay mode={isScenario(mode) ? mode : 'sail'} quality={isQuality(quality) ? quality : 'Balanced'} difficulty={difficulty === 'Story' || difficulty === 'Hard' ? difficulty : 'Normal'} />
}
