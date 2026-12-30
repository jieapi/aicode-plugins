import { computed, ref } from 'vue';
import type { GradleModule, GradleProject } from '../domain/types';
import { projectsFromSnapshot } from '../services/projectScanner';
import { fetchGradleSnapshot, type GradleSnapshot } from '../services/batchFs';
import { errorMessage, isStaleContextError, type HostBridge, type PageContext } from '../services/host';
import type { StatePersistence } from '../services/stateStore';
import type { Feedback } from './useFeedback';

export interface RefreshOptions {
  manual?: boolean;
  silent?: boolean;
  forceRoot?: string;
}

export interface RefreshResult {
  rootChanged: boolean;
  moduleChanged: boolean;
  foundCount: number;
}

function preferredModulePath(modules: GradleModule[]): string {
  return modules.find((item) => item.path === ':app')?.path || modules[0]?.path || '';
}

export function useProjects(
  bridge: HostBridge,
  getContext: () => PageContext | null,
  persistence: StatePersistence,
  feedback: Feedback
) {
  const list = ref<GradleProject[]>([]);
  const selectedRoot = ref('');
  const selectedModulePath = ref('');
  const refreshing = ref(false);
  const initialLoading = ref(true);
  const rootAvailable = ref(false);
  const pageError = ref('');
  const lastSnapshot = ref<GradleSnapshot | null>(null);
  let refreshSeq = 0;
  let lastCompletedAt = 0;

  const selected = computed<GradleProject | null>(
    () => list.value.find((item) => item.rootPath === selectedRoot.value) ?? null
  );
  const modules = computed<GradleModule[]>(() => selected.value?.modules ?? []);
  const selectedModule = computed<GradleModule | null>(
    () => modules.value.find((item) => item.path === selectedModulePath.value) ?? modules.value[0] ?? null
  );
  const selectedModuleLabel = computed(() => {
    const module = selectedModule.value;
    if (!module) return '无模块';
    return module.path === ':' ? `${module.name} (:)` : module.path;
  });
  const rootShort = computed(() => {
    const workspace = getContext()?.workspace || '';
    if (!workspace || !selectedRoot.value) return '';
    return selectedRoot.value.startsWith(`${workspace}/`)
      ? selectedRoot.value.slice(workspace.length + 1)
      : selectedRoot.value === workspace ? '.' : selectedRoot.value;
  });

  function applySnapshot(snapshot: GradleSnapshot, options: RefreshOptions = {}): RefreshResult {
    lastSnapshot.value = snapshot;
    const built = projectsFromSnapshot(snapshot);
    const found = built.projects;
    const previousRoot = selectedRoot.value;
    const previousModule = selectedModulePath.value;

    list.value = found;
    rootAvailable.value = built.rootAvailable;
    pageError.value = '';

    if (found.length === 0) {
      selectedRoot.value = '';
      selectedModulePath.value = '';
      if (options.manual) feedback.toast('未发现 Gradle 项目，可点击「新建项目」创建');
      return { rootChanged: previousRoot !== '', moduleChanged: previousModule !== '', foundCount: 0 };
    }

    const targetRoot = options.forceRoot ||
      (found.some((item) => item.rootPath === selectedRoot.value) ? selectedRoot.value : '') ||
      found.find((item) => persistence.state.selections[item.rootPath])?.rootPath ||
      found[0].rootPath;
    const targetProject = found.find((item) => item.rootPath === targetRoot) || found[0];
    const rootChanged = targetProject.rootPath !== previousRoot;

    selectedRoot.value = targetProject.rootPath;
    if (rootChanged || options.forceRoot || !targetProject.modules.some((m) => m.path === selectedModulePath.value)) {
      const savedModule = rootChanged || options.forceRoot
        ? persistence.state.selections[targetProject.rootPath]?.modulePath
        : selectedModulePath.value;
      selectedModulePath.value = targetProject.modules.some((m) => m.path === savedModule)
        ? String(savedModule)
        : preferredModulePath(targetProject.modules);
    }

    return {
      rootChanged,
      moduleChanged: selectedModulePath.value !== previousModule,
      foundCount: found.length
    };
  }

  async function refresh(options: RefreshOptions = {}): Promise<RefreshResult | null> {
    if (!options.manual && !options.forceRoot && Date.now() - lastCompletedAt < 2500 && list.value.length > 0) {
      initialLoading.value = false;
      return { rootChanged: false, moduleChanged: false, foundCount: list.value.length };
    }
    const ctx = getContext();
    if (!ctx) return null;
    const seq = ++refreshSeq;
    refreshing.value = true;

    try {
      const snapshot = await fetchGradleSnapshot(bridge, ctx.workspace);
      if (getContext()?.contextKey !== ctx.contextKey || seq !== refreshSeq) return null;
      const result = applySnapshot(snapshot, options);
      lastCompletedAt = Date.now();
      return result;
    } catch (caught) {
      if (!isStaleContextError(caught)) {
        if (options.manual) feedback.toast(`扫描失败：${errorMessage(caught)}`);
        else if (!options.silent) pageError.value = `扫描项目失败：${errorMessage(caught)}`;
      }
      return null;
    } finally {
      if (seq === refreshSeq && getContext()?.contextKey === ctx.contextKey) {
        refreshing.value = false;
        initialLoading.value = false;
      }
    }
  }

  function selectProject(rootPath: string): boolean {
    const project = list.value.find((item) => item.rootPath === rootPath);
    if (!project) return false;
    const savedModule = persistence.state.selections[rootPath]?.modulePath;
    selectedRoot.value = rootPath;
    selectedModulePath.value = project.modules.some((m) => m.path === savedModule)
      ? String(savedModule)
      : preferredModulePath(project.modules);
    return true;
  }

  function selectModule(modulePath: string): boolean {
    const project = selected.value;
    if (!project || !project.modules.some((item) => item.path === modulePath)) return false;
    selectedModulePath.value = modulePath;
    return true;
  }

  function clearSelection(): void {
    selectedRoot.value = '';
    selectedModulePath.value = '';
  }

  return {
    list, selectedRoot, selectedModulePath, selected, modules, selectedModule,
    selectedModuleLabel, rootShort, refreshing, initialLoading, rootAvailable, pageError, lastSnapshot,
    refresh, applySnapshot, selectProject, selectModule, clearSelection
  };
}

export type ProjectsState = ReturnType<typeof useProjects>;
