// Tap → chore: pure reducers over the saved state, with short, friendly copy.

import {
  brewCoffee,
  calendarPage,
  cookMeal,
  dayRecap,
  markLit,
  overnight,
  sipCoffee,
  sitRockingChair,
  sweep,
  tearCalendar,
  tendLamp,
  tendStove,
  tuneRadio,
  type InteriorState,
  type LampId,
  type LampOutcome,
  type MealOutcome,
  type RadioStation,
  type SipOutcome,
  type StoveOutcome,
} from './interior';
import {
  groundsRecap,
  lightFirepit,
  overnightGrounds,
  FIREPIT_LOGS,
  type FirepitOutcome,
} from './grounds';
import { isDusk } from './interior';
import { gardenRecap, overnightGarden, tendGarden, type GardenOutcome } from './garden';
import { addEntry, hostingRecap, overnightHosting } from './guestbook';
import { lakeRecap, overnightLake } from './lake';
import { ownsUpgrade } from './upgrades';
import { seasonOf } from './season';
import { weatherNote, weatherOn } from './weather';
import { clearPatch, yardKind, yardMessage, type YardPatchId } from './yard';
import type { GameState } from './state';

export type ChoreId =
  | 'stack-firewood'
  | 'tend-stove'
  | 'brew-coffee'
  | 'sweep-floor'
  | 'cook-meal'
  | 'sip-coffee'
  | 'sit-rocker'
  | 'lamp-table'
  | 'lamp-porch'
  | 'tune-radio'
  | 'light-firepit'
  | 'tend-garden'
  | 'pull-espresso';

/** Something the rest of the cabin (the companion, sounds) may react to. */
export type ChoreEffect =
  | 'fire-lit'
  | 'stoked'
  | 'coffee'
  | 'swept'
  | 'meal'
  | 'sip'
  | 'rocking'
  | 'lamp'
  | 'radio'
  | 'campfire'
  | 'yard'
  | 'garden';

export interface ChoreResult {
  state: GameState;
  message: string;
  /** Show the message as a little handwritten paper note rather than a plain toast. */
  paper?: boolean;
  effect?: ChoreEffect;
}

const STOVE_COPY: Record<StoveOutcome, (firewood: number, lit: boolean) => string> = {
  loaded: () => 'You lay a log and some kindling in the stove. Tap again to light it.',
  lit: () => 'You strike a match. The kindling catches and the stove starts to crackle.',
  stoked: (wood) => `You stoke the fire. Firewood left: ${wood}`,
  roaring: () => 'The stove is full and roaring. Nice and warm in here.',
  'no-wood': (_wood, lit) =>
    lit
      ? 'The fire is going. Stack more firewood at the woodpile to stoke it.'
      : 'The stove is cold. Stack some firewood at the woodpile first.',
};

const COFFEE_COPY: readonly string[] = [
  'You grind the beans, bloom the grounds and pour slow circles. A fresh mug of coffee.',
  'Another pour-over. Steam curls off the mug.',
  'One more cup. It is that kind of day.',
];

const MEAL_COPY: Record<MealOutcome, string> = {
  cooked:
    'The skillet hisses. Potatoes, onions and an egg, crisped in cast iron. You eat it warm by the stove.',
  'cold-stove': 'The skillet wants a hot stove. Light the woodstove first, then cook.',
  full: 'You have eaten well today. The skillet can rest until tomorrow.',
};

const SIP_COPY: Record<SipOutcome, string> = {
  sipped: 'You wrap both hands round the mug and sip slowly. Nowhere to be.',
  'no-coffee': 'The mug is empty. Brew a pour-over at the counter first.',
  savoured: 'You already took your time over a cup today. Another one is always welcome.',
};

const LAMP_COPY: Record<LampOutcome, string> = {
  'lit-at-dusk':
    'You trim the wick and strike a match. A soft pool of lamplight as the evening settles in.',
  lit: 'You light the lamp. It glows softly, even with daylight still about.',
  out: 'You turn the wick down. The flame dips and goes out with a curl of smoke.',
};

const RADIO_COPY: Record<RadioStation, string> = {
  folk: 'Static, then the dial finds the folk hour: a fiddle and a guitar, a little crackly.',
  record: 'You lower the needle on a piano record. A warm hiss, then slow chords.',
  weather:
    'A calm voice reads the weather: clear and mild tonight, a light breeze in the pines, stars later on.',
  off: 'You switch the radio off. Just the pines and the fire now.',
};

