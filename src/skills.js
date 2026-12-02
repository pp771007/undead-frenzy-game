// 技能特效與大招：斬首、靈魂衝擊、死光、眼魔爆擊、彈射、冥火、新星、黑洞、落雷；延遲命中
import { CONFIG } from './config.js';
import { gameState } from './state.js';
import { distanceSq, normalizeVector } from './util.js';
import { inView } from './view.js';
import { monsterGrid } from './spatial.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { ensureMusicPlaying } from './app.js';
import { FRENZY_SPARK_COLOR, FRENZY_SPARK_SUMMONS } from './render.js';
import { flashUltChip, updateUI } from './hud.js';
import { BossMonster } from './bosses.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped } from './projectiles.js';
import { detonateBonePiles } from './corpse.js';
import { wailingNova } from './necro-skills.js';
import { classDef } from './classes.js';
import { BLACK_HOLE_DELAY, BLACK_HOLE_PULL, BLACK_HOLE_REACH, BLESSINGS, EYE_RAY_HALF_WIDTH, EYE_RAY_LENGTH, RES_AFTERSHOCK_DELAY, RES_AFTERSHOCK_SHARE, SOUL_SHOCK_RADIUS, WAILING_NOVA_SHARE, bl, blessVal, hasUlt, rareLv } from './blessings.js';
import { classMeta, getNovaCooldown, getNovaDamage, metaVal, novaRadius, stats } from './meta.js';
import { TimedEffect } from './effects.js';
import { TEXT_OUTLINE, addShake } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

