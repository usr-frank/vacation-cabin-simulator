// Pure, serializable simulation state. No Three.js imports allowed in src/systems/.
// The save format (and its migrations) lives in src/storage/schema.ts.

import { SCHEMA_VERSION, type SaveData } from '../storage/schema';

export type { GuestbookEntry } from '../storage/schema';

/** The game's persistent state: exactly what is saved. */
export type GameState = SaveData;

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const DAYS_PER_SEASON = 28;

export function createInitialState(): GameState {
  return {
    schemaVersion: SCHEMA_VERSION,
    day: 1,
    money: 0,
    cabin: { condition: 35, firewood: 0 },
    guestbook: [],
    character: null,
    companion: null,
  };
}

export function seasonOf(day: number): Season {
  const index = Math.floor((day - 1) / DAYS_PER_SEASON) % SEASONS.length;
  return SEASONS[index] ?? 'spring';
}
