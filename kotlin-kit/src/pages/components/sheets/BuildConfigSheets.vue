<template>
  <aicode-bottom-sheet v-model="store.ui.buildTypeSheet" title="新增构建类型（buildType）">
    <div class="sheet-stack">
      <div class="kk-chip-row">
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.buildTypeCreator.form.name === 'beta' }" @click="store.buildTypeCreator.applyPreset('beta')">Beta 内测</button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.buildTypeCreator.form.name === 'nightly' }" @click="store.buildTypeCreator.applyPreset('nightly')">Nightly 每日版</button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.buildTypeCreator.form.name === 'staging' }" @click="store.buildTypeCreator.applyPreset('staging')">Staging 预发布</button>
      </div>

      <div class="bt-form-grid">
        <div class="kk-field">
          <label class="kk-label">构建类型名称</label>
          <input v-model="store.buildTypeCreator.form.name" class="kk-native-input kk-mono" placeholder="beta">
        </div>
        <div class="kk-field">
          <label class="kk-label">继承自（initWith）</label>
          <select v-model="store.buildTypeCreator.form.baseType" class="kk-select kk-mono">
            <option v-for="bt in store.config.availableBuildTypes" :key="bt.name" :value="bt.name">{{ bt.name }}</option>
          </select>
        </div>
        <div class="kk-field">
          <label class="kk-label">包名后缀</label>
          <input v-model="store.buildTypeCreator.form.applicationIdSuffix" class="kk-native-input kk-mono" placeholder=".beta">
        </div>
        <div class="kk-field">
          <label class="kk-label">版本名后缀（可选）</label>
          <input v-model="store.buildTypeCreator.form.versionNameSuffix" class="kk-native-input kk-mono" placeholder="-beta">
        </div>
      </div>

      <div class="kk-field">
        <label class="kk-label">matchingFallbacks（防止子模块找不到对应变体）</label>
        <input v-model="store.buildTypeCreator.form.matchingFallbacksText" class="kk-native-input kk-mono" placeholder="release">
      </div>

      <div class="switch-pair">
        <div class="switch-line">
          <span>代码压缩 / R8（minify）</span>
          <aicode-switch v-model="store.buildTypeCreator.form.minify" />
        </div>
        <div class="switch-line">
          <span>可调试（debuggable）</span>
          <aicode-switch v-model="store.buildTypeCreator.form.debuggable" />
        </div>
      </div>

      <div class="snippet-box">
        <div class="snippet-head">
          <span class="kk-label">代码预览 · 将插入模块 build 脚本</span>
          <button type="button" class="kk-icon-btn" title="复制片段" aria-label="复制代码片段" @click="store.copyText(store.buildTypeCreator.preview.snippet, '已复制代码片段')">
            <AppIcon name="copy" :size="14" />
          </button>
        </div>
        <pre class="kk-code-block">{{ store.buildTypeCreator.preview.snippet || '加载构建脚本中…' }}</pre>
      </div>

      <p v-if="store.buildTypeCreator.preview.error || store.buildTypeCreator.form.error" class="kk-error-text form-error">
        {{ store.buildTypeCreator.form.error || store.buildTypeCreator.preview.error }}
      </p>
      <aicode-button
        variant="primary"
        class="submit-wide"
        :disabled="!store.buildTypeCreator.preview.ok || !store.buildTypeCreator.preview.snippet || store.buildTypeCreator.form.busy"
        @click="store.buildTypeCreator.submit()"
      >
        {{ store.buildTypeCreator.form.busy ? '正在写入…' : '写入脚本并选择该类型' }}
      </aicode-button>
    </div>
  </aicode-bottom-sheet>

  <aicode-bottom-sheet v-model="store.ui.presetSheet" title="执行方案">
    <div class="sheet-stack">
      <div class="save-scheme">
        <span class="kk-label">把当前变体、任务和参数保存为快捷方案</span>
        <div class="save-row">
          <input v-model="store.schemes.presetForm.name" class="kk-native-input" placeholder="例如：Beta 内测包">
          <aicode-button variant="primary" compact @click="store.schemes.saveCurrent()">保存</aicode-button>
        </div>
        <code class="scheme-cmd kk-mono">{{ store.config.displayCommand }}</code>
      </div>

      <div v-if="store.schemes.list.length > 0" class="scheme-list">
        <span class="kk-label">当前项目的已存方案（{{ store.schemes.list.length }}）</span>
        <div class="kk-row-list">
          <div v-for="preset in store.schemes.list" :key="preset.id" class="scheme-item">
            <button type="button" class="scheme-main" @click="store.schemes.applyPreset(preset)">
              <span class="kk-list-title">{{ preset.name }}</span>
              <span class="kk-list-sub kk-mono">{{ preset.modulePath }} · {{ preset.variantLabel }}</span>
            </button>
            <button type="button" class="kk-icon-btn" aria-label="删除方案" @click="store.schemes.deletePreset(preset)">
              <AppIcon name="trash" :size="15" />
            </button>
          </div>
        </div>
      </div>
      <p v-else class="empty-note">还没有保存方案。调好变体与任务后填个名字保存，下次一键载入。</p>
    </div>
  </aicode-bottom-sheet>

  <aicode-bottom-sheet v-model="store.ui.taskSheet" title="Gradle 任务库">
    <div class="sheet-stack">
      <div class="task-search-row">
        <div class="search-box">
          <AppIcon name="search" :size="16" class="search-icon" />
          <input v-model="query" class="search-input" placeholder="搜索 assemble、bundle、Beta、test…">
        </div>
        <aicode-button variant="primary" compact :disabled="store.exec.running" @click="store.exec.syncTasks()">
          {{ store.exec.taskSyncing ? '同步中…' : '同步' }}
        </aicode-button>
      </div>

      <div v-if="store.exec.taskSyncing" class="sync-banner">
        正在通过 <code>gradlew {{ store.projects.selectedModulePath }}:tasks --all</code> 同步当前模块任务…
      </div>

      <div class="task-meta">
        <span>
          模块 <code class="kk-mono">{{ store.projects.selectedModulePath }}</code> ·
          {{ store.config.selectedTasks.length > 0 ? `已同步 ${store.config.selectedTasks.length} 个任务` : '显示常用任务模板，点「同步」获取完整任务' }}
        </span>
        <span v-if="store.config.selectedTasks.length > 0 && !query">点击任意任务填入自定义执行</span>
      </div>

      <div v-if="displayedTasks.length > 0" class="kk-row-list task-results">
        <button
          v-for="task in displayedTasks"
          :key="task.name"
          type="button"
          class="task-row"
          @click="store.chooseTask(task.name)"
        >
          <span class="task-text">
            <code class="kk-mono">{{ task.name }}</code>
            <small v-if="task.description">{{ task.description }}</small>
          </span>
          <AppIcon name="play" :size="13" class="task-arrow" />
        </button>
      </div>
      <p v-else class="empty-note">没有匹配「{{ query }}」的任务，可换个关键字或直接点击自定义任务输入。</p>

      <p v-if="store.config.selectedTasks.length > displayedTasks.length" class="kk-hint">
        共 {{ store.config.selectedTasks.length }} 个任务，当前显示前 {{ displayedTasks.length }} 个；输入关键字可筛选其余任务。
      </p>
    </div>
  </aicode-bottom-sheet>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from '../AppIcon.vue';
