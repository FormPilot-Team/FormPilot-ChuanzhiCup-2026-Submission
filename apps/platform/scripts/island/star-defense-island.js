// 指尖星防 on the island: played from two metres away with one hand, on any window from a laptop page to a television.
// The game's rules, art and gestures stay. This file sets the size of things, how long a round is, and what is written.
import { CONFIG } from "./config.js";

const MIRROR_W = 420;          // the camera picture and everything written share one column on the left
const TAUGHT_KEY = "zhijianxingfang.taught.v1";

Object.assign(CONFIG, {
    // Recognition of this site; nothing is fetched from the internet.
    VISION_BUNDLE_URL: "/island/hands/vision.mjs",
    VISION_WASM_URL: "/wasm",
    TASK_LOCAL_PATH: "/island/hands/hand.task",

    PREVIEW_W: MIRROR_W,
    PREVIEW_H: 236,
    PREVIEW_OPACITY: 1,
    PREVIEW_BRIGHTNESS: 1.08,
    PREVIEW_CONTRAST: 1.02,

    // The screen is always 720 units high, so these are about 1.5 times as large on a 1080 screen.
    SHIP_HALF_W: 36,
    SHIP_HALF_H: 29,
    ENEMY_W: 64,
    ENEMY_H: 46,
    ROCK_W: 48,
    ROCK_H: 48,
    BULLET_W: 14,
    BULLET_H: 32,
    FORMATION_TOP: 40,
    // Every shot is one lifted finger: 32 to 40 targets are one to two minutes, 80 would be tiring.
    WAVE_TABLE: CONFIG.WAVE_TABLE.map((wave, index) => ({
        ...wave, cols: 8, rows: index < 2 ? 4 : 5, speed: 50 + index * 8, drop: 20 + index * 2
    })),
    ROCK_RATIO_START: 0.07,
    ROCK_RATIO_MAX: 0.14,
    // Nobody walks to the mouse to shop in the middle of a round: only the six shots before a reload are counted.
    INITIAL_AMMO: 9999,
    RESULT_AUTO_RESTART_MS: Infinity,

    UI_BTN_W: 190,
    UI_BTN_H: 52,
    HELP_PANEL_MIN_W: 860,
    GUIDE_PANEL_MIN_W: MIRROR_W,
    GUIDE_PANEL_PAD: "18px 22px",
    GUIDE_STATUS_COLOR: "#ffe2a0",
    RESULT_PANEL_MIN_W: 620,
    RESULT_PANEL_PAD: "30px 44px 34px",
    RESULT_BTN_W: 260,
    RESULT_BTN_H: 60,

    MENU_SUBTITLE: "手掌移动飞船，抬食指开火，抬小指装填",
    TEXT_EXIT_GAME: "返回地图",
    TEXT_RECALIBRATE: "再学一遍动作",
    TEXT_BACK_HOME: "回到开头",
    TEXT_GUIDE_HOME: "回到开头",
    TEXT_LOSE_TEMP: "这一波没守住",
    TEXT_CALIB_HINT: "张开手掌，正对摄像头，停一秒。",
    TEXT_CALIB_WAIT: "还没看到手掌",
    TEXT_CALIB_TILT: "手掌再放平一点",
    TEXT_CALIB_OK: "看到了，别动…",
    TEXT_CALIB_TIMEOUT: "让手掌完整地留在画面里，光线亮一点更容易看到。",
    TEXT_TUTORIAL_TITLE: "先练一遍",
    TEXT_HAND_LOST: "手不见了，放回画面里就继续",
    TEXT_TUTORIAL_NO_COST: "练习不计分",
    TEXT_TUTORIAL_COMBAT_RETRY: "被撞到了，再来一次",
    HELP_LINES: [
        "站好，把一只手举到胸前，让摄像头看见。",
        "手掌左右移动，飞船跟着走。",
        "抬一下食指打一发，六发打完，抬一下小指装填。",
        "陨石要打两发。别让编队压到飞船。",
        "打完一波，抬起食指就能继续。"
    ],
    PLAY_GUIDE_DEFAULT: "手掌移动飞船，抬食指开火",
    PLAY_GUIDE_BOTH: "两根手指一起抬，不会开火"
});
const hints = {
    move: "左右移动手掌，飞船跟着你走",
    fire: "抬起食指，开火",
    reload: "抬起小指，装填",
    both: "两根手指一起抬，什么都不会发生",
    enemyCombat: "试一试：打下 {count} 架敌机。它们碰到边会下沉一行。",
    rockCombat: "再打碎 {count} 个陨石，每个要两发。"
};
CONFIG.TUTORIAL_STEPS = CONFIG.TUTORIAL_STEPS.map(step => ({ ...step, hint: hints[step.mode] }));

