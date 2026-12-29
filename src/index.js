#!/usr/bin/env node

'use strict';

const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const stream = require('node:stream');
const { pathToFileURL } = require('node:url');

const CONFIG_FILES = [
  'secrypt.config.ts',
  'secrypt.config.mts',
  'secrypt.config.cts',
  'secrypt.config.mjs',
  'secrypt.config.cjs',
  'secrypt.config.js',
  'secrypt.config.json',
  'package.json',
];

const FORMAT_VERSION = 2;
const FORMAT_MAGIC = 'SCRP';

const LEGACY_FORMATS = { 0: '1.1.1' };

const cryptoKeyCache = new Map();

module.exports = {
  commandDecrypt,
  commandEncrypt,
  commandInit,
  commandKeysRegenerate,
  commandKeysSet,
  commandRevisionCheck,
  createDecipher,
  decryptFile,
  encryptFile,
  getConfig,
  getFileList,
  isRevisionActual,
  readKey,
  readKeyFile,
  readRevision,
  writeKeyFile,
  writeRevision,
};

if (require.main === module) {
  main(...process.argv.slice(2)).catch((e) => {
    logError(e instanceof SecryptError ? e.message : e);
    process.exit(1);
  });
}

async function main(command, ...args) {
  let actualCommand = command;
  if (args.includes('--help') || args.includes('-h')) {
    actualCommand = 'help';
  }

  switch (actualCommand) {
    case 'decrypt':
      return commandDecrypt(await getConfig({ args }));
    case 'encrypt':
      return commandEncrypt(await getConfig({ args }));
    case 'init':
      return commandInit(await getConfig({ args }));
    case 'keys-regenerate':
      return commandKeysRegenerate(await getConfig({ args }));
    case 'keys-set':
      return commandKeysSet(await getConfig({ args }));
    case 'revision-check':
      return commandRevisionCheck(await getConfig({ args }));
    default:
      return commandHelp();
  }
}

async function checkLegacyFiles(config) {
  if (config.decryptFn !== decryptFile) {
    return;
  }

  const fileList = await config.getFileListFn({
    ...config,
    allowEmptyFileList: true,
  });

  const legacyFiles = [];
  let version;
  for (const file of fileList.filter((f) => fs.existsSync(f.encrypted.full))) {
    const [format] = await readFirstBytes(file.encrypted.full, 1);
    if (LEGACY_FORMATS[format]) {
      legacyFiles.push(file);
      version = LEGACY_FORMATS[format];
    }
  }

  if (legacyFiles.length === 0) {
    return;
  }

  const legacyPaths = legacyFiles.map((file) => file.decrypted.full);
  const allFiles = await config.getFileListFn({ ...config, params: [] });
  const currentFiles = allFiles.filter(
    (file) => !legacyPaths.includes(file.decrypted.full),
  );
  const oldSecryptMatchesCurrentFile = (rel) =>
    currentFiles.some((file) => file.decrypted.full.endsWith(rel));
  const paths = legacyFiles.map(({ decrypted: { full, rel } }) =>
    oldSecryptMatchesCurrentFile(rel) ? full : rel,
  );

  const options = {
    '-e': config.environment === 'all' ? '' : config.environment,
    '--config': config.config,
    '--prefix': config.cliPrefix,
  };
  const args = [
    ...paths,
    ...Object.entries(options)
      .filter((o) => o[1])
      .flat(),
  ]
    .map((arg) => (/[^\w./:~@-]/.test(arg) ? `"${arg}"` : arg))
    .join(' ');

  const oldVersion = `encrypted with secrypt ${version} or older`;
  const message =
    legacyFiles.length === 1
      ? `${legacyFiles[0].encrypted.rel} was ${oldVersion}. To convert it, run:`
      : `${legacyFiles.length} files were ${oldVersion}. To convert them, run:`;

  throw new SecryptError(
    `${message}\n\n  npx secrypt@${version} decrypt ${args} && npx secrypt@latest encrypt ${args}\n`,
  );
}

async function commandDecrypt(config) {
  validateConfig(config);
  await checkLegacyFiles(config);
  await runHook('preDecrypt', config);
  const fileList = await config.getFileListFn(config);

  for (const file of fileList) {
    await config.decryptFn(file);
    logInfo('decrypt', file.encrypted.rel, '→', file.decrypted.rel);
  }

  await writeRevision(config, await readRevision(config), { primary: false });

  const plural = fileList.length === 1 ? '' : 's';
  logInfo(`${fileList.length} file${plural} decrypted successfully`);
  await runHook('postDecrypt', config);
}

