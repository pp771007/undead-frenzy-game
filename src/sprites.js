// 縮好尺寸的貼圖快取：受擊閃白、精英金光、腐屍綠、光暈
import { frameNo, gameState } from './state.js';
import { CULL_MARGIN, camera, ctx, spriteCache, view } from './view.js';
import { GRID_KEY_STRIDE } from './spatial.js';
import { TEXT_OUTLINE } from './canvas-text.js';

// ---------- 縮好尺寸的貼圖快取（含受擊閃白、精英金光、腐屍綠） ----------
// 原圖約 500px、畫面上只畫 30~60px；每格即時縮小上千張大圖是召喚物多時最吃效能的地方。
// 依顯示尺寸預先縮一份（乘 SPRITE_RES 留給高解析度螢幕），之後每格直接貼。
export const SPRITE_RES = 2;
// 震畫面的位移；單位直接 setTransform 時要加上它
export const drawOffset = { x: 0, y: 0 };
const scaledCache = spriteCache();
// flipped = 預先畫好朝左的版本：畫的時候不用每隻切換翻轉矩陣（數千隻時那個狀態切換會讓畫布整個卡住）
export function getSprite(img, w, h, tint = null, strength = 0, flipped = false) {
    const cw = Math.max(1, Math.ceil(w * SPRITE_RES)), ch = Math.max(1, Math.ceil(h * SPRITE_RES));
    const key = `${img.src}|${cw}x${ch}|${tint}|${strength}|${flipped}`;
    let c = scaledCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    if (flipped) { g.translate(cw, 0); g.scale(-1, 1); }
    g.drawImage(img, 0, 0, cw, ch);
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (tint) {
        g.globalCompositeOperation = 'source-atop';
        g.globalAlpha = strength;
        g.fillStyle = tint;
        g.fillRect(0, 0, cw, ch);
    }
    scaledCache.set(key, c);
    return c;
}

// 怨靈光環：幾百隻怨靈每格各自產生大面積漸層很貴，同一個半徑畫一次存起來重複貼
const auraCache = spriteCache();
export function getAuraSprite(color, radius, innerRadius) {
    const r = Math.ceil(radius);
    const key = `${color}|${r}`;
    let c = auraCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = r * 2;
    const g = c.getContext('2d');
    const gradient = g.createRadialGradient(r, r, innerRadius, r, r, r);
    gradient.addColorStop(0, color + '00');
    gradient.addColorStop(0.7, color + '70');
    gradient.addColorStop(1, color + '0F');
    g.fillStyle = gradient;
    g.beginPath();
    g.arc(r, r, r, 0, Math.PI * 2);
    g.fill();
    auraCache.set(key, c);
    return c;
}

// 中間實心、往外淡掉的光暈（精英詞綴用）；跟怨靈的中空光環一樣按顏色畫一次存起來
const GLOW_SPRITE_SIZE = 64;
const glowCache = spriteCache();
export function getGlowSprite(color) {
    let c = glowCache.get(color);
    if (c) return c;
    const S = GLOW_SPRITE_SIZE, r = S / 2;
    c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const gradient = g.createRadialGradient(r, r, 0, r, r, r);
    gradient.addColorStop(0, color + 'CC');
    gradient.addColorStop(0.45, color + '55');
    gradient.addColorStop(1, color + '00');
    g.fillStyle = gradient;
    g.fillRect(0, 0, S, S);
    glowCache.set(color, c);
    return c;
}

