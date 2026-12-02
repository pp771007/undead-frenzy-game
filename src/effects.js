// 會自己消失的特效：基礎類別與刀光、掃擊、爆炸、陣亡淡出
import { CONFIG } from './config.js';
import { gameState } from './state.js';
import { TEXT_OUTLINE } from './canvas-text.js';
import { getSprite } from './sprites.js';

export class TimedEffect {
    constructor(pos, duration) {
        this.initBase(pos, duration);
    }

    initBase(pos, duration) {
        this.pos = pos ? { ...pos } : { x: 0, y: 0 };
        this.duration = duration || 0.1;
        this.life = this.duration;
        this.isAlive = true;
        return this;
    }

    update(deltaTime) {
        this.life -= deltaTime;
        if (this.life <= 0) { this.isAlive = false; }
    }
    draw(ctx) { }
}

// 主角的範圍揮砍（戰士的大劍、德魯伊化身後的熊掌）：一道弧光從內往外掃
// 選卡的當下，被這張卡強化的東西身上亮一下：腳下一圈光往外擴、頭上往上飄三個箭頭（流派的顏色）。
// 由近到遠依序亮（delay），一群兵看起來像一道波傳過去；沒被強化的兵沒有反應，玩家看得出這張卡落在誰身上
// 主角只有一個、又常被自己的兵圍住：落在主角身上的放大 BOOST_HERO_SCALE 倍
export const BOOST_TIME = 1.2, BOOST_RIPPLE_SPEED = 700, BOOST_CHEVRONS = 3, BOOST_MAX_UNITS = 60, BOOST_HERO_SCALE = 1.8;
export class BoostEffect extends TimedEffect {
    constructor(target, color, delay) {
        super(target.pos, BOOST_TIME + delay);
        this.target = target; this.color = color; this.delay = delay;
    }
    draw(ctx) {
        const t = this.duration - this.life - this.delay;
        if (t < 0) return;
        const s = this.target, k = Math.min(1, t / BOOST_TIME);
        const r = (s.radius || 12) * (s === gameState.player ? BOOST_HERO_SCALE : 1);
        const x = s.pos.x, y = s.pos.y;
        ctx.save();
        // 身上一團光：前半段亮起、後半段退掉
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
        glow.addColorStop(0, this.color); glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55 * Math.sin(k * Math.PI);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        const ring = r * (0.8 + 1.6 * (1 - (1 - k) ** 3)), feet = y + r * 0.7;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 3.5 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(x, feet, ring, ring * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const w = r * 0.6, h = w * 0.65;
        for (let i = 0; i < BOOST_CHEVRONS; i++) {
            const c = k * 1.5 - i * 0.25;
            if (c <= 0 || c >= 1) continue;
            const cy = y - r * 0.4 - c * r * 2.4;
            ctx.globalAlpha = Math.sin(c * Math.PI);
            ctx.beginPath(); ctx.moveTo(x - w, cy + h); ctx.lineTo(x, cy); ctx.lineTo(x + w, cy + h);
            ctx.strokeStyle = TEXT_OUTLINE; ctx.lineWidth = 6; ctx.stroke();
            ctx.strokeStyle = this.color; ctx.lineWidth = 3; ctx.stroke();
        }
        ctx.restore();
    }
}

export class SweepEffect extends TimedEffect {
    constructor() { super(null, 0.18); }
    init(pos, angle, halfArc, range, rage) {
        this.initBase(pos, 0.18);
        this.angle = angle; this.halfArc = halfArc; this.range = range; this.rage = rage;
        return this;
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - k) * 0.85;
        ctx.strokeStyle = this.rage ? '#FF9100' : '#ECEFF1';
        ctx.lineWidth = 6 * (1 - k) + 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(this.pos.x, this.pos.y, this.range * (0.75 + 0.25 * k), this.angle - this.halfArc, this.angle + this.halfArc);
        ctx.stroke();
        ctx.restore();
    }
}

export class SlashEffect extends TimedEffect {
    constructor(attackerPos, targetPos) {
        super(null, 0);
        this.init(attackerPos, targetPos);
    }