async function commandEncrypt(config) {
  validateConfig(config);
  warnWeakKeys(config);
  await runHook('preEncrypt', config);
  const fileList = await config.getFileListFn(config);
  let encryptedCount = 0;

  for (const file of fileList) {
    if (file.decrypted.exists === false) {
      logInfo('skip missing', file.decrypted.rel, '(run decrypt first)');
      continue;
    }

    if (!config.force && !(await wasChanged(file))) {
      await runHook('skipEncrypt', config, file.decrypted);
      logInfo('skip unchanged', file.decrypted.rel);
      continue;
    }

    await config.encryptFn(file);
    logInfo('encrypt', file.decrypted.rel, '→', file.encrypted.rel);
    encryptedCount += 1;
  }

  if (encryptedCount > 0) {
    await writeRevision(config, (await readRevision(config)) + 1);
  }

  if (encryptedCount === 0) {
    logInfo('no files were encrypted');
  } else {
    const plural = encryptedCount === 1 ? '' : 's';
    logInfo(`${encryptedCount} file${plural} encrypted successfully`);
  }

  await runHook('postEncrypt', config);
}

async function commandInit(config) {
  const environment = config.environment === 'all' ? 'dev' : config.environment;
  const { configPath, keyFile, keys, messages, prefix } = config;
  await runHook('preInit', config);

  if (configPath) {
    logInfo(`Secrypt already initialized with config at ${configPath}`);
    if (Object.values(keys).filter(Boolean).length === 0) {
      logInfo(messages.pasteKeysOnInit);
      await commandKeysSet(config);
    }

    const decryptConfig = { ...config, allowEmptyFileList: true };
    const files = await config.getFileListFn(decryptConfig);
    if (files.length > 0 && files.every(({ encrypted }) => encrypted.exists)) {
      await commandDecrypt(decryptConfig);
    }

    await runHook('alreadyInit', config);
    await runHook('postInit', config);
    return;
  }

  if (!fs.existsSync(keyFile)) {
    await writeKeyFile(keyFile, {
      [environment]:
        keys[environment] ||
        crypto.randomBytes(32).toString('base64url').replace(/\W/g, ''),
    });
  }

  const newConfigPath = await writeDefaultConfig(prefix, environment);

  logInfo(
    'Two new files were created:',
    `\nConfig: ${newConfigPath}`,
    `\nKey file: ${keyFile}`,
    '\n\nPlease, update the config file with the file list to encrypt/decrypt.',
    'Make sure the key file and your unencrypted files are added to gitignore.',
  );
  await runHook('successfulInit', config);
  await runHook('postInit', config);
}

async function commandHelp() {
  logInfo(
    [
      'Usage: secrypt COMMAND [options]',
      '',
      'Commands:',
      '  encrypt [--force] [...ONLY_THESE_FILES]',
      '  decrypt [...ONLY_THESE_FILES]',
      '  init',
      '  keys-regenerate',
      '  keys-set',
      '  revision-check [--decrypt if old] [--code process exit code]',
      '',
      'Common options:',
      '  -c, --config PATH      Config file path (default: secrypt.config.*)',
      '  -e, --environment ENV  Environment name (default: all)',
      '  -p, --prefix PATH      Change current working directory',
      '',
      'Environment variables:',
      '  SECRYPT_KEY        Set the key for the current env',
      '  SECRYPT_KEY_{ENV}  Set the key for the specified env (US_EAST for us-east)',
      '  SECRYPT_KEYS       Set the keys, the same format as in secrypt.keys',
      '  SECRYPT_PREFIX     Set working directory path',
      '  NODE_ENV           Set the current env name',
    ].join('\n'),
  );
}

async function commandKeysRegenerate(config) {
  await runHook('preKeysRegenerate', config);
  const { keyFile } = config;

  const keys = {};
  for (const env of Object.keys(config.files)) {
    keys[env] = crypto.randomBytes(32).toString('base64url').replace(/\W/g, '');
  }

  await writeKeyFile(keyFile, keys);
  await runHook('postKeysRegenerate', config);
}

