<template>
  <div class="build-view">
    <div v-if="store.projects.initialLoading && !store.projects.selectedModule" class="kk-card first-skeleton">
      <div class="sk-head"><span class="sk-bar w-40" /><span class="sk-bar w-20" /></div>
      <div class="sk-row"><span class="sk-chip" /><span class="sk-chip" /><span class="sk-chip" /></div>
      <div class="sk-bar sk-block w-90" />
      <div class="sk-grid"><span class="sk-cell" /><span class="sk-cell" /><span class="sk-cell" /><span class="sk-cell" /><span class="sk-cell" /><span class="sk-cell" /></div>
    </div>

    <template v-else>
      <div class="build-grid kk-two-col">
        <VariantSelector />
        <ActionComposer />
      </div>
      <RunResults />
      <RunConsole />
      <HistoryList />
    </template>
  </div>
</template>

<script setup lang="ts">
import VariantSelector from './VariantSelector.vue';
import ActionComposer from './ActionComposer.vue';
import RunResults from './RunResults.vue';
import RunConsole from './RunConsole.vue';
import HistoryList from './HistoryList.vue';
import { useWorkbench } from '../workbench/context';

const store = useWorkbench();
</script>

<style scoped>
.first-skeleton { display: flex; flex-direction: column; gap: 12px; padding: 14px; }
.sk-head, .sk-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sk-row { justify-content: flex-start; }
.sk-bar, .sk-chip, .sk-cell {
  display: inline-block; border-radius: 8px;
  background: color-mix(in srgb, var(--kk-muted) 12%, transparent);
  animation: sk-pulse 1.2s ease-in-out infinite alternate;
}
.sk-bar { height: 12px; }
.sk-chip { width: 68px; height: 34px; }
.sk-block { height: 38px; border-radius: 10px; }
.sk-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.sk-cell { height: 38px; border-radius: 10px; }
.w-20 { width: 20%; }
.w-40 { width: 40%; }
.w-90 { width: 90%; }
@keyframes sk-pulse { from { opacity: 0.45; } to { opacity: 1; } }
</style>
