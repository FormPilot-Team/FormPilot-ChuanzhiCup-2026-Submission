// Product flow, sorting rules, live guidance and results.
let sceneKey = "workshop",
  bins = workshopBins,
  items = workshopItems;
let selected = null,
  done = new Set(),
  streak = 0,
  nextItem = 5,
  depositing = false,
  tutorialActive = false,
  tutorialStep = "approach",
  tutorialInput = "touch",
  tutorialItemId = "soft_brush";
let slots = items.slice(0, 5),
  isPaused = false;
const $ = (s) => document.querySelector(s);
const objects = $("#objects"),
  storage = $("#storage"),
  toast = $("#toast");
const debugEnabled = new URLSearchParams(location.search).get("debug") === "1";
const debugLog = (...values) => {
  if (debugEnabled) console.info(...values);
};
let sessionEpoch = 0,
  transitionTimer = null,
  recalibrating = false;
function cancelTransitions() {
  sessionEpoch++;
  clearTimeout(transitionTimer);
  transitionTimer = null;
}
function scheduleTransition(action, delay) {
  clearTimeout(transitionTimer);
  const epoch = sessionEpoch;
  const run = () => {
    if (epoch !== sessionEpoch) return;
    if (isPaused) {
      transitionTimer = setTimeout(run, 100);
      return;
    }
    transitionTimer = null;
    action();
  };
  transitionTimer = setTimeout(run, delay);
}
function canInteract() {
  return (
    !isPaused &&
    !depositing &&
    !$("#game").classList.contains("hidden") &&
    $("#flow").classList.contains("hidden") &&
    $("#modal").classList.contains("hidden") &&
    !transitionTimer
  );
}
const backgroundMusic = new Audio("assets/audio/happy-clappy-loop.wav");
backgroundMusic.loop = true;
backgroundMusic.preload = "auto";
backgroundMusic.volume = 0.18;
const successSounds = [
  "ui-ding.wav",
  "ui-chimes.wav",
  "ui-click-bright.wav",
  "ui-tick.wav",
].map((file) => {
  const sound = new Audio(`assets/audio/${file}`);
  sound.preload = "auto";
  return sound;
});
const camera = {
  requestId: 0,
  stream: null,
  video: $("#camera-video"),
  hand: null,
  pose: null,
  poseResult: null,
  inputCanvas: null,
  inputContext: null,
  raf: 0,
  active: false,
  lossFrames: 0,
  calibrationFrames: 0,
  gesture: "open",
  gestureCandidate: "open",
  gestureCandidateFrames: 0,
  gestureFrames: 0,
  gestureRatio: null,
  interactionState: "idle",
  drag: null,
  grabbing: false,
  grabOrigin: null,
  followPoint: null,
  followVelocity: { x: 0, y: 0 },
  activeHandIndex: null,
  conflict: false,
  conflictFrames: 0,
  lastTimestamp: 0,
  lastPoseTimestamp: 0,
};

