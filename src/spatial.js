// 空間格子：找附近的怪／召喚物只查附近幾格；每格錯開重算的時機
import { distanceSq } from './util.js';

// ---------- 空間格子：「找附近的怪 / 召喚物」只查附近格子，不用每隻跟全部比 ----------
// 召喚物上千隻時，每隻跟每隻比對是平方成長；每格開始時把單位分進格子，查詢只看半徑涵蓋的格子。
// 地圖無限延伸，所以格子用雜湊表存（只存有東西的格子）。
const GRID_KEY_OFFSET = 32768;
export const GRID_KEY_STRIDE = 65536;
// 找最近目標時最多往外找幾圈；超過就當作附近沒有
const MAX_NEAREST_RINGS = 40;
// 格子只記單位的中心點，查詢分兩種（格子是方的，兩種都會照距離篩，範圍不會變成方的）：
// forEachTouching(pos, r)：身體碰到半徑 r 的圈的（中心離 pos ≤ r＋牠的半徑）。**招式打到誰一律用這個**：
//   畫出來的形狀（圈、弧、帶子）碰到怪的身體就算，跟引擎的「範圍和碰撞體重疊」同一套；畫法和判定讀同一組數（圓心、半徑、寬度）。
//   不用「中心在形狀裡」：怪的身體明明蓋在畫出來的圈上卻沒挨打，看起來就是畫的≠打的。
//   不是圓的：扇形用 touchesSector；帶子、線段的搜尋半徑給包得住形狀的圓，呼叫端再照形狀判斷、記得加上牠的半徑。
// forEachInRadius(pos, r)：中心離 pos ≤ r 的 —— 只給不畫範圍的規則（找目標、嘲諷、傳染、數附近有幾隻）。
// 怪打我方（預警圈、毒池）照主角和兵的中心算：玩家看自己腳下躲，受擊範圍比身體小一點，跟一般動作遊戲一樣。
// 扇形（圓心 c、朝向單位向量 (ux, uy)、半角 half、半徑 R）碰到牠的身體沒有：
// 中心在扇形的角度裡 → 離圓心 ≤ R＋牠的半徑；在角度外 → 離較近那條邊（圓心到 R 的線段）≤ 牠的半徑
export function touchesSector(c, ux, uy, half, R, m) {
    const dx = m.pos.x - c.x, dy = m.pos.y - c.y, d = Math.hypot(dx, dy), r = m.radius;
    if (d <= r) return true;
    if (half >= Math.PI) return d <= R + r;
    const cross = ux * dy - uy * dx, off = Math.atan2(Math.abs(cross), ux * dx + uy * dy);
    if (off <= half) return d <= R + r;
    // 較近那條邊的方向：朝向往牠那一側轉 half
    const s = cross >= 0 ? 1 : -1, ex = ux * Math.cos(half) - s * uy * Math.sin(half), ey = uy * Math.cos(half) + s * ux * Math.sin(half);
    const t = Math.max(0, Math.min(R, dx * ex + dy * ey));
    return (dx - ex * t) ** 2 + (dy - ey * t) ** 2 <= r * r;
}
// 長方形（從 c 沿單位向量 (ux, uy) 長 L、兩側各寬 half，兩頭平切）碰到牠的身體沒有
export function touchesBand(c, ux, uy, L, half, m) {
    const dx = m.pos.x - c.x, dy = m.pos.y - c.y, along = dx * ux + dy * uy, side = Math.abs(dx * -uy + dy * ux);
    const ax = Math.max(0, -along, along - L), ay = Math.max(0, side - half);
    return ax * ax + ay * ay <= m.radius * m.radius;
}
// 不規則的一灘（毒沼、血沼、瀝青）：往 a 方向的邊緣 = 半徑 × edge(a)。畫的輪廓（projectiles.js 的 traceBlob）和判定都讀同一個 edge。
// wavyEdge(seed, [[頻率, 深度], …])：幾道起伏疊起來、只往內凹（最外緣剛好是半徑），seed 讓每灘形狀不同
export function wavyEdge(seed, waves) {
    return a => { let k = 1; for (let i = 0; i < waves.length; i++) k -= waves[i][1] * (1 + Math.sin(a * waves[i][0] + seed * (i + 1))) / 2; return k; };
}
export function touchesBlob(c, R, edge, m) {
    const dx = m.pos.x - c.x, dy = m.pos.y - c.y;
    return Math.hypot(dx, dy) <= R * edge(Math.atan2(dy, dx)) + m.radius;
}
class SpatialGrid {
    constructor(cell) { this.cell = cell; this.map = new Map(); this.pool = []; this.sharedNearest = new Map(); this.sharedAny = new Map(); this.maxRadius = 0; }
    key(cx, cy) { return (cx + GRID_KEY_OFFSET) * GRID_KEY_STRIDE + (cy + GRID_KEY_OFFSET); }
    cellAt(cx, cy) { return this.map.get(this.key(cx, cy)); }
    rebuild(items) {
        for (const arr of this.map.values()) { arr.length = 0; this.pool.push(arr); }
        this.map.clear();
        this.sharedNearest.clear();
        this.sharedAny.clear();
        this.maxRadius = 0;
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            // 潛行中的單位不放進格子：召喚物找目標、範圍傷害都看不到它（新星直接掃全部怪物，照樣打得到）
            if (!it.isAlive || it.stealthed) continue;
            if (it.radius > this.maxRadius) this.maxRadius = it.radius;
            const k = this.key(this.cx(it.pos.x), this.cy(it.pos.y));
            let arr = this.map.get(k);
            if (!arr) { arr = this.pool.pop() || []; this.map.set(k, arr); }
            arr.push(it);
        }
    }
    cx(x) { return Math.floor(x / this.cell); }
    cy(y) { return Math.floor(y / this.cell); }
    // fn 回傳 true 就提早結束；回傳值表示有沒有提早結束
    forEachTouching(pos, r, fn) {
        return this.forEachInRadius(pos, r + this.maxRadius, it => {
            const reach = r + (it.radius || 0), dx = it.pos.x - pos.x, dy = it.pos.y - pos.y;
            return dx * dx + dy * dy <= reach * reach && fn(it);
        });
    }
    forEachInRadius(pos, r, fn) {
        const x0 = this.cx(pos.x - r), x1 = this.cx(pos.x + r);
        const y0 = this.cy(pos.y - r), y1 = this.cy(pos.y + r), rSq = r * r;
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const cell = this.cellAt(x, y);
                if (!cell) continue;
                for (let i = 0; i < cell.length; i++) {
                    const it = cell[i], dx = it.pos.x - pos.x, dy = it.pos.y - pos.y;
                    if (dx * dx + dy * dy <= rSq && fn(it)) return true;
                }
            }
        }
        return false;
    }
    // 先看自己那一格、再看周圍 8 格；fn 回傳 true 就停。給「擠成一團時只參考最近幾個」用
    forEachNearCenterFirst(pos, fn) {
        const cx = this.cx(pos.x), cy = this.cy(pos.y);
        const scan = (x, y) => {
            const cell = this.cellAt(x, y);
            if (!cell) return false;
            for (let i = 0; i < cell.length; i++) if (fn(cell[i])) return true;
            return false;
        };
        if (scan(cx, cy)) return;
        for (let i = 0; i < NEIGHBOR_OFFSETS.length; i++) {
            if (scan(cx + NEIGHBOR_OFFSETS[i][0], cy + NEIGHBOR_OFFSETS[i][1])) return;
        }
    }
    anyWithin(pos, r) {
        const rSq = r * r;
        return this.forEachInRadius(pos, r, it => it.isAlive && distanceSq(pos, it.pos) <= rSq);
    }
    // 「附近有沒有」的共用版，規則同 nearestShared（怨靈的光環開關用：上百隻擠在同幾格，每隻每格都問一次）
    anyWithinShared(pos, r) {
        const cx = this.cx(pos.x), cy = this.cy(pos.y);
        const k = this.key(cx, cy) * NEAREST_SHARED_RADIUS_SLOTS + (Math.round(r) % NEAREST_SHARED_RADIUS_SLOTS);
        let v = this.sharedAny.get(k);
        if (v === undefined) {
            v = this.anyWithin({ x: (cx + 0.5) * this.cell, y: (cy + 0.5) * this.cell }, r);
            this.sharedAny.set(k, v);
        }
        return v;
    }
    // 同一格裡的單位共用這一格（以格子中心為準）的搜尋結果，每次 rebuild 清空。
    // 上千隻召喚物擠在一起時大家問的幾乎是同一個問題；誤差最多半格的對角線，對「往哪隻怪走」沒有影響
    nearestShared(pos, maxR) {
        const cx = this.cx(pos.x), cy = this.cy(pos.y);
        const k = this.key(cx, cy) * NEAREST_SHARED_RADIUS_SLOTS + (Math.round(maxR) % NEAREST_SHARED_RADIUS_SLOTS);
        if (this.sharedNearest.has(k)) {
            const hit = this.sharedNearest.get(k);
            if (!hit || hit.isAlive) return hit;
        }
        const r = this.nearest({ x: (cx + 0.5) * this.cell, y: (cy + 0.5) * this.cell }, maxR);
        this.sharedNearest.set(k, r);
        return r;
    }
    // 由內往外一圈一圈找；某一圈的格子離 pos 至少 (k-1) 格，已經找到更近的就停
    nearest(pos, maxR = Infinity) {
        const cx = this.cx(pos.x), cy = this.cy(pos.y);
        let best = null, bestSq = maxR === Infinity ? Infinity : maxR * maxR;
        const maxRing = maxR === Infinity ? MAX_NEAREST_RINGS : Math.ceil(maxR / this.cell) + 1;
        const visit = (x, y) => {
            const cell = this.cellAt(x, y);
            if (!cell) return;
            for (let i = 0; i < cell.length; i++) {
                const it = cell[i];
                if (!it.isAlive) continue;
                const d = distanceSq(pos, it.pos);
                if (d < bestSq) { bestSq = d; best = it; }
            }
        };
        for (let k = 0; k <= maxRing; k++) {
            const minDist = (k - 1) * this.cell;
            if (minDist > 0 && minDist * minDist > bestSq) break;
            if (k === 0) { visit(cx, cy); continue; }
            for (let x = cx - k; x <= cx + k; x++) { visit(x, cy - k); visit(x, cy + k); }
            for (let y = cy - k + 1; y <= cy + k - 1; y++) { visit(cx - k, y); visit(cx + k, y); }
        }
        return best;
    }
}
const NEIGHBOR_OFFSETS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
// 怪物找召喚物的搜尋半徑上限（法師死了、距離是無限大時用）
export const MONSTER_SEEK_MAX = 1000;
// nearestShared 的快取鍵 = 格子鍵 × 這個數 + 搜尋半徑：同一格不同半徑的查詢分開存
const NEAREST_SHARED_RADIUS_SLOTS = 1024;
// 召喚物格子邊長要 ≥ 最大推開半徑（怨靈互推 25 × 1.5 = 37.5）
export const GRID_CELL = 40;
// 擠成一團時推開力道早就頂到上限，參考最近這麼多個鄰居就夠；上千隻擠在一起時差別是平方 vs 線性
export const MAX_AVOID_NEIGHBORS = 12;
const WRAITH_GRID_CELL = 75;
export const summonGrid = new SpatialGrid(GRID_CELL);
// 怪物從遠處找召喚物用的粗格子：搜尋半徑動輒幾百，用 40 的細格子一次要查好幾百格（每格畫面兩萬多次查表）
const SUMMON_COARSE_CELL = 160;
export const summonCoarseGrid = new SpatialGrid(SUMMON_COARSE_CELL);
export const monsterGrid = new SpatialGrid(GRID_CELL);
export const wraithGrid = new SpatialGrid(WRAITH_GRID_CELL);