import { useWorkbench } from '../../workbench/context';
import type { TaskInfo } from '../../workbench/domain/types';
import { capitalize } from '../../workbench/domain/modules';

const store = useWorkbench();
const query = ref('');

const suggestionTasks = computed<TaskInfo[]>(() => {
  const module = store.projects.selectedModule;
  const kind = module?.kind || 'kotlin-jvm';
  const v = capitalize(store.config.resolvedVariantName || 'debug');
  const qualify = (task: string) => (!module || module.path === ':' ? task : `${module.path}:${task}`);
  let bare: string[];
  if (kind === 'android-app') {
    bare = [`assemble${v}`, `install${v}`, `bundle${v}`, `test${v}UnitTest`, `lint${v}`, `assembleDebug`, `assembleRelease`, 'clean'];
  } else if (kind === 'android-lib') {
    bare = [`assemble${v}`, `test${v}UnitTest`, `lint${v}`, 'assembleDebug', 'assembleRelease', 'clean'];
  } else {
    bare = ['build', 'test', 'jar', 'check', 'clean'];
    if (store.config.action !== 'run' && module?.plugins.includes('application')) bare.splice(2, 0, 'run');
  }
  return bare.map((task) => ({ name: qualify(task), description: '常用 Gradle 任务模板' }));
});

