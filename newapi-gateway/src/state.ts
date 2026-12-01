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
  /** 模型列表缓存，避免页面轮询反复打 /v1/models */
  models: string[];
  modelsAt: number;
  /** New API 是否已完成初始化（root 用户已创建） */
  initialized: boolean;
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
  models: [],
  modelsAt: 0,
  initialized: false,
  download: null
};