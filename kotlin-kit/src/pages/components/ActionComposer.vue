<template>
  <section class="kk-card action-card">
    <div class="kk-section-head">
      <h2 class="kk-section-title">执行行为</h2>
      <div class="head-links">
        <button type="button" class="kk-text-btn" @click="store.openTasks()">
          <AppIcon name="search" :size="13" />任务库
        </button>
        <button type="button" class="kk-text-btn" :disabled="store.exec.running" @click="store.schemes.openSaver()">
          <AppIcon name="bookmark" :size="13" />方案
        </button>
      </div>
    </div>

    <div v-if="store.schemes.list.length > 0" class="preset-strip">
      <span class="preset-label">方案</span>
      <div class="preset-chips">
        <button
          v-for="preset in store.schemes.list.slice(0, 6)"
          :key="preset.id"
          type="button"
          class="kk-chip kk-chip-sm preset-chip"
          :title="preset.variantLabel"
          :disabled="store.exec.running"
          @click="store.schemes.applyPreset(preset)"
        >
          {{ preset.name }}
        </button>
      </div>
      <button type="button" class="kk-text-btn" @click="feedbackOpenPresetList">管理</button>
    </div>

    <div class="action-grid">
      <button
        v-for="item in actionItems"
        :key="item.id"
        type="button"
        class="action-tile"
        :class="{ 'is-active': store.config.action === item.id }"
        :disabled="store.exec.running"
        @click="store.runAction(item.id)"
      >
        <AppIcon :name="item.icon" :size="18" />
        <span>{{ item.label }}</span>
      </button>
    </div>

    <div class="kk-chip-row utility-chips">
      <button
        v-if="!hasCleanTile"
        type="button"
        class="kk-chip kk-chip-sm"
        :class="{ 'is-active': store.config.action === 'clean' }"
        :disabled="store.exec.running"
        @click="store.runAction('clean')"
      >
        <AppIcon name="broom" :size="13" />clean
      </button>
      <button
        type="button"
        class="kk-chip kk-chip-sm"
        :class="{ 'is-active': store.config.action === 'custom' }"
        :disabled="store.exec.running"
        @click="store.runAction('custom')"
      >
        <AppIcon name="terminal" :size="13" />自定义任务
      </button>
      <button
        type="button"
        class="kk-chip kk-chip-sm"
        :disabled="store.exec.running"
        @click="store.exec.syncTasks()"
      >
        <AppIcon name="refresh" :size="13" :class="{ 'kk-spin': store.exec.taskSyncing }" />同步任务
      </button>
    </div>

    <div v-if="store.config.action === 'install' || store.config.action === 'install-run'" class="install-method-box">
      <div class="kk-chip-row">
        <span class="kk-label method-label">安装方式</span>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.config.options.installMethod === 'system' }" :disabled="store.exec.running" @click="store.config.setInstallMethod('system')">
          系统安装器
        </button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.config.options.installMethod === 'shizuku' }" :disabled="store.exec.running" @click="store.config.setInstallMethod('shizuku')">
          Shizuku
        </button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.config.options.installMethod === 'gradle' }" :disabled="store.exec.running" @click="store.config.setInstallMethod('gradle')">
          Gradle install
        </button>
      </div>
      <p class="kk-hint method-hint">{{ installMethodHint }}</p>
    </div>

    <div v-if="store.config.action === 'custom'" class="custom-tasks-box">
      <label class="kk-label" for="kk-custom-tasks">Gradle 任务（多个任务用空格分隔，支持 :模块:任务）</label>
      <textarea
        id="kk-custom-tasks"
        class="kk-native-textarea"
        :value="store.config.customTasks"
        placeholder="例如：clean :app:assembleUniversalBeta&#10;或：checkMigrations"
        :disabled="store.exec.running"
        @input="onCustomTasksInput"
      />
      <p class="kk-hint">任务名只允许字母、数字、_、- 与模块分隔符 :；Shell 参数不会被拼接执行</p>
    </div>

    <div v-if="showTestFilter" class="inline-option-field">
      <label class="kk-label">测试过滤（可选，自动转为 --tests）</label>
      <input
        class="kk-native-input kk-mono kk-input-sm"
        :value="store.config.options.testFilter"
        placeholder="例如 *MainTest* 或 com.example.FooTest"
        @input="onTestFilterInput"
      >
    </div>

    <div v-if="store.config.action === 'run'" class="inline-option-field">
      <label class="kk-label">程序运行参数（可选，传给 --args）</label>
      <input
        class="kk-native-input kk-mono kk-input-sm"
        :value="store.config.options.programArgs"
        placeholder="例如 hello --verbose"
        @input="onProgramArgsInput"
      >
    </div>

    <div class="option-chips">
      <button
        v-for="item in mainToggles"
        :key="item.key"
        type="button"
        class="kk-chip kk-chip-sm opt-chip"
        :class="{ 'is-active': store.config.options[item.key] }"
        @click="store.config.toggleOption(item.key)"
      >
        {{ item.label }}
      </button>
      <button type="button" class="kk-chip kk-chip-sm opt-more" :class="{ 'is-active': advancedOpen }" @click="advancedOpen = !advancedOpen">
        <AppIcon name="sliders" :size="12" />高级
      </button>
    </div>

    <div v-if="advancedOpen" class="advanced-box">
      <div class="kk-chip-row option-chips-inner">
        <button
          v-for="item in extraToggles"
          :key="item.key"
          type="button"
          class="kk-chip kk-chip-sm opt-chip"
          :class="{ 'is-active': store.config.options[item.key] }"
          @click="store.config.toggleOption(item.key)"
        >
          {{ item.label }}
        </button>
      </div>
      <label class="kk-label" for="kk-extra-args">附加 Gradle 参数（自动按 token 转义）</label>
      <input
        id="kk-extra-args"
        class="kk-native-input kk-mono kk-input-sm"
        :value="store.config.extraArgs"
        placeholder="--offline -Pkey=value"
        @input="onExtraArgsInput"
      >
    </div>

    <div class="cmd-preview">
      <code>{{ store.config.displayCommand }}</code>
      <button type="button" class="kk-icon-btn cmd-copy" title="复制命令" aria-label="复制命令" @click="store.copyText(store.config.displayCommand, '已复制命令')">
        <AppIcon name="copy" :size="14" />
      </button>
    </div>

    <p v-if="store.config.plan.error" class="kk-error-text plan-error">{{ store.config.plan.error }}</p>
    <div v-if="store.config.runner.kind === 'missing'" class="runner-missing">
      <span>未找到项目 Wrapper，也没有系统 Gradle</span>
      <button type="button" class="kk-chip kk-chip-sm" @click="fixWrapper">补齐 Wrapper</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import type { ActionId } from '../workbench/domain/types';

