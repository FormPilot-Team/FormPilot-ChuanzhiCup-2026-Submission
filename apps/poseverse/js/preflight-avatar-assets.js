export const PREFLIGHT_AVATAR_MODEL_URL = 'assets/models/action-demo/blue-team-boy.glb';
export const PREFLIGHT_AVATAR_WALK_URL = 'assets/models/action-demo/blue-team-boy-walking.glb';
export const PREFLIGHT_AVATAR_RUN_URL = 'assets/models/action-demo/blue-team-boy-running.glb';
export const PREFLIGHT_BOXING_MODEL_URL = 'assets/boxing/poseverse-boxing-arena.glb';

export function getPreflightAvatarVariant(gameId) {
  return String(gameId || '').trim().toLowerCase() === 'boxing' ? 'boxing' : 'standard';
}
