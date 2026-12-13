// Stone skipping at the dock's skipping-stones pile: the stance the player takes,
// the pull-and-flick throw, and the shallow-angle bounce physics of a thrown stone.
// Pure ECS: positions live on transforms; the lake's surface is layout data.

import {
  DOCK,
  onDock,
  SKIP_THROW,
  shoreDistance,
  terrainHeight,
  WATER_Y,
} from '../../systems/layout';
import { transformAt, type ClearingWorld } from '../components';
import type { Entity } from '../world';

/** A resolved throw: horizontal speed, launch angle above the water, aim offset. */
export interface ThrowSpec {
  /** m/s. */
  speed: number;
  /** Launch angle above the horizon (radians). */
  launch: number;
  /** Radians off the player's facing (negative = left). */
  aim: number;
}

/** Drag distance (px) that pulls the throw to full power. */
export const PULL_FULL = 190;
/** Flick speed (px/s at release) that adds the full wrist-snap bonus. */
export const FLICK_FULL = 2400;

/**
 * Turns a pull-and-flick drag into a throw: pulling down-and-back gives the flat,
 * fast side-arm release skipping wants; pulling up lobs it steeply into a plunk;
 * pulling sideways aims left and right. A quick release (flick px/s) adds crispness.
 */
export function throwFromDrag(dx: number, dy: number, flick = 0): ThrowSpec {
  const pull = Math.min(1, Math.hypot(dx, dy) / PULL_FULL);
  const wrist = Math.min(1, Math.max(0, flick) / FLICK_FULL);
  const speed = 3.4 + 9.4 * Math.min(1, pull + wrist * 0.3);
  const launch = (Math.PI / 180) * Math.min(40, Math.max(4, 28 - dy * 0.3));
  const aim = (Math.PI / 180) * Math.min(26, Math.max(-26, dx * 0.18));
  return { speed, launch, aim };
}

/** Steps the player up to the stones, lake-facing and still: the skipping stance. */
export function enterSkipping(world: ClearingWorld, who: Entity): void {
  const t = world.get(who, 'transform');
  const m = world.get(who, 'mover');
  if (!t) return;
  t.x = t.prevX = SKIP_THROW.x;
  t.z = t.prevZ = SKIP_THROW.z;
  t.heading = t.prevHeading = SKIP_THROW.heading;
  if (m) {
    m.vx = m.vz = m.wantX = m.wantZ = m.speed = 0;
    m.face = SKIP_THROW.heading;
  }
  world.add(who, 'skipping', { since: world.res.time });
}

/** Walks away from the stones (the player keeps standing where they were). */
export function stopSkipping(world: ClearingWorld, who: Entity): void {
  world.remove(who, 'skipping');
}

export function isSkipping(world: ClearingWorld, who: Entity): boolean {
  return world.has(who, 'skipping');
}

/** Hand height the stone leaves from. */
const HAND_Y = 1.15;
/** How far ahead of the player the stone releases. */
const RELEASE = 0.42;

/** Releases a stone with the resolved throw. Returns the new stone entity. */
export function throwStone(world: ClearingWorld, who: Entity, spec: ThrowSpec): Entity | undefined {
  const t = world.get(who, 'transform');
  if (!t || !world.has(who, 'skipping')) return undefined;
  const e = world.create();
  const h = t.heading + spec.aim;
  const flat = spec.speed * Math.cos(spec.launch);
  world.add(
    e,
    'transform',
    transformAt(t.x + Math.sin(h) * RELEASE, t.z + Math.cos(h) * RELEASE, h, t.y + HAND_Y),
  );
  world.add(e, 'stone', {
    vx: Math.sin(h) * flat,
    vy: spec.speed * Math.sin(spec.launch),
    vz: Math.cos(h) * flat,
    skips: 0,
    spin: 9 + spec.speed,
  });
  return e;
}

