// 德魯伊 · 橡樹賢者（規劃見 docs/characters.md 第 5 節）
// 核心是「紮根」：用靈魂在腳下種橡樹（不會動、會隨時間長大的據點），狼與熊的數量上限＝橡樹提供的林地；
// 野獸離最近的橡樹越遠越弱，所以要選一個地方打這一仗，換地方就得重新種樹。
// 每一波輪一個凱爾特節氣（Samhain、Imbolc、Beltane、Lughnasadh），給全軍不同效果。
// 典故：老普林尼《博物志》記載高盧德魯伊崇拜橡樹與槲寄生，以金鐮割下槲寄生。

import { ICON_OUTLINE, getIconImage } from './icons.js';
import { CLASSES } from './registry.js';
import { frameNo, gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { ambientEffectCap, spawnFloatText, spawnParticles } from './fx.js';
import { TARGET_SEARCH_FRAMES, monsterGrid, summonGrid } from './spatial.js';
import { inView } from './view.js';
import { distanceSq, formatNumberK, normalizeVector, randomInRange } from './util.js';
import { CONFIG } from './config.js';
import { getSurvivedWaves, updateUI } from './hud.js';
import { afterDelay, ringReach } from './skills.js';
import { BossMonster } from './bosses.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped, getWaveStatMultiplier } from './projectiles.js';
import { SummonUnit } from './units.js';
import { onSummonDeath } from './corpse.js';
import { addWorldFx } from './worldfx.js';
import { RELIC_RADIUS, RELIC_TYPES } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, getVisualEffectFromPool, images, setHeroImage } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, rareLv } from './blessings.js';
import { META_SUMMON_HP, classMeta, stats } from './meta.js';
import { SlashEffect, SweepEffect, TimedEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

const DRUID = {
    // 比法師（50）厚一點：野獸不像骷髏那樣人海，怪比較容易漏到德魯伊身上
    baseHealth: 80,
    moveSpeed: 88,
    // 普攻「荊棘種子」：丟向射程內最近的怪，落地在 radius 內造成傷害、纏住小怪（緩速 root、rootTime 秒）
    seed: { interval: 1.1, range: 190, radius: 32, damage: 5, root: 0.85, rootTime: 1.0, flight: 0.45 },
    // 橡樹與野獸每活 growEvery 秒長大一階（最多 3 階），每階血量、攻擊 +stageBonus
    growEvery: 20, maxStage: 3, stageBonus: 0.3,
    // 野獸守的是「家」：德魯伊身邊 homeRadius 內正在挨打的那棵橡樹，沒有就是最近的那棵（都沒有就跟著德魯伊）。
    // 跟著德魯伊跑的話，怪去啃留在後面的橡樹時沒有野獸會回去救；只守最近那棵的話，林地另一頭的樹被圍著啃、那一波遲遲打不完
    homeRadius: 300, attackedTime: 2,
    // 離德魯伊超過 dormantRadius 的橡樹（不是樹人）沉睡：怪不把它當目標。
    // 不然怪會圍著一棵遠在畫面外、沒有野獸守的老橡樹啃好幾分鐘，那一波遲遲打不完
    dormantRadius: 380,
    // 野獸在最近一棵橡樹 groveRadius 內全力；再往外每 farFalloff 掉到 farMin
    groveRadius: 170, farFalloff: 320, farMin: 0.4,
    // 開局送一棵樹苗、一隻狼：不然第一波連一隻野獸都養不起
    startOak: true, startBeasts: ['Wolf', 'Wolf'],
    // 大招「野性化身」：變成巨熊 duration 秒，每 interval 秒拍擊身邊 radius 內所有怪並擊退，受傷 ×taken，全部野獸狂暴
    bearForm: { cooldown: 24, duration: 8, radius: 70, interval: 0.55, damage: 16, knock: 220, taken: 0.5, speed: 1.1 },
};

OPTIONAL_ART.druid = 'druid.webp';
OPTIONAL_ART.druid_bearform = 'druid_bearform.webp';
OPTIONAL_ART.druid_wolf = 'druid_wolf.webp';
OPTIONAL_ART.druid_bear = 'druid_bear.webp';
OPTIONAL_ART.druid_treant = 'druid_treant.webp';
OPTIONAL_ART.sacred_oak = 'sacred_oak.webp';

const BEAST_COMMON = {
    targetSearchRadius: 160, returnDistance: 40, avoidanceRadius: 13, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 30, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
};
CONFIG.sacredOak = {
    ...BEAST_COMMON, type: 'SacredOak', imageName: 'sacred_oak', color: '#558B2F', radius: 15, imgScaleMultiplier: 4.2,
    // 樹人（稀有祝福「森林覺醒」）才會打：treantAttack 是那時的攻擊力
    baseHealth: 140, baseAttack: 0, treantAttack: 14, attackRange: 34, attackSpeed: 0.7, moveSpeed: 55, upgradeBonus: 0.3,
};
CONFIG.wolf = {
    ...BEAST_COMMON, type: 'Wolf', imageName: 'druid_wolf', color: '#90A4AE', radius: 10, imgScaleMultiplier: 3.3,
    baseHealth: 40, baseAttack: 9, attackRange: 24, attackSpeed: 1.3, moveSpeed: 125, upgradeBonus: 0.3,
};
CONFIG.bear = {
    ...BEAST_COMMON, type: 'Bear', imageName: 'druid_bear', color: '#795548', radius: 13, imgScaleMultiplier: 3.6,
    baseHealth: 140, baseAttack: 12, attackRange: 28, attackSpeed: 0.8, moveSpeed: 78, upgradeBonus: 0.35,
};

// 樹蔭：橡樹這麼近的野獸會回血
const OAK_HEAL_RADIUS = 80;
// 熊爪橫掃：拍擊波及目標身邊這一圈；傳說「震地」：每幾秒震一次、範圍、傷害是拍擊的幾倍、把怪震飛的速度（首領只推一點）
const BEAR_CLEAVE_RADIUS = 30;
const BEAR_SLAM_EVERY = 5, BEAR_SLAM_RADIUS = 60, BEAR_SLAM_MULT = 1.5, BEAR_SLAM_KNOCK = 240;

// ---------- 四大節：每一波輪一個 ----------
// mult 是「效果強度」：四大節流派的祝福、稀有祝福會放大它
const FESTIVALS = [
    { id: 'samhain', name: '亡者之夜', icon: 'fest_samhain', color: '#B388FF', desc: '野獸倒下時化成狼魂再戰一次' },
    { id: 'imbolc', name: '初春', icon: 'fest_imbolc', color: '#B2FF59', desc: '全體持續回血' },
    { id: 'beltane', name: '篝火', icon: 'fest_beltane', color: '#FF7043', desc: '野獸的攻擊帶火' },
    { id: 'lughnasadh', name: '收穫', icon: 'fest_lughnasadh', color: '#FFD54F', desc: '經驗 +30%' },
];
const FEST_INDEX = Object.fromEntries(FESTIVALS.map((f, i) => [f.id, i]));
const FEST_SAMHAIN_HP = 0.5;
const FEST_IMBOLC_BEAST = 0.02, FEST_IMBOLC_HERO = 0.006;
const FEST_BELTANE_DMG = 0.35;
const FEST_HARVEST_SOULS = 0.3;

// 綠人：每隻迸幾顆、種子傷害是普攻的幾成、迸多遠找目標；場上同時最多幾顆（一大群同時倒下時不要炸出幾百顆）
const GREEN_MAN_SEEDS = 3, GREEN_MAN_SHARE = 0.6, GREEN_MAN_REACH = 110, GREEN_MAN_MAX_LIVE = 24;
// 巨石陣：圈多大、圈裡節氣效果乘多少、幾顆石頭、立起來要多久
const HENGE_MULT = 3, HENGE_RADIUS = 85, HENGE_STONES = 8, HENGE_RISE = 0.6;
// 狼母生的小狼：體型比例、淡銀色的毛
const PUP_SCALE = 0.7, PUP_TINT = '#ECEFF1', PUP_TINT_STRENGTH = 0.35;
// 雙流派：熊之林（橡樹旁的熊受傷倍率、多近算旁邊）、荊棘狼（纏住幾秒）、狩獵之月（每次來幾隻小狼）
const GROVE_BEAR_TAKEN = 0.5, GROVE_BEAR_RADIUS = 90, THORN_WOLF_ROOT = 0.6, HUNT_MOON_PUPS = 2;

// ---------- 五個流派：各 4 張祝福，加一張稀有祝福（blessings.js 從 res 產生）；每個流派一張傳說。圖示名稱 = 祝福 id（icons.js） ----------
Object.assign(SCHOOLS, {
    grove: { name: '聖林', img: 'sacred_oak.webp', color: '#AED581', rareFx: [{ name: '根深', desc: '橡樹受到的傷害 -40%' }, { name: '森林覺醒', desc: '第 3 階的橡樹拔根成為樹人，會走過去打' }] },
    pack: { name: '狼群', img: 'druid_wolf.webp', color: '#B0BEC5', rareFx: [{ name: '狼嚎', desc: '每 10 秒全體狼攻速 +40%，持續 4 秒' }, { name: '狼王', desc: '每 6 隻狼出一隻狼王，身邊的狼攻速 +25%' }] },
    bear: { name: '巨熊', img: 'druid_bear.webp', color: '#BCAAA4', rareFx: [{ name: '熊皮', desc: '熊會嘲諷身邊的怪' }, { name: '熊靈', desc: '熊受到的傷害 -30%' }] },
    wild: { name: '荒野', icon: 'thorns', color: '#9CCC65', rareFx: [{ name: '荊棘之地', desc: '種子落地留下一片荊棘，持續刺傷' }, { name: '荊棘之冠', desc: '每棵橡樹周圍長出一圈荊棘' }] },
    seasons: { name: '四大節', icon: 'wheel', color: '#FFCC80', rareFx: [{ name: '節慶', desc: '當前節氣效果加倍' }, { name: '輪轉', desc: '四個節氣的效果同時生效' }] },
});
Object.assign(BLESSINGS, {
    oakHp: { school: 'grove', name: '古木', max: 5, per: 0.3, desc: b => `橡樹血量 +${pct(b.per)}` },
    oakGrowth: { school: 'grove', name: '沃土', max: 3, per: 0.25, desc: b => `橡樹與野獸長大速度 +${pct(b.per)}` },
    oakHeal: { school: 'grove', name: '樹蔭', max: 3, per: 0.01, desc: b => `橡樹身邊的野獸每秒回 ${pct(b.per)} 血` },
    wolfFang: { school: 'pack', name: '利齒', max: 5, per: 0.3, desc: b => `狼的傷害 +${pct(b.per)}` },
    packHunt: { school: 'pack', name: '群獵', max: 3, per: 0.06, desc: b => `身邊每多一隻狼，狼的傷害 +${pct(b.per)}` },
    wolfSpeed: { school: 'pack', name: '疾足', max: 3, per: 0.2, desc: b => `狼的移速與攻速 +${pct(b.per)}` },
    wolfPounce: { school: 'pack', name: '撲咬', max: 3, per: 1, desc: b => `狼咬新目標的第一口，傷害 +${pct(b.per)}` },
    bearHide: { school: 'bear', name: '厚皮', max: 5, per: 0.35, desc: b => `熊的血量 +${pct(b.per)}` },
    bearMaul: { school: 'bear', name: '熊掌', max: 5, per: 0.3, desc: b => `熊的傷害 +${pct(b.per)}` },
    bearTime: { school: 'bear', name: '冬眠甦醒', needsUlt: true, max: 2, per: 3, desc: b => `巨熊化身多 ${b.per} 秒` },
    bearSwipe: { school: 'bear', name: '熊爪橫掃', max: 3, per: 0.35, desc: b => `熊的拍擊波及目標身邊的怪（${pct(b.per)} 傷害）` },
    seedPower: { school: 'wild', name: '毒棘', max: 5, per: 0.35, desc: b => `荊棘種子傷害 +${pct(b.per)}` },
    seedRoot: { school: 'wild', name: '纏根', max: 3, per: 0.4, desc: b => `種子纏住怪的時間 +${b.per} 秒` },
    seedCount: { school: 'wild', name: '撒種', max: 2, per: 1, desc: b => `每次多丟 ${b.per} 顆種子` },
    seedRadius: { school: 'wild', name: '蔓生', max: 3, per: 0.2, desc: b => `種子範圍 +${pct(b.per)}` },
    festPower: { school: 'seasons', name: '祭司', max: 3, per: 0.5, desc: b => `節氣效果 +${pct(b.per)}` },
    festLinger: { school: 'seasons', name: '餘韻', max: 1, per: 1, desc: () => '上一個節氣的效果也保留' },
    festRenew: { school: 'seasons', name: '新生', max: 1, per: 1, desc: () => '每次換節氣，全體野獸回滿血' },
    festOffering: { school: 'seasons', name: '獻祭', max: 2, per: 1, desc: b => `每次換節氣，所有橡樹長大 ${b.per} 階` },
    goldenSickle: { school: 'grove', name: '金鐮', legendary: true, max: 1, per: 0.1, desc: b => `每波第 3 階的橡樹結出槲寄生，撿到回 ${pct(b.per)} 血、全軍狂暴` },
    yggdrasil: { school: 'grove', name: '世界樹', legendary: true, max: 1, per: 1, desc: () => '最老的那棵橡樹不會死：倒下時在你腳邊重新長成樹苗' },
    whiteBull: { school: 'bear', name: '白牛獻祭', legendary: true, max: 1, per: 3, desc: b => `熊倒下時，整片林地這一波長大速度 ×${b.per}` },
    bearQuake: { school: 'bear', name: '震地', legendary: true, max: 1, per: BEAR_SLAM_EVERY, desc: b => `熊每 ${b.per} 秒震地一次，把身邊的怪震飛` },
    // 狼母：狼群要「養大」才有回報，林地上限不再是狼數的天花板
    wolfMother: { school: 'pack', name: '狼母', legendary: true, max: 1, per: 1, desc: () => '狼長到第 3 階時生出一隻小狼，小狼不佔林地' },
    wolfFrenzy: { school: 'pack', name: '狂咬', legendary: true, max: 1, per: 2, desc: b => `狼每次咬 ${b.per} 口` },
    // 綠人：凱爾特的葉面人，死去之處長出新芽。被纏住的怪一倒，種子就往旁邊迸，一路連鎖
    greenMan: { school: 'wild', name: '綠人', legendary: true, max: 1, per: GREEN_MAN_SEEDS, desc: b => `被纏住的怪死掉時迸出 ${b.per} 顆種子，把旁邊的怪也纏住` },
    // 巨石陣：四大節原本整片地圖都吃，這張把它綁在一個位置上，跟德魯伊「選地方打這一仗」同一個方向
    stonehenge: { school: 'seasons', name: '巨石陣', legendary: true, max: 1, per: HENGE_MULT, desc: b => `換節氣時在你腳下立起一圈巨石，站在圈裡節氣效果 ×${b.per}` },
    // ---- 雙流派傳說 ----
    groveBears: { school: DUO_SCHOOL, duo: ['grove', 'bear'], name: '熊之林', legendary: true, max: 1, per: GROVE_BEAR_TAKEN, desc: b => `站在橡樹旁的熊受到的傷害 -${pct(1 - b.per)}` },
    thornWolves: { school: DUO_SCHOOL, duo: ['pack', 'wild'], name: '荊棘狼', legendary: true, max: 1, per: THORN_WOLF_ROOT, desc: b => `狼咬到的怪被藤蔓纏住 ${b.per} 秒（首領、精英不會）` },
    huntMoon: { school: DUO_SCHOOL, duo: ['seasons', 'pack'], name: '狩獵之月', legendary: true, max: 1, per: HUNT_MOON_PUPS, desc: b => `每換一次節氣，${b.per} 隻小狼加入狼群（不佔林地）` },
});
const RES_ROOTS_TAKEN = 0.6;
const RES_HOWL_EVERY = 10, RES_HOWL_TIME = 4, RES_HOWL_RATE = 1.4;
const RES_KING_EVERY = 6, RES_KING_MULT = 2, RES_KING_RADIUS = 100, RES_KING_RATE = 1.25, RES_KING_SCALE = 1.35;
const RES_BEARHIDE_RADIUS = 60, RES_BEARHIDE_EVERY = 0.5, RES_BEARHIDE_TIME = 1.2;
const RES_BEARSPIRIT_TAKEN = 0.7;
const BEAR_LEAVES = 16;   // 變身時捲起的落葉片數
const RES_THORNPATCH_TIME = 3, RES_THORNPATCH_TICK = 0.5, RES_THORNPATCH_SHARE = 0.25;
const RES_CROWN_RADIUS = 70, RES_CROWN_EVERY = 1, RES_CROWN_SHARE = 0.5;
const RES_TREANT_LEASH = 200;
const SICKLE_PICK_RADIUS = 26, SICKLE_FRENZY = 6;
// 德魯伊專屬成就的門檻
const DRUID_ACHV = { oaks: 10, evergreenWaves: 4, kings: 5, loneOakWave: 8 };

Object.assign(UNIT_TYPES, {
    SacredOak: {
        school: 'grove', card: { cap: 2, capPer: 1, every: 10 },
        cfg: () => CONFIG.sacredOak, Cls: () => SacredOak, name: '橡樹', img: 'sacred_oak.webp', face: [50, 0, 130],
        // 長在林地裡（最老那棵旁邊，見 plantOak），玩家不選位置
        summon: (level) => plantOak(level),
    },
    // face：左邊兵種頭像對準頭（側身，頭在右上，見 UNIT_FACE_DEFAULT）
    Wolf: { school: 'pack', card: { cap: 3, capPer: 2, every: 4 }, cfg: () => CONFIG.wolf, Cls: () => Wolf, name: '狼', img: 'druid_wolf.webp', face: [88, 4, 210] },
    Bear: { school: 'bear', card: { cap: 1, capPer: 1, every: 8 }, cfg: () => CONFIG.bear, Cls: () => Bear, name: '熊', img: 'druid_bear.webp', face: [88, 2, 230] },
});

CLASSES.druid = {
    name: '德魯伊', title: '橡樹賢者', portrait: 'druid.webp', tagline: '種下橡樹林，守著林地打這一仗',
    // 同一套怪物加強下沒強化常常通關（見 src/meta.js 的 monsterRamp）。
    // 一局改成 25 波後 1.2 時局外點滿也倒在第 11～19 波、1.0 時第 19～21 波（主角被射死），祝福重做前先降到 0.8
    monsterPressure: 0.8,
    unlock: 'relics30',
    // 橡樹自己不打人：開局光有樹撐不過前幾波，狼一開始就會
    startCards: ['SacredOak', 'Wolf'],
    cards: ['SacredOak', 'Wolf', 'Bear'], schools: ['grove', 'pack', 'bear', 'wild', 'seasons', 'soul'],
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        bearTime: { icon: 'bearTime', name: '巨熊化身時間', max: 3, per: 1, costBase: 35, desc: m => `巨熊化身 +${m.per} 秒`, total: (m, lv) => `+${m.per * lv} 秒` },
    },
    hero: { imageName: 'druid', baseHealth: DRUID.baseHealth, moveSpeed: DRUID.moveSpeed },
    attack: (p, dt) => druidAttack(p, dt),
    update: (dt) => druidUpdate(dt),
    reset: () => { gameState.druid = newDruidState(); },
    onRunStart: () => {
        const p = gameState.player;
        if (DRUID.startOak) { plantOak(0, true); gameState.totalSummons.SacredOak++; }
        for (const type of DRUID.startBeasts) {
            const pos = p.getSummonPosition();
            gameState.summons.push(new (UNIT_TYPES[type].Cls())(pos.x, pos.y, 0, p));
            gameState.units[type].count++;
            gameState.totalSummons[type]++;
        }
    },
    onWaveStart: () => druidWaveStart(),
    onMonsterKill: (m) => { if (bl('greenMan') && m.rootedUntil > worldTime) greenManBurst(m); },
    drawGround: (ctx) => drawStonehenge(ctx),
    onWaveEnd: () => {
        const d = druidState();
        d.evergreen = d.oakLostThisWave ? 0 : d.evergreen + 1;
        d.oakLostThisWave = false;
        if (d.evergreen >= DRUID_ACHV.evergreenWaves) gameState.run.flags.druidEvergreen = true;
    },
    onBossKill: () => { if (druidState().bearT > 0) gameState.run.flags.druidBearBoss = true; },
    soulMult: () => 1 + festivalStrength('lughnasadh') * FEST_HARVEST_SOULS,
    targetableSummons: () => {
        const p = gameState.player, out = druidState().targetable, rSq = DRUID.dormantRadius * DRUID.dormantRadius;
        out.length = 0;
        for (const s of gameState.summons) if (!(s instanceof SacredOak) || s.treant || distanceSq(s.pos, p.pos) <= rSq) out.push(s);
        return out;
    },
    heroSpeedMult: () => druidState().bearT > 0 ? DRUID.bearForm.speed : 1,
    heroDamageTakenMult: () => druidState().bearT > 0 ? DRUID.bearForm.taken : 1,
    drawHero: (ctx, p) => drawDruidHud(ctx, p),
    drawWorld: (ctx) => drawDruidWorld(ctx),
    drawGround: (ctx) => drawDruidGround(ctx),
    // 戰場遺跡：戰鼓祭壇讓所有橡樹與野獸長大一階（加上原本的全軍狂暴）；靈泉旁的橡樹直接長到第 3 階（見 druidUpdate）
    // 德魯伊守在林地裡，遺跡冒在林地範圍內，不用丟下野獸跑去拿
    relicDist: [150, 240],
    onRelic: (r) => {
        if (r.kind !== 'altar') return false;
        gameState.frenzyTimer = Math.max(gameState.frenzyTimer, RELIC_TYPES.altar.frenzy);
        for (const s of gameState.summons) if (s.isAlive && s.grow) s.grow(1);
        const p = gameState.player;
        spawnFloatText(p.pos.x, p.pos.y - 34, '萬物生長！', '#C5E1A5', 18, 1.2, 'oakGrowth');
        addShake(5);
        Sfx.play('nova');
        return true;
    },
    saveExtra: () => {
        const d = druidState();
        return {
            oaks: gameState.summons.filter(s => s.isAlive && s instanceof SacredOak).map(s => ({ x: Math.round(s.anchor.x), y: Math.round(s.anchor.y), age: Math.round(s.age) })),
            beasts: gameState.summons.filter(s => s.isAlive && s instanceof Beast).map(s => ({ type: s.config.type, age: Math.round(s.age) })),
            evergreen: d.evergreen, planted: d.planted,
        };
    },
    loadExtra: (data) => {
        const oaks = (data.oaks || []).slice(), beasts = (data.beasts || []).slice();
        for (const s of gameState.summons) {
            if (s instanceof SacredOak && oaks.length) {
                const o = oaks.shift();
                s.anchor = { x: o.x, y: o.y }; s.pos.x = o.x; s.pos.y = o.y; s.age = o.age;
                s.syncStage(); s.currentHealth = s.maxHealth;
            } else if (s instanceof Beast) {
                const i = beasts.findIndex(b => b.type === s.config.type);
                if (i < 0) continue;
                s.age = beasts.splice(i, 1)[0].age;
                s.syncStage(); s.currentHealth = s.maxHealth;
            }
        }
        druidState().evergreen = data.evergreen || 0;
        druidState().planted = data.planted || 0;
    },
    achv: {
        win: '林地之王', speed: ['迅捷之風', '奔狼', '山林疾影'],
        feats: [
            ['oaks', '萬古林', `同時有 ${DRUID_ACHV.oaks} 棵長到第 3 階的橡樹`, 60, () => gameState.summons.filter(s => s.isAlive && s instanceof SacredOak && s.stage >= DRUID.maxStage).length >= DRUID_ACHV.oaks],
            ['bearBoss', '熊王', '化身巨熊時打倒首領', 40, () => !!gameState.run.flags.druidBearBoss],
            ['evergreen', '四季常青', `連續 ${DRUID_ACHV.evergreenWaves} 波沒有任何一棵橡樹倒下`, 50, () => !!gameState.run.flags.druidEvergreen],
            ['kings', '群狼之首', `同時有 ${DRUID_ACHV.kings} 隻狼王`, 50, () => gameState.summons.filter(s => s.isAlive && s.king).length >= DRUID_ACHV.kings],
            ['loneOak', '孤木', `只靠開局那棵橡樹，撐過第 ${DRUID_ACHV.loneOakWave} 波`, 60, () => getSurvivedWaves() >= DRUID_ACHV.loneOakWave && druidState().planted === 0],
        ],
    },
    ultimate: {
        name: '化身', icon: 'bearform', hint: '野性化身：變成巨熊橫掃身邊、野獸狂暴',
        use: () => useBearForm(),
    },
};

