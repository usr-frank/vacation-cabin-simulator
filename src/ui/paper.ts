// Paper cards: the wall calendar, "turn in for the night?" (with a recap of the day)
// and the Welcome Binder.
// Plain semantic HTML.

import { DAYS_PER_SEASON } from '../systems/season';
import type { CalendarPage, ChecklistItem } from '../systems/interior';
import { closeMenu, ui } from './hud';

export interface CardAction {
  label: string;
  primary?: boolean;
  /** Keep the card open (e.g. turning a binder page) instead of closing it first. */
  keepOpen?: boolean;
  onClick?: () => void;
}

let onClosed: (() => void) | undefined;

export function el<K extends keyof HTMLElementTagNameMap>(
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
  ui.card.removeAttribute('data-variant');
  const done = onClosed;
  onClosed = undefined;
  done?.();
}

function fill(title: string, body: Node[], actions: CardAction[]): void {
  ui.cardTitle.textContent = title;
  ui.cardBody.replaceChildren(...body);
  ui.cardActions.replaceChildren(
    ...actions.map((a) => {
      const b = el('button', a.label, a.primary ? 'primary' : undefined);
      b.type = 'button';
      b.addEventListener('click', () => {
        if (!a.keepOpen) closeCard();
        a.onClick?.();
      });
      return b;
    }),
  );
  ui.cardActions.querySelector<HTMLButtonElement>('button.primary, button')?.focus();
}

/**
 * Shows a paper card. Every action closes it unless it says `keepOpen`, and so does a
 * tap outside the paper. `variant` styles the paper (e.g. 'binder' for ruled pages).
 */
export function openCard(
  title: string,
  body: Node[],
  actions: CardAction[],
  onClose?: () => void,
  variant?: string,
): void {
  closeCard();
  closeMenu();
  fill(title, body, actions);
  onClosed = onClose;
  if (variant) ui.card.dataset['variant'] = variant;
  ui.card.hidden = false;
}

/** Replaces what an open card shows (turning a page), keeping it open. */
export function turnCard(title: string, body: Node[], actions: CardAction[]): void {
  if (ui.card.hidden) return;
  fill(title, body, actions);
  ui.cardBody.scrollTop = 0;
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

/** Small handwritten weather words for the calendar. */
const SKY_WORD: Record<CalendarPage['sky'], string> = {
  clear: 'clear',
  overcast: 'cloudy',
  rain: 'rainy',
  snow: 'snowy',
  mist: 'misty',
};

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
  return `${capital(page.season)} · day ${page.dayOfSeason} · ${SKY_WORD[page.sky]}`;
}

/** Turning in: a few warm lines about the day, then what the night brings. */
/** Recap lines that still fit a landscape phone in two columns without scrolling. */
const LONG_RECAP = 8;

export function restBody(recap: readonly string[]): Node[] {
  // More than a screenful of lines scrolls in one column (the buttons stay put); fewer sit in two.
  const ul = el(
    'ul',
    undefined,
    recap.length > LONG_RECAP ? 'rest-recap rest-recap-long' : 'rest-recap',
  );
  ul.setAttribute('aria-label', 'Today');
  for (const line of recap) ul.append(el('li', line));
  return [
    el('p', 'Today:', 'rest-recap-title'),
    ul,
    el('p', 'The fire will burn down to embers overnight, and a new day starts in the morning.'),
  ];
}
