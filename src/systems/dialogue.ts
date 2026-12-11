// Short, warm lines the companion says when greeted or when something cozy happens.
// Pure data + pickers.

import type { ChoreEffect } from './chores';
import type { NpcStopId } from './companion';

const GENERAL: readonly string[] = [
  'Hey, you! Lovely evening for it.',
  'The light through these pines never gets old.',
  'I put the kettle on earlier. Help yourself.',
  'Listen to that wind in the trees. So calm.',
  'Good to see you out and about.',
];

const AT_STOP: Record<NpcStopId, readonly string[]> = {
  porch_view: [
    'Best seat in the clearing, right here on the porch.',
    'I could watch the sun go down from this porch all day.',
  ],
  stove_warmup: ['Pull up a spot by the stove. It’s lovely.', 'My toes are finally thawing out.'],
  admire_interior: [
    'This little cabin has such good bones.',
    'Look at the light through that gable window.',
  ],
  woodpile_check: [
    'Just checking the woodpile. We’ll want more before the cold.',
    'A few more logs and we’re set for the week.',
  ],
  clearing_stroll: [
    'Stretching my legs. The grass smells amazing.',
    'Taking the long way round. No rush out here.',
  ],
  pine_edge: [
    'The pines are so tall up close. Smell that?',
    'I think I heard an owl out there earlier.',
  ],
};

/** By a cold stove, the companion gently suggests a fire instead. */
const COLD_STOVE: readonly string[] = [
  'Chilly in here. Shall we light the stove?',
  'The stove could use a fire, if there’s wood stacked.',
];

const REACTIONS: Record<ChoreEffect | 'warm-arrival', readonly string[]> = {
  'fire-lit': [
    'Ooh, a fire! Come warm your hands.',
    'That crackle is the best sound in the world.',
    'Now it really feels like the cabin.',
  ],
  stoked: ['Another log? You spoil this stove.', 'Toasty. Just right.'],
  coffee: [
    'Is that coffee I smell? You’re a gem.',
    'Pour one for me too?',
    'Slow pour-over. Nothing better.',
  ],
  swept: ['Look at those floorboards shine!', 'Tidy cabin, tidy mind.'],
  'warm-arrival': [
    'Ahh, that’s the stuff. So warm in here.',
    'I could curl up by this fire all day.',
  ],
};

export type ReactionReason = keyof typeof REACTIONS;

/** A warm reaction to something the player just did (or to a lit stove). */
export function reactionLine(reason: ReactionReason, index: number): string {
  const list = REACTIONS[reason];
  return list[index % list.length] ?? 'Lovely.';
}

/** Alternates stop-specific and general lines, cycling deterministically. */
export function greetingLine(stop: NpcStopId, index: number, fireLit = false): string {
  const local = stop === 'stove_warmup' && !fireLit ? COLD_STOVE : AT_STOP[stop];
  const list = index % 2 === 0 ? local : GENERAL;
  return list[Math.floor(index / 2) % list.length] ?? GENERAL[0] ?? 'Hi!';
}
