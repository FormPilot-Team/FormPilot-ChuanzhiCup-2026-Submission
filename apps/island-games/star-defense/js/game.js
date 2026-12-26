import { CONFIG } from "./config.js";
import { waveConfig } from "./state.js";

// 贴图缓存：加载失败保持 null，绘制时回退为矩形/三角形/纯色星空，不影响识别与战斗逻辑
export const textures = {
    ship: null, enemy: null, menuBg: null, battleBg: null,
    rock: null, rockHit: null, bullet: null, explosion: null
};

export function loadTextures() {
    const load = (key, src) => new Promise((resolve) => {
        if (typeof Image === "undefined") { resolve(); return; }
        const img = new Image();
        img.onload = () => { textures[key] = img; resolve(); };
        img.onerror = () => { textures[key] = null; resolve(); };
        img.src = src;
    });
    return Promise.all([
        load("ship", CONFIG.SHIP_IMAGE),
        load("enemy", CONFIG.ENEMY_IMAGE),
        load("menuBg", CONFIG.MENU_BG_IMAGE),
        load("battleBg", CONFIG.BATTLE_BG_IMAGE),
        load("rock", CONFIG.ROCK_IMAGE),
        load("rockHit", CONFIG.ROCK_HIT_IMAGE),
        load("bullet", CONFIG.BULLET_IMAGE),
        load("explosion", CONFIG.EXPLOSION_IMAGE)
    ]);
}

// 战斗层：只处理编队、子弹、碰撞和绘制；不碰 DOM、摄像头、localStorage。
function clampInt(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, Math.floor(n)));
}

export function getBattleBounds(bounds) {
    const W = Math.max(320, Number(bounds && bounds.W) || 1280);
    const H = Math.max(480, Number(bounds && bounds.H) || 720);
    const maxEntityW = Math.max(CONFIG.ENEMY_W, CONFIG.ROCK_W);
    const rightBound = Math.max(
        CONFIG.BATTLE_LEFT_GAP + maxEntityW,
        W - CONFIG.BATTLE_RIGHT_PAD
    );
    const previewRight = CONFIG.PREVIEW_W + CONFIG.BATTLE_LEFT_GAP;
    // 窗口很窄时无法完全避开预览区，此时优先保证编队仍在屏幕内
    const leftBound = Math.min(previewRight, Math.max(
        CONFIG.BATTLE_LEFT_GAP,
        rightBound - maxEntityW
    ));
    return {
        W,
        H,
        leftBound,
        rightBound,
        defenseY: H,
        shipX: bounds && Number.isFinite(bounds.shipX) ? bounds.shipX : W * 0.5,
        shipY: bounds && Number.isFinite(bounds.shipY) ? bounds.shipY : H * CONFIG.SHIP_Y_RATIO,
        now: bounds && Number.isFinite(bounds.now) ? bounds.now : 0
    };
}

