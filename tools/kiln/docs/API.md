# The script and agent surface (contract for `kit`, `view` and `cli`)

An asset is a script. A project is a folder with `kiln.json`. Nothing else is needed.

## Script module `kiln`
```python
import numpy as np
import kiln as k

@k.asset('crate', cls='prop')                       # registers a build; `kiln run crates.py` builds every asset, `crates.py:crate` one
def crate(seed=1, w=.6):                            # parameters come from the command line or a variants table; defaults here
    body = k.bevel(k.box((w, w, w)), .012, 2)
    lid = k.bevel(k.box((w, w, .08)), .012, 2)
    return {'body': k.Part(body, mat=oak(worn=.6)), 'lid': k.Part(lid, mat=oak(worn=.2), at=(0, 0, .35))}   # node name -> Part; None = empty node (socket)

@k.material
def oak(worn=.5):                                   # traced once per argument set, runs as SIMD
    p = k.P * (2, 30, 2)
    grain = k.fbm(p, detail=5, rough=.6, warp=.4)
    base = k.mix(k.hex('#6b4a2b'), k.hex('#a57c4d'), grain)
    edge = k.smoothstep(.85, .5, k.ao(.02, inside=True))     # inside=True looks into the solid: high on flats, low near edges
    return k.Mat(base=k.mix(base, k.hex('#c9ab7d'), edge * worn), rough=.7 - .2 * grain, height=.0008 * grain)
```
- **Mesh** (host object): `k.mesh(v, f, uv=None, **attrs)` (f: n x 3, n x 4 with -1 for a triangle, or a list of polygons); `.v .f`, `.n` (a normal per point), `.fn .centers` (per face), `.area .bounds .volume`,
  `m['name']` reads and writes attributes, `m.mat = ...` or a per-face array, `a + b` joins, `m.at(xyz, rot, scale)`, `m.xform(M)`, `m.copy()`.
  Ops return new meshes: `weld split subdivide smooth bevel remesh(voxel, sharp=False) decimate(tris) hull orient mirror(axis) cut(plane) shell(thickness)
  delete(face_mask) pick(face_mask) unwrap(...) flat() smooth_shaded(deg=180, weight='both'|'angle'|'side', seams=False) displace(field_or_array)`.
  `displace` and `smooth` keep a per-point `normal` and turn it with the surface; one per corner (what `smooth_shaded` writes) is dropped. `.health()` returns the check dict; pieces that pass through each other count as `overlaps`, not as a fault.
- **Shapes** (script library, z up, metres): box, plank, prism, cyl, cone, sphere, ico, torus, tube, loft, sweep, lathe, ribbon, rope, chain, grid, text, rock, card.
- **Solids**: signed-distance fields are fields: `k.sd_box(p, half, r)`, `sd_sphere sd_capsule sd_cyl sd_torus sd_path`, `k.union(a, b, blend)`, `cut`, `both`,
  `twist bend repeat mirror`; `k.solid(field, bounds, voxel)` meshes one.
- **Fields**: `k.P k.N k.UV k.attr('name')`, numpy-style operators, `k.sin/exp/clip/where/...` (np functions also accept fields), `noise fbm ridged cells wave ramp mix smoothstep
  hex hsv image(path or array, uv, tiled) ao(radius, inside, local) curvature bump-free height`. `field.at(points, **attrs)` evaluates to an array.
- **Queries**: `q = k.query(mesh)`: `q.hit(o, d) q.blocked(o, d, far) q.nearest(p) q.inside(p)`, all vectorised over arrays. `k.scatter(mesh, n or density, mask, gap, seed)`.
- **Scenes**: `s = k.load('x.glb')`: nodes, meshes, materials, clips, skins as editable objects; `k.save(s, path, ...)`; everything an existing asset needs for an edit, retrofit or LOD.
  Finished files go together with `s.add('gate', other['door'].mesh, at=..)`: the mesh brings its materials and images. An asset cannot take them over: a `k.Part` of a loaded mesh needs its own `mat=`.
- **Rigs**: `k.Rig({bone: (head, tail, parent)}, roll=...)`, `rig.clip(name, seconds, fn, loop=True)` (fn gets u from 0 to 1; rig angles are degrees), `rig.weights(...)`, `rig.pose(clip, t)`; `k.asset` accepts `rig=`.
  `fn` returns `{bone: (yaw, pitch, roll)}`: about the asset's +z, +x and +y whichever way the bone points, turning with the parent. Positive yaw is counter-clockwise from above, positive pitch dips what points to the front (-y), positive roll leans the top to +x.
  Instead of the three angles: a quaternion `(x, y, z, w)`, or `{'rot': .., 'at': metres from the rest place in the parent's turned frame, 'scale': ..}`. Beside bones: `'at'` moves the first root, `'ik': {lower bone: target or (target, pole)}` brings the tip of that bone to the target, `'look': {bone: target}` points it there; targets are points of the asset.
  Rigid parts: `k.Part(mesh, parent='bone', at=..)`; mesh and `at` stay in the asset's space in the rest pose. Each ships as a plain mesh node, one draw call, below the bone's node. For a single draw call make them one skinned part instead: `k.Part(k.join([rig.weights(m, weights={bone: 1}) for bone, m in pieces]), mat=..)`.
  In the GLB a bone's node has its own axes: local -z runs from head to tail. Code that turns a bone at run time must multiply onto the node's rest rotation.
