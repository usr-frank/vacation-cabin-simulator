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

> **Status: Milestone 11, Character Graphics Overhaul.**
>
> - **Real, skinned characters.** You and your companion are now smooth,
>   stylized skinned meshes (built from the CC0 Quaternius base characters) with
>   softened, cozy proportions, matte skin, warm eyes and real hair.
> - **Natural motion.** An `AnimationMixer` cross-fades breathing idles, a walk
>   that matches your speed step for step, a jog at full tilt, and a relaxed
>   seated pose for the porch rocker and the canoe. Heads glance about, older
>   adults stoop a little, and the arm really lifts your mug to sip.
> - **Five tailored outfits** with baked fabric (plaid, denim, cable knit,
>   quilted nylon, fleece) and no skin poking through, under 10,000 triangles
>   in every combination. Your saved characters (v12) look the same, only better.
>
> **Milestone 10, The Guestbook & Two Ways to Live:**
>
> - **A paper guestbook** sits on the side table beside the lamp (and in the ☰
>   menu). Tick **Open to weekend guests** and, some nights while you sleep, a
>   guest stays: they leave a few dollars in the jar and a handwritten note in the
>   book. Cosy off-grid cabins get poetic notes, boutique ones get glowing ratings.
>   Hosting is entirely optional, and closing the book is just a tap.
> - **Off-Grid Grit or Boutique Glamping.** Spend the jar at the carpenter's
>   catalogue on the back page, in any mix you like:
>   - _Grit:_ a **herb and kitchen garden** box by the porch (water it, and snip the
>     herbs when bushy) and a wood-fired **barrel sauna**.
>   - _Boutique:_ **solar string lights** that glow at dusk, an **espresso bar** on
>     the counter, and a cedar **hot tub**.
>     Each only appears once you have built it, so a plain cabin stays unplugged.
> - **A long day's recap fits.** The bedtime card now scrolls its list, with
>   "Sleep until morning" always in reach, even on a small phone held sideways.
> - Saves are now version 12 and remember your guests, upgrades and herb box.
>
> **Earlier milestones:** dawn on the lake with a canoe and fishing (M9C); stone
> skipping and wildlife (M9B); four seasons and weather, with yard work and starry
> nights (M9A); the living grounds with a lake, dock and campfire (M8B); the radio
> with a record deck, kerosene lamps and dusk (M8A); a skillet supper, a porch sip
> of coffee, the rocking chair and a bedtime recap (M7B); the Welcome Binder and
> first-day paper nudges (M7A); an enterable cabin with a woodstove, pour-over
> coffee, sweeping, a wall calendar and a bed (M6); a Blender-built A-frame cabin
> and clearing; the character creator; a companion who strolls the clearing; an
> entity-component architecture and versioned saves.

### Dawn on the lake (Milestone 9C)

- **First light.** Every morning after you sleep begins at dawn: the cove is
  rose and gold under a soft mist, the birds start up, and your companion
  remarks on the light. It clears gently once you brew your coffee or step out
  onto the dock.
- **Paddle the canoe.** Tap the canoe moored beside the dock to climb in, then
  steer with the thumbstick (or WASD) round the misty cove. The oar dips make
  little ripples and a soft splash, and the canoe glides to a stop when you
  stop. A **Return to dock** button brings you back whenever you like.
- **Fish from the dock.** Tap the cane rod at the dock's end, cast a bobber and
  wait as long as you please. When the bobber starts to tug, tap to reel in a
  trout, perch or sunfish. You always let it go again.

### Stone skipping and wildlife (Milestone 9B)

- **Skip stones at the lake.** Tap the little pile of flat stones by the dock to
  step up to the water. Pull back and let go (a flick on a phone) to send a
  stone skipping: flat and quick skips best, a high lob just plunks. Ripples
  spread from every skip, with a soft "plip" for each and a "plunk" when it sinks.
  Your companion cheers, and the game quietly keeps your personal best. There is
  no score and no timer. Walk away when you are done.
