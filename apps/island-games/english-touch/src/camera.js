const video = $("video"),
  cursor = $("#cursor"),
  bubble = $("#bubble");
const cdn = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/";
let stream,
  model,
  epoch = 0,
  mouse = false,
  seen = 0,
  point = null,
  previous = null;
let bounds,
  corner,
  held,
  first,
  missing = false,
  resumePhase;
function stopCamera() {
  epoch++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  model?.close()?.catch(() => {});
  model = null;
  point = previous = null;
  cursor.hidden = bubble.hidden = true;
}
function receive(hand) {
  const tip = hand?.[8];
  if (!tip || !Number.isFinite(tip.x + tip.y)) {
    point = null;
    return;
  }
  const now = performance.now();
  if (now - seen > 350) previous = point = null;
  const x = 1 - tip.x,
    y = tip.y;
  const k = point && Math.hypot(x - point.x, y - point.y) < 0.04 ? 0.54 : 1;
  point = point
    ? { x: point.x + (x - point.x) * k, y: point.y + (y - point.y) * k }
    : { x, y };
  seen = now;
}
function loadHands() {
  if (window.Hands) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = element("script");
    s.src = cdn + "hands.js";
    s.onload = ok;
    s.onerror = fail;
    document.head.append(s);
  });
}
async function connect() {
  const id = epoch;
  if (mouse) {
    calibrate("demo");
    return;
  }
  let loading = false;
  try {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error("请从本机启动器或 HTTPS 打开");
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: 640, height: 480 },
      audio: false,
    });
    if (id !== epoch) {
      media.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = media;
    video.srcObject = media;
    await video.play();
    if (id !== epoch) return;
    loading = true;
    $("#hint").textContent = "正在载入手部识别组件，请保持联网";
    await loadHands();
    if (id !== epoch) return;
    model = new Hands({ locateFile: (f) => cdn + f });
    model.setOptions({
      maxNumHands: 1,
      modelComplexity: 0,
      selfieMode: false,
      minDetectionConfidence: 0.52,
      minTrackingConfidence: 0.52,
    });
    model.onResults((r) => {
      if (id === epoch && !modal.open) receive(r.multiHandLandmarks?.[0]);
    });
    calibrate("demo");
    while (id === epoch) {
      await new Promise(requestAnimationFrame);
      if (
        id === epoch &&
        !modal.open &&
        !document.hidden &&
        video.readyState >= 2
      )
        await model.send({ image: video });
    }
  } catch (e) {
    if (id !== epoch) return;
    stopCamera();
    const reasons = {
      NotAllowedError: "请在浏览器地址栏允许摄像头访问后重试。",
      NotFoundError: "请连接可用的摄像头。",
      NotReadableError: "请关闭占用摄像头的其他应用。",
    };
    show(
      loading ? "手部识别加载失败" : "摄像头准备失败",
      loading ? "请检查网络和识别组件连接。" : reasons[e.name] || e.message,
      [
        ["返回首页", home],
        [
          "重试",
          () => {
            phase = "loading";
            controls(false);
            message("正在重试摄像头…");
            connect();
          },
          true,
        ],
      ],
    );
  }
}
main.onpointermove = (e) => {
  if (!mouse || modal.open) return;
  const calibrating = phase === "calibrate";
  const r = (calibrating ? main : field).getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width,
    y = (e.clientY - r.top) / r.height;
  point = calibrating
    ? { x, y }
    : {
        x: bounds[0] + x * (bounds[2] - bounds[0]),
        y: bounds[1] + y * (bounds[3] - bounds[1]),
      };
};
main.onpointerleave = () => {
  if (mouse) point = null;
};
function marker() {
  bubble.style.left = corner ? "71%" : "29%";
  bubble.style.top = corner ? "70%" : "30%";
  bubble.style.setProperty("--dwell", "0%");
  message(
    corner ? "再碰右下方的泡泡，停留片刻" : "用食指碰左上方的泡泡，停留片刻",
  );
}
function calibrate(next) {
  phase = "calibrate";
  resumePhase = next;
  corner = held = 0;
  missing = false;
  previous = null;
  field.hidden = $("#prompt").hidden = true;
  bubble.hidden = false;
  controls(true);
  $("#repeat").hidden = true;
  $("#counter").textContent = "舒适区校准";
  banner("伸出食指 · 碰泡泡");
  marker();
}
function dwell(dt) {
  position(cursor, point.x, point.y);
  const x = point.x - (corner ? 0.71 : 0.29),
    y = ((point.y - (corner ? 0.7 : 0.3)) * 9) / 16;
  held = Math.hypot(x, y) < 0.062 ? held + dt : 0;
  bubble.style.setProperty("--dwell", (100 * held) / 320 + "%");
  if (held < 320) return;
  held = 0;
  if (!corner) {
    first = { ...point };
    corner = 1;
    marker();
    return;
  }
  bounds = [first.x, first.y, point.x, point.y];
  bubble.hidden = true;
  field.hidden = $("#prompt").hidden = false;
  previous = null;
  if (resumePhase === "demo") demo();
  else {
    phase = resumePhase;
    refresh();
    if (phase === "active") repeat();
  }
}
function position(node, x, y) {
  node.hidden = false;
  node.style.left = x * 100 + "%";
  node.style.top = y * 100 + "%";
}
function mapTip() {
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const x = clamp((point.x - bounds[0]) / (bounds[2] - bounds[0]));
  const y = clamp((point.y - bounds[1]) / (bounds[3] - bounds[1]));
  position(
    cursor,
    (field.offsetLeft + x * field.clientWidth) / main.clientWidth,
    (field.offsetTop + y * field.clientHeight) / main.clientHeight,
  );
  return { x, y, sample: point };
}
