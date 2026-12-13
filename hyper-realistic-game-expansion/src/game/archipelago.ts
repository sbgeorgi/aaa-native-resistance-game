// Metres in an east/south chart. Angles are clockwise bearings from north.
export type Point = { x: number; z: number };
export type Place = Point & {
  name: string;
  rx: number;
  rz: number;
  height: number;
  yaw: number;
  seed: number;
  capital: boolean;
  harbor: Point;
  shore: Point;
  grove: Point;
  depth: number;
  populated: boolean;
};
export const TAU = 2 * Math.PI;
export const LIMIT = 1450;
export const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (a: number, b: number, x: number) => {
  const f = clamp((x - a) / (b - a));
  return f * f * (3 - 2 * f);
};
export const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.z - a.z);
export const angle = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z);
export const delta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export function step(p: Point, yaw: number, d: number): Point {
  return { x: p.x + Math.sin(yaw) * d, z: p.z - Math.cos(yaw) * d };
}
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function hash(x: number, z: number) {
  let v = Math.imul(x, 19349663) ^ Math.imul(z, 73856093);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}
export function noise(x: number, z: number) {
  const a = Math.floor(x),
    b = Math.floor(z);
  let u = x - a,
    v = z - b;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return mix(mix(hash(a, b), hash(a + 1, b), u), mix(hash(a, b + 1), hash(a + 1, b + 1), u), v);
}
function island(
  name: string,
  x: number,
  z: number,
  rx: number,
  rz: number,
  height: number,
  dir = 0,
  capital = false,
  populated = true,
): Place {
  const yaw = (dir * Math.PI) / 2,
    depth = capital ? 70 : 43;
  const shore = step({ x, z }, yaw, dir % 2 ? rx : rz);
  const harbor = step(shore, yaw, -depth);
  const grove = step(step(harbor, yaw, capital ? -115 : -82), yaw + Math.PI / 2, capital ? 42 : 29);
  return {
    name,
    x,
    z,
    rx,
    rz,
    height,
    yaw,
    seed: Math.floor(40 + Math.abs(x * 0.18 + z * 0.16)),
    capital,
    harbor,
    shore,
    grove,
    depth,
    populated,
  };
}
export const ports = [
  island('Yara', 0, 178, 243, 221, 112),
  island('Aroa', -280, -392, 178, 178, 136, 1),
  island('Maruva', 328, -484, 198, 154, 102, 3),
  island('Cayo Rojo', 630, 105, 181, 202, 97, 3),
  island('Kairí', 484, 704, 314, 281, 144, 0, true),
  island('Itana', -319, 816, 241, 216, 163, 1),
  island('Guayra', -725, 186, 269, 304, 187, 2, true),
  island('Sola', -843, -689, 226, 234, 131, 1),
  island('Puerto Umbrío', 141, -1067, 266, 198, 122, 2, true),
];
const wild: [string, number, number, number, number, number][] = [
  ['Twin Sisters', -118, -132, 62, 56, 68],
  ['Crescent Rock', -218, -152, 46, 41, 56],
  ['Emerald Key', 173, -148, 49, 59, 47],
  ['Birdsong', 36, -664, 89, 66, 96],
  ['Brine', 683, -281, 82, 123, 102],
  ['The Needle', -651, -311, 58, 78, 93],
  ['Northwind', -460, -991, 116, 117, 156],
  ['Cloudbreak', 722, -822, 145, 148, 127],
  ['The Sentinel', 1003, 391, 137, 186, 177],
  ['Wreck Shoal', -225, 515, 65, 64, 37],
  ['West Lantern', -657, 803, 75, 112, 93],
  ['South Lantern', 104, 1106, 73, 93, 71],
  ['Mangrove Cay', 230, 433, 72, 59, 28],
  ['Iron Crag', -1123, -212, 96, 122, 106],
  ['Jade Atoll', -1002, 984, 139, 130, 70],
  ['Mist', -364, 38, 56, 66, 31],
  ['Far Cliff', 1088, -416, 116, 152, 129],
  ['Lost Orchard', -349, -733, 47, 52, 46],
];
export const places = ports.concat(wild.map((p) => island(...p, 0, false, false)));
export function local(a: Place, u: number, v: number): Point {
  return {
    x: a.harbor.x + u * Math.cos(a.yaw) + v * Math.sin(a.yaw),
    z: a.harbor.z + u * Math.sin(a.yaw) - v * Math.cos(a.yaw),
  };
}
export function coords(a: Place, x: number, z: number) {
  const dx = x - a.harbor.x,
    dz = z - a.harbor.z;
  return [dx * Math.cos(a.yaw) + dz * Math.sin(a.yaw), dx * Math.sin(a.yaw) - dz * Math.cos(a.yaw)];
}
export const spawn = local(ports[0], 0, -56);
export const elder = local(ports[0], 1.92, -47);
export const cache = (a: Place) => local(a, -6, -4);
export const market = (a: Place) => local(a, 8, -5);
export const keeper = (a: Place) => local(a, 5, 4);
export const beach = (a: Place) => local(a, 0, a.depth - 16);
export const dock = (a: Place) => local(a, -9, a.depth + 7);
export const shrine = (a: Place) => a.grove;
export function nearest(p: Point) {
  let best = 0,
    d = Infinity;
  for (let i = 0; i < ports.length; i++) {
    const dist0 = dist(p, ports[i].harbor);
    if (dist0 < d) {
      best = i;
      d = dist0;
    }
  }
  return best;
}

