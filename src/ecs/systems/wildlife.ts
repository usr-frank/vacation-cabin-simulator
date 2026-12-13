// Ambient wildlife: loons drifting (and diving) on the lake, deer appearing at the
// meadow edge at dusk, birds flitting between the pines, and fireflies winking
// around the firepit at dusk. Pure ECS: creatures are `critter` entities with a
// transform; views only read them and draw meshes.
//
// M9A contract (M9A_DESIGN.md §8): wildlife reads only the season (here derived
// as `seasonOf(res.day)` — the same value M9A's `res.season` will mirror), a
// structural weather hint, and `isDusk`. `wildlifeOdds` keeps every seasonal and
// weather switch in one place so the rebase swaps two arguments, nothing else.

import { DOCK, FIREPIT, heightAt, SHED, WATER_Y } from '../../systems/layout';
import { isDusk } from '../../systems/interior';
import { seasonOf, type Season } from '../../systems/season';
import { transformAt, type ClearingWorld, type Critter, type CritterKind } from '../components';
import { headingTo } from '../math';
import type { Entity } from '../world';

/** How many of each creature the season invites (before weather). */
const SEASON_COUNTS: Record<Season, WildlifeOdds> = {
  spring: { loons: 2, deer: 2, birds: 4, fireflies: 14 },
  summer: { loons: 2, deer: 2, birds: 5, fireflies: 24 },
  autumn: { loons: 1, deer: 2, birds: 3, fireflies: 10 },
  winter: { loons: 0, deer: 1, birds: 1, fireflies: 0 },
};

export interface WildlifeOdds {
  loons: number;
  deer: number;
  birds: number;
  fireflies: number;
}

/**
 * The weather M9A will hand this through `res.weather` (a structural match kept
 * loose here so the parallel branch needs no import): rain and snow send the
 * birds and loons away and smother the fireflies; mist dims everything a little.
 */
export interface WeatherHint {
  sky?: string;
  intensity?: number;
}

/** The evening's guest list for a season (optionally trimmed by weather). */
export function wildlifeOdds(season: Season, weather?: WeatherHint): WildlifeOdds {
  const base = SEASON_COUNTS[season];
  const sky = weather?.sky ?? 'clear';
  const k = { clear: 1, overcast: 0.85, mist: 0.7, rain: 0.35, snow: 0.3 }[sky] ?? 1;
  const indoors = sky === 'rain' || sky === 'snow';
  return {
    loons: Math.round(base.loons * k),
    deer: Math.round(base.deer * Math.max(k, 0.6)), // deer still come out in weather
    birds: Math.round(base.birds * k),
    fireflies: indoors ? 0 : Math.round(base.fireflies * k),
  };
}

// ---------------------------------------------------------------------------
// Where the wildlife lives
// ---------------------------------------------------------------------------

/** Drift centres for the loons: open water, well inside the lake pools. */
const LOON_HOMES: readonly { x: number; z: number }[] = [
  { x: -10, z: 46 },
  { x: -24, z: 40 },
  { x: 8, z: 44 },
];
/** How far from home a loon drifts. */
const LOON_RANGE = 6;

/** Where deer step out at dusk: the meadow's edge, right at the tree line. */
const DEER_SPOTS: readonly { x: number; z: number }[] = [
  { x: -18.5, z: 5.5 },
  { x: 19, z: 4 },
];
/** How far deer amble while grazing, and how far in they retreat at dawn. */
const DEER_AMBLE = 5;
const DEER_RETREAT = 9;
const DEER_WALK = 0.55;
const DEER_LEAVE = 1.25;

/** Fixed bird perches beyond the pine tops (shed ridge, the dock's end post). */
const BIRD_PERCHES: readonly { x: number; y: number; z: number }[] = [
  { x: SHED.x, y: 2.85, z: SHED.z },
  { x: DOCK.x, y: 0.5, z: DOCK.z1 - 0.2 },
];
/** Bird flight speed, m/s. */
const BIRD_SPEED = 5.5;
const BIRD_ARC = 1.6;

/** Ring around the firepit the fireflies wander. */
const FIREFLY_R_MIN = 1.2;
const FIREFLY_R_MAX = 5.2;

/** The clearing's centre, for filtering pine trunks out of the circle colliders. */
const CLEARING = { x: 0, z: -5 };
const PERCH_MIN = 14;
const PERCH_MAX = 42;

// ---------------------------------------------------------------------------
// Spawning
// ---------------------------------------------------------------------------