// 分裂光球、狂暴火星：光暈＋本體事先合成一張，每顆每格只貼一次（精英潮時場上可能有上百隻精英）
const AFFIX_SPRITE_PX = 48;
const affixOrbCache = spriteCache();
export function getAffixOrbSprite(color) {
    let c = affixOrbCache.get(color);
    if (c) return c;
    const S = AFFIX_SPRITE_PX, m = S / 2, r = S / 6;   // 貼的時候是 6 倍球半徑見方
    c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.drawImage(getGlowSprite(color), 0, 0, S, S);
    g.fillStyle = color;
    g.strokeStyle = TEXT_OUTLINE;
    g.lineWidth = r * 0.27;
    g.beginPath(); g.arc(m, m, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath(); g.arc(m - r * 0.3, m - r * 0.3, r * 0.35, 0, Math.PI * 2); g.fill();
    affixOrbCache.set(color, c);
    return c;
}
const emberCache = spriteCache();
export function getEmberSprite(glowColor) {
    let c = emberCache.get(glowColor);
    if (c) return c;
    const S = AFFIX_SPRITE_PX, q = S / 4;   // 貼的時候是 4 倍火星邊長見方，亮點佔中間 1/4
    c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.drawImage(getGlowSprite(glowColor), 0, 0, S, S);
    g.fillStyle = FRENZY_EMBER_COLOR;
    g.fillRect((S - q) / 2, (S - q) / 2, q, q);
    emberCache.set(glowColor, c);
    return c;
}

// 幾百隻怨靈的光環疊在一起，全解析度混色的像素量會讓畫布卡死；
// 光環本來就是模糊漸層，先畫在 1/AURA_LAYER_DIVISOR 解析度的圖層，再一次放大貼上
const AURA_LAYER_DIVISOR = 4;
let auraLayer = null;
export function setAuraLayer(value) { auraLayer = value; }
// 圖層蓋住目前畫面範圍（世界座標），在世界座標下貼回去
// 光環疊在一起看起來就是一整片：每 AURA_DEDUPE_CELL 見方只畫範圍最大的那一個，
// 畫出來的聯集幾乎一樣，但上千隻怨靈擠在一起時要畫的數量有上限（750 隻時原本這一步要 24ms）
const AURA_DEDUPE_CELL = 30;
const auraCells = new Map();
// 光環圖層每 AURA_REFRESH_FRAMES 格才重畫一次，中間照舊貼（圖層多蓋畫面外一圈，鏡頭移動幾格也還蓋得住）
const AURA_REFRESH_FRAMES = 3;
let auraLayerFrame = -Infinity;
let auraLayerHasContent = false;
const auraLayerOrigin = { x: 0, y: 0 };
export function drawAuraLayer() {
    if (!auraLayer || frameNo - auraLayerFrame >= AURA_REFRESH_FRAMES || frameNo < auraLayerFrame) {
        renderAuraLayer();
        auraLayerFrame = frameNo;
    }
    if (!auraLayerHasContent) return;
    ctx.drawImage(auraLayer, auraLayerOrigin.x, auraLayerOrigin.y, auraLayer.width * AURA_LAYER_DIVISOR, auraLayer.height * AURA_LAYER_DIVISOR);
}
function renderAuraLayer() {
    auraCells.clear();
    for (let i = 0; i < gameState.summons.length; i++) {
        const s = gameState.summons[i];
        if (!s.isAlive || s.config.type !== 'Wraith') continue;
        const k = Math.floor(s.pos.x / AURA_DEDUPE_CELL) * GRID_KEY_STRIDE + Math.floor(s.pos.y / AURA_DEDUPE_CELL);
        const cur = auraCells.get(k);
        if (!cur || s.slowRadius > cur.slowRadius) auraCells.set(k, s);
    }
    if (!auraLayer) {
        auraLayer = document.createElement('canvas');
        auraLayer.width = Math.ceil((view.w + CULL_MARGIN * 2) / AURA_LAYER_DIVISOR);
        auraLayer.height = Math.ceil((view.h + CULL_MARGIN * 2) / AURA_LAYER_DIVISOR);
    }
    const g = auraLayer.getContext('2d');
    g.clearRect(0, 0, auraLayer.width, auraLayer.height);
    auraLayerHasContent = auraCells.size > 0;
    if (!auraLayerHasContent) return;
    auraLayerOrigin.x = camera.x - CULL_MARGIN;
    auraLayerOrigin.y = camera.y - CULL_MARGIN;
    const scale = 1 / AURA_LAYER_DIVISOR;
    for (const w of auraCells.values()) w.drawAura(g, scale, auraLayerOrigin.x, auraLayerOrigin.y);
}

export const FRENZY_EMBER_COLOR = '#FFF59D';