// fest：這一波的節氣（FESTIVALS 的索引），prevFest：上一波的（稀有祝福、餘韻用）；planted：玩家自己種了幾棵（不含開局那棵）
function newDruidState() {
    return { home: { pos: { x: 0, y: 0 } }, targetable: [], seedT: 0, bearT: 0, swipeT: 0, fest: -1, prevFest: -1, howlT: 0, howlCd: RES_HOWL_EVERY, tauntT: 0, crownT: 0, kingT: 0,
        patches: [], sickles: [], boostWave: -1, evergreen: 0, oakLostThisWave: false, planted: 0, oakSeq: 0, henge: null, greenLive: 0 };
}
function druidState() { return gameState.druid || (gameState.druid = newDruidState()); }

// 這個節氣現在的強度（0 = 沒生效）
function festivalStrength(id) {
    const d = druidState();
    const i = FEST_INDEX[id];
    const active = rareLv('seasons') >= 2 || d.fest === i || (bl('festLinger') && d.prevFest === i);
    if (!active) return 0;
    return (1 + blessVal('festPower')) * (rareLv('seasons') >= 1 ? 2 : 1) * (inHenge() ? HENGE_MULT : 1);
}
function inHenge() {
    const h = druidState().henge, p = gameState.player;
    return !!(h && p && bl('stonehenge') && distanceSq(p.pos, h) <= HENGE_RADIUS * HENGE_RADIUS);
}

