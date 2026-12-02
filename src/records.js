// 通關與紀錄：通關時間、排行榜、煙火與上榜恭喜
import { iconHtml } from './icons.js';
import { CONFIG } from './config.js';
import { CLASSES } from './registry.js';
import { gameState, meta } from './state.js';
import { scratchCanvas } from './view.js';
import { formatNumberK } from './util.js';
import { getSparkSprite } from './fx.js';
import { Sfx } from './sfx.js';
import { setLoopLastTime } from './app.js';
import { showGameOver } from './runlog.js';
import { appScreen, showScreen } from './screens.js';
import { getSurvivedWaves } from './hud.js';
import { blessingChipsHtml, openDraft } from './draft.js';
import { CURSES, VICTORY_CRYSTALS, curseCrystalMult } from './rules.js';
import { runClass } from './classes.js';
import { checkAchievements, releaseAchvToasts, saveMeta } from './meta.js';
import { uiElements } from './camera.js';

// ---------- 通關 ----------
// ---------- 通關時間：每個職業各自的最快紀錄：有紀錄可破，打贏的局才有再打一次的理由 ----------
// 計的是遊戲裡實際經過的時間（暫停、選祝福時不算），開戰前的倒數也算：提早開戰就是在搶時間
function formatClock(sec) {
    const s = Math.floor(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function bestClearOf(cls) { return (meta.bestClear || {})[cls] || null; }
// 回傳這一局是不是新紀錄（第一次通關也算）
function recordClear() {
    const cls = runClass(), t = gameState.runTime, prev = bestClearOf(cls);
    gameState.run.clearTime = t;
    if (prev && prev.time <= t) return false;
    meta.bestClear = { ...(meta.bestClear || {}), [cls]: { time: t, curse: gameState.curse || 0 } };
    return true;
}

export function showVictory() {
    const isRecord = recordClear();
    const prevBest = bestClearOf(runClass());
    checkAchievements();
    releaseAchvToasts();
    const lv = gameState.curse || 0;
    const bonus = Math.round(VICTORY_CRYSTALS * curseCrystalMult(lv));
    meta.crystals += bonus;
    meta.wins = (meta.wins || 0) + 1;
    const unlockedBefore = meta.curseUnlocked || 0;
    if (lv >= unlockedBefore && unlockedBefore < CURSES.length) meta.curseUnlocked = lv + 1;
    saveMeta();
    gameState.victoryOpen = true;
    uiElements.victoryReward.innerHTML = `${iconHtml('gold')}+${bonus}`;
    uiElements.victoryTime.innerHTML = `${iconHtml('clock')}${formatClock(gameState.run.clearTime)}` +
        (isRecord ? '<b class="new-record">新紀錄</b>' : `<span class="best-time">最快 ${formatClock(prevBest.time)}</span>`);
    const newCurse = (meta.curseUnlocked || 0) > unlockedBefore;
    uiElements.victoryUnlock.classList.toggle('hidden', !newCurse);
    if (newCurse) uiElements.victoryUnlock.innerHTML = `${iconHtml(CURSES[meta.curseUnlocked - 1].icon)}解鎖詛咒 ${meta.curseUnlocked}`;
    showScreen(uiElements.victoryScreen, true);
    Fireworks.start(uiElements.victoryScreen);
    Sfx.play('victory');
}

export function continueEndless() {
    gameState.victoryOpen = false;
    Fireworks.stop();
    showScreen(uiElements.victoryScreen, false);
    setLoopLastTime(performance.now());
    if (gameState.pendingDraft) openDraft();
}

export function endRunFromVictory() {
    gameState.victoryOpen = false;
    Fireworks.stop();
    showScreen(uiElements.victoryScreen, false);
    gameState.gameOver = true;
    showGameOver('victory');
}

// ---------- 排行榜：綜合榜與各職業榜各留前十名（存在這台裝置的 meta 裡） ----------
// 名次：通關的排前面、照通關時間快到慢；沒通關的照撐過的波數多到少，同波數用時短的在前。
// time 是 runTime：通關後就不再走（無盡模式不算），所以通關的那筆就是通關時間。
const LB_SIZE = 10;
// 撐過這幾波才上榜：開局就放棄的不用跳恭喜
const LB_MIN_WAVE = 3;
// 沒留名字就上榜時的名字：跟著那一局的職業（德魯伊不會叫「無名亡靈」）
function lbDefaultName(cls) { return `無名${CLASSES[cls].name}`; }
// 以前不分職業都叫這個：讀存檔時換成該筆職業的預設名字
const LB_LEGACY_DEFAULT_NAME = '無名亡靈';
export function migrateLbNames(board) {
    return board.map(e => e.name === LB_LEGACY_DEFAULT_NAME && !e.rival && CLASSES[e.cls] ? { ...e, name: lbDefaultName(e.cls) } : e);
}
// 一局從 50 波改成 25 波之前的紀錄（沒有 pace）：波數與時間換算成現在的尺度，才排得進同一張榜（通關後的無盡波數照比例縮）
export function migrateLbPace(board) {
    const P = CONFIG.wave.pace, F = CONFIG.wave.finalWave;
    return board.map(e => e.pace ? e : { ...e, pace: P, time: Math.round(e.time / P), wave: e.wave > F * P ? F + Math.ceil((e.wave - F * P) / P) : Math.ceil(e.wave / P) });
}
export const LB_ALL = 'all';
const LB_RESULT_NAMES = { died: '陣亡', quit: '中途結束' };
// 對手：榜上先排好十個亡靈議會的人，從第 4 波排到 11 分鐘通關。只有自己的紀錄的話，
// 新玩家打開是空的、沒有東西可追；有一排名字擋在前面，每一局都在「爬」，戰鬥中越過誰也喊得出來。
// 只寫在程式裡、不進存檔；玩家的紀錄多了，他們自然被擠出榜外
const LB_RIVAL_SEC_PER_WAVE = 36;
const LB_RIVALS = [
    ['永夜之主 薩洛斯', 'necro', 0, 660, '亡靈王倒下的那晚，我只用了十一分鐘'],
    ['鐵壁 瓦倫', 'warrior', 0, 750, '陣型不散，就沒有過不去的夜'],
    ['月影 希兒', 'elf', 0, 870, '停下腳步的弓手，活不過第五波'],
    ['血伯爵 卡蘭', 'vampire', 22, 0, '再一口血，我就能看見第二十五波'],
    ['古橡 艾薇', 'druid', 19, 0, '我的林地撐過了十九個黎明'],
    ['無聲 夜鴉', 'rogue', 15, 0, '沒有人看見我倒下'],
    ['石拳 玄空', 'monk', 12, 0, '拳到之處，皆是禪'],
    ['老兵 葛雷', 'warrior', 9, 0, '九波，夠我吹一輩子了'],
    ['見習 米拉', 'necro', 6, 0, '骷髏好可愛，可是怪好多……'],
    ['迷途 小骨', 'necro', 4, 0, '我只是想回家'],
].map(([name, cls, wave, time, motto], i) => ({
    id: `rival${i}`, rival: true, name, cls, motto, curse: 0,
    won: wave === 0, wave: wave || CONFIG.wave.finalWave, time: time || wave * LB_RIVAL_SEC_PER_WAVE,
}));

function lbCompare(a, b) {
    if (a.won !== b.won) return a.won ? -1 : 1;
    if (a.won) return a.time - b.time;
    return b.wave - a.wave || a.time - b.time;
}
function lbEntries(tab) {
    return [...meta.leaderboard, ...LB_RIVALS].filter(e => tab === LB_ALL || e.cls === tab);
}
function lbBoard(tab) {
    return lbEntries(tab).sort(lbCompare).slice(0, LB_SIZE);
}
function lbRank(e, tab) { return lbBoard(tab).indexOf(e) + 1; }
// 還沒存進榜的成績（打到一半的這一局）會排第幾：比它好的有幾筆
function lbPlace(run, tab) { return lbEntries(tab).filter(e => e !== run && lbCompare(e, run) < 0).length + 1; }
// 自己最好的那筆（不分職業）：拿來判斷哪些對手是「這一局才第一次超越」
function lbOwnBest() { return [...meta.leaderboard].sort(lbCompare)[0] || null; }
function lbBeaten(r, best) { return !!best && lbCompare(best, r) < 0; }
// 打到一半的這一局，當成一筆成績
export function lbRunNow() {
    return { cls: runClass(), won: !!gameState.endless, wave: getSurvivedWaves(), time: gameState.runTime };
}
// 掉出所有榜的就刪掉，存檔不會一直長大
function lbPrune() {
    const keep = new Set(lbBoard(LB_ALL));
    for (const id of Object.keys(CLASSES)) lbBoard(id).forEach(e => keep.add(e));
    meta.leaderboard = meta.leaderboard.filter(e => keep.has(e));
}
// 排行榜功能出來之前的玩家：每個職業的最快通關紀錄先放上榜（只知道時間與詛咒）
export function seedLeaderboard(bestClear) {
    return Object.entries(bestClear || {}).map(([cls, r], i) => ({ id: i + 1, name: lbDefaultName(cls), cls, won: true, time: r.time, curse: r.curse || 0 }));
}
// 這一局上榜就回傳那一筆（passed：這一局第一次超越的對手），沒上榜回 null
export function lbSubmit(reason) {
    if (appScreen !== 'playing' || getSurvivedWaves() < LB_MIN_WAVE) return null;
    const best = lbOwnBest();
    const k = reason === 'died' ? gameState.killedBy : null;
    const e = {
        id: Date.now(), name: meta.lbName || lbDefaultName(runClass()), cls: runClass(), date: Date.now(),
        won: !!gameState.endless, time: gameState.runTime, wave: getSurvivedWaves(), curse: gameState.curse || 0, pace: CONFIG.wave.pace,
        result: reason, killer: k ? `${k.isElite ? '精英' : ''}${k.config.name}` : '',
        kills: Object.values(gameState.totalKills).reduce((a, b) => a + b, 0),
        summons: Object.values(gameState.totalSummons).reduce((a, b) => a + b, 0),
        bosses: gameState.totalKills.Boss || 0,
        blessings: { ...gameState.blessings },
    };
    meta.leaderboard.push(e);
    lbPrune();
    if (!meta.leaderboard.includes(e)) return null;
    return { entry: e, passed: LB_RIVALS.filter(r => lbCompare(e, r) < 0 && !lbBeaten(r, best)) };
}

// 結算畫面的下一個目標：榜上排在這一局前面的那一筆，還差多少
export function lbNextTargetHtml(run) {
    const board = lbBoard(LB_ALL), place = lbPlace(run, LB_ALL);
    if (place === 1) return `${iconHtml('podium')}綜合榜第一`;
    const t = board[Math.min(place, board.length + 1) - 2];
    if (!t) return '';
    const who = escapeHtml(t.name);
    if (t.won && !run.won) return `${iconHtml('podium')}通關就能超越 ${who}`;
    if (t.won) return `${iconHtml('podium')}再快 ${formatClock(run.time - t.time + 1)} 超越 ${who}`;
    return `${iconHtml('podium')}再撐 ${t.wave - run.wave + 1} 波超越 ${who}`;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function lbClassImg(cls) { return CLASSES[cls] ? `<img src="${CLASSES[cls].portrait}" alt="">` : ''; }
// 名次的小標籤：綜合 #3、[頭像]戰士 #1（沒進那張榜的不列）
function lbRanksHtml(e) {
    const all = lbRank(e, LB_ALL), mine = lbRank(e, e.cls);
    return (all ? `<span>${iconHtml('podium')}綜合<b>#${all}</b></span>` : '') +
        (mine && CLASSES[e.cls] ? `<span>${lbClassImg(e.cls)}${CLASSES[e.cls].name}<b>#${mine}</b></span>` : '');
}
// 成績一行：通關的寫通關時間，沒通關的寫撐到第幾波＋用了多久
function lbResultHtml(e) {
    if (e.won) return `<div class="lb-result">${iconHtml('crown')}通關 ${formatClock(e.time)}${e.wave > CONFIG.wave.finalWave ? `<small>無盡模式撐到第 ${e.wave} 波</small>` : ''}</div>`;
    const how = e.killer ? `被${e.killer}擊倒` : LB_RESULT_NAMES[e.result] || '';
    return `<div class="lb-result">${iconHtml('skull')}第 ${e.wave} 波 · ${formatClock(e.time)}${how ? `<small>${how}</small>` : ''}</div>`;
}

let lbTab = LB_ALL;
export function setLbTab(value) { lbTab = value; }
export let lbMineId = null;
export function setLbMineId(value) { lbMineId = value; }
export function openLeaderboard(tab = lbTab) {
    lbTab = tab;
    renderLeaderboard();
    showScreen(uiElements.lbScreen, true);
}
export function closeLeaderboard() {
    lbMineId = null;
    showScreen(uiElements.lbScreen, false);
}
export function renderLeaderboard() {
    const tabs = [LB_ALL, ...Object.keys(CLASSES)];
    if (!tabs.includes(lbTab)) lbTab = LB_ALL;
    // 總共通關幾次（不分職業，榜上只留得下前幾名，數不出來）
    const wins = meta.wins || 0;
    uiElements.lbWins.innerHTML = wins > 0 ? `${iconHtml('crown')}通關 ${wins}` : '';
    uiElements.lbTabs.innerHTML = tabs.map(id => {
        const pic = id === LB_ALL ? iconHtml('podium') : lbClassImg(id);
        return `<button class="achv-tab achv-subtab${id === lbTab ? ' on' : ''}" data-lb-tab="${id}">${pic}<div>${id === LB_ALL ? '綜合' : CLASSES[id].name}</div></button>`;
    }).join('');
    const board = lbBoard(lbTab);
    uiElements.lbList.innerHTML = board.length === 0 ? `<span class="empty-note">撐過第 ${LB_MIN_WAVE} 波就能上榜</span>` : board.map((e, i) => {
        const sub = (e.won ? `<span>${iconHtml('crown')}通關</span>` : `<span>${iconHtml('skull')}第 ${e.wave} 波</span>`) +
            (e.curse > 0 ? `<span>${iconHtml('curse')}詛咒 ${e.curse}</span>` : '') +
            (e.rival ? '<span class="lb-tag">對手</span>' : '');
        return `<button class="lb-row${e.id === lbMineId ? ' mine' : ''}${e.rival ? ' rival' : ''}" data-lb="${e.id}"><span class="lb-no">${i + 1}</span>${lbClassImg(e.cls)}` +
            `<span class="lb-who"><div class="lb-name">${escapeHtml(e.name)}</div><div class="lb-sub">${sub}</div></span>` +
            `<span class="lb-time${e.won ? ' won' : ''}">${iconHtml('clock')}${formatClock(e.time)}</span></button>`;
    }).join('');
    const mineRow = uiElements.lbList.querySelector('.mine');
    if (mineRow) mineRow.scrollIntoView({ block: 'nearest' });
}
export function openLbDetail(id) {
    const e = lbEntries(LB_ALL).find(x => String(x.id) === String(id));
    if (!e) return;
    const C = CLASSES[e.cls];
    const stat = (v, label) => v == null ? '' : `<div class="result-stat"><b>${v}</b><span>${label}</span></div>`;
    uiElements.lbDetailBody.innerHTML =
        `<div class="lb-detail-head">${lbClassImg(e.cls)}<div><div class="lb-name">${escapeHtml(e.name)}</div>` +
        `<div class="lb-sub">${C ? (C.title === C.name ? C.name : `${C.name} · ${C.title}`) : ''}${e.date ? `<span>${new Date(e.date).toLocaleDateString('zh-TW')}</span>` : ''}</div></div></div>` +
        `<div class="lb-ranks">${lbRanksHtml(e)}${e.curse > 0 ? `<span>${iconHtml('curse')}詛咒<b>${e.curse}</b></span>` : ''}</div>` +
        lbResultHtml(e) +
        (e.rival ? `<p class="lb-motto">「${e.motto}」</p><div class="lb-sub lb-beaten">${lbBeaten(e, lbOwnBest()) ? `${iconHtml('podium')}已經超越` : e.won ? `${formatClock(e.time)} 內通關就能超越` : `撐過第 ${e.wave + 1} 波就能超越`}</div>` : '') +
        (e.kills == null ? '' : `<div class="result-stats">${stat(formatNumberK(e.kills), '擊殺')}${stat(formatNumberK(e.summons), '召喚')}${stat(e.bosses, '首領')}</div>`) +
        (e.blessings ? `<div class="bless-list">${blessingChipsHtml(e.blessings)}</div>` : '');
    showScreen(uiElements.lbDetail, true);
}

// ---------- 煙火（上榜、通關時疊在恭喜框上面放，點擊穿透）----------
// 火箭拖著火花從底部升空 → 最高點閃一下爆開 → 火花受重力下墜、有空氣阻力、拖著漸淡的尾巴，部分會閃爍劈啪。
// 花型輪流：牡丹（滿天球狀）、圓環、柳樹（金色長尾垂下）、棕櫚（幾道粗彗星）。用 lighter 疊加，交疊處更亮。
// 自己一個畫布、自己的 requestAnimationFrame：恭喜框蓋著時遊戲本身已經停了
const FW_GRAVITY = 140;          // 世界單位就是 CSS 像素
const FW_ROCKET_GRAVITY = 800;   // 火箭用比較重的重力（初速跟著變快）：照火花的重力算，手機直式畫面要飛三秒才炸
const FW_DRAG = 0.985;           // 每 1/60 秒剩下的速度比例
const FW_TRAIL = 6;              // 每顆火花記幾個舊位置畫尾巴
const FW_PALETTE = ['#FF5252', '#FFD740', '#69F0AE', '#40C4FF', '#E040FB', '#FFAB40', '#FFFFFF'];
const FW_GOLD = '#FFD180';
// 放多久照成績：lbCheer 給的顆數（4～9）× 每顆幾秒；新榜首放最久
const FW_SECONDS_PER_BURST = 0.7, FW_MIN_SECONDS = 3, FW_DEFAULT_BURSTS = 7;
const FW_FINALE = 3;             // 結尾一起放幾發
const Fireworks = (() => {
    let cv = null, g = null, raf = 0, last = 0, endAt = 0, nextAt = 0, kindIdx = 0, finaleDone = false;
    let rockets = [], sparks = [], flashes = [];
    const KINDS = ['peony', 'ring', 'willow', 'palm'];
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    function size() {
        const dpr = Math.min(2, window.devicePixelRatio || 1), host = cv.parentElement;
        cv.width = host.clientWidth * dpr; cv.height = host.clientHeight * dpr;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function W() { return cv.width / Math.min(2, window.devicePixelRatio || 1); }
    function H() { return cv.height / Math.min(2, window.devicePixelRatio || 1); }
    function launch() {
        const w = W(), h = H();
        // 爆點偏上半部：中間是恭喜框的字，煙火在字的上方和兩側炸開
        const x = w * (0.12 + Math.random() * 0.76), peak = h * (0.08 + Math.random() * 0.22);
        // 算出剛好在 peak 速度歸零的初速（重力加速、不算阻力，所以會稍微矮一點，看起來更自然）
        const vy = -Math.sqrt(2 * FW_ROCKET_GRAVITY * (h - peak)) * 1.02;
        rockets.push({ x, y: h + 10, vx: (w / 2 - x) * 0.08 + (Math.random() - 0.5) * 30, vy, color: pick(FW_PALETTE), kind: KINDS[kindIdx++ % KINDS.length], trail: [] });
        Sfx.play('fwLaunch');
    }
    function spark(x, y, vx, vy, color, life, sz, extra) {
        sparks.push({ x, y, vx, vy, color, life, max: life, sz, trail: [], ...extra });
    }
    function burst(r) {
        const n = meta.powerSaver ? 0.5 : 1;
        flashes.push({ x: r.x, y: r.y, life: 0.25, color: r.color });
        if (r.kind === 'peony') {
            const c2 = Math.random() < 0.5 ? r.color : pick(FW_PALETTE);
            for (let i = 0; i < 90 * n; i++) {
                // 球面上平均取點再投影：中心不會比邊緣擠
                const a = Math.random() * Math.PI * 2, z = Math.random() * 2 - 1, sp = 150 * Math.sqrt(1 - z * z) + Math.random() * 15;
                spark(r.x, r.y, Math.cos(a) * sp, Math.sin(a) * sp, i % 3 ? r.color : c2, 1.4 + Math.random() * 0.5, 2.2, { twinkle: Math.random() < 0.3 });
            }
        } else if (r.kind === 'ring') {
            const tilt = 0.4 + Math.random() * 0.5, rot = Math.random() * Math.PI;
            for (let i = 0; i < 60 * n; i++) {
                const a = i / (60 * n) * Math.PI * 2, cx = Math.cos(a) * 160, cy = Math.sin(a) * 160 * tilt;
                spark(r.x, r.y, cx * Math.cos(rot) - cy * Math.sin(rot), cx * Math.sin(rot) + cy * Math.cos(rot), r.color, 1.3, 2.4);
            }
            for (let i = 0; i < 20 * n; i++) { const a = Math.random() * Math.PI * 2, sp = Math.random() * 50; spark(r.x, r.y, Math.cos(a) * sp, Math.sin(a) * sp, '#FFFFFF', 0.9, 1.8, { twinkle: true }); }
        } else if (r.kind === 'willow') {
            for (let i = 0; i < 70 * n; i++) {
                const a = Math.random() * Math.PI * 2, sp = 70 + Math.random() * 60;
                spark(r.x, r.y, Math.cos(a) * sp, Math.sin(a) * sp - 20, FW_GOLD, 2.6 + Math.random() * 0.6, 1.8, { heavy: true, twinkle: Math.random() < 0.5 });
            }
        } else {
            for (let i = 0; i < 9; i++) {
                const a = -Math.PI / 2 + (i / 9 - 0.5) * Math.PI * 1.9 + (Math.random() - 0.5) * 0.2, sp = 170 + Math.random() * 30;
                spark(r.x, r.y, Math.cos(a) * sp, Math.sin(a) * sp, r.color, 1.8, 4, { comet: true });
            }
        }
        Sfx.play('fwBurst');
        if (r.kind !== 'palm') Sfx.play('fwCrackle');
    }
    function step(dt) {
        const drag = Math.pow(FW_DRAG, dt * 60);
        for (const r of rockets) {
            r.trail.push({ x: r.x, y: r.y }); if (r.trail.length > 10) r.trail.shift();
            r.vy += FW_ROCKET_GRAVITY * dt; r.x += r.vx * dt; r.y += r.vy * dt;
            // 拖尾的火花往下掉
            if (Math.random() < 0.7) spark(r.x, r.y, (Math.random() - 0.5) * 30, 20 + Math.random() * 30, FW_GOLD, 0.4, 1.4);
            if (r.vy >= -25) { r.dead = true; burst(r); }
        }
        rockets = rockets.filter(r => !r.dead);
        for (const s of sparks) {
            s.trail.push({ x: s.x, y: s.y }); if (s.trail.length > (s.heavy || s.comet ? FW_TRAIL * 2 : FW_TRAIL)) s.trail.shift();
            s.vx *= drag; s.vy *= drag;
            s.vy += FW_GRAVITY * (s.heavy ? 0.6 : 0.45) * dt;
            s.x += s.vx * dt; s.y += s.vy * dt;
            s.life -= dt;
            // 棕櫚的粗彗星一路撒下小火星
            if (s.comet && Math.random() < 0.5) spark(s.x, s.y, (Math.random() - 0.5) * 20, 10, FW_GOLD, 0.6, 1.3);
        }
        sparks = sparks.filter(s => s.life > 0);
        for (const f of flashes) f.life -= dt;
        flashes = flashes.filter(f => f.life > 0);
    }
    function draw() {
        const w = W(), h = H();
        g.clearRect(0, 0, w, h);
        g.globalCompositeOperation = 'lighter';
        g.lineCap = 'round';
        for (const f of flashes) {
            const k = f.life / 0.25, R = 90 * (1.3 - k * 0.3);
            const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
            gr.addColorStop(0, `rgba(255, 255, 255, ${0.8 * k})`);
            gr.addColorStop(1, 'rgba(255, 255, 255, 0)');
            g.fillStyle = gr; g.fillRect(f.x - R, f.y - R, R * 2, R * 2);
        }
        for (const r of rockets) {
            g.strokeStyle = FW_GOLD; g.lineWidth = 2.5; g.globalAlpha = 0.8;
            g.beginPath(); r.trail.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.lineTo(r.x, r.y); g.stroke();
            g.globalAlpha = 1; g.fillStyle = '#FFFFFF';
            g.beginPath(); g.arc(r.x, r.y, 2.5, 0, Math.PI * 2); g.fill();
        }
        for (const s of sparks) {
            let a = Math.min(1, s.life / s.max * 1.6);
            // 閃爍：快熄滅時一亮一暗
            if (s.twinkle && s.life < s.max * 0.6) a *= Math.random() < 0.5 ? 0.15 : 1;
            if (a <= 0.02) continue;
            g.globalAlpha = a * 0.55;
            g.strokeStyle = s.color; g.lineWidth = s.sz;
            if (s.trail.length) { g.beginPath(); g.moveTo(s.trail[0].x, s.trail[0].y); for (const p of s.trail) g.lineTo(p.x, p.y); g.lineTo(s.x, s.y); g.stroke(); }
            g.globalAlpha = a;
            g.drawImage(getSparkSprite(s.color), s.x - s.sz * 2, s.y - s.sz * 2, s.sz * 4, s.sz * 4);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
    }
    function frame(now) {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (now < endAt && now >= nextAt) { launch(); if (Math.random() < 0.35) launch(); nextAt = now + 380 + Math.random() * 420; }
        if (!finaleDone && now >= endAt) { finaleDone = true; for (let i = 0; i < FW_FINALE; i++) launch(); }
        step(dt); draw();
        if (now < endAt || rockets.length || sparks.length) raf = requestAnimationFrame(frame);
        else stop();
    }
    function start(host, bursts = FW_DEFAULT_BURSTS) {
        stop();
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        cv = scratchCanvas();
        cv.className = 'fireworks';
        host.insertBefore(cv, host.firstChild);
        g = cv.getContext('2d');
        size();
        rockets = []; sparks = []; flashes = []; finaleDone = false;
        last = performance.now(); endAt = last + Math.max(FW_MIN_SECONDS, bursts * FW_SECONDS_PER_BURST) * 1000; nextAt = last;
        raf = requestAnimationFrame(frame);
    }
    function stop() {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        if (cv) cv.remove();
        cv = null;
    }
    return { start, stop };
})();

// 結算時上榜：恭喜＋留名字。不填直接關掉就用預設名字（上次填過的名字、沒填過就是「無名亡靈」）
export let lbPending = null;
// 這一局第一次超越的對手最多列這幾個（一口氣跳很多名時只列最前面的）
const LB_PASSED_SHOWN = 2;
// 祝賀詞：挑這一局最了不起的那件事講。回傳 [標題, 一句話, 煙火幾顆]
function lbCheer(e, passed) {
    const all = lbRank(e, LB_ALL), mine = lbRank(e, e.cls), C = CLASSES[e.cls];
    if (all === 1) return ['新的榜首！', '整座墓園都在為你歡呼', 9];
    if (e.won && mine === 1) return ['恭喜通關！', `${C ? C.name : ''}榜第一，傳奇就此寫下`, 8];
    if (e.won) return ['恭喜通關！', '亡靈大軍凱旋歸來', 7];
    if (mine === 1) return ['恭喜上榜！', `${C ? C.name : ''}榜第一名！`, 7];
    if (passed.length >= 2) return ['恭喜上榜！', `一口氣超越 ${passed.length} 位對手`, 6];
    if (passed.length === 1) return ['恭喜上榜！', `超越了 ${passed[0].name}`, 5];
    if (all && all <= 3) return ['恭喜上榜！', `綜合榜第 ${all} 名，離榜首只差一步`, 6];
    return ['恭喜上榜！', '你的名字被記住了，下一局再往上爬', 4];
}

export function openLbCongrats({ entry: e, passed }) {
    lbPending = e;
    const [title, cheer, bursts] = lbCheer(e, passed);
    uiElements.lbCongratsTitle.textContent = title;
    uiElements.lbCongratsCheer.textContent = cheer;
    uiElements.lbCongratsRanks.innerHTML = lbRanksHtml(e);
    const top = passed.sort(lbCompare).slice(0, LB_PASSED_SHOWN);
    uiElements.lbCongratsResult.innerHTML = lbResultHtml(e) +
        (top.length ? `<div class="lb-passed">${top.map(r => `<span>${lbClassImg(r.cls)}超越 ${r.name}</span>`).join('')}${passed.length > top.length ? `<span>等 ${passed.length} 人</span>` : ''}</div>` : '');
    uiElements.lbNameInput.value = meta.lbName || '';
    uiElements.lbNameInput.placeholder = lbDefaultName(e.cls);
    showScreen(uiElements.lbCongrats, true);
    Fireworks.start(uiElements.lbCongrats, bursts);
    Sfx.play('lbCheer');
    // 手機上自動點進輸入框會直接彈出鍵盤蓋住名次，只在有實體鍵盤的裝置上這樣做
    if (!matchMedia('(pointer: coarse)').matches) uiElements.lbNameInput.focus();
}
export function closeLbCongrats() {
    const e = lbPending;
    if (!e) return;
    lbPending = null;
    const typed = uiElements.lbNameInput.value.trim();
    if (typed) meta.lbName = typed;
    e.name = typed || lbDefaultName(e.cls);
    saveMeta();
    uiElements.lbNameInput.blur();
    Fireworks.stop();
    showScreen(uiElements.lbCongrats, false);
    // 接著打開排行榜看自己排在哪：進了綜合榜就看綜合，不然看職業榜
    setLbMineId(e.id);
    openLeaderboard(lbRank(e, LB_ALL) ? LB_ALL : e.cls);
}

