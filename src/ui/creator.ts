import {
  AGE_GROUPS,
  BODY_TYPES,
  HAIR_COLORS,
  HAIR_STYLES,
  NAMES,
  OUTFITS,
  SKIN_TONES,
  randomCharacter,
  swatchColor,
  type CharacterConfig,
  type HairStyleId,
  type Option,
  type Swatch,
} from '../systems/character';
import './creator.css';

export interface CreatorCallbacks {
  /** Fired on every change so the 3D preview can rebuild. */
  onChange(config: CharacterConfig): void;
  onDone(config: CharacterConfig): void;
  /** Present only when editing an existing character. */
  onCancel?: () => void;
}

export interface CreatorHandle {
  /** The panel element, used to keep the 3D preview framed beside it. */
  readonly panel: HTMLElement;
  close(): void;
}

type Tab = 'body' | 'hair' | 'outfit' | 'name';
const TABS: readonly Option<Tab>[] = [
  { id: 'body', label: 'Body' },
  { id: 'hair', label: 'Hair' },
  { id: 'outfit', label: 'Outfit' },
  { id: 'name', label: 'Name' },
];

/** Hair silhouette icons (32×32). Filled with the currently selected colours. */
const HAIR_ICONS: Record<HairStyleId, string> = {
  crop: '<path d="M7.6 17.5C7 8.5 25 8.5 24.4 17.5 21 13.6 11 13.6 7.6 17.5Z"/>',
  swept:
    '<path d="M7.6 17.5C7 9 25 9 24.4 17.5 21 13.6 11 13.6 7.6 17.5Z"/><path d="M13 10C16 4 27 4.5 26 12 23 9 18 8.6 13 10Z"/>',
  curly:
    '<circle cx="9" cy="14" r="3.4"/><circle cx="12" cy="10" r="3.6"/><circle cx="16.5" cy="8.6" r="3.8"/><circle cx="21" cy="10" r="3.6"/><circle cx="23.6" cy="14" r="3.4"/>',
  bob: '<path d="M5.6 25C3.6 7.5 28.4 7.5 26.4 25H23.2C23.6 15 8.4 15 8.8 25Z"/>',
  long: '<path d="M5.6 30C3 7.5 29 7.5 26.4 30H23C23.6 15 8.4 15 9 30Z"/>',
  bun: '<circle cx="16" cy="6.6" r="4.2"/><path d="M7.6 17.5C7 9 25 9 24.4 17.5 21 13.6 11 13.6 7.6 17.5Z"/>',
};

