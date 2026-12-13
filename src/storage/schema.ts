// Versioned save format and deterministic, step-by-step migrations.
// Pure TypeScript (no DOM, no Three.js): unit-tested in schema.test.ts.
//
//   v1  { version: 1, day, money, cabin, guestbook }            Milestone 1
//   v2  v1 + character                         { version: 2 }  Milestone 2
//   v3  v2 + companion, `version` → `schemaVersion: 3`         Milestone 5
//   v4  v3 + interior (woodstove, dust, today's chores,
//       wall-calendar day)                    { schemaVersion: 4 } Milestone 6
//   v5  v4 + guide (first-day nudges dismissed / steps seen)
//                                             { schemaVersion: 5 } Milestone 7A
//   v6  today's rituals gain ate, sippedPorchCoffee, satRockingChair
//                                             { schemaVersion: 6 } Milestone 7B
//   v7  interior gains lamps + radio; today gains litLampsAtDusk, playedRadio
//                                             { schemaVersion: 7 } Milestone 8A
//   v8  v7 + grounds (the lakeside firepit, and today's campfire)
//                                             { schemaVersion: 8 } Milestone 8B
//   v9  grounds gain a yard (autumn leaf piles, winter snow mounds)
//                                             { schemaVersion: 9 } Milestone 9A
//   v10 v9 + lake (stone-skipping: personal best, and today's throws)
//                                             { schemaVersion: 10 } Milestone 9B
//   v11 lake gains fish and paddling; today gains dawn (Dawn on the Lake)
//                                             { schemaVersion: 11 } Milestone 9C
//   v12 v11 + hosting (weekend guests), upgrades (Grit vs. Glamping) and the
//       herb garden                             { schemaVersion: 12 } Milestone 10
//
// Every IndexedDB save and JSON export is written at SCHEMA_VERSION. On load,
// `migrateSave()` validates the raw data, upgrades it one version at a time, and
// validates the result. Never edit a released step: add a new one instead.

import { isCharacterConfig, type CharacterConfig } from '../systems/character';
import { ensureCompanion, isNpcStop, type CompanionSave } from '../systems/companion';
import { createGuide, guideProgress, sanitizeGuide, type GuideState } from '../systems/guide';
import { sanitizeGrounds, type GroundsState } from '../systems/grounds';
import { noFish } from '../systems/fishing';
import { createGarden, sanitizeGarden, type GardenState } from '../systems/garden';
import {
  createHosting,
  GUESTBOOK_KEEP,
  sanitizeHosting,
  type HostingState,
} from '../systems/guestbook';
import { sanitizeLake, type LakeState } from '../systems/lake';
import { createUpgrades, sanitizeUpgrades, type UpgradesState } from '../systems/upgrades';
import { seedYard } from '../systems/yard';
import { START_DUST, sanitizeInterior, type InteriorState } from '../systems/interior';

export const SCHEMA_VERSION = 12;

/** The v8 grounds, frozen so later changes can't alter the v8 → v9 step. */
export interface GroundsV8 {
  firepit: { lit: boolean };
  campfireToday: boolean;
}

export interface GuestbookEntry {
  day: number;
  guest: string;
  note: string;
}

interface SaveBase {
  day: number;
  money: number;
  cabin: {
    /** 0–100, decays without upkeep. */
    condition: number;
    firewood: number;
  };
  guestbook: GuestbookEntry[];
}

export interface SaveV1 extends SaveBase {
  version: 1;
}

export interface SaveV2 extends SaveBase {
  version: 2;
  /** null until the player finishes character creation. */
  character: CharacterConfig | null;
}

export interface SaveV3 extends SaveBase {
  schemaVersion: 3;
  character: CharacterConfig | null;
  /** The companion NPC; null until the player has a character. */
  companion: CompanionSave | null;
}

/** The interior as v4 and v5 stored it (before the eat / drink / sit rituals). */
export interface InteriorV4 {
  stove: { logs: number; lit: boolean };
  dust: number;
  today: { lit: boolean; brewed: number; swept: boolean };
  calendarDay: number;
}

