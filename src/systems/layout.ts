// World layout in metres: pure data shared by the ECS simulation and the Three.js scene.
// The cabin numbers mirror tools/blender/build_cabin.py and build_interior_props.py
// (Blender -Y "front" becomes +Z here; Blender Z-up becomes Y-up).

import type { YardPatchId } from './yard';

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A spot on the ground with a facing (radians about +Y; 0 faces +Z). */
export interface Placement {
  x: number;
  z: number;
  rotation: number;
}

/** Cabin origin: floor centre of the body. The front door faces +Z. */
export const CABIN = { x: 0, z: -12 } as const;

const HALF_W = 3.0;
const HALF_D = 3.5;
/** Wall thickness of the front and back gable walls. */
const WALL_T = 0.12;
/** Inner knee walls under the A-frame roof (|x| from the cabin centre). */
export const KNEE_X = 2.4;
export const FLOOR = 0.4; // deck / plinth / floorboard height
export const PORCH_FRONT_Z = CABIN.z + 5.7;
export const STEPS_FRONT_Z = CABIN.z + 6.4;
export const STEPS_HALF_W = 0.75;
export const RIDGE_Y = 6.6;
/** Roof underside: height at the eaves (|x| = EAVE_X) and at the ridge. */
const EAVE_X = 3.6;
const EAVE_Y = 0.9;
const RIDGE_UNDER = 6.4;

/** The front door: doorway centre on the front wall, half its width, and its height. */
export const DOOR = { x: CABIN.x, z: CABIN.z + HALF_D, halfWidth: 0.6, height: 2.1 } as const;

/** Inner faces of the cabin room (the walkable interior, before furniture). */
export const INTERIOR: Rect = {
  minX: CABIN.x - KNEE_X,
  maxX: CABIN.x + KNEE_X,
  minZ: CABIN.z - HALF_D + WALL_T,
  maxZ: CABIN.z + HALF_D - WALL_T,
};

/** Default anchors; replaced by the "Lantern" / "ChimneyTop" empties in cabin.glb. */
export const LANTERN = { x: CABIN.x - 0.95, y: FLOOR + 1.95, z: CABIN.z + HALF_D + 0.35 };
export const CHIMNEY_TOP = { x: CABIN.x + HALF_W + 0.25, y: 4.95, z: CABIN.z - 1.0 };
/** Kerosene lamp on the side table inside (replaced by the "InteriorLamp" empty). */
export const INTERIOR_LAMP = { x: CABIN.x - 2.05, y: FLOOR + 0.95, z: CABIN.z + 1.0 };

/** Split firewood stacked against the cabin's right wall, beside the porch. */
export const WOODPILE: Placement = { x: CABIN.x + 4.3, z: CABIN.z + 2.6, rotation: 0 };
/** Chopping stump beside the woodpile. */
export const STUMP = { x: WOODPILE.x + 1.45, z: WOODPILE.z + 0.65, r: 0.36 } as const;
export const PLAYER_START = { x: 0, z: 3 } as const;

/** Cabin-local placement → world placement. */
const at = (x: number, z: number, rotation = 0): Placement => ({
  x: CABIN.x + x,
  z: CABIN.z + z,
  rotation,
});

/**
 * Interior props (Blender: tools/blender/build_interior_props.py). Each model's
 * front faces +Z before `rotation` is applied.
 */
