import { describe, expect, it } from 'vitest';
import { restUntilMorning, todayRecap } from './chores';
import { createInitialState } from './state';
import { noFish } from './fishing';
import {
  createLake,
  lakeRecap,
  overnightLake,
  recordCatch,
  recordPaddle,
  recordThrow,
  sanitizeLake,
  type LakeState,
} from './lake';

/** A lake with only skipping state set (the rest fresh). */
const skipping = (bestSkips: number, stonesSkippedToday: number): LakeState => ({
  ...createLake(),
  bestSkips,
  stonesSkippedToday,
});

describe('lake state', () => {
  it('starts with no throws and no best', () => {
    expect(createLake()).toEqual({
      bestSkips: 0,
      stonesSkippedToday: 0,
      fish: noFish(),
      caughtToday: noFish(),
      paddledToday: false,
    });
  });

  it('counts every throw and records a first skipping throw as the best', () => {
    const { lake, outcome } = recordThrow(createLake(), 3);
    expect(outcome).toBe('new-best');
    expect(lake).toEqual(skipping(3, 1));
  });

  it('reports a plunk (0 skips) without touching the best', () => {
    const { lake, outcome } = recordThrow(skipping(4, 2), 0);
    expect(outcome).toBe('plunk');
    expect(lake).toEqual(skipping(4, 3));
  });

  it('only beats the best on a strictly better throw', () => {
    const start = skipping(4, 0);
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
    expect(overnightLake(skipping(6, 9))).toEqual(skipping(6, 0));
  });

  it('recaps the day only when stones were thrown', () => {
    expect(lakeRecap(createLake())).toEqual([]);
    expect(lakeRecap(skipping(0, 3))).toEqual(['You skipped stones down at the lake (3 throws).']);
    expect(lakeRecap(skipping(1, 1))).toEqual([
      'You skipped stones down at the lake (1 throw — best of the day: 1 skip).',
    ]);
    expect(lakeRecap(skipping(5, 2))).toEqual([
      'You skipped stones down at the lake (2 throws — best of the day: 5 skips).',
    ]);
  });

  it('sanitizes untrusted data', () => {
    expect(sanitizeLake(null)).toEqual(createLake());
    expect(sanitizeLake('junk')).toEqual(createLake());
    expect(sanitizeLake({})).toEqual(createLake());
    expect(sanitizeLake({ bestSkips: 4.9, stonesSkippedToday: -3 })).toEqual(skipping(4, 0));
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
    expect(morning.state.lake).toEqual(skipping(5, 0));
    expect(todayRecap(morning.state)).toEqual(['A quiet day. Those are good too.']);
  });
});

describe('paddling and fishing in the lake state', () => {
  it('counts each catch for today and for good, and never mutates', () => {
    const start = createLake();
    const one = recordCatch(start, 'trout');
    const two = recordCatch(one, 'trout');
    expect(two.fish.trout).toBe(2);
    expect(two.caughtToday.trout).toBe(2);
    expect(start.fish.trout).toBe(0);
    expect(recordPaddle(start).paddledToday).toBe(true);
    expect(start.paddledToday).toBe(false);
    expect(recordPaddle(recordPaddle(start))).toEqual(recordPaddle(start));
  });

  it('resets the day’s catches and paddle overnight, keeping the tally', () => {
    const day = recordPaddle(recordCatch(recordCatch(createLake(), 'perch'), 'sunfish'));
    const morning = overnightLake(day);
    expect(morning.fish).toEqual({ trout: 0, perch: 1, sunfish: 1 });
    expect(morning.caughtToday).toEqual(noFish());
    expect(morning.paddledToday).toBe(false);
  });

  it('recaps a paddle and a catch in warm words', () => {
    const lake = recordPaddle(
      recordCatch(recordCatch(recordCatch(createLake(), 'perch'), 'perch'), 'trout'),
    );
    expect(lakeRecap(lake)).toEqual([
      'You paddled the canoe across the cove, in no hurry at all.',
      'You caught a trout and two perch off the dock, and let them go.',
    ]);
    expect(lakeRecap(recordCatch(createLake(), 'sunfish'))).toEqual([
      'You caught a sunfish off the dock, and let it go.',
    ]);
  });

  it('repairs broken fish counts', () => {
    expect(sanitizeLake({ fish: { trout: -2, perch: 'lots', sunfish: 3.7 } }).fish).toEqual({
      trout: 0,
      perch: 0,
      sunfish: 3,
    });
    expect(sanitizeLake({ caughtToday: 'many', paddledToday: 'yes' })).toEqual(createLake());
  });
});
