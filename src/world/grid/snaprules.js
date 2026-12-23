/* Snap rules: what may attach to which socket. Pure data, so new props and pieces are one entry.

   Socket types (made by sockets.js from a generated ward):
     tile.centre    middle of a flat tile, on its surface
     tile.edge      middle of a tile edge; yaw faces out of the tile
     tile.corner    tile corner
     road.side      walkway edge that faces a road; yaw faces the road
     road.end       mouth of a road where it enters the ward at a gate; yaw faces along the road, out of the ward
     road.junction  3 m in from each corner of a junction; yaw faces into it along x
     road.deadend   the closed end of an alley; yaw faces the closed end
     plaza.centre   middle of an open plaza tile
     wall.top       top of a retaining wall (upper tile edge over a lower tile); yaw faces the drop
     wall.foot      foot of a retaining wall (lower tile edge under a higher one); yaw faces the wall
     ramp.foot / ramp.head   low and high edge of a ramp; yaw faces the ramp
     building.front street side of a building footprint; yaw faces the building
     building.corner corner of a building footprint; yaw faces the building

   Rule fields:
     sockets     socket types it may take (any one)
     districts   only in these districts (omitted = any)
     tiles       only on these tile kinds (omitted = any)
     level       'any' | 'same' (a piece spanning two tiles needs both at one height) | 'step' (exactly one level apart)
     clear       radius in metres that must be free of other placed things
     spacing     minimum distance to another thing of the same kind
     inset       metres to move away from what the socket faces (along -yaw): off the kerb, out from a facade, back from a drop
     yaw         'socket' | 'across' (socket yaw + 90 degrees) | 'any' (a quarter turn, plus jitter radians if set)
                 A thing's long side is its local x (footprint w) and its front faces the yaw, so with 'socket'
                 a fence on road.side runs along the kerb and a barricade on road.end spans the road.
     onRoad      may stand on road tiles (never on the 2.5 m centre lane of any road, kept for driving and pathing)
     jitter      extra random turn (radians) for 'any'
     cap         most of this kind per hectare of ward (keeps physics bodies and draw cost bounded)
     spansLane   may close a whole road (dead ends only)
     cover       'low' | 'high' | undefined: registers with the cover AI
     footprint   [w, d] metres (local x, local z), used for clearance and nav
     blocksNav   true when the thing blocks walking (default true for solid props)
   Keep footprints on the 0.5 m cell grid so the BuildingModule's cells line up. */

export const SOCKET_TYPES = [
  'tile.centre', 'tile.edge', 'tile.corner', 'road.side', 'road.end', 'road.junction', 'road.deadend', 'plaza.centre',
  'wall.top', 'wall.foot', 'ramp.foot', 'ramp.head', 'building.front', 'building.corner', 'deck.edge',
];

