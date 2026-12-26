// Camera acquisition, model lifecycle and hand interaction.
// A request generation prevents late permission/model completion from restarting input.
const handCursorState = { tracks: [null, null], raf: 0, lastPaint: 0 };
function resetHandCursors() {
  if (handCursorState.raf) cancelAnimationFrame(handCursorState.raf);
  handCursorState.raf = 0;
  handCursorState.lastPaint = 0;
  handCursorState.tracks = [null, null];
  $("#hand-cursors")?.classList.add("hidden");
  document
    .querySelectorAll("#hand-cursors i")
    .forEach((cursor) => cursor.classList.remove("visible"));
}
function updateHandCursors(hands) {
  if ($("#game").classList.contains("hidden")) {
    resetHandCursors();
    return;
  }
  const time = performance.now(),
    points = hands
      .slice(0, 2)
      .filter(
        (hand) =>
          hand.length === 21 &&
          Number.isFinite(hand[9]?.x) &&
          Number.isFinite(hand[9]?.y),
      )
      .map((hand) => HandMotion.mapPoint({ x: 1 - hand[9].x, y: hand[9].y }));
  const tracks = handCursorState.tracks,
    usedTracks = new Set(),
    usedPoints = new Set(),
    pairs = [];
  // Keep cursor identity by proximity: detector array order can change between frames.
  tracks.forEach((track, index) => {
    if (track && time - track.seen <= 240)
      points.forEach((point, p) =>
        pairs.push({
          index,
          p,
          d: Math.hypot(track.input.x - point.x, track.input.y - point.y),
        }),
      );
  });
  pairs.sort((a, b) => a.d - b.d);
  const assignments = [];
  for (const pair of pairs) {
    if (usedTracks.has(pair.index) || usedPoints.has(pair.p)) continue;
    assignments.push(pair);
    usedTracks.add(pair.index);
    usedPoints.add(pair.p);
  }
  points.forEach((_, p) => {
    if (usedPoints.has(p)) return;
    const index = tracks.findIndex((_, i) => !usedTracks.has(i));
    if (index < 0) return;
    assignments.push({ index, p });
    usedTracks.add(index);
  });
  for (const { index, p } of assignments) {
    const point = points[p];
    let track = tracks[index];
    if (!track || time - track.seen > 240)
      track = tracks[index] = { history: [], filter: null, display: null };
    track.input = point;
    track.seen = time;
    track.history.push(point);
    if (track.history.length > 3) track.history.shift();
    // Three-sample median rejects a single bad detection before smoothing.
    const filteredInput =
      track.history.length === 3
        ? {
            x: track.history.map((p) => p.x).sort((a, b) => a - b)[1],
            y: track.history.map((p) => p.y).sort((a, b) => a - b)[1],
          }
        : point;
    track.filter = HandMotion.smoothCursor(track.filter, filteredInput, time);
  }
  if (
    !handCursorState.raf &&
    tracks.some((track) => track && time - track.seen <= 160)
  )
    paintHandCursors(time);
}
function paintHandCursors(time) {
  handCursorState.raf = 0;
  const layer = $("#hand-cursors");
  if (!layer || $("#game").classList.contains("hidden")) {
    resetHandCursors();
    return;
  }
  const stage = $(".stage"),
    width = stage.clientWidth,
    height = stage.clientHeight,
    cursors = layer.querySelectorAll("i");
  const dt = Math.max(
      1,
      Math.min(50, time - (handCursorState.lastPaint || time - 16)),
    ),
    alpha = 1 - Math.exp(-dt / 24);
  handCursorState.lastPaint = time;
  let visible = false;
  handCursorState.tracks.forEach((track, index) => {
    const cursor = cursors[index],
      show = track && time - track.seen <= 160;
    cursor.classList.toggle("visible", !!show);
    if (!show) return;
    visible = true;
    const target = track.filter;
    if (!track.display) track.display = { x: target.x, y: target.y };
    const distance = Math.hypot(
      (target.x - track.display.x) * width,
      (target.y - track.display.y) * height,
    );
    if (distance > 0.7) {
      track.display.x += (target.x - track.display.x) * alpha;
      track.display.y += (target.y - track.display.y) * alpha;
    }
    cursor.style.transform = `translate3d(${track.display.x * width}px,${track.display.y * height}px,0) translate(-50%,-50%)`;
  });
  layer.classList.toggle("hidden", !visible);
  if (visible) handCursorState.raf = requestAnimationFrame(paintHandCursors);
}
function drawHandPoints(hands) {
  const canvas = $("#hand-points"),
    video = $("#game-camera-video");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect(),
    dpr = window.devicePixelRatio || 1;
  if (
    canvas.width !== Math.round(rect.width * dpr) ||
    canvas.height !== Math.round(rect.height * dpr)
  ) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!hands?.length || !video.videoWidth) return;
  const scale = Math.max(
      rect.width / video.videoWidth,
      rect.height / video.videoHeight,
    ),
    offsetX = (rect.width - video.videoWidth * scale) / 2,
    offsetY = (rect.height - video.videoHeight * scale) / 2;
  for (const hand of hands) {
    if (hand.length !== 21) continue;
    for (const index of [0, 5, 9, 13, 17, 8, 12, 16, 20]) {
      const point = hand[index],
        x = offsetX + point.x * video.videoWidth * scale,
        y = offsetY + point.y * video.videoHeight * scale;
      ctx.beginPath();
      ctx.arc(x, y, index === 9 ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }
  }
}

