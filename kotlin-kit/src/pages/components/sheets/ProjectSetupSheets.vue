<template>
  <aicode-bottom-sheet v-model="store.ui.projectSheet" title="选择 Gradle 项目">
    <div class="sheet-stack">
      <div class="ws-line">
        <span class="ws-path kk-mono">{{ store.workspaceRoot }}</span>
        <button type="button" class="kk-text-btn" :disabled="store.projects.refreshing" @click="store.refresh()">
          <AppIcon name="refresh" :size="13" />扫描
        </button>
      </div>

      <div v-if="store.projects.list.length > 0" class="kk-row-list">
        <button
          v-for="project in store.projects.list"
          :key="project.rootPath"
          type="button"
          class="kk-list-row"
          @click="store.selectProject(project.rootPath)"
        >
          <AppIcon name="layers" :size="18" class="proj-icon" />
          <span class="kk-list-main">
            <span class="kk-list-title">{{ project.name }}</span>
            <span class="kk-list-sub kk-mono">{{ relRoot(project.rootPath) }} · {{ project.modules.length }} 模块{{ project.hasWrapper ? '' : ' · 无 Wrapper' }}</span>
          </span>
          <AppIcon v-if="project.rootPath === store.projects.selectedRoot" name="check" :size="18" class="selected-check" />
          <span v-else class="kind-tag">{{ projectBadge(project) }}</span>
        </button>
      </div>

      <p v-else class="empty-note">当前工作区尚未发现带 <code>settings.gradle</code> 或 <code>gradlew</code> 的项目。</p>

    </div>
  </aicode-bottom-sheet>

  <aicode-bottom-sheet v-model="store.ui.createSheet" title="新建 Kotlin / Android 项目">
    <div class="sheet-stack">
      <div class="template-list">
        <button
          v-for="item in templates"
          :key="item.value"
          type="button"
          class="template-item"
          :class="{ 'is-active': store.createFlow.form.template === item.value }"
          @click="store.createFlow.setTemplate(item.value)"
        >
          <AppIcon :name="item.icon" :size="20" class="tpl-icon" />
          <span class="tpl-text">
            <strong>{{ item.title }}</strong>
            <small>{{ item.desc }}</small>
          </span>
          <AppIcon v-if="store.createFlow.form.template === item.value" name="check" :size="17" class="selected-check" />
        </button>
      </div>

      <div class="kk-field">
        <label class="kk-label">项目名 / 目录名</label>
        <input v-model="store.createFlow.form.name" class="kk-native-input kk-mono" placeholder="kotlin-app">
      </div>
      <div class="kk-field">
        <label class="kk-label">包名{{ store.createFlow.form.template === 'android' ? '' : '（可选）' }}</label>
        <input v-model="store.createFlow.form.packageName" class="kk-native-input kk-mono" placeholder="com.example.app">
      </div>

      <template v-if="store.createFlow.form.template === 'android'">
        <div class="sdk-grid">
          <div class="kk-field">
            <label class="kk-label">compileSdk</label>
            <select v-model="store.createFlow.form.compileSdk" class="kk-select kk-mono">
              <option v-for="api in sdkOptions" :key="api" :value="api">android-{{ api }}</option>
            </select>
          </div>
          <div class="kk-field">
            <label class="kk-label">minSdk</label>
            <input v-model.number="store.createFlow.form.minSdk" type="number" min="1" class="kk-native-input kk-mono">
          </div>
        </div>

      </template>

      <div v-if="store.createFlow.form.rootEmpty" class="switch-row">
        <div class="switch-text">
          <strong>创建到工作区根目录</strong>
          <span>当前工作区除元数据外为空</span>
        </div>
        <aicode-switch v-model="store.createFlow.form.createAtRoot" />
      </div>

      <div class="target-dir kk-mono">目标位置：{{ targetPreview }}</div>
      <p v-if="store.createFlow.form.template === 'android'" class="kk-hint">
        <template v-if="store.envInfo.sdkDir">已识别 SDK：<code>{{ store.envInfo.sdkDir }}</code>，将自动写入 <code>local.properties</code>。</template>
        <template v-else>暂未识别 Android SDK，创建后可在「环境」页配置路径。</template>
      </p>
      <p v-if="store.createFlow.form.error" class="kk-error-text form-error">{{ store.createFlow.form.error }}</p>

      <aicode-button variant="primary" class="submit-wide" :disabled="store.createFlow.form.busy" @click="submitCreate">
        {{ store.createFlow.form.busy ? '正在写入模板与 Wrapper…' : '创建项目' }}
      </aicode-button>
    </div>
  </aicode-bottom-sheet>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../AppIcon.vue';
