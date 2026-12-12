import { describe, expect, it } from 'vitest';
import { performChore, readCalendar, restUntilMorning } from './chores';
import {
  calendarPage,
  checklist,
  cookMeal,
  createInterior,
  dayRecap,
  freshDay,
  overnight,
  sipCoffee,
  sitRockingChair,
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
      today: freshDay(),
      calendarDay: 5,
    });
    expect(sanitizeInterior({ stove: { logs: 0, lit: true } }, 1).stove.lit).toBe(false);
  });
});

describe('eat, drink and unwind rituals', () => {
  const lit = { ...createInterior(1), stove: { logs: 2, lit: true } };

  it('the skillet only cooks on a lit stove', () => {
    expect(cookMeal(createInterior(1)).outcome).toBe('cold-stove');
    const r = cookMeal(lit);
    expect(r.outcome).toBe('cooked');
    expect(r.interior.today.ate).toBe(true);
    expect(cookMeal(r.interior).outcome).toBe('full');
  });

  it('cooking never uses up firewood or puts the fire out', () => {
    expect(cookMeal(lit).interior.stove).toEqual(lit.stove);
  });

  it('sipping needs today’s coffee, and counts once', () => {
    expect(sipCoffee(createInterior(1)).outcome).toBe('no-coffee');
    const brewed = { ...lit, today: { ...lit.today, brewed: 1 } };
    const r = sipCoffee(brewed);
    expect(r.outcome).toBe('sipped');
    expect(r.interior.today.sippedPorchCoffee).toBe(true);
    expect(sipCoffee(r.interior).outcome).toBe('savoured');
  });

  it('sitting in the rocking chair is remembered (and returns the same object after)', () => {
    const sat = sitRockingChair(lit);
    expect(sat.today.satRockingChair).toBe(true);
    expect(sitRockingChair(sat)).toBe(sat);
  });

  it('a new morning resets every ritual, with no penalty for skipped ones', () => {
    const busy = {
      ...lit,
      today: {
        ...freshDay(),
        lit: true,
        brewed: 2,
        ate: true,
        sippedPorchCoffee: true,
        satRockingChair: true,
      },
    };
    expect(overnight(busy).today).toEqual(freshDay());
    expect(overnight(createInterior(1)).today).toEqual(freshDay());
  });

  it('the bedtime recap only mentions what happened, warmly', () => {
    expect(dayRecap(freshDay())).toEqual(['A quiet day. Those are good too.']);
    const recap = dayRecap({
      ...freshDay(),
      lit: true,
      brewed: 2,
      ate: true,
      sippedPorchCoffee: true,
      satRockingChair: true,
    });
    expect(recap).toHaveLength(5);
    expect(recap.join(' ')).toMatch(/pour-overs/);
    expect(recap.join(' ')).not.toMatch(/\b(forgot|missed|failed|hungry|tired|should)\b/i);
  });

  it('rituals never mutate their input', () => {
    const frozen = Object.freeze({ ...lit, today: Object.freeze({ ...lit.today, brewed: 1 }) });
    expect(() => cookMeal(frozen)).not.toThrow();
    expect(() => sipCoffee(frozen)).not.toThrow();
    expect(() => sitRockingChair(frozen)).not.toThrow();
  });
});

describe('skillet, porch coffee and the rocking chair as chores', () => {
  const litWith = (brewed: number): GameState => {
    let state = withWood(3);
    state = performChore(state, 'tend-stove').state;
    state = performChore(state, 'tend-stove').state;
    for (let i = 0; i < brewed; i++) state = performChore(state, 'brew-coffee').state;
    return state;
  };

  it('cooks on a lit stove, with a gentle hint when it is cold', () => {
    const cold = performChore(createInitialState(), 'cook-meal');
    expect(cold.effect).toBeUndefined();
    expect(cold.message).toMatch(/Light the woodstove/);
    const meal = performChore(litWith(0), 'cook-meal');
    expect(meal.effect).toBe('meal');
    expect(meal.paper).toBe(true);
    expect(meal.state.interior.today.ate).toBe(true);
    expect(meal.state.cabin.firewood).toBe(litWith(0).cabin.firewood);
    expect(performChore(meal.state, 'cook-meal').effect).toBeUndefined();
  });

  it('sips only once something is brewed', () => {
    const none = performChore(createInitialState(), 'sip-coffee');
    expect(none.message).toMatch(/Brew a pour-over/);
    const sip = performChore(litWith(1), 'sip-coffee');
    expect(sip.effect).toBe('sip');
    expect(sip.state.interior.today.sippedPorchCoffee).toBe(true);
    const again = performChore(sip.state, 'sip-coffee');
    expect(again.effect).toBeUndefined();
    expect(again.state).toBe(sip.state);
  });

  it('sitting in the rocker is always welcome', () => {
    const sat = performChore(createInitialState(), 'sit-rocker');
    expect(sat.effect).toBe('rocking');
    expect(sat.state.interior.today.satRockingChair).toBe(true);
    expect(performChore(sat.state, 'sit-rocker').state).toBe(sat.state);
  });

  it('bedtime recaps the day that was, then starts fresh', () => {
    let state = litWith(2);
    for (const c of ['cook-meal', 'sip-coffee', 'sit-rocker', 'sweep-floor'] as const)
      state = performChore(state, c).state;
    const night = restUntilMorning(state);
    expect(night.recap).toHaveLength(6);
    expect(night.state.interior.today).toEqual(freshDay());
    expect(restUntilMorning(createInitialState()).recap).toEqual([
      'A quiet day. Those are good too.',
    ]);
  });
});
