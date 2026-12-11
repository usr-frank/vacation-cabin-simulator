// Short, warm lines the companion says when greeted. Pure data + a picker.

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

/** Alternates stop-specific and general lines, cycling deterministically. */
export function greetingLine(stop: NpcStopId, index: number): string {
  const local = AT_STOP[stop];
  const list = index % 2 === 0 ? local : GENERAL;
  return list[Math.floor(index / 2) % list.length] ?? GENERAL[0] ?? 'Hi!';
}