- **Images**: `k.image_load/save`, `resize`, arrays in and out, `k.tile(...)` bakes a material to a tileable texture set, `k.atlas`, `k.trim`.
- `k.profile` is the merged project profile; `k.log`, `k.warn`, `k.check(cond, msg)`.
`@k.asset(name, cls, variants, kind='mesh', size, tile, rig, points, extras, **class_settings)`: `kind` is `mesh` (`skinned` is the same: `rig=` is what makes it skinned), `texture` (tileable set, `size` in metres), `sprite` (`px yaw pitch look`) or `collision` (convex hulls); `variants={suffix: params}` builds `name-suffix` beside the base asset. An asset needs at least one part with geometry (`None` is a socket node). A node may not share a bone's name. Importing a script runs it, so its assets are registered and built with yours: keep what scripts share in files without `@k.asset`. `k.image_save` paths start at the project folder and must lie in `out` (`build/x.png`).

Files an asset function writes below `out` (`k.image_save`, `k.save`, `open(.., 'w')`) are outputs like its GLB: cached, put back by a cache hit, recorded for `--prune`, and placed where the GLB goes under `-o DIR` or `--draft` (`k.profile['out']` then names that folder; a file this run does not make is still found through it in the project's `out`). Relative paths of `os.makedirs`, `mkdir`, `remove`, `rmdir`, `rename`, `replace` mean what they mean for `open`. Not so: appended files, files the module body writes, and files moved there with `os.replace`. `k.ao(local=True)` sees the connected piece a point is on, not the whole object. `k.load` of a finished file returns its units, not metres, when `export.scale` is not 1. `k.load` turns a file with other `export.up`/`forward` (its asset's class, else the project) to z up, front -y, and `k.save` turns it back.

## kiln.json (all keys optional; the neutral defaults below are what a new project gets)
```json
{ "root": ".", "out": "build", "report": "build/reports", "import": ["lib"],
  "export": { "up": "y", "forward": "+z", "scale": 1, "meshopt": false, "webp": false, "quantize": "none", "png": true, "attrs": true, "extras": true },
  "classes": { "prop": { "tris": 5000, "lod": [0.25], "size": 1024, "maps": { "normal": 1024, "orm": 512 }, "cap_kb": 0, "lod_cap_kb": 0, "quality": [86, 78, 70, 60], "on_cap": "fail" } },
  "bake": { "samples": 8, "ao_rays": 32, "ao_radius": 0.25, "cage": 0.012, "depth": 0.05, "margin_px": 4, "sharpen": 0 },
  "looks": { "studio": { } }, "sheet": { "look": ["studio"], "cells": "auto", "scale_ref": null },
  "names": { "file": "{id}.glb", "lod": "{id}-lod{n}.glb" }, "limits": { "mem_mb": 0, "threads": 0 } }
```

A LOD of many thin things (cords, slats, rivets) squeezes everything else flat: mark the faces to do without, one value per face, 1 on those and 0 elsewhere, on the mesh or on its `low`: `trim['full'] = 1; body['full'] = 0; body + trim`. Every LOD leaves them out, so three turns of a cord can become one. What they cover stays in the full model too. Not with a voxel `low`, which fuses the pieces: give such trim its own part with `lod=False`.

`cage` must be larger than the low mesh lies inside the high one, or the bake starts within it and leaves black patches: a hoop of radius r with n steps lies r*(1-cos(180/n)) deep at the middle of a step.
Order: call argument > class > project > neutral default. An unknown key is an error that names the closest known key.

## Command line (every command but `docs` prints one JSON object a line on stdout, short; prose goes to stderr with -v)
| command | does |
|---|---|
| `kiln run FILE[:asset] ... [-p k=v] [--draft] [--sheet] [--force] [--prune] [-o DIR]` | build; skips what the cache already has. `--draft`: quarter-size maps, few rays, into `out/draft`. One line per asset: id, ok, files with KB, tris, seconds, peak_mb, warnings, sheet path; on failure `error` with file:line. A last `stale` line lists files no asset makes now |
| `kiln check FILE ...` | parse, resolve names, trace materials, build geometry without baking; health of every part. `tris` are those of the parts as modelled: a build then drops hidden faces and reduces to the budget |
| `kiln sheet FILE.glb ... [--look L] [--mode normal,uv,wire,..] [--clip C] [--view V,..] [--compare OTHER.glb] [--node NAME] [--at X,Y,Z,SIZE] [--force] [-o DIR]` | contact sheet to look at (below) |
| `kiln info FILE.glb` / `kiln diff A.glb B.glb` | nodes, tris, maps, clips, extensions, bytes, `size_m` in metres as x, y, z of the file, so y is up (a sheet's label gives the script's x, y, z) (`units_per_m` when the file is not in metres) / what changed |
| `kiln eval 'code' [-o DIR] [-v]` / `kiln repl` | run a snippet; print the last value |
| `kiln docs [word]` | signatures and one-line help of the script API, filtered: the only documentation an agent has to load |
| `kiln init` | writes a commented kiln.json and one example |
| `kiln mcp` | stdio MCP server: tools `run` (with `prune`), `check`, `sheet` (`view`, `compare`; returns the image), `eval`, `info`, `docs`; warm process, same cache |
| `kiln bench` | times this build on this machine: start-up, five kernels, a whole prop, a sheet, 50 small assets (docs/BENCH.md is the comparison with Blender) |
Exit codes: 0 all built, 1 an asset failed, 2 usage, 3 over a budget cap. Ctrl-C or a killed parent leaves no half-written file (write to temp, rename).

