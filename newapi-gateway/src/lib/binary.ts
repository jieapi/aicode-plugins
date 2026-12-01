import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

import {
  ARCH,
  BIN,
  BIN_DIR,
  RELEASES_API,
  RELEASE_BASE,
  TMP_DIR,
  appendLog,
  delay,
  errorText,
  formatBytes,
  log
} from './env';
import { ensureDirs, loadSettings, saveSettings } from './settings';
import { rt } from '../state';

export interface BinaryInfo {
  exists: boolean;
  size: number;
}

function runCapture(command: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return import('node:child_process').then(
    ({ spawn }) =>
      new Promise((resolve) => {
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
      })
  );
}

/**
 * New API 二进制不接受 `--version`，跑起来就会直接启动服务，
 * 所以这里只 stat，版本号从 settings 的 resolvedVersion 取。
 */
export async function binaryInfo(): Promise<BinaryInfo> {
  try {
    const stat = await fsp.stat(BIN);
    return { exists: true, size: stat.size };
  } catch {
    return { exists: false, size: 0 };
  }
}

/** 资产命名：arm64 带 -arm64 后缀，amd64 直接用 new-api-<tag>。 */
function assetName(tag: string): string {
  return ARCH === 'arm64' ? `new-api-arm64-${tag}` : `new-api-${tag}`;
}

/**
 * 实测容器内直连 GitHub 资产 CDN 很慢，走镜像前缀。
 * 依次探测，选第一个能用的；都不行就直连。
 */
const MIRRORS = ['https://ghfast.top/', 'https://v4.gh-proxy.org/', 'https://gh-proxy.com/'];

async function pickMirror(original: string): Promise<string> {
  for (const prefix of MIRRORS) {
    try {
      const res = await fetch(prefix + original, {
        headers: { Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(8000)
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

/** 版本号不写死：默认问 GitHub API 要最新 release，允许 rc / beta 后缀。 */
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
  if (!/^\d+(\.\d+)*(-[0-9A-Za-z.]+)?$/.test(version)) {
    throw new Error('无法识别 release 版本号：' + (tag || '(空)'));
  }
  return version;
}

function progressLine(): string {
  const d = rt.download;
  if (!d) return '';
  const pct = d.total ? Math.round((d.received / d.total) * 100) : null;
  const size = formatBytes(d.received) + (d.total ? ' / ' + formatBytes(d.total) : '');
  const speed = d.speed > 0 ? ` · ${formatBytes(d.speed)}/s` : '';
  return `下载 ${size}${pct === null ? '' : ` (${pct}%)`}${speed}`;
}

/** 单流续传，作为镜像不支持 Range 或分段失败时的回退。 */
async function downloadSingle(url: string, dest: string): Promise<void> {
  let received = 0;
  try {
    received = (await fsp.stat(dest)).size;
  } catch {
    received = 0;
  }
  rt.download = { received, total: 0, speed: 0 };
  const MAX_ATTEMPTS = 6;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const headers: Record<string, string> = {};
    if (received > 0) headers.Range = `bytes=${received}-`;
    const controller = new AbortController();
    const idle: NodeJS.Timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, { headers, redirect: 'follow', signal: controller.signal });
      if (res.status === 416) return;
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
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
          if (!out.write(buf)) await new Promise<void>((resolve) => out.once('drain', () => resolve()));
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
            appendLog(progressLine());
          }
        }
      } finally {
        await new Promise<void>((resolve) => out.end(() => resolve()));
      }
      if (rt.download.total > 0 && received < rt.download.total) {
        throw new Error(`连接提前结束（${formatBytes(received)} / ${formatBytes(rt.download.total)}）`);
      }
      appendLog(progressLine() + ' 完成');
      return;
    } catch (error) {
      appendLog(`下载中断（第 ${attempt}/${MAX_ATTEMPTS} 次）：${errorText(error)}，已下载 ${formatBytes(received)}`);
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`下载失败：${errorText(error)}（已下载 ${formatBytes(received)}）`);
      }
      await delay(1500 * attempt);
    } finally {
      clearTimeout(idle);
    }
  }
}

const SEG_SIZE = 8 * 1024 * 1024;
const SEG_CONCURRENCY = 6;