const displayedTasks = computed<TaskInfo[]>(() => {
  const q = query.value.trim().toLowerCase();
  const synced = store.config.selectedTasks;
  const source = synced.length > 0 ? synced : suggestionTasks.value;
  if (!q) return source.slice(0, 60);
  return source
    .filter((item) => item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q))
    .slice(0, 80);
});
</script>

<style scoped>
.sheet-stack { display: flex; flex-direction: column; gap: 12px; }
.bt-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 10px; }
.bt-form-grid .kk-field { margin-bottom: 10px; }
.switch-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.switch-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 11px; border: 1px solid var(--kk-border); border-radius: 12px; font-size: 12px; }
.snippet-box { display: flex; flex-direction: column; gap: 6px; }
.snippet-head { display: flex; align-items: center; justify-content: space-between; }
.submit-wide { width: 100%; }
.form-error { margin: 0; }

.save-scheme { display: flex; flex-direction: column; gap: 8px; padding: 11px 12px; border-radius: 12px; background: var(--kk-surface-2); }
.save-row { display: flex; align-items: center; gap: 8px; }
.save-row .kk-native-input { flex: 1; min-width: 0; }
.scheme-cmd { color: var(--kk-muted); font-size: 11px; overflow-wrap: anywhere; line-height: 1.5; }
.scheme-list { display: flex; flex-direction: column; gap: 7px; }
.scheme-item { display: flex; align-items: center; padding: 4px 6px 4px 0; border-bottom: 0.5px solid var(--kk-border); }
.scheme-item:last-child { border-bottom: none; }
.scheme-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 8px 12px; border: none; background: transparent; color: var(--kk-text); text-align: left; cursor: pointer; }
.empty-note { margin: 0; padding: 14px; border-radius: 12px; background: var(--kk-surface-2); color: var(--kk-muted); font-size: 12px; line-height: 1.6; }

.task-search-row { display: flex; align-items: center; gap: 8px; }
.search-box { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 12px; border: 1px solid var(--aicode-text-field-border, var(--kk-border)); border-radius: 12px; background: var(--kk-surface); }
.search-icon { flex: none; color: var(--kk-subtle); }
.search-input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--kk-text); font-size: 12.5px; }
.sync-banner { padding: 9px 11px; border-radius: 10px; background: var(--kk-primary-soft); color: var(--kk-primary); font-size: 11.5px; line-height: 1.5; }
.task-meta { display: flex; flex-direction: column; gap: 3px; color: var(--kk-muted); font-size: 11px; }
.task-results { width: 100%; flex: none; }
.task-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 9px 12px; border: none; border-bottom: 0.5px solid var(--kk-border); background: transparent; color: var(--kk-text); text-align: left; cursor: pointer; }
.task-row:last-child { border-bottom: none; }
.task-row:active { background: var(--kk-surface-2); }
.task-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.task-text code { font-size: 12px; overflow-wrap: anywhere; }
.task-text small { color: var(--kk-muted); font-size: 10.5px; line-height: 1.4; }
.task-arrow { flex: none; color: var(--kk-primary); }

@media (max-width: 420px) {
  .bt-form-grid, .switch-pair { grid-template-columns: 1fr; }
  .bt-form-grid { gap: 0; }
}
</style>
