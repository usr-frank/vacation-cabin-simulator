import { nextStop } from '../../systems/companion';
import { greetingLine, reactionLine, type ReactionReason } from '../../systems/dialogue';
import { insideCabin } from '../../systems/layout';
import {
  playerOf,
  type ClearingWorld,
  type GreetReason,
  type NpcLoop,
  type Transform,
} from '../components';
import { fireLit, lampsWanted } from '../interior';
import { headingTo } from '../math';
import { STOPS, stopPoint, type Point } from '../npcRoutes';
import type { Entity } from '../world';

/** Player within this distance → the companion turns and says hello. */
export const GREET_RADIUS = 2.4;
/** …and must step this far away before the next proximity greeting. */
const GREET_RESET = 3.6;
const GREET_SECONDS = 3.6;
const GREET_COOLDOWN = 10;
const ARRIVE = 0.35;
/** Seconds without progress before skipping to the next route point. */
const STUCK_SECONDS = 2.5;
/** The companion hears (and reacts to) the player's chores within this distance… */
const HEARING = 8;
const LOOKAHEAD = 1.6;

function routePoint(npc: NpcLoop): Point | undefined {
  return STOPS[npc.stop].route[npc.leg];
}

function between(range: readonly [number, number], rand: () => number): number {
  return range[0] + (range[1] - range[0]) * rand();
}

/** Start walking to the stop after the current one. */
function setOff(npc: NpcLoop): void {
  npc.stop = nextStop(npc.stop);
  npc.leg = 0;
  npc.mode = 'walking';
  npc.stuck = 0;
  npc.bestDist = Infinity;
}

/** Pause what they are doing, face the player and say `line`. */
function speak(world: ClearingWorld, e: Entity, line: string, reason: GreetReason): void {
  const npc = world.get(e, 'npc');
  if (!npc) return;
  if (npc.mode !== 'greeting') npc.resume = npc.mode;
  npc.mode = 'greeting';
  npc.timer = GREET_SECONDS;
  npc.greetCooldown = GREET_COOLDOWN;
  npc.playerNear = true;
  const name = world.get(e, 'appearance')?.character.name ?? 'Friend';
  world.emit({ type: 'greet', npc: e, name, line, reason });
}

/** Make the companion stop, face the player and say a line. */
export function greet(world: ClearingWorld, e: Entity, reason: 'near' | 'tap'): void {
  const npc = world.get(e, 'npc');
  if (!npc) return;
  const line = greetingLine(
    npc.stop,
    npc.line++,
    fireLit(world),
    lampsWanted(world),
    world.res.firepitLit,
    world.res.today.dawn,
  );
  speak(world, e, line, reason);
}

/** True if both stand on the same side of the cabin wall (both in, or both out). */
function sameRoom(a: Transform, b: Transform): boolean {
  return insideCabin(a.x, a.z) === insideCabin(b.x, b.z);
}

/**
 * The companion reacts warmly to something cozy (a fire lit, coffee brewed…) if
 * they can hear it: in the cabin together, or close by outside. Returns whether
 * they did.
 */
export function react(world: ClearingWorld, e: Entity, reason: ReactionReason): boolean {
  const npc = world.get(e, 'npc');
  const t = world.get(e, 'transform');
  const player = playerOf(world);
  const p = player === undefined ? undefined : world.get(player, 'transform');
  if (!npc || !t || !p || !sameRoom(t, p)) return false;
  if (!insideCabin(t.x, t.z) && Math.hypot(t.x - p.x, t.z - p.z) > HEARING) return false;
  speak(world, e, reactionLine(reason, npc.line++), 'react');
  return true;
}

/**
 * Sideways nudge away from obstacles a little ahead (trees, the stump, the player),
 * so the companion steps around them instead of pushing into them.
 */
function avoid(world: ClearingWorld, self: Entity, t: Transform, dx: number, dz: number): Point {
  const radius = world.get(self, 'body')?.radius ?? 0.3;
  let sx = 0;
  let sz = 0;
  const consider = (ox: number, oz: number, or: number): void => {
    const rx = ox - t.x;
    const rz = oz - t.z;
    const ahead = rx * dx + rz * dz; // distance along the walking direction
    if (ahead <= 0 || ahead > LOOKAHEAD) return;
    const side = rx * -dz + rz * dx; // signed lateral offset (+ = obstacle on the left)
    const clear = or + radius + 0.25;
    if (Math.abs(side) >= clear) return;
    const strength = (1 - ahead / LOOKAHEAD) * (1 - Math.abs(side) / clear);
    const dir = side >= 0 ? -1 : 1; // steer to the free side
    sx += -dz * dir * strength;
    sz += dx * dir * strength;
  };
  for (const [, c] of world.each('circle')) consider(c.x, c.z, c.r);
  for (const other of world.query('body', 'transform')) {
    if (other === self) continue;
    const o = world.get(other, 'transform');
    if (o) consider(o.x, o.z, world.get(other, 'body')?.radius ?? 0.3);
  }
  return { x: sx, z: sz };
}

