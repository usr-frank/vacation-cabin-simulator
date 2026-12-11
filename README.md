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

> **Status: Milestone 3, Cabin Exterior + Golden-Hour Clearing.**
>
> - On first launch you create your cabin keeper on a warmly lit turntable.
> - Then you walk them up a dirt path to a timber A-frame cabin at golden hour.
>   It has glowing windows, a flickering porch lantern, chimney smoke and pines
>   that sway in the wind.
> - You can climb the steps onto the porch and tap the woodpile to stack
>   firewood.
> - The **☰** menu lets you edit or recreate your character, and export or
>   import your save.

## The clearing

- **Cabin:** a Blender-built A-frame (`public/assets/cabin.glb`, about
  3k triangles, one shared 1024² baked atlas). It has log siding, a shingled
  roof, a stone chimney, a porch deck with rails and steps, and framed
  windows with flower boxes. If the model is missing or fails to load, a
  greybox cabin with the same footprint stands in automatically.
- **Light:** a TSL sky gradient with a sun glow and soft distance fog. A
  hemisphere light fills the shade and a warm low sun casts shadows; the
  shadow box follows the player and snaps to its texel grid, so edges don't
  swim or clip.
- **Life:** emissive windows, a lantern point light that flickers, instanced
  chimney smoke, and wind sway on pines and grass done in TSL (no custom GLSL).
- **Ground:** a painted grass map with a worn dirt path to the porch and the
  woodpile, plus a fine tiling grain so it stays crisp up close.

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
| Porch    | Walk up the front steps         | Same                |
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
npm run check:assets # mobile asset budget (Draco, texture sizes, RAM)
```

To test on an iPhone, run `npm run dev` and open the printed `Network:` URL in
Safari on a phone on the same Wi-Fi.

## Project layout

```text
├── .github/workflows/   # CI (privacy guard, typecheck, lint, build) + Pages deploy
├── .githooks/           # pre-commit privacy guard
├── public/              # PWA manifest, icons
│   └── assets/          # Draco .glb models (cabin.glb)
├── scripts/             # repo tooling (check-private.mjs, check-assets.mjs)
├── tools/blender/       # Blender scripts that generate the .glb assets
└── src/
    ├── engine/          # renderer, world, third-person game view, creator stage,
    │   │                # GLTF/Draco loader (assets.ts), disposal helpers
    │   ├── character/   # modular procedural character rig + fabric patterns
    │   └── environment/ # sky + sun, ground, forest, cabin, smoke, shared layout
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

Models are generated by scripts in `tools/blender/` and exported as stylized,
low-poly, Draco-compressed `.glb` files into `public/assets/`.

### Rebuild the cabin

From the repo root on a Mac with Blender installed:

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_cabin.py
```

This takes under a minute. The script:

1. models the cabin in metres, with scale and rotation applied and the origin
   at the floor centre
2. bakes one shared 1024² atlas (colour with ambient occlusion multiplied in)
   plus a normal map
3. exports `public/assets/cabin.glb` with Draco compression

Options: `-- --size 512` for a smaller atlas, `-- --blend cabin.blend` to also
save an editable `.blend`. Blender's own app ships the Draco library. The pip
`bpy` module (`python tools/blender/build_cabin.py`) works too, but it may lack
Draco; the script then stops and prints a one-line
`npx @gltf-transform/cli draco` command that compresses the file.

### Loading

`src/engine/assets.ts` loads models with GLTFLoader and DRACOLoader. The Draco
decoder is copied out of the `three` package into `public/draco/` (git-ignored)
on every dev or build run, so it is served from our own origin with no CDN.
Missing or broken models fall back to code-built stand-ins.
`src/engine/disposal.ts` frees an object's geometries, materials and textures
when it is removed.

### Budget check

`npm run check:assets` runs in CI and before every deploy. It fails if:

- any `.glb` is not Draco-compressed, or references external images
- a texture is over 1024×1024 (cabin and terrain), or over 512×512 for
  anything under `public/assets/props/`
- the estimated runtime memory of everything in `public/assets/` passes
  150 MB, the iOS WebKit budget

### Rules

- prefer KTX2/Basis textures and shared atlases, to cut memory and draw calls
- only original, CC0, MIT or CC-BY assets. Record CC-BY attribution in
  [CREDITS.md](CREDITS.md).

## Deployment

Each push to `main` builds and deploys to GitHub Pages through
`.github/workflows/deploy.yml`. The live build is at the **Play Live** link at
the top of this README. CI fails if that link is ever removed.

## License

[MIT](LICENSE)
