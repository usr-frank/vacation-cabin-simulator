import type { ClearingWorld } from '../components';

/** Turns the view's world-space move intent into the player's desired velocity. */
export function playerControlSystem(world: ClearingWorld): void {
  const { intent } = world.res;
  for (const e of world.query('player', 'mover')) {
    const m = world.get(e, 'mover');
    if (!m) continue;
    m.wantX = intent.x * m.maxSpeed;
    m.wantZ = intent.z * m.maxSpeed;
  }
}
