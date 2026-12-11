// Paper cards: the wall calendar and "turn in for the night?". Plain semantic HTML.

import { DAYS_PER_SEASON } from '../systems/season';
import type { CalendarPage, ChecklistItem } from '../systems/interior';
import { ui } from './hud';

export interface CardAction {
  label: string;
  primary?: boolean;
  onClick?: () => void;
}

let onClosed: (() => void) | undefined;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function isCardOpen(): boolean {
  return !ui.card.hidden;
}

export function closeCard(): void {
  if (ui.card.hidden) return;
  ui.card.hidden = true;
  const done = onClosed;
  onClosed = undefined;
  done?.();
}

/** Shows a paper card. Every action (and a tap outside the paper) closes it. */
export function openCard(
  title: string,
  body: Node[],
  actions: CardAction[],
  onClose?: () => void,
): void {
  closeCard();
  ui.cardTitle.textContent = title;
  ui.cardBody.replaceChildren(...body);
  ui.cardActions.replaceChildren(
    ...actions.map((a) => {
      const b = el('button', a.label, a.primary ? 'primary' : undefined);
      b.type = 'button';
      b.addEventListener('click', () => {
        closeCard();
        a.onClick?.();
      });
      return b;
    }),
  );
  onClosed = onClose;
  ui.card.hidden = false;
  ui.cardActions.querySelector<HTMLButtonElement>('button.primary, button')?.focus();
}

/** Close on a tap outside the paper, or Escape. */
export function setupCard(): void {
  ui.card.addEventListener('click', (e) => {
    if (e.target === ui.card) closeCard();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCard();
  });
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The wall calendar: this season's page, today circled, and today's gentle list. */
export function calendarBody(page: CalendarPage, list: ChecklistItem[], torn: number): Node[] {
  const nodes: Node[] = [];
  if (torn > 0) {
    nodes.push(
      el(
        'p',
        torn === 1
          ? 'You tear off yesterday’s page.'
          : `You tear off ${torn} pages. Where did the days go?`,
      ),
    );
  }
  const grid = el('div', undefined, 'cal-grid');
  grid.setAttribute('aria-label', `Day ${page.dayOfSeason} of ${DAYS_PER_SEASON}`);
  for (let d = 1; d <= DAYS_PER_SEASON; d++) {
    const cls = d === page.dayOfSeason ? 'today' : d <= page.crossedOff ? 'past' : '';
    grid.append(el('span', String(d), cls || undefined));
  }
  nodes.push(grid);
  const ul = el('ul', undefined, 'checklist');
  ul.setAttribute('aria-label', 'Today');
  for (const item of list) ul.append(el('li', item.label, item.done ? 'done' : undefined));
  nodes.push(ul);
  return nodes;
}

export function calendarTitle(page: CalendarPage): string {
  return `${capital(page.season)} · day ${page.dayOfSeason}`;
}

export function restBody(): Node[] {
  return [
    el('p', 'The fire will burn down to embers overnight, and a new day starts in the morning.'),
  ];
}
