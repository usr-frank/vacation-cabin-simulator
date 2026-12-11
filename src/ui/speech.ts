import { ui } from './hud';

/** Margin from the screen edges, CSS px. */
const EDGE = 10;
/** Keep clear of the notch / Dynamic Island and the menu button. */
const TOP = 56;

/**
 * A speech bubble that floats above a character's head. Non-blocking: it ignores
 * pointer events and fades out on its own.
 */
export class SpeechBubble {
  private readonly el = ui.speech;
  private readonly name = this.el.querySelector<HTMLElement>('.speech-name');
  private readonly text = this.el.querySelector<HTMLElement>('.speech-text');
  private remaining = 0;
  /** Entity the bubble belongs to (or undefined when hidden). */
  speaker: number | undefined;

  say(speaker: number, name: string, line: string, seconds = 4): void {
    this.speaker = speaker;
    if (this.name) this.name.textContent = name;
    if (this.text) this.text.textContent = line;
    this.remaining = seconds;
    this.el.classList.add('show');
  }

  hide(): void {
    this.remaining = 0;
    this.speaker = undefined;
    this.el.classList.remove('show');
  }

  /** Call every frame with the speaker's head position on screen. */
  update(dt: number, head: { x: number; y: number; visible: boolean } | undefined): void {
    if (this.speaker === undefined) return;
    this.remaining -= dt;
    if (this.remaining <= 0 || !head) {
      this.hide();
      return;
    }
    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight;
    const x = Math.min(Math.max(head.x - w / 2, EDGE), window.innerWidth - w - EDGE);
    const y = Math.min(Math.max(head.y - h - 12, TOP), window.innerHeight - h - EDGE);
    // Point the tail at the head even when the bubble is pushed in from an edge.
    const tail = Math.min(Math.max(head.x - x, 16), w - 16);
    this.el.style.setProperty('--tail', `${tail}px`);
    this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.el.style.visibility = head.visible ? 'visible' : 'hidden';
  }
}
