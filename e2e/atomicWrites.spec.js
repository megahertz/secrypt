'use strict';

const fs = require('node:fs');
const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('Atomic writes', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/advanced'));

  beforeEach(async () => {
    await runSecrypt(['encrypt', '-e', 'dev'], { cwd: dir.path });
  });

  it('keeps existing plaintext when decryption fails', async () => {
    await dir.write('.env.dev', 'local');
    await truncateFile('.env.dev.enc');

    await expect(decrypt('.env.dev')).rejects.toThrow('exited with code 1');

    expect(await dir.read('.env.dev')).toBe('local');
  });

  it('leaves no temp files after a failed decrypt', async () => {
    await truncateFile('.env.dev.enc');
    const filesBefore = await dir.readDir();

    await expect(decrypt()).rejects.toThrow('exited with code 1');

    expect(await dir.readDir()).toEqual(filesBefore);
  });

  it('leaves no temp files after a successful decrypt', async () => {
    const filesBefore = await dir.readDir();

    await decrypt();

    expect(await dir.readDir()).toEqual(filesBefore);
  });

  it('does not touch .enc when plaintext is missing', async () => {
    const before = await fs.promises.readFile(dir.join('.env.dev.enc'));
    await dir.rm('.env.dev');

    await runSecrypt(['encrypt', '-e', 'dev'], { cwd: dir.path });

    const after = await fs.promises.readFile(dir.join('.env.dev.enc'));
    expect(after.equals(before)).toBe(true);
  });

  it('prints a skip message when plaintext is missing', async () => {
    await dir.rm('.env.dev');

    expect(
      await runSecrypt(['encrypt', '-e', 'dev'], { cwd: dir.path }),
    ).toContain('skip missing .env.dev (run decrypt first)');
  });

  it('replaces a symlinked plaintext instead of writing through it', async () => {
    await dir.write('target', 'target content');
    await dir.rm('.env.dev');
    await fs.promises.symlink(dir.join('target'), dir.join('.env.dev'));

    await decrypt('.env.dev');

    expect(await dir.read('target')).toBe('target content');
    expect(await dir.read('.env.dev')).toBe('SOME_API_KEY=DEV1234567890\n');
  });

  function decrypt(...files) {
    return runSecrypt(['decrypt', '-e', 'dev', ...files], { cwd: dir.path });
  }

  async function truncateFile(filePath) {
    const { size } = await fs.promises.stat(dir.join(filePath));
    await fs.promises.truncate(dir.join(filePath), size - 1);
  }
});
