import { hostCall, type PluginArgs } from '@jieapi/plugin-sdk';
import type { ActivityState, DisplayState, MoodState } from '../shared/pet';
import {
  CRAVING_HINTS,
  CRAVING_HINT_COOLDOWN_MS,
  EXHAUSTED_SAD_COOLDOWN_MS,
  FEED_ANGRY_HINTS,
  FEED_HINTS,
  FEED_POKE_HINTS,
  HUNGRY_BEG_COOLDOWN_MS,
  HUNGRY_HINTS,
  HUNGRY_POUT_AFTER_MS,
  HUNGRY_POUT_HINTS,
  HUNGRY_SAD_AFTER_MS,
  HUNGRY_SAD_COOLDOWN_MS,
  IDLE_POKE_ANGRY_HINTS,
  LOVE_HINTS,
  MOOD_DEFAULT_MS,
  PHYSIOLOGY_TICK_MS,
  SLEEP_NUDGE_HINTS,
  SUCCESS_HINTS,
  TOOL_DRAIN_COOLDOWN_MS,
  WORKING_MIN_HOLD_MS,
  WORK_ANGRY_HINTS,
  WORK_HAPPY_HINTS,
  WORK_NORMAL_HINTS,
  WORK_TIRED_HINTS,
  WORK_YAWN_COOLDOWN_MS,
  WORK_YAWN_HINTS,
  pick
} from './constants';
import {
  adjustPhysiology,
  fatigueLevel,
  getEnergy,
  getHungrySince,
  getSatiety,
  hungerStage,
  idleSleepThresholdMs,
  isHungry,
  loadPhysiology,
  savePhysiology
} from './physiology';

let overlayId: string | null = null;
let overlayGeneration = 0;

let physiologyTimer: ReturnType<typeof setInterval> | null = null;
let moodTimer: ReturnType<typeof setTimeout> | null = null;
let workHoldTimer: ReturnType<typeof setTimeout> | null = null;

let activity: ActivityState = 'idle';
let mood: MoodState = 'none';
let moodUntil = 0;

let idleSince = Date.now();
let workEnteredAt = 0;
let lastYawnAt = 0;
let lastExhaustedSadAt = 0;
let lastCravingHintAt = 0;
let lastHungryBegAt = 0;
let lastHungryPoutAt = 0;
let lastHungrySadAt = 0;
let lastToolDrainAt = 0;
let tiredEscalation = 0;

let wakeClicksRemaining = 0;
let sootheClicks = 0;
let fallbackToolSeq = 0;

const activeRuns = new Set<string>();
const activeTools = new Set<string>();
let recentClicks: number[] = [];
let recentDrags: number[] = [];

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code ? code : 'PLUGIN_ERROR';
}

function isAiBusy(): boolean {
  return activeRuns.size > 0;
}

export function displayState(): DisplayState {
  if (
    mood === 'feeding' ||
    mood === 'sleep' ||
    mood === 'angry' ||
    mood === 'pout' ||
    mood === 'sad' ||
    mood === 'happy'
  ) {
    return mood;
  }
  if (activity === 'working' || activity === 'thinking') {
    return activity;
  }
  return isHungry() ? 'hungry' : 'idle';
}

export function getStatusSnapshot() {
  return {
    ok: true,
    overlayId,
    state: displayState(),
    activity,
    mood,
    energy: Math.round(getEnergy()),
    satiety: Math.round(getSatiety()),
    hungry: isHungry(),
    hungerStage: hungerStage(),
    fatigue: fatigueLevel()
  };
}

function clearWorkHoldTimer(): void {
  if (workHoldTimer) {
    clearTimeout(workHoldTimer);
    workHoldTimer = null;
  }
}

function clearMoodTimer(): void {
  if (moodTimer) {
    clearTimeout(moodTimer);
    moodTimer = null;
  }
}

export function clearOverlayState(): void {
  overlayGeneration += 1;
  overlayId = null;
  clearMoodTimer();
  clearWorkHoldTimer();
  if (physiologyTimer) {
    clearInterval(physiologyTimer);
    physiologyTimer = null;
  }
  sootheClicks = 0;
  if (mood === 'feeding' || mood === 'happy' || mood === 'angry' || mood === 'pout' || mood === 'sad') {
    mood = 'none';
    moodUntil = 0;
  }
  void savePhysiology(false, true);
}

