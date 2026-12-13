// The paper guestbook: handwritten notes from weekend guests, the "open to
// guests" marker, and the carpenter's catalogue pinned to the back page
// (Off-Grid Grit vs. Boutique Glamping — WORLD_BIBLE.md §4).
// Plain semantic HTML on the paper-card sheet (variant 'guestbook').

import type { GameState } from '../systems/state';
import { cabinLean, UPGRADE_IDS, UPGRADES, ownsUpgrade, type UpgradeId } from '../systems/upgrades';
import { el, type CardAction } from './paper';

export type GuestbookPage = 'entries' | 'catalogue';

export interface GuestbookHandlers {
  /** Flip whether the cabin is open to weekend guests. */
  toggleHosting(): void;
  /** Build an upgrade, paid from the jar of guest earnings. */
  buy(id: UpgradeId): void;
  /** Turn to the other page of the card. */
  go(page: GuestbookPage): void;
}

export interface GuestbookCard {
  title: string;
  body: Node[];
  actions: CardAction[];
}

const LEAN_WORD = { plain: 'unplugged', grit: 'off-grid grit', boutique: 'boutique' } as const;

/** A coffee ring in the corner of the page, and a pressed leaf by the title. */
function flavor(): Node[] {
  return [el('div', undefined, 'gb-ring'), el('div', '❧', 'gb-leaf')];
}

/** The "open to weekend guests" marker: a big tappable line, like a checklist. */
function hostingRow(state: GameState, h: GuestbookHandlers): HTMLButtonElement {
  const b = el('button', undefined, 'gb-toggle');
  b.type = 'button';
  b.setAttribute('aria-pressed', String(state.hosting.open));
  b.append(
    el('span', state.hosting.open ? '☑' : '☐', 'gb-box'),
    el(
      'span',
      state.hosting.open
        ? 'Open to weekend guests — a guest stays some nights and leaves a note.'
        : 'Closed to guests — the cabin is all yours.',
      'gb-toggle-label',
    ),
  );
  b.addEventListener('click', () => h.toggleHosting());
  return b;
}

function entriesBody(state: GameState, h: GuestbookHandlers): Node[] {
  const nodes: Node[] = flavor();
  nodes.push(hostingRow(state, h));
  nodes.push(
    el(
      'p',
      state.money > 0
        ? `The jar by the book holds $${state.money} of guest earnings.`
        : 'The jar by the book is empty — hosting earns a little toward upgrades.',
      'gb-jar',
    ),
  );
  const entries = [...state.guestbook].reverse();
  if (entries.length === 0) {
    nodes.push(el('p', 'No notes yet — the pages wait for the first guest’s hand.', 'gb-note'));
    return nodes;
  }
  const ul = el('ul', undefined, 'gb-entries');
  ul.setAttribute('aria-label', 'Guest entries');
  for (const e of entries) {
    const li = el('li', undefined, 'gb-entry');
    const head = el('p', undefined, 'gb-head');
    head.append(el('strong', e.guest), el('em', ` — day ${e.day}`));
    li.append(head, el('p', `“${e.note}”`, 'gb-note'));
    ul.append(li);
  }
  nodes.push(ul);
  return nodes;
}

function catalogueBody(state: GameState, h: GuestbookHandlers): Node[] {
  const nodes: Node[] = flavor();
  nodes.push(
    el(
      'p',
      `Pinned to the back page: what the carpenter can build, paid from the jar ($${state.money}). The cabin leans ${LEAN_WORD[cabinLean(state.upgrades)]}.`,
      'gb-intro',
    ),
  );
  const ul = el('ul', undefined, 'gb-shop');
  for (const id of UPGRADE_IDS) {
    const spec = UPGRADES[id];
    const owned = ownsUpgrade(state.upgrades, id);
    const li = el('li', undefined, 'gb-item');
    const head = el('p', undefined, 'gb-head');
    head.append(
      el('strong', spec.name),
      el('span', spec.path === 'grit' ? 'grit' : 'boutique', `gb-tag ${spec.path}`),
    );
    li.append(head, el('p', spec.blurb, 'gb-note'));
    const row = el('p', undefined, 'gb-buyrow');
    const b = el('button', owned ? 'Built' : `Build · $${spec.cost}`, 'gb-buy');
    b.type = 'button';
    b.disabled = owned;
    if (!owned) {
      b.addEventListener('click', () => h.buy(id));
      if (state.money < spec.cost) b.title = 'The jar is a little short for this.';
    }
    row.append(b);
    li.append(row);
    ul.append(li);
  }
  nodes.push(ul);
  return nodes;
}

/** The guestbook as a paper card: entries on the front page, the catalogue on the back. */
export function guestbookCard(
  state: GameState,
  h: GuestbookHandlers,
  page: GuestbookPage,
): GuestbookCard {
  if (page === 'catalogue') {
    return {
      title: 'Carpenter’s catalogue',
      body: catalogueBody(state, h),
      actions: [
        { label: 'Back to entries', keepOpen: true, onClick: () => h.go('entries') },
        { label: 'Close', primary: true },
      ],
    };
  }
  return {
    title: 'The Cabin Guestbook',
    body: entriesBody(state, h),
    actions: [
      { label: 'Carpenter’s catalogue', keepOpen: true, onClick: () => h.go('catalogue') },
      { label: 'Close', primary: true },
    ],
  };
}
