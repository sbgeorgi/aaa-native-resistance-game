# Tideborn: Sovereign Isles — Living World playtest

The homepage launches sixteen isolated scenarios across sailing, tactics, movement and ecology. **Campaign** opens the existing 35-mission game. Playtests are temporary, cannot replace the campaign save, and use the same simulation as the campaign. A player can explicitly record an anonymous field report from the pause menu. Journey snapshots remain opt-in.

## Solid Ground (0.32)

What you see is what stops you, for everybody in the world.

- **Shapes** (`src/game/solids.ts`): built things carry the parts they are drawn with (`shapes.ts`, `shapes-wild.ts`), stones and logs a small grid of heights made from their model (`moulds.ts` by `tools/mould-bake.cjs`, `wood-forms.ts` by `tools/trunks-check.cjs`). A new model needs its shape there; `tools/shape-fit.cjs` compares the two.
- **One rule for all**: the hero, foes (`combat.ts`: `seek`, `follow`), villagers, animals, birds, the camera (`lens.ts`) and hulls (`water/hull.ts`) read the same shapes.
- **Ground**: steps, stairs and slopes are walked at the height of the feet; from about 50 degrees on she has to climb.
- **Phones** load the full huts and stall, so that picture and wall agree (about 1.4 MB more).
- **Known**: huts stay closed. On some islands a body can still end a few centimetres inside a rock, a few foes in a boulder field do not find the way out, and the upper braces of the watchtower let a jumping head through. Rarely, a great ship called in right beside rocks is stuck there (leave it and call it from another spot), and a villager walks on the spot for some seconds.

## Open Water (0.31)

- **The sea**: races have start posts, gusts you can read, a ghost of your best run and a cup against great ships (`src/game/water/`). Fish show their size as shadows, tow, leap and cut the line on coral. Dives follow a guide line, with medals. In a ship fight you ram, grapple and change shot; hunts come in three grades. All of it is saved in `j.sea`; older saves load as they are.
- **Fights on land**: Focus, target switching, plates and rings that show the next blow. Practice trials end in a rank and a personal best, in Story, Normal or Hard (`src/lib/trials.ts`, `trial-results.ts`).
- **Up to 4K**: the governor picks the drawn size (on Balanced a 1080p screen is drawn whole, and smaller only while the machine cannot keep up), `upscale.ts` brings it to the screen. Settings, Resolution overrides it. Menus grow with the screen.
- **Phones** play turned sideways by default; upright still works. The choice is asked once and is in Settings.
- **Speed**: villages in fewer draws, one walk over the scene per frame, the mirror only when the sea shows, ground grids in workers.
- **Live page**: `tools/pages/build.sh`, steps in `AGENTS.md`.

## Light and Tide (0.30)

The world is redrawn, and the sea is a place to play. Thirteen visual runs and five water runs of the game were reviewed on film; the best ideas of each are in here.

- **Light and ground**: photographed skies (`sky-photo.ts`), scanned ground for sand, soil, grass, rock and coral (`land-scans.ts`, `terrain.ts`), haze and sun shafts (`air-pass.ts`), soft contact shadows (`soft-shadow.ts`), standing flames (`flame.ts`), meadows (`grass-field.ts`), and a sea with clear shallows, foam and a breaking line (`sea.ts`).
- **Villages, temples and people**: carved and woven props (`props-village.ts`), temple roads and courts with moss in the joints, and skin, hair, cloth, fur and hide (`materials.ts`, `actors.ts`). The art styles of 0.29 work on all of it.
- **Water** (`src/game/water`, screens in `src/ui/water`): `waters.ts` is the hub, `s.water`. A board at every harbour starts races (`regatta.ts`), swims and dives, the deep line (`line.ts`), fishing asks (`angling.ts`, `species.ts`), corsair hunts (`gunnery.ts`) and side quests (`jobs.ts`). Five crafts grow with use (`skills.ts`). Progress is one optional field of the save, `sea`; older saves load as they are.
- **Check it**: `node tools/water-check.cjs` plays every activity with a bot, without a picture.
- **Models**: `public/water`, built with kiln (`fish.py`, `water-gear.py`). Sources: `public/textures/CREDITS.md`, `public/water/CREDITS.md`.

## Living Bodies (0.29)

Everything that moves is posed by the game itself now, with weight, footing and falls, and each part of the story has its own art style.

