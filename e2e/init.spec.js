'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

const hasTypeScript = Boolean(process.features.typescript);

describe('Init', () => {
  const emptyDir = useDir(path.join(__dirname, 'fixtures/empty'));

  it('should create a config and a random secret', async () => {
    await runSecrypt(['init'], emptyDir.path);

    if (hasTypeScript) {
      expect(await emptyDir.read('secrypt.config.ts')).toBe(
        [
          "import type { SecryptConfigFile } from 'secrypt';",
          '',
          'export default {',
          '  files: {',
          '    dev: [],',
          '  },',
          '} satisfies SecryptConfigFile;',
          '',
        ].join('\n'),
      );
    } else {
      expect(await emptyDir.readJson('secrypt.config.json')).toEqual({
        files: { dev: [] },
      });
    }

    expect(await emptyDir.readLines('secrypt.keys')).toEqual([
      expect.stringMatching(/^dev: \w+$/),
      '',
    ]);
  });

  it('should create a config and a secret from env', async () => {
    await runSecrypt(['init'], {
      cwd: emptyDir.path,
      env: { SECRYPT_KEY: 'test' },
    });

    const configFile = hasTypeScript
      ? 'secrypt.config.ts'
      : 'secrypt.config.json';
    expect(await emptyDir.exists(configFile)).toBe(true);
    expect(await emptyDir.readLines('secrypt.keys')).toEqual([
      expect.stringMatching(/^dev: test$/),
      '',
    ]);
  });

  it('should create a JSON config when TypeScript is unavailable', async () => {
    await runSecrypt(['init'], {
      cwd: emptyDir.path,
      env: hasTypeScript
        ? { NODE_OPTIONS: '--no-experimental-strip-types' }
        : {},
    });

    expect(await emptyDir.readJson('secrypt.config.json')).toEqual({
      files: { dev: [] },
    });
  });
});
