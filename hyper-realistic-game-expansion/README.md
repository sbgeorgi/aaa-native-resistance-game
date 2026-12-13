# Araya · Isles of Resistance

A single-player 3D adventure for the browser, built with Next.js App Router, Three.js, React, TypeScript, PostgreSQL and Drizzle ORM. It takes inspiration from the sailing, village defense and spirit powers of the [two games in the reference repository](https://github.com/sbgeorgi/aaa-native-resistance-game). This implementation has its own code, models, key art, materials, maps and campaign. The upstream games are not runtime dependencies.

## Play

Start a new game, go down the path and talk to Naira. Follow the gold marker to the shore. Each of the nine settled islands has two landing waves, a named captain, a village request and a spirit gate. The other eighteen islands hold lost cargo. Free a harbor to unlock fast travel. After the final encounter, the archipelago stays open.

| Action | Keyboard / mouse |
| --- | --- |
| Move / sail or paddle / steer | WASD |
| Look around | Drag or arrow keys |
| Run / full sail, jump | Shift, Space |
| Interact, board, take the helm, disembark | E |
| Attuned power, Sunburst | F (hold to repeat) or click, Q |
| Change spirit weapon | 1 / 2 / 3 or wheel |
| Eat / change perspective | G / V |
| Chart / journal / satchel | M / J / I or Tab |
| Controls / pause | H / Escape or P |

On a touchscreen, use the left stick and drag the landscape to look around. Push the stick beyond its ring to run. Tap the power name to cycle it; tap the minimap to bring up the chart. Sound starts muted. The title menu has audio and fullscreen controls. Settings persist locally.

The three spirit weapons are fictional: Tidecall, Sun disc and Stormsong. The first awakened gate unlocks Stormsong. Approach a village fire to rest until a chosen hour. The chest near the plaza is shared storage. Village markets accept barter. Use the journal to track requests, discoveries and field notes. The world map supports markers, zoom and pan.

## Run locally

Use Node.js 22 and a local PostgreSQL database. Set `DATABASE_URL` in `.env`, install with `npm ci`, apply the table with `npx drizzle-kit push`, then use `npm run dev`. For production use `npm run build` and the deployment runtime. A working copy includes the prebuilt artwork in `public/`; no image host, Blender daemon, paid service or service key is required to play.

`GET` and `PUT /api/journey` read and upsert a validated JSON snapshot keyed to a private, server-issued browser cookie. There is no public list or account system. A local browser backup is available if the server is unreachable; the newest valid save wins on startup. The same browser profile and origin are required to recover a journey. Starting over requires confirmation. The game saves on milestones, on an interval, on hiding the page and on Save & Quit.

## Rendering

- The first page does not start WebGL. Only launching the game loads the engine and scene.
- A deterministic relief function drives the island surfaces, vegetation, depth survey, chart and movement. The renderer samples the actual visible triangles for contact alignment. Terrain resolution, foliage batches, village mesh tiers, character proxies and shadows are distance- or preset-dependent.
- Time of day drives the sun, sky, water, night lighting and mist. The ocean shader combines a depth map, procedural swell, coastal foam and wake. GPU-instanced leaf patches move with the wind; characters and wildlife animate at named joints.
- **Balanced** uses adaptive resolution on accelerated WebGL 2. **Performance** favors high refresh rates, lower foliage density and projected shadows. **Cinematic** prioritizes detail, including a larger shadow map. Turning on Show frame rate reports real frames. The loop uses requestAnimationFrame and physics substeps. 160 FPS is a hardware-dependent target, not a guaranteed benchmark. A software GPU defaults to a lighter tier. Browsers without WebGL 2 can use the same simulation in a top-down chart projection.

## Artwork and regeneration

Generated image sources are in `art-source/`. `tools/textiles.py` packs the ground maps, mesh atlas, normals, vegetation cutouts, titles, portraits and item sprites. The headless Blender pipeline calls the registered Blender MCP `execute_blender_code` tool with its bundled add-on on the same thread as Blender. It does not start a network listener. The procedural sources in `tools/` define the character bodies, jewelry, village and port pieces, ships, animals, mythical creatures and distant character meshes.

Optional: in an isolated Python 3.11 environment install `bpy==4.3.0 blender-mcp==1.9.1 numpy==1.26.4 pillow scipy`. From the project root:

```sh
python tools/textiles.py
python tools/studio.py people
python tools/studio.py islands
python tools/studio.py wildlife
```

This is a fictional Caribbean setting circa 1510. The magical abilities, names, creatures, architecture mix and events are not a reconstruction of one historical people or belief system. Details like round thatched bohíos, rectangular gathering houses, cotton hammocks, conucos, yuca, shell ornamentation and canoe trade draw on [Smarthistory's introduction to Taíno art](https://smarthistory.org/introduction-taino-art/) and [Talking Taíno](https://www.uapress.ua.edu/9780817380762/talking-taino/).

## Checks

- `node tools/voyage.cjs` runs a deterministic simulation through the campaign, including all nine gates and ports, each cargo find, save validation and transactions. It repositions between scenarios rather than testing all sea routes.
- With Python Playwright and Chromium installed and the app running (`APP_URL` defaults to `http://localhost:3000`), run `python tools/check.py title flow` for the title, panels, WebGL conversation and resume. `python tools/interface.py` exercises the mobile UI, storage, gates, boarding, chart and database recovery using the chart renderer. `python tools/views.py town shore grove city night film` records fixed-location WebGL captures and scene counts in `previews/`.
- `npm run lint`, `npx next typegen`, `npm exec tsc -- --noEmit --pretty false`, `npm run build`.
