// Pure, serializable simulation state. No Three.js imports allowed in src/systems/.
// The save format (and its migrations) lives in src/storage/schema.ts.

import { SCHEMA_VERSION, type SaveData } from '../storage/schema';
import { createGarden } from './garden';
import { createGrounds } from './grounds';
import { createGuide } from './guide';
import { createHosting } from './guestbook';
import { createLake } from './lake';
import { createUpgrades } from './upgrades';
import { createInterior } from './interior';

export type { GuestbookEntry } from '../storage/schema';
export { DAYS_PER_SEASON, SEASONS, seasonOf, type Season } from './season';

/** The game's persistent state: exactly what is saved. */
export type GameState = SaveData;

export function createInitialState(): GameState {
  return {
    schemaVersion: SCHEMA_VERSION,
    day: 1,
    money: 0,
    cabin: { condition: 35, firewood: 0 },
    guestbook: [],
    character: null,
    companion: null,
    interior: createInterior(1),
    guide: createGuide(),
    grounds: createGrounds(),
    lake: createLake(),
    hosting: createHosting(),
    upgrades: createUpgrades(),
    garden: createGarden(),
  };
}
