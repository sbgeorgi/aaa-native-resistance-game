# Tideborn: Sovereign Isles — Campaign and Build Instructions

This file tells whoever builds the next iteration (a person or an AI app builder) exactly what to make: the story, every main mission, the side content, the systems, the numbers, and the order to build it in. It merges the four iterations in this repository into one game and gives it a campaign of about **6 h 25 min on the main path** (at least 5 hours even for a fast player) and **about 15 hours to finish everything**.

> **Where the old folders went:** the four iterations this file names (`hyper-realistic-aaa-game-expansion/`, `hyper-realistic-game-expansion/`, `hyper-realistic-aaa-game-expansion-1/`, `develop-ultra-realistic-aaa-game/`) were removed from the main branch when the two builds made from this file replaced them. They remain in the repository history at commit `361b674`: `git checkout 361b674 -- <folder>` restores one.

Read sections 0–2 first. Section 4 is the story. Sections 5–9 are the systems and data. Sections 10–13 are the build plan, the checks, the assets and the rules.

---

## 0. How to use this file

### 0.1 Build base

Build on **`hyper-realistic-aaa-game-expansion/`** (Vite + React + TypeScript + Three.js). Reasons:

- It is the only iteration that ships its art: 61 files under `public/` (models, textures, art). The Araya folder's `public/` holds only `art/araya.svg`, and the other two have no `public/` folder. All three load model files that are not in the repository.
- It already has a deterministic campaign check (`tools/campaign-check.mjs`), Playwright checks (`tools/check.mjs`, `tools/edge-check.mjs`) and a save migration (`src/game/migration.ts`).
- It runs offline with no database or account (`localStorage` saves, single-file build).

Port the systems listed in section 13 from the other three iterations into it. Do not add a server or database for the campaign; an optional cloud save can come later.

### 0.2 Build order (summary)

1. Canon cleanup (section 2) and data files (section 9).
2. Core systems: movement, climbing, combat, powers, enemies (sections 6–7).
3. Sailing and naval combat (section 6.6).
4. Quest engine, flags, dialogue, cutscene cards (section 9).
5. Prologue and Act I, playable end to end, then each later act.
6. Side content, Unity score, endings, post-game.
7. Balance and pacing pass against the playtime targets (section 11).

Each milestone in section 10 has acceptance checks. Do not start a later act until the earlier one passes its checks.

### 0.3 Ground rules

- **Original game.** It is inspired by the open-world liberation genre. Do not copy names, characters, maps, art, UI layouts, music or signature mechanic names from any existing game (section 12.2).
- **Fictional archipelago, inspired by Taíno culture.** Follow section 12.1 on cultural respect.
- **One source of truth.** Every number lives in the data files (section 9). UI text and logic read from them. Prices, damage and rewards are never typed twice.

---

## 1. Pitch and pillars

### 1.1 Logline

> The sea drowned Amana and then gave her back. Now the tide answers her. An iron armada has come in hurricane season, and the storms that should sink it have gone silent. Amana must unite six quarrelling islands, find out what has caged the storm, and bring back the mother the islands buried twelve years ago.

### 1.2 Pillars

| Pillar | What it means in play |
| --- | --- |
| **Liberate, don't conquer** | Every freed place changes in front of you. Fires are lit, boats come back, music plays and villagers fight beside you. |
| **The sea is the road** | Sailing connects everything. You can board and take any vessel you can reach. Naval fights are as important as fights on foot. |
| **Curiosity pays** | Anything you can see, you can reach. Every detour gives something permanent: sunstones, songs, zemís, ship parts or story. |
| **One tide** | The islands you unite decide how the finale plays and how the story ends. |

### 1.3 Genre lessons to apply (not copy)

| Lesson | From the genre | Apply it as |
| --- | --- | --- |
| An occupied homeland feels personal; a rival you respect | Island-liberation samurai epics | The **Ibarra** rivalry, and the **Parley Conch** (6.4), which trades captives instead of staging a camp duel |
| Liberation is a ladder of outposts with allied fighters | Tropical guerrilla shooters | Outposts with alarm bells, captives and allied defenders (6.5) |
| Sailing is freedom; boarding is the payoff | Golden-age pirate games | Capturing ships and building a crew of freed captives (6.6) |
| Climb anything; every peak is a reward | Open-air adventure games | Stamina climbing and no hand-holding (6.1). The atlas fills from what you actually see, never from towers (5.2). |

---

## 2. Canon decisions

The four iterations disagree. These decisions are final.

| Topic | What the iterations say | Decision |
| --- | --- | --- |
| Title | "Tideborn: Isles of Resistance" (base), "Araya · Isles of Resistance" (Araya), "Araya: Tideborn — Sovereign Isles" (-1), "ARAYA: TIDEBORN — Sovereign Isles" (develop-ultra) | **Tideborn: Sovereign Isles** |
| Hero | Amana in dialogue but "Island guardian" in the UI; Araya as the hero; Amana with an "Araya" outfit | The hero is **Amana**, named everywhere. **Araya** is her mother, the last Tideborn. The "Guardian (Araya)" outfit becomes **Araya's Mantle**, unlocked after the ending. |
| Home island "Yara" | The start island in three iterations | **Removed.** A well-known commercial game uses Yara as its island's name. The home island is **Aroa**. Three iterations already have it; develop-ultra calls its capital "Aroa-Yara". |
| Elder names Mai / Amai | Too similar (and too close to Amana) | Itabo's elder is **Tona**; Itana's keeper is **Oyaní**. |
| NPCs named after real people, places or deities | Hatuey, Anacaona, Caonabo, Guarionex and Agüey(baná) were real caciques. Borikén is the Taíno name for Puerto Rico. Boinayel is a deity. | Renamed: Cacique **Toaro** (Aroa), weaver **Nima**, Behique **Oramí**, weaponwright **Tibán**, navigator **Keru**, keeper **Oyaní**. See 12.1. |
| The governor | Admiral Don Rodrigo de Vargas or Governor-General Valderrama | **Governor-General Don Rodrigo de Valderrama** |
| The fortress | Fortaleza del Sol or Fuerte Hierro | **Fuerte Hierro**, built over the ruined sun court of **Sola**, the old stone-carvers' island. The invaders' maps call the island "Fortaleza del Sol". |
| Storm boss | "Guabancex's Herald" | **The Storm Herald**, a spirit of the caged hurricane. It tests Amana; it is not a deity and not evil (12.1). |
| Cohoba item | Item id `cohoba_elixir`, named "Cohoba Spirit Draught" (develop-ultra `src/lib/catalog.ts`, -1 `src/game/data.ts`) | **Dropped**, not renamed: cohoba was a sacred ritual, not a consumable. Restoring Spirit moves to the plain **Pearl Tonic** (8.4). |
| Sunstones | Earned but never spent | Sunstones buy nodes on the **Tide Path** skill tree (8.3). |
| Victory before the volcano | Victory fires at the governor while Ceniza is still open | Ceniza is part of the main story (Act III). Victory comes only after Fuerte Hierro (Act IV). |
| Arquebus | develop-ultra unlocks it with the final quest or a mythic chest, after enemies already use it | **Not a player weapon.** Arquebusiers drop black powder, used to craft **Powder Kegs** (siege tool). |
| `boss_zemi` | Defined but never spawned | Becomes **The Bound Zemí** (mission 3-3). You break its chains; it never fights you and you never harm it. |
| Sun disc range | Araya describes it as "wide reach", but its coded reach is much shorter | Replaced by Sunburst (Q). Values in 6.3. |
| Sunbird | Renders with the parrot model | Needs its own model (section 12). |
| Spirit communes | Ciguapa communes don't count toward the spirit quest | All spirit communes count. |
| Merchant prices | Disagree with item values | One price table (8.5). |
| Folklore and sacred names (second pass) | Coabey is the Taíno land of the dead; Mabuya and hupia are spirits of the dead; Hurakán names a storm deity; the Ciguapa and Güije are living Caribbean folklore, not Taíno; Turey means sky | Invented replacements: **Ceniza** (the Isle of Ash), **Cage Shades**, **echoes**, the **Unbound Storm**, the **Mist Heron**, the **Laughing Ray**, navigator **Keru** |
| Names that collide (second pass) | Tamaya (a real pueblo), Bayo (a real guerrilla trainer), Kairo (a well-known film), Salazar (a pirate-film villain) | Cacique **Toaro**, weaponwright **Tibán**, **Sairo**, Captain **Mateo Ibarra**. Run a name search on every final name before release (12.2). |
| Save | localStorage in the base and in Araya's UI; Postgres (Drizzle) behind the save APIs of Araya, -1 and develop-ultra | **localStorage** only, version 3, migrating all older keys (9.4). |

---

## 3. The world

### 3.1 Map overview

Eight main islands, eighteen wild islands and twelve skerries, in four sea zones. The world is about 2,400 m across. Rough layout, with north at the top:

```
                 Itana (highlands)            Ceniza (volcano)
                       *                            ^
        Maruva (rainwood)        OUTER TRENCH (legend)
             #                                      Sola / Fuerte Hierro
   WESTERN CROSSING         Aroa (home, capital)          [=]
             Guaní (atoll)        @          WINDWARD PASSAGE
                 o                        Cayama (cliffs)
                      SOUTHERN REEFS            /\
                           Itabo (sun valley)
                                 ~
```

The wild islands and skerries fill the gaps. In every sea zone, no more than about 90 seconds of full sail should pass without something on the horizon worth steering to.

### 3.2 Main islands

