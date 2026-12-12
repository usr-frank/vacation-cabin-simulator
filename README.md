# Vacation Cabin Simulator

### [▶ Play Live](https://usr-frank.github.io/vacation-cabin-simulator/)

<p align="center">
  <img src="docs/poster.jpg" width="420" alt="Vacation Cabin Simulator — Cozy 3D Retreat" />
</p>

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

> **Status: Milestone 8A, Radio & Lamplight.**
>
> - An old **walnut radio with a record deck** sits on the dresser. Tap it to
>   cycle through the folk hour, a spinning record and the weather report, then
>   back to quiet. Everything you hear is played live by the browser, with no
>   recordings and a soft burst of static as you tune.
> - **Kerosene lamps:** the table lamp inside and the lantern by the porch door.
>   Tap to light or put them out. Each one has a small, flickering flame and a
>   warm pool of light.
> - **Dusk follows your day, not a clock.** Once supper is done the sky slowly
>   turns peach and indigo. Your companion may suggest lighting the lamps, and
>   lighting one at dusk leaves a little paper note.
> - The bedtime recap remembers the radio and the lamplight.
> - Saves are now version 7 and remember the lamps and the radio.
>
> **Earlier milestones:** a skillet supper, a porch sip of coffee, the rocking
> chair and a bedtime recap (M7B); the Welcome Binder and first-day paper nudges
> (M7A); an
> enterable cabin with a woodstove, pour-over coffee, sweeping, a wall calendar
> and a bed (M6); a Blender-built A-frame cabin and clearing; the character
> creator; a companion who strolls the clearing; an entity-component
> architecture and versioned saves.

## The cabin interior

- **Getting in:** the door opens when you or your companion are within a couple
  of metres. Crossing the threshold fades the view warmly, turns the camera to
  face into the room and keeps it inside the walls and under the roof slope. If
  the camera would end up at your shoulder, your figure is hidden for a
  first-person view.
- **Same-room rule:** you can only tap, greet or be greeted by things in the
  room you are in, so nothing is picked through a wall.
- **Woodstove:** tap to lay a log and kindling (taken from the firewood you
  stacked), tap again to light it, tap to stoke it. It holds up to three logs.
  Heat eases up and down; the fire light, window glow, chimney smoke and crackle
  follow it.
- **Cast-iron skillet:** on the front of the stovetop. With the fire lit, tap it
  to cook supper (once a day): a procedural sizzle, rising steam and a paper
  note. It glows invitingly only while the fire is lit and supper is still to
  come; on a cold stove it suggests lighting the fire.
- **Pour-over coffee:** a fresh mug, with gentle steam and a paper-styled toast.
  Afterwards, on the porch or by the stove, **Sip your coffee** raises the mug for
  a slow sip.
- **Radio and record deck:** on the dresser. Each tap moves the dial: folk hour,
  record, weather report, off. The dial glows while it plays and the record
  spins at 33⅓. The music is procedural Web Audio, filtered like a small
  speaker, and fades as you walk away or step outside.
- **Kerosene lamps:** a table lamp inside and a lantern by the door, both unlit
  until you tap them. Lit, they flicker and throw warm light. After supper the
  sky turns to dusk, which is the moment they're meant for.
- **Broom and rag rug:** sweeping clears the pine needles scattered on the
  floorboards. They drift back a little each day.
- **Wall calendar:** tap it for a paper card with the current day and season, the
  day's small checklist, and past days crossed off.
- **Welcome Binder:** on the near end of the coffee counter. Tap it to page through
  the controls and the cozy loop. It's also in the **☰** menu.
- **Bed:** the card lists a few warm lines about the day (the fire, coffee,
  supper, sweeping, the rocking chair, the radio, the lamps; or "A quiet day. Those are good too.").
  "Sleep until morning" ends the day. The stove goes out, a little dust returns,
  and the day's chores and rituals reset. The lamps are out
  and the radio is quiet again by morning.
- **Assets:** the cabin and interior props are Draco `.glb` files
  (`cabin.glb`, `props/interior.glb`). The props share one 512² baked
  colour and normal atlas. If they are missing, procedural stand-ins appear.

## The clearing

