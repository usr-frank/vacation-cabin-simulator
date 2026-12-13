import { describe, expect, it } from 'vitest';
import {
  canPaddle,
  CANOE,
  CANOE_LANDING,
  COVE,
  DOCK,
  FISH_SPOT,
  inWater,
  onDock,
  shoreDistance,
} from '../systems/layout';
import { createClearing, teleport, type Clearing } from './clearing';
import type { GameEvent } from './components';
import { CLEARING_SYSTEMS } from './systems';
import { enterFishing, isFishing, stopFishing, tapFishing } from './systems/fishing';
import { interact } from './systems/interaction';
import { boardCanoe, isPaddling, returnToDock } from './systems/paddle';
import { SystemRunner } from './world';

function sim(opts: Parameters<typeof createClearing>[0] = {}) {
  const c: Clearing = createClearing(opts);
  const runner = new SystemRunner(c.world, CLEARING_SYSTEMS);
  const events: GameEvent[] = [];
  return {
    c,
    events,
    run(seconds: number) {
      for (let i = 0; i < Math.round(seconds / runner.step); i++) {
        runner.tick();
        events.push(...c.world.drain());
      }
    },
    me: () => {
      const t = c.world.get(c.player, 'transform');
      if (!t) throw new Error('no player');
      return t;
    },
  };
}

describe('the cove and the dock spots', () => {
  it('has a landing, a canoe and a fishing spot on the dock, with open water beyond', () => {
    expect(onDock(CANOE_LANDING.x, CANOE_LANDING.z)).toBe(true);
    expect(onDock(FISH_SPOT.x, FISH_SPOT.z)).toBe(true);
    expect(inWater(CANOE.x, CANOE.z)).toBe(true);
    expect(canPaddle(CANOE.x, CANOE.z)).toBe(true); // the canoe can float away from its mooring
    expect(canPaddle(COVE.x, COVE.z)).toBe(true);
    expect(canPaddle(DOCK.x, DOCK.z0 + 2)).toBe(false); // never through the dock
    expect(canPaddle(0, 0)).toBe(false); // never on land
    expect(canPaddle(COVE.x + COVE.r + 5, COVE.z)).toBe(false); // nor beyond the cove
    expect(shoreDistance(FISH_SPOT.x, FISH_SPOT.z + 5.5)).toBeLessThan(-1.5);
  });
});

describe('the canoe', () => {
  it('is tapped from the dock and carries the player out over the water', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, CANOE_LANDING.x, CANOE_LANDING.z);
    s.run(0.1);
    expect(interact(s.c.world, s.c.props.canoe)).toEqual({ type: 'paddle' });
    boardCanoe(s.c.world, s.c.player);
    expect(isPaddling(s.c.world, s.c.player)).toBe(true);
    expect(s.c.world.res.canoe.boarded).toBe(true);
    s.c.world.res.intent.z = 1; // the stick pushes the bow toward the lake
    s.run(8);
    expect(s.me().z).toBeGreaterThan(CANOE.z + 3);
    expect(s.c.world.res.canoe.z).toBeCloseTo(s.me().z, 5);
    expect(canPaddle(s.me().x, s.me().z)).toBe(true);
    expect(s.events.some((e) => e.type === 'oar-dip')).toBe(true);
  });

  it('turns gently, never faster than a calm bow turn', () => {
    const s = sim();
    boardCanoe(s.c.world, s.c.player);
    s.c.world.res.intent.x = 1; // the stick points east, 90° from the bow
    s.run(0.5);
    expect(s.c.world.res.canoe.heading).toBeGreaterThan(0.2);
    expect(s.c.world.res.canoe.heading).toBeLessThan(1.0);
  });

  it('glides to a stop, and the shore, the dock and the cove edge hold it in', () => {
    const s = sim();
    boardCanoe(s.c.world, s.c.player);
    s.c.world.res.intent.z = 1;
    s.run(5);
    s.c.world.res.intent.z = 0;
    const before = s.me().z;
    s.run(1);
    expect(s.me().z).toBeGreaterThan(before); // still gliding
    s.run(12);
    const rest = s.me().z;
    s.run(2);
    expect(Math.abs(s.me().z - rest)).toBeLessThan(0.05); // at rest
    // Paddling hard toward the shore never leaves the water.
    s.c.world.res.intent.z = -1;
    s.run(40);
    expect(canPaddle(s.me().x, s.me().z)).toBe(true);
    s.c.world.res.intent.x = 1;
    s.c.world.res.intent.z = 0;
    s.run(60);
    expect(canPaddle(s.me().x, s.me().z)).toBe(true);
  });

  it('returns to the dock whenever asked, from anywhere', () => {
    const s = sim();
    boardCanoe(s.c.world, s.c.player);
    s.c.world.res.intent.z = 1;
    s.run(10);
    returnToDock(s.c.world, s.c.player);
    expect(isPaddling(s.c.world, s.c.player)).toBe(false);
    expect(s.c.world.res.canoe).toMatchObject({ x: CANOE.x, z: CANOE.z, boarded: false });
    expect(onDock(s.me().x, s.me().z)).toBe(true);
    s.c.world.res.intent.z = 0;
    s.run(1);
    expect(onDock(s.me().x, s.me().z)).toBe(true);
  });
});

