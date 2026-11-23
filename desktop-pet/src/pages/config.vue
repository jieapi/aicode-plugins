<template>
  <div class="page-content">
    <aicode-group title="桌面宠物">
      <div class="row">
        <div class="row-main">
          <div class="row-title">{{ statusTitle }}</div>
          <p class="row-subtitle">{{ statusText }}</p>
        </div>
        <aicode-badge :text="running ? '已打开' : '未打开'" :kind="running ? 'enabled' : ''" />
      </div>
      <div class="vitals">
        <div class="vital-item">
          <div class="vital-head">
            <span>饱食度</span>
            <span>{{ satiety }}%</span>
          </div>
          <div class="vital-track">
            <div class="vital-fill satiety" :style="{ width: `${satiety}%` }"></div>
          </div>
        </div>
        <div class="vital-item">
          <div class="vital-head">
            <span>精力值</span>
            <span>{{ energy }}%</span>
          </div>
          <div class="vital-track">
            <div class="vital-fill energy" :style="{ width: `${energy}%` }"></div>
          </div>
        </div>
      </div>
      <aicode-divider />
      <div class="actions">
        <aicode-button variant="primary" :disabled="busy" @click="showPet">显示桌宠</aicode-button>
        <aicode-button :disabled="busy || !running" @click="hidePet">关闭桌宠</aicode-button>
      </div>
    </aicode-group>

    <aicode-group title="外观">
      <div class="field-block">
        <label class="field-title size-label" for="pet-size">
          <span>大小</span>
          <span class="size-value">{{ sizePercent }}%</span>
        </label>
        <input
          id="pet-size"
          v-model.number="sizePercent"
          class="size-slider"
          type="range"
          :min="MIN_SIZE_PERCENT"
          :max="MAX_SIZE_PERCENT"
          step="1"
          aria-label="桌宠大小百分比"
          @change="onSizeChange"
        >
        <div class="size-range"><span>{{ MIN_SIZE_PERCENT }}%</span><span>{{ MAX_SIZE_PERCENT }}%</span></div>
      </div>
      <aicode-divider />
      <div class="field-block">
        <div class="field-title">显示时机</div>
        <aicode-segmented
          :model-value="visibilityPolicy"
          :options="VISIBILITY_OPTIONS"
          @update:model-value="onVisibilityChange"
        />
      </div>
    </aicode-group>

    <aicode-group title="启动">
      <div class="row">
        <div class="row-main">
          <div class="row-title">随 App 启动显示桌宠</div>
          <p class="row-subtitle">开启后，启用插件或下次启动 AiCode 时自动显示。</p>
        </div>
        <aicode-switch :model-value="autoStart" @update:model-value="onAutoStartChange" />
      </div>
    </aicode-group>

    <p class="hint">
      桌宠由宿主托管悬浮窗显示；需要先在「插件管理」中授予悬浮窗权限，并允许 AiCode 显示在其他应用上层。
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

const SETTINGS_PATH = 'data://pet-settings.json';

type VisibilityPolicy = 'always' | 'foreground' | 'background';

interface PetSettings {
  autoStart: boolean;
  width: number;
  height: number;
  visibilityPolicy: VisibilityPolicy;
}

interface OverlayStatus {
  ok: boolean;
  overlayId: string | null;
  state: string;
  energy?: number;
  satiety?: number;
}

const BASE_SIZE = { width: 110, height: 130 };
const MIN_SIZE_PERCENT = 45;
const MAX_SIZE_PERCENT = 150;

const VISIBILITY_OPTIONS = [
  { value: 'always', label: '始终显示' },
  { value: 'foreground', label: '仅前台' },
  { value: 'background', label: '仅后台' }
];

const STATE_LABELS: Record<string, string> = {
  idle: '待机',
  thinking: '思考中',
  working: '工作中',
  feeding: '吃饭中',
  happy: '开心',
  angry: '生气中',
  pout: '小委屈',
  sad: '委屈/失落',
  hungry: '饿肚子',
  sleep: '休息中'
};

