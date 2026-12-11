import { ACESFilmicToneMapping, PCFSoftShadowMap, WebGPURenderer } from 'three/webgpu';

export const MAX_PIXEL_RATIO = 1.5;

/** WebGPU when available, automatic WebGL 2 fallback otherwise (e.g. older iOS Safari). */
export async function createRenderer(container: HTMLElement): Promise<WebGPURenderer> {
  const renderer = new WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  await renderer.init();
  renderer.domElement.classList.add('scene-canvas');
  container.appendChild(renderer.domElement);
  return renderer;
}

export function backendName(renderer: WebGPURenderer): string {
  return 'isWebGPUBackend' in renderer.backend ? 'WebGPU' : 'WebGL 2';
}
