<template>
  <div v-if="visible" class="dock-shell" :class="{ 'dock-mini': isMini }">
    <div v-if="store.exec.running" class="progress-track"><span class="progress-bar" /></div>
    <div class="dock-inner">
      <button v-if="!isMini" type="button" class="status-block" @click="scrollToConsole">
        <span class="status-line">
          <span class="status-dot" :class="`is-${store.exec.state.status}`" />
          <strong>{{ statusTitle }}</strong>
        </span>
        <small class="status-sub">{{ statusSub }}</small>
      </button>

      <div v-else class="mini-info" @click="goToBuild">
        <span class="status-dot is-running" />
        <span class="mini-label">{{ store.exec.state.label || '任务运行中' }}</span>
        <span class="mini-elapsed kk-num">{{ elapsedText }}</span>
      </div>

      <div class="dock-actions">
        <template v-if="store.exec.running">
          <button v-if="isMini" type="button" class="mini-view-btn" @click="goToBuild">查看</button>
          <button type="button" class="stop-btn" @click="store.exec.stop()">
            <AppIcon name="stop" :size="13" />停止
          </button>
        </template>
        <template v-else-if="!isMini">
          <button
            type="button"
            class="run-btn"
            :disabled="!store.projects.selected || store.projects.initialLoading || !store.config.plan.valid"
            @click="store.exec.startRun()"
          >
            <AppIcon name="play" :size="13" />{{ ctaText }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import { formatDuration } from '../workbench/domain/output';

const store = useWorkbench();

const isMini = computed(() => store.activeTab !== 'build');
const visible = computed(() => !isMini.value || store.exec.running);

const statusTitle = computed(() => {
  switch (store.exec.state.status) {
    case 'running': return store.exec.taskSyncing ? '正在同步任务' : '运行中';
    case 'finished': return '已完成';
    case 'error': return store.exec.state.exitCode ? `失败 · 退出码 ${store.exec.state.exitCode}` : '未完成（见日志）';
    case 'cancelled': return '已停止';
    default: return '就绪';
  }
});

const elapsedText = computed(() => formatDuration(store.exec.state.elapsedMs));

const statusSub = computed(() => {
  if (store.exec.running || (store.exec.state.status !== 'idle' && store.exec.state.label)) {
    return `${store.exec.state.label}${elapsedText.value ? ` · ${elapsedText.value}` : ''}`;
  }
  return store.config.plan.valid ? `目标 ${store.config.resolvedVariantName || store.config.plan.label}` : store.config.plan.error;
});

const ctaText = computed(() => {
  switch (store.config.action) {
    case 'build': return store.config.isAndroidModule ? '打包' : '构建';
    case 'install': return '安装';
    case 'install-run': return '装并启动';
    case 'bundle': return 'Bundle';
    case 'test': return '测试';
    case 'lint': return '检查';
    case 'clean': return '清理';
    case 'run': return '运行';
    case 'package': return '打 JAR';
    default: return '执行';
  }
});

function goToBuild(): void {
  store.setActiveTab('build');
  window.setTimeout(scrollToConsole, 50);
}

function scrollToConsole(): void {
  const el = document.querySelector('.kk-console-card');
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
</script>

<style scoped>
.dock-shell {
  position: sticky;
  bottom: 0;
  z-index: 20;
  width: 100%;
  background: var(--kk-surface-plain);
  border-top: 0.5px solid var(--kk-border);
}

.progress-track {
  height: 2px;
  overflow: hidden;
  background: color-mix(in srgb, var(--kk-primary) 12%, transparent);
}

.progress-bar {
  display: block;
  width: 38%;
  height: 100%;
  background: var(--kk-primary);
  animation: kk-slide-progress 1.15s ease-in-out infinite;
}

@keyframes kk-slide-progress {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(280%); }
}

.dock-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  max-width: 920px;
  min-height: 64px;
  margin: 0 auto;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
}

.status-block {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--kk-text);
  text-align: left;
  cursor: pointer;
}

.status-line {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: calc(13px * var(--kk-scale));
}

.status-line strong {
  font-weight: 600;
}

.status-dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: var(--kk-subtle);
}

.status-dot.is-running { background: var(--kk-primary); }
.status-dot.is-finished { background: var(--kk-success); }
.status-dot.is-error { background: var(--kk-error); }
.status-dot.is-cancelled { background: var(--kk-warning); }

.status-sub {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--kk-muted);
  font-size: calc(11px * var(--kk-scale));
}

.run-btn,
.stop-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 44px;
  padding: 0 20px;
  border: none;
  border-radius: 12px;
  font-size: calc(14px * var(--kk-scale));
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.12s ease, filter 0.15s ease;
}

.run-btn {
  background: var(--kk-primary);
  color: var(--kk-on-primary);
}

.run-btn:active:not(:disabled),
.stop-btn:active {
  transform: scale(0.96);
}

.run-btn:disabled {
  opacity: 0.4;
  box-shadow: none;
  cursor: default;
}

.stop-btn {
  padding: 0 14px;
  background: color-mix(in srgb, var(--kk-error) 12%, transparent);
  color: var(--kk-error);
}

.dock-mini .dock-inner {
  min-height: 50px;
  padding-top: 7px;
  padding-bottom: calc(7px + env(safe-area-inset-bottom));
}

.mini-info {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.mini-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(12.5px * var(--kk-scale));
}

.mini-elapsed {
  flex: none;
  color: var(--kk-muted);
  font-size: calc(11.5px * var(--kk-scale));
}

.mini-view-btn {
  height: 34px;
  padding: 0 10px;
  border: none;
  background: transparent;
  color: var(--kk-primary);
  font-size: calc(12px * var(--kk-scale));
  cursor: pointer;
}
</style>
