// 畫布上的字：跟 HTML 介面同一套襯線字、深色粗描邊；帶圖示的數字
import { getIconImage } from './icons.js';
import { gameState, meta } from './state.js';
import { ctx } from './view.js';
import { devHooks } from './state.js';

// ---------- 畫布上的字：跟 HTML 介面同一套黑暗奇幻襯線字，深色粗描邊 ----------
export const CANVAS_FONT_FAMILY = '"Noto Serif TC", "Songti TC", "PMingLiU", serif';
export const TEXT_OUTLINE = '#0e0a14';
const TEXT_OUTLINE_MAX = 11;
function canvasFont(size, weight = 900) {
    return `${weight} ${size}px ${CANVAS_FONT_FAMILY}`;
}
export function drawOutlinedText(text, x, y, size, color, weight = 900) {
    text = tidyNumbers(text);
    ctx.font = canvasFont(size, weight);
    ctx.lineJoin = 'round';
    // 大字的描邊要封頂：照比例放大會把數字的內圈整個塗黑
    ctx.lineWidth = Math.min(TEXT_OUTLINE_MAX, Math.max(3, size * 0.22));
    ctx.strokeStyle = TEXT_OUTLINE;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
}
// 圖示＋文字並排置中（或靠左 / 靠右）
// 最後一道：漏網沒經過 formatNumberK 的長小數（3 位以上，一定不是故意的）在顯示前四捨五入。
// 畫布上的字都經過 drawOutlinedText（drawIconLabel 先修一次，量寬度才準），介面文字經過 setTextIfChanged。
// 機器人（tools/playtest.mjs）會把被這裡修掉的原文記下來，看到就回頭補 formatNumberK
export const LONG_DECIMAL = /\d+\.\d{3,}/g;
export function tidyNumbers(text) {
    devHooks.onTidy?.(text);
    return typeof text === 'string' && text.includes('.') ? text.replace(LONG_DECIMAL, n => String(Math.round(Number(n)))) : text;
}
export function drawIconLabel(iconName, text, x, y, size, color, align = 'center') {
    text = tidyNumbers(text);
    const img = iconName ? getIconImage(iconName) : null;
    const iconSize = img ? size * 1.3 : 0;
    const gap = img ? size * 0.3 : 0;
    ctx.font = canvasFont(size);
    const tw = ctx.measureText(text).width;
    const total = iconSize + gap + tw;
    let left = align === 'center' ? x - total / 2 : (align === 'right' ? x - total : x);
    if (img) ctx.drawImage(img, left, y - iconSize * 0.72, iconSize, iconSize);
    ctx.textAlign = 'left';
    drawOutlinedText(text, left + iconSize + gap, y, size, color);
}
// 「減少晃動」：容易看晃動畫面頭暈的人用；留一點震動，打到重擊時還感覺得到
const REDUCED_SHAKE_MULT = 0.25;
export function addShake(amount) {
    if (meta.reduceShake) amount *= REDUCED_SHAKE_MULT;
    gameState.shake = Math.min(14, Math.max(gameState.shake, amount));
}


