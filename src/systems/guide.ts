// The first-day guide: gentle paper nudges, one at a time, and the Welcome Binder.
// Pure, serializable rules (no Three.js, no DOM). Steps complete themselves from what
// the player has actually done, so the guide never nags about something already done.

/** First-day nudges, in the order they are offered. */
export const GUIDE_STEPS = ['firewood', 'inside', 'hearth'] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];
/** Everything that can be marked seen: the nudges, and the binder's first opening. */
export type GuideMark = GuideStep | 'binder';
const MARKS: readonly GuideMark[] = [...GUIDE_STEPS, 'binder'];

export interface GuideState {
  /** "No thanks, I'll wander": no more nudges, ever (the binder stays in ☰). */
  dismissed: boolean;
  /** Steps done (and whether the binder has been opened), in the order they happened. */
  seenSteps: GuideMark[];
}

/** What the guide can see of the game, beyond the save. */
export interface GuideFacts {
  firewood: number;
  stoveLogs: number;
  litToday: boolean;
  /** The player is inside the cabin right now. */
  inside: boolean;
}

export function createGuide(): GuideState {
  return { dismissed: false, seenSteps: [] };
}

export function hasSeen(guide: GuideState, mark: GuideMark): boolean {
  return guide.seenSteps.includes(mark);
}

/** Adds a mark (once). Returns the same object when nothing changes. */
export function markSeen(guide: GuideState, mark: GuideMark): GuideState {
  return hasSeen(guide, mark) ? guide : { ...guide, seenSteps: [...guide.seenSteps, mark] };
}

export function dismissGuide(guide: GuideState): GuideState {
  return guide.dismissed ? guide : { ...guide, dismissed: true };
}

/**
 * Marks every step the player has done (in order: a later step implies the earlier
 * ones). Returns the same object when nothing changes, so callers can skip saving.
 */
export function guideProgress(guide: GuideState, facts: GuideFacts): GuideState {
  const hearth = facts.litToday || hasSeen(guide, 'binder');
  const inside = facts.inside || hearth;
  const firewood = facts.firewood > 0 || facts.stoveLogs > 0 || inside;
  let next = guide;
  if (firewood) next = markSeen(next, 'firewood');
  if (inside && hasSeen(next, 'firewood')) next = markSeen(next, 'inside');
  if (hearth && hasSeen(next, 'inside')) next = markSeen(next, 'hearth');
  return next;
}

/** The one nudge to show now, if any. */
export function currentNudge(guide: GuideState): GuideStep | undefined {
  if (guide.dismissed) return undefined;
  return GUIDE_STEPS.find((s) => !hasSeen(guide, s));
}

/** Handwritten-feeling copy for each nudge. */
export const NUDGE_COPY: Record<GuideStep, string> = {
  firewood: 'Stack a few logs at the woodpile by the porch. The stove will thank you.',
  inside: 'The front door opens as you walk up. Come on in.',
  hearth: 'Light the woodstove, or flip through the welcome binder on the counter.',
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Repairs a guide from disk: unknown or repeated marks are dropped. */
export function sanitizeGuide(raw: unknown): GuideState {
  if (!isObject(raw)) return createGuide();
  const seen = Array.isArray(raw['seenSteps']) ? raw['seenSteps'] : [];
  const seenSteps: GuideMark[] = [];
  for (const s of seen) {
    const mark = MARKS.find((m) => m === s);
    if (mark && !seenSteps.includes(mark)) seenSteps.push(mark);
  }
  return { dismissed: raw['dismissed'] === true, seenSteps };
}

// --- The Welcome Binder ----------------------------------------------------------

export interface BinderPage {
  title: string;
  /** A line or two to read first. */
  intro: string;
  /** Short, scannable notes: [what, how]. */
  notes: readonly (readonly [string, string])[];
}

/** The binder on the counter, written by whoever looked after the cabin before you. */
export const BINDER_PAGES: readonly BinderPage[] = [
  {
    title: 'Getting around',
    intro: 'Welcome! Here is how to find your feet.',
    notes: [
      ['Walk', 'Touch and drag on the left side. A little thumb-pad follows your finger.'],
      ['Look around', 'Drag on the right side.'],
      ['Use things', 'Walk up close and tap. Whatever is in reach glows softly.'],
      ['With a keyboard', 'WASD or the arrow keys to walk, drag to look, click to use.'],
    ],
  },
  {
    title: 'Around the clearing',
    intro: 'Everything you need is a short stroll away.',
    notes: [
      ['Woodpile', 'Beside the porch. Each tap stacks a log for the stove.'],
      ['Your companion', 'They wander as they please. Walk up or tap them to say hello.'],
      ['The door', 'It swings open as you walk up the porch. Step through to come in.'],
      ['Rocking chair', 'On the porch. Tap to sit a while; move or tap Stand up to get up.'],
    ],
  },
  {
    title: 'Inside the cabin',
    intro: 'A few small things make the place feel like home.',
    notes: [
      ['Woodstove', 'Tap to lay a log, light it and stoke it. Then cook supper in the skillet.'],
      ['Pour-over', 'Brew a mug, then sip it slowly on the porch or by the stove.'],
      ['Lamps & radio', 'Light a lamp as evening falls. Turn the radio dial for music.'],
      ['Broom', 'Sweep the pine needles back out the door.'],
      ['Calendar & bed', 'Today’s page on the wall. Sleep when you are ready for tomorrow.'],
    ],
  },
  {
    title: 'Take your time',
    intro: 'There are no clocks here.',
    notes: [
      ['Days', 'A day only ends when you choose to sleep.'],
      ['No rush', 'Nothing spoils and nothing is late. Skip whatever you like.'],
      ['Your place', 'The cabin remembers everything you do, as you go.'],
      ['This binder', 'It lives in the ☰ menu too, whenever you need it.'],
    ],
  },
];

/** Signed at the bottom of the last page. */
export const BINDER_SIGNOFF = 'Welcome home.';
