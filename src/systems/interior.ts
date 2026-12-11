// The cabin's daily household: the woodstove, pour-over coffee, sweeping and the
// wall calendar. Pure, serializable rules (no Three.js, no DOM). chores.ts turns a
// tap into one of these; src/ecs/interior.ts mirrors the result into the simulation.
//
// Nothing here runs on a clock: the fire stays lit until morning, dust settles
// overnight, and a new day only starts when the player turns in for the night.

import { DAYS_PER_SEASON, seasonOf, type Season } from './season';

export const STOVE_MAX_LOGS = 3;
/** Dust and pine needles a day brings in (0–1 scale), and how a new save starts. */
export const DUST_PER_DAY = 0.4;
export const START_DUST = 0.7;
/** Below this the floor counts as swept. */
const TIDY = 0.05;

export interface StoveState {
  /** Logs in the firebox, 0–STOVE_MAX_LOGS. */
  logs: number;
  lit: boolean;
}

/** What has been done today; resets each morning. */
export interface DailyChores {
  lit: boolean;
  brewed: number;
  swept: boolean;
}

export interface InteriorState {
  stove: StoveState;
  /** Pine needles and dust on the floorboards: 0 (swept) – 1. */
  dust: number;
  today: DailyChores;
  /** The day the wall calendar shows: behind `day` until yesterday's page is torn off. */
  calendarDay: number;
}

export function createInterior(day: number): InteriorState {
  return {
    stove: { logs: 0, lit: false },
    dust: START_DUST,
    today: { lit: false, brewed: 0, swept: false },
    calendarDay: day,
  };
}

// --- Woodstove ---------------------------------------------------------------

export type StoveOutcome = 'loaded' | 'lit' | 'stoked' | 'roaring' | 'no-wood';

/**
 * One tap on the stove does the next sensible thing: lay a log, light it, then
 * stoke it (up to STOVE_MAX_LOGS). Each log comes from the woodpile's firewood.
 */
export function tendStove(
  stove: StoveState,
  firewood: number,
): { stove: StoveState; firewood: number; outcome: StoveOutcome } {
  if (!stove.lit && stove.logs > 0)
    return { stove: { ...stove, lit: true }, firewood, outcome: 'lit' };
  if (stove.logs >= STOVE_MAX_LOGS) return { stove, firewood, outcome: 'roaring' };
  if (firewood <= 0) return { stove, firewood, outcome: 'no-wood' };
  return {
    stove: { ...stove, logs: stove.logs + 1 },
    firewood: firewood - 1,
    outcome: stove.lit ? 'stoked' : 'loaded',
  };
}

/** How big the fire is: 0 (cold) – 1 (full and roaring). Drives light, sound and smoke. */
export function stoveHeat(stove: StoveState): number {
  if (!stove.lit || stove.logs <= 0) return 0;
  return 0.45 + (0.55 * (Math.min(stove.logs, STOVE_MAX_LOGS) - 1)) / (STOVE_MAX_LOGS - 1);
}

// --- Coffee and sweeping -----------------------------------------------------

export function brewCoffee(interior: InteriorState): InteriorState {
  return { ...interior, today: { ...interior.today, brewed: interior.today.brewed + 1 } };
}

export function isTidy(interior: InteriorState): boolean {
  return interior.dust < TIDY;
}

export function sweep(interior: InteriorState): {
  interior: InteriorState;
  outcome: 'swept' | 'tidy';
} {
  if (isTidy(interior)) return { interior, outcome: 'tidy' };
  return {
    interior: { ...interior, dust: 0, today: { ...interior.today, swept: true } },
    outcome: 'swept',
  };
}

/** Records that the fire was lit today (for the calendar's checklist). */
export function markLit(interior: InteriorState): InteriorState {
  return interior.today.lit ? interior : { ...interior, today: { ...interior.today, lit: true } };
}

// --- Days and the wall calendar ------------------------------------------------

/** Overnight: the fire burns down to ash, a little dust settles, and the chores reset. */
export function overnight(interior: InteriorState): InteriorState {
  return {
    stove: { logs: 0, lit: false },
    dust: Math.min(1, interior.dust + DUST_PER_DAY),
    today: { lit: false, brewed: 0, swept: false },
    calendarDay: interior.calendarDay,
  };
}

/** Tears off the pages for days gone by. Returns how many pages came off. */
export function tearCalendar(
  interior: InteriorState,
  day: number,
): { interior: InteriorState; torn: number } {
  const torn = Math.max(0, day - interior.calendarDay);
  return torn === 0 ? { interior, torn } : { interior: { ...interior, calendarDay: day }, torn };
}

export interface CalendarPage {
  day: number;
  season: Season;
  /** 1–DAYS_PER_SEASON. */
  dayOfSeason: number;
  /** Which days of this season to show crossed off. */
  crossedOff: number;
}

export function calendarPage(day: number): CalendarPage {
  const dayOfSeason = ((day - 1) % DAYS_PER_SEASON) + 1;
  return { day, season: seasonOf(day), dayOfSeason, crossedOff: dayOfSeason - 1 };
}

export interface ChecklistItem {
  label: string;
  done: boolean;
}

/** Today's gentle to-do list, pencilled on the calendar. Nothing is ever overdue. */
export function checklist(today: DailyChores): ChecklistItem[] {
  return [
    { label: 'Light the woodstove', done: today.lit },
    { label: 'Brew a pour-over', done: today.brewed > 0 },
    { label: 'Sweep the floorboards', done: today.swept },
  ];
}

// --- Validation (saves are untrusted JSON) --------------------------------------

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * A valid InteriorState from loaded data: fields that are missing or out of range
 * fall back to sensible values, so a hand-edited save still loads.
 */
export function sanitizeInterior(raw: unknown, day: number): InteriorState {
  const fresh = createInterior(day);
  if (!isObject(raw)) return fresh;
  const stove = isObject(raw['stove']) ? raw['stove'] : {};
  const today = isObject(raw['today']) ? raw['today'] : {};
  const logs = clamp(Math.round(num(stove['logs'], 0)), 0, STOVE_MAX_LOGS);
  return {
    stove: { logs, lit: stove['lit'] === true && logs > 0 },
    dust: clamp(num(raw['dust'], fresh.dust), 0, 1),
    today: {
      lit: today['lit'] === true,
      brewed: Math.max(0, Math.round(num(today['brewed'], 0))),
      swept: today['swept'] === true,
    },
    calendarDay: clamp(Math.round(num(raw['calendarDay'], day)), 1, Math.max(1, day)),
  };
}
