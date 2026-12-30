<template>
  <div class="ctx-wrap">
    <div v-if="store.projects.list.length > 0 || store.projects.selected" class="ctx-bar">
      <button
        type="button"
        class="ctx-project"
        :disabled="store.exec.running"
        @click="store.openProjectPicker()"
      >
        <AppIcon name="layers" :size="17" class="ctx-lead-icon" />
        <span class="ctx-text">
          <strong>{{ store.projects.selected ? store.projects.selected.name : '选择 Gradle 项目' }}</strong>
          <small>{{ store.projects.rootShort || store.projects.selectedRoot }}</small>
        </span>
        <AppIcon name="chevron-down" :size="15" class="ctx-chevron" />
      </button>

      <div class="ctx-module-box">
        <select
          class="ctx-module-select kk-mono"
          :value="store.projects.selectedModulePath"
          :disabled="store.exec.running || store.projects.modules.length === 0"
          aria-label="选择模块"
          @change="onModuleChange"
        >
          <option v-if="store.projects.modules.length === 0" value="">无模块</option>
          <option v-for="item in store.projects.modules" :key="item.path" :value="item.path">
            {{ item.path === ':' ? `${item.name} (:)` : item.path }}
          </option>
        </select>
      </div>
    </div>

    <div v-else-if="store.projects.initialLoading" class="ctx-skeleton">
      <AppIcon name="refresh" :size="15" class="kk-spin skeleton-icon" />
      <span>正在识别工作区的 Gradle 项目…</span>
    </div>

    <div v-else class="empty-strip">
      <div class="empty-strip-text">
        <AppIcon name="folder" :size="20" />
        <span>工作区里还没有识别到 Gradle 项目</span>
      </div>
      <div class="kk-chip-row">
        <button type="button" class="kk-chip kk-chip-sm is-active" @click="store.openCreate('android')">新建项目</button>
        <button type="button" class="kk-chip kk-chip-sm" :disabled="store.projects.refreshing" @click="store.refresh()">重新扫描</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';

const store = useWorkbench();

function onModuleChange(event: Event): void {
  const target = event.target as HTMLSelectElement | null;
  if (target) store.selectModule(target.value);
}
</script>

<style scoped>
.ctx-wrap { padding: 4px 0 10px; }
.ctx-bar { display: flex; align-items: center; gap: 8px; }
.ctx-project {
  display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; height: 42px;
  padding: 4px 10px; border: none; border-radius: 12px;
  background: var(--kk-surface); color: var(--kk-text); text-align: left; cursor: pointer;
}
.ctx-project:disabled { opacity: 0.65; cursor: default; }
.ctx-lead-icon { flex: none; color: var(--kk-primary); }
.ctx-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.ctx-text strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(12.5px * var(--kk-scale)); font-weight: 600; }
.ctx-text small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--kk-muted); font-family: var(--kk-mono); font-size: calc(10.5px * var(--kk-scale)); }
.ctx-chevron { flex: none; color: var(--kk-subtle); }
.ctx-module-box { width: 112px; flex: none; }
.ctx-module-select {
  width: 100%; height: 42px; padding: 0 5px 0 8px;
  border: 1px solid var(--kk-border); border-radius: 12px; outline: none;
  background: var(--kk-surface); color: var(--kk-text); font-size: calc(12px * var(--kk-scale));
}
.ctx-skeleton { display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 12px; border: none; border-radius: 12px; background: var(--kk-surface); color: var(--kk-muted); font-size: 12px; }
.skeleton-icon { color: var(--kk-primary); }
.empty-strip { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px dashed var(--kk-border); border-radius: 12px; background: var(--kk-surface); }
.empty-strip-text { display: flex; align-items: center; gap: 8px; color: var(--kk-muted); font-size: calc(12.5px * var(--kk-scale)); }

@media (min-width: 680px) {
  .ctx-module-box { width: 180px; }
}
</style>
