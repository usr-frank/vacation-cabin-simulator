import type { ClearingWorld } from '../components';
import { angleDiff, damp } from '../math';

/**
 * Integrates every mover: eases velocity toward the desired velocity, turns to
 * face the direction of travel (or `face` while standing), and settles onto the
 * walkable ground height (porch deck, steps). A seated body stays put.
 */
export function movementSystem(world: ClearingWorld, dt: number): void {
  for (const e of world.query('transform', 'mover')) {
    const t = world.get(e, 'transform');
    const m = world.get(e, 'mover');
    if (!t || !m) continue;
    t.prevX = t.x;
    t.prevY = t.y;
    t.prevZ = t.z;
    t.prevHeading = t.heading;
    if (world.has(e, 'paddling')) continue; // the canoe carries them (paddleSystem)
    if (world.has(e, 'seated')) {
      // Sitting: stay on the seat (views add the chair's rock).
      m.vx = m.vz = m.speed = 0;
      t.y += (world.res.heightAt(t.x, t.z) - t.y) * damp(14, dt);
      continue;
    }

    const k = damp(m.accel, dt);
    m.vx += (m.wantX - m.vx) * k;
    m.vz += (m.wantZ - m.vz) * k;
    t.x += m.vx * dt;
    t.z += m.vz * dt;
    m.speed = Math.hypot(m.vx, m.vz);

    const want = Math.hypot(m.wantX, m.wantZ);
    const target = want > 0.05 ? Math.atan2(m.wantX, m.wantZ) : m.face;
    if (target !== null) t.heading += angleDiff(t.heading, target) * damp(m.turnRate, dt);
    // Keep heading bounded so interpolation never spins the long way.
    t.heading = Math.atan2(Math.sin(t.heading), Math.cos(t.heading));
    if (Math.abs(angleDiff(t.prevHeading, t.heading)) > Math.PI / 2) t.prevHeading = t.heading;

    t.y += (world.res.heightAt(t.x, t.z) - t.y) * damp(14, dt);
  }
}
