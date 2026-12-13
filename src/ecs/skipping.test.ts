import { describe, expect, it } from 'vitest';
import { FIREPIT, shoreDistance, SKIP_THROW, SKIP_STONES } from '../systems/layout';
import { createClearing, teleport, type Clearing } from './clearing';
import type { GameEvent, Transform } from './components';
import { CLEARING_SYSTEMS } from './systems';
import { interact } from './systems/interaction';
import {
  enterSkipping,
  isSkipping,
  throwFromDrag,
  throwStone,
  type ThrowSpec,
} from './systems/stoneSkip';
import { wildlifeOdds } from './systems/wildlife';
import { SystemRunner, type Entity } from './world';

interface Sim {
  c: Clearing;
  runner: SystemRunner<Clearing['world']>;
  events: GameEvent[];
  run(seconds: number, each?: () => void): void;
  pos(e: Entity): Transform;
}

function sim(opts: Parameters<typeof createClearing>[0] = {}): Sim {
  const c = createClearing(opts);
  const runner = new SystemRunner(c.world, CLEARING_SYSTEMS);
  const events: GameEvent[] = [];
  return {
    c,
    runner,
    events,
    run(seconds, each) {
      const steps = Math.round(seconds / runner.step);
      for (let i = 0; i < steps; i++) {
        runner.tick();
        events.push(...c.world.drain());
        each?.();
      }
    },
    pos(e) {
      const t = c.world.get(e, 'transform');
      if (!t) throw new Error(`entity ${e} has no transform`);
      return t;
    },
  };
}

function skips(s: Sim): GameEvent[] {
  return s.events.filter((e) => e.type === 'stone-skip');
}
function sunk(s: Sim): Extract<GameEvent, { type: 'stone-sunk' }>[] {
  return s.events.filter(
    (e): e is Extract<GameEvent, { type: 'stone-sunk' }> => e.type === 'stone-sunk',
  );
}
function thrown(s: Sim, spec: ThrowSpec): void {
  throwStone(s.c.world, s.c.player, spec);
}

const FLAT: ThrowSpec = { speed: 12, launch: (6 * Math.PI) / 180, aim: 0 };
const STEEP: ThrowSpec = { speed: 12, launch: (38 * Math.PI) / 180, aim: 0 };

describe('skipping stones interaction', () => {
  it('offers the skip stance within reach of the stone pile', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, SKIP_STONES.x, SKIP_STONES.z);
    expect(interact(s.c.world, s.c.props.stones)).toEqual({ type: 'skip' });
  });

  it('steps the player up to the lake-facing stance and back out on a push', () => {
    const s = sim();
    teleport(s.c.world, s.c.player, SKIP_STONES.x, SKIP_STONES.z);
    enterSkipping(s.c.world, s.c.player);
    expect(isSkipping(s.c.world, s.c.player)).toBe(true);
    const p = s.pos(s.c.player);
    expect(p.x).toBeCloseTo(SKIP_THROW.x);
    expect(p.z).toBeCloseTo(SKIP_THROW.z);
    expect(p.heading).toBeCloseTo(SKIP_THROW.heading);
    // A brush of the thumbstick isn't enough; a real push ends the stance.
    s.c.world.res.intent.x = 0.2;
    s.run(0.3);
    expect(isSkipping(s.c.world, s.c.player)).toBe(true);
    s.c.world.res.intent.x = 1;
    s.run(0.3);
    expect(isSkipping(s.c.world, s.c.player)).toBe(false);
  });
});

describe('throwFromDrag', () => {
  it('pulling down-and-back gives a flat, fast throw', () => {
    const spec = throwFromDrag(0, 180);
    expect(spec.speed).toBeGreaterThan(11);
    expect(spec.launch).toBeLessThan((8 * Math.PI) / 180);
  });

  it('pulling up lobs it steeply; sideways drag aims', () => {
    const up = throwFromDrag(0, -180);
    expect(up.launch).toBeGreaterThan((28 * Math.PI) / 180);
    const left = throwFromDrag(-160, 100);
    expect(left.aim).toBeLessThan(-(15 * Math.PI) / 180);
    const right = throwFromDrag(160, 100);
    expect(right.aim).toBeGreaterThan((15 * Math.PI) / 180);
  });

  it('a quick release adds wrist-snap speed', () => {
    const slow = throwFromDrag(120, 120, 0);
    const flick = throwFromDrag(120, 120, 2400);
    expect(flick.speed).toBeGreaterThan(slow.speed);
  });
});

