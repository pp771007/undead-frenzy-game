// 遊戲圖示：全部手繪向量，風格對齊角色立繪（深色粗描邊、平塗、一點亮部）。
// DOM 用 iconHtml(name) 內嵌；畫布用 getIconImage(name) 取已載好的 Image。
export const ICON_OUTLINE = '#1b1424';
const ICON_SHINE = 'rgba(255,255,255,0.55)';

export function iconSvg(body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="${ICON_OUTLINE}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
}
// 粗線條圖形（爪痕、雪花、磁鐵）：先畫一條粗的深色線當描邊，再疊一條細的彩色線
export function duoStroke(d, color, inner = 6) {
    return `<path d="${d}" stroke-width="${inner + 5}"/><path d="${d}" stroke="${color}" stroke-width="${inner}"/>`;
}
export function shine(cx, cy, rx, ry, rot = -30) {
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${cx} ${cy})" fill="${ICON_SHINE}" stroke="none"/>`;
}
export function starPath(cx, cy, rOut, rIn, points) {
    let d = '';
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 === 0 ? rOut : rIn;
        const a = -Math.PI / 2 + i * Math.PI / points;
        d += `${i === 0 ? 'M' : 'L'}${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)} `;
    }
    return d + 'Z';
}
export const GHOST_PATH = 'M18 52 L18 28 C18 16 24 9 32 9 C40 9 46 16 46 28 L46 52 L41 47 L36 52 L32 47 L28 52 L23 47 Z';
// 小配件：右上角的月亮、太陽（晝夜相關的祝福），以 (x, y) 為中心的閃電
function cornerMoon() { return `<path d="M60 4 C52 4 46 10 46 17 C46 24 52 29 59 28 C54 26 51 21 51 16 C51 10 55 6 60 4 Z" fill="#fff3c4" stroke-width="2.5"/>`; }
function cornerSun() { return `<circle cx="53" cy="13" r="7" fill="#ffca28" stroke-width="2.5"/>${[0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3; return `<path d="M${(53 + Math.cos(a) * 10).toFixed(1)} ${(13 + Math.sin(a) * 10).toFixed(1)} L${(53 + Math.cos(a) * 13).toFixed(1)} ${(13 + Math.sin(a) * 13).toFixed(1)}" stroke="#ffca28" stroke-width="2.5"/>`; }).join('')}`; }
function boltAt(x, y) { return `<path d="M${x + 2} ${y - 14} L${x - 7} ${y + 2} L${x} ${y + 2} L${x - 3} ${y + 14} L${x + 8} ${y - 4} L${x + 1} ${y - 4} L${x + 5} ${y - 14} Z" fill="#fff176" stroke-width="2.5"/>`; }
const HEART_PATH ='M32 54 C12 41 5 28 12 17 C18 9 28 10 32 18 C36 10 46 9 52 17 C59 28 52 41 32 54 Z';

// ---- 零件：弓、箭、槍、弩、劍、飛刀、陷阱、橡實、小怪 ----
// 武器零件畫在自己的座標裡（朝 +x、從 0 開始），用 placeAt 擺到圖上：
// 同一種武器不管朝哪邊、出現在哪張圖示，長相都一樣精緻（木紋亮線、銅箍、刃脊、握把纏布）
const WOOD = '#8d6e63', WOOD_DARK = '#5d4037', STEEL = '#cfd8dc', STEEL_DARK = '#90a4ae', GRIP = '#4e342e', BRASS = '#ffca28';
const EDGE_SHINE = 'rgba(255,255,255,0.5)';
function placeAt(x, y, deg, body) { return `<g transform="translate(${x} ${y}) rotate(${deg.toFixed(1)})">${body}</g>`; }
function degOf(x1, y1, x2, y2) { return Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI; }
function lenOf(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); }
// 桿子：圓頭長條，上緣一道亮線
function rodL(len, w, color) {
    return `<rect x="0" y="${-w / 2}" width="${len.toFixed(1)}" height="${w}" rx="${w / 2}" fill="${color}" stroke-width="2.5"/>`
        + `<path d="M${w / 2} ${(-w / 2 + 1.3).toFixed(1)} L${(len - w / 2).toFixed(1)} ${(-w / 2 + 1.3).toFixed(1)}" stroke="${EDGE_SHINE}" stroke-width="1.2"/>`;
}
// 葉形槍頭：中間一道脊、一道反光；collar = 底部的銅箍（削尖的木樁不要）
function spearHeadL(len, w, fill = STEEL, collar = true) {
    return `<path d="M0 0 C${len * 0.3} ${-w} ${len * 0.62} ${-w * 0.85} ${len} 0 C${len * 0.62} ${w * 0.85} ${len * 0.3} ${w} 0 0 Z" fill="${fill}" stroke-width="2.5"/>`
        + `<path d="M${len * 0.12} 0 L${len * 0.8} 0" stroke="${STEEL_DARK}" stroke-width="1.4"/><path d="M${len * 0.22} ${-w * 0.4} Q${len * 0.45} ${-w * 0.62} ${len * 0.68} ${-w * 0.3}" stroke="${EDGE_SHINE}" stroke-width="1.4"/>`
        + (collar ? `<rect x="-3.5" y="-3.4" width="5" height="6.8" rx="1.2" fill="${BRASS}" stroke-width="2"/>` : '');
}
function spear(x1, y1, x2, y2, head = 16, w = 4.5, headFill = STEEL, collar = true) {
    const L = lenOf(x1, y1, x2, y2);
    return placeAt(x1, y1, degOf(x1, y1, x2, y2), rodL(L - head + 2, w, WOOD) + `<g transform="translate(${(L - head).toFixed(1)} 0)">${spearHeadL(head, head * 0.36, headFill, collar)}</g>`);
}
// 箭：寬刃箭頭（兩邊倒鉤）＋兩片箭羽；尾巴在 (x1,y1)
function arrow(x1, y1, x2, y2, head = STEEL, feather = '#a5d6a7', size = 1) {
    const L = lenOf(x1, y1, x2, y2) / size, hl = 10;
    return placeAt(x1, y1, degOf(x1, y1, x2, y2), `<g transform="scale(${size})">${rodL(L - hl + 1, 3.2, WOOD)}`
        + `<path d="M${L} 0 L${L - hl} -5.5 L${L - hl * 0.75} 0 L${L - hl} 5.5 Z" fill="${head}" stroke-width="2.2"/>`
        + `<path d="M11 0 L8 -6 L0 -6 L2 0 Z M11 0 L8 6 L0 6 L2 0 Z" fill="${feather}" stroke-width="2"/></g>`);
}
// 反曲弓：握把在原點、弓背朝 +x、兩端往前翹，弦在 -x 那側；r = 半長
function bowL(r, wood = WOOD, string = true) {
    const tx = -r * 0.5;
    return (string ? `<path d="M${tx} ${-r} L${tx} ${r}" stroke-width="3"/><path d="M${tx} ${-r} L${tx} ${r}" stroke="#eceff1" stroke-width="1.3"/>` : '')
        + `<path d="M${tx} ${-r} C${r * 0.35} ${-r * 0.62} ${r * 0.35} ${r * 0.62} ${tx} ${r} C${-r * 0.06} ${r * 0.55} ${-r * 0.06} ${-r * 0.55} ${tx} ${-r} Z" fill="${wood}" stroke-width="2.5"/>`
        + `<path d="M${tx} ${-r} l${r * 0.14} ${-r * 0.07} M${tx} ${r} l${r * 0.14} ${r * 0.07}" stroke-width="4.5"/><path d="M${tx} ${-r} l${r * 0.14} ${-r * 0.07} M${tx} ${r} l${r * 0.14} ${r * 0.07}" stroke="${wood}" stroke-width="2"/>`
        + `<rect x="${-r * 0.16}" y="${-r * 0.13}" width="${r * 0.3}" height="${r * 0.26}" rx="1.5" fill="${GRIP}" stroke-width="2"/>`
        + `<path d="M${r * 0.02} ${-r * 0.6} Q${r * 0.13} ${-r * 0.36} ${r * 0.14} ${-r * 0.2}" stroke="${EDGE_SHINE}" stroke-width="1.5"/>`;
}
function bow(cx, cy, r, deg, wood = WOOD) { return placeAt(cx, cy, deg, bowL(r, wood)); }
// 弩：弩身＋橫的弩臂＋扳機＋一支短矢，朝 +x，全長約 48
function crossbow(cx, cy, deg, s = 1, feather = '#90caf9') {
    return placeAt(cx, cy, deg, `<g transform="scale(${s})">`
        + `<path d="M-7 3 C-7 10 -2 11 -1 8" stroke-width="3.5"/>`
        + `<path d="M5 -15 L-4 0 L5 15" stroke-width="3"/><path d="M5 -15 L-4 0 L5 15" stroke="#eceff1" stroke-width="1.3"/>`
        + `<g transform="translate(-20 0)">${rodL(34, 7, WOOD)}</g><path d="M-23 -5 L-13 -3.5 L-13 3.5 L-23 6 Z" fill="${WOOD_DARK}" stroke-width="2.5"/>`
        + `<g transform="translate(12 0)">${bowL(15, '#78909c', false)}</g><rect x="9" y="-4.5" width="6" height="9" rx="1.5" fill="${BRASS}" stroke-width="2"/>`
        + `<g transform="translate(-4 0)">${rodL(22, 2.6, '#a1887f')}</g><path d="M26 0 L18 -4.5 L20 0 L18 4.5 Z" fill="${STEEL}" stroke-width="2"/><path d="M4 0 L1 -4 L-5 -4 L-3 0 Z M4 0 L1 4 L-5 4 L-3 0 Z" fill="${feather}" stroke-width="1.8"/>`
        + `</g>`);
}
// 雙手大劍：配重球、纏布握把、銅護手、有血槽的劍身；朝 +x
function greatswordL(len) {
    return `<circle cx="-3" cy="0" r="3.4" fill="${BRASS}" stroke-width="2.2"/><rect x="-1" y="-2.6" width="12" height="5.2" rx="2" fill="${GRIP}" stroke-width="2.2"/>`
        + `<rect x="10" y="-9" width="4.5" height="18" rx="2" fill="${BRASS}" stroke-width="2.2"/>`
        + `<path d="M14.5 -4.5 L${len - 7} -4.5 L${len} 0 L${len - 7} 4.5 L14.5 4.5 Z" fill="${STEEL}" stroke-width="2.5"/>`
        + `<path d="M17 0 L${len - 9} 0" stroke="${STEEL_DARK}" stroke-width="1.6"/><path d="M17 -2.6 L${len - 10} -2.6" stroke="${EDGE_SHINE}" stroke-width="1.2"/>`;
}
// 羅馬方盾（戰士盾兵那面，同遊戲裡盾擊、格擋畫的盾）：藍底、金邊、金盾心、上下一道盾脊；以盾心為中心、高約 36 × s，rot 轉幾度
function scutumAt(x, y, s, rot = 0) {
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">`
        + `<path d="M-12 -18 C-15.5 -6 -15.5 6 -12 18 L12 18 C15.5 6 15.5 -6 12 -18 Z" fill="#1e88e5" stroke-width="${(3.5 / s).toFixed(1)}"/>`
        + `<path d="M-9 -14.5 C-11.5 -5 -11.5 5 -9 14.5 L9 14.5 C11.5 5 11.5 -5 9 -14.5 Z" stroke="#ffd54f" stroke-width="1.8"/>`
        + `<path d="M0 -14.5 L0 -5.5 M0 5.5 L0 14.5" stroke="#ffd54f" stroke-width="1.8"/>`
        + `<circle cx="0" cy="0" r="5" fill="#ffd54f" stroke-width="2.2"/>${shine(-5.5, -9, 2, 4.5, 10)}</g>`;
}
// 戰士的頭盔（戰士本人）：鋼盔、護頰、藍色羽冠；以盔心為中心
function legionHelmAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})">`
        + `<path d="M-14 -10 C-16 -20 -6 -26 0 -26 C6 -26 16 -20 14 -10 C8 -15 -8 -15 -14 -10 Z" fill="#1e88e5"/>`
        + `<path d="M-14 -6 C-14 -16 14 -16 14 -6 L14 8 L8 14 L6 2 L-6 2 L-8 14 L-14 8 Z" fill="${STEEL}"/>`
        + `<path d="M-14 -4 L14 -4" stroke="${BRASS}" stroke-width="2.5"/><path d="M0 -12 L0 2" stroke="${STEEL_DARK}" stroke-width="2"/>${shine(-7, -9, 3, 1.8)}</g>`;
}
// 飛刀（刺客）：環形柄頭、纏布握把、小護手、單刃；朝 +x
function throwKnifeL(len) {
    return `<circle cx="-2" cy="0" r="3.2" stroke-width="4.5"/><circle cx="-2" cy="0" r="3.2" stroke="${BRASS}" stroke-width="2"/>`
        + `<rect x="1" y="-2.4" width="9" height="4.8" rx="1.5" fill="${GRIP}" stroke-width="2"/><rect x="10" y="-5" width="3" height="10" rx="1" fill="${BRASS}" stroke-width="2"/>`
        + `<path d="M13 -3.6 L${len - 6} -3.2 L${len} 0.6 L${len - 5} 3.8 L13 3.8 Z" fill="${STEEL}" stroke-width="2.3"/><path d="M15 -1.6 L${len - 8} -1.4" stroke="${EDGE_SHINE}" stroke-width="1.3"/>`;
}
// 葉子：朝 +x、長 len，中間一條葉脈
function leafAt(x, y, len, deg, fill = '#66bb6a') {
    const w = len * 0.38;
    return placeAt(x, y, deg, `<path d="M0 0 C${len * 0.25} ${-w} ${len * 0.75} ${-w} ${len} 0 C${len * 0.75} ${w} ${len * 0.25} ${w} 0 0 Z" fill="${fill}" stroke-width="2.4"/>`
        + `<path d="M${len * 0.12} 0 L${len * 0.8} 0" stroke="#c5e1a5" stroke-width="1.4"/><path d="M${len * 0.2} ${-w * 0.35} C${len * 0.35} ${-w * 0.55} ${len * 0.55} ${-w * 0.6} ${len * 0.7} ${-w * 0.45}" stroke="rgba(255,255,255,0.55)" stroke-width="1.2"/>`);
}
// 靴印：前掌＋後跟兩塊，朝 deg 方向走
function footprintAt(x, y, deg, fill = '#a1887f') {
    return placeAt(x, y, deg, `<path d="M-12 -2.5 C-12 -6.5 -5 -6.5 -4.5 -3 L0 -4.5 C6 -8 13 -6.5 13.5 -0.5 C14 5 7 6.5 1 4.5 L-4.5 3 C-5 6.5 -12 6.5 -12 2.5 Z" fill="${fill}" stroke-width="2.4"/>`
        + `<path d="M3 -2.5 L9 -2.5" stroke="#d7ccc8" stroke-width="1.4"/><path d="M-4.5 -3 L-4.5 3" stroke="#6d4c41" stroke-width="1.4"/>`);
}
// 縮小的捕獸夾（跟流派圖示 trapper 同一個長相）
function smallTrap(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="8" rx="15" ry="5" fill="#5d4037" stroke-width="3"/>`
        + `<path d="M-13 7 C-13 -8 13 -8 13 7" stroke-width="7"/><path d="M-13 7 C-13 -8 13 -8 13 7" stroke="#90a4ae" stroke-width="3.5"/>`
        + `${[-7, 0, 7].map(t => `<path d="M${t - 3} ${t === 0 ? -3 : -1} L${t} ${t === 0 ? 4 : 5} L${t + 3} ${t === 0 ? -3 : -1}" fill="#eceff1" stroke-width="1.8"/>`).join('')}`
        + `<circle cx="0" cy="8" r="3.5" fill="#ffcc80" stroke-width="2"/></g>`;
}
// 鐵蒺藜（從上面看，同遊戲裡的 drawCaltrop）：三根貼地的鐵刺、中間朝上的尖刺是一顆菱形
function caltropAt(x, y, s, rot = 0) {
    const spikes = [0, 1, 2].map(i => {
        const a = -Math.PI / 2 + Math.PI / 3 + i * Math.PI * 2 / 3, c = Math.cos(a), sn = Math.sin(a);
        const t = `${(c * 7.5).toFixed(1)} ${(sn * 7.5).toFixed(1)}`, l = `${(-sn * 2.6).toFixed(1)} ${(c * 2.6).toFixed(1)}`, r = `${(sn * 2.6).toFixed(1)} ${(-c * 2.6).toFixed(1)}`;
        return `<path d="M${l} L${t} L${r} Z" fill="#b0bec5" stroke-width="1.4"/><path d="M0 0 L${t} L${r} Z" fill="#607d8b" stroke="none"/>`;
    }).join('');
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${spikes}`
        + `<path d="M0 -3.6 L3 0 L0 2.8 L-3 0 Z" fill="#78909c" stroke-width="1.3"/><path d="M0 -3.6 L-3 0 L0 0.4 Z" fill="#eceff1" stroke="none"/><path d="M0 -3.6 L3 0 L0 0.4 Z" fill="#cfd8dc" stroke="none"/></g>`;
}
// 橡實（德魯伊的種子，跟彈幕 SHAPE_SPRITES.acorn 同色）
function acorn(x, y, s, rot = 0) {
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><ellipse cx="0" cy="3" rx="6" ry="7.5" fill="#a1887f" stroke-width="2.2"/>`
        + `<path d="M-3 4 Q-3 8 0 9" stroke="#d7ccc8" stroke-width="1.4"/>`
        + `<path d="M-7.5 -0.5 C-7.5 -7.5 7.5 -7.5 7.5 -0.5 Z" fill="#5d4037" stroke-width="2.2"/><path d="M-4.5 -3 L4.5 -3" stroke="#8d6e63" stroke-width="1.2"/>`
        + `<path d="M0 -6 C0 -9 2 -11 4 -11" stroke-width="2.4"/><path d="M2 -9 Q8 -13 10 -7 Q6 -6 2 -9 Z" fill="#7cb342" stroke-width="1.8"/></g>`;
}
// 橡葉的形狀（圖示 bladeLeaf 和戰鬥中 druid.js 的飛葉貼圖共用）：oakLeafEdge(t) 是葉柄 t=0 到葉尖 t=1 那裡的半寬佔最寬處幾成 ——
// 兩頭收尖（taper）、邊緣 lobes 個圓圓的裂片（凹進 lobeDepth）。側脈在每個裂片中間、從中脈 veinSpread 倍處斜出去，長到半寬的 veinIn 倍、往葉尖斜 veinLean
export const OAK_LEAF = { lobes: 4, lobeDepth: 0.28, taper: 0.75, veinSpread: 0.92, veinIn: 0.7, veinLean: 0.8 };
export function oakLeafEdge(t) {
    const L = OAK_LEAF;
    return Math.pow(Math.sin(Math.PI * t), L.taper) * (1 - L.lobeDepth + L.lobeDepth * Math.abs(Math.cos(L.lobes * Math.PI * t)));
}
// 飛葉（聖林）的橡葉：下半邊暗一階、中脈與側脈、葉柄；寬是長的 BLADE_LEAF_W 倍
const BLADE_LEAF_W = 0.28, BLADE_LEAF_N = 40;
function bladeLeaf(x, y, len, rot) {
    const half = len * BLADE_LEAF_W, N = BLADE_LEAF_N, x0 = -len / 2, edge = t => half * oakLeafEdge(t);
    const top = Array.from({ length: N + 1 }, (_, i) => `${(x0 + len * i / N).toFixed(1)} ${(-edge(i / N)).toFixed(1)}`);
    const bot = Array.from({ length: N + 1 }, (_, i) => `${(x0 + len * (N - i) / N).toFixed(1)} ${edge((N - i) / N).toFixed(1)}`);
    const d = `M${top.join(' L')} L${bot.join(' L')} Z`, low = `M${x0} 0 L${x0 + len} 0 L${bot.join(' L')} Z`;
    const veins = Array.from({ length: OAK_LEAF.lobes }, (_, i) => (i + 0.5) / OAK_LEAF.lobes).map(t => { const vx = x0 + len * t * OAK_LEAF.veinSpread, e = edge(t) * OAK_LEAF.veinIn; return `M${vx.toFixed(1)} 0 L${(vx + e * OAK_LEAF.veinLean).toFixed(1)} ${(-e).toFixed(1)} M${vx.toFixed(1)} 0 L${(vx + e * OAK_LEAF.veinLean).toFixed(1)} ${e.toFixed(1)}`; }).join(' ');
    return `<g transform="translate(${x} ${y}) rotate(${rot})">`
        + `<path d="M${(x0 - 5).toFixed(1)} 1 L${x0 + 1} 0" stroke-width="4"/><path d="M${(x0 - 5).toFixed(1)} 1 L${x0 + 1} 0" stroke="#6d4c41" stroke-width="1.8"/>`
        + `<path d="${d}" fill="#7cb342" stroke-width="2.4"/>`
        + `<path d="${low}" fill="#558b2f" stroke="none"/><path d="${d}" fill="none" stroke-width="2.4"/>`
        + `<path d="M${x0 + 1} 0 L${(len / 2 - 2).toFixed(1)} 0 ${veins}" stroke="#dcedc8" stroke-width="1.3"/>`
        + `<ellipse cx="${(x0 + len * 0.4).toFixed(1)}" cy="${(-half * 0.45).toFixed(1)}" rx="${(len * 0.11).toFixed(1)}" ry="${(half * 0.16).toFixed(1)}" fill="#fff" opacity="0.5" stroke="none"/></g>`;
}
// 荊棘種子（德魯伊的普攻）：一顆帶米白彎刺的橄欖綠種球。橡樹掉的是橡實（acorn），兩個不要混用
function burrAt(x, y, s) {
    const spikes = Array.from({ length: 10 }, (_, i) => {
        const a = i * Math.PI / 5 + 0.3, c = Math.cos(a), n = Math.sin(a);
        return `<path d="M${(c * 7.5 - n * 2.8).toFixed(1)} ${(n * 7.5 + c * 2.8).toFixed(1)} Q${(c * 11 + n * 0.5).toFixed(1)} ${(n * 11 - c * 0.5).toFixed(1)} ${(c * 14 + n * 2).toFixed(1)} ${(n * 14 - c * 2).toFixed(1)} L${(c * 7.5 + n * 2.8).toFixed(1)} ${(n * 7.5 - c * 2.8).toFixed(1)} Z" fill="#f1ead6" stroke-width="1.8"/>`;
    }).join('');
    return `<g transform="translate(${x} ${y}) scale(${s})">${spikes}<circle r="9" fill="#7d9131" stroke-width="2.4"/>`
        + `<path d="M-6.5 3 A8 8 0 0 0 6.5 3 Q0 5 -6.5 3 Z" fill="#56661f" stroke="none"/>`
        + `<path d="M-4.5 -1.5 L-1.5 1 M1 -4.5 L3.2 -1.6 M-0.5 3.6 L2.6 5.2" stroke="#4a5a1e" stroke-width="1.4"/>`
        + `<ellipse cx="-3.4" cy="-3.6" rx="2.8" ry="1.6" transform="rotate(-35 -3.4 -3.6)" fill="${ICON_SHINE}" stroke="none"/></g>`;
}
// 狼爪印（獵物標記，同遊戲裡怪頭上那顆）
function pawPrintAt(x, y, s, fill) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="3" rx="7" ry="6" fill="${fill}" stroke-width="${(2.4 / s).toFixed(1)}"/>`
        + `${[[-8, -4], [-3, -9], [3, -9], [8, -4]].map(([a, b]) => `<ellipse cx="${a}" cy="${b}" rx="2.7" ry="3.5" fill="${fill}" stroke-width="${(2 / s).toFixed(1)}"/>`).join('')}`
        + `<ellipse cx="0" cy="4.5" rx="3.5" ry="2" fill="#c79a2e" stroke="none"/></g>`;
}
// 頭上轉的暈星星（撲倒、熊抱，同遊戲裡的 drawDazeStars）
function dazeStars(pts) {
    return pts.map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.45, 5)}" fill="#ffe082" stroke-width="1.8"/>`).join('');
}
// 被打的小怪：小幽靈剪影（GHOST_PATH 的中心約在 32,30）
export function foe(x, y, s, fill = '#b39ddb') {
    return `<g transform="translate(${(x - 32 * s).toFixed(1)} ${(y - 30 * s).toFixed(1)}) scale(${s})"><path d="${GHOST_PATH}" fill="${fill}" stroke-width="${(2.5 / s).toFixed(1)}"/>`
        + `<circle cx="26" cy="26" r="3.5" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="38" cy="26" r="3.5" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
// 武僧的拳頭（外功 punchPower 那顆），以拳心 (x,y) 為中心
const FIST_BODY = `<path d="M12 24 C12 16 18 12 24 12 L40 12 C46 12 50 16 50 22 L50 38 C50 48 42 54 32 54 L22 54 C14 54 10 48 10 40 Z" fill="#ffcc80"/><path d="M20 12 L20 28 M30 12 L30 28 M40 12 L40 28" stroke-width="3"/>
        <path d="M14 38 C20 40 34 40 40 36" stroke="#8d6e63" stroke-width="3"/>`;
function fistAt(x, y, s, opacity = 1, fill = '#ffcc80') { return `<g transform="translate(${x} ${y}) scale(${s}) translate(-30 -33)" opacity="${opacity}">${FIST_BODY.replace('#ffcc80', fill)}</g>`; }
// 精靈弓箭手小人（風影那張）：兜帽斗篷、尖耳朵、手上一把弓；fill 是斗篷色，opacity 給風影的半透明
function elfArcherAt(x, y, s, cloak = '#66bb6a', hood = '#43a047', opacity = 1) {
    return `<g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}">`
        + `<path d="M-12 22 L-6 -2 C-5 -6 5 -6 6 -2 L12 22 Z" fill="${cloak}" stroke-width="${(2.6 / s).toFixed(1)}"/>`
        + `<circle cx="0" cy="-10" r="6" fill="#ffe0b2" stroke-width="${(2.4 / s).toFixed(1)}"/>`
        + `<path d="M5 -12 L13 -16 L6 -7 Z" fill="#ffe0b2" stroke-width="${(2 / s).toFixed(1)}"/>`
        + `<path d="M-8 -6 C-10 -18 -4 -22 1 -22 C6 -22 9 -18 8 -12 C4 -16 -3 -16 -8 -6 Z" fill="${hood}" stroke-width="${(2.4 / s).toFixed(1)}"/>`
        + `<path d="M10 -14 C20 -6 20 10 10 18" stroke-width="${(4.6 / s).toFixed(1)}"/><path d="M10 -14 C20 -6 20 10 10 18" stroke="#8d6e63" stroke-width="${(2.4 / s).toFixed(1)}"/>`
        + `<path d="M10 -14 L10 18" stroke="#efebe9" stroke-width="${(1 / s).toFixed(1)}"/></g>`;
}
// 靈狐的頭（掃尾、竄咬共用；同遊戲裡的靈狐：白毛、青色耳內、淡青腮），(x, y) 是 64 格頭像縮放後的左上角
function foxHeadAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M10 22 L14 4 L26 16 L38 16 L50 4 L54 22 C56 34 46 46 32 50 C18 46 8 34 10 22 Z" fill="#f1fbff" stroke-width="6"/>`
        + `<path d="M14 8 L16 16 L22 15 Z M50 8 L48 16 L42 15 Z" fill="#4dd0e1" stroke="none"/>`
        + `<path d="M12 26 C18 36 26 40 32 48 C38 40 46 36 52 26 C46 30 40 32 32 32 C24 32 18 30 12 26 Z" fill="#b2ebf2" stroke-width="5"/>`
        + `<path d="M20 22 C22 20 26 20 28 23 M36 23 C38 20 42 20 44 22" stroke-width="5"/><circle cx="32" cy="38" r="4" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
// 武僧小人（輕功、內功那幾張的同一個人）
function monkAt(x, y, s, opacity = 1) { return `<g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}"><path d="M-9 14 L-9 1 C-9 -6 9 -6 9 1 L9 14 Z" fill="#ffa726"/><circle cx="0" cy="-11" r="6.5" fill="#ffcc80"/></g>`; }
// 殘影、分身：同一個武僧小人，染成輕功的竹青色（分身比殘影深、而且是實心的）
const IMAGE_ROBE = '#c5e1a5', IMAGE_HEAD = '#dcedc8', CLONE_ROBE = '#9ccc65';
// 竹葉（移形換影的旋風）：尖長的葉子、一條葉脈，以 (x, y) 為中心轉 rot 度
function bambooLeaf(x, y, rot, s = 1) { return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M-7.5 0 Q0 -5 7.5 0 Q0 5 -7.5 0 Z" fill="#9ccc65" stroke-width="1.7"/><path d="M-5.5 0 L5.5 0" stroke="#558b2f" stroke-width="1.1"/><ellipse cx="-1.5" cy="-1.4" rx="2.6" ry="0.9" fill="#dcedc8" stroke="none"/></g>`; }
function monkTint(x, y, s, opacity, robe = IMAGE_ROBE) { return `<g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}"><path d="M-9 14 L-9 1 C-9 -6 9 -6 9 1 L9 14 Z" fill="${robe}"/><circle cx="0" cy="-11" r="6.5" fill="${IMAGE_HEAD}"/></g>`; }
// 被打飛的小怪：身後三道速度線（dx, dy：飛的方向，長度 1）
function flungFoe(x, y, s, dx, dy, fill = '#b39ddb') {
    const R = 15 * s, L = 11, px = -dy, py = dx;
    const d = [-1, 0, 1].map(o => {
        const ox = px * o * R * 0.6, oy = py * o * R * 0.6;
        return `M${(x - dx * R + ox).toFixed(1)} ${(y - dy * R + oy).toFixed(1)} L${(x - dx * (R + L) + ox).toFixed(1)} ${(y - dy * (R + L) + oy).toFixed(1)}`;
    }).join(' ');
    return duoStroke(d, '#ffe0b2', 2) + foe(x, y, s, fill);
}
// 氣功的掌：跟遊戲裡氣功波那隻青色大手掌同一個樣子（張開、掌心朝外、掌紋），以掌心 (x, y) 為中心；
// 畫的時候指尖朝上，rot 轉幾度（90 = 指尖朝右）
const QI_FINGERS = [[-10.5, -25, 6], [-3.5, -31, 6.4], [3.5, -30, 6.2], [10.5, -23, 5.6]];
const QI_PALM_PATH = 'M-13 -8 L13 -8 L13.5 8 Q13 18 6 22 L-6 22 Q-13 18 -13.5 8 Z';
export function qiPalm(x, y, s, rot = 0, opacity = 1) {
    const digits = (pad, col) => QI_FINGERS.map(([fx, top, w]) => `<path d="M${fx} -4 L${fx} ${top}" stroke="${col}" stroke-width="${w + pad}"/>`).join('')
        + `<path d="M-11 9 L-21 -5" stroke="${col}" stroke-width="${6.6 + pad}"/>`;
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" opacity="${opacity}">${digits(4, ICON_OUTLINE)}<path d="${QI_PALM_PATH}" stroke-width="4"/>`
        + `${digits(0, '#80deea')}<path d="${QI_PALM_PATH}" fill="#80deea" stroke="none"/><ellipse cx="2" cy="4" rx="8" ry="11" fill="#e0f7fa" stroke="none"/>`
        + `<path d="M13 -1 Q4 0 -4 -7 M-10 -1 Q0 2 11 6 M-10 -2 Q-4 8 -5 20" stroke="#00838f" stroke-width="1.8"/>${shine(6, -2, 2.4, 5.5, 15)}</g>`;
}
// 祥雲捲：一條尾巴接一圈往內收的螺旋（氣功專用的形狀，同遊戲裡出掌、爆勁的雲捲）；a：螺旋從哪個角度開始，dir：轉的方向
function cloudCurl(x, y, s, a, dir, color = '#e0f7fa', w = 2.6) {
    const sx = x + Math.cos(a) * s, sy = y + Math.sin(a) * s, tx = -Math.sin(a) * dir, ty = Math.cos(a) * dir;
    let d = `M${(sx - tx * s * 1.6).toFixed(1)} ${(sy - ty * s * 1.6).toFixed(1)}`;
    for (let i = 0; i <= 14; i++) {
        const t = i / 14, ang = a + dir * t * Math.PI * 1.5, r = s * (1 - t * 0.72);
        d += ` L${(x + Math.cos(ang) * r).toFixed(1)} ${(y + Math.sin(ang) * r).toFixed(1)}`;
    }
    return duoStroke(d, color, w);
}

// 八卦（蓄勁）：外環、八個卦象、中間太極，同遊戲裡蓄氣時腳下那一面
const TRIGRAM_BARS = [[1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]];
function bagua(x, y, s) {
    const bars = TRIGRAM_BARS.map((tri, i) => `<g transform="rotate(${i * 45})">${tri.map((yang, j) => {
        const d = -(16.5 + j * 4.5), h = 5 + j;
        return yang ? `M${-h} ${d} L${h} ${d}` : `M${-h} ${d} L-1.6 ${d} M1.6 ${d} L${h} ${d}`;
    }).map(p => `<path d="${p}" stroke-width="4.2" stroke-linecap="butt"/><path d="${p}" stroke="#e0f7fa" stroke-width="2.2" stroke-linecap="butt"/>`).join('')}</g>`).join('');
    const T = 9;
    return `<g transform="translate(${x} ${y}) scale(${s})"><circle r="30" fill="#80deea" opacity="0.35" stroke="none"/>${duoStroke('M30 0 A30 30 0 1 1 30 -0.01', '#80deea', 3)}${bars}`
        + `<circle r="${T}" fill="#e0f7fa" stroke="none"/><path d="M0 ${-T} A${T} ${T} 0 0 1 0 ${T} A${T / 2} ${T / 2} 0 0 0 0 0 A${T / 2} ${T / 2} 0 0 1 0 ${-T} Z" fill="#00838f" stroke="none"/>`
        + `<circle cy="${T / 2}" r="1.6" fill="#00838f" stroke="none"/><circle cy="${-T / 2}" r="1.6" fill="#e0f7fa" stroke="none"/><circle r="${T}" stroke-width="2.4"/></g>`;
}
// 銅鐘（金鐘罩、金鐘氣場）：掛環、一排鐘乳、腰帶、鐘口厚邊、鐘錘，以 (x, y) 為中心
function bellAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(-32 -33)"><path d="M27 9 C27 2 37 2 37 9" stroke-width="3.5"/>`
        + `<path d="M20 15 C20 6 44 6 44 15 L46 36 C46 43 51 46 56 48 L8 48 C13 46 18 43 18 36 Z" fill="#ffca28"/>`
        + `<path d="M19 27 L45 27" stroke="#b07a18" stroke-width="2.5"/>${[24, 29, 34, 39].map(cx => `<circle cx="${cx + 0.5}" cy="19.5" r="1.8" fill="#ffe082" stroke-width="1.4"/>`).join('')}`
        + `<rect x="6" y="46" width="52" height="7" rx="2.5" fill="#e0a82e"/><circle cx="32" cy="59" r="4" fill="#8d6e63" stroke-width="2.5"/>`
        + `${shine(25, 22, 2.5, 6, 8)}</g>`;
}

// 冰晶：六角柱加尖頂，左半亮面、右半暗面（x、y 是底邊中點，lean 是尖端往右偏幾格）
function iceCrystal(x, y, w, h, lean) {
    const hw = w / 2, ridge = lean * 0.5 - hw * 0.15, f = n => +n.toFixed(1);
    return `<path d="M${f(x - hw)} ${y} L${f(x - hw)} ${f(y - h * 0.55)} L${f(x + lean)} ${y - h} L${f(x + ridge)} ${y} Z" fill="#e1f5fe" stroke-width="2"/>`
        + `<path d="M${f(x + ridge)} ${y} L${f(x + lean)} ${y - h} L${f(x + hw)} ${f(y - h * 0.68)} L${f(x + hw)} ${y} Z" fill="#81d4fa" stroke-width="2"/>`
        + `<path d="M${f(x - hw * 0.55)} ${f(y - h * 0.42)} L${f(x - hw * 0.55)} ${f(y - h * 0.22)}" stroke="#ffffff" stroke-width="1.3"/>`;
}
export const ICON_BODIES = {
    heart: `<path d="${HEART_PATH}" fill="#e5484d"/>${shine(21, 22, 5, 3.5)}`,
    soul: `<path d="M32 58 C18 58 12 46 18 36 C22 29 23 21 20 10 C30 16 35 23 35 30 C38 26 40 21 40 15 C50 25 53 38 48 47 C45 54 39 58 32 58 Z" fill="#62dbe2"/>
        <path d="M32 52 C25 52 22 46 25 40 C27 36 30 34 31 29 C36 33 40 38 39 44 C38 49 36 52 32 52 Z" fill="#d6fbfb" stroke="none"/>
        <circle cx="28.5" cy="44" r="2.4" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="36" cy="44" r="2.4" fill="${ICON_OUTLINE}" stroke="none"/>`,
    skull: `<path d="M32 7 C18 7 10 17 10 29 C10 37 14 42 20 45 L20 55 L44 55 L44 45 C50 42 54 37 54 29 C54 17 46 7 32 7 Z" fill="#f1ead6"/>
        <ellipse cx="23" cy="30" rx="6" ry="7" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="41" cy="30" rx="6" ry="7" fill="${ICON_OUTLINE}" stroke="none"/>
        <path d="M32 37 L28.5 44 L35.5 44 Z" fill="${ICON_OUTLINE}" stroke="none"/>
        <path d="M27 55 L27 49 M32 55 L32 49 M37 55 L37 49" stroke-width="3"/>${shine(20, 16, 5, 3)}`,
    pause: `<rect x="15" y="12" width="12" height="40" rx="4" fill="#f1ead6"/><rect x="37" y="12" width="12" height="40" rx="4" fill="#f1ead6"/>`,
    play: `<path d="M21 11 L53 32 L21 53 Z" fill="#f1ead6"/>`,
    burst: `<path d="${starPath(32, 32, 28, 13, 10)}" fill="#c06bf5"/><circle cx="32" cy="32" r="9" fill="#f6dcff"/>`,
    star: `<path d="${starPath(32, 33, 27, 12, 5)}" fill="#ffd54f"/>${shine(26, 22, 4, 2.5)}`,
    crown: `<path d="M9 46 L13 17 L24 30 L32 11 L40 30 L51 17 L55 46 Z" fill="#ffd54f"/><rect x="9" y="45" width="46" height="9" rx="2" fill="#e0a82e"/>
        <circle cx="32" cy="49.5" r="3" fill="#e5484d" stroke-width="2.5"/><circle cx="20" cy="49.5" r="2.5" fill="#62dbe2" stroke-width="2.5"/><circle cx="44" cy="49.5" r="2.5" fill="#62dbe2" stroke-width="2.5"/>`,
    // 百鬼夜行（怪物變多、靈魂加倍）：滴血的紅月
    hordeNight: `<circle cx="32" cy="32" r="23" fill="#d84a4a"/><circle cx="24" cy="26" r="5" fill="#a83333" stroke-width="2.5"/><circle cx="38" cy="40" r="7" fill="#a83333" stroke-width="2.5"/><circle cx="41" cy="22" r="3" fill="#a83333" stroke-width="2.5"/>${shine(20, 18, 5, 2.5)}`,
    // 躁動（怪物更快）：三道撕開的爪痕（兩頭尖、中間粗），帶速度線
    claws: `${[8, 25, 42].map(x => `<path d="M${x} 6 C${x + 13} 18 ${x + 13} 38 ${x - 1} 58 C${x + 5} 38 ${x + 5} 18 ${x} 6 Z" fill="#ff8a50" stroke-width="2.5"/><path d="M${x + 3} 16 C${x + 8} 26 ${x + 8} 36 ${x + 4} 46" stroke="#ffe0b2" stroke-width="1.6"/>`).join('')}
        <path d="M56 12 L62 8 M58 22 L63 20" stroke="#ffccbc" stroke-width="2.5"/>`,
    // 腐屍狂潮：三顆縫過線的殭屍頭
    plague: `${[[18, 42, 1, '#7cb342'], [46, 42, 1, '#7cb342'], [32, 26, 1.15, '#9ccc65']].map(([x, y, s, c]) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-12 4 C-12 -10 -6 -15 0 -15 C6 -15 12 -10 12 4 C12 11 6 14 0 14 C-6 14 -12 11 -12 4 Z" fill="${c}" stroke-width="2.6"/>
        <circle cx="-4.5" cy="0" r="3" fill="#fff59d" stroke-width="1.6"/><circle cx="5" cy="-1" r="2" fill="#fff59d" stroke-width="1.6"/><path d="M-6 8 L-3 6 L0 8 L3 6 L6 8" stroke-width="1.8"/>
        <path d="M-7 -8 L0 -12 M-5 -12 L-3.5 -7.5 M-1.5 -13.5 L-1 -9" stroke-width="1.5"/></g>`).join('')}`,
    sack: `<path d="M24 25 C20 19 22 12 27 9 L37 9 C42 12 44 19 40 25 Z" fill="#b08646"/>
        <path d="M18 25 C7 35 7 54 21 57 L41 57 C55 54 55 35 44 25 Z" fill="#c9a15c"/><path d="M19 25 L45 25" stroke-width="5"/>
        <path d="M24 38 C26 44 26 50 24 54" stroke="#a5814a" stroke-width="2.5"/>
        <circle cx="45" cy="48" r="10" fill="#ffd54f"/><circle cx="45" cy="48" r="5.5" stroke="#e0a82e" stroke-width="2.5"/>`,
    // ---- 戰士的四個流派（warrior.js）----
    // 盾牆
    // 盾擊：一面羅馬方盾往右猛推，撞上的小怪頭上冒星星
    shieldBash: duoStroke('M2 22 L14 22 M4 32 L12 32 M2 42 L14 42', '#cfd8dc', 3) + foe(50, 30, 0.5)
        + `${[[44, 12], [54, 10], [60, 18]].map(([x, y]) => `<path d="${starPath(x, y, 4.5, 1.8, 5)}" fill="#ffd54f" stroke-width="1.6"/>`).join('')}`
        + scutumAt(27, 33, 1.1, 12) + `<path d="${starPath(41, 34, 7, 2.6, 6)}" fill="#fff59d" stroke-width="2"/>`,
    // 格擋：方盾正面擋下一支箭，箭斷成兩截彈開、撞擊點迸出火星
    ironWall: scutumAt(26, 34, 1.15) + arrow(62, 4, 44, 22, STEEL, '#b0bec5', 0.9)
        + placeAt(46, 40, 60, rodL(12, 3.2, WOOD) + `<path d="M12 0 L4 -5 L6 0 L4 5 Z" fill="${STEEL}" stroke-width="2"/>`)
        + `<path d="${starPath(40, 27, 9, 3.5, 6)}" fill="#fff59d" stroke-width="2"/>` + duoStroke('M50 30 L58 32 M47 36 L54 42', '#fff59d', 2),
    // 盾刃：左邊一面羅馬方盾，盾緣甩出一道鋼色新月刃光，掃過右邊兩隻小怪
    shieldEdge: foe(52, 16, 0.42) + foe(54, 46, 0.42) + scutumAt(16, 33, 1.0)
        + `<path d="M30 6 A30 30 0 0 1 30 60 A22 26 0 0 0 30 6 Z" fill="#b0bec5" stroke-width="2.6"/>`
        + `<path d="M31 9 A27 27 0 0 1 31 57" fill="none" stroke="#eceff1" stroke-width="2.4"/>`
        + duoStroke('M24 14 A22 22 0 0 1 24 52', '#eceff1', 1.4),
    // 擲盾：一面轉著的小圓盾（鋼邊、藍面、金盾心）直直飛去砸中右上的小怪（火星）；兩道平行的直線箭頭，一道去、一道回
    shieldThrow: foe(54, 12, 0.4) + `<path d="${starPath(47, 18, 7, 2.6, 6)}" fill="#fff59d" stroke-width="1.8"/>`
        + duoStroke('M4 43.8 L22 28 M14 28.9 L22 28 L20.1 35.8', '#eceff1', 3.2)
        + duoStroke('M43.3 43.1 L22 58 M30 58 L22 58 L24.7 50.5', '#cfd8dc', 3.2)
        + `<circle cx="36" cy="30" r="13" fill="#eceff1" stroke-width="3"/><circle cx="36" cy="30" r="9.5" fill="#1e88e5" stroke-width="2"/>`
        + [45, 135, 225, 315].map(a => `<circle cx="${(36 + 11.3 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(30 + 11.3 * Math.sin(a * Math.PI / 180)).toFixed(1)}" r="1.3" fill="#ffd54f" stroke="none"/>`).join('')
        + `<circle cx="36" cy="30" r="4.2" fill="#ffd54f" stroke-width="2"/>${shine(31.5, 25.5, 1.6, 3.2, 45)}`
        + duoStroke('M20 22 A18 18 0 0 1 30 15', '#cfd8dc', 1.6) + duoStroke('M52 38 A18 18 0 0 1 44 45', '#cfd8dc', 1.6),
    // 長槍方陣
    // 護主：一面方盾從右下劃過來，擋在金冠戰士面前，撲過來的小怪撞在盾上迸出火星
    wallGuard: duoStroke('M62 60 C56 58 50 54 46 48', '#cfd8dc', 3) + duoStroke('M60 50 C56 48 52 46 50 42', '#cfd8dc', 2.5)
        + legionHelmAt(16, 47, 0.62) + `<path d="M7.3 40.8 C6 34.6 12.3 30.9 16 30.9 C19.7 30.9 26 34.6 24.7 40.8 C21 37.7 11 37.7 7.3 40.8 Z" fill="#ffd54f" stroke-width="2.5"/>`
        + foe(52, 15, 0.48) + scutumAt(35, 31, 0.95, -35) + `<path d="${starPath(45, 21, 8, 3, 6)}" fill="#fff59d" stroke-width="2"/>`,
    // 長槍方陣
    // 並肩：戰士的頭盔在中間，一圈長槍尖朝外圍著（同戰鬥中戰士身邊那圈槍尖）
    phalanxCover: [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = -90 + i * 45, r = a * Math.PI / 180; return placeAt(32 + Math.cos(r) * 15, 33 + Math.sin(r) * 15, a, rodL(6, 3.6, WOOD) + `<g transform="translate(5 0)">${spearHeadL(11, 4.2)}</g>`); }).join('')
        + `<path d="M21 36 C21 24 26 19 32 19 C38 19 43 24 43 36 L43 44 L37 44 L37 36 L27 36 L27 44 L21 44 Z" fill="${STEEL}"/>`
        + `<path d="M32 19 L32 34" stroke="${STEEL_DARK}" stroke-width="2"/><path d="M25 30 L39 30" stroke-width="3"/>`
        + `<path d="M26 19 C27 11 37 11 38 19 C35 16 29 16 26 19 Z" fill="#42a5f5" stroke-width="2.2"/>${shine(26, 25, 2, 4, 20)}`,
    // 拒馬：一根橫木上架兩組交叉、削尖的木樁
    spearBrace: [20, 44].map(cx => spear(cx + 12, 60, cx - 9, 14, 10, 4.5, '#ffe0b2', false) + spear(cx - 12, 60, cx + 9, 14, 10, 4.5, '#ffe0b2', false)).join('')
        + placeAt(4, 46, 0, rodL(56, 9, WOOD_DARK)) + `<ellipse cx="9" cy="46" rx="2.5" ry="4.5" fill="#a1887f" stroke-width="2"/><ellipse cx="55" cy="46" rx="2.5" ry="4.5" fill="#a1887f" stroke-width="2"/>`,
    // 掃槍：一槍串起兩隻怪
    spearSweep: foe(19, 40, 0.5) + foe(40, 28, 0.5) + spear(2, 52, 62, 12, 16) + `<path d="${starPath(20, 40, 5, 2, 4)}" fill="#ffd54f" stroke-width="1.6"/><path d="${starPath(40, 28, 5, 2, 4)}" fill="#ffd54f" stroke-width="1.6"/>`,
    // 挺進：長槍往前刺，槍下兩道往前走的綠箭頭（邊走邊刺）
    spearAdvance: foe(52, 22, 0.5) + spear(2, 28, 48, 22, 16) + `<path d="${starPath(45, 22, 6, 2.2, 5)}" fill="#fff59d" stroke-width="1.6"/>`
        + duoStroke('M10 40 L20 48 L10 56 M26 40 L36 48 L26 56 M42 40 L52 48 L42 56', '#81c784', 3.5)
        + duoStroke('M4 14 L16 14 M2 20 L10 20', '#eceff1', 2.5),
    // 投槍：一根短槍沿虛線弧飛過去插中遠處的小怪
    spearThrow: duoStroke('M6 54 C16 14 38 6 50 26', '#ffe0b2', 2.5).replace(/stroke-width="(\d+\.?\d*)"/g, 'stroke-width="$1" stroke-dasharray="5 5"')
        + foe(50, 44, 0.48) + spear(30, 6, 52, 34, 14, 4)
        + `<path d="${starPath(51, 36, 6, 2.2, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 弩陣
    // 火矢：弩射出一支鐵頭燒著火的箭，前方的小怪身上竄起火苗
    fireArrow: crossbow(14, 52, -40, 0.75) + arrow(22, 42, 44, 22, STEEL, '#90caf9', 0.85)
        + placeAt(40, 25.5, -42, `<path d="M3 -4.5 Q-5 -6 -13 -2 Q-6 -1.2 -8 0 Q-6 1.2 -13 2 Q-5 6 3 4.5 Z" fill="#ffa726" stroke-width="2"/><path d="M2 -2 Q-3 -2.4 -7 0 Q-3 2.4 2 2 Z" fill="#fff3c4" stroke="none"/>`)
        + foe(54, 14, 0.4) + burnFlameAt(47, 27, 0.55, '#ffa726') + burnFlameAt(60, 26, 0.5, '#ffa726'),
    // 瀝青箭：右下一灘黑亮的瀝青，小怪下半身陷在裡面、腳邊冒泡；一支弩箭從左上斜插進瀝青，箭頭滴著黑油
    tarBolt: `<path d="M4 50 Q5 38 20 39 Q28 33 40 36 Q54 33 60 43 Q64 54 52 58 Q40 63 26 60 Q8 62 4 50 Z" fill="#3e2a1c" stroke-width="3.5"/>`
        + `<path d="M9 50 Q10 42 21 43 Q29 38 40 40 Q52 38 56 45" stroke="#8d6e63" stroke-width="2"/>`
        + foe(42, 41, 0.5)
        + `<path d="M28 47 Q35 44 42 45 Q49 44 56 47 Q60 53 51 56 Q41 59 31 56 Q25 52 28 47 Z" fill="#3e2a1c" stroke="none"/>`
        + `<path d="M28 47 Q35 44 42 45 Q49 44 56 47" stroke="#8d6e63" stroke-width="2.5"/>`
        + shine(17, 52, 6, 2, -8) + shine(46, 53, 5, 1.6, -8)
        + `<circle cx="27" cy="55" r="3.6" fill="#6d4c41" stroke-width="1.8"/><circle cx="25.8" cy="53.8" r="1.2" fill="#ffe0b2" stroke="none"/>`
        + `<circle cx="56" cy="51" r="2.6" fill="#6d4c41" stroke-width="1.5"/><circle cx="55.2" cy="50.2" r="0.9" fill="#ffe0b2" stroke="none"/>`
        + arrow(3, 6, 18, 47, STEEL, '#90caf9', 0.9)
        + duoStroke('M10 44 L6 39 M24 43 L28 38', '#8d6e63', 2.2)
        + `<path d="M6 32 Q4 36 6 38 Q8 36 6 32 Z M27 30 Q25 34 27 36 Q29 34 27 30 Z" fill="#3e2a1c" stroke-width="1.6"/>`,
    // 游擊：左下一路往後退的靴印（走動），中間一把弩往右上射出一支箭打中小怪，左上冒出綠色的回血十字
    skirmish: [[10, 58, -20], [22, 50, -20], [12, 42, -20]].map(([x, y, r]) => `<g transform="rotate(${r} ${x} ${y})"><ellipse cx="${x}" cy="${y - 2}" rx="3.6" ry="5" fill="#a1887f" stroke-width="1.8"/><ellipse cx="${x}" cy="${y + 5}" rx="2.8" ry="2.4" fill="#a1887f" stroke-width="1.8"/></g>`).join('')
        + crossbow(36, 44, -35, 0.7) + arrow(40, 34, 52, 22, STEEL, '#90caf9', 0.8)
        + foe(56, 12, 0.34) + `<path d="${starPath(52, 18, 5, 2, 5)}" fill="#fff59d" stroke-width="1.5"/>`
        + duoStroke('M8 14 L24 14 M16 6 L16 22', '#81c784', 4),
    // 爆裂箭：左下一把弩，射出的箭在右上一隻怪身上炸開一團橘黃的火焰尖角，木屑往外飛
    blastBolt: crossbow(14, 52, -40, 0.75) + arrow(22, 42, 38, 28, STEEL, '#90caf9', 0.8)
        + foe(46, 22, 0.42)
        + `<path d="${Array.from({ length: 18 }, (_, i) => { const a = i / 18 * Math.PI * 2, r = i % 2 ? 9 : 19; return `${i ? 'L' : 'M'}${(44 + Math.cos(a) * r).toFixed(1)} ${(22 + Math.sin(a) * r * 0.85).toFixed(1)}`; }).join(' ')} Z" fill="#ffb74d" stroke-width="2.6"/>`
        + `<path d="${Array.from({ length: 18 }, (_, i) => { const a = i / 18 * Math.PI * 2, r = i % 2 ? 5 : 10; return `${i ? 'L' : 'M'}${(44 + Math.cos(a) * r).toFixed(1)} ${(22 + Math.sin(a) * r * 0.85).toFixed(1)}`; }).join(' ')} Z" fill="#ffe082" stroke="none"/>`
        + `<circle cx="44" cy="22" r="4" fill="#fff8e1" stroke="none"/>`
        + [[60, 10, 30], [58, 38, -20], [28, 12, 60]].map(([cx, cy, r]) => `<rect x="${cx - 4}" y="${cy - 1.3}" width="8" height="2.6" fill="#8d6e63" stroke-width="1.4" transform="rotate(${r} ${cx} ${cy})"/>`).join(''),
    // 重矢（弩陣）：一支又粗又重的鐵弩箭（黑鐵箭頭、兩道鐵箍）撞在一隻往後飛的小怪身上，撞擊處一圈灰色衝擊弧
    heavyBolt: `<g transform="rotate(-30 26 40)"><path d="M2 40 L40 40" stroke-width="9"/><path d="M2 40 L40 40" stroke="#5d4037" stroke-width="5.4"/><path d="M14 40 L17 40 M26 40 L29 40" stroke="${STEEL_DARK}" stroke-width="6"/>`
        + `<path d="M38 33 L54 40 L38 47 Z" fill="${STEEL}" stroke-width="2.6"/><path d="M0 34 L8 40 L0 46 Z" fill="#eceff1" stroke-width="2"/></g>`
        + duoStroke('M44 16 A14 14 0 0 1 56 34', '#cfd8dc', 3)
        + `<g transform="rotate(25 54 18)">${foe(54, 18, 0.36)}</g>` + duoStroke('M60 34 L64 40 M52 4 L58 2', '#fffdf5', 1.8),
    // 拾箭（弩陣）：地上一支斜插的弩箭閃著金光，一隻手（金色手套）往下撿，旁邊三支小箭已經飛出去
    arrowRecover: `<ellipse cx="18" cy="56" rx="13" ry="4.5" fill="#6d4c41" stroke-width="2.4"/>` + `<circle cx="18" cy="42" r="16" fill="#ffd54f" fill-opacity="0.3" stroke="none"/>`
        + arrow(14, 58, 24, 24, STEEL, '#eceff1', 0.95)
        + `<path d="M6 30 L10 34 M30 30 L26 34 M18 18 L18 13" stroke="#ffd54f" stroke-width="2.4"/>`
        + duoStroke('M30 46 Q38 34 46 32', '#ffd54f', 2.6) + `<path d="M41 28 L47 32 L41 36" stroke="#ffd54f" stroke-width="2.6"/>`
        + arrow(36, 22, 62, 8, STEEL, '#90caf9', 0.6) + arrow(40, 34, 64, 28, STEEL, '#90caf9', 0.6) + arrow(38, 46, 62, 50, STEEL, '#90caf9', 0.6),
    // 破風（弩陣）：一支弩箭往右上飛，後面拖三道淡青的彎風線，路旁上下兩隻小怪各被劃開一道白痕
    windCut: duoStroke('M4 56 Q20 40 30 36 M8 44 Q22 36 32 30 M10 62 Q26 50 38 42', '#b2ebf2', 2.4)
        + arrow(24, 42, 58, 12, STEEL, '#90caf9', 0.85)
        + foe(22, 18, 0.32) + foe(50, 46, 0.32)
        + duoStroke('M16 14 L28 24 M44 42 L56 52', '#ffffff', 2.4),
    // 定射（弩陣）：一雙靴子剛停下（腳跟揚起兩小團塵、底下一道金色的停止線），上面三支弩箭同時射出
    haltVolley: `<path d="M4 60 L60 60" stroke-width="5"/><path d="M4 60 L60 60" stroke="#ffd54f" stroke-width="2.6"/>`
        + [10, 30].map(x => `<path d="M${x} 38 L${x + 10} 38 L${x + 10} 49 Q${x + 11} 51 ${x + 14} 51 L${x + 18} 51 Q${x + 21} 52 ${x + 21} 57 L${x} 57 Z" fill="#a1887f" stroke-width="2.6"/><path d="M${x} 41 L${x + 10} 41" stroke="#6d4c41" stroke-width="2"/><path d="M${x} 57 L${x + 21} 57" stroke="#4e342e" stroke-width="2.4"/>`).join('')
        + `<circle cx="6" cy="52" r="3" fill="#d7ccc8" stroke-width="1.6"/><circle cx="50" cy="52" r="3" fill="#d7ccc8" stroke-width="1.6"/>`
        + arrow(8, 30, 40, 8, STEEL, '#90caf9', 0.7) + arrow(18, 34, 54, 16, STEEL, '#90caf9', 0.7) + arrow(28, 38, 62, 28, STEEL, '#90caf9', 0.7),
    // 鳴鏑（弩陣）：一支箭頭綁著米白骨哨（兩個哨孔）的鳴鏑往右下飛，哨子後面一串聲紋弧，落點兩隻小怪頭上冒驚嘆
    whistle: `<g transform="rotate(30 26 24)"><path d="M4 24 L36 24" stroke-width="5.5"/><path d="M4 24 L36 24" stroke="${WOOD}" stroke-width="2.8"/>`
        + `<ellipse cx="42" cy="24" rx="7.5" ry="6" fill="#fff8e1" stroke-width="2.4"/><circle cx="40" cy="22" r="1.5" fill="#263238" stroke="none"/><circle cx="44" cy="26" r="1.5" fill="#263238" stroke="none"/>`
        + `<path d="M49 20 L56 24 L49 28 Z" fill="${STEEL}" stroke-width="2"/><path d="M2 19 L8 24 L2 29 Z" fill="#eceff1" stroke-width="1.8"/></g>`
        + duoStroke('M32 22 A10 10 0 0 1 48 24 M28 16 A16 16 0 0 1 54 20', '#fff8e1', 2.2)
        + foe(44, 52, 0.3) + foe(58, 44, 0.26)
        + `<path d="M44 32 L44 38 M58 26 L58 31" stroke="#fffdf5" stroke-width="2.4"/><circle cx="44" cy="41" r="1.4" fill="#fffdf5" stroke="none"/><circle cx="58" cy="34" r="1.3" fill="#fffdf5" stroke="none"/>`,
    // 掩護（弩陣）：左邊一面小盾護著，右邊一隻小怪被一圈金色準星框住，兩支弩箭從下方朝準星射去
    coverFire: scutumAt(14, 24, 0.55) + foe(46, 22, 0.42)
        + `<circle cx="46" cy="22" r="15" stroke-width="5"/><circle cx="46" cy="22" r="15" stroke="#ffd54f" stroke-width="2.4"/>`
        + `<path d="M46 3 L46 10 M46 34 L46 41 M27 22 L34 22 M58 22 L65 22" stroke-width="5"/><path d="M46 3 L46 10 M46 34 L46 41 M27 22 L34 22 M58 22 L65 22" stroke="#ffd54f" stroke-width="2.4"/>`
        + arrow(12, 60, 36, 38, STEEL, '#90caf9', 0.7) + arrow(30, 62, 44, 42, STEEL, '#90caf9', 0.7),
    // 箭蝟（弩陣）：一隻小怪背上插滿弩箭（五支往外翹，白羽），像隻刺蝟，身邊三道刺痛的小白線
    porcupine: [[-2.4, 18, 20], [-1.6, 26, 14], [-0.8, 40, 14], [-0.2, 46, 24], [-3, 14, 34]].map(([a, x, y]) => arrow(32 + Math.cos(a + Math.PI) * 2, 38, x, y, STEEL, '#eceff1', 0.75).replace(/<\/g>$/, '</g>')).join('')
        + foe(32, 42, 0.5)
        + duoStroke('M8 48 L14 46 M54 50 L60 46 M50 60 L56 60', '#fffdf5', 1.8),
    // 伏兵（稀有，弩陣）：一叢圓滾滾的綠灌木，葉子後面探出一把上了弦的弩和一雙眼睛，旁邊一排腳印走過去
    ambushers: crossbow(40, 26, -10, 0.7)
        + `<circle cx="16" cy="44" r="11" fill="#2e7d32" stroke-width="2.6"/><circle cx="48" cy="44" r="11" fill="#2e7d32" stroke-width="2.6"/><circle cx="26" cy="38" r="12" fill="#2e7d32" stroke-width="2.6"/><circle cx="40" cy="38" r="12" fill="#2e7d32" stroke-width="2.6"/><circle cx="32" cy="48" r="13" fill="#2e7d32" stroke-width="2.6"/>`
        + `<circle cx="26" cy="37" r="9.5" fill="#43a047" stroke="none"/><circle cx="40" cy="37" r="9.5" fill="#43a047" stroke="none"/><circle cx="32" cy="47" r="10.5" fill="#43a047" stroke="none"/><circle cx="16" cy="43" r="8.5" fill="#43a047" stroke="none"/><circle cx="48" cy="43" r="8.5" fill="#43a047" stroke="none"/>`
        + `<ellipse cx="26" cy="32" rx="3" ry="1.4" fill="#81c784" stroke="none"/><ellipse cx="44" cy="44" rx="3" ry="1.4" fill="#81c784" stroke="none"/>`
        + `<circle cx="28" cy="42" r="2.4" fill="#fffde7" stroke-width="1.4"/><circle cx="36" cy="42" r="2.4" fill="#fffde7" stroke-width="1.4"/>`
        + [[6, 60], [14, 62]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.6" fill="#8d6e63" stroke-width="1.2"/>`).join(''),
    // 風箏（稀有，弩陣）：右上一隻藍底金邊的菱形風箏（金鷹、木十字骨架），一條白線拉到左下，線上掛一串金蝴蝶結，線割過一隻小怪
    kiteString: `<path d="M4 60 Q24 50 40 26" stroke-width="4"/><path d="M4 60 Q24 50 40 26" stroke="#eceff1" stroke-width="1.6"/>`
        + `<path d="M48 4 L62 18 L48 40 L34 18 Z" fill="#1e88e5" stroke-width="2.8"/><path d="M48 4 L62 18 L48 18 Z M48 18 L34 18 L48 40 Z" fill="#1565c0" stroke="none"/>`
        + `<path d="M48 8 L58 18 L48 35 L38 18 Z" stroke="#ffd54f" stroke-width="1.6"/><path d="M48 4 L48 40 M34 18 L62 18" stroke="${WOOD}" stroke-width="1.6"/>`
        + `<path d="M48 12 Q52 14 56 13 Q53 18 49 18 L49 23 L48 22 L47 23 L47 18 Q43 18 40 13 Q44 14 48 12 Z" fill="#ffd54f" stroke-width="1.2"/>`
        + `<path d="M48 40 Q44 48 50 54 Q56 58 52 62" stroke="#ffe082" stroke-width="1.6"/>` + [[46, 47], [52, 56]].map(([x, y]) => `<path d="M${x} ${y} L${x - 4} ${y - 2.5} L${x - 4} ${y + 2.5} Z M${x} ${y} L${x + 4} ${y - 2.5} L${x + 4} ${y + 2.5} Z" fill="#ffd54f" stroke-width="1.2"/>`).join('')
        + foe(18, 44, 0.32) + duoStroke('M8 40 L28 52', '#ffffff', 2.2),
    bowVolley: crossbow(18, 48, -45, 0.85) + arrow(28, 28, 42, 6, STEEL, '#90caf9', 0.8) + arrow(32, 32, 56, 14, STEEL, '#90caf9', 0.8) + arrow(36, 38, 60, 32, STEEL, '#90caf9', 0.8),
    // 狂戰
    rageGain: `<path d="M32 60 C16 60 8 48 14 34 C18 26 18 18 14 6 C24 12 30 20 30 28 C34 22 36 16 36 8 C48 18 54 32 48 46 C44 54 40 60 32 60 Z" fill="#ff6d00"/>
        <path d="M32 54 C24 54 20 46 24 38 C26 34 28 32 28 26 C34 30 38 36 38 42 C38 48 36 54 32 54 Z" fill="#ffd54f" stroke="none"/>${duoStroke('M48 26 L58 16 M58 16 L50 16 M58 16 L58 24', '#ffd54f', 3)}`,
    // 巨劍：一把比圖還長的大劍，旁邊一把兩頭的量尺
    rageCleave: placeAt(6, 58, -45, greatswordL(72)) + duoStroke('M30 62 L62 30 M30 62 L30 54 M30 62 L38 62 M62 30 L54 30 M62 30 L62 38', '#ffd54f', 3),
    // 重劈：大劍劍尖朝下砸進地面，地面裂開、碎石往兩邊噴
    heavyChop: `<ellipse cx="32" cy="54" rx="28" ry="7" fill="#6d4c41"/><path d="M32 54 L18 60 M32 54 L47 60 M32 54 L10 52 M32 54 L55 51" stroke-width="2.6"/>`
        + placeAt(32, 2, 90, greatswordL(52))
        + duoStroke('M14 22 L20 30 M50 22 L44 30 M10 36 L18 40 M54 36 L46 40', '#ffe0b2', 2.5)
        + `${[[12, 46, 3.4], [54, 45, 3], [20, 42, 2.2], [46, 41, 2.4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#bcaaa4" stroke-width="2"/>`).join('')}`,
    // 劍痕：一隻怪身上被大劍砍出兩道交叉的彎刀口（X），刀口裡透出白亮的光、迸出幾點火星（快炸開了），左下一截大劍劍尖剛劃過去
    // 盾震（盾牆）：方盾往前一頂，盾後一圈藍色震波，兩隻小怪被震得往外飛（盾擊是一隻被撞暈、護主是盾衝到主角面前）
    // 鼓點（盾牆）：一面大戰鼓（褐木鼓身、金箍、米黃鼓皮）兩根鼓槌砸下，鼓面迸出金色聲紋；右邊一面方盾跟著撞出一顆星
    warDrum: `<path d="M8 50 L4 60 M30 50 L34 60" stroke-width="5"/><path d="M8 50 L4 60 M30 50 L34 60" stroke="${WOOD_DARK}" stroke-width="2.4"/>`
        + `<path d="M4 34 Q2 44 6 52 L32 52 Q36 44 34 34 Z" fill="${WOOD}" stroke-width="3"/><path d="M3.4 40 L34.6 40 M4.4 47 L33.6 47" stroke="${BRASS}" stroke-width="2"/>`
        + `<ellipse cx="19" cy="34" rx="15" ry="5.5" fill="#f5e6c8" stroke-width="3"/>`
        + `<path d="M2 14 L16 31 M36 14 L22 31" stroke-width="5.5"/><path d="M2 14 L16 31 M36 14 L22 31" stroke="${WOOD}" stroke-width="2.8"/><circle cx="16.5" cy="31" r="3.6" fill="#eceff1" stroke-width="2.2"/><circle cx="21.5" cy="31" r="3.6" fill="#eceff1" stroke-width="2.2"/>`
        + duoStroke('M8 24 A16 16 0 0 1 30 24 M2 20 A22 22 0 0 1 36 20', '#ffd54f', 2.2)
        + scutumAt(50, 40, 0.62) + `<path d="${starPath(56, 22, 7, 2.6, 6)}" fill="#fff59d" stroke-width="2"/>`,
    // 連盾（盾牆）：三面方盾並排，中間那面挨了一下（星），一道藍金連線把痛分到左右兩面
    shieldLink: duoStroke('M12 38 L52 38', '#1e88e5', 4) + `<path d="M12 38 L52 38" stroke="#ffd54f" stroke-width="1.4"/>`
        + scutumAt(12, 38, 0.6) + scutumAt(52, 38, 0.6) + scutumAt(32, 36, 0.72)
        + `<circle cx="22" cy="38" r="3" fill="#ffd54f" stroke-width="1.8"/><circle cx="42" cy="38" r="3" fill="#ffd54f" stroke-width="1.8"/>`
        + `<path d="${starPath(32, 12, 8, 3, 6)}" fill="#fff59d" stroke-width="2"/>` + foe(56, 8, 0.24),
    // 號角（盾牆）：一支羅馬號角（銅管彎成大圈、木撐、喇叭口朝右上），喇叭口噴出金色聲波，底下兩個綠色的回血十字
    // 號角（盾牆）：一支羅馬號角 —— 左下一個小吹嘴，銅管繞一整圈，最後往右上張開一個大喇叭口（口裡深色），喇叭口噴出金色聲波；底下兩個綠色回血十字
    rallyHorn: `<path d="M8 50 L14 44 A14 14 0 1 1 30 46 A14 14 0 0 1 30 18 L40 14" stroke-width="8.5"/>`
        + `<path d="M8 50 L14 44 A14 14 0 1 1 30 46 A14 14 0 0 1 30 18 L40 14" stroke="${BRASS}" stroke-width="5"/>`
        + `<path d="M15 42 A12 12 0 1 1 29 43" stroke="#fff3c4" stroke-width="1.3"/>`
        + `<path d="M5 47 L11 53 L8 56 L2 50 Z" fill="${BRASS}" stroke-width="2.2"/>`
        + `<path d="M37 11 L54 0 L62 18 L41 19 Z" fill="${BRASS}" stroke-width="3"/><ellipse cx="58" cy="9" rx="4" ry="9.5" transform="rotate(-28 58 9)" fill="#5d4037" stroke-width="2"/>`
        + duoStroke('M56 26 A12 12 0 0 0 62 22 M48 32 A20 20 0 0 0 62 28', '#ffd54f', 2.2)
        + [[28, 58], [44, 56]].map(([x, y]) => `<path d="M${x - 2} ${y - 6} h4 v4 h4 v4 h-4 v4 h-4 v-4 h-4 v-4 h4 Z" fill="#a5d6a7" stroke-width="2"/>`).join(''),
    // 陷坑（盾牆）：地上塌開一個黑坑，坑口一圈泥土、坑底削尖的木樁，一隻小怪正往下掉（頭上冒星）
    pitfall: `<ellipse cx="32" cy="44" rx="27" ry="14" fill="#6d4c41" stroke-width="3"/><ellipse cx="32" cy="45.5" rx="21" ry="10" fill="#120d0a" stroke="none"/>`
        + [20, 27, 35, 43].map(x => `<path d="M${x - 2.6} 54 L${x} 41 L${x + 2.6} 54 Z" fill="#d7ccc8" stroke-width="1.6"/>`).join('')
        + foe(32, 28, 0.42) + duoStroke('M20 8 L24 16 M44 8 L40 16 M32 4 L32 12', '#fffdf5', 2)
        + `<path d="M6 36 L14 40 M58 36 L50 40" stroke="${WOOD}" stroke-width="2.4"/>`,
    // 狼牙拍（盾牆）：一塊釘滿鐵釘的厚木板從左上斜斜拍下來（三道鐵箍、兩排鐵釘），底下一隻被壓的小怪迸出塵土
    wolfTooth: `<g transform="rotate(32 30 26)"><rect x="6" y="14" width="48" height="22" fill="${WOOD}" stroke-width="3"/>`
        + [10, 30, 50].map(x => `<rect x="${x - 1.6}" y="14" width="3.2" height="22" fill="${STEEL_DARK}" stroke-width="1.4"/>`).join('')
        + [0, 1, 2, 3, 4, 5].map(i => [19, 31].map(y => `<path d="M${14 + i * 6.4 + (y > 20 ? 3 : 0) - 2} ${y + 2} L${14 + i * 6.4 + (y > 20 ? 3 : 0)} ${y - 3} L${14 + i * 6.4 + (y > 20 ? 3 : 0) + 2} ${y + 2} Z" fill="${STEEL}" stroke-width="1.2"/>`).join('')).join('') + `</g>`
        + foe(50, 54, 0.32) + duoStroke('M30 58 L22 62 M62 50 L58 58 M40 62 L42 56', '#fffdf5', 1.8)
        + duoStroke('M4 6 L10 14 M14 2 L18 10', '#eceff1', 2),
    // 鉗形（盾牆）：左右兩面方盾往中間猛夾（盾後拖速度線），夾在中間的小怪迸出一顆金星
    pincer: duoStroke('M2 22 L10 22 M2 34 L10 34 M2 46 L10 46 M62 22 L54 22 M62 34 L54 34 M62 46 L54 46', '#eceff1', 2)
        + scutumAt(18, 34, 0.72, 10) + scutumAt(46, 34, 0.72, -10) + foe(32, 40, 0.28)
        + `<path d="${starPath(32, 22, 8, 3, 6)}" fill="#ffd54f" stroke-width="2"/>`,
    // 壓陣（盾牆）：一面方盾頂著一隻小怪，小怪兩側兩道往內壓的金色括弧，身上三條壓痕
    shieldCrush: scutumAt(16, 34, 0.8) + foe(42, 36, 0.42)
        + duoStroke('M30 18 Q24 36 30 54 M56 18 Q62 36 56 54', '#ffd54f', 3.4)
        + `<path d="M36 26 L48 26 M35 48 L49 48" stroke="#eceff1" stroke-width="1.8"/>`
        + `<path d="${starPath(52, 10, 6, 2.2, 5)}" fill="#fff59d" stroke-width="1.8"/>`,
    // 巨盾（稀有，盾牆）：一面比人高的大方盾（藍底、金十字盾脊、大盾心）往右推，盾前三隻小怪被推開，盾後拖塵
    towerShield: `<ellipse cx="30" cy="60" rx="16" ry="3" fill="#000" fill-opacity="0.3" stroke="none"/>` + duoStroke('M4 30 L12 30 M2 42 L12 42 M6 54 L14 54', '#cfd8dc', 2.4)
        + `<path d="M18 4 Q13 32 18 60 L42 60 Q47 32 42 4 Z" fill="#1e88e5" stroke-width="3.2"/><path d="M30 4 L42 4 Q47 32 42 60 L30 60 Z" fill="#1565c0" stroke="none"/>`
        + `<path d="M21 8 Q17 32 21 56 L39 56 Q43 32 39 8 Z" stroke="#ffd54f" stroke-width="2"/><path d="M30 8 L30 56 M19 32 L41 32" stroke="#ffd54f" stroke-width="2.6"/>`
        + `<circle cx="30" cy="32" r="6" fill="#ffd54f" stroke-width="2.4"/>${shine(22, 14, 2, 6, 8)}`
        + foe(55, 14, 0.24) + foe(58, 32, 0.24) + foe(54, 50, 0.24),
    // 磐石（稀有，盾牆）：一面方盾立在一塊裂開的灰色大石上，石塊往外長出一圈，旁邊一面小盾對比大小
    bedrock: `<path d="M6 52 L14 42 L28 40 L44 42 L58 50 L52 60 L12 60 Z" fill="#78909c" stroke-width="3"/><path d="M14 46 L26 44 L40 45 L50 50" stroke="#b0bec5" stroke-width="3"/>`
        + `<path d="M18 50 L24 54 L30 50 M38 56 L44 52 L48 56" stroke="#37474f" stroke-width="1.8"/>`
        + scutumAt(32, 22, 0.95) + scutumAt(56, 30, 0.4)
        + duoStroke('M8 22 L4 18 M8 30 L2 30 M10 12 L6 6', '#eceff1', 2),
    shieldQuake: `<ellipse cx="30" cy="50" rx="27" ry="10" fill="#1e88e5" fill-opacity="0.25" stroke="#1e88e5" stroke-width="3"/>`
        + duoStroke('M12 26 Q6 34 12 42 M48 26 Q54 34 48 42', '#90caf9', 2.6)
        + scutumAt(30, 32, 0.78)
        + flungFoe(8, 12, 0.3, -0.7, -0.7) + flungFoe(56, 14, 0.3, 0.7, -0.7),
    // 捅飛（長槍方陣）：一根長槍刺出，槍尖前的小怪被捅得往後飛（身後速度線），撞上後面那隻，撞擊處一顆金色星
    spearRam: spear(2, 58, 34, 30, 15) + flungFoe(40, 24, 0.4, 0.75, -0.6)
        + foe(54, 12, 0.36) + `<path d="${starPath(49, 17, 7, 3, 8)}" fill="#ffd54f" stroke-width="1.8"/>`,
    // 鐵蒺藜（弩陣，走動時撒）：一排腳印往右走，腳印後面一路撒著鐵蒺藜，追上來的小怪踩到被扎（精靈那張是捕獸夾夾住時往外撒）
    caltrops: [[50, 16], [58, 26]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.2" ry="4.6" fill="#8d6e63" stroke-width="2"/>`).join('')
        + caltropAt(38, 34, 1.15, 10) + caltropAt(24, 44, 1.3, -20) + caltropAt(44, 52, 1.2, 40) + caltropAt(12, 56, 1.1, 5)
        + foe(17, 22, 0.55) + `<path d="${starPath(20, 36, 6, 2.5, 6)}" fill="#ffe0b2" stroke-width="1.6"/>`,
    // 盾刺（盾牆）：右邊一隻小怪撲上來抓盾（爪痕），左邊的長盾面上冒出三根鐵刺（鉚釘座、一半亮一半暗）扎回牠身上，扎中處迸出星光
    shieldSpike: foe(55, 33, 0.46)
        + scutumAt(14, 34, 0.82)
        + [[-30, 0.8], [0, 1], [30, 0.8]].map(([r, k]) => placeAt(24, 34, r, `<path d="M0 -6 L${(26 * k).toFixed(1)} 0 L0 6 Z" fill="#78909c" stroke-width="2.2"/><path d="M1 -4.6 L${(24 * k).toFixed(1)} -0.5 L1 -0.5 Z" fill="#eceff1" stroke="none"/><circle cx="0" cy="0" r="4" fill="#ffd54f" stroke-width="2"/>`)).join('')
        + `<path d="${starPath(48, 33, 7, 2.8, 6)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 連刺（長槍方陣）：三支長槍一前一後錯開，接連刺向右上同一隻小怪（後兩支半透明，是剛刺完收回的殘影），小怪身上一串星光
    // 火槍（方陣）：一支長槍斜指右上，槍頭下綁著一支竹火筒（銅箍），筒口噴出三層火舌（橘、黃、白芯），火裡一隻小怪
    fireLance: `<path d="M30 30 Q46 8 64 4 Q60 22 40 40 Z" fill="#fb8c00" stroke-width="2.6"/><path d="M33 31 Q46 16 58 10 Q54 22 40 35 Z" fill="#ffc107" stroke="none"/><path d="M36 32 Q45 22 52 17 Q49 24 41 31 Z" fill="#fff8e1" stroke="none"/>`
        + foe(52, 16, 0.3) + spear(2, 62, 40, 24, 14)
        + `<g transform="rotate(-45 24 40)"><rect x="14" y="36" width="16" height="9" rx="1.5" fill="#a1887f" stroke-width="2.4"/><path d="M18 36 L18 45 M26 36 L26 45" stroke="${BRASS}" stroke-width="2"/></g>`
        + [[58, 30], [50, 44], [62, 40]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#ffc107" stroke-width="1.2"/>`).join(''),
    // 齊步（方陣）：兩支長槍並排豎著，底下兩個一樣的釘靴印（鞋底鞋釘）同時踏地，往外推出一圈塵土弧，弧上兩隻小怪被震開
    lockstep: spear(16, 40, 16, 2, 13, 4) + spear(34, 40, 34, 2, 13, 4)
        + `<ellipse cx="25" cy="52" rx="24" ry="8" stroke="#d7ccc8" stroke-width="3"/>`
        + [16, 34].map(x => `<ellipse cx="${x}" cy="47" rx="5.5" ry="7" fill="#5d4037" stroke-width="2.2"/><ellipse cx="${x}" cy="58" rx="4" ry="3.6" fill="#5d4037" stroke-width="2"/>`
            + [[-2.6, -3], [0, -5], [2.6, -3], [-2.6, 1], [0, 1], [2.6, 1]].map(([dx, dy]) => `<circle cx="${x + dx}" cy="${47 + dy}" r="1" fill="#cfd8dc" stroke="none"/>`).join('')).join('')
        + foe(54, 44, 0.3) + duoStroke('M46 36 L50 30 M60 52 L64 50', '#fffdf5', 1.8),
    // 回馬槍（方陣）：長槍朝右擺著，卻是倒過來用槍尾的銅錐往左後方捅，左邊一隻小怪被捅中（星），上面一道白色回身弧箭頭
    turnStab: duoStroke('M46 18 A16 16 0 0 0 16 16', '#eceff1', 2.6) + `<path d="M14 9 L16 17 L23 14" stroke="#eceff1" stroke-width="2.4"/>`
        + `<g transform="rotate(14 32 38)"><path d="M16 38 L60 38" stroke-width="6.5"/><path d="M16 38 L60 38" stroke="${WOOD}" stroke-width="3.4"/>`
        + `<path d="M60 34 L64 38 L60 42 Z" fill="${STEEL}" stroke-width="2"/><path d="M18 34.5 L12 34.5 L2 38 L12 41.5 L18 41.5 Z" fill="${BRASS}" stroke-width="2.2"/></g>`
        + foe(10, 52, 0.36) + `<path d="${starPath(8, 40, 6, 2.2, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 鉤鐮（方陣）：一支槍頭旁邊長出一把彎鉤的長槍，彎鉤勾住一隻往後倒的小怪的腳，小怪頭上轉著暈星
    hookSpear: `<g transform="rotate(10 30 46)"><path d="M2 46 L44 46" stroke-width="6.5"/><path d="M2 46 L44 46" stroke="${WOOD}" stroke-width="3.4"/>`
        + `<path d="M43 42 L58 46 L43 50 Z" fill="${STEEL}" stroke-width="2.2"/><path d="M42 44 Q50 32 40 28 Q45 36 39 43 Z" fill="${STEEL}" stroke-width="2.2"/><path d="M43 40 Q46 34 42 31" stroke="${EDGE_SHINE}" stroke-width="1.2"/></g>`
        + `<g transform="rotate(-40 44 20)">${foe(44, 20, 0.4)}</g>`
        + `<path d="${starPath(26, 8, 4.5, 1.8, 5)}" fill="#fff59d" stroke-width="1.4"/><path d="${starPath(38, 4, 4, 1.6, 5)}" fill="#fff59d" stroke-width="1.4"/><path d="${starPath(50, 8, 4.5, 1.8, 5)}" fill="#fff59d" stroke-width="1.4"/>`,
    // 槍花（方陣）：一支長槍往右刺，槍尖抖出一朵白梅（五瓣、金蕊），梅花後扇出四道槍影，各刺中一隻小怪
    spearFlower: foe(58, 10, 0.26) + foe(60, 30, 0.26) + foe(56, 50, 0.26)
        + `<g opacity="0.5">${spear(20, 44, 54, 14, 12, 3.5)}${spear(20, 44, 54, 48, 12, 3.5)}</g>` + spear(2, 44, 52, 30, 14)
        + [0, 1, 2, 3, 4].map(i => { const a = i * Math.PI * 2 / 5 - Math.PI / 2; return `<circle cx="${(30 + Math.cos(a) * 6).toFixed(1)}" cy="${(36 + Math.sin(a) * 6).toFixed(1)}" r="5" fill="#fffdf5" stroke-width="1.8"/>`; }).join('')
        + `<circle cx="30" cy="36" r="4.4" fill="#fffdf5" stroke="none"/><circle cx="30" cy="36" r="2.4" fill="#ffd54f" stroke-width="1.2"/>`,
    // 磨槍（方陣）：一塊灰色磨刀石，槍頭斜架在上面磨，磨的地方迸出火星，磨好的槍尖亮起一顆金色四角星
    whetSpear: `<path d="M4 46 L40 40 L46 50 L10 58 Z" fill="#90a4ae" stroke-width="2.8"/><path d="M8 47 L38 42" stroke="#cfd8dc" stroke-width="2"/>`
        + spear(2, 22, 52, 40, 18, 5)
        + [[30, 30], [24, 26], [36, 24]].map(([x, y]) => `<path d="M34 38 L${x} ${y}" stroke="#ffd54f" stroke-width="1.8"/>`).join('')
        + `<path d="M54 26 Q55 34 62 35 Q55 36 54 44 Q53 36 46 35 Q53 34 54 26 Z" fill="#fff59d" stroke-width="1.8"/>`,
    // 隨刺（方陣）：左邊一把大劍往下砍，右邊一支長槍跟著往同一隻小怪刺，兩者之間一道金色的「跟上」弧
    followStab: `<g transform="rotate(35 18 22)"><rect x="14" y="2" width="8" height="30" rx="1.5" fill="${STEEL}" stroke-width="2.6"/><path d="M18 5 L18 28" stroke="${EDGE_SHINE}" stroke-width="1.4"/><rect x="8" y="31" width="20" height="5" rx="1.5" fill="${BRASS}" stroke-width="2.2"/><rect x="15.5" y="36" width="5" height="9" fill="${WOOD}" stroke-width="2"/></g>`
        + foe(40, 40, 0.42) + spear(64, 62, 46, 46, 13, 4)
        + duoStroke('M20 44 Q30 60 54 60', '#ffd54f', 2.4) + `<path d="${starPath(44, 30, 6, 2.2, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 英靈（稀有，方陣）：一個淡青色、半透明的長槍兵身影（頭盔、身體、往下漸淡），手持發光的長槍往右刺，身邊飄著光點
    heroicSpirit: `<path d="M17 32 Q16 20 28 18 Q40 20 39 32 L38 46 Q36 52 33 48 Q30 56 27 49 Q24 56 21 48 Q18 52 17 46 Z" fill="#b3e5fc" fill-opacity="0.8" stroke-width="2.6"/>`
        + `<path d="M17 25 Q28 8 39 25 Z" fill="#e1f5fe" stroke-width="2.4"/><path d="M15 26 L41 26" stroke-width="4"/><path d="M15 26 L41 26" stroke="#e1f5fe" stroke-width="1.8"/>`
        + `<path d="M18 14 Q28 0 40 10 Q32 8 28 14" fill="#e1f5fe" stroke-width="2.2"/>`
        + `<path d="M24 29 L24 36 M32 29 L32 36" stroke="#01579b" stroke-width="2.6"/>`
        + spear(8, 46, 62, 32, 14, 4, '#e1f5fe')
        + [[8, 16], [48, 14], [46, 56], [12, 60]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#e1f5fe" stroke-width="1.2"/>`).join(''),
    // 鐵索（稀有，方陣）：左右兩支豎著的長槍之間拉著一串下垂的鐵環，鐵索中間勒住一隻小怪（星）
    ironChain: spear(8, 60, 8, 4, 12, 4) + spear(56, 60, 56, 4, 12, 4)
        + [0, 1, 2, 3, 4, 5, 6].map(i => { const t = (i + 0.5) / 7, x = 8 + 48 * t, y = 28 + Math.sin(t * Math.PI) * 10; return i % 2 ? `<path d="M${(x - 4).toFixed(1)} ${y.toFixed(1)} L${(x + 4).toFixed(1)} ${y.toFixed(1)}" stroke-width="5"/><path d="M${(x - 4).toFixed(1)} ${y.toFixed(1)} L${(x + 4).toFixed(1)} ${y.toFixed(1)}" stroke="#78909c" stroke-width="2.4"/>` : `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="4.6" ry="3" fill="none" stroke="#b0bec5" stroke-width="2.4"/>`; }).join('')
        + foe(32, 50, 0.32) + `<path d="${starPath(32, 30, 5, 2, 5)}" fill="#fff59d" stroke-width="1.5"/>`,
    spearFlurry: foe(52, 16, 0.48)
        + `<g opacity="0.45">${spear(10, 62, 46, 30, 14)}${spear(0, 52, 38, 20, 14)}</g>`
        + spear(2, 60, 46, 22, 15)
        + duoStroke('M4 44 L14 36 M14 62 L24 54', '#eceff1', 2.2)
        + [[44, 22, 6], [50, 28, 4.4], [40, 15, 4]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.4, 5)}" fill="#ffd54f" stroke-width="1.5"/>`).join(''),
    // 扇射（弩陣）：左下一把弩，弩口前一片淡金的扇形，四支弩箭呈扇形散開飛出去（連弩是平行的一排）
    fanShot: [-98, -68, -38, -8].map(d => { const a = d * Math.PI / 180; return duoStroke(`M${(20 + Math.cos(a) * 16).toFixed(1)} ${(46 + Math.sin(a) * 16).toFixed(1)} L${(20 + Math.cos(a) * 24).toFixed(1)} ${(46 + Math.sin(a) * 24).toFixed(1)}`, '#ffe082', 2)
        + arrow(20 + Math.cos(a) * 22, 46 + Math.sin(a) * 22, 20 + Math.cos(a) * 42, 46 + Math.sin(a) * 42, STEEL, '#90caf9', 0.8); }).join('')
        + crossbow(13, 53, -45, 0.7),
    // 旋風斬（狂戰）：大劍橫在中間，外面三段鋼白的弧形刀光繞成一整圈（帶箭頭，轉的方向），左上、右下兩隻小怪被掃中
    // 怒甲（狂戰）：一件金色鱗甲胸甲（左右兩片護肩、胸前一排排六角鱗片），右上一片鱗被擊中裂開飛出，一隻小怪的爪子打在甲上（星）
    rageWard: `<path d="M14 14 L24 10 Q32 16 40 10 L50 14 L54 26 L48 30 L48 54 Q32 62 16 54 L16 30 L10 26 Z" fill="#ffd54f" stroke-width="3"/>`
        + `<path d="M6 26 Q6 12 20 12 L22 22 Q14 22 12 30 Z" fill="${STEEL}" stroke-width="2.6"/><path d="M58 26 Q58 12 44 12 L42 22 Q50 22 52 30 Z" fill="${STEEL}" stroke-width="2.6"/>`
        + `<path d="M24 10 Q32 18 40 10" stroke="#f9a825" stroke-width="2"/><path d="M10 26 L16 30 M54 26 L48 30" stroke="#f9a825" stroke-width="2"/>`
        + [0, 1, 2, 3].map(r => [0, 1, 2].map(c => { const x = 22 + c * 10 + (r % 2 ? 5 : 0), y = 24 + r * 8; return x > 46 ? '' : `<path d="M${x - 4} ${y} Q${x} ${y + 6} ${x + 4} ${y}" stroke="#f9a825" stroke-width="1.6"/>`; }).join('')).join('')
        + `<path d="M22 16 Q24 22 20 28" stroke="#fff8e1" stroke-width="2"/>`
        + `<path d="M46 2 L52 0 L54 6 L48 8 Z" fill="#ffd54f" stroke-width="1.8"/><path d="M56 8 L60 6 L60 11 Z" fill="#ffd54f" stroke-width="1.4"/>`
        + foe(58, 52, 0.28) + `<path d="${starPath(50, 42, 6, 2.4, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 飛斧（狂戰）：一把單刃手斧轉著飛出去（後面一圈白色旋痕），飛到底再沿著虛線弧飛回來，路上砍中一隻小怪
    throwAxe: duoStroke('M10 54 Q30 4 56 18', '#eceff1', 2).replace(/stroke-width="(\d+\.?\d*)"/g, 'stroke-width="$1" stroke-dasharray="4 4"')
        + duoStroke('M26 36 A12 12 0 0 1 46 30', '#eceff1', 2.6)
        + `<g transform="rotate(-20 40 22)"><path d="M28 34 L46 16" stroke-width="7"/><path d="M28 34 L46 16" stroke="${WOOD}" stroke-width="3.6"/>`
        + `<path d="M42 12 Q50 4 56 14 Q58 22 50 26 L46 20 Z" fill="${STEEL}" stroke-width="2.6"/><path d="M52 8 Q58 14 52 24" stroke="#ffffff" stroke-width="1.6"/></g>`
        + foe(14, 50, 0.34) + `<path d="${starPath(20, 40, 6, 2.2, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 雷擊（狂戰）：一把豎著的大劍，劍尖上方一道黃白鋸齒閃電劈下來，落在兩隻小怪中間，地上一圈電光
    thunderChop: placeAt(10, 62, -70, greatswordL(36))
        + `<path d="M40 0 L30 22 L40 22 L28 46 L46 18 L36 18 L46 0 Z" fill="#fff176" stroke-width="2.6"/><path d="M40 4 L34 18 L40 18" stroke="#ffffff" stroke-width="1.6"/>`
        + `<ellipse cx="32" cy="52" rx="20" ry="6" stroke="#fff176" stroke-width="2.4"/>` + foe(14, 46, 0.3) + foe(52, 44, 0.3)
        + duoStroke('M24 50 L18 56 M40 50 L46 58', '#fff176', 1.8),
    // 衝撞（狂戰）：一對金色的大牛角（角根一塊深色額頭）朝右猛頂，角尖把一隻小怪頂飛，後面三道速度線、腳下揚塵
    bullRush: duoStroke('M2 22 L14 22 M2 34 L12 34 M2 46 L14 46', '#fffdf5', 2)
        + `<path d="M16 30 Q22 22 32 24 Q38 28 34 38 Q26 42 18 38 Z" fill="#5d4037" stroke-width="2.6"/>`
        + `<path d="M30 24 Q40 8 56 10 Q44 14 38 28 Z" fill="#ffd54f" stroke-width="2.6"/><path d="M32 38 Q44 50 58 46 Q46 44 38 32 Z" fill="#ffd54f" stroke-width="2.6"/>`
        + `<path d="M36 16 Q44 11 52 11" stroke="#fff8e1" stroke-width="1.6"/>`
        + `<g transform="rotate(35 56 24)">${foe(56, 24, 0.3)}</g>` + `<path d="${starPath(56, 12, 5, 2, 5)}" fill="#fff59d" stroke-width="1.4"/>`
        + `<circle cx="20" cy="54" r="4" fill="#d7ccc8" stroke-width="1.6"/><circle cx="30" cy="56" r="3" fill="#d7ccc8" stroke-width="1.4"/>`,
    // 頭槌（狂戰）：戰士的臉（膚色、皺眉、咬牙）戴著鋼盔往右一頭撞上小怪，撞點一顆大金星，小怪頭上轉著暈星
    headbutt: `<path d="M8 30 Q8 50 22 52 Q36 50 36 32 Z" fill="#ffcc80" stroke-width="2.8"/>`
        + `<path d="M14 36 L20 38 M26 38 L32 35" stroke-width="2.4"/><path d="M15 45 L29 45" stroke-width="2.4"/><path d="M17 45 L17 47 M21 45 L21 47 M25 45 L25 47" stroke-width="1.4"/>`
        + `<path d="M5 32 Q4 12 22 10 Q40 12 39 32 Z" fill="${STEEL}" stroke-width="3"/><path d="M5 30 L39 30" stroke="${STEEL_DARK}" stroke-width="3.4"/>`
        + `<ellipse cx="14" cy="20" rx="3.5" ry="5" transform="rotate(-25 14 20)" fill="#ffffff" fill-opacity="0.45" stroke="none"/>`
        + duoStroke('M2 56 L8 52', '#fffdf5', 1.8)
        + foe(56, 36, 0.36) + `<path d="${starPath(43, 24, 8, 3.2, 6)}" fill="#ffd54f" stroke-width="2"/>`
        + `<path d="${starPath(50, 10, 3.6, 1.5, 5)}" fill="#fff59d" stroke-width="1.2"/><path d="${starPath(60, 8, 3.6, 1.5, 5)}" fill="#fff59d" stroke-width="1.2"/>`,
    // 迸裂（狂戰）：大劍劈過一隻小怪，小怪身上裂開白色裂痕、碎成幾塊往外噴，兩片碎片砸中旁邊兩隻小怪
    shatter: placeAt(2, 2, 45, greatswordL(22))
        + foe(36, 38, 0.52)
        + `<path d="M30 26 L36 34 L32 40 L38 48 M42 30 L38 36" stroke="#ffffff" stroke-width="2.2"/>`
        + [[14, 22, 20], [50, 22, -30], [16, 52, 60], [48, 52, -60]].map(([x, y, r]) => `<path d="M${x - 4} ${y - 1} L${x - 1} ${y - 5} L${x + 4} ${y - 3} L${x + 3} ${y + 4} L${x - 2} ${y + 4} Z" transform="rotate(${r} ${x} ${y})" fill="#b39ddb" stroke-width="2"/>`).join('')
        + foe(6, 60, 0.24) + foe(60, 60, 0.24),
    // 背水（狂戰）：一條快見底的血條（只剩一小截綠），血條上方一團金色怒火往上竄，怒火裡一把大劍
    lastStand: `<rect x="4" y="48" width="56" height="10" rx="3" fill="#37474f" stroke-width="2.6"/><rect x="6" y="50" width="14" height="6" rx="2" fill="#81c784" stroke="none"/>`
        + `<path d="M32 46 C16 46 12 34 18 24 C22 18 22 12 20 4 C28 10 30 16 30 22 C34 16 36 10 36 4 C46 14 50 28 44 38 C42 42 38 46 32 46 Z" fill="#ffd600" stroke-width="2.6"/>`
        + `<path d="M32 42 C26 42 24 36 26 30 C28 28 28 24 28 20 C32 24 34 28 34 32 C36 30 37 27 37 24 C40 30 40 38 32 42 Z" fill="#fff8e1" stroke="none"/>`
        + placeAt(32, 44, -90, greatswordL(30)),
    // 怒影（稀有，狂戰）：一個深紫的戰士剪影（揮著大劍），外圈一層金色怒氣；前面一個小一號的金色戰士剪影，兩人背靠背一起揮
    shadowBerserker: `<circle cx="22" cy="34" r="22" fill="#ffd600" fill-opacity="0.25" stroke="none"/>`
        + `<path d="M12 60 L14 40 Q10 30 18 26 Q14 18 22 14 Q30 18 26 26 Q34 30 30 40 L32 60 Z" fill="#311b92" stroke="#ffd600" stroke-width="2.4"/>`
        + placeAt(30, 30, -50, greatswordL(30).replace(/fill="[^"]*"/g, 'fill="#4527a0"'))
        + `<path d="M40 60 L42 42 Q38 34 44 30 Q41 24 47 21 Q53 24 50 30 Q56 34 52 42 L54 60 Z" fill="${STEEL}" stroke-width="2.4"/>`
        + placeAt(52, 34, -40, greatswordL(26)),
    // 劍陣（稀有，狂戰）：四把大劍像風車葉一樣沿著同一個方向繞圈（劍身沿著圓的切線），每把劍後面拖一道金色弧光，中間一團金色怒氣
    swordStorm: `<circle cx="32" cy="32" r="7" fill="#ffd600" stroke-width="2.4"/>`
        + [0, 90, 180, 270].map(b => { const r = (b - 25) * Math.PI / 180; return duoStroke(arcD(32, 32, 27, b - 75, b - 30), '#ffe082', 2.8) + placeAt(32 + Math.cos(r) * 7, 32 + Math.sin(r) * 7, b + 10, greatswordL(25)); }).join(''),
    whirlwind: foe(9, 11, 0.36) + foe(55, 53, 0.36)
        + [0, 120, 240].map(b => duoStroke(arcD(32, 32, 25, b + 10, b + 95), '#eceff1', 3.2) + `<path d="${arrowHeadAt(32 + 25 * Math.cos((b + 100) * Math.PI / 180), 32 + 25 * Math.sin((b + 100) * Math.PI / 180), b + 190, 8, 5)}" fill="#eceff1" stroke-width="1.6"/>`).join('')
        + placeAt(14, 44, -34, greatswordL(42)),
    // 劍氣（狂戰）：大劍斜斜揮過，劍尖前飛出一道金黃的月牙劍氣，穿過一隻小怪
    swordWave: placeAt(4, 60, -42, greatswordL(36))
        + `<path d="M30 8 C46 12 56 22 58 38 C50 28 40 20 26 18 Z" fill="#ffd600" stroke-width="3"/>`
        + `<path d="M34 11 C46 15 53 23 55 33" stroke="#fffde7" stroke-width="2"/>`
        + foe(50, 46, 0.45) + duoStroke('M42 40 L58 52', '#fffde7', 2.2),
    rageScar: foe(36, 38, 0.85)
        + [[14, 14, 58, 52], [56, 16, 18, 56]].map(([x1, y1, x2, y2]) => gashIcon(x1, y1, x2, y2)).join('')
        + `${[[12, 22, 2.4], [60, 44, 2.2], [52, 10, 2], [22, 60, 1.8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffd600" stroke-width="1.4"/>`).join('')}`
        + placeAt(2, 62, -20, greatswordL(24)),
    // 傳說
    // 鷹旗：羅馬軍團的金鷹旗 —— 展翅金鷹、月桂環、藍色銘牌
    aquila: placeAt(32, 63, -90, rodL(34, 5, WOOD))
        + `<circle cx="32" cy="44" r="8" stroke-width="5.5"/><circle cx="32" cy="44" r="8" stroke="#7cb342" stroke-width="2.6"/>
        <rect x="21" y="52" width="22" height="9" rx="1.5" fill="#1e88e5"/><path d="M25 56.5 L39 56.5" stroke="#ffd54f" stroke-width="1.8"/>
        ${[1, -1].map(s => `<g transform="translate(32 0) scale(${s} 1)"><path d="M-2 26 C-10 24 -20 18 -26 4 C-21 7 -19 6 -17 8 C-17 4 -15 2 -13 1 C-12 6 -9 11 -3 17 Z" fill="#ffd54f"/><path d="M-6 20 C-12 16 -16 12 -19 7 M-5 15 C-9 11 -11 8 -13 4" stroke="#e0a82e" stroke-width="1.6"/></g>`).join('')}
        <path d="M27 20 C27 13 37 13 37 20 L36 31 L32 35 L28 31 Z" fill="#ffd54f"/><circle cx="34" cy="12" r="5" fill="#ffd54f"/><path d="M38 10 L43 12.5 L38 15 Z" fill="#ff8f00" stroke-width="2"/>
        <circle cx="35" cy="11" r="1.2" fill="${ICON_OUTLINE}" stroke="none"/><rect x="22" y="33" width="20" height="4.5" rx="1.5" fill="#e0a82e"/>${shine(30, 20, 2, 3.5, 20)}`,
    spartans: `<path d="M8 34 C8 14 56 14 56 34 L56 46 C50 50 46 56 44 60 L20 60 C18 56 14 50 8 46 Z" fill="#e0a82e"/>
        <path d="M24 34 L24 50 M40 34 L40 50" stroke-width="4"/><path d="M14 30 L50 30" stroke-width="4"/>
        <path d="M10 18 C14 4 50 4 54 18 C46 12 18 12 10 18 Z" fill="#1565c0"/>${shine(20, 26, 4, 2.5)}`,
    // 反射盾：方盾擋住一顆血彈，血彈變成金色沿弧線彈回去
    reflectShield: scutumAt(20, 34, 1.15)
        + duoStroke('M60 6 L44 24', '#ef9a9a', 2) + `<path d="M48 18 C52 14 56 16 56 20 C56 24 52 26 48 22 C47 21 47 19 48 18 Z" fill="#e53935" stroke-width="2.2"/>`
        + duoStroke('M36 38 C44 52 54 54 60 46', '#ffd54f', 3) + `<path d="M62 37 L61 49 L52 44 Z" fill="#ffd54f" stroke-width="2"/>`
        + `<circle cx="47" cy="50.5" r="4.5" fill="#ffca28" stroke-width="2"/>${shine(46, 49, 1.6, 1, 0)}`
        + `<path d="${starPath(35, 33, 9, 3.4, 6)}" fill="#fff59d" stroke-width="2"/>`,
    // 方陣突擊：三支長槍放平一起往前衝，前面一隻小怪被撞飛
    phalanxCharge: [16, 32, 48].map(y => spear(2, y + 4, 44, y - 2, 14, 4)).join('')
        + duoStroke('M2 10 L14 10 M2 26 L10 26 M2 42 L12 42 M2 58 L14 58', '#eceff1', 2.5) + flungFoe(54, 20, 0.42, 0.7, -0.7),
    // 巨弩：架在兩個輪子上的攻城弩，鋼弓臂、絞盤、一支巨箭架在溝槽上
    ballista: `<path d="M6 46 L58 46 L54 52 L10 52 Z" fill="${WOOD_DARK}"/><path d="M22 46 L28 32 M42 46 L36 32" stroke-width="5"/><path d="M22 46 L28 32 M42 46 L36 32" stroke="${WOOD}" stroke-width="2.4"/>`
        + `${[16, 48].map(x => `<circle cx="${x}" cy="54" r="7.5" fill="${WOOD}"/><circle cx="${x}" cy="54" r="2.5" fill="${BRASS}" stroke-width="1.8"/><path d="M${x - 5} 54 L${x - 3} 54 M${x + 3} 54 L${x + 5} 54 M${x} 49 L${x} 51 M${x} 57 L${x} 59" stroke="${WOOD_DARK}" stroke-width="1.6"/>`).join('')}`
        + crossbow(31, 27, -12, 1.25),
    // 燕尾箭：一支弩箭從左下飛來釘中小怪，從牠身上裂出三支小箭往右上散開，排成燕子尾巴的形狀
    swallowTail: arrow(38, 30, 54, 6, STEEL, '#90caf9', 0.55) + arrow(40, 32, 62, 24, STEEL, '#90caf9', 0.55) + arrow(40, 36, 60, 46, STEEL, '#90caf9', 0.55)
        + foe(30, 36, 0.55) + arrow(2, 62, 20, 44, STEEL, '#90caf9', 0.75)
        + `<path d="${starPath(21, 44, 7, 2.8, 6)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 巨人之血：一個頂天立地的戰士（頭盔、寬肩），腳邊的小怪只到他的膝蓋，身後一圈金色怒光
    giantBlood: `<circle cx="30" cy="30" r="27" fill="#ffd54f" opacity="0.35" stroke="none"/>`
        + `<path d="M12 62 L12 40 C12 32 18 28 30 28 C42 28 48 32 48 40 L48 62 Z" fill="#78909c"/><path d="M20 30 L30 44 L40 30" stroke="${BRASS}" stroke-width="3"/>`
        + `<path d="M12 40 L4 52 M48 40 L56 50" stroke-width="7"/><path d="M12 40 L4 52 M48 40 L56 50" stroke="#ffcc80" stroke-width="3.5"/>`
        + legionHelmAt(30, 22, 0.78) + foe(56, 56, 0.28)
        + duoStroke('M58 30 L58 18 M54 22 L58 17 L62 22', '#ffab40', 2.6),
    // 槍弩陣（長槍＋弩陣）：一根長槍從左下刺倒小怪（打叉的眼睛、星星），上方兩支弩箭跟著飛過去
    pikeShot: spear(2, 62, 34, 30, 14, 4.5) + `<g transform="translate(22 18) scale(0.6)"><path d="${GHOST_PATH}" fill="#b39ddb" stroke-width="4"/>
            <path d="M22 23 L29 30 M29 23 L22 30 M35 23 L42 30 M42 23 L35 30" stroke-width="4"/></g>`
        + `<path d="${starPath(34, 31, 8, 3, 6)}" fill="#fff59d" stroke-width="1.6"/>`
        + arrow(2, 22, 22, 12, STEEL, '#42a5f5', 0.65) + arrow(8, 6, 28, 4, STEEL, '#42a5f5', 0.65),
    // 刀槍不入：金色護身符文（ᛉ）擋住砍來的劍和刺來的槍，兩把都斷成兩截
    unbreakable: `<circle cx="32" cy="32" r="18" fill="#ffca28"/><circle cx="32" cy="32" r="12" fill="#fff3c4" stroke-width="2.5"/>
        <path d="M32 23 L32 42 M32 31 L25 24 M32 31 L39 24" stroke-width="3.5"/><path d="M32 23 L32 42 M32 31 L25 24 M32 31 L39 24" stroke="#e65100" stroke-width="1.6"/>`
        + placeAt(3, 59, -45, `<circle cx="-3" cy="0" r="3.4" fill="${BRASS}" stroke-width="2.2"/><rect x="-1" y="-2.6" width="11" height="5.2" rx="2" fill="${GRIP}" stroke-width="2.2"/>`
            + `<rect x="9" y="-8" width="4.5" height="16" rx="2" fill="${BRASS}" stroke-width="2.2"/><path d="M13.5 -4.5 L24 -4.5 L26 -1 L23.5 0.5 L25 4.5 L13.5 4.5 Z" fill="${STEEL}" stroke-width="2.4"/>`
            + `<path d="M15.5 -2.4 L22 -2.4" stroke="${EDGE_SHINE}" stroke-width="1.2"/>`)
        + placeAt(13, 15, -135, `<path d="M0 -4.5 L9 -4.5 L16 0 L9 4.5 L0 4.5 L2 1.5 L-1 0 Z" fill="${STEEL}" stroke-width="2.3"/><path d="M2 -2.4 L9 -2.4" stroke="${EDGE_SHINE}" stroke-width="1.2"/>`)
        + placeAt(63, 22, 156, rodL(13, 5, WOOD) + `<path d="M12 -2.5 L16 -3.5 L14 -0.5 L17 1 L13.5 2.5" fill="${WOOD}" stroke-width="2"/>`)
        + placeAt(54, 6, -70, spearHeadL(13, 4.8))
        + `${[[20, 22], [46, 21], [21, 44]].map(([x, y]) => `<path d="${starPath(x, y, 5, 1.8, 4)}" fill="#fff8e1" stroke-width="1.6"/>`).join('')}${shine(26, 25, 3, 2)}`,
    // ---- 德魯伊（druid.js）----
    // 大招「野性化身」：熊掌印
    bearform: `<ellipse cx="32" cy="42" rx="16" ry="14" fill="#8d6e63"/>${[[14, 24, -20], [24, 15, -8], [40, 15, 8], [50, 24, 20]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="8" transform="rotate(${r} ${x} ${y})" fill="#8d6e63"/><path d="M${x} ${y - 8} L${x + r / 6} ${y - 14}" stroke-width="3"/>`).join('')}
        <ellipse cx="32" cy="44" rx="9" ry="7" fill="#a1887f" stroke="none"/>${shine(26, 38, 4, 2.5)}`,
    // 流派「荒野」：一叢帶刺的藤
    // 荊棘之冠：一圈編起來的帶刺藤冠
    thorns: `${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6 + 0.2, c = Math.cos(a), s = Math.sin(a); const bx = 32 + c * 23, by = 34 + s * 13; return `<path d="M${(bx - s * 3).toFixed(1)} ${(by + c * 2).toFixed(1)} L${(32 + c * 31).toFixed(1)} ${(34 + s * 20).toFixed(1)} L${(bx + s * 3).toFixed(1)} ${(by - c * 2).toFixed(1)} Z" fill="#f1ead6" stroke-width="2"/>`; }).join('')}
        <ellipse cx="32" cy="34" rx="23" ry="13" stroke-width="10"/><ellipse cx="32" cy="34" rx="23" ry="13" stroke="#6d4c41" stroke-width="6"/>
        <path d="M9 34 C14 26 20 30 26 22 C32 28 38 20 44 23 C48 27 52 26 55 34 M11 40 C18 47 24 41 30 47 C36 42 42 48 48 44 C52 42 54 40 55 36" stroke="#7cb342" stroke-width="2.5"/>
        ${[[14, 28], [40, 21], [22, 46], [50, 43]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="2.4" transform="rotate(-25 ${x} ${y})" fill="#9ccc65" stroke-width="1.8"/>`).join('')}`,
    // 四大節
    fest_samhain: `<path d="M8 40 C8 24 18 16 32 16 C46 16 56 24 56 40 C56 52 46 58 32 58 C18 58 8 52 8 40 Z" fill="#7e57c2"/><path d="M32 16 C30 10 34 6 38 6" stroke-width="3.5"/>
        <path d="M18 34 L26 30 L26 38 Z M46 34 L38 30 L38 38 Z" fill="#ffe082" stroke-width="2"/><path d="M20 46 L24 50 L28 46 L32 50 L36 46 L40 50 L44 46" stroke="#ffe082" stroke-width="3"/>`,
    fest_imbolc: `<path d="M32 60 L32 30" stroke-width="5"/><path d="M32 60 L32 30" stroke="#7cb342" stroke-width="2.5"/><path d="M32 46 C24 46 18 40 18 34 C26 34 32 40 32 46 Z" fill="#9ccc65" stroke-width="2.5"/>
        <path d="M32 30 C22 30 18 18 24 8 C28 14 32 18 32 30 Z M32 30 C42 30 46 18 40 8 C36 14 32 18 32 30 Z" fill="#f5f5f5"/><path d="M32 30 C28 22 30 12 32 6 C34 12 36 22 32 30 Z" fill="#ffffff"/>${shine(26, 16, 2.5, 4)}`,
    fest_beltane: `<path d="M10 58 L54 50 M10 50 L54 58" stroke-width="6"/><path d="M10 58 L54 50 M10 50 L54 58" stroke="#8d6e63" stroke-width="3"/>
        <path d="M32 50 C18 50 14 38 20 28 C24 22 24 16 22 6 C32 12 36 20 36 26 C40 22 42 18 42 12 C52 22 52 36 46 44 C42 49 38 50 32 50 Z" fill="#ff7043"/>
        <path d="M32 46 C26 46 24 40 26 34 C28 31 30 30 30 26 C35 29 38 34 37 39 C37 43 35 46 32 46 Z" fill="#ffd54f" stroke="none"/>`,
    fest_lughnasadh: `${[-16, -8, 0, 8, 16].map(r => `<g transform="rotate(${r} 32 58)"><path d="M32 58 L32 18" stroke-width="4.5"/><path d="M32 58 L32 18" stroke="#c8a24a" stroke-width="2"/>
        ${[0, 1, 2, 3].map(i => `<ellipse cx="${i % 2 ? 35 : 29}" cy="${12 + i * 5}" rx="3" ry="4.5" fill="#ffd54f" stroke-width="2"/>`).join('')}</g>`).join('')}
        <path d="M22 44 C28 48 36 48 42 44" stroke="#ff8f00" stroke-width="5"/>`,
    // 聖林
    oakGrowth: `<path d="M6 54 C16 48 48 48 58 54 L58 60 L6 60 Z" fill="#5d4037"/><path d="M32 52 L32 30" stroke-width="5"/><path d="M32 52 L32 30" stroke="#7cb342" stroke-width="2.5"/>
        <path d="M32 36 C22 36 14 28 14 18 C24 18 32 26 32 36 Z M32 30 C42 30 50 22 50 12 C40 12 32 20 32 30 Z" fill="#9ccc65"/>${[[12, 44], [50, 42], [22, 56]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5" fill="#ffd54f" stroke="none"/>`).join('')}
        ${duoStroke('M52 32 L52 22 M47 27 L52 22 L57 27', '#ffd54f', 2.5)}`,
    oakHeal: `<path d="M4 20 C14 4 50 4 60 20 C50 18 14 18 4 20 Z" fill="#558b2f"/><path d="M32 18 L32 60" stroke-width="5"/><path d="M32 18 L32 60" stroke="#6d4c41" stroke-width="2.5"/>
        ${[[16, 38], [48, 34], [24, 52], [44, 52]].map(([x, y]) => `<path d="M${x} ${y - 5} L${x} ${y + 5} M${x - 5} ${y} L${x + 5} ${y}" stroke="#81c784" stroke-width="3"/>`).join('')}`,
    // 藤籬（聖林）：兩棵小橡樹擠在中間，外面圍一圈纏繞的荊棘藤（白刺朝外、幾片葉子），右下一隻小怪撞上籬笆被扎得迸火星
    vineHedge: duoStroke('M32 6 C50 6 60 18 60 33 C60 48 48 60 32 60 C16 60 4 48 4 33 C4 18 14 6 32 6 Z', '#33691e', 4.2)
        + duoStroke('M32 9 C47 4 63 20 57 34 C62 50 45 62 31 57 C14 63 1 46 7 32 C2 17 18 3 32 9 Z', '#689f38', 2.8)
        + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => { const a = i * Math.PI * 2 / 11 + 0.2, c = Math.cos(a), s = Math.sin(a), x = 32 + c * 28, y = 33 + s * 27, tx = -s, ty = c;
            return `<path d="M${(x - tx * 2.4).toFixed(1)} ${(y - ty * 2.4).toFixed(1)} L${(x + c * 6).toFixed(1)} ${(y + s * 6).toFixed(1)} L${(x + tx * 2.4).toFixed(1)} ${(y + ty * 2.4).toFixed(1)} Z" fill="#efebe9" stroke-width="1.3"/>`; }).join('')
        + leafAt(10, 22, 8, -60, '#7cb342') + leafAt(52, 52, 8, 140, '#7cb342') + leafAt(20, 56, 7, 170, '#7cb342')
        + [[24, 6], [40, 6]].map(([x, dy]) => `<path d="M${x - 2.5} ${46 + dy} L${x - 1.5} ${30 + dy} L${x + 1.5} ${30 + dy} L${x + 2.5} ${46 + dy} Z" fill="#795548" stroke-width="2.2"/>`
            + `<path d="M${x - 9} ${30 + dy} C${x - 12} ${22 + dy} ${x - 6} ${14 + dy} ${x} ${16 + dy} C${x + 6} ${14 + dy} ${x + 12} ${22 + dy} ${x + 9} ${30 + dy} C${x + 4} ${33 + dy} ${x - 4} ${33 + dy} ${x - 9} ${30 + dy} Z" fill="#558b2f" stroke-width="2.2"/>`
            + shine(x - 4, 21 + dy, 2.3, 1.4, -20)).join('')
        + foe(56, 58, 0.36) + `<path d="${starPath(50, 51, 5, 2.2, 6)}" fill="#fff3c4" stroke-width="1.4"/>`,
    // 樹皮：一面樹皮做的盾（粗糙的直紋、樹節），外面圍一圈綠葉（同戰鬥中德魯伊腳下那圈葉子）
    barkGuard: [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * 45, r = a * Math.PI / 180, x = 32 + Math.cos(r) * 25, y = 33 + Math.sin(r) * 25; return `<path d="M${x.toFixed(1)} ${(y - 5).toFixed(1)} C${(x + 5).toFixed(1)} ${(y - 2).toFixed(1)} ${(x + 4).toFixed(1)} ${(y + 4).toFixed(1)} ${x.toFixed(1)} ${(y + 5).toFixed(1)} C${(x - 4).toFixed(1)} ${(y + 4).toFixed(1)} ${(x - 5).toFixed(1)} ${(y - 2).toFixed(1)} ${x.toFixed(1)} ${(y - 5).toFixed(1)} Z" transform="rotate(${a + 90} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${i % 2 ? '#9ccc65' : '#7cb342'}" stroke-width="2"/>`; }).join('')
        + `<path d="M32 12 C40 14 46 16 47 18 C47 34 43 46 32 54 C21 46 17 34 17 18 C18 16 24 14 32 12 Z" fill="#795548"/>`
        + `<path d="M25 20 C24 30 26 40 29 48 M32 16 C31 26 33 38 32 50 M39 20 C40 30 38 40 35 48" stroke="#4e342e" stroke-width="2"/>`
        + `<ellipse cx="36" cy="30" rx="3" ry="4" fill="#5d4037" stroke-width="1.8"/>${shine(24, 22, 2, 4, 20)}`,
    // 巨熊
    // 熊衝：怒吼的熊頭往右上衝，身後拖速度線和一串揚起的塵土，前面一隻小怪被撞飛（星星）
    bearCharge: duoStroke('M2 34 L14 34 M4 44 L16 44 M2 54 L12 54', '#d7ccc8', 3)
        + [[8, 58, 5], [16, 60, 4], [4, 50, 3.5]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#a1887f" stroke-width="2"/>`).join('')
        + `<g transform="translate(12 18) scale(0.66)">${roarBearHead()}</g>`
        + foe(52, 14, 0.36) + `<path d="${starPath(46, 22, 7, 2.8, 6)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 熊耳朵的時鐘：化身撐更久（局外強化）
    bearTime: `<circle cx="13" cy="15" r="8" fill="#8d6e63"/><circle cx="51" cy="15" r="8" fill="#8d6e63"/><circle cx="32" cy="36" r="24" fill="#8d6e63"/><circle cx="32" cy="36" r="17" fill="#fff3e0"/>
        <path d="M32 24 L32 36 L41 41" stroke-width="4"/>${[0, 1, 2, 3].map(i => { const a = i * Math.PI / 2; return `<circle cx="${(32 + Math.cos(a) * 13).toFixed(1)}" cy="${(36 + Math.sin(a) * 13).toFixed(1)}" r="1.6" fill="#1b1424" stroke="none"/>`; }).join('')}`,
    // 荒野
    // 纏根：從地裡竄出的根把一隻怪的下半身綁住
    // 蒲公英（野性）：一朵白絨球的蒲公英，絨毛一團團被吹走，飛向右邊一隻小怪
    dandelion: `<path d="M8 62 Q10 56 6 52 L12 56 Q12 50 16 48 L16 56 Q20 52 24 54 Q18 58 16 62 Z" fill="#7cb342" stroke-width="2"/>`
        + `<path d="M16 62 Q20 44 18 30" stroke-width="5"/><path d="M16 62 Q20 44 18 30" stroke="#9ccc65" stroke-width="2.6"/>`
        + `<circle cx="18" cy="22" r="13" fill="#ffffff" fill-opacity="0.35" stroke-width="2"/>`
        + Array.from({ length: 16 }, (_, i) => { const a = i / 16 * Math.PI * 2, x = 18 + Math.cos(a) * 12, y = 22 + Math.sin(a) * 12; return `<path d="M${(18 + Math.cos(a) * 3).toFixed(1)} ${(22 + Math.sin(a) * 3).toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)}" stroke="#ffffff" stroke-width="1.2"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.3" fill="#ffffff" stroke="none"/>`; }).join('')
        + `<circle cx="18" cy="22" r="3" fill="#fff59d" stroke-width="1.4"/>`
        + [[38, 16], [46, 26], [40, 34]].map(([x, y]) => `<g transform="translate(${x} ${y}) rotate(30)"><path d="M0 -6 L-5 -9 M0 -6 L-2 -10.5 M0 -6 L2 -10.5 M0 -6 L5 -9 M0 -6 L0 2" stroke="#ffffff" stroke-width="1.3"/><ellipse cx="0" cy="3" rx="1.4" ry="2.2" fill="#8d6e63" stroke-width="0.9"/></g>`).join('')
        + foe(54, 52, 0.42),
    // 種雨（野性）：一朵深色的雲，下面三顆荊棘種子直直落下（後面拖著淡綠的落痕），砸向地上的小怪
    seedRain: `<path d="M10 22 C4 22 4 12 12 12 C12 4 24 2 28 8 C32 2 46 4 46 12 C56 12 56 22 48 22 Z" fill="#78909c" stroke-width="2.6"/><path d="M14 14 C16 10 22 9 24 12" stroke="#cfd8dc" stroke-width="2"/>`
        + [[16, 38], [32, 46], [46, 34]].map(([x, y]) => `<path d="M${x} ${y - 14} L${x} ${y - 4}" stroke="#c5e1a5" stroke-width="2.4" stroke-dasharray="2.5 2.5"/>` + burrAt(x, y, 0.4)).join('')
        + foe(30, 58, 0.3) + `<ellipse cx="30" cy="62" rx="22" ry="2.5" fill="#5d4037" stroke="none"/>`,
    // 常春藤（野性）：一隻小怪身上爬滿常春藤（深綠的心形葉、一條藤繞了兩圈），頭上冒一滴汁
    ivy: foe(32, 34, 0.8)
        + duoStroke('M10 56 C20 62 40 44 54 50 M12 42 C24 48 40 34 52 40', '#33691e', 3)
        + [[14, 54, 200], [26, 54, -30], [40, 46, 160], [50, 50, 20], [18, 44, 150], [32, 40, -20], [46, 38, 170]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 0 Q-6 1 -5.5 5 L-2 4 L0 8.5 L2 4 L5.5 5 Q6 1 0 0 Z" fill="#2e7d32" stroke-width="1.5"/><path d="M0 1 L0 6" stroke="#a5d6a7" stroke-width="0.9"/></g>`).join(''),
    // 向日葵（野性）：一朵向日葵（黃花瓣、深褐花盤）站在地上，朝右邊一隻小怪噴出三顆黑白條紋的瓜子
    sunflower: `<ellipse cx="18" cy="60" rx="14" ry="3" fill="#5d4037" stroke="none"/><path d="M18 60 Q16 44 18 30" stroke-width="5"/><path d="M18 60 Q16 44 18 30" stroke="#7cb342" stroke-width="2.8"/>`
        + leafAt(17, 48, 13, 200, '#689f38') + leafAt(18, 42, 13, -20, '#7cb342')
        + Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return `<path d="M${(18 + c * 6 - s * 3).toFixed(1)} ${(22 + s * 6 + c * 3).toFixed(1)} L${(18 + c * 15).toFixed(1)} ${(22 + s * 15).toFixed(1)} L${(18 + c * 6 + s * 3).toFixed(1)} ${(22 + s * 6 - c * 3).toFixed(1)} Z" fill="${i % 2 ? '#fdd835' : '#f9a825'}" stroke-width="1.5"/>`; }).join('')
        + `<circle cx="18" cy="22" r="7.5" fill="#5d4037" stroke-width="2"/><path d="M13 19 L23 25 M13 25 L23 19 M18 15 L18 29" stroke="#8d6e63" stroke-width="1"/>`
        + [[36, 22, 10], [44, 28, 20], [38, 36, 30]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M5 0 Q0 -3.4 -4.5 -1.2 Q-5.5 0 -4.5 1.2 Q0 3.4 5 0 Z" fill="#263238" stroke-width="1.2"/><path d="M-3.4 0 L3.4 0" stroke="#eceff1" stroke-width="1"/></g>`).join('')
        + foe(54, 44, 0.42),
    // 護身藤（野性）：德魯伊（綠斗篷小人）腳下竄出兩條帶刺的藤，彎彎地抽向左右兩隻小怪
    snareGuard: foe(10, 26, 0.38) + foe(54, 26, 0.38)
        + `<ellipse cx="32" cy="60" rx="14" ry="3" fill="#5d4037" stroke="none"/>`
        + duoStroke('M28 60 C18 58 10 48 12 36', '#558b2f', 4) + duoStroke('M36 60 C46 58 54 48 52 36', '#558b2f', 4)
        + [[16, 52, -1], [12, 44, -1], [48, 52, 1], [52, 44, 1]].map(([x, y, s]) => `<path d="M${x} ${y - 2} L${x + s * 5} ${y - 3} L${x} ${y + 2} Z" fill="#f1ead6" stroke-width="1.2"/>`).join('')
        + `<path d="M24 60 L27 38 Q32 32 37 38 L40 60 Z" fill="#558b2f" stroke-width="2.4"/><circle cx="32" cy="32" r="5.5" fill="#ffcc80" stroke-width="2"/><path d="M26.5 32 Q32 22 37.5 32 Q32 28 26.5 32 Z" fill="#33691e" stroke-width="1.8"/>`,
    // 荊鞭（野性）：一條帶米白尖刺的粗綠藤鞭甩成 S 形，鞭梢抽中一隻小怪，啪一顆星
    thornWhip: `<path d="M2 62 L5 44 Q10 38 15 44 L18 62 Z" fill="#558b2f" stroke-width="2.4"/><circle cx="10" cy="38" r="5.5" fill="#ffcc80" stroke-width="2"/><path d="M4.5 38 Q10 28 15.5 38 Q10 34 4.5 38 Z" fill="#33691e" stroke-width="1.8"/>`
        + `<path d="M16 48 C30 52 22 30 34 28 C46 26 40 12 54 12" stroke-width="9"/><path d="M16 48 C30 52 22 30 34 28 C46 26 40 12 54 12" stroke="#33691e" stroke-width="6"/><path d="M16 48 C30 52 22 30 34 28 C46 26 40 12 54 12" stroke="#7cb342" stroke-width="2.6"/>`
        + `<circle cx="16" cy="48" r="3.5" fill="#ffcc80" stroke-width="1.8"/>` + duoStroke('M8 22 Q16 14 26 16 M4 28 Q10 22 18 22', '#dcedc8', 1.8)
        + [[24, 46, 0, 6], [27, 36, -6, 0], [38, 27, 0, -6], [44, 20, 6, 2], [50, 13, 0, -6]].map(([x, y, dx, dy]) => `<path d="M${x - 2} ${y} L${x + dx} ${y + dy} L${x + 2} ${y} Z" fill="#f1ead6" stroke-width="1.2"/>`).join('')
        + foe(54, 34, 0.36) + `<path d="${starPath(58, 20, 6, 2.4, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 根矛（野性）：地面裂開，一根尖頭米白的褐色樹根往上戳穿一隻小怪，旁邊兩顆荊棘種子（是種子砸出來的）
    rootSpike: `<ellipse cx="32" cy="58" rx="24" ry="4.5" fill="#3e2723" stroke-width="2.4"/><path d="M12 58 L22 56 L28 59 L38 56 L50 58" stroke="#1b0f0b" stroke-width="1.6"/>`
        + foe(32, 36, 0.6)
        + `<path d="M26 58 Q28 34 32 8 Q36 34 38 58 Z" fill="#6d4c41" stroke-width="2.4"/><path d="M30 54 Q31 34 32 16" stroke="#a1887f" stroke-width="1.6"/>`
        + `<path d="M29 18 L32 6 L35 18 Z" fill="#f1ead6" stroke-width="1.6"/>`
        + burrAt(12, 30, 0.32) + burrAt(52, 22, 0.32),
    // 刺環（稀有，野性）：德魯伊（綠斗篷小人）身邊一圈淡綠虛線軌道，上面六顆荊棘種球繞著轉
    burrRing: `<ellipse cx="32" cy="38" rx="27" ry="20" fill="none" stroke="#c5e1a5" stroke-width="2.2" stroke-dasharray="4 4"/>`
        + `<path d="M24 58 L27 36 Q32 30 37 36 L40 58 Z" fill="#558b2f" stroke-width="2.4"/><circle cx="32" cy="30" r="5.5" fill="#ffcc80" stroke-width="2"/><path d="M26.5 30 Q32 20 37.5 30 Q32 26 26.5 30 Z" fill="#33691e" stroke-width="1.8"/>`
        + Array.from({ length: 6 }, (_, i) => { const a = i / 6 * Math.PI * 2 + 0.3; return burrAt(32 + Math.cos(a) * 27, 38 + Math.sin(a) * 20, 0.34); }).join(''),
    // 根海（稀有，野性）：一排四隻小怪，每隻腳下都裂開竄出一叢尖樹根，地面整片龜裂
    rootSea: `<rect x="2" y="52" width="60" height="10" rx="3" fill="#3e2723" stroke-width="2.4"/><path d="M4 56 L14 54 L22 58 L32 54 L42 58 L50 54 L60 57" stroke="#1b0f0b" stroke-width="1.6"/>`
        + [[12, 30], [32, 20], [52, 30]].map(([x, y]) => foe(x, y, 0.4)).join('')
        + [12, 32, 52].map(x => [[-6, 16, -3], [0, 24, 0], [6, 16, 3]].map(([dx, h, l]) => `<path d="M${x + dx - 2.6} 56 Q${x + dx} ${56 - h * 0.5} ${x + dx + l} ${56 - h} Q${x + dx + 1} ${56 - h * 0.5} ${x + dx + 2.6} 56 Z" fill="#6d4c41" stroke-width="1.6"/>`).join('')).join(''),
    seedRoot: `<ellipse cx="32" cy="58" rx="26" ry="4.5" fill="#5d4037" stroke-width="2.5"/>` + foe(32, 28, 0.85)
        + duoStroke('M10 58 C12 48 22 50 26 42 C30 36 40 40 44 34 C46 30 50 30 52 32', '#8d6e63', 3.5) + duoStroke('M54 58 C52 48 42 50 38 44 C34 38 24 42 18 36 C16 34 13 34 12 36', '#7cb342', 3.5)
        + `${[[52, 32], [12, 36], [30, 39]].map(([x, y]) => `<ellipse cx="${x}" cy="${y - 4}" rx="2.4" ry="4" transform="rotate(30 ${x} ${y - 4})" fill="#9ccc65" stroke-width="1.6"/>`).join('')}`,
    // 撒種：三顆荊棘種子散開拋出去
    seedCount: `<path d="M8 58 C10 46 14 40 18 36 M30 60 C30 48 32 36 32 28 M54 58 C52 46 50 40 46 36" stroke="#c5e1a5" stroke-width="2.5" stroke-dasharray="3 4"/>`
        + burrAt(15, 30, 0.95) + burrAt(32, 17, 1.05) + burrAt(49, 30, 0.95) + duoStroke('M56 46 L56 58 M50 52 L62 52', '#81c784', 3),
    // 疾播：一串荊棘種子排成一列飛，後面拖著風
    seedRate: duoStroke('M2 22 L12 22 M2 32 L10 32 M2 42 L12 42', '#dcedc8', 2.5) + burrAt(20, 32, 0.62) + burrAt(34, 32, 0.8) + burrAt(51, 32, 1.05),
    // 刺花：一朵五瓣淡綠的花（花心是荊棘種球），一圈米白的彎刺從花朝外射出去
    thornBloom: `<g transform="translate(32 32) scale(1.4) translate(-32 -34)">` + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * 45 + 22.5; return `<g transform="rotate(${a} 32 34)"><path d="M54 34 C48 32.5 44 32 40 31 C41.5 33 41.5 35 40 37 C44 36 48 35.5 54 34 Z" fill="#f1ead6" stroke-width="1.8"/></g>`; }).join('')
        + [0, 1, 2, 3, 4].map(i => `<g transform="rotate(${i * 72 - 90} 32 34)"><path d="M32 34 C38 26 46 28 48 34 C46 40 38 42 32 34 Z" fill="#c5e1a5" stroke-width="2.2"/><path d="M36 34 L44 34" stroke="#8bc34a" stroke-width="1.6"/></g>`).join('')
        + burrAt(32, 34, 0.7) + '</g>',
    // 彈種：種子砸中一隻怪、彈起來再砸下一隻
    seedBounce: foe(18, 46, 0.42) + foe(42, 46, 0.42)
        + `<path d="M4 8 Q14 8 18 36 Q28 6 40 36" stroke="#c5e1a5" stroke-width="2.8" stroke-dasharray="3.5 4"/>`
        + `<path d="${starPath(18, 36, 7, 3, 6)}" fill="#dcedc8" stroke-width="1.8"/>` + `<path d="${starPath(40, 36, 7, 3, 6)}" fill="#dcedc8" stroke-width="1.8"/>`
        + `<path d="M40 36 Q48 14 56 22" stroke="#c5e1a5" stroke-width="2.8" stroke-dasharray="3.5 4"/>` + burrAt(54, 20, 0.75),
    // 飛葉（聖林）：一片橡葉（圓裂片、葉脈）拖著淡綠的飛行痕，從左上斜斜割穿兩隻怪，被割到的那隻冒一顆星
    // 毒菇（荒野）：一朵棕色圓傘的蘑菇（奶白斑點、淺色菌褶、奶白菇柄），一隻小怪的腳碰到它，傘頂噴出一團黃綠孢子雲、飄著小孢子點
    mushroom: `<g fill="#dce775" stroke="#827717" stroke-width="2">${[[22, 16, 9], [34, 10, 10], [46, 17, 8], [30, 22, 8], [42, 25, 7]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`
        + `<g fill="#f9fbe7" stroke="none">${[[26, 12], [38, 8], [44, 20], [32, 20]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8"/>`).join('')}</g>`
        + `<ellipse cx="30" cy="60" rx="18" ry="3.5" fill="#000" fill-opacity="0.3" stroke="none"/>`
        + `<path d="M24 60 C22 52 23 46 25 42 L35 42 C37 46 38 52 36 60 Z" fill="#efebe9" stroke-width="2.4"/>`
        + `<ellipse cx="30" cy="42" rx="17" ry="4" fill="#d7ccc8" stroke-width="2.2"/>`
        + `<path d="M12 42 C12 26 48 26 48 42 C40 39 20 39 12 42 Z" fill="#9c6b48" stroke-width="2.6"/>`
        + `<g fill="#fff8e1" stroke-width="1.4"><circle cx="22" cy="35" r="3"/><circle cx="33" cy="31" r="2.4"/><circle cx="41" cy="37" r="2"/></g>`
        + foe(54, 50, 0.42),
    leafBlade: `<path d="M2 4 L40 33 L33 40 Z" fill="#e6ee9c" stroke="none" opacity="0.8"/><path d="M2 4 L38 35 L35 38 Z" fill="#fff" stroke="none"/>`
        + foe(17, 22, 0.5) + `<path d="${starPath(21, 18, 7, 2.8, 6)}" fill="#fff3c4" stroke-width="1.6"/>`
        + foe(55, 57, 0.34)
        + bladeLeaf(38, 38, 50, 45),
    // 林鴞（聖林）：一隻正面的貓頭鷹張開褐色翅膀（羽尖分開、淺色心形臉盤、黃眼、橘喙、耳羽）往右下俯衝，爪下一隻小怪冒星；左上一截橡樹枝和葉子是牠飛出來的地方
    oakOwl: `<path d="M0 10 C10 8 18 10 26 6" stroke-width="5"/><path d="M0 10 C10 8 18 10 26 6" stroke="#795548" stroke-width="3"/>` + leafAt(8, 10, 9, -70, '#7cb342') + leafAt(18, 9, 8, 60, '#9ccc65')
        + foe(52, 52, 0.4) + `<path d="${starPath(48, 46, 7, 2.8, 6)}" fill="#fff59d" stroke-width="1.6"/>`
        + `<g transform="translate(34 32) rotate(18)">`
        + [-1, 1].map(sd => `<path d="M${sd * 4} -4 Q${sd * 14} -14 ${sd * 24} -10 L${sd * 21} -5 L${sd * 23} -1 L${sd * 18} 0 L${sd * 19} 4 L${sd * 13} 3 Q${sd * 7} 6 ${sd * 4} 4 Z" fill="#6d4c41" stroke-width="2.2"/><path d="M${sd * 7} -5 Q${sd * 14} -9 ${sd * 21} -8" stroke="#8d6e63" stroke-width="1.4"/>`).join('')
        + `<ellipse cx="0" cy="2" rx="8" ry="11" fill="#a1887f" stroke-width="2.4"/><path d="M-7 -6 L-6.5 -14 L-2.5 -9 Z M7 -6 L6.5 -14 L2.5 -9 Z" fill="#a1887f" stroke-width="2"/>`
        + `<circle cx="-3.4" cy="-4" r="4" fill="#efebe9" stroke="none"/><circle cx="3.4" cy="-4" r="4" fill="#efebe9" stroke="none"/>`
        + `<circle cx="-3.4" cy="-4.3" r="2.6" fill="#ffca28" stroke-width="1.4"/><circle cx="3.4" cy="-4.3" r="2.6" fill="#ffca28" stroke-width="1.4"/><circle cx="-3.4" cy="-4.3" r="1.2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="3.4" cy="-4.3" r="1.2" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<path d="M-1.5 -1.5 L1.5 -1.5 L0 2 Z" fill="#ffa000" stroke-width="1.2"/>${[[-3, 5], [2, 6.5], [-0.5, 9], [3.5, 3.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1" fill="#5d4037" stroke="none"/>`).join('')}</g>`,
    // 爬藤（荒野）：左下一顆落地的種子，冒出一條彎彎曲曲的綠藤（兩邊交錯長葉、幾根白刺）一路爬到右上，藤尖捲住一隻小怪的腳，小怪冒星
    creepVine: foe(52, 18, 0.46) + `<path d="${starPath(46, 22, 7, 2.8, 6)}" fill="#fff59d" stroke-width="1.6"/>`
        + duoStroke('M10 54 C18 44 14 38 24 36 C34 34 30 26 40 26 C46 26 48 32 54 28', '#689f38', 4)
        + `<path d="M54 28 C60 24 58 18 53 20" stroke="#689f38" stroke-width="2.6"/>`
        + leafAt(17, 45, 8, 200, '#9ccc65') + leafAt(26, 35, 8, -60, '#9ccc65') + leafAt(36, 28, 8, 150, '#9ccc65')
        + [[20, 40, 30], [31, 32, -40], [44, 27, 20]].map(([x, y, r]) => `<path d="M${x} ${y} l${(Math.cos(r * Math.PI / 180) * 2.4).toFixed(1)} ${(-4.5).toFixed(1)} l2.4 3.4 Z" fill="#efebe9" stroke-width="1.1"/>`).join('')
        + burrAt(10, 55, 0.7),
    // 傳說
    goldenSickle: `<path d="M44 14 C26 8 10 22 14 40 C20 28 32 22 46 24 Z" fill="#ffd54f"/><path d="M44 14 C26 8 10 22 14 40" stroke-width="3"/><path d="M46 24 L54 52" stroke-width="5"/><path d="M46 24 L54 52" stroke="#8d6e63" stroke-width="2.5"/>
        ${[[28, 46], [34, 52], [24, 54]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#f1f8e9" stroke-width="2"/>`).join('')}<path d="M20 50 C24 44 30 42 36 44" stroke="#7cb342" stroke-width="3"/>${shine(26, 18, 4, 2)}`,
    yggdrasil: `<path d="M26 60 C28 46 28 38 26 30 L38 30 C36 38 36 46 38 60 Z" fill="#6d4c41"/><path d="M14 60 C20 56 24 56 28 60 M50 60 C44 56 40 56 36 60" stroke-width="4"/>
        <circle cx="32" cy="22" r="18" fill="#33691e"/><circle cx="16" cy="26" r="10" fill="#558b2f"/><circle cx="48" cy="26" r="10" fill="#558b2f"/>${[[22, 14], [40, 12], [32, 26], [14, 26], [50, 26]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#fff59d" stroke="none"/>`).join('')}`,
    whiteBull: `<path d="M14 26 C4 22 4 10 10 6 C12 14 16 18 22 20 Z M50 26 C60 22 60 10 54 6 C52 14 48 18 42 20 Z" fill="#fff8e1"/>
        <path d="M18 22 C18 14 46 14 46 22 L48 40 C48 52 40 58 32 58 C24 58 16 52 16 40 Z" fill="#f5f5f5"/><ellipse cx="32" cy="48" rx="10" ry="7" fill="#ffcdd2"/>
        <circle cx="28" cy="48" r="1.8" fill="#1b1424" stroke="none"/><circle cx="36" cy="48" r="1.8" fill="#1b1424" stroke="none"/><circle cx="25" cy="32" r="2.2" fill="#1b1424" stroke="none"/><circle cx="39" cy="32" r="2.2" fill="#1b1424" stroke="none"/>`,
    // 狼母：灰色的母狼低頭，銀白小狼依偎在牠下巴前，地上一片新葉
    wolfMother: `<path d="M4 58 C14 52 50 52 60 58" stroke-width="4"/><path d="M4 58 C14 52 50 52 60 58" stroke="#7cb342" stroke-width="2"/>
        <g transform="translate(24 28) scale(1.75)"><path d="M-12 8 L-12 -6 L-8 -14 L-4 -6 L4 -6 L8 -14 L12 -6 L12 8 C8 14 -8 14 -12 8 Z" fill="#90a4ae" stroke-width="2.3"/>
            <path d="M-9 -9 L-8 -12 L-6 -7 Z M9 -9 L8 -12 L6 -7 Z" fill="#cfd8dc" stroke="none"/><path d="M-7 1 C-5 -0.5 -3 -0.5 -2 1 M2 1 C3 -0.5 5 -0.5 7 1" stroke-width="1.5"/>
            <path d="M-4 6 C-2 9 2 9 4 6 C2 4 -2 4 -4 6 Z" fill="#eceff1" stroke-width="1.3"/><circle cx="0" cy="5.6" r="1.4" fill="#1b1424" stroke="none"/></g>
        <g transform="translate(46 46) scale(0.9)"><path d="M-12 8 L-12 -6 L-8 -14 L-4 -6 L4 -6 L8 -14 L12 -6 L12 8 C8 14 -8 14 -12 8 Z" fill="#eceff1"/>
            <path d="M-9 -9 L-8 -12 L-6 -7 Z M9 -9 L8 -12 L6 -7 Z" fill="#ffccbc" stroke="none"/><circle cx="-5" cy="0" r="2.4" fill="#1b1424" stroke="none"/><circle cx="5" cy="0" r="2.4" fill="#1b1424" stroke="none"/>
            <circle cx="-4.3" cy="-0.8" r="0.8" fill="#fff" stroke="none"/><circle cx="5.7" cy="-0.8" r="0.8" fill="#fff" stroke="none"/><circle cx="0" cy="6" r="1.8" fill="#1b1424" stroke="none"/></g>
        <path d="M54 22 C54 14 60 12 62 12 C62 18 58 22 54 22 Z" fill="#9ccc65" stroke-width="2"/><path d="M54 22 L50 28" stroke-width="2.2"/>`,
    // 綠人：一張由葉子圍成的臉，嘴裡吐出帶葉的藤
    greenMan: `${[[-150, 26], [-120, 27], [-90, 28], [-60, 27], [-30, 26], [180, 24], [0, 24], [150, 23], [30, 23]].map(([deg, r]) => { const a = deg * Math.PI / 180, x = 32 + Math.cos(a) * r * 0.82, y = 32 + Math.sin(a) * r * 0.85; return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="10" ry="5.5" transform="rotate(${deg} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#558b2f" stroke-width="2.5"/><path d="M${(x - Math.cos(a) * 7).toFixed(1)} ${(y - Math.sin(a) * 7).toFixed(1)} L${(x + Math.cos(a) * 7).toFixed(1)} ${(y + Math.sin(a) * 7).toFixed(1)}" stroke="#aed581" stroke-width="1.4"/>`; }).join('')}
        <ellipse cx="32" cy="33" rx="15" ry="18" fill="#9ccc65"/><path d="M20 26 C24 22 28 22 30 26 M34 26 C36 22 40 22 44 26" stroke-width="2.6"/>
        <ellipse cx="25.5" cy="30" rx="2.6" ry="3" fill="#1b1424" stroke="none"/><ellipse cx="38.5" cy="30" rx="2.6" ry="3" fill="#1b1424" stroke="none"/><circle cx="26.3" cy="29" r="0.9" fill="#f1f8e9" stroke="none"/><circle cx="39.3" cy="29" r="0.9" fill="#f1f8e9" stroke="none"/>
        <path d="M32 31 L30 38 L34 38" stroke-width="2"/><ellipse cx="32" cy="43" rx="5" ry="3.5" fill="#33691e" stroke-width="2.2"/>`
        + duoStroke('M32 45 C30 52 38 54 44 56 C50 58 54 54 58 58', '#7cb342', 2.5)
        + `<ellipse cx="45" cy="52" rx="4" ry="2.2" transform="rotate(-30 45 52)" fill="#9ccc65" stroke-width="1.6"/><ellipse cx="55" cy="54" rx="4" ry="2.2" transform="rotate(20 55 54)" fill="#9ccc65" stroke-width="1.6"/>${shine(26, 22, 3, 2)}`,
    // 巨石陣：兩座三石門和一塊立石站在草地上，後面升起一輪夏至的太陽
    stonehenge: `<circle cx="32" cy="30" r="15" fill="#ffd54f"/>${Array.from({ length: 8 }, (_, i) => { const a = Math.PI + i * Math.PI / 7; return `<path d="M${(32 + Math.cos(a) * 19).toFixed(1)} ${(30 + Math.sin(a) * 19).toFixed(1)} L${(32 + Math.cos(a) * 25).toFixed(1)} ${(30 + Math.sin(a) * 25).toFixed(1)}" stroke="#ffd54f" stroke-width="3"/>`; }).join('')}
        <path d="M2 50 C16 46 48 46 62 50 L62 60 L2 60 Z" fill="#7cb342"/>
        ${[[4, 24], [40, 24]].map(([x, w]) => `<path d="M${x + 2} 52 L${x + 3} 32 L${x + 8} 32 L${x + 9} 52 Z M${x + w - 9} 52 L${x + w - 8} 32 L${x + w - 3} 32 L${x + w - 2} 52 Z" fill="#9e9e9e"/><rect x="${x}" y="26" width="${w}" height="7" rx="1.5" fill="#bdbdbd"/>
            <path d="M${x + 4} 34 L${x + 4.5} 49 M${x + w - 6} 34 L${x + w - 5.5} 49" stroke="#e0e0e0" stroke-width="1.6"/>`).join('')}
        <path d="M28 54 L29 38 C29 35 35 35 35 38 L36 54 Z" fill="#9e9e9e"/><path d="M30.5 40 L31 52" stroke="#e0e0e0" stroke-width="1.6"/>
        <path d="M6 53 C8 51 10 51 12 53 M50 53 C52 51 54 51 56 53 M28 55 C30 53 33 53 36 55" stroke="#558b2f" stroke-width="2"/>`,
    // ---- 吸血鬼（vampire.js）----
    // 錢包：一滴血
    blood: `<path d="M32 4 C42 20 52 30 52 42 C52 54 43 60 32 60 C21 60 12 54 12 42 C12 30 22 20 32 4 Z" fill="#7e57c2"/><path d="M22 42 C22 48 26 52 32 52" stroke="#ffcdd2" stroke-width="3"/>${shine(24, 36, 3, 6, 20)}`,
    sun: `${[0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4; return `<path d="M${(32 + Math.cos(a) * 20).toFixed(1)} ${(32 + Math.sin(a) * 20).toFixed(1)} L${(32 + Math.cos(a) * 29).toFixed(1)} ${(32 + Math.sin(a) * 29).toFixed(1)}" stroke-width="5"/><path d="M${(32 + Math.cos(a) * 20).toFixed(1)} ${(32 + Math.sin(a) * 20).toFixed(1)} L${(32 + Math.cos(a) * 29).toFixed(1)} ${(32 + Math.sin(a) * 29).toFixed(1)}" stroke="#ffd54f" stroke-width="2.5"/>`; }).join('')}
        <circle cx="32" cy="32" r="15" fill="#ffca28"/>${shine(27, 26, 4, 2.5)}`,
    moon: `<path d="M40 6 C24 8 12 20 12 34 C12 50 26 60 40 58 C28 52 22 42 22 32 C22 20 30 10 40 6 Z" fill="#fff3c4"/>${[[46, 20, 3], [52, 38, 2.5], [40, 46, 2]].map(([x, y, r]) => `<path d="${starPath(x, y, r * 1.6, r * 0.6, 4)}" fill="#fff3c4" stroke-width="1.5"/>`).join('')}`,
    // 大招「血月降臨」
    bloodmoon: `<circle cx="32" cy="30" r="22" fill="#5e35b1"/><circle cx="24" cy="24" r="4" fill="#311b92" stroke="none"/><circle cx="38" cy="34" r="5" fill="#311b92" stroke="none"/><circle cx="30" cy="40" r="2.5" fill="#311b92" stroke="none"/>
        <path d="M14 52 L24 46 L32 54 L40 46 L50 52 L44 60 L20 60 Z" fill="#1b1424"/>${shine(22, 18, 5, 3)}`,
    // 流派
    kin: `<path d="M8 58 L8 40 C8 30 14 26 20 26 C26 26 32 30 32 40 L32 58 Z" fill="#ce93d8"/><path d="M32 58 L32 36 C32 26 38 22 44 22 C50 22 56 26 56 36 L56 58 Z" fill="#ab47bc"/>
        <circle cx="20" cy="16" r="9" fill="#e1bee7"/><circle cx="44" cy="12" r="9" fill="#ce93d8"/><circle cx="17" cy="15" r="1.8" fill="#5e35b1" stroke="none"/><circle cx="23" cy="15" r="1.8" fill="#5e35b1" stroke="none"/><circle cx="41" cy="11" r="1.8" fill="#5e35b1" stroke="none"/><circle cx="47" cy="11" r="1.8" fill="#5e35b1" stroke="none"/>`,
    bloodmagic: `<path d="M32 6 C40 18 48 26 48 36 C48 46 41 52 32 52 C23 52 16 46 16 36 C16 26 24 18 32 6 Z" fill="#5e35b1"/>${[0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 + 0.3; return `<path d="M${(32 + Math.cos(a) * 22).toFixed(1)} ${(36 + Math.sin(a) * 22).toFixed(1)} L${(32 + Math.cos(a) * 29).toFixed(1)} ${(36 + Math.sin(a) * 29).toFixed(1)}" stroke="#b388ff" stroke-width="3"/>`; }).join('')}
        <path d="${starPath(32, 36, 9, 4, 5)}" fill="#ffcdd2" stroke-width="2"/>`,
    coffin: `<path d="M22 4 L42 4 L52 18 L44 60 L20 60 L12 18 Z" fill="#4e342e"/><path d="M22 4 L42 4 L52 18 L44 60 L20 60 L12 18 Z" fill="none" stroke="#1b1424" stroke-width="4"/>
        <path d="M32 18 L32 40 M24 26 L40 26" stroke="#ffd54f" stroke-width="3.5"/>${shine(22, 14, 3, 5, 20)}`,
    // 血魔法
    // 招式「血爆」：一滴紫血在中間炸開一圈衝擊波，血珠往外噴，三隻怪被震開
    bloodBurst: `<circle cx="32" cy="34" r="20" stroke-width="7"/><circle cx="32" cy="34" r="20" stroke="#b39ddb" stroke-width="3.5" stroke-dasharray="9 5"/>`
        + [[-90, 7], [-30, 6], [30, 6], [90, 7], [150, 6], [210, 6]].map(([a, r]) => { const t = a * Math.PI / 180, x = 32 + Math.cos(t) * 26, y = 34 + Math.sin(t) * 26; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r / 2.4}" fill="#9575cd" stroke-width="1.6"/>`; }).join('')
        + `<path d="M32 18 C37 25 41 30 41 36 C41 42 37 46 32 46 C27 46 23 42 23 36 C23 30 27 25 32 18 Z" fill="#7e57c2"/>${shine(28, 34, 2, 3.5, 20)}`
        + [[9, 11, -0.7, -0.7], [55, 11, 0.7, -0.7], [55, 57, 0.7, 0.7]].map(([x, y, dx, dy]) => duoStroke(`M${x - dx * 7 - dy * 3} ${y - dy * 7 + dx * 3} L${x - dx * 11 - dy * 3} ${y - dy * 11 + dx * 3} M${x - dx * 7 + dy * 3} ${y - dy * 7 - dx * 3} L${x - dx * 11 + dy * 3} ${y - dy * 11 - dx * 3}`, '#d1c4e9', 1.8) + foe(x, y, 0.26)).join(''),
    // 血印：小怪頭上一個深紫圓印（中間一滴紫血、外圈三段弧），一把飛刃從左下飛來打中，印炸開一圈紫光
    bmMark: `<path d="${starPath(40, 17, 17, 9, 8)}" fill="#b388ff" stroke-width="2"/><circle cx="40" cy="17" r="10" fill="#311b92" stroke-width="2.6"/>`
        + `<path d="M40 10 C45 17 45 20.5 40 23.5 C35 20.5 35 17 40 10 Z" fill="#7c4dff" stroke-width="1.5"/>`
        + foe(42, 46, 0.66) + duoStroke('M2 46 L12 46 M4 54 L12 54', '#b39ddb', 2.4) + placeAt(20, 48, 0, nightBladeL()),
    bmLeech: `<path d="M32 10 C38 20 44 26 44 34 C44 42 38 46 32 46 C26 46 20 42 20 34 C20 26 26 20 32 10 Z" fill="#7e57c2"/>
        <path d="M10 40 C8 54 20 60 32 58 M54 40 C56 54 44 60 32 58" stroke-width="5"/><path d="M10 40 C8 54 20 60 32 58 M54 40 C56 54 44 60 32 58" stroke="#81c784" stroke-width="2.5"/><path d="M6 44 L10 38 L14 44" stroke="#81c784" stroke-width="2.5"/>`,
    // 眷屬
    kinRate: `<path d="M16 62 L16 40 C16 28 24 22 32 22 C40 22 48 28 48 40 L48 62" fill="#ce93d8"/><path d="M20 26 L26 8 L32 22 L38 8 L44 26" fill="#e1bee7"/>
        <circle cx="26" cy="36" r="3" fill="#5e35b1" stroke="none"/><circle cx="38" cy="36" r="3" fill="#5e35b1" stroke="none"/>${duoStroke('M50 18 L50 6 M44 12 L56 12', '#ffd54f', 3)}`,
    // 血疫：一隻染紫的怪從裂開的地面爬起來，身上冒紫霧，腳下一圈只剩大半的淡紫圈（撐不久）
    kinPlague: `<ellipse cx="32" cy="56" rx="24" ry="6" fill="#4e342e"/><path d="M14 56 L8 60 M50 56 L57 59 M30 56 L28 62" stroke-width="2.2"/>`
        + `<path d="M10 54 A22 7 0 1 1 46 61" fill="none" stroke="${ICON_OUTLINE}" stroke-width="5" stroke-linecap="round"/><path d="M10 54 A22 7 0 1 1 46 61" fill="none" stroke="#9575cd" stroke-width="2.6" stroke-linecap="round"/>`
        + ghostAt(32, 34, 0.86, '#ce93d8')
        + `<path d="M18 30 L10 22 M46 30 L54 22" stroke-width="4"/>`
        + [[12, 12, 5], [52, 10, 4], [20, 4, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#d1c4e9" stroke-width="1.8"/>`).join(''),
    // 蝠群
    // 血線：蝙蝠吸到的血沿著一條血流送回一滴血＋回血的加號
    batDrain: `<g transform="translate(20 18) scale(1.05)"><path d="M0 -4 C-8 -14 -22 -12 -24 -2 C-18 -6 -14 -2 -12 2 C-8 -2 -4 0 0 6 C4 0 8 -2 12 2 C14 -2 18 -6 24 -2 C22 -12 8 -14 0 -4 Z" fill="#4527a0" stroke-width="2.6"/><circle cx="-3" cy="-2" r="1.6" fill="#ffd54f" stroke="none"/><circle cx="3" cy="-2" r="1.6" fill="#ffd54f" stroke="none"/><path d="M-2 4 L-1.2 7 L-0.4 4 M0.4 4 L1.2 7 L2 4" fill="#fff" stroke-width="1"/></g>`
        + duoStroke('M20 26 C22 40 30 48 42 48', '#9575cd', 3.5) + `<path d="M50 34 C55 42 58 46 58 51 C58 56 54 59 50 59 C46 59 42 56 42 51 C42 46 45 42 50 34 Z" fill="#7e57c2"/>${shine(47, 47, 1.8, 3, 20)}`
        + duoStroke('M56 18 L56 30 M50 24 L62 24', '#81c784', 3),
    // 月夜
    // 夜之軀：一對紫色的蝠翼合起來把身子包住（擋傷害），後面一彎月亮，翼縫裡露出兩隻眼睛
    nightGuard: `<path d="M14 4 C6 6 2 13 3 20 C4 27 10 31 17 30 C12 27 10 22 11 17 C12 11 15 7 14 4 Z" fill="#fff3c4" stroke-width="2.5"/>`
        + `<path d="M26 22 L24 12 L29 17 L35 17 L40 12 L38 22 C38 26 35 28 32 28 C29 28 26 26 26 22 Z" fill="#4527a0"/><path d="M28.5 21 L30.5 22 M35.5 21 L33.5 22" stroke="#ffd740" stroke-width="2.2"/>`
        + `<path d="M16 20 L12 14 L20 22 C26 26 38 26 44 22 L52 14 L48 20 C54 30 54 44 50 56 C46 52 44 54 42 58 C39 54 36 55 32 60 C28 55 25 54 22 58 C20 54 18 52 14 56 C10 44 10 30 16 20 Z" fill="#5e35b1"/>`
        + `<path d="M32 26 L32 58 M18 26 C22 32 24 44 22 56 M46 26 C42 32 40 44 42 56" stroke="#b39ddb" stroke-width="2.2"/>${shine(22, 32, 2.5, 5, 25)}`,
    vwBite: `<path d="M6 22 C18 12 46 12 58 22 L52 32 L46 24 L40 36 L32 24 L24 36 L18 24 L12 32 Z" fill="#eceff1"/><path d="M6 44 C18 54 46 54 58 44 L52 36 L46 42 L40 32 L32 42 L24 32 L18 42 L12 36 Z" fill="#eceff1"/>
        <path d="M40 36 C40 40 42 42 42 44 C42 46 40 47 40 47 C40 47 38 46 38 44 C38 42 40 40 40 36 Z" fill="#7e57c2" stroke-width="2"/>`,
    vwPack: `${[[16, 44], [48, 44], [32, 34]].map(([x, y]) => `<g transform="translate(${x} ${y})"><path d="M-12 8 L-12 -6 L-8 -14 L-4 -6 L4 -6 L8 -14 L12 -6 L12 8 C8 14 -8 14 -12 8 Z" fill="#78909c"/><circle cx="-5" cy="0" r="2" fill="#ce93d8" stroke="none"/><circle cx="5" cy="0" r="2" fill="#ce93d8" stroke="none"/></g>`).join('')}${cornerMoon()}`,
    // 長夜：大大的月牙掛在天上，太陽被按在地平線下面只露一點光（天亮得晚）
    longNight: `<path d="M2 50 L62 50" stroke-width="3"/><path d="M14 50 A10 10 0 0 1 34 50 Z" fill="#ffe082" stroke-width="2.4"/>`
        + `<path d="M8 46 L4 42 M24 38 L24 34 M40 46 L44 42" stroke="#ffe082" stroke-width="2"/>`
        + `<rect x="0" y="51" width="64" height="13" fill="#311b92" stroke="none"/><path d="M2 50 L62 50" stroke-width="3"/>`
        + `<path d="M52 2 C36 4 26 14 26 27 C26 40 37 47 52 46 C42 42 37 35 37 26 C37 16 43 8 52 2 Z" fill="#fff3c4" stroke-width="2.6"/>`
        + [[16, 12, 4], [8, 28, 3], [26, 6, 2.5]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.35, 4)}" fill="#e1d5ff" stroke-width="1.2"/>`).join(''),
    // 局外的曬傷
    sunWard: `<path d="M30 6 C20 6 12 14 12 26 L12 58 L24 52 L32 58 L40 52 L52 58 L52 26 C52 14 44 6 34 6 Z" fill="#4a148c"/><path d="M24 12 C28 20 36 20 40 12" stroke="#5e35b1" stroke-width="4"/>
        ${cornerSun()}${duoStroke('M44 6 L62 24', '#9575cd', 2.5)}`,
    // 傳說
    dracula: `<path d="M6 60 C8 40 16 28 32 26 C48 28 56 40 58 60 Z" fill="#1b1424"/><path d="M6 60 C8 40 16 28 32 26 C48 28 56 40 58 60" stroke="#5e35b1" stroke-width="3"/>
        <path d="M20 26 L20 12 C20 6 44 6 44 12 L44 26 C40 32 24 32 20 26 Z" fill="#eceff1"/><path d="M20 12 L32 20 L44 12" fill="#1b1424" stroke-width="2.5"/>
        <path d="M27 28 L29 33 L31 28 M33 28 L35 33 L37 28" fill="#fff" stroke-width="1.8"/><circle cx="27" cy="19" r="1.8" fill="#5e35b1" stroke="none"/><circle cx="37" cy="19" r="1.8" fill="#5e35b1" stroke="none"/><path d="M22 6 L26 0 L32 4 L38 0 L42 6 Z" fill="#ffd54f" stroke-width="2.5"/>`,
    countess: `<path d="M10 22 L18 10 L26 20 L32 6 L38 20 L46 10 L54 22 L50 30 L14 30 Z" fill="#ffd54f"/><circle cx="32" cy="20" r="3" fill="#5e35b1" stroke-width="2"/>
        <path d="M18 34 C12 46 18 58 32 58 C46 58 52 46 46 34 Z" fill="#5e35b1"/><path d="M22 40 C24 50 40 50 42 40" stroke="#ffcdd2" stroke-width="3"/>${shine(24, 40, 3, 5, 20)}`,
    garlic: `<path d="M32 12 C22 14 10 24 12 40 C14 54 26 60 32 60 C38 60 50 54 52 40 C54 24 42 14 32 12 Z" fill="#fff8e1"/><path d="M32 14 C26 26 26 48 32 60 M32 14 C38 26 38 48 32 60 M20 22 C16 34 18 50 26 58 M44 22 C48 34 46 50 38 58" stroke="#d7ccc8" stroke-width="2.5"/>
        <path d="M32 12 C30 6 34 2 38 4" stroke="#9ccc65" stroke-width="4"/>${duoStroke('M8 8 L56 56', '#e53935', 3)}`,
    // 蝠群風暴：一圈紫色氣旋繞著一輪彎月，四隻蝙蝠順著氣旋飛
    batStorm: `<path d="M38 22 C30 22 26 28 26 34 C26 40 30 46 38 46 C32 44 30 39 30 34 C30 29 32 24 38 22 Z" fill="#fff3c4" stroke-width="2.5"/>`
        + duoStroke('M30 8 C46 7 56 16 57 28', '#7c4dff', 2.4) + duoStroke('M56 40 C52 52 42 58 32 58', '#b39ddb', 2.4)
        + duoStroke('M20 55 C10 49 6 40 7 30', '#7c4dff', 2.4) + duoStroke('M9 20 C13 13 18 10 22 9', '#b39ddb', 2.4)
        + `${[[32, 9, 0.62, 10], [56, 33, 0.62, 100], [27, 57, 0.62, 190], [8, 25, 0.62, 280]].map(([x, y, s, r]) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><path d="M0 -4 C-8 -14 -22 -12 -24 -2 C-18 -6 -14 -2 -12 2 C-8 -2 -4 0 0 6 C4 0 8 -2 12 2 C14 -2 18 -6 24 -2 C22 -12 8 -14 0 -4 Z" fill="#4527a0" stroke-width="4"/><circle cx="-3" cy="-2" r="2" fill="#ffd54f" stroke="none"/><circle cx="3" cy="-2" r="2" fill="#ffd54f" stroke="none"/></g>`).join('')}`,
    // 月狼：銀紫色的狼仰頭對著彎月嚎叫，前面三道爪痕
    moonWolf: `<path d="M58 3 C51 3 46 8 46 15 C46 22 51 27 58 27 C54 24 52 20 52 15 C52 10 54 6 58 3 Z" fill="#fff3c4" stroke-width="2.5"/>
        <path d="M8 60 C8 50 9 42 12 34 C13 28 14 24 16 20 L14 7 L22 15 L30 11 L42 5 L38 12 L31 19 C29 24 28 28 30 34 C32 42 33 52 34 60 Z" fill="#9e94bc"/>
        <path d="M15.5 17 L15 10 L20 15 Z" fill="#e1d5ff" stroke="none"/><path d="M38 12 L32 15" stroke-width="2"/><circle cx="25" cy="16" r="1.9" fill="#ffd54f" stroke="none"/>
        <path d="M16 36 C18 44 20 50 20 58 M24 38 C25 46 26 52 26 58" stroke="#e1d5ff" stroke-width="1.8"/><path d="M44 3 L47 1 M45 8 L49 8" stroke="#e1d5ff" stroke-width="1.8"/>`
        + `${[0, 1, 2].map(i => duoStroke(`M${40 + i * 7} ${38 + i * 2} C${48 + i * 6} ${44 + i * 2} ${50 + i * 5} ${52 + i * 2} ${46 + i * 5} ${60}`, '#b39ddb', 2.6)).join('')}`,
    // ---- 精靈弓箭手（elf.js）----
    // 大招「箭雨」
    arrowrain: `<path d="M10 20 C2 20 2 8 12 8 C14 0 30 0 32 6 C38 0 52 2 52 10 C62 10 62 20 54 20 Z" fill="#90a4ae"/>
        ${[[14, 26], [28, 32], [42, 26], [21, 44], [36, 46], [50, 40]].map(([x, y]) => `<path d="M${x} ${y - 10} L${x} ${y + 6}" stroke-width="5"/><path d="M${x} ${y - 10} L${x} ${y + 6}" stroke="#a1887f" stroke-width="2.5"/><path d="M${x} ${y + 12} L${x - 4} ${y + 4} L${x + 4} ${y + 4} Z" fill="#eceff1" stroke-width="2"/>`).join('')}`,
    // 流派

    // 張開的捕獸夾
    trapper: `<ellipse cx="32" cy="50" rx="26" ry="8" fill="#5d4037"/><path d="M8 48 C8 24 24 14 32 14 C40 14 56 24 56 48" fill="none" stroke-width="8"/><path d="M8 48 C8 24 24 14 32 14 C40 14 56 24 56 48" fill="none" stroke="#90a4ae" stroke-width="4"/>
        ${[16, 24, 32, 40, 48].map(x => `<path d="M${x - 4} ${x === 32 ? 18 : x === 24 || x === 40 ? 21 : 28} L${x} ${x === 32 ? 28 : x === 24 || x === 40 ? 31 : 38} L${x + 4} ${x === 32 ? 18 : x === 24 || x === 40 ? 21 : 28}" fill="#eceff1" stroke-width="2"/>`).join('')}
        <circle cx="32" cy="50" r="6" fill="#ffcc80" stroke-width="2.5"/>`,

    // 一支大的青箭，箭頭炸開成三片旋轉的彎刃風（像風車），中間一點白光
    windArrow: arrow(2, 60, 34, 30, '#e0f7fa', '#4dd0e1', 1.25)
        + [0, 120, 240].map(d => placeAt(42, 22, d - 20, `<path d="M0 0 C1 -14 18 -21 27 -7 C19 -9 11 -5 6 4 Z" fill="#4dd0e1" stroke-width="2.4"/><path d="M5 -7 C9 -13 15 -15 21 -11" stroke="#e0f7fa" stroke-width="1.8"/>`)).join('')
        + `<circle cx="42" cy="22" r="4.5" fill="#ffffff" stroke-width="2.2"/>`,

    // 輕盈：精靈的綠靴子長出一片葉子翅膀
    stride: `<path d="M18 10 L32 10 L32 36 C40 38 48 40 52 44 C56 48 54 54 48 54 L18 54 C16 54 15 52 15 50 Z" fill="#81c784"/><path d="M16 18 L33 18" stroke-width="5"/><path d="M16 18 L33 18" stroke="#c5e1a5" stroke-width="2.4"/>
        <path d="M15 48 L54 48" stroke-width="3"/><path d="M33 13 C40 2 54 2 60 10 C52 10 47 14 43 20 C47 18 53 18 57 22 C49 25 41 25 34 22 Z" fill="#c5e1a5"/><path d="M35 18 C43 12 50 9 57 10" stroke="#7cb342" stroke-width="1.6"/>
        ${shine(22, 28, 2.5, 6, 0)}<path d="M2 30 L11 30 M4 40 L12 40" stroke="#8fd3ff" stroke-width="3"/>`,
    // 風痕：從左下拖過來三道捲尾的青色風（跑過的路），右上的小怪身上一道白色割痕
    windTrail: foe(46, 22, 0.52)
        + duoStroke('M38 18 L56 30', '#ffffff', 2.4)
        + duoStroke('M4 48 C16 42 24 48 34 42 C40 38 40 31 34 31 C30 31 30 36 33 37', '#4dd0e1', 3.4)
        + duoStroke('M10 60 C22 54 32 58 44 52 C50 49 52 43 47 42 C43 41 42 46 45 47', '#b2ebf2', 3)
        + duoStroke('M4 34 C10 31 14 33 20 30', '#80deea', 2.6),

    // 旋風步：一隻精靈的綠靴子往前跨，身邊繞著三道青色風刃（刃頭尖、往後拖細尾、中間一道白風紋），右上一隻小怪被風刃割到
    windStep: foe(54, 12, 0.34) + duoStroke('M46 8 L58 20', '#ffffff', 2)
        + `<path d="M22 22 L32 22 L32 38 C38 39 43 41 45 44 C47 47 45 50 41 50 L22 50 C21 50 20 49 20 48 Z" fill="#81c784" stroke-width="2.6"/>`
        + `<path d="M21 28 L33 28" stroke-width="4.4"/><path d="M21 28 L33 28" stroke="#c5e1a5" stroke-width="2"/><path d="M20 46 L45 46" stroke-width="2.4"/>${shine(25, 34, 1.8, 4, 0)}`
        + [0, 1, 2].map(i => {
            const cx = 32, cy = 36, r = 24, arc = 1.35, w = 8, a = -0.5 + i * Math.PI * 2 / 3, outer = [], inner = [];
            for (let k = 0; k <= 10; k++) {
                const t = k / 10, ang = a - arc * t, th = w * Math.sin(Math.PI * Math.sqrt(t)) / 2;
                outer.push(`${(cx + Math.cos(ang) * (r + th)).toFixed(1)} ${(cy + Math.sin(ang) * (r + th)).toFixed(1)}`);
                inner.unshift(`${(cx + Math.cos(ang) * (r - th)).toFixed(1)} ${(cy + Math.sin(ang) * (r - th)).toFixed(1)}`);
            }
            const core = [0.12, 0.7].map(t => `${(cx + Math.cos(a - arc * t) * r).toFixed(1)} ${(cy + Math.sin(a - arc * t) * r).toFixed(1)}`);
            return `<path d="M${outer.join(' L')} L${inner.join(' L')} Z" fill="#80deea" stroke-width="2.2"/><path d="M${core[0]} A${r} ${r} 0 0 0 ${core[1]}" stroke="#ffffff" stroke-width="1.5"/>`;
        }).join(''),
    // 風影：右下是精靈本人往右跑（實心綠斗篷），身後左上留著兩道淡青半透明的自己（風影），前面那道正拉弓朝右上的小怪射出一支青箭；
    // 風影腳下幾道往後流的風紋
    windShadow: foe(55, 11, 0.32)
        + duoStroke('M2 40 C8 38 12 40 18 38 M4 62 C12 59 18 61 26 58', '#b2ebf2', 2)
        + elfArcherAt(14, 26, 0.62, '#b2ebf2', '#80deea', 0.55)
        + elfArcherAt(26, 34, 0.72, '#b2ebf2', '#80deea', 0.8)
        + arrow(36, 30, 52, 14, '#e0f7fa', '#4dd0e1', 0.7)
        + elfArcherAt(46, 46, 0.62)
        + duoStroke('M26 54 L34 54 M24 48 L30 48', '#e0f7fa', 1.8),
    // 回旋箭：淡綠風帶從左下飛出去、在右上繞一個彎折回來，一支綠箭羽的大箭箭頭朝回程（左下）飛，旁邊兩道弧線表示箭在翻轉
    boomerArrow: duoStroke('M6 58 C8 34 24 10 44 8 C60 6 63 22 55 30', '#c5e1a5', 5)
        + arrow(57, 27, 24, 47, STEEL, '#aed581', 1.05)
        + `<path d="M14 40 A11 11 0 0 1 24 33 M34 56 A11 11 0 0 1 22 58" stroke="#e0f2f1" stroke-width="2.6" fill="none"/>`,

    // 陷阱
    // 多備幾個：一疊捕獸夾＋加號
    trapCount: smallTrap(18, 44, 0.85) + smallTrap(42, 48, 0.85) + smallTrap(28, 26, 0.85) + duoStroke('M54 6 L54 18 M48 12 L60 12', '#81c784', 3),
    // 絆索：左右兩根削尖的木樁釘在地上，中間拉一條麻繩（深褐描邊、麻花紋），一隻小怪被絆得往前栽倒、頭上冒暈星
    tripWire: `<ellipse cx="32" cy="54" rx="28" ry="5" fill="rgba(0,0,0,0.25)" stroke="none"/>`
        + [[9, 52], [55, 54]].map(([x, y]) => `<path d="M${x - 4} ${y - 24} L${x + 4} ${y - 24} L${x + 3} ${y - 2} L${x} ${y + 4} L${x - 3} ${y - 2} Z" fill="#8d6e63" stroke-width="2.4"/>`
            + `<ellipse cx="${x}" cy="${y - 24}" rx="4" ry="1.8" fill="#bcaaa4" stroke-width="1.8"/>${shine(x - 1.5, y - 16, 1, 4, 0)}`).join('')
        + duoStroke('M9 40 Q32 46 55 42', '#d7ccc8', 4) + `<path d="M9 40 Q32 46 55 42" stroke="#6d4c41" stroke-width="1.2" stroke-dasharray="1.5 3.5"/>`
        + [[9, 40], [55, 42]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#d7ccc8" stroke-width="1.6"/>`).join('')
        + `<g transform="rotate(48 30 30)">${foe(30, 30, 0.5)}</g>` + dazeStars([[20, 12, 4.5], [36, 8, 3.6]]),
    // 滾木：一根粗圓木斜斜地往右上滾（深褐樹皮、亮暗兩面、幾道樹皮紋，前面那頭的切面看得到年輪），身後幾道滾動的速度線和揚起的土，
    // 前面一隻小怪被輾得扁扁的、頭上冒暈星
    rollingLog: duoStroke('M4 50 L14 44 M6 60 L18 54 M14 62 L24 58', '#d7ccc8', 2)
        + `<ellipse cx="34" cy="52" rx="22" ry="5" fill="rgba(0,0,0,0.25)" stroke="none"/>`
        + `<g transform="rotate(-28 30 40)"><rect x="10" y="30" width="38" height="20" rx="3" fill="#6d4c41" stroke-width="2.6"/>`
        + `<rect x="12" y="32" width="34" height="5" fill="#8d6e63" stroke="none"/><rect x="12" y="44" width="34" height="4" fill="#4e342e" stroke="none"/>`
        + `<path d="M18 33 L20 40 L19 47 M28 32 L27 39 L29 48 M38 33 L39 41 L37 47" stroke="#4e342e" stroke-width="1.6"/>`
        + `<ellipse cx="48" cy="40" rx="5" ry="10" fill="#d7b98e" stroke-width="2.4"/><ellipse cx="48" cy="40" rx="3" ry="6.2" stroke="#a1887f" stroke-width="1.2"/>`
        + `<ellipse cx="48" cy="40" rx="1.3" ry="2.6" fill="#a1887f" stroke="none"/></g>`
        + `<g transform="translate(53 52) scale(1 0.5) translate(-53 -52)">${foe(53, 50, 0.36)}</g>` + dazeStars([[48, 36, 3.4], [58, 34, 2.8]]),
    // 鐵蒺藜：左下角一個小捕獸夾，三顆大鐵蒺藜往右上撒出去（每顆後面一小段飛行線）
    caltrop: smallTrap(13, 52, 0.7)
        + duoStroke('M14 38 L20 28 M26 46 L34 42 M24 56 L30 58', '#d7ccc8', 2)
        + caltropAt(28, 18, 1.8, 10) + caltropAt(48, 32, 2.1, -15) + caltropAt(44, 56, 1.6, 35),

    // 森林之友
    // 掃尾：左下一顆靈狐的頭，身後一條蓬鬆的白色狐尾往右上甩成一道彎（尾根細、中段鼓、毛邊一撮一撮、青色尾尖；同遊戲裡的靈狐），
    // 後面一片淡橘的扇形殘影，尾巴掃過的兩隻小怪被甩飛
    foxTail: `<path d="M8 22 A32 32 0 0 1 40 4" stroke="#80deea" stroke-width="2.4" stroke-dasharray="3 3"/>`
        + `<path d="M4 30 A34 34 0 0 1 14 12" stroke="#b2ebf2" stroke-width="2" stroke-dasharray="2 3"/>`
        + (() => {
            // 尾巴沿一條二次曲線（尾根 → 尾尖）長出來：寬度先鼓後收，外緣加一點起伏當毛撮；t ≥ TIP 的那段是白色尾尖
            const P = (t) => { const u = 1 - t; return [u * u * 20 + 2 * u * t * 30 + t * t * 58, u * u * 48 + 2 * u * t * 10 + t * t * 22]; };
            const W = t => (4 + 20 * Math.sin(Math.PI * Math.pow(t, 0.7))) * (1 + 0.1 * Math.sin(t * 34));
            const side = (t0, t1) => {
                const L = [], R = [];
                for (let k = 0; k <= 16; k++) {
                    const t = t0 + (t1 - t0) * k / 16, [x, y] = P(t), [x2, y2] = P(Math.min(1, t + 0.01)), [x1, y1] = P(Math.max(0, t - 0.01));
                    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d, w = W(t) / 2;
                    L.push(`${(x + nx * w).toFixed(1)} ${(y + ny * w).toFixed(1)}`); R.unshift(`${(x - nx * w).toFixed(1)} ${(y - ny * w).toFixed(1)}`);
                }
                return `M${L.join(' L')} L${R.join(' L')} Z`;
            };
            const TIP = 0.74;
            return `<path d="${side(0, 1)}" fill="#f1fbff" stroke-width="2.6"/><path d="${side(TIP, 1)}" fill="#4dd0e1" stroke-width="2.2"/>`
                + [0.3, 0.45, 0.6].map(t => { const [x, y] = P(t); return `<path d="M${(x - 4).toFixed(1)} ${(y + 3).toFixed(1)} Q${x.toFixed(1)} ${y.toFixed(1)} ${(x + 5).toFixed(1)} ${(y + 1).toFixed(1)}" stroke="#b2ebf2" stroke-width="1.6"/>`; }).join('');
        })()
        + foxHeadAt(4, 40, 0.36)
        + foe(56, 50, 0.34) + `<path d="M46 42 L50 46 M44 48 L49 50" stroke="#b2ebf2" stroke-width="1.6"/>`
        + foe(54, 8, 0.28),
    // 竄咬：左下是靈狐原本的位置，一道淡青光痕往右上竄過去（中間白芯），沿路兩個半透明的靈狐殘影，路上一隻小怪被咬出一道白痕，
    // 光痕盡頭一顆實心的靈狐頭咬住右上那隻小怪
    foxDart: duoStroke('M6 56 L50 14', '#b2ebf2', 5) + `<path d="M6 56 L50 14" stroke="#ffffff" stroke-width="1.6"/>`
        + foe(30, 40, 0.34) + duoStroke('M24 32 L36 42', '#ffffff', 2)
        + `<g opacity="0.45">${foxHeadAt(10, 50, 0.26)}</g><g opacity="0.65">${foxHeadAt(20, 40, 0.28)}</g>`
        + foe(54, 10, 0.32) + foxHeadAt(44, 18, 0.36),
    compSync: `<circle cx="22" cy="34" r="14" fill="#a5d6a7"/><circle cx="42" cy="34" r="14" fill="#ffcc80" opacity="0.9"/><path d="M14 54 C24 60 40 60 50 54" stroke="#80cbc4" stroke-width="3"/>
        <path d="M24 28 L28 34 L22 40 M40 28 L36 34 L42 40" stroke-width="2.5"/>`,
    compHeal: `<ellipse cx="28" cy="40" rx="18" ry="12" fill="#ffcc80"/><path d="M14 34 L12 20 L22 30 M40 32 L42 18 L34 28" fill="#ffcc80"/>
        <path d="M44 44 C48 48 52 46 52 42" stroke="#f48fb1" stroke-width="4"/>${duoStroke('M52 12 L52 26 M45 19 L59 19', '#81c784', 3)}`,
    // 傳說
    // 風神之弓：淡青色的弓，射出的箭沿著一道彎的風追過去
    windBow: bow(16, 32, 26, 0, '#80deea') + `<path d="M24 32 C40 32 44 12 58 14" stroke="#b2ebf2" stroke-width="3" stroke-dasharray="4 4"/>`
        + duoStroke('M34 46 C44 40 54 44 52 52 C50 58 42 54 46 50', '#b2ebf2', 2.5) + arrow(46, 20, 60, 12, '#e0f7fa', '#b2ebf2', 0.7),

    // 不歸之箭：箭打倒第一隻，順著虛線彈到下一隻、再下一隻
    noReturn: foe(26, 30, 0.42, '#78909c') + foe(52, 26, 0.38) + foe(44, 52, 0.38)
        + `<path d="M30 26 C38 16 46 18 48 22 M54 32 C56 40 52 46 48 48" stroke="#ffd54f" stroke-width="3" stroke-dasharray="4 3"/>` + arrow(2, 52, 24, 32, STEEL, '#a5d6a7', 0.85)
        + `<path d="${starPath(26, 30, 6, 2.2, 4)}" fill="#ffd54f" stroke-width="1.6"/>`,
    // 獵人之網：一張繩網罩住小怪，邊緣綁著鉛墜釘在地上
    hunterNet: `<ellipse cx="32" cy="56" rx="27" ry="5" fill="#5d4037"/>`
        + `<g transform="translate(4 8) scale(0.88)"><path d="${GHOST_PATH}" fill="#b39ddb" stroke-width="3"/><path d="M21 23 L28 30 M28 23 L21 30 M36 23 L43 30 M43 23 L36 30" stroke-width="3"/></g>`
        + `${(() => {
            // 菱形網眼：兩組斜線，只取落在半橢圓網罩（底邊 y=55）裡的那一段
            const inside = (x, y) => y <= 55 && ((x - 32) / 25) ** 2 + ((y - 55) / 44) ** 2 <= 1;
            const segs = [];
            for (const s of [1, -1]) for (let c = -66; c <= 66; c += 12) {
                let a = null, b = null;
                for (let t = 0; t <= 64; t += 0.5) { const x = 32 + s * (t - 32) + c, y = t; if (inside(x, y)) { if (!a) a = [x, y]; b = [x, y]; } }
                if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 3) segs.push(`M${a[0].toFixed(1)} ${a[1].toFixed(1)} L${b[0].toFixed(1)} ${b[1].toFixed(1)}`);
            }
            const d = segs.join(' '), rim = 'M7 55 C7 26 18 11 32 11 C46 11 57 26 57 55';
            return `<path d="${d}" stroke-width="3.2"/><path d="${d}" stroke="#d7ccc8" stroke-width="1.5"/><path d="${rim}" stroke-width="4.5"/><path d="${rim}" stroke="#a1887f" stroke-width="2.2"/>`;
        })()}
        <circle cx="32" cy="11" r="3.5" fill="#a1887f" stroke-width="2"/>${[7, 19, 45, 57].map(x => `<circle cx="${x}" cy="55" r="3.4" fill="#546e7a" stroke-width="2"/>`).join('')}`,
    // 狐火：靈狐的頭，身邊飄著兩團青藍色的狐火
    foxfire: `<path d="M10 22 L14 4 L26 16 L38 16 L50 4 L54 22 C56 34 46 46 32 50 C18 46 8 34 10 22 Z" fill="#ffb74d"/>
        <path d="M14 8 L16 16 L22 15 Z M50 8 L48 16 L42 15 Z" fill="#fff3e0" stroke="none"/>
        <path d="M12 26 C18 36 26 40 32 48 C38 40 46 36 52 26 C46 30 40 32 32 32 C24 32 18 30 12 26 Z" fill="#fff8e1" stroke-width="2.5"/>
        <path d="M20 22 C22 20 26 20 28 23 M36 23 C38 20 42 20 44 22" stroke-width="3"/><circle cx="32" cy="38" r="2.6" fill="#1b1424" stroke="none"/>`
        + `${[[9, 50, 0.42], [55, 46, 0.36]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s}) translate(-32 -36)"><path d="M32 58 C17 58 11 46 15 35 C18 27 24 24 25 14 C34 20 37 26 37 32 C41 28 42 23 41 17 C51 26 54 38 50 47 C47 54 40 58 32 58 Z" fill="#26c6da" stroke-width="${(2.4 / s).toFixed(1)}"/>
            <path d="M32 53 C25 53 22 47 25 41 C27 37 31 35 32 30 C37 35 40 40 39 46 C38 50 36 53 32 53 Z" fill="#e0f7fa" stroke="none"/></g>`).join('')}`,
    // ---- 刺客（rogue.js）----
    // 刺客頭上「伏擊備好了」：一把刃朝下的金匕首、旁邊一顆閃光（下一把射向目標的飛刀 ×4）
    ambush: `<path d="M25 24 L39 24 L32 58 Z" fill="#ffd740"/><path d="M32 27 L32 50" stroke="#fff8e1" stroke-width="2.5"/>
        <path d="M18 22 L46 22" stroke-width="9"/><path d="M18 22 L46 22" stroke="#8d6e63" stroke-width="4.5"/>
        <path d="M32 6 L32 18" stroke-width="9"/><path d="M32 6 L32 18" stroke="#5d4037" stroke-width="4.5"/>
        <path d="${starPath(50, 40, 9, 3, 4)}" fill="#fff8e1" stroke-width="2.5"/>`,
    venomschool: `<path d="M24 6 L40 6 L40 18 C50 24 54 34 50 44 C46 54 38 58 32 58 C26 58 18 54 14 44 C10 34 14 24 24 18 Z" fill="#7cb342"/><path d="M24 6 L40 6" stroke-width="5"/>
        <circle cx="32" cy="36" r="8" fill="#f1f8e9" stroke-width="2.5"/><path d="M28 44 L36 44" stroke="#f1f8e9" stroke-width="4"/><circle cx="29" cy="35" r="2" fill="#1b1424" stroke="none"/><circle cx="35" cy="35" r="2" fill="#1b1424" stroke="none"/>${shine(22, 30, 3, 6, 20)}`,
    // 劇毒
    // 招式「毒跡」：腳印走過的地方拖著一條彎彎的綠毒，踩進毒裡的怪冒泡
    venomTrail: `<path d="M50 40 C40 44 44 52 32 54 C20 56 16 48 4 52" stroke-width="13"/><path d="M50 40 C40 44 44 52 32 54 C20 56 16 48 4 52" stroke="#7cb342" stroke-width="9"/>`
        + `<path d="M46 42 C40 45 42 50 33 52" stroke="#c5e1a5" stroke-width="2"/>`
        + shadeAt(50, 22, 0.8, '#37474f') + foe(17, 40, 0.4, '#aed581')
        + `${[[10, 24, 2.6], [17, 18, 2], [24, 23, 1.7]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#c5e1a5" stroke-width="1.6"/>`).join('')}`,
    // 毒沼：一大灘冒泡的毒沼，一隻淡綠的小怪沉在裡面只剩上半身（先畫怪、再用毒沼的前緣蓋住下半身），右邊另一隻小怪頭上冒毒泡
    venomPool: `<path d="M4 46 C4 36 18 34 26 36 C34 32 50 34 56 38 C64 42 62 56 50 58 C40 62 22 62 12 58 C4 56 2 50 4 46 Z" fill="#2e7d32" stroke-width="2.6"/>`
        + foe(30, 36, 0.5, '#aed581')
        + `<path d="M5 46 C16 49 44 49 59 45 C62 51 58 57 50 58 C40 62 22 62 12 58 C5 56 3 51 5 46 Z" fill="#2e7d32" stroke-width="2.4"/>`
        + `<path d="M12 52 C20 50 42 50 52 51 C48 56 20 57 12 52 Z" fill="#76ff03" stroke="none" opacity="0.5"/>`
        + foe(54, 26, 0.3) + [[51, 12, 2.6], [56, 7, 1.8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ccff90" stroke-width="1.4"/>`).join('')
        + [[14, 54, 2.4], [40, 55, 2], [48, 51, 1.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ccff90" stroke-width="1.4"/>`).join(''),
    poisonStacks: `${[[20, 46], [32, 30], [44, 46]].map(([x, y]) => `<path d="M${x} ${y - 14} C${x + 6} ${y - 4} ${x + 10} ${y} ${x + 10} ${y + 5} C${x + 10} ${y + 11} ${x + 5} ${y + 14} ${x} ${y + 14} C${x - 5} ${y + 14} ${x - 10} ${y + 11} ${x - 10} ${y + 5} C${x - 10} ${y} ${x - 6} ${y - 4} ${x} ${y - 14} Z" fill="#7cb342"/>`).join('')}`,
    poisonSpread: `<circle cx="32" cy="32" r="10" fill="#7cb342"/>${[0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3; return `<circle cx="${(32 + Math.cos(a) * 22).toFixed(1)}" cy="${(32 + Math.sin(a) * 22).toFixed(1)}" r="5" fill="#9ccc65" stroke-width="2"/><path d="M${(32 + Math.cos(a) * 12).toFixed(1)} ${(32 + Math.sin(a) * 12).toFixed(1)} L${(32 + Math.cos(a) * 17).toFixed(1)} ${(32 + Math.sin(a) * 17).toFixed(1)}" stroke="#c5e1a5" stroke-width="2.5"/>`; }).join('')}`,
    poisonSlow: `<ellipse cx="32" cy="36" rx="18" ry="14" fill="#aed581"/><path d="M24 34 L28 34 M36 34 L40 34" stroke-width="2.5"/><path d="M26 42 C30 40 34 44 38 42" stroke-width="2.5"/>
        ${[[12, 18], [52, 18], [32, 10]].map(([x, y]) => `<path d="M${x - 5} ${y} L${x + 5} ${y} M${x} ${y - 5} L${x} ${y + 5}" stroke="#4fc3f7" stroke-width="2.5"/>`).join('')}`,
    // 傳說
    // 蛇窟：毒綠的地洞裡竄出一條深青灰的毒蛇，身子彎成 S、背上一排毒綠斑，三角頭張嘴露出白毒牙撲向右上，牙尖滴一滴毒（跟遊戲裡的蛇同色）
    snakeNest: `<ellipse cx="22" cy="55" rx="17" ry="6" fill="#33691e" stroke-width="3"/><ellipse cx="22" cy="55" rx="10" ry="3" fill="#1b2a10" stroke="none"/>`
        + duoStroke('M22 55 C20 46 9 43 12 33 C15 23 30 27 35 20', '#37474f', 7)
        + `<path d="M21 51 C18 45 12 42 14 34 C16 27 26 29 31 23" stroke="#f0f4c3" stroke-width="1.6"/>`
        + `${[[15, 44], [12, 36], [17, 28], [26, 26]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#c6ff00" stroke="none"/>`).join('')}`
        + `<g transform="translate(31 23) scale(1.35) translate(-31 -23)"><path d="M31 23 C31 15 39 10 51 9 L41 17 Z" fill="#37474f" stroke-width="2.6"/><path d="M31 23 L42 20 L52 26 C44 29 36 28 31 23 Z" fill="#1c262b" stroke-width="2.6"/>`
        + `<path d="M48 11 L46 16 L44 12.5 Z M48 24.5 L46 21 L44 23.5 Z" fill="#ffffff" stroke-width="1.2"/>`
        + `<circle cx="37" cy="15" r="2.6" fill="#ffeb3b" stroke-width="1.4"/><path d="M37 13 L37 17" stroke-width="1.2"/>`
        + shine(36, 13, 3, 1.4) + `</g>`
        + `<path d="M55 36 C55 40 57 42 57 44 C57 47 53 47 53 44 C53 42 55 40 55 36 Z" fill="#76ff03" stroke-width="1.8"/>`,
    // ---- 武僧（monk.js）----
    // 大招「十八羅漢陣」：一圈金色小人
    arhats: `<circle cx="32" cy="32" r="22" stroke="#ffd54f" stroke-width="3" stroke-dasharray="3 4"/>${[0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4, x = 32 + Math.cos(a) * 22, y = 32 + Math.sin(a) * 22; return `<circle cx="${x.toFixed(1)}" cy="${(y - 3).toFixed(1)}" r="3.5" fill="#ffcc80" stroke-width="2"/><path d="M${(x - 4).toFixed(1)} ${(y + 5).toFixed(1)} L${(x + 4).toFixed(1)} ${(y + 5).toFixed(1)} L${x.toFixed(1)} ${(y - 1).toFixed(1)} Z" fill="#ffa726" stroke-width="2"/>`; }).join('')}
        <circle cx="32" cy="32" r="6" fill="#ffe082" stroke-width="2.5"/>`,
    // 流派（七十二藝的四類）：外功金橘、硬功土褐、輕功竹青、氣功青
    external: `<path d="M16 26 C16 18 22 14 28 14 L44 14 C50 14 54 18 54 24 L54 40 C54 50 46 56 36 56 L26 56 C18 56 14 50 14 42 Z" fill="#ffcc80"/>
        <path d="M24 14 L24 30 M34 14 L34 30 M44 14 L44 30" stroke-width="3"/><path d="M14 36 C20 36 24 32 24 28" stroke-width="3"/>${[0, 1, 2].map(i => `<path d="M${6 - i} ${18 + i * 12} L${12 - i} ${18 + i * 12}" stroke="#ffb74d" stroke-width="3"/>`).join('')}`,
    hardstyle: `<path d="M32 6 C20 6 12 14 12 30 C12 46 22 58 32 58 C42 58 52 46 52 30 C52 14 44 6 32 6 Z" fill="#a1887f"/><path d="M20 22 L44 22 M18 32 L46 32 M20 42 L44 42" stroke="#6d4c41" stroke-width="3"/>${shine(22, 16, 4, 2.5)}`,
    lightfoot: `<path d="M10 46 C18 40 26 42 30 50" stroke="#c5e1a5" stroke-width="3"/><path d="M30 34 C38 28 46 30 50 38" stroke="#c5e1a5" stroke-width="3"/>
        <path d="M34 48 L48 48 L52 54 L30 54 Z" fill="#8d6e63"/><path d="M48 18 C52 10 60 10 62 16 C56 16 54 18 52 24 Z" fill="#eceff1"/><path d="M4 22 L16 22 M8 30 L18 30" stroke="#c5e1a5" stroke-width="3"/>`,
    // 氣功：一隻青色大手掌往前推，掌後拖著兩團祥雲
    qigong: cloudCurl(12, 16, 6.5, Math.PI * 0.5, 1) + cloudCurl(10, 48, 6.5, -Math.PI * 0.5, -1) + qiPalm(35, 32, 0.82, 90),
    // 招式「擊飛」：大拳頭把一隻怪打飛出去，飛出去的怪撞上後面那隻（撞擊處一顆星）
    knockFly: foe(53, 13, 0.36) + `<path d="${starPath(46, 20, 6.5, 2.6, 6)}" fill="#fff59d" stroke-width="1.8"/>`
        + flungFoe(36, 30, 0.42, 0.7, -0.7) + fistAt(17, 46, 0.58),
    // 招式「殘影」：武僧往右跑走，原地留下一個竹青色的殘影，殘影朝身邊的怪出拳
    afterimage: foe(9, 18, 0.34) + monkTint(22, 34, 1.15, 0.9) + fistAt(13, 28, 0.26, 1, IMAGE_ROBE)
        + duoStroke('M30 50 L38 50 M28 56 L36 56', '#c5e1a5', 2.2) + monkAt(48, 36, 1.2),
    // 招式「氣功波」：武僧推出一道青色的大氣浪，一層一層往前捲，浪頭上兩隻怪被沖走
    qiWave: monkAt(10, 40, 1.05)
        + [0, 1, 2].map(i => `<path d="M${22 + i * 10} ${12 + i * 2} C${34 + i * 10} ${22 + i} ${34 + i * 10} ${42 - i} ${22 + i * 10} ${52 - i * 2}" stroke-width="${7.5 - i}"/><path d="M${22 + i * 10} ${12 + i * 2} C${34 + i * 10} ${22 + i} ${34 + i * 10} ${42 - i} ${22 + i * 10} ${52 - i * 2}" stroke="${['#80deea', '#b2ebf2', '#e0f7fa'][i]}" stroke-width="${4 - i * 0.8}"/>`).join('')
        + flungFoe(54, 20, 0.3, 0.8, -0.6) + flungFoe(56, 44, 0.3, 0.8, 0.6),
    // 外功
    // 崩拳：拳頭打進一圈金橘色的震波，震波外圍的地面裂開
    // 虎爪（外功）：左下一個金橘虎掌印（掌墊＋四顆趾墊），三道金橘爪痕斜斜耙過右上的怪
    tigerClaw: foe(42, 26, 0.52, '#9e9e9e')
        + `<ellipse cx="14" cy="50" rx="8" ry="6.5" fill="#ffb74d" stroke-width="2"/>` + [[6, 40], [11, 36], [17, 36], [22, 40]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.8" fill="#ffb74d" stroke-width="1.6"/>`).join('')
        + [0, 1, 2].map(i => `<path d="M${26 + i * 7} ${50 - i * 3} Q${40 + i * 6} ${34 - i * 4} ${48 + i * 5} ${10 + i * 2}" fill="none" stroke-width="7"/><path d="M${26 + i * 7} ${50 - i * 3} Q${40 + i * 6} ${34 - i * 4} ${48 + i * 5} ${10 + i * 2}" fill="none" stroke="#ffb74d" stroke-width="4"/><path d="M${26 + i * 7} ${50 - i * 3} Q${40 + i * 6} ${34 - i * 4} ${48 + i * 5} ${10 + i * 2}" fill="none" stroke="#fff3e0" stroke-width="1.4"/>`).join(''),
    // 拳印（外功）：怪身上印著一個金色拳頭，四周幾道往外爆的光芒（快爆開了）
    fistSeal: foe(32, 34, 0.7, '#9e9e9e') + fistAt(32, 36, 0.42, 0.95)
        + duoStroke('M32 4 L32 10 M10 34 L4 34 M54 34 L60 34 M14 14 L10 10 M50 14 L54 10', '#ffb74d', 2.4),
    // 鐵砂掌（外功）：一隻掌拍在怪身上，掌心和怪身上沾滿一顆顆黑灰的鐵砂
    ironSand: foe(40, 34, 0.6, '#9e9e9e') + `<path d="M6 40 L6 22 Q6 16 11 16 L11 30 L11 12 Q11 8 15 8 Q19 8 19 12 L19 28 L19 10 Q19 6 23 6 Q27 6 27 10 L27 30 Q30 24 34 26 L28 44 Q24 50 16 50 L12 50 Q6 50 6 40 Z" fill="#ffcc80" stroke-width="2.4"/>`
        + [[14, 38], [20, 34], [22, 42], [40, 28], [46, 36], [38, 42], [50, 44], [34, 50], [44, 22]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 2 : 2.6}" fill="${i % 4 ? '#546e7a' : '#cfd8dc'}" stroke-width="1.2"/>`).join(''),
    // 拳勢（外功）：武僧往右跑、腳下拖著金色風痕，頭頂一串連擊數字點（越來越大的點）
    comboStride: monkAt(34, 36, 1.4) + duoStroke('M2 44 L18 44 M6 52 L20 52 M2 36 L14 36', '#ffe0b2', 2.4)
        + [[44, 12, 2.5], [52, 9, 3.2], [60, 6, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffb74d" stroke-width="1.6"/>`).join(''),
    // 鷹爪（外功）：上面一團金色指節伸出三根彎彎的深褐鷹爪，往下抓住一隻快倒的怪（怪頭上一條快見底的血條）
    eagleClaw: foe(32, 42, 0.56, '#9e9e9e') + `<rect x="16" y="56" width="32" height="5" rx="2" fill="#37474f" stroke-width="1.6"/><rect x="17" y="57" width="7" height="3" fill="#ffb74d" stroke="none"/>`
        + `<ellipse cx="32" cy="10" rx="10" ry="6" fill="#ffd54f" stroke-width="2.2"/>`
        + [-1, 0, 1].map(s => { const x = 32 + s * 17, toe = `M32 14 Q${32 + s * 15} 20 ${x} 36`, hook = `M${x} 36 Q${x + s * 2} 46 ${x - s * 6 - (s ? 0 : 5)} 47`;
            return `<path d="${toe}" fill="none" stroke-width="8"/><path d="${toe}" fill="none" stroke="#6d4c41" stroke-width="5"/><path d="${hook}" fill="none" stroke-width="5.5"/><path d="${hook}" fill="none" stroke="#eceff1" stroke-width="2.6"/>`; }).join('')
        + `<ellipse cx="32" cy="12" rx="10" ry="6" fill="#ffd54f" stroke-width="2.2"/>`,
    // 頂心肘（外功）：武僧側身，一隻彎起的手肘往右頂，頂到的怪往右飛、接觸點一道金色弧形衝擊
    elbowStrike: monkAt(18, 36, 1.5) + `<path d="M22 26 L38 32 L24 40" fill="none" stroke-width="10" stroke-linejoin="round"/><path d="M22 26 L38 32 L24 40" fill="none" stroke="#ffcc80" stroke-width="6" stroke-linejoin="round"/>${shine(35, 31, 2, 1.5)}`
        + `<path d="M40 18 Q48 30 40 42" fill="none" stroke-width="6"/><path d="M40 18 Q48 30 40 42" fill="none" stroke="#ffe0b2" stroke-width="3"/>` + foe(54, 30, 0.34, '#9e9e9e')
        + duoStroke('M48 16 L54 12 M48 44 L54 48', '#ffb74d', 2),
    // 衝拳（外功）：左下一串往右上走的腳印，走到頭是一個蓄滿勁的金拳頭（一圈光、四周往拳頭收的集氣線）
    rushFist: [[6, 56, 0], [14, 50, 1], [20, 58, 0], [28, 50, 1]].map(([x, y, o]) => `<ellipse cx="${x}" cy="${y}" rx="3" ry="4.5" fill="#ffcc80" stroke-width="1.6" opacity="${0.5 + o * 0.2}" transform="rotate(60 ${x} ${y})"/>`).join('')
        + `<circle cx="40" cy="26" r="18" fill="#ffe082" opacity="0.5" stroke="none"/>`
        + duoStroke([0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4 + 0.39, c = Math.cos(a), s = Math.sin(a); return `M${(40 + c * 24).toFixed(1)} ${(26 + s * 24).toFixed(1)} L${(40 + c * 19).toFixed(1)} ${(26 + s * 19).toFixed(1)}`; }).join(' '), '#ffe0b2', 2.4)
        + fistAt(40, 26, 0.54),
    // 百步神拳（稀有，外功）：武僧在左下角出拳，金色拳影沿著虛線飛過一大段，打中右上角遠遠的一隻小怪
    hundredStep: monkAt(10, 50, 1.0) + `<path d="M18 44 L46 18" fill="none" stroke="#ffb74d" stroke-width="2.6" stroke-dasharray="4 4"/>`
        + foe(56, 10, 0.24, '#9e9e9e') + `<g transform="rotate(45 46 18)">${fistAt(46, 18, 0.36)}</g>` + `<path d="${starPath(54, 12, 6, 2.6, 6)}" fill="#fff3e0" stroke-width="1.4"/>`,
    // 寸勁（稀有，外功）：拳頭貼著怪的身體，三圈金色的環往怪身上收進去（勁道打進身體）
    inchForce: foe(42, 32, 0.78, '#9e9e9e') + [0, 1].map(i => `<path d="M${36 + i * 9} 24 Q${39 + i * 9} 29 ${36 + i * 9} 34 Q${33 + i * 9} 39 ${36 + i * 9} 44" fill="none" stroke="#ffd54f" stroke-width="2.4" opacity="0.9"/>`).join('')
        + duoStroke('M58 20 L63 16 M59 32 L64 32 M58 44 L63 48', '#ffd54f', 2) + `<g transform="rotate(90 15 32)">${fistAt(15, 32, 0.5)}</g>`,
    // 石鎖（硬功）：武僧在中間，一塊帶把手的方石繞著他甩，後面拖一道弧形的甩動痕
    stoneLock: monkAt(26, 38, 1.2) + `<path d="M12 18 A24 24 0 0 1 44 14" fill="none" stroke="#cfd8dc" stroke-width="3" stroke-dasharray="5 4"/>`
        + `<g transform="rotate(20 50 30)"><path d="M44 22 L44 16 Q50 10 56 16 L56 22 L53 22 L53 18 Q50 15 47 18 L47 22 Z" fill="#90a4ae" stroke-width="2"/><path d="M40 22 L60 22 L62 38 L38 38 Z" fill="#78909c" stroke-width="2.4"/><path d="M53 23 L59.5 23 L61 37 L54 37 Z" fill="#546e7a" stroke="none"/><path d="M41 23.5 L48 23.5 L47 27 L40.5 27 Z" fill="#b0bec5" stroke="none"/></g>`,
    // 開碑手（硬功）：一隻掌拍在一塊石碑上，石碑從掌下裂開好幾道縫
    armorCrack: `<path d="M24 60 L24 16 Q24 6 36 6 Q48 6 48 16 L48 60 Z" fill="#90a4ae" stroke-width="2.6"/><path d="M40 8 Q48 9 48 16 L48 60 L42 60 Z" fill="#78909c" stroke="none"/>`
        + `<path d="M36 26 L32 34 L38 40 L33 50 L36 58 M38 40 L46 44 M32 34 L26 32" fill="none" stroke="#ffe0b2" stroke-width="4"/><path d="M36 26 L32 34 L38 40 L33 50 L36 58 M38 40 L46 44 M32 34 L26 32" fill="none" stroke-width="2"/>`
        + `<path d="M4 34 L4 18 Q4 13 8 13 L8 24 L8 9 Q8 5 11.5 5 Q15 5 15 9 L15 22 L15 8 Q15 4 18.5 4 Q22 4 22 8 L22 24 Q25 19 29 21 L24 36 Q21 42 14 42 L10 42 Q4 42 4 34 Z" fill="#ffcc80" stroke-width="2.4"/>`
        + duoStroke('M30 20 L34 16 M28 14 L30 9', '#ffe0b2', 1.8),
    // 佛號（硬功）：一串深褐佛珠圍成一圈，中間一顆大金珠，三圈金色聲波從佛珠往外擴
    arhatChant: [18, 24, 30].map((r, i) => `<circle cx="32" cy="32" r="${r}" fill="none" stroke="#ffd54f" stroke-width="${3 - i * 0.6}" opacity="${0.9 - i * 0.25}"/>`).join('')
        + Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2; return `<circle cx="${(32 + Math.cos(a) * 12).toFixed(1)}" cy="${(32 + Math.sin(a) * 12).toFixed(1)}" r="3.4" fill="#8d6e63" stroke-width="1.6"/>`; }).join('')
        + `<circle cx="32" cy="32" r="5.5" fill="#ffd54f" stroke-width="2"/>${shine(30.5, 30.5, 1.8, 1.2)}`,
    // 踏痕（硬功）：地上一個深深陷下去的大腳印（暗褐的坑），四周幾道裂痕
    stompPrint: `<ellipse cx="32" cy="40" rx="28" ry="22" fill="#8d6e63" stroke-width="2.4"/>`
        + `<path d="M30 60 C21 60 19 50 21 42 C23 34 21 28 25 24 C29 20 39 21 39 30 C39 38 37 42 39 50 C41 58 37 60 30 60 Z" fill="#3e2723" stroke-width="2.4"/>`
        + [[22, 17, 3.6], [28, 13, 3.4], [33.5, 13, 3], [38, 15.5, 2.6], [41, 20, 2.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#3e2723" stroke-width="1.8"/>`).join('')
        + duoStroke('M18 48 L9 52 L5 50 M42 40 L52 38 L57 42 M46 54 L52 58', '#bcaaa4', 2),
    // 舉鼎（硬功）：一座三足青銅鼎（兩隻立耳、腰上一圈金紋）往下砸，底下一隻怪，兩側幾道落下的速度線
    liftCauldron: foe(32, 52, 0.4, '#9e9e9e') + duoStroke('M8 6 L8 20 M56 6 L56 20 M14 2 L14 12 M50 2 L50 12', '#cfd8dc', 2)
        + [20, 32, 44].map(x => `<path d="M${x - 3} 32 L${x - 3.5} 42 L${x + 3.5} 42 L${x + 3} 32 Z" fill="#8d6e63" stroke-width="2"/>`).join('')
        + `<rect x="16" y="4" width="6" height="9" fill="#a1887f" stroke-width="2"/><rect x="42" y="4" width="6" height="9" fill="#a1887f" stroke-width="2"/>`
        + `<path d="M10 12 L54 12 Q54 36 32 36 Q10 36 10 12 Z" fill="#6d8b74" stroke-width="2.6"/><path d="M40 13 L53 13 Q52 32 37 35 Z" fill="#4e6b57" stroke="none"/>`
        + `<path d="M13 19 L51 19" stroke="#c5a46e" stroke-width="2"/><ellipse cx="32" cy="12" rx="22" ry="4" fill="#5d4037" stroke-width="2.4"/>${shine(17, 22, 3, 1.6)}`,
    // 鐵環（硬功）：一個斜斜的黑鐵環飛出去，後面一道繞回來的虛線箭頭
    ironRing: `<path d="M14 50 Q6 30 22 20" fill="none" stroke="#cfd8dc" stroke-width="2.4" stroke-dasharray="4 4"/><path d="M18 18 L24 19 L21 24" fill="none" stroke="#cfd8dc" stroke-width="2.4"/>`
        + `<ellipse cx="40" cy="36" rx="18" ry="10" transform="rotate(-30 40 36)" fill="none" stroke-width="9"/><ellipse cx="40" cy="36" rx="18" ry="10" transform="rotate(-30 40 36)" fill="none" stroke="#607d8b" stroke-width="5"/>`
        + `<path d="M28 32 Q30 24 38 21" fill="none" stroke="#eceff1" stroke-width="2"/>` + duoStroke('M60 22 L56 26 M62 32 L57 33', '#cfd8dc', 2),
    // 吞勁（硬功）：武僧肚子前面繞著三顆金珠，四周的勁（幾道金色的箭頭）往肚子收進來
    swallowForce: monkAt(32, 36, 1.7) + [0, 1, 2].map(i => { const a = i * 2.1 + 0.4; return `<circle cx="${(32 + Math.cos(a) * 10).toFixed(1)}" cy="${(44 + Math.sin(a) * 3.5).toFixed(1)}" r="3.4" fill="#ffd54f" stroke-width="1.6"/>`; }).join('')
        + [[2, 40, 14, 44], [62, 40, 50, 44], [6, 60, 16, 52], [58, 60, 48, 52]].map(([x0, y0, x1, y1]) => { const a = Math.atan2(y1 - y0, x1 - x0), h = (d, s) => `${(x1 + Math.cos(a + s) * d).toFixed(1)} ${(y1 + Math.sin(a + s) * d).toFixed(1)}`;
            return duoStroke(`M${x0} ${y0} L${x1} ${y1}`, '#ffd54f', 2.6) + `<path d="M${h(3, 0)} L${h(5, 2.5)} L${h(5, -2.5)} Z" fill="#ffd54f" stroke-width="1.4"/>`; }).join(''),
    // 不動明王（稀有，硬功）：武僧站定（沒有速度線），身邊一整圈氣牆，左右兩隻撲上來的怪被彈開
    immovable: `<circle cx="32" cy="34" r="20" fill="none" stroke-width="8"/><circle cx="32" cy="34" r="20" fill="none" stroke="#bcaaa4" stroke-width="4.5"/>` + monkAt(32, 36, 1.3)
        + foe(6, 22, 0.28, '#9e9e9e') + foe(58, 22, 0.28, '#9e9e9e') + duoStroke('M12 28 L8 32 M52 28 L56 32 M14 52 L9 57 M50 52 L55 57', '#ffe0b2', 2.2),
    // 推山（稀有，硬功）：武僧往右推著一堆疊起來的怪往前走，腳下拖著塵土
    pushMountain: monkAt(16, 40, 1.3) + foe(38, 44, 0.32, '#9e9e9e') + foe(52, 44, 0.32, '#9e9e9e') + foe(45, 26, 0.32, '#9e9e9e')
        + `<path d="M26 30 Q31 38 28 50" fill="none" stroke-width="6"/><path d="M26 30 Q31 38 28 50" fill="none" stroke="#bcaaa4" stroke-width="3.4"/>`
        + `<ellipse cx="8" cy="58" rx="6" ry="3" fill="#d7ccc8" stroke-width="1.6"/><ellipse cx="18" cy="60" rx="4" ry="2.4" fill="#d7ccc8" stroke-width="1.4"/>` + duoStroke('M2 32 L8 32 M2 40 L6 40', '#bcaaa4', 2),
    // 連影（輕功）：右邊的武僧和身後三個竹青殘影之間各連一道淡綠的勁，一隻怪卡在其中一道上
    linkedShadows: [[10, 14], [8, 38], [18, 58]].map(([x, y]) => `<path d="M48 34 L${x} ${y - 4}" fill="none" stroke="#33691e" stroke-width="6"/><path d="M48 34 L${x} ${y - 4}" fill="none" stroke="#aed581" stroke-width="3.4"/>`).join('')
        + monkTint(10, 18, 0.6, 0.75) + monkTint(8, 42, 0.6, 0.85) + monkTint(18, 60, 0.6, 0.95) + monkAt(50, 38, 1.1)
        + foe(30, 26, 0.24, '#9e9e9e') + `<path d="${starPath(30, 17, 4, 1.8, 5)}" fill="#f1f8e9" stroke-width="1.2"/>`,
    // 飛葉（輕功）：左下一個殘影，彈出兩片細長的竹葉朝右上的怪飛去（葉後面幾道風痕）
    flyingLeaf: monkTint(14, 46, 1.1, 0.85) + foe(54, 14, 0.3, '#9e9e9e')
        + [[34, 30, -40], [44, 22, -40]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M-11 0 Q0 -7 11 0 Q0 7 -11 0 Z" fill="#9ccc65" stroke-width="2"/><path d="M-8 0 L8 0" stroke="#f1f8e9" stroke-width="1.2"/></g>`).join('')
        + duoStroke('M24 44 L30 38 M30 46 L35 41', '#dcedc8', 1.8),
    // 疾風（輕功）：一道朝右凸的大月牙風刃，後面拖三道風痕
    gust: `<path d="M30 8 Q58 32 30 56" fill="none" stroke-width="11"/><path d="M30 8 Q58 32 30 56" fill="none" stroke="#c5e1a5" stroke-width="7"/><path d="M33 14 Q52 32 33 50" fill="none" stroke="#f1f8e9" stroke-width="2.4"/>`
        + duoStroke('M4 22 L22 22 M2 32 L26 32 M4 42 L22 42', '#dcedc8', 2.6),
    // 踏影（輕功）：武僧的腳踩在一個殘影上（腳下一圈綠光），殘影朝三個方向打出三記拳
    imageStep: `<path d="M58 30 Q58 6 40 8 Q26 10 28 26" fill="none" stroke="#ffcc80" stroke-width="2.6" stroke-dasharray="4 4"/><path d="M24 22 L28 28 L33 23" fill="none" stroke="#ffcc80" stroke-width="2.6"/>`
        + `<ellipse cx="30" cy="56" rx="18" ry="5" fill="none" stroke-width="5"/><ellipse cx="30" cy="56" rx="18" ry="5" fill="none" stroke="#c5e1a5" stroke-width="2.6"/>` + monkTint(30, 40, 1.3, 0.9)
        + [[8, 34], [52, 44], [12, 54]].map(([x, y]) => `<path d="${starPath(x, y, 6, 2.6, 6)}" fill="#dcedc8" stroke-width="1.6"/>`).join(''),
    // 步步連環（輕功）：一串腳下帶金色漣漪的小殘影往右上走，越後面越淡，最前面一串金色的連擊點
    stepCombo: [0, 1, 2].map(i => monkTint(10 + i * 16, 52 - i * 12, 0.8, 0.5 + i * 0.2) + `<ellipse cx="${10 + i * 16}" cy="${64 - i * 12}" rx="7" ry="2.4" fill="none" stroke="#ffe082" stroke-width="2"/>`).join('')
        + [[46, 14, 2.4], [53, 10, 3], [60, 6, 3.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffe082" stroke-width="1.6"/>`).join(''),
    // 纏影（輕功）：一個竹青殘影用幾道淡綠的絲黏在一隻怪身邊，跟著牠走（怪後面有速度線）
    stickyShadow: foe(42, 32, 0.55, '#9e9e9e') + duoStroke('M50 46 L60 46 M52 52 L62 52', '#bdbdbd', 1.8)
        + [-4, 4].map(o => `<path d="M18 ${32 + o} Q26 ${26 + o} 34 ${32 + o}" fill="none" stroke-width="4"/><path d="M18 ${32 + o} Q26 ${26 + o} 34 ${32 + o}" fill="none" stroke="#dcedc8" stroke-width="1.8"/>`).join('')
        + monkTint(14, 36, 1.0, 0.9),
    // 護影（輕功）：一隻怪撲到武僧身邊，牠背後冒出一個竹青殘影朝牠揮拳（殘影一圈冒出來的煙）
    guardShadow: monkAt(14, 40, 1.2) + foe(34, 34, 0.42, '#9e9e9e') + `<circle cx="52" cy="30" r="12" fill="none" stroke="#dcedc8" stroke-width="2" stroke-dasharray="3 3"/>` + monkTint(52, 34, 0.9, 0.9)
        + `<circle cx="42" cy="28" r="4.5" fill="#c5e1a5" stroke-width="1.8"/><path d="${starPath(38, 26, 5, 2.2, 6)}" fill="#f1f8e9" stroke-width="1.4"/>`,
    // 靜中生影（稀有，輕功）：武僧盤腿坐著不動，身邊一圈冒出好幾個竹青殘影
    stillImages: [0, 1, 2, 3, 4].map(i => { const a = -Math.PI / 2 + i / 5 * Math.PI * 2; return monkTint(32 + Math.cos(a) * 22, 34 + Math.sin(a) * 20, 0.7, 0.8); }).join('')
        + `<ellipse cx="32" cy="42" rx="10" ry="4" fill="#ffa726" stroke-width="2"/>` + monkAt(32, 36, 0.9),
    // 風捲殘雲（稀有，輕功）：一個殘影腳下捲著一團往上轉的旋風，朝右衝過兩隻怪
    windSweep: [0, 1, 2].map(i => `<ellipse cx="22" cy="${56 - i * 10}" rx="${10 + i * 5}" ry="${3.5 + i * 1.5}" fill="none" stroke-width="5"/><ellipse cx="22" cy="${56 - i * 10}" rx="${10 + i * 5}" ry="${3.5 + i * 1.5}" fill="none" stroke="#dcedc8" stroke-width="2.4"/>`).join('')
        + monkTint(22, 28, 1.0, 0.9) + foe(48, 26, 0.26, '#9e9e9e') + foe(56, 46, 0.26, '#9e9e9e') + duoStroke('M36 16 L44 14 M36 40 L44 42', '#dcedc8', 2),
    // 埋勁（氣功）：一隻怪胸口埋著一團三道勾起的青色氣結，左邊一隻氣掌正要打上去，氣結往外迸出幾道光
    buriedForce: foe(40, 32, 0.62, '#9e9e9e')
        + [0, 1, 2].map(i => { const a = i * Math.PI * 2 / 3, c = Math.cos, s = Math.sin; return `<path d="M${40 + c(a) * 2} ${36 + s(a) * 2} Q${40 + c(a + 0.9) * 9} ${36 + s(a + 0.9) * 9} ${40 + c(a + 1.9) * 10} ${36 + s(a + 1.9) * 10}" fill="none" stroke-width="5"/><path d="M${40 + c(a) * 2} ${36 + s(a) * 2} Q${40 + c(a + 0.9) * 9} ${36 + s(a + 0.9) * 9} ${40 + c(a + 1.9) * 10} ${36 + s(a + 1.9) * 10}" fill="none" stroke="#80deea" stroke-width="3"/>`; }).join('')
        + `<circle cx="40" cy="36" r="3" fill="#ffffff" stroke-width="1.4"/>` + duoStroke('M54 22 L60 16 M56 38 L63 38 M53 50 L59 56', '#e0f7fa', 2)
        + qiPalm(12, 40, 0.42, 90),
    // 八卦掌（氣功）：武僧站在地上一圈撐開的青色氣環中間，環的外緣八道氣往上崩，兩隻怪被震得往外飛
    baguaPalm: `<ellipse cx="32" cy="50" rx="28" ry="11" fill="#80deea" fill-opacity="0.25" stroke-width="5"/><ellipse cx="32" cy="50" rx="28" ry="11" fill="none" stroke="#80deea" stroke-width="3"/><ellipse cx="32" cy="50" rx="15" ry="6" fill="none" stroke="#e0f7fa" stroke-width="1.8"/>`
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4 + Math.PI / 8, x = 32 + Math.cos(a) * 28, y = 50 + Math.sin(a) * 11; return duoStroke(`M${x} ${y} L${x + Math.cos(a) * 3} ${y - 10}`, '#e0f7fa', 2.2); }).join('')
        + monkAt(32, 44, 0.95) + foe(6, 18, 0.24, '#9e9e9e') + foe(58, 16, 0.24, '#9e9e9e'),
    // 八門（氣功）：武僧往八個方向射出青色氣線，每條線頭一個三爻卦象
    eightGates: [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
        const a = i * Math.PI / 4, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux, L = 21;
        const tri = [[1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]][i];
        const bars = tri.map((yang, j) => {
            const d = L + 3 + j * 3.4, cx = 32 + ux * d, cy = 32 + uy * d;
            return yang ? `M${cx - px * 4} ${cy - py * 4} L${cx + px * 4} ${cy + py * 4}`
                : `M${cx - px * 4} ${cy - py * 4} L${cx - px * 1.2} ${cy - py * 1.2} M${cx + px * 1.2} ${cy + py * 1.2} L${cx + px * 4} ${cy + py * 4}`;
        }).join(' ');
        return duoStroke(`M${32 + ux * 9} ${32 + uy * 9} L${32 + ux * L} ${32 + uy * L}`, '#80deea', 2.6) + duoStroke(bars, '#e0f7fa', 1.4);
    }).join('') + monkAt(32, 36, 0.7),
    // 留掌（氣功）：一隻立起來的青色氣掌浮在一圈地上氣環上，外面一道白光繞了大半圈，右下的武僧已經走開
    lingeringPalm: `<ellipse cx="24" cy="54" rx="16" ry="6" fill="none" stroke-width="5"/><ellipse cx="24" cy="54" rx="16" ry="6" fill="none" stroke="#80deea" stroke-width="2.6"/>`
        + `<path d="M24 6 A20 20 0 1 1 6.7 36" fill="none" stroke-width="5"/><path d="M24 6 A20 20 0 1 1 6.7 36" fill="none" stroke="#ffffff" stroke-width="2.4"/>`
        + qiPalm(24, 27, 0.6, 0) + monkAt(54, 50, 0.75) + duoStroke('M42 56 L46 56 M40 50 L44 50', '#ffcc80', 1.8),
    // 分浪（氣功）：一隻氣掌往右飛，飛到盡頭分成上下兩道浪（各一隻小氣掌），分岔的地方一團青光
    splitWave: `<path d="M4 32 L30 32" stroke-width="9"/><path d="M4 32 L30 32" stroke="#80deea" stroke-width="5"/><path d="M30 32 Q40 30 50 14 M30 32 Q40 34 50 50" fill="none" stroke-width="8"/><path d="M30 32 Q40 30 50 14 M30 32 Q40 34 50 50" fill="none" stroke="#80deea" stroke-width="4"/>`
        + `<circle cx="30" cy="32" r="6" fill="#e0f7fa" stroke-width="2"/>` + qiPalm(52, 12, 0.36, 45) + qiPalm(52, 52, 0.36, 135) + qiPalm(14, 32, 0.38, 90),
    // 氣雲（氣功）：一團青色的雲（底下深、頂上亮）飄在一隻怪頭上往下灑氣，後面幾道風痕
    qiCloud: foe(36, 46, 0.42, '#9e9e9e')
        + [[18, 26, 11], [30, 18, 13], [44, 20, 12], [52, 28, 9], [34, 30, 12]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#26c6da" stroke-width="2.4"/>`).join('')
        + [[18, 26, 11], [30, 18, 13], [44, 20, 12], [52, 28, 9], [34, 30, 12]].map(([x, y, r]) => `<circle cx="${x}" cy="${y - 2}" r="${r - 2.5}" fill="#80deea" stroke="none"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.45}" r="${r * 0.35}" fill="#e0f7fa" stroke="none"/>`).join('')
        + duoStroke('M2 18 L10 18 M2 28 L7 28', '#e0f7fa', 2) + duoStroke('M30 50 L30 58 M42 50 L42 58', '#80deea', 1.6),
    // 氣絲（氣功）：武僧胸口牽出一條彎彎的青色細絲，另一頭纏在一隻怪身上（怪身上一團青光）
    qiThread: monkAt(14, 42, 1.1) + `<circle cx="50" cy="26" r="12" fill="#80deea" fill-opacity="0.35" stroke="none"/>` + foe(50, 24, 0.4, '#9e9e9e')
        + `<path d="M20 34 Q30 18 36 30 T50 28" fill="none" stroke-width="5"/><path d="M20 34 Q30 18 36 30 T50 28" fill="none" stroke="#80deea" stroke-width="2.8"/><path d="M20 34 Q30 18 36 30 T50 28" fill="none" stroke="#ffffff" stroke-width="1"/>`,
    // 周天（稀有，氣功）：八隻小氣掌繞著武僧排成一圈，全都朝外推出去
    qiRing: [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4; return qiPalm(32 + Math.cos(a) * 22, 32 + Math.sin(a) * 22, 0.27, a * 180 / Math.PI + 90); }).join('')
        + `<circle cx="32" cy="32" r="13" fill="none" stroke="#80deea" stroke-width="2" stroke-dasharray="3 3"/>` + monkAt(32, 36, 0.62),
    // 御氣（稀有，氣功）：一隻氣掌拖著一條彎回來的青色氣帶，轉了個大彎追向右上角的怪
    guidedQi: `<path d="M6 54 Q34 62 40 40 T56 14" fill="none" stroke-width="11"/><path d="M6 54 Q34 62 40 40 T56 14" fill="none" stroke="#80deea" stroke-width="7" stroke-opacity="0.7"/><path d="M6 54 Q34 62 40 40 T56 14" fill="none" stroke="#e0f7fa" stroke-width="2"/>`
        + foe(54, 10, 0.26, '#9e9e9e') + qiPalm(44, 28, 0.42, 30) + duoStroke('M12 40 L18 42 M24 46 L28 50', '#e0f7fa', 1.8),
    heavyFist: duoStroke('M2 24 L10 24 M2 34 L7 34 M2 44 L10 44', '#ffb74d', 2.5)
        + `<path d="M46 12 L44 6 L48 2 M62 24 L58 21 M61 46 L64 50 M47 56 L45 62 M32 50 L28 54" stroke-width="2.5"/>`
        + `<circle cx="46" cy="34" r="15" stroke-width="8"/><circle cx="46" cy="34" r="15" stroke="#ffb74d" stroke-width="4"/>`
        + `<path d="${starPath(46, 34, 10, 4.5, 8)}" fill="#fff3e0" stroke-width="2"/>`
        + `<g transform="rotate(90 23 34)">${fistAt(23, 34, 0.62)}</g>`,
    // 連珠拳：三記拳影一上一中一下同時打出去，各打中右邊一隻不同的小怪（打中處一顆衝擊星）
    flurry: [14, 34, 54].map((y, i) => duoStroke(`M2 ${y - 5} L9 ${y - 5} M2 ${y + 5} L9 ${y + 5}`, '#ffb74d', 2)
        + `<g transform="rotate(90 ${22 + i % 2 * 4} ${y})">${fistAt(22 + i % 2 * 4, y, 0.44)}</g>`
        + foe(54, y, 0.3) + `<path d="${starPath(43 + i % 2 * 3, y, 5, 2.2, 6)}" fill="#fffde7" stroke-width="1.6"/>`).join(''),
    // 餘勁：左下那隻怪被拳打得翻白眼倒下，拳頭從牠身上沿虛線彎過去，打中右上的下一隻
    fistCarry: `<g transform="translate(-6 28) scale(0.62)"><path d="${GHOST_PATH}" fill="#9e9e9e" stroke-width="4"/><path d="M22 22 L29 29 M29 22 L22 29 M35 22 L42 29 M42 22 L35 29" stroke-width="4"/></g>`
        + `<path d="${starPath(25, 36, 6, 2.6, 8)}" fill="#ffb74d" stroke-width="1.6"/>`
        + `<path d="M28 30 C30 20 34 16 38 16" stroke="#ffcc80" stroke-width="2.6" stroke-dasharray="4 3"/>`
        + `<g transform="rotate(35 41 22)">${fistAt(41, 22, 0.4)}</g>`
        + foe(56, 12, 0.3) + `<path d="${starPath(50, 16, 4.5, 2, 6)}" fill="#fffde7" stroke-width="1.5"/>`,
    // 流星：被打飛的怪拖著一條金色彗星尾斜斜砸下來，落點地上一圈衝擊波、一個坑和幾道透著金光的裂縫
    meteor: `<ellipse cx="40" cy="53" rx="21" ry="7.5" stroke-width="7"/><ellipse cx="40" cy="53" rx="21" ry="7.5" stroke="#ffb74d" stroke-width="3.2"/>`
        + `<ellipse cx="40" cy="53" rx="8.5" ry="3.2" fill="#5d4037" stroke-width="2.2"/>`
        + duoStroke('M31 54 L24 57 L17 56 M49 52 L56 49 M46 56 L51 61', '#ffcc80', 1.8)
        + `<path d="M25 41 C19 34 18 30 14 27 C16 26 17 25 16 23 C12 20 10 16 3 4 C13 12 17 13 21 15 C21 17 23 18 25 18 C28 22 32 25 38 30 Z" fill="#ffb74d" stroke-width="2.6"/>`
        + `<path d="M27 37 C22 31 21 28 18 26 C20 25 20 23 19 21 C17 18 14 15 10 10 C16 15 19 16 22 18 C23 20 25 21 26 21 C29 25 31 27 34 30 Z" fill="#ffe082" stroke="none"/>`
        + `<path d="M29 34 C26 30 24 27 22 24 C25 26 27 27 29 28 C30 30 31 31 32 31 Z" fill="#fffde7" stroke="none"/>`
        + foe(36, 38, 0.44)
        + [[9, 19], [19, 9], [5, 27]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.9" fill="#ffe082" stroke-width="1.2"/>`).join(''),
    // 點穴：右上一隻小怪身上沿正中亮起三個金色穴位（一條經脈連著），左下一隻手捏劍指（食指中指併攏伸直）點在中間那個穴位上
    pressurePoint: foe(42, 26, 0.8)
        + `<path d="M42 31 L42 49" stroke="#ffd54f" stroke-width="2" opacity="0.8"/>`
        + [31, 40, 49].map(y => `<circle cx="42" cy="${y}" r="3.8" fill="#ffd54f" stroke-width="2"/><circle cx="40.9" cy="${y - 1.1}" r="1.3" fill="#fff8e1" stroke="none"/>`).join('')
        + `<circle cx="42" cy="40" r="8" stroke="#ffd54f" stroke-width="2"/>`
        + `<g transform="translate(2 7)">`
        + `<path d="M6 60 L14 46 Q16 42 20 42 L24 42 L36 32 Q39 30 40 33 Q40 35 38 36 L30 44 L34 44 Q37 44 37 47 Q37 50 34 50 L26 52 Q22 58 14 62 Z" fill="#ffcc80" stroke-width="2.6"/>`
        + `<path d="M24 42 L35 34.5 M27 47 L33 47" stroke="#c68a4e" stroke-width="1.6"/>`
        + `<path d="M12 50 Q12 46 15 44" stroke="#fff3e0" stroke-width="1.6"/></g>`,
    // 硬功
    // 戰士的板甲（鐵甲卡、局外強化「受到的傷害」）：鋼製胸甲配肩甲，金邊領口、鉚釘、下襬分片，右下一點被打中迸出的火星
    plateArmor: `<path d="M5 24 C5 15 13 10 22 12 L24 27 C16 27 10 29 5 32 Z" fill="#78909c"/><path d="M59 24 C59 15 51 10 42 12 L40 27 C48 27 54 29 59 32 Z" fill="#78909c"/>`
        + `<path d="M18 12 C24 17 40 17 46 12 L50 30 C50 44 44 54 32 59 C20 54 14 44 14 30 Z" fill="#b0bec5"/>`
        + `<path d="M32 21 L32 55 M17 41 C26 45 38 45 47 41 M20 49 C28 52 36 52 44 49" stroke="#607d8b" stroke-width="2.5"/>`
        + duoStroke('M24 14 C27 21 37 21 40 14', '#ffc400', 3)
        + [[19, 19], [45, 19], [17, 33], [47, 33]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#ffc400" stroke-width="1.2"/>`).join('')
        + shine(24, 28, 3.5, 7, 15)
        + `<path d="${starPath(53, 47, 7, 2.6, 4)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 借力：小怪撲過來的那股紫色勁道，被手掌一圈轉成金色、原路打回去
    counter: foe(12, 30, 0.42) + duoStroke('M22 22 C34 12 48 14 52 24', '#b39ddb', 3.5) + `<path d="M52 24 L45 22 L50 17 Z" fill="#b39ddb" stroke-width="1.8"/>`
        + `<g transform="translate(48 36) scale(0.9)"><path d="M-8 10 L-8 -10 C-8 -12.5 -4.5 -12.5 -4.5 -10 L-4.5 -3 L-3.5 -13 C-3.5 -15.5 0 -15.5 0 -13 L0 -3 L1 -12 C1 -14.5 4.5 -14.5 4.5 -12 L4.5 -2 L5.5 -8 C5.5 -10.5 9 -10.5 9 -8 L9 4 C9 10 5 14 0 14 C-5 14 -8 12 -8 10 Z" fill="#ffcc80" stroke-width="2.4"/></g>`
        + duoStroke('M44 54 C34 60 22 56 20 44', '#ffd54f', 4) + `<path d="M20 42 L15 50 L25 50 Z" fill="#ffd54f" stroke-width="2"/>`
        + `<path d="${starPath(14, 36, 6, 2.6, 6)}" fill="#fff8e1" stroke-width="1.8"/>`,
    // 行陣：金色的羅漢陣跟著武僧往右走，身後留下兩圈越來越淡的陣影和速度線
    marchArray: [[16, 0.3], [25, 0.55]].map(([x, o]) => `<circle cx="${x}" cy="34" r="17" stroke="#ffd54f" stroke-width="2.4" stroke-dasharray="3 4" opacity="${o}"/>`).join('')
        + duoStroke('M2 22 L10 22 M1 34 L7 34 M2 46 L10 46', '#ffe082', 2)
        + `<circle cx="39" cy="34" r="19" stroke-width="6.5"/><circle cx="39" cy="34" r="19" stroke="#ffd54f" stroke-width="3"/>`
        + [0, 1, 2, 3, 4, 5].map(i => {
            const a = -Math.PI / 2 + i * Math.PI / 3, x = 39 + Math.cos(a) * 19, y = 34 + Math.sin(a) * 19;
            return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="#ffcc80" stroke-width="1.8"/>`;
        }).join('')
        + monkAt(40, 36, 1.05) + duoStroke('M51 56 L60 56 M56 52 L60 56 L56 60', '#ffe082', 2),
    // 鐵牛：鐵灰色的牛頭，一對大彎角、鼻環，腳下揚起塵土
    bulldoze: `<path d="M18 20 C8 22 2 14 4 4 C10 12 16 14 22 14 Z M46 20 C56 22 62 14 60 4 C54 12 48 14 42 14 Z" fill="#f1ead6"/>`
        + `<path d="M15 19 L7 25 L16 28 Z M49 19 L57 25 L48 28 Z" fill="#78909c" stroke-width="2.5"/>`
        + `<path d="M18 16 C22 10 42 10 46 16 L48 36 C48 48 42 56 32 56 C22 56 16 48 16 36 Z" fill="#90a4ae"/>`
        + `<path d="M21 25 L28 29 M43 25 L36 29" stroke-width="3.5"/><circle cx="26" cy="33" r="2.2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="38" cy="33" r="2.2" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<ellipse cx="32" cy="46" rx="12" ry="8" fill="#cfd8dc"/><circle cx="27" cy="46" r="2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="37" cy="46" r="2" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<path d="M26 52 C26 60 38 60 38 52" stroke-width="5"/><path d="M26 52 C26 60 38 60 38 52" stroke="#ffca28" stroke-width="2.5"/>`
        + `<path d="M0 62 C-1 55 5 52 9 56 C11 52 17 54 15 62 Z M64 62 C65 55 59 52 55 56 C53 52 47 54 49 62 Z" fill="#d7ccc8" stroke-width="2"/>${shine(24, 18, 4, 2)}`,
    // 金鐘罩：一口銅鐘（掛環、一圈鐘乳、腰帶、鐘口厚邊、鐘錘）
    goldBell: bellAt(32, 33, 1),
    // 千斤墜：一塊帶提把的石秤砣往下砸，底下的小怪被壓扁，兩邊噴出塵土
    crushDrop: duoStroke('M20 0 L20 6 M32 0 L32 4 M44 0 L44 6', '#cfd8dc', 2)
        + `<path d="M26 12 C26 5 38 5 38 12" stroke-width="3.5"/>`
        + `<path d="M17 12 L47 12 L53 33 L11 33 Z" fill="#78909c"/><path d="M14 23 L50 23" stroke="#546e7a" stroke-width="2.5"/>${shine(21, 17, 3.5, 1.6, -10)}`
        + `<path d="M8 56 C8 45 18 41 32 41 C46 41 56 45 56 56 Z" fill="#b39ddb"/><path d="M24 47 L28 51 M28 47 L24 51 M36 47 L40 51 M40 47 L36 51" stroke-width="2.2"/>`
        + [[7, 44, 6], [57, 44, 6], [3, 54, 4.5], [61, 54, 4.5]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#d7ccc8" stroke-width="2"/>`).join('')
        + duoStroke('M12 36 L5 30 M52 36 L59 30', '#d7ccc8', 2),
    // 輕功
    // 幻影：武僧身後排著一串越來越淡的竹青殘影
    moreImages: [0.45, 0.65, 0.85].map((o, i) => monkTint(11 + i * 10, 38, 1.15, o)).join('') + monkAt(47, 38, 1.25)
        + `<path d="M4 59 L60 59" stroke="#c5e1a5" stroke-width="3" stroke-dasharray="3 5"/>`,
    // 步步生蓮：竹青殘影腳下開著一朵金蓮花
    imageZen: monkTint(32, 22, 1.3, 0.95) + shine(28, 9, 2.4, 1.2, -20)
        + `<ellipse cx="32" cy="55" rx="24" ry="5" fill="#c8a24a"/>`
        + [[-66, 22], [66, 22], [-36, 24], [36, 24], [0, 22]].map(([deg, len]) => `<path transform="rotate(${deg} 32 55)" d="M32 55 C23 ${55 - len * 0.45} 26 ${55 - len * 0.85} 32 ${55 - len} C38 ${55 - len * 0.85} 41 ${55 - len * 0.45} 32 55 Z" fill="${deg ? '#ffb300' : '#ffe082'}"/>`).join(''),
    // 燕子三抄：一隻竹青色的燕子拖著風，折回來飛向武僧
    imageDash: monkAt(10, 48, 1.1) + duoStroke('M62 4 C60 16 54 24 46 26 M62 22 C58 30 52 34 44 34', '#c5e1a5', 2.5)
        + `<g transform="translate(32 28) rotate(-20) scale(1.5)"><path d="M-14 0 C-8 -5 4 -5 10 -2 L20 -9 L15 0 L20 9 L10 2 C4 5 -8 5 -14 0 Z" fill="#c5e1a5" stroke-width="2"/>`
        + `<path d="M-3 -2 L4 -18 L11 -3 Z M-3 2 L3 15 L10 3 Z" fill="#9ccc65" stroke-width="1.8"/><path d="M-14 0 C-10 1 -6 2 -2 2" stroke="#f1f8e9" stroke-width="1.4"/><circle cx="-9" cy="-1" r="1.3" fill="${ICON_OUTLINE}" stroke="none"/></g>`,
    // 移形換影：左下被殘影打倒的怪（灰、翻白眼）捲進一陣竹葉旋風，右上原地換出一個竹青色的殘影
    imageSwap: `<g transform="translate(${15 - 32 * 0.5} ${47 - 30 * 0.5}) scale(0.5)"><path d="${GHOST_PATH}" fill="#9e9e9e" stroke-width="5"/><path d="M22 22 L29 29 M29 22 L22 29 M35 22 L42 29 M42 22 L35 29" stroke-width="4.5"/></g>`
        + duoStroke('M20 36 C12 26 20 14 32 16 C42 18 44 28 38 34', '#f1f8e9', 2.2)
        + bambooLeaf(9, 29, -80, 1.35) + bambooLeaf(19, 11, -25, 1.35) + bambooLeaf(36, 9, 25, 1.2)
        + monkTint(47, 42, 1.25, 0.95) + shine(43, 30, 2.4, 1.2, -20)
        + [[56, 20, 4], [58, 36, 3], [33, 44, 3]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.4, 4)}" fill="#f1f8e9" stroke-width="1.2"/>`).join(''),
    // 追影：遠處那隻盯著你的大怪身邊「砰」一聲冒出一個大殘影揍牠（一圈竹青煙、放射的閃光）；左下角很遠的小小武僧是你
    shadowChase: `<path d="M9 52 L30 38" stroke="#c5e1a5" stroke-width="2" stroke-dasharray="2 4"/>` + monkAt(7, 55, 0.55)
        + foe(50, 30, 0.78)
        + `<ellipse cx="28" cy="52" rx="16" ry="5" fill="#c5e1a5" opacity="0.85"/>`
        + duoStroke('M13 22 L18 26 M10 36 L16 37 M22 9 L24 15 M36 8 L35 14', '#f1f8e9', 2.5)
        + monkTint(28, 33, 1.25, 0.95) + fistAt(41, 30, 0.34, 1, IMAGE_ROBE) + shine(24, 22, 2.4, 1.2, -20),
    // 裂地（外功）：左上一記拳影打中一隻小怪（衝擊星），牠腳下往右下裂出三道透著金光的鋸齒地縫（深褐裂唇、金橘光、白芯），
    // 地縫竄到的地方蹦起碎石，右邊另一隻小怪被地縫掃到
    groundCrack: [['M22 44 L30 47 L36 45 L44 50 L50 49 L60 55', 1], ['M22 44 L28 52 L27 57 L33 62', 0.8], ['M22 44 L32 39 L38 41 L46 35 L52 36 L60 30', 1]].map(([d, k]) =>
        `<path d="${d}" stroke="#5d4037" stroke-width="${8 * k}"/><path d="${d}" stroke="#ffb74d" stroke-width="${4.4 * k}"/><path d="${d}" stroke="#fff3e0" stroke-width="${1.6 * k}"/>`).join('')
        + `<path d="M44 50 L46 57" stroke="#5d4037" stroke-width="4"/><path d="M44 50 L46 57" stroke="#ffb74d" stroke-width="2"/>`
        + `<ellipse cx="22" cy="44" rx="7" ry="3" fill="#ffe0b2" stroke="none" opacity="0.8"/>`
        + foe(20, 34, 0.42) + `<path d="${starPath(26, 26, 6, 2.6, 8)}" fill="#fff3e0" stroke-width="1.6"/>`
        + `<g transform="rotate(45 13 14)">${fistAt(13, 14, 0.36)}</g>` + duoStroke('M2 4 L6 8 M8 2 L10 6', '#ffb74d', 1.6)
        + foe(54, 22, 0.32)
        + [[40, 30, 15], [52, 44, -20], [33, 55, 40]].map(([x, y, r]) => `<path transform="rotate(${r} ${x} ${y})" d="M${x - 3.5} ${y - 1} L${x - 0.5} ${y - 3.5} L${x + 3.5} ${y - 1} L${x + 2.5} ${y + 2.5} L${x - 2.5} ${y + 3} Z" fill="#8d6e63" stroke-width="1.5"/>`).join(''),
    // 飛踢（輕功）：左下一個淡竹青的殘影正在散掉（虛線輪廓、幾點碎光），從它那裡飛出一條往前蹬直的竹青腿影（腳掌朝前、腳底深綠），
    // 身後拖著速度線，踢中右上一隻小怪（一彎白弧）
    flyKick: monkTint(12, 47, 1.05, 0.6)
        + [[5, 30, 2.6], [21, 33, 2.2], [3, 57, 2]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.4, 4)}" fill="#f1f8e9" stroke-width="1.1"/>`).join('')
        + duoStroke('M10 40 L20 35 M14 50 L24 44', '#f1f8e9', 1.8)
        + `<g transform="translate(34 32) rotate(-35) scale(1.25)">`
        + `<path d="M-22 -7 L0 -5 L0 5 L-22 8 Q-25.5 0.5 -22 -7 Z" fill="#c5e1a5" stroke-width="2.2"/><path d="M-20 -4 L-2 -2.8" stroke="#f1f8e9" stroke-width="1.4"/>`
        + `<path d="M0 -5 L4.5 -4.5 L4.5 4.5 L0 5 Z" fill="#f1f8e9" stroke-width="1.8"/><path d="M2.2 -4.8 L2.2 4.8" stroke-width="1"/>`
        + `<path d="M4.5 -4.5 Q7 -11 12 -10.5 Q14.5 -10 14.5 -6 L14.5 5 L4.5 4.5 Z" fill="#aed581" stroke-width="2.2"/><path d="M12 -9.5 L14.5 -6 L14.5 5 L12 5 Z" fill="#558b2f" stroke="none"/></g>`
        + foe(54, 14, 0.38) + duoStroke('M44 25 Q49 17 47 8', '#f1f8e9', 2.2),
    // 金剛掌（硬功）：天上一隻五指併攏、掌心朝外的金色巨掌往下拍（上方幾道往下的速度線），
    // 正壓在底下一隻被拍扁的小怪身上（頭上冒星），地上一圈金色衝擊環
    vajraPalm: `<ellipse cx="32" cy="55" rx="27" ry="7" stroke-width="7"/><ellipse cx="32" cy="55" rx="27" ry="7" stroke="#ffd54f" stroke-width="3.4"/>`
        + `<g transform="translate(32 54) scale(0.55 0.32)"><path d="${GHOST_PATH}" transform="translate(-32 -30)" fill="#b39ddb" stroke-width="6"/></g>`
        + duoStroke('M14 4 L14 14 M50 4 L50 14 M8 14 L8 22 M56 14 L56 22', '#fff8e1', 1.8)
        + `<path d="M17 47 L17 20 C17 15 20 13 23 13 L23 10 C23 6 26 4 29 4 C31 4 33 5 34 7 C35 5 37 4 39 5 C42 6 43 8 43 11 L43 16 C45 15 48 16 48 20 L48 47 Q32 51 17 47 Z" fill="#ffd54f" stroke-width="2.6"/>`
        + `<path d="M23 14 L23 30 M29 6 L29 30 M35 8 L35 30 M41 12 L41 30" stroke="#c79100" stroke-width="1.6"/>`
        + `<path d="M17 34 C11 30 9 24 12 21 C14 19 17 22 18 26" fill="#ffd54f" stroke-width="2.4"/>`
        + `<ellipse cx="32" cy="39" rx="9" ry="5" fill="#fff8e1" stroke="none"/><path d="M22 42 Q32 46 44 41" stroke="#c79100" stroke-width="1.4"/>`
        + shine(22, 20, 1.8, 5, 0)
        + [[8, 46, 3.5], [56, 46, 3.5]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.4, 5)}" fill="#fff59d" stroke-width="1.3"/>`).join(''),
    // 氣珠（氣功）：中間打坐蓄氣的武僧（腳下一圈淡青的氣），身邊一圈虛線軌道上繞著三顆珍珠白的氣珠（青色雲紋、白亮點），
    // 第四顆拖著青色尾巴射向右上的小怪、打中處散開一圈氣
    qiPearl: `<ellipse cx="24" cy="40" rx="20" ry="9" stroke="#80deea" stroke-width="2.2" stroke-dasharray="3 3"/>` + monkAt(24, 38, 1.05)
        + duoStroke('M42 32 Q48 22 50 18', '#80deea', 3)
        + [[6, 40], [24, 50], [42, 42], [50, 18]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.6" fill="#e0f7fa" stroke-width="1.8"/>`
            + `<path d="M${x + 2.8} ${y + 0.6} A2.9 2.9 0 1 1 ${x + 0.5} ${y - 2.6}" stroke="#26c6da" stroke-width="1.4"/><circle cx="${x - 2}" cy="${y - 2.2}" r="1.6" fill="#ffffff" stroke="none"/>`).join('')
        + foe(56, 10, 0.3) + `<circle cx="51" cy="16" r="9" stroke="#e0f7fa" stroke-width="2" opacity="0.8"/>`,
    swift: `<path d="M24 14 L36 14 L36 38 L50 44 C56 46 56 54 50 54 L24 54 Z" fill="#8d6e63"/><path d="M24 44 L52 44" stroke-width="3"/><path d="M4 26 L16 26 M2 36 L14 36 M6 46 L18 46" stroke="#c5e1a5" stroke-width="3.5"/>`,
    // 閃避：武僧往旁邊一側身，原地留下淡淡的殘影，紫色的爪擊從殘影穿過去
    evade: monkAt(24, 38, 1.5, 0.3) + monkAt(42, 38, 1.5)
        + duoStroke('M2 26 C14 30 24 34 34 36 M4 38 C14 40 22 42 30 42 M2 50 C12 50 20 48 28 46', '#b39ddb', 3)
        + duoStroke('M56 26 C60 30 60 40 56 44', '#c5e1a5', 2.5),
    // 入定（局外強化「入定回血」）
    zenHeal: `<path d="M12 50 C12 40 22 36 32 36 C42 36 52 40 52 50 Z" fill="#ffa726"/><circle cx="32" cy="24" r="10" fill="#ffcc80"/><path d="M28 24 L30 24 M34 24 L36 24" stroke-width="2"/>${duoStroke('M52 8 L52 22 M45 15 L59 15', '#81c784', 3)}`,
    // 無盡連打（局外強化「連擊加成上限」）：拳頭打出一串越來越大的打擊星，最上面那顆還在往上長
    comboCap: fistAt(22, 42, 0.72) + `${[[42, 46, 5], [48, 32, 6.5], [54, 16, 8]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.42, 6)}" fill="#ffb74d" stroke-width="2"/>`).join('')}` + duoStroke('M44 10 L44 2 M40 6 L44 2 L48 6', '#ffd54f', 2.2),
    // 氣功
    // 排山：一隻又寬又大的氣功掌，底下標著寬度
    qiWidth: qiPalm(33, 32, 0.88, 0) + duoStroke('M4 58 L60 58 M10 53 L4 58 L10 63 M54 53 L60 58 L54 63', '#ffd54f', 2.5),
    // 聚氣：右邊兩隻被波打倒的小怪（翻白眼）身上各飄出一縷青色真氣，彎彎地飛回左邊打坐蓄氣的武僧，武僧身上一圈氣
    qiGather: `<circle cx="16" cy="40" r="15" stroke="#80deea" stroke-width="2.6" stroke-dasharray="4 3"/>` + monkAt(16, 42, 1.1)
        + [[50, 16, 'M44 18 C34 10 26 18 24 28'], [52, 48, 'M46 46 C38 54 30 52 27 46']].map(([x, y, d]) =>
            `<g transform="translate(${x - 32 * 0.36} ${y - 30 * 0.36}) scale(0.36)"><path d="${GHOST_PATH}" fill="#9e9e9e" stroke-width="7"/><path d="M22 22 L29 29 M29 22 L22 29 M35 22 L42 29 M42 22 L35 29" stroke-width="6"/></g>`
            + `<path d="${d}" stroke-width="7"/><path d="${d}" stroke="#80deea" stroke-width="3.5"/>`).join('')
        + [[24, 28], [27, 46]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.2" fill="#26c6da" stroke-width="1.8"/><circle cx="${x - 1}" cy="${y - 1}" r="1.6" fill="#ffffff" stroke="none"/>`).join(''),
    // 氣牆：地上一道青色的氣帶，帶上一排高低起伏往上冒的氣柱、頂上飄著氣點；上面一隻怪撞上牆被彈開（撞到的地方鼓起一道弧）
    qiWall: `<path d="M5 55 L59 55" stroke-width="12"/><path d="M5 55 L59 55" stroke="#80deea" stroke-width="7"/><path d="M5 55 L59 55" stroke="#e0f7fa" stroke-width="2"/>`
        + `<path d="M7 54 L7 31 C15 25 23 34 31 30 C39 26 46 32 57 27 L57 54 Z" fill="#4dd0e1" fill-opacity="0.45" stroke-width="2.5"/>`
        + `<path d="M7 31 C15 25 23 34 31 30 C39 26 46 32 57 27" stroke="#e0f7fa" stroke-width="1.6"/>`
        + [[12, 20], [22, 24], [32, 21], [42, 25], [52, 24]].map(([x, h]) => `<path d="M${x} 52 L${x} ${52 - h}" stroke="#b2ebf2" stroke-width="3.2" stroke-opacity="0.9"/><path d="M${x} 50 L${x} ${55 - h}" stroke="#ffffff" stroke-width="1.2" opacity="0.8"/>`
            + `<circle cx="${x + 2}" cy="${47 - h}" r="1.9" fill="#e0f7fa" stroke-width="1.2"/>`).join('')
        + duoStroke('M24 21 Q31 13 38 21', '#b2ebf2', 2.4)
        + flungFoe(44, 9, 0.34, 0.6, -0.8),
    // 雙掌：兩隻張開的手掌往前推，各推出一道氣功波
    qiCount: `${[[16, 44], [42, 50]].map(([x, y]) => `<circle cx="${x + 1}" cy="${y - 27}" r="8.5" fill="#80deea"/><circle cx="${x + 1}" cy="${y - 27}" r="4" fill="#e0f7fa" stroke="none"/><path d="M${x - 9} ${y - 36} C${x - 4} ${y - 42} ${x + 6} ${y - 42} ${x + 11} ${y - 36}" stroke="#80deea" stroke-width="2.2"/><g transform="translate(${x} ${y})"><path d="M-8 10 L-8 -10 C-8 -12.5 -4.5 -12.5 -4.5 -10 L-4.5 -3 L-3.5 -13 C-3.5 -15.5 0 -15.5 0 -13 L0 -3 L1 -12 C1 -14.5 4.5 -14.5 4.5 -12 L4.5 -2 L5.5 -8 C5.5 -10.5 9 -10.5 9 -8 L9 4 C9 10 5 14 0 14 C-5 14 -8 12 -8 10 Z" fill="#ffcc80" stroke-width="2.4"/><path d="M-8 3 L-13 -2 C-14.5 -4 -12 -6 -10.5 -4.5 L-8 -2" fill="#ffcc80" stroke-width="2.2"/></g>`).join('')}`,
    // 蓄勁：腳下那面八卦，外環多亮出一截（多蓄一秒）
    zenCharge: bagua(30, 32, 0.85) + duoStroke('M30 4 A28 28 0 0 1 58 32', '#ffffff', 3.5) + duoStroke('M56 46 L56 60 M50 52 L56 46 L62 52', '#ffd54f', 2.6),
    // 吐納：武僧的側臉特寫（光頭、閉眼），右上一股綠色的氣捲成漩渦吸進鼻子，嘴前吐出兩道青色的氣往右下轟出去
    qiBreath: `<path d="M4 62 C4 50 12 45 22 45 L36 45 C44 45 48 52 48 62 Z" fill="#ffa726"/>`
        + `<path d="M18 46 L18 39 L32 39 L32 46" fill="#ffcc80" stroke-width="2.5"/>`
        + `<path d="M24 41 C12 41 7 32 7 24 C7 13 15 7 25 7 C35 7 41 13 41 21 L41 24 L45 30 L41 31 L41 34 L39 35 L40 37 C38 41 32 42 24 41 Z" fill="#ffcc80"/>`
        + `<path d="M19 23 C17 26 17 29 20 30" fill="#ffb74d" stroke-width="2"/>`
        + `<path d="M29 22 C31 24 34 24 36 22" stroke-width="2.4"/><path d="M39 34 L35 34" stroke-width="2"/>`
        + shine(20, 13, 6, 3)
        + duoStroke('M50 5 C60 1 63 12 56 13 C50 14 50 7 56 8 M56 13 C55 20 51 25 46 28', '#a5d6a7', 3.6)
        + `<path d="M56 13 C55 20 51 25 46 28" stroke="#f1f8e9" stroke-width="1.2"/>`
        + duoStroke('M42 36 C50 36 53 41 61 39 M42 38 C49 43 50 51 58 54', '#80deea', 3.2)
        + `<path d="M42 36 C50 36 53 41 61 39" stroke="#e0f7fa" stroke-width="1.1"/>`,
    // 傳說
    thirteenMonks: `${[[10, 40], [22, 34], [34, 40], [46, 34], [56, 40]].map(([x, y]) => `<circle cx="${x}" cy="${y - 10}" r="4.5" fill="#ffcc80" stroke-width="2"/><path d="M${x - 5} ${y + 10} L${x - 5} ${y} C${x - 5} ${y - 4} ${x + 5} ${y - 4} ${x + 5} ${y} L${x + 5} ${y + 10} Z" fill="#ffa726" stroke-width="2"/>`).join('')}
        <path d="M4 54 L60 46" stroke-width="4"/><path d="M4 54 L60 46" stroke="#8d6e63" stroke-width="2"/>`,
    // 金剛怒目：一串佛珠在右邊斷開、珠子飛出去，中間炸開一團琥珀金的震波
    vajraWrath: `<path d="${starPath(32, 37, 19, 10, 12)}" fill="#ffb300"/><circle cx="32" cy="37" r="8" fill="#fff8e1" stroke-width="2.5"/>
        <path d="${Array.from({ length: 11 }, (_, i) => { const a = (160 + i * 21) * Math.PI / 180; return `${i ? 'L' : 'M'}${(32 + Math.cos(a) * 25).toFixed(1)} ${(37 + Math.sin(a) * 25).toFixed(1)}`; }).join(' ')}" stroke-width="2"/>
        ${Array.from({ length: 11 }, (_, i) => { const a = (160 + i * 21) * Math.PI / 180, x = 32 + Math.cos(a) * 25, y = 37 + Math.sin(a) * 25; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === 5 ? 5 : 3.8}" fill="${i === 5 ? '#ffd54f' : '#8d6e63'}" stroke-width="2"/>`; }).join('')}
        ${[[59, 47, 3.6], [55, 57, 3.2], [47, 61, 2.8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#8d6e63" stroke-width="2"/>`).join('')}
        <path d="M51 41 L55 44 M48 50 L51 54 M41 55 L43 59" stroke="#ffe082" stroke-width="2"/>${shine(28, 33, 2.5, 1.6)}`,
    // 回龍勁：氣功掌打出去，在盡頭捲一團祥雲掉頭，兩股纏在一起的氣拖在後面飛回武僧身邊
    returningQi: monkAt(9, 46, 0.95)
        + duoStroke('M18 46 L44 46 C60 46 61 22 47 18', '#80deea', 3.5)
        + duoStroke('M47 18 C42 12 38 22 34 16 C30 10 28 20 24 16', '#80deea', 2.6) + duoStroke('M47 18 C42 24 38 12 34 18 C30 24 28 12 24 18', '#e0f7fa', 2)
        + cloudCurl(52, 32, 6, 0, -1) + qiPalm(19, 18, 0.48, -90),
    // 戰士的大招：兩支交叉擲出的標槍
    javelin: spear(6, 52, 54, 6, 18, 4) + spear(16, 62, 60, 28, 18, 4) + `<path d="M2 36 L12 36 M2 44 L9 44" stroke="#ffcc80" stroke-width="3"/>`,
    // 戰士的狂怒：怒吼的橘色獸頭盔
    rage: `<path d="M12 22 C6 12 8 4 14 2 C14 10 18 16 22 20 Z M52 22 C58 12 56 4 50 2 C50 10 46 16 42 20 Z" fill="#f1ead6"/>
        <path d="M32 12 C18 12 12 22 12 34 C12 46 20 56 32 58 C44 56 52 46 52 34 C52 22 46 12 32 12 Z" fill="#ff6d00"/>
        <path d="M18 30 L28 34 M46 30 L36 34" stroke-width="4"/><path d="M22 44 C26 52 38 52 42 44 L38 48 L32 44 L26 48 Z" fill="#1b1424"/>${shine(22, 20, 4, 2.5)}`,
    clock: `<circle cx="32" cy="35" r="23" fill="#f1ead6"/><rect x="26" y="4" width="12" height="7" rx="2" fill="#b0bec5"/><path d="M32 11 L32 12" stroke-width="3"/>
        <path d="M32 35 L32 20 M32 35 L42 40" stroke-width="4"/><circle cx="32" cy="35" r="2.5" fill="#1b1424" stroke="none"/>${shine(21, 24, 4, 2.5)}`,
    trophy: `<path d="M18 10 L46 10 L46 24 C46 34 40 40 32 40 C24 40 18 34 18 24 Z" fill="#ffd54f"/>
        <path d="M18 15 C8 15 8 29 19 30 M46 15 C56 15 56 29 45 30" stroke-width="4"/>
        <rect x="27" y="40" width="10" height="8" fill="#e0a82e"/><rect x="18" y="48" width="28" height="8" rx="2" fill="#e0a82e"/>${shine(25, 18, 3, 6, 0)}`,
    battery: `<rect x="4" y="14" width="50" height="36" rx="6" fill="#f1ead6"/><rect x="54" y="24" width="7" height="16" rx="2" fill="#f1ead6"/>
        <rect x="10" y="20" width="12" height="24" rx="2" fill="#7cb342" stroke-width="2.5"/><rect x="25" y="20" width="12" height="24" rx="2" fill="#7cb342" stroke-width="2.5"/>`,
    // 減少晃動：手機畫面兩側的震動線
    reduceShake: duoStroke('M10 23 C6 28 6 36 10 41 M54 23 C58 28 58 36 54 41', '#f1ead6', 3.5) + duoStroke('M4 27 C2.5 30 2.5 34 4 37 M60 27 C61.5 30 61.5 34 60 37', '#f1ead6', 2.5) +
        `<rect x="17" y="8" width="30" height="48" rx="6" fill="#7e8bd6"/><rect x="21" y="14" width="22" height="32" rx="2" fill="#26324a" stroke-width="2.5"/>
        <path d="M21 40 L27 33 L31 37 L36 30 L43 38 L43 46 L21 46 Z" fill="#4db6ac" stroke-width="2.5"/><circle cx="37" cy="21" r="3" fill="#fff3c4" stroke-width="2"/>
        <circle cx="32" cy="51" r="1.8" fill="#1b1424" stroke="none"/>${shine(22, 11, 3, 1.5, 0)}`,
    fullscreen: duoStroke('M9 23 L9 9 L23 9 M41 9 L55 9 L55 23 M55 41 L55 55 L41 55 M23 55 L9 55 L9 41', '#f1ead6', 5),
    install: duoStroke('M10 40 L10 54 L54 54 L54 40', '#ffd54f', 5) + duoStroke('M32 8 L32 38 M20 27 L32 39 L44 27', '#f1ead6', 5),
    podium: `<rect x="23" y="22" width="18" height="34" fill="#ffd54f"/><rect x="6" y="34" width="17" height="22" fill="#cfd8dc"/><rect x="41" y="40" width="17" height="16" fill="#d7965a"/>
        <path d="${starPath(32, 11, 8, 3.5, 5)}" fill="#ffd54f" stroke-width="3"/>${shine(28, 28, 2, 4, 0)}`,
    fork: duoStroke('M32 58 L32 34 L14 12 M32 34 L50 12 M14 24 L14 12 L26 12 M50 24 L50 12 L38 12', '#FFE082', 5),
    share: duoStroke('M24 26 L16 26 L16 56 L48 56 L48 26 L40 26', '#f1ead6', 4) + duoStroke('M32 40 L32 8 M22 18 L32 8 L42 18', '#4fc3f7', 4),
    addHome: `<rect x="9" y="9" width="46" height="46" rx="11" fill="#f1ead6"/><path d="M32 20 L32 44 M20 32 L44 32" stroke="#37474f" stroke-width="6"/>`,
    menuDots: `<circle cx="32" cy="13" r="6" fill="#f1ead6"/><circle cx="32" cy="32" r="6" fill="#f1ead6"/><circle cx="32" cy="51" r="6" fill="#f1ead6"/>`,
    browser: `<circle cx="32" cy="32" r="24" fill="#4fc3f7"/><path d="M8 32 L56 32 M32 8 C20 20 20 44 32 56 M32 8 C44 20 44 44 32 56" stroke-width="3"/>`,
    gear: `<path d="${starPath(32, 32, 26, 20, 8)}" fill="#b0bec5"/><circle cx="32" cy="32" r="8" fill="#37474f"/>`,
    music: duoStroke('M25 46 L25 16 M51 40 L51 10', '#f1ead6', 4) + `<path d="M23 10 L53 3 L53 15 L23 22 Z" fill="#f1ead6"/>
        <ellipse cx="17" cy="47" rx="10" ry="7.5" fill="#f1ead6" transform="rotate(-20 17 47)"/><ellipse cx="43" cy="41" rx="10" ry="7.5" fill="#f1ead6" transform="rotate(-20 43 41)"/>`,
    speaker: `<path d="M10 24 L22 24 L36 12 L36 52 L22 40 L10 40 Z" fill="#f1ead6"/>${duoStroke('M44 22 C49 27 49 37 44 42', '#f1ead6', 4)}${duoStroke('M50 15 C59 24 59 40 50 49', '#f1ead6', 4)}`,
    reroll: duoStroke('M48 26 C44 16 34 11 24 15 C17 18 13 24 13 31', '#8fd3ff') + `<path d="M50 12 L49 28 L36 23 Z" fill="#8fd3ff"/>` +
        duoStroke('M16 38 C20 48 30 53 40 49 C47 46 51 40 51 33', '#8fd3ff') + `<path d="M14 52 L15 36 L28 41 Z" fill="#8fd3ff"/>`,
    lock: `<path d="M20 28 L20 20 C20 12 25 8 32 8 C39 8 44 12 44 20 L44 28" stroke-width="10"/><path d="M20 28 L20 20 C20 12 25 8 32 8 C39 8 44 12 44 20 L44 28" stroke="#90a4ae" stroke-width="5"/>
        <rect x="13" y="27" width="38" height="29" rx="5" fill="#ffca28"/><circle cx="32" cy="39" r="4" fill="${ICON_OUTLINE}" stroke="none"/><path d="M32 41 L32 48" stroke-width="4"/>`,
    // 對局紀錄（設定畫面）：木夾板夾著一張紙，紙上一條血量起伏的心跳線、底下兩行字
    runLog: `<rect x="12" y="10" width="40" height="50" rx="5" fill="#8d6e63"/><rect x="17" y="17" width="30" height="38" rx="2" fill="#f1ead6" stroke-width="3"/>
        <path d="M20 32 L26 32 L29 24 L33 41 L36 28 L39 32 L44 32" stroke="#e57373" stroke-width="3.5"/>
        <path d="M21 45 L43 45 M21 50 L35 50" stroke="#a1887f" stroke-width="2.5"/>
        <rect x="24" y="5" width="16" height="10" rx="3" fill="#ffca28" stroke-width="3"/>${shine(18, 22, 2, 5, 0)}`,
    // 主角升級（寶棺轉盤）：金色徽章上兩道往上疊的綠色箭頭，旁邊一顆閃光
    levelUp: `<circle cx="32" cy="35" r="25" fill="#ffca28"/><circle cx="32" cy="35" r="19" fill="#ffe082" stroke-width="2.5"/>
        <path d="M18 34 L32 20 L46 34 L46 42 L32 28 L18 42 Z" fill="#7cb342" stroke-width="3"/>
        <path d="M18 46 L32 32 L46 46 L46 54 L32 40 L18 54 Z" fill="#aed581" stroke-width="3"/>
        ${shine(21, 22, 4, 7)}<path d="${starPath(53, 11, 8, 3, 4)}" fill="#fff3c4" stroke-width="2.5"/>`,
    summon: `<circle cx="32" cy="32" r="25" fill="#7e57c2"/><circle cx="32" cy="32" r="17" stroke="#d1c4e9" stroke-width="2.5"/><path d="M32 20 L32 44 M20 32 L44 32" stroke-width="10"/><path d="M32 20 L32 44 M20 32 L44 32" stroke="#f3e5f5" stroke-width="5"/>`,
    home: `<path d="M8 32 L32 10 L56 32 L49 32 L49 55 L15 55 L15 32 Z" fill="#f1ead6"/><rect x="27" y="38" width="10" height="17" fill="#8d6e63"/>`,
    // ---- 首領、遺跡、戰鬥中的狀態 ----
    // 首領（首領來襲、最終決戰、首領血條、畫面邊的箭頭、打倒幾隻）：長角的紫骷髏
    boss: `<path d="M16 22 C8 18 4 8 8 2 C10 12 16 14 22 16 Z" fill="#8d6e63"/><path d="M48 22 C56 18 60 8 56 2 C54 12 48 14 42 16 Z" fill="#8d6e63"/>
        <path d="M32 12 C19 12 12 21 12 32 C12 40 16 45 21 47 L21 58 L43 58 L43 47 C48 45 52 40 52 32 C52 21 45 12 32 12 Z" fill="#b39ddb"/>
        <path d="M19 30 L29 34 L27 41 L19 39 Z" fill="#e040fb" stroke-width="3"/><path d="M45 30 L35 34 L37 41 L45 39 Z" fill="#e040fb" stroke-width="3"/>
        <path d="M32 42 L29 48 L35 48 Z" fill="${ICON_OUTLINE}" stroke="none"/><path d="M27 58 L27 53 M32 58 L32 53 M37 58 L37 53" stroke-width="2.5"/>`,
    // 招魂墓碑：冒綠火的墓碑
    tombstone: `<path d="M14 58 L14 24 C14 12 22 6 32 6 C42 6 50 12 50 24 L50 58 Z" fill="#90a4ae"/><path d="M8 58 L56 58" stroke-width="5"/>
        <path d="M32 18 L32 42 M24 26 L40 26" stroke="#607d8b" stroke-width="4"/>
        <path d="M52 30 C46 26 46 20 50 14 C50 20 56 22 56 28 C56 32 54 34 52 34 Z" fill="#69f0ae" stroke-width="2.5"/>${shine(22, 16, 3, 5, 20)}`,
    // 招魂反轉（打倒招魂墓碑、墓碑換邊替你招守墓騎士）：天藍的墓碑頂著一團天藍魂火，兩側一對翻轉箭頭
    tombClaim: `<path d="M18 60 L18 30 C18 20 24 15 32 15 C40 15 46 20 46 30 L46 60 Z" fill="#81d4fa"/><path d="M12 60 L52 60" stroke-width="5"/>
        <path d="M32 30 L32 50 M25 37 L39 37" stroke="#e1f5fe" stroke-width="4"/>
        <path d="M32 18 C25 14 24 8 28 2 C29 7 33 8 34 4 C39 9 39 15 32 18 Z" fill="#4fc3f7" stroke-width="2.5"/>
        <path d="M10 40 C4 30 6 20 12 15" stroke-width="7"/><path d="M10 40 C4 30 6 20 12 15" stroke="#e1f5fe" stroke-width="3"/><path d="M12 15 L4 16 L10 22 Z" fill="#e1f5fe" stroke-width="2"/>
        <path d="M54 24 C60 34 58 44 52 49" stroke-width="7"/><path d="M54 24 C60 34 58 44 52 49" stroke="#e1f5fe" stroke-width="3"/><path d="M52 49 L60 48 L54 42 Z" fill="#e1f5fe" stroke-width="2"/>${shine(25, 26, 3, 5, 20)}`,
    // 首領換階段（怒吼、變強、叫小怪）：紫色的三道爪痕上一個往上的箭頭
    bossPhase: duoStroke('M12 52 L26 14', '#ce93d8', 6) + duoStroke('M26 56 L40 18', '#ce93d8', 6) + duoStroke('M40 58 L52 26', '#ce93d8', 6)
        + `<path d="M48 4 L60 18 L53 18 L53 28 L43 28 L43 18 L36 18 Z" fill="#f3e5f5" stroke-width="2.5"/>`,
    // 職業玩法介紹（標題畫面、暫停選單打開職業介紹）：藍色圓牌上一個問號
    classGuide: `<circle cx="32" cy="32" r="26" fill="#42a5f5"/><circle cx="32" cy="32" r="19" fill="#90caf9" stroke="none"/>
        <path d="M24 25 C24 17 40 16 40 25 C40 31 32 31 32 38" stroke-width="10"/><path d="M24 25 C24 17 40 16 40 25 C40 31 32 31 32 38" stroke="#ffffff" stroke-width="5"/>
        <circle cx="32" cy="48" r="4.5" fill="#ffffff" stroke-width="3"/>${shine(20, 18, 4, 2.5)}`,
    // 地上的毒池：綠骷髏加交叉骨
    poisonPool: duoStroke('M12 48 L52 60 M52 48 L12 60', '#c5e1a5', 4) + `<path d="M32 6 C20 6 13 14 13 25 C13 32 16 36 21 39 L21 47 L43 47 L43 39 C48 36 51 32 51 25 C51 14 44 6 32 6 Z" fill="#9ccc65"/>
        <ellipse cx="25" cy="26" rx="5" ry="6" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="39" cy="26" rx="5" ry="6" fill="${ICON_OUTLINE}" stroke="none"/><path d="M32 32 L29 38 L35 38 Z" fill="${ICON_OUTLINE}" stroke="none"/>`,
    // 精英詞綴（第一次出現的橫幅）：精英腳下的金圈，一邊分裂光球、一邊暴走的火
    eliteAffix: `<ellipse cx="32" cy="50" rx="26" ry="9" stroke-width="9"/><ellipse cx="32" cy="50" rx="26" ry="9" stroke="#ffd54f" stroke-width="4"/>
        <circle cx="19" cy="30" r="11" fill="#9ccc65"/>${shine(15, 26, 3, 2)}
        <path d="M44 46 C35 46 32 38 35 31 C37 26 41 24 41 16 C47 21 49 26 49 30 C51 28 52 25 51 21 C57 27 58 36 55 41 C53 44 49 46 44 46 Z" fill="#ff8a3d"/>`,
    // 波次事件「精英潮」：金色浪頭
    evEliteTide: `<path d="M4 54 L4 40 C10 40 12 30 20 24 C28 18 40 18 46 26 C40 26 36 30 38 36 C42 30 52 30 58 36 L60 54 Z" fill="#ffd54f"/>
        <path d="M10 46 C16 44 20 46 26 44 M34 48 C40 46 46 48 52 46" stroke="#e0a82e" stroke-width="3"/>${shine(26, 26, 5, 2.5, -20)}
        <circle cx="50" cy="14" r="3" fill="#fff59d" stroke-width="2.5"/><circle cx="58" cy="22" r="2" fill="#fff59d" stroke-width="2"/>`,
    // 遺跡「戰鼓祭壇」：紫色戰鼓與鼓棒
    altar: `<path d="M10 22 L10 48 C10 53 20 56 32 56 C44 56 54 53 54 48 L54 22" fill="#8e24aa"/>
        <ellipse cx="32" cy="22" rx="22" ry="8" fill="#f1ead6"/><path d="M14 32 L22 50 L32 32 L42 50 L50 32" stroke="#ffd54f" stroke-width="3"/>
        <path d="M18 2 L28 16 M46 2 L36 16" stroke-width="7"/><path d="M18 2 L28 16 M46 2 L36 16" stroke="#d7965a" stroke-width="3.5"/>`,
    // 護佑祭壇（主角受傷減半一陣子）：青色的六角護盾，中間一顆亮點
    altarWard: `<path d="M32 4 L56 18 L56 46 L32 60 L8 46 L8 18 Z" fill="#26c6da"/><path d="M32 14 L47 23 L47 41 L32 50 L17 41 L17 23 Z" fill="#b2ebf2" stroke-width="3"/>
        <path d="${starPath(32, 32, 9, 3.5, 4)}" fill="#ffffff" stroke-width="2"/>${shine(18, 20, 4, 2.5, -30)}`,
    // 遲滯祭壇（全場怪物變慢）：慢吞吞的蝸牛
    altarSlow: `<path d="M4 52 C4 44 12 42 20 42 L50 42 C56 42 60 46 60 52 Z" fill="#d7ccc8"/>
        <path d="M50 42 C50 36 52 30 54 26 M56 42 C57 36 60 32 62 30" stroke-width="3"/><circle cx="54" cy="25" r="3" fill="#d7ccc8" stroke-width="2.5"/><circle cx="61" cy="29" r="2.5" fill="#d7ccc8" stroke-width="2"/>
        <circle cx="30" cy="30" r="19" fill="#8bc34a"/><path d="M30 30 C30 26 36 26 36 31 C36 37 26 38 25 31 C24 23 36 20 41 27 C46 35 38 46 28 45" stroke="#33691e" stroke-width="3"/>${shine(20, 18, 4, 2.5)}`,
    // 永久強化的「通用」分頁（七個職業都吃得到的強化）：三個不同顏色的兜帽身影並肩站，頭上一顆金星
    metaShared: `<path d="${starPath(32, 11, 9, 4, 5)}" fill="#ffd54f" stroke-width="3"/><circle cx="14" cy="12" r="2" fill="#fff59d" stroke-width="1.5"/><circle cx="50" cy="12" r="2" fill="#fff59d" stroke-width="1.5"/>
        ${[[17, 36, 0.78, '#9575cd'], [47, 36, 0.78, '#66bb6a'], [32, 43, 1, '#42a5f5']].map(([x, y, s, c]) => {
            const p = (dx, dy) => `${(x + dx * s).toFixed(1)} ${(y + dy * s).toFixed(1)}`;
            return `<path d="M${p(-13, 20)} C${p(-13, 0)} ${p(-9, -13)} ${p(0, -15)} C${p(9, -13)} ${p(13, 0)} ${p(13, 20)} Z" fill="${c}"/>
                <path d="M${p(-13, 20)} L${p(-6, 6)} M${p(13, 20)} L${p(6, 6)}" stroke="rgba(27,20,36,0.35)" stroke-width="2"/>
                <ellipse cx="${x}" cy="${(y - 2 * s).toFixed(1)}" rx="${(7.5 * s).toFixed(1)}" ry="${(8.5 * s).toFixed(1)}" fill="rgba(27,20,36,0.3)" stroke="none"/>
                <ellipse cx="${x}" cy="${(y - 2 * s).toFixed(1)}" rx="${(6 * s).toFixed(1)}" ry="${(7 * s).toFixed(1)}" fill="#2a1f33" stroke-width="2"/>
                <circle cx="${(x - 2.4 * s).toFixed(1)}" cy="${(y - 2 * s).toFixed(1)}" r="${(1.4 * s).toFixed(1)}" fill="#f1ead6" stroke="none"/><circle cx="${(x + 2.4 * s).toFixed(1)}" cy="${(y - 2 * s).toFixed(1)}" r="${(1.4 * s).toFixed(1)}" fill="#f1ead6" stroke="none"/>
                ${shine(x - 6 * s, y - 9 * s, 2.5 * s, 1.5 * s)}`;
        }).join('')}`,
    // 聚寶祭壇（地上的經驗全部飛過來）：中間一個琥珀色漩渦，三顆經驗光球拖著速度線繞進去
    altarMagnet: `<circle cx="32" cy="32" r="18" fill="#ffb74d"/>
        ${[0, 120, 240].map(r => `<path d="M32 32 C36 25 45 24 49 31" transform="rotate(${r} 32 32)" stroke="#b26a00" stroke-width="3"/>`).join('')}
        <circle cx="32" cy="32" r="4" fill="#fff8e1" stroke-width="2"/>${shine(24, 22, 4, 2.5)}
        ${[-70, 50, 170].map(deg => {
            const a = deg * Math.PI / 180, R = 23, x = 32 + Math.cos(a) * R, y = 32 + Math.sin(a) * R;
            const tx = Math.sin(a), ty = -Math.cos(a), ox = Math.cos(a), oy = Math.sin(a);
            const streak = (off, l0, l1) => `M${(x + tx * l0 + ox * off).toFixed(1)} ${(y + ty * l0 + oy * off).toFixed(1)} L${(x + tx * l1 + ox * off).toFixed(1)} ${(y + ty * l1 + oy * off).toFixed(1)}`;
            return `<path d="${streak(-3, 8, 15)} ${streak(3, 8, 12)}" stroke-width="5"/><path d="${streak(-3, 8, 15)} ${streak(3, 8, 12)}" stroke="#b2ebf2" stroke-width="2"/>
                <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="#62dbe2"/>${shine(x - 2, y - 2, 2.2, 1.4)}`;
        }).join('')}`,
    // 遺跡「靈泉」：石盆裡的綠水，上面一滴
    spring: `<path d="M8 36 L56 36 L50 56 L14 56 Z" fill="#90a4ae"/><ellipse cx="32" cy="36" rx="24" ry="7" fill="#66bb6a"/><path d="M18 47 L46 47" stroke="#607d8b" stroke-width="2.5"/>
        <path d="M32 4 C26 12 22 17 22 22 C22 28 27 31 32 31 C37 31 42 28 42 22 C42 17 38 12 32 4 Z" fill="#a5d6a7"/>${shine(28, 20, 2.5, 4, 20)}`,
    // 遺跡「封印寶棺」：被鐵鍊綁住的寶箱（吸血鬼的不死流派是直立的棺材 coffin，別混）
    coffinRelic: `<path d="M6 30 L58 30 L54 56 L10 56 Z" fill="#a1887f"/><path d="M6 30 C6 16 18 10 32 10 C46 10 58 16 58 30 Z" fill="#8d6e63"/>
        <path d="M6 30 L58 30" stroke-width="4"/><path d="M8 14 L56 54 M56 14 L8 54" stroke-width="7"/><path d="M8 14 L56 54 M56 14 L8 54" stroke="#b0bec5" stroke-width="3"/>
        <rect x="24" y="24" width="16" height="16" rx="3" fill="#ffca28"/><circle cx="32" cy="31" r="2.5" fill="${ICON_OUTLINE}" stroke="none"/>`,
    // 大軍狂暴（新星、戰鼓祭壇給的狀態）：紫光裡的交叉雙劍
    armyFrenzy: `<circle cx="32" cy="32" r="26" fill="#7b1fa2"/>
        <path d="M14 14 L44 44 M50 14 L20 44" stroke-width="10"/><path d="M14 14 L44 44 M50 14 L20 44" stroke="#f1ead6" stroke-width="5"/>
        <path d="M40 48 L48 40 M24 48 L16 40" stroke-width="9"/><path d="M40 48 L48 40 M24 48 L16 40" stroke="#ffd54f" stroke-width="4"/>
        <path d="M46 46 L54 54 M18 46 L10 54" stroke-width="9"/><path d="M46 46 L54 54 M18 46 L10 54" stroke="#6d4c41" stroke-width="4"/>`,
    // 祝福（多一次三選一）：打開的書，上面一顆星
    draft: `<path d="M6 22 C16 18 26 20 32 26 C38 20 48 18 58 22 L58 54 C48 50 38 52 32 58 C26 52 16 50 6 54 Z" fill="#f1ead6"/><path d="M32 26 L32 58" stroke-width="3"/>
        <path d="M12 30 C18 28 22 29 26 31 M12 38 C18 36 22 37 26 39 M38 31 C42 29 46 28 52 30 M38 39 C42 37 46 36 52 38" stroke="#a1887f" stroke-width="2.5"/>
        <path d="${starPath(32, 11, 9, 4, 5)}" fill="#ffd54f" stroke-width="2.5"/>`,
    // 靈魂流派：環裡的靈魂（靈魂本身＝錢包是 soul）
    soulSchool: `<circle cx="32" cy="32" r="26" stroke-width="9"/><circle cx="32" cy="32" r="26" stroke="#80deea" stroke-width="4"/>
        <path d="M32 52 C23 52 19 44 23 37 C26 32 27 26 25 18 C32 22 35 28 35 33 C37 30 38 27 38 22 C45 29 46 38 43 44 C41 49 37 52 32 52 Z" fill="#62dbe2"/>`,
    // ---- 詛咒 ----
    // 詛咒本身（詛咒等級、詛咒按鈕）：紫色符印
    curse: `<circle cx="32" cy="32" r="25" fill="#6a1b9a"/><circle cx="32" cy="32" r="19" stroke="#ce93d8" stroke-width="2.5"/>
        <path d="${starPath(32, 33, 16, 6.5, 5)}" fill="#e1bee7" stroke-width="2.5"/><circle cx="32" cy="33" r="3" fill="#6a1b9a" stroke-width="2"/>`,
    // 兇暴（怪物血量）：長刺的綠皮怪
    curseBrutal: `<path d="${starPath(32, 33, 27, 19, 9)}" fill="#558b2f"/><circle cx="32" cy="33" r="15" fill="#9ccc65"/>
        <path d="M22 27 L30 31 M42 27 L34 31" stroke-width="3.5"/><circle cx="26.5" cy="34" r="2.5" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="37.5" cy="34" r="2.5" fill="${ICON_OUTLINE}" stroke="none"/>
        <path d="M26 42 L38 42" stroke-width="3"/>`,
    // 蝠潮（蝙蝠群提早出現）：一大兩小三隻褐色蝙蝠撲下來，紅眼露牙（敵方的蝙蝠，跟吸血鬼的紫蝠分開）
    curseBats: `${[[32, 44, 1.2], [15, 22, 0.68], [49, 19, 0.6]].map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -6 C-6 -16 -20 -16 -25 -6 C-19 -9 -15 -5 -14 0 C-10 -4 -6 -2 -4 4 L0 10 L4 4 C6 -2 10 -4 14 0 C15 -5 19 -9 25 -6 C20 -16 6 -16 0 -6 Z" fill="#6d4c41" stroke-width="${(4.5 / s).toFixed(1)}"/><path d="M-5 -8 L-7 -14 L-2 -9 M5 -8 L7 -14 L2 -9" fill="#6d4c41" stroke-width="${(2.5 / s).toFixed(1)}"/><circle cx="-3" cy="-3" r="1.8" fill="#ff1744" stroke="none"/><circle cx="3" cy="-3" r="1.8" fill="#ff1744" stroke="none"/><path d="M-2 3 L-1 6 L0 3 L1 6 L2 3" fill="#fff" stroke-width="0.8"/></g>`).join('')}`,
    // 疾行（怪物移速）：紅色飛靴
    curseSwift: `<path d="M22 8 L40 8 L40 34 C40 38 44 40 50 42 C58 44 59 55 52 57 L22 57 C19 57 18 55 18 53 L18 12 C18 10 20 8 22 8 Z" fill="#c62828"/>
        <rect x="15" y="6" width="28" height="9" rx="3" fill="#ffd54f"/><path d="M18 49 L57 49" stroke-width="3"/>
        <path d="M18 22 C8 14 2 18 4 24 C0 27 2 33 8 33 C4 37 8 42 14 40 C12 44 16 47 18 44 Z" fill="#f1ead6"/>`,
    // 貧瘠（靈魂掉落）：裂開的灰色靈魂，旁邊往下的箭頭
    curseBarren: `<path d="M26 58 C14 58 9 47 14 38 C17 32 18 25 16 15 C24 20 28 26 28 32 C31 28 32 24 32 18 C40 26 42 37 38 46 C36 53 31 58 26 58 Z" fill="#90a4ae"/>
        <path d="M21 32 L26 39 L22 45 L27 51" stroke-width="2.5"/>
        <path d="M49 8 L49 36" stroke-width="10"/><path d="M49 8 L49 36" stroke="#e53935" stroke-width="5"/><path d="M39 34 L49 50 L59 34 Z" fill="#e53935"/>`,
    // 精英橫行（精英機率）：金圈裡站著兩隻長角的紫怪
    curseElite: `<ellipse cx="32" cy="52" rx="27" ry="8" stroke-width="9"/><ellipse cx="32" cy="52" rx="27" ry="8" stroke="#ffd54f" stroke-width="4"/>
        <path d="M12 28 L9 13 L18 23 Z M32 28 L34 13 L26 23 Z" fill="#ffca28" stroke-width="2.5"/><circle cx="22" cy="36" r="12" fill="#8e24aa"/>
        <path d="M33 23 L31 8 L40 18 Z M53 23 L55 8 L46 18 Z" fill="#ffca28" stroke-width="2.5"/><circle cx="43" cy="31" r="12" fill="#ab47bc"/>
        <circle cx="18" cy="36" r="2.2" fill="#ffd54f" stroke="none"/><circle cx="26" cy="36" r="2.2" fill="#ffd54f" stroke="none"/><circle cx="39" cy="31" r="2.2" fill="#ffd54f" stroke="none"/><circle cx="47" cy="31" r="2.2" fill="#ffd54f" stroke="none"/>`,
    // 暴君（首領血量）：尖刺王座
    curseTyrant: `<path d="M16 42 L16 14 L22 4 L27 12 L32 2 L37 12 L42 4 L48 14 L48 42 Z" fill="#7f0000"/>
        <path d="M21 18 L43 18 L43 38 L21 38 Z" fill="#c62828" stroke-width="3"/>
        <rect x="5" y="30" width="11" height="16" rx="2" fill="#7f0000"/><rect x="48" y="30" width="11" height="16" rx="2" fill="#7f0000"/>
        <path d="M14 48 L14 60 M50 48 L50 60" stroke-width="6"/><path d="M8 40 L56 40 L52 49 L12 49 Z" fill="#ffca28"/>`,
    // 脆弱（主角血量）：裂成兩半的心
    curseFrail: `<path d="M32 54 C12 41 5 28 12 17 C18 9 28 10 32 18 L28 28 L34 36 L29 44 Z" fill="#b23a3a" transform="translate(-3 0)"/>
        <path d="M32 18 C36 10 46 9 52 17 C59 28 52 41 32 54 L29 44 L34 36 L28 28 Z" fill="#b23a3a" transform="translate(3 0)"/>${shine(18, 22, 4, 3)}`,
    // 血債（怪物攻擊）：滴血的匕首
    curseBloodDebt: `<path d="M26 4 L38 4 L38 12 L26 12 Z" fill="#6d4c41"/><path d="M18 12 L46 12 L46 18 L18 18 Z" fill="#8d6e63"/>
        <path d="M26 18 L38 18 L38 44 L32 56 L26 44 Z" fill="#cfd8dc"/><path d="M26 34 L38 34 L38 44 L32 56 L26 44 Z" fill="#c62828"/>
        <path d="M44 42 C44 48 48 50 48 50 C48 50 52 48 52 42 C52 38 48 34 48 34 C48 34 44 38 44 42 Z" fill="#e53935" stroke-width="3"/>`,
    // ---- 結算、選單 ----
    // 挑戰無盡：無限符號
    endless: duoStroke('M32 32 C26 22 12 20 10 32 C8 44 26 42 32 32 C38 22 56 20 54 32 C52 44 38 42 32 32', '#ef5350', 7),
    // 結算（通關後收工）：方格終點旗
    settle: `<path d="M14 6 L14 60" stroke-width="7"/><path d="M14 6 L14 60" stroke="#8d6e63" stroke-width="3"/>
        <rect x="16" y="8" width="38" height="26" fill="#f1ead6"/>
        <path d="M16 8 h9.5 v6.5 h-9.5 Z M35 8 h9.5 v6.5 h-9.5 Z M25.5 14.5 h9.5 v6.5 h-9.5 Z M44.5 14.5 h9.5 v6.5 h-9.5 Z M16 21 h9.5 v6.5 h-9.5 Z M35 21 h9.5 v6.5 h-9.5 Z M25.5 27.5 h9.5 v6.5 h-9.5 Z M44.5 27.5 h9.5 v6.5 h-9.5 Z" fill="${ICON_OUTLINE}" stroke="none"/>
        <rect x="16" y="8" width="38" height="26" stroke-width="3"/>`,
    // 永久強化「全部退還」：結晶加一個往回的箭頭
    refund: `<path d="M40 12 L56 28 L40 58 L24 28 Z" fill="#b388ff"/><path d="M24 28 L56 28" stroke-width="2.5"/>` +
        duoStroke('M28 10 C16 10 8 18 8 30', '#8fd3ff', 5) + `<path d="M1 26 L8 40 L15 26 Z" fill="#8fd3ff"/>`,
    // ---- 永久強化（跟祝福長得像的那幾個各自一張）----
    // 全軍傷害：骨白色的拳頭
    might: `<rect x="16" y="22" width="34" height="26" rx="8" fill="#f1ead6"/><path d="M24 22 L24 32 M32 22 L32 32 M40 22 L40 32" stroke-width="3"/>
        <path d="M18 36 C8 36 8 24 18 24" fill="#f1ead6"/><rect x="22" y="48" width="22" height="12" fill="#7e57c2"/>
        <path d="M10 10 L16 16 M32 3 L32 12 M54 10 L48 16" stroke="#ffd54f" stroke-width="3.5"/>`,
    // 永久強化「補兵速度」（陣亡的兵補得更快）：骷髏從召喚陣裡冒出來，兩側往上的箭頭
    summonRefill: `<ellipse cx="32" cy="50" rx="27" ry="10" fill="#4527a0"/><ellipse cx="32" cy="50" rx="18" ry="6" fill="#b388ff" stroke-width="2.5"/>
        <path d="M32 13 C23 13 18 19 18 27 C18 32 20 35 23 37 L23 46 L41 46 L41 37 C44 35 46 32 46 27 C46 19 41 13 32 13 Z" fill="#f1ead6"/>
        <ellipse cx="26.5" cy="27" rx="4" ry="5" fill="#62dbe2" stroke="none"/><ellipse cx="37.5" cy="27" rx="4" ry="5" fill="#62dbe2" stroke="none"/>
        <path d="M32 32 L29.5 37 L34.5 37 Z" fill="${ICON_OUTLINE}" stroke="none"/><path d="M28 41 L28 46 M32 41 L32 46 M36 41 L36 46" stroke-width="2.5"/>
        ${duoStroke('M4 30 L9 24 L14 30 M4 40 L9 34 L14 40', '#ffd54f', 3)}${duoStroke('M50 30 L55 24 L60 30 M50 40 L55 34 L60 40', '#ffd54f', 3)}
        ${shine(25, 18, 4, 2.5)}`,
    // 屍爆（新星引爆陣亡留下的骸骨）：交叉骨頭上一顆裂開的骷髏，四周飛出骨片（不用星形爆光：那是新星 burst）
    corpseBlast: `${[[8, 14, -0.8], [56, 12, 0.8], [6, 34, -1.6], [58, 34, 1.6]].map(([x, y, a]) => `<path d="M${x} ${y} l${(Math.sin(a) * 8).toFixed(1)} ${(-Math.cos(a) * 8).toFixed(1)}" stroke-width="7"/><path d="M${x} ${y} l${(Math.sin(a) * 8).toFixed(1)} ${(-Math.cos(a) * 8).toFixed(1)}" stroke="#d1c4e9" stroke-width="3.5"/>`).join('')}
        <path d="M12 58 L52 44 M12 44 L52 58" stroke-width="9"/><path d="M12 58 L52 44 M12 44 L52 58" stroke="#efebe9" stroke-width="5"/>
        <path d="M32 8 C20 8 14 16 14 26 C14 32 17 36 21 38 L21 46 L43 46 L43 38 C47 36 50 32 50 26 C50 16 44 8 32 8 Z" fill="#efebe9"/>
        <ellipse cx="25" cy="27" rx="5" ry="6" fill="#7e57c2" stroke="none"/><ellipse cx="39" cy="27" rx="5" ry="6" fill="#7e57c2" stroke="none"/>
        <path d="M32 9 L29 17 L34 21 L31 27" stroke-width="2.5"/>${shine(22, 15, 4, 2.5)}`,
    // 永久強化「召喚物血量」：骨頭加一顆心
    boneMarrow: `<path d="M12 44 C6 40 10 32 16 36 L40 12 C36 6 44 2 48 8 C54 6 58 14 52 18 L28 42 C32 48 24 52 20 46 C16 52 8 48 12 44 Z" fill="#f1ead6"/>
        <path d="M45 61 C32 53 28 45 32 38 C36 33 42 34 45 39 C48 34 54 33 58 38 C62 45 58 53 45 61 Z" fill="#e5484d"/>`,
    // 倒下復活（倒下時復活一次）：金色生命十字
    revive: `<ellipse cx="32" cy="17" rx="10" ry="12" stroke-width="11"/><ellipse cx="32" cy="17" rx="10" ry="12" stroke="#ffd54f" stroke-width="5"/>
        <path d="M12 33 L52 33 M32 30 L32 60" stroke-width="12"/><path d="M12 33 L52 33 M32 30 L32 60" stroke="#ffd54f" stroke-width="6"/>`,
    // 金幣（局外的錢：結算拿到、拿去買永久強化）：一枚印著錢字號的金幣
    gold: `<circle cx="32" cy="32" r="24" fill="#ffca28"/><circle cx="32" cy="32" r="17" stroke="#e0a82e" stroke-width="3"/>
        <path d="M32 20 L32 44 M26 24 L36 24 C40 24 40 31 36 31 L28 31 C24 31 24 40 28 40 L38 40" stroke="#b8860b" stroke-width="3.5"/>${shine(22, 20, 4, 2.5)}`,
    close: duoStroke('M16 16 L48 48 M48 16 L16 48', '#f1ead6', 6),
    // ---- 祝福 ----
    boneThrow: `<path d="M8 56 C12 30 30 16 42 22" stroke="#f1ead6" stroke-width="2.5" stroke-dasharray="4 5"/>`
        + placeAt(30, 20, -35, flyingBoneL()) + duoStroke('M16 8 C20 4 26 4 30 6', '#f1ead6', 2.2) + duoStroke('M44 32 C40 36 34 36 30 34', '#f1ead6', 2.2)
        + foe(48, 48, 0.42) + `<path d="${starPath(44, 38, 8, 3.5, 5)}" fill="#ffe0b2" stroke-width="2"/>`,
    cleave: `<path d="M8 50 C14 22 34 8 58 10 C40 16 26 30 20 52 Z" fill="#e3eaee"/><path d="M14 46 C20 26 34 15 50 13" stroke="#9fb0ba" stroke-width="2"/>`,
    boneArmor: `<path d="M32 6 L54 14 L52 34 C50 46 42 54 32 58 C22 54 14 46 12 34 L10 14 Z" fill="#78909c"/>
        <path d="M22 22 L42 42 M42 22 L22 42" stroke-width="9"/><path d="M22 22 L42 42 M42 22 L22 42" stroke="#f1ead6" stroke-width="5"/>${shine(22, 14, 5, 2.5)}`,
    splitGaze: `<circle cx="32" cy="18" r="11" fill="#f1ead6"/><circle cx="17" cy="42" r="11" fill="#f1ead6"/><circle cx="47" cy="42" r="11" fill="#f1ead6"/>
        <circle cx="32" cy="19" r="5" fill="#26a69a" stroke-width="2.5"/><circle cx="17" cy="43" r="5" fill="#26a69a" stroke-width="2.5"/><circle cx="47" cy="43" r="5" fill="#26a69a" stroke-width="2.5"/>`,
    // 寄生眼：怪的肚子上睜開一隻金眼，朝旁邊的小怪射出一發金彈
    parasiteEye: foe(24, 38, 0.85) + `<path d="M12 40 C18 31 30 31 36 40 C30 49 18 49 12 40 Z" fill="#fff8e1" stroke-width="3"/>
        <circle cx="24" cy="40" r="6" fill="#ffd54f" stroke-width="2"/><ellipse cx="24" cy="40" rx="1.6" ry="4.4" fill="${ICON_OUTLINE}" stroke="none"/>${shine(21, 37, 1.6, 1.2)}`
        + duoStroke('M38 30 L50 18', '#ffd54f', 2.6) + `<circle cx="51" cy="17" r="4" fill="#ffd54f" stroke-width="2.2"/>` + foe(54, 12, 0.3),
    // 殘魂：地上留著一圈青色光環（虛線外緣），怨靈只剩半透明的虛影往上飄散
    lingerAura: `<ellipse cx="32" cy="48" rx="28" ry="11" fill="#4db6ac" fill-opacity="0.7" stroke-width="3"/>
        <ellipse cx="32" cy="48" rx="24" ry="8" stroke="#e0f2f1" stroke-width="2.4" stroke-dasharray="5 5"/>
        <path d="${GHOST_PATH}" fill="#b2dfdb" fill-opacity="0.8" stroke-dasharray="5 4" stroke-width="3" transform="translate(12 -4) scale(0.62)"/>
        <circle cx="28" cy="13" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="36" cy="13" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/>
        <circle cx="14" cy="30" r="3" fill="#b2ebf2" stroke-width="2"/><circle cx="50" cy="26" r="2.4" fill="#b2ebf2" stroke-width="2"/><circle cx="46" cy="38" r="2" fill="#b2ebf2" stroke-width="1.8"/>`,
    // 怨域：小怨靈外面兩圈光環，四個斜角的箭頭往外推（光環變大）
    wraithReach: `<circle cx="32" cy="32" r="20" stroke-width="9"/><circle cx="32" cy="32" r="20" stroke="#80cbc4" stroke-width="4.5"/>`
        + [45, 135, 225, 315].map(a => placeAt(32, 32, a, `<path d="M25 -8 L37 0 L25 8 Z" fill="#b2dfdb" stroke-width="3"/>`)).join('')
        + `<path d="${GHOST_PATH}" fill="#e1f5fe" transform="translate(17.6 17) scale(0.45)" stroke-width="6"/><circle cx="29.5" cy="29" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="34.5" cy="29" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/>`,
    // 寒冥光環：站在青色光環裡的怪，腳邊長出一簇冰晶往身上爬（下半身已經被冰晶蓋住），右上一片雪花
    frostAura: `<ellipse cx="32" cy="53" rx="29" ry="9" fill="#4db6ac" fill-opacity="0.7" stroke-width="3"/>`
        + foe(32, 27, 0.8)
        + iceCrystal(11, 59, 14, 33, -2.5) + iceCrystal(53, 59, 14, 27, 3) + iceCrystal(25, 62, 12, 21, 2) + iceCrystal(40, 62, 11, 16, -2)
        + duoStroke('M53 4 L53 20 M46 8 L60 16 M46 16 L60 8', '#e1f5fe', 2.4),
    // 亡者復甦：土堆裡伸出的骷髏手（吸血鬼的不死流派是棺材 coffin）
    raiseDead: duoStroke('M32 50 L32 30', '#f1ead6', 7) + `<path d="M23 31 C23 23 41 23 41 31 L39 35 L25 35 Z" fill="#f1ead6"/>` +
        duoStroke('M26 25 L23 11 M31 23 L30 7 M36 23 L38 8 M40 27 L47 16 M23 31 L15 25', '#f1ead6', 4) +
        `<path d="M4 60 C10 48 22 44 32 44 C42 44 54 48 60 60 Z" fill="#6d4c41"/><circle cx="18" cy="54" r="2" fill="#4e342e" stroke="none"/><circle cx="44" cy="52" r="2.5" fill="#4e342e" stroke="none"/>`,
    soulHarvest: `<path d="M14 58 L40 10" stroke-width="9"/><path d="M14 58 L40 10" stroke="#8d6e63" stroke-width="5"/>
        <path d="M38 12 C48 8 58 14 60 26 C54 20 46 18 36 20 Z" fill="#cfd8dc"/>
        <path d="M14 40 C8 40 6 34 9 30 C10 28 10 26 9 23 C14 25 16 28 16 31 C17 29 18 28 18 26 C22 30 22 36 20 38 C19 40 17 40 14 40 Z" fill="#62dbe2" stroke-width="3"/>`,
    magnet: duoStroke('M18 14 L18 34 C18 44 24 50 32 50 C40 50 46 44 46 34 L46 14', '#e5484d', 9) +
        `<rect x="10" y="8" width="16" height="11" fill="#cfd8dc" stroke-width="3.5"/><rect x="38" y="8" width="16" height="11" fill="#cfd8dc" stroke-width="3.5"/>`,
    lifesteal: `<path d="M32 6 C40 20 50 30 50 40 C50 50 42 57 32 57 C22 57 14 50 14 40 C14 30 24 20 32 6 Z" fill="#c62828"/>${shine(24, 38, 3, 6, 15)}
        <path d="M23 30 L27 43 L31 30 Z" fill="#f1ead6" stroke-width="2.5"/><path d="M33 30 L37 43 L41 30 Z" fill="#f1ead6" stroke-width="2.5"/>`,
    // 法師的靈魂彈：跟遊戲裡的彈同一個青色
    // 留魂：法師（紫袍尖帽）往右下走，走過的路上留著兩個半透明的青色魂影，各自射出一顆魂彈
    soulEcho: `<path d="M8 50 Q24 42 40 50" stroke="#b2ebf2" stroke-width="2.2" stroke-dasharray="2 5" fill="none"/>`
        + echoMage(14, 38, 0.62, '#7ff0f0', 0.55) + echoMage(30, 34, 0.75, '#7ff0f0', 0.7) + echoMage(48, 40, 0.95, '#7e57c2', 1)
        + `<circle cx="26" cy="10" r="4" fill="#7ff0f0" stroke-width="2.2"/><circle cx="42" cy="8" r="4.5" fill="#7ff0f0" stroke-width="2.2"/>`
        + duoStroke('M18 22 L24 13', '#b2ebf2', 1.8) + duoStroke('M35 18 L40 11', '#b2ebf2', 1.8),
    // 疾骨：一根骨頭往前衝，後面拖著速度線
    swiftBones: duoStroke('M4 22 L18 22 M2 34 L14 34 M6 46 L18 46', '#8fd3ff', 3)
        + `<g transform="rotate(-20 38 34)"><path d="M22 30 C18 26 20 20 25 22 C26 18 32 18 32 23 L46 23 C46 18 52 18 53 22 C58 20 60 26 56 30 C60 34 58 40 53 38 C52 42 46 42 46 37 L32 37 C32 42 26 42 25 38 C20 40 18 34 22 30 Z" fill="#f1ead6"/>
            <path d="M33 27 L45 27" stroke="#d7ccc8" stroke-width="2"/></g>${shine(30, 26, 3, 1.6, -20)}`,
    // 灼視：眼魔的眼睛射出一道金光，打中的小怪身上竄起金色火苗
    eyeBurn: `<path d="M4 18 C10 9 28 9 34 18 C28 27 10 27 4 18 Z" fill="#f1ead6"/><circle cx="19" cy="18" r="6" fill="#26a69a"/><circle cx="19" cy="18" r="2.4" fill="${ICON_OUTLINE}" stroke="none"/>`
        + duoStroke('M30 26 L38 34', '#ffd54f', 3) + foe(44, 46, 0.55) + burnFlameAt(36, 44, 0.85) + burnFlameAt(52, 40, 1) + burnFlameAt(45, 32, 0.7),
    // ---- 傳說祝福 ----
    // 怨靈附身：一隻青色怨靈從背後抱住一隻小怪，那隻怪的眼睛也變成青色
    possession: `<g transform="translate(-6 14) scale(0.9)"><path d="${GHOST_PATH}" fill="#78909c"/><ellipse cx="26" cy="27" rx="4" ry="4.5" fill="#80cbc4" stroke="none"/><ellipse cx="38" cy="27" rx="4" ry="4.5" fill="#80cbc4" stroke="none"/>
            <path d="M24 38 L28 41 L32 38 L36 41 L40 38" stroke-width="2.5"/></g>
        <g transform="translate(18 -2) scale(0.8)" opacity="0.9"><path d="${GHOST_PATH}" fill="#80cbc4"/><ellipse cx="26" cy="27" rx="3" ry="4" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="38" cy="27" rx="3" ry="4" fill="${ICON_OUTLINE}" stroke="none"/></g>`
        + duoStroke('M36 30 C30 34 24 34 20 38', '#80cbc4', 3.5) + duoStroke('M52 32 C50 40 44 44 38 46', '#80cbc4', 3.5)
        + `${[[10, 12], [56, 54]].map(([x, y]) => `<path d="${starPath(x, y, 5, 2, 4)}" fill="#e0f2f1" stroke-width="1.6"/>`).join('')}`,
    boneBurst: `<path d="${starPath(32, 34, 28, 14, 9)}" fill="#ffb74d"/><path d="${starPath(32, 34, 18, 10, 9)}" fill="#ffe0b2" stroke="none"/>
        <path d="M32 18 C23 18 18 24 18 31 C18 36 21 39 24 40 L24 46 L40 46 L40 40 C43 39 46 36 46 31 C46 24 41 18 32 18 Z" fill="#f1ead6"/>
        <ellipse cx="27" cy="31" rx="3.5" ry="4" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="37" cy="31" rx="3.5" ry="4" fill="${ICON_OUTLINE}" stroke="none"/>`,
    giantBones: `<path d="M26 8 C14 8 7 17 7 28 C7 35 11 40 16 42 L16 52 L36 52 L36 42 C41 40 45 35 45 28 C45 17 38 8 26 8 Z" fill="#f1ead6"/>
        <ellipse cx="18" cy="28" rx="5.5" ry="6.5" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="34" cy="28" rx="5.5" ry="6.5" fill="${ICON_OUTLINE}" stroke="none"/>
        <path d="M21 52 L21 46 M26 52 L26 46 M31 52 L31 46" stroke-width="3"/>
        <path d="M50 34 C44 34 41 38 41 43 C41 46 43 48 45 49 L45 54 L55 54 L55 49 C57 48 59 46 59 43 C59 38 56 34 50 34 Z" fill="#d7ccc8"/>
        <circle cx="47" cy="43" r="2.2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="53" cy="43" r="2.2" fill="${ICON_OUTLINE}" stroke="none"/>${shine(18, 15, 4, 2.5)}`,
    // 跳彈魔眼：眼魔的金色眼彈在牆上彈了兩次，每次彈開都迸出火花
    ricochet: duoStroke('M4 54 L22 20 L38 46 L48 26', '#ffe082', 3) + `${[[22, 20], [38, 46]].map(([x, y]) => `<path d="${starPath(x, y, 7, 2.6, 6)}" fill="#fff8e1" stroke-width="1.8"/>`).join('')}`
        + `<circle cx="52" cy="18" r="10" fill="#ffc400"/><ellipse cx="52" cy="18" rx="4.5" ry="6.5" fill="#fff8e1" stroke-width="1.8"/><ellipse cx="52" cy="18" rx="1.6" ry="4.6" fill="${ICON_OUTLINE}" stroke="none"/>${shine(48, 13, 2.5, 1.5)}`,
    // 傳說「魂震」（撿經驗累積到一定量就炸一圈）：中間一顆經驗結晶，六團靈魂火朝外噴出，外圈幾段震波
    soulShock: `${[0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 - Math.PI / 2, x = 32 + Math.cos(a) * 19, y = 32 + Math.sin(a) * 19, d = a * 180 / Math.PI + 90; return `<path d="M0 -11 C6 -3 6 4 0 8 C-6 4 -6 -3 0 -11 Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${d.toFixed(0)})" fill="#62dbe2" stroke-width="3"/><circle cx="${(x + Math.cos(a) * 1.5).toFixed(1)}" cy="${(y + Math.sin(a) * 1.5).toFixed(1)}" r="2.2" fill="#d6fbfb" stroke="none"/>`; }).join('')}
        ${[0, 1, 2, 3, 4, 5].map(i => { const a0 = i * Math.PI / 3 - Math.PI / 2 + 0.35, a1 = a0 + 0.35, r = 29; return `<path d="M${(32 + Math.cos(a0) * r).toFixed(1)} ${(32 + Math.sin(a0) * r).toFixed(1)} A${r} ${r} 0 0 1 ${(32 + Math.cos(a1) * r).toFixed(1)} ${(32 + Math.sin(a1) * r).toFixed(1)}" stroke="#80deea" stroke-width="3"/>`; }).join('')}
        <path d="M32 21 L40 32 L32 43 L24 32 Z" fill="#b2ebf2"/><path d="M32 21 L32 43 M24 32 L40 32" stroke-width="2"/>${shine(29, 27, 2.5, 1.5)}`,
    soulVolley: duoStroke('M8 22 L26 22', '#7ff0f0', 4) + duoStroke('M8 34 L32 34', '#7ff0f0', 4) + duoStroke('M8 46 L26 46', '#7ff0f0', 4) +
        `<circle cx="32" cy="22" r="7" fill="#7ff0f0"/><circle cx="40" cy="34" r="8" fill="#7ff0f0"/><circle cx="32" cy="46" r="7" fill="#7ff0f0"/>
        <circle cx="40" cy="34" r="3.5" fill="#e8ffff" stroke="none"/>${shine(30, 20, 2, 1.5)}${shine(38, 31, 2.5, 1.5)}${shine(30, 44, 2, 1.5)}`,
    // 索魂：怨靈放出三縷拖著尾巴的魂，彎彎地飛向右邊的小怪
    soulSeek: `<g transform="translate(-8 12) scale(0.62)"><path d="${GHOST_PATH}" fill="#80cbc4" stroke-width="6"/><ellipse cx="26" cy="27" rx="3" ry="4" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="38" cy="27" rx="3" ry="4" fill="${ICON_OUTLINE}" stroke="none"/></g>`
        + [[34, 14, -20], [42, 30, 0], [34, 48, 22]].map(([x, y, a]) => placeAt(x, y, a, `<path d="M-14 0 C-8 -3 -2 -6 3 -5 A5 5 0 0 1 3 5 C-2 6 -8 3 -14 0 Z" fill="#b2ebf2" stroke-width="2.4"/><circle cx="3" cy="-1.8" r="1.1" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="3" cy="1.8" r="1.1" fill="${ICON_OUTLINE}" stroke="none"/>`)).join('')
        + foe(56, 32, 0.32),
    banish: `<circle cx="32" cy="32" r="22" fill="#3a3046" stroke-width="11"/><circle cx="32" cy="32" r="22" stroke="#e5484d" stroke-width="6"/>` +
        duoStroke('M17 47 L47 17', '#e5484d', 6),
    extraChoice: `<rect x="8" y="16" width="22" height="32" rx="3" fill="#b0bec5" transform="rotate(-15 19 32)"/>
        <rect x="34" y="16" width="22" height="32" rx="3" fill="#f1ead6" transform="rotate(15 45 32)"/>
        <rect x="21" y="12" width="22" height="32" rx="3" fill="#e9c46a"/>${shine(27, 18, 2.5, 1.5)}` +
        duoStroke('M32 49 L32 61 M26 55 L38 55', '#81c784', 3),
    // 首領獎勵多一張：一張金色的傳說卡，卡面是長角的首領頭骨，右下角一個加號
    bossChoice: `<rect x="10" y="5" width="34" height="46" rx="4" fill="#ffd54f"/><rect x="16.5" y="11.5" width="21" height="33" rx="2" fill="#6a1b9a" stroke-width="2"/>
        <path d="M20 24 C14 21 14 14 18 11 C19 17 22 19 25 20 Z" fill="#d7ccc8" stroke-width="2.5"/><path d="M34 24 C40 21 40 14 36 11 C35 17 32 19 29 20 Z" fill="#d7ccc8" stroke-width="2.5"/>
        <path d="M19 29 C19 22 22 19 27 19 C32 19 35 22 35 29 C35 33 33 34 32 35 L32 40 L22 40 L22 35 C21 34 19 33 19 29 Z" fill="#f1ead6" stroke-width="2.5"/>
        <circle cx="23.5" cy="29" r="2.4" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="30.5" cy="29" r="2.4" fill="${ICON_OUTLINE}" stroke="none"/><path d="M27 33 L27 36" stroke-width="2"/>${shine(15, 9, 3, 1.5)}` +
        duoStroke('M50 42 L50 60 M41 51 L59 51', '#81c784', 4),
};

// ---- 雙流派傳說：每張都把兩個流派的東西畫在一起 ----
const FLAME_PATH = 'M32 58 C17 58 11 46 15 35 C18 27 24 24 25 14 C34 20 37 26 37 32 C41 28 42 23 41 17 C51 26 54 38 50 47 C47 54 40 58 32 58 Z';
const FLAME_CORE = 'M32 53 C25 53 22 47 25 41 C27 37 31 35 32 30 C37 35 40 40 39 46 C38 50 36 53 32 53 Z';
const SKULL_SHAPE = 'M32 7 C18 7 10 17 10 29 C10 37 14 42 20 45 L20 55 L44 55 L44 45 C50 42 54 37 54 29 C54 17 46 7 32 7 Z';
const WOLF_HEAD = 'M-12 8 L-12 -6 L-8 -14 L-4 -6 L4 -6 L8 -14 L12 -6 L12 8 C8 14 -8 14 -12 8 Z';
const BAT_SHAPE = 'M0 -4 C-8 -14 -22 -12 -24 -2 C-18 -6 -14 -2 -12 2 C-8 -2 -4 0 0 6 C4 0 8 -2 12 2 C14 -2 18 -6 24 -2 C22 -12 8 -14 0 -4 Z';
// 一個小法師的剪影（尖帽＋寬袍＋白臉黑眼）：腳在 (x, y)，s 是大小，op 是不透明度（魂影用淡的、虛線描邊）
function echoMage(x, y, s, color, op) {
    const ghost = op < 1, dash = ghost ? ' stroke-dasharray="4 3"' : '';
    return `<g transform="translate(${x} ${y}) scale(${s})" fill-opacity="${op}">
        <path d="M-11 0 L-6 -16 L6 -16 L11 0 Z" fill="${color}" stroke-width="3"${dash}/>
        <circle cx="0" cy="-19" r="6" fill="#eceff1" stroke-width="3"${dash}/>
        <path d="M-10 -22 L0 -40 L10 -22 Z" fill="${color}" stroke-width="3"${dash}/>
        <circle cx="-2.3" cy="-19" r="1.4" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="2.3" cy="-19" r="1.4" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
// 一簇小火苗（灼視、火矢；外焰用各自的顏色），(x, y) 是火苗底部；這張表載入時就要用，所以不用 flameAt（它的路徑常數宣告在表後面）
function burnFlameAt(x, y, s, fill = '#ffb300') {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -13 C6 -7 7 -2 5 2 C3 5 -3 5 -5 2 C-7 -2 -6 -7 0 -13 Z" fill="${fill}" stroke-width="${(2.2 / s).toFixed(1)}"/>`
        + `<path d="M0 -6 C2.5 -3 2.5 0 1.5 2 C0.5 3 -0.5 3 -1.5 2 C-2.5 0 -2 -3 0 -6 Z" fill="#fff3c4" stroke="none"/></g>`;
}
// 一根骨頭（擲骨），以中心為原點橫放：兩端各兩顆骨節、中間骨幹，下緣一道陰影
function flyingBoneL() {
    const knobs = [[-13, -4], [-13, 4], [13, -4], [13, 4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5"/>`).join('');
    return `<g fill="${ICON_OUTLINE}" stroke-width="5">${knobs}<rect x="-13" y="-3.5" width="26" height="7"/></g>`
        + `<g fill="#f1ead6" stroke="none">${knobs}<rect x="-13" y="-3.5" width="26" height="7"/></g>`
        + `<path d="M-10 1.5 L10 1.5" stroke="#c9b78f" stroke-width="2.4"/>${shine(-13, -6, 2.4, 1.4)}`;
}
function skullAt(x, y, s, eye = ICON_OUTLINE) {
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(-32 -31)"><path d="${SKULL_SHAPE}" fill="#f1ead6" stroke-width="${(4 / s).toFixed(1)}"/>`
        + `<ellipse cx="23" cy="30" rx="6" ry="7" fill="${eye}" stroke="none"/><ellipse cx="41" cy="30" rx="6" ry="7" fill="${eye}" stroke="none"/><path d="M32 37 L28.5 44 L35.5 44 Z" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
function flameAt(x, y, s, fill, core) {
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(-32 -36)"><path d="${FLAME_PATH}" fill="${fill}" stroke-width="${(4 / s).toFixed(1)}"/><path d="${FLAME_CORE}" fill="${core}" stroke="none"/></g>`;
}
function wolfHeadAt(x, y, s, fill = '#90a4ae', eye = '#ffd54f') {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${WOLF_HEAD}" fill="${fill}" stroke-width="${(2.6 / s * s).toFixed(1)}"/><path d="M-9 -9 L-8 -12 L-6 -7 Z M9 -9 L8 -12 L6 -7 Z" fill="#cfd8dc" stroke="none"/>`
        + `<circle cx="-5" cy="0" r="2" fill="${eye}" stroke="none"/><circle cx="5" cy="0" r="2" fill="${eye}" stroke="none"/><path d="M-2 7 L0 9 L2 7" stroke-width="1.6"/></g>`;
}
// 兜帽影子（刺客本人）
export function shadeAt(x, y, s, fill, lean = 0) {
    return `<g transform="translate(${x} ${y}) skewX(${-lean}) scale(${s})"><path d="M-12 22 L-12 0 C-12 -6 -8 -10 0 -24 C8 -10 12 -6 12 0 L12 22 Z" fill="${fill}" stroke-width="${(2.5 / s).toFixed(1)}"/>`
        + `<ellipse cx="0" cy="-8" rx="6" ry="5" fill="#1b1424" stroke="none"/><path d="M-4 -9 L-1.5 -7.5 M4 -9 L1.5 -7.5" stroke="#ffd740" stroke-width="2"/></g>`;
}
function ghostAt(x, y, s, fill) {
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(-32 -30)"><path d="${GHOST_PATH}" fill="${fill}" stroke-width="${(4 / s).toFixed(1)}"/><circle cx="26" cy="27" r="3.5" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="38" cy="27" r="3.5" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
Object.assign(ICON_BODIES, {
    // 挑釁（骷髏）：左邊骷髏張嘴大吼，吼聲一圈圈傳到右邊那隻小怪，小怪頭上冒出驚嘆號、轉頭瞪回來
    boneTaunt: skullAt(19, 36, 0.58)
        + duoStroke('M35 28 C39 32 39 40 35 44', '#f1ead6', 3.5) + duoStroke('M41 22 C47 29 47 43 41 50', '#f1ead6', 3.5)
        + foe(53, 44, 0.36)
        + `<path d="M52 8 L51 21" stroke-width="6"/><path d="M52 8 L51 21" stroke="#ffd54f" stroke-width="3"/><circle cx="50.8" cy="26.5" r="2.4" fill="#ffd54f" stroke-width="1.8"/>`
        + `<path d="M48 36 L51 38 M58 36 L55 38" stroke-width="1.8"/>`
        + `<path d="M14 52 L24 52" stroke-width="2.5"/>` + shine(11, 22, 3.5, 2),
    // 邪淚（眼魔）：上面一隻眼魔的眼睛流下一顆黃綠的腐蝕淚，下面那隻小怪站在冒泡的淚灘裡
    eyeTears: `<path d="M8 14 C17 3 47 3 56 14 C47 25 17 25 8 14 Z" fill="#f1ead6"/><circle cx="32" cy="14" r="7" fill="#26a69a"/><circle cx="32" cy="15.5" r="2.8" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<path d="M44 21 C47 26 50 30 50 34 C50 38 47 40 44 40 C41 40 38 38 38 34 C38 30 41 26 44 21 Z" fill="#d4e157"/>`
        + `<path d="M5 55 C4 50 11 49 15 48 C19 46 25 48 31 47 C38 46 42 48 48 47 C54 47 60 50 59 55 C61 59 54 62 47 62 C42 63 37 61 31 62 C24 63 17 62 11 61 C6 60 4 58 5 55 Z" fill="#cddc39"/>`
        + `<path d="M12 57 C20 59 30 58.5 38 59 C44 59 50 58 54 56 C53 60 45 61 38 60.5 C29 61 19 61 12 57 Z" fill="#afb42b" stroke="none"/>`
        + `<path d="M11 52 C17 50 25 49.5 31 49.5" stroke="#f9fbe7" stroke-width="2" fill="none"/>`
        + `<path d="M40 49 L37 45 M44 48.5 L44 44 M48 49 L51 45.5" stroke="#d4e157" stroke-width="2"/>`
        + foe(24, 46, 0.5)
        + `<circle cx="44" cy="55" r="2.5" fill="none" stroke="#f9fbe7" stroke-width="1.5"/><circle cx="51" cy="57" r="1.6" fill="none" stroke="#f9fbe7" stroke-width="1.2"/><circle cx="15" cy="58" r="1.8" fill="none" stroke="#f9fbe7" stroke-width="1.2"/>`
        + shine(24, 10, 3, 1.4) + shine(41.5, 31, 1.6, 3, 20),
    // 破土（骷髏）：地面裂開，骷髏頭和一隻骨手從土裡衝出來，土塊往上噴，頭頂的小怪被震飛（亡者復甦是土堆裡只伸出一隻手）
    boneRise: `<path d="M2 60 C8 50 20 46 32 46 C44 46 56 50 62 60 Z" fill="#6d4c41"/>`
        + duoStroke('M32 50 L22 58 M32 50 L44 59 M32 50 L12 53 M32 50 L53 52', '#f1ead6', 1.8)
        + duoStroke('M46 46 L50 30', '#f1ead6', 5) + duoStroke('M50 30 L47 22 M50 30 L52 21 M50 30 L56 24', '#f1ead6', 3)
        + skullAt(30, 34, 0.56)
        + `<circle cx="12" cy="38" r="3.4" fill="#8d6e63" stroke-width="2"/><circle cx="18" cy="26" r="2.6" fill="#8d6e63" stroke-width="2"/><circle cx="58" cy="40" r="2.8" fill="#8d6e63" stroke-width="2"/>`
        + flungFoe(18, 11, 0.34, -0.5, -0.85) + `<path d="${starPath(26, 20, 6, 2.6, 5)}" fill="#ffe0b2" stroke-width="1.8"/>`,
    // 觸手（眼魔）：一顆眼魔的眼珠底下伸出一條青綠的觸手，彎過去抽中右上那隻小怪（內側一排淺色吸盤，抽中的地方迸出星光）
    eyeTentacle: `<path d="M10 54 C0 34 18 12 38 14 C48 14 54 10 56 4 C63 18 54 30 40 31 C31 32 27 42 30 54 Z" fill="#00796b"/>`
        + `<path d="M13 46 C9 32 22 19 38 18" stroke="#4db6ac" stroke-width="3"/>`
        + [[24, 42], [26, 35], [31, 30.5], [38, 28], [45, 26.5]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${(2.8 - i * 0.3).toFixed(2)}" fill="#e0f2f1" stroke-width="1.3"/>`).join('')
        + `<circle cx="20" cy="50" r="11" fill="#f1ead6"/><circle cx="20" cy="50" r="5.5" fill="#26a69a" stroke-width="2.4"/><circle cx="20" cy="51" r="2.2" fill="${ICON_OUTLINE}" stroke="none"/>${shine(16, 45, 2.2, 1.4)}`
        + foe(52, 12, 0.3) + `<path d="${starPath(56, 17, 7, 3, 6)}" fill="#e0f2f1" stroke-width="1.8"/>`,
    // 冥火（怨靈）：青色光環上，一隻倒下的小怪身上竄起一團青色的冥火，旁邊飄著魂火的火星（寒冥光環是結冰、殘魂是虛線光環）
    wraithPyre: `<ellipse cx="32" cy="52" rx="29" ry="9" fill="#4db6ac" fill-opacity="0.7" stroke-width="3"/>`
        + `<g transform="rotate(-70 24 50)">${foe(24, 50, 0.5, '#9575cd')}</g>`
        + flameAt(36, 32, 0.78, '#26a69a', '#e0f7fa')
        + `<path d="M30 40 C32 30 38 26 37 18 C42 24 42 34 38 40 Z" fill="#80cbc4" stroke="none"/>`
        + `<circle cx="12" cy="24" r="2.6" fill="#b2ebf2" stroke-width="1.6"/><circle cx="54" cy="18" r="2.2" fill="#b2ebf2" stroke-width="1.6"/><circle cx="56" cy="34" r="1.8" fill="#b2ebf2" stroke-width="1.4"/>`,
    // 墓手（死靈術）：土堆裡伸出一隻骷髏手，握住上面那隻小怪的身體不放（手腕一圈魂火青）；亡者復甦是空手往上伸
    graveHands: foe(32, 19, 0.74)
        + `<path d="M6 62 C12 52 22 50 32 50 C42 50 52 52 58 62 Z" fill="#5d4037"/>`
        + duoStroke('M32 56 L32 43', '#f1ead6', 7)
        + `<ellipse cx="32" cy="49" rx="7" ry="2.6" stroke="#7ff0f0" stroke-width="2.4"/>`
        + `<path d="M23 41 C23 35 41 35 41 41 L39 45 L25 45 Z" fill="#f1ead6" stroke-width="3"/>`
        + duoStroke('M24 38 C18 35 16 28 21 24 M29 36 C27 31 27 27 29 23 M35 36 C37 31 37 27 35 23 M40 38 C46 35 48 28 43 24', '#f1ead6', 3.6)
        + `<path d="M20 57 L24 55 M40 56 L44 58" stroke="#3e2723" stroke-width="2"/>${shine(27, 38, 2, 1.2)}`,
    // 骨槍（骷髏）：左下的骷髏頭往右上刺出一根長長的骨槍（一節一節的骨節、削尖的槍頭），一路刺穿排成一列的兩隻小怪
    //（跟擲骨「拋一根短骨頭砸過去」分開）
    boneLance: foe(30, 32, 0.4) + foe(46, 17, 0.4)
        + placeAt(14, 48, -42, `<path d="M4 -4.5 L13 -4.5 Q16 -7.5 19 -4.5 L29 -4.5 Q32 -7.5 35 -4.5 L45 -4.5 Q48 -7.5 51 -4.5 L56 -4.5 L66 0 L56 4.5 L51 4.5 Q48 7.5 45 4.5 L35 4.5 Q32 7.5 29 4.5 L19 4.5 Q16 7.5 13 4.5 L4 4.5 Q0 0 4 -4.5 Z" fill="#f1ead6" stroke-width="2.4"/>`
            + `<path d="M16 -3 L16 3 M32 -3 L32 3 M48 -3 L48 3" stroke="#c9b78f" stroke-width="1.6"/><path d="M6 -1.8 L60 -0.6" stroke="#fffdf5" stroke-width="1.4"/>`)
        + [[30, 32], [46, 17]].map(([x, y]) => `<path d="${starPath(x + 6, y + 5, 6, 2.4, 5)}" fill="#ffe0b2" stroke-width="1.6"/>`).join('')
        + skullAt(12, 50, 0.36),
    // 擲顱（骷髏）：一顆張嘴的骷髏頭沿虛線在三隻小怪之間彈跳，咬中的地方迸星光
    skullToss: `<path d="M10 50 Q20 24 30 40 Q38 14 50 30" stroke="#f1ead6" stroke-width="2.4" stroke-dasharray="4 4"/>`
        + foe(10, 54, 0.32) + foe(30, 46, 0.32) + `<path d="${starPath(30, 38, 6, 2.4, 5)}" fill="#ffe0b2" stroke-width="1.6"/>`
        + foe(52, 52, 0.32)
        + placeAt(46, 22, 20, skullAt(0, 0, 0.5) + `<path d="M-9 8 L9 8 L8 16 L-8 16 Z" fill="#f1ead6" stroke-width="2.4"/><path d="M-4 8 L-4 13 M0 8 L0 13 M4 8 L4 13" stroke-width="1.6"/>`),
    // 骨錘（骷髏）：左下一顆骷髏頭掄起一根大腿骨（握把兩顆小骨節、錘頭三顆大骨節），把一隻小怪往右上打飛（速度線），飛出去撞上另一隻
    skelSmash: `<path d="M4 38 A26 26 0 0 1 26 14" stroke="#fffdf5" stroke-width="4" stroke-opacity="0.7" stroke-dasharray="3 3"/>`
        + `<g transform="translate(2 0) rotate(-45 16 44)"><path d="M16 41 Q30 39.5 40 39.3 L40 48.7 Q30 48.5 16 47 Z" fill="#f1ead6" stroke-width="2.4"/>`
        + [[15, 41.4, 3.2], [15, 46.6, 3.2], [43, 38.6, 5], [43, 49.4, 5], [46.5, 44, 4.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f1ead6" stroke-width="2.4"/>`).join('')
        + `<path d="M19 46 Q30 47 39 47" stroke="#c9b78f" stroke-width="1.6"/></g>`
        + skullAt(10, 54, 0.28)
        + foe(50, 22, 0.3) + duoStroke('M38 30 L32 34 M42 34 L36 38', '#fffdf5', 2)
        + foe(60, 6, 0.22) + `<path d="${starPath(55, 12, 5, 2, 5)}" fill="#fff8e1" stroke-width="1.4"/>`,
    // 衝鋒（骷髏）：骷髏頭帶著三道速度線往右衝，撞上的小怪往旁邊飛開
    skelCharge: duoStroke('M4 22 L24 22 M2 32 L22 32 M6 42 L24 42', '#f1ead6', 3)
        + `<path d="M24 20 L40 20 L40 46 L24 46 Q20 33 24 20 Z" fill="#c9b78f" stroke-width="3"/>` + skullAt(36, 30, 0.5)
        + foe(54, 18, 0.34) + foe(56, 48, 0.34) + `<path d="${starPath(50, 30, 6, 2.4, 5)}" fill="#ffe0b2" stroke-width="1.6"/>`,
    // 連斬（骷髏）：骷髏頭四周交錯劃過三道骨白的新月形刀光
    skelFlurry: [[-30, 0], [40, 6], [150, -4]].map(([d, o]) => `<g transform="rotate(${d} 32 34)"><path d="M6 ${40 + o} C14 14 40 6 60 ${16 + o} C40 14 20 22 12 ${44 + o} Z" fill="#f1ead6" stroke-width="2.6"/><path d="M12 ${36 + o} C20 18 38 11 52 ${14 + o}" stroke="#fffdf5" stroke-width="1.4"/></g>`).join('')
        + skullAt(32, 36, 0.42),
    // 骨片（骷髏）：被打中的骷髏頭（身後一團受擊的星光）往外迸出四片尖骨片
    boneShrapnel: `<path d="${starPath(32, 34, 26, 12, 8)}" fill="#ffe0b2" stroke-width="2.2"/>` + skullAt(32, 36, 0.48)
        + [[-140, 12, 14], [-40, 52, 14], [170, 8, 40], [10, 56, 42]].map(([d, x, y]) => placeAt(x, y, d, `<path d="M-8 -2.6 L5 -2 L10 0 L5 2 L-8 2.6 Z" fill="#f1ead6" stroke-width="2.2"/><circle cx="-8" cy="-2.4" r="2.4" fill="#f1ead6" stroke-width="1.8"/><circle cx="-8" cy="2.4" r="2.4" fill="#f1ead6" stroke-width="1.8"/>`)).join(''),
    // 墓碑（骷髏）：一塊刻十字的灰石碑從土裡冒出來，旁邊被頂開的小怪
    graveStone: `<ellipse cx="26" cy="56" rx="20" ry="5" fill="#6d4c41"/>`
        + `<path d="M12 56 L12 22 Q12 8 26 8 Q40 8 40 22 L40 56 Z" fill="#90a4ae" stroke-width="3"/><path d="M40 56 L40 22 Q40 12 34 9 Q36 22 35 56 Z" fill="#607d8b" stroke="none"/>`
        + `<path d="M26 16 L26 38 M19 24 L33 24" stroke="#37474f" stroke-width="3.5"/>` + shine(18, 15, 3.4, 1.6, -30)
        + foe(54, 32, 0.34) + duoStroke('M42 40 L48 36', '#f1ead6', 2.2),
    // 怨吼（骷髏）：張大嘴的骷髏頭吼出兩圈往外擴的聲波，四角的小怪被往外推（挑釁是單邊的聲紋加驚嘆號，這張是一整圈往外推）
    skelHowl: [[27, 0.35], [20, 0.6]].map(([r, o]) => `<circle cx="32" cy="34" r="${r}" fill="none" stroke="#f1ead6" stroke-width="3" opacity="${o}"/>`).join('')
        + placeAt(32, 30, 0, skullAt(0, 0, 0.42) + `<path d="M-7 7 L7 7 L6 18 L-6 18 Z" fill="#f1ead6" stroke-width="2.4"/><ellipse cx="0" cy="11" rx="4" ry="4" fill="${ICON_OUTLINE}" stroke="none"/>`)
        + [[8, 10, -135], [56, 10, -45], [8, 58, 135], [56, 58, 45]].map(([x, y, d]) => foe(x, y, 0.26) + placeAt(x, y, d, `<path d="M-16 0 L-10 0" stroke="#f1ead6" stroke-width="2.2"/>`)).join(''),
    // 骨鏈（稀有，骷髏）：兩顆骷髏頭之間垂著一條脊椎骨鏈，鏈子中間絞住一隻小怪
    boneLink: foe(32, 30, 0.4)
        + [0, 1, 2, 3, 4, 5, 6].map(i => { const x = 14 + i * 6, y = 44 + Math.sin(i / 6 * Math.PI) * 8; return `<rect x="${x - 3}" y="${y - 3}" width="6" height="6" rx="1.5" fill="#f1ead6" stroke-width="2"/>`; }).join('')
        + skullAt(10, 40, 0.38) + skullAt(54, 40, 0.38) + `<path d="${starPath(32, 46, 6, 2.4, 5)}" fill="#ffe0b2" stroke-width="1.6"/>`,
    // 骨棘（稀有，骷髏）：骷髏頭四周長出一圈往外斜插的尖骨刺
    boneThorns: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => { const a = i * Math.PI / 5; return placeAt(32 + Math.cos(a) * 14, 32 + Math.sin(a) * 14, a * 180 / Math.PI, `<path d="M0 -4.5 L16 0 L0 4.5 Z" fill="${i % 2 ? '#f1ead6' : '#c9b78f'}" stroke-width="2.4"/>`); }).join('')
        + skullAt(32, 32, 0.5) + shine(24, 22, 2.6, 1.2),
    // 掃視（眼魔）：左下一顆眼魔的眼珠射出一道金黃的視線往右上，身後兩道越來越淡的殘影（視線在轉），掃到的小怪身上迸出星光
    eyeSweep: [[-30, 0.25], [-15, 0.5]].map(([r, o]) => `<g transform="rotate(${r} 18 46)" opacity="${o}"><path d="M18 41 L62 16 L64 22 L18 51 Z" fill="#ffc400" stroke-width="2"/></g>`).join('')
        + foe(54, 20, 0.42)
        + `<path d="M18 40 L61 15 L64 22 L18 52 Z" fill="#ffc400" stroke-width="2.4"/><path d="M22 45 L61 19" stroke="#fff8e1" stroke-width="2.2"/>`
        + `<path d="${starPath(57, 19, 8, 3.2, 6)}" fill="#fff8e1" stroke-width="1.6"/>`
        + `<circle cx="16" cy="46" r="13" fill="#f1ead6"/><circle cx="19" cy="44" r="6.5" fill="#26a69a" stroke-width="2.4"/><circle cx="20" cy="44" r="2.6" fill="${ICON_OUTLINE}" stroke="none"/>${shine(11, 41, 2.4, 1.5)}`,
    // 僵視（眼魔）：左上一顆眼魔的眼珠盯著右下的小怪，小怪頭上轉著一圈金色的催眠漩渦，腳下拖著慢下來的殘影
    eyeSlow: eyeballAt(16, 16, 11) + `<path d="M24 22 L36 30" stroke="#ffc400" stroke-width="2.4" stroke-dasharray="3 3"/>`
        + `<g opacity="0.35">${foe(36, 46, 0.4)}</g>` + foe(44, 44, 0.45)
        + `<path d="${Array.from({ length: 41 }, (_, i) => { const t = i / 40, a = t * Math.PI * 4, r = 1 + t * 9; return `${i ? 'L' : 'M'}${(46 + Math.cos(a) * r).toFixed(1)} ${(20 + Math.sin(a) * r * 0.8).toFixed(1)}`; }).join(' ')}" stroke-width="5"/>`
        + `<path d="${Array.from({ length: 41 }, (_, i) => { const t = i / 40, a = t * Math.PI * 4, r = 1 + t * 9; return `${i ? 'L' : 'M'}${(46 + Math.cos(a) * r).toFixed(1)} ${(20 + Math.sin(a) * r * 0.8).toFixed(1)}`; }).join(' ')}" stroke="#ffc400" stroke-width="2.4"/>`,
    // 眩光（眼魔）：左邊一顆眼珠往右閃出一道扇形強光（中間白、外緣金），光裡兩隻小怪頭上冒暈星
    eyeFlash: `<path d="M14 32 L62 10 A40 40 0 0 1 62 54 Z" fill="#ffe082" stroke-width="2.4"/><path d="M14 32 L58 20 A34 34 0 0 1 58 44 Z" fill="#fff8e1" stroke="none"/>`
        + foe(44, 24, 0.32) + foe(50, 44, 0.32)
        + `<path d="${starPath(44, 13, 4.5, 2, 5)}" fill="#ffd54f" stroke-width="1.4"/><path d="${starPath(50, 33, 4.5, 2, 5)}" fill="#ffd54f" stroke-width="1.4"/>`
        + eyeballAt(13, 32, 11),
    // 光痕（眼魔）：一顆金色的彈從左下飛往右上，身後留下一道發光的金痕，一隻小怪正踩在金痕上被燒
    eyeTrail: `<path d="M6 56 L52 14" stroke-width="12"/><path d="M6 56 L52 14" stroke="#ffc400" stroke-width="8"/><path d="M8 54 L50 16" stroke="#fff8e1" stroke-width="2.6"/>`
        + foe(30, 40, 0.4) + `<path d="M24 50 Q26 44 30 46 Q32 40 36 46" stroke="#ffc400" stroke-width="2.4"/>`
        + `<circle cx="53" cy="13" r="7" fill="#ffc400" stroke-width="3"/><circle cx="51" cy="11" r="2.4" fill="#ffffff" stroke="none"/>`,
    // 瞳裂（眼魔）：一隻被打倒的小怪炸開，三片帶青綠虹膜的眼球碎殼往外飛向別的小怪
    eyeSplinter: `<path d="${starPath(30, 36, 16, 7, 8)}" fill="#ffe0b2" stroke-width="2.2"/>` + foe(30, 38, 0.38)
        + [[-120, 14, 14], [-30, 50, 14], [150, 10, 54]].map(([d, x, y]) => placeAt(x, y, d, `<path d="M9 0 Q0 -8 -8 -4.5 L-4.5 -2 L-7 1 L-2.5 3 Q3.5 3 9 0 Z" fill="#f1ead6" stroke-width="2.2"/><path d="M6 0 Q1 -4 -2.5 -2.5 Q1 1 6 0 Z" fill="#26a69a" stroke="none"/>`)).join('')
        + foe(56, 54, 0.3),
    // 眼雷（眼魔）：一顆半埋在土裡的眼珠往上盯（土裡裂出金縫），右上一隻小怪走近，中間迸出星光
    eyeMine: `<ellipse cx="24" cy="46" rx="20" ry="8" fill="#6d4c41"/><path d="M6 46 L2 50 M42 46 L46 50 M24 54 L24 58" stroke="#ffc400" stroke-width="2.4"/>`
        + `<path d="M12 44 A12 12 0 0 1 36 44 Q24 50 12 44 Z" fill="#f1ead6" stroke-width="2.6"/><circle cx="24" cy="38" r="5" fill="#26a69a" stroke-width="2"/><circle cx="24" cy="37.5" r="2" fill="${ICON_OUTLINE}" stroke="none"/>`
        + foe(50, 22, 0.4) + `<path d="${starPath(46, 34, 7, 3, 6)}" fill="#fff8e1" stroke-width="1.6"/>` + duoStroke('M36 30 L42 26', '#ffc400', 2),
    // 漩瞳（眼魔）：地上一團金色的漩渦（三條旋臂往中心捲），中心一顆小眼珠，左右兩隻小怪被捲進來（彎的拖曳線）
    eyeVortex: `<ellipse cx="32" cy="38" rx="28" ry="17" fill="#ffc400" fill-opacity="0.22" stroke="none"/>`
        + [0, 1, 2].map(i => { const pts = Array.from({ length: 11 }, (_, j) => { const rr = 26 * (1 - j / 11), a = i * Math.PI * 2 / 3 + j * 0.4; return `${j ? 'L' : 'M'}${(32 + Math.cos(a) * rr).toFixed(1)} ${(38 + Math.sin(a) * rr * 0.62).toFixed(1)}`; }).join(' '); return duoStroke(pts, '#ffc400', 3); }).join('')
        + `<circle cx="32" cy="38" r="7" fill="#f1ead6" stroke-width="2"/><circle cx="33" cy="38.5" r="3.6" fill="#26a69a" stroke-width="1.6"/><circle cx="33" cy="38.5" r="1.5" fill="${ICON_OUTLINE}" stroke="none"/>`
        + foe(8, 16, 0.3) + foe(56, 56, 0.3) + duoStroke('M14 22 Q20 30 24 32 M50 52 Q44 46 40 44', '#fff8e1', 1.8),
    // 怒視（眼魔）：左下一顆眼珠壓低了眼皮（怒），兩道金色視線打在右上伸爪的小怪身上
    eyeGlare: foe(48, 18, 0.45) + duoStroke('M38 26 L32 32 M42 30 L36 36', '#b39ddb', 2.6)
        + `<path d="M22 40 L44 22 M26 44 L48 26" stroke-width="7"/><path d="M22 40 L44 22 M26 44 L48 26" stroke="#ffc400" stroke-width="3.6"/><path d="M22 40 L44 22 M26 44 L48 26" stroke="#ffffff" stroke-width="1.2"/>`
        + `<path d="${starPath(46, 24, 7, 3, 6)}" fill="#fff8e1" stroke-width="1.6"/>`
        + eyeballAt(18, 46, 13) + `<path d="M4 38 Q18 30 32 40 L32 34 Q18 24 4 32 Z" fill="#7e57c2" stroke-width="2.4"/>`,
    // 孵眼（稀有，眼魔）：小怪身上裂開一顆骨白的蛋殼，一隻小眼魔從殼裡探出頭，朝旁邊射出一顆金色小彈
    eyeHatch: foe(22, 46, 0.5)
        + `<path d="M12 34 L16 28 L20 33 L25 26 L29 32 L33 27 L34 38 Q23 46 12 38 Z" fill="#f1ead6" stroke-width="2.6"/>`
        + eyeballAt(23, 22, 9)
        + `<path d="M12 18 L8 12 M34 18 L38 12 M23 12 L23 6" stroke-width="2.4"/>`
        + `<path d="M34 20 L50 14" stroke="#ffc400" stroke-width="2" stroke-dasharray="3 3"/><circle cx="54" cy="12" r="5" fill="#ffc400" stroke-width="2.4"/>`
        + foe(54, 42, 0.32),
    // 石化凝視（稀有，眼魔）：右上一顆眼珠盯著左下一隻變成灰石的小怪（石身、裂紋、碎屑往下掉）
    eyeStone: `<g transform="translate(24 40) scale(0.7) translate(-32 -32)"><path d="${GHOST_PATH}" fill="#90a4ae" stroke-width="5"/></g>`
        + `<path d="M14 32 L20 38 L18 46 L24 52 M20 38 L28 36 L32 28" stroke="#37474f" stroke-width="2"/>` + shine(17, 28, 3, 1.6, -30)
        + `<path d="M8 58 L12 54 L14 58 Z M30 60 L34 56 L36 60 Z" fill="#78909c" stroke-width="1.6"/>`
        + `<path d="M36 28 L44 22" stroke="#ffc400" stroke-width="2.4" stroke-dasharray="3 3"/>` + eyeballAt(50, 16, 11),
    // 纏身（怨靈）：左邊光環的邊（青色弧），一隻小怪已經走出光環往右，身上還纏著一縷往上捲的青色怨氣
    wraithCling: `<path d="M2 58 Q4 30 18 8" stroke="#4db6ac" stroke-width="4" stroke-dasharray="5 4"/>` + wraithAt(10, 46, 0.3)
        + foe(40, 36, 0.62)
        + `<path d="${Array.from({ length: 31 }, (_, i) => { const t = i / 30, a = t * Math.PI * 3.2, r = 20 - t * 7; return `${i ? 'L' : 'M'}${(40 + Math.cos(a) * r).toFixed(1)} ${(56 - t * 40 + Math.sin(a) * r * 0.35).toFixed(1)}`; }).join(' ')}" stroke-width="6"/>`
        + `<path d="${Array.from({ length: 31 }, (_, i) => { const t = i / 30, a = t * Math.PI * 3.2, r = 20 - t * 7; return `${i ? 'L' : 'M'}${(40 + Math.cos(a) * r).toFixed(1)} ${(56 - t * 40 + Math.sin(a) * r * 0.35).toFixed(1)}`; }).join(' ')}" stroke="#b2ebf2" stroke-width="3"/>`,
    // 冥霧（怨靈）：左上一隻怨靈飄過，身後一路貼地的青灰霧，霧裡一隻小怪腳步變慢（腳下兩道慢線）
    wraithMist: [[12, 52, 10], [26, 50, 12], [42, 52, 13], [56, 53, 10]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.55}" fill="#b2dfdb" fill-opacity="0.75" stroke-width="2.4"/>`).join('')
        + foe(40, 40, 0.42) + duoStroke('M26 40 L20 40 M28 46 L22 46', '#b2dfdb', 2)
        + wraithAt(16, 20, 0.42),
    // 勾魂（怨靈）：左下一隻怨靈甩出一條青色魂索，尖端的鉤子勾住右上一隻小怪往回拉
    wraithHook: wraithAt(14, 44, 0.45) + foe(50, 18, 0.42)
        + `<path d="M22 40 Q24 14 44 22" stroke-width="6"/><path d="M22 40 Q24 14 44 22" stroke="#4db6ac" stroke-width="3"/><path d="M23 38 Q25 16 42 22" stroke="#e0f7fa" stroke-width="1.2"/>`
        + `<path d="M42 22 L48 26 A5 5 0 1 1 42 32" stroke-width="6"/><path d="M42 22 L48 26 A5 5 0 1 1 42 32" stroke="#e0f7fa" stroke-width="3"/>`
        + duoStroke('M58 34 L50 38 M54 30 L46 32', '#b2ebf2', 2),
    // 鬼爪（怨靈）：地上伸出一隻青色的骷髏手（掌骨、四根彎起的指骨），抓住一隻小怪
    // 鬼域交疊（怨靈）：兩圈青色光環左右交疊，兩隻小怨靈各在一圈中間，重疊的那片亮起來，裡面一隻小怪被交叉的兩道波打中
    wraithOverlap: `<circle cx="20" cy="36" r="18" fill="#4db6ac" fill-opacity="0.55" stroke-width="2.6" stroke-dasharray="5 3"/><circle cx="44" cy="36" r="18" fill="#4db6ac" fill-opacity="0.55" stroke-width="2.6" stroke-dasharray="5 3"/>`
        + `<path d="M32 22 A18 18 0 0 1 32 50 A18 18 0 0 1 32 22 Z" fill="#b2ebf2" stroke-width="2.4"/>`
        + wraithAt(12, 24, 0.26) + wraithAt(52, 24, 0.26) + foe(32, 38, 0.3)
        + `<path d="${starPath(32, 30, 7, 2.6, 4)}" fill="#e0f7fa" stroke-width="1.6"/>`,
    // 怨咒（怨靈）：一隻小怪頭上浮著一枚青色的咒印（符環、四個刻痕、哭嚎的鬼臉），左下一顆魂彈拖著尾巴飛來正要打中
    wraithCurse: foe(36, 44, 0.5)
        + `<circle cx="36" cy="16" r="12" fill="#004d40" stroke-width="2.6"/><circle cx="36" cy="16" r="9" stroke="#b2ebf2" stroke-width="2"/>`
        + duoStroke('M27 7 L24 4 M45 7 L48 4 M27 25 L24 28 M45 25 L48 28', '#b2ebf2', 2)
        + `<ellipse cx="32.5" cy="14" rx="2" ry="2.6" fill="#e0f7fa" stroke="none"/><ellipse cx="39.5" cy="14" rx="2" ry="2.6" fill="#e0f7fa" stroke="none"/><ellipse cx="36" cy="20" rx="2" ry="3" fill="#e0f7fa" stroke="none"/>`
        + duoStroke('M2 58 L12 48', '#80deea', 4) + `<circle cx="15" cy="45" r="6" fill="#80deea" stroke-width="2.4"/><circle cx="14" cy="44" r="2.4" fill="#ffffff" stroke="none"/>`,
    // 冥袍（怨靈）：法師的兜帽身影站在一圈青色的怨靈光環裡，光環邊上兩隻小怪變慢
    wraithMantle: `<ellipse cx="32" cy="48" rx="28" ry="11" fill="#4db6ac" fill-opacity="0.6" stroke-width="3" stroke-dasharray="6 4"/>`
        + `<path d="M32 10 Q20 14 20 30 L16 52 L48 52 L44 30 Q44 14 32 10 Z" fill="#5e35b1" stroke-width="3"/><path d="M32 16 Q24 18 25 28 L39 28 Q40 18 32 16 Z" fill="#311b92" stroke="none"/>`
        + `<circle cx="29" cy="24" r="1.8" fill="#b2ebf2" stroke="none"/><circle cx="35" cy="24" r="1.8" fill="#b2ebf2" stroke="none"/>`
        + foe(8, 42, 0.26) + foe(57, 44, 0.26),
    // 驚魂（怨靈）：光環的邊（青色弧），一隻剛踏進來的小怪頭上冒出一隻張大嘴的小怨靈，旁邊三道驚嚇線
    wraithStartle: `<path d="M2 62 Q30 44 62 54" stroke="#4db6ac" stroke-width="4" stroke-dasharray="5 4"/>` + foe(30, 46, 0.5)
        + wraithAt(30, 18, 0.4) + `<ellipse cx="30" cy="23" rx="2.4" ry="3.2" fill="${ICON_OUTLINE}" stroke="none"/>`
        + duoStroke('M14 12 L18 16 M30 2 L30 6 M46 12 L42 16', '#e0f7fa', 2.2),
    // 鬼門（稀有，怨靈）：兩根歪斜的墓石柱撐著石拱，拱裡一團轉動的青色漩渦，兩隻小怨靈正從裡面衝出來
    wraithGate: `<ellipse cx="26" cy="34" rx="12" ry="18" fill="#4db6ac" stroke-width="2.4"/><ellipse cx="26" cy="34" rx="6" ry="10" fill="#e0f7fa" stroke="none"/>`
        + `<path d="M10 58 L10 22 L16 20 L17 58 Z M36 58 L35 20 L41 22 L42 58 Z" fill="#78909c" stroke-width="2.6"/><path d="M6 22 Q26 4 46 22 L43 26 Q26 10 9 26 Z" fill="#90a4ae" stroke-width="2.6"/>`
        + wraithAt(48, 40, 0.3) + wraithAt(56, 22, 0.3) + duoStroke('M38 38 L42 40 M46 26 L50 24', '#b2ebf2', 1.8),
    // 百鬼夜行（稀有，怨靈）：三隻怨靈排成一列，拖著青色的速度線一起往右下衝進一群小怪
    wraithParade: duoStroke('M2 12 L14 18 M2 24 L18 30 M4 36 L22 42', '#b2ebf2', 2.4)
        + wraithAt(16, 14, 0.32) + wraithAt(26, 28, 0.32) + wraithAt(36, 42, 0.32)
        + foe(50, 52, 0.3) + foe(58, 40, 0.3) + `<path d="${starPath(48, 44, 6, 2.4, 5)}" fill="#b2ebf2" stroke-width="1.6"/>`,
    // 餘震（法師）：中間一圈實的紫色新星，外面再滾出一圈更大、淡一點的虛線餘震，餘震邊上兩隻小怪被震到
    novaEcho: `<circle cx="32" cy="34" r="12" fill="#ce93d8" fill-opacity="0.55" stroke-width="3"/><circle cx="32" cy="34" r="12" stroke="#f3e5f5" stroke-width="1.6"/>`
        + `<circle cx="32" cy="34" r="25" stroke-width="6" stroke-dasharray="7 5"/><circle cx="32" cy="34" r="25" stroke="#b388ff" stroke-width="3" stroke-dasharray="7 5"/>`
        + `<path d="${starPath(32, 34, 6, 2.4, 6)}" fill="#ffffff" stroke-width="1.4"/>`
        + foe(8, 12, 0.24) + foe(57, 54, 0.24) + duoStroke('M14 18 L18 21 M50 48 L46 45', '#ede7f6', 1.6),
    // 死亡宣告（法師）：一隻小怪頭上浮著紫色沙漏，外面一圈只剩四分之三的倒數弧
    doomMark: foe(32, 46, 0.5)
        + `<path d="M32 4 A13 13 0 1 1 19 17" stroke-width="5.5"/><path d="M32 4 A13 13 0 1 1 19 17" stroke="#b388ff" stroke-width="3"/>`
        + `<rect x="25" y="6" width="14" height="3" fill="#5d4037" stroke-width="1.6"/><rect x="25" y="25" width="14" height="3" fill="#5d4037" stroke-width="1.6"/>`
        + `<path d="M26.5 9 L37.5 9 Q37 15 33 17 Q37 19 37.5 25 L26.5 25 Q27 19 31 17 Q27 15 26.5 9 Z" fill="#ede7f6" stroke-width="1.6"/>`
        + `<path d="M28.5 11 L35.5 11 L32.6 16 L31.4 16 Z M27.6 24.4 Q32 20 36.4 24.4 Z" fill="#b388ff" stroke="none"/>`,
    // 魂珠（法師）：中間一顆青色的魂珠（裡面捲著一縷魂、亮點），往四周射出六顆拖著尾巴的魂彈
    soulMote: [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 + 0.3, x = 32 + Math.cos(a) * 22, y = 32 + Math.sin(a) * 22, tx = 32 + Math.cos(a) * 12, ty = 32 + Math.sin(a) * 12;
        return duoStroke(`M${tx.toFixed(1)} ${ty.toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)}`, '#80deea', 2.4) + `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#b2ebf2" stroke-width="2"/>`; }).join('')
        + `<circle cx="32" cy="32" r="10" fill="#4dd0e1" stroke-width="2.6"/><path d="M36 32 A4 4 0 1 1 32 28 A2.4 2.4 0 1 1 33.6 31" stroke="#ffffff" stroke-width="1.6"/><circle cx="28.5" cy="28" r="2" fill="#ffffff" stroke="none"/>`,
    // 落棺（法師）：一口六角木棺（鐵角、骷髏紋）從右上斜斜砸下來，底下的小怪頭上迸出星，地上一圈塵土
    coffinDrop: `<ellipse cx="30" cy="56" rx="22" ry="5" fill="#bcaaa4" fill-opacity="0.6" stroke="none"/>` + foe(26, 46, 0.4)
        + duoStroke('M56 4 L50 12 M62 12 L56 18', '#ede7f6', 1.8)
        + `<g transform="rotate(30 38 24)"><path d="M33 6 L43 6 L47 14 L44 40 L32 40 L29 14 Z" fill="#4e342e" stroke-width="2.6"/><path d="M34.5 9 L41.5 9 L44.4 14.6 L41.8 37 L34.2 37 L31.6 14.6 Z" fill="#8d6e63" stroke="none"/>`
        + `<path d="M35 17 A3 3 0 0 1 41 17 L40 20 L36 20 Z" fill="#f1ead6" stroke-width="1.4"/><circle cx="36.8" cy="17" r="0.9" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="39.2" cy="17" r="0.9" fill="${ICON_OUTLINE}" stroke="none"/>`
        + [[33, 7], [43, 7], [32, 39], [44, 39]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#90a4ae" stroke-width="1.2"/>`).join('') + `</g>`
        + `<path d="${starPath(24, 34, 6, 2.4, 5)}" fill="#fff8e1" stroke-width="1.4"/>`,
    // 冥鎖（法師）：三隻小怪排成一個三角，之間用紫色鐵環鎖鏈連著，每隻腳下一圈鐐銬
    soulShackle: [[12, 48], [52, 48], [32, 14]].map(([x, y]) => `<ellipse cx="${x}" cy="${y + 8}" rx="9" ry="3" stroke-width="4"/><ellipse cx="${x}" cy="${y + 8}" rx="9" ry="3" stroke="#9575cd" stroke-width="2"/>` + foe(x, y, 0.3)).join('')
        + [[[18, 46], [46, 46]], [[16, 40], [28, 20]], [[48, 40], [36, 20]]].map(([[x1, y1], [x2, y2]]) => Array.from({ length: 5 }, (_, i) => { const k = (i + 0.5) / 5, x = x1 + (x2 - x1) * k, y = y1 + (y2 - y1) * k, a = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
            return i % 2 ? `<path d="M${(x - Math.cos(a * Math.PI / 180) * 3.4).toFixed(1)} ${(y - Math.sin(a * Math.PI / 180) * 3.4).toFixed(1)} L${(x + Math.cos(a * Math.PI / 180) * 3.4).toFixed(1)} ${(y + Math.sin(a * Math.PI / 180) * 3.4).toFixed(1)}" stroke-width="4.4"/><path d="M${(x - Math.cos(a * Math.PI / 180) * 3.4).toFixed(1)} ${(y - Math.sin(a * Math.PI / 180) * 3.4).toFixed(1)} L${(x + Math.cos(a * Math.PI / 180) * 3.4).toFixed(1)} ${(y + Math.sin(a * Math.PI / 180) * 3.4).toFixed(1)}" stroke="#9575cd" stroke-width="2"/>`
                : `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="4" ry="2.4" transform="rotate(${a.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="none" stroke-width="2.2" stroke="#9575cd"/>`; }).join('')).join(''),
    // 骨潮（法師）：左下往右上湧出一道扇形的浪，浪頭是翻滾的肋骨，前面兩隻小怪被推開
    boneSurge: `<path d="M8 58 L16 12.7 A46 46 0 0 1 53.3 50 Z" fill="#f1ead6" fill-opacity="0.32" stroke="none"/>`
        + `<path d="M8 58 L22 26 A34 34 0 0 1 40 50 Z" fill="#f1ead6" fill-opacity="0.22" stroke="none"/>`
        + `<path d="M16 12.7 A46 46 0 0 1 53.3 50" stroke-width="10"/><path d="M16 12.7 A46 46 0 0 1 53.3 50" stroke="#e8dfc6" stroke-width="6"/>`
        + [-75, -60, -45, -30, -15].map((d, i) => { const a = d * Math.PI / 180, x = 8 + Math.cos(a) * 46, y = 58 + Math.sin(a) * 46, r = d + 90 + (i % 2 ? 40 : -30);
            return `<g transform="rotate(${r} ${x.toFixed(1)} ${y.toFixed(1)})"><path d="M${(x - 6).toFixed(1)} ${(y + 2).toFixed(1)} A7 7 0 0 1 ${(x + 6).toFixed(1)} ${(y + 2).toFixed(1)}" stroke-width="4.6"/><path d="M${(x - 6).toFixed(1)} ${(y + 2).toFixed(1)} A7 7 0 0 1 ${(x + 6).toFixed(1)} ${(y + 2).toFixed(1)}" stroke="#fffdf5" stroke-width="2.4"/>`
                + `<circle cx="${(x - 6).toFixed(1)}" cy="${(y + 2).toFixed(1)}" r="1.8" fill="#fffdf5" stroke-width="1.2"/><circle cx="${(x + 6).toFixed(1)}" cy="${(y + 2).toFixed(1)}" r="1.8" fill="#fffdf5" stroke-width="1.2"/></g>`; }).join('')
        + foe(44, 8, 0.2) + foe(60, 34, 0.2) + duoStroke('M48 14 L52 10 M58 26 L62 22', '#fffdf5', 1.6)
        + duoStroke('M12 46 L20 38 M10 36 L16 30 M20 52 L28 46', '#fffdf5', 1.6),
    // 冥紙（法師）：五張米黃方紙往四周飄（中間金箔、一角燒黑、火邊），右下那張正燒到一隻小怪
    jossPaper: [[14, 14, -20], [46, 10, 15], [10, 40, 35], [34, 30, -10], [50, 46, 25]].map(([x, y, r]) => `<g transform="rotate(${r} ${x} ${y})"><path d="M${x - 7} ${y - 7} L${x + 7} ${y - 7} L${x + 7} ${y + 3} L${x + 3} ${y + 7} L${x - 7} ${y + 7} Z" fill="#f3e5ab" stroke-width="2"/>`
        + `<rect x="${x - 3.4}" y="${y - 3.4}" width="6" height="6" fill="#ffca28" stroke="none"/><path d="M${x + 7} ${y + 3} L${x + 3} ${y + 7} L${x + 4.6} ${y + 3.6} Z" fill="#3e2723" stroke="none"/><path d="M${x + 7.6} ${y + 1} L${x + 7.6} ${y + 3.4} L${x + 3.4} ${y + 7.6} L${x + 1} ${y + 7.6}" stroke="#ff9800" stroke-width="1.6"/></g>`).join('')
        + foe(58, 58, 0.22),
    // 骨蛇（稀有，法師）：一條骨蛇從地上的裂縫鑽出來扭成 S 形（一節節脊椎、上下骨刺），蛇顱張著毒牙咬向右上的小怪
    boneSerpent: `<ellipse cx="12" cy="56" rx="10" ry="3.4" fill="#3e2723" stroke-width="2"/>`
        + [[12, 54, 2.6], [14, 46, 3], [20, 40, 3.4], [28, 40, 3.6], [34, 44, 3.8], [40, 40, 4], [42, 32, 4.2], [38, 25, 4.4]].map(([x, y, r]) => `<path d="M${x - r * 0.4} ${y - r} L${x - r * 1.1} ${y - r * 1.8} M${x - r * 0.4} ${y + r} L${x - r * 1.1} ${y + r * 1.8}" stroke-width="3.4"/><path d="M${x - r * 0.4} ${y - r} L${x - r * 1.1} ${y - r * 1.8} M${x - r * 0.4} ${y + r} L${x - r * 1.1} ${y + r * 1.8}" stroke="#f1ead6" stroke-width="1.6"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.05}" fill="#f1ead6" stroke-width="2"/>`).join('')
        + `<path d="M36 24 Q38 10 52 12 L54 16 Q44 22 40 26 Z" fill="#f1ead6" stroke-width="2.4"/><ellipse cx="44" cy="15.5" rx="2.4" ry="1.8" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="44.4" cy="15.4" r="0.9" fill="#80deea" stroke="none"/>`
        + `<path d="M50 13 L52 8 L53 13 M51 17 L54 21 L52 16" fill="#fffdf5" stroke-width="1.4"/>` + foe(58, 6, 0.2),
    // 死神降臨（稀有，法師）：飄著的連帽黑袍死神（破碎的下擺、帽裡骨白的骷髏臉、青光的眼），骨手握著一把大鐮刀斜舉過頭
    reaperDescend: `<path d="M44 58 L44 6" stroke-width="5"/><path d="M44 58 L44 6" stroke="#5d4037" stroke-width="2.6"/>`
        + `<path d="M45 6 Q30 0 14 12 Q28 7 44 11 Z" fill="#cfd8dc" stroke-width="2.4"/><path d="M16 12 Q29 6 43 9.5" stroke="#ffffff" stroke-width="1.2"/>`
        + `<path d="M28 14 Q16 15 15 30 Q14 44 10 58 L16 53 L20 60 L25 54 L30 61 L34 54 L39 59 Q36 44 38 30 Q38 15 28 14 Z" fill="#37474f" stroke-width="2.6"/>`
        + `<path d="M33 20 Q38 26 37 40 L37 55" stroke="#263238" stroke-width="4" stroke-opacity="0.8"/>`
        + `<ellipse cx="28" cy="25" rx="7.5" ry="8.5" fill="#0d1114" stroke="none"/><ellipse cx="28.5" cy="25.5" rx="5" ry="6" fill="#e0e0e0" stroke-width="1.6"/>`
        + `<ellipse cx="26.5" cy="24.6" rx="1.6" ry="2" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="30.6" cy="24.6" rx="1.6" ry="2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="26.6" cy="24.8" r="0.8" fill="#80deea" stroke="none"/><circle cx="30.7" cy="24.8" r="0.8" fill="#80deea" stroke="none"/>`
        + `<path d="M34 34 Q41 32 43 36" fill="#37474f" stroke-width="2.4"/><circle cx="44" cy="36" r="3" fill="#e0e0e0" stroke-width="1.6"/>`,
    // 鬼火（怨靈）：中間一隻怨靈，外面一圈虛線軌道，三團青色鬼火沿著軌道轉（火尖往後甩），右邊那團正燒到一隻小怪
    wraithWisp: `<ellipse cx="32" cy="34" rx="25" ry="21" stroke="#80cbc4" stroke-width="2.2" stroke-dasharray="4 4"/>`
        + `<g transform="translate(18 18) scale(0.44)"><path d="${GHOST_PATH}" fill="#80cbc4" stroke-width="6"/><ellipse cx="26" cy="27" rx="3" ry="4" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="38" cy="27" rx="3" ry="4" fill="${ICON_OUTLINE}" stroke="none"/></g>`
        + foe(58, 40, 0.32)
        + [[32, 13, 0], [9, 42, 230], [55, 44, 110]].map(([x, y, r]) => placeAt(x, y, r, `<path d="M0 -5.5 A5.5 5.5 0 0 1 0 5.5 Q-7 4 -14 0 Q-7 -4 0 -5.5 Z" fill="#4dd0e1" stroke-width="2"/><circle cx="0.5" cy="0" r="2.2" fill="#e0f7fa" stroke="none"/>`)).join(''),
    // 穿魂（死靈術）：一顆青色魂彈拖著光尾，一路從左下穿過第一隻小怪（身上一道青光穿過去），飛向後面那隻
    soulPierce: duoStroke('M4 60 L38 30', '#7ff0f0', 4)
        + foe(22, 40, 0.62) + foe(54, 13, 0.42)
        + duoStroke('M12 52 L32 34', '#e8ffff', 2.6)
        + `<path d="M8 46 L3 44 M26 30 L27 25 M14 54 L16 59" stroke="#7ff0f0" stroke-width="2.4"/>`
        + `<circle cx="41" cy="27" r="7" fill="#7ff0f0" stroke-width="2.4"/><circle cx="41" cy="27" r="3" fill="#e8ffff" stroke="none"/>${shine(39, 24, 1.8, 1.2)}`,
    // 怨嚎（怨靈）：怨靈張大嘴尖嘯，兩側各三道波浪聲波往外擴，兩隻小怪被震得往外飛（身後拖速度線）
    wraithWail: `<path d="${GHOST_PATH}" fill="#e1f5fe" transform="translate(16 12) scale(0.5)" stroke-width="6"/>`
        + `<circle cx="28.5" cy="23.5" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="35.5" cy="23.5" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="32" cy="31" rx="2.6" ry="3.6" fill="${ICON_OUTLINE}" stroke="none"/>`
        + [10, 16].map(d => duoStroke(`M${32 - d - 4} 18 Q${32 - d - 9} 28 ${32 - d - 4} 38`, '#b2ebf2', 2.4) + duoStroke(`M${32 + d + 4} 18 Q${32 + d + 9} 28 ${32 + d + 4} 38`, '#b2ebf2', 2.4)).join('')
        + foe(8, 52, 0.26) + foe(56, 52, 0.26)
        + `<path d="M15 50 L20 48 M15 55 L20 55" stroke="#b2ebf2" stroke-width="1.8"/><path d="M49 50 L44 48 M49 55 L44 55" stroke="#b2ebf2" stroke-width="1.8"/>`,
    // 怨骨（骷髏＋怨靈）：骷髏頭站在一圈怨靈青的光環上，一隻小怨靈從頭頂冒出來（光環是實心發亮的，殘魂那圈是虛線）
    grudgeBones: `<ellipse cx="32" cy="50" rx="29" ry="11" fill="#4db6ac" fill-opacity="0.75" stroke-width="3"/><ellipse cx="32" cy="50" rx="18" ry="6" fill="#b2dfdb" fill-opacity="0.8" stroke="none"/>`
        + `<path d="${GHOST_PATH}" fill="#b2dfdb" transform="translate(30 -2) scale(0.4)" stroke-width="7"/><circle cx="40" cy="9" r="1.4" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="44" cy="9" r="1.4" fill="${ICON_OUTLINE}" stroke="none"/>`
        + skullAt(28, 34, 0.62),
    // 舉盾（骷髏流派）：骨頭色的圓盾，一圈鉚釘，正中間嵌一顆骷髏頭（堅甲是灰藍色的鳶形盾，盾怒是鐵灰圓盾冒火，死靈術的骨盾是繞圈的骨頭鳶形盾）
    boneShield: `<circle cx="32" cy="32" r="27" fill="#c9b78f"/><circle cx="32" cy="32" r="20" fill="#efe6cc" stroke-width="3"/>`
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4 + Math.PI / 8; return `<circle cx="${(32 + Math.cos(a) * 23.5).toFixed(1)}" cy="${(32 + Math.sin(a) * 23.5).toFixed(1)}" r="2.3" fill="#7a6644" stroke="none"/>`; }).join('')
        + skullAt(32, 33, 0.44) + shine(21, 17, 6, 2.6),
    // 魂蝕（死靈術）：一圈五格的青色層數（四格亮、一格暗），正中間魂火炸開
    soulRot: `<circle cx="32" cy="32" r="17" fill="#004d55"/>`
        + [0, 1, 2, 3, 4].map(i => { const s = -Math.PI / 2 + i * Math.PI * 2 / 5 + 0.22, e = s + Math.PI * 2 / 5 - 0.44, R = 24; const p = a => `${(32 + Math.cos(a) * R).toFixed(1)} ${(32 + Math.sin(a) * R).toFixed(1)}`; return `<path d="M${p(s)} A${R} ${R} 0 0 1 ${p(e)}" stroke-width="10"/><path d="M${p(s)} A${R} ${R} 0 0 1 ${p(e)}" stroke="${i < 4 ? '#7ff0f0' : '#00606a'}" stroke-width="5.5"/>`; }).join('')
        + `<path d="${starPath(32, 32, 13, 5.5, 8)}" fill="#7ff0f0" stroke-width="2.5"/><circle cx="32" cy="32" r="4.5" fill="#e0ffff" stroke="none"/>${shine(26, 25, 2.5, 1.5)}`,
    // 骨盾（死靈術）：三面骨頭綁成的鳶形盾（盾面三根直骨）沿著虛線軌道繞著中間的紫色身影
    boneWard: `<ellipse cx="32" cy="36" rx="25" ry="14" stroke-width="6"/><ellipse cx="32" cy="36" rx="25" ry="14" stroke="#f1ead6" stroke-width="2.5" stroke-dasharray="5 4"/>`
        + `<circle cx="32" cy="36" r="9" fill="#7e57c2"/><circle cx="32" cy="36" r="4.5" fill="#d1c4e9" stroke="none"/>`
        + [[14, 22, 0.95], [50, 22, 0.95], [32, 46, 1.15]].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})">`
            + '<path d="M-10 -11 H10 V-1 C10 6 5 10 0 13 C-5 10 -10 6 -10 -1 Z" fill="#c9b78f" stroke-width="3"/>'
            + '<path d="M-7 -8 H7 V-1 C7 4 3.5 7.5 0 9.5 C-3.5 7.5 -7 4 -7 -1 Z" fill="#efe6cc" stroke="none"/>'
            + '<path d="M-4 -5 V3 M0 -5 V7 M4 -5 V3" stroke-width="4"/><path d="M-4 -5 V3 M0 -5 V7 M4 -5 V3" stroke="#fffdf5" stroke-width="1.8"/>'
            + [-4, 0, 4].map(bx => `<circle cx="${bx - 1.2}" cy="-5.5" r="1.5" fill="#fffdf5" stroke-width="1"/><circle cx="${bx + 1.2}" cy="-5.5" r="1.5" fill="#fffdf5" stroke-width="1"/>`).join('')
            + '</g>').join('')
        + shine(8, 15, 2.5, 1.5),
    // 噬魂（法師的傳說，魂彈打中就回血）：一顆青色魂彈拖著尾巴撞過來，綠色的生命光點從牠身上流回來
    soulLeech: `<path d="M3 4 C14 6 26 12 34 20 L26 32 C18 22 10 12 3 4 Z" fill="#7ff0f0"/><path d="M8 7 C16 10 24 16 29 22" stroke="#d6fbfb" stroke-width="2.4"/>`
        + `<circle cx="38" cy="30" r="17" fill="#7ff0f0"/><circle cx="38" cy="30" r="12" fill="#d6fbfb" stroke="none"/>` + skullAt(38, 30, 0.36, '#26a69a')
        + duoStroke('M26 46 C18 52 12 54 6 52', '#9ccc65', 5) + `<path d="M3 45 L6 58 L15 50 Z" fill="#9ccc65" stroke-width="2.5"/>`
        + `<path d="M52 44 L52 60 M44 52 L60 52" stroke-width="9"/><path d="M52 44 L52 60 M44 52 L60 52" stroke="#9ccc65" stroke-width="4.5"/>${shine(31, 21, 4, 2)}`,
    // 大軍無疆（數量上限翻倍）：代表上限的金色鎖鏈從中間斷開，三顆骷髏從斷口衝出來
    armyBoundless: skullAt(17, 30, 0.38) + skullAt(47, 30, 0.38) + skullAt(32, 21, 0.46)
        + [[7, 52, -14], [17, 54, 14], [47, 54, -14], [57, 52, 14]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="6.5" ry="4.4" transform="rotate(${r} ${x} ${y})" stroke-width="7.5"/><ellipse cx="${x}" cy="${y}" rx="6.5" ry="4.4" transform="rotate(${r} ${x} ${y})" stroke="#ffca28" stroke-width="3.5"/>`).join('')
        + `<path d="${starPath(32, 52, 8, 3.2, 5)}" fill="#fff3c4" stroke-width="2.4"/>`,
    // 哀魂新星（怨靈＋新星）：紫色新星的三個尖角各衝出一隻怨靈
    wailingNova: `<path d="${starPath(32, 34, 24, 11, 10)}" fill="#c06bf5"/><circle cx="32" cy="34" r="8" fill="#f6dcff"/>` + ghostAt(12, 14, 0.42, '#80cbc4') + ghostAt(52, 14, 0.42, '#80cbc4') + ghostAt(32, 56, 0.42, '#80cbc4'),
    // 盾怒（盾牆＋狂戰）：圓盾上冒出橘色怒火
    shieldFury: flameAt(32, 22, 0.75, '#ff6d00', '#ffd54f') + `<circle cx="32" cy="42" r="19" fill="#607d8b"/><circle cx="32" cy="42" r="13" fill="#90a4ae" stroke-width="3"/><circle cx="32" cy="42" r="5" fill="#ffab40" stroke-width="2.5"/>${shine(24, 34, 4, 2.2)}`,
    // 怒射（弩陣＋狂戰）：一支拖著金黃怒火的弩箭一路貫穿兩隻小怪
    furyVolley: crossbow(12, 52, -45, 0.75) + duoStroke('M20 44 L58 6', '#ffab40', 5) + duoStroke('M20 44 L58 6', '#ffd54f', 1.5).replace(/<path[^>]*stroke-width="6.5"\/>/, '')
        + foe(31, 33, 0.42) + foe(45, 19, 0.42) + arrow(36, 28, 60, 4, STEEL, '#ffab40', 0.9)
        + `${[[31, 33], [45, 19]].map(([x, y]) => `<path d="${starPath(x, y, 5, 2, 4)}" fill="#fff59d" stroke-width="1.5"/>`).join('')}`,
    // 如影隨形（外功＋輕功）：竹青殘影的拳頭打中小怪，小怪被打飛
    shadowFist: fistAt(14, 40, 0.42, 0.35, '#c5e1a5') + `<g transform="rotate(90 28 38)">${fistAt(28, 38, 0.5, 1, '#c5e1a5')}</g>`
        + `<path d="${starPath(40, 34, 7, 3, 7)}" fill="#f1f8e9" stroke-width="2"/>` + flungFoe(52, 22, 0.38, 0.8, -0.6) + duoStroke('M2 26 L10 26 M4 52 L12 52', '#c5e1a5', 2.5),
    // 鐵山靠（硬功＋外功）：武僧側身用鐵灰的肩頭撞出去，被撞的小怪往外飛
    ironShoulder: `<g transform="rotate(-20 20 42)">${monkAt(20, 42, 1.5)}</g>` + `<circle cx="30" cy="31" r="7.5" fill="#90a4ae"/>${shine(28, 28, 2.2, 1.4)}`
        + `<path d="${starPath(41, 27, 9, 4, 8)}" fill="#fff3e0" stroke-width="2"/>` + flungFoe(54, 17, 0.36, 0.8, -0.6)
        + duoStroke('M2 50 L10 48 M4 58 L12 56', '#bcaaa4', 2.5),
    // 金鐘氣場（硬功＋氣功）：一口銅鐘往外震出兩道青色的月牙氣功波
    bellQi: bellAt(20, 34, 0.6) + [0, 1].map(i => duoStroke(`M${38 + i * 11} ${14 - i * 3} Q${52 + i * 11} 34 ${38 + i * 11} ${54 + i * 3}`, '#80deea', 5 - i * 1.5)).join(''),
    // 熊之林（聖林＋巨熊）：熊頭蹲在一棵橡樹前，身邊兩片葉子
    groveBears: `<path d="M28 44 L28 30 L36 30 L36 44 Z" fill="#6d4c41"/><circle cx="32" cy="18" r="15" fill="#558b2f"/><circle cx="18" cy="24" r="9" fill="#7cb342"/><circle cx="46" cy="24" r="9" fill="#7cb342"/>
        <circle cx="20" cy="38" r="6" fill="#8d6e63"/><circle cx="44" cy="38" r="6" fill="#8d6e63"/><ellipse cx="32" cy="48" rx="16" ry="13" fill="#8d6e63"/><ellipse cx="32" cy="53" rx="7" ry="5" fill="#bcaaa4"/>
        <circle cx="26" cy="45" r="2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="38" cy="45" r="2" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="32" cy="51" rx="2.6" ry="2" fill="${ICON_OUTLINE}" stroke="none"/>`,
    // 荊棘狼（狼群＋荒野）：狼頭的嘴邊纏著一圈帶刺的藤
    thornWolves: wolfHeadAt(32, 30, 1.7) + duoStroke('M6 50 C14 40 22 54 32 46 C42 38 48 54 58 44', '#7cb342', 3)
        + `${[[12, 45], [26, 50], [40, 44], [54, 47]].map(([x, y]) => `<path d="M${x - 3} ${y} L${x} ${y - 6} L${x + 3} ${y} Z" fill="#c5e1a5" stroke-width="1.6"/>`).join('')}`,
    // 狩獵之月（四大節＋狼群）：一輪滿月底下兩隻小狼探頭
    huntMoon: `<circle cx="32" cy="22" r="18" fill="#fff3c4"/><circle cx="26" cy="18" r="3.5" fill="#ffe082" stroke="none"/><circle cx="38" cy="26" r="4.5" fill="#ffe082" stroke="none"/>${shine(24, 12, 4, 2)}`
        + wolfHeadAt(20, 50, 0.95, '#eceff1', '#1b1424') + wolfHeadAt(44, 50, 0.95, '#cfd8dc', '#1b1424'),
    // 血祭（血魔法＋眷屬）：中間一隻染紫的眷屬，身上滴下一滴紫血，腳下炸開一圈紫色血環（跟你的血爆同一種環）
    bloodRite: `<circle cx="32" cy="40" r="22" stroke-width="7"/><circle cx="32" cy="40" r="22" stroke="#b39ddb" stroke-width="3.5" stroke-dasharray="9 5"/>`
        + ghostAt(32, 30, 0.72, '#ce93d8')
        + `<path d="M46 40 C49 45 51 48 51 51 C51 54 49 56 46 56 C43 56 41 54 41 51 C41 48 43 45 46 40 Z" fill="#7c4dff" stroke-width="2"/>`
        + duoStroke('M8 8 L14 14 M56 8 L50 14', '#b388ff', 2.6),
    // 蝠潮（蝠群＋月夜）：右上一彎月亮，一長串蝙蝠從月亮底下湧出來往左下撲，越近越大
    batTide: `<path d="M62 2 C52 3 46 10 46 18 C46 26 52 32 62 31 C56 28 53 23 53 17 C53 11 56 6 62 2 Z" fill="#fff3c4" stroke-width="2.4"/>`
        + [[44, 12, 0.32], [50, 30, 0.36], [36, 24, 0.42], [40, 40, 0.5], [26, 34, 0.56], [16, 50, 0.7], [32, 54, 0.6]].map(([x, y, s]) => batAt(x, y, s)).join(''),
    // 狼群初擁（狼化＋眷屬）：彎月下，被狼咬過的地方站起一個紫色眷屬
    wolfEmbrace: `<path d="M56 4 C49 4 44 9 44 16 C44 23 49 28 56 28 C52 25 50 21 50 16 C50 11 52 7 56 4 Z" fill="#fff3c4" stroke-width="2.5"/>` + ghostAt(30, 32, 0.75, '#ce93d8')
        + `<path d="M4 50 C14 44 22 46 26 52 M34 52 C40 46 50 44 60 50" stroke-width="4"/>${[[10, 50], [18, 48], [42, 48], [50, 48]].map(([x, y]) => `<path d="M${x - 3} ${y} L${x} ${y + 7} L${x + 3} ${y} Z" fill="#eceff1" stroke-width="1.6"/>`).join('')}`,
    // 誘敵深入（風行＋陷阱）：一支邊跑邊射的箭落在一個小陷阱上
    lureTrap: smallTrap(42, 46, 1) + duoStroke('M8 50 C4 30 20 14 40 16', '#80cbc4', 2.6) + arrow(42, 16, 44, 36, STEEL, '#80cbc4', 0.9),

    // 鷹隨風（風行＋森林之友）：左下一支青色的跑射箭插進右上的小怪，一隻鷹順著一道青色的風從左上衝下來抓牠
    hawkWind: duoStroke('M4 8 C20 10 30 18 40 28', '#4dd0e1', 6) + `<path d="M4 8 C20 10 30 18 40 28" stroke="#b2ebf2" stroke-width="2.6"/>`
        + `<path d="M16 6 C20 2 25 4 24 8 M28 16 C33 13 37 17 34 20" stroke="#ffffff" stroke-width="1.6"/>`
        + foe(46, 40, 0.42) + arrow(6, 58, 36, 44, '#eceff1', '#80cbc4', 0.8)
        + placeAt(38, 26, 0, `<g transform="rotate(-50) scale(0.6)">${hawkDiveL()}</g>`),
});

// 怒吼的熊頭（64×64）：眉頭壓低、張嘴露出獠牙
function roarBearHead() {
    return `<circle cx="13" cy="16" r="8" fill="#8d6e63"/><circle cx="51" cy="16" r="8" fill="#8d6e63"/><circle cx="13" cy="16" r="3.5" fill="#5d4037" stroke="none"/><circle cx="51" cy="16" r="3.5" fill="#5d4037" stroke="none"/>
        <ellipse cx="32" cy="34" rx="25" ry="23" fill="#8d6e63"/><path d="M16 23 L28 29 M48 23 L36 29" stroke-width="4.5"/>
        <circle cx="24" cy="32" r="2.8" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="40" cy="32" r="2.8" fill="${ICON_OUTLINE}" stroke="none"/>
        <ellipse cx="32" cy="45" rx="15" ry="12" fill="#d7ccc8"/><path d="M21 46 C23 59 41 59 43 46 Z" fill="#3e2723" stroke-width="2.5"/>
        <path d="M23.5 46.5 L26.5 54 L29.5 46.5 Z M34.5 46.5 L37.5 54 L40.5 46.5 Z" fill="#fff8e1" stroke-width="1.6"/>
        <ellipse cx="32" cy="40" rx="5.5" ry="3.8" fill="${ICON_OUTLINE}" stroke="none"/>${shine(21, 22, 5, 2.5)}`;
}
// 熊掌（德魯伊的熊）：肉墊加四根腳趾，以 (x,y) 為中心
function bearPawAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="5" rx="10" ry="8" fill="#8d6e63" stroke-width="${(3 / s).toFixed(1)}"/><ellipse cx="0" cy="6" rx="5.5" ry="4" fill="#d7ccc8" stroke="none"/>`
        + `${[[-10, -6], [-4, -11], [4, -11], [10, -6]].map(([tx, ty]) => `<ellipse cx="${tx}" cy="${ty}" rx="3.6" ry="4.4" fill="#8d6e63" stroke-width="${(2.4 / s).toFixed(1)}"/>`).join('')}</g>`;
}
Object.assign(ICON_BODIES, {
    // ---- 拿掉兵種進化後補上的祝福（同一個概念一張圖） ----
    // 爆裂魔眼：眼魔射出的彈在前方炸成一朵金黃色爆光
    eyeBlast: `<path d="${starPath(42, 24, 21, 10, 9)}" fill="#ffb300"/><path d="${starPath(42, 24, 12, 6, 9)}" fill="#fff3c4" stroke="none"/>`
        + duoStroke('M24 42 L34 32', '#ffd54f', 4)
        + `<path d="M3 46 C9 36 29 36 35 46 C29 56 9 56 3 46 Z" fill="#f1ead6"/><circle cx="19" cy="46" r="6.5" fill="#ffc400"/><circle cx="19" cy="46" r="2.8" fill="${ICON_OUTLINE}" stroke="none"/>${shine(14, 42, 2.2, 1.4)}`,
    // 連環新星（傳說）：三顆紫色新星由小到大接成一串，繞著一道回轉的箭頭（一發接一發）
    novaChain: duoStroke('M14 50 C4 38 8 18 24 12', '#e1bee7', 4) + `<path d="M20 6 L30 11 L21 18 Z" fill="#e1bee7" stroke-width="2.5"/>`
        + `<path d="${starPath(17, 47, 11, 5, 8)}" fill="#ab47bc" stroke-width="2.2"/><path d="${starPath(31, 31, 14, 6.5, 8)}" fill="#ba68c8" stroke-width="2.4"/><path d="${starPath(47, 45, 17, 8, 8)}" fill="#c06bf5" stroke-width="2.6"/>`
        + `<circle cx="47" cy="45" r="5.5" fill="#f6dcff" stroke-width="2"/><circle cx="31" cy="31" r="4" fill="#f6dcff" stroke="none"/><circle cx="17" cy="47" r="3" fill="#f6dcff" stroke="none"/>${shine(42, 39, 2.4, 1.4)}`,
    // 爪痕：小怪身上三道銀色爪痕，旁邊一圈虛線的碼錶（還會繼續扣），左下是咬過牠的狼頭
    wolfClaw: foe(40, 30, 0.95)
        + [[30, 20, 38, 44], [38, 18, 46, 42], [46, 20, 53, 42]].map(([x1, y1, x2, y2]) => clawSlash(x1, y1, x2, y2, 2.6)).join('')
        + `<circle cx="54" cy="53" r="8" fill="#37474f" stroke-width="2.2"/><path d="M54 47.5 L54 53 L58 55" stroke="#eceff1" stroke-width="2.2" fill="none"/>`
        + wolfHeadAt(14, 48, 1.05),
    // 撕裂（狼群）：狼頭在左下，三道銀白爪痕一路往右上劃過去，撕穿前面那隻、連後面那隻也劃到（爪痕是咬過留下的那張，這張是一爪劃出去的長線）
    wolfRend: foe(30, 32, 0.66) + foe(52, 14, 0.5)
        + [[20, 44, 62, 4], [26, 50, 64, 14], [16, 38, 54, -2]].map(([x1, y1, x2, y2]) => clawSlash(x1, y1, x2, y2, 2.8)).join('')
        + wolfHeadAt(13, 51, 0.9),
    // 靈狼（狼群）：左下一顆實心的狼頭，身上撲出一顆淡藍白、半透明的靈狼頭（外面一圈藍白光、幾點星光），拖著速度線撲向右上的小怪
    spiritWolf: foe(54, 14, 0.42)
        + wolfHeadAt(15, 50, 0.85)
        + duoStroke('M20 34 L28 26 M28 42 L36 34', '#e1f5fe', 2.4)
        + `<circle cx="37" cy="26" r="15" fill="#e1f5fe" fill-opacity="0.22" stroke="none"/>`
        + `<g opacity="0.7">${wolfHeadAt(37, 27, 1.05, '#e1f5fe', '#80deea')}</g>`
        + [[24, 14, 3], [52, 34, 2.6], [46, 8, 2.2]].map(([x, y, r]) => `<path d="${starPath(x, y, r * 1.6, r * 0.6, 4)}" fill="#e1f5fe" stroke-width="1.2"/>`).join(''),
    // 撲咬：狼頭往前撲，身後拖速度線，嘴邊一顆金色火花
    wolfPounce: duoStroke('M2 20 L14 20 M4 32 L16 32 M2 44 L14 44', '#cfd8dc', 3) + wolfHeadAt(36, 32, 1.75) + `<path d="${starPath(54, 50, 9, 3.5, 4)}" fill="#ffe0b2" stroke-width="2.2"/>`,
    // 連撲：左下一隻被咬死的小怪（打叉的眼睛），狼頭沿著一道虛線弧跳到右邊下一隻怪身上
    wolfChain: `<g transform="translate(-1 34) scale(0.48)"><path d="${GHOST_PATH}" fill="#b39ddb" stroke-width="4"/>
            <path d="M22 23 L29 30 M29 23 L22 30 M35 23 L42 30 M42 23 L35 30" stroke-width="4"/></g>`
        + `<path d="M12 36 Q18 4 30 16" fill="none" stroke="${ICON_OUTLINE}" stroke-width="4.5" stroke-linecap="round"/><path d="M12 36 Q18 4 30 16" fill="none" stroke="#eceff1" stroke-width="2.2" stroke-dasharray="4 3.5" stroke-linecap="round"/>`
        + foe(50, 48, 0.55) + wolfHeadAt(38, 26, 0.9),
    // 熊爪橫掃：熊掌揮出三道弧形爪痕
    bearSwipe: [0, 1, 2].map(i => duoStroke(`M${16 + i * 9} ${60 - i * 2} C${28 + i * 9} ${44 - i * 4} ${42 + i * 5} ${30 - i * 4} ${54 + i * 3} ${12 + i * 5}`, '#fff3e0', 5)).join('') + bearPawAt(15, 17, 0.95),
    // 震地：熊掌往下砸在地上，地面裂開、兩道震波往兩邊擴
    bearQuake: `<ellipse cx="32" cy="52" rx="28" ry="8" fill="#6d4c41"/><path d="M32 52 L22 58 M32 52 L44 59 M32 52 L14 50 M32 52 L52 49" stroke="#3e2723" stroke-width="2.5"/>`
        + duoStroke('M8 40 C4 46 4 52 8 56', '#d7ccc8', 3) + duoStroke('M56 40 C60 46 60 52 56 56', '#d7ccc8', 3) + bearPawAt(32, 30, 1.25),
    // 落橡（聖林）：橡樹冠底下一顆橡實掉下來，砸在怪頭上
    oakAcorn: `<path d="M4 16 C0 8 10 2 18 5 C22 -1 36 -1 40 4 C48 0 62 4 58 13 C62 19 54 23 46 20 C40 25 28 25 22 20 C14 23 2 22 4 16 Z" fill="#558b2f"/>`
        + `<path d="M10 13 C14 9 18 9 22 11 M34 8 C38 5 44 6 46 9" stroke="#8bc34a" stroke-width="2.4"/>${shine(16, 9, 4, 2)}`
        + foe(32, 55, 0.42) + `<path d="${starPath(32, 45, 8, 3.5, 6)}" fill="#fff3c4" stroke-width="1.8"/>`
        + duoStroke('M24 21 L24 27 M40 21 L40 25', '#fff3c4', 2) + acorn(32, 29, 1.0, 15),
    // 掃枝（聖林）：橡樹的一根長滿葉子的粗枝往右下橫掃，掃過的地方一道淡綠弧，兩隻小怪被掃飛
    oakSwing: `<path d="M8 60 C10 46 10 30 8 14 L18 14 C16 30 16 46 20 60 Z" fill="#795548" stroke-width="2.8"/>` + `<circle cx="13" cy="10" r="10" fill="#689f38" stroke-width="2.6"/>`
        + duoStroke(arcD(14, 22, 40, -10, 75), '#c5e1a5', 3.2)
        + `<path d="M16 22 Q36 22 54 34" stroke-width="7"/><path d="M16 22 Q36 22 54 34" stroke="#6d4c41" stroke-width="4"/>`
        + leafAt(38, 24, 11, -40, '#7cb342') + leafAt(48, 30, 11, 20, '#8bc34a') + leafAt(54, 34, 10, 50, '#7cb342') + leafAt(30, 22, 10, 60, '#9ccc65')
        + `<g transform="rotate(30 44 54)">${foe(44, 54, 0.3)}</g>` + `<g transform="rotate(-20 58 50)">${foe(58, 50, 0.26)}</g>`,
    // 枯枝（聖林）：橡樹冠上斷下一根灰褐色的枯枝（斷口發白），正砸在樹下一隻小怪頭上，木屑飛濺
    deadwood: `<circle cx="32" cy="14" r="14" fill="#558b2f" stroke-width="2.8"/><circle cx="20" cy="18" r="9" fill="#689f38" stroke-width="2.4"/><circle cx="44" cy="18" r="9" fill="#689f38" stroke-width="2.4"/>`
        + `<g transform="rotate(30 34 36)"><path d="M18 36 L34 34 L50 37" stroke-width="7"/><path d="M18 36 L34 34 L50 37" stroke="#8d7b6b" stroke-width="4.4"/><path d="M30 34 L35 28" stroke-width="4.4"/><path d="M30 34 L35 28" stroke="#8d7b6b" stroke-width="2.4"/><ellipse cx="50" cy="37" rx="2" ry="3" fill="#efebe9" stroke-width="1.4"/></g>`
        + foe(30, 54, 0.4) + `<path d="${starPath(38, 46, 6, 2.4, 5)}" fill="#fff59d" stroke-width="1.6"/>`
        + [[20, 44, 30], [48, 48, -30], [44, 40, 60]].map(([x, y, r]) => `<rect x="${x - 3}" y="${y - 1}" width="6" height="2.4" transform="rotate(${r} ${x} ${y})" fill="#8d7b6b" stroke-width="1.2"/>`).join(''),
    // 松鼠（聖林）：一隻橘褐色的大尾巴松鼠跳在小怪頭上咬，身後一串跳躍的虛線弧（剛從另一隻頭上跳過來）
    squirrel: foe(46, 48, 0.5) + foe(10, 54, 0.32)
        + `<path d="M12 40 Q22 14 36 26" stroke="#d7ccc8" stroke-width="2.2" stroke-dasharray="3 3"/>`
        + `<g transform="translate(40 22)"><path d="M-6 8 C-20 8 -20 -16 -8 -14 C-2 -13 -4 -6 -9 -7 C-12 -2 -10 4 -3 4 Z" fill="#a1663a" stroke-width="2.4"/><path d="M-13 -11 C-16 -5 -15 2 -8 5 Q-12 -2 -10 -9 Z" fill="#c4894f" stroke="none"/>`
        + `<ellipse cx="2" cy="4" rx="8" ry="7" fill="#b8743f" stroke-width="2.4"/><ellipse cx="9" cy="-4" rx="6" ry="5" fill="#b8743f" stroke-width="2.4"/><path d="M6 -8 L7 -14 L10 -8 Z" fill="#b8743f" stroke-width="2"/>`
        + `<ellipse cx="3" cy="6" rx="4.5" ry="4" fill="#fff3e0" stroke="none"/><circle cx="10" cy="-5" r="1.4" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="14" cy="-2" rx="1.2" ry="1" fill="${ICON_OUTLINE}" stroke="none"/></g>`
        + `<path d="${starPath(56, 36, 5, 2, 5)}" fill="#fff59d" stroke-width="1.4"/>`,
    // 鍬形蟲（聖林）：一隻深褐近黑的亮殼鍬形蟲，頭前一對鹿角形大顎夾住小怪的腳
    stagBeetle: foe(46, 22, 0.5)
        + `<g transform="rotate(-40 26 42)"><path d="M14 34 L8 30 M14 42 L6 42 M14 50 L8 54 M30 34 L34 28 M30 50 L36 54 M30 42 L38 42" stroke-width="2.4"/>`
        + `<ellipse cx="22" cy="42" rx="11" ry="9" fill="#3e2723" stroke-width="2.6"/><path d="M11 42 L33 42" stroke="#1b0f0b" stroke-width="1.6"/><ellipse cx="18" cy="38" rx="4" ry="1.6" fill="#8d6e63" stroke="none"/>`
        + `<ellipse cx="36" cy="42" rx="5" ry="4.5" fill="#4e342e" stroke-width="2.4"/>`
        + `<path d="M39 39 Q50 32 56 36 L53 37 L54 40 Q48 37 40 41 Z" fill="#6d4c41" stroke-width="2"/><path d="M39 45 Q50 52 56 48 L53 47 L54 44 Q48 47 40 43 Z" fill="#6d4c41" stroke-width="2"/></g>`,
    // 林風（聖林）：德魯伊站在橡樹旁（左邊一棵樹），身邊三道淡綠的旋風帶著葉子往外吹，兩隻小怪被吹開
    forestWind: `<path d="M4 60 C6 50 6 40 4 30 L12 30 C10 40 10 50 14 60 Z" fill="#795548" stroke-width="2.4"/><circle cx="8" cy="24" r="9" fill="#689f38" stroke-width="2.4"/>`
        + [0, 120, 240].map(b => duoStroke(arcD(34, 36, 18, b, b + 80), '#dcedc8', 3.2) + duoStroke(arcD(34, 36, 26, b + 40, b + 100), '#dcedc8', 2.4)).join('')
        + leafAt(52, 18, 9, 30, '#9ccc65') + leafAt(50, 56, 9, -30, '#7cb342') + leafAt(22, 12, 8, -60, '#8bc34a')
        + `<g transform="rotate(25 60 30)">${foe(60, 30, 0.24)}</g>` + `<g transform="rotate(-25 58 48)">${foe(58, 48, 0.24)}</g>`,
    // 樹苗（聖林）：地上冒出一棵小樹苗（兩片嫩葉、細莖、一圈翻起的土），旁邊幾點新芽冒出來的閃光
    sapling: `<ellipse cx="30" cy="54" rx="22" ry="6" fill="#5d4037" stroke-width="2.6"/><path d="M14 52 Q18 48 22 52 M38 52 Q42 48 46 52" stroke="#8d6e63" stroke-width="2"/>`
        + `<path d="M30 54 C30 44 31 34 30 24" stroke-width="6"/><path d="M30 54 C30 44 31 34 30 24" stroke="#8bc34a" stroke-width="3.4"/>`
        + leafAt(30, 26, 20, -150, '#7cb342') + leafAt(30, 22, 20, -30, '#9ccc65') + leafAt(30, 38, 12, 20, '#8bc34a')
        + `<circle cx="30" cy="20" r="3" fill="#c5e1a5" stroke-width="1.6"/>` + [[12, 30], [50, 24], [48, 40]].map(([x, y]) => `<path d="${starPath(x, y, 4, 1.5, 4)}" fill="#f1f8e9" stroke-width="1.2"/>`).join(''),
    // 林光（聖林）：一道金白色的光柱從上面照下來（外淡金、內白），落在一隻小怪身上，光柱邊飄著兩片葉子影
    forestLight: `<path d="M22 0 L42 0 L50 52 L14 52 Z" fill="#fff59d" fill-opacity="0.45" stroke="none"/><path d="M27 0 L37 0 L41 52 L23 52 Z" fill="#ffffff" fill-opacity="0.85" stroke="none"/>`
        + `<path d="M22 0 L14 52 M42 0 L50 52" stroke="#ffe082" stroke-width="2"/>`
        + `<ellipse cx="32" cy="54" rx="22" ry="7" fill="#fff9c4" stroke-width="2.4"/>` + foe(32, 46, 0.5)
        + leafAt(10, 18, 9, 40, '#558b2f') + leafAt(52, 26, 9, 150, '#558b2f'),
    // 根脈（稀有，聖林）：左右兩棵橡樹，地面下一條帶米白尖刺的褐色粗根把兩棵連起來，一隻小怪踩在根上被扎
    rootWeb: `<path d="M4 50 C5 40 5 30 4 22 L12 22 C11 30 11 40 14 50 Z" fill="#795548" stroke-width="2.4"/><circle cx="8" cy="16" r="9" fill="#689f38" stroke-width="2.4"/>`
        + `<path d="M50 50 C51 40 51 30 50 22 L58 22 C57 30 57 40 60 50 Z" fill="#795548" stroke-width="2.4"/><circle cx="54" cy="16" r="9" fill="#689f38" stroke-width="2.4"/>`
        + `<path d="M8 52 C22 60 40 46 56 52" stroke-width="8"/><path d="M8 52 C22 60 40 46 56 52" stroke="#6d4c41" stroke-width="5"/><path d="M8 52 C22 60 40 46 56 52" stroke="#a1887f" stroke-width="1.6"/>`
        + [[18, 55, -1], [28, 53, 1], [40, 51, -1], [48, 51, 1]].map(([x, y, s]) => `<path d="M${x - 2.5} ${y} L${x} ${y + s * 7 - 2} L${x + 2.5} ${y} Z" fill="#f1ead6" stroke-width="1.4"/>`).join('')
        + foe(32, 40, 0.38) + `<path d="${starPath(38, 48, 4.5, 1.8, 5)}" fill="#fff59d" stroke-width="1.3"/>`,
    // 紮根（稀有，聖林）：德魯伊（綠斗篷）站著，腳下往四周伸出樹根扎進土裡，頭頂冒出一團橡樹葉冠和兩顆橡實
    rootedSage: `<ellipse cx="32" cy="58" rx="26" ry="5" fill="#5d4037" stroke-width="2.4"/>`
        + `<path d="M32 56 Q20 58 8 62 M32 56 Q44 58 56 62 M32 56 Q24 62 18 64 M32 56 Q40 62 46 64" stroke-width="5"/><path d="M32 56 Q20 58 8 62 M32 56 Q44 58 56 62 M32 56 Q24 62 18 64 M32 56 Q40 62 46 64" stroke="#6d4c41" stroke-width="2.8"/>`
        + `<path d="M22 56 L26 32 Q32 26 38 32 L42 56 Z" fill="#558b2f" stroke-width="2.8"/><circle cx="32" cy="28" r="6" fill="#ffcc80" stroke-width="2.4"/><path d="M26 28 Q32 18 38 28 Q32 24 26 28 Z" fill="#33691e" stroke-width="2"/>`
        + [[20, 14, 8, '#558b2f'], [44, 14, 8, '#558b2f'], [27, 9, 9, '#689f38'], [38, 8, 9, '#689f38'], [32, 14, 8, '#7cb342']].map(([x, y, r, c]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke-width="2.2"/>`).join('')
        + acorn(22, 20, 0.55) + acorn(43, 21, 0.55),
    // 盤根（聖林）：橡樹幹底下伸出一條粗根，貼地爬過去，把正在啃樹的怪攔腰綁兩圈
    oakRoots: `<ellipse cx="32" cy="58" rx="28" ry="4" fill="#5d4037" stroke-width="2.5"/>`
        + `<path d="M40 58 C42 44 42 26 40 4 L56 4 C54 26 54 44 58 58 Z" fill="#795548"/><path d="M45 50 C46 40 46 28 45 12 M51 46 C51 36 52 24 51 10" stroke="#5d4037" stroke-width="2.2"/>`
        + `<path d="M43 20 C44 16 44 12 43 8" stroke="#a1887f" stroke-width="2"/>` + foe(22, 32, 0.62)
        + duoStroke('M42 56 C34 59 22 59 16 55 C11 52 11 48 12 43 Q22 49 32 43', '#8d6e63', 4.5) + duoStroke('M13 35 Q22 41 31 35', '#8d6e63', 3.5)
        + `<path d="M18 46 Q22 47.5 26 46 M18 38 Q22 39.5 25 38" stroke="#bcaaa4" stroke-width="1.4"/>`,
    // 反咬（狼群）：小怪的爪子抓在狼身上（三道爪痕），狼回頭張嘴一口咬住那隻怪的手
    wolfRetort: foe(18, 40, 0.6) + `<path d="M28 34 L40 30" stroke-width="5"/><path d="M28 34 L40 30" stroke="#b39ddb" stroke-width="2.6"/>`
        + wolfHeadAt(46, 36, 1.3) + `<path d="M36 42 L58 42" stroke-width="2.4"/>` + [36, 42, 48, 54].map(x => `<path d="M${x} 42 L${x + 2} 46 L${x + 4} 42 Z" fill="#fff" stroke-width="1.2"/>`).join('')
        + duoStroke('M40 6 L34 16 M46 6 L40 16 M52 6 L46 16', '#ffffff', 2.4),
    // 拖行（狼群）：狼叼著一隻小怪往後甩，小怪身後一道灰白塵土弧線，撞上另一隻小怪冒出星星
    wolfDrag: `<path d="M14 54 Q30 60 48 50" stroke="#8d6e63" stroke-width="8" opacity="0.5"/><path d="M14 54 Q30 60 48 50" stroke="#d7ccc8" stroke-width="3"/>`
        + wolfHeadAt(16, 24, 1.15) + `<g transform="rotate(50 40 40)">${foe(40, 40, 0.42)}</g>` + `<path d="M24 32 L34 36" stroke-width="3.2"/>`
        + foe(56, 54, 0.32) + `<path d="${starPath(50, 44, 6, 2.4, 5)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 相依（狼群）：一隻狼伸舌頭舔德魯伊（兜帽小人）的手，兩人中間冒出兩片嫩葉
    wolfTend: `<path d="M38 62 L42 34 Q50 26 58 34 L62 62 Z" fill="#558b2f" stroke-width="2.6"/><circle cx="50" cy="28" r="7" fill="#ffcc80" stroke-width="2.4"/><path d="M43 28 Q50 16 57 28 Q50 23 43 28 Z" fill="#33691e" stroke-width="2"/>`
        + `<path d="M42 42 L32 46" stroke-width="5"/><path d="M42 42 L32 46" stroke="#ffcc80" stroke-width="2.6"/>`
        + wolfHeadAt(20, 46, 1.15) + `<path d="M22 56 Q28 58 30 50" fill="#f48fb1" stroke-width="1.8"/>`
        + leafAt(22, 18, 11, -40, '#9ccc65') + leafAt(32, 12, 10, 20, '#aed581'),
    // 伏擊（狼群）：一叢長草裡露出一雙發亮的狼眼和兩隻耳朵，前面一隻小怪背對著草叢沒發現
    wolfAmbush: foe(48, 30, 0.48) + wolfHeadAt(20, 42, 1.15, '#78909c')
        + [[2, 20, -0.4, '#558b2f'], [8, 22, -0.2, '#689f38'], [14, 18, 0, '#7cb342'], [20, 20, 0.1, '#689f38'], [26, 18, 0.25, '#7cb342'], [32, 22, 0.4, '#558b2f'], [38, 16, 0.5, '#689f38'], [5, 14, 0.2, '#8bc34a'], [17, 14, -0.2, '#8bc34a'], [29, 14, 0.2, '#8bc34a']]
            .map(([x, h, a, c]) => `<path d="M${x - 3.5} 62 Q${x} ${62 - h * 0.5} ${(x + Math.sin(a) * h).toFixed(1)} ${62 - h} Q${x + 1} ${62 - h * 0.4} ${x + 3.5} 62 Z" fill="${c}" stroke-width="1.8"/>`).join('')
        + `<path d="M32 30 Q38 24 42 26" stroke="#ffd54f" stroke-width="2" stroke-dasharray="2 3"/>`,
    // 碎甲（狼群）：狼頭咬在一面灰色的甲片上，甲片裂成幾塊往外崩，碎片飛出
    wolfJaw: `<path d="M30 10 L56 14 L58 40 L44 56 L26 48 L22 24 Z" fill="#90a4ae" stroke-width="2.8"/><path d="M30 10 L56 14 L52 20 L32 16 Z" fill="#cfd8dc" stroke="none"/>`
        + duoStroke('M40 30 L50 18 M40 30 L54 36 M40 30 L44 48 M40 30 L28 34 M50 18 L55 24', '#eceff1', 2.2)
        + `<path d="M58 46 L62 50 L58 54 L55 50 Z M20 12 L24 10 L24 16 Z" fill="#b0bec5" stroke-width="1.4"/>`
        + wolfHeadAt(18, 44, 1.2),
    // 守望（狼群）：狼擋在德魯伊（兜帽小人）前面，狼身前一面銀白的半月擋光，一道怪的爪擊被擋在外面
    wolfSentinel: `<path d="M44 62 L46 38 Q52 32 58 38 L60 62 Z" fill="#558b2f" stroke-width="2.4"/><circle cx="52" cy="32" r="6" fill="#ffcc80" stroke-width="2.2"/><path d="M46 32 Q52 22 58 32 Q52 28 46 32 Z" fill="#33691e" stroke-width="1.8"/>`
        + wolfHeadAt(32, 44, 1.15)
        + duoStroke(arcD(32, 44, 22, 200, 320), '#eceff1', 3.4)
        + duoStroke('M4 14 L14 26 M10 8 L20 22 M16 4 L24 16', '#ce93d8', 2.4),
    // 銜種（狼群）：狼嘴裡吐出兩顆荊棘種子（淡綠的刺球），飛向一隻小怪
    wolfSeed: wolfHeadAt(18, 42, 1.2) + foe(50, 48, 0.45)
        + `<path d="M26 40 Q36 22 46 30" stroke="#c5e1a5" stroke-width="2.4" stroke-dasharray="3 3.5"/>`
        + `<path d="${starPath(34, 26, 7, 3, 6)}" fill="#dcedc8" stroke-width="1.8"/><path d="${starPath(46, 22, 6, 2.6, 6)}" fill="#dcedc8" stroke-width="1.8"/>`,
    // 狼潮（稀有，狼群）：一排五隻灰白狼頭由左往右衝，後面揚起塵土，右邊兩隻小怪被撞飛
    wolfTide: `<path d="M0 56 Q20 50 40 58" stroke="#a1887f" stroke-width="7" opacity="0.5"/>`
        + wolfHeadAt(10, 18, 0.75, '#cfd8dc') + wolfHeadAt(22, 34, 0.8, '#eceff1') + wolfHeadAt(10, 50, 0.75, '#cfd8dc') + wolfHeadAt(34, 18, 0.7, '#b0bec5') + wolfHeadAt(34, 50, 0.7, '#b0bec5')
        + duoStroke('M42 34 L48 34 M42 26 L46 26 M42 42 L46 42', '#eceff1', 2)
        + `<g transform="rotate(35 54 20)">${foe(54, 20, 0.3)}</g>` + `<g transform="rotate(-30 56 50)">${foe(56, 50, 0.3)}</g>`,
    // 影狼（稀有，狼群）：一隻灰狼頭，後面疊著一隻深灰藍、半透明的影子狼頭，兩隻一起咬一隻小怪
    wolfShade: wolfHeadAt(26, 26, 1.25, '#37474f', '#80deea') + `<g opacity="0.55">${wolfHeadAt(26, 26, 1.25, '#263238', '#80deea')}</g>`
        + wolfHeadAt(18, 38, 1.15) + foe(50, 50, 0.45)
        + duoStroke('M34 46 L42 48 M38 34 L46 40', '#ffffff', 2),
    // 撲倒（狼群）：狼頭從上面撲下來，怪被撲倒在地上、頭上轉著星星
    wolfTrip: `<ellipse cx="28" cy="58" rx="24" ry="4" fill="#5d4037" stroke-width="2.5"/><g transform="rotate(-80 24 46)">${foe(24, 46, 0.62)}</g>`
        + duoStroke('M38 50 C42 48 46 50 48 54', '#d7ccc8', 2) + wolfHeadAt(42, 24, 1.45) + dazeStars([[8, 30, 5], [22, 26, 4], [12, 18, 3.5]]),
    // 獵物（狼群）：怪頭上一顆淡金的狼爪印，旁邊一隻狼盯著牠
    wolfMark: `<circle cx="28" cy="16" r="13" fill="#fff8e1" opacity="0.5" stroke="none"/>` + pawPrintAt(28, 17, 1.25, '#ffe082') + foe(28, 44, 0.62)
        + wolfHeadAt(52, 50, 0.85) + duoStroke('M44 44 L38 40', '#ffe082', 2),
    // 餓狼（狼群）：一張狼嘴把殘血的小怪整隻咬住
    hungryWolf: wolfHeadAt(18, 22, 1.35) + foe(42, 44, 0.5)
        + `<path d="M24 32 C30 28 54 28 60 32" stroke-width="6"/><path d="M24 32 C30 28 54 28 60 32" stroke="#90a4ae" stroke-width="3"/>`
        + `<path d="M24 58 C30 62 54 62 60 58" stroke-width="6"/><path d="M24 58 C30 62 54 62 60 58" stroke="#90a4ae" stroke-width="3"/>`
        + [30, 37, 44, 51].map(t => `<path d="M${t - 3} 31 L${t} 39 L${t + 3} 31 Z" fill="#fafafa" stroke-width="1.8"/><path d="M${t - 3} 59 L${t} 51 L${t + 3} 59 Z" fill="#fafafa" stroke-width="1.8"/>`).join(''),
    // 蜂蜜（巨熊）：滿出來往下滴的蜂蜜罐，熊掌伸進罐口撈
    bearHoney: `<path d="M18 26 C6 32 7 52 20 58 L44 58 C57 52 58 32 46 26 Z" fill="#a1887f"/>`
        + `<path d="M14 42 C26 46 38 46 50 42" stroke="#6d4c41" stroke-width="3"/><rect x="15" y="19" width="34" height="8" rx="3" fill="#8d6e63"/>`
        + `<path d="M16 21 C21 15 43 15 48 21 C48 25 45 24 44 30 C43 35 39 35 39 29 C38 25 31 26 29 27 C27 28 26 36 22 36 C18 36 19 27 16 25 Z" fill="#ffb300"/>`
        + `${shine(24, 19, 3.5, 1.6, -10)}${shine(13, 36, 2, 5, 15)}`
        + `<g transform="rotate(-25 46 12)">${bearPawAt(46, 12, 0.72)}</g>`,
    // 蜂群（巨熊）：一隻小怪被五隻蜜蜂圍著叮（金黃身體、深色條紋、透明翅膀、尾刺），蜂群後面拖著虛線飛行軌跡，左下一隻熊掌
    // 滾木（巨熊）：一根帶樹皮的圓木（端面一圈圈年輪）往右下滾，後面拖兩道塵土線，前面一隻小怪被撞飛
    bearLog: duoStroke('M4 22 L16 30 M2 34 L12 40', '#d7ccc8', 2.2)
        + `<g transform="rotate(32 30 36)"><rect x="12" y="26" width="34" height="20" rx="2" fill="#6d4c41" stroke-width="3"/>`
        + `<path d="M12 31 Q29 29 46 31 M12 37 Q29 39 46 37 M12 42 Q29 40 46 42" stroke="#3e2723" stroke-width="1.6"/>`
        + `<ellipse cx="46" cy="36" rx="6" ry="10" fill="#d7b98e" stroke-width="2.6"/><ellipse cx="46" cy="36" rx="3.4" ry="6" stroke="#a1887f" stroke-width="1.4"/><ellipse cx="46" cy="36" rx="1.2" ry="2.4" stroke="#a1887f" stroke-width="1.2"/></g>`
        + `<g transform="rotate(30 56 14)">${foe(56, 14, 0.32)}</g>` + `<path d="${starPath(48, 22, 5, 2, 5)}" fill="#fff59d" stroke-width="1.4"/>`,
    // 咬住（巨熊）：熊頭張大嘴從右邊咬住一隻小怪，上下兩排白牙嵌進怪身上，旁邊一個「×2」般的咬痕
    bearMaul: foe(20, 38, 0.6)
        + `<path d="M30 22 Q52 6 62 22 L60 30 Q50 22 36 30 Z" fill="#8d6e63" stroke-width="2.8"/><path d="M30 52 Q52 66 62 48 L60 42 Q50 50 36 44 Z" fill="#8d6e63" stroke-width="2.8"/>`
        + [[36, 30, 1], [42, 27, 1], [48, 26, 1], [54, 27, 1], [36, 44, -1], [42, 47, -1], [48, 48, -1], [54, 46, -1]].map(([x, y, d], i) => `<path d="M${x - 2.6} ${y} L${x} ${y + d * (i % 4 === 0 ? 8 : 5)} L${x + 2.6} ${y} Z" fill="#fff8e1" stroke-width="1.4"/>`).join('')
        + `<circle cx="56" cy="16" r="2" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="62" cy="26" rx="2.6" ry="2" fill="${ICON_OUTLINE}" stroke="none"/>`,
    // 磨爪（巨熊）：一隻熊掌的三根爪在一塊磨刀石上磨，爪尖發白光、迸出火星
    bearWhet: `<path d="M6 50 L58 44 L60 54 L8 60 Z" fill="#90a4ae" stroke-width="3"/><path d="M8 52 L58 46" stroke="#cfd8dc" stroke-width="2"/>`
        + `<g transform="rotate(200 30 20)">${bearPawAt(30, 20, 1.1)}</g>`
        + [24, 31, 38].map(x => `<path d="M${x} 32 Q${x + 4} 40 ${x + 1} 46" stroke-width="5"/><path d="M${x} 32 Q${x + 4} 40 ${x + 1} 46" stroke="#fff8e1" stroke-width="2.6"/>`).join('')
        + [[46, 38, 3.5], [52, 34, 2.6], [16, 40, 2.6]].map(([x, y, r]) => `<path d="${starPath(x, y, r * 1.4, r * 0.5, 4)}" fill="#fff59d" stroke-width="1.2"/>`).join(''),
    // 泥浴（巨熊）：熊頭泡在一灘泥巴裡，身上糊著一塊塊深褐的泥、泥點往上濺
    bearMud: `<ellipse cx="32" cy="52" rx="28" ry="9" fill="#5d4037" stroke-width="3"/><ellipse cx="24" cy="50" rx="8" ry="2" fill="#8d6e63" stroke="none"/>`
        + bearHeadAt(32, 34, 1.15)
        + [[22, 26, 5, 3.5], [40, 22, 4, 3], [44, 38, 5, 3.5], [18, 40, 4, 3]].map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#5d4037" stroke-width="1.6"/>`).join('')
        + [[8, 34, 3], [58, 30, 3], [12, 18, 2.4], [54, 14, 2.4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#6d4c41" stroke-width="1.4"/>`).join(''),
    // 同心（巨熊）：左邊大熊掌（化身的你）和右邊小熊掌同時拍下，兩掌之間一道金色的連結弧
    bearEcho: duoStroke('M20 22 Q32 6 46 24', '#ffe082', 2.6)
        + bearPawAt(18, 38, 1.15) + bearPawAt(48, 42, 0.8)
        + `<ellipse cx="18" cy="58" rx="16" ry="4" stroke="#ffe082" stroke-width="2.4"/><ellipse cx="48" cy="58" rx="12" ry="3.2" stroke="#ffe082" stroke-width="2.2"/>`,
    // 掌印（巨熊）：小怪身上印著一個熊掌印，一顆荊棘種子砸下來，掌印炸開一圈土
    pawMark: foe(32, 40, 0.72)
        + `<g transform="translate(32 42) scale(0.9)"><ellipse cx="0" cy="3" rx="6" ry="5" fill="#6d4c41" stroke="#ffe0b2" stroke-width="1.6"/>${[[-6.5, -3.5], [-2.4, -7], [2.4, -7], [6.5, -3.5]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.2" ry="2.8" fill="#6d4c41" stroke="#ffe0b2" stroke-width="1.4"/>`).join('')}</g>`
        + burrAt(50, 12, 0.7) + duoStroke('M46 18 L40 28', '#c5e1a5', 2)
        + duoStroke('M14 30 L8 26 M50 32 L57 28 M18 54 L10 58 M46 56 L54 60', '#a1887f', 2.2),
    // 撈魚（巨熊）：熊掌從水裡撈起一條銀藍色的魚往上甩，水花四濺
    bearSalmon: `<path d="M2 50 Q12 44 22 50 T42 50 T62 50 L62 64 L2 64 Z" fill="#4fc3f7" stroke-width="2.6"/><path d="M6 54 Q14 50 22 54" stroke="#e1f5fe" stroke-width="1.8"/>`
        + `<g transform="rotate(-150 20 42)">${bearPawAt(20, 42, 0.8)}</g>`
        + `<g transform="rotate(-35 42 22)"><path d="M26 22 L32 16 L32 28 Z" fill="#4db6ac" stroke-width="2"/><path d="M30 22 C36 12 52 12 58 22 C52 30 36 30 30 22 Z" fill="#cfd8dc" stroke-width="2.6"/>`
        + `<path d="M31 21 C37 14 51 14 57 21 Q44 19 31 21 Z" fill="#26a69a" stroke="none"/><path d="M38 25 Q46 27 54 24" stroke="#ffffff" stroke-width="1.8"/><circle cx="52" cy="20" r="2" fill="#ffffff" stroke-width="1.2"/></g>`
        + [[12, 36, 2.6], [30, 38, 2.2], [8, 44, 2], [36, 44, 2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#b3e5fc" stroke-width="1.2"/>`).join(''),
    // 巨熊（稀有，巨熊）：一隻大熊頭，周圍一整圈拍擊的白色衝擊弧，四邊各一隻小怪被拍開
    bearGiant: [0, 90, 180, 270].map(b => duoStroke(arcD(32, 34, 27, b + 15, b + 75), '#fff3e0', 3.4)).join('')
        + foe(6, 8, 0.26) + foe(58, 8, 0.26) + foe(6, 60, 0.26) + foe(58, 60, 0.26)
        + bearHeadAt(32, 36, 1.45),
    // 荊甲（稀有，巨熊）：熊頭外面圍著一圈帶米白尖刺的綠色荊棘藤，一隻小怪的爪子打上來被刺扎中
    bearThorns: bearHeadAt(30, 36, 1.2)
        + duoStroke(arcD(30, 36, 22, 170, 370), '#6b7d2c', 4)
        + [180, 210, 240, 270, 300, 330, 360].map(a => { const r = a * Math.PI / 180, x = 30 + Math.cos(r) * 22, y = 36 + Math.sin(r) * 22, c = Math.cos(r), s = Math.sin(r); return `<path d="M${(x - s * 2.4).toFixed(1)} ${(y + c * 2.4).toFixed(1)} L${(x + c * 9).toFixed(1)} ${(y + s * 9).toFixed(1)} L${(x + s * 2.4).toFixed(1)} ${(y - c * 2.4).toFixed(1)} Z" fill="#f1ead6" stroke-width="1.6"/>`; }).join('')
        + foe(56, 54, 0.3) + `<path d="${starPath(50, 40, 5, 2, 5)}" fill="#fff59d" stroke-width="1.4"/>`,
    bearBees: foe(34, 36, 0.62)
        + `<path d="M8 26 C12 14 22 10 30 12 M52 50 C60 44 60 34 56 26" stroke="#fff3c4" stroke-width="1.8" stroke-dasharray="2.5 3"/>`
        + [[20, 22, 20], [46, 14, -15], [54, 34, 70], [16, 44, -60], [44, 52, 30]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})">`
            + `<ellipse cx="-1" cy="-4.5" rx="3.6" ry="2.4" fill="#ffffff" fill-opacity="0.85" stroke-width="1.2" transform="rotate(-25 -1 -4.5)"/><ellipse cx="2" cy="-4.5" rx="3.6" ry="2.4" fill="#ffffff" fill-opacity="0.85" stroke-width="1.2" transform="rotate(25 2 -4.5)"/>`
            + `<path d="M-6 0 L-8.5 0" stroke-width="1.8"/><ellipse cx="0" cy="0" rx="6" ry="4" fill="#ffd54f" stroke-width="1.8"/>`
            + `<path d="M-2 -3.6 L-2 3.6 M1.6 -3.9 L1.6 3.9" stroke="#3e2723" stroke-width="1.8"/></g>`).join('')
        + `<g transform="rotate(-20 12 56)">${bearPawAt(12, 56, 0.55)}</g>`,
    // 擲石（巨熊）：左下一隻熊掌往上甩，一塊灰色大石頭（暗面、亮邊、裂紋、青苔）沿虛線弧飛到右下，砸在兩隻小怪中間，塵土和碎石往外噴
    bearBoulder: foe(42, 54, 0.36) + foe(60, 50, 0.34)
        + `<path d="M14 40 Q22 6 48 22" stroke="#d7ccc8" stroke-width="2.6" stroke-dasharray="4 4"/>`
        + bearPawAt(12, 50, 0.72)
        + `<g transform="translate(48 30)"><path d="M11 0 L8 7 L1 10.5 L-6 9 L-11 2 L-9 -6 L-3 -11 L5.5 -9 Z" fill="#9e9e9e" stroke-width="2.4"/>`
        + `<path d="M11 0 L8 7 L1 10.5 L-6 9 Q1 3 11 0 Z" fill="#616161" stroke="none"/><path d="M-9 -4.5 L-3 -9.5 L5 -8" stroke="#e0e0e0" stroke-width="1.8"/>`
        + `<ellipse cx="-4" cy="-1" rx="3" ry="1.8" fill="#7cb342" stroke="none"/><path d="M1 -6 L3 -1 L0 3 M3 -1 L7 1" stroke="#424242" stroke-width="1.3"/></g>`
        + duoStroke('M42 44 L38 40 M52 44 L54 39 M47 46 L47 41', '#d7ccc8', 2)
        + [[36, 46, 2.2], [57, 43, 2], [50, 40, 1.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#9e9e9e" stroke-width="1.3"/>`).join(''),
    // 熊抱（巨熊）：一隻熊掌從上面按住怪的頭，怪被壓扁、轉著星星
    bearHug: `<ellipse cx="32" cy="58" rx="22" ry="4" fill="#5d4037" stroke-width="2.5"/><g transform="translate(0 8) scale(1 0.86)">${foe(32, 48, 0.72)}</g>`
        + `<g transform="rotate(180 32 20)">${bearPawAt(32, 20, 1.25)}</g>` + [22, 29, 35, 42].map(x => `<path d="M${x - 1.8} 30 Q${x} 36 ${x + 1.2} 37 Q${x + 1} 33 ${x + 1.8} 30 Z" fill="#f5f0e6" stroke-width="1.4"/>`).join('')
        + dazeStars([[8, 40, 4.5], [56, 40, 4.5]]),
    // 冬眠（巨熊）：熊閉著眼趴著睡，頭上冒 Z
    bearSleep: `<ellipse cx="28" cy="52" rx="24" ry="9" fill="#795548"/><circle cx="12" cy="30" r="6" fill="#8d6e63"/><circle cx="36" cy="30" r="6" fill="#8d6e63"/>`
        + `<circle cx="24" cy="40" r="15" fill="#8d6e63"/><ellipse cx="24" cy="47" rx="7" ry="5" fill="#d7ccc8"/><ellipse cx="24" cy="45" rx="2.6" ry="2" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<path d="M15 38 Q18 41 21 38 M27 38 Q30 41 33 38" stroke-width="2.2"/>${shine(18, 32, 4, 2.2)}`
        + duoStroke('M40 22 L48 22 L40 30 L48 30', '#e8eaf6', 2.4) + duoStroke('M50 8 L58 8 L50 16 L58 16', '#e8eaf6', 2.4),
    // 龍捲箭：一道青色龍捲由下往上張開成漏斗、一圈圈風帶，中心插著一支箭頭朝下的箭（龍捲的芯），底下一圈揚起的塵土、旁邊兩塊捲起的碎石
    tornadoArrow: `<ellipse cx="32" cy="56" rx="17" ry="5" fill="#a1887f" stroke-width="2.4"/>`
        + `<path d="M30 56 C27 50 31 45 26 39 C19 31 11 23 5 12 L59 12 C54 22 47 30 42 37 C37 44 39 50 34 56 Z" fill="#b2ebf2" stroke-width="2.8"/>`
        + `<ellipse cx="32" cy="12" rx="27" ry="5.5" fill="#80deea" stroke-width="2.6"/>`
        + `<path d="M9 19 C20 26 40 27 52 20 M16 29 C24 34 38 34 46 29 M23 38 C28 42 36 42 41 38 M27 47 C30 49 34 49 37 47" stroke="#26a69a" stroke-width="2.8" fill="none"/>`
        + `<path d="M14 24 C24 29 34 29 40 27 M21 33 C27 37 33 37 37 35" stroke="#e0f7fa" stroke-width="2" fill="none"/>`
        + arrow(32, 4, 32, 57, STEEL, '#80deea', 0.9)
        + duoStroke('M60 30 C56 34 52 34 50 31 M3 34 C7 38 11 38 13 35', '#b2ebf2', 2.4)
        + `<rect x="8" y="34" width="6" height="4.5" fill="#6d4c41" stroke-width="1.8" transform="rotate(25 11 36)"/><rect x="50" y="24" width="6" height="4.5" fill="#6d4c41" stroke-width="1.8" transform="rotate(-20 53 26)"/>`
        + shine(17, 15, 6, 2.2, -10),

    // 連環爆破：兩個捕獸夾一前一後炸開，中間一道火花把它們連起來
    chainTrap: smallTrap(16, 46, 0.8) + smallTrap(48, 22, 0.8)
        + `<path d="${starPath(16, 40, 13, 6, 8)}" fill="#ffb300" opacity="0.9"/><path d="${starPath(48, 16, 13, 6, 8)}" fill="#ffb300" opacity="0.9"/>`
        + duoStroke('M22 36 L28 32 L30 36 L42 26', '#ffe082', 2.5),
    // ---- 刺客的卡（rogue.js）----
    // 淬毒：一把飛刀刀身泡過綠毒，刀尖往下滴兩滴
    venomKnife: placeAt(8, 56, -40, throwKnifeL(50)) + `<path d="M26 40 L44 25 L48 30 L30 45 Z" fill="#76ff03" opacity="0.75" stroke="none"/>`
        + `${[[36, 44, 1], [46, 50, 0.8]].map(([x, y, s]) => `<path d="M${x} ${y - 7 * s} C${x + 5 * s} ${y} ${x + 5 * s} ${y + 5 * s} ${x} ${y + 6 * s} C${x - 5 * s} ${y + 5 * s} ${x - 5 * s} ${y} ${x} ${y - 7 * s} Z" fill="#76ff03" stroke-width="2"/>`).join('')}`,
    // 毒爆：一顆鼓到極限的綠毒泡爆開，鋸齒狀的爆光、毒液往外噴成水滴
    toxicBurst: `<path d="${starPath(32, 32, 29, 16, 10)}" fill="#c6ff00" stroke-width="2.5"/><circle cx="32" cy="32" r="13" fill="#7cb342"/>${shine(27, 26, 4, 2.5)}`
        + [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 + 0.5, x = 32 + Math.cos(a) * 26, y = 32 + Math.sin(a) * 26, dx = Math.cos(a), dy = Math.sin(a);
            return `<path d="M${(x - dx * 7).toFixed(1)} ${(y - dy * 7).toFixed(1)} Q${(x + dy * 4).toFixed(1)} ${(y - dx * 4).toFixed(1)} ${(x + dx * 3).toFixed(1)} ${(y + dy * 3).toFixed(1)} Q${(x - dy * 4).toFixed(1)} ${(y + dx * 4).toFixed(1)} ${(x - dx * 7).toFixed(1)} ${(y - dy * 7).toFixed(1)} Z" fill="#76ff03" stroke-width="2"/>`; }).join(''),
    // 畫地為牢：地上一圈毒跡，沿著圈長出一根根毒綠柵欄，牢裡關著一隻怪
    cage: `<ellipse cx="32" cy="50" rx="25" ry="9" stroke-width="7"/><ellipse cx="32" cy="50" rx="25" ry="9" stroke="#76ff03" stroke-width="3.5"/>`
        + [[16, 44], [48, 44], [32, 41]].map(([x, y]) => duoStroke(`M${x} ${y} L${x} ${y - 28}`, '#9ccc65', 3)).join('')
        + foe(32, 36, 0.45, '#a1887f')
        + [[9, 50], [55, 50], [22, 57], [42, 57]].map(([x, y]) => duoStroke(`M${x} ${y} L${x} ${y - 32}`, '#9ccc65', 3)).join('')
        + `<ellipse cx="32" cy="20" rx="24" ry="7" stroke-width="7"/><ellipse cx="32" cy="20" rx="24" ry="7" stroke="#9ccc65" stroke-width="3"/>`,
    // 易筋經：一卷攤開的經書（兩根木軸、金色軸頭、黃紙上直排的經文），下面三顆綠色的氣往上飄
    sutra: [[10, 4], [54, 4]].map(([x]) => `<rect x="${x - 4}" y="8" width="8" height="38" rx="2" fill="#8d6e63" stroke-width="2.6"/><circle cx="${x}" cy="7" r="3.2" fill="#ffca28" stroke-width="2"/><circle cx="${x}" cy="47" r="3.2" fill="#ffca28" stroke-width="2"/>`).join('')
        + `<rect x="14" y="11" width="36" height="32" fill="#fff3c4" stroke-width="2.6"/>`
        + [20, 27, 34, 41].map(x => `<path d="M${x + 1} 16 L${x + 1} 21 M${x + 1} 24 L${x + 1} 29 M${x + 1} 32 L${x + 1} 37" stroke="#6d4c41" stroke-width="2.2"/>`).join('')
        + [[22, 56], [32, 60], [42, 55]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="#a5d6a7" stroke-width="1.8"/>`).join(''),
    // 震腳：武僧一條腿（橘褲管、白綁腿）重重踩下去，黑布鞋白鞋底，底下的地面裂開、兩邊塵土往外推，兩隻小怪被震得彈起來
    stomp: `<path d="M4 50 L60 50" stroke-width="5"/><path d="M4 50 L60 50" stroke="#8d6e63" stroke-width="2.5"/>`
        + `<path d="M24 54 L18 62 M40 54 L46 62 M32 55 L32 63" stroke-width="2.6"/>`
        + `<path d="M4 46 C8 38 13 36 17 40 M60 46 C56 38 51 36 47 40" stroke-width="6"/><path d="M4 46 C8 38 13 36 17 40 M60 46 C56 38 51 36 47 40" stroke="#d7ccc8" stroke-width="3"/>`
        + duoStroke('M15 4 L15 16 M49 4 L49 16', '#d7ccc8', 2)
        + `<path d="M21 0 L41 0 L39 22 L25 22 Z" fill="#ffa726"/>`
        + `<path d="M25 22 L39 22 L38 34 L26 34 Z" fill="#fff3e0"/><path d="M25.5 26 L38.5 24 M25.8 30 L38.2 28" stroke-width="1.8"/>`
        + `<path d="M25 34 L38 34 C46 34 52 37 52 42 L52 45 L20 45 L20 39 C20 36 22 34 25 34 Z" fill="#4e342e"/>${shine(42, 37, 3, 1.4, 15)}`
        + `<path d="M20 45 L52 45 L52 48 L20 48 Z" fill="#efebe9" stroke-width="2"/>`
        + foe(8, 24, 0.26) + foe(56, 24, 0.26),
    // 旋風腿：竹青殘影從腰下往右側踢出一條腿（腿尖一隻大布鞋），身後一道繞了大半圈的弧光，左上右下兩隻小怪被踢中
    imageKick: whirlArc(30, 42, 25, 120, 345, '#f1f8e9', 4) + monkTint(26, 36, 1.3, 0.9)
        + duoStroke('M30 50 L50 45', IMAGE_ROBE, 6)
        + placeAt(51, 45, -14, `<g transform="scale(1.35)"><path d="M-5 -4 L4 -4 C9 -4 10 -1 10 1.5 C10 4 8 4.5 5 4.5 L-5 4.5 Z" fill="#f1f8e9" stroke-width="1.8"/><path d="M-4 3 L7 3" stroke="#8baf6b" stroke-width="1.8"/></g>`)
        + foe(8, 12, 0.28) + `<path d="${starPath(14, 19, 4.5, 2, 6)}" fill="#f1f8e9" stroke-width="1.5"/>`
        + foe(54, 22, 0.28) + `<path d="${starPath(52, 32, 4.5, 2, 6)}" fill="#f1f8e9" stroke-width="1.5"/>`,
    // 無影分身：三個實心的竹青分身排在武僧身後，跟著一起出拳
    shadowClones: [[12, 50], [22, 41], [32, 32]].map(([x, y]) => monkTint(x, y, 1.05, 1, CLONE_ROBE) + `<g transform="rotate(90 ${x + 12} ${y - 3})">${fistAt(x + 12, y - 3, 0.22, 1, IMAGE_ROBE)}</g>`).join('')
        + monkAt(45, 23, 1.15) + `<g transform="rotate(90 58 20)">${fistAt(58, 20, 0.26)}</g>`,
    // 龍拳：拳頭外面纏著一條金橘色的龍身，龍頭在拳前
    dragonFist: fistAt(30, 36, 0.62) + duoStroke('M6 54 C2 38 18 28 30 34 C42 40 56 30 50 14', '#ffb74d', 4.5)
        + `<path d="M44 10 L58 6 L54 18 Z" fill="#ffb74d" stroke-width="2.5"/><circle cx="52" cy="11" r="1.6" fill="${ICON_OUTLINE}" stroke="none"/>`,
    // 不壞金身：一尊盤坐的金身，頭後一圈放光的光輪，底下石台
    diamondBody: `<circle cx="32" cy="24" r="22" fill="#fff8e1" opacity="0.55" stroke="none"/>`
        + `<path d="${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `M${(32 + Math.cos(a) * 17).toFixed(1)} ${(24 + Math.sin(a) * 17).toFixed(1)} L${(32 + Math.cos(a) * 26).toFixed(1)} ${(24 + Math.sin(a) * 26).toFixed(1)}`; }).join(' ')}" stroke="#ffd54f" stroke-width="2.5"/>`
        + `<circle cx="32" cy="24" r="14" stroke="#ffd54f" stroke-width="3"/>`
        + `<rect x="10" y="52" width="44" height="9" rx="2" fill="#8d6e63"/><path d="M14 56.5 L50 56.5" stroke="#6d4c41" stroke-width="2"/>`
        + `<path d="M12 52 C12 40 21 35 32 35 C43 35 52 40 52 52 Z" fill="#ffca28"/><path d="M22 46 C26 49 38 49 42 46" stroke="#b07a18" stroke-width="2.5"/>`
        + `<circle cx="32" cy="24" r="9" fill="#ffd54f"/><path d="M27 24 Q28.5 25.5 30 24 M34 24 Q35.5 25.5 37 24" stroke-width="1.8"/><circle cx="32" cy="14.5" r="2.4" fill="#ffd54f" stroke-width="2"/>`
        + shine(27, 20, 2.5, 1.6) + shine(20, 44, 3, 2),
    // 爆勁：氣功掌到了盡頭往下一拍，一圈青色氣浪和祥雲往外翻
    qiBurst: `<circle cx="32" cy="32" r="27" fill="#80deea" opacity="0.3" stroke="none"/>` + duoStroke('M59 32 A27 27 0 1 1 59 31.99', '#80deea', 3.5)
        + [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 + 0.5; return cloudCurl(32 + Math.cos(a) * 27, 32 + Math.sin(a) * 27, 5, a, i % 2 ? 1 : -1, '#e0f7fa', 2.2); }).join('')
        + qiPalm(32, 34, 0.82, 0),
    // 不滅眷屬：棺木打開，一個紫色眷屬往上站起來
    undyingThrall: `<path d="M18 30 L46 30 L50 40 L44 62 L20 62 L14 40 Z" fill="#5d4037"/><path d="M22 36 L42 36" stroke="#3e2723" stroke-width="2.5"/>`
        + ghostAt(32, 22, 0.62, '#ce93d8') + duoStroke('M54 30 L54 10 M48 16 L54 10 L60 16', '#b388ff', 2.6),
    // 無償血祭：金色高腳杯裝滿夜紫色的血，滿到溢出來
    freeBlood: `<path d="M14 10 L50 10 C50 28 42 36 32 36 C22 36 14 28 14 10 Z" fill="#ffca28"/><path d="M17 14 L47 14 C46 26 40 32 32 32 C24 32 18 26 17 14 Z" fill="#7c4dff" stroke-width="2.2"/>`
        + `<path d="M30 36 L34 36 L34 50 L30 50 Z" fill="#ffca28"/><path d="M20 56 C20 50 44 50 44 56 Z" fill="#ffca28"/>`
        + `<path d="M48 14 C52 18 52 22 50 24 C48 26 46 24 47 21 C47 19 49 18 48 14 Z" fill="#7c4dff" stroke-width="1.8"/>${shine(22, 18, 3, 1.6)}`,
    // ---- 吸血鬼（vampire.js）的流派卡 ----
    // 血影：左邊一個半透明、虛線描邊的吸血鬼剪影站在一圈血爆裡，頭上三顆血滴（還剩幾炸）；本人在右邊往外走，中間兩道速度線
    // 血盾（血魔法）：吸血鬼披風人影外面一層淡紫六角護殼，一隻怪的爪子打在殼上被彈開，殼上兩顆紫血珠
    bmWard: vampCapeAt(32, 38, 1.05, '#7e57c2')
        + `<path d="M32 4 L56 17 L56 45 L32 58 L8 45 L8 17 Z" fill="#7c4dff" fill-opacity="0.18" stroke-width="5"/><path d="M32 4 L56 17 L56 45 L32 58 L8 45 L8 17 Z" stroke="#b388ff" stroke-width="2.6"/>`
        + `<path d="M14 18 Q20 10 28 8" stroke="#ede7f6" stroke-width="2"/>`
        + duoStroke('M60 22 L52 28 M62 30 L54 33 M60 38 L53 38', '#ce93d8', 2.2)
        + [[24, 6], [40, 6]].map(([x, y]) => `<path d="M${x} ${y - 5} Q${x + 3.6} ${y} ${x} ${y + 3.2} Q${x - 3.6} ${y} ${x} ${y - 5} Z" fill="#7c4dff" stroke-width="1.8"/>`).join(''),
    // 血矛（血魔法）：一根結晶的血矛（深紫長桿、白亮矛尖）斜斜刺穿一排兩隻小怪
    bmLance: foe(30, 34, 0.42) + foe(46, 20, 0.36)
        + `<path d="M4 60 L50 14" stroke-width="8"/><path d="M4 60 L50 14" stroke="#4527a0" stroke-width="5"/><path d="M6 56 L48 14" stroke="#b388ff" stroke-width="1.8"/>`
        + `<path d="M62 2 L44 12 L48 16 L52 20 Z" fill="#ede7f6" stroke-width="2.2"/>`,
    // 血步（血魔法）：一排紫血的尖頭靴腳印走過去，最後一個被一隻小怪踩到，炸開一圈紫光
    bmStride: [[8, 56, -30], [20, 46, -30], [30, 38, -30]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M9 0 Q6 -4 -1 -3.4 L-1 3.4 Q6 4 9 0 Z" fill="#512da8" stroke-width="1.6"/><ellipse cx="-6" cy="0" rx="3" ry="3" fill="#512da8" stroke-width="1.6"/></g>`).join('')
        + `<circle cx="46" cy="30" r="15" fill="#7c4dff" fill-opacity="0.25" stroke-width="2"/>` + `<path d="${starPath(46, 30, 13, 5, 8)}" fill="#b388ff" stroke-width="2"/>` + foe(48, 22, 0.36),
    // 血陣（血魔法）：地上一圈紫色的法陣（兩圈環、六芒星），吸血鬼人影站在中間，陣裡一隻小怪被割一刀
    bmCircle: `<ellipse cx="32" cy="46" rx="29" ry="15" fill="#311b92" fill-opacity="0.35" stroke="#b388ff" stroke-width="2.6"/><ellipse cx="32" cy="46" rx="23" ry="11.5" stroke="#7c4dff" stroke-width="2"/>`
        + `<path d="M32 34.5 L52 52 L12 52 Z M32 57.5 L12 40 L52 40 Z" stroke="#9575cd" stroke-width="1.8"/>`
        + vampCapeAt(26, 30, 0.8, '#7e57c2') + foe(50, 34, 0.32) + duoStroke('M44 26 L56 40', '#ede7f6', 2),
    // 血針（血魔法）：一隻月牙飛刃打中怪的瞬間，旁邊一圈四根紫色結晶針指向外面，正要射出去
    bmNeedle: foe(46, 40, 0.5) + `<path d="M28 28 A10 10 0 1 0 38 38 A7 7 0 1 1 28 28 Z" fill="#7c4dff" stroke-width="2"/>`
        + [[16, 14, 225], [8, 30, 180], [16, 46, 135], [28, 54, 100]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M9 0 L-6 -2.4 L-8 0 L-6 2.4 Z" fill="#9575cd" stroke-width="1.6"/><path d="M9 0 L3 -1 L3 1 Z" fill="#ede7f6" stroke="none"/></g>`).join(''),
    // 血漲（血魔法）：中間一滴紫血，外面一小一大兩圈血爆環，大的是虛線，四個角的箭頭往外推，環上卡著三隻小怪
    bmSwell: `<circle cx="32" cy="32" r="28" stroke="#b388ff" stroke-width="2.6" stroke-dasharray="6 5"/><circle cx="32" cy="32" r="16" fill="#7c4dff" fill-opacity="0.25" stroke-width="4.5"/><circle cx="32" cy="32" r="16" stroke="#7c4dff" stroke-width="2.4"/>`
        + `<path d="M32 22 Q37 29 36.5 33 A4.5 4.5 0 0 1 27.5 33 Q27 29 32 22 Z" fill="#7c4dff" stroke-width="2"/><ellipse cx="30.4" cy="32" rx="1.2" ry="2" fill="#ede7f6" stroke="none"/>`
        + [[45, 19, 45], [45, 45, 135], [19, 45, 225], [19, 19, 315]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M-3 4 L0 -4 L3 4" stroke-width="4.5"/><path d="M-3 4 L0 -4 L3 4" stroke="#ede7f6" stroke-width="2"/></g>`).join('')
        + foe(32, 8, 0.24) + foe(56, 34, 0.24) + foe(9, 36, 0.24),
    // 血鏡（血魔法）：吸血鬼人影被爪子抓了一下，一串紫色鏡面碎片從他身上飛回去，扎在打他的小怪身上
    bmMirror: vampCapeAt(16, 38, 0.95, '#7e57c2') + foe(50, 36, 0.5)
        + duoStroke('M26 24 L34 32 M24 30 L32 38', '#ce93d8', 2)
        + [[30, 18, 20], [38, 22, 40], [44, 26, 60]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M6 0 L-3 -4 L-5 2 Z" fill="#d1c4e9" stroke-width="1.5"/></g>`).join('')
        + duoStroke('M50 22 L56 16 M54 26 L62 24', '#ede7f6', 1.8),
    // 血浪（稀有，血魔法）：吸血鬼人影腳下掀起一道高高的紫色血浪往外捲，浪頭上一排白沫，兩隻小怪被浪捲飛
    bloodTide: vampCapeAt(14, 40, 0.8, '#7e57c2')
        + `<path d="M24 62 C26 40 36 18 52 14 C60 12 62 20 56 22 C50 24 50 30 56 30 L58 62 Z" fill="#4527a0" stroke-width="2.8"/><path d="M30 60 C32 42 40 26 50 20" stroke="#b388ff" stroke-width="2.4"/>`
        + `<path d="M52 14 C58 10 64 16 58 22" stroke="#ede7f6" stroke-width="2.4"/>` + [[46, 16], [40, 22], [56, 26]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#ede7f6" stroke="none"/>`).join('')
        + `<g transform="rotate(-30 40 8)">${foe(40, 8, 0.24)}</g>`,
    // 血心（稀有，血魔法）：一顆深紫的心臟（頂上兩條血管、左上亮光），往外一圈圈跳動的紫環
    bloodHeart: `<circle cx="32" cy="34" r="27" stroke="#7c4dff" stroke-width="2.4" stroke-dasharray="5 5"/><circle cx="32" cy="34" r="21" stroke="#b388ff" stroke-width="2"/>`
        + `<path d="M28 14 Q26 8 22 7 M36 14 Q38 9 43 9" stroke-width="5"/><path d="M28 14 Q26 8 22 7 M36 14 Q38 9 43 9" stroke="#9575cd" stroke-width="2.6"/>`
        + `<path d="M32 52 C12 38 16 16 28 20 Q32 22 36 20 C48 16 52 38 32 52 Z" fill="#6a1b9a" stroke-width="2.6"/><path d="M32 48 C18 38 20 22 28 24 Q31 26 33 24 C29 30 29 40 32 48 Z" fill="#7c4dff" stroke="none"/>`
        + `<ellipse cx="23" cy="28" rx="2.6" ry="3.8" fill="#ede7f6" stroke="none" transform="rotate(25 23 28)"/>`,
    bmEcho: `<ellipse cx="22" cy="56" rx="20" ry="7" fill="#311b92" fill-opacity="0.5" stroke="none"/>`
        + `<ellipse cx="22" cy="56" rx="20" ry="7" stroke-width="6.5"/><ellipse cx="22" cy="56" rx="20" ry="7" stroke="#7c4dff" stroke-width="3.2"/>`
        + vampCapeAt(22, 36, 1.1, '#b388ff', true)
        + [[13, 9], [22, 6], [31, 9]].map(([x, y]) => `<path d="M${x} ${y - 5} Q${x + 3.6} ${y} ${x} ${y + 3.2} Q${x - 3.6} ${y} ${x} ${y - 5} Z" fill="#d1c4e9" stroke-width="1.8"/>`).join('')
        + duoStroke('M38 30 L44 30 M37 41 L43 41', '#d1c4e9', 2)
        + vampCapeAt(53, 38, 0.72, '#4527a0'),
    // 撲殺：淡紫的眷屬（跟饗宴、嗜血同一隻）從左下沿著一道虛線弧跳到半空，右下的小怪身上三道爪痕、腳下一圈塵土
    // 號令（眷屬）：一隻小怪頭上插著紫色燕尾令旗（白獠牙印），兩隻粉紫眷屬從兩邊撲向牠
    kinCommand: foe(32, 46, 0.5)
        + `<path d="M28 4 L28 30" stroke-width="4.5"/><path d="M28 4 L28 30" stroke="#d1c4e9" stroke-width="2"/><path d="M29 5 L50 5 L44 12 L50 19 L29 19 Z" fill="#7e57c2" stroke-width="2.4"/>`
        + `<path d="M33 8 L35 15 L37 8 Z M39 8 L41 15 L43 8 Z" fill="#fafafa" stroke-width="1.2"/>`
        + ghostAt(10, 44, 0.5, '#ce93d8') + ghostAt(54, 44, 0.5, '#ce93d8')
        + duoStroke('M18 36 L22 38 M46 36 L42 38', '#ede7f6', 2),
    // 衝撞（眷屬）：一隻粉紫眷屬往右衝（身後三道速度線），撞上一隻小怪，撞擊點一圈衝擊弧，小怪被撞飛
    kinCharge: ghostAt(24, 38, 0.7, '#ce93d8')
        + duoStroke('M2 28 L10 28 M0 38 L8 38 M2 48 L10 48', '#ede7f6', 2.4)
        + `<path d="M40 22 Q48 34 40 46" stroke-width="5.5"/><path d="M40 22 Q48 34 40 46" stroke="#e1bee7" stroke-width="2.8"/>`
        + `<g transform="rotate(25 52 30)">${foe(52, 30, 0.4)}</g>`,
    // 獻身（眷屬）：一隻淡掉的粉紫眷屬化成一串紫血珠，弧線飛進吸血鬼人影的胸口
    kinSacrifice: ghostAt(14, 44, 0.62, '#ce93d8').replace(/<path/g, '<path stroke-dasharray="4 3" fill-opacity="0.55"')
        + [[18, 24], [26, 16], [36, 14], [44, 20]].map(([x, y], i) => `<path d="M${x} ${y - 4 - i * 0.4} Q${x + 3} ${y} ${x} ${y + 2.6} Q${x - 3} ${y} ${x} ${y - 4 - i * 0.4} Z" fill="#7c4dff" stroke-width="1.6"/>`).join('')
        + vampCapeAt(48, 40, 0.85, '#7e57c2'),
    // 獠牙（眷屬）：一對又長又尖的白獠牙從上下咬住一隻小怪，咬合處噴出紫血
    kinFang: foe(32, 38, 0.58)
        + `<path d="M18 6 L24 6 L21 30 Z M40 6 L46 6 L43 30 Z" fill="#fafafa" stroke-width="2.4"/><path d="M18 62 L24 62 L21 42 Z M40 62 L46 62 L43 42 Z" fill="#fafafa" stroke-width="2.4"/>`
        + `<path d="M8 4 L56 4" stroke-width="5"/><path d="M8 4 L56 4" stroke="#ce93d8" stroke-width="2.4"/><path d="M8 62 L56 62" stroke-width="5"/><path d="M8 62 L56 62" stroke="#ce93d8" stroke-width="2.4"/>`
        + [[12, 36], [52, 34]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#7c4dff" stroke-width="1.2"/>`).join(''),
    // 血咒（眷屬）：一隻小怪頭上浮著深紫的小骷髏（眼窩發淡紫光），身上一圈裂紋
    kinCurse: foe(32, 42, 0.66)
        + `<path d="M22 22 C22 8 42 8 42 22 L39 28 L25 28 Z" fill="#4527a0" stroke-width="2.4"/><circle cx="27.5" cy="19" r="3.2" fill="#e1bee7" stroke="none"/><circle cx="36.5" cy="19" r="3.2" fill="#e1bee7" stroke="none"/>`
        + `<path d="M28 28 L28 31 M32 28 L32 31 M36 28 L36 31" stroke-width="1.6"/>`
        + duoStroke('M14 40 L20 44 L16 50 M50 40 L44 44 L48 50', '#ede7f6', 1.8),
    // 復仇（眷屬）：吸血鬼人影被爪痕抓了一下，旁邊兩隻粉紫眷屬撲向那隻小怪，牠身上三道爪痕
    kinVenge: vampCapeAt(12, 40, 0.75, '#7e57c2') + foe(50, 44, 0.46)
        + duoStroke('M18 26 L24 32', '#ce93d8', 2)
        + ghostAt(32, 20, 0.42, '#ce93d8') + ghostAt(34, 52, 0.38, '#ce93d8')
        + clawSlash(46, 34, 56, 46, 2.2) + clawSlash(50, 32, 60, 44, 2.2),
    // 血甲（眷屬）：一隻粉紫眷屬頭頂一面紫色小盾（亮面、刻痕），一隻怪的爪子打在盾上彈開
    kinArmor: ghostAt(30, 42, 0.78, '#ce93d8')
        + `<path d="M30 4 L42 8 Q42 22 30 30 Q18 22 18 8 Z" fill="#7e57c2" stroke-width="2.6"/><path d="M30 8 L38 10 Q38 20 30 26 Z" fill="#b388ff" stroke="none"/><ellipse cx="24" cy="12" rx="1.6" ry="3" fill="#ede7f6" stroke="none"/>`
        + duoStroke('M52 10 L46 14 M56 18 L48 18 M52 26 L46 22', '#ede7f6', 2),
    // 血脈（稀有，眷屬）：吸血鬼人影跟兩隻粉紫眷屬之間牽著紫色血線，線上一顆一顆血珠往眷屬那邊流
    kinBond: vampCapeAt(32, 22, 0.75, '#7e57c2') + ghostAt(12, 50, 0.5, '#ce93d8') + ghostAt(52, 50, 0.5, '#ce93d8')
        + `<path d="M28 32 Q18 36 14 42 M36 32 Q46 36 50 42" stroke-width="5"/><path d="M28 32 Q18 36 14 42 M36 32 Q46 36 50 42" stroke="#9575cd" stroke-width="2.6"/>`
        + [[20, 36], [44, 36]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#7c4dff" stroke-width="1.2"/>`).join(''),
    // 齊射（稀有，眷屬）：三隻粉紫眷屬排成一排，每隻都朝右上丟出一把紫色月牙飛刃
    kinVolley: ghostAt(10, 50, 0.42, '#ce93d8') + ghostAt(26, 54, 0.42, '#ce93d8') + ghostAt(42, 56, 0.42, '#ce93d8')
        + [[22, 30], [38, 32], [54, 34]].map(([x, y]) => `<path d="M${x - 5} ${y - 5} A7 7 0 1 0 ${x + 4} ${y + 4} A5 5 0 1 1 ${x - 5} ${y - 5} Z" fill="#7c4dff" stroke-width="1.8"/>`).join('')
        + duoStroke('M14 40 L18 36 M30 42 L34 38 M46 44 L50 40', '#ede7f6', 1.6),
    kinPounce: `<ellipse cx="46" cy="58" rx="16" ry="4.5" stroke="#ce93d8" stroke-width="2.4"/>`
        + foe(46, 46, 0.52)
        + clawSlash(50, 34, 60, 46, 2.4) + clawSlash(47, 38, 57, 50, 2.4) + clawSlash(44, 42, 54, 54, 2.4)
        + `<path d="M3 62 Q5 34 14 28" stroke="#ce93d8" stroke-width="2.6" stroke-dasharray="3 3.5"/>`
        + `<g transform="rotate(22 22 20)">${ghostAt(22, 20, 0.56, '#ce93d8')}</g>`
        + duoStroke('M31 30 L36 34 M28 35 L32 39', '#f3e5f5', 2),
    // 放血：一隻蝙蝠從右上咬住大小怪，咬痕兩個小洞，紫色的血順著往下流、在下面滴成三滴（越下面越大）
    batBleed: foe(30, 30, 0.76, '#cfd8dc')
        + `<circle cx="37" cy="24" r="2.2" fill="${ICON_OUTLINE}" stroke="#7c4dff" stroke-width="1.4"/><circle cx="43" cy="27" r="2.2" fill="${ICON_OUTLINE}" stroke="#7c4dff" stroke-width="1.4"/>`
        + duoStroke('M37 27 C37 32 38 36 37 41 M43 30 C43 34 44 37 43 40', '#9575cd', 2.2)
        + [[20, 50, 0.7, '#d1c4e9'], [33, 56, 1, '#9575cd'], [45, 49, 0.8, '#7c4dff']].map(([x, y, s, c]) => `<path d="M${x} ${y - 6 * s} Q${x + 4.4 * s} ${y + 1} ${x} ${y + 4 * s} Q${x - 4.4 * s} ${y + 1} ${x} ${y - 6 * s} Z" fill="${c}" stroke-width="2"/>`).join('')
        + shine(32, 56, 1.2, 2.2, 20)
        + `<g transform="rotate(-25 51 15)">${batAt(51, 15, 0.72)}</g>`,
    // 影噬：左上一彎淺月，左下吸血鬼本人，腳下的影子沿地面拉長到右邊，前端化成一副張開的狼顎咬住小怪
    // 血瞳（月夜）：左上一彎月；吸血鬼人影的雙眼射出兩道淡紫光，會合在右下一隻小怪身上，牠身上一圈燒灼的光
    crimsonEye: `<path d="M15 3 C8 3 3 8 3 15 C3 22 8 27 15 27 C11 24 9 20 9 15 C9 10 11 6 15 3 Z" fill="#fff3c4" stroke-width="2.4"/>`
        + vampCapeAt(20, 40, 0.75, '#4527a0')
        + `<path d="M19 32 L48 46 M22 32 L48 46" stroke="#b388ff" stroke-width="5" opacity="0.5"/><path d="M19 32 L48 46 M22 32 L48 46" stroke="#f3e5f5" stroke-width="1.6"/>`
        + `<circle cx="50" cy="48" r="10" fill="#b388ff" fill-opacity="0.35" stroke="none"/>` + foe(50, 50, 0.4),
    // 夜臨（月夜）：一面深紫的夜幕從左往右推過來，前緣一條淡紫的亮邊和一排星點，夜幕裡兩隻小怪身上有割痕
    nightfall: `<path d="M2 4 L36 4 L36 60 L2 60 Z" fill="#311b92" stroke="none" opacity="0.85"/><path d="M36 4 L36 60" stroke="#d1c4e9" stroke-width="3"/>`
        + [10, 22, 34, 46, 56].map((y, i) => `<circle cx="${30 - (i % 2) * 6}" cy="${y}" r="1.8" fill="#ede7f6" stroke="none"/>`).join('')
        + `<path d="M15 8 C9 8 5 12 5 18 C5 24 9 28 15 28 C12 25 11 22 11 18 C11 14 12 11 15 8 Z" fill="#fff3c4" stroke-width="2"/>`
        + foe(20, 44, 0.32) + foe(50, 40, 0.36) + duoStroke('M14 38 L26 50', '#ede7f6', 1.8),
    // 月鐮（月夜）：一把巨大的月白鐮刀（深紫長柄、彎刃）繞著中間的吸血鬼人影掃，後面一道弧形殘影
    moonSickle: `<path d="M8 40 A26 18 0 0 1 56 26" stroke="#b39ddb" stroke-width="9" opacity="0.5"/>`
        + vampCapeAt(32, 42, 0.62, '#4527a0')
        + `<path d="M32 30 L52 12" stroke-width="5"/><path d="M32 30 L52 12" stroke="#4527a0" stroke-width="2.6"/>`
        + `<path d="M52 12 Q44 -2 22 4 Q40 4 50 16 Z" fill="#eceff1" stroke-width="2.2"/>`,
    // 夜染（月夜）：撕咬的一排白牙咬住一隻小怪，牠身上伸出墨黑的觸鬚，纏到旁邊兩隻小怪身上
    nightTaint: foe(32, 40, 0.5) + foe(10, 50, 0.34) + foe(54, 50, 0.34)
        + `<path d="M24 44 Q16 40 12 46 M40 44 Q48 40 52 46" stroke="#1a0f3d" stroke-width="4.5"/><path d="M24 44 Q16 40 12 46 M40 44 Q48 40 52 46" stroke="#5e35b1" stroke-width="2"/>`
        + `<path d="M20 12 L44 12 L40 20 L36 14 L32 20 L28 14 L24 20 Z" fill="#fafafa" stroke-width="2"/><path d="M20 30 L24 24 L28 30 L32 24 L36 30 L40 24 L44 30 Z" fill="#fafafa" stroke-width="2"/>`,
    // 夜環（月夜）：吸血鬼人影腳下一圈深紫的環（環上一圈朝外的尖刺），一隻小怪跨進環的地方亮一道割痕
    nightRing: `<ellipse cx="32" cy="46" rx="28" ry="14" stroke="#1a0f3d" stroke-width="7"/><ellipse cx="32" cy="46" rx="28" ry="14" stroke="#7e57c2" stroke-width="3"/>`
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i / 8 * Math.PI * 2, x = 32 + Math.cos(a) * 28, y = 46 + Math.sin(a) * 14; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="#d1c4e9" stroke-width="1"/>`; }).join('')
        + vampCapeAt(32, 34, 0.6, '#4527a0') + foe(56, 30, 0.3) + duoStroke('M50 40 L58 50', '#ede7f6', 2.2),
    // 月照（月夜）：正上方一輪滿月，一道上寬下窄的月光柱直直照下來，罩住地上一隻小怪，腳下一圈月白的光
    moonShaft: `<path d="M22 16 L42 16 L38 56 L26 56 Z" fill="#d1c4e9" fill-opacity="0.45" stroke="none"/><path d="M29 16 L35 16 L33 54 L31 54 Z" fill="#fafafa" stroke="none"/>`
        + `<circle cx="32" cy="11" r="9" fill="#fff3c4" stroke-width="2.4"/><circle cx="29" cy="9" r="2" fill="#ffe082" stroke="none"/><circle cx="35" cy="13" r="1.5" fill="#ffe082" stroke="none"/>`
        + `<ellipse cx="32" cy="57" rx="16" ry="5" stroke="#ede7f6" stroke-width="2.4"/>` + foe(32, 48, 0.4),
    // 夜梟（月夜）：一隻灰褐色的貓頭鷹（耳羽、金黃大眼）張爪往左下撲，爪下一隻小怪
    nightOwl: `<path d="M15 3 C8 3 3 8 3 15 C3 22 8 27 15 27 C11 24 9 20 9 15 C9 10 11 6 15 3 Z" fill="#fff3c4" stroke-width="2.4"/>`
        + foe(18, 50, 0.38)
        + `<path d="M24 28 Q30 18 44 20 Q38 26 30 36 Z M60 28 Q54 18 44 20 Q50 30 52 38 Z" fill="#5d4037" stroke-width="2"/>`
        + `<ellipse cx="44" cy="30" rx="9" ry="11" fill="#6d4c41" stroke-width="2.4"/><path d="M37 22 L35 14 L41 20 Z M51 22 L53 14 L47 20 Z" fill="#6d4c41" stroke-width="2"/>`
        + `<ellipse cx="44" cy="26" rx="7.5" ry="6" fill="#d7ccc8" stroke-width="1.8"/><circle cx="40.6" cy="26" r="2.6" fill="#ffd54f" stroke-width="1.2"/><circle cx="47.4" cy="26" r="2.6" fill="#ffd54f" stroke-width="1.2"/>`
        + `<circle cx="40.6" cy="26" r="1.1" fill="#1a0f3d" stroke="none"/><circle cx="47.4" cy="26" r="1.1" fill="#1a0f3d" stroke="none"/><path d="M43 29 L45 29 L44 31.5 Z" fill="#ffb300" stroke="none"/>`
        + `<path d="M40 40 L30 44 M44 41 L36 48 M48 40 L42 50" stroke-width="2.4"/>`,
    // 月輪（稀有，月夜）：一輪轉著飛的銀白月牙（淡紫光邊），弧形箭頭表示飛出去再飛回來，路上兩隻小怪
    moonDisc: `<path d="M12 50 Q32 10 54 22" stroke="#b39ddb" stroke-width="2.4" stroke-dasharray="4 4"/><path d="M14 56 Q38 36 54 40" stroke="#b39ddb" stroke-width="2.4" stroke-dasharray="4 4"/>`
        + `<path d="M8 58 L12 50 L16 58" stroke="#ede7f6" stroke-width="2.4"/>`
        + foe(28, 30, 0.3) + foe(40, 46, 0.3)
        + `<circle cx="50" cy="26" r="14" fill="#b39ddb" fill-opacity="0.3" stroke="none"/><path d="M50 13 A13 13 0 1 0 63 26 A10 10 0 1 1 50 13 Z" fill="#eceff1" stroke-width="2.4"/>`,
    // 月晷（稀有，月夜）：一座日晷（石盤、刻度），晷針的影子轉得飛快（幾道殘影），盤邊一個太陽正往下沉、一彎月正升起
    moonDial: `<ellipse cx="32" cy="44" rx="26" ry="13" fill="#78909c" stroke-width="2.6"/><ellipse cx="32" cy="42" rx="22" ry="10" fill="#b0bec5" stroke-width="1.8"/>`
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i / 8 * Math.PI * 2; return `<path d="M${(32 + Math.cos(a) * 18).toFixed(1)} ${(42 + Math.sin(a) * 8).toFixed(1)} L${(32 + Math.cos(a) * 21).toFixed(1)} ${(42 + Math.sin(a) * 9.5).toFixed(1)}" stroke-width="1.6"/>`; }).join('')
        + `<path d="M32 42 L46 38" stroke="#4527a0" stroke-width="3" opacity="0.35"/><path d="M32 42 L44 46" stroke="#4527a0" stroke-width="3" opacity="0.6"/><path d="M32 42 L36 50" stroke="#4527a0" stroke-width="3.4"/>`
        + `<path d="M32 42 L32 26 L40 42 Z" fill="#455a64" stroke-width="2"/>`
        + `<circle cx="10" cy="14" r="6" fill="#ffd54f" stroke-width="2"/><path d="M4 22 L16 22" stroke-width="2"/>`
        + `<path d="M56 6 C51 6 48 9 48 14 C48 19 51 22 56 22 C53 20 52 17 52 14 C52 11 53 8 56 6 Z" fill="#fff3c4" stroke-width="2"/>`,
    nightShade: `<path d="M15 3 C8 3 3 8 3 15 C3 22 8 27 15 27 C11 24 9 20 9 15 C9 10 11 6 15 3 Z" fill="#fff3c4" stroke-width="2.4"/>`
        + `<path d="M8 61 C20 63 33 58 42 51 L44 45 C35 50 22 55 9 56 Z" fill="#311b92" stroke-width="2.4"/>`
        + `<path d="M15 58 C24 58 32 55 38 51" stroke="#b39ddb" stroke-width="1.6" stroke-dasharray="2.5 3"/>`
        + foe(52, 40, 0.44)
        + `<path d="M38 47 Q45 30 62 27 L57 36 Q49 38 44 49 Z" fill="#1a0f3d" stroke-width="2.4"/>`
        + `<path d="M38 51 Q48 62 63 59 L57 53 Q50 52 44 49 Z" fill="#1a0f3d" stroke-width="2.4"/>`
        + `<path d="M48 37.5 L50.5 44 L52.5 36.5 Z M55 35 L56.5 40.5 L58.5 34.5 Z M48 54 L50.5 48.5 L52.5 55 Z M55 56 L56.5 51 L58.5 56.5 Z" fill="#ede7f6" stroke-width="1.2"/>`
        + vampCapeAt(15, 40, 0.62, '#4527a0'),
    // 血債：左下一大滴夜紫的血，一條血色鏈子拉到右上鎖住一隻怪
    bmDebt: foe(50, 24, 0.56, '#cfd8dc') + chainCurve(21, 34, 24, 10, 42, 22, 8, '#b388ff')
        + `<path d="M17 26 C23 35 27 41 27 48 C27 55 22 60 17 60 C12 60 7 55 7 48 C7 41 11 35 17 26 Z" fill="#7c4dff" stroke-width="2.8"/>${shine(13, 46, 2.8, 1.8)}`,
    // 血沼：一滴血落進地上一灘深紫的血，濺起兩點、表面一圈漣漪、冒著氣泡
    bmPool: `<path d="M8 48 C6 40 18 37 26 39 C32 35 44 36 48 40 C58 39 61 48 55 52 C52 58 40 59 32 57 C24 60 10 58 10 53 C6 52 6 50 8 48 Z" fill="#4527a0"/>`
        + `<ellipse cx="32" cy="48" rx="19" ry="6.5" fill="#7e57c2" stroke="none"/><ellipse cx="32" cy="48" rx="11" ry="3.6" stroke="#d1c4e9" stroke-width="1.8"/>`
        + `<circle cx="19" cy="46" r="2.4" fill="#d1c4e9" stroke-width="1.4"/><circle cx="46" cy="50" r="1.8" fill="#d1c4e9" stroke-width="1.2"/>`
        + `<path d="M32 4 C37 12 41 17 41 22 C41 27 37 30 32 30 C27 30 23 27 23 22 C23 17 27 12 32 4 Z" fill="#7e57c2"/>${shine(28, 20, 1.8, 3.5, 20)}`
        + duoStroke('M20 40 L15 33 M44 40 L49 33', '#b39ddb', 2.2),
    // 血湧：三道灰色爪痕抓過來，一滴血當場炸開一圈紫色血刺
    bmSurge: `<path d="${starPath(36, 38, 27, 13, 8)}" fill="#b388ff"/>`
        + `<path d="M36 20 C43 30 48 35 48 42 C48 50 42 55 36 55 C30 55 24 50 24 42 C24 35 29 30 36 20 Z" fill="#5e35b1"/>${shine(31, 38, 2.2, 4, 20)}`
        + [[2, 18, 16, 3], [4, 27, 24, 6], [9, 34, 29, 13]].map(([x1, y1, x2, y2]) => clawSlash(x1, y1, x2, y2)).join(''),
    // 饗宴：眷屬打倒了一隻怪（地上一顆頭骨），一顆綠色的心沿著虛線飛回去給你
    kinFeast: ghostAt(22, 38, 0.66, '#ce93d8') + skullAt(48, 52, 0.3)
        + `<path d="M28 18 C34 8 42 6 46 10" stroke="#81c784" stroke-width="2.5" stroke-dasharray="3 3.5"/>`
        + heartAt(50, 14, 0.36, '#81c784'),
    // 嗜血：眷屬張嘴露出尖牙、嘴角滴血，頭上一個綠色的加號（回的是牠自己）
    kinThirst: ghostAt(28, 36, 0.86, '#ce93d8')
        + `<ellipse cx="28" cy="42" rx="6" ry="3.6" fill="${ICON_OUTLINE}" stroke="none"/><path d="M24 39.5 L25.4 44 L26.8 39.5 Z M29.2 39.5 L30.6 44 L32 39.5 Z" fill="#fff" stroke-width="1"/>`
        + `<path d="M32 44 C33 47 34.5 49 34.5 50.5 C34.5 52 33.5 53 32.5 53 C31.5 53 30.5 52 30.5 50.5 C30.5 49 31.5 47 32 44 Z" fill="#7c4dff" stroke-width="1.4"/>`
        + duoStroke('M52 6 L52 22 M44 14 L60 14', '#81c784', 3.5),
    // 殉主：眷屬在一圈光裡炸開，八道紫色血刺往外噴
    kinBurst: `<circle cx="32" cy="34" r="17" fill="#e1bee7" opacity="0.85" stroke="none"/>`
        + Array.from({ length: 8 }, (_, i) => {
            const a = i * Math.PI / 4 + 0.4, c = Math.cos(a), s = Math.sin(a), p = (r, w) => `${(32 + c * r - s * w).toFixed(1)} ${(34 + s * r + c * w).toFixed(1)}`;
            return `<path d="M${p(15, -4.5)} L${p(30, 0)} L${p(15, 4.5)} Z" fill="${i % 2 ? '#7c4dff' : '#b388ff'}" stroke-width="2.4"/>`;
        }).join('')
        + ghostAt(32, 34, 0.42, '#ce93d8'),
    // 超音波：蝙蝠往右下叫出三道音波，打到的小怪頭上轉星星
    batSonic: batAt(15, 22, 0.62) + [12, 21, 30].map(r => duoStroke(arcD(18, 25, r, -15, 80), '#ede7f6', 2.4)).join('')
        + foe(48, 50, 0.5) + dazeStars([[37, 33, 4.6], [48, 28, 4.2], [59, 33, 4.6]]),
    // 血霧：蝙蝠的下半身化成一縷縷紫霧，往下積成地上一片霧
    batMist: [[14, 52, 11], [28, 55, 13], [44, 54, 13], [54, 50, 9]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${(r * 0.62).toFixed(1)}" fill="#b39ddb" stroke-width="2.6"/>`).join('')
        + `<ellipse cx="32" cy="54" rx="22" ry="4" fill="#d1c4e9" stroke="none"/>`
        + ['M24 28 C20 34 28 38 24 46', 'M32 30 C36 36 28 40 32 48', 'M40 28 C44 34 36 38 40 46'].map(d => duoStroke(d, '#b39ddb', 3)).join('')
        + batAt(32, 22, 1.05),
    // 叼走：蝙蝠用腳爪抓著一隻小怪往右上飛走，身後一道虛線從左下的落點拉過來
    batCarry: duoStroke('M4 60 C14 54 24 44 30 36', '#b39ddb', 2.4)
        + foe(42, 38, 0.48) + `<path d="M38 26 L36 20 M46 26 L48 20" stroke-width="2.6"/>` + batAt(42, 16, 0.95),
    // 俯衝：蝙蝠斜著往右下衝，兩邊翼尖各往左上拖一道割痕，割痕各劃過一隻小怪
    // 驚飛（蝠群）：吸血鬼人影被爪痕抓到，四隻蝙蝠從他身上往四個角飛出去，身後各一道淡紫風痕
    batScatter: vampCapeAt(32, 38, 0.75, '#7e57c2')
        + duoStroke('M26 30 L22 22 M38 30 L42 22 M26 46 L20 52 M38 46 L44 52', '#d1c4e9', 2.2)
        + batAt(12, 12, 0.42) + batAt(52, 12, 0.42) + batAt(10, 56, 0.42) + batAt(54, 56, 0.42),
    // 叼珠（蝠群）：一隻蝙蝠爪子抓著一顆發光的經驗球往左下飛，身後一道虛線拖尾
    batFetch: `<path d="M58 58 Q46 50 40 38" stroke="#b39ddb" stroke-width="2.6" stroke-dasharray="4 4"/>`
        + batAt(30, 20, 0.9)
        + `<path d="M26 28 L24 36 M34 28 L36 36" stroke-width="2.4"/>`
        + `<circle cx="30" cy="42" r="9" fill="#4fc3f7" stroke-width="2.6"/><circle cx="27" cy="39" r="2.6" fill="#e1f5fe" stroke="none"/>`,
    // 蝠旋（蝠群）：一隻小怪被一圈旋風圍住，三隻蝙蝠繞著牠轉，風痕弧線
    batWhirl: foe(32, 38, 0.52)
        + `<ellipse cx="32" cy="38" rx="27" ry="16" stroke="#b39ddb" stroke-width="2.6" stroke-dasharray="14 6"/><ellipse cx="32" cy="38" rx="19" ry="10" stroke="#9575cd" stroke-width="2" stroke-dasharray="10 6"/>`
        + batAt(10, 26, 0.4) + batAt(52, 24, 0.4) + batAt(34, 58, 0.4),
    // 雁陣（蝠群）：五隻蝙蝠排成往右上的人字，前方兩隻小怪被割開
    batPlow: batAt(40, 22, 0.42) + batAt(28, 28, 0.38) + batAt(36, 36, 0.38) + batAt(16, 34, 0.34) + batAt(30, 48, 0.34)
        + foe(56, 12, 0.26) + duoStroke('M50 6 L62 18', '#ede7f6', 2),
    // 倒掛（蝠群）：一隻蝙蝠頭朝下吊在小怪頭上，獠牙咬進去，咬的地方噴出紫血
    batLatch: foe(32, 46, 0.62)
        + `<g transform="rotate(180 32 18)">${batAt(32, 18, 0.85)}</g>`
        + `<path d="M29 26 L30.5 31 L32 26 Z M33 26 L34.5 31 L36 26 Z" fill="#fafafa" stroke-width="1.2"/>`
        + [[22, 34], [42, 32]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#7c4dff" stroke-width="1"/>`).join(''),
    // 蝠雨（蝠群）：三隻蝙蝠從右上斜斜往下撲，落在一群擠在一起的小怪中間，地上一圈爪痕
    batRain: foe(20, 50, 0.32) + foe(36, 54, 0.32) + foe(46, 46, 0.3)
        + `<ellipse cx="32" cy="56" rx="22" ry="6" stroke="#b39ddb" stroke-width="2.2"/>`
        + `<g transform="rotate(35 30 18)">${batAt(30, 18, 0.42)}</g><g transform="rotate(35 46 10)">${batAt(46, 10, 0.38)}</g><g transform="rotate(35 54 26)">${batAt(54, 26, 0.36)}</g>`
        + duoStroke('M20 4 L26 12 M36 2 L42 8', '#d1c4e9', 1.8),
    // 蝠吻（蝠群）：一隻小怪臉上一個淡紫的蝠翼唇印（兩顆白牙），牠揮出的爪子軟掉、斷成虛線
    batKiss: foe(30, 40, 0.72)
        + `<path d="M32 30 Q24 22 14 28 L18 30 L16 35 L23 33 Q27 39 32 36 Q37 39 41 33 L48 35 L46 30 L50 28 Q40 22 32 30 Z" fill="#9575cd" stroke-width="2.2"/>`
        + `<path d="M28 35 L29.5 40 L31 35.5 Z M33 35.5 L34.5 40 L36 35 Z" fill="#fafafa" stroke-width="1.1"/>`
        + `<path d="M52 44 Q58 50 60 58" stroke="#ede7f6" stroke-width="2.4" stroke-dasharray="3 4"/>`,
    // 夜翼（稀有，蝠群）：一把紫色月牙飛刃的後半截化成蝙蝠翅膀，前端咬進一隻小怪
    batWing: foe(48, 40, 0.5)
        + batAt(22, 24, 0.95)
        + `<path d="M14 30 A12 12 0 1 0 32 40 A9 9 0 1 1 14 30 Z" fill="#7c4dff" stroke-width="2.2"/>`
        + duoStroke('M36 36 L42 38 M36 42 L42 42', '#ede7f6', 2),
    // 蝠巢（稀有，蝠群）：一團深紫的枯枝巢，巢口兩對發光的眼睛，一隻蝙蝠正從巢裡飛出來
    batHive: `<ellipse cx="30" cy="44" rx="24" ry="16" fill="#311b92" stroke-width="2.8"/>`
        + [0, 1, 2, 3, 4, 5].map(i => `<path d="M${8 + i * 8} ${32 + (i % 2) * 4} Q${16 + i * 6} ${46} ${10 + i * 8} ${58}" stroke="#7e57c2" stroke-width="2"/>`).join('')
        + `<ellipse cx="30" cy="42" rx="13" ry="7" fill="#1a0f3d" stroke="none"/>`
        + [[23, 41], [27, 41], [33, 43], [37, 43]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#d1c4e9" stroke="none"/>`).join('')
        + batAt(46, 16, 0.6),
    batDive: foe(42, 10, 0.4) + foe(10, 42, 0.4)
        + ['M33.3 1.3 Q46.2 9.8 56.9 20.4 L52.7 24.6 Q43.3 12.6 33.3 1.3 Z', 'M1.3 33.3 Q9.8 46.2 20.4 56.9 L24.6 52.7 Q12.6 43.3 1.3 33.3 Z'].map(d => `<path d="${d}" fill="#ede7f6" stroke-width="2"/>`).join('')
        + `<g transform="rotate(-45 40 40)">${batAt(40, 40, 0.95)}</g>`,
    // 血濺：左下一圈血爆（深紫圈、中間一顆炸開的血滴），兩道虛線弧從圈裡往右上拋出去，弧上各飛著一顆夜紫血珠，
    // 落在兩隻怪身上濺成一圈小血滴（跟血沼「落進地上一灘」、血湧「當場炸開一圈刺」分開）
    bmSplash: `<ellipse cx="17" cy="52" rx="15" ry="6" fill="#311b92" fill-opacity="0.55" stroke-width="2.4"/><ellipse cx="17" cy="52" rx="15" ry="6" stroke="#7c4dff" stroke-width="2.6"/>`
        + `<path d="M17 36 C21 42 23 45 23 48 C23 52 20 54 17 54 C14 54 11 52 11 48 C11 45 13 42 17 36 Z" fill="#7c4dff" stroke-width="2.2"/>${shine(14.5, 47, 1.4, 2.4, 20)}`
        + `<path d="M22 40 Q30 12 44 18 M24 46 Q42 30 52 44" stroke="#d1c4e9" stroke-width="2.2" stroke-dasharray="3 3.5"/>`
        + foe(47, 22, 0.42) + foe(54, 48, 0.42)
        + [[33, 20, -40], [42, 35, 10]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M5 0 A5 5 0 0 1 0 5 Q-5 4 -11 0 Q-5 -4 0 -5 A5 5 0 0 1 5 0 Z" fill="#7c4dff" stroke-width="2"/><ellipse cx="1" cy="-2" rx="1.8" ry="1" fill="#d1c4e9" stroke="none"/></g>`).join('')
        + [[47, 16], [54, 42]].map(([x, y]) => [0, 1, 2, 3, 4].map(j => { const a = -Math.PI * (0.1 + 0.2 * j); return `<circle cx="${(x + Math.cos(a) * 11).toFixed(1)}" cy="${(y + Math.sin(a) * 7).toFixed(1)}" r="2.1" fill="${j % 2 ? '#d1c4e9' : '#7c4dff'}" stroke-width="1.3"/>`; }).join('')).join(''),
    // 血鏈：左下、右上兩隻淡紫眷屬，中間牽一道深紫描邊的血線，三顆血珠順著線流；線正好穿過中間那隻怪，怪身上一道白色割痕、兩點火花
    kinChain: `<path d="M17 47 L47 17" stroke="#4a148c" stroke-width="7"/><path d="M17 47 L47 17" stroke="#ce93d8" stroke-width="3.4"/><path d="M17 47 L47 17" stroke="#f3e5f5" stroke-width="1.2"/>`
        + foe(33, 36, 0.56)
        + `<path d="M22 40 L44 30" stroke="#eceff1" stroke-width="3.4" stroke-linecap="round"/>`
        + [[23, 41], [37.5, 26.5], [43, 21]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#ce93d8" stroke-width="1.6"/>`).join('')
        + duoStroke('M44 34 L49 36 M42 39 L45 43', '#f3e5f5', 1.8)
        + ghostAt(11, 52, 0.5, '#ce93d8') + ghostAt(53, 12, 0.5, '#ce93d8'),
    // 連咬：三隻怪排成之字形，一隻蝙蝠從最左下那隻開始沿著拱起來的虛線一隻跳一隻，每隻怪身上兩個白色牙洞，蝙蝠停在最右上那隻頭上
    batLeap: foe(12, 50, 0.4) + foe(34, 38, 0.4) + foe(52, 52, 0.4)
        + `<path d="M14 42 Q20 22 32 30 M36 30 Q46 22 50 44" stroke="#b39ddb" stroke-width="2.4" stroke-dasharray="3 3"/>`
        + [[12, 49], [34, 37], [52, 51]].map(([x, y]) => `<path d="M${x - 4} ${y - 3} L${x - 1.5} ${y - 3} L${x - 2.8} ${y + 2} Z M${x + 1.5} ${y - 3} L${x + 4} ${y - 3} L${x + 2.8} ${y + 2} Z" fill="#ede7f6" stroke-width="1.2"/>`).join('')
        + `<g transform="rotate(20 50 22)">${batAt(50, 22, 0.78)}</g>`,
    // 裂爪：左上一彎淺月，左下吸血鬼本人往右上撕出三道長長的淡紫爪痕（中間一條白芯），一路劃過兩隻排成一列的怪
    //（跟血湧「三道灰色短爪痕抓過來」、撲殺「落地三道交叉的小爪痕」分開）
    nightClaw: `<path d="M15 3 C8 3 3 8 3 15 C3 22 8 27 15 27 C11 24 9 20 9 15 C9 10 11 6 15 3 Z" fill="#fff3c4" stroke-width="2.4"/>`
        + foe(34, 32, 0.4) + foe(50, 16, 0.4)
        + [[-8, 0.85], [0, 1], [8, 0.85]].map(([o, s]) => {
            const ux = 0.7071, uy = -0.7071, nx = 0.7071, ny = 0.7071, x0 = 20 + nx * o, y0 = 46 + ny * o, x1 = x0 + ux * 44, y1 = y0 + uy * 44, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, w = 7 * s;
            return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} Q${(mx - nx * w * 2).toFixed(1)} ${(my - ny * w * 2).toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)} Q${(mx + nx * w * 0.5).toFixed(1)} ${(my + ny * w * 0.5).toFixed(1)} ${x0.toFixed(1)} ${y0.toFixed(1)} Z" fill="#b39ddb" stroke-width="2"/>`
                + `<path d="M${(x0 + ux * 6).toFixed(1)} ${(y0 + uy * 6).toFixed(1)} Q${(mx - nx * w).toFixed(1)} ${(my - ny * w).toFixed(1)} ${(x1 - ux * 6).toFixed(1)} ${(y1 - uy * 6).toFixed(1)}" stroke="#f3e5f5" stroke-width="1.4"/>`;
        }).join('')
        + vampCapeAt(15, 48, 0.58, '#4527a0'),
    // 分裂：一隻大蝙蝠，旁邊一閃金光，分出兩隻小蝙蝠
    batSplit: batAt(22, 36, 1) + batAt(50, 16, 0.5) + batAt(51, 50, 0.5)
        + `<path d="M36 29 C39 24 41 22 44 21 M36 41 C39 46 41 48 44 49" stroke="#d1c4e9" stroke-width="2.4" stroke-dasharray="2.5 3"/>`
        + `<path d="${starPath(38, 35, 7, 2.5, 4)}" fill="#ffe082" stroke-width="1.8"/>`,
    // 狼嚎：左下一顆深紫的側面狼頭，嘴朝右上張開、露出獠牙長嚎，嚎聲化成音波往外擴、跳到上面那隻怪、再跳到右邊那隻，被打到的怪身上一圈音環
    //（跟月狼「淺紫全身對著月亮」、餓狼「正面灰狼頭」分開）
    nightHowl: `<path d="M26 37 L40 25 L38 37 Z" fill="#1b1424" stroke-width="2"/>`
        + `<path d="M2 64 C2 50 5 42 11 36 L8 22 L17 29 C20 28 22 28 25 29 L41 21 L40 26 L26 37 L38 37 L37 41 L25 44 C20 50 20 57 22 64 Z" fill="#4f4475" stroke-width="2.6"/>`
        + `<path d="M11 36 L9 25 L15 30 Z" fill="#9e94bc" stroke="none"/><path d="M25 29 L41 21 L40 23.5 L26 31 Z" fill="#7e74a8" stroke="none"/>${shine(9, 50, 2, 5, 10)}`
        + `<path d="M36 26.5 L37 30 L38.5 25.5 Z M33 37 L34 33.5 L35.5 37 Z" fill="#fafafa" stroke-width="1.2"/>`
        + `<circle cx="19" cy="34" r="2" fill="#ffd54f" stroke="none"/><circle cx="41" cy="22" r="1.6" fill="#1b1424" stroke="none"/>`
        + duoStroke(`${arcD(36, 31, 11, -70, 5)} ${arcD(36, 31, 17, -75, 10)}`, '#e1d5ff', 2.4)
        + duoStroke('M50 22 Q50 14 46 12 M56 24 Q60 30 57 36', '#e1d5ff', 2.2)
        + foe(48, 8, 0.32) + foe(57, 44, 0.36)
        + `<circle cx="48" cy="8" r="7" fill="none" stroke="#e1d5ff" stroke-width="1.6"/><circle cx="57" cy="44" r="9" fill="none" stroke="#e1d5ff" stroke-width="1.6"/>`,
    // 月引：一輪血月，外面一圈箭頭繞著轉（血月回來得更快）
    moonCall: `<circle cx="32" cy="32" r="16" fill="#5e35b1"/><circle cx="26" cy="27" r="3.5" fill="#311b92" stroke="none"/><circle cx="37" cy="36" r="4.2" fill="#311b92" stroke="none"/><circle cx="29" cy="40" r="2" fill="#311b92" stroke="none"/>${shine(26, 22, 4, 2.4)}`
        + duoStroke(arcD(32, 32, 25, -60, 230), '#e1bee7', 3.2)
        + `<path d="${arrowHeadAt(32 + 25 * Math.cos(236 * Math.PI / 180), 32 + 25 * Math.sin(236 * Math.PI / 180), 326, 13, 9)}" fill="#e1bee7" stroke-width="2.4"/>`,
    // ---- 精靈（elf.js）的新卡 ----
    // 連珠箭：三支青羽箭從左下同一處扇形射向右上，箭尾後拖著跑動的風線
    multiShot: duoStroke('M2 44 L12 44 M4 54 L14 54 M2 62 L10 62', '#b2ebf2', 3)
        + arrow(10, 38, 34, 4, '#eceff1', '#80deea', 1.3) + arrow(14, 50, 58, 14, '#eceff1', '#80deea', 1.3) + arrow(16, 60, 62, 44, '#eceff1', '#80deea', 1.3),

    // 落羽：左上一隻鷹往右下俯衝，抖出三根褐色羽毛扇形射向右下的兩隻小怪
    hawkFeather: foe(56, 30, 0.32) + foe(46, 54, 0.32)
        + placeAt(26, 14, 12, featherL(27)) + placeAt(24, 28, 40, featherL(27)) + placeAt(14, 32, 68, featherL(24))
        + placeAt(13, 13, 0, `<g transform="rotate(-45) scale(0.6)">${hawkDiveL()}</g>`),
    // 鷹擊：一隻鷹收翅俯衝撞下來，底下的小怪頭上轉星星
    hawkDive: placeAt(32, 22, 0, hawkDiveL()) + foe(32, 54, 0.36) + dazeStars([[16, 46, 4], [48, 46, 4], [24, 40, 3.2]]),
    // 鹿鳴：鹿頭頂著分叉的鹿角，兩邊兩道叫聲
    deerCall: deerHead() + [10, 16].map(r => duoStroke(arcD(32, 40, r + 14, 150, 210), '#fff8e1', 2.4) + duoStroke(arcD(32, 40, r + 14, -30, 30), '#fff8e1', 2.4)).join(''),
});
// 精靈的夥伴：俯衝的鷹（頭朝下，以身體中心為原點）、鷹的羽毛、鹿頭
// 鷹的羽毛（同遊戲裡的 drawFeather），尖端朝 +x、以羽根為原點
function featherL(len) {
    // 圖示很小：羽片比遊戲裡寬、羽軸只畫一條細淺線（描深色邊的話整根看起來像骨頭）、根部絨毛短
    const s = len / 19, vane = 'M-6 0 C-4 -4.6 3 -5 9 0 C5 6 3 6.4 2 6 L0.5 3.2 L-0.5 6 C-3 5.8 -5 4 -6 0 Z';
    return `<g transform="scale(${s.toFixed(2)}) translate(10 0)">`
        + `<path d="M-6 0 Q-7 -1.8 -8.6 -1.8 M-6 0 Q-7 2 -8.8 1.9 M-6 0 L-9.8 0" stroke-width="2.4"/><path d="M-6 0 Q-7 -1.8 -8.6 -1.8 M-6 0 Q-7 2 -8.8 1.9 M-6 0 L-9.8 0" stroke="#efebe9" stroke-width="1"/>`
        + `<path d="M-6 0 C-4 -4.6 3 -5 9 0 Z" fill="#a1887f" stroke="none"/><path d="M-6 0 L9 0 C5 6 3 6.4 2 6 L0.5 3.2 L-0.5 6 C-3 5.8 -5 4 -6 0 Z" fill="#8d6e63" stroke="none"/>`
        + `<path d="M-3.4 -3.2 L-2.2 4.6 M0.8 -4 L1.2 2.4 M4.6 -3.2 L5.4 3.6" stroke="#5d4037" stroke-width="1.3"/><circle cx="7.2" cy="0" r="1.6" fill="#efebe9" stroke="none"/>`
        + `<path d="M-6 0 L8 0" stroke="#d7ccc8" stroke-width="0.9"/><path d="${vane}" stroke-width="1.4"/></g>`;
}
function hawkDiveL() {
    const HAWK_WING = 'M-3 4 C-8 -2 -16 -8 -28 -14 L-24 -9 L-29 -7 L-22 -4 L-26 -1 L-17 0 C-12 2 -7 6 -4 10 Z';
    return `<path d="M-4 -8 L-7 -19 L0 -15 L7 -19 L4 -8 Z" fill="#6d4c41" stroke-width="2"/>`
    + `<path d="${HAWK_WING}" fill="#8d6e63" stroke-width="2.2"/><path d="${HAWK_WING}" transform="scale(-1 1)" fill="#8d6e63" stroke-width="2.2"/>`
    + `<path d="M-16 -6 L-20 -10 M-12 -3 L-15 -7 M16 -6 L20 -10 M12 -3 L15 -7" stroke="#d7ccc8" stroke-width="1.3"/>`
    + `<ellipse cx="0" cy="1" rx="5.5" ry="11" fill="#a1887f" stroke-width="2.2"/><path d="M-2.5 -3 L2.5 -3 M-3 1 L3 1 M-2.5 5 L2.5 5" stroke="#efebe9" stroke-width="1.3"/>`
    + `<circle cx="0" cy="13" r="5.2" fill="#efebe9" stroke-width="2.2"/><path d="M-2.2 16.5 L0 22 L2.2 16.5 Z" fill="#ffca28" stroke-width="1.6"/>`
    + `<circle cx="-2" cy="12.5" r="1.1" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="2" cy="12.5" r="1.1" fill="${ICON_OUTLINE}" stroke="none"/>`;
}
function deerHead() {
    return `<path d="M24 22 C20 14 14 12 10 6 M14 13 L8 14 M19 17 L14 21 M40 22 C44 14 50 12 54 6 M50 13 L56 14 M45 17 L50 21" stroke-width="6"/>`
    + `<path d="M24 22 C20 14 14 12 10 6 M14 13 L8 14 M19 17 L14 21 M40 22 C44 14 50 12 54 6 M50 13 L56 14 M45 17 L50 21" stroke="#d7ccc8" stroke-width="2.6"/>`
    + `<path d="M22 28 L10 24 L16 32 Z M42 28 L54 24 L48 32 Z" fill="#c8915c" stroke-width="2.2"/>`
    + `<path d="M22 26 C22 20 42 20 42 26 L40 46 C38 54 26 54 24 46 Z" fill="#c8915c"/>`
    + `<path d="M26 44 C26 50 38 50 38 44 C36 41 28 41 26 44 Z" fill="#fff3e0" stroke-width="2"/><ellipse cx="32" cy="47" rx="3.2" ry="2.2" fill="${ICON_OUTLINE}" stroke="none"/>`
    + `<circle cx="27" cy="33" r="2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="37" cy="33" r="2" fill="${ICON_OUTLINE}" stroke="none"/>`
    + `<circle cx="26" cy="38" r="1.3" fill="#fff3e0" stroke="none"/><circle cx="38" cy="38" r="1.3" fill="#fff3e0" stroke="none"/>${shine(28, 26, 2.5, 1.5)}`;
}
// 吸血鬼的飛刃（月牙形，凸的那邊朝 +x）
function nightBladeL() { return '<path d="M-4 -13 C9 -9 13 5 3 13 C5 4 1 -6 -4 -13 Z" fill="#7c4dff" stroke-width="2.4"/><path d="M1 -9 C7 -5 9 2 6 8" stroke="#ede7f6" stroke-width="1.5"/>'; }
// 吸血鬼本人：高領披風＋白臉、美人尖、金眼，(x, y) 是身體中間（腳在 y + 22s）。ghost 是血影：半透明、虛線描邊
function vampCapeAt(x, y, s, fill, ghost = false) {
    const dash = ghost ? ' stroke-dasharray="4 3"' : '', op = ghost ? ' fill-opacity="0.65"' : '', w = (3 / s).toFixed(1);
    return `<g transform="translate(${x} ${y}) scale(${s})">`
        + `<path d="M0 -6 C-7 -6 -10 -2 -11 6 L-15 22 L-7 18 L0 22 L7 18 L15 22 L11 6 C10 -2 7 -6 0 -6 Z" fill="${fill}" stroke-width="${w}"${dash}${op}/>`
        + `<path d="M-5 -7 L-13 -18 L-9 -2 Z M5 -7 L13 -18 L9 -2 Z" fill="${fill}" stroke-width="${(2.4 / s).toFixed(1)}"${dash}${op}/>`
        + `<circle cx="0" cy="-12" r="6.5" fill="${ghost ? fill : '#ede7f6'}" stroke-width="${w}"${dash}${op}/>`
        + `<path d="M-6.2 -14 C-4 -19.5 4 -19.5 6.2 -14 L0 -11.5 Z" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<circle cx="-2.5" cy="-10.5" r="1.4" fill="#ffd54f" stroke="none"/><circle cx="2.5" cy="-10.5" r="1.4" fill="#ffd54f" stroke="none"/></g>`;
}
function batAt(x, y, s, fill = '#4527a0') {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${BAT_SHAPE}" fill="${fill}" stroke-width="${(2.8 / s).toFixed(1)}"/>`
        + `<circle cx="-3" cy="-2" r="1.7" fill="#ffd54f" stroke="none"/><circle cx="3" cy="-2" r="1.7" fill="#ffd54f" stroke="none"/></g>`;
}
function heartAt(x, y, s, fill) {
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(-32 -32)"><path d="${HEART_PATH}" fill="${fill}" stroke-width="${(3 / s).toFixed(1)}"/></g>`;
}
// 以 (cx, cy) 為圓心、半徑 r，從 a1 度順時針畫到 a2 度的弧
function arcD(cx, cy, r, a1, a2) {
    const pt = a => `${(cx + r * Math.cos(a * Math.PI / 180)).toFixed(1)} ${(cy + r * Math.sin(a * Math.PI / 180)).toFixed(1)}`;
    return `M${pt(a1)} A${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${pt(a2)}`;
}
// 箭頭（尖端在 (x, y)，朝 deg 度方向）
function arrowHeadAt(x, y, deg, len = 9, half = 6) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), p = (f, w) => `${(x - c * f - s * w).toFixed(1)} ${(y - s * f + c * w).toFixed(1)}`;
    return `M${x.toFixed(1)} ${y.toFixed(1)} L${p(len, -half)} L${p(len, half)} Z`;
}
// 劍痕的彎刀口：中間寬兩頭尖的彎月形（橘色、深色描邊），中間沿弧一道白亮的芯（跟遊戲裡 warrior.js 的 drawGash 同一個長相）
function gashIcon(x1, y1, x2, y2, w = 4.2, bend = 3.6) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l;
    const c = (k) => `${(mx + nx * k).toFixed(1)} ${(my + ny * k).toFixed(1)}`, at = (t) => `${(x1 + dx * t).toFixed(1)} ${(y1 + dy * t).toFixed(1)}`;
    return `<path d="M${x1} ${y1} Q${c(2 * (bend + w))} ${x2} ${y2} Q${c(2 * (bend - w))} ${x1} ${y1} Z" fill="#ffab40" stroke-width="2.2"/>`
        + `<path d="M${at(0.12)} Q${c(2 * bend)} ${at(0.88)}" stroke="#fff3c4" stroke-width="2.4"/>`;
}
// 爪痕：一道兩頭尖、中間寬、微微彎的白色刮痕
function clawSlash(x1, y1, x2, y2, w = 3.2) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l;
    const c = (k) => `${(mx + nx * k).toFixed(1)} ${(my + ny * k).toFixed(1)}`;
    return `<path d="M${x1} ${y1} Q${c(w * 2)} ${x2} ${y2} Q${c(-w * 0.4)} ${x1} ${y1} Z" fill="#eceff1" stroke-width="2.2"/>`;
}

// ---- 刺客四派的零件：彎刀（刀舞）、袖箭與護腕（袖箭）、鐮刀與鐵鏈（鎖鐮）。跟遊戲裡畫的同一個長相 ----
// 彎刀：朝 +x，刀柄纏布、銅護手，往 -y 彎的寬刃，刃口一道亮線
function scimitarL(L) {
    return `<rect x="0" y="-2.6" width="9" height="5.2" rx="1.6" fill="${GRIP}" stroke-width="2"/>`
        + `<path d="M2.5 -2.6 L4 2.6 M5.5 -2.6 L7 2.6" stroke="#8d6e63" stroke-width="1.1"/>`
        + `<rect x="9" y="-5.5" width="3.2" height="11" rx="1" fill="${BRASS}" stroke-width="2"/>`
        + `<path d="M12 -3.2 C${L * 0.45} -4 ${L * 0.8} -7 ${L} ${-L * 0.32} C${L * 0.9} ${-L * 0.05} ${L * 0.6} 4.5 12 3.6 Z" fill="${STEEL}" stroke-width="2.3"/>`
        + `<path d="M14 1.4 C${L * 0.5} 1.2 ${L * 0.78} -1.5 ${L * 0.93} ${-L * 0.24}" stroke="${EDGE_SHINE}" stroke-width="1.3"/>`;
}
// 一把彎刀擺在圓周上、刀身順著圓轉的方向（旋風）：圓心 (cx, cy)、半徑 r、在 deg 度的位置
export function scimitarOn(cx, cy, r, deg, L = 26) {
    const a = deg * Math.PI / 180;
    return placeAt(+(cx + Math.cos(a) * r).toFixed(1), +(cy + Math.sin(a) * r).toFixed(1), deg + 90, `<g transform="translate(${-L / 2} 0)">${scimitarL(L)}</g>`);
}
// 旋風的刀光：沿著圓周一段弧，前粗後細
export function whirlArc(cx, cy, r, a1, a2, color = '#eceff1', w = 3.5) {
    return duoStroke(arcD(cx, cy, r, a1, a2), color, w) + `<path d="${arcD(cx, cy, r, a2 - (a2 - a1) * 0.35, a2)}" stroke="#ffffff" stroke-width="${(w * 0.45).toFixed(1)}"/>`;
}
// 袖箭：朝 +x，尾巴一撮青色流蘇、銅環、細鋼針、菱形針頭（我方不用紅）
function sleeveDartL(L) {
    return `<path d="M5 0 C2 -4 -2 -5 -5 -4 L-3 0 L-5 4 C-2 5 2 4 5 0 Z" fill="#4dd0e1" stroke-width="2"/>`
        + `<path d="M3 -0.6 L-2 -2.4" stroke="#e0f7fa" stroke-width="1.1"/>`
        + `<rect x="4" y="-1.5" width="${L - 14}" height="3" rx="1.2" fill="${STEEL_DARK}" stroke-width="2"/>`
        + `<rect x="4" y="-2.8" width="3" height="5.6" rx="1" fill="${BRASS}" stroke-width="1.8"/>`
        + `<path d="M${L - 11} -3.6 L${L} 0 L${L - 11} 3.6 L${L - 9} 0 Z" fill="#eceff1" stroke-width="2"/>`
        + `<path d="M${L - 8.5} -1.3 L${L - 3} -0.3" stroke="${EDGE_SHINE}" stroke-width="1.1"/>`;
}
export function dart(x1, y1, x2, y2) { return placeAt(x1, y1, degOf(x1, y1, x2, y2), sleeveDartL(lenOf(x1, y1, x2, y2))); }
// 護腕：深色袖子 → 皮革護腕（兩條銅扣帶）→ 握拳的手；護腕上架一支鋼管機括（袖箭從右邊管口射出），朝 +x
function bracerL() {
    return `<path d="M-26 -6.5 L-14 -8 L-14 9 L-26 7.5 Z" fill="#37474f" stroke-width="2.5"/>`
        + `<path d="M10 -6 C17 -8.5 23 -6 23 0.5 C23 6.5 17 8.5 10 7 Z" fill="#ffcc80" stroke-width="2.5"/><path d="M15.5 -6.6 L15.5 -1.5 M19.5 -5 L19.5 -0.5" stroke-width="1.6"/>`
        + `<path d="M-14 -8 C-6 -9.5 4 -8.5 10 -6.5 L10 7.5 C4 9.5 -6 10.5 -14 9 Z" fill="#6d4c41" stroke-width="2.5"/>`
        + `<path d="M-12 -1 L8 0" stroke="#8d6e63" stroke-width="1.4"/>`
        + `<path d="M-8 -8.6 C-9.5 -3 -9.5 4 -8 9.6 M3 -8 C1.5 -3 1.5 4 3 8.8" stroke-width="4.4"/><path d="M-8 -8.6 C-9.5 -3 -9.5 4 -8 9.6 M3 -8 C1.5 -3 1.5 4 3 8.8" stroke="${BRASS}" stroke-width="2.2"/>`
        + `<rect x="-11" y="-14" width="25" height="6.5" rx="2.6" fill="${STEEL_DARK}" stroke-width="2.2"/>`
        + `<rect x="13" y="-15.5" width="4" height="9.5" rx="1.2" fill="${BRASS}" stroke-width="1.8"/>`
        + `<path d="M-8 -12.3 L11 -12.3" stroke="${EDGE_SHINE}" stroke-width="1.2"/>`;
}
// 鐮刀：朝 +x，柄尾一個鐵環、木柄、銅箍，柄頭彎出一片新月形的刃（往 -y，刃口朝柄、一道亮線）；flip = 刃改朝 +y
export function sickleL(s = 1, flip = false) {
    return `<g transform="scale(${s} ${flip ? -s : s})"><circle cx="-3.5" cy="0" r="3.4" stroke-width="4.5"/><circle cx="-3.5" cy="0" r="3.4" stroke="${STEEL_DARK}" stroke-width="2"/>`
        + rodL(23, 5, WOOD)
        + `<path d="M20 -2.5 C29 -5 32 -17 25 -29 C26.5 -19 23.5 -10 16.5 -2.5 Z" fill="${STEEL}" stroke-width="2.3"/>`
        + `<path d="M18.6 -5 C22.6 -10 24.6 -17 24.6 -24" stroke="${EDGE_SHINE}" stroke-width="1.3"/>`
        + `<rect x="18" y="-3.8" width="4.5" height="7.6" rx="1.2" fill="${BRASS}" stroke-width="2"/></g>`;
}
// 鐵鏈：沿著一條二次曲線排一節節鏈環（平放的橢圓與側立的短槓輪流）
export function chainCurve(x0, y0, cx, cy, x1, y1, n, color = STEEL_DARK) {
    let s = '';
    for (let i = 0; i <= n; i++) {
        const t = i / n, u = 1 - t;
        const x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1;
        const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
        s += placeAt(+x.toFixed(1), +y.toFixed(1), Math.atan2(dy, dx) * 180 / Math.PI, i % 2
            ? `<path d="M-3.4 0 L3.4 0" stroke-width="4.6"/><path d="M-2.6 0 L2.6 0" stroke="${color}" stroke-width="1.8"/>`
            : `<ellipse cx="0" cy="0" rx="3.8" ry="2.3" stroke-width="3.8"/><ellipse cx="0" cy="0" rx="3.8" ry="2.3" stroke="${color}" stroke-width="1.6"/>`);
    }
    return s;
}
// 鐵鏈沿著任意一條曲線排：at(t) 給 [x, y]，排 n+1 節
function chainAlong(at, n) {
    let s = '';
    for (let i = 0; i <= n; i++) {
        const [x, y] = at(i / n), [x2, y2] = at(Math.min(1, (i + 0.5) / n)), [x0, y0] = at(Math.max(0, (i - 0.5) / n));
        s += placeAt(+x.toFixed(1), +y.toFixed(1), Math.atan2(y2 - y0, x2 - x0) * 180 / Math.PI, i % 2
            ? `<path d="M-3.4 0 L3.4 0" stroke-width="4.6"/><path d="M-2.6 0 L2.6 0" stroke="${STEEL_DARK}" stroke-width="1.8"/>`
            : `<ellipse cx="0" cy="0" rx="3.8" ry="2.3" stroke-width="3.8"/><ellipse cx="0" cy="0" rx="3.8" ry="2.3" stroke="${STEEL_DARK}" stroke-width="1.6"/>`);
    }
    return s;
}
// 分銅：六角鐵錘，頂上一個吊環、上緣亮面
function weightAt(x, y, s) {
    const hex = [...Array(6)].map((_, i) => { const a = i * Math.PI / 3 + Math.PI / 6; return `${(x + Math.cos(a) * s).toFixed(1)} ${(y + Math.sin(a) * s * 1.1).toFixed(1)}`; }).join(' L');
    return `<circle cx="${x}" cy="${y - s * 1.1}" r="${s * 0.38}" fill="none" stroke-width="2.4"/><path d="M${hex} Z" fill="#546e7a" stroke-width="2.4"/>`
        + `<path d="M${x - s * 0.85} ${y - s * 0.5} L${x} ${y - s * 1.08} L${x + s * 0.85} ${y - s * 0.5} L${x} ${y - s * 0.2} Z" fill="#90a4ae" stroke="none"/>` + shine(x - s * 0.3, y - s * 0.7, s * 0.3, s * 0.15);
}
// 白骨：骨幹兩頭各兩顆骨節（len 長、r 骨節半徑）
function boneAt(x, y, len, r, rot) {
    return placeAt(x, y, rot, `<path d="M${-len / 2} ${-r * 0.7} L${len / 2} ${-r * 0.7} A${r} ${r} 0 1 1 ${len / 2 + r * 0.6} 0 A${r} ${r} 0 1 1 ${len / 2} ${r * 0.7} L${-len / 2} ${r * 0.7} A${r} ${r} 0 1 1 ${-len / 2 - r * 0.6} 0 A${r} ${r} 0 1 1 ${-len / 2} ${-r * 0.7} Z" fill="#fff8e1" stroke-width="2.2"/>`);
}
// 纏在怪身上的一圈鐵鏈（橢圓、前半圈畫在怪前面）
function chainLoop(cx, cy, rx, ry) {
    const n = Math.round((rx + ry) * 0.9);
    let s = '';
    for (let i = 0; i <= n; i++) {
        const a = Math.PI * i / n, x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
        s += placeAt(+x.toFixed(1), +y.toFixed(1), Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx) * 180 / Math.PI, i % 2
            ? `<path d="M-3 0 L3 0" stroke-width="4.4"/><path d="M-2.2 0 L2.2 0" stroke="${STEEL_DARK}" stroke-width="1.8"/>`
            : `<ellipse cx="0" cy="0" rx="3.4" ry="2.1" stroke-width="3.6"/><ellipse cx="0" cy="0" rx="3.4" ry="2.1" stroke="${STEEL_DARK}" stroke-width="1.5"/>`);
    }
    return s;
}
// 刀痕：一道兩頭尖的白色刀口（gold = 疊滿時的金色）
export function cutMark(x1, y1, x2, y2, gold = false) {
    return clawSlash(x1, y1, x2, y2, 4.2).replace('fill="#eceff1"', `fill="${gold ? '#ffe57f' : '#ffffff'}"`);
}
// 目標的金色準星（跟遊戲裡目標頭上那圈同一個樣子）
function targetReticle(cx, cy, r) {
    const tick = `M${cx} ${cy - r - 6} L${cx} ${cy - r + 5} M${cx} ${cy + r - 5} L${cx} ${cy + r + 6} M${cx - r - 6} ${cy} L${cx - r + 5} ${cy} M${cx + r - 5} ${cy} L${cx + r + 6} ${cy}`;
    return `<circle cx="${cx}" cy="${cy}" r="${r}" stroke-width="6.5"/><circle cx="${cx}" cy="${cy}" r="${r}" stroke="#ffc400" stroke-width="3"/>` + duoStroke(tick, '#ffc400', 3);
}
const POISON_DROP = (x, y, s = 1) => `<path d="M${x} ${y - 6 * s} C${x + 4.5 * s} ${y} ${x + 4.5 * s} ${y + 4.5 * s} ${x} ${y + 5 * s} C${x - 4.5 * s} ${y + 4.5 * s} ${x - 4.5 * s} ${y} ${x} ${y - 6 * s} Z" fill="#76ff03" stroke-width="2"/>`;
Object.assign(ICON_BODIES, {
    // ---- 刺客（rogue.js）的刀舞、袖箭、鎖鐮 ----
    // 刀舞（招式卡、流派）：刺客站在中間，兩把彎刀繞著他轉成一圈旋風
    bladedance: whirlArc(32, 34, 24, 200, 330) + whirlArc(32, 34, 24, 20, 150) + shadeAt(32, 38, 0.72, '#37474f')
        + scimitarOn(32, 34, 24, 330) + scimitarOn(32, 34, 24, 150),
    // 連舞（刀舞）：三圈越來越密、越來越亮的旋風疊在一起（越轉越快），外面兩道速度弧
    bladeCombo: `<g opacity="0.35">${whirlArc(32, 34, 26, 180, 300, '#b0bec5', 2.4)}</g><g opacity="0.65">${whirlArc(32, 34, 26, 40, 170, '#cfd8dc', 3)}</g>`
        + whirlArc(32, 34, 26, 300, 400) + shadeAt(32, 38, 0.62, '#37474f') + scimitarOn(32, 34, 26, 40) + scimitarOn(32, 34, 26, 160) + scimitarOn(32, 34, 26, 280)
        + duoStroke('M4 12 A30 30 0 0 1 20 3 M60 52 A30 30 0 0 1 44 61', '#ffffff', 2.4),
    // 穿梭（刀舞）：刺客從兩隻怪中間穿過去（身後一道速度線），兩隻怪身上各一道白色刀光
    bladeWeave: foe(14, 22, 0.36, '#9e9e9e') + foe(50, 44, 0.36, '#9e9e9e')
        + duoStroke('M2 54 L18 42 M6 60 L20 50', '#ffffff', 2.2) + shadeAt(32, 34, 0.6, '#37474f')
        + duoStroke('M6 16 L22 28', '#ffffff', 3) + duoStroke('M42 50 L58 38', '#ffffff', 3),
    // 刻痕（刀舞）：一把飛刀插在怪身上，旁邊刻出兩道刀痕（跟旋風割出來的一樣）
    knifeScar: foe(38, 36, 0.62, '#9e9e9e') + duoStroke('M30 24 L44 40 M36 20 L50 36', '#ffffff', 2.6)
        + placeAt(4, 58, -40, throwKnifeL(36)),
    // 破陣（刀舞）：旋風的邊上，一隻怪剛跨進來，身上一個大大的白色 X
    bladeBreach: whirlArc(26, 36, 24, 200, 470) + shadeAt(26, 40, 0.56, '#37474f') + scimitarOn(26, 36, 24, 110)
        + foe(50, 30, 0.42, '#9e9e9e') + duoStroke('M40 20 L60 40 M60 20 L40 40', '#ffffff', 3.4),
    // 嵌刃（刀舞）：一隻背上插滿三片刀片的怪，旁邊一隻碰到牠的怪身上迸出刀光
    bladeShard: foe(26, 38, 0.6, '#9e9e9e')
        + [[16, 16, -25], [26, 12, 0], [36, 16, 25]].map(([x, y, d]) => placeAt(x, y, d - 90, `<path d="M0 -3 L16 0 L0 3 Z" fill="#eceff1" stroke-width="1.8"/><rect x="-5" y="-3" width="5" height="6" fill="#5d4037" stroke-width="1.6"/>`)).join('')
        + foe(54, 48, 0.32, '#9e9e9e') + `<path d="${starPath(44, 44, 7, 3, 6)}" fill="#ffffff" stroke-width="1.6"/>`,
    // 頓刀（刀舞）：刺客雙腳一頓（腳下兩道橫線），旋風往內收緊成一圈發亮的刀光，圈裡兩隻怪身上刀痕變多
    bladeHalt: `<circle cx="32" cy="34" r="22" stroke="#ffffff" stroke-width="4"/><circle cx="32" cy="34" r="27" stroke="#b0bec5" stroke-width="2" stroke-dasharray="4 4"/>`
        + duoStroke('M18 12 L22 18 M46 12 L42 18 M10 34 L16 34 M48 34 L54 34', '#ffffff', 2)
        + shadeAt(32, 36, 0.6, '#37474f') + duoStroke('M20 58 L44 58', '#ffffff', 2.6),
    // 拾刃（刀舞）：地上插著一把彎刀（下面一圈白光），刺客的手往下伸去拔
    bladePickup: `<ellipse cx="32" cy="56" rx="18" ry="5" fill="#ffffff" opacity="0.3" stroke="none"/>`
        + `<path d="M29 26 Q26 42 32 56 Q37 42 35 26 Z" fill="#eceff1" stroke-width="2.4"/><path d="M31 30 Q29 42 32 51" stroke="#ffffff" stroke-width="1.4"/>`
        + `<rect x="24" y="22" width="16" height="4" fill="#ffca28" stroke-width="2"/><rect x="29.5" y="8" width="5" height="14" fill="#4e342e" stroke-width="2"/>`
        + duoStroke('M8 20 L20 20 M44 20 L56 20', '#ffffff', 2) + `<path d="M50 8 L52 4 L54 8 L58 10 L54 12 L52 16 L50 12 L46 10 Z" fill="#ffffff" stroke-width="1.2"/>`,
    // 承痕（稀有，刀舞）：一隻倒下的怪（灰白、X 眼）身上的三道刀痕化成銀光，飛到旁邊一隻怪身上
    scarInherit: `<g opacity="0.55">${foe(16, 46, 0.48, '#757575')}</g>` + duoStroke('M10 40 L16 46 M16 40 L10 46', '#ffffff', 1.6)
        + foe(46, 30, 0.52, '#9e9e9e') + duoStroke('M38 20 L52 34 M42 16 L56 30', '#ffffff', 2.4)
        + `<path d="M22 38 Q30 18 40 24" stroke="#ffffff" stroke-width="2.4" stroke-dasharray="3 3"/><circle cx="40" cy="24" r="4" fill="#ffffff" stroke-width="1.4"/>`,
    // 脫手（稀有，刀舞）：旋風離開刺客，飛到右上一隻怪身上轉，兩者之間一條虛線（會飛回來）
    bladeLoose: shadeAt(16, 44, 0.56, '#37474f') + `<path d="M20 34 L38 22" stroke="#eceff1" stroke-width="2" stroke-dasharray="4 4"/>`
        + foe(46, 18, 0.36, '#9e9e9e') + whirlArc(46, 18, 16, 160, 420) + scimitarOn(46, 18, 16, 60, 18) + scimitarOn(46, 18, 16, 240, 18),
    // 刀幕：一顆子彈被彎刀一刀劈成兩半，切口迸出火星。子彈畫成鐵灰：這是我方的狀態圖示，戰鬥畫面上紅色只給危險用
    bladeScreen: `<path d="M36.9 34.2 A10 10 0 0 1 55.1 25.8 Z" transform="translate(2 -4)" fill="#78909c"/><path d="M36.9 34.2 A10 10 0 0 0 55.1 25.8 Z" transform="translate(-2 4)" fill="#78909c"/>`
        + `<path d="M42 27 A5 5 0 0 1 50 24" transform="translate(2 -4)" stroke="#b0bec5" stroke-width="2"/>`
        + duoStroke('M57 40 L63 42 M58 46 L63 48', '#b0bec5', 2)
        + duoStroke('M6 50 Q28 38 60 22', '#ffffff', 3.5)
        + `${[[46, 30, 6], [38, 22, 3.5], [54, 38, 3.5]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.4, 4)}" fill="#fff59d" stroke-width="1.6"/>`).join('')}`
        + placeAt(4, 58, -24, scimitarL(30)),
    // 飲刃：彎刀砍過一隻怪，一縷綠光從牠身上捲起、飄成右上角一個綠色十字（回血）
    bladeDrink: foe(22, 42, 0.7, '#9e9e9e')
        + `<path d="M24 30 C22 18 34 14 40 20 C46 26 40 30 46 32" stroke-width="7"/><path d="M24 30 C22 18 34 14 40 20 C46 26 40 30 46 32" stroke="#a5d6a7" stroke-width="3.5"/>`
        + `<path d="M48 6 h8 v7 h7 v8 h-7 v7 h-8 v-7 h-7 v-8 h7 Z" fill="#66bb6a"/><path d="M50 8.5 v5" stroke="#c8e6c9" stroke-width="1.6"/>`
        + placeAt(4, 62, -42, scimitarL(40)),
    // 迴旋：旋風一圈套一圈往外長大，外圈掛著一把彎刀，四個箭頭往外推
    bladeReach: `<circle cx="32" cy="32" r="10" stroke="#b0bec5" stroke-width="2.5" stroke-dasharray="4 4"/>` + whirlArc(32, 32, 24, 120, 380)
        + [45, 135, 225, 315].map(d => `<path d="${arrowHeadAt(32 + Math.cos(d * Math.PI / 180) * 19, 32 + Math.sin(d * Math.PI / 180) * 19, d, 7, 5)}" fill="#eceff1" stroke-width="2"/>`).join('')
        + scimitarOn(32, 32, 24, 20, 24),
    // 餘刃：刺客帶著旋風往右上走，身後一路留下兩圈越來越淡的殘影刀光（各一把還在轉的彎刀）
    bladeEcho: `<g opacity="0.4">${whirlArc(13, 48, 10, 120, 330, '#b0bec5', 2.6)}${scimitarOn(13, 48, 10, 330, 16)}</g>`
        + `<g opacity="0.7">${whirlArc(27, 36, 12, 140, 350, '#b0bec5', 3)}${scimitarOn(27, 36, 12, 350, 18)}</g>`
        + whirlArc(45, 22, 15, 160, 380) + shadeAt(45, 26, 0.5, '#37474f') + scimitarOn(45, 22, 15, 20, 20),
    // 飛旋：旋風往外甩出三把飛刀，每把後面拖一道速度線
    bladeFling: whirlArc(24, 40, 14, 160, 420, '#eceff1', 3)
        + [[-80, 30, 18], [-35, 44, 26], [10, 48, 46]].map(([d, x, y]) => {
            const a = d * Math.PI / 180;
            return duoStroke(`M${(x - Math.cos(a) * 12).toFixed(1)} ${(y - Math.sin(a) * 12).toFixed(1)} L${(x - Math.cos(a) * 4).toFixed(1)} ${(y - Math.sin(a) * 4).toFixed(1)}`, '#eceff1', 2)
                + placeAt(x, y, d, throwKnifeL(20));
        }).join(''),
    // 千刃：刀痕疊滿發金光的那隻炸開，八把飛刀往四面八方射出去
    thousandBlades: `<path d="${starPath(32, 32, 22, 12, 8)}" fill="#fff59d" stroke-width="2.2"/>` + foe(32, 32, 0.5, '#9e9e9e')
        + cutMark(26, 30, 34, 38, true) + cutMark(31, 28, 38, 36, true)
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const d = i * 45 + 22.5, a = d * Math.PI / 180; return placeAt(+(32 + Math.cos(a) * 15).toFixed(1), +(32 + Math.sin(a) * 15).toFixed(1), d, throwKnifeL(17)); }).join(''),
    // 風暴眼：一道銀白的漩渦往外炸開，兩邊的怪被甩飛
    stormEye: duoStroke('M32 32 C36 32 37 27 33 25 C28 23 24 28 25 33 C26 40 35 43 41 38 C47 33 46 22 38 17 C30 12 18 16 15 27', '#eceff1', 3.5)
        + `<path d="${arrowHeadAt(14, 30, 105, 8, 5.5)}" fill="#eceff1" stroke-width="2"/>`
        + flungFoe(52, 50, 0.32, 0.7, 0.7, '#9e9e9e') + flungFoe(12, 50, 0.3, -0.7, 0.7, '#9e9e9e') + flungFoe(54, 12, 0.28, 0.7, -0.7, '#9e9e9e'),
    // 袖箭（招式卡、流派）：皮護腕上的鋼管機括扇形射出三支袖箭
    // 撿箭（袖箭）：地上斜插一支袖箭（下面一圈青光），刺客的手往下伸去撿，旁邊一個往上的弧形箭頭（裝回手腕）
    sleeveRecover: `<ellipse cx="34" cy="54" rx="16" ry="5" fill="#80deea" opacity="0.35" stroke="none"/>` + dart(40, 24, 32, 54)
        + placeAt(8, 30, -20, `<g transform="scale(0.7)">${bracerL()}</g>`)
        + `<path d="M50 50 Q60 30 46 16" stroke-width="5"/><path d="M50 50 Q60 30 46 16" stroke="#80deea" stroke-width="2.6"/><path d="M40 16 L48 10 L50 20 Z" fill="#80deea" stroke-width="1.8"/>`,
    // 退射（袖箭）：刺客往左退（腳邊往左的速度線），袖箭卻往右射向追來的怪，一扇多支
    sleeveRetreat: duoStroke('M2 44 L14 44 M4 52 L16 52', '#ffffff', 2.4) + shadeAt(22, 38, 0.62, '#37474f')
        + dart(30, 32, 50, 22) + dart(30, 34, 54, 32) + dart(30, 36, 50, 44) + foe(58, 30, 0.3, '#9e9e9e')
        + `<path d="M18 16 L6 16 L10 11 M6 16 L10 21" stroke="#ffffff" stroke-width="2.6"/>`,
    // 攢心（袖箭）：四支袖箭從四面八方同時射進中間那一隻的心口，心口一顆白星、外面一圈青色準心環
    sleeveFocus: foe(32, 34, 0.5, '#9e9e9e') + `<circle cx="32" cy="34" r="19" fill="none" stroke-width="4"/><circle cx="32" cy="34" r="19" fill="none" stroke="#80deea" stroke-width="2"/>`
        + dart(2, 8, 24, 28) + dart(62, 8, 40, 28) + dart(2, 60, 24, 40) + dart(62, 60, 40, 40)
        + `<path d="${starPath(32, 34, 7, 3, 5)}" fill="#ffffff" stroke-width="1.6"/>`,
    // 殘箭（袖箭）：刺客的紫色殘影手腕射出一扇袖箭，射向右邊的怪
    sleeveGhost: `<g opacity="0.75">${shadeAt(18, 36, 0.7, '#7e57c2')}</g>` + `<ellipse cx="18" cy="38" rx="14" ry="20" fill="#b39ddb" opacity="0.2" stroke="none"/>`
        + dart(28, 30, 50, 18) + dart(28, 32, 54, 32) + dart(28, 34, 50, 46) + foe(58, 32, 0.28, '#9e9e9e'),
    // 滿弦（袖箭）：護腕上一排袖箭裝得滿滿的（上面一圈亮光），最前面那支自己飛了出去
    sleeveOverflow: placeAt(10, 50, -30, bracerL()) + `<circle cx="22" cy="40" r="14" fill="#80deea" opacity="0.25" stroke="none"/>`
        + dart(16, 34, 30, 26) + dart(18, 38, 32, 30) + dart(20, 42, 34, 34) + dart(40, 22, 58, 10)
        + duoStroke('M36 30 L40 26 M38 36 L44 32', '#e0f7fa', 1.8),
    // 破空（袖箭）：一支袖箭從左到右飛很遠，身後拖長的速度線，越往右身上的青光越大越亮
    sleeveFar: `<circle cx="20" cy="32" r="4" fill="#e0f7fa" opacity="0.3" stroke="none"/><circle cx="34" cy="32" r="8" fill="#e0f7fa" opacity="0.45" stroke="none"/><circle cx="50" cy="32" r="14" fill="#e0f7fa" opacity="0.6" stroke="none"/>`
        + duoStroke('M4 32 L36 32 M10 24 L30 24 M10 40 L30 40', '#80deea', 2) + dart(38, 32, 60, 32),
    // 絆索（袖箭）：上下兩支袖箭並排往右飛，中間一條繃緊的細索，索上割過一隻怪
    sleeveWire: dart(8, 14, 30, 14) + dart(8, 52, 30, 52) + `<path d="M28 14 L28 52" stroke-width="4"/><path d="M28 14 L28 52" stroke="#b2ebf2" stroke-width="1.8"/>`
        + foe(40, 34, 0.42, '#9e9e9e') + duoStroke('M30 28 L48 40', '#e0f7fa', 2.4),
    // 行裝（稀有，袖箭）：刺客邊走邊射（腳下走路的速度線），護腕射出一支袖箭，後面跟著一支正在裝上的（半透明）
    sleeveWalkLoad: duoStroke('M2 50 L12 50 M4 58 L14 58', '#ffffff', 2.2) + shadeAt(22, 36, 0.62, '#37474f')
        + `<g opacity="0.45">${dart(26, 34, 40, 30)}</g>` + dart(40, 26, 60, 18)
        + `<path d="M6 20 Q14 10 24 14" stroke="#80deea" stroke-width="2.4" stroke-dasharray="3 3"/>`,
    // 千鈞（稀有，袖箭）：一支粗大的巨箭（三片大青羽、黃銅箍）貫穿一整排三隻怪
    sleeveMerge: foe(22, 30, 0.32, '#9e9e9e') + foe(36, 30, 0.32, '#9e9e9e') + foe(50, 30, 0.32, '#9e9e9e')
        + `<path d="M4 34 L-2 26 L10 34 L-2 42 Z" fill="#4dd0e1" stroke-width="2"/><rect x="4" y="31" width="46" height="6" fill="#78909c" stroke-width="2.2"/>`
        + `<rect x="14" y="30" width="3" height="8" fill="#ffca28" stroke-width="1.6"/><path d="M48 26 L62 34 L48 42 L51 34 Z" fill="#eceff1" stroke-width="2.2"/>`,
    sleevebow: placeAt(27, 47, -25, bracerL())
        + dart(36, 29, 48, 7) + dart(37, 30, 58, 16) + dart(37, 32, 61, 32),
    // 連發：左下的護腕往右上一支接一支射出袖箭：兩支前後拉開一大段（後面那支淡），前面那支打中小怪；每支旁邊一個「•」記一下是第幾發
    sleeveRapid: placeAt(10, 60, -35, `<g transform="scale(0.8)">${bracerL()}</g>`)
        + `<g opacity="0.6">${dart(14, 40, 28, 29)}</g>` + dart(34, 25, 48, 14)
        + foe(55, 10, 0.3, '#9e9e9e') + `<path d="${starPath(50, 13, 5, 2, 4)}" fill="#e0f7fa" stroke-width="1.6"/>`
        + [[24, 42], [44, 28]].map(([x, y], i) => [...Array(i + 1)].map((_, j) => `<circle cx="${x + j * 6}" cy="${y + j * 0}" r="2.4" fill="#80deea" stroke-width="1.3"/>`).join('')).join(''),
    // 強弩：一支袖箭一口氣穿過前後兩隻怪，從後面那隻背上穿出來
    sleevePierce: foe(22, 36, 0.55, '#9e9e9e') + foe(44, 32, 0.6, '#9e9e9e')
        + dart(2, 40, 62, 30)
        + `${[[22, 37], [44, 33]].map(([x, y]) => `<path d="${starPath(x, y, 5, 2, 4)}" fill="#e0f7fa" stroke-width="1.6"/>`).join('')}`,
    // 火藥箭：一支綁著褐色火藥管、引信冒火星的袖箭往右上飛，前面打中的怪身上炸開一團金白火光，旁邊幾團灰煙
    sleevePowder: `<circle cx="47" cy="22" r="13" fill="#78909c" stroke-width="2"/><circle cx="56" cy="31" r="7" fill="#90a4ae" stroke-width="2"/>`
        + `<path d="${starPath(45, 22, 15, 7, 8)}" fill="#ffd54f" stroke-width="2"/><path d="${starPath(45, 22, 7, 3.5, 8)}" fill="#fffde7" stroke="none"/>`
        + dart(4, 56, 36, 32)
        + `<rect x="13" y="43" width="11" height="8" rx="1" transform="rotate(-37 18.5 47)" fill="#6d4c41" stroke-width="2"/>`
        + duoStroke('M14 51 Q9 48 8 42', '#bcaaa4', 1.8) + `<path d="${starPath(8, 41, 4.5, 1.8, 5)}" fill="#ffd54f" stroke-width="1.4"/>`,
    // 快手：三支袖箭咻咻滑進護腕的機括，一圈青色的裝填箭頭
    sleeveQuick: placeAt(30, 52, 0, bracerL())
        + dart(4, 10, 22, 32) + dart(14, 6, 30, 30) + dart(26, 4, 38, 28)
        + duoStroke('M48 28 C58 24 60 40 52 46', '#4dd0e1', 2.6) + `<path d="${arrowHeadAt(50, 47, 140, 7, 5)}" fill="#4dd0e1" stroke-width="2"/>`,
    // 暗箭：怪一爪抓在護腕上（三道黃色爪痕），袖裡彈出的一支箭在極近的距離正中牠的臉
    sleeveRetort: placeAt(16, 50, -40, bracerL())
        + foe(45, 19, 0.74, '#9e9e9e')
        + duoStroke('M33 49 L43 61 M40 44 L50 56 M47 39 L57 51', '#fff59d', 3)
        + dart(23, 37, 43, 23) + `<path d="${starPath(44, 23, 6, 2.4, 4)}" fill="#e0f7fa" stroke-width="1.6"/>`,
    // 鎖鐮（招式卡、流派）：鐮刀的柄尾拖著一條鐵鏈，鏈子另一頭是一顆鐵錘
    // 分銅（鎖鐮）：鐵鏈另一頭的六角分銅甩出去，砸中右邊的怪、迸出白星
    chainWeight: chainCurve(4, 60, 8, 34, 26, 26, 6) + foe(50, 38, 0.46, '#9e9e9e')
        + `<path d="${starPath(40, 28, 9, 4, 8)}" fill="#ffffff" stroke-width="1.8"/>` + weightAt(30, 24, 8.5)
        + duoStroke('M14 14 Q20 8 28 10', '#eceff1', 2),
    // 繃鏈（鎖鐮）：拉成一直線的鐵鏈整條發亮、兩邊迸出白色裂紋，鐮刀那頭勾著一隻怪
    chainSnap: `<path d="M6 58 L46 18" stroke="#e0f7fa" stroke-width="11" opacity="0.5"/>` + chainCurve(6, 58, 26, 38, 46, 18, 8)
        + duoStroke('M14 42 L8 36 L12 33 M24 32 L18 25 L23 23 M28 46 L34 52 L31 56 M38 36 L44 42 L42 46', '#ffffff', 2)
        + foe(52, 14, 0.36, '#9e9e9e') + placeAt(44, 22, -45, sickleL(0.5)),
    // 碎骨（鎖鐮）：鐮刀勾住的怪頭上，一根白骨頭斷成兩截往兩邊翻，中間迸出裂紋
    chainCrack: foe(32, 46, 0.5, '#9e9e9e') + placeAt(22, 52, -30, sickleL(0.55)) + chainCurve(2, 62, 8, 60, 14, 56, 3)
        + boneAt(19, 18, 12, 4, 20) + boneAt(45, 18, 12, 4, -20)
        + duoStroke('M32 6 L32 12 M26 9 L29 13 M38 9 L35 13', '#ffffff', 2),
    // 撕扯（鎖鐮）：怪被鐵鏈往左拖（腳下拖痕），鐮刀咬住的地方噴出灰色碎布
    chainTear: chainCurve(2, 30, 14, 34, 26, 32, 4) + foe(40, 34, 0.5, '#9e9e9e') + placeAt(30, 33, 180, sickleL(0.5))
        + duoStroke('M44 54 L62 54 M48 60 L60 60', '#bcaaa4', 2.2)
        + `<path d="M48 16 L56 12 L55 16 L60 17 L52 21 Z M54 26 L62 25 L59 29 L63 31 L55 31 Z M44 10 L48 3 L49 7 L53 6 L48 12 Z" fill="#9e9e9e" stroke-width="1.6"/>`,
    // 抽鐮（鎖鐮）：鐮刀從怪身上拔出來高舉，一刀往下劈，身後一道白色月牙
    sickleRecut: foe(36, 44, 0.52, '#9e9e9e') + `<path d="M12 40 A26 26 0 0 1 46 10" fill="none" stroke-width="9"/><path d="M12 40 A26 26 0 0 1 46 10" fill="none" stroke="#ffffff" stroke-width="5"/>`
        + placeAt(30, 10, 10, sickleL(0.75, true)) + chainCurve(2, 62, 2, 30, 14, 40, 5),
    // 擰鐮（鎖鐮）：鐮刀插在怪身上，三道白弧繞著刀口轉一圈（擰）
    sickleTwist: foe(32, 36, 0.56, '#9e9e9e') + placeAt(22, 46, -60, sickleL(0.6))
        + [0, 120, 240].map(r => placeAt(32, 34, r, `<path d="M0 -17 A17 17 0 0 1 14.7 8.5" fill="none" stroke-width="5"/><path d="M0 -17 A17 17 0 0 1 14.7 8.5" fill="none" stroke="#ffffff" stroke-width="2.4"/><path d="M14.7 8.5 L10 2 L18 4 Z" fill="#ffffff" stroke-width="1.4"/>`)).join(''),
    // 繞斬（鎖鐮）：鐵鏈繞著中間那隻怪掃過半圈（白色刀光帶箭頭），掃完牠身上一個交叉斬痕
    chainCircle: foe(32, 34, 0.46, '#9e9e9e') + `<path d="M8 34 A24 24 0 0 1 56 34" fill="none" stroke-width="8"/><path d="M8 34 A24 24 0 0 1 56 34" fill="none" stroke="#ffffff" stroke-width="4"/><path d="M50 30 L60 30 L56 40 Z" fill="#ffffff" stroke-width="1.6"/>`
        + duoStroke('M26 30 L38 42 M38 30 L26 42', '#ffffff', 2.4) + chainCurve(2, 62, 4, 50, 8, 38, 4),
    // 無盡鏈（稀有，鎖鐮）：一條鐵鏈繞成橫躺的 8 字（沒有盡頭），一頭掛著鐮刀
    endlessChain: chainAlong(t => { const a = t * Math.PI * 2; const d = 1 + Math.sin(a) ** 2; return [32 + 26 * Math.cos(a) / d, 32 + 26 * Math.sin(a) * Math.cos(a) / d]; }, 22)
        + `<ellipse cx="32" cy="32" rx="30" ry="16" fill="#e0f7fa" opacity="0.18" stroke="none"/>` + placeAt(54, 40, 40, sickleL(0.5)),
    // 絞索（稀有，鎖鐮）：一整圈鐵鏈套住中間的怪往裡收，外圈四個往內的白色箭頭
    chainNoose: foe(32, 34, 0.4, '#9e9e9e') + chainAlong(t => [32 + 19 * Math.cos(t * Math.PI * 2), 32 + 19 * Math.sin(t * Math.PI * 2)], 18)
        + [0, 90, 180, 270].map(r => placeAt(32, 32, r, `<path d="M0 -23 L-5 -29 L5 -29 Z" fill="#ffffff" stroke-width="1.6"/>`)).join(''),
    kusarigama: chainCurve(14, 56, 34, 64, 50, 50, 9)
        + `<circle cx="52" cy="47" r="7.5" fill="#78909c" stroke-width="2.5"/>${shine(49.5, 44.5, 2.4, 1.5)}`
        + placeAt(17, 54, -72, sickleL(1.2, true)),
    // 絆鏈：一條拉直的鐵鏈橫在腳邊，一隻怪被絆得整隻往前栽、頭上冒金星
    chainTrip: placeAt(35, 27, 30, foe(0, 0, 0.88, '#9e9e9e'))
        + dazeStars([[12, 13, 4.8], [24, 5, 3.8]])
        + duoStroke('M54 11 L61 7 M57 21 L63 20', '#eceff1', 2.2)
        + chainCurve(1, 48, 28, 62, 63, 48, 9)
        + `<path d="${starPath(27, 53, 6.5, 2.6, 4)}" fill="#ffffff" stroke-width="1.6"/>`,
    // 抖鏈：鐮刀勾住右邊的怪，鐵鏈中段整截鼓成一個發光的波峰往牠衝；波峰上方一隻小怪被彈飛
    chainWave: `<path d="M14 46 Q25 16 36 46" stroke="#e0f7fa" stroke-width="10" opacity="0.6"/>`
        + foe(52, 36, 0.55, '#9e9e9e')
        + chainCurve(2, 46, 8, 46, 14, 46, 2) + chainCurve(14, 46, 25, 16, 36, 46, 6) + chainCurve(36, 46, 39, 45, 42, 43, 1)
        + duoStroke('M2 36 L9 36 M4 30 L10 30', '#eceff1', 2)
        + placeAt(42, 42, -20, sickleL(0.75, true))
        + foe(25, 9, 0.28, '#9e9e9e') + duoStroke('M19 20 L18 24 M31 20 L32 24', '#eceff1', 2)
        + `<path d="${starPath(25, 30, 5, 2, 4)}" fill="#ffffff" stroke-width="1.5"/>`,
    // 鐮陣：兩把鐮刀交叉，兩條鐵鏈在底下接成一條（好幾把鐮刀一起甩）
    chainTwin: chainCurve(12, 58, 22, 64, 32, 60, 4) + chainCurve(52, 58, 42, 64, 32, 60, 4)
        + placeAt(12, 58, -52, sickleL(1.3, true)) + placeAt(52, 58, -128, sickleL(1.3)),
    // 收鐮：鐮刀沿著弧線飛回手上，路上順手割了一隻怪一刀
    chainReturn: placeAt(26, 54, 0, `<g transform="scale(0.85)">${bracerL()}</g>`)
        + `<path d="M40 12 C62 16 64 38 50 46" stroke="#eceff1" stroke-width="2.6" stroke-dasharray="4 4"/><path d="${arrowHeadAt(47, 48, 140, 8, 5.5)}" fill="#eceff1" stroke-width="2"/>`
        + foe(55, 28, 0.42, '#9e9e9e') + cutMark(47, 20, 62, 36)
        + placeAt(14, 12, 10, sickleL(0.85)),
    // 甩鏈：正中間一隻皮護腕，手上的鐵鏈繞成一整圈甩出去（外面一道淡銀弧光），三隻怪被甩向三個方向
    chainFling: duoStroke('M32 4 A28 28 0 0 1 60 32', '#eceff1', 2.6) + duoStroke('M32 60 A28 28 0 0 1 4 32', '#eceff1', 2.6)
        + chainLoop(32, 32, 19, 19) + placeAt(64, 64, 180, chainLoop(32, 32, 19, 19))
        + flungFoe(57, 55, 0.34, 0.7, 0.7, '#9e9e9e') + flungFoe(7, 9, 0.34, -0.7, -0.7, '#9e9e9e')
        + placeAt(32, 33, -30, `<g transform="scale(0.42)">${bracerL()}</g>`),
    // 毒泉：腳下那條毒跡上湧出一柱綠色毒水，柱頂鼓成一團，往兩邊甩出毒滴
    venomSpring: `<path d="M62 56 C48 50 42 60 30 58 C18 56 12 62 2 57" stroke-width="12"/><path d="M62 56 C48 50 42 60 30 58 C18 56 12 62 2 57" stroke="#7cb342" stroke-width="8"/>`
        + `<ellipse cx="32" cy="55" rx="15" ry="5" fill="#76ff03" stroke-width="2.4"/>`
        + `<path d="M26 55 C27 44 24 32 19 22 C20 8 44 8 45 22 C40 32 37 44 38 55 Z" fill="#ccff90" stroke-width="2.6"/>`
        + `<path d="M29 52 C29 42 27 32 23 23" stroke="#ffffff" stroke-width="1.8"/>${shine(27, 15, 3.5, 2.2)}`
        + duoStroke('M17 14 Q10 14 8 24 M47 14 Q54 14 56 24', '#ccff90', 2)
        + POISON_DROP(8, 31, 1.1) + POISON_DROP(56, 31, 1.1) + POISON_DROP(13, 44, 0.8) + POISON_DROP(51, 44, 0.8),
    // 落刃：一把彎刀刀尖朝下從天上砸在一隻怪頭上，兩邊速度線，腳下炸開一圈刀光
    bladeDrop: `<ellipse cx="32" cy="56" rx="26" ry="6" stroke-width="6"/><ellipse cx="32" cy="56" rx="26" ry="6" stroke="#eceff1" stroke-width="3"/>`
        + foe(32, 45, 0.62, '#9e9e9e') + cutMark(24, 44, 31, 52) + cutMark(34, 42, 41, 50)
        + duoStroke('M20 2 L20 16 M44 2 L44 16 M14 10 L14 20 M50 10 L50 20', '#eceff1', 2)
        + placeAt(33, 0, 90, scimitarL(30))
        + `<path d="${starPath(31, 31, 8, 3, 4)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 倒鉤：一隻怪背上插著兩支袖箭往右走，身後一路撕出白色碎屑
    barbDart: foe(36, 36, 0.72, '#9e9e9e')
        + dart(10, 10, 30, 28) + dart(4, 26, 26, 36)
        + `${[[29, 28], [25, 36]].map(([x, y]) => `<path d="${starPath(x, y, 5, 2, 4)}" fill="#e0f7fa" stroke-width="1.5"/>`).join('')}`
        + duoStroke('M4 50 L14 50 M8 58 L18 58', '#eceff1', 2)
        + cutMark(14, 44, 20, 40) + `<circle cx="22" cy="52" r="2.4" fill="#eceff1" stroke-width="1.3"/><circle cx="12" cy="40" r="1.8" fill="#eceff1" stroke-width="1.2"/>`,
    // 旋鐮：鐵鏈勾住中間那隻怪，鐮刀繞著牠轉一圈，割到圈上兩隻小怪
    sickleSpin: whirlArc(36, 30, 22, 60, 320, '#eceff1', 3.5)
        + foe(36, 32, 0.5, '#9e9e9e') + chainCurve(2, 62, 12, 50, 30, 40, 7)
        + foe(12, 14, 0.36, '#9e9e9e') + cutMark(8, 13, 15, 20) + foe(58, 50, 0.36, '#9e9e9e') + cutMark(54, 49, 61, 56)
        + placeAt(40, 0.5, 50, sickleL(0.85)),
    // 黏毒：中毒的怪腳下一灘綠毒液，三條毒絲黏住牠，身後的速度線拖不動
    stickyVenom: `<ellipse cx="32" cy="53" rx="27" ry="8.5" fill="#9ccc65" stroke-width="2.6"/>`
        + `<ellipse cx="26" cy="51" rx="11" ry="2.4" fill="#dcedc8" stroke="none" opacity="0.8"/>`
        + foe(34, 26, 0.6, '#9e9e9e')
        + [[21, 4], [34, 0], [47, -4]].map(([x, b]) => duoStroke(`M${x} 53 Q${x + b} 46 ${x + b / 2} 37`, '#76ff03', 3.6)
            + `<circle cx="${x + b * 0.6}" cy="45" r="3.4" fill="#ccff90" stroke-width="1.8"/>`).join('')
        + duoStroke('M2 22 L10 22 M4 31 L11 31', '#eceff1', 2)
        + POISON_DROP(54, 12, 0.9) + POISON_DROP(14, 10, 0.7),
    // 刀氣：左邊一小圈旋風，劈出一道往右飛的銀白月牙，砍過右邊兩隻怪
    bladeWave: whirlArc(13, 46, 9, 120, 420, '#eceff1', 2.6)
        + foe(54, 16, 0.34, '#9e9e9e') + foe(55, 48, 0.34, '#9e9e9e')
        + duoStroke('M6 22 L18 22 M4 30 L14 30', '#e0f7fa', 2)
        + `<path d="M24 5 Q60 32 24 59 Q40 32 24 5 Z" fill="#cfd8dc" stroke-width="2.6"/>`
        + `<path d="M28 11 Q53 32 28 53" stroke="#ffffff" stroke-width="2.4"/>`
        + `<path d="M26 18 Q36 32 26 46" stroke="#b2ebf2" stroke-width="1.6"/>`
        + cutMark(50, 10, 58, 20) + cutMark(51, 42, 59, 52),
    // 迴箭：袖箭繞著一隻怪飛出去又折回來（虛線軌跡），去程、回程各打中牠一次
    returnDart: `<path d="M6 47 L34 47 C60 47 60 17 34 17 L26 17" stroke-width="6" stroke-dasharray="6 4"/>`
        + `<path d="M6 47 L34 47 C60 47 60 17 34 17 L26 17" stroke="#80deea" stroke-width="2.6" stroke-dasharray="6 4"/>`
        + foe(44, 33, 0.42, '#9e9e9e')
        + `<path d="${starPath(49, 45, 6, 2.4, 4)}" fill="#e0f7fa" stroke-width="1.6"/><path d="${starPath(49, 20, 6, 2.4, 4)}" fill="#e0f7fa" stroke-width="1.6"/>`
        + dart(30, 17, 6, 17),
    // 猛扯：手上的鐵鏈一下繃得筆直、整條發白光，勾在怪身上的鐮刀那一點炸開一顆白星
    chainYank: `<path d="M5 59 L42 22" stroke="#e0f7fa" stroke-width="10" opacity="0.55"/>`
        + chainCurve(5, 59, 23.5, 40.5, 42, 22, 8)
        + foe(48, 18, 0.5, '#9e9e9e')
        + placeAt(38, 28, -45, sickleL(0.62))
        + `<path d="${starPath(42, 21, 11, 4.5, 8)}" fill="#ffffff" stroke-width="2"/>`
        + duoStroke('M8 42 L14 36 M22 56 L28 50', '#eceff1', 2),
    // 奪命鐮：刺客把鐮刀甩成一整圈，鐮刀拖著一道銀色的弧光
    reaperSpin: whirlArc(32, 34, 24, 40, 330, '#eceff1', 3.5) + shadeAt(32, 38, 0.66, '#37474f')
        + chainCurve(34, 34, 40, 26, 50, 20, 3) + placeAt(50, 20, -40, sickleL(0.8)),
    // 流星錘：鐵鏈拴住一隻怪甩成一圈，撞上另一隻怪
    meteorFlail: whirlArc(26, 36, 20, 60, 330, '#eceff1', 3) + chainCurve(26, 36, 32, 28, 40, 22, 3)
        + `<circle cx="26" cy="36" r="4" fill="${STEEL_DARK}" stroke-width="2.2"/>`
        + foe(44, 18, 0.42, '#9e9e9e') + `<path d="${starPath(55, 28, 8, 3, 6)}" fill="#fff59d" stroke-width="1.8"/>` + flungFoe(58, 48, 0.3, 0.3, 0.95, '#9e9e9e'),
    // 追魂：一支袖箭拐著彎追上一隻想逃的怪，身後拖一縷青色的魂光
    homingDarts: `<path d="M4 54 C14 30 26 56 34 34" stroke="#4dd0e1" stroke-width="3" stroke-dasharray="3 5"/>`
        + dart(30, 40, 48, 22) + foe(52, 18, 0.42, '#9e9e9e')
        + duoStroke('M58 32 L62 34 M56 36 L60 40', '#ffe0b2', 2),
    // 連環：袖箭打倒一隻怪，從牠身上分裂出兩支，射向後面的兩隻
    splitDarts: dart(2, 46, 22, 38) + `<path d="${starPath(26, 36, 9, 3.5, 6)}" fill="#e0f7fa" stroke-width="1.8"/>` + foe(26, 36, 0.36, '#9e9e9e')
        + dart(30, 32, 44, 16) + dart(32, 38, 48, 48) + foe(54, 12, 0.3, '#9e9e9e') + foe(56, 52, 0.3, '#9e9e9e'),
    // 毒刃（刀舞＋劇毒）：彎刀繞成一圈旋風，刀光是毒綠色的，一路往下滴毒
    venomWhirl: whirlArc(32, 30, 22, 150, 400, '#9ccc65', 4) + scimitarOn(32, 30, 22, 40, 26)
        + POISON_DROP(14, 50) + POISON_DROP(30, 58, 0.8) + POISON_DROP(46, 54, 0.9),
    // 毒鏈（鎖鐮＋劇毒）：鐵鏈泡過毒、鏈環發綠，一路滴毒，鐮刀勾住一隻中毒的怪
    venomChain: chainCurve(4, 14, 18, 52, 38, 34, 8, '#9ccc65') + foe(48, 30, 0.5, '#aed581') + placeAt(38, 34, -30, sickleL(0.8, true))
        + POISON_DROP(12, 40, 0.8) + POISON_DROP(20, 54, 0.9) + POISON_DROP(32, 58, 0.7),
    // 鉤箭（袖箭＋鎖鐮）：鐮刀勾住右邊的大怪，袖箭把左邊的小怪撞向牠
    hookDarts: foe(48, 36, 0.66, '#9e9e9e') + chainCurve(62, 62, 60, 50, 54, 42, 3) + placeAt(54, 42, -140, sickleL(0.6))
        + flungFoe(24, 34, 0.36, 0.95, 0, '#9e9e9e') + dart(2, 50, 18, 40)
        + duoStroke('M30 50 L38 50', '#4dd0e1', 2.4) + `<path d="${arrowHeadAt(42, 50, 0, 7, 5)}" fill="#4dd0e1" stroke-width="2"/>`,
    // 新目標（標記的飄字）：金色準星框住一隻怪
    rogueMark: targetReticle(32, 32, 20) + foe(32, 32, 0.55, '#9e9e9e'),
    // 刺殺（目標倒下的飄字）：金色準星框住一顆骷髏頭
    rogueTarget: targetReticle(32, 32, 20) + skullAt(32, 32, 0.42),
    // 局外：刀痕上限 —— 四道刀口一道比一道長，最上面那道是疊滿的金色
    scarStacks: cutMark(14, 54, 30, 46) + cutMark(12, 42, 36, 32) + cutMark(12, 30, 42, 18) + cutMark(14, 16, 50, 4, true),
    // 局外：袖箭上限 —— 護腕的機括裡插滿一排袖箭
    sleeveStock: [16, 23, 30, 37, 44].map((x, i) => dart(x, 44, x + 2, 6 + (i % 2) * 4)).join('') + placeAt(30, 52, 0, `<g transform="scale(1.2)">${bracerL()}</g>`),
    // 局外：鐵鏈長度 —— 一條拉直的長鐵鏈，底下一道左右箭頭量長度
    chainReach: chainCurve(6, 26, 30, 26, 46, 26, 8) + placeAt(46, 26, -20, sickleL(0.75))
        + duoStroke('M10 50 L54 50', '#eceff1', 2.6) + `<path d="${arrowHeadAt(6, 50, 180, 8, 5.5)}" fill="#eceff1" stroke-width="2"/><path d="${arrowHeadAt(58, 50, 0, 8, 5.5)}" fill="#eceff1" stroke-width="2"/>`,
});
// ---- 精靈：風行、陷阱、月光（elf.js）----
// 月光一派用銀藍色的月（MOON_SILVER），跟別的職業那顆暖黃的月（moon、huntMoon）分得開
const MOON_SILVER = '#e1f5fe', MOON_BLUE = '#81d4fa', MOON_GLOW = 'rgba(179,229,252,0.45)', WIND = '#b2ebf2', WIND_DEEP = '#4dd0e1';
// 新月：凸的那邊朝左、兩個尖朝右，以 (x, y) 為中心、半徑 r，rot 轉幾度
function crescentAt(x, y, r, rot = 0, fill = MOON_SILVER) {
    return `<g transform="translate(${x} ${y}) rotate(${rot})"><path d="M0 ${-r} A${r} ${r} 0 0 0 0 ${r} A${(r * 0.55).toFixed(1)} ${r} 0 0 1 0 ${-r} Z" fill="${fill}" stroke-width="2.5"/>`
        + `<path d="M${(-r * 0.62).toFixed(1)} ${(-r * 0.45).toFixed(1)} Q${(-r * 0.78).toFixed(1)} 0 ${(-r * 0.62).toFixed(1)} ${(r * 0.45).toFixed(1)}" stroke="#ffffff" stroke-width="1.4"/></g>`;
}
// 地上的月光圈（斜著看的橢圓）：淡藍的光、深色描邊、裡面一圈銀色虛線
function moonRing(cx, cy, rx, ry) {
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${MOON_GLOW}" stroke-width="3"/>`
        + `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" stroke="${MOON_BLUE}" stroke-width="1.6"/>`
        + `<ellipse cx="${cx}" cy="${cy}" rx="${(rx * 0.8).toFixed(1)}" ry="${(ry * 0.8).toFixed(1)}" stroke="${MOON_SILVER}" stroke-width="1.4" stroke-dasharray="3 4"/>`;
}
// 月光矛（同遊戲裡 SHAPE_SPRITES.moonSpear）：白色細桿、新月形的銀刃、尾巴一截藍光；朝 +x
function moonSpearL(len) {
    const h = len - 12;
    return `<path d="M0 0 L${(len * 0.45).toFixed(1)} 0" stroke="${MOON_BLUE}" stroke-width="5" opacity="0.6"/>`
        + rodL(h + 2, 3, '#eceff1')
        + `<path d="M${h} -5.5 Q${len - 3} -4.5 ${len} 0 Q${len - 3} 4.5 ${h} 5.5 Q${h + 5} 0 ${h} -5.5 Z" fill="${MOON_SILVER}" stroke-width="2.2"/>`
        + `<path d="M${h + 2.5} -3.4 Q${len - 4} -2.8 ${len - 1.5} -0.6" stroke="#ffffff" stroke-width="1.1"/>`;
}
// 松果（同遊戲裡 drawPinecone）：褐色毬果、一排排鱗片、鱗尖一點松脂
function pineconeAt(x, y, s, rot = 0) {
    const rows = [[-10, 3, 5.5], [-5, 4, 8], [0, 4, 8.6], [5, 4, 8], [10, 3, 5.5]];
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 -13 L1.5 -18" stroke-width="3.2"/><path d="M0 -13 L1.5 -18" stroke="#6d4c41" stroke-width="1.6"/>`
        + `<ellipse cx="0" cy="0" rx="9.5" ry="14" fill="#5d4037" stroke-width="2.4"/>`
        + rows.map(([ry, n, hw], r) => Array.from({ length: n }, (_, k) => {
            const px = -hw + 2 * hw * (k + 0.5) / n;
            return `<path d="M${(px - 2.8).toFixed(1)} ${ry - 2} Q${px.toFixed(1)} ${ry + 4.5} ${(px + 2.8).toFixed(1)} ${ry - 2} Z" fill="${r % 2 ? '#8d6e63' : '#a1887f'}" stroke-width="1.4"/>`
                + `<circle cx="${px.toFixed(1)}" cy="${ry + 1.8}" r="0.8" fill="#ffd54f" stroke="none"/>`;
        }).join('')).join('')
        + `<ellipse cx="-3.6" cy="-4" rx="1.8" ry="5" transform="rotate(15 -3.6 -4)" fill="${ICON_SHINE}" stroke="none"/></g>`;
}
Object.assign(ICON_BODIES, {
    // 流派「風行」：青色的弓邊跑邊射，箭往前飛，腳下捲起兩道風
    windrunner: duoStroke('M4 50 C14 42 22 56 34 48 C40 44 46 46 48 50', WIND, 2.6) + duoStroke('M12 59 C22 54 30 62 42 58', '#80deea', 2.2)
        + bow(22, 28, 21, -18, '#26c6da') + arrow(8, 33, 60, 15, '#e0f7fa', WIND_DEEP),
    // 疾風（狀態）：一道捲起來的旋風，兩片葉子被捲著飛
    gale: duoStroke('M6 42 C4 22 28 10 44 20 C56 28 48 44 36 40 C29 38 31 29 38 30', WIND, 3.2) + duoStroke('M8 54 L40 54 C52 54 58 46 52 40', '#80deea', 2.6)
        + leafAt(44, 8, 12, 30, '#81c784') + leafAt(14, 30, 11, -50, '#66bb6a'),
    // 雷箭：一支帶黃色雷光的箭射中左上那隻怪，一道閃電從牠身上跳到右下另一隻
    thunderArrow: foe(15, 14, 0.42) + arrow(2, 62, 22, 24, STEEL, WIND_DEEP, 1.05)
        + `<g transform="translate(12 44) scale(0.6)">${boltAt(0, 0)}</g>`
        + `<path d="${starPath(22, 22, 8, 3.2, 7)}" fill="#fff176" stroke-width="1.8"/>`
        + `<path d="M27 24 L40 28 L34 35 L49 41" stroke-width="7.5"/><path d="M27 24 L40 28 L34 35 L49 41" stroke="#fff176" stroke-width="4"/>`
        + foe(52, 50, 0.42) + `<path d="${starPath(48, 42, 6.5, 2.6, 6)}" fill="#fff176" stroke-width="1.8"/>`,
    // 爆裂松果：一顆松果從弧線上飛過來，在怪頭上炸開，鱗片四濺
    pinecone: `<path d="M4 58 C10 30 22 22 30 26" stroke="#d7ccc8" stroke-width="2.2" stroke-dasharray="3 4"/>`
        + foe(44, 46, 0.5)
        + `<path d="${starPath(44, 24, 18, 8, 9)}" fill="#ffcc80" stroke-width="2.4"/><path d="${starPath(44, 24, 10, 5, 9)}" fill="#fff59d" stroke="none"/>`
        + [[60, 10, 30], [26, 8, -40], [62, 34, 80]].map(([x, y, r]) => `<path d="M${x - 3} ${y - 2} Q${x} ${y + 4} ${x + 3} ${y - 2} Z" transform="rotate(${r} ${x} ${y})" fill="#a1887f" stroke-width="1.6"/>`).join('')
        + pineconeAt(18, 38, 0.95, -25),
    // 荊棘叢：地上冒出一叢帶刺的藤蔓，一隻怪被纏在裡面
    thornBush: `<ellipse cx="32" cy="54" rx="28" ry="7" fill="#33691e" stroke-width="3"/>` + foe(32, 32, 0.6)
        + [['M8 54 C6 36 16 26 24 30', '#558b2f'], ['M22 56 C18 40 30 30 34 18', '#689f38'], ['M40 56 C42 40 52 34 56 22', '#558b2f'], ['M54 54 C60 44 58 36 50 32', '#689f38']]
            .map(([d, c]) => duoStroke(d, c, 3.2)).join('')
        + [[8, 44, 200], [14, 32, 250], [22, 44, 160], [30, 26, 210], [44, 44, 20], [50, 30, -30], [58, 42, 30], [26, 36, 330]]
            .map(([x, y, r]) => placeAt(x, y, r, `<path d="M-2 0 L0 -5.5 L2 0 Z" fill="#e6ee9c" stroke-width="1.4"/>`)).join('')
        + leafAt(18, 50, 9, -140, '#7cb342') + leafAt(46, 50, 9, -40, '#7cb342'),
    // 地穴：地上一個黑洞，一隻怪往下掉、只剩上半身露在洞口
    trapPit: `<path d="M2 36 L62 36 L62 64 L2 64 Z" fill="#6d4c41" stroke="none"/>`
        + `<ellipse cx="32" cy="40" rx="24" ry="9" fill="#120c14" stroke-width="3"/>`
        + foe(32, 34, 0.62)
        + `<path d="M2 40 L8 40 A24 9 0 0 0 56 40 L62 40 L62 64 L2 64 Z" fill="#6d4c41" stroke="none"/>`
        + `<path d="M8 40 A24 9 0 0 0 56 40" stroke-width="3"/><path d="M11 43 A21 7 0 0 0 53 43" stroke="#8d6e63" stroke-width="1.6"/>`
        + [[10, 52], [24, 58], [44, 56], [54, 50]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="${3 + i % 2}" ry="2.2" fill="#9e9e9e" stroke-width="1.6"/>`).join('')
        + duoStroke('M14 22 L14 30 M50 22 L50 30', '#d7ccc8', 1.8) + `<path d="M11 27 L14 31 L17 27 M47 27 L50 31 L53 27" stroke="#d7ccc8" stroke-width="1.6"/>`,
    // 窩弓：三根木棍綁成的腳架，頂上一把上好橘羽短矢的弩朝右上（同遊戲裡 drawNestBow）
    nestBow: `<ellipse cx="30" cy="60" rx="17" ry="3.5" fill="rgba(0,0,0,0.3)" stroke="none"/>`
        + duoStroke('M30 38 L13 60 M30 38 L47 60 M30 38 L32 55', '#8d6e63', 4.4)
        + `<ellipse cx="30" cy="39" rx="5.5" ry="3.4" fill="#d7b98e" stroke-width="2"/>`
        + crossbow(30, 30, -32, 1.15, '#ffcc80'),
    // 流派「月光」：一彎銀月，月光斜斜灑下來，在地上照出一個發光的圈
    moonlight: `<path d="M34 16 L50 16 L60 52 L4 52 Z" fill="${MOON_GLOW}" stroke="none"/>` + moonRing(32, 52, 27, 8) + crescentAt(42, 16, 13, -20)
        + [[16, 30, 2.4], [56, 34, 2], [24, 44, 1.6]].map(([x, y, r]) => `<path d="${starPath(x, y, r * 2, r * 0.8, 4)}" fill="#ffffff" stroke-width="1.2"/>`).join(''),
    // 滿月：一輪有坑洞的銀色滿月，外面一圈往外推的光（圈變大）
    fullMoon: `<circle cx="32" cy="32" r="28" stroke="${MOON_BLUE}" stroke-width="2" stroke-dasharray="4 4"/>`
        + [0, 90, 180, 270].map(a => `<path d="${arrowHeadAt(32 + Math.cos(a * Math.PI / 180) * 30, 32 + Math.sin(a * Math.PI / 180) * 30, a, 7, 5)}" fill="${MOON_SILVER}" stroke-width="1.8"/>`).join('')
        + `<circle cx="32" cy="32" r="18" fill="${MOON_SILVER}" stroke-width="3"/>`
        + [[26, 26, 4], [38, 36, 5], [36, 23, 2.4], [25, 39, 2.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#b3e5fc" stroke="#81d4fa" stroke-width="1"/>`).join('')
        + shine(24, 22, 2, 4),
    // 潮汐：一道銀藍的浪從左邊捲過來，把一隻怪推飛出去
    tide: crescentAt(10, 12, 7, -20)
        + `<path d="M2 58 L2 44 C8 30 20 22 32 24 C42 26 46 34 40 40 C36 36 30 36 28 42 C26 48 30 54 38 58 Z" fill="${MOON_BLUE}" stroke-width="3"/>`
        + `<path d="M6 46 C12 34 22 28 32 28 C38 28 42 32 41 36" stroke="${MOON_SILVER}" stroke-width="2.4"/>`
        + `<path d="M30 46 C32 52 36 55 42 57" stroke="#e1f5fe" stroke-width="1.6"/>`
        + flungFoe(52, 30, 0.42, 0.8, -0.6),
    // 銀輝：一彎新月往外射出一扇三支月光矛
    silverGlow: [-60, -30, 0].map(d => placeAt(14, 48, d, moonSpearL(44))).join('') + crescentAt(14, 48, 11, 0),
    // 星落：一顆星拖著銀白的尾巴，砸在怪身上炸開
    starfall: `<path d="M6 4 L34 30" stroke="${MOON_SILVER}" stroke-width="8" opacity="0.5"/><path d="M10 8 L34 30" stroke="#ffffff" stroke-width="2.4"/>`
        + foe(42, 46, 0.55)
        + `<path d="${starPath(42, 40, 14, 6, 8)}" fill="#fff59d" stroke-width="2" opacity="0.85"/>`
        + `<path d="${starPath(34, 28, 10, 4.4, 5)}" fill="#fff59d" stroke-width="2.4"/>${shine(32, 25, 1.4, 3)}`,
    // 回月：右邊一彎大新月，一道虛線繞著它 U 形折返；上面一支月光矛往右飛去、下面同一支往左飛回來
    moonReturn: crescentAt(46, 32, 13, 0)
        + `<path d="M36 12 C66 8 66 56 36 52" stroke="${MOON_BLUE}" stroke-width="2.6" stroke-dasharray="4 3"/>`
        + placeAt(2, 12, 0, moonSpearL(36))
        + placeAt(36, 52, 180, moonSpearL(34)),
    // 月刃：一圈月光（淡藍的光、銀色虛線），圈邊三把兩頭尖、中間寬的銀色新月刃順著圈轉（刃口一道白線），右上一隻小怪碰到圈邊被割
    moonBlade: `<circle cx="28" cy="36" r="21" fill="${MOON_GLOW}" stroke-width="3"/><circle cx="28" cy="36" r="21" stroke="${MOON_BLUE}" stroke-width="1.6"/>`
        + `<circle cx="28" cy="36" r="15" stroke="${MOON_SILVER}" stroke-width="1.4" stroke-dasharray="3 4"/>`
        + foe(52, 13, 0.4) + duoStroke('M44 8 L58 20', '#ffffff', 2.2)
        + [-0.3, 1.8, 3.9].map(a => {
            const cx = 28, cy = 36, r = 21, arc = 1.05, w = 9, outer = [], inner = [];
            for (let k = 0; k <= 12; k++) {
                const t = k / 12, ang = a - arc * t, th = w * Math.sin(Math.PI * t) / 2;
                outer.push(`${(cx + Math.cos(ang) * (r + th)).toFixed(1)} ${(cy + Math.sin(ang) * (r + th)).toFixed(1)}`);
                inner.unshift(`${(cx + Math.cos(ang) * (r - th)).toFixed(1)} ${(cy + Math.sin(ang) * (r - th)).toFixed(1)}`);
            }
            const edge = [0.2, 0.8].map(t => `${(cx + Math.cos(a - arc * t) * (r + 2)).toFixed(1)} ${(cy + Math.sin(a - arc * t) * (r + 2)).toFixed(1)}`);
            return `<path d="M${outer.join(' L')} L${inner.join(' L')} Z" fill="${MOON_SILVER}" stroke-width="2.2"/><path d="M${edge[0]} A${r + 2} ${r + 2} 0 0 0 ${edge[1]}" stroke="#ffffff" stroke-width="1.4"/>`;
        }).join(''),
    // 月灼：左邊一段月光圈的邊（淡藍的光、銀色虛線），右邊一隻小怪已經走出圈外，身上一團淡藍的光、胸口烙著一彎發亮的銀色新月，頭上飄著幾點火星
    moonScorch: `<path d="M2 6 A30 30 0 0 1 2 62 L-4 62 L-4 6 Z" fill="${MOON_GLOW}" stroke="none"/>`
        + `<path d="M2 6 A30 30 0 0 1 2 62" stroke="${MOON_BLUE}" stroke-width="2.6"/><path d="M2 14 A22 22 0 0 1 2 54" stroke="${MOON_SILVER}" stroke-width="1.4" stroke-dasharray="3 4"/>`
        + duoStroke('M24 44 L30 44 M22 50 L28 50', MOON_SILVER, 1.6)
        + `<ellipse cx="44" cy="40" rx="21" ry="22" stroke="rgba(79,195,247,0.55)" stroke-width="5"/>`
        + foe(44, 42, 0.56)
        + crescentAt(50, 47, 13, 0, '#ffffff')
        + [[36, 14, 2.4], [48, 8, 2], [55, 18, 1.8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${MOON_SILVER}" stroke-width="1.2"/>`).join(''),
    // 追月：靴印往右走，月光圈拖著一道虛線跟在後面漂
    moonFollow: moonRing(18, 44, 15, 6) + crescentAt(18, 22, 8, -20)
        + `<path d="M34 44 C40 42 44 40 48 38" stroke="${MOON_BLUE}" stroke-width="2.4" stroke-dasharray="3 3"/>`
        + footprintAt(46, 52, -15, '#a5d6a7') + footprintAt(54, 36, -15, '#a5d6a7')
        + duoStroke('M2 36 L8 36 M0 44 L4 44', MOON_SILVER, 1.8),
    // 月下陷阱：捕獸夾在月光圈裡彈起，往四周射出一圈月光矛
    moonTrap: moonRing(32, 44, 28, 11)
        + [0, 60, 120, 180, 240, 300].map(d => { const a = d * Math.PI / 180; return placeAt(32 + Math.cos(a) * 9, 36 + Math.sin(a) * 9, d, moonSpearL(20)); }).join('')
        + smallTrap(32, 38, 0.75),
    // 月光箭：地上的月光圈朝斜上方射出一道粗粗的銀光
    moonArrow: moonRing(18, 50, 16, 6)
        + `<path d="M18 48 L60 8" stroke="${MOON_BLUE}" stroke-width="12" opacity="0.5"/><path d="M18 48 L60 8" stroke-width="6"/><path d="M18 48 L60 8" stroke="#ffffff" stroke-width="3"/>`
        + crescentAt(18, 40, 7, -20)
        + [[46, 30], [36, 12]].map(([x, y]) => `<path d="${starPath(x, y, 4, 1.6, 4)}" fill="#ffffff" stroke-width="1.2"/>`).join(''),
});
// ---- 精靈補的傳說（elf.js）：截彈箭、活夾、火藥夾、月晶、月蝕、同仇、巨狐、群鷹 ----
// 活夾的腳（同遊戲裡 drawBearLegs）：細鐵腳、膝蓋和腳尖各一顆鉚釘
function trapLeg(x0, y0, x1, y1, x2, y2) {
    const d = `M${x0} ${y0} L${x1} ${y1} L${x2} ${y2}`;
    return duoStroke(d, '#90a4ae', 2.4) + `<circle cx="${x1}" cy="${y1}" r="2" fill="#546e7a" stroke-width="1.5"/><circle cx="${x2}" cy="${y2}" r="1.8" fill="#546e7a" stroke-width="1.5"/>`;
}
// 一叢月晶（同遊戲裡 drawMoonCrystal）：(x, y) 是底部中心、s 倍大
function crystalAt(x, y, s) {
    const prism = (px, py, w, h, rot) => {
        const tip = w * 1.1;
        return `<g transform="translate(${px} ${py}) rotate(${rot})"><path d="M${-w} 0 L${-w} ${-h + tip} L0 ${-h} L${w} ${-h + tip} L${w} 0 Z" fill="#81d4fa" stroke-width="2"/>`
            + `<path d="M${-w + 1} -1 L${-w + 1} ${-h + tip} L0 ${-h + 1.5} L0 -1 Z" fill="${MOON_SILVER}" stroke="none"/>`
            + `<path d="M0 0 L0 ${-h}" stroke-width="1.5"/><path d="M${-w * 0.5} -3 L${-w * 0.5} ${-h + tip + 2}" stroke="#ffffff" stroke-width="1.4"/></g>`;
    };
    return `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="0" rx="17" ry="4.5" fill="${MOON_GLOW}" stroke="none"/>`
        + prism(-9, 0, 6, 24, -28) + prism(10, 0, 5.5, 20, 26) + prism(0, 1, 7.5, 40, 0) + '</g>';
}
Object.assign(ICON_BODIES, {
    // 截彈箭：一支青色的箭從左下射穿一顆敵人的子彈，子彈裂成兩半往兩側飛開
    interceptArrow: `<g transform="translate(-4 -4)"><path d="M47.8 16.2 A11 11 0 0 0 32.2 31.8 Z" fill="#ab47bc" stroke-width="3"/><path d="M44 18 A6 6 0 0 0 36 26 Z" fill="#f3e5f5" stroke="none"/></g>`
        + `<g transform="translate(4 4)"><path d="M47.8 16.2 A11 11 0 0 1 32.2 31.8 Z" fill="#ab47bc" stroke-width="3"/><path d="M44 18 A6 6 0 0 1 36 26 Z" fill="#f3e5f5" stroke="none"/></g>`
        + duoStroke('M28 36 L52 12', '#e0f7fa', 2.5)
        + arrow(4, 60, 60, 4, '#e0f7fa', '#b2ebf2', 0.95)
        + [[54, 30, 0], [30, 10, 45], [58, 18, 20]].map(([x, y, r]) => `<path d="M${x} ${y - 4} L${x + 2.5} ${y} L${x} ${y + 4} L${x - 2.5} ${y} Z" transform="rotate(${r} ${x} ${y})" fill="#ce93d8" stroke-width="1.6"/>`).join(''),
    // 活夾：捕獸夾長出六隻鐵腳往右爬，身後兩道揚起的塵
    crawlTrap: trapLeg(20, 44, 12, 34, 6, 44) + trapLeg(28, 46, 24, 56, 16, 60) + trapLeg(36, 46, 40, 56, 34, 61)
        + trapLeg(44, 44, 52, 34, 58, 42) + trapLeg(26, 34, 18, 22, 12, 26) + trapLeg(38, 34, 46, 22, 52, 25)
        + smallTrap(32, 36, 1.05)
        + `<circle cx="6" cy="56" r="3.5" fill="#bcaaa4" stroke-width="2"/><circle cx="3" cy="49" r="2.5" fill="#bcaaa4" stroke-width="1.8"/>`,
    // 火藥夾：捕獸夾的鐵顎彈開，底板炸出一團琥珀色的火光，四周飄著灰煙
    powderTrap: `<path d="${starPath(32, 32, 30, 15, 10)}" fill="#ffb300" stroke-width="3"/><path d="${starPath(32, 33, 18, 9, 8)}" fill="#fff59d" stroke-width="2"/>`
        + [[9, 12, 6], [55, 11, 5], [6, 50, 5], [58, 50, 6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#9e9e9e" stroke-width="2.2"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.35}" fill="#e0e0e0" stroke="none"/>`).join('')
        + smallTrap(32, 44, 0.95),
    // 月晶：一叢銀藍的月晶，往三個方向射出月光矛
    moonCrystal: [-150, -90, -30].map(d => placeAt(32, 34, d, moonSpearL(30))).join('') + crystalAt(32, 56, 0.95),
    // 月蝕：一顆深紫的暗月遮住銀月，只剩右邊一彎月牙，外面一圈白色的日冕
    eclipse: moonRing(32, 54, 28, 7)
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a); return `<path d="M${(32 + c * 21).toFixed(1)} ${(26 + s * 21).toFixed(1)} L${(32 + c * 27).toFixed(1)} ${(26 + s * 27).toFixed(1)}" stroke="${MOON_SILVER}" stroke-width="2.5"/>`; }).join('')
        + `<circle cx="32" cy="26" r="18" fill="${MOON_GLOW}" stroke="${MOON_SILVER}" stroke-width="3"/>`
        + `<circle cx="35" cy="25" r="15" fill="${MOON_SILVER}" stroke-width="2.5"/><circle cx="30" cy="26" r="15" fill="#311b92" stroke-width="2.5"/>`
        + `<path d="M24 18 Q21 24 24 31" stroke="#5e35b1" stroke-width="2"/>`,
    // 同仇：靈狐從左下、鷹從左上一起撲向右邊那隻怪，怪頭上一顆撞擊星
    packVengeance: foe(48, 40, 0.48)
        + duoStroke('M4 40 L16 40 M6 48 L18 48', '#ffe082', 2) + foxHeadAt(10, 32, 0.42)
        + `<g transform="translate(18 12) rotate(-48) scale(0.68)">${hawkDiveL()}</g>`
        + `<path d="${starPath(46, 18, 7, 3, 5)}" fill="#ffe082" stroke-width="1.8"/>`,
    // 巨狐：一顆大狐頭張嘴露出兩排大白牙，旁邊一隻原本大小的小靈狐
    giantFox: foxHeadAt(16, 0, 0.75)
        + `<path d="M28 34 L31 41 L34 34 Z M38 34 L41 41 L44 34 Z M46 33 L48 39 L51 32 Z M21 32 L24 39 L26 33 Z" fill="#ffffff" stroke-width="1.8"/>`
        + foxHeadAt(0, 40, 0.34),
    // 群鷹：一隻大鷹俯衝，兩側各跟著一隻小鷹
    hawkFlock: `<g transform="translate(13 20) scale(0.52)">${hawkDiveL()}</g><g transform="translate(51 20) scale(0.52)">${hawkDiveL()}</g>`
        + `<g transform="translate(32 34) scale(0.95)">${hawkDiveL()}</g>`,
});
// 亡靈法師的小配件：骨刃（從 (x1,y1) 的骨柄指向 (x2,y2) 的刃尖）、魂火骷髏（魂彈的樣子）、怨靈（青灰的鬼，眼睛發青光）、法師的兜帽頭
function boneBlade(x1, y1, x2, y2, w = 7) {
    const d = degOf(x1, y1, x2, y2), L = lenOf(x1, y1, x2, y2);
    return placeAt(x1, y1, d, `<path d="M10 ${-w} L${L - 14} ${-w * 0.8} L${L} 0 L${L - 14} ${w * 0.8} L10 ${w} Z" fill="#f1ead6" stroke-width="3.2"/>`
        + `<path d="M12 ${-w * 0.8} L${L - 14} ${-w * 0.62} L${L - 4} ${-w * 0.15}" stroke="#fffdf5" stroke-width="2"/>`
        + `<path d="M12 ${w * 0.45} L${L - 16} ${w * 0.35}" stroke="#c9b78f" stroke-width="2"/>`
        + `<circle cx="3" cy="${-w * 0.7}" r="${w * 0.75}" fill="#f1ead6" stroke-width="2.6"/><circle cx="3" cy="${w * 0.7}" r="${w * 0.75}" fill="#f1ead6" stroke-width="2.6"/>`
        + `<path d="M10 ${-w * 1.6} L10 ${w * 1.6}" stroke-width="8"/><path d="M10 ${-w * 1.6} L10 ${w * 1.6}" stroke="#c9b78f" stroke-width="3.5"/>`);
}
// 地裡刺出的骨刺（從根部 (x1,y1) 尖到 (x2,y2)）：根部一顆骨節，往尖端收細
function boneSpikeAt(x1, y1, x2, y2, w = 5) {
    const d = degOf(x1, y1, x2, y2), L = lenOf(x1, y1, x2, y2);
    return placeAt(x1, y1, d, `<path d="M3 ${-w} Q${L * 0.5} ${-w * 0.8} ${L} 0 Q${L * 0.5} ${w * 0.8} 3 ${w} Z" fill="#f1ead6" stroke-width="2.8"/>`
        + `<path d="M5 ${-w * 0.5} Q${L * 0.45} ${-w * 0.45} ${L * 0.8} ${-w * 0.12}" stroke="#fffdf5" stroke-width="1.6"/>`
        + `<circle cx="2" cy="${-w * 0.6}" r="${w * 0.65}" fill="#f1ead6" stroke-width="2.4"/><circle cx="2" cy="${w * 0.6}" r="${w * 0.65}" fill="#f1ead6" stroke-width="2.4"/>`);
}
function soulSkullAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="0" cy="0" r="12" fill="#7ff0f0" fill-opacity="0.45" stroke="none"/>`
        + `<path d="M-8 3 C-10 -6 -5 -10 0 -10 C5 -10 10 -6 8 3 L8 6 L4 7 L4 10 L-4 10 L-4 7 L-8 6 Z" fill="#e0ffff" stroke-width="${(2.6 / s).toFixed(1)}"/>`
        + `<ellipse cx="-3.5" cy="-1" rx="2.6" ry="3.2" fill="#00838f" stroke="none"/><ellipse cx="3.5" cy="-1" rx="2.6" ry="3.2" fill="#00838f" stroke="none"/></g>`;
}
function wraithAt(x, y, s, fill = '#80cbc4') {
    return `<g transform="translate(${(x - 32 * s).toFixed(1)} ${(y - 30 * s).toFixed(1)}) scale(${s})"><path d="${GHOST_PATH}" fill="${fill}" stroke-width="${(3 / s).toFixed(1)}"/>`
        + `<ellipse cx="26" cy="27" rx="3.5" ry="4.5" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="38" cy="27" rx="3.5" ry="4.5" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<circle cx="26" cy="26" r="1.4" fill="#e0f7fa" stroke="none"/><circle cx="38" cy="26" r="1.4" fill="#e0f7fa" stroke="none"/></g>`;
}
function mageHoodAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-14 16 L-12 -2 C-12 -14 -6 -19 0 -19 C6 -19 12 -14 12 -2 L14 16 Z" fill="#5e4a86" stroke-width="${(3 / s).toFixed(1)}"/>`
        + `<path d="M-7 4 C-7 -6 7 -6 7 4 L6 10 L-6 10 Z" fill="#2a2140" stroke="none"/>`
        + `<circle cx="-3" cy="4" r="1.5" fill="#7ff0f0" stroke="none"/><circle cx="3" cy="4" r="1.5" fill="#7ff0f0" stroke="none"/></g>`;
}
// 眼魔的眼球（米白眼白、青綠虹膜，同分裂凝視）
function eyeballAt(x, y, r) {
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#f1ead6" stroke-width="3"/><circle cx="${x + r * 0.15}" cy="${y + r * 0.1}" r="${r * 0.48}" fill="#26a69a" stroke-width="2.5"/>`
        + `<circle cx="${x + r * 0.15}" cy="${y + r * 0.1}" r="${r * 0.2}" fill="${ICON_OUTLINE}" stroke="none"/>${shine(x - r * 0.4, y - r * 0.45, r * 0.22, r * 0.14)}`;
}
Object.assign(ICON_BODIES, {
    // 反骨：骨刃從右下往左上回砍，砍中左上一隻怪伸來的爪子，交鋒處迸出金色火花，刃後拖著一道回砍的弧
    boneRiposte: duoStroke('M54 12 C61 26 58 40 46 52', '#fff8e1', 3.5) + `<path d="M40 48 L44 57 L51 50 Z" fill="#fff8e1" stroke-width="2.4"/>`
        + foe(17, 17, 0.55) + duoStroke('M22 26 L32 32 M26 22 L36 27', '#b39ddb', 3)
        + boneBlade(56, 58, 22, 22)
        + `<path d="${starPath(32, 30, 15, 5, 4)}" fill="#ffd54f" stroke-width="2.6"/><path d="${starPath(32, 30, 8, 2.5, 4)}" fill="#fffde7" stroke="none" transform="rotate(45 32 30)"/>`,
    // 第三隻眼：法師的兜帽臉，額頭豎著睜開一隻金色的眼，往外放光
    thirdEye: mageHoodAt(32, 38, 1.45)
        + [[-50, 10], [-90, 12], [-130, 10]].map(([a, l]) => { const r = a * Math.PI / 180, x1 = 32 + Math.cos(r) * 13, y1 = 22 + Math.sin(r) * 13; return duoStroke(`M${x1.toFixed(1)} ${y1.toFixed(1)} L${(x1 + Math.cos(r) * l).toFixed(1)} ${(y1 + Math.sin(r) * l).toFixed(1)}`, '#ffd54f', 2.6); }).join('')
        + `<path d="M32 13 C38 18 38 26 32 31 C26 26 26 18 32 13 Z" fill="#fff8e1" stroke-width="2.6"/><circle cx="32" cy="22" r="4.2" fill="#ffb300" stroke-width="2"/>`
        + `<ellipse cx="32" cy="22" rx="1.3" ry="3.6" fill="${ICON_OUTLINE}" stroke="none"/>${shine(30.5, 19.5, 1.3, 1)}`,
    // 天眼：上方一團深紫的暗雲裡睜開金色巨眼，三道金色光柱直直落到地上的怪身上
    skyEye: [[14, 50], [32, 56], [50, 50]].map(([x, y]) => `<path d="M${x - 4} 18 L${x + 4} 18 L${x + 3} ${y} L${x - 3} ${y} Z" fill="#ffd54f" stroke-width="2.4"/><path d="M${x} 20 L${x} ${y - 2}" stroke="#fff8e1" stroke-width="2"/>`
        + `<ellipse cx="${x}" cy="${y}" rx="8" ry="3" fill="none" stroke="#ffd54f" stroke-width="2.4"/>`).join('')
        + foe(14, 50, 0.3) + foe(50, 50, 0.3)
        + `<path d="M4 16 C6 6 18 3 32 3 C46 3 58 6 60 16 C58 24 46 27 32 27 C18 27 6 24 4 16 Z" fill="#3b2a55" stroke-width="3"/>`
        + `<path d="M12 15 C20 7 44 7 52 15 C44 23 20 23 12 15 Z" fill="#fff8e1" stroke-width="2.6"/><circle cx="32" cy="15" r="6.5" fill="#ffb300" stroke-width="2.2"/>`
        + `<ellipse cx="32" cy="15" rx="1.8" ry="5.4" fill="${ICON_OUTLINE}" stroke="none"/>${shine(29.5, 12.5, 1.8, 1.2)}`,
    // 凌空魔眼：眼魔飄在上方，底下一團影子，一隻怪往上揮爪卻搆不到
    eyeAloft: `<ellipse cx="38" cy="57" rx="14" ry="4" fill="#1b1424" fill-opacity="0.45" stroke="none"/>`
        + duoStroke('M24 40 L24 30 M20 34 L24 29 L28 34', '#e0f7fa', 2.4) + duoStroke('M52 40 L52 30 M48 34 L52 29 L56 34', '#e0f7fa', 2.4)
        + eyeballAt(38, 18, 13)
        + foe(16, 52, 0.42) + duoStroke('M22 40 C26 34 30 33 34 34', '#b39ddb', 2.4),
    // 冥息：怨靈朝右吐出一口青白的寒氣，寒氣是幾團越飄越大的霧，夾著冰晶
    wraithBreath: wraithAt(18, 32, 0.55)
        + [[34, 30, 5], [42, 24, 7], [44, 38, 7], [54, 30, 9]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#b2ebf2" stroke-width="2.4"/>${shine(x - r * 0.35, y - r * 0.35, r * 0.3, r * 0.2)}`).join('')
        + [[50, 16], [58, 44], [38, 46]].map(([x, y]) => `<path d="M${x} ${y - 5} L${x + 2} ${y} L${x} ${y + 5} L${x - 2} ${y} Z" fill="#e0f7fa" stroke-width="1.6"/>`).join(''),
    // 殉魂：左邊一隻怨靈炸成青白的星芒，一道箭頭繞到右邊，新的怨靈正從光裡冒出來
    wraithMartyr: `<path d="${starPath(22, 34, 20, 9, 10)}" fill="#80cbc4" stroke-width="3"/><path d="${starPath(22, 34, 11, 5, 10)}" fill="#e0f7fa" stroke="none"/>`
        + duoStroke('M26 12 C38 2 54 6 56 20', '#e0f7fa', 3) + `<path d="M50 18 L57 26 L61 17 Z" fill="#e0f7fa" stroke-width="2.2"/>`
        + `<ellipse cx="48" cy="56" rx="12" ry="4" fill="#80cbc4" fill-opacity="0.6" stroke-width="2"/>` + wraithAt(48, 44, 0.42),
    // 作祟：一隻大怪頭上趴著怨靈，怨靈的手往下抓住牠，怪腳下一圈青色光環
    wraithHaunt: `<ellipse cx="30" cy="54" rx="26" ry="8" fill="#80cbc4" fill-opacity="0.55" stroke-width="3"/>`
        + foe(30, 44, 0.78)
        + wraithAt(34, 18, 0.48) + duoStroke('M26 24 C22 28 22 32 24 34 M42 24 C46 28 46 32 44 34', '#80cbc4', 2.6),
    // 魂環：法師站在中間，四顆魂火骷髏沿著一圈虛線繞著轉
    soulOrbit: `<ellipse cx="32" cy="38" rx="27" ry="13" stroke="#7ff0f0" stroke-width="2.4" stroke-dasharray="4 4"/>`
        + soulSkullAt(32, 24, 0.62) + mageHoodAt(32, 38, 0.95)
        + soulSkullAt(6, 38, 0.62) + soulSkullAt(58, 38, 0.62) + soulSkullAt(32, 52, 0.72),
    // 骨刺甲：法師腳下一圈骨刺往外斜刺出來
    boneMail: `<ellipse cx="32" cy="34" rx="15" ry="13" fill="#6d4c41" stroke-width="3"/>`
        + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4 + Math.PI / 8; return boneSpikeAt(32 + Math.cos(a) * 12, 34 + Math.sin(a) * 11, 32 + Math.cos(a) * 30, 34 + Math.sin(a) * 28); }).join('')
        + mageHoodAt(32, 32, 0.78),
});
// ---- 戰士的傳說（每派補到 4 張）----
// 號角：黃銅彎號，吹口在 (x,y)、喇叭口朝 +x
function hornAt(x, y, s, deg = 0) {
    return placeAt(x, y, deg, `<g transform="scale(${s})"><path d="M0 -2 L14 -3.5 C20 -4 24 -8 27 -12 L27 12 C24 8 20 4 14 3.5 L0 2 Z" fill="${BRASS}" stroke-width="2.6"/>`
        + `<ellipse cx="27" cy="0" rx="3.5" ry="12" fill="#fff3c4" stroke-width="2.4"/><ellipse cx="27" cy="0" rx="1.6" ry="7" fill="#c49000" stroke="none"/>`
        + `<path d="M3 -0.8 L15 -2 C19 -2.5 22 -5 24 -8" stroke="${EDGE_SHINE}" stroke-width="1.4"/><path d="M9 -3 L9 3" stroke="#c49000" stroke-width="1.6"/>`
        + `<rect x="-4" y="-2.6" width="5" height="5.2" rx="1.2" fill="${WOOD_DARK}" stroke-width="2"/></g>`);
}
// 戰士的軍團頭盔加一張臉的輪廓（大吼用）：張大的嘴
function roarHeadAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})">`
        + `<path d="M-15 -4 C-15 -20 15 -20 15 -4 L15 12 C15 20 8 24 0 24 C-8 24 -15 20 -15 12 Z" fill="#ffcc80" stroke-width="${(3.5 / s).toFixed(1)}"/>`
        + `<path d="M-10 4 C-11 22 11 22 10 4 Z" fill="${ICON_OUTLINE}" stroke-width="2"/><path d="M-8.5 4.5 L-6 8 L-3.5 4.5 L-1 8 L1.5 4.5 L4 8 L6.5 4.5 L8.5 4.5" fill="#f1ead6" stroke="none"/>`
        + `<ellipse cx="0" cy="15" rx="4.5" ry="2.6" fill="#ff8a65" stroke="none"/>`
        + `<path d="M-11 -3 L-4 0 M11 -3 L4 0" stroke-width="3"/></g>` + legionHelmAt(x, y - 12 * s, s * 0.8);
}
Object.assign(ICON_BODIES, {
    // 盾潮：發金光的方盾，往右前方推出三道弧形氣浪
    shieldSurge: `<circle cx="22" cy="34" r="20" fill="#ffe082" opacity="0.45" stroke="none"/>`
        + [0, 1, 2].map(i => duoStroke(`M${36 + i * 9} ${14 - i * 3} C${46 + i * 9} ${26} ${46 + i * 9} ${42} ${36 + i * 9} ${54 + i * 3}`, i === 1 ? '#fff8e1' : '#ffd54f', 3.5 - i * 0.6)).join('')
        + scutumAt(22, 34, 0.95),
    // 援軍：吹響的號角，一面方盾衝過來（後面拖速度線）
    reinforce: duoStroke('M4 40 L18 40 M2 50 L16 50 M8 30 L20 30', '#ffe082', 3)
        + scutumAt(36, 42, 0.78, 8) + legionHelmAt(38, 22, 0.62)
        + hornAt(4, 18, 0.95, -28),
    // 橫掃千軍：一大道弧形的掃痕，三支長槍順著弧排開
    pikeSwing: `<path d="M10 54 A44 44 0 0 1 54 10" stroke="#fff8e1" stroke-width="11" opacity="0.55"/>`
        + duoStroke('M14 58 A46 46 0 0 1 58 14', '#ffe082', 4) + `<path d="M58 14 L50 8 M58 14 L54 22" stroke-width="7"/><path d="M58 14 L50 8 M58 14 L54 22" stroke="#ffe082" stroke-width="3.5"/>`
        + spear(6, 60, 26, 20, 13, 4) + spear(6, 60, 40, 30, 13, 4) + spear(6, 60, 46, 46, 13, 4),
    // 槍芒：斜刺的長槍，槍尖後面拖一道彎彎的金白光
    lanceGleam: `<path d="M6 52 C20 58 36 40 46 30 C50 26 54 22 58 16" stroke="#ffe082" stroke-width="13" opacity="0.5"/>`
        + duoStroke('M8 50 C22 54 36 38 46 30 C50 26 54 22 58 16', '#fff8e1', 3)
        + spear(4, 62, 58, 10, 18, 5)
        + `<path d="${starPath(55, 14, 9, 3, 4)}" fill="#fffde7" stroke-width="2"/>`,
    // 神射手：弩瞄著一隻怪，怪身上一個金色準星
    marksman: foe(46, 22, 0.55)
        + `<circle cx="46" cy="22" r="13" stroke-width="5.5"/><circle cx="46" cy="22" r="13" stroke="#ffd54f" stroke-width="2.5"/>`
        + `<path d="M46 3 L46 12 M46 32 L46 41 M27 22 L36 22 M56 22 L65 22" stroke-width="5"/><path d="M46 3 L46 12 M46 32 L46 41 M27 22 L36 22 M56 22 L65 22" stroke="#ffd54f" stroke-width="2.2"/>`
        + crossbow(20, 46, -38, 0.82),
    // 一窩蜂：木箱火箭車，一窩火箭拖著火光往右上飛
    rocketNest: [[34, 30, -40], [42, 40, -28], [26, 22, -52]].map(([x, y, d]) => placeAt(x, y, d, `<path d="M-18 0 L-8 -3 L-8 3 Z" fill="#ffb74d" stroke-width="2"/><path d="M-15 0 L-9 -1.5 L-9 1.5 Z" fill="#fff59d" stroke="none"/>`
        + `<rect x="-8" y="-3" width="12" height="6" rx="1" fill="#c5a15a" stroke-width="2"/><path d="M-4 -3 L-4 3 M0 -3 L0 3" stroke="#6d4c41" stroke-width="1.2"/>`
        + `<path d="M4 -3 L12 0 L4 3 Z" fill="${STEEL}" stroke-width="2"/>`)).join('')
        + `<path d="M4 46 L30 40 L34 60 L8 62 Z" fill="${WOOD}" stroke-width="3"/><path d="M8 50 L31 45 M9 56 L33 51" stroke="${WOOD_DARK}" stroke-width="2"/>`
        + [0, 1, 2].map(i => `<circle cx="${12 + i * 7}" cy="${48 - i * 1.5}" r="2.4" fill="${ICON_OUTLINE}" stroke="none"/>`).join(''),
    // 狂吼：戴軍團盔的頭張大嘴，兩邊一圈圈金橘色的聲浪
    warCry: [0, 1].map(i => duoStroke(`M${50 + i * 7} ${22 - i * 4} C${56 + i * 7} ${30} ${56 + i * 7} ${42} ${50 + i * 7} ${50 + i * 4}`, i ? '#ffab40' : '#ffd600', 3)
        + duoStroke(`M${14 - i * 7} ${22 - i * 4} C${8 - i * 7} ${30} ${8 - i * 7} ${42} ${14 - i * 7} ${50 + i * 4}`, i ? '#ffab40' : '#ffd600', 3)).join('')
        + roarHeadAt(32, 38, 0.95),
    // 燎原：中間一團怒火，兩邊的方盾腳下也燒起金色怒焰
    rageSpread: flameAt(14, 44, 0.42, '#ffd600', '#fff3c4') + flameAt(50, 44, 0.42, '#ffd600', '#fff3c4')
        + scutumAt(14, 46, 0.5) + scutumAt(50, 46, 0.5)
        + flameAt(32, 30, 0.62, '#ffab40', '#ffe082')
        + duoStroke('M22 22 L16 30 M42 22 L48 30', '#ffd600', 2.5),
});
// 熊頭（正面）：圓臉、兩隻圓耳、米色口鼻、皺著的眉、張開的嘴
function bearHeadAt(x, y, s) {
    const sw = (2.6 / s).toFixed(1);
    return `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="-10" cy="-11" r="5.5" fill="#795548" stroke-width="${sw}"/><circle cx="10" cy="-11" r="5.5" fill="#795548" stroke-width="${sw}"/>`
        + `<circle cx="-10" cy="-11" r="2.6" fill="#d7ccc8" stroke="none"/><circle cx="10" cy="-11" r="2.6" fill="#d7ccc8" stroke="none"/>`
        + `<circle r="13.5" fill="#8d6e63" stroke-width="${sw}"/><ellipse cx="0" cy="5" rx="7.5" ry="6" fill="#d7ccc8" stroke-width="${(1.8 / s).toFixed(1)}"/>`
        + `<ellipse cx="0" cy="1.6" rx="3" ry="2.1" fill="${ICON_OUTLINE}" stroke="none"/><path d="M-4.5 6.5 Q0 12 4.5 6.5 Z" fill="#6d4c41" stroke-width="${(1.4 / s).toFixed(1)}"/>`
        + `<path d="M-3 6.8 L-2.2 8.6 L-1.4 6.8 M1.4 6.8 L2.2 8.6 L3 6.8" fill="#fafafa" stroke-width="0.6"/>`
        + `<path d="M-9 -5 L-3 -2.5 M9 -5 L3 -2.5" stroke-width="${(2 / s).toFixed(1)}"/><circle cx="-5.5" cy="-1" r="1.7" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="5.5" cy="-1" r="1.7" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `${shine(-6, -8, 3, 1.6)}</g>`;
}
// 嚎月的狼（側面、仰頭，口鼻朝右上）
const HOWL_WOLF = 'M12 62 C12 48 18 38 26 30 L24 22 L21 8 L30 15 L36 12 L52 2 L54 6 L45 12 L53 11 L50 15 L40 21 C40 28 40 32 42 38 C46 46 46 54 46 62 Z';
Object.assign(ICON_BODIES, {
    // ---- 德魯伊每派補到 4 張的傳說 ----
    // 雷擊木（聖林）：一棵枝葉茂密的橡樹，右上一道白芯淡藍的閃電劈進樹冠，劈中的地方一團白光、迸出火星
    thunderOak: `<path d="M24 62 C26 50 26 42 24 34 L36 34 C34 42 34 50 36 62 Z" fill="#6d4c41"/><path d="M28 58 C29 50 29 44 28 38" stroke="#4e342e" stroke-width="1.8"/>`
        + `<path d="M12 62 C18 58 22 58 26 62 M48 62 C42 58 38 58 34 62" stroke-width="3.5"/>`
        + `<circle cx="30" cy="26" r="16" fill="#33691e"/><circle cx="15" cy="32" r="9.5" fill="#558b2f"/><circle cx="45" cy="32" r="9.5" fill="#558b2f"/><circle cx="24" cy="18" r="9" fill="#558b2f"/>`
        + `<path d="M12 30 C15 27 19 27 21 30 M38 22 C41 19 45 20 46 23" stroke="#8bc34a" stroke-width="2.2"/>`
        + `<circle cx="36" cy="24" r="8" fill="#e1f5fe" opacity="0.75" stroke="none"/>`
        + `<path d="M62 0 L48 15 L55 16 L38 28 L44 18 L37 17 L50 0 Z" fill="#b3e5fc" stroke-width="2.6"/><path d="M57 2 L48 13.5 L52 14 L42 23" stroke="#ffffff" stroke-width="1.8"/>`
        + duoStroke('M30 18 L25 14 M40 32 L44 37 M28 26 L22 27', '#e1f5fe', 2),
    // 哀嚎（狼群）：一隻灰狼仰頭長嚎（側面剪影、頸毛、張開的嘴），嘴前冒出三道淡月白的聲波，後面一彎淡淡的弦月
    mournHowl: crescentAt(14, 16, 10, 20, '#e1f5fe')
        + `<path d="${HOWL_WOLF}" fill="#90a4ae"/>`
        + `<path d="M36 12 L52 2 L54 6 L45 12 L40 15 Z" fill="#b0bec5" stroke="none"/><path d="M45 12 L53 11 L50 15 Z" fill="#455a64" stroke="none"/>`
        + `<path d="M23.5 11.5 L25 20 L29 16.5 Z" fill="#cfd8dc" stroke="none"/><circle cx="33" cy="18" r="1.9" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<path d="M26 30 L30 34 L28 37 L33 39 L31 43 M16 50 C18 46 21 44 24 43 M38 40 C40 46 41 52 41 58" stroke="#cfd8dc" stroke-width="2"/>`
        + `<path d="${HOWL_WOLF}" fill="none" stroke-width="2.6"/>${shine(30, 22, 3, 1.6, -40)}`
        + [0, 1, 2].map(i => duoStroke(`M${54 + i * 3} ${14 - i * 4} Q${58 + i * 3} ${10 - i * 6} ${58 + i * 3} ${3 - i * 5}`, '#e1f5fe', 2.4)).join(''),
    // 圍獵（狼群）：左下一雙腳印停住，三隻狼從三個方向沿虛線弧撲向中間兩隻怪
    packHunt: foe(30, 36, 0.48) + foe(42, 46, 0.42)
        + `<path d="M14 22 Q20 14 26 26 M52 18 Q58 28 46 32 M56 56 Q46 62 44 52" stroke="#eceff1" stroke-width="2.4" stroke-dasharray="3.5 3.5"/>`
        + wolfHeadAt(11, 16, 0.72) + wolfHeadAt(53, 12, 0.72) + wolfHeadAt(56, 54, 0.72)
        + footprintAt(8, 52, -90, '#a1887f') + footprintAt(18, 58, -90, '#a1887f'),
    // 熊衛（巨熊）：左下一個戴綠兜帽的小德魯伊，前面一顆怒吼的熊頭擋著，右上一隻熊掌揮下三道爪痕，把右下的怪拍飛
    bearGuard: `<path d="M2 62 L4 46 C4 40 14 40 14 46 L16 62 Z" fill="#558b2f" stroke-width="2.4"/><path d="M4 46 C4 38 14 38 14 46 C12 42 6 42 4 46 Z" fill="#33691e" stroke="none"/><circle cx="9" cy="47" r="2.6" fill="#ffccbc" stroke-width="1.4"/>`
        + bearHeadAt(28, 40, 1.05)
        + [0, 1, 2].map(i => duoStroke(`M${40 + i * 5} ${10 + i * 2} C${48 + i * 4} ${20 + i * 2} ${52 + i * 2} ${30 + i * 2} ${54 + i} ${42 + i}`, '#fff3e0', 2.8)).join('')
        + `<g transform="rotate(30 44 12)">${bearPawAt(44, 12, 0.62)}</g>`
        + `<g transform="rotate(35 54 54)">${foe(54, 54, 0.42)}</g>` + `<path d="${starPath(48, 48, 6, 2.5, 6)}" fill="#fff3c4" stroke-width="1.6"/>`,
    // 大熊座（巨熊）：深藍夜空裡七顆淡金的星連成北斗（細虛線），斗口最後一顆拖著光尾往右下砸向一隻怪，左下一隻熊掌
    ursaMajor: `<circle cx="32" cy="24" r="22" fill="#1a237e" opacity="0.85"/>`
        + `<path d="M6 22 L14 24 L22 26 L30 28 L32 36 L44 37 L46 28 L30 28" stroke="#fff8e1" stroke-width="1.3" stroke-dasharray="2.5 2.5"/>`
        + [[6, 22, 3.4], [14, 24, 3.6], [22, 26, 3.8], [30, 28, 4], [32, 36, 3.8], [44, 37, 4.2]].map(([x, y, r]) => `<path d="${starPath(x, y, r, r * 0.45, 5)}" fill="#fff59d" stroke-width="1.4"/>`).join('')
        + duoStroke('M46 28 L54 46', '#fff8e1', 3) + `<path d="${starPath(54, 46, 6, 2.6, 5)}" fill="#fff59d" stroke-width="1.8"/>`
        + foe(56, 58, 0.34) + `<g transform="rotate(-15 12 54)">${bearPawAt(12, 54, 0.6)}</g>`,
    // 巨籽（荒野）：一顆大大的荊棘種球從上面砸下來（後面一道弧形虛線），左上一顆小種球比大小，落點地面裂開、土塊噴起
    giantSeed: `<path d="M4 6 Q18 2 26 14" stroke="#c5e1a5" stroke-width="2.6" stroke-dasharray="4 4"/>` + burrAt(8, 10, 0.42)
        + `<ellipse cx="34" cy="58" rx="26" ry="5" fill="#5d4037" stroke-width="2.4"/><path d="M34 58 L20 61 M34 58 L50 62 M34 58 L12 56 M34 58 L56 55" stroke="#3e2723" stroke-width="2"/>`
        + [[14, 50, 2.6], [54, 48, 2.4], [22, 46, 2], [48, 44, 2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#6d4c41" stroke-width="1.3"/>`).join('')
        + burrAt(34, 34, 1.45),
    // 寄生（荒野）：一隻小怪頭上冒出一株綠芽，莖頂的黃綠豆莢裂開，一顆種球從裂口射向右上
    sprout: foe(24, 46, 0.62)
        + duoStroke('M24 30 Q22 22 24 16', '#7cb342', 2.4)
        + `<path d="M24 24 Q16 18 12 24 Q18 27 24 24 Z M24 22 Q32 16 36 22 Q30 25 24 22 Z" fill="#9ccc65" stroke-width="1.8"/>`
        + `<path d="M24 16 C30 14 30 4 24 2 C18 4 18 14 24 16 Z" fill="#c0ca33" stroke-width="2"/><path d="M24 15 C27 12 27 6 24 3" fill="none" stroke="#827717" stroke-width="1.3"/>`
        + `<path d="M24 3 L27 6" stroke-width="1.8"/>` + duoStroke('M30 8 Q40 2 46 10', '#c5e1a5', 2) + burrAt(50, 14, 0.55),
    // 風滾草（荒野）：一團枯枝糾成的荊棘球（米白尖刺、幾根綠藤）往右滾，身後拖著速度線和一蹦一蹦的虛線，碾過右下的怪
    tumbleweed: duoStroke('M2 30 L12 30 M4 40 L14 40 M2 50 L12 50', '#d7ccc8', 2.5)
        + `<path d="M8 58 Q14 44 20 58 Q26 46 30 54" stroke="#bcaaa4" stroke-width="2" stroke-dasharray="3 3"/>`
        + `<g transform="rotate(-80 54 56)">${foe(54, 56, 0.4)}</g>`
        + `<circle cx="34" cy="38" r="17" fill="#6d4c41" opacity="0.5"/>`
        + [0, 40, 80, 120, 160].map(r => `<ellipse cx="34" cy="38" rx="16" ry="7" transform="rotate(${r} 34 38)" fill="none" stroke-width="4"/><ellipse cx="34" cy="38" rx="16" ry="7" transform="rotate(${r} 34 38)" fill="none" stroke="#a1887f" stroke-width="2"/>`).join('')
        + `<path d="M22 30 A14 14 0 0 1 44 28" fill="none" stroke-width="3.6"/><path d="M22 30 A14 14 0 0 1 44 28" fill="none" stroke="#7d9131" stroke-width="2"/>`
        + Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2 + 0.2, c = Math.cos(a), n = Math.sin(a); return `<path d="M${(34 + c * 16 - n * 2).toFixed(1)} ${(38 + n * 16 + c * 2).toFixed(1)} L${(34 + c * 22).toFixed(1)} ${(38 + n * 22).toFixed(1)} L${(34 + c * 16 + n * 2).toFixed(1)} ${(38 + n * 16 - c * 2).toFixed(1)} Z" fill="#f1ead6" stroke-width="1.4"/>`; }).join('')
        + shine(28, 30, 4, 2),
});
// 小蝙蝠（展翅、正面）：以 (0, 0) 為中心、翼展約 48
const VAMP_BAT = 'M0 -4 C-8 -14 -22 -12 -24 -2 C-18 -6 -14 -2 -12 2 C-8 -2 -4 0 0 6 C4 0 8 -2 12 2 C14 -2 18 -6 24 -2 C22 -12 8 -14 0 -4 Z';
function vampBatAt(x, y, s, fill = '#4527a0', rot = 0) {
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="${VAMP_BAT}" fill="${fill}" stroke-width="${(3 / s).toFixed(1)}"/><path d="M-4 -6 L-3 -11 L-1 -6 M4 -6 L3 -11 L1 -6" fill="${fill}" stroke-width="${(2 / s).toFixed(1)}"/>`
        + `<circle cx="-2.5" cy="-2" r="1.6" fill="#ffd54f" stroke="none"/><circle cx="2.5" cy="-2" r="1.6" fill="#ffd54f" stroke="none"/></g>`;
}
// 眷屬的頭（淡紫、兩顆深紫的眼）
function kinHeadAt(x, y, r, fill = '#ce93d8') {
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke-width="2.5"/><circle cx="${x - r * 0.35}" cy="${y - r * 0.1}" r="${(r * 0.2).toFixed(1)}" fill="#4a148c" stroke="none"/><circle cx="${x + r * 0.35}" cy="${y - r * 0.1}" r="${(r * 0.2).toFixed(1)}" fill="#4a148c" stroke="none"/>`;
}
// 吸血鬼的剪影（往右跑：蒼白的臉、往後翻飛的斗篷）
function vampRunner(dx, fill, face, alpha = 1) {
    return `<g transform="translate(${dx} 0)" opacity="${alpha}"><path d="M34 22 L46 22 L50 40 L46 58 L40 50 L32 58 L28 44 L18 52 L24 34 Z" fill="${fill}"/>`
        + `<circle cx="41" cy="15" r="6.5" fill="${face}" stroke-width="3"/><path d="M35 13 C36 6 46 6 47 12 L41 10 Z" fill="${ICON_OUTLINE}" stroke-width="2"/></g>`;
}
Object.assign(ICON_BODIES, {
    // ---- 吸血鬼每派補到 4 張的傳說 ----
    // 穿刺公（血魔法）：一根削尖的木樁從裂開的地面竄出，上半截沾滿夜紫的血、往下滴
    impaler: `<path d="M4 61 C12 51 52 51 60 61 Z" fill="#4e342e"/><path d="M12 58 L19 54 M52 58 L45 54 M30 61 L32 56" stroke-width="2.4"/>`
        + `<path d="M24 58 L26 22 L32 4 L38 22 L40 58 Z" fill="#6d4c41"/><path d="M28.5 54 L29.5 30 M35 52 L35.5 34" stroke="#3e2723" stroke-width="1.8"/><path d="M27 50 L28 30" stroke="#8d6e63" stroke-width="2"/>`
        + `<path d="M32 4 L38 22 L38.3 27 L35.2 31.5 L33.5 26.5 L31 34 L28.4 26.5 L25.8 27.5 L26 22 Z" fill="#7c4dff" stroke-width="2.5"/>`
        + `<ellipse cx="35.5" cy="38" rx="1.9" ry="2.7" fill="#7c4dff" stroke-width="1.5"/><ellipse cx="29.5" cy="43" rx="1.7" ry="2.4" fill="#7c4dff" stroke-width="1.5"/>`
        + shine(29.5, 15, 1.4, 4.5, 20),
    // 血繭（血魔法）：一顆吊著的深紫血繭，一圈圈血絲纏住，中間裂出一道亮縫，四周飛出殼片
    bloodCocoon: `<path d="M32 2 L32 10" stroke-width="3"/>`
        + `<ellipse cx="32" cy="34" rx="16" ry="24" fill="#4527a0"/>`
        + [16, 24, 32, 40, 48].map((y, i) => { const h = (16 * Math.sqrt(Math.max(0, 1 - ((y - 34) / 24) ** 2)) - 1).toFixed(1), t = i % 2 ? 3 : -3; return `<path d="M${32 - h} ${y + t} Q32 ${y + 6} ${32 + +h} ${y - t}" stroke="#9575cd" stroke-width="2.6"/>`; }).join('')
        + `<ellipse cx="32" cy="29" rx="6" ry="13" fill="#b388ff" opacity="0.55" stroke="none"/><path d="M30 13 L35 22 L29 30 L36 40 L32 46" stroke="#ede7f6" stroke-width="2.8"/>`
        + [[9, 14, -30], [55, 12, 40], [8, 50, 200], [56, 52, 150]].map(([x, y, r]) => `<path d="M${x - 5} ${y} Q${x} ${y - 5} ${x + 5} ${y} Q${x} ${y - 2} ${x - 5} ${y} Z" transform="rotate(${r} ${x} ${y})" fill="#4527a0" stroke-width="2"/>`).join('')
        + shine(24, 22, 2.4, 6, 15),
    // 君臨（眷屬）：腳下一圈伯爵紋章（淡紫、金兩圈），上面一頂金冠；兩隻眷屬從左右兩邊拋一道弧跳回來
    lordCall: `<ellipse cx="32" cy="49" rx="27" ry="10" stroke-width="6"/><ellipse cx="32" cy="49" rx="27" ry="10" stroke="#ce93d8" stroke-width="3"/><ellipse cx="32" cy="49" rx="18" ry="6.5" stroke="#ffd54f" stroke-width="2.4"/>`
        + `<path d="M20 38 L22 24 L28 31 L32 20 L36 31 L42 24 L44 38 Z" fill="#ffd54f"/><circle cx="32" cy="34" r="2.6" fill="#7c4dff" stroke-width="1.6"/>${shine(25, 30, 1.4, 3, 20)}`
        + `<path d="M8 40 C4 26 6 14 12 10" stroke="#e1bee7" stroke-width="2.4" stroke-dasharray="3 3"/><path d="M56 40 C60 26 58 14 52 10" stroke="#e1bee7" stroke-width="2.4" stroke-dasharray="3 3"/>`
        + kinHeadAt(12, 9, 6) + kinHeadAt(52, 9, 6, '#ab47bc')
        + `<path d="M5 44 L8 41 L11 44 M53 44 L56 41 L59 44" stroke-width="2.4"/>`,
    // 血肉巨像（眷屬）：一隻寬肩大手的淡紫巨像，左右兩隻小眷屬化成血珠流進牠身體
    fleshColossus: `<path d="M14 61 C12 46 16 32 24 28 C21 20 25 12 32 12 C39 12 43 20 40 28 C48 32 52 46 50 61 Z" fill="#ba68c8"/>`
        + `<ellipse cx="13" cy="44" rx="6" ry="11" fill="#ab47bc" stroke-width="3"/><ellipse cx="51" cy="44" rx="6" ry="11" fill="#ab47bc" stroke-width="3"/>`
        + `<path d="M24 40 C28 44 36 44 40 40 M26 50 C30 53 34 53 38 50" stroke="#8e24aa" stroke-width="2.2"/><path d="M27 18 L30 20 M37 18 L34 20" stroke-width="2"/>`
        + `<circle cx="28.5" cy="22" r="2" fill="#ffd54f" stroke="none"/><circle cx="35.5" cy="22" r="2" fill="#ffd54f" stroke="none"/><path d="M28 27 L30 25 L32 27 L34 25 L36 27" stroke-width="1.8"/>`
        + kinHeadAt(6, 12, 4.5) + kinHeadAt(58, 12, 4.5, '#ab47bc')
        + [[10, 18, 1], [14, 23, 0], [18, 26, 1], [54, 18, 1], [50, 23, 0], [46, 26, 1]].map(([x, y, d]) => `<circle cx="${x}" cy="${y}" r="${d ? 2.2 : 2.6}" fill="${d ? '#b388ff' : '#7c4dff'}" stroke-width="1.4"/>`).join('')
        + shine(22, 36, 2.5, 6, 20),
    // 吸乾（蝠群）：一顆乾癟的褐灰頭（凹陷的眼窩、皺裂的皮、張著嘴），脖子兩個牙洞滴著夜紫的血，右上一隻蝙蝠
    drainDry: `<path d="M18 60 L22 44 L42 44 L46 60 Z" fill="#6d5d52"/>`
        + `<path d="M32 8 C20 8 14 18 15 30 C16 40 22 48 32 48 C42 48 48 40 49 30 C50 18 44 8 32 8 Z" fill="#8d7b6e"/>`
        + `<ellipse cx="25" cy="27" rx="5" ry="6" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="39" cy="27" rx="5" ry="6" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="25" cy="28" r="1.4" fill="#ffd54f" stroke="none"/><circle cx="39" cy="28" r="1.4" fill="#ffd54f" stroke="none"/>`
        + `<path d="M26 39 C28 43 36 43 38 39 C36 37 28 37 26 39 Z" fill="#3e2723" stroke-width="2"/><path d="M20 16 L24 20 M44 16 L40 21 M18 34 L22 36 M46 34 L42 36 M30 12 L32 17 L34 12" stroke="#5d4e44" stroke-width="1.8"/>`
        + `<circle cx="27" cy="53" r="2" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="36" cy="53" r="2" fill="${ICON_OUTLINE}" stroke="none"/><path d="M27 55 L27 60 M36 55 L36 59" stroke="#7c4dff" stroke-width="2.4"/>`
        + vampBatAt(52, 9, 0.42) + shine(23, 15, 2.2, 4.5, 30),
    // 巨蝠（蝠群）：一隻大大的深紫蝙蝠橫衝過去，身後幾道速度線、兩隻小蝙蝠跟著
    giantBat: duoStroke('M2 22 L14 22 M4 32 L12 32 M2 42 L14 42', '#b39ddb', 2.4)
        + vampBatAt(10, 54, 0.3, '#7e57c2', -10) + vampBatAt(4, 10, 0.26, '#7e57c2', 10)
        + `<g transform="translate(38 32) scale(1.08)"><path d="${VAMP_BAT}" fill="#311b92" stroke-width="3.6"/><path d="M-5 -6 L-4 -13 L-1 -6 M5 -6 L4 -13 L1 -6" fill="#311b92" stroke-width="2.4"/>`
        + `<path d="M-20 -6 C-14 -9 -8 -8 -6 -4 M20 -6 C14 -9 8 -8 6 -4" stroke="#7e57c2" stroke-width="1.6"/><circle cx="-2.5" cy="-2" r="1.8" fill="#ffd54f" stroke="none"/><circle cx="2.5" cy="-2" r="1.8" fill="#ffd54f" stroke="none"/>`
        + `<path d="M-2 2 L-1 4.5 L0 2 L1 4.5 L2 2" fill="#fff" stroke-width="0.8"/></g>${shine(26, 26, 1.8, 4, 60)}`,
    // 月墜（月夜）：一輪帶坑洞的淡紫月亮往左下砸，身後拖幾道光，地上一圈裂開的撞擊坑
    moonFall: `<path d="M2 60 L62 60" stroke-width="3"/><ellipse cx="22" cy="58" rx="16" ry="4.5" fill="#311b92" stroke-width="2.5"/>`
        + `<path d="M8 52 L4 46 M14 50 L13 44 M32 52 L36 47 M38 56 L44 53" stroke="#b39ddb" stroke-width="2.4"/>`
        + duoStroke('M46 8 L58 -4 M54 16 L64 6 M38 4 L46 -6', '#d1c4e9', 2.4)
        + `<circle cx="34" cy="30" r="17" fill="#ede7f6"/><path d="M47 19 C52 30 46 44 33 47 C44 41 47 30 47 19 Z" fill="#b39ddb" stroke="none"/>`
        + [[28, 24, 4], [38, 33, 5], [29, 38, 3], [40, 22, 2.5]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#b39ddb" stroke="#7e57c2" stroke-width="1.6"/>`).join('')
        + `<circle cx="34" cy="30" r="17" stroke-width="3.5"/>${shine(26, 19, 2.4, 5, 40)}`,
    // 夜行者（月夜）：吸血鬼往右疾走，身後兩個越來越淡的夜紫殘影，前面三道淡紫爪痕
    nightWalker: vampRunner(-22, '#7e57c2', '#b39ddb', 0.3) + vampRunner(-11, '#5e35b1', '#d1c4e9', 0.55) + vampRunner(0, '#311b92', '#eceff1')
        + `<path d="M38 24 L44 24 L42 30 Z" fill="#7c4dff" stroke-width="1.6"/>`
        + [0, 1, 2].map(i => duoStroke(`M${52 + i * 4} ${28 + i * 7} Q${57 + i * 3} ${34 + i * 7} ${55 + i * 4} ${42 + i * 7}`, '#d1c4e9', 2.4)).join(''),
});
// 環刃（輪刃）：六個往同一個方向彎的銀刃齒、中間金色握環
function chakramAt(x, y, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3, b = a + Math.PI / 3, p = (k, t) => `${(x + Math.cos(t) * r * k).toFixed(1)} ${(y + Math.sin(t) * r * k).toFixed(1)}`;
        pts.push(`${i ? 'L' : 'M'}${p(0.62, a)} Q${p(1.05, a + 0.35)} ${p(0.97, a + 0.62)} L${p(0.62, b)}`);
    }
    return `<path d="${pts.join(' ')} Z" fill="#cfd8dc" stroke-width="2.2"/><circle cx="${x}" cy="${y}" r="${(r * 0.45).toFixed(1)}" fill="#ffca28" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${(r * 0.22).toFixed(1)}" fill="#1b1424" stroke="none"/>`;
}
Object.assign(ICON_BODIES, {
    // ---- 刺客每派補到 4 張的傳說 ----
    // 百足（劇毒）：一條深褐的大蜈蚣（一節節、淡橙色的腳、背上一點毒綠）順著毒綠的毒跡蜿蜒爬過來，張開淡黃大顎咬向右上的怪
    centipede: `<path d="M4 58 C14 44 30 52 34 38 C38 26 44 26 50 20" stroke="#33691e" stroke-width="13"/><path d="M4 58 C14 44 30 52 34 38 C38 26 44 26 50 20" stroke="#9ccc65" stroke-width="6" opacity="0.7"/>`
        + [[7, 55], [12, 50], [18, 49], [24, 48], [30, 45], [33, 39], [35, 33], [39, 28], [44, 25]].map(([x, y], i) => `<path d="M${x - 4} ${y - 5} L${x - 6} ${y - 9} M${x + 4} ${y + 5} L${x + 6} ${y + 9}" stroke-width="3.4"/><path d="M${x - 4} ${y - 5} L${x - 6} ${y - 9} M${x + 4} ${y + 5} L${x + 6} ${y + 9}" stroke="#ffcc80" stroke-width="1.6"/>`
            + `<ellipse cx="${x}" cy="${y}" rx="${4.6 - i * 0.05}" ry="4.2" fill="#5d4037" stroke-width="2"/><circle cx="${x + 0.6}" cy="${y - 0.6}" r="1.3" fill="#76ff03" stroke="none"/>`).join('')
        + `<path d="M46 14 C46 6 40 3 35 4 M52 22 C58 24 62 20 62 15" stroke-width="2.2"/>`
        + `<path d="M52 13 C58 6 63 9 61 14 C59 12 56 12 54 16 Z" fill="#fff59d" stroke-width="2"/><path d="M55 20 C62 20 63 26 58 27 C58 25 56 23 53 23 Z" fill="#fff59d" stroke-width="2"/>`
        + `<ellipse cx="50" cy="19" rx="7" ry="6.4" fill="#5d4037" stroke-width="2.4"/><circle cx="52.5" cy="16.5" r="1.7" fill="#76ff03" stroke="none"/><circle cx="53.5" cy="21" r="1.7" fill="#76ff03" stroke="none"/>`
        + shine(47, 16, 1.2, 2.4, 30),
    // 毒影（劇毒）：刺客往右走，左後方跟著一道半透明的毒綠身影，兩個腳下都拖著一條毒跡
    // 毒軟（劇毒）：一隻中毒的怪（身上綠光、頭上毒泡）張口咬過來，嘴垂成軟趴趴的波浪、牙是彎下去的，咬痕旁三滴綠泡往下掉
    venomWeak: `<ellipse cx="30" cy="34" rx="24" ry="26" fill="#76ff03" opacity="0.2" stroke="none"/>` + foe(30, 36, 0.62, '#9e9e9e')
        + `<path d="M18 46 Q24 52 30 46 Q36 52 42 46" stroke-width="4.5"/><path d="M18 46 Q24 52 30 46 Q36 52 42 46" stroke="#ccff90" stroke-width="2"/>`
        + `<circle cx="22" cy="10" r="3" fill="#ccff90" stroke-width="1.6"/><circle cx="30" cy="5" r="2.4" fill="#ccff90" stroke-width="1.4"/>`
        + [[50, 40], [54, 50], [48, 58]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="3.6" fill="#76ff03" stroke-width="1.6"/>`).join(''),
    // 毒彈（劇毒）：一把綠刃飛刀從左下一隻中毒的怪身上彈起，折一下打中右上另一隻中毒的怪，折點一圈綠色火花
    venomRicochet: foe(14, 48, 0.4, '#9e9e9e') + foe(50, 18, 0.4, '#9e9e9e')
        + `<circle cx="14" cy="46" r="12" fill="#76ff03" opacity="0.22" stroke="none"/><circle cx="50" cy="16" r="12" fill="#76ff03" opacity="0.22" stroke="none"/>`
        + `<path d="M18 42 L36 30 L44 22" stroke="#76ff03" stroke-width="2.2" stroke-dasharray="3 3"/>`
        + placeAt(26, 44, -40, throwKnifeL(30)).replace(/fill="#[0-9a-fA-F]{6}" stroke-width="2.3"/, 'fill="#76ff03" stroke-width="2.3"')
        + `<path d="${starPath(36, 30, 7, 3, 6)}" fill="#ccff90" stroke-width="1.6"/>`,
    // 毒步（劇毒）：刺客的身影踩在一圈繞回來的毒跡上，腳邊三道往後拖的速度線
    venomStride: `<path d="M8 50 C8 34 56 34 56 50 C56 62 8 62 12 52" stroke="#33691e" stroke-width="9"/><path d="M8 50 C8 34 56 34 56 50 C56 62 8 62 12 52" stroke="#9ccc65" stroke-width="4"/>`
        + shadeAt(34, 30, 0.72, '#37474f')
        + duoStroke('M4 22 L18 22 M2 30 L16 30 M6 38 L18 38', '#ccff90', 2.4),
    // 毒息（劇毒）：刺客的身影往右噴出一片扇形的綠毒霧，霧裡一團團毒雲，罩住前面兩隻怪
    venomBreath: `<path d="M22 28 L62 8 L62 52 Z" fill="#558b2f" opacity="0.45" stroke="none"/>`
        + foe(48, 22, 0.32, '#9e9e9e') + foe(54, 42, 0.32, '#9e9e9e')
        + [[34, 26, 7], [44, 30, 8], [40, 38, 6], [54, 32, 7]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#76ff03" opacity="0.55" stroke="none"/>`).join('')
        + shadeAt(16, 34, 0.68, '#37474f'),
    // 毒瓶（劇毒）：一個圓肚玻璃毒瓶（亮綠毒液、軟木塞）劃著弧線飛向右下戴著金色準星的目標，碎在牠身上濺出一圈毒液
    venomFlask: foe(46, 46, 0.46, '#9e9e9e') + `<circle cx="46" cy="44" r="15" stroke="#ffd740" stroke-width="2.4"/>`
        + `<path d="M8 40 Q14 8 34 18" stroke="#ccff90" stroke-width="2" stroke-dasharray="3 3"/>`
        + `<circle cx="20" cy="22" r="10" fill="#b2ebf2" stroke-width="2.4"/><path d="M11 24 A9.2 9.2 0 0 0 29 24 Z" fill="#76ff03" stroke="none"/><circle cx="20" cy="22" r="10" stroke-width="2.4"/>`
        + `<rect x="17" y="6" width="6" height="7" fill="#b2ebf2" stroke-width="2"/><rect x="16.2" y="2" width="7.6" height="5" fill="#8d6e63" stroke-width="2"/>${shine(16, 18, 2.6, 1.6)}`
        + [[34, 36], [58, 36], [40, 58], [56, 58]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#76ff03" stroke-width="1.4"/>`).join(''),
    // 毒蛻（劇毒）：刺客留下的紫色殘影外面裹著一層剝落的綠色毒皮（虛線），一隻怪砍上去，毒液噴到牠身上
    venomMolt: `<g opacity="0.7">${shadeAt(24, 32, 0.86, '#7e57c2')}</g>`
        + `<ellipse cx="24" cy="34" rx="17" ry="25" stroke="#76ff03" stroke-width="3" stroke-dasharray="6 4"/>`
        + foe(52, 40, 0.42, '#9e9e9e') + `<path d="M40 34 Q44 26 50 28" stroke-width="4"/><path d="M40 34 Q44 26 50 28" stroke="#76ff03" stroke-width="2"/>`
        + `<circle cx="50" cy="30" r="3" fill="#ccff90" stroke-width="1.4"/>`,
    // 毒涎（劇毒）：一隻中毒很深的怪往右走，嘴邊垂著一道毒涎，身後一路留下一灘一灘的綠毒液
    venomDrool: [[8, 56], [20, 58], [32, 56]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="2.8" fill="#64dd17" stroke-width="1.8"/>`).join('')
        + `<ellipse cx="44" cy="32" rx="18" ry="22" fill="#76ff03" opacity="0.25" stroke="none"/>` + foe(44, 34, 0.56, '#9e9e9e')
        + `<path d="M38 42 Q37 50 39 54" stroke-width="4"/><path d="M38 42 Q37 50 39 54" stroke="#76ff03" stroke-width="2"/><circle cx="39" cy="55" r="2.6" fill="#76ff03" stroke-width="1.4"/>`,
    // 毒鏢（稀有，劇毒）：一把飛刀往右上飛，刀身後面拖著一條地上的綠色毒跡（跟刺客走出來的那條一樣）
    knifeTrail: `<path d="M4 60 Q22 52 40 30" stroke="#33691e" stroke-width="10"/><path d="M4 60 Q22 52 40 30" stroke="#9ccc65" stroke-width="5"/>`
        + [[12, 55], [24, 48], [34, 38]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#ccff90" stroke-width="1.2"/>`).join('')
        + placeAt(34, 36, -48, throwKnifeL(32)),
    // 蠱母（稀有，劇毒）：戴金色準星的目標身上一圈綠色肥蠱蟲往外爬，爬向旁邊兩隻怪
    venomGu: foe(32, 30, 0.52, '#9e9e9e') + `<circle cx="32" cy="28" r="17" stroke="#ffd740" stroke-width="2.4"/>`
        + foe(8, 54, 0.3, '#9e9e9e') + foe(56, 54, 0.3, '#9e9e9e')
        + [[18, 48, 140], [46, 48, 40], [32, 52, 90]].map(([x, y, d]) => placeAt(x, y, d, `<ellipse cx="-5" cy="0" rx="3" ry="3" fill="#7cb342" stroke-width="1.4"/><ellipse cx="0" cy="0" rx="3.2" ry="3.2" fill="#9ccc65" stroke-width="1.4"/><ellipse cx="5" cy="0" rx="3.4" ry="3.4" fill="#c5e1a5" stroke-width="1.4"/><circle cx="6.4" cy="-1" r="0.8" fill="#1b1b1b" stroke="none"/>`)).join(''),
    venomShade: `<path d="M2 58 L62 58" stroke="#33691e" stroke-width="9"/><path d="M2 58 L62 58" stroke="#9ccc65" stroke-width="4" opacity="0.8"/>`
        + `<g opacity="0.6">${shadeAt(20, 34, 0.86, '#2e7d32')}</g>` + `<ellipse cx="20" cy="34" rx="16" ry="22" fill="#76ff03" opacity="0.15" stroke="none"/>`
        + shadeAt(42, 32, 0.92, '#37474f')
        + [[12, 50], [22, 46], [30, 52]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#ccff90" stroke-width="1.2"/>`).join(''),
    // 反刃（刀舞）：一隻怪張口咬過來，一道銀白彎刀光從牠身上回砍過去，刀尖迸出金色火花
    riposte: foe(40, 34, 0.62, '#9e9e9e') + `<path d="M28 30 L33 34 L28 38" fill="#fff" stroke-width="1.6"/>`
        + duoStroke('M8 50 C18 14 50 6 60 30', '#b0bec5', 6) + `<path d="M12 42 C22 16 46 10 56 28" stroke="#ffffff" stroke-width="2.2"/>`
        + `<path d="${starPath(58, 30, 9, 3.4, 8)}" fill="#fff59d" stroke-width="1.8"/>`
        + scimitarOn(14, 52, 0, 200, 22),
    // 輪刃（刀舞）：中間的刺客、一圈淡淡的旋風，外面三個環刃沿著虛線圓繞著轉
    wheelBlades: `<circle cx="32" cy="34" r="24" stroke="#eceff1" stroke-width="2" stroke-dasharray="4 4"/>` + whirlArc(32, 34, 13, 30, 300, '#eceff1', 2.6)
        + shadeAt(32, 38, 0.5, '#37474f')
        + chakramAt(32, 10, 9) + chakramAt(53, 46, 9) + chakramAt(11, 46, 9),
    // 機關匣（袖箭）：地上一個金色包角的木匣，匣蓋彈開，袖箭往四面八方射出去
    dartBox: dart(30, 30, 10, 8) + dart(34, 30, 54, 8) + dart(26, 38, 4, 40) + dart(38, 38, 60, 40) + dart(32, 28, 32, 4)
        + `<path d="M18 40 L46 40 L46 58 L18 58 Z" fill="#795548" stroke-width="2.5"/><path d="M46 40 L52 35 L52 53 L46 58 Z" fill="#5d4037" stroke-width="2.5"/>`
        + `<path d="M18 40 L24 35 L52 35 L46 40 Z" fill="#a1887f" stroke-width="2.5"/>`
        + `<rect x="18" y="40" width="4" height="18" fill="#ffca28" stroke-width="2"/><rect x="42" y="40" width="4" height="18" fill="#ffca28" stroke-width="2"/>`
        + `<rect x="26" y="46" width="12" height="3" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="32" cy="53" r="2.2" fill="#80deea" stroke-width="1.5"/>`
        + `<path d="M16 32 L38 22" stroke-width="5"/><path d="M16 32 L38 22" stroke="#a1887f" stroke-width="2.4"/>`,
    // 刺王箭（袖箭）：一支發金光的金針斜斜貫穿一頂王冠，身後拖一道長長的金線
    regicide: `<circle cx="38" cy="30" r="20" fill="#ffd740" opacity="0.18" stroke="none"/>`
        + `<path d="M24 44 L22 26 L30 33 L36 20 L42 33 L50 26 L48 44 Z" fill="#ffd740" stroke-width="2.5"/><path d="M24 44 L48 44 L48 50 L24 50 Z" fill="#ffb300" stroke-width="2.5"/>`
        + `<circle cx="36" cy="40" r="2.6" fill="#80deea" stroke-width="1.6"/><circle cx="29" cy="47" r="1.6" fill="#fff8e1" stroke="none"/><circle cx="43" cy="47" r="1.6" fill="#fff8e1" stroke="none"/>`
        + duoStroke('M2 60 L18 48', '#ffd740', 3)
        + placeAt(12, 54, -38, `<path d="M5 0 C2 -4 -2 -5 -5 -4 L-3 0 L-5 4 C-2 5 2 4 5 0 Z" fill="#ffb300" stroke-width="2"/><rect x="4" y="-1.6" width="44" height="3.2" rx="1.2" fill="#ffd740" stroke-width="2"/><path d="M46 -4 L58 0 L46 4 L48 0 Z" fill="#fff8e1" stroke-width="2"/>`)
        + shine(30, 30, 1.2, 3, 30),
    // 天網（鎖鐮）：一張圓形的鐵網（三圈鐵索、放射的索、邊上一圈鉛墜）罩住一隻怪
    heavenNet: foe(32, 36, 0.62, '#9e9e9e')
        + [0, 1].map(pass => {
            const c = pass ? `stroke="#b0bec5" stroke-width="1.8"` : `stroke-width="4"`;
            let d = '';
            for (const rr of [9, 18, 27]) d += `M${32 + rr} 34 ` + Array.from({ length: 10 }, (_, i) => { const a = (i + 1) * Math.PI / 5; return `L${(32 + Math.cos(a) * rr).toFixed(1)} ${(34 + Math.sin(a) * rr).toFixed(1)}`; }).join(' ') + ' ';
            for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; d += `M32 34 L${(32 + Math.cos(a) * 27).toFixed(1)} ${(34 + Math.sin(a) * 27).toFixed(1)} `; }
            return `<path d="${d}" ${c}/>`;
        }).join('')
        + Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5; return `<circle cx="${(32 + Math.cos(a) * 27).toFixed(1)}" cy="${(34 + Math.sin(a) * 27).toFixed(1)}" r="3" fill="#546e7a" stroke-width="1.6"/>`; }).join(''),
    // 碎鏈（鎖鐮）：一條拉直的鐵鏈從左下拉到右上的鐮刀，鏈上崩出三節鏈環飛向旁邊的兩隻怪
    shatterLinks: chainCurve(6, 58, 26, 40, 48, 18, 7) + placeAt(48, 18, -45, sickleL(0.7))
        + foe(14, 22, 0.34, '#9e9e9e') + foe(54, 54, 0.34, '#9e9e9e')
        + [[22, 30, -30], [40, 44, 30], [30, 26, 60]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="4.4" ry="2.6" transform="rotate(${r} ${x} ${y})" stroke-width="4"/><ellipse cx="${x}" cy="${y}" rx="4.4" ry="2.6" transform="rotate(${r} ${x} ${y})" stroke="#b0bec5" stroke-width="1.8"/>`).join('')
        + duoStroke('M26 36 L22 32 M34 40 L39 43 M30 34 L30 28', '#eceff1', 1.8),
});
// 金色手臂（千手）：從 (cx, cy) 往 deg 度伸出去，前臂、手環、張開的手掌
function goldArm(cx, cy, deg, r0, r1) {
    const p = r1 - 11;
    return placeAt(cx, cy, deg, `<path d="M${r0} -2.2 L${p} -3.2 L${p} 3.2 L${r0} 2.2 Z" fill="#ffca28" stroke-width="2"/>`
        + `<rect x="${p - 2}" y="-4" width="3.2" height="8" fill="#ffb300" stroke-width="1.8"/>`
        + `<path d="M${p + 1} -4.6 L${p + 6} -5 L${r1} -4.2 L${r1 + 1} -1.4 L${r1} 1.4 L${r1 + 1} 4.2 L${p + 6} 5 L${p + 1} 4.6 Z" fill="#ffe082" stroke-width="2"/>`
        + `<path d="M${p + 6} -1.5 L${r1} -1.5 M${p + 6} 1.5 L${r1} 1.5" stroke="#b07a18" stroke-width="1.1"/>`
        + `<path d="M${p + 3} -4.6 L${p + 6} -8.4" stroke-width="4"/><path d="M${p + 3} -4.6 L${p + 6} -8.4" stroke="#ffe082" stroke-width="2"/>`);
}
// 銅人：武僧小人鑄成深銅色
const BRONZE_ROBE = '#9c6b30', BRONZE_HEAD = '#c68a4a';
Object.assign(ICON_BODIES, {
    // ---- 武僧每派補到 4 張的傳說 ----
    // 千手（外功）：武僧頭後一圈金光，十一隻金色手臂扇形往上張開，每隻手掌都張著
    thousandHands: `<circle cx="32" cy="40" r="20" fill="#ffd54f" opacity="0.3" stroke="none"/>`
        + Array.from({ length: 7 }, (_, i) => goldArm(32, 40, 192 + i * 26, 9, 30)).join('')
        + `<circle cx="32" cy="40" r="8" stroke="#ffd54f" stroke-width="3"/>` + monkAt(32, 52, 0.95),
    // 擒拿手（外功）：一隻爪子朝下的金色大手抓住一隻怪，一道虛線弧把牠甩向右下的怪堆，撞上的地方迸一顆星
    grabThrow: foe(48, 52, 0.3, '#9e9e9e') + foe(58, 46, 0.28, '#9e9e9e') + foe(56, 58, 0.26, '#9e9e9e')
        + `<path d="M24 34 C30 52 40 56 46 52" stroke="#ffd54f" stroke-width="2.6" stroke-dasharray="3 3.5"/>` + `<path d="${starPath(50, 50, 7, 2.8, 6)}" fill="#fff59d" stroke-width="1.6"/>`
        + `<g transform="rotate(-18 22 38)">${foe(22, 38, 0.46, '#9e9e9e')}</g>`
        + `<path d="M14 20 L14 26 M22 18 L22 25 M30 20 L30 26" stroke="#ffe082" stroke-width="2"/>`
        + fistAt(22, 14, 0.4, 1, '#ffca28') + duoStroke('M8 4 L14 9', '#ffca28', 3) + shine(16, 9, 3, 1.4, 0),
    // 銅人（硬功）：灰石座上一尊深銅色的武僧像，往右打出一記銅拳，拳前一顆金星
    bronzeMen: `<ellipse cx="24" cy="56" rx="17" ry="5" fill="#616161" stroke-width="2.4"/><path d="M7 52 L7 56 M41 52 L41 56" stroke-width="2.4"/><ellipse cx="24" cy="52" rx="17" ry="5" fill="#9e9e9e" stroke-width="2.4"/>`
        + monkTint(24, 34, 1.5, 1, BRONZE_ROBE).replace(IMAGE_HEAD, BRONZE_HEAD)
        + `<path d="M30 30 L42 26" stroke-width="7"/><path d="M30 30 L42 26" stroke="${BRONZE_ROBE}" stroke-width="4"/>`
        + fistAt(47, 24, 0.3, 1, BRONZE_HEAD) + `<path d="${starPath(57, 18, 6.5, 2.6, 6)}" fill="#fff59d" stroke-width="1.6"/>`
        + shine(19, 30, 2, 5, 0) + shine(21, 13, 2, 1.2),
    // 羅漢下山（硬功）：左下一段金色陣圈，三尊羅漢從圈上往外衝出去，身後拖著金色風線，最前面那尊撞上一隻怪
    arhatCharge: `<path d="M4 50 A22 22 0 0 1 26 28" stroke="#ffd54f" stroke-width="3" stroke-dasharray="3 4"/>`
        + [[14, 34, 32, 18], [20, 46, 42, 42], [6, 24, 14, 8]].map(([x0, y0, x, y]) => duoStroke(`M${x0} ${y0} L${x - (x - x0) * 0.3} ${y - (y - y0) * 0.3}`, '#ffe082', 2.6)
            + `<circle cx="${x}" cy="${y - 6}" r="5.6" fill="#ffcc80" stroke-width="2.2"/><path d="M${x - 7} ${y + 9} L${x - 7} ${y + 2} C${x - 7} ${y - 2} ${x + 7} ${y - 2} ${x + 7} ${y + 2} L${x + 7} ${y + 9} Z" fill="#ffa726" stroke-width="2.2"/>`
            + `<path d="M${x - 3} ${y + 1} L${x + 3} ${y + 7}" stroke="#8d6e63" stroke-width="1.6"/>`).join('')
        + foe(58, 38, 0.32, '#9e9e9e') + `<path d="${starPath(51, 40, 6.5, 2.6, 6)}" fill="#fff59d" stroke-width="1.6"/>`,
    // 萬影歸一（輕功）：四周四個竹青色的殘影拖著速度線，一齊撲向中間的一隻大怪，怪身上炸開一圈白光
    converge: `<circle cx="32" cy="34" r="13" fill="#f1f8e9" opacity="0.6" stroke="none"/>` + foe(32, 34, 0.5, '#9e9e9e')
        + [[8, 12, 20, 22], [56, 12, 44, 22], [8, 56, 20, 46], [56, 56, 44, 46]].map(([x, y, tx, ty]) => duoStroke(`M${x} ${y} L${tx} ${ty}`, '#dcedc8', 2.2) + monkTint(x + (tx - x) * 0.15, y + (ty - y) * 0.15 + 2, 0.62, 0.9)).join('')
        + `<path d="${starPath(32, 34, 20, 15, 12)}" stroke="#f1f8e9" stroke-width="1.6"/>`,
    // 一葦渡江（輕功）：武僧踩在一葉蘆葦上往右走，左右兩邊各翻起一道白浪頭
    reedCross: `<path d="M2 26 C10 18 16 24 14 32 C12 26 6 26 2 30 Z" fill="#ffffff" stroke-width="2.2"/><path d="M62 26 C54 18 48 24 50 32 C52 26 58 26 62 30 Z" fill="#ffffff" stroke-width="2.2"/>`
        + `<path d="M2 34 C8 30 12 34 16 32 M62 34 C56 30 52 34 48 32" stroke="#c5e1a5" stroke-width="2.4"/>`
        + `<path d="M8 54 Q32 46 58 52 Q32 60 8 54 Z" fill="#9ccc65" stroke-width="2.4"/><path d="M12 54 L54 52" stroke="#558b2f" stroke-width="1.6"/>`
        + `<path d="M8 54 L2 50 M8 54 L1 54 M8 54 L2 58" stroke="#d7ccc8" stroke-width="1.8"/>`
        + `<ellipse cx="32" cy="57" rx="27" ry="4" stroke="#f1f8e9" stroke-width="1.6" opacity="0.8"/>` + monkAt(32, 36, 1.2),
    // 伏影（輕功）：一隻怪撞上竹青色的殘影，殘影炸成一圈竹葉和白光
    ambushImage: `<path d="${starPath(28, 34, 22, 11, 10)}" fill="#f1f8e9" stroke-width="2.4"/>` + monkTint(28, 36, 1.05, 0.95)
        + [0, 1, 2, 3, 4].map(i => bambooLeaf(28 + Math.cos(i * 1.3 + 0.4) * 25, 34 + Math.sin(i * 1.3 + 0.4) * 25, i * 70, 0.9)).join('')
        + foe(52, 44, 0.42, '#9e9e9e'),
    // 一指禪（氣功）：一隻伸出食指的手（膚色），指尖一道青白的指風直直點中右邊的怪，點中的地方一圈氣環
    oneFinger: duoStroke('M30 30 L50 30', '#80deea', 3.4) + `<path d="M30 30 L50 30" stroke="#e0f7fa" stroke-width="1.4"/>`
        + foe(54, 32, 0.38, '#9e9e9e') + `<circle cx="51" cy="30" r="8" stroke="#80deea" stroke-width="2.4"/>`
        + `<path d="M4 26 L10 24 L10 40 L4 38 Z" fill="#ffe0b2" stroke-width="2.2"/>`
        + `<path d="M10 22 Q22 20 24 28 L24 40 Q18 44 10 42 Z" fill="#ffcc80" stroke-width="2.4"/>`
        + `<path d="M20 22 L34 22.6 Q37 25 34 28 L20 28 Z" fill="#ffcc80" stroke-width="2.4"/>`
        + `<ellipse cx="17" cy="30" rx="6" ry="3" fill="#ffb74d" stroke-width="2"/><path d="M19 35 L23.5 35 M19 39 L23.5 39" stroke="#b07a4a" stroke-width="1.6"/>`
        + `<circle cx="35" cy="25" r="2.6" fill="#e0f7fa" stroke="none"/>`,
    // 佛光（氣功）：一道金白的光柱從上面照下來，地上一圈金色光輪，光輪裡罩著兩隻怪
    buddhaLight: `<path d="M22 2 L42 2 L52 52 L12 52 Z" fill="#ffe082" opacity="0.55" stroke="none"/><path d="M28 2 L36 2 L40 52 L24 52 Z" fill="#fff8e1" opacity="0.9" stroke="none"/>`
        + foe(24, 46, 0.32, '#9e9e9e') + foe(40, 48, 0.3, '#9e9e9e')
        + `<ellipse cx="32" cy="54" rx="26" ry="8" stroke-width="5"/><ellipse cx="32" cy="54" rx="26" ry="8" stroke="#ffe082" stroke-width="2.8"/>`
        + [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3 + 0.3; return `<circle cx="${(32 + Math.cos(a) * 26).toFixed(1)}" cy="${(54 + Math.sin(a) * 8).toFixed(1)}" r="2.6" fill="#fff8e1" stroke-width="1.6"/>`; }).join('')
        + `<circle cx="20" cy="22" r="1.8" fill="#fff8e1" stroke="none"/><circle cx="44" cy="30" r="1.6" fill="#fff8e1" stroke="none"/><circle cx="30" cy="14" r="1.4" fill="#ffffff" stroke="none"/>`,
});
// 銀青色的小風鈴（風鈴那張；跟遊戲裡掛在怪頭上的那顆同一個樣子）
function windBellAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -10 L0 -7" stroke-width="2.4"/><circle cx="0" cy="-11.5" r="2" stroke-width="2"/>`
        + `<path d="M-7 5 C-7 -7 7 -7 7 5 L9 7 L-9 7 Z" fill="#b2ebf2" stroke-width="2.4"/><circle cx="0" cy="9" r="2.4" fill="#80deea" stroke-width="2"/>`
        + `${shine(-3, -1, 1.4, 3, 15)}</g>`;
}
// 一扇風的弧（回馬箭、疾風環）：深色描邊、淡青身、白芯
function gustArc(d, w = 4) { return `<path d="${d}" stroke-width="${w + 5}"/><path d="${d}" stroke="#80deea" stroke-width="${w}"/><path d="${d}" stroke="#ffffff" stroke-width="${(w * 0.35).toFixed(1)}"/>`; }
Object.assign(ICON_BODIES, {
    // ---- 精靈風行補到 14 種 ----
    // 回馬箭：精靈往左跑、回頭，身後甩出半圈青風，一扇四支青箭往右射出去
    backFan: gustArc('M28 10 C10 18 10 46 28 56', 4)
        + `<g transform="translate(38 0) scale(-1 1) translate(-38 0)">${elfArcherAt(46, 36, 0.95, '#4db6ac', '#00897b')}</g>`
        + [[60, 8], [63, 26], [63, 44], [60, 60]].map(([x, y]) => arrow(30, 34, x, y, '#e0f7fa', '#4dd0e1', 0.72)).join(''),
    // 拾箭：一支青箭斜插在一小坨土裡，腳下一圈青光，旁邊兩道往上的白色箭頭（拔起來）
    pickArrow: `<ellipse cx="30" cy="54" rx="22" ry="7" fill="#80deea" opacity="0.45" stroke="none"/>`
        + arrow(50, 6, 28, 50, '#e0f7fa', '#ffffff', 1.1)
        + `<path d="M14 54 C16 46 40 44 44 54 Z" fill="#6d4c41" stroke-width="3"/><path d="M20 50 C24 48 30 48 33 50" stroke="#a1887f" stroke-width="2"/>`
        + `<circle cx="10" cy="55" r="1.8" fill="#a1887f" stroke-width="1.4"/><circle cx="49" cy="56" r="1.6" fill="#a1887f" stroke-width="1.4"/>`
        + duoStroke('M8 40 L8 22 M3 27 L8 22 L13 27', '#e0f7fa', 2.6) + duoStroke('M58 46 L58 30 M53 35 L58 30 L63 35', '#e0f7fa', 2.6),
    // 岔箭：一支青箭從左邊射進一隻怪，從牠身後岔出三支白羽小箭往右散開，打中的地方一顆白星
    splitArrow: arrow(2, 34, 24, 34, '#e0f7fa', '#4dd0e1', 0.9) + foe(28, 36, 0.55)
        + [[60, 14], [62, 34], [60, 54]].map(([x, y]) => arrow(38, 34, x, y, '#e0f7fa', '#ffffff', 0.62)).join('')
        + `<path d="${starPath(36, 34, 7, 3, 5)}" fill="#ffffff" stroke-width="2"/>`,
    // 鳴鏑：一支大青箭斜飛，箭頭後面一顆有兩個哨孔的木頭哨球，哨球兩邊三道聲波
    whistleArrow: arrow(4, 60, 44, 20, '#e0f7fa', '#ffffff', 1.25)
        + `<circle cx="32" cy="32" r="7" fill="#bcaaa4" stroke-width="3"/><circle cx="30" cy="30" r="1.6" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="34.5" cy="34" r="1.6" fill="${ICON_OUTLINE}" stroke="none"/>${shine(29.5, 28.5, 1.6, 0.9, -40)}`
        + [0, 1, 2].map(i => duoStroke(`M${50 + i * 4} ${30 + i * 2} Q${56 + i * 4} ${22} ${50 + i * 4} ${12 - i * 2}`, '#e0f7fa', 2.4)).join('')
        + [0, 1].map(i => duoStroke(`M${30 - i * 4} ${16 - i * 3} Q${36} ${8 - i * 3} ${44 + i * 3} ${8 - i * 4}`, '#e0f7fa', 2.2)).join(''),
    // 風箏：右上一只青綠對分的菱形風箏（白色十字骨架），黃色飄帶綁著蝴蝶結；線從左下拉上去，正割過一隻怪
    windKite: `<path d="M4 62 Q24 52 44 38" stroke-width="4"/><path d="M4 62 Q24 52 44 38" stroke="#eceff1" stroke-width="1.8"/>`
        + foe(22, 50, 0.38) + `<path d="M14 42 L30 56" stroke="#e0f7fa" stroke-width="2.4"/>`
        + `<path d="M44 38 Q52 48 50 56 Q48 62 58 62" stroke-width="4.2"/><path d="M44 38 Q52 48 50 56 Q48 62 58 62" stroke="#ffe082" stroke-width="2"/>`
        + [[49, 47], [51, 57]].map(([x, y]) => `<path d="M${x} ${y} L${x - 4} ${y - 3} L${x - 4} ${y + 3} Z M${x} ${y} L${x + 4} ${y - 3} L${x + 4} ${y + 3} Z" fill="#ffe082" stroke-width="1.6"/>`).join('')
        + `<path d="M44 4 L58 20 L44 38 Z" fill="#26a69a" stroke-width="3"/><path d="M44 4 L30 20 L44 38 Z" fill="#80deea" stroke-width="3"/>`
        + `<path d="M44 6 L44 36 M32 20 L56 20" stroke="#ffffff" stroke-width="1.6"/>${shine(38, 15, 2, 4, 30)}`,
    // 疾風環：中間一個精靈，七道逗號形的青風一邊轉一邊往外捲，四角三隻怪被吹開
    galeRing: [0, 1, 2, 3, 4, 5, 6].map(i => {
        const a = i * Math.PI * 2 / 7, p = (r, da) => `${(32 + Math.cos(a + da) * r).toFixed(1)} ${(34 + Math.sin(a + da) * r).toFixed(1)}`;
        return gustArc(`M${p(18, 0)} Q${p(27, 0.35)} ${p(24, 0.8)}`, 2.8);
    }).join('') + elfArcherAt(32, 36, 0.62, '#4db6ac', '#00897b')
        + flungFoe(8, 10, 0.3, -0.7, -0.7) + flungFoe(57, 12, 0.28, 0.7, -0.7) + flungFoe(56, 56, 0.3, 0.7, 0.7),
    // 風鈴：一隻怪頭上繞著四顆小風鈴，第五顆大風鈴在上面響，兩邊銀白的聲波，怪頭上冒暈星
    windChime: foe(32, 44, 0.62) + windBellAt(14, 30, 0.6) + windBellAt(50, 30, 0.6) + windBellAt(20, 46, 0.5) + windBellAt(44, 46, 0.5)
        + windBellAt(32, 14, 0.95)
        + [0, 1].map(i => duoStroke(`M${18 - i * 5} ${4 + i} Q${14 - i * 5} ${12} ${18 - i * 5} ${20 - i}`, '#e0f7fa', 2.2) + duoStroke(`M${46 + i * 5} ${4 + i} Q${50 + i * 5} ${12} ${46 + i * 5} ${20 - i}`, '#e0f7fa', 2.2)).join('')
        + dazeStars([[27, 56, 3.4], [38, 57, 3]]),
    // 繞身箭（稀有）：精靈站在中間，一圈青色虛線軌跡繞著他，一支青箭沿著軌跡繞完、從右上切線飛出去，軌跡上兩隻怪被割
    orbitArrow: `<path d="M32 12 A22 22 0 1 0 54 34" stroke-width="6"/><path d="M32 12 A22 22 0 1 0 54 34" stroke="#80deea" stroke-width="3" stroke-dasharray="5 4"/>`
        + elfArcherAt(32, 37, 0.62, '#4db6ac', '#00897b')
        + foe(12, 48, 0.3) + foe(18, 14, 0.28) + cutMark(6, 42, 18, 54) + cutMark(12, 8, 24, 20)
        + arrow(40, 18, 62, 4, '#e0f7fa', '#4dd0e1', 0.9),
    // 長風箭（稀有）：一支青箭往右上飛，身後拖一條從細到粗再收尖的長風帶（白芯），風帶割過兩隻怪
    streakArrow: `<path d="M2 62 Q12 36 44 24 Q32 54 2 62 Z" fill="#80deea" stroke-width="3"/><path d="M8 58 Q20 40 40 28" stroke="#ffffff" stroke-width="2.4"/>`
        + foe(16, 42, 0.34) + foe(36, 52, 0.32) + cutMark(8, 34, 24, 50) + cutMark(28, 44, 44, 60)
        + arrow(36, 30, 62, 4, '#e0f7fa', '#4dd0e1', 1),
});
// 灰色圓石（落石那張；同遊戲裡的 drawRock：亮面、暗面、裂紋、一圈麻繩）
function boulderAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-11 2 Q-12 -9 -2 -11 Q10 -12 12 -1 Q13 9 3 11 Q-10 12 -11 2 Z" fill="#78909c" stroke-width="${(2.6 / s).toFixed(1)}"/>`
        + `<path d="M12 -1 Q13 9 3 11 Q-6 12 -9 6 Q2 8 12 -1 Z" fill="#546e7a" stroke="none"/><ellipse cx="-4" cy="-5" rx="4" ry="2.4" transform="rotate(-28 -4 -5)" fill="#b0bec5" stroke="none"/>`
        + `<path d="M2 2 L5 5 L4 8 M-6 4 L-3 6" stroke="#37474f" stroke-width="${(1.2 / s).toFixed(1)}"/>`
        + `<path d="M-10 -3 Q0 -1 11 -4" stroke-width="${(4 / s).toFixed(1)}"/><path d="M-10 -3 Q0 -1 11 -4" stroke="#d7ccc8" stroke-width="${(2 / s).toFixed(1)}"/></g>`;
}
// 米白馬勃菇（炸蕈那張；同遊戲裡的 drawPuffball）
function puffballAt(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-3 7 L-2.5 4 L2.5 4 L3 7 Z" fill="#d7ccc8" stroke-width="${(2 / s).toFixed(1)}"/>`
        + `<ellipse cx="0" cy="-0.5" rx="7.5" ry="6.5" fill="#f5f0e1" stroke-width="${(2.4 / s).toFixed(1)}"/>`
        + [[-3, -3, 1.1], [1.5, -4.5, 1], [3.5, -1, 0.9], [-0.5, 0.5, 0.8]].map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#bcaaa4" stroke="none"/>`).join('')
        + `${shine(-3, -3.5, 1.4, 2.2, -35)}</g>`;
}
// 削尖的木樁（機簧、拒馬）：樹皮色桿、淺色尖頭，沿 +x
function stakeL(len, w = 4) {
    return `<rect x="0" y="${-w / 2}" width="${len - 7}" height="${w}" fill="#8d6e63" stroke-width="2"/><path d="M${len - 7} ${-w / 2} L${len} 0 L${len - 7} ${w / 2} Z" fill="#efebe9" stroke-width="2"/>`;
}
// 一座拒馬（交叉的兩根尖木樁、中間一根橫木），(x, y) 中心、rot 度
function chevalAt(x, y, s, rot = 0) {
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><rect x="-10" y="-2.2" width="20" height="4.4" fill="#6d4c41" stroke-width="2"/>`
        + [-42, 42].map(d => `<g transform="rotate(${d})"><g transform="translate(-10 0)">${stakeL(22, 4)}</g></g>`).join('') + `</g>`;
}
// 黃黑小蜂（蜂窩那張）
function beeAt(x, y, s, flip = false) {
    return `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})"><ellipse cx="-1" cy="-4" rx="2.6" ry="3.6" transform="rotate(-18 -1 -4)" fill="#ffffff" stroke-width="1.4"/><ellipse cx="2" cy="-4" rx="2.4" ry="3.4" transform="rotate(18 2 -4)" fill="#ffffff" stroke-width="1.4"/>`
        + `<ellipse cx="0" cy="0.5" rx="4.6" ry="3" fill="#ffd54f" stroke-width="1.6"/><path d="M-1.4 -2.2 L-1.4 3.2 M1.4 -2.2 L1.4 3.2" stroke-width="1.6"/><circle cx="4.3" cy="0" r="1.6" fill="${ICON_OUTLINE}" stroke="none"/><path d="M-4.6 0.5 L-7 0.8" stroke-width="1.6"/></g>`;
}
Object.assign(ICON_BODIES, {
    // ---- 精靈陷阱補到 14 種 ----
    // 落石：一塊綁著麻繩的大石從上面吊下來，正下方一隻怪腳下一圈影子，石頭底下兩道往下的速度線
    rockfall: `<path d="M32 0 L32 14" stroke-width="4"/><path d="M32 0 L32 14" stroke="#d7ccc8" stroke-width="2"/>`
        + `<ellipse cx="32" cy="58" rx="16" ry="4.5" fill="rgba(0,0,0,0.35)" stroke="none"/>` + foe(32, 48, 0.42)
        + boulderAt(32, 26, 1.25) + duoStroke('M18 30 L18 40 M46 30 L46 40', '#eceff1', 2.2),
    // 彈板：左下一塊木板踩在銀色彈簧上翹起來，一隻怪沿著虛線弧被彈到右上，落點一圈塵土
    springBoard: `<path d="M8 50 Q24 6 50 22" stroke="#eceff1" stroke-width="2.4" stroke-dasharray="4 4"/>`
        + duoStroke('M26 60 L20 56 L30 52 L20 48 L30 44 L24 41', '#cfd8dc', 2.6)
        + `<g transform="rotate(-24 6 58)"><rect x="2" y="50" width="34" height="9" rx="1.5" fill="#a1887f" stroke-width="3"/><path d="M5 53.5 Q18 52 33 54.5" stroke="#6d4c41" stroke-width="1.4"/><circle cx="6" cy="54.5" r="1.4" fill="#cfd8dc" stroke-width="1"/><circle cx="32" cy="54.5" r="1.4" fill="#cfd8dc" stroke-width="1"/></g>`
        + `<g transform="rotate(30 50 26)">${foe(50, 26, 0.42)}</g>`
        + `<path d="M40 52 Q48 46 58 52" stroke-width="5"/><path d="M40 52 Q48 46 58 52" stroke="#bcaaa4" stroke-width="2.6"/>`,
    // 蜂窩：一截樹樁上的金褐色蜂窩（一圈圈紋、黑洞口），四隻黃黑小蜂飛向右上的一隻怪
    beehive: `<ellipse cx="22" cy="58" rx="16" ry="4.5" fill="#6d4c41" stroke-width="3"/>`
        + `<path d="M22 18 Q38 21 38 39 Q38 54 22 54 Q6 54 6 39 Q6 21 22 18 Z" fill="#ffb300" stroke-width="3.2"/>`
        + `<path d="M8 30 Q22 34 36 30 M7 39 Q22 43 37 39 M8 47 Q22 51 36 47" stroke="#e65100" stroke-width="1.8"/><ellipse cx="22" cy="46" rx="4" ry="3" fill="${ICON_OUTLINE}" stroke="none"/>${shine(15, 29, 2.2, 4.5, 20)}`
        + foe(52, 16, 0.4) + beeAt(44, 30, 1) + beeAt(52, 38, 0.9) + beeAt(38, 12, 0.85) + beeAt(58, 28, 0.8, true),
    // 炸蕈：右下一朵完好的馬勃菇，左邊一朵被一隻怪踩爆、噴出一大團黃綠色的毒孢子雲
    puffball: [[22, 26, 16], [36, 18, 12], [12, 16, 10], [30, 34, 11]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r + 2}" fill="#9e9d24" opacity="0.5" stroke="none"/><circle cx="${x}" cy="${y}" r="${r}" fill="#dce775" opacity="0.75" stroke="none"/>`).join('')
        + [[16, 22], [30, 14], [26, 30], [38, 24], [10, 12]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#f9fbe7" stroke="none"/>`).join('')
        + foe(26, 26, 0.36, '#9e9e9e') + `<path d="M12 56 L18 48 L24 54 L30 46 L34 56 Z" fill="#f5f0e1" stroke-width="2.6"/>`
        + puffballAt(50, 50, 1.6),
    // 鋸齒夾：一個合上的捕獸夾咬著一隻怪的腳，夾子上一片轉著的銀色鋸片，迸出白色火花
    sawJaw: foe(32, 24, 0.5) + smallTrap(32, 44, 1.25)
        + `<path d="${Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12, r = i % 2 ? 9 : 13; return `${i ? 'L' : 'M'}${(48 + Math.cos(a) * r).toFixed(1)} ${(44 + Math.sin(a) * r).toFixed(1)}`; }).join(' ')} Z" fill="#cfd8dc" stroke-width="2.6"/>`
        + `<circle cx="48" cy="44" r="5" fill="#90a4ae" stroke-width="2.2"/><circle cx="48" cy="44" r="1.8" fill="${ICON_OUTLINE}" stroke="none"/>${shine(43, 38, 1.6, 3, -40)}`
        + duoStroke('M36 36 L30 30 M38 32 L36 24 M34 40 L26 38', '#fff8e1', 2),
    // 機簧：左下一個張開的捕獸夾，三根削尖的木刺從它那裡往右上散射出去
    springSpike: smallTrap(16, 46, 1.05)
        + [[-40, 34], [-16, 36], [10, 34]].map(([d, L]) => placeAt(20, 40, d, `<g transform="translate(6 0)">${stakeL(L, 4.6)}</g>`)).join('')
        + duoStroke('M8 30 L4 24 M14 28 L14 20', '#ffcc80', 2),
    // 拒馬：一排三座交叉的尖木樁圍成弧，右邊一隻怪撞上去被頂回去，撞點一顆白星
    stakeWall: chevalAt(14, 12, 0.85, 64) + chevalAt(20, 32, 0.85, 90) + chevalAt(14, 52, 0.85, 116)
        + flungFoe(50, 36, 0.48, 1, 0) + `<path d="${starPath(32, 36, 7, 3, 5)}" fill="#ffffff" stroke-width="2"/>`,
    // 守株（稀有）：一隻怪被捕獸夾夾住，頭上一圈金色準星，一支箭從左上射向牠
    waitHunt: foe(38, 32, 0.52) + smallTrap(38, 52, 1)
        + `<circle cx="38" cy="30" r="16" stroke-width="5"/><circle cx="38" cy="30" r="16" stroke="#ffe082" stroke-width="2.4"/>`
        + `<path d="M38 8 L38 16 M38 44 L38 52 M16 30 L24 30 M52 30 L60 30" stroke-width="5"/><path d="M38 8 L38 16 M38 44 L38 52 M16 30 L24 30 M52 30 L60 30" stroke="#ffe082" stroke-width="2.4"/>`
        + arrow(2, 4, 26, 22, STEEL, '#a5d6a7', 1),
    // 舊路（稀有）：右下一個精靈，左上和腳下各一個捕獸夾，中間一道金色虛線沿著腳印連過去
    oldPath: `<path d="M14 18 Q34 22 44 48" stroke-width="5" stroke-dasharray="5 5"/><path d="M14 18 Q34 22 44 48" stroke="#ffcc80" stroke-width="2.6" stroke-dasharray="5 5"/>`
        + smallTrap(14, 16, 0.9) + smallTrap(44, 52, 0.9) + footprintAt(28, 22, 20, '#a1887f') + footprintAt(36, 32, 60, '#a1887f')
        + elfArcherAt(52, 36, 0.62, '#66bb6a', '#43a047')
        + `<circle cx="14" cy="18" r="13" stroke="#ffcc80" stroke-width="2" opacity="0.8"/>`,
});
// 四角金白星（星座那張；同遊戲裡的 drawStarMark）
function starMarkAt(x, y, r) {
    return `<path d="${starPath(x, y, r, r * 0.38, 4)}" fill="#fff59d" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${(r * 0.25).toFixed(1)}" fill="#fffde7" stroke="none"/>`;
}
// 月蛾：淡藍大翅膀（白眼紋）、白身體、兩根觸角（同遊戲裡的 drawMoth）
function mothAt(x, y, s, rot = 0) {
    const wing = side => `<path d="M0 -1 Q${side * 9} -9 ${side * 8} -1 Q${side * 7} 3 0 1 Z" fill="${MOON_BLUE}" stroke-width="1.4"/>`
        + `<path d="M0 1 Q${side * 6} 3 ${side * 5} 7 Q${side * 1.5} 6 0 2 Z" fill="${MOON_SILVER}" stroke-width="1.4"/><circle cx="${side * 5.5}" cy="-3.5" r="1.3" fill="#ffffff" stroke="none"/>`;
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${wing(-1)}${wing(1)}<ellipse cx="0" cy="1" rx="1.8" ry="4.5" fill="#fafafa" stroke-width="1.3"/>`
        + `<path d="M-0.6 -3 Q-2 -6 -3.5 -7 M0.6 -3 Q2 -6 3.5 -7" stroke-width="1"/></g>`;
}
Object.assign(ICON_BODIES, {
    // ---- 精靈月光補到 14 種 ----
    // 玉兔：地上一圈月光，白兔坐在圈裡（長耳朵內側淡青）舉杵往木臼搗，臼上冒出兩顆暈星
    jadeRabbit: moonRing(32, 50, 28, 10)
        + `<path d="M40 40 L54 40 L52 50 L42 50 Z" fill="#8d6e63" stroke-width="2.6"/><ellipse cx="47" cy="40" rx="7" ry="2.2" fill="#5d4037" stroke-width="2"/>`
        + [[-12, 20, -14], [-4, 20, 10]].map(([dx, , a]) => `<g transform="translate(${26 + dx} 22) rotate(${a})"><ellipse cx="0" cy="-8" rx="3.6" ry="9" fill="#fafafa" stroke-width="2.4"/><ellipse cx="0" cy="-8" rx="1.5" ry="6" fill="#b2ebf2" stroke="none"/></g>`).join('')
        + `<ellipse cx="22" cy="40" rx="12" ry="10" fill="#fafafa" stroke-width="2.6"/><ellipse cx="24" cy="28" rx="8.5" ry="7.5" fill="#fafafa" stroke-width="2.6"/>`
        + `<circle cx="28" cy="27" r="1.6" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="29" cy="31" rx="2" ry="1.2" fill="#b2ebf2" stroke="none"/>${shine(18, 36, 2.5, 4, -30)}`
        + `<g transform="rotate(-35 34 34)"><rect x="32" y="20" width="4" height="18" rx="1.5" fill="#d7ccc8" stroke-width="2.2"/></g>`
        + dazeStars([[44, 30], [54, 32]]),
    // 弦月：左邊一圈月光，圈心甩出一彎很寬的銀白新月往右飛（後面兩道速度線），割過兩隻怪
    crescentWave: moonRing(14, 50, 13, 5)
        + duoStroke('M8 24 L22 24 M10 34 L22 34', MOON_SILVER, 2.2)
        + `<g transform="translate(34 30)"><path d="M-6 -24 A26 26 0 0 1 -6 24 A6 24 0 0 0 -6 -24 Z" fill="${MOON_BLUE}" stroke-width="2.8"/><path d="M-3 -18 A20 20 0 0 1 -3 18 A7 18 0 0 0 -3 -18 Z" fill="${MOON_SILVER}" stroke="none"/></g>`
        + foe(52, 14, 0.34) + foe(54, 48, 0.34) + `<path d="M44 12 L58 20 M46 46 L60 54" stroke="#ffffff" stroke-width="2"/>`,
    // 星座：三隻怪頭上各亮一顆金白星，三顆星用銀白線連成三角，中間一圈光
    constellation: `<path d="M14 18 L50 14 L34 48 Z" fill="rgba(179,229,252,0.25)" stroke-width="5"/><path d="M14 18 L50 14 L34 48 Z" stroke="${MOON_BLUE}" stroke-width="2.6"/><path d="M14 18 L50 14 L34 48 Z" stroke="#ffffff" stroke-width="1"/>`
        + foe(14, 34, 0.3) + foe(50, 30, 0.3) + foe(34, 62, 0.3)
        + starMarkAt(14, 18, 9) + starMarkAt(50, 14, 9) + starMarkAt(34, 48, 9),
    // 歸月：一圈月光，一個精靈站回圈裡，身上往四周射出一圈月光矛
    moonReentry: moonRing(32, 50, 28, 10)
        + [0, 45, 90, 135, 180, 225, 270, 315].map(d => placeAt(32, 34, d, `<g transform="translate(12 0)">${moonSpearL(18)}</g>`)).join('')
        + elfArcherAt(32, 36, 0.5, '#66bb6a', '#43a047'),
    // 月紗：一圈月光，一顆敵人的子彈（深紅血彈）飛進圈裡被一層銀白薄紗罩住，後面的拖尾一截一截變短（變慢）
    moonGauze: moonRing(32, 40, 28, 20)
        + `<path d="M2 14 L14 22" stroke="#e57373" stroke-width="4" opacity="0.5"/><path d="M18 25 L24 29" stroke="#e57373" stroke-width="4" opacity="0.7"/>`
        + `<circle cx="32" cy="34" r="7" fill="#c62828" stroke-width="2.4"/>${shine(30, 32, 1.6, 2.4, -30)}`
        + `<circle cx="32" cy="34" r="13" fill="rgba(225,245,254,0.35)" stroke-width="2.6"/><circle cx="32" cy="34" r="13" stroke="${MOON_SILVER}" stroke-width="1.6" stroke-dasharray="4 3"/>`
        + crescentAt(52, 12, 8, -20),
    // 月蛾：一支月光矛插進一隻怪，怪身上飛出三隻淡藍月蛾，沿著虛線繞成一圈
    moonMoth: `<ellipse cx="32" cy="34" rx="26" ry="20" stroke="${MOON_BLUE}" stroke-width="2.2" stroke-dasharray="3 4"/>`
        + foe(30, 38, 0.42) + placeAt(2, 52, -30, moonSpearL(30))
        + mothAt(12, 18, 1.15, -30) + mothAt(50, 14, 1.25, 20) + mothAt(54, 46, 1.1, 60),
    // 月暈：一圈月光，圈外一圈淡紫的月暈往外漾開（兩層），掃過圈外的兩隻怪
    moonHalo: `<ellipse cx="32" cy="38" rx="30" ry="22" stroke="#d1c4e9" stroke-width="7" opacity="0.6"/><ellipse cx="32" cy="38" rx="30" ry="22" stroke="#f3e5f5" stroke-width="2"/>`
        + moonRing(32, 38, 18, 12) + crescentAt(32, 18, 9, -20)
        + foe(8, 22, 0.3) + foe(58, 56, 0.3)
        + `<ellipse cx="32" cy="38" rx="25" ry="17" stroke="#d1c4e9" stroke-width="2" stroke-dasharray="2 4"/>`,
    // 月弓（稀有）：精靈站在月光圈裡拉弓，弓上搭的是一支月光矛，矛尖穿過兩隻怪
    moonBow: moonRing(18, 52, 16, 6) + elfArcherAt(16, 38, 0.55, '#66bb6a', '#43a047')
        + placeAt(22, 32, -8, moonSpearL(40))
        + foe(44, 26, 0.3) + foe(56, 22, 0.3) + crescentAt(52, 52, 8, 0),
    // 月冰（稀有）：一圈月光裡一隻怪被凍在一塊六角淡青冰裡，冰角迸出冰屑往外飛
    moonIce: moonRing(32, 52, 28, 9) + foe(32, 32, 0.46)
        + `<path d="M32 8 L50 18 L50 42 L32 52 L14 42 L14 18 Z" fill="rgba(179,229,252,0.55)" stroke-width="3"/><path d="M19 20 L27 15 L22 36 L17 34 Z" fill="rgba(255,255,255,0.6)" stroke="none"/>`
        + `<path d="M38 22 L42 30 L39 38 M42 30 L48 32" stroke="#ffffff" stroke-width="1.6"/>`
        + [[56, 10, 30], [60, 32, 0], [6, 12, 150], [4, 34, 190]].map(([x, y, d]) => `<g transform="translate(${x} ${y}) rotate(${d})"><path d="M-5 0 L0 -2.6 L5 0 L0 2.6 Z" fill="${MOON_BLUE}" stroke-width="1.6"/></g>`).join(''),
});
// 蜷成球的刺蝟（同遊戲裡的 drawHogBall）
function hogBallAt(x, y, s) {
    const spikes = Array.from({ length: 28 }, (_, i) => { const a = i * Math.PI / 14, r = i % 2 ? 7 : 10.5; return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`; }).join(' ');
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${spikes} Z" fill="#5d4037" stroke-width="${(2 / s).toFixed(1)}"/>`
        + `<circle cx="0" cy="0" r="6" fill="#8d6e63" stroke-width="${(1.6 / s).toFixed(1)}"/><ellipse cx="1.5" cy="1" rx="3" ry="2.6" fill="#ffe0b2" stroke-width="${(1.4 / s).toFixed(1)}"/>`
        + `<circle cx="4" cy="1.5" r="0.9" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="1.2" cy="-0.3" r="0.6" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
// 靈狐小崽（小狐那張）：側身坐著的白狐，淡青耳內與尾尖
function foxCubAt(x, y, s, flip = false) {
    return `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})"><path d="M-8 6 C-16 4 -18 -6 -12 -10 C-12 -4 -9 0 -4 2 Z" fill="#f1fbff" stroke-width="2"/><path d="M-14 -8 C-15 -10 -13 -12 -12 -10 Z" fill="#4dd0e1" stroke="none"/>`
        + `<ellipse cx="0" cy="3" rx="7" ry="6" fill="#f1fbff" stroke-width="2"/><path d="M1 -4 L2 -13 L6 -7 L9 -13 L10 -4 C10 2 2 2 1 -4 Z" fill="#f1fbff" stroke-width="2"/>`
        + `<path d="M3 -10 L3.5 -7 L5 -7.5 Z M8.5 -10 L8 -7 L6.5 -7.5 Z" fill="#4dd0e1" stroke="none"/><circle cx="4" cy="-4" r="0.9" fill="${ICON_OUTLINE}" stroke="none"/><circle cx="8" cy="-4" r="0.9" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<circle cx="6" cy="-1.5" r="1" fill="${ICON_OUTLINE}" stroke="none"/></g>`;
}
Object.assign(ICON_BODIES, {
    // ---- 精靈森林之友補到 14 種 ----
    // 刺蝟：兩隻蜷成球的刺蝟從左下滾向右上（後面滾動的速度線），撞上一隻怪炸開一圈尖刺
    hedgehog: duoStroke('M2 50 L12 50 M4 58 L14 58 M18 30 L26 30', '#d7ccc8', 2.2)
        + foe(48, 20, 0.36) + [0, 45, 90, 135, 180, 225, 270, 315].map(d => placeAt(48, 22, d, `<path d="M14 0 L24 0" stroke-width="4.2"/><path d="M14 0 L24 0" stroke="#d7ccc8" stroke-width="2"/>`)).join('')
        + hogBallAt(24, 50, 1.25) + hogBallAt(38, 36, 1.1),
    // 青蛇：一隻怪身上盤著一條青綠色的蛇（背上深色斑點），蛇頭抬起張嘴咬下去，咬處兩道白色牙印
    greenSnake: foe(32, 26, 0.5)
        + [[7, '#1b1424'], [5, '#66bb6a']].map(([w, c]) => `<ellipse cx="32" cy="46" rx="20" ry="7" stroke="${c}" stroke-width="${w}"/><path d="M14 42 Q32 30 48 38" stroke="${c}" stroke-width="${w}"/>`).join('')
        + [[14, 47], [24, 52], [40, 52], [50, 46], [22, 37], [36, 34]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#2e7d32" stroke="none"/>`).join('')
        + [[7, '#1b1424'], [5, '#66bb6a']].map(([w, c]) => `<path d="M48 38 Q56 32 54 22" stroke="${c}" stroke-width="${w}"/>`).join('')
        + `<ellipse cx="52" cy="18" rx="7" ry="5" transform="rotate(-30 52 18)" fill="#81c784" stroke-width="2.4"/><path d="M47 14 L42 12 L46 17 Z" fill="#fff9c4" stroke-width="1.6"/>`
        + `<circle cx="54" cy="15" r="1.8" fill="#ffeb3b" stroke="none"/><circle cx="54.3" cy="15" r="0.8" fill="${ICON_OUTLINE}" stroke="none"/>`
        + `<path d="M38 18 L40 22 M42 16 L44 20" stroke="#ffffff" stroke-width="2"/>`,
    // 穿山甲：地上掀開一個土洞，穿山甲（一排排褐色鱗甲、尖鼻）從洞裡探出上半身，兩隻怪被掀飛、土塊往外噴
    pangolin: `<ellipse cx="32" cy="54" rx="26" ry="8" fill="#5d4037" stroke-width="3"/><ellipse cx="32" cy="52" rx="16" ry="5" fill="#3e2723" stroke-width="2.4"/>`
        + `<path d="M18 52 Q16 26 32 22 Q46 22 46 40 L44 52 Z" fill="#8d6e63" stroke-width="3"/>`
        + [[24, 30], [32, 28], [40, 32], [22, 38], [30, 36], [38, 40], [26, 46], [34, 44]].map(([x, y]) => `<path d="M${x - 4} ${y} Q${x} ${y - 4.5} ${x + 4} ${y} Q${x} ${y + 4.5} ${x - 4} ${y} Z" fill="#a1887f" stroke-width="2"/>`).join('')
        + `<path d="M42 28 Q54 28 58 34 Q52 38 42 37 Z" fill="#d7ccc8" stroke-width="2.4"/><circle cx="47" cy="31" r="1.5" fill="${ICON_OUTLINE}" stroke="none"/>`
        + flungFoe(8, 16, 0.32, -1, -20) + flungFoe(56, 12, 0.3, 1, 20)
        + [[12, 44, 3], [52, 46, 2.6], [8, 34, 2.2], [58, 38, 2.4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#8d6e63" stroke-width="1.6"/>`).join(''),
    // 抓摔：鷹抓著一隻怪沿虛線弧飛起，弧線的終點是地上一堆怪，落點一圈裂紋
    hawkSlam: `<path d="M8 50 Q20 0 46 44" stroke="#eceff1" stroke-width="2.4" stroke-dasharray="4 4"/>`
        + foe(40, 52, 0.3) + foe(54, 52, 0.3)
        + `<path d="M36 58 L30 62 M48 58 L48 63 M56 58 L62 61 M44 58 L40 62" stroke-width="2.4"/>`
        + placeAt(22, 14, 160, `<g transform="scale(0.8)">${hawkDiveL()}</g>`) + foe(22, 30, 0.34),
    // 螢火：精靈腳邊繞著一圈黃綠色發光的螢火蟲，其中三隻拖著光尾飛向右上的怪
    firefly: elfArcherAt(20, 40, 0.55, '#66bb6a', '#43a047') + foe(52, 16, 0.34)
        + [[8, 50], [30, 52], [6, 34]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#dce775" opacity="0.45" stroke="none"/><circle cx="${x}" cy="${y}" r="2.6" fill="#eeff41" stroke-width="1.6"/>`).join('')
        + [[36, 30, 28, 38], [44, 36, 36, 44], [42, 22, 32, 26]].map(([x, y, x0, y0]) => `<path d="M${x0} ${y0} L${x} ${y}" stroke="#dce775" stroke-width="3" opacity="0.7"/><circle cx="${x}" cy="${y}" r="6" fill="#dce775" opacity="0.45" stroke="none"/><circle cx="${x}" cy="${y}" r="2.8" fill="#eeff41" stroke-width="1.6"/>`).join(''),
    // 小狐：靈狐頭旁邊蹦出兩隻小白狐，撲向下面一隻怪
    foxCubs: foxHeadAt(2, 0, 0.55) + foe(46, 50, 0.34) + foxCubAt(44, 26, 1.15) + foxCubAt(20, 48, 1.05)
        + duoStroke('M30 22 L36 22 M10 44 L14 44', '#e0f7fa', 2),
    // 蟾蜍：左下一隻胖蟾蜍（橄欖綠背、金眼）伸出長長的橘黃舌頭，黏住右上的一隻怪
    toad: foe(50, 18, 0.38)
        + `<path d="M28 42 Q40 30 48 24" stroke-width="7"/><path d="M28 42 Q40 30 48 24" stroke="#ffcc80" stroke-width="4"/><circle cx="48" cy="24" r="5" fill="#ffcc80" stroke-width="2.4"/>`
        + `<ellipse cx="10" cy="56" rx="7" ry="4" fill="#7cb342" stroke-width="2.4"/><ellipse cx="34" cy="56" rx="7" ry="4" fill="#7cb342" stroke-width="2.4"/>`
        + `<ellipse cx="22" cy="46" rx="18" ry="13" fill="#827717" stroke-width="3"/>`
        + [[14, 42, 2.2], [22, 38, 2], [30, 44, 1.8], [12, 50, 1.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#5d6b10" stroke="none"/>`).join('')
        + `<ellipse cx="28" cy="52" rx="9" ry="5" fill="#f0f4c3" stroke-width="2.4"/>`
        + [20, 30].map(x => `<circle cx="${x}" cy="34" r="5.5" fill="#827717" stroke-width="2.6"/><circle cx="${x + 0.6}" cy="33.4" r="3.6" fill="#ffca28" stroke="none"/><ellipse cx="${x + 0.8}" cy="33.4" rx="2.2" ry="1.1" fill="${ICON_OUTLINE}" stroke="none"/>`).join(''),
    // 白鹿（稀有）：一頭白鹿（金白鹿角）繞著精靈奔跑（虛線圈），頭頂撞開一隻怪
    whiteStag: `<ellipse cx="32" cy="44" rx="28" ry="14" stroke="#b2ebf2" stroke-width="2.4" stroke-dasharray="4 4"/>`
        + elfArcherAt(12, 46, 0.4, '#66bb6a', '#43a047') + flungFoe(56, 16, 0.3, 1, 20)
        + `<g transform="translate(30 30) scale(1.05)">`
        + [[-8, -12, 10], [-5, -2, 12], [6, 2, 11], [9, 13, 10]].map(([x, fx, len]) => `<path d="M${x} 2 L${fx} ${2 + len}" stroke-width="3.8"/><path d="M${x} 2 L${fx} ${2 + len}" stroke="#eceff1" stroke-width="2"/>`).join('')
        + `<ellipse cx="0" cy="0" rx="13" ry="6.5" fill="#fafafa" stroke-width="1.8"/><path d="M8 -3 L13 -12 L18 -10 L12 1 Z" fill="#fafafa" stroke-width="1.8"/><ellipse cx="17" cy="-12" rx="5" ry="3.2" transform="rotate(14 17 -12)" fill="#fafafa" stroke-width="1.8"/>`
        + `<path d="M15 -15 L12 -22 L9 -27 M12 -22 L16 -26 M17 -15 L19 -22 L18 -28 M19 -22 L23 -25" stroke-width="3.4"/><path d="M15 -15 L12 -22 L9 -27 M12 -22 L16 -26 M17 -15 L19 -22 L18 -28 M19 -22 L23 -25" stroke="#fff8e1" stroke-width="1.6"/>`
        + `<circle cx="18" cy="-13" r="0.9" fill="${ICON_OUTLINE}" stroke="none"/><ellipse cx="-3" cy="-3" rx="6" ry="1.6" fill="#ffffff" stroke="none"/></g>`,
    // 獵號（稀有）：一支箭射中一隻怪，怪頭上一個淡綠獸掌印、腳下一圈虛線，兩隻夥伴（靈狐、鷹）從兩邊撲向牠
    preyCall: `<ellipse cx="32" cy="50" rx="16" ry="6" stroke="#c5e1a5" stroke-width="2.6" stroke-dasharray="4 3"/>`
        + foe(32, 38, 0.42) + pawPrintAt(32, 12, 0.85, '#c5e1a5') + arrow(4, 54, 24, 42, STEEL, '#a5d6a7', 0.8)
        + foxCubAt(8, 30, 0.95) + placeAt(56, 32, 210, `<g transform="scale(0.6)">${hawkDiveL()}</g>`),
});
export const ICON_SVGS =Object.fromEntries(Object.entries(ICON_BODIES).map(([k, v]) => [k, iconSvg(v)]));

// 名字寫成「img:網址」就直接用那張圖（召喚卡用那種兵的立繪當圖示，見 src/blessings.js 的 buildSummonBlessings）
export const IMG_ICON = 'img:';
export function iconHtml(name, cls = 'icon') {
    if (name.startsWith(IMG_ICON)) return `<span class="${cls}" aria-hidden="true"><img class="icon-img" src="${name.slice(IMG_ICON.length)}" alt=""></span>`;
    return `<span class="${cls}" aria-hidden="true">${ICON_SVGS[name] || ''}</span>`;
}

const iconImages = {};
export function preloadIconImages() {
    return Promise.all(Object.entries(ICON_SVGS).map(([name, svg]) => new Promise(resolve => {
        const img = new Image();
        img.onload = () => { iconImages[name] = img; resolve(); };
        img.onerror = () => resolve();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    })));
}
export function getIconImage(name) {
    if (name && name.startsWith(IMG_ICON)) {
        if (!iconImages[name]) { const img = new Image(); img.src = name.slice(IMG_ICON.length); iconImages[name] = img; }
        return iconImages[name].complete ? iconImages[name] : null;
    }
    return iconImages[name] || null;
}
// 底部卡片的頭像要一個網址：沒有立繪的卡（血魔法、武僧的拳）用圖示
export function iconDataUrl(name) { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ICON_SVGS[name] || '')}`; }
