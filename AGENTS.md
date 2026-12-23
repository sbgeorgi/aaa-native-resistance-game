<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 3D assets: kiln, not Blender

Owner, 2026-12-23: make and edit models with kiln, our own asset builder. It is in this repository, ready to run on Windows x64: `tools/kiln/bin/kiln.exe`. Read `tools/kiln/examples/tideborn/README.md` first: it says which script makes each file under `public/`, how to build and compare it, and how to install it here. `tools/forge*` and `tools/forge_catalog` are the old Blender builders: read them for reference, do not extend them.

Build many models at once: name all the scripts in one `kiln run`, and let parallel agents each run their own `kiln` on their own scripts. It uses all cores and starts models as free memory allows, so set no job or slot count.

## Parallel Testing (`tools/tide/tide.exe`)

- **Do NOT open >2 Tideborn 3D tabs in `web.exe`** — `web.exe` runs CPU WARP (`--disable-gpu`) with `--renderer-process-limit=4`, and each tab multiplies full 3D worlds + WebGL2 contexts until Chrome OOMs and kills every tab simultaneously.
- **Default parallel runner**: `tools/tide/tide.exe` + `tools/tide/tidebridge.exe` (Rust, RTX 4060 hardware GPU via `headless_shell.exe` + ANGLE D3D11, in each browser **1 shared WebGL2 world** + **1 shared `ui-renderer.ts` context** for all `HeroDoll`/`Item3DViewer` mounts, whatever its number of slots).
- **Real UI + responsive audit in `/tide-host`**: each slot renders inside a **same-origin `<iframe srcDoc>` + React `createPortal`** so CSS `@media` (`max-width`, `max-height`, `orientation`, `aspect-ratio`), `100vw/100vh/100dvh`, `scrollWidth`, and `getBoundingClientRect()` evaluate natively against each slot's exact `width × height` while preserving 1 JS realm and 2 WebGL2 contexts per browser. Supports `landing`, `title`, `campaign` (real `<Hud />`), and `play`/scenario modes, full `<Panels />` (`--seed-armory`, `--panel P`), and compositor-safe `captureBeyondViewport` `--dom` / `--full-page` clips.
- **Slots follow free memory** (owner 2026-12-23): give no slot count. A new slot opens only while it fits beside a tenth of the machine kept free; otherwise the command waits up to 30 s, then says so. `tide.exe status` shows `slotsOpen` and `slotsRoom` (how many more fit now). `slot release N` gives memory back. `--slots N` is only a ceiling (16 at most).
- **Several browsers, by itself**: slots of one browser share one thread, so they save memory but add little speed. The runner therefore starts another browser (about 0.6 GB empty) once each has 2 slots and memory allows, and puts new slots in the emptiest one; one without slots closes after a minute. Two browsers ran the same 4 slots about twice as fast as one (2026-12-23). `status` lists `browsers` with their slots. Slot numbers and commands stay the same. Run each agent's commands for its own slot at the same time as the others'; kiln builds may run alongside, both watch free memory. Slots never move between browsers: release finished ones, so later ones can spread.
- `slot N lost its scene because its browser stopped or reloaded: open it again`: do that. The first start on a machine compiles every shader and can take over 30 s. Scripts that talk to the page directly: browser `k` of `status` has CDP port 9444 + `k`, and only its own slots.
- **Note on `emulate`**: CDP `Emulation.setTouchEmulationEnabled` / `setEmulatedMedia` (`pointer: coarse`, `prefers-reduced-motion`) apply browser-page-wide, not per-iframe: with `--slot N` to every slot in that slot's browser, without it to all browsers — run `emulate --reset` after touch/reduced-motion checks.
- **Offline checks**: run `.\tools\tide\tide.exe test` (16 parallel workers; 25/25 in ~8.1 s vs 60.5 s serial). Ad-hoc node checks load game `.ts` with the `require.extensions` preamble of `tools/progression-check.cjs`; if you add a `jsx` option, also pass `fileName` to `transpileModule`, or generic arrows (`<T>(...) =>`) parse as JSX and the load fails.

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
