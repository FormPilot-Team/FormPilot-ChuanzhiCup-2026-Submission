// 目标物实体：云朵 / 星星 / 乌云 / 风铃 / 气泡 + 粒子特效
import { RENDER, HOLD_MS } from './config.js';

const { W, H } = RENDER;

function drawSprite(ctx, img, x, y, w, h, rot = 0, alpha = 1) {
  if (!img) return;
  const ar = img.naturalHeight / img.naturalWidth || 1;
  const dh = h != null ? h : w * ar;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(img, -w / 2, -dh / 2, w, dh);
  ctx.restore();
}

let _id = 0;

class Entity {
  constructor(type) {
    this.id = _id++;
    this.type = type;
    this.alive = true;
    this.age = 0;
    this.bornAt = performance.now();
  }
  update(dt) { this.age += dt; }
  // 与某点的距离是否在命中半径内
  hitBy(px, py, extra = 0) {
    return Math.hypot(px - this.x, py - this.y) <= this.hitRadius + extra;
  }
}

// 蓝色云朵：飘过屏幕，手腕触碰即收集
export class Cloud extends Entity {
  constructor(opts) {
    super('cloud');
    this.size = opts.size || H * 0.2;
    this.hitRadius = this.size * 0.42;
    this.x = opts.x;
    this.y = opts.y;
    this.vx = opts.vx;
    this.vy = opts.vy || 0;
    this.bobPhase = Math.random() * Math.PI * 2;
    this.scale = 0;
  }
  update(dt) {
    super.update(dt);
    this.x += this.vx * dt;
    this.y += this.vy * dt + Math.sin(this.age * 1.6 + this.bobPhase) * 6 * dt;
    this.scale = Math.min(1, this.scale + dt * 3);
    if (this.x < -this.size || this.x > W + this.size) this.alive = false;
  }
  draw(ctx, img) {
    drawSprite(ctx, img, this.x, this.y, this.size * this.scale);
  }
}

// 气泡：更小更快的彩蛋收集物
export class Bubble extends Entity {
  constructor(opts) {
    super('bubble');
    this.size = opts.size || H * 0.11;
    this.hitRadius = this.size * 0.45;
    this.x = opts.x;
    this.y = opts.y;
    this.vx = opts.vx;
    this.vy = opts.vy || 0;
    this.scale = 0;
  }
  update(dt) {
    super.update(dt);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.scale = Math.min(1, this.scale + dt * 3.5);
    if (this.x < -this.size || this.x > W + this.size || this.y < -this.size || this.y > H + this.size) this.alive = false;
  }
  draw(ctx, img) {
    drawSprite(ctx, img, this.x, this.y, this.size * this.scale, null, 0, 0.92);
  }
}

// 黄色星星：在固定区域出现，需保持指定动作点亮
export class Star extends Entity {
  constructor(opts) {
    super('star');
    this.size = opts.size || H * 0.22;
    this.hitRadius = this.size * 0.45;
    this.x = opts.x;
    this.y = opts.y;
    this.action = opts.action;     // 需要的动作键
    this.prompt = opts.prompt;     // 提示文案
    this.progress = 0;             // 0~1
    this.holdMs = HOLD_MS;
    this.lit = false;
    this.scale = 0;
    this.fade = 1;
    this.lifetime = opts.lifetime || 9; // 秒，超时消失
  }
  // active：本帧动作是否满足；返回是否刚刚完成
  tick(dt, active) {
    this.age += dt;
    this.scale = Math.min(1, this.scale + dt * 3);
    if (this.lit) {
      this.fade -= dt * 1.6;
      if (this.fade <= 0) this.alive = false;
      return false;
    }
    if (active) {
      this.progress += (dt * 1000) / this.holdMs;
    } else {
      this.progress = Math.max(0, this.progress - (dt * 1000) / this.holdMs * 0.6);
    }
    if (this.progress >= 1) {
      this.progress = 1;
      this.lit = true;
      return true;
    }
    if (this.age > this.lifetime) this.alive = false;
    return false;
  }
  draw(ctx, img) {
    const pulse = this.lit ? 1.15 : 1 + Math.sin(this.age * 4) * 0.04;
    const s = this.size * this.scale * pulse;
    // 进度环
    ctx.save();
    ctx.translate(this.x, this.y);
    const r = this.size * 0.6;
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffd866';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.progress);
    ctx.stroke();
    ctx.restore();
    const alpha = this.lit ? this.fade : (this.progress < 1 ? 0.75 + this.progress * 0.25 : 1);
    drawSprite(ctx, img, this.x, this.y, s, null, 0, alpha);
  }
}

