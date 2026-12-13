// Fishing off the dock: a cane rod, a bobber, and whatever bites. Always catch and release,
// with no timer and no way to fail. Pure and serializable: no Three.js, no DOM.

import type { Season } from './season';
import type { Weather } from './weather';

export const FISH_KINDS = ['trout', 'perch', 'sunfish'] as const;
export type FishKind = (typeof FISH_KINDS)[number];
export type FishCounts = Record<FishKind, number>;

export function noFish(): FishCounts {
  return { trout: 0, perch: 0, sunfish: 0 };
}

/** How the bobber's line is doing: rod in hand, line out, a tug on it. */
export type FishingPhase = 'idle' | 'waiting' | 'bite';

/** Relative chances by season: trout like the cold, sunfish the warm shallows. */
const WEIGHTS: Record<Season, FishCounts> = {
  spring: { trout: 45, perch: 35, sunfish: 20 },
  summer: { trout: 20, perch: 30, sunfish: 50 },
  autumn: { trout: 40, perch: 40, sunfish: 20 },
  winter: { trout: 80, perch: 20, sunfish: 0 },
};

/** Picks what bites, from a random number in [0, 1). Rain wakes the trout up a little. */
export function rollFish(season: Season, weather: Weather, r: number): FishKind {
  const w = weightsFor(season, weather);
  const total = FISH_KINDS.reduce((sum, k) => sum + w[k], 0);
  let at = Math.min(0.999999, Math.max(0, r)) * total;
  for (const kind of FISH_KINDS) {
    at -= w[kind];
    if (at < 0) return kind;
  }
  return 'trout';
}

function weightsFor(season: Season, weather: Weather): FishCounts {
  const base = WEIGHTS[season];
  if (weather.sky !== 'rain') return { ...base };
  return { trout: Math.round(base.trout * 1.4), perch: base.perch, sunfish: base.sunfish };
}

/** Seconds of simulation time before the first tug: a few quiet breaths. */
export function biteWait(r: number): number {
  return 5 + Math.min(1, Math.max(0, r)) * 9;
}

const CATCH_COPY: Record<FishKind, readonly string[]> = {
  trout: [
    'A speckled trout, about the length of your hand. You let it slip back.',
    'A silver trout flashes in the light. You ease it back into the water.',
  ],
  perch: [
    'A striped perch with a bristling fin. You unhook it and let it go.',
    'A plump little perch. It darts away the moment you let go.',
  ],
  sunfish: [
    'A round, bright sunfish, gold and blue. You watch it flick away.',
    'A sunfish no bigger than a saucer. It looks pleased with itself.',
  ],
};

/** A warm line for a catch (varies a little, deterministically, with how many you've had). */
export function catchMessage(kind: FishKind, nth: number): string {
  const lines = CATCH_COPY[kind];
  return lines[Math.abs(nth) % lines.length] ?? '';
}

export const NIBBLE_COPY = 'Nothing yet. That’s fine; the water is lovely.';
export const CAST_COPY = 'You flick the bobber out onto the water and settle in to wait.';
export const REEL_EMPTY_COPY = 'You reel the line in slowly. No hurry.';

const NAME: Record<FishKind, string> = { trout: 'trout', perch: 'perch', sunfish: 'sunfish' };

/** "a trout", "two perch and a sunfish": for the bedtime recap. */
export function fishList(counts: FishCounts): string {
  const parts: string[] = [];
  const words = ['', 'a', 'two', 'three', 'four', 'five'];
  for (const k of FISH_KINDS) {
    const n = counts[k];
    if (n <= 0) continue;
    parts.push(`${n < words.length ? words[n] : String(n)} ${NAME[k]}`);
  }
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;
}

export function totalFish(counts: FishCounts): number {
  return FISH_KINDS.reduce((sum, k) => sum + counts[k], 0);
}

/** Repairs fish counts from an untrusted save. */
export function sanitizeFish(raw: unknown): FishCounts {
  const g = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out = noFish();
  for (const k of FISH_KINDS) {
    const v = g[k];
    out[k] =
      typeof v === 'number' && Number.isFinite(v) ? Math.min(9999, Math.max(0, Math.floor(v))) : 0;
  }
  return out;
}
