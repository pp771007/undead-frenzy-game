// 數學與數字格式的小工具（不碰任何遊戲狀態）

export function distanceSq(pos1, pos2) { const dx = pos1.x - pos2.x; const dy = pos1.y - pos2.y; return dx * dx + dy * dy; }
export function normalizeVector(vec) { const mag = Math.sqrt(vec.x * vec.x + vec.y * vec.y); if (mag === 0) return { x: 0, y: 0 }; return { x: vec.x / mag, y: vec.y / mag }; }
export function randomInRange(min, max) { return Math.random() * (max - min) + min; }
// 預判瞄準：子彈飛到目標要多久，就瞄準它那時會到的地方。直接瞄現在的位置的話，遠一點的怪一橫移就打不到
// （精靈繞著怪射，追過來的怪跟著橫移，射程 300 的箭幾乎全落空，首領、骷髏滿血卡關）。
// velX / velY 只有怪有（主迴圈每格量一次），打我方的子彈照舊瞄當下的位置，玩家才躲得掉；突進、瞬移的瞬間速度很大，提前量封頂
export const LEAD_MAX_TIME = 0.6;
export function leadPoint(fromX, fromY, target, speed) {
    const vx = target.velX || 0, vy = target.velY || 0;
    let x = target.pos.x, y = target.pos.y;
    for (let i = 0; i < 2; i++) {
        const t = Math.min(LEAD_MAX_TIME, Math.hypot(x - fromX, y - fromY) / speed);
        x = target.pos.x + vx * t; y = target.pos.y + vy * t;
    }
    return { x, y };
}
// 畫面上的數字一律走這裡：血量、回血、扣血、靈魂、結晶、費用、獎勵……
// 遊戲裡的數值多半是小數（吸血、每秒回血、按比例扣血），直接塞進字串會印出 +1.3149999999999977
export function formatNumberK(num) {
    num = Math.round(num);
    if (num < 1000) {
        return num.toString();
    }
    const kNum = num / 1000;
    let formatted = kNum.toFixed(2);
    if (formatted.endsWith('.00')) {
        formatted = formatted.substring(0, formatted.length - 3);
    } else if (formatted.endsWith('0')) {
        formatted = formatted.substring(0, formatted.length - 1);
    }
    return formatted + 'K';
}
