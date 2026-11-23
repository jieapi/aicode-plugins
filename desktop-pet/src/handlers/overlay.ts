import { hostCall, type PluginHandler } from '@jieapi/plugin-sdk';
import type { PetSettings } from '../shared/pet';
import { DEFAULT_SETTINGS, SETTINGS_PATH } from '../runtime/constants';
import { loadPhysiology } from '../runtime/physiology';
import {
  adoptOverlay,
  clearOverlayState,
  getStatusSnapshot,
  handleOverlayMessage,
  onAgentRequestStarted,
  onAgentRunFinished,
  onAgentRunStarted,
  onAgentToolFinished,
  onAgentToolStarted
} from '../runtime/stateMachine';

interface OverlayInfo {
  overlayId: string;
  width: number;
  height: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code ? code : 'PLUGIN_ERROR';
}

function errorMessage(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error ?? 'unknown');
}

async function readSettings(): Promise<PetSettings> {
  try {
    const file = await hostCall<{ content: string }>('host.fs.read', { path: SETTINGS_PATH });
    const parsed = JSON.parse(String(file.content || '{}')) as Partial<PetSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * 启动或启用插件时创建浮层。此时 App 可能还没进入前台，前台服务被系统挡掉时短暂重试。
 */
async function autoShowPet(): Promise<unknown> {
  await loadPhysiology();
  const settings = await readSettings();
  if (settings.autoStart !== true) {
    return { ok: true, skipped: true };
  }
  const width = Number(settings.width) || DEFAULT_SETTINGS.width;
  const height = Number(settings.height) || DEFAULT_SETTINGS.height;
  const visibilityPolicy = settings.visibilityPolicy || DEFAULT_SETTINGS.visibilityPolicy;

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const info = await hostCall<OverlayInfo>('host.overlay.create', {
        surface: 'pet',
        width,
        height,
        visibilityPolicy
      });
      if (info.width !== width || info.height !== height) {
        await hostCall('host.overlay.update', {
          overlayId: info.overlayId,
          width,
          height
        });
      }
      adoptOverlay(info.overlayId);
      return { ok: true, overlayId: info.overlayId, width, height };
    } catch (error) {
      lastError = error;
      if (errorCode(error) === 'OVERLAY_SERVICE_FAILED' && attempt < 2) {
        await sleep(1200);
        continue;
      }
      break;
    }
  }
  return { ok: false, code: errorCode(lastError) || 'BOOT_FAILED', message: errorMessage(lastError) };
}

export const handlers: Record<string, PluginHandler> = {
  'hooks.boot': () => autoShowPet(),
  'hooks.pluginEnabled': () => autoShowPet(),
  'hooks.agentRunStarted': (args) => onAgentRunStarted(args),
  'hooks.agentRequestStarted': (args) => onAgentRequestStarted(args),
  'hooks.agentToolStarted': (args) => onAgentToolStarted(args),
  'hooks.agentToolFinished': (args) => onAgentToolFinished(args),
  'hooks.agentRunFinished': (args) => onAgentRunFinished(args),
  /** 配置页读取当前浮层与生理状态。 */
  'overlay.status': async () => {
    await loadPhysiology();
    return getStatusSnapshot();
  },
  /** 配置页手动创建/关闭浮层时同步给常驻进程。 */
  'overlay.created': async (args) => {
    await loadPhysiology();
    adoptOverlay(args.overlayId);
    return { ok: true };
  },
  'overlay.closed': () => {
    clearOverlayState();
    return { ok: true };
  },
  'overlay.message': (args) => handleOverlayMessage(args)
};
