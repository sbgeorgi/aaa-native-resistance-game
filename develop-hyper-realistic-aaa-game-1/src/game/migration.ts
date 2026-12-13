import { clamp, freed, load, maxHp, total, towns, world, type Journey } from './world'

// Import only durable milestones. The enlarged geography has different spawn points and vessel indices.
export function importLegacy(fresh: Journey): Journey {
  const old = load<Partial<Journey> | null>('tideborn:journey:1', null)
  const west = load<{
    defeated?: number[][]
    restored?: boolean[]
    landed?: boolean[]
    elapsed?: number
    won?: boolean
  } | null>('araya.v1', null)
  let imported = false
  if (old?.defeated?.length === 3 && old.shrines?.length === 3 && old.defeated.every(Number.isFinite)) {
    imported = true
    for (let i = 0; i < 3; i++) {
      fresh.defeated[i] = Math.floor(clamp(old.defeated[i], 0, total(i)))
      fresh.shrines[i] = old.shrines[i] === true
      if ((fresh.defeated[i] || fresh.shrines[i]) && !fresh.visited.includes(i)) fresh.visited.push(i)
    }
    fresh.home = Number.isInteger(old.home) ? clamp(old.home!, 0, 2) : 0
    Object.assign(fresh, world(fresh.home, 54, 24), { yaw: towns[fresh.home].angle + 0.112 })
    if (!fresh.visited.includes(fresh.home)) fresh.visited.push(fresh.home)
  }
  if (west?.defeated?.length === 3 && west.defeated.every(Array.isArray)) {
    imported = true
    for (let i = 0; i < 3; i++) {
      const site = i + 3
      const completed = clamp(new Set(west.defeated[i]).size / [5, 6, 7][i])
      fresh.defeated[site] = west.won ? total(site) : Math.floor(total(site) * completed)
      fresh.shrines[site] = west.restored?.[i] === true
      if (west.landed?.[i] || fresh.shrines[site] || fresh.defeated[site]) fresh.visited.push(site)
    }
    fresh.playtime = Number.isFinite(west.elapsed) ? Math.max(0, west.elapsed!) : 0
  }
  const united = load<Partial<Journey> | null>('tideborn:united:journey:2', null)
  if (united?.defeated?.length === 6 && united.shrines?.length === 6) {
    for (let i=0;i<6;i++) { fresh.defeated[i]=Math.floor(clamp(Number(united.defeated[i])||0,0,total(i))); fresh.shrines[i]=united.shrines[i]===true }
    for (const i of united.visited ?? []) if(Number.isInteger(i)&&i>=0&&i<6&&!fresh.visited.includes(i)) fresh.visited.push(i)
    fresh.elders=(united.elders??[]).filter(i=>Number.isInteger(i)&&i>=0&&i<6)
    fresh.playtime=Math.max(fresh.playtime,Number(united.playtime)||0); imported=true
  }
  if (imported) {
    fresh.savedAt = Date.now()
    fresh.playtime = Math.max(1, fresh.playtime)
    fresh.hp = maxHp(fresh)
    fresh.finished = freed(fresh) === towns.length
  }
  return fresh
}
