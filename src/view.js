// 畫布與鏡頭：畫在哪、鏡頭在哪、某個點在不在畫面裡（鏡頭怎麼跟、畫布怎麼縮放在 camera.js）

export const canvas = document.getElementById('gameCanvas');
export const ctx = canvas.getContext('2d');
export const view = { cssW: 600, cssH: 400, dpr: 1, unitPx: 1, zoom: 1, w: 600, h: 400 };
export const camera = { x: -300, y: -200 };
export const CULL_MARGIN = 80;
export function inView(pos) {
    return pos.x > camera.x - CULL_MARGIN && pos.x < camera.x + view.w + CULL_MARGIN &&
        pos.y > camera.y - CULL_MARGIN && pos.y < camera.y + view.h + CULL_MARGIN;
}