export interface SaveV4 extends SaveBase {
  schemaVersion: 4;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  /** The cabin room: stove, floor dust, today's chores and the wall calendar. */
  interior: InteriorV4;
}

export interface SaveV5 extends SaveBase {
  schemaVersion: 5;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  interior: InteriorV4;
  /** The first-day guide: which gentle nudges are done, or dismissed for good. */
  guide: GuideState;
}

/** The interior as v6 stored it (rituals, but before the lamps and the radio). */
export interface InteriorV6 {
  stove: { logs: number; lit: boolean };
  dust: number;
  today: {
    lit: boolean;
    brewed: number;
    swept: boolean;
    ate: boolean;
    sippedPorchCoffee: boolean;
    satRockingChair: boolean;
  };
  calendarDay: number;
}

export interface SaveV6 extends SaveBase {
  schemaVersion: 6;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  /** The room, with today's rituals (fire, coffee, sweeping, meal, porch coffee, rocking). */
  interior: InteriorV6;
  guide: GuideState;
}

/** The interior as v7–v10 stored it (today's rituals, but before the dawn flag). */
export type InteriorV10 = Omit<InteriorState, 'today'> & {
  today: Omit<InteriorState['today'], 'dawn'>;
};

/** The lake as v10 stored it (stone skipping only). */
export interface LakeV10 {
  bestSkips: number;
  stonesSkippedToday: number;
}

export interface SaveV7 extends SaveBase {
  schemaVersion: 7;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  /** The room, now with the kerosene lamps, the radio and two more of today's rituals. */
  interior: InteriorV10;
  guide: GuideState;
}

export interface SaveV8 extends SaveBase {
  schemaVersion: 8;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  interior: InteriorV10;
  guide: GuideState;
  /** Outside the clearing: the lakeside firepit (lit or cold) and today's campfire. */
  grounds: GroundsV8;
}

export interface SaveV9 extends SaveBase {
  schemaVersion: 9;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  interior: InteriorV10;
  guide: GuideState;
  /** The firepit, today's campfire, and the yard's leaf piles or snow mounds. */
  grounds: GroundsState;
}

export interface SaveV10 extends SaveBase {
  schemaVersion: 10;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  interior: InteriorV10;
  guide: GuideState;
  grounds: GroundsState;
  /** Stone skipping at the lake: the personal best, and today's throws. */
  lake: LakeV10;
}

export interface SaveV11 extends SaveBase {
  schemaVersion: 11;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  interior: InteriorState;
  guide: GuideState;
  grounds: GroundsState;
  /** The lake: stone skipping, the canoe and the fish off the dock. */
  lake: LakeState;
}

export interface SaveV12 extends SaveBase {
  schemaVersion: 12;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  interior: InteriorState;
  guide: GuideState;
  grounds: GroundsState;
  lake: LakeState;
  /** Whether the paper guestbook is open to weekend guests (their earnings). */
  hosting: HostingState;
  /** Off-Grid Grit vs. Boutique Glamping upgrades built round the cabin. */
  upgrades: UpgradesState;
  /** The porch herb & kitchen garden box (grows when watered). */
  garden: GardenState;
}

/** The current save format. */
export type SaveData = SaveV12;

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isGuestbookEntry(v: unknown): v is GuestbookEntry {
  return (
    isObject(v) &&
    isNumber(v['day']) &&
    typeof v['guest'] === 'string' &&
    typeof v['note'] === 'string'
  );
}

/** Fields every version shares. */
function hasBase(v: Obj): boolean {
  const cabin = v['cabin'];
  return (
    isNumber(v['day']) &&
    isNumber(v['money']) &&
    isObject(cabin) &&
    isNumber(cabin['condition']) &&
    isNumber(cabin['firewood']) &&
    Array.isArray(v['guestbook']) &&
    v['guestbook'].every(isGuestbookEntry)
  );
}

/**
 * Which version a raw save is. Saves from before versioning (no `version` and no
 * `schemaVersion`) are treated as v1. Returns undefined for unknown versions.
 */
