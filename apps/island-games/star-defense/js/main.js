import { initHandInput, getHandInput, eventQueue } from "./handinput.js";
import { CONFIG } from "./config.js";
import {
    loadResources,
    saveResources,
    createRunState,
    canFire,
    fire,
    beginReload,
    updateReload,
    extendReload,
    addKill,
    applyWin,
    applyLose,
    consumeLife,
    buyAmmo,
    difficultyLabel
} from "./state.js";
import {
    createWorld,
    createTutorialWorld,
    spawnBullet,
    updateWorld,
    drawWorld,
    reflowWorld,
    textures,
    loadTextures
} from "./game.js";

// ── DOM 引用 ──────────────────────────────────────────────────────
const canvas = document.getElementById("canvas");
const video = document.getElementById("video");
const fatal = document.getElementById("fatal");

// 调试日志：仅 ?debug=1 时按需创建节点，默认页面零调试 DOM、零调试输出
const DEBUG = new URLSearchParams(location.search).get("debug") === "1";
const logDom = DEBUG ? (() => {
    const el = document.createElement("div");
    el.id = "log";
    el.style.cssText = "position:absolute;bottom:12px;left:12px;color:#fff;background:rgba(0,0,0,0.65);" +
        "padding:8px 10px;font-size:13px;line-height:1.5;white-space:pre-line;" +
        "font-family:Consolas,'Courier New',monospace;z-index:10;pointer-events:none;";
    document.body.appendChild(el);
    return el;
})() : null;
function setLog(text) { if (logDom) logDom.textContent = text; }

const mainMenu = document.getElementById("mainMenu");
const menuTitle = document.getElementById("menuTitle");
const menuSubtitle = document.getElementById("menuSubtitle");
const menuStats = document.getElementById("menuStats");
const startBtn = document.getElementById("startBtn");
const openHelpBtn = document.getElementById("openHelpBtn");
const openShopBtn = document.getElementById("openShopBtn");
const exitBtn = document.getElementById("exitBtn");
const exitHint = document.getElementById("exitHint");

const helpPanel = document.getElementById("helpPanel");
const helpTitle = document.getElementById("helpTitle");
const helpBody = document.getElementById("helpBody");
const helpBackBtn = document.getElementById("helpBackBtn");

const shopPanel = document.getElementById("shopPanel");
const shopTitle = document.getElementById("shopTitle");
const shopInfo = document.getElementById("shopInfo");
const buyAmmoBtn = document.getElementById("buyAmmoBtn");
const shopBackBtn = document.getElementById("shopBackBtn");

const pauseBtn = document.getElementById("pauseBtn");
const homeBtn = document.getElementById("homeBtn");
const pausePanel = document.getElementById("pausePanel");
const pausePanelTitle = document.getElementById("pausePanelTitle");
const resumeBtn = document.getElementById("resumeBtn");
const recalibrateBtn = document.getElementById("recalibrateBtn");
const pauseHomeBtn = document.getElementById("pauseHomeBtn");

const guidePanel = document.getElementById("guidePanel");
const guideTitle = document.getElementById("guideTitle");
const guideStepDom = document.getElementById("guideStep");
const guideGesture = document.getElementById("guideGesture");
const guideText = document.getElementById("guideText");
const guideStatus = document.getElementById("guideStatus");
const guideHomeBtn = document.getElementById("guideHomeBtn");

const helpGestures = document.getElementById("helpGestures");
const playGuide = document.getElementById("playGuide");
const playGuideUse = document.getElementById("playGuideUse");
const playGuideText = document.getElementById("playGuideText");

const resultPanel = document.getElementById("resultPanel");
const resultTitle = document.getElementById("resultTitle");
const resultBody = document.getElementById("resultBody");
const resultCountdown = document.getElementById("resultCountdown");
const resultAction = document.getElementById("resultAction");
const resultHomeBtn = document.getElementById("resultHomeBtn");

const ctx = canvas.getContext("2d");

// ── 运行时状态 ────────────────────────────────────────────────────
let W = 0, H = 0;
let stars = [];
let lastT = performance.now();
let frozenAt = 0;             // >0 表示冻结起点（手动暂停或切后台）；0 表示运行中
let disposeHandInput = null;
let world = null;
let resultAt = 0;
let userPaused = false;
let resultInfo = null;        // W4 一次性结算快照；null 表示当前没有待结算结果
let pendingLoseReason = "";   // 失败原因，由 handleBattleEvents 写入

// W5 界面状态机：screen 管主界面/对局，overlay 管对局内的弹层与主界面的商店
let screen = "menu";          // "menu" | "game"
let overlay = "none";         // "none" | "help" | "shop" | "pause" | "result"
let starting = false;         // 防止“开始游戏”期间重复触发初始化
let texturesLoaded = false;   // 贴图只预加载一次
let textureLoadPromise = null;// 贴图预加载的 Promise，初始化即触发，开始游戏时复用
let loopStarted = false;      // requestAnimationFrame 循环只启动一次

// W7 引导阶段：进入对局后依次为 校准 → 教学 → 正式战斗
let phase = "battle";         // "calibration" | "tutorial" | "battle"
let guideStep = 0;            // 当前教学步骤索引
let guideDone = false;        // 当前步骤已达成，正在停留展示
let guideElapsedMs = 0;       // 当前步骤/阶段累计时长（冻结时不推进）
let guideStableFrames = 0;    // 校准连续稳定帧 / 教学平移达标帧
let guideHoldFrames = 0;      // 双指互斥保持帧数
let guideMinX = 1, guideMaxX = 0; // 平移教学的手掌 x 范围
let guideStatusText = "";     // 引导面板实时状态
let guideCombat = null;       // W7 模拟战斗教程场景；非空时引导层走真实战斗循环

