import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { AUTH_DIR, ROOT, PORT, SETTINGS_FILE, STATE_DIR, log } from './env';

export interface Settings {
  /** 目标版本，空串表示跟随 GitHub 最新 release */
  version: string;
  /** 最近解析到的版本，仅用于展示 */
  resolvedVersion: string;
  apiKey: string;
  managementKey: string;
  autoStart: boolean;
  /** 下载走 gh-proxy 加速前缀 */
  ghProxy: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  version: '',
  resolvedVersion: '',
  apiKey: '',
  managementKey: '',
  autoStart: true,
  ghProxy: false
};

export async function ensureDirs(): Promise<void> {
  const dirs = [ROOT, path.join(ROOT, 'bin'), STATE_DIR, AUTH_DIR];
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
  if (!next.apiKey) next.apiKey = 'sk-cpa-' + crypto.randomBytes(18).toString('hex');
  // 管理面板（/management.html）的管理 API 必须有 secret-key，为空时整段路由 404。
  if (!next.managementKey) next.managementKey = 'mgmt-' + crypto.randomBytes(18).toString('hex');
  if (typeof next.version !== 'string') next.version = '';
  next.version = next.version.trim();
  if (next.version && !/^\d+\.\d+\.\d+$/.test(next.version)) next.version = '';
  next.autoStart = next.autoStart !== false;
  next.ghProxy = next.ghProxy === true;
  await ensureDirs();
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

/** 保证 apiKey 与 managementKey 都已生成。 */
export async function ensureKeys(): Promise<Settings> {
  const settings = await loadSettings();
  if (settings.apiKey && settings.managementKey) return settings;
  return saveSettings({});
}

export function renderConfig(settings: Settings): string {
  const kvPath = path.join(STATE_DIR, 'kv.db');
  return [
    'config-version: 8',
    'server:',
    '  host: "127.0.0.1"',
    '  port: ' + PORT,
    '  kv-store:',
    '    path: "' + kvPath + '"',
    'management:',
    '  allow-remote: false',
    '  secret-key: "' + settings.managementKey + '"',
    'access:',
    '  api-keys:',
    '    - "' + settings.apiKey + '"',
    'oauth:',
    '  auth-dir: "' + AUTH_DIR + '"',
    ''
  ].join('\n');
}

export function noteSaved(settings: Settings): void {
  log('settings saved: version=' + (settings.version || 'latest') + ' autoStart=' + settings.autoStart);
}