- **Moves**: slides, long jumps, wall kicks, somersaults, dives and break-falls cut into each other; landing well keeps your speed. On touch, push the stick past its rim to sprint.
- **Combat**: front kick (`O` or the middle mouse button), knock-downs, wall slams and ragdoll falls; every foe's blow has its own wind-up. Code: `src/game/physics.ts`, `actor.ts`, `moves.ts`, `rig.ts`.
- **Animals**: coati troops, tapirs, basking iguanas, crabs, macaws and sandpipers that flee, forage and flock (`wildlife.ts`, `quadruped.ts`, `creature-rig.ts`, `flock.ts`), and dolphins that ride your bow (`dolphins.ts`, `dolphin-pod.ts`). Their models: `public/fauna`.
- **Villagers**: jobs, daily rounds, their own faces and clothes, and reactions to you, to danger and to a win (`villagers.ts`, `folk-looks.ts`, `village-props.ts`).
- **Art styles**: Painted, Oil brush, Storm print and Gilded ink unlock with the first four acts and change with the story; Settings switches back to any that is open, or to Natural (`look.ts`). A new model without a skeleton that moves through the world must go through `moving()`, or the style's marks swim over it.

## Depths (0.28)

The eight temples are dungeons now, each built from a seed: twelve to fourteen rooms, bends, stairs, chasm bridges, gates, secret rooms and a warden hall, with its own stone, light, traps, rite and guardian.

