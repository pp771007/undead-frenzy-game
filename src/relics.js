// 詛咒與戰場遺跡：祭壇／靈泉／寶棺的出現、效果與寶棺轉盤；新威脅的橫幅介紹
import { ICON_SVGS, getIconImage } from './icons.js';
import { CONFIG } from './config.js';
import { gameState, meta, worldTime } from './state.js';
import { distanceSq, formatNumberK, randomInRange } from './util.js';
import { ctx, inView } from './view.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { FRENZY_SPARK_COLOR, FRENZY_SPARK_SUMMONS } from './render.js';
import { showScreen } from './screens.js';
import { updateUI } from './hud.js';
import { draftPool, grantDraft, openDraft, queueDraft } from './draft.js';
import { isFinalWave } from './rules.js';
import { classDef, images } from './classes.js';
import { gainXp, xpToNext } from './blessings.js';
import { saveMeta, stats } from './meta.js';
import { uiElements } from './camera.js';
import { TEXT_OUTLINE, addShake } from './canvas-text.js';
import { getSprite } from './sprites.js';

// ---------- 詛咒：通關後解鎖的自選難度，每一級多一條規則、結晶倍率跟著提高（同 Hades 熱度 / Slay the Spire 進階） ----------
// ---------- 戰場遺跡：開戰後在畫面外冒出一座祭壇／靈泉／寶棺，法師帶著大軍走過去站上去才生效 ----------
// 靠地圖物件讓走位有目的：
// 空地圖上移動只為了閃招和吸靈魂。大軍跟著法師走，「要把整支軍隊拉去哪裡打」本身就是一個決定
const RELIC_START_WAVE = 2;
// 遺跡不跟著波次走：在場上待 RELIC_LIFE 秒「戰鬥時間」（波與波之間不算），跨波也還在。
// 綁在波次上時一波常只剩十幾秒，走過去剛啟動就收掉了（實測每 5 座有 1 座是在那波剩不到 5 秒時才啟動）
export const RELIC_LIFE = 40;
// 剩這麼多秒時倒數圈開始閃
const RELIC_BLINK_AT = 6;
// 第一座在第 RELIC_START_WAVE 波開戰後幾秒出現：避開開戰橫幅，也讓大軍先接上戰線，走過去才有「離開陣地」的代價
export const RELIC_FIRST_DELAY_MIN = 4, RELIC_FIRST_DELAY_MAX = 9;
// 場上的遺跡都處理掉（拿了、崩了、散了）之後，再隔這麼久的戰鬥時間冒下一座
const RELIC_GAP_MIN = 24, RELIC_GAP_MAX = 38;
// 二選一：從這一波起，一部分遺跡成對冒在相反方向，走進其中一座、另一座就崩塌（要血還是要錢）
const RELIC_FORK_WAVE = 4;
const RELIC_FORK_CHANCE = 0.4;
// 成對的第二座偏離正對面最多這麼多弧度：不會永遠剛好在正後方
const RELIC_FORK_SPREAD = 0.5;
const RELIC_DIST_MIN = 260, RELIC_DIST_MAX = 360;
export const RELIC_RADIUS = 42;
// 讀條中途離開：每秒退回這個比例（被怪逼走一下不會全部重來）
const RELIC_DRAIN_PER_SEC = 0.35;
const RELIC_HEAL_TEXT_EVERY = 0.6;
// 靈泉的權重 = 這個數 × 法師缺血比例：滿血時不出，越殘越容易出
const RELIC_SPRING_NEED_WEIGHT = 2.5;
// art／artW：立繪與畫出來的寬（世界單位，法師約 48），高照圖的比例
export const RELIC_TYPES = {
    altar: { name: '戰鼓祭壇', hint: '站上去，大軍狂暴', icon: 'altar', art: 'relic_altar', artW: 62, color: '#E1BEE7', glow: '186, 104, 200', channel: 2, frenzy: 12, weight: 1 },
    // pool：一座泉總共回多少（× 法師血量上限），回完就乾
    spring: { name: '靈泉', hint: '站在裡面回血', icon: 'spring', art: 'relic_spring', artW: 72, color: '#A5D6A7', glow: '67, 160, 71', healPerSec: 0.15, pool: 0.6 },
    coffin: { name: '封印寶棺', hint: '站上去打開', icon: 'coffinRelic', art: 'relic_coffin', artW: 80, color: '#FFE082', glow: '255, 179, 0', channel: 3, weight: 1 },
};
// 祭壇每座只有一種效果，冒出來時就決定：頭上的圖示就是那個效果、圈的顏色也跟著換，走過去之前就看得懂會拿到什麼。
// 效果刻意少、各自一句話講得完（大軍變強／自己變硬／怪變慢／撿經驗），戰局中瞄一眼就認得
// frenzy 是原本的戰鼓（各職業的 onRelic 換成自己的版本）；其他幾種所有職業都一樣
export const ALTAR_EFFECTS = {
    frenzy: { name: '戰鼓祭壇', hint: '站上去，大軍狂暴', icon: 'altar', color: '#E1BEE7', glow: '186, 104, 200' },
    ward: { name: '護佑祭壇', hint: '站上去，10 秒內受傷減半', icon: 'altarWard', color: '#80DEEA', glow: '0, 172, 193', time: 10, mult: 0.5 },
    slow: { name: '遲滯祭壇', hint: '站上去，全場怪物變慢', icon: 'altarSlow', color: '#C5E1A5', glow: '124, 179, 66', time: 7, amount: 0.5 },
    // 經驗不會自動收回，邊跑邊打留在身後的經驗靠這座撿回來
    magnet: { name: '聚寶祭壇', hint: '站上去，地上的經驗全部飛過來', icon: 'altarMagnet', color: '#FFCC80', glow: '255, 167, 38' },
};
// 地上的經驗球少於這麼多顆時不出聚寶祭壇：開局沒什麼好撿，站上去等於白走一趟
const ALTAR_MAGNET_MIN_ORBS = 40;
// 遲滯期間每隔這麼久把全場的怪（含新冒出來的）再緩一次
const ALTAR_SLOW_REAPPLY = 0.5;
// 寶棺開出什麼：開棺時跳出轉盤，轉到哪一格拿哪個（開箱的期待）。
// 每一格都是看得到的變化（選卡、升級）：兵種 +2 級那種只加數值的拿掉了，進化拿掉之後玩家感覺不到
// 最差的「升級」也是一次三選一再加上兵種跟著升
const COFFIN_PRIZES = {
    legend: { label: '傳說', result: '傳說祝福', icon: 'draft', color: '#ffd54f', dark: '#9a6b0c' },
    rare: { label: '稀有', result: '稀有祝福', icon: 'draft', color: '#64b5f6', dark: '#1d4d7e' },
    // 格子的字跟著格子轉：「×2」轉 45 度會看成「+2」，所以用字
    double: { label: '兩次', result: '兩次祝福', icon: 'draft', color: '#f1ead6', dark: '#8d7b5a' },
    level: { label: '升級', result: '升級！', icon: 'levelUp', color: '#9ccc65', dark: '#3d6b1c' },
};
// 盤面一圈的格子（順時針，第一格在正上方）：每格一樣大，所以盤面上看到的比例就是真的機率；同一種不相鄰
const COFFIN_WHEEL = ['legend', 'level', 'rare', 'double', 'level', 'rare', 'double', 'level'];
// 遺跡畫出來的樣子：祭壇疊上它那種效果的名字、圖示、顏色
export function relicLook(r) {
    const T = RELIC_TYPES[r.kind];
    return r.kind === 'altar' ? { ...T, ...ALTAR_EFFECTS[r.effect || 'frenzy'] } : T;
}
// 物件的底邊落在範圍圈中心往下這麼多：看起來是「放在圈裡」，法師走進圈時站在物件前面
const RELIC_ART_BASE = 16;
// 喝乾的靈泉、還沒拿完的泉：立繪的不透明度從這個值（快乾了）到 1（滿的）
const RELIC_SPRING_DRY_ALPHA = 0.45;
function relicArtSize(T) {
    const img = images[T.art];
    if (!img) return null;
    return { img, w: T.artW, h: T.artW * img.height / img.width };
}

