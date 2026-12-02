// 飛行物（飛刀、弩箭、箭、血刃、種子）的外形、靈魂光球與掉落
import { getIconImage } from './icons.js';
import { CONFIG, designWave } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq, formatNumberK, normalizeVector, randomInRange } from './util.js';
import { ctx, spriteCache } from './view.js';
import { spawnFloatText } from './fx.js';
import { Sfx } from './sfx.js';
import { devHooks } from './state.js';
import { updateUI } from './hud.js';
import { ABSORB_GLOW_PER_ORB } from './units.js';
import { BOLT_DIRECTIONS, soulShock } from './necro-skills.js';
import { classDef, currencyIcon } from './classes.js';
import { SOUL_SHOCK_EVERY, bl, gainXp } from './blessings.js';
import { getMagnetRadius, stats } from './meta.js';
import { TEXT_OUTLINE } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

// ---------- 有形狀的飛行物（飛刀、弩箭、箭、血刃、種子）----------
// 魔法彈才畫成發光的彗星；實體的東西要看得出是什麼（飛刀是飛刀、箭是箭）。各職業在自己的檔案登記：
// SHAPE_SPRITES.名字 = { len, wid 世界單位（朝右畫的外框）, spin 每秒轉幾圈（0 = 永遠朝飛行方向）, streak 身後的速度線多長, glow 光暈顏色, draw(g) }
// draw 在以中心為原點、朝右、單位是世界單位的座標系裡畫。跟彗星一樣事先轉好 BOLT_DIRECTIONS 個方向，畫的時候直接貼
export const SHAPE_SPRITES = {};
export const SHAPE_OUTLINE = '#1b1424';
const shapeDirSprites = spriteCache();
function getShapeSprite(name, i) {
    let list = shapeDirSprites.get(name);
    if (!list) shapeDirSprites.set(name, list = []);
    if (list[i]) return list[i];
    const S = SHAPE_SPRITES[name], k = BOLT_SPRITE_PX_PER_UNIT;
    const a = i / BOLT_DIRECTIONS * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
    const W = S.len + 4, H = S.wid + 4;
    const c = document.createElement('canvas');
    c.width = Math.ceil((Math.abs(W * cos) + Math.abs(H * sin)) * k);
    c.height = Math.ceil((Math.abs(W * sin) + Math.abs(H * cos)) * k);
    const g = c.getContext('2d');
    g.translate(c.width / 2, c.height / 2);
    g.scale(k, k);
    g.rotate(a);
    g.lineJoin = 'round'; g.lineCap = 'round';
    S.draw(g);
    list[i] = c;
    return c;
}
// angle：飛行方向；seed：轉的起始相位（同一批飛刀不要轉得一模一樣）
export function drawShaped(name, x, y, angle, seed) {
    const S = SHAPE_SPRITES[name], k = BOLT_SPRITE_PX_PER_UNIT;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    if (S.streak) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = S.streakColor || '#FFFFFF';
        ctx.lineWidth = S.wid * 0.45;
        ctx.beginPath(); ctx.moveTo(x - dx * S.len * 0.3, y - dy * S.len * 0.3); ctx.lineTo(x - dx * (S.len * 0.3 + S.streak), y - dy * (S.len * 0.3 + S.streak)); ctx.stroke();
        ctx.restore();
    }
    if (S.glow) {
        const gs = Math.max(S.len, S.wid) * 1.8;
        ctx.globalAlpha = 0.6;
        ctx.drawImage(getGlowSprite(S.glow), x - gs / 2, y - gs / 2, gs, gs);
        ctx.globalAlpha = 1;
    }
    const ang = S.spin ? worldTime * S.spin * Math.PI * 2 + seed : angle;
    const idx = ((Math.round(ang / (Math.PI * 2) * BOLT_DIRECTIONS) % BOLT_DIRECTIONS) + BOLT_DIRECTIONS) % BOLT_DIRECTIONS;
    const sp = getShapeSprite(name, idx), w = sp.width / k, h = sp.height / k;
    ctx.drawImage(sp, x - w / 2, y - h / 2, w, h);
}