/** Predicted flight of a throw (for the aim arc), sampled until it lands. */
export function stoneArc(
  world: ClearingWorld,
  who: Entity,
  spec: ThrowSpec,
  steps = 16,
): { x: number; y: number; z: number }[] {
  const t = world.get(who, 'transform');
  if (!t) return [];
  const h = t.heading + spec.aim;
  const flat = spec.speed * Math.cos(spec.launch);
  let x = t.x + Math.sin(h) * RELEASE;
  let z = t.z + Math.cos(h) * RELEASE;
  let y = t.y + HAND_Y;
  let vy = spec.speed * Math.sin(spec.launch);
  const vx = Math.sin(h) * flat;
  const vz = Math.cos(h) * flat;
  const out: { x: number; y: number; z: number }[] = [];
  const dt = 0.06;
  for (let i = 0; i < steps; i++) {
    vy -= 9.8 * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    out.push({ x, y, z });
    if (y <= contactY(x, z)) break;
  }
  return out;
}

/** Gravity. */
const G = 9.8;
/** Largest incidence angle (radians) that still skips: flat side-arm throws only. */
const SKIP_ANGLE = 0.55;
/** Lowest horizontal speed (m/s) that still carries a skip. */
const SKIP_SPEED = 2.1;
/** Velocity kept through a skip: the water takes a share each bounce. */
const REST_VERTICAL = 0.42;
const REST_HORIZONTAL = 0.74;
/** Give up after this many skips (the stone has spent its spin). */
const MAX_SKIPS = 14;
/** How far over the shore line counts as open water. */
const OVER_WATER = -0.1;

/** The surface a stone meets at (x, z): the water, the dock deck, or the ground. */
function contactY(x: number, z: number): number {
  if (shoreDistance(x, z) < OVER_WATER) return WATER_Y;
  return onDock(x, z) ? DOCK.y : terrainHeight(x, z);
}

/**
 * Ballistic flight with shallow-angle skips: a stone that meets the water low and
 * fast skims off with damped velocity (each skip flatter and shorter than the last,
 * until a plunk); a steep or tired one sinks. Stones that reach land or the dock
 * deck just thud. Emits `stone-skip` per bounce and `stone-sunk` when it ends.
 */
export function stoneSkipSystem(world: ClearingWorld, dt: number): void {
  for (const e of world.query('stone', 'transform')) {
    const t = world.get(e, 'transform');
    const s = world.get(e, 'stone');
    if (!t || !s) continue;
    t.prevX = t.x;
    t.prevY = t.y;
    t.prevZ = t.z;
    t.prevHeading = t.heading;

    s.vy -= G * dt;
    const drag = 1 - 0.04 * dt;
    s.vx *= drag;
    s.vz *= drag;
    t.x += s.vx * dt;
    t.y += s.vy * dt;
    t.z += s.vz * dt;
    s.spin *= 1 - 0.5 * dt;
    t.heading += s.spin * dt;

    const overWater = shoreDistance(t.x, t.z) < OVER_WATER;
    const groundY = overWater ? WATER_Y : onDock(t.x, t.z) ? DOCK.y : terrainHeight(t.x, t.z);
    if (t.y <= groundY && s.vy < 0) {
      const flat = Math.hypot(s.vx, s.vz);
      const incidence = Math.atan2(-s.vy, flat);
      if (overWater && s.skips < MAX_SKIPS && flat > SKIP_SPEED && incidence < SKIP_ANGLE) {
        // A skip: bounce off the surface with damped velocity.
        t.y = groundY + 0.002;
        s.vy = -s.vy * REST_VERTICAL;
        s.vx *= REST_HORIZONTAL;
        s.vz *= REST_HORIZONTAL;
        s.spin *= 0.8;
        s.skips++;
        world.emit({ type: 'stone-skip', x: t.x, z: t.z, skips: s.skips });
        continue;
      }
      world.emit({ type: 'stone-sunk', x: t.x, z: t.z, skips: s.skips, water: overWater });
      world.destroy(e);
      continue;
    }
    // Flew off the world or fell through the ground (a t.y already below contact).
    if (t.y < -4 || t.x * t.x + t.z * t.z > 110 * 110) world.destroy(e);
  }
}

/** The heading the player's throw should face (used to aim the stance's camera). */
export function skipFacing(): number {
  return SKIP_THROW.heading;
}
