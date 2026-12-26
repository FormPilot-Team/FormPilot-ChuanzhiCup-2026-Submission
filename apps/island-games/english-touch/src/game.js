let phase = "home",
  session,
  last = performance.now(),
  hint = "";
function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function message(text) {
  hint = text;
  $("#hint").textContent = text;
}
function banner(text, wait = false) {
  $("#banner").classList.toggle("wait", wait);
  $("#banner").textContent = text;
}
function controls(enabled) {
  for (const b of document.querySelectorAll("nav button"))
    b.hidden = enabled ? b.id === "cancel" : b.id !== "cancel";
  $("#sound").textContent = muted ? "声音关" : "声音开";
}
function home() {
  quiet();
  stopCamera();
  phase = "home";
  $("#room").hidden = true;
  $("#home").hidden = false;
  field.replaceChildren();
  dashboard();
  if ($("#book").value === "review") units();
}
function start(list, label, cursorKey, simulation) {
  stopCamera();
  phase = "loading";
  mouse = simulation;
  session = {
    list,
    label,
    cursorKey,
    rows: [],
    missed: [],
    mastered: 0,
    mode: $("#mode").value,
    limit: Number($("#pace").value) * 1000,
  };
  $("#home").hidden = true;
  $("#room").hidden = false;
  $("details").hidden = mouse;
  field.replaceChildren();
  $("#prompt").hidden = true;
  $("#counter").textContent = label;
  banner("准备摄像头…");
  message("请允许浏览器使用摄像头");
  controls(false);
  connect();
}
function promptWord(w, kind) {
  const box = $("#prompt");
  box.replaceChildren();
  if (kind === "listen") box.textContent = "♪ 听一听";
  else if (kind === "translate") box.textContent = w.zh;
  else box.append(w.word, element("small", "/" + w.phonetic + "/"));
}
function optionsFor(w) {
  // 同源抽取干扰项。排除重复词形和相同释义，图卡与文字牌不混排。
  const source = lists[w.id.split("-")[0]];
  const selected = [w];
  for (const item of shuffle(source)) {
    if (selected.some((a) => a.word === item.word || a.zh === item.zh))
      continue;
    selected.push(item);
    if (selected.length === 4) break;
  }
  return selected;
}
function deal(entries, kind) {
  previous = null;
  field.classList.toggle("observe", phase === "observe");
  field.replaceChildren();
  session.cards = shuffle(entries).map((word, i) => {
    const node = card(word, kind);
    if (phase === "demo" && word === session.current)
      node.classList.add("guide");
    field.append(node);
    return { node, word, i };
  });
  session.age = 0;
  animate(0);
}
function animate(dt) {
  session.age += dt;
  for (const t of session.cards) {
    const angle = session.age / 800 + t.i * 2;
    t.x = (t.i + 0.5) / 3 + Math.sin(angle) * 0.026;
    t.y = 0.52 + Math.cos(angle) * 0.095;
    position(t.node, t.x, t.y);
  }
}
function demo() {
  phase = "demo";
  session.current = session.list[0];
  session.kind = "read";
  deal(optionsFor(session.current).slice(0, 3), "read");
  refresh();
  repeat();
}
function question() {
  phase = "observe";
  const index = session.rows.length;
  session.current = session.list[index];
  session.kind =
    session.mode === "quest"
      ? index >= Math.ceil((session.list.length * 2) / 3)
        ? "listen"
        : index % 2
          ? "translate"
          : "read"
      : session.mode;
  const [answer, a, b, c] = optionsFor(session.current);
  session.options = [answer, a, b];
  deal([a, b, c], session.kind);
  session.left = 1500;
  refresh();
}
function attack() {
  phase = "active";
  session.left = session.limit;
  deal(session.options, session.kind);
  refresh();
  repeat();
}
function counter() {
  const s = session;
  $("#counter").textContent =
    phase === "demo"
      ? "示范题 · 不计分"
      : s.rows.length +
        1 +
        " / " +
        s.list.length +
        "　" +
        s.rows.filter((r) => r.correct).length * 10 +
        " 分" +
        (phase === "active" ? "　" + (s.left / 1000).toFixed(1) + " 秒" : "");
}
function refresh() {
  counter();
  const waiting = phase === "observe";
  $("#repeat").hidden = waiting || session.kind === "translate";
  banner(
    waiting
      ? "Ⅱ　观察 · 不要碰"
      : phase === "demo"
        ? "↓　跟着箭头试一试"
        : "◎　出击 · 找到匹配项",
    waiting,
  );
  if (waiting) $("#prompt").textContent = "等一等";
  else promptWord(session.current, session.kind);
  message(
    waiting
      ? "干扰波来了，把食指移到卡片外"
      : phase === "demo"
        ? "移动食指，碰一下箭头指向的卡片"
        : session.kind === "translate"
          ? "看中文，碰英文单词"
          : session.current.iconKey
            ? "碰对应的绘本插画"
            : "碰对应的中文释义",
  );
}
// 用相邻食指样本的相对线段检测穿越，静止手和首个样本不计分。
function touched(p) {
  const prev = previous;
  if (prev?.sample === p.sample) return;
  previous = p;
  let first = Infinity,
    hit;
  for (const t of session.cards) {
    const before = t.sample;
    t.sample = { x: t.x, y: t.y };
    if (!prev || !before) continue;
    const dx = p.x - prev.x,
      dy = p.y - prev.y;
    const x = prev.x - before.x,
      y = prev.y - before.y;
    const a = (t.node.offsetWidth / field.clientWidth) * 0.49,
      b = (t.node.offsetHeight / field.clientHeight) * 0.49;
    if (Math.abs(x) <= a && Math.abs(y) <= b) continue;
    let start = 0,
      end = 1;
    for (const [offset, speed, radius, motion] of [
      [x, dx - t.x + before.x, a, dx],
      [y, dy - t.y + before.y, b, dy],
    ]) {
      if (Math.abs(speed) < 1e-8) {
        if (Math.abs(offset) > radius) end = -1;
        continue;
      }
      const low = (-radius - offset) / speed,
        high = (radius - offset) / speed;
      const entry = Math.min(low, high);
      if (entry > start) {
        start = entry;
        if (motion * speed <= 0) end = -1;
      }
      end = Math.min(end, Math.max(low, high));
    }
    if (start <= end && start < first) {
      first = start;
      hit = t;
    }
  }
  return hit;
}
function resolve(hit) {
  const s = session,
    w = s.current;
  const correct = hit?.word === w;
  if (phase === "demo") {
    if (!correct) {
      message("没关系，跟着箭头再试一次");
      return;
    }
    show(
      "示范完成",
      "先观察，忍住不碰。看到「出击」再触碰唯一匹配的卡片。\n答对得 10 分，抢先、选错或超时都会进入错词本。",
      [["开始挑战", question, true]],
    );
    return;
  }
  if (!["observe", "active"].includes(phase)) return;
  const cause = !hit
    ? "时间到了"
    : phase === "observe"
      ? "出手太早了"
      : "再认一认";
  phase = "feedback";
  $("#repeat").hidden = true;
  quiet();
  s.rows.push({ correct, ms: s.age });
  if (s.cursorKey)
    profile.next[s.cursorKey] = ((profile.next[s.cursorKey] || 0) + 1) % 20;
  if (grade(w, correct)) s.mastered++;
  if (!correct) {
    s.missed.push(w);
    show(cause, "这张卡已收进错词本，连续答对两次即可掌握。", [
      [s.rows.length === s.list.length ? "查看成果" : "下一题", advance, true],
    ]);
    $("#notice").before(detail(w));
    readCard(w);
    return;
  }
  hit.node.classList.add("won");
  banner("★　答对了　+10");
  message("做得好！把手移回空处");
  s.left = 1200;
  readAloud("Well done!");
}
function advance() {
  if (session.rows.length < session.list.length) question();
  else settle();
}
function settle() {
  phase = "results";
  stopCamera();
  const s = session,
    good = s.rows.filter((r) => r.correct),
    n = good.length;
  const score = n * 10,
    accuracy = Math.round((100 * n) / s.rows.length) + "%";
  const mean = n
    ? Math.round(good.reduce((sum, r) => sum + r.ms, 0) / n) + " 毫秒"
    : "—";
  recordSession(score, accuracy, mean);
  const actions = [
    ["返回首页", home],
    ["再玩一次", () => start(s.list, s.label, "", mouse), !s.missed.length],
  ];
  if (s.missed.length)
    actions.push([
      "立即重练本局错词",
      () => start(s.missed, "本局错词", "", mouse),
      true,
    ]);
  show(
    "探险成果 · " + score + " 分",
    s.label +
      "　·　正确率 " +
      accuracy +
      "　·　平均正确反应 " +
      mean +
      "\n新掌握 " +
      s.mastered +
      " 词　·　本局错词 " +
      s.missed.length +
      " 个",
    actions,
  );
  wordList(s.missed);
  if (saveError)
    $("#notice").textContent = "浏览器未能保存，请检查本地存储设置。";
}
function pause(help = false) {
  if (modal.open || ["home", "loading", "results"].includes(phase)) return;
  const resume = () => {
    if (["active", "demo"].includes(phase)) repeat();
  };
  show(
    help ? "玩法说明" : "休息一下",
    help
      ? "依次触碰两个泡泡。示范题跟随箭头。\n观察时保持手在空处，出击时用食指主动碰卡片。\n听音时可重听。手离开画面会暂停答题。"
      : "时间已暂停，准备好后继续。",
    [
      ["返回首页", home],
      [
        "重新校准",
        () => calibrate(phase === "calibrate" ? resumePhase : phase),
      ],
      ["继续游戏", resume, true],
    ],
  );
}
function update(dt) {
  if (
    modal.open ||
    document.hidden ||
    ["home", "loading", "results"].includes(phase)
  )
    return;
  if (phase === "feedback") {
    session.left -= dt;
    if (session.left <= 0) advance();
    return;
  }
  if (!point || (!mouse && performance.now() - seen > 350)) {
    if (!missing) quiet();
    missing = true;
    held = 0;
    previous = null;
    cursor.hidden = true;
    bubble.style.setProperty("--dwell", "0%");
    $("#hint").textContent = mouse ? "移入鼠标继续" : "请让食指回到画面中";
    return;
  }
  if (missing) {
    missing = false;
    dt = 0;
    message(hint);
    if (["demo", "active"].includes(phase)) repeat();
  }
  if (phase === "calibrate") {
    dwell(dt);
    return;
  }
  const p = mapTip();
  animate(dt);
  if (phase !== "demo") {
    session.left -= dt;
    if (session.left <= 0) {
      if (phase === "observe") attack();
      else resolve(null);
      return;
    }
    counter();
  }
  const hit = touched(p);
  if (hit) resolve(hit);
}
function frame(now) {
  const dt = Math.min(100, Math.max(0, now - last));
  last = now;
  update(dt);
  requestAnimationFrame(frame);
}
$("#cancel").onclick = home;
$("#help").onclick = () => pause(true);
$("#pause").onclick = () => pause();
$("#repeat").onclick = repeat;
$("#sound").onclick = () => {
  muted = !muted;
  if (muted) quiet();
  $("#sound").textContent = muted ? "声音关" : "声音开";
  repeat();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
init();
requestAnimationFrame(frame);