// 飛彈的外觀（世界單位）。碰撞照舊用 projectileRadius，這裡只管畫多大
export const BOLT_DRAW_SIZE = 22;
const BOLT_ORB_R = 4.5;
export const BOLT_TAIL_LEN = 20;
const BOLT_TRAIL_COUNT = 4;
export const BOLT_HIT_SPARKS = 4;
export const BOLT_SPRITE_PX_PER_UNIT = 3;
// 誰射的就用誰的顏色：眼魔金黃、法師靈魂青（跟靈魂光球同色）。
// 紅色是警示色，只給玩家判斷危險用（敵人的攻擊、預警圈、低血量）；我方的攻擊、特效、標記都不用紅、粉紅
export const BOLT_STYLES = {
    eye: { glowIn: 'rgba(255, 236, 140, 0.9)', glowMid: 'rgba(255, 196, 0, 0.38)', glowOut: 'rgba(255, 196, 0, 0)', body: '#FFC400', core: '#FFF8E1' },
    soul: { glowIn: 'rgba(214, 251, 251, 0.9)', glowMid: 'rgba(127, 240, 240, 0.38)', glowOut: 'rgba(127, 240, 240, 0)', body: '#7FF0F0', core: '#E8FFFF' },
    // 首領的彈幕：每隻一個顏色，看彈的顏色就知道是誰打的
    plague: { glowIn: 'rgba(204, 255, 144, 0.95)', glowMid: 'rgba(100, 221, 23, 0.45)', glowOut: 'rgba(100, 221, 23, 0)', body: '#64DD17', core: '#F1F8E9' },
    // 血瞳的血彈（敵人的攻擊，照規矩用紅）
    blood: { glowIn: 'rgba(255, 138, 128, 0.95)', glowMid: 'rgba(213, 0, 0, 0.45)', glowOut: 'rgba(213, 0, 0, 0)', body: '#D50000', core: '#FFCDD2' },
    shadow: { glowIn: 'rgba(179, 157, 219, 0.95)', glowMid: 'rgba(98, 0, 234, 0.45)', glowOut: 'rgba(98, 0, 234, 0)', body: '#6200EA', core: '#EDE7F6' },
    lich: { glowIn: 'rgba(234, 128, 252, 0.95)', glowMid: 'rgba(213, 0, 249, 0.45)', glowOut: 'rgba(213, 0, 249, 0)', body: '#D500F9', core: '#F3E5F5' },
    // 骸骨巨像的碎骨：骨白色、外面一圈紫光（巨像的顏色）
    bone: { glowIn: 'rgba(225, 190, 231, 0.95)', glowMid: 'rgba(171, 71, 188, 0.45)', glowOut: 'rgba(171, 71, 188, 0)', body: '#EFEBE9', core: '#FFFFFF' },
    // 腐朽骨龍的骨火：橘色的火星（毒綠留給疫病母巢）
    ember: { glowIn: 'rgba(255, 204, 128, 0.95)', glowMid: 'rgba(255, 109, 0, 0.45)', glowOut: 'rgba(255, 109, 0, 0)', body: '#FF6D00', core: '#FFF3E0' },
};
// 預先畫好一整顆朝右的彗星：拖尾是一串越來越小、越來越淡的光暈（只有光、不帶描邊，疊起來才不會一節一節），
// 最前面是光暈＋描邊彈體。畫面上幾十顆同時飛，每顆每格只貼一張圖
const boltSprites = spriteCache();
export function getBoltSprite(style) {
    if (boltSprites.has(style)) return boltSprites.get(style);
    const S = BOLT_STYLES[style];
    const k = BOLT_SPRITE_PX_PER_UNIT;
    const G = 64, gc = G / 2;
    const glow = document.createElement('canvas');
    glow.width = glow.height = G;
    const gg = glow.getContext('2d');
    const grad = gg.createRadialGradient(gc, gc, 0, gc, gc, gc);
    grad.addColorStop(0, S.glowIn);
    grad.addColorStop(0.45, S.glowMid);
    grad.addColorStop(1, S.glowOut);
    gg.fillStyle = grad;
    gg.fillRect(0, 0, G, G);

    const c = document.createElement('canvas');
    c.width = Math.ceil((BOLT_TAIL_LEN + BOLT_DRAW_SIZE) * k);
    c.height = Math.ceil(BOLT_DRAW_SIZE * k);
    const g = c.getContext('2d');
    const hx = (BOLT_TAIL_LEN + BOLT_DRAW_SIZE / 2) * k, hy = c.height / 2;
    for (let i = BOLT_TRAIL_COUNT; i >= 1; i--) {
        const t = i / (BOLT_TRAIL_COUNT + 1);
        const s = BOLT_DRAW_SIZE * (1 - t * 0.7) * k;
        g.globalAlpha = 0.9 * (1 - t);
        g.drawImage(glow, hx - BOLT_TAIL_LEN * t * k - s / 2, hy - s / 2, s, s);
    }
    g.globalAlpha = 1;
    const D = BOLT_DRAW_SIZE * k;
    g.drawImage(glow, hx - D / 2, hy - D / 2, D, D);
    const r = BOLT_ORB_R * k;
    g.fillStyle = S.body;
    g.strokeStyle = TEXT_OUTLINE;
    g.lineWidth = 1.2 * k;
    g.beginPath(); g.arc(hx, hy, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = S.core;
    g.beginPath(); g.arc(hx, hy, r * 0.55, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.arc(hx - r * 0.3, hy - r * 0.3, r * 0.22, 0, Math.PI * 2); g.fill();
    boltSprites.set(style, c);
    return c;
}


export class SoulOrb {
    // pop：噴得比平常遠、高、晚一點才被吸（金魂竊賊的大噴發，見 THIEF_JACKPOT）；沒給就是一般掉落
    constructor(x, y, value, pop = null) {
        const c = CONFIG.orbs, P = pop || { speedMin: c.popSpeedMin, speedMax: c.popSpeedMax, liftMin: c.popLiftMin, liftMax: c.popLiftMax, hold: c.attractDelay };
        this.pos = { x, y };
        this.hold = P.hold;
        const a = Math.random() * Math.PI * 2;
        const v = randomInRange(P.speedMin, P.speedMax);
        this.vel = { x: Math.cos(a) * v, y: Math.sin(a) * v };
        this.value = value;
        this.size = orbSize(value);
        this.age = 0;
        this.attracted = false;
        this.pullTime = 0;
        this.spin = Math.random() < 0.5 ? -1 : 1;
        this.dist = Infinity;
        // 噴出來時往上彈一下再落地，看起來像「掉出來」
        this.z = 0;
        this.vz = randomInRange(P.liftMin, P.liftMax);
        this.isAlive = true;
    }
    update(deltaTime, player) {
        if (!this.isAlive) return;
        const c = CONFIG.orbs;
        this.age += deltaTime;
        if (this.z > 0 || this.vz > 0) {
            this.vz -= c.gravity * deltaTime;
            this.z += this.vz * deltaTime;
            if (this.z <= 0) { this.z = 0; this.vz = -this.vz * c.bounce; if (this.vz < c.bounceStop) this.vz = 0; }
        }
        const dx = player.pos.x - this.pos.x, dy = player.pos.y - this.pos.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        this.dist = dist;
        const magnet = getMagnetRadius();
        if (dist < magnet) this.attracted = true;
        if (this.attracted && this.age > this.hold) {
            // 一開始帶一點側向速度、越飛越直：繞一小段弧線被吸進去，而不是一條直線
            this.pullTime += deltaTime;
            const swirl = Math.max(0, 1 - this.pullTime * c.swirlDecay) * c.swirl * this.spin;
            const ux = dx / dist, uy = dy / dist;
            const dir = normalizeVector({ x: ux - uy * swirl, y: uy + ux * swirl });
            const sp = c.attractSpeed + this.pullTime * c.attractAccel;
            this.vel.x = dir.x * sp;
            this.vel.y = dir.y * sp;
            this.z *= Math.max(0, 1 - 8 * deltaTime);
            this.vz = 0;
        } else {
            const f = Math.max(0, 1 - c.friction * deltaTime);
            this.vel.x *= f; this.vel.y *= f;
        }
        this.pos.x += this.vel.x * deltaTime;
        this.pos.y += this.vel.y * deltaTime;
        if (this.age > c.attractDelay && dist < player.radius + c.pickupPadding) {
            this.isAlive = false;
            const cls = classDef();
            if (cls.onOrbCollect) cls.onOrbCollect(this.value);
            gainXp(this.value);
            if (this.value >= c.floatTextMinValue) spawnFloatText(player.pos.x, player.pos.y - 20, `+${formatNumberK(this.value)}`, '#80DEEA');
            updateUI();
            player.absorbGlow = Math.min(1.5, player.absorbGlow + ABSORB_GLOW_PER_ORB);
            if (bl('soulShock') && (gameState.soulShockOrbs = (gameState.soulShockOrbs || 0) + 1) >= SOUL_SHOCK_EVERY) {
                gameState.soulShockOrbs = 0;
                soulShock(player.pos);
            }
            Sfx.play('orb');
        }
    }
    draw(ctx) {
        const { body: orbSprite, glow: orbGlowSprite } = getOrbSprites();
        const flying = this.attracted && this.pullTime > 0;
        // 越靠近法師越小，像被吸進身體裡
        const shrink = flying ? Math.max(0.35, Math.min(1, this.dist / 45)) : 1;
        const s = this.size * shrink;
        const x = this.pos.x;
        const bob = flying || this.z > 0 ? 0 : Math.sin(this.age * 5 + this.spin) * 1.5;
        const y = this.pos.y - this.z + bob;
        if (!flying) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
            ctx.beginPath(); ctx.ellipse(x, this.pos.y + s * 0.45, s * 0.35, s * 0.13, 0, 0, Math.PI * 2); ctx.fill();
        }
        if (flying) {
            // 拖尾：沿著來的方向放幾團越來越淡、越來越小的光
            for (let i = 1; i <= ORB_TRAIL_GHOSTS; i++) {
                const k = i * ORB_TRAIL_STEP;
                const gs = s * (1.6 - i * 0.35);
                ctx.globalAlpha = 0.5 - i * 0.15;
                ctx.drawImage(orbGlowSprite, x - this.vel.x * k - gs / 2, y - this.vel.y * k - gs / 2, gs, gs);
            }
            ctx.globalAlpha = 1;
        }
        const pulse = 0.55 + 0.2 * Math.sin(this.age * 7 + this.spin * 2);
        const g = s * 2.2;
        ctx.globalAlpha = pulse;
        ctx.drawImage(orbGlowSprite, x - g / 2, y - g / 2, g, g);
        ctx.globalAlpha = 1;
        ctx.drawImage(orbSprite, x - s / 2, y - s / 2, s, s);
    }
}

// 靈魂光球用自繪的靈魂火焰圖示；先縮成小張貼圖，上百顆一起畫才不會每顆都去縮放向量圖
const ORB_SIZE_BASE = 14;
const ORB_SIZE_PER_VALUE = 1.6;
const ORB_SIZE_BONUS_MAX = 8;
function orbSize(value) { return ORB_SIZE_BASE + Math.min(ORB_SIZE_BONUS_MAX, value * ORB_SIZE_PER_VALUE); }
const ORB_SPRITE_PX = 48;
const ORB_TRAIL_GHOSTS = 3;
const ORB_TRAIL_STEP = 0.014;
const SOUL_ORB_GLOW = [77, 208, 225];
// 每種貨幣圖示一組：{ body 球本體, glow 光暈 }
const orbSprites = spriteCache();
export function getOrbSprites() {
    const iconName = currencyIcon();
    let o = orbSprites.get(iconName);
    if (!o) orbSprites.set(iconName, o = buildOrbSprites(iconName));
    return o;
}
function buildOrbSprites(iconName) {
    const icon = getIconImage(iconName);
    const [cr, cg, cb] = (classDef().currency && classDef().currency.glow) || SOUL_ORB_GLOW;
    const orbSprite = document.createElement('canvas');
    orbSprite.width = orbSprite.height = ORB_SPRITE_PX;
    const g = orbSprite.getContext('2d');
    if (icon) g.drawImage(icon, 0, 0, ORB_SPRITE_PX, ORB_SPRITE_PX);
    else { g.fillStyle = '#E0F7FA'; g.beginPath(); g.arc(ORB_SPRITE_PX / 2, ORB_SPRITE_PX / 2, ORB_SPRITE_PX / 3, 0, Math.PI * 2); g.fill(); }
    const orbGlowSprite = document.createElement('canvas');
    orbGlowSprite.width = orbGlowSprite.height = ORB_SPRITE_PX;
    const gg = orbGlowSprite.getContext('2d');
    const r = ORB_SPRITE_PX / 2;
    const grad = gg.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, `rgba(${Math.min(255, cr + 50)}, ${Math.min(255, cg + 14)}, ${Math.min(255, cb + 9)}, 0.9)`);
    grad.addColorStop(0.4, `rgba(${cr}, ${cg}, ${cb}, 0.35)`);
    grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
    gg.fillStyle = grad;
    gg.fillRect(0, 0, ORB_SPRITE_PX, ORB_SPRITE_PX);
    return { body: orbSprite, glow: orbGlowSprite };
}

