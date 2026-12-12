import { describe, expect, it } from 'vitest';
import type { CharacterConfig } from '../systems/character';
import { companionFits, createCompanion } from '../systems/companion';
import { createGuide } from '../systems/guide';
import { createInterior, freshDay } from '../systems/interior';
import { createInitialState } from '../systems/state';
import {
  detectVersion,
  migrateSave,
  migrateV1toV2,
  migrateV2toV3,
  migrateV3toV4,
  migrateV4toV5,
  migrateV5toV6,
  SCHEMA_VERSION,
  type SaveV1,
  type SaveV2,
  type SaveV3,
  type SaveV4,
  type SaveV5,
} from './schema';

const hazel: CharacterConfig = {
  body: 'female',
  age: 'adult',
  skin: 'honey',
  hairStyle: 'bob',
  hairColor: 'chestnut',
  outfit: 'flannel',
  name: 'Hazel',
};

/** A Milestone 1 save, as IndexedDB stored it. */
const v1: SaveV1 = {
  version: 1,
  day: 12,
  money: 40,
  cabin: { condition: 61, firewood: 7 },
  guestbook: [{ day: 3, guest: 'Pip', note: 'Loved the porch.' }],
};

/** A Milestone 2–4 save. */
const v2: SaveV2 = { ...v1, version: 2, character: hazel };

/** A Milestone 5 save: the companion has wandered off to the pines. */
const v3: SaveV3 = {
  ...migrateV2toV3(structuredClone(v2)),
  companion: { character: createCompanion(hazel), stop: 'pine_edge' },
};

/** A Milestone 6 save on day 12: the fire is lit and a coffee brewed today. */
const v4: SaveV4 = {
  ...migrateV3toV4(structuredClone(v3)),
  interior: {
    stove: { logs: 2, lit: true },
    dust: 0.3,
    today: { lit: true, brewed: 1, swept: false },
    calendarDay: 11,
  },
};

/** A brand-new Milestone 6 player on day 1 who hasn't done anything yet. */
const v4Fresh: SaveV4 = {
  ...v4,
  day: 1,
  cabin: { condition: 35, firewood: 0 },
  interior: {
    stove: { logs: 0, lit: false },
    dust: 0.7,
    today: { lit: false, brewed: 0, swept: false },
    calendarDay: 1,
  },
};

/** A Milestone 7A save: the binder was opened and the nudges tucked away. */
const v5: SaveV5 = {
  ...migrateV4toV5(structuredClone(v4)),
  guide: { dismissed: true, seenSteps: ['firewood', 'inside', 'binder', 'hearth'] },
};

/** The v4/v5 interior as the current version stores it (new rituals not yet done). */
const asCurrent = (i: SaveV4['interior']) => ({ ...i, today: { ...freshDay(), ...i.today } });

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('detectVersion', () => {
  it('reads every known version', () => {
    expect(detectVersion({ ...v1 })).toBe(1);
    expect(detectVersion({ ...v2 })).toBe(2);
    expect(detectVersion({ schemaVersion: 3 })).toBe(3);
    expect(detectVersion({ ...v3 })).toBe(3);
    expect(detectVersion({ schemaVersion: 4 })).toBe(4);
  });

  it('treats unversioned saves as v1 and rejects unknown markers', () => {
    expect(detectVersion({ day: 1 })).toBe(1);
    expect(detectVersion({ version: 7 })).toBeUndefined();
    expect(detectVersion({ schemaVersion: '3' })).toBeUndefined();
  });
});

