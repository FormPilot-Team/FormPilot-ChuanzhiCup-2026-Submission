import * as config from './config.js';
import * as canvas from './canvas.js';
import * as audio from './audio.js';
import * as actions from './actions.js';
import * as camera from './camera.js';
import * as scoring from './scoring.js';
import * as flow from './flow.js';
import * as tutorial from './tutorial.js';
import * as calibration from './calibration.js';
import * as actors from './actors.js';
import * as scene from './scene.js';
import * as ui from './ui.js';
import * as input from './input.js';
import * as resources from './resources.js';
import * as guidance from './guidance.js';
import * as loop from './loop.js';
import * as levels from './levels.js';
import * as opening from './opening.js';
import { runtime } from './runtime.js';
import { applyStage } from './stages/index.js';
const modules = [
  config,
  canvas,
  audio,
  actions,
  camera,
  scoring,
  flow,
  tutorial,
  calibration,
  actors,
  scene,
  ui,
  input,
  resources,
  guidance,
  loop,
  levels,
  opening,
];
for (const part of modules) part.register();
for (const part of modules) {
  if (part === loop) applyStage();
  part.initialize();
}
// Diagnostics are deliberately unavailable to the default player page.
if (runtime.G.debug) Object.defineProperty(window, 'lionDebug', { value: runtime });