const gameState = { shipX: 0.5 };
const resources = loadResources();
let run = createRunState(1);

// ── 尺寸与背景 ────────────────────────────────────────────────────
function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W;
    canvas.height = H;
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    makeStars();
    if (world) reflowWorld(world, { W, H });
    if (!loopStarted) drawBackdrop();
}
function makeStars() {
    stars = [];
    for (let i = 0; i < CONFIG.STAR_COUNT; i++) {
        stars.push({
            x: Math.random() * W,
            y: Math.random() * H,
            r: Math.random() < 0.85 ? 1 : 1.8,
            a: 0.2 + Math.random() * 0.5
        });
    }
}
window.addEventListener("resize", resize);
resize();
world = createWorld(run.wave, { W, H });

// 预览窗口的尺寸 / 透明度 / 边框由 CONFIG 统一控制，CSS 只负责定位与镜像
Object.assign(video.style, {
    width: CONFIG.PREVIEW_W + "px",
    height: CONFIG.PREVIEW_H + "px",
    opacity: String(CONFIG.PREVIEW_OPACITY),
    border: "2px solid " + CONFIG.PREVIEW_BORDER,
    // 画面增强只作用于预览显示层，不改变 MediaPipe 读取的原始视频帧
    filter: "brightness(" + CONFIG.PREVIEW_BRIGHTNESS + ")" +
            " contrast(" + CONFIG.PREVIEW_CONTRAST + ")" +
            " saturate(" + CONFIG.PREVIEW_SATURATE + ")"
});
// 深蓝暖金星图手绘风主题：所有配色/圆角/字体由 CONFIG 集中注入 CSS 变量
const rootStyle = document.documentElement.style;
rootStyle.setProperty("--accent", CONFIG.COLOR_ACCENT);
rootStyle.setProperty("--panel-bg", CONFIG.UI_PANEL_BG);
rootStyle.setProperty("--panel-border", CONFIG.UI_PANEL_BORDER);
rootStyle.setProperty("--btn-top", CONFIG.UI_BTN_TOP);
rootStyle.setProperty("--btn-bottom", CONFIG.UI_BTN_BOTTOM);
rootStyle.setProperty("--btn-text", CONFIG.UI_BTN_TEXT);
rootStyle.setProperty("--text-soft", CONFIG.UI_TEXT_SOFT);
rootStyle.setProperty("--font-ui", CONFIG.UI_FONT);
rootStyle.setProperty("--font-title", CONFIG.UI_FONT_TITLE);
rootStyle.setProperty("--card-radius", CONFIG.UI_CARD_RADIUS + "px");
rootStyle.setProperty("--btn-radius", CONFIG.UI_BTN_RADIUS + "px");
rootStyle.setProperty("--card-shadow", CONFIG.UI_SHADOW);
rootStyle.setProperty("--inner-glow", CONFIG.UI_INNER_GLOW);

// 手势示意图（原创手绘风内联 SVG，动态示意，不依赖 Emoji 或外部图片）
const GESTURE_CARDS = [
    { mode: "move",   symbol: "gesture-move",   label: CONFIG.GESTURE_LABEL_MOVE },
    { mode: "fire",   symbol: "gesture-fire",   label: CONFIG.GESTURE_LABEL_FIRE },
    { mode: "reload", symbol: "gesture-reload", label: CONFIG.GESTURE_LABEL_RELOAD },
    { mode: "both",   symbol: "gesture-both",   label: CONFIG.GESTURE_LABEL_BOTH }
];
function buildGestureCard(item) {
    const card = document.createElement("div");
    card.className = "gesture-card";
    card.dataset.mode = item.mode;
    card.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><use href="#' +
        item.symbol + '"/></svg><span>' + item.label + '</span>';
    return card;
}
for (const item of GESTURE_CARDS) helpGestures.appendChild(buildGestureCard(item));
for (const item of GESTURE_CARDS) guideGesture.appendChild(buildGestureCard(item));

// 通用按钮尺寸由 CONFIG 注入，颜色统一交给 CSS 的 --accent
for (const btn of [startBtn, openHelpBtn, openShopBtn, exitBtn, buyAmmoBtn, shopBackBtn,
                   resumeBtn, recalibrateBtn, pauseHomeBtn, resultHomeBtn, helpBackBtn, guideHomeBtn]) {
    Object.assign(btn.style, {
        width: CONFIG.UI_BTN_W + "px",
        height: CONFIG.UI_BTN_H + "px"
    });
}
// 结算面板：尺寸/配色由 CONFIG 注入，初始由 HTML hidden 属性隐藏
Object.assign(resultPanel.style, {
    minWidth: CONFIG.RESULT_PANEL_MIN_W + "px",
    padding: CONFIG.RESULT_PANEL_PAD,
    background: CONFIG.RESULT_PANEL_BG,
    border: "2px solid " + CONFIG.RESULT_PANEL_BORDER,
    color: CONFIG.RESULT_BODY_COLOR
});
Object.assign(resultTitle.style, { color: CONFIG.RESULT_TITLE_COLOR });
Object.assign(resultBody.style, { color: CONFIG.RESULT_BODY_COLOR });
Object.assign(resultCountdown.style, { color: CONFIG.RESULT_COUNTDOWN_COLOR });
Object.assign(resultAction.style, {
    width: CONFIG.RESULT_BTN_W + "px",
    height: CONFIG.RESULT_BTN_H + "px"
});
// W7 操作说明 / 引导面板样式同样集中由 CONFIG 注入
Object.assign(helpPanel.style, {
    minWidth: CONFIG.HELP_PANEL_MIN_W + "px",
    padding: CONFIG.HELP_PANEL_PAD
});
Object.assign(helpBody.style, { color: CONFIG.HELP_BODY_COLOR });
Object.assign(guidePanel.style, {
    minWidth: CONFIG.GUIDE_PANEL_MIN_W + "px",
    padding: CONFIG.GUIDE_PANEL_PAD
});
Object.assign(guideText.style, { color: CONFIG.GUIDE_TEXT_COLOR });
Object.assign(guideStatus.style, { color: CONFIG.GUIDE_STATUS_COLOR });
Object.assign(pauseBtn.style, {
    top: CONFIG.PAUSE_BTN_TOP + "px",
    right: CONFIG.PAUSE_BTN_RIGHT + "px",
    width: CONFIG.PAUSE_BTN_W + "px",
    height: CONFIG.PAUSE_BTN_H + "px"
});
Object.assign(homeBtn.style, {
    top: (CONFIG.PAUSE_BTN_TOP + CONFIG.PAUSE_BTN_H + CONFIG.HOME_BTN_GAP) + "px",
    right: CONFIG.PAUSE_BTN_RIGHT + "px",
    minWidth: CONFIG.PAUSE_BTN_W + "px",
    height: CONFIG.PAUSE_BTN_H + "px"
});

