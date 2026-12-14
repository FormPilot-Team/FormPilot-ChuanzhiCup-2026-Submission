import { RACING_TRACK_LENGTH, sampleRacingTrack } from './racing-track-path.js';

export function createRacingMiniMapLayout(sampleCount = 120) {
  const count = Math.max(24, Math.min(240, Math.trunc(Number(sampleCount) || 120)));
  const raw = [];
  for (let index = 0; index <= count; index += 1) {
    const distance = RACING_TRACK_LENGTH * index / count;
    const pose = sampleRacingTrack(distance);
    raw.push({ distance, x: pose.position.x, y: pose.position.z, heading: pose.heading });
  }
  const xs = raw.map((point) => point.x);
  const ys = raw.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  return {
    length: RACING_TRACK_LENGTH,
    bounds: { minX, maxX, minY, maxY, width, height },
    points: raw.map((point) => ({
      ...point,
      u: (point.x - minX) / width,
      v: 1 - (point.y - minY) / height,
    })),
  };
}

export function projectRacingMiniMapDistance(layout, distance = 0) {
  const safeLayout = layout?.bounds ? layout : createRacingMiniMapLayout();
  const pose = sampleRacingTrack(Math.max(0, Number(distance) || 0));
  return {
    u: Math.max(0, Math.min(1, (pose.position.x - safeLayout.bounds.minX) / safeLayout.bounds.width)),
    v: Math.max(0, Math.min(1, 1 - (pose.position.z - safeLayout.bounds.minY) / safeLayout.bounds.height)),
    heading: pose.heading,
    progress: pose.progress,
  };
}
