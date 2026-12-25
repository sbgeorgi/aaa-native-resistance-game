<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Start here

1. **Newest version**: `git fetch`, then branch `brain/tideborn-<name>` from `origin/main`. `main` always holds the newest finished version (`version` in `package.json`). Zips for outside runs are made from `main` too.
2. **New computer**: README, "Test in parallel on a new computer" (install, build, start: three commands, no database).
3. **Test in parallel**: one `tide.exe` runner, one slot per agent or per thing to check, commands to different slots sent at the same time. Slots and browsers open by themselves as free memory allows. See "Parallel Testing".
4. **Make models in parallel**: name all scripts in one `kiln run`. See "3D assets". It can run beside the tests.
5. **Finish** (owner, 2026-12-23): when the work is committed and its checks pass, push the branch, then `git push origin HEAD:main`, so that the next clone gets it. Forward only, never `--force`: if it is refused, merge `origin/main` into the branch, check again, push again. Work that is not on `main` is not finished.
6. **Live page** (testers play it): https://sbgeorgi.github.io/aaa-native-resistance-game/campaign/ . See "Live page". A version is out only when it has been played there.

Everything here is the web game. Native work is on a separate branch, not here.

## How the web game is laid out

`Input` (`src/game/input.ts`) -> `Simulation` (`src/game/simulation.ts`, the rules, no drawing) -> `GameEngine` (`src/game/engine.ts`, draws what the simulation says). Panels are React in `src/ui`. Rules get time as a step and never touch the screen: that is what lets the checks run them without a browser.

| Part | Files | Checks (`node tools/<name>-check.cjs`) |
|---|---|---|
| Races, fishing, dives, ship fights | `src/game/water/`, `src/ui/water/`, save field `j.sea` | `water`, `water-*` |
| What is solid | `solids.ts`, `shapes.ts`, `shapes-wild.ts`, `moulds.ts`, `wood-forms.ts`, `lens.ts`, `water/hull.ts` | `solids`, `solid-world`, `rocks`, `trunks`, `lens`, `crowd`, `hull`, `dungeon-solid`; `node tools/shape-fit.cjs` |
| Fights on land | `combat.ts`, `field.ts` | `field`, `motion`, `spawn` |
| Practice trials, ranks | `src/lib/trials.ts`, `trial-results.ts`, `src/ui/lab/` | `field`, `ui` |
| Drawn size, 1080p to 4K | `governor.ts` picks it, `upscale.ts` brings it to the screen | `resolution` |
| Frame cost, mirror, shadow turns | `draw-gate.ts`, `scene-walk.ts`, `sea.ts` | `frame`, `look` |
| Loading | `grid-load.ts` + `grid.worker.ts`, `compact.ts` (phones) | `load`, `props` |

- `tools/tide/tide.exe test` runs all of them. `load`, `props` and `flora-fill` also measure time: if one fails on a busy computer, run it alone before you look for a fault.
- A material made with `T.PointsMaterial` and its own `onBeforeCompile` must call the prototype's first (`upscale.ts`), or its dots change size with the drawn size.
- Menus are scaled with CSS `zoom` on large screens: `getBoundingClientRect` is in screen pixels, `style` is not.

## Live page

1. `bash tools/pages/build.sh` builds a commit as it will be online. It needs a checkout of `gh-pages`: it makes one in `.scratch/pages/www`, or takes `SITE=<path>`.
2. `python -m http.server 8080 -d .scratch/pages/www`, open `http://localhost:8080/aaa-native-resistance-game/campaign/` and play: a new game, an old save, one trial from `/lab/`. The sub-address breaks things that work everywhere else.
3. In the `gh-pages` checkout: `git add -A`, commit with the version and the commit it was built from, `git push origin gh-pages`. Online after about a minute, but browsers keep the old files for 10 minutes.
4. Play it online at phone, tablet and desktop size. Scripts that steer the game need `?gfx=full` in the address. Rollback: `git revert` the page commit and push.

- Write asset paths whole (`'/deep/x.glb'`, never `/${folder}/x.glb`): the build stops on the second form.
- There is no server behind the page: no cloud save, and pages must read the address in the browser (`src/app/play/Play.tsx`).

## 3D assets: kiln, not Blender

Owner, 2026-12-23: make and edit models with kiln, our own asset builder. It is in this repository, ready to run on Windows x64: `tools/kiln/bin/kiln.exe`. Read `tools/kiln/examples/tideborn/README.md` first: it says which script makes each file under `public/`, how to build and compare it, and how to install it here. `tools/forge*` and `tools/forge_catalog` are the old Blender builders: read them for reference, do not extend them.

Build many models at once: name all the scripts in one `kiln run`, and let parallel agents each run their own `kiln` on their own scripts. It uses all cores and starts models as free memory allows, so set no job or slot count.

## Parallel Testing (`tools/tide/tide.exe`)