const LAMP_OF: Record<'lamp-table' | 'lamp-porch', LampId> = {
  'lamp-table': 'table',
  'lamp-porch': 'porch',
};

function withInterior(state: GameState, interior: InteriorState): GameState {
  return { ...state, interior };
}

/** Pure reducer: returns a new state, never mutates the input. */
const FIREPIT_COPY: Record<FirepitOutcome, string> = {
  lit: 'You lay two logs in the stone ring and strike a match. The campfire crackles up, smelling of pine.',
  'lit-at-dusk':
    'You lay two logs in the stone ring and strike a match. Sparks drift up into the evening over the lake.',
  'no-wood': `The firepit wants ${FIREPIT_LOGS} logs. Stack a few at the woodpile first.`,
  burning: 'The campfire pops and settles. You hold your hands to the warmth for a while.',
};

const GARDEN_COPY: Record<GardenOutcome, string> = {
  watered: 'You give the planter a slow watering. Thyme, sage and mint — the herbs soak it up.',
  moist: 'The soil is still damp from earlier. The herbs are content for today.',
  snipped:
    'The herbs have grown bushy. You snip a bunch for the shelf jars — the kitchen smells of thyme.',
};

/** Today's warm recap lines, indoors and out. */
export function todayRecap(state: GameState): string[] {
  return dayRecap(state.interior.today, [
    ...lakeRecap(state.lake),
    ...groundsRecap(state.grounds, state.day, isDusk(state.interior.today)),
    ...gardenRecap(state.garden),
  ]);
}

export function performChore(state: GameState, chore: ChoreId): ChoreResult {
  switch (chore) {
    case 'stack-firewood': {
      const firewood = state.cabin.firewood + 1;
      return {
        state: { ...state, cabin: { ...state.cabin, firewood } },
        message: `You stack a log. Firewood: ${firewood}`,
      };
    }
    case 'tend-stove': {
      const r = tendStove(state.interior.stove, state.cabin.firewood);
      let interior: InteriorState = { ...state.interior, stove: r.stove };
      if (r.outcome === 'lit') interior = markLit(interior);
      const result: ChoreResult = {
        state: {
          ...withInterior(state, interior),
          cabin: { ...state.cabin, firewood: r.firewood },
        },
        message: STOVE_COPY[r.outcome](r.firewood, state.interior.stove.lit),
      };
      if (r.outcome === 'lit') result.effect = 'fire-lit';
      if (r.outcome === 'stoked') result.effect = 'stoked';
      return result;
    }
    case 'brew-coffee': {
      const interior = brewCoffee(state.interior);
      const n = interior.today.brewed;
      return {
        state: withInterior(state, interior),
        message: COFFEE_COPY[Math.min(n, COFFEE_COPY.length) - 1] ?? 'Fresh coffee.',
        paper: true,
        effect: 'coffee',
      };
    }
    case 'sweep-floor': {
      const r = sweep(state.interior);
      if (r.outcome === 'tidy')
        return { state, message: 'The floor is already swept. Tidy as can be.' };
      return {
        state: withInterior(state, r.interior),
        message: 'You sweep the pine needles out the door. The floorboards glow.',
        effect: 'swept',
      };
    }
    case 'cook-meal': {
      const r = cookMeal(state.interior);
      const result: ChoreResult = {
        state: r.outcome === 'cooked' ? withInterior(state, r.interior) : state,
        message: MEAL_COPY[r.outcome],
        paper: r.outcome === 'cooked',
      };
      if (r.outcome === 'cooked') result.effect = 'meal';
      return result;
    }
    case 'sip-coffee': {
      const r = sipCoffee(state.interior);
      const result: ChoreResult = {
        state: r.outcome === 'sipped' ? withInterior(state, r.interior) : state,
        message: SIP_COPY[r.outcome],
        paper: r.outcome === 'sipped',
      };
      if (r.outcome === 'sipped') result.effect = 'sip';
      return result;
    }
    case 'lamp-table':
    case 'lamp-porch': {
      const r = tendLamp(state.interior, LAMP_OF[chore]);
      const result: ChoreResult = {
        state: withInterior(state, r.interior),
        message: LAMP_COPY[r.outcome],
        paper: r.outcome === 'lit-at-dusk',
      };
      if (r.outcome !== 'out') result.effect = 'lamp';
      return result;
    }
    case 'tune-radio': {
      const interior = tuneRadio(state.interior);
      const result: ChoreResult = {
        state: withInterior(state, interior),
        message: RADIO_COPY[interior.radio],
      };
      if (interior.radio !== 'off') result.effect = 'radio';
      return result;
    }
    case 'light-firepit': {
      const r = lightFirepit(state.grounds, state.cabin.firewood, isDusk(state.interior.today));
      const lit = r.outcome === 'lit' || r.outcome === 'lit-at-dusk';
      const result: ChoreResult = {
        state: lit
          ? { ...state, grounds: r.grounds, cabin: { ...state.cabin, firewood: r.firewood } }
          : state,
        message: FIREPIT_COPY[r.outcome],
        paper: lit,
      };
      if (lit) result.effect = 'campfire';
      return result;
    }
    case 'sit-rocker': {
      const interior = sitRockingChair(state.interior);
      return {
        state: interior === state.interior ? state : withInterior(state, interior),
        message: 'You ease into the rocking chair. It creaks, then settles into a slow sway.',
        effect: 'rocking',
      };
    }
    case 'tend-garden': {
      const r = tendGarden(state.garden);
      const result: ChoreResult = {
        state: r.garden === state.garden ? state : { ...state, garden: r.garden },
        message: GARDEN_COPY[r.outcome],
        paper: r.outcome === 'snipped',
      };
      if (r.outcome !== 'moist') result.effect = 'garden';
      return result;
    }
    case 'pull-espresso': {
      if (!ownsUpgrade(state.upgrades, 'espresso-bar')) {
        return { state, message: 'There is only the pour-over kit for now.' };
      }
      const interior = brewCoffee(state.interior);
      return {
        state: withInterior(state, interior),
        message:
          'You tamp the grounds and pull a shot. Crema like gold — a little luxury in the woods.',
        paper: true,
        effect: 'coffee',
      };
    }
  }
}

