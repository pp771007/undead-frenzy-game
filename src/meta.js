// 跨局成長：永久強化、職業專精、成就（存在 meta 裡）
import { SaveStore } from './storage.js';
import { iconHtml } from './icons.js';
import { ACHV_ICON_SVGS, legendAchvIcon } from './achievement-icons.js';
import { CONFIG, designWave } from './config.js';
import { CLASSES, META_GLOBAL } from './registry.js';
import { gameState, meta } from './state.js';
import { Sfx } from './sfx.js';
import { appScreen } from './screens.js';
import { getSurvivedWaves } from './hud.js';
import { classCanSummon } from './draft.js';
import { migrateLbNames, migrateLbPace, seedLeaderboard } from './records.js';
import { monsterLook } from './monsters.js';
import { RELIC_TYPES } from './relics.js';
import { CURSES, runMods } from './rules.js';
import { DEFAULT_CLASS, UNIT_TYPES, classDef, images, runClass, selectedClass } from './classes.js';
import { BLESSINGS, bl, blessVal, pct, rareId, unitOfSchool, unitStacks } from './blessings.js';
import { uiElements } from './camera.js';
import { SPRITE_RES, getSprite } from './sprites.js';

// ---------- 永久強化（跨局保留）：每局結束依撐過的波數與擊敗的首領拿靈魂結晶 ----------
export const META_KEY = 'undeadFrenzy_meta';
// 局外管的是「前期快一點、後期多一點容錯」（docs/core-design.md），不是把整局的傷害乘上去：
//   主角攻擊：主角自己的普攻每級多幾點（各職業的 hero.mightPer，約普攻的一成）。前期靠普攻清怪所以快很多，後期主力是祝福搭配，這幾點就不明顯
//   主角血量、復活：後期被打到時多撐幾下
//   其餘是一次買斷、改變怎麼選卡的（多一張祝福、開局祝福、重抽、放逐、首領獎勵多一張）
// 都用加的（metaVal 讀）：乘上去的話點滿是好幾倍，怪物只能照點滿的人調，沒點的人前幾波就打不動
// 職業分頁還有「解鎖傳說」，讓卡池越玩越大。
// 價格：第 n 級是 costBase × n（nextLevelCost、costUpTo），第一級一局就買得起；撐得越遠一局賺越多，越後面的級越貴才不會一下就點滿
// total(m, lv)：買了 lv 級時合計的效果，強化畫面寫「目前 …」
export const META_UPGRADES = {
    might: { icon: 'might', name: '主角攻擊', group: 'power', max: 10, per: 1, costBase: 40, desc: () => `主角自己的攻擊 +${mightPer()}`, total: (m, lv) => `+${+(mightPer() * lv).toFixed(1)}` },
    mageHp: { icon: 'heart', name: '主角血量', group: 'power', max: 8, per: 0.2, costBase: 30, desc: m => `主角血量 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    // 移速跟其他倖存者遊戲一樣給得很少（寶可夢倖存者全滿 +12%、吸血鬼倖存者 +10%）：閃招是這個遊戲的核心，
    // 給多了首領的預警圈、蝙蝠都追不上，閃避就沒有意思。首領前搖照「最慢的主角、沒有加成」算，這裡加的只是餘裕
    moveSpeed: { icon: 'swift', name: '移動速度', group: 'power', max: 5, per: 0.02, costBase: 35, desc: m => `主角移速 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    // 經驗不會自動收回，拾取範圍直接決定一局撿得到多少（同吸血鬼倖存者的「磁鐵」）
    pickupRange: { icon: 'magnet', name: '拾取範圍', group: 'power', max: 5, per: 0.12, costBase: 25, desc: m => `拾取範圍 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    revive: { icon: 'revive', name: '倒下復活', group: 'tools', max: 1, per: 1, costBase: 500, desc: () => '每局倒下一次時復活，血量回一半' },
    freeReroll: { icon: 'reroll', name: '重抽次數', group: 'tools', max: 3, per: 1, costBase: 80, desc: m => `每局重抽次數 +${m.per}`, total: (m, lv) => `+${lv}` },
    // 改變「怎麼選」的解鎖，不只是加數字：放逐讓一局更容易成型、多一張讓每次都有得挑。
    // 放逐在局外選好（強化畫面的職業分頁），戰鬥中的三選一就不用再多一顆按鈕、多想一件事
    banish: { icon: 'banish', name: '放逐格', group: 'tools', max: 3, per: 1, costBase: 60, desc: m => `多放逐 ${m.per} 張祝福，每局都不出現（到職業分頁選）`, total: (m, lv) => `${lv} 張` },
    // 多一張卡、開局祝福：150、250 時只買這一項就多撐 3 波多（每 100 結晶 2.2、1.3，中位數 0.4），買的順序也排在最前面
    extraChoice: { icon: 'extraChoice', name: '多一張卡', group: 'tools', max: 1, per: 1, costBase: 500, desc: () => '祝福多一張可選' },
    bossChoice: { icon: 'bossChoice', name: '首領獎勵多一張', group: 'tools', max: 1, per: 1, costBase: 500, desc: () => '打贏首領時，傳說多一張可選' },
    headStart: { icon: 'draft', name: '開局祝福', group: 'tools', max: 1, per: 1, costBase: 400, desc: () => '開局先選一次祝福' },
};
// 強化表換過兩次，舊存檔買過、新表沒有的都照當時的價錢退還結晶：
// v2 數值類改成百分比、加了傷害與復活（整張表重買）；v3「軍團體魄」移到各職業的專精（只退那一項）；
// v4、v5 拿掉職業專精裡加召喚上限的那幾項（數量只看召喚卡），v6 拿掉亡靈法師的開局骷髏與通用的開局經驗，
// v7 拿掉亡靈法師的大軍狂暴時間，v8 刺客的處決門檻換成劇毒的毒層上限，v9 拿掉大招冷卻，
// v11 刺客的暗殺、影、煙霧換成刀舞、袖箭、鎖鐮（見 REMOVED_*_UPGRADES），
// v12 全軍傷害倍率換成主角攻擊加點數、主角血量從乘的改成加的（效果都變小，買過的退還重買）
const META_TABLE_VERSION = 12;
const META_V1_COST_BASE = { startSouls: 30, mageHp: 30, novaMastery: 40, boneMarrow: 50, soulAffinity: 50, freeReroll: 80, banish: 60, extraChoice: 250, headStart: 150 };
const META_V2_BONE_MARROW_COST = 35;
// 拿掉的職業專精：從哪一版起沒有、當時的 costBase
const REMOVED_CLASS_UPGRADES = [
    { since: 4, cls: 'warrior', id: 'troopCap', costBase: 40 },
    { since: 5, cls: 'druid', id: 'groveSize', costBase: 60 },
    // 開局就送骷髏：第一種兵改成自己挑之後，挑骷髏時送的被上限吃掉、挑別的又多一批沒選的兵
    { since: 6, cls: 'necro', id: 'vanguard', costBase: 40 },
    // 大軍狂暴時間：加長的是新星讓大軍狂暴的「狂潮」卡，新星併進不靠召喚的死靈術之後那張卡拿掉了
    { since: 7, cls: 'necro', id: 'frenzyTime', costBase: 30 },
    // 處決門檻：刺客的局外強化一派一項，伏擊傷害已經是暗殺的，劇毒一項都沒有（點局外劇毒只吃得到通用的，曲線最平）
    { since: 8, cls: 'rogue', id: 'executeUp', costBase: 35 },
    // 刺客的暗殺、影、煙霧三派整派換掉（刀舞、袖箭、鎖鐮），那三派的局外強化與傳說解鎖跟著退；沒有影子之後也沒有召喚物
    { since: 11, cls: 'rogue', id: 'summonHp', costBase: 25 },
    { since: 11, cls: 'rogue', id: 'longHide', costBase: 30 },
    { since: 11, cls: 'rogue', id: 'ambushPower', costBase: 30 },
    { since: 11, cls: 'rogue', id: 'unlockDeathMark', costBase: 200 },
    { since: 11, cls: 'rogue', id: 'unlockNightParade', costBase: 150 },
    { since: 11, cls: 'rogue', id: 'unlockChainSmoke', costBase: 150 },
];
// 拿掉的通用強化（v2 以後的表）
const REMOVED_GLOBAL_UPGRADES = [
    // 開局經驗：第一顆經驗球一撿就連升好幾級、連跳好幾次三選一；開局想先拿一張祝福的是「開局祝福」
    { since: 6, id: 'startSouls', costBase: 25 },
    // 大招冷卻：大招都併進各職業的一個流派（那一派的招式卡），只對走那一派的人有用，等於替一派加錢
    { since: 9, id: 'ultMastery', costBase: 40 },
    // 經驗加成：多經驗＝一局多拿好幾張卡，等於加張數（balance.md 第三節）。點滿多約 10 張，亂選四派都湊到一半就過關，
    // 拿掉後點滿亂選：精靈 10/12→3/12、武僧 5→1、刺客 2→0、亡靈法師 2→0
    { since: 10, id: 'soulAffinity', costBase: 40 },
    // 同一個 id 換了效果：退還之後等級歸零，想要再照新的買
    { since: 12, id: 'might', costBase: 40 },
    { since: 12, id: 'mageHp', costBase: 30 },
];
// 價格公式只寫在這兩支（強化畫面、舊存檔退款、自動遊玩的買法都用）：第 n 級是 costBase × n
export function nextLevelCost(costBase, lv) { return costBase * (lv + 1); }
export function costUpTo(costBase, lv) { return costBase * lv * (lv + 1) / 2; }
function migrateMetaTable(m) {
    let v = m.metaTable || 1, crystals = m.crystals || 0, upgrades = { ...(m.upgrades || {}) };
    const classUpgrades = { ...(m.classUpgrades || {}) };
    for (const r of REMOVED_CLASS_UPGRADES) {
        const lv = v < r.since && classUpgrades[r.cls] ? classUpgrades[r.cls][r.id] || 0 : 0;
        if (!lv) continue;
        crystals += costUpTo(r.costBase, lv);
        classUpgrades[r.cls] = { ...classUpgrades[r.cls] };
        delete classUpgrades[r.cls][r.id];
    }
    if (v < 2) {
        for (const [id, lv] of Object.entries(upgrades)) crystals += costUpTo(META_V1_COST_BASE[id] || 0, lv);
        upgrades = {};
        v = 2;
    }
    if (v < 3) {
        const lv = upgrades.boneMarrow || 0;
        crystals += costUpTo(META_V2_BONE_MARROW_COST, lv);
        delete upgrades.boneMarrow;
    }
    for (const r of REMOVED_GLOBAL_UPGRADES) {
        const lv = v < r.since ? upgrades[r.id] || 0 : 0;
        if (!lv) continue;
        crystals += costUpTo(r.costBase, lv);
        delete upgrades[r.id];
    }
    return { ...m, crystals, upgrades, classUpgrades, metaTable: META_TABLE_VERSION };
}
// 怪物的基本強度（見 META_UPGRADES 的說明）。量過的曲線（機器人、沒強化）：前 30 波幾乎沒有壓力、首領波不比旁邊的波難，
// 難度全擠在 35 波以後（波數成長 expGrowth 是指數），所以前半局很空、後面一口氣斷崖。
// 改成從前幾波就慢慢加（MONSTER_ATK_RAMP、MONSTER_HP_RAMP），同時把 expGrowth 調小：前中期有壓力、後期一樣難但不再斷崖。
// 整局一律加的話前期就被壓垮（死靈法師第 9 波就倒），只加後期的話斷崖更陡，兩種都試過。
// 詛咒的倍率另外疊在上面
// 攻擊與血量分開加：攻擊早點加（玩家第三到五分鐘就該第一次掉到半血，才有挑戰），血量晚點加、拉長
// （血量一口氣加滿的話，加滿那幾波死亡率從 0 跳到四成，是斷崖；而且血量灌太多只會拖棚）。
// 從第 1 波就加的話，沒有大軍的職業（武僧）傷害一路累積、第 10 波首領就倒
// 血量 ×2.8 時後期常常卡住打不完（整支軍隊沒了打不動），所以血量少一點、攻擊多一點：危險但不拖棚
// 加滿的波數決定新手倒在哪：加滿在第 20／30 波時，亂挑祝福、沒強化的機器人多半撐到第 30～40 波，
// 比其他倖存者遊戲的新手（一局一半左右，約第 22～27 波）晚太多，失敗一局要花十幾分鐘，循環太慢
// 加滿在第 15／25 波、攻擊 ×2.4 時又太早太硬（會挑祝福的機器人沒強化 0/7 通關、有人第 9 波就倒）；
// 第 18／28 波、×2.3／×2.1 時亂挑祝福也有 4/14 通關。取兩者中間，再細的差距已經小於機器人一局一局的雜訊
// 每個職業看到的怪一樣強：怪物的數字一律不看職業。職業之間的強弱差別只調主角那一側（走速、兵、招式、祝福），不准動怪物。
// 數值照亡靈法師（成長全看卡片）「局外點滿＋專心選＋會閃才剛好過」量的；其他職業照設計原則重做時，去配合這條曲線
// 攻擊 1.945 → 1.4、血量 1.875 → 1.6：卡片拿掉「每張都乘傷害、兵每張變壯、每張加血」之後，主角隨選卡長的那一截少了，
// 局外不點平均從第 12～14 波掉到第 7.5～12.8 波（2026-12-07）
export const MONSTER_ATK_RAMP = { from: 3, full: 16, mult: 1.4 };
export const MONSTER_HP_RAMP = { from: 5, full: 26, mult: 1.6 };
// 怪物血量、攻擊整體再乘：每一波都乘，後期也有效（上面那條只管前中期）。
// 機器人幾乎都是主角被打死（不是兵打不完），只加血量幾乎沒差，攻擊才是真正的難度。
// 1.8／1.85 → 1.45／1.5：卡片拿掉「兵每張變壯、每張乘傷害」之後，局外不點在第 6～13 波就倒（要 12～14），
// 上面兩條曲線在這一段幾乎還沒長，動它們局外不點不會變（2026-12-07 量過兩輪）
export const MONSTER_HP_MULT = 1.45, MONSTER_ATK_MULT = 1.5;
// 支點加壓：跟局外的傷害、血量（might、mageHp 的 per）一起調，以「局外點滿」為支點：兩邊同比例加大，點滿的人跟怪的差距不變，
// 點得少的人變弱 —— 曲線變陡。沒有這條、局外每級 ×1.14／×1.16 時，刺客局外點一半就打到最後一隻首領（規範要第 18～21 波）。
// 從畫面第 5 波（設計第 10 波）之後才加：前五波只有局內的卡在比，局外還拉不開差距，
// 整局都乘的話不點局外的新手 16 局有 4 局倒在第 5 波（規範要第一局就打得過第一隻首領）。
// 加的比局外少一點（局外 ×6.2／×4.9 對怪 ×1.52／×1.38，點滿的人淨強約一成）：完全同比例時刺客點滿只有七成通關（規範要八成）
export const MONSTER_HP_PIVOT = { from: 10, full: 20, mult: 1.52 };
export const MONSTER_ATK_PIVOT = { from: 10, full: 20, mult: 1.38 };
// 首領要是每 10 波那一輪的高峰：量過的首領波反而比旁邊的波輕鬆（大軍幾秒就把首領磨掉）。
// 照第幾隻首領加：第一隻只加一點（第一局要打得過它），越後面加越多
export const BOSS_HP_PER_TIER = 0.25;
// 後段加壓：怪物血量與攻擊從設計第 from 波（畫面第 15 波）起慢慢加，到第 full 波多 mult 倍。
// 局外點一半的人要在後半段跟不上（沒有的話點一半的機器人 3/3 通關，後一半的局外強化可有可無）；
// 加在前中期的話，沒點局外的新手第一隻首領就倒（三分鐘就輸，贏不到第一場）。
// 到畫面第 20 波就加滿（最後一隻首領不變）：加到第 25 波時，刺客局外點一半平均就打到第 23 波，難度全壓在最後一隻首領
// 0.7 → 0.35：同上（卡片的成長拿掉），局外點滿＋專心的局多半倒在第 16～24 波的一般怪
export const MONSTER_LATE_RAMP = { from: 30, full: 40, mult: 0.35 };
export function lateRamp(wave) {
    const R = MONSTER_LATE_RAMP;
    return 1 + R.mult * Math.min(1, Math.max(0, (designWave(wave) - R.from) / (R.full - R.from)));
}
export const BOSS_ATK_PER_TIER = 0.1;
// 攻擊的後段成長比血量慢。主角被近戰打一下最多掉兩成血（MELEE_HERO_HIT_RATIO），後段怪的攻擊早就超過那個上限，
// 所以攻擊的指數成長（CONFIG.wave.expGrowth：第 10 → 24 波 ×20）只打在兵身上：野豬第 20 波一下 815，
// 補兵慢的兵種（精靈的夥伴、德魯伊的狼）一下就倒、補不回來，局外點滿專心帶兵的流派卡在第 18～21 波。
// 兵每拿一張卡 ×1.12（20 張 ×9.6）的時候跟得上；兵的血量不跟著卡變之後，攻擊每設計波只乘 MONSTER_ATK_EXP：
// 1 就是不再指數成長，後段的怪變硬、變多，但不變痛（lateRamp 那一段照舊）。1.04 時第 23～24 波的兵還是一下就倒
export const MONSTER_ATK_EXP = 1;
// 血量的後段成長照局外的階梯排：局外每多點四分之一，火力約 ×1.58、該多撐 3～4 波（docs/balance.md 第一節），
// 所以畫面第 15 波之後怪的血量每波只能長約 ×1.14。專心一派的牌第 15 波就拿滿，之後主角幾乎不再變強；
// 原本每波 ×1.25（第 15 → 25 波 ×9）是照「每張卡都乘傷害」調的，那套拿掉後清一波要 100～200 秒、拖到怨氣沸騰。
// 設計第 from 波之後，每設計波只乘 exp（首領的血量另外照 BOSS_TIER_HP 排，那張表已經把這裡除掉的乘回去）
export const MONSTER_HP_LATE = { from: 30, exp: 1.045 };
export function hpDamp(wave) {
    const W = CONFIG.wave;
    return Math.pow(MONSTER_HP_LATE.exp / W.expGrowth, Math.max(0, designWave(wave) - MONSTER_HP_LATE.from));
}
export function atkDamp(wave) {
    const W = CONFIG.wave;
    return Math.pow(MONSTER_ATK_EXP / W.expGrowth, Math.max(0, designWave(wave) - W.expStartWave));
}
// 回傳這一波怪物的倍率（1 = 不加）
// ramp 的 from、full 是設計波數（見 CONFIG.wave.pace）
export function monsterRamp(wave, ramp) {
    const t = Math.min(1, Math.max(0, (designWave(wave) - ramp.from) / (ramp.full - ramp.from)));
    return 1 + (ramp.mult - 1) * t;
}
// 倒下復活：復活時血量回幾成、身邊的怪推多遠、之後幾秒不會受傷
export const REVIVE_HP = 0.5;
export const REVIVE_PUSH_RADIUS = 160;
export const REVIVE_PUSH_DIST = 140;
export const REVIVE_SHIELD_SECONDS = 2.5;
// 前幾局就要買得起有感的強化（第一局倒在十幾波大約拿 100 多），不要農很久才有戰力
export const CRYSTALS_PER_WAVE = 8;
export const CRYSTALS_PER_BOSS = 15;
// 抓到一隻金魂竊賊給的金幣：竊賊的大獎是局外的錢，局內只給一點經驗（見 ThiefMonster.soulValue）。
// 給大把經驗的話一次連跳好幾級、連開好幾個三選一，平常反而升得慢（實測竊賊佔全場經驗約三分之一）
export const CRYSTALS_PER_THIEF = 15;
function defaultMeta() {
    return { crystals: 0, upgrades: {}, classUpgrades: {}, metaTable: META_TABLE_VERSION, pace: CONFIG.wave.pace, relicSeen: {}, achv: {}, stats: defaultStats(), bestClear: {}, leaderboard: [], lbName: '', tutorialDone: false, wins: 0, curseUnlocked: 0, curseSelected: 0, bgmVolume: CONFIG.audio.initialVolume, sfxVolume: CONFIG.audio.initialSfxVolume, powerSaver: false, reduceShake: false, banned: {} };
}
export function loadMeta() {
    try {
        const saved = JSON.parse(SaveStore.get(META_KEY));
        const m = saved && migrateMetaTable(saved);
        if (m) {
            // 沒有 pace 的存檔是一局 50 波時存的：最快通關時間換算成現在的尺度（排行榜每一筆自己換，見 migrateLbPace）
            const bestClear = m.pace ? m.bestClear : Object.fromEntries(Object.entries(m.bestClear || {}).map(([cls, r]) => [cls, { ...r, time: Math.round(r.time / CONFIG.wave.pace) }]));
            return { ...defaultMeta(), ...m, pace: CONFIG.wave.pace, bestClear, upgrades: { ...(m.upgrades || {}) }, classUpgrades: { ...(m.classUpgrades || {}) }, stats: { ...defaultStats(), ...(m.stats || {}) }, leaderboard: migrateLbPace(m.leaderboard ? migrateLbNames(m.leaderboard) : seedLeaderboard(m.bestClear)) };
        }
    } catch { /* 讀不到或格式壞了就用預設值 */ }
    return defaultMeta();
}
export function saveMeta() {
    try { SaveStore.set(META_KEY, JSON.stringify(meta)); } catch { /* 存不進去（瀏覽器擋住、空間滿）就算了，下次再存 */ }
}
// 存檔庫是非同步開的，開場（boot）讀完才把存的內容填進來
Object.assign(meta, defaultMeta());
export function metaLv(id) { return meta.upgrades[id] || 0; }
// 加法的強化用 metaVal（合計加多少），乘法的（compound）用 metaMult（合計的倍率）；讀錯就報錯
export function metaVal(id) {
    if (META_UPGRADES[id].compound) throw new Error(`${id} 是乘法的局外強化，用 metaMult`);
    return META_UPGRADES[id].per * metaLv(id);
}
export function metaMult(id) {
    if (!META_UPGRADES[id].compound) throw new Error(`${id} 是加法的局外強化，用 metaVal`);
    return (1 + META_UPGRADES[id].per) ** metaLv(id);
}
// 主角的血量一律乘局外的「主角血量」與詛咒
export function heroHpScale() { return (1 + metaVal('mageHp')) * runMods().mageHpMult; }
// 主角自己的普攻：各職業的基礎傷害都從這裡過，局外的「主角攻擊」每級加 hero.mightPer 點。只加普攻：兵、招式、祝福的傷害都不吃
function mightPer() { return CLASSES[selectedClass()].hero.mightPer; }
export function heroStrike(base) { return base + metaVal('might') * classDef().hero.mightPer; }
export function heroHpGain(points) { return Math.round(points * heroHpScale()); }

// ---------- 職業專精：每個職業自己的永久強化，等級各職業分開記，結晶跟通用強化共用 ----------
// 同類遊戲（靈石倖存者）也是「共用天賦＋每個角色一小塊專屬」：強化的是那個職業自己的特色，
// 而且換職業不用從頭存結晶。比通用強化便宜，練一個新職業的門檻低。
// 各職業在 CLASSES[id].metaUpgrades 登記（格式同 META_UPGRADES），職業的程式用 classMeta(id) 讀「這一局職業」那一項的效果
// 「召喚物血量」是同一個概念，有召喚物的職業共用這一份（名字、圖示都一樣）
export const META_SUMMON_HP = { icon: 'boneMarrow', name: '召喚物血量', max: 5, per: 0.1, costBase: 25, desc: m => `召喚物血量 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` };
export function upgradeDefs(scope) { return scope === META_GLOBAL ? META_UPGRADES : (CLASSES[scope].metaUpgrades || {}); }
export function upgradeLevels(scope) {
    if (scope === META_GLOBAL) return meta.upgrades;
    return meta.classUpgrades[scope] || (meta.classUpgrades[scope] = {});
}
export function upgradeLv(scope, id) { return upgradeLevels(scope)[id] || 0; }
export function upgradeCost(scope, id) { return nextLevelCost(upgradeDefs(scope)[id].costBase, upgradeLv(scope, id)); }
export function upgradeSpent(scope, id) { return costUpTo(upgradeDefs(scope)[id].costBase, upgradeLv(scope, id)); }
export function metaScopes() { return [META_GLOBAL, ...Object.keys(CLASSES)]; }
export function classMeta(id) {
    const d = upgradeDefs(runClass())[id];
    return d ? d.per * upgradeLv(runClass(), id) : 0;
}

// ---------- 成就：第一次達成就給結晶（跨局保留） ----------
// 每一類成就都有「近的」與「遠的」目標，每一局都至少有幾個摸得到。
// 條件都看目前狀態或跨局統計（meta.stats），不需要每格算；圖示見 achievement-icons.js（圖鑑那一類直接用那隻怪的立繪）。
// 清單裡會用到稍後才宣告的 CURSES，所以第一次用到時才建（achievements()）
const ACHV_CATEGORIES = [
    { id: 'journey', name: '征途' }, { id: 'endless', name: '無盡' }, { id: 'curse', name: '詛咒' }, { id: 'boss', name: '首領' },
    { id: 'bestiary', name: '圖鑑' }, { id: 'army', name: '大軍' }, { id: 'rare', name: '稀有' }, { id: 'legend', name: '傳說' },
    { id: 'relic', name: '遺跡' },
    { id: 'career', name: '生涯' }, { id: 'challenge', name: '挑戰' }, { id: 'class', name: '職業' }, { id: 'legacy', name: '傳承' },
];
// id 照一局 50 波時取的名字，已經拿到的玩家才不會因為改成 25 波而失去成就
const ACHV_JOURNEY = [[3, 'wave5', '破曉', 10], [5, 'wave10', '初陣', 15], [8, 'wave15', '老兵', 20], [10, 'wave20', '百戰', 25], [13, 'wave25', '過半', 30],
    [15, 'wave30', '屍山', 35], [18, 'wave35', '血海', 40], [20, 'wave40', '龍門', 45], [23, 'wave45', '最後的長夜', 50]];
// 通關時間：一局約 15 分鐘，真人多半更久。職業版的 id 是「職業_這裡的 id」
const ACHV_SPEED = [[14, 'speed28', '急行軍', 40], [12, 'speed24', '閃擊戰', 80], [10, 'speed20', '神速', 150]];
const ACHV_ENDLESS = [[28, 'endless55', '無盡伊始', 60], [30, 'endless', '無盡深淵', 80], [35, 'endless70', '深淵凝視', 100], [40, 'endless80', '虛空行者', 140], [50, 'endless100', '永恆', 250]];
// 詛咒幾級以上通關：沿用舊的 id（curseMid = 4 級、curseMax = 全開），其他級補上
const ACHV_CURSE_IDS = ['curse1', 'curse2', 'curse3', 'curseMid', 'curse5', 'curse6', 'curse7', 'curseMax'];
const ACHV_CURSE_NAMES = ['初嚐詛咒', '雙重枷鎖', '三重苦難', '受詛者', '五毒俱全', '六道輪迴', '七宗罪', '萬咒之王'];
const ACHV_BOSSES = [['ColossusBoss', 'boss'], ['PlagueBoss', 'plagueBoss'], ['HunterBoss', 'hunterBoss'], ['DragonBoss', 'dragonBoss'], ['LichBoss', 'lichBoss']];
// 圖鑑：各種怪累計打倒幾隻。自動遊玩打完一整局（50 波）每種大約打倒：血狼 2600、赤鷲 740、血牙野豬 300、腐屍 400、史萊姆 3150、
// 蝙蝠 1900、投手 200、石像鬼 250、巫醫 180、盾衛 180、屍蟲 100、祭司 85、竊賊 3。
// 門檻約是三局的量：一局拿不完、玩幾局會陸續解開
const ACHV_BESTIARY = [
    ['BasicMelee', 'basicMeleeMonster', 8000], ['FastMelee', 'fastMeleeMonster', 2000], ['ArmoredMelee', 'armoredMeleeMonster', 1000],
    ['Bloater', 'bloaterMonster', 1200], ['Slime', 'slime', 10000], ['Bat', 'bat', 6000], ['Assassin', 'assassin', 500], ['Spitter', 'spitter', 600],
    ['BloodEye', 'bloodEye', 1500], ['Gargoyle', 'gargoyle', 800], ['SoulDevourer', 'soulDevourer', 700], ['WitchDoctor', 'witchDoctor', 500],
    ['ShieldGuard', 'shieldGuard', 500], ['CorpseWorm', 'corpseWorm', 300], ['GravePriest', 'gravePriest', 250], ['Tombstone', 'tombstone', 100], ['Thief', 'thief', 15],
];
// 召喚費用隨數量變貴（SUMMON_COST_STEP）之後，自動遊玩一局的大軍最多 150～480 隻
const ACHV_ARMY = [[50, 'army50', '一支軍隊', 10], [150, 'army150', '浩浩蕩蕩', 30], [300, 'army300', '千軍萬馬', 50], [450, 'army450', '萬軍壓境', 80], [600, 'army600', '遮天蔽日', 150]];
const ACHV_UNITS = ['SkeletonWarrior', 'EyeMonster', 'Wraith'];
// 那種兵流派的卡拿到幾張（骷髏流派全部約 18 張）
const ACHV_UNIT_CARDS = [3, 8, 15];
const ACHV_CAREER = [
    ['kills10k', '萬骨枯', '累計打倒 1 萬隻怪', 20, s => s.totalKills >= 1e4],
    ['kills100k', '十萬亡魂', '累計打倒 10 萬隻怪', 60, s => s.totalKills >= 1e5],
    ['kills1m', '百萬屠夫', '累計打倒 100 萬隻怪', 200, s => s.totalKills >= 1e6],
    ['summons1k', '統領', '累計召喚 1000 隻', 15, s => s.summons >= 1e3],
    ['summons10k', '萬軍之主', '累計召喚 1 萬隻', 50, s => s.summons >= 1e4],
    ['summons100k', '無盡之師', '累計召喚 10 萬隻', 150, s => s.summons >= 1e5],
    ['souls100k', '積少成多', '累計收集 10 萬經驗', 20, s => s.souls >= 1e5],
    ['souls1m', '經驗老到', '累計收集 100 萬經驗', 60, s => s.souls >= 1e6],
    ['souls10m', '吞天', '累計收集 1000 萬經驗', 200, s => s.souls >= 1e7],
    ['runs10', '常客', '玩 10 局', 20, s => s.runs >= 10],
    ['runs50', '不死之心', '玩 50 局', 60, s => s.runs >= 50],
    ['runs100', '輪迴百世', '玩 100 局', 150, s => s.runs >= 100],
    ['novas100', '新星信徒', '累計放 100 次新星', 20, s => s.novas >= 100],
    ['novas1000', '星爆千回', '累計放 1000 次新星', 80, s => s.novas >= 1000],
];
const ACHV_RELICS = [
    ['coffin1', '開棺', '打開第一座封印寶棺', 10, s => (s.relics.coffin || 0) >= 1],
    ['coffins', '盜墓者', '累計打開 10 座封印寶棺', 30, s => (s.relics.coffin || 0) >= 10],
    ['coffin50', '盜墓之王', '累計打開 50 座封印寶棺', 80, s => (s.relics.coffin || 0) >= 50],
    ['altar10', '戰鼓手', '累計敲響 10 座戰鼓祭壇', 25, s => (s.relics.altar || 0) >= 10],
    ['altar50', '戰神之鼓', '累計敲響 50 座戰鼓祭壇', 70, s => (s.relics.altar || 0) >= 50],
    ['spring10', '泉水常客', '累計喝乾 10 座靈泉', 30, s => (s.relics.spring || 0) >= 10],
    ['relics30', '巡禮者', '累計啟動 30 座戰場遺跡', 40, s => Object.values(s.relics).reduce((a, b) => a + b, 0) >= 30],
];
export const ACHV_SPEED_WAVE = 10, ACHV_SPEED_SECONDS = 10;
const ACHV_MASSACRE = 1000;
const ACHV_NOVA_BLAST = 50;
const ACHV_THIEVES = 5;
export const ACHV_LAST_STAND = 0.1;
const ACHV_STEADY = 0.5;
const ACHV_FLAWLESS_WAVE = 10;
// 首領戰有登場、護甲（每階至少 5 秒）、換階段，最快也要二十幾秒：「閃電戰」以 40 秒為準
export const ACHV_BLITZ_SECONDS = 40;
// 前兩隻首領自動遊玩都能無傷、20 秒內打倒：這兩個挑戰從這一波的首領起才算
export const ACHV_BOSS_CHALLENGE_WAVE = 15;
const ACHV_LEGENDS = 3;
const ACHV_BOSS_TOTAL = 25;
// 精英潮一波就是幾十隻精英，一局打完會超過一千隻
const ACHV_ELITES = [[500, 'elite500', '精英剋星', 30], [5000, 'elite5000', '王者殺手', 90]];

function defaultStats() {
    // picks：各職業每張祝福拿過幾次（放逐畫面用來找出自己從來不拿的卡）
    return { kills: {}, totalKills: 0, elites: 0, summons: 0, souls: 0, runs: 0, novas: 0, bosses: 0, relics: {}, legends: {}, picks: {} };
}
export function stats() { return meta.stats; }
// 這一局的紀錄（挑戰類成就用）：開新局時歸零，存檔一起存
export function emptyRunStats() {
    return { novas: 0, picks: 0, hits: 0, minHp: 1, waveKills: 0, maxWaveKills: 0, thieves: 0, novaBest: 0, relics: {}, flags: {} };
}
function runUnitsUsed() { return Object.keys(gameState.totalSummons).filter(k => gameState.totalSummons[k] > 0); }
function wonOnlyWith(type) { const u = runUnitsUsed(); return gameState.endless && u.length === 1 && u[0] === type; }
function countTaken(pred) { return Object.keys(gameState.blessings).filter(id => BLESSINGS[id] && pred(BLESSINGS[id]) && gameState.blessings[id] > 0).length; }

let ACHIEVEMENTS = null;
export function achievements() { return ACHIEVEMENTS || (ACHIEVEMENTS = buildAchievements()); }
function buildAchievements() {
    const L = [];
    const add = (cat, id, name, desc, reward, test, look, cls) => L.push({ cat, id, name, desc, reward, test, look, cls });
    const necro = () => runClass() === DEFAULT_CLASS;
    const S = stats;
    for (const [w, id, name, r] of ACHV_JOURNEY) add('journey', id, name, `撐過第 ${w} 波`, r, () => getSurvivedWaves() >= w);
    add('journey', 'win', '凱旋', '打倒墮落亡靈王', 60, () => gameState.endless);
    for (const [min, id, name, r] of ACHV_SPEED) add('journey', id, name, `${min} 分鐘內通關`, r, () => gameState.endless && gameState.run.clearTime > 0 && gameState.run.clearTime <= min * 60);
    for (const [w, id, name, r] of ACHV_ENDLESS) add('endless', id, name, `無盡模式撐到第 ${w} 波`, r, () => gameState.endless && getSurvivedWaves() >= w);
    ACHV_CURSE_IDS.forEach((id, i) => add('curse', id, ACHV_CURSE_NAMES[i], `詛咒 ${i + 1} 以上通關（${CURSES[i].name}）`, 40 + i * 25, () => gameState.endless && gameState.curse >= i + 1));
    for (const [cls, cfgKey] of ACHV_BOSSES) add('boss', `boss_${cls}`, `討伐${CONFIG[cfgKey].name}`, `打倒${CONFIG[cfgKey].name}`, cls === 'LichBoss' ? 60 : 20, () => !!gameState.bossKills[cls]);
    add('boss', 'bossNoHit', '毫髮無傷', `第 ${ACHV_BOSS_CHALLENGE_WAVE} 波以後的首領波，一下都沒被打中`, 50, () => !!gameState.run.flags.bossNoHit);
    add('boss', 'bossBlitz', '閃電戰', `第 ${ACHV_BOSS_CHALLENGE_WAVE} 波以後的首領，出場 ${ACHV_BLITZ_SECONDS} 秒內打倒`, 50, () => !!gameState.run.flags.bossBlitz);
    add('boss', 'bossTotal', '首領屠夫', `累計打倒 ${ACHV_BOSS_TOTAL} 隻首領`, 60, () => S().bosses >= ACHV_BOSS_TOTAL);
    for (const [type, cfgKey, n] of ACHV_BESTIARY) add('bestiary', `kill_${type}`, CONFIG[cfgKey].name, `累計打倒 ${n} 隻${CONFIG[cfgKey].name}`, 20, () => (S().kills[type] || 0) >= n, CONFIG[cfgKey]);
    for (const [n, id, name, r] of ACHV_ELITES) add('bestiary', id, name, `累計打倒 ${n} 隻精英怪`, r, () => S().elites >= n);
    for (const [n, id, name, r] of ACHV_ARMY) add('army', id, name, `同時有 ${n} 隻召喚物`, r, () => gameState.summons.length >= n);
    // id 沿用進化時代的 evo_*：拿過的人不會被收回、也不會重拿一次
    for (const type of ACHV_UNITS) ACHV_UNIT_CARDS.forEach((n, t) => {
        const name = `${UNIT_TYPES[type].name} ×${n}`;
        add('army', `evo_${type}_${t + 1}`, name, `${UNIT_TYPES[type].name}的卡拿到 ${n} 張`, 15 + t * 20, () => unitStacks(type) >= n);
    });
    for (const s of CLASSES.necro.schools) add('rare', `res_${s}`, BLESSINGS[rareId(s)].name, `拿到稀有祝福「${BLESSINGS[rareId(s)].name}」`, 40, () => bl(rareId(s)) > 0);
    for (const id of Object.keys(BLESSINGS).filter(b => BLESSINGS[b].legendary && legendAchvIcon(b))) add('legend', `leg_${id}`, BLESSINGS[id].name, `拿到傳說祝福「${BLESSINGS[id].name}」`, 15, () => !!S().legends[id]);
    add('legend', 'legends', '傳說加身', `一局拿到 ${ACHV_LEGENDS} 張傳說祝福`, 40, () => countTaken(b => b.legendary) >= ACHV_LEGENDS);
    add('legend', 'legendAll', '萬古傳說', '每一張傳說祝福都拿過', 120, () => Object.keys(BLESSINGS).filter(b => BLESSINGS[b].legendary).every(b => S().legends[b]));
    for (const [id, name, desc, r, t] of ACHV_RELICS) add('relic', id, name, desc, r, () => t(S()));
    add('relic', 'relicTrio', '朝聖者', '一局內三種遺跡都用過', 40, () => Object.keys(RELIC_TYPES).every(k => gameState.run.relics[k]));
    for (const [id, name, desc, r, t] of ACHV_CAREER) add('career', id, name, desc, r, () => t(S()));
    add('challenge', 'noNova', '不靠新星', '一次新星都不放，通關', 100, () => necro() && gameState.endless && gameState.run.novas === 0);
    add('challenge', 'onlySkel', '純骨之軍', '只召喚骷髏，通關', 80, () => wonOnlyWith('SkeletonWarrior'));
    add('challenge', 'onlyEye', '千目之主', '只召喚眼魔，通關', 80, () => wonOnlyWith('EyeMonster'));
    add('challenge', 'onlyWraith', '怨魂之王', '只召喚怨靈，通關', 120, () => wonOnlyWith('Wraith'));
    add('challenge', 'noUpgrade', '人海戰術', '整局只養一種兵，撐過第 15 波', 80, () => getSurvivedWaves() >= 15 && classCanSummon() && classDef().cards.filter(t => !UNIT_TYPES[t].upgradeOnly && unitStacks(t) > 0).length === 1);
    // 兵種的卡：召喚卡，或帶兵的流派（骷髏、眼魔…）的卡
    add('challenge', 'ascetic', '苦行者', '只拿兵種的卡，撐過第 15 波', 100, () => getSurvivedWaves() >= 15 && Object.keys(gameState.blessings).every(id => !BLESSINGS[id] || BLESSINGS[id].unitCard || !!unitOfSchool(BLESSINGS[id].school)));
    add('challenge', 'flawless', '完美防禦', `撐過第 ${ACHV_FLAWLESS_WAVE} 波，一下都沒被打中`, 80, () => getSurvivedWaves() >= ACHV_FLAWLESS_WAVE && gameState.run.hits === 0);
    add('challenge', 'steady', '從容', `通關，血量從沒低於 ${pct(ACHV_STEADY)}`, 80, () => gameState.endless && gameState.run.minHp >= ACHV_STEADY);
    add('challenge', 'lastStand', '背水一戰', `血量低於 ${pct(ACHV_LAST_STAND)} 時撐完那一波`, 40, () => !!gameState.run.flags.lastStand);
    add('challenge', 'massacre', '屠城', `一波內打倒 ${ACHV_MASSACRE} 隻怪`, 40, () => gameState.run.maxWaveKills >= ACHV_MASSACRE);
    add('challenge', 'novaBlast', '星爆', `一次新星打倒 ${ACHV_NOVA_BLAST} 隻怪`, 40, () => necro() && gameState.run.novaBest >= ACHV_NOVA_BLAST);
    add('challenge', 'speedClear', '秒殺', `第 ${ACHV_SPEED_WAVE} 波以後，${ACHV_SPEED_SECONDS} 秒內清完一波`, 40, () => !!gameState.run.flags.speedClear);
    add('challenge', 'thiefChase', '追財', `一局打倒 ${ACHV_THIEVES} 隻金魂竊賊`, 40, () => gameState.run.thieves >= ACHV_THIEVES);
    // 職業：亡靈法師以外的每個職業一組——通關、三檔速通、五個流派各疊滿、再加職業自己定義的 feats
    for (const [cid, c] of Object.entries(CLASSES)) {
        if (!c.achv) continue;
        const mine = () => runClass() === cid, A = c.achv;
        add('class', `${cid}_win`, A.win, `以${c.name}通關`, ACHV_CLASS_WIN, () => mine() && gameState.endless, null, cid);
        ACHV_SPEED.forEach(([min, sid, , r], i) => add('class', `${cid}_${sid}`, A.speed[i], `以${c.name}在 ${min} 分鐘內通關`, r,
            () => mine() && gameState.endless && gameState.run.clearTime > 0 && gameState.run.clearTime <= min * 60, null, cid));
        for (const s of c.schools) if (s !== 'soul') add('class', `${cid}_res_${s}`, BLESSINGS[rareId(s)].name, `以${c.name}拿到稀有祝福「${BLESSINGS[rareId(s)].name}」`, ACHV_CLASS_RES, () => mine() && bl(rareId(s)) > 0, null, cid);
        for (const [id, name, desc, r, test] of A.feats) add('class', `${cid}_${id}`, name, desc, r, () => mine() && test(), null, cid);
    }
    add('legacy', 'metaFirst', '傳承之始', '買下第一個永久強化', 10, () => Object.values(meta.upgrades).some(v => v > 0));
    add('legacy', 'metaMax', '登峰造極', '任一永久強化升滿', 30, () => Object.keys(META_UPGRADES).some(id => metaLv(id) >= META_UPGRADES[id].max));
    add('legacy', 'metaAll', '大圓滿', '全部永久強化升滿', 150, () => Object.keys(META_UPGRADES).every(id => metaLv(id) >= META_UPGRADES[id].max));
    return L;
}
const ACHV_CLASS_WIN = 80, ACHV_CLASS_RES = 40;
export const ACHV_CHECK_EVERY = 0.5;
const ACHV_TOAST_MS = 2600;
const achvToastQueue = [];
let achvToastBusy = false;
function achvDone(id) { return !!meta.achv[id]; }
// anywhere：傳承類在標題畫面買強化時也要能達成；其他只在遊戲中檢查（標題背景也是一局 gameState）
export function checkAchievements(anywhere = false) {
    if (!anywhere && (appScreen !== 'playing' || !gameState.player)) return;
    for (const a of achievements()) {
        if (achvDone(a.id) || (anywhere && a.cat !== 'legacy') || !a.test()) continue;
        meta.achv[a.id] = true;
        meta.crystals += a.reward;
        if (!anywhere) { gameState.achvCrystals += a.reward; gameState.achvCount++; }
        saveMeta();
        achvToastQueue.push(a);
        if (anywhere) releaseAchvToasts();
    }
}
// 戰鬥中達成的成就先存著，結算時才一個個跳出來：打到一半跳出來會蓋住戰場、搶走注意力
export function releaseAchvToasts() {
    if (!achvToastBusy) showNextAchvToast();
}
// 成就圖示：圖鑑用那隻怪的立繪（跟場上一樣染色），其他用 achievement-icons.js 裡各自的向量圖
const ACHV_PORTRAIT_PX = 64;
const achvPortraitCache = {};
function achvIconHtml(a) {
    if (!a.look) return `<span class="icon achv-icon">${ACHV_ICON_SVGS[a.id] || ''}</span>`;
    if (!achvPortraitCache[a.id]) {
        const look = monsterLook(a.look), img = images[look.imageName];
        if (!img) return '<span class="icon achv-icon"></span>';
        const k = ACHV_PORTRAIT_PX / Math.max(img.width, img.height);
        achvPortraitCache[a.id] = getSprite(img, img.width * k / SPRITE_RES, img.height * k / SPRITE_RES, look.tint, look.tintStrength || 0.45).toDataURL();
    }
    return `<span class="icon achv-icon"><img src="${achvPortraitCache[a.id]}" alt=""></span>`;
}
function showNextAchvToast() {
    const a = achvToastQueue.shift();
    const el = uiElements.achvToast;
    if (!a) { achvToastBusy = false; el.classList.remove('show'); return; }
    achvToastBusy = true;
    el.innerHTML = `${achvIconHtml(a)}<div class="achv-toast-text"><b>${a.name}</b><span>${a.desc}</span></div><span class="crystal-count">${iconHtml('gold')}+${a.reward}</span>`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    Sfx.play('comboMilestone');
    setTimeout(showNextAchvToast, ACHV_TOAST_MS);
}
let achvTab = ACHV_CATEGORIES[0].id;
export function setAchvTab(value) { achvTab = value; }
let achvClassTab = null;
export function setAchvClassTab(value) { achvClassTab = value; }
export function renderAchievements() {
    const all = achievements();
    const done = all.filter(a => achvDone(a.id)).length;
    uiElements.achvCount.textContent = `${done}/${all.length}`;
    uiElements.achvTabs.innerHTML = ACHV_CATEGORIES.map(c => {
        const list = all.filter(a => a.cat === c.id), n = list.filter(a => achvDone(a.id)).length;
        return `<button class="achv-tab${c.id === achvTab ? ' on' : ''}${n === list.length ? ' full' : ''}" data-tab="${c.id}">${c.name}<span>${n}/${list.length}</span></button>`;
    }).join('');
    // 職業分頁底下再分一排職業；第一次打開停在標題畫面選的那個職業
    const byClass = achvTab === 'class';
    const classIds = Object.keys(CLASSES).filter(id => all.some(a => a.cls === id));
    if (!classIds.includes(achvClassTab)) achvClassTab = classIds.includes(selectedClass()) ? selectedClass() : classIds[0];
    uiElements.achvSubtabs.classList.toggle('hidden', !byClass);
    if (byClass) uiElements.achvSubtabs.innerHTML = classIds.map(id => {
        const list = all.filter(a => a.cls === id), n = list.filter(a => achvDone(a.id)).length;
        return `<button class="achv-tab achv-subtab${id === achvClassTab ? ' on' : ''}${n === list.length ? ' full' : ''}" data-cls="${id}"><img src="${CLASSES[id].portrait}" alt=""><div>${CLASSES[id].name}<span>${n}/${list.length}</span></div></button>`;
    }).join('');
    uiElements.achvList.innerHTML = all.filter(a => a.cat === achvTab && (!byClass || a.cls === achvClassTab)).map(a => {
        const ok = achvDone(a.id);
        return `<div class="meta-row achv-row ${ok ? 'done' : ''}">${achvIconHtml(a)}<div class="meta-info"><div class="meta-name">${a.name}</div><div class="meta-desc">${a.desc}</div></div><span class="crystal-count">${iconHtml('gold')}${a.reward}</span></div>`;
    }).join('');
}

export function getMagnetRadius() {
    return CONFIG.player.magnetRadius * (1 + blessVal('magnet') + metaVal('pickupRange'));
}
export function novaRadius() { return CONFIG.nova.radius; }
export function getNovaCooldown() { return CONFIG.nova.cooldown; }
export function getNovaDamage() {
    return CONFIG.nova.baseDamage;
}

