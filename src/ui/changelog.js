// Versions page and credits (main menu > Versions / Credits), as plain data.
// To ship an update: bump "version" in package.json, then add an entry at the TOP of CHANGELOG with the
// same version. tests/unit/changelog.test.mjs fails if the newest entry and package.json disagree.
// Each entry: version, date (YYYY-MM-DD), title, and items [{ text, pr? }] (pr = merged pull request number).

export const CHANGELOG = [
  {
    version: '0.8.5', date: '2026-12-29', title: 'Smoother flight',
    items: [
      { text: 'The Sparrow, vehicles and boats glide between physics steps: no more stutter at 50, 75, 120 or 144 Hz' },
      { text: 'Fewer hitches while moving: shadows are redrawn less often, and each redraw costs less' },
      { text: 'Lighter crowds: machines and scavengers take a fraction of the draw calls, and small street props far away are no longer drawn' },
      { text: 'Phones keep the game at full speed down to 20 FPS instead of slowing down below 30' },
    ],
  },
  {
    version: '0.8.4', date: '2026-12-29', title: 'Something behind the door',
    items: [
      { text: 'Houses, outposts, Host nests and watch houses hold supplies, upstairs too' },
      { text: 'An amber lamp by the door marks a building with a strongbox: silver, scrap and sometimes field kit. It goes out once the box is open' },
      { text: 'The stairs in the watch house can be climbed to the top' },
    ],
  },
  {
    version: '0.8.3', date: '2026-12-25', title: 'Hands on the wall',
    items: [
      { text: 'Climb street lamps, traffic lights and utility poles that still stand' },
      { text: 'Climbing has its own animations: both palms sit on the real edge or post, in first person and for co-op partners too' },
      { text: 'Hanging from a ledge, you peek over the edge; the gun is away while both hands hold, except the hand-bow' },
      { text: 'Jumps pressed a moment late off an edge, or a moment before landing, still count' },
      { text: 'Turning on the spot: the feet stay planted, then step round' },
    ],
  },
  {
    version: '0.8.2', date: '2026-12-24', title: 'Dead traffic',
    items: [
      { text: 'Sedans, hatchbacks, wagons, taxis and police cars, each with its own paint and rust, lie among the pickups and burnt-out shells', pr: 72 },
      { text: 'Barriers, tyres and cones round the wrecks; rubbish bags, pallets, hydrants and blocks along the house fronts', pr: 72 },
      { text: 'Air-conditioning units, dishes and aerials on the roofs', pr: 72 },
    ],
  },
  {
    version: '0.8.1', date: '2026-12-24', title: 'KORI, rebuilt',
    items: [
      { text: 'KORI has a new low-poly body and a proper rig: knees, elbows and coat bend with every move instead of coming apart' },
      { text: 'Ankles: soles stay flat when standing, crouching and walking, and toes drop in the air' },
    ],
  },
  {
    version: '0.8.0', date: '2026-12-24', title: 'Hand over hand',
    items: [
      { text: 'Climb by hand: catch a ledge, shimmy along it, climb up, leap to the next one, or climb down over an edge' },
      { text: 'Building files can hold swing bars, pipes, climbing poles, handholds, balance beams, logs, round towers and zip lines, all usable' },
      { text: 'Vault low walls at a run without stopping' },
      { text: 'Hanging spends stamina: run out and your hands slip' },
      { text: 'Weapon familiarity: a weapon you are new to scatters and reloads slowly; use makes you steadier and faster, and it is kept between runs' },
    ],
  },
  {
    version: '0.7.0', date: '2026-12-23', title: 'Lived-in ward',
    items: [
      { text: 'Furnished buildings: kitchens, bedrooms, living rooms, offices, stores and barracks, with walkways kept clear' },
      { text: 'Low-poly wrecks in the streets: pickups, sports cars, burnt-out cars, armoured trucks and dead tanks' },
      { text: 'New sandbags, barriers, containers, pallets, barrels, crates and scrap; blockades built from real wrecks' },
      { text: 'The drivable car is an armoured pickup' },
    ],
  },
  {
    version: '0.6.0', date: '2026-12-20', title: 'Your Falconer, your city',
    items: [
      { text: 'Credits and Versions pages on the main menu', pr: 57 },
      { text: 'Version number and "Directed by Mike Go" on the title menu', pr: 55 },
      { text: 'Wear the character you made in the character maker, in-game', pr: 50 },
      { text: 'The intro waits for you to launch the Sparrow; its camera feed sits top right on the phone', pr: 51 },
      { text: 'Freeable cages: pry them open by hand, or send a Sparrow for the lock box', pr: 52 },
      { text: 'Angled city: districts turned in 15° steps, with seam roads between them', pr: 53 },
      { text: 'Camera rig: eased first/third-person blend, spring arm, third-person shots from the gun', pr: 54 },
      { text: 'Machines move smoothly between AI ticks instead of stepping', pr: 56 },
    ],
  },
  {
    version: '0.5.0', date: '2026-12-18', title: 'Golden hour',
    items: [
      { text: 'Golden-hour low-poly look, field HUD, shoulder camera, machine audio tells', pr: 37 },
      { text: 'Jacquard 12 accent font for titles and headers', pr: 38 },
      { text: 'Phone HUD: blank-slate white HUD, action wheel, terminal panels, screen wear', pr: 39 },
      { text: 'FPV acro controller: Actual Rates, 240 Hz rate loop, Mode 2 radios, propwash', pr: 40 },
      { text: 'Forgeworks: Demon Forges as compounds of shops with jobs', pr: 41 },
      { text: 'Panel titles keep the Jacquard 12 accent face', pr: 42 },
      { text: 'Original low-poly camo trooper and rebel soldier models, sharper textures', pr: 43 },
      { text: 'Lore canon pass, always-on static, debug mode, skyline volumes, blockades', pr: 44 },
      { text: 'Heavy grounded movement: gait states, lean, spring gear, auto lean', pr: 46 },
      { text: 'Vines on building walls, roof rims and ceilings', pr: 36 },
      { text: 'Title menu and intro in the pause-menu look, with art scanlines and glitch', pr: 48 },
      { text: 'Player profile: play as your character from the character maker', pr: 49 },
    ],
  },
  {
    version: '0.4.0', date: '2026-12-17', title: 'Crash landing',
    items: [
      { text: 'Crash-landing intro for a fresh solo run', pr: 29 },
      { text: 'Ward modes, plus fog-range culling and dormancy for huge wards', pr: 31 },
      { text: 'KORI as the player\'s operator figure', pr: 34 },
      { text: '"Back to the map" link when opened from the world map', pr: 32 },
      { text: 'Draw-call and frame-time budget check in CI', pr: 24 },
      { text: 'Fixes: Field-Blind prompt crash, hit flinch timing in replays', pr: 30 },
    ],
  },
  {
    version: '0.3.0', date: '2026-12-16', title: 'Crossbows and wounds',
    items: [
      { text: 'Guns replaced with magazine-fed crossbows; magazines as items with tactical, fast and thumb reloads', pr: 7 },
      { text: 'Wounds: bleeds, broken limbs and field dressings', pr: 10 },
      { text: 'Weak points and armour plates on the machines', pr: 12 },
      { text: 'Sound as information: HRTF direction, walls, footfalls and reloads', pr: 13 },
      { text: 'Heavy movement: stamina, weight inertia and breathing sway', pr: 14 },
      { text: 'Machine AI: utility scoring, fading memory, per-type senses, shared noise, Magpie scouts', pr: 15 },
      { text: 'Rebel morale, machines close ranks, pacing director for hunt waves', pr: 16 },
      { text: 'Persistent stash between wards', pr: 19 },
      { text: 'Grid wards: tiles, stairs, 3-4 floor buildings, underpasses; walkers climb stairs', pr: 21 },
      { text: 'Ward baking with a worker and IndexedDB cache, Low preset', pr: 22 },
      { text: 'Bodycam: fisheye lens, auto-exposure, sensor grain, chest rig', pr: 2 },
      { text: 'Redesigned main menu: title screen, Prepare and Deploy, Options, Codex', pr: 27 },
      { text: 'The city fills the whole ward (no more park)', pr: 28 },
      { text: 'Fix the 20-minute freeze; unit tests, replays and a CI gate before deploy', pr: 18 },
    ],
  },
  {
    version: '0.2.0', date: '2026-12-15', title: 'The Loom and the lance',
    items: [
      { text: 'The Loom-Weaver, Weaver ranks, CCTV Eye and Sluice' },
      { text: 'Water: canal stealth, Host cables, flooded interiors and forges' },
      { text: 'Counter-Hexes and Eyrie standing' },
      { text: 'Campaign layer: roads between wards, Eyrie tool tiers, the Unbound' },
      { text: 'Co-op lance roles: Falconer, Cunning-man, Sapper' },
      { text: 'Save and resume between wards, mobile Low preset' },
      { text: 'Telemetry feed, ambient occlusion, draw-call cuts' },
    ],
  },
  {
    version: '0.1.0', date: '2026-12-01', title: 'First flight',
    items: [
      { text: 'Sky Drone moves into its own repository from greiye.github.io', pr: 1 },
    ],
  },
];

// Bottom of the Credits page is the testers, as Mike asked.
export const CREDITS = [
  { role: 'Directed by', names: ['Mike Go'] },
  { role: 'Game testers', names: ['CJ', 'Kuya Rev'] },
];

/** "2026-12-20" -> "Dec 20, 2026" without timezone drift. */
export function formatDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return mon ? `${mon} ${d}, ${y}` : String(iso);
}
