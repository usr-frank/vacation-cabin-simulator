// Spawns the clearing's entities: static colliders, the cabin's props (woodpile,
// stove, coffee, broom, calendar, bed), the player and the companion. Pure: the
// engine passes in scenery data (tree positions) it placed.

import type { CharacterConfig } from '../systems/character';
import type { NpcStopId } from '../systems/companion';
import type { GardenState } from '../systems/garden';
import { createGrounds, type GroundsState } from '../systems/grounds';
import { createInterior, type InteriorState } from '../systems/interior';
import type { UpgradesState } from '../systems/upgrades';
import {
  CABIN_COLLIDERS,
  FALLEN_LOG_COLLIDERS,
  FIREPIT,
  GROUND_COLLIDERS,
  heightAt,
  inWater,
  PLAYER_START,
  STUMP,
} from '../systems/layout';
import {
  createClearingEcs,
  mover,
  seededRandom,
  transformAt,
  type CircleCollider,
  type ClearingWorld,
} from './components';
import { spawnProps, syncGrounds, type Props } from './interior';
import { spawnYardPatches, syncSeason, type YardPatches } from './season';
import { npcLoopAt, stopPoint } from './systems/npcLoop';
import { STOPS } from './npcRoutes';
import { headingTo } from './math';
import type { Entity } from './world';

export const PLAYER_SPEED = 3.2; // m/s
export const BODY_RADIUS = 0.3;
export const REACH = 3.2; // metres from the player to an interactable

export interface Clearing {
  world: ClearingWorld;
  player: Entity;
  woodpile: Entity;
  props: Props;
  /** One entity per yard patch (tappable only while it has leaves or snow on it). */
  yard: YardPatches;
}

export interface ClearingOptions {
  /** Tree trunks placed by the scenery (collide with bodies). */
  trees?: readonly CircleCollider[];
  seed?: number;
  /** Household state from the save (stove, dust…), the in-world day and firewood. */
  interior?: InteriorState;
  day?: number;
  firewood?: number;
  /** The grounds from the save (the lakeside firepit). */
  grounds?: GroundsState;
  /** Upgrades and the herb garden from the save (M10: gated props). */
  upgrades?: UpgradesState;
  garden?: GardenState;
}

export function createClearing(opts: ClearingOptions = {}): Clearing {
  const world = createClearingEcs({
    heightAt,
    blocked: inWater,
    rand: seededRandom(opts.seed ?? 20240),
  });

  for (const box of [...CABIN_COLLIDERS, ...GROUND_COLLIDERS]) {
    world.add(world.create(), 'box', { ...box });
  }
  for (const tree of opts.trees ?? []) world.add(world.create(), 'circle', { ...tree });

  world.add(world.create(), 'circle', { ...STUMP }); // chopping stump beside the pile
  world.add(world.create(), 'circle', { ...FIREPIT }); // the stone ring by the lake
  for (const c of FALLEN_LOG_COLLIDERS) world.add(world.create(), 'circle', { ...c });
  const day = opts.day ?? 1;
  const props = spawnProps(
    world,
    opts.interior ?? createInterior(day),
    day,
    opts.firewood ?? 0,
    opts.upgrades,
    opts.garden,
  );
  const grounds = opts.grounds ?? createGrounds();
  syncGrounds(world, grounds);
  const yard = spawnYardPatches(world);
  syncSeason(world, day, grounds.yard);

  const player = world.create();
  world.add(player, 'player', true);
  world.add(player, 'transform', transformAt(PLAYER_START.x, PLAYER_START.z, Math.PI));
  world.add(player, 'mover', mover(PLAYER_SPEED, 10, 11));
  world.add(player, 'body', { radius: BODY_RADIUS });

  return { world, player, woodpile: props.woodpile, props, yard };
}

/** Sets (or replaces) how the player looks. */
export function setPlayerAppearance(c: Clearing, character: CharacterConfig): void {
  c.world.add(c.player, 'appearance', { character });
}

/** Spawns the companion standing at `stop`, about to resume their stroll. */
export function spawnCompanion(
  world: ClearingWorld,
  character: CharacterConfig,
  stop: NpcStopId,
): Entity {
  const e = world.create();
  const at = stopPoint(stop);
  const look = STOPS[stop].lookAt;
  const heading = headingTo(at.x, at.z, look.x, look.z);
  world.add(e, 'transform', transformAt(at.x, at.z, heading, heightAt(at.x, at.z)));
  const m = world.add(e, 'mover', mover(1.6, 6, 7));
  m.face = heading;
  world.add(e, 'body', { radius: BODY_RADIUS });
  world.add(e, 'appearance', { character });
  world.add(e, 'npc', npcLoopAt(stop));
  world.add(e, 'interactable', { label: character.name, reach: REACH, action: { type: 'greet' } });
  return e;
}

/** The companion entity, if spawned. */
export function companionOf(world: ClearingWorld): Entity | undefined {
  return world.query('npc')[0];
}

/** Places a body somewhere (tests and the dev hook). */
export function teleport(world: ClearingWorld, e: Entity, x: number, z: number): void {
  const t = world.get(e, 'transform');
  if (!t) return;
  t.x = t.prevX = x;
  t.z = t.prevZ = z;
  t.y = t.prevY = world.res.heightAt(x, z);
  const m = world.get(e, 'mover');
  if (m) m.vx = m.vz = 0;
}
