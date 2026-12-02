// 粒子、飄字、畫面震動：戰場上一閃即逝的小回饋
import { CONFIG } from './config.js';
import { gameState, meta } from './state.js';
import { spriteCache } from './view.js';

// ---------- 粒子 / 飄字 / 震動 ----------
// 粒子畫成圓形光點，中心偏白、往外柔和淡出：實心方塊一多就像馬賽克。
// 每種顏色事先畫好一張，畫的時候直接貼：上百顆同時在飛也只是貼圖
const SPARK_PX = 24;
export const SPARK_DRAW_SCALE = 2.2;   // 光點有柔邊，要畫得比 size 大一點，看起來才一樣大
export const SPARK_END_SIZE = 0.35;    // 消失前縮到原本的幾成
const sparkCache = spriteCache();
export function getSparkSprite(color) {
    let c = sparkCache.get(color);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = SPARK_PX;
    const g = c.getContext('2d'), r = SPARK_PX / 2;
    g.fillStyle = color;
    g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fill();
    const hi = g.createRadialGradient(r, r, 0, r, r, r * 0.5);
    hi.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
    hi.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = hi;
    g.fillRect(0, 0, SPARK_PX, SPARK_PX);
    // 邊緣用透明度遮罩淡出：直接把顏色漸層到 transparent，邊緣會混出一圈髒黑
    const mask = g.createRadialGradient(r, r, r * 0.25, r, r, r);
    mask.addColorStop(0, 'rgba(0, 0, 0, 1)');
    mask.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = mask;
    g.fillRect(0, 0, SPARK_PX, SPARK_PX);
    sparkCache.set(color, c);
    return c;
}
// 省電模式：火花粒子與「每隻都會一直放」的特效上限減半。大軍時這兩樣最多，砍一半畫面照樣熱鬧
const SAVER_FX_SHARE = 0.5;
export function particleCap() {
    return meta.powerSaver ? CONFIG.visuals.maxParticles * SAVER_FX_SHARE : CONFIG.visuals.maxParticles;
}
export function ambientEffectCap() {
    return meta.powerSaver ? MAX_AMBIENT_EFFECTS * SAVER_FX_SHARE : MAX_AMBIENT_EFFECTS;
}
export function spawnParticles(x, y, color, count, speed = 80, life = 0.5, size = 2.5) {
    const ps = gameState.particles;
    const cap = particleCap();
    for (let i = 0; i < count && ps.length < cap; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.3 + Math.random() * 0.7);
        ps.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, maxLife: life, color, size: size * (0.6 + Math.random() * 0.6) });
    }
}
export function spawnFloatText(x, y, text, color = '#FFFFFF', size = 14, life = 0.9, icon = null) {
    gameState.floatTexts.push({ x, y, text, color, size, life, maxLife: life, icon });
}

// 脈衝這類「每隻都會一直放」的特效：場上特效太多時就不再加，避免大軍時畫面與效能被淹沒
const MAX_AMBIENT_EFFECTS = 120;
