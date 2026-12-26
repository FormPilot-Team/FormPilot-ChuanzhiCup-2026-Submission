let stream,
  model,
  generation = 0,
  seen = -Infinity,
  marker,
  held = 0,
  savedTip = "",
  missing = false,
  mouse = false;
const video = $("video"),
  pen = $("canvas").getContext("2d"),
  finger = $("#finger");
function stopCamera() {
  generation++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  model?.close()?.catch(() => {});
  model = null;
  point = previous = null;
  seen = -Infinity;
  marker?.remove();
  marker = null;
  area.style.visibility = board.style.visibility = "";
}
function receive(hand) {
  pen.clearRect(0, 0, 240, 180);
  if (!hand || hand.length !== 21 || !Number.isFinite(hand[8].x + hand[8].y)) {
    point = previous = null;
    return;
  }
  pen.strokeStyle = "#66ffca";
  pen.lineWidth = 2;
  for (const chain of [
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [5, 9, 10, 11, 12],
    [9, 13, 14, 15, 16],
    [13, 17, 18, 19, 20],
    [17, 0],
  ]) {
    pen.beginPath();
    for (const i of chain) pen.lineTo(hand[i].x * 240, hand[i].y * 180);
    pen.stroke();
  }
  for (const [i, p] of hand.entries()) {
    pen.fillStyle = i === 8 ? "yellow" : "white";
    pen.beginPath();
    pen.arc(p.x * 240, p.y * 180, i === 8 ? 5 : 2, 0, 7);
    pen.fill();
  }
  const now = performance.now(),
    x = 1 - hand[8].x,
    y = hand[8].y;
  if (now - seen > CONFIG.lost) {
    point = previous = null;
  }
  const k = !point
    ? 1
    : Math.hypot(x - point.x, y - point.y) > 0.04
      ? 0.85
      : 0.52;
  point = point
    ? { x: point.x + k * (x - point.x), y: point.y + k * (y - point.y) }
    : { x, y };
  seen = now;
}
function loadModel() {
  if (window.Hands) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = CONFIG.cdn + "hands.js";
    s.onload = ok;
    s.onerror = () => fail(Error("请检查网络，手部识别组件加载失败"));
    document.head.append(s);
  });
}
async function start(useMouse = false) {
  stopCamera();
  mouse = useMouse;
  const id = generation;
  if (window.AudioContext) {
    ctx ??= new AudioContext();
    ctx.resume().catch(() => {});
  }
  fingertip = cue = nextCue = null;
  board.style.transform = "";
  tip.classList.remove("mistake", "good");
  resetMatch();
  state = "setup";
  calibration = 0;
  missing = false;
  paused = false;
  $("#cancelLoad").hidden = false;
  $("#controls").hidden = true;
  $("#cover").hidden = true;
  $("#world").hidden = false;
  $("details").hidden = mouse;
  area.replaceChildren();
  targets = [];
  label("准备", "", false);
  hud();
  tip.textContent = "请允许摄像头访问";
  if (mouse) {
    calibrate(false);
    return;
  }
  let loadingHands = false;
  try {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error("请通过启动游戏.bat 打开");
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: 640, height: 480 },
      audio: false,
    });
    if (id !== generation) {
      media.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = media;
    video.srcObject = media;
    await video.play();
    if (id !== generation) return;
    loadingHands = true;
    tip.textContent = "正在载入手部识别，请保持联网…";
    await loadModel();
    if (id !== generation) return;
    model = new Hands({ locateFile: (f) => CONFIG.cdn + f });
    model.setOptions({
      maxNumHands: 1,
      modelComplexity: 0,
      selfieMode: false,
      minDetectionConfidence: 0.52,
      minTrackingConfidence: 0.52,
    });
    model.onResults((r) => {
      if (id === generation) receive(r.multiHandLandmarks?.[0]);
    });
    calibrate(false);
    while (id === generation) {
      await new Promise(requestAnimationFrame);
      if (
        id === generation &&
        !paused &&
        !modal.open &&
        !document.hidden &&
        video.readyState >= 2
      )
        await model.send({ image: video });
    }
  } catch (e) {
    if (id !== generation) return;
    stopCamera();
    const reason =
      {
        NotAllowedError: "请在地址栏允许摄像头后重试",
        NotFoundError: "请连接摄像头",
        NotReadableError: "请关闭占用摄像头的应用",
      }[e.name] || e.message;
    dialog(
      loadingHands ? "手部识别组件加载失败" : "摄像头准备失败",
      loadingHands ? "请检查网络和 CDN 连接后重试。" : reason,
      [
        ["返回首页", home],
        ["重试", () => start()],
      ],
    );
  }
}
$("#cancelLoad").onclick = home;
$("#start").onclick = () => start();
if (debug) {
  const b = document.createElement("button");
  b.textContent = "鼠标排练";
  b.onclick = () => start(true);
  $("#cover").append(b);
}
main.onpointermove = (e) => {
  if (!mouse) return;
  const r = (calibration ? main : area).getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width,
    y = (e.clientY - r.top) / r.height;
  point = calibration
    ? { x, y }
    : {
        x: bounds[0] + x * (bounds[2] - bounds[0]),
        y: bounds[1] + y * (bounds[3] - bounds[1]),
      };
};
main.onpointerleave = () => {
  if (mouse) point = previous = null;
};
function calibrate(resume) {
  $("#cancelLoad").hidden = true;
  $("#controls").hidden = false;
  if (!calibration) savedTip = missing ? savedTrackingTip : tip.textContent;
  resumeGame = resume;
  calibration = 1;
  held = 0;
  previous = null;
  missing = false;
  area.style.visibility = board.style.visibility = "hidden";
  marker?.remove();
  marker = item("white");
  main.append(marker);
  marker.style.cssText +=
    ";position:absolute;width:11%;transform:translate(-50%,-50%);filter:drop-shadow(0 0 18px gold)";
  positionMarker();
  hud();
}
function positionMarker() {
  const first = calibration === 1;
  marker.style.left = first ? "30%" : "70%";
  marker.style.top = first ? "32%" : "68%";
  tip.textContent = first ? "碰左上方的珍珠贝，停留片刻" : "再碰右下方的珍珠贝";
}
function cursorAt(x, y) {
  finger.hidden = false;
  finger.style.left = x + "px";
  finger.style.top = y + "px";
}
function calibrationStep(dt) {
  cursorAt(point.x * main.clientWidth, point.y * main.clientHeight);
  const dx = point.x - (calibration === 1 ? 0.3 : 0.7),
    dy = ((point.y - (calibration === 1 ? 0.32 : 0.68)) * 9) / 16;
  held = Math.hypot(dx, dy) < 0.065 ? held + dt : 0;
  if (held < 240) return;
  note(700);
  held = 0;
  if (calibration === 1) {
    firstCorner = { ...point };
    calibration = 2;
    positionMarker();
    return;
  }
  bounds = [firstCorner.x, firstCorner.y, point.x, point.y];
  calibration = 0;
  marker.remove();
  marker = null;
  area.style.visibility = board.style.visibility = "";
  previous = null;
  tip.textContent = savedTip;
  fingertip = { x: 1000, y: 400 };
  if (!resumeGame) teach(false);
  hud();
}
function mapFinger() {
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const x = clamp((point.x - bounds[0]) / (bounds[2] - bounds[0])),
    y = clamp((point.y - bounds[1]) / (bounds[3] - bounds[1]));
  fingertip = { x: x * 1000, y: y * 400 };
  cursorAt(
    area.offsetLeft + x * area.clientWidth,
    area.offsetTop + y * area.clientHeight,
  );
  return { x, y };
}
function update(dt) {
  if (paused || state === "home" || (state === "setup" && !calibration)) return;
  // 反馈和结算不依赖手是否仍在画面里。
  if (!calibration && mode === "timed" && state === "feedback")
    budget = Math.max(0, budget - dt);
  if (!calibration && state === "feedback") {
    // 反馈时保留可移动光标，方便玩家提前把手移到空处。
    if (point && (mouse || performance.now() - seen <= CONFIG.lost))
      mapFinger();
    else finger.hidden = true;
    remaining -= dt;
    if (remaining <= 0 || (mode === "timed" && budget <= 0)) {
      if (mode === "timed") {
        if (budget <= 0) summary();
        else trial();
      } else if (results.length % CONFIG.perRound === 0) summary();
      else trial();
    }
    return;
  }
  if (!point || (!mouse && performance.now() - seen > CONFIG.lost)) {
    if (!missing) {
      savedTrackingTip = tip.textContent;
      missing = true;
    }
    tip.textContent = mouse
      ? "移入鼠标继续"
      : calibration
        ? "伸出食指，移动到发光的珍珠贝上"
        : "请伸出食指，回到画面即可继续";
    finger.hidden = true;
    previous = null;
    held = 0;
    return;
  }
  if (missing) {
    missing = false;
    tip.textContent = savedTrackingTip;
    previous = null;
    dt = 0;
  }
  if (calibration) {
    calibrationStep(dt);
    return;
  }
  mapFinger();
  if (mode === "timed" && !state.startsWith("teach")) {
    budget = Math.max(0, budget - dt);
    hud();
    if (budget === 0) {
      summary();
      return;
    }
  }
  if (state === "announce") {
    remaining -= dt;
    if (remaining <= 0) flip();
    return;
  }
  hintHold = Math.max(0, hintHold - dt);
  if (state === "flip") {
    turn(dt);
    return;
  }
  remaining -= dt;
  if (state === "wait" || state === "active") {
    dealAge += dt;
    if (entranceMs > 0) {
      entranceMs = Math.max(0, entranceMs - dt);
      positionSigns(
        1 - entranceMs / ((level() === 2 ? CONFIG.slide : CONFIG.flip) / 2),
        true,
      );
    }
  }
  collide(fingertip, point);
  if (state === "active" && remaining <= 0) {
    finish(null);
    return;
  }
  if (state === "wait" && remaining <= 0) {
    waits++;
    heldBack++;
    flip();
    return;
  }
  if (state === "wait" || state === "active") move(Math.min(dt, 65));
  if (state === "teachWait") {
    const onShell = targets.some(
      (t) =>
        Math.hypot(fingertip.x - t.x, (fingertip.y - t.y) * verticalScale) <=
        hitRadius,
    );
    if (onShell) {
      remaining = CONFIG.hold;
      if (!hintHold) tip.textContent = "把手移到空处，等一等";
    } else if (remaining <= 0) teach(true);
  }
}
let savedTrackingTip = "";
function frame(now) {
  const dt = Math.min(100, Math.max(0, now - last));
  last = now;
  update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
main.style.setProperty("--finger-width", CONFIG.fingerWidthCqw + "cqw");
openMarket();
