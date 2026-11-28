import type { ChildProcess } from 'node:child_process';

export type Phase =
  | 'idle'
  | 'downloading'
  | 'starting'
  | 'running'
  | 'stopped'
  | 'error';

export interface Runtime {
  child: ChildProcess | null;
  desiredRunning: boolean;
  restartAttempts: number;
  preparing: boolean;
  phase: Phase;
  lastError: string | null;
  currentApiKey: string;
  /** 模型列表缓存，避免页面轮询反复打 /v1/models */
  models: string[];
  modelsAt: number;
  /** 启动后在 stdout 里读到的 web 控制台地址（带 k 参数） */
  webUrl: string | null;
  /** 下载进度 */
  download: { received: number; total: number; speed: number } | null;
}

export const rt: Runtime = {
  child: null,
  desiredRunning: false,
  restartAttempts: 0,
  preparing: false,
  phase: 'idle',
  lastError: null,
  currentApiKey: '',
  models: [],
  modelsAt: 0,
  webUrl: null,
  download: null
};
