import type { BoxCollider, CircleCollider, ClearingWorld, Transform } from '../components';

function pushOutOfBox(p: Transform, b: BoxCollider, r: number): void {
  const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  if (d >= r) return;
  if (d > 1e-5) {
    p.x = cx + (dx / d) * r;
    p.z = cz + (dz / d) * r;
    return;
  }
  // Centre inside the box: leave through the nearest edge.
  const exits = [p.x - b.minX, b.maxX - p.x, p.z - b.minZ, b.maxZ - p.z];
  const i = exits.indexOf(Math.min(...exits));
  if (i === 0) p.x = b.minX - r;
  else if (i === 1) p.x = b.maxX + r;
  else if (i === 2) p.z = b.minZ - r;
  else p.z = b.maxZ + r;
}

function pushOutOfCircle(p: Transform, c: CircleCollider, r: number): void {
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const min = c.r + r;
  const d = Math.hypot(dx, dz);
  if (d < min && d > 1e-5) {
    p.x = c.x + (dx / d) * min;
    p.z = c.z + (dz / d) * min;
  }
}

/**
 * Keeps bodies out of static colliders, the lake and the clearing bounds, and keeps bodies
 * (player, companion) from overlapping each other.
 */
export function collisionSystem(world: ClearingWorld): void {
  const bodies = world.query('transform', 'body');
  for (const e of bodies) {
    const p = world.get(e, 'transform');
    const r = world.get(e, 'body')?.radius ?? 0;
    if (!p || world.has(e, 'seated') || world.has(e, 'paddling')) continue; // a seated body is on the chair, inside its box
    for (const [, box] of world.each('box')) pushOutOfBox(p, box, r);
    for (const [, c] of world.each('circle')) pushOutOfCircle(p, c, r);
    // The lake: slide along the shore rather than wading in.
    const { blocked } = world.res;
    if (blocked(p.x, p.z)) {
      p.y = p.prevY; // the step's height was eased toward the water: keep the last one
      if (!blocked(p.x, p.prevZ)) p.z = p.prevZ;
      else if (!blocked(p.prevX, p.z)) p.x = p.prevX;
      else {
        p.x = p.prevX;
        p.z = p.prevZ;
      }
    }
    const dist = Math.hypot(p.x, p.z);
    const max = world.res.boundsRadius;
    if (dist > max) {
      p.x *= max / dist;
      p.z *= max / dist;
    }
  }
  // Body vs body: split the overlap.
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = world.get(bodies[i] ?? 0, 'transform');
      const b = world.get(bodies[j] ?? 0, 'transform');
      const ra = world.get(bodies[i] ?? 0, 'body')?.radius ?? 0;
      const rb = world.get(bodies[j] ?? 0, 'body')?.radius ?? 0;
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const overlap = ra + rb - d;
      if (overlap <= 0 || d < 1e-5) continue;
      const nx = dx / d;
      const nz = dz / d;
      // Someone sitting doesn't get nudged off the chair: the other body steps aside.
      const sa = world.has(bodies[i] ?? 0, 'seated');
      const sb = world.has(bodies[j] ?? 0, 'seated');
      if (sa && sb) continue;
      const ka = sa ? 0 : sb ? 1 : 0.5;
      const kb = 1 - ka;
      a.x -= nx * overlap * ka;
      a.z -= nz * overlap * ka;
      b.x += nx * overlap * kb;
      b.z += nz * overlap * kb;
    }
  }
}
