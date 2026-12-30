<template>
  <aicode-bottom-sheet v-model="store.ui.deviceSheet" title="设备控制（Shizuku / 无线调试）">
    <div class="sheet-stack">
      <aicode-segmented
        :model-value="sz.mode"
        :options="modeOptions"
        @update:model-value="onModeChange"
      />

      <template v-if="sz.mode === 'shizuku'">
        <div class="sz-banner" :data-ready="sz.ready ? '1' : '0'">
          <span class="sz-banner-text">{{ sz.checking ? '正在检测 Shizuku…' : sz.statusText }}</span>
          <button type="button" class="sz-mini-btn" :disabled="sz.checking" @click="sz.refreshInfo(targetPkg())">重新检测</button>
        </div>

        <div v-if="!sz.ready" class="sz-guide">
          <p>Shizuku 可直接以系统 shell 身份控制应用，<strong>无需容器内 adb 连接、无需无线调试配对</strong>。开启条件：</p>
          <ol>
            <li>手机已安装并启动 Shizuku 服务。</li>
            <li>AiCode「设置 → 软件权限 → Shizuku」显示已授权。</li>
            <li>本插件「设置 → 插件 → Kotlin Kit」详情页中已开启 <strong>Shizuku 权限</strong>（声明后仍需手动打开）。</li>
          </ol>
          <div class="kk-btn-row">
            <aicode-button variant="primary" compact :disabled="sz.checking" @click="sz.refreshInfo(targetPkg())">我已授权，重新检测</aicode-button>
            <aicode-button compact @click="onModeChange('adb')">先用无线调试</aicode-button>
          </div>
        </div>

        <template v-else>
          <p v-if="sz.deviceSummary" class="sz-device-line">{{ sz.deviceSummary }}</p>

          <div class="kk-field pkg-field">
            <label class="kk-label">目标应用包名（自动带出当前变体，可手动改）</label>
            <input v-model="pkgInput" class="kk-native-input kk-mono" placeholder="如 com.aicode.beta">
            <p v-if="sz.installedText" class="pkg-state" :data-installed="sz.installed ? '1' : '0'">{{ sz.installedText }}</p>
          </div>

          <div class="action-grid-2">
            <aicode-button variant="primary" compact :disabled="sz.busy || !targetPkg()" @click="sz.runCommand('launch', targetPkg())">启动应用</aicode-button>
            <aicode-button compact :disabled="sz.busy || !targetPkg()" @click="sz.runCommand('restart', targetPkg())">停止并重启</aicode-button>
            <aicode-button compact :disabled="sz.busy || !targetPkg()" @click="sz.runCommand('stop', targetPkg())">强制停止</aicode-button>
            <aicode-button compact :disabled="sz.busy" @click="sz.captureLogcat(targetPkg())">抓取应用日志</aicode-button>
            <aicode-button compact :disabled="sz.checking || sz.busy" @click="sz.refreshInfo(targetPkg())">查询安装版本</aicode-button>
            <aicode-button compact :disabled="sz.busy || !targetPkg()" @click="sz.uninstall(targetPkg())">卸载此包</aicode-button>
          </div>

          <p class="kk-hint method-tip">APK 安装可在构建页选「Shizuku」或在产物详情点「Shizuku 安装」（不走系统安装器）；安装后可回到本页点「启动应用」。</p>
        </template>

        <pre v-if="sz.output" class="kk-code-block out-box">{{ sz.output }}</pre>

        <div v-if="sz.logcat" class="log-section">
          <p v-if="sz.logcatNotice" class="kk-hint log-notice">{{ sz.logcatNotice }}</p>
          <div class="log-head">
            <span class="kk-label">应用 logcat</span>
            <div class="kk-btn-row">
              <aicode-button compact @click="store.copyText(sz.logcat, '已复制 logcat')">复制</aicode-button>
              <aicode-button variant="primary" compact @click="analyzeShizukuLog">AI 分析</aicode-button>
            </div>
          </div>
          <pre class="log-pre kk-mono">{{ sz.logcat }}</pre>
        </div>
      </template>

      <template v-else>
        <div class="connect-form">
          <aicode-segmented
            :model-value="adbMode"
            :options="[{ label: '连接已有配对设备', value: 'connect' }, { label: '首次配对', value: 'pair' }]"
            @update:model-value="onAdbModeChange"
          />
          <div class="kk-field">
            <label class="kk-label">{{ adbMode === 'pair' ? '配对地址（IP:配对端口）' : '连接地址（无线调试主页的 IP:端口）' }}</label>
            <input v-model="dev.address" class="kk-native-input kk-mono" placeholder="127.0.0.1:40001">
          </div>
          <div v-if="adbMode === 'pair'" class="kk-field">
            <label class="kk-label">配对码</label>
            <input v-model="pairCode" class="kk-native-input kk-mono" inputmode="numeric" placeholder="6 位配对码">
          </div>
          <div class="kk-btn-row">
            <aicode-button variant="primary" compact :disabled="dev.busy" @click="doConnect">{{ dev.busy ? '执行中…' : adbMode === 'pair' ? '配对并连接' : '连接设备' }}</aicode-button>
            <aicode-button compact :disabled="dev.busy" @click="dev.refresh(true)">刷新设备</aicode-button>
          </div>
        </div>

        <p class="device-status">{{ dev.status || '尚未执行 adb 查询' }}</p>

        <div v-if="dev.devices.length > 0" class="kk-row-list">
          <button v-for="d in dev.devices" :key="d.serial" type="button" class="kk-list-row" @click="dev.selectedSerial = d.serial">
            <span class="kk-list-main">
              <span class="kk-list-title">{{ d.model || d.serial }}</span>
              <span class="kk-list-sub kk-mono">{{ d.serial }} · {{ d.state }}</span>
            </span>
            <span v-if="dev.selectedSerial === d.serial" class="sel-tag">已选</span>
          </button>
        </div>

        <div class="action-grid-2">
          <aicode-button compact :disabled="dev.busy" @click="dev.launchOnDevice()">启动当前应用</aicode-button>
          <aicode-button compact :disabled="dev.busy" @click="dev.captureLogcat()">抓取 logcat</aicode-button>
        </div>

        <div v-if="dev.logcat" class="log-section">
          <div class="log-head">
            <span class="kk-label">adb logcat</span>
            <div class="kk-btn-row">
              <aicode-button compact @click="store.copyText(dev.logcat, '已复制 logcat')">复制</aicode-button>
              <aicode-button variant="primary" compact @click="analyzeAdbLog">AI 分析</aicode-button>
            </div>
          </div>
          <pre class="log-pre kk-mono">{{ dev.logcat }}</pre>
        </div>

        <details class="adb-help">
          <summary>adb 连接说明</summary>
          <ul>
            <li>配对端口与连接端口不同，首次先配对再连接；本机无线调试地址为 <code>127.0.0.1</code>。</li>
            <li>插件每次操作都把 start-server / connect 放在同一条命令中，解决容器内 adb 服务随会话退出问题。</li>
            <li>若静态版 adb 在 PRoot 下启动 daemon 失败，推荐直接使用上方「Shizuku 免 adb」或「系统安装器」安装。</li>
          </ul>
        </details>
      </template>

    </div>
  </aicode-bottom-sheet>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useWorkbench } from '../../workbench/context';