export const PROPS = {
  stove: at(1.85, -1.0, -Math.PI / 2), // against the right knee wall, by the chimney
  coffee: at(-1.98, -0.9, Math.PI / 2), // counter against the left knee wall
  broom: at(1.05, 3.22, Math.PI), // leaning by the door (the side it doesn't swing to)
  rug: at(0.0, 0.75, 0),
  calendar: at(1.45, -3.36, 0), // on the back wall above the dresser
  bed: at(-1.42, -2.88, 0), // built into cabin.glb
  binder: at(-2.02, -0.5, Math.PI / 2), // the Welcome Binder, on the near end of the counter
  // Cast-iron skillet on the stovetop's front plate (stove-local SKILLET in the Blender script).
  skillet: at(1.77, -1.1, -Math.PI / 2),
  // The porch rocking chair (its own node in cabin.glb), angled toward the clearing.
  rocker: at(2.05, 4.55, -0.45),
  // Kerosene lamps, part of cabin.glb: on the side table, and the lantern by the door.
  lamp: at(INTERIOR_LAMP.x - CABIN.x, INTERIOR_LAMP.z - CABIN.z),
  lantern: at(LANTERN.x - CABIN.x, LANTERN.z - CABIN.z),
  // The radio-phonograph on the dresser, under the wall calendar.
  radio: at(1.95, -3.12, 0),
  // The paper guestbook on the side table, beside the lamp (a little askew).
  guestbook: at(-1.88, 0.9, -0.35),
  // The espresso bar (Boutique) at the far end of the coffee counter.
  espresso: at(-2.0, -1.33, Math.PI / 2),
} as const;
/** Height of the side table top (the lamp and guestbook stand on it). */
export const TABLE_TOP = 0.62;
/** Height of the dresser top (the radio stands on it). */
export const DRESSER_TOP = 0.88;
/** Height of the skillet's rim above the floorboards (the stovetop is at 0.735). */
export const SKILLET_TOP = 0.78;
/** Sitting in the rocker: where the hips go (a touch back from the seat's centre). */
export const ROCKER_SEAT = {
  x: PROPS.rocker.x - Math.sin(PROPS.rocker.rotation) * 0.06,
  z: PROPS.rocker.z - Math.cos(PROPS.rocker.rotation) * 0.06,
  heading: PROPS.rocker.rotation,
} as const;
/** Standing up from the rocker: a step in front of it, clear of its footprint. */
export const ROCKER_STAND = {
  x: PROPS.rocker.x + Math.sin(PROPS.rocker.rotation) * 0.78,
  z: PROPS.rocker.z + Math.cos(PROPS.rocker.rotation) * 0.78,
} as const;
/** Height of the coffee counter top (the binder lies on it). */
export const COUNTER_TOP = 0.91;
/** Height of the calendar's centre on the back wall. */
export const CALENDAR_Y = FLOOR + 1.6;

/** Furniture footprints (cabin.glb and the interior props). */
const FURNITURE: Rect[] = [
  { minX: 1.5, maxX: KNEE_X, minZ: -1.45, maxZ: -0.55 }, // woodstove + hearth
  { minX: -KNEE_X, maxX: -1.6, minZ: -1.5, maxZ: -0.3 }, // coffee counter
  { minX: -KNEE_X, maxX: -0.45, minZ: -3.38, maxZ: -2.35 }, // bed
  { minX: 0.75, maxX: KNEE_X, minZ: -3.38, maxZ: -2.95 }, // dresser
  { minX: -KNEE_X, maxX: -1.72, minZ: 0.72, maxZ: 1.28 }, // side table + lamp
  { minX: 1.7, maxX: 2.42, minZ: 4.15, maxZ: 4.95 }, // porch rocking chair
];

const local = (r: Rect): Rect => ({
  minX: CABIN.x + r.minX,
  maxX: CABIN.x + r.maxX,
  minZ: CABIN.z + r.minZ,
  maxZ: CABIN.z + r.maxZ,
});

/** Areas bodies can't walk into. The porch, the doorway and the room are walkable. */
export const CABIN_COLLIDERS: Rect[] = [
  // Front wall either side of the doorway, the back wall, and the two knee walls.
  local({ minX: -HALF_W - 0.15, maxX: -DOOR.halfWidth, minZ: HALF_D - WALL_T, maxZ: HALF_D }),
  local({ minX: DOOR.halfWidth, maxX: HALF_W + 0.15, minZ: HALF_D - WALL_T, maxZ: HALF_D }),
  local({ minX: -HALF_W - 0.15, maxX: HALF_W + 0.15, minZ: -HALF_D - 0.1, maxZ: -HALF_D + WALL_T }),
  local({ minX: -HALF_W - 0.15, maxX: -KNEE_X, minZ: -HALF_D - 0.1, maxZ: HALF_D }),
  local({ minX: KNEE_X, maxX: HALF_W + 0.15, minZ: -HALF_D - 0.1, maxZ: HALF_D }),
  local({ minX: HALF_W - 0.2, maxX: HALF_W + 0.75, minZ: -1.5, maxZ: -0.5 }), // chimney
  // Porch railings (front, either side of the steps; and the two sides).
  local({ minX: -3.25, maxX: -0.85, minZ: 5.5, maxZ: 5.68 }),
  local({ minX: 0.85, maxX: 3.25, minZ: 5.5, maxZ: 5.68 }),
  local({ minX: -3.25, maxX: -3.05, minZ: HALF_D, maxZ: 5.7 }),
  local({ minX: 3.05, maxX: 3.25, minZ: HALF_D, maxZ: 5.7 }),
  ...FURNITURE.map(local),
];