/** The companion's cozy stroll: walk → pause and look around → next stop; greet the player. */
export function npcLoopSystem(world: ClearingWorld, dt: number): void {
  const player = playerOf(world);
  const p = player === undefined ? undefined : world.get(player, 'transform');

  for (const e of world.query('npc', 'transform', 'mover')) {
    const npc = world.get(e, 'npc');
    const t = world.get(e, 'transform');
    const m = world.get(e, 'mover');
    if (!npc || !t || !m) continue;
    npc.greetCooldown = Math.max(0, npc.greetCooldown - dt);

    // Proximity greeting, with hysteresis so it happens once per approach.
    if (p) {
      // Through a wall doesn't count: a closed room muffles hellos.
      const d = sameRoom(p, t) ? Math.hypot(p.x - t.x, p.z - t.z) : Infinity;
      if (d > GREET_RESET) npc.playerNear = false;
      if (d < GREET_RADIUS && !npc.playerNear && npc.greetCooldown <= 0) greet(world, e, 'near');
      else if (d < GREET_RADIUS) npc.playerNear = true;
    }

    m.wantX = 0;
    m.wantZ = 0;
    switch (npc.mode) {
      case 'greeting': {
        if (p) m.face = headingTo(t.x, t.z, p.x, p.z);
        npc.timer -= dt;
        if (npc.timer <= 0) {
          npc.mode = npc.resume;
          if (npc.mode === 'pausing') {
            const look = STOPS[npc.stop].lookAt;
            m.face = headingTo(t.x, t.z, look.x, look.z);
            npc.timer = Math.max(npc.timer, 1.5);
          }
        }
        break;
      }
      case 'pausing': {
        npc.timer -= dt;
        if (npc.timer <= 0) setOff(npc);
        break;
      }
      case 'walking': {
        const target = routePoint(npc);
        if (!target) break;
        const dx = target.x - t.x;
        const dz = target.z - t.z;
        const dist = Math.hypot(dx, dz);
        // Progress watchdog: skip a route point we can't reach (e.g. the player is in the way).
        if (dist < npc.bestDist - 0.05) {
          npc.bestDist = dist;
          npc.stuck = 0;
        } else {
          npc.stuck += dt;
        }
        const route = STOPS[npc.stop].route;
        const last = npc.leg >= route.length - 1;
        // Skipping a blocked point is fine, unless it is the doorway: the point after
        // it is on the other side of the wall, so wait for the way to clear instead.
        const after = route[npc.leg + 1];
        const canSkip = !last && !!after && insideCabin(after.x, after.z) === insideCabin(t.x, t.z);
        // Someone standing right on the point (the player, say): close enough will do.
        const nearEnough = dist < ARRIVE || (npc.stuck > STUCK_SECONDS && dist < 0.9);
        if (npc.stuck > STUCK_SECONDS && !last && !canSkip && !nearEnough) npc.stuck = 0;
        if (
          nearEnough ||
          (npc.stuck > STUCK_SECONDS && canSkip) ||
          (npc.stuck > STUCK_SECONDS * 3 && last)
        ) {
          if (last) {
            npc.mode = 'pausing';
            npc.timer = between(STOPS[npc.stop].pause, world.res.rand);
            const look = STOPS[npc.stop].lookAt;
            m.face = headingTo(t.x, t.z, look.x, look.z);
            world.emit({ type: 'npc-arrived', npc: e, stop: npc.stop });
            // Settling in by a lit stove with the player in the room: say so.
            if (npc.stop === 'stove_warmup' && fireLit(world) && p && insideCabin(p.x, p.z))
              react(world, e, 'warm-arrival');
          } else {
            npc.leg++;
            npc.stuck = 0;
            npc.bestDist = Infinity;
          }
          break;
        }
        const ux = dx / dist;
        const uz = dz / dist;
        const push = avoid(world, e, t, ux, uz);
        let wx = ux + push.x * 1.6;
        let wz = uz + push.z * 1.6;
        const len = Math.hypot(wx, wz) || 1;
        // Ease in to the final stop instead of braking hard.
        const speed = npc.speed * (last ? Math.min(1, 0.35 + dist / 1.2) : 1);
        wx = (wx / len) * speed;
        wz = (wz / len) * speed;
        m.wantX = wx;
        m.wantZ = wz;
        m.face = null;
        break;
      }
    }
  }
}

/** A fresh NpcLoop paused at `stop` (as when loading a save). */
export function npcLoopAt(stop: NpcLoop['stop'], speed = 1.25): NpcLoop {
  return {
    mode: 'pausing',
    stop,
    leg: 0,
    timer: 3,
    resume: 'pausing',
    greetCooldown: 0,
    playerNear: false,
    stuck: 0,
    bestDist: Infinity,
    line: 0,
    speed,
  };
}

export { stopPoint };
