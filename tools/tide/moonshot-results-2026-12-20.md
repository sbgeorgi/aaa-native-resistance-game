# Tideborn 8-Slot Shared-World RTX 4060 Rust Moonshot: Results (2026-12-20)

Branch: `brain/tideborn-moonshot` (worktree `C:\HELLOWORLD\tideborn-wt-moonshot`, forked from `brain/tideborn-021` @ `cfd9576`).
Reference architecture: NomadSwipe `tools/nano/moonshot-results-2026-12-20.md`.
Raw local logs (git-ignored): `.scratch/tide/check-baseline.txt`, `.scratch/tide/bench-before.txt`, `.scratch/tide/bench-swarm.txt`.

## Architecture
- **One loaded WebGL2 game, 8–16 parallel isolated slots (`src/game/shared-world.ts`, `src/game/tide-host.ts`, `src/app/tide-host/`)**:
  - Single `T.WebGLRenderer` bound directly to **`ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)`** via `headless_shell.exe` (`web.exe` previously passed `--disable-gpu`, forcing CPU WARP software rasterization).
  - Shared `Assets` bank (107 MB of GLBs/textures loaded **once**), shared `terrain`/`ocean`/`sky`/`watercourses`/`ecology`/`reef`, lazy shared island `biomes`, cached `PMREM` IBLs, and pooled `EffectComposer`s keyed by `(w, h, samples)`.
  - Each `SlotRuntime` owns only lightweight isolated state (`Simulation`, virtual `Input` with zero global listeners, no-op `store()` so slots never clobber `localStorage`, per-slot `slotGroup` toggled visible only while rendering, and demand-driven GPU-to-2D canvas blit).
  - `/tide-host` route is production-gated via Server Component (`NODE_ENV === 'production' && NEXT_PUBLIC_TIDE_HOST !== '1'` -> `notFound()`).
