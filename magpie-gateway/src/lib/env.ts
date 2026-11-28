import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export const HOME = os.homedir();

/**
 * 运行期数据全部落在插件自己的数据目录（data://，宿主注入 AICODE_DATA_DIR），
 * 卸载时宿主连目录一起删，插件不需要写任何清理逻辑。
 */
export const ROOT =
  process.env.AICODE_DATA_DIR ||
  path.join(HOME, '.aicode', 'plugins', 'data', 'jieapi.magpie-gateway');

export const BIN_DIR = path.join(ROOT, 'bin');
export const ARCH = process.arch === 'x64' ? 'amd64' : process.arch === 'arm64' ? 'arm64' : process.arch;
export const BIN = path.join(BIN_DIR, 'magpie-cli-linux-' + ARCH);
export const TMP_DIR = path.join(ROOT, 'tmp');
export const SETTINGS_FILE = path.join(ROOT, 'settings.json');
export const LOG_FILE = path.join(ROOT, 'magpie.log');

/** magpie 本身用 XDG 目录；指到插件数据目录，不碰容器里手动装的 magpie。 */
export const MAGPIE_CONFIG_DIR = path.join(ROOT, 'home', 'config');
export const MAGPIE_STATE_DIR = path.join(ROOT, 'home', 'state');

/** 与清单 contributes.providers[].baseUrl 保持一致，不可运行期变更。 */
export const PORT = 3425;
export const WEB_PORT = 3430;
export const PROVIDER_ID = 'magpie';
export const RELEASES_API = 'https://api.github.com/repos/yetone/magpie-releases/releases/latest';
export const RELEASE_BASE = 'https://github.com/yetone/magpie-releases/releases/download';

export function log(message: string): void {
  process.stderr.write('[magpie-gateway] ' + message + '\n');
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
