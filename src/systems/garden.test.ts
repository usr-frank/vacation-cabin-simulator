import { describe, expect, it } from 'vitest';
import { performChore, restUntilMorning, todayRecap } from './chores';
import {
  createGarden,
  GARDEN_READY,
  gardenRecap,
  overnightGarden,
  sanitizeGarden,
  tendGarden,
} from './garden';
import { createInitialState } from './state';

describe('the herb garden', () => {
  it('waters once a day, grows a stage overnight, and snips when bushy', () => {
    const fresh = createGarden();
    expect(fresh).toEqual({ stage: 1, wateredToday: false, snippedToday: 0, cuttings: 0 });

    const watered = tendGarden(fresh);
    expect(watered.outcome).toBe('watered');
    expect(watered.garden.wateredToday).toBe(true);
    expect(tendGarden(watered.garden).outcome).toBe('moist'); // once a day is plenty
    expect(fresh.wateredToday).toBe(false); // pure: the input is untouched

    const grown = overnightGarden(watered.garden);
    expect(grown).toEqual({ stage: 2, wateredToday: false, snippedToday: 0, cuttings: 0 });

    // Two more watered nights and the box is bushy.
    const garden = overnightGarden(tendGarden(grown).garden);
    expect(garden.stage).toBe(GARDEN_READY);
    const dry = overnightGarden(garden);
    expect(dry.stage).toBe(GARDEN_READY); // bushy stays bushy, even unwatered

    const snipped = tendGarden(dry);
    expect(snipped.outcome).toBe('snipped');
    expect(snipped.garden).toEqual({
      stage: 1, // grows back
      wateredToday: false,
      snippedToday: 1,
      cuttings: 1,
    });
  });

  it('tends through the chore, and shows up in the bedtime recap', () => {
    const state = { ...createInitialState(), garden: createGarden() };
    const r = performChore(state, 'tend-garden');
    expect(r.effect).toBe('garden');
    expect(r.state.garden.wateredToday).toBe(true);
    expect(todayRecap(r.state)).toContain('You watered the herb box.');

    const morning = restUntilMorning(r.state);
    expect(morning.state.garden.stage).toBe(2);
    expect(morning.recap).toContain('You watered the herb box.');
  });

  it('mentions the day’s cuttings in the recap', () => {
    const bushy = { stage: GARDEN_READY, wateredToday: false, snippedToday: 0, cuttings: 4 };
    const r = performChore({ ...createInitialState(), garden: bushy }, 'tend-garden');
    expect(r.paper).toBe(true);
    expect(gardenRecap(r.state.garden)).toEqual([
      'You snipped a bunch of herbs for the shelf jars.',
    ]);
    expect(gardenRecap(createGarden())).toEqual([]);
  });

  it('repairs untrusted gardens', () => {
    expect(sanitizeGarden({ stage: 9, wateredToday: 'yes', snippedToday: -2 })).toEqual({
      stage: GARDEN_READY,
      wateredToday: false,
      snippedToday: 0,
      cuttings: 0,
    });
    expect(sanitizeGarden('fern')).toEqual(createGarden());
    expect(sanitizeGarden({ stage: 2.7, cuttings: 3 })).toEqual({
      stage: 2,
      wateredToday: false,
      snippedToday: 0,
      cuttings: 3,
    });
  });
});
