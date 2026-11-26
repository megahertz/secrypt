'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

const CONFIGS = {
  'secrypt.config.cjs': `module.exports = {
    files: { dev: ['secrets.json'] },
    keyFile: 'custom.keys',
  };`,
  'secrypt.config.mjs': `export default {
    files: { dev: ['secrets.json'] },
    keyFile: 'custom.keys',
  };`,
  'secrypt.config.ts': `const keyFile: string = 'custom.keys';
    export default { files: { dev: ['secrets.json'] }, keyFile };`,
};

describe('Config formats', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/simple'));

  it.each(Object.keys(CONFIGS))('should load %s', async (fileName) => {
    await dir.rm('secrypt.config.json');
    await dir.write(fileName, CONFIGS[fileName]);

    // The key lands in keyFile only when the config was applied
    await runSecrypt(['keys-regenerate'], { cwd: dir.path, env: {} });
    expect(await dir.exists('custom.keys')).toBe(true);
  });
});
