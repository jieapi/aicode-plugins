<template>
  <div id="stage">
    <div class="bubble" :class="{ show: !!bubbleText }">{{ bubbleText }}</div>
    <div class="pet-wrap" :class="edgeClass">
      <div class="pet-scale">
        <div class="pet-pose">
          <div ref="petEl" class="pet" :class="petClass" :style="petStyle" @animationend="onAnimationEnd">
            <div class="thought"><i></i><i></i><i></i></div>
            <div class="question">?</div>
            <div class="bulb"></div>
            <div class="anger-mark"><i></i><i></i><i></i><i></i></div>
            <div class="hearts"><i></i><i></i></div>
            <div class="sparkle"></div>
            <div class="tail"></div>
            <div class="ear left"></div>
            <div class="ear right"></div>
            <div class="body"></div>
            <div class="paw left"></div>
            <div class="paw right"></div>
            <div class="tool"></div>
            <div class="face">
              <div class="brow left"></div>
              <div class="brow right"></div>
              <div class="eye left"></div>
              <div class="eye right"></div>
              <div class="tear left"></div>
              <div class="tear right"></div>
              <div class="muzzle">
                <div class="nose"></div>
                <div class="mouth"></div>
              </div>
              <div class="cheek left"></div>
              <div class="cheek right"></div>
            </div>
            <div class="bowl"></div>
            <div class="food"></div>
            <div class="zzz" :hidden="petState !== 'sleep'" :aria-hidden="petState !== 'sleep'">Z z</div>
          </div>
        </div>
      </div>
    </div>
    <div class="menu" :aria-hidden="!menuReady">
      <button class="menu-close" aria-label="关闭菜单" title="关闭" @click="collapse">×</button>
      <button :disabled="!menuReady" @click="runMenuAction('feed')">喂食</button>
      <button :disabled="!menuReady" @click="runMenuAction('sleep')">休息</button>
      <button :disabled="!menuReady" @click="runMenuAction('hide')">隐藏</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { CLICK_HINTS, MENU_EXTRA_HEIGHT, type Edge, type PetState, type PetSyncInput } from './pet/types';
import { usePetMotion } from './pet/usePetMotion';
import './pet/pet-base.css';
import './pet/pet-states.css';
import './pet/pet-keyframes.css';

const petEl = ref<HTMLElement | null>(null);
const edge = ref<Edge>(null);
const dragging = ref(false);
const expanded = ref(false);
const transitioning = ref(false);

const selfInfo = { x: 0, y: 0, width: 110, height: 130, density: 1 };
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const {
  petState,
  idleAction,
  landing,
  bouncing,
  nudging,
  hintVisible,
  bubbleText,
  petStyle,
  petClass,
  showHint,
  replayFlag,
  triggerLove,
  triggerWorkYawn,
  applySync,
  setState,
  startMotionLoops,
  dispose
} = usePetMotion({ petEl, edge, dragging, expanded, reducedMotion });

let initialized = false;
let petAnchor: { x: number; y: number } | null = null;
let panelOrigin: { x: number; y: number } | null = null;
let finishTransition: ((ok: boolean) => void) | null = null;
let offMessage: (() => void) | null = null;

const menuReady = computed(() => expanded.value && !transitioning.value);
const edgeClass = computed(() => (edge.value ? `edge-${edge.value}` : ''));

// 菜单的显示由 body 上的类控制，与宿主 resize 过渡保持一致。
watch(menuReady, (ready) => {
  document.body.classList.toggle('menu-ready', ready);
});

function applyWindowSize(width: number, height: number): void {
  selfInfo.width = width;
  selfInfo.height = height;
  // 顶部预留 16px 空间配合气泡上移定位，兼顾贴近感与不遮挡耳朵。
  const scale = Math.min(width / 172, Math.max(40, height - 16) / 190) * 0.96;
  const root = document.documentElement.style;
  root.setProperty('--pet-scale', String(scale));
  root.setProperty('--pet-width', `${width}px`);
  root.setProperty('--pet-height', `${height}px`);
}

function updateDragRegion(): Promise<void> {
  return aicode.overlay.setDragRegion({
    left: 0,
    top: 0,
    width: selfInfo.width,
    height: selfInfo.height
  });
}

function postInteraction(type: string): void {
  aicode.overlay.postMessage({ type }).catch(() => undefined);
}

function updatePosition(message: { x: number; y: number }): void {
  if (expanded.value && panelOrigin && petAnchor) {
    petAnchor.x += message.x - panelOrigin.x;
    petAnchor.y += message.y - panelOrigin.y;
    panelOrigin = { x: message.x, y: message.y };
  } else if (!expanded.value) {
    petAnchor = { x: message.x, y: message.y };
  }
  selfInfo.x = message.x;
  selfInfo.y = message.y;
}

