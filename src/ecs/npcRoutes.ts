// The companion's scenic stops and the route points that lead to each one from
// the previous stop in the loop. The points thread around the cabin (up the porch
// steps, through the gap in the railing) so the stroll never walks into a wall;
// local steering and collision handle trees, the stump and the player.

import type { NpcStopId } from '../systems/companion';
import { PORCH_FRONT_Z, STEPS_FRONT_Z, WOODPILE } from '../systems/layout';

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

export const STOPS: Record<NpcStopId, StopDef> = {
  // On the porch, looking out over the clearing at golden hour.
  porch_view: {
    route: [{ x: -6, z: -3.5 }, STEPS_OUT, PORCH_IN, { x: -1.9, z: PORCH_FRONT_Z - 0.9 }],
    lookAt: { x: -2.5, z: 4 },
    pause: [6, 9],
  },
  // Beside the woodpile, checking the stack.
  woodpile_check: {
    route: [PORCH_IN, STEPS_OUT, { x: 2.4, z: -4.6 }, { x: WOODPILE.x - 1.0, z: WOODPILE.z + 1.7 }],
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
  // At the edge of the pines, looking into the forest.
  pine_edge: {
    route: [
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