// 地上的經驗球最多這麼多顆：波與波之間不會自動收回，邊跑邊打的職業（精靈）不回頭撿的話一局會堆到幾千顆、畫面越來越卡。
// 滿了之後新掉的經驗併進離掉落點最近、還沒被吸的那顆（球跟著變大），經驗一點都不會少。
// 併進最近的、不併進最舊的：最舊的多半在主角早就離開的地方，經驗會越堆越遠、撿不回來
const ORB_FIELD_CAP = 300;
// 一波打完地上還有這麼多顆經驗球，才跳「撿經驗」的提示：剩一兩顆不值得打斷
export const ORB_HINT_MIN = 5;
function mergeIntoNearestOrb(x, y, value) {
    let best = null, bestSq = Infinity;
    for (const o of gameState.orbs) {
        if (!o.isAlive || o.attracted) continue;
        const d = distanceSq(o.pos, { x, y });
        if (d < bestSq) { bestSq = d; best = o; }
    }
    if (!best) return false;
    best.value += value;
    best.size = orbSize(best.value);
    return true;
}
export function dropSouls(x, y, amount, pop = null) {
    if (amount <= 0) return;
    stats().souls += amount;
    devHooks.onSouls?.(amount);
    const n = Math.min(pop ? pop.count : CONFIG.orbs.maxOrbsPerDrop, amount);
    const base = Math.floor(amount / n);
    let rest = amount - base * n;
    for (let i = 0; i < n; i++) {
        const v = base + (rest > 0 ? 1 : 0);
        if (rest > 0) rest--;
        // 大噴發不併進別顆：噴得滿地都是才是重點，超過上限一下子沒關係（很快就被吸走）
        if (!pop && gameState.orbs.length >= ORB_FIELD_CAP && mergeIntoNearestOrb(x, y, v)) continue;
        gameState.orbs.push(new SoulOrb(x, y, v, pop));
    }
}

export function getWaveStatMultiplier(wave) {
    const W = CONFIG.wave, d = designWave(wave);
    const linear = 1
        + W.earlyScalePerWave * Math.min(d - 1, W.earlyWaves - 1)
        + W.scalePerWave * Math.max(0, d - W.earlyWaves)
        + W.lateScalePerWave * Math.max(0, d - W.lateWave);
    return linear * Math.pow(W.expGrowth, Math.max(0, d - W.expStartWave))
        * Math.pow(W.endlessGrowth, Math.max(0, wave - W.finalWave));
}


