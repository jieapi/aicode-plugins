import type { PluginHandler } from '@jieapi/plugin-sdk';
import { makeChallenges } from '../sdk';

export const challenges: PluginHandler = async (args) => {
  const count = Math.min(3, Math.max(1, Number(args.count ?? 3)));
  return { challenges: makeChallenges(count) };
};