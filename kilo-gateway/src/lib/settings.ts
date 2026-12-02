import fsp from 'node:fs/promises';

import { ROOT, SETTINGS_FILE } from './env';

export interface Settings {
  /** 最近一次成功扫描的时间戳（毫秒），0 表示从未成功。 */
  lastScanAt: number;
  /** 最近一次尝试扫描的时间戳，成功与失败都会更新。 */
  lastAttemptAt: number;
  lastScanOk: boolean;
  lastError: string;
  /** 插件自己注册过的模型；用于只清理由插件下架、不误删用户手动添加的模型。 */
  managedModels: string[];
  /** 最近一次扫描得到的免费模型，供页面展示。 */
  freeModels: string[];
}

const DEFAULT_SETTINGS: Settings = {
  lastScanAt: 0,
  lastAttemptAt: 0,
  lastScanOk: false,
  lastError: '',
  managedModels: [],
  freeModels: []
};

function toTimestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function toModelList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .slice(0, 1000);
}

function normalize(value: unknown): Settings {
  const source = (value ?? {}) as Partial<Settings>;
  return {
    lastScanAt: toTimestamp(source.lastScanAt),
    lastAttemptAt: toTimestamp(source.lastAttemptAt),
    lastScanOk: source.lastScanOk === true,
    lastError: typeof source.lastError === 'string' ? source.lastError.slice(0, 500) : '',
    managedModels: toModelList(source.managedModels),
    freeModels: toModelList(source.freeModels)
  };
}

export async function ensureDirs(): Promise<void> {
  await fsp.mkdir(ROOT, { recursive: true });
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await fsp.readFile(SETTINGS_FILE, 'utf8');
    return normalize(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = normalize({ ...(await loadSettings()), ...patch });
  await ensureDirs();
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}