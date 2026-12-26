import { CONFIG } from "./config.js";

// 手势输入层：只负责摄像头 + HandLandmarker 检测 + 事件队列，不触碰游戏画布
let video, logDom;
let handLandmarker = null;
let running = false;
let lastVideoTime = -1;
let lastLogAt = 0;
let lostFrames = 0;
let recoverFrames = 0;
let needRecovery = false;
let ambiguous = false;
let riseFrames = { index: 0, pinky: 0 };
let lastIndexUp = false;
let lastPinkyUp = false;
let lastEventAt = { fire: -Infinity, reload: -Infinity };
let recentEvents = [];
let envLine = "";

const handInput = {
    valid: false,
    x: 0.5,
    y: 0.5,
    score: 0,
    tiltOk: true,
    isIndexUp: false,
    isPinkyUp: false
};

export const eventQueue = [];
// 返回快照，避免游戏层反向改写手势状态
export function getHandInput() { return { ...handInput }; }

function log(text) { if (logDom) logDom.textContent = text; }
function logThrottled(now, text) {
    if (now - lastLogAt < CONFIG.LOG_INTERVAL_MS) return;
    lastLogAt = now;
    log(text);
}
function wrap(phase, e) {
    const err = new Error("[" + phase + "] " + (e && e.message ? e.message : String(e)));
    err.name = (e && e.name) ? e.name : "Error";
    err.phase = phase;
    return err;
}

export async function initHandInput(videoEl, logEl) {
    video = videoEl;
    logDom = logEl;
    envLine = "[ENV] " + navigator.userAgent;
    log("[MODEL] " + (CONFIG.USE_LOCAL_TASK ? "LOCAL" : "CDN") +
        " | tasks-vision " + CONFIG.VISION_VERSION + "\n" + envLine);

    let vision;
    try { vision = await import(CONFIG.VISION_BUNDLE_URL); }
    catch (e) { throw wrap("加载 tasks-vision 模块", e); }

    const { HandLandmarker, FilesetResolver } = vision;
    let resolver;
    try { resolver = await FilesetResolver.forVisionTasks(CONFIG.VISION_WASM_URL); }
    catch (e) { throw wrap("加载 wasm 运行库", e); }

    try {
        handLandmarker = await HandLandmarker.createFromOptions(resolver, {
            baseOptions: {
                modelAssetPath: CONFIG.USE_LOCAL_TASK ? CONFIG.TASK_LOCAL_PATH : CONFIG.TASK_CDN_PATH
            },
            runningMode: "VIDEO",
            numHands: CONFIG.NUM_HANDS
        });
    } catch (e) { throw wrap("加载手势模型", e); }

    let stream;
    try { stream = await openCamera(); }
    catch (e) { throw wrap("打开摄像头", e); }
    video.srcObject = stream;
    try { await video.play(); }
    catch (e) { throw wrap("播放摄像头画面", e); }

    running = true;
    loop();
    return function dispose() {
        running = false;
        const s = video.srcObject;
        if (s && s.getTracks) s.getTracks().forEach(t => t.stop());
        video.srcObject = null;
        if (handLandmarker && typeof handLandmarker.close === "function") handLandmarker.close();
        handLandmarker = null;
    };
}

async function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const e = new Error("当前页面不是安全上下文，请通过 localhost 或 HTTPS 打开");
        e.name = "SecurityError";
        throw e;
    }
    const preferred = {
        audio: false,
        video: {
            facingMode: "user",
            width: { ideal: CONFIG.CAM_WIDTH },
            height: { ideal: CONFIG.CAM_HEIGHT }
        }
    };
    try {
        return await navigator.mediaDevices.getUserMedia(preferred);
    } catch (e) {
        // 权限/设备类错误不应被降级掩盖，直接交给上层给出明确提示
        if (e.name === "NotAllowedError" || e.name === "SecurityError" ||
            e.name === "NotFoundError" || e.name === "NotReadableError") throw e;
        return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
}

function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    // 视频帧去重 + 保证已出画，避免重复检测与首帧异常
    if (!handLandmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    const now = performance.now();

    let result;
    try { result = handLandmarker.detectForVideo(video, now); }
    catch (e) {
        logThrottled(now, "[DETECT] " + e.message + "\n" + envLine);
        return;
    }

    const lmList = result.landmarks || [];
    const hd = result.handedness || result.handednesses || [];
    const score = (hd[0] && hd[0][0] && typeof hd[0][0].score === "number")
        ? hd[0][0].score
        : (hd[0] && typeof hd[0].score === "number" ? hd[0].score : 1);
    const lm = lmList[0];
    const reliable = !!lm && lm.length === 21 &&
                     score >= CONFIG.HAND_SCORE_MIN && !isUnreliable(lm);

    if (!reliable) { onLost(now, score); return; }

    // 掌倾角：食指掌指关节(5)与小指掌指关节(17)的连线斜率
    const dx = Math.abs(lm[5].x - lm[17].x);
    const tilt = dx > 1e-4 ? Math.abs(lm[5].y - lm[17].y) / dx : Infinity;
    const tiltOk = tilt <= CONFIG.PALM_TILT_MAX;

    // 追踪丢失后的恢复：静默窗口内只重建基线，不派发任何事件
    if (needRecovery) {
        needRecovery = false;
        lostFrames = 0;
        recoverFrames = CONFIG.RECOVER_SILENCE_FRAMES;
        updatePose(lm, score, false, tiltOk, now);
        return;
    }
    if (recoverFrames > 0) {
        recoverFrames--;
        updatePose(lm, score, false, tiltOk, now);
        return;
    }
    lostFrames = 0;
    updatePose(lm, score, true, tiltOk, now);
    writeStatus(now, score, tiltOk);
}

