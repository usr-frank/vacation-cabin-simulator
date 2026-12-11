/// <reference types="vite/client" />

declare module 'virtual:asset-list' {
  /** Files under public/assets/ (relative paths) present when the app was built. */
  export const assets: readonly string[];
}
