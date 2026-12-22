import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'client',
  build: { outDir: '../dist', emptyOutDir: true },
  test: { root: '.', include: ['shared/**/*.test.ts', 'server/**/*.test.ts', 'client/**/*.test.ts'] },
});