async function postOverlayPayload(payload: Record<string, unknown>): Promise<boolean> {
  if (!overlayId) return false;
  const generation = overlayGeneration;
  try {
    await hostCall('host.overlay.postMessage', {
      surface: 'pet',
      payload
    });
    return true;
  } catch (error) {
    if (errorCode(error) === 'OVERLAY_NOT_FOUND' && generation === overlayGeneration) {
      clearOverlayState();
    }
    return false;
  }
}

export async function syncToOverlay(): Promise<unknown> {
  if (!overlayId) {
    return { ok: false, code: 'OVERLAY_NOT_FOUND', state: displayState() };
  }
  const ok = await postOverlayPayload({
    type: 'sync',
    activity,
    mood,
    energy: Math.round(getEnergy()),
    satiety: Math.round(getSatiety()),
    hungry: isHungry(),
    hungerStage: hungerStage(),
    fatigue: fatigueLevel()
  });
  return { ...getStatusSnapshot(), ok };
}

async function postHint(text: string): Promise<void> {
  await postOverlayPayload({ type: 'hint', text });
}

function setMood(next: MoodState, durationMs = 0): Promise<unknown> {
  const prev = mood;
  mood = next;
  clearMoodTimer();

  if (next === 'sleep' && prev !== 'sleep') {
    wakeClicksRemaining = 2 + Math.floor(Math.random() * 4);
  }
  if (next !== 'angry' && next !== 'pout' && next !== 'sad') {
    sootheClicks = 0;
  }

  if (next !== 'none' && durationMs > 0) {
    moodUntil = Date.now() + durationMs;
    moodTimer = setTimeout(() => {
      moodTimer = null;
      mood = 'none';
      moodUntil = 0;
      if (activity === 'idle') {
        idleSince = Date.now();
      }
      void syncToOverlay().then(() => {
        if (activity === 'idle' && isHungry()) {
          void postHint(pick(HUNGRY_HINTS));
        }
      });
    }, durationMs);
  } else {
    moodUntil = 0;
  }

  if (next === 'sleep' || prev === 'sleep' || next === 'feeding') {
    void savePhysiology(next === 'sleep', true);
  }
  return syncToOverlay();
}

function setActivity(next: ActivityState): Promise<unknown> {
  const prev = activity;
  activity = next;
  if (next === 'working') {
    workEnteredAt = Date.now();
  }
  if (next === 'idle' && prev !== 'idle') {
    idleSince = Date.now();
  }
  return syncToOverlay();
}

