// 數學與數字格式的小工具（不碰任何遊戲狀態）

export function distanceSq(pos1, pos2) { const dx = pos1.x - pos2.x; const dy = pos1.y - pos2.y; return dx * dx + dy * dy; }
export function normalizeVector(vec) { const mag = Math.sqrt(vec.x * vec.x + vec.y * vec.y); if (mag === 0) return { x: 0, y: 0 }; return { x: vec.x / mag, y: vec.y / mag }; }
export function randomInRange(min, max) { return Math.random() * (max - min) + min; }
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
