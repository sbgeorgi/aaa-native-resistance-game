# Making and editing Tideborn's 3D assets with kiln

Owner, 2026-12-23: Tideborn's assets are made and edited here, with kiln, not in Blender. This folder is the source of the models
listed below; the finished files go to `../../out/tideborn` (ignored by git), and you copy the ones you changed into the game.

kiln lives in the game's repository as `tools/kiln`, and that copy is the one to edit. Run it from this folder, in Git Bash, after
`export PATH="$(cd ../.. && pwd)/bin:$PATH"`. Not on Windows x64: build it first (`../../README.md`, Quick start). The script API: `kiln docs WORD`; the rest: `../../docs/API.md`.

GAME below is the Tideborn checkout you are working in, on its newest `brain/tideborn-*` branch: from this folder `../../../..`.

## Edit a model
1. Find its script in the table. Keep the shipped file for comparison: it is in the game's `public/`.
2. Edit, then `kiln check chests.py:chest-drift` and `kiln run chests.py:chest-drift --draft --sheet`. Look at the sheet.
3. `kiln run chests.py:chest-drift`, then `kiln sheet ../../out/tideborn/chest-drift.glb --compare GAME/public/props/chest-drift.glb`,
   and the same for `-lod`. Look at both. Phones use the LOD close up, so judge it close up too.
   Add `--view top,close` for lids and small parts, `--look studio,sea` for colours (`-o` takes a folder).
4. Install (below).

Scripts marked "eval only" have no `check`, `--draft` or `--sheet`: build them (a few seconds), then `kiln sheet` the file. hog, jaguar and crocodile start
from the scans in `source/`. `health` in a check is information, not a failure: judge open edges and overlaps on the picture.

