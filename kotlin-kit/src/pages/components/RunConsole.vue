<template>
  <section class="kk-card kk-console-card">
    <div class="console-header">
      <button type="button" class="console-toggle" @click="expanded = !expanded">
        <AppIcon name="terminal" :size="16" class="console-term-icon" />
        <span class="console-title">运行日志</span>
        <span class="console-meta kk-num">{{ statusShort }}</span>
      </button>
      <div class="console-actions">
        <button type="button" class="kk-icon-btn" title="复制日志" aria-label="复制日志" :disabled="!outputText" @click.stop="store.exec.copyLog()">
          <AppIcon name="copy" :size="14" />
        </button>
        <button type="button" class="kk-icon-btn" title="清空日志" aria-label="清空日志" :disabled="store.exec.running || !outputText" @click.stop="store.exec.clearLog()">
          <AppIcon name="trash" :size="14" />
        </button>
        <button type="button" class="kk-icon-btn" :aria-expanded="expanded" aria-label="展开或收起日志" @click="expanded = !expanded">
          <AppIcon name="chevron-down" :size="15" :class="{ 'is-collapsed': !expanded }" class="chev" />
        </button>
      </div>
    </div>

    <div v-if="expanded" class="console-body">
      <p v-if="store.exec.state.truncated" class="truncated-hint">终端只保留最近 128 KiB 输出，较早日志已截断</p>
      <pre v-if="outputText" ref="logRef" class="log-view kk-mono" @scroll="onScroll">{{ outputText }}</pre>
      <div v-else class="console-empty">
        {{ store.exec.running ? '正在等待 Gradle 输出…' : '执行任一构建行为后，Gradle 输出与错误位置会显示在这里。' }}
      </div>

      <div v-if="store.exec.running" class="stdin-row">
        <input
          v-model="stdinText"
          class="stdin-input kk-mono"
          placeholder="标准输入（回车发送）"
          aria-label="发送到程序标准输入"
          @keyup.enter="sendInput"
        >
        <button type="button" class="stdin-btn" :disabled="!stdinText.trim()" @click="sendInput">发送</button>
      </div>

      <div v-if="!store.exec.running && (store.exec.state.status === 'error' || outputText)" class="console-footer">
        <button type="button" class="kk-text-btn" @click="store.exec.reconnect()">
          <AppIcon name="link" :size="13" />重连运行中的任务
        </button>
        <button v-if="store.exec.state.status === 'error' || store.outputs.diagnostics.length" type="button" class="kk-text-btn" @click="store.exec.fixWithAi()">
          <AppIcon name="sparkles" :size="13" />把日志交给 AI
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import { cleanTerminalOutput } from '../workbench/domain/output';

const store = useWorkbench();
const expanded = ref(false);
const logRef = ref<HTMLElement | null>(null);
const follow = ref(true);
const stdinText = ref('');

const outputText = computed(() => cleanTerminalOutput(store.exec.state.rawOutput));
const statusShort = computed(() => {
  const lines = outputText.value ? outputText.value.split('\n').filter(Boolean).length : 0;
  if (store.exec.running) return `运行中 · ${lines} 行`;
  if (store.exec.state.status === 'idle') return lines ? `${lines} 行` : '未开始';
  return `${store.exec.state.status === 'finished' ? '完成' : store.exec.state.status === 'cancelled' ? '已停止' : '失败'} · ${lines} 行`;
});

watch(() => store.exec.running, (isRunning) => {
  if (isRunning) {
    expanded.value = true;
    follow.value = true;
  }
});

watch(outputText, async () => {
  if (!expanded.value || !follow.value) return;
  await nextTick();
  const el = logRef.value;
  if (el) el.scrollTop = el.scrollHeight;
});

function onScroll(): void {
  const el = logRef.value;
  if (!el) return;
  follow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 36;
}

async function sendInput(): Promise<void> {
  if (!stdinText.value.trim()) return;
  const ok = await store.exec.sendStdin(stdinText.value);
  if (ok) stdinText.value = '';
}
</script>

<style scoped>
.kk-console-card { padding: 14px; margin-bottom: 12px; scroll-margin-top: 64px; }
.console-header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.console-toggle {
  display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1;
  min-height: 32px; padding: 0; border: none; background: transparent; color: var(--kk-text); text-align: left; cursor: pointer;
}
.console-term-icon { color: var(--kk-primary); flex: none; }
.console-title { font-size: calc(13px * var(--kk-scale)); font-weight: 600; }
.console-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--kk-muted); font-size: calc(11px * var(--kk-scale)); }
.console-actions { display: flex; align-items: center; gap: 0; }
.chev { transition: transform 0.18s ease; }
.chev.is-collapsed { transform: rotate(-90deg); }

.console-body { margin-top: 6px; }
.truncated-hint { margin: 0 0 6px; color: var(--kk-warning); font-size: calc(11px * var(--kk-scale)); }
.log-view {
  max-height: 290px; min-height: 110px; overflow: auto; margin: 0; padding: 11px 12px;
  border-radius: 10px; background: var(--kk-surface-2);
  color: var(--kk-text); font-size: calc(11px * var(--kk-scale)); line-height: 1.55;
  white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4;
}
.console-empty {
  padding: 14px 12px; border-radius: 10px; background: var(--kk-surface-2);
  color: var(--kk-muted); font-size: calc(11.5px * var(--kk-scale)); line-height: 1.5;
}
.stdin-row { display: flex; gap: 7px; margin-top: 8px; }
.stdin-input {
  flex: 1; min-width: 0; height: 36px; padding: 0 10px;
  border: 1px solid var(--aicode-text-field-border, var(--kk-border)); border-radius: 12px; outline: none;
  background: var(--kk-surface); color: var(--kk-text); font-size: calc(12px * var(--kk-scale));
}
.stdin-input:focus { border-color: var(--kk-primary); }
.stdin-btn {
  padding: 0 13px; border: none; border-radius: 999px;
  background: var(--kk-primary-soft); color: var(--kk-primary); font-size: calc(12px * var(--kk-scale)); font-weight: 600; cursor: pointer;
}
.stdin-btn:disabled { opacity: 0.4; cursor: default; }
.console-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 6px; flex-wrap: wrap; }
</style>
