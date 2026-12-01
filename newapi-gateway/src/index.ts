import { definePlugin, type PluginHandler } from '@jieapi/plugin-sdk';

import { binaryInfo, kickPrepare } from './lib/binary';
import { ensureKeys, saveSettings } from './lib/settings';
import {
  killChildSync,
  restartService,
  startService,
  statusPayload,
  stopService,
  syncProviderKey,
  syncProviderModels
} from './lib/service';
import { rt } from './state';

// 进程异常别静默死掉，宿主日志里能查到原因
process.on('uncaughtException', (error) => {
  process.stderr.write('[newapi-gateway] uncaught: ' + String(error?.stack || error) + '\n');
});
process.on('unhandledRejection', (error) => {
  process.stderr.write('[newapi-gateway] unhandled: ' + String((error as Error)?.message || error) + '\n');
});
process.on('exit', () => killChildSync());
process.on('SIGTERM', () => killChildSync());

const handlers: Record<string, PluginHandler> = {
  /** App 主进程启动完成：按 autoStart 拉起网关 */
  'hooks.boot': async () => {
    const settings = await ensureKeys();
    // 先把令牌同步给提供商条目，服务没起来时请求只会失败，不会 401
    await syncProviderKey();
    const info = await binaryInfo();
    if (!info.exists) {
      rt.phase = 'stopped';
      return { logs: ['New API 二进制缺失，跳过自启动；请在插件页点「下载」'] };
    }
    if (!settings.autoStart) return { logs: ['autoStart 已关闭，跳过自启动'] };
    try {
      await startService();
      return { logs: ['已随 App 启动拉起 New API 网关'] };
    } catch (error) {
      return { logs: ['自启动失败：' + String((error as Error)?.message || error)] };
    }
  },

  'tools.status': async () => statusPayload(),
  'tools.restart': async () => restartService(),
  'tools.prepare': async (args) => kickPrepare(args?.force === true),

  'ui.status': async () => statusPayload(),
  'ui.start': async () => startService(),
  'ui.stop': async () => stopService(),
  'ui.restart': async () => restartService(),
  'ui.prepare': async (args) => kickPrepare(args?.force === true),

  'ui.save': async (args) => {
    await saveSettings({
      version: typeof args?.version === 'string' ? args.version : undefined,
      ghProxy: args?.ghProxy === undefined ? undefined : args.ghProxy === true,
      autoStart: args?.autoStart === undefined ? undefined : args.autoStart === true,
      apiToken: typeof args?.apiToken === 'string' ? args.apiToken : undefined
    });
    await syncProviderKey();
    return statusPayload();
  },

  'ui.syncModels': async () => {
    const result = await syncProviderModels();
    return { ...result, status: await statusPayload() };
  }
};

definePlugin({ handlers });