/** Box the follow camera should not pass through while outside. */
export const CABIN_BOUNDS = {
  min: { x: CABIN.x - 3.8, y: 0, z: CABIN.z - HALF_D - 0.6 },
  max: { x: CABIN.x + 3.8, y: RIDGE_Y + 0.4, z: CABIN.z + HALF_D + 0.05 }, // porch stays open
};

/** True when (x, z) is on the covered front porch (deck and steps). */
export function onPorch(x: number, z: number): boolean {
  const dx = Math.abs(x - CABIN.x);
  return (
    (dx < HALF_W + 0.2 && z >= CABIN.z + HALF_D && z <= PORCH_FRONT_Z) ||
    (dx < STEPS_HALF_W + 0.3 && z > PORCH_FRONT_Z && z < STEPS_FRONT_Z + 0.15)
  );
}

/** Within this of the stove counts as "by the stove" (for a slow sip of coffee). */
const BY_STOVE = 2.3;

/** Where a mug of coffee tastes best: out on the porch, or warm by the woodstove. */
export function sipSpot(x: number, z: number): 'porch' | 'stove' | null {
  if (onPorch(x, z)) return 'porch';
  if (insideCabin(x, z) && Math.hypot(x - PROPS.stove.x, z - PROPS.stove.z) < BY_STOVE)
    return 'stove';
  return null;
}

/** True when (x, z) is inside the cabin room (past the doorway). */
export function insideCabin(x: number, z: number): boolean {
  return Math.abs(x - CABIN.x) < HALF_W && z > CABIN.z - HALF_D && z < CABIN.z + HALF_D - 0.06;
}

/** Height of the sloped ceiling above `x` (the plank lining under the roof). */
export function ceilingAt(x: number): number {
  const d = Math.min(EAVE_X, Math.abs(x - CABIN.x));
  return EAVE_Y + ((EAVE_X - d) * (RIDGE_UNDER - EAVE_Y)) / EAVE_X - 0.05;
}

// --- The grounds beyond the clearing: lake, dock, firepit, tool shed -------------

/** One round "pool" of the lake: the shoreline is the smooth union of these circles. */
export interface Pool {
  x: number;
  z: number;
  r: number;
}

/** Still water level: the ground dips below it to make the lake. */
export const WATER_Y = -0.32;

/**
 * The lake, out past the end of the path (in front of the cabin, a little to the
 * left), stretching away toward the mountains. Its near cove reaches z ≈ 22.
 */
export const LAKE: readonly Pool[] = [
  { x: -8, z: 33, r: 11 },
  { x: -24, z: 38, r: 13 },
  { x: 8, z: 41, r: 11 },
  { x: -10, z: 50, r: 16 },
  { x: -30, z: 54, r: 12 },
  { x: 12, z: 56, r: 12 },
];
/** Smoothing (m) where the pools meet, so the shore curves instead of pinching. */
const LAKE_BLEND = 3;
/** The lake's bounding box, with a margin for the shore slope. */
export const LAKE_BOUNDS: Rect = (() => {
  const pad = 4;
  return {
    minX: Math.min(...LAKE.map((p) => p.x - p.r)) - pad,
    maxX: Math.max(...LAKE.map((p) => p.x + p.r)) + pad,
    minZ: Math.min(...LAKE.map((p) => p.z - p.r)) - pad,
    maxZ: Math.max(...LAKE.map((p) => p.z + p.r)) + pad,
  };
})();

