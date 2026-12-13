// Pure data components, resources and events for the clearing simulation.
// Only serializable primitives and plain objects: Three.js objects live in src/engine/.

import type { CharacterConfig } from '../systems/character';
import type { PropId } from '../systems/props';
import type { ChoreId } from '../systems/chores';
import type { UpgradeId } from '../systems/upgrades';
import { freshDay, type DailyChores, type Lamps, type RadioStation } from '../systems/interior';
import type { NpcStopId } from '../systems/companion';
import type { NoteId } from '../systems/grounds';
import { CANOE } from '../systems/layout';
import type { FishKind } from '../systems/fishing';
import type { Season } from '../systems/season';
import { weatherOn, type Weather } from '../systems/weather';
import type { YardPatchId } from '../systems/yard';
import { EcsWorld, type Entity } from './world';

/** Position on the ground (metres, Y up) and facing (radians; 0 faces +Z). */
export interface Transform {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Values at the previous fixed step, for smooth interpolation in views. */
  prevX: number;
  prevY: number;
  prevZ: number;
  prevHeading: number;
}

/** Walks with eased acceleration and turns to face where it is going. */
export interface Mover {
  /** Top speed, m/s. */
  maxSpeed: number;
  accel: number;
  turnRate: number;
  /** Desired velocity this step (m/s), set by the player-control or NPC system. */
  wantX: number;
  wantZ: number;
  vx: number;
  vz: number;
  /** Current horizontal speed, m/s (drives the walk animation). */
  speed: number;
  /** Heading to turn toward while standing still, or null to keep facing. */
  face: number | null;
}

/** A moving body that collides with the static colliders and other bodies. */
export interface Body {
  radius: number;
}

/** Static axis-aligned rectangle on the ground plane that bodies can't enter. */
export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Static circle on the ground plane (tree trunks, the chopping stump). */
export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export type InteractAction =
  | { type: 'chore'; chore: ChoreId }
  | { type: 'greet' }
  /** Read (and tear) the wall calendar. */
  | { type: 'calendar' }
  /** Turn in for the night: the next day starts. */
  | { type: 'rest' }
  /** Open the Welcome Binder (the new-player guide). */
  | { type: 'binder' }
  /** Open the paper guestbook (weekend hosting, handwritten entries). */
  | { type: 'guestbook' }
  /** Sit down in the porch rocking chair. */
  | { type: 'sit' }
  /** Climb into the canoe moored at the dock. */
  | { type: 'paddle' }
  /** Take up the cane rod at the end of the dock. */
  | { type: 'fish' }
  /** Step up to the skipping stones: pull back and flick to throw. */
  | { type: 'skip' }
  /** A friendly note about a place (the dock, the tool shed). */
  | { type: 'note'; note: NoteId }
  /** Rake the leaves or shovel the snow off one yard patch. */
  | { type: 'yard'; patch: YardPatchId };

/** Something the player can tap when within `reach` metres (measured to its Transform). */
export interface Interactable {
  label: string;
  reach: number;
  action: InteractAction;
}

/** How a character entity looks; views build a rig from it. */
export interface Appearance {
  character: CharacterConfig;
}

/** A piece of the cabin the views draw and pick (woodpile, stove, calendar…). */
export interface Prop {
  id: PropId;
}

/** A spot where leaves or snow gather. It is tappable only while it has a pile on it. */
export interface YardPatch {
  id: YardPatchId;
}

/** The woodstove's fire. `logs`/`lit` mirror the save; `heat` eases toward them. */
export interface Hearth {
  logs: number;
  lit: boolean;
  /** 0 (cold) – 1 (roaring): light, crackle and chimney smoke follow this. */
  heat: number;
}

/** The pour-over station. */
export interface Brewer {
  /** Seconds of steam left after the last brew. */
  steam: number;
}

/** The cast-iron skillet on the stovetop. */
export interface Skillet {
  /** Seconds of sizzle (and steam) left after cooking a meal. */
  sizzle: number;
}

/** Sitting in the rocking chair: the body stays on the seat until the player moves. */
export interface Seated {
  /** The chair (a prop entity). */
  seat: Entity;
  /** Simulation time when they sat down (the sway eases in from there). */
  since: number;
}

/** Standing at the skipping stones facing the lake: movement is blocked until the player walks away. */
export interface Skipping {
  /** Simulation time when the stance began. */
  since: number;
}

