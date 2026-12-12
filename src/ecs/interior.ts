// The cabin's props as ECS entities: the woodpile outside, and the woodstove,
// pour-over station, broom (and the floor dust), wall calendar and bed inside.
// Pure: positions come from src/systems/layout.ts, household state from the save.

import type { InteriorState } from '../systems/interior';
import { stoveHeat } from '../systems/interior';
import { CALENDAR_Y, COUNTER_TOP, insideCabin, PROPS, WOODPILE } from '../systems/layout';
import type { PropId } from '../systems/props';
import { transformAt, type ClearingWorld, type InteractAction } from './components';
import type { Entity } from './world';

/** Seconds of steam after brewing a pour-over. */
export const BREW_STEAM = 14;
/** How fast the fire's heat follows the logs in the stove (per second). */
const HEAT_RATE = 0.7;

export type Props = Record<PropId, Entity>;

interface PropDef {
  label: string;
  reach: number;
  action: InteractAction;
  x: number;
  z: number;
  rotation: number;
  /** Footprint for the woodpile (others are covered by layout's furniture colliders). */
  half?: number;
}

const DEFS: Record<PropId, PropDef> = {
  woodpile: {
    label: 'woodpile',
    reach: 3.2,
    action: { type: 'chore', chore: 'stack-firewood' },
    ...WOODPILE,
    half: 0.8,
  },
  stove: {
    label: 'woodstove',
    reach: 2.0,
    action: { type: 'chore', chore: 'tend-stove' },
    ...PROPS.stove,
  },
  coffee: {
    label: 'coffee station',
    reach: 2.0,
    action: { type: 'chore', chore: 'brew-coffee' },
    ...PROPS.coffee,
  },
  broom: {
    label: 'broom',
    reach: 1.9,
    action: { type: 'chore', chore: 'sweep-floor' },
    ...PROPS.broom,
  },
  calendar: { label: 'wall calendar', reach: 2.2, action: { type: 'calendar' }, ...PROPS.calendar },
  bed: { label: 'bed', reach: 2.0, action: { type: 'rest' }, ...PROPS.bed },
  binder: { label: 'welcome binder', reach: 2.0, action: { type: 'binder' }, ...PROPS.binder },
};

/** Where views should aim a tap or highlight for each prop (height above its spot). */
export const PROP_HEIGHT: Record<PropId, number> = {
  woodpile: 0.45,
  stove: 0.9,
  coffee: 1.1,
  broom: 1.0,
  calendar: CALENDAR_Y,
  bed: 0.7,
  binder: COUNTER_TOP + 0.03,
};

/** Spawns every prop, with its household state from the save. */
export function spawnProps(
  world: ClearingWorld,
  interior: InteriorState,
  day: number,
  firewood = 0,
): Props {
  const out = {} as Props;
  for (const id of Object.keys(DEFS) as PropId[]) {
    const def = DEFS[id];
    const e = world.create();
    world.add(e, 'prop', { id });
    world.add(e, 'transform', transformAt(def.x, def.z, def.rotation));
    world.add(e, 'interactable', { label: def.label, reach: def.reach, action: def.action });
    if (def.half) {
      world.add(e, 'box', {
        minX: def.x - def.half,
        maxX: def.x + def.half,
        minZ: def.z - def.half,
        maxZ: def.z + def.half,
      });
    }
    out[id] = e;
  }
  world.add(out.stove, 'hearth', { logs: 0, lit: false, heat: 0 });
  world.add(out.coffee, 'brewer', { steam: 0 });
  world.add(out.broom, 'dust', { level: 0 });
  syncHousehold(world, interior, day, firewood);
  const hearth = world.get(out.stove, 'hearth');
  if (hearth) hearth.heat = stoveHeat(hearth); // a loaded save starts warm, not fading in
  return out;
}

/** Mirrors the saved household into the simulation (after a chore, a night, a load). */
export function syncHousehold(
  world: ClearingWorld,
  interior: InteriorState,
  day: number,
  firewood = world.res.firewood,
): void {
  world.res.day = day;
  world.res.firewood = firewood;
  for (const [, h] of world.each('hearth')) {
    h.logs = interior.stove.logs;
    h.lit = interior.stove.lit;
  }
  for (const [, d] of world.each('dust')) d.level = interior.dust;
}

/** Starts the steam over a fresh pour-over. */
export function startBrew(world: ClearingWorld): void {
  for (const [, b] of world.each('brewer')) b.steam = BREW_STEAM;
}

/** The prop entity with this id. */
export function propOf(world: ClearingWorld, id: PropId): Entity | undefined {
  for (const [e, p] of world.each('prop')) if (p.id === id) return e;
  return undefined;
}

/** Seconds of coffee steam left. */
export function steamLeft(world: ClearingWorld): number {
  for (const [, b] of world.each('brewer')) return b.steam;
  return 0;
}

/** Floor dust, 0–1. */
export function dustLevel(world: ClearingWorld): number {
  for (const [, d] of world.each('dust')) return d.level;
  return 0;
}

/** The stove's current heat, 0–1. */
export function fireHeat(world: ClearingWorld): number {
  for (const [, h] of world.each('hearth')) return h.heat;
  return 0;
}

export function fireLit(world: ClearingWorld): boolean {
  for (const [, h] of world.each('hearth')) return h.lit;
  return false;
}

/** True if the entity stands inside the cabin room. */
export function isIndoors(world: ClearingWorld, e: Entity): boolean {
  const t = world.get(e, 'transform');
  return t ? insideCabin(t.x, t.z) : false;
}

/** Fire heat eases toward its logs; coffee steam fades. */
export function hearthSystem(world: ClearingWorld, dt: number): void {
  for (const [, h] of world.each('hearth')) {
    const target = stoveHeat(h);
    const k = 1 - Math.exp(-HEAT_RATE * dt);
    h.heat += (target - h.heat) * k;
    if (Math.abs(target - h.heat) < 1e-4) h.heat = target;
  }
  for (const [, b] of world.each('brewer')) b.steam = Math.max(0, b.steam - dt);
}