const store = useWorkbench();
const sz = store.shizukuDevice;
const dev = store.devices;

const modeOptions = [
  { label: 'Shizuku 免 adb', value: 'shizuku' },
  { label: '无线调试 adb', value: 'adb' }
];
const adbMode = ref<'connect' | 'pair'>('connect');
const pairCode = ref('');
const pkgInput = ref('');

const defaultPkg = computed(() =>
  store.config.effectivePackage || store.projects.selectedModule?.config.applicationId || ''
);
watch(defaultPkg, (value) => { pkgInput.value = value; }, { immediate: true });
watch(() => store.ui.deviceSheet, (open) => {
  if (open) sz.onPanelOpen(pkgInput.value || defaultPkg.value);
}, { immediate: true });

function targetPkg(): string {
  return pkgInput.value.trim();
}

function onModeChange(value: string): void {
  if (value !== 'shizuku' && value !== 'adb') return;
  sz.setMode(value, targetPkg());
  if (value === 'adb' && dev.devices.length === 0) void dev.refresh();
}

function onAdbModeChange(value: string): void {
  if (value === 'connect' || value === 'pair') adbMode.value = value;
}

function doConnect(): void {
  void dev.connectOrPair(adbMode.value, dev.address, pairCode.value);
}

function analyzeShizukuLog(): void {
  void sz.analyzeLogcat({
    workspaceRoot: store.workspaceRoot,
    projectRoot: store.projects.selectedRoot,
    modulePath: store.projects.selectedModulePath,
    variantName: store.config.resolvedVariantName
  });
}

