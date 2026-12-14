export const TEMPLE_RUNNER_ASSETS = Object.freeze({
  character: Object.freeze({
    primary: Object.freeze({
      state: 'run',
      path: 'assets/temple_runner/character/runner-run.glb',
      targetSize: 1.72,
    }),
    animations: Object.freeze([
      Object.freeze({ state: 'slide', path: 'assets/temple_runner/character/runner-slide.glb' }),
      Object.freeze({ state: 'walk', path: 'assets/temple_runner/character/runner-walk.glb' }),
      Object.freeze({ state: 'jump', path: 'assets/temple_runner/character/runner-jump.glb' }),
      Object.freeze({ state: 'sprint', path: 'assets/temple_runner/character/runner-sprint.glb' }),
      Object.freeze({ state: 'stumble', path: 'assets/temple_runner/character/runner-stumble.glb' }),
      Object.freeze({ state: 'celebrate', path: 'assets/temple_runner/character/runner-celebrate.glb' }),
    ]),
  }),
  landmarks: Object.freeze([
    Object.freeze({ key: 'road', path: 'assets/temple_runner/landmarks/road-segment.glb' }),
    Object.freeze({ key: 'gate', path: 'assets/temple_runner/landmarks/crystal-gate-game.glb' }),
    Object.freeze({ key: 'checkpoint', path: 'assets/temple_runner/landmarks/checkpoint-game.glb' }),
    Object.freeze({ key: 'treePortal', path: 'assets/temple_runner/landmarks/tree-portal-game.glb' }),
    Object.freeze({ key: 'worldMap', path: 'assets/temple_runner/landmarks/world-map-game.glb' }),
  ]),
  props: Object.freeze([
    Object.freeze({ key: 'jumpBarrier', kind: 'low', path: 'assets/temple_runner/props/jump-barrier-game.glb' }),
    Object.freeze({ key: 'slideGate', kind: 'overhead', path: 'assets/temple_runner/props/slide-gate-game.glb' }),
    Object.freeze({ key: 'laneBlocker', kind: 'wall', path: 'assets/temple_runner/props/lane-blocker-game.glb' }),
    Object.freeze({ key: 'ruinTree', path: 'assets/temple_runner/props/ruin-tree-game.glb' }),
    Object.freeze({ key: 'magicLamp', path: 'assets/temple_runner/props/magic-lamp-game.glb' }),
  ]),
});

export const TEMPLE_RUNNER_PROP_LAYOUT = Object.freeze({
  jumpBarrier: Object.freeze({ fitAxis: 'x', targetSize: 1.55, groundY: 0, rotationY: Math.PI }),
  slideGate: Object.freeze({
    fitAxis: 'x',
    targetSize: 1.54,
    groundY: 0,
    scaleY: 2.48,
    scaleZ: 0.82,
    rotationY: Math.PI,
  }),
  laneBlocker: Object.freeze({ fitAxis: 'y', targetSize: 1.62, groundY: 0, scaleX: 1.42, rotationY: Math.PI }),
  ruinTree: Object.freeze({ fitAxis: 'y', targetSize: 3.85, groundY: 0, rotationY: Math.PI }),
  magicLamp: Object.freeze({ fitAxis: 'y', targetSize: 2.55, groundY: 0, rotationY: Math.PI }),
});

/**
 * Authored map coordinates. The GLBs provide the visible world while the
 * procedural runner keeps the collision and lane surfaces deterministic.
 */
export const TEMPLE_RUNNER_MAP_LAYOUT = Object.freeze({
  // The authored road GLB is a scenic arch platform, not a tileable surface.
  // Keep it in the manifest for source traceability, but use the deterministic
  // runner track for the only playable road surface.
  road: Object.freeze({ targetSize: 7.3, tileCount: 0, renderTiles: false, y: 0.012, rotationY: Math.PI }),
  gate: Object.freeze({ targetSize: 6.6, x: 0, y: 0.01, z: -132, rotationY: Math.PI }),
  checkpoint: Object.freeze({ targetSize: 5.6, x: 3.55, y: 0, z: -68, rotationY: Math.PI }),
  treePortal: Object.freeze({ targetSize: 6.2, x: 4.25, y: 0, z: -150, rotationY: Math.PI - 0.16 }),
  worldMap: Object.freeze({
    targetSize: 14,
    cycle: 184,
    chunks: Object.freeze([
      // The composed map is a floating-island shell. Keep its inner edges
      // outside the curb so it frames the route instead of covering it.
      Object.freeze({ x: -9.25, y: -2.15, z: -56, rotationY: Math.PI }),
      Object.freeze({ x: 9.25, y: -2.15, z: -148, rotationY: 0 }),
    ]),
  }),
});