function startMusic() {
  if (isPaused) return;
  backgroundMusic
    .play()
    .catch((error) => debugLog("Background music playback unavailable", error));
}
function setMusicPaused(paused) {
  if (paused) backgroundMusic.pause();
  else startMusic();
}
function stopMusic() {
  backgroundMusic.pause();
  backgroundMusic.currentTime = 0;
}
function playSuccessSound(combo) {
  try {
    const level = Math.min(Math.max(combo, 1), 6),
      sound = successSounds[(level - 1) % successSounds.length];
    successSounds.forEach((other) => {
      if (other !== sound) {
        other.pause();
        other.currentTime = 0;
      }
    });
    sound.pause();
    sound.currentTime = 0;
    sound.playbackRate = 1 + (level - 1) * 0.018;
    sound.volume = 0.2 + Math.min(level - 1, 5) * 0.025;
    sound
      .play()
      .catch((error) => debugLog("Success sound playback unavailable", error));
  } catch (error) {
    debugLog("Success sound unavailable", error);
  }
}
function breakCombo() {
  streak = 0;
  const combo = $(".combo-card");
  combo.classList.remove("combo-active");
  combo.querySelector("b").textContent = "整套归位";
  combo.querySelector("small").textContent = "连续收好同一套工具，点亮匠心徽章";
}
function render() {
  objects.innerHTML = "";
  for (let slot = 0; slot < 5; slot++) {
    const visible = slots[slot],
      cell = document.createElement("div");
    cell.className = "item-slot";
    cell.dataset.slot = slot;
    if (visible) {
      const el = document.createElement("button");
      el.className = "item" + (selected === visible.id ? " selected" : "");
      el.dataset.id = visible.id;
      el.setAttribute("aria-label", visible.name);
      el.innerHTML = `<img class="item-art" src="assets/${visible.folder || "tools"}/${visible.asset}.png" alt="" draggable="false"><span class="item-name">${visible.name}</span>`;
      el.onclick = () => selectItem(visible.id);
      el.ondragstart = (e) => {
        if (!canInteract() || camera.active) {
          e.preventDefault();
          return;
        }
        selected = visible.id;
        if (tutorialActive) setTutorialStep("move");
        e.dataTransfer.setData("text/plain", visible.id);
      };
      el.draggable = !camera.active;
      cell.append(el);
    }
    objects.append(cell);
  }
  storage.innerHTML = "";
  bins.forEach((b) => {
    const el = document.createElement("button");
    el.className = `storage storage-${b.id}` + (selected ? " ready" : "");
    el.dataset.bin = b.id;
    el.setAttribute("aria-label", `放入${b.name}分类箱`);
    el.title = `${b.name}分类箱`;
    el.onclick = () => deposit(b.id);
    el.ondragover = (e) => e.preventDefault();
    el.ondrop = (e) => {
      e.preventDefault();
      if (!canInteract() || camera.active) return;
      const id = e.dataTransfer.getData("text/plain");
      if (!slots.some((item) => item?.id === id)) return;
      selected = id;
      deposit(b.id);
    };
    storage.append(el);
  });
  $("#progress-copy").textContent = `${done.size} / ${items.length}`;
  $("#progress-fill").style.width = `${(done.size / items.length) * 100}%`;
  $("#remaining-count").textContent = `${items.length - done.size} 件`;
  document.querySelectorAll(".order-row").forEach((row) => {
    const categoryItems = items.filter((item) => item.bin === row.dataset.bin),
      complete = categoryItems.every((item) => done.has(item.id)),
      active =
        !complete &&
        bins.findIndex((bin) => bin.id === row.dataset.bin) ===
          bins.findIndex((bin) =>
            items.some((item) => item.bin === bin.id && !done.has(item.id)),
          );
    row.classList.toggle("done", complete);
    row.classList.toggle("active", active);
    row.querySelector(".check").textContent = complete
      ? "✓"
      : `${categoryItems.filter((item) => done.has(item.id)).length}/${categoryItems.length}`;
  });
  updateInputGuidance();
  updateTutorialGuide();
}
function updateInputGuidance() {
  const icon = $("#interaction-icon"),
    title = $("#interaction-title"),
    detail = $("#interaction-detail");
  if (!icon || !title || !detail) return;
  const symbols = {
    open: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10 16V8a2 2 0 0 1 4 0v6-9a2 2 0 0 1 4 0v9-7a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 6-4 10-10 10h-2c-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2z"/></svg>',
    closed:
      '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 15c0-2 2-3 4-2v-2c0-2 3-3 4-1 1-2 4-2 5 0 2-1 4 0 4 2v5c0 6-4 10-9 10-4 0-8-4-8-9z"/><path d="M8 15l-3-2M12 12l2 5m2-6 1 6m4-4v4"/></svg>',
    move: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3v26M3 16h26M16 3l-4 4m4-4 4 4M29 16l-4-4m4 4-4 4M16 29l-4-4m4 4 4-4M3 16l4-4m-4 4 4 4"/></svg>',
    touch:
      '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M11 15V7a2 2 0 0 1 4 0v8-3a2 2 0 0 1 4 0v3-2a2 2 0 0 1 4 0v3-1a2 2 0 0 1 4 0v6c0 5-3 8-8 8h-2c-3 0-5-2-7-5l-4-6a2 2 0 0 1 3-3z"/></svg>',
    done: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="m5 17 7 7L27 8"/></svg>',
  };
  const setIcon = (name) => {
      icon.innerHTML = symbols[name] || symbols.touch;
    },
    mode = tutorialActive ? tutorialInput : camera.active ? "camera" : "touch",
    item = items.find((entry) => entry.id === selected),
    category = item && bins.find((bin) => bin.id === item.bin)?.name;
  document.body.dataset.inputMode = mode;
  if (tutorialActive) {
    const lessonItem = items.find((entry) => entry.id === tutorialItemId),
      lessonCategory =
        bins.find((bin) => bin.id === lessonItem?.bin)?.name || "对应",
      lessonName = lessonItem?.name || "练习物品",
      copy =
        tutorialInput === "camera"
          ? {
              approach: [
                "open",
                `张开手掌靠近${lessonName}`,
                `让物品高亮后握拳抓取`,
              ],
              grasp: [
                "closed",
                `握拳抓住${lessonName}`,
                `保持握拳，移动到${lessonCategory}分类箱`,
              ],
              move: [
                "move",
                `移动${lessonName}到${lessonCategory}分类箱`,
                "到达分类箱后张开手掌释放",
              ],
              release: ["open", "张开手掌完成归位", "松开后即可进入正式委托"],
            }
          : {
              approach: [
                "touch",
                `点击${lessonName}让它高亮`,
                "然后选中物品开始移动",
              ],
              grasp: [
                "touch",
                `移动${lessonName}到${lessonCategory}分类箱`,
                `点击${lessonCategory}箱完成释放`,
              ],
              move: [
                "move",
                `把${lessonName}移向${lessonCategory}分类箱`,
                "点击分类箱完成归位",
              ],
              release: ["done", "归位成功", "即将进入正式委托"],
            };
    const [glyph, headline, sub] = copy[tutorialStep];
    setIcon(glyph);
    title.textContent = headline;
    detail.textContent = sub;
    return;
  }
  if (camera.active) {
    setIcon(camera.grabbing ? "move" : "open");
    title.textContent =
      camera.grabbing && item
        ? `移动${item.name}到${category}分类箱`
        : item
          ? `已高亮${item.name} · 握拳抓取`
          : "手势操作";
    detail.textContent = camera.grabbing
      ? "到达对应分类箱后张开手掌释放"
      : item
        ? `张开手掌靠近 · 握拳抓取${item.name}`
        : "张开手掌靠近高亮 · 握拳抓取 · 移动并张开放入";
  } else if (item) {
    setIcon("move");
    title.textContent = `已选中${item.name}`;
    detail.textContent = `拖到${category}分类箱，或点击${category}箱归位`;
  } else {
    setIcon("touch");
    title.textContent = "触屏操作";
    detail.textContent =
      sceneKey === "wardrobe"
        ? "点击衣物选中，拖到对应季节箱；也可点箱归位"
        : "点击工具选中，拖到对应分类箱；也可点箱归位";
  }
}
function updateTutorialGuide() {
  const guide = $("#tutorial-guide");
  if (!guide) return;
  guide.classList.toggle("hidden", !tutorialActive);
  guide.dataset.step = tutorialStep;
  $(".stage")?.classList.toggle("tutorial-active", tutorialActive);
}
function setTutorialStep(step) {
  if (!tutorialActive || tutorialStep === step) return;
  tutorialStep = step;
  updateInputGuidance();
  updateTutorialGuide();
}
function setScene(next) {
  cancelTransitions();
  tutorialActive = false;
  depositing = false;
  sceneKey = next;
  const wardrobe = sceneKey === "wardrobe";
  bins = wardrobe ? wardrobeBins : workshopBins;
  items = wardrobe ? wardrobeItems : workshopItems;
  selected = null;
  done.clear();
  slots = items.slice(0, 5);
  nextItem = 5;
  camera.grabbing = false;
  camera.drag = null;
  camera.followPoint = null;
  camera.interactionState = "idle";
  $(".stage").classList.toggle("wardrobe-scene", wardrobe);
  $("#chapter-title").textContent = wardrobe
    ? "第二章 · 四季衣橱"
    : "第一章 · 匠心小屋";
  $("#chapter-mode").textContent = wardrobe ? "四季衣物分类" : "职业工作台";
  $("#task-title").textContent = wardrobe ? "四季衣橱的衣物" : "三位匠人的工具";
  $("#category-summary").textContent = wardrobe
    ? "春秋 · 夏 · 冬"
    : "画家 · 木工 · 裁缝";
  $("#stage-label").textContent = wardrobe ? "衣橱 · 午后" : "工作台 · 午后";
  $("#footer-chapter").textContent = wardrobe ? "2 / 2" : "1 / 2";
  orders();
  render();
}
function selectItem(id) {
  if (!canInteract() || camera.active) return;
  selected = selected === id ? null : id;
  const item = items.find((x) => x.id === id);
  if (tutorialActive && id === tutorialItemId && selected)
    setTutorialStep("grasp");
  say(
    tutorialActive
      ? `物品已高亮，送到${bins.find((bin) => bin.id === item.bin).name}分类箱。`
      : `拿起了${item.name}，放进${bins.find((x) => x.id === item.bin).name}分类箱。`,
  );
  render();
}
async function deposit(bin, source = "pointer") {
  if (!canInteract() || !selected || (camera.active && source !== "gesture"))
    return;
  const epoch = sessionEpoch;
  if (tutorialActive && tutorialInput === "camera" && source !== "gesture")
    return;
  const item = items.find((x) => x.id === selected);
  if (!item || done.has(item.id)) return;
  if (item.bin !== bin) {
    breakCombo();
    if (tutorialActive) {
      setTutorialStep("move");
      document
        .querySelector(`[data-id="${item.id}"]`)
        ?.classList.remove("hand-follow");
    }
    say(
      tutorialActive
        ? `这件物品属于${bins.find((x) => x.id === item.bin).name}分类箱，再试一次。`
        : `轻轻弹回来了：${item.name}属于${bins.find((x) => x.id === item.bin).name}分类箱。`,
    );
    const el = document.querySelector(`[data-id="${item.id}"]`);
    el?.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-8px)" },
        { transform: "translateX(8px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 280 },
    );
    return;
  }
  depositing = true;
  const el = document.querySelector(`[data-id="${item.id}"]`),
    box = document.querySelector(`.storage[data-bin="${bin}"]`);
  if (el && box) {
    const from = el.getBoundingClientRect(),
      to = box.getBoundingClientRect(),
      dx = to.left + to.width / 2 - (from.left + from.width / 2),
      dy = to.top + to.height / 2 - (from.top + from.height / 2);
    el.classList.add("snapping");
    box.classList.add("absorbing");
    $(".stage").classList.add("success-flash");
    el.animate(
      [
        {
          transform: "translate(0,0) scale(1) rotate(0)",
          opacity: 1,
          filter: "brightness(1)",
        },
        {
          transform: `translate(${dx * 0.72}px,${dy * 0.72}px) scale(.55) rotate(8deg)`,
          opacity: 0.88,
          filter: "brightness(1.5)",
        },
        {
          transform: `translate(${dx}px,${dy}px) scale(.12) rotate(14deg)`,
          opacity: 0,
          filter: "brightness(2)",
        },
      ],
      { duration: 480, easing: "cubic-bezier(.2,.75,.22,1)" },
    );
    setTimeout(() => box.classList.remove("absorbing"), 540);
    setTimeout(() => $(".stage").classList.remove("success-flash"), 680);
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  if (epoch !== sessionEpoch) return;
  depositing = false;
  completeItem(item);
}
function completeTutorial(item) {
  tutorialActive = false;
  done.clear();
  done.add(item.id);
  selected = null;
  camera.grabbing = false;
  camera.interactionState = "idle";
  camera.drag = null;
  camera.grabOrigin = null;
  camera.followPoint = null;
  render();
  say("实操引导完成！正式委托开始。");
  scheduleTransition(startMission, 1400);
}
function completeItem(item) {
  if (tutorialActive) {
    completeTutorial(item);
    return;
  }
  done.add(item.id);
  const slotIndex = slots.findIndex((x) => x?.id === item.id);
  slots[slotIndex] = items[nextItem++] || null;
  selected = null;
  camera.grabbing = false;
  camera.interactionState = "idle";
  camera.grabOrigin = null;
  camera.followPoint = null;
  camera.drag = null;
  streak++;
  playSuccessSound(streak);
  const combo = $(".combo-card");
  if (streak >= 2) {
    combo.classList.remove("combo-active");
    void combo.offsetWidth;
    combo.classList.add("combo-active");
    combo.querySelector("b").textContent = `连续归位 ×${streak}`;
    combo.querySelector("small").textContent =
      streak >= 3
        ? "漂亮连击！继续保持稳定节奏"
        : "连续正确，再来一次点亮连击 ✦";
  } else {
    combo.querySelector("b").textContent = "整套归位";
    combo.querySelector("small").textContent =
      "连续收好同一套工具，点亮匠心徽章";
  }
  say(
    streak >= 2
      ? `连续正确 ×${streak}！${item.name}顺利归位 ✦`
      : `${item.name}回家啦！下一件物品已补到原位。`,
  );
  render();
  if (done.size === items.length) scheduleTransition(settlement, 550);
}
function say(t) {
  toast.textContent = t;
  toast.classList.toggle("grab-confirmation", t.includes("抓取确认"));
  toast.classList.add("show");
  clearTimeout(say.timer);
  say.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}