function runPhysiologyTick(): void {
  if (!overlayId) return;
  const now = Date.now();
  const prevStage = hungerStage();
  const prevFatigue = fatigueLevel();

  if (mood === 'sleep') {
    adjustPhysiology(6, -0.08);
  } else if (mood === 'feeding') {
    // 吃饭过程不扣减数值。
  } else if (activity === 'working' || activity === 'thinking') {
    adjustPhysiology(-0.75, -0.3);
  } else {
    const idleRecovery = mood === 'sad' || mood === 'pout' ? 0.4 : 1.5;
    adjustPhysiology(idleRecovery, -0.2);
  }

  const nowStage = hungerStage();
  const nowHungry = nowStage === 'hungry';
  const nowFatigue = fatigueLevel();
  if (nowFatigue !== 'exhausted') {
    tiredEscalation = 0;
  }

  if (prevStage !== 'craving' && nowStage === 'craving' && mood === 'none') {
    lastCravingHintAt = now;
    void postHint(pick(CRAVING_HINTS));
  } else if (prevStage !== 'hungry' && nowHungry && mood === 'none') {
    lastHungryBegAt = now;
    void postHint(pick(HUNGRY_HINTS));
  }

  // 工作/思考期间疲劳渐进：先打哈欠 -> 小委屈(pout) -> 深度失落(sad)。
  if ((activity === 'working' || activity === 'thinking') && mood === 'none' && now >= moodUntil) {
    if (nowFatigue === 'exhausted' && now - lastExhaustedSadAt >= EXHAUSTED_SAD_COOLDOWN_MS) {
      lastExhaustedSadAt = now;
      lastYawnAt = now;
      tiredEscalation += 1;
      if (tiredEscalation === 1) {
        void setMood('pout', 3800);
        void postHint('干活有点久，好累唔…');
      } else {
        void setMood('sad', 3800);
        void postHint(nowHungry ? '又饿又累，求摸摸…' : pick(WORK_TIRED_HINTS));
      }
    } else if (nowFatigue !== 'normal' && now - lastYawnAt >= WORK_YAWN_COOLDOWN_MS) {
      lastYawnAt = now;
      void postOverlayPayload({ type: 'workYawn' });
      void postHint(nowHungry && Math.random() < 0.45 ? '饿着肚子还在打工…' : pick(WORK_YAWN_HINTS));
    } else if (nowStage === 'craving' && now - lastCravingHintAt >= CRAVING_HINT_COOLDOWN_MS) {
      lastCravingHintAt = now;
      void postHint(pick(CRAVING_HINTS));
    }
  }

  // 空闲期间：嘴馋预告 -> 主动讨食 -> 渐进小委屈 -> 委屈失落 -> 犯困入睡。
  if (activity === 'idle' && mood === 'none') {
    const hungrySince = getHungrySince();
    if (nowHungry && hungrySince > 0) {
      const hungryElapsed = now - hungrySince;
      if (hungryElapsed >= HUNGRY_SAD_AFTER_MS && now - lastHungrySadAt >= HUNGRY_SAD_COOLDOWN_MS) {
        lastHungrySadAt = now;
        lastHungryBegAt = now;
        void setMood('sad', 4200);
        void postHint('等不到小鱼干，真的好委屈…');
      } else if (
        hungryElapsed >= HUNGRY_POUT_AFTER_MS &&
        now - lastHungryPoutAt >= HUNGRY_SAD_COOLDOWN_MS
      ) {
        lastHungryPoutAt = now;
        lastHungryBegAt = now;
        void setMood('pout', 4200);
        void postHint(pick(HUNGRY_POUT_HINTS));
      } else if (now - lastHungryBegAt >= HUNGRY_BEG_COOLDOWN_MS) {
        lastHungryBegAt = now;
        void postHint(pick(HUNGRY_HINTS));
      } else if (now - idleSince >= idleSleepThresholdMs()) {
        void setMood('sleep');
      }
    } else {
      if (nowStage === 'craving' && now - lastCravingHintAt >= CRAVING_HINT_COOLDOWN_MS) {
        lastCravingHintAt = now;
        void postHint(pick(CRAVING_HINTS));
      }
      if (now - idleSince >= idleSleepThresholdMs()) {
        void setMood('sleep');
        if (nowFatigue === 'exhausted') {
          void postHint('撑不住先睡啦…');
        }
      }
    }
  }

  if (prevStage !== nowStage || prevFatigue !== nowFatigue) {
    void syncToOverlay();
  }
  void savePhysiology(mood === 'sleep', false);
}

export function adoptOverlay(overlayIdValue: unknown): void {
  if (overlayIdValue) overlayId = String(overlayIdValue);
  overlayGeneration += 1;
  idleSince = Date.now();
  if (!physiologyTimer) {
    physiologyTimer = setInterval(runPhysiologyTick, PHYSIOLOGY_TICK_MS);
  }
}

function scheduleThinkingAfterWorkHold(): Promise<unknown> {
  if (workHoldTimer) {
    return Promise.resolve({ ok: true, state: displayState(), throttled: true });
  }
  const elapsed = Date.now() - workEnteredAt;
  if (activity === 'working' && elapsed < WORKING_MIN_HOLD_MS) {
    const remaining = WORKING_MIN_HOLD_MS - elapsed;
    workHoldTimer = setTimeout(() => {
      workHoldTimer = null;
      if (activeTools.size === 0 && isAiBusy()) {
        void setActivity('thinking');
      }
    }, remaining);
    return Promise.resolve({ ok: true, state: displayState(), throttled: true });
  }
  return setActivity('thinking');
}

function recordClick(): number {
  const now = Date.now();
  recentClicks = recentClicks.filter((ts) => now - ts <= 2500);
  recentClicks.push(now);
  return recentClicks.length;
}

async function handleMenuAction(action: string): Promise<unknown> {
  if (action === 'feed') {
    adjustPhysiology(14, 100);
    await setMood('feeding', 3200);
    await postHint(pick(FEED_HINTS));
    clearMoodTimer();
    moodTimer = setTimeout(() => {
      moodTimer = null;
      void setMood('happy', 2400);
      void postHint('吃饱啦，元气满满！');
    }, 3200);
  } else if (action === 'sleep') {
    await setMood('sleep');
    await postHint('晚安…');
  } else if (action === 'hide') {
    clearOverlayState();
    try {
      await hostCall('host.overlay.close', { surface: 'pet' });
    } catch {
      // 已关闭。
    }
  }
  return { ok: true };
}

