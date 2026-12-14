// Eclipse Circuit V5 的闭环中心线。坐标由 Blender(Z-up) 转换为 Three.js(Y-up)。
// 平面布局没有自交，所有同层非相邻路段均为完整的 20.6 米道路轮廓预留净距。
const LAYOUT_SCALE = 0.88;

const RAW_CONTROL_POINTS = [
  [-120, -80, 0.6, 0], [-60, -80, 0.6, 0], [0, -80, 0.6, 0], [60, -80, 0.7, 0],
  [110, -70, 0.9, 4], [145, -45, 1.2, 8], [160, -10, 1.6, 10], [155, 30, 2, 8],
  [130, 55, 2.3, 3], [100, 65, 2.5, -4], [80, 85, 2.8, -7], [95, 110, 3.1, 4],
  [125, 130, 3.4, 7], [130, 155, 3.6, 5], [105, 180, 3.8, -2], [65, 190, 4, -5],
  [20, 180, 3.8, -3], [-10, 160, 3.5, 2], [-45, 158, 3.2, 6], [-80, 175, 3, 5],
  [-120, 170, 2.7, -2], [-150, 145, 2.4, -7], [-165, 110, 2, -8], [-160, 75, 1.7, -4],
  [-135, 48, 1.5, 4], [-105, 42, 1.4, 7], [-80, 60, 1.5, 4], [-55, 58, 1.4, -5],
  [-40, 35, 1.2, -8], [-50, 5, 1, -5], [-85, -5, 0.9, 4], [-120, 0, 0.8, 7],
  [-150, -20, 0.7, 5], [-155, -50, 0.6, 1],
];

const CONTROL_POINTS = RAW_CONTROL_POINTS.map(([x, y, z, bank]) => ({
  x: x * LAYOUT_SCALE,
  y: z,
  z: -y * LAYOUT_SCALE,
  bank,
}));

function catmull(a, b, c, d, t, key) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * b[key]) + (-a[key] + c[key]) * t
    + (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * t2
    + (-a[key] + 3 * b[key] - 3 * c[key] + d[key]) * t3);
}

function buildSamples(steps = 18) {
  const samples = [];
  const count = CONTROL_POINTS.length;
  for (let index = 0; index < count; index += 1) {
    const a = CONTROL_POINTS[(index - 1 + count) % count];
    const b = CONTROL_POINTS[index];
    const c = CONTROL_POINTS[(index + 1) % count];
    const d = CONTROL_POINTS[(index + 2) % count];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      samples.push({
        x: catmull(a, b, c, d, t, 'x'),
        y: catmull(a, b, c, d, t, 'y'),
        z: catmull(a, b, c, d, t, 'z'),
        bank: catmull(a, b, c, d, t, 'bank'),
      });
    }
  }
  return samples;
}

const SAMPLES = buildSamples();
const CUMULATIVE = [0];
for (let index = 0; index < SAMPLES.length; index += 1) {
  const a = SAMPLES[index];
  const b = SAMPLES[(index + 1) % SAMPLES.length];
  CUMULATIVE.push(CUMULATIVE[index] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
}

export const RACING_TRACK_LENGTH = CUMULATIVE[CUMULATIVE.length - 1];

function wrapDistance(distance) {
  const finite = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  return finite % RACING_TRACK_LENGTH;
}

function segmentAt(distance) {
  let low = 0;
  let high = SAMPLES.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (CUMULATIVE[mid + 1] <= distance) low = mid + 1;
    else if (CUMULATIVE[mid] > distance) high = mid - 1;
    else return mid;
  }
  return Math.min(SAMPLES.length - 1, Math.max(0, low));
}

