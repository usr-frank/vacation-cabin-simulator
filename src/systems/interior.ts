// The cabin's daily household: the woodstove, pour-over coffee, sweeping, the
// wall calendar, the kerosene lamps and the radio. Pure, serializable rules (no Three.js, no DOM). chores.ts turns a
// tap into one of these; src/ecs/interior.ts mirrors the result into the simulation.
//
// Nothing here runs on a clock: the fire stays lit until morning, dust settles
// overnight, and a new day only starts when the player turns in for the night.
// Even dusk follows the day's rituals rather than a timer: evening settles in once
// supper is cooked.

import { DAYS_PER_SEASON, seasonOf, type Season } from './season';
import { weatherOn, type SkyKind } from './weather';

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

/**
 * What has been done today; resets each morning. These are rituals, not needs: there
 * are no hunger, thirst or energy meters, and skipping any of them costs nothing.
 */
export interface DailyChores {
  lit: boolean;
  brewed: number;
  swept: boolean;
  /** Cooked and ate a skillet meal on the lit stove. */
  ate: boolean;
  /** Sipped today's pour-over slowly, on the porch or by the stove. */
  sippedPorchCoffee: boolean;
  /** Sat a while in the porch rocking chair. */
  satRockingChair: boolean;
  /** Lit a kerosene lamp once evening had settled in. */
  litLampsAtDusk: boolean;
  /** Played a record or tuned the FM radio. */
  playedRadio: boolean;
  /**
   * The morning after sleep: a soft rose-and-gold dawn that clears once the coffee is brewed or the
   * player steps out onto the dock. Never a wall clock.
   */
  dawn: boolean;
}

/** The kerosene lamps: one on the side table inside, the lantern by the front door. */
export const LAMP_IDS = ['table', 'porch'] as const;
export type LampId = (typeof LAMP_IDS)[number];
export type Lamps = Record<LampId, boolean>;

/** What the radio-phonograph plays: an FM station, a record, or nothing. */
export const RADIO_STATIONS = ['off', 'folk', 'record', 'weather'] as const;
export type RadioStation = (typeof RADIO_STATIONS)[number];

/** A fresh morning's list: nothing done yet. */
export function freshDay(): DailyChores {
  return {
    lit: false,
    brewed: 0,
    swept: false,
    ate: false,
    sippedPorchCoffee: false,
    satRockingChair: false,
    litLampsAtDusk: false,
    playedRadio: false,
    dawn: false,
  };
}

export interface InteriorState {
  stove: StoveState;
  /** Pine needles and dust on the floorboards: 0 (swept) – 1. */
  dust: number;
  today: DailyChores;
  /** The day the wall calendar shows: behind `day` until yesterday's page is torn off. */
  calendarDay: number;
  /** Which kerosene lamps are lit (they burn down overnight). */
  lamps: Lamps;
  /** What the radio is playing (switched off at bedtime). */
  radio: RadioStation;
}

