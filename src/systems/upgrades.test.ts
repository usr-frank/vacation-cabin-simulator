import { describe, expect, it } from 'vitest';
import {
  buyUpgrade,
  cabinLean,
  createUpgrades,
  ownsUpgrade,
  sanitizeUpgrades,
  UPGRADE_IDS,
  UPGRADES,
} from './upgrades';

describe('the carpenter’s catalogue', () => {
  it('builds an upgrade with earnings from the jar, once only', () => {
    const none = createUpgrades();
    const cost = UPGRADES['string-lights'].cost;

    const short = buyUpgrade(none, 'string-lights', cost - 1);
    expect(short).toEqual({ upgrades: none, money: cost - 1, outcome: 'no-funds' });

    const bought = buyUpgrade(none, 'string-lights', cost + 5);
    expect(bought.outcome).toBe('bought');
    expect(bought.money).toBe(5);
    expect(ownsUpgrade(bought.upgrades, 'string-lights')).toBe(true);
    expect(ownsUpgrade(none, 'string-lights')).toBe(false); // pure: the input is untouched

    expect(buyUpgrade(bought.upgrades, 'string-lights', 999)).toEqual({
      upgrades: bought.upgrades,
      money: 999,
      outcome: 'owned',
    });
  });

  it('covers every upgrade with a name, a path, a price and a blurb', () => {
    for (const id of UPGRADE_IDS) {
      const spec = UPGRADES[id];
      expect(spec.name.length).toBeGreaterThan(3);
      expect(spec.cost).toBeGreaterThan(0);
      expect(spec.blurb.length).toBeGreaterThan(10);
      expect(['grit', 'boutique']).toContain(spec.path);
    }
  });

  it('reads the cabin’s lean: plain until one path pulls ahead', () => {
    expect(cabinLean(createUpgrades())).toBe('plain');
    expect(cabinLean({ owned: ['herb-garden'] })).toBe('grit');
    expect(cabinLean({ owned: ['herb-garden', 'sauna'] })).toBe('grit');
    expect(cabinLean({ owned: ['herb-garden', 'hot-tub'] })).toBe('plain'); // a tie
    expect(cabinLean({ owned: ['herb-garden', 'string-lights', 'hot-tub'] })).toBe('boutique');
  });

  it('repairs untrusted upgrades', () => {
    expect(sanitizeUpgrades({ owned: ['sauna', 'sauna', 'television', 'espresso-bar'] })).toEqual({
      owned: ['sauna', 'espresso-bar'],
    });
    expect(sanitizeUpgrades('cabin')).toEqual(createUpgrades());
    expect(sanitizeUpgrades({ owned: 'all' })).toEqual(createUpgrades());
  });
});