// 全部文案集中在 CONFIG，DOM 里不放死字
menuTitle.textContent = CONFIG.MENU_TITLE;
menuSubtitle.textContent = CONFIG.MENU_SUBTITLE;
startBtn.textContent = CONFIG.TEXT_START_GAME;
openHelpBtn.textContent = CONFIG.TEXT_OPEN_HELP;
helpTitle.textContent = CONFIG.TEXT_HELP_TITLE;
helpBody.textContent = CONFIG.HELP_LINES.join("\n");
helpBackBtn.textContent = CONFIG.TEXT_BACK_HOME;
guideHomeBtn.textContent = CONFIG.TEXT_GUIDE_HOME;
openShopBtn.textContent = CONFIG.TEXT_OPEN_SHOP;
exitBtn.textContent = CONFIG.TEXT_EXIT_GAME;
exitHint.textContent = CONFIG.TEXT_EXIT_HINT;
shopTitle.textContent = CONFIG.TEXT_SHOP_TITLE;
shopBackBtn.textContent = CONFIG.TEXT_BACK_HOME;
pausePanelTitle.textContent = CONFIG.TEXT_PAUSED;
resumeBtn.textContent = CONFIG.TEXT_RESUME;
recalibrateBtn.textContent = CONFIG.TEXT_RECALIBRATE;
pauseHomeBtn.textContent = CONFIG.TEXT_BACK_HOME;
resultHomeBtn.textContent = CONFIG.TEXT_BACK_HOME;
pauseBtn.textContent = CONFIG.TEXT_PAUSE;
homeBtn.textContent = CONFIG.TEXT_BACK_HOME;

startBtn.addEventListener("click", startGame);
openHelpBtn.addEventListener("click", openHelp);
helpBackBtn.addEventListener("click", closeHelp);
openShopBtn.addEventListener("click", openShop);
exitBtn.addEventListener("click", exitGame);
shopBackBtn.addEventListener("click", closeShop);
buyAmmoBtn.addEventListener("click", handleBuyAmmo);
pauseBtn.addEventListener("click", togglePause);
resumeBtn.addEventListener("click", togglePause);
recalibrateBtn.addEventListener("click", startRecalibration);
pauseHomeBtn.addEventListener("click", goHome);
homeBtn.addEventListener("click", goHome);
guideHomeBtn.addEventListener("click", goHome);
resultAction.addEventListener("click", finishResult);
resultHomeBtn.addEventListener("click", goHome);

// ── W5/W7 界面状态机：所有显隐只在这一处决定 ─────────────────────
function syncScreens() {
    const inGame = screen === "game";
    const guiding = inGame && phase !== "battle";   // 校准/教学期间不显示战斗控件
    mainMenu.hidden = inGame || overlay === "help" || overlay === "shop";
    helpPanel.hidden = !(screen === "menu" && overlay === "help");
    shopPanel.hidden = !(screen === "menu" && overlay === "shop");
    guidePanel.hidden = !guiding;
    pausePanel.hidden = !(inGame && overlay === "pause");
    resultPanel.hidden = !(inGame && overlay === "result");
    pauseBtn.hidden = !inGame || overlay !== "none" || guiding;
    homeBtn.hidden = !inGame;
    playGuide.hidden = !(inGame && !guiding && overlay === "none");
    if (logDom) logDom.hidden = !inGame;
    video.style.display = inGame ? "" : "none";
}

function refreshMainMenu() {
    menuStats.textContent = CONFIG.TEXT_AMMO + resources.ammo + "   " +
                            CONFIG.TEXT_COINS + resources.coins;
}

function refreshShop() {
    shopInfo.textContent = CONFIG.TEXT_COINS + resources.coins + "   " +
                           CONFIG.TEXT_AMMO + resources.ammo;
    buyAmmoBtn.textContent = CONFIG.TEXT_BUY_AMMO + "（" +
        CONFIG.PACK_COST + CONFIG.TEXT_COINS_UNIT + " → +" + CONFIG.PACK_AMMO + "）";
    buyAmmoBtn.disabled = resources.coins < CONFIG.PACK_COST;
}

function openHelp() {
    if (screen !== "menu") return;
    overlay = "help";
    syncScreens();
}

function closeHelp() {
    if (overlay !== "help") return;
    overlay = "none";
    syncScreens();
}

function openShop() {
    if (screen !== "menu") return;
    overlay = "shop";
    refreshShop();
    syncScreens();
}

function closeShop() {
    overlay = "none";
    refreshMainMenu();
    syncScreens();
}

