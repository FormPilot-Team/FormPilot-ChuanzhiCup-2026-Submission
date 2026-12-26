"use strict";
const CONFIG = {
  colors: colorMap,
  limits: [4000, 4000, 3500],
  crossColorChance: 0.65,
  slide: 560,
  speed: [52, 67, 82],
  perRound: 5,
  flip: 450,
  maxDistractors: [2, 3, 4],
  spawnClearance: 115,
  feedback: 1100,
  hold: 1900,
  pools: [
    [0, 1, 2, 5],
    [0, 1, 2, 3, 4, 5, 7],
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  ],
  titles: ["贝壳初识", "双牌寻色", "四位巡看"],
  gap: 108,
  itemWidthPercent: 9,
  fingerWidthCqw: 1.7,
  releaseMargin: 3,
  lost: 350,
  cdn: "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/",
};
const $ = (s) => document.querySelector(s),
  main = $("main"),
  area = $("#area"),
  board = $("#board"),
  tip = $("#tip"),
  modal = $("dialog");
const debug = new URLSearchParams(location.search).get("debug") === "1";
let names = basic.map((row) => row[0]);
const results = [];
$("#mode").onchange = describe;
$("#history").onclick = historyDialog;
$("#learn").onclick = () => review(() => {});
$("#review").onclick = () => {
  if (!paused) review(() => {});
};
describe();

let state = "home",
  round = 0,
  remaining = 0,
  waves = 0,
  streak = 0,
  targets = [],
  cue = null,
  nextCue = null;
let paused = false,
  calibration = 0,
  firstCorner,
  point = null,
  previous = null,
  last = performance.now(),
  resumeGame = false;
let bounds = [0.2, 0.2, 0.8, 0.8],
  sound = true,
  ctx;
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function note(freq, delay = 0) {
  if (!sound || !ctx) return;
  const osc = ctx.createOscillator(),
    gain = ctx.createGain(),
    t = ctx.currentTime + delay;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.001, t);
  gain.gain.exponentialRampToValueAtTime(0.1, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.28);
}
function dialog(title, body, actions, st = null) {
  paused = true;
  previous = null;
  $("#finger").hidden = true;
  modal.replaceChildren();
  for (const [tag, value] of [
    ["h2", title],
    ["p", body],
  ]) {
    const e = document.createElement(tag);
    e.textContent = value;
    if (tag === "h2") e.id = "title";
    modal.append(e);
  }
  if (st) {
    const grid = document.createElement("div");
    grid.className = "metrics";
    for (const [key, val] of [
      ["正确", st.good],
      ["错误", st.bad],
      ["超时", st.timeout],
    ]) {
      const box = document.createElement("span"),
        b = document.createElement("b");
      b.textContent = val;
      box.textContent = key;
      box.append(b);
      grid.append(box);
    }
    const score = document.createElement("strong");
    score.className = "score";
    score.textContent = st.score + " 分";
    modal.querySelector("p").before(score, grid);
  }
  for (const [label, run] of actions) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = () => {
      window.speechSynthesis?.cancel();
      modal.close();
      paused = false;
      last = performance.now();
      previous = null;
      run();
    };
    modal.append(b);
  }
  modal.lastChild.className = "primary";
  if (!modal.open) modal.showModal();
}
modal.oncancel = (e) => e.preventDefault();
function home() {
  stopCamera();
  state = "home";
  calibration = 0;
  paused = false;
  point = previous = null;
  $("#cover").hidden = false;
  $("#world").hidden = true;
  $("#finger").hidden = true;
}
function menu(help = false) {
  if (paused || state === "home") return;
  if (state === "setup" && !calibration) return;
  dialog(
    help ? "怎么玩" : "休息一下",
    help
      ? descriptions[mode] +
          "\n同色出击时，字义和字色一致才碰。双牌分别比较，均不一致就等。\n只碰字色或词义时，以 ◆ 牌为准。碰对 +10，抢先或碰错 −5，超时 0。可开启辅助符号。"
      : "时间已暂停",
    [
      ["返回首页", home],
      ...(help
        ? [
            [
              main.classList.contains("marked") ? "关闭符号" : "开启符号",
              () => main.classList.toggle("marked"),
            ],
          ]
        : []),
      ["重新校准", () => calibrate(state !== "setup")],
      ["继续游戏", () => {}],
    ],
  );
}
$("#pause").onclick = () => menu();
$("#help").onclick = () => menu(true);
$("#sound").onclick = () => {
  sound = !sound;
  $("#sound").textContent = sound ? "声音开" : "声音关";
  ctx?.resume();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) menu();
});
function hud() {
  const progress =
    mode === "timed"
      ? Math.ceil(budget / 1000) + " 秒"
      : "第 " +
        (round + 1) +
        " 轮 " +
        Math.min(
          CONFIG.perRound,
          1 +
            results.length -
            round * CONFIG.perRound -
            (state === "feedback" ? 1 : 0),
        ) +
        "/" +
        CONFIG.perRound;
  $("#hud").textContent = calibration
    ? "舒适范围校准"
    : state === "setup"
      ? "准备摄像头…"
      : state.startsWith("teach")
        ? "集市练习"
        : progress + "　" + stats(results).score + " 分";
}
// 生成时按最新指尖位置留出空区。多次随机放置失败时改用宽间距格点。
let fingertip = null;
// 单位为商品区宽度的千分之一，纵向使用相同的屏幕尺度。
let hitRadius = 0,
  verticalScale = 1,
  dealAge = 0,
  entranceMs = 0,
  decisionLimit = 0;
