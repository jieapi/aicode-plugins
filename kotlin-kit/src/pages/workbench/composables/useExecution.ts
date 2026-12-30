import { computed } from 'vue';
import { buildEnvironmentExports, buildGradleShellCommand, shellQuote } from '../domain/planner';
import { buildAiFixPrompt, parseGradleTasks } from '../domain/output';
import { TerminalController, type TerminalFinishInfo } from '../services/terminalController';
import { deliverPromptToChat } from '../services/chatDraft';
import type { HostBridge, PageContext } from '../services/host';
import { cloneSnapshot, type StatePersistence } from '../services/stateStore';
import type { ExecutionPlan } from '../domain/types';
import type { Feedback } from './useFeedback';
import type { ProjectsState } from './useProjects';
import type { EnvironmentState } from './useEnvironment';
import { taskCatalogKey, type BuildConfig } from './useBuildConfig';
import type { OutputsState } from './useOutputs';
import type { DevicesState } from './useDevices';

export interface ExecutionDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  persistence: StatePersistence;
  projects: ProjectsState;
  envState: EnvironmentState;
  config: BuildConfig;
  outputs: OutputsState;
  devices: DevicesState;
  feedback: Feedback;
  goToProjectTab: () => void;
  runPostBuildInstall: (plan: ExecutionPlan) => Promise<{ output: string; ok: boolean }>;
  launchInstalledApp: (pkg: string) => Promise<{ output: string; ok: boolean }>;
}

