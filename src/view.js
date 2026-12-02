// 畫布與鏡頭：畫在哪、鏡頭在哪、某個點在不在畫面裡（鏡頭怎麼跟、畫布怎麼縮放在 camera.js）

export const canvas = document.getElementById('gameCanvas');
export const ctx = canvas.getContext('2d');
export const view = { cssW: 600, cssH: 400, dpr: 1, unitPx: 1, zoom: 1, w: 600, h: 400 };
export const camera = { x: -300, y: -200 };
// 事先畫好、之後重複貼的小畫布（貼圖快取）一律放在 spriteCache() 建的 Map 裡。
// 顯示晶片重置時（Windows 縮小視窗再打開就會遇到）所有畫布都被清成空白：主畫布每格重畫會自己好，
// 快取卻會一直貼空白圖，整個戰場只剩背景色。app.js 收到 contextrestored 時呼叫 clearSpriteCaches()，下次要貼時重畫
const spriteCaches = [];
export function spriteCache() {
    const m = new Map();
    spriteCaches.push(m);
    return m;
}
// 只有一張的快取：回傳一個取圖函式，第一次叫時才畫
export function spriteOnce(build) {
    const m = spriteCache();
    return () => {
        let c = m.get(build);
        if (!c) m.set(build, c = build());
        return c;
    };
}
// 單位身上存著自己的貼圖（entity.js 的 getCachedSprite），世代變了就重抓
export let spriteGeneration = 0;
export function clearSpriteCaches() {
    for (const m of spriteCaches) m.clear();
    spriteGeneration++;
}
export const CULL_MARGIN = 80;
export function inView(pos) {
    return pos.x > camera.x - CULL_MARGIN && pos.x < camera.x + view.w + CULL_MARGIN &&
        pos.y > camera.y - CULL_MARGIN && pos.y < camera.y + view.h + CULL_MARGIN;
}
