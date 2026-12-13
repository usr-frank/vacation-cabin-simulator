// The lake: stone skipping, paddling the canoe and fishing off the dock. A personal best to
// quietly chase, and a gentle tally of what the day held. Pure, serializable rules: no
// Three.js, no DOM. Saved as `lake` since schema v10 (v11 added paddling and fishing).

import {
  fishList,
  noFish,
  sanitizeFish,
  totalFish,
  type FishCounts,
  type FishKind,
} from './fishing';

export interface LakeState {
  /** The most skips one stone has ever managed on this save. */
  bestSkips: number;
  /** How many stones have been thrown into the lake today (for the recap). */
  stonesSkippedToday: number;
  /** Every fish ever caught (and let go), by kind. */
  fish: FishCounts;
  /** Today's catches, by kind. */
  caughtToday: FishCounts;
  /** Took the canoe out today. */
  paddledToday: boolean;
}

export function createLake(): LakeState {
  return {
    bestSkips: 0,
    stonesSkippedToday: 0,
    fish: noFish(),
    caughtToday: noFish(),
    paddledToday: false,
  };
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
      ...lake,
      bestSkips: best ? skips : lake.bestSkips,
      stonesSkippedToday: lake.stonesSkippedToday + 1,
    },
    outcome: skips === 0 ? 'plunk' : best ? 'new-best' : 'skipped',
  };
}

/** A fish took the bobber and was let go again. */
export function recordCatch(lake: LakeState, kind: FishKind): LakeState {
  return {
    ...lake,
    fish: { ...lake.fish, [kind]: lake.fish[kind] + 1 },
    caughtToday: { ...lake.caughtToday, [kind]: lake.caughtToday[kind] + 1 },
  };
}

/** The canoe went out on the water today. */
export function recordPaddle(lake: LakeState): LakeState {
  return lake.paddledToday ? lake : { ...lake, paddledToday: true };
}

/** Overnight the daily counts reset; the personal best and the fish tally endure. */
export function overnightLake(lake: LakeState): LakeState {
  return { ...lake, stonesSkippedToday: 0, caughtToday: noFish(), paddledToday: false };
}

/** Warm lines for the bedtime recap. */
export function lakeRecap(lake: LakeState): string[] {
  const lines: string[] = [];
  if (lake.paddledToday) lines.push('You paddled the canoe across the cove, in no hurry at all.');
  const caught = totalFish(lake.caughtToday);
  if (caught > 0) {
    lines.push(
      `You caught ${fishList(lake.caughtToday)} off the dock, and let ${caught === 1 ? 'it' : 'them'} go.`,
    );
  }
  if (lake.stonesSkippedToday > 0) {
    const n = lake.stonesSkippedToday;
    const best =
      lake.bestSkips > 0
        ? ` — best of the day: ${lake.bestSkips} ${lake.bestSkips === 1 ? 'skip' : 'skips'}`
        : '';
    lines.push(
      `You skipped stones down at the lake (${n} ${n === 1 ? 'throw' : 'throws'}${best}).`,
    );
  }
  return lines;
}

/** Repairs lake state from an untrusted save. */
export function sanitizeLake(raw: unknown): LakeState {
  const g = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  return {
    bestSkips: int(g['bestSkips']),
    stonesSkippedToday: int(g['stonesSkippedToday']),
    fish: sanitizeFish(g['fish']),
    caughtToday: sanitizeFish(g['caughtToday']),
    paddledToday: g['paddledToday'] === true,
  };
}