function analyzeAdbLog(): void {
  void dev.analyzeLogcat({
    workspaceRoot: store.workspaceRoot,
    projectRoot: store.projects.selectedRoot,
    modulePath: store.projects.selectedModulePath,
    variantName: store.config.resolvedVariantName
  });
}
</script>

<style scoped>
.sheet-stack { display: flex; flex-direction: column; gap: 12px; }
.sz-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border-radius: 12px; background: var(--aicode-warning-soft, color-mix(in srgb, var(--kk-warning) 12%, transparent)); color: var(--kk-text); }
.sz-banner[data-ready="1"] { background: color-mix(in srgb, var(--kk-success) 12%, transparent); }
.sz-banner-text { flex: 1; min-width: 0; font-size: 11.5px; line-height: 1.5; }
.sz-mini-btn { flex: none; padding: 4px 8px; border: none; border-radius: 8px; background: var(--kk-surface); color: var(--kk-primary); font-size: 11px; cursor: pointer; }
.sz-guide { padding: 12px; border: 1px solid var(--kk-border); border-radius: 12px; font-size: 11.5px; line-height: 1.6; }
.sz-guide p { margin: 0 0 6px; }
.sz-guide ol { margin: 0 0 10px; padding-left: 20px; }
.sz-device-line { margin: 0; color: var(--kk-muted); font-size: 12px; }
.pkg-field { margin-bottom: 0; }
.pkg-state { margin: 2px 0 0; font-size: 11.5px; color: var(--kk-muted); }
.pkg-state[data-installed="1"] { color: var(--kk-success); font-weight: 500; }
.action-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.inline-hint { margin: 0; flex: 1; min-width: 160px; font-size: 11px; }
.method-tip { margin: 0; line-height: 1.5; }
.out-box { max-height: 130px; overflow: auto; font-size: 11px; }
.log-section { display: flex; flex-direction: column; gap: 7px; }
.log-notice { margin: 0; color: var(--kk-warning); }
.log-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.log-pre { max-height: 230px; overflow: auto; margin: 0; padding: 10px; border-radius: 10px; background: var(--kk-surface-2); font-size: 10.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }

.connect-form { display: flex; flex-direction: column; gap: 9px; }
.device-status { margin: 0; color: var(--kk-muted); font-size: 12px; }
.sel-tag { font-size: 11px; color: var(--kk-primary); font-weight: 600; }
.adb-help { border: 1px solid var(--kk-border); border-radius: 12px; padding: 10px 12px; }
.adb-help summary { cursor: pointer; font-size: 12px; font-weight: 500; color: var(--kk-muted); }
.adb-help ul { margin: 8px 0 0; padding-left: 18px; color: var(--kk-muted); font-size: 11.5px; line-height: 1.65; }
</style>
