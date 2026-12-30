<template>
  <div v-if="hasContent" class="results-wrap">
    <section v-if="store.outputs.diagnostics.length > 0" class="kk-card result-card">
      <div class="kk-section-head result-head">
        <div class="result-title-group">
          <h2 class="kk-section-title">编译诊断</h2>
          <span v-if="errorCount" class="kk-badge kk-badge-error">{{ errorCount }} 错误</span>
          <span v-if="warningCount" class="kk-badge kk-badge-warn">{{ warningCount }} 警告</span>
        </div>
        <button type="button" class="ai-btn" @click="store.exec.fixWithAi()">
          <AppIcon name="sparkles" :size="14" />AI 修复
        </button>
      </div>

      <div class="kk-chip-row diag-filter-row">
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': filter === 'all' }" @click="filter = 'all'">
          全部 {{ store.outputs.diagnostics.length }}
        </button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': filter === 'error' }" :disabled="errorCount === 0" @click="filter = 'error'">
          仅错误 {{ errorCount }}
        </button>
        <span class="diag-tip">点击条目复制绝对位置</span>
      </div>

      <div class="diag-list">
        <button
          v-for="(item, index) in visibleDiagnostics"
          :key="`${item.location}-${index}`"
          type="button"
          class="diag-item"
          :class="`is-${item.severity}`"
          @click="copyDiagnostic(item)"
        >
          <span class="diag-loc kk-mono">{{ item.location }}</span>
          <span class="diag-msg">{{ item.message || '编译诊断（无附加说明）' }}</span>
        </button>
      </div>
      <button v-if="filteredDiagnostics.length > 10" type="button" class="kk-text-btn more-btn" @click="expanded = !expanded">
        {{ expanded ? '收起诊断' : `展开其余 ${filteredDiagnostics.length - 10} 条` }}
      </button>
    </section>

    <section v-if="store.outputs.testReport" class="kk-card result-card">
      <div class="kk-section-head result-head">
        <h2 class="kk-section-title">测试结果</h2>
        <button type="button" class="kk-text-btn" :disabled="store.outputs.testsLoading" @click="reloadTests">
          <AppIcon name="refresh" :size="13" />刷新
        </button>
      </div>
      <div class="test-stats">
        <div class="stat"><strong class="kk-num">{{ store.outputs.testReport.total }}</strong><span>总数</span></div>
        <div class="stat is-ok"><strong class="kk-num">{{ store.outputs.testReport.passed }}</strong><span>通过</span></div>
        <div class="stat" :class="{ 'is-bad': store.outputs.testReport.failures > 0 }"><strong class="kk-num">{{ store.outputs.testReport.failures }}</strong><span>失败</span></div>
        <div class="stat" :class="{ 'is-bad': store.outputs.testReport.errors > 0 }"><strong class="kk-num">{{ store.outputs.testReport.errors }}</strong><span>错误</span></div>
        <div class="stat"><strong class="kk-num">{{ store.outputs.testReport.skipped }}</strong><span>跳过</span></div>
      </div>
      <div v-if="store.outputs.testReport.failed.length > 0" class="failed-tests">
        <div v-for="(test, index) in store.outputs.testReport.failed.slice(0, 12)" :key="index" class="failed-test">
          <code class="kk-mono">{{ test.name }}</code>
          <p>{{ test.message }}<span v-if="test.location">（{{ test.location }}）</span></p>
        </div>
      </div>
      <button v-if="store.outputs.testReport.failed.length > 0" type="button" class="ai-btn ai-btn-block" @click="store.exec.fixWithAi()">
        <AppIcon name="sparkles" :size="14" />让 AI 分析并修复失败测试
      </button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import type { DiagnosticItem } from '../workbench/domain/types';

const store = useWorkbench();
const filter = ref<'all' | 'error'>('all');
const expanded = ref(false);

const errorCount = computed(() => store.outputs.diagnostics.filter((item) => item.severity === 'error').length);
const warningCount = computed(() => store.outputs.diagnostics.filter((item) => item.severity === 'warning').length);
const filteredDiagnostics = computed(() =>
  filter.value === 'error'
    ? store.outputs.diagnostics.filter((item) => item.severity === 'error')
    : store.outputs.diagnostics
);
const visibleDiagnostics = computed(() =>
  expanded.value ? filteredDiagnostics.value : filteredDiagnostics.value.slice(0, 10)
);
const hasContent = computed(() => store.outputs.diagnostics.length > 0 || store.outputs.testReport !== null);

watch(() => store.exec.state.rawOutput, () => { expanded.value = false; });

function copyDiagnostic(item: DiagnosticItem): void {
  const position = `${item.filePath}:${item.line}${item.column ? `:${item.column}` : ''}`;
  void store.copyText(position, '已复制源码绝对位置');
}

function reloadTests(): void {
  const module = store.projects.selectedModule;
  if (!module) return;
  void store.outputs.loadTests(module.dir, store.outputs.expectedDirsForVariant(store.config.resolvedVariantName));
}
</script>

<style scoped>
.results-wrap { margin-bottom: 12px; }
.result-card { margin-bottom: 12px; }
.result-head { margin-bottom: 8px; }
.result-title-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

.ai-btn {
  display: inline-flex; align-items: center; gap: 5px;
  min-height: 30px; padding: 0 10px;
  border: none; border-radius: 999px;
  background: var(--kk-primary-soft); color: var(--kk-primary);
  font-size: calc(12px * var(--kk-scale)); font-weight: 600; cursor: pointer;
}
.ai-btn-block { margin-top: 10px; width: 100%; justify-content: center; min-height: 36px; }

.diag-filter-row { margin-bottom: 8px; }
.diag-tip { margin-left: auto; color: var(--kk-subtle); font-size: calc(10.5px * var(--kk-scale)); }

.diag-list { display: flex; flex-direction: column; gap: 4px; }
.diag-item {
  display: flex; flex-direction: column; gap: 3px; width: 100%;
  padding: 8px 10px; border: none; border-left: 3px solid transparent; border-radius: 8px;
  background: var(--kk-surface-2); color: var(--kk-text); text-align: left; cursor: pointer;
}
.diag-item.is-error { border-left-color: var(--kk-error); }
.diag-item.is-warning { border-left-color: var(--kk-warning); }
.diag-loc { font-size: calc(11px * var(--kk-scale)); color: var(--kk-primary); overflow-wrap: anywhere; }
.is-error .diag-loc { color: var(--kk-error); }
.diag-msg { font-size: calc(12px * var(--kk-scale)); line-height: 1.45; overflow-wrap: anywhere; }
.more-btn { margin-top: 6px; }

.test-stats {
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px;
  padding: 10px 6px; border-radius: 12px; background: var(--kk-capsule); text-align: center;
}
.stat { display: flex; flex-direction: column; gap: 2px; }
.stat strong { font-size: calc(17px * var(--kk-scale)); font-weight: 600; }
.stat span { color: var(--kk-muted); font-size: calc(10.5px * var(--kk-scale)); }
.stat.is-ok strong { color: var(--kk-success); }
.stat.is-bad strong { color: var(--kk-error); }

.failed-tests { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.failed-test { padding: 8px 10px; border-radius: 8px; background: color-mix(in srgb, var(--kk-error) 7%, transparent); }
.failed-test code { display: block; font-size: calc(11px * var(--kk-scale)); overflow-wrap: anywhere; color: var(--kk-text); }
.failed-test p { margin: 4px 0 0; font-size: calc(11.5px * var(--kk-scale)); color: var(--kk-muted); overflow-wrap: anywhere; }
</style>
