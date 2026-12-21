'use strict';

/**
 * @type {import('vitest').InlineConfig}
 */
module.exports = {
  test: {
    globals: true,
    exclude: [
      '**/node_modules/**',
      ...(process.platform === 'win32' ? ['**/*.posix.spec.js'] : []),
    ],
    testTimeout: 30_000,
  },
};
