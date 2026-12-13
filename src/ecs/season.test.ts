import { describe, expect, it } from 'vitest';
import { clearYardPatch } from '../systems/chores';
import { createGrounds } from '../systems/grounds';
import {
  CABIN_COLLIDERS,
  GROUND_COLLIDERS,
  inWater,
  YARD_PATCHES,
  type Rect,
} from '../systems/layout';
import { DAYS_PER_SEASON } from '../systems/season';
import { createInitialState } from '../systems/state';
import { weatherOn } from '../systems/weather';
import { YARD_PATCH_IDS } from '../systems/yard';
import { createClearing, teleport } from './clearing';
import { syncSeason } from './season';
import { CLEARING_SYSTEMS } from './systems';
import { interact } from './systems/interaction';
import { SystemRunner } from './world';

const WINTER = DAYS_PER_SEASON * 3 + 5;
const AUTUMN = DAYS_PER_SEASON * 2 + 5;

const inside = (r: Rect, x: number, z: number, m = 0): boolean =>
  x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m;

function winterGrounds() {
  const yard = { pending: ['front-path' as const, 'woodpile' as const], doneToday: 0 };
  return { ...createGrounds(), yard };
}

function winterClearing() {
  const c = createClearing({ day: WINTER, grounds: winterGrounds() });
  return { c, runner: new SystemRunner(c.world, CLEARING_SYSTEMS) };
}

describe('yard patch spots', () => {
  it('sit on dry ground, clear of the cabin, the shed and the lean-to', () => {
    for (const id of YARD_PATCH_IDS) {
      const { x, z, r } = YARD_PATCHES[id];
      expect(inWater(x, z), id).toBe(false);
      for (const box of [...CABIN_COLLIDERS, ...GROUND_COLLIDERS]) {
        expect(inside(box, x, z, r * 0.5), id).toBe(false);
      }
    }
  });
});

describe('the season in the simulation', () => {
  it('mirrors the season, the weather and the pending piles', () => {
    const { c } = winterClearing();
    expect(c.world.res.season).toBe('winter');
    expect(c.world.res.weather).toEqual(weatherOn(WINTER));
    expect(c.world.res.yardPending).toEqual(['front-path', 'woodpile']);
  });

  it('only lets you tap the patches that still have a pile', () => {
    const { c } = winterClearing();
    expect(c.world.has(c.yard['front-path'], 'interactable')).toBe(true);
    expect(c.world.has(c.yard['woodpile'], 'interactable')).toBe(true);
    expect(c.world.has(c.yard['firepit'], 'interactable')).toBe(false);
    expect(c.world.get(c.yard['front-path'], 'interactable')?.label).toBe('snow mound');
  });

  it('has no piles in spring or summer, and calls autumn piles leaves', () => {
    const spring = createClearing({ day: 3 });
    expect(spring.world.res.yardPending).toEqual([]);
    for (const e of Object.values(spring.yard))
      expect(spring.world.has(e, 'interactable')).toBe(false);
    const grounds = { ...createGrounds(), yard: { pending: ['shed-door' as const], doneToday: 0 } };
    const autumn = createClearing({ day: AUTUMN, grounds });
    expect(autumn.world.get(autumn.yard['shed-door'], 'interactable')?.label).toBe('leaf pile');
    // A leftover pile in a save from another season is ignored rather than shown.
    syncSeason(autumn.world, 3, grounds.yard);
    expect(autumn.world.res.yardPending).toEqual([]);
    expect(autumn.world.has(autumn.yard['shed-door'], 'interactable')).toBe(false);
  });

  it('reaches, clears and removes a pile, end to end', () => {
    const { c, runner } = winterClearing();
    const spot = YARD_PATCHES['front-path'];
    teleport(c.world, c.player, spot.x, spot.z - 1);
    runner.tick();
    expect(c.world.res.focus).toBe(c.yard['front-path']);
    const outcome = interact(c.world, c.yard['front-path']);
    expect(outcome).toEqual({ type: 'yard', patch: 'front-path' });
    const state = { ...createInitialState(), day: WINTER, grounds: winterGrounds() };
    const result = clearYardPatch(state, 'front-path');
    syncSeason(c.world, result.state.day, result.state.grounds.yard);
    expect(c.world.res.yardPending).toEqual(['woodpile']);
    expect(c.world.has(c.yard['front-path'], 'interactable')).toBe(false);
  });

  it('says to walk closer from far away', () => {
    const { c } = winterClearing();
    teleport(c.world, c.player, 0, 9);
    expect(interact(c.world, c.yard['woodpile'])).toMatchObject({
      type: 'too-far',
      label: 'snow mound',
    });
  });
});
