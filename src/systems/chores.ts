// Tap → chore: pure reducers over the saved state, with short, friendly copy.

import {
  brewCoffee,
  calendarPage,
  markLit,
  overnight,
  sweep,
  tearCalendar,
  tendStove,
  type InteriorState,
  type StoveOutcome,
} from './interior';
import type { GameState } from './state';

export type ChoreId = 'stack-firewood' | 'tend-stove' | 'brew-coffee' | 'sweep-floor';

/** Something the rest of the cabin (the companion, sounds) may react to. */
export type ChoreEffect = 'fire-lit' | 'stoked' | 'coffee' | 'swept';

export interface ChoreResult {
  state: GameState;
  message: string;
  /** Show the message as a little handwritten paper note rather than a plain toast. */
  paper?: boolean;
  effect?: ChoreEffect;
}

const STOVE_COPY: Record<StoveOutcome, (firewood: number, lit: boolean) => string> = {
  loaded: () => 'You lay a log and some kindling in the stove. Tap again to light it.',
  lit: () => 'You strike a match. The kindling catches and the stove starts to crackle.',
  stoked: (wood) => `You stoke the fire. Firewood left: ${wood}`,
  roaring: () => 'The stove is full and roaring. Nice and warm in here.',
  'no-wood': (_wood, lit) =>
    lit
      ? 'The fire is going. Stack more firewood at the woodpile to stoke it.'
      : 'The stove is cold. Stack some firewood at the woodpile first.',
};

const COFFEE_COPY: readonly string[] = [
  'You grind the beans, bloom the grounds and pour slow circles. A fresh mug of coffee.',
  'Another pour-over. Steam curls off the mug.',
  'One more cup. It is that kind of day.',
];

function withInterior(state: GameState, interior: InteriorState): GameState {
  return { ...state, interior };
}

/** Pure reducer: returns a new state, never mutates the input. */
export function performChore(state: GameState, chore: ChoreId): ChoreResult {
  switch (chore) {
    case 'stack-firewood': {
      const firewood = state.cabin.firewood + 1;
      return {
        state: { ...state, cabin: { ...state.cabin, firewood } },
        message: `You stack a log. Firewood: ${firewood}`,
      };
    }
    case 'tend-stove': {
      const r = tendStove(state.interior.stove, state.cabin.firewood);
      let interior: InteriorState = { ...state.interior, stove: r.stove };
      if (r.outcome === 'lit') interior = markLit(interior);
      const result: ChoreResult = {
        state: {
          ...withInterior(state, interior),
          cabin: { ...state.cabin, firewood: r.firewood },
        },
        message: STOVE_COPY[r.outcome](r.firewood, state.interior.stove.lit),
      };
      if (r.outcome === 'lit') result.effect = 'fire-lit';
      if (r.outcome === 'stoked') result.effect = 'stoked';
      return result;
    }
    case 'brew-coffee': {
      const interior = brewCoffee(state.interior);
      const n = interior.today.brewed;
      return {
        state: withInterior(state, interior),
        message: COFFEE_COPY[Math.min(n, COFFEE_COPY.length) - 1] ?? 'Fresh coffee.',
        paper: true,
        effect: 'coffee',
      };
    }
    case 'sweep-floor': {
      const r = sweep(state.interior);
      if (r.outcome === 'tidy')
        return { state, message: 'The floor is already swept. Tidy as can be.' };
      return {
        state: withInterior(state, r.interior),
        message: 'You sweep the pine needles out the door. The floorboards glow.',
        effect: 'swept',
      };
    }
  }
}

/** Turn in for the night: the fire burns down, dust settles, and a new day begins. */
export function restUntilMorning(state: GameState): ChoreResult {
  const day = state.day + 1;
  const page = calendarPage(day);
  const season = page.dayOfSeason === 1 ? ` ${capitalize(page.season)} is here.` : '';
  return {
    state: { ...state, day, interior: overnight(state.interior) },
    message: `You sleep soundly. Good morning: day ${page.dayOfSeason} of ${page.season}.${season}`,
    paper: true,
  };
}

/** Reading the wall calendar tears off the pages for the days gone by. */
export function readCalendar(state: GameState): { state: GameState; torn: number } {
  const r = tearCalendar(state.interior, state.day);
  return { state: r.torn ? withInterior(state, r.interior) : state, torn: r.torn };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