function hairIcon(id: HairStyleId): string {
  return `<svg viewBox="0 0 32 32" aria-hidden="true" class="hair-icon"><circle class="ic-skin" cx="16" cy="18" r="8"/><g class="ic-hair">${HAIR_ICONS[id]}</g></svg>`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Builds the character creation UI inside `root` (#creator). All choices are
 * taps on large buttons — no text entry, so the iOS keyboard never appears.
 */
export function openCreator(
  root: HTMLElement,
  initial: CharacterConfig,
  cb: CreatorCallbacks,
): CreatorHandle {
  let config: CharacterConfig = { ...initial };
  const editing = Boolean(cb.onCancel);
  const refreshers: (() => void)[] = [];
  root.replaceChildren();

  // Name banner over the 3D preview.
  const banner = el('header', 'creator-banner');
  const title = el('h2', 'creator-name');
  banner.append(
    el('p', 'creator-kicker', editing ? 'Edit your cabin keeper' : 'Meet your cabin keeper'),
    title,
    el('p', 'creator-hint', 'Swipe to turn ↻'),
  );

  const panel = el('div', 'creator-panel');
  const tabBar = el('div', 'creator-tabs');
  tabBar.setAttribute('role', 'tablist');
  const body = el('div', 'creator-body');
  const actions = el('footer', 'creator-actions');
  panel.append(tabBar, body, actions);
  root.append(el('div', 'creator-vignette'), banner, panel);

  // --- Option groups --------------------------------------------------------
  const update = (patch: Partial<CharacterConfig>): void => {
    config = { ...config, ...patch };
    refresh();
    cb.onChange(config);
  };

  function group(heading: string, list: HTMLElement): HTMLElement {
    const section = el('section', 'creator-group');
    const h = el('h3', '', heading);
    const id = `cg-${heading.toLowerCase().replace(/\W+/g, '-')}`;
    h.id = id;
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-labelledby', id);
    section.append(h, list);
    return section;
  }

  function choiceButton(
    label: string,
    className: string,
    isOn: () => boolean,
    choose: () => void,
  ): HTMLButtonElement {
    const b = el('button', className);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', label);
    b.addEventListener('click', choose);
    refreshers.push(() => b.setAttribute('aria-checked', String(isOn())));
    return b;
  }

  function segments<Id extends string>(
    heading: string,
    options: readonly Option<Id>[],
    get: () => Id,
    set: (id: Id) => void,
  ): HTMLElement {
    const list = el('div', 'seg');
    for (const o of options) {
      const b = choiceButton(
        o.label,
        'seg-btn',
        () => get() === o.id,
        () => set(o.id),
      );
      b.textContent = o.label;
      list.append(b);
    }
    return group(heading, list);
  }

  function swatches(
    heading: string,
    options: readonly Swatch[],
    get: () => string,
    set: (id: string) => void,
  ): HTMLElement {
    const list = el('div', 'swatches');
    for (const o of options) {
      const b = choiceButton(
        o.label,
        'swatch',
        () => get() === o.id,
        () => set(o.id),
      );
      b.style.setProperty('--swatch', o.color);
      b.title = o.label;
      list.append(b);
    }
    return group(heading, list);
  }

  const pages: Record<Tab, HTMLElement> = {
    body: el('div', 'creator-page'),
    hair: el('div', 'creator-page'),
    outfit: el('div', 'creator-page'),
    name: el('div', 'creator-page'),
  };

  pages.body.append(
    segments(
      'Body',
      BODY_TYPES,
      () => config.body,
      (body) => update({ body }),
    ),
    segments(
      'Age',
      AGE_GROUPS,
      () => config.age,
      (age) => update({ age }),
    ),
    swatches(
      'Skin tone',
      SKIN_TONES,
      () => config.skin,
      (skin) => update({ skin }),
    ),
  );

  const hairList = el('div', 'cards cards-3');
  for (const o of HAIR_STYLES) {
    const b = choiceButton(
      o.label,
      'card',
      () => config.hairStyle === o.id,
      () => update({ hairStyle: o.id }),
    );
    b.innerHTML = `${hairIcon(o.id)}<span>${o.label}</span>`;
    hairList.append(b);
  }
  pages.hair.append(
    group('Haircut', hairList),
    swatches(
      'Hair colour',
      HAIR_COLORS,
      () => config.hairColor,
      (hairColor) => update({ hairColor }),
    ),
  );

  const outfitList = el('div', 'cards cards-2');
  for (const o of OUTFITS) {
    const b = choiceButton(
      o.label,
      'card card-outfit',
      () => config.outfit === o.id,
      () => update({ outfit: o.id }),
    );
    b.innerHTML = `<span class="outfit-dots" aria-hidden="true"><i style="--c:${o.top}"></i><i style="--c:${o.bottom}"></i></span><span>${o.label}</span>`;
    outfitList.append(b);
  }
  pages.outfit.append(group('Cozy outfit', outfitList));

  const nameList = el('div', 'cards cards-names');
  for (const n of NAMES) {
    const b = choiceButton(
      n,
      'chip',
      () => config.name === n,
      () => update({ name: n }),
    );
    b.textContent = n;
    nameList.append(b);
  }
  pages.name.append(group('Name', nameList));

  // --- Tabs ------------------------------------------------------------------
  let active: Tab = 'body';
  TABS.forEach((t) => {
    const b = el('button', 'creator-tab', t.label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => {
      active = t.id;
      body.replaceChildren(pages[active]);
      body.scrollTop = 0;
      refresh();
    });
    refreshers.push(() => b.setAttribute('aria-selected', String(active === t.id)));
    tabBar.append(b);
  });
  body.append(pages[active]);

  // --- Actions -----------------------------------------------------------------
  const surprise = el('button', 'btn btn-ghost', 'Surprise me');
  surprise.type = 'button';
  surprise.addEventListener('click', () => update(randomCharacter()));
  actions.append(surprise);
  if (cb.onCancel) {
    const cancel = el('button', 'btn btn-ghost', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => cb.onCancel?.());
    actions.append(cancel);
  }
  const done = el('button', 'btn btn-primary', editing ? 'Save' : 'Start');
  done.type = 'button';
  done.addEventListener('click', () => cb.onDone(config));
  actions.append(done);

  function refresh(): void {
    title.textContent = config.name;
    root.style.setProperty('--hair', swatchColor(HAIR_COLORS, config.hairColor));
    root.style.setProperty('--skin', swatchColor(SKIN_TONES, config.skin));
    refreshers.forEach((r) => r());
  }

  refresh();
  root.hidden = false;
  cb.onChange(config);

  return {
    panel,
    close() {
      root.hidden = true;
      root.replaceChildren();
    },
  };
}
