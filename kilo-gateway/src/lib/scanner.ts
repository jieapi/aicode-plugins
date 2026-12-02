import { hostCall } from '@jieapi/plugin-sdk';

import {
  PROVIDER_ID,
  SCAN_INTERVAL_MS,
  SCAN_RETRY_MS,
  delay,
  errorText,
  log
} from './env';
import { loadSettings, saveSettings } from './settings';
import { fetchFreeModels } from './upstream';
import { rt } from '../state';

export interface ScanResult {
  ok: boolean;
  freeCount: number;
  added: number;
  removed: number;
  failed: number;
  error?: string;
}

let active: Promise<ScanResult> | null = null;

/** 同一时刻只跑一次扫描；重复触发直接复用进行中的任务。 */
export function runScan(): Promise<ScanResult> {
  if (active) return active;
  active = scanOnce().finally(() => {
    active = null;
  });
  return active;
}

/** 启动检查：上次失败 1 小时后重试，上次成功则 24 小时内不重复扫描。 */
export async function shouldScanOnStartup(): Promise<boolean> {
  const settings = await loadSettings();
  if (!settings.lastAttemptAt) return true;
  const wait = settings.lastScanOk ? SCAN_INTERVAL_MS : SCAN_RETRY_MS;
  return Date.now() - settings.lastAttemptAt >= wait;
}

async function listProviderModels(): Promise<string[]> {
  const result = await hostCall<{ models?: unknown }>('host.providers.listModels', {
    providerId: PROVIDER_ID
  });
  const raw = Array.isArray(result?.models) ? result.models : [];
  return raw
    .map((item): string => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const model = (item as { model?: unknown }).model;
        if (typeof model === 'string') return model;
      }
      return '';
    })
    .filter((id) => id.length > 0);
}

/** 插件启用时提供商可能还在注册，短暂等待后重试一次。 */
async function listProviderModelsWithRetry(): Promise<string[]> {
  try {
    return await listProviderModels();
  } catch (error) {
    log('读取提供商模型失败，2 秒后重试：' + errorText(error));
    await delay(2000);
    return listProviderModels();
  }
}

async function scanOnce(): Promise<ScanResult> {
  const startedAt = Date.now();
  rt.scanning = true;
  try {
    const models = await fetchFreeModels(rt.token);
    // 上游临时异常时不要清空已有模型，宁可保留上一次的结果。
    if (models.length === 0) {
      throw new Error('上游没有返回任何免费模型，保留现有注册');
    }

    const freeIds = models.map((model) => model.id);
    const freeSet = new Set(freeIds);
    const previous = await loadSettings();
    const existing = new Set(await listProviderModelsWithRetry());

    let added = 0;
    let removed = 0;
    let failed = 0;

    for (const model of models) {
      if (existing.has(model.id)) continue;
      const params: Record<string, unknown> = { providerId: PROVIDER_ID, model: model.id };
      const context = model.context_length;
      if (typeof context === 'number' && Number.isFinite(context) && context > 0) {
        params.contextTokens = Math.floor(context);
      }
      try {
        await hostCall('host.providers.addModel', params);
        added += 1;
      } catch (error) {
        failed += 1;
        log(`注册模型失败 ${model.id}：${errorText(error)}`);
      }
    }

    // 只移除插件自己注册过、这次已不在免费列表里的模型，不碰用户手动添加的条目。
    for (const model of previous.managedModels) {
      if (freeSet.has(model)) continue;
      try {
        await hostCall('host.providers.deleteModel', { providerId: PROVIDER_ID, model });
        removed += 1;
      } catch (error) {
        failed += 1;
        log(`移除模型失败 ${model}：${errorText(error)}`);
      }
    }

    const now = Date.now();
    await saveSettings({
      lastScanAt: now,
      lastAttemptAt: now,
      lastScanOk: true,
      lastError: '',
      managedModels: freeIds,
      freeModels: freeIds
    });
    log(
      `扫描完成：免费模型 ${freeIds.length}，新增 ${added}，移除 ${removed}，失败 ${failed}` +
        `（${now - startedAt}ms）`
    );
    return { ok: true, freeCount: freeIds.length, added, removed, failed };
  } catch (error) {
    const message = errorText(error);
    await saveSettings({ lastAttemptAt: Date.now(), lastScanOk: false, lastError: message });
    log('扫描失败：' + message);
    return { ok: false, freeCount: 0, added: 0, removed: 0, failed: 0, error: message };
  } finally {
    rt.scanning = false;
  }
}