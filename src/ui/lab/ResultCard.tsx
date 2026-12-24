'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, Flag, RotateCcw } from 'lucide-react'
import { getScenario, type LabQuality, type ScenarioId } from '@/lib/trials'
import { nextScenario, rankOf, type TrialBest, type TrialRun } from '@/lib/trial-results'
import type { Settings } from '@/game/catalog'

export type Card = TrialRun & { best: TrialBest | null; beaten: boolean }
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export function ResultCard({ card, mode, quality, difficulty, chart, report, onRetry, onRecord }: {
  card: Card; mode: ScenarioId; quality: LabQuality; difficulty: Settings['difficulty']; chart: boolean
  report: 'idle' | 'sending' | 'saved' | 'error'; onRetry: () => void; onRecord: () => void
}) {
  const next = nextScenario(mode), box = useRef<HTMLDivElement>(null)
  // the card takes the keyboard, not a button: a jump still held as the fight ends must not restart it
  useEffect(() => box.current?.focus(), [])
  const stats = [['Time', clock(card.seconds)], [mode === 'broadside' ? 'Hull' : 'Vitality', `${card.vitality}%`], ['Parries', card.parries], ['Dodges', card.dodges], ['Hits taken', card.taken]]
  return <div className="lab-game-overlay" role="dialog" aria-modal="true" aria-label={card.won ? 'Trial cleared' : 'Trial lost'}><div ref={box} tabIndex={-1} className="lab-pause-card">
    <span className="lab-eyebrow"><i />{getScenario(mode).name} · {difficulty}</span>
    <h2>{card.won ? 'Trial cleared' : 'Trial lost'}</h2>
    {card.reason && <p>{card.reason}</p>}
    {card.won && <div className="lab-result-rank">{rankOf(card.score)}<small>Rank · {card.score} points</small></div>}
    <dl className="lab-result-stats">{stats.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <p>{card.best ? `Personal best: ${card.best.score} points · ${card.won ? `rank ${rankOf(card.best.score)} · ` : ''}${clock(card.best.seconds)}` : 'No personal best yet'}{card.beaten && <span className="lab-result-new">New best</span>}</p>
    <div className="lab-result-buttons">
      <button type="button" className={`lab-btn ${card.won && next ? 'lab-btn-ghost' : 'lab-btn-gold'}`} onClick={onRetry}><RotateCcw size={15} />Retry</button>
      {next && <Link className={`lab-btn ${card.won ? 'lab-btn-gold' : 'lab-btn-ghost'}`} href={`/play?mode=${next.id}&quality=${quality}&difficulty=${difficulty}${chart ? '&view=chart' : ''}`}>Next<ArrowRight size={15} /></Link>}
      <Link className="lab-btn lab-btn-ghost" href="/lab#systems"><ArrowLeft size={15} />Leave</Link>
    </div>
    <button type="button" className="lab-text-link" disabled={report === 'sending' || report === 'saved'} onClick={onRecord}><Flag size={13} />{report === 'saved' ? 'Run recorded' : report === 'sending' ? 'Recording…' : 'Record run'}</button>
    {report === 'error' && <p role="alert">The report was not recorded. Try again before leaving.</p>}
  </div></div>
}