export function scheduleRelic(wave) {
    if (wave === RELIC_START_WAVE) gameState.relicTimer = randomInRange(RELIC_FIRST_DELAY_MIN, RELIC_FIRST_DELAY_MAX);
}

function pickRelicKind(exclude) {
    const p = gameState.player;
    const w = {};
    for (const k in RELIC_TYPES) w[k] = RELIC_TYPES[k].weight || 0;
    w.spring = RELIC_SPRING_NEED_WEIGHT * (1 - p.currentHealth / p.maxHealth);
    if (exclude) w[exclude] = 0;
    let total = 0;
    for (const k in w) total += w[k];
    let r = Math.random() * total;
    for (const k in w) { r -= w[k]; if (r < 0) return k; }
    return exclude === 'coffin' ? 'altar' : 'coffin';
}

function placeRelic(kind, angle, pair) {
    const p = gameState.player, T = RELIC_TYPES[kind];
    const [dMin, dMax] = classDef().relicDist || [RELIC_DIST_MIN, RELIC_DIST_MAX];
    const d = randomInRange(dMin, dMax);
    const r = { kind, x: p.pos.x + Math.cos(angle) * d, y: p.pos.y + Math.sin(angle) * d, progress: 0, pool: T.pool || 0, healFrac: 0, healShown: 0, healTextTimer: 0, done: false, fade: 1, life: RELIC_LIFE, pair };
    if (kind === 'altar') {
        const effects = Object.keys(ALTAR_EFFECTS).filter(k => k !== 'magnet' || gameState.orbs.length >= ALTAR_MAGNET_MIN_ORBS);
        r.effect = effects[Math.floor(Math.random() * effects.length)];
    }
    gameState.relics.push(r);
    return r;
}

