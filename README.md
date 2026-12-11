# Vacation Cabin Simulator

A cozy, browser-playable 3D first-person simulator: restore, maintain and live in
a remote vacation cabin through four seasons, with an optional short-term rental
loop of quirky guests, handwritten guestbook notes, and off-grid or luxury
upgrades.

- **Plays in the browser:** built first for **iOS Safari** (iPhone and iPad,
  including "Add to Home Screen"). Desktop mouse and keyboard also work.
- **No backend:** saves stay on your device (IndexedDB) and you can export them
  as JSON.
- **Open source:** MIT code. Assets are CC0, MIT or CC-BY only (see
  [CREDITS.md](CREDITS.md)).

> **Status:** early scaffold. You can walk around a greybox cabin clearing and tap
> the woodpile to stack firewood. That's it for now.

## Controls

| Action   | Touch                           | Desktop             |
| -------- | ------------------------------- | ------------------- |
| Move     | Floating thumbstick (left half) | `WASD` / arrow keys |
| Look     | Drag on the right half          | Click and drag      |
| Interact | Tap an object                   | Click an object     |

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
    ├── engine/          # renderer, world, player camera, render loop
    ├── controls/        # touch thumbstick, drag-to-look, WASD, tap raycasting
    ├── systems/         # pure, serializable game state and rules (no Three.js)
    ├── audio/           # Web Audio unlock + procedural ambience
    ├── storage/         # IndexedDB save/load + JSON export/import
    └── ui/              # HTML/CSS HUD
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

## Deployment

Each push to `main` builds and deploys to GitHub Pages through
`.github/workflows/deploy.yml`. One-time setup: **Settings → Pages → Source:
GitHub Actions**.

## License

[MIT](LICENSE)
