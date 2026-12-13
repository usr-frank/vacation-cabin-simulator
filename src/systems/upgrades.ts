// Off-Grid Grit vs. Boutique Glamping: the same cozy needs, met two ways (see
// WORLD_BIBLE.md §4). Grit upgrades deepen the analog rituals; Boutique ones add
// modern comfort for guests, always discreet. A cabin can mix both.
// Pure, serializable rules: no Three.js, no DOM.
//
// Saved as `upgrades` since schema v11. Only owned props are drawn or tappable;
// nothing modern shows in default scenes.

/** Every upgrade in the carpenter's catalogue. */
export const UPGRADE_IDS = [
  'herb-garden',
  'sauna',
  'string-lights',
  'espresso-bar',
  'hot-tub',
] as const;
export type UpgradeId = (typeof UPGRADE_IDS)[number];

/** Which sensibility an upgrade leans toward. */
export type UpgradePath = 'grit' | 'boutique';

export interface UpgradeSpec {
  /** Short, warm name for the catalogue. */
  name: string;
  path: UpgradePath;
  /** Weekend-rental earnings it costs. */
  cost: number;
  /** One handwritten line about it. */
  blurb: string;
}

/** The catalogue, pinned to the guestbook's back page. */
export const UPGRADES: Record<UpgradeId, UpgradeSpec> = {
  'herb-garden': {
    name: 'Herb & kitchen garden box',
    path: 'grit',
    cost: 14,
    blurb: 'A cedar planter of thyme, sage and mint. Water it and it grows; snip when bushy.',
  },
  sauna: {
    name: 'Wood-fired barrel sauna',
    path: 'grit',
    cost: 60,
    blurb: 'Cedar steam under the pines. Guests write poems about it.',
  },
  'string-lights': {
    name: 'Solar string lights',
    path: 'boutique',
    cost: 24,
    blurb: 'Warm bulbs along the porch eave that come on at dusk.',
  },
  'espresso-bar': {
    name: 'Espresso bar',
    path: 'boutique',
    cost: 44,
    blurb: 'A little machine with a frother, tucked at the end of the counter.',
  },
  'hot-tub': {
    name: 'Cedar hot tub',
    path: 'boutique',
    cost: 90,
    blurb: 'Steaming water on the deck. Guests tip extra for a soak under the stars.',
  },
};

export interface UpgradesState {
  /** Owned upgrades, in the order they were built. */
  owned: UpgradeId[];
}

export function createUpgrades(): UpgradesState {
  return { owned: [] };
}

export function ownsUpgrade(upgrades: UpgradesState, id: UpgradeId): boolean {
  return upgrades.owned.includes(id);
}

/**
 * Which way the cabin leans. Grit-loving guests write poetic notes; boutique
 * guests leave glowing ratings and bigger tips. A tied or unbuilt cabin reads
 * as plain and unplugged.
 */
export type CabinLean = 'grit' | 'boutique' | 'plain';

export function cabinLean(upgrades: UpgradesState): CabinLean {
  let grit = 0;
  let boutique = 0;
  for (const id of upgrades.owned) {
    if (UPGRADES[id].path === 'grit') grit++;
    else boutique++;
  }
  return grit > boutique ? 'grit' : boutique > grit ? 'boutique' : 'plain';
}

export type BuyOutcome = 'bought' | 'owned' | 'no-funds';

/** Builds an upgrade, paid from the jar of guest earnings. */
export function buyUpgrade(
  upgrades: UpgradesState,
  id: UpgradeId,
  money: number,
): { upgrades: UpgradesState; money: number; outcome: BuyOutcome } {
  if (ownsUpgrade(upgrades, id)) return { upgrades, money, outcome: 'owned' };
  const { cost } = UPGRADES[id];
  if (money < cost) return { upgrades, money, outcome: 'no-funds' };
  return {
    upgrades: { owned: [...upgrades.owned, id] },
    money: money - cost,
    outcome: 'bought',
  };
}

/** Repairs upgrades state from an untrusted save. */
export function sanitizeUpgrades(raw: unknown): UpgradesState {
  const u = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const owned: UpgradeId[] = [];
  if (Array.isArray(u['owned'])) {
    for (const id of u['owned'] as unknown[]) {
      if ((UPGRADE_IDS as readonly unknown[]).includes(id) && !owned.includes(id as UpgradeId)) {
        owned.push(id as UpgradeId);
      }
    }
  }
  return { owned };
}
