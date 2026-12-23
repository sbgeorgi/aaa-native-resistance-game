import { Seamanship } from './water/Harbour'
import { useState } from 'react'
import { Check, Circle, Compass, MapPin } from 'lucide-react'
import { acts, campaign, chapters } from '@/game/missions'
import { charts, count, current, duration, has, routeTo, unity } from '@/game/journey'
import { UNITY_GOAL, totals, unityLabel } from '@/game/ui-rules'
import { islands } from '@/game/world'
import { UNIQUES } from '@/game/packs'
import { elders, items, wildlife } from '@/game/catalog'
import { chiefPoints, header, inscriptions } from '@/game/places'
import { LORE } from '@/game/delve/lore'
import { vaultArt } from './delve/Threshold'
import { GoldDiamond, Sun } from './Ornaments'
import type { PanelProps } from './Panels'

const mystery = [
  [
    'quiet_noticed',
    'The Quiet',
    'Twelve hurricane seasons have passed without a storm. An empty pedestal in Maruva suggests someone is removing zemís.',
  ],
  [
    'vision_chests',
    'Iron chests',
    'I saw the missing figures at sea, sailing toward a fortress on a coral island.',
  ],
  [
    'knows_cage',
    'The sun song',
    'When the islands sing together, storms form. Toribio knows how to keep the voices apart.',
  ],
  [
    'knows_araya_alive',
    'The Living Tide',
    'The woman under Fuerte Hierro bears my mark. My mother is alive. Iri knew.',
  ],
  ['herald_pact', 'A promise', 'The storm is ready. All it asks is for us to open the cage.'],
]
export function Journal({ j, game, close, refresh }: PanelProps) {
  const [tab, setTab] = useState('Journey'),
    [selected, setSelected] = useState(j?.mission || 0)
  if (!game || !j) return null
  const m = campaign[selected],
    q = current(j),
    on = selected === j.mission,
    tasks = campaign.slice(0, j.mission + 1)
  const stars = unity(j),
    log = tab === 'Side quests' ? game.sim.errands.log : null
  return (
    <>
      <div className="subnav">
        {['Journey', 'Side quests', 'Seamanship', 'Island stories', 'The Quiet', 'Discoveries'].map((n) => (
          <button key={n} onClick={() => setTab(n)} className={tab === n ? 'selected' : ''}>
            {n}
          </button>
        ))}
        <span className="wallet" title={`Unity toward ${UNITY_GOAL}`}>
          <Sun /> {unityLabel(stars)} unity
          <progress max={UNITY_GOAL} value={Math.floor(stars)} aria-label="Unity" />
        </span>
      </div>
      {tab === 'Journey' ? (
        <div className="journal-layout">
          <nav className="section-list">
            {[...tasks].reverse().map((t, k) => (
              <button
                className={m === t ? 'selected' : ''}
                key={t.id}
                onClick={() => setSelected(campaign.indexOf(t))}
              >
                {k === 0 ? <GoldDiamond /> : <Check />}
                <span>
                  {t.name}
                  <small>
                    {acts[t.act]} · {islands[t.site].name}
                  </small>
                </span>
              </button>
            ))}
          </nav>
          {m ? (
            <section className="journal-copy">
              <div
                className="journal-pic"
                style={{
                  backgroundImage: `linear-gradient(90deg,#0b0806ee,transparent 80%),url(${islands[m.site].image})`,
                }}
              >
                <div className="eyebrow">{chapters[m.act]}</div>
                <h2>{m.name}</h2>
              </div>
              <div className="step-list">
                {m.steps.map((b, n) => (
                  <div key={n} className={on && n === j.beat ? 'active' : on && n > j.beat ? 'future' : ''}>
                    {!on || n < j.beat ? <Check /> : on && n === j.beat ? <GoldDiamond /> : <Circle />}
                    <span>
                      {on && n === j.beat ? q?.label : b.label}
                      {b.count > 1 && on && n === j.beat ? ` · ${Math.min(j.done, b.count)}/${b.count}` : ''}
                    </span>
                  </div>
                ))}
              </div>
              {(j.missionTimes[m.id]?.deaths ?? 0) > 0 && (
                <p className="journal-note">Falls in this chapter · {j.missionTimes[m.id].deaths}</p>
              )}
              {on ? (
                <button
                  className="secondary"
                  onClick={() => {
                    game.sim.followStory()
                    refresh()
                    close()
                  }}
                >
                  <Compass />
                  Track story
                </button>
              ) : (
                <p>
                  Completed ·{' '}
                  {duration((j.missionTimes[m.id]?.finishedAt || 0) - (j.missionTimes[m.id]?.startedAt || 0))}
                </p>
              )}
              {on && game.sim.recent.length > 0 && (
                <div className="recent-notes">
                  <h3>Recent</h3>
                  <ul>
                    {[...game.sim.recent].reverse().map((t, n) => (
                      <li key={n}>{t.replace(/^\+1\s+/, 'Found ')}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ) : (
            <section className="journal-copy journal-done">
              {/* eslint-disable-next-line @next/next/no-img-element -- static art */}
              <img src="/ui/kit/crest.webp" alt="" />
              <h2>Open Waters</h2>
              <p>The islands are sovereign. The rest of the chart is yours.</p>
            </section>
          )}
        </div>
      ) : tab === 'Seamanship' ? (
        <Seamanship j={j} />
      ) : tab === 'Side quests' ? (
        <div className="story-grid">
          {!log!.open.length && !log!.done.length && <p>People with a gold sign above them have something to ask.</p>}
          {log!.open.map((q) => (
            <section key={q.id}>
              <small className="eyebrow">{islands[q.site].name}</small>
              <h3>{q.name}</h3>
              <p>
                {q.step}
                {q.of > 1 && ` · ${q.n}/${q.of}`}
              </p>
              <button
                className="secondary"
                aria-pressed={q.tracked}
                onClick={() => {
                  game.sim.errands.track(q.id)
                  refresh()
                }}
              >
                {q.tracked ? <Check /> : <Circle />}
                {q.tracked ? 'Tracked' : 'Track'}
              </button>
              <button
                className="secondary"
                onClick={() => {
                  routeTo(j, q.at, q.name)
                  close()
                }}
              >
                <MapPin />
                Show the way
              </button>
            </section>
          ))}
          {log!.done.map((q) => (
            <section key={q.id}>
              <small className="eyebrow">{islands[q.site].name} · Finished</small>
              <h3>{q.name}</h3>
              <p>{q.after.split('|').join(': ')}</p>
            </section>
          ))}
        </div>
      ) : tab === 'Island stories' ? (
        <div className="story-grid">
          {elders.map(([name, title, ask, id, num], n) => {
            const taken = has(j, `quest_${n}_begun`),
              complete = has(j, `quest_${n}_done`)
            return (
              <section key={name}>
                <small className="eyebrow">{name}</small>
                <h3>{title}</h3>
                <p>{taken ? ask : 'Visit ' + name + ' to hear this story.'}</p>
                {taken && !complete && (
                  <strong>
                    {items[id].name} · {j.inventory[id] || 0} / {num}
                  </strong>
                )}
                {complete ? (
                  <span className="text-gold">Complete · +3 unity</span>
                ) : (
                  <button
                    className="secondary"
                    disabled={game.sim.below}
                    onClick={() => {
                      routeTo(j, chiefPoints[n], 'Meet ' + name)
                      refresh()
                      close()
                    }}
                  >
                    <MapPin />
                    Mark on compass
                  </button>
                )}
              </section>
            )
          })}
          {charts.map(({ id, title, detail, xp, gold }) => (
            <section key={id}>
              <small className="eyebrow">Chart</small>
              <h3>{title}</h3>
              <p>{detail}</p>
              {has(j, 'chart_' + id) ? (
                <span className="text-gold">Complete</span>
              ) : (
                <strong>
                  +{xp} XP{gold > 0 ? ` · +${gold} guanín` : ''}
                </strong>
              )}
            </section>
          ))}
        </div>
      ) : tab === 'The Quiet' ? (
        <div className="journal-mystery">
          <h2>In Amana’s hand</h2>
          <p>
            We were supposed to be racing today. Every year I stare out at the point just before we leave.
            Every year I think I see my mother there.
          </p>
          {mystery.map(
            ([f, title, desc]) =>
              has(j, f) && (
                <div key={f}>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                </div>
              ),
          )}
        </div>
      ) : (
        <div className="story-grid">
          {[
            ['Islands', j.discovered.length, totals.islands, 'surge'],
            ['Wildlife', j.fauna.length, totals.wildlife, 'claws'],
            ['Sun courts', count(j, 'court_'), totals.courts, 'sun'],
            ['Watches', count(j, 'outpost_'), totals.watches, 'clash'],
            ['Lost cargo', count(j, 'cargo_'), totals.cargo, 'anchor'],
            ['Echoes', count(j, 'echo_'), totals.echoes, 'eddy'],
            ['Songs', count(j, 'song_'), totals.songs, 'conch'],
            ['Fleet bounties', count(j, 'bounty_'), totals.bounties, 'prow'],
            ['Chambers', count(j, 'ruin_'), totals.chambers, 'vortex'],
            ['Sacred returns', count(j, 'zemi_returned_'), totals.zemi, 'spirit'],
          ].map(([name, n, t, art]) => (
            <section key={name} className="discovery">
              {/* eslint-disable-next-line @next/next/no-img-element -- static art */}
              <img src={`/ui/skills/${art}.webp`} alt="" />
              <h3>{name}</h3>
              <strong>
                {n} / {t}
              </strong>
              <progress max={Number(t)} value={Number(n)} />
            </section>
          ))}
          <section className="discovery">
            {/* eslint-disable-next-line @next/next/no-img-element -- static art */}
            <img src="/ui/skills/maw.webp" alt="" />
            <h3>Named foes</h3>
            <strong>
              {UNIQUES.filter((q) => j.slain[q.id]).length} / {UNIQUES.length}
            </strong>
            {UNIQUES.map((q) => (
              <p key={q.id}>
                {j.slain[q.id] ? `${q.name} · slain ×${j.slain[q.id]}. ${q.lore}` : `Unknown · ${q.lair ? 'keeps a lair on' : 'roams'} ${islands[q.site].name}`}
              </p>
            ))}
          </section>
          <p>Reunite six shores and help their communities. At {UNITY_GOAL} unity, the islands will sing as one.</p>
        </div>
      )}
    </>
  )
}

const history = [
  [
    'The Sovereign Isles',
    'The sea drowned Amana and then gave her back. As an armada approaches in hurricane season, the storms have fallen silent. Six islands must set aside twelve years of quarrels.',
  ],
  [
    'A historical fantasy',
    'These fictional islands take inspiration from the Caribbean around 1512 and the living cultures of the Taíno. Amana, the powers, temples, characters, and spirits are invented. Taíno peoples, descendants, and communities are very much alive today.',
  ],
  [
    'Amana',
    'At seventeen, Iri’s ward is already a harbor pilot. She can read a reef from the way a swell breaks. Her mother’s old sun mark is the one thing she cannot read.',
  ],
  [
    'Araya',
    'The last Tideborn disappeared when a scouting caravel went down off Aroa twelve years ago. Her people still mark the anniversary with a canoe race.',
  ],
]
const words = [
  ['Bohío', 'A traditional dwelling, often round, made with local wood, palm leaves and plant fibers.'],
  ['Caney', 'A larger dwelling associated with a community leader.'],
  ['Batey', 'A communal plaza, also associated with ball games.'],
  ['Conuco', 'A cultivated plot. Raised mounds can support crops such as yuca.'],
  ['Casabe', 'A flat cassava bread, still made throughout the Caribbean.'],
  ['Canoa', 'A dugout boat. The English word “canoe” comes to us through Spanish from a Taíno word.'],
  ['Guanín', 'An alloy of gold, silver and copper. Its use as a currency in the game is fictional.'],
  [
    'Zemí',
    'A sacred presence, also embodied in carved forms. In this story, the goal is always to return them to their communities.',
  ],
]
export function Codex({ j }: PanelProps) {
  const [tab, setTab] = useState('Origins'),
    [idx, setIdx] = useState(0)
  const archives =
    j?.flags
      .filter((f) => f.startsWith('inscription_'))
      .map((f) => {
        const i = Number(f.split('_')[1]),
          s = Math.floor(i / 2)
        return [header(s) + ' · ' + ((i % 2) + 1), inscriptions[s][i % 2]]
      }) || []
  const topics =
    tab === 'Origins'
      ? history
      : tab === 'Glossary'
        ? words
        : tab === 'Tablets'
        ? LORE.flatMap((l, s) =>
            l.tablets.map((text, i) => [header(s) + ' · ' + (i + 1), j?.delve?.lore.includes(s * 3 + i) ? text : 'Not yet read.']),
          )
        : tab === 'Archaeology'
          ? archives.length
            ? archives
            : [
                [
                  'Hidden chambers',
                  'Visit the carved gateway west of the fire on Aroa or descend beneath the sun courts. Read the two inscriptions in each gallery to preserve them here.',
                ],
              ]
          : wildlife.map(([, n, d]) => [n, d])
  const pic =
    tab === 'Tablets'
      ? vaultArt(Math.floor(idx / 3))
      : tab === 'Archaeology'
      ? '/scenes/itana.jpg'
      : tab === 'Wildlife'
        ? idx === 2 || idx === 4 || idx === 5
          ? '/scenes/itabo.jpg'
          : '/art/eastern-cliffs.jpg'
        : tab === 'Glossary'
          ? '/art/coastal-materials.jpg'
          : idx === 1
            ? '/art/aroa-harbor.jpg'
            : idx === 3
              ? '/scenes/ceniza.jpg'
              : '/scenes/aroa.jpg'
  return (
    <>
      <div className="subnav">
        {['Origins', 'Glossary', 'Wildlife', 'Archaeology', 'Tablets'].map((n) => (
          <button
            key={n}
            className={tab === n ? 'selected' : ''}
            onClick={() => {
              setIdx(0)
              setTab(n)
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="journal-layout">
        <nav className="section-list">
          {topics.map(([title], i) => (
            <button key={title} className={idx === i ? 'selected' : ''} onClick={() => setIdx(i)}>
              {j?.fauna.includes(i) && tab === 'Wildlife' ? <Check /> : <GoldDiamond size={13} />}
              <span>{title}</span>
            </button>
          ))}
        </nav>
        <article className="codex-copy" key={tab + idx}>
          <div className="codex-art" style={{ backgroundImage: `url(${pic})` }} />
          <div className="eyebrow">
            {tab} · {String(idx + 1).padStart(2, '0')}
          </div>
          <h2>{topics[idx]?.[0]}</h2>
          <p>{topics[idx]?.[1]}</p>
          {tab === 'Origins' && idx === 0 && (
            <p>
              Our archipelago is fictional, inspired by Taíno culture and the landscapes of Central America.
              It is not a reconstruction of a real community.
            </p>
          )}
          {tab === 'Origins' || tab === 'Glossary' ? (
            <a
              href="https://americanindian.si.edu/nk360/pdf/Taino-Gallery-Guide-English.pdf"
              target="_blank"
              rel="noreferrer"
            >
              Smithsonian · Taíno gallery guide ↗
            </a>
          ) : null}
        </article>
      </div>
    </>
  )
}