describe('fishing off the dock', () => {
  it('casts, waits, tugs and reels in a catch, as often as you like', () => {
    const s = sim({ day: 35 });
    teleport(s.c.world, s.c.player, DOCK.x, DOCK.z1 - 3);
    s.run(0.1);
    expect(interact(s.c.world, s.c.props.rod)).toEqual({ type: 'fish' });
    enterFishing(s.c.world, s.c.player);
    expect(isFishing(s.c.world, s.c.player)).toBe(true);
    expect(tapFishing(s.c.world, s.c.player)).toEqual({ type: 'cast' });
    s.events.push(...s.c.world.drain()); // events from a tap arrive between steps
    expect(s.events.some((e) => e.type === 'fish-cast')).toBe(true);
    expect(tapFishing(s.c.world, s.c.player)).toEqual({ type: 'wait' });
    s.run(4);
    expect(tapFishing(s.c.world, s.c.player)).toEqual({ type: 'wait' }); // quiet still
    s.run(11);
    expect(s.c.world.get(s.c.player, 'fishing')?.phase).toBe('bite');
    expect(s.events.some((e) => e.type === 'fish-bite')).toBe(true);
    s.run(30); // a bite waits patiently: no fail state
    expect(s.c.world.get(s.c.player, 'fishing')?.phase).toBe('bite');
    const caught = tapFishing(s.c.world, s.c.player);
    expect(caught.type).toBe('caught');
    expect(['trout', 'perch', 'sunfish']).toContain(caught.type === 'caught' ? caught.kind : '');
    s.events.push(...s.c.world.drain());
    expect(s.events.some((e) => e.type === 'fish-caught')).toBe(true);
    expect(s.c.world.get(s.c.player, 'fishing')?.phase).toBe('idle');
    expect(tapFishing(s.c.world, s.c.player)).toEqual({ type: 'cast' }); // cast again
  });

  it('puts the rod down when the player walks away, with nothing caught', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, DOCK.x, DOCK.z1 - 3);
    enterFishing(s.c.world, s.c.player);
    tapFishing(s.c.world, s.c.player);
    s.c.world.res.intent.z = -1;
    s.run(0.5);
    expect(isFishing(s.c.world, s.c.player)).toBe(false);
    expect(s.events.some((e) => e.type === 'fish-caught')).toBe(false);
    stopFishing(s.c.world, s.c.player); // harmless when already down
  });

  it('keeps the stance still at the end of the dock until the player walks away', () => {
    const s = sim();
    enterFishing(s.c.world, s.c.player);
    s.run(1);
    expect(s.me().x).toBeCloseTo(FISH_SPOT.x, 2);
    expect(s.me().z).toBeCloseTo(FISH_SPOT.z, 2);
    expect(s.me().heading).toBeCloseTo(FISH_SPOT.heading, 2);
  });

  it('is repeatable and fair: the same seed gives the same fish', () => {
    const a = sim({ seed: 7, day: 100 });
    const b = sim({ seed: 7, day: 100 });
    const kinds = (s: ReturnType<typeof sim>): string[] => {
      const out: string[] = [];
      enterFishing(s.c.world, s.c.player);
      for (let i = 0; i < 4; i++) {
        tapFishing(s.c.world, s.c.player);
        s.run(16);
        const r = tapFishing(s.c.world, s.c.player);
        if (r.type === 'caught') out.push(r.kind);
      }
      return out;
    };
    expect(kinds(a)).toEqual(kinds(b));
  });
});

describe('dawn ends at the water', () => {
  it('announces the day has begun once the player stands on the dock, paddles or fishes', () => {
    const s = sim();
    s.c.world.res.today = { ...s.c.world.res.today, dawn: true };
    s.run(0.5);
    expect(s.events.filter((e) => e.type === 'dawn-over')).toHaveLength(0);
    teleport(s.c.world, s.c.player, DOCK.x, DOCK.z0 + 2);
    s.run(0.2);
    expect(s.events.some((e) => e.type === 'dawn-over')).toBe(true);
    const quiet = sim();
    teleport(quiet.c.world, quiet.c.player, DOCK.x, DOCK.z0 + 2);
    quiet.run(0.5); // not dawn: nothing to announce
    expect(quiet.events.some((e) => e.type === 'dawn-over')).toBe(false);
  });
});

describe('highlights on the water', () => {
  it('never lights up the canoe the player is sitting in', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, CANOE_LANDING.x, CANOE_LANDING.z);
    s.run(0.1);
    expect(interact(s.c.world, s.c.props.canoe).type).toBe('paddle'); // in reach from the dock
    boardCanoe(s.c.world, s.c.player);
    for (let i = 0; i < 20; i++) {
      s.run(0.1);
      expect(s.c.world.res.focus).not.toBe(s.c.props.canoe); // it is right underneath
    }
  });
});
