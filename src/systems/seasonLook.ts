// Season and weather palettes, as plain hex data. Pure: the views turn these into
// colours and lights. Spring is the original golden-hour look; the rest shift from it.

import { DAYS_PER_SEASON, type Season } from './season';
import type { SkyKind, Weather } from './weather';

export interface SeasonLook {
  horizon: string;
  zenith: string;
  sun: string;
  sunIntensity: number;
  fill: string;
  fillIntensity: number;
  /** Distance fog start and end, metres. */
  fogNear: number;
  fogFar: number;
  /** Painted ground, tree canopy, ferns and fallen needles. */
  ground: string;
  pines: string;
  ferns: string;
  litter: string;
  /** Lake tint: shallow and deep water. */
  lakeShallow: string;
  lakeDeep: string;
  /** Wildflowers bloom; snow lies on the ground; leaves fall. */
  flowers: boolean;
  snowCover: number;
  leafFall: boolean;
}

export const SEASON_LOOKS: Record<Season, SeasonLook> = {
  spring: {
    horizon: '#f3c48f',
    zenith: '#7ea4c8',
    sun: '#ffb978',
    sunIntensity: 3.4,
    fill: '#bcd0ea',
    fillIntensity: 1.05,
    fogNear: 30,
    fogFar: 105,
    ground: '#6f8f4a',
    pines: '#ffffff',
    ferns: '#7fae4f',
    litter: '#c07a3c',
    lakeShallow: '#6fb0a8',
    lakeDeep: '#2c6a86',
    flowers: true,
    snowCover: 0,
    leafFall: false,
  },
  summer: {
    horizon: '#f6c98a',
    zenith: '#6f9fd0',
    sun: '#ffc27d',
    sunIntensity: 3.7,
    fill: '#c3d6ee',
    fillIntensity: 1.1,
    fogNear: 34,
    fogFar: 115,
    ground: '#5f8a3e',
    pines: '#f2ffe8',
    ferns: '#5f9a3e',
    litter: '#b87a3e',
    lakeShallow: '#69b8b0',
    lakeDeep: '#25708f',
    flowers: true,
    snowCover: 0,
    leafFall: false,
  },
  autumn: {
    horizon: '#efa56d',
    zenith: '#8b9fba',
    sun: '#ff9f5e',
    sunIntensity: 3.0,
    fill: '#c5c2cc',
    fillIntensity: 0.95,
    fogNear: 26,
    fogFar: 95,
    ground: '#7f8a40',
    pines: '#ffe7c2',
    ferns: '#9a8a3a',
    litter: '#c8561f',
    lakeShallow: '#7aa39a',
    lakeDeep: '#33596f',
    flowers: false,
    snowCover: 0,
    leafFall: true,
  },
  winter: {
    horizon: '#dde2ea',
    zenith: '#9fb3cc',
    sun: '#ffe2c4',
    sunIntensity: 2.4,
    fill: '#d4dff0',
    fillIntensity: 1.2,
    fogNear: 22,
    fogFar: 85,
    ground: '#e9eef2',
    pines: '#e6efe8',
    ferns: '#b9c9a8',
    litter: '#9a8f86',
    lakeShallow: '#9fb6bd',
    lakeDeep: '#45667c',
    flowers: false,
    snowCover: 1,
    leafFall: false,
  },
};

/** Multipliers that weather lays over the season's look, plus what the mixer plays. */
export interface WeatherLook {
  sunScale: number;
  fillScale: number;
  /** 0 keeps the colours, 1 turns them to grey. */
  desaturate: number;
  fogScale: number;
  darken: number;
  rainGain: number;
  windBoost: number;
  mistBoost: number;
}

export const WEATHER_LOOKS: Record<SkyKind, WeatherLook> = {
  clear: {
    sunScale: 1,
    fillScale: 1,
    desaturate: 0,
    fogScale: 1,
    darken: 0,
    rainGain: 0,
    windBoost: 0,
    mistBoost: 0,
  },
  overcast: {
    sunScale: 0.45,
    fillScale: 0.95,
    desaturate: 0.35,
    fogScale: 0.85,
    darken: 0.05,
    rainGain: 0,
    windBoost: 0.15,
    mistBoost: 0.1,
  },
  rain: {
    sunScale: 0.3,
    fillScale: 0.85,
    desaturate: 0.45,
    fogScale: 0.6,
    darken: 0.12,
    rainGain: 1,
    windBoost: 0.1,
    mistBoost: 0.3,
  },
  snow: {
    sunScale: 0.4,
    fillScale: 1.05,
    desaturate: 0.3,
    fogScale: 0.55,
    darken: 0,
    rainGain: 0,
    windBoost: 0,
    mistBoost: 0.2,
  },
  mist: {
    sunScale: 0.55,
    fillScale: 0.95,
    desaturate: 0.25,
    fogScale: 0.45,
    darken: 0,
    rainGain: 0,
    windBoost: 0,
    mistBoost: 1,
  },
};

/** Which day of its season (1–28) an in-world day is. */
export function dayOfSeason(day: number): number {
  return ((Math.max(1, Math.trunc(day)) - 1) % DAYS_PER_SEASON) + 1;
}

/**
 * How deep the snow lies (0 bare ground – 1 a full white blanket). It builds over the
 * first week of winter, deepens a little on snowy days, and is gone the morning spring
 * comes. Pure: the same day always lies the same.
 */
export function snowDepth(weather: Weather, day: number): number {
  if (weather.season !== 'winter') return 0;
  const build = Math.min(1, (dayOfSeason(day) - 1) / 6);
  const fresh = weather.sky === 'snow' ? 0.12 : 0;
  return Math.min(1, 0.55 + 0.33 * build + fresh);
}
