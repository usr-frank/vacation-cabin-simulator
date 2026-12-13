// Stone skipping down at the lake: a personal best to quietly chase, and how
// many stones found the water today. Pure, serializable rules: no Three.js, no DOM.
//
// SAVE-SCHEMA HOOK (v9 → v10, after the rebase onto M9A): M9A owns schema v9.
// To persist `lake` afterwards, stack one step on top:
//   1. `SaveV10 = Omit<SaveV9,'schemaVersion'> & { schemaVersion:10; lake: unknown }`,
//      `SCHEMA_VERSION = 10`, and `migrateV9toV10` returning `{ ...v9, schemaVersion: 10, lake: createLake() }`.
//   2. `finalizeV10` runs `sanitizeLake` on `data.lake`; `createInitialState` gains
//      `lake: createLake()`; `commit()` in main.ts mirrors `state.lake` into the
//      ECS resource if one is added (the stone-skip system currently needs none).
//   3. `restUntilMorning` folds `overnightLake(state.lake)` into the next day's
//      state, and `todayRecap` prepends `lakeRecap(state.lake)` to the recap lines
//      (both currently live in main.ts off a session-local LakeState).
// Until then the state is kept in memory by main.ts and resets with the session.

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