    init(attackerPos, targetPos, arcRadius = CONFIG.visuals.slashEffectArcRadius) {
        this.arcRadius = arcRadius;
        const midX = (attackerPos.x + targetPos.x) / 2;
        const midY = (attackerPos.y + targetPos.y) / 2;
        super.initBase({ x: midX, y: midY }, CONFIG.visuals.slashEffectDuration);

        this.startPos = { ...attackerPos };
        this.targetPos = { ...targetPos };

        const dx = this.targetPos.x - this.startPos.x;
        const dy = this.targetPos.y - this.startPos.y;
        this.angle = Math.atan2(dy, dx);

        this.arcCenterX = this.targetPos.x - Math.cos(this.angle) * (arcRadius * 0.4);
        this.arcCenterY = this.targetPos.y - Math.sin(this.angle) * (arcRadius * 0.4);
        return this;
    }


    draw(ctx) {
        if (!this.isAlive) return;
        const alpha = Math.max(0, this.life / this.duration);
        const arcAngle = CONFIG.visuals.slashEffectArcAngle;
        const startAngle = this.angle - arcAngle / 2;
        const endAngle = this.angle + arcAngle / 2;
        let rgbaColor = CONFIG.visuals.slashEffectColor;
        try {
            const colorParts = rgbaColor.match(/\d+(\.\d+)?/g);
            if (colorParts && colorParts.length >= 3) {
                rgbaColor = `rgba(${colorParts[0]}, ${colorParts[1]}, ${colorParts[2]}, ${alpha.toFixed(2)})`;
            } else { rgbaColor = `rgba(255, 255, 255, ${alpha.toFixed(2)})`; }
        } catch (e) { rgbaColor = `rgba(255, 255, 255, ${alpha.toFixed(2)})`; }

        ctx.strokeStyle = rgbaColor;
        ctx.lineWidth = CONFIG.visuals.slashEffectWidth;
        ctx.beginPath();
        ctx.arc(this.arcCenterX, this.arcCenterY, this.arcRadius, startAngle, endAngle);
        ctx.stroke();
    }
}

export class ExplosionEffect extends TimedEffect {
    constructor(pos, radius) {
        super(null, 0);
        this.init(pos, radius);
    }

    init(pos, radius) {
        super.initBase(pos, CONFIG.visuals.explosionEffectDuration);
        this.maxRadius = radius || 10;
        return this;
    }


    draw(ctx) {
        if (!this.isAlive) return;
        const progress = 1 - (this.life / this.duration);
        const currentRadius = this.maxRadius * progress;
        const alpha = 1 - progress;

        let rgbaColor = CONFIG.visuals.explosionEffectColor;
        try {
            const colorParts = rgbaColor.match(/\d+(\.\d+)?/g);
            if (colorParts && colorParts.length >= 3) {
                rgbaColor = `rgba(${colorParts[0]}, ${colorParts[1]}, ${colorParts[2]}, ${alpha.toFixed(2)})`;
            } else { rgbaColor = `rgba(255, 165, 0, ${alpha.toFixed(2)})`; }
        } catch (e) { rgbaColor = `rgba(255, 165, 0, ${alpha.toFixed(2)})`; }

        ctx.strokeStyle = rgbaColor;
        ctx.lineWidth = 3 + 4 * (1 - progress);
        ctx.beginPath();
        ctx.arc(this.pos.x, this.pos.y, currentRadius, 0, Math.PI * 2);
        ctx.stroke();
    }
}


export class DeathFadeEffect extends TimedEffect {
    constructor(obj) {
        super(obj.pos, CONFIG.visuals.deathFadeDuration);
        this.image = obj.image ? getSprite(obj.image, obj.imageWidth, obj.imageHeight, obj.tint, obj.tintStrength || 0.45) : null;
        this.w = obj.imageWidth * (obj.drawScale || 1);
        this.h = obj.imageHeight * (obj.drawScale || 1);
        this.facing = obj.facingDirection;
    }
    draw(ctx) {
        if (!this.isAlive || !this.image) return;
        const p = 1 - this.life / this.duration;
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.translate(this.pos.x, this.pos.y + p * 6);
        ctx.scale(this.facing * (1 + p * 0.2), 1 - p * 0.6);
        ctx.drawImage(this.image, -this.w / 2, -this.h / 2, this.w, this.h);
        ctx.restore();
    }
}