import { useWorkbench } from '../../workbench/context';
import type { GradleProject, TemplateKind } from '../../workbench/domain/types';

const store = useWorkbench();

const templates: Array<{ value: TemplateKind; title: string; desc: string; icon: string }> = [
  { value: 'android', title: 'Android 应用', desc: '标准 Kotlin 工程（debug / release），自带 Gradle Wrapper', icon: 'smartphone' },
  { value: 'app', title: 'Kotlin 控制台应用', desc: 'JVM application、main 函数与 kotlin.test 测试', icon: 'terminal' },
  { value: 'library', title: 'Kotlin JVM 库', desc: '纯库工程（无 main），适合组件或算法模块', icon: 'package' }
];

const sdkOptions = computed(() => store.envInfo.platforms.length > 0 ? store.envInfo.platforms : ['36']);

const targetPreview = computed(() =>
  store.createFlow.form.createAtRoot && store.createFlow.form.rootEmpty
    ? store.workspaceRoot
    : `${store.workspaceRoot}/${store.createFlow.form.name.trim() || '…'}`
);

function relRoot(path: string): string {
  const ws = store.workspaceRoot;
  if (path === ws) return '.';
  return path.startsWith(`${ws}/`) ? path.slice(ws.length + 1) : path;
}

function projectBadge(project: GradleProject): string {
  const kinds = project.modules.map((module) => module.kind);
  if (kinds.includes('android-app')) return 'Android';
  if (kinds.includes('android-lib')) return 'Android Lib';
  if (kinds.some((kind) => kind === 'kotlin-jvm' || kind === 'java-jvm')) return 'JVM';
  return 'Gradle';
}

function submitCreate(): void {
  void store.createFlow.submit(store.envInfo.platforms);
}
</script>

<style scoped>
.sheet-stack { display: flex; flex-direction: column; gap: 12px; }
.ws-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ws-path { flex: 1; min-width: 0; color: var(--kk-muted); font-size: 11px; overflow-wrap: anywhere; }
.proj-icon { flex: none; color: var(--kk-primary); }
.selected-check { flex: none; color: var(--kk-primary); }
.kind-tag { flex: none; color: var(--kk-muted); font-size: 11px; }
.empty-note { margin: 4px 0; padding: 14px; border-radius: 12px; background: var(--kk-surface-2); color: var(--kk-muted); font-size: 12.5px; line-height: 1.6; }

.template-list { display: flex; flex-direction: column; gap: 7px; }
.template-item {
  display: flex; align-items: center; gap: 11px; width: 100%; padding: 11px 12px;
  border: 1px solid var(--kk-border); border-radius: 12px; background: var(--kk-surface); color: var(--kk-text); text-align: left; cursor: pointer;
}
.template-item.is-active { border-color: color-mix(in srgb, var(--kk-primary) 40%, transparent); background: var(--kk-primary-soft); }
.tpl-icon { flex: none; color: var(--kk-primary); }
.tpl-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.tpl-text strong { font-size: 13.5px; font-weight: 600; }
.tpl-text small { color: var(--kk-muted); font-size: 11.5px; line-height: 1.45; }

.sdk-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px; }
.sdk-grid .kk-field { margin-bottom: 0; }
.switch-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 12px; border: 1px solid var(--kk-border); border-radius: 12px; background: var(--kk-surface);
}
.switch-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.switch-text strong { font-size: 12.5px; font-weight: 600; }
.switch-text span { color: var(--kk-muted); font-size: 11px; line-height: 1.5; }
.target-dir { padding: 8px 10px; border-radius: 9px; background: var(--kk-surface-2); color: var(--kk-muted); font-size: 11px; overflow-wrap: anywhere; }
.form-error { margin: 0; }
.submit-wide { width: 100%; margin-top: 2px; }
</style>
