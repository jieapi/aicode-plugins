import { definePlugin } from '@jieapi/plugin-sdk';
import { analyze } from './handlers/analyze';
import { challenges } from './handlers/challenges';
import { detect } from './handlers/detect';
import { reference } from './handlers/reference';
import { targets } from './handlers/targets';

definePlugin({
  handlers: {
    'tools.analyze': analyze,
    'tools.challenges': challenges,
    'tools.detect': detect,
    'tools.reference': reference,
    'tools.targets': targets
  }
});