- **Cabin:** a Blender-built A-frame (`public/assets/cabin.glb`, about
  7k triangles, one shared 1024² baked atlas). It has log siding, mossy
  shingles, a skylight, a stone chimney, a porch with rails, steps and a rocking
  chair (its own node, so it can rock), a hanging fern, a lantern and framed
  windows with flower boxes. The
  room inside is modelled too. If the model is missing or fails to load, a
  greybox cabin with the same footprint stands in automatically.
- **Light:** a TSL sky gradient with a sun glow and soft distance fog. A
  hemisphere light fills the shade and a warm low sun casts shadows; the
  shadow box follows the player and snaps to its texel grid, so edges don't
  swim or clip.
- **Life:** emissive windows, a lantern point light that flickers, instanced
  chimney smoke, and wind sway on pines and grass done in TSL (no custom GLSL).
- **Ground:** a painted grass map with a worn dirt path to the porch and the
  woodpile, plus a fine tiling grain so it stays crisp up close.

## Your companion

- **Who:** generated from the creator options you didn't pick. They have the
  opposite body type, plus a different name, haircut, skin tone, outfit and hair
  colour. If you later edit your character into a clash (for example, the same
  body type), a new companion takes their place. They are saved with your game.
- **Routine:** a stroll that loops porch view → woodpile → meadow → edge of the
  pines. At each stop they pause, face the view, breathe and glance around. Their
  route threads up the porch steps and around the cabin, and they step around
  trees and around you.
- **Saying hello:** walk within a couple of metres, or tap them from up to about
  3 m away. They turn to face you and say a line in a speech bubble that follows
  them. It never blocks your controls.
- **Cost:** they share the cached Blender part sets with your character, so a
  second character adds only a few meshes and no new atlas textures.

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

| Action   | Touch                                              | Desktop             |
| -------- | -------------------------------------------------- | ------------------- |
| Move     | Floating thumbstick (left half)                    | `WASD` / arrow keys |
| Porch    | Walk up the front steps                            | Same                |
| Camera   | Drag on the right half (orbit)                     | Click and drag      |
| Interact | Tap a glowing object up close                      | Click it up close   |
| Sit      | Tap the porch rocking chair; move or **Stand up**  | Same                |
| Radio    | Tap the radio to change station                    | Same                |
| Lamps    | Tap a lamp or the porch lantern                    | Same                |
| Go in    | Walk through the porch door                        | Same                |
| Say hi   | Walk up to or tap your companion                   | Same                |
| Menu     | **☰** button, top left (binder, character, saves) | Same                |

## Architecture

Simulation and rendering are kept apart, so game rules stay testable and saves
serialize cleanly:

- **`src/ecs/`** is a small entity-component system written in pure TypeScript
  (no Three.js, no DOM):
  - Entities are numbers, and components are plain data: `Transform`, `Mover`,
    `Body`, colliders, `Interactable`, `Appearance`, `NpcLoop`, `Seated`,
    `Sipping`, and the household's `Prop`, `Hearth`, `Brewer`, `Skillet` and
    `Dust`. Today's chores and rituals, the lamps and the radio station are mirrored
    into resources.
  - Systems run at a fixed 60 Hz step, in order: clock → hearth → player control
    → companion → movement → collision → interaction.
  - Randomness is seeded, so a run can be reproduced in tests.
  - The player, the companion, the woodpile, the stove and the other props, and
    every cabin, tree and stump collider are entities.
- **Household state** (`src/systems/interior.ts`, `chores.ts`) is pure: reducers
  take the save and return the next one (stove, dust, today's chores, calendar,
  lamps, radio). Dusk is derived from the day itself (after supper), never from
  the wall clock.
  After each change the game mirrors it into ECS components, and views only read
  those.
- **`src/engine/`** draws the ECS. Each frame it turns input into a move intent,
  steps the simulation, then places every character rig at its smoothly
  interpolated position and follows the player with the camera.