async function commandKeysSet(config) {
  await runHook('preKeysSet', config);
  const { keyFile } = config;

  logInfo('Paste encryption keys here (hidden) and press ENTER twice:');

  const keys = readKey((await readText()).join('\n'));
  if (Object.values(keys).filter(Boolean).length < 1) {
    throw new SecryptError(`No keys provided. Set keys in ${keyFile} manually`);
  }

  await writeKeyFile(keyFile, keys);
  config.keys = keys;
  logInfo(`Encryption keys successfully saved to ${keyFile}`);
  await runHook('postKeysSet', config);
}

async function commandRevisionCheck(config) {
  validateConfig(config);
  await runHook('preRevisionCheck', config);

  if (await isRevisionActual(config)) {
    await runHook('postRevisionCheck', config);
    return;
  }

  await runHook('revisionOld', config);

  if (config.code) {
    process.exitCode = config.code;
  }

  if (config.decrypt) {
    await commandDecrypt(config);
  } else {
    await runHook('revisionUpdateMessage', config);
  }

  await runHook('postRevisionCheck', config);
}

async function createDecipher({ filePath, key }) {
  const header = await readFirstBytes(filePath, 80);
  validateHeader(header, filePath);

  const salt = header.subarray(16, 48);
  const iv = header.subarray(48, 60);
  const { cryptoKey } = await deriveCryptoKey(key, salt);

  const decipher = crypto.createDecipheriv('AES-256-GCM', cryptoKey, iv);
  decipher.setAAD(header.subarray(0, 64));
  decipher.setAuthTag(header.subarray(64, 80));

  const encryptedStream = fs.createReadStream(filePath, {
    start: header.length,
  });

  return {
    decipher,
    encryptedStream,
    header,
  };
}

async function decryptFile({ decrypted, encrypted, key }) {
  const { decipher, encryptedStream } = await createDecipher({
    filePath: encrypted.full,
    key,
  });

  const tempPath = getTempPath(decrypted.full);
  const output = fs.createWriteStream(tempPath, { mode: 0o600 });

  try {
    await stream.promises.pipeline(encryptedStream, decipher, output);
    await fs.promises.rename(tempPath, decrypted.full);
  } catch (e) {
    await fs.promises.rm(tempPath, { force: true });

    if (isWrongKeyError(e)) {
      throw new SecryptError(
        `Can't decrypt ${encrypted.rel}: wrong key or the file is corrupted`,
      );
    }

    throw e;
  }
}

async function deriveCryptoKey(key, salt) {
  const cached = cryptoKeyCache.get(key);
  if (cached && (!salt || cached.salt.equals(salt))) {
    return cached;
  }

  if (!crypto.argon2) {
    throw new SecryptError('secrypt requires Node.js 24.7+');
  }

  const newSalt = salt || crypto.randomBytes(32);
  const options = {
    message: key,
    nonce: newSalt,
    memory: 128 * 1024, // KiB
    passes: 3,
    parallelism: 4,
    tagLength: 32,
  };
  const cryptoKey = await new Promise((resolve, reject) => {
    crypto.argon2('argon2id', options, (e, result) =>
      e ? reject(e) : resolve(result),
    );
  });

  cryptoKeyCache.set(key, { salt: newSalt, cryptoKey });
  return cryptoKeyCache.get(key);
}

async function encryptFile({ decrypted, encrypted, key }) {
  if (fs.existsSync(encrypted.full)) {
    const oldHeader = await readFirstBytes(encrypted.full, 5);
    validateNotFutureFormat(oldHeader, encrypted.full);
  }

  const { salt, cryptoKey } = await deriveCryptoKey(key);
  const iv = crypto.randomBytes(12);

  const header = Buffer.concat([
    Buffer.from([FORMAT_VERSION]), // 0-1: format version
    Buffer.from(FORMAT_MAGIC), // 1-5: magic
    Buffer.alloc(11), // 5-16: reserved
    salt, // 16-48: salt
    iv, // 48-60: iv
    Buffer.alloc(4), // 60-64: reserved
  ]);

  const cipher = crypto.createCipheriv('aes-256-gcm', cryptoKey, iv);
  cipher.setAAD(header);

  const input = fs.createReadStream(decrypted.full);
  const tempPath = getTempPath(encrypted.full);
  const output = fs.createWriteStream(tempPath);
  output.write(header);
  output.write(Buffer.alloc(16)); // 64-80: auth tag, set below

  try {
    await stream.promises.pipeline(input, cipher, output);

    const file = await fs.promises.open(tempPath, 'r+');
    await file.write(cipher.getAuthTag(), 0, 16, 64);
    await file.close();

    await fs.promises.rename(tempPath, encrypted.full);
  } catch (e) {
    await fs.promises.rm(tempPath, { force: true });
    throw e;
  }
}

