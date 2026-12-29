'use strict';

const fs = require('node:fs');
const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

const FULL_PATH_COMMAND = /secrypt@1\.1\.1 decrypt "?(\/|[A-Z]:)/;

describe('Legacy format', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/legacy-v0'));

  it('should encrypt an unchanged v0 file again', async () => {
    const options = { cwd: dir.path };

    expect(await runSecrypt(['encrypt', '.env.dev'], options)).toContain(
      'encrypt .env.dev → .env.dev.enc',
    );

    expect(await runSecrypt(['decrypt', '.env.dev'], options)).toEqual([
      'decrypt .env.dev.enc → .env.dev',
      '1 file decrypted successfully',
    ]);
  });

  it('should print a command to convert a single file', async () => {
    await expect(decrypt('.env.dev')).rejects.toThrow(
      [
        '.env.dev.enc was encrypted with secrypt 1.1.1 or older. To convert it, run:',
        '',
        '  npx secrypt@1.1.1 decrypt .env.dev && npx secrypt@latest encrypt .env.dev',
        '',
      ].join('\n'),
    );
  });

  it('should print a command to convert several files', async () => {
    await expect(decrypt()).rejects.toThrow(
      [
        '2 files were encrypted with secrypt 1.1.1 or older. To convert them, run:',
        '',
        '  npx secrypt@1.1.1 decrypt .env.dev .env.prod && npx secrypt@latest encrypt .env.dev .env.prod',
        '',
      ].join('\n'),
    );
  });

  it('should list only old files in the command', async () => {
    await encrypt('.env.dev');

    await expect(decrypt()).rejects.toThrow(
      'npx secrypt@1.1.1 decrypt .env.prod && npx secrypt@latest encrypt .env.prod\n',
    );
  });

  it('should repeat the environment in the command', async () => {
    await expect(decrypt('-e', 'prod')).rejects.toThrow(
      'decrypt .env.prod -e prod && npx secrypt@latest encrypt .env.prod -e prod\n',
    );
  });

  it('should repeat the config in the command', async () => {
    await fs.promises.rename(
      dir.join('secrypt.config.json'),
      dir.join('sc.json'),
    );

    await expect(decrypt('.env.dev', '--config', 'sc.json')).rejects.toThrow(
      'decrypt .env.dev --config sc.json && npx secrypt@latest encrypt .env.dev --config sc.json\n',
    );
  });

  it('should repeat the prefix in the command', async () => {
    await expect(decrypt('.env.dev', '--prefix', '.')).rejects.toThrow(
      'decrypt .env.dev --prefix . && npx secrypt@latest encrypt .env.dev --prefix .\n',
    );
  });

  it('should quote a file name with spaces in the command', async () => {
    await writeConfig(['my file']);
    await fs.promises.rename(dir.join('.env.dev.enc'), dir.join('my file.enc'));

    await expect(decrypt()).rejects.toThrow('decrypt "my file" &&');
  });

  it('should use a full path when 1.1.1 would match a new file', async () => {
    await writeConfig(['.env.dev', 'app/.env.dev']);
    await fs.promises.mkdir(dir.join('app'));
    await dir.write('app/.env.dev', 'new');
    await encrypt(path.join('app', '.env.dev'));

    await expect(decrypt()).rejects.toThrow(FULL_PATH_COMMAND);
  });

  it('should use a full path when a new file is not selected', async () => {
    await writeConfig(['.env.dev', 'app/.env.dev']);
    await fs.promises.mkdir(dir.join('app'));
    await dir.write('app/.env.dev', 'new');
    await encrypt(path.join('app', '.env.dev'));

    await expect(decrypt(dir.join('.env.dev'))).rejects.toThrow(
      FULL_PATH_COMMAND,
    );
  });

  it('should not decrypt new files when there is an old one', async () => {
    await encrypt('.env.dev');
    await dir.write('.env.dev', 'local');

    await expect(decrypt()).rejects.toThrow('or older');

    expect(await dir.read('.env.dev')).toBe('local');
  });

  it('should not run hooks when there is an old file', async () => {
    await writeConfig(['.env.dev'], {
      hooks: { preDecrypt: 'echo ran > ran' },
    });

    await expect(decrypt()).rejects.toThrow('or older');

    expect(await dir.exists('ran')).toBe(false);
  });

  it('should not check files when decryptFn is custom', async () => {
    await dir.rm('secrypt.config.json');
    await dir.write(
      'secrypt.config.cjs',
      `module.exports = {
        files: { dev: ['.env.dev'] },
        decryptFn: () => console.info('custom'),
      };`,
    );

    expect(await decrypt()).toContain('custom');
  });

  function decrypt(...args) {
    return runSecrypt(['decrypt', ...args], { cwd: dir.path });
  }

  function encrypt(...args) {
    return runSecrypt(['encrypt', ...args], { cwd: dir.path });
  }

  function writeConfig(files, options = {}) {
    const config = { files: { dev: files }, ...options };
    return dir.write('secrypt.config.json', JSON.stringify(config));
  }
});
