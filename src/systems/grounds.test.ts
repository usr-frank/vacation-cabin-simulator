import { describe, expect, it } from 'vitest';
import { performChore, restUntilMorning, todayRecap } from './chores';
import {
  createGrounds,
  FIREPIT_LOGS,
  groundsRecap,
  lightFirepit,
  sanitizeGrounds,
} from './grounds';
import { createInitialState } from './state';

describe('the lakeside firepit', () => {
  it('takes two logs to light, and none while it already burns', () => {
    const cold = createGrounds();
    expect(lightFirepit(cold, 1, false)).toEqual({
      grounds: cold,
      firewood: 1,
      outcome: 'no-wood',
    });
    const lit = lightFirepit(cold, 5, false);
    expect(lit.outcome).toBe('lit');
    expect(lit.firewood).toBe(5 - FIREPIT_LOGS);
    expect(lit.grounds).toEqual({
      ...createGrounds(),
      firepit: { lit: true },
      campfireToday: true,
    });
    expect(lightFirepit(lit.grounds, 3, true)).toEqual({
      grounds: lit.grounds,
      firewood: 3,
      outcome: 'burning',
    });
    expect(cold).toEqual(createGrounds()); // pure: the input is untouched
  });

  it('makes a twilight campfire after supper', () => {
    expect(lightFirepit(createGrounds(), 2, true).outcome).toBe('lit-at-dusk');
  });

  it('shows up in the bedtime recap, and burns down overnight', () => {
    let state = { ...createInitialState(), cabin: { condition: 35, firewood: 4 } };
    expect(todayRecap(state)).toEqual(['A quiet day. Those are good too.']);
    state = performChore(state, 'light-firepit').state;
    expect(todayRecap(state)).toEqual(groundsRecap(state.grounds));
    const morning = restUntilMorning(state);
    expect(morning.recap).toContain('You sat by a crackling campfire down by the lake.');
    expect(morning.state.grounds).toEqual(createGrounds());
  });

  it('repairs untrusted grounds', () => {
    expect(sanitizeGrounds({ firepit: { lit: true }, campfireToday: true })).toEqual({
      firepit: { lit: true },
      campfireToday: true,
      yard: { pending: [], doneToday: 0 },
    });
    expect(sanitizeGrounds('nope')).toEqual(createGrounds());
    expect(sanitizeGrounds({ firepit: { lit: 'yes' } })).toEqual(createGrounds());
  });
});