async function isRevisionActual(config) {
  const revision = await readRevision(config);
  const localRevision = await readRevision(config, { local: true });
  return revision <= localRevision;
}

/**
 * Closest directory that contains any of the files matching the test
 * @param {string[]} fileNames
 * @param {string} cwd
 * @param {(filePath: string) => boolean} [test]
 * @return {string}
 */
function findUp(fileNames, cwd, test = fs.existsSync) {
  const containsAny = (dirPath) =>
    fileNames.some((fileName) => test(path.join(dirPath, fileName)));

  let currentPath = cwd;
  while (true) {
    const { root, dir } = path.parse(currentPath);

    if (containsAny(currentPath)) {
      return currentPath;
    }

    if (currentPath === root) {
      return '';
    }

    currentPath = dir;
  }
}

function hasSecryptField(packageJsonPath) {
  try {
    return Boolean(
      JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')).secrypt,
    );
  } catch {
    return false;
  }
}

async function getConfig({
  args = [],
  // oxlint-disable-next-line node/no-process-env
  env = process.env,
  cwd = process.cwd(),
} = {}) {
  const aliases = { c: 'config', e: 'environment', p: 'prefix' };

  const cli = { params: [] };
  let skipNext = false;
  args.forEach((arg, i) => {
    if (skipNext) {
      skipNext = false;
      return;
    }

    if (arg.startsWith('-')) {
      const key = arg.replace(/^-+/, '');
      cli[aliases[key] || key] = args[i + 1] || 'true';
      skipNext = true;
      return;
    }

    cli.params.push(arg);
  });

  const environment = cli.environment || env.NODE_ENV || 'all';

  const prefix =
    (cli.prefix ? path.resolve(cwd, cli.prefix) : null) ||
    (env.SECRYPT_PREFIX ? path.join(cwd, env.SECRYPT_PREFIX) : null) ||
    findUp(['secrypt.keys'], cwd) ||
    findUp(
      CONFIG_FILES.filter((f) => f !== 'package.json'),
      cwd,
    ) ||
    findUp(['package.json'], cwd, hasSecryptField) ||
    findUp(['package.json'], cwd) ||
    cwd;

  const foundPath = cli.config
    ? path.resolve(prefix, cli.config)
    : CONFIG_FILES.map((f) => path.join(prefix, f)).find(fs.existsSync);
  const loadedConfig = foundPath && (await readConfigFile(foundPath));
  const configPath = loadedConfig ? foundPath : '';
  const fileConfig = loadedConfig || {};

  const keyFile = path.join(prefix, fileConfig.keyFile || 'secrypt.keys');
  const revisionFile =
    fileConfig.revisionFile && path.join(prefix, fileConfig.revisionFile);
  const keys = (await readKeyFile(keyFile)) || fileConfig.keys || {};

  const envNames = Object.keys(fileConfig.files || {});

  if (env.SECRYPT_KEY) {
    const defaultEnv = envNames.length === 1 ? envNames[0] : 'dev';
    keys[environment === 'all' ? defaultEnv : environment] = env.SECRYPT_KEY;
  }

  if (env.SECRYPT_KEYS?.length > 3) {
    Object.assign(keys, readKey(env.SECRYPT_KEYS));
  }

  envNames.forEach((key) => {
    const name = key.toUpperCase().replace(/\W/g, '_');
    keys[key] = env[`SECRYPT_KEY_${name}`] || keys[key];
  });

  return {
    decryptFn: decryptFile,
    encryptFn: encryptFile,
    getFileListFn: getFileList,
    resolveEncryptedPathFn: (filePath) => `${filePath}.enc`,

    hooks: {},
    files: {},
    ...fileConfig,
    ...cli,
    cliPrefix: cli.prefix,
    configPath,
    keyFile,
    keys,
    messages: {
      pasteKeysOnInit: 'You can set encryption keys now. Press CTRL+C to skip',
      revisionOld: 'Your local secrets are outdated',
      revisionUpdateMessage: 'Run `secrypt decrypt` to update local secrets',
      ...fileConfig?.messages,
    },
    environment,
    prefix,
    revisionFile,
  };
}

