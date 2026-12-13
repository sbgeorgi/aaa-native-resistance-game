import { useState } from 'react';
import { ArrowLeftRight, Check, ChevronsRight, Feather, MapPin, PackageOpen, Sparkles } from 'lucide-react';
import { beach, dist, elder, finds, keeper, ports, shrine } from '@/game/archipelago';
import {
  capacity,
  deals,
  fauna,
  gifts,
  items,
  kinds,
  lore,
  maxHp,
  stories,
  targetPort,
  total,
  type Item,
} from '@/game/tales';
import type { Simulation } from '@/game/simulation';
import { ItemIcon, SpiritIcon } from './Insignia';

type Props = { sim: Simulation; close: () => void };
export function Tabs({
  labels,
  active,
  set,
}: {
  labels: string[];
  active: number;
  set: (n: number) => void;
}) {
  return (
    <div className="book-tabs">
      {labels.map((l, i) => (
        <button key={l} onClick={() => set(i)} className={active === i ? 'here' : ''}>
          {l}
        </button>
      ))}
    </div>
  );
}
export function Journal({ sim, close }: Props) {
  const { s } = sim;
  const [tab, set] = useState(0);
  const next = targetPort(s);
  const lost = finds.filter((c) => !s.taken[c.id]).sort((a, b) => dist(s, a) - dist(s, b));
  const track = (i: number, what: 'story' | 'person' | 'gate') => {
    const a = ports[i],
      p =
        what === 'person' ? (i === 0 && !s.met ? elder : keeper(a)) : what === 'gate' ? shrine(a) : beach(a);
    const name = what === 'person' ? stories[i].chief : what === 'gate' ? 'Spirit gate' : stories[i].title;
    sim.waypoint({ ...p, label: `${name} · ${a.name}` });
    sim.notify('Waypoint set', 'found');
    close();
  };
  return (
    <div className="records">
      <Tabs labels={['Quests', 'Harbors', 'Wildlife', 'Field notes']} active={tab} set={set} />
      <div className="ledger">
        {tab === 0 && (
          <>
            <div className="ledger-lead">
              <div>
                <span className="eyebrow">
                  Campaign · {s.free.length} / {ports.length} free
                </span>
                <h3>{sim.objective.title}</h3>
                <p>{sim.objective.task}</p>
              </div>
              {next >= 0 && (
                <button
                  className="line-btn"
                  onClick={() => track(s.met ? next : 0, s.met ? 'story' : 'person')}
                >
                  <MapPin />
                  Track
                </button>
              )}
            </div>
            <div className="ledger-lead">
              <div>
                <span className="eyebrow">
                  Spirit gates · {s.gates.length} / {ports.length}
                </span>
                <h3>The dreaming sea</h3>
                <p>
                  Follow the sky rays to the stone gates. Each awakening increases maximum health and grants
                  two spirit pearls.
                </p>
              </div>
              {s.gates.length < ports.length && (
                <button
                  className="line-btn"
                  onClick={() =>
                    track(
                      s.gates.includes(sim.near) ? ports.findIndex((_, i) => !s.gates.includes(i)) : sim.near,
                      'gate',
                    )
                  }
                >
                  <MapPin />
                  Track
                </button>
              )}
            </div>
            <div className="ledger-lead">
              <div>
                <span className="eyebrow">
                  Cargo · {finds.length - lost.length} / {finds.length}
                </span>
                <h3>The missing flotilla</h3>
                <p>
                  Search the shores of wild islands for the flotilla’s lost chests. Recover three to earn a
                  sun knot.
                </p>
              </div>
              {lost.length > 0 && (
                <button
                  className="line-btn"
                  onClick={() => {
                    const { x, z, label } = lost[0];
                    sim.waypoint({ x, z, label });
                    sim.notify('Tracking cargo · ' + label, 'found');
                    close();
                  }}
                >
                  <MapPin />
                  Track
                </button>
              )}
            </div>
            <h4>
              Village requests · {s.done.length} / {stories.length}
            </h4>
            {stories.map((t, i) => {
              const done = s.done.includes(i);
              const joined = s.accepted.includes(i);
              return (
                <div className="record" key={t.title}>
                  <div>
                    <b>{t.side}</b>
                    <small>
                      {done
                        ? 'Complete · Sun knot received'
                        : joined
                          ? `${t.chief} · ${items[t.item].name} ${s.bag[t.item] || 0} / ${t.count}`
                          : `Meet ${t.chief} in ${ports[i].name}`}
                    </small>
                  </div>
                  {done ? (
                    <Check />
                  ) : (
                    <button
                      className="icon-btn"
                      onClick={() => track(i, 'person')}
                      title={`Track ${t.chief}`}
                    >
                      <MapPin />
                    </button>
                  )}
                </div>
              );
            })}
          </>
        )}
        {tab === 1 && (
          <>
            {ports.map((a, i) => (
              <div className="ledger-lead" key={a.name}>
                <div>
                  <span className="eyebrow">
                    {a.name} · {s.free.includes(i) ? 'Free' : stories[i].boss}
                  </span>
                  <h3>{stories[i].title}</h3>
                  <p>{stories[i].lead}</p>
                </div>
                {s.free.includes(i) ? (
                  <Check />
                ) : (
                  <button className="line-btn" onClick={() => track(i, 'story')}>
                    <MapPin />
                    Track
                  </button>
                )}
              </div>
            ))}
          </>
        )}
        {tab === 2 && (
          <>
            <h4>
              {s.seen.length} of {fauna.length} studied
            </h4>
            <p>Approach wildlife and use Interact to study it.</p>
            {fauna.map((n, i) => (
              <div className="record fauna" key={n[0]}>
                {i < 5 ? <Feather /> : <Sparkles />}
                <div>
                  <b>{n[1]}</b>
                  <p>
                    {s.seen.includes(i)
                      ? n[2]
                      : [
                          'Look in the lower canopy.',
                          'Look over the water at a pier.',
                          'Look just beyond the shallows.',
                          'Search the wet sand.',
                          'Look near a hillside trail.',
                          'Follow the light above a spirit gate.',
                          'Return to a gate you have awakened.',
                        ][i]}
                  </p>
                </div>
                {s.seen.includes(i) && <Check />}
              </div>
            ))}
          </>
        )}
        {tab === 3 && (
          <>
            {lore.map(([label, p]) => (
              <div className="ledger-lead" key={label}>
                <div>
                  <h3>{label}</h3>
                  <p>{p}</p>
                </div>
              </div>
            ))}
            <p className="reference">
              Further reading: Smarthistory, <em>Taíno art, an introduction</em> · University of Alabama
              Press, <em>Talking Taíno</em>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
export function Inventory({ sim, storage }: { sim: Simulation; storage: boolean }) {
  const { s } = sim;
  const [active, setActive] = useState(0);
  const [message, say] = useState('');
  const store = storage && active === 1;
  const pack = store ? s.store : s.bag;
  const [key, setKey] = useState<Item>(() => kinds.find((k) => s.bag[k]) || 'guava');
  const choose = (k: Item) => {
    setKey(k);
    say('');
  };
  const transfer = (quantity: number) => {
    const n = Math.min(quantity, pack[key] || 0, store ? capacity - total(s.bag) : Infinity);
    const ok = sim.transfer(key, !store, quantity);
    say(ok ? `${n} ${items[key].name.toLowerCase()} ${store ? 'withdrawn' : 'stored'}.` : 'Satchel full.');
  };
  const heal = key === 'pearl' || key === 'charm' || key === 'guava' || key === 'bread' || key === 'herb';
  return (
    <div className="inventory">
      {storage ? (
        <Tabs
          labels={['Satchel', 'Storehouse']}
          active={active}
          set={(v) => {
            setActive(v);
            choose(kinds.find((k) => (v ? s.store : s.bag)[k]) || 'guava');
          }}
        />
      ) : (
        <div className="weapon-rack">
          {gifts.map((g, i) => (
            <button
              title={g.description}
              key={g.name}
              className={s.gift === i ? 'worn' : ''}
              style={{ color: g.color }}
              onClick={() => {
                const ok = sim.equip(i);
                say(ok ? g.description : 'Awaken a spirit gate to unlock Stormsong.');
                sim.save();
              }}
            >
              <SpiritIcon n={i} />
              <span>
                {g.name}
                <small>
                  {i === 2 && !s.gates.length ? 'Locked' : s.gift === i ? 'Equipped' : `Attune · ${i + 1}`}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="pack-summary">
        <span>{store ? `In storage · ${total(pack)}` : `Satchel · ${total(s.bag)} / ${capacity}`}</span>
        <span>{storage ? 'Shared across all ports' : `Health ${Math.ceil(s.hp)} / ${maxHp(s)}`}</span>
      </div>
      <div className="pack-details">
        <div className="slots">
          {kinds.map((k) => (
            <button
              key={k}
              title={items[k].name}
              className={`${key === k ? 'chosen' : ''} ${!pack[k] ? 'empty' : ''}`}
              onClick={() => choose(k)}
            >
              <ItemIcon item={k} />
              <span>{pack[k] || '–'}</span>
            </button>
          ))}
        </div>
        <div className="item-info">
          <span className="eyebrow">
            {items[key].kind} · {pack[key] || 0} owned
          </span>
          <h3>{items[key].name}</h3>
          <p>{items[key].desc}</p>
          {storage ? (
            <div className="exchange-buttons">
              <button className="gold-btn" disabled={!pack[key]} onClick={() => transfer(1)}>
                <ArrowLeftRight />
                {store ? 'Withdraw' : 'Store'}
              </button>
              <button className="line-btn" disabled={!pack[key]} onClick={() => transfer(Infinity)}>
                All
              </button>
            </div>
          ) : heal ? (
            <button
              className="gold-btn"
              disabled={!pack[key]}
              onClick={() =>
                say(
                  sim.eat(key)
                    ? `${items[key].name} used.`
                    : key === 'pearl'
                      ? 'Spirit is full.'
                      : 'Health is full.',
                )
              }
            >
              Use item
            </button>
          ) : (
            <span className="storage-note">
              <PackageOpen />
              Store at a village chest
            </span>
          )}
        </div>
      </div>
      <div className="book-msg" role="status">
        {message || (!storage ? gifts[s.gift].description : 'Switch tabs to withdraw or deposit supplies.')}
      </div>
    </div>
  );
}
export function Market({ sim }: { sim: Simulation }) {
  const { s } = sim;
  const [message, say] = useState('');
  return (
    <div className="ledger market">
      <p>Trade what you have gathered with the people of {sim.location.name}.</p>
      {deals.map((d, i) => (
        <div key={i} className="record">
          <div>
            <ItemIcon item={d.cost} />
            <span>
              {d.qty} × {items[d.cost].name}
              <small>Carrying {s.bag[d.cost] || 0}</small>
            </span>
          </div>
          <ChevronsRight />
          <div>
            <ItemIcon item={d.reward} />
            <span>
              {d.amount} × {items[d.reward].name}
            </span>
          </div>
          <button
            className="line-btn"
            disabled={(s.bag[d.cost] || 0) < d.qty}
            onClick={() => {
              const stored = sim.exchange(i);
              say(`${items[d.reward].name} ${stored ? 'sent to storage' : 'received'}.`);
            }}
          >
            Trade
          </button>
        </div>
      ))}
      <div className="book-msg" role="status">
        {message}
      </div>
    </div>
  );
}
