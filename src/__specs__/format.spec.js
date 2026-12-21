'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { decryptFile, encryptFile } = require('..');
const useDir = require('../../e2e/helpers/useDir');

const fixtures = path.join(__dirname, '../../e2e/fixtures');

describe('File format v2', () => {
  const dir = useDir(path.join(fixtures, 'simple'));

  it('decrypts an encrypted file', async () => {
    const original = await dir.read('secrets.json');
    await encrypt();
    await dir.rm('secrets.json');

    await decrypt();

    expect(await dir.read('secrets.json')).toBe(original);
  });

  it('decrypts an empty file', async () => {
    await dir.write('secrets.json', '');
    await encrypt();
    await dir.rm('secrets.json');

    await decrypt();

    expect(await dir.read('secrets.json')).toBe('');
  });

  it('writes the version and magic to the header', async () => {
    await encrypt();

    const content = await fs.promises.readFile(dir.join('secrets.json.enc'));
    expect(content.toString('latin1', 0, 5)).toBe('\x02SCRP');
  });

  it('rejects a wrong key', async () => {
    await encrypt();

    await expect(decrypt('wrong')).rejects.toThrow('wrong key or the file');
  });

  it('rejects changed reserved bytes', async () => {
    await encrypt();
    await changeByte(10);

    await expect(decrypt()).rejects.toThrow('the file is corrupted');
  });

  it('rejects a changed salt', async () => {
    await encrypt();
    await changeByte(16);

    await expect(decrypt()).rejects.toThrow('the file is corrupted');
  });

  it('rejects a changed nonce', async () => {
    await encrypt();
    await changeByte(48);

    await expect(decrypt()).rejects.toThrow('the file is corrupted');
  });

  it('rejects a changed auth tag', async () => {
    await encrypt();
    await changeByte(64);

    await expect(decrypt()).rejects.toThrow('the file is corrupted');
  });

  it('rejects changed encrypted data', async () => {
    await encrypt();
    await changeByte(80);

    await expect(decrypt()).rejects.toThrow('the file is corrupted');
  });

  it('rejects truncated encrypted data', async () => {
    await encrypt();
    const { size } = await fs.promises.stat(dir.join('secrets.json.enc'));
    await fs.promises.truncate(dir.join('secrets.json.enc'), size - 1);

    await expect(decrypt()).rejects.toThrow('the file is corrupted');
  });

  it('rejects a truncated header', async () => {
    await encrypt();
    await fs.promises.truncate(dir.join('secrets.json.enc'), 79);

    await expect(decrypt()).rejects.toThrow('is too short');
  });

  it('rejects an empty encrypted file', async () => {
    await dir.write('secrets.json.enc', '');

    await expect(decrypt()).rejects.toThrow('is too short');
  });

  it('rejects a file without magic', async () => {
    await dir.write('secrets.json.enc', 'x'.repeat(100));

    await expect(decrypt()).rejects.toThrow('is not a secrypt file');
  });

  it('rejects a newer format version', async () => {
    await encrypt();
    await setByte(0, 3);

    await expect(decrypt()).rejects.toThrow('Update secrypt');
  });

  it('does not overwrite a newer format version', async () => {
    await encrypt();
    await setByte(0, 3);

    await expect(encrypt()).rejects.toThrow('Update secrypt');
  });

  function getFile(key) {
    return {
      decrypted: { full: dir.join('secrets.json'), rel: 'secrets.json' },
      encrypted: {
        full: dir.join('secrets.json.enc'),
        rel: 'secrets.json.enc',
      },
      key,
    };
  }

  function encrypt() {
    return encryptFile(getFile('test'));
  }

  function decrypt(key = 'test') {
    return decryptFile(getFile(key));
  }

  async function changeByte(offset) {
    const content = await fs.promises.readFile(dir.join('secrets.json.enc'));
    await setByte(offset, 255 - content[offset]);
  }

  async function setByte(offset, value) {
    const content = await fs.promises.readFile(dir.join('secrets.json.enc'));
    content[offset] = value;
    await fs.promises.writeFile(dir.join('secrets.json.enc'), content);
  }
});
