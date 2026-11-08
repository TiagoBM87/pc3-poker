import { defineConfig } from 'vitest/config';

// Database rules tests. They run against the Realtime Database emulator, so
// they are executed through:
//   npm run test:rules:emulator
// which wraps this config in `firebase emulators:exec`.
export default defineConfig({
  test: {
    include: ['rules-tests/**/*.test.ts'],
    // The emulator is a single shared instance; run files sequentially.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