/** One design size for every window: 720 units high and at least 1280 wide; a phone held upright gets 720 wide. */
export function fit(canvas) {
    const upright = innerHeight > innerWidth;
    const scale = upright ? innerWidth / 720 : Math.min(innerHeight / 720, innerWidth / 1280);
    const W = innerWidth / scale;
    const H = innerHeight / scale;
    CONFIG.BATTLE_LEFT_GAP = 24;
    CONFIG.PREVIEW_W = upright ? 0 : MIRROR_W;
    CONFIG.FORMATION_TOP = upright ? 300 : 40;
    Object.assign(document.body.style, { zoom: scale, width: W + "px", height: H + "px" });
    document.body.classList.toggle("upright", upright);
    const dots = scale * Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dots);
    canvas.height = Math.round(H * dots);
    canvas.getContext("2d").setTransform(dots, 0, 0, dots, 0, 0);
    return { W, H };
}

/** The painted sky fills any window without being stretched. */
export function sky(ctx, image, W, H) {
    const scale = Math.max(W / image.width, H / image.height);
    const w = image.width * scale, h = image.height * scale;
    ctx.drawImage(image, (W - w) / 2, (H - h) / 2, w, h);
}

/** The middle of the camera picture is the middle of the sky; the comfortable middle 70 % of the picture is enough. */
export function shipAt(hand, W) {
    const left = CONFIG.PREVIEW_W + CONFIG.BATTLE_LEFT_GAP + CONFIG.SHIP_HALF_W;
    const right = W - CONFIG.SHIP_HALF_W - 12;
    return left + (right - left) * Math.max(0, Math.min(1, 0.5 + (hand - 0.5) / 0.7));
}

export function taught(value) {
    try {
        if (value === undefined) return localStorage.getItem(TAUGHT_KEY) === "1";
        if (value) localStorage.setItem(TAUGHT_KEY, "1");
        else localStorage.removeItem(TAUGHT_KEY);
    } catch (e) { /* 存不下就每次都教 */ }
    return !!value;
}

/** In a family relay the page itself says who is next. */
export function inRelay() {
    try { return new URLSearchParams(parent.location.search).has("relay"); }
    catch (e) { return false; }
}

export function pointsOf(run, status) {
    return run.kills * 10 + (run.rocks || 0) * 20 + (status === "win" ? 100 : 0);
}
export const accuracyOf = run => run.shots ? Math.min(1, (run.hits || 0) / run.shots) : 0;

const FONT = "'Microsoft YaHei','PingFang SC',sans-serif";
export function drawHud(ctx, { left, wave, level, run, lives }) {
    const upright = CONFIG.PREVIEW_W === 0;
    const x = upright ? 330 : 24;
    const y = upright ? 14 : 258;
    const w = upright ? 366 : MIRROR_W - 24;
    ctx.save();
    ctx.fillStyle = "rgba(10,20,38,0.72)";
    ctx.strokeStyle = "rgba(232,196,122,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 236, 18);
    ctx.fill();
    ctx.stroke();
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#c2d0e2";
    ctx.font = "24px " + FONT;
    ctx.fillText("第 " + wave + " 波 · " + level, x + 24, y + 36);
    ctx.fillText("还剩", x + 24, y + 96);
    ctx.fillStyle = "#fff3d4";
    ctx.font = "800 60px " + FONT;
    ctx.fillText(String(left), x + 88, y + 92);
    for (let i = 0; i < CONFIG.PLAYER_HP; i++) {
        ctx.fillStyle = i < lives ? "#ff9f8a" : "rgba(255,255,255,0.16)";
        ctx.font = "34px " + FONT;
        ctx.fillText("♥", x + w - 134 + i * 38, y + 94);
    }
    const loaded = run.reloading ? 0 : run.quotaLeft;
    const step = Math.min(56, (w - 48) / run.quota);
    for (let i = 0; i < run.quota; i++) {
        ctx.fillStyle = i < loaded ? "#8ee9ff" : "rgba(255,255,255,0.14)";
        ctx.beginPath();
        ctx.roundRect(x + 24 + i * step, y + 146, step - 12, 26, 9);
        ctx.fill();
    }
    ctx.fillStyle = loaded ? "#c2d0e2" : "#ffb29f";
    ctx.font = (loaded ? "24px " : "800 26px ") + FONT;
    ctx.fillText(run.reloading ? "装填中…" : loaded ? "还有 " + loaded + " 发" : "抬起小指，装填", x + 24, y + 206);
    ctx.restore();
}
