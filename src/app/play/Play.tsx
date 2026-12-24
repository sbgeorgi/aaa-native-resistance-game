'use client'
import { useSearchParams } from 'next/navigation'
import { isQuality, isScenario } from '@/lib/trials'
import { GamePlay } from '@/ui/lab/GamePlay'

export function Play() {
  const q = useSearchParams()
  const mode = q.get('mode') ?? undefined, quality = q.get('quality') ?? undefined, difficulty = q.get('difficulty')
  const id = isScenario(mode) ? mode : 'sail' // keyed: the card's Next is a fresh trial
  return <GamePlay key={id} mode={id} chart={q.get('view') === 'chart'} quality={isQuality(quality) ? quality : 'Balanced'} difficulty={difficulty === 'Story' || difficulty === 'Hard' ? difficulty : 'Normal'} />
}