const autoStart = ref(false);
const sizePercent = ref(100);
const visibilityPolicy = ref<VisibilityPolicy>('always');
const overlayId = ref<string | null>(null);
const petState = ref('idle');
const energy = ref(88);
const satiety = ref(85);
const busy = ref(false);

let offLifecycle: (() => void) | null = null;
let savedSizePercent = 100;

const running = computed(() => !!overlayId.value);
const statusTitle = computed(() => (running.value ? '桌宠已打开' : '桌宠未打开'));
const statusText = computed(() =>
  running.value ? `当前状态：${STATE_LABELS[petState.value] ?? petState.value}` : '关闭后可以随时从下方重新打开。'
);

function toast(message: string): void {
  aicode.toast(message).catch(() => undefined);
}

function errorText(error: unknown): string {
  const value = error as { message?: string; code?: string } | null;
  return value?.message || value?.code || '未知错误';
}

function sizePercentOf(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 100;
  const percent = Math.round(((width / BASE_SIZE.width) + (height / BASE_SIZE.height)) * 50);
  return Math.min(MAX_SIZE_PERCENT, Math.max(MIN_SIZE_PERCENT, percent));
}

function dimensions(): { width: number; height: number } {
  const scale = sizePercent.value / 100;
  return {
    width: Math.round(BASE_SIZE.width * scale),
    height: Math.round(BASE_SIZE.height * scale)
  };
}

async function loadSettings(): Promise<void> {
  try {
    const file = await aicode.fs.read(SETTINGS_PATH);
    const parsed = JSON.parse(file.content || '{}') as Partial<PetSettings>;
    autoStart.value = parsed.autoStart === true;
    sizePercent.value = sizePercentOf(Number(parsed.width), Number(parsed.height));
    savedSizePercent = sizePercent.value;
    visibilityPolicy.value = VISIBILITY_OPTIONS.some((option) => option.value === parsed.visibilityPolicy)
      ? (parsed.visibilityPolicy as VisibilityPolicy)
      : 'always';
  } catch {
    // 首次使用时还没有设置文件。
  }
}

function saveSettings(): Promise<void> {
  const { width, height } = dimensions();
  return aicode.fs.write(
    SETTINGS_PATH,
    JSON.stringify({
      autoStart: autoStart.value,
      width,
      height,
      visibilityPolicy: visibilityPolicy.value
    } satisfies PetSettings)
  );
}

async function refreshStatus(): Promise<void> {
  try {
    const status = await aicode.invoke<OverlayStatus>('overlay.status');
    overlayId.value = status?.overlayId ?? null;
    petState.value = status?.state ?? 'idle';
    if (typeof status?.energy === 'number') energy.value = status.energy;
    if (typeof status?.satiety === 'number') satiety.value = status.satiety;
  } catch {
    overlayId.value = null;
    petState.value = 'idle';
  }
}

async function showPet(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  const target = dimensions();
  try {
    const info = await aicode.overlay.create({
      surface: 'pet',
      width: target.width,
      height: target.height,
      visibilityPolicy: visibilityPolicy.value
    });
    overlayId.value = info.overlayId;
    petState.value = 'idle';
    if (
      info.width !== target.width ||
      info.height !== target.height ||
      info.visibilityPolicy !== visibilityPolicy.value
    ) {
      await aicode.overlay.update(info.overlayId, {
        width: target.width,
        height: target.height,
        visibilityPolicy: visibilityPolicy.value
      });
    }
    await aicode.invoke('overlay.created', { overlayId: overlayId.value }).catch(() => undefined);
    await refreshStatus();
    toast('桌宠已显示');
  } catch (error) {
    overlayId.value = null;
    toast('显示失败：' + errorText(error));
  } finally {
    busy.value = false;
  }
}

async function hidePet(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await aicode.overlay.close(overlayId.value ?? undefined).catch((error: { code?: string }) => {
      if (error?.code !== 'OVERLAY_NOT_FOUND') throw error;
    });
    overlayId.value = null;
    petState.value = 'idle';
    await aicode.invoke('overlay.closed').catch(() => undefined);
    toast('桌宠已关闭');
  } catch (error) {
    toast('关闭失败：' + errorText(error));
  } finally {
    busy.value = false;
  }
}

