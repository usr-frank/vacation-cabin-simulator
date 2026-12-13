// One night's sleep at a time. "Sleep until morning" fades the screen to night, swaps
// the day while it is dark, then hands the cabin back. No DOM here (unit-tested).
//
// The morning is worked out from the state at that moment, not when the button was
// pressed: a fish caught or a stone thrown during the fade is kept, and a second tap
// on the bed during the fade can't start a second night.

export type Schedule = (run: () => void, ms: number) => unknown;

/** How long the screen stays dark before the new day is swapped in (ms). */
export const NIGHT_SWAP_MS = 900;

export class Bedtime {
  private sleeping = false;

  constructor(private readonly schedule: Schedule = (run, ms) => setTimeout(run, ms)) {}

  /** True from "Sleep until morning" until the new day has been swapped in. */
  get asleep(): boolean {
    return this.sleeping;
  }

  /**
   * Starts a night: `dusk` runs now (fade out, hold input), `morning` once the screen
   * is dark. Returns false, doing nothing, if a night is already under way.
   */
  sleep(dusk: () => void, morning: () => void, ms = NIGHT_SWAP_MS): boolean {
    if (this.sleeping) return false;
    this.sleeping = true;
    dusk();
    this.schedule(() => {
      try {
        morning();
      } finally {
        this.sleeping = false;
      }
    }, ms);
    return true;
  }
}