function oaks() { return gameState.summons.filter(s => s.isAlive && s instanceof SacredOak); }
// free：開局送的那棵（不算「自己種的」）
function plantOak(level, free = false) {
    const p = gameState.player, d = druidState();
    // 新的樹長在林地裡（最老那棵旁邊，照蜂巢格由內往外找空位）：自動種的時候主角在到處閃，種在腳下會東一棵西一棵。
    // 一棵都沒了才種在主角腳下，那裡就是新的林地
    const home = eldestOak();
    const spot = freeOakSpot(home ? home.anchor : p.pos);
    gameState.summons.push(new SacredOak(spot.x, spot.y, level, p));
    const x = spot.x, y = spot.y;
    gameState.units.SacredOak.count++;
    if (!free) d.planted++;
    spawnParticles(x, y, '#AED581', 18, 80, 0.6, 3);
}
const OAK_SPACING = 34, OAK_SPOT_RINGS = 8;
function freeOakSpot(c) {
    const taken = oaks().map(o => o.anchor), minSq = (OAK_SPACING * 0.85) ** 2;
    const free = (x, y) => taken.every(a => (a.x - x) ** 2 + (a.y - y) ** 2 >= minSq);
    if (free(c.x, c.y)) return { x: c.x, y: c.y };
    // 蜂巢格第 r 圈有 6r 個點：沿六個方向各走 r 步
    const dirs = [[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]];
    for (let r = 1; r <= OAK_SPOT_RINGS; r++) {
        let x = c.x + dirs[4][0] * r * OAK_SPACING, y = c.y + dirs[4][1] * r * OAK_SPACING;
        for (let side = 0; side < 6; side++) {
            for (let k = 0; k < r; k++) {
                if (free(x, y)) return { x, y };
                x += dirs[side][0] * OAK_SPACING; y += dirs[side][1] * OAK_SPACING;
            }
        }
    }
    return { x: c.x, y: c.y };
}
// 野獸離最近的橡樹多遠 → 傷害倍率
function groveMult(pos) {
    let best = Infinity;
    for (const s of gameState.summons) if (s.isAlive && s instanceof SacredOak) best = Math.min(best, distanceSq(pos, s.pos));
    if (best === Infinity) return DRUID.farMin;
    const d = Math.sqrt(best);
    if (d <= DRUID.groveRadius) return 1;
    return Math.max(DRUID.farMin, 1 - (d - DRUID.groveRadius) / DRUID.farFalloff * (1 - DRUID.farMin));
}
function growthRate() {
    const d = druidState();
    return (1 + blessVal('oakGrowth')) * (bl('whiteBull') && d.boostWave === gameState.currentWave ? BLESSINGS.whiteBull.per : 1);
}

function druidWaveStart() {
    const d = druidState(), p = gameState.player;
    d.prevFest = d.fest;
    d.fest = (gameState.currentWave - 1) % FESTIVALS.length;
    const F = FESTIVALS[d.fest];
    spawnFloatText(p.pos.x, p.pos.y - 46, `${F.name}：${F.desc}`, F.color, 14, 2.2, F.icon);
    if (bl('huntMoon')) for (let i = 0; i < HUNT_MOON_PUPS; i++) spawnPup(p.pos, i === 0 ? '狩獵之月' : null);
    if (bl('stonehenge')) {
        d.henge = { x: p.pos.x, y: p.pos.y, t: 0 };
        spawnParticles(p.pos.x, p.pos.y, '#BCAAA4', 26, HENGE_RADIUS * 1.6, 0.7, 4);
        addShake(4);
    }
    if (bl('festRenew')) for (const s of gameState.summons) if (s.isAlive && s instanceof Beast) s.currentHealth = s.maxHealth;
    if (bl('festOffering')) for (const s of oaks()) s.grow(bl('festOffering'));
    for (const s of gameState.summons) if (s instanceof Beast && s.spirited) { s.spirited = false; s.refreshStats(); }
    // 金鐮：每棵第 3 階的橡樹結一顆槲寄生
    if (bl('goldenSickle')) for (const o of oaks()) if (o.stage >= DRUID.maxStage) d.sickles.push({ x: o.pos.x + randomInRange(-24, 24), y: o.pos.y + 20 + randomInRange(0, 12) });
}

