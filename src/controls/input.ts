import { capturePointer } from './pointer';

// Unified input: floating left thumbstick + right-side drag-to-look on touch,
// WASD + drag-to-look on desktop. No pointer lock required (iOS Safari has none).

export interface InputState {
  /** -1..1, x = strafe right, y = forward. */
  move: { x: number; y: number };
  /** CSS pixels dragged since the last consume(). */
  look: { x: number; y: number };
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

export class InputController {
  private readonly state: InputState = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 } };
  private readonly keys = new Set<string>();
  private stick: { id: number; originX: number; originY: number } | undefined;
  private lookPtr: LookPointer | undefined;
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
    window.addEventListener('blur', () => this.keys.clear(), { signal });
  }

  /** Disabled while another screen (e.g. the character creator) owns the canvas. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.stick = undefined;
      this.lookPtr = undefined;
      this.state.move.x = this.state.move.y = 0;
      this.state.look.x = this.state.look.y = 0;
      this.opts.joystick.classList.remove('active');
    }
  }

  /** Returns the current input and resets per-frame look deltas. */
  consume(): InputState {
    const kx = this.axis('KeyD', 'ArrowRight') - this.axis('KeyA', 'ArrowLeft');
    const ky = this.axis('KeyW', 'ArrowUp') - this.axis('KeyS', 'ArrowDown');
    const out: InputState = {
      move: this.stick ? { ...this.state.move } : normalize(kx, ky),
      look: { ...this.state.look },
    };
    this.state.look.x = 0;
    this.state.look.y = 0;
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
    capturePointer(this.opts.element, e.pointerId);
    const leftHalf = e.clientX < window.innerWidth / 2;
    if (e.pointerType === 'touch' && leftHalf && !this.stick) {
      this.stick = { id: e.pointerId, originX: e.clientX, originY: e.clientY };
      this.opts.joystick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.opts.joystick.classList.add('active');
      this.setKnob(0, 0);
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