export const PROP_RULES = {
  // street furniture
  lamp: { sockets: ['road.side'], spacing: 16, inset: 0.6, yaw: 'socket', clear: 0.5, footprint: [0.5, 0.5], blocksNav: false },
  bench: { sockets: ['road.side'], districts: ['residential', 'downtown'], spacing: 12, inset: 1.2, yaw: 'socket', clear: 1, footprint: [2, 0.5], cover: 'low', cap: 3 },
  well: { sockets: ['plaza.centre', 'tile.centre'], districts: ['residential', 'ruined', 'market'], tiles: ['plaza', 'walk'], spacing: 40, yaw: 'any', clear: 2, footprint: [2, 2], cover: 'low', cap: 1 },
  fence: { sockets: ['wall.top', 'road.side'], districts: ['residential', 'ruined'], tiles: ['walk', 'lot'], spacing: 6, inset: 0.35, yaw: 'socket', clear: 0.5, footprint: [4, 0.5], cover: 'low', cap: 6 },
  laundry: { sockets: ['building.front'], districts: ['residential', 'ruined'], spacing: 10, inset: 1.5, yaw: 'socket', clear: 1, footprint: [4, 0.5], blocksNav: false, high: 3.5, cap: 2 },
  // market
  stall: { sockets: ['road.side'], districts: ['market'], spacing: 5, inset: 2, yaw: 'socket', clear: 1.5, footprint: [3, 2], cover: 'low', cap: 8 },
  cart: { sockets: ['road.side', 'plaza.centre'], districts: ['market', 'ruined'], spacing: 9, inset: 1.5, yaw: 'across', clear: 1.5, footprint: [1.5, 2.5], cover: 'low', cap: 2 },
  crate: { sockets: ['road.side', 'building.corner', 'building.front'], spacing: 3, inset: 1, yaw: 'socket', clear: 0.5, footprint: [1, 1], cover: 'low', dynamic: true, cap: 4 },
  barrel: { sockets: ['road.side', 'building.corner', 'wall.foot'], spacing: 3, inset: 0.8, yaw: 'any', clear: 0.5, footprint: [1, 1], dynamic: true, cap: 4 },
  // industrial
  container: { sockets: ['tile.centre', 'plaza.centre'], districts: ['industrial'], tiles: ['lot', 'plaza'], spacing: 9, yaw: 'socket', clear: 1, footprint: [2.5, 6], cover: 'high', cap: 1.5 },
  pallet: { sockets: ['building.front', 'building.corner', 'road.side'], districts: ['industrial', 'market'], spacing: 4, inset: 1.2, yaw: 'socket', clear: 0.5, footprint: [1.5, 1], cover: 'low', cap: 4 },
  pipes: { sockets: ['road.side', 'wall.foot'], districts: ['industrial'], spacing: 14, inset: 1.2, yaw: 'socket', clear: 1, footprint: [4, 1], cover: 'low', cap: 1.5 },
  husk: { sockets: ['tile.centre', 'plaza.centre'], districts: ['industrial', 'ruined'], tiles: ['lot', 'plaza', 'walk'], spacing: 20, yaw: 'any', clear: 2, footprint: [2.5, 2.5], cover: 'high', cap: 1 },
  scrap: { sockets: ['wall.foot', 'building.corner'], districts: ['industrial', 'ruined'], spacing: 10, inset: 1.2, yaw: 'any', clear: 1, footprint: [2, 2], cover: 'low', cap: 2 },
  // checkpoints (no guns: crossbow nests only)
  barricade: { sockets: ['road.end', 'road.junction'], spacing: 5, yaw: 'socket', clear: 1.5, footprint: [2.5, 0.6], cover: 'low', onRoad: true },
  sandbags: { sockets: ['road.end', 'road.junction', 'ramp.head', 'deck.edge'], spacing: 6, inset: 3, yaw: 'socket', clear: 1.5, footprint: [2.5, 1], cover: 'low', onRoad: true },
  hedgehog: { sockets: ['road.end'], spacing: 2.5, inset: 5, yaw: 'any', jitter: 0.4, clear: 0.8, footprint: [1.5, 1.5], onRoad: true },
  nest: { sockets: ['road.junction', 'wall.top', 'deck.edge'], spacing: 30, inset: 1.5, yaw: 'socket', clear: 2, footprint: [3, 3], cover: 'low', onRoad: true },
  // war assets left where the fighting stopped (dead hulks; still no gun posts)
  armour: { sockets: ['plaza.centre', 'tile.centre', 'road.side'], tiles: ['walk', 'plaza', 'lot', 'verge', 'street', 'main'], spacing: 45, yaw: 'any', jitter: 0.12, clear: 1, footprint: [4, 7], cover: 'high', onRoad: true, cap: 0.22 },
  lorry: { sockets: ['plaza.centre', 'tile.centre', 'road.side'], tiles: ['walk', 'plaza', 'lot', 'verge', 'street', 'main'], spacing: 40, yaw: 'any', jitter: 0.12, clear: 1, footprint: [3, 5.5], cover: 'high', onRoad: true, cap: 0.26 },
  // dead ends: a rubble wall closes one end of some alleys
  rubble: { sockets: ['road.deadend'], yaw: 'socket', clear: 0.5, footprint: [4, 1.5], cover: 'high', onRoad: true, spansLane: true },
  // ruined
  debris: { sockets: ['road.side', 'building.front'], districts: ['ruined', 'downtown'], spacing: 7, inset: 1.5, yaw: 'any', jitter: 0.6, clear: 1, footprint: [2.5, 2.5], cover: 'low', cap: 4 },
  burntcart: { sockets: ['road.side'], districts: ['ruined'], spacing: 12, inset: 2, yaw: 'any', jitter: 0.5, clear: 1.5, footprint: [1.5, 2.5], cover: 'low', cap: 1 },
  beam: { sockets: ['building.front', 'building.corner'], districts: ['ruined'], spacing: 8, inset: 2, yaw: 'any', jitter: 0.5, clear: 1, footprint: [5, 0.5], cover: 'low', cap: 1.5 },
};

