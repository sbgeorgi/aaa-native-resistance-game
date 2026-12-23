# Creature sources (0.18)

This folder holds the trimmed source models that the creature forge (`tools/forge-creatures.py`, helpers in `tools/forge/lib.py`) reads, and one `<id>.meta.json` sidecar per model. The game does not serve it: the shipped files are `public/creatures/<id>.glb`, `<id>-lod.glb` and `creatures.json`.

## Third-party inputs, all CC0 1.0

The lead checked the licences on the source pages on 2026-12-20. CC0 asks for no credit; we give it anyway.

| Model | Source | Licence | Reached us as |
|---|---|---|---|
| hog (Feral hog, Old Tusker) | Grab3D, "Wild Boar 3D model", rigged version: https://grab3d.com/models/animals/wild-boar/ | CC0 1.0, no login, no attribution | `ashback.glb` from an earlier enemy pass: 30,000 tris, 39 joints, clips death, idle, run, sniff, walk |
| jaguar | Grab3D, "Jaguar 3D model", rigged version: https://grab3d.com/models/animals/jaguar/ | CC0 1.0, no login, no attribution | `sunfang.glb` from the same pass: 45,183 tris, 45 joints, two added "Brow horn" meshes, clips idle, walk, run, pounce, lie-down |
| crocodile | Mint, "Crocodile": https://mint.gg/free-3d-models/crocodile | CC0 1.0, free for any use | `originals/crocodile.glb` from the same pass: 19,434 tris, JPEG textures, no skin |

CC0 1.0 deed: https://creativecommons.org/publicdomain/zero/1.0/

## What 0.18 changes

- **hog:** collapse-decimated to at most 19,000 / 4,800 tris with UVs kept; textures re-encoded as WebP (base and normal 1024, ORM 512; LOD 512); `sniff` dropped; every clip but `death` exported in place (root and hips held to frame 0 on the ground plane); Meshopt-compressed. No rebake.
- **jaguar:** the two brow-horn meshes deleted; a `Jaw` bone added and weighted to the lower jaw; decimated to 19,000 / 4,800 tris; WebP textures; `pounce` trimmed to its crouch-to-land span plus at most 0.2 s and renamed `attack`, with its forward travel and peak written to the sidecar; `lie-down` clamped at its end and renamed `death`; clips exported in place; Meshopt.
- **crocodile:** a new 23-bone rig (Hips, Spine, Chest, Neck, Head, Jaw, Tail1-5, four legs of three bones each) with heat weights and the lower jaw masked to `Jaw`; olive-grey back to pale belly as vertex colour over the cream texture; mouth held part open at rest; new idle, walk, run, attack, hit and death clips baked from IK; WebP textures; Meshopt.

## Made for Tideborn

- **alano** (war dog): a new metaball sculpt with its own rig and clips. No third-party input.
- **troop kit** (`public/models/troop-kit.glb`): Crossbow, Arquebus, Rodela, Montante, Drum, Quiver, Flask and Leash, modelled for this release. No third-party input.

The track that builds a model updates its line above if its work differs from this plan.
