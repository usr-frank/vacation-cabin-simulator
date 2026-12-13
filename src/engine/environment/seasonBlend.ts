import { Color } from 'three/webgpu';
import { SEASON_LOOKS, WEATHER_LOOKS, snowDepth } from '../../systems/seasonLook';
import type { Season } from '../../systems/season';
import type { Weather } from '../../systems/weather';

/** The scenery's look right now: a season's palette with the day's weather laid over it. */
export interface EnvLook {
  horizon: Color;
  zenith: Color;
  sun: Color;
  fill: Color;
  sunIntensity: number;
  fillIntensity: number;
  fogNear: number;
  fogFar: number;
  /** Multiplies the painted ground (1 = as painted). */
  groundMult: Color;
  /** 0 bare ground – 1 a full white blanket. */
  snow: number;
  /** Multipliers for the pine canopies and the ferns. */
  pines: Color;
  ferns: Color;
  /** 0–1 (wildflowers show above 0.5). */
  flowers: number;
  lakeShallow: Color;
  lakeDeep: Color;
  /** Extra lake mist, 0–1. */
  mist: number;
}

const SPRING = SEASON_LOOKS.spring;
export const SNOW_COLOR = new Color('#eef3f7');

function ratio(a: string, b: string): Color {
  const x = new Color(a);
  const y = new Color(b);
  return new Color(
    Math.min(2, x.r / Math.max(0.01, y.r)),
    Math.min(2, x.g / Math.max(0.01, y.g)),
    Math.min(2, x.b / Math.max(0.01, y.b)),
  );
}

function grey(c: Color, amount: number, darken: number): Color {
  const luma = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  return c
    .clone()
    .lerp(new Color(luma, luma, luma), amount)
    .multiplyScalar(1 - darken);
}

const DAWN = {
  horizon: new Color('#f2b4a2'),
  zenith: new Color('#b8a9d2'),
  sun: new Color('#ffae78'),
  fill: new Color('#e9b9cc'),
};

/**
 * Builds the look for a season, the day's weather and how deep the snow lies. `dawn`
 * (0–1) lays the soft rose-and-gold of first light over it: a lower sun, closer fog and
 * thicker mist on the water.
 */
export function resolveLook(season: Season, weather: Weather, day: number, dawn = 0): EnvLook {
  const s = SEASON_LOOKS[season];
  const w = WEATHER_LOOKS[weather.sky];
  const k = weather.intensity === 2 ? 1 : weather.intensity === 1 ? 0.75 : 0;
  const scale = (full: number): number => 1 + (full - 1) * (weather.sky === 'clear' ? 0 : k || 0.6);
  const snowy = s.snowCover > 0;
  const d = Math.min(1, Math.max(0, dawn));
  return {
    horizon: grey(new Color(s.horizon), w.desaturate, w.darken).lerp(DAWN.horizon, 0.95 * d),
    zenith: grey(new Color(s.zenith), w.desaturate, w.darken).lerp(DAWN.zenith, 0.85 * d),
    sun: new Color(s.sun).lerp(DAWN.sun, 0.95 * d),
    fill: grey(new Color(s.fill), w.desaturate * 0.5, w.darken).lerp(DAWN.fill, 0.85 * d),
    sunIntensity: s.sunIntensity * scale(w.sunScale) * (1 - 0.5 * d),
    fillIntensity: s.fillIntensity * scale(w.fillScale) * (1 - 0.1 * d),
    fogNear: s.fogNear * scale(w.fogScale) * (1 - 0.3 * d),
    fogFar: s.fogFar * scale(w.fogScale) * (1 - 0.3 * d),
    groundMult: snowy ? new Color(1, 1, 1) : ratio(s.ground, SPRING.ground),
    snow: snowDepth(weather, day),
    pines: new Color(s.pines),
    ferns: ratio(s.ferns, SPRING.ferns),
    flowers: s.flowers ? 1 : 0,
    lakeShallow: new Color(s.lakeShallow),
    lakeDeep: new Color(s.lakeDeep),
    mist: Math.max(w.mistBoost, 0.8 * d),
  };
}

const COLORS = [
  'horizon',
  'zenith',
  'sun',
  'fill',
  'groundMult',
  'pines',
  'ferns',
  'lakeShallow',
  'lakeDeep',
] as const;
const NUMBERS = [
  'sunIntensity',
  'fillIntensity',
  'fogNear',
  'fogFar',
  'snow',
  'flowers',
  'mist',
] as const;

function copyLook(from: EnvLook): EnvLook {
  return {
    ...from,
    horizon: from.horizon.clone(),
    zenith: from.zenith.clone(),
    sun: from.sun.clone(),
    fill: from.fill.clone(),
    groundMult: from.groundMult.clone(),
    pines: from.pines.clone(),
    ferns: from.ferns.clone(),
    lakeShallow: from.lakeShallow.clone(),
    lakeDeep: from.lakeDeep.clone(),
  };
}

/** Eases the scenery from one look to the next over a few seconds, never popping. */
export class SeasonBlend {
  private current: EnvLook | undefined;

  /** Moves toward `target` and returns the look to draw now (the first call snaps). */
  update(target: EnvLook, dt: number): EnvLook {
    if (!this.current) {
      this.current = copyLook(target);
      return this.current;
    }
    const k = 1 - Math.exp(-0.9 * dt);
    const cur = this.current;
    for (const key of COLORS) cur[key].lerp(target[key], k);
    for (const key of NUMBERS) cur[key] += (target[key] - cur[key]) * k;
    return cur;
  }
}
