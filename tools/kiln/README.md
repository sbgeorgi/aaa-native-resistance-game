# kiln

Builds game assets from scripts: model, unwrap, bake, rig, export, judge. One native binary. No Blender, no Node, no browser,
no external crates. Made for coding agents that build many assets at once on one machine. Nothing in it knows any game:
budgets, folders, looks and naming live in your project's `kiln.json` and scripts.

## Quick start
`bin/kiln.exe` is ready to use on Windows x64 (a processor with AVX2, so almost any since 2013; nothing to install). Elsewhere, or after changing
the Rust code: `cargo build --release -p cli` in this folder (made with Rust 1.100), then copy `target/release/kiln` to `bin/`.
```
export PATH="$PWD/bin:$PATH"                 # Git Bash; PowerShell: $env:PATH = "$PWD\bin;$env:PATH"
kiln init game-assets                        # a commented kiln.json and props.py
kiln run game-assets/props.py --sheet        # GLB files in build/, contact sheets in build/reports/
kiln info game-assets/build/crate.glb
```
An asset is a Python-syntax script run by kiln's own interpreter, with numpy arrays:
```python
import kiln as k

@k.material
def oak():
    grain = k.fbm(k.P * (3, 30, 30), detail=5)
    return k.Mat(base=k.mix(k.hex('#5d3f25'), k.hex('#a07a4d'), grain), rough=.7)

@k.asset('crate', cls='prop')
def crate(w=.6):                             # metres, z up, front = -y
    return {'body': k.Part(k.bevel(k.box((w, w, w)), .012, 2), mat=oak())}
```

## How an agent uses it
Every command but `docs` prints one JSON object a line on stdout. Exit codes: 0 done, 1 something failed, 2 wrong usage, 3 over a budget.
Errors name the script line, what is wrong and what is allowed.

1. `kiln docs box Mat` - signatures of the script API; load only what is needed.
2. `kiln check props.py` - names, materials, geometry and mesh health, without baking.
3. `kiln run props.py:crate --draft --sheet` - a quick build; look at the sheet.
4. `kiln sheet build/crate.glb --view front,side,45:20` - other cameras; `--clip all` for animations.
5. `kiln sheet build/crate.glb --compare shipped/crate.glb` - new against shipped under one camera, light and scale; add `--clip all` (or names) for their film strips one above the other.
6. `kiln sheet build/crate.glb --at 0,0,1,0.4` - close-ups around a point; `--node NAME` one part alone; `--clip walk@0.4` a pose.
7. `kiln run props.py` - the finished files; unchanged assets come from the cache.
8. `kiln diff old.glb new.glb` - what changed.

`kiln mcp` serves the same as MCP tools over stdio (`sheet` returns the image). `kiln eval` and `kiln repl` run snippets.

- Assets that read another asset's output are built in order; `--prune` removes files whose asset is gone.
- The same input gives the same bytes, whatever the number of threads.

## Many assets at once
- Give one command every script that changed: `kiln run a.py b.py c.py`. It uses all cores, both inside an asset and across assets.
- There is no job, slot or worker count to choose. An asset starts when its estimated peak fits in half of the memory that is free at that moment, and the
  rest wait, so the same command suits a small laptop and a workstation. More memory means more assets side by side. `limits` in `kiln.json` can cap memory and threads.
- Agents working in parallel each run their own `kiln` on their own script files. The processes share that memory budget by themselves: no queue, lock or wrapper.
- Shared modules and `kiln.json` belong to one agent at a time: a change there rebuilds every asset that uses them.
- Work in drafts (`--draft --sheet`) and build the finished files once: unchanged assets come from the cache in milliseconds.
- The first asset always runs, even when memory is short. If one still fails with `out of memory`, its message says what to make smaller.

Examples, one project each: [examples/farm](examples/farm) (flat-coloured toy style), [examples/military](examples/military) (realistic, 3 LODs),
[examples/station](examples/station) (science fiction), [examples/tideborn](examples/tideborn) (a shipped game's props, creatures, plants and reefs).

Measured against Blender: [docs/BENCH.md](docs/BENCH.md) (with all threads on both sides, builds 2.4-17x faster and 1.5-11x less memory; start-up about 190x).

Reference: [docs/API.md](docs/API.md). Rules and crate contracts: [DESIGN.md](DESIGN.md).

## Limits
- Not built: FBX, USD, .blend, exact mesh booleans, sculpting, retopology, auto-rigging, physics, a GUI, engine plugins,
  KTX2, Draco, lightmaps.
- Tested on Windows x64 only. Elsewhere per-asset memory counting is right for one asset at a time.
- A job over its time (`KILN_JOB_SECONDS`, 600) that reaches no `k.*` call or pipeline step keeps its thread and memory
  until the process ends.
- Sheets are a software renderer's judgement, not your engine's: check the finished files in the game.
- `--compare` assumes both files use the same units.
