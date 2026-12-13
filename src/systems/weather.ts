// Weather of the in-world calendar. Pure and deterministic: the same day always has
// the same weather, so nothing about it needs saving and it never changes mid-day.

import { seasonOf, type Season } from './season';

export type SkyKind = 'clear' | 'overcast' | 'rain' | 'snow' | 'mist';

/** How hard it falls (rain, snow) or how thick it hangs (mist, cloud). */
export type Intensity = 0 | 1 | 2;

export interface Weather {
  season: Season;
  sky: SkyKind;
  intensity: Intensity;
  /** A breezy day: leaves tumble, pines sway harder. */
  windy: boolean;
  /** Stars can show once dusk has settled (only under a clear sky). */
  starry: boolean;
}

/** Odds out of 100: clear, overcast, rain, snow, mist (each row sums to 100). */
const ODDS: Record<Season, readonly [number, number, number, number, number]> = {
  spring: [35, 20, 35, 0, 10],
  summer: [65, 15, 12, 0, 8],
  autumn: [35, 30, 20, 0, 15],
  winter: [30, 25, 0, 35, 10],
};

const KINDS: readonly SkyKind[] = ['clear', 'overcast', 'rain', 'snow', 'mist'];

/** Small deterministic hash (FNV-1a) of a day and a salt, as an unsigned 32-bit int. */
export function hashDay(day: number, salt = 0): number {
  let h = 0x811c9dc5;
  for (const n of [Math.trunc(day), Math.trunc(salt)]) {
    for (let shift = 0; shift < 32; shift += 8) {
      h ^= (n >>> shift) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h >>> 0;
}

/** The weather on a day. Day 1 is always a clear golden afternoon. */
export function weatherOn(day: number): Weather {
  const season = seasonOf(day);
  if (day <= 1) return { season, sky: 'clear', intensity: 0, windy: false, starry: true };
  const roll = hashDay(day, 1) % 100;
  let sky: SkyKind = 'clear';
  let total = 0;
  const odds = ODDS[season];
  for (let i = 0; i < odds.length; i++) {
    total += odds[i] ?? 0;
    if (roll < total) {
      sky = KINDS[i] ?? 'clear';
      break;
    }
  }
  const raw = hashDay(day, 2) % 3;
  const intensity: Intensity = sky === 'clear' ? 0 : raw === 2 ? 2 : 1;
  const windChance = season === 'autumn' ? 45 : season === 'winter' ? 30 : 20;
  const windy = hashDay(day, 3) % 100 < windChance && sky !== 'mist';
  return { season, sky, intensity, windy, starry: sky === 'clear' };
}

export const isPrecipitating = (w: Weather): boolean => w.sky === 'rain' || w.sky === 'snow';

/** One warm sentence for the morning note and the wall calendar. */
export function weatherNote(w: Weather): string {
  const heavy = w.intensity === 2;
  switch (w.sky) {
    case 'clear':
      return w.season === 'winter'
        ? 'A crisp, clear morning.'
        : w.season === 'summer'
          ? 'A bright, warm morning.'
          : 'A clear, soft morning.';
    case 'overcast':
      return w.windy ? 'Grey sky and a restless wind.' : 'A soft grey sky over the pines.';
    case 'rain':
      return heavy ? 'Rain drums on the roof.' : 'A gentle rain taps on the roof.';
    case 'snow':
      return heavy ? 'Snow is falling thick and quiet.' : 'A few soft flakes drift down.';
    case 'mist':
      return 'Mist hangs low over the lake.';
  }
}

/** Short paper-doodle label for the calendar. */
export function weatherLabel(w: Weather): string {
  switch (w.sky) {
    case 'clear':
      return 'clear';
    case 'overcast':
      return 'cloudy';
    case 'rain':
      return 'rain';
    case 'snow':
      return 'snow';
    case 'mist':
      return 'mist';
  }
}