export function detectVersion(v: Obj): number | undefined {
  if ('schemaVersion' in v) return isNumber(v['schemaVersion']) ? v['schemaVersion'] : undefined;
  if (v['version'] === 1 || v['version'] === 2) return v['version'];
  if (!('version' in v)) return 1;
  return undefined;
}

function base(v: SaveBase): SaveBase {
  return {
    day: v.day,
    money: v.money,
    cabin: { condition: v.cabin.condition, firewood: v.cabin.firewood },
    guestbook: v.guestbook.map((g) => ({ day: g.day, guest: g.guest, note: g.note })),
  };
}

/** v1 → v2: character creation was added; old saves start without a character. */
export function migrateV1toV2(v: SaveV1): SaveV2 {
  return { ...base(v), version: 2, character: null };
}

/**
 * v2 → v3: the companion NPC was added, and `version` became `schemaVersion`.
 * Players who already have a character get a companion derived from it
 * (deterministic), starting at the porch.
 */
export function migrateV2toV3(v: SaveV2): SaveV3 {
  const character = v.character ? { ...v.character } : null;
  return {
    ...base(v),
    schemaVersion: 3,
    character,
    companion: character ? ensureCompanion(character, null) : null,
  };
}

/**
 * v3 → v4: the cabin became enterable. Older saves start with a cold stove, a
 * dusty floor (the cabin still needs restoring) and the calendar on today.
 */
export function migrateV3toV4(v: SaveV3): SaveV4 {
  return {
    ...base(v),
    schemaVersion: 4,
    character: v.character ? { ...v.character } : null,
    companion: v.companion
      ? { character: { ...v.companion.character }, stop: v.companion.stop }
      : null,
    interior: {
      stove: { logs: 0, lit: false },
      dust: START_DUST,
      today: { lit: false, brewed: 0, swept: false },
      calendarDay: v.day,
    },
  };
}

const copyInterior = (i: InteriorV4): InteriorV4 => ({
  stove: { ...i.stove },
  dust: i.dust,
  today: { lit: i.today.lit, brewed: i.today.brewed, swept: i.today.swept },
  calendarDay: i.calendarDay,
});

const copyCompanion = (c: CompanionSave | null): CompanionSave | null =>
  c ? { character: { ...c.character }, stop: c.stop } : null;

/**
 * v4 → v5: the first-day guide was added. Steps the player has clearly already done
 * are marked from the save (stacked or burned firewood; any day after the first means
 * they have slept indoors), so returning players aren't nudged about them.
 */
export function migrateV4toV5(v: SaveV4): SaveV5 {
  const t = v.interior.today;
  return {
    ...base(v),
    schemaVersion: 5,
    character: v.character ? { ...v.character } : null,
    companion: v.companion
      ? { character: { ...v.companion.character }, stop: v.companion.stop }
      : null,
    interior: copyInterior(v.interior),
    guide: guideProgress(createGuide(), {
      firewood: v.cabin.firewood,
      stoveLogs: v.interior.stove.logs,
      litToday: t.lit,
      inside: v.day > 1 || t.lit || t.brewed > 0 || t.swept,
    }),
  };
}

/**
 * v5 → v6: eat, drink and sleep became small daily rituals. Nothing was done yet
 * today in the old save, so the new flags start false; everything else is kept.
 */
export function migrateV5toV6(v: SaveV5): SaveV6 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 6,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: {
        lit: i.today.lit,
        brewed: i.today.brewed,
        swept: i.today.swept,
        ate: false,
        sippedPorchCoffee: false,
        satRockingChair: false,
      },
      calendarDay: i.calendarDay,
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
  };
}

/** v6 → v7: the kerosene lamps start unlit and the radio off; two new rituals start undone. */
export function migrateV6toV7(v: SaveV6): SaveV7 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 7,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: {
        lit: i.today.lit,
        brewed: i.today.brewed,
        swept: i.today.swept,
        ate: i.today.ate,
        sippedPorchCoffee: i.today.sippedPorchCoffee,
        satRockingChair: i.today.satRockingChair,
        litLampsAtDusk: false,
        playedRadio: false,
      },
      calendarDay: i.calendarDay,
      lamps: { table: false, porch: false },
      radio: 'off',
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
  };
}

