// 亡靈法師的技能：倒戈與附身、冥鏈、魂彈分裂、哀魂新星、法師魂彈與魂火骷髏；飛行彈
import { GHOST_PATH } from './icons.js';
import { CONFIG } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq, leadPoint, normalizeVector } from './util.js';
import { ctx, drawImageAt, inView, spriteCache, spriteOnce } from './view.js';
import { monsterGrid, touchesBand } from './spatial.js';
import { ambientEffectCap, particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { BOLT_BOUNCE_RANGE, EyeBlastEffect, NovaEffect, PULSE_EFFECT_COLORS, RicochetEffect, SoulShockEffect, afterDelay, eyeBlastReach, novaRingReach } from './skills.js';
import { DOT_TICK, afflictMonster } from './monsters.js';
import { BOLT_DRAW_SIZE, BOLT_HIT_SPARKS, BOLT_SPRITE_PX_PER_UNIT, BOLT_TAIL_LEN, SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped, getBoltSprite } from './projectiles.js';
import { SkeletonWarrior, Wraith, castSoulVolley, frostBite, frostLayers } from './units.js';
import { addWorldFx, boneShards } from './worldfx.js';
import { getProjectileFromPool } from './classes.js';
import { EYE_BURN, eyeBurnTime, frostCap, SOUL_ECHO, soulEchoTime, WRAITH_WAIL, SOUL_SEEK, LINGER_AURA, lingerAuraTime, PARASITE_EYE, parasiteEyeTime, SOUL_LEECH_HP, BONE_WARD_REGROW, EYE_TEARS, eyeTearRadius, BONE_RISE, boneRiseRadius, EYE_TENTACLE, WRAITH_PYRE, wraithPyreRadius, GRAVE_HANDS, SOUL_ROT, soulRotMult, EYE_BLAST, eyeBlastRadius, BONE_LANCE, boneLanceCount, EYE_SWEEP, eyeSweepCount, WRAITH_WISP, wraithWispCount, SOUL_PIERCE, soulPierceCount, POSSESS_TIME, RES_SOUL_SPLIT, RES_SOUL_SPLIT_RANGE, RES_SOUL_SPLIT_SHARE, SOUL_SHOCK_RADIUS, WRAITH_CHAIN_DPS, WRAITH_CHAIN_HALF_WIDTH, WRAITH_CHAIN_RANGE, WRAITH_CHAIN_TICK, bl, hasUlt, rareLv } from './blessings.js';
import { heroStrike, novaRadius } from './meta.js';
import { TEXT_OUTLINE } from './canvas-text.js';
import { getAuraSprite, getGlowSprite, getSprite } from './sprites.js';
import { TimedEffect } from './effects.js';
import { introduceOnce } from './relics.js';

// ---------- 倒戈的怪：一段時間內改打身邊的怪（亡靈法師的怨靈附身） ----------
// 怪的攻擊流程只認 target 的 isAlive／pos／maxHealth／takeDamage：給牠一個代理目標，打下去的傷害放大後轉給真正的同伴
// （怪的攻擊是照著打主角調的，打同樣血厚的怪要放大才有感）
const TURN_RADIUS = 130, TURN_DMG_MULT = 4;
function turnProxy(m) {
    return m.turnProxy || (m.turnProxy = {
        victim: null,
        get isAlive() { return !!this.victim && this.victim.isAlive && m.turnT > 0; },
        // 怪的 update 在發現目標死掉之前就會先讀 target.pos，所以沒有同伴時也要回得出位置
        get pos() { return this.victim ? this.victim.pos : m.pos; },
        get maxHealth() { return this.victim ? this.victim.maxHealth : 1; },
        takeDamage(d) { if (this.victim) this.victim.takeDamage(d * TURN_DMG_MULT); },
    });
}
// 附身讓怪倒戈。首領不吃控制
function turnMonster(m, time) {
    if (m.isBoss) { m.showImmune(); return; }
    if (!(m.turnT > 0)) gameState.turned.push(m);
    m.turnT = Math.max(m.turnT || 0, time);
    m.turnMax = m.turnT;
    turnRetarget(m);
}
function turnRetarget(m) {
    let best = null, bestD = TURN_RADIUS * TURN_RADIUS;
    monsterGrid.forEachInRadius(m.pos, TURN_RADIUS, o => {
        if (o === m || !o.isAlive || o.stealthed || o.turnT > 0) return;
        const d = distanceSq(o.pos, m.pos);
        if (d < bestD) { bestD = d; best = o; }
    });
    const proxy = turnProxy(m);
    proxy.victim = best;
    if (best) m.taunt(proxy, m.turnT);
    else if (m.target === proxy) { m.target = null; m.tauntBy = null; m.tauntT = 0; }
}
export function updateTurned(dt) {
    gameState.turned = gameState.turned.filter(m => {
        if (!m.isAlive) return false;
        m.turnT -= dt;
        if (m.turnT <= 0) { m.turnT = 0; if (m.tauntBy === m.turnProxy) { m.tauntBy = null; m.tauntT = 0; m.target = null; } return false; }
        if (!m.turnProxy.victim || !m.turnProxy.victim.isAlive) turnRetarget(m);
        return true;
    });
}

// ---------- 傳說「怨靈附身」：怨靈爆炸時附身身邊最強的一隻怪 ----------
export function possessNear(pos, reach) {
    let best = null;
    const rSq = reach * reach;
    monsterGrid.forEachInRadius(pos, reach, m => {
        if (!m.isAlive || m.isBoss || m.stealthed || m.turnT > 0 || distanceSq(m.pos, pos) > rSq) return;
        if (!best || m.maxHealth > best.maxHealth) best = m;
    });
    if (!best) return;
    turnMonster(best, POSSESS_TIME);
    addWorldFx({ kind: 'beam', x: pos.x, y: pos.y, ...beamTo(pos, best.pos), w: 6, life: 0.35, color: POSSESS_COLOR });
    spawnParticles(best.pos.x, best.pos.y, POSSESS_COLOR, 14, 70, 0.6, 3);
    if (inView(best.pos)) spawnFloatText(best.pos.x, best.pos.y - (best.imageHeight || 30) * 0.5 - 8, '附身', POSSESS_COLOR, 13, 1.0, 'possession');
}
export function beamTo(a, b) { const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1; return { dx: dx / len, dy: dy / len, len }; }
// 附身的樣子：一隻半透明的青色怨靈疊在怪身上、輕輕上下飄，最後一秒淡掉
const POSSESS_COLOR = '#80CBC4', POSSESS_GHOST = 'rgba(128, 203, 196, 0.55)', POSSESS_EYES = '#E0F2F1';
let possessGhostPath = null;
function drawPossessed(ctx, m) {
    possessGhostPath = possessGhostPath || new Path2D(GHOST_PATH);
    const s = Math.max(16, m.imageWidth * 0.6) / 28, bob = Math.sin(worldTime * 4 + m.pos.x) * 2;
    ctx.save();
    ctx.globalAlpha = Math.min(1, m.turnT);
    ctx.drawImage(getGlowSprite(POSSESS_COLOR), m.pos.x - 22 * s, m.pos.y - 26 * s + bob, 44 * s, 44 * s);
    ctx.translate(m.pos.x - 32 * s, m.pos.y - m.imageHeight * 0.55 - 20 * s + bob);
    ctx.scale(s, s);
    ctx.fillStyle = POSSESS_GHOST; ctx.fill(possessGhostPath);
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.5 / s; ctx.stroke(possessGhostPath);
    ctx.fillStyle = POSSESS_EYES;
    ctx.beginPath(); ctx.ellipse(26, 27, 3, 4, 0, 0, Math.PI * 2); ctx.ellipse(38, 27, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// ---------- 灼視（眼魔）：被眼魔打中的怪燒起來，身上竄著金色火苗（眼魔的金黃） ----------
const EYE_FLAME = { fill: '#FFB300', core: '#FFF3C4' };
// 每發各燒各的（同火矢）：只燒一份的話，一直被打的首領身上「多燒 1 秒」的卡全是空的
export function igniteEye(m, eyeAttack) { afflictMonster(m, 'burn', eyeAttack * EYE_BURN.dps * DOT_TICK, eyeBurnTime(), EYE_FLAME, true); }
// ---------- 寄生眼（眼魔）：被眼魔打中的怪身上睜開一隻金眼，替你朝身邊的怪開火 ----------
// 傷害記在怪身上（打中牠的那隻眼魔的攻擊），計時從亂數起跳：同一群一起被打中的才不會同一格齊射
export function infestEye(m, eyeAttack) {
    if (!(m.parasiteUntil > worldTime)) { m.parasiteT = Math.random() * PARASITE_EYE.every; m.parasiteAt = worldTime; }
    m.parasiteUntil = worldTime + parasiteEyeTime();
    m.parasiteDmg = Math.round(eyeAttack * PARASITE_EYE.share);
}
// 亡靈法師的持續效果每格推進（職業的 update）：眼魔的寄生眼、怨靈留下的殘魂、法師的魂影（灼視的火由主迴圈燒，見 monsters.js 的 updateDots）
export function updateNecroEffects(dt) {
    updateParasiteEyes(dt);
    updateEyeTears(dt);
    updateLingerAuras(dt);
    updateSoulEchoes(dt);
}
// 新的一局：場上留著的東西清掉（職業的 reset）
export function clearNecroEffects() {
    lingerAuras = [];
    soulEchoes = []; echoWalk = 0; echoLast = null;
    eyeTears = [];
}
// ---------- 邪淚（眼魔）：眼魔打中幾發，一顆黃綠的腐蝕淚落在怪腳下，積成一灘冒泡的淚，燙站在裡面的怪 ----------
// 黃綠不用眼魔的金黃：金黃的水滴跟灼視的火苗分不開
let eyeTears = [];
// 淚滴從空中落下（fall 秒，落 drop 高）才積成一灘（grow 秒長滿）；灘子邊緣淡掉（fade 秒）；扁 flat（畫的和燙的都是這個橢圓）；
// 邊緣起伏 wobble（edges 個點、bumps 個起伏）；邊線粗 rimWidth；表面 bubbles 個泡（散在半徑 bubbleSpread 成以內，每秒冒 bubbleRate 輪、
// 半徑 bubble0 長到 bubble0 + bubbleGrow、線粗 bubbleWidth）；淚滴大小 dropSize
const TEAR_DRAW = { fall: 0.25, drop: 34, grow: 0.15, fade: 0.5, flat: 0.55, wobble: 0.14, edges: 16, bumps: 3, rimWidth: 2,
    fill: 'rgba(205, 220, 57, 0.4)', rim: '#827717', gloss: '#F9FBE7', drip: '#D4E157',
    bubbles: 4, bubbleSpread: 0.5, bubbleRate: 1.3, bubble0: 1.2, bubbleGrow: 2.2, bubbleWidth: 1.2, dropSize: 5 };
// 灘子上緣的亮面：一小段弧，圓心偏左上（dx、dy 是灘子半徑的幾成）、半徑 rx × ry 成、從 a0 畫到 a1（弧度，以 π 為單位）、線粗 width、透明 alpha
const TEAR_GLOSS = { dx: -0.15, dy: -0.35, rx: 0.45, ry: 0.2, tilt: -0.1, a0: 1.1, a1: 1.9, width: 1.5, alpha: 0.7 };
const TEAR_SIZZLE_CHANCE = 0.5;
export function dropEyeTear(m, eye) {
    eyeTears.push({ x: m.pos.x, y: footY(m), r: eyeTearRadius(), life: EYE_TEARS.life, age: 0, tickT: TEAR_DRAW.fall, dmg: eye.attack * EYE_TEARS.dps * EYE_TEARS.tick, seed: Math.random() * Math.PI * 2 });
    introduceOnce('eyeTears', '邪淚', '眼魔的淚滴在怪腳下積成一灘，走進去的怪都會被燙', TEAR_DRAW.drip, 'eyeTears');
}
// 淚灘在地上：滴在怪的腳下、也拿腳的位置算有沒有站在畫出來的那個橢圓裡（拿身體中心算的話，首領的灘子整個藏在牠身體後面）
const FOOT_SHARE = 0.4;
function footY(m) { return m.pos.y + m.imageHeight * (m.drawScale || 1) * FOOT_SHARE; }
function inTear(t, m) {
    const dx = (m.pos.x - t.x) / t.r, dy = (footY(m) - t.y) / (t.r * TEAR_DRAW.flat);
    return dx * dx + dy * dy <= 1;
}
function updateEyeTears(dt) {
    for (let i = eyeTears.length - 1; i >= 0; i--) {
        const t = eyeTears[i];
        t.age += dt; t.life -= dt;
        if (t.life <= 0) { eyeTears.splice(i, 1); continue; }
        if ((t.tickT -= dt) > 0) continue;
        t.tickT = EYE_TEARS.tick;
        // 逐隻看腳在不在灘裡（不用格子查半徑：大隻怪的腳離身體中心多遠由牠的圖決定，查半徑要猜一個夠大的數）
        for (const m of gameState.monsters) {
            if (!m.isAlive || m.stealthed || !inTear(t, m)) continue;
            m.takeDamage(t.dmg);
            if (inView(m.pos) && Math.random() < TEAR_SIZZLE_CHANCE) spawnParticles(m.pos.x, footY(m), TEAR_DRAW.drip, 2, 35, 0.35, 2);
        }
    }
}
// 淚灘：不規則的一灘（邊緣起伏）、深黃綠邊、上緣一道亮面、表面冒幾個泡；剛滴下時一顆淚滴從上面落下來
function tearBlob(c, x, y, r, seed) {
    const D = TEAR_DRAW;
    c.beginPath();
    for (let k = 0; k <= D.edges; k++) {
        const a = k / D.edges * Math.PI * 2, w = r * (1 - D.wobble + D.wobble * Math.sin(a * D.bumps + seed));
        const px = x + Math.cos(a) * w, py = y + Math.sin(a) * w * D.flat;
        if (k) c.lineTo(px, py); else c.moveTo(px, py);
    }
    c.closePath();
}
export function drawEyeTears(c) {
    const D = TEAR_DRAW;
    for (const t of eyeTears) {
        if (!inView(t)) continue;
        const grow = Math.min(1, Math.max(0, (t.age - D.fall) / D.grow)), a = Math.min(1, t.life / D.fade), r = t.r * grow;
        c.save();
        if (grow > 0) {
            c.globalAlpha = a;
            tearBlob(c, t.x, t.y, r, t.seed);
            c.fillStyle = D.fill; c.fill();
            c.strokeStyle = D.rim; c.lineWidth = D.rimWidth; c.stroke();
            const G = TEAR_GLOSS;
            c.strokeStyle = D.gloss; c.lineWidth = G.width; c.globalAlpha = a * G.alpha;
            c.beginPath(); c.ellipse(t.x + r * G.dx, t.y + r * D.flat * G.dy, r * G.rx, r * D.flat * G.ry, G.tilt, Math.PI * G.a0, Math.PI * G.a1); c.stroke();
            for (let k = 0; k < D.bubbles; k++) {
                const ph = (worldTime * D.bubbleRate + k / D.bubbles + t.seed) % 1, ang = t.seed + k * Math.PI * 2 / D.bubbles;
                const bx = t.x + Math.cos(ang) * r * D.bubbleSpread, by = t.y + Math.sin(ang) * r * D.flat * D.bubbleSpread;
                c.globalAlpha = a * (1 - ph);
                c.strokeStyle = D.gloss; c.lineWidth = D.bubbleWidth;
                c.beginPath(); c.arc(bx, by, D.bubble0 + D.bubbleGrow * ph, 0, Math.PI * 2); c.stroke();
            }
        }
        if (t.age < D.fall) {
            // 淚滴：上尖下圓，深色描邊、一點反光，從上面落到灘子中心
            const k = t.age / D.fall, dy = t.y - D.drop * (1 - k), s = D.dropSize;
            c.globalAlpha = 1;
            c.beginPath(); c.moveTo(t.x, dy - s * 1.8); c.quadraticCurveTo(t.x + s, dy - s * 0.3, t.x + s, dy + s * 0.2);
            c.arc(t.x, dy + s * 0.2, s, 0, Math.PI); c.quadraticCurveTo(t.x - s, dy - s * 0.3, t.x, dy - s * 1.8); c.closePath();
            c.fillStyle = D.drip; c.fill(); c.strokeStyle = SHAPE_OUTLINE; c.lineWidth = 1.5; c.stroke();
            c.fillStyle = D.gloss; c.beginPath(); c.ellipse(t.x - s * 0.35, dy, s * 0.25, s * 0.45, 0, 0, Math.PI * 2); c.fill();
        }
        c.restore();
    }
}
// ---------- 留魂（死靈術）：法師每走一段路，原地留下一個魂影，替法師射魂彈幾秒 ----------
// 魂影是法師本人的樣子染成靈魂青、半透明、上下飄；射的時候杖頭亮一下（跟法師一樣）。計時從亂數起跳，不會跟法師同一格齊射
let soulEchoes = [], echoWalk = 0, echoLast = null;
const ECHO_DRAW = { alpha: 0.6, tint: 'rgba(127, 240, 240, 0.42)', bob: 2.5, bobSpeed: 3, fadeIn: 0.2, fadeOut: 0.4, glow: 26, wispEvery: 0.25 };
function updateSoulEchoes(dt) {
    const p = gameState.player;
    if (p && bl('soulEcho')) {
        if (echoLast) echoWalk += Math.hypot(p.pos.x - echoLast.x, p.pos.y - echoLast.y);
        echoLast = { x: p.pos.x, y: p.pos.y };
        if (echoWalk >= SOUL_ECHO.step) {
            echoWalk = 0;
            soulEchoes.push({ pos: { ...p.pos }, face: p.facingDirection, w: p.imageWidth, h: p.imageHeight, born: worldTime, until: worldTime + soulEchoTime(),
                boltT: Math.random() * CONFIG.player.boltInterval, glow: 0, wispT: 0, seed: Math.random() * Math.PI * 2 });
        }
    }
    if (!soulEchoes.length) return;
    soulEchoes = soulEchoes.filter(e => e.until > worldTime);
    for (const e of soulEchoes) {
        e.glow = Math.max(0, e.glow - dt * CAST_GLOW_DECAY);
        if ((e.wispT -= dt) <= 0 && inView(e.pos)) {
            e.wispT = ECHO_DRAW.wispEvery;
            spawnParticles(e.pos.x + (Math.random() - 0.5) * e.w * 0.5, e.pos.y + e.h * 0.3, SOUL_BOLT_GLOW, 1, 14, 0.7, 2);
        }
        if ((e.boltT -= dt) > 0) continue;
        if (castSoulVolley(e.pos, echoTip(e))) { e.boltT = CONFIG.player.boltInterval; e.glow = 1; }
    }
}
function echoTip(e) { return { x: e.pos.x + e.face * e.w * MAGE_STAFF_TIP_X, y: e.pos.y - e.h * MAGE_STAFF_TIP_Y }; }
// 法師的圖染成靈魂青（每個朝向一張，畫一次就留著）
const echoSprites = {};
function echoSprite(img, face) {
    return echoSprites[face] || (echoSprites[face] = spriteOnce(img.naturalWidth, img.naturalHeight, (g, cv) => {
        if (face < 0) { g.translate(cv.width, 0); g.scale(-1, 1); }
        g.drawImage(img, 0, 0);
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = ECHO_DRAW.tint; g.fillRect(0, 0, cv.width, cv.height);
    }));
}
function drawSoulEchoes(ctx) {
    const img = gameState.player && gameState.player.image;
    if (!img || !img.naturalWidth) return;
    for (const e of soulEchoes) {
        if (!inView(e.pos)) continue;
        const k = Math.min(1, (worldTime - e.born) / ECHO_DRAW.fadeIn, (e.until - worldTime) / ECHO_DRAW.fadeOut);
        const y = e.pos.y + Math.sin(worldTime * ECHO_DRAW.bobSpeed + e.seed) * ECHO_DRAW.bob;
        ctx.save();
        ctx.globalAlpha = ECHO_DRAW.alpha * k;
        ctx.drawImage(echoSprite(img, e.face)(), e.pos.x - e.w / 2, y - e.h / 2, e.w, e.h);
        if (e.glow > 0) {
            const t = echoTip(e), s = ECHO_DRAW.glow * e.glow;
            ctx.globalAlpha = k * e.glow;
            ctx.drawImage(getGlowSprite(SOUL_BOLT_GLOW), t.x - s / 2, t.y - s / 2 + (y - e.pos.y), s, s);
        }
        ctx.restore();
    }
}
// ---------- 索魂（怨靈）：光環每跳一次放出幾縷魂，轉彎追向最近的怪，撞上就散 ----------
export function releaseSoulWisps(w, dmg) {
    const n = bl('soulSeek'), R = SOUL_SEEK.range, rSq = R * R, near = [];
    monsterGrid.forEachInRadius(w.pos, R, m => { if (m.isAlive) { const d = distanceSq(w.pos, m.pos); if (d <= rSq) near.push([d, m]); } });
    if (!near.length) return;
    near.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < n; i++) gameState.visualEffects.push(new SoulWisp(w.pos, near[i % near.length][1], dmg, i / n));
}
// 一縷魂：一隻小小的白色幽靈（圓頭、下襬三個波浪、兩個黑眼），身後拖幾團越來越淡的殘影；
// 不畫成水滴或火苗：那是地上的經驗（靈魂）的樣子，玩家會以為經驗在飛。
// 出生時往外飄一下（每縷錯開方向）再轉去追目標，目標死了就轉向最近的另一隻，找不到就散掉
const WISP_DRAW = { r: 4.5, skirt: 5, body: '#E0F7FA', trail: '#80CBC4', trailN: 3, trailGap: 0.035, launch: 90 };
class SoulWisp {
    constructor(from, target, dmg, phase) {
        const a = phase * Math.PI * 2 + Math.random() * 0.6;
        this.pos = { x: from.x, y: from.y - 10 }; this.target = target; this.dmg = dmg;
        this.vel = { x: Math.cos(a) * WISP_DRAW.launch, y: Math.sin(a) * WISP_DRAW.launch };
        this.life = SOUL_SEEK.life; this.isAlive = true;
    }
    update(dt) {
        if ((this.life -= dt) <= 0) { this.isAlive = false; return; }
        if (!this.target.isAlive) {
            this.target = monsterGrid.nearestShared(this.pos, SOUL_SEEK.range);
            if (!this.target) { this.isAlive = false; return; }
        }
        const dx = this.target.pos.x - this.pos.x, dy = this.target.pos.y - this.pos.y, d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, SOUL_SEEK.turn * dt);
        this.vel.x += (dx / d * SOUL_SEEK.speed - this.vel.x) * k;
        this.vel.y += (dy / d * SOUL_SEEK.speed - this.vel.y) * k;
        this.pos.x += this.vel.x * dt; this.pos.y += this.vel.y * dt;
        if (d <= this.target.radius + WISP_DRAW.r) {
            this.target.takeDamage(this.dmg);
            spawnParticles(this.pos.x, this.pos.y, WISP_DRAW.body, 5, 50, 0.3, 2);
            this.isAlive = false;
        }
    }
    draw(ctx) {
        if (!this.isAlive || !inView(this.pos)) return;
        const D = WISP_DRAW, { x, y } = this.pos, r = D.r, fade = Math.min(1, this.life / 0.3);
        ctx.save();
        ctx.fillStyle = D.trail;
        for (let i = D.trailN; i >= 1; i--) {
            ctx.globalAlpha = fade * (0.5 - i * 0.12);
            ctx.beginPath(); ctx.arc(x - this.vel.x * D.trailGap * i, y - this.vel.y * D.trailGap * i, r * (1 - i * 0.18), 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = fade;
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI, 0);
        const bot = y + D.skirt, w = r * 2 / 3;
        ctx.lineTo(x + r, bot);
        for (let i = 0; i < 3; i++) ctx.quadraticCurveTo(x + r - w * (i + 0.5), bot - 2.5, x + r - w * (i + 1), bot);
        ctx.closePath();
        ctx.fillStyle = D.body; ctx.fill();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = SHAPE_OUTLINE;
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * 1.8, y - 0.5, 0.9, 1.3, 0, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }
}
// ---------- 殘魂（怨靈）：怨靈爆炸後光環留在原地幾秒，照樣緩速、扣血 ----------
// 光環的大小、緩速在爆炸那一刻記下來（之後再拿到怨域不影響已經留下的）；結霜照當下的寒冥光環算
let lingerAuras = [];
export function leaveLingerAura(w) {
    lingerAuras.push({ pos: { ...w.pos }, r: w.slowRadius, slow: w.slowAmount, slowTime: w.config.slowDuration, dmg: w.auraDamage(), color: w.config.auraColor, born: worldTime, until: worldTime + lingerAuraTime(), t: 0, wispT: 0 });
}
function updateLingerAuras(dt) {
    if (!lingerAuras.length) return;
    lingerAuras = lingerAuras.filter(a => a.until > worldTime);
    for (const a of lingerAuras) {
        if ((a.wispT -= dt) <= 0 && inView(a.pos)) {
            a.wispT = LINGER_DRAW.wispEvery;
            const ang = Math.random() * Math.PI * 2, d = Math.random() * a.r * 0.8;
            spawnParticles(a.pos.x + Math.cos(ang) * d, a.pos.y + Math.sin(ang) * d, a.color, 1, 18, 0.9, 3);
        }
        if ((a.t -= dt) > 0) continue;
        a.t += LINGER_AURA.tick;
        monsterGrid.forEachTouching(a.pos, a.r, m => {
            if (!m.isAlive) return;
            markPyre(m);
            m.applySlow(a.slow, a.slowTime);
            m.takeDamage(a.dmg + frostBite(m));
        });
    }
}
// 留下的光環：同一張光環貼圖越來越淡，外緣一圈虛線慢慢轉（跟活著的怨靈的光環分得開），圈裡飄起青色的魂火（見上面的粒子）
const LINGER_DRAW = { alpha: 0.6, ring: 'rgba(178, 235, 230, 0.7)', dash: [6, 7], spin: 12, wispEvery: 0.18, fadeIn: 0.25 };
export function drawLingerAuras(ctx) {
    for (const a of lingerAuras) {
        if (!inView(a.pos) && !inView({ x: a.pos.x + a.r, y: a.pos.y }) && !inView({ x: a.pos.x - a.r, y: a.pos.y })) continue;
        const k = Math.min(1, (worldTime - a.born) / LINGER_DRAW.fadeIn, (a.until - worldTime) / 0.6);
        ctx.save();
        ctx.globalAlpha = LINGER_DRAW.alpha * k;
        ctx.drawImage(getAuraSprite(a.color, a.r, a.r * 0.2), a.pos.x - a.r, a.pos.y - a.r, a.r * 2, a.r * 2);
        ctx.strokeStyle = LINGER_DRAW.ring; ctx.lineWidth = 2; ctx.setLineDash(LINGER_DRAW.dash);
        ctx.lineDashOffset = -worldTime * LINGER_DRAW.spin;
        ctx.beginPath(); ctx.arc(a.pos.x, a.pos.y, a.r * 0.96, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
function updateParasiteEyes(dt) {
    if (!bl('parasiteEye')) return;
    const R = PARASITE_EYE.range, rSq = R * R;
    for (const m of gameState.monsters) {
        if (!m.isAlive || !(m.parasiteUntil > worldTime)) continue;
        if ((m.parasiteT -= dt) > 0) continue;
        m.parasiteT += PARASITE_EYE.every;
        let best = null, bd = rSq;
        monsterGrid.forEachInRadius(m.pos, R, o => {
            if (o === m || !o.isAlive) return;
            const d = distanceSq(m.pos, o.pos);
            if (d < bd) { bd = d; best = o; }
        });
        if (!best) continue;
        const eye = parasiteEyePos(m);
        gameState.projectiles.push(getProjectileFromPool().init(eye.x, eye.y, best, CONFIG.eyeMonster, m.parasiteDmg));
        m.parasiteBlink = worldTime;
    }
}
function parasiteEyePos(m) { return { x: m.pos.x, y: m.pos.y - m.imageHeight * 0.18 }; }
// 寄生眼：杏仁形眼眶睜開（剛寄生時從一條線張開）、金色虹膜、直立瞳孔（眼睛只有十幾像素，再加反光會跟瞳孔糊成一團）；開火那一下瞇一下
const PARASITE_DRAW = { w: 8, h: 5.5, open: 0.18, blink: 0.12, iris: '#FFD54F', irisDark: '#E0A82E', sclera: '#FFF8E1' };
function drawParasiteEye(ctx, m) {
    const P = PARASITE_DRAW, { x, y } = parasiteEyePos(m);
    const left = m.parasiteUntil - worldTime, open = Math.min(1, (worldTime - m.parasiteAt) / P.open, left / P.open);
    const blink = m.parasiteBlink && worldTime - m.parasiteBlink < P.blink ? 0.45 : 1;
    const h = P.h * open * blink;
    if (h < 0.5) return;
    ctx.save();
    ctx.beginPath(); ctx.moveTo(x - P.w, y); ctx.quadraticCurveTo(x, y - h * 2, x + P.w, y); ctx.quadraticCurveTo(x, y + h * 2, x - P.w, y); ctx.closePath();
    ctx.fillStyle = P.sclera; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = P.irisDark; ctx.beginPath(); ctx.arc(x, y, P.h, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = P.iris; ctx.beginPath(); ctx.arc(x, y, P.h * 0.75, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = SHAPE_OUTLINE; ctx.beginPath(); ctx.ellipse(x, y, 1.3, P.h * 0.75, 0, 0, Math.PI * 2); ctx.fill();    ctx.restore();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
}
// ---------- 稀有祝福「冥鏈」：每隻怨靈連到最近的那隻，鏈上的怪持續受傷 ----------
// 每格重算（怨靈少）；畫的時候用同一份，看到的鏈就是會打人的鏈
export function updateWraithChains(wraiths, dt) {
    const chains = [];
    gameState.wraithChains = chains;
    if (rareLv('wraith') < 1 || wraiths.length < 2) return;
    const seen = new Set(), rSq = WRAITH_CHAIN_RANGE * WRAITH_CHAIN_RANGE;
    for (const w of wraiths) {
        let best = null, bd = rSq;
        for (const o of wraiths) { if (o === w) continue; const d = distanceSq(w.pos, o.pos); if (d < bd) { bd = d; best = o; } }
        if (!best) continue;
        const a = wraiths.indexOf(w), b = wraiths.indexOf(best), key = a < b ? `${a},${b}` : `${b},${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        chains.push([w, best]);
    }
    gameState.chainTick = (gameState.chainTick || 0) + dt;
    if (gameState.chainTick < WRAITH_CHAIN_TICK) return;
    gameState.chainTick -= WRAITH_CHAIN_TICK;
    for (const [a, b] of chains) {
        const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
        const dmg = Math.round((a.explosionDamage() + b.explosionDamage()) / 2 * WRAITH_CHAIN_DPS * WRAITH_CHAIN_TICK);
        const mid = { x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 };
        monsterGrid.forEachTouching(mid, len / 2 + WRAITH_CHAIN_HALF_WIDTH, m => {
            if (!m.isAlive || !touchesBand(a.pos, ux, uy, len, WRAITH_CHAIN_HALF_WIDTH, m)) return false;
            m.takeDamage(dmg);
            if (gameState.particles.length < particleCap()) spawnParticles(m.pos.x, m.pos.y, WRAITH_CHAIN_COLORS.link, 2, 50, 0.3, 2);
            return false;
        });
    }
}
// 冥鏈的樣子：一串青綠色的鏈環，鏈上有一顆顆光點從一頭流到另一頭；外面一層淡淡的光
const WRAITH_CHAIN_COLORS = { glow: 'rgba(77, 182, 172, 0.25)', link: '#80CBC4', light: '#E0F2F1' };
const WRAITH_CHAIN_LINK = 9, WRAITH_CHAIN_FLOW = 60;
// 鏈環（橫的、豎的兩種，長軸朝 +x）先畫成小圖：一條鏈十幾個環、每環兩次描邊，每格重畫太貴
const CHAIN_LINK_RES = 3, CHAIN_LINK_RX = WRAITH_CHAIN_LINK * 0.62, CHAIN_LINK_PAD = 2;
const CHAIN_LINK_BOX = { x0: -CHAIN_LINK_RX - CHAIN_LINK_PAD, y0: -3.4 - CHAIN_LINK_PAD, w: (CHAIN_LINK_RX + CHAIN_LINK_PAD) * 2, h: (3.4 + CHAIN_LINK_PAD) * 2 };
function paintChainLink(g, ry) {
    g.scale(CHAIN_LINK_RES, CHAIN_LINK_RES); g.translate(-CHAIN_LINK_BOX.x0, -CHAIN_LINK_BOX.y0);
    g.strokeStyle = TEXT_OUTLINE; g.lineWidth = 3.5;
    g.beginPath(); g.ellipse(0, 0, CHAIN_LINK_RX, ry, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = WRAITH_CHAIN_COLORS.link; g.lineWidth = 1.8;
    g.beginPath(); g.ellipse(0, 0, CHAIN_LINK_RX, ry, 0, 0, Math.PI * 2); g.stroke();
}
const getChainLinks = [3.4, 1.6].map(ry => spriteOnce(CHAIN_LINK_BOX.w * CHAIN_LINK_RES, CHAIN_LINK_BOX.h * CHAIN_LINK_RES, g => paintChainLink(g, ry)));
function drawWraithChains(ctx) {
    const chains = gameState.wraithChains;
    if (!chains || !chains.length) return;
    ctx.save();
    const base = ctx.getTransform(), links = getChainLinks.map(f => f()), B = CHAIN_LINK_BOX;
    for (const [a, b] of chains) {
        if (!inView(a.pos) && !inView(b.pos)) continue;
        const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
        ctx.lineCap = 'round';
        ctx.strokeStyle = WRAITH_CHAIN_COLORS.glow; ctx.lineWidth = WRAITH_CHAIN_HALF_WIDTH * 2;
        ctx.beginPath(); ctx.moveTo(a.pos.x, a.pos.y); ctx.lineTo(b.pos.x, b.pos.y); ctx.stroke();
        // 鏈環：橢圓一個橫、一個豎地交錯，沿著鏈的方向排
        const ang = Math.atan2(dy, dx);
        for (let s = WRAITH_CHAIN_LINK, i = 0; s < len - WRAITH_CHAIN_LINK / 2; s += WRAITH_CHAIN_LINK, i++) {
            drawImageAt(ctx, base, links[i % 2], a.pos.x + ux * s, a.pos.y + uy * s, ang, 1, B.x0, B.y0, B.w, B.h);
        }
        ctx.setTransform(base);
        // 流動的光點
        ctx.fillStyle = WRAITH_CHAIN_COLORS.light;
        const off = (worldTime * WRAITH_CHAIN_FLOW) % (WRAITH_CHAIN_LINK * 4);
        for (let s = off; s < len; s += WRAITH_CHAIN_LINK * 4) {
            ctx.beginPath(); ctx.arc(a.pos.x + ux * s, a.pos.y + uy * s, 2.2, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.restore();
}
// 魂震：身邊的小怪直接震碎（精英、首領不算小怪，不受影響）。用震碎不用固定傷害：經驗流派每個職業都拿得到，各職業的傷害數字差很多
export function soulShock(pos) {
    monsterGrid.forEachTouching(pos, SOUL_SHOCK_RADIUS, m => {
        if (!m.isAlive || m.isBoss || m.isElite) return false;
        m.currentHealth = 0;
        m.die();
        return false;
    });
    gameState.visualEffects.push(new SoulShockEffect(pos));
}
// 挑釁：被骷髏挑釁的怪到那隻骷髏之間一條骨白色的虛線（看得出這隻怪現在在追誰），快到期時淡掉
const TAUNT_LINE = { color: 'rgba(241, 234, 214, 0.75)', dash: [5, 4], fade: 0.4 };
function drawBoneTaunts(ctx) {
    ctx.save();
    ctx.setLineDash(TAUNT_LINE.dash);
    ctx.lineCap = 'round';
    for (const m of gameState.monsters) {
        const s = m.tauntBy;
        if (!m.isAlive || !(m.tauntT > 0) || !(s instanceof SkeletonWarrior) || !s.isAlive || (!inView(m.pos) && !inView(s.pos))) continue;
        ctx.globalAlpha = Math.min(1, m.tauntT / TAUNT_LINE.fade);
        ctx.beginPath(); ctx.moveTo(m.pos.x, m.pos.y); ctx.lineTo(s.pos.x, s.pos.y);
        ctx.strokeStyle = TEXT_OUTLINE; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = TAUNT_LINE.color; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
}
// 怨嚎：光環裡的怪往外推（首領不吃擊退，見 bosses.js），畫出三道波浪狀的聲波從怨靈往外擴到光環邊緣
export function wraithWail(w) {
    const R = w.slowRadius, W = WRAITH_WAIL;
    monsterGrid.forEachTouching(w.pos, R, m => {
        if (!m.isAlive) return;
        const layers = frostLayers(m);
        m.takeDamage(W.base + layers * W.perFrost);
        // 霜被震碎：冰屑跟著霜的厚度噴
        if (layers >= W.shard && inView(m.pos) && gameState.particles.length < particleCap()) spawnParticles(m.pos.x, m.pos.y - m.radius * 0.3, W.shardColor, Math.ceil(layers / W.shard), 90, 0.35, 2.5);
    });
    if (inView(w.pos)) gameState.visualEffects.push(new WailEffect(w.pos, R));
}
// 聲波：兩圈前後錯開往外擴的波浪環（半徑沿圓周起伏，一看就是「叫聲」不是爆炸），淡青白、越擴越淡。
// 十隻怨靈輪流叫時畫面上同時有好幾組，所以壓淡、只兩圈（三圈、九成不透明時整片是白線，實測截圖）
const WAIL_DRAW = { time: 0.55, rings: 2, lag: 0.14, waves: 9, wobble: 0.06, color: '224, 247, 250', width: 2.6, alpha: 0.6 };
class WailEffect extends TimedEffect {
    constructor(pos, radius) { super(pos, WAIL_DRAW.time); this.radius = radius; this.spin = Math.random() * Math.PI; }
    draw(ctx) {
        if (!this.isAlive) return;
        const W = WAIL_DRAW, age = this.duration - this.life;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < W.rings; i++) {
            const k = (age - i * W.lag) / (this.duration - (W.rings - 1) * W.lag);
            if (k <= 0 || k >= 1) continue;
            const r = this.radius * (1 - (1 - k) ** 2);
            ctx.strokeStyle = `rgba(${W.color}, ${(W.alpha * (1 - k)).toFixed(2)})`;
            ctx.lineWidth = W.width * (1 - k * 0.6);
            ctx.beginPath();
            for (let j = 0; j <= 48; j++) {
                const a = j / 48 * Math.PI * 2, rr = r * (1 + W.wobble * Math.sin(a * W.waves + this.spin + k * 6));
                const px = this.pos.x + Math.cos(a) * rr, py = this.pos.y + Math.sin(a) * rr;
                if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.stroke();
        }
        ctx.restore();
    }
}
// ---------- 寒冥光環（怨靈）：怪身上的霜 ----------
// 腳邊長出一簇冰晶：層數越多，冰晶越多根、越高，整隻怪也越白；剛多結一層時冰晶脹一下，疊滿時冰晶尖端閃光。
// 冰晶只長到怪的小腿肚（tallMax、spreadMax 是大隻的怪和首領的上限）：蓋住整隻的話看不出牠在做什麼，首領的出招動作也被擋住
const FROST_LOOK = {
    tint: '#B3E5FC', strength: 0.8, tintMin: 0.15, tintMax: 0.6,
    light: '#E1F5FE', dark: '#81D4FA', edge: '#0D3B66', shine: '#FFFFFF',
    px: 3, pad: 2, minShards: 2, baseY: 0.46, spread: 0.4, spreadMax: 30, tallMin: 0.2, tallGrow: 0.22, tallMax: 24, outerShrink: 0.45, tilt: 0.5,
    pop: 0.2, popTime: 0.2, glint: 4.5, glintSpeed: 7,
};
// 三種冰晶：寬、高、尖端往哪邊偏（佔寬度的比例）
const FROST_SHARDS = [{ w: 9, h: 22, lean: -0.15 }, { w: 7, h: 17, lean: 0.22 }, { w: 11, h: 26, lean: 0.06 }];
// 一簇最多七根：站在腳邊的哪裡（-1 最左、1 最右），先長出來的排前面；越靠外越矮、越往外倒。畫的時候由外往內，中間的蓋在前面
const FROST_SLOTS = [-0.5, 0.55, -1, 1, 0.08, -0.22, 0.32];
const FROST_DRAW_ORDER = FROST_SLOTS.map((s, i) => i).sort((a, b) => Math.abs(FROST_SLOTS[b]) - Math.abs(FROST_SLOTS[a]));
const frostSprites = spriteCache();
// 一根冰晶：六角柱加尖頂，左半亮面、右半暗面，中間一道稜線，柱身與尖頂交界一圈折線，亮面上一道反光
function frostShardSprite(i) {
    const S = FROST_SHARDS[i], L = FROST_LOOK, P = L.px;
    return frostSprites.get(i) || frostSprites.canvas(i, (S.w + L.pad * 2) * P, (S.h + L.pad * 2) * P, g => {
        const hw = S.w / 2, tip = S.lean * S.w, ridge = tip * 0.5 - hw * 0.15, top = -S.h, lsh = -S.h * 0.55, rsh = -S.h * 0.68;
        const foldX = tip + (ridge - tip) * 0.52, foldY = -S.h * 0.48;
        g.setTransform(P, 0, 0, P, (L.pad + hw) * P, (L.pad + S.h) * P);
        g.lineJoin = 'round'; g.lineCap = 'round';
        g.fillStyle = L.light;
        g.beginPath(); g.moveTo(-hw, 0); g.lineTo(-hw, lsh); g.lineTo(tip, top); g.lineTo(ridge, 0); g.closePath(); g.fill();
        g.fillStyle = L.dark;
        g.beginPath(); g.moveTo(ridge, 0); g.lineTo(tip, top); g.lineTo(hw, rsh); g.lineTo(hw, 0); g.closePath(); g.fill();
        g.strokeStyle = L.edge; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(-hw, 0); g.lineTo(-hw, lsh); g.lineTo(tip, top); g.lineTo(hw, rsh); g.lineTo(hw, 0); g.closePath(); g.stroke();
        g.lineWidth = 0.6;
        g.beginPath(); g.moveTo(tip, top); g.lineTo(ridge, 0); g.moveTo(-hw, lsh); g.lineTo(foldX, foldY); g.lineTo(hw, rsh); g.stroke();
        g.strokeStyle = L.shine; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(-hw * 0.55, lsh * 0.8); g.lineTo(-hw * 0.55, lsh * 0.25); g.stroke();
    });
}
function drawFrost(ctx, m, layers, cap) {
    const L = FROST_LOOK, k = layers / cap, sc = m.drawScale || 1, w = m.imageWidth * sc, h = m.imageHeight * sc, x = m.pos.x, y = m.pos.y;
    ctx.save();
    if (m.image) {
        ctx.globalAlpha = L.tintMin + (L.tintMax - L.tintMin) * k;
        ctx.drawImage(getSprite(m.image, m.imageWidth, m.imageHeight, L.tint, L.strength, m.facingDirection < 0), x - w / 2, y - h / 2, w, h);
        ctx.globalAlpha = 1;
    }
    const n = Math.max(L.minShards, Math.round(FROST_SLOTS.length * k)), baseY = y + h * L.baseY, spread = Math.min(L.spreadMax, w * L.spread);
    const tall = Math.min(L.tallMax, h * (L.tallMin + L.tallGrow * k)) * (1 + L.pop * Math.max(0, 1 - (worldTime - m.frostT) / L.popTime));
    for (const i of FROST_DRAW_ORDER) {
        if (i >= n) continue;
        const slot = FROST_SLOTS[i], v = i % FROST_SHARDS.length, S = FROST_SHARDS[v], s = tall * (1 - L.outerShrink * Math.abs(slot)) / S.h;
        ctx.save();
        ctx.translate(x + slot * spread, baseY);
        ctx.rotate(slot * L.tilt);
        ctx.drawImage(frostShardSprite(v), -(S.w / 2 + L.pad) * s, -(S.h + L.pad) * s, (S.w + L.pad * 2) * s, (S.h + L.pad * 2) * s);
        ctx.restore();
    }
    // 疊滿：最高的兩根尖端各一顆四角星輪流閃
    if (layers >= cap) {
        ctx.fillStyle = L.shine;
        for (const i of [0, 4]) {
            const slot = FROST_SLOTS[i], len = tall * (1 - L.outerShrink * Math.abs(slot)), a = slot * L.tilt;
            const gx = x + slot * spread + Math.sin(a) * len, gy = baseY - Math.cos(a) * len, tw = 0.5 + 0.5 * Math.sin(worldTime * L.glintSpeed + i * 2.1), r = L.glint * (0.5 + 0.5 * tw);
            ctx.globalAlpha = 0.4 + 0.6 * tw;
            ctx.beginPath();
            ctx.moveTo(gx, gy - r); ctx.quadraticCurveTo(gx, gy, gx + r, gy); ctx.quadraticCurveTo(gx, gy, gx, gy + r);
            ctx.quadraticCurveTo(gx, gy, gx - r, gy); ctx.quadraticCurveTo(gx, gy, gx, gy - r);
            ctx.fill();
        }
    }
    ctx.restore();
}
export function drawNecroWorld(ctx) {
    drawSoulEchoes(ctx);
    drawWraithChains(ctx);
    if (bl('frostAura')) {
        const cap = frostCap();
        for (const m of gameState.monsters) if (m.isAlive && m.frost && inView(m.pos)) { const n = frostLayers(m); if (n) drawFrost(ctx, m, n, cap); }
    }
    if (bl('boneTaunt')) drawBoneTaunts(ctx);
    if (bl('parasiteEye')) for (const m of gameState.monsters) if (m.isAlive && m.parasiteUntil > worldTime && inView(m.pos)) drawParasiteEye(ctx, m);
    if (bl('soulRot')) for (const m of gameState.monsters) if (m.isAlive && m.rot > 0 && inView(m.pos)) drawSoulRot(ctx, m);
    if (bl('eyeSweep') || bl('wraithWisp')) for (const s of gameState.summons) {
        if (!s.isAlive || !inView(s.pos)) continue;
        if (s.sweepOn && bl('eyeSweep')) drawEyeSweep(ctx, s);
        if (s.wispA !== undefined && bl('wraithWisp')) drawWraithWisps(ctx, s);
    }
    for (const m of gameState.turned) if (m.isAlive && inView(m.pos)) drawPossessed(ctx, m);
}

// ---------- 四派的第六種卡：破土（骷髏）、觸手（眼魔）、冥火（怨靈）、墓手（死靈術） ----------
// 回傳 range 內離 c 最近的 n 隻活著的怪（近的在前），except 那隻不算
const nearBuf = [];
function nearestMonsters(c, range, n, except = null) {
    const rSq = range * range;
    nearBuf.length = 0;
    monsterGrid.forEachInRadius(c, range, m => {
        if (m === except || !m.isAlive) return;
        const d = distanceSq(c, m.pos);
        if (d <= rSq) nearBuf.push({ m, d });
    });
    nearBuf.sort((a, b) => a.d - b.d);
    return nearBuf.slice(0, n).map(t => t.m);
}

// 破土：骷髏要鑽出來的那隻怪（主角身邊 reach 內最近的）；沒有就回 null，照舊站在主角身邊
export function boneRiseSpot(p) { return nearestMonsters(p.pos, BONE_RISE.reach, 1)[0] || null; }
// 鑽出來那一下：土裂開、骨屑往上噴，一圈的怪挨那隻骷髏一刀的 mult 倍
export function boneRise(s) {
    const R = boneRiseRadius(), c = { x: s.pos.x, y: s.pos.y }, dmg = Math.round(s.attack * BONE_RISE.mult);
    monsterGrid.forEachTouching(c, R, m => { if (m.isAlive) m.takeDamage(dmg); });
    if (!inView(c)) return;
    if (gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new BoneRiseEffect(c, R));
    boneShards(c.x, c.y, 6, 150, 0.55);
}
// 土堆炸開：一圈褐色的土往外翻、地上裂出幾道縫、縫裡透出骨白，中間噴起一團土塊
const BONE_RISE_FX = { time: 0.45, dirt: '#6d4c41', dirtLight: '#a1887f', crack: '#3e2723', bone: '#f1ead6', cracks: 6, clods: 7 };
class BoneRiseEffect extends TimedEffect {
    constructor(pos, r) {
        super(pos, BONE_RISE_FX.time);
        this.r = r;
        this.rot = Math.random() * Math.PI;
        this.clods = Array.from({ length: BONE_RISE_FX.clods }, () => ({ a: Math.random() * Math.PI * 2, v: 0.5 + Math.random() * 0.6, s: 2.5 + Math.random() * 2.5 }));
    }
    draw(ctx) {
        const F = BONE_RISE_FX, k = 1 - this.life / this.duration, { x, y } = this.pos, r = this.r;
        const fade = Math.min(1, (1 - k) * 2.5);
        ctx.save();
        ctx.globalAlpha = fade;
        // 地上的裂縫：從中間往外裂，先裂到圈邊再淡掉
        const grow = Math.min(1, k * 3);
        ctx.lineCap = 'round';
        for (let i = 0; i < F.cracks; i++) {
            const a = this.rot + i * Math.PI * 2 / F.cracks, L = r * (0.75 + (i % 2) * 0.25) * grow;
            const mx = x + Math.cos(a + 0.25) * L * 0.5, my = y + Math.sin(a + 0.25) * L * 0.5 * 0.45;
            const ex = x + Math.cos(a) * L, ey = y + Math.sin(a) * L * 0.45;
            for (const [c, w] of [[F.crack, 4], [F.bone, 1.4]]) {
                ctx.strokeStyle = c; ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(mx, my); ctx.lineTo(ex, ey); ctx.stroke();
            }
        }
        // 往外翻的土環
        const rr = r * (0.35 + 0.65 * Math.min(1, k * 2));
        ctx.lineWidth = 7 * (1 - k) + 2;
        ctx.strokeStyle = SHAPE_OUTLINE;
        ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 5 * (1 - k) + 1;
        ctx.strokeStyle = F.dirtLight;
        ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        // 噴起來的土塊：拋物線往上再落下
        for (const c of this.clods) {
            const d = r * 0.8 * c.v * k, h = Math.sin(Math.min(1, k * 1.3) * Math.PI) * 26 * c.v;
            const cx = x + Math.cos(c.a) * d, cy = y + Math.sin(c.a) * d * 0.45 - h;
            ctx.fillStyle = F.dirt; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(cx, cy, c.s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// 觸手：從被打中的那隻怪身上伸出觸手，抽打身邊最近的幾隻；身邊沒別隻就抽牠自己一下
const TENTACLE_FX = { time: 0.36, hitAt: 0.14, body: '#00796b', light: '#4db6ac', sucker: '#e0f2f1', width: 9, curl: 0.35 };
export function eyeTentacle(eye, src) {
    const c = { x: src.pos.x, y: src.pos.y };
    const list = nearestMonsters(c, EYE_TENTACLE.reach, bl('eyeTentacle'), src);
    if (!list.length) { if (!src.isAlive) return; list.push(src); }
    const dmg = Math.round(eye.attack * EYE_TENTACLE.share);
    for (const m of list) {
        if (inView(c) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new TentacleEffect(c, m, m === src));
        afterDelay(TENTACLE_FX.hitAt, () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            eye.onHit(m, true);
        });
    }
}
// 一條往目標彎過去的觸手：根部粗、尖端細，伸出去 → 抽下去 → 縮回來；一排淺色吸盤沿著內側。
// 抽自己那一下（單挑首領）是從牠身側往上捲一圈再拍回身上
class TentacleEffect extends TimedEffect {
    constructor(from, target, self) {
        super(from, TENTACLE_FX.time);
        this.target = target;
        this.end = { x: target.pos.x, y: target.pos.y };
        this.self = self;
        this.side = Math.random() < 0.5 ? -1 : 1;
    }
    draw(ctx) {
        const F = TENTACLE_FX, k = 1 - this.life / this.duration;
        if (this.target.isAlive) { this.end.x = this.target.pos.x; this.end.y = this.target.pos.y; }
        // 0 → hitAt 伸出去，之後停一下再縮回
        const hitK = F.hitAt / F.time, ext = k < hitK ? k / hitK : Math.max(0, 1 - (k - hitK - 0.2) / (1 - hitK - 0.2));
        if (ext <= 0) return;
        const { x: sx, y: sy } = this.pos;
        let ex = this.end.x, ey = this.end.y - 8;
        if (this.self) { ex = sx + this.side * 34; ey = sy - 30; }
        const dx = ex - sx, dy = ey - sy, len = Math.hypot(dx, dy) || 1, nx = -dy / len * this.side, ny = dx / len * this.side;
        // 彎的控制點：伸出去時彎得多，抽下去那一下拉直
        const bend = len * F.curl * (k < hitK ? 1.2 - ext * 0.6 : 0.6);
        const cx = sx + dx * 0.5 + nx * bend, cy = sy + dy * 0.5 + ny * bend;
        const pt = t => ({ x: (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * cx + t * t * ex, y: (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * cy + t * t * ey });
        const N = 14, pts = [];
        for (let i = 0; i <= N; i++) pts.push(pt(i / N * ext));
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // 一段一段畫、越往尖端越細：先描深色外框，再上身體色、上緣一道亮色
        for (const [col, extra] of [[SHAPE_OUTLINE, 3.5], [F.body, 0], [F.light, -F.width * 0.55]]) {
            ctx.strokeStyle = col;
            for (let i = 0; i < N; i++) {
                const w = F.width * (1 - i / N * 0.8) + extra;
                if (w <= 0.5) continue;
                ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y - (col === F.light ? F.width * 0.18 : 0)); ctx.lineTo(pts[i + 1].x, pts[i + 1].y - (col === F.light ? F.width * 0.18 : 0)); ctx.stroke();
            }
        }
        // 吸盤：沿著內側一排小圓
        ctx.fillStyle = F.sucker; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (let i = 2; i < N; i += 2) {
            const a = pts[i], b = pts[i + 1], tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const ox = -(b.y - a.y) / tl * this.side * F.width * 0.3, oy = (b.x - a.x) / tl * this.side * F.width * 0.3;
            ctx.beginPath(); ctx.arc(a.x + ox, a.y + oy, Math.max(1, F.width * 0.22 * (1 - i / N * 0.7)), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        // 抽中那一下：尖端迸一圈
        if (k >= hitK && k < hitK + 0.25) {
            const g = (k - hitK) / 0.25, tip = pts[N];
            ctx.globalAlpha = 1 - g;
            ctx.strokeStyle = F.sucker; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.ellipse(tip.x, tip.y, 6 + g * 14, (6 + g * 14) * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}

// 冥火：怪被光環碰到時記下時間（怨靈、殘魂、怨骨的光環都算），倒下時還在 window 內就炸
export function markPyre(m) { if (bl('wraithPyre')) m.auraUntil = worldTime + WRAITH_PYRE.window; }
export function pyreOnKill(m) {
    if (!bl('wraithPyre') || !(m.auraUntil > worldTime)) return;
    const W = CONFIG.wraith, unit = gameState.units.Wraith;
    const boom = W.explosionBaseDamage * (1 + (unit ? unit.level : 0) * W.upgradeBonus);
    const R = wraithPyreRadius(), c = { x: m.pos.x, y: m.pos.y }, dmg = Math.round(boom * WRAITH_PYRE.share);
    // 冥火擴到碰到身體才挨：連鎖一隻接一隻往外炸，看得出是一路傳過去的
    monsterGrid.forEachTouching(c, R, o => {
        if (o.isAlive) afterDelay(PYRE_FX.reach * Math.min(1, Math.sqrt(distanceSq(c, o.pos)) / R), () => { if (o.isAlive) o.takeDamage(dmg); });
    });
    if (inView(c) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new PyreEffect(c, R));
}
// 一團青色的冥火從倒下的地方竄起：腳下一圈火環往外擴，中間幾條火舌往上竄、尖端搖晃，最後化成飄散的魂火
const PYRE_FX = { time: 0.55, reach: 0.18, outer: '#26a69a', mid: '#80cbc4', core: '#e0f7fa', ring: '#b2ebf2' };
// 一團火的輪廓：圓底、三個火尖（中間最高），兩側的尖跟著 sway 搖
function pyreFlamePath(ctx, x, y, W, H, sway) {
    ctx.beginPath();
    ctx.moveTo(x - W, y - H * 0.05);
    ctx.quadraticCurveTo(x - W * 1.05, y - H * 0.4, x - W * 0.55 + sway, y - H * 0.62);
    ctx.quadraticCurveTo(x - W * 0.4, y - H * 0.45, x - W * 0.22, y - H * 0.5);
    ctx.quadraticCurveTo(x - W * 0.35, y - H * 0.85, x + sway * 0.6, y - H);
    ctx.quadraticCurveTo(x + W * 0.35, y - H * 0.85, x + W * 0.22, y - H * 0.5);
    ctx.quadraticCurveTo(x + W * 0.4, y - H * 0.45, x + W * 0.55 - sway, y - H * 0.6);
    ctx.quadraticCurveTo(x + W * 1.05, y - H * 0.4, x + W, y - H * 0.05);
    ctx.quadraticCurveTo(x, y + H * 0.2, x - W, y - H * 0.05);
    ctx.closePath();
}
class PyreEffect extends TimedEffect {
    constructor(pos, r) {
        super(pos, PYRE_FX.time);
        this.r = r;
        this.seed = Math.random() * 10;
    }
    draw(ctx) {
        const F = PYRE_FX, k = 1 - this.life / this.duration, { x, y } = this.pos, r = this.r;
        ctx.save();
        // 腳下的火環：reach 秒擴到圈邊（跟傷害同步），之後淡掉
        const rk = Math.min(1, k * F.time / F.reach), rr = r * rk;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = 'rgba(38, 166, 154, 0.25)';
        ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = F.ring;
        ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        // 一團火：先竄高再縮回去，外層描邊、裡面兩層越來越亮
        const H = Math.sin(Math.min(1, k * 1.6) * Math.PI) * (30 + r * 0.6), W = 10 + r * 0.22;
        if (H > 2) {
            ctx.globalAlpha = Math.min(1, (1 - k) * 2);
            const sway = Math.sin(this.seed + k * 14) * 4;
            ctx.lineJoin = 'round';
            pyreFlamePath(ctx, x, y, W, H, sway);
            ctx.fillStyle = F.outer; ctx.fill();
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3; ctx.stroke();
            pyreFlamePath(ctx, x, y, W * 0.66, H * 0.74, sway * 0.7);
            ctx.fillStyle = F.mid; ctx.fill();
            pyreFlamePath(ctx, x, y, W * 0.36, H * 0.46, sway * 0.4);
            ctx.fillStyle = F.core; ctx.fill();
        }
        ctx.restore();
    }
}

// 墓手：法杖射程內最近的幾隻怪腳下伸出骷髏手，抓住 hold 秒（首領跳免疫，照樣挨那一下）
export function graveHands(p) {
    const list = nearestMonsters(p.pos, mageBoltRange(), bl('graveHands'));
    const dmg = Math.round(mageBoltDamage() * GRAVE_HANDS.mult);
    for (const m of list) {
        if (inView(m.pos)) gameState.visualEffects.push(new GraveHandEffect(m));
        afterDelay(HAND_FX.grabAt, () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (m.isAlive) m.stun(GRAVE_HANDS.hold, { stars: false });
            spawnParticles(m.pos.x, m.pos.y + m.radius * 0.5, HAND_FX.soul, 5, 50, 0.35, 2);
        });
    }
}
// 一隻骨白的骷髏手從地上的土堆伸出來、五指張開，抓住那隻怪的腳就握緊；手腕一圈魂火青（死靈術的顏色），抓住的那段時間跟著怪，最後縮回土裡
const HAND_FX = { grabAt: 0.18, bone: '#f1ead6', boneDark: '#c9b78f', dirt: '#5d4037', soul: '#7FF0F0', rise: 22 };
class GraveHandEffect extends TimedEffect {
    constructor(m) {
        super(m.pos, HAND_FX.grabAt + GRAVE_HANDS.hold);
        this.m = m;
        this.dir = Math.random() < 0.5 ? -1 : 1;
    }
    draw(ctx) {
        const F = HAND_FX, t = this.duration - this.life;
        if (this.m.isAlive) { this.pos.x = this.m.pos.x; this.pos.y = this.m.pos.y; }
        const foot = this.pos.y + (this.m.radius || 10) * 0.7, x = this.pos.x;
        // 伸出來（0 → grabAt）、握著、最後 0.2 秒縮回去
        const up = t < F.grabAt ? t / F.grabAt : Math.min(1, this.life / 0.2);
        const grip = t < F.grabAt ? 0 : Math.min(1, (t - F.grabAt) / 0.08);
        const s = 1;
        ctx.save();
        // 土堆
        ctx.fillStyle = F.dirt; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, foot + 3, 15, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // 手臂：從土裡往上，手腕一圈魂火
        const wristY = foot - F.rise * up * s, wx = x + this.dir * 4;
        for (const [c, w] of [[SHAPE_OUTLINE, 8], [F.bone, 4.5]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x + this.dir * 7, foot + 2); ctx.lineTo(wx, wristY); ctx.stroke(); }
        ctx.strokeStyle = F.soul; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(wx, wristY + 4, 5, 2, 0, 0, Math.PI * 2); ctx.stroke();
        // 手掌＋五指：張開時往外翻，握緊時往牠的腳收
        ctx.fillStyle = F.bone; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(wx, wristY - 3, 5.5, 4.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        for (let i = 0; i < 5; i++) {
            const spread = (i - 2) * 0.42, a = -Math.PI / 2 + spread * (1 - grip * 0.55), L = (i === 0 || i === 4 ? 7 : 9) * up;
            const bx = wx + Math.cos(a) * 4, by = wristY - 3 + Math.sin(a) * 4;
            const kx = bx + Math.cos(a) * L * 0.55, ky = by + Math.sin(a) * L * 0.55;
            const ca = a + (grip * 1.4) * (spread >= 0 ? 1 : -1) * (i === 2 ? 0.3 : 1);
            const tx = kx + Math.cos(ca) * L * 0.5, ty = ky + Math.sin(ca) * L * 0.5;
            for (const [c, w] of [[SHAPE_OUTLINE, 4.2], [F.bone, 2.2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(kx, ky); ctx.lineTo(tx, ty); ctx.stroke(); }
            ctx.fillStyle = F.boneDark; ctx.beginPath(); ctx.arc(kx, ky, 1.3, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }
}

// ---------- 第七種卡：骨槍（骷髏）、掃視（眼魔）、鬼火（怨靈）；穿魂（死靈術）在 Projectile.pierceFrom ----------
export function boneLance(s, t, dmg) {
    const L = BONE_LANCE, n = boneLanceCount(), base = Math.atan2(t.pos.y - s.pos.y, t.pos.x - s.pos.x), d = Math.round(dmg * L.mult), c = { x: s.pos.x, y: s.pos.y };
    const see = inView(c) && gameState.visualEffects.length < ambientEffectCap();
    for (let i = 0; i < n; i++) {
        const a = base + Math.ceil(i / 2) * L.fan * (i % 2 ? 1 : -1), ux = Math.cos(a), uy = Math.sin(a);
        monsterGrid.forEachTouching({ x: c.x + ux * L.reach / 2, y: c.y + uy * L.reach / 2 }, L.reach / 2 + L.half, m => {
            if (m.isAlive && touchesBand(c, ux, uy, L.reach, L.half, m)) m.takeDamage(d);
        });
        if (see) gameState.visualEffects.push(new BoneLanceEffect(c, a));
    }
}
// 骨槍：一根象牙白的骨頭從骷髏身前刺出去（深色描邊、一節一節的骨節鼓起、尖端削尖、上緣一道亮邊），刺到底停一下再縮回、淡掉
const BONE_LANCE_FX = { out: 0.08, hold: 0.06, back: 0.14, from: 10, w: 3.6, joint: 18, knob: 1.8, tip: 9, bone: '#f1ead6', dark: '#c9b78f', light: '#fffdf5' };
class BoneLanceEffect extends TimedEffect {
    constructor(c, a) { const F = BONE_LANCE_FX; super(c, F.out + F.hold + F.back); this.a = a; }
    draw(ctx) {
        const F = BONE_LANCE_FX, age = this.duration - this.life;
        const k = age < F.out ? age / F.out : age < F.out + F.hold ? 1 : 1 - (age - F.out - F.hold) / F.back;
        const L = (BONE_LANCE.reach - F.from) * k;
        if (L < F.tip) return;
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y - 6); ctx.rotate(this.a);
        ctx.globalAlpha = Math.min(1, k * 1.5);
        const x0 = F.from, x1 = F.from + L - F.tip, w = F.w;
        ctx.fillStyle = F.bone; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.lineJoin = 'round';
        // 骨身＋骨節：每 joint 一節，節上下各鼓一點
        ctx.beginPath(); ctx.moveTo(x0, -w);
        for (let x = x0 + F.joint; x < x1; x += F.joint) { ctx.lineTo(x - 3, -w); ctx.quadraticCurveTo(x, -w - F.knob * 2, x + 3, -w); }
        ctx.lineTo(x1, -w); ctx.lineTo(x1 + F.tip, 0); ctx.lineTo(x1, w);
        for (let x = x1 - ((x1 - x0) % F.joint || F.joint); x > x0; x -= F.joint) { ctx.lineTo(x + 3, w); ctx.quadraticCurveTo(x, w + F.knob * 2, x - 3, w); }
        ctx.lineTo(x0, w); ctx.quadraticCurveTo(x0 - 4, 0, x0, -w); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.strokeStyle = F.dark; ctx.lineWidth = 1.2;
        for (let x = x0 + F.joint; x < x1; x += F.joint) { ctx.beginPath(); ctx.moveTo(x, -w + 0.8); ctx.lineTo(x, w - 0.8); ctx.stroke(); }
        ctx.strokeStyle = F.light; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(x0 + 2, -w * 0.4); ctx.lineTo(x1 + F.tip * 0.5, -w * 0.15); ctx.stroke();
        ctx.restore();
    }
}

// 掃視：視線繞著眼魔轉；身邊有怪才睜開（sweepOn，畫的時候讀）
export function eyeSweep(e, dt) {
    const S = EYE_SWEEP;
    e.sweepA = (e.sweepA ?? Math.random() * Math.PI * 2) + S.spin * dt;
    if ((e.sweepT = (e.sweepT ?? Math.random() * S.tick) - dt) > 0) return;
    e.sweepT += S.tick;
    e.sweepOn = monsterGrid.anyWithinShared(e.pos, S.reach);
    if (!e.sweepOn) return;
    const n = eyeSweepCount(), dmg = Math.round(e.attack * S.share), c = eyeSweepOrigin(e);
    for (let i = 0; i < n; i++) {
        const a = e.sweepA + i * Math.PI * 2 / n, ux = Math.cos(a), uy = Math.sin(a);
        monsterGrid.forEachTouching({ x: c.x + ux * S.reach / 2, y: c.y + uy * S.reach / 2 }, S.reach / 2 + S.half, m => {
            if (m.isAlive && touchesBand(c, ux, uy, S.reach, S.half, m)) m.takeDamage(dmg);
        });
    }
}
function eyeSweepOrigin(e) { return { x: e.pos.x, y: e.pos.y - e.imageHeight * EYE_SWEEP_EYE_Y }; }
// 視線的樣子：從眼魔的眼睛射出一道金黃的光（深色描邊、中間白芯，根部粗、尾端細），轉過的地方留一片淡淡的扇形殘光，尾端一團光
const EYE_SWEEP_EYE_Y = 0.08;
const EYE_SWEEP_FX = { root: 3.6, tail: 1.2, trail: 0.3, glow: '#FFC400', core: '#FFF8E1', trailColor: 'rgba(255, 213, 79, 0.09)', end: 14 };
// 一道視線（朝 +x、從眼睛中心射出）連同掃過的扇形殘影、尾端光點先畫成一張圖：
// 眼魔多、視線多的時候每格幾十片半透明大扇形加三層光束，每格重畫路徑太貴
// 大小看 EYE_SWEEP.reach（blessings.js 比這裡晚載入），第一次畫的時候才算、才建
const SWEEP_SPRITE_RES = 2;
let sweepBox = null, getSweepBeamOnce = null;
function getSweepBeam() {
    if (!getSweepBeamOnce) {
        const F = EYE_SWEEP_FX, R = EYE_SWEEP.reach, pad = 1;
        const x0 = -F.root * 1.6 - pad, y0 = -R * Math.sin(F.trail) - pad, y1 = Math.max(F.root * 1.6, F.end / 2) + pad;
        const B = sweepBox = { x0, y0, w: R + F.end / 2 + pad - x0, h: y1 - y0 };
        // 光點那張先建好：貼圖重畫時照建立的先後順序，它得比視線那張先畫好
        const glow = getGlowSprite(F.glow);
        getSweepBeamOnce = spriteOnce(B.w * SWEEP_SPRITE_RES, B.h * SWEEP_SPRITE_RES, g => {
            g.scale(SWEEP_SPRITE_RES, SWEEP_SPRITE_RES); g.translate(-B.x0, -B.y0);
            g.fillStyle = F.trailColor;
            g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, -F.trail, 0); g.closePath(); g.fill();
            for (const [col, k] of [[SHAPE_OUTLINE, 1.6], [F.glow, 1], [F.core, 0.4]]) {
                g.fillStyle = col;
                g.beginPath(); g.moveTo(0, F.root * k); g.lineTo(R, F.tail * k); g.lineTo(R, -F.tail * k); g.lineTo(0, -F.root * k); g.closePath(); g.fill();
            }
            g.globalAlpha = 0.8;
            g.drawImage(glow, R - F.end / 2, -F.end / 2, F.end, F.end);
        });
    }
    return getSweepBeamOnce();
}
function drawEyeSweep(ctx, e) {
    const n = eyeSweepCount(), c = eyeSweepOrigin(e), img = getSweepBeam(), B = sweepBox, base = ctx.getTransform();
    for (let i = 0; i < n; i++) drawImageAt(ctx, base, img, c.x, c.y, e.sweepA + i * Math.PI * 2 / n, 1, B.x0, B.y0, B.w, B.h);
    ctx.setTransform(base);
}

// 鬼火：繞著怨靈轉（wispA），每 tick 秒燒一次碰到的怪
export function wraithWisps(w, dt) {
    const S = WRAITH_WISP;
    w.wispA = (w.wispA ?? Math.random() * Math.PI * 2) + S.spin * dt;
    if ((w.wispT = (w.wispT ?? Math.random() * S.tick) - dt) > 0) return;
    w.wispT += S.tick;
    const n = wraithWispCount(), R = w.slowRadius * S.ring, dmg = Math.round(w.auraDamage() * S.mult);
    for (let i = 0; i < n; i++) {
        const a = w.wispA + i * Math.PI * 2 / n;
        monsterGrid.forEachTouching({ x: w.pos.x + Math.cos(a) * R, y: w.pos.y + Math.sin(a) * R }, S.r, m => {
            if (!m.isAlive) return;
            markPyre(m);
            m.takeDamage(dmg);
        });
    }
}
// 鬼火的樣子：一團青色的火苗（深色描邊、白芯，火尖朝轉的反方向甩），身後兩團越來越小越淡的殘影
const WISP_FX = { size: 9, trail: 2, gap: 0.22, body: '#4DD0E1', core: '#E0F7FA', glow: '#7FF0F0' };
// 一團魂火（尾巴朝 +x、大小 WISP_FX.size）連同底下的光暈先畫成小圖，頭和兩個殘影各一張（透明度也畫進去）：
// 每隻怨靈幾團、每團還拖兩個殘影，每格重畫路徑、切透明度太貴。
// 頭：有描邊、有亮芯；殘影：只有本體顏色，越後面越淡。光暈是圓的，跟著轉看不出差別
const WISP_SPRITE_RES = 3, WISP_PAD = 1.5, WISP_GLOW = 1.6;  // 光暈半徑是火苗大小的幾倍
const wispGlowAlpha = j => (j ? 0.35 / j : 0.6), wispBodyAlpha = j => (j ? 0.45 / j : 1);
const WISP_BOX = (() => {
    const s = WISP_FX.size, x0 = -s * WISP_GLOW - WISP_PAD, y0 = x0;
    return { x0, y0, w: Math.max(s * 2, s * WISP_GLOW) + WISP_PAD - x0, h: -y0 * 2 };
})();
const WISP_LEVELS = Array.from({ length: WISP_FX.trail + 1 }, (_, j) => spriteOnce(WISP_BOX.w * WISP_SPRITE_RES, WISP_BOX.h * WISP_SPRITE_RES, g => {
    const S = WISP_FX.size * WISP_GLOW;
    g.scale(WISP_SPRITE_RES, WISP_SPRITE_RES); g.translate(-WISP_BOX.x0, -WISP_BOX.y0);
    g.globalAlpha = wispGlowAlpha(j);
    g.drawImage(getGlowSprite(WISP_FX.glow), -S, -S, S * 2, S * 2);
    g.globalAlpha = wispBodyAlpha(j);
    paintWisp(g, j === 0);
}));
// 光暈那張先建好：貼圖重畫時照建立的先後順序，它得比這幾張先畫好
function wispLevel(j) { getGlowSprite(WISP_FX.glow); return WISP_LEVELS[j](); }
// 再事先轉好 WISP_DIRS 個方向（殘影的縮小也畫進去），畫的時候挑最近的方向直接貼，不在畫的時候旋轉：
// 旋轉後貼圖每個像素都要重新取樣，12 隻怨靈各 7 團鬼火一格就要 3 毫秒（同魂彈的 BOLT_DIRECTIONS）
const WISP_DIRS = 32, wispScale = j => 1 - j * 0.28;
const WISP_REACH = Math.hypot(Math.max(-WISP_BOX.x0, WISP_BOX.x0 + WISP_BOX.w), -WISP_BOX.y0);  // 火苗中心到圖框最遠的角
const wispDirSprites = spriteCache();
function wispSprite(j, a) {
    const i = ((Math.round(a / (Math.PI * 2) * WISP_DIRS) % WISP_DIRS) + WISP_DIRS) % WISP_DIRS, key = j * WISP_DIRS + i;
    const c = wispDirSprites.get(key);
    if (c) return c;
    const src = wispLevel(j), k = wispScale(j), B = WISP_BOX, R = WISP_SPRITE_RES, side = Math.ceil(WISP_REACH * 2 * k * R), ang = i / WISP_DIRS * Math.PI * 2;
    return wispDirSprites.canvas(key, side, side, g => {
        g.translate(side / 2, side / 2); g.rotate(ang); g.scale(k, k);
        g.drawImage(src, B.x0 * R, B.y0 * R, B.w * R, B.h * R);
    });
}
function paintWisp(g, head) {
    const F = WISP_FX, s = F.size;
    g.lineJoin = 'round';
    g.fillStyle = F.body; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, s * 0.7, Math.PI / 2, -Math.PI / 2);
    g.quadraticCurveTo(s * 1.2, -s * 0.4, s * 2, 0);
    g.closePath();
    g.fill();
    if (!head) return;
    g.stroke();
    g.fillStyle = F.core; g.beginPath(); g.arc(0, 0, s * 0.32, 0, Math.PI * 2); g.fill();
}
function drawWraithWisps(ctx, w) {
    const S = WRAITH_WISP, F = WISP_FX, n = wraithWispCount(), R = w.slowRadius * S.ring;
    for (let i = 0; i < n; i++) {
        const a0 = w.wispA + i * Math.PI * 2 / n;
        for (let j = F.trail; j >= 0; j--) {
            const a = a0 - j * F.gap, x = w.pos.x + Math.cos(a) * R, y = w.pos.y + Math.sin(a) * R;
            const sp = wispSprite(j, a - Math.PI / 2), half = sp.width / WISP_SPRITE_RES / 2;
            ctx.drawImage(sp, x - half, y - half, half * 2, half * 2);
        }
    }
}

// ---------- 魂蝕（死靈術）：魂彈打中同一隻怪疊層，疊滿炸開 ----------
// 層數畫成怪腳下一圈青色的格子（一格一格亮，數得出還差幾層），滿了整隻怪炸出一團魂火
const SOUL_ROT_RING = { pad: 5, squash: 0.45, gap: 0.35, width: 3, dim: 'rgba(0, 96, 100, 0.55)', lit: '#7FF0F0' };
const SOUL_ROT_BURST = { r0: 6, r1: 38, life: 0.35, width: 6, sparks: 16 };
function soulRotHit(m, dmg) {
    m.rot = (m.rot || 0) + 1;
    if (m.rot < SOUL_ROT.stacks) return;
    m.rot = 0;
    const { x, y } = m.pos;
    m.takeDamage(dmg * soulRotMult());
    addWorldFx({ kind: 'ring', x, y, r0: SOUL_ROT_BURST.r0, r1: SOUL_ROT_BURST.r1, life: SOUL_ROT_BURST.life, color: SOUL_BOLT_GLOW, width: SOUL_ROT_BURST.width });
    soulBoltBurst({ x, y });
    spawnParticles(x, y, SOUL_BOLT_GLOW, SOUL_ROT_BURST.sparks, 150, 0.45, 3);
    Sfx.play('pulse');
}
function drawSoulRot(ctx, m) {
    const R = SOUL_ROT_RING, rx = m.radius + R.pad, ry = rx * R.squash, n = SOUL_ROT.stacks;
    const cx = m.pos.x, cy = m.pos.y + m.radius * 0.6, step = Math.PI * 2 / n;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = R.width;
    for (let i = 0; i < n; i++) {
        const s = Math.PI / 2 + i * step + R.gap / 2, e = s + step - R.gap;
        ctx.strokeStyle = i < m.rot ? R.lit : R.dim;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, s, e); ctx.stroke();
    }
    ctx.restore();
}

// ---------- 稀有祝福「魂彈分裂」：魂彈命中時分裂出小魂彈 ----------
export const soulSplitOwner = { healFromDamage() {}, onHit: (m) => soulSplit(m) };
function soulSplit(m) {
    const near = [], rSq = RES_SOUL_SPLIT_RANGE * RES_SOUL_SPLIT_RANGE;
    monsterGrid.forEachInRadius(m.pos, RES_SOUL_SPLIT_RANGE, o => { if (o !== m && o.isAlive && !o.stealthed && distanceSq(o.pos, m.pos) <= rSq) near.push(o); });
    if (!near.length) return;
    near.sort((a, b) => distanceSq(a.pos, m.pos) - distanceSq(b.pos, m.pos));
    for (let i = 0; i < Math.min(RES_SOUL_SPLIT, near.length); i++) fireSoulBolt(m.pos, near[i], RES_SOUL_SPLIT_SHARE);
    spawnParticles(m.pos.x, m.pos.y, SOUL_BOLT_GLOW, 6, 80, 0.3, 2);
}
export function mageBoltDamage() { return heroStrike(CONFIG.player.boltDamage); }
export function mageBoltRange() { return CONFIG.player.boltRange; }
// 傳說「噬魂」：魂彈打中一隻，法師回一點血
function soulLeechHeal() {
    const p = gameState.player;
    if (p) p.heal(p.maxHealth * SOUL_LEECH_HP);
}
// 一發追蹤的法師魂彈（魂彈分裂用；不再分裂）
export function fireSoulBolt(from, target, share = 1) {
    if (!target || !target.isAlive) return;
    const pr = getProjectileFromPool();
    pr.init(from.x, from.y, target, CONFIG.player.bolt, mageBoltDamage() * share, null, 0, false);
    pr.homing = true;
    pr.mage = true;
    gameState.projectiles.push(pr);
}

// ---------- 骨盾（死靈術）：身邊繞著幾面骨盾，每面擋掉一次傷害，碎了慢慢長回來 ----------
// 三根骨頭綁成的鳶形盾（骷髏流派的「舉盾」是一面嵌骷髏頭的圓盾，堅甲是盾上打叉，形狀分得開）。
// 繞到主角背後的那幾面畫在主角底下，看得出是一圈繞著轉
const BONE_WARD = { orbit: 34, squash: 0.5, lift: 0.15, spin: 2.2, size: 19, depth: 0.18, popShards: 8, popSparks: 8, growSparks: 6, orbitAlpha: 0.3, px: 4 };
const BONE_WARD_COLORS = { face: '#EFE6CC', rim: '#C9B78F', bone: '#FFFDF5', light: '#F1EAD6' };
const BONE_WARD_GRID = 24;   // 盾畫在 24×24 的格子裡，再放大 BONE_WARD.px 倍
const getBoneWardSprite = spriteOnce(BONE_WARD_GRID * BONE_WARD.px, BONE_WARD_GRID * BONE_WARD.px, g => {
    const S = BONE_WARD_GRID, P = BONE_WARD.px;
    g.scale(P, P); g.translate(S / 2, S / 2);
    g.lineJoin = 'round'; g.lineCap = 'round';
    const heater = (k) => {
        g.beginPath();
        g.moveTo(-9 * k, -9 * k); g.lineTo(9 * k, -9 * k);
        g.lineTo(9 * k, -1 * k); g.bezierCurveTo(9 * k, 5 * k, 4 * k, 9 * k, 0, 11 * k);
        g.bezierCurveTo(-4 * k, 9 * k, -9 * k, 5 * k, -9 * k, -1 * k);
        g.closePath();
    };
    g.fillStyle = BONE_WARD_COLORS.rim; g.strokeStyle = TEXT_OUTLINE; g.lineWidth = 1.6;
    heater(1); g.fill(); g.stroke();
    g.fillStyle = BONE_WARD_COLORS.face;
    heater(0.74); g.fill();
    // 盾面是三根直的骨頭並排綁成的：骨幹＋上端的骨節（中間那根最長，順著盾尖）
    for (const [x, y1] of [[-4.2, 4], [0, 7.5], [4.2, 4]]) {
        g.strokeStyle = TEXT_OUTLINE; g.lineWidth = 3.4;
        g.beginPath(); g.moveTo(x, -5.5); g.lineTo(x, y1); g.stroke();
        g.strokeStyle = BONE_WARD_COLORS.bone; g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(x, -5.5); g.lineTo(x, y1); g.stroke();
        g.fillStyle = BONE_WARD_COLORS.bone; g.strokeStyle = TEXT_OUTLINE; g.lineWidth = 0.9;
        for (const dx of [-1.2, 1.2]) { g.beginPath(); g.arc(x + dx, -5.8, 1.3, 0, Math.PI * 2); g.fill(); g.stroke(); }
    }
    // 左上一點亮面
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.beginPath(); g.ellipse(-5, -5.5, 2.2, 1.2, -0.4, 0, Math.PI * 2); g.fill();
});
function boneWardSpot(p, i, n) {
    const a = worldTime * BONE_WARD.spin + i / n * Math.PI * 2;
    return {
        a,
        x: p.pos.x + Math.cos(a) * BONE_WARD.orbit,
        y: p.pos.y - p.imageHeight * BONE_WARD.lift + Math.sin(a) * BONE_WARD.orbit * BONE_WARD.squash,
    };
}
// 骨盾記在主角身上：首領戰打完會換一個新的主角，要照進場前的樣子還回去（core-design 第 10 條），不然碎掉的會當場補滿
export function saveBoneWard() { const p = gameState.player; return { ward: p.ward || 0, wardMax: p.wardMax || 0, wardGrow: p.wardGrow || [] }; }
export function loadBoneWard(data) { const p = gameState.player; p.ward = data.ward || 0; p.wardMax = data.wardMax || 0; p.wardGrow = data.wardGrow || []; }
export function updateBoneWard(p, dt) {
    const max = bl('boneWard');
    if (!max) return;
    // 剛選到這張（上限變多）：當場多一團，選了就看得到
    if (max > (p.wardMax || 0)) { p.ward = (p.ward || 0) + max - (p.wardMax || 0); p.wardMax = max; }
    // 每面碎掉的各自計時，BONE_WARD_REGROW 秒後長回來（照卡面，不排隊）
    const grow = p.wardGrow || (p.wardGrow = []);
    for (let i = 0; i < grow.length; i++) grow[i] += dt;
    while (grow.length && grow[0] >= BONE_WARD_REGROW) {
        grow.shift();
        p.ward++;
        const s = boneWardSpot(p, p.ward - 1, p.ward);
        spawnParticles(s.x, s.y, BONE_WARD_COLORS.light, BONE_WARD.growSparks, 50, 0.4, 2);
    }
}
export function blockWithBoneWard(p) {
    if (!(p.ward > 0)) return false;
    const s = boneWardSpot(p, p.ward - 1, p.ward);
    p.ward--;
    (p.wardGrow || (p.wardGrow = [])).push(0);
    boneShards(s.x, s.y, BONE_WARD.popShards, 150, 0.5);
    spawnParticles(s.x, s.y, BONE_WARD_COLORS.light, BONE_WARD.popSparks, 110, 0.35, 3);
    Sfx.play('hit');
    return true;
}
// 軌道畫在主角底下：有骨盾就看得到一圈虛線，碎光了圈還在，看得出「盾在長回來」
export function drawBoneWardOrbit(ctx, p) {
    if (!bl('boneWard')) return;
    ctx.save();
    ctx.globalAlpha = BONE_WARD.orbitAlpha;
    ctx.strokeStyle = BONE_WARD_COLORS.light;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = -worldTime * 20;
    ctx.beginPath();
    ctx.ellipse(p.pos.x, p.pos.y - p.imageHeight * BONE_WARD.lift, BONE_WARD.orbit, BONE_WARD.orbit * BONE_WARD.squash, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}
// front：畫在主角前面（繞到下半圈）的那幾面，還是背後那幾面；前面的大一點、背後的暗一點
export function drawBoneWard(ctx, p, front) {
    const n = p.ward || 0;
    if (!n) return;
    const img = getBoneWardSprite();
    for (let i = 0; i < n; i++) {
        const s = boneWardSpot(p, i, n), depth = Math.sin(s.a);
        if ((depth >= 0) !== front) continue;
        const size = BONE_WARD.size * (1 + BONE_WARD.depth * depth);
        ctx.globalAlpha = front ? 1 : 0.75;
        ctx.drawImage(img, s.x - size / 2, s.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
}

// ---------- 新星範圍＋冷卻：學會新星後，主角身邊一直有一圈虛線標出新星打得到的最遠處 ----------
// 冷卻就是沿著這圈燒的引信：從腳尖那側（正下方）順時針把虛線點成實線，燒滿一圈新星就炸開。
// 冷卻不另外畫一圈在腳下：兩個圈講同一件事，眼睛要在兩處之間跳；而且只有這一圈的半徑是真的範圍。
// 畫在地面層（怪、經驗球底下），淡到不搶畫面；虛線慢慢轉，看得出是跟著主角的範圍而不是地上的東西。冥域讓它跟著變大。
// 最後一秒的變亮、火花、圈內急閃在 drawNovaCharge（畫在最上層）
const NOVA_RANGE = { alpha: 0.55, width: 2.5, dash: [10, 8], spin: 12, color: '#CE93D8' };
const NOVA_FUSE = { alpha: 0.75, width: 3, color: '#E1BEE7', spark: 18, sparkAlpha: 0.7 };
export const NOVA_FUSE_START = Math.PI / 2;
// 引信燒到哪（0～1）：冷卻走了幾成
export function novaFuseProgress() {
    const max = gameState.ultCooldownMax || 1;
    return 1 - Math.min(1, Math.max(0, gameState.ultCooldown) / max);
}
export function drawNovaRange(ctx) {
    const p = gameState.player;
    if (!hasUlt() || !p || !p.isAlive) return;
    const R = novaRadius(), head = NOVA_FUSE_START + Math.PI * 2 * novaFuseProgress();
    ctx.save();
    ctx.globalAlpha = NOVA_RANGE.alpha;
    ctx.strokeStyle = NOVA_RANGE.color;
    ctx.lineWidth = NOVA_RANGE.width;
    ctx.setLineDash(NOVA_RANGE.dash);
    ctx.lineDashOffset = -worldTime * NOVA_RANGE.spin;
    ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.globalAlpha = NOVA_FUSE.alpha;
    ctx.strokeStyle = NOVA_FUSE.color;
    ctx.lineWidth = NOVA_FUSE.width;
    ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, R, NOVA_FUSE_START, head); ctx.stroke();
    const s = NOVA_FUSE.spark;
    ctx.globalAlpha = NOVA_FUSE.sparkAlpha;
    ctx.drawImage(getGlowSprite(NOVA_FUSE.color), p.pos.x + Math.cos(head) * R - s / 2, p.pos.y + Math.sin(head) * R - s / 2, s, s);
    ctx.restore();
}

// ---------- 雙流派「哀魂新星」：放新星時每隻怨靈也炸開一圈 ----------
export function wailingNova(dmg) {
    for (const w of gameState.summons) {
        if (!w.isAlive || !(w instanceof Wraith)) continue;
        monsterGrid.forEachTouching(w.pos, w.slowRadius, m => {
            if (m.isAlive) afterDelay(novaRingReach(w.pos, m, w.slowRadius), () => { if (m.isAlive) m.takeDamage(dmg); });
        });
        if (inView(w.pos)) gameState.visualEffects.push(new NovaEffect(w.pos, w.slowRadius, PULSE_EFFECT_COLORS));
    }
}

// 飛彈飛這麼久還沒打中就消失（打空、目標先死了）。不能用「出了畫面多遠」判斷：最後幾隻怪落單時大軍會追到畫面外很遠
// （見 STRAGGLER_SEARCH_RADIUS），眼魔在那裡射的每一發都會在命中前被刪掉，波次永遠打不完（實測卡在離法師 650 的巫醫）
const PROJECTILE_MAX_AGE = 3;

export class Projectile {
    constructor(startX, startY, target, shooterConfig, damage) {
        this.init(startX, startY, target, shooterConfig, damage);
    }

    // mage：法師的魂彈（傳說「噬魂」打中回血）
    init(startX, startY, target, shooterConfig, damage, owner = null, bounces = 0, blast = false) {
        this.homing = false;
        this.mage = false;
        this.age = 0;
        this.trailT = 0;
        this.owner = owner;
        this.bounces = bounces;
        this.reboundLeft = 0;
        this.blast = blast;
        this.pierceLeft = -1;
        this.pierced = null;
        this.pos = { x: startX, y: startY };
        this.radius = shooterConfig.projectileRadius;
        this.color = shooterConfig.projectileColor;
        this.style = shooterConfig.boltStyle;
        this.isAlive = true;
        this.target = target;
        this.speed = shooterConfig.projectileSpeed;
        this.damage = damage;
        this.targetPos = target ? leadPoint(startX, startY, target, this.speed) : { x: 0, y: 0 };
        this.direction = target ? normalizeVector({ x: this.targetPos.x - startX, y: this.targetPos.y - startY }) : { x: 0, y: 0 };
        return this;
    }

    update(deltaTime) {
        if (!this.isAlive) return;
        this.age += deltaTime;
        if (this.age > PROJECTILE_MAX_AGE) { this.isAlive = false; return; }
        if (this.homing) this.steer(deltaTime);

        this.pos.x += this.direction.x * this.speed * deltaTime;
        this.pos.y += this.direction.y * this.speed * deltaTime;

        // 跳彈撞回同一隻：先往外飛完 reboundLeft 這段才轉頭，飛出去的這段不算撞到
        if (this.reboundLeft > 0) {
            this.reboundLeft -= this.speed * deltaTime;
            if (this.reboundLeft <= 0 && this.target && this.target.isAlive) this.direction = normalizeVector({ x: this.target.pos.x - this.pos.x, y: this.target.pos.y - this.pos.y });
            return;
        }

        if (this.target && this.target.isAlive) {
            const distToTargetSq = distanceSq(this.pos, this.target.pos);
            const hitRadiusSq = (this.radius + this.target.radius) * (this.radius + this.target.radius);

            if (distToTargetSq <= hitRadiusSq) {
                const hit = this.target;
                if (this.homing) soulBoltBurst(this.pos);
                else spawnParticles(this.pos.x, this.pos.y, this.color, BOLT_HIT_SPARKS, 60, 0.25, 2);
                if (this.owner && this.owner.preHit) this.owner.preHit(hit);
                hit.takeDamage(this.damage);
                if (this.owner) this.owner.healFromDamage(this.damage);
                if (this.mage && bl('soulLeech')) soulLeechHeal();
                if (this.mage && bl('soulRot') && hit.isAlive) soulRotHit(hit, this.damage);
                if (this.owner && this.owner.onHit) this.owner.onHit(hit);
                if (this.blast) this.explodeAt(hit);
                if (this.mage && bl('soulPierce') && this.pierceFrom(hit)) return;
                if (this.bounces > 0 && this.bounceFrom(hit)) return;
                this.isAlive = false;
                return;
            }
        } else {
            const distToOriginalTargetSq = distanceSq(this.pos, this.targetPos);
            if (distToOriginalTargetSq < (this.radius * 3) * (this.radius * 3)) {
                this.isAlive = false;
            }
        }
    }

    // 魂火骷髏：轉向目標（每秒最多轉 SOUL_BOLT_TURN 弧度）、加速、沿路留鬼火殘影
    steer(deltaTime) {
        this.speed = Math.min(SOUL_BOLT_MAX_SPEED, this.speed + SOUL_BOLT_ACCEL * deltaTime);
        if (this.target && this.target.isAlive) {
            const want = Math.atan2(this.target.pos.y - this.pos.y, this.target.pos.x - this.pos.x);
            const cur = Math.atan2(this.direction.y, this.direction.x);
            let diff = want - cur;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const turn = Math.sign(diff) * Math.min(Math.abs(diff), SOUL_BOLT_TURN * deltaTime);
            this.direction = { x: Math.cos(cur + turn), y: Math.sin(cur + turn) };
            this.targetPos.x = this.target.pos.x; this.targetPos.y = this.target.pos.y;
        }
        this.trailT -= deltaTime;
        if (this.trailT <= 0 && gameState.particles.length < particleCap()) {
            this.trailT = SOUL_BOLT_TRAIL_EVERY;
            spawnParticles(this.pos.x - this.direction.x * 6, this.pos.y - this.direction.y * 6, SOUL_BOLT_GLOW, 1, 15, 0.35, 3);
        }
    }

    explodeAt(hit) {
        const R = eyeBlastRadius(), c = { x: hit.pos.x, y: hit.pos.y };
        const dmg = Math.round(this.damage * EYE_BLAST.share);
        // 震波擴到碰到身體才挨
        monsterGrid.forEachTouching(c, R, m => { if (m.isAlive) afterDelay(eyeBlastReach(c, m, R), () => { if (m.isAlive) m.takeDamage(dmg); }); });
        spawnParticles(c.x, c.y, this.color, 4, 70, 0.3, 2);
        if (gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new EyeBlastEffect(c, R));
    }

    // 穿魂：往前找下一隻（規則見 SOUL_PIERCE）。回 true = 繼續飛
    pierceFrom(hit) {
        const P = SOUL_PIERCE;
        if (this.pierceLeft < 0) { this.pierceLeft = soulPierceCount(); this.pierced = [hit]; } else this.pierced.push(hit);
        if (this.pierceLeft <= 0) return false;
        this.pierceLeft--;
        const d0 = this.direction, rSq = P.reach * P.reach;
        let next = null, bd = Infinity;
        monsterGrid.forEachInRadius(hit.pos, P.reach, m => {
            if (!m.isAlive || m.stealthed || this.pierced.includes(m)) return;
            const dx = m.pos.x - hit.pos.x, dy = m.pos.y - hit.pos.y, d = dx * dx + dy * dy;
            if (d > rSq || d < 1 || (dx * d0.x + dy * d0.y) / Math.sqrt(d) < P.cone) return;
            if (d < bd) { bd = d; next = m; }
        });
        this.damage *= P.share;
        if (inView(hit.pos)) addWorldFx({ kind: 'beam', x: hit.pos.x - d0.x * hit.radius, y: hit.pos.y - d0.y * hit.radius, dx: d0.x, dy: d0.y, len: hit.radius * 2 + SOUL_PIERCE_STREAK, w: 3, life: 0.22, color: SOUL_BOLT_GLOW });
        if (!next) {
            // 前面沒有怪（單挑首領）：回頭再咬牠一下就散掉
            this.pierceLeft = 0;
            if (!hit.isAlive) return false;
            hit.takeDamage(this.damage);
            if (bl('soulRot') && hit.isAlive) soulRotHit(hit, this.damage);
            soulBoltBurst(hit.pos);
            return false;
        }
        this.target = next;
        this.targetPos = { ...next.pos };
        this.age = 0;
        if (!this.homing) this.direction = normalizeVector({ x: next.pos.x - this.pos.x, y: next.pos.y - this.pos.y });
        return true;
    }

    bounceFrom(hit) {
        let next = null, best = BOLT_BOUNCE_RANGE * BOLT_BOUNCE_RANGE;
        monsterGrid.forEachInRadius(hit.pos, BOLT_BOUNCE_RANGE, m => {
            if (m === hit || !m.isAlive) return;
            const d = distanceSq(hit.pos, m.pos);
            if (d < best) { best = d; next = m; }
        });
        this.bounces--;
        // 每彈一段重新計時：PROJECTILE_MAX_AGE 管的是「一段飛太久沒打中」，跳彈 8 段加起來本來就會超過
        this.age = 0;
        // 身邊沒有別隻（單挑首領）：從撞到的那一側彈出去一段再飛回來撞同一隻，彈幾次就打幾下（第 16 條）。
        // 方向是「首領中心 → 撞到的點」再偏一點：彈從撞到的地方往外飛，不會穿過首領身體，光痕也就是彈實際飛的路
        if (!next) {
            if (!hit.isAlive) return false;
            const a = Math.atan2(this.pos.y - hit.pos.y, this.pos.x - hit.pos.x) + (Math.random() * 2 - 1) * BOLT_REBOUND_SPREAD;
            const out = { x: Math.cos(a), y: Math.sin(a) };
            this.reboundLeft = BOLT_REBOUND;
            this.direction = out;
            this.target = hit;
            this.targetPos = { ...hit.pos };
            if (gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new RicochetEffect(this.pos, { x: this.pos.x + out.x, y: this.pos.y + out.y }, this.color));
            return true;
        }
        if (gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new RicochetEffect(hit.pos, next.pos, this.color));
        this.target = next;
        this.targetPos = { ...next.pos };
        this.direction = normalizeVector({ x: next.pos.x - this.pos.x, y: next.pos.y - this.pos.y });
        return true;
    }
}

// 穿魂穿過去時那道青光比怪的身體長多少
const SOUL_PIERCE_STREAK = 18;
// 跳彈魔眼單挑時，從撞到的點往外彈多遠再撞回來；往外的方向最多偏離「中心 → 撞到的點」多少弧度（約 60°）
const BOLT_REBOUND = 36, BOLT_REBOUND_SPREAD = 1.05;
// 彗星圖事先轉好 BOLT_DIRECTIONS 個方向，每張只裁到剛好包住彗星；畫的時候挑最近的方向直接貼。
// 不在畫的時候旋轉：旋轉後貼圖每個像素都要重新取樣，實測 58 顆要 2ms，事先轉好只要 0.65ms 上下
export const BOLT_DIRECTIONS = 32;
// 每種彗星一個快取，鍵是方向編號（每格每顆都要查，不組字串當鍵）
const boltDirSprites = {};
export function getBoltDirSprite(style, i) {
    const dirs = boltDirSprites[style] || (boltDirSprites[style] = spriteCache());
    const c = dirs.get(i);
    if (c) return c;
    const base = getBoltSprite(style);
    const a = i / BOLT_DIRECTIONS * Math.PI * 2;
    const cos = Math.cos(a), sin = Math.sin(a);
    const W = BOLT_TAIL_LEN + BOLT_DRAW_SIZE, H = BOLT_DRAW_SIZE;
    const k = BOLT_SPRITE_PX_PER_UNIT;
    return dirs.canvas(i, Math.ceil((Math.abs(W * cos) + Math.abs(H * sin)) * k), Math.ceil((Math.abs(W * sin) + Math.abs(H * cos)) * k), (g, cv) => {
        g.translate(cv.width / 2, cv.height / 2);
        g.rotate(a);
        g.drawImage(base, -W * k / 2, -H * k / 2, W * k, H * k);
    });
}
export function drawProjectilesBatched() {
    const list = gameState.projectiles;
    const k = BOLT_SPRITE_PX_PER_UNIT;
    for (let i = 0; i < list.length; i++) {
        const pr = list[i];
        if (!pr.isAlive || !inView(pr.pos)) continue;
        const dx = pr.direction.x, dy = pr.direction.y;
        if (SHAPE_SPRITES[pr.style]) {
            if (pr.spinSeed === undefined) pr.spinSeed = Math.random() * Math.PI * 2;
            drawShaped(pr.style, pr.pos.x, pr.pos.y, Math.atan2(dy, dx), pr.spinSeed);
            continue;
        }
        const idx = ((Math.round(Math.atan2(dy, dx) / (Math.PI * 2) * BOLT_DIRECTIONS) % BOLT_DIRECTIONS) + BOLT_DIRECTIONS) % BOLT_DIRECTIONS;
        const sp = getBoltDirSprite(pr.style, idx);
        const scale = pr.homing ? SOUL_BOLT_TAIL_SCALE : 1;
        const w = sp.width / k * scale, h = sp.height / k * scale;
        // 圖的中心是整顆彗星的中心，在彈頭後方半條拖尾的位置
        const cx = pr.pos.x - dx * BOLT_TAIL_LEN * scale / 2, cy = pr.pos.y - dy * BOLT_TAIL_LEN * scale / 2;
        ctx.drawImage(sp, cx - w / 2, cy - h / 2, w, h);
        if (pr.homing) {
            // 彈頭是一顆不跟著轉的骷髏（頭上腳下），往左飛時鏡像
            const sk = getSoulSkullSprite(dx < 0);
            ctx.drawImage(sk, pr.pos.x - SOUL_SKULL_SIZE / 2, pr.pos.y - SOUL_SKULL_SIZE / 2, SOUL_SKULL_SIZE, SOUL_SKULL_SIZE);
        }
    }
}

// ---------- 法師的魂火骷髏 ----------
export const SOUL_BOLT_GLOW = '#7FF0F0';
export const SOUL_BOLT_FAN = 0.55;          // 多發時最外側偏多少弧度
export const SOUL_BOLT_WOBBLE = 0.35;       // 單發時隨機偏多少弧度
const SOUL_BOLT_TURN = 7;            // 每秒最多轉幾弧度
const SOUL_BOLT_ACCEL = 520;
const SOUL_BOLT_MAX_SPEED = 420;
const SOUL_BOLT_TRAIL_EVERY = 0.03;
const SOUL_BOLT_TAIL_SCALE = 1.35;
const SOUL_SKULL_SIZE = 24;          // 世界單位
const SOUL_SKULL_PX = 72;            // 預先畫好的圖的像素
const SOUL_BURST_RADIUS = 20;
const SOUL_BURST_SPARKS = 10;
const SOUL_HIT_COLORS = { fill: '127, 240, 240', stroke: '224, 255, 255' };
export const MAGE_STAFF_TIP_X = 0.3;        // × 圖寬，往面向那一側
export const MAGE_STAFF_TIP_Y = 0.12;       // × 圖高，往上
export const CAST_GLOW_DECAY = 6;
export const CAST_GLOW_SIZE = 34;
const soulSkullSprites = spriteCache();
function getSoulSkullSprite(flipped) {
    return soulSkullSprites.get(flipped) || soulSkullSprites.canvas(flipped, SOUL_SKULL_PX, SOUL_SKULL_PX, g => drawSoulSkull(g, flipped));
}
function drawSoulSkull(g, flipped) {
    const P = SOUL_SKULL_PX;
    if (flipped) { g.translate(P, 0); g.scale(-1, 1); }
    g.drawImage(getGlowSprite(SOUL_BOLT_GLOW), 0, 0, P, P);
    const u = P / 72;
    g.lineWidth = 3 * u;
    g.strokeStyle = TEXT_OUTLINE;
    g.fillStyle = '#E0FFFF';
    // 頭蓋＋下顎（面朝右：臉偏右邊）
    g.beginPath();
    g.moveTo(22 * u, 40 * u);
    g.bezierCurveTo(14 * u, 22 * u, 26 * u, 12 * u, 38 * u, 13 * u);
    g.bezierCurveTo(52 * u, 14 * u, 58 * u, 26 * u, 54 * u, 38 * u);
    g.lineTo(54 * u, 46 * u);
    g.lineTo(46 * u, 50 * u);
    g.lineTo(46 * u, 56 * u);
    g.lineTo(32 * u, 56 * u);
    g.lineTo(31 * u, 50 * u);
    g.closePath();
    g.fill(); g.stroke();
    // 發光的眼窩與鼻孔
    g.fillStyle = '#00838F';
    g.beginPath(); g.ellipse(36 * u, 34 * u, 5 * u, 6 * u, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(48 * u, 34 * u, 4 * u, 5.5 * u, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7FF0F0';
    g.beginPath(); g.arc(37 * u, 34 * u, 2 * u, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(48.5 * u, 34 * u, 1.8 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = TEXT_OUTLINE;
    g.beginPath(); g.moveTo(43 * u, 40 * u); g.lineTo(41 * u, 45 * u); g.lineTo(45 * u, 45 * u); g.closePath(); g.fill();
    // 牙縫
    g.lineWidth = 2 * u;
    g.beginPath(); g.moveTo(37 * u, 50 * u); g.lineTo(37 * u, 56 * u); g.moveTo(42 * u, 50 * u); g.lineTo(42 * u, 56 * u); g.stroke();
}
// 命中：一圈青色波紋＋往外噴的碎光
function soulBoltBurst(pos) {
    spawnParticles(pos.x, pos.y, SOUL_BOLT_GLOW, SOUL_BURST_SPARKS, 110, 0.35, 2.5);
    if (gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new NovaEffect(pos, SOUL_BURST_RADIUS, SOUL_HIT_COLORS));
}

