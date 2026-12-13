// Stone skipping down at the lake: a personal best to quietly chase, and how
// many stones found the water today. Pure, serializable rules: no Three.js, no DOM.
//
// Saved as `lake` since schema v10 (migrateV9toV10); the bedtime recap folds in `lakeRecap`,
// and `restUntilMorning` applies `overnightLake` (see chores.ts).

export interface LakeState {
  /** The most skips one stone has ever managed on this save. */
  bestSkips: number;
  /** How many stones have been thrown into the lake today (for the recap). */
  stonesSkippedToday: number;
}

export function createLake(): LakeState {
  return { bestSkips: 0, stonesSkippedToday: 0 };
}

export type SkipOutcome = 'plunk' | 'skipped' | 'new-best';

/**
 * A thrown stone has finished its run: count it for today, and note when the
 * throw beat the personal best. `skips` is the number of bounces (0 = a plunk).
 */
export function recordThrow(
  lake: LakeState,
  skips: number,
): { lake: LakeState; outcome: SkipOutcome } {
  const best = skips > lake.bestSkips;
  return {
    lake: {
      bestSkips: best ? skips : lake.bestSkips,
      stonesSkippedToday: lake.stonesSkippedToday + 1,
    },
    outcome: skips === 0 ? 'plunk' : best ? 'new-best' : 'skipped',
  };
}

/** Overnight the daily count resets; the personal best endures. */
export function overnightLake(lake: LakeState): LakeState {
  return { bestSkips: lake.bestSkips, stonesSkippedToday: 0 };
}

/** Warm lines for the bedtime recap. */
export function lakeRecap(lake: LakeState): string[] {
  if (lake.stonesSkippedToday === 0) return [];
  const best =
    lake.bestSkips > 0
      ? ` — best of the day: ${lake.bestSkips} ${lake.bestSkips === 1 ? 'skip' : 'skips'}`
      : '';
  return [
    `You skipped stones down at the lake (${lake.stonesSkippedToday} ${lake.stonesSkippedToday === 1 ? 'throw' : 'throws'}${best}).`,
  ];
}

/** Repairs lake state from an untrusted save. */
export function sanitizeLake(raw: unknown): LakeState {
  const g = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  return { bestSkips: int(g['bestSkips']), stonesSkippedToday: int(g['stonesSkippedToday']) };
}
