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
import { CLEARING_SYSTEMS } from './ecs/systems';
import { interact } from './ecs/systems/interaction';
import { greet } from './ecs/systems/npcLoop';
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
import { performChore } from './systems/chores';
import { ensureCompanion } from './systems/companion';
import { createInitialState, seasonOf, type GameState } from './systems/state';
import { openCreator, type CreatorHandle } from './ui/creator';
import { setupMenu, showToast, ui } from './ui/hud';
import { SpeechBubble } from './ui/speech';

const audio = new AmbientAudio();

function persist(state: GameState): void {
  void saveGame(state).catch((err: unknown) => console.warn('Save failed', err));
}

async function boot(): Promise<void> {
  const renderer = await createRenderer(ui.app);
  const canvas = renderer.domElement;
  const loaded = await loadGame().catch(() => undefined);
  let state: GameState = loaded ?? createInitialState();
  // Write the save back in the current schema, so an upgraded older save is stored as v3.
  if (loaded) persist(loaded);
  // Start fetching the Blender parts (player + companion) while the world is built.
  const firstCharacter = Promise.all([
    prepareCharacter(state.character ?? defaultCharacter()),
    ...(state.companion ? [prepareCharacter(state.companion.character)] : []),
  ]);

  const world = createWorld();
  // Simulation state lives in the ECS; the Three.js world above is only its view.
  const clearing = createClearing({ trees: world.trees });
  const runner = new SystemRunner(clearing.world, CLEARING_SYSTEMS);
  const speech = new SpeechBubble();

  const input = new InputController({
    element: canvas,
    joystick: ui.joystick,
    onTap: (x, y) => {
      const target = game.tap(x, y);
      if (target === undefined) return;
      const outcome = interact(clearing.world, target);
      switch (outcome.type) {
        case 'too-far':
          showToast(
            outcome.action === 'greet'
              ? `Walk closer to say hi to ${outcome.label}.`
              : `Walk closer to the ${outcome.label}.`,
          );
          break;
        case 'chore': {
          const chore = performChore(state, outcome.chore);
          state = chore.state;
          showToast(chore.message);
          persist(state);
          break;
        }
        case 'greet': // the greeting arrives as an ECS event (speech bubble)
        case 'none':
          break;
      }
    },
  });
  const game = new GameView(world, input, clearing, runner);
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
      } else if (state.companion && state.companion.stop !== ev.stop) {
        state = { ...state, companion: { ...state.companion, stop: ev.stop } };
        persist(state);
      }
    }
  };

  const resizeActive = (): void => active.resize(window.innerWidth, window.innerHeight);

  const showHud = (character: CharacterConfig): void => {
    ui.playerName.textContent = character.name;
    ui.debug.textContent = `${backendName(renderer)} · day ${state.day} · ${seasonOf(state.day)}`;
    ui.hud.hidden = false;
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
    switch (action) {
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
        state = loaded;
        persist(state);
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
    console.error(err);
    ui.startError.textContent = 'Sorry — this browser could not start the 3D view.';
    ui.startError.hidden = false;
    ui.enter.disabled = false;
  });
});
