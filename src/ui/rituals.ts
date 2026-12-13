// Little paper pills for unhurried moments: "Sip your coffee" when a fresh mug is to
// hand on the porch or by the stove, and "Stand up" while sitting in the rocking chair,
// with a small tag beside it to switch between first- and third-person views, and
// "Return to dock" while paddling the canoe.

import { ui } from './hud';

export interface RitualOffer {
  sip: boolean;
  stand: boolean;
  /** Paddling the canoe: step back onto the dock. */
  ret: boolean;
  /** Seated: which view the toggle would switch to, or null to hide it. */
  view: 'first' | 'third' | null;
}

const VIEW_LABEL = { first: 'First person', third: 'Third person' } as const;

export class RitualPills {
  private shown: RitualOffer = { sip: false, stand: false, ret: false, view: null };

  constructor(onSip: () => void, onStand: () => void, onView: () => void, onReturn: () => void) {
    ui.pillSip.addEventListener('click', onSip);
    ui.pillStand.addEventListener('click', onStand);
    ui.pillView.addEventListener('click', onView);
    ui.pillReturn.addEventListener('click', onReturn);
  }

  /** Shows the pills that apply right now (cheap to call every frame). */
  set(offer: RitualOffer): void {
    if (offer.sip !== this.shown.sip) ui.pillSip.hidden = !offer.sip;
    if (offer.stand !== this.shown.stand) ui.pillStand.hidden = !offer.stand;
    if (offer.ret !== this.shown.ret) ui.pillReturn.hidden = !offer.ret;
    if (offer.view !== this.shown.view) {
      ui.pillView.hidden = offer.view === null;
      if (offer.view) ui.pillView.textContent = VIEW_LABEL[offer.view];
    }
    this.shown = { ...offer };
  }
}