| In the game's `public/` | Script | Build |
|---|---|---|
| `props/` chest-drift, chest-carved, chest-sungold, breakables | `chests.py` | run |
| `deep/` coral-kit, bubble-vent | `corals.py` | run |
| `deep/` giant-clam, pearl-oyster, conch-stone | `shells.py` | run |
| `deep/` strongbox / stingray | `strongbox.py` / `stingray.py` | run |
| `deep/` seagrass-kit | `grass.py` | run, then eval |
| `deep/` ballcourt / sunken-plaza | `ballcourt.py` / `plaza.py` | run, then eval |
| `deep/` grotto-arch, bluehole-rim / wreck-canoa, wreck-nao / reef-fish, whale-fall | `arches.py` / `wrecks.py` / `reef.py` | run, then eval |
<<<<<<< HEAD
| `creatures/` alano, barracuda, dolphin, moray, octopus, oldtooth, shark | `NAME.py` | run, then eval |
||||||| 4311a83
| `creatures/` alano, barracuda, moray, octopus, oldtooth, shark | `NAME.py` | run, then eval |
=======
| `creatures/` alano, barracuda, moray, octopus, oldtooth, shark | `NAME.py` | run, then eval |
| `fauna/` coati, tapir, iguana (skinned, no clips) / macaw, sandpiper / crab (rigid named parts) | `fauna.py` / `birds.py` / `crab.py` | run; copy the GLB only (no sidecar, no LOD) |
>>>>>>> brain/tideborn-029-beasts
| `creatures/` hog, jaguar | `NAME.py` | eval only |
| `creatures/` crocodile | `crocodile.py` | `kiln run lib/crocodile_rig.py`, then eval |
| `models/` troop-kit / sovereign | `troopkit.py` / `sovereign.py` | run, then eval / run |
| `models/` village-props (14 nodes: the villagers' tools, seats and vessels; `src/game/village-props.ts` reads the node names and pivots, no LOD) | `village_props.py` | run |
| `flora/` the 4 packs and `specimens/` | `flora.py` | `kiln run flora.py -o ../../out/tideborn/flora` |
| `items/models/` the 21 long names (toledo-sabre, helm-sun-crown, ..) | `items.py` | run |

"run" is `kiln run FILE.py`, "eval" is `kiln eval - < FILE.py` (it puts the finished file together; without it nothing new is written).

## Make a new model
Write a new script here, starting from the nearest one: `chests.py` for props, `ballcourt.py` for big places, `shark.py` (swims) or `hog.py`
(walks) for creatures, `items.py` for gear, `flora.py` for plants. Shared pieces: `lib/sea.py` (stone, wood, metal, growth) and `lib/swim.py`.
Budgets and export settings come from the classes in `kiln.json`; override them in `@k.asset(..)`. Add the model to the table above.
Compare a new model with a shipped neighbour of its kind (`kiln sheet` both) for scale, colour and wear. A still prop has one node, `base`. A small prop
needs about 1,000-1,500 triangles, a chest 5,000, and the LOD about a quarter.

**Models without a kiln script:** the 35 older files in `models/` (amana, bohio, caravel, villager, ..), the 250 gear models with short names
(`a_ancestor`, built by the game's `tools/forge_catalog`), and `depths/props`, `props/scan` (scans and packs, `tools/pack-depths.py`). To change one of
the first two groups, write a kiln script for that model and compare it with the shipped file. Leave scans to their pack script.

**Use Blender only** for what kiln cannot do (sculpting by hand, exact booleans, reading a `.blend`), and say in your report what was missing.

## Install in the game
- Copy only the files you changed, each with its `-lod`, to the same place in the game's `public/`. They are finished: do not run
  `pack-props.mjs`, `pack-creatures.mjs` or `pack-flora.mjs` on them.
- The shipped files are still the Blender builds. The first kiln version of a model therefore also changes its mesh a little (triangle count, a centimetre here
  and there), even when you only asked for a new colour. That is expected: compare the look, and say so in your report.
- Keep node names, pivots, bounds and clip names: game code reads them (`lid` beside `base`, creature bones, colliders). `kiln diff NEW OLD` shows what changed.
- Creatures: copy `out/tideborn/NAME.meta.json` over the one in `assets/creature-source/` and put its content under NAME in
  `public/creatures/creatures.json` (troop-kit: only the copy in `assets/creature-source/`). The first swap
  of hog, jaguar, alano or octopus needs it even if you changed nothing else: kiln's triangle counts differ from the shipped ones. Replace only that creature's block, since all creatures share the file, and keep the files' CRLF line endings.
- A new prop needs game code. `LISTED` (`src/game/prop-view.ts`, `deep-view.ts`) only fetches the file, and may name it only once the file and its `-lod`
  exist. A new kind also needs its entry in `props.ts`, drawing code in the view (`prop-view.ts` treats every other name as a chest) and the count in `props-check.cjs`.
- A new creature needs `src/game/bestiary.ts`, `creature-anim.ts` and `CLIPS` in `creature-assets-check.cjs`. How far a shell or lid opens is game code (`deep-view.ts`), not the model.
- Run the check for what you touched, in the game folder: `node tools/props-check.cjs`, `deep-check.cjs`, `creature-assets-check.cjs` and
  `creature-pose-check.cjs`, `item-models-check.cjs`, `flora-fill-check.cjs`. Then look at it in the running game: no kiln file has been played in the game yet.
- Commit the script and the finished game files together.

## Many at once
Name every script in one command. kiln uses all cores and starts each next model as soon as it fits in the free memory: there is no slot count to choose
and no lock to take (`../../README.md`, Many assets at once). Everything that has a "run" step, then the "eval" steps side by side:
```
kiln run chests.py corals.py shells.py strongbox.py stingray.py grass.py ballcourt.py plaza.py arches.py wrecks.py reef.py alano.py barracuda.py \
  moray.py octopus.py oldtooth.py shark.py troopkit.py sovereign.py items.py fauna.py birds.py lib/crocodile_rig.py
kiln run flora.py -o ../../out/tideborn/flora
for f in grass ballcourt plaza arches wrecks reef alano barracuda moray octopus oldtooth shark troopkit hog jaguar crocodile; do kiln eval - < $f.py & done; wait
```
Agents working in parallel take different script files and each run their own `kiln`; the processes share one memory budget by themselves. `lib/` and
`kiln.json` belong to one agent at a time: a change there rebuilds every model that uses it.
