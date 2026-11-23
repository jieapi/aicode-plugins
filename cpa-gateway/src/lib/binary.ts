import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

import { BIN, BIN_DIR, RELEASES_API, STATE_DIR, appendLog, delay, errorText, formatBytes, log } from './env';
import { ensureDirs, loadSettings, saveSettings } from './settings';
import { rt } from '../state';

interface CaptureResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface BinaryInfo {
  exists: boolean;
  version: string | null;
}

export function runCapture(command: string, args: string[], timeoutMs: number): Promise<CaptureResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let proc;
    try {
      proc = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: errorText(error) });
      return;
    }
    const timer = setTimeout(() => {
      if (!settled) {
        try {
          proc?.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    }, Math.max(1000, timeoutMs));
    proc.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 65536) stdout += chunk.toString('utf8');
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 65536) stderr += chunk.toString('utf8');
    });
    proc.on('error', (error) => {
      settled = true;
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: errorText(error) });
    });
    proc.on('close', (code) => {
      settled = true;
      clearTimeout(timer);
      resolve({ code: code === null ? -1 : code, stdout, stderr });
    });
  });
}

/**
 * 带缓存：页面轮询会反复调它，没必要每次都 spawn 一遍 `-h`。
 * 缓存键用 size+mtime，二进制被下载/替换后自动失效。
 */
let binCache: { key: string; info: BinaryInfo } | null = null;

export async function binaryInfo(): Promise<BinaryInfo> {
  let key = '';
  try {
    const stat = await fsp.stat(BIN);
    key = `${stat.size}:${stat.mtimeMs}`;
  } catch {
    binCache = null;
    return { exists: false, version: null };
  }
  if (binCache && binCache.key === key) return binCache.info;
  const result = await runCapture(BIN, ['-h'], 20000);
  const match = /CLIProxyAPI Version: ([^,\s]+)/.exec(result.stdout);
  const info: BinaryInfo = { exists: true, version: match ? match[1] : null };
  binCache = { key, info };
  return info;
}

function assetName(version: string): string {
  const arch =
    process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'amd64' : process.arch;
  return `CLIProxyAPI_${version}_linux_${arch}_no-plugin.tar.gz`;
}

/**
 * GitHub 加速镜像，按实测速度排序：容器内直连 GitHub 资产 CDN 单流只有几十 KB/s，
 * ghfast.top 实测 1.4 MB/s，gh-proxy 一百多 KB/s，后面的挂了就自动跳过。
 */
const MIRRORS = ['https://ghfast.top/', 'https://gh-proxy.com/'];

/** 依次探测镜像，选第一个能用的；都不行就直连。 */
async function pickMirror(original: string): Promise<string> {
  for (const prefix of MIRRORS) {
    try {
      const res = await fetch(prefix + original, {
        headers: { Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(6000)
      });
      const ok = res.ok || res.status === 206;
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      if (ok) {
        appendLog('使用加速镜像 ' + prefix);
        return prefix + original;
      }
    } catch {
      /* 换下一个 */
    }
  }
  appendLog('加速镜像均不可用，回退直连');
  return original;
}

function releaseUrl(version: string): string {
  const original = `https://github.com/router-for-me/CLIProxyAPI/releases/download/v${version}/${assetName(version)}`;
  return original;
}

/** 版本号不写死：默认问 GitHub API 要最新 release。 */
async function fetchLatestVersion(): Promise<string> {
  const result = await runCapture(
    'curl',
    ['-fsSL', '-m', '25', '-H', 'Accept: application/vnd.github+json', RELEASES_API],
    40000
  );
  if (result.code !== 0) {
    throw new Error(`获取最新版本失败（curl ${result.code}）：${result.stderr.trim()}`);
  }
  let tag = '';
  try {
    const parsed = JSON.parse(result.stdout) as { tag_name?: string };
    tag = parsed.tag_name ? String(parsed.tag_name) : '';
  } catch {
    throw new Error('GitHub API 响应解析失败');
  }
  const version = tag.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('无法识别 release 版本号：' + (tag || '(空)'));
  }
  return version;
}

interface DownloadState {
  received: number;
  total: number;
  speed: number;
}

function progressLine(state: DownloadState): string {
  const pct = state.total ? Math.round((state.received / state.total) * 100) : null;
  const size = formatBytes(state.received) + (state.total ? ' / ' + formatBytes(state.total) : '');
  const speed = state.speed > 0 ? ` · ${formatBytes(state.speed)}/s` : '';
  return `下载 ${size}${pct === null ? '' : ` (${pct}%)`}${speed}`;
}

const MAX_ATTEMPTS = 6;
const IDLE_TIMEOUT_MS = 30000;

/**
 * 下载带断点续传与重试：移动网络切网、长时间不动都会断，一次断就整体失败太脆。
 * 中断后保留半截文件，下次（包括下次点「下载」）用 Range 从断点继续。
 */