function measureContact() {
  const width = area.clientWidth;
  if (!width) return;
  const fingerWidth = (main.clientWidth * CONFIG.fingerWidthCqw) / 100;
  hitRadius = CONFIG.itemWidthPercent * 5 + (500 * fingerWidth) / width;
  verticalScale = area.clientHeight / 400 / (width / 1000);
}
new ResizeObserver(() => {
  measureContact();
  previous = null;
}).observe(area);

function freePosition(p, placed) {
  return (
    (!fingertip ||
      Math.hypot(p.x - fingertip.x, p.y - fingertip.y) >=
        CONFIG.spawnClearance) &&
    placed.every((t) => Math.hypot(p.x - t.x, p.y - t.y) >= 130)
  );
}
function positions(count) {
  const placed = [];
  for (let i = 0; i < 200 && placed.length < count; i++) {
    const p = { x: 55 + 890 * Math.random(), y: 58 + 284 * Math.random() };
    if (freePosition(p, placed)) placed.push(p);
  }
  if (placed.length === count) return placed;
  const grid = [];
  for (const x of [70, 285, 500, 715, 930])
    for (const y of [65, 335]) {
      if (freePosition({ x, y }, [])) grid.push({ x, y });
    }
  return shuffled(grid).slice(0, count);
}
function arrange(colors) {
  area.replaceChildren();
  previous = null;
  measureContact();
  const spots = positions(colors.length);
  // 先独立洗牌造型，再随机配色。首轮从四种贝类中重复取样。
  const pool = CONFIG.pools[round],
    shapes = [...shuffled(pool), ...shuffled(pool)];
  targets = shuffled(colors).map((color, i) => {
    const shape = state.startsWith("teach")
      ? { blue: 1, green: 5, red: 0 }[color]
      : shapes[i];
    const e = item(color, shape);
    area.append(e);
    const angle = Math.random() * Math.PI * 2;
    return {
      color,
      shape,
      e,
      ...spots[i],
      vx: Math.cos(angle),
      vy: Math.sin(angle),
      armed: false,
    };
  });
  draw();
}
function draw() {
  for (const t of targets) {
    t.e.style.left = t.x / 10 + "%";
    t.e.style.top = t.y / 4 + "%";
    t.e.style.width = CONFIG.itemWidthPercent + "%";
    t.e.classList.toggle("guide", state === "teachHit" && t.color === "blue");
  }
}
// 先尝试移动，若与其他商品过近则反射速度并保留原位置，避免挤到边界重叠。
function move(dt) {
  const step = (dt * (mode === "beginner" ? 45 : CONFIG.speed[round])) / 1000;
  for (const t of targets) {
    if (t.x + step * t.vx < 50 || t.x + step * t.vx > 950) t.vx *= -1;
    if (t.y + step * t.vy < 50 || t.y + step * t.vy > 350) t.vy *= -1;
    const x = t.x + step * t.vx,
      y = t.y + step * t.vy;
    const other = targets.find(
      (o) => o !== t && Math.hypot(x - o.x, y - o.y) < CONFIG.gap,
    );
    if (!other) {
      t.x = x;
      t.y = y;
      continue;
    }
    const d = Math.hypot(t.x - other.x, t.y - other.y),
      nx = (t.x - other.x) / d,
      ny = (t.y - other.y) / d;
    const dot = t.vx * nx + t.vy * ny;
    if (dot < 0) {
      t.vx -= 2 * dot * nx;
      t.vy -= 2 * dot * ny;
    }
  }
  draw();
}
function label(text, color, hot) {
  board.classList.remove("focusSign");
  $("#rope").className = "";
  board.style.transform = "";
  board.dataset.symbol = symbols[color] || "";
  board.textContent = text;
  board.style.color = CONFIG.colors[color] || "#482e1b";
  board.classList.toggle("hot", hot);
}
function teach(second) {
  state = second ? "teachHit" : "teachWait";
  remaining = CONFIG.hold;
  if (second) note(880);
  label("blue", second ? "blue" : "red", second);
  arrange(["blue", "green", "red"]);
  tip.textContent = second
    ? "字义和字色一致，碰蓝色鹦鹉螺。正局没有金边和提示音"
    : "红字写着 blue，先忍住，别碰商品";
  hud();
}
function trial() {
  // 第一张也可能一致，避免玩家形成固定等待节奏。
  rule = selectRule();
  waves =
    rule === "match"
      ? Math.floor(Math.random() * (CONFIG.maxDistractors[level()] + 1))
      : 0;
  if (mode === "switch") {
    state = "announce";
    remaining = 850;
    board.replaceChildren();
    board.removeAttribute("data-symbol");
    board.classList.remove("focusSign", "hot");
    area.replaceChildren();
    targets = [];
    cue = null;
    showRule();
    hud();
    return;
  }
  flip();
}
function flip() {
  area.querySelectorAll(".touch-result").forEach((b) => b.remove());
  showRule();

  tip.classList.remove("mistake", "good");
  if (cue && cue.level !== level() && level() > 0) {
    showDeal({ level: level(), cards: [] });
  }
  nextCue = createDeal(level(), waves === 0, cue, rule);
  waves--;
  state = "flip";
  remaining = level() === 2 ? CONFIG.slide : CONFIG.flip;
  for (const t of targets) t.e.classList.remove("guide", "missed", "won");
  board.classList.remove("hot");
  hud();
}
function turn(dt) {
  const duration = level() === 2 ? CONFIG.slide : CONFIG.flip;
  remaining = Math.max(0, remaining - dt);
  const half = duration / 2;
  if (remaining > half) {
    positionSigns((remaining - half) / half, false);
    return;
  }
  cue = nextCue;
  showDeal(cue);
  const mentioned = new Set(cue.cards.flatMap((card) => [card.word, card.ink]));
  const others = shuffled(names.filter((color) => !mentioned.has(color)));
  arrange([...mentioned, ...others.slice(0, 6 - mentioned.size)]);
  // 本帧首次显示新商品，同时接受触碰。进场动画用时不占用牌就位后的阅读时间。
  entranceMs = remaining;
  decisionLimit = limit() + entranceMs;
  dealAge = 0;
  remaining = decisionLimit;
  state = cue.target ? "active" : "wait";
  positionSigns(1 - entranceMs / half, true);
  if (fingertip) collide(fingertip, point);
}
function sparkle(t) {
  for (let i = 0; i < 12; i++) {
    const e = document.createElement("span"),
      a = (i * Math.PI) / 6;
    e.className = "spark";
    e.textContent = "✦";
    e.style.left = t.x / 10 + "%";
    e.style.top = t.y / 4 + "%";
    area.append(e);
    e.animate(
      [
        { opacity: 1 },
        {
          opacity: 0,
          translate: Math.cos(a) * 90 + "px " + Math.sin(a) * 90 + "px",
        },
      ],
      650,
    ).onfinish = () => e.remove();
  }
}
function finish(t, reactionMs = dealAge) {
  if (state !== "active" && state !== "wait") return;
  const early = state === "wait";
  const score = !t ? 0 : !early && t.color === cue.target ? 10 : -5;
  if (early) waits++;
  results.push({
    round,
    score,
    early,
    word: cue.target ?? cue.cards[0].word,
    ms: early ? null : Math.round(reactionMs),
  });
  positionSigns(1, true);
  board.style.transform = "";
  state = "feedback";
  remaining = CONFIG.feedback;
  board.classList.remove("hot");
  streak = score > 0 ? streak + 1 : 0;
  best = Math.max(streak, best);
  tip.classList.toggle("mistake", score <= 0);
  tip.classList.toggle("good", score > 0);
  if (t) {
    t.e.classList.add(score > 0 ? "won" : "missed");
    const badge = document.createElement("b");
    badge.className = "touch-result";
    badge.textContent = score > 0 ? "+10" : "−5";
    badge.style.left = t.x / 10 + "%";
    badge.style.top = t.y / 4 + "%";
    badge.classList.toggle("loss", score < 0);
    area.append(badge);
  }
  tip.textContent = early
    ? "出手太早 −5　字义和字色不同"
    : score > 0
      ? "收集成功 +10　连续答对 " + streak + " 题"
      : t
        ? "碰错了 −5"
        : "时间到，本题 0 分";
  hud();
  if (score > 0) {
    sparkle(t);
    const scale = [0, 2, 4, 7, 9],
      i = (streak - 1) % 15;
    const f = 196 * 2 ** ((scale[i % 5] + 12 * Math.floor(i / 5)) / 12);
    note(f);
    note(f * 1.5, 0.09);
    if (streak % 5 === 0) note(f * 2, 0.18);
  } else {
    note(135);
    note(96, 0.09);
  }
}
// 输入和商品在相邻识别样本间都会移动。在商品的相对坐标中求第一次接触。
function contactFraction(x, y, dx, dy, radius) {
  const gap = x * x + y * y - radius * radius;
  if (gap <= 0) return 0;
  const speed2 = dx * dx + dy * dy;
  const dot = x * dx + y * dy;
  const discriminant = dot * dot - speed2 * gap;
  if (!speed2 || dot >= 0 || discriminant < 0) return Infinity;
  const t = gap / (-dot + Math.sqrt(discriminant));
  return t <= 1 ? t : Infinity;
}

