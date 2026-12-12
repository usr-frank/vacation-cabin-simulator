// The companion's scenic stops and the route points that lead to each one from
// the previous stop in the loop. The points thread around the cabin (up the porch
// steps, through the gap in the railing, in and out of the front door) so the
// stroll never walks into a wall; local steering and collision handle trees, the
// stump, the furniture and the player.

import type { NpcStopId } from '../systems/companion';
import {
  CABIN,
  DOCK,
  DOOR,
  FIREPIT,
  PORCH_FRONT_Z,
  PROPS,
  STEPS_FRONT_Z,
  WOODPILE,
} from '../systems/layout';

export interface Point {
  x: number;
  z: number;
}

export interface StopDef {
  /** Route points from the previous stop, ending at the stop itself. */
  route: readonly Point[];
  /** Where to look while pausing here. */
  lookAt: Point;
  /** Pause length range, seconds. */
  pause: readonly [number, number];
}

const PORCH_IN: Point = { x: 0, z: PORCH_FRONT_Z - 0.6 }; // just inside the railing gap
const STEPS_OUT: Point = { x: 0, z: STEPS_FRONT_Z + 1.3 }; // on the path below the steps
const DOOR_OUT: Point = { x: DOOR.x, z: DOOR.z + 0.75 }; // on the porch, facing the door
const DOOR_IN: Point = { x: DOOR.x, z: DOOR.z - 0.85 }; // just inside
const PORCH_CORNER: Point = { x: 4.4, z: -5.6 }; // round the porch's front-right corner

export const STOPS: Record<NpcStopId, StopDef> = {
  // On the porch, looking out over the clearing at golden hour.
  porch_view: {
    route: [{ x: -6, z: -3.5 }, STEPS_OUT, PORCH_IN, { x: -1.9, z: PORCH_FRONT_Z - 0.9 }],
    lookAt: { x: -2.5, z: 4 },
    pause: [6, 9],
  },
  // Inside, warming up by the woodstove.
  stove_warmup: {
    route: [DOOR_OUT, DOOR_IN, { x: PROPS.stove.x - 1.0, z: PROPS.stove.z + 0.4 }],
    lookAt: { x: PROPS.stove.x, z: PROPS.stove.z },
    pause: [7, 10],
  },
  // Inside, taking in the room and the gable window.
  admire_interior: {
    route: [{ x: CABIN.x - 0.7, z: CABIN.z + 1.7 }],
    lookAt: { x: CABIN.x + 0.6, z: CABIN.z - 3 },
    pause: [5, 8],
  },
  // Out again and round to the woodpile, checking the stack.
  woodpile_check: {
    route: [
      DOOR_IN,
      DOOR_OUT,
      PORCH_IN,
      STEPS_OUT,
      PORCH_CORNER,
      { x: WOODPILE.x - 0.3, z: WOODPILE.z + 1.55 },
    ],
    lookAt: { x: WOODPILE.x, z: WOODPILE.z },
    pause: [4, 6],
  },
  // Out in the open grass beside the path.
  clearing_stroll: {
    route: [
      { x: 3.0, z: -3.0 },
      { x: -3.2, z: 1.8 },
    ],
    lookAt: { x: -7, z: 7 },
    pause: [4, 7],
  },
  // Down the lake path to warm up by the stone firepit, between two of its benches.
  firepit_warmth: {
    route: [
      { x: -0.4, z: 8 },
      { x: 0.4, z: 12.5 },
      { x: FIREPIT.x - 1.6, z: FIREPIT.z - 1.6 },
    ],
    lookAt: { x: FIREPIT.x, z: FIREPIT.z },
    pause: [6, 9],
  },
  // Out to the end of the dock, looking over the misty water to the mountains.
  dock_view: {
    route: [
      { x: -1.8, z: 15.8 },
      { x: DOCK.x, z: DOCK.z0 + 0.5 },
      { x: DOCK.x, z: DOCK.z1 - 1.0 },
    ],
    lookAt: { x: -10, z: 46 },
    pause: [7, 10],
  },
  // Back up the shore to the edge of the pines, looking into the forest.
  pine_edge: {
    route: [
      { x: DOCK.x, z: DOCK.z0 + 0.5 },
      { x: -8, z: 9 },
      { x: -8, z: -1 },
      { x: -14.5, z: -7.5 },
    ],
    lookAt: { x: -21, z: -10 },
    pause: [5, 8],
  },
};

/** Where the companion stands at a stop. */
export function stopPoint(stop: NpcStopId): Point {
  const route = STOPS[stop].route;
  const last = route[route.length - 1];
  if (!last) throw new Error(`Stop ${stop} has no route`);
  return last;
}