// ---------- 每格 ----------
function druidUpdate(dt) {
    const d = druidState(), p = gameState.player;
    if (!p) return;
    let homeOak = null, hd = DRUID.homeRadius * DRUID.homeRadius, hit = false;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof SacredOak)) continue;
        s.attackedT = Math.max(0, (s.attackedT || 0) - dt);
        const dd = distanceSq(s.pos, p.pos);
        if (dd > DRUID.homeRadius * DRUID.homeRadius) continue;
        const underAttack = s.attackedT > 0;
        if ((underAttack && !hit) || (underAttack === hit && dd < hd)) { hd = dd; homeOak = s; hit = underAttack; }
    }
    d.home.pos.x = homeOak ? homeOak.pos.x : p.pos.x;
    d.home.pos.y = homeOak ? homeOak.pos.y : p.pos.y;
    if (d.henge) d.henge.t += dt;
    if (d.bearT > 0) {
        d.bearT -= dt;
        if (d.bearT <= 0) { d.bearT = 0; setHeroImage(p, 'druid'); }
    }
    // 初春：全體回血
    const imbolc = festivalStrength('imbolc');
    if (imbolc > 0 && p.currentHealth < p.maxHealth) p.currentHealth = Math.min(p.maxHealth, p.currentHealth + p.maxHealth * FEST_IMBOLC_HERO * imbolc * dt);
    // 狼嚎：定時全體狼加攻速
    if (rareLv('pack') >= 1) {
        d.howlCd -= dt;
        if (d.howlCd <= 0) { d.howlCd = RES_HOWL_EVERY; d.howlT = RES_HOWL_TIME; spawnFloatText(p.pos.x, p.pos.y - 40, '狼嚎', '#B0BEC5', 13, 1, 'wolfSpeed'); }
    }
    d.howlT = Math.max(0, d.howlT - dt);
    // 狼王：每秒重排一次（照加入順序，前面那幾隻當王）
    d.kingT -= dt;
    if (d.kingT <= 0) {
        d.kingT = 1;
        const wolves = gameState.summons.filter(s => s.isAlive && s instanceof Wolf).sort((a, b) => a.uid - b.uid);
        const kings = rareLv('pack') >= 2 ? Math.floor(wolves.length / RES_KING_EVERY) : 0;
        wolves.forEach((w, i) => { const k = i < kings; if (w.king !== k) { w.king = k; w.refreshStats(); } });
        // 狼母：長到第 3 階的成狼各生一隻小狼（小狼自己不會再生）
        if (bl('wolfMother')) for (const w of wolves) if (w.stage >= DRUID.maxStage && !w.pup && !w.birthed) birthPup(w);
    }
    // 熊皮：熊嘲諷身邊的怪
    d.tauntT -= dt;
    const taunt = rareLv('bear') >= 1 && d.tauntT <= 0;
    if (taunt) d.tauntT = RES_BEARHIDE_EVERY;
    d.crownT -= dt;
    const crown = rareLv('wild') >= 2 && d.crownT <= 0;
    if (crown) d.crownT = RES_CROWN_EVERY;
    const crownDmg = crown ? seedDamage() * RES_CROWN_SHARE : 0;
    const springs = gameState.relics.filter(r => r.kind === 'spring' && !r.done);
    for (const s of gameState.summons) {
        if (!s.isAlive) continue;
        if (imbolc > 0 && (s instanceof Beast || s instanceof SacredOak)) s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * FEST_IMBOLC_BEAST * imbolc * dt);
        if (taunt && s instanceof Bear) monsterGrid.forEachInRadius(s.pos, RES_BEARHIDE_RADIUS, m => { if (m.isAlive && !(m instanceof BossMonster)) { m.tauntBy = s; m.tauntT = RES_BEARHIDE_TIME; } });
        if (s instanceof SacredOak) {
            if (crownDmg) { const rSq = RES_CROWN_RADIUS * RES_CROWN_RADIUS; monsterGrid.forEachInRadius(s.pos, RES_CROWN_RADIUS, m => { if (m.isAlive && distanceSq(m.pos, s.pos) <= rSq) m.takeDamage(crownDmg); }); }
            // 靈泉旁邊的橡樹直接長到第 3 階
            for (const r of springs) if (s.stage < DRUID.maxStage && distanceSq(s.pos, r) <= (RELIC_RADIUS + 60) * (RELIC_RADIUS + 60)) { s.grow(DRUID.maxStage - s.stage); spawnFloatText(s.pos.x, s.pos.y - 30, '神木', '#C5E1A5', 13, 1, 'oakHp'); }
        }
    }
    // 荊棘之地：一片片地刺
    for (let i = d.patches.length - 1; i >= 0; i--) {
        const t = d.patches[i];
        t.life -= dt; t.tick -= dt;
        if (t.tick <= 0) {
            t.tick = RES_THORNPATCH_TICK;
            const rSq = t.r * t.r;
            monsterGrid.forEachInRadius(t, t.r, m => { if (m.isAlive && distanceSq(m.pos, t) <= rSq) m.takeDamage(t.dmg); });
        }
        if (t.life <= 0) d.patches.splice(i, 1);
    }
    // 槲寄生：走過去撿
    for (let i = d.sickles.length - 1; i >= 0; i--) {
        const k = d.sickles[i];
        if (distanceSq(k, p.pos) > SICKLE_PICK_RADIUS * SICKLE_PICK_RADIUS) continue;
        d.sickles.splice(i, 1);
        const heal = Math.round(p.maxHealth * BLESSINGS.goldenSickle.per);
        p.currentHealth = Math.min(p.maxHealth, p.currentHealth + heal);
        gameState.frenzyTimer = Math.max(gameState.frenzyTimer, SICKLE_FRENZY);
        spawnFloatText(p.pos.x, p.pos.y - 30, `槲寄生 +${formatNumberK(heal)}`, '#C5E1A5', 14, 1.2, 'goldenSickle');
        spawnParticles(k.x, k.y, '#FFF59D', 16, 90, 0.6, 3);
        Sfx.play('pick');
    }
}

// ---------- 普攻：荊棘種子；化身時改成拍擊 ----------
function seedDamage() {
    return DRUID.seed.damage * getWaveStatMultiplier(Math.max(1, gameState.currentWave)) * (1 + blessVal('seedPower'));
}
const seedTargets = [];
function druidAttack(p, dt) {
    const d = druidState();
    if (d.bearT > 0) { bearSwipe(p, dt); return; }
    d.seedT -= dt;
    if (d.seedT > 0) return;
    const S = DRUID.seed, rSq = S.range * S.range;
    seedTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, S.range, m => { if (m.isAlive && !m.stealthed) { const dd = distanceSq(m.pos, p.pos); if (dd <= rSq) seedTargets.push({ m, dd }); } });
    if (!seedTargets.length) return;
    seedTargets.sort((a, b) => a.dd - b.dd);
    d.seedT = S.interval;
    const n = 1 + bl('seedCount');
    const dmg = seedDamage(), radius = S.radius * (1 + blessVal('seedRadius'));
    for (let i = 0; i < n; i++) {
        const t = seedTargets[Math.min(i * 2, seedTargets.length - 1)].m;
        gameState.visualEffects.push(new SeedEffect(p.pos, { x: t.pos.x, y: t.pos.y }, dmg, radius));
    }
    Sfx.play('mageBolt');
}
// 種子：一顆帶著小葉子的橡實，發著淡綠光，邊飛邊翻
SHAPE_SPRITES.acorn = {
    len: 12, wid: 12, spin: 1.5, glow: '#9CCC65',
    draw(g) {
        g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#A1887F';
        g.beginPath(); g.ellipse(1, 0, 4.2, 3.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#5D4037';
        g.beginPath(); g.arc(-1.8, 0, 3.6, Math.PI * 0.5, Math.PI * 1.5); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#7CB342';
        g.beginPath(); g.moveTo(-4.8, 0); g.quadraticCurveTo(-6, -4.5, -2, -5.5); g.quadraticCurveTo(-3, -2, -4.8, 0); g.fill(); g.stroke();
        g.strokeStyle = '#D7CCC8'; g.lineWidth = 0.8;
        g.beginPath(); g.arc(1.5, -0.8, 2, -Math.PI * 0.8, -Math.PI * 0.2); g.stroke();
    },
};
class SeedEffect extends TimedEffect {
    constructor(from, to, dmg, radius) {
        super(from, DRUID.seed.flight + 0.35);
        this.from = { ...from }; this.to = to; this.dmg = dmg; this.radius = radius; this.landed = false;
    }
    update(dt) {
        super.update(dt);
        if (this.landed || this.duration - this.life < DRUID.seed.flight) return;
        this.landed = true;
        const S = DRUID.seed, rSq = this.radius * this.radius, rootTime = S.rootTime + blessVal('seedRoot');
        if (this.green) druidState().greenLive--;
        monsterGrid.forEachInRadius(this.to, this.radius, m => {
            if (!m.isAlive || distanceSq(m.pos, this.to) > rSq) return;
            m.takeDamage(this.dmg);
            if (m.isAlive && !(m instanceof BossMonster) && !m.isElite) { m.applySlow(S.root, rootTime); m.rootedUntil = worldTime + rootTime; }
        });
        if (rareLv('wild') >= 1) druidState().patches.push({ x: this.to.x, y: this.to.y, r: this.radius, life: RES_THORNPATCH_TIME, tick: 0, dmg: this.dmg * RES_THORNPATCH_SHARE, spin: Math.random() * Math.PI * 2 });
        spawnParticles(this.to.x, this.to.y, '#9CCC65', 6, 50, 0.4, 2);
    }
    draw(ctx) {
        const t = this.duration - this.life, k = Math.min(1, t / DRUID.seed.flight);
        if (!this.landed) {
            const x = this.from.x + (this.to.x - this.from.x) * k, y = this.from.y + (this.to.y - this.from.y) * k - Math.sin(k * Math.PI) * 40;
            // 落點先冒出一圈淡綠，看得出要落在哪
            ctx.save();
            ctx.globalAlpha = 0.25 + 0.35 * k;
            ctx.strokeStyle = '#9CCC65'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(this.to.x, this.to.y, this.radius * k, this.radius * 0.6 * k, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
            drawShaped('acorn', x, y, 0, this.from.x);
            return;
        }
        // 落地：藤蔓從地面竄出來再縮回去
        const g = 1 - (this.life / 0.35);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - g);
        ctx.strokeStyle = '#7CB342'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2, r = this.radius * (0.4 + 0.6 * Math.min(1, g * 2));
            ctx.beginPath();
            ctx.moveTo(this.to.x, this.to.y);
            ctx.quadraticCurveTo(this.to.x + Math.cos(a + 0.6) * r * 0.6, this.to.y + Math.sin(a + 0.6) * r * 0.6 - 6, this.to.x + Math.cos(a) * r, this.to.y + Math.sin(a) * r * 0.6);
            ctx.stroke();
        }
        ctx.restore();
    }
}

function bearSwipe(p, dt) {
    const d = druidState(), B = DRUID.bearForm;
    d.swipeT -= dt;
    if (d.swipeT > 0) return;
    const rSq = B.radius * B.radius;
    const dmg = B.damage * getWaveStatMultiplier(Math.max(1, gameState.currentWave));
    let any = false;
    monsterGrid.forEachInRadius(p.pos, B.radius, m => {
        if (!m.isAlive || distanceSq(m.pos, p.pos) > rSq) return;
        any = true;
        m.takeDamage(dmg);
        if (!m.isAlive || m instanceof BossMonster) return;
        const dir = normalizeVector({ x: m.pos.x - p.pos.x, y: m.pos.y - p.pos.y });
        m.knockVel = { x: dir.x * B.knock, y: dir.y * B.knock };
    });
    if (!any) return;
    d.swipeT = B.interval;
    const fx = getVisualEffectFromPool(SweepEffect) || new SweepEffect();
    fx.init(p.pos, 0, Math.PI, B.radius, false);
    gameState.visualEffects.push(fx);
    addShake(3);
    Sfx.play('hit');
}

