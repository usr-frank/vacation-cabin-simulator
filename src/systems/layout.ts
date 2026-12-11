// World layout in metres: pure data shared by the ECS simulation and the Three.js scene.
// The cabin numbers mirror tools/blender/build_cabin.py
// (Blender -Y "front" becomes +Z here; Blender Z-up becomes Y-up).

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Cabin origin: floor centre of the body. The front door faces +Z. */
export const CABIN = { x: 0, z: -12 } as const;

const HALF_W = 3.0;
const HALF_D = 3.5;
export const FLOOR = 0.4; // deck / plinth height
export const PORCH_FRONT_Z = CABIN.z + 5.7;
export const STEPS_FRONT_Z = CABIN.z + 6.4;
export const STEPS_HALF_W = 0.75;
export const RIDGE_Y = 6.6;

/** Default anchors; replaced by the "Lantern" / "ChimneyTop" empties in cabin.glb. */
export const LANTERN = { x: CABIN.x - 0.95, y: FLOOR + 1.95, z: CABIN.z + HALF_D + 0.35 };
export const CHIMNEY_TOP = { x: CABIN.x + HALF_W + 0.25, y: 4.95, z: CABIN.z - 1.0 };

export const WOODPILE = { x: 5.4, z: -9.2, rotation: 0.35 } as const;
export const PLAYER_START = { x: 0, z: 3 } as const;

/** Areas the player can't walk into. Porch deck and steps are walkable. */
export const CABIN_COLLIDERS: Rect[] = [
  {
    minX: CABIN.x - HALF_W - 0.15,
    maxX: CABIN.x + HALF_W + 0.15,
    minZ: CABIN.z - HALF_D - 0.1,
    maxZ: CABIN.z + HALF_D,
  }, // body
  {
    minX: CABIN.x + HALF_W - 0.2,
    maxX: CABIN.x + HALF_W + 0.75,
    minZ: CABIN.z - 1.5,
    maxZ: CABIN.z - 0.5,
  }, // chimney
  // Porch railings (front, either side of the steps; and the two sides).
  {
    minX: CABIN.x - 3.25,
    maxX: CABIN.x - 0.85,
    minZ: PORCH_FRONT_Z - 0.2,
    maxZ: PORCH_FRONT_Z - 0.02,
  },
  {
    minX: CABIN.x + 0.85,
    maxX: CABIN.x + 3.25,
    minZ: PORCH_FRONT_Z - 0.2,
    maxZ: PORCH_FRONT_Z - 0.02,
  },
  { minX: CABIN.x - 3.25, maxX: CABIN.x - 3.05, minZ: CABIN.z + HALF_D, maxZ: PORCH_FRONT_Z },
  { minX: CABIN.x + 3.05, maxX: CABIN.x + 3.25, minZ: CABIN.z + HALF_D, maxZ: PORCH_FRONT_Z },
];

/** Box the follow camera should not pass through. */
export const CABIN_BOUNDS = {
  min: { x: CABIN.x - 3.8, y: 0, z: CABIN.z - HALF_D - 0.6 },
  max: { x: CABIN.x + 3.8, y: RIDGE_Y + 0.4, z: CABIN.z + HALF_D + 0.05 }, // porch stays open
};

/** Ground height: porch deck at FLOOR, the steps as a gentle ramp, else 0. */
export function heightAt(x: number, z: number): number {
  const dx = x - CABIN.x;
  if (Math.abs(dx) <= HALF_W + 0.2 && z >= CABIN.z + HALF_D - 0.2 && z <= PORCH_FRONT_Z)
    return FLOOR;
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
  [4.0, -6.6],
  [WOODPILE.x - 0.4, WOODPILE.z + 1.2],
];
