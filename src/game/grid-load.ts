import { islands, primeGrid } from './world'

let done: Promise<void> | undefined
/** Terrain heights from workers, one island at a time. An island no worker delivers is worked out by groundGrid() as before.
 *  `quiet`: a slow phone may need long for all of them, so only silence gives a worker up. */
export function loadGrids(spawn = () => new Worker(new URL('./grid.worker.ts', import.meta.url)), quiet = 8000) {
  return (done ??= new Promise<void>((ok) => {
    try {
      const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
      // largest island first, always to the least loaded worker
      const jobs = Array.from({ length: n }, () => ({ ids: [] as number[], area: 0 }))
      for (const a of [...islands].sort((p, q) => q.rx * q.rz - p.rx * p.rz)) {
        const job = jobs.reduce((p, q) => (q.area < p.area ? q : p))
        job.ids.push(a.id)
        job.area += a.rx * a.rz
      }
      let busy = n
      for (const { ids } of jobs) {
        const w = spawn()
        let due = ids.length, timer: ReturnType<typeof setTimeout>
        const stop = () => { clearTimeout(timer); w.terminate(); if (!--busy) ok() }
        const wait = () => { clearTimeout(timer); timer = setTimeout(stop, quiet) }
        w.onmessage = (e) => { primeGrid(e.data.id, e.data); if (--due) wait(); else stop() }
        w.onerror = w.onmessageerror = stop
        wait()
        w.postMessage(ids)
      }
    } catch {
      ok() // no workers here
    }
  }))
}
