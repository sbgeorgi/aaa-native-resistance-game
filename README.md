# Tideborn: Sovereign Isles — Living World playtest

The homepage launches sixteen isolated scenarios across sailing, tactics, movement and ecology. **Campaign** opens the existing 35-mission game. Playtests are temporary, cannot replace the campaign save, and use the same simulation as the campaign. A player can explicitly record an anonymous field report from the pause menu. Journey snapshots remain opt-in.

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
- **Where to meet them**: Lab **05 Bestiary** (The Dog Pack, The Escuadra, The Sounder, Tierra Firme Jaguar, The Shore Crocodile), and free-roam patrols on Atlas expeditions to the eight islands (one inland squad per island: dog pack, sounder or escuadra, the escuadra mayor from the Rising tier; a crocodile where the shore allows) that start a fight when you come within 14 m, once per run. They never appear in story missions, camps or watches.
- **Assets**: four skinned, Meshopt-compressed creature models in `public/creatures/` (each with a `-lod` file for compact mode and a `creatures.json` sidecar), loaded on first use and never at boot; the troop kit is `public/models/troop-kit.glb`. Forges in `tools/forge/`, packer `tools/pack-creatures.mjs`. The packer loads its packages from `C:/HELLOWORLD/.tideborn-asset-tools/` (its own package.json; run `npm install` there only, never in the game repo), or from the folder named by the `TIDEBORN_ASSET_TOOLS` environment variable.
- **Creature sources (CC0 1.0)**: Grab3D wild boar and jaguar, Mint crocodile; see `assets/creature-source/CREDITS.md`. The alano and the troop kit are original Blender builds.

## Living isles (0.20.0)

- **Forest sight lines**: the flat tree plates that filled the woods now fade out within 30 m of the camera once the flora pack has loaded, and about 750 real trees per island stand in their place (8.5 m apart, 12.5 m on phones), scaled so their leaves start 4.4 m up, above the hero and the camera. Trunks carry bark, stop the hero and fade only at the lens; banana and understory leaves fade within 6.5 m and 5.5 m. If the flora pack fails to load, the plates stay as they were. Measured in forest views: 18 to 22% more triangles, 4 more draw calls.
- **Free-roam sites** (`src/game/wilds.ts`): in free roam only; the story's islands are built as before. Each of the eight main islands holds 28 sites on its flattest ground, off the village, the roads, the temple, the outposts and the story's spots: 4 hamlets (rest and heal; guava and bread on the first visit), 2 strongholds (an Escuadra mayor), 3 camps (an Escuadra, then a dog pack), 3 caches (two feral hogs guard each), 5 groves (forage, and a blessing), 5 hunts (a Sounder) and 6 patrol trails. A beaten site pays boss-kill XP, guanín and drop rolls on top of the kills and is ready again after 2 to 5 minutes. Sites within 90 m show as dots on the round map (gold for a hamlet, green for a grove, red for a fight, dim until ready again), and a note names each one when it is first found.
- **Site scenery** (`src/game/wild-scenery.ts`, `public/models/frontier-kit.glb`): every site is a clearing with its own props, 1,040 across the isles: a palisade ring with a gate, a watchtower, tents, a falconet and a cage; tents round a fire; bohios with a conuco and a fish rack; a strongbox behind stakes; a cairn in a planted plot; a den. The kit has no UVs, so `grain()` in `materials.ts` lays the game's bark, rock and weave textures over its flat colours from three sides. If the kit fails to load, the sites keep their huts and fires.
- **Cairn blessing**: foraging a grove lends one of four blessings for 150 s (`BOONS` in `wilds.ts`): +25% damage, +15% damage reduction, +60% magic find, or +10% move and attack speed. It outlasts a fight's reset and a note tells when it fades.
- **Wildlife**: 14 forest animals (were 5), 20 shore crabs (were 9) per island, and a school of 80 reef fish (was 48); phones get 6, 8 and 28.

## Surface detail (0.21.0)

No new texture files and no added download: the three layers below reuse the photos the game already loads, and each lays a photo's light and dark over a colour against the photo's own average (its smallest mip), so it adds detail and never tints. Phones (compact mode) skip all three. Draw calls are unchanged (beach 532 before, 534 after; meadow 132 both).

