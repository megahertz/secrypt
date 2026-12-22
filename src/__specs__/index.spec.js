'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {
  getConfig,
  getFileList,
  readKey,
  readKeyFile,
  writeKeyFile,
} = require('..');
const useDir = require('../../e2e/helpers/useDir');

const fixtures = path.join(__dirname, '../../e2e/fixtures');

describe('Secrypt', () => {
  describe(getConfig.name, () => {
    it('should return the default configuration', async () => {
      const config = await getConfig({ env: {} });

      expect(config).toMatchObject({
        environment: 'all',
        files: {},
        keys: {},
        prefix: path.join(__dirname, '../..'),
      });
    });

    describe('parses cli:', () => {
      const prefix = path.join(fixtures, 'simple');

      it('full option names', async () => {
        const config = await getConfig({
          args: ['--environment', 'prod', '--prefix', prefix],
        });

        expect(config).toMatchObject({ environment: 'prod', prefix });
      });

      it('aliases', async () => {
        const config = await getConfig({
          args: ['-e', 'prod', '-p', prefix],
        });

        expect(config).toMatchObject({ environment: 'prod', prefix });
      });

      it('other params', async () => {
        const config = await getConfig({
          args: ['file1', '-e', 'prod', 'file2', '-p', prefix, 'file3'],
        });

        expect(config).toMatchObject({
          environment: 'prod',
          params: ['file1', 'file2', 'file3'],
          prefix,
        });
      });
    });

    it('loads env values', async () => {
      const config = await getConfig({
        env: { ...process.env, NODE_ENV: 'prod', SECRYPT_KEY: 'test' },
      });

      expect(config).toMatchObject({
        environment: 'prod',
        keys: {
          prod: 'test',
        },
      });
    });

    it('uses SECRYPT_KEY for dev when there are several envs', async () => {
      const cwd = path.join(fixtures, 'advanced');
      const config = await getConfig({ cwd, env: { SECRYPT_KEY: 'test' } });

      expect(config.keys).toEqual({ dev: 'test', prod: 'prodtest' });
    });

    it('loads js config from the parent dir', async () => {
      const cwd = path.join(fixtures, 'advanced/src');
      const projectPath = path.dirname(cwd);
      const config = await getConfig({ cwd, env: {} });

      expect(config).toMatchObject({
        environment: 'all',
        files: {
          dev: ['src/secrets.dev.js', '.env.dev'],
          prod: ['src/secrets.prod.js', '.env.prod'],
        },
        keys: { dev: 'devtest', prod: 'prodtest' },
        prefix: projectPath,
      });
    });

    it('loads config from package.json', async () => {
      const cwd = path.join(fixtures, 'package');
      const config = await getConfig({ cwd, env: {} });

      expect(config).toMatchObject({
        files: { dev: ['.env.dev'] },
        keys: { dev: 'custom keys file' },
      });
    });

    it('prefers parent secrypt.config over nested package.json', async () => {
      const projectPath = path.join(fixtures, 'monorepo-config');
      const cwd = path.join(projectPath, 'packages/app');
      const config = await getConfig({ cwd, env: {} });

      expect(config).toMatchObject({
        configPath: path.join(projectPath, 'secrypt.config.json'),
        files: { dev: ['.env.dev'] },
        prefix: projectPath,
      });
    });

    it('prefers parent package.json with secrypt field', async () => {
      const projectPath = path.join(fixtures, 'monorepo-package');
      const cwd = path.join(projectPath, 'packages/app');
      const config = await getConfig({ cwd, env: {} });

      expect(config).toMatchObject({
        configPath: path.join(projectPath, 'package.json'),
        files: { dev: ['.env.dev'] },
        prefix: projectPath,
      });
    });

    it('loads config from custom file', async () => {
      const cwd = path.join(fixtures, 'custom');
      const config = await getConfig({ args: ['-c', 'sc.json'], cwd, env: {} });

      expect(config).toMatchObject({
        files: { dev: ['.env.dev'] },
        keys: { dev: 'custom config path' },
      });
    });
  });

  describe('getFileList', () => {
    const cwd = path.join(fixtures, 'advanced');

    it('should return the list of all files', async () => {
      const config = await getConfig({ cwd, env: {} });
      const fileList = await getFileList(config);
      expect(fileList.map(({ decrypted }) => decrypted.rel)).toEqual([
        path.join('src/secrets.dev.js'),
        '.env.dev',
        path.join('src/secrets.prod.js'),
        '.env.prod',
      ]);
    });

    it('should return the list of dev files', async () => {
      const config = await getConfig({ cwd, args: ['-e', 'dev'] });
      const fileList = await getFileList(config);
      expect(fileList.map(({ decrypted }) => decrypted.rel)).toEqual([
        path.join('src/secrets.dev.js'),
        '.env.dev',
      ]);
    });

    it('should return filtered list of all files', async () => {
      const config = await getConfig({ cwd, env: {}, args: ['.env.dev'] });
      const fileList = await getFileList(config);
      expect(fileList.map(({ decrypted }) => decrypted.rel)).toEqual([
        '.env.dev',
      ]);
    });
  });

  describe(readKey.name, () => {
    it('should keep colons and spaces inside a key', () => {
      expect(readKey('dev: a: b')).toEqual({ dev: 'a: b' });
    });

    it('should read a key without a space after the colon', () => {
      expect(readKey('dev:abc')).toEqual({ dev: 'abc' });
    });

    it('should read an indented key', () => {
      expect(readKey('  dev: abc')).toEqual({ dev: 'abc' });
    });

    it('should support Windows line endings', () => {
      expect(readKey('dev: a\r\nprod: b\r\n')).toEqual({ dev: 'a', prod: 'b' });
    });

    it('should ignore comments', () => {
      expect(readKey('# comment\ndev: a')).toEqual({ dev: 'a' });
    });

    it('should show a line number when a line is invalid', () => {
      expect(() => readKey('dev: a\nsecret')).toThrow(
        'line 2 should look like',
      );
    });

    it('should not show the content of an invalid line', () => {
      expect(() => readKey('secret')).not.toThrow('secret');
    });

    it('should reject a duplicated environment', () => {
      expect(() => readKey('dev: a\ndev: b')).toThrow(
        'dev is set more than once',
      );
    });
  });

  describe(readKeyFile.name, () => {
    it('should return undefined when the file does not exist', async () => {
      expect(await readKeyFile(path.join(fixtures, 'missing'))).toBe(undefined);
    });

    it('should throw when the file cannot be read', async () => {
      await expect(readKeyFile(fixtures)).rejects.toThrow('EISDIR');
    });

    it('should parse a key file', async () => {
      const keyPath = path.join(fixtures, 'advanced/secrypt.keys');
      const file = await readKeyFile(keyPath);
      expect(file).toEqual({
        dev: 'devtest',
        prod: 'prodtest',
      });
    });
  });

  describe(writeKeyFile.name, () => {
    const tempDir = useDir(path.join(fixtures, 'simple'));
    it('should write a key file', async () => {
      const filePath = tempDir.join('keys.keys');
      await writeKeyFile(filePath, {
        env1: 'test1',
        env2: 'test2',
      });
      const content = await fs.promises.readFile(filePath, 'utf8');
      expect(content).toEqual(['env1: test1', 'env2: test2', ''].join('\n'));
    });
  });
});