async function getFileList(config) {
  const { allowEmptyFileList = false, environment, keys, prefix } = config;

  let list = [];
  for (const [env, envFiles] of Object.entries(config.files)) {
    if (!keys[env] || (environment !== 'all' && env !== environment)) {
      continue;
    }

    for (const envFile of envFiles) {
      const decrypted = path.resolve(prefix, envFile);
      const encrypted = config.resolveEncryptedPathFn(decrypted);

      list.push({
        encrypted: {
          exists: fs.existsSync(encrypted),
          full: encrypted,
          rel: path.relative(prefix, encrypted),
        },
        decrypted: {
          exists: fs.existsSync(decrypted),
          full: decrypted,
          rel: path.relative(prefix, decrypted),
        },
        key: keys[env],
      });
    }
  }

  list = list.filter(({ key, decrypted, encrypted }) => {
    if (!key) {
      return false;
    }

    if (!decrypted.exists && !encrypted.exists) {
      return false;
    }

    if (config.params.length > 0) {
      return config.params.some((p) => decrypted.full.endsWith(p));
    }

    return true;
  });

  if (list.length === 0 && !allowEmptyFileList) {
    let reason;
    if (Object.keys(keys).length === 0) {
      reason = 'secret keys are not provided';
    } else if (Object.keys(config.files).length === 0) {
      reason = "files option in config isn't set";
    }

    throw new SecryptError(
      `No files to encrypt found${reason ? `: ${reason}` : ''}.`,
    );
  }

  return list;
}

function getTempPath(filePath) {
  return `${filePath}.${crypto.randomBytes(8).toString('hex')}.tmp`;
}

function logInfo(...args) {
  console.info(...args);
}

function logError(...args) {
  console.error(...args);
}

async function readConfigFile(filePath) {
  if (filePath.endsWith('.json')) {
    const json = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
    return path.basename(filePath) === 'package.json' ? json.secrypt : json;
  }

  try {
    const loaded = await import(pathToFileURL(filePath).href);
    return loaded.default || loaded;
  } catch (e) {
    if (e.code === 'ERR_UNKNOWN_FILE_EXTENSION') {
      throw new SecryptError(
        `Can't load ${filePath}: TypeScript configs require Node.js 22.18+`,
      );
    }
    throw e;
  }
}

