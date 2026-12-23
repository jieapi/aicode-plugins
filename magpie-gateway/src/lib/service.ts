import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';

import { hostCall } from '@jieapi/plugin-sdk';

import {
  BIN,
  LOG_FILE,
  PORT,
  PROVIDER_ID,
  ROOT,
  WEB_PORT,
  appendLog,
  delay,
  errorText,
  log
} from './env';
import { ensureDirs, ensureKeys, loadSettings, serviceEnv } from './settings';
import { binaryInfo } from './binary';
import { rt } from '../state';

/** magpie 只监听 127.0.0.1，本地任何 key 都能过；固定一个避免请求里出现空 key。 */
const CLIENT_API_KEY = 'magpie-local';

interface ProbeResult {
  ok: boolean;
  status: number;
  models: string[];
  error?: string;
}

const MODEL_CACHE_TTL = 60000;

function probe(timeoutMs: number): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: '/v1/models',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + CLIENT_API_KEY },
        timeout: timeoutMs
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          if (body.length < 262144) body += chunk;
        });
        res.on('end', () => {
          let models: string[] = [];
          try {
            const parsed = JSON.parse(body) as { data?: Array<{ id?: string }> };
            if (Array.isArray(parsed.data)) {
              models = parsed.data
                .map((item) => item?.id)
                .filter((id): id is string => typeof id === 'string');
            }
          } catch {
            /* 非 JSON 无所谓 */
          }
          resolve({ ok: res.statusCode === 200, status: res.statusCode ?? 0, models });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('health probe timeout')));
    req.on('error', (error) => resolve({ ok: false, status: 0, models: [], error: errorText(error) }));
    req.end();
  });
}

/**
 * 健康检查走 TCP：页面每次轮询状态都会调它，
 * 直接打 /v1/models 会把 magpie 的请求日志刷成流水账。
 */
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

async function fetchModels(force: boolean): Promise<string[]> {
  if (!force && Date.now() - rt.modelsAt < MODEL_CACHE_TTL) return rt.models;
  const result = await probe(3000);
  if (result.ok || result.status === 401 || result.status === 403) {
    rt.models = result.models;
    rt.modelsAt = Date.now();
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
      name: 'Magpie Gateway',
      format: 'openai',
      baseUrl: `http://127.0.0.1:${PORT}/v1`
    });
  } catch {
    /* 1.0.0 宿主已按清单注册，忽略 METHOD_UNKNOWN */
  }
}

export async function syncProviderKey(): Promise<boolean> {
  await registerProvider();
  try {
    await hostCall('host.providers.setApiKey', { providerId: PROVIDER_ID, apiKey: CLIENT_API_KEY });
    return true;
  } catch (error) {
    log('setApiKey failed: ' + errorText(error));
    return false;
  }
}

/** 把 magpie 当前的模型补进提供商条目，用户在「设置 → 提供商」里就能直接选。 */
export async function syncProviderModels(): Promise<{ added: number; total: number }> {
  const models = await fetchModels(true);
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
  binary: { exists: boolean; version: string | null; path: string };
  targetVersion: string;
  resolvedVersion: string;
  autoStart: boolean;
  ghProxy: boolean;
  modelCount: number;
  models: string[];
  webUrl: string;
  webKey: string;
  health: string | null;
  lastError: string | null;
  logTail: string;
  download: { received: number; total: number; percent: number | null; speed: number } | null;
}

function webUrlOf(webKey: string): string {
  return rt.webUrl || `http://127.0.0.1:${WEB_PORT}/?k=${webKey}`;
}

export async function statusPayload(): Promise<StatusPayload> {
  const settings = await ensureKeys();
  const info = await binaryInfo();
  const running = !!(rt.child && rt.child.exitCode === null);
  let models = rt.models;
  let health: string | null = null;
  if (running) {
    const tcp = await probeTcp(1500);
    health = tcp.ok ? 'ok' : tcp.error || 'unreachable';
    if (tcp.ok) models = await fetchModels(false);
    else {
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
    binary: { exists: info.exists, version: info.version, path: BIN },
    targetVersion: settings.version || '',
    resolvedVersion: settings.resolvedVersion || info.version || '',
    autoStart: settings.autoStart,
    ghProxy: settings.ghProxy,
    modelCount: models.length,
    models: models.slice(0, 20),
    webUrl: webUrlOf(settings.webKey),
    webKey: settings.webKey,
    health,
    lastError: rt.lastError,
    logTail: await tailLog(6000),
    download: rt.download
      ? {
          received: rt.download.received,
          total: rt.download.total,
          percent: rt.download.total
            ? Math.round((rt.download.received / rt.download.total) * 100)
            : null,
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
    throw new Error('magpie CLI 还没准备好：先点「下载」');
  }
  await ensureDirs();
  const settings = await ensureKeys();
  rt.currentApiKey = CLIENT_API_KEY;
  await syncProviderKey();

  rt.desiredRunning = true;
  rt.restartAttempts = 0;
  rt.phase = 'starting';
  rt.lastError = null;
  rt.webUrl = null;

  appendLog('\n=== start ' + new Date().toISOString() + ' ===');
  const child = spawn(BIN, ['serve', '--web'], {
    cwd: ROOT,
    env: serviceEnv(settings.webKey),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  rt.child = child;

  // magpie 把网关与控制台地址打到 stdout，顺手把控制台链接记下来
  const capture = (chunk: Buffer): void => {
    const text = chunk.toString('utf8');
    appendLog(text);
    const match = /magpie web on (https?:\/\/\S+)/.exec(text);
    if (match) rt.webUrl = match[1];
  };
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
    rt.webUrl = null;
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

  const deadline = Date.now() + 20000;
  let ready = false;
  while (Date.now() < deadline) {
    await delay(600);
    const result = await probe(2000);
    if (result.ok) {
      ready = true;
      break;
    }
  }
  if (!ready) {
    rt.phase = 'error';
    rt.lastError = '服务 20 秒内未就绪';
    throw new Error(rt.lastError);
  }
  if (!rt.child || rt.child.exitCode !== null) {
    rt.phase = 'error';
    rt.lastError = `端口 ${PORT} 已被其它 magpie 实例占用（本插件进程已退出），先停掉那个实例`;
    throw new Error(rt.lastError);
  }

  rt.phase = 'running';
  rt.restartAttempts = 0;
  await fetchModels(true);
  void syncProviderModels().catch(() => undefined);
  log(`service ready on :${PORT}, models=${rt.models.length}`);
  return { ok: true, status: await statusPayload() };
}

export async function stopService(): Promise<Record<string, unknown>> {
  rt.desiredRunning = false;
  rt.models = [];
  rt.modelsAt = 0;
  rt.webUrl = null;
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
    }, 4000);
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