function spawnCritter(
  world: ClearingWorld,
  kind: CritterKind,
  x: number,
  z: number,
  y: number,
  home: { x: number; z: number },
  seed: number,
): Entity {
  const e = world.create();
  world.add(e, 'transform', transformAt(x, z, world.res.rand() * Math.PI * 2, y));
  world.add(e, 'critter', {
    kind,
    mode: 'settle',
    timer: 0.5 + world.res.rand() * 2,
    homeX: home.x,
    homeZ: home.z,
    tx: x,
    ty: y,
    tz: z,
    leg: 0,
    fromX: x,
    fromY: y,
    fromZ: z,
    seed,
    aux: 6 + world.res.rand() * 30, // loon call / deer pause stagger
  });
  return e;
}

function countByKind(world: ClearingWorld): Record<CritterKind, number> {
  const c: Record<CritterKind, number> = { loon: 0, deer: 0, bird: 0, firefly: 0 };
  for (const [, k] of world.each('critter')) {
    if (k.kind === 'deer' && k.mode === 'leave') continue; // on its way out already
    if (k.kind === 'firefly' && k.mode === 'dim') continue;
    c[k.kind]++;
  }
  return c;
}

/** Pine trunks make perches: circle colliders out where the forest starts. */
function birdPerches(world: ClearingWorld): { x: number; y: number; z: number }[] {
  const spots = [...BIRD_PERCHES];
  for (const [, c] of world.each('circle')) {
    const d = Math.hypot(c.x - CLEARING.x, c.z - CLEARING.z);
    if (c.r > 0.5 || d < PERCH_MIN || d > PERCH_MAX || c.z > 20) continue;
    spots.push({ x: c.x, y: 3.4 + world.res.rand() * 2.2, z: c.z });
  }
  return spots;
}

/** Brings the population to the season's count; dusk invites the deer and fireflies. */
function ensurePopulation(world: ClearingWorld): void {
  const dusk = isDusk(world.res.today);
  // Until M9A lands `res.weather`, the day alone decides the season and the sky
  // stays fair — after the rebase these two arguments become world.res.season
  // and world.res.weather.
  const odds = wildlifeOdds(seasonOf(world.res.day), undefined);
  const have = countByKind(world);

  for (let i = have.loon; i < odds.loons; i++) {
    const home = LOON_HOMES[i % LOON_HOMES.length];
    if (!home) continue;
    spawnCritter(world, 'loon', home.x, home.z, WATER_Y, home, i * 2.3 + world.res.rand() * 9);
  }
  if (have.loon > odds.loons) letExtrasGo(world, 'loon', have.loon - odds.loons);

  for (let i = have.bird; i < odds.birds; i++) {
    const p = birdPerches(world);
    const perch = p[Math.floor(world.res.rand() * p.length)] ?? BIRD_PERCHES[0];
    if (!perch) continue;
    const e = spawnCritter(world, 'bird', perch.x, perch.z, perch.y, perch, world.res.rand() * 9);
    const c = world.get(e, 'critter');
    if (c) c.mode = 'perched';
  }
  if (have.bird > odds.birds) letExtrasGo(world, 'bird', have.bird - odds.birds);

  if (dusk) {
    for (let i = have.deer; i < odds.deer; i++) {
      const spot = DEER_SPOTS[Math.floor(world.res.rand() * DEER_SPOTS.length)];
      if (!spot) continue;
      const e = spawnCritter(
        world,
        'deer',
        spot.x,
        spot.z,
        heightAt(spot.x, spot.z),
        spot,
        world.res.rand() * 9,
      );
      const c = world.get(e, 'critter');
      if (c) c.mode = 'watch';
    }
    for (let i = have.firefly; i < odds.fireflies; i++) {
      const a = world.res.rand() * Math.PI * 2;
      const r = FIREFLY_R_MIN + world.res.rand() * (FIREFLY_R_MAX - FIREFLY_R_MIN);
      const home = { x: FIREPIT.x + Math.cos(a) * r, z: FIREPIT.z + Math.sin(a) * r };
      const e = spawnCritter(
        world,
        'firefly',
        home.x,
        home.z,
        0.5 + world.res.rand() * 0.8,
        home,
        world.res.rand() * 9,
      );
      const c = world.get(e, 'critter');
      if (c) c.mode = 'glow';
    }
  }
  // Morning sends them home: deer wander back into the pines, fireflies dim.
  if (!dusk) {
    for (const [e, k] of world.each('critter')) {
      if (k.kind === 'deer' && k.mode !== 'leave') startLeaving(world, e, k);
      if (k.kind === 'firefly' && k.mode === 'glow') {
        k.mode = 'dim';
        k.timer = 1.6;
      }
    }
  }
}