// 橫幅同一時間只放一張。hold 的（開戰前的新威脅介紹）不能被蓋掉：期間來的橫幅排隊，等它收掉再依序出。
// 排過隊才出來的橫幅被新的蓋掉時退回隊伍最前面，不會就這樣不見（例：介紹時剛好倒下復活，又碰上開戰時的事件橫幅）
export function showBanner(b) {
    const cur = gameState.banner;
    if (cur && cur.hold) { gameState.bannerQueue.push({ ...b, queued: true }); return; }
    if (cur && cur.queued && cur.life > 0) gameState.bannerQueue.unshift(cur);
    gameState.banner = b;
}
// 新東西（遺跡、屍爆、毒、撿經驗…）只在玩家第一次碰到時用橫幅介紹一次；之後靠畫面上的圖示就認得。
// 已經有別的橫幅時先不講，下次碰到再講（key 記在 meta.relicSeen，沿用舊名，玩過的人不會被重講一次）
export function introduceOnce(key, text, sub, color, icon) {
    meta.relicSeen = meta.relicSeen || {};
    if (meta.relicSeen[key] || gameState.banner) return;
    gameState.banner = { text, sub, color, life: CONFIG.wave.bannerDuration * 1.5, icon };
    meta.relicSeen[key] = true;
    saveMeta();
}

function spawnRelic() {
    const p = gameState.player;
    if (!p || !p.isAlive) return;
    const a = Math.random() * Math.PI * 2;
    const kind = pickRelicKind();
    const fork = gameState.currentWave >= RELIC_FORK_WAVE && Math.random() < RELIC_FORK_CHANCE;
    const pair = fork ? Math.random() : 0;
    const first = placeRelic(kind, a, pair);
    if (fork) {
        placeRelic(pickRelicKind(kind), a + Math.PI + randomInRange(-RELIC_FORK_SPREAD, RELIC_FORK_SPREAD), pair);
        introduceOnce('fork', '二選一', '走進一座，另一座就崩塌', '#FFE082', 'fork');
    }
    const L = relicLook(first);
    // 戰鼓沿用舊的 key 'altar'：玩過的人不用再介紹一次
    introduceOnce(first.effect && first.effect !== 'frenzy' ? `altar_${first.effect}` : kind, L.name, L.hint, L.color, L.icon);
    Sfx.play('spawn');
}

// 二選一：走進其中一座的那一刻，另一座崩塌
function breakRelicPartner(r) {
    for (const o of gameState.relics) {
        if (o === r || o.done || o.pair !== r.pair) continue;
        o.done = true;
        spawnParticles(o.x, o.y, '#9E9E9E', 24, 120, 0.6, 3);
        spawnFloatText(o.x, o.y - 30, '崩塌', '#BDBDBD', 14, 1);
    }
    r.pair = 0;
}

