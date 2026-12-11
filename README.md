# Vacation Cabin Simulator

### [▶ Play Live](https://usr-frank.github.io/vacation-cabin-simulator/)

**https://usr-frank.github.io/vacation-cabin-simulator/**: open it in Safari on
an iPhone or iPad, then tap **Share → Add to Home Screen** to play full screen.

A cozy, browser-playable 3D third-person simulator: restore, maintain and live in
a remote vacation cabin through four seasons, with an optional short-term rental
loop of quirky guests, handwritten guestbook notes, and off-grid or luxury
upgrades.

- **Plays in the browser:** built first for **iOS Safari** (iPhone and iPad,
  including "Add to Home Screen"). Desktop mouse and keyboard also work.
- **No backend:** saves stay on your device (IndexedDB) and you can export them
  as JSON.
- **Open source:** MIT code. Assets are CC0, MIT or CC-BY only (see
  [CREDITS.md](CREDITS.md)).

> **Status: Milestone 2, Character Creation + Third-Person View.**
>
> - On first launch you create your cabin keeper on a warmly lit turntable.
> - Then you walk them around a greybox cabin clearing, where you can tap the
>   woodpile to stack firewood.
> - The **☰** menu lets you edit or recreate your character, and export or
>   import your save.

## Character creation

A turntable preview you can swipe to spin, plus large tap-only controls (no
keyboard needed):

- **Body:** Male / Female
- **Age:** Young Adult / Adult / Older Adult. This changes proportions and
  details: older adults get reading glasses, a slight stoop and greying hair.
- **Skin tone:** 8 natural swatches
- **Haircut:** 6 styles (Short Crop, Swept Quiff, Curls, Bob, Long, Top Bun)
- **Hair colour:** 6 colours
- **Outfit:** Flannel & Jeans, Knit Sweater, Puffer Vest, Overalls, Fleece
- **Name:** pick one of 10 cozy names

Characters are built from modular, stylized Three.js parts (about 5.6k–9.1k
triangles, depending on the options). Each slot (body, face, hair, outfit) hangs off a named rig pivot,
so it can be swapped for a baked Blender `.glb` part under 10k triangles later.
Your character is saved in IndexedDB with the rest of your save.

## Controls

| Action   | Touch                           | Desktop             |
| -------- | ------------------------------- | ------------------- |
| Move     | Floating thumbstick (left half) | `WASD` / arrow keys |
| Camera   | Drag on the right half (orbit)  | Click and drag      |
| Interact | Tap a glowing object up close   | Click it up close   |
| Menu     | **☰** button, top left         | Same                |

## Tech stack

- [Three.js](https://threejs.org/) `WebGPURenderer` (falls back to WebGL 2 on its own)
- TypeScript (strict) + [Vite](https://vite.dev/)
- Web Audio API for procedural ambience
- IndexedDB for saves

## Getting started

Requires Node.js 20.19 or newer.

```bash
npm install          # also enables the privacy pre-commit hook
npm run dev          # dev server (reachable on your LAN for iPhone testing)
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint + Prettier check
npm run build        # production build to dist/
npm run preview      # serve the production build
```

To test on an iPhone, run `npm run dev` and open the printed `Network:` URL in
Safari on a phone on the same Wi-Fi.

## Project layout

```text
├── .github/workflows/   # CI (privacy guard, typecheck, lint, build) + Pages deploy
├── .githooks/           # pre-commit privacy guard
├── public/              # PWA manifest, icons, future CC0 assets
├── scripts/             # repo tooling (check-private.mjs)
└── src/
    ├── engine/          # renderer, world, third-person game view, creator stage
    │   └── character/   # modular procedural character rig + fabric patterns
    ├── controls/        # touch thumbstick, drag-to-orbit, WASD, tap raycasting
    ├── systems/         # pure, serializable game state, character data, rules
    ├── audio/           # Web Audio unlock + procedural ambience
    ├── storage/         # IndexedDB save/load + JSON export/import
    └── ui/              # HTML/CSS HUD, menu, character creator
```

## Privacy: this repo is public

Some things must never be committed: research, design notes, personal
details and AI-agent notes.

- **`private/`** is git-ignored. Keep notes there. `CLAUDE.md`,
  `CLAUDE.local.md`, `.env*` and `*.private.*` are ignored too.
- **`scripts/check-private.mjs`** runs as a pre-commit hook and in CI. It
  blocks:
  - those paths, even if forced in with `git add -f`
  - anything that looks like an API key or private key
  - any term listed in your local `private/denylist.txt` (one per line), such
    as your real name or email. The deny-list never leaves your machine.
- Run it by hand with `npm run check:private`.

## 3D asset pipeline (Blender → `.glb`)

Cabin, interior and prop models are made in Blender and exported as stylized,
low-poly `.glb` files into `public/assets/`. They have to fit the iOS WebKit
memory budget (under 150 MB of runtime assets):

- **Compression:** export `.glb` with Draco (or Meshopt) compression on.
- **Textures:**
  - at most 1024×1024 for the cabin and terrain
  - at most 512×512 for props
  - prefer KTX2/Basis, and share texture atlases to cut draw calls
- **Before export:**
  - apply scale and rotation, with 1 Blender unit = 1 m
  - put origins at the floor or base center
- **Licensing:** only original, CC0, MIT or CC-BY assets. Record CC-BY
  attribution in [CREDITS.md](CREDITS.md).

## Deployment

Each push to `main` builds and deploys to GitHub Pages through
`.github/workflows/deploy.yml`. The live build is at the **Play Live** link at
the top of this README. CI fails if that link is ever removed.

## License

[MIT](LICENSE)