function collide(p, sample) {
  // 同一摄像头样本可跨多个绘制帧。在收到下一次识别结果前，不能因商品移动而清除触碰资格。
  if (previous && previous.sample === sample) return;
  const baseline = previous;
  previous = { x: p.x, y: p.y, sample, age: dealAge };
  const handX = baseline ? p.x - baseline.x : 0;
  const handY = baseline ? (p.y - baseline.y) * verticalScale : 0;
  let first = Infinity,
    chosen = null;
  for (const t of targets) {
    const oldX = t.sampleX,
      oldY = t.sampleY;
    t.sampleX = t.x;
    t.sampleY = t.y;
    const distance = Math.hypot(p.x - t.x, (p.y - t.y) * verticalScale);
    if (!baseline) {
      t.armed = distance > hitRadius;
      continue;
    }
    if (!t.armed) {
      t.armed = distance > hitRadius + CONFIG.releaseMargin;
      continue;
    }
    const x = baseline.x - oldX,
      y = (baseline.y - oldY) * verticalScale;
    const dx = handX - (t.x - oldX),
      dy = handY - (t.y - oldY) * verticalScale;
    const at = contactFraction(x, y, dx, dy, hitRadius);
    if (!Number.isFinite(at)) continue;
    // 指尖必须在主动接近接触面。商品漂到静止的手上时，离开后可再次触碰。
    const inward = (x + at * dx) * handX + (y + at * dy) * handY;
    if (inward >= 0) {
      if (distance <= hitRadius) t.armed = false;
      continue;
    }
    if (at < first) {
      first = at;
      chosen = t;
    }
  }
  if (!chosen) return;
  const when = baseline.age + (dealAge - baseline.age) * first;
  if ((state === "active" || state === "wait") && when >= decisionLimit) return;
  if (state === "teachWait") {
    hintHold = 800;
    remaining = CONFIG.hold;
    tip.textContent = "再试一次，把手移开，等字义与字色一致";
    chosen.armed = false;
  } else if (state === "teachHit") {
    if (chosen.color === "blue") {
      note(720);
      dialog(
        "练习完成",
        descriptions[mode] +
          "\n" +
          (mode === "timed"
            ? budget / 1000 + " 秒连续挑战"
            : "共三轮，每轮 " + CONFIG.perRound + " 题") +
          "。碰对 +10，碰错或抢先 −5，超时 0。",
        [["开始挑战", trial]],
      );
    } else tip.textContent = "再试一次，碰箭头指向的蓝色鹦鹉螺";
  } else finish(chosen, when);
}
