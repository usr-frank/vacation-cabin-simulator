import { describe, expect, it } from 'vitest';
import { Bedtime } from './bedtime';

/** A hand-cranked clock: nothing runs until `flush()`. */
function manual() {
  const queue: (() => void)[] = [];
  return {
    schedule: (run: () => void) => void queue.push(run),
    flush: () => queue.splice(0).forEach((run) => run()),
  };
}

describe('bedtime', () => {
  it('fades out now and swaps the day only once the screen is dark', () => {
    const clock = manual();
    const bed = new Bedtime(clock.schedule);
    const log: string[] = [];
    expect(
      bed.sleep(
        () => log.push('dusk'),
        () => log.push('morning'),
      ),
    ).toBe(true);
    expect(log).toEqual(['dusk']);
    expect(bed.asleep).toBe(true);
    clock.flush();
    expect(log).toEqual(['dusk', 'morning']);
    expect(bed.asleep).toBe(false);
  });

  it('works the morning out from the state at the swap, keeping what happened in the fade', () => {
    const clock = manual();
    const bed = new Bedtime(clock.schedule);
    let fish = 0;
    let sleptWith = -1;
    bed.sleep(
      () => undefined,
      () => (sleptWith = fish),
    );
    fish++; // a catch lands while the screen goes dark
    clock.flush();
    expect(sleptWith).toBe(1);
  });

  it('never starts a second night while one is under way', () => {
    const clock = manual();
    const bed = new Bedtime(clock.schedule);
    let mornings = 0;
    expect(
      bed.sleep(
        () => undefined,
        () => mornings++,
      ),
    ).toBe(true);
    expect(
      bed.sleep(
        () => undefined,
        () => mornings++,
      ),
    ).toBe(false);
    clock.flush();
    expect(mornings).toBe(1);
    expect(
      bed.sleep(
        () => undefined,
        () => mornings++,
      ),
    ).toBe(true); // the next night is fine
    clock.flush();
    expect(mornings).toBe(2);
  });

  it('wakes up even if the morning throws, so the cabin is never stuck asleep', () => {
    const clock = manual();
    const bed = new Bedtime(clock.schedule);
    bed.sleep(
      () => undefined,
      () => {
        throw new Error('boom');
      },
    );
    expect(() => clock.flush()).toThrow('boom');
    expect(bed.asleep).toBe(false);
  });
});