/** Day-boundary clean-up: extra loons and birds just aren't there next morning. */
function letExtrasGo(world: ClearingWorld, kind: CritterKind, n: number): void {
  let gone = 0;
  for (const [e, k] of world.each('critter')) {
    if (gone >= n) return;
    if (k.kind !== kind) continue;
    world.destroy(e);
    gone++;
  }
}

// ---------------------------------------------------------------------------
// Per-kind behaviour
// ---------------------------------------------------------------------------

function updateLoon(world: ClearingWorld, e: Entity, c: Critter, t: number, dt: number): void {
  const tr = world.get(e, 'transform');
  if (!tr) return;
  c.aux -= dt; // call cooldown
  if (c.aux <= 0) {
    world.emit({ type: 'critter-call', kind: 'loon', x: tr.x, z: tr.z });
    c.aux = 25 + world.res.rand() * 30;
  }
  if (c.mode === 'settle' || c.mode === 'drift') {
    c.mode = 'drift';
    c.timer -= dt;
    // A slow circling drift around home, heading along the tangent.
    c.tx += (0.12 + 0.05 * Math.sin(t * 0.05 + c.seed)) * dt;
    const r = LOON_RANGE * (0.6 + 0.4 * Math.sin(t * 0.07 + c.seed * 2));
    tr.x = c.homeX + Math.cos(c.tx) * r;
    tr.z = c.homeZ + Math.sin(c.tx) * r;
    tr.y += (WATER_Y - tr.y) * Math.min(1, 2 * dt);
    tr.heading = c.tx + Math.PI / 2;
    if (c.timer <= 0) {
      if (world.res.rand() < 0.35) {
        c.mode = 'dive';
        c.timer = 4 + world.res.rand() * 5;
      } else {
        c.timer = 10 + world.res.rand() * 18;
      }
    }
    return;
  }
  if (c.mode === 'dive') {
    c.timer -= dt;
    tr.y += (-0.75 - tr.y) * Math.min(1, 1.6 * dt);
    if (c.timer <= 0) {
      // Surfaces a short way off: nudge the drift centre, but keep it anchored
      // to the loon's original patch of open water.
      const anchor = nearestLoonAnchor(c.homeX, c.homeZ);
      c.mode = 'drift';
      c.timer = 8 + world.res.rand() * 14;
      c.homeX = clamp(anchor.x - 3, anchor.x + 3, c.homeX + (world.res.rand() - 0.5) * 4);
      c.homeZ = clamp(anchor.z - 3, anchor.z + 3, c.homeZ + (world.res.rand() - 0.5) * 4);
    }
  }
}