describe('migration steps', () => {
  it('v1 → v2 adds an empty character', () => {
    expect(migrateV1toV2(deepFreeze({ ...v1 }))).toEqual({
      day: 12,
      money: 40,
      cabin: { condition: 61, firewood: 7 },
      guestbook: [{ day: 3, guest: 'Pip', note: 'Loved the porch.' }],
      version: 2,
      character: null,
    });
  });

  it('v2 → v3 renames version and derives a companion from the character', () => {
    const out = migrateV2toV3(deepFreeze(structuredClone(v2)));
    expect(out.schemaVersion).toBe(3);
    expect('version' in out).toBe(false);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual({ character: createCompanion(hazel), stop: 'porch_view' });
  });

  it('v2 → v3 gives no companion to a player without a character', () => {
    expect(migrateV2toV3({ ...v2, character: null }).companion).toBeNull();
  });

  it('v3 → v4 keeps everything and adds a cold, dusty interior on today’s page', () => {
    const out = migrateV3toV4(deepFreeze(structuredClone(v3)));
    expect(out.schemaVersion).toBe(4);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual(v3.companion);
    expect(out.cabin).toEqual({ condition: 61, firewood: 7 });
    expect(out.interior).toEqual({
      stove: { logs: 0, lit: false },
      dust: 0.7,
      today: { lit: false, brewed: 0, swept: false },
      calendarDay: 12,
    });
    expect(out.interior.stove).toEqual({ logs: 0, lit: false });
    expect(out.interior.calendarDay).toBe(12);
  });

  it('v3 → v4 keeps a player without a character as one', () => {
    const out = migrateV3toV4({ ...v3, character: null, companion: null });
    expect(out.character).toBeNull();
    expect(out.companion).toBeNull();
  });

  it('v4 → v5 keeps everything and adds a guide, marking steps clearly done', () => {
    const out = migrateV4toV5(deepFreeze(structuredClone(v4)));
    expect(out.schemaVersion).toBe(5);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual(v4.companion);
    expect(out.cabin).toEqual(v4.cabin);
    expect(out.interior).toEqual(v4.interior);
    // Firewood stacked, days slept indoors, and the stove lit today.
    expect(out.guide).toEqual({ dismissed: false, seenSteps: ['firewood', 'inside', 'hearth'] });
  });

  it('v4 → v5 gives a brand-new player the whole first-day guide', () => {
    expect(migrateV4toV5(structuredClone(v4Fresh)).guide).toEqual(createGuide());
  });

  it('v4 → v5 counts any day after the first as having been inside', () => {
    const out = migrateV4toV5({ ...structuredClone(v4Fresh), day: 3 });
    expect(out.guide.seenSteps).toEqual(['firewood', 'inside']);
  });

  it('v4 → v5 copies the interior rather than sharing it', () => {
    const input = structuredClone(v4);
    const out = migrateV4toV5(input);
    out.interior.stove.logs = 0;
    out.interior.today.brewed = 9;
    expect(input.interior.stove.logs).toBe(2);
    expect(input.interior.today.brewed).toBe(1);
  });

  it('v5 → v6 keeps everything and adds the eat / drink / sit rituals, not yet done', () => {
    const out = migrateV5toV6(deepFreeze(structuredClone(v5)));
    expect(out.schemaVersion).toBe(6);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual(v5.companion);
    expect(out.cabin).toEqual(v5.cabin);
    expect(out.guide).toEqual(v5.guide);
    expect(out.interior.stove).toEqual({ logs: 2, lit: true });
    expect(out.interior.today).toEqual({
      lit: true,
      brewed: 1,
      swept: false,
      ate: false,
      sippedPorchCoffee: false,
      satRockingChair: false,
    });
    expect(out.interior.calendarDay).toBe(11);
  });

  it('v5 → v6 copies the guide and interior rather than sharing them', () => {
    const input = structuredClone(v5);
    const out = migrateV5toV6(input);
    out.guide.seenSteps.push('binder');
    out.interior.stove.logs = 0;
    expect(input.guide.seenSteps).toHaveLength(4);
    expect(input.interior.stove.logs).toBe(2);
  });

  it('never mutates its input (frozen inputs would throw)', () => {
    expect(() => migrateSave(deepFreeze(structuredClone(v5)))).not.toThrow();
    expect(() => migrateSave(deepFreeze(structuredClone(v1)))).not.toThrow();
    expect(() => migrateSave(deepFreeze(structuredClone(v2)))).not.toThrow();
    expect(() => migrateSave(deepFreeze(structuredClone(v3)))).not.toThrow();
    expect(() => migrateSave(deepFreeze(structuredClone(v4)))).not.toThrow();
  });
});

