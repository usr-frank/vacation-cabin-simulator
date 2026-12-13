import { describe, expect, it } from 'vitest';
import { restUntilMorning, todayRecap } from './chores';
import { createInitialState } from './state';
import { createLake, lakeRecap, overnightLake, recordThrow, sanitizeLake } from './lake';

describe('lake state', () => {
  it('starts with no throws and no best', () => {
    expect(createLake()).toEqual({ bestSkips: 0, stonesSkippedToday: 0 });
  });

  it('counts every throw and records a first skipping throw as the best', () => {
    const { lake, outcome } = recordThrow(createLake(), 3);
    expect(outcome).toBe('new-best');
    expect(lake).toEqual({ bestSkips: 3, stonesSkippedToday: 1 });
  });

  it('reports a plunk (0 skips) without touching the best', () => {
    const { lake, outcome } = recordThrow({ bestSkips: 4, stonesSkippedToday: 2 }, 0);
    expect(outcome).toBe('plunk');
    expect(lake).toEqual({ bestSkips: 4, stonesSkippedToday: 3 });
  });

  it('only beats the best on a strictly better throw', () => {
    const start = { bestSkips: 4, stonesSkippedToday: 0 };
    const tied = recordThrow(start, 4);
    expect(tied.outcome).toBe('skipped');
    expect(tied.lake.bestSkips).toBe(4);
    const better = recordThrow(start, 5);
    expect(better.outcome).toBe('new-best');
    expect(better.lake.bestSkips).toBe(5);
    const worse = recordThrow(better.lake, 2);
    expect(worse.outcome).toBe('skipped');
    expect(worse.lake.bestSkips).toBe(5);
  });

  it('resets the daily count overnight but keeps the best', () => {
    expect(overnightLake({ bestSkips: 6, stonesSkippedToday: 9 })).toEqual({
      bestSkips: 6,
      stonesSkippedToday: 0,
    });
  });

  it('recaps the day only when stones were thrown', () => {
    expect(lakeRecap(createLake())).toEqual([]);
    expect(lakeRecap({ bestSkips: 0, stonesSkippedToday: 3 })).toEqual([
      'You skipped stones down at the lake (3 throws).',
    ]);
    expect(lakeRecap({ bestSkips: 1, stonesSkippedToday: 1 })).toEqual([
      'You skipped stones down at the lake (1 throw — best of the day: 1 skip).',
    ]);
    expect(lakeRecap({ bestSkips: 5, stonesSkippedToday: 2 })).toEqual([
      'You skipped stones down at the lake (2 throws — best of the day: 5 skips).',
    ]);
  });

  it('sanitizes untrusted data', () => {
    expect(sanitizeLake(null)).toEqual(createLake());
    expect(sanitizeLake('junk')).toEqual(createLake());
    expect(sanitizeLake({})).toEqual(createLake());
    expect(sanitizeLake({ bestSkips: 4.9, stonesSkippedToday: -3 })).toEqual({
      bestSkips: 4,
      stonesSkippedToday: 0,
    });
    expect(sanitizeLake({ bestSkips: Number.NaN, stonesSkippedToday: 'two' })).toEqual(
      createLake(),
    );
  });
});

describe('the lake in the save and the bedtime recap', () => {
  it('folds the day’s skipping into the recap and resets overnight, keeping the best', () => {
    let state = createInitialState();
    state = { ...state, lake: recordThrow(recordThrow(state.lake, 5).lake, 2).lake };
    expect(todayRecap(state)[0]).toContain('2 throws');
    expect(todayRecap(state)[0]).toContain('5 skips');
    const morning = restUntilMorning(state);
    expect(morning.recap[0]).toContain('2 throws');
    expect(morning.state.lake).toEqual({ bestSkips: 5, stonesSkippedToday: 0 });
    expect(todayRecap(morning.state)).toEqual(['A quiet day. Those are good too.']);
  });
});
