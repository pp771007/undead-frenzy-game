// 畫布與鏡頭：畫在哪、鏡頭在哪、某個點在不在畫面裡（鏡頭怎麼跟、畫布怎麼縮放在 camera.js）

export const canvas = document.getElementById('gameCanvas');
export const ctx = canvas.getContext('2d');
export const view = { cssW: 600, cssH: 400, dpr: 1, unitPx: 1, zoom: 1, w: 600, h: 400 };
export const camera = { x: -300, y: -200 };
// ---------- 貼圖快取：事先畫好、之後重複貼的圖 ----------
// 顯示晶片重置時（Windows 縮小視窗再打開就會遇到）所有畫布都被清成空白：主畫布每格重畫會自己好，
// 快取卻會一直貼空白圖，整個戰場只剩背景色。所以快取的圖只能在這裡畫：這裡記著每張怎麼畫，
// 等所有畫布都恢復了（每張各自收到 contextrestored，主畫布通常最先），在同一張畫布上重畫。
// 畫布還是同一個物件，存著它的地方（單位身上、特效裡）什麼都不用做。
// 其他檔不能自己建畫布（eslint.config.js 擋，建置時檢查）：
//   const cache = spriteCache();
//   function getX(key) { return cache.get(key) || cache.canvas(key, w, h, (g, c) => { …畫… }); }
// 畫法在重置時會再跑一次：要用的資料在建立當下就算好讓畫法帶著，不要在畫法裡讀「現在」的狀態（目前職業之類）
const painted = [];
function paintCanvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), c);
    // 畫完才登記：畫法裡用到的其他快取圖會排在前面，重畫時先畫好
    painted.push({ c, w, h, draw });
    trackLoss(c);
    return c;
}
// 還沒恢復的畫布在畫什麼都不會留下，所以要等最後一張恢復才重畫
let lostCanvases = 0;
const restoredListeners = [];
function trackLoss(c) {
    c.addEventListener('contextlost', () => { lostCanvases++; });
    c.addEventListener('contextrestored', () => { if (--lostCanvases === 0) redrawSprites(); });
}
trackLoss(canvas);
// 貼圖都重畫好之後通知（停住的畫面要補畫一次）
export function onSpritesRestored(fn) { restoredListeners.push(fn); }
class SpriteCache {
    constructor() { this.map = new Map(); }
    get(key) { return this.map.get(key); }
    canvas(key, w, h, draw) {
        const c = paintCanvas(w, h, draw);
        this.map.set(key, c);
        return c;
    }
}
export function spriteCache() { return new SpriteCache(); }
// 只有一張的快取：回傳一個取圖函式，第一次叫時才畫
export function spriteOnce(w, h, draw) {
    let c = null;
    return () => c || (c = paintCanvas(w, h, draw));
}
// 鋪滿畫面的重複圖樣（地板、星空）：圖塊先畫成「畫面上剛好幾個像素」，在螢幕座標用整數位移 1:1 鋪，不重新取樣。
// 照鏡頭縮放鋪的話，每格整個畫面的每個像素都要內插（420×860 一格約 1 毫秒），1:1 快十倍；
// 代價是圖樣跟著鏡頭以整數像素移動，差不到半個像素看不出來。
// units：一塊在世界裡多大；paint(g, px)：把一塊畫進 px×px 的畫布。回傳 fill(c, sx, sy)：圖塊一角落在螢幕像素 (sx, sy)，
// 鋪滿整個畫布（有 clip 就只鋪 clip 裡）。縮放變了、貼圖重畫了就重畫圖塊
export function screenTiler(units, paint) {
    let pat = null, px = 0;
    const m = new DOMMatrix();
    restoredListeners.push(() => { pat = null; });
    return (c, sx, sy) => {
        const want = Math.max(1, Math.round(units * view.zoom));
        if (!pat || want !== px) {
            const t = scratchCanvas();
            t.width = t.height = want;
            paint(t.getContext('2d'), want);
            pat = c.createPattern(t, 'repeat');
            px = want;
        }
        m.e = ((Math.round(sx) % px) + px) % px;
        m.f = ((Math.round(sy) % px) + px) % px;
        pat.setTransform(m);
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.fillStyle = pat;
        c.fillRect(0, 0, c.canvas.width, c.canvas.height);
        c.restore();
    };
}
// 用一張快取圖鋪成的重複圖樣（地板）：圖樣是建立當下複製一份，來源圖重畫後圖樣要重建
const patternResets = [];
export function patternOnce(w, h, draw, setup) {
    const getTile = spriteOnce(w, h, draw);
    let pattern = null;
    patternResets.push(() => { pattern = null; });
    return () => {
        if (!pattern) {
            pattern = ctx.createPattern(getTile(), 'repeat');
            setup(pattern);
        }
        return pattern;
    };
}
// 貼一張旋轉、縮放過的圖：上百片葉子、蘑菇每片都 save → translate → rotate → restore 很貴（save 要複製整份畫筆狀態），
// 改成直接把「base（呼叫端先 getTransform 取好的矩陣）× 這片的位移、旋轉、縮放」設進去。畫完一批，呼叫端自己 setTransform(base) 回去
export function drawImageAt(c, base, img, x, y, rot, scale, dx, dy, dw, dh) {
    setTransformAt(c, base, x, y, rot, scale);
    c.drawImage(img, dx, dy, dw, dh);
}
// 同上，但只貼圖的左邊 sw 寬那一段（長度會變的東西：先畫好一整條最長的，每次貼需要的長度，不縮放）
export function drawImageSliceAt(c, base, img, x, y, rot, sw, dx, dy, dw, dh) {
    setTransformAt(c, base, x, y, rot, 1);
    c.drawImage(img, 0, 0, sw, img.height, dx, dy, dw, dh);
}
function setTransformAt(c, base, x, y, rot, scale) {
    const cs = Math.cos(rot) * scale, sn = Math.sin(rot) * scale;
    c.setTransform(base.a * cs + base.c * sn, base.b * cs + base.d * sn, base.c * cs - base.a * sn, base.d * cs - base.b * sn, base.a * x + base.c * y + base.e, base.b * x + base.d * y + base.f);
}
// 不留著重複貼的畫布不用登記：每次都整張重畫的圖層、畫完就丟的中間步驟。存起來重複貼的圖不可以用這個
export function scratchCanvas() { return document.createElement('canvas'); }
function redrawSprites() {
    for (const { c, w, h, draw } of painted) {
        c.width = w; c.height = h;   // 設定大小會清空畫布並重設畫筆狀態（位移、透明度、混色模式）
        draw(c.getContext('2d'), c);
    }
    for (const reset of patternResets) reset();
    for (const fn of restoredListeners) fn();
}
export const CULL_MARGIN = 80;
export function inView(pos) {
    return pos.x > camera.x - CULL_MARGIN && pos.x < camera.x + view.w + CULL_MARGIN &&
        pos.y > camera.y - CULL_MARGIN && pos.y < camera.y + view.h + CULL_MARGIN;
}