function handleBuyAmmo() {
    if (screen !== "menu" || overlay !== "shop") return;
    if (!buyAmmo(resources)) return;
    saveResources(resources);
    refreshShop();
    refreshMainMenu();
}

function exitGame() {
    // H5 无法可靠关闭非脚本打开的标签页：先尝试，失败时给出明确提示
    exitHint.hidden = false;
    try { window.close(); } catch (e) { /* 浏览器禁止脚本关闭时保留提示 */ }
}

// ── 生命周期 ──────────────────────────────────────────────────────
// W7：主动权限预检，区别于 getUserMedia 失败后的兜底错误提示
async function checkCameraPermission() {
    try {
        if (!navigator.permissions || typeof navigator.permissions.query !== "function") return true;
        const status = await navigator.permissions.query({ name: "camera" });
        return status.state !== "denied";
    } catch (e) {
        // 不支持 camera 权限查询的浏览器交给 getUserMedia 兜底
        return true;
    }
}

async function startGame() {
    if (starting || screen === "game") return;
    starting = true;
    overlay = "none";
    fatal.hidden = true;
    exitHint.hidden = true;
    mainMenu.hidden = true;
    shopPanel.hidden = true;
    setLog(CONFIG.TEXT_PERMISSION_CHECK);
    try {
        if (!(await checkCameraPermission())) {
            // 先隐藏主界面，保证 z-index 20 的错误面板可见
            showFatal({ name: "PermissionPrecheck", message: CONFIG.TEXT_PERMISSION_DENIED });
            return;
        }
        setLog("正在加载手势模型...\n" +
            "模型来源：" + (CONFIG.USE_LOCAL_TASK ? "本地 task" : "CDN") +
            " | tasks-vision " + CONFIG.VISION_VERSION);
        if (!texturesLoaded) {
            await textureLoadPromise;
            texturesLoaded = true;
        }
        disposeHandInput = await initHandInput(video, logDom);
        // 每次“开始游戏”都从难度 1、满生命开新局
        resources.lives = CONFIG.PLAYER_HP;
        saveResources(resources);
        run = createRunState(1);
        world = createWorld(run.wave, { W, H });
        resetForNewRound();
        resetGuide();           // W7：先校准，再教学，最后进入正式战斗
        userPaused = false;
        frozenAt = 0;
        lastT = performance.now();
        screen = "game";
        syncScreens();
        if (!loopStarted) {
            loopStarted = true;
            requestAnimationFrame(gameLoop);
        }
    } catch (e) {
        showFatal(e);
    } finally {
        starting = false;
    }
}

function goHome() {
    if (disposeHandInput) {
        try { disposeHandInput(); } catch (e) { /* 释放失败不影响返回主界面 */ }
        disposeHandInput = null;
    }
    screen = "menu";
    overlay = "none";
    userPaused = false;
    frozenAt = 0;
    resultAt = 0;
    resultInfo = null;
    pendingLoseReason = "";
    phase = "battle";
    guideStatusText = "";
    guideCombat = null;
    eventQueue.length = 0;
    pauseBtn.textContent = CONFIG.TEXT_PAUSE;
    fatal.hidden = true;
    exitHint.hidden = true;
    refreshMainMenu();
    syncScreens();
}

function showFatal(e) {
    const hints = {
        NotAllowedError: "摄像头权限被拒绝。请在浏览器地址栏的网站权限里把摄像头改为允许，然后点重试。",
        NotFoundError: "没有检测到可用的摄像头，请检查设备连接。",
        NotReadableError: "摄像头被其它程序占用，关闭占用程序后点重试。",
        OverconstrainedError: "摄像头不支持请求的分辨率，降级后仍失败。",
        SecurityError: "当前页面不是安全上下文。请通过 localhost 或 HTTPS 打开，不要直接双击 index.html（file://）。"
    };
    const title = document.createElement("b");
    title.textContent = "初始化失败";
    const msg = document.createElement("p");
    msg.textContent = hints[e.name] || (e.message || String(e));
    const detail = document.createElement("small");
    detail.textContent = (e.phase ? "阶段：" + e.phase + "\n" : "") +
        "模型来源：" + (CONFIG.USE_LOCAL_TASK ? "本地 task" : "CDN") +
        " | tasks-vision " + CONFIG.VISION_VERSION + "\n" + navigator.userAgent;
    const retry = document.createElement("button");
    retry.textContent = "重试";
    retry.onclick = () => location.reload();
    const home = document.createElement("button");
    home.textContent = CONFIG.TEXT_BACK_HOME;
    home.onclick = goHome;
    fatal.replaceChildren(title, msg, detail, retry, home);
    fatal.hidden = false;
    setLog("[FATAL] " + e.name + ": " + e.message);
}

// ── 冻结记账：手动暂停与切后台共用一套 ────────────────────────────
function isFrozen() {
    return userPaused || frozenAt > 0;
}
function beginFreeze() {
    if (frozenAt === 0) frozenAt = performance.now();
    eventQueue.length = 0;
}
function endFreeze() {
    if (frozenAt === 0) return;
    const delta = performance.now() - frozenAt;
    frozenAt = 0;
    extendReload(run, delta);
    if (resultAt > 0) resultAt += delta;   // 结算倒计时顺延，恢复后不会立即重开
    eventQueue.length = 0;                // 冻结期间的手势不补发
    lastT = performance.now();
}

function togglePause() {
    if (screen !== "game" || overlay === "result" || phase !== "battle") return;
    userPaused = !userPaused;
    pauseBtn.textContent = userPaused ? CONFIG.TEXT_RESUME : CONFIG.TEXT_PAUSE;
    if (userPaused) {
        overlay = "pause";
        beginFreeze();
    } else {
        overlay = "none";
        if (!document.hidden) endFreeze();
    }
    syncScreens();
}

