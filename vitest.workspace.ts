import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  'apps/*/vitest.config.ts',
  'packages/*/vitest.config.ts',
  {
    test: {
      include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
      name: 'unit',
      environment: 'node',
    },
  },
]);
