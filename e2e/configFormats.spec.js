'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('Config formats', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/simple'));

  it('should load secrypt.config.cjs', async () => {
    await writeConfig(
      'secrypt.config.cjs',
      `module.exports = {
        files: { dev: ['secrets.json'] },
        keyFile: 'custom.keys',
      };`,
    );

    await regenerateKeys();
    expect(await dir.exists('custom.keys')).toBe(true);
  });

  it('should load secrypt.config.mjs', async () => {
    await writeConfig(
      'secrypt.config.mjs',
      `export default {
        files: { dev: ['secrets.json'] },
        keyFile: 'custom.keys',
      };`,
    );

    await regenerateKeys();
    expect(await dir.exists('custom.keys')).toBe(true);
  });

  it('should load secrypt.config.ts', async () => {
    await writeConfig(
      'secrypt.config.ts',
      `const keyFile: string = 'custom.keys';
      export default { files: { dev: ['secrets.json'] }, keyFile };`,
    );

    if (process.features.typescript) {
      await regenerateKeys();
      expect(await dir.exists('custom.keys')).toBe(true);
    } else {
      await expect(regenerateKeys()).rejects.toThrow(
        'TypeScript configs require Node.js 22.18+',
      );
    }
  });

  async function writeConfig(fileName, content) {
    await dir.rm('secrypt.config.json');
    await dir.write(fileName, content);
  }

  // The key lands in keyFile only when the config was applied
  function regenerateKeys() {
    return runSecrypt(['keys-regenerate'], { cwd: dir.path, env: {} });
  }
});