| # | Island | Epithet | Biome | Leader | Threat | Sun court | Spirit | Act |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Aroa** | The Amber Harbor | Harbor capital, 38-home quarter, batey court, great caney | Cacique Toaro, Elder Iri | Captain Vela (prologue), Sand Point outpost | Dawn Court | — | Prologue, I |
| 2 | **Cayama** | The Eastern Cliffs | Sea cliffs, waterfall cove, shipyard | Elder Arani (boatbuilder) | The Red Corsair | Cliff Court (optional) | — | I |
| 3 | **Maruva** | The Rainwood Reach | Rainforest, misty trails, conucos (raised gardens) | Elder Nima (weaver) | The Ash Warden | Rain Court (optional) | The Mist Heron | I |
| 4 | **Itabo** | Valley of the Sun | Stone terraces, river valley, reef | Elder Tona (sun keeper) | Capitán Herrera | Sun Court of the Terraces | The Reef Guardian (luminous turtle) | II |
| 5 | **Guaní** | The Turquoise Atoll | Lagoon, salt flats, shipwrecks | Navigator Keru | The Salt Baron | Lagoon Court | The Laughing Ray | II |
| 6 | **Itana** | The Miststone Highlands | Limestone cliffs, petroglyph ridges, Star Temple | Keeper Oyaní | Inquisitor Fray Toribio | Star Temple | The temple's echoes | III |
| 7 | **Ceniza** | The Isle of Ash | Volcano, ash fields, caldera | (uninhabited; the invaders' chart name, now used by everyone) | The Storm Herald (a trial) | Ash Court | Echoes of Araya's past | III |
| 8 | **Sola** | The Iron Bastion (Fuerte Hierro) | Coral-stone citadel; Customs, Rampart and Signal districts | — | Governor-General Valderrama | — (the Captive Zemí Vault lies under the ruined Sola court; no court reward) | Araya | IV |

Each settled island has a **village** (fire, stall, chest, homes, pier), its main-path story sites (camps, batteries, salt pans) and **2 optional outposts**. Aroa also has Sand Point, the tutorial outpost (1-3). Each island has a **sun court** on high ground: a ring of standing stones that gives the court reward (8.2) and a fast-travel point. Courts never reveal the map (5.2).

### 3.3 Wild islands

Keep the eighteen wild islands from the Araya iteration. Each has one **lost flotilla cargo** chest, plus one hook:

| Wild island | Hook |
| --- | --- |
| Twin Sisters | Two peaks joined by a rope bridge; cargo on the bridge |
| Crescent Rock | An echo at dusk: a memory of Araya as a girl |
| Emerald Key | A drowned shrine in a sea cave (needs Deep Breath): home of a stolen zemí, returned here |
| Birdsong | Fauna: the Sunbird nests here after Act III |
| Brine | A wrecked launch with Salt Baron ledgers (lore) |
| The Needle | A sheer spire; the cargo is at the top (climbing test) |
| Northwind | Canoe race course 4 starts here |
| Cloudbreak | Fisher song fragment at the summit fire |
| The Sentinel | Old watch-fire tower; lighting it adds a fast-travel point |
| Wreck Shoal | Ghost-galleon legend clue 1 of 3 |
| West Lantern | Lighthouse fire; fast-travel point after it is lit |
| South Lantern | Lighthouse fire; fast-travel point after it is lit |
| Mangrove Cay | Mangrove maze; smugglers' camp (a stealth challenge) |
| Iron Crag | Bounty: the Iron Vicar's ship anchors here |
| Jade Atoll | Greenstone deposit (crafting material) |
| Mist | Heron-tracks puzzle (a mini version of 1-6) |
| Far Cliff | Frigate Cloak glide challenge (after 3-6) |
| Lost Orchard | Guava grove; Dreamray flock at night |

### 3.4 The sea

- **Sea zones:** Windward Passage (east), Western Crossing (west), Southern Reefs (south), Outer Trench (deep water in the north-east; legend content only).
- **Traffic:** enemy launches patrol near occupied islands; caravels sail between occupied harbors; galleons guard Sola. Freed islands send canoes of fishers and traders, so the sea visibly fills with friendly boats as Unity rises.
- **The Quiet:** until mission 4-1 there are **no storms**, even in hurricane season; there has been no hurricane for twelve years. Boss effects such as the Storm Herald's wind and lightning (3-7) are local and never change the weather state. Weather cycles between clear, golden, breeze and mist. This is the story's central mystery. It should feel slightly wrong: a flat sea, no birds over the Outer Trench, and an audio bed missing its wind layer.

---

## 4. The story

### 4.1 Backstory (revealed over the campaign)

- In every generation, the sea "returns" one drowned person with the tide in their hands. That person is the **Tideborn**, the guardian of the isles. The last Tideborn was **Araya**.
- **Twelve years ago**, one scouting caravel reached Aroa. Araya called a storm and sank it, and she was dragged under with the wreck. The islands mourned her as dead.
- She did not die. Survivors pulled her into a longboat. A friar among them, **Toribio**, found that when Araya is bound in guanín chains beside caged **zemís** (carved ancestral spirit vessels), no storm can form within a day's sail. Caged zemís alone only quiet the sky for a season; with a Tideborn bound among them, the storm sleeps for good. He took her to the Crown's governor, **Don Rodrigo de Valderrama**.
- Valderrama built a plan on it: an armada that sails through hurricane season untouched while the islanders wait for storms that will never come. For twelve years Toribio's agents have quietly bought, stolen and seized zemís to strengthen the cage.
- **Elder Iri** watched the longboat take Araya and never told anyone. She believed Araya would be dead within days, and she wanted to spare Araya's five-year-old daughter, **Amana**.
- Since Araya's loss the caciques have blamed each other, and the **Council of Caciques** has not met in twelve years. Valderrama uses this, offering each island a separate "treaty of protection".

### 4.2 Themes

- **Unity against division.** "Six islands share one tide" is already in the canon. The enemy's whole strategy is to divide the islands.
- **Inheritance.** Amana carries her mother's conch before she knows her mother is alive.
- **Truth and mercy.** Iri's lie, Sairo's betrayal and Ibarra's honor each ask whether people can be forgiven.

### 4.3 Main cast

**Allies**

| Character | Who they are | Arc | Voice sample |
| --- | --- | --- | --- |
| **Amana** (17) | Harbor pilot of Aroa, the best canoe racer on the island. Brave, quick to act, slow to trust. | She goes from a girl who acts alone to the guardian who unites the islands. | "If the sea wanted me dead, it had its chance." |
| **Araya** | The last Tideborn and Amana's mother, captive for twelve years | Seen in playable flashbacks; freed in Act IV | "Float first, child. The sea can't hold what doesn't fight it." |
| **Elder Iri** | Keeper of Araya's memory, who raised Amana | Her secret breaks them apart in Act II; they reconcile in Act III | "The tide remembers what people forget." |
| **Cacique Toaro** | Chief of Aroa, weary and proud | Brings back the Council of Caciques | "One fire is a camp. Eight fires is a people." |
| **Sairo** (20) | Amana's childhood friend and racing rival | Betrays the islands to save his sister **Liani**; can be forgiven or exiled (3-5) | "You'd have done the same. Tell me you wouldn't." |
| **Elder Arani** | Cayama's master boatbuilder, gruff | Builds and upgrades your boats | "Wood remembers the tree. A good hull remembers the storm." |
| **Elder Nima** | Maruva's weaver; quartermaster and crafter | Notices that the storms have stopped | "The birds left before the storms did. Birds know." |
| **Behique Oramí** | Healer and spirit seer on Maruva | Interprets the Quiet and guides you to Ceniza | "Something is holding the sea's breath." |
| **Elder Tona** | Keeper of the sun songs on Itabo | Explains how zemís sing the storms | "No zemí sings alone. That is the whole secret." |
| **Navigator Keru** | A star-navigator of Guaní, freed from the salt pans | Becomes the captain of your captured caravel | "Stars don't lie. Charts do." |
| **Keeper Oyaní** | Guardian of Itana's Star Temple | Opens the temple and its petroglyph paths | "Read the stone. It was written for you." |
| **Yanel** | A reef singer who joins at Itabo (2-4) | Teaches the fisher songs (collectibles, 7.4) and sings the fleet out in 3-8 | "Sing it badly. The sea forgives." |
| **Tibán** | Weaponwright at Aroa's batey | Upgrades and unlocks weapons | "Obsidian is honest. It breaks once, cleanly." |

**Antagonists**

| Character | Who they are | Arc |
| --- | --- | --- |
| **Governor-General Don Rodrigo de Valderrama** | Cold and patient. He sees the isles as timber, gold and anchorage. | Final boss (4-5). He is heard before he is seen: his letters (found in outposts from Act I on, one quoted in 2-6) and his hail in 4-1 show a mind that is ruthless but never cartoonish. |
| **Inquisitor Fray Toribio** | Zealous and brilliant; he caged the storm | Boss at Itana (3-3). Escapes, and makes a last stand in the Vault (4-4). |
| **Captain Mateo Ibarra** | A veteran vanguard captain with a Toledo sabre and a crimson-plumed helmet. He respects courage and despises Toribio. | Recurring rival (1-5, 2-9). At 3-4 you can spare him; if you do, he defects and opens the fortress's water gate. |
| **Island lieutenants** | Captain Vela (Aroa), the Red Corsair (Cayama, a contracted privateer), the Ash Warden (Maruva, a timber master), Capitán Herrera (Itabo, artillery), the Salt Baron (Guaní, runs the salt works) | One boss per island |
| **Fleet officers (bounties)** | The Iron Vicar, Captain Bruma, Commodore Vega, Inés of the Veil, the Pale Envoy, Admiral Ortes | Optional naval bounties (7.6) |

**Spirits**

| Spirit | Where | Role |
| --- | --- | --- |
| **The Reef Guardian** | Itabo's reef; also the prologue | A luminous turtle. It carries Araya's conch to the drowning Amana and later gives her Deep Breath. |
| **The Mist Heron** | Maruva | Invented: a pale-grey spirit heron that walks backwards through the mist. Its tracks point away from where it is going. |
| **The Laughing Ray** | Guaní | Invented: a playful manta-ray spirit of the lagoon. It hid one spark of storm from the cage and gives it to Amana (Stormsong). |
| **Echoes** | Everywhere at night; strongest on Ceniza | Invented: memories the sea keeps of people it has touched, seen as glowing figures with Spirit Vision. Listening to one plays a short memory. |
| **Cage Shades** | Burned forests and caged-zemí sites | Invented: restless shadows born where zemís are caged. Only spirit damage and sunlight hurt them. They fade from an area once it is freed. |
| **The Storm Herald** | Ceniza caldera | The caged hurricane in spirit form: a serpent of wind and water that tests whoever would free it. |
| **Bound Zemí** | Itana Star Temple | A great zemí silenced by Toribio's chains (3-3). It never fights. |

### 4.4 Campaign structure

| Part | Title | Islands | Missions | Target time |
| --- | --- | --- | --- | --- |
| Prologue | Red Sails at Dawn | Aroa | P-1 to P-3 | 30 min |
| Act I | Six Shores, One Tide | Aroa, Cayama, Maruva | 1-1 to 1-9 | 92 min |
| Act II | The Quiet Storm | Itabo, Guaní | 2-1 to 2-9 | 104 min |
| Act III | Breaking the Cage | Itana, Aroa, Ceniza | 3-1 to 3-8 | 94 min |
| Act IV | Sovereign Isles | Sola / Fuerte Hierro | 4-1 to 4-6 | 65 min |
| **Main path** | | | **35 missions** | **about 6 h 25 min** |
| Side content | (section 7) | All | ~102 activities | +8 h 20 min for all of it |

Times are for a first-time player on Normal who mostly follows the main path, including travel between islands. A fast player should still need at least **5 hours** on the main path; check this with telemetry (section 11).

Each mission below lists: **Where · Giver · Time**, then the **beats**, the **objectives** (as they appear in the journal), the **key lines**, the **rewards** and any **flags / unlocks**.

---

### PROLOGUE — Red Sails at Dawn (30 min)

#### P-1 · First Catch
*Aroa · Elder Iri · 8 min*

**Beats.** It is morning on the day of the First Catch festival. Drums and an areíto (a dance-song) fill the batey court. Amana wakes in her family's bohío (house), which is empty apart from a carved conch-shaped hook where something once hung. Iri turns Amana's wrist over, traces the pale sun-shaped mark there, then sends her to the harbor. At the pier Sairo and his little sister **Liani** are rigging canoes, and Sairo challenges Amana to the festival race through the reef markers. *This teaches movement, talking, picking up items and canoe sailing.*

**Objectives**
- Speak with Elder Iri at the fire
- Collect three guavas for the feast
- Meet Sairo at the pier
- Win the First Catch race (or finish it; losing is allowed)

**Key lines**
- Iri: "Eat first. Then go and lose to Sairo, as tradition demands."
- Iri (tracing the mark): "Your mother's mark. Keep it out of sight when strangers come."
- Sairo: "Last one to the reef gate cleans the fish. Again."

**Rewards:** 2 guava, 10 guanín. **Flags:** `p_festival_done`.

#### P-2 · Red Sails at Dawn
*Aroa reef · scripted · 10 min*

**Beats.** As the race ends, red sails clear the point: two caravels and a launch. A lombard (an early cannon) shot smashes Amana's canoe, and she goes under. **This is a playable drowning sequence.** The screen darkens and the sound becomes a muffled heartbeat. Amana swims down, not up, toward a light. A **luminous turtle** rises from the reef carrying a white conch: Araya's Tidecall conch. Amana takes it and the screen goes white.

**Objectives**
- Reach the reef gate
- (Scripted) Survive
- Follow the light

**Key lines**
- Sairo (above the water, muffled): "Amana! AMANA!"
- A whisper on the white screen (Araya's voice, unidentified for now): "Float first, child."

**Flags:** `p_drowned`.

#### P-3 · The Tide Answers
*Aroa harbor · scripted, then Toaro · 12 min*

**Beats.** Amana wakes on the beach with the conch in her hand, and the surf pulls toward her as she breathes. Raiders are landing. **The Tidecall tutorial** starts here: villagers fight beside her. There is a two-phase landing, as in the current canon. Wave 1 has three raiders. Wave 2 comes by launch under **Captain Vela**. When Vela falls, the remaining raiders retreat to the Sand Point outpost. Sairo pulls Amana up after a hit; this is scripted, a moment of friendship before the betrayal. As the launch pulls away, Sairo sees who is in it: Liani. Iri sees the conch and goes pale.

**Objectives**
- Use the Tidecall (F)
- Defend the harbor (3 / 3)
- Second landing: defeat Captain Vela

**Key lines**
- Vela: "One girl and a seashell? Take her alive. The Friar pays for curiosities."
- Sairo: "Liani! They have Liani! LIANI!"
- Iri (after the fight): "Where did you get that?" Amana: "The sea." Iri: "…That was your mother's."

**Rewards:** the Tidecall Staff (the conch mounted on a staff by Tibán after the scene), 60 XP, 1 sunstone. **Unlocks:** Spirit Vision (T) tutorial prompt. **Flags:** `p_tideborn`, `aroa_harbor_free`.

---

### ACT I — Six Shores, One Tide (92 min)

#### 1-1 · Dawn Court
*Aroa · Iri · 10 min*

**Beats.** Iri leads Amana up to the **Dawn Court** above the harbor, which teaches climbing and stamina. At the standing stones, Amana awakens the court: the light pours into her and **Sunburst** unlocks. Then a **playable flashback**: Amana sees through Araya's eyes twelve years ago, with full powers, calling a storm on the scouting caravel. The ship sinks. Araya is dragged under. **The last frame shows the silhouette of a longboat in the rain for half a second.** This plants the twist; do not explain it.

**Objectives**
- Climb to the Dawn Court
- Awaken the standing stones (E)
- (Flashback) Sink the caravel

**Key lines**
- Iri: "Every Tideborn hears the courts. Your mother heard them in her sleep."
- Araya (flashback): "Not my island. Not my child."

**Rewards:** Sunburst (Q), court reward (+20 max Vitality, 1 sunstone), the Tide Path menu (8.3), Dawn Court fast travel. **Flags:** `court_aroa`.

#### 1-2 · The Council That Will Not Sit
*Aroa batey · Cacique Toaro · 8 min*

**Beats.** Toaro blows the council conch to summon the caciques. Only messengers come. Cayama's runner is burned and breathless: "Our boats are burning." Maruva sends no one. Toaro refuses to beg. Sairo volunteers to sail with Amana (he wants news of Liani from every shore) and becomes a **follower companion** for Act I. Toaro gives Amana his old sea sail, which unlocks sailing at sea.

**Objectives**
- Attend the council at the batey
- Speak with the Cayama runner
- Prepare a canoe at the pier

**Key lines**
- Toaro: "Twelve years of silence, and now they want my conch to sound like a plea."
- Sairo: "So we go to them. Easier to argue face to face."

**Rewards:** Sea canoe (sail), atlas page for the Windward Passage. **Flags:** `council_called`.

#### 1-3 · Garrison at Sand Point
*Aroa · Toaro · 10 min*

**Beats.** Before Aroa's boats can leave safely, the raiders who fled to **Sand Point** must go. This is the **outpost tutorial**: scout with Spirit Vision, cut the alarm bell's rope, rescue two captives and defeat the officer. Teaches stealth takedowns (Pedernal Dagger) and the alarm system.

**Objectives**
- Scout Sand Point (mark 4 enemies)
- Silence the alarm bell
- Free the captives (0 / 2)
- Defeat the officer

**Rewards:** Pedernal Dagger, 80 XP, 25 guanín. **Unlocks:** Aroa harbor fast travel. **Flags:** `aroa_free`.

#### 1-4 · Smoke over the Cliffs
*Windward Passage → Cayama · auto · 12 min*

**Beats.** You sail the Windward Passage with Sairo. Black smoke rises over Cayama's cliffs. Two enemy launches intercept you: the **first naval skirmish** (ramming and boarding a launch). On shore the shipyard is burning, and Elder Arani is trapped in the **waterfall cove cave**. You reach it by climbing the cliff face, the first real climbing test.

**Objectives**
- Cross the Windward Passage
- Sink or board the patrol launches (0 / 2)
- Climb to the waterfall cove
- Find Elder Arani

**Key lines**
- Sairo: "Ram them! They're built for carrying, not fighting."
- Arani: "Took you long enough, Aroa."

**Rewards:** Guayacán Bow (from the weapon rack in Arani's cave), 100 XP, 4 hardwood. **Flags:** `met_arani`.

#### 1-5 · The Boatbuilders' Gamble
*Cayama · Arani · 12 min*

**Beats.** Arani admits that Cayama's cacique signed Valderrama's "treaty of protection", and the Red Corsair burned the shipyard anyway. **Defend the shipyard**: wave 1 on land, then wave 2 from the Corsair's ship. **The Red Corsair** (boss, 7.3) fights with pistol and cutlass and sets fires. In phase 2 the fight moves onto his burning ship.

As the Corsair falls, a caravel arrives: **Captain Mateo Ibarra**. He watches, then orders the Corsair's survivors back to their ship. He salutes Amana with his sabre and leaves. **He is not fought here.**

**Objectives**
- Defend the shipyard (wave 1, wave 2)
- Defeat the Red Corsair
- (Scene) The vanguard arrives

**Key lines**
- Ibarra: "Valderrama wants this island whole, Corsair, not ash." To Amana: "You fight like the sea is on your side. Perhaps it is. We'll find out."
- Arani: "A treaty is a rope. Ours was around our own necks."

**Rewards:** Arani builds the **Tide-Runner** (outrigger with a ram and fire-pot rack), the Ship Upgrade menu (6.6), 140 XP, 2 sunstones. **Flags:** `cayama_free`, `ibarra_met`.

#### 1-6 · Rainwood Silence
*Maruva · auto on landfall · 12 min*

**Beats.** Maruva's rainforest is burning in patches where the **Ash Warden** is logging hardwood for ship timber. In the ash, Cage Shades rise; this introduces spirit damage and sunlight. The weavers are hiding. In the mist a tall grey heron watches them, then walks away backwards: the **Mist Heron**, a spirit the weavers sing about. **The puzzle:** its tracks point away from where it is going, so the player must walk *against* the prints to follow it. It leads you to the weavers' hidden village and Elder Nima.

**Objectives**
- Find the weavers of Maruva
- Drive the shades from the ash grove
- Follow the Mist Heron through the mist
- Reach the hidden village

**Key lines**
- Sairo: "The tracks go that way." Amana: "Then she went the other."
- Nima: "It hasn't shown itself in twelve years. Not since your mother."

**Rewards:** Mist Heron commune (+15 max Spirit, Heron Plume relic), 120 XP. **Flags:** `met_nima`, `spirit_heron`.

#### 1-7 · The Ash Warden
*Maruva · Nima · 14 min*

**Beats.** The first **open-ended** mission: three logging camps, which you can free in any order and by any method. The Ash Warden waits at the sawmill. **Boss** (7.3): he throws fire pots. In phase 2 the mill burns, and the Tidecall's charged ring **quenches the fires** (the environment is the fight). Nima's weavers return to their homes.

**Objectives**
- Free the logging camps (0 / 3)
- Defeat the Ash Warden at the sawmill

**Key lines**
- Ash Warden: "Every tree here is a mast for the Crown. Even the one you'll hang from."

**Rewards:** crafting at Nima's loom (8.4), 160 XP, 2 sunstones. **Flags:** `maruva_free`.

#### 1-8 · The Empty Hurricane
*Maruva · Nima → Behique Oramí · 6 min*

**Beats.** There has been no hurricane in twelve years. The islands called it luck. This season the birds have gone too. Oramí shows Amana a shrine pedestal whose zemí has been taken, and the empty, silent stone around it. Someone is taking zemís on purpose. Oramí sends Amana to Itabo, where the sun keepers still know the old storm songs.

**Objectives**
- Speak with Behique Oramí
- Inspect the empty shrine (Spirit Vision)

**Key lines**
- Oramí: "Something is holding the sea's breath."
- Nima: "Twelve years we called it luck. Luck does not leave with the birds."

**Flags:** `quiet_noticed`. **Unlocks:** the journal's "The Quiet" mystery page (it fills in as the clues are found).

#### 1-9 · Council Fire
*Aroa batey · Toaro · 8 min*

**Beats.** The leaders of Aroa, Cayama and Maruva come to the batey. Sairo argues for making a treaty with Valderrama ("He's offered to return captives"). Amana argues against it. The council agrees to **one tide** for three islands. Toaro gives Amana the **Conch Call**. That night, Sairo's canoe is gone from the pier.

**Objectives**
- Attend the council fire
- Answer Sairo ("Stay" or "Then go"; "Then go" sets `sairo_stung`)
- Find Sairo at the pier

**Key lines**
- Toaro: "One fire is a camp. Eight fires is a people."
- Sairo: "You'd trade my sister for a speech."

**Rewards:** Conch Call (R), 100 XP. **Flags:** `council_three`, `sairo_gone`. **Act I end card:** *"Three fires lit. Five shores still dark."*

---

### ACT II — The Quiet Storm (104 min)

#### 2-1 · Terraces of the Sun
*Southern Reefs → Itabo · auto · 12 min*

**Beats.** Capitán Herrera has turned Itabo's sacred stone terraces into an **artillery battery** that shells all canoe traffic. You approach under fire, weaving between splash columns in a sailing-evasion sequence, and land in the river valley, where Elder Tona and the sun keepers are hiding.

**Objectives**
- Reach Itabo under the guns
- Find Elder Tona in the valley

**Key lines**
- Tona: "They put cannons on the steps our grandparents carved. The sun will remember."

**Rewards:** 120 XP. **Flags:** `met_tona`.

#### 2-2 · Silence the Guns
*Itabo · Tona · 14 min*

**Beats.** There are three batteries on three terraces. **Black powder** is introduced: steal a **Powder Keg** from a battery's store and use it to blow up the next battery. **Herrera** (boss, 7.3) wears heavy plate, so you must break his armor (heavy weapon or keg blast) before he takes damage. In phase 2 he turns the last cannon on the village, and you must raise a **Tide Wall** (charged Tidecall) to stop the shot. Afterwards, the Sun Court of the Terraces is awakened.

**Objectives**
- Destroy the batteries (0 / 3)
- Defeat Capitán Herrera
- Awaken the Sun Court of the Terraces

**Rewards:** Powder Keg recipe, court reward (+20 max Vitality, 1 sunstone), 1 sunstone, 180 XP. **Flags:** `itabo_free`, `court_itabo`.

#### 2-3 · The Reef Guardian
*Itabo pier · Tona · 10 min*

**Beats.** The luminous turtle from the prologue returns to the shallows. Amana communes with it and is given **Deep Breath**: long dives and an underwater sprint. She dives to a sunken shrine. In a **vision**, she sees the islands' zemís carried in iron chests onto red-sailed ships, and a fortress on an island of coral stone.

**Objectives**
- Commune with the Reef Guardian (E)
- Dive to the sunken shrine
- Touch the drowned zemí

**Key lines**
- Amana: "You were there. When I drowned." *The turtle blinks slowly.*

**Rewards:** +15 max Spirit (Reef Guardian commune), Deep Breath (passive), **Tide Step** (the dodge, C, becomes a water-dash on wave crests), 120 XP. **Flags:** `spirit_reef`, `vision_chests`.

#### 2-4 · Songs Before Storms
*Itabo · Tona · 8 min*

**Beats.** Tona explains the old knowledge: the zemís of all the islands **sing the storms together**. Cage enough of them and the sky goes quiet. The man who cages them is called **Fray Toribio**. The navigators of Guaní have seen where the iron ships go. **Yanel**, a reef singer hiding with the sun keepers, asks to sail with Amana.

**Objectives**
- Listen to the sun song (sit at the court fire)
- Mark Guaní on the atlas

**Key lines**
- Tona: "No zemí sings alone. That is the whole secret, and now they know it too."
- Tona: "Cage enough of them and the storm sleeps. Cage the Tideborn among them and it never wakes."
- Yanel: "Sing it badly. The sea forgives."

**Flags:** `knows_cage`, `yanel_joined`. **Unlocks:** the fisher song collectibles (7.4).

#### 2-5 · Salt and Chains
*Guaní · auto on landfall · 14 min*

**Beats.** The **Salt Baron** works captives from several islands in his salt pans. There are three pans, each a small outpost. Stealth is optional, but any alarm makes the guards move the captives inside. Freed captives head for the beach. Among them is **Navigator Keru**.

**Objectives**
- Free the salt pans (0 / 3)
- Find Navigator Keru

**Key lines**
- Keru: "I can read every star over this sea, and they still had me raking salt."

**Rewards:** 18 freed captives (your future crew), 200 XP. **Flags:** `met_keru`.

#### 2-6 · Seize the Wind
*Guaní lagoon · Keru · 14 min*

**Beats.** The captives need a ship. A caravel lies at anchor. **Board it**: swim or row alongside, climb, fight the crew and take the helm. This is the **first big naval battle**. The **Salt Baron** attacks in his galleon: break its sails with fire arrows, then board it to fight him on the deck (boss, 7.3). The freed captives become your **crew**, Keru becomes your **captain**, and the ship is renamed by the player (default: **Free Tide**). In the captain's cabin lies a letter in the governor's hand: *"Bring the girl alive. A cage needs a lock, and a second Tideborn is a second lock. — V."*

**Objectives**
- Board the caravel
- Take the helm
- Defeat the Salt Baron's galleon
- Name your ship

**Key lines**
- Keru: "A Crown ship with a free crew. The stars will laugh."

**Rewards:** the **Free Tide** (caravel: 2 lombards each side, a bow swivel gun, crew), the Ship Hold storage, 240 XP, 2 sunstones. **Flags:** `guani_free`, `ship_caravel`.

#### 2-7 · The Laughing Ray
*Guaní · Keru · 8 min*

**Beats.** A lagoon spirit, the **Laughing Ray**, plays tricks on you: tide-gates open and close and the water rearranges itself. Win its **tide-gate race** through the lagoon using Tide Step. It laughs and gives you the one spark of storm it hid from the cage: **Stormsong**.

**Objectives**
- Find the Laughing Ray
- Win the tide-gate race
- Accept the spark

**Key lines**
- The Laughing Ray: "They caged the big song. They forgot the little ones. Little ones hide well."

**Rewards:** Stormsong (Tidecall staff mode, 6.3), +15 max Spirit, Lagoon Court (court reward: +20 max Vitality, 1 sunstone), 160 XP. **Flags:** `spirit_ray`, `court_guani`.

#### 2-8 · A Friend's Wake
*Guaní, at night · scripted · 12 min*

**Beats.** At night a squadron slips through the reef toward Keru's navigators' canoes, and **Sairo is guiding it.** The canoes burn. **Chase sequence:** Sairo's launch weaves through the reef, and you follow on the Tide-Runner. You catch him on a sandbar. He confesses that his sister **Liani** was taken in the prologue raid, and that Valderrama promised her back in exchange for the reef routes. Then Ibarra's caravel arrives and takes Sairo aboard. Ibarra: "Your sister is on the Crown's rock. You'll see her when the reef routes are paid for."

**Objectives**
- Defend the navigators' canoes
- Chase Sairo through the reef
- Confront Sairo

**Key lines**
- Sairo: "You'd have done the same. Tell me you wouldn't."
- Amana: "I'd have told you."
- If `sairo_stung`, Sairo first: "You said it at the council fire. Now watch me do it."

**Flags:** `sairo_betrayal`. Do not cut to the next mission; it follows straight on.

#### 2-9 · The Living Tide
*Ibarra's caravel → Aroa · scripted, then Iri · 12 min*

**Beats.** At dawn Ibarra's caravel lies off the beach where the freed captives are sleeping. Ibarra: "Come aboard, or my lombards open on the beach." Amana: "If I call the sea now, eighteen of them drown with your ship." **Amana surrenders.** This is a story choice made in the scene, not a lost fight. In irons in the hold, **Ibarra talks**. He despises Toribio. Under Fuerte Hierro, he says, there is a woman the soldiers call ***la Marea Viva*** ("the Living Tide"), chained among caged idols, who keeps the storms away. She has the same mark on her wrist as Amana. Amana realizes it is **Araya**. Ibarra drops the key: "Toribio pays for curiosities. I don't sell children to friars." **Escape sequence:** unlock the irons, fight up through the decks, dive overboard and swim with Deep Breath.

Amana returns to Aroa and confronts Iri, who **confesses** that she saw the longboat. Iri leaves Aroa for Itana. She is seen there in 3-1 but will not speak to Amana until 3-5.

**Objectives**
- (Scene) Surrender to save the camp
- Escape the caravel
- Return to Aroa
- Confront Elder Iri

**Key lines**
- Ibarra: "Twelve years, they say. Twelve years without a hurricane. Even God doesn't keep a sea that calm, girl."
- Iri: "I saw the boat. I told myself she'd be dead by morning. Then the sky went quiet, and every year I told myself again."
- Amana: "You let me bury her."

**Rewards:** 260 XP, 3 sunstones. **Flags:** `knows_araya_alive`, `iri_gone`. **Act II end card:** *"The storm is not gone. It is caged."*

---

### ACT III — Breaking the Cage (94 min)

#### 3-1 · Miststone
*Itana · auto on landfall · 12 min*

**Beats.** You climb into the misty highlands along petroglyph ridges, in long vertical climbs between stamina ledges. Keeper Oyaní and the villagers are hiding in caves. Toribio's men are hauling chained zemís on carts up to the **Star Temple**. Iri is here too. She has been helping the villagers, and she won't speak to Amana yet.

**Objectives**
- Climb the Miststone ridges
- Find Keeper Oyaní
- Ambush a zemí cart (free 1 zemí)

**Key lines**
- Oyaní: "Read the stone. It was written for you."

**Rewards:** 1 zemí freed (Oyaní carries it home), 180 XP. **Flags:** `met_oyani`.

#### 3-2 · Stars Over Itana
*Itana · Oyaní · 12 min*

**Beats.** At night, the **petroglyph star puzzle**: turn three carved star-stones to match the constellations in Keru's star chart (the real night sky in-game is the answer). This opens a hidden path into the Star Temple. Three zemí cages are guarded by **Inquisitor-Alchemists**; breaking each cage is a short fight plus a chain puzzle.

**Objectives**
- Align the star-stones (0 / 3)
- Enter the Star Temple
- Break the zemí cages (0 / 3)

**Rewards:** 3 zemís freed and returned to the temple, Star Temple court (court reward: +20 max Vitality, 1 sunstone), 220 XP. **Flags:** `court_itana`.

#### 3-3 · The Bound Zemí
*Star Temple sanctum · auto · 14 min*

**Beats.** Toribio has bound the temple's **great zemí** with chains and alchemy, and the chains crackle with stolen tide. **Phase A, the chains:** the zemí never attacks and is never harmed. Toribio's acolytes guard **four chain anchors**, and the chains lash out with corrupted water when struck. Break all four and the zemí falls still, at rest. **Phase B, Toribio:** he throws fire flasks and "consecrated" salt. **Phase C:** he drinks a tincture of stolen tide and **corrupted water** surges through the sanctum, so you fight on rising platforms. Beaten, he escapes by a rope lift to a waiting launch.

**Objectives**
- Break the chain anchors (0 / 4)
- Defeat Fray Toribio
- (Scene) Toribio escapes

**Key lines**
- Toribio: "I am not your enemy, child. I am the reason your islands still have roofs. The storms would have taken them!"
- Amana: "The storms were ours to survive."

**Rewards:** 2 sunstones, 320 XP. (No stat reward: an unbound zemí is not a power-up.) **Flags:** `zemi_unbound`, `toribio_escaped`.

#### 3-4 · The Captain's Bridge
*Itana gorge · auto · 10 min*

**Beats.** As a reprisal, Ibarra has been ordered to burn Itana's village. He waits on the rope bridge over the gorge, alone, as if he wants to be stopped. **A story duel**: sabre against your weapon of choice, with clean parry windows. When he falls, the **CHOICE** comes:

- **Spare him:** he gives you the fortress plans and his **Toledo Sabre**, and sails off to "find a different war". Flag `ibarra_ally`.
- **Strike:** you take the sabre from his body; his men fight on (one extra wave). Flag `ibarra_dead`.

**Key lines**
- Ibarra: "Make it a good duel. My orders are a bad one."
- If spared: "When the water gate opens, it won't be by accident."

**Rewards:** Toledo Sabre (weapon 7), 260 XP. **Flags:** `itana_free`, `ibarra_ally` or `ibarra_dead`.

#### 3-5 · Sairo
*Aroa · Toaro · 8 min*

**Beats.** Sairo washes up at Aroa in a ship's canoe, wounded: once the reef routes were paid for, Ibarra's crew put him over the side off the reef. He brings information: Liani is in the fortress's Signal tower. **CHOICE:**

- **Forgive:** Sairo rejoins as a companion. Flag `sairo_ally`.
- **Exile:** Toaro banishes him in a canoe. Flag `sairo_exiled`.

Then **Iri returns.** In a reconciliation scene at the Dawn Court, Iri tells Amana what Araya said to her on the shore that night, before the caravel: *"Keep the girl off the water."* Amana: "You failed." Iri, almost laughing: "Every single day." Amana understands that the voice in her drowning was her mother, alive and chained, still reaching through the tide.

**Key lines**
- Iri: "I have no right to ask. But let me row beside you."
- Amana (on forgive): "You don't get to be sorry. You get to be useful."

**Rewards:** 120 XP. **Flags:** `iri_returned`, `sairo_ally` or `sairo_exiled`.

#### 3-6 · The Isle of Ash
*Ceniza · Oramí · 12 min*

**Beats.** Oramí says the only thing that can break a cage of silence is the storm itself, and the storm must agree. You sail to **Ceniza**, which no fleet will approach. Ash rain falls and the sea is warm. You climb the volcano. At night, the **echoes** of Araya's past rise from the warm sea around the caldera. **Three playable memories:**

1. Araya at Amana's age, losing a canoe race to a young Iri
2. Araya and Iri swearing friendship at the Dawn Court
3. Araya teaching a five-year-old Amana to float: "Float first, child."

**Objectives**
- Climb Ceniza
- Listen to the echoes at night (0 / 3 memories)

**Key lines**
- Oramí: "The fleet sails when the season turns: the dark moon after next."

**Rewards:** **Frigate Cloak** (glide from heights, 6.1), +15 max Spirit, Ash Court (court reward: +20 max Vitality, 1 sunstone), 220 XP. **Flags:** `court_ceniza`, `echoes_heard`.

#### 3-7 · The Herald of the Storm
*Ceniza caldera · auto · 16 min*

**Beats.** The **Storm Herald** rises: a serpent of wind and water, the hurricane that has been denied for twelve years. A **three-phase trial** (7.3). Its wind and rain are the Herald's own; the sky over the archipelago stays in the Quiet (3.4):

1. **Wind:** gusts throw you toward the lava edge; anchor yourself with Tide Step.
2. **Rain:** lightning chains; reflect it with Stormsong.
3. **The Eye:** sudden silence. The Herald speaks.

**Key lines**
- Herald: "Twelve years I have pressed against the iron. Call me, little tide, and I will come. But your hand must open the cage."

**Rewards:** **Unbound Storm** (ultimate, X), 400 XP, 3 sunstones. **Flags:** `herald_pact`.

#### 3-8 · One Tide
*Aroa batey · Toaro · 10 min*

**Beats.** The **Council of Caciques** meets for the first time in twelve years. Every freed island sends canoes, and every finished elder questline adds ships and fighters (the **Unity** score, 8.6, decides the size of the fleet shown). Toaro hands Amana the war conch. All of the companions speak: Tona tells the council that the zemís freed at Itana are singing again, and Yanel sings the fleet out. If `sairo_ally`, Sairo asks to ride in the first boat.

**Key lines**
- Toaro: "Twelve years of silence. Let's make some noise."

**Rewards:** +10 Unity. **Flags:** `council_full`. **Act III end card:** *"Seven shores. One tide. Nine nights to the dark moon."*

---

### ACT IV — Sovereign Isles (65 min)

#### 4-1 · Call the Storm
*The sea before Sola · auto · 12 min*

**Beats.** Amana stands on the prow of the Free Tide and calls the Herald. **A hurricane rises around Sola, but a perfect calm circle holds around the fortress.** This is the cage, and it is the strongest image in the game. **Naval battle in the storm:** sink three galleons, and break the **harbor chain** by placing Powder Kegs on its buoys. Valderrama's flagship ***La Soberbia*** watches from inside the calm, and his voice carries over the water through a speaking trumpet: "Tideborn. Your mother cost me twelve years of patience. I will take the rest of yours." Keru, at the Free Tide's wheel: "Stars don't lie. Charts do. Keep her bow to the calm." If `ibarra_ally`, a single caravel with a crimson plume tacks out of the calm and drops a message buoy: *"The water gate, at the second bell."*

**Objectives**
- Call the storm (X)
- Sink the galleons (0 / 3)
- Break the harbor chain

**Rewards:** 300 XP.

#### 4-2 · Breach
*Fuerte Hierro walls · auto · 12 min (+8 on the hard route)*

The route depends on your choices:

| Flags | Route |
| --- | --- |
| `ibarra_ally` | Ibarra's men open the **water gate**, and you sail straight into the inner harbor. If `sairo_ally`, Sairo rides in the first boat and lives. |
| `ibarra_dead` and `sairo_ally` | Sairo climbs the Signal tower and lowers the bridge. **Sairo dies** holding it. Sairo: "Last one to the reef gate cleans the fish." Amana: "Then I'll clean. Go on." |
| `ibarra_dead` and `sairo_exiled` | The **sea-cave route**: a long Deep Breath dive under the walls, then a climb through the cistern (+8 min). |

**Objectives (vary):** Breach the walls; Reach the Customs district.

**Flags:** `sairo_dead` (if it applies).

#### 4-3 · Iron Streets
*Customs, Rampart and Signal districts · auto · 10 min*

**Beats.** Street fighting through the three districts (modelled on Araya's port buildings Customs, Rampart and Signal in `src/game/archipelago.ts`). Allies from your Unity score fight in the streets; the higher the score, the more of them. Free the captives in the Signal tower, **Liani** among them.

**Objectives**
- Take the Customs district
- Take the Rampart
- Free the Signal tower captives

**Rewards:** 300 XP. **Flags:** `liani_free`.

#### 4-4 · The Captive Zemí Vault
*Beneath the old Sola court · auto · 10 min*

**Beats.** You go down into the vault: a hall of caged zemís, humming (12 cages you open, plus up to 150 decorative props). Each cage Amana opens lets a little storm in, and rain starts to fall through the ceiling. **Toribio's last stand:** he tries to drain Araya to restore the calm (a short boss, 7.3). Toribio: "The zemís hold the song. Only her breath holds it asleep." Then you find **Araya**, chained in guanín, gaunt but alive.

**Objectives**
- Open the zemí cages (0 / 12)
- Stop Fray Toribio
- Free Araya

**Key lines**
- Araya: "…You floated."
- Amana: "You told me to."

**Flags:** `araya_free`, `toribio_dead`.

#### 4-5 · Valderrama
*The ramparts in the hurricane · auto · 14 min*

**Beats.** With the cage broken, the hurricane hits the fortress in full. **Valderrama** (boss, 7.3) fights in three phases:

1. **Rapier and pistol**, with halberdier bodyguards
2. **The magazine:** he lights the powder store, and you race along collapsing ramparts. In the blast, a pistol ball meant for Amana hits Araya. She hides the wound.
3. **The eye of the storm, on *La Soberbia*'s deck:** Araya joins you, and a **mother-and-daughter combined Tidecall** fills the Storm meter twice as fast. As Valderrama falls, the ending branches on Unity (4.5). At 70 or more, the elders' canoe song rises out of the storm and Araya says "Hear them? Let go of me." Below 70, she says "Give me your tide, child. Only one of us walks home."

**Key lines**
- Valderrama: "You think a storm frees you? Storms pass. Crowns don't."
- Araya: "Then we'll be the storm that doesn't pass."

**Rewards:** 600 XP. **Flags:** `valderrama_dead`.

#### 4-6 · Sovereign
*Aroa harbor · epilogue · 7 min*

The ending sequence, built from the flags. Section 4.5 has the matrix.

**Then:** the game continues in **Open Waters** (post-game, 7.8). Storm weather returns to the normal weather cycle.

### 4.5 Endings

Three parts make up the ending. Araya's depends on **Unity** alone (8.6). Sairo's depends on both choices (4-2), so there are **8 reachable combinations**: 2 for Araya × 4 Ibarra/Sairo pairs (spared + forgiven, spared + exiled, struck + forgiven, where Sairo dies, and struck + exiled). Sparing Ibarra is what keeps Sairo alive.

| Part | Condition | Outcome |
| --- | --- | --- |
| **Araya** | Unity **≥ 70** | All the elders sing the sun song from their canoes, and the islands' combined song brings Araya back from the edge. **She lives** and returns to Aroa. *Best ending: "One Tide."* |
| | Unity **< 70** | Araya gives her last tide to Amana to call the final wave that sinks the fleet. **She becomes the sea.** Bittersweet ending: "The Tide Remembers." |
| **Ibarra** | `ibarra_ally` | He sails home with the survivors, carrying Amana's message: "These isles are sovereign." Epilogue card: *No fleet came for a generation.* |
| | `ibarra_dead` | Epilogue card: *Years later, red sails were seen again on the horizon. The isles were ready.* |
| **Sairo** | `sairo_ally` and alive | Sairo and Liani meet on Aroa's pier. He races Amana again and loses. |
| | `sairo_dead` | Liani lights a fire for him on the Sentinel tower. |
| | `sairo_exiled` | Liani asks Amana where her brother is. The last shot is a lone canoe on the horizon, turning toward home. |

The final title card always reads: ***Tideborn: Sovereign Isles.***

---

## 5. Pacing and guidance

### 5.1 Pacing rules

- **Every 10–15 minutes, something new:** a new power, enemy, biome, boat, spirit or story twist. Check this against the unlock list in 6.3 and 7.2.
- **Alternate the intensity:** a combat-heavy mission is followed by a quieter exploration or story mission. The mission order above already does this.
- **No mission objective takes more than 8 minutes** without a checkpoint (an autosave point; each mission's data lists its checkpoints).
- **Travel time between main missions** must not exceed 3 minutes at full sail. If it would, add a fast-travel point or a scripted sea encounter.

### 5.2 Guidance

- **No floating marker spam.** The tracked objective is a notch on the compass and a **chart line** on the atlas, drawn the way Amana's navigators would: from stars, swell and landmarks. At sea, Spirit Vision briefly shows the **current line** on the water toward it. Classic markers can be turned on in Settings ("Guidance: Chart / Chart + markers").
- **Spirit Vision (T)** briefly highlights enemies, echoes, zemís and interactables within 40 m. Cooldown 6 s.
- **The atlas fills from what you see.** Coastlines you sail past within 300 m and ground within about 120 m of where you walk are drawn in. Elders also mark places in conversation ("the old shrine past the twin falls"). No tower or court reveals the map.

---

## 6. Systems

### 6.1 Movement

| Action | Input | Values |
| --- | --- | --- |
| Walk / run | WASD | Walk 4.5 m/s; run 6.5 m/s |
| Sprint | Shift (hold) | 8.8 m/s; uses 12 Stamina/s |
| Jump | Space | Vertical velocity 6.4 |
| Climb | Walk into a climbable surface | Any natural rock, cliff or tree trunk. 8 Stamina/s; a jump-climb (Space) costs 20. At 0 Stamina you fall. |
| Swim | Enter deep water | 5.7 m/s; Shift sprint uses Stamina |
| Dive | Hold G while swimming | Breath: 20 s at the start, **90 s with Deep Breath** (2-3) |
| Dodge / Tide Step | C | A 4 m dash with 0.25 s of invulnerability; costs 18 Stamina. After 2-3 it also dashes on water. |
| Glide (Frigate Cloak) | Space in the air (after 3-6) | Fall speed 2 m/s, forward speed 9 m/s; uses 10 Stamina/s |
| Board / disembark | E | Canoe, war canoe, launch, caravel, galleon |

**Stamina:** 100, plus upgrades from the Tide Path (8.3). It refills at 25/s after 1 s without spending any.

### 6.2 Combat basics

- **Attack:** left-click. Hold for a heavy attack (over 0.55 s). F casts the Tidecall (tap) or its Surge ring (hold).
- **Aim:** right-click with bow, atlatl or javelin. With a melee weapon, right-click is **guard**. Guarding just before a hit (within 0.2 s) is a **parry**: the enemy is staggered and the next hit deals ×2.
- **Lock-on:** L toggles it (or Mouse 4); soft lock-on is automatic. Middle-click and double-click are never used (browsers use them for autoscroll and text selection).
- **Stealth:** crouch (Z, hold or toggle) in tall grass, mangroves or mist. A **takedown** (E from behind, unseen) is instant on normal enemies.
- **Alarm bells:** each outpost has 1–2. An officer who reaches one calls 4 reinforcements. Cutting a bell's rope (E) disables it.
- **Allies:** freed villages have defenders. Unity adds more allies to outposts on nearby islands that are not yet freed.
- **Defeat:** at 0 Vitality, the "The resistance endures" interlude plays and you wake at the last fire or harbor with full Vitality and a 3 s guard. Progress is never lost. A boss fight restarts at its last phase.

### 6.3 Weapons and powers

**Weapons (key 5 or the scroll wheel; keys 1–4 hold charms and supplies that run out).** Each tier upgrade (8.4) adds +25% damage.

| # | Weapon | Type | Damage | Range | Special | Unlock |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Tidecall Staff** | Spirit | 24 / cast (4 Spirit) | 46 m | Hold: Tidal Surge ring, r 10.5 m, ×1.85. Charged ring puts out fires and forms the Tide Wall (2-2). Choose it again for **Stormsong mode** (after 2-7): lightning chains to 3 targets, 18 each, 8 Spirit. | P-3 |
| 2 | **Macana War Club** | Melee | 42 | 2.5 m | Cleave; breaks armor in 3 heavy hits | Start |
| 3 | **Azagaya Spear** | Melee / thrown | 34 | 3.2 m; javelin 30 m | Aim with right mouse and release a held attack to throw a javelin (50 damage; pick it up again) | Start |
| 4 | **Guayacán Bow** | Ranged | 38 | 72 m | Fire arrows (crafted) set sails and fire pots alight | 1-4 (Arani's gift) |
| 5 | **Pedernal Dagger** | Melee | 22 | 1.8 m | 34% critical chance; silent takedowns; ×1.5 damage from behind | 1-3 |
| 6 | **Sunfire Atlatl** | Ranged | 52 | 84 m | Pierces armor | Questline "Armory of Obsidian" (Tibán), after 3-6 |
| 7 | **Toledo Sabre** | Melee | 48 | 2.6 m | Parry window +50% | 3-4 |

**Powers**

| Power | Input | Effect | Cost / cooldown | Unlock |
| --- | --- | --- | --- | --- |
| **Sunburst** | Q | 58 damage in r 12.5 m, knockback 14, then a 4.5 s solar shield (−75% damage taken). Cage Shades take ×3 damage. | 9 s cooldown | 1-1 |
| **Conch Call** | R | Heals 35% of max Vitality, +45 Spirit, full Stamina; heals allies within 38 m | 14 s cooldown | 1-9 |
| **Spirit Vision** | T | Highlights things within 40 m for 5 s | 6 s cooldown | P-3 |
| **Deep Breath** | Passive | 90 s underwater; underwater sprint | — | 2-3 |
| **Tide Step** | C | Dodge; dash across water | 18 Stamina | 2-3 (dodge from the start) |
| **Unbound Storm** | X | Wind and lightning in r 30 m, 200 damage; knocks enemies off cliffs and decks | Needs a full **Storm meter**, which fills from kills (+4), parries (+8) and perfect dodges (+6; a dodge started within 0.15 s before a hit) | 3-7 |

**Resources:** Vitality (base 120), Spirit (base 100; Tidecall costs it; it regenerates 4/s out of combat), Stamina (100), Storm meter (100).

### 6.4 The Parley Conch

At an outpost you have not attacked yet, stand at the edge of its alarm range and **hold E** to blow the parley conch. The officer comes out under a white cloth and weighs your **Renown**: how many outposts and islands you have freed nearby, shown on the HUD as a ring of fires.

- **Renown high enough:** he trades. The captives walk free, the garrison marches to its boats and the outpost counts as freed (no kill XP, but the full outpost reward and Unity).
- **Renown too low:** he refuses and rings the bell himself. The whole garrison is alerted.
- Inquisition officers and the Salt Baron's men never parley (the HUD shows a crossed conch).

The Renown needed rises each act, so parley rewards liberating a region thoroughly; it is not a skip button. Ibarra's bridge duel (3-4) is a scripted story duel, not part of this system.

### 6.5 Outposts

There are 13 outposts: Sand Point on the main path (1-3) and 12 optional ones, two per settled island. Story sites (camps, batteries, salt pans) are built from the same parts but belong to their missions. Each outpost has:

- 6–12 enemies from that island's roster, 1 officer and 1–2 alarm bells
- 0–3 captives (freeing them gives XP)
- A supply chest (guaranteed). Some outposts hold a caged zemí: you free it and carry it to its home shrine, never to your inventory.
- **When freed:** the flag is raised, villagers move in, and the outpost becomes a fast-travel point and a resupply stall; an optional outpost also adds 1 Unity

### 6.6 Sailing and naval combat

| Vessel | Seats / crew | Speed (full sail) | Hull | Weapons | How you get it |
| --- | --- | --- | --- | --- | --- |
| Canoe | 1–2 | 11 m/s | 60 | Bow from the canoe | Any village pier |
| **Tide-Runner** (outrigger) | 1–3 | 14 m/s | 120 | Ram, fire pots, bow | 1-5 |
| War canoe | 12 paddlers | 12 m/s | 200 | Ram, allied archers | Ship upgrade (Arani, Act II) |
| Launch (enemy) | 6 | 9 m/s | 150 | Swivel gun | Board and take one |
| **Free Tide** (caravel) | Crew 18–30 | 10 m/s | 600 | 2 lombards per side, bow swivel gun | 2-6 |
| Galleon (enemy) | — | 7 m/s | 1,400 | 6 cannons per side | Can be sunk; boarding a galleon is a set piece |
| *La Soberbia* (flagship) | — | — | — | — | Final battle only |

**Controls at sea:** W/S sail up or down (three sail levels), A/D steer, Shift full sail. **Q/E fires the port or starboard broadside** at the helm of the Free Tide (a 6 s reload). F fires the swivel gun or the bow. Space braces for impact (−50% ramming damage). **Boarding:** bring the ships side by side under 4 m/s and hold G to throw grapples. Sunburst and Conch Call are disabled at the helm. The fight then moves to the enemy deck, and taking the helm captures the ship.

**Ship upgrades (Arani; paid in hardwood, cotton cord, guanín and powder)**

| Upgrade | Tiers | Effect |
| --- | --- | --- |
| Hull planking | 3 | +200 hull per tier |
| Sails (woven by Nima) | 3 | +1 m/s per tier |
| Ram | 2 | +50% ramming damage per tier |
| Fire pots | 2 | Burning damage over time; tier 2 doubles the area |
| Lombards | 3 | +20% damage and −1 s reload per tier |
| Crew quarters | 2 | +6 crew per tier (more crew boards faster) |

**Crew:** freed captives and village volunteers. Crew size (up to 30) speeds up boarding and repairs. Crew members never die permanently; they are "wounded" and come back after resting at a fire.

### 6.7 Day, night and weather

- **Day:** 24 real minutes (16 day, 8 night). A new game starts at 07:40.
- **Night:** echoes are visible, Cage Shades are stronger, stealth is easier and the Dreamray flocks fly.
- **Weather:** clear, golden, breeze and mist, plus **storm, which is locked until 4-1** (the Quiet, 3.4). After the ending, storms enter the normal cycle (about 15% of the time) with big waves and lightning.
- **Resting:** at any village fire, choose the hour to wake (canon). This restores Vitality and Spirit.

### 6.8 Fast travel

Allowed to: freed harbors, freed outposts, awakened sun courts and the lit West Lantern and South Lantern. Not allowed during combat or at sea within 100 m of an enemy ship. After travel you have a 2 s guard. The Free Tide comes with you, anchored offshore.

### 6.9 Key bindings (browser-safe)

One table per context; each key means one thing in a context. Everything can be remapped (saved in `bindings`, 9.4); a remap is refused if the key is taken in the same context or reserved.

| Context | Bindings |
| --- | --- |
| On foot | WASD move · Shift sprint · Space jump/glide · C dodge (Tide Step) · Z crouch · left mouse attack (hold = heavy) · right mouse aim or guard · F Tidecall (hold = Surge ring) · Q Sunburst · R Conch Call · T Spirit Vision · X Unbound Storm · E interact (hold E = parley at an outpost) · L lock-on · 1–4 charms and supplies · 5 or wheel weapons · V first person |
| Swimming | WASD swim · Shift swim sprint · Space rise · hold G dive · C water dash (after 2-3) · E interact |
| At sea | W/S sails · A/D steer · Shift full sail · Q port broadside · E starboard broadside · F swivel gun or bow · Space brace · hold G grapple · E (at a pier) disembark |
| Menus and UI | Tab map (opens and closes; M too) · Y journal · I inventory · P pause · Esc release mouse / close menu · Enter confirm · Backspace back · hold Space or Enter 0.6 s to skip a scene |

**Reserved, never bindable:** Ctrl, Alt and Meta combinations, Esc (browsers use it to release pointer lock), F1–F12. Pointer lock is requested only from a "Click to play" overlay, never by an attack click; the game pauses on `pointerlockchange` and window blur. **Base code to change in M2:** `src/game/input.ts` maps left-click to cast and F to cast; left-click becomes attack.

---

## 7. Enemies, bosses and side content

### 7.1 Enemy roster

| Enemy | HP | Damage | Behavior | Counter | First seen |
| --- | --- | --- | --- | --- | --- |
| **Raider (rodelero)** | 70 | 11 melee | Sword and buckler; blocks frontal light attacks | Heavy attacks, flanking | P-3 |
| **Arquebusier** | 58 | 28 ranged (24 m) | Slow 4 s reload, then fires | Close the gap during the reload | 1-3 |
| **Crossbow marksman** | 60 | 18 (40 m) | Picks a high position | Bow, or climb to it | 1-4 |
| **Corsair** | 80 | 9 × 2 (fast) | Privateers; aggressive two-weapon combos | Parry | 1-5 (Cayama) |
| **Halberdier** | 115 | 18 (reach 3.4 m) | Sweeps that keep you out | Dodge in after the sweep | 1-7 |
| **Ironclad** | 145 + armor | 22 | Full plate; immune until the armor breaks | Macana, powder, Atlatl | 2-2 |
| **Officer** | 120 | 16 | Buffs nearby troops (+15% damage); runs to bells | Kill first, or parley (6.4) | 1-3 |
| **Inquisitor-Alchemist** | 140 | 20 fire, over an area | Throws fire flasks; shields nearby Cage Shades | Interrupt with the bow | 3-2 |
| **Cage Shade** | 90 | 15 spectral | Only spirit damage, Sunburst or sunlight hurts it; it fades in daylight | Tidecall, Sunburst | 1-6 |
| **Sailor crew** | 50 | 9 | Fights on decks; repairs the ship if left alone | Kill first when boarding | 1-4 |

Enemy damage scales with the act: ×1.0 in the Prologue and Act I, ×1.25 in Act II, ×1.5 in Act III and ×1.75 in Act IV. HP scales by the same factor. There is **no** per-level scaling, so returning to early islands feels powerful.

### 7.2 Unlock calendar

Use this to check the rule that something new arrives every 10–15 minutes.

| Mission | New thing |
| --- | --- |
| P-1 | Canoe, race |
| P-3 | Tidecall, the landing system, Spirit Vision |
| 1-1 | Climbing, Sunburst, sun courts, flashbacks |
| 1-2 | Sailing at sea |
| 1-3 | Stealth, the alarm system, outposts, the Dagger |
| 1-4 | Naval skirmish, the Bow |
| 1-5 | Boss fight on a ship, Tide-Runner, ship upgrades |
| 1-6 | Cage Shades, spirit puzzle, rainforest |
| 1-7 | Open-ended camps, crafting, the Parley Conch |
| 1-9 | Conch Call |
| 2-1 | Sailing under artillery |
| 2-2 | Powder kegs, Ironclads, the Tide Wall |
| 2-3 | Diving, Deep Breath, Tide Step |
| 2-4 | Fisher songs; Yanel joins |
| 2-5 | Rescuing captives |
| 2-6 | Capturing ships, caravel broadsides, crew |
| 2-7 | Stormsong |
| 2-8 | Night chase |
| 2-9 | Captivity and escape |
| 3-1 | Long vertical climbs |
| 3-2 | Star puzzle |
| 3-3 | Chain-anchor boss, corrupted water |
| 3-4 | Story duel, a choice |
| 3-6 | Frigate Cloak, echo memories |
| 3-7 | Unbound Storm |
| 4-1 | Storm weather, battle in the hurricane |

### 7.3 Bosses

| Boss | Mission | HP | Phases | Signature |
| --- | --- | --- | --- | --- |
| **Captain Vela** | P-3 | 220 | 1 | A slow, heavy captain who teaches dodging |
| **The Red Corsair** | 1-5 | 520 | 2: shore, then his burning ship | Pistol shot (telegraphed by the flash), fire trails |
| **The Ash Warden** | 1-7 | 640 | 2: fire pots, then the burning mill (quench the fires with the Tidecall ring) | The environment is the weapon |
| **Capitán Herrera** | 2-2 | 900 + 300 armor | 2: armor, then the cannon (Tide Wall) | Armor break with a keg or heavy weapon |
| **The Salt Baron** | 2-6 | Galleon 1,400 / Baron 700 | 2: naval, then a deck duel | Never parleys; throws salt to blind you |
| **The chains of the Bound Zemí** | 3-3 | — (4 anchors × 150) | 1 | The zemí never attacks and is never harmed; chains and acolytes are the threat |
| **Fray Toribio** | 3-3, 4-4 | 1,100 / 600 | 2 + 1 | Fire flasks, salt circles, corrupted water |
| **Captain Ibarra** | 3-4 | 1,000 | 1 duel | Clean parry windows; honorable (no adds) |
| **The Storm Herald** | 3-7 | 2,000 | 3: wind, rain, the eye | Lightning you can reflect with Stormsong |
| **Valderrama** | 4-5 | 2,400 | 3: rapier and guards, the magazine race, the eye on the deck | Pistol feints; Araya joins in phase 3 |

### 7.4 Side content overview

| Activity | Count | Avg. time | Total | Reward |
| --- | --- | --- | --- | --- |
| Optional outposts | 12 | 8 min | 96 min | XP, guanín, captives, 1 Unity each |
| Optional sun courts (climbing puzzles) | 2 (Cayama, Maruva) | 6 min | 12 min | Court reward, 2 Unity each |
| Questlines (7.5) | 8 | 10 min | 80 min | Unique rewards, 3 Unity each |
| Lost flotilla cargo | 18 | 4 min | 72 min | Every 3 chests → a sun knot; guanín |
| Zemí returns (optional) | 16 | 3 min | 48 min | 0.5 Unity each; the shrine's village celebrates. No item or stat reward. |
| Echoes | 12 | 2 min | 24 min | Memories (lore), +5 max Spirit each |
| Fisher song fragments | 10 | 3 min | 30 min | Each complete song (2 fragments) gives 1 sunstone and a codex page |
| Canoe races | 5 | 3 min | 15 min | Sail parts |
| Batey ball game (Aroa) | 3 rounds | 5 min | 15 min | Ballplayer's Wristband (a relic) |
| Fleet bounties (naval) | 6 | 8 min | 48 min | Ship parts, guanín, 1 sunstone each |
| Fauna journal | 7 species | — | 15 min | Codex, Sunbird charm |
| Legends | 3 | 15 min | 45 min | Unique rewards (7.7); the two post-game legends give 1 sunstone each |
| **Total** | **~102** | | **500 min (8 h 20 min)** | Most players do about 4–5 h of it along the way |

### 7.5 Questlines

These are adapted from the Araya iteration's chief stories and given to the new elders. Each is 2–3 steps.

| Questline | Elder | Steps | Reward |
| --- | --- | --- | --- |
| A Meal for the Watch | Toaro (Aroa) | Gather 3 guava, cook casabe at the fire, feed the night watch | Sun knot |
| Crossing the Channel | Arani (Cayama) | 4 cotton cord, then race the new canoe across the passage | War-canoe blueprint |
| Bitter Leaves | Nima (Maruva) | 4 healing leaves, then defend the healers from shades at night | Bija Salve recipe ×2 |
| Signs in the Stone | Tona (Itabo) | 3 greenstone, then carve the names of the freed ports (puzzle) | Sun knot |
| Stars in the Shallows | Keru (Guaní) | 5 spirit pearls to mark the safe channel, sailed at night | Sail tier 2 |
| The Missing Notes | Yanel (after 2-4) | 3 queen conch, then teach the children a fishers' work song (a rhythm mini-game) | Fisher song fragment |
| A New Pattern | Oyaní (Itana) | 5 spiral shells, then weave a necklace for the Star Temple | Sun knot |
| Armory of Obsidian | Tibán (Aroa) | 4 obsidian shards (from the Ceniza slopes, after 3-6), then test the atlatl on targets | **Sunfire Atlatl** |

### 7.6 Fleet bounties

Six named fleet officers sail fixed routes once their act unlocks: the **Iron Vicar** (Act I), **Captain Bruma** (Act I), **Commodore Vega** (Act II), **Inés of the Veil** (Act II, sails in mist), the **Pale Envoy** (Act III, flies a false truce flag) and **Admiral Ortes** (Act III, a two-galleon escort). Defeating each one gives ship parts and a codex page.

### 7.7 Legends (post-Act III or post-game)

| Legend | Where | Encounter | Reward |
| --- | --- | --- | --- |
| **The Ghost Galleon** | Wreck Shoal clues → the Outer Trench | Three clues; a spectral galleon battle at night | Valderrama's lost treasure (guanín), Ghost Sails (a cosmetic) |
| **The Trench Serpent** | Outer Trench, on a stormy night (post-game) | A spirit test, not a kill: survive and reflect its lightning | The Serpent's Scale (+30% Unbound Storm damage) |
| **The Dreamray Flock** | Lost Orchard → follow the rays over the hills at night | Follow the flock to a hidden court | A secret sun court (+20 Vitality) |

### 7.8 Post-game: Open Waters

After 4-6: free roam, with storms in the weather cycle. Unfinished side content stays available. Araya's Mantle outfit unlocks. If Araya lives, she sits at the Aroa fire and has new lines about every island. **New Game+:** keep weapons, tiers and the Tide Path; enemies ×2.0.

---

## 8. Progression and economy

### 8.1 Experience and levels

- XP to the next level = 120 + (level − 1) × 95. The **level cap is 30**.
- Each level gives +18 max Vitality, +12 max Spirit and a full restore.
- XP sources: kills (raider 30, heavy or Cage Shade 55, officer 70, boss as listed in the missions), missions, outposts (100), communes (75) and discoveries (25 per new island).

### 8.2 Permanent stats

| Source | Count | Gain |
| --- | --- | --- |
| Sun courts | 7 (plus 1 secret, 7.7) | The **court reward**: +20 max Vitality and 1 sunstone each |
| Spirit communes (Mist Heron, Reef Guardian, Laughing Ray, the echoes of Ceniza) | 4 | +15 max Spirit each |
| Echoes | 12 | +5 max Spirit each |
| Sun knots (3 questlines, plus 1 for every 3 cargo chests) | 9 | +5 max Vitality each |

### 8.3 The Tide Path (skill tree, paid in sunstones)

There are **37 sunstones**: 16 as main-mission rewards, 8 from sun courts (5 of them on the main path), 5 from complete fisher songs, 6 from fleet bounties and 2 from post-game legends. The tree costs **35**. The main path alone gives 21 sunstones, 60% of the tree; doing everything fills it with 2 to spare.

| Branch | Node (cost) |
| --- | --- |
| **Wave** (Tidecall) | Wider Surge (1) · Undertow: the Surge pulls enemies in (2) · Riptide: +30% damage to enemies in water (2) · Tide Wall lasts 2 s longer (2) · Breaker: knocks enemies off ledges (3) |
| **Sun** (body) | +25 Stamina (1) · Sunburst cooldown −2 s (2) · Climb costs −30% Stamina (2) · Solar shield +2 s (2) · Second Sun: Sunburst can be used twice in a row (3) |
| **Storm** (after 2-7) | Stormsong chains to 4 targets (2) · Unbound Storm meter fills +25% faster (2) · Lightning parry: a parry releases a chain (3) · Eye of Calm: slow time 30% for 3 s after a dodge (3) |
| **Sea** (after 2-6) | Broadside reload −1 s (1) · Grapples from 6 m (2) · Crew heal on boarding (2) |

### 8.4 Crafting (Nima's loom, Tibán's workshop)

| Recipe | Ingredients | Output |
| --- | --- | --- |
| Casabe Bread | 2 yuca root | Restores 55 Vitality |
| Bija Healing Salve | 2 healing leaf, 1 cotton cord | Restores 40 Vitality over 6 s |
| Pearl Tonic | 1 spirit pearl, 2 healing leaf | Restores all Spirit |
| Feathered Arrows ×12 | 1 hardwood, 1 cotton cord | Arrows |
| Fire Arrows ×6 | 6 arrows, 1 powder | Ignite sails and fire pots |
| Powder Keg | 3 powder, 1 hardwood | Siege tool: 300 damage in r 6 m; breaks armor and chains |
| Weapon tier +1 (×3 tiers) | Hardwood or obsidian or Toledo steel, plus guanín (40 / 80 / 140) | +25% damage |

### 8.5 Items and prices (the only price table)

| Item | Type | Sell | Buy |
| --- | --- | --- | --- |
| Wild guava | Food (+24 Vitality) | 2 | 5 |
| Casabe Bread | Food (+55) | 6 | 14 |
| Healing leaf | Herb (+16) | 3 | 7 |
| Bija Healing Salve | Medicine | 12 | 28 |
| Pearl Tonic | Restores Spirit | 15 | 35 |
| Yuca root | Material | 2 | 5 |
| Cotton cord | Material | 3 | 7 |
| Hardwood | Material | 4 | 10 |
| Obsidian shard | Material | 8 | — (gathered on Ceniza) |
| Greenstone | Material / trade | 10 | 24 |
| Queen conch | Trade | 6 | 14 |
| Spiral shell | Trade | 4 | 10 |
| Spirit pearl | Relic (restores Spirit) | 20 | 48 |
| Black powder | Material (enemy drop) | 5 | 12 |
| Toledo steel | Material (officer/boss drop) | 15 | — |
| Feathered Arrow | Ammo | — | 2 each, or 20 for 12 |
| Sun knot | Relic (+5 max Vitality) | — | — |
| Sunstone | Tide Path currency | — | — |
| Guanín | Currency | — | — |
| Powder Keg | Siege tool (crafted) | — | — |
| Ship parts | Ship upgrades (from bounties) | 10 | — |
| Sail parts | Sail upgrades (from canoe races) | 6 | — |
| War-canoe blueprint | Unlocks the war canoe at Arani's | — | — |
| Heron Plume, Ballplayer's Wristband, Sunbird charm, Serpent's Scale | Relics, one each (7.4, 7.7) | — | — |

Zemís are never items (12.1).

Merchants sell only the "Buy" items for their island's specialty: Aroa sells food; Cayama, hardwood; Maruva, cord, leaves and salve; Itabo, greenstone; Guaní, pearls and conch. **Barter** (canon) stays: any merchant takes a 2:1 trade in items of similar value.

### 8.6 Unity (the ending score)

Unity is 0–100. It is shown in the journal as a ring of fires.

| Source | Each | Max | On the main path |
| --- | --- | --- | --- |
| An island freed (its `*_free` flag: Aroa, Cayama, Maruva, Itabo, Guaní, Itana) | 5 | 30 | 30 |
| The Council of Caciques meets (3-8) | 10 | 10 | 10 |
| A sun court awakened (7 courts; the secret court gives none) | 2 | 14 | 10 |
| An optional outpost freed | 1 | 12 | 0 |
| A questline finished | 3 | 24 | 0 |
| A zemí returned to its shrine (20: 4 in 3-1 and 3-2, 16 optional) | 0.5 | 10 | 2 |
| **Total** | | **100** | **52** |

The best ending needs **70**: the main path plus about 18 points of side content (for example six questlines, or the optional outposts and courts). It rewards exploring without demanding everything. Unity also scales the allied fleet in 3-8 and 4-1 and the allied fighters in 4-3 (within the budget in 10.1). Every source is a flag or a counted id in the save (9.2, 9.4).

---

## 9. Data and engine contracts

### 9.1 Mission data shape

Missions live in `src/game/data/missions.ts` as data, not code:

```ts
{
  id: "1-5",
  act: 1,
  title: "The Boatbuilders' Gamble",
  island: "cayama",
  giver: "arani",
  estMinutes: 12,
  requires: ["met_arani"],               // flags
  steps: [
    { id: "defend", kind: "waves", site: "cayama_shipyard", waves: [5, 6] },
    { id: "boss", kind: "boss", boss: "red_corsair" },
    { id: "ibarra", kind: "scene", scene: "ibarra_arrives" },
  ],
  rewards: { xp: 140, sunstones: 2, unlock: ["tide_runner", "ship_upgrades"] },
  sets: ["cayama_free", "ibarra_met"],
}
```

The step kinds are `talk`, `goto`, `collect`, `waves`, `boss`, `scene`, `outpost`, `commune`, `dive`, `race`, `puzzle`, `naval`, `choice`, `escort`, `chase`, `escape`, `ambush`, `breach`, `survive` and `scout`.

The other data files use these shapes:

```ts
type Enemy   = { id: string; hp: number; dmg: number; range: number; armor?: number; weakness: string[]; ai: string; drops: string[] }
type Boss    = { id: string; hp: number; phases: { untilHpFrac: number; moves: string[]; adds?: { enemy: string; n: number }[] }[] }
type Outpost = { id: string; island: string; enemies: { enemy: string; n: number }[]; officer: string; bells: number; captives: number; zemi?: string; parley: boolean; flag: string }
type Item    = { id: string; type: string; sell: number | null; buy: number | null; stack: number; sources: string[]; uses: string[] }
``` Every mission must be completable from the data alone; no mission-specific code paths except `scene` scripts.

### 9.2 Flags

Every flag in section 4 is a string in `journey.flags: string[]`. The story flags: `p_festival_done, p_drowned, p_tideborn, aroa_harbor_free, court_aroa, council_called, aroa_free, met_arani, cayama_free, ibarra_met, met_nima, spirit_heron, maruva_free, quiet_noticed, council_three, sairo_gone, sairo_stung, met_tona, itabo_free, court_itabo, spirit_reef, vision_chests, knows_cage, yanel_joined, met_keru, guani_free, ship_caravel, spirit_ray, court_guani, sairo_betrayal, knows_araya_alive, iri_gone, met_oyani, court_itana, zemi_unbound, toribio_escaped, itana_free, ibarra_ally, ibarra_dead, iri_returned, sairo_ally, sairo_exiled, court_ceniza, echoes_heard, herald_pact, council_full, sairo_dead, liani_free, araya_free, toribio_dead, valderrama_dead`.

Side-content flags follow patterns: `court_cayama`, `court_maruva`, `court_secret`, `outpost_<id>_free`, `quest_<id>_done`, `zemi_<id>_returned`, `song_<id>_done`, `bounty_<id>_done`.

**Rules:** `ibarra_ally`/`ibarra_dead` and `sairo_ally`/`sairo_exiled` are exclusive pairs. `sairo_dead` needs `sairo_ally` and `ibarra_dead`.

### 9.3 Dialogue

- Each NPC has `lines` keyed by the **latest flag that applies**. Elders have a new line after every main mission, so the world reacts to progress.
- Choices are two buttons. The choice is recorded as a flag; nothing else.
- **Scenes** are camera cards: a sequence of `{ camera, speaker, line, durationMs }` played with letterboxing. They can be skipped by holding Space or Enter for 0.6 s, after which a summary card shows. Esc never skips (6.9).

### 9.4 Save

- Key `tideborn:sovereign:journey:3`. The value is a `JourneyV3` object with `schemaVersion: 3`, `flags`, counted ids (outposts, zemís, songs, bounties, cargo), `inventory`, `vault`, `hold`, `ship` (type, name, upgrade tiers, crew), `stats`, `tidePath`, `unity`, `difficulty`, `settings`, `bindings`, `playtimeMs` and `missionTimes`.
- Autosave every 30 s, on pause and on `pagehide`; flag changes save after a 250 ms debounce.
- **Migration:** import `tideborn:united:journey:2`, `tideborn:journey:1` and `araya.v1` through a `legacyFlagMap` table (old flag → new flag, or dropped). Map freed islands and courts by name (Yara → Aroa) and keep playtime.
- **Validation:** unknown flags and out-of-range numbers are rejected. Before starting fresh, copy the raw string to `tideborn:sovereign:journey:3:corrupt:<timestamp>`, show a toast, and hold autosave until the player confirms. Never delete the old keys.
- Pacing telemetry (section 11): `missionTimes: { [id]: { startedAt, finishedAt, deaths } }`.

---

## 10. Milestones and acceptance checks

| # | Milestone | Done when |
| --- | --- | --- |
| M1 | Canon cleanup | Every name in section 2 is changed throughout the code, UI and save migration. A search for `Yara`, `Hatuey`, `Anacaona`, `Caonabo`, `Guarionex`, `Agüey`, `Borikén`, `Boinayel`, `Cohoba`, `Guabancex`, `Coabey`, `Mabuya`, `hupia`, `Hurakán`, `Ciguapa`, `Güije`, `Turey`, `Tamaya`, `Bayo`, `Kairo` or `Salazar` finds no player-facing text. |
| M2 | Core systems | Climbing, stamina, dodge, parry, the 7 weapons, the 6 powers and the 10 enemy types work in a test arena. A lint fails the build if a damage, cost or price number is typed in `src/systems` or `src/ui` instead of read from data. |
| M3 | Sailing | The 5 player vessels, broadsides, ramming, boarding, capturing a ship and crew all work. A launch can be captured in under 2 minutes. |
| M4 | Quest engine | Data-driven missions, flags, dialogue keyed by flag, scenes and the journal all work. The campaign check (11.2) runs the Prologue headless. |
| M5 | Prologue and Act I | Missions P-1 to 1-9 can be played end to end. Median playtime is 110–130 min across 5 fresh playtests (exported `missionTimes`). |
| M6 | Act II | 2-1 to 2-9. The escape sequence and the naval boss work. |
| M7 | Act III | 3-1 to 3-8. Both choices branch correctly; Unbound Storm works. |
| M8 | Act IV and endings | 4-1 to 4-6. All 8 reachable ending combinations render (4.5). |
| M9 | Side content | Everything in 7.4 to 7.7. Unity reaches 100 in a full run. |
| M10 | Polish | Pacing pass (11.1), every option in 12.3 working, and the budget in 10.1 met. |

### 10.1 Performance budget

| Item | Budget |
| --- | --- |
| Active simulated actors (enemies, allies, crew, fauna) | ≤ 120; Unity allies beyond the cap are background figures |
| Simulated ships | ≤ 12; the rest are proxies |
| Islands | Full detail on the nearest 2; wild islands and skerries as ≤ 2k-triangle proxies beyond 500 m |
| Draw calls | ≤ 1,500 |
| Storm particles | ≤ 8,000 |
| Vault zemís (4-4) | 12 interactive cages; decorative ones as one instanced mesh |
| Device pixel ratio on "Balanced" | Capped at 1.5 |
| **Pass** | p95 frame time ≤ 16.7 ms at 1920×1080 "Balanced" on one named reference laptop, recorded in the check output |

---

## 11. Checks and pacing

### 11.1 The 5-hour target

- Record `missionTimes` in every save (9.4). In Settings → Gameplay, an **"Export playtime"** button downloads them as JSON.
- **Pass:** across at least 5 fresh Normal playthroughs that skip optional content, the main path takes **≥ 5 h 00 min** (median), and no single main mission exceeds 2× its `estMinutes`.
- If a run comes in under 5 h, **add content, not friction.** Add an optional outpost on the main route, a sea encounter or a longer scene. Never slow down movement or pad enemy HP.

### 11.2 Automated checks (extend the base's tools)

- `tools/campaign-check.mjs`: run every mission headless from data, asserting that its required flags are set, its rewards are given and its `sets` flags appear. All 8 reachable ending combinations must resolve, and the unreachable flag pairs must be rejected.
- `tools/check.mjs`: screenshot each act's key scenes at 1920×1080 and 390×844.
- `tools/edge-check.mjs`: save, load, migrate the old keys, corrupt a save (it must recover), go offline (it must keep running).
- A data lint: every `requires` flag is set by an earlier mission; no item without a source or a use; no price defined in two places; no zemí in any loot table, shop, inventory or stat reward.

---

## 12. Rules: culture, originality, accessibility

### 12.1 Cultural respect

- The archipelago, people and spirits are **fictional and inspired by Taíno culture**. The Taíno are Indigenous peoples of the Caribbean, and their descendants and communities are alive today. Keep the existing in-game disclaimer and the field-guide link to the museum resource.
- **Don't** name fictional characters after real historical people (section 2 lists the renamed ones) or after places or deities.
- **Don't** make a real deity or sacred practice a monster, a loot item or a buff. Zemís are treated as sacred: you free them and return them, and you never destroy, sell or equip them. The Storm Herald is an invented spirit of the caged storm. The data lint (11.2) enforces the zemí rule. All spirits in this game are invented (Mist Heron, Laughing Ray, echoes, Cage Shades, the Storm Herald); do not swap in figures from real folklore. Sun courts are invented places. The festival areíto in P-1 is shown with respect as a scene, never as a mini-game.
- Use Taíno words for everyday objects and places (bohío, caney, batey, conuco, casabe, canoa, guanín, areíto) with a glossary in the codex.
- Show the violence of the invasion (captives, burning) with restraint. No torture on screen, no slurs, and no "noble savage" or "bloodthirsty native" tropes. The islanders are people with politics, quarrels, humor and expertise.
- **Before release:** have the story, names and art reviewed by a cultural consultant from Caribbean Indigenous communities.

### 12.2 Originality

- Take only **genre lessons** (1.3). Don't take names, story beats, characters, maps, UI layouts, music, sound effects or named mechanics from any existing game.
- Rename anything that collides with a well-known game's proper nouns. "Yara" is the example already fixed; section 2 lists the second-pass renames. Before release, run a name and trademark search on every character, island and ship name (Amana, Aroa, Itabo and Valderrama included).

### 12.3 Accessibility

- Subtitles on by default, with a speaker name and size options. Subtitles stay readable (at least 16 CSS px) in the 390×844 screenshot check. Touch controls are out of scope for now.
- Controls can be remapped (6.9); hold actions can be switched to toggles. Reserved browser keys can never be bound.
- A colorblind-safe palette for enemy and ally markers (shape plus color).
- Difficulty: **Story** (enemy damage ×0.5, unlimited dodge), **Normal** and **Hard** (×1.5, no regeneration in combat). It can be changed at any time.
- Options to reduce camera shake and motion blur, and a "Skip puzzle" option after 3 failed attempts (for the heron tracks, the star-stones and the songs).

---

## 13. What to port from each iteration

| From | System | Destination in the base |
| --- | --- | --- |
| **hyper-realistic-aaa-game-expansion/** (base) | Two-phase landings, sun courts, reef guardian, atlas pins, deterministic campaign check, save migration, single-file build, the 61 shipped assets | Keep; extend to 8 islands |
| **hyper-realistic-game-expansion/** (Araya) | 18 wild islands with cargo, analytic height function (`altitude`/`ground`), chief stories (→ elder questlines), barter market, rest at the fire until a chosen hour, fauna journal (Dreamray, Sunbird), Stormsong unlock, voyage simulation | `world/islands.ts`, `data/questlines.ts`, `systems/rest.ts`, `data/fauna.ts` |
| **hyper-realistic-aaa-game-expansion-1/** (Sovereign Isles) | Weapon roster and charge attacks, the Conch Call, leveling formula, enemy roster (rodelero, arquebusier, halberdier; its Mabuya becomes the Cage Shade), capturing ships (boarding is new work), backpack / vault / ship hold storage, codex categories, PBR material upgrade in `src/game/assets.ts` | `systems/combat.ts`, `systems/naval.ts`, `data/enemies.ts`, `ui/Codex.tsx` |
| **develop-ultra-realistic-aaa-game/** | Dodge (C), Spirit Vision (T), its Hurakán ultimate (becomes the Unbound Storm), the volcano and fortress biomes, and its volcano island Coabey (becomes Ceniza). Weather, time of day and weapon tiers exist there only as save fields: build those systems new. | `systems/vision.ts`, `systems/weather.ts`, `data/recipes.ts`, `world/biomes.ts` |

**Leave behind:** the Postgres save backends and the Next.js API routes (the campaign is offline), `Yara`, and any duplicated price or stat tables.

### 13.1 New assets needed

| Asset | Notes |
| --- | --- |
| Ibarra, Valderrama, Toribio | Unique character models (the plumed helmet, the governor's coat, the friar's habit) |
| Araya (captive and freed versions), Sairo, Liani, Iri, Toaro | Unique faces and outfits; Araya's Mantle outfit for Amana |
| The Storm Herald | A large serpent of wind and water with particle-heavy coils |
| Mist Heron, Laughing Ray, echoes, Cage Shade | Spirit shaders: emissive and translucent |
| Sunbird, Dreamray | Their own models (fixes the Sunbird-as-parrot bug) |
| Galleon, war canoe, *La Soberbia*, Tide-Runner | Vessels with damage states (torn sails, fire) |
| Fuerte Hierro kit | Walls, gate, water gate, Customs / Rampart / Signal district pieces, magazine, vault |
| Props | Cannons, salt pans, iron chests, zemí cages, chains, alarm bells, powder kegs, star-stones, petroglyph panels |
| Audio | Wind and storm layers (locked until 4-1), areíto drums, a conch blast, lombard fire, a Herald voice motif |

The Blender pipeline in the base's `tools/` (Blender 4.2.13 per `checks/blender-passes.json`; not needed at runtime) can generate these the same way it generated the shipped models.