// The same analytic height function drives locomotion, cartography, coasts and all LODs.
export function altitude(a: Place, x: number, z: number): number {
  const nx = (x - a.x) / a.rx,
    nz = (z - a.z) / a.rz,
    rr = Math.sqrt(nx * nx + nz * nz);
  if (rr > 1.24) return -18;
  const s = a.seed;
  const [u, v] = coords(a, x, z);
  const protect = a.populated ? 1 - ease(16, a.capital ? 74 : 54, Math.abs(u)) : 0;
  const coast =
    (noise(nx * 4 + s, nz * 4) - 0.5) * 0.267 +
    (noise(nx * 9, nz * 9 + s) - 0.5) * 0.143 +
    (noise(nx * 24 + s, nz * 24) - 0.5) * 0.047;
  const inland = (1 - rr + coast * (1 - protect)) * Math.min(a.rx, a.rz);
  if (inland < 0) return Math.max(-18, inland * 0.226);
  const small = noise(x * 0.104, z * 0.104) - 0.5;
  const n = noise(nx * 4 + s, nz * 4 + s);
  const ridge = 1 - Math.abs(noise(nx * 5.3, nz * 5.3 + s) * 2 - 1);
  const r2 = rr + 0.22 * (noise(nx * 3, nz * 3 + s) - 0.5);
  const peak = Math.pow(clamp(1 - r2 * r2 * (a.populated ? 1.46 : 1.31)), a.populated ? 1.46 : 1.13);
  const scale = a.populated ? 1 : 1.14;
  const rock = (0.43 + 0.49 * n + 0.26 * ridge + 0.12 * small) * a.height * peak;
  let h =
    Math.min(4.2, inland * 0.171) +
    ease(4, a.populated ? 55 : Math.min(34, a.rx * 0.61), inland) * (rock * scale + 7 * n + small * 2.2);
  if (a.populated) {
    const town = Math.hypot(u, v);
    const developed = a.capital ? Math.max(Math.abs(u) * 0.64, Math.abs(v)) : town;
    const safe = 1 - ease(a.capital ? 61 : 30, a.capital ? 136 : 70, developed);
    const city = Math.min(3.58, inland * 0.158) + 0.171 * small + 0.42 * (n - 0.43);
    h = mix(h, city, safe);
    const path = 1 - ease(6, 26, Math.abs(u));
    h = mix(h, city, path * ease(-10, 22, v));
    // A walkable path up the ridge to every memorial court.
    const end = a.capital ? 115 : 82;
    const road =
      1 - ease(6, a.capital ? 46 : 31, Math.abs(u - clamp((-v - 55) / (end - 55)) * (a.capital ? 42 : 29)));
    const ramp = 3.65 + ease(a.capital ? 51 : 20, end, -v) * 19;
    h = mix(h, ramp, road * ease(4, 26, -v) * (1 - ease(end, end + (a.capital ? 64 : 39), -v)));
    h = mix(h, 22.65, 1 - ease(14, a.capital ? 52 : 38, Math.hypot(x - a.grove.x, z - a.grove.z)));
    if (a.capital && Math.abs(u) > 28 && Math.abs(u) < 95 && v < 59 && v > -58) {
      h = mix(h, city, ease(28, 42, Math.abs(u)) * (1 - ease(51, 58, -v)) * (1 - ease(83, 95, Math.abs(u))));
    }
    if (a === ports[0]) {
      const bluff = 3.63 + 22.01 * ease(12, 52, -v) + 0.57 * ease(53, 68, -v);
      h = mix(h, bluff, (1 - ease(8, 31, Math.abs(u))) * ease(2, 13, -v) * (1 - ease(62, 91, -v)));
    }
  }
  return h + ease(0, 7, inland) * 0.16 * (noise(x * 0.332, z * 0.332) - 0.5);
}
export function ground(x: number, z: number) {
  let high = -18;
  for (const a of places) {
    if (Math.abs(x - a.x) > a.rx * 1.24 || Math.abs(z - a.z) > a.rz * 1.24) continue;
    high = Math.max(high, altitude(a, x, z));
  }
  return high;
}
export function pathWeight(a: Place, x: number, z: number) {
  if (!a.populated) return 0;
  const [u, v] = coords(a, x, z),
    d = Math.hypot(u, v);
  const variation = (noise(x * 0.5, z * 0.5) - 0.5) * 1.32;
  const end = a.capital ? 115 : 82;
  const along = Math.abs(u - clamp((-v - 55) / (end - 55)) * (a.capital ? 42 : 29));
  return Math.max(
    1 - ease(7, 15, d + variation),
    (1 - ease(1.55, 3.52, along + variation)) * (1 - ease(end, end + 5, -v)),
    (1 - ease(1.65, 3.43, Math.abs(v) + variation)) * (1 - ease(25, 47, Math.abs(u))),
    a.capital
      ? Math.max(
          1 - ease(1.8, 4, Math.abs(d - 31) + variation),
          (1 - ease(80, 89, Math.abs(u))) *
            (1 - ease(47, 52, Math.abs(v))) *
            (1 -
              ease(
                1.71,
                4.24,
                Math.min(Math.abs(Math.abs(u) - 62), Math.abs(v - 11), Math.abs(v + 20)) + variation,
              )),
        )
      : 0,
  );
}
export function floorAt(x: number, z: number) {
  const floor = ground(x, z);
  for (const a of ports) {
    const gate = Math.max(Math.abs(a.grove.x - x), Math.abs(a.grove.z - z)) / 1.34;
    if (gate < 2.4)
      return ground(a.grove.x, a.grove.z) + (gate < 1.79 ? 0.738 : gate < 2.097 ? 0.499 : 0.26) * 1.34;
    const range = a.capital ? 63 : 18;
    if (Math.abs(x - a.shore.x) > range || Math.abs(z - a.shore.z) > range) continue;
    const [u, v] = coords(a, x, z);
    if ((Math.abs(u + 9) < 1.66 || (a.capital && Math.abs(u - 34) < 1.66)) && Math.abs(v - a.depth) < 11.9)
      return Math.max(0.84, floor);
  }
  return floor;
}
export type Vessel = Point & { yaw: number; big: boolean };
export function fleet(): Vessel[] {
  const list: Vessel[] = [];
  for (const [i, a] of ports.entries()) {
    list.push(
      { ...local(a, -5.95, a.depth + 7), yaw: a.yaw, big: false },
      {
        ...local(a, i === 0 ? 43 : 38, a.depth + (i === 0 ? 49 : 73)),
        yaw: a.yaw - (i === 0 ? 1.89 : 2.54),
        big: true,
      },
    );
    if (a.capital) list.push({ ...local(a, -58, a.depth + 65), yaw: a.yaw + 0.58, big: true });
  }
  list.push({ x: -43, z: -192, yaw: 2.72, big: true }, { x: 62, z: -293, yaw: 1.63, big: true });
  return list;
}
export type Building = Point & { type: string; yaw: number; scale: number; radius: number };
export function settlement(a: Place): Building[] {
  const all: Building[] = [];
  const roll = random(a.seed);
  function add(type: string, u: number, v: number, r: number, turn = 0, sc = 1) {
    all.push({ ...local(a, u, v), type, yaw: a.yaw + turn, scale: sc, radius: r * sc });
  }
  add('Gate', a.capital ? 42 : 29, a.capital ? -115 : -82, 1.6, 0, 1.34);
  add('Chest', -6, -4, 0.83, -0.59);
  add('Fire', -2, 2, 0.66);
  add('Stall', 10, -4, 1.96, 0.99);
  add('Stall', -11, 4, 2.15, -1.52);
  add('Hall', -18, -9, 5.03, -2.09, 1.12);
  add('Stone', -5, 8, 1.21, 0.79, 0.89);
  for (let i = 0; i < 6; i++) add('Pier', -9, a.depth - 10 + i * 4, 0);
  for (const [u, v] of [
    [17, -11],
    [21, -3],
    [15, 8],
    [-20, 6],
    [-15, 16],
    [9, -17],
    [-11, -19],
    [24, 13],
    [-26, 14],
    [29, 3],
    [31, -9],
    [-28, -4],
    [22, -21],
    [-24, -18],
    [9, 18],
    [-34, 4],
    [34, 11],
  ]) {
    const pt = local(a, u, v);
    if (ground(pt.x, pt.z) > 1.62) add('Hut', u, v, 2.84, Math.atan2(u, v), 0.84 + roll() * 0.31);
  }
  if (a.capital) {
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * TAU;
      const u = Math.sin(ang) * 41,
        v = Math.cos(ang) * 41;
      if (Math.abs(u) < 8) continue;
      add(
        i % 6 === 2 ? 'Hall' : 'Hut',
        u,
        v,
        i % 6 === 2 ? 4.77 : 2.82,
        Math.atan2(u, v),
        0.87 + roll() * 0.33,
      );
    }
    for (const s of [-1, 1]) {
      for (let j = 0; j < 4; j++) add('Stall', s * (8 + j * 5), 26, 1.86, Math.PI);
      for (let j = 0; j < 5; j++) add('Hut', s * (8 + j * 9), -49, 2.94, Math.PI);
      add('Tower', s * 30, 38, 1.96);
      add('Stone', s * 5, 31, 1.33, 0, 1.4);
    }
  } else add('Tower', -28, 3, 1.95, 0, 0.95);
  const region = ports.indexOf(a);
  // Districts have different functions rather than simply repeating the central plaza.
  if (a.capital) {
    for (let i = 0; i < 6; i++) add('Pier', 34, a.depth - 10 + i * 4, 0);
    for (const side of [-1, 1]) {
      const colonial = region === 8 || (region === 6 && side === -1);
      for (const v of [-43, -31, -10, 1, 22, 34]) {
        if (colonial) {
          add('Customs', side * 51, v, 4.12, -side * 1.57, 0.91 + roll() * 0.22);
          add('Customs', side * 72, v, 4.12, side * 1.57, 0.99);
          add('Freight', side * 57, v + 2, 1.21, 0.43);
        } else {
          add('Hut', side * 52, v, 2.87, -side * 1.57, 1.04 + roll() * 0.39);
          add(v === 1 || v === -31 ? 'Hall' : 'Hut', side * 74, v, 3.79, side * 1.57, 1.12);
          add('Hammock', side * 58, v, 0, roll());
          add('Garden', side * 67, v - 1, 0, side * 1.57, 1.34);
          add('Garden', side * 69, v - 1, 0, side * 1.57, 1.34);
        }
      }
      if (colonial) {
        for (let j = 0; j < 7; j++) add('Rampart', side * 82, j * 9.69 - 29.11, 1.3, Math.PI / 2);
        add('Signal', side * 78, 45, 2.623);
        add('Signal', side * 78, -48, 2.623);
      } else {
        for (let j = 0; j < 5; j++) add('Stall', side * 60, -12 + j * 5, 1.314, side * 1.571);
        add('Tower', side * 73, 46, 2.366, 0, 1.163);
      }
      add('Freight', side * 18, 49, 1.314, roll() * 2);
      add('Freight', side * 38, 54, 1.31, 0, 1.28);
    }
  } else if (region === 2 || region === 7) {
    add('Signal', -18, 24, 2.6);
    add('Customs', -33, 21, 4.3, Math.PI - 0.47);
    add('Freight', -24, 24, 1.17, 0.6);
  } else if (region === 3 || region === 1) {
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) add('Garden', -13 - j * 5, -24 - 2 * k, 0, 0, 1.16);
  }
  for (const q of [-1, 1]) {
    add('Hammock', q * 13, 1, 0, q * 1.24, 0.86 + roll() * 0.17);
    add('Garden', q * 7, -10, 0, 0.23);
    add('Garden', q * 7, -11.72, 0, 0.19);
    add('Freight', q * 13, 22, 1.14, q * 0.83, 0.86);
  }
  return all;
}
export const towns = ports.map(settlement);

// Lost trade cargo is always on a walkable fringe of a wild island, above the tide.
export const finds = places.slice(ports.length).map((a, i) => {
  const heading = angle(a, { x: 0, z: 0 });
  let distance = Math.max(a.rx, a.rz) * 1.21;
  let p = step(a, heading, distance);
  while (distance > 2 && altitude(a, p.x, p.z) < 1.47) {
    distance -= 1.25;
    p = step(a, heading, distance);
  }
  return { ...p, id: `cargo:${i}`, label: a.name, yaw: heading + Math.PI };
});
