import { defineConfig } from 'vitest/config';

// Tests always run against a temporary database (<DB_NAME>_tmp_test), never the real one.
process.env.NODE_ENV = 'test';

export default defineConfig({
  test: {
    environment: 'node',
    env: { NODE_ENV: 'test' },
    globalSetup: ['./tests/globalSetup.ts'],
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