function settlement() {
  stopMusic();
  const modal = $("#modal"),
    wardrobe = sceneKey === "wardrobe";
  modal.innerHTML = `<section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="result-title"><div class="modal-kicker">${wardrobe ? "四季衣橱" : "匠心小屋"} · 委托完成</div><div class="stars" aria-label="三星完成">★★★</div><h2 id="result-title">每一件都有了归处</h2><p class="modal-sub">${wardrobe ? "春秋、夏、冬的衣物都已分类完成" : "画家、木工与裁缝的工具都已分类完成"}</p><div class="score-grid"><div class="score-box"><b>${items.length} / ${items.length}</b><span>物品归位</span></div><div class="score-box"><b>${streak}</b><span>连贯整理</span></div><div class="score-box"><b>3</b><span>分类类别</span></div></div><div class="reward">${wardrobe ? "四季衣物收纳完成" : "三位匠人的工作箱井然有序"}</div><div class="modal-buttons"><button id="again">再整理一次</button><button class="primary" id="next">${wardrobe ? "返回匠心小屋" : "进入四季衣橱 →"}</button><button id="home">返回入口</button></div></section>`;
  modal.classList.remove("hidden");
  $("#again").onclick = restartRound;
  $("#next").onclick = () => {
    setScene(wardrobe ? "workshop" : "wardrobe");
    startRound();
  };
  $("#home").onclick = returnToTitle;
}
function orders() {
  const list = $("#orders");
  list.innerHTML = "";
  bins.forEach((bin) => {
    const categoryItems = items.filter((item) => item.bin === bin.id),
      el = document.createElement("div");
    el.className = "order-row";
    el.dataset.bin = bin.id;
    el.innerHTML = `<span class="order-emoji">✦</span><span><b>${bin.name}${sceneKey === "wardrobe" ? "衣物" : "工具"}</b><small>${categoryItems.map((item) => item.name).join("、")}</small></span><span class="check">0/${categoryItems.length}</span>`;
    list.append(el);
  });
}

