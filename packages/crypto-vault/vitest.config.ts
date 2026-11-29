import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // The wallet-cap case runs ~13 real Argon2id operations; 5 s is too tight when every
    // package's suite runs in parallel under `pnpm -r test`. Assertions are still the gate.
    testTimeout: 20_000,
  },
});