function useBearForm() {
    const d = druidState(), p = gameState.player, B = DRUID.bearForm;
    d.bearT = B.duration + blessVal('bearTime') + classMeta('bearTime');
    d.swipeT = 0;
    setHeroImage(p, 'druid_bearform');
    gameState.frenzyTimer = Math.max(gameState.frenzyTimer, d.bearT);
    spawnParticles(p.pos.x, p.pos.y, '#A1887F', 30, 180, 0.6, 3);
    // 變身：落葉繞著身體捲成一陣旋風往外散，同時一聲咆哮震開兩圈
    addWorldFx({ kind: 'leaves', x: p.pos.x, y: p.pos.y, r: B.radius * 1.6, count: BEAR_LEAVES, spin: Math.PI * 3, seed: Math.random() * 6, life: 0.9 });
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 20, r1: B.radius * 2.2, life: 0.6, color: '#8D6E63', width: 10 });
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 10, r1: B.radius * 1.4, life: 0.45, color: '#C5E1A5', width: 5, delay: 0.12 });
    spawnFloatText(p.pos.x, p.pos.y - 40, '野性化身！', '#FFCC80', 18, 1.2, 'bearform');
    addShake(7);
    Sfx.play('boss');
    gameState.ultCooldown = B.cooldown;
    gameState.run.novas++;
    stats().novas++;
    return true;
}

// ---------- 畫面：節氣圖示貼在血條旁、荊棘地、槲寄生 ----------
function drawDruidHud(ctx, p) {
    const d = druidState();
    if (d.fest < 0) return;
    const icon = getIconImage(FESTIVALS[d.fest].icon);
    if (!icon) return;
    const s = 14, x = p.pos.x + 22, y = p.pos.y + p.imageHeight * 0.5 - 4;
    ctx.drawImage(icon, x, y, s, s);
}
// 荊棘之地、荊棘之冠：一叢叢帶刺的藤從土裡竄出來。一叢先畫進小畫布，地上擺好幾叢（大小、左右翻不同）。
// 畫在地面那一層：怪踩在荊棘上，不會被一片藤蓋住。
// 藤是偏木頭的橄欖綠、尾巴捲成鉤，刺是大顆的米白色彎刺（同「荒野」流派圖示的荊棘冠），不然遠看像一叢草
// 下面的座標畫在 30×28 的格子裡（根在 15, 25），畫布四周多留 BRAMBLE_PAD，刺尖才不會被切掉
const BRAMBLE_PAD = 2, BRAMBLE_W = 30 + BRAMBLE_PAD * 2, BRAMBLE_H = 28 + BRAMBLE_PAD * 2, BRAMBLE_BASE_Y = 25 + BRAMBLE_PAD, BRAMBLE_RES = 3;
const BRAMBLE_VINE = '#6b7d2c', BRAMBLE_VINE_DARK = '#4a5a1e', BRAMBLE_VINE_LIGHT = '#a9bb55', BRAMBLE_THORN = '#f1ead6', BRAMBLE_SOIL = '#3b2a20', BRAMBLE_CLOD = '#5d4037';
// 每條藤是幾段貝茲曲線（根 → 尖）；thorns：[第幾段, 位置 0～1, 長在哪一側 ±1]；tipThorn：尖端再戳一根刺（不捲的那條）
const BRAMBLE_VINES = [
    { segs: [[[13, 25], [12, 18], [3, 19], [4, 11]], [[4, 11], [5, 4], [11, 3], [11, 8]]], thorns: [[0, 0.35, -1], [0, 0.72, -1], [1, 0.35, -1], [0, 0.55, 1]] },
    { segs: [[[17, 25], [19, 18], [28, 18], [26, 10]], [[26, 10], [25, 4], [19, 4], [20, 9]]], thorns: [[0, 0.35, 1], [0, 0.72, 1], [1, 0.35, 1], [0, 0.55, -1]] },
    { segs: [[[15, 25], [15, 18], [12, 13], [15, 8]], [[15, 8], [17, 5], [16, 3], [15, 2]]], thorns: [[0, 0.3, 1], [0, 0.6, -1], [0, 0.9, 1]], tipThorn: true },
];
let brambleSprite = null;
function bezierAt(P, t) {
    const u = 1 - t;
    const x = u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0];
    const y = u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1];
    const dx = 3 * u * u * (P[1][0] - P[0][0]) + 6 * u * t * (P[2][0] - P[1][0]) + 3 * t * t * (P[3][0] - P[2][0]);
    const dy = 3 * u * u * (P[1][1] - P[0][1]) + 6 * u * t * (P[2][1] - P[1][1]) + 3 * t * t * (P[3][1] - P[2][1]);
    const len = Math.hypot(dx, dy) || 1;
    return { x, y, tx: dx / len, ty: dy / len };
}
// 一根彎刺：底部貼在藤上（沿著藤的方向 ±half），尖端往外、往藤的尖端那邊勾
function brambleThorn(g, x, y, tx, ty, nx, ny, len, half) {
    const px = x + nx * len + tx * len * 0.55, py = y + ny * len + ty * len * 0.55;
    g.beginPath();
    g.moveTo(x - tx * half, y - ty * half);
    g.quadraticCurveTo(x + nx * len * 0.6 - tx * half * 0.2, y + ny * len * 0.6 - ty * half * 0.2, px, py);
    g.quadraticCurveTo(x + nx * len * 0.3 + tx * half, y + ny * len * 0.3 + ty * half, x + tx * half, y + ty * half);
    g.closePath();
    g.fillStyle = BRAMBLE_THORN; g.fill(); g.lineWidth = 1.1; g.stroke();
}
function getBrambleSprite() {
    if (brambleSprite) return brambleSprite;
    const c = document.createElement('canvas');
    c.width = BRAMBLE_W * BRAMBLE_RES; c.height = BRAMBLE_H * BRAMBLE_RES;
    const g = c.getContext('2d');
    g.scale(BRAMBLE_RES, BRAMBLE_RES);
    g.translate(BRAMBLE_PAD, BRAMBLE_PAD);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = ICON_OUTLINE;
    // 被頂開的土：一塊深色土堆＋幾顆土塊
    g.lineWidth = 1.2;
    g.fillStyle = BRAMBLE_SOIL;
    g.beginPath(); g.ellipse(15, 25, 9, 2.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = BRAMBLE_CLOD;
    for (const [x, y] of [[8.5, 24.6], [21.5, 25], [12.5, 26.4]]) { g.beginPath(); g.ellipse(x, y, 1.7, 1.1, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    for (const v of BRAMBLE_VINES) {
        const trace = () => {
            g.beginPath(); g.moveTo(v.segs[0][0][0], v.segs[0][0][1]);
            for (const P of v.segs) g.bezierCurveTo(P[1][0], P[1][1], P[2][0], P[2][1], P[3][0], P[3][1]);
        };
        // 描邊 → 暗面 → 本色（往亮的那邊偏一點）→ 一道亮線：藤看起來是圓的
        trace(); g.lineWidth = 4.8; g.strokeStyle = ICON_OUTLINE; g.stroke();
        trace(); g.lineWidth = 3.2; g.strokeStyle = BRAMBLE_VINE_DARK; g.stroke();
        g.save(); g.translate(-0.4, -0.2); trace(); g.lineWidth = 2.2; g.strokeStyle = BRAMBLE_VINE; g.stroke(); g.restore();
        g.save(); g.translate(-0.8, -0.4); trace(); g.lineWidth = 0.7; g.strokeStyle = BRAMBLE_VINE_LIGHT; g.stroke(); g.restore();
        g.strokeStyle = ICON_OUTLINE;
        // 刺畫在藤上面：底部壓著藤的邊，看起來是從藤上長出來的
        for (const [seg, t, side] of v.thorns) {
            const q = bezierAt(v.segs[seg], t);
            brambleThorn(g, q.x + -q.ty * side * 1.2, q.y + q.tx * side * 1.2, q.tx, q.ty, -q.ty * side, q.tx * side, 3.8, 1.6);
        }
        if (v.tipThorn) {
            const e = bezierAt(v.segs[v.segs.length - 1], 1);
            brambleThorn(g, e.x, e.y, -e.ty, e.tx, e.tx, e.ty, 3.2, 1.5);
        }
    }
    brambleSprite = c;
    return c;
}
function drawBramble(ctx, img, x, y, sx, sy) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(sx, sy);
    ctx.drawImage(img, -BRAMBLE_W / 2, -BRAMBLE_BASE_Y, BRAMBLE_W, BRAMBLE_H);
    ctx.restore();
}
// 荊棘之地每片擺幾叢：[離中心多遠（× 半徑）, 角度, 大小]，中間一叢大的、外圍一圈
const THORN_CLUMPS = [[0, 0, 1.35], [0.72, 0, 1.05], [0.72, 1.26, 0.95], [0.72, 2.51, 1.1], [0.72, 3.77, 0.95], [0.72, 5.03, 1.05]];
// 冒出來的時間、最後縮回土裡的時間；每刺一下（傷害那一格）藤往上竄多少
const THORN_GROW_TIME = 0.18, THORN_SINK_TIME = 0.45, THORN_STAB = 0.14, THORN_STAB_TIME = 0.1;
function drawThornPatches(ctx, patches) {
    const img = getBrambleSprite();
    for (const t of patches) {
        if (!inView(t)) continue;
        const age = RES_THORNPATCH_TIME - t.life;
        const k = Math.min(1, age / THORN_GROW_TIME);
        // 往上竄的時候衝過頭一點再落回來
        const grow = 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
        const sink = Math.max(0, Math.min(1, t.life / THORN_SINK_TIME));
        const stab = 1 + THORN_STAB * Math.max(0, Math.min(1, (t.tick - (RES_THORNPATCH_TICK - THORN_STAB_TIME)) / THORN_STAB_TIME));
        ctx.save();
        ctx.globalAlpha = 0.3 * sink;
        ctx.fillStyle = ICON_OUTLINE;
        ctx.beginPath(); ctx.ellipse(t.x, t.y, t.r, t.r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = Math.min(1, sink * 1.5);
        const spin = t.spin || 0;
        const clumps = THORN_CLUMPS.map(([dist, a, s], i) => ({ x: t.x + Math.cos(a + spin) * dist * t.r, y: t.y + Math.sin(a + spin) * dist * t.r * 0.55, s, flip: i % 2 ? -1 : 1 }));
        clumps.sort((a, b) => a.y - b.y);
        for (const c of clumps) drawBramble(ctx, img, c.x, c.y, c.s * c.flip, c.s * grow * sink * stab);
        ctx.restore();
    }
}
// 荊棘之冠：每棵橡樹腳下圍一圈小荊棘，輕輕晃
const CROWN_CLUMPS = 10, CROWN_CLUMP_SCALE = 0.8;
function drawThornCrowns(ctx) {
    const img = getBrambleSprite();
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof SacredOak) || !inView(s.pos)) continue;
        const cy = s.pos.y + 10;
        for (let i = 0; i < CROWN_CLUMPS; i++) {
            const a = i / CROWN_CLUMPS * Math.PI * 2;
            const sway = 1 + 0.07 * Math.sin(worldTime * 3 + i * 1.7);
            drawBramble(ctx, img, s.pos.x + Math.cos(a) * RES_CROWN_RADIUS, cy + Math.sin(a) * RES_CROWN_RADIUS * 0.5, CROWN_CLUMP_SCALE * (i % 2 ? -1 : 1), CROWN_CLUMP_SCALE * sway);
        }
    }
}
function drawDruidGround(ctx) {
    const d = druidState();
    if (rareLv('wild') >= 2) drawThornCrowns(ctx);
    if (d.patches.length) drawThornPatches(ctx, d.patches);
}
function drawDruidWorld(ctx) {
    const d = druidState();
    drawGroveBears(ctx);
    const mist = getIconImage('goldenSickle');
    for (const k of d.sickles) {
        if (!inView(k) || !mist) continue;
        const bob = Math.sin(worldTime * 4 + k.x) * 2;
        ctx.drawImage(getGlowSprite('#FFF59D'), k.x - 16, k.y - 16 + bob, 32, 32);
        ctx.drawImage(mist, k.x - 9, k.y - 9 + bob, 18, 18);
    }
}