function expireRelic(r) {
    r.done = true;
    spawnParticles(r.x, r.y, relicLook(r).color, 12, 60, 0.5, 2);
    spawnFloatText(r.x, r.y - 30, '消散', '#BDBDBD', 13, 0.9);
}

export function finishRelic(r) {
    const T = relicLook(r);
    const p = gameState.player;
    r.done = true;
    stats().relics[r.kind] = (stats().relics[r.kind] || 0) + 1;
    gameState.run.relics[r.kind] = true;
    spawnParticles(r.x, r.y, T.color, 30, 160, 0.7, 3);
    const effect = r.kind === 'altar' ? (r.effect || 'frenzy') : null;
    if (effect === 'ward') {
        gameState.wardTimer = Math.max(gameState.wardTimer || 0, T.time);
        spawnFloatText(p.pos.x, p.pos.y - 34, '護佑：受傷減半', T.color, 18, 1.2, T.icon);
        spawnParticles(p.pos.x, p.pos.y, T.color, 24, 120, 0.6, 3);
        Sfx.play('nova');
        return;
    }
    if (effect === 'slow') {
        gameState.altarSlowTimer = Math.max(gameState.altarSlowTimer || 0, T.time);
        gameState.altarSlowTick = 0;
        spawnFloatText(p.pos.x, p.pos.y - 34, '遲滯：怪物變慢', T.color, 18, 1.2, T.icon);
        addShake(4);
        Sfx.play('nova');
        return;
    }
    if (effect === 'magnet') {
        for (const o of gameState.orbs) o.attracted = true;
        spawnFloatText(p.pos.x, p.pos.y - 34, '經驗全部飛過來！', T.color, 18, 1.2, T.icon);
        spawnParticles(p.pos.x, p.pos.y, T.color, 24, 140, 0.6, 3);
        Sfx.play('nova');
        return;
    }
    // 職業的 onRelic 只換掉戰鼓（frenzy）和寶棺；其他祭壇所有職業都一樣
    if (classDef().onRelic && classDef().onRelic(r)) return;
    if (r.kind === 'altar') {
        gameState.frenzyTimer = Math.max(gameState.frenzyTimer, T.frenzy);
        spawnFloatText(p.pos.x, p.pos.y - 34, '大軍狂暴！', '#E1BEE7', 18, 1.1, 'armyFrenzy');
        const live = gameState.summons, step = Math.max(1, Math.floor(live.length / FRENZY_SPARK_SUMMONS));
        for (let i = 0; i < live.length; i += step) if (live[i].isAlive) spawnParticles(live[i].pos.x, live[i].pos.y, FRENZY_SPARK_COLOR, 3, 60, 0.5, 3);
        addShake(5);
        Sfx.play('nova');
    } else if (r.kind === 'coffin') {
        openCoffin();
    } else {
        spawnFloatText(r.x, r.y - 30, '乾涸', '#A5D6A7', 13, 0.9);
    }
}

// 抽格子：那個稀有度已經沒有卡可拿（傳說都拿過了）的格子不會停
function coffinPrizeAvailable(id) {
    return id === 'legend' || id === 'rare' ? draftPool(id).length > 0 : true;
}
function pickCoffinSlot() {
    const slots = COFFIN_WHEEL.map((id, i) => i).filter(i => coffinPrizeAvailable(COFFIN_WHEEL[i]));
    return slots[Math.floor(Math.random() * slots.length)];
}

// ---------- 寶棺轉盤：戰場停住，轉盤轉幾圈停在抽到的那一格，亮一下再收掉、發獎 ----------
const WHEEL_SPIN_TIME = 3.2;
const WHEEL_SPINS = 5;
// 停在格子裡的哪裡：格子中心左右這個比例內隨機，不會每次都停在正中間
const WHEEL_LAND_JITTER = 0.35;
// 停下來之後亮多久自動收掉（點一下可以馬上收）
const WHEEL_HOLD = 1.6;
// 指針被格線撥到時往回彈多少度、多快回正
const WHEEL_KICK_DEG = 22, WHEEL_KICK_DECAY = 9;
const WHEEL_R = 112, WHEEL_RIM = 12, WHEEL_BULBS = 16;
let wheelAnim = null;

