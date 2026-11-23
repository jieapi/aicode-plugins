export type VisibilityPolicy = 'always' | 'foreground' | 'background';
export type ActivityState = 'idle' | 'thinking' | 'working';
export type MoodState = 'none' | 'happy' | 'angry' | 'pout' | 'sad' | 'feeding' | 'sleep';
export type FatigueLevel = 'normal' | 'drowsy' | 'exhausted';
export type HungerStage = 'full' | 'craving' | 'hungry';

export type DisplayState =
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

export interface PetSettings {
  autoStart: boolean;
  width: number;
  height: number;
  visibilityPolicy: VisibilityPolicy;
}

export interface PetSyncPayload {
  type: 'sync';
  activity: ActivityState;
  mood: MoodState;
  energy: number;
  satiety: number;
  hungry: boolean;
  hungerStage: HungerStage;
  fatigue: FatigueLevel;
}
