# Tideborn: Sovereign Isles

A playable, full-stack historical-fantasy browser game, adapted from the four [Araya / Tideborn iterations](https://github.com/sbgeorgi/aaa-native-resistance-game). The cinematic campaign hub and the real-time 3D game are deliberately separate. **Menu key art is not an in-engine screenshot.**

## Play

Choose **Enter world** for the live Three.js archipelago. Use the **World atlas** to chart a course, **Journal** to track objectives and claim rewards, and **Armory & cache** to equip gear or transfer supplies. **Temple depths** opens a self-contained archaeological expedition, also accessible from Itana’s court. It needs no account or external API keys.

- **WASD** move / steer; **Shift** sprint / full sail; **Space** jump; drag or arrow keys look.
- **E** talk, gather, board, commune, salvage, or inspect. **1–3** equip bow, charm, or club.
- **F / click** attack; **R** evade; **Q** Sunburst; **V** change perspective.
- **M / J / I** open atlas, journal, or inventory. **Esc / P** pause. **?** controls.
- Touch controls include a movement stick and action buttons. Audio is opt-in. The application respects reduced-motion preferences for interface transitions.

## What is playable

- A **2.4 km by 2.4 km sailing area**, with eight inhabited regions, eighteen explorable wild islands, and twelve skerries. Wild-island collision and surface meshes use the same sampled triangle grid. All eighteen salvage caches have one-time rewards.
- Aroa, Cayama, Itabo, Guaní, Maruva, Itana, Ceniza, and Sola have settlements, named keepers, markets, boats, sun courts, and two enemy landing waves each. The combined settlements contain 94 homes and 64 campaign foes. Defensive allies fight alongside Amana.
- Canoe, launch, and caravel handling; hull clearance, shore grounding, inertia, and wave-based heave, pitch, and roll. Shared wave sampling connects hulls, swimmers, and the sea surface.
- Distinct weapon animations and timing, ballistic bow arcs, terrain contacts, evasion windows, impact reactions, and recoverable defeat. This is a tuned game simulation, not a certified realism model.
- **12 quest lines**, including First Catch’s four-gate canoe race, Red Sails at Dawn, the Quiet Storm, flotilla salvage, and the Star Vault. Quest rewards cannot be collected twice.
- Branching keeper conversations, Ibarra’s parley, and an ending conditioned on the eight freed harbors, the vault memory, Ceniza’s sun court, and the parley decision. Sparing Ibarra changes the final conflict and ending text.
- An independently modeled **three-chamber 3D temple expedition**, with torchlight, Karst ceiling formations, inscriptions, a pressure-floor choice, a three-seal puzzle, recoverable trap damage, and a persistent narrative decision. Drag to look and use WASD to explore within each chamber. An illustrated version preserves the puzzle on browsers without WebGL 2.
- Sea turtles, seabirds, the Reef Guardian, the Mist Heron, and the Laughing Ray. The spirits are fictional.
- Shared camp storage, consumables, swappable equipment, a three-node Tide Path upgrade system, and local plus PostgreSQL save restoration.

This release is a playable campaign adaptation. It does **not** claim to implement the source brief’s entire 35-mission, 15-hour production or a commercial GTA-scale world.

## Rendering and Blender work

Original GLB assets and surface textures come from the repository’s `hyper-realistic-aaa-game-expansion` edition. This build adapts its actor rigs, simulation, sailing, settlement batching, and wildlife. Araya’s terrain-conforming cascade technique is adapted to the expanded height fields; the database-backed cache and journey concepts are integrated in the new Next.js interface.

The new Star Vault was generated locally with **Blender 4.2.13 LTS and blender-mcp 1.9.1** using the upstream in-process bridge. No public Blender control server was opened.

1. Silhouette pass: 2,816 vertices, first architectural blockout and compact mesh.
2. Detail pass: 13,536 vertices, beveled stonework, glyph friezes, medallion, and roots.
3. Material / environment pass: 16,340 vertices, limestone relief texture, meter-scale projected UVs, cave ceiling, fallen blocks, and stalactites. The shipped final GLB is approximately 2.66 MB.

`tools/star-vault.py` and `tools/blender_mcp_build.py` reproduce the model with a Python 3.11 environment containing `bpy==4.2.13`, `blender-mcp==1.9.1`, and `numpy==1.26.4`. Run the bridge with `VAULT_PASS=silhouette` or `VAULT_PASS=finish`. Blender is not needed to play or build the app.

Gameplay uses physically based materials, an environment-lit character pass, filmic tonemapping, dynamic sunlight shadows, distance culling, instanced vegetation, and adaptive resolution. Hardware performance varies. No commercial-quality, measured framerate, or playtime claim is made.

## Geographic and cultural framing

The fictional island layout is not a literal historical map. Its interior elevation fields are derived from actual Central American terrain samples from **Stann Creek, Cockscomb Basin, the Maya Mountains, Coiba, Lake Izabal, Alta Verapaz, Concepción, and the Talamanca foothills**. `src/game/relief.json` records each sample's coordinates, source Terrarium tile URL, and 33×33 height field. Shorelines, settlements, and travel distances are authored for play.

Elevation source: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), derived from open global elevation sources. The seven-kilometer-scale source patches are compressed into local island relief and are not survey-grade reconstructions.

Amana, Araya, the Sovereign Isles, and their story are fictional. The field guide distinguishes Caribbean cultural context from invented spiritual and architectural elements. Historical reading: [Smithsonian NMAI — Taíno: Native Heritage and Identity in the Caribbean](https://americanindian.si.edu/nk360/pdf/Taino-Gallery-Guide-English.pdf).

## Application and data

Next.js App Router, React, TypeScript, Three.js, PostgreSQL, and Drizzle ORM. Set `DATABASE_URL`, install dependencies, and apply `npx drizzle-kit push` after PostgreSQL is available. `npm run dev` starts development.

`GET /api/health` verifies PostgreSQL. `GET /api/expedition` and `POST /api/expedition` restore and checkpoint an anonymous journey. Saves are bound to a random, HttpOnly, same-site session cookie. Payload validation, a size limit, same-origin mutation checks, and revision guards protect save integrity. Browser storage remains usable when the database is unavailable. There are no public debug endpoints or cross-player save listings.

## Verification

- `npx next typegen`
- `npm exec tsc -- --noEmit --pretty false`
- `npm run build`
- With the preview running: `node tools/verify-campaign.mjs`, `node tools/verify-world.mjs`, and `node tools/verify-simulation.mjs`.

Set `TIDE_URL` to target another preview. Tests run in isolated browser contexts, exercise real UI and database recovery, and save reports under `checks/`. The simulation test repositions between independent scenarios; it is not a timed human playthrough. The test harness is injected by Playwright and is not bundled into the application.