function setCheck(id, ok, label) {
  const el = $("#" + id),
    state = ok ? "ok" : "bad",
    symbol = ok ? "✓" : "!";
  if (el.className !== state) el.className = state;
  const icon = el.querySelector("span");
  if (icon.textContent !== symbol) icon.textContent = symbol;
  if (label && el.lastChild.textContent !== label)
    el.lastChild.textContent = label;
}
async function requestCamera() {
  isPaused = false;
  camera.calibrationFrames = 0;
  const requestId = ++camera.requestId,
    status = $("#camera-state");
  status.textContent = "正在请求摄像头权限…";
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError("当前浏览器没有摄像头接口");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
        aspectRatio: { ideal: 16 / 9 },
      },
      audio: false,
    });
    if (requestId !== camera.requestId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    camera.stream = stream;
    const track = stream.getVideoTracks()[0];
    try {
      const zoom = track.getCapabilities?.().zoom;
      if (zoom)
        await track.applyConstraints({ advanced: [{ zoom: zoom.min }] });
    } catch {
      /* Native camera zoom is optional. */
    }
    if (requestId !== camera.requestId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    camera.video.srcObject = stream;
    await camera.video.play();
    if (requestId !== camera.requestId) return;
    camera.inputCanvas = document.createElement("canvas");
    camera.inputContext = camera.inputCanvas.getContext("2d", {
      alpha: false,
      desynchronized: true,
    });
    setCheck("permission-check", true, "摄像头权限已允许");
    setCheck("framing-check", false, "请将一只手放入取景框");
    status.textContent = "正在加载识别模型（本地镜像优先，在线回退）…";
    await loadVision(requestId);
    if (requestId !== camera.requestId) return;
    if (camera.hand && camera.pose) {
      setCheck("tracking-check", true, "Pose + Hand Landmarker 已就绪");
      status.textContent = "识别已就绪：将一只手掌放入框内并保持";
      camera.active = true;
      trackingLoop();
    } else {
      setCheck("tracking-check", false, "模型加载失败，可用触屏");
      status.textContent = "识别模型暂不可用，可继续用触屏操作";
    }
  } catch (error) {
    if (requestId !== camera.requestId) return;
    camera.stream?.getTracks().forEach((track) => track.stop());
    camera.stream = null;
    debugLog("Camera unavailable", error);
    cameraError(
      error.name === "NotAllowedError"
        ? "摄像头权限被拒绝"
        : "摄像头暂时不可用",
    );
  }
}
function cameraError(message) {
  $("#camera-state").textContent = `${message}，可使用触屏备用`;
  setCheck("permission-check", false, "摄像头权限未就绪");
  setCheck("framing-check", true, "触屏备用已就绪");
  setCheck("tracking-check", true, "触屏操作已就绪");
  $("#skip-camera").textContent = "使用触屏备用";
}
async function loadVision(requestId) {
  const localRoot = "./vendor/mediapipe/tasks-vision@1.2.2";
  const onlineRoot = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2";
  const onlineModels = "https://storage.googleapis.com/mediapipe-models";
  const configuredRoot = window.WANWU_VISION_BASE?.trim();
  const candidates = [
    {
      label: "local mirror",
      root: configuredRoot || localRoot,
      wasm: configuredRoot ? `${configuredRoot}/wasm` : `${localRoot}/wasm`,
      handModel: configuredRoot
        ? `${configuredRoot}/models/hand_landmarker.task`
        : `${localRoot}/models/hand_landmarker.task`,
      poseModel: configuredRoot
        ? `${configuredRoot}/models/pose_landmarker_lite.task`
        : `${localRoot}/models/pose_landmarker_lite.task`,
    },
    {
      label: "jsDelivr",
      root: onlineRoot,
      wasm: `${onlineRoot}/wasm`,
      handModel: `${onlineModels}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
      poseModel: `${onlineModels}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
    },
  ];
  let lastError = null;
  for (const candidate of candidates) {
    let hand = null;
    let pose = null;
    try {
      const vision = await import(`${candidate.root}/+esm`);
      const fileset = await vision.FilesetResolver.forVisionTasks(candidate.wasm);
      for (const delegate of ["GPU", "CPU"]) {
        try {
          hand = await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: candidate.handModel, delegate },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.4,
            minHandPresenceConfidence: 0.4,
            minTrackingConfidence: 0.4,
          });
          pose = await vision.PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: candidate.poseModel, delegate },
            runningMode: "VIDEO",
            numPoses: 1,
          });
          break;
        } catch (error) {
          hand?.close();
          pose?.close();
          hand = null;
          pose = null;
          if (delegate === "CPU") throw error;
          console.info("GPU unavailable; trying CPU", candidate.label);
        }
      }
      if (requestId !== camera.requestId) {
        hand?.close();
        pose?.close();
        return;
      }
      camera.hand = hand;
      camera.pose = pose;
      return;
    } catch (error) {
      lastError = error;
      hand?.close();
      pose?.close();
      debugLog(`MediaPipe ${candidate.label} unavailable; trying next source`, error);
    }
  }
  debugLog("MediaPipe unavailable; touch fallback remains active", lastError);
}
function inferenceFrame() {
  const video = camera.video,
    canvas = camera.inputCanvas,
    ctx = camera.inputContext;
  if (!canvas || !ctx || !video.videoWidth) return null;
  const scale = Math.min(
      1,
      512 / Math.max(video.videoWidth, video.videoHeight),
    ),
    width = Math.max(1, Math.round(video.videoWidth * scale)),
    height = Math.max(1, Math.round(video.videoHeight * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.drawImage(video, 0, 0, width, height);
  return canvas;
}
function trackingLoop(time = performance.now()) {
  if (!camera.active) return;
  if (
    !isPaused &&
    camera.video.readyState >= 2 &&
    camera.hand &&
    time > camera.lastTimestamp + 33
  ) {
    camera.lastTimestamp = time;
    const frame = inferenceFrame();
    if (frame) {
      const result = camera.hand.detectForVideo(frame, time),
        hands = result?.landmarks || [];
      if (
        camera.pose &&
        hands.length > 1 &&
        time > camera.lastPoseTimestamp + 450
      ) {
        camera.poseResult = camera.pose.detectForVideo(frame, time);
        camera.lastPoseTimestamp = time;
      }
      processTracking(result, camera.poseResult);
    }
  }
  camera.raf = requestAnimationFrame(trackingLoop);
}
function palmRatio(hand) {
  const wrist = hand[0],
    mcp = [hand[5], hand[9], hand[13], hand[17]],
    tips = [hand[8], hand[12], hand[16], hand[20]];
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const palm = mcp.reduce((s, p) => s + d(wrist, p), 0) / mcp.length,
    spread = tips.reduce((s, p) => s + d(wrist, p), 0) / tips.length;
  return spread / Math.max(palm, 0.0001);
}
// Smooth the noisy ratio first, then require consecutive frames to cross
// separated thresholds. This gives open/closed gestures hysteresis instead
// of toggling whenever the hand lands near one threshold.
function updateGesture(hand) {
  const ratio = palmRatio(hand),
    alpha = 0.36;
  camera.gestureRatio =
    camera.gestureRatio == null
      ? ratio
      : camera.gestureRatio + (ratio - camera.gestureRatio) * alpha;
  const openThreshold = 1.34,
    closedThreshold = 1.12;
  let wanted = camera.gesture;
  if (camera.gesture === "open" && camera.gestureRatio < closedThreshold)
    wanted = "closed";
  else if (camera.gesture === "closed" && camera.gestureRatio > openThreshold)
    wanted = "open";
  if (wanted !== camera.gestureCandidate) {
    camera.gestureCandidate = wanted;
    camera.gestureCandidateFrames = 1;
  } else camera.gestureCandidateFrames++;
  const confirmed =
    wanted !== camera.gesture && camera.gestureCandidateFrames >= 3;
  if (confirmed) {
    camera.gesture = wanted;
    camera.gestureFrames = 0;
    camera.gestureCandidateFrames = 0;
  } else camera.gestureFrames++;
  return {
    state: camera.gesture,
    changed: confirmed,
    ratio: camera.gestureRatio,
  };
}
function processTracking(result, pose) {
  if (isPaused || !$("#modal").classList.contains("hidden") || transitionTimer)
    return;
  const hands = result?.landmarks || [];
  updateHandCursors(hands);
  if (!$("#game").classList.contains("hidden")) drawHandPoints(hands);
  const wasTrackingLost = camera.lossFrames > 0;
  const posePoints = pose?.landmarks?.[0] || [];
  const validHands = hands
    .map((hand, index) => ({
      hand,
      index,
      score: result?.handedness?.[index]?.[0]?.score ?? 1,
    }))
    .filter(
      ({ hand, score }) =>
        hand.length === 21 &&
        hand.every(
          (p) =>
            Number.isFinite(p.x) &&
            Number.isFinite(p.y) &&
            p.x >= 0 &&
            p.x <= 1 &&
            p.y >= 0 &&
            p.y <= 1,
        ) &&
        score >= 0.35,
    );
  if (!validHands.length) {
    updateHandCursors([]);
    camera.lossFrames++;
    camera.calibrationFrames = 0;
    camera.conflictFrames = 0;
    if (camera.lossFrames > 8) {
      camera.gestureCandidate = camera.gesture;
      camera.gestureCandidateFrames = 0;
      camera.gestureRatio = null;
    }
    setCheck(
      "framing-check",
      false,
      !hands.length ? "手部暂时离开画面" : "手指被遮挡或追踪不稳定",
    );
    if (camera.lossFrames > 30 && camera.grabbing) {
      camera.grabbing = false;
      camera.grabOrigin = null;
      camera.followPoint = null;
      camera.drag = null;
      camera.followVelocity = { x: 0, y: 0 };
      selected = null;
      render();
      say("追踪暂时丢失，物品已安全放回原位。");
    }
    return;
  }
  camera.lossFrames = 0;
  camera.calibrationFrames++;
  setCheck("framing-check", true, "手部和手臂在画面内");
  if (
    camera.calibrationFrames >= 12 &&
    !$("#calibration-screen").classList.contains("hidden")
  ) {
    $("#camera-state").textContent = "已识别到手部，正在进入动作教学";
    camera.calibrationFrames = 0;
    if (recalibrating) resumeScene();
    else showFlow("tutorial-screen");
  }
  const bestHand = validHands.reduce((best, next) =>
    next.score > best.score ? next : best,
  );
  let active = validHands.find((next) => next.index === camera.activeHandIndex);
  if (!active || active.score + 0.12 < bestHand.score) active = bestHand;
  camera.activeHandIndex = active.index;
  if (validHands.length > 1) {
    const a = validHands[0].hand,
      b = validHands[1].hand,
      wa = a[0],
      wb = b[0],
      pa = a[9],
      pb = b[9];
    const wristDistance = Math.hypot(wa.x - wb.x, wa.y - wb.y),
      palmDistance = Math.hypot(pa.x - pb.x, pa.y - pb.y);
    const overlap = wristDistance < 0.075 && palmDistance < 0.09;
    const leftShoulder = posePoints[11],
      rightShoulder = posePoints[12],
      leftWrist = posePoints[15],
      rightWrist = posePoints[16];
    const poseArmsVisible = [
      leftShoulder,
      rightShoulder,
      leftWrist,
      rightWrist,
    ].every((point) => (point?.visibility ?? 0) > 0.35);
    const shoulderOrder =
        leftShoulder && rightShoulder ? leftShoulder.x - rightShoulder.x : 0,
      wristOrder = leftWrist && rightWrist ? leftWrist.x - rightWrist.x : 0;
    const crossed =
      poseArmsVisible &&
      Math.abs(shoulderOrder) > 0.08 &&
      Math.abs(wristOrder) > 0.04 &&
      shoulderOrder * wristOrder < 0;
    camera.conflictFrames =
      overlap || crossed
        ? camera.conflictFrames + 1
        : Math.max(0, camera.conflictFrames - 2);
    camera.conflict = camera.conflictFrames >= 6;
    if (camera.conflict) {
      camera.gestureCandidateFrames = 0;
      camera.gestureFrames = 0;
      if (camera.grabbing) freezeGrab();
      else if (camera.conflictFrames === 6)
        say("双手有些重叠，请稍微分开后继续。");
      return;
    }
  } else {
    camera.conflictFrames = 0;
    camera.conflict = false;
  }
  if (!canInteract()) return;
  const { hand } = active,
    point = { x: 1 - hand[9].x, y: hand[9].y },
    palmPoint = { x: 1 - hand[9].x, y: hand[9].y },
    gestureInfo = updateGesture(hand),
    gesture = gestureInfo.state;
  // Re-anchor after a short detector gap so a recovered hand cannot teleport the item.
  if (camera.grabbing && wasTrackingLost) beginHandDrag(point, true);
  if (camera.grabbing) {
    if (!wasTrackingLost) followHand(point);
    if (gestureInfo.changed && gesture === "open") {
      followHand(point, true);
      const bin = hitBin();
      camera.drag = null;
      camera.grabbing = false;
      camera.interactionState = "releasing";
      camera.grabOrigin = null;
      if (bin) deposit(bin, "gesture");
      else {
        selected = null;
        camera.interactionState = "idle";
        render();
        say("物品没有碰到工具箱，已安全回到原位。");
      }
    }
    return;
  }
  if (gesture === "open" && selected == null) {
    const target = nearestItem(palmPoint);
    if (target) {
      selected = target;
      camera.interactionState = "hover";
      if (tutorialActive && target === tutorialItemId) setTutorialStep("grasp");
      render();
    }
  }
  if (gestureInfo.changed && gesture === "closed" && selected) {
    camera.grabbing = true;
    camera.interactionState = "grabbing";
    beginHandDrag(point);
    if (tutorialActive) setTutorialStep("move");
    updateInputGuidance();
    const item = items.find((entry) => entry.id === selected),
      category = bins.find((bin) => bin.id === item?.bin)?.name || "对应";
    say(
      `抓取确认，移动${item?.name || "物品"}到${category}分类箱后张开手掌释放。`,
    );
  }
}
function freezeGrab() {
  camera.grabbing = false;
  camera.interactionState = "idle";
  camera.grabOrigin = null;
  camera.followPoint = null;
  camera.drag = null;
  camera.followVelocity = { x: 0, y: 0 };
  camera.gesture = "open";
  camera.gestureCandidate = "open";
  camera.gestureCandidateFrames = 0;
  camera.gestureFrames = 0;
  camera.gestureRatio = null;
  selected = null;
  render();
  say("检测到双手交叉或过近，物品已安全放回。请分开双手再继续。");
}
function pointOnStage(point) {
  const rect = $(".stage").getBoundingClientRect(),
    mapped = HandMotion.mapPoint(point);
  return {
    x: rect.left + mapped.x * rect.width,
    y: rect.top + mapped.y * rect.height,
  };
}
function nearestItem(point) {
  const p = pointOnStage(point);
  let hit = null,
    best = 135;
  document.querySelectorAll(".item").forEach((el) => {
    const r = el.getBoundingClientRect(),
      d = Math.hypot(
        p.x - (r.left + r.width / 2),
        p.y - (r.top + r.height / 2),
      );
    if (d < best) {
      hit = el.dataset.id;
      best = d;
    }
  });
  return hit;
}
function hitBin() {
  const item = document.querySelector(`[data-id="${selected}"]`);
  if (!item) return null;
  const itemRect = item.getBoundingClientRect();
  let target = null,
    bestArea = -1,
    bestDistance = Infinity;
  for (const box of document.querySelectorAll(".storage")) {
    const r = box.getBoundingClientRect(),
      overlapX = Math.max(
        0,
        Math.min(itemRect.right, r.right) - Math.max(itemRect.left, r.left),
      ),
      overlapY = Math.max(
        0,
        Math.min(itemRect.bottom, r.bottom) - Math.max(itemRect.top, r.top),
      ),
      touching =
        itemRect.right >= r.left &&
        itemRect.left <= r.right &&
        itemRect.bottom >= r.top &&
        itemRect.top <= r.bottom;
    if (!touching) continue;
    const area = overlapX * overlapY,
      distance = Math.hypot(
        itemRect.left + itemRect.width / 2 - (r.left + r.width / 2),
        itemRect.top + itemRect.height / 2 - (r.top + r.height / 2),
      );
    if (area > bestArea || (area === bestArea && distance < bestDistance)) {
      target = box.dataset.bin;
      bestArea = area;
      bestDistance = distance;
    }
  }
  return target;
}
function beginHandDrag(point, resuming = false) {
  const el = document.querySelector(`[data-id="${selected}"]`),
    stage = $(".stage");
  if (!el) return;
  const offset = resuming
    ? {
        x: parseFloat(el.style.getPropertyValue("--hand-shift-x")) || 0,
        y: parseFloat(el.style.getPropertyValue("--hand-shift-y")) || 0,
      }
    : { x: 0, y: 0 };
  el.classList.add("hand-follow");
  el.style.transition = "none";
  el.style.setProperty("--hand-shift-x", `${offset.x}px`);
  el.style.setProperty("--hand-shift-y", `${offset.y}px`);
  const r = el.getBoundingClientRect(),
    s = stage.getBoundingClientRect(),
    center = {
      x: (r.left + r.width / 2 - s.left) / s.width,
      y: (r.top + r.height / 2 - s.top) / s.height,
    };
  const boxes = [
    ...Array.from(document.querySelectorAll(".storage"), (box) =>
      box.getBoundingClientRect(),
    ),
    objects.getBoundingClientRect(),
  ];
  const bounds = boxes.length
    ? {
        x: [
          Math.max(
            0,
            (Math.min(...boxes.map((b) => b.left)) - s.left) / s.width,
          ),
          Math.min(
            1,
            (Math.max(...boxes.map((b) => b.right)) - s.left) / s.width,
          ),
        ],
        y: [
          Math.max(
            0,
            (Math.min(...boxes.map((b) => b.top)) - s.top) / s.height,
          ),
          Math.min(
            1,
            (Math.max(...boxes.map((b) => b.bottom)) - s.top) / s.height,
          ),
        ],
      }
    : { x: [0, 1], y: [0, 1] };
  camera.drag = {
    axes: HandMotion.createDrag(
      point,
      center,
      { x: (r.width / 2 + 8) / s.width, y: (r.height / 2 + 8) / s.height },
      bounds,
    ),
    center,
    offset,
    width: s.width,
    height: s.height,
    lastTime: performance.now(),
  };
  camera.grabOrigin = point;
  camera.followPoint = center;
}
function followHand(point, flush = false) {
  const drag = camera.drag,
    el = document.querySelector(`[data-id="${selected}"]`);
  if (!drag || !el) return;
  const target = HandMotion.targetPoint(drag.axes, point),
    now = performance.now(),
    dt = Math.min(80, Math.max(1, now - drag.lastTime));
  drag.lastTime = now;
  // Time-based smoothing keeps the same feel at different inference rates.
  const previous = camera.followPoint || target,
    alpha = flush ? 1 : 1 - Math.exp(-dt / 28);
  camera.followPoint = {
    x: previous.x + (target.x - previous.x) * alpha,
    y: previous.y + (target.y - previous.y) * alpha,
  };
  el.style.setProperty(
    "--hand-shift-x",
    `${drag.offset.x + (camera.followPoint.x - drag.center.x) * drag.width}px`,
  );
  el.style.setProperty(
    "--hand-shift-y",
    `${drag.offset.y + (camera.followPoint.y - drag.center.y) * drag.height}px`,
  );
  const targetBin = hitBin();
  document
    .querySelectorAll(".storage")
    .forEach((box) =>
      box.classList.toggle(
        "drop-target",
        !!targetBin && box.dataset.bin === targetBin,
      ),
    );
  if (
    tutorialActive &&
    targetBin === items.find((item) => item.id === tutorialItemId)?.bin
  )
    setTutorialStep("release");
}
function stopCamera() {
  camera.requestId++;
  resetHandCursors();
  stopMusic();
  camera.active = false;
  if (camera.raf) cancelAnimationFrame(camera.raf);
  camera.stream?.getTracks().forEach((track) => track.stop());
  camera.stream = null;
  camera.video.srcObject = null;
  $("#game-camera-video").srcObject = null;
  $("#camera-dock").classList.add("hidden");
  camera.hand?.close();
  camera.pose?.close();
  camera.hand = null;
  camera.pose = null;
  camera.poseResult = null;
  camera.inputCanvas = null;
  camera.inputContext = null;
  camera.lastTimestamp = 0;
  camera.lastPoseTimestamp = 0;
  camera.lossFrames = 0;
  camera.gestureFrames = 0;
  camera.gesture = "open";
  camera.gestureCandidate = "open";
  camera.gestureCandidateFrames = 0;
  camera.gestureRatio = null;
  camera.interactionState = "idle";
  camera.activeHandIndex = null;
  camera.grabbing = false;
  camera.grabOrigin = null;
  camera.followPoint = null;
  camera.drag = null;
  camera.followVelocity = { x: 0, y: 0 };
}