function buildEntities(wave, view) {
    const cfg = waveConfig(wave);
    const gridW = Math.max(CONFIG.ENEMY_W, CONFIG.ROCK_W);
    const gridH = Math.max(CONFIG.ENEMY_H, CONFIG.ROCK_H);
    const availableW = Math.max(gridW, view.rightBound - view.leftBound);
    const availableH = Math.max(gridH, view.defenseY - CONFIG.FORMATION_TOP);
    const cellW = gridW + CONFIG.BATTLE_CELL_GAP_X;
    const cellH = gridH + CONFIG.BATTLE_CELL_GAP_Y;

    const maxCols = Math.max(1, Math.floor((availableW + CONFIG.BATTLE_CELL_GAP_X) / cellW));
    const maxRows = Math.max(1, Math.floor((availableH + CONFIG.BATTLE_CELL_GAP_Y) / cellH));
    const cols = clampInt(cfg.cols, 1, maxCols);
    const rows = clampInt(cfg.rows, 1, maxRows);
    const total = cols * rows;
    const ratio = Math.min(
        CONFIG.ROCK_RATIO_MAX,
        CONFIG.ROCK_RATIO_START + (clampInt(wave, 1, Number.MAX_SAFE_INTEGER) - 1) * CONFIG.ROCK_RATIO_STEP
    );
    // 陨石数量直接向下取整，不四舍五入；小数部分不足 1 时该波允许没有陨石
    let rockCount = Math.floor(total * ratio);
    if (rockCount >= total) rockCount = total - 1;

    const rockSet = new Set();
    for (let i = 0; i < rockCount; i++) {
        let index = Math.floor((i + 1) * total / (rockCount + 1));
        if (index >= total) index = total - 1;
        rockSet.add(index);
    }
    let guard = 0;
    while (rockSet.size < rockCount && guard++ < total) {
        rockSet.add(guard % total);
    }

    const usedW = cols * gridW + (cols - 1) * CONFIG.BATTLE_CELL_GAP_X;
    const startX = view.leftBound + Math.max(0, (availableW - usedW) / 2);
    const startY = CONFIG.FORMATION_TOP;

    const entities = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const index = r * cols + c;
            const isRock = rockSet.has(index);
            const w = isRock ? CONFIG.ROCK_W : CONFIG.ENEMY_W;
            const h = isRock ? CONFIG.ROCK_H : CONFIG.ENEMY_H;
            entities.push({
                kind: isRock ? "rock" : "enemy",
                x: startX + c * cellW + (gridW - w) / 2,
                y: startY + r * cellH + (gridH - h) / 2,
                w: w,
                h: h,
                hp: isRock ? CONFIG.ROCK_HP : CONFIG.ENEMY_HP
            });
        }
    }
    return { entities, rows, cols, rockCount, startX, startY };
}

export function createWorld(wave, bounds) {
    const world = {
        wave: clampInt(wave, 1, Number.MAX_SAFE_INTEGER),
        status: "playing",
        direction: 1,
        entities: [],
        bullets: [],
        flashes: [],
        layout: null
    };
    startWave(world, world.wave, bounds);
    return world;
}

export function startWave(world, wave, bounds) {
    if (!world) return;
    const view = getBattleBounds(bounds);
    world.wave = clampInt(wave, 1, Number.MAX_SAFE_INTEGER);
    world.status = "playing";
    world.direction = 1;
    world.entities = [];
    world.bullets = [];
    world.flashes = [];
    world.layout = buildEntities(world.wave, view);
    world.entities = world.layout.entities;
    return world.layout;
}

// W7 模拟战斗教程：一字排开的敌机/陨石，复用正式战斗的运动、碰撞与绘制。
// overrideCfg 降低速度与下沉距离，便于观察“触边调头并下沉一行”的运动规律。
export function createTutorialWorld(kind, count, bounds) {
    const view = getBattleBounds(bounds);
    const isRock = kind === "rock";
    const w = isRock ? CONFIG.ROCK_W : CONFIG.ENEMY_W;
    const h = isRock ? CONFIG.ROCK_H : CONFIG.ENEMY_H;
    const n = clampInt(count, 1, 12);
    const gap = CONFIG.TUTORIAL_COMBAT_GAP;
    const usedW = n * w + (n - 1) * gap;
    const startX = Math.max(view.leftBound, (view.leftBound + view.rightBound - usedW) / 2);
    const startY = Math.max(
        CONFIG.FORMATION_TOP,
        Math.min(view.H * CONFIG.TUTORIAL_COMBAT_Y_RATIO, view.defenseY - h - 80)
    );
    const entities = [];
    for (let i = 0; i < n; i++) {
        entities.push({
            kind: isRock ? "rock" : "enemy",
            x: startX + i * (w + gap),
            y: startY,
            w: w,
            h: h,
            hp: isRock ? CONFIG.ROCK_HP : CONFIG.ENEMY_HP
        });
    }
    return {
        wave: 1,
        status: "playing",
        direction: 1,
        entities,
        bullets: [],
        flashes: [],
        layout: { entities, rows: 1, cols: n, rockCount: isRock ? n : 0, startX, startY },
        overrideCfg: {
            speed: CONFIG.TUTORIAL_COMBAT_SPEED,
            drop: CONFIG.TUTORIAL_COMBAT_DROP
        }
    };
}

// 窗口尺寸变化后只做边界纠正，不重建整波，避免玩家正在打的进度丢失
export function reflowWorld(world, bounds) {
    if (!world) return;
    const view = getBattleBounds(bounds);
    for (const e of world.entities) {
        e.x = Math.max(view.leftBound, Math.min(view.rightBound - e.w, e.x));
        e.y = Math.min(view.defenseY - e.h, e.y);
    }
}

