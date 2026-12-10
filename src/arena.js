// 首領場地：宇宙中一塊會塌光的平台；進場前把玩家手上的東西記下來，打完（贏或輸）照原樣還原
import { CONFIG, stageOf } from './config.js';
import { devHooks, gameState } from './state.js';
import { camera, ctx, patternOnce, spriteCache, view, CULL_MARGIN } from './view.js';
import { spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { getGroundPattern } from './render.js';
import { applyLoadout, captureLoadout, markBossEntered, restoreSummonsFromLoad } from './runlog.js';
import { updateUI } from './hud.js';
import { REROLLS_PER_BOSS } from './draft.js';
import { ArmoredMeleeMonster, BasicMeleeMonster, FastMeleeMonster } from './monsters.js';
import { introduceOnce, showBanner } from './relics.js';
import { isFinalWave, runMods } from './rules.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

// 首領考專注（docs/core-design.md）：這一場跟怪海分開算。
//   進場：記下玩家手上的東西（captureLoadout），地上的經驗先收起來
//   場地：以主角站的地方為中心的一塊平台，首領落地、報完名字後撐 holdTime 秒，接著 collapseTime 秒內由外往內塌光
//         → 一場最長 holdTime + collapseTime 秒；遠攻沒地方一直拉開，兵和小怪被擠在一起吃首領的範圍招
//   輸贏：打倒首領算贏；主角倒下或踩空算輸（不是真的死）。兩種都還原成進場前的樣子，贏的才有獎勵
//   最終首領不還原：倒下、踩空都是真的（踩空當成倒下一次，有復活就站回中央）
export const ARENA_COLOR = '#B39DDB';
// 輸了的收場（真實秒數，戰場停住，見 duelFrozen）：主角往後倒地 → 畫面褪色變暗、一縷魂飄上去 → 淡出成全黑 → 回到怪海時從黑淡入。
// 同動作遊戲的 KO：倒下那一刻世界停住，看得到自己倒下，再黑幕轉場；不是血條歸零就立刻接回下一場
const LOST = {
    total: 3.2,         // 整段收場多久
    collapse: 0.5,      // 倒地要多久（越倒越快，像被重力拉下去）
    washFrom: 0.1, washTime: 1.1,   // 褪色從第幾秒開始、花多久褪完
    soulFrom: 0.55, soulTime: 1.9,  // 魂從第幾秒開始飄、飄多久
    fadeTime: 0.8,      // 最後幾秒淡出成全黑
    wakeTime: 0.7,      // 回到怪海後從黑淡入多久
    fallTime: 1.2,      // 踩空：轉著縮小掉下去多久
};
const LOST_DARKEN = 0.5;                 // 褪完色之後再壓暗多少
const SOUL_RISE = 80, SOUL_SWAY = 6, SOUL_ALPHA = 0.7;
const SOUL_GLOW = '#B2EBF2';             // 魂是淡青白（我方的東西不用紅）
const LANDING_DUST = '#9E9E9E', LANDING_SHAKE = 6;
let wakeT = 0;
const ROCK_EDGE = '#C9B8F0', ROCK_SIDE_TOP = [58, 44, 92], ROCK_SIDE_BOTTOM = [14, 10, 28];
const SPACE_COLOR = '#06041a';
const NEBULAS = [['#7E57C2', -0.9, -0.7, 1.5, 0.3], ['#26A69A', 1.0, 0.5, 1.2, 0.22], ['#5C6BC0', 0.2, 1.1, 1.0, 0.25]];
// 邊緣的缺口：每個角度往外多凸出幾個單位（只往外凸，看得到地就一定站得住）
const JAG_N = 96, JAG_MAX = 12;
const JAG = (() => {
    let s = 20261208;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    return Array.from({ length: JAG_N }, (_, i) => (i % 3 === 0 ? 0.25 : 1) * rnd() * JAG_MAX);
})();
const CRACKS = (() => {
    let s = 771007;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    return Array.from({ length: 56 }, () => ({ a: rnd() * Math.PI * 2, len: 0.45 + rnd() * 0.55, bend: (rnd() - 0.5) * 0.12 }));
})();

export function duelOf() { return gameState.duel; }
// 這一場已經分出輸贏、正在收場：主角這段時間不再受傷
export function duelSettling() { return !!(gameState.duel && gameState.duel.result); }
// 這一場輸了、正在收場：戰場整個停住（見 runlog.js 的 updateGame）
export function duelFrozen() { return !!(gameState.duel && gameState.duel.result === 'lost'); }
// 輸了之後過了幾秒（真實時間）
function lostElapsed(d) { return LOST.total - d.outroT; }

// 小怪清光、首領要來了：回傳 false 表示這隻首領不打（上次打到一半離開，算輸）
export function enterDuel() {
    const p = gameState.player, A = CONFIG.arena, final = isFinalWave(gameState.currentWave);
    if (gameState.bossForfeit === stageOf(gameState.currentWave)) {
        gameState.bossForfeit = 0;
        gameState.pendingBoss = null;
        gameState.duelResult = 'lost';
        if (final) { p.currentHealth = 0; p.die(); }
        else showBanner({ text: '首領已經離開', sub: '上次打到一半就走了，這一波沒有獎勵', color: ARENA_COLOR, life: CONFIG.wave.bannerDuration * 1.5, icon: 'boss' });
        return false;
    }
    gameState.duel = {
        cx: p.pos.x, cy: p.pos.y, r: A.radius, t: 0, final, seaT: A.final.seaEvery, result: null, how: null, outroT: 0, flash: A.flashTime, chunks: [], chunkT: 0,
        snap: final ? null : JSON.parse(JSON.stringify(captureLoadout())),
        orbs: final ? null : gameState.orbs,
    };
    if (!final) { gameState.orbs = []; gameState.relics = []; }
    gameState.hazards = [];
    gameState.bonePiles = [];
    gameState.boneBlasts = [];
    gameState.duelResult = null;
    markBossEntered();
    introduceOnce('duel', '首領戰', final ? '地面會一直塌，別掉下去' : '地面會塌光：倒下或掉下去就拿不到獎勵', ARENA_COLOR, 'boss');
    Sfx.play('boss');
    // 沒清完的怪跟著上來了（首領只等 CONFIG.wave.bossWait 秒，見 updateBossEntrance）
    if (gameState.monsters.some(m => m.isAlive)) showBanner({ text: '首領不等了', sub: '沒清完的怪一起上了平台', color: ARENA_COLOR, life: CONFIG.wave.bannerDuration * 1.3, icon: 'boss' });
    return true;
}

function radiusAt(t) {
    const A = CONFIG.arena, T = gameState.duel.final ? A.final : A;
    return A.radius * Math.max(0, Math.min(1, 1 - (t - T.holdTime) / (T.collapseTime * runMods().collapseMult)));
}
// 最終首領戰的怪海：一批一批從平台邊緣爬上來（考搭配的那一半，跟首領的招一起來）
const FINAL_SEA_MIX = [BasicMeleeMonster, BasicMeleeMonster, FastMeleeMonster, BasicMeleeMonster, ArmoredMeleeMonster];
function spawnFinalSea(d) {
    const F = CONFIG.arena.final, n = F.seaCount + Math.floor(d.t / F.seaGrowEvery), a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * 1.2, x = d.cx + Math.cos(a) * d.r, y = d.cy + Math.sin(a) * d.r;
        gameState.monsters.push(new FINAL_SEA_MIX[i % FINAL_SEA_MIX.length](x, y, gameState.currentWave, false));
        spawnParticles(x, y, ROCK_EDGE, 5, 60, 0.4, 2.5);
    }
}
export function updateDuel(deltaTime) {
    const d = gameState.duel;
    if (!d) return;
    const A = CONFIG.arena, p = gameState.player;
    if (d.flash > 0) d.flash -= deltaTime;
    for (const c of d.chunks) c.t += deltaTime;
    d.chunks = d.chunks.filter(c => c.t < A.chunkLife);
    if (d.result) {
        const e0 = d.result === 'lost' ? lostElapsed(d) : 0;
        d.outroT -= deltaTime;
        // 倒地那一下：揚起塵土、畫面一震
        if (d.how === 'down' && e0 < LOST.collapse && lostElapsed(d) >= LOST.collapse) {
            spawnParticles(p.pos.x, p.pos.y + p.imageHeight * 0.4, LANDING_DUST, 14, 90, 0.6, 3);
            addShake(LANDING_SHAKE);
            Sfx.play('slam');
        }
        if (d.outroT <= 0) leaveDuel();
        return;
    }
    // 首領落地、報完名字才開始算
    const fighting = !gameState.pendingBoss && !gameState.bossEntrance && !gameState.bossIntro;
    if (fighting) d.t += deltaTime;
    if (fighting && d.final && d.r > 0 && (d.seaT -= deltaTime) <= 0) { d.seaT = A.final.seaEvery; spawnFinalSea(d); }
    const r0 = d.r;
    d.r = radiusAt(d.t);
    if (d.r < r0) {
        d.chunkT -= deltaTime;
        while (d.chunkT <= 0) {
            d.chunkT += A.chunkEvery;
            const a = Math.random() * Math.PI * 2;
            d.chunks.push({ a, r: d.r + Math.random() * JAG_MAX, t: 0, size: 7 + Math.random() * 11, spin: (Math.random() - 0.5) * 5, seed: Math.random() * 10 });
        }
        if (Math.random() < 0.3) { const a = Math.random() * Math.PI * 2; spawnParticles(d.cx + Math.cos(a) * d.r, d.cy + Math.sin(a) * d.r, ROCK_EDGE, 1, 40, 0.5, 2.5); }
    }
    // 兵、小怪、首領都留在平台上（牠們不會看路）；只有主角會踩空
    const keepIn = (u) => {
        const dx = u.pos.x - d.cx, dy = u.pos.y - d.cy, dist = Math.hypot(dx, dy), lim = Math.max(0, d.r - (u.radius || 0));
        if (dist > lim && dist > 0) { u.pos.x = d.cx + dx / dist * lim; u.pos.y = d.cy + dy / dist * lim; }
    };
    for (const s of gameState.summons) if (s.isAlive) keepIn(s);
    for (const m of gameState.monsters) if (m.isAlive && !m.airborne) keepIn(m);
    if (!p || !p.isAlive) return;
    if (Math.hypot(p.pos.x - d.cx, p.pos.y - d.cy) <= d.r + A.edgeGrace) return;
    if (!d.final) { endDuel('lost', 'fall'); return; }
    // 最終首領：踩空就是倒下一次。有復活就站回平台中央，沒有就結束
    p.currentHealth = 0;
    if (p.revive()) { p.pos.x = d.cx; p.pos.y = d.cy; }
    else { gameState.killedBy = gameState.monsters.find(m => m.isBoss) || null; p.die(); }
}