const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

export const TEMPLE_RUNNER_SLIDE_CLIP_PROFILE = Object.freeze({
  sourceDuration: 1.8,
  gameplayWindow: 0.62,
  releaseSeconds: 0.08,
  timeScale: 3.34,
  fadeSeconds: 0.08,
});

/**
 * Uses the supplied authored slide animation as-is. Only root motion is
 * stripped at the loading boundary so gameplay owns lane and depth movement.
 * Keeping the original clip preserves the artist-authored slide silhouette.
 */
export function createTempleRunnerSlideClip(_THREE, sourceClip) {
  if (!sourceClip?.tracks?.length) return null;
  return stripTempleRunnerRootMotion(sourceClip);
}

/**
 * Gameplay owns lane and depth movement, but the authored Hips Y curve is
 * required for jumps, impacts, and the supplied prone slide. Freeze only the
 * horizontal components so the clip stays in place without losing its height.
 */
export function stripTempleRunnerRootMotion(clip) {
  if (!clip || !Array.isArray(clip.tracks)) return clip;
  const rootNodes = new Set(['hips', 'root', 'armature', 'rootmotion', 'mixamorig:hips']);
  for (const track of clip.tracks) {
    const parts = String(track?.name || '').replaceAll('\\', '/').split(/[./|/]/);
    const property = parts.pop()?.toLowerCase();
    const node = parts.pop()?.toLowerCase();
    if (property !== 'position' || !rootNodes.has(node) || !track?.values?.length) continue;
    const stride = Number(track.getValueSize?.()) || Number(track.itemSize) || 3;
    if (stride < 3) continue;
    const firstX = track.values[0];
    const firstZ = track.values[2];
    for (let index = 0; index + 2 < track.values.length; index += stride) {
      track.values[index] = firstX;
      track.values[index + 2] = firstZ;
    }
  }
  return clip;
}

export function getTempleRunnerAnimationState(state = {}) {
  if (state.celebrating === true || state.finished === true) return 'celebrate';
  if (number(state.stumble) > 0.025) return 'stumble';
  if (number(state.jumpY) > 0.055 || Math.abs(number(state.jumpVelocity)) > 0.2) return 'jump';
  if (number(state.slide) > 0.05) return 'slide';
  const speed = number(state.speed);
  if (speed < 0.5) return 'walk';
  if (speed >= 9.65 || number(state.multiplier, 1) >= 3) return 'sprint';
  return 'run';
}

export function getTempleRunnerRenderState(state = {}) {
  const actionState = getTempleRunnerAnimationState(state);
  if (actionState !== 'slide') return { action: actionState, slideBlend: 0 };
  const releaseSeconds = TEMPLE_RUNNER_SLIDE_CLIP_PROFILE.releaseSeconds;
  const remaining = Math.max(0, number(state.slide));
  const t = Math.max(0, Math.min(1, (remaining - 0.05) / (releaseSeconds - 0.05)));
  const slideBlend = t * t * (3 - 2 * t);
  return { action: remaining <= releaseSeconds ? 'run' : 'slide', slideBlend };
}

export function getTempleRunnerActionPlayback(action = 'run') {
  const name = String(action || 'run').toLowerCase();
  if (name === 'slide') {
    return {
      loopOnce: true,
      clampWhenFinished: true,
      timeScale: TEMPLE_RUNNER_SLIDE_CLIP_PROFILE.timeScale,
      fadeSeconds: TEMPLE_RUNNER_SLIDE_CLIP_PROFILE.fadeSeconds,
    };
  }
  if (name === 'celebrate') {
    return { loopOnce: true, clampWhenFinished: true, timeScale: 1, fadeSeconds: 0.18 };
  }
  return {
    loopOnce: false,
    clampWhenFinished: false,
    timeScale: name === 'walk' ? 0.55 : name === 'sprint' ? 1.18 : 1,
    fadeSeconds: 0.18,
  };
}
