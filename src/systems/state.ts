// Pure, serializable simulation state. No Three.js imports allowed in src/systems/.

export const SAVE_VERSION = 1;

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
}

export function createInitialState(): GameState {
  return {
    version: SAVE_VERSION,
    day: 1,
    money: 0,
    cabin: { condition: 35, firewood: 0 },
    guestbook: [],
  };
}

export function seasonOf(day: number): Season {
  const index = Math.floor((day - 1) / DAYS_PER_SEASON) % SEASONS.length;
  return SEASONS[index] ?? 'spring';
}

/** Runtime guard for loaded/imported saves (never trust JSON from disk). */
export function isGameState(value: unknown): value is GameState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const cabin = v['cabin'] as Record<string, unknown> | undefined;
  return (
    v['version'] === SAVE_VERSION &&
    typeof v['day'] === 'number' &&
    typeof v['money'] === 'number' &&
    typeof cabin === 'object' &&
    cabin !== null &&
    typeof cabin['condition'] === 'number' &&
    typeof cabin['firewood'] === 'number' &&
    Array.isArray(v['guestbook'])
  );
}