// 主角血歸零時問這裡：回傳 true 表示這次倒下由首領戰接走（算輸、不是真的死）
export function duelCatchesDeath() {
    const d = gameState.duel;
    if (!d || d.final) return false;
    endDuel('lost', 'down');
    return true;
}
export function endDuel(result, how) {
    const d = gameState.duel;
    if (!d || d.result) return;
    d.result = result;
    d.how = how;
    d.outroT = result === 'lost' ? LOST.total : CONFIG.arena.outroTime;
    devHooks.onDuel?.(result, how, d.t);
    gameState.bossMarks = [];
    gameState.enemyBolts = [];
    const p = gameState.player;
    if (result === 'lost') {
        p.currentHealth = Math.max(1, p.currentHealth);
        gameState.pendingBoss = null;
        gameState.bossEntrance = null;
        gameState.bossIntro = null;
        showBanner({ text: '首領戰失敗', sub: how === 'fall' ? '掉下去了：這一波沒有獎勵' : '倒下了：這一波沒有獎勵', color: ARENA_COLOR, life: LOST.total - LOST.fadeTime, icon: 'boss' });
        Sfx.play('gameover');
        // 輸了：首領和怪停在原地看著你倒下（戰場停住，牠們不會再打），黑幕轉場時一起收掉
        if (how === 'fall') addShake(8);
        return;
    }
    // 贏了：剩下的怪跟著散掉，不該再有東西打過來
    for (const m of gameState.monsters) {
        if (!m.isAlive) continue;
        m.isAlive = false;
        spawnParticles(m.pos.x, m.pos.y, ARENA_COLOR, m.isBoss ? 30 : 6, 120, 0.6, 3);
    }
    addShake(8);
}
function leaveDuel() {
    const d = gameState.duel;
    gameState.duel = null;
    gameState.duelResult = d.result;
    // 贏了閃一下淡紫傳送回去；輸了是從全黑醒過來
    if (d.result === 'lost') wakeT = LOST.wakeTime;
    else gameState.duelFlash = CONFIG.arena.flashTime;
    if (d.final) return;
    gameState.monsters = [];
    applyLoadout(d.snap, { x: d.cx, y: d.cy });
    restoreSummonsFromLoad();
    gameState.orbs = d.orbs;
    if (d.result === 'won') gameState.rerollsLeft += REROLLS_PER_BOSS;
    updateUI();
}
// 踩空往下掉：主角越縮越小（0～1）
export function heroFallScale() {
    const d = gameState.duel;
    if (!d || d.how !== 'fall') return 1;
    return Math.max(0, 1 - lostElapsed(d) / LOST.fallTime) ** 1.5;
}
// 倒下：主角往後倒了幾成（0 站著～1 躺平），越倒越快
export function heroDownTilt() {
    const d = gameState.duel;
    if (!d || d.how !== 'down') return 0;
    return Math.min(1, lostElapsed(d) / LOST.collapse) ** 2;
}

