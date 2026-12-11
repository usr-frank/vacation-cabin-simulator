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
};

export type MenuAction = 'edit' | 'new' | 'export' | 'import' | 'close';

/** Small HUD menu (top-left). */
export function setupMenu(onAction: (action: MenuAction) => void): void {
  const setOpen = (open: boolean): void => {
    ui.menu.hidden = !open;
    ui.menuButton.setAttribute('aria-expanded', String(open));
  };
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
export function showToast(message: string): void {
  ui.toast.textContent = message;
  ui.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), 2200);
}
