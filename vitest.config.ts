import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const sourceOf = (pkg: string): string =>
  fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@payflow/domain': sourceOf('domain'),
      '@payflow/ledger': sourceOf('ledger'),
      '@payflow/acquirer-simulator': sourceOf('acquirer-simulator'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'test/**/*.test.ts'],
    setupFiles: ['./test/setup/block-network.ts'],
    environment: 'node',
    restoreMocks: true,
  },
});
