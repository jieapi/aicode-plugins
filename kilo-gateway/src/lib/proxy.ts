import http from 'node:http';
import https from 'node:https';

import { BASE_URL, PORT, UPSTREAM_HOST, UPSTREAM_PREFIX, errorText, log } from './env';
import { rt } from '../state';

let server: http.Server | null = null;

/** 逐跳头不能原样转发，否则本地与上游的连接语义会被破坏。 */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
]);

function replyJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text)
  });
  res.end(text);
}

function forward(req: http.IncomingMessage, res: http.ServerResponse, getToken: () => string): void {
  const rawUrl = req.url || '';
  if (rawUrl !== '/v1' && !rawUrl.startsWith('/v1/') && !rawUrl.startsWith('/v1?')) {
    replyJson(res, 404, { error: { message: 'not found', type: 'invalid_request_error' } });
    return;
  }
  if (rawUrl.includes('..') || rawUrl.includes('\\')) {
    replyJson(res, 400, { error: { message: 'invalid path', type: 'invalid_request_error' } });
    return;
  }

  const headers: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    const lower = name.toLowerCase();
    // 宿主注入的是占位 Key，必须去掉；鉴权由代理按用户配置决定。
    if (lower === 'host' || lower === 'authorization' || lower === 'x-aicode-session-id') continue;
    if (HOP_BY_HOP.has(lower)) continue;
    headers[lower] = value;
  }
  const token = getToken().trim();
  if (token) headers.authorization = `Bearer ${token}`;
  if (!headers['user-agent']) headers['user-agent'] = 'AiCode-Kilo-Gateway/0.1.0';

  const upstream = https.request(
    {
      hostname: UPSTREAM_HOST,
      port: 443,
      path: UPSTREAM_PREFIX + rawUrl.slice(3),
      method: req.method,
      headers
    },
    (upstreamRes) => {
      const responseHeaders: http.OutgoingHttpHeaders = {};
      for (const [name, value] of Object.entries(upstreamRes.headers)) {
        if (value === undefined) continue;
        if (HOP_BY_HOP.has(name.toLowerCase())) continue;
        responseHeaders[name] = value;
      }
      res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);
      upstreamRes.pipe(res);
      upstreamRes.on('error', () => res.destroy());
    }
  );

  upstream.setTimeout(300_000, () => upstream.destroy(new Error('Kilo 上游响应超时')));
  upstream.on('error', (error) => {
    const message = 'Kilo 上游请求失败：' + errorText(error);
    log(message);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    replyJson(res, 502, { error: { message, type: 'upstream_error' } });
  });

  // 客户端取消（例如停止生成）时一并中断上游，避免继续消耗额度。
  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });

  req.on('error', () => upstream.destroy());
  req.pipe(upstream);
}

export function startProxy(getToken: () => string): Promise<void> {
  if (server) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const next = http.createServer((req, res) => forward(req, res, getToken));
    let listening = false;
    next.on('error', (error) => {
      const message = errorText(error);
      rt.proxyError = message;
      rt.proxyRunning = false;
      log('代理错误：' + message);
      if (!listening) reject(new Error(message));
    });
    next.listen(PORT, '127.0.0.1', () => {
      listening = true;
      server = next;
      rt.proxyRunning = true;
      rt.proxyError = null;
      log(`代理已监听 ${BASE_URL}`);
      resolve();
    });
  });
}

export function stopProxy(): void {
  const current = server;
  server = null;
  rt.proxyRunning = false;
  if (current) {
    try {
      current.close();
    } catch {
      /* ignore */
    }
  }
}