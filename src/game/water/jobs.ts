// Side quests of the harbours: people who want something from the sea. Each counts by itself while you play and pays when it is done.
// Three-free and sim-free; the count lives in SeaSave.jobs (-1 = paid).
import { place } from '../world'
import type { TrialKind } from './regatta'
import type { Craft } from './skills'

/** Where the harbour board of a main island stands */
export const boardAt = (site: number) => place(site, -7.4, 6)

/** What just happened on the water, for the side quests to count */
export type Deed =
  | { kind: 'fish'; id: string; kg: number }
  | { kind: 'trial'; trial: TrialKind; site: number; medal: number }
  | { kind: 'sunk' }
  | { kind: 'hunt'; site: number; tier: number }
  | { kind: 'line'; site: number; depth: number; medal: number }
export type Job = { id: string; site: number; craft: Craft; name: string; giver: string; text: string; thanks: string; goal: number; gold: number; count: (d: Deed) => number }

type Row = [name: string, giver: string, text: string, thanks: string, goal: number, count: (site: number) => (d: Deed) => number]
const fish = (id: string, kg = 0) => () => (d: Deed) => +(d.kind === 'fish' && d.id === id && d.kg >= kg)
const trial = (k: TrialKind, medal: number) => (site: number) => (d: Deed) => +(d.kind === 'trial' && d.trial === k && d.site === site && d.medal >= medal)

const ANGLING: Row[] = [
  ['Breakfast for the Bohío', 'Yari of the nets', 'Land three yellowtail snapper. A hungry house is a loud house.', 'Listen. Quiet at last.', 3, fish('yellowtail')],
  ['The Grey Ghost', 'Old Baní', 'Two bonefish. They work the flats while the sun is up. I only want to look at them once more.', 'There. The colour of nothing at all.', 2, fish('bonefish')],
  ['Blue Lips', 'Caona the dyer', 'Two queen triggerfish. I need to see that blue again before I mix it.', 'No dye has ever kept that promise. I will try.', 2, fish('trigger')],
  ['A Wedding Table', 'Guaní', 'Two mutton snapper for my daughter’s wedding. Red ones, please. She is particular.', 'She cried. The good kind.', 2, fish('mutton')],
  ['The Ledge King', 'Maboya', 'A grouper of eight kilos or more. He took my hook and my father’s hook.', 'Give me the hooks. Both of them.', 1, fish('grouper', 8)],
  ['Teeth', 'Little Ana', 'Two great barracuda. Mind your fingers, I am counting them after.', 'Ten. Good.', 2, fish('barracuda')],
  ['The Silver King', 'Hatuey the elder', 'One tarpon. They roll at dusk and dawn. When it jumps, bow to it.', 'You bowed. I saw it from here.', 1, fish('tarpon')],
  ['The Lance of Guabancex', 'The blind pilot', 'One blue marlin. Nobody alive has done it from a canoe.', 'Then somebody alive has. Tell me how it sounded.', 1, fish('marlin')],
]
const HELM: Row[] = [
  ['First Across the Line', 'Sairo the paddler', 'Take any medal in our dash. I will be watching your wrists.', 'Your wrists are terrible. You won anyway.', 1, trial('sail', 1)],
  ['Weather Gauge', 'Captain Ledo', 'Win silver or better in this harbour’s dash.', 'You read the wind. Now read it earlier.', 1, trial('sail', 2)],
  ['The Long Way Round', 'Yuisa', 'Any medal in our grand tour: out under the cliffs, home by the open sea. Take silver in the dash first.', 'You saw her cliffs and her open water. Most people never do.', 1, trial('tour', 1)],
]
const DIVE: Row[] = [
  ['Hold the Plate', 'Keeper Iri', 'Touch the last plate on the deep line and come back up.', 'What did it sound like, down there?', 1, (site) => (d) => +(d.kind === 'line' && d.site === site && d.depth >= 12.75)], // the bottom plate, however slow
  ['Salt in the Lungs', 'Liani', 'Silver or better on this harbour’s swim. My brother says nobody can.', 'I told him. I told him!', 1, trial('swim', 2)],
]
const GUNS: Row[] = [
  ['Clear the Roads', 'The harbour watch', 'Sink or take three corsair ships, of any flag, in any water.', 'The fishing boats went out before dawn today.', 3, () => (d) => +(d.kind === 'sunk')],
  ['Teach Them Our Waters', 'The harbour watch', 'Win the second hunt off this harbour, the nao.', 'They have asked for charts. We are not selling.', 1, (site) => (d) => +(d.kind === 'hunt' && d.site === site && d.tier >= 2)],
]

const made = new Map<number, Job[]>()
export function jobsOf(site: number): Job[] {
  if (site < 0 || site >= 8) return []
  let list = made.get(site)
  if (!list) {
    const make = (craft: Craft, [name, giver, text, thanks, goal, count]: Row, gold: number): Job => ({ id: `${craft}:${site}`, site, craft, name, giver, text, thanks, goal, gold, count: count(site) })
    made.set(site, (list = [
      make('angling', ANGLING[site], 40 + site * 14),
      make('helm', HELM[site % HELM.length], 50 + site * 14),
      make('dive', DIVE[site % 2], 44 + site * 12),
      make('gunnery', GUNS[site % 2], 60 + site * 16),
    ]))
  }
  return list
}
export const allJobs = () => [0, 1, 2, 3, 4, 5, 6, 7].flatMap(jobsOf)
