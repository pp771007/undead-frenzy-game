// 畫面：地板、戰場與疊加層（事件、大軍狂暴、首領血條、畫面外指標、倒數、橫幅）、每一格怎麼畫
import { getIconImage } from './icons.js';
import { CONFIG } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq, randomInRange } from './util.js';
import { CULL_MARGIN, camera, ctx, inView, patternOnce, view } from './view.js';
import { GRID_KEY_STRIDE } from './spatial.js';
import { SPARK_DRAW_SCALE, SPARK_END_SIZE, getSparkSprite, spawnParticles } from './fx.js';
import { drawTitleWisps, isWorldFrozen } from './app.js';
import { appScreen } from './screens.js';
import { drawJoystick, drawTutorial, tutorialHolding } from './hud.js';
import { EVENT_LABEL_Y, drawBuffChips } from './waves.js';
import { BOSS_ARMOR_COLOR, BOSS_BREAK_COLOR, BOSS_REAP_COLOR, BOSS_FIGHT, BossMonster, drawBossIntro, drawBossMarks, getAliveBoss } from './bosses.js';
import { ThiefMonster, TombstoneMonster, drawBossEntrance, drawBossEntranceOverlay, drawEnemyBolts, drawOwnedTombs } from './foes.js';
import { drawHazards, drawLobs } from './hazards.js';
import { drawBurns } from './monsters.js';
import { drawOvertimeOverlay } from './units.js';
import { drawBonePiles, drawNovaCharge } from './corpse.js';
import { drawProjectilesBatched } from './necro-skills.js';
import { drawWorldFx } from './worldfx.js';
import { drawRelicsGround, drawRelicsTop, relicLook } from './relics.js';
import { getWaveEvent } from './rules.js';
import { classDef, images } from './classes.js';
import { uiElements } from './camera.js';
import { TEXT_OUTLINE, drawIconLabel, drawOutlinedText } from './canvas-text.js';
import { SPRITE_RES, drawAuraLayer, drawOffset, getGlowSprite, getSprite } from './sprites.js';

// ---------- 地板：無縫重複的石板（有 ground_tile.webp 就用它） ----------
const GROUND_TILE_UNITS = 480;
const GROUND_TILE_RES = 2;
const GROUND_TILE_PX = GROUND_TILE_UNITS * GROUND_TILE_RES;
function drawGroundTile(g) {
    const S = GROUND_TILE_PX;
    if (images.ground) {
        g.drawImage(images.ground, 0, 0, S, S);
        return;
    }
    // 程式畫的備用地板：暗色、低對比、大小不一的石板，角色才跳得出來。
    // 每塊石板也畫在上下左右錯開一整張的位置，跨邊界的石板接得起來，重複時看不出接縫
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    g.fillStyle = '#2a2622';
    g.fillRect(0, 0, S, S);
    const rows = 7;
    const rowH = S / rows;
    const gap = 4 * GROUND_TILE_RES;
    const stones = [];
    for (let r = 0; r < rows; r++) {
        // 每一排的石板寬度不一；最後一塊補到剛好一整張寬，橫向才接得起來
        let x = rnd() * rowH;
        const startX = x;
        while (x < startX + S - rowH * 0.6) {
            const w = Math.min(rowH * (0.8 + rnd() * 1.0), startX + S - x);
            stones.push({ x, y: r * rowH, w, h: rowH, shade: rnd() });
            x += w;
        }
        stones.push({ x, y: r * rowH, w: startX + S - x, h: rowH, shade: rnd() });
    }
    const drawStone = (s, ox, oy) => {
        const x0 = s.x + ox + gap / 2, y0 = s.y + oy + gap / 2, w = s.w - gap, h = s.h - gap;
        if (w <= 0 || h <= 0) return;
        const rad = Math.min(14 * GROUND_TILE_RES, w / 3, h / 3);
        const base = 62 + Math.floor(s.shade * 14);
        g.fillStyle = `rgb(${base}, ${base - 4}, ${base - 12})`;
        g.beginPath();
        g.moveTo(x0 + rad, y0); g.arcTo(x0 + w, y0, x0 + w, y0 + h, rad); g.arcTo(x0 + w, y0 + h, x0, y0 + h, rad);
        g.arcTo(x0, y0 + h, x0, y0, rad); g.arcTo(x0, y0, x0 + w, y0, rad); g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(255, 245, 220, 0.05)';
        g.lineWidth = 2 * GROUND_TILE_RES;
        g.stroke();
    };
    for (const s of stones) {
        for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) drawStone(s, ox, oy);
    }
    // 零星的苔痕與碎石點，打散重複感
    for (let i = 0; i < 140; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(0, 0, 0, 0.12)' : 'rgba(120, 140, 90, 0.06)';
        const r = (1 + rnd() * 4) * GROUND_TILE_RES;
        g.beginPath(); g.arc(rnd() * S, rnd() * S, r, 0, Math.PI * 2); g.fill();
    }
}
const getGroundPattern = patternOnce(GROUND_TILE_PX, GROUND_TILE_PX, drawGroundTile, p => {
    if (p.setTransform) p.setTransform(new DOMMatrix().scale(1 / GROUND_TILE_RES));
});
function drawGround() {
    ctx.fillStyle = getGroundPattern();
    ctx.fillRect(camera.x - CULL_MARGIN, camera.y - CULL_MARGIN, view.w + CULL_MARGIN * 2, view.h + CULL_MARGIN * 2);
}

