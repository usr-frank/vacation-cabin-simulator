import { describe, expect, it } from 'vitest';
import { performChore, readCalendar, restUntilMorning } from './chores';
import {
  calendarPage,
  checklist,
  createInterior,
  DUST_PER_DAY,
  sanitizeInterior,
  START_DUST,
  STOVE_MAX_LOGS,
  stoveHeat,
  tendStove,
} from './interior';
import { createInitialState, type GameState } from './state';

const withWood = (firewood: number): GameState => ({
  ...createInitialState(),
  cabin: { condition: 35, firewood },
});

describe('woodstove', () => {
  it('lays a log, lights it, then stokes it up to full', () => {
    let stove = { logs: 0, lit: false };
    let wood = 5;
    const outcomes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = tendStove(stove, wood);
      stove = r.stove;
      wood = r.firewood;
      outcomes.push(r.outcome);
    }
    expect(outcomes).toEqual(['loaded', 'lit', 'stoked', 'stoked', 'roaring']);
    expect(stove).toEqual({ logs: STOVE_MAX_LOGS, lit: true });
    expect(wood).toBe(5 - STOVE_MAX_LOGS);
  });

  it('needs firewood from the woodpile', () => {
    expect(tendStove({ logs: 0, lit: false }, 0).outcome).toBe('no-wood');
    expect(tendStove({ logs: 1, lit: true }, 0).outcome).toBe('no-wood');
  });

  it('gets warmer with every log, and is cold when out', () => {
    expect(stoveHeat({ logs: 2, lit: false })).toBe(0);
    const heats = [1, 2, 3].map((logs) => stoveHeat({ logs, lit: true }));
    expect(heats[0]).toBeGreaterThan(0);
    expect(heats[1]).toBeGreaterThan(heats[0] ?? 0);
    expect(heats[2]).toBe(1);
  });

  it('records the fire on today’s checklist and tells the companion', () => {
    let state = withWood(2);
    state = performChore(state, 'tend-stove').state;
    const lit = performChore(state, 'tend-stove');
    expect(lit.effect).toBe('fire-lit');
    expect(lit.state.interior.today.lit).toBe(true);
    expect(lit.state.cabin.firewood).toBe(1);
    expect(performChore(withWood(0), 'tend-stove').message).toMatch(/woodpile/);
  });
});

describe('coffee and sweeping', () => {
  it('brews any number of cups, as a paper note', () => {
    const one = performChore(createInitialState(), 'brew-coffee');
    const two = performChore(one.state, 'brew-coffee');
    expect(one).toMatchObject({ paper: true, effect: 'coffee' });
    expect(two.state.interior.today.brewed).toBe(2);
    expect(two.message).not.toBe(one.message);
  });

  it('sweeps the dust away once; a tidy floor stays tidy', () => {
    const start = createInitialState();
    expect(start.interior.dust).toBe(START_DUST);
    const swept = performChore(start, 'sweep-floor');
    expect(swept.state.interior.dust).toBe(0);
    expect(swept.state.interior.today.swept).toBe(true);
    expect(swept.effect).toBe('swept');
    const again = performChore(swept.state, 'sweep-floor');
    expect(again.state).toBe(swept.state);
    expect(again.effect).toBeUndefined();
  });

  it('never mutates the state it is given', () => {
    const start = Object.freeze(createInitialState());
    expect(() => performChore(start, 'sweep-floor')).not.toThrow();
    expect(start.interior.dust).toBe(START_DUST);
  });
});

describe('days and the wall calendar', () => {
  it('a night’s rest starts a new day: fire out, a little dust, fresh chores', () => {
    let state = withWood(3);
    for (let i = 0; i < 3; i++) state = performChore(state, 'tend-stove').state;
    state = performChore(state, 'sweep-floor').state;
    state = performChore(state, 'brew-coffee').state;
    const morning = restUntilMorning(state);
    expect(morning.state.day).toBe(2);
    expect(morning.state.interior.stove).toEqual({ logs: 0, lit: false });
    expect(morning.state.interior.dust).toBeCloseTo(DUST_PER_DAY);
    expect(checklist(morning.state.interior.today).every((c) => !c.done)).toBe(true);
    expect(morning.message).toMatch(/day 2 of spring/);
    expect(morning.state.cabin.firewood).toBe(state.cabin.firewood);
  });

  it('dust settles up to a limit', () => {
    let state = createInitialState();
    for (let i = 0; i < 5; i++) state = restUntilMorning(state).state;
    expect(state.interior.dust).toBe(1);
  });

  it('tears off yesterday’s pages when read', () => {
    let state = createInitialState();
    expect(readCalendar(state).torn).toBe(0);
    state = restUntilMorning(restUntilMorning(state).state).state;
    expect(state.interior.calendarDay).toBe(1);
    const read = readCalendar(state);
    expect(read.torn).toBe(2);
    expect(read.state.interior.calendarDay).toBe(3);
    expect(readCalendar(read.state).torn).toBe(0);
  });

  it('pages through the seasons', () => {
    expect(calendarPage(1)).toMatchObject({ season: 'spring', dayOfSeason: 1, crossedOff: 0 });
    expect(calendarPage(28)).toMatchObject({ season: 'spring', dayOfSeason: 28 });
    expect(calendarPage(29)).toMatchObject({ season: 'summer', dayOfSeason: 1 });
    expect(calendarPage(113)).toMatchObject({ season: 'spring', dayOfSeason: 1 });
    expect(restUntilMorning({ ...createInitialState(), day: 28 }).message).toMatch(
      /Summer is here/,
    );
  });
});

describe('sanitizeInterior', () => {
  it('keeps a valid interior as it is', () => {
    const good = { ...createInterior(4), dust: 0.3, stove: { logs: 2, lit: true } };
    expect(sanitizeInterior(structuredClone(good), 4)).toEqual(good);
  });

  it('repairs missing or out-of-range fields', () => {
    expect(sanitizeInterior(undefined, 5)).toEqual(createInterior(5));
    expect(
      sanitizeInterior(
        { stove: { logs: 9, lit: 'yes' }, dust: -2, today: { brewed: -1 }, calendarDay: 40 },
        5,
      ),
    ).toEqual({
      stove: { logs: STOVE_MAX_LOGS, lit: false },
      dust: 0,
      today: { lit: false, brewed: 0, swept: false },
      calendarDay: 5,
    });
    expect(sanitizeInterior({ stove: { logs: 0, lit: true } }, 1).stove.lit).toBe(false);
  });
});
