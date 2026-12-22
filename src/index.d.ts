import type { DecipherGCM } from 'node:crypto';
import type { Readable } from 'node:stream';

type Command =
  | 'decrypt'
  | 'encrypt'
  | 'init'
  | 'keysRegenerate'
  | 'keysSet'
  | 'revisionCheck';

type Hooks =
  | 'alreadyInit'
  | `pre${Capitalize<Command>}`
  | `post${Capitalize<Command>}`
  | 'revisionOld'
  | 'skipEncrypt'
  | 'successfulInit';

export interface SecryptConfig {
  configPath: string;
  environment: string;
  files: Record<string, string[]>;
  hooks: Record<Hooks, string | ((config: SecryptConfig) => Promise<void>)>;
  keyFile: string;
  keys: Record<string, string>;
  messages: {
    pasteKeysOnInit: string;
  } & Record<Hooks, string>;
  prefix: string;
  revisionFile?: string;

  decryptFn: (file: SecryptFile) => Promise<void>;
  encryptFn: (file: SecryptFile) => Promise<void>;
  getFileListFn: (config: SecryptConfig) => Promise<SecryptFile[]>;
  resolveEncryptedPathFn: (filePath: string) => string;
}

export interface SecryptConfigFile extends Partial<
  Omit<SecryptConfig, 'configPath' | 'files' | 'hooks' | 'messages'>
> {
  files: SecryptConfig['files'];
  hooks?: Partial<SecryptConfig['hooks']>;
  messages?: Partial<SecryptConfig['messages']>;
}

export interface SecryptFile {
  decrypted: { exists?: boolean; full: string; rel: string };
  encrypted: { exists?: boolean; full: string; rel: string };
  key: string;
}

export function commandDecrypt(config: SecryptConfig): Promise<void>;
export function commandEncrypt(config: SecryptConfig): Promise<void>;
export function commandInit(config: SecryptConfig): Promise<void>;
export function commandKeysRegenerate(config: SecryptConfig): Promise<void>;
export function commandKeysSet(config: SecryptConfig): Promise<void>;
export function commandRevisionCheck(config: SecryptConfig): Promise<void>;
export function createDecipher(options: {
  filePath: string;
  key: string;
}): Promise<{
  decipher: DecipherGCM;
  encryptedStream: Readable;
  header: Buffer;
}>;
export function decryptFile(file: SecryptFile): Promise<void>;
export function encryptFile(file: SecryptFile): Promise<void>;
export function getConfig(options?: {
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
}): Promise<SecryptConfig>;
export function getFileList(config: SecryptConfig): Promise<SecryptFile[]>;
export function isRevisionActual(config: SecryptConfig): Promise<boolean>;
export function readKey(content: string): Record<string, string>;
export function readKeyFile(
  filePath: string,
): Promise<Record<string, string> | undefined>;
export function readRevision(
  config: SecryptConfig,
  options?: { local?: boolean },
): Promise<number>;
export function writeKeyFile(
  filePath: string,
  data: Record<string, string>,
): Promise<void>;
export function writeRevision(
  config: SecryptConfig,
  revision: number,
  options?: { local?: boolean; primary?: boolean },
): Promise<void>;
