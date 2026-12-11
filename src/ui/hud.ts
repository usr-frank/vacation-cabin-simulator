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
  debug: byId<HTMLParagraphElement>('debug'),
  start: byId<HTMLElement>('start'),
  enter: byId<HTMLButtonElement>('enter'),
  startError: byId<HTMLParagraphElement>('start-error'),
};

let toastTimer = 0;
export function showToast(message: string): void {
  ui.toast.textContent = message;
  ui.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), 2200);
}
