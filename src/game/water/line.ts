// The deep line: a weighted rope off each harbour with a plate at every few metres. Clear your ears on the way down, touch, come back. No three.js here.
import type { Prompt } from '../simulation'
import type { Point } from '../world'
import type { Waters } from './waters'

export type Descent = {
  site: number; at: Point; t: number
  /** Deepest so far, plates touched, and pressure on the ears: 0 none, 0.5..1.05 clear them, above it hurts */
  low: number; plate: number; ears: number; cleared: number; hurt: number
}
export type DiveDone = { site: number; depth: number; time: number; medal: number; full: boolean; gold: number; t: number }
export class DeepLine {
  dive: Descent | null = null
  done: DiveDone | null = null
  constructor(private readonly w: Waters) {}
  /** Where the rope hangs and how deep its plates are, in metres (positive), for a site; null where the sea is too shallow */
  spot(site: number): { at: Point; plates: number[]; par: [number, number, number] } | null {
    void site
    return null
  }
  /** 0..1.4 share of the sinking speed the diver keeps: sore ears hold him back */
  get sink() {
    return 1
  }
  prompt(): (Pick<Prompt, 'label' | 'use'> & { d: number }) | null {
    return null
  }
  begin(site: number): boolean {
    void site
    return false
  }
  stop() {
    this.dive = null
  }
  update(dt: number) {
    void dt
    void this.w
  }
}
