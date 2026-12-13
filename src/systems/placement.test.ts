import { describe, expect, it } from 'vitest';
import {
  CABIN_COLLIDERS,
  CANOE,
  DOCK,
  FIREPIT,
  GARDEN_HALF,
  GROUND_COLLIDERS,
  HERB_GARDEN,
  HOT_TUB,
  HOT_TUB_R,
  inWater,
  SAUNA,
  SAUNA_HALF,
  STUMP,
  WOODPILE,
  YARD_PATCHES,
  type Rect,
} from './layout';
import { YARD_PATCH_IDS } from './yard';

/** The upgrade footprints as circles (a generous bound for the boxes). */
const FOOTPRINTS = [
  { name: 'hot tub', x: HOT_TUB.x, z: HOT_TUB.z, r: HOT_TUB_R },
  { name: 'sauna', x: SAUNA.x, z: SAUNA.z, r: Math.hypot(SAUNA_HALF.x, SAUNA_HALF.z) },
  {
    name: 'herb garden',
    x: HERB_GARDEN.x,
    z: HERB_GARDEN.z,
    r: Math.hypot(GARDEN_HALF.x, GARDEN_HALF.z),
  },
] as const;

const inRect = (r: Rect, x: number, z: number, m: number): boolean =>
  x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m;

describe('where the upgrades stand (M10) against the rest of the grounds (M9)', () => {
  it('keeps every upgrade on dry land, clear of the cabin, shed, dock and lake', () => {
    for (const f of FOOTPRINTS) {
      expect(inWater(f.x, f.z), f.name).toBe(false);
      for (const box of [...CABIN_COLLIDERS, ...GROUND_COLLIDERS]) {
        expect(inRect(box, f.x, f.z, f.r * 0.6), `${f.name} vs a building`).toBe(false);
      }
      expect(Math.hypot(f.x - DOCK.x, f.z - DOCK.z0), `${f.name} vs the dock`).toBeGreaterThan(8);
      expect(Math.hypot(f.x - CANOE.x, f.z - CANOE.z), `${f.name} vs the canoe`).toBeGreaterThan(8);
    }
  });

  it('does not stand on a yard patch, the firepit, the woodpile or the stump', () => {
    for (const f of FOOTPRINTS) {
      for (const id of YARD_PATCH_IDS) {
        const p = YARD_PATCHES[id];
        expect(Math.hypot(f.x - p.x, f.z - p.z), `${f.name} vs ${id}`).toBeGreaterThan(
          f.r + p.r * 0.5,
        );
      }
      expect(Math.hypot(f.x - FIREPIT.x, f.z - FIREPIT.z), `${f.name} vs firepit`).toBeGreaterThan(
        f.r + FIREPIT.r,
      );
      expect(
        Math.hypot(f.x - WOODPILE.x, f.z - WOODPILE.z),
        `${f.name} vs woodpile`,
      ).toBeGreaterThan(f.r + 0.8);
      expect(Math.hypot(f.x - STUMP.x, f.z - STUMP.z), `${f.name} vs stump`).toBeGreaterThan(
        f.r + STUMP.r,
      );
    }
  });

  it('keeps the three upgrades from overlapping one another', () => {
    for (let i = 0; i < FOOTPRINTS.length; i++) {
      for (let j = i + 1; j < FOOTPRINTS.length; j++) {
        const a = FOOTPRINTS[i];
        const b = FOOTPRINTS[j];
        if (!a || !b) continue;
        expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.name} vs ${b.name}`).toBeGreaterThan(
          a.r + b.r,
        );
      }
    }
  });
});
