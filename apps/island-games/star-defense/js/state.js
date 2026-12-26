import { CONFIG } from "./config.js";

// 资源与单局状态账本：纯数据层，不触碰 DOM、手势、画布或外部资源路径。
// SAVE_VERSION 升到 3：丢弃调试期的旧存档，使交付态 INITIAL_AMMO=100 生效。
const SAVE_VERSION = 3;

function getStorage() {
    try { return typeof localStorage === "undefined" ? null : localStorage; }
    catch (e) { return null; }
}

function defaults() {
    return {
        v: SAVE_VERSION,
        ammo: CONFIG.INITIAL_AMMO,
        coins: 0,
        bestWave: 0,
        lives: CONFIG.PLAYER_HP
    };
}

function normalizeSave(data) {
    if (!data || data.v !== SAVE_VERSION) return null;
    if (!Number.isFinite(data.ammo) ||
        !Number.isFinite(data.coins) ||
        !Number.isFinite(data.bestWave)) return null;
    return {
        v: SAVE_VERSION,
        ammo: Math.max(0, Math.floor(data.ammo)),
        coins: Math.max(0, Math.floor(data.coins)),
        bestWave: Math.max(0, Math.floor(data.bestWave)),
        lives: Math.max(0, Math.floor(
            Number.isFinite(data.lives) ? data.lives : CONFIG.PLAYER_HP
        ))
    };
}

export function loadResources() {
    let resources = defaults();
    const storage = getStorage();
    if (storage) {
        try {
            const raw = storage.getItem(CONFIG.SAVE_KEY);
            if (raw) resources = normalizeSave(JSON.parse(raw)) || defaults();
        } catch (e) {
            resources = defaults();
        }
    }
    saveResources(resources);
    return resources;
}

export function saveResources(resources) {
    const storage = getStorage();
    if (!storage || !resources) return;
    try {
        storage.setItem(CONFIG.SAVE_KEY, JSON.stringify({
            v: SAVE_VERSION,
            ammo: Math.max(0, Math.floor(resources.ammo)),
            coins: Math.max(0, Math.floor(resources.coins)),
            bestWave: Math.max(0, Math.floor(resources.bestWave)),
            lives: Math.max(0, Math.floor(
                Number.isFinite(resources.lives) ? resources.lives : CONFIG.PLAYER_HP
            ))
        }));
    } catch (e) {
        // 隐私模式 / 存储配额不足：本局继续运行，不中断游戏
    }
}

function safeWave(wave) {
    const n = Number(wave);
    return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

export function waveConfig(wave) {
    const table = CONFIG.WAVE_TABLE;
    if (!Array.isArray(table) || table.length === 0) {
        return {
            rows: 8, cols: 10, quota: CONFIG.MAX_AMMO,
            speed: 70, drop: 24
        };
    }
    const index = Math.min(safeWave(wave), table.length) - 1;
    return table[index];
}

// 难度等级用名称表示，不把当前波次数字当作难度显示（W5 界面口径）
export function difficultyLabel(wave) {
    const levels = CONFIG.DIFFICULTY_LEVELS;
    if (!Array.isArray(levels) || levels.length === 0) return "";
    const w = safeWave(wave);
    return levels[Math.min(w - 1, levels.length - 1)];
}

export function createRunState(wave = 1) {
    const w = safeWave(wave);
    const quota = waveConfig(w).quota;
    return {
        wave: w,
        quota: quota,
        quotaLeft: quota,
        reloading: false,
        reloadEndsAt: 0,
        kills: 0,
        coinsEarned: 0            // W5：本局累计获得金币，供结算面板展示
    };
}

export function canFire(resources, run) {
    return !!resources && !!run &&
        !run.reloading && run.quotaLeft > 0 && resources.ammo > 0;
}

export function fire(resources, run) {
    if (!canFire(resources, run)) return false;
    resources.ammo -= 1;
    run.quotaLeft -= 1;
    return true;
}

export function beginReload(run, now) {
    if (!run || run.reloading) return false;
    run.reloading = true;
    run.reloadEndsAt = now + CONFIG.RELOAD_TIME;
    return true;
}

export function updateReload(run, now) {
    if (!run || !run.reloading || now < run.reloadEndsAt) return false;
    run.reloading = false;
    run.reloadEndsAt = 0;
    run.quotaLeft = run.quota;   // 装填只重置配额，不凭空增加全局弹药
    return true;
}

export function extendReload(run, deltaMs) {
    if (run && run.reloading && Number.isFinite(deltaMs)) {
        run.reloadEndsAt += deltaMs;
    }
}

export function addKill(resources, run) {
    if (!resources) return;
    resources.coins += CONFIG.KILL_REWARD;
    if (run) {
        run.kills += 1;
        if (Number.isFinite(run.coinsEarned)) run.coinsEarned += CONFIG.KILL_REWARD;
    }
}

// 返回 true 表示仍可继续；返回 false 表示生命已耗尽
export function consumeLife(resources) {
    if (!resources || !Number.isFinite(resources.lives) || resources.lives <= 0) return false;
    resources.lives -= 1;
    return resources.lives > 0;
}

export function applyWin(resources, run) {
    if (!resources) return;
    resources.ammo += CONFIG.WIN_BONUS;
    if (run) resources.bestWave = Math.max(resources.bestWave, safeWave(run.wave));
}

export function applyLose(resources, run) {
    if (!resources || !run || safeWave(run.wave) < CONFIG.PENALTY_FROM_WAVE) return;
    resources.ammo = Math.max(0, resources.ammo - CONFIG.LOSE_PENALTY);
}

export function buyAmmo(resources) {
    if (!resources || resources.coins < CONFIG.PACK_COST) return false;
    resources.coins -= CONFIG.PACK_COST;
    resources.ammo += CONFIG.PACK_AMMO;
    return true;
}
