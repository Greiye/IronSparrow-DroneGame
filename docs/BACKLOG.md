# Backlog

## Rendering / memory optimisation
1. ~~**Cache + instance machine meshes**~~ (done: Testudo/Wyvern/Hornet bodies baked once into vertex-coloured merged geometry, 3 draw calls each, shared materials) — Testudo (crawler), Wyvern (flyer), Hornet: build each body's geometry once, share it, and draw with `InstancedMesh` per type instead of a mesh tree per enemy.
2. ~~**Yeomen (mercs) on the instanced humanoid renderer**~~ (done: MercRenderer, one InstancedMesh per kit part and weapon part) — move merc figures onto the same batched/instanced soldier renderer the other humanoids use.
3. ~~**Shared FX geometry + material cache**~~ (done: shared ball/emp/rocket/bomb/grenade geometry; sprite quad no longer disposed per puff) — explosions, rockets, grenades and bombs reuse a handful of shared `BufferGeometry`s and a material cache (tint via uniforms/vertex colour), so `freeTree` disposes nothing per shot.
4. ~~**Instance static props**~~ (done: physics crates/barrels/bins/cones as one InstancedMesh per kind; static dressing was already merged) — parked cars, bins, crates, barricades and kit yard props as `InstancedMesh` per type (one draw call each) rather than merged or individual meshes.
6. ~~**Draw-call cut + prop culling + loading log**~~ (done: Smallfolk doors batched, frames merged into 2 meshes and leaves into 2 InstancedMeshes, was 6 meshes a door, ~420 calls; loot, Crown-Web junctions and cable pods drawn only within 55-110 m; animal packs, yards, water mines and lampreys tagged `userData.cullR` and moved to an unrendered layer when far (also leaves the shadow pass); main pass + shadows went from ~1,520 to ~760 draw calls in a medium ward. Mission props are shader-warmed behind the loading screen at start and on ward travel; the Loom cloud is sampled in the background (0.8 ms a frame) instead of on plug-in; the loading screen shows a timed boot log per stage.)
7. ~~**Draw-call cut, round 2**~~ (done: static city merged per 192 m tile instead of 128 m (−150 calls for +6% triangles; 256 m measured worse); vehicle body parts baked by look (car 9 meshes → 5); forge blight moss one InstancedMesh (was ~130 meshes); empty instanced batches (outlines, sigils, idle machine kinds) hidden while their count is 0 so no pass sets them up. Fixed-seed ward: ~760 → ~535 calls a frame. No shadow-casting lights exist, so there is no shadow pass to trim.)
8. ~~**Draw-call cut, round 3**~~ (done: humanoid machines and scavengers draw one mesh per material with part matrices in a texture (`src/enemies/partMesh.js`), lamps and loose props are drawn only near the camera and focus (`src/world/nearInstances.js`), and the shadow map refreshes every 3 m on foot and 10 m flying instead of 2 m. Average of 8 headings in a fixed-seed medium ward: 534 → 394 calls, 1.25M → 0.99M triangles; a shadow refresh adds 198 calls instead of 315.)
5. ~~**(Optional) Bake AO into vertex colours**~~ (done, per fragment instead of per vertex so tall facade quads don't smear: the shared building shader darkens walls over the first 1.6 m above each building's base and shades downward faces such as eaves, balconies and ceilings; plinths are left alone) — at arena build time, sample a cheap ambient-occlusion term (ground contact, inner corners, under overhangs) into the `color` attribute of merged geometry.

## Gameplay (planned, awaiting go-ahead)
- ~~**Breakable machine parts + part salvage**~~ — done: per-region part HP (head/armR/armL/legs). Head: blinded + short perception; gun arm: drops its weapon (melee fallback); off-arm: worse aim; legs: lamed. Salvage drops alongside scrap: sense-table (silver), actuator (scrap), Host gun.
- ~~**Gadgets**~~ — done (`src/game/gadgets.js`): Smoke pot (blocks machine sight), Rattler (lure), Snap-jaw (stun, lame, shears legs), Pavise (placed shield, blocks sight and fire, breaks). Issued at start and craftable anywhere from scrap (hold U). K uses, hold K cycles.
- ~~**Zipline + grapple**~~ — done: the Grapnel kit item. Aimed up/level it reels you to the hook and vaults the ledge (hook recovered). Aimed well below it strings a zipline you ride at once; the line stays 2 min and anyone can ride it from its top end (K with the Grapnel). Space lets go.

