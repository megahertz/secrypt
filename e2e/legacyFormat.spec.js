'use strict';

const path = require('node:path');
const runSecrypt = require('./helpers/runSecrypt');
const useDir = require('./helpers/useDir');

describe('Legacy format', () => {
  const dir = useDir(path.join(__dirname, 'fixtures/legacy-v0'));

  it('should encrypt an unchanged v0 file again', async () => {
    const options = { cwd: dir.path };

    expect(await runSecrypt(['encrypt', '.env.dev'], options)).toEqual([
      'encrypt .env.dev → .env.dev.enc',
      '1 file encrypted successfully',
    ]);

    expect(await runSecrypt(['decrypt', '.env.dev'], options)).toEqual([
      'decrypt .env.dev.enc → .env.dev',
      '1 file decrypted successfully',
    ]);
  });
});