// Structural pieces: generated terrain uses these, and player pieces can use the same checks later.
export const PIECE_RULES = {
  retainingWall: { sockets: ['tile.edge'], level: 'step', yaw: 'socket' },
  ramp: { sockets: ['tile.edge'], level: 'step', yaw: 'socket' },
  wall: { sockets: ['tile.edge', 'wall.top'], level: 'same', yaw: 'across' },
  floor: { sockets: ['tile.centre', 'tile.corner'], level: 'same', yaw: 'socket' },
  pillar: { sockets: ['tile.corner', 'building.corner'], level: 'any', yaw: 'any' },
};

/* What each district puts down, in order (earlier recipes claim sockets first).
   chance = share of eligible sockets that get one; cluster = extra copies around it (corners and road
   sides read as intentional, scattered singles do not); cap = most per ward per 100 tiles. */
export const DISTRICT_RECIPES = {
  downtown: [
    { prop: 'lamp', chance: 0.9 }, { prop: 'bench', chance: 0.2 }, { prop: 'debris', chance: 0.06 },
    { prop: 'crate', chance: 0.08, cluster: 2 },
  ],
  market: [
    { prop: 'stall', chance: 0.55 }, { prop: 'cart', chance: 0.25 }, { prop: 'crate', chance: 0.3, cluster: 3 },
    { prop: 'barrel', chance: 0.2, cluster: 2 }, { prop: 'pallet', chance: 0.1 }, { prop: 'lamp', chance: 0.6 }, { prop: 'well', chance: 0.6 },
  ],
  industrial: [
    { prop: 'container', chance: 0.35 }, { prop: 'pallet', chance: 0.35, cluster: 2 }, { prop: 'pipes', chance: 0.25 },
    { prop: 'husk', chance: 0.3 }, { prop: 'scrap', chance: 0.3 }, { prop: 'barrel', chance: 0.25, cluster: 3 }, { prop: 'lamp', chance: 0.4 },
  ],
  residential: [
    { prop: 'lamp', chance: 0.7 }, { prop: 'fence', chance: 0.35 }, { prop: 'laundry', chance: 0.25 },
    { prop: 'barrel', chance: 0.12, cluster: 2 }, { prop: 'bench', chance: 0.15 }, { prop: 'well', chance: 0.5 },
  ],
  ruined: [
    { prop: 'debris', chance: 0.3 }, { prop: 'burntcart', chance: 0.15 }, { prop: 'beam', chance: 0.25 },
    { prop: 'scrap', chance: 0.2 }, { prop: 'fence', chance: 0.15 }, { prop: 'lamp', chance: 0.2 }, { prop: 'cart', chance: 0.1 },
  ],
};

// Checkpoints sit where roads enter the ward and on some main-road junctions, whatever the district.
// Junction, ramp and wall sockets only count within CHECKPOINT_RADIUS of a checkpoint centre.
export const DEADEND_SHARE = 0.3; // share of alleys closed at one end
export const CHECKPOINT_RADIUS = 22;
export const CHECKPOINT_SHARE = 0.4; // share of main-road junctions that get a checkpoint
export const CHECKPOINT_RECIPE = [
  { prop: 'barricade', chance: 0.9, sockets: ['road.end'] },
  { prop: 'sandbags', chance: 0.7, sockets: ['road.end'] },
  { prop: 'hedgehog', chance: 0.5, sockets: ['road.end'], cluster: 3 },
  { prop: 'barricade', chance: 0.25, sockets: ['road.junction'] },
  { prop: 'sandbags', chance: 0.3, sockets: ['road.junction', 'ramp.head'] },
  { prop: 'nest', chance: 0.35, sockets: ['road.junction', 'wall.top'] },
];

export const DEADEND_RECIPE = [{ prop: 'rubble', chance: 1, sockets: ['road.deadend'] }];

// Top decks of towers, galleries, gantries and scaffolds (deck.edge sockets): a nest, then sandbags.
export const DECK_RECIPE = [{ prop: 'nest', chance: 0.55 }, { prop: 'sandbags', chance: 0.35 }];

// War assets, anywhere in the ward, after everything else has its place (so they only fill gaps).
export const WAR_RECIPE = [{ prop: 'armour', chance: 0.5 }, { prop: 'lorry', chance: 0.5 }];