type ToggleKey =
  | 'cleanFirst' | 'offline' | 'noDaemon' | 'stacktrace' | 'info' | 'rerunTasks' | 'refreshDependencies';

const store = useWorkbench();
const advancedOpen = ref(false);

const mainToggles: Array<{ key: ToggleKey; label: string }> = [
  { key: 'cleanFirst', label: '先 clean' },
  { key: 'offline', label: '离线' },
  { key: 'noDaemon', label: '无守护进程' },
  { key: 'stacktrace', label: '失败堆栈' }
];

const extraToggles: Array<{ key: ToggleKey; label: string }> = [
  { key: 'rerunTasks', label: '强制重跑' },
  { key: 'info', label: '--info' },
  { key: 'refreshDependencies', label: '刷新依赖缓存' }
];

const actionItems = computed<Array<{ id: ActionId; label: string; icon: string }>>(() => {
  const kind = store.projects.selectedModule?.kind || 'unknown';
  if (kind === 'android-app') {
    return [
      { id: 'build', label: '打包 APK', icon: 'package' },
      { id: 'install', label: '安装', icon: 'smartphone' },
      { id: 'install-run', label: '装并启动', icon: 'zap' },
      { id: 'bundle', label: 'Bundle', icon: 'box' },
      { id: 'test', label: '单元测试', icon: 'flask' },
      { id: 'lint', label: 'Lint', icon: 'shield' }
    ];
  }
  if (kind === 'android-lib') {
    return [
      { id: 'build', label: '打包 AAR', icon: 'package' },
      { id: 'test', label: '单元测试', icon: 'flask' },
      { id: 'lint', label: 'Lint', icon: 'shield' },
      { id: 'clean', label: '清理', icon: 'broom' }
    ];
  }
  const module = store.projects.selectedModule;
  const canRun = kind === 'kotlin-jvm' && (module?.plugins.includes('application') || (module?.plugins.length ?? 0) === 0);
  const items: Array<{ id: ActionId; label: string; icon: string }> = [
    { id: 'build', label: '构建', icon: 'hammer' }
  ];
  if (canRun) items.push({ id: 'run', label: '运行', icon: 'play' });
  items.push(
    { id: 'test', label: '测试', icon: 'flask' },
    { id: 'package', label: '打 JAR', icon: 'package' },
    { id: 'lint', label: '检查', icon: 'shield' },
    { id: 'clean', label: '清理', icon: 'broom' }
  );
  return items;
});

