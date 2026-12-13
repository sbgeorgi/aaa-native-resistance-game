import {
  angle,
  beach,
  cache,
  clamp,
  delta,
  dist,
  dock,
  elder,
  finds,
  floorAt,
  ground,
  keeper,
  LIMIT,
  local,
  market,
  nearest,
  ports,
  random,
  shrine,
  step,
  TAU,
  towns,
  type Point,
} from './archipelago';
import {
  capacity,
  consume,
  deals,
  fauna,
  gifts,
  goal,
  items,
  maxHp,
  receive,
  relocate,
  stories,
  supplies,
  total,
  trade,
  type Item,
  type Journey,
  type Panel,
  type Settings,
} from './tales';
import type { Cue } from './sound';

export type Figure = Point & {
  id: string;
  model: string;
  dir: number;
  speed: number;
  phase: number;
  y: number;
  size: number;
  pose: number;
  name: string;
};
type Local = Figure & { home: Point; radius: number; lead: boolean };
export type Rival = Figure & {
  slot: number;
  boss: boolean;
  hp: number;
  max: number;
  cool: number;
  stun: number;
  color: string;
};
export type Animal = Figure & { species: number; home: Point };
export type Effect = {
  type: 'ripple' | 'orb' | 'beam' | 'spark';
  at: Point;
  end?: Point;
  color: string;
  radius: number;
  life: number;
  lift: number;
};
export type Interact = {
  type: 'talk' | 'take' | 'gate' | 'cache' | 'market' | 'board' | 'exit' | 'rest' | 'watch' | 'cargo';
  label: string;
  at: Point;
  id?: number;
};
export type Events = {
  panel: (p: Panel) => void;
  save: () => void;
  cue: (c: Cue) => void;
  settings: (s: Settings) => void;
};
export const makeFigure = (id: string, model: string, p: Point, name: string, size = 1): Figure => ({
  id,
  model,
  x: p.x,
  z: p.z,
  y: ground(p.x, p.z),
  size,
  dir: 0,
  phase: 0,
  speed: 0,
  pose: 0,
  name,
});
const inactive = () => ({ x: 0, z: 0 });
export class Simulation {
  s: Journey;
  settings: Settings;
  events: Events;
  keys = new Set<string>();
  stick = inactive();
  sprint = false;
  fire = false;
  y = 0;
  dy = 0;
  moving = 0;
  walk = 0;
  swim = false;
  air = false;
  clock = 0;
  attack = 0;
  cooldown = 0;
  hurt = 0;
  shield = 0;
  burst = 0;
  near = -1;
  area = '';
  areaTime = 0;
  toast = '';
  toastTime = 0;
  tip = '';
  prompt?: Interact;
  talkTo?: Local;
  intro = false;
  villagers: Local[] = [];
  animals: Animal[] = [];
  rivals: Rival[] = [];
  effects: Effect[] = [];
  objective: ReturnType<typeof goal>;
  fps = 0;
  fallback = false;
  private prevStep = 0;
  private spare = 0;
  private check = 0;
  private waveDelay = 0;
  private assist = 0;
  private mark = 0;
  private lastSave = 0;
  private updateObjective = 0;
  constructor(s: Journey, settings: Settings, events: Events) {
    this.s = s;
    this.settings = settings;
    this.events = events;
    this.objective = goal(s);
    this.y = Math.max(-1, floorAt(s.x, s.z));
    this.changeIsland(nearest(s));
    this.findPrompt();
  }
  notify(msg: string, cue?: Cue) {
    this.toast = msg;
    this.toastTime = 3.2;
    if (cue) this.events.cue(cue);
  }
  save() {
    this.s.savedAt = Date.now();
    this.lastSave = this.clock;
    this.events.save();
  }
  waypoint(value: Journey['waypoint']) {
    this.s.waypoint = value;
    this.save();
  }
  moveStick(x: number, z: number, sprint: boolean) {
    this.stick = { x, z };
    this.sprint = sprint;
  }
  charging(held: boolean) {
    this.fire = held;
    if (held) this.cast();
  }
  clearKeys() {
    this.keys.clear();
    this.fire = false;
    this.stick = inactive();
    this.sprint = false;
  }
  pause(panel: Panel) {
    this.clearKeys();
    this.events.panel(panel);
  }
  get sailing() {
    return this.s.boat >= 0;
  }
  get location() {
    return ports[this.near];
  }
  get running() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.sprint;
  }
  get dest() {
    return this.s.waypoint || this.objective;
  }
  get canFight() {
    return this.s.met && !this.s.free.includes(this.near);
  }
  private emit(
    type: Effect['type'],
    at: Point,
    color: string,
    radius: number,
    life: number,
    lift = 1,
    end?: Point,
  ) {
    this.effects.push({
      type,
      at: { x: at.x, z: at.z },
      color,
      radius,
      life,
      lift,
      end: end && { x: end.x, z: end.z },
    });
  }
  private changeIsland(i: number) {
    const a = ports[i];
    const s = this.s;
    this.near = i;
    this.area = a.name;
    this.areaTime = 4;
    this.rivals = [];
    this.waveDelay = 0;
    this.villagers = [];
    this.animals = [];
    const rand = random(184 + i);
    const names = [
      'Ari',
      'Maya',
      'Nico',
      'Ama',
      'Caru',
      'Yari',
      'Ina',
      'Maré',
      'Ura',
      'Anai',
      'Jori',
      'Uma',
      'Mana',
      'Sari',
      'Bia',
      'Tana',
    ];
    const person = (p: Point, name: string, j: number, r: number, lead = false) => {
      const f = makeFigure(
        'villager' + i + '_' + j,
        (lead ? ![2, 3, 5, 7].includes(i) : j % 2 === 0) ? 'Weaver' : 'Keeper',
        p,
        name,
        0.91 + rand() * 0.102,
      );
      this.villagers.push({ ...f, dir: a.yaw + Math.PI, home: p, phase: rand() * TAU, radius: r, lead });
    };
    person(i === 0 && !s.met ? elder : keeper(a), stories[i].chief, 0, 0, true);
    for (let j = 1; j <= (a.capital ? 16 : 7); j++) {
      const t = (TAU * j) / 7;
      const r = j > 7 ? 30 : 7;
      person(local(a, Math.cos(t) * r, Math.sin(t) * r), names[j - 1], j, j > 7 ? 5 : 2.3);
    }
    if (a.capital)
      for (let j = 0; j < 12; j++) {
        const side = j % 2 === 0 ? -1 : 1;
        const pos = local(a, side * (63 + rand() * 2), Math.floor(j / 2) * 13 - 33);
        person(
          pos,
          ['Tila', 'Ula', 'Sana', 'Iri', 'Tai', 'Eno', 'Inari', 'Koa', 'Alba', 'Ama', 'Noa', 'Lira'][j],
          j + 19,
          2 + rand() * 2,
        );
      }
    const animal = (k: number, p: Point, sc: number) => {
      const record = fauna[k];
      const f = makeFigure(
        'animal' + i + '_' + this.animals.length,
        k === 6 ? 'Parrot' : record[0],
        p,
        record[1],
        sc,
      );
      this.animals.push({ ...f, species: k, home: p, phase: rand() * TAU, dir: rand() * TAU });
    };
    for (let j = 0; j < 7; j++)
      animal(1, local(a, rand() * 95 - 45, a.depth + 38 + rand() * 80), 1.22 + rand() * 0.43);
    for (let j = 0; j < 3; j++) {
      animal(0, local(a, rand() * 34 - 17, -24 - j * 7), 0.88);
      animal(2, local(a, -19 + 19 * j, a.depth + 11 + rand() * 9), 0.96);
      animal(3, local(a, -14 + 14 * j, a.depth - 3), 1.19);
      animal(4, local(a, -4 + 6 * j, -24 - j * 11), 0.99);
    }
    animal(5, a.grove, 1.7);
    if (s.gates.includes(i)) animal(6, a.grove, 2.1);
    this.updateLife(0);
  }
  private updateLife(dt: number) {
    const t = this.s.seconds;
    // The last two ships patrol the deep-water passage until the player takes command.
    for (let j = 0; j < 2; j++) {
      const i = this.s.ships.length - 2 + j;
      if (this.s.taken[`helm:${i}`] || i === this.s.boat) continue;
      const b = this.s.ships[i];
      const phase = t * (j ? 0.025 : 0.033) + (j ? 1.83 : 3.04);
      b.x = (j ? 66 : 3) + Math.cos(phase) * (j ? 67 : 52);
      b.z = (j ? -321 : -211) + Math.sin(phase) * 36;
      b.yaw = Math.atan2(-Math.sin(phase) * (j ? 67 : 52), -Math.cos(phase) * 36);
    }
    for (const n of this.villagers) {
      if (dist(n, this.s) < 3.5) {
        n.dir += delta(n.dir, angle(n, this.s)) * Math.min(1, dt * 6);
        n.speed = 0;
        continue;
      }
      if (n.radius) {
        const a = t * 0.33 + n.phase;
        n.x = n.home.x + n.radius * Math.cos(a);
        n.z = n.home.z + n.radius * Math.sin(a);
        n.dir = a + Math.PI;
        n.speed = 0.71;
        n.y = floorAt(n.x, n.z);
      }
    }
    for (const a of this.animals) {
      const k = a.species,
        sp = [0.59, 0.195, 0.154, 0.37, 0.31, 0.149, 0.41][k];
      const r = [8, 25, 6, 1.43, 2.4, 11, 5][k];
      const h = a.phase + t * sp;
      a.x = a.home.x + Math.cos(h) * r;
      a.z = a.home.z + Math.sin(h) * r * 0.66;
      a.dir = h + Math.PI;
      const y = ground(a.x, a.z);
      if (k === 3 || k === 4) a.y = Math.max(-0.09, y) + 0.022;
      else if (k === 2) a.y = Math.max(y + 0.14, -0.069 + Math.sin(t * 1.4 + a.phase) * 0.079);
      else if (k === 5 || k === 6) a.y = Math.max(y + 5, 31 + Math.sin(h * 2) * 3);
      else if (k === 1) a.y = 10 + (1 + Math.sin(h)) * (a.phase + 4);
      else
        a.y = Math.max(y + 1.41, a.home === elder ? 21 : ground(a.home.x, a.home.z) + 4 + Math.sin(h) * 1.2);
    }
  }
  private fightWave() {
    const s = this.s;
    const i = this.near;
    const a = this.location;
    const second = s.rounds[i] === 1;
    const count = second ? 2 + Math.floor(i / 4) : 3 + Math.floor(i / 4);
    this.rivals = [];
    for (let n = 0; n < count; n++) {
      if (s.foes[i] & (1 << n)) continue;
      const boss = second && n === 0;
      const p = local(a, (n - (count - 1) / 2) * 4, a.depth - 8 - 3 * (n % 2));
      const fig = makeFigure(
        'rival' + i + '_' + n,
        boss ? 'Captain' : 'Raider',
        p,
        boss ? stories[i].boss : 'Fleet warden',
        boss ? 1.18 : 1,
      );
      const hp = boss ? 143 + i * 23 : 48 + i * 5;
      this.rivals.push({
        ...fig,
        boss,
        hp,
        max: hp,
        slot: n,
        phase: n * 2.19,
        dir: a.yaw + Math.PI,
        stun: 0,
        cool: 1.56 + 0.51 * n,
        color: boss ? ['#ffc568', '#c3a3ff', '#fa8069'][i % 3] : '#ff674b',
      });
    }
    this.notify(second ? stories[i].boss + ' has arrived' : 'The fleet is landing · First wave', 'choose');
  }
  private hurtRival(r: Rival, damage: number) {
    if (r.hp <= 0) return;
    r.hp -= damage;
    r.stun = 0.255;
    this.emit('spark', r, '#fff1a7', 1.34, 0.32);
    if (r.hp > 0) return;
    const s = this.s,
      i = this.near;
    s.foes[i] |= 1 << r.slot;
    this.emit('spark', r, '#ffd778', 2.9, 0.85);
    this.emit('ripple', r, '#ffbf61', 2.4, 0.59, 0.08);
    s.spirit = Math.min(100, s.spirit + 11);
    if (this.rivals.some((n) => n.hp > 0)) return;
    s.rounds[i]++;
    s.foes[i] = 0;
    this.rivals = [];
    if (s.rounds[i] === 1) {
      this.waveDelay = 2.78;
      this.notify('First wave repelled · A captain approaches', 'found');
    } else {
      s.free.push(i);
      s.hp = maxHp(s);
      s.spirit = 100;
      s.waypoint = null;
      receive(s, 'pearl');
      receive(s, 'bread', 2);
      this.notify(`${ports[i].name} is free · Fast travel unlocked`, 'clear');
      this.emit('ripple', s, '#ffe487', 20, 1.58, 0.16);
      if (s.free.length === ports.length && !s.celebrated) {
        s.celebrated = true;
        this.pause('victory');
      }
    }
    this.objective = goal(s);
    this.save();
  }
  private fight(dt: number) {
    if (!this.canFight) return;
    const s = this.s;
    const i = this.near;
    const area = beach(this.location);
    const d = dist(s, area);
    this.waveDelay -= dt;
    if (d < 40 && !this.rivals.length && this.waveDelay <= 0) this.fightWave();
    if (d > 91) {
      this.rivals = [];
      return;
    }
    this.assist -= dt;
    for (const r of this.rivals) {
      if (r.hp <= 0) continue;
      const toPlayer = dist(r, s),
        target = toPlayer < 37 ? s : area;
      r.dir = angle(r, target);
      r.pose = Math.max(0, r.pose - dt);
      r.stun = Math.max(0, r.stun - dt);
      r.cool -= dt;
      const stride = dist(r, target) > (r.boss ? 5 : 2.7) && r.stun <= 0;
      r.speed = stride ? 2.08 + (r.boss ? 0.86 : 0) + i * 0.103 : 0;
      if (stride) {
        const dest = step(r, r.dir + 0.15 * Math.sin(r.phase + this.clock * 1.6), dt * r.speed);
        for (const n of this.rivals)
          if (n !== r && n.hp > 0 && dist(dest, n) < 1.15) {
            const p = step(dest, angle(n, dest), 1.86 * dt);
            dest.x = p.x;
            dest.z = p.z;
          }
        const y = floorAt(dest.x, dest.z);
        if (y > -0.5) {
          r.x = dest.x;
          r.z = dest.z;
          r.y = y;
        }
      }
      if (toPlayer < (r.boss ? 11 : 4.5) && r.cool <= 0 && r.stun <= 0) {
        r.pose = 0.43;
        r.cool = r.boss ? [1.82, 2.19, 1.43][i % 3] : 2.25;
        if (r.boss && i % 3 === 1) {
          this.emit('ripple', r, r.color, 12, 0.84, 0.17);
          if (this.shield <= 0) s.spirit = Math.max(0, s.spirit - 6);
        }
        if (r.boss && i % 3 === 2) this.emit('beam', r, r.color, 0.16, 0.21, 1, s);
        this.emit('orb', r, r.color, 0.32, 0.39, 1, s);
        if (this.shield <= 0 && this.hurt <= 0.12) {
          s.hp = Math.max(0, s.hp - (r.boss ? 10 + i : 5 + Math.floor(i * 0.68)));
          this.hurt = 0.49;
          this.events.cue('hurt');
          if (s.hp === 0) {
            this.recover();
            return;
          }
        }
      }
      if (this.assist < 0 && dist(r, this.location.harbor) < 38) {
        this.assist = 4.1;
        this.emit('orb', keeper(this.location), '#ffdc91', 0.15, 0.5, 1, r);
        this.hurtRival(r, 6);
      }
    }
  }
  private recover() {
    const s = this.s;
    relocate(s, this.near);
    s.losses++;
    s.hp = maxHp(s);
    s.spirit = 100;
    this.rivals = [];
    this.shield = 8;
    this.dy = 0;
    this.y = floorAt(s.x, s.z);
    this.notify('The tide carried you back to the village', 'gate');
    this.save();
  }
  cast(burst = false) {
    const s = this.s;
    if (!burst && this.cooldown > 0) return;
    if (burst && (this.burst > 0 || s.spirit < 35)) {
      this.notify(this.burst > 0 ? 'Sunburst is recharging' : 'Sunburst needs 35 spirit');
      return;
    }
    const which = s.gift;
    const range = burst ? 21 : which === 1 ? 13 : which === 2 ? 25 : 30;
    const cost = burst ? 35 : [4, 12, 8][which];
    if (s.spirit < cost) return;
    if (burst) {
      this.burst = 7;
      this.shield = 3.4;
      this.events.cue('burst');
    } else this.events.cue('wave');
    const color = burst ? '#ffca65' : gifts[which].color;
    s.spirit -= cost;
    this.attack = 0.33;
    this.cooldown = burst ? 0.6 : [0.384, 0.86, 0.59][which];
    const targets = this.rivals
      .filter((r) => r.hp > 0 && dist(s, r) < range)
      .sort((a, b) => dist(s, a) - dist(s, b));
    const near = targets[0];
    if (near && !this.sailing) s.face = angle(s, near);
    else if (!this.sailing) s.face = s.yaw;
    if (burst || which === 1) {
      this.emit('ripple', s, color, range, 0.72, 0.24);
      this.emit('spark', s, color, 3, 0.84);
      for (const r of targets) this.hurtRival(r, burst ? 84 + this.s.gates.length * 3 : 31);
    } else if (which === 0) {
      this.emit(
        'orb',
        s,
        color,
        0.42,
        Math.min(0.36, near ? dist(s, near) * 0.016 + 0.11 : 0.39),
        1.11,
        near || step(s, s.yaw, 22),
      );
      if (near) this.hurtRival(near, 26 + s.gates.length * 2);
    } else {
      let source: Point = s;
      if (!near) this.emit('beam', s, color, 0.12, 0.35, 1, step(s, s.yaw, 21));
      for (const r of targets.slice(0, 3)) {
        this.emit('beam', source, color, 0.13, 0.33, 1, r);
        source = r;
        this.hurtRival(r, 23 + s.gates.length);
      }
    }
  }
  equip(n: number) {
    if (n === 2 && !this.s.gates.length) {
      this.notify('Awaken a spirit gate to unlock Stormsong');
      return false;
    }
    this.s.gift = n;
    this.notify(gifts[n].name + ' attuned', 'found');
    return true;
  }
  private findPrompt() {
    const s = this.s;
    const a = this.location,
      i = this.near;
    if (this.sailing) {
      this.prompt = { type: 'exit', label: 'Disembark', at: s };
      return;
    }
    let best = Infinity;
    this.prompt = undefined;
    const tryAt = (
      at: Point,
      type: Interact['type'],
      label: string,
      radius: number,
      id?: number,
      priority = 1,
    ) => {
      const d = dist(s, at);
      const value = (d / radius) * priority;
      if (d < radius && value < best) {
        best = value;
        this.prompt = { type, label, at, id };
      }
    };
    if (!s.gates.includes(i)) tryAt(shrine(a), 'gate', 'Awaken spirit gate', 5);
    tryAt(cache(a), 'cache', 'Open storehouse', 3.5);
    tryAt(market(a), 'market', 'Trade at market', 4.1);
    tryAt(local(a, -2, 2), 'rest', 'Rest at the fire', 3.5);
    for (const [j, n] of this.villagers.entries())
      tryAt(n, 'talk', `Talk to ${n.name}`, n.lead ? 4.6 : 2.66, j, n.lead ? 0.48 : 1.51);
    for (let j = 0; j < s.ships.length; j++) {
      const b = s.ships[j];
      tryAt(b, 'board', b.big ? 'Take the helm' : 'Board canoe', b.big ? 11 : 5.4, j, 0.89);
    }
    for (const [j, c] of finds.entries())
      if (!s.taken[c.id]) tryAt(c, 'cargo', 'Recover lost cargo', 4.1, j, 0.61);
    for (const [j, p] of supplies.entries())
      if (p.port === i && !(s.taken[p.id] > s.seconds))
        tryAt(p, 'take', `Gather ${items[p.item].name.toLowerCase()}`, 2.9, j, 0.93);
    for (const [j, n] of this.animals.entries())
      if (!s.seen.includes(n.species))
        tryAt(n, 'watch', `Study ${n.name.toLowerCase()}`, n.species === 5 ? 25 : 5, j, 1.7);
  }
  interact() {
    this.findPrompt();
    const p = this.prompt;
    const s = this.s;
    const i = this.near;
    if (!p) {
      this.notify('Move closer to a person, object or vessel');
      return;
    }
    switch (p.type) {
      case 'talk':
        this.talkTo = this.villagers[p.id!];
        this.intro = !!(this.talkTo.lead && !s.met);
        this.pause('dialog');
        break;
      case 'cache':
      case 'market':
      case 'rest':
        this.pause(p.type);
        break;
      case 'gate': {
        s.gates.push(i);
        s.hp = maxHp(s);
        s.spirit = 100;
        receive(s, 'pearl', 2);
        this.notify(
          s.gates.length === 1 ? 'Stormsong unlocked · +8 vitality' : 'Spirit gate awakened · +8 vitality',
          'gate',
        );
        this.changeIsland(i);
        this.emit('ripple', s, '#64fff4', 15, 1.35, 0.27);
        this.emit('spark', s, '#6ef9fe', 4, 1.7, 2);
        break;
      }
      case 'watch': {
        const a = this.animals[p.id!];
        s.seen.push(a.species);
        this.notify(`${a.name} added to the journal`, 'found');
        break;
      }
      case 'cargo': {
        const find = finds[p.id!];
        s.taken[find.id] = 1e10;
        const count = finds.filter((f) => s.taken[f.id]).length;
        receive(s, 'jade', 2);
        receive(s, 'pearl');
        if (count % 3 === 0) receive(s, 'charm');
        this.notify(
          `${find.label} · Lost cargo ${count}/${finds.length}${count % 3 === 0 ? ' · Sun knot received' : ''}`,
          'gate',
        );
        this.emit('spark', find, '#ffdc84', 2.4, 1.1, 1.24);
        break;
      }
      case 'take': {
        const node = supplies[p.id!];
        if (total(s.bag) >= capacity) {
          this.notify('Satchel full · Store items at a village chest');
          break;
        }
        receive(s, node.item);
        s.taken[node.id] = s.seconds + 175;
        this.notify(`+1 ${items[node.item].name}`, 'found');
        this.emit('spark', node, items[node.item].color, 0.83, 0.49, 0.5);
        break;
      }
      case 'board': {
        s.boat = p.id!;
        s.taken[`helm:${s.boat}`] = 1e10;
        const b = s.ships[s.boat];
        s.x = b.x;
        s.z = b.z;
        s.yaw = b.yaw;
        s.face = b.yaw;
        s.pitch = 0.21;
        this.swim = false;
        this.air = false;
        this.dy = 0;
        this.notify(
          b.big ? 'At the helm · W / S sail, A / D steer' : 'Canoe · W / S paddle, A / D steer',
          'water',
        );
        break;
      }
      case 'exit': {
        const b = s.ships[s.boat];
        const a = this.location;
        const p = dist(s, dock(a)) < 5.8 ? dock(a) : step(s, angle(s, a.harbor), b.big ? 6.6 : 2.2);
        s.boat = -1;
        s.x = clamp(p.x, -LIMIT, LIMIT);
        s.z = clamp(p.z, -LIMIT, LIMIT);
        this.y = Math.max(-0.97, floorAt(s.x, s.z));
        s.face = angle(s, a.harbor);
        s.yaw = s.face;
        this.events.cue('water');
        break;
      }
    }
    if (s.waypoint && dist(s, s.waypoint) < 6) s.waypoint = null;
    this.findPrompt();
    this.save();
  }
  talk() {
    const i = this.near;
    const t = stories[i];
    const s = this.s;
    if (this.intro) {
      s.met = true;
      this.intro = false;
      s.waypoint = null;
      this.notify('A sail at dawn · Reach the beach', 'choose');
      if (i === 0) {
        const lead = this.villagers[0];
        lead.home = keeper(this.location);
        Object.assign(lead, lead.home);
        lead.y = floorAt(lead.x, lead.z);
      }
    } else if (this.talkTo?.lead && !s.done.includes(i)) {
      if (!s.accepted.includes(i)) {
        s.accepted.push(i);
        this.notify('Quest accepted · ' + t.side, 'found');
      } else if ((s.bag[t.item] || 0) >= t.count) {
        s.bag[t.item]! -= t.count;
        s.done.push(i);
        const full = receive(s, 'charm');
        this.notify(t.side + ' · Sun knot ' + (full ? 'stored' : 'received'), 'gate');
      }
    }
    this.objective = goal(s);
    this.save();
  }
  travel(i: number) {
    if (!this.s.free.includes(i)) return;
    relocate(this.s, i);
    this.changeIsland(i);
    this.y = floorAt(this.s.x, this.s.z);
    this.dy = 0;
    this.shield = 1.2;
    this.events.cue('gate');
    this.findPrompt();
    this.save();
  }
  transfer(k: Item, toStore: boolean, n: number) {
    const changed = trade(this.s, k, toStore, n);
    if (changed) {
      this.events.cue('choose');
      this.save();
    }
    return changed;
  }
  eat(k: Item) {
    const ok = consume(this.s, k);
    if (ok) {
      this.notify(items[k].name + ' used', 'found');
      this.save();
    }
    return ok;
  }
  heal() {
    for (const k of ['guava', 'herb', 'bread'] as Item[]) if (this.eat(k)) return;
    this.notify(this.s.hp >= maxHp(this.s) ? 'Health is full' : 'Find food at a village market');
  }
  exchange(i: number) {
    const d = deals[i];
    if ((this.s.bag[d.cost] || 0) < d.qty) return false;
    this.s.bag[d.cost]! -= d.qty;
    const stored = receive(this.s, d.reward, d.amount);
    this.events.cue('found');
    this.save();
    return stored;
  }
  rest(hour: number) {
    this.s.sun = hour;
    this.s.hp = maxHp(this.s);
    this.s.spirit = 100;
    this.notify('Rested · Health and spirit restored', 'gate');
    this.save();
  }
  look(x: number, y: number) {
    this.s.yaw += x * this.settings.look;
    this.s.pitch = clamp(
      this.s.pitch + y * this.settings.look * (this.settings.invert ? -1 : 1),
      -0.94,
      1.18,
    );
  }
  jump() {
    if (!this.sailing && !this.air && !this.swim) {
      this.dy = 6.81;
      this.air = true;
      this.events.cue('step');
    }
  }
  view() {
    this.settings = { ...this.settings, first: !this.settings.first };
    this.events.settings(this.settings);
  }
  private move(dt: number) {
    const s = this.s;
    const key = (code: string) => Number(this.keys.has(code));
    const x = clamp(key('KeyD') - key('KeyA') + this.stick.x, -1, 1),
      z = clamp(key('KeyW') - key('KeyS') - this.stick.z, -1, 1);
    this.look(
      (key('ArrowRight') - key('ArrowLeft')) * dt * 1.91,
      (key('ArrowDown') - key('ArrowUp')) * dt * 1.15,
    );
    const speed = clamp(Math.hypot(x, z));
    this.moving = speed;
    if (this.sailing) {
      const b = s.ships[s.boat];
      const turn = x * dt * (b.big ? 0.792 : 1.48);
      b.yaw += turn;
      s.yaw += turn;
      const pace = (b.big ? 18.9 : 13.8) * (this.running ? 1.62 : 1) * (z < 0 ? 0.61 : 1);
      const p = step(s, b.yaw, z * dt * pace);
      if (
        Math.abs(p.x) < LIMIT - 1 &&
        Math.abs(p.z) < LIMIT - 1 &&
        (ground(p.x, p.z) < (b.big ? -1.61 : -0.36) || ground(p.x, p.z) < ground(s.x, s.z))
      ) {
        s.x = b.x = p.x;
        s.z = b.z = p.z;
      } else if (speed > 0.1 && this.toastTime <= 0) this.notify('Shallows · Disembark or reverse');
      this.y = b.big ? 2.41 : 0.305;
      s.face = b.yaw;
      this.swim = false;
      this.walk += dt * z;
      return;
    }
    if (speed > 0.06) {
      const dir = s.yaw + Math.atan2(x, z);
      const travel = dt * speed * (this.running ? 8.55 : 4.8) * (this.swim ? 0.83 : 1);
      if (this.attack <= 0) s.face += delta(s.face, dir) * Math.min(1, dt * 15.8);
      const p = step(s, dir, travel);
      for (const b of towns[this.near]) {
        if (
          !b.radius ||
          b.type === 'Gate' ||
          b.type === 'Fire' ||
          b.type === 'Stone' ||
          Math.abs(b.x - p.x) > b.radius + 1 ||
          Math.abs(b.z - p.z) > b.radius + 1
        )
          continue;
        const r = b.radius + 0.24,
          d = dist(p, b);
        if (d < r) {
          const heading = angle(b, p);
          p.x = b.x + Math.sin(heading) * r;
          p.z = b.z - Math.cos(heading) * r;
        }
      }
      s.x = clamp(p.x, -LIMIT, LIMIT);
      s.z = clamp(p.z, -LIMIT, LIMIT);
      this.walk += travel * (this.swim ? 1.5 : this.running ? 1.71 : 2.22);
      this.prevStep += travel;
      if (this.prevStep > (this.swim ? 2.48 : 1.84) && !this.air) {
        this.events.cue(this.swim ? 'water' : 'step');
        this.prevStep = 0;
      }
    }
    const h = floorAt(s.x, s.z);
    const water = h < -0.91 && this.y < -0.57;
    if (water && !this.swim) this.events.cue('water');
    this.swim = water;
    if (water) {
      this.y = -0.943 + 0.048 * Math.sin(this.clock * 3);
      this.dy = 0;
      this.air = false;
    } else {
      this.dy -= dt * 19.47;
      this.y += this.dy * dt;
      if (this.y <= h) {
        this.y = h;
        this.air = false;
        this.dy = 0;
      } else this.air = this.y - h > 0.24 || this.dy > 0;
    }
  }
  tick(dt: number) {
    const s = this.s;
    this.clock += dt;
    s.seconds += dt;
    s.sun = (s.sun + dt * 0.0083) % 24;
    this.shield = Math.max(0, this.shield - dt);
    this.burst = Math.max(0, this.burst - dt);
    this.cooldown -= dt;
    this.hurt = Math.max(0, this.hurt - dt);
    this.attack = Math.max(0, this.attack - dt);
    this.areaTime -= dt;
    this.toastTime -= dt;
    this.move(dt);
    this.spare += dt;
    if (this.spare > 0.05) {
      this.updateLife(this.spare);
      this.spare = 0;
    }
    if (this.clock > this.mark) {
      this.mark = this.clock + 0.46;
      const idx = nearest(s);
      if (idx !== this.near) this.changeIsland(idx);
      if (!s.visited.includes(idx) && dist(s, ports[idx].harbor) < 110) {
        s.visited.push(idx);
        this.area = ports[idx].name;
        this.areaTime = 3.8;
        this.save();
      }
      if (s.waypoint && dist(s, s.waypoint) < 4) {
        this.notify('Waypoint reached', 'found');
        s.waypoint = null;
      }
    }
    if (this.clock > this.check) {
      this.findPrompt();
      this.check = this.clock + 0.1;
    }
    if (this.clock > this.updateObjective) {
      this.updateObjective = this.clock + 0.5;
      this.objective = goal(s);
    }
    if (this.clock - this.lastSave > 12) this.save();
    if (this.cooldown < 0.08) s.spirit = Math.min(100, s.spirit + dt * 10.5);
    if (!this.rivals.length && this.hurt <= 0) s.hp = Math.min(maxHp(s), s.hp + dt * 0.76);
    this.fight(dt);
    if (this.keys.has('KeyF') || this.fire) this.cast();
    if (Math.abs(s.yaw) > 100 * TAU) {
      s.yaw %= TAU;
      s.face %= TAU;
    }
  }
}