- **Do NOT open >2 Tideborn 3D tabs in `web.exe`** — `web.exe` runs CPU WARP (`--disable-gpu`) with `--renderer-process-limit=4`, and each tab multiplies full 3D worlds + WebGL2 contexts until Chrome OOMs and kills every tab simultaneously.
- **Default parallel runner**: `tools/tide/tide.exe` + `tools/tide/tidebridge.exe` (Rust, RTX 4060 hardware GPU via `headless_shell.exe` + ANGLE D3D11, in each browser **1 shared WebGL2 world** + **1 shared `ui-renderer.ts` context** for all `HeroDoll`/`Item3DViewer` mounts, whatever its number of slots).
- **Real UI + responsive audit in `/tide-host`**: each slot renders inside a **same-origin `<iframe srcDoc>` + React `createPortal`** so CSS `@media` (`max-width`, `max-height`, `orientation`, `aspect-ratio`), `100vw/100vh/100dvh`, `scrollWidth`, and `getBoundingClientRect()` evaluate natively against each slot's exact `width × height` while preserving 1 JS realm and 2 WebGL2 contexts per browser. Supports `landing`, `title`, `campaign` (real `<Hud />`), and `play`/scenario modes, full `<Panels />` (`--seed-armory`, `--panel P`), and compositor-safe `captureBeyondViewport` `--dom` / `--full-page` clips.
- **New computer or fresh clone**: `README.md`, "Test in parallel on a new computer". `up` says at once what is missing. **Code changes need a restart**: `up` serves the last build, and with `up --dev` (no build) open slots also keep the old game code, even after `open`. So after an edit: `down`, then `up --dev` (about 9 s), or build and `up`. A restart closes everybody's slots: collect the edits of all agents first, then restart once. Browser: `TIDE_BROWSER` (a path) if set, else `%USERPROFILE%\.claude\chrome-shell\headless_shell.exe`, else installed Chrome. No browser is in the repository: its main file is over GitHub's 100 MB limit.
- **One runner per computer, for all checkouts**: `up` in a second checkout joins the running one and shows the first checkout's code. To run a second one beside it, set `$env:TIDE_PIPE='NAME'` for all its commands and start it with other ports: `up --port 3444 --proxy-port 3445 --ws-port 3446 --cdp-port 9544`.
- **It stops by itself** after 30 minutes in which nobody used it, with its browsers and game server; `down` when you are done still gives the memory back at once. Use is any command but `ping` and `status`, any request to the proxy or the game server it started, and any open connection to those or to a browser's CDP port (so a connected script keeps it up, and a tab with `up --dev`; a tab with the built game is connected only while it loads something). Afterwards `up` starts it again; `.scratch/tide/bridge.log` says that it stopped. After a change to `tools/tide/rust`, run `node tools/tide/idle-check.cjs` (half a minute, beside a runner in use).
- **Slots follow free memory** (owner 2026-12-23): give no slot count. A new slot opens only while it fits beside a tenth of the machine kept free; otherwise the command waits up to 30 s, then says so. `tide.exe status` shows `slotsOpen` and `slotsRoom` (how many more fit now). `slot release N` gives memory back. `--slots N` is only a ceiling (16 at most).
- **Several browsers, by itself**: slots of one browser share one thread, so they save memory but add little speed. The runner therefore starts another browser (about 0.6 GB empty) once each has 2 slots and memory allows, and puts new slots in the emptiest one; one without slots closes after a minute. Two browsers ran the same 4 slots about twice as fast as one (2026-12-23). `status` lists `browsers` with their slots. Slot numbers and commands stay the same. Run each agent's commands for its own slot at the same time as the others'; kiln builds may run alongside, both watch free memory. Slots never move between browsers: release finished ones, so later ones can spread.
- `slot N lost its scene because its browser stopped or reloaded: open it again`: do that. The first start on a machine compiles every shader and can take over 30 s. Scripts that talk to the page directly: browser `k` of `status` has CDP port 9444 + `k`, and only its own slots.
- **Note on `emulate`**: CDP `Emulation.setTouchEmulationEnabled` / `setEmulatedMedia` (`pointer: coarse`, `prefers-reduced-motion`) apply browser-page-wide, not per-iframe: with `--slot N` to every slot in that slot's browser, without it to all browsers — run `emulate --reset` after touch/reduced-motion checks.
- **Offline checks**: run `.\tools\tide\tide.exe test` (all checks, in parallel). A few checks have time limits (`props-check`, `flora-fill-check`) and can miss them while slots or kiln keep the machine busy: run such a check alone (`node tools/NAME.cjs`) before you treat it as a failure. Ad-hoc node checks load game `.ts` with the `require.extensions` preamble of `tools/progression-check.cjs`; if you add a `jsx` option, also pass `fileName` to `transpileModule`, or generic arrows (`<T>(...) =>`) parse as JSX and the load fails.

```powershell
.\tools\tide\tide.exe up
.\tools\tide\tide.exe slot acquire --owner agent-1 --mode duel --viewport 1280x720
.\tools\tide\tide.exe --slot 0 open landing --viewport 390x844
.\tools\tide\tide.exe --slot 0 scroll --by 400 , shot .scratch/landing.jpg --full-page
.\tools\tide\tide.exe --slot 1 open title --viewport 390x844 , hover "text=New Journey" , click "text=Settings" , audit
.\tools\tide\tide.exe --slot 2 open duel --seed-armory --panel inventory --viewport 390x844 , shot .scratch/inv-m.jpg --dom
.\tools\tide\tide.exe --slot 3 open campaign --viewport 844x390 , emulate --touch --pointer coarse , audit , emulate --reset
.\tools\tide\tide.exe --slot 2 viewport 430x932 , dom , fill "#sel" "val"
.\tools\tide\tide.exe --slot 0 step 10 , shot .scratch/duel.jpg , state
.\tools\tide\tide.exe test
.\tools\tide\tide.exe down
```