/** v7 → v8: the grounds arrive with a cold firepit and no campfire yet today. */
export function migrateV7toV8(v: SaveV7): SaveV8 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 8,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: { ...i.today },
      calendarDay: i.calendarDay,
      lamps: { ...i.lamps },
      radio: i.radio,
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
    grounds: { firepit: { lit: false }, campfireToday: false },
  };
}

/** v8 → v9: the yard arrives, seeded from the season the save is in. */
export function migrateV8toV9(v: SaveV8): SaveV9 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 9,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: { ...i.today },
      calendarDay: i.calendarDay,
      lamps: { ...i.lamps },
      radio: i.radio,
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
    grounds: {
      firepit: { lit: v.grounds.firepit.lit },
      campfireToday: v.grounds.campfireToday,
      yard: seedYard(v.day),
    },
  };
}

/** v9 → v10: the lake arrives with no personal best yet and no stones thrown. */
export function migrateV9toV10(v: SaveV9): SaveV10 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 10,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: { ...i.today },
      calendarDay: i.calendarDay,
      lamps: { ...i.lamps },
      radio: i.radio,
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
    grounds: {
      firepit: { lit: v.grounds.firepit.lit },
      campfireToday: v.grounds.campfireToday,
      yard: { pending: [...v.grounds.yard.pending], doneToday: v.grounds.yard.doneToday },
    },
    lake: { bestSkips: 0, stonesSkippedToday: 0 },
  };
}

/** v10 → v11: a quiet lake (no catches, no paddle yet) and a day that is already well begun. */
export function migrateV10toV11(v: SaveV10): SaveV11 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 11,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: { ...i.today, dawn: false },
      calendarDay: i.calendarDay,
      lamps: { ...i.lamps },
      radio: i.radio,
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
    grounds: {
      firepit: { lit: v.grounds.firepit.lit },
      campfireToday: v.grounds.campfireToday,
      yard: { pending: [...v.grounds.yard.pending], doneToday: v.grounds.yard.doneToday },
    },
    lake: {
      bestSkips: v.lake.bestSkips,
      stonesSkippedToday: v.lake.stonesSkippedToday,
      fish: noFish(),
      caughtToday: noFish(),
      paddledToday: false,
    },
  };
}

/**
 * v11 → v12: the guestbook opens to weekend guests, the carpenter's catalogue arrives
 * empty, and the herb garden is still a thought. The new fields start fresh even if a v11
 * save smuggles them in.
 */
export function migrateV11toV12(v: SaveV11): SaveV12 {
  const i = v.interior;
  return {
    ...base(v),
    schemaVersion: 12,
    character: v.character ? { ...v.character } : null,
    companion: copyCompanion(v.companion),
    interior: {
      stove: { ...i.stove },
      dust: i.dust,
      today: { ...i.today },
      calendarDay: i.calendarDay,
      lamps: { ...i.lamps },
      radio: i.radio,
    },
    guide: { dismissed: v.guide.dismissed, seenSteps: [...v.guide.seenSteps] },
    grounds: {
      firepit: { lit: v.grounds.firepit.lit },
      campfireToday: v.grounds.campfireToday,
      yard: { pending: [...v.grounds.yard.pending], doneToday: v.grounds.yard.doneToday },
    },
    lake: {
      bestSkips: v.lake.bestSkips,
      stonesSkippedToday: v.lake.stonesSkippedToday,
      fish: { ...v.lake.fish },
      caughtToday: { ...v.lake.caughtToday },
      paddledToday: v.lake.paddledToday,
    },
    hosting: createHosting(),
    upgrades: createUpgrades(),
    garden: createGarden(),
  };
}

/** Steps keyed by the version they upgrade from. */
const STEPS: Record<number, (v: never) => unknown> = {
  1: migrateV1toV2,
  2: migrateV2toV3,
  3: migrateV3toV4,
  4: migrateV4toV5,
  5: migrateV5toV6,
  6: migrateV6toV7,
  7: migrateV7toV8,
  8: migrateV8toV9,
  9: migrateV9toV10,
  10: migrateV10toV11,
  11: migrateV11toV12,
};

