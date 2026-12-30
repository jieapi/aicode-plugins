<template>
  <aicode-bottom-sheet v-model="store.ui.fileSheet" :title="store.files.fileEditor.title || '配置文件'">
    <div class="sheet-stack">
      <div class="file-meta">
        <code class="kk-mono file-path">{{ store.files.fileEditor.path }}</code>
        <span v-if="store.files.dirty" class="kk-badge kk-badge-warn">未保存</span>
        <span v-else class="kk-badge">已同步</span>
      </div>

      <p v-if="store.files.fileEditor.notice" class="kk-error-text form-error">{{ store.files.fileEditor.notice }}</p>
      <div v-if="store.files.fileEditor.loading" class="loading-box">正在读取文件…</div>
      <textarea
        v-else
        v-model="store.files.fileEditor.content"
        class="code-editor kk-mono"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        aria-label="文件内容编辑器"
      />

      <div class="file-actions">
        <aicode-button variant="primary" compact :disabled="!store.files.dirty || store.files.fileEditor.saving || store.files.fileEditor.loading" @click="store.files.saveFile()">
          {{ store.files.fileEditor.saving ? '保存中…' : '保存修改' }}
        </aicode-button>
        <aicode-button compact @click="reloadFile">重新读取磁盘</aicode-button>
        <aicode-button compact @click="store.copyText(store.files.fileEditor.content, '已复制全文')">复制全文</aicode-button>
      </div>
      <p class="kk-hint">保存前会检查磁盘文件是否被外部改动；保存后如出现意外可用页面顶部「撤销」恢复。</p>
    </div>
  </aicode-bottom-sheet>

  <aicode-bottom-sheet v-model="store.ui.envSheet" title="Kotlin / Android 构建环境">
    <div class="sheet-stack">
      <div class="env-status-banner" :data-state="store.environment.badgeState">
        <span class="kk-dot" />
        <strong>{{ store.environment.badgeText }}</strong>
        <span class="env-arch kk-mono">{{ store.envInfo.arch }}</span>
      </div>

      <div class="kk-row-list env-list">
        <div v-for="row in envRows" :key="row.label" class="env-row">
          <span class="env-label">{{ row.label }}</span>
          <code class="env-value kk-mono">{{ row.value }}</code>
        </div>
      </div>

      <div class="kk-btn-row">
        <aicode-button variant="primary" compact :disabled="store.environment.checking" @click="store.environment.refresh(true)">
          {{ store.environment.checking ? '检测中…' : '重新检测环境' }}
        </aicode-button>
      </div>

      <div class="sdk-path-box">
        <label class="kk-label">Android SDK 路径（写入当前项目 local.properties）</label>
        <div class="sdk-input-row">
          <input v-model="sdkDraft" class="kk-native-input kk-mono" placeholder="/root/android/sdk">
          <aicode-button variant="primary" compact :disabled="!sdkDraft.trim() || !store.projects.selected" @click="saveSdkPath">写入</aicode-button>
        </div>
      </div>

      <div v-if="envWarnings.length > 0" class="warn-list">
        <div v-for="(warning, i) in envWarnings" :key="i" class="warn-item">
          <AppIcon name="alert" :size="15" />
          <span>{{ warning }}</span>
        </div>
      </div>
    </div>
  </aicode-bottom-sheet>

  <aicode-dialog
    v-model="store.confirmState.open"
    :title="store.confirmState.title"
    :message="store.confirmState.message"
    :confirm-text="store.confirmState.confirmText"
    cancel-text="取消"
    @confirm="store.resolveConfirm(true)"
    @cancel="store.resolveConfirm(false)"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from '../AppIcon.vue';
import { useWorkbench } from '../../workbench/context';

const store = useWorkbench();
const sdkDraft = ref('');

watch(() => store.ui.envSheet, (open) => {
  if (open) sdkDraft.value = store.envInfo.sdkDir || store.envInfo.localSdkDir;
});

const envRows = computed(() => {
  const env = store.envInfo;
  return [
    { label: 'Java', value: env.javaVersionLine || '未检测到' },
    { label: 'JAVA_HOME', value: env.javaHome || '未识别' },
    { label: 'Android SDK', value: env.sdkDir || '未检测到' },
    { label: 'Platforms', value: env.platforms.length ? env.platforms.map((v) => `android-${v}`).join(', ') : '未安装' },
    { label: 'Build Tools', value: env.buildTools.join(', ') || '未安装' },
    { label: 'ADB', value: env.adbPath || '未找到' },
    { label: 'local.properties', value: env.hasLocalProperties ? (env.localSdkDir ? `sdk.dir=${env.localSdkDir}` : '存在，未设 sdk.dir') : '未创建' }
  ];
});

