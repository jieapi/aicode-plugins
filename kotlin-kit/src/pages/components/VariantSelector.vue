<template>
  <section class="kk-card variant-card">
    <template v-if="store.config.isAndroidModule">
      <div class="kk-section-head">
        <div class="head-left">
          <h2 class="kk-section-title">构建类型</h2>
          <span v-if="customActive" class="kk-badge kk-badge-primary">自定义变体</span>
        </div>
        <div class="head-actions">
          <button type="button" class="kk-text-btn" :disabled="store.exec.running" @click="toggleCustomEditor">
            <AppIcon name="edit" :size="13" />自定义
          </button>
          <button type="button" class="kk-text-btn" :disabled="store.exec.running" @click="store.openBuildTypeCreator('beta')">
            <AppIcon name="plus" :size="14" />构建类型
          </button>
        </div>
      </div>

      <div class="kk-chip-row bt-chips">
        <button
          v-for="item in store.config.availableBuildTypes"
          :key="item.name"
          type="button"
          class="bt-chip"
          :class="[btClass(item.name), { 'is-selected': !customActive && store.config.buildType === item.name }]"
          :disabled="store.exec.running"
          @click="store.config.selectBuildType(item.name)"
        >
          <span class="bt-dot" />{{ labelFor(item.name) }}
        </button>
      </div>

      <p v-if="store.config.variantSummary" class="kk-hint variant-meta">{{ store.config.variantSummary }}</p>

      <div v-for="group in store.config.dimensionOptions" :key="group.dimension" class="flavor-group">
        <div class="flavor-head">
          <span class="kk-label">Flavor · {{ group.dimension }}</span>
          <span v-if="group.options.length > 4" class="flavor-count">{{ group.options.length }} 个</span>
        </div>
        <div v-if="group.options.length <= 4" class="kk-chip-row">
          <button
            v-for="option in group.options"
            :key="option.value"
            type="button"
            class="kk-chip kk-chip-sm kk-mono"
            :class="{ 'is-active': store.config.flavorsByDimension[group.dimension] === option.value }"
            :disabled="store.exec.running"
            @click="store.config.setFlavor(group.dimension, option.value)"
          >
            {{ option.label }}
          </button>
        </div>
        <select
          v-else
          class="kk-select kk-mono"
          :value="store.config.flavorsByDimension[group.dimension]"
          :disabled="store.exec.running"
          @change="onFlavorSelect(group.dimension, $event)"
        >
          <option v-for="option in group.options" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>

      <div class="variant-target">
        <div class="target-text">
          <span class="target-label">目标变体</span>
          <code class="target-name">{{ store.config.resolvedVariantName }}</code>
          <code v-if="store.config.effectivePackage" class="target-pkg">{{ store.config.effectivePackage }}</code>
        </div>
        <button type="button" class="target-edit-btn" aria-label="编辑完整变体" @click="toggleCustomEditor">
          <AppIcon name="chevron-right" :size="16" />
        </button>
      </div>

      <div v-if="customOpen" class="custom-editor">
        <label class="kk-label" for="kk-custom-variant">完整变体名</label>
        <input
          id="kk-custom-variant"
          v-model="customDraft"
          class="kk-native-input kk-mono"
          placeholder="例如 beta 或 universalBeta"
          @keyup.enter="applyCustom"
        >
        <select v-model="customDraft" class="kk-select kk-mono" aria-label="从已计算变体中选择">
          <option value="" disabled>从已计算的 {{ store.config.variantOptions.length }} 个变体中填入</option>
          <option v-for="item in store.config.variantOptions.slice(0, 80)" :key="item.name" :value="item.name">
            {{ item.name }}（{{ item.flavors.join(' + ') || '无 flavor' }} · {{ item.buildType }}）
          </option>
        </select>
        <div class="kk-btn-row custom-actions">
          <aicode-button variant="primary" compact :disabled="!customDraft.trim()" @click="applyCustom">应用变体</aicode-button>
          <aicode-button compact @click="customOpen = false">取消</aicode-button>
          <span class="kk-hint custom-hint">超出列表的组合可直接输入名称</span>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="kk-section-head jvm-head">
        <div>
          <h2 class="kk-section-title">执行模型</h2>
          <p class="kk-hint jvm-hint">JVM 工程按 Gradle 任务执行；自定义变体主要作用于 Android buildTypes / Flavor</p>
        </div>
        <code class="jvm-tag">JVM · Java {{ store.projects.selectedModule?.config.jvmTarget || '17' }}</code>
      </div>
      <div class="kk-chip-row">
        <button v-if="canRunJvm" type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.config.action === 'run' }" :disabled="store.exec.running" @click="store.runAction('run')">交互运行 run</button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': store.config.action === 'custom' }" :disabled="store.exec.running" @click="store.runAction('custom')">任意自定义任务…</button>
        <button type="button" class="kk-chip kk-chip-sm" @click="store.openTasks()">浏览已同步任务</button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';

