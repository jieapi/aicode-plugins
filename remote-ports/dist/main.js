'use strict';

const readline = require('readline');

const hostPending = new Map();
let hostSeq = 0;

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function log(message) {
  console.error(`[remote-ports] ${message}`);
}

function emit(name, payload) {
  send({ jsonrpc: '2.0', method: 'plugin.event', params: { name, payload } });
}

function hostCall(method, params) {
  const id = 'host-' + (++hostSeq);
  return new Promise((resolve, reject) => {
    hostPending.set(String(id), { resolve, reject });
    send({ jsonrpc: '2.0', id, method, params: params || {} });
  });
}

function readPort(value, label) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label} 必须是 1-65535 的整数`);
  }
  return port;
}

const handlers = {
  'tools.expose': async (args) => {
    const port = readPort(args.port, 'port');
    const params = { port, host: String(args.host || '').trim() || '127.0.0.1' };
    if (args.localPort !== undefined && args.localPort !== null && args.localPort !== '') {
      params.localPort = readPort(args.localPort, 'localPort');
    }
    let mapping;
    try {
      mapping = await hostCall('host.ports.forward', params);
    } catch (error) {
      throw new Error(`映射 ${params.host}:${port} 失败：${error.message || error}`);
    }
    emit('ports.changed', { id: mapping.id });
    const target = `${mapping.remoteHost}:${mapping.remotePort}`;
    return {
      url: mapping.url,
      localPort: mapping.localPort,
      remoteHost: mapping.remoteHost,
      remotePort: mapping.remotePort,
      direct: mapping.direct === true,
      hint: mapping.direct === true
        ? `本地容器与手机在同一网络，直接访问 ${mapping.url} 即可。`
        : `服务器 ${target} 已映射到手机 127.0.0.1:${mapping.localPort}，用这个地址打开：${mapping.url}`
    };
  },

  'ui.list': async () => {
    const mappings = await hostCall('host.ports.list');
    return { mappings: Array.isArray(mappings) ? mappings : [] };
  },

  'ui.close': async (args) => {
    const id = String(args.id || '').trim();
    if (!id) throw new Error('id 不能为空');
    const result = await hostCall('host.ports.close', { id });
    emit('ports.changed', { id });
    return { ok: !!(result && result.closed) };
  }
};

function handleHostRequest(id, method, params) {
  if (method !== 'tool.invoke' && method !== 'hook.invoke' && method !== 'ui.invoke') {
    send({ jsonrpc: '2.0', id, error: { code: 'METHOD_UNKNOWN', message: method } });
    return;
  }
  const handler = handlers[params.handler];
  if (typeof handler !== 'function') {
    send({ jsonrpc: '2.0', id, error: { code: 'HANDLER_NOT_FOUND', message: params.handler } });
    return;
  }
  Promise.resolve()
    .then(() => handler(params.args || {}))
    .then((result) => send({ jsonrpc: '2.0', id, result: result === undefined ? null : result }))
    .catch((error) => send({
      jsonrpc: '2.0',
      id,
      error: { code: 'PLUGIN_ERROR', message: String((error && error.message) || error) }
    }));
}

function handleHostResponse(id, message) {
  const pending = hostPending.get(String(id));
  if (!pending) return;
  hostPending.delete(String(id));
  if (message.error) pending.reject(new Error(message.error.message || 'host error'));
  else pending.resolve(message.result === undefined ? null : message.result);
}

process.on('unhandledRejection', (error) => {
  log(`unhandled rejection: ${error && error.message ? error.message : error}`);
});

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch (e) {
    return;
  }
  if (message.method && message.id !== undefined) {
    handleHostRequest(message.id, message.method, message.params || {});
  } else if (message.method) {
    return;
  } else if (message.id !== undefined) {
    handleHostResponse(message.id, message);
  }
});
