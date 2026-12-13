import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  Diamond,
  Flag,
  Gem,
  MapPin,
} from 'lucide-react'
import { quests, scenes } from '../content'
import { towns, type Journey } from '../game/world'

export function Journal({
  journey,
  onTrack,
  onClaim,
}: {
  journey: Journey
  onTrack: (id: string) => void
  onClaim: (id: string) => void
}) {
  const [selected, setSelected] = useState(journey.tracked)
  const [filter, setFilter] = useState<'active' | 'complete'>('active')
  const available = quests.filter((q) =>
    filter === 'complete' ? journey.claimed.includes(q.id) : !journey.claimed.includes(q.id),
  )
  const q = available.find((q) => q.id === selected) ?? available[0]
  const objectives = q?.objectives(journey) ?? []
  const complete = objectives.every((o) => o.done)
  return (
    <main className="book-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="small-diamond" />
            The island chronicles
          </div>
          <h1>Quest journal</h1>
        </div>
        <div className="page-meta">
          <BookOpen size={16} />
          {journey.claimed.length} of {quests.length} quests completed
        </div>
      </div>
      <div className="journal-layout">
        <aside className="quest-list">
          <div className="line-tabs">
            <button className={filter === 'active' ? 'active' : ''} onClick={() => setFilter('active')}>
              In progress <small>{quests.length - journey.claimed.length}</small>
            </button>
            <button className={filter === 'complete' ? 'active' : ''} onClick={() => setFilter('complete')}>
              Completed <small>{journey.claimed.length}</small>
            </button>
          </div>
          {available.map((quest) => (
            <button
              className={`quest-row ${q?.id === quest.id ? 'selected' : ''}`}
              key={quest.id}
              onClick={() => setSelected(quest.id)}
            >
              <span className="quest-symbol">
                {journey.claimed.includes(quest.id) ? <CheckCheck size={20} /> : <Diamond size={19} />}
              </span>
              <span>
                <small>{quest.category}</small>
                <strong>{quest.name}</strong>
              </span>
              {journey.tracked === quest.id ? (
                <Flag size={13} className="tracked-flag" />
              ) : (
                <ChevronRight size={14} />
              )}
            </button>
          ))}
          {!available.length && (
            <p className="empty-copy">
              {filter === 'complete'
                ? 'Your completed stories will appear here.'
                : 'Every story in your journal is complete.'}
            </p>
          )}
        </aside>
        {q ? (
          <article className="quest-detail" key={q.id}>
            <div className="quest-banner" style={{ backgroundImage: `url(${scenes[q.site % 3].image})` }}>
              <span className="eyebrow">
                <MapPin size={12} />
                {towns[q.site].name} Island
              </span>
            </div>
            <div className="quest-copy">
              <span className="eyebrow">{q.category}</span>
              <h2>{q.name}</h2>
              <p>{q.intro}</p>
              <h4>Objectives</h4>
              <ul className="objectives">
                {objectives.map((o) => (
                  <li key={o.text} className={o.done ? 'done' : ''}>
                    {o.done ? <Check size={14} /> : <span className="objective-diamond" />}
                    {o.text}
                  </li>
                ))}
              </ul>
              <div className="reward-line">
                <Gem size={16} />
                <span>Quest reward</span>
                <strong>
                  {q.reward} {q.reward === 1 ? 'sunstone' : 'sunstones'}
                </strong>
              </div>
              {journey.claimed.includes(q.id) ? (
                <div className="completed-label">
                  <CheckCheck size={16} />
                  Quest complete
                </div>
              ) : complete ? (
                <button className="gold-button" onClick={() => onClaim(q.id)}>
                  <Gem size={15} />
                  Claim reward
                </button>
              ) : (
                <button
                  className={`outline-button ${journey.tracked === q.id ? 'is-tracked' : ''}`}
                  onClick={() => onTrack(q.id)}
                >
                  {journey.tracked === q.id ? <Check size={15} /> : <Flag size={15} />}
                  {journey.tracked === q.id ? 'Quest tracked' : 'Track quest'}
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </article>
        ) : (
          <div className="journal-empty">
            <BookOpen size={42} strokeWidth={0.8} />
            <h2>A story still unfolding</h2>
            <p>Complete a quest and collect its reward to record it here.</p>
          </div>
        )}
      </div>
    </main>
  )
}
