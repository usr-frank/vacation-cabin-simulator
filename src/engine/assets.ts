import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AnimationClip, Group } from 'three/webgpu';
import { assets } from 'virtual:asset-list';

let loader: GLTFLoader | undefined;
let draco: DRACOLoader | undefined;

/** GLTF loader with Draco decoding served from our own origin (public/draco/). */
function getLoader(): GLTFLoader {
  if (!loader) {
    draco = new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    draco.setDecoderConfig({ type: 'wasm' });
    loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
  }
  return loader;
}

/** True if `public/assets/<path>` was present when the app was built. */
export function hasAsset(path: string): boolean {
  return assets.includes(path);
}

/**
 * Loads `public/assets/<path>` if it exists. Resolves to undefined when the asset is
 * absent or fails to load, so callers can keep a procedural fallback.
 */
export async function loadModel(path: string): Promise<Group | undefined> {
  return (await loadGltf(path))?.scene;
}

/** A loaded .glb: its scene and any animation clips. */
export interface LoadedGltf {
  scene: Group;
  animations: AnimationClip[];
}

/** Like `loadModel`, but keeps the file's animation clips too. */
export async function loadGltf(path: string): Promise<LoadedGltf | undefined> {
  if (!hasAsset(path)) return undefined;
  try {
    const gltf = await getLoader().loadAsync(`${import.meta.env.BASE_URL}assets/${path}`);
    return { scene: gltf.scene, animations: gltf.animations };
  } catch (err) {
    console.warn(`Could not load ${path}; using the fallback.`, err);
    return undefined;
  }
}

/** Frees the Draco worker pool once no more models are expected. */
export function releaseLoaders(): void {
  draco?.dispose();
  draco = undefined;
  loader = undefined;
}
