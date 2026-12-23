import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';

import { hostCall } from '@jieapi/plugin-sdk';

import {
  BIN,
  CONSOLE_URL,
  LOG_FILE,
  PORT,
  PROVIDER_ID,
  ROOT,
  appendLog,
  delay,
  errorText,
  log
} from './env';
import { ensureDirs, ensureKeys, loadSettings, serviceEnv } from './settings';
import { binaryInfo } from './binary';
import { rt } from '../state';

interface RawResponse {
  status: number;
  body: string;
}

function request(pathname: string, method: string, headers: Record<string, string>, timeoutMs: number): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: pathname, method, headers, timeout: timeoutMs },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          if (body.length < 262144) body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      }
    );
    req.on('timeout', () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** New API 的 /api/status 匿名可读，用它做健康检查。 */
async function probe(timeoutMs: number): Promise<{ ok: boolean; status: number }> {
  try {
    const res = await request('/api/status', 'GET', {}, timeoutMs);
    return { ok: res.status === 200, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** 页面轮询状态时走 TCP，避免刷 New API 的请求日志。 */
function probeTcp(timeoutMs: number): Promise<{ ok: boolean; error: string | null }> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: PORT });
    let settled = false;
    const finish = (ok: boolean, error: string | null = null): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, error });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'timeout'));
    socket.once('error', (error) => finish(false, errorText(error)));
  });
}

/** 读取 New API 是否已完成首次初始化（管理员账户）。 */
async function fetchSetupState(): Promise<boolean> {
  try {
    const res = await request('/api/setup', 'GET', {}, 2500);
    if (res.status !== 200) return rt.initialized;
    const parsed = JSON.parse(res.body) as { data?: { status?: boolean } };
    rt.initialized = parsed.data?.status === true;
  } catch {
    /* 保持旧值 */
  }
  return rt.initialized;
}

const MODEL_CACHE_TTL = 60000;

async function fetchModels(force: boolean, token: string): Promise<string[]> {
  if (!token) {
    rt.models = [];
    rt.modelsAt = 0;
    return [];
  }
  if (!force && Date.now() - rt.modelsAt < MODEL_CACHE_TTL) return rt.models;
  try {
    const res = await request('/v1/models', 'GET', { Authorization: 'Bearer ' + token }, 5000);
    if (res.status !== 200) return rt.models;
    const parsed = JSON.parse(res.body) as { data?: Array<{ id?: string }> };
    const models = Array.isArray(parsed.data)
      ? parsed.data.map((item) => item?.id).filter((id): id is string => typeof id === 'string')
      : [];
    rt.models = models;
    rt.modelsAt = Date.now();
  } catch {
    /* 保留旧缓存 */
  }
  return rt.models;
}

async function tailLog(maxBytes: number): Promise<string> {
  try {
    const stat = await fsp.stat(LOG_FILE);
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    if (length <= 0) return '';
    const handle = await fsp.open(LOG_FILE, 'r');
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    await handle.close();
    return buffer.toString('utf8');
  } catch {
    return '';
  }
}

/**
 * 1.0.0 宿主按清单 `contributes.providers` 注册，没有这个方法；
 * 1.1.0 起宿主不再读清单声明，提供商只能在运行时登记。
 */
async function registerProvider(): Promise<void> {
  try {
    await hostCall('host.providers.register', {
      providerId: PROVIDER_ID,
      name: 'New API Gateway',
      format: 'openai',
      baseUrl: `http://127.0.0.1:${PORT}/v1`
    });
  } catch {
    /* 1.0.0 宿主已按清单注册，忽略 METHOD_UNKNOWN */
  }
}

/** 把用户在页面填的 sk- 令牌写进提供商条目；空串表示清除。 */
export async function syncProviderKey(): Promise<boolean> {
  await registerProvider();
  try {
    const settings = await loadSettings();
    await hostCall('host.providers.setApiKey', { providerId: PROVIDER_ID, apiKey: settings.apiToken || '' });
    return true;
  } catch (error) {
    log('setApiKey failed: ' + errorText(error));
    return false;
  }
}

/** 把 New API 当前可用的模型补进提供商条目。 */
export async function syncProviderModels(): Promise<{ added: number; total: number }> {
  const settings = await loadSettings();
  const models = await fetchModels(true, settings.apiToken);
  if (models.length === 0) return { added: 0, total: 0 };
  await registerProvider();
  let existing: string[] = [];
  try {
    const result = await hostCall<{ models: Array<{ model: string }> }>('host.providers.listModels', {
      providerId: PROVIDER_ID
    });
    existing = Array.isArray(result?.models) ? result.models.map((item) => item.model) : [];
  } catch (error) {
    log('listModels failed: ' + errorText(error));
  }
  const have = new Set(existing);
  let added = 0;
  for (const model of models) {
    if (have.has(model)) continue;
    try {
      await hostCall('host.providers.addModel', { providerId: PROVIDER_ID, model });
      added += 1;
    } catch (error) {
      log('addModel failed (' + model + '): ' + errorText(error));
    }
  }
  return { added, total: models.length };
}

export interface StatusPayload {
  state: string;
  phase: string;
  running: boolean;
  pid: number | null;
  port: number;
  baseUrl: string;
  consoleUrl: string;
  binary: { exists: boolean; size: number };
  targetVersion: string;
  resolvedVersion: string;
  autoStart: boolean;
  ghProxy: boolean;
  hasToken: boolean;
  initialized: boolean;
  modelCount: number;
  models: string[];
  health: string | null;
  lastError: string | null;
  logTail: string;
  download: { received: number; total: number; percent: number | null; speed: number } | null;
}