function isUnreliable(lm) {
    for (let i = 0; i < lm.length; i++) {
        const p = lm[i];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return true;
        if (p.x < -0.2 || p.x > 1.2 || p.y < -0.2 || p.y > 1.2) return true;
    }
    // 21 点几乎缩成一点：模型在遮挡时的推断结果，按不可靠处理
    return Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y) < 0.02;
}

function onLost(now, score) {
    handInput.valid = false;          // 飞船冻结，不判定失败
    lostFrames++;
    if (lostFrames >= CONFIG.LOST_FRAMES_BEFORE_RESET && !needRecovery) {
        needRecovery = true;
        handInput.isIndexUp = false;
        handInput.isPinkyUp = false;
        riseFrames.index = 0;
        riseFrames.pinky = 0;
        lastIndexUp = false;
        lastPinkyUp = false;
        ambiguous = false;
    }
    logThrottled(now,
        "追踪丢失 / 置信度不足 | score:" + score.toFixed(2) +
        " | 飞船冻结，恢复手势后自动继续\n" + envLine);
}

function updatePose(lm, score, emit, tiltOk, now) {
    // 手掌整体左右平移 → 飞船 X；取腕点(0)与中指掌指关节(9)的中点，抗手掌倾斜
    const palmX = (lm[0].x + lm[9].x) / 2;
    handInput.x = CONFIG.MIRROR_X ? 1 - palmX : palmX;
    handInput.y = (lm[0].y + lm[9].y) / 2;
    handInput.score = score;
    handInput.tiltOk = tiltOk;
    handInput.valid = true;

    const palm = Math.max(1e-4, Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y));
    // 判定主干保持原式 tip.y < pip.y - 阈值；阈值改为按掌长归一化，并加入迟滞与防抖
    const thr = Math.max(CONFIG.FINGER_MIN_DELTA,
                         CONFIG.FINGER_THRESHOLD * palm / CONFIG.PALM_REF_LEN);
    const dIndex = lm[6].y - lm[8].y;
    const dPinky = lm[18].y - lm[20].y;

    if (!tiltOk) {
        // 手掌过度倾斜时 tip/pip 的 y 差不可靠：移动仍可用，离散事件禁用
        handInput.isIndexUp = false;
        handInput.isPinkyUp = false;
        riseFrames.index = 0;
        riseFrames.pinky = 0;
    } else {
        riseFrames.index = dIndex > thr ? riseFrames.index + 1 : 0;
        riseFrames.pinky = dPinky > thr ? riseFrames.pinky + 1 : 0;

        if (!handInput.isIndexUp && riseFrames.index >= CONFIG.RISE_DEBOUNCE_FRAMES) {
            handInput.isIndexUp = true;
        } else if (handInput.isIndexUp && dIndex < thr * CONFIG.FINGER_FALL_FACTOR) {
            handInput.isIndexUp = false;
            riseFrames.index = 0;
        }
        if (!handInput.isPinkyUp && riseFrames.pinky >= CONFIG.RISE_DEBOUNCE_FRAMES) {
            handInput.isPinkyUp = true;
        } else if (handInput.isPinkyUp && dPinky < thr * CONFIG.FINGER_FALL_FACTOR) {
            handInput.isPinkyUp = false;
            riseFrames.pinky = 0;
        }
    }

    // 两指同时抬起 → 锁住全部事件；两指都落下才解锁
    if (handInput.isIndexUp && handInput.isPinkyUp) ambiguous = true;
    if (!handInput.isIndexUp && !handInput.isPinkyUp) ambiguous = false;

    // 手势定义不变：抬食指 = 开火，抬小指 = 装填，同时抬起不触发
    if (emit && !ambiguous && tiltOk) {
        if (handInput.isIndexUp && !lastIndexUp && !handInput.isPinkyUp) push("fire", now);
        if (handInput.isPinkyUp && !lastPinkyUp && !handInput.isIndexUp) push("reload", now);
    }
    lastIndexUp = handInput.isIndexUp;
    lastPinkyUp = handInput.isPinkyUp;
}

function push(type, now) {
    if (now - lastEventAt[type] < CONFIG.MOVE_DELAY_MS) return;  // 防抖动连发
    lastEventAt[type] = now;
    eventQueue.push({ type: type, t: now });
    if (eventQueue.length > CONFIG.EVENT_QUEUE_MAX) eventQueue.shift();
    recentEvents.push(type === "fire" ? "开火" : "装填");
    if (recentEvents.length > 3) recentEvents.shift();
}

function writeStatus(now, score, tiltOk) {
    logThrottled(now,
        "[MODEL] " + (CONFIG.USE_LOCAL_TASK ? "LOCAL" : "CDN") +
        " | tasks-vision " + CONFIG.VISION_VERSION + "\n" +
        "追踪:有效 | x:" + handInput.x.toFixed(2) +
        " | score:" + score.toFixed(2) +
        " | 掌倾:" + (tiltOk ? "正常" : "偏斜(禁用开火/装填)") + "\n" +
        "食指:" + (handInput.isIndexUp ? "抬起" : "收拢") +
        " | 小指:" + (handInput.isPinkyUp ? "抬起" : "收拢") +
        " | 互斥锁:" + (ambiguous ? "锁定" : "空闲") + "\n" +
        "最近事件:" + (recentEvents.length ? recentEvents.join(" > ") : "-") + "\n" +
        envLine);
}
