import { computed, ref } from 'vue';
import type { EnvironmentInfo, GradleModule, GradleProject } from '../domain/types';
import { readProperty, upsertProperty } from '../domain/properties';
import { errorMessage, type HostBridge, type PageContext } from '../services/host';
import { emptyEnvironment, fetchEnvironment } from '../services/environmentService';
import type { Feedback } from './useFeedback';

export interface LocalPropertiesSnapshot {
  exists: boolean;
  sdkDir: string;
}

export interface EnvironmentDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  getProject: () => GradleProject | null;
  getModule: () => GradleModule | null;
  getLocalPropertiesSnapshot?: () => LocalPropertiesSnapshot | null;
  feedback: Feedback;
}

export function useEnvironment(deps: EnvironmentDeps) {
  const { bridge, getContext, getProject, getModule, feedback } = deps;
  const env = ref<EnvironmentInfo>(emptyEnvironment());
  const checking = ref(false);
  let lastCheckedAt = 0;

  function contextOptions() {
    const ctx = getContext();
    return ctx ? { contextKey: ctx.contextKey } : undefined;
  }

  function applyLocalProperties(exists: boolean, sdkDir: string): void {
    env.value.hasLocalProperties = exists;
    env.value.localSdkDir = sdkDir;
    if (!env.value.sdkDir && sdkDir) env.value.sdkDir = sdkDir;
  }

  async function syncLocalProperties(): Promise<void> {
    const cached = deps.getLocalPropertiesSnapshot?.();
    if (cached) {
      applyLocalProperties(cached.exists, cached.sdkDir);
      return;
    }
    const project = getProject();
    env.value.localSdkDir = '';
    env.value.hasLocalProperties = false;
    if (!project) return;
    const path = `${project.rootPath}/local.properties`;
    try {
      const exists = (await bridge.fs.stat(path, contextOptions())).exists;
      if (exists) {
        const content = (await bridge.fs.read(path, contextOptions())).content;
        applyLocalProperties(true, readProperty(content, 'sdk.dir'));
      } else {
        applyLocalProperties(false, '');
      }
    } catch {
      applyLocalProperties(false, '');
    }
  }

  async function refresh(force = false): Promise<void> {
    if (checking.value || (!force && Date.now() - lastCheckedAt < 12000)) return;
    checking.value = true;
    try {
      env.value = await fetchEnvironment(bridge);
      lastCheckedAt = Date.now();
      await syncLocalProperties();
    } catch (caught) {
      if (force) feedback.toast(`环境检测失败：${errorMessage(caught)}`);
    } finally {
      checking.value = false;
    }
  }

  async function writeLocalSdkProperties(customDir?: string): Promise<void> {
    const project = getProject();
    const sdkDir = (customDir !== undefined ? customDir : env.value.sdkDir).trim();
    if (!project || !sdkDir) {
      feedback.toast('尚未检测到 Android SDK 路径');
      return;
    }
    const path = `${project.rootPath}/local.properties`;
    let previous = '';
    let existed = false;
    try {
      existed = (await bridge.fs.stat(path, contextOptions())).exists;
      if (existed) previous = (await bridge.fs.read(path, contextOptions())).content;
      const next = upsertProperty(previous, 'sdk.dir', sdkDir);
      await bridge.fs.write(path, next, contextOptions());
      feedback.setUndo({
        label: '已写入 local.properties 的 sdk.dir',
        path, existed, previousContent: previous, expectedContent: next
      });
      applyLocalProperties(true, sdkDir);
      feedback.toast('已写入 local.properties 的 sdk.dir');
    } catch (caught) {
      feedback.toast(`写入失败：${errorMessage(caught)}`);
    }
  }

  const badgeText = computed(() => {
    if (checking.value) return '检测中';
    if (!env.value.javaPresent) return '缺 JDK';
    if (getModule()?.kind.startsWith('android')) {
      return env.value.sdkDir ? `JDK ${env.value.javaMajor || ''} · SDK` : `JDK ${env.value.javaMajor || ''} · 缺 SDK`;
    }
    return `JDK ${env.value.javaMajor || ''}`.trim();
  });

  const badgeState = computed<'ok' | 'warn' | 'error'>(() => {
    if (!env.value.javaPresent || (env.value.javaMajor !== null && env.value.javaMajor < 17)) return 'error';
    if (getModule()?.kind.startsWith('android') && !env.value.sdkDir) return 'warn';
    return env.value.javaMajor ? 'ok' : 'warn';
  });

  return {
    env, checking, refresh, syncLocalProperties, applyLocalProperties,
    writeLocalSdkProperties, badgeText, badgeState
  };
}

export type EnvironmentState = ReturnType<typeof useEnvironment>;