const store = useWorkbench();
const customOpen = ref(false);
const customDraft = ref('');

const customActive = computed(() => Boolean(store.config.customVariant.trim()));
const canRunJvm = computed(() => {
  const module = store.projects.selectedModule;
  if (!module || module.kind !== 'kotlin-jvm') return false;
  return module.plugins.includes('application') || module.plugins.length === 0;
});

function labelFor(name: string): string {
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}

function btClass(name: string): string {
  if (name === 'debug') return 'bt-debug';
  if (name === 'release') return 'bt-release';
  if (name === 'beta') return 'bt-beta';
  return 'bt-other';
}

function toggleCustomEditor(): void {
  if (!customOpen.value) customDraft.value = store.config.customVariant || store.config.resolvedVariantName;
  customOpen.value = !customOpen.value;
}

function applyCustom(): void {
  if (store.config.applyCustomVariant(customDraft.value)) customOpen.value = false;
}

function onFlavorSelect(dimension: string, event: Event): void {
  const target = event.target as HTMLSelectElement | null;
  if (target) store.config.setFlavor(dimension, target.value);
}
</script>

<style scoped>
.variant-card {
  margin-bottom: 12px;
  padding: 14px;
}

.head-left,
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bt-chips {
  gap: 8px;
}

.bt-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--kk-capsule);
  color: var(--kk-muted);
  font-size: calc(12.5px * var(--kk-scale));
  font-weight: 400;
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.16s ease, background 0.16s ease;
}

.bt-chip:active:not(:disabled) {
  transform: scale(0.97);
}

.bt-chip:disabled {
  opacity: 0.5;
  cursor: default;
}

.bt-chip.is-selected {
  border-color: transparent;
  background: var(--kk-primary-soft);
  color: var(--kk-primary);
  font-weight: 600;
}

.bt-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.7;
}

.bt-debug .bt-dot { color: var(--kk-success); }
.bt-release .bt-dot { color: var(--kk-primary); }
.bt-beta .bt-dot { color: var(--kk-warning); }
.bt-other .bt-dot { color: var(--kk-muted); }

.variant-meta {
  margin-top: 8px;
}

.flavor-group {
  margin-top: 9px;
  padding-top: 9px;
  border-top: 0.5px solid var(--kk-border);
}

.flavor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 7px;
}

.flavor-count {
  color: var(--kk-subtle);
  font-size: calc(11px * var(--kk-scale));
}

.variant-target {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 12px;
  background: var(--kk-surface-2);
}

.target-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.target-label {
  color: var(--kk-muted);
  font-size: calc(10.5px * var(--kk-scale));
}

.target-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--kk-text);
  font-family: var(--kk-mono);
  font-size: calc(14px * var(--kk-scale));
  font-weight: 600;
}

.target-pkg {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--kk-muted);
  font-family: var(--kk-mono);
  font-size: calc(10.5px * var(--kk-scale));
}

.target-edit-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--kk-muted);
  cursor: pointer;
}

.custom-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 0.5px solid var(--kk-border);
}

.custom-actions {
  flex-wrap: wrap;
}

.custom-hint {
  margin: 0;
  flex: 1;
  min-width: 140px;
}

.jvm-head {
  align-items: flex-start;
}

.jvm-hint {
  margin-top: 4px;
}

.jvm-tag {
  flex: none;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--kk-surface-2);
  color: var(--kk-muted);
  font-family: var(--kk-mono);
  font-size: calc(11px * var(--kk-scale));
}
</style>
