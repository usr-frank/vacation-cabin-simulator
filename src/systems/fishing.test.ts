import { describe, expect, it } from 'vitest';
import {
  biteWait,
  catchMessage,
  FISH_KINDS,
  fishList,
  noFish,
  rollFish,
  sanitizeFish,
  totalFish,
} from './fishing';
import { SEASONS } from './season';
import { weatherOn } from './weather';

const clear = (season: (typeof SEASONS)[number]) => ({ ...weatherOn(1), season });

describe('fishing', () => {
  it('rolls only kinds the season allows, across the whole range', () => {
    for (const season of SEASONS) {
      const seen = new Set<string>();
      for (let i = 0; i < 100; i++) seen.add(rollFish(season, clear(season), i / 100));
      for (const k of seen) expect(FISH_KINDS as readonly string[]).toContain(k);
    }
    // Winter is trout and perch only; summer favours sunfish.
    const winter = new Set(
      Array.from({ length: 200 }, (_, i) => rollFish('winter', clear('winter'), i / 200)),
    );
    expect(winter.has('sunfish')).toBe(false);
    expect(winter.has('trout')).toBe(true);
    let sun = 0;
    for (let i = 0; i < 100; i++)
      if (rollFish('summer', clear('summer'), i / 100) === 'sunfish') sun++;
    expect(sun).toBeGreaterThan(40);
  });

  it('is deterministic and survives bad random numbers', () => {
    expect(rollFish('spring', clear('spring'), 0.3)).toBe(rollFish('spring', clear('spring'), 0.3));
    for (const r of [-1, 0, 0.999999999, 1, 5, Number.NaN]) {
      expect(FISH_KINDS as readonly string[]).toContain(rollFish('autumn', clear('autumn'), r));
    }
  });

  it('waits a few quiet seconds for a bite, never too long, never zero', () => {
    for (const r of [0, 0.5, 1, 2, -3]) {
      expect(biteWait(r)).toBeGreaterThanOrEqual(5);
      expect(biteWait(r)).toBeLessThanOrEqual(14);
    }
  });

  it('writes warm, short, screen-free catch notes', () => {
    for (const k of FISH_KINDS) {
      for (let n = 0; n < 4; n++) {
        const m = catchMessage(k, n);
        expect(m.length).toBeGreaterThan(20);
        expect(m).toMatch(/[.]$/);
        expect(m).not.toMatch(/phone|screen|score|fail/i);
      }
    }
  });

  it('lists catches in plain words and repairs counts', () => {
    expect(fishList(noFish())).toBe('');
    expect(fishList({ trout: 1, perch: 0, sunfish: 0 })).toBe('a trout');
    expect(fishList({ trout: 2, perch: 1, sunfish: 3 })).toBe(
      'two trout, a perch and three sunfish',
    );
    expect(totalFish({ trout: 2, perch: 1, sunfish: 3 })).toBe(6);
    expect(sanitizeFish(null)).toEqual(noFish());
    expect(sanitizeFish({ trout: 2.9, perch: -1 })).toEqual({ trout: 2, perch: 0, sunfish: 0 });
  });
});
