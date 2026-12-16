import { hostCall } from '@jieapi/plugin-sdk';

export interface ProviderInfo {
  id: string;
  name?: string;
  enabled?: boolean;
  hasKey?: boolean;
  isDefault?: boolean;
  isPlugin?: boolean;
  defaultModel?: string;
  selectedModel?: string;
  modelCount?: number;
  [key: string]: unknown;
}

export interface ModelInfo {
  id: string;
  displayName?: string;
  modelType?: string;
  supportsReasoning?: boolean;
  reasoningLevels?: string[];
  reasoningDefaultLevel?: string;
  outputCostUsdPerM?: number;
  [key: string]: unknown;
}

interface SampleOptions {
  providerId: string;
  model: string;
  prompt: string;
  effort?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface SampleResult {
  text: string;
  outputTokens: number;
  stopReason?: string;
}

interface ProviderList {
  providers?: ProviderInfo[];
}

interface ModelList {
  models?: ModelInfo[];
}

interface ModelHandle {
  id: string;
}

interface HandleCreated {
  handle?: ModelHandle | string;
  handleId?: string;
}

interface StreamStarted {
  streamId?: string;
}

interface StreamEvent {
  type?: string;
  text?: string;
}

interface StreamRead {
  events?: StreamEvent[];
  cursor?: unknown;
  done?: boolean;
  status?: string;
  final?: {
    content?: string;
    stopReason?: string;
    usage?: { output?: number };
  };
  error?: { message?: string };
}

export async function listProviders(): Promise<ProviderInfo[]> {
  const result = await hostCall<ProviderList>('host.model.listProviders', {});
  return Array.isArray(result?.providers) ? result.providers : [];
}

export async function listModels(providerId: string): Promise<ModelInfo[]> {
  const result = await hostCall<ModelList>('host.model.listModels', { providerId });
  return Array.isArray(result?.models) ? result.models : [];
}

export async function sampleModel(options: SampleOptions): Promise<SampleResult> {
  const { providerId, model, prompt } = options;
  const timeoutMs = options.timeoutMs ?? 75_000;
  const params: Record<string, unknown> = { maxOutputTokens: options.maxOutputTokens ?? 4096 };
  if (options.effort) params.reasoningEffort = options.effort;

  const created = await hostCall<HandleCreated>('host.model.create', { providerId, model });
  const handle = created?.handle;
  const handleId =
    typeof handle === 'string'
      ? handle
      : typeof handle?.id === 'string'
        ? handle.id
        : created?.handleId;
  if (!handleId) throw new Error('宿主没有返回模型句柄');

  try {
    const started = await hostCall<StreamStarted>('host.model.start', {
      handleId,
      messages: [{ role: 'user', content: prompt }],
      params
    });
    const streamId = started?.streamId;
    if (!streamId) throw new Error('宿主没有返回流 ID');

    const deadline = Date.now() + timeoutMs;
    let cursor: unknown;
    let text = '';
    for (;;) {
      if (Date.now() > deadline) {
        await hostCall('host.model.cancel', { streamId }).catch(() => undefined);
        throw new Error(`采样超时（${Math.round(timeoutMs / 1000)} 秒）`);
      }
      const read = await hostCall<StreamRead>('host.model.read', {
        streamId,
        cursor,
        waitMs: 20_000
      });
      for (const event of read?.events ?? []) {
        if (event?.type === 'text' && typeof event.text === 'string') text += event.text;
      }
      cursor = read?.cursor;
      if (!read?.done) continue;
      if (read.status !== 'success') {
        throw new Error(read?.error?.message || `采样失败（${read?.status ?? 'unknown'}）`);
      }
      const final = read.final ?? {};
      return {
        text: typeof final.content === 'string' && final.content ? final.content : text,
        outputTokens: Number(final.usage?.output ?? 0),
        stopReason: typeof final.stopReason === 'string' ? final.stopReason : undefined
      };
    }
  } finally {
    await hostCall('host.model.close', { handleId }).catch(() => undefined);
  }
}