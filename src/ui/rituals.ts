// Little paper pills for unhurried moments: "Sip your coffee" when a fresh mug is to
// hand on the porch or by the stove, and "Stand up" while sitting in the rocking chair.

import { ui } from './hud';

export interface RitualOffer {
  sip: boolean;
  stand: boolean;
}

export class RitualPills {
  private shown: RitualOffer = { sip: false, stand: false };

  constructor(onSip: () => void, onStand: () => void) {
    ui.pillSip.addEventListener('click', onSip);
    ui.pillStand.addEventListener('click', onStand);
  }

  /** Shows the pills that apply right now (cheap to call every frame). */
  set(offer: RitualOffer): void {
    if (offer.sip !== this.shown.sip) ui.pillSip.hidden = !offer.sip;
    if (offer.stand !== this.shown.stand) ui.pillStand.hidden = !offer.stand;
    this.shown = { ...offer };
  }
}
