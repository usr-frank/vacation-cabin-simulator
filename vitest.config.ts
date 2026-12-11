import { defineConfig } from 'vitest/config';

// Unit tests cover the pure layers (ECS, systems, save schema): Node, no DOM, no
// Vite plugins, so they stay fast and run before any asset is built.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