// 灰色乌云：危险物，碰到身体扣分
export class DarkCloud extends Entity {
  constructor(opts) {
    super('dark');
    this.size = opts.size || H * 0.24;
    this.hitRadius = this.size * 0.4;
    this.x = opts.x;
    this.y = opts.y;
    this.vx = opts.vx;
    this.vy = opts.vy || 0;
    this.scale = 0;
    this.flash = 0; // 命中后的闪烁
  }
  update(dt) {
    super.update(dt);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.scale = Math.min(1, this.scale + dt * 2.5);
    if (this.flash > 0) this.flash -= dt * 3;
    const off = this.size * 1.2;
    if (this.x < -off || this.x > W + off || this.y < -off || this.y > H + off) this.alive = false;
  }
  draw(ctx, img) {
    const shake = this.flash > 0 ? Math.sin(this.age * 40) * 6 * this.flash : 0;
    drawSprite(ctx, img, this.x + shake, this.y, this.size * this.scale, null, 0, 0.95);
  }
}

// 绿色风铃：从顶部垂下，需稳定缓慢收集
export class WindChime extends Entity {
  constructor(opts) {
    super('chime');
    this.size = opts.size || H * 0.34;
    this.hitRadius = this.size * 0.22;
    this.x = opts.x;
    this.topY = opts.topY != null ? opts.topY : -this.size * 0.4;
    this.y = this.topY;
    this.targetY = opts.targetY || H * 0.42;
    this.swayPhase = Math.random() * Math.PI * 2;
    this.scale = 0;
    this.fade = 1;
    this.collected = false;
    this.lifetime = opts.lifetime || 11;
  }
  update(dt) {
    super.update(dt);
    this.scale = Math.min(1, this.scale + dt * 2);
    // 缓慢下降到目标高度后悬停轻摆
    if (this.y < this.targetY) this.y += (this.targetY - this.y) * Math.min(1, dt * 1.2);
    this.swayX = Math.sin(this.age * 1.1 + this.swayPhase) * this.size * 0.06;
    if (this.collected) {
      this.fade -= dt * 1.8;
      if (this.fade <= 0) this.alive = false;
    } else if (this.age > this.lifetime) {
      this.fade -= dt * 1.2;
      if (this.fade <= 0) this.alive = false;
    }
  }
  // 命中点用铃身中心（顶部偏下）
  get hitX() { return this.x + (this.swayX || 0); }
  get hitY() { return this.y + this.size * 0.18; }
  hitBy(px, py, extra = 0) {
    return Math.hypot(px - this.hitX, py - this.hitY) <= this.hitRadius + extra;
  }
  draw(ctx, img) {
    const rot = Math.sin(this.age * 1.1 + this.swayPhase) * 0.06;
    drawSprite(ctx, img, this.x + (this.swayX || 0), this.y, this.size * this.scale, null, rot, this.fade);
  }
}

// 粒子特效（收集时的小光点）
export class Particle {
  constructor(x, y, color) {
    this.x = x; this.y = y;
    const a = Math.random() * Math.PI * 2;
    const sp = 60 + Math.random() * 160;
    this.vx = Math.cos(a) * sp;
    this.vy = Math.sin(a) * sp - 40;
    this.life = 0.6 + Math.random() * 0.4;
    this.age = 0;
    this.color = color;
    this.size = 4 + Math.random() * 6;
    this.alive = true;
  }
  update(dt) {
    this.age += dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += 200 * dt;
    if (this.age >= this.life) this.alive = false;
  }
  draw(ctx) {
    const t = 1 - this.age / this.life;
    ctx.save();
    ctx.globalAlpha = Math.max(0, t);
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * t, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// 浮动得分文字
export class FloatText {
  constructor(x, y, text, color = '#fff') {
    this.x = x; this.y = y; this.text = text; this.color = color;
    this.age = 0; this.life = 1.1; this.alive = true;
  }
  update(dt) {
    this.age += dt;
    this.y -= 50 * dt;
    if (this.age >= this.life) this.alive = false;
  }
  draw(ctx) {
    const t = 1 - this.age / this.life;
    ctx.save();
    ctx.globalAlpha = Math.max(0, t);
    ctx.fillStyle = this.color;
    ctx.font = '700 34px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(60,50,90,0.55)';
    ctx.strokeText(this.text, this.x, this.y);
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}