/**
 * Signed distance (m) from (x, z) to the lake shore: positive on land, negative over
 * the water. The pools are blended with a smooth minimum.
 */
export function shoreDistance(x: number, z: number): number {
  const b = LAKE_BOUNDS;
  if (x < b.minX - 20 || x > b.maxX + 20 || z < b.minZ - 20 || z > b.maxZ + 20) return 20;
  let sum = 0;
  for (const p of LAKE) sum += Math.exp(-(Math.hypot(x - p.x, z - p.z) - p.r) / LAKE_BLEND);
  return -LAKE_BLEND * Math.log(sum);
}

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Bare ground height around the lake: flat land, a soft shore slope, then the lakebed. */
export function terrainHeight(x: number, z: number): number {
  const s = shoreDistance(x, z);
  if (s >= 1.5) return 0;
  const slope = -(1 - smooth((s + 2.5) / 4));
  return s < -2.5 ? slope - Math.min(1.6, (-2.5 - s) * 0.12) : slope;
}

/** The weathered dock: a walkway running out over the water from the end of the path. */
export const DOCK = { x: -6.4, z0: 18.6, z1: 27.2, halfWidth: 0.8, y: 0.05 } as const;
/** The canoe, moored beside the end of the dock (its bow points along +Z). */
export const CANOE: Placement = { x: DOCK.x + 1.55, z: 25.4, rotation: 0.08 };
/** A little pile of flat stones on the shore by the dock, saved for stone skipping. */
export const SKIP_STONES = { x: -4.5, z: 21.3 } as const;
/** Where the player stands to skip them: beside the pile, facing the open lake. */
export const SKIP_THROW = {
  x: -4.8,
  z: 21.7,
  heading: Math.atan2(-10 - -4.8, 45 - 21.7), // toward the middle of the big pool
} as const;

/** Where the player stands to fish: the end of the dock, facing out over the lake (+Z). */
export const FISH_SPOT = { x: DOCK.x, z: DOCK.z1 - 0.55, heading: 0 } as const;
/** The cane rod, leaning on the dock's rail near the end. */
export const ROD_SPOT = { x: DOCK.x - 0.62, z: DOCK.z1 - 1.5, rotation: 0 } as const;
/** How far out the bobber lands from the end of the dock. */
export const BOBBER_DISTANCE = 5.5;
/** Where the player steps back onto the dock from the canoe. */
export const CANOE_LANDING = { x: DOCK.x, z: CANOE.z } as const;
/** The cove the canoe may wander: round the dock's end, never on the shore, never into the dock. */
export const COVE = { x: DOCK.x - 2, z: DOCK.z1 + 9, r: 23 } as const;
/** Open water the canoe needs under it (metres from the shore line). */
const CANOE_SHORE_CLEARANCE = 1.6;

/** True where the canoe may float: in the cove, clear of the shore and of the dock. */
export function canPaddle(x: number, z: number): boolean {
  if (Math.hypot(x - COVE.x, z - COVE.z) > COVE.r) return false;
  if (shoreDistance(x, z) > -CANOE_SHORE_CLEARANCE) return false;
  const nearDock =
    Math.abs(x - DOCK.x) < DOCK.halfWidth + 0.55 && z > DOCK.z0 - 0.6 && z < DOCK.z1 + 0.9;
  return !nearDock;
}

/** The stone firepit, with log benches round it, looking out toward the lake. */
export const FIREPIT = { x: 2.8, z: 15.6, r: 0.85 } as const;
/** Log benches round the firepit (south, west and east; the lake side stays open). */
export const FIREPIT_BENCHES: readonly Placement[] = [
  { x: FIREPIT.x, z: FIREPIT.z - 2.1, rotation: 0 },
  { x: FIREPIT.x - 2.1, z: FIREPIT.z, rotation: Math.PI / 2 },
  { x: FIREPIT.x + 2.1, z: FIREPIT.z, rotation: Math.PI / 2 },
];
/** Half length and half depth of a log bench. */
export const BENCH = { halfLength: 0.8, halfDepth: 0.25 } as const;

