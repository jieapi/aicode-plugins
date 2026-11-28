/** 列表与详情共用的展示层格式化：时间、状态文案与语义色标签。 */

export type Tone = 'success' | 'error' | 'warning' | 'primary' | 'purple' | 'muted';

export function relativeTime(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const diff = Date.now() - time;
  if (diff < 60_000) return '刚刚';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function shortDate(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const date = new Date(time);
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDuration(startIso: string, endIso: string): string {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '';
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export interface StateStyle {
  label: string;
  tone: Tone;
}

export function prState(pr: { state: string; isDraft?: boolean }): StateStyle {
  if (pr.isDraft) return { label: '草稿', tone: 'muted' };
  if (pr.state === 'MERGED') return { label: '已合并', tone: 'purple' };
  if (pr.state === 'CLOSED') return { label: '已关闭', tone: 'error' };
  return { label: '待合并', tone: 'success' };
}

export function issueState(issue: { state: string; stateReason?: string | null }): StateStyle {
  if (issue.state !== 'CLOSED') return { label: '开放中', tone: 'success' };
  const reason = (issue.stateReason ?? '').toUpperCase();
  if (reason === 'NOT_PLANNED') return { label: '无计划', tone: 'muted' };
  return { label: '已完成', tone: 'purple' };
}

export function runState(run: { status: string; conclusion?: string }): StateStyle {
  if (run.status !== 'completed') {
    return run.status === 'queued' || run.status === 'waiting'
      ? { label: '排队中', tone: 'muted' }
      : { label: '运行中', tone: 'warning' };
  }
  switch (run.conclusion) {
    case 'success':
      return { label: '成功', tone: 'success' };
    case 'failure':
      return { label: '失败', tone: 'error' };
    case 'cancelled':
      return { label: '已取消', tone: 'muted' };
    case 'skipped':
      return { label: '已跳过', tone: 'muted' };
    case 'timed_out':
      return { label: '超时', tone: 'error' };
    case 'action_required':
      return { label: '需要处理', tone: 'warning' };
    default:
      return { label: run.conclusion || '未知', tone: 'muted' };
  }
}

export function checkState(check: {
  __typename?: string;
  status?: string;
  state?: string;
  conclusion?: string;
}): StateStyle {
  const value = (check.conclusion || check.state || check.status || '').toUpperCase();
  if (value === 'SUCCESS' || value === 'PASS' || value === 'COMPLETED') {
    return value === 'COMPLETED' ? { label: '完成', tone: 'success' } : { label: '通过', tone: 'success' };
  }
  if (value === 'FAILURE' || value === 'FAIL' || value === 'ERROR' || value === 'TIMED_OUT') {
    return { label: '失败', tone: 'error' };
  }
  if (value === 'PENDING' || value === 'IN_PROGRESS' || value === 'QUEUED' || value === 'WAITING') {
    return { label: '进行中', tone: 'warning' };
  }
  if (value === 'NEUTRAL' || value === 'SKIPPED' || value === 'CANCELLED') {
    return { label: '跳过', tone: 'muted' };
  }
  return { label: value ? value.toLowerCase() : '未知', tone: 'muted' };
}

export function checkName(check: { name?: string; context?: string; workflowName?: string }): string {
  return check.name || check.context || check.workflowName || '检查项';
}

export function eventLabel(event: string): string {
  const map: Record<string, string> = {
    push: '推送',
    pull_request: 'Pull request',
    workflow_dispatch: '手动触发',
    schedule: '定时',
    release: '发布',
    issues: 'Issue'
  };
  return map[event] || event || '未知事件';
}

export function reviewLabel(state: string): string {
  const map: Record<string, string> = {
    APPROVED: '已批准',
    CHANGES_REQUESTED: '请求改动',
    COMMENTED: '已评论',
    DISMISSED: '已忽略',
    PENDING: '待处理'
  };
  return map[state] || state;
}

export function reviewTone(state: string): Tone {
  if (state === 'APPROVED') return 'success';
  if (state === 'CHANGES_REQUESTED') return 'error';
  return 'muted';
}

export function initial(name: string): string {
  const value = (name || '').trim();
  return value ? value.slice(0, 1).toUpperCase() : '?';
}

export function compareVersion(a: string, b: string): number {
  const left = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}
