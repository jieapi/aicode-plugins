<template>
  <div class="kk-view">
    <header class="topbar">
      <div class="topbar-inner">
        <button type="button" class="kk-icon-btn back-btn" aria-label="返回" title="返回" @click="store.closePage()">
          <AppIcon name="back" :size="20" />
        </button>
        <div class="brand">
          <strong>Kotlin Kit</strong>
          <span>{{ store.workspaceName }} · {{ store.projects.list.length }} 个项目</span>
        </div>
        <button type="button" class="env-pill" :data-state="store.environment.badgeState" @click="store.openEnvironment()">
          <span class="kk-dot" />{{ store.environment.badgeText }}
        </button>
        <button type="button" class="kk-icon-btn" title="刷新项目与环境" aria-label="刷新" @click="store.refresh()">
          <AppIcon name="refresh" :size="18" :class="{ 'kk-spin': store.projects.refreshing }" />
        </button>
        <button type="button" class="kk-icon-btn" title="新建项目" aria-label="新建项目" @click="store.openCreate()">
          <AppIcon name="plus" :size="20" />
        </button>
      </div>
    </header>

    <div class="page-body">
      <ProjectContextBar />

      <div v-if="store.undoRecord" class="banner undo-banner">
        <AppIcon name="undo" :size="15" />
        <span class="banner-text">{{ store.undoRecord.label }}</span>
        <button type="button" class="banner-action" @click="store.applyUndo()">撤销</button>
        <button type="button" class="banner-close" aria-label="关闭提示" @click="store.dismissUndo()">
          <AppIcon name="close" :size="14" />
        </button>
      </div>

      <div v-if="store.notice" class="banner notice-banner">
        <AppIcon name="info" :size="15" />
        <span class="banner-text">{{ store.notice }}</span>
      </div>

      <div class="tabs-bar">
        <aicode-segmented
          :model-value="store.activeTab"
          :options="store.tabs"
          :disabled="false"
          @update:model-value="onTabChange"
        />
      </div>

      <div v-if="store.projects.pageError" class="error-banner">
        <AppIcon name="alert" :size="16" />
        <span>{{ store.projects.pageError }}</span>
        <aicode-button compact @click="store.refresh()">重试</aicode-button>
      </div>

      <BuildView v-show="store.activeTab === 'build'" />
      <ArtifactsView v-show="store.activeTab === 'artifacts'" />
      <ProjectView v-show="store.activeTab === 'project'" />
    </div>

    <RunDock />

    <ProjectSetupSheets />
    <BuildConfigSheets />
    <ArtifactSheet />
    <DeviceSheet />
    <FileEnvSheets />
  </div>
</template>

<script setup lang="ts">
import { provide } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import ProjectContextBar from '../components/ProjectContextBar.vue';
import BuildView from '../components/BuildView.vue';
import ArtifactsView from '../components/ArtifactsView.vue';
import ProjectView from '../components/ProjectView.vue';
import RunDock from '../components/RunDock.vue';
import ProjectSetupSheets from '../components/sheets/ProjectSetupSheets.vue';
import BuildConfigSheets from '../components/sheets/BuildConfigSheets.vue';
import ArtifactSheet from '../components/sheets/ArtifactSheet.vue';
import DeviceSheet from '../components/sheets/DeviceSheet.vue';
import FileEnvSheets from '../components/sheets/FileEnvSheets.vue';
import { createWorkbench } from '../workbench/workbench';
import { WORKBENCH_KEY } from '../workbench/context';

const store = createWorkbench();
provide(WORKBENCH_KEY, store);

function onTabChange(value: string): void {
  if (value === 'build' || value === 'artifacts' || value === 'project') store.setActiveTab(value);
}
</script>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--kk-bg);
  border-bottom: 0.5px solid var(--kk-border);
}
.topbar-inner {
  display: flex; align-items: center; gap: 6px; min-height: 60px;
  width: 100%; max-width: 920px; margin: 0 auto; padding: 8px 10px 8px 6px;
}
.back-btn { width: 40px; height: 40px; }
.brand { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; padding-left: 4px; }
.brand strong { font-size: calc(16px * var(--kk-scale)); font-weight: 600; letter-spacing: 0; }
.brand span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--kk-muted); font-size: calc(12px * var(--kk-scale)); }

.env-pill {
  display: inline-flex; align-items: center; gap: 5px; flex: none;
  height: 28px; padding: 0 10px; border: none; border-radius: 999px;
  background: var(--kk-capsule); color: var(--kk-muted); font-size: calc(12px * var(--kk-scale)); font-weight: 500; cursor: pointer;
}
.env-pill[data-state="ok"] .kk-dot { color: var(--kk-success); }
.env-pill[data-state="warn"] { color: var(--kk-warning); background: var(--aicode-warning-soft, color-mix(in srgb, var(--kk-warning) 12%, transparent)); }
.env-pill[data-state="warn"] .kk-dot { color: var(--kk-warning); }
.env-pill[data-state="error"] { color: var(--kk-error); background: color-mix(in srgb, var(--kk-error) 10%, transparent); }
.env-pill[data-state="error"] .kk-dot { color: var(--kk-error); }

.page-body {
  box-sizing: border-box; width: 100%; max-width: 920px; margin: 0 auto;
  padding: 4px 14px 20px;
}
.tabs-bar { margin: 2px 0 12px; }
.banner {
  display: flex; align-items: center; gap: 8px; margin: 2px 0 9px; padding: 9px 10px;
  border-radius: 12px; font-size: calc(12px * var(--kk-scale));
}
.banner-text { flex: 1; min-width: 0; line-height: 1.45; }
.undo-banner { background: var(--kk-primary-soft); color: var(--kk-primary); }
.notice-banner { background: var(--kk-surface-2); color: var(--kk-muted); }
.banner-action { border: none; background: transparent; color: var(--kk-primary); font-weight: 600; font-size: inherit; cursor: pointer; padding: 2px 6px; }
.banner-close { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: none; background: transparent; color: inherit; cursor: pointer; }
.error-banner {
  display: flex; align-items: center; gap: 8px; margin-bottom: 10px; padding: 10px 12px;
  border-radius: 12px; background: color-mix(in srgb, var(--kk-error) 10%, transparent); color: var(--kk-error); font-size: 12px;
}
.error-banner span { flex: 1; min-width: 0; }
</style>
