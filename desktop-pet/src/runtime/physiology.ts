import { hostCall } from '@jieapi/plugin-sdk';
import type { FatigueLevel, HungerStage } from '../shared/pet';
import {
  CRAVING_THRESHOLD,
  DROWSY_ENERGY,
  EXHAUSTED_ENERGY,
  HUNGRY_THRESHOLD,
  IDLE_SLEEP_DROWSY_MS,
  IDLE_SLEEP_EXHAUSTED_MS,
  IDLE_SLEEP_NIGHT_MS,
  IDLE_SLEEP_NORMAL_MS,
  OFFLINE_REST_MS,
  PHYSIOLOGY_PATH,
  PHYSIOLOGY_SAVE_MS
} from './constants';

interface PhysiologyData {
  energy: number;
  satiety: number;
  sleeping: boolean;
  updatedAt: number;
}

let loaded = false;
let energy = 88;
let satiety = 85;
let hungrySince = 0;
let lastSavedAt = 0;

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, value));
}

function isNightTime(): boolean {
  const hour = new Date().getHours();
  return hour >= 23 || hour < 6;
}

export function getEnergy(): number {
  return energy;
}

export function getSatiety(): number {
  return satiety;
}

export function getHungrySince(): number {
  return hungrySince;
}

export function isHungry(): boolean {
  return satiety <= HUNGRY_THRESHOLD;
}

export function hungerStage(): HungerStage {
  if (satiety <= HUNGRY_THRESHOLD) return 'hungry';
  if (satiety <= CRAVING_THRESHOLD) return 'craving';
  return 'full';
}

export function fatigueLevel(): FatigueLevel {
  if (energy < EXHAUSTED_ENERGY) return 'exhausted';
  if (energy < DROWSY_ENERGY) return 'drowsy';
  return 'normal';
}

export function idleSleepThresholdMs(): number {
  const fatigue = fatigueLevel();
  if (fatigue === 'exhausted') return IDLE_SLEEP_EXHAUSTED_MS;
  if (fatigue === 'drowsy') return IDLE_SLEEP_DROWSY_MS;
  return isNightTime() ? IDLE_SLEEP_NIGHT_MS : IDLE_SLEEP_NORMAL_MS;
}

export function adjustPhysiology(energyDelta: number, satietyDelta: number): void {
  const wasHungry = isHungry();
  energy = clamp(energy + energyDelta);
  satiety = clamp(satiety + satietyDelta);
  if (!wasHungry && isHungry()) {
    hungrySince = Date.now();
  } else if (!isHungry()) {
    hungrySince = 0;
  }
}

export async function loadPhysiology(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const file = await hostCall<{ content: string }>('host.fs.read', { path: PHYSIOLOGY_PATH });
    const parsed = JSON.parse(String(file.content || '{}')) as Partial<PhysiologyData>;
    const savedEnergy = typeof parsed.energy === 'number' ? clamp(parsed.energy) : energy;
    const savedSatiety = typeof parsed.satiety === 'number' ? clamp(parsed.satiety) : satiety;
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();
    const elapsedMs = Math.max(0, Date.now() - updatedAt);

    if (elapsedMs >= OFFLINE_REST_MS) {
      energy = Math.max(savedEnergy, 85);
      satiety = Math.max(savedSatiety, 60);
    } else if (parsed.sleeping) {
      const recovered = (elapsedMs / 1000) * 1.2;
      energy = clamp(savedEnergy + recovered);
      satiety = clamp(savedSatiety - (elapsedMs / 60000) * 0.8);
    } else {
      energy = savedEnergy;
      satiety = savedSatiety;
    }
    if (isHungry()) {
      hungrySince = Date.now();
    }
  } catch {
    // 首次启动还没有生理记录文件。
  }
}

export async function savePhysiology(sleeping: boolean, force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastSavedAt < PHYSIOLOGY_SAVE_MS) return;
  lastSavedAt = now;
  const payload: PhysiologyData = {
    energy: Math.round(energy * 10) / 10,
    satiety: Math.round(satiety * 10) / 10,
    sleeping,
    updatedAt: now
  };
  try {
    await hostCall('host.fs.write', {
      path: PHYSIOLOGY_PATH,
      content: JSON.stringify(payload)
    });
  } catch {
    // 忽略持久化写失败，不影响运行状态。
  }
}
