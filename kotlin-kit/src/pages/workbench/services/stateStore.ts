import { reactive } from 'vue';
import type {
  ActionId,
  GradleRunOptions,
  PersistedState,
  PlanSnapshot,
  ProjectSelection,
  RunKind
} from '../domain/types';
import { DEFAULT_RUN_OPTIONS } from '../domain/planner';
import { type HostBridge } from './host';

const STATE_PATH = 'data://kotlin-kit-state.json';
const ACTIONS: ActionId[] = ['build', 'install', 'install-run', 'bundle', 'run', 'test', 'lint', 'package', 'clean', 'custom'];

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function cloneSnapshot(snapshot: PlanSnapshot): PlanSnapshot {
  return {
    ...snapshot,
    options: { ...snapshot.options },
    flavorsByDimension: { ...snapshot.flavorsByDimension }
  };
}

export function normalizeOptions(value: unknown): GradleRunOptions {
  const raw = record(value);
  const options = { ...DEFAULT_RUN_OPTIONS };
  const keys = ['cleanFirst', 'offline', 'noDaemon', 'stacktrace', 'info', 'rerunTasks', 'refreshDependencies'] as const;
  for (const key of keys) if (typeof raw[key] === 'boolean') options[key] = raw[key] as boolean;
  if (typeof raw.testFilter === 'string') options.testFilter = raw.testFilter.slice(0, 200);
  if (typeof raw.programArgs === 'string') options.programArgs = raw.programArgs.slice(0, 500);
  options.installMethod = raw.installMethod === 'gradle' || raw.installMethod === 'shizuku' ? raw.installMethod : 'system';
  return options;
}

export function normalizeFlavorMap(value: unknown): Record<string, string> {
  const raw = record(value);
  const result: Record<string, string> = {};
  for (const key of Object.keys(raw)) {
    if (key.length < 64 && typeof raw[key] === 'string') result[key] = String(raw[key]).slice(0, 64);
  }
  return result;
}

export function normalizeSnapshot(value: unknown): PlanSnapshot {
  const raw = record(value);
  return {
    action: ACTIONS.includes(raw.action as ActionId) ? (raw.action as ActionId) : 'build',
    customTasks: typeof raw.customTasks === 'string' ? raw.customTasks.slice(0, 1000) : '',
    extraArgs: typeof raw.extraArgs === 'string' ? raw.extraArgs.slice(0, 1000) : '',
    options: normalizeOptions(raw.options),
    buildType: typeof raw.buildType === 'string' ? raw.buildType.slice(0, 64) : '',
    flavorsByDimension: normalizeFlavorMap(raw.flavorsByDimension),
    customVariant: typeof raw.customVariant === 'string' ? raw.customVariant.slice(0, 64) : ''
  };
}

function normalizeSelection(value: unknown): ProjectSelection | null {
  const raw = record(value);
  if (typeof raw.projectRoot !== 'string' || !raw.projectRoot) return null;
  const snapshot = normalizeSnapshot(raw);
  return { projectRoot: raw.projectRoot, modulePath: typeof raw.modulePath === 'string' ? raw.modulePath : '', ...snapshot };
}

export function emptyPersistedState(): PersistedState {
  return { version: 1, selections: {}, presets: [], history: [], deviceTargets: {}, activeRun: null };
}

