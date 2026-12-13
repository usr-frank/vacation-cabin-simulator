import './ui/hud.css';
import { AmbientAudio } from './audio/ambient';
import { InputController } from './controls/input';
import {
  companionOf,
  createClearing,
  setPlayerAppearance,
  spawnCompanion,
  teleport,
} from './ecs/clearing';
import {
  canSip,
  isSeated,
  propOf,
  sitDown,
  standUp,
  startBrew,
  startCooking,
  startSip,
  syncGarden,
  syncGrounds,
  syncHousehold,
  syncUpgrades,
} from './ecs/interior';
import { syncSeason } from './ecs/season';
import { CLEARING_SYSTEMS } from './ecs/systems';
import { interact } from './ecs/systems/interaction';
import { greet, react } from './ecs/systems/npcLoop';
import { enterFishing, isFishing, tapFishing } from './ecs/systems/fishing';
import { boardCanoe, isPaddling, returnToDock } from './ecs/systems/paddle';
import { enterSkipping, isSkipping } from './ecs/systems/stoneSkip';
import { SystemRunner } from './ecs/world';
import { buildCharacter, prepareCharacter } from './engine/character/build';
import { partSetStats } from './engine/character/parts';
import { CreatorStage, type ScreenInset } from './engine/creatorStage';
import { GameView } from './engine/game';
import { startLoop } from './engine/loop';
import { backendName, createRenderer, MAX_PIXEL_RATIO } from './engine/renderer';
import type { View } from './engine/view';
import { createWorld } from './engine/world';
import { exportSave, importSave, loadGame, saveGame } from './storage/save';
import { defaultCharacter, randomCharacter, type CharacterConfig } from './systems/character';
import {
  clearYardPatch,
  performChore,
  readCalendar,
  restUntilMorning,
  todayRecap,
  type ChoreEffect,
} from './systems/chores';
import { NOTE_COPY } from './systems/grounds';
import { toggleHosting } from './systems/guestbook';
import { buyUpgrade, UPGRADES } from './systems/upgrades';
import { ensureCompanion } from './systems/companion';
import {
  currentNudge,
  dismissGuide,
  guideProgress,
  markSeen,
  type GuideState,
} from './systems/guide';
import { CAST_COPY, catchMessage, NIBBLE_COPY } from './systems/fishing';
import { calendarPage, checklist, endDawn } from './systems/interior';
import { recordCatch, recordPaddle, recordThrow } from './systems/lake';
import { seedYard } from './systems/yard';
import { PROPS } from './systems/layout';
import { createInitialState, seasonOf, type GameState } from './systems/state';
import { openCreator, type CreatorHandle } from './ui/creator';
import { guestbookCard, type GuestbookPage } from './ui/guestbook';
import { openBinder, Nudge } from './ui/guide';
import { Bedtime } from './ui/bedtime';
import { RitualPills } from './ui/rituals';
import { blink, setupMenu, showToast, ui } from './ui/hud';
import {
  calendarBody,
  calendarTitle,
  closeCard,
  isCardOpen,
  openCard,
  restBody,
  setupCard,
  turnCard,
} from './ui/paper';
import { SpeechBubble } from './ui/speech';

const audio = new AmbientAudio();

function persist(state: GameState): void {
  void saveGame(state).catch((err: unknown) => console.warn('Save failed', err));
}

/** Shown on the start screen when a newer version wrote the save (a stale cached page). */
class NewerSaveError extends Error {}

