import { runtime } from '../runtime.js';
import { apply as common } from './common.js';
import { apply as stage2 } from './stage-2.js';
import { apply as stage3 } from './stage-3.js';
import { apply as stage4 } from './stage-4.js';
import { apply as stage5 } from './stage-5.js';
import { apply as stage6 } from './stage-6.js';

export function applyStage() {
  const value = Number(new URLSearchParams(location.search).get('stage')) || 1;
  runtime.stage = Math.max(1, Math.min(6, Math.trunc(value)));
  if (runtime.stage > 1) {
    common();
    [null, null, stage2, stage3, stage4, stage5, stage6][runtime.stage]();
  }
}
