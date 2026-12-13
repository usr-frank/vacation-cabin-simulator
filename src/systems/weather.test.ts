import { describe, expect, it } from 'vitest';
import { clearYardPatch, restUntilMorning, todayRecap } from './chores';
import { dayOfSeason, SEASON_LOOKS, snowDepth, WEATHER_LOOKS } from './seasonLook';
import { DAYS_PER_SEASON, SEASONS } from './season';
import { seasonSounds } from './seasonAmbience';
import { createInitialState } from './state';
import { weatherNote, weatherOn, type Weather } from './weather';
import { clearPatch, createYard, overnightYard, seedYard, YARD_PATCH_IDS } from './yard';

const days = Array.from({ length: DAYS_PER_SEASON * 4 * 3 }, (_, i) => i + 1);

describe('weather', () => {
  it('is deterministic: the same day is always the same weather', () => {
    for (const d of days) expect(weatherOn(d)).toEqual(weatherOn(d));
  });

  it('starts with a clear golden day one', () => {
    expect(weatherOn(1)).toMatchObject({ season: 'spring', sky: 'clear', starry: true });
  });

  it('never snows outside winter, nor rains in winter', () => {
    for (const d of days) {
      const w = weatherOn(d);
      if (w.season !== 'winter') expect(w.sky).not.toBe('snow');
      if (w.season === 'winter') expect(w.sky).not.toBe('rain');
    }
  });

  it('only shows stars under a clear sky, and has some of every kind over a year', () => {
    const seen = new Set<string>();
    for (const d of days) {
      const w = weatherOn(d);
      expect(w.starry).toBe(w.sky === 'clear');
      seen.add(`${w.season}:${w.sky}`);
    }
    expect(seen.has('winter:snow')).toBe(true);
    expect(seen.has('spring:rain')).toBe(true);
    expect(seen.has('autumn:clear')).toBe(true);
  });

  it('has warm, handwritten-feeling morning notes', () => {
    for (const d of days) {
      const note = weatherNote(weatherOn(d));
      expect(note.length).toBeGreaterThan(10);
      expect(note).toMatch(/[.]$/);
      expect(note).not.toMatch(/phone|screen|wifi|app\b/i);
    }
  });
});

describe('season looks', () => {
  it('are valid hex colours with sensible numbers', () => {
    const hex = /^#[0-9a-f]{6}$/i;
    for (const season of SEASONS) {
      const look = SEASON_LOOKS[season];
      for (const key of [
        'horizon',
        'zenith',
        'sun',
        'fill',
        'ground',
        'pines',
        'ferns',
        'litter',
        'lakeShallow',
        'lakeDeep',
      ] as const) {
        expect(look[key]).toMatch(hex);
      }
      expect(look.fogNear).toBeLessThan(look.fogFar);
      expect(look.sunIntensity).toBeGreaterThan(0);
    }
    expect(SEASON_LOOKS.winter.snowCover).toBe(1);
    expect(SEASON_LOOKS.autumn.leafFall).toBe(true);
    expect(WEATHER_LOOKS.clear.sunScale).toBe(1);
    expect(WEATHER_LOOKS.rain.rainGain).toBe(1);
  });
});

describe('the yard', () => {
  it('has nothing to do in spring or summer, and some in autumn and winter', () => {
    for (let d = 1; d <= DAYS_PER_SEASON * 2; d++) expect(seedYard(d).pending).toEqual([]);
    for (let d = DAYS_PER_SEASON * 2 + 1; d <= DAYS_PER_SEASON * 4; d++) {
      expect(seedYard(d).pending.length).toBeGreaterThan(0);
    }
  });

  it('clears one patch at a time, only in the right season', () => {
    const yard = { pending: ['porch-steps', 'woodpile'] as const, doneToday: 0 };
    const y = { pending: [...yard.pending], doneToday: 0 };
    const r = clearPatch(y, 'porch-steps', 'winter');
    expect(r.outcome).toBe('cleared');
    expect(r.yard).toEqual({ pending: ['woodpile'], doneToday: 1 });
    expect(y.pending).toEqual(['porch-steps', 'woodpile']); // pure
    expect(clearPatch(r.yard, 'porch-steps', 'winter').outcome).toBe('clean');
    expect(clearPatch(y, 'porch-steps', 'summer').outcome).toBe('not-now');
  });

  it('melts away in spring, gathers in winter after snow, and never exceeds six', () => {
    const lastWinter = DAYS_PER_SEASON * 4;
    const full = { pending: [...YARD_PATCH_IDS], doneToday: 2 };
    expect(overnightYard(full, lastWinter)).toEqual(createYard());
    let yard = createYard();
    for (let d = DAYS_PER_SEASON * 3 + 1; d < lastWinter; d++) {
      yard = overnightYard(yard, d);
      expect(yard.pending.length).toBeLessThanOrEqual(YARD_PATCH_IDS.length);
      expect(new Set(yard.pending).size).toBe(yard.pending.length);
      expect(yard.doneToday).toBe(0);
    }
    expect(yard.pending.length).toBeGreaterThan(0);
    expect(overnightYard(yard, 40)).toEqual(overnightYard(yard, 40)); // deterministic
  });
});