// A4 暂停弹窗「重新校准」：回到 校准 → 教学 → 正式战斗；账本（弹药/金币/生命/波次）不变
function startRecalibration() {
    if (screen !== "game" || overlay !== "pause") return;
    endFreeze();                   // 解除冻结、清空过期手势，装填冷却按冻结时长顺延
    userPaused = false;
    pauseBtn.textContent = CONFIG.TEXT_PAUSE;
    overlay = "none";
    resetForNewRound();            // 清事件与结算快照
    resetGuide();                  // 从校准重新开始，做对才进关
    syncScreens();
}

document.addEventListener("visibilitychange", () => {
    if (screen !== "game") return;
    if (document.hidden) beginFreeze();
    else if (!userPaused) endFreeze();
});

window.addEventListener("pagehide", () => {
    if (disposeHandInput) disposeHandInput();
});

// ── W7 引导：校准 → 四步教学 → 正式战斗 ──────────────────────────
function resetGuide() {
    phase = "calibration";
    guideStep = 0;
    guideDone = false;
    guideElapsedMs = 0;
    guideStableFrames = 0;
    guideHoldFrames = 0;
    guideMinX = 1;
    guideMaxX = 0;
    guideStatusText = "";
    guideCombat = null;
}

function enterTutorial() {
    phase = "tutorial";
    guideStep = 0;
    guideDone = false;
    guideElapsedMs = 0;
    guideStableFrames = 0;
    guideHoldFrames = 0;
    guideMinX = 1;
    guideMaxX = 0;
    guideStatusText = "";
    guideCombat = null;
    eventQueue.length = 0;   // 校准期间的抬指不带入教学
    renderGuide();
}

function finishGuide() {
    phase = "battle";
    guideCombat = null;
    eventQueue.length = 0;
    restartRound();          // 正式战斗从干净的新一局开始
}

function completeGuideStep() {
    guideDone = true;
    guideElapsedMs = 0;
    eventQueue.length = 0;
    renderGuide();
}

// 教学文案中的 {count}/{reward} 占位符在渲染时由 CONFIG 填充，避免数字写死
function tutorialStepText(step) {
    if (!step) return "";
    const raw = guideDone ? step.done : step.hint;
    const count = step.mode === "rockCombat"
        ? CONFIG.TUTORIAL_COMBAT_ROCK_COUNT
        : CONFIG.TUTORIAL_COMBAT_ENEMY_COUNT;
    return raw.replace("{count}", String(count))
              .replace("{reward}", String(CONFIG.KILL_REWARD));
}

// 仅显示当前步骤对应的手势示意图（null 表示隐藏图示区）
function showGuideGesture(mode) {
    guideGesture.hidden = !mode;
    if (!mode) return;
    for (const card of guideGesture.children) {
        card.hidden = card.dataset.mode !== mode;
    }
}

function renderGuide() {
    if (phase === "calibration") {
        guideTitle.textContent = CONFIG.TEXT_CALIB_TITLE;
        guideStepDom.textContent = "";
        showGuideGesture("move");   // 校准即平掌正对镜头，直接给平掌示意
        guideText.textContent = CONFIG.TEXT_CALIB_HINT;
    } else {
        guideTitle.textContent = CONFIG.TEXT_TUTORIAL_TITLE;
        guideStepDom.textContent = CONFIG.TEXT_TUTORIAL_STEP +
            (guideStep + 1) + "/" + CONFIG.TUTORIAL_STEPS.length;
        const step = CONFIG.TUTORIAL_STEPS[guideStep];
        showGuideGesture(step && ["move", "fire", "reload", "both"].includes(step.mode)
            ? step.mode : null);
        guideText.textContent = tutorialStepText(step);
    }
    guideStatus.textContent = guideStatusText;
}

// 正式游玩：大字 + 手势图标实时指引，随手状态切换
let lastPlayGuideMode = "";
function renderPlayGuide(hand) {
    let mode = "move";
    let text = CONFIG.PLAY_GUIDE_DEFAULT;
    if (hand.valid) {
        if (hand.isIndexUp && hand.isPinkyUp) {
            mode = "both";
            text = CONFIG.PLAY_GUIDE_BOTH;
        } else if (hand.isIndexUp) {
            mode = "fire";
            text = CONFIG.PLAY_GUIDE_FIRE;
        } else if (hand.isPinkyUp) {
            mode = "reload";
            text = CONFIG.PLAY_GUIDE_RELOAD;
        }
    }
    const symbol = "#gesture-" + mode;
    if (mode !== lastPlayGuideMode) {
        playGuideUse.setAttribute("href", symbol);
        lastPlayGuideMode = mode;
    }
    playGuideText.textContent = text;
}

