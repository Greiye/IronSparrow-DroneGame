/* Grid units shared with the BuildingModule (github.com/Greiye/BuildingModule, core/catalog.js).
   That module builds on 0.5 m cells, snaps Valheim pieces on 2 m, and a storey is 3 m (6 cells).
   A ward tile is 4 m (8 cells, two 2 m pieces) and a terrace step is 1 m (2 cells, one "Block 1"),
   so anything the BuildingModule places snaps straight onto a generated ward.
   Tiles are aligned to world multiples of TILE, so tile edges sit on the 0.5 m and 2 m grids too. */
export const CELL = 0.5;
export const TILE = 4;
export const LEVEL = 1;
export const MAX_LEVEL = 6;
export const PIECE = 2;           // Valheim piece span
export const SNAP_RADIUS = 1;     // BuildWorld.snapRadius default

// Tile kinds.
// VOID: outside a framed (angled) district's own ground: another district or a seam road owns it.
export const T = { LOT: 0, WALK: 1, STREET: 2, MAIN: 3, ALLEY: 4, PLAZA: 5, VERGE: 6, VOID: 7 };
export const ROAD_KINDS = new Set([T.STREET, T.MAIN, T.ALLEY]);
export const isRoad = (k) => k === T.STREET || k === T.MAIN || k === T.ALLEY;

// Ramp directions: the ramp rises toward this neighbour. 0 = flat.
export const DIR = [null, [1, 0], [-1, 0], [0, 1], [0, -1]];
export const DIR_OF = (di, dj) => (di === 1 ? 1 : di === -1 ? 2 : dj === 1 ? 3 : 4);

// Districts (index into this list is stored per tile).
export const DISTRICTS = ['downtown', 'market', 'industrial', 'residential', 'ruined'];
export const D = Object.fromEntries(DISTRICTS.map((d, i) => [d, i]));
