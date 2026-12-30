import { reactive } from 'vue';
import type { ActiveRunRecord, PlanSnapshot, RunKind } from '../domain/types';
import { cleanTerminalOutput } from '../domain/output';
import { cloneSnapshot } from './stateStore';
import { errorMessage, type HostBridge } from './host';

export type RunStatus = 'idle' | 'running' | 'finished' | 'cancelled' | 'error';
export const RUN_TITLE_PREFIX = 'Kotlin Kit ·';
const MAX_COMMAND_CHARS = 3900;

export interface TerminalRunSpec {
  label: string;
  kind: RunKind;
  shellCommand: string;
  displayCommand: string;
  projectRoot: string;
  modulePath: string;
  moduleDir: string;
  variantName: string;
  expectedTestDirs: string[];
  collectArtifacts: boolean;
  snapshot: PlanSnapshot;
  afterSuccess?: () => Promise<{ output: string; ok: boolean }>;
  meta?: Record<string, string>;
}

export interface TerminalFinishInfo {
  status: Exclude<RunStatus, 'idle' | 'running'>;
  exitCode: number | null;
  durationMs: number | null;
  rawOutput: string;
  record: ActiveRunRecord | null;
  meta: Record<string, string>;
}

export interface TerminalControllerDeps {
  bridge: HostBridge;
  fallbackSnapshot: () => PlanSnapshot;
  onPersistActive: (record: ActiveRunRecord | null) => void;
  onFinish: (info: TerminalFinishInfo) => void | Promise<void>;
  onNotice?: (message: string) => void;
}

export class TerminalController {
  readonly state = reactive({
    status: 'idle' as RunStatus,
    kind: 'custom' as RunKind,
    label: '',
    displayCommand: '',
    rawOutput: '',
    truncated: false,
    exitCode: null as number | null,
    startedAt: 0,
    elapsedMs: null as number | null
  });

  private timer: ReturnType<typeof setTimeout> | undefined;
  private clock: ReturnType<typeof setInterval> | undefined;
  private activeTabId = '';
  private offset = 0;
  private generation = 0;
  private pollingGen = 0;
  private finishedGen = 0;
  private pollFailures = 0;
  private record: ActiveRunRecord | null = null;
  private afterSuccess: TerminalRunSpec['afterSuccess'];
  private meta: Record<string, string> = {};
  private disposed = false;

  constructor(private readonly deps: TerminalControllerDeps) {}

  get cleanOutput(): string {
    return cleanTerminalOutput(this.state.rawOutput);
  }

  get running(): boolean {
    return this.state.status === 'running';
  }

  private clearPollTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private startClock(): void {
    if (this.clock !== undefined) clearInterval(this.clock);
    if (this.state.startedAt > 0) this.state.elapsedMs = Date.now() - this.state.startedAt;
    this.clock = setInterval(() => {
      if (this.running && this.state.startedAt > 0) this.state.elapsedMs = Date.now() - this.state.startedAt;
    }, 500);
  }

  private stopClock(finalElapsed?: number | null): void {
    if (this.clock !== undefined) {
      clearInterval(this.clock);
      this.clock = undefined;
    }
    if (finalElapsed !== undefined) this.state.elapsedMs = finalElapsed;
  }

  private resetRunView(): void {
    this.clearPollTimer();
    this.state.rawOutput = '';
    this.state.truncated = false;
    this.state.exitCode = null;
    this.state.elapsedMs = null;
    this.state.startedAt = Date.now();
    this.state.status = 'running';
    this.offset = 0;
    this.pollFailures = 0;
  }

