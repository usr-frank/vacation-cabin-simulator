import { capturePointer } from './pointer';

// Unified input: floating left thumbstick + right-side drag-to-look on touch,
// WASD + drag-to-look on desktop. No pointer lock required (iOS Safari has none).

export interface InputState {
  /** -1..1, x = strafe right, y = forward. */
  move: { x: number; y: number };
  /** CSS pixels dragged since the last consume(). */
  look: { x: number; y: number };
  /** While in throw mode: the pull-back drag in flight, as a vector from touch-down (px). */
  pull: { dx: number; dy: number } | null;
  /** Fired once when a throw drag ends: its vector plus the flick's release speed (px/s). */
  release: { dx: number; dy: number; flick: number } | null;
}

export interface InputOptions {
  element: HTMLElement;
  joystick: HTMLElement;
  onTap: (clientX: number, clientY: number) => void;
}

const JOYSTICK_RADIUS = 56;
const TAP_MAX_MOVE = 10;
const TAP_MAX_MS = 300;

interface LookPointer {
  id: number;
  lastX: number;
  lastY: number;
  startX: number;
  startY: number;
  startTime: number;
}

/** A throw drag (pull-and-flick): like a look pointer, plus recent positions to time the flick. */
interface ThrowPointer extends LookPointer {
  samples: { t: number; x: number; y: number }[];
}

/** Window (ms) over which the flick's release speed is measured. */
const FLICK_WINDOW = 130;

export class InputController {
  private readonly state: InputState = {
    move: { x: 0, y: 0 },
    look: { x: 0, y: 0 },
    pull: null,
    release: null,
  };
  private readonly keys = new Set<string>();
  private stick: { id: number; originX: number; originY: number } | undefined;
  private lookPtr: LookPointer | undefined;
  private throwPtr: ThrowPointer | undefined;
  private released: { dx: number; dy: number; flick: number } | null = null;
  private throwMode = false;
  private readonly knob: HTMLElement | null;
  private readonly abort = new AbortController();
  private enabled = true;

