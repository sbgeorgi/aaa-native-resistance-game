# Kiln against Blender 5.3

Measured 2026-12-23 on one laptop: Ryzen 7 7840HS (8 cores, 16 threads), 16 GB, Windows 11. Medians of 2-4 runs, the tools in turn,
each build from an empty cache. The owner ended the run early, and other work was running during part of it, so single runs differ by up
to 2x: read the ratios as rough. A Windows job object counts the whole process tree. Every run: [bench/blender-vs-kiln10.json](bench/blender-vs-kiln10.json).

The Blender side runs Tideborn's own scripts (`tools/forge*`), their browser contact sheet switched off; the kiln side runs the ports in
[examples/tideborn](../examples/tideborn). **Tideborn's scripts hold Blender's baking to 4 threads**, and kiln uses all 16, so there are two
Blender columns: as the scripts are, and with all threads. The last three builds have no such limit.

## One build at a time

| Build | Blender, 4 threads | Blender, all threads | kiln | Faster than 4 / all | CPU time, all | Memory: Blender, all / kiln | Less memory |
|---|---|---|---|---|---|---|---|
| Breakables, full + LOD | 64.7 s | 38.7 s | 2.25 s | 29x / 17x | 11x | 1,512 / 141 MB | 11x |
| Shark, rigged, full + LOD | 36.6 s | 23.7 s | 2.34 s | 16x / 10x | 6.2x | 1,246 / 156 MB | 8.0x |
| Sun-gold chest, full + LOD | 53.7 s | 26.0 s | 2.70 s | 20x / 9.6x | 9.2x | 1,804 / 194 MB | 9.3x |
| Coral kit, full + LOD | 53.4 s | 26.4 s | 3.67 s | 15x / 7.2x | 4.4x | 1,393 / 303 MB | 4.6x |
| Plants plus 4 rendered plates | 44.5 s | 31.0 s | 12.85 s | 3.5x / 2.4x | 2.0x | 980 / 331 MB | 3.0x |
| 21 item models | | 1.83 s | 0.23 s | 8.0x | 1.1x | 206 / 58 MB | 3.6x |
| Plants, 304 files | | 28.9 s | 5.37 s | 5.4x | 1.1x | 336 / 222 MB | 1.5x |
| Hog, rigged, full + LOD | | 6.8 s | 1.56 s | 4.4x | 5.6x | 566 / 128 MB | 4.4x |

Memory is the peak committed by the process tree. The work is not identical: kiln's plants are written compressed and Blender's are not, the item models
leave out unused texture coordinates, and the plates are drawn by two renderers with different settings (Cycles 18 samples, kiln 7 paths of 2 bounces).

## Five builds at once (three chests, breakables, shark), 2 rounds, kiln-9

| | Time | Peak memory |
|---|---|---|
| Blender, a process per build, 2 at a time, 4 threads each | 111-113 s | 3.0-3.1 GB at most |
| kiln, one process | 6.8-7.1 s | 0.69-0.77 GB |
| | about 16x faster | about 4x less |

Not measured with Blender on all threads, so expect less than 16x there. Two at a time is what 16 GB allows beside other work. Blender's memory is the sum of
the two largest peaks, so an upper bound. Runs: [bench/parallel-kiln9.json](bench/parallel-kiln9.json); its `blender-t0` rows are also held to 4 threads by the scripts.

## The small steps an agent repeats

Taken with the build before last (kiln-9); the single runs were not kept.

| | Time |
|---|---|
| Start, evaluate `1+1`, exit: Blender | 1,336 ms |
| Start, evaluate `1+1`, exit: kiln | 7 ms (about 190x) |
| `kiln run` when nothing changed (chests.py and shark.py, 10 files) | 28 ms |
| `kiln run --draft` of one chest | 1.2 s |
| `kiln check` of chests.py | 3.4 s |
| `kiln sheet`, 4 views drawn afresh | about 0.27 s |
| On disk: Blender folder / kiln | 993 MB / 11.4 MB, one file (87x) |

No Blender figure was taken for an unchanged run.

## Against the 100x target

- **Reached:** start-up time only (about 190x). Size on disk comes near (87x).
- **Not reached:** with every thread in use on both sides, builds are 2.4-17x faster and use 1.5-11x less memory. CPU time falls 1-11x. The design
  aimed at one second and 64 MB for a prop; it takes 2-3 s and 140-194 MB.
- **Quality is not a multiple.** Judges compared pictures of each port with the shipped file: equal or better, except that the
  low-detail seagrass has slightly blunter tips, one orchid plate has mildly mottled dark leaves, and the carved chest's treasure is a
  smoother heap. The drift chest's LOD and the carved chest's knob were fixed after judging and checked by eye.
- **Same bytes** at 1, 4 and all threads, on a sample of 21 files. All 774 shipped and new files load in the game's three.js
  version without errors or warnings. They have not been played in the game itself.

## Repeat it

The scripts are in kiln's development repository, not here: `bench.py` (one at a time), `bench_many.py` (together) and `bench_small.py` (small steps). The last two were rewritten after the
figures above and have not been run yet. They need scratch copies of both projects (paths at the top of `bench.py`), with
`blender-scratch.patch` applied to Tideborn's tools. All wait for a quiet machine.
