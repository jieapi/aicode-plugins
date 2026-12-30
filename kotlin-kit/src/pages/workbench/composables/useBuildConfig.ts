import { computed, reactive, ref, watch } from 'vue';
import type {
  ActionId,
  BuildTypeInfo,
  EnvironmentInfo,
  GradleModule,
  GradleProject,
  GradleRunOptions,
  PlanSnapshot,
  ProjectSelection,
  RunnerInfo,
  TaskInfo
} from '../domain/types';
import {
  DEFAULT_RUN_OPTIONS,
  buildExecutionPlan,
  buildGradleDisplayCommand,
  isActionSupported,
  isValidVariantName
} from '../domain/planner';
import {
  computeVariants,
  effectiveApplicationId,
  flavorsInDimension,
  flavorDimensionsOrder,
  orderedFlavorNames,
  resolveVariantName
} from '../domain/modules';
import { extraBuildTypesFromTasks, extraVariantsFromTasks } from '../domain/output';
import {
  cloneSnapshot,
  normalizeFlavorMap,
  normalizeOptions,
  type StatePersistence
} from '../services/stateStore';
import type { Feedback } from './useFeedback';

export interface BuildConfigDeps {
  getProjectRoot: () => string;
  getProject: () => GradleProject | null;
  getModule: () => GradleModule | null;
  getEnv: () => EnvironmentInfo;
  persistence: StatePersistence;
  feedback: Feedback;
}

type ToggleKey =
  | 'cleanFirst' | 'offline' | 'noDaemon' | 'stacktrace' | 'info' | 'rerunTasks' | 'refreshDependencies';

export function taskCatalogKey(projectRoot: string, modulePath: string): string {
  return `${projectRoot}::${modulePath}`;
}

