<template>
  <div class="page">
    <header>
      <div>
        <h1>CPA 网关</h1>
        <p class="sub">容器内 CLIProxyAPI · 127.0.0.1:18913</p>
      </div>
      <span class="badge" :class="badgeClass">{{ badgeText }}</span>
    </header>

    <section class="grid">
      <div class="card"><span class="k">服务</span><span class="v">{{ stateText }}</span></div>
      <div class="card"><span class="k">模型</span><span class="v">{{ modelsText }}</span></div>
      <div class="card"><span class="k">上游凭据</span><span class="v">{{ authText }}</span></div>
      <div class="card"><span class="k">二进制</span><span class="v">{{ binText }}</span></div>
    </section>

    <section class="actions">
      <button class="btn" :disabled="busy" @click="prepare(false)">下载 / 更新</button>
      <button class="btn primary" :disabled="busy" @click="run('ui.start', '已启动')">启动</button>
      <button class="btn" :disabled="busy" @click="run('ui.stop', '已停止')">停止</button>
      <button class="btn" :disabled="busy" @click="run('ui.restart', '已重启')">重启</button>
    </section>

    <p v-if="errorLine" class="hint err">{{ errorLine }}</p>

    <section v-if="status?.download" class="progress">
      <div class="bar"><i :style="{ width: progressWidth }"></i></div>
      <span class="hint">{{ progressText }}</span>
    </section>

    <section class="card-block">
      <h2>接入信息</h2>
      <div class="row"><span class="k">Base URL</span><code>{{ status?.baseUrl || '—' }}</code></div>
      <div class="row">
        <span class="k">API Key</span><code>{{ status?.apiKey || '未生成' }}</code>
        <button class="mini" @click="copy(status?.apiKey, '已复制')">复制</button>
        <button class="mini" @click="syncKey">同步到提供商</button>
      </div>
    </section>

    <section class="card-block">
      <h2>Web 管理面板</h2>
      <div class="row"><span class="k">面板地址</span><code>{{ status?.panelUrl || '—' }}</code></div>
      <div class="row">
        <span class="k">管理 Key</span><code>{{ status?.managementKey || '启动后生成' }}</code>
        <button class="mini" @click="copy(status?.managementKey, '管理 Key 已复制')">复制</button>
      </div>
      <div class="actions" style="margin: 10px 0 0">
        <button class="btn primary" @click="openPanel">打开管理面板</button>
      </div>
      <p class="hint">首次打开需粘上面管理 Key。</p>
    </section>

    <section class="card-block">
      <h2>上游登录</h2>
      <p class="hint">面板不方便时可直接跑登录命令，凭据写入插件数据目录后自动加载。</p>
      <pre class="cmd">{{ loginCmd }}</pre>
      <div class="btn-row">
        <button class="mini" @click="copy(loginCmdFor('-codex-device-login'), '命令已复制，去终端粘贴执行')">
          复制设备码
        </button>
        <button class="mini" @click="copy(loginCmdFor('-claude-login'), '命令已复制，去终端粘贴执行')">
          复制 Claude
        </button>
        <button class="mini" @click="copy(loginCmdFor('-codex-login'), '命令已复制，去终端粘贴执行')">
          复制 Codex
        </button>
      </div>
    </section>

    <section class="card-block">
      <h2>设置</h2>
      <div class="field">
        <label>目标版本（留空 = 自动取 GitHub 最新 release）</label>
        <input
          v-model="versionInput"
          class="text-input"
          type="text"
          placeholder="留空自动取最新，如 8.0.77 则锁定"
          autocomplete="off"
        />
      </div>
      <p class="hint">{{ binHint }}</p>

      <div class="setting-row">
        <span>App 启动时自启网关</span>
        <label class="switch">
          <input v-model="autoStartInput" type="checkbox" />
          <span class="slider"></span>
        </label>
      </div>
      <div class="setting-row">
        <span>GitHub 加速（ghfast / gh-proxy）</span>
        <label class="switch">
          <input v-model="ghProxyInput" type="checkbox" />
          <span class="slider"></span>
        </label>
      </div>

      <div class="actions" style="margin: 18px 0 0">
        <button class="btn primary" :disabled="busy" @click="save">保存设置</button>
        <button class="btn ghost" :disabled="busy" @click="prepare(true)">强制重新下载</button>
      </div>
    </section>

    <section class="card-block">
      <h2>日志</h2>
      <pre ref="logEl" class="log">{{ status?.logTail || '（暂无）' }}</pre>
    </section>

    <div class="toast" :class="{ show: toastVisible }">{{ toastText }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';

interface Status {
  state: string;
  phase: string;
  running: boolean;
  pid: number | null;
  baseUrl: string;
  binary: { exists: boolean; version: string | null; path: string };
  configPath: string;
  apiKey: string | null;
  managementKey: string | null;
  panelUrl: string;
  targetVersion: string;
  resolvedVersion: string;
  autoStart: boolean;
  ghProxy: boolean;
  authDir: string;
  authCount: number;
  modelCount: number;
  models: string[];
  health: string | null;
  lastError: string | null;
  logTail: string;
  download: { received: number; total: number; percent: number | null; speed: number } | null;
}

const api = (window as unknown as { aicode: any }).aicode;

const status = ref<Status | null>(null);
const busy = ref(false);
const errorLine = ref('');
const versionInput = ref('');
const ghProxyInput = ref(false);
const autoStartInput = ref(true);
const loginBin = ref('');
const loginCfg = ref('');
const toastText = ref('');
const toastVisible = ref(false);
const logEl = ref<HTMLElement | null>(null);

const STATE_TEXT: Record<string, string> = {
  running: '运行中',
  starting: '启动中',
  stopped: '已停止',
  error: '异常',
  downloading: '下载中',
  extracting: '解压中'
};

const stateText = computed(() => {
  const s = status.value;
  if (!s) return '—';
  const text = STATE_TEXT[s.state] || s.state;
  return s.pid ? `${text} · pid ${s.pid}` : text;
});
const badgeText = computed(() => STATE_TEXT[status.value?.state || 'stopped'] || '未知');
const badgeClass = computed(() => {
  const state = status.value?.state;
  if (state === 'running') return 'running';
  if (state === 'error') return 'error';
  if (state === 'downloading' || state === 'extracting' || state === 'starting') return 'busy';
  return '';
});
const modelsText = computed(() => (status.value?.running ? String(status.value?.modelCount ?? 0) : '—'));
const authText = computed(() => `${status.value?.authCount ?? 0} 个`);
const binText = computed(() => {
  const s = status.value;
  if (!s?.binary?.exists) return '未准备';
  return 'v' + (s.binary.version || s.resolvedVersion || '?');
});
const binHint = computed(() => {
  const s = status.value;
  const installed = s?.binary?.exists ? 'v' + (s.binary.version || '?') : '无';
  const target = s?.targetVersion ? '锁定 v' + s.targetVersion : '自动取最新' + (s?.resolvedVersion ? `（v${s.resolvedVersion}）` : '');
  return `已安装：${installed}　目标：${target}`;
});
const loginCmd = computed(() => loginCmdFor('-codex-device-login'));

function size(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return bytes + ' B';
}

const progressWidth = computed(() => `${status.value?.download?.percent ?? 0}%`);
const progressText = computed(() => {
  const d = status.value?.download;
  if (!d) return '';
  const sizeText = size(d.received) + (d.total ? ` / ${size(d.total)}` : '');
  const pct = d.percent === null ? '' : ` · ${d.percent}%`;
  const speed = d.speed > 0 ? ` · ${size(d.speed)}/s` : '';
  return sizeText + pct + speed;
});

function loginCmdFor(flag: string): string {
  const bin = loginBin.value || 'cli-proxy-api';
  const cfg = loginCfg.value ? ` -config ${loginCfg.value}` : '';
  return `${bin}${cfg} ${flag} -no-browser`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toast(text: string): void {
  toastText.value = text;
  toastVisible.value = true;
  window.setTimeout(() => {
    toastVisible.value = false;
  }, 2200);
}

function applyStatus(s: Status): void {
  status.value = s;
  loginBin.value = s.binary?.path || '';
  loginCfg.value = s.configPath || '';
  errorLine.value = s.lastError || '';
  busy.value = s.state === 'downloading' || s.state === 'extracting' || s.state === 'starting';
  // 用户正在输入时不要抢他的输入框
  if (document.activeElement?.tagName !== 'INPUT') {
    versionInput.value = s.targetVersion || '';
    ghProxyInput.value = s.ghProxy === true;
    autoStartInput.value = s.autoStart !== false;
  }
}

async function refresh(): Promise<void> {
  try {
    const s = (await api.invoke('ui.status', {})) as Status;
    applyStatus(s);
    await nextTick();
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
  } catch (error) {
    errorLine.value = '读取状态失败：' + message(error);
  }
}

async function run(handler: string, okText: string): Promise<void> {
  busy.value = true;
  try {
    await api.invoke(handler, {});
    toast(okText);
  } catch (error) {
    toast('操作失败：' + message(error));
  } finally {
    await refresh();
    busy.value = false;
  }
}

async function prepare(force: boolean): Promise<void> {
  busy.value = true;
  try {
    const result = (await api.invoke('ui.prepare', { force })) as {
      started?: boolean;
      skipped?: boolean;
      version?: string;
    };
    if (result?.skipped) toast('二进制已就绪：v' + (result.version || ''));
    else if (result?.started) toast('已开始下载，进度看状态与日志');
    else toast('正在准备中');
    window.setTimeout(() => void refresh(), 1200);
  } catch (error) {
    toast('操作失败：' + message(error));
  } finally {
    busy.value = false;
  }
}

async function save(): Promise<void> {
  busy.value = true;
  try {
    const s = (await api.invoke('ui.save', {
      version: versionInput.value.trim(),
      ghProxy: ghProxyInput.value,
      autoStart: autoStartInput.value
    })) as Status;
    applyStatus(s);
    toast('设置已保存');
  } catch (error) {
    toast('保存失败：' + message(error));
  } finally {
    busy.value = false;
  }
}

async function syncKey(): Promise<void> {
  try {
    const s = (await api.invoke('ui.syncKey', {})) as Status;
    applyStatus(s);
    toast('Key 已同步');
  } catch (error) {
    toast('同步失败：' + message(error));
  }
}

async function copy(value: string | null | undefined, okText: string): Promise<void> {
  if (!value) {
    toast('先启动网关');
    return;
  }
  try {
    await api.clipboard.write(value);
    toast(okText);
  } catch {
    toast('复制失败');
  }
}

async function openPanel(): Promise<void> {
  const url = status.value?.panelUrl;
  if (!url) {
    toast('先启动网关');
    return;
  }
  try {
    await api.ui.openUrl(url);
  } catch (error) {
    toast('打开失败：' + message(error));
  }
}

let timer = 0;

async function tick(): Promise<void> {
  if (!document.hidden) await refresh();
  const fast =
    status.value?.state === 'downloading' ||
    status.value?.state === 'extracting' ||
    status.value?.state === 'starting';
  timer = window.setTimeout(() => void tick(), fast ? 1000 : 2500);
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
pre {
  margin: 10px 0 0; padding: 12px 14px; border-radius: 10px; overflow: auto;
  font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; font-size: 0.76rem;
  background: rgba(120, 120, 120, 0.1); line-height: 1.6;
}
pre.cmd { white-space: pre; word-break: normal; }
pre.log { white-space: pre-wrap; word-break: break-word; max-height: 260px; }
.mini {
  padding: 8px 12px; font-size: 0.76rem; border-radius: 9px;
  border: 1px solid rgba(120, 120, 120, 0.3); background: transparent; color: inherit; cursor: pointer;
}
.btn-row { display: flex; gap: 8px; margin-top: 12px; }
.btn-row .mini { flex: 1 1 0; padding: 9px 6px; text-align: center; }
.hint { margin: 8px 0 0; font-size: 0.78rem; opacity: 0.65; line-height: 1.6; }
.field { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.field label { font-size: 0.78rem; opacity: 0.7; }
.text-input {
  width: 100%; padding: 9px 11px; font-size: 0.84rem; color: inherit;
  background: var(--aicode-bg, #fafafa); border: 1px solid rgba(120, 120, 120, 0.28); border-radius: 10px;
}
.setting-row {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 13px 0; font-size: 0.88rem; border-top: 1px solid rgba(120, 120, 120, 0.12);
}
.setting-row span { line-height: 1.4; }
.setting-row:first-of-type { margin-top: 6px; }
.switch { position: relative; flex: 0 0 auto; width: 44px; height: 24px; display: inline-block; }
.switch input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.switch .slider {
  position: absolute; inset: 0; border-radius: 999px; pointer-events: none;
  background: rgba(120, 120, 120, 0.35); transition: background 0.18s;
}
.switch .slider::before {
  content: ''; position: absolute; width: 18px; height: 18px; left: 3px; top: 3px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); transition: transform 0.18s;
}
.switch input:checked + .slider { background: var(--aicode-primary, #4a5bd6); }
.switch input:checked + .slider::before { transform: translateX(20px); }
.err { color: var(--aicode-error, #c62828); }
.progress { margin: 0 0 14px; }
.progress .bar { height: 6px; border-radius: 999px; background: rgba(120, 120, 120, 0.2); overflow: hidden; }
.progress .bar i { display: block; height: 100%; width: 0; background: var(--aicode-primary, #4a5bd6); transition: width 0.3s; }
.toast {
  position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%);
  background: rgba(30, 30, 34, 0.92); color: #fff; padding: 9px 16px; border-radius: 999px;
  font-size: 0.8rem; opacity: 0; transition: opacity 0.2s; pointer-events: none; max-width: 90vw;
}
.toast.show { opacity: 1; }
</style>
