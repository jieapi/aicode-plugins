<template>
  <aicode-bottom-sheet v-model="store.ui.artifactSheet" :title="item?.name || '构建产物'">
    <div v-if="item" class="sheet-stack">
      <div class="artifact-meta">
        <span class="artifact-badge">{{ item.kindLabel }}</span>
        <span>{{ formatBytes(item.size) }}</span>
        <span>·</span>
        <span>{{ formatDate(item.mtimeMs) }}</span>
      </div>

      <pre class="kk-code-block">{{ item.path }}</pre>

      <div v-if="isInstallPkg" class="install-box">
        <div class="install-box-text">
          <strong>系统安装器安装</strong>
          <span>不依赖容器内 adb；远程工程的 APK 会先自动下载到本地再拉起手机安装器</span>
        </div>
        <aicode-button variant="primary" compact :disabled="sys.busy" @click="sys.installApk(item)">
          系统安装
        </aicode-button>
      </div>

      <div class="artifact-actions">
        <aicode-button v-if="item.extension === 'apk'" compact :disabled="sys.busy" @click="sys.installApk(item, 'shizuku')">Shizuku 安装</aicode-button>
        <aicode-button v-if="item.extension === 'apk'" compact :disabled="store.devices.busy" @click="store.devices.installApk(item)">adb 安装</aicode-button>
        <aicode-button compact @click="store.copyText(item.path, '已复制产物路径')">复制路径</aicode-button>
        <aicode-button compact :disabled="store.outputs.artifactShaLoading" @click="store.outputs.computeSha()">
          {{ store.outputs.artifactShaLoading ? '计算中…' : 'SHA-256' }}
        </aicode-button>
        <aicode-button v-if="item.extension === 'apk'" compact @click="copyInstallCommand">复制 adb 命令</aicode-button>
      </div>

      <div v-if="store.outputs.artifactSha256" class="sha-box">
        <code class="kk-mono">{{ store.outputs.artifactSha256 }}</code>
        <button type="button" class="kk-text-btn" @click="store.copyText(store.outputs.artifactSha256, '已复制 SHA-256')">复制</button>
      </div>

      <pre v-if="sys.lastMessage || store.devices.actionMessage" class="kk-code-block action-output">{{ sys.lastMessage || store.devices.actionMessage }}</pre>
      <p v-if="item.extension === 'apk'" class="kk-hint">提示：文件名含 unsigned 表示未签名，安装会被拒绝；请构建 Debug 变体或先配置签名。Shizuku 安装不走系统安装器，可避开部分 ROM 对调试包的误报拦截。</p>
    </div>
  </aicode-bottom-sheet>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useWorkbench } from '../../workbench/context';
import { formatBytes } from '../../workbench/domain/output';
import { shellQuote } from '../../workbench/domain/planner';

const store = useWorkbench();
const sys = store.systemActions;
const item = computed(() => store.outputs.selectedArtifact);
const isInstallPkg = computed(() => Boolean(item.value && /\.(apk|apks|xapk)$/i.test(item.value.name)));

function formatDate(timestamp: number): string {
  return timestamp > 0 ? new Date(timestamp).toLocaleString() : '';
}

function copyInstallCommand(): void {
  const target = item.value;
  if (!target) return;
  const serial = store.devices.selectedSerial ? ` -s ${shellQuote(store.devices.selectedSerial)}` : '';
  void store.copyText(`adb${serial} install -r ${shellQuote(target.path)}`, '已复制 adb 安装命令');
}
</script>

<style scoped>
.sheet-stack { display: flex; flex-direction: column; gap: 12px; }
.artifact-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--kk-muted); font-size: 12px; }
.artifact-badge { padding: 3px 8px; border-radius: 7px; background: var(--kk-primary-soft); color: var(--kk-primary); font-weight: 600; }
.install-box { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; border: none; border-radius: 12px; background: var(--kk-primary-soft); }
.install-box-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.install-box-text strong { font-size: 12.5px; color: var(--kk-text); }
.install-box-text span { font-size: 11px; color: var(--kk-muted); line-height: 1.45; }
.artifact-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.sha-box { display: flex; align-items: center; gap: 8px; padding: 9px 10px; border-radius: 10px; background: var(--kk-surface-2); }
.sha-box code { flex: 1; min-width: 0; font-size: 11px; overflow-wrap: anywhere; }
.action-output { max-height: 160px; overflow: auto; }
</style>
