// 0.26 Things to smash, open and find (Simulation.props): urns and crates, chests, hidden stashes, springs, keepsakes. No three.js here
import type { Pin } from './living'
import type { Prompt, Simulation } from './simulation'
import type { Point } from './world'

export type PropKind =
  | 'urn' | 'crate' | 'barrel' | 'basket' | 'bones' | 'trap' // break with any swing, dodge or sprint
  | 'chest' | 'carved' | 'sungold' // driftwood, carved, sun-gold
  | 'locked' | 'cursed' | 'stash' | 'hoard' | 'spring' | 'keepsake'
/** y: metres above ground(p). open: 0 closed .. 1 open or broken, eased by update(). hint: 0..1 how much of a hidden thing shows */
export type Prop = Point & { id: string; site: number; kind: PropKind; yaw: number; size: number; y: number; open: number; hint: number; state: 'ready' | 'spent' }

export class Props {
  /** Within draw range of the hero: prop-view.ts renders these */
  nearby: Prop[] = []
  opened = 0
  constructor(protected readonly sim: Simulation) {}
  update(_free: boolean, _dt: number) {}
  /** A melee sweep, a dodge or a sprint passes here: breakables within r metres of p burst */
  strike(_p: Point, _r: number) {}
  prompt(): Pick<Prompt, 'label' | 'use'> | null { return null }
  pins(_r: number, _site?: number): Pin[] { return [] }
}