// 畫在畫面上（不跟著鏡頭）的資訊，用 CSS px 座標；HUD_TOP 以下才畫，避開上方的狀態列
export let hudTop = 56;
// 上方狀態列會變高（拿到大招卡多出冷卻圈），畫布上排在它底下的東西要跟著往下，不只視窗大小變的時候才量
export function measureHudTop() {
    if (uiElements.hudTop) hudTop = Math.round(uiElements.hudTop.getBoundingClientRect().bottom) - HUD_TOP_FADE_PX;
}
// 上方狀態列底部有一段漸層淡出，畫面上的資訊從漸層開始處就可以畫
const HUD_TOP_FADE_PX = 0;
export function setScreenTransform() {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
}

function drawEventOverlay() {
    const ev = getWaveEvent();
    if (!ev) return;
    if (ev.overlay) {
        ctx.fillStyle = ev.overlay;
        ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    ctx.save();
    drawIconLabel(ev.icon, ev.name, 10, hudTop + EVENT_LABEL_Y, 15, ev.color, 'left');
    ctx.restore();
}

export const FRENZY_SPARK_SUMMONS = 40;
export const FRENZY_SPARK_COLOR = '#E040FB';
// 大軍狂暴中：畫面四周一圈紫光，隨剩餘時間淡出、帶一點脈動
const FRENZY_PULSE_HZ = 4;
function drawFrenzyOverlay() {
    const t = gameState.frenzyTimer;
    if (t <= 0) return;
    const C = CONFIG.nova;
    const a = Math.min(1, t / C.frenzyDuration * 2) * (0.75 + 0.25 * Math.sin(worldTime * Math.PI * 2 * FRENZY_PULSE_HZ));
    const W = view.cssW, H = view.cssH;
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.6);
    g.addColorStop(0, 'rgba(186, 104, 200, 0)');
    g.addColorStop(1, C.frenzyVignette);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
}