/** 单段下载，支持从已有片段续传。 */
async function downloadSegment(url: string, file: string, start: number, end: number): Promise<void> {
  const expected = end - start + 1;
  let have = 0;
  try {
    have = (await fsp.stat(file)).size;
  } catch {
    have = 0;
  }
  if (have > expected) {
    await fsp.rm(file, { force: true });
    have = 0;
  }
  for (let attempt = 1; have < expected; attempt += 1) {
    if (attempt > 5) throw new Error(`分段 ${path.basename(file)} 重试 5 次仍失败`);
    const controller = new AbortController();
    const idle: NodeJS.Timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(url, {
        headers: { Range: `bytes=${start + have}-${end}` },
        redirect: 'follow',
        signal: controller.signal
      });
      if (res.status === 416) break;
      if (res.status === 200) throw new Error('服务器忽略了 Range，回退单流下载');
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const out = fs.createWriteStream(file, { flags: have > 0 ? 'a' : 'w' });
      try {
        for await (const chunk of Readable.fromWeb(res.body as never)) {
          const buf = chunk as unknown as Buffer;
          if (!out.write(buf)) await new Promise<void>((resolve) => out.once('drain', () => resolve()));
          have += buf.length;
          idle.refresh();
          const state = rt.download;
          if (state) state.received += buf.length;
        }
      } finally {
        await new Promise<void>((resolve) => out.end(() => resolve()));
      }
      if (have > expected) throw new Error('分段大小超出预期');
    } catch (error) {
      if (String(errorText(error)).includes('忽略')) throw error;
      if (attempt >= 5) throw error;
      await delay(1000 * attempt);
    } finally {
      clearTimeout(idle);
    }
  }
  if (have !== expected) throw new Error(`分段不完整（${have}/${expected}）`);
}

/**
 * 分段并行下载：单连接在移动网络下只有 ~100KB/s，132MB 要二十分钟；
 * 6 路并发实测能提到数倍。段文件保留，中断后按段续传。
 */
async function downloadSegmented(url: string, dest: string, total: number): Promise<void> {
  const segCount = Math.ceil(total / SEG_SIZE);
  const parts: string[] = [];
  for (let i = 0; i < segCount; i += 1) parts.push(`${dest}.seg${i}`);
  await fsp.mkdir(path.dirname(dest), { recursive: true });

  let received = 0;
  for (let i = 0; i < segCount; i += 1) {
    try {
      const size = (await fsp.stat(parts[i])).size;
      const expected = Math.min(SEG_SIZE, total - i * SEG_SIZE);
      received += Math.min(size, expected);
    } catch {
      /* 未开始 */
    }
  }
  rt.download = { received, total, speed: 0 };
  let lastTick = Date.now();
  let lastBytes = received;
  let lastLog = 0;

  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= segCount) return;
      const start = index * SEG_SIZE;
      const end = Math.min(start + SEG_SIZE, total) - 1;
      await downloadSegment(url, parts[index], start, end);
    }
  };
  const timer = setInterval(() => {
    const now = Date.now();
    if (!rt.download) return;
    rt.download.speed = (rt.download.received - lastBytes) / Math.max(0.5, (now - lastTick) / 1000);
    lastBytes = rt.download.received;
    lastTick = now;
    if (now - lastLog >= 1500) {
      lastLog = now;
      appendLog(progressLine());
    }
  }, 500);
  try {
    await Promise.all(Array.from({ length: Math.min(SEG_CONCURRENCY, segCount) }, () => worker()));
  } finally {
    clearInterval(timer);
  }

  const out = fs.createWriteStream(dest);
  try {
    for (let i = 0; i < segCount; i += 1) {
      const data = await fsp.readFile(parts[i]);
      if (!out.write(data)) await new Promise<void>((resolve) => out.once('drain', () => resolve()));
    }
  } finally {
    await new Promise<void>((resolve) => out.end(() => resolve()));
  }
  for (const part of parts) await fsp.rm(part, { force: true }).catch(() => undefined);
  appendLog(progressLine() + ' 完成');
}

