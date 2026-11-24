import {
  definePlugin,
  emit,
  hostCall,
  type PluginArgs,
  type PluginHandler
} from '@jieapi/plugin-sdk';

interface PortForwardInfo {
  id: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  url: string;
  direct: boolean;
}

type PortForwardOptions = Record<string, unknown> & {
  port: number;
  host?: string;
  localPort?: number;
};

function readPort(value: unknown, label: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label} 必须是 1-65535 的整数`);
  }
  return port;
}

function readHost(args: PluginArgs): string {
  return String(args.host ?? '').trim() || '127.0.0.1';
}

function readOptionalLocalPort(args: PluginArgs): number | undefined {
  if (args.localPort === undefined || args.localPort === null || args.localPort === '') {
    return undefined;
  }
  return readPort(args.localPort, 'localPort');
}

const expose: PluginHandler = async (args) => {
  const port = readPort(args.port, 'port');
  const params: PortForwardOptions = {
    port,
    host: readHost(args),
    localPort: readOptionalLocalPort(args)
  };

  let mapping: PortForwardInfo;
  try {
    mapping = await hostCall<PortForwardInfo>('host.ports.forward', params);
  } catch (error) {
    throw new Error(`映射 ${params.host}:${port} 失败：${errorMessage(error)}`);
  }

  emit('ports.changed', { id: mapping.id });
  const target = `${mapping.remoteHost}:${mapping.remotePort}`;
  return {
    url: mapping.url,
    localPort: mapping.localPort,
    remoteHost: mapping.remoteHost,
    remotePort: mapping.remotePort,
    direct: mapping.direct,
    hint: mapping.direct
      ? `本地容器与手机在同一网络，直接访问 ${mapping.url} 即可。`
      : `服务器 ${target} 已映射到手机 127.0.0.1:${mapping.localPort}，用这个地址打开：${mapping.url}`
  };
};

const list: PluginHandler = async () => {
  const mappings = await hostCall<PortForwardInfo[]>('host.ports.list');
  return { mappings: Array.isArray(mappings) ? mappings : [] };
};

const close: PluginHandler = async (args) => {
  const id = String(args.id ?? '').trim();
  if (!id) throw new Error('id 不能为空');
  const result = await hostCall<{ closed: boolean }>('host.ports.close', { id });
  emit('ports.changed', { id });
  return { ok: result.closed };
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

definePlugin({
  handlers: {
    'tools.expose': expose,
    'ui.list': list,
    'ui.close': close
  }
});
