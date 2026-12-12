# Tideborn: Isles of Resistance

A single-player 3D browser adventure built with React, TypeScript and Three.js. It is an original, fictional island campaign, not a reconstruction of a particular community or historical battle.

## Play

Use `npm install` and `npm run dev`. Open the game in a browser with WebGL 2. A hardware-accelerated browser is recommended. `npm run build` produces a deployable `dist/`; serve that whole directory, including `models/`, `textures/` and `art/`.

Start in Yara as Amana. Repel two landings on each of three islands. Follow the gold compass marker, or use the world map to set your own waypoint to a village, pier or ruin. The game saves one journey locally in this browser. You can continue exploring when all three villages are free.

| Control | On foot or in water | Aboard |
| --- | --- | --- |
| W A S D | Move relative to the view | W/S forward and reverse, A/D steer |
| Mouse drag or arrows | Look | Look around the ship |
| Shift | Run or swim faster | Full sail |
| Space | Jump | |
| F or click | Tide pulse; hold F to repeat | Tide pulse |
| Q | Sunburst and brief protection | Sunburst |
| E | Talk, eat, awaken a stone, board or seize a boat | Disembark |
| V | Toggle first person | |
| M | World map | World map |
| Esc or P | Pause | Pause |

On touch screens, drag the left stick to move or steer and drag the scene to look around. Use the wave, sun and arrow buttons for abilities and jumping. Tap a contextual prompt to interact.

Approach a vessel from a pier or swim up alongside it. A landing launch becomes pilotable after its crew reaches the beach. To dock, approach the shallows and disembark. To heal, visit a fruit stall. Climb the steps at each old sun court to increase maximum health. Combat uses fictional tide and sunlight abilities, with nearby defenders assisting.

## Art Pipeline

The checked-in runtime assets do not require Blender. The `tools/` directory contains the procedural mesh and texture sources. The 12 primary models are exported from Blender, with additional reduced-detail meshes for distant ships and low-resource devices. All model UVs reference a common material atlas (`public/textures/woven.jpg`) assigned at runtime in `src/game/assets.ts`.

To regenerate the art in an isolated Python 3.11 environment, install `bpy==4.2.13 blender-mcp==1.9.1 numpy==1.26.4 pillow scipy`, then run these commands from the project root:

```sh
python tools/textures.py
python tools/blender_mcp_build.py tools/mesh.py tools/actors.py
python tools/blender_mcp_build.py tools/mesh.py tools/vessels.py
python tools/blender_mcp_build.py tools/mesh.py tools/settlement.py
python tools/blender_mcp_build.py tools/mesh.py tools/lod.py
```

The Blender MCP build uses its registered `execute_blender_code` tool and bundled add-on in-process, rather than a persistent Blender GUI or a listening network server. Rendering, procedural landscaping, animation, collisions and encounters run locally in `src/game/`.

## Browser Checks

These optional checks use Playwright with Chromium. With `playwright` available to Node, start the dev server on `localhost:5173`. Run `node tools/screens.cjs flow` for menu, controls and saved-game checks, or `node tools/scout.cjs` for a fixed-step campaign check. The latter uses the actual game simulation and steering controls, with repositioning between individual test scenarios. Visual captures are written to `previews/`.