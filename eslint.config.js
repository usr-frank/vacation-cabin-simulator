import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'private', 'public/draco', '.claude'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
    },
  },
  { files: ['scripts/**/*.mjs'], languageOptions: { globals: { ...globals.node } } },
  {
    // Pure simulation layers: serializable data and rules only. Three.js objects
    // live in src/engine/ and sync from the ECS each frame.
    files: ['src/ecs/**/*.ts', 'src/systems/**/*.ts', 'src/storage/schema.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['three', 'three/*'],
              message: 'Keep Three.js out of the ECS/state layers; add a view in src/engine/.',
            },
            {
              group: ['**/engine/**', '**/ui/**', '**/controls/**', '**/audio/**'],
              message: 'Pure layers must not depend on views, UI, input or audio.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ecs/**/*.ts', 'src/systems/**/*.ts', 'src/storage/schema.ts'],
    ignores: ['**/*.test.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'navigator', 'indexedDB', 'localStorage'].map((name) => ({
          name,
          message: 'Pure layers must not touch the DOM or browser storage.',
        })),
      ],
    },
  },
  prettier,
);