/** Paddling the canoe: the body rides the canoe, steered by the thumbstick until the player returns to the dock. */
export interface Paddling {
  /** Simulation time when they pushed off. */
  since: number;
  /** Metres paddled since the last oar dip. */
  stroke: number;
}

/** Fishing off the end of the dock: rod in hand, line out or in. Movement is blocked until the player walks away. */
export interface Fishing {
  phase: 'idle' | 'waiting' | 'bite';
  /** Simulation time of the last cast (or when the stance began). */
  since: number;
  /** When the next fish takes the bobber (waiting). */
  biteAt: number;
  /** Where the bobber floats on the lake. */
  x: number;
  z: number;
  /** What is on the line (bite). */
  kind: FishKind | null;
  /** Simulation time of the next little tug ripple (bite). */
  nextTug: number;
}

/** A thrown stone in flight (the transform tracks where it is). */
export interface Stone {
  vx: number;
  vy: number;
  vz: number;
  /** How many skips this stone has managed so far. */
  skips: number;
  /** Visual spin rate (rad/s), decays with air and water contact. */
  spin: number;
}

export type CritterKind = 'loon' | 'deer' | 'bird' | 'firefly';

/** Ambient wildlife: a pure-ECS creature driven by the wildlife system. */
export interface Critter {
  kind: CritterKind;
  /** Behaviour phase for the kind ('drift'/'dive', 'perched'/'flying', 'watch'/'graze'/'wander'/'leave', 'glow'). */
  mode: string;
  /** Seconds left in the current phase. */
  timer: number;
  /** Home point it wanders or perches around. */
  homeX: number;
  homeZ: number;
  /** Current target point (flight/hop/wander) or drift angle for loons. */
  tx: number;
  ty: number;
  tz: number;
  /** Progress 0–1 along the current leg (birds in flight, deer ambling). */
  leg: number;
  /** Origin point of the current leg (lerped toward tx/ty/tz). */
  fromX: number;
  fromY: number;
  fromZ: number;
  /** Per-critter variation (wobble phase, timers). */
  seed: number;
  /** Extra per-kind counter (loon call cooldown, deer calm). */
  aux: number;
}

/** Taking a slow sip of today's coffee (the view raises a mug while it lasts). */
export interface Sipping {
  /** Seconds left. */
  left: number;
}

/** Pine needles and dust on the floorboards, 0–1 (mirrors the save). */
export interface Dust {
  level: number;
}

/** The player-controlled entity (a tag). */
export type Player = true;

export type NpcMode = 'walking' | 'pausing' | 'greeting';

/** The companion's stroll between scenic stops. */
export interface NpcLoop {
  mode: NpcMode;
  /** Where they are heading (walking) or standing (pausing). */
  stop: NpcStopId;
  /** Index of the next route point while walking. */
  leg: number;
  /** Seconds left in the pause or greeting. */
  timer: number;
  /** Mode to return to after a greeting. */
  resume: 'walking' | 'pausing';
  /** Seconds before another proximity greeting is allowed. */
  greetCooldown: number;
  /** Player is (still) within greeting range; resets once they walk away. */
  playerNear: boolean;
  /** Seconds without getting closer to the current route point. */
  stuck: number;
  bestDist: number;
  /** Next greeting line index. */
  line: number;
  /** Stroll speed, m/s. */
  speed: number;
}

export interface Components {
  transform: Transform;
  mover: Mover;
  body: Body;
  box: BoxCollider;
  circle: CircleCollider;
  interactable: Interactable;
  appearance: Appearance;
  player: Player;
  npc: NpcLoop;
  prop: Prop;
  yardPatch: YardPatch;
  hearth: Hearth;
  brewer: Brewer;
  dust: Dust;
  skillet: Skillet;
  seated: Seated;
  sipping: Sipping;
  skipping: Skipping;
  paddling: Paddling;
  fishing: Fishing;
  stone: Stone;
  critter: Critter;
}