async function downloadFile(url: string, dest: string): Promise<void> {
  let total = 0;
  let ranges = false;
  try {
    const probe = await fetch(url, {
      headers: { Range: 'bytes=0-0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000)
    });
    if (probe.status === 206) {
      ranges = true;
      total = Number(probe.headers.get('content-range')?.split('/')[1] || 0);
    } else if (probe.ok) {
      total = Number(probe.headers.get('content-length') || 0);
    }
    try {
      await probe.body?.cancel();
    } catch {
      /* ignore */
    }
  } catch {
    /* 探测失败就单流 */
  }
  appendLog('=== 下载 ' + url + '（' + (ranges && total ? '分段并行' : '单流') + '） ===');
  if (ranges && total > 8 * 1024 * 1024) {
    try {
      await downloadSegmented(url, dest, total);
    } catch (error) {
      appendLog('分段下载失败，回退单流：' + errorText(error));
      const dir = path.dirname(dest);
      const base = path.basename(dest);
      for (const file of await fsp.readdir(dir).catch(() => [] as string[])) {
        if (file.startsWith(base + '.seg')) await fsp.rm(path.join(dir, file), { force: true }).catch(() => undefined);
      }
      await fsp.rm(dest, { force: true }).catch(() => undefined);
      await downloadSingle(url, dest);
    }
    return;
  }
  await downloadSingle(url, dest);
}

export interface PrepareResult {
  ok: boolean;
  version?: string | null;
  path?: string;
  asset?: string;
  skipped?: boolean;
  message?: string;
}

async function looksLikeElf(file: string): Promise<boolean> {
  try {
    const handle = await fsp.open(file, 'r');
    const buffer = Buffer.alloc(4);
    await handle.read(buffer, 0, 4, 0);
    await handle.close();
    return buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46;
  } catch {
    return false;
  }
}

export async function prepareBinary(force: boolean): Promise<PrepareResult> {
  const settings = await loadSettings();
  const before = await binaryInfo();
  if (before.exists && !force) {
    return { ok: true, skipped: true, version: settings.resolvedVersion || null, path: BIN, message: '已存在，跳过下载' };
  }
  await ensureDirs();
  rt.phase = 'downloading';
  rt.lastError = null;
  rt.download = null;

  const version = settings.version || settings.resolvedVersion || (await fetchLatestVersion());
  const tag = 'v' + version;
  const asset = assetName(tag);
  const original = `${RELEASE_BASE}/${tag}/${asset}`;
  const url = settings.ghProxy ? await pickMirror(original) : original;
  const tmp = path.join(TMP_DIR, asset + '.part');
  log('downloading ' + url);

  try {
    await downloadFile(url, tmp);
  } catch (error) {
    rt.phase = 'error';
    rt.lastError = '下载失败：' + errorText(error);
    rt.download = null;
    throw new Error(rt.lastError);
  }

  const stat = await fsp.stat(tmp).catch(() => null);
  if (!stat || stat.size < 20 * 1024 * 1024) {
    rt.phase = 'error';
    rt.lastError = '下载内容大小异常（' + formatBytes(stat?.size || 0) + '），可能是镜像返回的错误页';
    rt.download = null;
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw new Error(rt.lastError);
  }
  if (!(await looksLikeElf(tmp))) {
    rt.phase = 'error';
    rt.lastError = '下载内容不是可执行文件（可能是镜像返回的错误页），请重试或换镜像';
    rt.download = null;
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw new Error(rt.lastError);
  }

  await fsp.rm(BIN, { force: true }).catch(() => undefined);
  await fsp.rename(tmp, BIN);
  await fsp.chmod(BIN, 0o755);

  rt.phase = 'stopped';
  rt.download = null;
  await saveSettings({ resolvedVersion: version });
  log('binary ready, version=' + version + ', size=' + formatBytes(stat.size));
  return { ok: true, version, path: BIN, asset };
}

/**
 * 下载动辄上百秒，超过 aicode.invoke 的 60 秒等待上限，
 * 所以只点火不等待，页面靠轮询 phase 跟进度。
 */
export async function kickPrepare(force: boolean): Promise<Record<string, unknown>> {
  if (rt.preparing) return { started: false, phase: rt.phase, message: '正在准备中，稍等' };
  const info = await binaryInfo();
  const settings = await loadSettings();
  if (info.exists && !force) {
    return { started: false, skipped: true, phase: rt.phase, version: settings.resolvedVersion || null, path: BIN };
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
  return { started: true, phase: 'downloading', version: settings.version || 'latest' };
}