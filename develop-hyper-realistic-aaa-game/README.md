# Tideborn: Sovereign Isles

A single-player, third-person WebGL2 adventure made for a browser. Start **New Journey** for Amana’s story. To explore without changing your campaign, open **World Atlas** at the title screen, select an island and choose **Explore** or **Enter chamber**. Expeditions give access to the equipment and powers; progress in this mode is temporary. In Sola, walk toward the port to encounter the patrol. Itana's Star Temple is a good starting point for a dungeon visit.

## Play

- Move with WASD. Drag the scene or use the arrow keys to look. Shift sprints, Space jumps, C dodges, Z crouches and V switches perspective. Hold G to dive. The touch layout provides a movement stick, drag camera and context buttons.
- E interacts. Look for the gold diamond and the context prompt. At a fire you can rest until an hour you choose. Visit a village chest to transfer items. Recipes, equipment and the Tide Path live in the inventory.
- In a canoe hold W for forward motion, A/D to turn, S to reverse and Shift for full sail. Pass through the glowing gates. E disembarks. While swimming away from a pier, use the vessel prompt to call your boat.
- Click to strike, hold to charge, right-click to guard. Switch equipment with 1–7 or the wheel. F, Q, T, R and X call the gifts as they are unlocked. H consumes food. See **Settings → Controls** for key remapping.
- Tab opens the journal, I the inventory, M the atlas and P or Esc the pause menu. Use the atlas or journal to track a destination. Conversations advance on Enter, E, Space or click. Decisions are confirmed on their final line.
- Use **Settings → Journey saves** to export or import JSON or explicitly store a server snapshot. The random recovery code grants access to the copy. Keep it private. No account or automatic cloud upload is required. Browser storage belongs to the current origin and device.

## Running

Install with `npm ci`. Run `npm run dev` to develop. The Next.js App Router frontend is client-rendered after its initial menu markup. WebGL 2 is needed to enter the world. Game saves and assets are local to the browser/session. The optional recovery service and health route require PostgreSQL (`DATABASE_URL`). With a running database run `npx drizzle-kit push` and use `npm run build` for production. The server does not simulate gameplay. Model, texture, atlas and type assets are local; the game makes no requests to a terrain or generative API at runtime.

## Development and checks

`src/game/world.ts` supplies the terrain field, `missions.ts` the 35-mission scenario and `journey.ts` the durable state. `simulation.ts` drives travel, interactions and story progress. The renderer, the combat system, sailing traffic, water shaders, biome effects and subterranean galleries have separate modules. Under load, the renderer uses smaller meshes, instance clipping, cached shadows and dynamic resolution. Quality can also be changed explicitly in settings. Full-quality foliage and shadows are best on a hardware-accelerated browser.

- `node tools/prologue.cjs` drives navigation, the race, swimming, spirit combat and the first boss using input actions and a fixed timestep. It does not load the WebGL scene or its static building colliders.
- `node tools/campaign.cjs` checks data progression, flag combinations, checkpoint serialization and endings. `node tools/route.cjs` runs both choice routes through simulation callbacks, accelerating travel between markers and combat. These are not real-time human playthroughs or proof of a particular playtime.
- `node tools/storage.cjs` covers legacy milestone import, corrupted saves and separation of temporary expeditions.
- After installing Chromium for Playwright, `node tools/interaction.cjs story`, `node tools/interaction.cjs menu` and `node tools/interaction.cjs roam` exercise the browser UI against `URL` (defaults to localhost:3000). `node tools/profile.cjs Balanced start` records WebGL draw counts. Browser checks write local review JPEGs.

## Sources and art workflow

This is an adaptation of the four [source iterations](https://github.com/sbgeorgi/aaa-native-resistance-game) at `361b674908b3f0ae420dba98fca877730890d334` and their `GAME_INSTRUCTIONS.md`. The shipped GLBs, craft materials, motion rig, sound, coastal vegetation, sky and sea programs come from the asset-complete version. The other builds informed navigation, terrain and watercourse functions, progression, sea encounters, storage, trading, exploration and spirit skills. The four-act story is condensed for this browser build. The gallery layouts share a kit, some scripted events are presented through dialogue, and the simulation uses game physics rather than a physically exact model. Promotional landscapes and dialogue portraits are illustrations, not screenshots.

Generated meshes and portraits are already packaged. To rebuild the new GLB kit, use a Python 3.11 environment with Blender's `bpy` 4.2.13 wheel, `blender-mcp` 1.9.1 and `mcp` 1.x. Run `python tools/blender_mcp_build.py tools/forge.py tools/guardian.py` from this directory. Repeat with `TIDEBORN_LOD=1` to write the lighter kit. `tools/forge.py tools/preview.py` is the optional architecture study; run the guardian export last. The bridge uses the registered Blender MCP tool locally on the main thread without exposing a control server. The runtime uses uncompressed glTF.

`tools/relief.py` samples local patches from [Mapzen Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), including SRTM/GMTED2010 from NASA/USGS. It needs NumPy and Pillow. Coordinates for eight areas are kept with the data. `node tools/cartography.cjs` renders the same relief used by the engine to the chart. Terrain is compressed into a fictional archipelago with original coastlines, village shelves, and fictional wild islands. It is not a geospatial reconstruction.

The game takes inspiration from the early 16th-century Caribbean and uses invented characters, spirits, and courts. It is not a depiction of actual religious practices. Taíno peoples, communities and descendants are alive today. See the [Smithsonian National Museum of the American Indian gallery guide](https://americanindian.si.edu/nk360/pdf/Taino-Gallery-Guide-English.pdf). Cultural review and human playtesting are recommended before a public release.
