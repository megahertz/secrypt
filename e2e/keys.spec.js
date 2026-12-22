'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

const KEY = 'a-long-enough-test-key';

describe('Keys', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/simple'));

  it('should use SECRYPT_KEY for the only environment', async () => {
    await writeConfig('prod');

    expect(await encrypt({ SECRYPT_KEY: KEY })).toContain(
      '1 file encrypted successfully',
    );
  });

  it('should read SECRYPT_KEY_US_EAST for us-east', async () => {
    await writeConfig('us-east');

    expect(await encrypt({ SECRYPT_KEY_US_EAST: KEY })).toContain(
      '1 file encrypted successfully',
    );
  });

  it('should save a key starting with a dash by keys-set', async () => {
    await keysSet('dev: -abc');

    expect(await dir.read('secrypt.keys')).toBe('dev: -abc\n');
  });

  it('should save several keys by keys-set', async () => {
    await keysSet('dev:abc\nprod: def');

    expect(await dir.read('secrypt.keys')).toBe('dev: abc\nprod: def\n');
  });

  it('should save keys when the input ends without an empty line', async () => {
    await runSecrypt(['keys-set'], { cwd: dir.path, input: 'dev: abc\n' });

    expect(await dir.read('secrypt.keys')).toBe('dev: abc\n');
  });

  it('should fail keys-set when no keys provided', async () => {
    await expect(keysSet('')).rejects.toThrow('No keys provided');
  });

  function writeConfig(env) {
    return dir.write(
      'secrypt.config.json',
      JSON.stringify({ files: { [env]: ['secrets.json'] } }),
    );
  }

  function encrypt(env) {
    return runSecrypt(['encrypt'], { cwd: dir.path, env });
  }

  function keysSet(text) {
    return runSecrypt(['keys-set'], { cwd: dir.path, input: `${text}\n\n` });
  }
});
