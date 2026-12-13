import { describe, expect, it } from 'vitest';
import { restUntilMorning } from './chores';
import {
  addEntry,
  createHosting,
  GUESTBOOK_KEEP,
  guestEarnings,
  guestNightOn,
  guestOn,
  hostingRecap,
  overnightHosting,
  sanitizeHosting,
  toggleHosting,
} from './guestbook';
import { createInitialState } from './state';
import { buyUpgrade, createUpgrades, UPGRADE_IDS, UPGRADES } from './upgrades';
import type { GameState } from './state';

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

/** Sleeps `nights` times from `state`, buying whatever the jar affords each morning. */
function host(state: GameState, nights: number, buy = true) {
  let s = state;
  const bought: { id: string; day: number }[] = [];
  const mornings: string[] = [];
  for (let n = 0; n < nights; n++) {
    const r = restUntilMorning(s);
    s = r.state;
    mornings.push(r.message);
    if (!buy) continue;
    for (const id of UPGRADE_IDS) {
      const b = buyUpgrade(s.upgrades, id, s.money);
      if (b.outcome === 'bought') {
        s = { ...s, upgrades: b.upgrades, money: b.money };
        bought.push({ id, day: s.day });
      }
    }
  }
  return { state: s, bought, mornings };
}

const openCabin = (): GameState => ({
  ...createInitialState(),
  hosting: toggleHosting(createHosting()),
});

describe('a month of hosting from a fresh save', () => {
  it('paces guests, earnings and purchases steadily over 30 nights', () => {
    const { state, bought, mornings } = host(openCabin(), 30);
    // Roughly three nights in four, never every night and never none.
    expect(state.hosting.hosted).toBeGreaterThanOrEqual(18);
    expect(state.hosting.hosted).toBeLessThanOrEqual(27);
    // One entry per guest-night, all whole-dollar earnings.
    expect(state.guestbook).toHaveLength(state.hosting.hosted);
    expect(Number.isInteger(state.money)).toBe(true);
    expect(state.money).toBeGreaterThanOrEqual(0);
    // The cheapest upgrade (the herb box) is within reach in the first week…
    expect(bought[0]?.id).toBe('herb-garden');
    expect(bought[0]?.day).toBeLessThanOrEqual(7);
    // …and the dearest (the hot tub) takes a couple of weeks of guests.
    const tub = bought.find((b) => b.id === 'hot-tub');
    expect(tub?.day ?? Infinity).toBeGreaterThan(10);
    // Each guest-night is in the morning news.
    const told = mornings.filter((m) => m.includes('tucked in the jar')).length;
    expect(told).toBe(state.hosting.hosted);
  });

  it('pays exactly what each night’s guest left, and nothing while closed', () => {
    const open = host(openCabin(), 30, false).state;
    expect(open.money).toBe(10 * open.hosting.hosted); // no upgrades: $10 a night
    const closed = host(createInitialState(), 30, false).state;
    expect(closed.money).toBe(0);
    expect(closed.guestbook).toEqual([]);
    expect(closed.hosting.hosted).toBe(0);
  });

  it('meets every guest over a season or two, and never the same guest or note twice running', () => {
    const { state } = host(openCabin(), 160, false);
    const names = new Set(state.guestbook.map((e) => e.guest));
    expect(names.size).toBe(12);
    for (let i = 1; i < state.guestbook.length; i++) {
      const [a, b] = [state.guestbook[i - 1], state.guestbook[i]];
      expect(b?.guest).not.toBe(a?.guest);
      expect(b?.note).not.toBe(a?.note);
    }
  });

  it('keeps the guestbook to its newest pages however long the cabin is hosted', () => {
    const { state } = host(openCabin(), 400, false);
    expect(state.hosting.hosted).toBeGreaterThan(GUESTBOOK_KEEP);
    expect(state.guestbook).toHaveLength(GUESTBOOK_KEEP);
    expect(state.guestbook.at(-1)?.day).toBeGreaterThan(380); // the newest note is kept
    const kept = addEntry([], { day: 1, guest: 'Rowan', note: 'Hi' });
    expect(kept).toHaveLength(1);
  });

  it('tells the morning about the night’s guest, and stays quiet on a quiet night', () => {
    const guestDay = [1, 2, 3, 4, 5, 6, 7, 8].find(guestNightOn) ?? 1;
    const quietDay = [1, 2, 3, 4, 5, 6, 7, 8].find((d) => !guestNightOn(d)) ?? 4;
    const guest = restUntilMorning({ ...openCabin(), day: guestDay });
    expect(guest.message).toContain('$10 tucked in the jar');
    const quiet = restUntilMorning({ ...openCabin(), day: quietDay });
    expect(quiet.message).not.toContain('jar');
  });

  it('can afford the whole catalogue in the end (no upgrade is out of reach)', () => {
    const total = UPGRADE_IDS.reduce((sum, id) => sum + UPGRADES[id].cost, 0);
    const { state } = host(openCabin(), 60);
    expect(state.upgrades.owned).toHaveLength(UPGRADE_IDS.length);
    expect(total).toBeGreaterThan(0);
  });
});
