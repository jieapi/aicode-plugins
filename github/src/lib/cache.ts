import type { WorkflowItem } from './gh';

/**
 * 列表缓存放在模块作用域：插件页在「列表 ↔ 详情」之间切换会卸载并重建列表组件，
 * 只有模块级状态才能跨挂载保留。
 */

export interface CachedList {
  items: unknown[];
  hasMore: boolean;
  page: number;
  reload: number;
}

const listCache = new Map<string, CachedList>();
const workflowCache = new Map<string, WorkflowItem[]>();
const lastFilters: Record<string, string> = {};
const lastWorkflows: Record<string, number> = {};

export function getListCache(key: string): CachedList | undefined {
  return listCache.get(key);
}

export function setListCache(key: string, value: CachedList): void {
  listCache.set(key, value);
}

export function getWorkflowCache(repo: string): WorkflowItem[] | undefined {
  return workflowCache.get(repo);
}

export function setWorkflowCache(repo: string, value: WorkflowItem[]): void {
  workflowCache.set(repo, value);
}

export function deleteWorkflowCache(repo: string): void {
  workflowCache.delete(repo);
}

export function getLastFilter(kind: string): string | undefined {
  return lastFilters[kind];
}

export function setLastFilter(kind: string, value: string): void {
  lastFilters[kind] = value;
}

export function getLastWorkflow(scope: string): number | undefined {
  return lastWorkflows[scope];
}

export function setLastWorkflow(scope: string, workflowId: number): void {
  lastWorkflows[scope] = workflowId;
}