export function createInterior(day: number): InteriorState {
  return {
    stove: { logs: 0, lit: false },
    dust: START_DUST,
    today: freshDay(),
    calendarDay: day,
    lamps: { table: false, porch: false },
    radio: 'off',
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
  // Coffee is the day properly starting: the dawn light eases away.
  return {
    ...interior,
    today: { ...interior.today, brewed: interior.today.brewed + 1, dawn: false },
  };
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

// --- Eat, drink and unwind (Milestone 7B) ------------------------------------

export type MealOutcome = 'cooked' | 'cold-stove' | 'full';

/** The cast-iron skillet only cooks on a lit stove, and once is plenty for a day. */
export function cookMeal(interior: InteriorState): {
  interior: InteriorState;
  outcome: MealOutcome;
} {
  if (!interior.stove.lit) return { interior, outcome: 'cold-stove' };
  if (interior.today.ate) return { interior, outcome: 'full' };
  return { interior: { ...interior, today: { ...interior.today, ate: true } }, outcome: 'cooked' };
}

export type SipOutcome = 'sipped' | 'no-coffee' | 'savoured';

/** Sip today's pour-over slowly (it has to have been brewed first). */
export function sipCoffee(interior: InteriorState): {
  interior: InteriorState;
  outcome: SipOutcome;
} {
  if (interior.today.brewed <= 0) return { interior, outcome: 'no-coffee' };
  if (interior.today.sippedPorchCoffee) return { interior, outcome: 'savoured' };
  return {
    interior: { ...interior, today: { ...interior.today, sippedPorchCoffee: true } },
    outcome: 'sipped',
  };
}

/** Sitting in the porch rocking chair (counts once a day for the bedtime recap). */
export function sitRockingChair(interior: InteriorState): InteriorState {
  return interior.today.satRockingChair
    ? interior
    : { ...interior, today: { ...interior.today, satRockingChair: true } };
}

/**
 * Bedtime: warm lines for what the day held, in the order a day tends to go. Only what
 * happened is mentioned; an empty day gets a kind word too. Never a penalty.
 */
export function dayRecap(today: DailyChores, extra: readonly string[] = []): string[] {
  const lines: string[] = [];
  if (today.lit) lines.push('You kept the woodstove crackling.');
  if (today.brewed > 0) {
    lines.push(
      today.brewed === 1
        ? 'You brewed a pour-over.'
        : `You brewed ${today.brewed} pour-overs. A good coffee day.`,
    );
  }
  if (today.sippedPorchCoffee) lines.push('You took your time over a warm mug.');
  if (today.ate) lines.push('You cooked a skillet supper on the stove.');
  if (today.swept) lines.push('The floorboards are swept clean.');
  if (today.satRockingChair) lines.push('You rocked a while on the porch, watching the pines.');
  if (today.playedRadio) lines.push('Music drifted from the old radio.');
  if (today.litLampsAtDusk) lines.push('You lit the lamps as the evening settled in.');
  lines.push(...extra);
  if (lines.length === 0) lines.push('A quiet day. Those are good too.');
  return lines;
}

// --- Dusk, lamps and the radio ---------------------------------------------------

/** Evening settles in once supper is cooked: no clock, just the shape of the day. */
export function isDusk(today: DailyChores): boolean {
  return today.ate;
}

export type LampOutcome = 'lit' | 'lit-at-dusk' | 'out';

/** Light a kerosene lamp (trim the wick, strike a match), or turn it down again. */
export function tendLamp(
  interior: InteriorState,
  id: LampId,
): { interior: InteriorState; outcome: LampOutcome } {
  if (interior.lamps[id]) {
    return { interior: { ...interior, lamps: { ...interior.lamps, [id]: false } }, outcome: 'out' };
  }
  const dusk = isDusk(interior.today);
  return {
    interior: {
      ...interior,
      lamps: { ...interior.lamps, [id]: true },
      today: dusk ? { ...interior.today, litLampsAtDusk: true } : interior.today,
    },
    outcome: dusk ? 'lit-at-dusk' : 'lit',
  };
}

/** Turn the dial: off → the folk hour → a piano record → the weather → off. */
export function tuneRadio(interior: InteriorState): InteriorState {
  const i = RADIO_STATIONS.indexOf(interior.radio);
  const radio = RADIO_STATIONS[(i + 1) % RADIO_STATIONS.length] ?? 'off';
  return {
    ...interior,
    radio,
    today: radio === 'off' ? interior.today : { ...interior.today, playedRadio: true },
  };
}

// --- Days and the wall calendar ------------------------------------------------

/**
 * Overnight: the fire burns down to ash, the lamps burn out, the radio is switched
 * off, a little dust settles, and the chores reset.
 */
export function overnight(interior: InteriorState): InteriorState {
  return {
    stove: { logs: 0, lit: false },
    dust: Math.min(1, interior.dust + DUST_PER_DAY),
    today: { ...freshDay(), dawn: true },
    calendarDay: interior.calendarDay,
    lamps: { table: false, porch: false },
    radio: 'off',
  };
}

/** The first light after a night's sleep, until the coffee is brewed or the dock is reached. */
export function isDawn(today: DailyChores): boolean {
  return today.dawn;
}

/** The dawn is over: the day has properly begun. */
export function endDawn(interior: InteriorState): InteriorState {
  if (!interior.today.dawn) return interior;
  return { ...interior, today: { ...interior.today, dawn: false } };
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
  /** The day's weather, pencilled beside the date. */
  sky: SkyKind;
}

export function calendarPage(day: number): CalendarPage {
  const dayOfSeason = ((day - 1) % DAYS_PER_SEASON) + 1;
  return {
    day,
    season: seasonOf(day),
    dayOfSeason,
    crossedOff: dayOfSeason - 1,
    sky: weatherOn(day).sky,
  };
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
  const lamps = isObject(raw['lamps']) ? raw['lamps'] : {};
  const radio = raw['radio'];
  const logs = clamp(Math.round(num(stove['logs'], 0)), 0, STOVE_MAX_LOGS);
  return {
    stove: { logs, lit: stove['lit'] === true && logs > 0 },
    dust: clamp(num(raw['dust'], fresh.dust), 0, 1),
    today: {
      lit: today['lit'] === true,
      brewed: Math.max(0, Math.round(num(today['brewed'], 0))),
      swept: today['swept'] === true,
      ate: today['ate'] === true,
      sippedPorchCoffee: today['sippedPorchCoffee'] === true,
      satRockingChair: today['satRockingChair'] === true,
      litLampsAtDusk: today['litLampsAtDusk'] === true,
      playedRadio: today['playedRadio'] === true,
      dawn: today['dawn'] === true,
    },
    calendarDay: clamp(Math.round(num(raw['calendarDay'], day)), 1, Math.max(1, day)),
    lamps: { table: lamps['table'] === true, porch: lamps['porch'] === true },
    radio: (RADIO_STATIONS as readonly unknown[]).includes(radio) ? (radio as RadioStation) : 'off',
  };
}