- **Ground** (`src/game/terrain.ts`): within 24 m of the camera (whole inside 6 m) sand, grass and rock gain a second, finer layer in colour and relief (photo tiles of 1 m on sand, 0.7 m on grass and 1.9 m on rock). Ripples fade to 30% on the wet strand and thin out in drifts, so a beach is not combed from end to end.
- **Leaves** (`src/game/flora-runtime.ts`): the forest trees' leaf cards carry no UVs and were one flat green each; the grass photo is laid on from three sides in the tree's own space, which breaks a card into leaf-sized light and dark.
- **Worn gear** (`src/game/gear-visual.ts`): the main surface of every armour piece and shield takes the same treatment in the piece's own space, per weight: plate from the rock photo (hammered metal), cloth from the weave, hide from the rock photo at a larger scale. It shows on the hero in the world and in the inventory.
- **Not taken from the three texture runs** (all cut from 0.16.0, each viewed in the running game): run 1's 2048 px court stone (paler floor, gold inlay washed out, 4.8 MB against 0.7 MB), its rock and bark set (no visible gain, 3.8 MB against 1.1 MB), its sand, grass, limestone and sea maps and its generated cloth, hair and metal maps; run 2's reef wiring (the reef has no UVs) and three-sided rock roughness (no visible gain); run 3's five re-textured models (generated maps, +17 MB). Re-cut relief maps from this pass were dropped too: no visible change on sand, softer boulders.

## Checks

- `node tools/field-check.cjs`: field setups, sail polar, hull sampling, fishing, cannon timing, swim and glide, parry and attack timing.
- `node tools/campaign.cjs`, `node tools/storage.cjs`, `node tools/prologue.cjs`, and `node tools/route.cjs`: campaign data, save isolation, prologue, and both accelerated story routes.
- `node tools/progression-check.cjs`: XP curve, mission budget, day-one strike, AL and Tide tiers, TTK bands, item rules, drop tables, pity, layering greps, and two mutants that must fail.
- `node tools/combat-check.cjs` (gear section), `node tools/storage.cjs`, `node tools/persistence-check.cjs` and `node tools/item-models-check.cjs`: every gear stat and unique hook at its call site, v3 to v4 migration and quarantine, kill pays once on v4, item models.
- `node tools/progression-sim.cjs [--tables=<tables.json>] [--out=<report.json>]`: seeded headless fights at AL 26/41/56/70 (strikes-to-kill, seconds, hits-to-die against the bands), drops per 100 kills and per combat hour by rarity, pity frequency, and the campaign end level. It exits 1 on out-of-band values; `--report` only prints them.
- `node tools/bestiary-check.cjs`, `node tools/creature-assets-check.cjs [--only <id>]`, `node tools/creature-pose-check.cjs` and `node tools/spawn-check.cjs` (0.18): enemy stats, dash, lurk, aura and squad rules on the real simulation; creature and kit budgets, clips and sidecar; animation rules and the caught kit load; trial and patrol spawns.
- `node tools/armory-check.cjs --strict`, `node tools/armory-combat-check.cjs`, `node tools/loot-check.cjs`, `node tools/forge-check.cjs` and `node tools/armory-save-check.cjs` (0.19): item data integrity and stat math; combat effects of stats, procs and conditions on the real simulation; drop tables; bench operations; save migration and catalog rows.
- `node tools/wilds-check.cjs` and `node tools/forest-check.cjs` (0.20): site placement on every island (spacing, slope, off villages, roads, temples and outposts), each prop and its collision circle, fights, pay, cooldowns and the cairn blessing on the real simulation; the tree-plate fade computed from the shader text the game emits, and the forest wiring.
- `node tools/texture-check.cjs` (0.21): the fine ground layer stays near the camera and off the phone shader, leaves and gear use the shared grain rule, gear wear stays light, and no test knob or trial texture folder ships.
- `npx next typegen`, `npm exec tsc -- --noEmit --pretty false`, and `npm run build`: production checks.

Tideborn depicts an invented archipelago inspired by early Caribbean and Mesoamerican maritime environments. It is not a depiction of sacred practices or a historical reconstruction; cultural review and human playtesting remain important before a public release.
