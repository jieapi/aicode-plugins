import { definePlugin, hostCall, type PluginHandler } from '@jieapi/plugin-sdk';

import { BASE_URL, PORT, PROVIDER_ID, errorText, log } from './lib/env';
import { startProxy, stopProxy } from './lib/proxy';
import { runScan, shouldScanOnStartup } from './lib/scanner';
import { loadApiKey, saveApiKey } from './lib/secrets';
import { ensureDirs, loadSettings } from './lib/settings';
import { rt } from './state';

// 进程异常别静默死掉，宿主日志里能查到原因
process.on('uncaughtException', (error) => {
  process.stderr.write('[kilo-gateway] uncaught: ' + String(error?.stack || error) + '\n');
});
process.on('unhandledRejection', (error) => {
  process.stderr.write('[kilo-gateway] unhandled: ' + String((error as Error)?.message || error) + '\n');
});
process.on('exit', () => stopProxy());
process.on('SIGTERM', () => stopProxy());

async function statusPayload(): Promise<Record<string, unknown>> {
  const settings = await loadSettings();
  return {
    proxy: {
      running: rt.proxyRunning,
      port: PORT,
      baseUrl: BASE_URL,
      error: rt.proxyError
    },
    providerId: PROVIDER_ID,
    hasKey: rt.token.length > 0,
    scanning: rt.scanning,
    lastScanAt: settings.lastScanAt,
    lastAttemptAt: settings.lastAttemptAt,
    lastScanOk: settings.lastScanOk,
    lastError: settings.lastError,
    freeCount: settings.freeModels.length,
    freeModels: settings.freeModels.slice(0, 60),
    managedCount: settings.managedModels.length,
    checkHint: '插件启动时检查一次，距上次成功扫描满 24 小时才刷新'
  };
}

/**
 * 1.0.0 宿主按清单 `contributes.providers` 注册，没有这个方法；
 * 1.1.0 起宿主不再读清单声明，提供商只能在运行时登记。
 */
async function registerProvider(): Promise<void> {
  try {
    await hostCall('host.providers.register', {
      providerId: PROVIDER_ID,
      name: 'Kilo Gateway',
      format: 'openai',
      baseUrl: BASE_URL
    });
  } catch {
    /* 1.0.0 宿主已按清单注册，忽略 METHOD_UNKNOWN */
  }
}

async function bootstrap(): Promise<void> {
  await ensureDirs();
  rt.token = await loadApiKey();
  await registerProvider();
  try {
    await startProxy(() => rt.token);
  } catch (error) {
    rt.proxyError = errorText(error);
    log('代理启动失败：' + rt.proxyError);
  }
  if (await shouldScanOnStartup()) {
    void runScan();
  } else {
    log('距上次扫描未满 24 小时，本次启动跳过扫描');
  }
}

let bootstrapping: Promise<void> | null = null;

function ensureStarted(): Promise<void> {
  if (!bootstrapping) {
    bootstrapping = bootstrap().catch((error) => {
      bootstrapping = null;
      throw error;
    });
  }
  return bootstrapping;
}

async function bootHandler(): Promise<Record<string, unknown>> {
  try {
    await ensureStarted();
    return { logs: ['Kilo 网关代理已就绪'] };
  } catch (error) {
    log('初始化失败：' + errorText(error));
    return { logs: ['Kilo 网关初始化失败：' + errorText(error)] };
  }
}

const handlers: Record<string, PluginHandler> = {
  'hooks.boot': bootHandler,
  'hooks.enabled': bootHandler,
  'hooks.disabled': async () => {
    stopProxy();
    bootstrapping = null;
    return { logs: ['Kilo 网关代理已停止'] };
  },

  'tools.status': async () => {
    await ensureStarted();
    return statusPayload();
  },
  'tools.scan': async () => {
    await ensureStarted();
    return { ...(await runScan()), status: await statusPayload() };
  },

  'ui.status': async () => {
    await ensureStarted();
    return statusPayload();
  },
  'ui.scan': async () => {
    await ensureStarted();
    return { ...(await runScan()), status: await statusPayload() };
  },
  'ui.saveKey': async (args) => {
    const apiKey = typeof args?.apiKey === 'string' ? args.apiKey.trim() : '';
    if (!apiKey) return statusPayload();
    await ensureStarted();
    await saveApiKey(apiKey);
    rt.token = apiKey;
    return statusPayload();
  },
  'ui.clearKey': async () => {
    await ensureStarted();
    await saveApiKey('');
    rt.token = '';
    return statusPayload();
  }
};

definePlugin({ handlers });