  constructor(private readonly opts: InputOptions) {
    this.knob = opts.joystick.querySelector<HTMLElement>('.joystick-knob');
    const { signal } = this.abort;
    const el = opts.element;
    el.addEventListener('pointerdown', (e) => this.onDown(e), { signal });
    el.addEventListener('pointermove', (e) => this.onMove(e), { signal });
    el.addEventListener('pointerup', (e) => this.onUp(e), { signal });
    el.addEventListener('pointercancel', (e) => this.onUp(e), { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.enabled) this.keys.add(e.code);
      },
      { signal },
    );
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    // Switching apps, a system swipe or an alert can swallow the pointerup: let go of
    // every held key and touch, so the player never keeps walking on their own.
    window.addEventListener('blur', () => this.releaseAll(), { signal });
    if (typeof document !== 'undefined') {
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden) this.releaseAll();
        },
        { signal },
      );
    }
  }

  /** Disabled while another screen (e.g. the character creator) owns the canvas. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.releaseAll();
  }

  /** Lets go of every held key, the thumbstick, a look drag and a throw in progress. */
  private releaseAll(): void {
    this.keys.clear();
    this.releasePointers();
    this.released = null;
    this.state.look.x = this.state.look.y = 0;
  }

  private releasePointers(): void {
    this.stick = undefined;
    this.lookPtr = undefined;
    this.throwPtr = undefined;
    this.state.move.x = this.state.move.y = 0;
    this.opts.joystick.classList.remove('active');
  }

  /**
   * Throw mode (the stone-skipping stance): right-side and mouse drags pull back a
   * throw instead of turning the camera. The left thumbstick still works, so a
   * push on it is how the player walks away.
   */
  setThrowMode(on: boolean): void {
    this.throwMode = on;
    if (!on) {
      this.throwPtr = undefined;
      this.released = null;
    }
  }

  /** Returns the current input and resets per-frame look deltas. */
  consume(): InputState {
    const kx = this.axis('KeyD', 'ArrowRight') - this.axis('KeyA', 'ArrowLeft');
    const ky = this.axis('KeyW', 'ArrowUp') - this.axis('KeyS', 'ArrowDown');
    const throwPtr = this.throwPtr;
    const out: InputState = {
      move: this.stick ? { ...this.state.move } : normalize(kx, ky),
      look: { ...this.state.look },
      pull: throwPtr
        ? { dx: throwPtr.lastX - throwPtr.startX, dy: throwPtr.lastY - throwPtr.startY }
        : null,
      release: this.released,
    };
    this.state.look.x = 0;
    this.state.look.y = 0;
    this.released = null;
    return out;
  }

  dispose(): void {
    this.abort.abort();
  }

  private axis(...codes: string[]): number {
    return codes.some((c) => this.keys.has(c)) ? 1 : 0;
  }

  private onDown(e: PointerEvent): void {
    if (!this.enabled) return;
    // A primary pointer going down means no other finger (or button) is held: any
    // pointer still tracked lost its pointerup/pointercancel and is stale. Without this
    // a stale thumbstick keeps the player walking and ignores every new left-side touch.
    if (e.isPrimary) this.releasePointers();
    capturePointer(this.opts.element, e.pointerId);
    const leftHalf = e.clientX < window.innerWidth / 2;
    if (e.pointerType === 'touch' && leftHalf && !this.stick) {
      this.stick = { id: e.pointerId, originX: e.clientX, originY: e.clientY };
      this.opts.joystick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.opts.joystick.classList.add('active');
      this.setKnob(0, 0);
      return;
    }
    if (this.throwMode) {
      if (!this.throwPtr) {
        this.throwPtr = {
          id: e.pointerId,
          lastX: e.clientX,
          lastY: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          startTime: performance.now(),
          samples: [{ t: performance.now(), x: e.clientX, y: e.clientY }],
        };
      }
      return;
    }
    if (!this.lookPtr) {
      this.lookPtr = {
        id: e.pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
      };
    }
  }

  private onMove(e: PointerEvent): void {
    if (this.stick?.id === e.pointerId) {
      let dx = e.clientX - this.stick.originX;
      let dy = e.clientY - this.stick.originY;
      const len = Math.hypot(dx, dy);
      if (len > JOYSTICK_RADIUS) {
        dx = (dx / len) * JOYSTICK_RADIUS;
        dy = (dy / len) * JOYSTICK_RADIUS;
      }
      this.state.move.x = dx / JOYSTICK_RADIUS;
      this.state.move.y = -dy / JOYSTICK_RADIUS;
      this.setKnob(dx, dy);
    } else if (this.lookPtr?.id === e.pointerId) {
      this.state.look.x += e.clientX - this.lookPtr.lastX;
      this.state.look.y += e.clientY - this.lookPtr.lastY;
      this.lookPtr.lastX = e.clientX;
      this.lookPtr.lastY = e.clientY;
    } else if (this.throwPtr?.id === e.pointerId) {
      this.throwPtr.lastX = e.clientX;
      this.throwPtr.lastY = e.clientY;
      const s = this.throwPtr.samples;
      s.push({ t: performance.now(), x: e.clientX, y: e.clientY });
      while (s.length > 1 && (s[0]?.t ?? 0) < performance.now() - FLICK_WINDOW) s.shift();
    }
  }

  private onUp(e: PointerEvent): void {
    if (this.stick?.id === e.pointerId) {
      this.stick = undefined;
      this.state.move.x = 0;
      this.state.move.y = 0;
      this.opts.joystick.classList.remove('active');
    } else if (this.lookPtr?.id === e.pointerId) {
      const p = this.lookPtr;
      this.lookPtr = undefined;
      const moved = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
      if (
        e.type === 'pointerup' &&
        moved < TAP_MAX_MOVE &&
        performance.now() - p.startTime < TAP_MAX_MS
      ) {
        this.opts.onTap(e.clientX, e.clientY);
      }
    } else if (this.throwPtr?.id === e.pointerId) {
      const p = this.throwPtr;
      this.throwPtr = undefined;
      const dx = e.clientX - p.startX;
      const dy = e.clientY - p.startY;
      const now = performance.now();
      const s = p.samples;
      const first = s.find((q) => q.t >= now - FLICK_WINDOW) ?? s[0];
      const elapsed = Math.max(16, now - (first?.t ?? p.startTime));
      const flick =
        (Math.hypot(e.clientX - (first?.x ?? p.startX), e.clientY - (first?.y ?? p.startY)) /
          elapsed) *
        1000;
      if (e.type === 'pointerup' && (Math.hypot(dx, dy) >= TAP_MAX_MOVE || flick > 500)) {
        this.released = { dx, dy, flick };
      } else if (
        e.type === 'pointerup' &&
        Math.hypot(dx, dy) < TAP_MAX_MOVE &&
        now - p.startTime < TAP_MAX_MS
      ) {
        this.opts.onTap(e.clientX, e.clientY);
      }
    }
  }

  private setKnob(dx: number, dy: number): void {
    if (this.knob) this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}

function normalize(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}
