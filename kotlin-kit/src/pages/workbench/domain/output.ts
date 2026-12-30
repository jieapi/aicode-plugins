import type { ArtifactItem, BuildTypeInfo, DeviceItem, DiagnosticItem, FlavorInfo, TaskInfo, TestReport } from './types';
import { computeVariants, lowerFirst } from './modules';

const ANSI_PATTERN = /[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;

export function stripAnsi(input: string): string {
  return input.replace(ANSI_PATTERN, '');
}

export function cleanTerminalOutput(input: string): string {
  return stripAnsi(input.replace(/\r\n/g, '\n'))
    .split('\n')
    .map((line) => (line.includes('\r') ? line.slice(line.lastIndexOf('\r') + 1) : line))
    .join('\n');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
}

export function formatClock(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function safePath(value: string): string {
  const clean = value.replace(/^file:\/\//i, '').trim();
  try {
    return decodeURIComponent(clean);
  } catch {
    return clean;
  }
}

export function parseDiagnostics(output: string, workspaceRoot: string): DiagnosticItem[] {
  const items: DiagnosticItem[] = [];
  const seen = new Set<string>();
  const root = workspaceRoot.replace(/\/+$/, '');

  const push = (severity: 'error' | 'warning', rawPath: string, line: string, column: string | undefined, msg: string) => {
    const filePath = safePath(rawPath);
    const message = stripAnsi(msg || '').trim();
    if (!filePath || !line) return;
    const display = root && filePath.startsWith(`${root}/`) ? filePath.slice(root.length + 1) : filePath;
    const location = `${display}:${line}${column ? `:${column}` : ''}`;
    const key = `${severity}|${location}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ severity, filePath, location, line, column, message });
  };

  for (const raw of cleanTerminalOutput(output).split('\n')) {
    const text = raw.trim();
    if (!text) continue;
    let m = text.match(/^([ew]):\s+(.+?):(\d+):(\d+)\s*(.*)$/);
    if (m) { push(m[1] === 'e' ? 'error' : 'warning', m[2], m[3], m[4], m[5]); continue; }
    m = text.match(/^([ew]):\s+(.+?\.(?:kt|kts|java)):(\d+)\s+(.*)$/);
    if (m) { push(m[1] === 'e' ? 'error' : 'warning', m[2], m[3], undefined, m[4]); continue; }
    m = text.match(/^(.+\.(?:java|kt|kts)):(\d+)(?::(\d+))?:\s*(error|warning)\s*:\s*(.*)$/i);
    if (m) { push(m[4].toLowerCase() === 'error' ? 'error' : 'warning', m[1], m[2], m[3], m[5]); continue; }
    m = text.match(/^(.+?):(\d+):(\d+):\s*(Error|Warning|ERROR|WARNING)\s*:\s*(.*)$/);
    if (m) { push(m[4].toLowerCase() === 'error' ? 'error' : 'warning', m[1], m[2], m[3], m[5]); continue; }
    m = text.match(/^(.+?):(\d+):\s*(Error|Warning|ERROR|WARNING)\s*:\s*(.*)$/);
    if (m) push(m[3].toLowerCase() === 'error' ? 'error' : 'warning', m[1], m[2], undefined, m[4]);
  }
  return items.slice(0, 150);
}

export function parseGradleTasks(output: string): TaskInfo[] {
  const tasks: TaskInfo[] = [];
  const seen = new Set<string>();
  for (const raw of cleanTerminalOutput(output).split('\n')) {
    const match = raw.trim().match(/^([a-z][a-zA-Z0-9_-]*(?::[a-zA-Z0-9_-]+)*)\s*(?:-\s+(.+))?$/);
    if (!match || match[1].endsWith(':') || seen.has(match[1])) continue;
    seen.add(match[1]);
    tasks.push({ name: match[1], description: (match[2] || '').trim().slice(0, 200) });
    if (tasks.length >= 2000) break;
  }
  return tasks;
}

const NON_VARIANT_SUFFIXES = new Set(['AndroidTest', 'UnitTest']);

function taskVariantCandidates(tasks: string[]): string[] {
  const names: string[] = [];
  for (const full of tasks) {
    const match = (full.split(':').pop() || '').match(/^assemble([A-Z][A-Za-z0-9]*)$/);
    if (!match || NON_VARIANT_SUFFIXES.has(match[1])) continue;
    const candidate = lowerFirst(match[1]);
    if (!names.includes(candidate)) names.push(candidate);
  }
  return names;
}

export function extraBuildTypesFromTasks(tasks: string[], existing: BuildTypeInfo[], hasFlavors: boolean): string[] {
  if (hasFlavors) return [];
  const known = new Set(existing.map((item) => item.name));
  return taskVariantCandidates(tasks).filter((name) => !known.has(name)).slice(0, 30);
}

export function extraVariantsFromTasks(
  tasks: string[],
  buildTypes: BuildTypeInfo[],
  flavors: FlavorInfo[],
  dimensions: string[]
): string[] {
  const known = new Set(computeVariants(buildTypes, flavors, dimensions).map((item) => item.name));
  return taskVariantCandidates(tasks).filter((name) => !known.has(name)).slice(0, 80);
}

export function parseFindArtifacts(output: string): ArtifactItem[] {
  const byPath = new Map<string, ArtifactItem>();
  for (const line of cleanTerminalOutput(output).split('\n')) {
    const match = line.trim().match(/^([0-9.]+)\|(\d+)\|(.+\.(?:apk|aab|jar))$/i);
    if (!match) continue;
    const path = match[3].trim();
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (name.endsWith('-sources.jar') || name.endsWith('-javadoc.jar')) continue;
    const extension = name.split('.').pop()!.toLowerCase();
    byPath.set(path, {
      path,
      dir: path.slice(0, path.lastIndexOf('/')),
      name,
      extension,
      kindLabel: extension.toUpperCase(),
      size: Number(match[2]),
      mtimeMs: Math.round(Number(match[1]) * 1000)
    });
  }
  return Array.from(byPath.values()).sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function selectTestXmlPaths(paths: string[], moduleDir: string, expectedDirs: string[]): string[] {
  const base = `${moduleDir.replace(/\/+$/, '')}/build/test-results/`;
  const xml = paths.filter((path) => path.startsWith(base) && path.endsWith('.xml'));
  if (expectedDirs.length === 0) return xml;
  const expected = new Set(expectedDirs);
  return xml.filter((path) => {
    const segments = path.split('/');
    const index = segments.lastIndexOf('test-results');
    return index >= 0 && expected.has(segments[index + 1] || '');
  });
}

export function parseAdbDevices(output: string): DeviceItem[] {
  const devices: DeviceItem[] = [];
  for (const raw of cleanTerminalOutput(output).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('List of devices') || line.startsWith('*') || line.startsWith('adb:')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2 || !/^[a-zA-Z0-9_.:-]+$/.test(parts[0])) continue;
    if (!['device', 'offline', 'unauthorized', 'recovery', 'sideload', 'bootloader', 'unknown'].includes(parts[1])) continue;
    const item: DeviceItem = { serial: parts[0], state: parts[1] };
    for (const part of parts.slice(2)) {
      if (part.startsWith('model:')) item.model = part.slice(6);
      if (part.startsWith('product:')) item.product = part.slice(8);
    }
    if (!devices.some((existing) => existing.serial === item.serial)) devices.push(item);
  }
  return devices;
}

export interface AiPromptInput {
  workspaceRoot: string;
  projectRoot: string;
  modulePath: string;
  variantName: string;
  command: string;
  exitCode: number | null;
  diagnostics: DiagnosticItem[];
  testReport: TestReport | null;
  logText: string;
  logcatText?: string;
}

export function buildAiFixPrompt(input: AiPromptInput): string {
  const lines: string[] = [
    input.logcatText !== undefined
      ? '请分析下面从设备抓取的 Android 日志，定位与当前应用相关的崩溃、异常或关键告警原因。'
      : '请帮我排查并修复下面这次 Kotlin / Android Gradle 任务失败。',
    '',
    `工作区：${input.workspaceRoot}`,
    `项目根目录：${input.projectRoot}`
  ];
  if (input.modulePath) lines.push(`模块：${input.modulePath}`);
  if (input.variantName) lines.push(`构建变体：${input.variantName}`);
  if (input.command) lines.push(`执行命令：\n${input.command}`);
  if (input.exitCode !== null) lines.push(`退出码：${input.exitCode}`);

  if (input.diagnostics.length > 0) {
    lines.push('', `编译诊断（前 ${Math.min(input.diagnostics.length, 25)} 条）：`);
    for (const item of input.diagnostics.slice(0, 25)) {
      lines.push(`- [${item.severity === 'error' ? '错误' : '警告'}] ${item.location} ${item.message}`);
    }
  }
  if (input.testReport && input.testReport.failed.length > 0) {
    lines.push('', '失败的测试：');
    for (const test of input.testReport.failed.slice(0, 15)) {
      lines.push(`- ${test.name}：${test.message}${test.location ? ` (${test.location})` : ''}`);
    }
  }
  const tail = cleanTerminalOutput(input.logcatText !== undefined ? input.logcatText : input.logText).trim().slice(-8000);
  if (tail) lines.push('', '关键日志末尾：', '~~~text', tail, '~~~');

  lines.push(
    '',
    input.logcatText !== undefined
      ? '请给出具体原因与修复建议；如果需要修改当前工作区代码，请先确认相关类属于该应用再直接修改。'
      : '请先读取相关源码或 Gradle 配置定位根因，直接修改必要文件完成修复，不要只做表面绕过；修复后说明改了哪些文件，并建议最小验证命令。'
  );
  return lines.join('\n');
}
