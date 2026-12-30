import { computed, ref } from 'vue';
import type { ArtifactItem, DiagnosticItem, GradleModule, GradleProject, TestReport } from '../domain/types';
import { parseDiagnostics } from '../domain/output';
import { artifactMatchesVariant } from '../domain/planner';
import { capitalize } from '../domain/modules';
import { queryProjectArtifacts, querySha256, queryTestReport } from '../services/outputQueries';
import { errorMessage, type HostBridge, type PageContext } from '../services/host';
import type { Feedback } from './useFeedback';

export interface OutputsDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  getProjectRoot: () => string;
  getModule: () => GradleModule | null;
  getVariantName: () => string;
  getProjects: () => GradleProject[];
  isRunning: () => boolean;
  feedback: Feedback;
}

export function useOutputs(deps: OutputsDeps) {
  const diagnostics = ref<DiagnosticItem[]>([]);
  const testReport = ref<TestReport | null>(null);
  const testsLoading = ref(false);
  const artifacts = ref<ArtifactItem[]>([]);
  const artifactsLoading = ref(false);
  const selectedArtifact = ref<ArtifactItem | null>(null);
  const artifactSha256 = ref('');
  const artifactShaLoading = ref(false);
  let inspectTimer: ReturnType<typeof setTimeout> | undefined;
  let testRequestSeq = 0;
  let artifactRequestSeq = 0;

  const matchingArtifacts = computed(() => {
    const module = deps.getModule();
    if (!module) return artifacts.value;
    const matched = artifacts.value.filter((item) => artifactMatchesVariant(item, deps.getVariantName(), module.dir));
    return matched.length > 0 ? matched : artifacts.value;
  });

  const hasExactVariantArtifacts = computed(() => {
    const module = deps.getModule();
    return Boolean(module && artifacts.value.some((item) => artifactMatchesVariant(item, deps.getVariantName(), module.dir)));
  });

  function setDiagnosticsFromLog(rawLog: string, workspaceRoot: string): DiagnosticItem[] {
    diagnostics.value = parseDiagnostics(rawLog, workspaceRoot);
    return diagnostics.value;
  }

  function clearAllResults(): void {
    testRequestSeq += 1;
    diagnostics.value = [];
    testReport.value = null;
  }

  function expectedDirsForVariant(variantName: string): string[] {
    const kind = deps.getModule()?.kind || '';
    if (kind === 'android-app' || kind === 'android-lib') return [`test${capitalize(variantName)}UnitTest`];
    return ['test'];
  }

  async function loadTests(moduleDir: string, expectedDirs: string[]): Promise<void> {
    const ctx = deps.getContext();
    if (!ctx || !moduleDir) return;
    const seq = ++testRequestSeq;
    testsLoading.value = true;
    try {
      const result = await queryTestReport(deps.bridge, moduleDir, expectedDirs);
      if (seq === testRequestSeq && deps.getContext()?.contextKey === ctx.contextKey) testReport.value = result;
    } catch {
      // 尚未生成测试报告时保持为空
    } finally {
      if (seq === testRequestSeq) testsLoading.value = false;
    }
  }

  async function refreshArtifacts(quiet = true): Promise<void> {
    const ctx = deps.getContext();
    const project = deps.getProjects().find((item) => item.rootPath === deps.getProjectRoot()) || null;
    if (!ctx || !project) {
      artifacts.value = [];
      return;
    }
    const requestRoot = project.rootPath;
    const seq = ++artifactRequestSeq;
    artifactsLoading.value = true;
    try {
      const found = await queryProjectArtifacts(deps.bridge, project);
      if (seq === artifactRequestSeq && deps.getContext()?.contextKey === ctx.contextKey && deps.getProjectRoot() === requestRoot) {
        artifacts.value = found;
        if (!quiet && found.length === 0) deps.feedback.showNotice('尚未发现构建产物，先执行一次打包任务吧');
      }
    } catch (caught) {
      if (!quiet && seq === artifactRequestSeq) deps.feedback.toast(`读取产物失败：${errorMessage(caught)}`);
    } finally {
      if (seq === artifactRequestSeq) artifactsLoading.value = false;
    }
  }

  function scheduleInspect(): void {
    if (inspectTimer !== undefined) clearTimeout(inspectTimer);
    inspectTimer = setTimeout(() => {
      inspectTimer = undefined;
      if (deps.isRunning()) return;
      const module = deps.getModule();
      void refreshArtifacts(true);
      if (module) void loadTests(module.dir, expectedDirsForVariant(deps.getVariantName()));
    }, 450);
  }

  function openArtifact(item: ArtifactItem): void {
    selectedArtifact.value = item;
    artifactSha256.value = '';
    deps.feedback.ui.artifactSheet = true;
  }

  async function computeSha(): Promise<void> {
    const item = selectedArtifact.value;
    if (!item || artifactShaLoading.value) return;
    artifactShaLoading.value = true;
    try {
      artifactSha256.value = await querySha256(deps.bridge, item.path);
    } catch (caught) {
      deps.feedback.toast(`计算失败：${errorMessage(caught)}`);
    } finally {
      artifactShaLoading.value = false;
    }
  }

  function dispose(): void {
    if (inspectTimer !== undefined) clearTimeout(inspectTimer);
  }

  return {
    diagnostics, testReport, testsLoading, artifacts, artifactsLoading,
    matchingArtifacts, hasExactVariantArtifacts,
    selectedArtifact, artifactSha256, artifactShaLoading,
    setDiagnosticsFromLog, clearAllResults, expectedDirsForVariant,
    loadTests, refreshArtifacts, scheduleInspect, openArtifact, computeSha, dispose
  };
}

export type OutputsState = ReturnType<typeof useOutputs>;