async function handlePetTouch(): Promise<unknown> {
  idleSince = Date.now();
  const combo = recordClick();

  if (mood === 'sleep') {
    wakeClicksRemaining -= 1;
    if (wakeClicksRemaining > 0) {
      await postOverlayPayload({ type: 'nudge', remaining: wakeClicksRemaining });
      await postHint(pick(SLEEP_NUDGE_HINTS));
      return { ok: true };
    }
    if (combo >= 4 || Math.random() < 0.2) {
      await setMood('angry', MOOD_DEFAULT_MS);
      await postHint('吵醒我睡觉啦，哼！');
    } else {
      await setMood('none');
      await postHint(isHungry() ? '刚睡醒，肚肚好饿…' : '伸个懒腰，醒啦！');
    }
    return { ok: true };
  }

  if (mood === 'feeding') {
    const angryChance = combo >= 4 ? 0.72 : combo >= 3 ? 0.45 : combo === 2 ? 0.15 : 0;
    if (angryChance > 0 && Math.random() < angryChance) {
      recentClicks = [];
      await setMood('angry', 2400);
      await postOverlayPayload({ type: 'nudge' });
      await postHint(pick(FEED_ANGRY_HINTS));
    } else {
      await postOverlayPayload({ type: 'nudge' });
      await postHint(pick(FEED_POKE_HINTS));
    }
    return { ok: true };
  }

  if (mood === 'angry') {
    sootheClicks += 1;
    if (sootheClicks >= 2) {
      await setMood('none');
      await postHint('好吧，原谅你了');
    } else {
      await postOverlayPayload({ type: 'nudge' });
      await postHint('哼，还在生气呢');
    }
    return { ok: true };
  }

  if (mood === 'pout' || mood === 'sad') {
    sootheClicks += 1;
    if (mood === 'pout' || sootheClicks >= 2) {
      adjustPhysiology(22, isHungry() ? 15 : 0);
      tiredEscalation = 0;
      await setMood('happy', 2400);
      await postOverlayPayload({ type: 'love' });
      await postHint('被你安慰好啦，恢复元气！');
    } else {
      await postHint('呜…谢谢摸摸');
    }
    return { ok: true };
  }

  if (activity === 'working' || activity === 'thinking') {
    const roll = Math.random();
    const angryChance = combo >= 3 ? 0.45 : 0.25;
    const happyChance = 0.35;

    if (roll < angryChance) {
      recentClicks = [];
      await setMood('angry', 1900);
      await postOverlayPayload({ type: 'nudge' });
      await postHint(pick(WORK_ANGRY_HINTS));
    } else if (roll < angryChance + happyChance) {
      adjustPhysiology(10, 0);
      await setMood('happy', 1800);
      await postOverlayPayload({ type: 'love' });
      await postHint(pick(WORK_HAPPY_HINTS));
    } else {
      await postOverlayPayload({ type: 'nudge' });
      await postHint(pick(WORK_NORMAL_HINTS));
    }
    return { ok: true };
  }

  if (isHungry()) {
    const angryChance = combo >= 4 ? 0.68 : combo === 3 ? 0.35 : 0;
    if (angryChance > 0 && Math.random() < angryChance) {
      recentClicks = [];
      await setMood('angry', MOOD_DEFAULT_MS);
      await postOverlayPayload({ type: 'nudge' });
      await postHint('都饿扁了还一直戳我！');
    } else {
      await postHint(pick(HUNGRY_HINTS));
    }
    return { ok: true };
  }

  if (mood === 'happy') {
    await postOverlayPayload({ type: 'love' });
    if (combo >= 5 && Math.random() < 0.35) {
      recentClicks = [];
      await setMood('angry', 2200);
      await postHint('好啦好啦，别再挠痒痒啦！');
    } else {
      await setMood('happy', 2200);
    }
    return { ok: true };
  }

  if (combo >= 3) {
    recentClicks = [];
    const angryChance = combo >= 5 ? 0.55 : 0.32;
    const happyChance = 0.45;
    const roll = Math.random();
    if (roll < angryChance) {
      await setMood('angry', 2300);
      await postOverlayPayload({ type: 'nudge' });
      await postHint(pick(IDLE_POKE_ANGRY_HINTS));
    } else if (roll < angryChance + happyChance) {
      adjustPhysiology(6, 0);
      await setMood('happy', 2500);
      await postOverlayPayload({ type: 'love' });
      await postHint(pick(LOVE_HINTS));
    }
  } else if (fatigueLevel() === 'exhausted' && Math.random() < 0.45) {
    await postHint('好困…想睡觉');
  }

  return { ok: true };
}

