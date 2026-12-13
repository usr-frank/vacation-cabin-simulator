// The paper guestbook and optional weekend hosting. When the cabin is open to
// weekend guests, a guest stays some nights while you're away, leaves earnings
// folded into the pages and a handwritten note — poetic for an Off-Grid Grit
// cabin, glowing for a Boutique Glamping one (WORLD_BIBLE.md §4 design intent).
// Pure, serializable rules: no Three.js, no DOM.
//
// `hosting` is saved since schema v11; the entries themselves live in the save's
// `guestbook` field, which has existed since v1.

import type { GuestbookEntry } from '../storage/schema';
import { cabinLean, UPGRADE_IDS, UPGRADES, type UpgradesState } from './upgrades';
import { hashDay } from './weather';

export interface HostingState {
  /** The guestbook is open to weekend guests. */
  open: boolean;
  /** Guest-nights hosted, all time. */
  hosted: number;
  /** What last night's guest left in the pages (for the morning recap). */
  earnedToday: number;
}

export function createHosting(): HostingState {
  return { open: false, hosted: 0, earnedToday: 0 };
}

/** Opens or closes the cabin to weekend guests. */
export function toggleHosting(hosting: HostingState): HostingState {
  return { ...hosting, open: !hosting.open };
}

/** Roughly three nights in four a guest stays while the cabin is open. */
export function guestNightOn(day: number): boolean {
  return hashDay(day, 5) % 4 !== 0;
}

/** What a guest leaves, by how the cabin leans: boutique comfort earns tips. */
export function guestEarnings(upgrades: UpgradesState): number {
  let pay = 10;
  for (const id of UPGRADE_IDS) {
    if (upgrades.owned.includes(id)) pay += UPGRADES[id].path === 'boutique' ? 6 : 3;
  }
  return pay;
}

/** Guests who fit a quiet cabin in the pines. */
const GUEST_NAMES: readonly string[] = [
  'Mara & Theo',
  'June Park',
  'The Wexlers',
  'Old Man Ellis',
  'Priya N.',
  'Sam & Dot',
  'The Hartleys',
  'Rowan',
  'Kip Delgado',
  'Aunt Fran',
  'Leo & Mae',
  'The Sørensens',
];

/** Notes for a plain, unplugged cabin (and for a cabin that mixes both paths). */
const NOTES_PLAIN: readonly string[] = [
  'Thank you for a peaceful weekend. The lake at dawn was worth the drive.',
  'We forgot our phones in the car and didn’t miss them once.',
  'Woodsmoke, rain on the roof, coffee that took its time. We’re stealing the recipe.',
  'The guestbook asked for a note; the cabin asked for nothing. That’s the charm.',
  'Read three chapters by the window. Answered zero emails. Ten out of ten.',
  'The calendar on the wall was the only screen we needed.',
];

/** Grit-loving guests write poetic notes. */
const NOTES_GRIT: readonly string[] = [
  'Split our own logs and lit the stove like it meant something. We left a feather on the sill.',
  'Lamplight and cedar steam. The kids asked what that quiet sound was — it was nothing, and everything.',
  'No bars, no buzzing. We talked until the fire talked back.',
  'The herbs by the porch smell like somebody’s grandmother lives here. In a good way.',
  'Chopped wood, carried water, slept nine hours. Send no reviews; tell your friends instead.',
  'We came for a weekend and stayed for the smell of rain on a woodstove.',
];

/** Boutique guests leave glowing ratings and tips. */
const NOTES_BOUTIQUE: readonly string[] = [
  'The hot tub under the stars was heaven. Five stars, would book again.',
  'Espresso at sunrise, string lights at dusk — we told everyone back home.',
  'Felt like a boutique hotel wrapped in pines. Left a little extra for the espresso.',
  'Soaking in cedar water while it snowed? We’re already planning next month.',
  'The comfiest “off-grid” we’ve ever booked. The porch lights are magic.',
  'Checked emails Monday morning for the first time in days. Worth it.',
];

const NOTES: Record<ReturnType<typeof cabinLean>, readonly string[]> = {
  plain: NOTES_PLAIN,
  grit: NOTES_GRIT,
  boutique: NOTES_BOUTIQUE,
};

/** The guest who stayed on the night after `day`, and what they wrote. */
export function guestOn(day: number, upgrades: UpgradesState): GuestbookEntry {
  const lean = cabinLean(upgrades);
  const notes = NOTES[lean];
  return {
    day,
    guest: GUEST_NAMES[hashDay(day, 6) % GUEST_NAMES.length] ?? 'A guest',
    note: notes[hashDay(day, 7) % notes.length] ?? 'Thank you for the quiet.',
  };
}

/**
 * Overnight while the cabin is open to weekend guests: a guest may stay, paying
 * earnings and leaving a handwritten entry. `day` is the day just lived.
 * Returns the next hosting state and the entry to append (null on a quiet night).
 */
export function overnightHosting(
  hosting: HostingState,
  upgrades: UpgradesState,
  day: number,
): { hosting: HostingState; entry: GuestbookEntry | null } {
  if (!hosting.open || !guestNightOn(day)) {
    return { hosting: { ...hosting, earnedToday: 0 }, entry: null };
  }
  return {
    hosting: { open: true, hosted: hosting.hosted + 1, earnedToday: guestEarnings(upgrades) },
    entry: guestOn(day, upgrades),
  };
}

/** The guestbook's line for the bedtime recap (empty on a night without guests). */
export function hostingRecap(hosting: HostingState): string[] {
  if (hosting.earnedToday <= 0) return [];
  return [
    `Weekend guests stayed the night — $${hosting.earnedToday} tucked in the jar, and a note in the guestbook.`,
  ];
}

/** Repairs hosting state from an untrusted save. */
export function sanitizeHosting(raw: unknown): HostingState {
  const h = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  return {
    open: h['open'] === true,
    hosted: int(h['hosted']),
    earnedToday: int(h['earnedToday']),
  };
}