async function downloadTo(url: string, dest: string): Promise<void> {
  let received = 0;
  try {
    const stat = await fsp.stat(dest);
    received = stat.size;
  } catch {
    received = 0;
  }
  if (received > 0) {
    appendLog(`检测到未完成的下载（${formatBytes(received)}），尝试续传`);
  }
  rt.download = { received, total: 0, speed: 0 };
  appendLog('=== 下载 ' + url + ' ===');

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const headers: Record<string, string> = {};
    if (received > 0) headers.Range = `bytes=${received}-`;
    const controller = new AbortController();
    let idle: NodeJS.Timeout = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);

    try {
      const res = await fetch(url, { headers, redirect: 'follow', signal: controller.signal });
      if (res.status === 416) {
        // 服务端认为已经下完了
        return;
      }
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }
      const rangeTotal = res.headers.get('content-range')?.split('/')[1];
      const total = Number(rangeTotal || res.headers.get('content-length') || 0);
      if (total > 0) rt.download.total = total;

      const out = fs.createWriteStream(dest, { flags: received > 0 ? 'a' : 'w' });
      let lastTick = Date.now();
      let lastBytes = received;
      let lastLog = 0;
      try {
        for await (const chunk of Readable.fromWeb(res.body as never)) {
          const buf = chunk as unknown as Buffer;
          if (!out.write(buf)) {
            await new Promise<void>((resolve) => out.once('drain', () => resolve()));
          }
          received += buf.length;
          idle.refresh();
          const state = rt.download;
          state.received = received;
          const now = Date.now();
          if (now - lastTick >= 500) {
            state.speed = (received - lastBytes) / ((now - lastTick) / 1000);
            lastBytes = received;
            lastTick = now;
          }
          if (now - lastLog >= 1000) {
            lastLog = now;
            appendLog(progressLine(state));
          }
        }
      } finally {
        await new Promise<void>((resolve) => out.end(() => resolve()));
      }

      if (rt.download.total > 0 && received < rt.download.total) {
        throw new Error(`连接提前结束（${formatBytes(received)} / ${formatBytes(rt.download.total)}）`);
      }
      appendLog(progressLine(rt.download) + ' 完成');
      return;
    } catch (error) {
      const text = errorText(error);
      appendLog(`下载中断（第 ${attempt}/${MAX_ATTEMPTS} 次）：${text}，已下载 ${formatBytes(received)}`);
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`下载失败：${text}（重试 ${MAX_ATTEMPTS} 次，已下载 ${formatBytes(received)}）`);
      }
      await delay(1500 * attempt);
    } finally {
      clearTimeout(idle);
    }
  }
}

export interface PrepareResult {
  ok: boolean;
  version?: string | null;
  path?: string;
  asset?: string;
  skipped?: boolean;
  message?: string;
}

export async function prepareBinary(force: boolean): Promise<PrepareResult> {
  const settings = await loadSettings();
  const before = await binaryInfo();
  if (before.exists && !force) {
    return {
      ok: true,
      skipped: true,
      version: before.version,
      path: BIN,
      message: '已存在，跳过下载'
    };
  }
  await ensureDirs();
  rt.phase = 'downloading';
  rt.lastError = null;
  rt.download = null;

  const version = settings.version || settings.resolvedVersion || (await fetchLatestVersion());
  const asset = assetName(version);
  const original = releaseUrl(version);
  const url = settings.ghProxy ? await pickMirror(original) : original;
  const tmp = path.join(STATE_DIR, asset);
  log('downloading ' + url);

  try {
    await downloadTo(url, tmp);
  } catch (error) {
    rt.phase = 'error';
    rt.lastError = '下载失败：' + errorText(error);
    rt.download = null;
    throw new Error(rt.lastError);
  }

  rt.phase = 'extracting';
  const unpack = await runCapture('tar', ['-xzf', tmp, '-C', BIN_DIR, 'cli-proxy-api'], 180000);
  if (unpack.code !== 0) {
    rt.phase = 'error';
    rt.lastError = `解压失败（tar ${unpack.code}）：${unpack.stderr.trim()}`;
    throw new Error(rt.lastError);
  }
  await fsp.chmod(BIN, 0o755);
  await fsp.unlink(tmp).catch(() => undefined);

  const after = await binaryInfo();
  if (!after.exists) {
    rt.phase = 'error';
    rt.lastError = '解压完成但未找到可执行文件';
    throw new Error(rt.lastError);
  }
  rt.phase = 'stopped';
  rt.download = null;
  await saveSettings({ resolvedVersion: version });
  log('binary ready, version=' + after.version);
  return { ok: true, version: after.version, path: BIN, asset };
}

/**
 * 下载动辄上百秒，超过 aicode.invoke 的 60 秒等待上限，
 * 所以只点火不等待，页面靠轮询 phase 跟进度。
 */
export async function kickPrepare(force: boolean): Promise<Record<string, unknown>> {
  if (rt.preparing) return { started: false, phase: rt.phase, message: '正在准备中，稍等' };
  const info = await binaryInfo();
  if (info.exists && !force) {
    return {
      started: false,
      skipped: true,
      phase: rt.phase,
      version: info.version,
      path: BIN
    };
  }
  rt.preparing = true;
  rt.phase = 'downloading';
  rt.lastError = null;
  void prepareBinary(force)
    .catch((error: unknown) => {
      rt.lastError = errorText(error);
      if (rt.phase !== 'stopped') rt.phase = 'error';
      log('prepare failed: ' + rt.lastError);
    })
    .finally(() => {
      rt.preparing = false;
    });
  const settings = await loadSettings();
  return { started: true, phase: 'downloading', version: settings.version || 'latest' };
}
