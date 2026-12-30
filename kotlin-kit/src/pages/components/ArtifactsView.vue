<template>
  <div class="artifacts-view">
    <div class="filter-bar">
      <div class="kk-chip-row">
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': !showAll }" @click="showAll = false">
          当前变体 · {{ store.config.resolvedVariantName }}
        </button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': showAll }" @click="showAll = true">
          全部 {{ store.outputs.artifacts.length }}
        </button>
      </div>
      <button type="button" class="kk-icon-btn" aria-label="刷新产物" title="刷新产物" :disabled="store.outputs.artifactsLoading" @click="store.outputs.refreshArtifacts(false)">
        <AppIcon name="refresh" :size="17" :class="{ 'kk-spin': store.outputs.artifactsLoading }" />
      </button>
    </div>

    <p v-if="!showAll && store.outputs.artifacts.length > 0 && !store.outputs.hasExactVariantArtifacts" class="fallback-hint">
      当前变体暂未匹配到同名文件，下面先展示项目已有的全部产物
    </p>

    <div v-if="displayed.length > 0" class="kk-row-list">
      <button
        v-for="item in displayed"
        :key="item.path"
        type="button"
        class="kk-list-row artifact-row"
        @click="store.outputs.openArtifact(item)"
      >
        <span class="file-kind" :class="`kind-${item.extension}`">{{ item.kindLabel }}</span>
        <span class="kk-list-main">
          <span class="kk-list-title kk-mono">{{ item.name }}</span>
          <span class="kk-list-sub kk-mono">{{ relativeDir(item.path) }}</span>
        </span>
        <span class="artifact-size kk-num">{{ formatBytes(item.size) }}</span>
        <AppIcon name="chevron-right" :size="15" class="row-chev" />
      </button>
    </div>

    <div v-else class="kk-card kk-empty">
      <AppIcon name="package" :size="28" class="empty-icon" />
      <strong>{{ store.outputs.artifactsLoading ? '正在查找构建产物…' : '还没有找到 APK / AAR / JAR' }}</strong>
      <p>执行「打包 APK」「打包 AAR」或「打 JAR」后，产物会自动出现在这里。</p>
      <div class="kk-btn-row">
        <aicode-button variant="primary" compact @click="store.setActiveTab('build')">去构建</aicode-button>
        <aicode-button compact @click="store.outputs.refreshArtifacts(false)">刷新目录</aicode-button>
      </div>
    </div>

    <div v-if="store.config.isAndroidModule" class="device-banner">
      <AppIcon name="smartphone" :size="19" class="device-banner-icon" />
      <div class="device-banner-text">
        <strong>安装与设备控制</strong>
        <span>系统安装器免 adb 装包；Shizuku 免配对启动 / 日志 / 卸载</span>
      </div>
      <div class="banner-btns">
        <aicode-button compact @click="store.openDevices()">设备控制</aicode-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import { formatBytes } from '../workbench/domain/output';

const store = useWorkbench();
const showAll = ref(false);
const displayed = computed(() =>
  showAll.value ? store.outputs.artifacts : store.outputs.matchingArtifacts
);

function relativeDir(filePath: string): string {
  const root = store.projects.selectedRoot;
  const rel = root && filePath.startsWith(`${root}/`) ? filePath.slice(root.length + 1) : filePath;
  const slash = rel.lastIndexOf('/');
  return slash >= 0 ? rel.slice(0, slash) : rel;
}


</script>

<style scoped>
.filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.filter-bar .kk-chip-row { flex: 1; min-width: 0; }
.fallback-hint { margin: 0 0 10px; color: var(--kk-muted); font-size: calc(11.5px * var(--kk-scale)); line-height: 1.5; }
.artifact-row { min-height: 60px; }
.file-kind {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 38px; height: 34px; border-radius: 9px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.02em;
  background: var(--kk-surface-2); color: var(--kk-muted);
}
.kind-apk { background: var(--aicode-success-soft, color-mix(in srgb, var(--kk-success) 12%, transparent)); color: var(--kk-success); }
.kind-aab { background: var(--kk-primary-soft); color: var(--kk-primary); }
.kind-jar { background: var(--aicode-warning-soft, color-mix(in srgb, var(--kk-warning) 12%, transparent)); color: var(--kk-warning); }
.artifact-size { flex: none; color: var(--kk-muted); font-size: calc(11.5px * var(--kk-scale)); font-variant-numeric: tabular-nums; }
.row-chev { flex: none; color: var(--kk-subtle); }
.empty-icon { color: var(--kk-subtle); margin-bottom: 2px; }
.kk-empty strong { color: var(--kk-text); font-weight: 600; }
.kk-empty p { margin: 0 0 8px; max-width: 34ch; line-height: 1.6; font-size: calc(12px * var(--kk-scale)); }
.device-banner {
  display: flex; align-items: center; gap: 11px; margin-top: 12px; padding: 12px 13px;
  border: none; border-radius: var(--kk-radius); background: var(--kk-surface);
}
.device-banner-icon { flex: none; color: var(--kk-primary); }
.banner-btns { display: flex; align-items: center; gap: 6px; flex: none; flex-wrap: wrap; justify-content: flex-end; }
.device-banner-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.device-banner-text strong { font-size: calc(13px * var(--kk-scale)); font-weight: 500; }
.device-banner-text span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--kk-muted); font-size: calc(11px * var(--kk-scale)); }
</style>
