import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Default unit-test config: only the app tests under `src/`. The database rules
// tests need the Firebase emulator and live in `rules-tests/`, so they use
// `vitest.rules.config.ts` instead and never run on a plain `npm test`.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['src/**/*.test.ts'],
    },
  }),
);