export interface Resources {
  /** Player's desired move direction in world space (length 0–1), from the input view. */
  intent: { x: number; z: number };
  /** Walkable radius around the origin. */
  boundsRadius: number;
  /** Walkable ground height (porch deck, steps, the lake shore, the dock). */
  heightAt: (x: number, z: number) => number;
  /** Ground nobody can walk on (the lake); bodies slide along its edge. */
  blocked: (x: number, z: number) => boolean;
  /** Nearest interactable within reach of the player, or null. */
  focus: Entity | null;
  /** Simulation time, seconds. */
  time: number;
  /** Seeded random numbers in [0, 1): keeps the simulation reproducible. */
  rand: () => number;
  /** The in-world day (mirrors the save; a day passes when the player rests). */
  day: number;
  /** Split logs stacked at the woodpile (mirrors the save). */
  firewood: number;
  /** Today's chores and rituals so far (mirrors the save; resets each morning). */
  today: DailyChores;
  /** Which kerosene lamps are lit (mirrors the save). */
  lamps: Lamps;
  /** What the radio is playing (mirrors the save). */
  radio: RadioStation;
  /** The lakeside firepit is burning (mirrors the save). */
  firepitLit: boolean;
  /** The season of the in-world day (derived from `day`). */
  season: Season;
  /** Today's weather (derived from `day`; constant until the next morning). */
  weather: Weather;
  /** Yard patches that still have leaves or snow on them (mirrors the save). */
  yardPending: readonly YardPatchId[];
  /** The canoe: moored at the dock, or out on the water with the player in it. */
  canoe: { x: number; z: number; heading: number; boarded: boolean };
  /** Upgrades built round the cabin (mirrors the save); views draw only these. */
  upgrades: readonly UpgradeId[];
  /** How bushy the herb garden is, 0–3 (mirrors the save; only drawn if owned). */
  gardenStage: number;
}

export type GreetReason = 'near' | 'tap' | 'react';

export type GameEvent =
  | { type: 'greet'; npc: Entity; name: string; line: string; reason: GreetReason }
  | { type: 'npc-arrived'; npc: Entity; stop: NpcStopId }
  /** The player got up from the rocking chair. */
  | { type: 'stood'; player: Entity }
  /** A thrown stone skipped off the water (skips = bounce count so far). */
  | { type: 'stone-skip'; x: number; z: number; skips: number }
  /** A thrown stone finished its run (skips = total bounces; water = it splashed in). */
  | { type: 'stone-sunk'; x: number; z: number; skips: number; water: boolean }
  /** A distant loon called from the lake. */
  | { type: 'critter-call'; kind: 'loon'; x: number; z: number }
  /** The oar dipped into the water (a ripple and a soft splash). */
  | { type: 'oar-dip'; x: number; z: number }
  /** A fish took the bobber: a tug ripple at the float. */
  | { type: 'fish-bite'; x: number; z: number }
  /** The bobber landed on the water. */
  | { type: 'fish-cast'; x: number; z: number }
  /** A fish was reeled in (and will be let go). */
  | { type: 'fish-caught'; kind: FishKind }
  /** The player is out on the dock or the water at dawn: the day has properly begun. */
  | { type: 'dawn-over' };

export type ClearingWorld = EcsWorld<Components, Resources, GameEvent>;

export function transformAt(x: number, z: number, heading = 0, y = 0): Transform {
  return { x, y, z, heading, prevX: x, prevY: y, prevZ: z, prevHeading: heading };
}

export function mover(maxSpeed: number, accel: number, turnRate: number): Mover {
  return { maxSpeed, accel, turnRate, wantX: 0, wantZ: 0, vx: 0, vz: 0, speed: 0, face: null };
}

/** Mulberry32: tiny, fast, seedable PRNG. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createClearingEcs(res: Partial<Resources> = {}): ClearingWorld {
  return new EcsWorld<Components, Resources, GameEvent>({
    intent: { x: 0, z: 0 },
    boundsRadius: 70,
    heightAt: () => 0,
    blocked: () => false,
    focus: null,
    time: 0,
    rand: seededRandom(1),
    day: 1,
    firewood: 0,
    today: freshDay(),
    lamps: { table: false, porch: false },
    radio: 'off',
    firepitLit: false,
    season: 'spring',
    weather: weatherOn(1),
    yardPending: [],
    canoe: { x: CANOE.x, z: CANOE.z, heading: CANOE.rotation, boarded: false },
    upgrades: [],
    gardenStage: 0,
    ...res,
  });
}

/** The single player entity, if spawned. */
export function playerOf(world: ClearingWorld): Entity | undefined {
  return world.query('player')[0];
}
