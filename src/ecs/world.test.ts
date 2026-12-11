import { describe, expect, it } from 'vitest';
import { EcsWorld, SystemRunner } from './world';

interface C {
  pos: { x: number };
  vel: { x: number };
  tag: true;
}

const make = () => new EcsWorld<C, { steps: number }, string>({ steps: 0 });

describe('EcsWorld', () => {
  it('creates entities with components and queries them', () => {
    const w = make();
    const a = w.create();
    const b = w.create();
    w.add(a, 'pos', { x: 1 });
    w.add(a, 'vel', { x: 2 });
    w.add(b, 'pos', { x: 5 });
    expect(w.query('pos')).toEqual([a, b]);
    expect(w.query('pos', 'vel')).toEqual([a]);
    expect(w.query('tag')).toEqual([]);
    expect(w.get(a, 'vel')).toEqual({ x: 2 });
    expect(w.has(b, 'vel')).toBe(false);
  });

  it('removes components and destroys entities', () => {
    const w = make();
    const a = w.create();
    w.add(a, 'pos', { x: 1 });
    w.add(a, 'tag', true);
    w.remove(a, 'tag');
    expect(w.query('tag')).toEqual([]);
    w.destroy(a);
    expect(w.isAlive(a)).toBe(false);
    expect(w.get(a, 'pos')).toBeUndefined();
    expect(w.entityCount).toBe(0);
    expect(() => w.add(a, 'pos', { x: 0 })).toThrow();
  });

  it('never reuses entity ids', () => {
    const w = make();
    const a = w.create();
    w.destroy(a);
    expect(w.create()).not.toBe(a);
  });

  it('queues and drains events', () => {
    const w = make();
    w.emit('hello');
    w.emit('there');
    expect(w.drain()).toEqual(['hello', 'there']);
    expect(w.drain()).toEqual([]);
  });
});

describe('SystemRunner', () => {
  it('runs systems in order at a fixed step and returns the blend factor', () => {
    const w = make();
    const order: string[] = [];
    const runner = new SystemRunner(w, [
      (world, dt) => {
        order.push('a');
        world.res.steps++;
        expect(dt).toBeCloseTo(1 / 60);
      },
      () => order.push('b'),
    ]);
    const alpha = runner.advance(2.5 / 60);
    expect(w.res.steps).toBe(2);
    expect(order).toEqual(['a', 'b', 'a', 'b']);
    expect(alpha).toBeCloseTo(0.5);
  });

  it('is frame-rate independent', () => {
    const at30 = make();
    const at120 = make();
    const count = (w: ReturnType<typeof make>) => () => void w.res.steps++;
    const r30 = new SystemRunner(at30, [count(at30)]);
    const r120 = new SystemRunner(at120, [count(at120)]);
    for (let i = 0; i < 30; i++) r30.advance(1 / 30);
    for (let i = 0; i < 120; i++) r120.advance(1 / 120);
    expect(Math.abs(at30.res.steps - at120.res.steps)).toBeLessThanOrEqual(1);
    expect(at30.res.steps).toBeGreaterThanOrEqual(59);
  });

  it('drops time after a long stall instead of spiralling', () => {
    const w = make();
    const runner = new SystemRunner(w, [() => void w.res.steps++]);
    runner.advance(10);
    expect(w.res.steps).toBe(5);
    runner.advance(0);
    expect(w.res.steps).toBeLessThanOrEqual(6);
  });
});