function nearestLoonAnchor(x: number, z: number): { x: number; z: number } {
  let best = LOON_HOMES[0] ?? { x: -10, z: 46 };
  let bestD = Infinity;
  for (const h of LOON_HOMES) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

function clamp(lo: number, hi: number, v: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function updateDeer(world: ClearingWorld, e: Entity, c: Critter, dt: number): void {
  const tr = world.get(e, 'transform');
  if (!tr) return;
  c.timer -= dt;
  /** Ambles toward (tx, tz); returns true once it arrives. */
  const step = (speed: number): boolean => {
    const dx = c.tx - tr.x;
    const dz = c.tz - tr.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) return true;
    tr.x += (dx / d) * speed * dt;
    tr.z += (dz / d) * speed * dt;
    tr.heading = headingTo(0, 0, dx, dz);
    return false;
  };
  switch (c.mode) {
    case 'watch':
      if (c.timer <= 0) {
        if (world.res.rand() < 0.45) {
          c.mode = 'graze';
          c.timer = 4 + world.res.rand() * 5;
        } else {
          // Amble to a fresh patch of meadow edge.
          const a = world.res.rand() * Math.PI * 2;
          const r = 1.5 + world.res.rand() * DEER_AMBLE;
          c.tx = c.homeX + Math.cos(a) * r;
          c.tz = c.homeZ + Math.sin(a) * r;
          c.mode = 'wander';
        }
      }
      break;
    case 'graze':
      if (c.timer <= 0) {
        c.mode = 'watch';
        c.timer = 2.5 + world.res.rand() * 4;
      }
      break;
    case 'wander':
      if (step(DEER_WALK)) {
        c.mode = 'watch';
        c.timer = 2 + world.res.rand() * 4;
      }
      break;
    case 'leave':
      if (step(DEER_LEAVE) || c.timer <= 0) world.destroy(e);
      break;
    default:
      c.mode = 'watch';
      c.timer = 2 + world.res.rand() * 3;
  }
  tr.y = heightAt(tr.x, tr.z);
}

function startLeaving(world: ClearingWorld, e: Entity, c: Critter): void {
  const tr = world.get(e, 'transform');
  // Walk off away from the clearing, deeper into the pines.
  const out = headingTo(CLEARING.x, CLEARING.z, c.homeX, c.homeZ);
  c.tx = c.homeX + Math.sin(out) * DEER_RETREAT;
  c.tz = c.homeZ + Math.cos(out) * DEER_RETREAT;
  c.mode = 'leave';
  c.timer = 30; // failsafe
  if (tr) tr.heading = out;
}

function updateBird(world: ClearingWorld, e: Entity, c: Critter, dt: number): void {
  const tr = world.get(e, 'transform');
  if (!tr) return;
  if (c.mode === 'flying') {
    const d = Math.hypot(c.tx - c.fromX, c.tz - c.fromZ);
    c.leg = Math.min(1, c.leg + (BIRD_SPEED * dt) / Math.max(0.4, d));
    const t = c.leg;
    tr.x = c.fromX + (c.tx - c.fromX) * t;
    tr.z = c.fromZ + (c.tz - c.fromZ) * t;
    tr.y = c.fromY + (c.ty - c.fromY) * t + Math.sin(t * Math.PI) * BIRD_ARC;
    tr.heading = headingTo(c.fromX, c.fromZ, c.tx, c.tz);
    if (c.leg >= 1) {
      c.mode = 'perched';
      c.timer = 2 + world.res.rand() * 7;
    }
    return;
  }
  // Perched: wait, then flit off to another perch.
  if (c.mode !== 'perched') c.mode = 'perched';
  c.timer -= dt;
  if (c.timer > 0) return;
  const p = birdPerches(world);
  let pick = p[Math.floor(world.res.rand() * p.length)];
  for (let guard = 0; guard < 4 && pick && pick.x === c.fromX && pick.z === c.fromZ; guard++) {
    pick = p[Math.floor(world.res.rand() * p.length)];
  }
  if (!pick) {
    c.timer = 4;
    return;
  }
  c.fromX = tr.x;
  c.fromY = tr.y;
  c.fromZ = tr.z;
  c.tx = pick.x;
  c.ty = pick.y;
  c.tz = pick.z;
  c.leg = 0;
  c.mode = 'flying';
}

function updateFirefly(world: ClearingWorld, e: Entity, c: Critter, t: number, dt: number): void {
  const tr = world.get(e, 'transform');
  if (!tr) return;
  if (c.mode === 'dim') {
    c.timer -= dt;
    if (c.timer <= 0) world.destroy(e);
    return;
  }
  const s = c.seed;
  tr.x = c.homeX + Math.sin(t * 0.55 + s) * 1.3 + Math.sin(t * 1.7 + s * 2) * 0.4;
  tr.z = c.homeZ + Math.cos(t * 0.45 + s * 1.3) * 1.1 + Math.cos(t * 1.3 + s * 3) * 0.3;
  tr.y = Math.max(0.25, 0.55 + 0.45 * Math.sin(t * 0.9 + s * 2.4) + 0.15 * Math.sin(t * 2.3 + s));
}

/**
 * Keeps the clearing's ambient wildlife alive: ensures the season's population
 * (deer and fireflies only while it is dusk), then steps each critter's behaviour.
 */
export function wildlifeSystem(world: ClearingWorld, dt: number): void {
  ensurePopulation(world);
  const t = world.res.time;
  for (const [e, c] of world.each('critter')) {
    const tr = world.get(e, 'transform');
    if (tr) {
      tr.prevX = tr.x;
      tr.prevY = tr.y;
      tr.prevZ = tr.z;
      tr.prevHeading = tr.heading;
    }
    switch (c.kind) {
      case 'loon':
        updateLoon(world, e, c, t, dt);
        break;
      case 'deer':
        updateDeer(world, e, c, dt);
        break;
      case 'bird':
        updateBird(world, e, c, dt);
        break;
      case 'firefly':
        updateFirefly(world, e, c, t, dt);
        break;
    }
  }
}