export function useExecution(deps: ExecutionDeps) {
  const {
    bridge, getContext, persistence, projects, envState, config,
    outputs, devices, feedback, goToProjectTab, runPostBuildInstall, launchInstalledApp
  } = deps;

  const controller = new TerminalController({
    bridge,
    fallbackSnapshot: () => config.makeSnapshot(),
    onPersistActive: (record) => {
      persistence.state.activeRun = record;
      persistence.schedule();
    },
    onFinish: handleFinish,
    onNotice: (message) => feedback.toast(message)
  });

  const running = computed(() => controller.running);
  const taskSyncing = computed(() => controller.running && controller.state.kind === 'sync');

  async function handleFinish(info: TerminalFinishInfo): Promise<void> {
    const ctx = getContext();
    if (info.record?.kind === 'sync') {
      const key = info.meta.syncKey;
      if (info.status === 'finished' && key) {
        const tasks = parseGradleTasks(info.rawOutput);
        config.setSyncedTasks(key, tasks);
        feedback.toast(`已同步 ${tasks.length} 个 Gradle 任务`);
      } else {
        feedback.toast('Gradle 任务同步失败，请查看日志');
      }
      return;
    }

    outputs.setDiagnosticsFromLog(info.rawOutput, ctx?.workspace || '');
    const errorCount = outputs.diagnostics.value.filter((item) => item.severity === 'error').length;

    if (info.record && info.status !== 'cancelled') {
      persistence.state.history.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        projectRoot: info.record.projectRoot,
        modulePath: info.record.modulePath,
        label: info.record.label,
        command: info.record.displayCommand || info.record.command,
        status: info.status,
        exitCode: info.exitCode,
        durationMs: info.durationMs,
        finishedAt: Date.now(),
        summary: errorCount > 0 ? `${errorCount} 个编译错误` : '',
        snapshot: cloneSnapshot(info.record.snapshot)
      });
      persistence.state.history = persistence.state.history.slice(0, 20);
      persistence.schedule();
    }

    if (!info.record || projects.selectedRoot.value !== info.record.projectRoot) return;
    const jobs: Promise<unknown>[] = [outputs.refreshArtifacts(true)];
    if (info.record.expectedTestDirs.length > 0 && info.record.moduleDir) {
      jobs.push(outputs.loadTests(info.record.moduleDir, info.record.expectedTestDirs));
    }
    await Promise.allSettled(jobs);
  }

  function gradleShell(rootPath: string, argsText: string): string {
    const exportsText = buildEnvironmentExports(envState.env.value);
    const runner = config.runner.value;
    const binary = runner.kind === 'wrapper' ? 'sh ./gradlew' : shellQuote(runner.binaryPath || runner.command || 'gradle');
    return `cd ${shellQuote(rootPath)} && { ${exportsText}${binary} ${argsText}; }`;
  }

  async function startRun(): Promise<boolean> {
    if (controller.running) return false;
    const project = projects.selected.value;
    const module = projects.selectedModule.value;
    const plan = config.plan.value;
    if (!project || !module) {
      feedback.toast('请先选择或新建一个 Gradle 项目');
      return false;
    }
    if (!plan.valid) {
      feedback.toast(plan.error || '执行配置无效');
      return false;
    }
    if (config.runner.value.kind === 'missing') {
      feedback.toast('缺少 Gradle Wrapper，已打开项目页可一键补齐');
      goToProjectTab();
      return false;
    }

    const shell = buildGradleShellCommand({
      rootPath: project.rootPath,
      runner: config.runner.value,
      plan,
      env: envState.env.value,
      deviceSerial: plan.installAfterAssemble ? '' : devices.selectedSerial.value
    });
    outputs.clearAllResults();
    const launchPackage = plan.launchAfterInstall ? plan.applicationId : '';
    const afterSuccess = plan.installAfterAssemble
      ? (runPostBuildInstall ? () => runPostBuildInstall(plan) : undefined)
      : launchPackage
        ? (launchInstalledApp ? () => launchInstalledApp(launchPackage) : undefined)
        : undefined;
    return controller.start({
      label: plan.label,
      kind: plan.runKind,
      shellCommand: shell,
      displayCommand: config.displayCommand.value,
      projectRoot: project.rootPath,
      modulePath: module.path,
      moduleDir: module.dir,
      variantName: plan.variantName,
      expectedTestDirs: plan.expectedTestDirs,
      collectArtifacts: plan.collectArtifacts,
      snapshot: config.makeSnapshot(),
      afterSuccess
    });
  }

  async function syncTasks(): Promise<boolean> {
    const project = projects.selected.value;
    const module = projects.selectedModule.value;
    if (!project || !module) return false;
    if (controller.running) {
      feedback.toast('已有任务在运行，完成后再同步');
      return false;
    }
    if (config.runner.value.kind === 'missing') {
      feedback.toast('缺少 Wrapper，请先补齐');
      goToProjectTab();
      return false;
    }
    const target = module.path === ':' ? 'tasks' : `${module.path}:tasks`;
    const flags = `--all --console=plain${config.options.offline ? ' --offline' : ''}${config.options.noDaemon ? ' --no-daemon' : ''}`;
    return controller.start({
      label: `同步任务 · ${module.path}`,
      kind: 'sync',
      shellCommand: gradleShell(project.rootPath, `${target} ${flags}`),
      displayCommand: `${config.runner.value.display} ${target} --all`,
      projectRoot: project.rootPath,
      modulePath: module.path,
      moduleDir: module.dir,
      variantName: config.resolvedVariantName.value,
      expectedTestDirs: [],
      collectArtifacts: false,
      snapshot: config.makeSnapshot(),
      meta: { syncKey: taskCatalogKey(project.rootPath, module.path) }
    });
  }

  async function fixWithAi(): Promise<void> {
    const prompt = buildAiFixPrompt({
      workspaceRoot: getContext()?.workspace || '',
      projectRoot: projects.selectedRoot.value,
      modulePath: projects.selectedModulePath.value,
      variantName: config.resolvedVariantName.value,
      command: controller.state.displayCommand || config.displayCommand.value,
      exitCode: controller.state.exitCode,
      diagnostics: outputs.diagnostics.value,
      testReport: outputs.testReport.value,
      logText: controller.state.rawOutput
    });
    await deliverPromptToChat(bridge, prompt, getContext()?.sessionId, '修复提示词已放入聊天输入框，确认后发送');
  }

  async function reconnect(): Promise<boolean> {
    const ok = await controller.restore(persistence.state.activeRun);
    if (!ok) feedback.toast('没有找到仍在运行的 Kotlin Kit 任务');
    return ok;
  }

  return {
    state: controller.state,
    running,
    taskSyncing,
    startRun,
    syncTasks,
    stop: () => controller.stop(),
    sendStdin: (text: string) => controller.write(text),
    clear: () => {
      controller.clear();
      outputs.clearAllResults();
    },
    clearLog: () => {
      controller.clearLog();
      outputs.clearAllResults();
    },
    restore: () => controller.restore(persistence.state.activeRun),
    reconnect,
    resumePolling: () => controller.resumePolling(),
    detach: () => controller.detach(),
    cleanOutput: () => controller.cleanOutput,
    fixWithAi,
    copyLog: () => feedback.copyText(controller.cleanOutput, '已复制运行日志'),
    dispose: () => controller.dispose()
  };
}

export type ExecutionState = ReturnType<typeof useExecution>;