describe('stone skipping physics', () => {
  const stance = (s: Sim) => {
    teleport(s.c.world, s.c.player, SKIP_STONES.x, SKIP_STONES.z);
    enterSkipping(s.c.world, s.c.player);
  };

  it('a flat, fast throw skips across the water then plunks', () => {
    const s = sim();
    stance(s);
    thrown(s, FLAT);
    s.run(8);
    expect(skips(s).length).toBeGreaterThanOrEqual(3);
    const end = sunk(s);
    expect(end).toHaveLength(1);
    expect(end[0]?.water).toBe(true);
    expect(end[0]?.skips).toBe(skips(s).length);
    expect(s.c.world.query('stone')).toHaveLength(0);
  });

  it('each skip lands on open water', () => {
    const s = sim();
    stance(s);
    thrown(s, FLAT);
    s.run(8);
    for (const e of skips(s)) {
      if (e.type === 'stone-skip') expect(shoreDistance(e.x, e.z)).toBeLessThan(0);
    }
    expect(skips(s).length).toBeGreaterThan(0);
  });

  it('a steep throw plunks straight in with no skips', () => {
    const s = sim();
    stance(s);
    thrown(s, STEEP);
    s.run(6);
    expect(skips(s)).toHaveLength(0);
    const end = sunk(s);
    expect(end).toHaveLength(1);
    expect(end[0]).toMatchObject({ skips: 0, water: true });
  });

  it('a stone thrown back at the shore just thuds', () => {
    const s = sim();
    stance(s);
    thrown(s, { speed: 9, launch: (25 * Math.PI) / 180, aim: Math.PI });
    s.run(4);
    const end = sunk(s);
    expect(end).toHaveLength(1);
    expect(end[0]?.water).toBe(false);
  });

  it('does nothing without the stance', () => {
    const s = sim();
    expect(throwStone(s.c.world, s.c.player, FLAT)).toBeUndefined();
    s.run(2);
    expect(s.c.world.query('stone')).toHaveLength(0);
  });
});

describe('wildlife odds', () => {
  it('summer invites the fullest evening; winter is nearly bare', () => {
    const summer = wildlifeOdds('summer');
    const winter = wildlifeOdds('winter');
    expect(summer.fireflies).toBeGreaterThan(winter.fireflies);
    expect(summer.loons).toBeGreaterThan(winter.loons);
    expect(winter.loons).toBe(0);
    expect(winter.fireflies).toBe(0);
  });

  it('rain sends the birds and fireflies away but the deer still come', () => {
    const rain = wildlifeOdds('summer', { sky: 'rain' });
    expect(rain.fireflies).toBe(0);
    expect(rain.birds).toBeLessThan(wildlifeOdds('summer').birds);
    expect(rain.deer).toBeGreaterThan(0);
  });
});

describe('ambient wildlife', () => {
  const kinds = (s: Sim) =>
    [...s.c.world.each('critter')].reduce<Record<string, number>>((m, [, c]) => {
      m[c.kind] = (m[c.kind] ?? 0) + 1;
      return m;
    }, {});

  it('loons drift on open water and call out now and then', () => {
    const s = sim({ seed: 4 });
    let wet = false;
    s.run(50, () => {
      for (const [e, c] of s.c.world.each('critter')) {
        if (c.kind === 'loon' && shoreDistance(s.pos(e).x, s.pos(e).z) < 0) wet = true;
      }
    });
    const have = kinds(s);
    expect(have.loon).toBe(2); // day 1 is spring
    expect(wet).toBe(true);
    expect(s.events.some((e) => e.type === 'critter-call')).toBe(true);
    expect(have.deer ?? 0).toBe(0); // no deer before dusk
    expect(have.firefly ?? 0).toBe(0);
  });

  it('birds flit between perches during the day', () => {
    const s = sim({ seed: 7 });
    let flew = false;
    s.run(30, () => {
      for (const [, c] of s.c.world.each('critter')) {
        if (c.kind === 'bird' && c.mode === 'flying') flew = true;
      }
    });
    expect(kinds(s).bird).toBeGreaterThanOrEqual(3);
    expect(flew).toBe(true);
  });

  it('deer and fireflies appear at dusk, then melt away at dawn', () => {
    const s = sim({ seed: 11 });
    s.run(1);
    expect(kinds(s).deer ?? 0).toBe(0);
    s.c.world.res.today.ate = true; // supper eaten: dusk falls
    s.run(1);
    const dusk = kinds(s);
    expect(dusk.deer).toBeGreaterThanOrEqual(1);
    expect(dusk.firefly).toBeGreaterThanOrEqual(8);
    const nearFire = [...s.c.world.each('critter')].every(([e, c]) => {
      if (c.kind !== 'firefly') return true;
      const t = s.pos(e);
      return Math.hypot(t.x - FIREPIT.x, t.z - FIREPIT.z) < 8;
    });
    expect(nearFire).toBe(true);
    s.c.world.res.today.ate = false; // morning
    s.run(30);
    expect(kinds(s).deer ?? 0).toBe(0);
    expect(kinds(s).firefly ?? 0).toBe(0);
  });
});
