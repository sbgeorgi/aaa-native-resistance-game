// 0.26 Five quests of the sea floor, in the campaign's own shape (missions.ts). They are not in `campaign`: that list is one line in order.
// Read when a quest starts: the points stand on the places deep-sites.ts lays out
import { deepSites, type DeepKind } from './deep-sites'
import type { Beat, Kind, Mission } from './missions'
import { place, step, type Point } from './world'

const at = (site: number, kind: DeepKind, n = 0) => deepSites(site).find((s) => s.kind === kind && s.n === n)!
const beat = (kind: Kind, label: string, p: Point | Point[], lines: string[] = [], extra: Partial<Beat> = {}): Beat =>
  ({ kind, label, points: Array.isArray(p) ? p : [p], lines, count: Array.isArray(p) ? p.length : 1, ...extra })
const round = (p: Point, r: number) => [0, 1, 2].map((k) => step(p, k * 2.1, r))

export function deepQuests(): Mission[] {
  const beds = at(4, 'clam'), nao = at(0, 'wreck'), court = at(4, 'ruin'), whale = at(6, 'whalefall'), road = [LANDING, 0, 1].map((n) => at(2, 'reef', n))
  return [
    { id: 'S-1', name: 'The Divers of Guaní', site: 4, act: 5, xp: 260, stones: 0, flags: ['sea_divers'], steps: [ // pays the Great Pearl 'q:divers'
      beat('talk', 'Hear the diver’s mother', place(4, 0, 9), ['Marisol|They tie stones to our sons and send them down for pearls.', 'Amana|Then I’ll go down after them.'], { speaker: 'Marisol' }),
      beat('reach', 'Reach the pearl launch', beds),
      beat('fight', 'Drive off the overseers’ sharks', beds, [], { enemy: 'Wreck watch', count: 2 }),
      beat('touch', 'Cut the stone lines', round(beds, 5)),
      beat('talk', 'Bring the news home', place(4, 0, 9), ['Marisol|Three boys came up the beach by themselves. This was my mother’s. Breathe deep with it.'], { speaker: 'Marisol' }),
    ] },
    { id: 'S-2', name: 'What the Nao Took', site: 0, act: 5, xp: 260, stones: 0, flags: ['sea_nao'], steps: [ // the zemí is carried, never owned: no item, no sale, no buff
      beat('dive', 'Dive to the wrecked nao', nao, ['Iri|A zemí does not belong in an iron box.']),
      beat('fight', 'Clear the wreck', nao, [], { enemy: 'Barracuda pair', count: 2 }),
      beat('collect', 'Lift the zemí out of the strongbox', nao),
      beat('touch', 'Stand by while Iri’s family sets it down', place(0, 0, 9), ['Iri|It is home. You only carried it. That is enough.']),
    ] },
    { id: 'S-3', name: 'The Bell at Guaní', site: 4, act: 5, xp: 420, stones: 1, flags: ['sea_bell'], steps: [ // deep.ts plays the conches and the Old Tooth itself; pays a unique roll
      beat('talk', 'Ask about the tolling', place(4, 0, 9), ['Marisol|It was a shark before they hung a bell on it.', 'Marisol|Three conches stand in the old court. Sound them in the order they glow, and it will come.'], { speaker: 'Marisol' }),
      beat('dive', 'Dive to the drowned ball court', court),
      beat('puzzle', 'Sound the three conches', court),
      beat('fight', 'Break the chain', court, [], { enemy: 'The Old Tooth' }),
      beat('see', 'Watch it go', court, ['Amana|Go on. Nobody is ringing for you now.']),
    ] },
    { id: 'S-4', name: 'The Turtle’s Road', site: 2, act: 5, xp: 260, stones: 0, flags: ['sea_turtle'], steps: [ // pays the Great Pearl 'q:turtle'
      beat('trail', 'Follow the turtle', road, ['Amana|She does not wait.']),
      beat('dive', 'Dive where she went down', at(2, 'grotto')),
      beat('spirit', 'Sit with her in the grotto', at(2, 'grotto'), ['Amana|So this is how long a breath can be.']),
    ] },
    { id: 'S-5', name: 'Bones of the Singer', site: 6, act: 5, xp: 320, stones: 0, flags: ['sea_singer'], steps: [
      beat('dive', 'Dive to the whale’s bones', whale, ['Amana|The old whale still sings at night.']),
      beat('collect', 'Gather what glows on the ribs', round(whale, 6)),
      beat('night', 'Wait for night', whale),
      beat('see', 'Listen', whale, ['Amana|One voice. Then, far off, another.']),
    ] },
  ]
}
const LANDING = 5
