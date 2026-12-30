<template>
  <details v-if="store.schemes.history.length > 0" class="history-box">
    <summary class="history-summary">
      <span class="history-title"><AppIcon name="history" :size="14" />最近执行（{{ store.schemes.history.length }}）</span>
      <AppIcon name="chevron-down" :size="14" class="history-chev" />
    </summary>
    <div class="history-list">
      <div v-for="item in store.schemes.history" :key="item.id" class="history-item">
        <span class="h-dot" :class="`is-${item.status}`" />
        <div class="h-main" @click="store.schemes.applyHistory(item)">
          <strong>{{ item.label }}</strong>
          <small class="kk-mono">{{ formatClock(item.finishedAt) }}<template v-if="item.durationMs !== null"> · {{ formatDuration(item.durationMs) }}</template><template v-if="item.summary"> · {{ item.summary }}</template></small>
        </div>
        <button type="button" class="kk-chip kk-chip-sm" :disabled="store.exec.running" @click="store.schemes.applyHistory(item)">载入</button>
        <button type="button" class="kk-icon-btn rerun-btn" title="重新执行" aria-label="重新执行" :disabled="store.exec.running" @click="store.schemes.rerunHistory(item)">
          <AppIcon name="play" :size="13" />
        </button>
      </div>
    </div>
  </details>
</template>

<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import { formatClock, formatDuration } from '../workbench/domain/output';

const store = useWorkbench();
</script>

<style scoped>
.history-box { border: none; border-radius: var(--kk-radius); background: var(--kk-surface); overflow: hidden; }
.history-summary { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; cursor: pointer; list-style: none; font-size: calc(12px * var(--kk-scale)); color: var(--kk-muted); }
.history-summary::-webkit-details-marker { display: none; }
.history-title { display: inline-flex; align-items: center; gap: 7px; font-weight: 500; }
.history-chev { transition: transform 0.18s ease; }
.history-box[open] .history-chev { transform: rotate(180deg); }
.history-list { border-top: 0.5px solid var(--kk-border); }
.history-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 0.5px solid var(--kk-border); }
.history-item:last-child { border-bottom: none; }
.h-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--kk-subtle); }
.h-dot.is-finished { background: var(--kk-success); }
.h-dot.is-error { background: var(--kk-error); }
.h-dot.is-cancelled { background: var(--kk-warning); }
.h-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; cursor: pointer; }
.h-main strong { font-size: calc(12px * var(--kk-scale)); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.h-main small { color: var(--kk-muted); font-size: calc(10.5px * var(--kk-scale)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rerun-btn { width: 30px; height: 30px; color: var(--kk-primary); }
</style>
