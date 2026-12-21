// The skills tab of the backpack panel (Tide Path today; the Currents board, seats and variations land here).
import { tidePath, skillGroups } from '@/game/catalog'
import { has, type Journey } from '@/game/journey'
import { GoldDiamond } from './Ornaments'

export function Currents({ j, done }: { j: Journey; done: (msg?: string) => void }) {
  const unlocked = has(j, 'ship_caravel')
  return (
    <>
      <div className="stat-info">
        Earn sunstones by awakening the courts and completing stories. Unlock each path in order.
      </div>
      <div className="skill-grid">
        {skillGroups.map((group, k) => (
          <section key={k}>
            <h3>
              <GoldDiamond />
              {group}
            </h3>
            {tidePath.map(([title, desc, cost], n) => {
              if ((n < 5 ? 0 : n < 10 ? 1 : n < 14 ? 2 : 3) !== k) return null
              const owned = j.tidePath.includes(n),
                need =
                  k === 2 && !has(j, 'spirit_ray')
                    ? 'Find the Laughing Ray'
                    : k === 3 && !unlocked
                      ? 'Claim the Free Tide'
                      : n !== [0, 5, 10, 14][k] && !j.tidePath.includes(n - 1)
                        ? 'Previous skill required'
                        : ''
              return (
                <button
                  key={title}
                  disabled={!!need || owned || j.stones < cost}
                  className={owned ? 'unlocked' : ''}
                  onClick={() => {
                    j.stones -= cost
                    j.tidePath.push(n)
                    done(title + ' unlocked')
                  }}
                >
                  <strong>{title}</strong>
                  <em>{desc}</em>
                  <small>{owned ? 'Learned' : need || `${cost} sunstone${cost > 1 ? 's' : ''}`}</small>
                </button>
              )
            })}
          </section>
        ))}
      </div>
    </>
  )
}