// ---------- 畫：星空、浮在半空的岩台、快塌的那一圈、掉下去的碎塊 ----------
const STAR_TILE = 512;
const getStars = patternOnce(STAR_TILE, STAR_TILE, (g) => {
    let s = 4242;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const tints = ['#FFFFFF', '#D1C4E9', '#B3E5FC', '#FFF8E1'];
    for (let i = 0; i < 150; i++) {
        const x = rnd() * STAR_TILE, y = rnd() * STAR_TILE, big = rnd() < 0.1, r = big ? 1.6 + rnd() * 1.2 : 0.5 + rnd() * 0.9;
        g.globalAlpha = big ? 0.95 : 0.35 + rnd() * 0.5;
        g.fillStyle = tints[Math.floor(rnd() * tints.length)];
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        if (!big) continue;
        // 亮星帶十字星芒
        g.globalAlpha = 0.5;
        g.fillRect(x - r * 4, y - 0.4, r * 8, 0.8);
        g.fillRect(x - 0.4, y - r * 4, 0.8, r * 8);
    }
    g.globalAlpha = 1;
}, () => {});
function starLayer(parallax, scale, alpha) {
    const ox = camera.x * parallax, oy = camera.y * parallax, M = CULL_MARGIN;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.fillStyle = getStars();
    ctx.fillRect((camera.x - ox - M) / scale, (camera.y - oy - M) / scale, (view.w + M * 2) / scale, (view.h + M * 2) / scale);
    ctx.restore();
}
function edgePath(d, r, dy) {
    ctx.beginPath();
    for (let i = 0; i <= JAG_N; i++) {
        const a = i / JAG_N * Math.PI * 2, rr = r + JAG[i % JAG_N] * Math.min(1, r / 60);
        const x = d.cx + Math.cos(a) * rr, y = d.cy + Math.sin(a) * rr + dy;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
}
function drawChunk(d, c) {
    const A = CONFIG.arena, k = c.t / A.chunkLife;
    const x = d.cx + Math.cos(c.a) * c.r, y = d.cy + Math.sin(c.a) * c.r + A.chunkFall * k * k;
    const sz = c.size * (1 - 0.6 * k);
    ctx.save();
    ctx.globalAlpha = 1 - k * k;
    ctx.translate(x, y);
    ctx.rotate(c.seed + c.spin * c.t);
    // 不規則的五角岩塊：亮面在上、暗面在下
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2, rr = sz * (0.65 + 0.35 * Math.abs(Math.sin(c.seed * 7 + i * 2.3)));
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#3d2f5c'; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#120c22'; ctx.stroke();
    ctx.fillStyle = 'rgba(201, 184, 240, 0.45)';
    ctx.beginPath(); ctx.moveTo(-sz * 0.5, -sz * 0.1); ctx.lineTo(0, -sz * 0.6); ctx.lineTo(sz * 0.45, -sz * 0.15); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
}
// 回傳 true 表示地面由這裡畫了（首領戰中），render 就不畫平常的石板地
export function drawArenaGround() {
    const d = gameState.duel;
    if (!d) return false;
    const A = CONFIG.arena, M = CULL_MARGIN;
    ctx.fillStyle = SPACE_COLOR;
    ctx.fillRect(camera.x - M, camera.y - M, view.w + M * 2, view.h + M * 2);
    for (const [color, nx, ny, size, alpha] of NEBULAS) {
        const g = A.radius * 2 * size, par = 0.35;
        ctx.globalAlpha = alpha;
        ctx.drawImage(getGlowSprite(color), d.cx + nx * A.radius + (camera.x - d.cx) * par - g / 2, d.cy + ny * A.radius + (camera.y - d.cy) * par - g / 2, g, g);
    }
    ctx.globalAlpha = 1;
    starLayer(0.75, 1, 0.8);
    starLayer(0.5, 1.7, 1);
    for (const c of d.chunks) drawChunk(d, c);
    if (d.r <= 0.5) return true;
    // 岩台的側面：同一個輪廓往下疊幾層，越下面越暗
    const depth = Math.min(A.depth, d.r * 0.5), steps = 7;
    for (let i = steps; i >= 1; i--) {
        const k = i / steps, mix = (j) => Math.round(ROCK_SIDE_TOP[j] + (ROCK_SIDE_BOTTOM[j] - ROCK_SIDE_TOP[j]) * k);
        ctx.fillStyle = `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
        edgePath(d, d.r * (1 - 0.1 * k), depth * k);
        ctx.fill();
    }
    // 檯面：平常的石板地，壓一層冷紫色；邊緣一圈暗下去
    ctx.save();
    edgePath(d, d.r, 0);
    ctx.clip();
    ctx.fillStyle = getGroundPattern();
    ctx.fillRect(d.cx - d.r - JAG_MAX, d.cy - d.r - JAG_MAX, (d.r + JAG_MAX) * 2, (d.r + JAG_MAX) * 2);
    ctx.fillStyle = 'rgba(70, 52, 140, 0.26)';
    ctx.fillRect(d.cx - d.r - JAG_MAX, d.cy - d.r - JAG_MAX, (d.r + JAG_MAX) * 2, (d.r + JAG_MAX) * 2);
    const shade = ctx.createRadialGradient(d.cx, d.cy, d.r * 0.7, d.cx, d.cy, d.r + JAG_MAX);
    shade.addColorStop(0, 'rgba(8, 4, 20, 0)');
    shade.addColorStop(1, 'rgba(8, 4, 20, 0.4)');
    ctx.fillStyle = shade;
    ctx.fillRect(d.cx - d.r - JAG_MAX, d.cy - d.r - JAG_MAX, (d.r + JAG_MAX) * 2, (d.r + JAG_MAX) * 2);
    // 快塌的那一圈：接下來 warnTime 秒會掉下去的範圍，裂痕從邊緣往內爬、紅光脈動（要躲的東西才用紅）
    const inner = radiusAt(d.t + A.warnTime);
    if (!d.result && inner < d.r - 1) {
        const band = d.r - inner, pulse = 0.5 + 0.5 * Math.sin(d.t * 7);
        ctx.strokeStyle = `rgba(255, 82, 82, ${(0.16 + 0.16 * pulse).toFixed(3)})`;
        ctx.lineWidth = band + JAG_MAX;
        ctx.beginPath(); ctx.arc(d.cx, d.cy, inner + (band + JAG_MAX) / 2, 0, Math.PI * 2); ctx.stroke();
        ctx.lineCap = 'round';
        for (const c of CRACKS) {
            const r1 = d.r + JAG_MAX, r0 = d.r - band * c.len;
            ctx.strokeStyle = '#0b0616'; ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(d.cx + Math.cos(c.a) * r1, d.cy + Math.sin(c.a) * r1);
            ctx.lineTo(d.cx + Math.cos(c.a + c.bend) * (r0 + r1) / 2, d.cy + Math.sin(c.a + c.bend) * (r0 + r1) / 2);
            ctx.lineTo(d.cx + Math.cos(c.a - c.bend * 0.5) * r0, d.cy + Math.sin(c.a - c.bend * 0.5) * r0);
            ctx.stroke();
        }
        ctx.strokeStyle = `rgba(255, 138, 128, ${(0.45 + 0.4 * pulse).toFixed(3)})`;
        ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
        ctx.beginPath(); ctx.arc(d.cx, d.cy, inner, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
    }
    ctx.restore();
    ctx.lineWidth = 2.5; ctx.strokeStyle = ROCK_EDGE; ctx.globalAlpha = 0.75;
    edgePath(d, d.r, 0);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return true;
}
// 螢幕座標：進場、離場時整個畫面閃一下淡紫（傳送過去、傳送回來）
export function updateDuelFlash(deltaTime) {
    if (gameState.duelFlash > 0) gameState.duelFlash -= deltaTime;
    if (wakeT > 0) wakeT -= deltaTime;
}
export function drawArenaOverlay() {
    const d = gameState.duel, T = CONFIG.arena.flashTime;
    if (d && d.result === 'lost') drawLostWash(d);
    const k = Math.max(d && d.flash > 0 ? d.flash / T : 0, gameState.duelFlash > 0 ? gameState.duelFlash / T : 0);
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = k * k * 0.85;
    ctx.fillStyle = '#D1C4E9';
    ctx.fillRect(0, 0, view.cssW, view.cssH);
    ctx.restore();
}
// 輸了：整個畫面褪成灰、四周壓暗（螢幕座標），魂畫在褪色的上面才看得出是唯一還有顏色的東西
function drawLostWash(d) {
    const e = lostElapsed(d), W = view.cssW, H = view.cssH;
    const k = Math.min(1, Math.max(0, (e - LOST.washFrom) / LOST.washTime));
    if (k > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'saturation';
        ctx.globalAlpha = k;
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
        const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.7);
        g.addColorStop(0, `rgba(6, 4, 20, ${(LOST_DARKEN * 0.4 * k).toFixed(3)})`);
        g.addColorStop(1, `rgba(6, 4, 20, ${(LOST_DARKEN * 1.6 * k).toFixed(3)})`);
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
    }
    if (d.how === 'down') drawSoul(e);
}
// 魂：主角的白色剪影帶一圈淡青光，從倒下的身體往上飄、左右輕輕晃、越飄越淡
function drawSoul(e) {
    const s = (e - LOST.soulFrom) / LOST.soulTime, p = gameState.player;
    if (s <= 0 || s >= 1 || !p) return;
    const z = view.zoom, rise = SOUL_RISE * (1 - (1 - s) ** 2);
    const x = (p.pos.x - camera.x) * z + Math.sin(s * Math.PI * 3) * SOUL_SWAY * z;
    const y = (p.pos.y - camera.y - rise) * z;
    const a = SOUL_ALPHA * Math.min(1, s * 5) * (1 - s);
    const w = p.imageWidth * z, h = p.imageHeight * z, glow = Math.max(w, h) * 2;
    ctx.save();
    ctx.globalAlpha = a * 0.8;
    ctx.drawImage(getGlowSprite(SOUL_GLOW), x - glow / 2, y - glow / 2, glow, glow);
    ctx.globalAlpha = a;
    ctx.drawImage(soulSprite(p), x - w / 2, y - h / 2, w, h);
    ctx.restore();
}
// 魂的身體：主角的白色剪影染一點淡青，下半截漸漸透明，像一縷煙拖著尾巴，不是一張平的白紙
const SOUL_WHITE = '#FFFFFF', SOUL_TINT = 0.35, SOUL_TAIL_FROM = 0.45;
const soulCache = spriteCache();
function soulSprite(p) {
    const flipped = p.facingDirection < 0, size = p.getFlashSprite(flipped), W = size.width, H = size.height;
    const key = `${p.image.src}|${W}x${H}|${flipped}`;
    // 從原圖畫（不從白色剪影的快取轉畫）：顯示晶片重置時兩邊各自重畫，不用管誰先畫好
    return soulCache.get(key) || soulCache.canvas(key, W, H, g => {
        if (flipped) { g.translate(W, 0); g.scale(-1, 1); }
        g.drawImage(p.image, 0, 0, W, H);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = SOUL_WHITE;
        g.fillRect(0, 0, W, H);
        g.globalAlpha = SOUL_TINT;
        g.fillStyle = SOUL_GLOW;
        g.fillRect(0, 0, W, H);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in';
        const fade = g.createLinearGradient(0, 0, 0, H);
        fade.addColorStop(0, 'rgba(0, 0, 0, 1)');
        fade.addColorStop(SOUL_TAIL_FROM, 'rgba(0, 0, 0, 1)');
        fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = fade;
        g.fillRect(0, 0, W, H);
    });
}
// 最上層（蓋過首領血條、橫幅）：輸了的最後幾秒淡出成全黑，回到怪海時從黑淡入
export function drawArenaFade() {
    const d = gameState.duel;
    const out = d && d.result === 'lost' ? Math.min(1, Math.max(0, 1 - d.outroT / LOST.fadeTime)) : 0;
    const k = Math.max(out, wakeT > 0 ? wakeT / LOST.wakeTime : 0);
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = SPACE_COLOR;
    ctx.fillRect(0, 0, view.cssW, view.cssH);
    ctx.restore();
}