function showFlow(id) {
  ["entry-screen", "calibration-screen", "tutorial-screen"].forEach((x) =>
    $("#" + x).classList.toggle("hidden", x !== id),
  );
  $("#flow").classList.remove("hidden");
}
async function enterGame() {
  showFlow("calibration-screen");
  await requestCamera();
}
function startTutorial(input = camera.active ? "camera" : "touch") {
  cancelTransitions();
  recalibrating = false;
  camera.grabbing = false;
  camera.drag = null;
  camera.gesture = "open";
  camera.gestureCandidate = "open";
  camera.gestureRatio = null;
  tutorialActive = true;
  tutorialInput = input;
  tutorialStep = "approach";
  tutorialItemId =
    sceneKey === "wardrobe" ? "sun_protective_jacket" : "soft_brush";
  selected = null;
  done.clear();
  streak = 0;
  nextItem = 5;
  slots = [
    items.find((item) => item.id === tutorialItemId),
    null,
    null,
    null,
    null,
  ];
  depositing = false;
  isPaused = false;
  $("#pause").setAttribute("aria-pressed", "false");
  $("#pause").setAttribute("aria-label", "暂停");
  $("#modal").classList.add("hidden");
  $("#flow").classList.add("hidden");
  $("#game").classList.remove("hidden");
  if (camera.stream) {
    const preview = $("#game-camera-video");
    preview.srcObject = camera.stream;
    preview
      .play()
      .catch((error) => debugLog("Game camera preview could not start", error));
    $("#camera-dock").classList.remove("hidden");
  }
  render();
  const lesson = items.find((item) => item.id === tutorialItemId),
    category = bins.find((bin) => bin.id === lesson.bin).name;
  say(
    input === "camera"
      ? `实操引导：张开手掌靠近${lesson.name}，让它高亮。`
      : `实操引导：点击${lesson.name}让它高亮，再移到${category}分类箱。`,
  );
}
function startMission() {
  cancelTransitions();
  camera.grabbing = false;
  camera.drag = null;
  camera.followPoint = null;
  camera.interactionState = "idle";
  tutorialActive = false;
  done.clear();
  breakCombo();
  selected = null;
  nextItem = 5;
  slots = items.slice(0, 5);
  depositing = false;
  isPaused = false;
  $("#pause").setAttribute("aria-pressed", "false");
  $("#pause").setAttribute("aria-label", "暂停");
  $("#modal").classList.add("hidden");
  $("#flow").classList.add("hidden");
  $("#game").classList.remove("hidden");
  startMusic();
  render();
  say(
    sceneKey === "wardrobe"
      ? "四季衣橱开始：把十件衣物按春秋、夏、冬分类。"
      : "正式委托开始：整理十件匠人工具。",
  );
}
function resumeScene() {
  if (tutorialActive) {
    startTutorial(camera.active ? "camera" : "touch");
    return;
  }
  recalibrating = false;
  isPaused = false;
  $("#modal").classList.add("hidden");
  $("#pause").setAttribute("aria-pressed", "false");
  $("#flow").classList.add("hidden");
  $("#game").classList.remove("hidden");
  if (camera.stream) {
    const preview = $("#game-camera-video");
    preview.srcObject = camera.stream;
    preview.play().catch(() => {});
    $("#camera-dock").classList.remove("hidden");
  }
  render();
  startMusic();
}
function startRound() {
  startTutorial(camera.active ? "camera" : "touch");
}
function restartRound() {
  cancelTransitions();
  camera.grabbing = false;
  camera.drag = null;
  camera.interactionState = "idle";
  tutorialActive = false;
  done.clear();
  breakCombo();
  selected = null;
  nextItem = 5;
  slots = items.slice(0, 5);
  depositing = false;
  isPaused = false;
  $("#pause").setAttribute("aria-pressed", "false");
  $("#pause").setAttribute("aria-label", "暂停");
  $("#modal").classList.add("hidden");
  $("#game").classList.remove("hidden");
  startMusic();
  render();
  say(
    sceneKey === "wardrobe"
      ? "新一轮四季衣橱整理开始。"
      : "新一轮整理开始：把十件工具送回三类工作箱。",
  );
}
async function recalibrate() {
  recalibrating = true;
  selected = null;
  camera.grabbing = false;
  stopCamera();
  $("#game").classList.add("hidden");
  showFlow("calibration-screen");
  await requestCamera();
}
function setPaused(paused) {
  isPaused = paused;
  $("#pause").textContent = "Ⅱ";
  $("#pause").setAttribute("aria-label", isPaused ? "继续整理" : "暂停");
  $("#pause").setAttribute("aria-pressed", String(isPaused));
  setMusicPaused(isPaused);
  if (isPaused && camera.grabbing) freezeGrab();
}
function openPauseModal() {
  if (depositing) return;
  setPaused(true);
  const modal = $("#modal");
  modal.innerHTML = `<section class="modal-card utility-modal" role="dialog" aria-modal="true" aria-labelledby="pause-title"><div class="modal-kicker">${sceneKey === "wardrobe" ? "四季衣橱" : "匠心小屋"} · 暂停</div><h2 id="pause-title">休息一下</h2><p class="modal-sub">当前进度已安全保留，准备好后可以继续。</p><div class="utility-actions"><button class="primary" id="resume-game">继续整理</button><button id="open-help">操作帮助</button><button id="open-recalibrate">重新校准</button><button id="modal-home">返回入口</button></div></section>`;
  modal.classList.remove("hidden");
  $("#resume-game").onclick = () => {
    modal.classList.add("hidden");
    setPaused(false);
  };
  $("#open-help").onclick = showHelpModal;
  $("#open-recalibrate").onclick = confirmRecalibration;
  $("#modal-home").onclick = returnToTitle;
}
function openHelpModal() {
  if (depositing) return;
  setPaused(true);
  showHelpModal();
}
function showHelpModal() {
  const modal = $("#modal"),
    cameraMode = camera.active;
  modal.innerHTML = `<section class="modal-card utility-modal" role="dialog" aria-modal="true" aria-labelledby="help-title"><div class="modal-kicker">操作帮助</div><h2 id="help-title">${cameraMode ? "手势整理" : "触屏整理"}</h2><div class="help-steps">${cameraMode ? "<p><b>张开手掌</b><span>靠近物品，让它高亮。</span></p><p><b>握拳抓取</b><span>移动手掌，物品会跟随。</span></p><p><b>张开释放</b><span>在正确分类箱上方松开。</span></p>" : "<p><b>选择物品</b><span>点击物品，或拖动它。</span></p><p><b>正确分类</b><span>拖到对应分类箱，或先选中后点击分类箱。</span></p>"}</div><div class="modal-buttons"><button class="primary" id="help-back">返回暂停菜单</button><button id="help-resume">继续整理</button></div></section>`;
  modal.classList.remove("hidden");
  $("#help-back").onclick = openPauseModal;
  $("#help-resume").onclick = () => {
    modal.classList.add("hidden");
    setPaused(false);
  };
}
function confirmRecalibration() {
  if (depositing) return;
  setPaused(true);
  const modal = $("#modal");
  modal.innerHTML = `<section class="modal-card utility-modal" role="dialog" aria-modal="true" aria-labelledby="calibration-title"><div class="modal-kicker">重新校准</div><h2 id="calibration-title">重新设置手势识别？</h2><p class="modal-sub">摄像头将重新请求权限并检测手部；也可以切换触屏操作。</p><div class="modal-buttons"><button id="calibration-back">返回暂停菜单</button><button class="primary" id="calibration-continue">重新校准</button><button id="calibration-touch">切换触屏</button></div></section>`;
  modal.classList.remove("hidden");
  $("#calibration-back").onclick = openPauseModal;
  $("#calibration-continue").onclick = () => {
    modal.classList.add("hidden");
    setPaused(false);
    recalibrate();
  };
  $("#calibration-touch").onclick = () => {
    stopCamera();
    modal.classList.add("hidden");
    setPaused(false);
    camera.active = false;
    if (tutorialActive) {
      startTutorial("touch");
    } else render();
    say("已切换触屏操作。");
  };
}
function returnToTitle() {
  cancelTransitions();
  recalibrating = false;
  depositing = false;
  clearTimeout(say.timer);
  toast.classList.remove("show");
  setPaused(false);
  tutorialActive = false;
  stopCamera();
  setScene("workshop");
  $("#modal").classList.add("hidden");
  $("#game").classList.add("hidden");
  showFlow("entry-screen");
}
function togglePause() {
  if (isPaused) {
    $("#modal").classList.add("hidden");
    setPaused(false);
    return;
  }
  openPauseModal();
}

