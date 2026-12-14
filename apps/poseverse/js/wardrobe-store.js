export const OUTFIT_ITEMS = Object.freeze([
  Object.freeze({
    id: 'outfit-purple',
    name: '云端训练服',
    tone: '轻量训练',
    asset: 'assets/img/poseverse-boy-v1.png',
    model: 'assets/models/outfits/cloud-training.glb',
    price: 0,
    currency: 'coins',
    description: '轻量短袖训练套装，适合赛车、节奏和全身体感训练。',
  }),
  Object.freeze({
    id: 'outfit-gray',
    name: '云端卫衣',
    tone: '雾灰',
    asset: 'assets/img/outfit-gray-v1.png',
    model: 'assets/models/outfits/cloud-hoodie.glb',
    price: 360,
    currency: 'coins',
    description: '柔和雾灰与青蓝拉链，适合恢复和拉伸计划。',
  }),
  Object.freeze({
    id: 'outfit-black',
    name: '夜行夹克',
    tone: '墨黑',
    asset: 'assets/img/outfit-black-v1.png',
    model: 'assets/models/outfits/night-jacket.glb',
    price: 580,
    currency: 'coins',
    description: '低调夜行配色，带紫色导光线和青蓝安全标识。',
  }),
]);

const COLLECTIBLE_ITEMS = Object.freeze([
  Object.freeze({
    id: 'companion-posebot',
    name: '星环伙伴',
    category: 'partner',
    asset: 'assets/img/poseverse-robot-v3.png',
    price: 600,
    currency: 'coins',
    description: 'PoseVerse 互动机器人伙伴。',
  }),
  Object.freeze({
    id: 'sticker-star',
    name: '星光贴片',
    category: 'collectible',
    asset: 'assets/img/star-yellow-v2.png',
    price: 180,
    currency: 'coins',
    description: '训练完成时闪耀的星光贴片。',
  }),
  Object.freeze({
    id: 'charm-windchime',
    name: '绿叶风铃',
    category: 'collectible',
    asset: 'assets/img/windchime-green-v2.png',
    price: 220,
    currency: 'coins',
    description: '适合休息元境的清新风铃挂饰。',
  }),
]);

export const STORE_ITEMS = Object.freeze([
  ...OUTFIT_ITEMS.map((item) => Object.freeze({ ...item, category: 'outfit' })),
  ...COLLECTIBLE_ITEMS,
]);

export const DEFAULT_COMMERCE_STATE = Object.freeze({
  coins: 1250,
  gems: 578,
  owned: Object.freeze(['outfit-purple']),
});

export const DEFAULT_WARDROBE_STATE = Object.freeze({
  equipped: 'outfit-purple',
  preview: 'outfit-purple',
});

const LEGACY_IDS = Object.freeze(Object.fromEntries([
  ...OUTFIT_ITEMS.map((item) => [item.name, item.id]),
  ['元境训练服', 'outfit-purple'],
  ['轻量运动衫', 'outfit-purple'],
  ['竞技外套', 'outfit-gray'],
  ['守护风衣', 'outfit-black'],
  ['outfit-blue', 'outfit-purple'],
  ['outfit-silver', 'outfit-gray'],
  ['outfit-navy', 'outfit-black'],
  ...COLLECTIBLE_ITEMS.map((item) => [item.name, item.id]),
]));

const STORE_ITEM_IDS = new Set(STORE_ITEMS.map((item) => item.id));
const OUTFIT_IDS = new Set(OUTFIT_ITEMS.map((item) => item.id));

function normalizeId(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return LEGACY_IDS[value] || value;
}

function normalizeBalance(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.floor(numeric) : fallback;
}

export function normalizeCommerceState(value = {}) {
  const owned = Array.isArray(value.owned) ? value.owned : [];
  const normalizedOwned = owned
    .map((id) => normalizeId(id))
    .filter((id) => STORE_ITEM_IDS.has(id));

  return {
    coins: normalizeBalance(value.coins, DEFAULT_COMMERCE_STATE.coins),
    gems: normalizeBalance(value.gems, DEFAULT_COMMERCE_STATE.gems),
    owned: [...new Set([...DEFAULT_COMMERCE_STATE.owned, ...normalizedOwned])],
  };
}

export function normalizeWardrobeState(value = {}, commerce = DEFAULT_COMMERCE_STATE) {
  const normalizedCommerce = normalizeCommerceState(commerce);
  const equippedCandidate = normalizeId(value.equipped, DEFAULT_WARDROBE_STATE.equipped);
  const previewCandidate = normalizeId(value.preview, equippedCandidate);
  const equipped = OUTFIT_IDS.has(equippedCandidate) && normalizedCommerce.owned.includes(equippedCandidate)
    ? equippedCandidate
    : DEFAULT_WARDROBE_STATE.equipped;
  const preview = OUTFIT_IDS.has(previewCandidate) ? previewCandidate : equipped;
  return { equipped, preview };
}

export function findStoreItem(itemId) {
  return STORE_ITEMS.find((item) => item.id === normalizeId(itemId)) || null;
}

export function findOutfit(itemId) {
  return OUTFIT_ITEMS.find((item) => item.id === normalizeId(itemId)) || OUTFIT_ITEMS[0];
}

export function purchaseStoreItem(value, itemId) {
  const commerce = normalizeCommerceState(value);
  const item = findStoreItem(itemId);
  if (!item) return { ok: false, reason: 'not-found', commerce, item: null };
  if (commerce.owned.includes(item.id)) return { ok: false, reason: 'owned', commerce, item };
  if (commerce[item.currency] < item.price) return { ok: false, reason: 'insufficient', commerce, item };

  return {
    ok: true,
    reason: 'purchased',
    item,
    commerce: {
      ...commerce,
      [item.currency]: commerce[item.currency] - item.price,
      owned: [...commerce.owned, item.id],
    },
  };
}

export function equipOutfit(value, outfitId, commerce = DEFAULT_COMMERCE_STATE) {
  const wardrobe = normalizeWardrobeState(value, commerce);
  const item = findOutfit(outfitId);
  const normalizedCommerce = normalizeCommerceState(commerce);
  if (!normalizedCommerce.owned.includes(item.id)) {
    return { ok: false, reason: 'locked', wardrobe: { ...wardrobe, preview: item.id }, item };
  }
  return { ok: true, reason: 'equipped', wardrobe: { equipped: item.id, preview: item.id }, item };
}
