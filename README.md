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

> **Status: Milestone 4, Blender Characters + Living Animation.**
>
> - On first launch you create your cabin keeper on a rim-lit turntable. They
>   are built from Blender-authored stylized parts, and they breathe, shift
>   their weight and glance around.
> - Then you walk them up a dirt path to a timber A-frame cabin at golden hour.
>   The walk cycle keeps pace with the thumbstick or keys.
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

Your character is saved in IndexedDB with the rest of your save.

### Parts

- **Blender-authored parts:** characters are assembled from modular, stylized
  parts in `public/assets/characters/`, one Draco `.glb` per set:
  - `body.glb`: male and female bodies, with face, hands, bare arms and glasses
  - `hair.glb`: the 6 haircuts
  - `outfit_*.glb`: one file per outfit, with collars, cuffs, pockets, folds
    and boots
- **Atlases:** each set shares one 512² atlas (colour with baked ambient
  occlusion) plus a baked normal map. Skin, brow and hair materials are tinted
  at runtime, so every skin tone and hair colour reuses the same textures.
- **Triangle budget:** all 180 body × age × hair × outfit combinations measure
  between 5,392 and 8,024 triangles, under the 10,000 cap.

| Set    | Triangles                                                                 |
| ------ | ------------------------------------------------------------------------- |
| Body   | male 1,904 · female 1,984 (+320 bare arms, +352 glasses)                  |
| Hair   | crop 676 · swept 676 · bob 780 · long 948 · bun 964 · curls 2,416         |
| Outfit | overalls 2,648 · knit 2,812 · puffer 2,924 · fleece 3,040 · flannel 3,272 |

- **Rig:** a light rig with no skinning. Each part hangs off a named socket
  (`hips`, `spine`, `head`, `armL/R`, `foreL/R`, `legL/R`, `shinL/R`), so
  elbows and knees bend and the chest breathes.
- **Fallback:** if a set hasn't been exported, or fails to load, that slot
  falls back to the code-built procedural part, so the game always has a
  character.
- **Memory:** sets are reference-counted and shared between the creator and
  the game. At most two unused sets stay cached; older ones are disposed.
  Swapping options frees every replaced mesh, material clone and texture; a
  repeated swap test keeps GPU geometry and texture counts flat.

### Animation

- **Idle:** gentle breathing in the chest and shoulders, a slow shift of
  weight, and small head glances.
- **Walk:** the cycle advances with distance travelled, so feet don't slide at
  any thumbstick speed. It adds bent knees and elbows, opposite arm swing,
  hip sway and twist, and a little bob and lean. It blends smoothly into and
  out of idle.

The creator pedestal uses two warm rim lights and a low bounce light so skin
tones, hair silhouettes and fabric textures stand out on a phone screen.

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
npm run check:assets # mobile asset budget (Draco, textures, RAM, character tris)
```

To test on an iPhone, run `npm run dev` and open the printed `Network:` URL in
Safari on a phone on the same Wi-Fi.

## Project layout

```text
├── .github/workflows/   # CI (privacy guard, typecheck, lint, build) + Pages deploy
├── .githooks/           # pre-commit privacy guard
├── public/              # PWA manifest, icons
│   └── assets/          # Draco .glb models (cabin.glb, characters/*.glb)
├── scripts/             # repo tooling (check-private.mjs, check-assets.mjs)
├── tools/blender/       # Blender scripts that generate the .glb assets
└── src/
    ├── engine/          # renderer, world, third-person game view, creator stage,
    │   │                # GLTF/Draco loader (assets.ts), disposal helpers
    │   ├── character/   # socket rig, .glb part sets + cache, animation,
    │   │                # procedural fallback parts and fabric patterns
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

### Rebuild the character parts

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_character_parts.py
```

This takes about a minute and writes the 7 part sets to
`public/assets/characters/`. For each set it:

1. models every variant around the rig's named sockets, in metres
2. unwraps all the variants into one shared UV layout
3. bakes a 512² atlas: colour with ambient occlusion multiplied in, plus a
   tangent-space normal map
4. prints per-variant triangle counts, and exports a Draco `.glb`

Options:

- `-- --sets body,hair` rebuilds only some sets; the names are `body`, `hair`,
  `flannel`, `knit`, `puffer`, `overalls` and `fleece`
- `-- --size 256` gives smaller atlases (512 is the maximum)
- `-- --samples 48` sets the bake quality
- `-- --blend parts.blend` also saves an editable `.blend`

The script fails if any combination could reach 10,000 triangles. As with the
cabin, it prints a `gltf-transform draco` command if your Blender build has no
Draco.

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
  anything under `public/assets/props/` or `public/assets/characters/`
- the heaviest body, hair and outfit variants under
  `public/assets/characters/` add up to 10,000 triangles or more. This is a
  worst case that assumes every optional part is shown; it is currently
  8,344.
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
