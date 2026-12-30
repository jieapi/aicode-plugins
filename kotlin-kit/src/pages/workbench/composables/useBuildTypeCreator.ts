import { computed, reactive, ref } from 'vue';
import type { GradleModule } from '../domain/types';
import { addAndroidBuildType } from '../domain/gradleDsl';
import { errorMessage, type HostBridge, type PageContext } from '../services/host';
import type { Feedback } from './useFeedback';

export interface BuildTypeCreatorDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  getModule: () => GradleModule | null;
  markInternalWrite: () => void;
  onApplied: (name: string) => Promise<void>;
  feedback: Feedback;
}

export function useBuildTypeCreator(deps: BuildTypeCreatorDeps) {
  const form = reactive({
    name: 'beta', baseType: 'release', applicationIdSuffix: '.beta', versionNameSuffix: '',
    matchingFallbacksText: 'release', minify: false, debuggable: false,
    busy: false, error: ''
  });
  const targetSource = ref('');

  function buildSpec() {
    return {
      name: form.name,
      baseType: form.baseType,
      applicationIdSuffix: form.applicationIdSuffix,
      versionNameSuffix: form.versionNameSuffix,
      matchingFallbacks: form.matchingFallbacksText.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),
      minify: form.minify,
      debuggable: form.debuggable
    };
  }

  const preview = computed(() => {
    const module = deps.getModule();
    if (!module || !targetSource.value) return { ok: false, error: '', snippet: '' };
    const result = addAndroidBuildType(targetSource.value, buildSpec(), module.isKotlinDsl);
    return { ok: result.ok, error: result.error, snippet: result.snippet };
  });

  function applyPreset(preset: 'beta' | 'nightly' | 'staging'): void {
    const release = deps.getModule()?.buildTypes.find((item) => item.name === 'release');
    const releaseMinify = release?.minifyEnabled ?? false;
    if (preset === 'beta') {
      Object.assign(form, {
        name: 'beta', baseType: 'release', applicationIdSuffix: '.beta', versionNameSuffix: '',
        matchingFallbacksText: 'release', minify: releaseMinify, debuggable: false
      });
    } else if (preset === 'nightly') {
      Object.assign(form, {
        name: 'nightly', baseType: 'debug', applicationIdSuffix: '.nightly', versionNameSuffix: '-nightly',
        matchingFallbacksText: 'debug', minify: false, debuggable: true
      });
    } else {
      Object.assign(form, {
        name: 'staging', baseType: 'release', applicationIdSuffix: '.staging', versionNameSuffix: '-staging',
        matchingFallbacksText: 'release', minify: false, debuggable: false
      });
    }
    form.error = '';
  }

  async function open(preset: 'beta' | 'nightly' | 'staging' = 'beta'): Promise<void> {
    const module = deps.getModule();
    if (!module || (module.kind !== 'android-app' && module.kind !== 'android-lib')) {
      deps.feedback.toast('只有 Android 模块支持定义 buildTypes');
      return;
    }
    deps.feedback.ui.buildTypeSheet = true;
    targetSource.value = '';
    form.error = '';
    applyPreset(preset);
    const usedNames = new Set(module.buildTypes.map((item) => item.name));
    if (usedNames.has(form.name.trim())) {
      applyPreset(preset === 'nightly' ? 'staging' : 'nightly');
      if (usedNames.has(form.name.trim())) {
        const base = preset === 'beta' ? 'beta' : 'custom';
        let index = 2;
        while (usedNames.has(`${base}${index}`)) index += 1;
        const candidate = `${base}${index}`;
        Object.assign(form, {
          name: candidate,
          applicationIdSuffix: `.${candidate}`,
          versionNameSuffix: `-${candidate}`,
          matchingFallbacksText: module.buildTypes.some((item) => item.name === 'release') ? 'release' : '',
          baseType: module.buildTypes.some((item) => item.name === 'release') ? 'release' : module.buildTypes[0]?.name || 'debug'
        });
      }
    }
    if (!module.buildTypes.some((item) => item.name === 'release') && module.buildTypes[0]) {
      form.baseType = module.buildTypes[0].name;
    }
    const ctx = deps.getContext();
    try {
      targetSource.value = (await deps.bridge.fs.read(module.buildFile, ctx ? { contextKey: ctx.contextKey } : undefined)).content;
    } catch (caught) {
      form.error = `读取构建脚本失败：${errorMessage(caught)}`;
    }
  }

  async function submit(): Promise<void> {
    const module = deps.getModule();
    if (!module || form.busy) return;
    form.busy = true;
    form.error = '';
    try {
      const opts = deps.getContext() ? { contextKey: deps.getContext()!.contextKey } : undefined;
      const fresh = (await deps.bridge.fs.read(module.buildFile, opts)).content;
      const result = addAndroidBuildType(fresh, buildSpec(), module.isKotlinDsl);
      if (!result.ok) {
        form.error = result.error;
        return;
      }
      deps.markInternalWrite();
      await deps.bridge.fs.write(module.buildFile, result.content, opts);
      deps.feedback.setUndo({
        label: `已新增构建类型 ${form.name.trim()}`,
        path: module.buildFile, existed: true, previousContent: fresh, expectedContent: result.content
      });
      const addedName = form.name.trim();
      deps.feedback.ui.buildTypeSheet = false;
      await deps.onApplied(addedName);
      deps.feedback.toast(`已添加 ${addedName}，现在可以选择它构建`);
    } catch (caught) {
      form.error = `写入失败：${errorMessage(caught)}`;
    } finally {
      form.busy = false;
    }
  }

  return { form, preview, applyPreset, open, submit };
}

export type BuildTypeCreator = ReturnType<typeof useBuildTypeCreator>;
