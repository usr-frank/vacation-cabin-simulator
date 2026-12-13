import { describe, expect, it } from 'vitest';
import type { CharacterConfig } from '../systems/character';
import { companionFits, createCompanion } from '../systems/companion';
import { createGarden } from '../systems/garden';
import { createGrounds } from '../systems/grounds';
import { createHosting, GUESTBOOK_KEEP } from '../systems/guestbook';
import { createLake } from '../systems/lake';
import { seedYard } from '../systems/yard';
import { createGuide } from '../systems/guide';
import { createInterior, freshDay } from '../systems/interior';
import { createInitialState } from '../systems/state';
import { createUpgrades } from '../systems/upgrades';
import {
  classifySave,
  detectVersion,
  migrateSave,
  migrateV1toV2,
  migrateV2toV3,
  migrateV3toV4,
  migrateV4toV5,
  migrateV5toV6,
  migrateV6toV7,
  migrateV7toV8,
  migrateV8toV9,
  migrateV9toV10,
  migrateV10toV11,
  migrateV11toV12,
  SCHEMA_VERSION,
  type SaveV1,
  type SaveV2,
  type SaveV3,
  type SaveV4,
  type SaveV5,
  type SaveV6,
  type SaveV7,
  type SaveV8,
  type SaveV9,
  type SaveV10,
  type SaveV11,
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

/** A Milestone 7B save: supper cooked and a sit in the rocking chair. */
const v6: SaveV6 = (() => {
  const out = migrateV5toV6(structuredClone(v5));
  out.interior.today.ate = true;
  out.interior.today.satRockingChair = true;
  return out;
})();

/** A Milestone 8A save: the radio on the folk hour and the porch lantern lit at dusk. */
const v7: SaveV7 = (() => {
  const out = migrateV6toV7(structuredClone(v6));
  out.interior.today.litLampsAtDusk = true;
  out.interior.today.playedRadio = true;
  out.interior.lamps.porch = true;
  out.interior.radio = 'folk';
  return out;
})();

/** An older interior as the current version stores it (new rituals not yet done, lamps out). */
const asCurrent = (i: SaveV4['interior'] | SaveV6['interior']) => ({
  ...i,
  today: { ...freshDay(), ...i.today },
  lamps: { table: false, porch: false },
  radio: 'off',
});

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
    expect(detectVersion({ ...v6 })).toBe(6);
    expect(detectVersion({ ...v7 })).toBe(7);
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

  it('v6 → v7 keeps the rituals and adds unlit lamps, a quiet radio and two new rituals', () => {
    const out = migrateV6toV7(deepFreeze(structuredClone(v6)));
    expect(out.schemaVersion).toBe(7);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual(v6.companion);
    expect(out.cabin).toEqual(v6.cabin);
    expect(out.guide).toEqual(v6.guide);
    expect(out.interior.stove).toEqual({ logs: 2, lit: true });
    expect(out.interior.today).toEqual({
      lit: true,
      brewed: 1,
      swept: false,
      ate: true,
      sippedPorchCoffee: false,
      satRockingChair: true,
      litLampsAtDusk: false,
      playedRadio: false,
    });
    expect(out.interior.lamps).toEqual({ table: false, porch: false });
    expect(out.interior.radio).toBe('off');
    expect(out.interior.calendarDay).toBe(11);
  });

  it('v6 → v7 copies the guide and interior rather than sharing them', () => {
    const input = structuredClone(v6);
    const out = migrateV6toV7(input);
    out.guide.seenSteps.pop();
    out.interior.today.ate = false;
    out.interior.stove.lit = false;
    expect(input.guide.seenSteps).toHaveLength(4);
    expect(input.interior.today.ate).toBe(true);
    expect(input.interior.stove.lit).toBe(true);
  });

  it('v6 → v7 leaves out fields v6 never had, even if they sneak in', () => {
    const odd = structuredClone(v6) as SaveV6 & { interior: { today: Record<string, unknown> } };
    odd.interior.today['playedRadio'] = 'loud';
    expect(migrateV6toV7(odd).interior.today.playedRadio).toBe(false);
  });

  it('v7 → v8 keeps the lamps, the radio and today, and adds a cold firepit', () => {
    const out = migrateV7toV8(deepFreeze(structuredClone(v7)));
    expect(out.schemaVersion).toBe(8);
    expect(out.character).toEqual(hazel);
    expect(out.companion).toEqual(v7.companion);
    expect(out.cabin).toEqual(v7.cabin);
    expect(out.guide).toEqual(v7.guide);
    expect(out.interior).toEqual(v7.interior);
    expect(out.grounds).toEqual({ firepit: { lit: false }, campfireToday: false });
  });

  it('v7 → v8 copies the interior and guide rather than sharing them', () => {
    const input = structuredClone(v7);
    const out = migrateV7toV8(input);
    out.interior.lamps.porch = false;
    out.interior.today.playedRadio = false;
    out.guide.seenSteps.pop();
    expect(input.interior.lamps.porch).toBe(true);
    expect(input.interior.today.playedRadio).toBe(true);
    expect(input.guide.seenSteps).toHaveLength(4);
  });

  it('v7 → v8 ignores a grounds field v7 never had, even if it sneaks in', () => {
    const odd = { ...structuredClone(v7), grounds: { firepit: { lit: true } } } as SaveV7;
    expect(migrateV7toV8(odd).grounds).toEqual({ firepit: { lit: false }, campfireToday: false });
  });

  it('v8 → v9 keeps everything and adds a yard seeded from the day', () => {
    const v8 = migrateV7toV8(structuredClone(v7));
    const out = migrateV8toV9(deepFreeze(structuredClone(v8)));
    expect(out.schemaVersion).toBe(9);
    expect(out.interior).toEqual(v8.interior);
    expect(out.guide).toEqual(v8.guide);
    expect(out.companion).toEqual(v8.companion);
    expect(out.grounds.firepit).toEqual(v8.grounds.firepit);
    expect(out.grounds.yard).toEqual(seedYard(v8.day));
  });

  it('v8 → v9 starts a winter save with snow mounds and a spring save with none', () => {
    const v8 = migrateV7toV8(structuredClone(v7));
    expect(migrateV8toV9({ ...v8, day: 1 }).grounds.yard.pending).toEqual([]);
    expect(migrateV8toV9({ ...v8, day: 29 + 28 * 2 }).grounds.yard.pending.length).toBeGreaterThan(
      0,
    );
  });

  it('v8 → v9 ignores a yard v8 never had, even if it sneaks in', () => {
    const v8 = migrateV7toV8(structuredClone(v7));
    const odd = { ...v8, grounds: { ...v8.grounds, yard: { pending: ['porch-steps'] } } } as SaveV8;
    expect(migrateV8toV9({ ...odd, day: 1 }).grounds.yard).toEqual({ pending: [], doneToday: 0 });
  });

  const v9Winter = (): SaveV9 => migrateV8toV9({ ...migrateV7toV8(structuredClone(v7)), day: 100 });

  it('v9 → v10 keeps everything and adds a fresh lake', () => {
    const v9 = v9Winter();
    const out = migrateV9toV10(deepFreeze(structuredClone(v9)));
    expect(out.schemaVersion).toBe(10);
    expect(out.lake).toEqual({ bestSkips: 0, stonesSkippedToday: 0 });
    expect(out.interior).toEqual(v9.interior);
    expect(out.guide).toEqual(v9.guide);
    expect(out.companion).toEqual(v9.companion);
    expect(out.cabin).toEqual(v9.cabin);
    expect(out.grounds).toEqual(v9.grounds);
    expect(out.grounds.yard.pending.length).toBeGreaterThan(0);
  });

  it('v9 → v10 copies rather than shares, and ignores a lake v9 never had', () => {
    const input = v9Winter();
    const odd = { ...input, lake: { bestSkips: 99, stonesSkippedToday: 5 } } as SaveV9;
    const out = migrateV9toV10(odd);
    expect(out.lake).toEqual({ bestSkips: 0, stonesSkippedToday: 0 });
    out.grounds.yard.pending.pop();
    out.grounds.firepit.lit = true;
    expect(input.grounds.yard.pending.length).toBeGreaterThan(out.grounds.yard.pending.length);
    expect(input.grounds.firepit.lit).toBe(false);
  });

  const v10Of = (): SaveV10 => migrateV9toV10(v9Winter());

  it('v10 → v11 keeps the lake record and adds an empty tally, and a day already begun', () => {
    const v10 = v10Of();
    v10.lake = { bestSkips: 6, stonesSkippedToday: 2 };
    const out = migrateV10toV11(deepFreeze(structuredClone(v10)));
    expect(out.schemaVersion).toBe(11);
    expect(out.lake).toEqual({
      bestSkips: 6,
      stonesSkippedToday: 2,
      fish: { trout: 0, perch: 0, sunfish: 0 },
      caughtToday: { trout: 0, perch: 0, sunfish: 0 },
      paddledToday: false,
    });
    expect(out.interior.today.dawn).toBe(false);
    expect(out.interior.stove).toEqual(v10.interior.stove);
    expect(out.interior.lamps).toEqual(v10.interior.lamps);
    expect(out.grounds).toEqual(v10.grounds);
    expect(out.guide).toEqual(v10.guide);
    expect(out.companion).toEqual(v10.companion);
  });

  it('v10 → v11 copies rather than shares, and ignores fish or a dawn v10 never had', () => {
    const input = v10Of();
    const odd = {
      ...input,
      lake: { ...input.lake, fish: { trout: 99, perch: 0, sunfish: 0 } },
      interior: { ...input.interior, today: { ...input.interior.today, dawn: true } },
    } as unknown as SaveV10;
    const out = migrateV10toV11(odd);
    expect(out.lake.fish).toEqual({ trout: 0, perch: 0, sunfish: 0 });
    expect(out.interior.today.dawn).toBe(false);
    out.grounds.yard.pending.pop();
    out.interior.lamps.table = true;
    expect(input.grounds.yard.pending.length).toBeGreaterThan(out.grounds.yard.pending.length);
    expect(input.interior.lamps.table).toBe(false);
  });

  it('every version from v1 to v10 reaches v11 with a quiet lake and a day already begun', () => {
    for (const save of [v1, v2, v3, v4, v5, v6, v7, v9Winter(), v10Of()]) {
      const out = migrateSave(structuredClone(save));
      expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
      expect(out?.lake).toEqual(createLake());
      expect(out?.interior.today.dawn).toBe(false);
    }
  });

  const v11Of = (): SaveV11 => migrateV10toV11(v10Of());

  it('v11 → v12 keeps everything and adds fresh hosting, upgrades and garden', () => {
    const v11 = v11Of();
    v11.lake = { ...v11.lake, bestSkips: 5, paddledToday: true };
    const out = migrateV11toV12(deepFreeze(structuredClone(v11)));
    expect(out.schemaVersion).toBe(12);
    expect(out.lake).toEqual(v11.lake); // M9C's fish and paddle survive
    expect(out.grounds).toEqual(v11.grounds);
    expect(out.interior).toEqual(v11.interior);
    expect(out.guide).toEqual(v11.guide);
    expect(out.companion).toEqual(v11.companion);
    expect(out.hosting).toEqual(createHosting());
    expect(out.upgrades).toEqual(createUpgrades());
    expect(out.garden).toEqual(createGarden());
  });

  it('v11 → v12 keeps the dawn flag, and copies rather than shares', () => {
    const input = v11Of();
    input.interior = { ...input.interior, today: { ...input.interior.today, dawn: true } };
    const out = migrateV11toV12(input);
    expect(out.interior.today.dawn).toBe(true);
    out.lake.fish.trout = 9;
    out.interior.lamps.table = true;
    expect(input.lake.fish.trout).toBe(0);
    expect(input.interior.lamps.table).toBe(false);
  });

  it('v11 → v12 ignores the new fields if a v11 save smuggles them in', () => {
    const odd = {
      ...v11Of(),
      hosting: { open: true, hosted: 9, earnedToday: 50 },
      upgrades: { owned: ['hot-tub'] },
      garden: { stage: 3, wateredToday: true, snippedToday: 1, cuttings: 4 },
    } as SaveV11;
    const out = migrateV11toV12(odd);
    expect(out.hosting).toEqual(createHosting());
    expect(out.upgrades).toEqual(createUpgrades());
    expect(out.garden).toEqual(createGarden());
  });

  it('every version from v1 to v11 reaches v12 with the same fresh additions', () => {
    for (const save of [v1, v2, v3, v4, v5, v6, v7, v9Winter(), v10Of(), v11Of()]) {
      const out = migrateSave(structuredClone(save));
      expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
      expect(out?.hosting).toEqual(createHosting());
      expect(out?.upgrades).toEqual(createUpgrades());
      expect(out?.garden).toEqual(createGarden());
      expect(out?.lake).toEqual(createLake());
    }
  });

  it('keeps hosting, upgrades and the garden through a round trip, and repairs them', () => {
    const saved = migrateSave(structuredClone(v7));
    if (!saved) throw new Error('expected a save');
    const lived = {
      ...saved,
      hosting: { open: true, hosted: 4, earnedToday: 22 },
      upgrades: { owned: ['sauna' as const, 'string-lights' as const] },
      garden: { stage: 2, wateredToday: true, snippedToday: 0, cuttings: 1 },
    };
    expect(migrateSave(JSON.parse(JSON.stringify(lived)))).toEqual(lived);
    for (const bad of [undefined, null, 'spa', { owned: 'all' }, { owned: ['wifi'] }]) {
      expect(migrateSave({ ...saved, upgrades: bad })?.upgrades).toEqual(createUpgrades());
    }
    expect(
      migrateSave({ ...saved, upgrades: { owned: ['wifi', 'sauna', 'sauna'] } })?.upgrades,
    ).toEqual({ owned: ['sauna'] });
    expect(migrateSave({ ...saved, hosting: 'booked' })?.hosting).toEqual(createHosting());
    expect(migrateSave({ ...saved, garden: { stage: 99 } })?.garden).toEqual({
      stage: 3,
      wateredToday: false,
      snippedToday: 0,
      cuttings: 0,
    });
  });

  it('every version from v1 to v9 reaches v10 with the same fresh lake', () => {
    for (const save of [v1, v2, v3, v4, v5, v6, v7, v9Winter()]) {
      const out = migrateSave(structuredClone(save));
      expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
      expect(out?.lake).toEqual(createLake());
    }
  });

  it('keeps a lake record through a save round trip, and repairs a broken one', () => {
    const saved = migrateSave(structuredClone(v7));
    if (!saved) throw new Error('expected a save');
    const lived = {
      ...saved,
      lake: {
        bestSkips: 7,
        stonesSkippedToday: 3,
        fish: { trout: 2, perch: 0, sunfish: 1 },
        caughtToday: { trout: 1, perch: 0, sunfish: 0 },
        paddledToday: true,
      },
    };
    expect(migrateSave(JSON.parse(JSON.stringify(lived)))).toEqual(lived);
    for (const lake of [undefined, null, 'pond', { bestSkips: -3 }, { bestSkips: 'many' }]) {
      expect(migrateSave({ ...saved, lake })?.lake).toEqual(createLake());
    }
    expect(
      migrateSave({ ...saved, lake: { bestSkips: 4.8, stonesSkippedToday: 2 } })?.lake,
    ).toEqual({ ...createLake(), bestSkips: 4, stonesSkippedToday: 2 });
  });

  it('repairs a broken yard instead of rejecting the save', () => {
    const saved = migrateSave(structuredClone(v7));
    if (!saved) throw new Error('expected a save');
    const bad = {
      ...saved.grounds,
      yard: { pending: ['nope', 'porch-steps', 'porch-steps'], doneToday: -3 },
    };
    expect(migrateSave({ ...saved, grounds: bad })?.grounds.yard).toEqual({
      pending: ['porch-steps'],
      doneToday: 0,
    });
  });

  it('never mutates its input (frozen inputs would throw)', () => {
    expect(() => migrateSave(deepFreeze(structuredClone(v7)))).not.toThrow();
    expect(() => migrateSave(deepFreeze(structuredClone(v6)))).not.toThrow();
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
      grounds: createGrounds(),
      lake: createLake(),
      hosting: createHosting(),
      upgrades: createUpgrades(),
      garden: createGarden(),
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

  it('v6 → current: keeps supper and the rocking chair, lamps out and the radio off', () => {
    const out = migrateSave(structuredClone(v6));
    expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
    expect(out?.interior).toEqual(asCurrent(v6.interior));
    expect(out?.interior.today.ate).toBe(true);
  });

  it('v7 → current: keeps the lamps and the radio, with a cold firepit', () => {
    const out = migrateSave(structuredClone(v7));
    expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
    expect(out?.interior).toEqual({
      ...v7.interior,
      today: { ...v7.interior.today, dawn: false },
    });
    expect(out?.grounds).toEqual(createGrounds());
  });

  it('every version from v1 to v7 converges on the same rituals, lamps, radio and grounds', () => {
    for (const save of [v1, v2, v3, v4, v5, v6, v7]) {
      const out = migrateSave(structuredClone(save));
      expect(out?.schemaVersion).toBe(SCHEMA_VERSION);
      expect(out?.grounds).toEqual(createGrounds());
      expect(Object.keys(out?.interior.today ?? {}).sort()).toEqual(Object.keys(freshDay()).sort());
      expect(Object.keys(out?.interior ?? {}).sort()).toEqual(
        Object.keys(createInterior(1)).sort(),
      );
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
          litLampsAtDusk: true,
          playedRadio: true,
        },
        lamps: { table: true, porch: false },
        radio: 'weather' as const,
      },
      grounds: {
        firepit: { lit: true },
        campfireToday: true,
        yard: { pending: ['front-path' as const], doneToday: 1 },
      },
    };
    expect(migrateSave(JSON.parse(JSON.stringify(lived)))).toEqual(lived);
  });

  it('repairs broken grounds instead of rejecting the save', () => {
    const saved = migrateSave(structuredClone(v7));
    if (!saved) throw new Error('expected a save');
    for (const grounds of [undefined, null, 'lake', { firepit: 'yes' }, { firepit: { lit: 1 } }]) {
      const out = migrateSave({ ...saved, grounds });
      expect(out?.grounds).toEqual(createGrounds());
    }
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
        lamps: { table: false, porch: true },
        radio: 'folk' as const,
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
    expect(out?.interior.lamps).toEqual({ table: false, porch: false });
    expect(
      migrateSave({ ...saved, interior: { radio: 'disco', lamps: 'on' } })?.interior,
    ).toMatchObject({ radio: 'off', lamps: { table: false, porch: false } });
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

  it('classifies what is stored before anything may overwrite it', () => {
    expect(classifySave(undefined)).toBe('empty');
    expect(classifySave(null)).toBe('empty');
    expect(classifySave(v1)).toBe('ok');
    expect(classifySave(createInitialState())).toBe('ok');
    expect(classifySave({ ...createInitialState(), schemaVersion: SCHEMA_VERSION + 1 })).toBe(
      'newer',
    );
    // A future format may look nothing like this one: never judged, never overwritten.
    expect(classifySave({ ...createInitialState(), schemaVersion: 99, day: 'x' })).toBe('newer');
    expect(classifySave('{"day":')).toBe('invalid');
    expect(classifySave({ ...v1, cabin: null })).toBe('invalid');
  });

  it('repairs an out-of-range day, jar and woodpile instead of breaking the calendar', () => {
    const bad = {
      ...createInitialState(),
      day: 0,
      money: -40.5,
      cabin: { condition: 180, firewood: 2.7 },
    };
    const out = migrateSave(bad);
    expect(out?.day).toBe(1);
    expect(out?.money).toBe(0);
    expect(out?.cabin).toEqual({ condition: 100, firewood: 2 });
    expect(out?.interior.calendarDay).toBe(1);
    expect(migrateSave({ ...createInitialState(), day: -12.5 })?.day).toBe(1);
    expect(migrateSave({ ...createInitialState(), day: 30.9, money: 12.9 })).toMatchObject({
      day: 30,
      money: 12,
    });
    // An old save with a fractional day comes through whole as well.
    expect(migrateSave({ ...v1, day: 3.5 })?.day).toBe(3);
  });

  it('keeps only the newest guestbook pages of an imported save', () => {
    const pages = Array.from({ length: GUESTBOOK_KEEP + 25 }, (_, i) => ({
      day: i + 1,
      guest: 'Rowan',
      note: `Night ${i + 1}`,
    }));
    const out = migrateSave({ ...createInitialState(), day: 200, guestbook: pages });
    expect(out?.guestbook).toHaveLength(GUESTBOOK_KEEP);
    expect(out?.guestbook[0]?.day).toBe(26);
    expect(out?.guestbook.at(-1)?.day).toBe(GUESTBOOK_KEEP + 25);
  });
});
