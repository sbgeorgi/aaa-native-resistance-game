<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Parallel Testing (`tools/tide/tide.exe`)

- **Do NOT open >2 Tideborn 3D tabs in `web.exe`** — `web.exe` runs CPU WARP (`--disable-gpu`) with `--renderer-process-limit=4`, and each tab multiplies full 3D worlds + WebGL2 contexts until Chrome OOMs and kills every tab simultaneously.
- **Default parallel runner**: `tools/tide/tide.exe` + `tools/tide/tidebridge.exe` (Rust, RTX 4060 hardware GPU via `headless_shell.exe` + ANGLE D3D11, **1 shared WebGL2 world** + **1 shared `ui-renderer.ts` context** for all `HeroDoll`/`Item3DViewer` mounts = 2 WebGL2 contexts total for 8 live slots!).
- **Real UI panels in `/tide-host`**: supports full `<Panels />` (`inventory`, `atlas`, `journal`, `settings`, `market`, `storage`, `pause`) with `--seed-armory` and compositor-safe `captureBeyondViewport` `--dom` clips.
- **Offline checks**: run `.\tools\tide\tide.exe test` (16 parallel workers; 25/25 in ~7.5 s vs 60.5 s serial).

```powershell
.\tools\tide\tide.exe up --slots 8
.\tools\tide\tide.exe slot acquire --owner agent-1 --mode duel --viewport 1280x720
.\tools\tide\tide.exe --slot 0 open duel --seed-armory
.\tools\tide\tide.exe --slot 0 panel open inventory , shot .scratch/inv.jpg --dom
.\tools\tide\tide.exe --slot 0 step 10 , shot .scratch/duel.jpg , state
.\tools\tide\tide.exe test
.\tools\tide\tide.exe down
```