const hasCleanTile = computed(() => actionItems.value.some((item) => item.id === 'clean'));
const installMethodHint = computed(() => {
  const method = store.config.options.installMethod;
  if (method === 'shizuku') return '先 assemble 打包，再通过 Shizuku 推送 APK 执行 pm install：免配对、不走系统安装器，可避开 ROM 安装器对调试包的拦截';
  if (method === 'gradle') return '直接执行 Gradle install 任务，需要当前环境可通过 adb 连接设备';
  return '先执行 assemble 打包，成功后拉起手机系统安装器（远程工程 APK 自动下载到本地）';
});
const showTestFilter = computed(() =>
  store.config.action === 'test' ||
  (store.config.action === 'custom' && store.config.plan.expectedTestDirs.length > 0)
);

function feedbackOpenPresetList(): void {
  store.schemes.openSaver();
}

function fixWrapper(): void {
  void store.files.ensureWrapper(store.projects.selectedRoot, store.projects.selected?.gradleVersion || '');
}

function onCustomTasksInput(event: Event): void {
  store.config.customTasks = (event.target as HTMLTextAreaElement).value;
  store.config.persist();
}

function onExtraArgsInput(event: Event): void {
  store.config.setOptionText('extraArgs', (event.target as HTMLInputElement).value);
}

function onTestFilterInput(event: Event): void {
  store.config.setOptionText('testFilter', (event.target as HTMLInputElement).value);
}

function onProgramArgsInput(event: Event): void {
  store.config.setOptionText('programArgs', (event.target as HTMLInputElement).value);
}
</script>

<style scoped>
.action-card {
  margin-bottom: 12px;
  padding: 14px;
}

.head-links {
  display: flex;
  align-items: center;
  gap: 10px;
}

.preset-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -2px 0 12px;
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--kk-capsule);
}

.preset-label {
  flex: none;
  color: var(--kk-muted);
  font-size: calc(11px * var(--kk-scale));
}

.preset-chips {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}

.preset-chip {
  flex: none;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: inline-block;
  line-height: 30px;
  padding-top: 0;
  padding-bottom: 0;
}

.action-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.action-tile {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  padding: 6px 5px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: var(--kk-capsule);
  color: var(--kk-text);
  font-size: calc(12.5px * var(--kk-scale));
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.16s ease, color 0.16s ease;
}

.action-tile:active:not(:disabled) {
  transform: scale(0.97);
}

.action-tile:disabled {
  opacity: 0.5;
  cursor: default;
}

.action-tile.is-active {
  border-color: transparent;
  background: var(--kk-primary-soft);
  color: var(--kk-primary);
  font-weight: 600;
}

.utility-chips {
  margin-top: 9px;
}

.install-method-box { margin-top: 10px; }
.method-label { margin-right: 2px; }
.method-hint { margin-top: 5px; }

.custom-tasks-box,
.inline-option-field {
  margin-top: 11px;
}

.kk-input-sm {
  min-height: 38px !important;
  font-size: calc(12px * var(--kk-scale)) !important;
}

.option-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 11px;
}

.opt-chip {
  font-weight: 400;
}

.opt-chip.is-active {
  font-weight: 500;
}

.opt-more {
  margin-left: auto;
}

.advanced-box {
  margin-top: 10px;
  padding: 10px;
  border-radius: 12px;
  background: var(--kk-surface-2);
}

.option-chips-inner {
  margin-bottom: 10px;
}

.cmd-preview {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 12px;
  padding: 10px 10px 10px 12px;
  border: none;
  border-radius: 10px;
  background: var(--kk-surface-2);
}

.cmd-preview code {
  flex: 1;
  min-width: 0;
  color: var(--kk-text);
  font-family: var(--kk-mono);
  font-size: calc(11px * var(--kk-scale));
  line-height: 1.55;
  overflow-wrap: anywhere;
  word-break: break-all;
}

.cmd-copy {
  width: 28px;
  height: 28px;
  margin-top: -3px;
}

.plan-error {
  margin: 8px 0 0;
}

.runner-missing {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--kk-warning) 10%, transparent);
  color: var(--kk-warning);
  font-size: calc(11.5px * var(--kk-scale));
}

@media (min-width: 680px) {
  .action-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
