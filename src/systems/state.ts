// Pure, serializable simulation state. No Three.js imports allowed in src/systems/.

import { isCharacterConfig, type CharacterConfig } from './character';

export const SAVE_VERSION = 2;

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const DAYS_PER_SEASON = 28;

export interface GuestbookEntry {
  day: number;
  guest: string;
  note: string;
}

export interface GameState {
  version: typeof SAVE_VERSION;
  day: number;
  money: number;
  cabin: {
    /** 0–100, decays without upkeep. */
    condition: number;
    firewood: number;
  };
  guestbook: GuestbookEntry[];
  /** null until the player finishes character creation. */
  character: CharacterConfig | null;
}

export function createInitialState(): GameState {
  return {
    version: SAVE_VERSION,
    day: 1,
    money: 0,
    cabin: { condition: 35, firewood: 0 },
    guestbook: [],
    character: null,
  };
}

export function seasonOf(day: number): Season {
  const index = Math.floor((day - 1) / DAYS_PER_SEASON) % SEASONS.length;
  return SEASONS[index] ?? 'spring';
}

/**
 * Validates a loaded/imported save (never trust JSON from disk) and upgrades
 * older save versions. Returns undefined if the data is not a usable save.
 */
export function migrateSave(value: unknown): GameState | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const cabin = v['cabin'] as Record<string, unknown> | undefined;
  const baseOk =
    typeof v['day'] === 'number' &&
    typeof v['money'] === 'number' &&
    typeof cabin === 'object' &&
    cabin !== null &&
    typeof cabin['condition'] === 'number' &&
    typeof cabin['firewood'] === 'number' &&
    Array.isArray(v['guestbook']);
  if (!baseOk) return undefined;

  // v1 → v2: character creation added.
  const character = v['version'] === 1 ? null : v['character'];
  if (v['version'] !== 1 && v['version'] !== SAVE_VERSION) return undefined;
  if (character !== null && !isCharacterConfig(character)) return undefined;

  return { ...(value as GameState), version: SAVE_VERSION, character };
}
