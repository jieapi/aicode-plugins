import { hostCall } from '@jieapi/plugin-sdk';

import { errorText, log } from './env';

const SECRET_KEY = 'kiloApiKey';
const MAX_KEY_BYTES = 16 * 1024;

/** Kilo API Key 存在宿主加密存储里；空串表示匿名访问免费模型。 */
export async function loadApiKey(): Promise<string> {
  try {
    const result = await hostCall<{ value?: string }>('host.secrets.get', { key: SECRET_KEY });
    return typeof result?.value === 'string' ? result.value : '';
  } catch (error) {
    log('读取 Kilo API Key 失败：' + errorText(error));
    return '';
  }
}

export async function saveApiKey(value: string): Promise<void> {
  const key = value.trim();
  if (key.length > MAX_KEY_BYTES) throw new Error('API Key 过长');
  try {
    if (key) {
      await hostCall('host.secrets.set', { key: SECRET_KEY, value: key });
    } else {
      await hostCall('host.secrets.delete', { key: SECRET_KEY });
    }
  } catch (error) {
    throw new Error('保存 API Key 失败：' + errorText(error));
  }
}