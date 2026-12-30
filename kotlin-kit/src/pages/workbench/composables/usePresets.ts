import { computed, reactive } from 'vue';
import type { HistoryItem, SavedPreset } from '../domain/types';
import { cloneSnapshot, type StatePersistence } from '../services/stateStore';
import type { Feedback } from './useFeedback';
import type { ProjectsState } from './useProjects';
import type { BuildConfig } from './useBuildConfig';

export interface PresetsDeps {
  persistence: StatePersistence;
  projects: ProjectsState;
  config: BuildConfig;
  feedback: Feedback;
  goToBuildTab: () => void;
  startRun: () => Promise<boolean>;
}

export function usePresets({ persistence, projects, config, feedback, goToBuildTab, startRun }: PresetsDeps) {
  const presetForm = reactive({ name: '' });
  const list = computed(() =>
    persistence.state.presets.filter((item) => item.projectRoot === projects.selectedRoot.value)
  );
  const history = computed(() =>
    persistence.state.history.filter((item) => item.projectRoot === projects.selectedRoot.value).slice(0, 10)
  );

  function openSaver(): void {
    presetForm.name = `${config.buildType.value || 'custom'} · ${config.plan.value.label}`.slice(0, 28);
    feedback.ui.presetSheet = true;
  }

  function saveCurrent(): boolean {
    const name = presetForm.name.trim();
    if (!name) {
      feedback.toast('请填写方案名称');
      return false;
    }
    if (!projects.selectedRoot.value || !projects.selectedModule.value) return false;
    if (persistence.state.presets.length >= 60) {
      feedback.toast('方案数量已达上限，请先删除不用的方案');
      return false;
    }
    persistence.state.presets.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectRoot: projects.selectedRoot.value,
      modulePath: projects.selectedModule.value.path,
      name,
      variantLabel: config.resolvedVariantName.value,
      snapshot: config.makeSnapshot(),
      createdAt: Date.now()
    });
    persistence.schedule();
    presetForm.name = '';
    feedback.toast(`已保存执行方案「${name}」`);
    return true;
  }

  function applyPreset(preset: SavedPreset): void {
    if (projects.selectedRoot.value !== preset.projectRoot) {
      projects.selectProject(preset.projectRoot);
    }
    projects.selectModule(preset.modulePath);
    config.applySnapshot(preset.snapshot);
    feedback.ui.presetSheet = false;
    goToBuildTab();
    feedback.toast(`已载入方案「${preset.name}」`);
  }

  async function deletePreset(preset: SavedPreset): Promise<void> {
    const confirmed = await feedback.askConfirm({
      title: `删除方案「${preset.name}」？`,
      message: '只删除插件保存的执行配置，不会修改任何项目文件。',
      confirmText: '删除'
    });
    if (!confirmed) return;
    persistence.state.presets = persistence.state.presets.filter((item) => item.id !== preset.id);
    persistence.schedule();
    feedback.toast('已删除方案');
  }

  function applyHistory(item: HistoryItem): boolean {
    if (!projects.list.value.some((entry) => entry.rootPath === item.projectRoot)) {
      feedback.toast('该项目已不在当前工作区');
      return false;
    }
    projects.selectProject(item.projectRoot);
    projects.selectModule(item.modulePath);
    config.applySnapshot(cloneSnapshot(item.snapshot));
    goToBuildTab();
    return true;
  }

  async function rerunHistory(item: HistoryItem): Promise<void> {
    if (applyHistory(item)) await startRun();
  }

  return {
    presetForm, list, history,
    openSaver, saveCurrent, applyPreset, deletePreset, applyHistory, rerunHistory
  };
}

export type PresetsState = ReturnType<typeof usePresets>;