## Swarm lore hooks (awaiting go-ahead)
From [LORE.md: Rogue hosts](LORE.md#rogue-hosts-how-a-swarm-lives-with-no-master).
1. **(done, Witch-Static)** **Jammer gadget** — cuts the machines' mesh (the Song) in a radius: machines keep the Drill and the Claim but lose the Choir (no flush/regroup orders) and fall back to their Last Word. Loud: blinds your own tether and slate, and works worse the second time in a ward (LORE.md, "Witch-static cuts both ways").
2. **(done: shootable muster-mast; hold F with slate at its foot for false tasking)** **Mast hacking** — a ward's muster-mast (MQTT broker) is hackable: post false tasking to redirect a whole squad.
3. **(done)** **Firmware (catechism) age** — a version column in the slate's scanner list that hints at the working exploit.
4. **(done)** **Gossip delay** — alerts spread hop by hop between machines in range of each other instead of instantly; killing relays slows the news.
5. **(done, 30% of non-rival wards)** **Stale-writ ward modifier** — a ward whose host follows an old order: fixed guard posts, ignores noise until its pattern breaks.

## Burgh rework: scavengers, not camps (done)
Done: all 14. Scavenger crews (`mercs.js`) enter by exits, strip salvage, slip through Smallfolk doors, hide and flee from machines, and leave with a haul. Salvage (◈) pays silver. Workbench is a deployable kit (R packs it). Workbench tap opens the gunsmith: sight, rail, magazine and stock mods per crossbow (`gunsmith.js`), bought once in silver, persisted. Codex pane in the main menu.
1. **No human camps.** Remove fences, tents and camp compounds. All humans are out exploring and salvaging.
2. **Buildings with doors.** NPC scavengers open the doors and go through; the player cannot. This makes the city feel lived-in.
3. **Scavenger NPC behaviour.**
   - They watch for robots: crouch, go prone and check corners.
   - Spotted, they usually run and hide until the robots lose interest.
   - They avoid fighting. Their goal is to gather salvage and leave.
4. **Robots don't run.** Remove or cap the machines' run speed so they move at a deliberate walk.
5. **Player salvage.** Salvage nodes the player gathers, using the same pickups as the NPCs.
6. **Deployable workbench.** The workbench becomes an item the player places instead of a fixed camp prop.
7. **Map exits.** Remove the blue gate visuals. An exit is just an opening at the side of the map between two large towers.
8. **Moddable weapons:** sights, barrels, magazines and stocks, fitted at the workbench.
9. **Distance blur.** Depth-of-field or haze makes far enemies hard to read.
10. **Drone gates.**
    - Remove the flight-course gates.
    - Keep the circular rings that only the drone pilot can see, and give them a lore reason. Proposal: they are *Wardstone halos*, the old Host's ranging beacons. They still broadcast on the Song, and a Sparrow's receiver draws them as rings. Flying through one re-syncs its reckoning (see False Wardstone and UPG-12 in [HACKING.md](HACKING.md)).
11. **Main-menu wiki:** short lore pages for the setting, factions, machines, terms and tools, read from the docs.
12. **Crouch toggles by default** (`crouchMode: 'toggle'`).
13. **Tablet hands and arms:** fix the viewmodel's grip and arm pose on the slate.
14. **Pause the packet capture.** A pause/resume key on the slate freezes the packet list, like Wireshark's stop button.

## Hacking rework (design docs: [HACKING.md](HACKING.md), [SHEPHERD.md](SHEPHERD.md), [HACKER_TOOLS.md](HACKER_TOOLS.md))
Follows each doc's own scope plan.
- **H1. MVP** (done: `src/game/song.js` + slate hexes; tiers T0/T1 with catechism column, ward Trace that travels hop by hop to the mast (50 stirs, 100 musters hunters), hop-by-hop gossip, Ear-Trumpet eavesdrop (verses within 45 m read true, zero Trace), Borrowed Eyes (direct link only) and Ears, Forged Verse, False Claim, Witch-Static on the Song-Harp [G], Fever, claim auction (3 bidders, the rest drill)), from HACKING.md §14:
  - tiers T0/T1;
  - per-ward Trace with hop-by-hop gossip;
  - passive Eavesdrop at zero Trace;
  - Borrowed Eyes (R1 only) and Borrowed Ears;
  - Forged Verse, False Claim, Witch-Static and Fever;
  - Claim auction and Drill fallback;
  - tools: Slate, Ear-Trumpet and Song-Harp.
- **H2. Phase 2:**
  - done: T2 sealed machines (heavy, infiltrator; seal / catechism flaw / Joint-Tapper);
  - done: Seal-Theft and Signal Coffin (kit item);
  - done: seal rotation (Trace 75, every 6 min);
  - done: Stale Verse, Unbalancing, Watchdog Starve, Catechism Rollback, Friend-Sign (seal), Bus-Off (Joint-Tapper) as payloads;
  - done: the rest of the Hexes as payloads: Bell-Skew (drops the Song 45 s), False Writ (squad holds your mark; seal if a T2 is near), Honey-Mast, Sundering (halves fight 20 s, Harp), Dazzle (cone blind, Dazzler), False Landmark, Tremor-Lie (Thumper), Whisper and Gyro-Song (Whisper Horn), Stall (3.5%/s grind), Wakefulness, Forge-Queue Lie; new tools Dazzler, Whisper Horn, Tremor Thumper, Honey-Mast; the slate only offers Hexes the kit and link can render;
  - done: cunning-man tool slots in the loadout (Song-Harp, Ear-Trumpet, Joint-Tapper, Skeleton Key) with weight, power (deck recharge) and scent (heard radius) budgets; default is Pocket tier (Skeleton Key).
- **Campaign layer** (done: `src/game/roads.js`. At the postern the party picks one of three roads into the next ward: Eyrie's road always, two of Pilgrim's lane, Smugglers' way, drowned road, iron road, Hornet season, Under the Wyverns, and the Unbound path (only under 20 standing); each sets the ward's trials, bounty ×0.75–1.6 and standing. Cunning-man tools tiered by standing: Pocket always, Lance (Song-Harp, Whisper Horn, Tremor Thumper) at 0+ or Unbound, Eyrie bench (Honey-Mast) at 30+. Unbound at −40 or below: † items and Hollowing cost no standing, the Shepherd adapts one use sooner.)
- **Route map** (done: `src/game/route.js`, data in `roaddata.js`. At the start of a run the route to the Margrave is chalked as a node map: the postern, three columns of three nodes, then two roads into the Margrave's ward. Each node is a road (trials, bounty, standing) into a ward of a given mode (Close / Held / Sundered / Long Dark; the Margrave never in the Long Dark). Nodes join only to neighbours in the next column, so routes are planned: the whole map shows at every postern, the path walked drawn bright, and only joined nodes can be taken. Every column has the Eyrie's road; the second road to the Margrave always carries trials. Seeded; saved with the run and restored on resume. Host picks in co-op; clients get the ward through `mapnext`. Run log records each ward's mode.)
- **Phone with a gamepad** (done: Settings → Game. Touch controls: hide on pad input (auto) / hide while a pad is connected / always show. HUD layout: phone or full (desktop placement, phone-sized telemetry). Hide menu/fullscreen buttons. HUD scale 80–150%. Body classes `phone`, `pad-notouch`, `pad-full`, `pad-nonav`; a one-time toast points to the settings.)
- **Minimal phone HUD** (done: `body.hud-min`, on by default on phones; Settings → Game. Shooter-style: no boxes, small text on a shadow; the writ shows its name and one line; drone readouts one thin row; drone parts only when damaged; HP/BAT thin bars, bottom-left when the pad drives; slim intro card; faint narrow terminal feed. Selectors carry `html … #hud` to beat the terminal skin's `!important`.)
- **Sparrow orders box** (done: `#bird-orders`, on foot while a Sparrow is out: "Sparrow · awaiting orders / on sentry / engaging X / link lost / battery flat", distance, battery, other parked birds, and the orders it takes (T fly, O sentry; a tap or click on the box toggles Sentry, which has no pad button). First-time hint `parked`. Updated on the wall clock (150 ms), not per frame.)
- **Lance roles** (done: `src/game/roles.js`, picked in the loadout. Falconer: marks last ×1.5 and are called to the whole lance (`mark` message). Cunning-man: probes cost 30% less battery, trace climbs ×0.75, every hijack is called to the lance as a 12 s mark. Sapper: EMP radius ×1.25 and stun ×1.4, marked machines take ×1.15 more from the sapper's hand. Roles show as tags on the scoreboard. Role gear: Falconer's Hood-glass (aim down sights at a machine on foot for 0.5 s: marked and called), Cunning-man's Spare cell (deck recharges ×2), Sapper's Satchel (+2 grenades). Hand-off: a called mark broken by another lance-mate pays both 10 silver; "Best of the Lance" award; a first-time field note per role.)
- **Counter-Hexes + Eyrie standing** (done, HACKING.md Phase 2: `src/game/counterhex.js`; 12 upgrades in four slot kinds, each with its catch; † items spend Eyrie standing).
- **H3. Shepherd** (done, first cut: `src/game/shepherd.js`. Seeded guider tier per ward: G0 stale writ, G1 Choir, G2 Shepherd (35%), G3 with a Margrave; the Shepherd lives in a forge shed at the mast foot (or the mission's first Demon Forge); plans every 5 s on beliefs that reach it hop by hop (gossip and Forged Verses alike): search writs on the strongest contact, gap-closing patrol writs over a 4×4 sector map; states from Trace (Tending → Response), Blind under Witch-static or with the mast down, Starved by a Forge-Queue Lie, Forked/Merging after a Sundering; halves hop time; capped visible counters (forged verses need corroboration and half still land, smaller jams, shorter dazzle and claims); Quench by shooting the forge: ward to G1, counters wiped. Extras done: failover (40% of Shepherd wards; quench the forge and a secondary mast takes over after 120 s from a new forge 120 m+ away, G1.5: planning tick halved, no adaptation; ward lore says which); persistence (learned counters and a final quench are kept per ward seed in localStorage and restored on a revisit); Listening Map (forge within 160 m with the slate: its forge Ϟ, beliefs o and the gap it is closing □ on the slate radar, and as markers in the classic HUD); the rival Shepherd is the Wolf-Mast (H4)):
  - a ward planner in a Demon Forge (G0-G3 per ward);
  - plans on believed state only;
  - adaptation;
  - quench, blind or deceive paths.
- **H4. Phase 3** (done, first cut: `src/game/rites.js`. Margrave hard link: behind it or while it is stunned, Hand Case, hold F 4 s: a forged courier writ sends machines in 120 m to a false muster, it stands 30 s, and for 120 s Trace 100 calls no raid. Shepherd core: hold F 6 s at its forge with the slate (Trace rises unless it is Blind): quiet quench, +2 seals, the ward mapped 30 s. Wolf-Mast: Honey-Mast with the core: T0-T1 in 50 m turn on their host for 45 s, sealed T2 refuse; the core burns out. Hollowing: forbidden Hex (Joint-Tapper, direct link, 12 m, T0-T1): rides it 25 s with its camera, it fights its own; Trace +30 and the ward's Trace floor +15; dying under you snaps back for 15 damage; 30 s aftereffect. Honey-Mast and Sundering were done in H2.) The Margrave hard link, Honey-Mast and Wolf-Mast, Sundering, and Hollowing.

## Era of the Iron Sparrows bible (planned, awaiting "go")
Source: the lore bible "Artheria — Era of the Iron Sparrows" (Southern Emeris, the Unending Burgh). Rules: no magic anywhere: nobody here knows of it, and they never will. The bible is written by humans and is meant to be unreliable, so its loose lines, gaps and contradictions stay as written. "Who tends the forges?" stays unanswered.

**L. Docs (text only)**
1. (done: `LORE.md` › The Chronicle — the Last War, the Unmaking, the AU/Sparrow-year timeline, seals, roles not models, the Order, demons, Eyries, daily life, calendar, places, people, folklore, relics; magic and the guns-as-relics line left out, forge-tenders kept as rumour) Bring the bible into `docs/LORE.md` as the main setting section. It takes over from the current Artheria section where they conflict:
   - dates: AU plus the Sparrow-year;
   - the Margrave: courier model (no Song radio; dock, laser, couriers) — now merged per the lore fixes;
   - machine names are roles, not models;
   - seals can never be re-cut;
   - Ada Wren.
2. ~~Remove every mention of magic, Caerne and the Hymlie Principality~~ Done with the lore fixes (`LORE.md`, `README.md`; `index.html` had none).
3. ~~Firearms become relics~~ Superseded by lore fix 11, which is itself replaced (Dec 2026, Mike's call): the Free Folk carry no guns. Every rifle, pistol, shotgun and drone gun is a magazine-fed crossbow (Rattler repeater, hand-bow, fanbow; Sparrow repeater and heavy). Host weapons keep old names. Done in `LORE.md` and code (ids kept).
4. (done) Move the bible's §15 hooks into this backlog. Status of each:
   - Jammer gadget, mast hacking, catechism age, gossip delay, stale-writ wards: done (swarm hooks 1-5).
   - Per-ward parts culture: done (V2: plating, rust rival, sigils, sense tables).
   - Red vs Blue infighting: done (A1, rival hosts).
   - Bolt arsenal: done another way (Dec 2026): the guns became magazine crossbows; the silent crossbow stays a tool (X).
   - Bone-yard dressing: done (W3).
   - Order phrasing on the slate: done (T1).
   - Relic loot and a codex unlocked by recovered books: done (`src/game/relics.js`: one Order book per ward, usually in a hollow hall; 8 books kept between sorties in the Codex's "Recovered books" page; Psalter, Canons, Herbal, Almanac, Bestiary and Hours each teach a small lasting trick; a book you hold is sold to the Order as a copy).
   - Animal decoys and crow tells: crows done (W1); fauna bolt and the Host hears it (W6). Driving boar into a
     patrol on purpose: done (machines within 24 m of a bolting pack chase its warmth instead of you).
5. (done: the machine Arbalist is now the **Longeye**; the bible's Abbot Oswin is **Abbot Anselm** in `LORE.md`) Optional renames:
   - the machine "Arbalist" (too close to the weapon "arbalest");
   - the Abbot "Oswin" (the name is already a canon sellsword).

**T. Flavour text (cheap)**
1. (done: invocation granted, the Word is rendered) Slate lines in the Order's voice, e.g. `# invocation granted`, `[+] the Word is rendered`.
2. (done) A catechism (firmware) column in the scanner. This is the same item as swarm hook 3.
3. (done) Briefings and HUD dated "150 AU, 31st year of the Sparrows".
4. (done: briefing names the Eyrie flown out of) Eyrie names for player camps and bastions.

**V. Machine visuals**
1. (done: a quarter of machines carry red or blue livery) Old red and blue paint flecks in the enemy tints.
2. (done: per-ward plating hue; rival host wears rust; canvas sigils on humanoid chest plates, bone-white host 0, rust host 1; seeded sense tables per host: common, Ember-eyed (sees heat in the dark, hears less), deaf rust-treads (hearing ×0.35), glass-eyed (long sight, blind at night), named in the ward lore) Ward parts culture: sense-table variants, sigils and plating that differ by ward.

**W. World dressing**
1. (done, `src/world/dressing.js`) Crows circling over hosts, as a warning that machines are near.
2. (done: blight moss ring round each Demon Forge) Silent woods and forge-blight moss near forges.
3. (done: 2-3 seeded heaps) Bone-yards of dead machines.
4. (done: the arterials (`machineRoad`) stay worn bare with a tread band and no trees, bushes or grass; side streets and yards go green; walkers pick wander points on machine roads first) Bare roads are machine roads, so overgrowth grows everywhere else.
5. (done: Greenwood ward, seeded ~1 in 4: streets under soil and grass, the machine roads a trodden track, giant trees against the facades, trees rooted on tower roofs (dropped onto the real roof by raycast); briefing lore line) A mature forest that has taken the city: trees inside towers, roads under soil.
6. (done: packs bolt from people, and the Host hears the bolt) Feral dogs and boar as ambient fauna.

**A. Machine AI**
1. (done: 30% of wards hold two hosts by machine id parity; rivals fight within 70 m) Hosts fight each other: wards attack rival wards' machines.
2. (done: sellswords/smallfolk score ×2.5 unless the machine is aggro'd) The old orders ignore smallfolk but target Falconers. This needs a target-class check before machines engage.

**X. Crossbow as a tool (revised by lore fixes 11-12)** — done (X5: Wyrmfire/Hailgun, one mag, burn out to scrap; merc crossbows: the Arbalester scavenger, silent bolts at vermin and crippled machines): `src/game/crossbow.js`, secondary or gadget slot, R cycles tips when loaded.
The Free Folk's main weapons are magazine-fed crossbows (Dec 2026: no guns). This silent single-shot crossbow with
special tips stays a tool, not a main weapon.
1. **Kills:** vermin, perched Hornets, damaged crawlers, exposed internals. **Does not** penetrate Ironclad chest
   plate or stop a Siegebreaker.
2. **Disables** (aimed, close range): sensors and Ember eyes, cables, antennae, joint seals, tremor pads.
3. **Special bolts:** hex-burst tips, cable/tether bolts, flare/marker bolts, Mimic-Beacon bolts.
4. Bolts that land in the world and can be recovered.
5. ~~Captured Host weapons keep their old names and become scrap when they break.~~ Done.
6. Touches `HUMAN_WEAPONS`, viewmodels, mercenary loadouts, the loadout UI and the sounds.

Suggested order: L, T, V, W, A, then X.

## Water + drone-only spaces (planned; decisions made, awaiting "go")
Decisions: flooding on **every map** (varying amount), **humans swim**, **boat carries the operator**, plus **drone-only crawlspaces**.

1. **Done:** seeded flood line per ward (10–26% of the ward under water), one water sheet hidden by higher ground, silt colouring, causeways at the posterns and three fords across the canals; `waterDepthAt`/`deepAt`; nav blocks deep water and charges for wading; wading slows you and wet boots are louder for 6 s. Was: **Water system** — per-map flood line (seeded, ~+0.5 to +3.5 m over the 0-11 m hills) so low streets become canals; several bodies (river, canals, flooded basins); `waterLevelAt()` generalised; depth bands: shallow (<0.6 m wade), deep (swim/boat), submerged interiors.
2. **Done:** one water sheet hidden by higher ground (W1); underwater tint (post); waterline marks on facades (green-black below the flood line, a scum line at the surface, a ragged salt line ~0.5 m above; shader, `uFlood`); all audio through a lowpass that closes to ~520 Hz when the camera is under the water. Was: **Rendering** — water plane per tile faded where ground rises above it; waterline grime on facades; underwater tint, fog and low-passed audio.
3. **Done:** dive (hold crouch), 20 s breath then drowning, pistol only while swimming, no ADS, invisible under the surface, no bench in water. Was: **Human swimming** — capsule floats at the surface, slow stroke, no ADS/shooting (pistol only?), breath meter when diving, wet = louder footsteps for a few seconds after; climb-out on terraces, stairs and ladders.
4. **Done:** two Longships per ward (one needs 2 scrap) moored in open water by a bank; float at the flood line, run aground in the shallows, driver + passenger. Standing on a drone hull done: Raft Hull frame (`frame-barge`, preset Raft Barge, 2.6× scale, floats 14): the Falconer collides with its deck, is carried by its frame-to-frame displacement (stays on while you pilot from the hood) and weighs it down a little. Was: **Boat carries the operator** — a boat/barge vehicle with driver + passenger seats reusing the car system; the operator can also stand on a large drone boat hull.
5. **Done:** deep water blocked for walkers, wading costs extra; Siegebreakers walk the bottom, Testudos and Fetches swim (path through deep water); scavengers swim only while fleeing. Was: **Nav + AI** — shallow water a high cost instead of blocked; deep water blocked for walkers, open for flyers; NPCs swim only to escape.
6. **Done:** sunken strongboxes on the canal beds (dive), Longships; canal stealth lanes (swimming: a head in the water, visibility ×0.45, strokes quieter than wading); underwater sabotage (`src/game/cables.js`: 2-3 Host cable pods in deep water, dive and hold 3 s to cut: 45 m around goes deaf to the Song for the ward); flooded hollow ground floors (below); flooded forges (a G2 Shepherd's forge sits in a drowned hall 60% of the time when the ward has one: vents under the water, pulling its core raises Trace 1.5/s instead of 4). Was: **Water gameplay** — canal stealth lanes; submerged caches and wrecks (salvage only subs, wheels or the snake reach); some forges and seals in flooded ground floors; underwater sabotage (cables, intakes).
7. **Done (part):** tethered canal mines (seeded, 4-12 per ward; set off by Free Folk within 2.4 m, by shots or by blasts; synced). Lampreys (`src/game/lampreys.js`): 1-3 iron eels per ward loop round a deep-water lair; they hunt a swimming Falconer (22 m) or a Sparrow skimming under 2.5 m (16 m), show a wake, bite (or drag the Sparrow under to short it) and back off; bullets glance off, blasts and canal mines hurt (about 3 kill, 60 silver); kills synced. Kingfishers (diver type in `enemies.js`, from ward 2): small flyers that roost under the flood (hidden), stoop on prey with talons (20), climb away and stoop again. Was: **Water enemies** — drifting or tethered mines; an eel hunter; diving flyers.
8. **Done (part):** 2-3 sealed vaults per ward (`src/world/vaults.js`): 0.9 × 0.5 m duct only a Sparrow fits; the latch inside opens the door for everyone (synced); Sparrow parts, a strongbox and gear inside; DRONE ONLY tag in the drone HUD. Storm drains (`src/world/drains.js`): 1-2 per ward, box culverts 0.9 × 0.55 m inside from a broken street grate down to an outfall in the flood; hide a Sparrow from machine eyes, cost it signal through the concrete, and hold a smuggler's tin only the drone can hook (the haul goes to the operator). Rubble voids (`src/world/voids.js`): 1-2 per ward, a pancaked floor slab over a 0.5 m cavity with a low mouth and orange light spill; a buried Host relay at the back: touch it with a Sparrow to mark every machine within 90 m for 30 s, plus parts. Vents between interiors dropped: hollow buildings already have open windows and doors, so a duct adds no new route. Was: **Drone-only crawlspaces** — the operator's capsule is 1.7 m tall and 0.6 m wide, so any gap under about 1.0 m tall or 0.55 m wide is drone-only by physics alone:
   - *Where:* collapsed-slab voids under leaning buildings and rubble, vents and ducts between hollow interiors, sewer and storm-drain pipes linking canals, half-flooded culverts (boats and subs), gaps under kit buildings and containers, broken skylights into sealed rooms.
   - *Reward:* sealed rooms with loot and spare parts, flanking routes behind forges, a hack terminal that opens a door for the operator, scouting a forge interior.
   - *Readability:* a marked opening (hazard paint, a grate, light spill) and a `DRONE ONLY` tag in the drone HUD when one is near.
   - *Rules:* the nav grid already blocks these for walkers; no crawl or prone for humans (the opening is too low to stand up in, by design); machine crawlers (Testudo) may follow drones in as a threat.
9. **Done (part):** 1-2 cut-and-cover underpasses per ward (`TUNNELS` in arena.js): 64 m under a straight street, 15 m ramps, retaining walls, a deck carrying the street over the drowned middle (floor 2.2 m under the flood line: swim or dive it). Grid wards cut their own at crossroads (`tunnels` in src/world/grid/gridgen.js): one lane of a straight road ramps 4 m down under the junction, a deck carries the crossing over, rails round the open ramps; one per ~12,000 tiles, kept 120 m apart. Storm drains done (see 8: they sit on the street as covered culverts, since terrain cells are ~3 m and too coarse for a pipe trench). Flooded hollow interiors done: up to 4 hollow buildings that stand low or by the water take 0.9 m of canal on the ground floor (`floodRooms` in arena.js; wading, and the Loom's Arc-Surge reaches 14 m there). Was: **Pockets, not levels** — flooded metro or underpass tunnels joining parts of the map; flooded hollow interiors.

## The Tether (Field-Blinds, Relay Chain, Loom-Weaver)
See [TETHER.md](TETHER.md), phases T1-T8. Suggested order: T1, T2, T4 (Cold-Drop, tripwires), T3, T5, then T6 Loom and T7 Longships after the water work.

## Machine behaviour depth
Ideas taken from how other extraction shooters handle machine enemies. Only the mechanics are borrowed: names, designs and looks stay our own.
0. **Done (first step): hit reactions.** Knockback through the character controller, a sprung torso flinch away from the shot, and a stagger on big hits (no stride, no shot), all scaled by `HEFT` per machine type; the Margrave only rocks. Default machine count 40 → 24.
1. **Done (part):** broken legs, sense-table and gun arm change choices (`src/ai/injury.js`); rotor loss is in the weak-points work. **Damage that changes movement.** Limbs and rotors as separate hit zones on the physics body. A walker that loses a leg limps and turns slower; a flier that loses a rotor drifts, lists or spirals down. Damage is driven procedurally (gait and thrust scaled per lost part, a tilt on the body), not with new animations.
2. **Done:** Mangonel and Magpie (`src/ai/spotters.js`). **Spotter-bound artillery.** A heavy machine that can only fire on a marked spot, and one or two spotter drones that supply the marks. Kill the spotters and it goes blind. This is the machine side's version of the Falconer's marks, and the spotters are good targets for the Sparrow.
3. **Done:** Magpie scouts (`src/ai/spotters.js`, `AlertMap.call`). **Scouts that call for help.** A small scout drone. When it sees the party it starts a call (shown as a red terminal line plus an audio cue). Kill it within about 3 s, or the alert level rises a step and a hunt wave comes to its position. Hooks into the existing alert levels and hunt waves.
4. **Armour plates, then the core.** Heavy machines carry plates you can break off. Hits on a plate are mostly absorbed; once it is gone, the core takes full damage. Sapper EMP and grenades strip plates, and the Falconer's lance does the killing. Broken plates drop as salvage.
5. **Done:** `src/ai/noise.js` (vehicles are still heard only by machines). **Noise as a shared signal.** Gunfire, explosions and vehicles add to the hearing system for every faction: machines and NPC squads both converge on a loud fight. The player can draw a patrol onto a squad, or use a fight's noise to move unheard. Suppressed or melee kills keep a fight quiet.

## Planned (design agreed Dec 2026, not built)
Lore in [LORE.md](LORE.md): "When a Falconer falls", "Eyrie stops on the road", "What the Falconer wears and holds",
"The Sparrow's wings and the roost".
1. **Losable runs: the lance of three.** Three Falconers per run (per player in co-op), for the whole road through
   Ward 5. Replaces infinite respawns: a fall for good moves the player to the next Falconer on the roll (pack, bird
   and silver carry over, less a burial tithe); the third fall ends the run (pack lost, stash kept). Roll shown at the
   arming screen, the postern and the death card. The Margrave fight has no reprieve: the lance fights it with the
   lives it has left (decided). Open: whether a lost writ costs anything beyond the bounty (standing, or a harder next node); whether an Eyrie can sell a replacement.
2. **Eyrie stops.** Hand-made, fixed Eyrie maps (not the ward generator), visited between two wards; at most two per
   run, placed on the route map (`route.js`) as their own node kind, not a ward. Stores sell bolts, physick, wind-cells,
   Sparrow parts and frames, scrap, kit and spare glass / creance-boxes for silver, priced per Eyrie (see LORE). This
   gives silver its run-long sink. Replaces the current "Eyrie's road" road type. Start with 2-3 of the seven named
   Eyries.
3. **Creance-box.** The pilot holds a control box (viewmodel) while hooded instead of the crossbow. Arm/hand wounds
   make the quills wander (input drift, lag); smashed, no launching or flying. Birds out keep their last order
   (roost / vigil / sentry). Repair: stash spare, forge refit, a fallen Falconer's box, or a scrap lash-up that keeps
   its drift.
4. **HUD carrier as an arming slot.** Brow-glass (always-on HUD; head hits crack it, then snap it off: HUD gone),
   wrist-slate (HUD only with the off-arm raised, a thin strip otherwise; tougher; carries the watch-compass) or none
   (Bell-walker: small payoff, e.g. quieter or standing). Cracked = the existing analog static; off = no writ, ammo,
   markers or feed. The watch, felt ammo and wounds remain.
5. **Wing-beat Sparrow, roost and vigil.** Remodel the Iron Sparrow as an ornithopter (flapping, head gimbal,
   talons); fix the current winged model flying nose-down. Wingbeat noise into `src/ai/noise.js` by effort (climb
   loud, level medium, glide quiet), heard as fauna. Roost on edges (snap to a ledge/sill/wire, fold, silent, low drain;
   takes over the Link-Loss Perch Counter-Hex). Vigil: a roosted bird scans a cone and tallies machines to the glass,
   the orders box ("roosting · 2 Ironclads seen") and the drone-cam PiP. Orders: roost, keep vigil, sentry, come home.
   Rename the six-fan frame to Shrike.
6. **In-game photo and clip sharing.** *(Phase 1 done, Dec 2026: photos with the footer and the debug bundle embedded in
   the PNG as an iTXt chunk (`src/ui/photo.js`, `src/core/pngText.js`, `src/core/bundle.js`); P, View + Menu on a pad
   (the planned hold-View clashed with hold-to-redesign), Photo in the pause menu; "HUD in photos" option; phones share,
   elsewhere a download; `t.shot()` in tests; `tools/bundle.cjs` reads a photo's bundle. Phase 2 done: play-shots CI
   (`.github/workflows/play-shots.yml`, `tools/play-shots.cjs`, `tools/play-shots-report.cjs`). Phase 3 clips done: opt-in
   rolling clip (`src/ui/clip.js`, `src/core/clipRing.js`, muxed by `mediabunny`), 10 / 15 / 30 s, "HUD in clips" option,
   saved with the photo by the same input, `t.clip()` in tests. `?repro=` links done (`src/core/repro.js`; pause menu,
   photo drop, `tools/bundle.cjs --link`). Phase 4 done: game-time clips (`window.__clock`, `t.gameClip()`,
   `14-game-clip`, a `clip-launch` GIF in play shots; a debug API rather than the planned `?fixeddt` flag). Not yet: the
   bug-report issue link.)* Purpose: faster iteration. A capture shows the exact state, so a bug report, an
   AI-assisted PR review or a test failure arrives with a picture rather than a description.
   - *Photo:* a key (pad: View/Back; phone: a pause-menu button) grabs the composed frame right after it renders
     (`canvas.toBlob` in the same frame, so no `preserveDrawingBuffer` cost). A footer is stamped in: build commit,
     ward and seed, mission, side, time of day and FPS. Whether to include the DOM HUD is an option; it is redrawn
     onto the canvas, not captured with html2canvas.
   - *Clip:* opt-in rolling replay of the last 15 s, off on the Low preset. WebCodecs `VideoEncoder` keeps a ring
     of encoded chunks with a keyframe every second, muxed to WebM/MP4 on save; game audio comes through a
     `MediaStreamDestination`. Fallback where WebCodecs is missing: two staggered `MediaRecorder`s on
     `canvas.captureStream(30)`.
   - *Debug bundle:* a JSON sidecar saved with each capture. It holds settings, device and GPU, `__errLog`,
     `__game.lateShaders`, the run-log tail, the player's position and facing, the frame time spread and
     renderer.info. `?repro=<bundle>` reloads the same ward, seed and mission at that spot. Stripped: pilot name,
     room code, peer ids.
   - *Sharing:* Web Share (files) on phones; download, or copy-to-clipboard for photos, elsewhere. "Report a bug"
     opens a prefilled GitHub issue (bundle summary in the body; the player attaches the image). There is no upload
     server: nothing leaves the device unless the player shares it.
   - *Tests and CI:* `t.shot(name)` and `t.clip(name, s)` in `tests/lib.cjs` use the same capture path. A fixed-dt
     mode (`?fixeddt`) records clips in game time, frame by frame, because SwiftShader runs at 1-2 FPS; ffmpeg turns
     the frames into an MP4 in CI. The soak saves a shot and a bundle at every hitch, error and late shader.
   - *PR review:* generalize `menu-shots.yml` into "play shots". It runs a scripted tour on a bench seed (on foot,
     in flight, the PiP, night, the hack slate, the phone HUD) for the live site and for the branch, uploads both
     sets and posts a before/after table on the PR. An AI reviewer reads the images and the bundles with the diff.
   - Order: (1) photo + bundle + `t.shot`; (2) play-shots workflow; (3) rolling clips + share; (4) game-time clips
     in CI; (5) the same bundle format in the engine edition (item 7).
   - Decided: **P** on keyboard; **View + Menu** on the pad; a Photo entry in the pause menu (phones use that). When clips are on, the same input also saves the clip. Photos are
     **clean by default** (world + footer); a setting adds the HUD. Clips **default to 15 s**, with a setting for
     10 / 15 / 30.
7. **Two editions: browser (Three.js) and engine (Godot 4, GDScript).** There is no export path: it is a rewrite
   (about 30k lines of JS; only about 6.4k have no tie to three, Rapier or the DOM). First, name the limit being hit:
   phone GPU, main thread (move the sim to workers), memory and load, maintainability (`main.js` is 3.5k lines), or
   scale and platforms (only this one argues for Godot).
   - *Browser:* feature-frozen at today's set; gets fixes, performance work and data-driven content.
   - *Godot:* the full game; new systems land here. GDScript, not C#, keeps Godot's web export possible; it would
     not replace the Three.js build (download size, startup, phone browsers).
   - Phases: (0) a parity sheet of which features go in which edition; (1) shared `data/*.json` (machine kinds,
     weapons, loadout, Counter-Hexes, route nodes, Eyries, loot, strings) and one save schema; (2) seed test
     vectors so city and route generation match across editions; (3) a Godot vertical slice (one ward, Falconer,
     Sparrow and tether, one machine kind, crossbow, city-rise; 60 FPS on a mid-range phone is the go/no-go);
     (4) port city/grid, AI (NavigationServer for A*), physics (Jolt for Rapier), hacking, water, the run loop
     and the HUD; (5) co-op over Godot networking, no cross-play at first; (6) planned items 1-5 built in Godot.
   - Risks: every fix is done twice (hence the freeze); the editions drift (the shared data and vectors catch it);
     no playable Godot build until phase 3.

## Investigations
- **Freeze after ~20 min play** (done: root cause was a removed Rapier body used again in the same update, by an enemy dying from a hard landing and by a drone destroyed by flooding. Both fixed, `removeBody` is safe to call twice, unit tests cover both, and a nightly soak in CI fails on any physics fault. See docs/postmortem-20-minute-freeze.md.)
- **Save/resume** (done: `skydrone.run` in localStorage, solo Falconer runs on the generated Burgh. Written as each ward is entered: ward, silver, stats, Black Box, road. "Continue run" on the menu; a fresh solo Play or the run's end clears it.)
- **Mobile Low preset** (done: phones with ≤4 GB or ≤4 cores start on Low; a phone under 24 FPS on Medium for 20 s drops to Low once; Low thins the Loom's dust by half.)
- **Audio cues** (done: Loom plug-in/out, Eye feed, a new Briar on the wire, Shepherd noting/learning, a lance mark called.)
- **Balance** (marks capped at 40 s when Shared Sight and Falconer stack; Sapper marked bonus ×1.15.)
- **Shader preloading, round two** (done, Dec 2026: late compiles in the first minute 34 → 0 on desktop and phone). Causes found with `__game.lateShaders` and `07-shaders` `KEYS=1`: the city-rise turned the sun's `castShadow` off, a different variant of every lit shader (now it fades `shadow.intensity` and pauses the shadow map instead); the feed pass, OutputPass and bodycam meter compiled in the wrong output state or not at all (now one real composer frame plus the meter's own target); machine renderers, their guns, the laser-sight pool and the ambient motes were built on first use (now `enemies.prewarm()` and the ambient layer are built before the warm-up); soldiers had no stand-in until the first squad arrived; the warm frame's shadow pass culled far casters (one caster per material is un-culled for that frame). Not ours to fix: WebGL can't keep compiled programs between sessions; Chrome/ANGLE's own GPU shader disk cache makes the second launch faster.
- **Checks and tooling** (done: `npm test` browser suite in `tests/` — smoke, roles, Counter-Hexes, resume, run log, GPU leaks, shader warm-up, roads; see docs/TESTING.md. Run log with CSV/JSON export in Settings for balancing. Soak with hitch attribution found and fixed the laser-sight GPU leak and three causes of mid-play shader compiles.)