$("#enter-game").onclick = enterGame;
$("#retry-camera").onclick = () => {
  stopCamera();
  requestCamera();
};
$("#skip-camera").onclick = () => {
  stopCamera();
  if (recalibrating) resumeScene();
  else startTutorial("touch");
};
$("#start-round").onclick = startRound;
$("#recalibrate-game").onclick = confirmRecalibration;
$("#help-open").onclick = openHelpModal;
$("#hint").onclick = () => {
  if (selected) {
    const item = items.find((x) => x.id === selected);
    say(`${item.name}属于${bins.find((x) => x.id === item.bin).name}分类箱。`);
  } else
    say(
      sceneKey === "wardrobe"
        ? "选一件衣物，再按季节放进春秋、夏或冬分类箱。"
        : "选一件工具，再按标签放进画家、木工或裁缝的工作箱。",
    );
};
$("#pause").onclick = togglePause;
document.addEventListener("visibilitychange", () => {
  if (
    document.hidden &&
    !isPaused &&
    !$("#game").classList.contains("hidden") &&
    $("#flow").classList.contains("hidden") &&
    $("#modal").classList.contains("hidden")
  ) {
    openPauseModal();
  }
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    !$("#modal").classList.contains("hidden") &&
    $("#modal .utility-modal")
  ) {
    $("#modal").classList.add("hidden");
    setPaused(false);
  }
});
setScene("workshop");