- **Wildlife.** Loons drift (and dive) on the lake and call across the water.
  Deer step out at the meadow's edge in the evening. Birds flit between the
  pines, and fireflies wink round the campfire on summer evenings. The seasons
  and weather decide who turns up: fewer loons and birds in rain and snow, no
  fireflies in winter.

### Four seasons and weather (Milestone 9A)

- **The year turns.** The wall calendar moves through spring, summer, autumn and
  winter, 28 days each. Sky, light, fog, ground, ferns, wildflowers and the lake
  all change with the season, easing in over a few seconds each morning.
- **Weather** is different every day but never random: the same day always has
  the same weather. Spring rain, summer sun, autumn wind, winter snow and misty
  mornings, each with its own light and sound (rain on the leaves, wind in the
  pines, birdsong by day, crickets on summer evenings). The calendar shows the
  day's weather, and your morning note mentions it.
- **Yard work.** In autumn, leaf piles gather round the clearing; in winter,
  snow mounds. Tap one to rake or shovel it away. There is no hurry: an ignored
  pile costs nothing, and spring melts them all. The bedtime recap remembers.
- **Snow lies on the cabin roof,** the firepit benches and the fallen logs, and
  deepens through winter.
- **Starry nights.** After supper on a clear evening the stars come out over the
  campfire.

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
- **Bed:** it glows softly when you are close enough to tap it. The card lists
  a few warm lines about the day (the fire, coffee, supper, sweeping, the
  rocking chair, the radio, the lamps, the campfire; or "A quiet day. Those are
  good too.").
  "Sleep until morning" ends the day. The stove goes out, a little dust returns,
  and the day's chores and rituals reset. The lamps are out, the radio is
  quiet and the campfire is cold ash again by morning.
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
- **Ground:** a gently shaped heightfield with a painted grass map. Worn dirt
  paths run to the porch, the woodpile, the shed and the lake, with sandy, muddy
  shores. A fine tiling grain keeps it crisp up close.
- **Rocking chair:** sitting down switches to a first-person view from the
  chair. It sways with the rocking and you can drag to look around (within a
  comfortable arc). The **Third person** pill shows you in the chair instead;
  **First person** switches back.

## The grounds

- **Mountains:** three faceted, low-poly ridges ring the horizon, each hazier
  and bluer with distance. They warm to peach and indigo at dusk.
- **Lake:** one still sheet of water over a dipped lakebed. It shades from
  clear green-teal at the edge to deep blue, mirrors the sky at grazing
  angles and shimmers with slow ripples. Soft mist drifts low over it. It is
  all TSL on a standard material, with no custom shaders. You can't wade in;
  the shore gently stops you.
- **Dock and canoe:** a weathered plank dock on posts that you can walk to the
  end of. A red canvas canoe bobs on its rope beside it, and there is a little
  pile of flat stones on the shore, saved for skipping one day.
- **Firepit:** a ring of field stones with log benches looking out over the
  water. Lighting it uses two logs. The campfire burns until morning, with a
  flickering point light, flames, rising sparks, smoke and a procedural crackle
  that fades with distance and indoors.
- **Tool shed:** board-and-batten walls, a shingled roof and a red door, with a
  lean-to over a parked ATV and a push mower and a rack of garden tools. No
  screens, just tools.
- **Decor:** ferns, wildflowers (daisies, lupines, buttercups), fallen mossy
  logs, reeds, cattails and rocks, each drawn as one instanced mesh.
- **Assets:** `props/grounds.glb` (about 9k triangles, one 512² baked atlas).
  The terrain, lake and mountains are procedural. If the model is missing,
  code-built stand-ins take its place.

## Your companion

- **Who:** generated from the creator options you didn't pick. They have the
  opposite body type, plus a different name, haircut, skin tone, outfit and hair
  colour. If you later edit your character into a clash (for example, the same
  body type), a new companion takes their place. They are saved with your game.
- **Routine:** a stroll that loops porch view → stove → cabin → woodpile →
  meadow → firepit → dock → edge of the pines. When the campfire is lit they
  have a warm word for it. At each stop they pause, face the view, breathe and glance around. Their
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

- **Skinned characters:** `public/assets/characters/character_male.glb` and
  `character_female.glb` each hold one 65-bone skeleton and every part, skinned
  to it: skin, eyes, brows, reading glasses, the 6 haircuts and the 5 outfits.
  They are built by `tools/blender/build_character_skinned.py` from the CC0
  [Quaternius](https://quaternius.com) Universal Base Characters (see
  [CREDITS.md](CREDITS.md)), softened for a cozy look: shorter, narrower
  shoulders, a slightly larger head, matte skin (roughness 0.7).
- **Outfits** are shells grown from the body itself, so they follow every bone.
  Each outfit hides the skin underneath it (only a rim under each hem stays),
  so nothing pokes through while walking or sitting, and it saves triangles.
  Every outfit has one 512² atlas: fabric colour with baked ambient occlusion,
  plus a normal map.
- **Tinting:** skin, brow and hair materials carry near-white detail maps and
  are tinted per character, so every skin tone and hair colour shares the same
  textures.
- **Triangle budget:** every body × age × hair × outfit combination is under
  10,000 triangles. The worst case is 9,142 (male) and 9,467 (female), both in
  the puffer vest with the fullest haircut and glasses.
- **Fallback:** if the files are missing, or fail to load, the game builds the
  older code-made character on a simple socket rig, so there is always someone
  to play.
- **Memory:** the files are reference-counted and shared between the creator
  and the game. `SkeletonUtils.clone()` gives each character its own skeleton
  but shares geometry and textures; only the tinted materials are per
  character. At most two unused files stay cached. Cycling every creator option
  three times keeps GPU geometry and texture counts flat.

### Animation

- **Clips:** `public/assets/characters/anims.glb` has four clips from the CC0
  Quaternius Universal Animation Library: `Idle_Loop`, `Walk_Loop`,
  `Jog_Fwd_Loop` and `Sitting_Idle_Loop`. They are retargeted by bone name onto
  each body when first used (rotations relative to the rest pose, hip motion
  scaled to the body's height) and cached.
- **Blending:** an `AnimationMixer` cross-fades idle, walk, jog and sitting by
  weight. Walk and jog share one phase, so the change of gait never stutters,
  and the walk plays at a rate matched to ground speed, so feet don't slide.
- **Seated:** the porch rocker and the canoe blend into the sitting clip, with
  the hips moved onto the seat.
- **Small touches on top:** idle head glances, a gentler idle stance with
  relaxed hands, a slight stoop for older adults, and a two-bone arm reach
  that lifts the mug to the lips when you sip.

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
| View     | **Third person** / **First person** pill (seated)  | Same                |
| Campfire | Tap the firepit by the lake (uses 2 logs)          | Same                |
| Dock     | Walk down the lake path and out along the planks   | Same                |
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
    `Dust`. Today's chores and rituals, the lamps, the radio station and the
    campfire are mirrored into resources. A `blocked` resource keeps bodies out
    of the lake (the dock stays walkable).
  - Systems run at a fixed 60 Hz step, in order: clock → hearth → player control
    → companion → movement → collision → interaction.
  - Randomness is seeded, so a run can be reproduced in tests.
  - The player, the companion, the woodpile, the stove and the other props, the
    firepit, dock and shed, and every cabin, tree, stump, shed, bench and fallen
    log collider are entities.
- **Household state** (`src/systems/interior.ts`, `chores.ts`, `grounds.ts`)
  is pure: reducers take the save and return the next one (stove, dust, today's
  chores, calendar, lamps, radio, campfire). Dusk is derived from the day itself (after supper), never from
  the wall clock.
  After each change the game mirrors it into ECS components, and views only read
  those.
- **`src/engine/`** draws the ECS. Each frame it turns input into a move intent,
  steps the simulation, then places every character rig at its smoothly
  interpolated position and follows the player with the camera.
- **Saves** (`src/storage/schema.ts`) carry a `schemaVersion`, currently 12.
  `migrateSave()` upgrades older saves one step at a time:
  - v1 (Milestone 1)
  - v2 (adds your character)
  - v3 (adds your companion)
  - v4 (adds the stove, daily chores and calendar day)
  - v5 (adds the first-day guide: nudges done or dismissed)
  - v6 (adds today's rituals: a skillet supper, a sip of coffee, the rocking chair)
  - v7 (adds the kerosene lamps and the radio station, plus two rituals)
  - v8 (adds the grounds: whether the campfire is burning, and if it was lit today)
  - v9 (adds the yard: which leaf piles and snow mounds are waiting to be cleared)
  - v10 (adds the lake: your best stone skip, and today's throws)
  - v11 (adds your catches and whether you paddled today, and the dawn flag)
  - v12 (adds weekend hosting, the upgrades you have built, and the herb garden)

  Each step is pure and deterministic. A save from a newer version is refused
  rather than downgraded. Unit tests cover every path, a JSON export → import
  round trip, and bad data.

- **Lint rules:** ESLint stops the pure layers (`src/ecs`, `src/systems`, the
  schema) from importing Three.js, the engine, the UI or browser globals.

## Tech stack

- [Three.js](https://threejs.org/) `WebGPURenderer` (falls back to WebGL 2 on its own)
- TypeScript (strict) + [Vite](https://vite.dev/) + [Vitest](https://vitest.dev/)
- Web Audio API for procedural ambience (wind, rain, birds, crickets, stove and campfire crackle, skillet sizzle, chair creak) and a procedural radio (folk, record, weather), skipping-stone plips and loon calls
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
    │   ├── character/   # skinned characters (mixer, retargeting, IK),
    │   │                # shared .glb cache, procedural fallback rig
    │   └── environment/ # sky + sun, mountains, ground, lake, forest, cabin,
    │                    # grounds (shed, dock, firepit, decor), smoke
    ├── controls/        # touch thumbstick, drag-to-orbit, WASD, tap raycasting
    ├── systems/         # pure rules + data: character options, companion,
    │                    # chores, interior (stove, dust, calendar), grounds
    │                    # (campfire), dialogue,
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
3. exports `public/assets/cabin.glb` with Draco compression, with the door, the
   porch rocking chair and the bed as their own nodes (`Door`, `RockingChair`,
   `Bed`) so the game can swing, rock and highlight them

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

### Rebuild the grounds

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_grounds.py
```

This writes `public/assets/props/grounds.glb`. It has one node per placed model
(`Shed` with its `ShedDoor`, `ATV`, `Mower`, `ToolRack`, `Dock`, `Canoe`,
`Firepit`, `FlatStones`) and small templates the game scatters as instances
(`LogBench`, `Fern`, `Wildflowers`, `FallenLog`, `Reeds`, `ShoreRock`). All of
them share one 512² baked atlas. Like the interior props, it reuses the cabin
script's helpers and has the same Draco notes.

### Rebuild the characters

The source packs are not in the repo. Download the free **Universal Base
Characters** and **Universal Animation Library** (Standard) from Quaternius and
unzip them into `private/vendor/quaternius/` (git-ignored). Then:

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/build_character_skinned.py
```

This takes a few minutes and writes `anims.glb`, `character_male.glb` and
`character_female.glb` to `public/assets/characters/`. For each body it:

1. imports the body and the hairstyles, and builds the bob and the curls
2. softens the proportions (bones only move, so the clips still fit)
3. lifts any hair that sinks into the scalp
4. decimates by region, grows each outfit's layers from one smoothed copy of
   the body, and hides the skin each outfit covers
5. bakes each outfit's 512² atlas (colour × ambient occlusion, plus normals)
6. prints the worst triangle count per outfit, and exports a Draco `.glb`

Options:

- `-- --stage anims` (or `body`) rebuilds only the clips (or only the bodies)
- `-- --bodies female` rebuilds one body
- `-- --samples 48` sets the bake quality
- `-- --preview DIR` saves Workbench previews of every outfit
- `-- --blend out.blend` also saves an editable `.blend`

The script fails if any combination could reach 10,000 triangles, or if Draco
is missing (use Blender.app, not the pip `bpy` module).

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
- the worst combination in a `public/assets/characters/character_*.glb` (skin,
  eyes, brows, glasses, the biggest haircut, and one outfit with the skin it
  leaves bare) reaches 10,000 triangles. It is currently 9,467.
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
