import type { ClearingWorld } from '../components';
import { standUp } from '../interior';
import { stopFishing } from './fishing';
import { stopSkipping } from './stoneSkip';

/** A push on the thumbstick (or WASD) this firm gets the player up out of a chair. */
const STAND_INTENT = 0.35;

/** Turns the view's world-space move intent into the player's desired velocity. */
export function playerControlSystem(world: ClearingWorld): void {
  const { intent } = world.res;
  for (const e of world.query('player', 'mover')) {
    const m = world.get(e, 'mover');
    if (!m) continue;
    if (world.has(e, 'seated')) {
      if (Math.hypot(intent.x, intent.z) < STAND_INTENT) {
        m.wantX = m.wantZ = 0;
        continue;
      }
      standUp(world, e); // moving is how you get up; then walk on this same step
    }
    if (world.has(e, 'skipping')) {
      if (Math.hypot(intent.x, intent.z) < STAND_INTENT) {
        m.wantX = m.wantZ = 0;
        continue;
      }
      stopSkipping(world, e); // walking away ends the stance; then walk on this step
    }
    if (world.has(e, 'paddling')) {
      m.wantX = m.wantZ = 0; // the thumbstick steers the canoe instead (paddleSystem)
      continue;
    }
    if (world.has(e, 'fishing')) {
      if (Math.hypot(intent.x, intent.z) < STAND_INTENT) {
        m.wantX = m.wantZ = 0;
        continue;
      }
      stopFishing(world, e); // walking away puts the rod down; then walk on this step
    }
    m.wantX = intent.x * m.maxSpeed;
    m.wantZ = intent.z * m.maxSpeed;
  }
}
