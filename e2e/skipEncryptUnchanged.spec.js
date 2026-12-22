'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('Skip encrypt files when they are unchanged', () => {
  const simpleDir = useDir(path.join(__dirname, 'fixtures/simple'));

  it('should not overwrite a file encrypted with another key', async () => {
    const options = { cwd: simpleDir.path };
    await runSecrypt(['encrypt'], {
      ...options,
      env: { SECRYPT_KEY: 'a-long-enough-test-key' },
    });
    const encrypted = await simpleDir.read('secrets.json.enc');

    await expect(
      runSecrypt(['encrypt'], {
        ...options,
        env: { SECRYPT_KEY: 'another-long-enough-key' },
      }),
    ).rejects.toThrow('wrong key or the file is corrupted');

    expect(await simpleDir.read('secrets.json.enc')).toBe(encrypted);
  });

  it('should encrypt with another key when forced', async () => {
    const options = { cwd: simpleDir.path };
    await runSecrypt(['encrypt'], {
      ...options,
      env: { SECRYPT_KEY: 'a-long-enough-test-key' },
    });

    expect(
      await runSecrypt(['encrypt', '--force'], {
        ...options,
        env: { SECRYPT_KEY: 'another-long-enough-key' },
      }),
    ).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);
  });

  it('should encrypt files only once', async () => {
    const options = {
      cwd: simpleDir.path,
      env: { SECRYPT_KEY: 'a-long-enough-test-key' },
    };

    // The first time, an encrypted file doesn't exist
    expect(await runSecrypt(['encrypt'], options)).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);

    // The second time, the encrypted file isn't changed
    expect(await runSecrypt(['encrypt'], options)).toEqual([
      'skip unchanged secrets.json',
      'no files were encrypted',
    ]);

    // Force encrypting the file
    expect(await runSecrypt(['encrypt', '--force'], options)).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);

    // Changing the source file should encrypt it again
    await simpleDir.write('secrets.json', '{}');
    expect(await runSecrypt(['encrypt'], options)).toEqual([
      'encrypt secrets.json → secrets.json.enc',
      '1 file encrypted successfully',
    ]);
  });
});
