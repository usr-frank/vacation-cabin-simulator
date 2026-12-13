// The cabin's props as ECS entities: the woodpile, the porch rocking chair and, out on
// the grounds, the firepit, dock and tool shed outside,
// and the woodstove (with its skillet), pour-over station, broom (and the floor dust),
// wall calendar, bed and welcome binder inside.
// Pure: positions come from src/systems/layout.ts, household state from the save.

import type { GardenState } from '../systems/garden';
import type { GroundsState } from '../systems/grounds';
import type { InteriorState } from '../systems/interior';
import { isDusk, stoveHeat } from '../systems/interior';
import {
  CALENDAR_Y,
  CANOE,
  COUNTER_TOP,
  DOCK,
  DRESSER_TOP,
  FIREPIT,
  FLOOR,
  GARDEN_HALF,
  HERB_GARDEN,
  HOT_TUB,
  HOT_TUB_R,
  INTERIOR_LAMP,
  LANTERN,
  insideCabin,
  PROPS,
  ROD_SPOT,
  ROCKER_SEAT,
  ROCKER_STAND,
  SAUNA,
  SAUNA_HALF,
  SHED,
  sipSpot,
  SKIP_STONES,
  SKILLET_TOP,
  STRING_LIGHTS,
  TABLE_TOP,
  WOODPILE,
} from '../systems/layout';
import type { PropId } from '../systems/props';
import { ownsUpgrade, type UpgradeId, type UpgradesState } from '../systems/upgrades';
import { transformAt, type ClearingWorld, type InteractAction } from './components';
import type { Entity } from './world';

/** Seconds of steam after brewing a pour-over. */
export const BREW_STEAM = 14;
/** Seconds the skillet sizzles (and steams) after cooking a meal. */
export const SIZZLE = 9;
/** How far (radians) the rocking chair tips either way, and its period (seconds). */
export const ROCK_ANGLE = 0.075;
export const ROCK_PERIOD = 3.4;
/** Seconds a slow sip of coffee lasts. */
export const SIP_TIME = 4.5;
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
  skillet: {
    label: 'skillet',
    reach: 2.0,
    action: { type: 'chore', chore: 'cook-meal' },
    ...PROPS.skillet,
  },
  rocker: { label: 'rocking chair', reach: 2.2, action: { type: 'sit' }, ...PROPS.rocker },
  lamp: {
    label: 'kerosene lamp',
    reach: 1.9,
    action: { type: 'chore', chore: 'lamp-table' },
    ...PROPS.lamp,
  },
  lantern: {
    label: 'porch lantern',
    reach: 2.0,
    action: { type: 'chore', chore: 'lamp-porch' },
    ...PROPS.lantern,
  },
  radio: {
    label: 'radio',
    reach: 2.0,
    action: { type: 'chore', chore: 'tune-radio' },
    ...PROPS.radio,
  },
  // Out on the grounds: the stone firepit by the lake, the dock and the tool shed.
  firepit: {
    label: 'firepit',
    // Far enough to reach over a log bench (they ring it at 2.1 m).
    reach: 3.2,
    action: { type: 'chore', chore: 'light-firepit' },
    x: FIREPIT.x,
    z: FIREPIT.z,
    rotation: 0,
  },
  dock: {
    label: 'dock',
    reach: 2.4,
    action: { type: 'note', note: 'dock' },
    x: DOCK.x,
    z: DOCK.z0 + 1.6,
    rotation: 0,
  },
  shed: {
    label: 'tool shed',
    reach: 2.4,
    action: { type: 'note', note: 'shed' },
    x: SHED.x,
    z: SHED.z + SHED.halfD,
    rotation: 0,
  },
  // The canoe moored beside the dock (tap it from the deck), and the cane rod at the dock's end.
  canoe: {
    label: 'canoe',
    reach: 2.8,
    action: { type: 'paddle' },
    x: CANOE.x,
    z: CANOE.z,
    rotation: CANOE.rotation,
  },
  rod: {
    label: 'fishing rod',
    reach: 2.6,
    action: { type: 'fish' },
    x: ROD_SPOT.x,
    z: ROD_SPOT.z,
    rotation: 0,
  },
  stones: {
    label: 'skipping stones',
    reach: 2.6,
    action: { type: 'skip' },
    x: SKIP_STONES.x,
    z: SKIP_STONES.z,
    rotation: 0,
  },
  // Milestone 10. The guestbook is always on the side table; the upgrade props
  // get their interactable (and a footprint) only while the save owns them.
  guestbook: {
    label: 'guestbook',
    reach: 1.9,
    action: { type: 'guestbook' },
    ...PROPS.guestbook,
  },
  garden: {
    label: 'herb garden',
    reach: 2.2,
    action: { type: 'chore', chore: 'tend-garden' },
    ...HERB_GARDEN,
  },
  sauna: {
    label: 'barrel sauna',
    reach: 2.7,
    action: { type: 'note', note: 'sauna' },
    ...SAUNA,
  },
  'string-lights': {
    label: 'string lights',
    reach: 2.8,
    action: { type: 'note', note: 'string-lights' },
    ...STRING_LIGHTS,
  },
  espresso: {
    label: 'espresso bar',
    reach: 1.9,
    action: { type: 'chore', chore: 'pull-espresso' },
    ...PROPS.espresso,
  },
  'hot-tub': {
    label: 'cedar hot tub',
    reach: 2.6,
    action: { type: 'note', note: 'hot-tub' },
    ...HOT_TUB,
  },
};

