'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('Weak keys', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/simple'));

  it('should warn about a key shorter than 22 characters', async () => {
    expect(await encrypt('k'.repeat(21))).toContain(
      'Weak key for dev: it is shorter than 22 characters',
    );
  });

  it('should still encrypt with a weak key', async () => {
    await encrypt('weak');

    expect(await dir.exists('secrets.json.enc')).toBe(true);
  });

  it('should not warn about a key of 22 characters', async () => {
    expect(await encrypt('k'.repeat(22))).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);
  });

  it('should not warn about a key of another environment', async () => {
    const options = {
      cwd: dir.path,
      env: { SECRYPT_KEYS: `dev: ${'k'.repeat(22)}\nprod: weak` },
    };
    await dir.write(
      'secrypt.config.json',
      JSON.stringify({ files: { dev: ['secrets.json'], prod: ['prod.json'] } }),
    );

    expect(await runSecrypt(['encrypt', '-e', 'dev'], options)).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);
  });

  it('should not warn when encryptFn is custom', async () => {
    await dir.rm('secrypt.config.json');
    await dir.write(
      'secrypt.config.cjs',
      `module.exports = {
        files: { dev: ['secrets.json'] },
        encryptFn: () => {},
      };`,
    );

    expect(await encrypt('weak')).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);
  });

  function encrypt(key) {
    return runSecrypt(['encrypt'], {
      cwd: dir.path,
      env: { SECRYPT_KEY: key },
    });
  }
});