export function spawnBullet(world, x, y) {
    if (!world || world.status !== "playing") return null;
    const bullet = {
        x: x,
        y: y,
        w: CONFIG.BULLET_W,
        h: CONFIG.BULLET_H
    };
    world.bullets.push(bullet);
    return bullet;
}

function bbox(entities) {
    if (!entities || entities.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const e of entities) {
        minX = Math.min(minX, e.x);
        minY = Math.min(minY, e.y);
        maxX = Math.max(maxX, e.x + e.w);
        maxY = Math.max(maxY, e.y + e.h);
    }
    return { minX, minY, maxX, maxY };
}

function overlaps(a, b) {
    return a.left < b.x + b.w &&
           a.right > b.x &&
           a.top < b.y + b.h &&
           a.bottom > b.y;
}

// 椭圆/圆形碰撞：取矩形内离中心最近的点，归一化到椭圆方程内即命中。
// 圆形是 rx=ry 的特例；同时避免扁形状的 AABB 角点产生“打空气也算中”的误判。
function overlapsEllipse(rect, e) {
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    const rx = e.w / 2;
    const ry = e.h / 2;
    if (rx <= 0 || ry <= 0) return false;
    const nx = Math.max(rect.left, Math.min(cx, rect.right));
    const ny = Math.max(rect.top, Math.min(cy, rect.bottom));
    const dx = (nx - cx) / rx;
    const dy = (ny - cy) / ry;
    return dx * dx + dy * dy <= 1;
}

function addFlash(world, entity, now) {
    world.flashes.push({
        x: entity.x,
        y: entity.y,
        w: entity.w,
        h: entity.h,
        kind: entity.kind,
        until: now + CONFIG.HIT_FLASH_MS
    });
}

export function updateWorld(world, dt, bounds) {
    const events = [];
    if (!world || world.status !== "playing") return events;

    const view = getBattleBounds(bounds);
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.05);
    const cfg = world.overrideCfg || waveConfig(world.wave);
    const prevY = new Map(world.entities.map(e => [e, e.y]));

    // 1. 敌机与陨石作为同一编队，共用同一速度与方向
    const dx = cfg.speed * step * world.direction;
    for (const e of world.entities) e.x += dx;

    let box = bbox(world.entities);
    if (box && world.direction > 0 && box.maxX > view.rightBound) {
        const shift = view.rightBound - box.maxX;
        for (const e of world.entities) e.x += shift;
        world.direction = -1;
        for (const e of world.entities) e.y += cfg.drop;
        events.push({ type: "turn", direction: world.direction });
    } else if (box && world.direction < 0 && box.minX < view.leftBound) {
        const shift = view.leftBound - box.minX;
        for (const e of world.entities) e.x += shift;
        world.direction = 1;
        for (const e of world.entities) e.y += cfg.drop;
        events.push({ type: "turn", direction: world.direction });
    }

    // 2. 子弹上移
    for (let i = world.bullets.length - 1; i >= 0; i--) {
        const b = world.bullets[i];
        b.y -= CONFIG.BULLET_SPEED * step;
        if (b.y + b.h < 0) world.bullets.splice(i, 1);
    }

    // 3. 子弹碰撞：world.entities 只保存存活实体；击毁立即移除，不留空位碰撞体
    //    敌机 1 发击毁；陨石 2 发击毁且无金币
    for (let bi = world.bullets.length - 1; bi >= 0; bi--) {
        const b = world.bullets[bi];
        const bulletRect = {
            left: b.x - b.w / 2,
            right: b.x + b.w / 2,
            top: b.y,
            bottom: b.y + b.h
        };
        let consumed = false;
        for (let ei = world.entities.length - 1; ei >= 0; ei--) {
            const e = world.entities[ei];
            const hit = e.kind === "rock"
                ? overlapsEllipse(bulletRect, e)
                : overlaps(bulletRect, e);
            if (!hit) continue;
            world.bullets.splice(bi, 1);
            consumed = true;
            addFlash(world, e, view.now);
            if (e.kind === "rock") {
                e.hp -= 1;
                if (e.hp <= 0) {
                    world.entities.splice(ei, 1);
                    events.push({ type: "rockKilled" });
                } else {
                    events.push({ type: "rockDamaged" });
                }
            } else {
                world.entities.splice(ei, 1);
                events.push({ type: "enemyKilled" });
            }
            break;
        }
        if (consumed) continue;
    }

    world.flashes = world.flashes.filter(f => f.until > view.now);

    // 4. 飞船碰撞：只派发事件，由 main.js 扣生命并重开当前局
    const shipRect = {
        left: view.shipX - CONFIG.SHIP_HALF_W,
        right: view.shipX + CONFIG.SHIP_HALF_W,
        top: view.shipY - CONFIG.SHIP_HALF_H,
        bottom: view.shipY + CONFIG.SHIP_HALF_H
    };
    for (let i = 0; i < world.entities.length; i++) {
        const e = world.entities[i];
        // 扫掠检测：编队一次下沉可能跨过飞船，不能只看当前帧矩形
        const py = prevY.has(e) ? prevY.get(e) : e.y;
        const swept = {
            x: e.x,
            y: Math.min(py, e.y),
            w: e.w,
            h: Math.max(py + e.h, e.y + e.h) - Math.min(py, e.y)
        };
        if (!overlaps(shipRect, swept)) continue;
        events.push({ type: "shipHit", kind: e.kind });
        return events;
    }

    // 5. 清空胜利
    if (world.entities.length === 0) {
        world.status = "win";
        events.push({ type: "win" });
        return events;
    }

    // 6. 突破防线失败
    box = bbox(world.entities);
    if (box && box.maxY >= view.defenseY) {
        world.status = "lose";
        events.push({ type: "lose", reason: "lineBreach" });
    }
    return events;
}

