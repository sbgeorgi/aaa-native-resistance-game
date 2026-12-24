// The terrain heights are pure maths on (island, x, z): about 2 s of the start, done here beside the asset loading
import { groundGrid, islands } from './world'
self.onmessage = (e: MessageEvent<number[]>) => {
  for (const id of e.data) {
    const grid = groundGrid(islands[id])
    ;(self as unknown as Worker).postMessage({ id, ...grid }, [grid.heights.buffer])
  }
}
