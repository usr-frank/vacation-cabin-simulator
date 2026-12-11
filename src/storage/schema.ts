// Versioned save format and deterministic, step-by-step migrations.
// Pure TypeScript (no DOM, no Three.js): unit-tested in schema.test.ts.
//
//   v1  { version: 1, day, money, cabin, guestbook }            Milestone 1
//   v2  v1 + character                         { version: 2 }  Milestone 2
//   v3  v2 + companion, `version` → `schemaVersion: 3`         Milestone 5
//   v4  v3 + interior (woodstove, dust, today's chores,
//       wall-calendar day)                    { schemaVersion: 4 } Milestone 6
//
// Every IndexedDB save and JSON export is written at SCHEMA_VERSION. On load,
// `migrateSave()` validates the raw data, upgrades it one version at a time, and
// validates the result. Never edit a released step: add a new one instead.

import { isCharacterConfig, type CharacterConfig } from '../systems/character';
import { ensureCompanion, isNpcStop, type CompanionSave } from '../systems/companion';
import { createInterior, sanitizeInterior, type InteriorState } from '../systems/interior';

export const SCHEMA_VERSION = 4;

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

export interface SaveV4 extends SaveBase {
  schemaVersion: 4;
  character: CharacterConfig | null;
  companion: CompanionSave | null;
  /** The cabin room: stove, floor dust, today's chores and the wall calendar. */
  interior: InteriorState;
}

/** The current save format. */
export type SaveData = SaveV4;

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
    interior: createInterior(v.day),
  };
}

/** Steps keyed by the version they upgrade from. */
const STEPS: Record<number, (v: never) => unknown> = {
  1: migrateV1toV2,
  2: migrateV2toV3,
  3: migrateV3toV4,
};

/**
 * Validates a current-version save: repairs a companion that no longer suits the
 * character, and interior fields that are missing or out of range.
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
  return {
    ...base(v as unknown as SaveBase),
    schemaVersion: SCHEMA_VERSION,
    character: character === null ? null : { ...character },
    companion: character === null ? null : ensureCompanion(character, stored),
    interior: sanitizeInterior(v['interior'], v['day'] as number),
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