export function normalizePersistedState(value: unknown): PersistedState {
  const raw = record(value);
  const state = emptyPersistedState();

  const selections = record(raw.selections);
  for (const key of Object.keys(selections).slice(0, 60)) {
    const selection = normalizeSelection(selections[key]);
    if (selection) state.selections[key] = selection;
  }

  if (Array.isArray(raw.presets)) {
    for (const entry of raw.presets.slice(0, 60)) {
      const item = record(entry);
      if (typeof item.id !== 'string' || typeof item.projectRoot !== 'string' || typeof item.name !== 'string') continue;
      state.presets.push({
        id: item.id,
        projectRoot: item.projectRoot,
        modulePath: typeof item.modulePath === 'string' ? item.modulePath : ':',
        name: item.name.slice(0, 40),
        variantLabel: typeof item.variantLabel === 'string' ? item.variantLabel : '',
        snapshot: normalizeSnapshot(item.snapshot),
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now()
      });
    }
  }

  if (Array.isArray(raw.history)) {
    for (const entry of raw.history.slice(0, 20)) {
      const item = record(entry);
      if (typeof item.id !== 'string' || typeof item.projectRoot !== 'string') continue;
      state.history.push({
        id: item.id,
        projectRoot: item.projectRoot,
        modulePath: typeof item.modulePath === 'string' ? item.modulePath : ':',
        label: typeof item.label === 'string' ? item.label : '历史任务',
        command: typeof item.command === 'string' ? item.command : '',
        status: item.status === 'error' || item.status === 'cancelled' ? item.status : 'finished',
        exitCode: typeof item.exitCode === 'number' ? item.exitCode : null,
        durationMs: typeof item.durationMs === 'number' ? item.durationMs : null,
        finishedAt: typeof item.finishedAt === 'number' ? item.finishedAt : Date.now(),
        summary: typeof item.summary === 'string' ? item.summary.slice(0, 100) : '',
        snapshot: normalizeSnapshot(item.snapshot)
      });
    }
  }

  const targets = record(raw.deviceTargets);
  for (const key of Object.keys(targets).slice(0, 40)) {
    if (typeof targets[key] === 'string') state.deviceTargets[key] = String(targets[key]).slice(0, 80);
  }

  if (raw.activeRun && typeof raw.activeRun === 'object') {
    const item = record(raw.activeRun);
    if (typeof item.tabId === 'string' && item.tabId && typeof item.projectRoot === 'string') {
      state.activeRun = {
        tabId: item.tabId,
        projectRoot: item.projectRoot,
        modulePath: typeof item.modulePath === 'string' ? item.modulePath : ':',
        moduleDir: typeof item.moduleDir === 'string' ? item.moduleDir : '',
        variantName: typeof item.variantName === 'string' ? item.variantName : '',
        label: typeof item.label === 'string' ? item.label : '后台任务',
        displayCommand: typeof item.displayCommand === 'string' ? item.displayCommand : '',
        command: typeof item.command === 'string' ? item.command : '',
        kind: (typeof item.kind === 'string' ? item.kind : 'custom') as RunKind,
        startedAt: typeof item.startedAt === 'number' ? item.startedAt : Date.now(),
        expectedTestDirs: Array.isArray(item.expectedTestDirs)
          ? item.expectedTestDirs.filter((v): v is string => typeof v === 'string')
          : [],
        collectArtifacts: item.collectArtifacts !== false,
        snapshot: normalizeSnapshot(item.snapshot)
      };
    }
  }
  return state;
}

export function createStatePersistence(bridge: HostBridge, getContextKey: () => string) {
  const state = reactive<PersistedState>(emptyPersistedState());
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function flush(): Promise<void> {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    const key = getContextKey();
    try {
      await bridge.fs.write(STATE_PATH, JSON.stringify(state), key ? { contextKey: key } : undefined);
    } catch {
      // 隐藏或切换上下文时放弃本次写入，下次变更会再次调度
    }
  }

  function schedule(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, 1200);
  }

  async function load(): Promise<void> {
    try {
      const key = getContextKey();
      const result = await bridge.fs.read(STATE_PATH, key ? { contextKey: key } : undefined);
      const loaded = normalizePersistedState(JSON.parse(result.content));
      state.selections = loaded.selections;
      state.presets = loaded.presets;
      state.history = loaded.history;
      state.deviceTargets = loaded.deviceTargets;
      state.activeRun = loaded.activeRun;
    } catch {
      // 首次启动无状态文件
    }
  }

  function dispose(): void {
    void flush();
  }

  return { state, load, schedule, flush, dispose };
}

export type StatePersistence = ReturnType<typeof createStatePersistence>;
