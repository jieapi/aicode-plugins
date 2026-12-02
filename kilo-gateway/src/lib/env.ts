import os from 'node:os';
import path from 'node:path';

export const HOME = os.homedir();

/** 运行期数据全部落在插件自己的数据目录（宿主注入 AICODE_DATA_DIR）。 */
export const ROOT =
  process.env.AICODE_DATA_DIR ||
  path.join(HOME, '.aicode', 'plugins', 'data', 'jieapi.kilo-gateway');

export const SETTINGS_FILE = path.join(ROOT, 'settings.json');

/** 与清单 contributes.providers[].baseUrl 保持一致，不可运行期变更。 */
export const PORT = 3987;
export const BASE_URL = `http://127.0.0.1:${PORT}/v1`;
export const PROVIDER_ID = 'kilo';

export const UPSTREAM_HOST = 'ai-gateway.kilo.ai';
export const UPSTREAM_PREFIX = '/api/v1';

/** 插件启动时检查一次：成功扫描后 24 小时内不重复扫描。 */
export const SCAN_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** 扫描失败后 1 小时内不重复扫描，避免每次启动都打上游。 */
export const SCAN_RETRY_MS = 60 * 60 * 1000;

export function log(message: string): void {
  process.stderr.write('[kilo-gateway] ' + message + '\n');
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}