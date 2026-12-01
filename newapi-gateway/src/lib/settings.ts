import crypto from 'node:crypto';
import fsp from 'node:fs/promises';

import { BIN_DIR, DATA_DIR, DB_FILE, PORT, ROOT, SETTINGS_FILE, TMP_DIR, log } from './env';

export interface Settings {
  /** 目标版本，空串表示跟随 GitHub 最新 release；可带 rc 后缀 */
  version: string;
  /** 最近解析到的版本，仅用于展示 */
  resolvedVersion: string;
  autoStart: boolean;
  /** 下载走镜像加速 */
  ghProxy: boolean;
  /** 用户在 New API 控制台创建的 sk- 令牌，同步给提供商条目 */
  apiToken: string;
  /** 固定 SESSION_SECRET，否则重启后登录态失效 */
  sessionSecret: string;
  /** 固定 CRYPTO_SECRET，否则重启后已保存的上游密钥无法解密 */
  cryptoSecret: string;
}

const DEFAULT_SETTINGS: Settings = {
  version: '',
  resolvedVersion: '',
  autoStart: true,
  ghProxy: false,
  apiToken: '',
  sessionSecret: '',
  cryptoSecret: ''
};

export async function ensureDirs(): Promise<void> {
  for (const dir of [ROOT, BIN_DIR, TMP_DIR, DATA_DIR]) {
    await fsp.mkdir(dir, { recursive: true });
  }
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await fsp.readFile(SETTINGS_FILE, 'utf8');
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await loadSettings();
  const next: Settings = { ...current, ...patch };
  if (typeof next.version !== 'string') next.version = '';
  next.version = next.version.trim().replace(/^v/, '');
  if (next.version && !/^\d+(\.\d+)*(-[0-9A-Za-z.]+)?$/.test(next.version)) next.version = '';
  next.autoStart = next.autoStart !== false;
  next.ghProxy = next.ghProxy === true;
  if (typeof next.apiToken !== 'string') next.apiToken = '';
  next.apiToken = next.apiToken.trim();
  await ensureDirs();
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function newSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

/** 保证两个密钥已生成且稳定。 */
export async function ensureKeys(): Promise<Settings> {
  const settings = await loadSettings();
  if (/^[0-9a-f]{64}$/.test(settings.sessionSecret) && /^[0-9a-f]{64}$/.test(settings.cryptoSecret)) {
    return settings;
  }
  return saveSettings({
    sessionSecret: /^[0-9a-f]{64}$/.test(settings.sessionSecret) ? settings.sessionSecret : newSecret(),
    cryptoSecret: /^[0-9a-f]{64}$/.test(settings.cryptoSecret) ? settings.cryptoSecret : newSecret()
  });
}

/** 子进程环境：数据、日志、密钥都待在插件数据目录里，并固定会话/加密密钥。 */
export function serviceEnv(settings: Settings): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PORT: String(PORT),
    SQLITE_PATH: DB_FILE,
    SESSION_SECRET: settings.sessionSecret,
    CRYPTO_SECRET: settings.cryptoSecret,
    TRUSTED_PROXIES: 'none',
    TZ: process.env.TZ || 'Asia/Shanghai'
  };
}

export function noteSaved(settings: Settings): void {
  log(
    'settings saved: version=' +
      (settings.version || 'latest') +
      ' autoStart=' +
      settings.autoStart +
      ' token=' +
      (settings.apiToken ? 'set' : 'empty')
  );
}