// ---------- 傳說「狼母」：成狼生小狼 ----------
function birthPup(w) {
    w.birthed = true;
    spawnPup(w.pos, '狼母');
}
// 一隻不佔林地的小狼（狼母、狩獵之月）
function spawnPup(at, label) {
    const p = gameState.player;
    const pup = new Wolf(at.x + randomInRange(-10, 10), at.y + randomInRange(4, 12), gameState.units.Wolf.level, p);
    pup.pup = true;
    pup.refreshStats();
    pup.currentHealth = pup.maxHealth;
    gameState.summons.push(pup);
    spawnParticles(pup.pos.x, pup.pos.y, PUP_TINT, 10, 50, 0.5, 3);
    spawnParticles(pup.pos.x, pup.pos.y, '#C5E1A5', 8, 40, 0.6, 2);
    addWorldFx({ kind: 'ring', x: pup.pos.x, y: pup.pos.y, r0: 6, r1: 34, life: 0.45, color: '#C5E1A5', width: 4 });
    if (inView(pup.pos) && label) spawnFloatText(pup.pos.x, pup.pos.y - 22, label, '#ECEFF1', 12, 1.0, label === '狼母' ? 'wolfMother' : 'huntMoon');
}

// ---------- 傳說「綠人」：被纏住的怪倒下，種子往旁邊迸 ----------
function greenManBurst(m) {
    const d = druidState();
    if (d.greenLive >= GREEN_MAN_MAX_LIVE) return;
    const near = [], rSq = GREEN_MAN_REACH * GREEN_MAN_REACH;
    monsterGrid.forEachInRadius(m.pos, GREEN_MAN_REACH, o => { if (o !== m && o.isAlive && !o.stealthed && distanceSq(o.pos, m.pos) <= rSq) near.push(o); });
    near.sort((a, b) => distanceSq(a.pos, m.pos) - distanceSq(b.pos, m.pos));
    const dmg = seedDamage() * GREEN_MAN_SHARE, radius = DRUID.seed.radius * (1 + blessVal('seedRadius'));
    for (let i = 0; i < GREEN_MAN_SEEDS && d.greenLive < GREEN_MAN_MAX_LIVE; i++) {
        const a = Math.random() * Math.PI * 2;
        const to = near[i] ? { x: near[i].pos.x, y: near[i].pos.y } : { x: m.pos.x + Math.cos(a) * GREEN_MAN_REACH * 0.6, y: m.pos.y + Math.sin(a) * GREEN_MAN_REACH * 0.6 };
        const fx = new SeedEffect(m.pos, to, dmg, radius);
        fx.green = true;
        d.greenLive++;
        gameState.visualEffects.push(fx);
    }
    if (inView(m.pos)) gameState.visualEffects.push(new GreenBurstEffect(m.pos));
}
// 倒下的地方冒出一株兩片葉的新芽，一圈葉子往外翻飛
const LEAF_GREEN = '#7CB342', LEAF_LIGHT = '#C5E1A5', GREEN_BURST_LEAVES = 7;
function drawLeaf(ctx, x, y, a, s) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    ctx.beginPath(); ctx.moveTo(-5, 0); ctx.quadraticCurveTo(0, -4.5, 5, 0); ctx.quadraticCurveTo(0, 4.5, -5, 0); ctx.closePath();
    ctx.fillStyle = LEAF_GREEN; ctx.fill();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2 / s; ctx.stroke();
    ctx.strokeStyle = LEAF_LIGHT; ctx.lineWidth = 0.8 / s;
    ctx.beginPath(); ctx.moveTo(-3.5, 0); ctx.lineTo(3.5, 0); ctx.stroke();
    ctx.restore();
}
class GreenBurstEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, 0.6); this.spin = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / 0.2);
        ctx.drawImage(getGlowSprite(LEAF_LIGHT), x - 26, y - 26, 52, 52);
        // 新芽：莖往上長，頂端兩片葉子張開
        const h = 18 * Math.min(1, k * 3);
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 6 - h); ctx.stroke();
        ctx.strokeStyle = '#558B2F'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 6 - h); ctx.stroke();
        const open = Math.min(1, k * 3);
        drawLeaf(ctx, x - 8 * open, y + 6 - h, -0.5, 1.6 * open + 0.1);
        drawLeaf(ctx, x + 8 * open, y + 6 - h, Math.PI + 0.5, 1.6 * open + 0.1);
        // 往外翻飛的葉子
        for (let i = 0; i < GREEN_BURST_LEAVES; i++) {
            const a = this.spin + i * Math.PI * 2 / GREEN_BURST_LEAVES, r = 10 + 40 * k;
            drawLeaf(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7 - 8 * Math.sin(k * Math.PI), a + k * 6, 1.4);
        }
        ctx.restore();
    }
}

// 撲咬：咬新目標那一下冒的火花（我方特效不用紅，見專案 CLAUDE.md）
const WOLF_POUNCE_COLOR = '#FFE0B2';
// 熊爪橫掃：目標身上劃過三道爪痕，往熊面向的方向一道接一道
const CLAW_LIGHT = '#FFF3E0', CLAW_MID = '#BCAAA4';
class BearSwipeEffect extends TimedEffect {
    constructor(pos, facing) { super({ x: pos.x, y: pos.y }, 0.32); this.dir = facing >= 0 ? 1 : -1; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const t = Math.min(1, Math.max(0, (k - i * 0.12) / 0.45));
            if (t <= 0) continue;
            const off = (i - 1) * 10, a0 = -0.9, a1 = a0 + 1.8 * t;
            ctx.globalAlpha = Math.min(1, this.life / 0.12);
            ctx.beginPath();
            ctx.ellipse(x - this.dir * 8, y + off, 30, 18, 0, this.dir > 0 ? a0 : Math.PI - a1, this.dir > 0 ? a1 : Math.PI - a0);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 8; ctx.stroke();
            ctx.strokeStyle = CLAW_MID; ctx.lineWidth = 5; ctx.stroke();
            ctx.strokeStyle = CLAW_LIGHT; ctx.lineWidth = 2; ctx.stroke();
        }
        ctx.restore();
    }
}
// 傳說「震地」：熊腳下一圈土黃色的震波往外推，地面裂出幾道縫，碎石往外噴
const QUAKE_DUST = '#A1887F', QUAKE_LIGHT = '#D7CCC8', QUAKE_CRACKS = 7;
// 震波環貼著地面畫成扁的（上下只有左右的 QUAKE_FLAT 倍）
const QUAKE_TIME = 0.55, QUAKE_EASE = 2, QUAKE_FLAT = 0.6;
// 扁環擴到這隻怪那裡要幾秒：上下方向的怪要等環長得更大才碰到
function quakeReach(m, c, R) {
    const dx = m.pos.x - c.x, dy = (m.pos.y - c.y) / QUAKE_FLAT;
    return ringReach(Math.hypot(dx, dy), R, QUAKE_TIME, QUAKE_EASE);
}
class BearQuakeEffect extends TimedEffect {
    constructor(pos, radius) {
        super({ x: pos.x, y: pos.y + 6 }, QUAKE_TIME);
        this.radius = radius;
        this.cracks = Array.from({ length: QUAKE_CRACKS }, (_, i) => ({ a: i / QUAKE_CRACKS * Math.PI * 2 + Math.random() * 0.4, len: 0.6 + Math.random() * 0.35, bend: (Math.random() - 0.5) * 0.5 }));
        spawnParticles(pos.x, pos.y + 6, QUAKE_DUST, 14, 120, 0.5, 3);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.radius, fade = 1 - k;
        ctx.save();
        // 地上的裂縫：先竄出去、再淡掉
        ctx.lineCap = 'round';
        const reach = Math.min(1, k * 3);
        for (const c of this.cracks) {
            const r = R * c.len * reach, mx = Math.cos(c.a + c.bend) * r * 0.5, my = Math.sin(c.a + c.bend) * r * 0.5 * 0.6;
            ctx.globalAlpha = fade;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + mx, y + my); ctx.lineTo(x + Math.cos(c.a) * r, y + Math.sin(c.a) * r * 0.6);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.5; ctx.stroke();
            ctx.strokeStyle = '#5D4037'; ctx.lineWidth = 1.6; ctx.stroke();
        }
        // 震波：扁的土黃色環（貼著地面）
        const r = R * (1 - Math.pow(1 - k, QUAKE_EASE));
        ctx.globalAlpha = 0.85 * fade;
        ctx.beginPath(); ctx.ellipse(x, y, r, r * QUAKE_FLAT, 0, 0, Math.PI * 2);
        ctx.strokeStyle = QUAKE_DUST; ctx.lineWidth = 10 * fade + 2; ctx.stroke();
        ctx.strokeStyle = QUAKE_LIGHT; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.restore();
    }
}

