<template>
  <div class="page">
    <header>
      <div>
        <h1>Kilo 网关</h1>
        <p class="sub">ai-gateway.kilo.ai · 本地代理 127.0.0.1:3987</p>
      </div>
      <span class="badge" :class="badgeClass">{{ badgeText }}</span>
    </header>

    <section class="grid">
      <div class="card">
        <span class="k">代理</span>
        <span class="v">{{ proxyText }}</span>
      </div>
      <div class="card">
        <span class="k">免费模型</span>
        <span class="v">{{ status?.freeCount ?? 0 }}</span>
      </div>
      <div class="card">
        <span class="k">上次扫描</span>
        <span class="v small">{{ scanText }}</span>
      </div>
      <div class="card">
        <span class="k">鉴权</span>
        <span class="v">{{ status?.hasKey ? '自定义 Key' : '匿名' }}</span>
      </div>
    </section>

    <section class="actions">
      <button class="btn primary" :disabled="busy || status?.scanning" @click="scan">
        {{ status?.scanning ? '扫描中…' : '立即扫描' }}
      </button>
    </section>

    <p v-if="errorLine" class="hint err">{{ errorLine }}</p>

    <section class="card-block">
      <h2>Kilo API Key（可选）</h2>
      <div class="field">
        <input
          v-model="keyInput"
          class="text-input"
          type="text"
          :placeholder="status?.hasKey ? '已设置，留空不会修改' : '留空 = 匿名访问免费模型'"
          autocomplete="off"
          spellcheck="false"
        />
      </div>
      <div class="actions" style="margin: 0">
        <button class="btn primary" :disabled="busy" @click="saveKey">保存 Key</button>
        <button class="btn ghost" :disabled="busy || !status?.hasKey" @click="clearKey">清除 Key</button>
      </div>
      <p class="hint">
        免费模型可以匿名调用，Kilo 按 IP 限制约 200 次/小时；填入自己的 Kilo API Key 后走账号额度。Key 只保存在本机加密存储里，留空保存不会修改已有 Key。
      </p>
    </section>

    <section class="card-block">
      <h2>接入方式</h2>
      <div class="row"><span class="k">Base URL</span><code>{{ status?.proxy.baseUrl || '—' }}</code></div>
      <p class="hint">
        在「设置 → 提供商 → Kilo 网关」中启用它并选择模型。插件每次启动时检查一次，距上次成功扫描满 24 小时就重新拉取免费模型；也可以随时点「立即扫描」。
      </p>
    </section>

    <section class="card-block">
      <h2>免费模型（{{ status?.freeCount ?? 0 }}）</h2>
      <div v-if="status?.freeModels?.length" class="models">
        <span v-for="model in status.freeModels" :key="model" class="model">{{ model }}</span>
      </div>
      <p v-else class="hint">还没有扫描结果。</p>
    </section>

    <div class="toast" :class="{ show: toastVisible }">{{ toastText }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

interface Status {
  proxy: { running: boolean; port: number; baseUrl: string; error: string | null };
  providerId: string;
  hasKey: boolean;
  scanning: boolean;
  lastScanAt: number;
  lastAttemptAt: number;
  lastScanOk: boolean;
  lastError: string;
  freeCount: number;
  freeModels: string[];
  managedCount: number;
  checkHint: string;
}

const api = (window as unknown as { aicode: any }).aicode;

const status = ref<Status | null>(null);
const busy = ref(false);
const errorLine = ref('');
const keyInput = ref('');
const toastText = ref('');
const toastVisible = ref(false);

const badgeText = computed(() => {
  if (status.value?.scanning) return '扫描中';
  if (!status.value) return '读取中';
  return status.value.proxy.running ? '运行中' : '未启动';
});

const badgeClass = computed(() => {
  if (status.value?.scanning) return 'busy';
  if (!status.value) return '';
  if (status.value.proxy.running) return 'running';
  if (status.value.proxy.error) return 'error';
  return '';
});

const proxyText = computed(() => {
  const s = status.value;
  if (!s) return '—';
  if (s.proxy.running) return `运行中 · ${s.proxy.port}`;
  return s.proxy.error ? '启动失败' : '未启动';
});

const scanText = computed(() => {
  const s = status.value;
  if (!s || !s.lastScanAt) return '从未';
  const time = new Date(s.lastScanAt).toLocaleString();
  return `${time} · ${s.lastScanOk ? '成功' : '失败'}`;
});

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toast(text: string): void {
  toastText.value = text;
  toastVisible.value = true;
  window.setTimeout(() => {
    toastVisible.value = false;
  }, 2400);
}

function applyStatus(next: Status): void {
  status.value = next;
  errorLine.value = next.proxy.error || next.lastError || '';
}

async function refresh(): Promise<void> {
  try {
    applyStatus((await api.invoke('ui.status', {})) as Status);
  } catch (error) {
    errorLine.value = '读取状态失败：' + message(error);
  }
}

async function scan(): Promise<void> {
  busy.value = true;
  try {
    const result = (await api.invoke('ui.scan', {})) as {
      ok: boolean;
      freeCount: number;
      added: number;
      removed: number;
      failed: number;
      error?: string;
      status: Status;
    };
    applyStatus(result.status);
    toast(
      result.ok
        ? `免费模型 ${result.freeCount} 个（新增 ${result.added}，移除 ${result.removed}）`
        : '扫描失败：' + (result.error || '未知错误')
    );
  } catch (error) {
    toast('扫描失败：' + message(error));
  } finally {
    busy.value = false;
  }
}

async function saveKey(): Promise<void> {
  const key = keyInput.value.trim();
  if (!key) {
    toast('请输入 Key，或点「清除 Key」');
    return;
  }
  busy.value = true;
  try {
    applyStatus((await api.invoke('ui.saveKey', { apiKey: key })) as Status);
    keyInput.value = '';
    toast('已保存');
  } catch (error) {
    toast('保存失败：' + message(error));
  } finally {
    busy.value = false;
  }
}

async function clearKey(): Promise<void> {
  busy.value = true;
  try {
    applyStatus((await api.invoke('ui.clearKey', {})) as Status);
    keyInput.value = '';
    toast('已切换为匿名访问');
  } catch (error) {
    toast('清除失败：' + message(error));
  } finally {
    busy.value = false;
  }
}

let timer = 0;

async function tick(): Promise<void> {
  if (!document.hidden) await refresh();
  const fast = status.value?.scanning === true;
  timer = window.setTimeout(() => void tick(), fast ? 1000 : 3000);
}

onMounted(() => {
  void tick();
});

onUnmounted(() => {
  if (timer) window.clearTimeout(timer);
});
</script>

<style>
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--aicode-bg, #fafafa);
  color: var(--aicode-on-surface, #1b1b1f);
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-size: calc(14px * var(--aicode-font-scale, 1));
  line-height: 1.5;
}
.page { width: 100%; max-width: 860px; margin: 0 auto; padding: 16px 16px 40px; }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
h1 { margin: 0; font-size: 1.15rem; letter-spacing: 0.01em; }
.sub { margin: 4px 0 0; font-size: 0.8rem; opacity: 0.6; }
.badge {
  flex: 0 0 auto; padding: 5px 11px; border-radius: 999px; font-size: 0.75rem;
  background: var(--aicode-surface, #fff); border: 1px solid rgba(120, 120, 120, 0.25); white-space: nowrap;
}
.badge.running { color: var(--aicode-success, #2e7d32); border-color: currentColor; }
.badge.error { color: var(--aicode-error, #c62828); border-color: currentColor; }
.badge.busy { color: var(--aicode-warning, #ef6c00); border-color: currentColor; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.card {
  background: var(--aicode-surface, #fff); border-radius: var(--aicode-radius-md, 12px);
  border: 1px solid rgba(120, 120, 120, 0.14); padding: 14px 16px; display: flex; flex-direction: column; gap: 8px;
}
.k { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; opacity: 0.55; }
.v { font-size: 1rem; font-weight: 600; word-break: break-all; }
.v.small { font-size: 0.82rem; font-weight: 500; line-height: 1.4; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.btn {
  flex: 1 1 auto; min-width: 104px; padding: 10px 14px; font-size: 0.86rem; font-weight: 500;
  border-radius: var(--aicode-radius-md, 12px); border: 1px solid rgba(120, 120, 120, 0.28);
  background: var(--aicode-surface, #fff); color: inherit; cursor: pointer;
}
.btn.primary { background: var(--aicode-primary, #4a5bd6); border-color: transparent; color: #fff; }
.btn.ghost { background: transparent; }
.btn[disabled] { opacity: 0.45; cursor: default; }
.card-block {
  background: var(--aicode-surface, #fff); border-radius: var(--aicode-radius-md, 12px);
  border: 1px solid rgba(120, 120, 120, 0.14); padding: 16px 18px; margin-bottom: 16px;
}
.card-block h2 { margin: 0 0 14px; font-size: 0.94rem; }
.row { display: flex; align-items: center; gap: 10px; margin: 10px 0; flex-wrap: wrap; }
.row .k { min-width: 76px; text-transform: none; letter-spacing: 0; font-size: 0.78rem; }
code {
  font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; font-size: 0.78rem;
  background: rgba(120, 120, 120, 0.1); border-radius: 8px; padding: 5px 8px; word-break: break-all;
}
.hint { margin: 8px 0 0; font-size: 0.78rem; opacity: 0.65; line-height: 1.6; }
.field { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.text-input {
  width: 100%; padding: 9px 11px; font-size: 0.84rem; color: inherit;
  background: var(--aicode-bg, #fafafa); border: 1px solid rgba(120, 120, 120, 0.28); border-radius: 10px;
}
.models { display: flex; flex-wrap: wrap; gap: 6px; }
.model {
  font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; font-size: 0.74rem;
  padding: 4px 8px; border-radius: 8px; background: rgba(120, 120, 120, 0.1); word-break: break-all;
}
.err { color: var(--aicode-error, #c62828); }
.toast {
  position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%);
  background: rgba(30, 30, 34, 0.92); color: #fff; padding: 9px 16px; border-radius: 999px;
  font-size: 0.8rem; opacity: 0; transition: opacity 0.2s; pointer-events: none; max-width: 90vw;
}
.toast.show { opacity: 1; }
</style>