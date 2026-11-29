import type { PluginHandler } from '@jieapi/plugin-sdk';
import { loadReference } from '../sdk';

export const reference: PluginHandler = async (args) => {
  const detector = await loadReference(args.refresh === true);
  return { builtAt: detector.builtAt };
};