import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    // `api/**` covers the Vercel route adapters (auth header → guard → verifier path).
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'api/**/*.test.ts'],
    setupFiles: ['./src/test/setup.ts'],
    // UI tests run real Argon2id (fast test KDF) + full flows; 5s is too tight when suites run
    // in parallel on CI hardware. Failures are still assertion-driven.
    testTimeout: 20_000,
  },
});
