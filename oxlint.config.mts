import { configs, defineConfig } from '@megahertz/oxconfig/oxlint';

export default defineConfig({
  overrides: [
    configs.base,
    configs.node,
    configs.ts,
    configs.nodeCommonJs,
    {
      ...configs.vitest,
      files: ['**/*.spec.js', 'e2e/**/*.js'],
    },
    {
      plugins: ['node'],
      rules: {
        'no-await-in-loop': 'off',
        'node/no-process-env': 'off',
      },
    },
  ],
});
