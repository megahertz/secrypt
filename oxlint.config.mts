import { configs, defineConfig } from '@megahertz/oxconfig/oxlint';

export default defineConfig({
  // Sample projects used as test data
  ignorePatterns: ['e2e/fixtures/**'],

  overrides: [
    configs.base,
    configs.node,
    configs.ts,
    configs.nodeCommonJs,
    configs.vitest,
    {
      rules: {
        'no-await-in-loop': 'off',
      },
    },
    {
      ...configs.vitest,
      files: ['e2e/**', '**/__specs__/**'],
      plugins: ['node'],
      rules: { 'node/no-process-env': 'off' },
    },
  ],
});
