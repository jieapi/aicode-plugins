import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { createConfigWatcher } from './services/configWatcher';
import { getPageContext, type HostBridge, type PageContext } from './services/host';
import { createStatePersistence } from './services/stateStore';
import { readProperty } from './domain/properties';
import { useFeedback } from './composables/useFeedback';
import { useProjects } from './composables/useProjects';
import { useEnvironment } from './composables/useEnvironment';
import { useBuildConfig } from './composables/useBuildConfig';
import { useOutputs } from './composables/useOutputs';
import { useDevices } from './composables/useDevices';
import { useExecution } from './composables/useExecution';
import { usePresets } from './composables/usePresets';
import { useFileActions } from './composables/useFileActions';
import { useBuildTypeCreator } from './composables/useBuildTypeCreator';
import { useCreateProject } from './composables/useCreateProject';
import { useSystemActions } from './composables/useSystemActions';
import { useShizukuDevice } from './composables/useShizukuDevice';
import { queryProjectArtifacts } from './services/outputQueries';
import { artifactMatchesVariant } from './domain/planner';
import type { ActionId, TaskInfo, TemplateKind } from './domain/types';

export function createWorkbench(bridge: HostBridge = aicode) {
  const contextInfo = ref<PageContext | null>(null);
  const activeTab = ref<'build' | 'artifacts' | 'project'>('build');
  let selectionTouched = false;
  const getContext = () => contextInfo.value;

  const feedback = useFeedback(bridge);
  const ui = feedback.ui;
  const persistence = createStatePersistence(bridge, () => contextInfo.value?.contextKey || '');
  const projects = useProjects(bridge, getContext, persistence, feedback);
  const environment = useEnvironment({
    bridge,
    getContext,
    getProject: () => projects.selected.value,
    getModule: () => projects.selectedModule.value,
    getLocalPropertiesSnapshot: () => {
      const snapshot = projects.lastSnapshot.value;
      const root = projects.selectedRoot.value;
      if (!snapshot || !root) return null;
      const path = `${root}/local.properties`;
      const exists = snapshot.paths.has(path);
      const content = snapshot.files.get(path) || '';
      return { exists, sdkDir: exists ? readProperty(content, 'sdk.dir') : '' };
    },
    feedback
  });
  const config = useBuildConfig({
    getProjectRoot: () => projects.selectedRoot.value,
    getProject: () => projects.selected.value,
    getModule: () => projects.selectedModule.value,
    getEnv: () => environment.env.value,
    persistence,
    feedback
  });

  let executionRef: { isRunning: () => boolean } = { isRunning: () => false };
  const outputs = useOutputs({
    bridge,
    getContext,
    getProjectRoot: () => projects.selectedRoot.value,
    getModule: () => projects.selectedModule.value,
    getVariantName: () => config.resolvedVariantName.value,
    getProjects: () => projects.list.value,
    isRunning: () => executionRef.isRunning(),
    feedback
  });
  const devices = useDevices({
    bridge,
    getContext,
    getAdbPath: () => environment.env.value.adbPath,
    getPackageName: () => config.effectivePackage.value,
    persistence,
    feedback
  });
  const systemActions = useSystemActions(bridge, feedback);
  const shizukuDevice = useShizukuDevice(bridge, () => config.effectivePackage.value, feedback);
  const execution = useExecution({
    bridge,
    getContext,
    persistence,
    projects,
    envState: environment,
    config,
    outputs,
    devices,
    feedback,
    goToProjectTab: () => { activeTab.value = 'project'; },
    runPostBuildInstall: async (plan) => {
      const project = projects.selected.value;
      if (!project) return { output: '当前项目信息不可用，请到「产物」页手动安装。', ok: false };
      try {
        const all = await queryProjectArtifacts(bridge, project);
        const matching = all
          .filter((item) => item.extension === 'apk' && artifactMatchesVariant(item, plan.variantName, plan.moduleDir))
          .sort((a, b) => Number(/unsigned/i.test(a.name)) - Number(/unsigned/i.test(b.name)));
        const method = plan.installMethod === 'shizuku' ? 'shizuku' : 'system';
        const tag = method === 'shizuku' ? '[Shizuku 安装]' : '[系统安装]';
        const installed = await systemActions.installApkForRun(matching[0] || null, method);
        if (installed.ok && plan.action === 'install-run' && method === 'shizuku' && plan.applicationId) {
          const launched = await shizukuDevice.launchForRun(plan.applicationId);
          return { output: `${tag} ${installed.output}\n[Shizuku 启动] ${launched.output}`, ok: launched.ok };
        }
        return { ...installed, output: `${tag} ${installed.output}` };
      } catch (caught) {
        return { output: `查找 APK 失败：${caught instanceof Error ? caught.message : String(caught)}`, ok: false };
      }
    },
    launchInstalledApp: (pkg) => shizukuDevice.ready.value ? shizukuDevice.launchForRun(pkg) : devices.launchPackage(pkg)
  });
  executionRef = { isRunning: () => execution.running.value };

  const configWatcher = createConfigWatcher(bridge, () => {
    feedback.showNotice('Gradle 配置已在外部更新，已自动刷新变体');
    void projects.refresh({ silent: true }).then(() => {
      config.reconcile();
      void environment.syncLocalProperties();
    });
  });

  function scheduleWatchers(): void {
    const ctx = contextInfo.value;
    const project = projects.selected.value;
    const module = projects.selectedModule.value;
    if (!ctx || !project) return;
    configWatcher.schedule(
      [project.rootPath, module?.dir || ''].filter(Boolean),
      ctx.contextKey
    );
  }

  function afterSelectionChanged(clearOutput = true): void {
    config.reconcile();
    config.persist();
    if (clearOutput && !execution.running.value) execution.clear();
    outputs.scheduleInspect();
    scheduleWatchers();
  }

  const schemes = usePresets({
    persistence,
    projects,
    config,
    feedback,
    goToBuildTab: () => { activeTab.value = 'build'; },
    startRun: () => execution.startRun()
  });

  const fileActions = useFileActions({
    bridge,
    getContext,
    markInternalWrite: configWatcher.markInternalWrite,
    onFilesChanged: async () => {
      await projects.refresh({ silent: true });
      config.reconcile();
      await environment.syncLocalProperties();
    },
    feedback
  });

  const buildTypeCreator = useBuildTypeCreator({
    bridge,
    getContext,
    getModule: () => projects.selectedModule.value,
    markInternalWrite: configWatcher.markInternalWrite,
    onApplied: async (name) => {
      await projects.refresh({ silent: true });
      config.selectBuildType(name);
      config.reconcile();
      outputs.scheduleInspect();
    },
    feedback
  });

  const createProjectFlow = useCreateProject({
    bridge,
    getContext,
    getSdkDir: () => environment.env.value.sdkDir,
    markInternalWrite: configWatcher.markInternalWrite,
    onCreated: async (rootPath) => {
      await projects.refresh({ silent: true, forceRoot: rootPath });
      config.restoreSaved(persistence.state.selections[rootPath]);
      activeTab.value = 'build';
      afterSelectionChanged(false);
      await environment.syncLocalProperties();
    },
    feedback
  });

  const tabs = computed(() => [
    { label: '构建', value: 'build' },
    { label: outputs.artifacts.value.length > 0 ? `产物 ${outputs.artifacts.value.length}` : '产物', value: 'artifacts' },
    { label: '项目', value: 'project' }
  ]);

  function selectProject(rootPath: string): void {
    if (execution.running.value) {
      feedback.toast('任务运行中，停止后可切换项目');
      return;
    }
    if (!projects.selectProject(rootPath)) return;
    selectionTouched = true;
    ui.projectSheet = false;
    config.restoreSaved(persistence.state.selections[rootPath]);
    devices.loadAddressForWorkspace(projects.selectedRoot.value);
    afterSelectionChanged(true);
  }

  function selectModule(modulePath: string): void {
    if (execution.running.value) {
      feedback.toast('任务运行中，停止后可切换模块');
      return;
    }
    if (!projects.selectModule(modulePath)) return;
    selectionTouched = true;
    config.reconcile();
    afterSelectionChanged(true);
  }

  async function refreshWorkspace(manual = false): Promise<void> {
    const result = await projects.refresh({ manual, silent: !manual });
    if (result && (result.rootChanged || result.moduleChanged)) {
      if (result.rootChanged) config.restoreSaved(persistence.state.selections[projects.selectedRoot.value]);
      afterSelectionChanged(true);
    }
    void environment.syncLocalProperties();
    void environment.refresh(manual);
    scheduleWatchers();
  }

  async function handleContextChanged(): Promise<void> {
    contextInfo.value = await getPageContext(bridge);
    if (!contextInfo.value) return;
    persistence.state.activeRun = null;
    execution.detach();
    projects.clearSelection();
    outputs.artifacts.value = [];
    outputs.clearAllResults();
    devices.loadAddressForWorkspace(contextInfo.value.workspace);
    await refreshWorkspace(false);
    config.restoreSaved(persistence.state.selections[projects.selectedRoot.value]);
    await execution.restore();
    outputs.scheduleInspect();
  }

  let offEvents: (() => void) | null = null;
  let disposed = false;

  async function init(): Promise<void> {
    try {
      contextInfo.value = await getPageContext(bridge);
      if (!contextInfo.value) {
        projects.pageError.value = '当前页面上下文不支持项目工作台';
        projects.initialLoading.value = false;
        return;
      }
      devices.loadAddressForWorkspace(contextInfo.value.workspace);

      offEvents = bridge.events.on((event) => {
        if (event.name !== 'ui.lifecycle') return;
        const payload = event.payload as { visible?: boolean; reason?: string; contextKey?: string } | undefined;
        if (!payload?.visible) return;
        if (payload.reason === 'contextChanged' || (payload.contextKey && payload.contextKey !== contextInfo.value?.contextKey)) {
          void handleContextChanged();
          return;
        }
        execution.resumePolling();
        if (!execution.running.value) void refreshWorkspace(false);
      });

      // 页面首帧此时已完成渲染：持久化、批量扫描、环境探测与终端恢复并行后台执行
      const persistedReady = persistence.load();
      void environment.refresh(true);
      void execution.restore();

      await (async () => {
        await projects.refresh({ silent: true });
        await persistedReady;
        if (!selectionTouched && !execution.running.value) {
          config.restoreSaved(persistence.state.selections[projects.selectedRoot.value]);
        } else {
          config.reconcile();
        }
        outputs.scheduleInspect();
        void environment.syncLocalProperties();
        scheduleWatchers();
      })();
    } catch (caught) {
      projects.pageError.value = `初始化失败：${caught instanceof Error ? caught.message : String(caught)}`;
      projects.initialLoading.value = false;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    offEvents?.();
    offEvents = null;
    execution.dispose();
    outputs.dispose();
    configWatcher.dispose();
    feedback.dispose();
    persistence.dispose();
  }

  watch(config.resolvedVariantName, () => outputs.scheduleInspect());

  onMounted(() => { void init(); });
  onBeforeUnmount(dispose);

  return reactive({
    activeTab,
    tabs,
    contextKey: computed(() => contextInfo.value?.contextKey || ''),
    workspaceRoot: computed(() => contextInfo.value?.workspace || ''),
    workspaceName: computed(() => contextInfo.value?.workspaceName || '工作区'),
    ui,
    toast: feedback.toast,
    copyText: feedback.copyText,
    notice: feedback.notice,
    confirmState: feedback.confirmState,
    askConfirm: feedback.askConfirm,
    resolveConfirm: feedback.resolveConfirm,
    undoRecord: computed(() => feedback.undoRecord.value),
    applyUndo: fileActions.undoLastWrite,
    dismissUndo: feedback.dismissUndo,
    projects,
    environment,
    envInfo: computed(() => environment.env.value),
    config,
    outputs,
    devices,
    shizukuDevice,
    systemActions,
    openDevices: () => { ui.deviceSheet = true; },
    exec: execution,
    schemes,
    files: fileActions,
    buildTypeCreator,
    createFlow: createProjectFlow,
    selectProject,
    selectModule,
    refreshWorkspace,
    setActiveTab: (tab: 'build' | 'artifacts' | 'project') => { activeTab.value = tab; },
    chooseTask: (task: TaskInfo | string) => {
      config.chooseTask(task);
      ui.taskSheet = false;
      activeTab.value = 'build';
    },
    runAction: (next: ActionId) => {
      config.setAction(next);
    },
    closePage: () => { void bridge.ui.close().catch(() => undefined); },
    refresh: () => refreshWorkspace(true),
    openProjectPicker: () => { ui.projectSheet = true; },
    openCreate: (template?: TemplateKind) => createProjectFlow.open(template || 'android'),
    openEnvironment: () => { ui.envSheet = true; },
    openTasks: () => { ui.taskSheet = true; },
    openBuildTypeCreator: (preset?: 'beta' | 'nightly' | 'staging') => buildTypeCreator.open(preset || 'beta')
  });
}

export type WorkbenchStore = ReturnType<typeof createWorkbench>;
