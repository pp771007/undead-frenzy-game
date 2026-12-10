// 飛行物（飛刀、弩箭、箭、血刃、種子）的外形、靈魂光球與掉落
import { getIconImage } from './icons.js';
import { CONFIG } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq, formatNumberK, normalizeVector, randomInRange } from './util.js';
import { ctx, scratchCanvas, spriteCache, spriteOnce } from './view.js';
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
// 沿著 edge（spatial.js 的 wavyEdge）描一灘的輪廓：取 BLOB_PTS 點、點跟點之間取中點用二次曲線接（不要折角）；s 是內圈要縮成幾倍
const BLOB_PTS = 36;
export function traceBlob(ctx, c, R, edge, s = 1) {
    const pts = Array.from({ length: BLOB_PTS }, (_, i) => { const a = i / BLOB_PTS * Math.PI * 2, k = s * R * edge(a); return { x: c.x + Math.cos(a) * k, y: c.y + Math.sin(a) * k }; });
    const mid = i => { const p = pts[i % BLOB_PTS], q = pts[(i + 1) % BLOB_PTS]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; };
    ctx.beginPath();
    const m0 = mid(0); ctx.moveTo(m0.x, m0.y);
    for (let i = 1; i <= BLOB_PTS; i++) { const p = pts[i % BLOB_PTS], m = mid(i); ctx.quadraticCurveTo(p.x, p.y, m.x, m.y); }
    ctx.closePath();
}
// 每種飛行物一個快取，鍵是方向編號（每格每顆都要查，不組字串當鍵）
const shapeDirSprites = {};
function getShapeSprite(name, i) {
    const dirs = shapeDirSprites[name] || (shapeDirSprites[name] = spriteCache());
    const c = dirs.get(i);
    if (c) return c;
    const S = SHAPE_SPRITES[name], k = BOLT_SPRITE_PX_PER_UNIT;
    const a = i / BOLT_DIRECTIONS * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
    const W = S.len + 4, H = S.wid + 4;
    return dirs.canvas(i, Math.ceil((Math.abs(W * cos) + Math.abs(H * sin)) * k), Math.ceil((Math.abs(W * sin) + Math.abs(H * cos)) * k), (g, cv) => {
        g.translate(cv.width / 2, cv.height / 2);
        g.scale(k, k);
        g.rotate(a);
        g.lineJoin = 'round'; g.lineCap = 'round';
        S.draw(g);
    });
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
    // 巴風特的獄火：暗紅帶黑芯；死亡騎士的劍氣：冰藍白
    hellfire: { glowIn: 'rgba(255, 171, 145, 0.95)', glowMid: 'rgba(191, 54, 12, 0.5)', glowOut: 'rgba(191, 54, 12, 0)', body: '#DD2C00', core: '#3E0B00' },
    frost: { glowIn: 'rgba(227, 242, 253, 0.95)', glowMid: 'rgba(130, 177, 255, 0.45)', glowOut: 'rgba(130, 177, 255, 0)', body: '#82B1FF', core: '#FFFFFF' },
    // 腐朽骨龍的骨火：橘色的火星（毒綠留給疫病母巢）
    ember: { glowIn: 'rgba(255, 204, 128, 0.95)', glowMid: 'rgba(255, 109, 0, 0.45)', glowOut: 'rgba(255, 109, 0, 0)', body: '#FF6D00', core: '#FFF3E0' },
};
// 預先畫好一整顆朝右的彗星：拖尾是一串越來越小、越來越淡的光暈（只有光、不帶描邊，疊起來才不會一節一節），
// 最前面是光暈＋描邊彈體。畫面上幾十顆同時飛，每顆每格只貼一張圖
const boltSprites = spriteCache();
export function getBoltSprite(style) {
    return boltSprites.get(style) || boltSprites.canvas(style, Math.ceil((BOLT_TAIL_LEN + BOLT_DRAW_SIZE) * BOLT_SPRITE_PX_PER_UNIT), Math.ceil(BOLT_DRAW_SIZE * BOLT_SPRITE_PX_PER_UNIT), (g, c) => drawBolt(g, c, style));
}
function drawBolt(g, c, style) {
    const S = BOLT_STYLES[style];
    const k = BOLT_SPRITE_PX_PER_UNIT;
    const G = 64, gc = G / 2;
    const glow = scratchCanvas();
    glow.width = glow.height = G;
    const gg = glow.getContext('2d');
    const grad = gg.createRadialGradient(gc, gc, 0, gc, gc, gc);
    grad.addColorStop(0, S.glowIn);
    grad.addColorStop(0.45, S.glowMid);
    grad.addColorStop(1, S.glowOut);
    gg.fillStyle = grad;
    gg.fillRect(0, 0, G, G);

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
        const flying = this.attracted && this.pullTime > 0;
        // 越靠近法師越小，像被吸進身體裡
        const shrink = flying ? Math.max(0.35, Math.min(1, this.dist / 45)) : 1;
        const s = this.size * shrink;
        const x = this.pos.x;
        const bob = flying || this.z > 0 ? 0 : Math.sin(this.age * 5 + this.spin) * 1.5;
        const y = this.pos.y - this.z + bob;
        const pulseK = 0.5 + 0.5 * Math.sin(this.age * 7 + this.spin * 2);
        const g = s * ORB_GLOW_SCALE;
        if (!flying) {
            // 躺在地上的（場上常駐幾百顆）：影子、光暈＋本體各貼一張預先畫好的圖，不畫路徑、不切透明度
            ctx.drawImage(getOrbShadow(), x - s * ORB_SHADOW_RX, this.pos.y + s * (ORB_SHADOW_Y - ORB_SHADOW_RY), s * ORB_SHADOW_RX * 2, s * ORB_SHADOW_RY * 2);
            ctx.drawImage(restingOrbSprites()[Math.round(pulseK * (ORB_PULSE_LEVELS - 1))], x - g / 2, y - g / 2, g, g);
            return;
        }
        const orbSprite = getOrbSprite(), orbGlowSprite = getOrbGlow();
        // 拖尾：沿著來的方向放幾團越來越淡、越來越小的光
        for (let i = 1; i <= ORB_TRAIL_GHOSTS; i++) {
            const k = i * ORB_TRAIL_STEP;
            const gs = s * (1.6 - i * 0.35);
            ctx.globalAlpha = 0.5 - i * 0.15;
            ctx.drawImage(orbGlowSprite, x - this.vel.x * k - gs / 2, y - this.vel.y * k - gs / 2, gs, gs);
        }
        ctx.globalAlpha = ORB_PULSE_MIN + (ORB_PULSE_MAX - ORB_PULSE_MIN) * pulseK;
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
// 光暈的呼吸：透明度在 MIN～MAX 之間；躺在地上的球把呼吸分成 ORB_PULSE_LEVELS 檔、每檔預先畫好「光暈＋本體」一張圖
// （一檔差 0.06 的透明度，看不出跳格）。上百顆一起畫時每顆省掉一次路徑填色和兩次透明度切換
const ORB_PULSE_MIN = 0.35, ORB_PULSE_MAX = 0.75, ORB_PULSE_LEVELS = 8;
const ORB_GLOW_SCALE = 2.2;
const ORB_RESTING_PX = Math.ceil(ORB_SPRITE_PX * ORB_GLOW_SCALE);
// 影子：球心下方 ORB_SHADOW_Y 個球寬處的扁橢圓（半寬 RX、半高 RY，以球寬為單位）
const ORB_SHADOW_Y = 0.45, ORB_SHADOW_RX = 0.35, ORB_SHADOW_RY = 0.13, ORB_SHADOW_ALPHA = 0.3;
const ORB_SHADOW_W = 64, ORB_SHADOW_H = Math.round(ORB_SHADOW_W * ORB_SHADOW_RY / ORB_SHADOW_RX);
const getOrbShadow = spriteOnce(ORB_SHADOW_W, ORB_SHADOW_H, g => {
    g.fillStyle = `rgba(0, 0, 0, ${ORB_SHADOW_ALPHA})`;
    g.beginPath(); g.ellipse(ORB_SHADOW_W / 2, ORB_SHADOW_H / 2, ORB_SHADOW_W / 2, ORB_SHADOW_H / 2, 0, 0, Math.PI * 2); g.fill();
});
const orbResting = spriteCache(), orbRestingSets = new Map();
function restingOrbSprites() {
    const icon = currencyIcon();
    let set = orbRestingSets.get(icon);
    if (set) return set;
    // 光暈、本體先取好再登記這幾張：貼圖重畫時照登記順序，它們要先畫好才能被貼進來
    const glow = getOrbGlow(), body = getOrbSprite();
    const P = ORB_RESTING_PX, b = P / ORB_GLOW_SCALE, o = (P - b) / 2;
    set = [];
    for (let i = 0; i < ORB_PULSE_LEVELS; i++) {
        set.push(orbResting.canvas(`${icon}|${i}`, P, P, gc => {
            gc.globalAlpha = ORB_PULSE_MIN + (ORB_PULSE_MAX - ORB_PULSE_MIN) * i / (ORB_PULSE_LEVELS - 1);
            gc.drawImage(glow, 0, 0, P, P);
            gc.globalAlpha = 1;
            gc.drawImage(body, o, o, b, b);
        }));
    }
    orbRestingSets.set(icon, set);
    return set;
}
// 每種貨幣圖示各一張球本體、一張光暈
const orbBodies = spriteCache(), orbGlows = spriteCache();
export function getOrbSprite() {
    const iconName = currencyIcon();
    return orbBodies.get(iconName) || orbBodies.canvas(iconName, ORB_SPRITE_PX, ORB_SPRITE_PX, g => {
        const icon = getIconImage(iconName);
        if (icon) g.drawImage(icon, 0, 0, ORB_SPRITE_PX, ORB_SPRITE_PX);
        else { g.fillStyle = '#E0F7FA'; g.beginPath(); g.arc(ORB_SPRITE_PX / 2, ORB_SPRITE_PX / 2, ORB_SPRITE_PX / 3, 0, Math.PI * 2); g.fill(); }
    });
}
export function getOrbGlow() {
    const iconName = currencyIcon();
    const glow = orbGlows.get(iconName);
    if (glow) return glow;
    // 顏色在這裡先取好：重畫時目前職業可能已經換了
    const [cr, cg, cb] = (classDef().currency && classDef().currency.glow) || SOUL_ORB_GLOW;
    return orbGlows.canvas(iconName, ORB_SPRITE_PX, ORB_SPRITE_PX, g => {
        const r = ORB_SPRITE_PX / 2;
        const grad = g.createRadialGradient(r, r, 0, r, r, r);
        grad.addColorStop(0, `rgba(${Math.min(255, cr + 50)}, ${Math.min(255, cg + 14)}, ${Math.min(255, cb + 9)}, 0.9)`);
        grad.addColorStop(0.4, `rgba(${cr}, ${cg}, ${cb}, 0.35)`);
        grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, ORB_SPRITE_PX, ORB_SPRITE_PX);
    });
}

