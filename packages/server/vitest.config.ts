import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./test/setup.ts'],
    testTimeout: 20000,
    // Full database rebuilds must finish before the next case can reset schema.
    // Timed-out async setup is not cancelled by Vitest and can otherwise race.
    hookTimeout: 30000,
    // Integration tests share TEST_DATABASE_URL / TEST_REDIS_URL — run files
    // sequentially to avoid schema resets racing with concurrent queries.
    fileParallelism: false,
  },
});
