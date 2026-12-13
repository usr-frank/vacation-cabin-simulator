import { describe, expect, it } from 'vitest';
import { restUntilMorning } from './chores';
import {
  createHosting,
  guestEarnings,
  guestNightOn,
  guestOn,
  hostingRecap,
  overnightHosting,
  sanitizeHosting,
  toggleHosting,
} from './guestbook';
import { createInitialState } from './state';
import { createUpgrades, UPGRADE_IDS } from './upgrades';

describe('weekend hosting', () => {
  it('opens and closes the cabin to guests', () => {
    const closed = createHosting();
    expect(closed).toEqual({ open: false, hosted: 0, earnedToday: 0 });
    const open = toggleHosting(closed);
    expect(open.open).toBe(true);
    expect(toggleHosting(open).open).toBe(false);
    expect(closed.open).toBe(false); // pure: the input is untouched
  });

  it('hosts on most nights, deterministically', () => {
    let stays = 0;
    for (let day = 1; day <= 40; day++) if (guestNightOn(day)) stays++;
    expect(stays).toBeGreaterThan(20);
    expect(stays).toBeLessThan(40);
    expect(guestNightOn(7)).toBe(guestNightOn(7));
  });

  it('pays more the more the cabin offers, with boutique tips beating grit', () => {
    expect(guestEarnings(createUpgrades())).toBe(10);
    const grit = { owned: ['sauna', 'herb-garden'] as const };
    const boutique = { owned: ['hot-tub'] as const };
    expect(guestEarnings({ owned: [...grit.owned] })).toBe(10 + 2 * 3);
    expect(guestEarnings({ owned: [...boutique.owned] })).toBe(10 + 6);
  });

  it('a guest leaves earnings and a handwritten note only while the cabin is open', () => {
    const closed = overnightHosting(createHosting(), createUpgrades(), 3);
    expect(closed.entry).toBeNull();
    expect(closed.hosting.earnedToday).toBe(0);

    const open = { ...createHosting(), open: true };
    const day = [1, 2, 3, 4, 5, 6, 7, 8].find(guestNightOn) ?? 1;
    const stay = overnightHosting(open, createUpgrades(), day);
    expect(stay.entry).not.toBeNull();
    expect(stay.entry?.guest.length).toBeGreaterThan(0);
    expect(stay.entry?.note.length).toBeGreaterThan(10);
    expect(stay.entry?.day).toBe(day);
    expect(stay.hosting.hosted).toBe(1);
    expect(stay.hosting.earnedToday).toBe(10);
    expect(open.hosted).toBe(0); // pure: the input is untouched

    const quiet = overnightHosting(
      open,
      createUpgrades(),
      [1, 2, 3, 4, 5, 6, 7, 8].find((d) => !guestNightOn(d)) ?? 4,
    );
    expect(quiet.entry).toBeNull();
    expect(quiet.hosting.hosted).toBe(0);
  });

  it('writes different notes for a grit cabin than for a boutique one', () => {
    const day = [1, 2, 3, 4, 5, 6, 7, 8].find(guestNightOn) ?? 1;
    const grit = guestOn(day, { owned: ['sauna', 'herb-garden'] });
    const boutique = guestOn(day, { owned: UPGRADE_IDS.filter((i) => i !== 'sauna') });
    expect(grit.guest).toBe(boutique.guest); // same visitor, different impressions
    expect(grit.note).not.toBe(boutique.note);
    expect(guestOn(day, { owned: ['sauna', 'herb-garden'] })).toEqual(grit); // deterministic
  });

  it('tucks the night’s earnings into the jar at morning, with a recap line', () => {
    const day = [1, 2, 3, 4, 5, 6, 7, 8].find(guestNightOn) ?? 1;
    const state = {
      ...createInitialState(),
      day,
      hosting: { open: true, hosted: 0, earnedToday: 0 },
    };
    const morning = restUntilMorning(state);
    expect(morning.state.money).toBe(state.money + 10);
    expect(morning.state.guestbook).toHaveLength(state.guestbook.length + 1);
    expect(morning.state.hosting.hosted).toBe(1);
    expect(morning.recap.some((l) => l.includes('$10'))).toBe(true);

    // A closed cabin earns nothing and gains no entry, even on a guest night.
    const own = restUntilMorning({ ...state, hosting: createHosting() });
    expect(own.state.money).toBe(state.money);
    expect(own.state.guestbook).toHaveLength(state.guestbook.length);
  });

  it('keeps the recap quiet on a night without guests', () => {
    expect(hostingRecap(createHosting())).toEqual([]);
    expect(hostingRecap({ open: true, hosted: 2, earnedToday: 16 })).toEqual([
      'Weekend guests stayed the night — $16 tucked in the jar, and a note in the guestbook.',
    ]);
  });

  it('repairs untrusted hosting', () => {
    expect(sanitizeHosting({ open: true, hosted: 3.9, earnedToday: -4 })).toEqual({
      open: true,
      hosted: 3,
      earnedToday: 0,
    });
    expect(sanitizeHosting('guests')).toEqual(createHosting());
    expect(sanitizeHosting({ open: 1 })).toEqual({ open: false, hosted: 0, earnedToday: 0 });
  });
});
