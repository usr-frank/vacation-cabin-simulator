// Fishing off the end of the dock: take up the rod, cast a bobber, wait as long as you like,
// reel in whatever bites and let it go. No timers pressing on you and no way to fail.
// Pure ECS: the bobber's state lives on the player; the view draws the rod, line and float.

import { biteWait, rollFish, type FishKind } from '../../systems/fishing';
import { BOBBER_DISTANCE, FISH_SPOT, onDock } from '../../systems/layout';
import { playerOf, type ClearingWorld } from '../components';
import type { Entity } from '../world';

/** Seconds between the little tug ripples while a fish waits on the line. */
const TUG_EVERY = 2.2;

export function isFishing(world: ClearingWorld, who: Entity): boolean {
  return world.has(who, 'fishing');
}

/** Steps up to the end of the dock with the rod, facing the lake. The line starts in. */
export function enterFishing(world: ClearingWorld, who: Entity): void {
  const t = world.get(who, 'transform');
  const m = world.get(who, 'mover');
  if (!t) return;
  t.x = t.prevX = FISH_SPOT.x;
  t.z = t.prevZ = FISH_SPOT.z;
  t.heading = t.prevHeading = FISH_SPOT.heading;
  if (m) {
    m.vx = m.vz = m.wantX = m.wantZ = m.speed = 0;
    m.face = FISH_SPOT.heading;
  }
  world.add(who, 'fishing', {
    phase: 'idle',
    since: world.res.time,
    biteAt: 0,
    x: FISH_SPOT.x,
    z: FISH_SPOT.z + BOBBER_DISTANCE,
    kind: null,
    nextTug: 0,
  });
}

/** Puts the rod down (walking away does this): the line comes in with nothing on it. */
export function stopFishing(world: ClearingWorld, who: Entity): void {
  world.remove(who, 'fishing');
}

export type FishTap =
  /** The bobber flew out onto the lake. */
  | { type: 'cast' }
  /** Still waiting: nothing yet, and that's fine. */
  | { type: 'wait' }
  /** A fish came in (and goes back). */
  | { type: 'caught'; kind: FishKind }
  | { type: 'none' };

/**
 * One tap does the next gentle thing: cast the line, say it's still quiet, or reel in a
 * bite. After a catch the line is in again, ready to cast.
 */
export function tapFishing(world: ClearingWorld, who: Entity): FishTap {
  const f = world.get(who, 'fishing');
  if (!f) return { type: 'none' };
  if (f.phase === 'idle') {
    f.phase = 'waiting';
    f.since = world.res.time;
    f.biteAt = world.res.time + biteWait(world.res.rand());
    f.x = FISH_SPOT.x + (world.res.rand() - 0.5) * 1.6;
    f.z = FISH_SPOT.z + BOBBER_DISTANCE + (world.res.rand() - 0.5) * 1.2;
    f.kind = null;
    world.emit({ type: 'fish-cast', x: f.x, z: f.z });
    return { type: 'cast' };
  }
  if (f.phase === 'waiting') return { type: 'wait' };
  const kind = f.kind ?? 'trout';
  f.phase = 'idle';
  f.kind = null;
  f.since = world.res.time;
  world.emit({ type: 'fish-caught', kind });
  return { type: 'caught', kind };
}

/** Waiting turns into a tug once the fish arrives, and the tugs keep rippling until you reel in. */
export function fishingSystem(world: ClearingWorld): void {
  const player = playerOf(world);
  if (player === undefined) return;
  const f = world.get(player, 'fishing');
  if (!f) return;
  const now = world.res.time;
  if (f.phase === 'waiting' && now >= f.biteAt) {
    f.phase = 'bite';
    f.kind = rollFish(world.res.season, world.res.weather, world.res.rand());
    f.nextTug = now;
  }
  if (f.phase === 'bite' && now >= f.nextTug) {
    f.nextTug = now + TUG_EVERY;
    world.emit({ type: 'fish-bite', x: f.x, z: f.z });
  }
}

/** Is the player at the water's edge at dawn? Then the day has properly begun. */
export function dawnSystem(world: ClearingWorld): void {
  if (!world.res.today.dawn) return;
  const player = playerOf(world);
  if (player === undefined) return;
  if (world.has(player, 'paddling') || world.has(player, 'fishing')) {
    world.emit({ type: 'dawn-over' });
    return;
  }
  const t = world.get(player, 'transform');
  if (t && onDock(t.x, t.z)) world.emit({ type: 'dawn-over' });
}
