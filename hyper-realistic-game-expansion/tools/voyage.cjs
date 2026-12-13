/* Deterministic campaign checks. Move between scenarios by coordinates, then use
   the real tick, interaction, transaction and encounter code. */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
require.extensions['.ts'] = function (module, path) {
  module._compile(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    path,
  );
};
const { begin, defaults, validate, stories } = require('../src/game/tales.ts');
const {
  ports,
  cache,
  keeper,
  shrine,
  dock,
  elder,
  market,
  step,
  ground,
  beach,
  places,
} = require('../src/game/archipelago.ts');
const { Simulation } = require('../src/game/simulation.ts');
const s = begin();
let panel = '',
  saved = 0;
const g = new Simulation(s, defaults, {
  panel: (p) => (panel = p),
  save: () => {
    assert(validate(JSON.parse(JSON.stringify(s))), 'Save must round-trip');
    saved++;
  },
  cue: () => {},
  settings: () => {},
});
function tick(sec) {
  for (let i = 0; i < Math.round(sec * 60); i++) {
    g.tick(1 / 60);
    g.effects.length = 0;
  }
}
function goto(p) {
  Object.assign(s, { x: p.x, z: p.z, boat: -1 });
  g.y = ground(s.x, s.z);
  tick(0.71);
}
function interact(what) {
  panel = '';
  g.interact();
  assert.equal(panel, what);
}
assert(validate(s));
console.log('World', places.length, 'islands', ports.length, 'harbors');
g.keys.add('KeyW');
tick(1.54);
g.keys.clear();
interact('dialog');
g.talk();
assert(s.met);
goto(cache(ports[0]));
interact('cache');
assert(g.transfer('guava', true, 2));
assert.equal(s.store.guava, 2);
assert(g.transfer('guava', false, 2));
assert.equal(s.bag.guava, 3);
goto(market(ports[0]));
interact('market');
goto(keeper(ports[0]));
interact('dialog');
g.talk();
assert(s.accepted.includes(0));
g.talk();
assert(s.done.includes(0));
assert(g.eat('charm'));
assert.equal(s.knots, 1);
for (const [i, a] of ports.entries()) {
  goto(shrine(a));
  g.interact();
  assert(s.gates.includes(i), a.name + ' gate');
  assert(g.equip(2));
  goto(beach(a));
  panel = '';
  g.fire = true;
  for (let j = 0; j < 80 && !s.free.includes(i); j++) {
    if (g.burst <= 0) g.cast(true);
    tick(0.5);
  }
  g.fire = false;
  console.log(a.name, 'captain:', stories[i].boss, 'waves', s.rounds[i], 'HP', Math.round(s.hp));
  assert(s.free.includes(i));
  if (i === 0) {
    goto(dock(a));
    g.interact();
    assert(g.sailing, 'must be able to board at pier');
    const start = s.z;
    g.keys.add('KeyW');
    tick(1);
    g.keys.clear();
    assert(s.z < start - 5);
    g.interact();
    assert(!g.sailing);
  }
}
assert.equal(panel, 'victory');
g.travel(0);
assert.equal(g.near, 0);
assert(validate(s));
console.log('Victory, saves checked:', saved, '· fast travel OK');
const { finds } = require('../src/game/archipelago.ts');
const { supplies, total } = require('../src/game/tales.ts');
const loot = () => total(s.store) + total(s.bag);
for (const c of finds) {
  goto(c);
  let n = loot();
  g.interact();
  assert(loot() >= n + 3);
  n = loot();
  g.interact();
  assert.equal(loot(), n, 'cargo must only be collected once');
}
console.log('All cargo found and cannot be taken twice');
for (const k of Object.keys(s.bag)) g.transfer(k, true, 1000);
const guava = supplies[0];
goto(guava);
g.interact();
assert(s.taken[guava.id] > s.seconds);
s.seconds += 180;
g.interact();
assert.equal(s.bag.guava, 2);
assert(validate(s));
console.log('Supply regeneration and storage OK');
