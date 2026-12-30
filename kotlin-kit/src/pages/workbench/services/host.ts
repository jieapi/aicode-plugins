export type BaseHostBridge = typeof aicode;
export type ContextOptions = { contextKey: string };

export interface OpenFileOptions {
  name?: string;
  mimeType?: string;
  channel?: 'follow' | 'local' | 'remote';
}

export interface ShizukuPushItem {
  path: string;
  name?: string;
}

export interface ShizukuExecOptions {
  timeout?: number;
  push?: ShizukuPushItem[];
}

// ui.openFile 与 shizuku.exec 的 push 参数在 npm SDK 0.3.0 中尚未发布类型，这里本地声明并在运行时做能力检测
export type HostBridge = Omit<BaseHostBridge, 'ui' | 'shizuku'> & {
  ui: BaseHostBridge['ui'] & {
    openFile?: (path: string, options?: OpenFileOptions) => Promise<{ ok: boolean; install?: boolean }>;
  };
  shizuku: {
    exec: (
      command: string,
      options?: ShizukuExecOptions
    ) => Promise<Awaited<ReturnType<BaseHostBridge['shizuku']['exec']>>>;
  };
};

export type PageContext = Extract<Awaited<ReturnType<BaseHostBridge['context']>>, { contextKey: string }>;

export async function getPageContext(bridge: HostBridge): Promise<PageContext | null> {
  const context = await bridge.context();
  return 'contextKey' in context ? context : null;
}

export function toContextOptions(contextKey?: string): ContextOptions | undefined {
  return contextKey ? { contextKey } : undefined;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function errorCode(error: unknown): string {
  return (error as { code?: string } | null)?.code || '';
}

export function isStaleContextError(error: unknown): boolean {
  return errorCode(error) === 'STALE_CONTEXT';
}