/**
 * The timber tool shed, tucked to the right of the clearing beyond the woodpile, door
 * facing +Z. Its lean-to on the +X side shelters the ATV and the lawn mower.
 */
export const SHED = { x: 10.5, z: -11, halfW: 1.5, halfD: 1.2 } as const;
export const LEAN_TO: Rect = {
  minX: SHED.x + SHED.halfW,
  maxX: SHED.x + 4.3,
  minZ: SHED.z - 1.2,
  maxZ: SHED.z + 1.45,
};
export const ATV: Placement = { x: SHED.x + 3.35, z: SHED.z + 0.1, rotation: 0 };
export const MOWER: Placement = { x: SHED.x + 2.05, z: SHED.z + 0.35, rotation: 0.15 };
/** Garden tools stacked in a rack against the shed's left wall (facing away from it, -X). */
export const TOOL_RACK: Placement = {
  x: SHED.x - SHED.halfW - 0.35,
  z: SHED.z + 0.2,
  rotation: -Math.PI / 2,
};

// --- Milestone 10 upgrades (drawn and tappable only once owned) -----------------

/** The cedar herb & kitchen garden box, on the grass left of the porch steps. */
export const HERB_GARDEN: Placement = { x: -2.1, z: STEPS_FRONT_Z + 0.55, rotation: 0 };
/** Half size of the planter box (its walk-around footprint). */
export const GARDEN_HALF = { x: 0.62, z: 0.24 } as const;

/** The cedar hot tub (Boutique), on a little deck left of the porch. */
export const HOT_TUB: Placement = { x: -5.0, z: CABIN.z + 4.4, rotation: 0.3 };
/** Its round footprint (a snug cedar tub). */
export const HOT_TUB_R = 1.0;

/**
 * The wood-fired barrel sauna, out on the grass right of the porch toward the
 * woodpile, its door facing the clearing.
 */
export const SAUNA: Placement = { x: 7.4, z: -5.3, rotation: -0.5 };
/** Half size of the barrel (its walk-around footprint). */
export const SAUNA_HALF = { x: 1.15, z: 0.85 } as const;

/**
 * The solar string lights (Boutique): a sagging wire between the porch's front
 * rail posts, hung just in front of the railing at post height.
 */
export const STRING_LIGHTS: Placement = { x: CABIN.x, z: CABIN.z + 5.74, rotation: 0 };
/** Height the wire hangs from (the porch post tops). */
export const STRING_Y = 1.38;

/** Outdoor footprints bodies walk around: the shed and lean-to, the tool rack, the benches. */
export const GROUND_COLLIDERS: Rect[] = [
  {
    minX: SHED.x - SHED.halfW,
    maxX: SHED.x + SHED.halfW,
    minZ: SHED.z - SHED.halfD,
    maxZ: SHED.z + SHED.halfD,
  },
  LEAN_TO,
  {
    minX: TOOL_RACK.x - 0.3,
    maxX: TOOL_RACK.x + 0.3,
    minZ: TOOL_RACK.z - 0.75,
    maxZ: TOOL_RACK.z + 0.75,
  },
  ...FIREPIT_BENCHES.map((b) => {
    const along = Math.abs(Math.sin(b.rotation)) > 0.5;
    const hx = along ? BENCH.halfDepth : BENCH.halfLength;
    const hz = along ? BENCH.halfLength : BENCH.halfDepth;
    return { minX: b.x - hx, maxX: b.x + hx, minZ: b.z - hz, maxZ: b.z + hz };
  }),
];

/** Fallen logs along the trails (each about 2 m long, lying along its rotation). */
export const FALLEN_LOGS: readonly Placement[] = [
  { x: -3.6, z: 10.6, rotation: 0.7 },
  { x: 5.6, z: 11.2, rotation: -0.35 },
  { x: -10.5, z: 13.5, rotation: 1.25 },
  { x: 13.2, z: -4.5, rotation: 0.4 },
  { x: -12.5, z: 1.5, rotation: 2.1 },
];
/** Two round colliders per fallen log, along its length. */
export const FALLEN_LOG_COLLIDERS: { x: number; z: number; r: number }[] = FALLEN_LOGS.flatMap(
  (l) =>
    [-0.55, 0.55].map((t) => ({
      x: l.x + Math.sin(l.rotation) * t,
      z: l.z + Math.cos(l.rotation) * t,
      r: 0.32,
    })),
);