describe('migrateSave', () => {
  it('v1 → current: keeps progress, no character or companion yet, a fresh interior', () => {
    const out = migrateSave(structuredClone(v1));
    expect(out).toEqual({
      schemaVersion: SCHEMA_VERSION,
      day: 12,
      money: 40,
      cabin: { condition: 61, firewood: 7 },
      guestbook: [{ day: 3, guest: 'Pip', note: 'Loved the porch.' }],
      character: null,
      companion: null,
      interior: createInterior(12),
      // Firewood was stacked and twelve days slept indoors: only the hearth nudge is left.
      guide: { dismissed: false, seenSteps: ['firewood', 'inside'] },
    });
  });

  it('an unversioned (pre-v1) save upgrades like v1', () => {
    const legacy: Partial<SaveV1> = structuredClone(v1);
    delete legacy.version;
    expect(migrateSave(legacy)).toEqual(migrateSave(structuredClone(v1)));
  });

  it('v3 → current: keeps the companion where they were', () => {
    const out = migrateSave(structuredClone(v3));
    expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
    expect(out?.companion).toEqual(v3.companion);
    expect(out?.interior).toEqual(createInterior(12));
  });

  it('every older version lands on the same current-version save', () => {
    const fromV1 = migrateSave(structuredClone(v1));
    const fromV2 = migrateSave(structuredClone(v2));
    const fromV3 = migrateSave({ ...structuredClone(v3), companion: fromV2?.companion });
    const fromV4 = migrateSave({
      ...migrateV3toV4(structuredClone(v3)),
      companion: fromV2?.companion ?? null,
    });
    expect(fromV3).toEqual(fromV2);
    expect(fromV4).toEqual(fromV2);
    expect({ ...fromV1, character: hazel, companion: fromV2?.companion }).toEqual(fromV2);
    expect(fromV2?.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('v4 → current: keeps the lit stove, chores and calendar', () => {
    const out = migrateSave(structuredClone(v4));
    expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
    expect(out?.interior).toEqual(asCurrent(v4.interior));
    expect(out?.guide.seenSteps).toEqual(['firewood', 'inside', 'hearth']);
  });

  it('v5 → current: keeps the guide, the stove and today’s chores', () => {
    const out = migrateSave(structuredClone(v5));
    expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
    expect(out?.guide).toEqual(v5.guide);
    expect(out?.interior).toEqual(asCurrent(v5.interior));
  });

  it('every version from v1 to v5 converges on the same day-one-of-rituals shape', () => {
    for (const save of [v1, v2, v3, v4, v5]) {
      const out = migrateSave(structuredClone(save));
      expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
      expect(Object.keys(out?.interior.today ?? {}).sort()).toEqual(Object.keys(freshDay()).sort());
    }
  });

  it('keeps today’s rituals of a current save', () => {
    const saved = migrateSave(structuredClone(v5));
    if (!saved) throw new Error('expected a save');
    const lived = {
      ...saved,
      interior: {
        ...saved.interior,
        today: {
          ...saved.interior.today,
          ate: true,
          sippedPorchCoffee: true,
          satRockingChair: true,
        },
      },
    };
    expect(migrateSave(JSON.parse(JSON.stringify(lived)))).toEqual(lived);
  });

  it('keeps a dismissed guide and its seen steps', () => {
    const saved = migrateSave(structuredClone(v4Fresh));
    if (!saved) throw new Error('expected a save');
    const lived = { ...saved, guide: { dismissed: true, seenSteps: ['binder', 'firewood'] } };
    expect(migrateSave(JSON.parse(JSON.stringify(lived)))).toEqual(lived);
  });

  it('repairs a broken guide instead of rejecting the save', () => {
    const saved = migrateSave(structuredClone(v4Fresh));
    const broken = {
      ...saved,
      guide: { dismissed: 'yes', seenSteps: ['inside', 'moon', 'inside', 3] },
    };
    expect(migrateSave(broken)?.guide).toEqual({ dismissed: false, seenSteps: ['inside'] });
    expect(migrateSave({ ...saved, guide: undefined })?.guide).toEqual(createGuide());
  });

  it('keeps the stove, dust, chores and calendar of a current save', () => {
    const saved = migrateSave(structuredClone(v3));
    if (!saved) throw new Error('expected a save');
    const lived = {
      ...saved,
      day: 14,
      interior: {
        stove: { logs: 2, lit: true },
        dust: 0.25,
        today: { ...freshDay(), lit: true, brewed: 3 },
        calendarDay: 13,
      },
    };
    expect(migrateSave(JSON.parse(JSON.stringify(lived)))).toEqual(lived);
  });

  it('repairs a broken interior instead of rejecting the save', () => {
    const saved = migrateSave(structuredClone(v3));
    const broken = { ...saved, interior: { stove: 'hot', dust: 7 } };
    const out = migrateSave(broken);
    expect(out?.interior.stove).toEqual({ logs: 0, lit: false });
    expect(out?.interior.dust).toBe(1);
    expect(migrateSave({ ...saved, interior: undefined })?.interior).toEqual(createInterior(12));
  });

  it('v2 → v4: keeps the character and adds a fitting companion', () => {
    const out = migrateSave(structuredClone(v2));
    expect(out?.character).toEqual(hazel);
    expect(out?.cabin.firewood).toBe(7);
    expect(out?.companion?.stop).toBe('porch_view');
    expect(companionFits(hazel, out?.companion?.character)).toBe(true);
  });

  it('is deterministic: migrating the same save twice gives identical results', () => {
    expect(migrateSave(structuredClone(v2))).toEqual(migrateSave(structuredClone(v2)));
  });

  it('is idempotent: a migrated save loads back unchanged', () => {
    const once = migrateSave(structuredClone(v2));
    expect(migrateSave(structuredClone(once))).toEqual(once);
    const fresh = createInitialState();
    expect(migrateSave(structuredClone(fresh))).toEqual(fresh);
  });

  it('survives a JSON export → import round trip', () => {
    const once = migrateSave(structuredClone(v2));
    expect(migrateSave(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });

  it('keeps a stored companion and its stop when it still fits', () => {
    const saved = migrateSave(structuredClone(v2));
    if (!saved?.companion) throw new Error('expected a companion');
    const moved = { ...saved, companion: { ...saved.companion, stop: 'pine_edge' } };
    expect(migrateSave(moved)?.companion).toEqual({ ...saved.companion, stop: 'pine_edge' });
  });

  it('repairs a companion that clashes with the player instead of rejecting the save', () => {
    const saved = migrateSave(structuredClone(v2));
    const clash = { ...saved, companion: { character: hazel, stop: 'woodpile_check' } };
    const out = migrateSave(clash);
    expect(out?.companion?.character.body).toBe('male');
    expect(out?.companion?.stop).toBe('woodpile_check');
  });

  it('rejects data that is not a save', () => {
    expect(migrateSave(undefined)).toBeUndefined();
    expect(migrateSave(null)).toBeUndefined();
    expect(migrateSave('save')).toBeUndefined();
    expect(migrateSave({ ...v1, day: 'twelve' })).toBeUndefined();
    expect(migrateSave({ ...v1, cabin: { condition: 1 } })).toBeUndefined();
    expect(migrateSave({ ...v1, guestbook: [{ day: 1 }] })).toBeUndefined();
    expect(migrateSave({ ...v2, character: { ...hazel, name: 'Mallory' } })).toBeUndefined();
  });

  it('rejects saves from a newer version of the game', () => {
    expect(migrateSave({ ...createInitialState(), schemaVersion: SCHEMA_VERSION + 1 })).toBe(
      undefined,
    );
  });
});