export function sampleRacingTrack(distance = 0) {
  const totalDistance = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  const wrapped = wrapDistance(totalDistance);
  const index = segmentAt(wrapped);
  const nextIndex = (index + 1) % SAMPLES.length;
  const startDistance = CUMULATIVE[index];
  const segmentLength = Math.max(0.0001, CUMULATIVE[index + 1] - startDistance);
  const alpha = (wrapped - startDistance) / segmentLength;
  const a = SAMPLES[index];
  const b = SAMPLES[nextIndex];
  const x = a.x + (b.x - a.x) * alpha;
  const y = a.y + (b.y - a.y) * alpha;
  const z = a.z + (b.z - a.z) * alpha;
  const tx = b.x - a.x;
  const ty = b.y - a.y;
  const tz = b.z - a.z;
  const magnitude = Math.max(0.0001, Math.hypot(tx, ty, tz));
  const tangent = { x: tx / magnitude, y: ty / magnitude, z: tz / magnitude };
  return {
    position: { x, y, z },
    tangent,
    // Three.js local +Z rotated by this yaw points along the horizontal
    // racing-line tangent. Vehicle models can add PI when their nose is -Z.
    heading: Math.atan2(tangent.x, tangent.z),
    bankRadians: (a.bank + (b.bank - a.bank) * alpha) * Math.PI / 180,
    distance: wrapped,
    lap: Math.floor(totalDistance / RACING_TRACK_LENGTH),
    progress: wrapped / RACING_TRACK_LENGTH,
  };
}

export function measureRacingTrackClearance({
  sampleSpacing = 2,
  minimumAlongDistance = 45,
  sameLevelTolerance = 4.8,
  requiredClearance = 20.6,
} = {}) {
  const points = [];
  for (let distance = 0; distance < RACING_TRACK_LENGTH; distance += sampleSpacing) {
    const pose = sampleRacingTrack(distance);
    points.push({ distance, ...pose.position });
  }

  let minimumSameLevelClearance = Number.POSITIVE_INFINITY;
  let conflictCount = 0;
  let closestPair = null;
  for (let left = 0; left < points.length; left += 1) {
    for (let right = left + 1; right < points.length; right += 1) {
      const forward = points[right].distance - points[left].distance;
      const along = Math.min(forward, RACING_TRACK_LENGTH - forward);
      if (along < minimumAlongDistance) continue;
      const vertical = Math.abs(points[left].y - points[right].y);
      if (vertical >= sameLevelTolerance) continue;
      const clearance = Math.hypot(
        points[left].x - points[right].x,
        points[left].z - points[right].z,
      );
      if (clearance < minimumSameLevelClearance) {
        minimumSameLevelClearance = clearance;
        closestPair = {
          firstDistance: points[left].distance,
          secondDistance: points[right].distance,
          alongDistance: along,
          verticalSeparation: vertical,
        };
      }
      if (clearance < requiredClearance) conflictCount += 1;
    }
  }

  return {
    valid: conflictCount === 0,
    minimumSameLevelClearance,
    requiredClearance,
    conflictCount,
    closestPair,
  };
}

export function validateRacingTrack({ sampleSpacing = 2 } = {}) {
  let maximumStep = 0;
  let minimumStep = Number.POSITIVE_INFINITY;
  let maximumGrade = 0;
  let previous = sampleRacingTrack(0);
  for (let distance = sampleSpacing; distance <= RACING_TRACK_LENGTH; distance += sampleSpacing) {
    const current = sampleRacingTrack(distance);
    const step = Math.hypot(
      current.position.x - previous.position.x,
      current.position.y - previous.position.y,
      current.position.z - previous.position.z,
    );
    maximumStep = Math.max(maximumStep, step);
    minimumStep = Math.min(minimumStep, step);
    maximumGrade = Math.max(maximumGrade, Math.abs(current.tangent.y));
    previous = current;
  }
  const start = sampleRacingTrack(0);
  const finish = sampleRacingTrack(RACING_TRACK_LENGTH);
  const closureError = Math.hypot(
    start.position.x - finish.position.x,
    start.position.y - finish.position.y,
    start.position.z - finish.position.z,
  );
  const clearance = measureRacingTrackClearance({ sampleSpacing });
  return {
    valid: closureError < 0.01 && maximumStep < sampleSpacing * 1.08
      && maximumGrade < 0.35 && clearance.valid,
    length: RACING_TRACK_LENGTH,
    closureError,
    maximumStep,
    minimumStep,
    maximumGrade,
    minimumSameLevelClearance: clearance.minimumSameLevelClearance,
    requiredClearance: clearance.requiredClearance,
    overlapConflictCount: clearance.conflictCount,
    closestConflictPair: clearance.closestPair,
    sampleCount: Math.ceil(RACING_TRACK_LENGTH / sampleSpacing),
  };
}
