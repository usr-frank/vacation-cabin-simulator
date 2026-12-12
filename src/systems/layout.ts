// World layout in metres: pure data shared by the ECS simulation and the Three.js scene.
// The cabin numbers mirror tools/blender/build_cabin.py and build_interior_props.py
// (Blender -Y "front" becomes +Z here; Blender Z-up becomes Y-up).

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
} as const;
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

/** Ground height: floorboards and porch deck at FLOOR, the steps as a gentle ramp, else 0. */
export function heightAt(x: number, z: number): number {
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