describe('seasonal chores in the saved state', () => {
  const winterDay = DAYS_PER_SEASON * 3 + 5;

  it('shovels snow, recaps it, and says no outside autumn and winter', () => {
    let state = { ...createInitialState(), day: winterDay };
    state = {
      ...state,
      grounds: { ...state.grounds, yard: { pending: ['front-path', 'dock-path'], doneToday: 0 } },
    };
    const r = clearYardPatch(state, 'front-path');
    expect(r.effect).toBe('yard');
    expect(r.state.grounds.yard).toEqual({ pending: ['dock-path'], doneToday: 1 });
    expect(todayRecap(r.state)).toContain('You shovelled a patch of snow.');
    expect(clearYardPatch(r.state, 'front-path').effect).toBeUndefined();
    expect(
      clearYardPatch({ ...createInitialState(), day: 3 }, 'front-path').effect,
    ).toBeUndefined();
    expect(state.grounds.yard.pending).toHaveLength(2); // pure
  });

  it('wakes to a weather note', () => {
    const morning = restUntilMorning(createInitialState());
    const w: Weather = weatherOn(2);
    expect(morning.message).toContain(weatherNote(w));
    expect(todayRecap(createInitialState())).toEqual(['A quiet day. Those are good too.']);
  });
});

describe('snow depth', () => {
  it('is bare outside winter, builds through winter, and never exceeds a full blanket', () => {
    const winterStart = DAYS_PER_SEASON * 3 + 1;
    expect(snowDepth(weatherOn(3), 3)).toBe(0);
    expect(snowDepth(weatherOn(DAYS_PER_SEASON * 2 + 4), DAYS_PER_SEASON * 2 + 4)).toBe(0);
    const first = snowDepth({ ...weatherOn(winterStart), sky: 'clear' }, winterStart);
    const last = snowDepth({ ...weatherOn(winterStart + 27), sky: 'clear' }, winterStart + 27);
    expect(first).toBeGreaterThan(0.5);
    expect(last).toBeGreaterThan(first);
    for (let d = winterStart; d < winterStart + DAYS_PER_SEASON; d++) {
      expect(snowDepth(weatherOn(d), d)).toBeLessThanOrEqual(1);
    }
    expect(dayOfSeason(1)).toBe(1);
    expect(dayOfSeason(DAYS_PER_SEASON + 1)).toBe(1);
    expect(dayOfSeason(DAYS_PER_SEASON)).toBe(DAYS_PER_SEASON);
  });
});

describe('seasonal sounds', () => {
  const clear = (season: Weather['season']): Weather => ({
    season,
    sky: 'clear',
    intensity: 0,
    windy: false,
    starry: true,
  });

  it('plays birds by day in the warm seasons, crickets on summer evenings, never both', () => {
    expect(seasonSounds(clear('spring'), false).birds).toBe(1);
    expect(seasonSounds(clear('winter'), false).birds).toBe(0);
    expect(seasonSounds(clear('summer'), true).birds).toBe(0);
    expect(seasonSounds(clear('summer'), true).crickets).toBe(1);
    expect(seasonSounds(clear('summer'), false).crickets).toBe(0);
    expect(seasonSounds(clear('autumn'), true).crickets).toBe(0);
  });

  it('is rainy and breezier when the weather says so', () => {
    const rain: Weather = { ...clear('spring'), sky: 'rain', intensity: 2, starry: false };
    expect(seasonSounds(rain, false).rain).toBe(1);
    expect(seasonSounds(rain, false).birds).toBeLessThan(0.5);
    expect(seasonSounds(clear('winter'), false).wind).toBeGreaterThan(
      seasonSounds(clear('spring'), false).wind,
    );
    for (const d of days) {
      const s = seasonSounds(weatherOn(d), d % 2 === 0);
      for (const v of [s.rain, s.birds, s.crickets]) expect(v).toBeGreaterThanOrEqual(0);
      for (const v of [s.rain, s.birds, s.crickets]) expect(v).toBeLessThanOrEqual(1);
      expect(s.wind).toBeGreaterThanOrEqual(1);
    }
  });
});