// 上千隻召喚物擠在法師身邊時，就算只查附近格子，每隻附近還是有上百隻；
// 推開方向每隻每 AVOID_RECALC_FRAMES 格才重算一次（各自錯開），其餘沿用，肉眼看不出差別
export const AVOID_RECALC_FRAMES = 3;
let avoidSlotCounter = 0;
// 每隻單位第一次重算時領一個號碼，照號碼錯開在哪一格重算
export function nextAvoidSlot() { return avoidSlotCounter++; }
export const MONSTER_RETARGET_FRAMES = 3;
export const MONSTER_FAR_RETARGET_FRAMES = 12;
export const MONSTER_FAR_DIST = 200;
export const TARGET_SEARCH_FRAMES = 3;

// 眼魔分散火力用：每格開始時統計「每隻怪被幾隻眼魔瞄準」，選目標時查表，不用每隻眼魔掃全部召喚物
export let eyeTargetCounts = new Map();
export function rebuildEyeTargetCounts(summons) {
    eyeTargetCounts = new Map();
    for (let i = 0; i < summons.length; i++) {
        const s = summons[i];
        if (s.isAlive && s.config.type === 'EyeMonster' && s.target && s.target.isAlive) {
            eyeTargetCounts.set(s.target, (eyeTargetCounts.get(s.target) || 0) + 1);
        }
    }
}
