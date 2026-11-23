import type { PetSettings } from '../shared/pet';

/** 设置与生理数值都存在插件私有目录，随插件卸载一起清掉。 */
export const SETTINGS_PATH = 'data://pet-settings.json';
export const PHYSIOLOGY_PATH = 'data://pet-physiology.json';

/** 生理循环与持久化间隔（ms）。 */
export const PHYSIOLOGY_TICK_MS = 5 * 1000;
export const PHYSIOLOGY_SAVE_MS = 30 * 1000;
/** 超过该离线时长后认为桌宠已在后台充分休整。 */
export const OFFLINE_REST_MS = 30 * 60 * 1000;

/** 饱食度阶段阈值：full -> craving（嘴馋预告）-> hungry（正式饥饿）。 */
export const CRAVING_THRESHOLD = 42;
export const HUNGRY_THRESHOLD = 25;

/** 精力阈值划分：normal -> drowsy -> exhausted。 */
export const DROWSY_ENERGY = 45;
export const EXHAUSTED_ENERGY = 20;

/** 工作中状态最短保持时长，防止短工具导致思考/工作频繁闪烁。 */
export const WORKING_MIN_HOLD_MS = 1800;
/** 短时情绪默认持续时长。 */
export const MOOD_DEFAULT_MS = 2800;

/** 空闲自动睡眠阈值（正常 / 夜间 / 微困 / 过劳）。 */
export const IDLE_SLEEP_NORMAL_MS = 3 * 60 * 1000;
export const IDLE_SLEEP_NIGHT_MS = 2 * 60 * 1000;
export const IDLE_SLEEP_DROWSY_MS = 90 * 1000;
export const IDLE_SLEEP_EXHAUSTED_MS = 20 * 1000;

/** 嘴馋预告、主动讨食、饥饿渐进委屈与工作疲劳冷却。 */
export const CRAVING_HINT_COOLDOWN_MS = 40 * 1000;
export const HUNGRY_BEG_COOLDOWN_MS = 35 * 1000;
export const HUNGRY_POUT_AFTER_MS = 90 * 1000;
export const HUNGRY_SAD_AFTER_MS = 3 * 60 * 1000;
export const HUNGRY_SAD_COOLDOWN_MS = 85 * 1000;
export const WORK_YAWN_COOLDOWN_MS = 22 * 1000;
export const EXHAUSTED_SAD_COOLDOWN_MS = 45 * 1000;
/** 工具完成消耗生理数值的节流窗口，避免多子代理并发调工具瞬间耗尽精力。 */
export const TOOL_DRAIN_COOLDOWN_MS = 4000;

export const DEFAULT_SETTINGS: PetSettings = {
  autoStart: false,
  width: 110,
  height: 130,
  visibilityPolicy: 'always'
};

export const FEED_HINTS = ['真香！', '小鱼干真好吃', '吧唧吧唧…', '吃得超满足'];
export const FEED_POKE_HINTS = ['真香，别抢呀', '吧唧吧唧…别催我', '干饭中勿扰~'];
export const FEED_ANGRY_HINTS = ['护食！别打扰我干饭！', '再抢小鱼干要生气啦！', '哼，不许碰我的饭碗！'];
export const SUCCESS_HINTS = ['搞定啦！', '完成任务！', '真棒！'];
export const CRAVING_HINTS = [
  '等会吃什么呢？',
  '好想吃小鱼干呀…',
  '肚肚好像有一点点空了',
  '今天会有罐头吃吗…'
];
export const HUNGRY_HINTS = [
  '肚肚咕咕叫…想吃小鱼干',
  '好饿呀，长按喂我吃点东西嘛',
  '主人~我饿扁啦，求投喂！',
  '再不喂我小鱼干要没力气啦…'
];
export const HUNGRY_POUT_HINTS = [
  '唔…是不是忘记喂我吃饭了…',
  '别人家的小猫都有小鱼干吃…',
  '吸吸鼻子，好想吃饭呀…'
];
export const SLEEP_NUDGE_HINTS = ['唔…再睡五分钟', '呼噜…别推我', '困着呢…', '再戳就要醒啦…'];
export const LOVE_HINTS = ['呼噜呼噜好舒服', '最喜欢摸摸啦', '开心转圈圈'];
export const IDLE_POKE_ANGRY_HINTS = ['戳太快啦，爪爪疼！', '别一直戳我嘛，哼！', '再连点就要咬人啦！'];
export const WORK_HAPPY_HINTS = ['收到加油！干劲满满', '摸摸头写得更快啦', '有你陪着不累~'];
export const WORK_ANGRY_HINTS = ['别打扰我敲代码啦！', '专心干活呢，哼！', '思路要断掉啦…'];
export const WORK_NORMAL_HINTS = ['认真干活中…', '马上就好～', '喵，等我敲完这行'];
export const WORK_YAWN_HINTS = ['有点困了，哈欠…', '敲了好多代码，打个哈欠', '眼皮打架啦…'];
export const WORK_TIRED_HINTS = ['好累呀，还在坚持打工…', '头昏眼花，抱抱才能继续…'];

export function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)] ?? items[0];
}
