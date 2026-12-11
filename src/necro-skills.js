// 亡靈法師的技能：倒戈與附身、冥鏈、魂彈分裂、哀魂新星、法師魂彈與魂火骷髏；飛行彈
import { GHOST_PATH } from './icons.js';
import { CONFIG } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq, leadPoint, normalizeVector } from './util.js';
import { camera, ctx, drawImageAt, drawImageSliceAt, inView, spriteCache, spriteOnce, view } from './view.js';
import { monsterGrid, touchesBand } from './spatial.js';
import { ambientEffectCap, particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { BOLT_BOUNCE_RANGE, EyeBlastEffect, NovaEffect, PULSE_EFFECT_COLORS, RicochetEffect, SoulShockEffect, afterDelay, eyeBlastReach, novaRingReach } from './skills.js';
import { DOT_TICK, afflictMonster } from './monsters.js';
import { BOLT_DRAW_SIZE, BOLT_HIT_SPARKS, BOLT_SPRITE_PX_PER_UNIT, BOLT_TAIL_LEN, SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped, getBoltSprite } from './projectiles.js';
import { EyeMonster, SkeletonWarrior, Wraith, wraithAuraDamage, castSoulVolley, frostBite, frostLayers, launchSoulBolt, mageVolleyCount } from './units.js';
import { addWorldFx, boneShards } from './worldfx.js';
import { getProjectileFromPool, images } from './classes.js';
import { EYE_BURN, eyeBurnTime, frostCap, SOUL_ECHO, soulEchoTime, WRAITH_WAIL, SOUL_SEEK, LINGER_AURA, lingerAuraTime, PARASITE_EYE, parasiteEyeTime, SOUL_LEECH_HP, BONE_WARD_REGROW, EYE_TEARS, eyeTearRadius, BONE_RISE, boneRiseRadius, EYE_TENTACLE, WRAITH_PYRE, wraithPyreRadius, GRAVE_HANDS, SOUL_ROT, soulRotMult, EYE_BLAST, eyeBlastRadius, BONE_LANCE, boneLanceCount, EYE_SWEEP, eyeSweepCount, WRAITH_WISP, wraithWispCount, SOUL_PIERCE, soulPierceCount, POSSESS_TIME, RES_SOUL_SPLIT, RES_SOUL_SPLIT_RANGE, RES_SOUL_SPLIT_SHARE, SOUL_SHOCK_RADIUS, WRAITH_CHAIN_DPS, WRAITH_CHAIN_HALF_WIDTH, WRAITH_CHAIN_RANGE, WRAITH_CHAIN_TICK, BONE_RIPOSTE, SKY_EYE, WRAITH_BREATH, WRAITH_MARTYR, WRAITH_HAUNT, SOUL_ORBIT, BONE_MAIL, SKULL_TOSS, SKEL_SMASH, skelSmashDist, SKEL_CHARGE, skelChargeEvery, SKEL_FLURRY, BONE_SHRAPNEL, GRAVE_STONE, graveStoneLife, SKEL_HOWL, skelHowlRadius, BONE_LINK, BONE_THORNS, EYE_SLOW, eyeSlowTime, EYE_FLASH, eyeFlashReach, EYE_TRAIL, eyeTrailLife, EYE_SPLINTER, EYE_MINE, eyeMineRadius, EYE_VORTEX, eyeVortexRadius, EYE_GLARE, EYE_HATCH, EYE_STONE, WRAITH_CLING, wraithClingTime, WRAITH_MIST, wraithMistLife, WRAITH_HOOK, wraithHookEvery, WRAITH_OVERLAP, WRAITH_GHOST, WRAITH_CURSE, wraithCurseShare, WRAITH_MANTLE, wraithMantleRadius, WRAITH_STARTLE, WRAITH_GATE, WRAITH_PARADE, NOVA_ECHO, novaEchoReach, DOOM_MARK, doomMult, SOUL_MOTE, COFFIN_DROP, SHACKLE, shackleTime, BONE_SURGE, boneSurgeReach, JOSS_PAPER, BONE_SERPENT, REAPER, bl, blessVal, hasUlt } from './blessings.js';
import { heroStrike, novaRadius } from './meta.js';
import { TEXT_OUTLINE, addShake } from './canvas-text.js';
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
    updateNecroLegends(dt);
    updateSkelExtras(dt);
    updateEyeExtras(dt);
    updateWraithExtras(dt);
    updateVortex(dt);
    updateMageExtras(dt);
}
// 新的一局：場上留著的東西清掉（職業的 reset）
export function clearNecroEffects() {
    lingerAuras = [];
    soulEchoes = []; echoWalk = 0; echoLast = null;
    eyeTears = [];
    clearNecroLegends();
    skelFx.skulls = []; skelFx.smashes = []; skelFx.shards = []; skelFx.stones = []; skelFx.linkT = 0; skelFx.pairT = 0; skelFx.links = [];
    eyeFx.trails = []; eyeFx.trailT = 0; eyeFx.splinters = []; eyeFx.mines = [];
    for (const g of mageFx.shackles) g.release();
    Object.assign(mageFx, freshMageFx());
    wraithFx.mists = []; wraithFx.mistT = 0; wraithFx.clung = new Set(); wraithFx.clingT = 0; wraithFx.cursed = new Set(); wraithFx.ghosts = []; wraithFx.gate = null; wraithFx.gateT = WRAITH_GATE.every; wraithFx.mantleT = 0; wraithFx.paradeT = WRAITH_PARADE.every; eyeFx.hatch = []; eyeFx.hatchBolts = []; eyeFx.hatchN = 0; eyeFx.vortex = []; eyeFx.vortexN = 0;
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
    if (!bl('wraithChain') || wraiths.length < 2) return;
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
    drawSkelExtras(ctx);
    drawEyeExtras(ctx);
    drawWraithExtras(ctx);
    drawMageExtras(ctx);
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
    drawNecroLegends(ctx);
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

// ---------- 骷髏補到 14 種 ----------
const skelFx = { skulls: [], smashes: [], shards: [], stones: [], linkT: 0, pairT: 0, links: [] };
const SKEL_PX = 3, skelSprites = spriteCache();
function skelSprite(key, size, draw) {
    return skelSprites.get(key) || skelSprites.canvas(key, size * SKEL_PX, size * SKEL_PX, (g, c) => {
        g.translate(c.width / 2, c.height / 2); g.scale(SKEL_PX, SKEL_PX);
        g.lineJoin = 'round'; g.lineCap = 'round';
        draw(g);
    });
}
const BONE_WHITE = '#f1ead6', BONE_SHADE = '#c9b78f', BONE_LIGHT = '#fffdf5';
// 每砍一刀：擲顱、骨錘、連斬、怨吼
export function skelSwingExtras(s, t) {
    if (bl('skullToss') && (s.skullN = (s.skullN || 0) + 1) % SKULL_TOSS.every === 0) skelFx.skulls.push({ x: s.pos.x, y: s.pos.y - 10, t, left: blessVal('skullToss'), dmg: Math.round(s.attack * SKULL_TOSS.mult), hit: new Set(), spin: 0, chomp: 0 });
    if (bl('skelSmash') && t.isAlive && (s.smashN = (s.smashN || 0) + 1) % SKEL_SMASH.every === 0) skelSmash(s, t);
    if (bl('skelFlurry') && (s.flurryN = (s.flurryN || 0) + 1) % SKEL_FLURRY.every === 0) skelFlurry(s, t);
    if (bl('skelHowl') && !t.isAlive) skelHowl(s);
}
// 骨錘：掄起一根大腿骨把怪打飛；飛出去的那隻撞到誰誰挨（首領打不飛，只挨那一錘）
function skelSmash(s, t) {
    const S = SKEL_SMASH;
    t.takeDamage(Math.round(s.attack * S.mult));
    const dx = t.pos.x - s.pos.x, dy = t.pos.y - s.pos.y, d = Math.hypot(dx, dy) || 1, f = CONFIG.nova.knockbackFriction, go = skelSmashDist();
    const k = { m: null, t: 0, hit: new Set([t]), dmg: Math.round(s.attack * S.share), ang: Math.atan2(dy, dx), x: s.pos.x, y: s.pos.y - 8, dust: 0 };
    if (t.isAlive) { t.knockVel = { x: dx / d * go * f, y: dy / d * go * f }; if (t.knockVel) k.m = t; }
    skelFx.smashes.push(k);
    if (inView(t.pos)) {
        boneShards(t.pos.x, t.pos.y, 4, 90, 0.35);
        addWorldFx({ kind: 'ring', x: t.pos.x, y: t.pos.y, r0: 6, r1: 22, width: 3, color: BONE_LIGHT, life: 0.2 });
    }
}
// 連斬：一刀接一刀（gap 秒一刀）砍身邊的怪，每刀一道刀光
function skelFlurry(s, t) {
    const F = SKEL_FLURRY, n = blessVal('skelFlurry'), dmg = Math.round(s.attack * F.mult);
    const near = nearestMonsters(s.pos, F.reach, n, t);
    for (let i = 0; i < n; i++) {
        afterDelay(F.gap * (i + 1), () => {
            if (!s.isAlive) return;
            const m = near[i] && near[i].isAlive ? near[i] : t;
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (inView(m.pos)) gameState.visualEffects.push(new FlurryCutEffect(s.pos, m.pos, i));
        });
    }
}
// 連斬的一刀：從骷髏往那隻怪的方向劃過一道骨白的弧形刀光（深色描邊），一刀左一刀右交錯
class FlurryCutEffect extends TimedEffect {
    constructor(from, to, i) { super({ x: to.x, y: to.y }, 0.18); this.a = Math.atan2(to.y - from.y, to.x - from.x); this.side = i % 2 ? 1 : -1; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, r = 18, a0 = this.a - 1.3 * this.side, a1 = a0 + 2.6 * this.side * Math.min(1, k * 1.6);
        ctx.save();
        ctx.globalAlpha = 1 - k * k;
        ctx.lineCap = 'round';
        for (const [w, c] of [[6, SHAPE_OUTLINE], [3.2, BONE_WHITE], [1.2, BONE_LIGHT]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(x, y, r, Math.min(a0, a1), Math.max(a0, a1)); ctx.stroke();
        }
        ctx.restore();
    }
}
// 怨吼：骷髏仰頭一吼，一圈灰白的聲波往外推，身邊的怪挨一下、往外退
function skelHowl(s) {
    const H = SKEL_HOWL, R = skelHowlRadius(), dmg = Math.round(s.attack * H.mult), f = CONFIG.nova.knockbackFriction, c = { x: s.pos.x, y: s.pos.y };
    monsterGrid.forEachTouching(c, R, m => {
        if (!m.isAlive) return;
        m.takeDamage(dmg);
        if (!m.isAlive) return;
        const dx = m.pos.x - c.x, dy = m.pos.y - c.y, d = Math.hypot(dx, dy) || 1;
        m.knockVel = { x: dx / d * H.push * f, y: dy / d * H.push * f };
    });
    if (!inView(c)) return;
    for (let i = 0; i < 2; i++) addWorldFx({ kind: 'ring', x: c.x, y: c.y - 6, r0: 8, r1: R, width: 4 - i * 1.5, color: i ? BONE_LIGHT : '#b0bec5', life: 0.35, delay: i * 0.08 });
    gameState.visualEffects.push(new HowlMouthEffect(c));
}
// 吼的時候骷髏頭上冒出的三道聲紋（往上散開的弧線）
class HowlMouthEffect extends TimedEffect {
    constructor(c) { super({ x: c.x, y: c.y - 24 }, 0.4); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const r = 5 + i * 5 + k * 10;
            for (const [w, c] of [[4, SHAPE_OUTLINE], [2, BONE_LIGHT]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI * 0.8, -Math.PI * 0.2); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 骨片：被打中時迸出幾片骨片飛向最近的幾隻怪
export function boneShrapnel(s) {
    const B = BONE_SHRAPNEL;
    if ((s.shrapnelAt || 0) > worldTime) return;
    const n = blessVal('boneShrapnel'), ts = nearestMonsters(s.pos, B.reach, n);
    if (!ts.length) return;
    s.shrapnelAt = worldTime + B.cd;
    const dmg = Math.round(s.attack * B.mult);
    for (let i = 0; i < n; i++) skelFx.shards.push({ x: s.pos.x, y: s.pos.y - 8, t: ts[i % ts.length], dmg, spin: Math.random() * 6 });
}
// 墓碑：骷髏倒下的地方立一塊碑
export function raiseGraveStone(s) {
    skelFx.stones.push({ x: s.pos.x, y: s.pos.y, t: 0, life: graveStoneLife(), dmg: Math.round(s.attack * GRAVE_STONE.mult), hits: new Map(), tilt: (Math.random() - 0.5) * 0.25 });
}
// 每隻骷髏每格：衝鋒的計時與衝刺、骨棘
export function skelTick(s, dt) {
    if (bl('skelCharge')) {
        const C = SKEL_CHARGE;
        if (s.charge) {
            const c = s.charge;
            c.t += dt;
            const k = Math.min(1, c.t / C.time);
            s.pos.x = c.x0 + (c.x1 - c.x0) * k; s.pos.y = c.y0 + (c.y1 - c.y0) * k;
            const f = CONFIG.nova.knockbackFriction, ux = (c.x1 - c.x0) / c.len, uy = (c.y1 - c.y0) / c.len;
            monsterGrid.forEachTouching(s.pos, C.half + s.radius, m => {
                if (!m.isAlive || c.hit.has(m)) return;
                c.hit.add(m);
                m.takeDamage(c.dmg);
                if (m.isAlive) { const side = (m.pos.x - s.pos.x) * -uy + (m.pos.y - s.pos.y) * ux >= 0 ? 1 : -1; m.knockVel = { x: (ux * 0.6 - uy * side) * C.push * f, y: (uy * 0.6 + ux * side) * C.push * f }; }
            });
            if (inView(s.pos) && Math.random() < 0.6) spawnParticles(s.pos.x, s.pos.y + 8, '#a1887f', 1, 30, 0.3, 2.5);
            if (k >= 1) s.charge = null;
        } else if (!gameState.betweenWaves && (s.chargeT = (s.chargeT ?? Math.random() * C.every) - dt) <= 0) {
            s.chargeT = skelChargeEvery();
            const t = nearestMonsters(s.pos, C.reach, 1)[0];
            if (t) {
                const dx = t.pos.x - s.pos.x, dy = t.pos.y - s.pos.y, d = Math.hypot(dx, dy) || 1, go = d + t.radius + 10;
                s.charge = { t: 0, x0: s.pos.x, y0: s.pos.y, x1: s.pos.x + dx / d * go, y1: s.pos.y + dy / d * go, len: go, hit: new Set(), dmg: Math.round(s.attack * C.mult) };
                if (inView(s.pos)) gameState.visualEffects.push(new ChargeTrailEffect(s));
            }
        }
    }
    if (bl('boneThorns') && !gameState.betweenWaves && (s.thornT = (s.thornT ?? Math.random() * BONE_THORNS.tick) - dt) <= 0) {
        s.thornT += BONE_THORNS.tick;
        const dmg = Math.round(s.attack * BONE_THORNS.mult);
        monsterGrid.forEachTouching(s.pos, s.radius + BONE_THORNS.reach, m => { if (m.isAlive) m.takeDamage(dmg); });
    }
}
// 衝鋒的殘影：骷髏身後拖三道骨白的速度線，跟著牠衝，衝完淡掉
class ChargeTrailEffect extends TimedEffect {
    constructor(s) { super({ x: s.pos.x, y: s.pos.y }, SKEL_CHARGE.time + 0.2); this.s = s; this.c = s.charge; }
    draw(ctx) {
        const c = this.c, s = this.s, k = Math.min(1, (this.duration - this.life) / SKEL_CHARGE.time), fade = Math.min(1, this.life / 0.2);
        const ux = (c.x1 - c.x0) / c.len, uy = (c.y1 - c.y0) / c.len, hx = c.x0 + (c.x1 - c.x0) * k, hy = c.y0 + (c.y1 - c.y0) * k;
        if (!inView({ x: hx, y: hy })) return;
        ctx.save();
        ctx.globalAlpha = fade * 0.9;
        ctx.lineCap = 'round';
        for (const off of [-8, 0, 8]) {
            const L = c.len * k * (off ? 0.6 : 0.9), px = -uy * off, py = ux * off;
            for (const [w, col] of [[4, SHAPE_OUTLINE], [2, BONE_WHITE]]) {
                ctx.strokeStyle = col; ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(hx + px - ux * 10, hy + py - uy * 10); ctx.lineTo(hx + px - ux * L, hy + py - uy * L); ctx.stroke();
            }
        }
        ctx.restore();
        if (!s.isAlive) this.life = Math.min(this.life, 0.2);
    }
}
function updateSkelExtras(dt) {
    const S = SKULL_TOSS;
    for (let i = skelFx.skulls.length - 1; i >= 0; i--) {
        const k = skelFx.skulls[i];
        k.spin += dt * 12; k.chomp = Math.max(0, k.chomp - dt);
        if (!k.t || !k.t.isAlive) k.t = nearestMonsters(k, S.reach, 8).find(m => !k.hit.has(m)) || null;
        if (!k.t) { skelFx.skulls.splice(i, 1); continue; }
        const dx = k.t.pos.x - k.x, dy = k.t.pos.y - k.y, d = Math.hypot(dx, dy) || 1, v = S.speed * dt;
        k.x += dx / d * Math.min(v, d); k.y += dy / d * Math.min(v, d);
        if (d > k.t.radius + 4) continue;
        k.t.takeDamage(k.dmg);
        k.hit.add(k.t); k.chomp = 0.15;
        if (inView(k)) spawnParticles(k.x, k.y, BONE_WHITE, 4, 60, 0.25, 2);
        if (--k.left <= 0) { skelFx.skulls.splice(i, 1); if (inView(k)) boneShards(k.x, k.y, 4, 90, 0.4); continue; }
        k.t = nearestMonsters(k, S.reach, 8).find(m => !k.hit.has(m)) || null;
    }
    // 骨錘：被打飛的那隻還在飛（knockVel 還沒停）就看牠撞到誰
    for (let i = skelFx.smashes.length - 1; i >= 0; i--) {
        const k = skelFx.smashes[i], m = k.m;
        k.t += dt;
        if (m && m.isAlive && m.knockVel && k.t < 0.6) {
            monsterGrid.forEachTouching(m.pos, m.radius + 4, o => {
                if (o === m || !o.isAlive || k.hit.has(o)) return;
                k.hit.add(o);
                o.takeDamage(k.dmg);
                if (inView(o.pos)) { boneShards(o.pos.x, o.pos.y, 3, 70, 0.3); addWorldFx({ kind: 'ring', x: o.pos.x, y: o.pos.y, r0: 4, r1: 16, width: 2.5, color: BONE_LIGHT, life: 0.18 }); }
            });
            if (inView(m.pos) && (k.dust -= dt) <= 0) { k.dust = 0.04; spawnParticles(m.pos.x, m.pos.y + m.radius * 0.5, BONE_SHADE, 1, 20, 0.35, 2.5); }
        } else k.m = null;
        if (!k.m && k.t >= SKEL_SMASH.swing + 0.1) skelFx.smashes.splice(i, 1);
    }
    const B = BONE_SHRAPNEL;
    for (let i = skelFx.shards.length - 1; i >= 0; i--) {
        const s = skelFx.shards[i];
        s.spin += dt * 16;
        if (!s.t.isAlive) { s.t = nearestMonsters(s, B.reach, 1)[0]; if (!s.t) { skelFx.shards.splice(i, 1); continue; } }
        const dx = s.t.pos.x - s.x, dy = s.t.pos.y - s.y, d = Math.hypot(dx, dy) || 1, v = B.speed * dt;
        s.x += dx / d * Math.min(v, d); s.y += dy / d * Math.min(v, d);
        if (d > s.t.radius) continue;
        s.t.takeDamage(s.dmg);
        skelFx.shards.splice(i, 1);
        if (inView(s)) spawnParticles(s.x, s.y, BONE_WHITE, 3, 50, 0.2, 1.8);
    }
    const G = GRAVE_STONE, f = CONFIG.nova.knockbackFriction;
    for (let i = skelFx.stones.length - 1; i >= 0; i--) {
        const g = skelFx.stones[i];
        g.t += dt;
        if (g.t >= g.life) { skelFx.stones.splice(i, 1); if (inView(g)) boneShards(g.x, g.y, 5, 80, 0.4); continue; }
        if (g.t < G.rise || gameState.betweenWaves) continue;
        monsterGrid.forEachTouching(g, G.hit, m => {
            if (!m.isAlive || (g.hits.get(m) || 0) > worldTime) return;
            g.hits.set(m, worldTime + G.cd);
            m.takeDamage(g.dmg);
            if (!m.isAlive) return;
            const dx = m.pos.x - g.x, dy = m.pos.y - g.y, d = Math.hypot(dx, dy) || 1;
            m.knockVel = { x: dx / d * G.push * f, y: dy / d * G.push * f };
        });
    }
    if (bl('boneLink')) updateBoneLinks(dt); else skelFx.links.length = 0;
}
// 骨鏈：每隻骷髏連到最近的另一隻（兩隻互為最近的只連一條）。
// 骷髏後期有一百多隻（上限跟著卡數長，亡者復甦更多）：配對每 repair 秒才重算一次，中間只拿掉倒下的
function updateBoneLinks(dt) {
    const L = BONE_LINK;
    if ((skelFx.pairT -= dt) <= 0) { skelFx.pairT = L.repair; pairBoneLinks(); }
    else skelFx.links = skelFx.links.filter(([a, b]) => a.isAlive && b.isAlive);
    if ((skelFx.linkT -= dt) > 0 || gameState.betweenWaves) return;
    skelFx.linkT = L.tick;
    for (const [a, b] of skelFx.links) {
        const dmg = Math.round((a.attack + b.attack) / 2 * L.mult), c = { x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 }, half = Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y) / 2;
        monsterGrid.forEachInRadius(c, half + L.half + 40, m => {
            if (!m.isAlive) return;
            const r = L.half + m.radius;
            if (segDistSq(a.pos, b.pos, m.pos) > r * r) return;
            m.takeDamage(dmg);
        });
    }
}
// 骷髏先按 range 大小的格子分好，每隻只跟自己和旁邊八格比（兩兩全比是平方級）
function pairBoneLinks() {
    const L = BONE_LINK, skels = gameState.summons.filter(s => s.isAlive && s instanceof SkeletonWarrior), out = skelFx.links;
    out.length = 0;
    const cells = new Map(), cellOf = (x, y) => `${Math.floor(x / L.range)},${Math.floor(y / L.range)}`;
    for (const s of skels) { const k = cellOf(s.pos.x, s.pos.y); (cells.get(k) || cells.set(k, []).get(k)).push(s); }
    const paired = new Map();
    for (const a of skels) {
        let b = null, bd = L.range * L.range;
        const cx = Math.floor(a.pos.x / L.range), cy = Math.floor(a.pos.y / L.range);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
            for (const o of cells.get(`${gx},${gy}`) || []) { if (o === a) continue; const d = distanceSq(a.pos, o.pos); if (d < bd) { bd = d; b = o; } }
        }
        if (!b) continue;
        if (paired.get(b) === a) continue;
        paired.set(a, b); out.push([a, b]);
    }
}
function segDistSq(a, b, p) {
    const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
    const x = a.x + dx * t - p.x, y = a.y + dy * t - p.y;
    return x * x + y * y;
}

// ---- 骷髏補的卡的畫法 ----
// 骷髏頭：骨白的頭殼（亮面、暗面）、兩個深色眼窩、鼻孔、下顎一排牙；bite＝下顎張開那一格
function drawSkull(g, bite) {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = BONE_WHITE;
    g.beginPath(); g.moveTo(-6.5, 1); g.quadraticCurveTo(-7.5, -7, 0, -7.5); g.quadraticCurveTo(7.5, -7, 6.5, 1); g.lineTo(4, 3); g.lineTo(-4, 3); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.rect(-3.8, bite ? 4.5 : 3, 7.6, 3); g.fill(); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.7;
    g.beginPath(); for (const x of [-1.9, 0, 1.9]) { g.moveTo(x, bite ? 4.5 : 3); g.lineTo(x, bite ? 7.5 : 6); } g.stroke();
    g.fillStyle = SHAPE_OUTLINE;
    g.beginPath(); g.ellipse(-2.8, -1.5, 1.9, 2.2, 0, 0, Math.PI * 2); g.ellipse(2.8, -1.5, 1.9, 2.2, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(0, 0.6); g.lineTo(-0.9, 2.3); g.lineTo(0.9, 2.3); g.closePath(); g.fill();
    g.fillStyle = BONE_SHADE; g.beginPath(); g.moveTo(6.5, 1); g.quadraticCurveTo(7, -4, 4, -6.5); g.quadraticCurveTo(5.5, -2, 4, 3); g.closePath(); g.fill();
    g.fillStyle = BONE_LIGHT; g.beginPath(); g.ellipse(-3, -5.3, 2.4, 1.1, -0.4, 0, Math.PI * 2); g.fill();
}
// 骨錘：一根大腿骨（握的那頭兩顆小骨節、打的那頭三顆大骨節），朝 +x，握把在 x=-15
function drawBoneClub(g) {
    g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = BONE_WHITE;
    g.beginPath(); g.moveTo(-14, -2); g.quadraticCurveTo(0, -3.2, 10, -3.4); g.lineTo(10, 3.4); g.quadraticCurveTo(0, 3.2, -14, 2); g.closePath(); g.fill(); g.stroke();
    for (const [x, y, r] of [[-15, -2.4, 2.6], [-15, 2.4, 2.6], [12, -4.6, 4.4], [12, 4.6, 4.4], [15, 0, 4]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = BONE_SHADE;
    g.beginPath(); g.moveTo(-12, 1.2); g.quadraticCurveTo(0, 2.2, 9, 2.4); g.lineTo(9, 3); g.quadraticCurveTo(0, 2.9, -12, 1.8); g.closePath(); g.fill();
    g.beginPath(); g.arc(12, 4.6, 3, 0.2, 2.2); g.fill();
    g.fillStyle = BONE_LIGHT; g.beginPath(); g.ellipse(-2, -1.6, 7, 0.8, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(11, -5.6, 1.5, 0, Math.PI * 2); g.fill();
}
// 骨片：一小截尖尖的碎骨（一頭骨節、一頭斷口），朝 +x
function drawBoneShard(g) {
    g.lineWidth = 1.1; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = BONE_WHITE;
    g.beginPath(); g.moveTo(-5, -1.6); g.lineTo(3, -1.2); g.lineTo(5.5, 0); g.lineTo(3, 1.2); g.lineTo(-5, 1.6); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.arc(-5, -1.6, 1.5, 0, Math.PI * 2); g.arc(-5, 1.6, 1.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = BONE_LIGHT; g.fillRect(-3.5, -0.9, 6, 0.7);
}
// 墓碑：一塊圓頂的灰色石碑（亮邊、裂紋、刻著一個十字），底下一圈翻起來的土
function drawGraveStone(g) {
    g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#6d4c41'; g.beginPath(); g.ellipse(0, 11, 11, 3.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#90a4ae';
    g.beginPath(); g.moveTo(-8, 11); g.lineTo(-8, -6); g.quadraticCurveTo(-8, -13, 0, -13); g.quadraticCurveTo(8, -13, 8, -6); g.lineTo(8, 11); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#607d8b'; g.beginPath(); g.moveTo(8, 11); g.lineTo(8, -6); g.quadraticCurveTo(8, -11, 5, -12.5); g.quadraticCurveTo(6, -6, 5, 11); g.closePath(); g.fill();
    g.strokeStyle = '#37474f'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(0, 3); g.moveTo(-3.5, -4.5); g.lineTo(3.5, -4.5); g.stroke();
    g.strokeStyle = '#455a64'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(-8, 1); g.lineTo(-5, 3); g.lineTo(-6, 6); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-4.5, -8.5, 2.2, 1.2, -0.6, 0, Math.PI * 2); g.fill();
}
// 一整條骨鏈：最長的鏈（配對間隔裡骷髏會走開一點，比 range 長一截）每 link 格一節脊椎骨
function getLinkStrip() {
    const L = BONE_LINK, w = Math.ceil(L.range * L.stretch);
    return skelSprites.get('linkStrip') || skelSprites.canvas('linkStrip', w * SKEL_PX, L.stripH * SKEL_PX, g => {
        g.scale(SKEL_PX, SKEL_PX); g.lineJoin = 'round';
        for (let x = L.link; x < w; x += L.link) { g.save(); g.translate(x, L.stripH / 2); drawLinkBone(g); g.restore(); }
    });
}
// 骨鏈的一節：一節脊椎骨，順著鏈子拉長的骨身、上下各一根往後斜的小突起（一節接一節就是一條脊椎）
function drawLinkBone(g) {
    g.lineWidth = 0.8; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = BONE_SHADE;
    g.beginPath(); g.moveTo(-1, -1.4); g.lineTo(-3, -3.2); g.lineTo(-1.8, -3.4); g.lineTo(1, -1.4); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-1, 1.4); g.lineTo(-3, 3.2); g.lineTo(-1.8, 3.4); g.lineTo(1, 1.4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = BONE_WHITE;
    g.beginPath(); g.moveTo(-3, -1.5); g.quadraticCurveTo(0, -2.1, 3, -1.5); g.quadraticCurveTo(3.6, 0, 3, 1.5); g.quadraticCurveTo(0, 2.1, -3, 1.5); g.quadraticCurveTo(-3.6, 0, -3, -1.5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = BONE_LIGHT; g.fillRect(-2, -1, 4, 0.6);
}
// 骨棘：骷髏腳邊一圈從地上斜斜往外插出來的尖骨刺（畫在地面層、骷髏底下：後排被身體擋住，左右和前排露出來）。
// 每根是一支彎的骨錐：骨白的亮面、骨黃的暗面、細描邊（粗描邊在原尺寸會把骨白吃掉，一團黑像海膽）
function drawBoneThorns(g) {
    const N = 8, R = 9, L = 13, W = 3.6;
    g.lineWidth = 0.8; g.strokeStyle = SHAPE_OUTLINE;
    // 從後排畫到前排，前面的蓋住後面的
    const order = Array.from({ length: N }, (_, i) => i).sort((p, q) => Math.sin(p * 2 * Math.PI / N) - Math.sin(q * 2 * Math.PI / N));
    for (const i of order) {
        const a = i * 2 * Math.PI / N + 0.2, c = Math.cos(a), s = Math.sin(a);
        const bx = c * R, by = s * R * 0.5, tx = c * (R + L), ty = s * (R + L) * 0.5 - 6;
        const nx = -s * W, ny = c * W * 0.5;
        g.fillStyle = BONE_SHADE;
        g.beginPath(); g.moveTo(bx - nx, by - ny); g.quadraticCurveTo((bx + tx) / 2 - nx * 0.3, (by + ty) / 2 - 2, tx, ty); g.lineTo(bx + nx, by + ny); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = BONE_WHITE;
        g.beginPath(); g.moveTo(bx - nx * 0.9, by - ny * 0.9); g.quadraticCurveTo((bx + tx) / 2 - nx * 0.3, (by + ty) / 2 - 2, tx, ty); g.lineTo(bx + nx * 0.1, by + ny * 0.1); g.closePath(); g.fill();
        g.fillStyle = '#6d4c41';
        g.beginPath(); g.ellipse(bx, by, W * 1.1, W * 0.45, 0, 0, Math.PI * 2); g.fill();
    }
}
// 骨棘畫在地面層（骷髏底下）
export function drawSkelGround(ctx) {
    if (!bl('boneThorns')) return;
    const S = BONE_THORNS.size, spr = skelSprite('thorns', S, drawBoneThorns);
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof SkeletonWarrior) || !inView(s.pos)) continue;
        const z = S * Math.max(1, s.radius / 10);
        ctx.drawImage(spr, s.pos.x - z / 2, s.pos.y + s.radius * 0.6 - z / 2, z, z);
    }
}
function drawSkelExtras(ctx) {
    const base = ctx.getTransform();
    // 一條鏈貼一次：先畫好一整條最長的骨鏈，每條鏈只貼需要的長度
    if (skelFx.links.length) {
        const strip = getLinkStrip(), max = strip.width / SKEL_PX, H = BONE_LINK.stripH;
        for (const [a, b] of skelFx.links) {
            const ax = a.pos.x, ay = a.pos.y, bx = b.pos.x, by = b.pos.y, len = Math.min(max, Math.hypot(bx - ax, by - ay));
            if (!inView({ x: (ax + bx) / 2, y: (ay + by) / 2 })) continue;
            // 鏈子掛在兩隻骷髏的腰上（pos 是腳底那一帶，掛在腳上會被身體蓋住、看起來像地上一排點）
            drawImageSliceAt(ctx, base, strip, ax, ay - BONE_LINK.waist, Math.atan2(by - ay, bx - ax), len * SKEL_PX, 0, -H / 2, len, H);
        }
        ctx.setTransform(base);
    }
    for (const g of skelFx.stones) {
        if (!inView(g)) continue;
        const G = GRAVE_STONE, S = G.size, up = Math.min(1, g.t / G.rise), out = Math.max(0, (g.t - (g.life - 0.3)) / 0.3);
        ctx.save();
        ctx.globalAlpha = 1 - out;
        ctx.beginPath(); ctx.rect(g.x - S, g.y - S * 1.5, S * 2, S * 1.5 + S * 0.4); ctx.clip();
        ctx.translate(g.x, g.y + (1 - up) * S * 0.8); ctx.rotate(g.tilt);
        ctx.drawImage(skelSprite('graveStone', S, drawGraveStone), -S / 2, -S * 0.75, S, S);
        ctx.restore();
    }
    // 骨錘：骷髏手上那根大腿骨從後往前掄過去（身後一道白色的揮擊弧），被打飛的怪身後拖兩道速度線
    for (const k of skelFx.smashes) {
        const S = SKEL_SMASH, e = Math.min(1, k.t / S.swing);
        if (e < 1 && inView(k)) {
            const ease = 1 - (1 - e) * (1 - e), a0 = k.ang - 1.7, rot = a0 + 2.1 * ease;
            ctx.save();
            ctx.globalAlpha = 0.55 * (1 - e * 0.6);
            ctx.strokeStyle = BONE_LIGHT; ctx.lineWidth = 6; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.arc(k.x, k.y, 26, a0, rot); ctx.stroke();
            ctx.restore();
            drawImageAt(ctx, base, skelSprite('boneClub', S.size, drawBoneClub), k.x, k.y, rot, 1, -2, -S.size / 2, S.size, S.size);
            ctx.setTransform(base);
        }
        const m = k.m;
        if (m && inView(m.pos)) {
            const v = m.knockVel, sp = Math.hypot(v.x, v.y) || 1, ux = v.x / sp, uy = v.y / sp, L = Math.min(22, sp * 0.05);
            ctx.strokeStyle = BONE_LIGHT; ctx.lineWidth = 2; ctx.lineCap = 'round';
            ctx.beginPath();
            for (const o of [-0.5, 0.5]) {
                const sx = m.pos.x - ux * m.radius - uy * o * m.radius, sy = m.pos.y - uy * m.radius + ux * o * m.radius;
                ctx.moveTo(sx, sy); ctx.lineTo(sx - ux * L, sy - uy * L);
            }
            ctx.stroke();
        }
    }
    if (skelFx.shards.length) {
        const spr = skelSprite('boneShard', BONE_SHRAPNEL.size, drawBoneShard), S = BONE_SHRAPNEL.size;
        for (const s of skelFx.shards) if (inView(s)) drawImageAt(ctx, base, spr, s.x, s.y, s.spin, 1, -S / 2, -S / 2, S, S);
        ctx.setTransform(base);
    }
    if (skelFx.skulls.length) {
        const S = SKULL_TOSS.size, a = skelSprite('skull', S, g => drawSkull(g, false)), b = skelSprite('skullBite', S, g => drawSkull(g, true));
        for (const k of skelFx.skulls) {
            if (!inView(k)) continue;
            ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(k.x, k.y + 14, 6, 2, 0, 0, Math.PI * 2); ctx.fill();
            drawImageAt(ctx, base, k.chomp > 0 ? b : a, k.x, k.y, k.chomp > 0 ? 0 : Math.sin(k.spin) * 0.6, 1, -S / 2, -S / 2, S, S);
        }
        ctx.setTransform(base);
    }
}

// ---------- 眼魔補到 14 種 ----------
const eyeFx = { trails: [], trailT: 0, splinters: [], mines: [], hatch: [], hatchBolts: [], hatchN: 0, vortex: [], vortexN: 0 };
const EYE_GOLD = '#ffc400', EYE_GOLD_LIGHT = '#fff8e1', EYE_IRIS = '#26a69a', EYE_SCLERA = '#f1ead6', STONE = '#90a4ae', STONE_DARK = '#546e7a';
const EYE_PX = 3, eyeSprites = spriteCache();
function eyeSprite(key, w, h, draw) {
    return eyeSprites.get(key) || eyeSprites.canvas(key, w * EYE_PX, h * EYE_PX, (g, c) => {
        g.translate(c.width / 2, c.height / 2); g.scale(EYE_PX, EYE_PX);
        g.lineJoin = 'round'; g.lineCap = 'round';
        draw(g);
    });
}
// 眼魔的彈打中（含觸手、爆裂、天眼那些算打中的）：石化、孵眼、漩瞳、瞳裂、僵視
export function eyeHitExtras(eye, m) {
    if (bl('eyeStone')) eyeStoneHit(eye, m);
    if (bl('eyeHatch') && ++eyeFx.hatchN % EYE_HATCH.every === 0) hatchEye(eye, m);
    if (bl('eyeVortex') && ++eyeFx.vortexN % EYE_VORTEX.every === 0) eyeFx.vortex.push({ x: m.pos.x, y: m.pos.y, t: 0, r: eyeVortexRadius(), dmg: Math.round(eye.attack * EYE_VORTEX.share), pulled: false, done: false });
    if (!m.isAlive) { if (bl('eyeSplinter')) eyeSplinter(eye, m); return; }
    if (bl('eyeSlow')) { const t = eyeSlowTime(); m.applySlow(EYE_SLOW.amount, t); m.eyeSlowUntil = Math.max(m.eyeSlowUntil || 0, worldTime + t); }
}
// 眼魔每攻擊一次：眩光、眼雷
export function eyeAttackExtras(eye, t) {
    if (bl('eyeFlash') && t && (eye.flashN = (eye.flashN || 0) + 1) % EYE_FLASH.every === 0) eyeFlash(eye, t);
    if (bl('eyeMine') && (eye.mineN = (eye.mineN || 0) + 1) % EYE_MINE.every === 0) eyeFx.mines.push({ x: eye.pos.x, y: eye.pos.y, t: 0, dmg: Math.round(eye.attack * EYE_MINE.share), seed: Math.random() * 6 });
}
// 每隻眼魔每格：怒視
export function eyeTick(eye) {
    if (gameState.betweenWaves) return;
    if (bl('eyeGlare') && !(eye.glareAt > worldTime)) {
        const m = nearestMonsters(eye.playerTransform.pos, EYE_GLARE.near, 1)[0];
        if (m) eyeGlare(eye, m);
    }
}
// 石化：同一隻怪 window 秒內第 hits 發
function eyeStoneHit(eye, m) {
    const S = EYE_STONE;
    if (m.stoneUntil > worldTime) return;
    if (!(worldTime - (m.stoneHitT ?? -1e9) <= S.window)) { m.stoneHitT = worldTime; m.stoneHits = 0; }
    if (++m.stoneHits < S.hits) return;
    m.stoneHits = 0; m.stoneHitT = -1e9;
    const dmg = Math.round(eye.attack * S.share);
    if (m.isAlive && m.stun(S.stone, { stars: false })) { m.stoneUntil = worldTime + S.stone; m.stoneAt = worldTime; m.stoneDmg = dmg; if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, STONE, 8, 50, 0.35, 2.5); }
    else stoneShatter(m.pos, dmg);
}
export function eyeStoneOnKill(m) {
    if (!(m.stoneUntil > worldTime)) return;
    m.stoneUntil = 0;
    stoneShatter(m.pos, m.stoneDmg);
}
function stoneShatter(pos, dmg) {
    const c = { x: pos.x, y: pos.y };
    monsterGrid.forEachTouching(c, EYE_STONE.r, o => { if (o.isAlive) o.takeDamage(dmg); });
    if (inView(c) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new StoneShatterEffect(c, EYE_STONE.r));
}
// 石殼碎開：一圈灰石塊往外噴、地上一圈灰色的震波
class StoneShatterEffect extends TimedEffect {
    constructor(pos, r) {
        super(pos, 0.45);
        this.r = r;
        this.bits = Array.from({ length: 8 }, (_, i) => ({ a: i * Math.PI / 4 + Math.random() * 0.5, v: 0.6 + Math.random() * 0.5, s: 2.5 + Math.random() * 2.5, rot: Math.random() * 3 }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, r = this.r;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        const rr = r * (0.3 + 0.7 * Math.min(1, k * 2));
        for (const [w, c] of [[5, SHAPE_OUTLINE], [2.5, STONE]]) { ctx.lineWidth = w * (1 - k) + 1; ctx.strokeStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.lineWidth = 1.4; ctx.strokeStyle = SHAPE_OUTLINE;
        for (const b of this.bits) {
            const d = r * 0.8 * b.v * k, h = Math.sin(Math.min(1, k * 1.3) * Math.PI) * 22 * b.v;
            const bx = x + Math.cos(b.a) * d, by = y + Math.sin(b.a) * d * 0.45 - h - 10, s = b.s;
            ctx.fillStyle = b.v > 0.85 ? STONE : STONE_DARK;
            ctx.beginPath(); ctx.moveTo(bx - s, by + s * 0.4); ctx.lineTo(bx - s * 0.3, by - s); ctx.lineTo(bx + s, by - s * 0.2); ctx.lineTo(bx + s * 0.4, by + s); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 孵眼：被打的怪身上冒出一隻小眼魔
function hatchEye(eye, m) {
    eyeFx.hatch.push({ x: m.pos.x, y: m.pos.y - 12, t: 0, cd: 0.4, atk: eye.attack, seed: Math.random() * 6 });
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 12, EYE_GOLD, 8, 70, 0.4, 2);
}
// 瞳裂：打倒的那隻炸出碎瞳，飛向最近的幾隻
function eyeSplinter(eye, m) {
    const S = EYE_SPLINTER, n = blessVal('eyeSplinter'), ts = nearestMonsters(m.pos, S.reach, n, m);
    if (!ts.length) return;
    const dmg = Math.round(eye.attack * S.share);
    for (let i = 0; i < n; i++) eyeFx.splinters.push({ x: m.pos.x, y: m.pos.y - 6, t: ts[i % ts.length], dmg, spin: Math.random() * 6 });
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, EYE_SCLERA, 5, 70, 0.3, 2);
}
// 眩光：朝目標閃一道扇形強光
function eyeFlash(eye, t) {
    const F = EYE_FLASH, R = eyeFlashReach(), a0 = Math.atan2(t.pos.y - eye.pos.y, t.pos.x - eye.pos.x), dmg = Math.round(eye.attack * F.share);
    monsterGrid.forEachTouching(eye.pos, R, m => {
        if (!m.isAlive) return;
        const da = Math.atan2(m.pos.y - eye.pos.y, m.pos.x - eye.pos.x) - a0;
        if (Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) > F.half) return;
        m.takeDamage(dmg);
        if (m.isAlive) m.stun(F.stun);
    });
    const c = { x: eye.pos.x, y: eye.pos.y - (eye.lift || 0) };
    if (inView(c)) gameState.visualEffects.push(new EyeFlashEffect(c, a0, R));
}
// 一道扇形的強光：從眼魔往外張開，中間白、邊緣金，往外淡掉；扇形邊上兩道亮線
class EyeFlashEffect extends TimedEffect {
    constructor(pos, a, r) { super({ x: pos.x, y: pos.y }, 0.3); this.a = a; this.r = r; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, H = EYE_FLASH.half, R = this.r * (0.5 + 0.5 * Math.min(1, k * 3));
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.8;
        const g = ctx.createRadialGradient(x, y, 4, x, y, R);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, 'rgba(255, 236, 179, 0.85)'); g.addColorStop(1, 'rgba(255, 196, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, this.a - H, this.a + H); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = EYE_GOLD_LIGHT; ctx.lineWidth = 2;
        ctx.beginPath();
        for (const s of [-1, 1]) { ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(this.a + s * H) * R * 0.9, y + Math.sin(this.a + s * H) * R * 0.9); }
        ctx.stroke();
        ctx.restore();
    }
}
// 眼雷炸開：一隻金邊的大眼睛猛地睜開又閉上（上下眼皮合起來），同時一圈金光往外炸
class EyeMinePopEffect extends TimedEffect {
    constructor(pos, r) { super(pos, 0.4); this.r = r; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, w = 14, open = Math.max(0, 1 - k * 2.5) * 8;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        const rr = this.r * (0.3 + 0.7 * Math.min(1, k * 2));
        for (const [lw, c] of [[5, SHAPE_OUTLINE], [2.5, EYE_GOLD]]) { ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.beginPath(); ctx.ellipse(x, y + 8, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - open * 2, x + w, y); ctx.quadraticCurveTo(x, y + open * 2, x - w, y); ctx.closePath();
        ctx.fillStyle = EYE_SCLERA; ctx.fill();
        if (open > 1.5) {
            ctx.save(); ctx.clip();
            ctx.fillStyle = EYE_IRIS; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SHAPE_OUTLINE; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }
        ctx.lineWidth = 2; ctx.strokeStyle = SHAPE_OUTLINE; ctx.stroke();
        ctx.strokeStyle = EYE_GOLD; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - open * 2, x + w, y); ctx.stroke();
        ctx.restore();
    }
}
// 漩瞳：開的那一下把圈裡的怪往中心捲（首領捲不動），收攏時中心那一小圈挨
function updateVortex(dt) {
    const V = EYE_VORTEX, f = CONFIG.nova.knockbackFriction;
    for (let i = eyeFx.vortex.length - 1; i >= 0; i--) {
        const v = eyeFx.vortex[i];
        v.t += dt;
        if (!v.pulled) {
            v.pulled = true;
            monsterGrid.forEachTouching(v, v.r, m => {
                if (!m.isAlive) return;
                const dx = v.x - m.pos.x, dy = v.y - m.pos.y, d = Math.hypot(dx, dy);
                if (d > 8) m.knockVel = { x: dx / d * (d - 8) * f, y: dy / d * (d - 8) * f };
            });
        }
        if (!v.done && v.t >= V.life) {
            v.done = true;
            monsterGrid.forEachTouching(v, V.core, m => { if (m.isAlive) m.takeDamage(v.dmg); });
            if (inView(v)) { addWorldFx({ kind: 'ring', x: v.x, y: v.y, r0: 4, r1: V.core, width: 3, color: EYE_GOLD_LIGHT, life: 0.22 }); spawnParticles(v.x, v.y, EYE_GOLD, 8, 90, 0.3, 2); }
        }
        if (v.t >= V.life + 0.2) eyeFx.vortex.splice(i, 1);
    }
}
// 怒視：瞪貼近法師的那隻怪
function eyeGlare(eye, src) {
    eye.glareAt = worldTime + EYE_GLARE.cd;
    const n = blessVal('eyeGlare'), dmg = Math.round(eye.attack * EYE_GLARE.share), f = CONFIG.nova.knockbackFriction;
    for (let i = 0; i < n && src.isAlive; i++) src.takeDamage(dmg);
    if (src.isAlive) { const dx = src.pos.x - eye.pos.x, dy = src.pos.y - eye.pos.y, d = Math.hypot(dx, dy) || 1; src.knockVel = { x: dx / d * EYE_GLARE.push * f, y: dy / d * EYE_GLARE.push * f }; }
    const c = { x: eye.pos.x, y: eye.pos.y - (eye.lift || 0) };
    if (inView(c)) gameState.visualEffects.push(new GlareEffect(c, src.pos, n));
}
// 瞪回去：眼魔射出 n 道並排的金色視線打在那隻怪身上（深色描邊、白芯），打中的地方一圈金色星光
class GlareEffect extends TimedEffect {
    constructor(from, to, n) { super({ x: from.x, y: from.y }, 0.25); this.to = { x: to.x, y: to.y }; this.n = Math.min(n, 6); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, tx = this.to.x, ty = this.to.y;
        const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy) || 1, px = -dy / d, py = dx / d;
        ctx.save();
        ctx.globalAlpha = 1 - k * k;
        ctx.lineCap = 'round';
        for (let i = 0; i < this.n; i++) {
            const o = (i - (this.n - 1) / 2) * 3.2;
            for (const [w, c] of [[4.5, SHAPE_OUTLINE], [2.6, EYE_GOLD], [1, '#ffffff']]) {
                ctx.strokeStyle = c; ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(x + px * o, y + py * o); ctx.lineTo(tx + px * o * 0.3, ty + py * o * 0.3); ctx.stroke();
            }
        }
        ctx.fillStyle = EYE_GOLD_LIGHT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        const s = 7 + k * 5;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, r = i % 2 ? s * 0.4 : s; ctx.lineTo(tx + Math.cos(a) * r, ty + Math.sin(a) * r); }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 光痕：一段金光
function addEyeTrail(a, b, atk) {
    eyeFx.trails.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, t: 0, life: eyeTrailLife(), dmg: Math.max(1, Math.round(atk * EYE_TRAIL.share)) });
}
function updateEyeExtras(dt) {
    const T = EYE_TRAIL, tr = eyeFx.trails;
    if (tr.length) {
        let w = 0;
        for (const s of tr) { s.t += dt; if (s.t < s.life) tr[w++] = s; }
        tr.length = w;
        if ((eyeFx.trailT -= dt) <= 0 && !gameState.betweenWaves) {
            eyeFx.trailT = T.tick;
            for (const s of tr) {
                const a = { x: s.ax, y: s.ay }, b = { x: s.bx, y: s.by }, c = { x: (s.ax + s.bx) / 2, y: (s.ay + s.by) / 2 }, half = Math.hypot(s.bx - s.ax, s.by - s.ay) / 2;
                monsterGrid.forEachInRadius(c, half + T.half + 40, m => {
                    if (!m.isAlive) return;
                    const r = T.half + m.radius;
                    if (segDistSq(a, b, m.pos) <= r * r) m.takeDamage(s.dmg);
                });
            }
        }
    }
    const S = EYE_SPLINTER;
    for (let i = eyeFx.splinters.length - 1; i >= 0; i--) {
        const s = eyeFx.splinters[i];
        s.spin += dt * 14;
        if (!s.t.isAlive) { s.t = nearestMonsters(s, S.reach, 1)[0]; if (!s.t) { eyeFx.splinters.splice(i, 1); continue; } }
        const dx = s.t.pos.x - s.x, dy = s.t.pos.y - s.y, d = Math.hypot(dx, dy) || 1, v = S.speed * dt;
        s.x += dx / d * Math.min(v, d); s.y += dy / d * Math.min(v, d);
        if (d > s.t.radius) continue;
        s.t.takeDamage(s.dmg);
        eyeFx.splinters.splice(i, 1);
        if (inView(s)) spawnParticles(s.x, s.y, EYE_IRIS, 3, 50, 0.2, 1.8);
    }
    const M = EYE_MINE;
    if (eyeFx.mines.length) {
        const R = eyeMineRadius();
        for (let i = eyeFx.mines.length - 1; i >= 0; i--) {
            const k = eyeFx.mines[i];
            k.t += dt;
            if (k.t >= M.life) { eyeFx.mines.splice(i, 1); continue; }
            if (gameState.betweenWaves || !nearestMonsters(k, M.trigger, 1).length) continue;
            eyeFx.mines.splice(i, 1);
            monsterGrid.forEachTouching(k, R, m => { if (m.isAlive) m.takeDamage(k.dmg); });
            if (inView(k)) gameState.visualEffects.push(new EyeMinePopEffect({ x: k.x, y: k.y - 4 }, R));
        }
    }
    const H = EYE_HATCH;
    for (let i = eyeFx.hatch.length - 1; i >= 0; i--) {
        const h = eyeFx.hatch[i];
        h.t += dt;
        if (h.t >= H.life) { eyeFx.hatch.splice(i, 1); if (inView(h)) spawnParticles(h.x, h.y, EYE_GOLD, 8, 60, 0.35, 2); continue; }
        if ((h.cd -= dt) > 0 || gameState.betweenWaves) continue;
        const t = nearestMonsters(h, H.range, 1)[0];
        if (!t) continue;
        h.cd = H.rate;
        h.face = t.pos.x >= h.x ? 1 : -1;
        eyeFx.hatchBolts.push({ x: h.x, y: h.y, t, dmg: Math.round(h.atk * H.share) });
    }
    for (let i = eyeFx.hatchBolts.length - 1; i >= 0; i--) {
        const b = eyeFx.hatchBolts[i];
        if (!b.t.isAlive) { eyeFx.hatchBolts.splice(i, 1); continue; }
        const dx = b.t.pos.x - b.x, dy = b.t.pos.y - b.y, d = Math.hypot(dx, dy) || 1, v = H.speed * dt;
        b.x += dx / d * Math.min(v, d); b.y += dy / d * Math.min(v, d);
        if (d > b.t.radius) continue;
        b.t.takeDamage(b.dmg);
        eyeFx.hatchBolts.splice(i, 1);
        if (inView(b)) spawnParticles(b.x, b.y, EYE_GOLD, 3, 50, 0.2, 1.8);
    }
}

// ---------- 怨靈補到 14 種 ----------
const wraithFx = { mists: [], mistT: 0, clung: new Set(), clingT: 0, ghosts: [], gate: null, gateT: WRAITH_GATE.every, mantleT: 0, paradeT: WRAITH_PARADE.every };
const WRAITH_TEAL = '#4db6ac', WRAITH_LIGHT = '#b2ebf2', WRAITH_PALE = '#e0f7fa';
// 沒有怨靈經手的（冥袍、鬼門）：照怨靈現在的等級算爆炸傷害
function wraithLevelBlast() { return Math.round(CONFIG.wraith.explosionBaseDamage * (1 + gameState.units.Wraith.level * CONFIG.wraith.upgradeBonus)); }
// 光環跳到一隻怪：纏身、驚魂
export function wraithAuraHit(w, m) {
    const E = w.explosionDamage();
    if (bl('wraithStartle')) {
        if (!(worldTime - (m.auraSeenAt ?? -1e9) <= WRAITH_STARTLE.gone)) {
            const n = blessVal('wraithStartle'), dmg = Math.round(E * WRAITH_STARTLE.share);
            for (let i = 0; i < n && m.isAlive; i++) m.takeDamage(dmg);
            if (inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new StartleEffect(m));
        }
        m.auraSeenAt = worldTime;
    }
    if (bl('wraithOverlap') && m.isAlive) {
        const O = WRAITH_OVERLAP;
        if (m.auraBy && m.auraBy !== w && worldTime - m.auraAt <= O.window && !(worldTime - (m.overlapAt ?? -1e9) < O.cd)) {
            m.overlapAt = worldTime;
            const n = blessVal('wraithOverlap'), dmg = Math.round(E * O.share);
            for (let i = 0; i < n && m.isAlive; i++) m.takeDamage(dmg);
            if (inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new OverlapEffect(m, m.auraBy, w));
        }
        m.auraBy = w; m.auraAt = worldTime;
    }
    if (bl('wraithCurse') && m.isAlive) {
        m.curseUntil = worldTime + WRAITH_CURSE.time;
        m.curseDmg = Math.max(1, Math.round(E * wraithCurseShare()));
        wraithFx.cursed.add(m);
    }
    if (bl('wraithCling') && m.isAlive) {
        m.clingUntil = worldTime + wraithClingTime();
        m.clingDmg = Math.max(1, Math.round(E * WRAITH_CLING.share));
        wraithFx.clung.add(m);
    }
}
// 每隻怨靈每格：冥霧、勾魂、鬼爪、百鬼夜行的衝刺
export function wraithTick(w, dt) {
    if (w.parade) { paradeStep(w, dt); return; }
    if (gameState.betweenWaves) return;
    if (bl('wraithMist')) {
        const last = w.mistAt || (w.mistAt = { x: w.pos.x, y: w.pos.y });
        if (distanceSq(last, w.pos) >= WRAITH_MIST.step * WRAITH_MIST.step) {
            last.x = w.pos.x; last.y = w.pos.y;
            wraithFx.mists.push({ x: w.pos.x, y: w.pos.y + 6, t: 0, life: wraithMistLife(), dmg: Math.max(1, Math.round(w.explosionDamage() * WRAITH_MIST.share)), seed: Math.random() * 6 });
        }
    }
    if (bl('wraithHook') && (w.hookT = (w.hookT ?? Math.random() * WRAITH_HOOK.every) - dt) <= 0) {
        w.hookT = wraithHookEvery();
        wraithHook(w);
    }
}
// 勾魂：光環外最近的一隻，勾到怨靈身邊
function wraithHook(w) {
    const R = w.slowRadius, H = WRAITH_HOOK, rSq = R * R;
    let best = null, bd = Infinity;
    monsterGrid.forEachInRadius(w.pos, R * H.reach, m => {
        if (!m.isAlive) return;
        const d = distanceSq(w.pos, m.pos);
        if (d > rSq && d < bd) { bd = d; best = m; }
    });
    if (!best) return;
    const d = Math.sqrt(bd), go = d - R * H.into, f = CONFIG.nova.knockbackFriction;
    best.takeDamage(Math.round(w.explosionDamage() * H.share));
    if (best.isAlive) best.knockVel = { x: (w.pos.x - best.pos.x) / d * go * f, y: (w.pos.y - best.pos.y) / d * go * f };
    if (inView(w.pos) || inView(best.pos)) gameState.visualEffects.push(new SoulHookEffect(w, best));
}
// 怨咒：你的魂彈打中下了咒的怪就引爆
export function wraithCursePop(m) {
    if (!m.isAlive || !(m.curseUntil > worldTime)) return;
    m.curseUntil = 0;
    wraithFx.cursed.delete(m);
    const at = { x: m.pos.x, y: m.pos.y - m.imageHeight * 0.5 - 8 };
    m.takeDamage(m.curseDmg);
    if (inView(at) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new CursePopEffect(at));
}
// 怪最擠的地方：c 身邊 reach 內，身邊 r 內怪最多的那隻怪的位置
function crowdSpot(c, reach, r) {
    let best = null, bn = 0;
    monsterGrid.forEachInRadius(c, reach, m => {
        if (!m.isAlive) return;
        let n = 0;
        monsterGrid.forEachTouching(m.pos, r, o => { if (o.isAlive) n++; return false; });
        if (n > bn) { bn = n; best = m; }
    });
    return best ? { x: best.pos.x, y: best.pos.y } : null;
}
// 百鬼夜行：衝刺中的那隻怨靈每格往終點走
function paradeStep(w, dt) {
    const p = w.parade;
    p.t += dt;
    const k = Math.min(1, p.t / WRAITH_PARADE.time), e = 1 - (1 - k) * (1 - k);
    w.pos.x = p.x0 + (p.x1 - p.x0) * e; w.pos.y = p.y0 + (p.y1 - p.y0) * e;
    if (k < 1) return;
    w.parade = null;
    if (monsterGrid.anyWithinShared(w.pos, w.slowRadius)) w.applySlowAura();
}
function updateWraithExtras(dt) {
    const fight = !gameState.betweenWaves;
    // 冥霧
    const M = WRAITH_MIST;
    if (wraithFx.mists.length) {
        let n = 0;
        for (const s of wraithFx.mists) { s.t += dt; if (s.t < s.life) wraithFx.mists[n++] = s; }
        wraithFx.mists.length = n;
        if ((wraithFx.mistT -= dt) <= 0 && fight) {
            wraithFx.mistT = M.tick;
            for (const s of wraithFx.mists) monsterGrid.forEachTouching(s, M.r, m => { if (!m.isAlive) return; m.applySlow(M.slow, M.tick + 0.1); m.takeDamage(s.dmg); });
        }
    }
    // 纏身
    if (wraithFx.clung.size && (wraithFx.clingT -= dt) <= 0) {
        wraithFx.clingT = WRAITH_CLING.tick;
        for (const m of wraithFx.clung) {
            if (!m.isAlive || !(m.clingUntil > worldTime)) { wraithFx.clung.delete(m); continue; }
            if (fight) m.takeDamage(m.clingDmg);
        }
    }
    // 怨咒：咒到期或怪死了就拿掉
    if (wraithFx.cursed.size) for (const m of wraithFx.cursed) if (!m.isAlive || !(m.curseUntil > worldTime)) wraithFx.cursed.delete(m);
    // 小鬼魂（鬼門）：先往外飄一下再轉向最近的怪
    const S = WRAITH_GHOST;
    for (let i = wraithFx.ghosts.length - 1; i >= 0; i--) {
        const g = wraithFx.ghosts[i];
        g.age += dt;
        if (g.age > 3) { wraithFx.ghosts.splice(i, 1); continue; }
        if (g.age > 0.2 && (!g.t || !g.t.isAlive)) g.t = nearestMonsters(g, S.reach, 1)[0] || null;
        if (g.t) {
            const dx = g.t.pos.x - g.x, dy = g.t.pos.y - g.y, d = Math.hypot(dx, dy) || 1, turn = Math.min(1, dt * 8);
            g.vx += (dx / d - g.vx) * turn; g.vy += (dy / d - g.vy) * turn;
            if (d <= g.t.radius + 4) {
                wraithFx.ghosts.splice(i, 1);
                const c = { x: g.x, y: g.y };
                monsterGrid.forEachTouching(c, S.r, m => { if (m.isAlive) m.takeDamage(g.dmg); });
                if (inView(c)) { addWorldFx({ kind: 'ring', x: c.x, y: c.y, r0: 6, r1: S.r, width: 3, color: WRAITH_LIGHT, life: 0.3 }); spawnParticles(c.x, c.y, WRAITH_LIGHT, 6, 70, 0.3, 2); }
                continue;
            }
        }
        const v = S.speed * (g.age < 0.2 ? 0.5 : 1) * dt;
        g.x += g.vx * v; g.y += g.vy * v;
    }
    // 冥袍：你身邊的光環
    const p = gameState.player;
    if (bl('wraithMantle') && p && fight && (wraithFx.mantleT -= dt) <= 0) {
        wraithFx.mantleT = WRAITH_MANTLE.tick;
        const dmg = wraithAuraDamage(gameState.units.Wraith.level);
        monsterGrid.forEachTouching(p.pos, wraithMantleRadius(), m => {
            if (!m.isAlive) return;
            markPyre(m);
            m.applySlow(WRAITH_MANTLE.slow, CONFIG.wraith.slowDuration);
            m.takeDamage(dmg + frostBite(m));
        });
    }
    // 鬼門
    if (bl('wraithGate') && p && fight) {
        const G = WRAITH_GATE;
        if (wraithFx.gate) {
            const g = wraithFx.gate;
            g.t += dt;
            if ((g.cd -= dt) <= 0 && g.t < G.life) {
                g.cd = G.rate;
                const a = Math.random() * Math.PI * 2;
                wraithFx.ghosts.push({ x: g.x, y: g.y - 14, vx: Math.cos(a) * 0.4, vy: -0.8, t: null, age: 0, dmg: Math.round(wraithLevelBlast() * S.share) });
            }
            if (g.t >= G.life + 0.4) wraithFx.gate = null;
        } else if ((wraithFx.gateT -= dt) <= 0) {
            const spot = crowdSpot(p.pos, G.reach, 50);
            if (spot) { wraithFx.gateT = G.every; wraithFx.gate = { x: spot.x, y: spot.y, t: 0, cd: 0.3 }; }
        }
    }
    // 百鬼夜行
    if (bl('wraithParade') && p && fight && (wraithFx.paradeT -= dt) <= 0) {
        const P = WRAITH_PARADE, spot = crowdSpot(p.pos, P.reach, 50);
        if (spot) {
            wraithFx.paradeT = P.every;
            for (const w of gameState.summons) {
                if (!w.isAlive || !(w instanceof Wraith) || w.haunt) continue;
                const a = Math.random() * Math.PI * 2, r = Math.random() * P.spread;
                w.parade = { t: 0, x0: w.pos.x, y0: w.pos.y, x1: spot.x + Math.cos(a) * r, y1: spot.y + Math.sin(a) * r * 0.6 };
                if (inView(w.pos)) gameState.visualEffects.push(new ParadeTrailEffect(w));
            }
        }
    }
}
// 驚魂：怪頭上冒出一隻青色小鬼魂「哇」地張大嘴往上竄，旁邊三道驚嚇線
class StartleEffect extends TimedEffect {
    constructor(m) { super({ x: m.pos.x, y: m.pos.y - m.imageHeight * 0.5 - 4 }, 0.45); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x } = this.pos, y = this.pos.y - k * 14, S = 14;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        ctx.drawImage(ghostSprite(true), x - S / 2, y - S / 2, S, S);
        ctx.strokeStyle = WRAITH_PALE; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        ctx.beginPath();
        for (const a of [-2.4, -1.57, -0.7]) { ctx.moveTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); ctx.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13); }
        ctx.stroke();
        ctx.restore();
    }
}
// 勾魂：從怨靈甩出一條青色的魂索，尖端一個鉤子勾住怪，往回收
class SoulHookEffect extends TimedEffect {
    constructor(w, m) { super({ x: w.pos.x, y: w.pos.y }, 0.35); this.w = w; this.m = m; this.to = { x: m.pos.x, y: m.pos.y }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = this.w.pos, b = this.m.isAlive ? this.m.pos : this.to;
        const reach = k < 0.35 ? k / 0.35 : 1, ex = a.x + (b.x - a.x) * reach, ey = a.y + (b.y - a.y) * reach;
        const mx = (a.x + ex) / 2 + (ey - a.y) * 0.15, my = (a.y + ey) / 2 - (ex - a.x) * 0.15;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 3);
        ctx.lineCap = 'round';
        for (const [w, c] of [[4.5, SHAPE_OUTLINE], [2.4, WRAITH_TEAL], [1, WRAITH_PALE]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
        }
        const ang = Math.atan2(ey - my, ex - mx);
        ctx.translate(ex, ey); ctx.rotate(ang);
        for (const [w, c] of [[4, SHAPE_OUTLINE], [2, WRAITH_PALE]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(4, 0); ctx.arc(4, 4, 4, -Math.PI / 2, Math.PI * 0.6); ctx.stroke();
        }
        ctx.restore();
    }
}
// 百鬼夜行：衝過去的那隻怨靈身後拖一道青色的殘影
class ParadeTrailEffect extends TimedEffect {
    constructor(w) { super({ x: w.pos.x, y: w.pos.y }, WRAITH_PARADE.time + 0.2); this.w = w; }
    draw(ctx) {
        const w = this.w, a = this.pos;
        if (!w.isAlive) return;
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / 0.2) * 0.7;
        ctx.lineCap = 'round';
        for (const [lw, c] of [[10, 'rgba(77, 182, 172, 0.35)'], [3, WRAITH_LIGHT]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(w.pos.x, w.pos.y); ctx.stroke();
        }
        ctx.restore();
    }
}
// 小鬼魂：半透明的青色鬼魂（GHOST_PATH，跟怨靈同一族），兩個深色眼洞；startled＝張大嘴的那一張（驚魂）
const ghostSprites = {};
function ghostSprite(startled = false) {
    const key = startled ? 'boo' : 'ghost';
    return (ghostSprites[key] || (ghostSprites[key] = spriteOnce(48, 48, g => {
        g.scale(0.75, 0.75);
        const P = new Path2D(GHOST_PATH);
        g.fillStyle = 'rgba(128, 203, 196, 0.92)'; g.fill(P);
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 4; g.stroke(P);
        g.fillStyle = 'rgba(224, 247, 250, 0.7)'; g.beginPath(); g.ellipse(24, 18, 8, 5, -0.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = SHAPE_OUTLINE;
        g.beginPath(); g.ellipse(26, 27, 3.5, 4.5, 0, 0, Math.PI * 2); g.ellipse(38, 27, 3.5, 4.5, 0, 0, Math.PI * 2); g.fill();
        if (startled) { g.beginPath(); g.ellipse(32, 39, 4, 5.5, 0, 0, Math.PI * 2); g.fill(); }
    })))();
}
// 鬼域交疊：兩隻怨靈各朝怪甩出一道青色的弧波，在怪身上交叉成一個 X，交點亮一下
class OverlapEffect extends TimedEffect {
    constructor(m, a, b) {
        super({ x: m.pos.x, y: m.pos.y }, 0.35);
        this.m = m;
        this.angs = [a, b].map(w => Math.atan2(m.pos.y - w.pos.y, m.pos.x - w.pos.x));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, p = this.m.isAlive ? this.m.pos : this.pos, R = 10 + k * 10;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        ctx.lineCap = 'round';
        for (const a of this.angs) {
            for (const [w, c] of [[4.5, SHAPE_OUTLINE], [2.4, WRAITH_LIGHT]]) {
                ctx.strokeStyle = c; ctx.lineWidth = w;
                ctx.beginPath(); ctx.arc(p.x - Math.cos(a) * R, p.y - Math.sin(a) * R, R, a - 0.9, a + 0.9); ctx.stroke();
            }
        }
        ctx.fillStyle = WRAITH_PALE; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        const s = 6 * (1 - k * 0.5);
        ctx.beginPath(); ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s * 0.35, p.y); ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s * 0.35, p.y); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 冥霧：一團貼地的灰白霧（幾顆疊起來的軟圓，中間濃、邊緣淡），上面兩道捲起的霧絲 —— 要比怨靈光環的青色白，疊在光環上才分得出來
function drawMistPuff(g) {
    for (const [x, y, r, a] of [[-9, 2, 10, 0.6], [8, 2, 11, 0.6], [0, -3, 12, 0.75], [-2, 4, 9, 0.8]]) {
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(236, 239, 241, ${a})`); gr.addColorStop(0.6, `rgba(207, 216, 220, ${a * 0.6})`); gr.addColorStop(1, 'rgba(207, 216, 220, 0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(255, 255, 255, 0.7)'; g.lineWidth = 1.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-12, 0); g.quadraticCurveTo(-4, -6, 3, -1); g.quadraticCurveTo(7, 2, 10, -3); g.stroke();
    g.beginPath(); g.moveTo(-5, 5); g.quadraticCurveTo(2, 1, 8, 5); g.stroke();
}
// 纏身：一縷青色的怨氣從怪的腳下往上捲一圈（像一條半透明的鬼尾巴纏著牠）
function drawCling(g) {
    g.lineCap = 'round';
    for (const [w, c] of [[3.2, 'rgba(0, 105, 92, 0.6)'], [1.6, 'rgba(178, 235, 242, 0.9)']]) {
        g.strokeStyle = c; g.lineWidth = w;
        g.beginPath();
        for (let i = 0; i <= 30; i++) { const t = i / 30, a = t * Math.PI * 3.2, r = 9 - t * 3; g.lineTo(Math.cos(a) * r, 9 - t * 18 + Math.sin(a) * r * 0.35); }
        g.stroke();
    }
    g.fillStyle = WRAITH_PALE; g.beginPath(); g.arc(Math.cos(Math.PI * 3.2) * 6, -9 + Math.sin(Math.PI * 3.2) * 2, 1.6, 0, Math.PI * 2); g.fill();
}
// 鬼門：兩根歪斜的墓石柱撐著一道拱，拱裡一團轉動的青色漩渦
function drawGate(ctx, g) {
    const { x, y } = g, k = Math.min(1, g.t / 0.3), out = Math.max(0, (g.t - WRAITH_GATE.life) / 0.4), s = k * (1 - out);
    if (s <= 0) return;
    ctx.save();
    ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'; ctx.beginPath(); ctx.ellipse(0, 4, 26, 7, 0, 0, Math.PI * 2); ctx.fill();
    const swirl = ctx.createRadialGradient(0, -18, 2, 0, -18, 18);
    swirl.addColorStop(0, 'rgba(224, 247, 250, 0.95)'); swirl.addColorStop(0.5, 'rgba(77, 182, 172, 0.8)'); swirl.addColorStop(1, 'rgba(0, 105, 92, 0.6)');
    ctx.fillStyle = swirl; ctx.beginPath(); ctx.ellipse(0, -18, 14, 20, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = WRAITH_PALE; ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) { const a = worldTime * 4 + i * 2.1; ctx.beginPath(); ctx.ellipse(0, -18, 10 - i * 3, 15 - i * 4, 0, a, a + 2); ctx.stroke(); }
    ctx.lineWidth = 2; ctx.strokeStyle = SHAPE_OUTLINE;
    for (const sx of [-1, 1]) {
        ctx.fillStyle = '#78909c';
        ctx.beginPath(); ctx.moveTo(sx * 15, 4); ctx.lineTo(sx * 15, -34); ctx.lineTo(sx * 22, -36); ctx.lineTo(sx * 23, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#90a4ae';
    ctx.beginPath(); ctx.moveTo(-24, -34); ctx.quadraticCurveTo(0, -50, 24, -34); ctx.lineTo(22, -29); ctx.quadraticCurveTo(0, -43, -22, -29); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
}
// 冥霧、冥袍、鬼門畫在地面層（怪、兵底下）
const MIST_LEVELS = 4;
export function drawWraithGround(ctx) {
    if (wraithFx.mists.length) {
        const spr = mistSprite(), S = WRAITH_MIST.r * 2.2;
        for (let lv = 0; lv < MIST_LEVELS; lv++) {
            ctx.globalAlpha = (lv + 1) / MIST_LEVELS;
            for (const s of wraithFx.mists) {
                const left = Math.min(1, (s.life - s.t) / 0.8, s.t / 0.25);
                if (Math.min(MIST_LEVELS - 1, Math.floor(left * MIST_LEVELS)) !== lv || !inView(s)) continue;
                ctx.drawImage(spr, s.x - S / 2, s.y - S * 0.3, S, S * 0.6);
            }
        }
        ctx.globalAlpha = 1;
    }
    const p = gameState.player;
    if (bl('wraithMantle') && p) {
        const r = wraithMantleRadius();
        ctx.save();
        ctx.globalAlpha = LINGER_DRAW.alpha;
        ctx.drawImage(getAuraSprite(CONFIG.wraith.color, r, r * 0.2), p.pos.x - r, p.pos.y - r, r * 2, r * 2);
        ctx.strokeStyle = LINGER_DRAW.ring; ctx.lineWidth = 2; ctx.setLineDash(LINGER_DRAW.dash);
        ctx.lineDashOffset = -worldTime * LINGER_DRAW.spin;
        ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, r * 0.96, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 咒印：外圈一道青色的符環（四個刻痕）、裡面一張深色的哭嚎鬼臉（兩個眼洞、一張往下拉的嘴）
function drawCurseSigil(g) {
    g.lineWidth = 1; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(0, 77, 64, 0.85)'; g.beginPath(); g.arc(0, 0, 6.4, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = WRAITH_LIGHT; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.moveTo(Math.cos(a) * 5, Math.sin(a) * 5); g.lineTo(Math.cos(a) * 7.2, Math.sin(a) * 7.2); g.stroke(); }
    g.fillStyle = WRAITH_PALE;
    g.beginPath(); g.ellipse(-1.6, -1, 1, 1.3, 0, 0, Math.PI * 2); g.ellipse(1.6, -1, 1, 1.3, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(0, 2.2, 1, 1.5, 0, 0, Math.PI * 2); g.fill();
}
const curseSprite = spriteOnce(16 * 3, 16 * 3, g => { g.translate(24, 24); g.scale(3, 3); drawCurseSigil(g); });
// 怨咒引爆：咒印撐大碎開，一圈青光、四片符紋往外飛
class CursePopEffect extends TimedEffect {
    constructor(at) { super(at, 0.3); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, S = WRAITH_CURSE.size * (1 + k);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(curseSprite(), x - S / 2, y - S / 2, S, S);
        ctx.strokeStyle = WRAITH_LIGHT; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, 6 + k * 18, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = WRAITH_PALE;
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, r = 8 + k * 16; ctx.fillRect(x + Math.cos(a) * r - 1.5, y + Math.sin(a) * r - 1.5, 3, 3); }
        ctx.restore();
    }
}
const mistSprite = spriteOnce(48 * 3, 28 * 3, g => { g.translate(72, 42); g.scale(3, 3 * 28 / 48); drawMistPuff(g); });
const clingSprite = spriteOnce(24 * 3, 24 * 3, g => { g.translate(36, 36); g.scale(3, 3); drawCling(g); });
function drawWraithExtras(ctx) {
    // 怨咒：怪頭上浮著一枚青色的咒印（一圈符紋、中間一張哭嚎的鬼臉），快到期時淡掉
    if (wraithFx.cursed.size) {
        const spr = curseSprite(), S = WRAITH_CURSE.size;
        for (const m of wraithFx.cursed) {
            if (!m.isAlive || !inView(m.pos)) continue;
            ctx.globalAlpha = Math.min(1, (m.curseUntil - worldTime) / 0.3);
            ctx.drawImage(spr, m.pos.x - S / 2, m.pos.y - m.imageHeight * 0.5 - 8 - S / 2 + Math.sin(worldTime * 4 + m.pos.x) * 1.2, S, S);
        }
        ctx.globalAlpha = 1;
    }
    if (wraithFx.clung.size) {
        const spr = clingSprite();
        for (const m of wraithFx.clung) {
            if (!m.isAlive || !inView(m.pos)) continue;
            const S = Math.max(20, m.radius * 2.2);
            ctx.globalAlpha = Math.min(1, (m.clingUntil - worldTime) / 0.3);
            ctx.drawImage(spr, m.pos.x - S / 2, m.pos.y - S / 2, S, S);
        }
        ctx.globalAlpha = 1;
    }
    if (wraithFx.gate) drawGate(ctx, wraithFx.gate);
    if (wraithFx.ghosts.length) {
        const spr = ghostSprite(), S = WRAITH_GHOST.size;
        for (const g of wraithFx.ghosts) if (inView(g)) ctx.drawImage(spr, g.x - S / 2, g.y - S / 2 + Math.sin(g.age * 12) * 1.5, S, S);
    }
}

// ---------- 法師派（主角自己）補到 14 種 ----------
function freshMageFx() {
    return { dooms: [], doomT: DOOM_MARK.every, motes: [], moteN: 0, coffins: [], coffinT: COFFIN_DROP.every, shackles: [], shackleT: SHACKLE.every,
        surges: [], surgeT: BONE_SURGE.every, papers: [], paperT: JOSS_PAPER.every, serpents: [], serpentT: BONE_SERPENT.every, reaper: null, reaperT: REAPER.every };
}
const mageFx = freshMageFx();
const DOOM_VIOLET = '#b388ff', DOOM_DEEP = '#4a148c', DOOM_PALE = '#ede7f6', WOOD = '#5d4037', WOOD_LIGHT = '#8d6e63';
const PAPER = '#f3e5ab', PAPER_GOLD = '#ffca28', PAPER_BURN = '#ff9800', CHAIN_VIOLET = '#9575cd';
// 新星放出去的那一下：餘震
export function novaExtras(pos, dmg, radius) {
    if (bl('novaEcho')) {
        const c = { x: pos.x, y: pos.y }, R = radius * novaEchoReach(), d = Math.round(dmg * NOVA_ECHO.share);
        afterDelay(NOVA_ECHO.delay, () => {
            monsterGrid.forEachTouching(c, R, m => { if (m.isAlive) afterDelay(novaRingReach(c, m, R), () => { if (m.isAlive) m.takeDamage(d); }); });
            gameState.visualEffects.push(new NovaEffect(c, R, NOVA_ECHO_COLORS));
            addShake(2);
        });
    }
}
const NOVA_ECHO_COLORS = { fill: '179, 136, 255', stroke: '237, 231, 246' };
// 魂珠：法師的魂彈打中
export function soulMoteHit(m) {
    const F = mageFx, S = SOUL_MOTE;
    if (++F.moteN % S.every) return;
    F.motes.push({ x: m.pos.x + (Math.random() - 0.5) * 20, y: m.pos.y + (Math.random() - 0.5) * 12, t: 0, seed: Math.random() * 6 });
}
// 冥鎖：鎖在一起的那幾隻；怪的 takeDamage 會叫 pass（busy 擋住分出去的那份又分回來）
class ShackleGroup {
    constructor(ms, until) { this.ms = ms; this.until = until; this.busy = false; this.t = 0; for (const m of ms) m.shackle = this; }
    pass(m, dealt) {
        if (this.busy || worldTime > this.until) return;
        this.busy = true;
        const d = dealt * SHACKLE.share;
        for (const o of this.ms) {
            if (o === m || !o.isAlive) continue;
            o.takeDamage(d);
            if (inView(o.pos) && Math.random() < 0.3) spawnParticles(o.pos.x, o.pos.y, DOOM_VIOLET, 2, 50, 0.25, 2);
        }
        this.busy = false;
    }
    release() { for (const m of this.ms) if (m.shackle === this) m.shackle = null; }
}
function updateMageExtras(dt) {
    const F = mageFx, p = gameState.player, fight = !!(p && p.isAlive && !gameState.betweenWaves);
    const bolt = mageBoltDamage();
    // 死亡宣告
    if (bl('doomMark') && fight && (F.doomT -= dt) <= 0) {
        let best = null;
        monsterGrid.forEachInRadius(p.pos, DOOM_MARK.reach, m => { if (m.isAlive && !(m.doomAt > worldTime) && (!best || m.currentHealth > best.currentHealth)) best = m; });
        if (best) { F.doomT = DOOM_MARK.every; best.doomAt = worldTime + DOOM_MARK.time; F.dooms.push({ m: best, t: 0 }); }
    }
    for (let i = F.dooms.length - 1; i >= 0; i--) {
        const d = F.dooms[i];
        d.t += dt;
        if (!d.m.isAlive) { F.dooms.splice(i, 1); continue; }
        if (d.t < DOOM_MARK.time) continue;
        F.dooms.splice(i, 1);
        d.m.takeDamage(Math.round(bolt * doomMult()));
        if (inView(d.m.pos)) gameState.visualEffects.push(new DoomBiteEffect(d.m));
    }
    // 魂珠
    for (let i = F.motes.length - 1; i >= 0; i--) {
        const o = F.motes[i];
        o.t += dt;
        if (o.t >= SOUL_MOTE.life) { F.motes.splice(i, 1); continue; }
        if (p && p.isAlive && distanceSq(p.pos, o) <= (SOUL_MOTE.pick + p.radius) ** 2) { F.motes.splice(i, 1); popSoulMote(p, o); }
    }
    // 落棺
    if (bl('coffinDrop') && fight && (F.coffinT -= dt) <= 0) {
        const list = [];
        monsterGrid.forEachInRadius(p.pos, COFFIN_DROP.reach, m => { if (m.isAlive) list.push(m); });
        if (list.length) {
            F.coffinT = COFFIN_DROP.every;
            const n = blessVal('coffinDrop'), dmg = Math.round(bolt * COFFIN_DROP.share);
            for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
            for (let i = 0; i < n; i++) {
                // 怪比棺材少：多的那幾口砸在同幾隻旁邊（錯開一點）
                const m = list[i % list.length], off = i >= list.length ? 1 : 0;
                F.coffins.push({ x: m.pos.x + off * (Math.random() - 0.5) * 36, y: m.pos.y + off * (Math.random() - 0.5) * 24, t: 0, tilt: (Math.random() - 0.5) * 0.5, dmg, landed: false });
            }
        }
    }
    for (let i = F.coffins.length - 1; i >= 0; i--) {
        const c = F.coffins[i], C = COFFIN_DROP;
        c.t += dt;
        if (!c.landed && c.t >= C.fall) {
            c.landed = true;
            monsterGrid.forEachTouching(c, C.r, m => { if (m.isAlive) m.takeDamage(c.dmg); });
            if (inView(c)) {
                addWorldFx({ kind: 'ring', x: c.x, y: c.y + 6, r0: 8, r1: C.r + 6, width: 4, color: '#bcaaa4', life: 0.3 });
                spawnParticles(c.x, c.y + 8, WOOD_LIGHT, 8, 110, 0.4, 2.5);
                spawnParticles(c.x, c.y + 10, '#d7ccc8', 6, 70, 0.5, 3);
                addShake(1.5);
            }
        }
        if (c.t >= C.fall + 0.7) F.coffins.splice(i, 1);
    }
    // 冥鎖
    if (bl('soulShackle') && fight && (F.shackleT -= dt) <= 0) {
        const ms = nearestMonsters(p.pos, SHACKLE.reach, SHACKLE.n + 3).filter(m => !m.shackle).slice(0, SHACKLE.n);
        if (ms.length) {
            F.shackleT = SHACKLE.every;
            for (const m of ms) m.takeDamage(Math.round(bolt * SHACKLE.bind));
            F.shackles.push(new ShackleGroup(ms.filter(m => m.isAlive), worldTime + shackleTime()));
        }
    }
    for (let i = F.shackles.length - 1; i >= 0; i--) {
        const g = F.shackles[i];
        g.t += dt;
        if (worldTime > g.until || !g.ms.some(m => m.isAlive)) { g.release(); F.shackles.splice(i, 1); }
    }
    // 骨潮
    if (bl('boneSurge') && fight && (F.surgeT -= dt) <= 0) {
        const spot = crowdSpot(p.pos, 220, 50);
        if (spot) {
            F.surgeT = BONE_SURGE.every;
            F.surges.push({ x: p.pos.x, y: p.pos.y, a: Math.atan2(spot.y - p.pos.y, spot.x - p.pos.x), R: 16, max: boneSurgeReach(), hit: new Set(), dmg: Math.round(bolt * BONE_SURGE.share), out: 0 });
        }
    }
    for (let i = F.surges.length - 1; i >= 0; i--) {
        const s = F.surges[i], B = BONE_SURGE, f = CONFIG.nova.knockbackFriction;
        if (s.R >= s.max) { if ((s.out += dt) >= 0.25) F.surges.splice(i, 1); continue; }
        s.R = Math.min(s.max, s.R + B.speed * dt);
        monsterGrid.forEachTouching(s, s.R + B.band, m => {
            if (!m.isAlive || s.hit.has(m)) return;
            const dx = m.pos.x - s.x, dy = m.pos.y - s.y, d = Math.hypot(dx, dy) || 1;
            if (d + m.radius < s.R - B.band) return;
            let da = Math.atan2(dy, dx) - s.a;
            da = Math.atan2(Math.sin(da), Math.cos(da));
            if (Math.abs(da) > B.arc / 2 + m.radius / d) return;
            s.hit.add(m);
            m.takeDamage(s.dmg);
            if (m.isAlive) m.knockVel = { x: dx / d * B.push * f, y: dy / d * B.push * f };
        });
    }
    // 冥紙
    if (bl('jossPaper') && fight && (F.paperT -= dt) <= 0) {
        F.paperT = JOSS_PAPER.every;
        const n = blessVal('jossPaper'), J = JOSS_PAPER, dmg = Math.round(bolt * J.share);
        for (let i = 0; i < n; i++) {
            const a = i * Math.PI * 2 / n + Math.random() * 0.5, v = J.speed * (0.8 + Math.random() * 0.4);
            F.papers.push({ x: p.pos.x, y: p.pos.y - 12, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 8, flutter: Math.random() * 6, hit: new Set(), dmg, ember: 0 });
        }
    }
    for (let i = F.papers.length - 1; i >= 0; i--) {
        const q = F.papers[i], J = JOSS_PAPER;
        q.t += dt;
        if (q.t >= J.life) { F.papers.splice(i, 1); continue; }
        q.x += q.vx * dt; q.y += q.vy * dt + Math.sin(q.t * 6 + q.flutter) * 18 * dt;
        q.vx *= 1 - dt * 0.6; q.vy *= 1 - dt * 0.6; q.rot += q.spin * dt;
        monsterGrid.forEachTouching(q, J.r, m => {
            if (!m.isAlive || q.hit.has(m)) return;
            q.hit.add(m);
            m.takeDamage(q.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, PAPER_BURN, 3, 50, 0.3, 2);
        });
        if (inView(q) && (q.ember -= dt) <= 0) { q.ember = 0.12; spawnParticles(q.x, q.y, PAPER_BURN, 1, 15, 0.35, 1.6); }
    }
    // 骨蛇
    if (bl('boneSerpent') && fight && (F.serpentT -= dt) <= 0) {
        const spot = crowdSpot(p.pos, 260, 50);
        if (spot) {
            F.serpentT = BONE_SERPENT.every;
            const a0 = Math.random() * Math.PI * 2, x = p.pos.x + Math.cos(a0) * 30, y = p.pos.y + Math.sin(a0) * 30;
            F.serpents.push({ x, y, a: Math.atan2(spot.y - y, spot.x - x), t: 0, trail: [{ x, y }], tgt: spot, retarget: 0.6, tickT: 0, dmg: Math.round(bolt * BONE_SERPENT.share) });
        }
    }
    for (let i = F.serpents.length - 1; i >= 0; i--) {
        const s = F.serpents[i], B = BONE_SERPENT;
        s.t += dt;
        if (s.t >= B.life + 0.35) { F.serpents.splice(i, 1); continue; }
        if ((s.retarget -= dt) <= 0) { s.retarget = 0.6; s.tgt = crowdSpot(s, 220, 40) || s.tgt; }
        let da = Math.atan2(s.tgt.y - s.y, s.tgt.x - s.x) - s.a;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        s.a += Math.max(-B.turn * dt, Math.min(B.turn * dt, da));
        const h = s.a + Math.sin(s.t * 9) * 0.55;
        s.x += Math.cos(h) * B.speed * dt; s.y += Math.sin(h) * B.speed * dt;
        const last = s.trail[s.trail.length - 1];
        if (distanceSq(last, s) >= 4) { s.trail.push({ x: s.x, y: s.y }); if (s.trail.length > 120) s.trail.shift(); }
        if (s.t < B.life && (s.tickT -= dt) <= 0) {
            s.tickT = B.tick;
            const hit = new Set();
            for (const q of serpentBody(s)) monsterGrid.forEachTouching(q, B.r, m => { if (m.isAlive && !hit.has(m)) { hit.add(m); m.takeDamage(s.dmg); } });
        }
    }
    // 死神降臨
    if (bl('reaperDescend') && fight && !F.reaper && (F.reaperT -= dt) <= 0) {
        F.reaperT = REAPER.every;
        F.reaper = { x: p.pos.x - 36, y: p.pos.y - 20, t: 0, swingT: 0.35, swing: null, face: 1, dmg: Math.round(bolt * REAPER.share) };
    }
    const R = F.reaper;
    if (R) {
        R.t += dt;
        if (R.t >= REAPER.life + 0.4 || !p) F.reaper = null;
        else {
            const near = nearestMonsters(R, 160, 1)[0];
            if (near) R.face = near.pos.x >= R.x ? 1 : -1;
            const k = Math.min(1, dt * 6);
            R.x += (p.pos.x - R.face * 34 - R.x) * k; R.y += (p.pos.y - 22 - R.y) * k;
            if (R.swing) { R.swing.t += dt; if (R.swing.t >= REAPER.sweep + 0.15) R.swing = null; }
            if (R.t < REAPER.life && (R.swingT -= dt) <= 0) {
                if (near && distanceSq(R, near.pos) <= (REAPER.reach + 50) ** 2) {
                    R.swingT = REAPER.swing;
                    const a = Math.atan2(near.pos.y - R.y, near.pos.x - R.x);
                    R.swing = { a, t: 0 };
                    afterDelay(REAPER.sweep * 0.5, () => {
                        monsterGrid.forEachTouching(R, REAPER.reach, m => {
                            if (!m.isAlive) return;
                            let d = Math.atan2(m.pos.y - R.y, m.pos.x - R.x) - a;
                            d = Math.atan2(Math.sin(d), Math.cos(d));
                            if (Math.abs(d) <= REAPER.arc / 2) m.takeDamage(R.dmg);
                        });
                    });
                } else R.swingT = 0.15;
            }
        }
    }
}
// 撿到魂珠：往四周射一圈魂彈，各自追最近的那幾隻
function popSoulMote(p, o) {
    const n = blessVal('soulMote'), targets = nearestMonsters(p.pos, mageBoltRange(), n);
    if (inView(o)) { addWorldFx({ kind: 'ring', x: o.x, y: o.y, r0: 6, r1: 28, width: 3, color: '#b2ebf2', life: 0.3 }); spawnParticles(o.x, o.y, '#e0f7fa', 8, 90, 0.3, 2); }
    if (!targets.length) return;
    for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n;
        const pr = fireSoulBolt({ x: p.pos.x + Math.cos(a) * 16, y: p.pos.y + Math.sin(a) * 16 }, targets[i % targets.length]);
        if (pr) pr.noMote = true;
    }
}
// 骨蛇的身體：從蛇頭沿著走過的路往回，每 gap 一節
function serpentBody(s) {
    const B = BONE_SERPENT, out = [{ x: s.x, y: s.y, a: s.a }];
    let need = B.gap, prev = { x: s.x, y: s.y };
    for (let j = s.trail.length - 1; j >= 0 && out.length <= B.segs; j--) {
        const q = s.trail[j], d = Math.sqrt(distanceSq(prev, q));
        if (d < need) { need -= d; prev = q; continue; }
        const k = need / d, x = prev.x + (q.x - prev.x) * k, y = prev.y + (q.y - prev.y) * k;
        out.push({ x, y, a: Math.atan2(prev.y - q.y, prev.x - q.x) });
        prev = { x, y }; need = B.gap; j++;
    }
    return out;
}
// 死亡宣告咬下去：一顆紫色的大骷髏從上面合起上下顎咬住那隻怪，咬合時迸一圈
class DoomBiteEffect extends TimedEffect {
    constructor(m) { super({ x: m.pos.x, y: m.pos.y - m.imageHeight * 0.2 }, 0.4); this.s = Math.max(30, m.radius * 3); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, S = this.s, close = Math.min(1, k / 0.35), gap = (1 - close) * S * 0.35;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 3);
        ctx.drawImage(doomSkullSprite(), x - S / 2, y - S * 0.75 - gap, S, S * 0.6);
        ctx.drawImage(doomJawSprite(), x - S * 0.4, y + gap * 0.6, S * 0.8, S * 0.3);
        if (close >= 1) {
            ctx.strokeStyle = DOOM_PALE; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(x, y, S * 0.3 + (k - 0.35) * S, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}
// 紫色大骷髏（上半：頭蓋、深眼窩、發光的淡紫瞳、上排牙）
const doomSkullSprite = spriteOnce(60 * 2, 36 * 2, g => {
    g.scale(2, 2); g.translate(30, 18);
    g.lineJoin = 'round'; g.lineWidth = 2; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(149, 117, 205, 0.92)';
    g.beginPath(); g.moveTo(-22, 12); g.quadraticCurveTo(-26, -16, 0, -17); g.quadraticCurveTo(26, -16, 22, 12); g.lineTo(-22, 12); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(209, 196, 233, 0.6)'; g.beginPath(); g.ellipse(-8, -9, 9, 4, -0.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = DOOM_DEEP;
    g.beginPath(); g.ellipse(-9, 1, 6, 6.5, 0, 0, Math.PI * 2); g.ellipse(9, 1, 6, 6.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = DOOM_PALE; g.beginPath(); g.arc(-9, 1.5, 2, 0, Math.PI * 2); g.arc(9, 1.5, 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f3e5f5';
    for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * 5.4 - 2.4, 12); g.lineTo(i * 5.4 + 2.4, 12); g.lineTo(i * 5.4, 17); g.closePath(); g.fill(); g.stroke(); }
});
const doomJawSprite = spriteOnce(48 * 2, 18 * 2, g => {
    g.scale(2, 2); g.translate(24, 4);
    g.lineJoin = 'round'; g.lineWidth = 2; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(149, 117, 205, 0.92)';
    g.beginPath(); g.moveTo(-20, 0); g.lineTo(20, 0); g.quadraticCurveTo(18, 12, 0, 13); g.quadraticCurveTo(-18, 12, -20, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#f3e5f5';
    for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * 5.2 - 2.2, 1); g.lineTo(i * 5.2 + 2.2, 1); g.lineTo(i * 5.2, -4); g.closePath(); g.fill(); g.stroke(); }
});
// 宣告印：紫色的沙漏（上下兩個玻璃泡、沙往下流），外圈一道倒數的弧
const doomGlassSprite = spriteOnce(20 * 3, 24 * 3, g => {
    g.scale(3, 3); g.translate(10, 12);
    g.lineJoin = 'round'; g.lineWidth = 1.2; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = WOOD; g.fillRect(-7, -11, 14, 2.4); g.strokeRect(-7, -11, 14, 2.4); g.fillRect(-7, 8.6, 14, 2.4); g.strokeRect(-7, 8.6, 14, 2.4);
    g.fillStyle = 'rgba(237, 231, 246, 0.75)';
    g.beginPath(); g.moveTo(-5.5, -8.6); g.lineTo(5.5, -8.6); g.quadraticCurveTo(5, -2, 0.8, 0); g.quadraticCurveTo(5, 2, 5.5, 8.6); g.lineTo(-5.5, 8.6); g.quadraticCurveTo(-5, 2, -0.8, 0); g.quadraticCurveTo(-5, -2, -5.5, -8.6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = DOOM_VIOLET;
    g.beginPath(); g.moveTo(-3.6, -5); g.lineTo(3.6, -5); g.lineTo(0.6, -0.6); g.lineTo(-0.6, -0.6); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(-4.6, 8.4); g.quadraticCurveTo(0, 3.6, 4.6, 8.4); g.closePath(); g.fill();
    g.strokeStyle = DOOM_VIOLET; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, -0.6); g.lineTo(0, 6); g.stroke();
});
// 魂珠：一顆半透明的青色珠子（裡面一縷捲著的魂、亮點），底下一圈淡影
const moteSprite = spriteOnce(16 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(8, 8);
    const gr = g.createRadialGradient(-1.5, -1.5, 0.5, 0, 0, 6.5);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#b2ebf2'); gr.addColorStop(1, '#00838f');
    g.fillStyle = gr; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)'; g.lineWidth = 1; g.lineCap = 'round';
    g.beginPath(); for (let i = 0; i <= 16; i++) { const t = i / 16, a = t * Math.PI * 2.4, r = 3.6 * (1 - t * 0.7); if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-2.4, -2.6, 1.1, 0, Math.PI * 2); g.fill();
});
// 棺材：六角形的木棺（深褐木頭、亮邊、四個鐵角、蓋上一枚骨白的骷髏紋），頭朝上
const coffinSprite = spriteOnce(24 * 3, 40 * 3, g => {
    g.scale(3, 3); g.translate(12, 20);
    g.lineJoin = 'round'; g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
    const shape = k => { g.beginPath(); g.moveTo(-6 * k, -18 * k); g.lineTo(6 * k, -18 * k); g.lineTo(10 * k, -9 * k); g.lineTo(7 * k, 18 * k); g.lineTo(-7 * k, 18 * k); g.lineTo(-10 * k, -9 * k); g.closePath(); };
    g.fillStyle = '#4e342e'; shape(1); g.fill(); g.stroke();
    g.fillStyle = WOOD_LIGHT; shape(0.82); g.fill();
    g.strokeStyle = 'rgba(62, 39, 35, 0.6)'; g.lineWidth = 0.8;
    for (const x of [-3.5, 0, 3.5]) { g.beginPath(); g.moveTo(x, -13); g.lineTo(x * 0.8, 13); g.stroke(); }
    g.fillStyle = '#90a4ae'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (const [x, y] of [[-6, -17], [6, -17], [-7, 17], [7, 17]]) { g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = BONE_WHITE;
    g.beginPath(); g.arc(0, -6, 4, Math.PI, 0); g.lineTo(3, -2); g.lineTo(-3, -2); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(-1.5, -5.6, 1, 0, Math.PI * 2); g.arc(1.5, -5.6, 1, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.25)'; g.beginPath(); g.moveTo(-5, -16); g.lineTo(-8, -9); g.lineTo(-6, 14); g.lineTo(-5, 14); g.lineTo(-6.6, -9); g.closePath(); g.fill();
});
// 冥紙：一張米黃的方紙、中間一塊金箔、一角燒成黑灰、邊緣一圈橘色火邊；edge＝翻到側面時的窄版
function drawJoss(g, edge) {
    g.save(); g.scale(edge ? 0.35 : 1, 1);
    g.lineJoin = 'round'; g.lineWidth = 0.9; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = PAPER; g.beginPath(); g.moveTo(-5, -5); g.lineTo(5, -5); g.lineTo(5, 2); g.lineTo(2, 5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = PAPER_GOLD; g.fillRect(-2.6, -2.6, 4.6, 4.6);
    g.fillStyle = '#3e2723'; g.beginPath(); g.moveTo(5, 2); g.lineTo(2, 5); g.lineTo(3.4, 2.6); g.closePath(); g.fill();
    g.strokeStyle = PAPER_BURN; g.lineWidth = 1.1; g.beginPath(); g.moveTo(5.4, 0.6); g.lineTo(5.4, 2.2); g.lineTo(2.2, 5.4); g.lineTo(0.6, 5.4); g.stroke();
    g.restore();
}
const jossSprite = spriteOnce(14 * 3, 14 * 3, g => { g.scale(3, 3); g.translate(7, 7); drawJoss(g, false); });
const jossEdgeSprite = spriteOnce(14 * 3, 14 * 3, g => { g.scale(3, 3); g.translate(7, 7); drawJoss(g, true); });
// 骨潮浪頭翻滾的肋骨：一根彎成弧的肋骨（兩頭骨節、內側暗面）
const surgeRibSprite = spriteOnce(14 * 3, 14 * 3, g => {
    g.scale(3, 3); g.translate(7, 7);
    g.lineCap = 'round';
    for (const [w, c] of [[3.6, SHAPE_OUTLINE], [2, BONE_WHITE]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, 3, 6, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    g.strokeStyle = BONE_SHADE; g.lineWidth = 0.8; g.beginPath(); g.arc(0, 3, 5.3, Math.PI * 1.2, Math.PI * 1.8); g.stroke();
    g.fillStyle = BONE_WHITE; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (const a of [Math.PI * 1.1, Math.PI * 1.9]) { g.beginPath(); g.arc(Math.cos(a) * 6, 3 + Math.sin(a) * 6, 1.4, 0, Math.PI * 2); g.fill(); g.stroke(); }
});
// 骨蛇的一節脊椎（橫的椎體、上下兩根小骨刺），朝 +x 前進
const serpentSegSprite = spriteOnce(16 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(8, 10);
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = SHAPE_OUTLINE;
    for (const [w, c] of [[3.6, SHAPE_OUTLINE], [1.8, BONE_WHITE]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(-1, -4); g.lineTo(-4, -8); g.moveTo(-1, 4); g.lineTo(-4, 8); g.stroke(); }
    g.lineWidth = 1.2; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = BONE_WHITE;
    g.beginPath(); g.ellipse(0, 0, 4.6, 5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = BONE_SHADE; g.beginPath(); g.ellipse(-1, 1.4, 3, 2.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = BONE_LIGHT; g.beginPath(); g.ellipse(1.2, -2, 1.6, 1, 0, 0, Math.PI * 2); g.fill();
});
// 骨蛇的頭：尖長的蛇顱（青光的眼窩、兩根往下彎的毒牙），朝 +x
const serpentHeadSprite = spriteOnce(28 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(12, 11);
    g.lineJoin = 'round'; g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = BONE_WHITE;
    g.beginPath(); g.moveTo(-8, -6); g.quadraticCurveTo(2, -9, 13, -2); g.lineTo(13, 2); g.quadraticCurveTo(2, 9, -8, 6); g.quadraticCurveTo(-11, 0, -8, -6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = BONE_SHADE; g.beginPath(); g.moveTo(-7, 3); g.quadraticCurveTo(3, 6, 12, 1.5); g.lineTo(12, 2); g.quadraticCurveTo(2, 8, -8, 5); g.closePath(); g.fill();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.ellipse(0, -3, 3, 2.2, 0.2, 0, Math.PI * 2); g.ellipse(0, 3, 3, 2.2, -0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#80deea'; g.beginPath(); g.arc(0.6, -3, 1, 0, Math.PI * 2); g.arc(0.6, 3, 1, 0, Math.PI * 2); g.fill();
    g.fillStyle = BONE_LIGHT; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(9, s * 1.6); g.quadraticCurveTo(12, s * 5, 9.5, s * 7); g.lineTo(8.6, s * 2); g.closePath(); g.fill(); g.stroke(); }
});
// 死神：飄著的連帽黑袍（下擺破成幾條、往下淡掉），帽裡一張骨白的骷髏臉、青光的眼，袖口伸出骨手；鐮刀另外畫（會揮）
function drawReaper(g) {
    g.lineJoin = 'round'; g.lineCap = 'round';
    const robe = new Path2D('M0 -28 Q-13 -27 -14 -12 Q-15 4 -19 22 L-13 17 L-9 25 L-4 18 L1 26 L5 18 L10 24 L13 16 L18 21 Q14 4 14 -12 Q13 -27 0 -28 Z');
    g.fillStyle = '#37474f'; g.fill(robe);
    g.save(); g.clip(robe); g.fillStyle = '#263238'; g.fillRect(3, -30, 20, 60); g.fillStyle = 'rgba(176, 190, 197, 0.35)'; g.fillRect(-14, -24, 4, 42); g.restore();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2; g.stroke(robe);
    g.fillStyle = '#0d1114'; g.beginPath(); g.ellipse(1, -15, 8.5, 9.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e0e0e0'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(2, -14, 5.6, 6.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#9e9e9e'; g.beginPath(); g.ellipse(3, -11, 3.6, 2.6, 0, 0, Math.PI); g.fill();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.ellipse(0, -15, 1.8, 2.2, 0, 0, Math.PI * 2); g.ellipse(4.6, -15, 1.8, 2.2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#80deea'; g.beginPath(); g.arc(0.2, -14.8, 0.9, 0, Math.PI * 2); g.arc(4.8, -14.8, 0.9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8; g.beginPath(); for (const x of [0.5, 2.3, 4.1]) { g.moveTo(x, -10.4); g.lineTo(x, -8.6); } g.stroke();
    g.fillStyle = '#37474f'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(8, -6); g.quadraticCurveTo(16, -4, 18, 2); g.lineTo(13, 4); g.quadraticCurveTo(11, -1, 6, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#e0e0e0'; g.lineWidth = 1.1; g.beginPath(); g.arc(17, 3, 2.6, 0, Math.PI * 2); g.fill(); g.stroke();
}
// 鐮刀：深色木柄、柄頂一片彎月形的淡鋼鐮刃（亮的刃口），握點在原點、柄往下，刃朝 -x 彎
function drawScythe(g) {
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const [w, c] of [[4.4, SHAPE_OUTLINE], [2.4, WOOD]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(0, 18); g.lineTo(0, -28); g.stroke(); }
    g.strokeStyle = WOOD_LIGHT; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-0.6, 14); g.lineTo(-0.6, -24); g.stroke();
    g.fillStyle = '#cfd8dc'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(1.5, -29); g.quadraticCurveTo(-14, -34, -28, -20); g.quadraticCurveTo(-16, -27, -1, -23); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.beginPath(); g.moveTo(-26, -20.5); g.quadraticCurveTo(-15, -27.5, -1, -24); g.stroke();
    g.fillStyle = '#78909c'; g.beginPath(); g.arc(0.5, -27, 2, 0, Math.PI * 2); g.fill(); g.stroke();
}
const reaperSprites = spriteCache();
function reaperSprite(key, draw) {
    return reaperSprites.get(key) || reaperSprites.canvas(key, 64 * 2, 64 * 2, (g, c) => { g.translate(c.width / 2, c.height / 2); g.scale(2, 2); draw(g); });
}
function drawMageExtras(ctx) {
    const F = mageFx, base = ctx.getTransform();
    // 冥紙
    if (F.papers.length) {
        const a = jossSprite(), b = jossEdgeSprite(), S = JOSS_PAPER.size;
        for (const q of F.papers) {
            if (!inView(q)) continue;
            ctx.globalAlpha = Math.min(1, (JOSS_PAPER.life - q.t) / 0.4);
            drawImageAt(ctx, base, Math.sin(q.t * 9 + q.flutter) > 0.4 ? b : a, q.x, q.y, q.rot, 1, -S / 2, -S / 2, S, S);
        }
        ctx.setTransform(base); ctx.globalAlpha = 1;
    }
    // 魂珠：上下浮、快消失時閃
    if (F.motes.length) {
        const spr = moteSprite(), S = SOUL_MOTE.size;
        for (const o of F.motes) {
            if (!inView(o)) continue;
            const left = SOUL_MOTE.life - o.t;
            if (left < 2 && Math.sin(o.t * 20) < 0) continue;
            const y = o.y - 4 + Math.sin(o.t * 3 + o.seed) * 2.5, pulse = (o.t * 1.5) % 1;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'; ctx.beginPath(); ctx.ellipse(o.x, o.y + 10, 7, 2.6, 0, 0, Math.PI * 2); ctx.fill();
            // 一圈往外擴散的淡青光環：告訴玩家「這顆可以撿」
            ctx.strokeStyle = `rgba(178, 235, 242, ${(0.8 * (1 - pulse)).toFixed(2)})`; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(o.x, y, S * 0.5 + pulse * 10, 0, Math.PI * 2); ctx.stroke();
            ctx.drawImage(spr, o.x - S / 2, y - S / 2, S, S);
        }
    }
    // 冥鎖：被鎖的怪之間連著紫色的鎖鏈，每隻腳下一圈鐐銬
    for (const g of F.shackles) {
        const ms = g.ms.filter(m => m.isAlive);
        if (!ms.some(m => inView(m.pos))) continue;
        const k = Math.min(1, g.t / 0.15), left = Math.min(1, (g.until - worldTime) / 0.3);
        ctx.save();
        ctx.globalAlpha = left;
        for (let i = 0; i + 1 < ms.length; i++) {
            const a = ms[i].pos, b = ms[i + 1].pos, ex = a.x + (b.x - a.x) * k, ey = a.y + (b.y - a.y) * k;
            drawShackleChain(ctx, base, a.x, a.y, ex, ey);
        }
        ctx.setTransform(base);
        ctx.lineWidth = 3; ctx.strokeStyle = SHAPE_OUTLINE;
        for (const m of ms) { ctx.beginPath(); ctx.ellipse(m.pos.x, m.pos.y + m.radius * 0.6, m.radius * 0.8, m.radius * 0.3, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.lineWidth = 1.6; ctx.strokeStyle = CHAIN_VIOLET;
        for (const m of ms) { ctx.beginPath(); ctx.ellipse(m.pos.x, m.pos.y + m.radius * 0.6, m.radius * 0.8, m.radius * 0.3, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
    // 落棺：地上的影子越落越大，棺材從高處掉下來、落地後微微彈一下再淡掉
    for (const c of F.coffins) {
        if (!inView(c)) continue;
        const C = COFFIN_DROP, k = Math.min(1, c.t / C.fall), S = C.size, out = c.landed ? Math.max(0, (c.t - C.fall - 0.4) / 0.3) : 0;
        ctx.save();
        ctx.globalAlpha = 1 - out;
        ctx.fillStyle = `rgba(0, 0, 0, ${(0.15 + 0.25 * k).toFixed(2)})`;
        ctx.beginPath(); ctx.ellipse(c.x, c.y + 8, S * 0.35 * (0.5 + 0.5 * k), S * 0.12 * (0.5 + 0.5 * k), 0, 0, Math.PI * 2); ctx.fill();
        const h = (1 - k * k) * 200 - (c.landed ? Math.max(0, Math.sin((c.t - C.fall) * 14) * 4 * (1 - (c.t - C.fall) * 2)) : 0);
        drawImageAt(ctx, base, coffinSprite(), c.x, c.y - h - S * 0.2, c.tilt, 1, -S * 0.3, -S / 2, S * 0.6, S);
        ctx.setTransform(base);
        ctx.restore();
    }
    // 骨潮：扇形的一道浪，前緣是翻滾的骨頭、後面拖一片骨塵
    for (const s of F.surges) {
        const B = BONE_SURGE, out = s.out / 0.25;
        ctx.save();
        ctx.globalAlpha = 1 - out;
        ctx.strokeStyle = 'rgba(241, 234, 214, 0.28)'; ctx.lineWidth = 22; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(1, s.R - 12), s.a - B.arc / 2, s.a + B.arc / 2); ctx.stroke();
        const n = Math.max(4, Math.round(B.arc * s.R / 9)), spr = surgeRibSprite();
        for (let row = 0; row < 2; row++) {
            const r = s.R - row * 9;
            for (let i = 0; i <= n; i++) {
                const a = s.a - B.arc / 2 + B.arc * (i + row * 0.5) / n, x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
                if (!inView({ x, y })) continue;
                drawImageAt(ctx, base, spr, x, y, a + i * 1.7 + s.R * 0.05, 1, -7, -7, 14, 14);
            }
        }
        ctx.setTransform(base);
        ctx.restore();
    }
    // 骨蛇：從尾巴畫到頭，越往尾巴越小；剛鑽出來和要鑽回去時只露一截
    for (const s of F.serpents) {
        const B = BONE_SERPENT, body = serpentBody(s), show = Math.min(1, s.t / 0.3) * Math.min(1, (B.life + 0.35 - s.t) / 0.35);
        const n = Math.max(1, Math.round(body.length * show)), seg = serpentSegSprite();
        for (let j = n - 1; j >= 1; j--) {
            const q = body[j];
            if (!inView(q)) continue;
            const sc = 1 - j / (B.segs + 4) * 0.6;
            drawImageAt(ctx, base, seg, q.x, q.y, q.a, sc, -8, -10, 16, 20);
        }
        if (inView(body[0])) drawImageAt(ctx, base, serpentHeadSprite(), s.x, s.y, s.a, 1, -12, -11, 28, 22);
        ctx.setTransform(base);
    }
    // 死神
    const R = F.reaper;
    if (R && inView(R)) {
        const S = REAPER.size, fade = Math.min(1, R.t / 0.35) * Math.min(1, (REAPER.life + 0.4 - R.t) / 0.4), bob = Math.sin(R.t * 3) * 2;
        ctx.save();
        ctx.globalAlpha = fade * 0.95;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)'; ctx.beginPath(); ctx.ellipse(R.x, R.y + S * 0.5, S * 0.25, S * 0.07, 0, 0, Math.PI * 2); ctx.fill();
        const hx = R.x + R.face * S * 0.28, hy = R.y + bob + S * 0.05;
        let rot;
        if (R.swing) {
            const e = Math.min(1, R.swing.t / REAPER.sweep), ease = 1 - (1 - e) * (1 - e), a0 = R.swing.a - REAPER.arc / 2 - 0.3;
            rot = a0 + (REAPER.arc + 0.6) * ease + Math.PI / 2;
            ctx.strokeStyle = 'rgba(237, 231, 246, 0.55)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.arc(hx, hy, REAPER.reach * 0.85, a0, a0 + (REAPER.arc + 0.6) * ease); ctx.stroke();
        } else rot = R.face * 0.25;
        ctx.drawImage(reaperSprite(R.face > 0 ? 'bodyR' : 'bodyL', g => { if (R.face < 0) g.scale(-1, 1); drawReaper(g); }), R.x - S / 2, R.y + bob - S / 2, S, S);
        // 鐮刃朝前：朝右的死神用翻過來的那張
        drawImageAt(ctx, base, reaperSprite(R.face > 0 ? 'scytheR' : 'scytheL', g => { if (R.face > 0) g.scale(-1, 1); drawScythe(g); }), hx, hy, rot, 1.2, -S / 2, -S / 2, S, S);
        ctx.setTransform(base);
        ctx.restore();
    }
    // 死亡宣告：被宣告的怪頭上浮著紫色沙漏，外面一圈倒數的弧
    for (const d of F.dooms) {
        const m = d.m;
        if (!inView(m.pos)) continue;
        const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.5 - 16, left = 1 - d.t / DOOM_MARK.time;
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.arc(x, y, 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
        ctx.strokeStyle = DOOM_VIOLET; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
        ctx.drawImage(doomGlassSprite(), x - 7, y - 8.5, 14, 17);
    }
}
// 冥鎖的鏈：一節一節的紫色鐵環（直的、橫的交錯），從 a 拉到 b
function drawShackleChain(ctx, base, ax, ay, bx, by) {
    const d = Math.hypot(bx - ax, by - ay), n = Math.floor(d / 7), a = Math.atan2(by - ay, bx - ax);
    for (let i = 0; i <= n; i++) {
        const k = n ? i / n : 0;
        drawImageAt(ctx, base, chainLinkSprite(i % 2 === 1), ax + (bx - ax) * k, ay + (by - ay) * k, a, 1, -5, -5, 10, 10);
    }
}
const chainLinkSprites = {};
function chainLinkSprite(side) {
    const key = side ? 'side' : 'face';
    return (chainLinkSprites[key] || (chainLinkSprites[key] = spriteOnce(10 * 3, 10 * 3, g => {
        g.scale(3, 3); g.translate(5, 5);
        g.lineWidth = 3; g.strokeStyle = SHAPE_OUTLINE;
        if (side) { g.beginPath(); g.moveTo(-4.4, 0); g.lineTo(4.4, 0); g.stroke(); g.lineWidth = 1.4; g.strokeStyle = CHAIN_VIOLET; g.stroke(); }
        else { g.beginPath(); g.ellipse(0, 0, 4.4, 2.6, 0, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1.4; g.strokeStyle = CHAIN_VIOLET; g.stroke(); g.strokeStyle = '#d1c4e9'; g.lineWidth = 0.6; g.beginPath(); g.ellipse(0, -0.4, 3.4, 1.6, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    })))();
}

// ---- 眼魔補的卡的畫法 ----
// 小眼珠（漩瞳的中心）：骨白的眼球（暗面、亮點）、青綠虹膜、深色瞳孔，深色描邊
function drawOrbEye(g) {
    g.lineWidth = 0.9; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = EYE_SCLERA; g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#d7ccc8'; g.beginPath(); g.arc(0.6, 0.6, 3.2, -0.2, Math.PI * 0.9); g.fill();
    g.fillStyle = EYE_IRIS; g.beginPath(); g.arc(0.8, 0.4, 2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(0.9, 0.4, 0.9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-1.6, -1.8, 0.9, 0, Math.PI * 2); g.fill();
}
// 眼雷：一顆半埋進土裡的眼珠（下半截是翻起的褐土、一圈金色的裂縫），瞳孔往上盯
function drawMineEye(g) {
    g.lineWidth = 0.9; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#6d4c41'; g.beginPath(); g.ellipse(0, 2.5, 6.5, 2.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = EYE_GOLD; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-5, 2.5); g.lineTo(-6.5, 4); g.moveTo(5, 2.5); g.lineTo(6.5, 4); g.moveTo(0, 4.5); g.lineTo(0, 5.4); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.fillStyle = EYE_SCLERA; g.beginPath(); g.arc(0, 0, 4.2, Math.PI, 0); g.lineTo(4.2, 1.6); g.quadraticCurveTo(0, 3, -4.2, 1.6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = EYE_IRIS; g.beginPath(); g.arc(0, -1.2, 2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(0, -1.4, 0.9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-1.8, -2.6, 0.7, 0, Math.PI * 2); g.fill();
}
// 碎瞳：一片眼球的碎殼（骨白的弧形碎片，內側一截青綠虹膜、斷口參差），朝 +x 飛
function drawSplinter(g) {
    g.lineWidth = 0.9; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = EYE_SCLERA;
    g.beginPath(); g.moveTo(5, 0); g.quadraticCurveTo(0, -4.5, -4.5, -2.5); g.lineTo(-2.5, -1); g.lineTo(-4, 0.5); g.lineTo(-1.5, 1.5); g.quadraticCurveTo(2, 1.6, 5, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = EYE_IRIS; g.beginPath(); g.moveTo(3.5, 0); g.quadraticCurveTo(0.5, -2.2, -1.5, -1.4); g.quadraticCurveTo(0.5, 0.4, 3.5, 0); g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(0, -2.6, 2, 0.6);
}
// 僵視：怪頭上一圈慢慢轉的金色漩渦（催眠的螺旋，深色描邊）
function drawHypnoSwirl(g) {
    g.lineCap = 'round';
    for (const [w, c] of [[2.6, SHAPE_OUTLINE], [1.3, EYE_GOLD]]) {
        g.strokeStyle = c; g.lineWidth = w;
        g.beginPath();
        for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * Math.PI * 4, r = 0.6 + t * 5.4; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        g.stroke();
    }
    g.fillStyle = EYE_GOLD_LIGHT; g.beginPath(); g.arc(0, 0, 1.1, 0, Math.PI * 2); g.fill();
}
// 石殼：一層灰石覆在怪身上（左上亮、右下暗，幾道深色裂紋、一塊剝落的缺口），蓋住原本的顏色
function drawStoneShell(g) {
    g.lineWidth = 1; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(144, 164, 174, 0.88)';
    g.beginPath(); g.ellipse(0, 0, 9, 11, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(84, 110, 122, 0.8)'; g.beginPath(); g.ellipse(2.5, 3, 6, 7, 0.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(236, 239, 241, 0.55)'; g.beginPath(); g.ellipse(-3.5, -5, 3, 2, -0.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#37474f'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-6, -4); g.lineTo(-2, -1); g.lineTo(-3, 3); g.lineTo(1, 6); g.moveTo(-2, -1); g.lineTo(3, -3); g.lineTo(6, -6); g.moveTo(1, 6); g.lineTo(5, 4); g.stroke();
}
// 小眼魔的彈：一顆金色的小光珠（白芯）
function drawHatchBolt(g) {
    g.fillStyle = 'rgba(255, 196, 0, 0.35)'; g.beginPath(); g.arc(0, 0, 4.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = EYE_GOLD; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8; g.beginPath(); g.arc(0, 0, 2.6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-0.6, -0.6, 1, 0, Math.PI * 2); g.fill();
}
// 光痕分幾檔淡掉：同一檔的全部畫成一條路徑（後期一秒幾百發彈，一條一條描很貴）
const TRAIL_LEVELS = 4;
function drawEyeTrails(ctx) {
    const tr = eyeFx.trails;
    if (!tr.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (let lv = 0; lv < TRAIL_LEVELS; lv++) {
        ctx.beginPath();
        let any = false;
        for (const s of tr) {
            const left = 1 - s.t / s.life;
            if (Math.min(TRAIL_LEVELS - 1, Math.floor(left * TRAIL_LEVELS)) !== lv) continue;
            if (!inView({ x: (s.ax + s.bx) / 2, y: (s.ay + s.by) / 2 })) continue;
            ctx.moveTo(s.ax, s.ay); ctx.lineTo(s.bx, s.by); any = true;
        }
        if (!any) continue;
        const a = (lv + 1) / TRAIL_LEVELS;
        ctx.globalAlpha = a * 0.45; ctx.strokeStyle = EYE_GOLD; ctx.lineWidth = EYE_TRAIL.half * 2; ctx.stroke();
        ctx.globalAlpha = a * 0.9; ctx.strokeStyle = EYE_GOLD_LIGHT; ctx.lineWidth = 1.6; ctx.stroke();
    }
    ctx.restore();
}
function drawEyeExtras(ctx) {
    const base = ctx.getTransform();
    drawEyeTrails(ctx);
    if (bl('eyeSlow')) {
        const spr = eyeSprite('swirl', 14, 14, drawHypnoSwirl);
        for (const m of gameState.monsters) {
            if (!m.isAlive || !(m.eyeSlowUntil > worldTime) || !inView(m.pos)) continue;
            drawImageAt(ctx, base, spr, m.pos.x, m.pos.y - m.imageHeight * 0.55 - 6, -worldTime * 3, 1, -7, -7, 14, 14);
        }
        ctx.setTransform(base);
    }
    if (bl('eyeStone')) {
        const spr = eyeSprite('stone', 20, 24, drawStoneShell);
        for (const m of gameState.monsters) {
            if (!m.isAlive || !(m.stoneUntil > worldTime) || !inView(m.pos)) continue;
            const w = m.radius * 2.4, h = Math.max(w * 1.2, m.imageHeight * 0.9), pop = Math.min(1, (worldTime - m.stoneAt) / 0.15);
            ctx.globalAlpha = pop;
            ctx.drawImage(spr, m.pos.x - w / 2, m.pos.y - h / 2, w, h);
        }
        ctx.globalAlpha = 1;
    }
    // 漩瞳：地上一團金色的漩渦（三條旋臂往中心捲、越轉越小），中間一顆小眼珠盯著
    for (const v of eyeFx.vortex) {
        if (!inView(v)) continue;
        const V = EYE_VORTEX, k = Math.min(1, v.t / V.life), out = v.t > V.life ? (v.t - V.life) / 0.2 : 0, R = v.r * (1 - 0.5 * k), a0 = -worldTime * 9;
        ctx.save();
        ctx.globalAlpha = Math.min(1, v.t / 0.1) * (1 - out);
        ctx.translate(v.x, v.y); ctx.scale(1, 0.6);
        ctx.fillStyle = 'rgba(255, 196, 0, 0.16)'; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
        ctx.lineCap = 'round';
        for (const [w, c] of [[6.5, SHAPE_OUTLINE], [3.6, EYE_GOLD], [1.2, EYE_GOLD_LIGHT]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath();
            for (let arm = 0; arm < 3; arm++) {
                for (let j = 0; j <= 10; j++) {
                    const rr = R * (1 - j / 11), a = a0 + arm * Math.PI * 2 / 3 + j * 0.35;
                    if (j === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
                }
            }
            ctx.stroke();
        }
        ctx.restore();
        ctx.drawImage(eyeSprite('orb', 10, 10, drawOrbEye), v.x - 6, v.y - 6, 12, 12);
    }
    // 眼雷：一顆半埋在地上的眼珠（底下一圈金色的土裂），一呼一吸地睜閉；快到時間的開始閃
    if (eyeFx.mines.length) {
        const S = EYE_MINE.size, spr = eyeSprite('mine', S, S, drawMineEye);
        for (const k of eyeFx.mines) {
            if (!inView(k)) continue;
            const left = EYE_MINE.life - k.t;
            ctx.globalAlpha = left < 1.5 && Math.floor(left * 6) % 2 ? 0.45 : 1;
            ctx.drawImage(spr, k.x - S / 2, k.y - S / 2 + Math.sin(worldTime * 3 + k.seed), S, S);
        }
        ctx.globalAlpha = 1;
    }
    if (eyeFx.splinters.length) {
        const S = EYE_SPLINTER.size, spr = eyeSprite('splinter', S, S, drawSplinter);
        for (const s of eyeFx.splinters) if (inView(s)) drawImageAt(ctx, base, spr, s.x, s.y, s.spin, 1, -S / 2, -S / 2, S, S);
        ctx.setTransform(base);
    }
    if (eyeFx.hatch.length) {
        const img = images.eye_monster, H = EYE_HATCH;
        if (img && img.naturalWidth) {
            const h = H.size, w = h * img.naturalWidth / img.naturalHeight;
            for (const e of eyeFx.hatch) {
                if (!inView(e)) continue;
                const grow = Math.min(1, e.t / 0.25), fade = Math.min(1, (H.life - e.t) / 0.3), bob = Math.sin(worldTime * 4 + e.seed) * 2;
                ctx.globalAlpha = fade;
                ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(e.x, e.y + 14, 6 * grow, 2 * grow, 0, 0, Math.PI * 2); ctx.fill();
                ctx.drawImage(img, e.x - w * grow / 2, e.y - h * grow / 2 + bob, w * grow, h * grow);
            }
            ctx.globalAlpha = 1;
        }
    }
    if (eyeFx.hatchBolts.length) {
        const spr = eyeSprite('hatchBolt', 10, 10, drawHatchBolt);
        for (const b of eyeFx.hatchBolts) if (inView(b)) ctx.drawImage(spr, b.x - 5, b.y - 5, 10, 10);
    }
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
function eyeSweepOrigin(e) { return { x: e.pos.x, y: e.pos.y - e.imageHeight * EYE_SWEEP_EYE_Y - (e.lift || 0) }; }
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
    return pr;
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
        this.from = { x: startX, y: startY };
        // 魂珠射出來的魂彈不再掉魂珠：不然一顆珠射出的幾發又掉回一顆以上，自己養自己
        this.noMote = false;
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
                if (this.mage && bl('wraithCurse')) wraithCursePop(hit);
                if (this.mage && bl('soulMote') && !this.noMote) soulMoteHit(hit);
                // 光痕：從出手（或上一次彈開）的地方到這一下，留一道金光
                if (bl('eyeTrail') && this.owner instanceof EyeMonster) { addEyeTrail(this.from, hit.pos, this.owner.attack); this.from = { x: hit.pos.x, y: hit.pos.y }; }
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

// ---------- 每派第四張傳說：反骨（骷髏）、第三隻眼／天眼／凌空魔眼（眼魔）、冥息／殉魂／作祟（怨靈）、魂環／骨刺甲（死靈術） ----------
let heroEye = null;
let skyT = SKY_EYE.every, skyCast = null;
let martyrT = WRAITH_MARTYR.every, martyr = null;
let hauntPickT = 0, hauntWraith = null;
let soulOrbs = [], orbSpin = 0;
let mailT = 0;
function clearNecroLegends() {
    heroEye = null; skyT = SKY_EYE.every; skyCast = null; martyrT = WRAITH_MARTYR.every; martyr = null;
    hauntPickT = 0; hauntWraith = null; soulOrbs = []; orbSpin = 0; mailT = 0;
}
function updateNecroLegends(dt) {
    updateThirdEye(dt);
    updateSkyEye(dt);
    updateMartyr(dt);
    updateHaunt(dt);
    if (mailT > 0) mailT -= dt;
}
function drawNecroLegends(ctx) {
    drawMartyrFuse(ctx);
    drawHaunt(ctx);
    drawSkyEye(ctx);
}

// 反骨：回砍借用骷髏自己的那一刀（擲骨、骨槍、橫掃、斬首、挑釁照算），砍完把目標和攻擊冷卻還回去
// 交鋒的地方迸一顆金白的火花（刀光是攻擊本來就有的）：火花在骷髏到怪之間 at 成的地方，先放大到 size 再縮掉
const RIPOSTE_FX = { time: 0.22, size: 15, at: 0.6, lift: 6, px: 4, grid: 16, light: '#FFFDE7', gold: '#FFD54F' };
const getRiposteSprite = spriteOnce(RIPOSTE_FX.grid * RIPOSTE_FX.px, RIPOSTE_FX.grid * RIPOSTE_FX.px, g => {
    const S = RIPOSTE_FX.grid, P = RIPOSTE_FX.px;
    g.scale(P, P); g.translate(S / 2, S / 2);
    g.lineJoin = 'round';
    // 四角星的火花，外圈金、內圈白，再斜疊一顆小的
    for (const [r, inner, rot, fill] of [[7.5, 2, 0, RIPOSTE_FX.gold], [5, 1.4, Math.PI / 4, RIPOSTE_FX.light]]) {
        g.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = rot + i * Math.PI / 4, rr = i % 2 ? inner : r;
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        g.closePath();
        g.fillStyle = fill; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
        g.fill(); g.stroke();
    }
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.arc(0, 0, 1.3, 0, Math.PI * 2); g.fill();
});
class RiposteEffect extends TimedEffect {
    constructor(from, to) {
        super({ x: from.x + (to.x - from.x) * RIPOSTE_FX.at, y: from.y + (to.y - from.y) * RIPOSTE_FX.at - RIPOSTE_FX.lift }, RIPOSTE_FX.time);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, sz = RIPOSTE_FX.size * Math.sin(Math.PI * Math.min(1, k * 1.2));
        if (sz <= 0) return;
        ctx.drawImage(getRiposteSprite(), this.pos.x - sz / 2, this.pos.y - sz / 2, sz, sz);
    }
}
export function boneRiposte(s, source) {
    const reach = s.attackRange + BONE_RIPOSTE.slack;
    let t = null;
    if (source && source.isAlive && source.pos && source !== gameState.player) {
        const r = reach + (source.radius || 0);
        if (distanceSq(s.pos, source.pos) <= r * r) t = source;
    }
    if (!t) t = monsterGrid.nearest(s.pos, reach);
    if (!t) return;
    const cd = s.attackCooldown, prev = s.target;
    s.target = t;
    s.facingDirection = t.pos.x >= s.pos.x ? 1 : -1;
    s.attackTarget();
    s.attackCooldown = cd;
    s.target = prev && prev.isAlive ? prev : t;
    if (inView(t.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new RiposteEffect(s.pos, t.pos));
}

// 第三隻眼：一隻不在大軍裡的眼魔，釘在法師額頭（跟眼魔同等級；分裂凝視、跳彈、爆裂、死光、灼視、觸手…照眼魔那一套）。
// 畫：額頭一顆金色的豎瞳，瞳孔看著剛射的那隻怪，每 blinkEvery 秒眨一下；位置是圖寬 x、圖高 y 成（往面向那一側），眼睛半寬 w、半高 h
const THIRD_EYE = { x: 0.03, y: 0.3, w: 5.5, h: 3.2, look: 1.6, blinkEvery: 3.2, blinkTime: 0.14, glow: 18, flashDecay: 4,
    white: '#FFF8E1', iris: '#FFB300', ring: '#E65100', gold: '#FFD54F' };
function thirdEyePos(p) { return { x: p.pos.x + p.facingDirection * p.imageWidth * THIRD_EYE.x, y: p.pos.y - p.imageHeight * THIRD_EYE.y }; }
function updateThirdEye(dt) {
    const p = gameState.player;
    if (!bl('thirdEye') || !p || !p.isAlive) return;
    const lv = gameState.units.EyeMonster.level;
    if (!heroEye) {
        heroEye = new EyeMonster(p.pos.x, p.pos.y, lv, p);
        // 長在法師頭上，凌空魔眼不把它抬高
        Object.defineProperty(heroEye, 'lift', { value: 0 });
        heroEye.flash = 0;
    }
    if (heroEye.level !== lv) { heroEye.level = lv; heroEye.computeStats(); }
    const at = thirdEyePos(p);
    heroEye.pos.x = at.x; heroEye.pos.y = at.y;
    heroEye.flash = Math.max(0, heroEye.flash - THIRD_EYE.flashDecay * dt);
    heroEye.attackCooldown -= dt;
    if (heroEye.attackCooldown > 0) return;
    const t = monsterGrid.nearest(at, heroEye.attackRange);
    if (!t) return;
    heroEye.target = t;
    heroEye.attackTarget();
    heroEye.lookAt = { x: t.pos.x, y: t.pos.y };
    heroEye.flash = 1;
}
export function drawThirdEye(ctx, p) {
    if (!heroEye || !bl('thirdEye')) return;
    const E = THIRD_EYE, at = thirdEyePos(p);
    const open = (worldTime % E.blinkEvery) < E.blinkTime ? 0.12 : 1;
    let lx = 0, ly = 0;
    if (heroEye.lookAt) { const d = beamTo(at, heroEye.lookAt); lx = d.dx * E.look; ly = d.dy * E.look * 0.5; }
    ctx.save();
    ctx.translate(at.x, at.y);
    if (heroEye.flash > 0) { const gs = E.glow * (0.6 + heroEye.flash * 0.6); ctx.drawImage(getGlowSprite(E.gold), -gs / 2, -gs / 2, gs, gs); }
    const lid = () => {
        ctx.beginPath();
        ctx.moveTo(-E.w, 0);
        ctx.quadraticCurveTo(0, -E.h * 2 * open, E.w, 0);
        ctx.quadraticCurveTo(0, E.h * 2 * open, -E.w, 0);
        ctx.closePath();
    };
    lid();
    ctx.fillStyle = E.white; ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = E.ring; ctx.beginPath(); ctx.arc(lx, ly, E.h * 1.05, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = E.iris; ctx.beginPath(); ctx.arc(lx, ly, E.h * 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = SHAPE_OUTLINE; ctx.beginPath(); ctx.ellipse(lx, ly, E.h * 0.22, E.h * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(lx - E.h * 0.35, ly - E.h * 0.35, E.h * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    lid();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.restore();
}

// 天眼：天上（畫面上緣 y 成的地方）裂開一道縫、睜開一隻巨眼（半寬 w、半高 h），盯著的怪一隻一隻被光柱打中。
// 光柱從畫面頂端直直落到怪腳下：落下前 aim 秒先亮一條細線，打中後 beamTime 秒內變細淡掉，腳下一圈光往外擴到 ring
const SKY_EYE_FX = { y: 0.12, w: 64, h: 22, rift: 1.45, aim: 0.25, beamTime: 0.35, beam: 15, core: 5, ring: 26, close: 0.3, look: 10,
    gold: '#FFD54F', light: '#FFF8E1', deep: '#FF8F00', ring2: '#E65100', rift0: 'rgba(40, 20, 64, 0.85)', rift1: 'rgba(40, 20, 64, 0)', sparks: 10 };
function skyEyeStrike(e) {
    const t = e.target && e.target.isAlive ? e.target : monsterGrid.nearest(e.pos, e.attackRange);
    return t ? { m: t, eye: e, dmg: Math.round(e.attack * SKY_EYE.mult), x: t.pos.x, y: t.pos.y, hit: false, at: 0 } : null;
}
function updateSkyEye(dt) {
    if (!bl('skyEye')) return;
    skyT -= dt;
    if (skyCast) {
        skyCast.age += dt;
        for (const st of skyCast.strikes) {
            if (st.hit) continue;
            if (st.m.isAlive) { st.x = st.m.pos.x; st.y = st.m.pos.y; }
            if (skyCast.age < st.at) continue;
            st.hit = true;
            if (st.m.isAlive) { st.m.takeDamage(st.dmg); st.eye.onHit(st.m); }
            if (inView(st)) spawnParticles(st.x, st.y, SKY_EYE_FX.gold, SKY_EYE_FX.sparks, 130, 0.4, 3);
        }
        if (skyCast.age >= skyCast.end) skyCast = null;
        return;
    }
    if (skyT > 0) return;
    // 每隻眼魔正盯著的那隻（沒盯著就射程內最近的）各一道；第三隻眼也算一隻眼魔
    const strikes = [];
    for (const s of gameState.summons) if (s.isAlive && s instanceof EyeMonster) { const st = skyEyeStrike(s); if (st) strikes.push(st); }
    if (heroEye && bl('thirdEye')) { const st = skyEyeStrike(heroEye); if (st) strikes.push(st); }
    if (!strikes.length) return;
    skyT = SKY_EYE.every;
    strikes.forEach((st, i) => { st.at = SKY_EYE.open + i * SKY_EYE.stagger; });
    skyCast = { age: 0, strikes, end: SKY_EYE.open + strikes.length * SKY_EYE.stagger + SKY_EYE.linger };
    Sfx.play('mark');
}
function drawSkyEye(ctx) {
    if (!skyCast) return;
    const F = SKY_EYE_FX, c = skyCast, ex = camera.x + view.w / 2, ey = camera.y + view.h * F.y;
    const lid = Math.max(0, Math.min(1, c.age / SKY_EYE.open, (c.end - c.age) / F.close));
    // 光柱（畫在巨眼底下：巨眼蓋住光柱的頂端，看起來是從眼睛裡落下來的）
    for (const st of c.strikes) {
        const t = c.age - st.at;
        if (t < -F.aim || t > F.beamTime) continue;
        const top = camera.y - 10;
        if (t < 0) {
            ctx.strokeStyle = F.gold; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.6;
            ctx.beginPath(); ctx.moveTo(st.x, top); ctx.lineTo(st.x, st.y); ctx.stroke();
            ctx.globalAlpha = 1;
            continue;
        }
        const k = t / F.beamTime, w = F.beam * (1 - k * 0.8), cw = F.core * (1 - k);
        const grad = ctx.createLinearGradient(st.x - w, 0, st.x + w, 0);
        grad.addColorStop(0, 'rgba(255, 143, 0, 0)'); grad.addColorStop(0.3, F.deep); grad.addColorStop(0.5, F.gold); grad.addColorStop(0.7, F.deep); grad.addColorStop(1, 'rgba(255, 143, 0, 0)');
        ctx.globalAlpha = 1 - k * 0.6;
        ctx.fillStyle = grad; ctx.fillRect(st.x - w, top, w * 2, st.y - top);
        ctx.fillStyle = F.light; ctx.fillRect(st.x - cw / 2, top, cw, st.y - top);
        // 腳下的光圈往外擴
        const rr = F.ring * (0.3 + k * 0.9);
        ctx.strokeStyle = F.gold; ctx.lineWidth = 4 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(st.x, st.y, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
    }
    if (lid <= 0) return;
    // 天裂：一團深紫的暗雲，巨眼嵌在裡面
    ctx.save();
    ctx.translate(ex, ey);
    const rw = F.w * F.rift, rh = F.h * F.rift * 1.6 * Math.max(0.35, lid);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rw);
    rg.addColorStop(0, F.rift0); rg.addColorStop(0.7, F.rift0); rg.addColorStop(1, F.rift1);
    ctx.save(); ctx.scale(1, rh / rw);
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, rw, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 巨眼：杏仁形的眼白（中間亮、邊緣金），金色虹膜、豎瞳看著現在要打的那隻
    const h = F.h * lid;
    const eyeShape = () => {
        ctx.beginPath();
        ctx.moveTo(-F.w, 0);
        ctx.bezierCurveTo(-F.w * 0.45, -h * 1.35, F.w * 0.45, -h * 1.35, F.w, 0);
        ctx.bezierCurveTo(F.w * 0.45, h * 1.35, -F.w * 0.45, h * 1.35, -F.w, 0);
        ctx.closePath();
    };
    const wg = ctx.createRadialGradient(0, 0, 0, 0, 0, F.w);
    wg.addColorStop(0, F.light); wg.addColorStop(0.6, '#FFECB3'); wg.addColorStop(1, F.gold);
    eyeShape(); ctx.fillStyle = wg; ctx.fill();
    ctx.save(); eyeShape(); ctx.clip();
    const next = c.strikes.find(st => !st.hit) || c.strikes[c.strikes.length - 1];
    const d = beamTo({ x: ex, y: ey }, next), lx = d.dx * F.look, ly = Math.max(0, d.dy) * F.look * 0.4;
    const ir = F.h * 0.95;
    ctx.fillStyle = F.ring2; ctx.beginPath(); ctx.arc(lx, ly, ir, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = F.deep; ctx.beginPath(); ctx.arc(lx, ly, ir * 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = F.gold; ctx.beginPath(); ctx.arc(lx, ly, ir * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = SHAPE_OUTLINE; ctx.beginPath(); ctx.ellipse(lx, ly, ir * 0.18, ir * 0.78, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.ellipse(lx - ir * 0.4, ly - ir * 0.38, ir * 0.18, ir * 0.12, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    eyeShape(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3; ctx.stroke();
    // 上下眼皮的睫毛線
    ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
        const x = i * F.w * 0.3, y = -h * 1.0 * (1 - (i * i) / 9);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x * 1.15, y - 6 * lid); ctx.stroke();
    }
    ctx.restore();
}

// 凌空魔眼：飄在空中的眼魔，地上留一團影子（影子在牠原本腳下，看得出身體是飄起來的）
const ALOFT_SHADOW = { w: 15, h: 5, foot: 0.38, px: 3, color: 'rgba(0, 0, 0, 0.32)' };
const getAloftShadow = spriteOnce(ALOFT_SHADOW.w * ALOFT_SHADOW.px, ALOFT_SHADOW.h * ALOFT_SHADOW.px, (g, c) => {
    const rg = g.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, c.width / 2);
    rg.addColorStop(0, ALOFT_SHADOW.color); rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.translate(0, c.height / 2); g.scale(1, c.height / c.width); g.translate(0, -c.width / 2);
    g.fillStyle = rg; g.fillRect(0, 0, c.width, c.width);
});
export function drawAloftShadows(ctx) {
    if (!bl('eyeAloft')) return;
    const S = ALOFT_SHADOW, img = getAloftShadow();
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof EyeMonster) || !inView(s.pos)) continue;
        ctx.drawImage(img, s.pos.x - S.w / 2, s.pos.y + s.imageHeight * S.foot - S.h / 2, S.w, S.h);
    }
}

// 冥息：怨靈朝最近的怪吐一口寒氣（扇形裡的怪等寒氣飄到才挨打）。附近沒怪就隔 retry 秒再看
const BREATH_FX = { time: 0.55, puffs: 9, speed: 240, size0: 9, size1: 28, mouth: 0.1, spread: 0.85, glints: 5, retry: 0.25, mist: '#B2EBF2', frost: '#E0F7FA' };
export function wraithBreath(w, dt) {
    const B = WRAITH_BREATH;
    w.breathT = (w.breathT ?? Math.random() * B.every) - dt;
    if (w.breathT > 0) return;
    const t = monsterGrid.nearest(w.pos, B.reach);
    if (!t) { w.breathT = BREATH_FX.retry; return; }
    w.breathT = B.every;
    const a = Math.atan2(t.pos.y - w.pos.y, t.pos.x - w.pos.x), ca = Math.cos(a), sa = Math.sin(a), cone = Math.cos(B.half);
    const dmg = Math.round(w.explosionDamage() * B.share);
    monsterGrid.forEachTouching(w.pos, B.reach, m => {
        if (!m.isAlive) return false;
        const dx = m.pos.x - w.pos.x, dy = m.pos.y - w.pos.y, d = Math.hypot(dx, dy) || 1;
        if (m !== t && (dx * ca + dy * sa) / d < cone) return false;
        afterDelay(d / BREATH_FX.speed, () => { if (m.isAlive) m.takeDamage(dmg); });
        return false;
    });
    w.facingDirection = ca >= 0 ? 1 : -1;
    const mouth = { x: w.pos.x + ca * w.radius, y: w.pos.y - w.imageHeight * BREATH_FX.mouth };
    if (inView(mouth) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new BreathEffect(mouth, a));
}
// 一口寒氣：幾團霧從嘴邊往扇形裡飄、越飄越大，最後縮掉；中間夾幾點冰晶閃光
class BreathEffect extends TimedEffect {
    constructor(pos, a) {
        super(pos, BREATH_FX.time);
        const half = WRAITH_BREATH.half * BREATH_FX.spread;
        this.puffs = Array.from({ length: BREATH_FX.puffs }, (_, i) => ({ a: a + (Math.random() * 2 - 1) * half, delay: i * 0.03, v: 0.75 + Math.random() * 0.35 }));
        this.glints = Array.from({ length: BREATH_FX.glints }, () => ({ a: a + (Math.random() * 2 - 1) * half, delay: Math.random() * 0.15, v: 0.9 + Math.random() * 0.3 }));
    }
    draw(ctx) {
        const F = BREATH_FX, age = this.duration - this.life, mist = getGlowSprite(F.mist), reach = WRAITH_BREATH.reach;
        for (const p of this.puffs) {
            const t = age - p.delay;
            if (t <= 0) continue;
            const k = Math.min(1, t / (F.time - p.delay)), d = Math.min(reach, F.speed * p.v * t);
            const size = (F.size0 + (F.size1 - F.size0) * k) * (k > 0.7 ? (1 - k) / 0.3 : 1);
            if (size <= 0) continue;
            ctx.drawImage(mist, this.pos.x + Math.cos(p.a) * d - size / 2, this.pos.y + Math.sin(p.a) * d * 0.8 - size / 2, size, size);
        }
        ctx.fillStyle = F.frost;
        for (const g of this.glints) {
            const t = age - g.delay;
            if (t <= 0) continue;
            const d = Math.min(reach, F.speed * g.v * t), x = this.pos.x + Math.cos(g.a) * d, y = this.pos.y + Math.sin(g.a) * d * 0.8, r = 2.2 * (1 - t / F.time);
            if (r <= 0) continue;
            ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.lineTo(x + r * 0.6, y); ctx.lineTo(x, y + r * 2); ctx.lineTo(x - r * 0.6, y); ctx.closePath(); ctx.fill();
        }
    }
}

// 殉魂：挑光環裡怪最多的那隻，亮 fuse 秒（越亮越快地脈動）再自爆，原地馬上召一隻新的
const MARTYR_FX = { color: '#80CBC4', light: '#E0F7FA', glow: 26, glowGrow: 34, pulse: 18, ring: 30 };
function updateMartyr(dt) {
    if (!bl('wraithMartyr')) return;
    if (martyr) {
        if (!martyr.w.isAlive) { martyr = null; return; }
        martyr.fuse -= dt;
        if (martyr.fuse > 0) return;
        const w = martyr.w, x = w.pos.x, y = w.pos.y;
        martyr = null;
        w.die();
        if (inView({ x, y })) spawnFloatText(x, y - (w.imageHeight || 30) * 0.6 - 8, '殉魂', MARTYR_FX.color, 13, 1.0, 'wraithMartyr');
        resummonWraith(x, y);
        return;
    }
    martyrT -= dt;
    if (martyrT > 0) return;
    let best = null, bestN = 0;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Wraith)) continue;
        let n = 0;
        monsterGrid.forEachTouching(s.pos, s.slowRadius, m => { if (m.isAlive) n++; return false; });
        if (n > bestN) { bestN = n; best = s; }
    }
    if (!best) return;
    martyrT = WRAITH_MARTYR.every;
    martyr = { w: best, fuse: WRAITH_MARTYR.fuse };
}
function resummonWraith(x, y) {
    const U = gameState.units.Wraith, w = new Wraith(x, y, U.level, gameState.player);
    gameState.summons.push(w);
    U.count++;
    gameState.totalSummons.Wraith++;
    spawnParticles(x, y, MARTYR_FX.color, 14, 80, 0.6, 3);
}
function drawMartyrFuse(ctx) {
    if (!martyr || !martyr.w.isAlive || !inView(martyr.w.pos)) return;
    const F = MARTYR_FX, w = martyr.w, k = 1 - martyr.fuse / WRAITH_MARTYR.fuse;
    const pulse = 0.5 + 0.5 * Math.sin(worldTime * F.pulse * (0.5 + k));
    const gs = F.glow + F.glowGrow * k * (0.7 + 0.3 * pulse), y = w.pos.y - w.imageHeight * 0.15;
    ctx.drawImage(getGlowSprite(F.light), w.pos.x - gs / 2, y - gs / 2, gs, gs);
    // 往裡收的圈：收到身上就炸
    const rr = F.ring * (1 - k) + 4;
    ctx.strokeStyle = F.light; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(w.pos.x, y, rr, rr * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
}

// 作祟：一隻怨靈纏著畫面上最強的怪（血量上限最高；一樣強就留著原本那隻），飄在牠頭上照跳光環
const HAUNT_FX = { color: '#80CBC4', ghosts: 3, spin: 2.4, ring: 1.3, size: 13, bob: 2, px: 3 };
function updateHaunt(dt) {
    if (!bl('wraithHaunt')) return;
    hauntPickT -= dt;
    if (hauntPickT > 0) return;
    hauntPickT = WRAITH_HAUNT.pick;
    let target = null;
    for (const m of gameState.monsters) if (m.isAlive && !m.stealthed && inView(m.pos) && (!target || m.maxHealth > target.maxHealth)) target = m;
    if (hauntWraith && !hauntWraith.isAlive) hauntWraith = null;
    if (!target) { if (hauntWraith) hauntWraith.haunt = null; return; }
    if (!hauntWraith) {
        let bd = Infinity;
        for (const s of gameState.summons) {
            if (!s.isAlive || !(s instanceof Wraith) || (martyr && martyr.w === s)) continue;
            const d = distanceSq(s.pos, target.pos);
            if (d < bd) { bd = d; hauntWraith = s; }
        }
        if (!hauntWraith) return;
    }
    const cur = hauntWraith.haunt;
    if (cur && cur.isAlive && inView(cur.pos) && cur.maxHealth >= target.maxHealth) return;
    hauntWraith.haunt = target;
    spawnFloatText(target.pos.x, target.pos.y - (target.imageHeight || 30) * 0.6 - 8, '作祟', HAUNT_FX.color, 13, 1.0, 'wraithHaunt');
}
// 纏著怪的那隻怨靈每格怎麼動：往怪頭上飄（速度 speed），到了就黏著；光環照常每秒跳一次
export function hauntStep(w, dt) {
    w.tickFlash(dt);
    const m = w.haunt, H = WRAITH_HAUNT;
    const tx = m.pos.x, ty = m.pos.y - m.imageHeight * (m.drawScale || 1) * H.lift;
    const dx = tx - w.pos.x, dy = ty - w.pos.y, d = Math.hypot(dx, dy), step = H.speed * dt;
    if (d <= step) { w.pos.x = tx; w.pos.y = ty; } else { w.pos.x += dx / d * step; w.pos.y += dy / d * step; }
    if (Math.abs(dx) > 1) w.updateFacingDirection(dx);
    if (w.attackCooldown > 0) w.attackCooldown -= dt;
    if (w.attackCooldown <= 0 && monsterGrid.anyWithinShared(w.pos, w.slowRadius)) { w.applySlowAura(); w.attackCooldown = 1 / w.attackSpeed; }
}
// 被纏住的怪身邊繞著幾隻小鬼魂（同怨靈附身那隻半透明的青色鬼），看得出牠被盯上了
const getHauntGhost = spriteOnce(HAUNT_FX.size * HAUNT_FX.px, HAUNT_FX.size * HAUNT_FX.px, (g, c) => {
    const s = c.width / 64;
    g.scale(s, s);
    const path = new Path2D(GHOST_PATH);
    g.fillStyle = POSSESS_GHOST; g.fill(path);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 4; g.stroke(path);
    g.fillStyle = POSSESS_EYES;
    g.beginPath(); g.ellipse(26, 27, 3.5, 4.5, 0, 0, Math.PI * 2); g.ellipse(38, 27, 3.5, 4.5, 0, 0, Math.PI * 2); g.fill();
});
function drawHaunt(ctx) {
    const m = hauntWraith && hauntWraith.isAlive ? hauntWraith.haunt : null;
    if (!m || !m.isAlive || !inView(m.pos)) return;
    const F = HAUNT_FX, img = getHauntGhost(), r = (m.radius || 12) * F.ring, cy = m.pos.y - m.imageHeight * (m.drawScale || 1) * 0.1;
    for (let i = 0; i < F.ghosts; i++) {
        const a = worldTime * F.spin + i * Math.PI * 2 / F.ghosts;
        const x = m.pos.x + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.5 + Math.sin(worldTime * 5 + i) * F.bob;
        ctx.drawImage(img, x - F.size / 2, y - F.size / 2, F.size, F.size);
    }
}

// 魂環：站著不動時每輪魂彈改成繞著法師轉（每顆的角度慢慢挪到平均分開，ease 越大挪得越快）；碰到怪就從那裡射下去，一走動全部射向最近的怪。
// 畫：魂火骷髏（魂彈本來的樣子）在法師腰間繞一圈，後半圈畫在法師身體底下
const ORB_FX = { size: 15, lift: 0.15, squash: 0.5, ease: 6, sparks: 4 };
const orbTargets = [];
function orbPos(p, o) { return { x: p.pos.x + Math.cos(o.a) * SOUL_ORBIT.orbit, y: p.pos.y - p.imageHeight * ORB_FX.lift + Math.sin(o.a) * SOUL_ORBIT.orbit * ORB_FX.squash }; }
export function soulOrbitTick(p, dt) {
    if (!soulOrbs.length) return;
    orbSpin += SOUL_ORBIT.spin * dt;
    const n = soulOrbs.length, ease = Math.min(1, ORB_FX.ease * dt);
    for (let i = 0; i < n; i++) { const o = soulOrbs[i]; o.a += (orbSpin + i * Math.PI * 2 / n - o.a) * ease; }
    const dmg = mageBoltDamage();
    if (p.moving) {
        const range = mageBoltRange(), rSq = range * range;
        orbTargets.length = 0;
        monsterGrid.forEachInRadius(p.pos, range, m => { if (m.isAlive) { const d = distanceSq(p.pos, m.pos); if (d <= rSq) orbTargets.push({ m, d }); } return false; });
        if (!orbTargets.length) return;
        orbTargets.sort((a, b) => a.d - b.d);
        soulOrbs.forEach((o, i) => launchSoulBolt(orbPos(p, o), orbTargets[i % orbTargets.length].m, dmg));
        soulOrbs = [];
        Sfx.play('mageBolt');
        return;
    }
    for (let i = soulOrbs.length - 1; i >= 0; i--) {
        const at = orbPos(p, soulOrbs[i]);
        let hit = null;
        monsterGrid.forEachTouching(at, SOUL_ORBIT.touch, m => m.isAlive && (hit = m, true));
        if (!hit) continue;
        launchSoulBolt(at, hit, dmg);
        soulOrbs.splice(i, 1);
    }
}
// 站著時這一輪魂彈收進環裡（回傳 true）；環滿了回傳 false，照常射出去
export function storeSoulOrbit(p) {
    if (soulOrbs.length >= SOUL_ORBIT.max) return false;
    const n = Math.min(mageVolleyCount(), SOUL_ORBIT.max - soulOrbs.length), tip = p.staffTip();
    for (let i = 0; i < n; i++) soulOrbs.push({ a: Math.atan2(tip.y - p.pos.y, tip.x - p.pos.x) + i * 0.3 });
    spawnParticles(tip.x, tip.y, SOUL_BOLT_GLOW, ORB_FX.sparks, 60, 0.3, 2.5);
    return true;
}
export function drawSoulOrbit(ctx, p, front) {
    if (!soulOrbs.length) return;
    const S = ORB_FX.size;
    for (const o of soulOrbs) {
        if ((Math.sin(o.a) >= 0) !== front) continue;
        const at = orbPos(p, o);
        ctx.drawImage(getSoulSkullSprite(Math.sin(o.a) > 0), at.x - S / 2, at.y - S / 2, S, S);
    }
}

// 骨刺甲：法師被打中時，身邊一圈骨刺從地裡往外斜刺出來（rise 秒刺出、停 hold 秒、sink 秒縮回去），刺到的怪挨魂彈的 mult 倍
const BONE_MAIL_FX = { rise: 0.1, hold: 0.32, sink: 0.18, inner: 10, up: 16, w: 8, len: 24, px: 4, shards: 8,
    bone: '#F1EAD6', light: '#FFFDF5', shade: '#C9B78F' };
export function boneMail() {
    const p = gameState.player;
    if (!p || !p.isAlive || mailT > 0) return;
    mailT = BONE_MAIL.out;
    const c = { x: p.pos.x, y: p.pos.y }, dmg = Math.round(mageBoltDamage() * BONE_MAIL.mult);
    monsterGrid.forEachTouching(c, BONE_MAIL.radius, m => { if (m.isAlive) afterDelay(BONE_MAIL_FX.rise, () => { if (m.isAlive) m.takeDamage(dmg); }); return false; });
    gameState.visualEffects.push(new BoneMailEffect(c));
    boneShards(c.x, c.y, BONE_MAIL_FX.shards, 160, 0.5);
    Sfx.play('pulse');
}
// 一根骨刺（朝右）：根部是一顆骨節，往尖端收細，上緣一條亮面、下緣一條暗面
const getBoneSpikeSprite = spriteOnce(BONE_MAIL_FX.len * BONE_MAIL_FX.px, BONE_MAIL_FX.w * BONE_MAIL_FX.px, g => {
    const F = BONE_MAIL_FX, P = F.px, L = F.len, H = F.w;
    g.scale(P, P);
    g.lineJoin = 'round';
    const body = () => {
        g.beginPath();
        g.moveTo(3, H / 2 - 2.2);
        g.quadraticCurveTo(L * 0.5, H / 2 - 1.8, L - 0.6, H / 2);
        g.quadraticCurveTo(L * 0.5, H / 2 + 1.8, 3, H / 2 + 2.2);
        g.closePath();
    };
    body(); g.fillStyle = F.bone; g.fill();
    g.save(); body(); g.clip();
    g.fillStyle = F.shade; g.fillRect(0, H / 2 + 0.6, L, H);
    g.fillStyle = F.light; g.fillRect(0, H / 2 - 2.4, L * 0.7, 1);
    g.restore();
    body(); g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9; g.stroke();
    // 根部的骨節：上下兩顆圓
    for (const dy of [-1.7, 1.7]) {
        g.beginPath(); g.arc(2.6, H / 2 + dy, 1.9, 0, Math.PI * 2);
        g.fillStyle = F.bone; g.fill(); g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8; g.stroke();
    }
});
class BoneMailEffect extends TimedEffect {
    constructor(c) {
        super(c, BONE_MAIL.out);
        this.rot = Math.random() * Math.PI;
    }
    draw(ctx) {
        const F = BONE_MAIL_FX, age = this.duration - this.life, { x, y } = this.pos;
        const ext = age < F.rise ? age / F.rise : age < F.rise + F.hold ? 1 : Math.max(0, 1 - (age - F.rise - F.hold) / F.sink);
        if (ext <= 0) return;
        const base = ctx.getTransform(), img = getBoneSpikeSprite(), n = BONE_MAIL.spikes, R = BONE_MAIL.radius;
        // 後半圈先畫：前面的刺蓋住後面的
        const order = Array.from({ length: n }, (_, i) => this.rot + i * Math.PI * 2 / n).sort((a, b) => Math.sin(a) - Math.sin(b));
        for (const a of order) {
            const bx = x + Math.cos(a) * F.inner, by = y + Math.sin(a) * F.inner * 0.5;
            const reach = F.inner + (R - F.inner) * ext;
            const tx = x + Math.cos(a) * reach, ty = y + Math.sin(a) * reach * 0.5 - F.up * ext;
            drawImageAt(ctx, base, img, bx, by, Math.atan2(ty - by, tx - bx), 1, 0, -F.w / 2, Math.hypot(tx - bx, ty - by), F.w);
        }
        ctx.setTransform(base);
    }
}