function updateGuide(hand, dt) {
    guideElapsedMs += dt * 1000;

    if (phase === "calibration") {
        eventQueue.length = 0;   // 校准阶段不派发任何战斗事件
        if (!hand.valid) {
            guideStableFrames = 0;
            guideStatusText = CONFIG.TEXT_CALIB_WAIT;
        } else if (!hand.tiltOk || hand.score < CONFIG.HAND_SCORE_MIN) {
            guideStableFrames = 0;
            guideStatusText = CONFIG.TEXT_CALIB_TILT;
        } else {
            guideStableFrames++;
            guideStatusText = CONFIG.TEXT_CALIB_OK;
        }
        if (guideElapsedMs >= CONFIG.CALIB_TIMEOUT_MS &&
            guideStableFrames < CONFIG.CALIB_STABLE_FRAMES) {
            guideStatusText += "\n" + CONFIG.TEXT_CALIB_TIMEOUT;
        }
        renderGuide();
        if (guideStableFrames >= CONFIG.CALIB_STABLE_FRAMES) enterTutorial();
        return;
    }

    // ── 动作教学 ──────────────────────────────────────────────
    if (guideDone) {
        const done = CONFIG.TUTORIAL_STEPS[guideStep];
        guideStatusText = (done ? done.done : "") + " " + CONFIG.TEXT_TUTORIAL_DONE;
        renderGuide();
        if (guideElapsedMs >= CONFIG.TUTORIAL_STEP_DONE_MS) {
            guideStep++;
            guideDone = false;
            guideElapsedMs = 0;
            guideStableFrames = 0;
            guideHoldFrames = 0;
            guideMinX = 1;
            guideMaxX = 0;
            eventQueue.length = 0;
            if (guideStep >= CONFIG.TUTORIAL_STEPS.length) {
                finishGuide();
            } else {
                const next = CONFIG.TUTORIAL_STEPS[guideStep];
                // 两个模拟战斗步骤需要真实目标场景，先生成再继续显示引导面板
                if (next.mode === "enemyCombat" || next.mode === "rockCombat") startGuideCombat(next);
                else renderGuide();
            }
        }
        return;
    }

    const step = CONFIG.TUTORIAL_STEPS[guideStep];
    if (!step) { finishGuide(); return; }

    if (!hand.valid) {
        guideStatusText = CONFIG.TEXT_HAND_LOST;
        eventQueue.length = 0;
        renderGuide();
        return;
    }

    // 教学阶段由引导层独占事件，确保不会消耗弹药、也不会带进正式战斗
    const events = eventQueue.splice(0, eventQueue.length);
    const gotFire = events.some(evt => evt.type === "fire");
    const gotReload = events.some(evt => evt.type === "reload");

    switch (step.mode) {
        case "move":
            guideMinX = Math.min(guideMinX, hand.x);
            guideMaxX = Math.max(guideMaxX, hand.x);
            const moved = guideMaxX - guideMinX;
            guideStatusText = "移动幅度：" + Math.round(moved * 100) + "% / " +
                              Math.round(CONFIG.TUTORIAL_MOVE_DELTA * 100) + "%";
            if (moved >= CONFIG.TUTORIAL_MOVE_DELTA) completeGuideStep();
            break;
        case "fire":
            guideStatusText = gotFire ? "已检测到抬食指" : "请抬起食指";
            if (gotFire) completeGuideStep();
            break;
        case "reload":
            guideStatusText = gotReload ? "已检测到抬小指" : "请抬起小指";
            if (gotReload) completeGuideStep();
            break;
        case "both":
            const bothUp = hand.isIndexUp && hand.isPinkyUp;
            if (bothUp && !gotFire && !gotReload) guideHoldFrames++;
            else guideHoldFrames = 0;
            guideStatusText = (gotFire || gotReload)
                ? "互斥失效：请重新同时抬起两指"
                : (bothUp ? "保持双指抬起..." : "请同时抬起食指和小指");
            if (guideHoldFrames >= CONFIG.TUTORIAL_BOTH_HOLD_FRAMES) completeGuideStep();
            break;
        default:
            // 模拟战斗步骤由 updateCombatGuide 处理，不会走到这里
            break;
    }
    renderGuide();
}

// ── W7 模拟战斗教程：一字排开的目标 + 真实开火/收益/两发击碎 ─────
function combatStatusText() {
    if (!guideCombat) return "";
    const parts = [
        CONFIG.TEXT_TUTORIAL_KILL_PROGRESS + guideCombat.killed + "/" + guideCombat.target
    ];
    if (guideCombat.kind === "rock" && guideCombat.damaged > 0) {
        parts.push(CONFIG.TEXT_TUTORIAL_ROCK_DAMAGED + guideCombat.damaged);
    }
    parts.push(CONFIG.TEXT_TUTORIAL_NO_COST);
    return parts.join("   ");
}

function startGuideCombat(step) {
    const isRock = step.mode === "rockCombat";
    const count = isRock
        ? CONFIG.TUTORIAL_COMBAT_ROCK_COUNT
        : CONFIG.TUTORIAL_COMBAT_ENEMY_COUNT;
    guideCombat = { kind: isRock ? "rock" : "enemy", target: count, killed: 0, damaged: 0 };
    world = createTutorialWorld(guideCombat.kind, count, { W, H });
    // 教程不消耗弹药/金币、也不消耗配额，无需重置任何账本；正式战斗会在 finishGuide 时重建干净的新一局
    eventQueue.length = 0;
    guideStatusText = combatStatusText();
    renderGuide();
}

function updateCombatGuide(now, dt, sx, sy) {
    if (!guideCombat) return;
    // 教程为纯练习：不读取也不修改真实弹药/金币账本，不写存档。
    while (eventQueue.length > 0) {
        const evt = eventQueue.shift();
        if (now - evt.t > CONFIG.EVENT_TTL_MS) continue;
        // 抬食指只生成子弹用于击落演示，不调用 fire()，弹药与配额均不变
        if (evt.type === "fire") {
            spawnBullet(world, sx, sy - CONFIG.SHIP_HALF_H);
        }
        // 抬小指在模拟战斗中不触发装填：配额不消耗，无需装填
    }

    const events = updateWorld(world, dt, { W, H, shipX: sx, shipY: sy, now });
    for (const evt of events) {
        if (evt.type === "enemyKilled") {
            // 教程只记击落进度，不调用 addKill()，金币与本局收益均不变
            guideCombat.killed++;
        } else if (evt.type === "rockKilled") {
            guideCombat.killed++;
        } else if (evt.type === "rockDamaged") {
            guideCombat.damaged++;
        } else if (evt.type === "shipHit" || evt.type === "lose") {
            // 教学场景不扣生命、不结算，直接重置当前教学编队
            startGuideCombat(CONFIG.TUTORIAL_STEPS[guideStep]);
            guideStatusText = CONFIG.TEXT_TUTORIAL_COMBAT_RETRY + "\n" + combatStatusText();
            renderGuide();
            return;
        }
    }

    guideStatusText = combatStatusText();
    renderGuide();
    if (guideCombat.killed >= guideCombat.target) {
        guideDone = true;
        guideElapsedMs = 0;
        guideCombat = null;
        eventQueue.length = 0;
        renderGuide();
    }
}

