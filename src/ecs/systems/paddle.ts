// The canoe: climb in from the dock, paddle round the cove with the thumbstick (or WASD) at an
// easy pace, and step back onto the dock whenever you like. No timers, nothing to fail.
// Pure ECS: the player's transform rides the canoe, and the view draws `res.canoe`.

import { canPaddle, CANOE, CANOE_LANDING, DOCK, WATER_Y } from '../../systems/layout';
import { playerOf, type ClearingWorld } from '../components';
import { angleDiff, damp } from '../math';
import type { Entity } from '../world';

/** Top paddling speed, m/s: a calm pace. */
export const PADDLE_SPEED = 1.5;
/** How fast the bow turns toward where the stick points, rad/s. */
const TURN_RATE = 1.7;
/** Metres between oar dips. */
const STROKE = 2.2;
/** The paddler sits this high above the water (the canoe's bench). */
export const CANOE_SEAT_Y = WATER_Y + 0.15;
/** Which way the oar enters, relative to the heading (a little to the side). */
const OAR_SIDE = 0.6;

export function isPaddling(world: ClearingWorld, who: Entity): boolean {
  return world.has(who, 'paddling');
}

/** Climbs into the moored canoe. The paddler faces out over the lake. */
export function boardCanoe(world: ClearingWorld, who: Entity): void {
  const t = world.get(who, 'transform');
  const m = world.get(who, 'mover');
  if (!t) return;
  const heading = 0; // bow toward the open lake (+Z)
  world.res.canoe = { x: CANOE.x, z: CANOE.z, heading, boarded: true };
  t.x = t.prevX = CANOE.x;
  t.z = t.prevZ = CANOE.z;
  t.y = t.prevY = CANOE_SEAT_Y;
  t.heading = t.prevHeading = heading;
  if (m) {
    m.vx = m.vz = m.wantX = m.wantZ = m.speed = 0;
    m.face = heading;
  }
  world.remove(who, 'fishing');
  world.remove(who, 'skipping');
  world.add(who, 'paddling', { since: world.res.time, stroke: 0 });
}

/** Back to the dock: the canoe returns to its mooring and the player steps out onto the deck. */
export function returnToDock(world: ClearingWorld, who: Entity): void {
  const t = world.get(who, 'transform');
  const m = world.get(who, 'mover');
  world.remove(who, 'paddling');
  world.res.canoe = { x: CANOE.x, z: CANOE.z, heading: CANOE.rotation, boarded: false };
  if (!t) return;
  t.x = t.prevX = CANOE_LANDING.x;
  t.z = t.prevZ = CANOE_LANDING.z;
  t.y = t.prevY = DOCK.y;
  t.heading = t.prevHeading = Math.PI / 2; // facing the canoe
  if (m) {
    m.vx = m.vz = m.wantX = m.wantZ = m.speed = 0;
    m.face = t.heading;
  }
}

/** Speed of the canoe right now (0 when nobody is paddling): the view's wake and bob. */
export function canoeSpeed(world: ClearingWorld): number {
  return world.res.canoe.boarded ? canoeVelocity.speed : 0;
}
const canoeVelocity = { speed: 0 };

/**
 * Steers and glides the canoe: the bow turns toward where the stick points, speed builds
 * and fades like a boat's, and the shore, the dock and the cove's edge gently stop it.
 */
export function paddleSystem(world: ClearingWorld, dt: number): void {
  const player = playerOf(world);
  if (player === undefined || !world.has(player, 'paddling')) {
    canoeVelocity.speed = 0;
    return;
  }
  const paddling = world.get(player, 'paddling');
  const t = world.get(player, 'transform');
  const m = world.get(player, 'mover');
  if (!paddling || !t) return;
  if (m) m.vx = m.vz = m.wantX = m.wantZ = m.speed = 0;

  const canoe = world.res.canoe;
  const { x: ix, z: iz } = world.res.intent;
  const mag = Math.min(1, Math.hypot(ix, iz));
  let speed = canoeVelocity.speed;
  if (mag > 0.2) {
    const want = Math.atan2(ix, iz);
    const diff = angleDiff(canoe.heading, want);
    const step = Math.min(Math.abs(diff), TURN_RATE * dt) * Math.sign(diff);
    canoe.heading = Math.atan2(Math.sin(canoe.heading + step), Math.cos(canoe.heading + step));
    const thrust = mag * Math.max(0, Math.cos(diff)) * PADDLE_SPEED;
    speed += (thrust - speed) * damp(1.1, dt);
  } else {
    speed += (0 - speed) * damp(0.55, dt); // glide to a stop
  }

  const dx = Math.sin(canoe.heading) * speed * dt;
  const dz = Math.cos(canoe.heading) * speed * dt;
  if (canPaddle(canoe.x + dx, canoe.z + dz)) {
    canoe.x += dx;
    canoe.z += dz;
  } else if (canPaddle(canoe.x + dx, canoe.z)) {
    canoe.x += dx;
    speed *= 0.6;
  } else if (canPaddle(canoe.x, canoe.z + dz)) {
    canoe.z += dz;
    speed *= 0.6;
  } else {
    speed *= 0.3; // a soft bump against the shore
  }
  canoeVelocity.speed = speed;

  t.prevX = t.x;
  t.prevY = t.y;
  t.prevZ = t.z;
  t.prevHeading = t.heading;
  t.x = canoe.x;
  t.z = canoe.z;
  t.y = CANOE_SEAT_Y;
  t.heading = canoe.heading;

  paddling.stroke += speed * dt;
  if (paddling.stroke >= STROKE) {
    paddling.stroke -= STROKE;
    const side = canoe.heading + Math.PI / 2;
    world.emit({
      type: 'oar-dip',
      x: canoe.x + Math.sin(side) * OAR_SIDE,
      z: canoe.z + Math.cos(side) * OAR_SIDE,
    });
  }
}
