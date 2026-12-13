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
  'No signal out here, which suits me just fine.',
  'My phone gave up hours ago. Best thing that’s happened all week.',
  'There’s coffee on the stove if you want a mug.',
  'I stacked a few more logs by the door, just in case.',
  'Nothing on the agenda but a quiet evening.',
  'Smell that? Woodsmoke and cold pine.',
  'The air’s got that first-hint-of-autumn crispness tonight.',
  'No bars, no buzzing, just crickets. I’ll take it.',
  'I could sit here and watch the chimney smoke curl all night.',
  'A blanket, a mug and a good chair. What more is there?',
  'The stars come out properly out here. No glow but ours.',
  'Somewhere, an inbox is filling up. Somewhere else, I don’t care.',
  'Slow mornings and long evenings. That’s the whole plan.',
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
  firepit_warmth: [
    'A campfire here tonight would be perfect.',
    'Log benches and a lake view. Someone knew what they were doing.',
  ],
  dock_view: [
    'Look at the mist on the water. So still.',
    'I could sit on this dock until the stars come out.',
  ],
  pine_edge: [
    'The pines are so tall up close. Smell that?',
    'I think I heard an owl out there earlier.',
  ],
};

/** Once evening has settled in and the lamps are still dark, a gentle suggestion. */
const DUSK: readonly string[] = [
  'It’s getting dusky. Shall we light the lamps?',
  'Evening already. A lamp would be lovely about now.',
];

/** First light, still misty: the companion's morning lines. */
const DAWN: readonly string[] = [
  'Look at that light on the water. Worth waking up for.',
  'Mist on the lake already. Coffee, then the dock?',
  'The whole cove is rose and gold. Don’t rush it.',
];

/** By the firepit while it burns. */
const AT_CAMPFIRE: readonly string[] = [
  'Pull up a log. The fire’s just right.',
  'Watch the sparks drift out over the lake.',
  'Campfire, lake, mountains. I’m not going home.',
];

/** By a cold stove, the companion gently suggests a fire instead. */
const COLD_STOVE: readonly string[] = [
  'Chilly in here. Shall we light the stove?',
  'The stove could use a fire, if there’s wood stacked.',
];

/** Stone-skipping banter down at the lake (not chore effects — thrown-stone outcomes). */
export type StoneReaction = 'stone-plunk' | 'stone-skip' | 'stone-best';
/** Reactions to the water: the canoe, the bobber, a catch. */
export type WaterReaction = 'paddle' | 'cast' | 'catch';

const REACTIONS: Record<
  ChoreEffect | 'warm-arrival' | StoneReaction | WaterReaction,
  readonly string[]
> = {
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
  meal: [
    'Something smells wonderful. Is there enough for two?',
    'Cast iron and a woodstove. That’s proper cooking.',
    'Crispy potatoes! You know the way to my heart.',
  ],
  sip: ['That looks like a good mug. Take your time.', 'Coffee and quiet. My favourite pair.'],
  lamp: [
    'Lamplight! Everything looks softer already.',
    'That little flame makes it feel like evening.',
  ],
  radio: [
    'Ooh, turn it up a little. I love this one.',
    'Music in the cabin. Now that’s cozy.',
    'Is that the weather? Sounds like a lovely night.',
  ],
  rocking: [
    'Rock away. The pines aren’t going anywhere.',
    'That old chair suits you.',
    'Listen to it creak. Sounds like it’s happy to see you.',
  ],
  campfire: [
    'A campfire! I’ll find us a couple of sticks for marshmallows.',
    'Oh, listen to it pop. Best seat by the lake.',
    'Look at the glow on the water. Perfect.',
  ],
  yard: [
    'Nice work. The path looks lovely.',
    'Look at you, out in the weather. I’ll put the kettle on.',
    'Tidy yard, tidy mind.',
  ],
  garden: [
    'Fresh herbs for supper — now we’re living.',
    'That little planter is doing wonders.',
    'Thyme and sage. It smells like a kitchen garden should.',
  ],
  'warm-arrival': [
    'Ahh, that’s the stuff. So warm in here.',
    'I could curl up by this fire all day.',
  ],
  paddle: [
    'Off you go! Mind the herons.',
    'That canoe looks right on the water. Take your time.',
    'I’ll wave from the dock.',
  ],
  cast: ['Good cast. Now the best part: waiting.', 'Bobber’s out. Nothing to do but breathe.'],
  catch: [
    'Ha! Look at that one. Let it go gently.',
    'A fine fish. The lake is generous today.',
    'Back in you go, friend.',
  ],
  'stone-plunk': [
    'Nearly! These stones are fussy.',
    'Flatter and quicker — like you’re shooing it along the water.',
    'A good honest plunk. The lake appreciates the effort.',
  ],
  'stone-skip': [
    'Ooh, that one went! Did you see it dance?',
    'Nice flick of the wrist.',
    'Plip, plip… that’s a proper throw.',
  ],
  'stone-best': [
    'A personal best! The loons are applauding, I’m sure of it.',
    'Look at it go — that’s the one to beat.',
    'Somewhere a fishing osprey just got jealous.',
  ],
};

export type ReactionReason = keyof typeof REACTIONS;

/** A warm reaction to something the player just did (or to a lit stove). */
export function reactionLine(reason: ReactionReason, index: number): string {
  const list = REACTIONS[reason];
  return list[index % list.length] ?? 'Lovely.';
}

/**
 * Alternates stop-specific and general lines, cycling deterministically. At dusk with
 * every lamp still dark, the general line becomes a gentle suggestion to light one.
 */
export function greetingLine(
  stop: NpcStopId,
  index: number,
  fireLit = false,
  lampsWanted = false,
  campfireLit = false,
  dawn = false,
): string {
  if (dawn && index % 2 === 1) return DAWN[Math.floor(index / 2) % DAWN.length] ?? 'Hi!';
  if (lampsWanted && index % 2 === 1) return DUSK[Math.floor(index / 2) % DUSK.length] ?? 'Hi!';
  const local =
    stop === 'stove_warmup' && !fireLit
      ? COLD_STOVE
      : stop === 'firepit_warmth' && campfireLit
        ? AT_CAMPFIRE
        : AT_STOP[stop];
  const list = index % 2 === 0 ? local : GENERAL;
  return list[Math.floor(index / 2) % list.length] ?? GENERAL[0] ?? 'Hi!';
}
