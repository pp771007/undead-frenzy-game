// 主角倒下的演出：戰場停住、主角往後倒地（或踩空掉下去）、畫面褪色變暗、一縷魂飄上去，演完交給呼叫端。
// 首領戰輸了 → 淡出成全黑、回到怪海時從黑淡入（arena.js）；真的死了 → 結算畫面（units.js 的 Player.die）。
// 同動作遊戲的 KO：倒下那一刻世界停住、看得到自己倒下，邏輯上的輸贏當下就定了，畫面多演幾秒。
// 演出期間主角的身體由這裡畫（drawDownedHero），不管邏輯上 isAlive 是什麼：真的死了的主角當下就算死，怪不會再打、紀錄照記
import { gameState } from './state.js';
import { camera, ctx, spriteCache, view } from './view.js';
import { spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

const DOWN = {
    collapse: 0.5,                  // 倒地要多久（越倒越快，像被重力拉下去）
    washFrom: 0.1, washTime: 1.1,   // 褪色從第幾秒開始、花多久褪完
    soulFrom: 0.55, soulTime: 1.9,  // 魂從第幾秒開始飄、飄多久
    fallTime: 1.2,                  // 踩空：轉著縮小掉下去多久
};
const DARKEN = 0.5;                      // 褪完色之後再壓暗多少
const SOUL_RISE = 80, SOUL_SWAY = 6, SOUL_ALPHA = 0.7;
const SOUL_GLOW = '#B2EBF2';             // 魂是淡青白（我方的東西不用紅）
const SOUL_WHITE = '#FFFFFF', SOUL_TINT = 0.35, SOUL_TAIL_FROM = 0.45;
const LANDING_DUST = '#9E9E9E', LANDING_SHAKE = 6;
const FALL_DROP = 60, FALL_SPIN = 2.5;
const BLACK = '#06041a';

// { how: 'down' | 'fall', t, total, fadeOut, wake, hold, done, onDone }
let down = null;
let wakeT = 0, wakeTime = 0;

// 開始演：total 秒後呼叫 onDone；fadeOut 秒 > 0 時最後那段淡出成全黑，wake 秒 > 0 時演完再從黑淡入；
// hold 時演完停在最後那一格（結算畫面後面還是褪色的戰場、躺著的主角），等下一局 resetHeroDown 才收
export function startHeroDown(how, { total, fadeOut = 0, wake = 0, hold = false, onDone }) {
    if (down) return;
    down = { how, t: 0, total, fadeOut, wake, hold, done: false, onDone };
}
// 正在演：戰場整個停住（見 runlog.js 的 updateGame）
export function heroDownActive() { return !!down && !down.done; }
// 畫面上有倒下的主角（正在演，或 hold 停在最後一格）
export function heroDownShown() { return !!down; }
export function resetHeroDown() { down = null; wakeT = 0; }

export function updateHeroDown(deltaTime) {
    if (wakeT > 0) wakeT -= deltaTime;
    if (!down || down.done) return;
    const t0 = down.t;
    down.t += deltaTime;
    const p = gameState.player;
    // 倒地那一下：揚起塵土、畫面一震
    if (down.how === 'down' && p && t0 < DOWN.collapse && down.t >= DOWN.collapse) {
        spawnParticles(p.pos.x, p.pos.y + p.imageHeight * 0.4, LANDING_DUST, 14, 90, 0.6, 3);
        addShake(LANDING_SHAKE);
        Sfx.play('slam');
    }
    if (down.t < down.total) return;
    const { onDone, wake } = down;
    if (down.hold) { down.t = down.total; down.done = true; }
    else down = null;
    if (wake > 0) { wakeT = wakeTime = wake; }
    onDone();
}

// 世界座標：倒下的身體。倒地是以腳為軸往背後倒，踩空是轉著縮小往下掉
export function drawDownedHero() {
    const p = gameState.player;
    if (!down || !p || !p.image) return;
    const w = p.imageWidth * (p.drawScale || 1), h = p.imageHeight * (p.drawScale || 1);
    const spr = p.getCachedSprite(p.facingDirection < 0);
    ctx.save();
    if (down.how === 'down') {
        const tilt = Math.min(1, down.t / DOWN.collapse) ** 2, fx = p.pos.x, fy = p.pos.y + h / 2;
        ctx.translate(fx, fy);
        ctx.rotate(-p.facingDirection * tilt * Math.PI / 2);
        ctx.translate(-fx, -fy);
    } else {
        const s = Math.max(0, 1 - down.t / DOWN.fallTime) ** 1.5;
        ctx.translate(p.pos.x, p.pos.y + (1 - s) * FALL_DROP);
        ctx.rotate((1 - s) * FALL_SPIN);
        ctx.scale(s, s);
        ctx.translate(-p.pos.x, -p.pos.y);
    }
    ctx.drawImage(spr, p.pos.x - w / 2, p.pos.y - h / 2, w, h);
    ctx.restore();
}

// 螢幕座標：整個畫面褪成灰、四周壓暗；魂畫在褪色的上面，才看得出是唯一還有顏色的東西
export function drawHeroDownWash() {
    if (!down) return;
    const e = down.t, W = view.cssW, H = view.cssH;
    const k = Math.min(1, Math.max(0, (e - DOWN.washFrom) / DOWN.washTime));
    if (k > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'saturation';
        ctx.globalAlpha = k;
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
        const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.7);
        g.addColorStop(0, `rgba(6, 4, 20, ${(DARKEN * 0.4 * k).toFixed(3)})`);
        g.addColorStop(1, `rgba(6, 4, 20, ${(DARKEN * 1.6 * k).toFixed(3)})`);
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
    }
    if (down.how === 'down') drawSoul(e);
}
// 魂：主角的剪影帶一圈淡青光，從倒下的身體往上飄、左右輕輕晃、越飄越淡
function drawSoul(e) {
    const s = (e - DOWN.soulFrom) / DOWN.soulTime, p = gameState.player;
    if (s <= 0 || s >= 1 || !p || !p.image) return;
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
// 最上層（蓋過首領血條、橫幅）：要淡出的那種最後幾秒淡出成全黑，演完從黑淡入
export function drawHeroDownFade() {
    const out = down && down.fadeOut > 0 ? Math.min(1, Math.max(0, (down.t - (down.total - down.fadeOut)) / down.fadeOut)) : 0;
    const k = Math.max(out, wakeT > 0 ? wakeT / wakeTime : 0);
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = BLACK;
    ctx.fillRect(0, 0, view.cssW, view.cssH);
    ctx.restore();
}
