import './ui/hud.css';
import { AmbientAudio } from './audio/ambient';
import { pickInteractable } from './controls/interact';
import { InputController } from './controls/input';
import { startLoop } from './engine/loop';
import { Player } from './engine/player';
import { backendName, createRenderer, MAX_PIXEL_RATIO } from './engine/renderer';
import { createWorld } from './engine/world';
import { loadGame, saveGame } from './storage/save';
import { performChore } from './systems/chores';
import { createInitialState, seasonOf, type GameState } from './systems/state';
import { showToast, ui } from './ui/hud';

const audio = new AmbientAudio();

async function enterCabin(): Promise<void> {
  const renderer = await createRenderer(ui.app);
  const world = createWorld();
  const player = new Player();
  let state: GameState = (await loadGame().catch(() => undefined)) ?? createInitialState();

  const input = new InputController({
    element: renderer.domElement,
    joystick: ui.joystick,
    onTap: (x, y) => {
      const target = pickInteractable(x, y, player.camera, world.interactables);
      if (!target) return;
      const result = performChore(state, target.chore);
      state = result.state;
      showToast(result.message);
      void saveGame(state).catch((err: unknown) => console.warn('Save failed', err));
    },
  });

  const onResize = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(window.innerWidth, window.innerHeight);
    player.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  ui.debug.textContent = `${backendName(renderer)} · day ${state.day} · ${seasonOf(state.day)}`;
  ui.start.hidden = true;
  ui.hud.hidden = false;

  startLoop(
    (dt) => {
      player.update(input.consume(), dt);
      renderer.render(world.scene, player.camera);
    },
    (hidden) => (hidden ? audio.suspend() : audio.resume()),
  );
}

ui.enter.addEventListener('click', () => {
  // Audio must be unlocked synchronously inside the user gesture (iOS rule).
  audio.unlock();
  ui.enter.disabled = true;
  enterCabin().catch((err: unknown) => {
    console.error(err);
    ui.startError.textContent = 'Sorry — this browser could not start the 3D view.';
    ui.startError.hidden = false;
    ui.enter.disabled = false;
  });
});
