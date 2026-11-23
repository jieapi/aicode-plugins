import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export const HOME = os.homedir();

/**
 * 运行期数据全部落在插件自己的数据目录（data://，宿主注入 AICODE_DATA_DIR），
 * 卸载时宿主连目录一起删，插件不需要写任何清理逻辑。
 */
export const ROOT =
  process.env.AICODE_DATA_DIR || path.join(HOME, '.aicode', 'plugins', 'data', 'jieapi.cpa-gateway');

export const BIN_DIR = path.join(ROOT, 'bin');
export const BIN = path.join(BIN_DIR, 'cli-proxy-api');
export const CFG = path.join(ROOT, 'config.yaml');
export const STATE_DIR = path.join(ROOT, 'state');
export const SETTINGS_FILE = path.join(ROOT, 'settings.json');
export const LOG_FILE = path.join(ROOT, 'cpa.log');
export const AUTH_DIR = path.join(ROOT, 'auth');

/** 与清单 contributes.providers[].baseUrl 保持一致，不可运行期变更。 */
export const PORT = 18913;
export const PROVIDER_ID = 'cpa';
export const RELEASES_API =
  'https://api.github.com/repos/router-for-me/CLIProxyAPI/releases/latest';

export function log(message: string): void {
  process.stderr.write('[cpa-gateway] ' + message + '\n');
}

/** 写进服务日志文件，页面底部那块看的就是它。 */
export function appendLog(line: string): void {
  try {
    fs.appendFileSync(LOG_FILE, line.endsWith('\n') ? line : line + '\n');
  } catch {
    /* ignore */
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return bytes + ' B';
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