export function drawWorld(ctx, world) {
    if (!ctx || !world) return;

    for (const e of world.entities) {
        if (e.kind === "rock") {
            // 陨石用原创双态贴图：完整 / 受损（第一发命中后），回退棕色圆形
            const rockTex = e.hp < CONFIG.ROCK_HP ? textures.rockHit : textures.rock;
            if (rockTex) {
                ctx.drawImage(rockTex, e.x, e.y, e.w, e.h);
            } else {
                ctx.fillStyle = e.hp < CONFIG.ROCK_HP ? CONFIG.COLOR_ROCK_HIT : CONFIG.COLOR_ROCK;
                ctx.beginPath();
                ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (textures.enemy) {
            // 敌机用抠背景素材，按实体框等比绘制
            ctx.drawImage(textures.enemy, e.x, e.y, e.w, e.h);
        } else {
            ctx.fillStyle = CONFIG.COLOR_ENEMY;
            ctx.fillRect(e.x, e.y, e.w, e.h);
        }
    }

    if (textures.bullet) {
        for (const b of world.bullets) {
            ctx.drawImage(textures.bullet, b.x - b.w / 2, b.y, b.w, b.h);
        }
    } else {
        ctx.fillStyle = CONFIG.COLOR_BULLET;
        for (const b of world.bullets) {
            ctx.fillRect(b.x - b.w / 2, b.y, b.w, b.h);
        }
    }

    if (textures.explosion) {
        // 命中/爆裂用原创星芒特效，以实体中心为正方形居中绘制
        for (const f of world.flashes) {
            const size = Math.max(f.w, f.h) * CONFIG.EXPLOSION_SCALE;
            ctx.drawImage(textures.explosion, f.x + f.w / 2 - size / 2, f.y + f.h / 2 - size / 2, size, size);
        }
    } else {
        ctx.strokeStyle = CONFIG.COLOR_HIT;
        ctx.lineWidth = 2;
        for (const f of world.flashes) {
            if (f.kind === "rock") {
                ctx.beginPath();
                ctx.ellipse(f.x + f.w / 2, f.y + f.h / 2, f.w / 2 + 2, f.h / 2 + 2, 0, 0, Math.PI * 2);
                ctx.stroke();
            } else {
                ctx.strokeRect(f.x - 2, f.y - 2, f.w + 4, f.h + 4);
            }
        }
        ctx.lineWidth = 1;
    }
}
