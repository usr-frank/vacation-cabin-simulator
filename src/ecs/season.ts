// Mirrors the calendar's season and weather, and the yard's leaf piles and snow
// mounds, into the simulation. Pure: the save (`day`, `grounds.yard`) is the source of
// truth; nothing here runs on a timer. Other systems (wildlife, views, audio) read only
// `world.res.season`, `world.res.weather` and `world.res.yardPending`.

import { seasonOf } from '../systems/season';
import { heightAt, YARD_PATCHES } from '../systems/layout';
import { weatherOn } from '../systems/weather';
import { YARD_PATCH_IDS, yardKind, type YardPatchId, type YardState } from '../systems/yard';
import { transformAt, type ClearingWorld } from './components';
import type { Entity } from './world';

/** Metres from a pile: close enough to swing a rake or a shovel. */
export const YARD_REACH = 2.2;

export type YardPatches = Record<YardPatchId, Entity>;

/** Spawns one entity per yard patch. They only become tappable while a pile is on them. */
export function spawnYardPatches(world: ClearingWorld): YardPatches {
  const out = {} as YardPatches;
  for (const id of YARD_PATCH_IDS) {
    const spot = YARD_PATCHES[id];
    const e = world.create();
    world.add(e, 'yardPatch', { id });
    world.add(e, 'transform', transformAt(spot.x, spot.z, 0, heightAt(spot.x, spot.z)));
    out[id] = e;
  }
  return out;
}

/** What to call a pile in the tap hint and the focus label. */
export function pileLabel(season: ReturnType<typeof seasonOf>): string {
  return yardKind(season) === 'shovel' ? 'snow mound' : 'leaf pile';
}

/** Mirrors the season, the day's weather and the pending piles into the world. */
export function syncSeason(world: ClearingWorld, day: number, yard: YardState): void {
  const season = seasonOf(day);
  world.res.season = season;
  world.res.weather = weatherOn(day);
  const raking = yardKind(season) !== null;
  world.res.yardPending = raking ? [...yard.pending] : [];
  for (const [e, patch] of world.each('yardPatch')) {
    if (world.res.yardPending.includes(patch.id)) {
      world.add(e, 'interactable', {
        label: pileLabel(season),
        reach: YARD_REACH,
        action: { type: 'yard', patch: patch.id },
      });
    } else {
      world.remove(e, 'interactable');
    }
  }
}