/** Props that only exist once their upgrade is owned (and their walk-around footprints). */
const GATED: Partial<
  Record<
    PropId,
    {
      upgrade: UpgradeId;
      box?: { minX: number; maxX: number; minZ: number; maxZ: number };
      circle?: { x: number; z: number; r: number };
    }
  >
> = {
  garden: {
    upgrade: 'herb-garden',
    box: {
      minX: HERB_GARDEN.x - GARDEN_HALF.x,
      maxX: HERB_GARDEN.x + GARDEN_HALF.x,
      minZ: HERB_GARDEN.z - GARDEN_HALF.z,
      maxZ: HERB_GARDEN.z + GARDEN_HALF.z,
    },
  },
  sauna: {
    upgrade: 'sauna',
    box: {
      minX: SAUNA.x - SAUNA_HALF.x,
      maxX: SAUNA.x + SAUNA_HALF.x,
      minZ: SAUNA.z - SAUNA_HALF.z,
      maxZ: SAUNA.z + SAUNA_HALF.z,
    },
  },
  'string-lights': { upgrade: 'string-lights' },
  espresso: { upgrade: 'espresso-bar' },
  'hot-tub': { upgrade: 'hot-tub', circle: { x: HOT_TUB.x, z: HOT_TUB.z, r: HOT_TUB_R } },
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
  skillet: SKILLET_TOP,
  rocker: 0.6,
  lamp: INTERIOR_LAMP.y - FLOOR - 0.1, // the glass chimney
  lantern: LANTERN.y - FLOOR,
  radio: DRESSER_TOP + 0.14,
  firepit: 0.35,
  dock: 0.25,
  shed: 1.2,
  stones: 0.15,
  canoe: 0.35,
  rod: 0.9,
  guestbook: TABLE_TOP + 0.04,
  garden: 0.35,
  sauna: 1.15,
  'string-lights': 2.0,
  espresso: COUNTER_TOP + 0.22,
  'hot-tub': 0.85,
};

