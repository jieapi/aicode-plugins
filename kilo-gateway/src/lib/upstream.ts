import https from 'node:https';
import zlib from 'node:zlib';

import { UPSTREAM_HOST, UPSTREAM_PREFIX } from './env';

export interface UpstreamModel {
  id: string;
  context_length?: number;
  isFree?: boolean;
}

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

function decodeBody(res: NodeJS.ReadableStream & { headers?: Record<string, string | string[] | undefined> }): NodeJS.ReadableStream {
  const encoding = String(res.headers?.['content-encoding'] ?? '').toLowerCase();
  if (encoding === 'gzip') return res.pipe(zlib.createGunzip());
  if (encoding === 'deflate') return res.pipe(zlib.createInflate());
  if (encoding === 'br') return res.pipe(zlib.createBrotliDecompress());
  return res;
}

function requestModels(token: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, value?: unknown): void => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };

    const req = https.request(
      {
        hostname: UPSTREAM_HOST,
        port: 443,
        path: `${UPSTREAM_PREFIX}/models`,
        method: 'GET',
        headers: {
          accept: 'application/json',
          'accept-encoding': 'gzip, br',
          'user-agent': 'AiCode-Kilo-Gateway/0.1.0',
          ...(token ? { authorization: `Bearer ${token}` } : {})
        }
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const stream = decodeBody(res);
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('上游模型列表过大'));
            return;
          }
          chunks.push(chunk);
        });
        stream.on('error', (error) => finish(error instanceof Error ? error : new Error(String(error))));
        stream.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if (status < 200 || status >= 300) {
            finish(new Error(`上游返回 HTTP ${status}：${body.slice(0, 300)}`));
            return;
          }
          try {
            finish(null, JSON.parse(body));
          } catch {
            finish(new Error('上游模型列表不是合法 JSON'));
          }
        });
      }
    );

    req.setTimeout(90_000, () => req.destroy(new Error('上游模型列表请求超时')));
    req.on('error', (error) => finish(error instanceof Error ? error : new Error(String(error))));
    req.end();
  });
}

/** 免费模型：官方以 `isFree` 标记或模型 ID 以 `:free` 结尾。 */
export function isFreeModel(model: unknown): model is UpstreamModel {
  if (!model || typeof model !== 'object') return false;
  const item = model as UpstreamModel;
  if (typeof item.id !== 'string' || item.id.length === 0) return false;
  if (item.isFree === true) return true;
  return /:free$/i.test(item.id);
}

export async function fetchFreeModels(token: string): Promise<UpstreamModel[]> {
  const payload = (await requestModels(token)) as { data?: unknown };
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const seen = new Set<string>();
  const models: UpstreamModel[] = [];
  for (const item of data) {
    if (!isFreeModel(item)) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    models.push(item);
  }
  return models;
}