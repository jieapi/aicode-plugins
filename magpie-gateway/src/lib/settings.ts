import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { BIN_DIR, MAGPIE_CONFIG_DIR, MAGPIE_STATE_DIR, ROOT, SETTINGS_FILE, TMP_DIR, log } from './env';

export interface Settings {
  /** 目标版本，空串表示跟随 GitHub 最新 release */
  version: string;
  /** 最近解析到的版本，仅用于展示 */
  resolvedVersion: string;
  /** MAGPIE_WEB_KEY：固定控制台登录串，重启后链接不变 */
  webKey: string;
  autoStart: boolean;
  /** 下载走镜像加速 */
  ghProxy: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  version: '',
  resolvedVersion: '',
  webKey: '',
  autoStart: true,
  ghProxy: false
};

export async function ensureDirs(): Promise<void> {
  const dirs = [ROOT, BIN_DIR, TMP_DIR, MAGPIE_CONFIG_DIR, MAGPIE_STATE_DIR];
  for (const dir of dirs) {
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
  // MAGPIE_WEB_KEY 只接受字母、数字与 - . _ ~，至少 16 位
  if (!/^[A-Za-z0-9._~-]{16,}$/.test(next.webKey)) {
    next.webKey = crypto.randomBytes(18).toString('hex');
  }
  if (typeof next.version !== 'string') next.version = '';
  next.version = next.version.trim().replace(/^v/, '');
  if (next.version && !/^\d+(\.\d+)+$/.test(next.version)) next.version = '';
  next.autoStart = next.autoStart !== false;
  next.ghProxy = next.ghProxy === true;
  await ensureDirs();
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

/** 保证 webKey 已生成。 */
export async function ensureKeys(): Promise<Settings> {
  const settings = await loadSettings();
  if (/^[A-Za-z0-9._~-]{16,}$/.test(settings.webKey)) return settings;
  return saveSettings({});
}

/** 子进程环境：magpie 的全部文件都待在插件数据目录里。 */
export function serviceEnv(webKey: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    XDG_CONFIG_HOME: MAGPIE_CONFIG_DIR,
    XDG_STATE_HOME: MAGPIE_STATE_DIR,
    MAGPIE_WEB_KEY: webKey
  };
}

export function noteSaved(settings: Settings): void {
  log('settings saved: version=' + (settings.version || 'latest') + ' autoStart=' + settings.autoStart);
}

export function resolvePath(): string {
  return path.join(ROOT, 'settings.json');
}
