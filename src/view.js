// 畫布與鏡頭：畫在哪、鏡頭在哪、某個點在不在畫面裡（鏡頭怎麼跟、畫布怎麼縮放在 camera.js）

export const canvas = document.getElementById('gameCanvas');
export const ctx = canvas.getContext('2d');
export const view = { cssW: 600, cssH: 400, dpr: 1, unitPx: 1, zoom: 1, w: 600, h: 400 };
export const camera = { x: -300, y: -200 };
// ---------- 貼圖快取：事先畫好、之後重複貼的圖 ----------
// 顯示晶片重置時（Windows 縮小視窗再打開就會遇到）所有畫布都被清成空白：主畫布每格重畫會自己好，
// 快取卻會一直貼空白圖，整個戰場只剩背景色。所以每張快取都登記在這裡，app.js 收到 contextrestored 時全部丟掉，下次要貼時重畫。
// 其他檔不能自己建畫布（eslint.config.js 擋，建置時檢查）；畫布只能從快取拿，拿到的就一定有登記：
//   const cache = spriteCache();
//   let c = cache.get(key); if (c) return c;
//   c = cache.canvas(key, w, h);  …畫在 c 上… return c;
const spriteCaches = [];
class SpriteCache {
    constructor() {
        this.map = new Map();
        spriteCaches.push(this);
    }
    get(key) { return this.map.get(key); }
    // 一張已經存進快取的空白畫布
    canvas(key, w, h) {
        const c = newCanvas(w, h);
        this.map.set(key, c);
        return c;
    }
    // 存的不是單張畫布時（用畫布做成的圖樣、一組畫布）：draw(newCanvas) 回傳要存的東西
    build(key, draw) {
        const v = draw(newCanvas);
        this.map.set(key, v);
        return v;
    }
}
function newCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
}
export function spriteCache() { return new SpriteCache(); }
// 只有一張的快取：回傳一個取圖函式，第一次叫時才畫
export function spriteOnce(draw) {
    const cache = spriteCache();
    return () => cache.get(draw) || cache.build(draw, draw);
}
// 不留著重複貼的畫布不用登記：每次都整張重畫的圖層、畫完就丟的中間步驟。被清空了下次重畫就回來；存起來重複貼的圖不可以用這個
export function scratchCanvas() { return document.createElement('canvas'); }
// 單位身上存著自己的貼圖（entity.js 的 getCachedSprite），世代變了就重抓
export let spriteGeneration = 0;
export function clearSpriteCaches() {
    for (const s of spriteCaches) s.map.clear();
    spriteGeneration++;
}
export const CULL_MARGIN = 80;
export function inView(pos) {
    return pos.x > camera.x - CULL_MARGIN && pos.x < camera.x + view.w + CULL_MARGIN &&
        pos.y > camera.y - CULL_MARGIN && pos.y < camera.y + view.h + CULL_MARGIN;
}
