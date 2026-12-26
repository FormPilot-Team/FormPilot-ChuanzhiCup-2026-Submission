// 透明图集的裁切框和各自的明暗分段。按笔触亮度映射新颜色，保留绘画层次。
const pieces = [
  [22, 27, 386, 360, 30, 88, 145, 217],
  [423, 22, 394, 356, 25, 100, 164, 224],
  [841, 9, 388, 383, 30, 120, 176, 220],
  [24, 402, 378, 379, 33, 151, 175, 207],
  [426, 393, 358, 392, 22, 80, 148, 224],
  [829, 398, 402, 382, 33, 109, 167, 225],
  [18, 808, 379, 397, 11, 33, 83, 165],
  [412, 792, 379, 437, 15, 58, 155, 216],
  [850, 792, 359, 458, 22, 218, 243, 255],
];
const cache = new Map();
function paint(shape, color) {
  const key = shape + color;
  if (cache.has(key)) return cache.get(key);
  const [x, y, w, h, lo, mid, hi, shine] = pieces[shape],
    s = 216,
    k = s / Math.max(w, h);
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  g.drawImage(
    $("#atlas"),
    x,
    y,
    w,
    h,
    (s - w * k) / 2,
    (s - h * k) / 2,
    w * k,
    h * k,
  );
  const im = g.getImageData(0, 0, s, s),
    p = im.data;
  const rgb = CONFIG.colors[color]
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
  const mix = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
  const edge = [55, 29, 21],
    cream = [255, 242, 203];
  const shades = [
    edge,
    mix(edge, rgb, 0.32),
    rgb,
    mix(rgb, [255, 254, 253], color === "black" ? 0.18 : 0.32),
    cream,
  ];
  const stops = [0, lo, mid, hi, shine];
  const lut = Array.from({ length: 256 }, (_, v) => {
    let j = 1;
    while (j < 4 && v > stops[j]) j++;
    return mix(
      shades[j - 1],
      shades[j],
      Math.min(1, (v - stops[j - 1]) / (stops[j] - stops[j - 1])),
    );
  });
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const v = Math.round((p[i] + p[i + 1] + p[i + 2]) / 3);
    // 保留原稿的高光、珍珠和瓶中信，避免深色商品丢失细节。
    if (v >= shine && shape !== 8) continue;
    const tint = lut[v],
      keep = color === "white" || color === "black" ? 0 : 0.065;
    for (let j = 0; j < 3; j++)
      p[i + j] = tint[j] * (1 - keep) + p[i + j] * keep;
  }
  g.putImageData(im, 0, 0);
  cache.set(key, c);
  return c;
}
function item(color, shape = 5) {
  const e = document.createElement("i"),
    c = document.createElement("canvas"),
    mark = document.createElement("em");
  e.className = "shell";
  c.width = c.height = 216;
  c.getContext("2d").drawImage(paint(shape, color), 0, 0);
  mark.textContent = symbols[color];
  e.append(c, mark);
  return e;
}
async function openMarket() {
  try {
    await $("#atlas").decode();
    for (const [s, c] of [
      [0, "red"],
      [1, "blue"],
      [4, "green"],
      [3, "yellow"],
      [5, "purple"],
    ])
      $("#trio").append(item(c, s));
    $("#start").disabled = false;
    $("#start").textContent = "开始游戏";
    // 空闲时预热，首次换牌不用同时处理六张图片。
    let i = 0;
    function warm() {
      paint(i % 9, Object.keys(CONFIG.colors)[Math.floor(i / 9)]);
      if (++i < 81) setTimeout(warm, 24);
    }
    warm();
  } catch (e) {
    $("#start").textContent = "素材加载失败，请重新打开";
    console.error(e);
  }
}