async function handleDragEnd(): Promise<unknown> {
  idleSince = Date.now();
  const now = Date.now();
  recentDrags = recentDrags.filter((ts) => now - ts <= 6000);
  recentDrags.push(now);

  if (mood === 'sleep') {
    if (Math.random() < 0.45) {
      await setMood('angry', 2500);
      await postHint('谁拎我后颈皮，醒啦！');
    } else {
      await setMood('none');
      await postHint('唔…被搬家了');
    }
    return { ok: true };
  }

  if (recentDrags.length >= 4 && !isAiBusy() && mood !== 'feeding') {
    recentDrags = [];
    await setMood('angry', 2600);
    await postHint('头转晕啦，轻点甩我！');
  }
  return { ok: true };
}

export async function handleOverlayMessage(args: PluginArgs): Promise<unknown> {
  const payload = (args.payload ?? {}) as Record<string, unknown>;
  const type = String(payload.type ?? '');

  if (type === 'menuAction') return handleMenuAction(String(payload.action ?? ''));
  if (type === 'petReady') {
    await loadPhysiology();
    adoptOverlay(args.overlayId);
    return syncToOverlay();
  }
  if (type === 'activity') {
    idleSince = Date.now();
    return { ok: true };
  }
  if (type === 'dragEnd') return handleDragEnd();
  if (type === 'pet') return handlePetTouch();
  return { ok: true };
}

function runKey(args: PluginArgs): string {
  return String(args.runId ?? 'default');
}

function toolKey(args: PluginArgs): string | null {
  return args.callId ? String(args.callId) : null;
}

function wakeFromSleepForAi(): void {
  if (mood === 'sleep') {
    clearMoodTimer();
    mood = 'none';
    moodUntil = 0;
    void postHint(fatigueLevel() === 'exhausted' ? '好困但得起来干活了…' : '来活啦！');
  }
}

export async function onAgentRunStarted(args: PluginArgs): Promise<unknown> {
  await loadPhysiology();
  activeRuns.add(runKey(args));
  wakeFromSleepForAi();
  if (activeTools.size === 0 && !workHoldTimer) {
    return setActivity('thinking');
  }
  return { ok: true, state: displayState() };
}

export async function onAgentRequestStarted(args: PluginArgs): Promise<unknown> {
  await loadPhysiology();
  activeRuns.add(runKey(args));
  wakeFromSleepForAi();
  if (activeTools.size === 0) {
    return scheduleThinkingAfterWorkHold();
  }
  return { ok: true, state: displayState() };
}

export async function onAgentToolStarted(args: PluginArgs): Promise<unknown> {
  await loadPhysiology();
  activeRuns.add(runKey(args));
  wakeFromSleepForAi();
  clearWorkHoldTimer();
  const key = toolKey(args) ?? `anon-${++fallbackToolSeq}`;
  activeTools.add(key);
  return setActivity('working');
}

export function onAgentToolFinished(args: PluginArgs): Promise<unknown> | unknown {
  const now = Date.now();
  if (now - lastToolDrainAt >= TOOL_DRAIN_COOLDOWN_MS) {
    lastToolDrainAt = now;
    adjustPhysiology(-0.4, -0.3);
  }
  const key = toolKey(args);
  if (key) {
    activeTools.delete(key);
  } else if (activeTools.size > 0) {
    const first = activeTools.values().next().value;
    if (first !== undefined) activeTools.delete(first);
  }
  if (activeTools.size === 0 && activeRuns.size > 0) {
    return scheduleThinkingAfterWorkHold();
  }
  return { ok: true, state: displayState() };
}

export function onAgentRunFinished(args: PluginArgs): Promise<unknown> | unknown {
  activeRuns.delete(runKey(args));
  if (activeRuns.size > 0) {
    return { ok: true, state: displayState() };
  }
  activeTools.clear();
  clearWorkHoldTimer();
  adjustPhysiology(-1.2, -1.5);
  activity = 'idle';
  idleSince = Date.now();
  void savePhysiology(false, true);

  const status = String(args.status ?? '');
  if (status === 'cancelled') {
    return syncToOverlay();
  }
  if (status === 'success') {
    const result = setMood('happy', 3000);
    void postHint(pick(SUCCESS_HINTS));
    return result;
  }
  const result = setMood('sad', 3500);
  void postHint('出错了，抱抱…');
  return result;
}