  async start(spec: TerminalRunSpec): Promise<boolean> {
    if (this.disposed || this.running) return false;
    this.generation += 1;
    const gen = this.generation;
    this.resetRunView();
    this.state.kind = spec.kind;
    this.state.label = spec.label;
    this.state.displayCommand = spec.displayCommand;
    this.meta = { ...(spec.meta || {}) };
    this.afterSuccess = spec.afterSuccess;
    this.record = null;
    this.activeTabId = '';
    this.startClock();

    if (spec.shellCommand.length > MAX_COMMAND_CHARS) {
      this.state.rawOutput = '命令超过共享终端 3900 字符上限，请减少附加参数或拆分任务。\n';
      this.state.status = 'error';
      this.state.exitCode = 1;
      this.stopClock(0);
      return false;
    }

    try {
      const result = await this.deps.bridge.terminal.run(spec.shellCommand, {
        title: `${RUN_TITLE_PREFIX}${spec.label}`.slice(0, 60)
      });
      if (this.disposed || gen !== this.generation) return false;
      this.activeTabId = result.tabId;
      const record: ActiveRunRecord = {
        tabId: result.tabId,
        projectRoot: spec.projectRoot,
        modulePath: spec.modulePath,
        moduleDir: spec.moduleDir,
        variantName: spec.variantName,
        label: spec.label,
        displayCommand: spec.displayCommand,
        command: spec.shellCommand,
        kind: spec.kind,
        startedAt: this.state.startedAt,
        expectedTestDirs: [...spec.expectedTestDirs],
        collectArtifacts: spec.collectArtifacts,
        snapshot: cloneSnapshot(spec.snapshot)
      };
      this.record = record;
      this.deps.onPersistActive(record);
      void this.poll(result.tabId, gen);
      return true;
    } catch (caught) {
      if (gen !== this.generation) return false;
      this.state.status = 'error';
      this.state.exitCode = null;
      this.state.rawOutput = `启动失败：${errorMessage(caught)}\n`;
      this.stopClock(0);
      this.afterSuccess = undefined;
      this.deps.onPersistActive(null);
      this.deps.onNotice?.(`启动失败：${errorMessage(caught)}`);
      return false;
    }
  }

