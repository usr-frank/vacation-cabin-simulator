function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in index.html`);
  return el as T;
}

export const ui = {
  app: byId<HTMLDivElement>('app'),
  hud: byId<HTMLDivElement>('hud'),
  joystick: byId<HTMLDivElement>('joystick'),
  toast: byId<HTMLParagraphElement>('toast'),
  speech: byId<HTMLDivElement>('speech'),
  debug: byId<HTMLParagraphElement>('debug'),
  start: byId<HTMLElement>('start'),
  enter: byId<HTMLButtonElement>('enter'),
  startError: byId<HTMLParagraphElement>('start-error'),
  creator: byId<HTMLElement>('creator'),
  menuButton: byId<HTMLButtonElement>('menu-button'),
  menu: byId<HTMLDivElement>('menu'),
  importFile: byId<HTMLInputElement>('import-file'),
  playerName: byId<HTMLParagraphElement>('player-name'),
  fade: byId<HTMLDivElement>('fade'),
  card: byId<HTMLElement>('paper-card'),
  cardTitle: byId<HTMLHeadingElement>('paper-card-title'),
  cardBody: byId<HTMLDivElement>('paper-card-body'),
  cardActions: byId<HTMLDivElement>('paper-card-actions'),
  nudge: byId<HTMLElement>('nudge'),
  nudgeText: byId<HTMLParagraphElement>('nudge-text'),
  nudgeClose: byId<HTMLButtonElement>('nudge-close'),
  pillSip: byId<HTMLButtonElement>('pill-sip'),
  pillStand: byId<HTMLButtonElement>('pill-stand'),
  pillView: byId<HTMLButtonElement>('pill-view'),
  pillReturn: byId<HTMLButtonElement>('pill-return'),
};

export type MenuAction = 'binder' | 'guestbook' | 'edit' | 'new' | 'export' | 'import' | 'close';

function setMenuOpen(open: boolean): void {
  ui.menu.hidden = !open;
  ui.menuButton.setAttribute('aria-expanded', String(open));
}

/** Folds the menu away (a paper card opening over it shouldn't leave it open behind). */
export function closeMenu(): void {
  if (!ui.menu.hidden) setMenuOpen(false);
}

/** Small HUD menu (top-left). */
export function setupMenu(onAction: (action: MenuAction) => void): void {
  const setOpen = setMenuOpen;
  ui.menuButton.addEventListener('click', () => setOpen(ui.menu.hidden !== false));
  ui.menu.addEventListener('click', (e) => {
    const target = e.target instanceof HTMLElement ? e.target.closest('button') : null;
    const action = target?.dataset['action'] as MenuAction | undefined;
    if (!action) return;
    setOpen(false);
    onAction(action);
  });
}

let toastTimer = 0;
/**
 * A short message at the bottom of the screen. `paper` shows it as a little
 * handwritten note (cozy moments: coffee, a new morning) and lingers a bit longer.
 */
export function showToast(message: string, paper = false): void {
  ui.toast.textContent = message;
  ui.toast.classList.toggle('paper', paper);
  ui.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  const ms = Math.max(2200, Math.min(5200, message.length * 55)) + (paper ? 800 : 0);
  toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), ms);
}

/** A soft warm blink over the whole screen (stepping in or out of the cabin). */
export function blink(slow = false): void {
  const fade = ui.fade;
  fade.classList.remove('blink', 'night');
  void fade.offsetWidth; // restart the animation
  fade.classList.add(slow ? 'night' : 'blink');
}