async function setExpanded(value: boolean): Promise<boolean> {
  if (!initialized || transitioning.value || expanded.value === value) return false;
  postInteraction('activity');
  const previous = expanded.value;
  transitioning.value = true;
  try {
    if (value) {
      const self = await aicode.overlay.self();
      petAnchor = { x: self.x, y: self.y };
    }
    expanded.value = value;
    await updateDragRegion();
    // resize 调用只确认请求，最终位置与动画完成以 resize 事件为准。
    const completion = new Promise<boolean>((resolve) => {
      finishTransition = resolve;
    });
    await aicode.overlay.resize(selfInfo.width, selfInfo.height + (value ? MENU_EXTRA_HEIGHT : 0), {
      animate: !reducedMotion,
      x: !value && petAnchor ? petAnchor.x : undefined,
      y: !value && petAnchor ? petAnchor.y : undefined
    });
    return await completion;
  } catch {
    finishTransition?.(false);
    finishTransition = null;
    transitioning.value = false;
    expanded.value = previous;
    showHint('菜单调整失败');
    return false;
  }
}

function collapse(): void {
  void setExpanded(false);
}

async function runMenuAction(action: string): Promise<void> {
  if (!expanded.value || transitioning.value) return;
  if (await setExpanded(false)) {
    aicode.overlay.postMessage({ type: 'menuAction', action }).catch(() => showHint('操作失败'));
  }
}

function onAnimationEnd(event: AnimationEvent): void {
  if (event.target !== petEl.value) return;
  if (event.animationName === 'hop') bouncing.value = false;
  if (event.animationName === 'land') landing.value = false;
  if (event.animationName === 'nudge') nudging.value = false;
}

function handleMessage(message: { type: string; [key: string]: unknown }): void {
  if (!message || !message.type) return;
  const type = message.type;

  if (type === 'click') {
    if (transitioning.value) return;
    if (expanded.value) {
      void setExpanded(false);
      return;
    }
    postInteraction('pet');
    if (petState.value === 'idle' || petState.value === 'happy') {
      idleAction.value = 'none';
      void replayFlag(bouncing);
      showHint(CLICK_HINTS[Math.floor(Math.random() * CLICK_HINTS.length)] ?? '喵');
    }
    return;
  }
  if (type === 'longPress') {
    void setExpanded(!expanded.value);
    return;
  }
  if (type === 'hint') {
    showHint(String(message.text ?? ''));
    return;
  }
  if (type === 'nudge') {
    if (!reducedMotion) void replayFlag(nudging);
    return;
  }
  if (type === 'love') {
    triggerLove();
    return;
  }
  if (type === 'workYawn') {
    if (!reducedMotion) triggerWorkYawn();
    return;
  }
  if (type === 'dragStart') {
    postInteraction('activity');
    edge.value = null;
    idleAction.value = 'none';
    landing.value = false;
    bouncing.value = false;
    nudging.value = false;
    dragging.value = true;
    hintVisible.value = false;
    return;
  }
  if (type === 'dragEnd') {
    postInteraction('dragEnd');
    dragging.value = false;
    if (!reducedMotion) landing.value = true;
    updatePosition({ x: Number(message.x), y: Number(message.y) });
    return;
  }
  if (type === 'snap') {
    const next = String(message.edge ?? '');
    if (next === 'left' || next === 'right' || next === 'top' || next === 'bottom') {
      edge.value = next;
      updatePosition({ x: Number(message.x), y: Number(message.y) });
    }
    return;
  }
  if (type === 'resize') {
    const width = Number(message.width);
    const height = Number(message.height);
    const expected =
      width === selfInfo.width && height === selfInfo.height + (expanded.value ? MENU_EXTRA_HEIGHT : 0);
    transitioning.value = false;
    if (!expected) {
      expanded.value = false;
      applyWindowSize(width, height);
    }
    selfInfo.x = Number(message.x);
    selfInfo.y = Number(message.y);
    if (expanded.value) {
      panelOrigin = { x: selfInfo.x, y: selfInfo.y };
    } else {
      panelOrigin = null;
      petAnchor = { x: selfInfo.x, y: selfInfo.y };
    }
    updateDragRegion().catch(() => undefined);
    finishTransition?.(expected);
    finishTransition = null;
    return;
  }
  if (type === 'sync') {
    applySync(message as PetSyncInput);
    return;
  }
  if (type === 'state') {
    setState(String(message.state ?? 'idle') as PetState);
  }
}

onMounted(async () => {
  offMessage = aicode.overlay.onMessage(handleMessage);
  try {
    const self = await aicode.overlay.self();
    selfInfo.x = self.x;
    selfInfo.y = self.y;
    selfInfo.density = self.density;
    petAnchor = { x: self.x, y: self.y };
    applyWindowSize(self.width, self.height);
    await updateDragRegion();
    initialized = true;
    postInteraction('petReady');
    startMotionLoops();
    showHint('拖动 / 长按');
  } catch (error) {
    console.error(error);
  }
});

onUnmounted(() => {
  offMessage?.();
  dispose();
  document.body.classList.remove('menu-ready');
});
</script>