/** Spawns every prop, with its household state from the save. */
export function spawnProps(
  world: ClearingWorld,
  interior: InteriorState,
  day: number,
  firewood = 0,
  upgrades: UpgradesState = { owned: [] },
  garden: GardenState | undefined = undefined,
): Props {
  const out = {} as Props;
  for (const id of Object.keys(DEFS) as PropId[]) {
    const def = DEFS[id];
    const e = world.create();
    world.add(e, 'prop', { id });
    world.add(e, 'transform', transformAt(def.x, def.z, def.rotation));
    if (!GATED[id]) {
      world.add(e, 'interactable', { label: def.label, reach: def.reach, action: def.action });
    }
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
  world.add(out.skillet, 'skillet', { sizzle: 0 });
  syncHousehold(world, interior, day, firewood);
  syncUpgrades(world, upgrades);
  if (garden) syncGarden(world, garden);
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
  world.res.today = { ...interior.today };
  world.res.lamps = { ...interior.lamps };
  world.res.radio = interior.radio;
  for (const [, h] of world.each('hearth')) {
    h.logs = interior.stove.logs;
    h.lit = interior.stove.lit;
  }
  for (const [, d] of world.each('dust')) d.level = interior.dust;
}

/** Mirrors the saved grounds (the lakeside firepit) into the simulation. */
export function syncGrounds(world: ClearingWorld, grounds: GroundsState): void {
  world.res.firepitLit = grounds.firepit.lit;
}

/**
 * Mirrors the owned upgrades: each gated prop becomes tappable and gains its
 * footprint only while owned, and `res.upgrades` tells the views what to draw.
 */
export function syncUpgrades(world: ClearingWorld, upgrades: UpgradesState): void {
  world.res.upgrades = [...upgrades.owned];
  for (const id of Object.keys(GATED) as PropId[]) {
    const gate = GATED[id];
    const e = propOf(world, id);
    if (!gate || e === undefined) continue;
    if (ownsUpgrade(upgrades, gate.upgrade)) {
      const def = DEFS[id];
      world.add(e, 'interactable', { label: def.label, reach: def.reach, action: def.action });
      if (gate.box) world.add(e, 'box', { ...gate.box });
      if (gate.circle) world.add(e, 'circle', { ...gate.circle });
    } else {
      world.remove(e, 'interactable');
      world.remove(e, 'box');
      world.remove(e, 'circle');
    }
  }
}

/** Mirrors how bushy the herb garden is (the views scale the tufts). */
export function syncGarden(world: ClearingWorld, garden: GardenState): void {
  world.res.gardenStage = garden.stage;
}

/** Starts the steam over a fresh pour-over. */
export function startBrew(world: ClearingWorld): void {
  for (const [, b] of world.each('brewer')) b.steam = BREW_STEAM;
}

/** Starts the sizzle (and steam) of a skillet supper. */
export function startCooking(world: ClearingWorld): void {
  for (const [, k] of world.each('skillet')) k.sizzle = SIZZLE;
}

/** Seconds of skillet sizzle left. */
export function sizzleLeft(world: ClearingWorld): number {
  for (const [, k] of world.each('skillet')) return k.sizzle;
  return 0;
}

/**
 * Sits `who` down in the rocking chair: onto the seat, facing out toward the pines,
 * and still. The movement and collision systems leave a seated body where it is.
 */
export function sitDown(world: ClearingWorld, who: Entity, seat: Entity): void {
  const t = world.get(who, 'transform');
  const m = world.get(who, 'mover');
  if (!t) return;
  t.x = t.prevX = ROCKER_SEAT.x;
  t.z = t.prevZ = ROCKER_SEAT.z;
  t.heading = t.prevHeading = ROCKER_SEAT.heading;
  if (m) {
    m.vx = m.vz = m.wantX = m.wantZ = m.speed = 0;
    m.face = null;
  }
  world.add(who, 'seated', { seat, since: world.res.time });
}

/** Gets up from the chair, one step in front of it. */
export function standUp(world: ClearingWorld, who: Entity): void {
  if (!world.has(who, 'seated')) return;
  world.remove(who, 'seated');
  const t = world.get(who, 'transform');
  if (t) {
    t.x = t.prevX = ROCKER_STAND.x;
    t.z = t.prevZ = ROCKER_STAND.z;
  }
  world.emit({ type: 'stood', player: who });
}

export function isSeated(world: ClearingWorld, who: Entity): boolean {
  return world.has(who, 'seated');
}

/**
 * The chair's tilt (radians, + leans back) `seconds` after sitting down: a slow,
 * gentle rock that eases in so sitting never jolts.
 */
export function rockAngle(seconds: number): number {
  if (seconds <= 0) return 0;
  const ease = Math.min(1, seconds / 1.6);
  return ROCK_ANGLE * ease * ease * Math.sin((seconds * 2 * Math.PI) / ROCK_PERIOD);
}

/** The rocking chair's current tilt (0 when nobody is sitting in it). */
export function chairTilt(world: ClearingWorld): number {
  for (const [, s] of world.each('seated')) return rockAngle(world.res.time - s.since);
  return 0;
}

/**
 * Whether the player can take a slow sip of today's coffee right now: there is a
 * fresh pour-over, they haven't savoured one yet, and they are on the porch or by
 * the stove (and not already mid-sip).
 */
export function canSip(world: ClearingWorld, who: Entity): boolean {
  const { today } = world.res;
  const t = world.get(who, 'transform');
  if (!t || today.brewed <= 0 || today.sippedPorchCoffee || world.has(who, 'sipping')) return false;
  return sipSpot(t.x, t.z) !== null;
}

/** Starts a slow sip (the view raises a mug for SIP_TIME seconds). */
export function startSip(world: ClearingWorld, who: Entity): void {
  world.add(who, 'sipping', { left: SIP_TIME });
}

/** Evening has settled in (supper is cooked) and every lamp is still dark. */
export function lampsWanted(world: ClearingWorld): boolean {
  const { today, lamps } = world.res;
  return isDusk(today) && !lamps.table && !lamps.porch;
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

/** Fire heat eases toward its logs; coffee steam, the skillet's sizzle and a sip fade. */
export function hearthSystem(world: ClearingWorld, dt: number): void {
  for (const [, h] of world.each('hearth')) {
    const target = stoveHeat(h);
    const k = 1 - Math.exp(-HEAT_RATE * dt);
    h.heat += (target - h.heat) * k;
    if (Math.abs(target - h.heat) < 1e-4) h.heat = target;
  }
  for (const [, b] of world.each('brewer')) b.steam = Math.max(0, b.steam - dt);
  for (const [, k] of world.each('skillet')) k.sizzle = Math.max(0, k.sizzle - dt);
  for (const [e, s] of world.each('sipping')) {
    s.left -= dt;
    if (s.left <= 0) world.remove(e, 'sipping');
  }
}
