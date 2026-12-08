// 這一局的規則：詛咒（通關後的自選難度）疊出來的乘數、波次事件、每波的靈魂加成
import { CONFIG, designWave } from './config.js';
import { gameState } from './state.js';
import { RUN_MOD_KEYS } from './blessings.js';

export const CURSES = [
    { icon: 'curseBrutal', name: '兇暴', desc: '怪物血量 +25%', hpMult: 1.25 },
    { icon: 'curseBats', name: '蝠潮', desc: '蝙蝠群提早出現、數量加倍', batsEarly: true },
    { icon: 'curseSwift', name: '疾行', desc: '怪物移速 +15%', speedMult: 1.15 },
    { icon: 'curseBarren', name: '貧瘠', desc: '經驗 -20%', soulMult: 0.8 },
    { icon: 'curseElite', name: '精英橫行', desc: '精英怪機率 ×2', eliteMult: 2 },
    { icon: 'curseTyrant', name: '暴君', desc: '首領戰的平台塌得快 25%', collapseMult: 0.75 },
    { icon: 'curseFrail', name: '脆弱', desc: '主角血量 -30%', mageHpMult: 0.7 },
    { icon: 'curseBloodDebt', name: '血債', desc: '怪物攻擊 +30%', atkMult: 1.3 },
];
const CURSE_CRYSTAL_STEP = 0.3;
export const BATS_EARLY_WAVE = 2;
export const VICTORY_CRYSTALS = 100;
// 整局的乘數：詛咒疊出來的（鍵見 RUN_MOD_KEYS）。
// 生怪、算靈魂每次都要查，所以快取在 gameState.runModsCache；詛咒變動時呼叫 invalidateRunMods()
export function runMods() {
    return gameState.runModsCache || (gameState.runModsCache = computeRunMods());
}
export function invalidateRunMods() { gameState.runModsCache = null; }
function computeRunMods() {
    const m = { batsEarly: false };
    for (const k of RUN_MOD_KEYS) m[k] = 1;
    const apply = (src) => { for (const k of RUN_MOD_KEYS) if (src[k]) m[k] *= src[k]; };
    const lv = gameState.curse || 0;
    for (let i = 0; i < lv && i < CURSES.length; i++) {
        apply(CURSES[i]);
        if (CURSES[i].batsEarly) m.batsEarly = true;
    }
    return m;
}
export function curseCrystalMult(lv = gameState.curse || 0) {
    return 1 + CURSE_CRYSTAL_STEP * lv;
}

export function getWaveEvent() {
    return gameState.waveEvent ? CONFIG.waveEvents.list[gameState.waveEvent] : null;
}

// 怪越來越密，靈魂跟著多一點：每一設計波（見 CONFIG.wave.pace）+WAVE_SOUL_STEP，封頂 WAVE_SOUL_MAX。
// 幅度照「清怪越快拿越多」量出來的收入曲線抓：整局平均約 +20～28%，前幾波幾乎是 0、第 10 波起滿
const WAVE_SOUL_STEP = 0.015, WAVE_SOUL_MAX = 0.3;
export function waveSoulBonus() {
    return Math.min(WAVE_SOUL_MAX, designWave(gameState.currentWave) * WAVE_SOUL_STEP);
}

export function isFinalWave(wave) {
    return wave === CONFIG.wave.finalWave;
}
