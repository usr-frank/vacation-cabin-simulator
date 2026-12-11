import type { GameState } from './state';

export type ChoreId = 'stack-firewood';

export interface ChoreResult {
  state: GameState;
  message: string;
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
  }
}
