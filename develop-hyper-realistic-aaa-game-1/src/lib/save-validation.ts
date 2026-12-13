import { towns, type Journey } from '@/game/world'
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const integer = (v: unknown, a: number, b: number) => number(v, a, b) && Number.isInteger(v)
const island = (v: unknown) => integer(v, 0, towns.length - 1)
const ids = (v: unknown) => Array.isArray(v) && v.length <= 100 && v.every(x => typeof x === 'string' && x.length <= 100)
const bag = (v: unknown) => record(v) && ['bow','charm','club','guava','cord','sunstone'].every(k => integer(v[k], 0, 100000))
export function isJourney(s: unknown): s is Journey {
  if (!record(s)) return false
  return number(s.x,-1300,1300) && number(s.z,-1300,1300) && number(s.yaw,-100000,100000) && number(s.hp,0,1000) && island(s.home) &&
    (s.gear === 'bow' || s.gear === 'charm' || s.gear === 'club') && bag(s.pack) && bag(s.cache) &&
    Array.isArray(s.boats) && s.boats.length >= towns.length*3 && s.boats.length <= 80 && s.boats.every(b => record(b) && number(b.x,-1300,1300) && number(b.z,-1300,1300) && number(b.yaw,-100000,100000) && ['canoe','caravel','launch'].includes(String(b.kind)) && typeof b.taken === 'boolean' && (b.site === undefined || island(b.site))) &&
    integer(s.aboard,-1,s.boats.length-1) && Array.isArray(s.defeated) && s.defeated.length === towns.length && s.defeated.every(v=>integer(v,0,100)) &&
    Array.isArray(s.shrines) && s.shrines.length === towns.length && s.shrines.every(v=>typeof v==='boolean') &&
    Array.isArray(s.visited) && s.visited.length <= towns.length && s.visited.every(island) && Array.isArray(s.elders) && s.elders.length <= towns.length && s.elders.every(island) &&
    typeof s.spirit === 'boolean' && typeof s.finished === 'boolean' && typeof s.tracked === 'string' && s.tracked.length <= 100 &&
    (s.wildPin == null || integer(s.wildPin,0,17)) && ids(s.flags) && ids(s.claimed) && integer(s.templeStage,0,4) && integer(s.templeGlyphs,0,3) && integer(s.gathered,0,100000) &&
    number(s.playtime,0,1e10) && number(s.savedAt,0,Date.now()+60000) &&
    (s.pin === null || (record(s.pin) && island(s.pin.site) && ['town','shrine','pier'].includes(String(s.pin.kind))))
}