async function onAutoStartChange(value: boolean): Promise<void> {
  const previous = autoStart.value;
  autoStart.value = value;
  try {
    await saveSettings();
    toast(value ? '已开启随 App 启动' : '已关闭随 App 启动');
  } catch (error) {
    autoStart.value = previous;
    toast('保存设置失败：' + errorText(error));
  }
}

async function onSizeChange(): Promise<void> {
  const target = dimensions();
  try {
    if (overlayId.value) {
      await aicode.overlay.update(overlayId.value, { width: target.width, height: target.height });
    }
    await saveSettings();
    savedSizePercent = sizePercent.value;
  } catch (error) {
    sizePercent.value = savedSizePercent;
    toast('调整大小失败：' + errorText(error));
  }
}

async function onVisibilityChange(value: string): Promise<void> {
  const previous = visibilityPolicy.value;
  visibilityPolicy.value = value as VisibilityPolicy;
  try {
    if (overlayId.value) {
      await aicode.overlay.update(overlayId.value, { visibilityPolicy: visibilityPolicy.value });
    }
    await saveSettings();
  } catch (error) {
    visibilityPolicy.value = previous;
    toast('调整显示时机失败：' + errorText(error));
  }
}

onMounted(async () => {
  await loadSettings();
  await refreshStatus();
  offLifecycle = aicode.events.on((event) => {
    if (event?.name === 'ui.lifecycle' && (event.payload as { visible?: boolean })?.visible) {
      void refreshStatus();
    }
  });
});

onUnmounted(() => {
  offLifecycle?.();
});
</script>

<style>
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: var(--aicode-page-bg);
  color: var(--aicode-on-surface);
  font-family: var(--aicode-font-sans);
  font-size: calc(14px * var(--aicode-font-scale));
  line-height: 1.5;
  -webkit-text-size-adjust: 100%;
}
.page-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
  padding: 12px 16px 36px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
}
.row-main {
  flex: 1;
  min-width: 0;
}
.row-title {
  color: var(--aicode-on-surface);
  font-size: calc(16px * var(--aicode-font-scale));
  line-height: 1.4;
}
.row-subtitle {
  margin: 2px 0 0;
  color: var(--aicode-on-surface-variant);
  font-size: calc(14px * var(--aicode-font-scale));
  line-height: 1.4;
}
.actions {
  display: flex;
  gap: 12px;
  padding: 12px 16px 16px;
}
.vitals {
  display: flex;
  gap: 14px;
  padding: 0 16px 12px;
}
.vital-item {
  flex: 1;
  min-width: 0;
}
.vital-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 5px;
  color: var(--aicode-on-surface-variant);
  font-size: calc(12px * var(--aicode-font-scale));
}
.vital-track {
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--aicode-surface-variant, rgba(128, 128, 128, .22));
}
.vital-fill {
  height: 100%;
  border-radius: 999px;
  transition: width .3s ease;
}
.vital-fill.satiety { background: #e58b4a; }
.vital-fill.energy { background: #5da9e9; }
.actions .aicode-button { flex: 1; }
.field-block { padding: 12px 16px; }
.field-title {
  margin-bottom: 8px;
  color: var(--aicode-on-surface-variant);
  font-size: calc(13px * var(--aicode-font-scale));
}
.size-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.size-value {
  color: var(--aicode-on-surface);
  font-weight: 600;
}
.size-slider {
  display: block;
  width: 100%;
  height: 28px;
  margin: 0;
  accent-color: var(--aicode-primary, #0969da);
  cursor: pointer;
}
.size-range {
  display: flex;
  justify-content: space-between;
  color: var(--aicode-on-surface-variant);
  font-size: calc(11px * var(--aicode-font-scale));
}
.hint {
  margin: 0;
  padding: 0 4px;
  color: var(--aicode-on-surface-variant);
  font-size: calc(13px * var(--aicode-font-scale));
  line-height: 1.6;
}
</style>
