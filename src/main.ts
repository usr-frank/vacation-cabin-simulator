import './ui/hud.css';
import { AmbientAudio } from './audio/ambient';
import { InputController } from './controls/input';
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
import { createInitialState, seasonOf, type GameState } from './systems/state';
import { openCreator, type CreatorHandle } from './ui/creator';
import { setupMenu, showToast, ui } from './ui/hud';

const audio = new AmbientAudio();

function persist(state: GameState): void {
  void saveGame(state).catch((err: unknown) => console.warn('Save failed', err));
}

async function boot(): Promise<void> {
  const renderer = await createRenderer(ui.app);
  const canvas = renderer.domElement;
  let state: GameState = (await loadGame().catch(() => undefined)) ?? createInitialState();
  // Start fetching the first character's Blender parts while the world is built.
  const firstCharacter = prepareCharacter(state.character ?? defaultCharacter());

  const world = createWorld();
  const input = new InputController({
    element: canvas,
    joystick: ui.joystick,
    onTap: (x, y) => {
      const result = game.tap(x, y);
      if (!result) return;
      if (!result.inReach) {
        showToast(`Walk closer to the ${result.pick.interactable.label}.`);
        return;
      }
      const chore = performChore(state, result.pick.interactable.chore);
      state = chore.state;
      showToast(chore.message);
      persist(state);
    },
  });
  const game = new GameView(world, input);
  let active: View = game;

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
    game.setCharacter(character); // before closing the creator, so shared parts stay loaded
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
        renderer,
        getState: () => state,
        creator: () => creator?.stage,
        characters: { build: buildCharacter, prepare: prepareCharacter, sets: partSetStats },
      },
    });
  }

  startLoop(
    (dt) => {
      active.update(dt);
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
