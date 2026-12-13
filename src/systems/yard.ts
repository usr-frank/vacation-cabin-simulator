// Yard work: autumn leaf piles and winter snow mounds at a few spots round the clearing.
// Clearing them is a small, optional ritual; ignored piles never cost anything.
// Pure and serializable: no Three.js, no DOM.

import { seasonOf, type Season } from './season';
import { hashDay, weatherOn } from './weather';

export const YARD_PATCH_IDS = [
  'porch-steps',
  'front-path',
  'woodpile',
  'firepit',
  'dock-path',
  'shed-door',
] as const;

export type YardPatchId = (typeof YARD_PATCH_IDS)[number];

export const MAX_PATCHES = YARD_PATCH_IDS.length;

export interface YardState {
  /** Patches with leaves or snow still on them. */
  pending: YardPatchId[];
  /** Patches cleared today (for the bedtime recap). */
  doneToday: number;
}

export function createYard(): YardState {
  return { pending: [], doneToday: 0 };
}

const isPatchId = (v: unknown): v is YardPatchId =>
  typeof v === 'string' && (YARD_PATCH_IDS as readonly string[]).includes(v);

/** Which chore a season asks for, if any. */
export type YardKind = 'rake' | 'shovel';

export function yardKind(season: Season): YardKind | null {
  return season === 'autumn' ? 'rake' : season === 'winter' ? 'shovel' : null;
}

/** Picks `count` more patches (not already pending), deterministically from the day. */
function addPatches(pending: readonly YardPatchId[], count: number, day: number): YardPatchId[] {
  const next = [...pending];
  for (let i = 0; i < count && next.length < MAX_PATCHES; i++) {
    const free = YARD_PATCH_IDS.filter((id) => !next.includes(id));
    const pick = free[hashDay(day, 10 + i) % free.length];
    if (pick) next.push(pick);
  }
  return next;
}

/** A save opened mid-autumn or mid-winter starts with a few piles; other seasons, none. */
export function seedYard(day: number): YardState {
  if (yardKind(seasonOf(day)) === null) return createYard();
  return { pending: addPatches([], 1 + (hashDay(day, 9) % 3), day), doneToday: 0 };
}

/**
 * Overnight: spring and summer melt or blow the piles away; in autumn and winter the
 * day that just ended may leave one or two more. `endedDay` is the day just lived.
 */
export function overnightYard(yard: YardState, endedDay: number): YardState {
  const morning = seasonOf(endedDay + 1);
  if (yardKind(morning) === null) return createYard();
  const w = weatherOn(endedDay);
  let more = 0;
  if (morning === 'winter' && w.sky === 'snow') more = w.intensity === 2 ? 2 : 1;
  if (morning === 'autumn' && (w.windy || w.sky === 'overcast')) more = w.windy ? 2 : 1;
  return { pending: addPatches(yard.pending, more, endedDay + 1), doneToday: 0 };
}

export type YardOutcome = 'cleared' | 'clean' | 'not-now';

/** Clears one patch. 'not-now' is the wrong season for any yard work. */
export function clearPatch(
  yard: YardState,
  id: YardPatchId,
  season: Season,
): { yard: YardState; outcome: YardOutcome } {
  if (yardKind(season) === null) return { yard, outcome: 'not-now' };
  if (!yard.pending.includes(id)) return { yard, outcome: 'clean' };
  return {
    yard: { pending: yard.pending.filter((p) => p !== id), doneToday: yard.doneToday + 1 },
    outcome: 'cleared',
  };
}

const CLEARED_COPY: Record<YardKind, readonly string[]> = {
  rake: [
    'You rake the leaves into a tidy heap. The ground smells of earth and woodsmoke.',
    'Rake, scrape, rake. The leaves pile up rust and gold.',
    'A few long strokes and the leaves are gathered. Satisfying work.',
  ],
  shovel: [
    'You shovel the snow aside. The cold bites a little, and it feels good.',
    'Scrape and heave. The snow banks up neatly beside you.',
    'You clear a path through the snow. Your breath hangs in the air.',
  ],
};

const CLEAN_COPY: Record<YardKind, string> = {
  rake: 'This spot is already tidy. The leaves can wait elsewhere.',
  shovel: 'This spot is already clear. Nothing to shovel here.',
};

export function yardMessage(kind: YardKind, outcome: 'cleared' | 'clean', day: number): string {
  if (outcome === 'clean') return CLEAN_COPY[kind];
  const lines = CLEARED_COPY[kind];
  return lines[hashDay(day, 40) % lines.length] ?? '';
}

/** Bedtime recap lines for yard work (empty on a day without any). */
export function yardRecap(yard: YardState, season: Season): string[] {
  const kind = yardKind(season);
  if (kind === null || yard.doneToday === 0) return [];
  if (kind === 'rake') {
    return [
      yard.doneToday === 1
        ? 'You raked a pile of leaves.'
        : `You raked ${yard.doneToday} piles of leaves.`,
    ];
  }
  return [
    yard.doneToday === 1
      ? 'You shovelled a patch of snow.'
      : `You shovelled ${yard.doneToday} patches of snow.`,
  ];
}

/** Repairs yard state from an untrusted save. */
export function sanitizeYard(raw: unknown): YardState {
  if (typeof raw !== 'object' || raw === null) return createYard();
  const r = raw as Record<string, unknown>;
  const pending: YardPatchId[] = [];
  if (Array.isArray(r['pending'])) {
    for (const id of r['pending'] as unknown[]) {
      if (isPatchId(id) && !pending.includes(id)) pending.push(id);
    }
  }
  const done = r['doneToday'];
  return {
    pending,
    doneToday:
      typeof done === 'number' && Number.isInteger(done) && done >= 0 ? Math.min(done, 99) : 0,
  };
}