async function boot(): Promise<void> {
  const stored = await loadGame().catch(() => undefined);
  // Never run (and save) an older page over a newer version's cabin.
  if (stored?.kind === 'newer') throw new NewerSaveError();
  const renderer = await createRenderer(ui.app);
  const canvas = renderer.domElement;
  const loaded = stored?.state;
  let state: GameState = loaded ?? createInitialState();
  // Write the save back in the current schema, so an upgraded older save is stored as such.
  if (loaded) persist(loaded);
  /** A note for the player once the HUD is up (e.g. an unreadable save was set aside). */
  let notice =
    stored?.kind === 'invalid'
      ? 'The saved cabin couldn’t be read, so a fresh one is ready. The old save was kept aside.'
      : undefined;
  // Start fetching the Blender parts (player + companion) while the world is built.
  const firstCharacter = Promise.all([
    prepareCharacter(state.character ?? defaultCharacter()),
    ...(state.companion ? [prepareCharacter(state.companion.character)] : []),
  ]);

  const world = createWorld();
  // Simulation state lives in the ECS; the Three.js world above is only its view.
  const clearing = createClearing({
    trees: world.trees,
    interior: state.interior,
    day: state.day,
    firewood: state.cabin.firewood,
    grounds: state.grounds,
    upgrades: state.upgrades,
    garden: state.garden,
  });
  const runner = new SystemRunner(clearing.world, CLEARING_SYSTEMS);
  const speech = new SpeechBubble();

  /** Whether the player is inside the cabin (kept up to date by the game view). */
  let insideNow = false;
  const nudge = new Nudge(() => {
    state = { ...state, guide: dismissGuide(state.guide) };
    persist(state);
    showToast('Tips tucked away. The welcome binder is in the ☰ menu whenever you like.', true);
  });

  /** The guide after what the player has done so far (the same object if unchanged). */
  const progressed = (s: GameState): GuideState =>
    guideProgress(s.guide, {
      firewood: s.cabin.firewood,
      stoveLogs: s.interior.stove.logs,
      litToday: s.interior.today.lit,
      inside: insideNow,
    });

  /** Marks first-day steps that are now done, and shows the next nudge. */
  const refreshGuide = (): void => {
    const guide = progressed(state);
    if (guide !== state.guide) {
      state = { ...state, guide };
      persist(state);
    }
    nudge.set(ui.hud.hidden ? null : currentNudge(state.guide));
  };

  /** Applies a new save state: mirrors the household into the ECS and stores it. */
  const commit = (next: GameState): void => {
    state = { ...next, guide: progressed(next) };
    syncHousehold(clearing.world, state.interior, state.day, state.cabin.firewood);
    syncGrounds(clearing.world, state.grounds);
    syncSeason(clearing.world, state.day, state.grounds.yard);
    syncUpgrades(clearing.world, state.upgrades);
    syncGarden(clearing.world, state.garden);
    persist(state);
    nudge.set(currentNudge(state.guide));
  };

  const openWelcomeBinder = (): void => {
    input.setEnabled(false);
    commit({ ...state, guide: markSeen(state.guide, 'binder') });
    openBinder(() => input.setEnabled(true));
  };

  /** The companion's warm reaction to something cozy, if they can hear it. */
  const companionReacts = (effect: ChoreEffect): void => {
    const npc = companionOf(clearing.world);
    if (npc !== undefined) react(clearing.world, npc, effect);
  };

  /** Applies a chore (or ritual) and shows its note; returns what it changed. */
  const doChore = (id: Parameters<typeof performChore>[1]): ChoreEffect | undefined => {
    const chore = performChore(state, id);
    if (chore.state !== state) commit(chore.state);
    showToast(chore.message, chore.paper);
    if (chore.effect === 'coffee') startBrew(clearing.world);
    if (chore.effect === 'meal') startCooking(clearing.world);
    if (chore.effect) companionReacts(chore.effect);
    return chore.effect;
  };

  const pills = new RitualPills(
    () => {
      // A slow sip of today's pour-over, out on the porch or warm by the stove.
      if (!canSip(clearing.world, clearing.player)) return;
      if (doChore('sip-coffee') === 'sip') startSip(clearing.world, clearing.player);
    },
    () => standUp(clearing.world, clearing.player),
    () => game.toggleSeatView(),
    () => {
      if (!isPaddling(clearing.world, clearing.player)) return;
      returnToDock(clearing.world, clearing.player);
      showToast('You tie up at the dock and step out onto the warm boards.');
    },
  );

  const openCalendar = (): void => {
    const read = readCalendar(state);
    if (read.torn) commit(read.state);
    const page = calendarPage(state.day);
    input.setEnabled(false);
    openCard(
      calendarTitle(page),
      calendarBody(page, checklist(state.interior.today), read.torn),
      [{ label: 'Close', primary: true }],
      () => input.setEnabled(true),
    );
  };

  /** The guestbook card; re-renders in place after a toggle or a purchase. */
  const showGuestbook = (page: GuestbookPage): void => {
    const card = guestbookCard(
      state,
      {
        toggleHosting: () => {
          commit({ ...state, hosting: toggleHosting(state.hosting) });
          showGuestbook(page);
        },
        buy: (id) => {
          const r = buyUpgrade(state.upgrades, id, state.money);
          if (r.outcome === 'bought') {
            commit({ ...state, upgrades: r.upgrades, money: r.money });
            showToast(`${UPGRADES[id].name} — built by the porch by noon.`, true);
          } else if (r.outcome === 'no-funds') {
            showToast(`The jar is short — ${UPGRADES[id].name} costs $${UPGRADES[id].cost}.`);
          }
          showGuestbook('catalogue');
        },
        go: showGuestbook,
      },
      page,
    );
    if (isCardOpen()) turnCard(card.title, card.body, card.actions);
    else openCard(card.title, card.body, card.actions, () => input.setEnabled(true), 'guestbook');
  };

  const openGuestbook = (): void => {
    input.setEnabled(false);
    showGuestbook('entries');
  };

  const bedtime = new Bedtime();

  const offerRest = (): void => {
    if (bedtime.asleep) return;
    input.setEnabled(false);
    openCard(
      'Turn in for the night?',
      restBody(todayRecap(state)),
      [
        { label: 'Not yet' },
        {
          label: 'Sleep until morning',
          primary: true,
          onClick: () => {
            bedtime.sleep(
              () => {
                input.setEnabled(false); // hold still while the screen goes dark
                blink(true);
              },
              () => {
                // Swap the day while the screen is dark, from the state as it is now.
                const morning = restUntilMorning(state);
                commit(morning.state);
                showHudDay();
                showToast(morning.message, true);
                input.setEnabled(true);
              },
            );
          },
        },
      ],
      () => {
        if (!bedtime.asleep) input.setEnabled(true);
      },
    );
  };

  /** One tap while holding the rod: cast, wait a little longer, or reel in a bite. */
  const fishTap = (): void => {
    const r = tapFishing(clearing.world, clearing.player);
    if (r.type === 'cast') {
      showToast(CAST_COPY);
      const npc = companionOf(clearing.world);
      if (npc !== undefined) react(clearing.world, npc, 'cast');
    } else if (r.type === 'wait') {
      showToast(NIBBLE_COPY);
    }
  };

  const input = new InputController({
    element: canvas,
    joystick: ui.joystick,
    onTap: (x, y) => {
      const target = game.tap(x, y);
      if (target === undefined) {
        // With the rod in hand, a tap anywhere on the water is the next cast or reel.
        if (isFishing(clearing.world, clearing.player)) fishTap();
        return;
      }
      const outcome = interact(clearing.world, target);
      switch (outcome.type) {
        case 'too-far':
          showToast(
            outcome.action === 'greet'
              ? `Walk closer to say hi to ${outcome.label}.`
              : `Walk closer to the ${outcome.label}.`,
          );
          break;
        case 'chore':
          doChore(outcome.chore);
          break;
        case 'sit':
          if (isSeated(clearing.world, clearing.player)) break;
          sitDown(clearing.world, clearing.player, outcome.seat);
          doChore('sit-rocker');
          break;
        case 'calendar':
          openCalendar();
          break;
        case 'rest':
          offerRest();
          break;
        case 'binder':
          openWelcomeBinder();
          break;
        case 'guestbook':
          openGuestbook();
          break;
        case 'skip':
          if (isSkipping(clearing.world, clearing.player)) {
            showToast('Pull back, then let go — flat and quick skips best.');
          } else {
            enterSkipping(clearing.world, clearing.player);
            showToast('Pull back and flick to send a stone skipping. Walk away when you’re done.');
          }
          break;
        case 'note':
          showToast(NOTE_COPY[outcome.note], true);
          break;
        case 'paddle':
          if (isPaddling(clearing.world, clearing.player)) break;
          boardCanoe(clearing.world, clearing.player);
          state = { ...state, lake: recordPaddle(state.lake) };
          persist(state);
          showToast(
            'You climb into the canoe and push off. Steer with the thumbstick; there is no hurry at all.',
            true,
          );
          {
            const npc = companionOf(clearing.world);
            if (npc !== undefined) react(clearing.world, npc, 'paddle');
          }
          break;
        case 'fish':
          if (isPaddling(clearing.world, clearing.player)) {
            showToast('Tie up at the dock first, then pick up the rod.');
            break;
          }
          if (!isFishing(clearing.world, clearing.player))
            enterFishing(clearing.world, clearing.player);
          fishTap();
          break;
        case 'yard': {
          const result = clearYardPatch(state, outcome.patch);
          if (result.state !== state) commit(result.state);
          showToast(result.message, result.paper);
          if (result.effect) companionReacts(result.effect);
          break;
        }
        case 'greet': // the greeting arrives as an ECS event (speech bubble)
        case 'none':
          break;
      }
    },
  });
  const game = new GameView(world, input, clearing, runner);
  game.onRoomChange = (inside) => {
    blink();
    insideNow = inside;
    refreshGuide();
  };
  setupCard();
  let active: View = game;

  /** Spawns or updates the companion to suit the player's character, and saves it. */
  const syncCompanion = (character: CharacterConfig): void => {
    const companion = ensureCompanion(character, state.companion);
    if (companion !== state.companion) {
      state = { ...state, companion };
      persist(state);
    }
    const npc = companionOf(clearing.world);
    if (npc === undefined) {
      spawnCompanion(clearing.world, companion.character, companion.stop);
    } else if (clearing.world.get(npc, 'appearance')?.character !== companion.character) {
      clearing.world.add(npc, 'appearance', { character: companion.character });
      const it = clearing.world.get(npc, 'interactable');
      if (it) it.label = companion.character.name;
    }
  };

  /** Applies what the simulation reported this frame. */
  const handleEvents = (): void => {
    for (const ev of clearing.world.drain()) {
      if (ev.type === 'greet') {
        speech.say(ev.npc, ev.name, ev.line);
      } else if (ev.type === 'npc-arrived') {
        if (state.companion && state.companion.stop !== ev.stop) {
          state = { ...state, companion: { ...state.companion, stop: ev.stop } };
          persist(state);
        }
      } else if (ev.type === 'stone-skip') {
        world.skipping.splash(ev.x, ev.z);
        audio.plip(ev.skips);
      } else if (ev.type === 'stone-sunk') {
        if (ev.water) world.skipping.splash(ev.x, ev.z, true);
        audio.plunk(ev.water);
        const { lake: next, outcome } = recordThrow(state.lake, ev.skips);
        state = { ...state, lake: next };
        persist(state);
        const npc = companionOf(clearing.world);
        if (outcome === 'new-best') {
          showToast(
            `A new personal best — ${ev.skips} ${ev.skips === 1 ? 'skip' : 'skips'}!`,
            true,
          );
          if (npc !== undefined) react(clearing.world, npc, 'stone-best');
        } else if (npc !== undefined) {
          react(clearing.world, npc, outcome === 'plunk' ? 'stone-plunk' : 'stone-skip');
        }
      } else if (ev.type === 'oar-dip') {
        world.skipping.splash(ev.x, ev.z);
        audio.paddle();
      } else if (ev.type === 'fish-cast') {
        world.skipping.splash(ev.x, ev.z);
        audio.plunk(true);
      } else if (ev.type === 'fish-bite') {
        world.skipping.splash(ev.x, ev.z);
        audio.plip(0);
      } else if (ev.type === 'fish-caught') {
        state = { ...state, lake: recordCatch(state.lake, ev.kind) };
        persist(state);
        showToast(catchMessage(ev.kind, state.lake.fish[ev.kind]), true);
        const npc = companionOf(clearing.world);
        if (npc !== undefined) react(clearing.world, npc, 'catch');
      } else if (ev.type === 'dawn-over') {
        const next = endDawn(state.interior);
        if (next !== state.interior) commit({ ...state, interior: next });
      } else if (ev.type === 'critter-call') {
        const p = clearing.world.get(clearing.player, 'transform');
        const d = p ? Math.hypot(p.x - ev.x, p.z - ev.z) : 40;
        audio.loonCall(Math.min(1, Math.max(0.2, 26 / Math.max(8, d))));
      }
    }
  };

  const resizeActive = (): void => active.resize(window.innerWidth, window.innerHeight);

  const showHudDay = (): void => {
    ui.debug.textContent = `${backendName(renderer)} · day ${state.day} · ${seasonOf(state.day)}`;
  };

  const showHud = (character: CharacterConfig): void => {
    ui.playerName.textContent = character.name;
    showHudDay();
    ui.hud.hidden = false;
    refreshGuide();
    if (notice) {
      showToast(notice, true);
      notice = undefined;
    }
  };

  // --- Character creator -----------------------------------------------------
  let creator: { stage: CreatorStage; handle: CreatorHandle } | undefined;

  const getInset = (): ScreenInset => {
    const rect = creator?.handle.panel.getBoundingClientRect();
    if (!rect) return { right: 0, bottom: 0 };
    const landscape = rect.top <= 1 && rect.left > 0;
    return landscape
      ? { right: Math.max(0, window.innerWidth - rect.left), bottom: 0 }
      : { right: 0, bottom: Math.max(0, window.innerHeight - rect.top) };
  };

  const closeCreator = (): void => {
    creator?.handle.close();
    creator?.stage.dispose();
    creator = undefined;
  };

  const enterWorld = (character: CharacterConfig): void => {
    setPlayerAppearance(clearing, character);
    syncCompanion(character);
    game.refreshCharacters(); // before closing the creator, so shared parts stay loaded
    closeCreator();
    active = game;
    input.setEnabled(true);
    resizeActive();
    showHud(character);
  };

  const openCreatorScreen = (initial: CharacterConfig, editing: boolean): void => {
    input.setEnabled(false);
    ui.hud.hidden = true;
    nudge.set(null);
    const stage = new CreatorStage(canvas, getInset);
    const handle = openCreator(ui.creator, initial, {
      onChange: (c) => stage.setCharacter(c),
      onDone: (c) => {
        state = { ...state, character: c };
        persist(state);
        enterWorld(c);
      },
      ...(editing && state.character
        ? { onCancel: () => state.character && enterWorld(state.character) }
        : {}),
    });
    creator = { stage, handle };
    active = stage;
    resizeActive();
  };

  setupMenu((action) => {
    if (bedtime.asleep) return; // the new day is a moment away
    closeCard();
    switch (action) {
      case 'binder':
        openWelcomeBinder();
        break;
      case 'guestbook':
        openGuestbook();
        break;
      case 'edit':
        openCreatorScreen(state.character ?? defaultCharacter(), true);
        break;
      case 'new':
        openCreatorScreen(randomCharacter(), true);
        break;
      case 'export':
        exportSave(state);
        break;
      case 'import':
        ui.importFile.click();
        break;
      case 'close':
        break;
    }
  });

  ui.importFile.addEventListener('change', () => {
    const file = ui.importFile.files?.[0];
    ui.importFile.value = '';
    if (!file) return;
    importSave(file)
      .then((loaded) => {
        commit(loaded);
        if (state.character) enterWorld(state.character);
        else openCreatorScreen(defaultCharacter(), false);
        showToast('Save imported.');
      })
      .catch((err: unknown) => showToast(err instanceof Error ? err.message : 'Import failed.'));
  });

  window.addEventListener('resize', () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(window.innerWidth, window.innerHeight);
    resizeActive();
  });

  // Give the parts a moment so the first character appears in its Blender look;
  // after that the procedural fallback stands in until they arrive.
  await Promise.race([firstCharacter, new Promise((resolve) => setTimeout(resolve, 4000))]);

  if (import.meta.env.DEV) {
    // Dev only: ?day=N jumps the calendar so each season and its weather can be checked.
    const jump = Number(new URLSearchParams(location.search).get('day'));
    if (Number.isInteger(jump) && jump >= 1) {
      commit({
        ...state,
        day: jump,
        interior: { ...state.interior, calendarDay: jump },
        grounds: { ...state.grounds, yard: seedYard(jump) },
      });
    }
  }

  // First launch → character creation; afterwards straight into the clearing.
  ui.start.hidden = true;
  if (state.character) enterWorld(state.character);
  else openCreatorScreen(defaultCharacter(), false);

  if (import.meta.env.DEV) {
    // Dev-only hook for automated smoke tests; stripped from production builds.
    Object.assign(window, {
      __cabin: {
        game,
        world,
        ecs: clearing.world,
        clearing,
        renderer,
        getState: () => state,
        companion: () => companionOf(clearing.world),
        teleport: (x: number, z: number, entity = clearing.player) =>
          teleport(clearing.world, entity, x, z),
        greet: () => {
          const npc = companionOf(clearing.world);
          if (npc !== undefined) greet(clearing.world, npc, 'tap');
        },
        prop: (id: Parameters<typeof propOf>[1]) => propOf(clearing.world, id),
        props: PROPS,
        inside: () => game.inside,
        seated: () => isSeated(clearing.world, clearing.player),
        lake: {
          board: () => boardCanoe(clearing.world, clearing.player),
          dock: () => returnToDock(clearing.world, clearing.player),
          fish: () => enterFishing(clearing.world, clearing.player),
          tap: () => tapFishing(clearing.world, clearing.player),
        },
        // Test shortcuts (dev only): run a chore, and open the bedtime card, without framing a tap.
        chore: (id: Parameters<typeof doChore>[0]) => doChore(id),
        offerRest: () => offerRest(),
        seatView: () => game.seatViewMode,
        grounds: () => state.grounds,
        card: () => (isCardOpen() ? ui.cardTitle.textContent : null),
        creator: () => creator?.stage,
        characters: { build: buildCharacter, prepare: prepareCharacter, sets: partSetStats },
      },
    });
  }

  startLoop(
    (dt) => {
      active.update(dt);
      if (active === game) {
        handleEvents();
        audio.setMix(game.ambientMix());
        pills.set(
          ui.hud.hidden || isCardOpen()
            ? { sip: false, stand: false, ret: false, view: null }
            : {
                sip: canSip(clearing.world, clearing.player),
                ret: isPaddling(clearing.world, clearing.player),
                stand: isSeated(clearing.world, clearing.player),
                view: isSeated(clearing.world, clearing.player)
                  ? game.seatViewMode === 'first'
                    ? 'third'
                    : 'first'
                  : null,
              },
        );
        const speaker = speech.speaker;
        speech.update(dt, speaker === undefined ? undefined : game.headOnScreen(speaker));
      } else {
        speech.hide();
      }
      renderer.render(active.scene, active.camera);
    },
    (hidden) => (hidden ? audio.suspend() : audio.resume()),
  );
}

ui.enter.addEventListener('click', () => {
  // Audio must be unlocked synchronously inside the user gesture (iOS rule).
  audio.unlock();
  ui.enter.disabled = true;
  boot().catch((err: unknown) => {
    if (err instanceof NewerSaveError) console.warn('Save is from a newer version; not loading.');
    else console.error(err);
    ui.startError.textContent =
      err instanceof NewerSaveError
        ? 'Your cabin was saved by a newer version of the game. Reload the page to update.'
        : 'Sorry — this browser could not start the 3D view.';
    ui.startError.hidden = false;
    ui.enter.disabled = false;
  });
});