function drawBossBar() {
    const boss = getAliveBoss();
    if (!boss || gameState.bossIntro) return;
    const w = Math.min(view.cssW * 0.72, 380), h = 16;
    const x = (view.cssW - w) / 2, y = hudTop + 30;
    const t = worldTime;
    ctx.save();
    // 名字＋三顆階段燈（打過的階段暗掉）
    const label = `${boss.config.name}  Lv${boss.tier}`;
    drawIconLabel('boss', label, view.cssW / 2, y - 8, 15, '#E1BEE7');
    drawReapClock(boss, x + w, y - 8);
    // 外框：深色粗框 + 暗金細框，跟介面面板同一套
    ctx.fillStyle = TEXT_OUTLINE;
    roundRect(x - 3, y - 3, w + 6, h + 6, 9); ctx.fill();
    ctx.fillStyle = '#2a1636';
    roundRect(x, y, w, h, 7); ctx.fill();
    const ratio = Math.max(0, boss.currentHealth / boss.maxHealth);
    if (ratio > 0) {
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        const broken = boss.breakT > 0;
        g.addColorStop(0, broken ? '#f3b4ff' : '#d17cf0'); g.addColorStop(1, broken ? '#ab47bc' : '#7b1fa2');
        ctx.fillStyle = g;
        roundRect(x, y, w * ratio, h, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(x + 3, y + 2, Math.max(0, w * ratio - 6), 2);
    }
    // 階段刻度：打到這裡就換階段
    for (const ph of BOSS_FIGHT.phases) {
        const px = x + w * ph;
        ctx.fillStyle = TEXT_OUTLINE;
        ctx.fillRect(px - 2, y - 4, 4, h + 8);
        ctx.fillStyle = ratio > ph ? '#FFF3E0' : '#6d4c7d';
        ctx.fillRect(px - 1, y - 3, 2, h + 6);
    }
    ctx.strokeStyle = '#9c7a3c';
    ctx.lineWidth = 1.5;
    roundRect(x - 1, y - 1, w + 2, h + 2, 8); ctx.stroke();
    // 血條上面一條護甲／破防倒數
    const ay = y + h + 5, ah = 7;
    ctx.fillStyle = TEXT_OUTLINE;
    roundRect(x - 2, ay - 2, w + 4, ah + 4, 5); ctx.fill();
    let caption, capColor = BOSS_ARMOR_COLOR;
    if (boss.transT > 0) {
        caption = '換階段中 · 無敵'; capColor = '#E1BEE7';
        ctx.fillStyle = '#6d4c7d'; roundRect(x, ay, w, ah, 3); ctx.fill();
    } else if (boss.breakT > 0) {
        const k = boss.breakT / BOSS_FIGHT.breakTime;
        ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 14);
        ctx.fillStyle = BOSS_BREAK_COLOR; roundRect(x, ay, w * k, ah, 3); ctx.fill();
        ctx.globalAlpha = 1;
        caption = `破防！傷害 ×${BOSS_FIGHT.breakMult}  ${boss.breakT.toFixed(1)}s`; capColor = BOSS_BREAK_COLOR;
    } else if (boss.armor > 0) {
        const k = boss.armor / boss.armorMax;
        ctx.fillStyle = '#4a3b12'; roundRect(x, ay, w, ah, 3); ctx.fill();
        ctx.fillStyle = BOSS_ARMOR_COLOR; roundRect(x, ay, w * k, ah, 3); ctx.fill();
        caption = '護甲：打破才傷得到牠';
    } else {
        // 暈完了、這一階段護甲不會再長：空的護甲條，換階段才長回來
        ctx.fillStyle = '#4a3b12'; roundRect(x, ay, w, ah, 3); ctx.fill();
        caption = '護甲已破'; capColor = BOSS_BREAK_COLOR;
    }
    drawIconLabel(boss.transT > 0 ? 'bossPhase' : boss.breakT > 0 || boss.armor <= 0 ? 'bossBreak' : 'bossArmor', caption, view.cssW / 2, ay + ah + 12, 12, capColor);
    ctx.restore();
}

// 索命倒數：血條右上角沙漏＋剩幾秒，最後 REAP_WARN 秒閃紅；時間到換成閃動的「索命！」
const REAP_WARN = 10, REAP_CLOCK_COLOR = '#FFE0B2', REAP_BLINK_HZ = 3;
function drawReapClock(boss, right, y) {
    const left = boss.reapLeft, blink = 0.6 + 0.4 * Math.sin(worldTime * Math.PI * 2 * REAP_BLINK_HZ);
    const urgent = boss.reaping || left <= REAP_WARN;
    ctx.save();
    if (urgent) ctx.globalAlpha = blink;
    drawIconLabel('bossReap', boss.reaping ? '索命！' : `${Math.ceil(left)}`, right, y, 15, urgent ? BOSS_REAP_COLOR : REAP_CLOCK_COLOR, 'right');
    ctx.restore();
}

