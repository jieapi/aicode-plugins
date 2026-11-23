import { computed, nextTick, ref, watch, type Ref } from 'vue';
import type { ActivityState, FatigueLevel, HungerStage, MoodState } from '../../shared/pet';
import {
  HINT_VISIBLE_MS,
  IDLE_ACTIONS,
  MOOD_LABELS,
  SPONTANEOUS_THOUGHTS,
  THINK_MODES,
  WORK_MODES,
  WORK_TOSS_CHANCE,
  WORK_TOSS_MS,
  type Edge,
  type HandSide,
  type IdleAction,
  type PetState,
  type PetSyncInput,
  type ThinkMode,
  type WorkMode
} from './types';

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickDifferent<T>(items: T[], current: T): T {
  const candidates = items.filter((item) => item !== current);
  return candidates[Math.floor(Math.random() * candidates.length)] ?? items[0];
}

export function usePetMotion(options: {
  petEl: Ref<HTMLElement | null>;
  edge: Ref<Edge>;
  dragging: Ref<boolean>;
  expanded: Ref<boolean>;
  reducedMotion: boolean;
}) {
  const { petEl, edge, dragging, expanded, reducedMotion } = options;

  const activity = ref<ActivityState>('idle');
  const mood = ref<MoodState>('none');
  const fatigue = ref<FatigueLevel>('normal');
  const hungry = ref(false);
  const hungerStage = ref<HungerStage>('full');

  const idleAction = ref<IdleAction>('none');
  const thinkMode = ref<ThinkMode>('chin');
  const workMode = ref<WorkMode>('single');
  const workingHand = ref<HandSide>(Math.random() < 0.5 ? 'left' : 'right');
  const tossingTo = ref<HandSide | null>(null);
  const tailDuration = ref('2.8s');

  const landing = ref(false);
  const bouncing = ref(false);
  const nudging = ref(false);
  const loving = ref(false);
  const yawning = ref(false);
  const hintText = ref('');
  const hintVisible = ref(false);

  let hintTimer = 0;
  let loveTimer = 0;
  let yawnTimer = 0;
  let idleActionStartTimer = 0;
  let idleActionEndTimer = 0;
  let idleThoughtTimer = 0;
  let thinkModeTimer = 0;
  let workModeTimer = 0;
  let workTossCheckTimer = 0;
  let workTossDoneTimer = 0;
  let tailTempoTimer = 0;
  let lastIdleAction: IdleAction = 'none';

  const petState = computed<PetState>(() => {
    if (
      mood.value === 'feeding' ||
      mood.value === 'sleep' ||
      mood.value === 'angry' ||
      mood.value === 'pout' ||
      mood.value === 'sad' ||
      mood.value === 'happy'
    ) {
      return mood.value;
    }
    if (activity.value === 'working' || activity.value === 'thinking') {
      return activity.value;
    }
    return hungry.value ? 'hungry' : 'idle';
  });

  const bubbleText = computed(() => {
    if (hintVisible.value && hintText.value) return hintText.value;
    const s = petState.value;
    if (MOOD_LABELS[s]) return MOOD_LABELS[s];
    if (s === 'thinking') {
      if (fatigue.value === 'exhausted') return '犯困思考中…';
      if (hungry.value) return '饿着思考中…';
      return '思考中…';
    }
    if (s === 'working') {
      if (fatigue.value === 'exhausted') return '强撑工作中…';
      if (hungry.value) return '饿着打工中…';
      return '工作中…';
    }
    if (s === 'hungry') return '好饿呀';
    if (s === 'idle' && fatigue.value === 'exhausted') return '好困呀…';
    return '';
  });

  const petStyle = computed(() => ({
    '--tail-duration': tailDuration.value
  }));

  const petClass = computed(() => ({
    dragging: dragging.value,
    landing: landing.value,
    bouncing: bouncing.value,
    nudging: nudging.value,
    loving: loving.value,
    yawning: yawning.value,
    'fatigue-drowsy': fatigue.value === 'drowsy',
    'fatigue-exhausted': fatigue.value === 'exhausted',
    craving: hungerStage.value === 'craving',
    thinking: petState.value === 'thinking',
    'think-chin': petState.value === 'thinking' && thinkMode.value === 'chin',
    'think-question': petState.value === 'thinking' && thinkMode.value === 'question',
    'think-scan': petState.value === 'thinking' && thinkMode.value === 'scan',
    working: petState.value === 'working',
    'work-typing': petState.value === 'working' && workMode.value === 'typing',
    'work-focus': petState.value === 'working' && workMode.value === 'focus',
    'work-right':
      petState.value === 'working' &&
      workMode.value === 'single' &&
      workingHand.value === 'right' &&
      !tossingTo.value,
    'work-left':
      petState.value === 'working' &&
      workMode.value === 'single' &&
      workingHand.value === 'left' &&
      !tossingTo.value,
    'toss-to-left': petState.value === 'working' && workMode.value === 'single' && tossingTo.value === 'left',
    'toss-to-right': petState.value === 'working' && workMode.value === 'single' && tossingTo.value === 'right',
    feeding: petState.value === 'feeding',
    happy: petState.value === 'happy',
    angry: petState.value === 'angry',
    pout: petState.value === 'pout',
    sad: petState.value === 'sad',
    hungry: petState.value === 'hungry',
    sleep: petState.value === 'sleep',
    'idle-yawn': petState.value === 'idle' && idleAction.value === 'yawn',
    'idle-drowsy': petState.value === 'idle' && idleAction.value === 'drowsy',
    'idle-rub': petState.value === 'idle' && idleAction.value === 'rubEye',
    'idle-look': petState.value === 'idle' && idleAction.value === 'look',
    'idle-lick': petState.value === 'idle' && idleAction.value === 'lick',
    'idle-wag': petState.value === 'idle' && idleAction.value === 'wagTail',
    'idle-stretch': petState.value === 'idle' && idleAction.value === 'stretch'
  }));

  function updateTailDuration(): void {
    if (dragging.value) {
      tailDuration.value = '0.95s';
      return;
    }
    const state = petState.value;
    if (state === 'angry') {
      tailDuration.value = '0.58s';
    } else if (state === 'happy' || state === 'feeding') {
      tailDuration.value = `${randomRange(0.75, 0.98).toFixed(2)}s`;
    } else if (state === 'working') {
      const slowFactor = fatigue.value === 'exhausted' ? 1.45 : fatigue.value === 'drowsy' ? 1.2 : 1;
      tailDuration.value = tossingTo.value
        ? '0.9s'
        : `${(randomRange(1.35, 1.95) * slowFactor).toFixed(2)}s`;
    } else if (state === 'thinking') {
      const slowFactor = fatigue.value === 'exhausted' ? 1.4 : 1;
      tailDuration.value = `${(randomRange(1.85, 2.55) * slowFactor).toFixed(2)}s`;
    } else if (state === 'hungry' || state === 'pout') {
      tailDuration.value = '3.8s';
    } else if (state === 'idle' && idleAction.value === 'wagTail') {
      tailDuration.value = '0.88s';
    } else {
      const slowFactor = fatigue.value === 'exhausted' ? 1.35 : 1;
      tailDuration.value = `${(randomRange(2.3, 3.7) * slowFactor).toFixed(2)}s`;
    }
  }

  function scheduleTailTempo(): void {
    clearTimeout(tailTempoTimer);
    updateTailDuration();
    if (reducedMotion || petState.value === 'sleep' || petState.value === 'sad') return;
    tailTempoTimer = window.setTimeout(scheduleTailTempo, 5500 + Math.floor(Math.random() * 5500));
  }

  function clearIdleActionTimers(): void {
    clearTimeout(idleActionStartTimer);
    clearTimeout(idleActionEndTimer);
    idleActionStartTimer = 0;
    idleActionEndTimer = 0;
  }

  function clearWorkTossTimers(): void {
    clearTimeout(workTossCheckTimer);
    clearTimeout(workTossDoneTimer);
    workTossCheckTimer = 0;
    workTossDoneTimer = 0;
  }

  function scheduleThinkMode(): void {
    clearTimeout(thinkModeTimer);
    thinkModeTimer = 0;
    if (reducedMotion || petState.value !== 'thinking' || dragging.value) {
      thinkMode.value = 'chin';
      return;
    }
    thinkModeTimer = window.setTimeout(() => {
      if (petState.value !== 'thinking' || dragging.value) return;
      thinkMode.value = pickDifferent(THINK_MODES, thinkMode.value);
      scheduleThinkMode();
    }, 4500 + Math.floor(Math.random() * 2800));
  }

  function scheduleWorkMode(): void {
    clearTimeout(workModeTimer);
    workModeTimer = 0;
    if (reducedMotion || petState.value !== 'working' || dragging.value) return;
    workModeTimer = window.setTimeout(() => {
      if (petState.value !== 'working' || dragging.value) return;
      tossingTo.value = null;
      const nextMode = pickDifferent(WORK_MODES, workMode.value);
      if (nextMode === 'single') {
        workingHand.value = Math.random() < 0.5 ? 'left' : 'right';
      }
      workMode.value = nextMode;
      scheduleNextWorkToss();
      scheduleWorkMode();
    }, 5000 + Math.floor(Math.random() * 3500));
  }

  function scheduleNextWorkToss(): void {
    clearWorkTossTimers();
    if (
      reducedMotion ||
      petState.value !== 'working' ||
      workMode.value !== 'single' ||
      dragging.value ||
      edge.value !== null
    ) {
      tossingTo.value = null;
      return;
    }
    workTossCheckTimer = window.setTimeout(() => {
      if (
        petState.value !== 'working' ||
        workMode.value !== 'single' ||
        dragging.value ||
        edge.value !== null ||
        tossingTo.value
      ) {
        return;
      }
      if (Math.random() < WORK_TOSS_CHANCE) {
        const target: HandSide = workingHand.value === 'right' ? 'left' : 'right';
        tossingTo.value = target;
        workTossDoneTimer = window.setTimeout(() => {
          workingHand.value = target;
          tossingTo.value = null;
          scheduleNextWorkToss();
        }, WORK_TOSS_MS);
      } else {
        scheduleNextWorkToss();
      }
    }, 3200 + Math.floor(Math.random() * 2800));
  }

  function scheduleNextIdleAction(): void {
    clearIdleActionTimers();
    if (reducedMotion || petState.value !== 'idle' || dragging.value || expanded.value) {
      idleAction.value = 'none';
      return;
    }
    idleActionStartTimer = window.setTimeout(() => {
      if (petState.value !== 'idle' || dragging.value || expanded.value) return;
      const chosen = pickDifferent(IDLE_ACTIONS, lastIdleAction);
      lastIdleAction = chosen;
      idleAction.value = chosen;
      const durationMs = chosen === 'look' || chosen === 'drowsy' ? 3200 : 2700;
      idleActionEndTimer = window.setTimeout(() => {
        idleAction.value = 'none';
        scheduleNextIdleAction();
      }, durationMs);
    }, 4500 + Math.floor(Math.random() * 4000));
  }

  function scheduleSpontaneousThought(): void {
    clearTimeout(idleThoughtTimer);
    idleThoughtTimer = 0;
    if (petState.value !== 'idle' || dragging.value || expanded.value) return;
    idleThoughtTimer = window.setTimeout(() => {
      if (petState.value !== 'idle' || dragging.value || expanded.value) return;
      if (!hintVisible.value && Math.random() < 0.72) {
        const thought =
          SPONTANEOUS_THOUGHTS[Math.floor(Math.random() * SPONTANEOUS_THOUGHTS.length)] ?? '喵~';
        showHint(thought, 2200);
        if (!reducedMotion && idleAction.value === 'none' && Math.random() < 0.5) {
          idleAction.value = Math.random() < 0.5 ? 'look' : 'drowsy';
          clearTimeout(idleActionEndTimer);
          idleActionEndTimer = window.setTimeout(() => {
            idleAction.value = 'none';
            scheduleNextIdleAction();
          }, 2800);
        }
      }
      scheduleSpontaneousThought();
    }, 14000 + Math.floor(Math.random() * 12000));
  }

  function showHint(text: string, durationMs = HINT_VISIBLE_MS): void {
    hintText.value = text;
    hintVisible.value = true;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      hintVisible.value = false;
    }, durationMs);
  }

  async function replayFlag(target: Ref<boolean>): Promise<void> {
    target.value = false;
    await nextTick();
    if (petEl.value) void petEl.value.offsetWidth;
    target.value = true;
  }

  function triggerLove(): void {
    loving.value = false;
    clearTimeout(loveTimer);
    void nextTick().then(() => {
      if (petEl.value) void petEl.value.offsetWidth;
      loving.value = true;
      loveTimer = window.setTimeout(() => {
        loving.value = false;
      }, 1250);
    });
  }

  function triggerWorkYawn(): void {
    yawning.value = false;
    clearTimeout(yawnTimer);
    void nextTick().then(() => {
      if (petEl.value) void petEl.value.offsetWidth;
      yawning.value = true;
      yawnTimer = window.setTimeout(() => {
        yawning.value = false;
      }, 2600);
    });
  }

  function applySync(message: PetSyncInput): void {
    const prevDisplayed = petState.value;
    if (typeof message.activity === 'string') activity.value = message.activity;
    if (typeof message.mood === 'string') mood.value = message.mood;
    if (typeof message.fatigue === 'string') fatigue.value = message.fatigue;
    if (typeof message.hungry === 'boolean') hungry.value = message.hungry;
    if (typeof message.hungerStage === 'string') hungerStage.value = message.hungerStage;

    const nextDisplayed = petState.value;
    if (nextDisplayed !== 'idle') idleAction.value = 'none';
    if (nextDisplayed === 'working' && prevDisplayed !== 'working') {
      workingHand.value = Math.random() < 0.5 ? 'left' : 'right';
      tossingTo.value = null;
      workMode.value = WORK_MODES[Math.floor(Math.random() * WORK_MODES.length)] ?? 'single';
    }
    if (nextDisplayed === 'thinking' && prevDisplayed !== 'thinking') {
      thinkMode.value = THINK_MODES[Math.floor(Math.random() * THINK_MODES.length)] ?? 'chin';
    }
  }

  function setState(state: PetState): void {
    if (
      state === 'feeding' ||
      state === 'sleep' ||
      state === 'angry' ||
      state === 'pout' ||
      state === 'sad' ||
      state === 'happy'
    ) {
      mood.value = state;
      activity.value = 'idle';
    } else if (state === 'working' || state === 'thinking') {
      mood.value = 'none';
      activity.value = state;
    } else if (state === 'hungry') {
      mood.value = 'none';
      activity.value = 'idle';
      hungry.value = true;
      hungerStage.value = 'hungry';
    } else {
      mood.value = 'none';
      activity.value = 'idle';
      hungry.value = false;
    }
    if (state !== 'idle') idleAction.value = 'none';
  }

  function startMotionLoops(): void {
    scheduleNextIdleAction();
    scheduleSpontaneousThought();
    scheduleTailTempo();
  }

  function dispose(): void {
    clearTimeout(hintTimer);
    clearTimeout(loveTimer);
    clearTimeout(yawnTimer);
    clearTimeout(tailTempoTimer);
    clearTimeout(idleThoughtTimer);
    clearTimeout(thinkModeTimer);
    clearTimeout(workModeTimer);
    clearIdleActionTimers();
    clearWorkTossTimers();
  }

  watch([petState, dragging, expanded, fatigue], () => {
    scheduleNextIdleAction();
    scheduleSpontaneousThought();
    scheduleThinkMode();
    scheduleWorkMode();
    scheduleNextWorkToss();
    scheduleTailTempo();
  });

  watch([idleAction, tossingTo, workMode, edge], () => {
    updateTailDuration();
    if (edge.value !== null && tossingTo.value) {
      tossingTo.value = null;
    }
  });

  return {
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
  };
}