export async function statusPayload(): Promise<StatusPayload> {
  const settings = await loadSettings();
  const info = await binaryInfo();
  const running = !!(rt.child && rt.child.exitCode === null);
  let models = rt.models;
  let health: string | null = null;
  if (running) {
    const tcp = await probeTcp(1500);
    health = tcp.ok ? 'ok' : tcp.error || 'unreachable';
    if (tcp.ok) {
      await fetchSetupState();
      models = await fetchModels(false, settings.apiToken);
    } else {
      rt.models = [];
      rt.modelsAt = 0;
    }
  }
  const state = running
    ? rt.phase === 'starting'
      ? 'starting'
      : 'running'
    : rt.phase === 'error'
      ? 'error'
      : rt.phase === 'downloading'
        ? rt.phase
        : 'stopped';

  return {
    state,
    phase: rt.phase,
    running,
    pid: running ? rt.child?.pid ?? null : null,
    port: PORT,
    baseUrl: `http://127.0.0.1:${PORT}/v1`,
    consoleUrl: CONSOLE_URL,
    binary: { exists: info.exists, size: info.size },
    targetVersion: settings.version || '',
    resolvedVersion: settings.resolvedVersion || '',
    autoStart: settings.autoStart,
    ghProxy: settings.ghProxy,
    hasToken: !!settings.apiToken,
    initialized: rt.initialized,
    modelCount: models.length,
    models: models.slice(0, 20),
    health,
    lastError: rt.lastError,
    logTail: await tailLog(6000),
    download: rt.download
      ? {
          received: rt.download.received,
          total: rt.download.total,
          percent: rt.download.total ? Math.round((rt.download.received / rt.download.total) * 100) : null,
          speed: rt.download.speed
        }
      : null
  };
}

export async function startService(): Promise<Record<string, unknown>> {
  if (rt.child && rt.child.exitCode === null) {
    return { ok: true, alreadyRunning: true, status: await statusPayload() };
  }
  const info = await binaryInfo();
  if (!info.exists) {
    rt.phase = 'stopped';
    throw new Error('New API 二进制还没准备好：先点「下载」');
  }
  await ensureDirs();
  const settings = await ensureKeys();
  await syncProviderKey();

  rt.desiredRunning = true;
  rt.restartAttempts = 0;
  rt.phase = 'starting';
  rt.lastError = null;

  appendLog('\n=== start ' + new Date().toISOString() + ' ===');
  const child = spawn(BIN, [], {
    cwd: ROOT,
    env: serviceEnv(settings),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  rt.child = child;

  const capture = (chunk: Buffer): void => appendLog(chunk.toString('utf8'));
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);

  child.on('error', (error) => {
    rt.lastError = '启动失败：' + errorText(error);
    rt.phase = 'error';
    log(rt.lastError);
  });

  child.on('exit', (code) => {
    log(`service exited code=${code}`);
    rt.child = null;
    if (rt.phase !== 'stopped') rt.phase = code === 0 ? 'stopped' : 'error';
    if (rt.desiredRunning && rt.restartAttempts < 3) {
      rt.restartAttempts += 1;
      rt.lastError = `服务退出（code=${code}），3 秒后第 ${rt.restartAttempts} 次自动重启`;
      setTimeout(() => {
        if (rt.desiredRunning) {
          void startService().catch((error: unknown) => {
            rt.lastError = errorText(error);
          });
        }
      }, 3000);
    }
  });

  const deadline = Date.now() + 30000;
  let ready = false;
  while (Date.now() < deadline) {
    await delay(500);
    const result = await probe(2000);
    if (result.ok) {
      ready = true;
      break;
    }
  }
  if (!ready) {
    rt.phase = 'error';
    rt.lastError = '服务 30 秒内未就绪';
    try {
      child.kill('SIGKILL');
    } catch {
      /* ignore */
    }
    throw new Error(rt.lastError);
  }
  if (!rt.child || rt.child.exitCode !== null) {
    rt.phase = 'error';
    rt.lastError = `端口 ${PORT} 已被其它 New API 实例占用（本插件进程已退出），先停掉那个实例`;
    throw new Error(rt.lastError);
  }

  rt.phase = 'running';
  rt.restartAttempts = 0;
  await fetchSetupState();
  await fetchModels(true, settings.apiToken);
  void syncProviderModels().catch(() => undefined);
  log(`service ready on :${PORT}, models=${rt.models.length}, initialized=${rt.initialized}`);
  return { ok: true, status: await statusPayload() };
}

export async function stopService(): Promise<Record<string, unknown>> {
  rt.desiredRunning = false;
  rt.models = [];
  rt.modelsAt = 0;
  const child = rt.child;
  if (!child) {
    rt.phase = 'stopped';
    return { ok: true, status: await statusPayload() };
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    child.once('exit', finish);
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      finish();
    }, 5000);
  });
  rt.child = null;
  rt.phase = 'stopped';
  return { ok: true, status: await statusPayload() };
}

export async function restartService(): Promise<Record<string, unknown>> {
  await stopService();
  await delay(400);
  return startService();
}

/** 兜底：宿主进程回收插件前把子进程带走，避免端口被幽灵进程占着。 */
export function killChildSync(): void {
  const child = rt.child;
  if (!child) return;
  try {
    child.kill('SIGKILL');
  } catch {
    /* ignore */
  }
  rt.child = null;
}