export function useBuildConfig(deps: BuildConfigDeps) {
  const buildType = ref('debug');
  const flavorsByDimension = reactive<Record<string, string>>({});
  const customVariant = ref('');
  const action = ref<ActionId>('build');
  const customTasks = ref('');
  const extraArgs = ref('');
  const options = reactive<GradleRunOptions>({ ...DEFAULT_RUN_OPTIONS });

  const tasksByModule = reactive<Record<string, TaskInfo[]>>({});
  const taskSyncTimes = reactive<Record<string, number>>({});

  const selectedTasks = computed<TaskInfo[]>(() => {
    const module = deps.getModule();
    if (!module) return [];
    return tasksByModule[taskCatalogKey(deps.getProjectRoot(), module.path)] || [];
  });
  const syncedTaskNames = computed(() => selectedTasks.value.map((task) => task.name));

  const availableBuildTypes = computed<BuildTypeInfo[]>(() => {
    const module = deps.getModule();
    if (!module || (module.kind !== 'android-app' && module.kind !== 'android-lib')) return [];
    const result = [...module.buildTypes];
    for (const name of extraBuildTypesFromTasks(syncedTaskNames.value, result, module.flavors.length > 0)) {
      result.push({ name, implicit: true });
    }
    return result;
  });

  const selectedBuildTypeInfo = computed(() =>
    availableBuildTypes.value.find((item) => item.name === buildType.value)
  );

  const dimensionOptions = computed(() => {
    const module = deps.getModule();
    if (!module || module.flavors.length === 0) return [];
    return flavorDimensionsOrder(module.flavors, module.flavorDimensions).map((dimension) => ({
      dimension,
      options: flavorsInDimension(module.flavors, dimension).map((item) => ({ label: item.name, value: item.name }))
    }));
  });

  const selectedFlavorNames = computed<string[]>(() => {
    const module = deps.getModule();
    return module ? orderedFlavorNames(flavorsByDimension, module.flavors, module.flavorDimensions) : [];
  });

  const variantOptions = computed(() => {
    const module = deps.getModule();
    if (!module) return [];
    const variants = computeVariants(availableBuildTypes.value, module.flavors, module.flavorDimensions);
    const names = new Set(variants.map((item) => item.name));
    for (const name of extraVariantsFromTasks(
      syncedTaskNames.value,
      availableBuildTypes.value,
      module.flavors,
      module.flavorDimensions
    )) {
      if (!names.has(name)) variants.push({ name, buildType: buildType.value, flavors: [] });
    }
    return variants;
  });

  const resolvedVariantName = computed(() =>
    customVariant.value.trim()
      ? customVariant.value.trim()
      : resolveVariantName(buildType.value || 'debug', selectedFlavorNames.value)
  );

  const effectivePackage = computed(() => {
    const module = deps.getModule();
    if (!module || (module.kind !== 'android-app' && module.kind !== 'android-lib')) return '';
    const matched = variantOptions.value.find((item) => item.name === resolvedVariantName.value);
    const btName = matched ? matched.buildType : buildType.value;
    const flavorsForPackage = matched ? matched.flavors : selectedFlavorNames.value;
    return effectiveApplicationId(
      module.config,
      availableBuildTypes.value,
      module.flavors,
      btName,
      flavorsForPackage
    );
  });

  const variantSummary = computed(() => {
    const info = selectedBuildTypeInfo.value;
    if (!info || customVariant.value.trim()) return customVariant.value.trim() ? '自定义完整变体' : '';
    const parts: string[] = [];
    if (info.baseType) parts.push(`继承 ${info.baseType}`);
    if (info.applicationIdSuffix) parts.push(`包名 ${info.applicationIdSuffix}`);
    if (info.versionNameSuffix) parts.push(`版本 ${info.versionNameSuffix}`);
    return parts.join(' · ');
  });

  const runner = computed<RunnerInfo>(() => {
    const project = deps.getProject();
    const env = deps.getEnv();
    if (project?.hasWrapper) return { kind: 'wrapper', command: 'sh ./gradlew', display: './gradlew' };
    if (env.systemGradle) {
      return { kind: 'system', command: env.systemGradle, display: 'gradle', binaryPath: env.systemGradle };
    }
    if (env.cachedGradle) {
      const version = env.cachedGradle.match(/gradle-([0-9.]+)/)?.[1];
      return {
        kind: 'cached', command: env.cachedGradle,
        display: version ? `gradle ${version}` : 'gradle', binaryPath: env.cachedGradle
      };
    }
    return { kind: 'missing', command: '', display: '未找到 Gradle' };
  });

  const plan = computed(() => {
    const module = deps.getModule();
    return buildExecutionPlan({
      kind: module?.kind || 'unknown',
      modulePath: module?.path || ':',
      moduleDir: module?.dir || '',
      variantName: resolvedVariantName.value,
      buildTypeName: buildType.value,
      action: action.value,
      customTasks: customTasks.value,
      extraArgs: extraArgs.value,
      options: { ...options },
      applicationId: effectivePackage.value
    });
  });
  const displayCommand = computed(() => buildGradleDisplayCommand(plan.value, runner.value));

  const isAndroidModule = computed(() => {
    const kind = deps.getModule()?.kind;
    return kind === 'android-app' || kind === 'android-lib';
  });
  const isAndroidApp = computed(() => deps.getModule()?.kind === 'android-app');

  function resetFields(): void {
    for (const key of Object.keys(flavorsByDimension)) delete flavorsByDimension[key];
    buildType.value = '';
    customVariant.value = '';
    customTasks.value = '';
    extraArgs.value = '';
    action.value = 'build';
    Object.assign(options, DEFAULT_RUN_OPTIONS);
  }

  function reconcile(): void {
    const module = deps.getModule();
    if (!module) return;
    if (isAndroidModule.value) {
      const validDimensions = new Set(dimensionOptions.value.map((group) => group.dimension));
      for (const key of Object.keys(flavorsByDimension)) {
        if (!validDimensions.has(key)) delete flavorsByDimension[key];
      }
      const types = availableBuildTypes.value;
      if (!types.some((item) => item.name === buildType.value)) {
        buildType.value = types.find((item) => item.name === 'debug')?.name || types[0]?.name || 'debug';
      }
      for (const group of dimensionOptions.value) {
        if (!group.options.some((item) => item.value === flavorsByDimension[group.dimension])) {
          flavorsByDimension[group.dimension] = group.options[0]?.value || '';
        }
      }
    }
    if (!isActionSupported(module.kind, action.value)) action.value = 'build';
  }

  function restoreSaved(saved?: ProjectSelection): void {
    resetFields();
    if (saved) {
      buildType.value = saved.buildType || '';
      Object.assign(flavorsByDimension, normalizeFlavorMap(saved.flavorsByDimension));
      customVariant.value = saved.customVariant;
      action.value = saved.action;
      customTasks.value = saved.customTasks;
      extraArgs.value = saved.extraArgs;
      Object.assign(options, normalizeOptions(saved.options));
    }
    reconcile();
    persist();
  }

  const lastPersistedJson = new Map<string, string>();

  function persist(): void {
    const root = deps.getProjectRoot();
    if (!root) return;
    const next = {
      projectRoot: root,
      modulePath: deps.getModule()?.path || '',
      buildType: buildType.value,
      flavorsByDimension: { ...flavorsByDimension },
      customVariant: customVariant.value,
      action: action.value,
      customTasks: customTasks.value,
      extraArgs: extraArgs.value,
      options: { ...options }
    };
    const serialized = JSON.stringify(next);
    if (lastPersistedJson.get(root) === serialized) return;
    lastPersistedJson.set(root, serialized);
    deps.persistence.state.selections[root] = next;
    deps.persistence.schedule();
  }

  function selectBuildType(name: string): void {
    if (!name) return;
    customVariant.value = '';
    buildType.value = name;
    persist();
  }

  function setFlavor(dimension: string, flavor: string): void {
    customVariant.value = '';
    flavorsByDimension[dimension] = flavor;
    persist();
  }

  function applyCustomVariant(name: string): boolean {
    const value = name.trim();
    if (!isValidVariantName(value)) {
      deps.feedback.toast('变体名需以字母或下划线开头，仅含字母、数字和下划线');
      return false;
    }
    customVariant.value = value;
    persist();
    return true;
  }

  function setAction(next: ActionId): void {
    const module = deps.getModule();
    if (!module || !isActionSupported(module.kind, next)) return;
    if (next === 'custom' && action.value !== 'custom' && !customTasks.value.trim()) {
      customTasks.value = plan.value.tasks.join(' ');
    }
    action.value = next;
    persist();
  }

  function setInstallMethod(value: GradleRunOptions['installMethod']): void {
    options.installMethod = value;
    persist();
  }

  function toggleOption(key: ToggleKey): void {
    options[key] = !options[key];
    deps.persistence.schedule();
  }

  function setOptionText(key: 'extraArgs' | 'testFilter' | 'programArgs', value: string): void {
    if (key === 'extraArgs') extraArgs.value = value;
    else options[key] = value;
    persist();
  }

  function chooseTask(task: TaskInfo | string): void {
    const raw = (typeof task === 'string' ? task : task.name).trim();
    if (!raw) return;
    customTasks.value = raw.includes(':')
      ? (raw.startsWith(':') ? raw : `:${raw}`)
      : deps.getModule() && deps.getModule()!.path !== ':'
        ? `${deps.getModule()!.path}:${raw}`
        : raw;
    action.value = 'custom';
    persist();
  }

  function makeSnapshot(): PlanSnapshot {
    return {
      action: action.value,
      customTasks: customTasks.value,
      extraArgs: extraArgs.value,
      options: { ...options },
      buildType: buildType.value,
      flavorsByDimension: { ...flavorsByDimension },
      customVariant: customVariant.value
    };
  }

  function applySnapshot(snapshot: PlanSnapshot): void {
    customTasks.value = snapshot.customTasks;
    extraArgs.value = snapshot.extraArgs;
    Object.assign(options, normalizeOptions(snapshot.options));
    buildType.value = snapshot.buildType || buildType.value;
    for (const key of Object.keys(flavorsByDimension)) delete flavorsByDimension[key];
    Object.assign(flavorsByDimension, cloneSnapshot(snapshot).flavorsByDimension);
    customVariant.value = snapshot.customVariant;
    action.value = snapshot.action;
    reconcile();
    persist();
  }

  function setSyncedTasks(key: string, tasks: TaskInfo[]): void {
    tasksByModule[key] = tasks;
    taskSyncTimes[key] = Date.now();
    reconcile();
  }

  watch([buildType, customVariant, action, customTasks, extraArgs], persist);
  watch(() => ({ ...flavorsByDimension }), persist);

  return {
    buildType, flavorsByDimension, customVariant, availableBuildTypes, selectedBuildTypeInfo,
    dimensionOptions, selectedFlavorNames, variantOptions, resolvedVariantName, effectivePackage, variantSummary,
    action, customTasks, extraArgs, options, plan, runner, displayCommand,
    isAndroidModule, isAndroidApp,
    tasksByModule, taskSyncTimes, selectedTasks,
    restoreSaved, reconcile, persist, selectBuildType, setFlavor, applyCustomVariant, setAction,
    setInstallMethod, toggleOption, setOptionText, chooseTask, makeSnapshot, applySnapshot, setSyncedTasks
  };
}

export type BuildConfig = ReturnType<typeof useBuildConfig>;