async function readFirstBytes(filePath, size) {
  const chunks = [];
  const readStream = fs.createReadStream(filePath, { start: 0, end: size - 1 });
  for await (const chunk of readStream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function readKey(content) {
  const result = {};

  for (const [i, line] of content.split('\n').entries()) {
    if (!line.match(/^\s*\w/)) {
      continue;
    }

    const [key, ...parts] = line.split(':');
    const env = key.trim();
    if (parts.length === 0) {
      throw new SecryptError(
        `Invalid keys: line ${i + 1} should look like "environment: key"`,
      );
    }
    if (Object.keys(result).includes(env)) {
      throw new SecryptError(`Invalid keys: ${env} is set more than once`);
    }

    result[env] = parts.join(':').trim();
  }

  return result;
}

async function readKeyFile(keyPath) {
  try {
    return readKey(await fs.promises.readFile(keyPath, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') {
      return undefined;
    }

    throw e;
  }
}

async function readText() {
  const lines = [];
  const rl = readline.createInterface({
    input: process.stdin,
    terminal: process.stdin.isTTY,
  });

  return new Promise((resolve) => {
    rl.on('SIGINT', () => process.exit());
    rl.on('close', () => lines.length > 0 && resolve(lines));
    rl.on('line', (line) => {
      lines.push(line.trim());
      if (line.trim() === '') {
        rl.close();
        resolve(lines);
      }
    });
  });
}

async function readRevision(config, { local = false } = {}) {
  try {
    const name = local ? config.revisionFile + '.local' : config.revisionFile;
    const text = await fs.promises.readFile(name, 'utf8');
    return Number.parseInt(text, 10) || 0;
  } catch {
    return 0;
  }
}

async function runHook(hookName, config, ...args) {
  if (typeof config.hooks[hookName] === 'function') {
    await config.hooks[hookName](config, ...args);
  }
  if (typeof config.hooks[hookName] === 'string') {
    let command = config.hooks[hookName];
    for (const [key, value] of Object.entries(config)) {
      command = command.replace(`{${key}}`, value);
    }

    const child = childProcess.spawn(command, {
      shell: true,
      stdio: 'inherit',
    });
    await new Promise((resolve, reject) => {
      child.on('error', reject).on('close', (code) => {
        if (code) {
          reject(new Error(`Command "${command}" quit, code: ${code}`));
        } else {
          resolve();
        }
      });
    });
  }

  if (typeof config.messages[hookName] === 'string') {
    logInfo(config.messages[hookName]);
  }
}

function validateConfig(config) {
  if (!config.environment) {
    throw new SecryptError('Environment is not configured');
  }

  if (Object.keys(config.files) < 1) {
    throw new SecryptError('Files are not configured');
  }

  if (Object.keys(config.keys) < 1) {
    throw new SecryptError('Key is required');
  }
}

function validateHeader(header, filePath) {
  const version = header[0];

  if (version > 0 && header.toString('latin1', 1, 5) !== FORMAT_MAGIC) {
    throw new SecryptError(`${filePath} is not a secrypt file`);
  }

  validateNotFutureFormat(header, filePath);

  if (version < FORMAT_VERSION) {
    throw new SecryptError(
      `${filePath} was encrypted with an older version of secrypt`,
    );
  }

  if (header.length < 80) {
    throw new SecryptError(`${filePath} is too short`);
  }
}

function validateNotFutureFormat(header, filePath) {
  const hasMagic = header.toString('latin1', 1, 5) === FORMAT_MAGIC;
  if (header[0] > FORMAT_VERSION && hasMagic) {
    throw new SecryptError(
      `${filePath} was encrypted with a newer version of secrypt. Update secrypt`,
    );
  }
}

function warnWeakKeys({ encryptFn, environment, files, keys }) {
  if (encryptFn !== encryptFile) {
    return;
  }

  const minLength = 22;
  for (const env of Object.keys(files)) {
    const isUsed = environment === 'all' || env === environment;
    if (isUsed && keys[env] && keys[env].length < minLength) {
      logError(
        `Weak key for ${env}: it is shorter than ${minLength} characters`,
      );
    }
  }
}

function isWrongKeyError(e) {
  return (
    e?.code === 'ERR_OSSL_BAD_DECRYPT' || // OpenSSL 4
    e?.message?.includes('unable to authenticate data') // OpenSSL 3 and older
  );
}

async function wasChanged({ decrypted, encrypted, key }) {
  try {
    const { decipher, encryptedStream } = await createDecipher({
      filePath: encrypted.full,
      key,
    });
    const decryptedStream = fs.createReadStream(decrypted.full);
    const [decryptedHash, encryptedHash] = await Promise.all([
      streamHash(decryptedStream),
      streamHash(encryptedStream, decipher),
    ]);
    return decryptedHash !== encryptedHash;
  } catch (e) {
    if (isWrongKeyError(e)) {
      throw new SecryptError(
        `Can't decrypt ${encrypted.rel}: wrong key or the file is corrupted. Use --force to overwrite it`,
      );
    }

    return true;
  }

  async function streamHash(...streams) {
    const hash = crypto.createHash('sha256');
    await stream.promises.pipeline(...streams, hash);
    return hash.digest('hex');
  }
}

async function writeKeyFile(keyPath, keys) {
  const lines = Object.entries(keys).map(([k, v]) => `${k}: ${v}`);
  await fs.promises.writeFile(keyPath, lines.join('\n') + '\n', {
    mode: 0o600,
  });
}

async function writeDefaultConfig(prefix, environment) {
  if (!process.features.typescript) {
    const jsonPath = path.join(prefix, 'secrypt.config.json');
    await writeJson(jsonPath, { files: { [environment]: [] } });
    return jsonPath;
  }

  const key = /^[A-Za-z_$][\w$]*$/.test(environment)
    ? environment
    : `'${environment}'`;

  const tsPath = path.join(prefix, 'secrypt.config.ts');
  await fs.promises.writeFile(
    tsPath,
    [
      "import type { SecryptConfigFile } from 'secrypt';",
      '',
      'export default {',
      '  files: {',
      `    ${key}: [],`,
      '  },',
      '} satisfies SecryptConfigFile;',
      '',
    ].join('\n'),
    'utf8',
  );

  return tsPath;
}

async function writeJson(filePath, data) {
  await fs.promises.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

async function writeRevision(
  config,
  value,
  { local = true, primary = true } = {},
) {
  if (!config.revisionFile) {
    return;
  }

  try {
    const revision = value.toString();

    if (primary) {
      await fs.promises.writeFile(config.revisionFile, revision);
    }

    if (local) {
      await fs.promises.writeFile(config.revisionFile + '.local', revision);
    }

    await runHook('writeRevision', config);
  } catch {
    // Skip for now
  }
}

class SecryptError extends Error {}