/** True when (x, z) is on the dock's deck. */
export function onDock(x: number, z: number): boolean {
  return Math.abs(x - DOCK.x) <= DOCK.halfWidth && z >= DOCK.z0 && z <= DOCK.z1;
}

/** Bodies keep this far (m) up the shore from the waterline. */
const SHORE_MARGIN = 0.45;

/** True where nobody can walk: the lake (the dock's deck excepted). */
export function inWater(x: number, z: number): boolean {
  return !onDock(x, z) && shoreDistance(x, z) < SHORE_MARGIN;
}

/** Ground height: floorboards and porch deck at FLOOR, the steps as a gentle ramp, else 0. */
export function heightAt(x: number, z: number): number {
  if (onDock(x, z)) return DOCK.y;
  if (z > 12) return terrainHeight(x, z);
  const dx = x - CABIN.x;
  if (Math.abs(dx) <= HALF_W + 0.2 && z >= CABIN.z - HALF_D && z <= PORCH_FRONT_Z) return FLOOR;
  if (Math.abs(dx) <= STEPS_HALF_W + 0.3 && z > PORCH_FRONT_Z && z < STEPS_FRONT_Z + 0.15) {
    const t = (STEPS_FRONT_Z + 0.15 - z) / (STEPS_FRONT_Z + 0.15 - PORCH_FRONT_Z);
    return FLOOR * Math.min(1, Math.max(0, t));
  }
  return 0;
}

/** Dirt path control points: player start → porch steps, with a branch to the woodpile. */
export const PATH_MAIN: [number, number][] = [
  [0.6, 9],
  [0.2, 5],
  [-0.4, 1],
  [0.1, -3],
  [0, STEPS_FRONT_Z + 0.3],
];
export const PATH_BRANCH: [number, number][] = [
  [0.1, -2.6],
  [2.2, -4.6],
  [3.6, -6.4],
  [WOODPILE.x - 0.1, WOODPILE.z + 1.2],
];
/** From the start of the path down to the lake: past the firepit to the dock. */
export const PATH_LAKE: [number, number][] = [
  [0.6, 9],
  [0.3, 12.5],
  [-2.2, 16],
  [-5.2, 18.2],
  [DOCK.x, DOCK.z0 + 0.4],
];
/** On from the woodpile round to the tool shed's door. */
export const PATH_SHED: [number, number][] = [
  [WOODPILE.x - 0.1, WOODPILE.z + 1.2],
  [7.2, -7.2],
  [9.6, -8.4],
  [SHED.x, SHED.z + SHED.halfD + 0.5],
];
/** Every dirt path, with its width (m). */
export const PATHS: readonly { points: [number, number][]; width: number }[] = [
  { points: PATH_MAIN, width: 1.55 },
  { points: PATH_BRANCH, width: 1.15 },
  { points: PATH_LAKE, width: 1.3 },
  { points: PATH_SHED, width: 1.0 },
];

/**
 * Where autumn leaves and winter snow gather round the clearing. Each spot sits just off
 * the path or a prop (never in the water, a collider, or the cabin). `r` is its pile's
 * radius, which the views draw and the tap box covers.
 */
export const YARD_PATCHES: Record<YardPatchId, { x: number; z: number; r: number }> = {
  'porch-steps': { x: 1.7, z: STEPS_FRONT_Z + 0.9, r: 0.8 },
  'front-path': { x: -0.9, z: 1.2, r: 0.9 },
  woodpile: { x: WOODPILE.x, z: WOODPILE.z + 1.9, r: 0.8 },
  firepit: { x: FIREPIT.x + 0.2, z: FIREPIT.z + 2.4, r: 0.85 },
  'dock-path': { x: DOCK.x + 1.3, z: DOCK.z0 - 1.4, r: 0.8 },
  'shed-door': { x: SHED.x, z: SHED.z + SHED.halfD + 1.4, r: 0.85 },
};
