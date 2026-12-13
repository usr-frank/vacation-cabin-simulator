import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InputController } from './input';

type Handler = (e: unknown) => void;

/** A minimal event target: records listeners and lets a test fire them. */
function target() {
  const handlers = new Map<string, Handler[]>();
  return {
    handlers,
    addEventListener(type: string, fn: Handler) {
      handlers.set(type, [...(handlers.get(type) ?? []), fn]);
    },
    removeEventListener() {},
    fire(type: string, e: unknown = {}) {
      for (const fn of handlers.get(type) ?? []) fn(e);
    },
  };
}

const touch = (type: string, id: number, x: number, y: number, isPrimary: boolean) => ({
  type,
  pointerId: id,
  pointerType: 'touch',
  isPrimary,
  clientX: x,
  clientY: y,
});

let win: ReturnType<typeof target> & { innerWidth: number; innerHeight: number };

beforeEach(() => {
  win = Object.assign(target(), { innerWidth: 800, innerHeight: 400 });
  (globalThis as { window?: unknown }).window = win;
});

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

function controller() {
  const el = Object.assign(target(), { setPointerCapture() {} });
  const joystick = {
    querySelector: () => null,
    style: { transform: '' },
    classList: { add() {}, remove() {} },
  };
  const taps: [number, number][] = [];
  const input = new InputController({
    element: el as unknown as HTMLElement,
    joystick: joystick as unknown as HTMLElement,
    onTap: (x, y) => taps.push([x, y]),
  });
  return { el, input, taps };
}

describe('touch input on iOS', () => {
  it('walks with the left thumbstick and stops on release', () => {
    const { el, input } = controller();
    el.fire('pointerdown', touch('pointerdown', 1, 100, 300, true));
    el.fire('pointermove', touch('pointermove', 1, 100, 250, true));
    expect(input.consume().move.y).toBeGreaterThan(0.8);
    el.fire('pointerup', touch('pointerup', 1, 100, 250, true));
    expect(input.consume().move).toEqual({ x: 0, y: 0 });
  });

  it('drops a thumbstick whose pointerup was lost, so a new touch takes over', () => {
    const { el, input } = controller();
    el.fire('pointerdown', touch('pointerdown', 1, 100, 300, true));
    el.fire('pointermove', touch('pointermove', 1, 100, 250, true));
    // iOS swallowed the pointerup (a system swipe): the next first finger is the stick.
    el.fire('pointerdown', touch('pointerdown', 2, 120, 300, true));
    expect(input.consume().move).toEqual({ x: 0, y: 0 }); // no ghost walking
    el.fire('pointermove', touch('pointermove', 2, 170, 300, true));
    expect(input.consume().move.x).toBeGreaterThan(0.8); // and it steers
  });

  it('keeps a held thumbstick when a second finger looks around', () => {
    const { el, input } = controller();
    el.fire('pointerdown', touch('pointerdown', 1, 100, 300, true));
    el.fire('pointermove', touch('pointermove', 1, 100, 250, true));
    el.fire('pointerdown', touch('pointerdown', 2, 600, 200, false));
    el.fire('pointermove', touch('pointermove', 2, 640, 200, false));
    const s = input.consume();
    expect(s.move.y).toBeGreaterThan(0.8);
    expect(s.look.x).toBe(40);
  });

  it('lets go of everything when the app loses focus', () => {
    const { el, input } = controller();
    el.fire('pointerdown', touch('pointerdown', 1, 100, 300, true));
    el.fire('pointermove', touch('pointermove', 1, 100, 250, true));
    win.fire('keydown', { code: 'KeyW' });
    win.fire('blur');
    expect(input.consume().move).toEqual({ x: 0, y: 0 });
  });

  it('still taps to interact on the right side', () => {
    const { el, taps } = controller();
    el.fire('pointerdown', touch('pointerdown', 3, 600, 200, true));
    el.fire('pointerup', touch('pointerup', 3, 602, 201, true));
    expect(taps).toEqual([[602, 201]]);
  });
});