  private schedulePoll(tabId: string, gen: number, delayMs: number): void {
    this.clearPollTimer();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.poll(tabId, gen);
    }, delayMs);
  }

  private async poll(tabId: string, gen: number): Promise<void> {
    if (this.disposed || gen !== this.generation || this.finishedGen === gen || this.pollingGen === gen) return;
    this.pollingGen = gen;
    let nextDelay: number | null = null;

    try {
      const result = await this.deps.bridge.terminal.poll(tabId, this.offset);
      if (this.pollingGen === gen) this.pollingGen = 0;
      if (this.disposed || gen !== this.generation || this.finishedGen === gen) return;
      this.offset = result.offset;
      if (result.output) this.state.rawOutput += result.output;
      if (result.truncated) this.state.truncated = true;
      this.pollFailures = 0;

      if (result.state === 'running') {
        this.state.status = 'running';
        nextDelay = 500;
        return;
      }
      await this.completeRun(result.state, result.exitCode, gen);
    } catch (caught) {
      if (this.disposed || gen !== this.generation || this.finishedGen === gen) return;
      this.pollFailures += 1;
      if (this.activeTabId && this.pollFailures <= 4) {
        nextDelay = this.pollFailures * 800;
      } else {
        this.state.status = 'error';
        this.state.rawOutput += `\n[终端输出连接中断] ${errorMessage(caught)}\n`;
        this.stopClock(this.state.startedAt ? Date.now() - this.state.startedAt : null);
        this.deps.onNotice?.('终端连接中断，任务可能仍在后台运行，可点击重连');
      }
    } finally {
      if (this.pollingGen === gen) this.pollingGen = 0;
      if (nextDelay !== null && !this.disposed && gen === this.generation && this.finishedGen !== gen) {
        this.schedulePoll(tabId, gen, nextDelay);
      }
    }
  }

  private async completeRun(
    terminalState: 'finished' | 'cancelled',
    rawExitCode: number | undefined,
    gen: number
  ): Promise<void> {
    if (this.disposed || gen !== this.generation || this.finishedGen === gen) return;
    this.finishedGen = gen;
    this.clearPollTimer();
    this.activeTabId = '';
    const code = rawExitCode ?? (terminalState === 'cancelled' ? null : 0);
    let status: RunStatus = terminalState === 'cancelled'
      ? 'cancelled'
      : code !== null && code !== 0
        ? 'error'
        : 'finished';

    const after = this.afterSuccess;
    this.afterSuccess = undefined;
    if (status === 'finished' && after) {
      this.state.rawOutput += '\n[Kotlin Kit] 主任务完成，执行后续步骤…\n';
      try {
        const extra = await after();
        this.state.rawOutput += `${extra.output}\n`;
        if (!extra.ok) status = 'error';
      } catch (caught) {
        this.state.rawOutput += `后续步骤失败：${errorMessage(caught)}\n`;
        status = 'error';
      }
    }

    if (this.disposed || gen !== this.generation) return;
    this.state.exitCode = code;
    this.state.status = status;
    const duration = this.state.startedAt ? Date.now() - this.state.startedAt : this.state.elapsedMs;
    this.stopClock(duration);
    this.state.startedAt = 0;

    const record = this.record;
    this.record = null;
    this.deps.onPersistActive(null);
    try {
      await this.deps.onFinish({
        status,
        exitCode: code,
        durationMs: duration,
        rawOutput: this.state.rawOutput,
        record,
        meta: { ...this.meta }
      });
    } catch (caught) {
      void this.deps.bridge.log.write('warn', `post-run callback failed: ${errorMessage(caught)}`).catch(() => undefined);
    }
  }

  async stop(): Promise<void> {
    if (!this.running || !this.activeTabId) return;
    try {
      await this.deps.bridge.terminal.stop(this.activeTabId);
    } catch (caught) {
      this.deps.onNotice?.(`停止失败：${errorMessage(caught)}`);
    }
  }

  async write(text: string): Promise<boolean> {
    if (!this.running || !this.activeTabId || !text.trim()) return false;
    try {
      await this.deps.bridge.terminal.write(this.activeTabId, text);
      return true;
    } catch (caught) {
      this.deps.onNotice?.(`发送输入失败：${errorMessage(caught)}`);
      return false;
    }
  }

  async restore(saved?: ActiveRunRecord | null): Promise<boolean> {
    try {
      const tabs = await this.deps.bridge.terminal.list();
      const runningTabs = tabs.filter((tab) => tab.state === 'running');
      const matched = saved ? runningTabs.find((tab) => tab.tabId === saved.tabId) : undefined;
      const fallback = runningTabs.find((tab) => tab.title.startsWith(RUN_TITLE_PREFIX));
      const chosen = matched || fallback;
      if (!chosen) {
        if (this.running) {
          this.state.status = 'idle';
          this.stopClock(this.state.elapsedMs);
          this.state.startedAt = 0;
          this.activeTabId = '';
        }
        if (saved) this.deps.onPersistActive(null);
        return false;
      }

      this.generation += 1;
      const gen = this.generation;
      this.clearPollTimer();
      this.activeTabId = chosen.tabId;
      this.offset = 0;
      this.pollingGen = 0;
      this.pollFailures = 0;
      this.afterSuccess = undefined;
      this.meta = {};
      this.state.rawOutput = '';
      this.state.truncated = false;
      this.state.exitCode = null;
      const restoredRecord = matched && saved ? saved : undefined;
      this.state.status = 'running';
      this.state.kind = restoredRecord ? restoredRecord.kind : 'custom';
      this.state.label = restoredRecord
        ? restoredRecord.label
        : chosen.title.slice(RUN_TITLE_PREFIX.length) || chosen.title;
      this.state.displayCommand = restoredRecord
        ? restoredRecord.displayCommand || chosen.title
        : chosen.command;
      this.state.startedAt = restoredRecord ? restoredRecord.startedAt : Date.now();

      this.record = restoredRecord || {
        tabId: chosen.tabId,
        projectRoot: '',
        modulePath: '',
        moduleDir: '',
        variantName: '',
        label: this.state.label,
        displayCommand: chosen.command,
        command: chosen.command,
        kind: 'custom',
        startedAt: this.state.startedAt,
        expectedTestDirs: [],
        collectArtifacts: false,
        snapshot: this.deps.fallbackSnapshot()
      };
      this.startClock();
      void this.poll(chosen.tabId, gen);
      return true;
    } catch {
      return false;
    }
  }

  resumePolling(): void {
    if (!this.running || !this.activeTabId || this.timer !== undefined || this.pollingGen === this.generation) return;
    this.schedulePoll(this.activeTabId, this.generation, 0);
  }

  clear(): void {
    if (this.running) return;
    this.generation += 1;
    this.clearPollTimer();
    this.stopClock(null);
    this.activeTabId = '';
    this.record = null;
    this.afterSuccess = undefined;
    this.state.status = 'idle';
    this.state.kind = 'custom';
    this.state.label = '';
    this.state.displayCommand = '';
    this.state.rawOutput = '';
    this.state.truncated = false;
    this.state.exitCode = null;
    this.state.elapsedMs = null;
  }

  clearLog(): void {
    if (this.running) return;
    this.state.rawOutput = '';
    this.state.truncated = false;
  }

  detach(): void {
    this.generation += 1;
    this.clearPollTimer();
    this.stopClock(null);
    this.activeTabId = '';
    this.record = null;
    this.afterSuccess = undefined;
    this.state.status = 'idle';
    this.state.kind = 'custom';
    this.state.label = '';
    this.state.displayCommand = '';
    this.state.rawOutput = '';
    this.state.truncated = false;
    this.state.exitCode = null;
    this.state.elapsedMs = null;
    this.state.startedAt = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.clearPollTimer();
    this.stopClock();
  }
}
