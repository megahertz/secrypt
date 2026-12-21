'use strict';

const fs = require('node:fs');
const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('Shared salt', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/advanced'));

  it('should use the same salt for files with the same key', async () => {
    await encrypt();

    expect(await readSalt('.env.dev')).toBe(
      await readSalt('src/secrets.dev.js'),
    );
  });

  it('should use different salts for different keys', async () => {
    await encrypt();

    expect(await readSalt('.env.dev')).not.toBe(await readSalt('.env.prod'));
  });

  it('should use different IVs for files with the same key', async () => {
    await encrypt();

    expect(await readIv('.env.dev')).not.toBe(
      await readIv('src/secrets.dev.js'),
    );
  });

  it('should reuse the salt when a file is added later', async () => {
    await encrypt('src/secrets.dev.js');
    const salt = await readSalt('src/secrets.dev.js');

    await encrypt();

    expect(await readSalt('.env.dev')).toBe(salt);
  });

  it('should change the IV when a file is encrypted again', async () => {
    await encrypt('.env.dev');
    const iv = await readIv('.env.dev');
    await dir.write('.env.dev', 'changed');

    await encrypt('.env.dev');

    expect(await readIv('.env.dev')).not.toBe(iv);
  });

  it('should decrypt files with the same key and different salts', async () => {
    await encrypt('.env.dev');
    await encrypt('src/secrets.dev.js');
    await dir.rm('.env.dev');

    await runSecrypt(['decrypt', '-e', 'dev'], { cwd: dir.path });

    expect(await readSalt('.env.dev')).not.toBe(
      await readSalt('src/secrets.dev.js'),
    );
    expect(await dir.read('.env.dev')).toBe('SOME_API_KEY=DEV1234567890\n');
  });

  function encrypt(...files) {
    return runSecrypt(['encrypt', ...files], { cwd: dir.path });
  }

  async function readSalt(filePath) {
    const content = await fs.promises.readFile(dir.join(`${filePath}.enc`));
    return content.toString('hex', 16, 48);
  }

  async function readIv(filePath) {
    const content = await fs.promises.readFile(dir.join(`${filePath}.enc`));
    return content.toString('hex', 48, 60);
  }
});
