const RED_PAINT_PATTERN = /(eclipse\s+candy\s+red|car\s*paint|body\s*paint|exterior\s*paint|candy\s*red)/i;
const RED_TRIM_PATTERN = /(deep\s+red\s+trim|red\s+trim|paint\s+trim)/i;
const PROTECTED_MATERIAL_PATTERN = /(tire|tyre|tread|rubber|slick|glass|canopy|window|windshield|carbon|brake|caliper|wheel|magnesium|steel|chrome|light|lamp|led|emissive|interior|seat|decal|logo|stripe|number|white|studio|floor)/i;
const PROTECTED_MESH_PATTERN = /(tire|tyre|tread|brake|caliper|spoke|headlight|tailled|rainled|stripe|number|studiofloor)/i;

export const RACING_RIVAL_PALETTES = Object.freeze([
  Object.freeze({
    id: 'NR-16',
    label: 'Cobalt',
    paint: 0x245cff,
    trim: 0x07183f,
    accent: 0xa9d2ff,
  }),
  Object.freeze({
    id: 'AX-09',
    label: 'Solar',
    paint: 0xff7417,
    trim: 0x4c1203,
    accent: 0xffd59b,
  }),
  Object.freeze({
    id: 'VX-21',
    label: 'Titanium',
    paint: 0xb8c7da,
    trim: 0x263548,
    accent: 0x8ee7ff,
  }),
]);

function finiteChannel(value) {
  const channel = Number(value);
  return Number.isFinite(channel) ? Math.max(0, Math.min(1, channel)) : 0;
}

/**
 * Identifies only painted exterior materials. It deliberately protects the
 * mechanical, glazing, lighting and decal layers even when their source color
 * contains red (for example tail LEDs and gold brake calipers).
 */
export function classifyRacingRivalMaterial({ materialName = '', meshName = '', color = null } = {}) {
  const name = String(materialName || '');
  const objectName = String(meshName || '');
  if (PROTECTED_MATERIAL_PATTERN.test(name) || PROTECTED_MESH_PATTERN.test(objectName)) return 'preserve';
  if (RED_TRIM_PATTERN.test(name)) return 'trim';
  if (RED_PAINT_PATTERN.test(name)) return 'paint';

  const r = finiteChannel(color?.r);
  const g = finiteChannel(color?.g);
  const b = finiteChannel(color?.b);
  const redDominant = r >= 0.16 && r > g * 1.55 && r > b * 1.35;
  return redDominant ? 'paint' : 'preserve';
}

export function getRacingRivalLod(relativeDistance, highDetailDistance = 72) {
  const distance = Math.abs(Number(relativeDistance) || 0);
  const threshold = Math.max(10, Number(highDetailDistance) || 72);
  return distance <= threshold ? 'high' : 'low';
}
