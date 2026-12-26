// 全局配置：所有可调参数集中于此。本文件无副作用，只导出 CONFIG。
export const CONFIG = {
    // ── 模型与运行模式 ────────────────────────────────────────────
    // 统一本地加载：task / vision bundle / wasm 三项全部取自本地 assets/，不使用 CDN。
    // 三项为大文件，本地复用、不进 Git：从本机复制到 assets/ 下即可本地运行（见 README §5、THIRD_PARTY.md）。
    // 如将来确需改走 CDN，可置 false（仅 task 走 TASK_CDN_PATH），但国内可达性不作保证。
    // 切换规则固定：只改这一项，不改动任何加载代码
    USE_LOCAL_TASK: true,
    TASK_LOCAL_PATH: "./assets/hand_landmarker.task",   // 相对页面；本地复用、不进 Git
    // CDN 备用来源（当前不启用；仅作来源备查，不保证加载有效）
    TASK_CDN_PATH: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
    VISION_VERSION: "0.10.14",
    // 运行库固定本地（本地复用、不进 Git）：
    //   bundle 由 handinput.js 动态 import，路径基准是 js/ 模块目录 → ../assets/
    //   wasm 由 MediaPipe 内部 fetch，路径基准是页面 → ./assets/
    VISION_BUNDLE_URL: "../assets/vision_bundle.mjs",
    VISION_WASM_URL: "./assets/wasm",
    // 运行库 CDN 原地址仅备查（调试态严禁启用）：
    //   https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs
    //   https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm

    // ── 摄像头与预览窗口 ──────────────────────────────────────────
    CAM_WIDTH: 1280,              // ideal；不支持时自动降级
    CAM_HEIGHT: 720,
    PREVIEW_W: 480,
    PREVIEW_H: 270,
    PREVIEW_OPACITY: 0.92,        // 原 0.25 叠在黑底上是画面发暗的主因；仍可独立调节
    PREVIEW_BRIGHTNESS: 1.9,     // 恢复并加强原 canvas 版 brightness(1.8)
    PREVIEW_CONTRAST: 1.3,       // 恢复并加强原 canvas 版 contrast(1.25)
    PREVIEW_SATURATE: 1.05,
    PREVIEW_BORDER: "#e8c47a",
    NUM_HANDS: 1,                 // 单手，避免 landmarks[0] 归属跳变
    MIRROR_X: true,               // 镜像映射开关
    HAND_SCORE_MIN: 0.5,          // 置信度下限，低于此值按追踪丢失处理

    // ── 手势判定 ──────────────────────────────────────────────────
    // 定义不变：手掌整体左右平移 → 飞船 X；抬食指 = 开火；抬小指 = 装填；同时抬起不触发
    FINGER_THRESHOLD: 0.08,       // 参考掌长下的 tip/pip 高度差阈值（原式保留）
    PALM_REF_LEN: 0.20,           // 参考掌长，用于把阈值按手掌尺度归一化
    FINGER_MIN_DELTA: 0.015,      // 噪声地板
    FINGER_FALL_FACTOR: 0.6,      // 迟滞落下系数
    RISE_DEBOUNCE_FRAMES: 3,      // 连续帧防抖
    RECOVER_SILENCE_FRAMES: 12,   // 追踪丢失恢复后的静默窗口（只同步基线，不派事件）
    LOST_FRAMES_BEFORE_RESET: 2,  // 连续丢失几帧才判定为彻底丢失
    MOVE_DELAY_MS: 120,           // 同类手势事件最小间隔，防抖动连发
    PALM_TILT_MAX: 0.35,          // 掌倾角上限，超出时禁用离散事件
    EVENT_TTL_MS: 150,            // 过期事件丢弃（暂停恢复后不补发）
    EVENT_QUEUE_MAX: 8,
    LOG_INTERVAL_MS: 100,         // 日志刷新节流

    // ── 游戏与画面 ────────────────────────────────────────────────
    SHIP_SMOOTH: 0.12,
    SHIP_Y_RATIO: 0.82,
    // 飞船实体按素材比例 5:4 调整，并放大到与编队实体接近的视觉尺寸
    SHIP_HALF_W: 26,
    SHIP_HALF_H: 21,
    SHIP_IMAGE: "./assets/ship.png",     // 抠背景后的飞船素材（60×48, 5:4）
    SHIP_IMG_SCALE: 1.0,                 // 放大后不再额外缩小，完整填满实体框
    ENEMY_IMAGE: "./assets/enemy.png",   // 抠背景后的敌机素材（56×40，主体 41×40 居中）
    MENU_BG_IMAGE: "./assets/menu_bg.png",     // 主界面背景：手绘星图奇幻深空，左右镜像对称（1280×720）
    BATTLE_BG_IMAGE: "./assets/battle_bg.png", // 战斗界面背景：手绘星图深空，中央暗区（1280×720）
    ROCK_IMAGE: "./assets/rock.png",           // 陨石完整态手绘贴图（1:1）
    ROCK_HIT_IMAGE: "./assets/rock_hit.png",   // 陨石受损态手绘贴图（1:1）
    BULLET_IMAGE: "./assets/bullet.png",       // 激光子弹手绘贴图（竖长）
    EXPLOSION_IMAGE: "./assets/explosion.png", // 命中/爆裂星芒手绘特效（1:1）
    EXPLOSION_SCALE: 2.0,                      // 爆裂特效相对实体框的放大倍数
    BULLET_SPEED: 720,            // px/s；原 12px/帧 @60fps，数值等价
    BULLET_W: 6,
    BULLET_H: 14,
    RELOAD_TIME: 1200,
    MAX_AMMO: 6,                  // 配额满格基准；W1 后不再表示全局弹匣容量
    HUD_RIGHT_PAD: 420,           // HUD 增加本局击杀/难度等级后加宽，避免第二行溢出
    HUD_TOP: 40,
    HUD_LINE_H: 30,
    HUD_FONT: "18px 'Microsoft YaHei','PingFang SC',sans-serif",
    HUD_WARN_FONT: "bold 22px 'Microsoft YaHei','PingFang SC',sans-serif", // 【需要装填！】醒目提示字体
    STAR_COUNT: 90,
    STAR_COLOR: "#c9d8f0",
    COLOR_ACCENT: "#e8c47a",      // 暖金强调色：与深蓝星图手绘 UI 统一
    COLOR_BG: "#070f1e",
    COLOR_SHIP: "#e8f4ff",
    COLOR_BULLET: "#ffdd44",
    COLOR_TEXT: "#f4ead6",
    COLOR_WARN: "#ff9f8a",
    // ── 深蓝暖金星图手绘风 UI 主题（CSS 变量由 main.js 注入）───────
    UI_PANEL_BG: "rgba(10,20,38,0.92)",
    UI_PANEL_BORDER: "rgba(232,196,122,0.62)",
    UI_BTN_TOP: "#f6dc9c",
    UI_BTN_BOTTOM: "#d4a652",
    UI_BTN_TEXT: "#162238",
    UI_TEXT_SOFT: "#c2d0e2",
    UI_FONT: "'Microsoft YaHei','PingFang SC','Segoe UI',sans-serif",
    UI_FONT_TITLE: "'STKaiti','KaiTi','Songti SC','Microsoft YaHei',serif",
    UI_CARD_RADIUS: 16,
    UI_BTN_RADIUS: 10,
    UI_SHADOW: "0 18px 48px rgba(0,0,0,0.55)",
    UI_INNER_GLOW: "inset 0 1px 0 rgba(255,240,205,0.20)",
    // 手势图示例文（操作说明页与教学面板共用）
    GESTURE_LABEL_MOVE: "平掌左右移动",
    GESTURE_LABEL_FIRE: "抬食指开火",
    GESTURE_LABEL_RELOAD: "抬小指装填",
    GESTURE_LABEL_BOTH: "双指同抬不触发",
    // 正式游玩大字 + 图标实时指引（随手势状态切换）
    PLAY_GUIDE_DEFAULT: "平移手掌控飞船 · 抬食指开火 · 抬小指装填",
    PLAY_GUIDE_FIRE: "开火！",
    PLAY_GUIDE_RELOAD: "装填中…",
    PLAY_GUIDE_BOTH: "双指同抬：不开火也不装填",
    TEXT_AMMO: "弹药：",
    TEXT_COINS: "金币：",
    TEXT_WAVE: "波次：",
    TEXT_QUOTA: "配额：",
    TEXT_HP: "生命：",
    TEXT_HUD_KILLS: "本局击杀：",
    TEXT_DIFFICULTY: "难度：",
    TEXT_RELOADING: "装填中...",
    TEXT_NEED_RELOAD: "需要装填！",
    TEXT_NO_AMMO: "弹药耗尽！",
    TEXT_WIN_TEMP: "本波清空！",
    TEXT_LOSE_TEMP: "游戏结束",
    TEXT_PAUSE: "暂停",
    TEXT_RESUME: "继续",
    TEXT_PAUSED: "已暂停",        // 暂停弹窗标题（画布上的暂停文字已移除）
    TEXT_RECALIBRATE: "重新校准",  // A4 暂停弹窗重校准入口：回到校准 → 教学 → 正式战斗
    // ── W4/W5 结算面板（文案/配色/尺寸集中管理）──────────────────
    TEXT_RESULT_REASON_LIFE: "生命耗尽",
    TEXT_RESULT_REASON_LINE_BREACH: "敌方突破防线",
    TEXT_KILLS: "击落：",
    TEXT_AMMO_DELTA: "弹药变化：",
    TEXT_COINS_BALANCE: "金币余额：",
    TEXT_COINS_EARNED: "获得金币：",
    TEXT_PLAY_AGAIN: "再来一局",  // 胜=下一波，负=重开本波（沿用 W4 语义）
    TEXT_BACK_HOME: "返回主界面",
    TEXT_AUTO_HINT: "秒后自动继续",
    RESULT_PANEL_MIN_W: 360,
    RESULT_PANEL_PAD: "24px 30px",
    RESULT_PANEL_BG: "rgba(10,20,38,0.92)",
    RESULT_PANEL_BORDER: "rgba(232,196,122,0.72)",
    RESULT_TITLE_COLOR: "#f4d38a",
    RESULT_BODY_COLOR: "#f4ead6",
    RESULT_COUNTDOWN_COLOR: "#b8c8dd",
    RESULT_BTN_W: 160,
    RESULT_BTN_H: 40,
    PAUSE_BTN_TOP: 150,           // 暂停按钮置于右上 HUD 下方，避开预览与文字
    PAUSE_BTN_RIGHT: 12,
    PAUSE_BTN_W: 88,
    PAUSE_BTN_H: 40,
    HOME_BTN_GAP: 6,              // 对局内“返回主界面”按钮与暂停按钮的纵向间距

    // ── W5 界面系统：主界面 / 商店 / 暂停弹窗 ─────────────────────
    MENU_TITLE: "指尖星防",
    MENU_SUBTITLE: "体感射击 · 抬食指开火，抬小指装填",
    TEXT_START_GAME: "开始游戏",
    TEXT_OPEN_SHOP: "补充弹药",
    TEXT_EXIT_GAME: "退出游戏",
    TEXT_EXIT_HINT: "浏览器未自动关闭，你可以直接关闭此标签页。",
    TEXT_SHOP_TITLE: "补充弹药",
    TEXT_BUY_AMMO: "购买弹药",
    TEXT_COINS_UNIT: "金币",
    // 难度等级用名称表示，不把当前波次数字当作难度显示
    DIFFICULTY_LEVELS: ["简单", "普通", "困难", "噩梦", "地狱"],
    UI_BTN_W: 180,
    UI_BTN_H: 46,

    // ── W7 入场引导：操作说明 / 权限预检 / 手部校准 / 动作教学 ─────
    // 主界面“操作说明”面板
    TEXT_OPEN_HELP: "操作说明",
    TEXT_HELP_TITLE: "操作说明",
    HELP_LINES: [
        "1. 开始游戏后先检查摄像头权限，请把摄像头对着自己。",
        "2. 手部校准：张开手掌正对镜头，保持约 1 秒直到提示校准完成。",
        "3. 平移：手掌整体左右移动，飞船会跟着左右移动。",
        "4. 开火：抬起食指；装填：抬起小指。",
        "5. 食指和小指同时抬起时，不触发开火也不触发装填。",
        "6. 对局内可暂停或返回主界面；主界面可补充弹药。"
    ],
    HELP_PANEL_MIN_W: 560,
    HELP_PANEL_PAD: "24px 32px",
    HELP_BODY_COLOR: "#e9dfca",

    // 权限预检（主动检查，区别于 getUserMedia 失败后的兜底报错）
    TEXT_PERMISSION_CHECK: "正在检查摄像头权限...",
    TEXT_PERMISSION_DENIED: "摄像头权限被拒绝。请在浏览器地址栏把本站摄像头权限改为允许，然后点重试。",

    // 手部校准
    TEXT_CALIB_TITLE: "手部校准",
    TEXT_CALIB_HINT: "请把手掌正对摄像头，保持不动，直到下方提示校准完成。",
    TEXT_CALIB_WAIT: "未检测到手掌，请把手放进画面并保持光线充足。",
    TEXT_CALIB_TILT: "手掌过于倾斜，请放平后再试。",
    TEXT_CALIB_OK: "手掌稳定，校准完成！",
    TEXT_CALIB_TIMEOUT: "校准时间较长：请确认手掌在画面内且光线充足。",
    CALIB_STABLE_FRAMES: 30,      // 连续稳定帧数（约 0.5 秒 @60fps）
    CALIB_TIMEOUT_MS: 15000,      // 超时只提示，不强制跳过，避免识别慢的设备被卡住

    // 核心动作教学
    TEXT_TUTORIAL_TITLE: "核心动作教学",
    TEXT_TUTORIAL_STEP: "步骤 ",
    TEXT_TUTORIAL_DONE: "已完成！",
    TEXT_HAND_LOST: "手掌暂时丢失，恢复后继续，不扣弹药。",
    TUTORIAL_STEPS: [
        { mode: "move", hint: "左右平移手掌，让飞船跟着你移动", done: "平移已掌握" },
        { mode: "fire", hint: "抬起食指开火（此步骤不会消耗弹药）", done: "开火已掌握" },
        { mode: "reload", hint: "抬起小指装填配额", done: "装填已掌握" },
        { mode: "both", hint: "同时抬起食指和小指：不会开火也不会装填", done: "互斥已掌握" },
        { mode: "enemyCombat",
          hint: "模拟战斗：击落 {count} 架一字排开的敌机。敌机作为编队整体左右横移，碰到边界会调头并下沉一行；正式战斗中每击落一架可得 {reward} 金币（教程不计入）。",
          done: "敌机击落达标" },
        { mode: "rockCombat",
          hint: "模拟战斗：击碎 {count} 个一字排开的陨石。陨石需要两发子弹才能击碎（第一发只会打暗它），而且没有金币奖励。",
          done: "陨石击碎达标" }
    ],
    TUTORIAL_MOVE_DELTA: 0.18,         // 归一化手掌 x 位移阈值
    TUTORIAL_BOTH_HOLD_FRAMES: 12,     // 双指互斥保持帧数
    TUTORIAL_STEP_DONE_MS: 900,        // 每步达成后的停留时长
    // 两个模拟战斗教程：目标一字排开，横移速度低于正式战斗，便于观察运动规律
    TUTORIAL_COMBAT_ENEMY_COUNT: 6,
    TUTORIAL_COMBAT_ROCK_COUNT: 3,
    TUTORIAL_COMBAT_GAP: 30,           // 同一排目标之间的间距
    TUTORIAL_COMBAT_Y_RATIO: 0.32,     // 目标行高度（屏幕高度比例）
    TUTORIAL_COMBAT_SPEED: 30,         // 教学编队横移速度 px/s，慢于正式战斗
    TUTORIAL_COMBAT_DROP: 12,          // 教学编队触边后的下沉距离
    TEXT_TUTORIAL_COMBAT_RETRY: "被撞到了，教学场景已重置（不扣生命）",
    TEXT_TUTORIAL_KILL_PROGRESS: "击落：",
    TEXT_TUTORIAL_ROCK_DAMAGED: "已打暗：",
    TEXT_TUTORIAL_NO_COST: "教程练习：不消耗弹药，不计金币",
    TEXT_GUIDE_HOME: "返回主界面",
    GUIDE_PANEL_MIN_W: 460,
    GUIDE_PANEL_PAD: "22px 30px",
    GUIDE_TEXT_COLOR: "#f4ead6",
    GUIDE_STATUS_COLOR: "#f4d38a",

    // ── 资源、存档与配额经济（W1 启用，W2 增加生命）───────────────
    SAVE_KEY: "zhijianxingfang.save.v1",
    INITIAL_AMMO: 100,            // 全局弹药池（交付态口径 100）
    KILL_REWARD: 5,               // 击毁敌机获得金币；陨石不奖励
    WIN_BONUS: 10,
    LOSE_PENALTY: 5,
    PENALTY_FROM_WAVE: 4,         // 从第 4 波起失败才扣弹药
    PACK_COST: 20,                // W5 主界面商店已启用
    PACK_AMMO: 10,
    PLAYER_HP: 3,

    // ── W2 战斗：矩形外观与动态编队边界 ──────────────────────────
    ENEMY_W: 56,
    ENEMY_H: 40,
    // 陨石：改为圆形，直径 40（高度与敌机一致，保持 8 行编队与飞船安全间距）
    ROCK_W: 40,
    ROCK_H: 40,
    ENEMY_HP: 1,
    ROCK_HP: 2,
    COLOR_ENEMY: "#4ade80",       // 敌机：绿色矩形
    COLOR_ROCK: "#8b5a2b",        // 陨石：棕色圆形，第一次命中后变暗
    COLOR_ROCK_HIT: "#5a3a1c",    // 陨石第一次命中后的变暗色
    COLOR_HIT: "#fff2a8",
    HIT_FLASH_MS: 120,
    RESULT_AUTO_RESTART_MS: 2000, // W4 结算面板停留时长；到时自动进入下一波/重开本波

    FORMATION_TOP: 60,
    BATTLE_LEFT_GAP: 24,          // 编队左边界 = 摄像头预览右边界 + 该间距
    BATTLE_RIGHT_PAD: 64,         // 编队运动右边界再左移 16px，仍保留 10 列与当前间距
    BATTLE_CELL_GAP_X: 13,        // 横向间距微调 +1，1280 宽仍可容纳 10 列
    BATTLE_CELL_GAP_Y: 20,        // 纵向间距微调 +2，仍留足飞船初始安全区
    ROCK_RATIO_START: 0.03,       // 第1波陨石占编队 3%
    ROCK_RATIO_STEP: 0.01,        // 每波 +1%
    ROCK_RATIO_MAX: 0.08,         // 到 8% 后不再增加

    // rows/cols 目标为 10 列 × 8 行，实际数量受窗口可用区域限制；quota/speed/drop 由对应阶段消费
    WAVE_TABLE: [
        { rows: 8, cols: 10, quota: 6, speed: 70, drop: 24 },
        { rows: 8, cols: 10, quota: 5, speed: 80, drop: 26 },
        { rows: 8, cols: 10, quota: 4, speed: 90, drop: 28 },
        { rows: 8, cols: 10, quota: 3, speed: 100, drop: 30 },
        { rows: 8, cols: 10, quota: 2, speed: 110, drop: 32 },
        { rows: 8, cols: 10, quota: 1, speed: 120, drop: 34 }
    ]
};
