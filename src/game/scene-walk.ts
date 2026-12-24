import * as T from 'three'

// three composes and multiplies every node's matrices on every walk, moved or not. A node that kept its place, under a parent
// that kept its own, has nothing to compute.
type Node = T.Object3D & { _was?: Float64Array; _over?: T.Object3D | null; _turn?: number; _overTurn?: number }
let shown = false
/** The walk before a picture leaves what is hidden alone. Anyone else's walk (baking, measuring) reaches everything, as three's does */
export function walkShown(root: T.Object3D) {
  shown = true
  try { root.updateMatrixWorld() } finally { shown = false }
}
T.Object3D.prototype.updateMatrixWorld = function (this: Node, force?: boolean) {
  const parent = this.parent as Node | null, first = this._turn === undefined
  if (this.matrixAutoUpdate) {
    const p = this.position, q = this.quaternion, s = this.scale, w = (this._was ??= new Float64Array(10).fill(NaN))
    // the flag: somebody composed it since the last walk (getWorldPosition does), maybe from a pose it has left again
    if (this.matrixWorldNeedsUpdate || p.x !== w[0] || p.y !== w[1] || p.z !== w[2] || q.x !== w[3] || q.y !== w[4] || q.z !== w[5] || q.w !== w[6] || s.x !== w[7] || s.y !== w[8] || s.z !== w[9]) {
      w[0] = p.x; w[1] = p.y; w[2] = p.z; w[3] = q.x; w[4] = q.y; w[5] = q.z; w[6] = q.w; w[7] = s.x; w[8] = s.y; w[9] = s.z
      this.updateMatrix()
    }
  }
  if (this.matrixWorldNeedsUpdate || force || this._over !== parent || (parent && parent._turn !== this._overTurn)) {
    if (this.matrixWorldAutoUpdate) {
      if (parent) this.matrixWorld.multiplyMatrices(parent.matrixWorld, this.matrix)
      else this.matrixWorld.copy(this.matrix)
    }
    this.matrixWorldNeedsUpdate = false
    this._over = parent
    this._overTurn = parent?._turn
    this._turn = (this._turn ?? 0) + 1
    force = true
  }
  const children = this.children
  for (let i = 0, l = children.length; i < l; i++) {
    const c = children[i]
    // what is hidden waits (the pools of actors, boats and tents are half the tree): it is caught up in the walk that finds it shown
    if (!shown || c.visible || (c as T.Bone).isBone) c.updateMatrixWorld(force)
  }
  // The mirror, the shadows and the picture each search the whole tree for things to draw, and hundreds of joints hold nothing.
  // `visible` on a joint is read by nothing else; hanging something on one (below) opens the way again.
  if (first && (this as unknown as T.Bone).isBone && !this.children.some((c) => c.visible || !(c as T.Bone).isBone)) this.visible = false
}
const hang = T.Object3D.prototype.add
T.Bone.prototype.add = function (this: T.Bone, ...o: T.Object3D[]): T.Bone {
  if (o.some((c) => !(c as T.Bone).isBone || c.visible)) for (let b: T.Object3D | null = this; b && (b as T.Bone).isBone; b = b.parent) b.visible = true
  return hang.apply(this, o as [T.Object3D]) as T.Bone
}