**Export keys** (`export` at the top of kiln.json or in a class): `up` `forward` (engine axes), `scale` (engine units to a metre, 100 = centimetres), `meshopt`, `webp`, `quantize` (`none` `attrs` `all`), `declare_quantize` (name KHR_mesh_quantization in the file), `png` (false and no webp = JPEG), `effort` (WebP 0..6), `attrs` (keep your vertex attributes as `_NAME`), `extras`, `tangents` (write them), `colors` (keep vertex colours of textured parts), `merge_masks` (true: a node that mixes cut-out and opaque parts on one atlas ships one MASK material), `skin_per_mesh` (true: every skinned mesh gets its own skin over the same bones, named like the rig node; for an engine that wants one skin a mesh).

## Sheets
- Sizes are metres: the file's units divided by `export.scale` of the asset's class (found through its report), else of the project.
- `--view front,side,back,top,three-quarter,close` or `azimuth:elevation` (degrees, 0 = front, 90 = from +x): only those cameras, and clip strips from each.
- `--compare SHIPPED.glb` writes `name.compare.jpg`: both files a row each, one camera a column, the same light and ground; tris, bytes, size and texture sizes under each. Both are taken to use the same units.
- `--node NAME` draws only that node and what hangs below it. `--at X,Y,Z,SIZE` writes `name.close.jpg`: close-ups SIZE across around a point (z up and file units, as `k.load` gives them), with `--compare` both files. `--mode ao` shows occlusion alone. `--clip walk@0.4` poses the pictures (and `--compare`) at that second.
- A look is taken from the kiln.json of the file's project, else of the folder the command runs in.
- Texture assets show every map beside itself tiled 3 x 3 (known by the asset's report).

## Assets that read other assets
An asset that reads another's output (`k.load('build/shell.glb')`, `open`, `k.image_load`) is built after it when both are in the same run, and again when those bytes change. A circle is reported as `dependency cycle: a -> b -> a`. A file the other asset writes itself is known from its last build; on the first, an asset that does not find it is tried once more after all others. Name both scripts (or the whole script): an asset left out of the command is read as it lies on disk.

## Outputs of assets that are gone
kiln records what it wrote under `.kiln/made`. A `run` lists files whose asset was removed or renamed, whose script was deleted, or that their asset stopped making (say a LOD). A run looks only at what runs into its own output folder wrote, and prints a count and the first five. `--prune` removes only those, and keeps any that were changed since kiln wrote them.

## What differs from CPython
Sets iterate in insertion order (use `sorted(set(x))`); a generator dropped before its end does not run its `finally` (call `close()`); `__slots__` does not stop new attributes; `__get__` is not called for class attributes; array `ravel`/`flatten` take `order='C'` only.

## Scheduler and cache
Assets of one command run at the same time on one shared pool. Admission: an asset starts when its estimated peak fits in the memory budget (`limits.mem_mb`, default half of what is
free now); several kiln processes share the machine budget through a small lock directory. Cache key = hash of script source, imported modules (as the importer opened them), parameters, merged profile, input
files read, and the kiln build id; a script that names `environ` or `getenv` also takes the whole environment (prefer `-p`). The stored value is the
finished output files and the report. An input that changes while its asset is built leaves that build uncached.
A job is given up after `KILN_JOB_SECONDS` (600). It is cancelled first and stops at its next `k.*` call or pipeline step; a loop that reaches none keeps its thread and memory until the process ends (in `mcp`, restart the server).

## view contract
`Look` (JSON): background or sky gradient, environment intensity, `lights` (sun, hemisphere, point: colour, intensity, direction), fog (colour, exp2 density), absorption by distance per channel,
exposure, tone map, ground plane, caustics-like projected pattern. Neutral looks in core: `studio`, `day`, `overcast`, `dark`. A project adds its own.
Sheet for props: hero, back, close, top, LOD beside LOD0, atlas and normal thumbnails, scale reference; for clips: a film strip per clip. Labels say view, look, tris, KB.