/** Upper bounds for repaired numbers (far past anything a real save reaches). */
const MAX_DAY = 1_000_000;
const MAX_MONEY = 1_000_000_000;
const MAX_FIREWOOD = 100_000;

/**
 * Validates a current-version save: repairs a companion that no longer suits the
 * character, and interior or guide fields that are missing or out of range.
 */
function finalize(v: Obj): SaveData | undefined {
  if (!hasBase(v) || v['schemaVersion'] !== SCHEMA_VERSION) return undefined;
  const character = v['character'];
  if (character !== null && !isCharacterConfig(character)) return undefined;
  const raw = v['companion'];
  const stored =
    isObject(raw) && isCharacterConfig(raw['character']) && isNpcStop(raw['stop'])
      ? { character: { ...raw['character'] }, stop: raw['stop'] }
      : null;
  const b = base(v as unknown as SaveBase);
  // Day, money and firewood drive the calendar, the jar and the stove: whole numbers, in
  // range, whatever an edited or corrupt file says (day 0 would be "day 0 of spring").
  const whole = (n: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, Math.floor(n)));
  const day = whole(b.day, 1, MAX_DAY);
  return {
    day,
    money: whole(b.money, 0, MAX_MONEY),
    cabin: {
      condition: Math.min(100, Math.max(0, b.cabin.condition)),
      firewood: whole(b.cabin.firewood, 0, MAX_FIREWOOD),
    },
    guestbook: b.guestbook.slice(-GUESTBOOK_KEEP),
    schemaVersion: SCHEMA_VERSION,
    character: character === null ? null : { ...character },
    companion: character === null ? null : ensureCompanion(character, stored),
    interior: sanitizeInterior(v['interior'], day),
    guide: sanitizeGuide(v['guide']),
    grounds: sanitizeGrounds(v['grounds']),
    lake: sanitizeLake(v['lake']),
    hosting: sanitizeHosting(v['hosting']),
    upgrades: sanitizeUpgrades(v['upgrades']),
    garden: sanitizeGarden(v['garden']),
  };
}

/**
 * Validates a loaded or imported save (never trust JSON from disk) and upgrades it
 * to the current version. Returns undefined if it is not a usable save, or if it
 * comes from a newer version of the game.
 */
export function migrateSave(raw: unknown): SaveData | undefined {
  if (!isObject(raw) || !hasBase(raw)) return undefined;
  let version = detectVersion(raw);
  if (version === undefined || version < 1 || version > SCHEMA_VERSION) return undefined;
  let data: unknown = raw;
  if (version === 2) {
    const character = raw['character'];
    if (character !== null && !isCharacterConfig(character)) return undefined;
  }
  while (version < SCHEMA_VERSION) {
    const step = STEPS[version];
    if (!step) return undefined;
    data = step(data as never);
    version++;
  }
  return isObject(data) ? finalize(data) : undefined;
}

/** What a stored or imported blob is, before anything is allowed to overwrite it. */
export type SaveKind =
  /** Nothing stored yet: a first launch. */
  | 'empty'
  /** A save this version can load (possibly after migrating). */
  | 'ok'
  /** Written by a newer version of the game (e.g. a stale cached page). */
  | 'newer'
  /** Corrupt, or not a save at all. */
  | 'invalid';

/**
 * Classifies a raw save. Only 'empty' and 'ok' may be overwritten: a 'newer' one is
 * left alone (the page asks for a reload) and an 'invalid' one is kept aside first, so a
 * stale page or a bad file never wipes a player's cabin.
 */
export function classifySave(raw: unknown): SaveKind {
  if (raw === undefined || raw === null) return 'empty';
  if (migrateSave(raw)) return 'ok';
  if (isObject(raw)) {
    const version = detectVersion(raw);
    if (version !== undefined && version > SCHEMA_VERSION) return 'newer';
  }
  return 'invalid';
}