- **Native Rust control plane (`tools/tide/rust/`, built offline with pinned cached crates)**:
  - `tools/tide/tide.exe` (**602.5 KB**): Named Pipe client (`\\.\pipe\tide-bridge`), `--slot N`, `--batch`, comma-chaining (`step 10 , shot a.jpg , state`), and 16-worker parallel `tide.exe test`.
  - `tools/tide/tidebridge.exe` (**699.5 KB** GUI daemon, `#![windows_subsystem = "windows"]`, **5 MB RSS / 1 MB priv idle**): lock-free per-slot mutexes with separate `last_jpg_seq`/`last_png_seq` frame caches, Win32 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` cleanup, embedded **in-RAM cached static asset reverse proxy** (`127.0.0.1:3345` -> upstream `3344`), raw RFC 6455 binary WebSocket server (`127.0.0.1:3346`, zero-base64 `[reqId:u32][seq:u64][bytes]` replies + 12-byte `UNCHANGED` fast path), and `Content-Length`-bounded persistent CDP client (`127.0.0.1:9444`).
- **Tideborn Engine, Shader, Geometry & Memory Optimizations (`src/game/`)**:
  - `assets.ts` + `flora-runtime.ts`: `markShared()` tags cached GLB/material/texture/pack assets so `dispose()` never corrupts shared GPU buffers.
  - `engine.ts`: `ResizeObserver` (eliminates per-frame `clientWidth`/`clientHeight` layout reflow), zero per-frame `Color`/`Vector3`/wake-filter heap allocations, dirty-checked `updateProjectionMatrix()`, half-resolution `UnrealBloomPass` (~75% less GPU bloom fillrate & VRAM bandwidth), `2048` Cinematic shadows, safe shared-asset `dispose()`, `autoPause`/`preserveDrawingBuffer` options, and `stats()` telemetry.
  - `foliage.ts` & `village.ts`: flat `Float32Array` world bounding spheres + camera-dirty culling gate (0 loop iterations & 0 GPU uploads when stationary) + `addUpdateRange()`.
  - `terrain.ts`: module-cached `oceanDepth()` (avoids re-rasterizing 1.96M pixels), GLSL early-outs skipping up to 4–5 unused texture fetches per pixel (`rockMap`×3, `limeMap`, `forest`, `caustMap`×2, `sandN`, `grassN`, `rockN`×3), and integer-hash zero-alloc frustum clip with camera dirty check.
  - `ecology.ts`: ~800 procedural wildlife meshes across 14 mammals + 20 crabs batched into **6 `InstancedMesh`es** (6 draw calls total, identical silhouettes & animation).
  - `biomes.ts`: 26 ambient fish batched into **2 `InstancedMesh`es**; 24 ash sprites share **2 `SpriteMaterial`s**.

## BEFORE vs AFTER Summary

| Metric | BEFORE | AFTER | Speedup / Change |
|---|---:|---:|---|
| Renderer | CPU WARP (`Microsoft Basic Render Driver`) via `web.exe` | **RTX 4060 Laptop GPU** (`ANGLE D3D11`) | Real hardware GPU |
| Asset load (107 MB GLBs/textures) | ~12,193 ms cold (`duel` ready) | **210 ms** (`324 ms` cold) via Rust RAM proxy | **~38–58× faster** |
| Cold boot to ready (all 8 slots) | 10,985 ms (1 tab WARP) / 12,193 ms (1 tab GPU) | **3,065–8,957 ms** (8 ready slots) | **1.4–4× faster for 8× capacity** |
| 4+ parallel tabs / slots | **4/4 FAILED** (`exit=1`, `15,138 ms` timeout, `918 MB WS`) | **8/8 slots, 192/192 ops, `fails=0`** (`12,354 ms`, `15.5 ops/sec`) | **0% → 100% pass rate** |
| Frame rate (1 slot, `duel`) | 54.4 fps (`p50=16.7 ms` rAF) | **206.7 fps** (`p50=4.7 ms`, `p95=6.8 ms`, `p99=8.8 ms`) | **3.8× higher FPS** |
| Frame rate (8 slots round-robin) | Unrunnable in parallel | **211.0 fps** (`p50=4.8 ms`, `p95=7.2 ms`, `p99=8.8 ms`, 76 draw calls, 942,934 tris) | 8 live worlds @ >200 fps |
| Host daemon RAM (`tidebridge.exe`) | — (`web.exe` daemon 2–3 MB, 467 MB Chrome/tab) | **5 MB RSS (1 MB priv)** idle / **18 MB RSS (14 MB priv)** active | Tiny native footprint |
| Browser RAM (8 live 3D worlds) | 918 MB WS (4 tabs failed) | **441 MB WS** idle / **1,013 MB WS (1,647 MB priv)** active (~127 MB WS/slot) | 8 worlds in 1 process tree |
| RTX 4060 VRAM (`nvidia-smi`) | — | **3,214 / 8,188 MiB** (~730 MiB above idle for all 8 worlds) | Ample headroom |
| Offline checks (`tools/*-check.cjs`) | 24/24 in **60,520 ms** (serial) | **24/24 in 8,311 ms** (`tide.exe test`, 16 workers) | **7.28× faster** |
| `eval` / `state` / cached `shot` p50 | — | **20.5 ms / 21.1 ms / 20.7 ms** | Sub-22 ms IPC |
| `--batch` (10× `eval`) | — | **23.2 ms (2.32 ms/op)** | Single pipe roundtrip |

## 8-Slot Simultaneous Swarm Benchmark (`node tools/tide/bench-swarm.cjs --slots 8 --reps 5`)

**Aggregate: 192 ops across 8 concurrent live modes/viewports in 12,354 ms (`15.5 ops/sec`), `fails=0`.**

| Slot | Mode | Viewport | Quality | Ops | Fails | `open` p50 | `step` p50 | `state` p50 | `eval` p50 | `jpg` p50 (size) | `png` p50 | `dom` p50 |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | `duel` | 1280×720 | Balanced | 24 | 0 | 1,587.5 ms | 36.7 ms | 58.2 ms | 29.5 ms | 134.1 ms (176.2 KB) | 6,773.7 ms | 113.8 ms |
| 1 | `sail` | 1280×720 | Balanced | 24 | 0 | 1,780.4 ms | 106.7 ms | 28.6 ms | 35.2 ms | 113.3 ms (150.2 KB) | 6,755.0 ms | 126.7 ms |
| 2 | `wilds` | 1280×720 | Balanced | 24 | 0 | 2,103.6 ms | 42.1 ms | 49.1 ms | 30.5 ms | 125.1 ms (252.8 KB) | 6,754.5 ms | 123.3 ms |
| 3 | `volcano` | 1280×720 | Balanced | 24 | 0 | 2,407.0 ms | 92.1 ms | 44.3 ms | 40.5 ms | 116.0 ms (145.1 KB) | 6,767.8 ms | 107.9 ms |
| 4 | `falls` | 960×540 | Balanced | 24 | 0 | 2,837.9 ms | 47.0 ms | 102.0 ms | 81.6 ms | 95.3 ms (128.5 KB) | 286.3 ms | 160.9 ms |
| 5 | `pack` | 960×540 | Balanced | 24 | 0 | 2,921.5 ms | 62.6 ms | 88.8 ms | 37.2 ms | 97.5 ms (105.2 KB) | 286.1 ms | 129.3 ms |
| 6 | `muster` | 960×540 | Balanced | 24 | 0 | 3,000.0 ms | 67.5 ms | 100.9 ms | 32.5 ms | 116.8 ms (106.9 KB) | 209.5 ms | 141.6 ms |
| 7 | `campaign` | 390×844 | Performance | 24 | 0 | 3,291.5 ms | 110.2 ms | 43.0 ms | 30.5 ms | 85.5 ms (67.3 KB) | 432.7 ms | 142.6 ms |

> Note: Simultaneous 1280×720 `canvas.toBlob('image/png')` zlib encodes contend on Chromium's main thread (~6.7 s burst on 4 concurrent 1280×720 PNGs, vs 209–286 ms at 960×540). Use `.jpg` (`85–134 ms`) or `--dom` (`108–161 ms`) for high-throughput parallel captures.

## Bugs Found & Fixed During Execution
1. **Shared JPEG/PNG cache key collision (`slots.rs`, `main.rs`)**: Sharing one `last_frame_seq` caused `.png` immediately after `.jpg` on the same frame to return an empty `UNCHANGED` reply with no cached PNG. Fixed by tracking `last_jpg_seq` and `last_png_seq` independently.
2. **CDP `/json/list` read hang (`cdp.rs`)**: `read_to_end` waited for EOF on keep-alive DevTools HTTP responses, adding 20 s to startup. Fixed by stopping strictly at `Content-Length` (matching `headless-chrome-cdp` rules).
3. **`--dom` CDP clip dark frame (`tide-host.ts`)**: `rect` returned before the compositor committed the 2D canvas blit + React HUD overlay. Fixed by adding `scrollIntoView` + `scrollX`/`scrollY` offsets + double-`rAF` flush before returning the clip rectangle.
4. **Windows `windows-sys 0.59` `ConnectNamedPipe` & `Send` handle**: Added `Win32_System_IO` feature flag and passed the raw pipe handle across `thread::spawn` via `usize`.

## Visual Verification (`read_file`)
- `slot-0-duel.jpg` & `slot-0-duel-dom.jpg`: Crisp PBR flagstones, sun-wheel inlay, braziers, foliage, enemy Officer, ZoneStar widget, objective/meters HUD (`4.4 ms / 227 fps`).
- `slot-1-sail.jpg`: Caravel under sail, crisp waves, wake foam, distant islands & atmospheric haze.
- `slot-2-wilds.jpg`: Dense rainforest boulders, ferns, dappled foliage lighting, zero artifacts.
- `slot-3-volcano.jpg`: Volcanic basalt terrain, glowing embers, hero silhouette.
- `slot-7-campaign-dom.jpg`: 390×844 mobile portrait Aroa beach, caravels, villagers, compact HUD (`14.1 ms / 71 fps`).

## Inventory / Armory WebGL OOM Root Cause & Fix (2026-12-21)
- **Root cause**: Opening Inventory mounted `HeroDoll.tsx` (probe WebGL2 context + 2nd `WebGLRenderer` with `powerPreference: 'low-power'` + `PMREMGenerator` + `RoomEnvironment`), and inspecting an item mounted `Item3DViewer.tsx` (3rd `WebGLRenderer`). Across 7 parallel `web.exe` tabs (`--renderer-process-limit=4`, `--disable-gpu` CPU WARP), that created **14–21 active WebGL2 contexts** + 7 full 3D worlds, exhausting memory and crashing every tab simultaneously.
- **Fix (`src/game/ui-renderer.ts`)**: Replaced per-mount renderers in `HeroDoll.tsx` and `Item3DViewer.tsx` with **one shared pooled WebGL2 UI preview context** + **one cached `RoomEnvironment` PMREM texture**, blitting to lightweight 2D `<canvas>` elements (`isCompactDevice()` cached once). Wired real `<Panels />` (`inventory`, `atlas`, `journal`, `settings`, etc.) inside `/tide-host` with `--seed-armory`, skipped background 3D world renders behind opaque full-screen panels, added `flex: none` to `.tide-slot`, serialized `dom_shot_lock` + enabled `captureBeyondViewport: true` in `cdp.rs`.
- **8-Slot Simultaneous Inventory + `HeroDoll` + `Item3DViewer` Verification (`node tools/tide/bench-inventory.cjs`)**:
  - Merged `0.21.0: surface detail` (`a4c2d00`); **`tide.exe test`: 25/25 passed in 7,557 ms** (incl. `texture-check.cjs` in 64 ms).
  - `assetsLoadMs`: **164 ms**; `OPEN 8 slots (--seed-armory)`: **2,652 ms, `fails=0`**.
  - `INVENTORY OPEN 8 simultaneous`: **173 ms, `fails=0`**.
  - `INVENTORY DOM SHOTS (8 simultaneous)`: **1,397 ms, `fails=0`** (`105–117 KB` per 1280×720 slot, `57.2 KB` on 390×844 mobile).
  - Active WebGL2 contexts: **2 total** (`1 SharedWorld` + `1 ui-renderer.ts`, `refCount=8`, `programs=10`, `hasEnv=true`) instead of **14–21**!
  - `BROWSER_LOGS: {"logs":[]}` — 0 console errors, 0 lost contexts, 0 crashes.
  - Memory: `bridgeRssMB=6 MB (1 MB priv)`, `browserProcs=5`, `browserWsMB=1,289 MB (2,059 MB priv)` for ALL 8 worlds + 8 live `HeroDoll` Inventory screens!
  - `HERODOLL_CANVAS_PIXELS`: all 7 desktop slots 0..6 drew **3,931–4,072 opaque pixels** (`323×517`, `ok: true`); slot 7 (`390×844` mobile) is a `27×267` CSS layout sliver in Tideborn's existing mobile Inventory CSS (not a renderer issue).
  - Visual QC (`read_file`): `inv-slot-0.jpg` (`558/180/732` blue cuirass + morion helm), `inv-slot-1.jpg` (`240/0/572` Tidecall Staff + green helm), and `inv-slot-6.jpg` (`420/177/825` green cuirass + golden scroll offhand) all rendered crisply with distinct isolated loadouts and transparent alpha.

## Responsive UI Audit Upgrade (2026-12-21)
- **Iframe-portal slots (`src/app/tide-host/SlotFrame.tsx`, `src/app/tide-host/TideHostClient.tsx`, `src/game/tide-host.ts`)**:
  - Replaced plain `<div>` slot wrappers with same-origin `<iframe>` + React `createPortal` (cloning parent `<link rel="stylesheet">`/`<style>` + `MutationObserver` for lazy CSS chunks + `<base href="${origin}/">`). Every slot now evaluates CSS `@media` (`max-width`, `max-height`, `orientation`, `aspect-ratio`), `100vw/100vh/100dvh`, `scrollWidth`, and `getBoundingClientRect()` against its exact `width × height` inside 1 JS realm and **2 WebGL2 contexts total**.
  - Updated `HeroDoll.tsx` and `Item3DViewer.tsx` to create canvases via `container.ownerDocument.createElement('canvas')` so portaled iframe slots own their 2D blit canvases.
  - Added surfaces `landing` (`<Landing />`), `title` (`<Front />` + `<Panels />`), and `campaign` (3D `<canvas>` + real `<Hud />` + `<Panels />`); `landing`/`title` skip 3D world construction.
- **New `tide.exe` / `tidebridge.exe` verbs**: `open ... [--panel P]`, `viewport <WxH>`, `emulate [--touch|--no-touch] [--pointer coarse|fine] [--reduced-motion|--no-reduced-motion] [--reset]` (note: browser-page-wide via CDP), `scroll <top|bottom|Y> [--by DY] [--sel CSS]`, `click <CSS|text=LABEL>`, `hover <CSS|text=LABEL>`, `fill <CSS> <VALUE>`, `dom [CSS]`, `audit [--full]`, `shot <path> [--dom] [--full-page]`. Auto-routes `shot` to `--dom` for `landing`/`title`.
- **8-Slot Responsive UI Audit Verification (`node tools/tide/audit-responsive.cjs`)**:
  - `cargo test --offline`: **13/13 passed**, 0 warnings (`tide.exe`: 622.6 KB, `tidebridge.exe`: 730.6 KB).
  - `tide.exe test`: **25/25 passed in 8,133 ms** (16 workers).
  - `OPEN 8 mixed slots` (`landing` 1280×720 & 390×844, `title` 1280×720 & 390×844, `campaign` HUD 844×390, `duel` seeded Inventory 1280×720 & 390×844, `atlas` 768×1024): **`2,567 ms`**, all 8 shots + `390×3065` full-page shot (`198 KB`): **`3,368 ms`**, total: **`8,372 ms`**.
  - `uiStats`: `{ active: true, hasEnv: true, programs: 10, refCount: 2 }` (2 WebGL2 contexts total); `consoleLogs: []`; `bridgeRssMB=6 MB`, `browserWsMB=2,050 MB` (5 procs).
  - **Mobile `390×844` Inventory `HeroDoll` fixed natively**: **`223×369`** (was `27×267` sliver without iframe `@media (max-width: 560px)`).
  - **Verified controls**: `scroll` (`0 → 400 → 0`, `scrollH=3194`), `hover` + `click` (`Settings` → `panel: "settings"`), `viewport` live resize (`390×844 → 430×932 → 390×844`), `emulate` (`coarse: true`, after `--reset`: `false`), `overflowX: 0` and `collapsedWidgets: 0` across all 8 slots.
  - **Real Tideborn UI issues surfaced (not modified in runner commit)**:
    - `title` `390×844` (`resp-slot-3-title-390x844.jpg`): `"WORLD ATLAS · FREE ROAM"` slightly clipped at right edge.
    - `duel` Inventory `390×844` (`resp-slot-6-inv-390x844.jpg`): `button.chr-chip "All"` and next chip overlap `button "Esc Back"` (`40×19` and `26×19`).

## Quick Usage
```powershell
.\tools\tide\tide.exe up --slots 8
.\tools\tide\tide.exe status
.\tools\tide\tide.exe slot acquire --owner agent-1 --mode duel --viewport 1280x720
.\tools\tide\tide.exe --slot 0 step 10 , shot .scratch/duel.jpg , state
.\tools\tide\tide.exe --slot 0 shot .scratch/duel-hud.jpg --dom
.\tools\tide\tide.exe --slot 0 bench --frames 120 --slots 8
.\tools\tide\tide.exe test
.\tools\tide\tide.exe down
```
