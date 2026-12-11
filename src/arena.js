// 首領場地：宇宙中一塊會塌光的平台；進場前把玩家手上的東西記下來，打完（贏或輸）照原樣還原
import { CONFIG, stageOf } from './config.js';
import { devHooks, gameState } from './state.js';
import { camera, ctx, screenTiler, spriteOnce, view, CULL_MARGIN } from './view.js';
import { spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { GROUND_TILE_UNITS, paintGroundTile } from './render.js';
import { applyLoadout, captureLoadout, markBossEntered, restoreSummonsFromLoad } from './runlog.js';
import { updateUI } from './hud.js';
import { REROLLS_PER_BOSS } from './draft.js';
import { startHeroDown } from './hero-down.js';
import { ArmoredMeleeMonster, BasicMeleeMonster, FastMeleeMonster } from './monsters.js';
import { introduceOnce, showBanner } from './relics.js';
import { isFinalWave, runMods } from './rules.js';
import { addShake } from './canvas-text.js';
import { drawOffset, getGlowSprite } from './sprites.js';

// 首領考專注（docs/core-design.md）：這一場跟怪海分開算。
//   進場：記下玩家手上的東西（captureLoadout），地上的經驗先收起來
//   場地：以主角站的地方為中心的一塊平台，首領落地、報完名字後撐 holdTime 秒，接著 collapseTime 秒內由外往內塌光
//         → 一場最長 holdTime + collapseTime 秒；遠攻沒地方一直拉開，兵和小怪被擠在一起吃首領的範圍招
//   輸贏：打倒首領算贏；主角倒下或踩空算輸（不是真的死）。兩種都還原成進場前的樣子，贏的才有獎勵
//   最終首領不還原：倒下、踩空都是真的（踩空當成倒下一次，有復活就站回中央）
export const ARENA_COLOR = '#B39DDB';
// 輸了的收場（真實秒數，戰場停住，見 duelFrozen）：倒下的演出（hero-down.js）→ 最後淡出成全黑 → 回到怪海時從黑淡入
const LOST = {
    total: 3.2,         // 整段收場多久
    fadeTime: 0.8,      // 最後幾秒淡出成全黑
    wakeTime: 0.7,      // 回到怪海後從黑淡入多久
};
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
// 打贏首領要帶回怪海的東西（德古拉收的首領）：收場會還原成進場前的樣子，在平台上直接加的會被洗掉，
// 所以排到還原之後才做；輸了就不給。最終首領不還原，直接做
export function afterDuelWin(fn) {
    const d = gameState.duel;
    if (d && !d.final) d.rewards.push(fn);
    else fn();
}
// 這一場已經分出輸贏、正在收場：主角這段時間不再受傷
export function duelSettling() { return !!(gameState.duel && gameState.duel.result); }
// 這一場輸了、正在收場：戰場整個停住（見 runlog.js 的 updateGame）
export function duelFrozen() { return !!(gameState.duel && gameState.duel.result === 'lost'); }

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
        snap: final ? null : JSON.parse(JSON.stringify(captureLoadout())), rewards: [],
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
    // 輸了的收場由倒下的演出計時，演完才 leaveDuel（見 endDuel）
    if (d.result) {
        if (d.result === 'won' && (d.outroT -= deltaTime) <= 0) leaveDuel();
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
    d.outroT = CONFIG.arena.outroTime;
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
        startHeroDown(how, { total: LOST.total, fadeOut: LOST.fadeTime, wake: LOST.wakeTime, onDone: leaveDuel });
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
    // 贏了閃一下淡紫傳送回去；輸了是從全黑醒過來（hero-down.js 的 wake）
    if (d.result === 'won') gameState.duelFlash = CONFIG.arena.flashTime;
    if (d.final) return;
    gameState.monsters = [];
    applyLoadout(d.snap, { x: d.cx, y: d.cy });
    restoreSummonsFromLoad();
    gameState.orbs = d.orbs;
    if (d.result === 'won') {
        gameState.rerollsLeft += REROLLS_PER_BOSS;
        for (const fn of d.rewards) fn();
    }
    updateUI();
}
// ---------- 畫：星空、浮在半空的岩台、快塌的那一圈、掉下去的碎塊 ----------
const STAR_TILE = 512;
function paintStars(g) {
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
}
// 兩層星空，遠的那層跟著鏡頭動得少（視差）、星星小一點。每層各用 screenTiler 鋪，整層的透明度先畫進圖塊
const STAR_LAYERS = [{ parallax: 0.75, scale: 1, alpha: 0.8 }, { parallax: 0.5, scale: 1.7, alpha: 1 }].map(L => ({
    ...L,
    fill: screenTiler(STAR_TILE * L.scale, (g, px) => {
        g.scale(px / STAR_TILE, px / STAR_TILE);
        paintStars(g);
        if (L.alpha >= 1) return;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'destination-in';
        g.fillStyle = `rgba(0, 0, 0, ${L.alpha})`;
        g.fillRect(0, 0, px, px);
    }),
}));
function drawStars() {
    for (const L of STAR_LAYERS) L.fill(ctx, (camera.x * (L.parallax - 1) + drawOffset.x) * view.zoom, (camera.y * (L.parallax - 1) + drawOffset.y) * view.zoom);
}
// 星雲：三團大光暈，跟著鏡頭慢慢動。先合成一張低解析度的圖（底色＋三團，星雲本來就是糊的），每格貼一次：
// 原本每格三張各蓋滿整個畫面的大圖半透明混色。大小看 CONFIG.arena.radius，第一次畫的時候才建
const NEBULA_PARALLAX = 0.35, NEBULA_RES = 0.25;
let nebulaExt = 0, getNebulaOnce = null;
function getNebula() {
    if (!getNebulaOnce) {
        const R = CONFIG.arena.radius;
        for (const [, nx, ny, size] of NEBULAS) nebulaExt = Math.max(nebulaExt, (Math.max(Math.abs(nx), Math.abs(ny)) + size) * R);
        // 光暈那幾張先建好：貼圖重畫時照建立的先後順序，它們得比合成的這張先畫好
        const glows = NEBULAS.map(([color]) => getGlowSprite(color)), ext = nebulaExt, px = Math.ceil(ext * 2 * NEBULA_RES);
        getNebulaOnce = spriteOnce(px, px, g => {
            g.fillStyle = SPACE_COLOR;
            g.fillRect(0, 0, px, px);
            g.scale(NEBULA_RES, NEBULA_RES);
            g.translate(ext, ext);
            NEBULAS.forEach(([, nx, ny, size, alpha], i) => {
                const s = R * 2 * size;
                g.globalAlpha = alpha;
                g.drawImage(glows[i], nx * R - s / 2, ny * R - s / 2, s, s);
            });
        });
    }
    return getNebulaOnce();
}
// 平台的檯面：平常的石板地壓一層冷紫色（顏色先畫進圖塊）。地板的大小在 render.js（比這裡晚載入），第一次畫的時候才建
const ARENA_TINT = 'rgba(70, 52, 140, 0.26)';
let fillArenaFloor = null;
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
    const neb = getNebula(), ext = nebulaExt;
    ctx.drawImage(neb, d.cx + (camera.x - d.cx) * NEBULA_PARALLAX - ext, d.cy + (camera.y - d.cy) * NEBULA_PARALLAX - ext, ext * 2, ext * 2);
    drawStars();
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
    // 檯面：石板地（冷紫色畫在圖塊裡，見 ARENA_TINT）
    ctx.save();
    edgePath(d, d.r, 0);
    ctx.clip();
    fillArenaFloor ||= screenTiler(GROUND_TILE_UNITS, (g, px) => {
        paintGroundTile(g, px);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = ARENA_TINT;
        g.fillRect(0, 0, px, px);
    });
    fillArenaFloor(ctx, (drawOffset.x - camera.x) * view.zoom, (drawOffset.y - camera.y) * view.zoom);
    // 邊緣一圈暗下去：漸層從 0.7 倍半徑才開始，只描那一圈（裡面本來就全透明，不用整塊塗）
    const shadeIn = d.r * 0.7, shadeOut = d.r + JAG_MAX;
    const shade = ctx.createRadialGradient(d.cx, d.cy, shadeIn, d.cx, d.cy, shadeOut);
    shade.addColorStop(0, 'rgba(8, 4, 20, 0)');
    shade.addColorStop(1, 'rgba(8, 4, 20, 0.4)');
    ctx.strokeStyle = shade;
    ctx.lineWidth = shadeOut - shadeIn;
    ctx.beginPath(); ctx.arc(d.cx, d.cy, (shadeIn + shadeOut) / 2, 0, Math.PI * 2); ctx.stroke();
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
}
export function drawArenaOverlay() {
    const d = gameState.duel, T = CONFIG.arena.flashTime;
    const k = Math.max(d && d.flash > 0 ? d.flash / T : 0, gameState.duelFlash > 0 ? gameState.duelFlash / T : 0);
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = k * k * 0.85;
    ctx.fillStyle = '#D1C4E9';
    ctx.fillRect(0, 0, view.cssW, view.cssH);
    ctx.restore();
}