- **Saves** (`src/storage/schema.ts`) carry a `schemaVersion`, currently 7.
  `migrateSave()` upgrades older saves one step at a time:
  - v1 (Milestone 1)
  - v2 (adds your character)
  - v3 (adds your companion)
  - v4 (adds the stove, daily chores and calendar day)
  - v5 (adds the first-day guide: nudges done or dismissed)
  - v6 (adds today's rituals: a skillet supper, a sip of coffee, the rocking chair)
  - v7 (adds the kerosene lamps and the radio station, plus two rituals)

  Each step is pure and deterministic. A save from a newer version is refused
  rather than downgraded. Unit tests cover every path, a JSON export → import
  round trip, and bad data.

- **Lint rules:** ESLint stops the pure layers (`src/ecs`, `src/systems`, the
  schema) from importing Three.js, the engine, the UI or browser globals.

## Tech stack

- [Three.js](https://threejs.org/) `WebGPURenderer` (falls back to WebGL 2 on its own)
- TypeScript (strict) + [Vite](https://vite.dev/) + [Vitest](https://vitest.dev/)
- Web Audio API for procedural ambience (wind, fire crackle, skillet sizzle, chair creak) and a procedural radio (folk, record, weather)
- IndexedDB for saves

## Getting started

Requires Node.js 20.19 or newer.

```bash
npm install          # also enables the privacy pre-commit hook
npm run dev          # dev server (reachable on your LAN for iPhone testing)
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint + Prettier check
npm test             # Vitest unit tests (ECS systems, companion, save migrations)
npm run build        # production build to dist/
npm run preview      # serve the production build
npm run check:assets # mobile asset budget (Draco, textures, RAM, character tris)
```

To test on an iPhone, run `npm run dev` and open the printed `Network:` URL in
Safari on a phone on the same Wi-Fi.

## Project layout

```text
├── .github/workflows/   # CI (privacy, assets, typecheck, lint, tests, build) + deploy
├── .githooks/           # pre-commit privacy guard
├── public/              # PWA manifest, icons
│   └── assets/          # Draco .glb models (cabin.glb, props/, characters/*.glb)
├── scripts/             # repo tooling (check-private.mjs, check-assets.mjs)
├── tools/blender/       # Blender scripts that generate the .glb assets
└── src/
    ├── ecs/             # pure ECS: world + fixed-step runner, components,
    │   │                # clearing and household props, companion routes, systems/
    ├── engine/          # Three.js views: renderer, scenery, third-person view
    │   │                # (draws the ECS), creator stage, GLTF/Draco loader
    │   ├── character/   # socket rig, .glb part sets + cache, animation,
    │   │                # procedural fallback parts and fabric patterns
    │   └── environment/ # sky + sun, ground, forest, cabin, smoke
    ├── controls/        # touch thumbstick, drag-to-orbit, WASD, tap raycasting
    ├── systems/         # pure rules + data: character options, companion,
    │                    # chores, interior (stove, dust, calendar), dialogue,
    │                    # world layout, game state
    ├── audio/           # Web Audio unlock + procedural ambience
    ├── storage/         # versioned save schema + migrations, IndexedDB, JSON
    └── ui/              # HTML/CSS HUD, menu, speech bubble, paper cards,
                         # character creator
```

## Privacy: this repo is public

Some things must never be committed: research, design notes, personal
details and AI-agent notes.

- **`private/`** is git-ignored. Keep notes there. `CLAUDE.md`,
  `CLAUDE.local.md`, repo-local agent skills in `.claude/skills/`, `.env*` and
  `*.private.*` are ignored too.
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
3. exports `public/assets/cabin.glb` with Draco compression, with the door and
   the porch rocking chair as their own nodes (`Door`, `RockingChair`) so the game
   can swing and rock them

Options: `-- --size 512` for a smaller atlas, `-- --blend cabin.blend` to also
save an editable `.blend`. Blender's own app ships the Draco library. The pip
`bpy` module (`python tools/blender/build_cabin.py`) works too, but it may lack
Draco; the script then stops and prints a one-line
`npx @gltf-transform/cli draco` command that compresses the file.

### Rebuild the interior props

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_interior_props.py
```

This writes `public/assets/props/interior.glb`: the woodstove, cast-iron
skillet, radio with record deck, coffee station, broom, rag rug, Welcome Binder
and wall calendar, with one shared 512² baked atlas and named markers
(`FireOrigin`, `SteamOrigin`, `SizzleOrigin`) that the game attaches the fire
light and steam to. The radio's `DialGlow` and `RadioRecord` are their own
nodes, so the dial can glow and the record can spin about its spindle. It reuses the cabin script's materials and baking helpers, so run it
from the repo root. The same Draco notes as above apply.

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
