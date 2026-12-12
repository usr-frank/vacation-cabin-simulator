// The grounds outside the clearing: the stone firepit by the lake (lit with firewood
// from the woodpile), plus a few friendly notes for the dock and the tool shed.
// Pure, serializable rules: no Three.js, no DOM.

/** Split logs it takes to light the firepit. */
export const FIREPIT_LOGS = 2;

export interface GroundsState {
  /** The stone firepit by the lake. It burns until morning once lit. */
  firepit: { lit: boolean };
  /** Today: a campfire was lit (for the bedtime recap). */
  campfireToday: boolean;
}

export function createGrounds(): GroundsState {
  return { firepit: { lit: false }, campfireToday: false };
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
    grounds: { firepit: { lit: true }, campfireToday: true },
    firewood: firewood - FIREPIT_LOGS,
    outcome: dusk ? 'lit-at-dusk' : 'lit',
  };
}

/** Overnight the campfire burns down to cold ash, and a new day begins. */
export function overnightGrounds(): GroundsState {
  return createGrounds();
}

/** Warm lines for the bedtime recap. */
export function groundsRecap(grounds: GroundsState): string[] {
  return grounds.campfireToday ? ['You sat by a crackling campfire down by the lake.'] : [];
}

/** Friendly notes for places you can tap but that ask nothing of you. */
export type NoteId = 'dock' | 'shed';

export const NOTE_COPY: Record<NoteId, string> = {
  dock: 'The old dock creaks underfoot. Mist curls over the water, and the canoe bobs on its rope.',
  shed: 'Rakes, a shovel and a well-oiled axe hang in the shed. The ATV and the mower can wait for another day.',
};

/** Repairs grounds state from an untrusted save. */
export function sanitizeGrounds(raw: unknown): GroundsState {
  const g = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const pit = g['firepit'];
  const lit =
    typeof pit === 'object' && pit !== null && (pit as Record<string, unknown>)['lit'] === true;
  return { firepit: { lit }, campfireToday: g['campfireToday'] === true };
}