function drawCombatGuide(sx, sy) {
    drawBackdrop();
    drawWorld(ctx, world);
    drawShip(sx, sy);
}

// ── 回合流转 ──────────────────────────────────────────────────────
function resetForNewRound() {
    gameState.shipX = 0.5;
    eventQueue.length = 0;
    resultAt = 0;
    resultInfo = null;
    pendingLoseReason = "";
}

function restartRound() {
    run = createRunState(run.wave);
    world = createWorld(run.wave, { W, H });
    resetForNewRound();
    overlay = "none";
    syncScreens();
}

function advanceWave() {
    run = createRunState(run.wave + 1);
    world = createWorld(run.wave, { W, H });
    resetForNewRound();
    overlay = "none";
    syncScreens();
}

function restartAfterDefeat() {
    resources.lives = CONFIG.PLAYER_HP;
    saveResources(resources);
    restartRound();
}

function handleBattleEvents(events) {
    for (const evt of events) {
        if (evt.type === "enemyKilled") {
            addKill(resources, run);
            saveResources(resources);
        } else if (evt.type === "shipHit") {
            const stillAlive = consumeLife(resources);
            saveResources(resources);
            if (stillAlive) restartRound();
            else {
                pendingLoseReason = "life";
                world.status = "lose";
            }
            return;
        } else if (evt.type === "lose") {
            pendingLoseReason = evt.reason || "lineBreach";
            world.status = "lose";
        }
    }
}

// W4/W5：胜负首次出现时一次性结算，并把快照写进 resultInfo 供面板与自动推进共用
function settleResult(now) {
    if (resultInfo) return;
    const ammoBefore = resources.ammo;
    if (world.status === "win") applyWin(resources, run);
    else applyLose(resources, run);
    saveResources(resources);
    resultInfo = {
        status: world.status,
        reason: pendingLoseReason || "lineBreach",
        wave: run.wave,
        kills: run.kills,
        coinsEarned: run.coinsEarned,
        ammoDelta: resources.ammo - ammoBefore,
        coins: resources.coins
    };
    resultAt = now;
    overlay = "result";
    renderResultPanel(now);
    syncScreens();
}

function renderResultPanel(now) {
    if (!resultInfo) return;
    const win = resultInfo.status === "win";
    resultTitle.textContent = win ? CONFIG.TEXT_WIN_TEMP : CONFIG.TEXT_LOSE_TEMP;

    const parts = [CONFIG.TEXT_WAVE + resultInfo.wave];
    if (!win) {
        parts.push(resultInfo.reason === "life"
            ? CONFIG.TEXT_RESULT_REASON_LIFE
            : CONFIG.TEXT_RESULT_REASON_LINE_BREACH);
    }
    const delta = resultInfo.ammoDelta;
    parts.push(CONFIG.TEXT_KILLS + resultInfo.kills);
    parts.push(CONFIG.TEXT_AMMO_DELTA + (delta >= 0 ? "+" : "") + delta);
    parts.push(CONFIG.TEXT_COINS_EARNED + resultInfo.coinsEarned);
    parts.push(CONFIG.TEXT_COINS_BALANCE + resultInfo.coins);
    resultBody.textContent = parts.join("   ");

    // “再来一局”：胜 = 进入下一波，负 = 重开本波（用户已确认沿用 W4 语义）
    resultAction.textContent = CONFIG.TEXT_PLAY_AGAIN;
    const remainMs = Math.max(0, CONFIG.RESULT_AUTO_RESTART_MS - (now - resultAt));
    resultCountdown.textContent = Math.ceil(remainMs / 1000) + CONFIG.TEXT_AUTO_HINT;
}

function finishResult() {
    if (!resultInfo || isFrozen()) return;
    if (resultInfo.status === "win") advanceWave();
    else restartAfterDefeat();
}

// ── 主循环 ────────────────────────────────────────────────────────
function gameLoop(now) {
    requestAnimationFrame(gameLoop);
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;
    if (document.hidden) return;

    // 主界面/商店只保留星空背景，不跑战斗、不消费手势
    if (screen !== "game") {
        drawBackdrop();
        return;
    }

    const frozen = isFrozen();          // 暂停时冻结世界，但仍继续绘制暂停画面
    const hand = getHandInput();        // 快照，不与手势层共享可变引用
    const guiding = phase !== "battle";

    // 引导阶段飞船同样跟随手掌，让玩家立刻看到手势反馈
    if (!frozen && hand.valid && (guiding || world.status === "playing")) {
        const k = 1 - Math.pow(1 - CONFIG.SHIP_SMOOTH, dt * 60);
        gameState.shipX += (hand.x - gameState.shipX) * k;
    }
    const halfW = CONFIG.SHIP_HALF_W;
    const sx = Math.max(halfW, Math.min(W - halfW, gameState.shipX * W));
    const sy = H * CONFIG.SHIP_Y_RATIO;

    if (guiding) {
        if (!frozen) {
            // 模拟战斗教程走真实战斗循环，其余教学步骤只做达成判定
            if (guideCombat) updateCombatGuide(now, dt, sx, sy);
            else updateGuide(hand, dt);
        }
        if (guideCombat) drawCombatGuide(sx, sy);
        else drawGuide(sx, sy);
        return;
    }

    if (!frozen) {
        // 装填冷却由时间戳派生：冷却结束只重置配额，全局弹药不变化
        updateReload(run, now);

        if (world.status === "playing") {
            while (eventQueue.length > 0) {
                const evt = eventQueue.shift();
                if (now - evt.t > CONFIG.EVENT_TTL_MS) continue;   // 丢弃过期事件，恢复后不连发
                if (evt.type === "fire" && canFire(resources, run) && fire(resources, run)) {
                    saveResources(resources);
                    spawnBullet(world, sx, sy - CONFIG.SHIP_HALF_H);
                }
                if (evt.type === "reload") beginReload(run, now);
            }
            const battleEvents = updateWorld(world, dt, { W, H, shipX: sx, shipY: sy, now });
            handleBattleEvents(battleEvents);
        } else {
            eventQueue.length = 0;
        }

        if (world.status !== "playing") {
            if (!resultInfo) settleResult(now);
            if (now - resultAt >= CONFIG.RESULT_AUTO_RESTART_MS) finishResult();
            else renderResultPanel(now);
        } else {
            resultAt = 0;
        }
    }

    renderPlayGuide(hand);
    draw(sx, sy);
}