- **A descent**: the temple door opens the Threshold card. Choose a depth (one past your best, at most 9) and omens, which add danger for a richer hoard. Win two seals (a champion in the sealed hall, the temple's rite), beat the warden, open the chest, then go deeper or surface with the hoard. Falling costs part of it. Story visits skip the card and keep the gates open.
- **Rites**: mirrors, a sluice, a loom, echoing stones, a star floor, chain arcs, hearths and anchors. Each one has its state in the room, not in a menu.
- **Code**: `src/game/dungeon-plan.ts` and `dungeon.ts` (plan, walls, sight, paths), `src/game/delve/` (rules, director, traps, rites, wardens; `view.ts` is all that the renderer and the interface may read), `src/game/depths/` (materials, baked light, props, effects), `src/ui/delve/` (Threshold, tracker, chart, summary).
- **Outdoors**: scanned rock and dead wood, storm rifts, and a built approach with a place name before every temple.
- **Assets**: `public/depths/` and `public/props/scan/`, packed by `tools/pack-depths.py`; sources and licences are in the `CREDITS` file of each folder.

## The open world (0.26)

One game: **Campaign**. One hero and one save walk one open world; the story is quests inside it, and nothing has to be picked from a list of modes.

- **Always something near**: about 90 roaming packs on each main island (swarms, ordinary packs, champions, leaders, a roaming unique, a lair), breakables, chests, hidden stashes, locked and cursed chests, buried hoards, springs, events every two to three minutes and three running contracts. `node tools/playtest-bot.cjs --mode explore --sites 0,1 --seeds 3 --jobs 3` plays the real simulation and fails when a target is missed.
- **Under the sea** (`deep.ts`, `deep-sites.ts`, `deep-view.ts`): press G to dive. Reefs, grass mazes, grottoes, wrecks, drowned courts and plazas, blue holes and whale falls hold oysters, giant clams, chests, strongboxes, conch puzzles, air vents, keepers and quests.
- **Keys 1-4** (`satchel.ts`): charms and supplies that run out; assign them in the pack. 5 or the wheel swaps weapons. **Tab** opens and closes the map.
- **Models**: `tools/forge/` builds the sea kit, props and sea creatures in Blender (since 0.28 edit them with kiln, below); contact sheets are in `assets/deep-source/`.

## 3D models: kiln

`tools/kiln` is our own asset builder, one file without dependencies, and it replaces Blender for new and changed models. On a new computer:

```
git clone https://github.com/sbgeorgi/aaa-native-resistance-game.git
cd aaa-native-resistance-game/tools/kiln/examples/tideborn
export PATH="$(cd ../.. && pwd)/bin:$PATH"        # Git Bash on Windows x64
kiln run chests.py corals.py shark.py --sheet     # finished files in tools/kiln/out/tideborn, pictures in its reports folder
```

Which script makes which file, and how to install it in the game: `tools/kiln/examples/tideborn/README.md`. The tool itself, other games and other systems: `tools/kiln/README.md`.

## Test in parallel on a new computer

Windows x64, Node 22 and Chrome; no database. In PowerShell:

```
git clone https://github.com/sbgeorgi/aaa-native-resistance-game.git
cd aaa-native-resistance-game
npm install
$env:NEXT_PUBLIC_TIDE_HOST='1'; npm run build     # again after code changes; or skip it: tide.exe down, then tide.exe up --dev
.\tools\tide\tide.exe up
```

Then every agent opens its own slot, all at the same time: `AGENTS.md`, "Parallel Testing". Slots and browsers follow free memory, kiln builds run alongside.

## Run locally

Use Node 22, PostgreSQL, `npm install`, and the supplied `DATABASE_URL`. Apply the tables with `npx drizzle-kit push`, then `npm run dev`. `/api/health` checks PostgreSQL. The game uses WebGL 2; the trial pause menu and renderer error screen also provide a playable Canvas 2D chart. Use a hardware-accelerated browser for the Cinematic setting. The hub artwork is concept art, not an in-engine screenshot.

## Source integration

- Based on `develop-hyper-realistic-aaa-game/` (`d22c643`) at [the supplied source repository](https://github.com/sbgeorgi/aaa-native-resistance-game). Campaign events, dialogue, objectives, and endings are unchanged. `GAME_INSTRUCTIONS.md` is retained for reference.
- Archives at `361b674` restored the shipped Amana, caravel, fauna, villages, equipment, and surface textures. This build rebuilds the Sovereign kit with its original Blender sources, refits the character joints and sail cloth, and uses terrain-derived charts.
- The sibling build’s shared hydrology and four-probe approach informed hull attitude. The earlier Araya iteration’s tactical chart and native botany informed the fallback and procedural vegetation design. The existing consolidated campaign contains the earlier versions’ campaign, atlas, sea traffic, powers, and exploration systems.
- All physics are game models: the wind polar is intentionally forgiving, collisions are approximate, and the browser animation is procedural rather than motion capture. The preview is not a claim of AAA production fidelity or a geospatial reconstruction.

## Blender pipeline

`tools/flora-species.tsv` defines 60 plants from Mesoamerican-region habitat references; 5 deterministically seeded growth variants each produce **300 high-detail GLBs** and corresponding compact world meshes. Height, leaf topology, branch structure, color, prop roots, palms, ferns, flowers, and epiphytes vary by morphology and seed. These models are interpretive game assets rather than specimens for botanical identification.

From this directory use `blender -b --factory-startup -t 4 --python-exit-code 1 --python tools/forge-flora.py -- --render`, or run `python tools/forge-flora.py --render` with the Blender 4.2 `bpy` wheel. `--render-only` outputs the four catalog plates without touching GLBs. Output: `public/flora/catalog.json`, high-detail `specimens/`, 4 biome `pack-*.glb` files, and Blender-rendered `plates/`. The runtime decodes and scatters habitat packs along validated foliage locations, instancing low-detail meshes with deterministic scaling and gusts. The hub inspector loads each full-detail specimen and can download the GLB.

Optionally run `tools/pack-flora.mjs` in a Node asset-tool workspace with `@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions`, and `meshoptimizer` installed. Pass the absolute `public/flora` path if the tool is run outside the project. The checked-in assets have Meshopt compression; the runtime also accepts uncompressed generator output. Regenerate the campaign chart with `node tools/cartography.cjs`.

## Combat controls (0.12.0)

- Zones: `U` top, `J` left, `K` right, `N` low, `B` thrust. The zone you pick is the zone you strike and, while guarding, the zone you cover.
- Mouse aim: move the mouse toward a side (a quick flick, no button needed); the dominant axis sets the aim zone. RMB drag also aims while guarding. LMB drag still turns the camera.
- Guard: RMB covers the aimed zone. A matching guard blocks fully (perfect within the parry window), an adjacent guard blocks at half, and a mismatched guard takes full damage (Story blocks it at half).
- Combos: three light strikes in different zones within 1.15 s can finish a named combo (Tidecutter, Reef Hook, Ebb and Flow, Serpent, Sun Crown, Iron Break, Heron Pierce). Combos ignore the 0-3 counter multipliers.
- Takedown: a light strike on a staggered foe within 2.6 m deals 2.2x damage.
- Feint: a guard press during the first 60% of a non-heavy windup cancels it for 5 stamina.
- Whiff punish: a melee swing that hits nothing lets nearby foes swing sooner.
- Master Strike: the first strike after a perfect parry (riposte) ignores foe guards.

## Itemization and progression (0.17.0)

- **Levels**: cap 60. L1-29 keep the live curve (`120 + 95(L-1)`, 4,500 XP to L10); L30+ grow 4% a level (203,294 XP to L60). Mission XP is the live value x `MISSION_XP_MULT` (5); kills pay `killXp(AL)` (foot `max(30, 6(AL+2))`, boat x11, boss x14), cut to 0.5x / 0.1x when the player is 4-6 / 7+ levels above the area. A full campaign ends at L26 (measured; see checks).
- **Area levels and Tide tiers**: each story mission has an area level (AL 1-25, `MISSION_TABLE` in `progression.ts`); foes scale with AL, and AL 1 keeps the live stats (Macana strike 42 at L1). Finishing 4-6 opens the Tide ladder: Calm (AL 1), Rising (26), Storm (41), Abyssal (56), each unlocked by beating the previous tier's trial boss; expedition AL = tier base + 2 x site + depth, capped at 70. Expeditions copy the campaign level and gear.
- **Slots**: weapon, offhand, helm, chest, gloves, boots, amulet and two rings (34 bases). The weapon slot is the school: equipping a weapon item changes the school, and a weapon or base below its required level cannot be equipped.
- **Rarities**: normal, magic (1-2 affixes), rare (4-6), set, unique and ancestral (ilvl 60+, always one Greater affix). Foot foes drop 32% of the time, elites 78%, bosses always (rare or better). Item level = AL (+2 elite, +3 boss), capped at 73. Magic find (cap 60) raises set, unique and ancestral odds only.
- **Affix tiers**: 20 families (prefix/suffix), tiers 1-7 gated at ilvl 1/6/12/20/30/42/56, top tiers weighted 2^t; tier 8 (Greater) for ancestral only. Every stat has one consumer in combat, simulation or journey.
- **Uniques and sets**: 14 uniques, each with fixed modifiers and one hook at a named call site (parry, riposte, rear strike, sunburst, storm, block, slip, sailing, XP/gold, shockwave, kill pulse, life on kill, feint, tide path). 4 three-piece sets with 2- and 3-piece bonuses.
- **Crafting**: orbs (transmute, augment, alchemy, regal, exalt, chaos, annul, scour, ancestral) and the sigil reroll (1 sigil shard + 1 tidestone, keeps the better value) in the Equipment tab; salvage returns tidestones (1/2/5/12/14/30 by rarity); locked items cannot be salvaged or annulled. Pity forces a unique after 300 elite-or-better kills without one.
- **Saves**: schema v4 (`tideborn:sovereign:journey:4`) adds equipped gear, a 60-item stash, pity and Tide state. A v3 save migrates on load (weapon becomes a normal weapon item); unknown items go to `quarantinedItems` instead of being dropped, and unparseable v4 JSON is copied to a `:quarantine:` key. Ground drops are session only.

## Inventory and armory (0.19.0)

- **Character screen** (`src/ui/armory/`, opens with `I`): headline Attack Power, Armor and Life; four attributes with points to spend; ten slots around the hero (helm, chest, gloves, legs, boots and weapon on the left, amulet, two rings and offhand on the right); a bag with Gear, Socketables, Supplies and Materials tabs, slot filters, sort by rarity, junk marking with bulk salvage, lock, and drag and drop both ways. The hero wears what is equipped and previews a hovered piece. Storage gains a 120-slot gear vault.
- **Attributes**: Might (armor, poise damage), Grace (critical chance, parry window), Lore (spirit, tide skill damage) and Resolve (life, healing); each weapon school also takes 0.08% damage per point of its own attribute (`ATTR_RULES`, `SCHOOL_ATTR` in `items/stats.ts`). Armor now reduces hits.
- **Content**: 147 bases over ten slots (legs are new), 79 affix families, 57 uniques, 10 sets, 54 legendary aspects, 35 gems (7 kinds x 5 grades), 16 rites and 16 invocations (glyph words), 18 temper manuals and 12 masterwork ranks. Rarities: normal, magic, rare, legendary, unique, set, ancestral.
- **Stats**: 37 stat keys. A modifier may be conditional (`StatMod.when`, for example "at full stamina" or "from behind") and an item may carry a proc (16 events, 14 effects in `items/procs.ts`); combat reads all of them.
- **Crafting bench**: add sockets and set gems (a gem's effect depends on weapon, armour or jewellery; 3 of a kind and grade combine into the next grade); extract an aspect into the codex (destroys the item) and imprint it on another piece; temper from learned manuals (at most 2 tempers from different categories, 5 charges an item); masterwork up to rank 12. Orbs from 0.17 still apply from the item strip.
- **Drops**: kills also drop gems, glyphs, manuals and materials (`items/loot.ts`), so a seeded drop sequence differs from 0.18.
- **Not retuned**: armour, attributes and the new affixes are a net player buff; foe stats are the 0.18 values.

## Enemies (0.18.0)

- **Roster** (`src/game/bestiary.ts`): six Castilian troop types with period kit (ballestero crossbow, espingardero matchlock with a 5 s reload, rodelero sword and buckler with the best guard, montantero two-hander elite with a heavy every 3rd swing, perrero dog handler, atambor drummer) and five creatures: alano war dog, feral hog, Old Tusker (elite, every 2nd charge heavy), American crocodile (elite, lurks until you are within 6 m) and the Tierra Firme jaguar (elite, Lab only, a mainland species). Handlers speed their dogs and drummers speed every ally within 20 m while they live. Creatures dash at the end of their tell: dodge, sidestep or parry the lunge; a missed hog charge skids into a stun. Every 0.17 drop and AL rule holds.
- **Where to meet them**: Lab **05 Bestiary** (The Dog Pack, The Escuadra, The Sounder, Tierra Firme Jaguar, The Shore Crocodile), and patrols on the eight islands (one inland squad per island: dog pack, sounder or escuadra, the escuadra mayor from the Rising tier; a crocodile where the shore allows) that start a fight when you come within 14 m, once per run. They never appear in story missions, camps or watches.
- **Assets**: four skinned, Meshopt-compressed creature models in `public/creatures/` (each with a `-lod` file for compact mode and a `creatures.json` sidecar), loaded on first use and never at boot; the troop kit is `public/models/troop-kit.glb`. Forges in `tools/forge/`, packer `tools/pack-creatures.mjs`. The packer loads its packages from `C:/HELLOWORLD/.tideborn-asset-tools/` (its own package.json; run `npm install` there only, never in the game repo), or from the folder named by the `TIDEBORN_ASSET_TOOLS` environment variable.
- **Creature sources (CC0 1.0)**: Grab3D wild boar and jaguar, Mint crocodile; see `assets/creature-source/CREDITS.md`. The alano and the troop kit are original Blender builds.

## Living isles (0.20.0)

- **Forest sight lines**: the flat tree plates that filled the woods now fade out within 30 m of the camera once the flora pack has loaded, and about 750 real trees per island stand in their place (8.5 m apart, 12.5 m on phones), scaled so their leaves start 4.4 m up, above the hero and the camera. Trunks carry bark, stop the hero and fade only at the lens; banana and understory leaves fade within 6.5 m and 5.5 m. If the flora pack fails to load, the plates stay as they were. Measured in forest views: 18 to 22% more triangles, 4 more draw calls.
- **Wild sites** (`src/game/wilds.ts`): Each of the eight main islands holds 28 sites on its flattest ground, off the village, the roads, the temple, the outposts and the story's spots: 4 hamlets (rest and heal; guava and bread on the first visit), 2 strongholds (an Escuadra mayor), 3 camps (an Escuadra, then a dog pack), 3 caches (two feral hogs guard each), 5 groves (forage, and a blessing), 5 hunts (a Sounder) and 6 patrol trails. A beaten site pays boss-kill XP, guanín and drop rolls on top of the kills and is ready again after 2 to 5 minutes. Sites within 90 m show as dots on the round map (gold for a hamlet, green for a grove, red for a fight, dim until ready again), and a note names each one when it is first found.
- **Site scenery** (`src/game/wild-scenery.ts`, `public/models/frontier-kit.glb`): every site is a clearing with its own props, 1,040 across the isles: a palisade ring with a gate, a watchtower, tents, a falconet and a cage; tents round a fire; bohios with a conuco and a fish rack; a strongbox behind stakes; a cairn in a planted plot; a den. The kit has no UVs, so `grain()` in `materials.ts` lays the game's bark, rock and weave textures over its flat colours from three sides. If the kit fails to load, the sites keep their huts and fires.
- **Cairn blessing**: foraging a grove lends one of four blessings for 150 s (`BOONS` in `wilds.ts`): +25% damage, +15% damage reduction, +60% magic find, or +10% move and attack speed. It outlasts a fight's reset and a note tells when it fades.
- **Wildlife**: 14 forest animals (were 5), 20 shore crabs (were 9) per island, and a school of 80 reef fish (was 48); phones get 6, 8 and 28.

## Surface detail (0.21.0)

No new texture files and no added download: the three layers below reuse the photos the game already loads, and each lays a photo's light and dark over a colour against the photo's own average (its smallest mip), so it adds detail and never tints. Phones (compact mode) skip all three. Draw calls are unchanged (beach 532 before, 534 after; meadow 132 both).

- **Ground** (`src/game/terrain.ts`): within 24 m of the camera (whole inside 6 m) sand, grass and rock gain a second, finer layer in colour and relief (photo tiles of 1 m on sand, 0.7 m on grass and 1.9 m on rock). Ripples fade to 30% on the wet strand and thin out in drifts, so a beach is not combed from end to end.
- **Leaves** (`src/game/flora-runtime.ts`): the forest trees' leaf cards carry no UVs and were one flat green each; the grass photo is laid on from three sides in the tree's own space, which breaks a card into leaf-sized light and dark.
- **Worn gear** (`src/game/gear-visual.ts`): the main surface of every armour piece and shield takes the same treatment in the piece's own space, per weight: plate from the rock photo (hammered metal), cloth from the weave, hide from the rock photo at a larger scale. It shows on the hero in the world and in the inventory.
- **Not taken from the three texture runs** (all cut from 0.16.0, each viewed in the running game): run 1's 2048 px court stone (paler floor, gold inlay washed out, 4.8 MB against 0.7 MB), its rock and bark set (no visible gain, 3.8 MB against 1.1 MB), its sand, grass, limestone and sea maps and its generated cloth, hair and metal maps; run 2's reef wiring (the reef has no UVs) and three-sided rock roughness (no visible gain); run 3's five re-textured models (generated maps, +17 MB). Re-cut relief maps from this pass were dropped too: no visible change on sand, softer boulders.

## Interface sweep (0.22.0)

Measured before and after on 59 screens (title, campaign HUD and panels, inventory and forge, storage, market, atlas, the lab pages and the lab duel) at seven sizes: 390x844, 667x375, 844x390, 768x1024 and 1024x768 with touch, 1280x720 and 1280x540 with a mouse (413 states each time, counted by an in-page script, then the changed screens viewed at every size). Nothing was removed, and the game view keeps its share: the campaign HUD covers 6 to 18% of the screen at each size, as before.

- **Text**: nothing reads under 12 px (12,284 places of 148 kinds before, 56 after: the chart's sea names, which are map lettering that grows with the zoom). Clipped text 760 to 0. Low-contrast text 607 to 77; what is left is the sea names and the title's gradient lettering and gold ribbon, which the counter cannot judge against a picture.
- **Touch**: on a coarse pointer (by pointer type, not screen width) controls are at least 44 px: 2,441 short targets before, 230 in the re-measure: 224 are the atlas island markers, kept at 24 px because 44 px made neighbours overlap and the chart zooms to 3.6x, and 6 were the atlas tide-rank button, sized to 44 px afterwards. Controls under 24 px: 498 to 6 (that same button).
- **Keyboard and screen readers**: every control shows a focus mark (35 without before) and has a word for a name (14 had a symbol only). Every dialog is named and modal, takes focus when it opens and gives it back to what opened it (`src/ui/useModalFocus.ts`): 14 unnamed or non-modal and 273 with focus left behind them, now 0. The inventory behind an open bench, sheet or inspect card is inert.
- **Layout**: panel tabs scroll on one row instead of squeezing; the purse takes its own line under 520 px; the inventory lays out in two columns on short landscape screens; the gear vault fits as many 44 px columns as a touch tablet allows (the re-measure found 38 overlapping tiles at 1024x768 with 8 fixed columns; 0 after the fix, measured again at that size); the title menu's longest row ends inside a 390 px screen; the lab duel hides the combat star's warning while a foe's own label shows the same words.
- **Left as it is**: the 24 px island markers and the sea names above; on phones a few island markers still touch each other or sit under the 44 px zoom buttons at the atlas's default zoom (11 overlaps counted); lab page content behind an open lab dialog counts as off-screen (28, 32 before); 1920 px wide screens and real touch devices were not measured.

## Living water (0.23.0)

Ported from the water run (`refine-water-mechanics-and-assets`); each piece was viewed in the running game on the GPU runner, by day, dusk, night and storm.

- **Mirrored sea** (`src/game/sea.ts`): hulls, islands and sky lie mirrored on the water, bent into bands by four drifting layers of one ripple map (`public/textures/flow.jpg`, the three.js example water normal map, MIT). It is built inside the game's own sea shader, which keeps foam, wakes, caustics, depth colour, night, sunset and storm. Cost on an RTX 4060 at 1280x720: the mirror pass is 35 draw calls at sea and 99 beside the hamlet (0.7 and 2.3 ms of CPU), redrawn every second frame. Off on phones, on Performance quality, under water and in caves. +249 KB, desktop only.
- **Broadsides** (`src/game/combat.ts`, `src/game/marine.ts`): a bank fires six guns from stern to bow, 55 ms apart, each with a flash, a ball and powder smoke that hangs and drifts downwind. Misses throw a column of water; hits raise dust on the hull. Damage, reload and the shot count are unchanged.
- **Spray and wakes**: bow spray and stern mist follow the hull's heading (they used to follow the camera's); splash columns rise from wave troughs too; rival boats and paddled canoes leave wakes (three other hulls, 32 trail points on desktop).
- **Both ship models** (`src/game/assets.ts`, `src/game/actors.ts`): your own fleet sails the run's refit: a caravel with linen sails bent to their yards, standing rigging and twelve separate guns that each kick .45 m inboard as they fire, and a lateen rig on the canoe and the launch. Rivals, traffic, expedition ships and phones keep the original models. Sails belly with the wind, furl to the yard when moored and tear in long rips below 65% hull; hulls take a wet sheen above the waterline. +3.16 MB, desktop only (the run shipped the same models at +27 MB). The linen maps and the rig parts come from the run's own refit script.
- **Not taken from the run**: its hull damping (the swell here has periods of 5 to 9 s, so there is nothing to smooth, and it would leave the hull off the water by up to 0.11 m moored and 0.70 m in a storm); its swell of 2.1 times (inside the game's own range of 1 to 4); its anchor key (the ship already stops when you let go and stays where it was left); its handling constants (rudder rate 4.6 to 3.2, acceleration .82 to .52: slower to answer the helm); its damage split over six rounds (on-hit effects would fire six times); its point light per shot; its 40-point trail and six rival wakes (they shorten your own trail); its whole-bank recoil and its sheen and roughness maps on the hulls.

## Armory 2 (0.24.0)

Level-banded drops with pity, a capped multiplier layer, crafting orbs and Ember Brand, the Currents board beside the sunstone Tide Path, skill variations and support seats, Mythics, War Caches and the trader (`src/game/skills.ts`, `src/game/items/`). Saves from 0.23 migrate on load.

## Hunting grounds (0.25.0)

`src/game/packs.ts`: part of the open world since 0.26; the story, its camps and watches keep their own fights.

- **Packs**: 16-26 spots an island, 30 m apart and clear of sites, hamlets, roads and the village, with squads by island and ground (shore, low ground, heights). A pack wakes within 95 m (60 m on phones and in Performance quality), never nearer than 34 m, and at most 14 idle foes are awake (8 there). It squares up for 0.55 s before it fights; a blow before it has seen you stuns it. Leash 46 m from you or 75 m from its ground. Respawn 100-148 s, a lair 10 minutes.
- **Levels**: an island spans six levels from the landing to its far end (`landBand`, `levelAt`; Aroa 1-6, Tide tiers add on top) and its lair is one above. Plates colour a level grey, green, plain, orange or red against yours. Kill XP and item level follow the foe; a foe above you pays up to 25% more, one far beneath you a tenth.
- **Ranks**: champions (blue) share one affix, a leader (gold) has one to three and followers. Ironhide, Swift, Thorned, Bloodfed, Draining, Volatile, Firebrand, Stormcaller and Warlord each change how you fight; ground effects draw a ring that fills before it lands.
- **Named uniques**: a lair and a rover (12% on a third of the spots) per island, with their own tint, scale, signature moves and two drops. Journal, Discoveries, Named foes lists them; `journey.slain` is the only new save field and older saves load with an empty record.
- **Pace**: `node tools/leveling-sim.cjs` plays the open world from level 1 with a bot on the real simulation and fails outside its bands (level 5 in 6-35 min, level 10 in 30-110 min).
- **See it**: `tide.exe open roam:<island 0-7>:<level>` opens an expedition in the GPU runner.

## Checks

- `node tools/dungeon-check.cjs`, `node tools/delve-check.cjs`, `node tools/delve-run-check.cjs`, `node tools/rites-check.cjs` and `node tools/seams-check.cjs` (0.28): every temple over many seeds (rooms connected, spawns clear, story points in place), run rules and saves, whole runs on the real simulation, each rite solved and failed, and the joins between story, dungeon and world.
- `node tools/packs-check.cjs` and `node tools/leveling-sim.cjs` (0.25): placement, live budget, notice, leash, respawn, every affix and unique, XP and drops by level, and old saves on the real simulation; minutes to each level, deaths and time between fights.
- `node tools/field-check.cjs`: field setups, sail polar, hull sampling, fishing, cannon timing, swim and glide, parry and attack timing.
- `node tools/campaign.cjs`, `node tools/storage.cjs`, `node tools/prologue.cjs`, and `node tools/route.cjs`: campaign data, save isolation, prologue, and both accelerated story routes.
- `node tools/progression-check.cjs`: XP curve, mission budget, day-one strike, AL and Tide tiers, TTK bands, item rules, drop tables, pity, layering greps, and two mutants that must fail.
- `node tools/combat-check.cjs` (gear section), `node tools/storage.cjs`, `node tools/persistence-check.cjs` and `node tools/item-models-check.cjs`: every gear stat and unique hook at its call site, v3 to v4 migration and quarantine, kill pays once on v4, item models.
- `node tools/progression-sim.cjs [--tables=<tables.json>] [--out=<report.json>]`: seeded headless fights at AL 26/41/56/70 (strikes-to-kill, seconds, hits-to-die against the bands), drops per 100 kills and per combat hour by rarity, pity frequency, and the campaign end level. It exits 1 on out-of-band values; `--report` only prints them.
- `node tools/bestiary-check.cjs`, `node tools/creature-assets-check.cjs [--only <id>]`, `node tools/creature-pose-check.cjs` and `node tools/spawn-check.cjs` (0.18): enemy stats, dash, lurk, aura and squad rules on the real simulation; creature and kit budgets, clips and sidecar; animation rules and the caught kit load; trial and patrol spawns.
- `node tools/armory-check.cjs --strict`, `node tools/armory-combat-check.cjs`, `node tools/loot-check.cjs`, `node tools/forge-check.cjs` and `node tools/armory-save-check.cjs` (0.19): item data integrity and stat math; combat effects of stats, procs and conditions on the real simulation; drop tables; bench operations; save migration and catalog rows.
- `node tools/wilds-check.cjs` and `node tools/forest-check.cjs` (0.20): site placement on every island (spacing, slope, off villages, roads, temples and outposts), each prop and its collision circle, fights, pay, cooldowns and the cairn blessing on the real simulation; the tree-plate fade computed from the shader text the game emits, and the forest wiring.
- `node tools/texture-check.cjs` (0.21): the fine ground layer stays near the camera and off the phone shader, leaves and gear use the shared grain rule, gear wear stays light, and no test knob or trial texture folder ships.
- `node tools/ui-check.cjs` and `node tools/modal-focus-check.cjs` (0.22): no style sheet sets text under 12 px or hides a focus mark, each sheet sizes its controls to 44 px for coarse pointers, dialogs are named and modal, the focus hook is mounted in every dialog and returns focus to the opener, and controls are named by words, not symbols.
- `npx next typegen`, `npm exec tsc -- --noEmit --pretty false`, and `npm run build`: production checks.

Tideborn depicts an invented archipelago inspired by early Caribbean and Mesoamerican maritime environments. It is not a depiction of sacred practices or a historical reconstruction; cultural review and human playtesting remain important before a public release.
