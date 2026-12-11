import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);
const DRACO_FILES = ['draco_decoder.wasm', 'draco_wasm_wrapper.js', 'draco_decoder.js'];
const ASSET_LIST_ID = 'virtual:asset-list';

/**
 * - Copies the Draco decoder that ships with `three` into public/draco/ (git-ignored),
 *   so it is served from our own origin and works offline — no CDN.
 * - Exposes `virtual:asset-list`: the files present in public/assets/ at build time,
 *   so the game only requests models that exist (no 404s / console errors).
 */
function cabinAssets(): Plugin {
  return {
    name: 'cabin-assets',
    config() {
      // Runs before Vite indexes public/, so the decoder is served on a fresh clone too.
      const src = dirname(require.resolve('three/addons/libs/draco/gltf/draco_decoder.js'));
      const dest = 'public/draco';
      mkdirSync(dest, { recursive: true });
      for (const f of DRACO_FILES) copyFileSync(join(src, f), join(dest, f));
    },
    resolveId(id) {
      return id === ASSET_LIST_ID ? `\0${ASSET_LIST_ID}` : undefined;
    },
    load(id) {
      if (id !== `\0${ASSET_LIST_ID}`) return undefined;
      const dir = 'public/assets';
      const files = existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }) : [];
      const list = files
        .map((f) => f.replaceAll('\\', '/'))
        .filter((f) => /\.(glb|ktx2)$/i.test(f));
      return `export const assets = ${JSON.stringify(list.sort())};`;
    },
  };
}

// Relative base so the build works at https://<user>.github.io/<repo>/ and locally.
export default defineConfig({
  base: './',
  plugins: [cabinAssets()],
  // three/addons (GLTFLoader, DRACOLoader, ...) import 'three'; point them at the
  // WebGPU build so only one renderer build is bundled.
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  server: { host: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
