// The grounds outside the clearing: the stone firepit by the lake (lit with firewood
// from the woodpile), plus a few friendly notes for the dock and the tool shed.
// Pure, serializable rules: no Three.js, no DOM.

import { createYard, overnightYard, sanitizeYard, yardRecap, type YardState } from './yard';
import { seasonOf } from './season';
import { weatherOn } from './weather';

/** Split logs it takes to light the firepit. */
export const FIREPIT_LOGS = 2;

export interface GroundsState {
  /** The stone firepit by the lake. It burns until morning once lit. */
  firepit: { lit: boolean };
  /** Today: a campfire was lit (for the bedtime recap). */
  campfireToday: boolean;
  /** Leaf piles and snow mounds round the clearing (autumn and winter). */
  yard: YardState;
}

export function createGrounds(): GroundsState {
  return { firepit: { lit: false }, campfireToday: false, yard: createYard() };
}

export type FirepitOutcome = 'lit' | 'lit-at-dusk' | 'no-wood' | 'burning';

/**
 * Lights the firepit with FIREPIT_LOGS logs from the woodpile. Lit at dusk (after
 * supper), it makes for a twilight campfire. Already burning, it just crackles on.
 */
export function lightFirepit(
  grounds: GroundsState,
  firewood: number,
  dusk: boolean,
): { grounds: GroundsState; firewood: number; outcome: FirepitOutcome } {
  if (grounds.firepit.lit) return { grounds, firewood, outcome: 'burning' };
  if (firewood < FIREPIT_LOGS) return { grounds, firewood, outcome: 'no-wood' };
  return {
    grounds: { ...grounds, firepit: { lit: true }, campfireToday: true },
    firewood: firewood - FIREPIT_LOGS,
    outcome: dusk ? 'lit-at-dusk' : 'lit',
  };
}

/**
 * Overnight the campfire burns down to cold ash, the yard may gather new leaves or
 * snow, and a new day begins. `endedDay` is the day just lived.
 */
export function overnightGrounds(grounds: GroundsState, endedDay: number): GroundsState {
  return {
    firepit: { lit: false },
    campfireToday: false,
    yard: overnightYard(grounds.yard, endedDay),
  };
}

/** The campfire line, coloured by the evening's weather when the fire was lit at dusk. */
function campfireLine(day: number, dusk: boolean): string {
  if (!dusk) return 'You sat by a crackling campfire down by the lake.';
  const w = weatherOn(day);
  if (w.sky === 'snow') return 'Snow drifted softly past the firelight down by the lake.';
  if (w.sky === 'rain') return 'Rain hissed in the campfire down by the lake.';
  if (w.starry) return 'You watched the stars come out by the campfire.';
  return 'You sat by a crackling campfire down by the lake.';
}

/** Warm lines for the bedtime recap (`dusk`: supper was eaten, so the evening came on). */
export function groundsRecap(grounds: GroundsState, day = 1, dusk = false): string[] {
  const lines = grounds.campfireToday ? [campfireLine(day, dusk)] : [];
  return [...lines, ...yardRecap(grounds.yard, seasonOf(day))];
}

/** Friendly notes for places you can tap but that ask nothing of you. */
export type NoteId = 'dock' | 'shed' | 'sauna' | 'hot-tub' | 'string-lights';

export const NOTE_COPY: Record<NoteId, string> = {
  dock: 'The old dock creaks underfoot. Mist curls over the water, and the canoe bobs on its rope.',
  shed: 'Rakes, a shovel and a well-oiled axe hang in the shed. The ATV and the mower can wait for another day.',
  sauna:
    'The barrel sauna’s stove is cold. An hour after lighting, the cedar steam does its slow work.',
  'hot-tub':
    'Steam curls off the cedar tub. A long soak out here, under the pines, is hard to argue with.',
  'string-lights':
    'Little solar bulbs along the eave. They drink in the day and glow softly once evening settles.',
};

/** Repairs grounds state from an untrusted save. */
export function sanitizeGrounds(raw: unknown): GroundsState {
  const g = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const pit = g['firepit'];
  const lit =
    typeof pit === 'object' && pit !== null && (pit as Record<string, unknown>)['lit'] === true;
  return {
    firepit: { lit },
    campfireToday: g['campfireToday'] === true,
    yard: sanitizeYard(g['yard']),
  };
}
