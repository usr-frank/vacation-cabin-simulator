// How loud each seasonal sound is out of doors. Pure data; the audio mixer scales
// these by distance and by whether the player is indoors.

import { WEATHER_LOOKS } from './seasonLook';
import type { Weather } from './weather';

export interface SeasonSounds {
  /** Rain on leaves and roof, 0–1. */
  rain: number;
  /** Wind loudness multiplier (1 = the usual breeze). */
  wind: number;
  /** Daytime bird song, 0–1. */
  birds: number;
  /** Crickets at dusk, 0–1. */
  crickets: number;
}

/** Sounds for a day's weather. `dusk`: supper is eaten; `dawn`: the first light after sleep. */
export function seasonSounds(weather: Weather, dusk: boolean, dawn = false): SeasonSounds {
  const look = WEATHER_LOOKS[weather.sky];
  const rain = look.rainGain * (weather.intensity === 2 ? 1 : 0.6);
  const seasonWind = weather.season === 'winter' ? 0.35 : weather.season === 'autumn' ? 0.2 : 0;
  const wind = 1 + seasonWind + look.windBoost + (weather.windy ? 0.35 : 0);
  const birdsBySeason = { spring: 1, summer: 0.9, autumn: 0.4, winter: 0 }[weather.season];
  let birds = dusk || weather.sky === 'snow' ? 0 : birdsBySeason * (rain > 0 ? 0.2 : 1);
  // The dawn chorus: the first light brings the birds out.
  if (dawn && birdsBySeason > 0 && weather.sky !== 'snow') birds = Math.min(1, birds * 1.3 + 0.25);
  const crickets = weather.season === 'summer' && dusk && rain === 0 ? 1 : 0;
  return { rain, wind, birds, crickets };
}