function wheelSlotDeg() { return 360 / COFFIN_WHEEL.length; }
// 一格扇形的路徑：以正上方為 0 度、順時針
function wheelWedgePath(i, r) {
    const d = wheelSlotDeg(), a0 = (i - 0.5) * d, a1 = (i + 0.5) * d;
    const pt = a => { const rad = (a - 90) * Math.PI / 180; return `${(Math.cos(rad) * r).toFixed(2)} ${(Math.sin(rad) * r).toFixed(2)}`; };
    return `M0 0 L${pt(a0)} A${r} ${r} 0 0 1 ${pt(a1)} Z`;
}
// 圖示的 SVG 字串塞進轉盤裡：外層 <svg> 補上位置與大小
function wheelIcon(name, x, y, size) {
    return (ICON_SVGS[name] || '').replace('<svg ', `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);
}
function buildWheelSvg() {
    const d = wheelSlotDeg(), R = WHEEL_R;
    const defs = Object.entries(COFFIN_PRIZES).map(([id, P]) =>
        `<radialGradient id="wg-${id}" cx="0" cy="0" r="${R}" gradientUnits="userSpaceOnUse"><stop offset="0.25" stop-color="${P.color}"/><stop offset="1" stop-color="${P.dark}"/></radialGradient>`).join('');
    const wedges = COFFIN_WHEEL.map((id, i) => {
        const P = COFFIN_PRIZES[id];
        return `<path class="wheel-wedge" data-slot="${i}" d="${wheelWedgePath(i, R)}" fill="url(#wg-${id})"/>`
            // 字放外圈（格子寬、放得下兩個字）、圖示放內圈
            + `<g transform="rotate(${i * d})"><text class="wheel-label" x="0" y="${-R + 30}">${P.label}</text>`
            + `${wheelIcon(P.icon, -16, -R + 40, 32)}</g>`;
    }).join('');
    const bulbs = Array.from({ length: WHEEL_BULBS }, (_, i) => {
        const a = (i / WHEEL_BULBS) * Math.PI * 2, r = R + WHEEL_RIM / 2 + 1;
        return `<circle class="wheel-bulb${i % 2 ? ' odd' : ''}" cx="${(Math.cos(a) * r).toFixed(2)}" cy="${(Math.sin(a) * r).toFixed(2)}" r="3.6"/>`;
    }).join('');
    const ring = R + WHEEL_RIM / 2 + 1;
    return `<defs>${defs}<radialGradient id="wg-shade" cx="0" cy="0" r="${R}" gradientUnits="userSpaceOnUse"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></radialGradient></defs>`
        + `<circle r="${R + WHEEL_RIM + 4}" fill="#000" opacity="0.45" transform="translate(0 6)"/>`
        + `<g id="wheel-rotor">${wedges}<circle r="${R}" fill="url(#wg-shade)" pointer-events="none"/>`
        + COFFIN_WHEEL.map((_, i) => `<path d="M0 0 L0 ${-R}" transform="rotate(${(i + 0.5) * d})" stroke="#1b1424" stroke-width="3"/>`).join('')
        + `<path id="wheel-win" d="" fill="#fff" opacity="0"/></g>`
        + `<circle r="${ring}" fill="none" stroke="#1b1424" stroke-width="${WHEEL_RIM + 5}"/>`
        + `<circle r="${ring}" fill="none" stroke="#6d4c41" stroke-width="${WHEEL_RIM}"/>`
        + `<circle r="${ring - WHEEL_RIM / 2 + 1}" fill="none" stroke="#a1887f" stroke-width="1.5"/>`
        + bulbs
        + `<circle r="27" fill="#3e2723" stroke="#1b1424" stroke-width="4"/><circle r="22" fill="#5d4037" stroke="#ffca28" stroke-width="2.5"/>`
        + wheelIcon('coffinRelic', -17, -17, 34)
        + `<g id="wheel-pointer"><path d="M0 ${-R + 8} L-13 ${-R - 20} Q0 ${-R - 30} 13 ${-R - 20} Z" fill="#ffca28" stroke="#1b1424" stroke-width="4" stroke-linejoin="round"/>`
        + `<circle cx="0" cy="${-R - 19}" r="4.5" fill="#fff3c4" stroke="#1b1424" stroke-width="2.5"/></g>`;
}

function openCoffin() {
    const slot = pickCoffinSlot();
    const d = wheelSlotDeg();
    const jitter = (Math.random() * 2 - 1) * WHEEL_LAND_JITTER * d;
    // 轉盤順時針轉 θ 度時，正上方對著的是 -θ 那個角度：要停在第 slot 格，θ = 360 - slot × 每格度數
    const target = WHEEL_SPINS * 360 + (360 - slot * d) + jitter;
    const svg = uiElements.wheelSvg;
    if (!svg.firstChild) svg.innerHTML = buildWheelSvg();
    svg.querySelector('#wheel-win').setAttribute('opacity', '0');
    uiElements.wheelResult.textContent = '';
    uiElements.wheelResult.className = 'title-text';
    uiElements.coffinWheel.classList.add('spinning');
    uiElements.coffinWheel.classList.remove('landed');
    gameState.wheelOpen = true;
    showScreen(uiElements.coffinWheel, true);
    Sfx.play('spawn');
    wheelAnim = { slot, target, start: performance.now(), angle: 0, lastBoundary: 0, kick: 0, last: performance.now(), landedAt: 0 };
    requestAnimationFrame(stepWheel);
}
function wheelEase(t) { return 1 - Math.pow(1 - t, 4); }
function stepWheel(now) {
    const w = wheelAnim;
    if (!w) return;
    const dt = Math.min(0.05, (now - w.last) / 1000);
    w.last = now;
    const t = Math.min(1, (now - w.start) / 1000 / WHEEL_SPIN_TIME);
    w.angle = w.target * wheelEase(t);
    // 每過一條格線：喀一聲、指針被撥一下
    const boundary = Math.floor((w.angle + wheelSlotDeg() / 2) / wheelSlotDeg());
    if (boundary !== w.lastBoundary) { w.lastBoundary = boundary; w.kick = 1; Sfx.play('click'); }
    w.kick = Math.max(0, w.kick - dt * WHEEL_KICK_DECAY);
    const svg = uiElements.wheelSvg;
    svg.querySelector('#wheel-rotor').setAttribute('transform', `rotate(${w.angle.toFixed(2)})`);
    svg.querySelector('#wheel-pointer').setAttribute('transform', `rotate(${(-w.kick * WHEEL_KICK_DEG).toFixed(1)} 0 ${-WHEEL_R - 19})`);
    if (t >= 1 && !w.landedAt) landWheel(now);
    if (w.landedAt && now - w.landedAt >= WHEEL_HOLD * 1000) { closeCoffinWheel(); return; }
    requestAnimationFrame(stepWheel);
}
function landWheel(now) {
    const w = wheelAnim, id = COFFIN_WHEEL[w.slot], P = COFFIN_PRIZES[id];
    w.landedAt = now;
    w.angle = w.target;
    const win = uiElements.wheelSvg.querySelector('#wheel-win');
    win.setAttribute('d', wheelWedgePath(w.slot, WHEEL_R));
    win.setAttribute('opacity', '1');
    uiElements.coffinWheel.classList.remove('spinning');
    uiElements.coffinWheel.classList.add('landed');
    uiElements.wheelResult.textContent = P.result;
    uiElements.wheelResult.className = `title-text prize-${id}`;
    Sfx.play(id === 'legend' ? 'comboMilestone' : 'upgrade');
}
// 點一下：還在轉就直接停到結果，停好了就收掉
// 剛跳出來、剛停下來的這一下不理：走位時手指還在點，不要一碰就把轉盤跳過
const WHEEL_TAP_GRACE = 0.5;
export function tapCoffinWheel() {
    const w = wheelAnim, now = performance.now();
    if (!w || now - (w.landedAt || w.start) < WHEEL_TAP_GRACE * 1000) return;
    if (!w.landedAt) { w.start = now - WHEEL_SPIN_TIME * 1000; return; }
    closeCoffinWheel();
}
export function closeCoffinWheel() {
    const w = wheelAnim;
    if (!w) return;
    wheelAnim = null;
    gameState.wheelOpen = false;
    showScreen(uiElements.coffinWheel, false);
    grantCoffinPrize(COFFIN_WHEEL[w.slot]);
    updateUI();
}
function grantCoffinPrize(id) {
    // 升級：直接補滿這一級的經驗，升級本身就會跳三選一
    if (id === 'level') { gainXp(Math.max(0, xpToNext(gameState.heroLevel) - gameState.xp)); return; }
    grantDraft(id === 'double' ? null : id);
    if (id === 'double') grantDraft(null);
    if (gameState.pendingDraft && !gameState.draftOpen && !gameState.victoryOpen) openDraft();
}

// 遲滯祭壇：期間內每隔一下把全場的怪緩一次，後來才冒出來的也逃不掉
export function updateAltarSlow(deltaTime) {
    if (!(gameState.altarSlowTimer > 0) || gameState.betweenWaves) return;
    gameState.altarSlowTimer = Math.max(0, gameState.altarSlowTimer - deltaTime);
    gameState.altarSlowTick -= deltaTime;
    if (gameState.altarSlowTick > 0) return;
    gameState.altarSlowTick = ALTAR_SLOW_REAPPLY;
    const dur = Math.min(gameState.altarSlowTimer, ALTAR_SLOW_REAPPLY + 0.1);
    if (dur <= 0) return;
    for (const m of gameState.monsters) if (m.isAlive) m.applySlow(ALTAR_EFFECTS.slow.amount, dur);
}

export function updateRelics(deltaTime) {
    const fighting = !gameState.betweenWaves;
    const hadLive = gameState.relics.some(r => !r.done);
    if (fighting && !hadLive && gameState.currentWave >= RELIC_START_WAVE && !isFinalWave(gameState.currentWave)) {
        gameState.relicTimer -= deltaTime;
        if (gameState.relicTimer <= 0) spawnRelic();
    }
    if (!gameState.relics.length) return;
    const p = gameState.player;
    const rSq = RELIC_RADIUS * RELIC_RADIUS;
    for (const r of gameState.relics) {
        if (r.done) { r.fade -= deltaTime * 2; continue; }
        if (fighting) {
            r.life -= deltaTime;
            if (r.life <= 0) { expireRelic(r); continue; }
        }
        const T = relicLook(r);
        const inside = p && p.isAlive && distanceSq(p.pos, r) <= rSq;
        if (inside && r.pair) breakRelicPartner(r);
        if (r.kind === 'spring') {
            r.healTextTimer -= deltaTime;
            if (inside && classDef().onSpring) classDef().onSpring(r, deltaTime);
            else if (inside && p.currentHealth < p.maxHealth) {
                r.healFrac += Math.min(p.maxHealth * T.healPerSec * deltaTime, r.pool * p.maxHealth);
                // 血量可能是小數：照整數補（最後一點補到滿為止），回了幾點才會是整數
                const whole = Math.min(Math.floor(r.healFrac), Math.ceil(p.maxHealth - p.currentHealth));
                if (whole > 0) {
                    p.currentHealth = Math.min(p.maxHealth, p.currentHealth + whole);
                    r.healFrac -= whole;
                    r.pool -= whole / p.maxHealth;
                    r.healShown += whole;
                }
                if (Math.random() < deltaTime * 8) spawnParticles(p.pos.x + randomInRange(-12, 12), p.pos.y + 6, T.color, 1, 30, 0.6, 3);
            }
            if (r.healShown > 0 && (r.healTextTimer <= 0 || !inside)) {
                spawnFloatText(p.pos.x, p.pos.y - 24, `+${formatNumberK(r.healShown)} HP`, '#81C784', 14, 0.9);
                r.healShown = 0;
                r.healTextTimer = RELIC_HEAL_TEXT_EVERY;
            }
            if (r.pool <= 0) finishRelic(r);
            continue;
        }
        const cls = classDef();
        r.progress = inside ? r.progress + deltaTime * (cls.relicChannelMult ? cls.relicChannelMult() : 1) / T.channel : Math.max(0, r.progress - deltaTime * RELIC_DRAIN_PER_SEC);
        if (r.progress >= 1) finishRelic(r);
    }
    gameState.relics = gameState.relics.filter(r => r.fade > 0);
    if (hadLive && !gameState.relics.some(r => !r.done)) gameState.relicTimer = randomInRange(RELIC_GAP_MIN, RELIC_GAP_MAX);
}

// 波次結束：遺跡留在場上（倒數停住，下一波接著算）；寶棺開出的祝福接在這一波的祝福後面
export function settleRelicsAtWaveEnd() {
    if (gameState.relicDrafts <= 0) return;
    if (gameState.pendingDraft) gameState.extraDrafts += gameState.relicDrafts;
    else { queueDraft(); gameState.extraDrafts += gameState.relicDrafts - 1; }
    gameState.relicDrafts = 0;
}

// 地上那一圈（站上去的範圍）和物件本身：畫在召喚物底下，大軍走過去會擋在前面
export function drawRelicsGround() {
    const t = worldTime;
    for (const r of gameState.relics) {
        if (!inView(r)) continue;
        const T = relicLook(r);
        const fill = 0.1 + 0.05 * Math.sin(t * 3);
        ctx.globalAlpha = Math.max(0, r.fade);
        ctx.fillStyle = `rgba(${T.glow}, ${fill.toFixed(2)})`;
        ctx.beginPath(); ctx.arc(r.x, r.y, RELIC_RADIUS, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = TEXT_OUTLINE;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = `rgba(${T.glow}, 0.35)`;
        ctx.lineWidth = 2;
        ctx.stroke();
        // 外圈就是倒數：剩多少時間就畫多長，快散掉時閃
        if (!r.done) {
            const left = Math.max(0, r.life / RELIC_LIFE);
            const blink = r.life < RELIC_BLINK_AT ? 0.45 + 0.55 * Math.abs(Math.sin(t * 6)) : 1;
            ctx.globalAlpha = Math.max(0, r.fade) * blink;
            ctx.strokeStyle = T.color;
            ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(r.x, r.y, RELIC_RADIUS, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
            ctx.globalAlpha = Math.max(0, r.fade);
        }
        // 慢慢轉的虛線內圈：一眼看得出是「可以站上去的地方」，不是怪的招式預警（預警是紅的、會填滿）
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.rotate(t * 0.6);
        ctx.setLineDash([7, 7]);
        ctx.strokeStyle = `rgba(${T.glow}, 0.8)`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, RELIC_RADIUS - 7, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        const art = relicArtSize(T);
        if (art) {
            const full = r.kind === 'spring' ? r.pool / T.pool : 1;
            ctx.globalAlpha = Math.max(0, r.fade) * (RELIC_SPRING_DRY_ALPHA + (1 - RELIC_SPRING_DRY_ALPHA) * full);
            ctx.drawImage(getSprite(art.img, art.w, art.h), r.x - art.w / 2, r.y + RELIC_ART_BASE - art.h, art.w, art.h);
        }
    }
    ctx.globalAlpha = 1;
}

// 浮在上面的圖示與讀條：畫在法師與召喚物之上、浮在物件頂上（至少高過法師的頭），站上去讀條時才看得到進度
const RELIC_BADGE_R = 15;
const RELIC_BADGE_LIFT = 58;
const RELIC_BADGE_GAP = 14;
export function drawRelicsTop() {
    const t = worldTime;
    for (const r of gameState.relics) {
        if (!inView(r)) continue;
        const T = relicLook(r);
        const art = relicArtSize(T);
        const lift = Math.max(RELIC_BADGE_LIFT, art ? art.h - RELIC_ART_BASE + RELIC_BADGE_GAP : 0);
        const bx = r.x, by = r.y - lift - Math.sin(t * 2.5) * 3;
        ctx.globalAlpha = Math.max(0, r.fade);
        ctx.fillStyle = 'rgba(14, 10, 20, 0.85)';
        ctx.beginPath(); ctx.arc(bx, by, RELIC_BADGE_R, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = `rgba(${T.glow}, 0.9)`;
        ctx.stroke();
        const k = r.kind === 'spring' ? r.pool / T.pool : r.progress;
        if (k > 0) {
            ctx.lineWidth = 4;
            ctx.lineCap = 'round';
            ctx.strokeStyle = T.color;
            ctx.beginPath(); ctx.arc(bx, by, RELIC_BADGE_R + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
            ctx.lineCap = 'butt';
        }
        const icon = getIconImage(T.icon);
        if (icon) ctx.drawImage(icon, bx - 10, by - 10, 20, 20);
    }
    ctx.globalAlpha = 1;
}

