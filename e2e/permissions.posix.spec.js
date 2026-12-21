'use strict';

const fs = require('node:fs');
const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('File permissions', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/custom'));

  it('should create a private key file on init', async () => {
    await dir.rm('sc.json');
    await dir.rm('secrypt.keys');

    await runSecrypt(['init'], { cwd: dir.path });

    expect(await readMode('secrypt.keys')).toBe('600');
  });

  it('should keep permissions of an existing key file on keys-set', async () => {
    await fs.promises.chmod(dir.join('secrypt.keys'), 0o644);

    await runSecrypt(['keys-set'], { cwd: dir.path, input: 'dev: a\n\n' });

    expect(await readMode('secrypt.keys')).toBe('644');
  });

  it('should make an existing decrypted file private', async () => {
    const options = { cwd: dir.path };
    await fs.promises.chmod(dir.join('.env.dev'), 0o644);
    await runSecrypt(['encrypt', '-c', 'sc.json'], options);

    await runSecrypt(['decrypt', '-c', 'sc.json'], options);

    expect(await readMode('.env.dev')).toBe('600');
  });

  async function readMode(filePath) {
    const { mode } = await fs.promises.stat(dir.join(filePath));
    return mode.toString(8).slice(-3);
  }
});
