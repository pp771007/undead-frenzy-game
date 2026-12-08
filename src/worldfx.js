// 世界上的特效（不會傷人，只是好看）：震波、骨刺、地裂、骨片、落葉；首領招式與各職業大招共用
import { gameState, worldTime } from './state.js';
import { ctx } from './view.js';
import { SHAPE_OUTLINE } from './projectiles.js';
import { images } from './classes.js';

export const BOSS_MARK_HOT = 'rgba(255, 235, 238, 0.95)';   // 快落下時邊框變白熱
export const BONE_FILL = '#EFEBE9', BONE_EDGE = '#4E342E';
// ---------- 世界上的特效（不會傷人，只是好看）：首領招式、職業大招共用 ----------
// kind：ring 震波、spikes 骨刺、beam 光束殘影、cone 扇形火焰、slash 弧形刀光、leaves 落葉旋風、sprites 一群圖往外飛（蝙蝠之類）。
// delay：幾秒後才出現（連斬一刀接一刀）
export const WORLD_FX_RING_EASE = 2;   // ring 從 r0 擴到 r1 是二次方減速
export function addWorldFx(f) {
    gameState.worldFx.push({ delay: 0, ...f, max: f.life });
}
export function updateWorldFx(deltaTime) {
    if (!gameState.worldFx.length) return;
    for (const f of gameState.worldFx) {
        if (f.delay > 0) { f.delay -= deltaTime; continue; }
        f.life -= deltaTime;
    }
    gameState.worldFx = gameState.worldFx.filter(f => f.life > 0);
}
// 一叢幾根；每根的半寬（× 骨刺範圍半徑）：太細的話描邊蓋過骨白色，原尺寸看起來是一叢黑草
const SPIKE_COUNT = 5, SPIKE_HALF_WIDTH = 0.15;
const SPIKE_DIRT = 'rgba(62, 39, 35, 0.55)', SPIKE_SHADE = 'rgba(141, 110, 99, 0.5)';
const SPIKE_CRACK = 'rgba(20, 12, 10, 0.75)', SPIKE_STAIN = '#C8B89A';
// 地面裂開：從中心往外幾道折線裂縫，加一圈翻起的土
function drawGroundCracks(x, y, r, seed) {
    ctx.fillStyle = SPIKE_DIRT;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.75, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = SPIKE_CRACK; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
        const a = seed * 1.7 + i * 1.26, len = r * (0.7 + 0.35 * ((i * 0.61 + seed) % 1));
        ctx.lineWidth = 2.2 - i * 0.2;
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let j = 1; j <= 3; j++) {
            const t = j / 3, wob = (j % 2 ? 1 : -1) * 0.25;
            ctx.lineTo(x + Math.cos(a + wob) * len * t, y + Math.sin(a + wob) * len * t * 0.45);
        }
        ctx.stroke();
    }
}
// 一根骨刺 s：{ x, y 底部中心, h 高, w 半寬, lean 往旁邊彎多少（× 高）, barb 有沒有倒鉤, side 倒鉤長在哪一邊（1 右、-1 左） }
const SPIKE_SEGMENTS = 7, SPIKE_BARB_AT = 3;
function drawBoneSpike(s) {
    const tx = s.x + s.lean * s.h, ty = s.y - s.h;
    const at = (t) => ({ x: s.x + s.lean * s.h * t * t, y: s.y - s.h * t });
    const half = (t) => s.w * (1 - t) ** 0.8;
    // 外形：左右兩條邊從底部收到尖端，邊上有一點不規則（老骨頭不是光滑的錐）；倒鉤從柱身往外上方岔出一根短刺
    const barbPts = (x0, y0, dir) => [[x0, y0 + s.w * 0.5], [x0 + dir * s.w * 1.6, y0 - s.w * 1.8], [x0, y0 - s.w * 0.4]];
    const path = () => {
        ctx.beginPath();
        ctx.moveTo(s.x - s.w, s.y);
        for (let i = 1; i < SPIKE_SEGMENTS; i++) {
            const t = i / SPIKE_SEGMENTS, p = at(t), x = p.x - half(t) * (i % 2 ? 0.85 : 1.1);
            if (s.barb && s.side < 0 && i === SPIKE_BARB_AT) for (const [bx, by] of barbPts(x, p.y, -1)) ctx.lineTo(bx, by);
            else ctx.lineTo(x, p.y);
        }
        ctx.lineTo(tx, ty);
        for (let i = SPIKE_SEGMENTS - 1; i >= 1; i--) {
            const t = i / SPIKE_SEGMENTS, p = at(t), x = p.x + half(t) * (i % 2 ? 1.1 : 0.9);
            if (s.barb && s.side > 0 && i === SPIKE_BARB_AT) for (const [bx, by] of barbPts(x, p.y, 1).reverse()) ctx.lineTo(bx, by);
            else ctx.lineTo(x, p.y);
        }
        ctx.lineTo(s.x + s.w, s.y);
        ctx.closePath();
    };
    ctx.lineJoin = 'round';
    path();
    ctx.fillStyle = BONE_FILL; ctx.fill();
    // 背光那一半（右側）
    ctx.save(); ctx.clip();
    ctx.fillStyle = SPIKE_SHADE;
    ctx.beginPath(); ctx.moveTo(s.x + s.w * 0.1, s.y); ctx.quadraticCurveTo(s.x + s.lean * s.h * 0.3, s.y - s.h * 0.5, tx, ty); ctx.lineTo(s.x + s.w * 4, s.y - s.h); ctx.lineTo(s.x + s.w * 4, s.y); ctx.closePath(); ctx.fill();
    ctx.restore();
    path();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
    // 縱向裂紋：順著柱身的兩道細線（不畫橫紋）
    ctx.strokeStyle = SPIKE_CRACK; ctx.lineWidth = 0.8;
    for (const [t0, t1, off] of [[0.12, 0.45, -0.25], [0.5, 0.72, 0.2]]) {
        const a = at(t0), b = at(t1);
        ctx.beginPath(); ctx.moveTo(a.x + off * half(t0), a.y); ctx.lineTo((a.x + b.x) / 2 + off * half(t0) * 0.3, (a.y + b.y) / 2); ctx.lineTo(b.x + off * half(t1), b.y); ctx.stroke();
    }
    // 根部幾片碎骨：骨頭從地裡頂出來時崩下來的
    ctx.fillStyle = SPIKE_STAIN; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
    for (const [dx, dy, sz, rot] of [[-1.5, 0.1, 0.55, 0.6], [1.4, 0.25, 0.45, -0.9], [0.3, 0.45, 0.4, 2.2]]) {
        const cx = s.x + dx * s.w, cy = s.y + dy * s.w, q = sz * s.w;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rot) * q * 1.4, cy + Math.sin(rot) * q * 0.7);
        ctx.lineTo(cx + Math.cos(rot + 2.2) * q, cy + Math.sin(rot + 2.2) * q * 0.7);
        ctx.lineTo(cx + Math.cos(rot + 4) * q * 0.9, cy + Math.sin(rot + 4) * q * 0.7);
        ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // 前面那一圈土蓋住骨頭的根部
    ctx.fillStyle = SPIKE_DIRT;
    ctx.beginPath(); ctx.ellipse(s.x, s.y + s.w * 0.15, s.w * 1.7, s.w * 0.5, 0, 0, Math.PI); ctx.fill();
}
const SHARD_GRAVITY = 420;
// 一團往外炸開的骨片（worldFx 'shards'）：n 根，速度 speed 左右，往上偏一點
export function boneShards(x, y, n, speed, life) {
    const list = [];
    for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = speed * (0.5 + Math.random() * 0.6);
        list.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - speed * 0.5, rot: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 18, len: 6 + Math.random() * 3 });
    }
    addWorldFx({ kind: 'shards', x, y, list, life });
}
const LEAF_FILL = '#9CCC65', LEAF_EDGE = '#33691E';
// 怨氣噴發：地上一圈焦黑的咒紋，中間竄出一叢暗紅怨火（外暗紅、內粉、芯白熱，深色描邊），幾縷怨魂（圓頭、兩個黑眼窩、波浪尾巴）邊扭邊往上飄
const GRUDGE_SCORCH = 'rgba(40, 0, 8, 0.6)', GRUDGE_RUNE = '#B71C1C';
const GRUDGE_FLAME = ['#B71C1C', '#FF5252', '#FFEBEE'], GRUDGE_EDGE = '#3E0008';
const GRUDGE_TONGUES = 7, GRUDGE_SOULS = 3, GRUDGE_SOUL = 'rgba(255, 205, 210, 0.9)', GRUDGE_SOUL_EYE = '#3E0008';
function drawGrudgeTongue(x, y, h, w, lean, col) {
    // 火舌：底部鼓起、往上收窄、尖端甩向一邊（兩側弧度不對稱），不是對稱的尖錐（那是水晶）
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.bezierCurveTo(x - w * 1.7, y - h * 0.35, x - w * 0.1 + lean * 0.5, y - h * 0.6, x + lean, y - h);
    ctx.bezierCurveTo(x + w * 0.7 + lean * 0.4, y - h * 0.62, x + w * 1.7, y - h * 0.3, x + w, y);
    ctx.quadraticCurveTo(x, y + w * 0.6, x - w, y);
    ctx.fillStyle = col; ctx.fill();
}
function drawGrudgeSoul(x, y, s, sway) {
    ctx.beginPath();
    ctx.arc(x, y, s, Math.PI, 0);
    ctx.lineTo(x + s, y + s * 0.9);
    for (let i = 0; i < 3; i++) {
        const x0 = x + s - (i + 0.5) * (2 * s / 3);
        ctx.quadraticCurveTo(x0 + sway * s * 0.4, y + s * (i % 2 ? 1.7 : 1.2), x0 - s / 3, y + s * 0.9);
    }
    ctx.closePath();
    ctx.fillStyle = GRUDGE_SOUL; ctx.fill();
    ctx.strokeStyle = GRUDGE_EDGE; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = GRUDGE_SOUL_EYE;
    for (const ex of [-0.38, 0.38]) { ctx.beginPath(); ctx.ellipse(x + ex * s, y - s * 0.05, s * 0.2, s * 0.3, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.ellipse(x, y + s * 0.5, s * 0.16, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
}
function drawGrudge(f, k) {
    // 地紋：焦黑的地 ＋ 一圈暗紅咒紋（兩圈之間一段段刻痕），噴完慢慢淡掉
    ctx.globalAlpha = 1 - k * k;
    ctx.fillStyle = GRUDGE_SCORCH;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r, f.r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = GRUDGE_RUNE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * 0.92, f.r * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 12; i++) {
        const a = f.seed + i * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(f.x + Math.cos(a) * f.r * 0.7, f.y + Math.sin(a) * f.r * 0.42);
        ctx.lineTo(f.x + Math.cos(a + 0.2) * f.r * 0.86, f.y + Math.sin(a + 0.2) * f.r * 0.52);
        ctx.stroke();
    }
    // 怨火：一下子竄高、再縮回地裡；由後往前畫
    const grow = Math.min(1, k * 6) * (1 - k);
    if (grow > 0.02) {
        const tongues = [];
        for (let i = 0; i < GRUDGE_TONGUES; i++) {
            const a = f.seed + i * 2.4, rr = f.r * 0.6 * ((i * 0.37 + f.seed) % 1);
            tongues.push({ x: f.x + Math.cos(a) * rr, y: f.y + Math.sin(a) * rr * 0.6, h: f.r * 1.8 * grow * (0.55 + 0.45 * ((i * 0.53) % 1)), w: f.r * 0.24, lean: Math.sin(worldTime * 14 + i) * f.r * 0.3 });
        }
        tongues.sort((a, b) => a.y - b.y);
        ctx.globalAlpha = 1;
        for (const t of tongues) {
            ctx.save();
            ctx.lineWidth = 2.5; ctx.strokeStyle = GRUDGE_EDGE;
            drawGrudgeTongue(t.x, t.y, t.h, t.w, t.lean, GRUDGE_FLAME[0]); ctx.stroke();
            drawGrudgeTongue(t.x, t.y, t.h * 0.7, t.w * 0.6, t.lean * 0.7, GRUDGE_FLAME[1]);
            drawGrudgeTongue(t.x, t.y, t.h * 0.35, t.w * 0.3, t.lean * 0.4, GRUDGE_FLAME[2]);
            ctx.restore();
        }
    }
    // 怨魂：噴發之後從地裡飄出來，扭著往上、越飄越淡
    if (k > 0.15) {
        const s = (k - 0.15) / 0.85;
        ctx.globalAlpha = 1 - s;
        for (let i = 0; i < GRUDGE_SOULS; i++) {
            const side = (i - (GRUDGE_SOULS - 1) / 2) * f.r * 0.45;
            const x = f.x + side + Math.sin(worldTime * 6 + i * 2) * f.r * 0.12, y = f.y - f.r * (0.5 + 1.8 * s) - i * f.r * 0.15;
            drawGrudgeSoul(x, y, f.r * 0.22, Math.sin(worldTime * 9 + i));
        }
    }
}
// 獄火（巴風特）：地上燒出一顆發亮的五芒星印記，上面竄起橘黃的火（外暗橘、內亮橘、芯淡黃，深褐描邊）。
// hellfire 是一個圓；hellring 是 r0～r 的一整環（獻祭）
const HELL_SCORCH = 'rgba(30, 8, 0, 0.55)', HELL_SIGIL = '#FF8A65';
const HELL_FLAME = ['#BF360C', '#FF9800', '#FFF3E0'], HELL_EDGE = '#3E1000';
function drawHellTongues(list, grow) {
    list.sort((a, b) => a.y - b.y);
    for (const t of list) {
        const h = t.h * grow, lean = Math.sin(worldTime * 13 + t.ph) * t.w * 0.9;
        if (h < 2) continue;
        ctx.lineWidth = 2.5; ctx.strokeStyle = HELL_EDGE;
        drawGrudgeTongue(t.x, t.y, h, t.w, lean, HELL_FLAME[0]); ctx.stroke();
        drawGrudgeTongue(t.x, t.y, h * 0.68, t.w * 0.6, lean * 0.7, HELL_FLAME[1]);
        drawGrudgeTongue(t.x, t.y, h * 0.34, t.w * 0.3, lean * 0.4, HELL_FLAME[2]);
    }
}
function drawHellfire(f, k) {
    const grow = Math.min(1, k * 6) * (1 - k);
    // 印記：圓圈裡一顆五芒星，剛燒起來最亮、慢慢暗掉
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = HELL_SCORCH;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * 0.9, f.r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = HELL_SIGIL; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * 0.78, f.r * 0.52, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i <= 5; i++) {
        const a = -Math.PI / 2 + i * 2 * Math.PI * 2 / 5, x = f.x + Math.cos(a) * f.r * 0.78, y = f.y + Math.sin(a) * f.r * 0.52;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
    const tongues = [];
    for (let i = 0; i < 6; i++) {
        const a = f.seed + i * 2.4, rr = f.r * 0.55 * ((i * 0.37 + f.seed) % 1);
        tongues.push({ x: f.x + Math.cos(a) * rr, y: f.y + Math.sin(a) * rr * 0.6, h: f.r * 1.7 * (0.55 + 0.45 * ((i * 0.53) % 1)), w: f.r * 0.22, ph: i });
    }
    ctx.globalAlpha = 1;
    drawHellTongues(tongues, grow);
}
function drawHellring(f, k) {
    const grow = Math.min(1, k * 6) * (1 - k), mid = (f.r0 + f.r) / 2, band = f.r - f.r0;
    ctx.globalAlpha = (1 - k) * 0.8;
    ctx.strokeStyle = HELL_SCORCH; ctx.lineWidth = band * 0.6;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, mid, mid, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = HELL_SIGIL; ctx.lineWidth = 2;
    for (const r of [f.r0, f.r]) { ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.stroke(); }
    const n = Math.max(8, Math.round(mid / 9)), tongues = [];
    for (let i = 0; i < n; i++) {
        const a = f.seed + i * Math.PI * 2 / n, rr = f.r0 + band * (0.2 + 0.6 * ((i * 0.618 + f.seed) % 1));
        tongues.push({ x: f.x + Math.cos(a) * rr, y: f.y + Math.sin(a) * rr, h: band * 0.9 * (0.6 + 0.4 * ((i * 0.53) % 1)), w: band * 0.13, ph: i });
    }
    ctx.globalAlpha = 1;
    drawHellTongues(tongues, grow);
}
// 冰墓（死亡騎士）：地上結一片霜，竄出一叢稜角分明的冰晶（左面亮、右面暗、一道白色反光、深藍描邊），最後碎成小冰片
const FROST_PATCH = 'rgba(187, 222, 251, 0.45)', FROST_LIGHT = '#E3F2FD', FROST_DARK = '#64B5F6', FROST_EDGE = '#1A237E';
function drawIceCrystal(x, y, h, w, lean) {
    const tx = x + lean, ty = y - h, sy = y - h * 0.45;
    // 左面（亮）
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.lineTo(x - w * 1.15 + lean * 0.4, sy); ctx.lineTo(tx, ty); ctx.lineTo(x + w * 0.15, y); ctx.closePath();
    ctx.fillStyle = FROST_LIGHT; ctx.fill();
    // 右面（暗）
    ctx.beginPath(); ctx.moveTo(x + w * 0.15, y); ctx.lineTo(tx, ty); ctx.lineTo(x + w * 1.1 + lean * 0.4, sy); ctx.lineTo(x + w, y); ctx.closePath();
    ctx.fillStyle = FROST_DARK; ctx.fill();
    // 外框與中間那道稜
    ctx.strokeStyle = FROST_EDGE; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.lineTo(x - w * 1.15 + lean * 0.4, sy); ctx.lineTo(tx, ty); ctx.lineTo(x + w * 1.1 + lean * 0.4, sy); ctx.lineTo(x + w, y); ctx.closePath(); ctx.stroke();
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + w * 0.15, y); ctx.lineTo(tx, ty); ctx.stroke();
    // 反光
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - w * 0.6 + lean * 0.3, y - h * 0.25); ctx.lineTo(x - w * 0.45 + lean * 0.6, y - h * 0.62); ctx.stroke();
}
function drawFrost(f, k) {
    const grow = Math.min(1, k * 7), melt = k > 0.65 ? (k - 0.65) / 0.35 : 0;
    ctx.globalAlpha = 1 - melt;
    ctx.fillStyle = FROST_PATCH;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * 0.95 * grow, f.r * 0.62 * grow, 0, 0, Math.PI * 2); ctx.fill();
    // 霜面上的裂紋：六道放射線，各分一個小叉
    ctx.strokeStyle = FROST_LIGHT; ctx.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
        const a = f.seed + i * Math.PI / 3, c = Math.cos(a), s = Math.sin(a) * 0.62, L = f.r * 0.85 * grow;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + c * L, f.y + s * L);
        ctx.moveTo(f.x + c * L * 0.6, f.y + s * L * 0.6); ctx.lineTo(f.x + Math.cos(a + 0.6) * L * 0.85, f.y + Math.sin(a + 0.6) * 0.62 * L * 0.85);
        ctx.stroke();
    }
    const list = [];
    for (let i = 0; i < 6; i++) {
        const a = f.seed + i * 2.4, u = (i * 0.37 + f.seed) % 1, rr = f.r * 0.5 * u;
        list.push({ x: f.x + Math.cos(a) * rr, y: f.y + Math.sin(a) * rr * 0.6, h: f.r * (i === 0 ? 1.7 : 0.8 + 0.7 * ((i * 0.53) % 1)), w: f.r * (i === 0 ? 0.2 : 0.14), lean: Math.cos(a) * u * f.r * 0.35 });
    }
    list.sort((a, b) => a.y - b.y);
    for (const c of list) {
        // 融掉時往下沉、同時變淡
        const h = c.h * grow * (1 - melt * 0.5);
        if (h >= 3) drawIceCrystal(c.x, c.y, h, c.w, c.lean * grow);
    }
}
export function drawWorldFx() {
    for (const f of gameState.worldFx) {
        if (f.delay > 0) continue;
        const k = 1 - f.life / f.max;
        ctx.save();
        if (f.kind === 'slash') {
            // 弧形刀光：一刀從起點掃到終點，前端粗、尾端細，白芯＋顏色外框，掃完很快淡掉
            const sweep = Math.min(1, k * 3), fade = k < 0.35 ? 1 : 1 - (k - 0.35) / 0.65;
            const a0 = f.a - f.arc / 2, a1 = a0 + f.arc * sweep;
            ctx.globalAlpha = fade;
            ctx.lineCap = 'round';
            for (const [col, wid] of [[f.color, f.width], [BOSS_MARK_HOT, f.width * 0.4]]) {
                ctx.strokeStyle = col;
                const steps = 8;
                for (let i = 0; i < steps; i++) {
                    const s0 = a0 + (a1 - a0) * i / steps, s1 = a0 + (a1 - a0) * (i + 1) / steps;
                    ctx.lineWidth = wid * (0.25 + 0.75 * (i + 1) / steps);
                    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, s0, s1); ctx.stroke();
                }
            }
        } else if (f.kind === 'leaves') {
            // 落葉繞著中心轉、一邊往外飄
            ctx.globalAlpha = 1 - k * k;
            ctx.fillStyle = LEAF_FILL; ctx.strokeStyle = LEAF_EDGE; ctx.lineWidth = 1.5;
            for (let i = 0; i < f.count; i++) {
                const ang = f.seed + i * Math.PI * 2 / f.count + k * f.spin, rr = f.r * (0.3 + 0.7 * k) * (0.8 + 0.4 * ((i * 0.618) % 1));
                const lx = f.x + Math.cos(ang) * rr, ly = f.y + Math.sin(ang) * rr * 0.7 - k * 20;
                ctx.save(); ctx.translate(lx, ly); ctx.rotate(ang * 2);
                ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(0, -5, 6, 0); ctx.quadraticCurveTo(0, 5, -6, 0); ctx.fill(); ctx.stroke();
                ctx.restore();
            }
        } else if (f.kind === 'sprites') {
            const img = images[f.image];
            if (img) {
                ctx.globalAlpha = 1 - k;
                for (const s of f.list) {
                    const x = f.x + s.vx * k * f.max, y = f.y + s.vy * k * f.max - k * k * 40;
                    const w = f.size * (0.7 + 0.5 * k), h = img.naturalWidth ? w * img.naturalHeight / img.naturalWidth : w;
                    ctx.save(); ctx.translate(x, y); if (s.vx < 0) ctx.scale(-1, 1);
                    ctx.drawImage(img, -w / 2, -h / 2 + Math.sin(worldTime * 25 + s.vx) * 2, w, h);
                    ctx.restore();
                }
            }
        }
        if (f.kind === 'grudge') drawGrudge(f, k);
        if (f.kind === 'hellfire') drawHellfire(f, k);
        if (f.kind === 'hellring') drawHellring(f, k);
        if (f.kind === 'frost') drawFrost(f, k);
        if (f.kind === 'ring') {
            const r = f.r0 + (f.r1 - f.r0) * (1 - Math.pow(1 - k, WORLD_FX_RING_EASE));
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.color;
            ctx.lineWidth = f.width * (1 - k) + 1;
            ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = BOSS_MARK_HOT;
            ctx.lineWidth = Math.max(1, f.width * 0.3 * (1 - k));
            ctx.stroke();
        } else if (f.kind === 'spikes') {
            // 骨刺：地面裂開，竄出一叢細長的骨頭 —— 底部是骨頭關節的兩顆圓頭、柱身微彎帶一根倒鉤、縱向裂紋，再慢慢縮回地裡。
            // 不畫寬底圓錐加橫紋：那是竹筍的樣子。由後往前畫（y 小的先畫），前面的蓋住後面的
            const grow = Math.min(1, k * 5) * (1 - k * 0.6);
            ctx.globalAlpha = 1 - k * k;
            drawGroundCracks(f.x, f.y, f.r, f.seed);
            const spikes = [];
            for (let i = 0; i < SPIKE_COUNT; i++) {
                const ang = f.seed + i * 2.4, rr = f.r * 0.55 * ((i * 0.37 + f.seed) % 1);
                // 往外散開：離中心越遠的越往外彎，整叢像從一個點炸出來
                const out = Math.cos(ang) * ((i * 0.37 + f.seed) % 1) + (i % 2 ? 0.25 : -0.25);
                spikes.push({ x: f.x + Math.cos(ang) * rr, y: f.y + Math.sin(ang) * rr * 0.6, h: f.r * 1.5 * grow * (0.6 + 0.4 * ((i * 0.53) % 1)), lean: out * 0.55, w: f.r * SPIKE_HALF_WIDTH, barb: i % 3 !== 2, side: out >= 0 ? 1 : -1 });
            }
            spikes.sort((a, b) => a.y - b.y);
            for (const s of spikes) if (s.h >= 2) drawBoneSpike(s);
        } else if (f.kind === 'shards') {
            // 骨片四散：一根根小骨頭（兩頭骨節）邊轉邊往外飛，受重力落下再淡掉
            ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
            ctx.fillStyle = BONE_FILL; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
            const t = k * f.max;
            for (const s of f.list) {
                const x = f.x + s.vx * t, y = f.y + s.vy * t + SHARD_GRAVITY * t * t / 2;
                ctx.save(); ctx.translate(x, y); ctx.rotate(s.rot + s.spin * t);
                const L = s.len, R = s.len * 0.32;
                ctx.beginPath();
                ctx.rect(-L, -R * 0.55, L * 2, R * 1.1);
                for (const sx of [-L, L]) for (const sy of [-R * 0.6, R * 0.6]) { ctx.moveTo(sx + R, sy); ctx.arc(sx, sy, R, 0, Math.PI * 2); }
                ctx.fill(); ctx.stroke();
                ctx.restore();
            }
        } else if (f.kind === 'beam') {
            const ex = f.x + f.dx * f.len, ey = f.y + f.dy * f.len;
            ctx.lineCap = 'round';
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.color;
            ctx.lineWidth = f.w * 2 * (1 + k * 0.5);
            ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(ex, ey); ctx.stroke();
            ctx.strokeStyle = BOSS_MARK_HOT;
            ctx.lineWidth = f.w * 0.6 * (1 - k);
            ctx.stroke();
        } else if (f.kind === 'cone') {
            ctx.globalAlpha = 0.55 * (1 - k);
            ctx.fillStyle = f.color;
            ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.arc(f.x, f.y, f.range * (0.7 + 0.3 * k), f.a - f.half, f.a + f.half); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
    }
}
// 首領的彈幕（飛過大軍、只打主角，見 updateEnemyBolts）：給 spread 是朝 base 方向的扇形，沒給是一整圈