// 地上的經驗球最多這麼多顆：波與波之間不會自動收回，邊跑邊打的職業（精靈）不回頭撿的話一局會堆到幾千顆、畫面越來越卡。
// 滿了之後騰位子：全地圖還沒被吸的球裡，挑彼此靠得最近的 ORB_MERGE_BATCH 對各併成一顆（併到經驗多的那顆身上），經驗一點都不少、也幾乎不移動。
// 新掉的照常掉在打倒的怪那裡。判準是「挑哪兩顆併」不能跟主角在哪有關：
// 把新掉的併進離掉落點最近的那顆 → 主角走遠後新經驗全被送回舊戰場（專心月光 t98 第 8 局：300 顆離主角 1000～3000、卡在 11 級）；
// 挑離主角最遠那顆併進它的鄰居 → 舊戰場一顆顆併到剩最後一顆時，它最近的鄰居已在主角身邊，整片舊經驗一次跳過去（等於經驗跟著主角走）
// ORB_MERGE_REACH：兩顆離這麼遠就不併（地上幾乎全被吸走、只剩舊戰場一顆跟主角旁邊一顆時，併了就是把經驗搬過去）；
// 找不到夠近的對就讓地上暫時超過上限，被吸走的很快就會消失
const ORB_FIELD_CAP = 300, ORB_MERGE_BATCH = 60, ORB_MERGE_REACH = 240;
// 一波打完地上還有這麼多顆經驗球，才跳「撿經驗」的提示：剩一兩顆不值得打斷
export const ORB_HINT_MIN = 5;
// 一次併一批：每顆找 ORB_MERGE_REACH 內最近的鄰居，照距離由近到遠併，一顆一批只參與一對。
// 找鄰居先把球分進邊長 ORB_MERGE_REACH 的格子、只看周圍 9 格（兩兩比要 9 萬次，一格打倒上百隻、跑十幾批時一格要十幾毫秒）。
// 格子鍵＝格 x × 這個數＋格 y：地圖再大也到不了這麼多格
const ORB_CELL_KEY_STRIDE = 1e6;
function mergeClosestOrbs() {
    const free = gameState.orbs.filter(o => o.isAlive && !o.attracted);
    const C = ORB_MERGE_REACH, cells = new Map(), key = (cx, cy) => cx * ORB_CELL_KEY_STRIDE + cy;
    for (const o of free) {
        const k = key(Math.floor(o.pos.x / C), Math.floor(o.pos.y / C));
        const arr = cells.get(k);
        if (arr) arr.push(o); else cells.set(k, [o]);
    }
    const pairs = [];
    for (const o of free) {
        const cx = Math.floor(o.pos.x / C), cy = Math.floor(o.pos.y / C);
        let best = null, bestSq = C * C;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            const arr = cells.get(key(cx + dx, cy + dy));
            if (arr) for (const q of arr) { if (q === o) continue; const d = distanceSq(o.pos, q.pos); if (d < bestSq) { bestSq = d; best = q; } }
        }
        if (best) pairs.push([bestSq, o, best]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    let left = ORB_MERGE_BATCH;
    const used = new Set();
    for (const [, a, b] of pairs) {
        if (left <= 0) break;
        if (used.has(a) || used.has(b)) continue;
        used.add(a); used.add(b);
        const [into, gone] = a.value >= b.value ? [a, b] : [b, a];
        into.value += gone.value;
        into.size = orbSize(into.value);
        // 吞魂者吐出來、標成不能再吃的經驗，併進別顆之後那顆也不能吃（不然吐出來的經驗會被洗白、再吃再放大吐，見 foes.js 吞魂者）
        if (gone.inedible) into.inedible = true;
        // 不從陣列拿掉：撿經驗觸發的魂震也會打倒怪、走到這裡，那時正在逐顆更新地上的球；標成不在了，這一格結束時一起清
        gone.isAlive = false;
        left--;
    }
    return ORB_MERGE_BATCH - left;
}
// inedible：吞魂者吐出來的，掉下去的當下就標成不能再吃（事後補標的話，同一次掉的前幾顆可能已經被併進能吃的球）
export function dropSouls(x, y, amount, pop = null, inedible = false) {
    // 首領戰裡拿到的東西打完都會還原，所以乾脆不掉經驗：不然打到一半跳出升級選卡，選完又被收回去
    if (amount <= 0 || (gameState.duel && !gameState.duel.final)) return;
    stats().souls += amount;
    devHooks.onSouls?.(amount);
    const n = Math.min(pop ? pop.count : CONFIG.orbs.maxOrbsPerDrop, amount);
    const base = Math.floor(amount / n);
    let rest = amount - base * n;
    // 活著的球數一次掉落只數一次（死掉的球要到這一格結束才清，陣列可能比活的長很多；逐顆數的話一格打倒上百隻要好幾毫秒）。
    // 陣列加上這次的也到不了上限就不用數：活著的不會比陣列長，從陣列長度起算就好
    let alive = pop ? 0 : gameState.orbs.length + n > ORB_FIELD_CAP ? gameState.orbs.filter(o => o.isAlive).length : gameState.orbs.length;
    for (let i = 0; i < n; i++) {
        const v = base + (rest > 0 ? 1 : 0);
        if (rest > 0) rest--;
        // 大噴發不併進別顆：噴得滿地都是才是重點，超過上限一下子沒關係（很快就被吸走）
        if (!pop && alive >= ORB_FIELD_CAP) alive -= mergeClosestOrbs();
        const orb = new SoulOrb(x, y, v, pop);
        if (inedible) orb.inedible = true;
        gameState.orbs.push(orb);
        alive++;
    }
}
