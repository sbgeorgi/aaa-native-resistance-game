# Araya: Tides of Resistance

A single-player 3D browser game. In a fictional Caribbean archipelago, an Indigenous island guardian and local defenders resist an invading fleet. The places, supernatural powers and designs are fictional, not a reconstruction of any one culture or historical event.

## Play

Run `npm ci` and `npm run dev`, then open the local URL in a WebGL 2 browser. `npm run build` creates a production build in `dist`. Serve the entire directory over HTTP, including its `art`, `models` and `world` folders. The game needs no service keys or external asset hosts.

Choose **New Game**. Face invaders and hold Tidecall, then release a charged Surge near a group. Secure Aroa, Maruva and Itana to win. The temples inland grant permanent vitality and range upgrades. Approach villagers, shrines and boats to see contextual actions. Swim or sail alongside a galleon to take the helm. You can fast travel to liberated villages on the map, or continue exploring after victory.

| Action | Keyboard / mouse |
| --- | --- |
| Move / sail / steer | W A S D |
| Look | Drag, click for mouse capture, or arrow keys |
| Sprint / jump | Shift / Space |
| Tidecall / Surge | Left mouse button or F / Q |
| Interact, board, disembark | E |
| Change perspective | V |
| Map / pause | M / Escape or P |

Touch controls appear on mobile. Turn on sound with the speaker button. Settings and campaign progress are saved in the current browser's local storage. No server or account is involved.

## Artwork

The runtime loads `public/models/araya.glb` with a shared texture atlas. Its character joints, ships, village structures and carved ruins are authored in `tools/mesh.py`, `tools/people.py` and `tools/harbor.py`. To regenerate this collection, use an isolated Python 3.11 environment with `bpy==4.3.0`, `blender-mcp==1.8.8` and `numpy==1.26.4`. From the project root, run `python tools/forge.py`. The script calls Blender MCP's `execute_blender_code` tool through its bundled add-on, using an in-process transport for headless Blender. This is optional; Blender is not needed at runtime.

The island terrain, vegetation, water, particles, character movement, and audio are generated at runtime. The illustrated title and source texture artwork use generated images, with a custom vector wordmark and ornaments. The game is a compact, stylized browser campaign rather than a commercial AAA production.