function drawBackdrop() {
    ctx.clearRect(0, 0, W, H);
    // 主界面/商店用星云对称背景；进入对局后（含引导与战斗）用深空航道背景
    const bg = screen !== "game" ? textures.menuBg : textures.battleBg;
    if (bg) {
        ctx.drawImage(bg, 0, 0, W, H);   // 背景图按全屏画布自适应拉伸
        return;
    }
    // 图片缺失时回退为原纯色星空，不影响任何玩法
    ctx.fillStyle = CONFIG.COLOR_BG;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = CONFIG.STAR_COLOR;
    for (const s of stars) {
        ctx.globalAlpha = s.a;
        ctx.fillRect(s.x, s.y, s.r, s.r);
    }
    ctx.globalAlpha = 1;
}

// 飞船绘制由正式战斗与 W7 引导共用，避免两处画法不一致
function drawShip(sx, sy) {
    if (textures.ship) {
        const fw = CONFIG.SHIP_HALF_W * 2 * CONFIG.SHIP_IMG_SCALE;
        const fh = CONFIG.SHIP_HALF_H * 2 * CONFIG.SHIP_IMG_SCALE;
        ctx.drawImage(textures.ship, sx - fw / 2, sy - fh / 2, fw, fh);
    } else {
        // 贴图缺失时的原始三角形回退
        ctx.fillStyle = CONFIG.COLOR_SHIP;
        ctx.beginPath();
        ctx.moveTo(sx, sy - CONFIG.SHIP_HALF_H);
        ctx.lineTo(sx - CONFIG.SHIP_HALF_W, sy + CONFIG.SHIP_HALF_H);
        ctx.lineTo(sx + CONFIG.SHIP_HALF_W, sy + CONFIG.SHIP_HALF_H);
        ctx.closePath();
        ctx.fill();
    }
}

// 校准/教学阶段只画星空和飞船，不画编队与 HUD
function drawGuide(sx, sy) {
    drawBackdrop();
    drawShip(sx, sy);
}

function draw(sx, sy) {
    // 本循环独占画布，自行清屏，不再依赖手势模块的 clearRect
    drawBackdrop();
    drawWorld(ctx, world);
    drawShip(sx, sy);

    const hudX = Math.max(8, W - CONFIG.HUD_RIGHT_PAD);
    ctx.font = CONFIG.HUD_FONT;
    ctx.fillStyle = CONFIG.COLOR_TEXT;
    ctx.fillText(CONFIG.TEXT_AMMO + resources.ammo + "   " +
                 CONFIG.TEXT_COINS + resources.coins + "   " +
                 CONFIG.TEXT_HP + resources.lives, hudX, CONFIG.HUD_TOP);
    // 难度等级用名称（不显示波次数字），波次信息单独保留在 HUD 上
    ctx.fillText(CONFIG.TEXT_HUD_KILLS + run.kills + "   " +
                 CONFIG.TEXT_DIFFICULTY + difficultyLabel(run.wave) + "   " +
                 CONFIG.TEXT_WAVE + run.wave + "   " +
                 CONFIG.TEXT_QUOTA + run.quotaLeft + "/" + run.quota,
                 hudX, CONFIG.HUD_TOP + CONFIG.HUD_LINE_H);

    let warning = "";
    if (run.reloading) warning = CONFIG.TEXT_RELOADING;
    else if (resources.ammo <= 0) warning = CONFIG.TEXT_NO_AMMO;
    else if (run.quotaLeft <= 0) warning = CONFIG.TEXT_NEED_RELOAD;
    if (warning) {
        // 配额耗尽用大号警示字醒目提示【需要装填！】
        const needReload = warning === CONFIG.TEXT_NEED_RELOAD;
        ctx.font = needReload ? CONFIG.HUD_WARN_FONT : CONFIG.HUD_FONT;
        ctx.fillStyle = needReload ? CONFIG.COLOR_WARN : CONFIG.COLOR_TEXT;
        ctx.fillText(warning, hudX, CONFIG.HUD_TOP + CONFIG.HUD_LINE_H * 2);
        ctx.font = CONFIG.HUD_FONT;
    }
    // 暂停状态改由 DOM 弹窗承担，画布不再绘制“已暂停”文字
}

// 初始化：显示主界面（此时不加载模型、不打开摄像头）
refreshMainMenu();
syncScreens();
// 仅预加载贴图（含两张背景图），不涉及模型与摄像头；加载完成后重绘首帧背景
textureLoadPromise = loadTextures().then(() => {
    if (!loopStarted) drawBackdrop();
});
