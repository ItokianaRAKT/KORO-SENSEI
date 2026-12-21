import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
    env: { TZ: 'UTC' },
    // Test files share their worker's migrated PGlite template (src/testing/db.ts); each test still gets its own clone.
    isolate: false,
    // Embedded PostgreSQL (WASM) start-up is slow on a loaded machine.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