const envWarnings = computed(() => {
  const env = store.envInfo;
  const warnings: string[] = [];
  if (!env.javaPresent) warnings.push('未检测到 Java：请在 AiCode 终端执行 aicode，选择「Kotlin / Android 开发」安装 JDK。');
  else if (env.javaMajor !== null && env.javaMajor < 17) warnings.push(`当前 JDK 主版本为 ${env.javaMajor}，现代 AGP / Gradle 构建需要 JDK 17 或更高版本。`);
  if (store.config.isAndroidModule && !env.sdkDir) warnings.push('未找到 Android SDK：可手动填写 SDK 绝对路径并写入 local.properties，Gradle 运行时也会自动带上 ANDROID_HOME。');
  if (store.config.isAndroidModule && env.sdkDir && !env.hasLocalProperties) warnings.push('当前项目还没有 local.properties：虽然运行命令已注入 ANDROID_HOME，建议写入 sdk.dir 方便其它工具与 IDE 识别。');
  if (env.isArm64 && env.sdkDir && !env.hasAapt2Override) warnings.push('ARM64 容器未检测到 aapt2FromMavenOverride：如果报 aapt2 无法执行，请通过终端 aicode 环境安装工具完成 ARM64 二进制替换与全局配置。');
  return warnings;
});

async function reloadFile(): Promise<void> {
  if (store.files.dirty) {
    const ok = await store.askConfirm({
      title: '放弃未保存的修改？',
      message: '将重新从磁盘读取文件内容，当前编辑区未保存的改动会被丢弃。',
      confirmText: '重新读取'
    });
    if (!ok) return;
  }
  void store.files.openFile(store.files.fileEditor.path, store.files.fileEditor.title, true);
}

function saveSdkPath(): void {
  void store.environment.writeLocalSdkProperties(sdkDraft.value).then(() => {
    sdkDraft.value = store.envInfo.localSdkDir || sdkDraft.value;
  });
}
</script>

<style scoped>
.sheet-stack { display: flex; flex-direction: column; gap: 12px; }
.file-meta { display: flex; align-items: center; gap: 8px; }
.file-path { flex: 1; min-width: 0; color: var(--kk-muted); font-size: 11px; overflow-wrap: anywhere; }
.loading-box { padding: 30px; text-align: center; color: var(--kk-muted); font-size: 12px; background: var(--kk-surface-2); border-radius: 10px; }
.code-editor {
  width: 100%; min-height: min(54vh, 520px); margin: 0; padding: 12px;
  border: 1px solid var(--aicode-text-field-border, var(--kk-border)); border-radius: 12px; outline: none;
  background: color-mix(in srgb, var(--kk-surface-2) 70%, var(--kk-surface));
  color: var(--kk-text); font-size: 11.5px; line-height: 1.55;
  white-space: pre; overflow: auto; tab-size: 4; resize: vertical;
}
.code-editor:focus { border-color: var(--kk-primary); }
.file-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.form-error { margin: 0; }

.env-status-banner { display: flex; align-items: center; gap: 8px; padding: 11px 12px; border-radius: 12px; background: var(--kk-primary-soft); color: var(--kk-primary); font-size: 13px; }
.env-status-banner[data-state="warn"] { background: color-mix(in srgb, var(--kk-warning) 12%, transparent); color: var(--kk-warning); }
.env-status-banner[data-state="error"] { background: color-mix(in srgb, var(--kk-error) 12%, transparent); color: var(--kk-error); }
.env-arch { margin-left: auto; font-size: 11px; opacity: 0.8; }
.env-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 10px 12px; border-bottom: 0.5px solid var(--kk-border); }
.env-row:last-child { border-bottom: none; }
.env-label { flex: none; color: var(--kk-muted); font-size: 12px; }
.env-value { min-width: 0; text-align: right; font-size: 11px; overflow-wrap: anywhere; }
.sdk-path-box { display: flex; flex-direction: column; gap: 7px; }
.sdk-input-row { display: flex; align-items: center; gap: 8px; }
.sdk-input-row input { flex: 1; min-width: 0; }
.warn-list { display: flex; flex-direction: column; gap: 8px; }
.warn-item { display: flex; align-items: flex-start; gap: 8px; padding: 10px 11px; border-radius: 10px; background: color-mix(in srgb, var(--kk-warning) 10%, transparent); color: var(--kk-text); font-size: 11.5px; line-height: 1.55; }
.warn-item svg { flex: none; margin-top: 2px; color: var(--kk-warning); }
</style>