// ---------- 傳說「巨石陣」：換節氣時腳下立起一圈巨石 ----------
// 畫在地面那一層（人、怪站在石頭前面會擋住石頭）。站在圈裡時石頭與地上的圈泛金光
const HENGE_GOLD = '#FFE082', HENGE_STONE = '#8E8A84', HENGE_STONE_DARK = '#6E6A65', HENGE_STONE_LIGHT = '#B5B0A8', HENGE_CRACK = '#4E4A46', HENGE_MOSS = '#689F38';
const HENGE_STONE_W = 15, HENGE_STONE_H = 30;
const HENGE_SHAPES = [
    { w: 1, h: 1, lean: 0, bump: 1, chip: 2, crack: 3 }, { w: 0.85, h: 0.8, lean: 1.5, bump: -1, chip: 0, crack: -2 },
    { w: 1.1, h: 1.1, lean: -1, bump: 2, chip: 3, crack: 1 }, { w: 0.9, h: 0.9, lean: 0.5, bump: 0, chip: 1, crack: -3 },
];
function drawStonehenge(ctx) {
    const h = druidState().henge;
    if (!h || !bl('stonehenge')) return;
    const rise = Math.min(1, h.t / HENGE_RISE), inside = inHenge(), pulse = 0.5 + 0.5 * Math.sin(worldTime * 4);
    ctx.save();
    ctx.globalAlpha = inside ? 0.55 + 0.25 * pulse : 0.3;
    ctx.strokeStyle = HENGE_GOLD; ctx.lineWidth = inside ? 4 : 2.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(h.x, h.y, HENGE_RADIUS, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    if (inside) {
        ctx.globalAlpha = 0.12 + 0.06 * pulse;
        ctx.fillStyle = HENGE_GOLD;
        ctx.beginPath(); ctx.arc(h.x, h.y, HENGE_RADIUS, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const stones = [];
    for (let i = 0; i < HENGE_STONES; i++) { const a = i * Math.PI * 2 / HENGE_STONES; stones.push({ i, x: h.x + Math.cos(a) * HENGE_RADIUS, y: h.y + Math.sin(a) * HENGE_RADIUS }); }
    stones.sort((a, b) => a.y - b.y);
    for (const s of stones) {
        // 每塊石頭高矮、歪斜、輪廓的凹凸都不一樣（照編號固定，不會每格亂跳）
        const v = HENGE_SHAPES[s.i % HENGE_SHAPES.length], w = HENGE_STONE_W * v.w, sh = HENGE_STONE_H * v.h * rise;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath(); ctx.ellipse(s.x, s.y + 2, w * 0.75, 3.5, 0, 0, Math.PI * 2); ctx.fill();
        if (sh < 2) continue;
        const L = s.x - w / 2, R = s.x + w / 2, top = s.y - sh, tl = s.x - w * 0.38 + v.lean, tr = s.x + w * 0.4 + v.lean;
        const outline = () => {
            ctx.beginPath();
            ctx.moveTo(L, s.y); ctx.lineTo(L + v.bump, s.y - sh * 0.45); ctx.lineTo(tl, top + 3);
            ctx.lineTo(s.x + v.lean - 1, top); ctx.lineTo(tr, top + 2 + v.chip); ctx.lineTo(R - v.bump * 0.5, s.y - sh * 0.55); ctx.lineTo(R, s.y); ctx.closePath();
        };
        outline(); ctx.fillStyle = HENGE_STONE; ctx.fill();
        // 右半暗面、左緣亮面
        ctx.save(); outline(); ctx.clip();
        ctx.fillStyle = HENGE_STONE_DARK; ctx.fillRect(s.x + w * 0.08 + v.lean * 0.5, top - 2, w, sh + 4);
        ctx.fillStyle = HENGE_STONE_LIGHT; ctx.fillRect(L, top - 2, w * 0.22, sh + 4);
        ctx.restore();
        outline(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.stroke();
        // 裂紋
        ctx.strokeStyle = HENGE_CRACK; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(s.x + v.crack, top + sh * 0.2); ctx.lineTo(s.x + v.crack - 2, top + sh * 0.38); ctx.lineTo(s.x + v.crack + 1, top + sh * 0.5); ctx.stroke();
        // 底部一撮青苔
        ctx.fillStyle = HENGE_MOSS;
        ctx.beginPath(); ctx.ellipse(s.x - w * 0.12, s.y - 2, w * 0.4, 2.6, 0, 0, Math.PI * 2); ctx.fill();
        // 刻在石上的符紋：站在圈裡時亮成金色
        ctx.strokeStyle = inside ? HENGE_GOLD : HENGE_CRACK; ctx.lineWidth = inside ? 2 : 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x - 1, top + sh * 0.55); ctx.lineTo(s.x - 1, top + sh * 0.85);
        ctx.moveTo(s.x - 4, top + sh * 0.6); ctx.lineTo(s.x - 1, top + sh * 0.7); ctx.lineTo(s.x + 2, top + sh * 0.6);
        ctx.stroke();
    }
    ctx.restore();
}

// ---------- 雙流派「熊之林」：站在橡樹旁的熊比較硬 ----------
function bearInGrove(b) {
    if (!bl('groveBears')) return false;
    const rSq = GROVE_BEAR_RADIUS * GROVE_BEAR_RADIUS;
    for (const s of gameState.summons) if (s.isAlive && s instanceof SacredOak && distanceSq(s.pos, b.pos) <= rSq) return true;
    return false;
}
// 受到庇護的熊腳下一圈繞著轉的葉子
function drawGroveBears(ctx) {
    if (!bl('groveBears')) return;
    for (const b of gameState.summons) {
        if (!b.isAlive || !(b instanceof Bear) || !inView(b.pos) || !bearInGrove(b)) continue;
        const y = b.pos.y + b.imageHeight * 0.3, r = b.radius * 1.6;
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = LEAF_GREEN; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(b.pos.x, y, r, r * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        for (let i = 0; i < 4; i++) { const a = worldTime * 2 + i * Math.PI / 2; drawLeaf(ctx, b.pos.x + Math.cos(a) * r, y + Math.sin(a) * r * 0.4, a + Math.PI / 2, 0.9); }
        ctx.restore();
    }
}
// ---------- 雙流派「荊棘狼」：狼咬到的怪被藤蔓纏住 ----------
function thornSnare(m) {
    if (!m.isAlive) return;
    const fresh = !(m.rootedUntil > worldTime);
    m.applySlow(DRUID.seed.root, THORN_WOLF_ROOT);
    m.rootedUntil = Math.max(m.rootedUntil || 0, worldTime + THORN_WOLF_ROOT);
    if (fresh && inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new VineSnareEffect(m));
}
// 幾條藤從怪腳下竄起、纏上牠的腳（跟著怪走），時間到縮回去
class VineSnareEffect extends TimedEffect {
    constructor(m) { super(m.pos, THORN_WOLF_ROOT); this.m = m; }
    draw(ctx) {
        const m = this.m, k = 1 - this.life / this.duration, grow = Math.min(1, k * 4), x = m.pos.x, y = m.pos.y + m.radius * 0.6;
        ctx.save();
        ctx.globalAlpha = k < 0.75 ? 1 : (1 - k) / 0.25;
        ctx.lineCap = 'round';
        for (const [col, lw] of [[SHAPE_OUTLINE, 4.5], ['#7CB342', 2.4]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            for (let i = 0; i < 4; i++) {
                const s = i < 2 ? -1 : 1, ox = s * (5 + (i % 2) * 6), h = (10 + (i % 2) * 6) * grow;
                ctx.beginPath(); ctx.moveTo(x + ox * 1.4, y + 2); ctx.quadraticCurveTo(x + ox * 1.6, y - h * 0.5, x + ox * 0.3, y - h); ctx.stroke();
            }
        }
        ctx.fillStyle = '#C5E1A5'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + s * 9, y - 7 * grow); ctx.lineTo(x + s * 12, y - 10 * grow); ctx.lineTo(x + s * 8, y - 11 * grow); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}

// ---------- 橡樹 ----------
class SacredOak extends SummonUnit {
    constructor(x, y, level, p) {
        super(x, y, CONFIG.sacredOak, level, p);
        // seq：種下的順序（世界樹認「最老的那棵」、樹人錯開找目標的格數）
        this.seq = ++druidState().oakSeq;
        this.anchor = { x, y };
        this.age = 0;
        this.stage = 0;
        this.thornT = 0;
        this.syncStage();
        this.currentHealth = this.maxHealth;
    }
    grow(stages) {
        this.age = Math.min(DRUID.maxStage * DRUID.growEvery, (this.stage + stages) * DRUID.growEvery);
        this.syncStage();
    }
    syncStage() {
        const s = Math.min(DRUID.maxStage, Math.floor(this.age / DRUID.growEvery));
        if (s === this.stage && this._synced) return;
        const up = s > this.stage;
        this.stage = s;
        this._synced = true;
        this.refreshStats();
        if (up && gameState.player) spawnParticles(this.pos.x, this.pos.y - 10, '#C5E1A5', 14, 70, 0.6, 3);
    }
    get treant() { return rareLv('grove') >= 2 && this.stage >= DRUID.maxStage; }
    computeStats() {
        super.computeStats();
        const k = 1 + (this.stage || 0) * DRUID.stageBonus;
        this.maxHealth = Math.round(this.maxHealth * k * (1 + blessVal('oakHp')));
        this.attack = this.config.treantAttack * (1 + this.level * this.config.upgradeBonus) * k;
        // 樹苗小、長大才高聳；樹人換成會走的那張圖
        this.drawScale = 0.55 + 0.17 * (this.stage || 0);
        const img = images[this.treant ? 'druid_treant' : 'sacred_oak'];
        if (img && this.image !== img) { this.image = img; this.imageHeight = this.imageWidth * img.naturalHeight / img.naturalWidth; this._spriteW = null; this._flashSprites = null; }
    }
    update(dt) {
        if (!this.isAlive) return;
        this.tickFlash(dt);
        const before = this.stage;
        this.age += dt * growthRate();
        if (Math.floor(this.age / DRUID.growEvery) !== before && before < DRUID.maxStage) this.syncStage();
        // 祝福「樹蔭」：身邊的野獸回血
        const heal = blessVal('oakHeal');
        if (heal > 0) {
            const rSq = OAK_HEAL_RADIUS * OAK_HEAL_RADIUS;
            summonGrid.forEachInRadius(this.pos, OAK_HEAL_RADIUS, s => { if (s.isAlive && s instanceof Beast && distanceSq(s.pos, this.pos) <= rSq) s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * heal * dt); });
        }
        if (!this.treant) { this.pos.x = this.anchor.x; this.pos.y = this.anchor.y; return; }
        // 樹人：在自己的根附近找怪打，追太遠就走回去
        if (this.attackCooldown > 0) this.attackCooldown -= dt * (gameState.frenzyTimer > 0 ? CONFIG.nova.frenzyAttackRate : 1);
        if (this.target && (!this.target.isAlive || distanceSq(this.target.pos, this.anchor) > RES_TREANT_LEASH * RES_TREANT_LEASH)) this.target = null;
        if (!this.target && (frameNo + this.seq) % TARGET_SEARCH_FRAMES === 0) {
            const m = monsterGrid.nearestShared(this.anchor, RES_TREANT_LEASH);
            this.target = m && m.isAlive ? m : null;
        }
        const goal = this.target ? this.target.pos : this.anchor;
        const dx = goal.x - this.pos.x, dy = goal.y - this.pos.y, dist = Math.hypot(dx, dy);
        const stop = this.target ? this.attackRange * 0.8 : 4;
        if (dist > stop) {
            const step = Math.min(dist - stop, this.moveSpeed * dt);
            this.pos.x += dx / dist * step; this.pos.y += dy / dist * step;
            if (Math.abs(dx) > 0.5) this.facingDirection = dx > 0 ? 1 : -1;
        }
        if (this.target && this.attackCooldown <= 0 && distanceSq(this.pos, this.target.pos) <= this.attackRangeSq) {
            this.target.takeDamage(this.attack);
            this.attackCooldown = 1 / this.attackSpeed;
            const fx = getVisualEffectFromPool(SlashEffect);
            if (fx) { fx.init(this.pos, this.target.pos); gameState.visualEffects.push(fx); }
        }
    }
    takeDamage(amount, source = null) {
        if (!this.isAlive) return;
        const k = rareLv('grove') >= 1 ? RES_ROOTS_TAKEN : 1;
        this.attackedT = DRUID.attackedTime;
        // 世界樹：最老的那棵不會死，在德魯伊腳邊重新長成樹苗（原地不死的話，怪會圍著它啃到這一波永遠打不完）
        if (bl('yggdrasil') && this.currentHealth - amount * k <= 0 && this === eldestOak() && gameState.player) {
            spawnParticles(this.pos.x, this.pos.y, '#C5E1A5', 20, 90, 0.7, 3);
            const p = gameState.player;
            this.anchor = { x: p.pos.x, y: p.pos.y }; this.pos.x = p.pos.x; this.pos.y = p.pos.y;
            this.age = 0; this.syncStage(); this.currentHealth = this.maxHealth;
            this.target = null;
            spawnFloatText(this.pos.x, this.pos.y - 30, '世界樹', '#C5E1A5', 13, 1.2, 'yggdrasil');
            return;
        }
        super.takeDamage(amount * k);
    }
    die() {
        if (!this.isAlive) return;
        this.isAlive = false;
        gameState.units.SacredOak.count--;
        druidState().oakLostThisWave = true;
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#8D6E63', 16, 80, 0.6, 3);
        updateUI();
    }
}
export function eldestOak() {
    let best = null;
    for (const s of gameState.summons) if (s.isAlive && s instanceof SacredOak && (!best || s.seq < best.seq)) best = s;
    return best;
}

// ---------- 野獸 ----------
let beastSeq = 0;
class Beast extends SummonUnit {
    constructor(x, y, config, level, p) {
        // 跟隨、回防、傳送都以「家」為準（見 DRUID.homeRadius）
        super(x, y, config, level, druidState().home);
        this.uid = ++beastSeq;
        this.age = 0;
        this.stage = 0;
        this.slamT = BEAR_SLAM_EVERY;
        this.lastTarget = null;
    }
    grow(stages) {
        this.age = Math.min(DRUID.maxStage * DRUID.growEvery, ((this.stage || 0) + stages) * DRUID.growEvery);
        this.syncStage();
    }
    syncStage() {
        const s = Math.min(DRUID.maxStage, Math.floor(this.age / DRUID.growEvery));
        if (s === this.stage) return;
        this.stage = s;
        this.refreshStats();
    }
    computeStats() {
        super.computeStats();
        const type = this.config.type;
        const k = (1 + (this.stage || 0) * DRUID.stageBonus) * (this.king ? RES_KING_MULT : 1);
        this.maxHealth = Math.round(this.maxHealth * k * (type === 'Bear' ? 1 + blessVal('bearHide') : 1));
        this.attack *= k * (type === 'Wolf' ? 1 + blessVal('wolfFang') : 1 + blessVal('bearMaul'));
        if (type === 'Wolf') {
            const sp = 1 + blessVal('wolfSpeed');
            this.moveSpeed *= sp;
            this.attackSpeed *= sp;
        }
        this.drawScale = (0.85 + 0.08 * (this.stage || 0)) * (this.king ? RES_KING_SCALE : 1) * (this.pup ? PUP_SCALE : 1);
        if (this.pup) { this.tint = PUP_TINT; this.tintStrength = PUP_TINT_STRENGTH; }
        if (this.king) { this.tint = '#FFD54F'; this.tintStrength = 0.35; }
        if (this.spirited) { this.tint = '#B388FF'; this.tintStrength = 0.5; }
    }
    update(dt, monsters, summons, player) {
        if (!this.isAlive) return;
        if (this.stage < DRUID.maxStage) {
            const before = Math.floor(this.age / DRUID.growEvery);
            this.age += dt * growthRate();
            if (Math.floor(this.age / DRUID.growEvery) !== before) this.syncStage();
        }
        super.update(dt, monsters, summons, player);
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const d = druidState(), type = this.config.type;
        let dmg = this.attack * groveMult(this.pos) * (1 + festivalStrength('beltane') * FEST_BELTANE_DMG);
        if (type === 'Wolf') {
            let pack = 0;
            if (bl('packHunt')) summonGrid.forEachInRadius(this.pos, 60, s => { if (s !== this && s.isAlive && s instanceof Wolf) pack++; });
            dmg *= 1 + pack * blessVal('packHunt');
            if (bl('wolfPounce') && t !== this.lastTarget) {
                dmg *= 1 + blessVal('wolfPounce');
                if (inView(t.pos)) spawnParticles(t.pos.x, t.pos.y, WOLF_POUNCE_COLOR, 6, 80, 0.3, 2);
            }
            if (bl('thornWolves') && !(t instanceof BossMonster) && !t.isElite) thornSnare(t);
        }
        this.lastTarget = t;
        const bites = type === 'Wolf' && bl('wolfFrenzy') ? BLESSINGS.wolfFrenzy.per : 1;
        for (let i = 0; i < bites; i++) t.takeDamage(dmg);
        this.healFromDamage(dmg);
        if (type === 'Bear' && bl('bearSwipe')) {
            const rSq = BEAR_CLEAVE_RADIUS * BEAR_CLEAVE_RADIUS, share = blessVal('bearSwipe');
            monsterGrid.forEachInRadius(t.pos, BEAR_CLEAVE_RADIUS, m => { if (m !== t && m.isAlive && distanceSq(m.pos, t.pos) <= rSq) m.takeDamage(dmg * share); });
            if (inView(t.pos)) gameState.visualEffects.push(new BearSwipeEffect(t.pos, this.facingDirection));
        }
        if (festivalStrength('beltane') > 0 && Math.random() < 0.3) spawnParticles(t.pos.x, t.pos.y, '#FF7043', 3, 40, 0.35, 2);
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(this.pos, t.pos); gameState.visualEffects.push(fx); }
        let rate = 1;
        if (type === 'Wolf') {
            if (d.howlT > 0) rate *= RES_HOWL_RATE;
            if (rareLv('pack') >= 2 && !this.king && summonGrid.forEachInRadius(this.pos, RES_KING_RADIUS, s => s.isAlive && s.king)) rate *= RES_KING_RATE;
        }
        this.attackCooldown = 1 / (this.attackSpeed * rate);
        // 傳說「震地」：熊定時震一下，把身邊的怪震飛（首領只推一點）
        if (type === 'Bear' && bl('bearQuake')) {
            this.slamT -= 1 / this.attackSpeed;
            if (this.slamT <= 0) {
                this.slamT = BEAR_SLAM_EVERY;
                const rSq = BEAR_SLAM_RADIUS * BEAR_SLAM_RADIUS, c = { x: this.pos.x, y: this.pos.y }, slamDmg = dmg * BEAR_SLAM_MULT;
                // 震波環推到牠那裡才挨打、被震飛
                monsterGrid.forEachInRadius(this.pos, BEAR_SLAM_RADIUS, m => {
                    if (!m.isAlive || distanceSq(m.pos, c) > rSq) return;
                    afterDelay(quakeReach(m, c, BEAR_SLAM_RADIUS), () => {
                        if (!m.isAlive) return;
                        m.takeDamage(slamDmg);
                        if (!m.isAlive) return;
                        const dir = normalizeVector({ x: m.pos.x - c.x, y: m.pos.y - c.y });
                        const kb = BEAR_SLAM_KNOCK * (m instanceof BossMonster ? CONFIG.nova.bossKnockbackMult : 1);
                        m.knockVel = { x: dir.x * kb, y: dir.y * kb };
                    });
                });
                gameState.visualEffects.push(new BearQuakeEffect(this.pos, BEAR_SLAM_RADIUS));
                addShake(3);
            }
        }
    }
    takeDamage(amount, source = null) {
        if (!this.isAlive) return;
        const bear = this.config.type === 'Bear';
        super.takeDamage(amount * (bear && rareLv('bear') >= 2 ? RES_BEARSPIRIT_TAKEN : 1) * (bear && bearInGrove(this) ? GROVE_BEAR_TAKEN : 1));
    }
    die() {
        if (!this.isAlive) return;
        // 亡者之夜：倒下時化成狼魂再戰一次
        if (festivalStrength('samhain') > 0 && !this.spirited) {
            this.spirited = true;
            this.refreshStats();
            this.currentHealth = Math.round(this.maxHealth * Math.min(1, FEST_SAMHAIN_HP * festivalStrength('samhain')));
            spawnParticles(this.pos.x, this.pos.y, '#B388FF', 12, 70, 0.6, 3);
            return;
        }
        this.isAlive = false;
        if (!this.pup) gameState.units[this.config.type].count--;
        if (this.config.type === 'Bear' && bl('whiteBull') && druidState().boostWave !== gameState.currentWave) {
            druidState().boostWave = gameState.currentWave;
            spawnFloatText(this.pos.x, this.pos.y - 24, '白牛獻祭', '#FFF8E1', 14, 1.4, 'whiteBull');
        }
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#8D6E63', 10, 70, 0.45);
        updateUI();
    }
}
class Wolf extends Beast { constructor(x, y, level, p) { super(x, y, CONFIG.wolf, level, p); } }
class Bear extends Beast { constructor(x, y, level, p) { super(x, y, CONFIG.bear, level, p); } }