/** Turn in for the night: the fire burns down, dust settles, and a new day begins. */
export function restUntilMorning(state: GameState): ChoreResult & { recap: string[] } {
  const stay = overnightHosting(
    state.hosting,
    state.upgrades,
    state.day,
    state.guestbook[state.guestbook.length - 1],
  );
  const guests = hostingRecap(stay.hosting);
  const recap = [...todayRecap(state), ...guests];
  const day = state.day + 1;
  const page = calendarPage(day);
  const season = page.dayOfSeason === 1 ? ` ${capitalize(page.season)} is here.` : '';
  return {
    state: {
      ...state,
      day,
      money: state.money + stay.hosting.earnedToday,
      guestbook: stay.entry ? addEntry(state.guestbook, stay.entry) : state.guestbook,
      interior: overnight(state.interior),
      grounds: overnightGrounds(state.grounds, state.day),
      lake: overnightLake(state.lake),
      hosting: stay.hosting,
      garden: overnightGarden(state.garden),
    },
    // The night's guests are part of the morning news (the bedtime card was before they came).
    message: [
      `You sleep soundly. Good morning: day ${page.dayOfSeason} of ${page.season}.${season}`,
      weatherNote(weatherOn(day)),
      ...guests,
    ].join(' '),
    paper: true,
    recap,
  };
}

/** Reading the wall calendar tears off the pages for the days gone by. */
export function readCalendar(state: GameState): { state: GameState; torn: number } {
  const r = tearCalendar(state.interior, state.day);
  return { state: r.torn ? withInterior(state, r.interior) : state, torn: r.torn };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Rake leaves or shovel snow at one yard patch. Only in autumn and winter. */
export function clearYardPatch(state: GameState, id: YardPatchId): ChoreResult {
  const season = seasonOf(state.day);
  const kind = yardKind(season);
  if (kind === null) return { state, message: 'Nothing to rake or shovel just now.' };
  const r = clearPatch(state.grounds.yard, id, season);
  if (r.outcome !== 'cleared') {
    return { state, message: yardMessage(kind, 'clean', state.day) };
  }
  return {
    state: { ...state, grounds: { ...state.grounds, yard: r.yard } },
    message: yardMessage(kind, 'cleared', state.day + r.yard.doneToday),
    paper: true,
    effect: 'yard',
  };
}