const NOVA_EFFECT_COLORS = { fill: '156, 39, 176', stroke: '225, 190, 231' };
// 爆裂魔眼：眼魔的彈炸開時，爆炸點「睜開」一隻金色的眼睛（杏仁形眼眶＋直立瞳孔），外面一圈震波擴到爆炸範圍再淡掉。
// 不填滿圓盤、不畫放射紋：好幾個疊在一起時會變成一片片柳丁切片
const EYE_BLAST_COLORS = { fill: '255, 179, 0', stroke: '255, 236, 179' };
// 眼睛只閃一下（EYE_BLAST_EYE_TIME 內睜開又淡掉）、比爆炸範圍小很多：打得激烈時一秒好幾十發，眼睛大或停久會蓋住整群怪
const EYE_BLAST_TIME = 0.35, EYE_BLAST_EASE = 3, EYE_BLAST_EYE_TIME = 0.22, EYE_BLAST_EYE_SIZE = 0.42;
// 斬首（骷髏的稀有祝福）：一把骨鐮從上往下劈過目標，新月形的刀光掃過去再淡掉
export const EXECUTE_TIME = 0.35, EXECUTE_SWEEP = 0.12, EXECUTE_R = 26, EXECUTE_SHARDS = 8;
export const EXECUTE_COLORS = { blade: '#F1EAD6', edge: '#FFFFFF', shard: '#E0D6BC' };
export class ExecuteEffect extends TimedEffect {
    constructor(pos, dir) { super(pos, EXECUTE_TIME); this.dir = dir; }
    draw(ctx) {
        if (!this.isAlive) return;
        const age = this.duration - this.life, sweep = Math.min(1, age / EXECUTE_SWEEP), fade = 1 - Math.max(0, age - EXECUTE_SWEEP) / (this.duration - EXECUTE_SWEEP);
        const { x, y } = this.pos, R = EXECUTE_R;
        // 從左上（朝右砍時）掃到右下：刀光是一道新月，外緣弧比內緣弧大
        const a0 = -Math.PI * 0.85, a1 = a0 + Math.PI * 1.1 * sweep;
        ctx.save();
        ctx.translate(x, y); ctx.scale(this.dir, 1);
        ctx.globalAlpha = fade;
        ctx.beginPath();
        ctx.arc(0, 0, R, a0, a1);
        ctx.arc(R * 0.18, R * 0.18, R * 0.72, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = EXECUTE_COLORS.blade; ctx.fill();
        ctx.strokeStyle = TEXT_OUTLINE; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = EXECUTE_COLORS.edge; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, R - 2, a0 + 0.1, a1); ctx.stroke();
        ctx.restore();
    }
}
// 魂震（經驗的傳說）：一圈青色的震波擴開，十團靈魂火往外飛
const SOUL_SHOCK_TIME = 0.5, SOUL_SHOCK_WISPS = 10;
const SOUL_SHOCK_COLORS = { ring: '#62DBE2', wisp: '#D6FBFB' };
export class SoulShockEffect extends TimedEffect {
    constructor(pos) { super(pos, SOUL_SHOCK_TIME); }
    draw(ctx) {
        if (!this.isAlive) return;
        const k = 1 - this.life / this.duration, e = 1 - (1 - k) ** 2, R = SOUL_SHOCK_RADIUS * e, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = SOUL_SHOCK_COLORS.ring; ctx.lineWidth = 6 * (1 - k) + 1.5;
        ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
        // 靈魂火：尖頭朝外的水滴，跟著震波一起往外
        for (let i = 0; i < SOUL_SHOCK_WISPS; i++) {
            const a = i / SOUL_SHOCK_WISPS * Math.PI * 2, wx = x + Math.cos(a) * R * 0.92, wy = y + Math.sin(a) * R * 0.92, s = 7 * (1 - k * 0.5);
            ctx.save(); ctx.translate(wx, wy); ctx.rotate(a + Math.PI / 2);
            ctx.beginPath(); ctx.moveTo(0, -s * 1.8); ctx.quadraticCurveTo(s, 0, 0, s); ctx.quadraticCurveTo(-s, 0, 0, -s * 1.8); ctx.closePath();
            ctx.fillStyle = SOUL_SHOCK_COLORS.ring; ctx.fill();
            ctx.fillStyle = SOUL_SHOCK_COLORS.wisp;
            ctx.beginPath(); ctx.arc(0, s * 0.1, s * 0.45, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }
        ctx.restore();
    }
}
// 死光（眼魔的稀有祝福）：朝目標射出一道 EYE_RAY_LENGTH 長的光束，線上的怪全部打到（含破綻凝視的標記）
export function fireDeathRay(owner, target, dmg) {
    const from = owner.pos, d = normalizeVector({ x: target.pos.x - from.x, y: target.pos.y - from.y });
    if (!d.x && !d.y) return;
    const to = { x: from.x + d.x * EYE_RAY_LENGTH, y: from.y + d.y * EYE_RAY_LENGTH };
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    monsterGrid.forEachInRadius(mid, EYE_RAY_LENGTH / 2 + EYE_RAY_HALF_WIDTH, m => {
        if (!m.isAlive) return false;
        const tx = m.pos.x - from.x, ty = m.pos.y - from.y, along = tx * d.x + ty * d.y;
        if (along < 0 || along > EYE_RAY_LENGTH || Math.abs(tx * -d.y + ty * d.x) > EYE_RAY_HALF_WIDTH + m.radius) return false;
        m.takeDamage(dmg);
        owner.healFromDamage(dmg);
        if (owner.onHit) owner.onHit(m);
        spawnParticles(m.pos.x, m.pos.y, DEATH_RAY_COLORS.body, DEATH_RAY_HIT_SPARKS, 110, 0.3, 2);
        return false;
    });
    gameState.visualEffects.push(new DeathRayEffect(from, to));
}
// 光束：外圈琥珀色光暈、金色光身、白熱的芯；一出手就從眼魔伸到底（DEATH_RAY_EXTEND 秒），再變細淡掉。起點一團閃光
const DEATH_RAY_TIME = 0.4, DEATH_RAY_EXTEND = 0.06, DEATH_RAY_HIT_SPARKS = 6;
const DEATH_RAY_COLORS = { glow: '#FFB300', body: '#FFD54F', core: '#FFFDE7' };
class DeathRayEffect extends TimedEffect {
    constructor(from, to) { super(from, DEATH_RAY_TIME); this.to = { ...to }; }
    draw(ctx) {
        if (!this.isAlive) return;
        const age = this.duration - this.life, k = age / this.duration;
        const reach = Math.min(1, age / DEATH_RAY_EXTEND), fade = 1 - k;
        const { x, y } = this.pos, ex = x + (this.to.x - x) * reach, ey = y + (this.to.y - y) * reach;
        const w = EYE_RAY_HALF_WIDTH * 2 * (1 - 0.75 * k);
        const beam = (color, width, alpha) => {
            ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
        };
        ctx.save();
        ctx.lineCap = 'round';
        beam(DEATH_RAY_COLORS.glow, w * 2.4, fade * 0.35);
        beam(DEATH_RAY_COLORS.body, w, fade);
        beam(DEATH_RAY_COLORS.core, w * 0.35, fade);
        // 起點的閃光：一圈往外擴的亮環＋實心的光點
        ctx.globalAlpha = fade;
        ctx.fillStyle = DEATH_RAY_COLORS.core;
        ctx.beginPath(); ctx.arc(x, y, EYE_RAY_HALF_WIDTH * (1.3 - 0.6 * k), 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = DEATH_RAY_COLORS.body; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, EYE_RAY_HALF_WIDTH * (1.4 + 1.8 * k), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
export class EyeBlastEffect extends TimedEffect {
    constructor(pos, radius) { super(pos, EYE_BLAST_TIME); this.radius = radius; }
    draw(ctx) {
        if (!this.isAlive) return;
        const k = 1 - this.life / this.duration, R = this.radius, { x, y } = this.pos;
        const e = 1 - (1 - k) ** EYE_BLAST_EASE;
        ctx.save();
        // 震波：一圈亮邊擴到爆炸範圍
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = `rgb(${EYE_BLAST_COLORS.fill})`;
        ctx.lineWidth = 3.5 * (1 - k) + 0.8;
        ctx.beginPath(); ctx.arc(x, y, R * e, 0, Math.PI * 2); ctx.stroke();
        // 眼睛：睜開（上下眼瞼張開）再淡掉，微微放大
        const et = (this.duration - this.life) / EYE_BLAST_EYE_TIME;
        if (et >= 1) { ctx.restore(); return; }
        const open = Math.min(1, et / 0.3), fade = et < 0.5 ? 1 : 1 - (et - 0.5) / 0.5;
        const w = R * EYE_BLAST_EYE_SIZE * (0.85 + 0.3 * et), h = w * 0.55 * open;
        ctx.globalAlpha = fade;
        const lid = () => { ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - h * 2, x + w, y); ctx.quadraticCurveTo(x, y + h * 2, x - w, y); ctx.closePath(); };
        lid();
        ctx.fillStyle = `rgba(${EYE_BLAST_COLORS.stroke}, 0.9)`; ctx.fill();
        ctx.save(); ctx.clip();
        // 虹膜＋直立的瞳孔
        ctx.fillStyle = `rgb(${EYE_BLAST_COLORS.fill})`;
        ctx.beginPath(); ctx.arc(x, y, w * 0.48, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3E2723';
        ctx.beginPath(); ctx.ellipse(x, y, w * 0.11, w * 0.38, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        lid();
        ctx.strokeStyle = TEXT_OUTLINE; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.restore();
    }
}
// 彈射（跳彈魔眼、跳彈弩、回旋飛刀…）：彈離開的那一點閃一顆四角火花，再拉一道短光痕指向下一個目標，看得出「彈過去了」。顏色跟著那顆彈
const RICOCHET_TIME = 0.3, RICOCHET_STAR = 15, RICOCHET_STREAK = 34;
export class RicochetEffect extends TimedEffect {
    constructor(pos, toward, color) {
        super(pos, RICOCHET_TIME);
        const dx = toward.x - pos.x, dy = toward.y - pos.y, d = Math.hypot(dx, dy) || 1;
        this.dir = { x: dx / d, y: dy / d }; this.color = color;
    }
    draw(ctx) {
        if (!this.isAlive) return;
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        // 光痕：從彈射點往新方向的一道漸細的線
        const len = RICOCHET_STREAK * (0.4 + 0.6 * k);
        ctx.strokeStyle = this.color; ctx.lineCap = 'round';
        ctx.lineWidth = 3 * (1 - k) + 0.5;
        ctx.beginPath(); ctx.moveTo(x + this.dir.x * len * 0.25, y + this.dir.y * len * 0.25); ctx.lineTo(x + this.dir.x * len, y + this.dir.y * len); ctx.stroke();
        // 四角火花：先大後小、轉一點
        const s = RICOCHET_STAR * (1 - k * 0.6), w = s * 0.22, rot = k * 1.2;
        ctx.translate(x, y); ctx.rotate(rot);
        ctx.fillStyle = '#FFFDE7'; ctx.strokeStyle = this.color; ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2;
            ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s);
            ctx.lineTo(Math.cos(a + Math.PI / 4) * w, Math.sin(a + Math.PI / 4) * w);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 爆裂魔眼與魂火的爆炸半徑、彈射（眼魔、弩手、飛刀）找下一隻的距離
export const BOLT_BLAST_RADIUS = 28, BOLT_BOUNCE_RANGE = 90;
// 被削弱的怪（刺客傳說「枕邊匕首」）攻擊力少這麼多
export const MONSTER_WEAKEN = 0.25;
export const PULSE_EFFECT_COLORS = { fill: '77, 182, 172', stroke: '178, 223, 219' };
// 雙流派「冥火骨兵」的冥火：三道怨靈青色的火舌從打中的地方竄起、往上飄散（我方特效不用紅）
const GHOSTFIRE_COLOR = '#4DB6AC', GHOSTFIRE_CORE = '#E0F2F1';
export class GhostfireEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, 0.4); this.seed = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.drawImage(getGlowSprite(GHOSTFIRE_COLOR), x - 18, y - 22, 36, 36);
        for (let i = 0; i < 3; i++) {
            const ox = (i - 1) * 8 + Math.sin(this.seed + i) * 2, h = (10 + 6 * (i === 1)) * (0.6 + k), top = y - h - k * 10;
            ctx.beginPath();
            ctx.moveTo(x + ox - 4, y); ctx.quadraticCurveTo(x + ox - 5, y - h * 0.5, x + ox, top); ctx.quadraticCurveTo(x + ox + 5, y - h * 0.5, x + ox + 4, y); ctx.closePath();
            ctx.fillStyle = GHOSTFIRE_COLOR; ctx.fill();
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2; ctx.stroke();
        }
        ctx.fillStyle = GHOSTFIRE_CORE;
        ctx.beginPath(); ctx.ellipse(x, y - 3, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
export const REVIVE_EFFECT_COLORS = { fill: '255, 213, 79', stroke: '255, 236, 179' };

const NOVA_EFFECT_EASE = 3;
// 圈擴到距離 d 要幾秒（範圍傷害配這個圈時用）
export function novaRingReach(d, R) { return ringReach(d, R, CONFIG.nova.effectDuration, NOVA_EFFECT_EASE); }
export class NovaEffect extends TimedEffect {
    constructor(pos, radius, colors = NOVA_EFFECT_COLORS) {
        super(pos, CONFIG.nova.effectDuration);
        this.radius = radius;
        this.colors = colors;
    }
    draw(ctx) {
        if (!this.isAlive) return;
        const p = 1 - this.life / this.duration;
        const r = this.radius * (1 - Math.pow(1 - p, NOVA_EFFECT_EASE));
        ctx.save();
        ctx.fillStyle = `rgba(${this.colors.fill}, ${(0.25 * (1 - p)).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(${this.colors.stroke}, ${(1 - p).toFixed(2)})`;
        ctx.lineWidth = 6 * (1 - p) + 1;
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}

// 新星的爆炸：中心一閃、一圈光束往外射、粗的震波環推出去，後面跟一道淡的第二波，地上一片光跟著擴散。
// 共用的 NovaEffect 只是一個圈（怨靈脈衝、復活這些小招也用它），大招要一眼看得出「這是大招」
const NOVA_BLAST_TIME = 0.75, NOVA_BLAST_EASE = 3, NOVA_BLAST_RAYS = 16;
const NOVA_BLAST_COLORS = { ground: '156, 39, 176', ring: '206, 147, 216', light: '243, 229, 245', core: '255, 255, 255' };
class NovaBlastEffect extends TimedEffect {
    constructor(pos, radius, colors) {
        super(pos, NOVA_BLAST_TIME);
        this.radius = radius;
        this.colors = colors;
        this.spin = Math.random() * Math.PI;
    }
    draw(ctx) {
        if (!this.isAlive) return;
        const t = 1 - this.life / this.duration, C = this.colors, { x, y } = this.pos, R = this.radius;
        const r = R * (1 - Math.pow(1 - t, NOVA_BLAST_EASE)), fade = 1 - t;
        ctx.save();
        ctx.fillStyle = `rgba(${C.ground}, ${(0.32 * fade).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        if (t < 0.35) {
            const f = 1 - t / 0.35, cr = R * (0.25 + 0.35 * t / 0.35);
            const g = ctx.createRadialGradient(x, y, 0, x, y, cr);
            g.addColorStop(0, `rgba(${C.core}, ${f.toFixed(2)})`);
            g.addColorStop(0.45, `rgba(${C.light}, ${(0.8 * f).toFixed(2)})`);
            g.addColorStop(1, `rgba(${C.ring}, 0)`);
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(x, y, cr, 0, Math.PI * 2); ctx.fill();
        }
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(${C.light}, ${(0.9 * fade).toFixed(2)})`;
        ctx.lineWidth = 1 + 3.5 * fade;
        ctx.beginPath();
        for (let i = 0; i < NOVA_BLAST_RAYS; i++) {
            const a = this.spin + i / NOVA_BLAST_RAYS * Math.PI * 2 + t * 0.4;
            // 光束從震波環往外射（畫在環裡面會像車輪的輻條）
            const r0 = r * 0.92, r1 = r * (1.12 + (i % 2 ? 0.14 : 0.3) * fade);
            ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
            ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        }
        ctx.stroke();
        ctx.strokeStyle = `rgba(${C.ring}, ${fade.toFixed(2)})`;
        ctx.lineWidth = 2 + 13 * fade;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = `rgba(${C.core}, ${(0.85 * fade).toFixed(2)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, r * 0.97, 0, Math.PI * 2); ctx.stroke();
        const t2 = (t - 0.18) / 0.82;
        if (t2 > 0) {
            ctx.strokeStyle = `rgba(${C.ring}, ${(0.6 * (1 - t2)).toFixed(2)})`;
            ctx.lineWidth = 5 * (1 - t2) + 1;
            ctx.beginPath(); ctx.arc(x, y, R * 0.8 * (1 - Math.pow(1 - t2, 2)), 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}

// 大招卡：冷卻一到就放。不看身邊有沒有怪：看情況才放的話，玩家看不出為什麼有時候放、有時候不放，固定節奏才看得懂。
// 冷卻只在開戰中走（見 updateTimers）
export function tryAutoUltimate() {
    const p = gameState.player;
    if (!hasUlt() || gameState.ultCooldown > 0 || gameState.betweenWaves || !p || !p.isAlive) return;
    if (!classDef().ultimate.use()) return;
    // 各職業的大招自己設冷卻；局外的「大招冷卻」在這裡統一打折，七個職業都吃得到
    gameState.ultCooldown *= ultCooldownMult();
    gameState.ultCooldownMax = gameState.ultCooldown;
    flashUltChip();
}
function ultCooldownMult() { return 1 - metaVal('ultMastery'); }

// 新星：一圈傷害。其他效果都是另外的卡（屍爆、狂潮、震波、稀有「魂引／餘震」、傳說「黑洞新星」）
export function useNova() {
    const p = gameState.player;
    gameState.run.novas++;
    stats().novas++;
    gameState.ultCooldown = getNovaCooldown();
    // 傳說「黑洞新星」：先把周圍的怪吸過來，等牠們被吸到身邊才炸
    if (bl('blackHole')) {
        const R = novaRadius() * BLACK_HOLE_REACH, rSq = R * R;
        monsterGrid.forEachInRadius(p.pos, R, m => {
            if (!m.isAlive || m instanceof BossMonster || distanceSq(m.pos, p.pos) > rSq) return;
            const dir = normalizeVector({ x: p.pos.x - m.pos.x, y: p.pos.y - m.pos.y });
            m.knockVel = { x: dir.x * BLACK_HOLE_PULL, y: dir.y * BLACK_HOLE_PULL };
        });
        gameState.visualEffects.push(new BlackHoleEffect(p.pos, R, BLACK_HOLE_DELAY));
        gameState.novaPending.push({ t: BLACK_HOLE_DELAY, share: 1, main: true });
        Sfx.play('pulse');
    } else novaBlast(1, true);
    ensureMusicPlaying();
    updateUI();
    return true;
}
// 傳說「黑洞新星」：一團紫黑色的漩渦，外圈的光點螺旋著被吸進中心，吸完那一刻新星炸開
const BLACK_HOLE_DOTS = 18;
class BlackHoleEffect extends TimedEffect {
    constructor(pos, radius, duration) { super({ x: pos.x, y: pos.y }, duration); this.radius = radius; this.spin = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.radius;
        ctx.save();
        const core = 14 + 22 * k;
        const g = ctx.createRadialGradient(x, y, 0, x, y, core * 1.8);
        g.addColorStop(0, 'rgba(20, 8, 30, 0.95)');
        g.addColorStop(0.55, 'rgba(74, 20, 140, 0.8)');
        g.addColorStop(1, 'rgba(206, 147, 216, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, core * 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#CE93D8'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const a0 = this.spin + k * 6 + i * Math.PI * 2 / 3;
            ctx.beginPath(); ctx.arc(x, y, core * (1.1 + i * 0.25), a0, a0 + 1.6); ctx.stroke();
        }
        ctx.fillStyle = '#F3E5F5';
        for (let i = 0; i < BLACK_HOLE_DOTS; i++) {
            const a = this.spin + i / BLACK_HOLE_DOTS * Math.PI * 2 + k * 3, r = R * (1 - k) * (0.7 + 0.3 * ((i * 7) % 5) / 5) + core;
            ctx.globalAlpha = 0.4 + 0.6 * k;
            ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }
}
// 新星真正炸開的那一下。share：傷害倍率（餘震是一半）；main：主爆才觸發狂潮、屍爆、魂引這些
function novaBlast(share, main) {
    const p = gameState.player;
    if (!p || !p.isAlive) return;
    const c = CONFIG.nova;
    const dmg = getNovaDamage() * share;
    const radius = novaRadius(), rSq = radius * radius;
    const push = bl('novaPush'), stun = blessVal('novaPush');
    let novaKills = 0;
    const cx = p.pos.x, cy = p.pos.y;
    // 圈擴到牠那裡才挨打、被推開（見 ringReach）
    monsterGrid.forEachInRadius(p.pos, radius, m => {
        const dSq = distanceSq(m.pos, p.pos);
        if (!m.isAlive || dSq > rSq) return;
        afterDelay(ringReach(Math.sqrt(dSq), radius, NOVA_BLAST_TIME, NOVA_BLAST_EASE), () => {
            if (!m.isAlive) return;
            if (push) {
                const dir = normalizeVector({ x: m.pos.x - cx, y: m.pos.y - cy });
                const kb = c.knockbackSpeed * (m instanceof BossMonster ? c.bossKnockbackMult : 1);
                m.knockVel = { x: dir.x * kb, y: dir.y * kb };
                if (!(m instanceof BossMonster)) m.applySlow(1, stun);
            }
            m.takeDamage(dmg);
            if (!m.isAlive) { novaKills++; gameState.run.novaBest = Math.max(gameState.run.novaBest, novaKills); }
        });
    });
    gameState.visualEffects.push(new NovaBlastEffect(p.pos, radius, NOVA_BLAST_COLORS));
    spawnParticles(p.pos.x, p.pos.y, '#CE93D8', main ? 36 : 18, 260, 0.5, 3);
    addShake(main ? 7 : 4);
    Sfx.play('nova');
    if (!main) return;
    if (bl('novaFrenzy')) {
        gameState.frenzyTimer = c.frenzyDuration + BLESSINGS.novaFrenzy.per * (bl('novaFrenzy') - 1) + classMeta('frenzyTime');
        // 寫效果不寫招式名：「大軍狂暴」一看就懂是自己的兵變強；兵身上同時冒紫火花（挑一部分，上千隻全冒會塞爆粒子上限）
        spawnFloatText(p.pos.x, p.pos.y - 34, '大軍狂暴！', '#E1BEE7', 18, 1.1, 'armyFrenzy');
        const live = gameState.summons, step = Math.max(1, Math.floor(live.length / FRENZY_SPARK_SUMMONS));
        for (let i = 0; i < live.length; i += step) if (live[i].isAlive) spawnParticles(live[i].pos.x, live[i].pos.y, FRENZY_SPARK_COLOR, 3, 60, 0.5, 3);
    }
    if (rareLv('nova') >= 1) gameState.novaPending.push({ t: RES_AFTERSHOCK_DELAY, share: RES_AFTERSHOCK_SHARE, main: false });
    if (bl('corpseBlast')) detonateBonePiles(p.pos);
    if (bl('wailingNova')) wailingNova(dmg * WAILING_NOVA_SHARE);
}
// 等著炸的新星（黑洞吸完、餘震）：只在開戰中倒數，波與波之間清掉
export function updateNovaPending(deltaTime) {
    const list = gameState.novaPending;
    if (!list.length) return;
    if (gameState.betweenWaves) { list.length = 0; return; }
    for (let i = list.length - 1; i >= 0; i--) {
        list[i].t -= deltaTime;
        if (list[i].t > 0) continue;
        const n = list.splice(i, 1)[0];
        novaBlast(n.share, n.main);
    }
}

// 晚一點才發生的事：傷害要等畫面上的東西真的打到（箭落地、標槍飛到、刀光出現）才扣。
// 放招當下就扣的話，怪會在箭落下之前就死掉淡出，看起來像自己消失，箭再插到空地上
export function afterDelay(sec, fn) { gameState.delayedHits.push({ t: sec, fn }); }
// 從中心往外擴的震波：圈的半徑 = R ×（start +（end − start）×（1 −（1 − k）^ease）），k 是特效 0→1 的進度。
// 回傳圈擴到距離 d 要幾秒：範圍傷害排在那一刻扣，邊緣的怪才不會比圈先倒
export function ringReach(d, R, duration, ease = 1, start = 0, end = 1) {
    const u = (Math.min(1, d / R) - start) / (end - start);
    if (u <= 0) return 0;
    if (u >= 1) return duration;
    return duration * (1 - Math.pow(1 - u, 1 / ease));
}
export function updateDelayedHits(deltaTime) {
    const list = gameState.delayedHits;
    for (let i = list.length - 1; i >= 0; i--) {
        list[i].t -= deltaTime;
        if (list[i].t > 0) continue;
        list.splice(i, 1)[0].fn();
    }
}

// 從天上斜插下來的一支箭／弩箭：地上的影子越來越大 → 拖著殘影斜著落下 → 揚起塵土、插在地上一會兒再淡掉。
// target：瞄準的怪，落下途中跟著牠走，落點就在牠身上（不是放箭那一刻牠站的地方）
export const FALL_SHOT = { fall: 0.28, stuck: 0.55, height: 140, drift: 30, trail: 46, dust: '#BCAAA4', shadow: 'rgba(0, 0, 0, 0.3)' };
const FALL_SHOT_ANGLE = Math.atan2(FALL_SHOT.height, FALL_SHOT.drift);
export class FallingShotEffect extends TimedEffect {
    constructor(pos, shape, trailColor, target = null) {
        super(pos, FALL_SHOT.fall + FALL_SHOT.stuck);
        this.shape = shape; this.trailColor = trailColor; this.target = target; this.landed = false;
    }
    update(dt) {
        super.update(dt);
        if (this.landed) return;
        if (this.target && this.target.isAlive) { this.pos.x = this.target.pos.x; this.pos.y = this.target.pos.y; }
        if (this.duration - this.life < FALL_SHOT.fall) return;
        this.landed = true;
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, FALL_SHOT.dust, 3, 40, 0.35, 2.5);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const t = this.duration - this.life, k = Math.min(1, t / FALL_SHOT.fall);
        const dx = Math.cos(FALL_SHOT_ANGLE), dy = Math.sin(FALL_SHOT_ANGLE), half = SHAPE_SPRITES[this.shape].len * 0.4;
        if (!this.landed) {
            ctx.fillStyle = FALL_SHOT.shadow;
            ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y, 2 + 6 * k, 1 + 2.5 * k, 0, 0, Math.PI * 2); ctx.fill();
            const x = this.pos.x - dx * half - (1 - k) * FALL_SHOT.drift, y = this.pos.y - dy * half - (1 - k) * FALL_SHOT.height;
            // 殘影：沿著落下的路線往回拉一道漸淡的光
            const g = ctx.createLinearGradient(x, y, x - dx * FALL_SHOT.trail, y - dy * FALL_SHOT.trail);
            g.addColorStop(0, this.trailColor); g.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.save();
            ctx.globalAlpha = 0.55; ctx.strokeStyle = g; ctx.lineWidth = 3; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * FALL_SHOT.trail, y - dy * FALL_SHOT.trail); ctx.stroke();
            ctx.restore();
            drawShaped(this.shape, x, y, FALL_SHOT_ANGLE, 0);
            return;
        }
        // 插在地上：頭埋進土裡，只露出後半截
        ctx.globalAlpha = Math.min(1, this.life / (FALL_SHOT.stuck * 0.5));
        drawShaped(this.shape, this.pos.x - dx * half * 0.7, this.pos.y - dy * half * 0.7, FALL_SHOT_ANGLE, 0);
        ctx.globalAlpha = 1;
    }
}

