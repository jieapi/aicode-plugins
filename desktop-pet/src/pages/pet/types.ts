import type { ActivityState, FatigueLevel, HungerStage, MoodState } from '../../shared/pet';

export type PetState =
  | 'idle'
  | 'thinking'
  | 'working'
  | 'feeding'
  | 'happy'
  | 'angry'
  | 'pout'
  | 'sad'
  | 'hungry'
  | 'sleep';

export type IdleAction = 'none' | 'yawn' | 'drowsy' | 'rubEye' | 'look' | 'lick' | 'wagTail' | 'stretch';
export type ThinkMode = 'chin' | 'question' | 'scan';
export type WorkMode = 'single' | 'typing' | 'focus';
export type HandSide = 'left' | 'right';
export type Edge = 'left' | 'right' | 'top' | 'bottom' | null;

export const MENU_EXTRA_HEIGHT = 146;
export const HINT_VISIBLE_MS = 1600;
export const WORK_TOSS_CHANCE = 0.4;
export const WORK_TOSS_MS = 820;

export const IDLE_ACTIONS: Exclude<IdleAction, 'none'>[] = [
  'yawn',
  'drowsy',
  'rubEye',
  'look',
  'lick',
  'wagTail',
  'stretch'
];
export const THINK_MODES: ThinkMode[] = ['chin', 'question', 'scan'];
export const WORK_MODES: WorkMode[] = ['single', 'typing', 'focus'];

export const MOOD_LABELS: Record<string, string> = {
  feeding: '吃饭中',
  happy: '好开心',
  angry: '生气中',
  pout: '有点委屈…',
  sad: '好委屈…',
  sleep: '休息中'
};

export const CLICK_HINTS = ['喵', '在呢', '摸摸', '今天也要写代码', '贴贴'];
export const SPONTANEOUS_THOUGHTS = [
  '在想要不要吃小鱼干…',
  '主人是在写代码嘛',
  '唔…刚刚想到一个点子！',
  '晒太阳真舒服呀',
  '盯——',
  '今天也要元气满满~',
  '呼…发呆一会'
];

export interface PetSyncInput {
  activity?: ActivityState;
  mood?: MoodState;
  fatigue?: FatigueLevel;
  hungry?: boolean;
  hungerStage?: HungerStage;
}