// 首領身上：護甲在時一圈金色護盾；破防時頭上轉圈的星星、身上冒天藍裂光；換階段時紫色怒吼光；索命時一串血滴從主角飛進首領、首領脈動紅光
const REAP_GLOW_HZ = 2.5;
// 血滴：一條往上拱的弧線上 count 顆，speed 是每秒走完幾趟；離主角越遠越小（被吸進去）
const REAP_DROPS = { count: 9, speed: 0.9, size: 8.5, arc: 0.35, fill: '#C62828', shade: '#7F0000', shine: '#FF8A80' };
function drawReapDrops(from, to) {
    const D = REAP_DROPS, dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
    // 控制點：中點往法線方向（偏上）拱起 arc × 距離
    const nx = -dy / len, ny = dx / len, s = ny > 0 ? -1 : 1;
    const cx = (from.x + to.x) / 2 + nx * s * len * D.arc, cy = (from.y + to.y) / 2 + ny * s * len * D.arc;
    for (let i = 0; i < D.count; i++) {
        const u = (worldTime * D.speed + i / D.count) % 1, v = 1 - u;
        const x = v * v * from.x + 2 * v * u * cx + u * u * to.x, y = v * v * from.y + 2 * v * u * cy + u * u * to.y;
        // 切線方向：圓頭朝前、尖尾拖在後面（飛行中的水滴）
        const tx = 2 * v * (cx - from.x) + 2 * u * (to.x - cx), ty = 2 * v * (cy - from.y) + 2 * u * (to.y - cy);
        const r = D.size * (1 - 0.55 * u);
        ctx.save();
        ctx.globalAlpha = Math.min(1, u * 8, (1 - u) * 6);
        ctx.translate(x, y); ctx.rotate(Math.atan2(ty, tx) + Math.PI);
        ctx.beginPath();
        ctx.moveTo(r * 1.9, 0);
        ctx.quadraticCurveTo(r * 0.6, -r * 0.95, -r * 0.2, -r * 0.95);
        ctx.arc(-r * 0.2, 0, r * 0.95, -Math.PI / 2, Math.PI / 2, true);
        ctx.quadraticCurveTo(r * 0.6, r * 0.95, r * 1.9, 0);
        ctx.closePath();
        ctx.fillStyle = D.fill; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = TEXT_OUTLINE; ctx.stroke();
        ctx.fillStyle = D.shade;
        ctx.beginPath(); ctx.arc(-r * 0.2, r * 0.35, r * 0.5, 0, Math.PI); ctx.fill();
        ctx.fillStyle = D.shine;
        ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.4, r * 0.32, r * 0.18, -0.4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
function drawBossFightWorld() {
    const boss = getAliveBoss();
    if (!boss || !inView(boss.pos)) return;
    const t = worldTime, r = Math.max(boss.imageWidth || 0, boss.radius * 3) * 0.62;
    ctx.save();
    if (boss.reaping) {
        const p = gameState.player;
        if (p && p.isAlive) drawReapDrops(p.pos, boss.pos);
        ctx.globalAlpha = 0.45 + 0.25 * Math.sin(t * Math.PI * 2 * REAP_GLOW_HZ);
        const g = r * 3.2;
        ctx.drawImage(getGlowSprite(BOSS_REAP_COLOR), boss.pos.x - g / 2, boss.pos.y - g / 2, g, g);
        ctx.globalAlpha = 1;
    }
    if (boss.transT > 0) {
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 18);
        const g = r * 3;
        ctx.drawImage(getGlowSprite('#CE93D8'), boss.pos.x - g / 2, boss.pos.y - g / 2, g, g);
    } else if (boss.breakT > 0) {
        const hy = boss.pos.y - (boss.imageHeight || boss.radius * 3) * 0.55;
        for (let i = 0; i < 3; i++) {
            const a = t * 4 + i * Math.PI * 2 / 3;
            const sx = boss.pos.x + Math.cos(a) * r * 0.55, sy = hy + Math.sin(a) * r * 0.18;
            ctx.fillStyle = BOSS_BREAK_COLOR; ctx.strokeStyle = TEXT_OUTLINE; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(sx, sy - 6); ctx.lineTo(sx + 2, sy - 2); ctx.lineTo(sx + 6, sy); ctx.lineTo(sx + 2, sy + 2); ctx.lineTo(sx, sy + 6); ctx.lineTo(sx - 2, sy + 2); ctx.lineTo(sx - 6, sy); ctx.lineTo(sx - 2, sy - 2); ctx.closePath();
            ctx.fill(); ctx.stroke();
        }
        if (Math.random() < 0.4) spawnParticles(boss.pos.x + randomInRange(-r * 0.5, r * 0.5), boss.pos.y + randomInRange(-r * 0.5, r * 0.3), BOSS_BREAK_COLOR, 1, 30, 0.4, 2.5);
    } else if (boss.armor > 0) {
        const k = boss.armor / boss.armorMax;
        ctx.globalAlpha = 0.35 + 0.45 * k;
        ctx.strokeStyle = BOSS_ARMOR_COLOR;
        ctx.lineWidth = 3 + 3 * k;
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = -t * 30;
        ctx.beginPath(); ctx.ellipse(boss.pos.x, boss.pos.y, r, r * 0.9, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.18 * k;
        ctx.fillStyle = BOSS_ARMOR_COLOR;
        ctx.beginPath(); ctx.ellipse(boss.pos.x, boss.pos.y, r, r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}

export function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}

// 畫面邊緣的方位標記：竊賊、首領、遺跡跑出畫面（或被狀態列、召喚面板蓋住）時一定標；畫面上一隻怪都看不到時，再標最近那隻怪
// （不然一直走都遇不到，只能亂猜方向）
const POINTER_EDGE_PAD = 30;
const POINTER_TOP_EXTRA = 70;
const POINTER_THIEF_COLOR = '#FFD54F';
const POINTER_BOSS_COLOR = '#CE93D8';
const POINTER_TOMB_COLOR = '#A5D6A7';
const POINTER_NEAREST_COLOR = '#EF9A9A';
const POINTER_PORTRAIT_BOX = 26;
function drawOffscreenPointers() {
    if (appScreen !== 'playing' || !gameState.player) return;
    let bounds = null;
    let anyVisible = false, nearest = null, nearestD = Infinity;
    const p = gameState.player.pos;
    // 「看得到」= 在上方狀態列底下：被狀態列蓋住的竊賊、祭壇也算畫面外，一樣要標方位
    const seen = (sx, sy) => sx > 0 && sx < view.cssW && sy > hudTop && sy < view.cssH;
    for (const r of gameState.relics) {
        if (r.done) continue;
        const sx = (r.x - camera.x) * view.unitPx, sy = (r.y - camera.y) * view.unitPx;
        if (seen(sx, sy)) continue;
        bounds = bounds || pointerBounds();
        drawEdgePointer(sx, sy, relicLook(r).color, bounds, getIconImage(relicLook(r).icon), 22, 22);
    }
    for (let i = 0; i < gameState.monsters.length; i++) {
        const m = gameState.monsters[i];
        if (!m.isAlive || m.stealthed) continue;
        const sx = (m.pos.x - camera.x) * view.unitPx, sy = (m.pos.y - camera.y) * view.unitPx;
        if (seen(sx, sy)) { anyVisible = true; continue; }
        const isThief = m instanceof ThiefMonster;
        const isTomb = m instanceof TombstoneMonster;
        if (isThief || isTomb || m instanceof BossMonster) {
            bounds = bounds || pointerBounds();
            const icon = getIconImage(isThief ? 'sack' : isTomb ? 'tombstone' : 'boss');
            drawEdgePointer(sx, sy, isThief ? POINTER_THIEF_COLOR : isTomb ? POINTER_TOMB_COLOR : POINTER_BOSS_COLOR, bounds, icon, 24, 24);
            continue;
        }
        const d = distanceSq(p, m.pos);
        if (d < nearestD) { nearestD = d; nearest = m; }
    }
    if (anyVisible || !nearest || gameState.betweenWaves) return;
    // 圈裡畫那隻怪本人的小頭像：看得出那個方向來的是什麼
    const sprite = nearest.getCachedSprite(false);
    const k = POINTER_PORTRAIT_BOX / Math.max(nearest.imageWidth, nearest.imageHeight);
    const sx = (nearest.pos.x - camera.x) * view.unitPx, sy = (nearest.pos.y - camera.y) * view.unitPx;
    drawEdgePointer(sx, sy, POINTER_NEAREST_COLOR, bounds || pointerBounds(), sprite, nearest.imageWidth * k, nearest.imageHeight * k);
}

// 標記能放的範圍：避開上方狀態列
function pointerBounds() {
    return {
        left: POINTER_EDGE_PAD, right: view.cssW - POINTER_EDGE_PAD,
        top: hudTop + POINTER_TOP_EXTRA, bottom: view.cssH - POINTER_EDGE_PAD,
    };
}

function drawEdgePointer(sx, sy, color, b, img, iw, ih) {
    const cx = view.cssW / 2, cy = (b.top + b.bottom) / 2;
    const dx = sx - cx, dy = sy - cy;
    const s = Math.min(Math.abs(dx) > 0.01 ? (dx > 0 ? b.right - cx : cx - b.left) / Math.abs(dx) : Infinity,
        Math.abs(dy) > 0.01 ? (dy > 0 ? b.bottom - cy : cy - b.top) / Math.abs(dy) : Infinity);
    const px = cx + dx * s, py = cy + dy * s;
    const ang = Math.atan2(dy, dx);
    const pulse = 1 + 0.08 * Math.sin(worldTime * 1000 / 150);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(pulse, pulse);
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.strokeStyle = TEXT_OUTLINE;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(29, 0); ctx.lineTo(17, -9); ctx.lineTo(17, 9); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(14, 10, 20, 0.85)';
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    if (img) ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
    ctx.restore();
}

// 開戰前最後幾秒在畫面中間跳大數字：只看角落的小字很容易錯過開戰
export const COUNTDOWN_SECONDS = 3;
// 教移動的那段倒數是停住的：不畫大字，不然一個卡住不動的「3」看起來像當掉。
// 有橫幅（撿經驗之類的介紹）時讓給橫幅：兩個疊在同一個位置誰都看不清，上方的波次牌照樣在倒數
function drawCountdown() {
    if (appScreen !== 'playing' || !gameState.betweenWaves || gameState.draftOpen || tutorialHolding() || gameState.banner) return;
    const t = gameState.timeToNextWave;
    if (t <= 0 || t > COUNTDOWN_SECONDS) return;
    const n = Math.ceil(t);
    const elapsed = n - t;
    const scale = 1 + Math.max(0, 0.2 - elapsed) * 3;
    ctx.save();
    ctx.globalAlpha = 1 - Math.max(0, elapsed - 0.75) * 2;
    ctx.translate(view.cssW / 2, view.cssH * BANNER_Y);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawOutlinedText(`第 ${gameState.currentWave + 1} 波`, 0, -64, 20, '#f4ecd8', 700);
    drawOutlinedText(String(n), 0, 0, 96, n === 1 ? '#ff8a65' : '#e9c46a');
    ctx.restore();
}

const BANNER_Y = 0.36;
const BANNER_PORTRAIT_SIZE = 110;
const BANNER_PORTRAIT_MIN = 48;
const BANNER_PORTRAIT_BOTTOM = -40;
const BANNER_PORTRAIT_GLOW = 0.35;
function drawBannerPortrait(look, color) {
    const img = images[look.imageName];
    if (!img) return;
    // 橫拿手機時橫幅上方沒多少空間：縮到不壓到上方的狀態列
    const room = view.cssH * BANNER_Y + BANNER_PORTRAIT_BOTTOM - hudTop;
    const box = Math.max(BANNER_PORTRAIT_MIN, Math.min(BANNER_PORTRAIT_SIZE, room));
    const k = box / Math.max(img.width, img.height);
    const w = img.width * k, h = img.height * k;
    const cy = BANNER_PORTRAIT_BOTTOM - h / 2;
    // 背後一圈牠的代表色光暈，亂軍裡也看得出這是主角
    const glow = ctx.createRadialGradient(0, cy, 0, 0, cy, box * 0.6);
    glow.addColorStop(0, color);
    glow.addColorStop(1, `${color}00`);
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * BANNER_PORTRAIT_GLOW;
    ctx.fillStyle = glow;
    ctx.fillRect(-box * 0.6, cy - box * 0.6, box * 1.2, box * 1.2);
    ctx.globalAlpha = alpha;
    const px = view.dpr / SPRITE_RES;
    const sprite = getSprite(img, w * px, h * px, look.tint, look.tintStrength || 0.45);
    ctx.drawImage(sprite, -w / 2, cy - h / 2, w, h);
}

function drawBanner() {
    const b = gameState.banner;
    if (!b) return;
    const t = b.age || 0;
    const alpha = Math.min(1, t * 4, b.life * 2.5);
    const scale = 1 + Math.max(0, 0.25 - t) * 1.5;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(view.cssW / 2, view.cssH * BANNER_Y);
    ctx.scale(scale, scale);
    // 底下一條淡淡的暗色緞帶，讓大字在亂軍裡也看得清楚
    const ribbon = ctx.createLinearGradient(-view.cssW / 2, 0, view.cssW / 2, 0);
    ribbon.addColorStop(0, 'rgba(14,10,20,0)');
    ribbon.addColorStop(0.5, 'rgba(14,10,20,0.6)');
    ribbon.addColorStop(1, 'rgba(14,10,20,0)');
    ctx.fillStyle = ribbon;
    ctx.fillRect(-view.cssW / 2, -44, view.cssW, b.sub ? 88 : 64);
    // 新威脅：名字上方站著那隻怪本人，名字旁就不再放圖示
    if (b.look) drawBannerPortrait(b.look, b.color);
    drawIconLabel(b.look ? null : (b.icon || null), b.text, 0, 0, 40, b.color);
    if (b.sub) {
        ctx.textAlign = 'center';
        drawOutlinedText(b.sub, 0, 32, 17, '#f4ecd8', 700);
    }
    ctx.restore();
}

// 召喚物按貼圖分組畫：顯示卡畫同一張貼圖可以整批送出，骷髏／眼魔／怨靈交錯著畫、中間又夾血條的話，
// 每換一次就斷一批（3000 隻時這一步卡 25ms，而且跟解析度無關）。召喚物彼此本來就沒有前後順序，分組畫看起來一樣。
// 注意：召喚物不會呼叫自己的 draw()，要加召喚物專屬的畫法得加在這裡
const summonBuckets = new Map();
const summonBucketPool = [];
const visibleSummons = [];
// 大軍擠成一團時，底下被蓋住的召喚物看不到卻照樣要畫：畫面上超過 SUMMON_THIN_START 隻時，
// 每 SUMMON_THIN_CELL 見方只畫一隻（擠成一團看起來還是一整團，小軍隊完全不受影響）
const SUMMON_THIN_START = 400;
const SUMMON_THIN_CELL = 14;
const summonThinCells = new Set();
function drawSummonsBatched() {
    visibleSummons.length = 0;
    summonThinCells.clear();
    let onScreen = 0;
    for (let i = 0; i < gameState.summons.length; i++) if (gameState.summons[i].isAlive && inView(gameState.summons[i].pos)) onScreen++;
    const thin = onScreen > SUMMON_THIN_START;
    for (let i = 0; i < gameState.summons.length; i++) {
        const s = gameState.summons[i];
        if (!s.isAlive || !inView(s.pos)) continue;
        if (thin) {
            const k = Math.floor(s.pos.x / SUMMON_THIN_CELL) * GRID_KEY_STRIDE + Math.floor(s.pos.y / SUMMON_THIN_CELL);
            if (summonThinCells.has(k)) continue;
            summonThinCells.add(k);
        }
        visibleSummons.push(s);
        const spr = s.getCachedSprite(s.facingDirection < 0);
        let arr = summonBuckets.get(spr);
        if (!arr) { arr = summonBucketPool.pop() || []; summonBuckets.set(spr, arr); }
        arr.push(s);
    }
    for (const [spr, arr] of summonBuckets) {
        for (let i = 0; i < arr.length; i++) {
            const s = arr[i];
            const k = s.drawScale || 1;
            const w = s.imageWidth * k, h = s.imageHeight * k;
            ctx.drawImage(spr, s.pos.x - w / 2, s.pos.y - h / 2, w, h);
        }
        arr.length = 0;
        summonBucketPool.push(arr);
    }
    summonBuckets.clear();
    for (let i = 0; i < visibleSummons.length; i++) {
        const s = visibleSummons[i];
        if (s.hitFlash <= 0) continue;
        const k = s.drawScale || 1;
        const w = s.imageWidth * k, h = s.imageHeight * k;
        ctx.globalAlpha = Math.min(1, s.hitFlash / CONFIG.visuals.hitFlashDuration) * 0.85;
        ctx.drawImage(s.getFlashSprite(s.facingDirection < 0), s.pos.x - w / 2, s.pos.y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < visibleSummons.length; i++) visibleSummons[i].drawHealthBar(ctx);
    // 舉盾：還有盾的骷髏胸前掛一面小骨盾，被打掉就不見
    const shieldImg = getIconImage('boneShield');
    if (shieldImg) for (let i = 0; i < visibleSummons.length; i++) {
        const s = visibleSummons[i];
        if (!(s.shield > 0)) continue;
        const k = s.drawScale || 1, sz = BONE_SHIELD_DRAW * k;
        ctx.drawImage(shieldImg, s.pos.x + s.imageWidth * k * 0.12 - sz / 2, s.pos.y - sz * 0.2, sz, sz);
    }
}
// 舉盾的盾畫多大（世界單位，骷髏約 30）
const BONE_SHIELD_DRAW = 13;

export function drawGame() {
    ctx.save();
    if (gameState.shake > 0 && !isWorldFrozen()) {
        drawOffset.x = (Math.random() * 2 - 1) * gameState.shake;
        drawOffset.y = (Math.random() * 2 - 1) * gameState.shake;
    } else {
        drawOffset.x = 0; drawOffset.y = 0;
    }
    const z = view.zoom;
    ctx.setTransform(z, 0, 0, z, (-camera.x + drawOffset.x) * z, (-camera.y + drawOffset.y) * z);
    drawGround();
    drawHazards();
    drawBonePiles();
    drawRelicsGround();
    drawOwnedTombs();
    const groundCls = classDef();
    if (groundCls.drawGround && gameState.player && appScreen !== 'title') groundCls.drawGround(ctx);
    for (let i = 0; i < gameState.orbs.length; i++) if (inView(gameState.orbs[i].pos)) gameState.orbs[i].draw(ctx);

    drawAuraLayer();

    for (let i = 0; i < gameState.monsters.length; i++) {
        const m = gameState.monsters[i];
        if (m.isAlive && (inView(m.pos) || m instanceof BossMonster)) m.draw(ctx);
    }
    drawBossFightWorld();
    drawSummonsBatched();
    drawProjectilesBatched();
    for (let i = 0; i < gameState.monsters.length; i++) {
        const m = gameState.monsters[i];
        if (m.isAlive && m.mark) m.drawMark(ctx);
    }
    drawBurns(ctx);
    drawLobs();
    drawNovaCharge();
    drawBossEntrance();
    drawBossMarks();
    drawWorldFx();
    drawEnemyBolts();
    // 標題畫面上法師是 HTML 立繪，畫布這邊只留地面
    if (gameState.player && gameState.player.isAlive && appScreen !== 'title') gameState.player.draw(ctx);
    drawRelicsTop();

    for (let i = 0; i < gameState.visualEffects.length; i++) {
        if (gameState.visualEffects[i].isAlive) gameState.visualEffects[i].draw(ctx);
    }
    const drawCls = classDef();
    if (drawCls.drawWorld && gameState.player && appScreen !== 'title') drawCls.drawWorld(ctx);
    const ps = gameState.particles;
    for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        if (!inView(p)) continue;
        const k = Math.max(0, p.life / p.maxLife);
        // 越到尾聲越小越淡：火星燒完、煙塵散掉，不是一塊方塊原樣消失
        const s = p.size * SPARK_DRAW_SCALE * (SPARK_END_SIZE + (1 - SPARK_END_SIZE) * k);
        ctx.globalAlpha = Math.min(1, k * 1.5);
        ctx.drawImage(getSparkSprite(p.color), p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    for (const t of gameState.floatTexts) {
        ctx.globalAlpha = Math.min(1, t.life / t.maxLife * 2);
        drawIconLabel(t.icon, t.text, t.x, t.y, t.size, t.color);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    setScreenTransform();
    drawEventOverlay();
    drawFrenzyOverlay();
    drawOvertimeOverlay();
    drawBossEntranceOverlay();
    if (drawCls.drawScreen && gameState.player && appScreen !== 'title') drawCls.drawScreen(ctx);
    drawBossBar();
    drawBossIntro();
    drawOffscreenPointers();
    drawBuffChips();
    drawCountdown();
    drawBanner();
    drawJoystick();
    drawTutorial();
    if (appScreen === 'title') drawTitleWisps();

    if (gameState.hurtFlash > 0) {
        const a = gameState.hurtFlash / CONFIG.visuals.hurtFlashDuration;
        const W = view.cssW, H = view.cssH;
        const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.65);
        g.addColorStop(0, 'rgba(200,0,0,0)');
        g.addColorStop(1, `rgba(200,0,0,${(0.45 * a).toFixed(2)})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
}

