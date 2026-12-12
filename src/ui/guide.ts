// The Welcome Binder (a paper card you page through) and the first-day nudge (one
// small paper note at a time). Copy and rules live in src/systems/guide.ts.

import {
  BINDER_PAGES,
  BINDER_SIGNOFF,
  NUDGE_COPY,
  type BinderPage,
  type GuideStep,
} from '../systems/guide';
import { ui } from './hud';
import { el, openCard, turnCard, type CardAction } from './paper';

function pageBody(page: BinderPage, index: number, last: boolean): Node[] {
  const nodes: Node[] = [el('p', page.intro, 'binder-intro')];
  const list = el('dl', undefined, 'binder-notes');
  for (const [what, how] of page.notes) list.append(el('dt', what), el('dd', how));
  nodes.push(list);
  if (last) nodes.push(el('p', BINDER_SIGNOFF, 'binder-signoff'));
  nodes.push(el('p', `Page ${index + 1} of ${BINDER_PAGES.length}`, 'binder-folio'));
  return nodes;
}

/** Opens the binder at `start`; `onClose` runs once it is put down. */
export function openBinder(onClose: () => void, start = 0): void {
  let index = Math.min(Math.max(0, start), BINDER_PAGES.length - 1);
  const show = (first: boolean): void => {
    const page = BINDER_PAGES[index];
    if (!page) return;
    const last = index === BINDER_PAGES.length - 1;
    const actions: CardAction[] = [];
    if (index > 0) {
      actions.push({ label: '‹ Back', keepOpen: true, onClick: () => turn(-1) });
    }
    actions.push(
      last
        ? { label: 'Close', primary: true }
        : { label: 'Next ›', primary: true, keepOpen: true, onClick: () => turn(1) },
    );
    const body = pageBody(page, index, last);
    if (first) openCard(page.title, body, actions, onClose, 'binder');
    else turnCard(page.title, body, actions);
  };
  const turn = (step: number): void => {
    index = Math.min(Math.max(0, index + step), BINDER_PAGES.length - 1);
    show(false);
  };
  show(true);
}

/**
 * The first-day nudge: a small paper note near the top of the screen. Changing steps
 * fades the old note out before the next one fades in; `null` hides it.
 */
export class Nudge {
  private shown: GuideStep | null = null;
  private timer = 0;

  constructor(onDismiss: () => void) {
    ui.nudgeClose.addEventListener('click', () => {
      this.set(null);
      onDismiss();
    });
  }

  set(step: GuideStep | null | undefined): void {
    const next = step ?? null;
    if (next === this.shown) return;
    const wasShown = this.shown !== null;
    this.shown = next;
    window.clearTimeout(this.timer);
    ui.nudge.classList.remove('show');
    if (next === null) return;
    // Let the previous note fade away first, so they never swap abruptly.
    this.timer = window.setTimeout(
      () => {
        ui.nudgeText.textContent = NUDGE_COPY[next];
        ui.nudge.classList.add('show');
      },
      wasShown ? 1400 : 600,
    );
  }
}
