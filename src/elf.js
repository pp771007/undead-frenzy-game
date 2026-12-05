// 精靈弓箭手 · 風行者（規劃見 docs/characters.md 第 7 節）
// 核心是「越動越強、停下就弱」：射程全職業最遠；移動中射速加快，移動中射的箭換成青色（打帶跑的卡都看這種箭）。
// 停下來超過一下下，射速就掉回原本。跟武僧的禪定、亡靈法師的「站在大軍後面」相反。
// 不做「朝身後射才算」（回頭射）：要背對怪、箭往身後飛才算，打首領時自然會繞圈、射的是側面，玩家做不到也看不出為什麼（一場首領戰 160 支箭只有 11 支算）
// 典故：帕提亞騎射手的「回馬射」；英格蘭長弓手在阿金庫爾以箭雨壓制騎士衝鋒。

import { CLASSES } from './registry.js';
import { gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { ambientEffectCap, spawnFloatText, spawnParticles } from './fx.js';
import { monsterGrid } from './spatial.js';
import { camera, inView, spriteCache, view } from './view.js';
import { distanceSq, leadPoint, randomInRange } from './util.js';
import { CONFIG } from './config.js';
import { updateUI } from './hud.js';
import { FALL_SHOT, FallingShotEffect, afterDelay, ringReach } from './skills.js';
import { BossMonster } from './bosses.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped } from './projectiles.js';
import { SummonUnit, healHero } from './units.js';
import { onSummonDeath } from './corpse.js';
import { beamTo } from './necro-skills.js';
import { addWorldFx } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, getMoveVector, getVisualEffectFromPool, images } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, GROWTH_KINDS, SCHOOLS, bl, blessVal, pct, rareLv, schoolGrowthFlat, schoolGrowthMult, schoolLearned, schoolPoints, schoolShare, unitCardMult } from './blessings.js';
import { META_SUMMON_HP, classMeta, stats } from './meta.js';
import { SlashEffect, TimedEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

const ELF = {
    baseHealth: 70,
    moveSpeed: 100,
    // 弓：射程內最近的怪；站著不動時每 interval 秒一箭，移動中射速 ×movingRate；停下來 keepMoving 秒內還算在移動。
    // 不跟著波數長：長弓（arrowPower）、打帶跑（backArrow，只算移動中射的箭）各自一條成長，箭的傷害取高的那條（arrowMult）；陷阱派的成長全在陷阱上
    bow: { range: 250, interval: 0.75, damage: 15, speed: 560, movingRate: 1.6, keepMoving: 0.6 },
    // 陷阱（陷阱派的招式卡）：移動中每走 every 單位往射程內最近的怪甩一個（落地就炸），射程內沒怪才放在腳下等怪踩（腳下最多 max 個）；
    // 爆炸、緩速、定身三種輪流。陷阱派的卡每張乘上去（trapPower）
    // 定身、緩速短：一次甩好幾個、冰霜荊棘輪流，定 1.4 秒、緩 2 秒時小怪幾乎一直被定住，局外不點小怪波不掉血、每局都撐到第 20 波首領（要 12～14 波）。
    // 降傷害（起步 0.15）、每張少加血都一樣撐到第 20 波，只讓局外點滿打不完最後一隻首領
    trap: { every: 110, max: 5, radius: 40, trigger: 22, damage: 125, slow: 0.6, slowTime: 1.2, rootTime: 0.7, life: 20 },
    // 箭雨（長弓派的招式卡）：duration 秒內每 tick 秒對畫面上 perTick 隻怪降下一箭
    rain: { cooldown: 26, duration: 5, tick: 0.2, perTick: 8, damage: 24 },
};

OPTIONAL_ART.elf_archer = 'elf_archer.webp';
OPTIONAL_ART.spirit_fox = 'spirit_fox.webp';
OPTIONAL_ART.hawk = 'hawk.webp';
OPTIONAL_ART.deer = 'deer.webp';

const COMPANION_COMMON = {
    targetSearchRadius: 220, returnDistance: 50, avoidanceRadius: 14, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 30, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
};
CONFIG.companion = { ...COMPANION_COMMON, type: 'Companion', imageName: 'spirit_fox', color: '#FFCC80', radius: 12, imgScaleMultiplier: 3.6,
    baseHealth: 160, baseAttack: 38, attackRange: 26, attackSpeed: 1.2, moveSpeed: 140, upgradeBonus: 0.27,
};
// 鷹：從高空俯衝，攻擊距離長、出手慢但很痛
CONFIG.hawk = { ...CONFIG.companion, imageName: 'hawk', color: '#A1887F', radius: 11, imgScaleMultiplier: 3.8,
    baseHealth: 110, baseAttack: 80, attackRange: 70, attackSpeed: 0.6, moveSpeed: 170, flying: true };

// 傳說「穿心」：爆擊機率與倍率；「連環爆破」：多近的陷阱會被引爆、一顆接一顆的間隔；「破風箭」：移動中射中的怪被推開的速度
const HEART_SHOT_CHANCE = 0.25, HEART_SHOT_MULT = 2.5, HEART_SHOT_COLOR = '#FFF59D';
const CHAIN_TRAP_RADIUS = 110;
const PUSH_ARROW_KNOCK = 220;

// 獵人之網：網住幾秒、網比陷阱的爆炸範圍大多少、首領被拖慢多少
const NET_TIME = 2, NET_SCALE = 1.2, NET_BOSS_SLOW = 0.5;
// 狐火：傷害是靈狐攻擊的幾成、飛多快、找多遠的怪、爆炸範圍、飛多久沒碰到就散掉；場上最多幾團
// 雙流派：誘敵深入（每幾秒最多留一個、陷阱大小）、元素陷阱（火加傷、冰凍幾秒、雷跳幾隻）、鷹眼標記（倍率、幾秒）
const LURE_TRAP_EVERY = 0.8, LURE_TRAP_SCALE = 0.7, ELEM_TRAP_FIRE = 0.6, ELEM_TRAP_FREEZE = 1.5, ELEM_TRAP_CHAINS = 3, HAWK_MARK_MULT = 2, HAWK_MARK_TIME = 4;
const FOXFIRE_SHARE = 0.6, FOXFIRE_SPEED = 230, FOXFIRE_SEEK = 170, FOXFIRE_RADIUS = 32, FOXFIRE_LIFE = 1.4, FOXFIRE_MAX = 30;

// ---------- 四個流派：各 5 種 20 張（SCHOOL_SLOTS），一段稀有（blessings.js 從 rareFx 產生），傳說。圖示名稱 = 祝福 id（icons.js） ----------
// 長弓＝站得遠、射得多、箭上帶元素；打帶跑＝打一下就跑、邊跑邊射（名字用大家熟的說法，一看就知道要一直動）；陷阱＝走過的路都是陷阱；森林之友＝靈狐、鷹、鹿群幫你打
Object.assign(SCHOOLS, {
    longbow: { name: '長弓', icon: 'longbow', color: '#A5D6A7', rareFx: [{ name: '強弓', desc: '每支箭多穿透一隻' }] },
    parthian: { name: '打帶跑', icon: 'parthian', color: '#80CBC4', rareFx: [{ name: '穿雲箭', desc: '移動中射的箭穿透所有怪' }] },
    trapper: { name: '陷阱', icon: 'trapper', color: '#FFCC80', rareFx: [{ name: '獵場', desc: '陷阱炸開後在原地留下一個小陷阱' }] },
    wildfriends: { name: '森林之友', img: 'spirit_fox.webp', color: '#FFE082', rareFx: [{ name: '靈狐之舞', desc: '夥伴每擊多打一次' }] },
});
// 腳底抹油：移動中射的箭打倒怪時移速加成撐幾秒；荊棘陷阱：每張多定幾秒；大陷阱：每放幾個陷阱出一個大的（每張少 1 個）、大多少、痛幾倍
const BACK_RUSH_TIME = 1.5, BACK_RUSH_COLOR = '#B2EBF2';
const TRAP_ROOT_PER = 0.3, TRAP_ROOT_SHRED = 1;
// 好幾個一起甩給首領時散開落地（不然疊成一團看起來只甩了一個）
const TRAP_SPREAD = 24;
const roundTo2 = x => Math.round(x * 100) / 100;
// 踏葉、回春藤每層 × 那一派張數的回血（最大血量的比例）：專心二十張點滿 4 層是每秒（每個陷阱）0.4%。
// 0.8% 的時候亂選撿到兩三層、那派七八張就夠撐到最後（局外點滿亂選 3/12，贏的局都有踏葉）
// 回春藤每個陷阱炸開回一次：陷阱改成甩向怪、一次甩好幾個之後炸得很勤，跟踏葉同一個數字時專心點滿每秒回 3%（踏葉的八倍）
// 踏葉減半量不出局外不點的差別（16 局 15.25→16.6 波），局外點滿倒是從 7/7 掉到 6/7
const RUN_HEAL_PER = 0.00005, TRAP_HEAL_PER = 0.00001;
// 疾風箭：每射 every 支箭，下一支是疾風箭（大支青箭），打中第一隻時炸開一圈風刃，旁邊的怪挨 burstShare 的傷害。
// 數箭數觸發：站著、跑著、被圍住都照樣出，被圍住時一圈風刃反而打得最多。
// 不做「一直跑不停才疊」（追風）：一停下來或被圍住就散掉，最需要火力的時候發揮不出來；也不做回頭射（要背對怪才算，繞圈射首領時幾乎不算）
const WIND_ARROW = { every: 3, burstR: 60, burstShare: 0.5, color: '#4DD0E1', blades: 3, bladeArc: 2.2, bladeW: 7, life: 0.35, pipR: 2.6, pipGap: 8 };
const pct2 = v => `${+(v * 100).toFixed(3)}%`;
const TRAP_BIG = { every: 6, scale: 1.6, mult: 5 };
// 誘餌：剛放下的陷阱把多遠的怪引過來（每張遠一截）、引多久
const LURE_RADIUS = 90, LURE_PER = 30, LURE_TIME = 1;
// 鹿鳴：每幾秒一群鹿踏過（第一張幾隻、每張多幾隻）；鷹擊：鷹撞到的小怪暈幾秒（每張多幾秒）
const DEER_CALL = { every: 15, deer: 4, per: 2 };
const HAWK_DIVE = { time: 0.5, per: 0.2 };
Object.assign(BLESSINGS, {
    // 長弓的「射得多」長在長弓每一張卡上（schoolGrowth 的 arrowCount）：做成單張卡的話，
    // 亂選拿兩三張就有一樣的效果，專心別派的人點滿之後也會拿（自動遊玩：亂選禁掉齊射或遠距任一張都從 5/6 掉到 0/6）
    downpour: { school: 'longbow', name: '傾盆', max: 4, per: 2, desc: b => `箭雨每一陣多落 ${b.per} 支` },
    focusShot: { school: 'longbow', name: '連中', max: 4, per: 0.03, desc: b => bl('focusShot') ? `每支插著的箭再 +${pct(b.per)}` : `連續射中同一隻怪，身上每插一支箭傷害 +${pct(b.per)}；最多插長弓張數那麼多支（換目標就重來）` },
    fireArrow: { school: 'longbow', name: '火箭', max: 4, per: 0.35, desc: b => bl('fireArrow') ? `火箭再 +${pct(b.per)} 傷害` : `輪到火箭時，命中後燃燒（+${pct(FIRE_BASE + b.per)} 傷害）` },
    iceArrow: { school: 'longbow', name: '冰箭', max: 4, per: 0.12, desc: b => bl('iceArrow') ? `冰箭再多緩速 ${pct(b.per)}` : `輪到冰箭時，命中的怪緩速 ${pct(ICE_BASE + b.per)}` },
    thunderArrow: { school: 'longbow', name: '雷箭', max: 4, per: 1, desc: b => bl('thunderArrow') ? `電流多跳 ${b.per} 隻` : `輪到雷箭時，電流跳到附近 ${b.per} 隻` },
    windArrow: { school: 'parthian', name: '疾風箭', max: 4, per: 2, desc: b => bl('windArrow') ? `疾風箭傷害再 +${pct(b.per)}` : `每射 ${WIND_ARROW.every} 支箭，下一支是疾風箭：傷害 +${pct(b.per)}，打中時炸開一圈風刃，旁邊的怪也挨一半`,
        totalDesc: () => `每 ${WIND_ARROW.every} 支箭一支疾風箭，傷害 +${pct(blessVal('windArrow'))}` },
    moveRate: { school: 'parthian', name: '馬上連珠', max: 4, per: 0.35, desc: b => `移動中射速再 +${pct(b.per)}` },
    // 保命分在各派、照玩法給（打帶跑一直在跑 → 跑著回血；陷阱 → 陷阱炸開時回血），份量跟著那派張數（schoolShare）。
    // 原本是天生的移動回血：每個精靈都有，亂選拿二十幾張亂卡也一直跑一直補，局外點滿亂選 3～4/12 過關；拿掉後 0/12、局外不點平均第 13～14 波
    runHeal: { school: 'parthian', name: '踏葉', max: 4, per: RUN_HEAL_PER, desc: b => bl('runHeal') ? `打帶跑每張卡再讓跑著時每秒多回 ${pct2(b.per)} 血` : `跑著時腳下落葉回血：打帶跑每有一張卡，每秒回 ${pct2(b.per)} 血`,
        totalDesc: () => `跑著時每秒回 ${pct2(schoolShare('runHeal'))} 血（打帶跑 ${schoolPoints('parthian')} 張）` },
    // 每層 10%：打帶跑一直在跑、射得又快，每層 20% 時點滿射中的怪幾乎一直慢八成，局外不點平均撐到第 17 波（禁掉這張 13 波）
    backSlow: { school: 'parthian', name: '絆腳箭', max: 4, per: 0.1, desc: b => `移動中射中的怪緩速 ${pct(b.per)}` },
    backRush: { school: 'parthian', name: '腳底抹油', max: 4, per: 0.1, desc: b => bl('backRush') ? `腳底抹油的移速再 +${pct(b.per)}` : `移動中射的箭打倒怪時，${BACK_RUSH_TIME} 秒內移速 +${pct(b.per)}` },
    trapCount: { school: 'trapper', name: '多備幾個', max: 4, per: 1, desc: b => `每次多甩 ${b.per} 個陷阱（有首領就甩首領，沒有就甩給下一隻近的怪）`, totalDesc: () => `每次甩 ${trapThrows()} 個陷阱` },
    trapHeal: { school: 'trapper', name: '回春藤', max: 4, per: TRAP_HEAL_PER, desc: b => bl('trapHeal') ? `陷阱每張卡再讓每個陷阱炸開時多回 ${pct2(b.per)} 血` : `陷阱炸開時長出藤蔓回血：陷阱每有一張卡，每個回 ${pct2(b.per)} 血`,
        totalDesc: () => `每個陷阱炸開回 ${pct2(schoolShare('trapHeal'))} 血（陷阱 ${schoolPoints('trapper')} 張）` },
    trapLure: { school: 'trapper', name: '誘餌', max: 4, per: LURE_PER, desc: b => bl('trapLure') ? `誘餌範圍 +${b.per}` : `陷阱落地時，把 ${LURE_RADIUS} 內的怪引過來，擠成一團給下一個陷阱炸` },
    // 首領纏不住：改成直接削護甲（不吃護甲每秒上限）。陷阱一下一下炸，打首領全被護甲每秒上限擋掉，局外點滿 8 局有 6 局打不完最後一隻首領
    trapRoot: { school: 'trapper', name: '荊棘', max: 4, per: TRAP_ROOT_PER, desc: () => `荊棘陷阱定住的時間 +${TRAP_ROOT_PER} 秒；纏到首領時直接削掉陷阱傷害 ${TRAP_ROOT_SHRED} 倍的護甲`,
        totalDesc: () => `荊棘定住多 ${roundTo2(blessVal('trapRoot'))} 秒；纏到首領削掉陷阱傷害 ${TRAP_ROOT_SHRED * bl('trapRoot')} 倍的護甲` },
    trapBig: { school: 'trapper', name: '大陷阱', max: 4, per: 1, desc: () => `每甩 ${TRAP_BIG.every - bl('trapBig') - 1} 次陷阱，下一個是大陷阱（範圍 ×${TRAP_BIG.scale}、傷害 ×${TRAP_BIG.mult}）`,
        totalDesc: () => `每甩 ${trapBigEvery()} 次陷阱，下一個是大陷阱` },
    compSync: { school: 'wildfriends', name: '同步', max: 4, per: 0.2, desc: b => `你移動時，夥伴攻速 +${pct(b.per)}` },
    compHeal: { school: 'wildfriends', name: '舔傷', max: 4, per: 0.01, desc: b => `夥伴每秒回 ${pct(b.per)} 血` },
    foxSwift: { school: 'wildfriends', name: '疾奔', max: 4, per: 0.12, desc: b => `夥伴移速與攻速 +${pct(b.per)}` },
    hawkDive: { school: 'wildfriends', name: '鷹擊', max: 4, per: HAWK_DIVE.per, desc: b => bl('hawkDive') ? `暈的時間多 ${b.per} 秒` : `鷹撞到的小怪暈 ${HAWK_DIVE.time} 秒（首領、精英不會）`,
        totalDesc: () => `鷹撞到的小怪暈 ${hawkDiveTime().toFixed(1)} 秒` },
    deerCall: { school: 'wildfriends', name: '鹿鳴', max: 4, per: DEER_CALL.per, desc: b => bl('deerCall') ? `鹿群多 ${b.per} 隻` : `每 ${DEER_CALL.every} 秒一群鹿（${DEER_CALL.deer} 隻）從畫面一端踏過另一端`,
        totalDesc: () => `每 ${DEER_CALL.every} 秒 ${deerCount()} 隻鹿踏過畫面` },
    windBow: { school: 'parthian', name: '風神之弓', legendary: true, max: 1, per: 1, desc: () => '移動中射出的箭會追蹤目標' },
    pushArrow: { school: 'parthian', name: '破風箭', legendary: true, max: 1, per: PUSH_ARROW_KNOCK, desc: () => '移動中射中的怪被箭推開' },
    moonArrow: { school: 'longbow', name: '月光箭', legendary: true, max: 1, per: 20, desc: b => `每 ${b.per} 秒一道月光貫穿怪最多的那個方向` },
    heartShot: { school: 'longbow', name: '穿心', legendary: true, max: 1, per: HEART_SHOT_CHANCE, desc: b => `箭有 ${pct(b.per)} 機率爆擊，傷害 ×${HEART_SHOT_MULT}` },
    noReturn: { school: 'longbow', name: '不歸之箭', legendary: true, max: 1, per: 3, desc: b => `箭打倒怪時，彈向下一隻（最多 ${b.per} 次）` },
    // 獵人之網：陷阱從「炸一下」變成「定住一群」，邊退邊射時身後追來的那一串都被攔下
    hunterNet: { school: 'trapper', name: '獵人之網', legendary: true, max: 1, per: NET_TIME, desc: b => `陷阱炸開時張開一張網，網住的怪 ${b.per} 秒動不了（首領只會變慢）` },
    // 原本是「順便引爆旁邊的陷阱」：陷阱改成甩向怪、落地就炸之後，旁邊幾乎沒有還在等的陷阱可以引爆
    chainTrap: { school: 'trapper', name: '連環爆破', legendary: true, max: 1, per: 1, desc: () => `陷阱炸開時，再彈一個陷阱到 ${CHAIN_TRAP_RADIUS} 內下一隻怪腳下（彈出去的不會再彈）` },
    // 狐火：靈狐從「只打一隻」變成會往旁邊撒火，近戰夥伴也能清一群
    foxfire: { school: 'wildfriends', name: '狐火', legendary: true, max: 1, per: FOXFIRE_SHARE, desc: () => '靈狐每咬一口就點起一團狐火，飛去炸附近的怪' },
    // ---- 雙流派傳說 ----
    lureTrap: { school: DUO_SCHOOL, duo: ['parthian', 'trapper'], name: '誘敵深入', legendary: true, max: 1, per: LURE_TRAP_EVERY, desc: () => `移動中射中的怪腳下會留一個小陷阱（每 ${LURE_TRAP_EVERY} 秒一個）` },
    elemTrap: { school: DUO_SCHOOL, duo: ['longbow', 'trapper'], name: '元素陷阱', legendary: true, max: 1, per: 1, desc: () => '陷阱炸開時帶著元素：火加傷、冰凍住、雷跳到旁邊' },
    hawkMark: { school: DUO_SCHOOL, duo: ['longbow', 'wildfriends'], name: '鷹眼標記', legendary: true, max: 1, per: HAWK_MARK_MULT, desc: b => `鷹抓過的怪 ${HAWK_MARK_TIME} 秒內挨你的箭傷害 ×${b.per}` },
});
function trapBigEvery() { return TRAP_BIG.every - bl('trapBig'); }
function hawkDiveTime() { return HAWK_DIVE.time + HAWK_DIVE.per * Math.max(0, bl('hawkDive') - 1); }
function deerCount() { return DEER_CALL.deer + DEER_CALL.per * Math.max(0, bl('deerCall') - 1); }
// 長弓、打帶跑、陷阱練的是精靈自己：每張加血（升級不加血）、傷害乘上去，長弓再加射程、陷阱再加範圍。
// 起步低、每張長得陡（見 schoolGrowthMult 的 base）：箭跟陷阱同時在打，三派各拿七八張加起來不輸專心一派（禁掉任一派亂選就 0～1/12）
// 起步 0.3、每張 22% 時局外不點有一成多的局打不完第一隻首領（第 5 波只有四五張卡）
const ELF_POWER = { step: 0.21, base: 0.36 };
// 起步很低、每張長得陡（跟箭一樣）：陷阱清怪很穩，中段太強、最後一隻首領卻剛好打得完。
// 起步 0.25、每張 ×1.12 時局外點滿打最後一隻首領要 113～224 秒（時限 238），局外不點卻平均撐到第 17～18 波（要 12～14）
// 起步 0.08 時局外點滿最後一隻首領 88～122 秒就打完，局外不點平均第 17 波
const TRAP_POWER = { step: ELF_POWER.step, base: 0.05 };
Object.assign(GROWTH_KINDS, {
    arrowPower: { compound: true, ...ELF_POWER, text: () => `箭的傷害 +${pct(ELF_POWER.step)}（跟打帶跑取高的）` },
    arrowRange: { text: v => `射程 +${pct(v)}` },
    trapPower: { compound: true, ...TRAP_POWER, text: () => `陷阱傷害 +${pct(TRAP_POWER.step)}` },
    trapRadius: { text: v => `陷阱範圍 +${pct(v)}` },
    backArrow: { compound: true, ...ELF_POWER, text: () => `移動中射的箭傷害 +${pct(ELF_POWER.step)}（跟長弓取高的）` },
    // 長弓幾張多射 1 支（arrowsPerShot）：只在這張剛好跨過去時寫，其他張不寫（不寫「多射 1/4 支」這種看不懂的數字）
    arrowCount: { text: v => { const f = schoolGrowthFlat('arrowCount'), now = arrowsPerShot(f), next = arrowsPerShot(f + v); return next > now ? `每次射 ${now}→${next} 支` : ''; } },
});
// 每次射幾支：長弓的 arrowCount（每張 0.25）除以 ARROW_COUNT_STEP 再三次方，越後面的張數多得越快（12 張 2 支、15 張 3 支、17 張 4 支、20 張 6 支）。
// 線性（每 4 張多 1 支）的話一半的長弓就有一半的箭，而多射的箭打帶跑、陷阱的箭也吃得到：亂選拿十張長弓勝率 75%（96 局統計），不到七張 24%；
// 平方（10 張就 2 支）的話亂選拿十張長弓＋九張打帶跑還是 3/24 過關
const ARROW_COUNT_EPS = 1e-9, ARROW_COUNT_STEP = 2.8, ARROW_COUNT_POW = 3;
function arrowsPerShot(flat = schoolGrowthFlat('arrowCount')) { return 1 + Math.floor((flat / ARROW_COUNT_STEP) ** ARROW_COUNT_POW + ARROW_COUNT_EPS); }
// 移動回血時腳下冒出的葉子：每隔幾秒一撮
const MOVE_REGEN_LEAF = { every: 0.45, color: '#A5D6A7' };
const TRAP_HEAL_VINE = { color: '#9CCC65', w: 4, life: 0.4 };
const FIRE_BASE = 0.3, ICE_BASE = 0.3, ICE_TIME = 1.5, THUNDER_RADIUS = 90, THUNDER_SHARE = 0.5;
const MOONBEAM_WIDTH = 40, MOONBEAM_LENGTH = 900, MOONBEAM_DAMAGE = 90;
const STAMPEDE_WIDTH = 70, STAMPEDE_SPEED = 420, STAMPEDE_DAMAGE = 40;
const ELF_ACHV = { backKills: 10000, movingWave: 5, rainKills: 100 };

Object.assign(UNIT_TYPES, {
    Companion: {
        // every 6 的時候最終首領換階段一吼把夥伴打散，補回來要兩分鐘，森林之友 5 局有 3 局卡在最終首領
        school: 'wildfriends', card: { cap: 2, capPer: 1, every: 3 },
        // face：左邊兵種頭像對準頭（側身，頭在右上，見 UNIT_FACE_DEFAULT）
        cfg: () => CONFIG.companion, Cls: () => Companion, name: '夥伴', img: 'spirit_fox.webp', face: [103, 33, 200],
    },
});

CLASSES.elf = {
    name: '精靈弓箭手', title: '風行者', portrait: 'elf_archer.webp', tagline: '邊跑邊射，停下來就變弱',
    unlock: 'win',
    // 成長全看卡片（同亡靈法師）：開局只有弓，開打前先選一張卡；箭雨是長弓的招式卡、陷阱是陷阱的招式卡、夥伴是森林之友那一派的卡帶的
    cardGrowth: true,
    startCards: [],
    cards: ['Companion'], schools: ['longbow', 'parthian', 'trapper', 'wildfriends', 'soul'], ultSchool: 'longbow',
    schoolLearn: {
        trapper: { name: '陷阱', icon: 'trapper', text: `邊走邊甩陷阱，落地就炸：射程內有首領就全甩首領，沒有就甩最近的怪；爆炸、冰霜、荊棘輪流（射程內沒怪就放在腳下，最多 ${ELF.trap.max} 個）` },
    },
    schoolGrowth: {
        longbow: { arrowPower: true, arrowRange: 0.03, maxHp: 10, arrowCount: 0.25 },
        // 只有一條成長：回頭射再多乘一條「回頭射加成」的話每張等於長兩次（×1.22²），亂選拿七張打帶跑、一張長弓都沒有也打得完最後一隻首領
        // 每張加的血比別派少：一直在跑、怪貼不上來，加 10 的話局外不點平均撐到第 16 波（要 12～14）。
        // 每張傷害改成 ×1.19 也壓得下來，但局外點滿打不完最後一隻首領（7/8 → 2/8）：局外不點是被小怪打死，局外點滿是時間到
        parthian: { backArrow: true, maxHp: 6 },
        // 箭不跟著長：陷阱改成甩向怪、落地就炸之後，陷阱加箭兩條一起長，局外不點專心陷阱 8 局通關 5 局
        // 間隔不跟著張數縮：陷阱改成甩的之後數量（多備幾個）、傷害、間隔三條一起疊，局外不點專心陷阱平均撐到第 18 波（長弓 13.5）
        // 每張加的血跟別派一樣：只加一半時前期血太少，局外不點 24 局有 3 局倒在第 5 波首領
        trapper: { trapPower: true, trapRadius: 0.04, maxHp: 10 },
        wildfriends: { maxHp: 10 },
    },
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        stride: { icon: 'stride', name: '移速', max: 5, per: 0.04, costBase: 30, desc: m => `你的移速 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
        trapCount: { icon: 'trapCount', name: '陷阱數量', max: 3, per: 1, costBase: 40, desc: m => `每次多甩 ${m.per} 個陷阱`, total: (m, lv) => `+${m.per * lv}` },
    },
    hero: { imageName: 'elf_archer', baseHealth: ELF.baseHealth, moveSpeed: ELF.moveSpeed },
    attack: (p, dt) => elfShoot(p, dt),
    update: (dt) => elfUpdate(dt),
    reset: () => { gameState.elf = newElfState(); },
    onWaveStart: () => { elfState().waveStill = false; },
    onWaveEnd: () => { const e = elfState(); if (gameState.currentWave >= ELF_ACHV.movingWave && !e.waveStill) gameState.run.flags.elfMoving = true; },
    onBossKill: (b) => { if (b.lastArrowHit && !inView(b.pos)) gameState.run.flags.elfSnipe = true; },
    heroSpeedMult: () => (1 + classMeta('stride')) * (elfState().galeT > 0 ? GALE_MULT : 1) * (elfState().rushT > 0 ? 1 + blessVal('backRush') : 1),
    // 戰鼓祭壇變成「疾風」：一陣子移速、射速 ×1.5
    buffs: () => {
        const e = elfState(), out = [];
        if (e.galeT > 0) out.push({ icon: 'parthian', t: e.galeT, color: '#B2EBF2' });
        if (e.rushT > 0) out.push({ icon: 'backRush', t: e.rushT, color: BACK_RUSH_COLOR });
        return out;
    },
    onRelic: (r) => {
        if (r.kind !== 'altar') return false;
        const p = gameState.player;
        elfState().galeT = GALE_TIME;
        spawnFloatText(p.pos.x, p.pos.y - 34, '疾風！', '#B2EBF2', 18, 1.2, 'parthian');
        spawnParticles(p.pos.x, p.pos.y, '#B2EBF2', 24, 160, 0.6, 3);
        Sfx.play('nova');
        return true;
    },
    drawHero: (ctx, p) => drawElfHud(ctx, p),
    drawWorld: (ctx) => drawElfWorld(ctx),
    saveExtra: () => ({ kinds: gameState.summons.filter(s => s.isAlive && s instanceof Companion).map(s => s.kind) }),
    loadExtra: (data) => {
        const kinds = (data.kinds || []).slice();
        for (const s of gameState.summons) if (s instanceof Companion && kinds.length) { s.setKind(kinds.shift()); s.currentHealth = s.maxHealth; }
    },
    achv: {
        win: '風之子', speed: ['御風而行', '流星', '疾風迅雷'],
        feats: [
            ['backKills', '疾風之魂', `移動中射的箭累計打倒 ${ELF_ACHV.backKills} 隻`, 80, () => (stats().elfBackKills || 0) >= ELF_ACHV.backKills],
            ['moving', '不曾停步', `第 ${ELF_ACHV.movingWave} 波以後，一整波都在移動、沒停下來過`, 40, () => !!gameState.run.flags.elfMoving],
            ['rain', '萬箭齊發', `一次箭雨打倒 ${ELF_ACHV.rainKills} 隻`, 50, () => gameState.run.novaBest >= ELF_ACHV.rainKills],
            ['snipe', '百步穿楊', '一箭打倒畫面外的首領', 50, () => !!gameState.run.flags.elfSnipe],
            ['lone', '獨行', '一隻夥伴都不召喚，通關', 100, () => gameState.endless && !gameState.totalSummons.Companion],
        ],
    },
    ultimate: {
        name: '箭雨', icon: 'arrowrain', hint: '箭雨：整個畫面降下箭雨',
        use: () => useArrowRain(),
    },
};
const GALE_TIME = 8, GALE_MULT = 1.5;

// movingT：還算「在移動」的剩餘秒數；trapDist：離上一個陷阱走了多遠；elem：元素箭輪到哪一個
function newElfState() {
    return { bowT: 0, movingT: 0, stillT: 0, waveStill: false, trapDist: 0, traps: [], trapKind: 0, trapsPlaced: 0, elem: 0, rainT: 0, rainTick: 0, rainKills: 0,
        moonT: 0, beams: [], stampedeT: DEER_CALL.every, deer: [], galeT: 0, rushT: 0, windN: 0, lastX: null, lastY: null, mx: 1, my: 0, nets: [], foxfires: [], lureCd: 0 };
}
function elfState() { return gameState.elf || (gameState.elf = newElfState()); }

// ---------- 每格：移動狀態、陷阱、箭雨、月光、鹿群 ----------
function elfUpdate(dt) {
    const e = elfState(), p = gameState.player;
    if (!p) return;
    const mv = getMoveVector(), moving = Math.hypot(mv.x, mv.y) > 0.1;
    if (moving) {
        const m = Math.hypot(mv.x, mv.y);
        e.mx = mv.x / m; e.my = mv.y / m;
        e.movingT = ELF.bow.keepMoving;
        e.stillT = 0;
    } else {
        e.movingT = Math.max(0, e.movingT - dt);
        e.stillT += dt;
        if (e.stillT > ELF.bow.keepMoving && !gameState.betweenWaves) e.waveStill = true;
    }
    if (bl('runHeal') && moving && !gameState.betweenWaves && p.currentHealth < p.maxHealth) {
        healHero(p.maxHealth * schoolShare('runHeal') * dt);
        e.leafT = (e.leafT || 0) - dt;
        if (e.leafT <= 0) { e.leafT = MOVE_REGEN_LEAF.every; spawnParticles(p.pos.x, p.pos.y + p.imageHeight * 0.35, MOVE_REGEN_LEAF.color, 2, 30, 0.6, 2.5); }
    }
    e.galeT = Math.max(0, e.galeT - dt);
    e.rushT = Math.max(0, e.rushT - dt);
    e.lureCd = Math.max(0, e.lureCd - dt);
    // 陷阱：邊走邊放
    if (e.lastX !== null && moving) e.trapDist += Math.hypot(p.pos.x - e.lastX, p.pos.y - e.lastY);
    e.lastX = p.pos.x; e.lastY = p.pos.y;
    if (schoolLearned('trapper') && e.trapDist >= ELF.trap.every) {
        e.trapDist = 0;
        // 甩向射程內的怪：放在腳下等怪踩的話，首領多半站在遠處丟招不走過來，
        // 被圍住、停下來閃的時候也踩不到；甩過去的落地就炸，一眼看得懂陷阱炸了誰
        const big = bl('trapBig') && ++e.trapsPlaced % trapBigEvery() === 0;
        const n = trapThrows(), targets = nearestMonsters(p.pos, bowRange(), n);
        // 射程內有首領就全部甩首領：只給首領第一個的話，多備幾個、局外的陷阱數量多甩的全落在小怪身上，
        // 局外點滿打最後一隻首領跟局外不點差不多慢（8 局全是時間到），傷害調陡又變成局外不點也撐到第 18 波
        const boss = nearestBoss(p.pos, bowRange());
        if (boss) targets.splice(0, targets.length, ...Array(n).fill(boss));
        const scale = big ? TRAP_BIG.scale : 1;
        if (!targets.length) placeTrap(p.pos.x, p.pos.y, scale, big);
        else targets.forEach((m, i) => placeTrap(m.pos.x + (i ? randomInRange(-TRAP_SPREAD, TRAP_SPREAD) : 0), m.pos.y + (i ? randomInRange(-TRAP_SPREAD, TRAP_SPREAD) : 0), i === 0 ? scale : 1, i === 0 && big, p.pos, i ? null : m));
    }
    updateTraps(dt);
    // 大招箭雨
    if (e.rainT > 0) {
        e.rainT -= dt; e.rainTick -= dt;
        if (e.rainTick <= 0) { e.rainTick = ELF.rain.tick; rainVolley(); }
        // 沒有打到怪的箭也照樣落滿整個畫面：「箭雨」要看起來像一場雨，不是只有打中的那幾支
        e.rainFx = (e.rainFx || 0) + dt * RAIN_AMBIENT_PER_SEC;
        while (e.rainFx >= 1) {
            e.rainFx--;
            if (gameState.visualEffects.length >= ambientEffectCap()) break;
            gameState.visualEffects.push(new FallingShotEffect({ x: camera.x + Math.random() * view.w, y: camera.y + Math.random() * view.h }, 'rainArrow', RAIN_TRAIL));
        }
    }
    // 月光箭
    if (bl('moonArrow') && !gameState.betweenWaves) {
        e.moonT -= dt;
        if (e.moonT <= 0) { e.moonT = BLESSINGS.moonArrow.per; moonBeam(p); }
    }
    for (let i = e.beams.length - 1; i >= 0; i--) { e.beams[i].life -= dt; if (e.beams[i].life <= 0) e.beams.splice(i, 1); }
    // 鹿鳴：鹿群
    if (bl('deerCall') && !gameState.betweenWaves) {
        e.stampedeT -= dt;
        if (e.stampedeT <= 0) { e.stampedeT = DEER_CALL.every; startStampede(p); }
    }
    updateStampede(dt);
    for (let i = e.nets.length - 1; i >= 0; i--) { e.nets[i].life -= dt; if (e.nets[i].life <= 0) e.nets.splice(i, 1); }
    if (e.foxfires.length) updateFoxfires(dt);
    // 夥伴回血
    if (bl('compHeal')) for (const s of gameState.summons) if (s.isAlive && s instanceof Companion) s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * blessVal('compHeal') * dt);
}
function elfMoving() { return elfState().movingT > 0; }

// ---------- 弓 ----------
export function bowRange() { return ELF.bow.range * schoolGrowthMult('arrowRange'); }
// 三派的箭各自一條成長、取最高的：疊在一起相乘（或共用一條）的話，三派各拿幾張跟專心拿一派一樣痛，亂選 4/5 過關、專心走打帶跑 1/5。
// 打帶跑那條是「移動中射的箭」。
// 打帶跑的加成乘在長弓那條上的話，亂選拿長弓八九張＋打帶跑七張比專心打帶跑還痛（點滿亂選 2/12 過關，每張加成加倍就 9/12）
function arrowMult(moving) {
    const other = schoolGrowthMult('arrowPower');
    const run = moving ? schoolGrowthMult('backArrow') : 0;
    return Math.max(other, run);
}
const elfTargets = [];
function elfShoot(p, dt) {
    const e = elfState();
    const rate = (elfMoving() ? ELF.bow.movingRate + blessVal('moveRate') : 1) * (e.galeT > 0 ? GALE_MULT : 1);
    e.bowT -= dt * rate;
    if (e.bowT > 0) return;
    const range = bowRange(), rSq = range * range;
    elfTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, p.pos); if (d <= rSq) elfTargets.push({ m, d }); } });
    if (!elfTargets.length) return;
    elfTargets.sort((a, b) => a.d - b.d);
    // 射程內有首領，第一支箭先射首領（齊射的其他支照舊射最近的）：最終首領站在遠處一直叫骷髏，只射最近的話箭全落在骷髏身上
    const bi = elfTargets.findIndex(o => o.m instanceof BossMonster);
    if (bi > 0) elfTargets.unshift(elfTargets.splice(bi, 1)[0]);
    e.bowT = ELF.bow.interval;
    if (bl('focusShot')) trackFocus(e, elfTargets[0].m);
    const n = arrowsPerShot();
    for (let i = 0; i < n; i++) {
        const t = elfTargets[Math.min(i, elfTargets.length - 1)].m;
        fireArrow(p.pos.x, p.pos.y - 8, t, nextElement());
    }
    Sfx.play('mageBolt');
}
// 元素箭輪流：有哪幾種就輪哪幾種
// 連中：同一隻怪連續被當成第一個目標，身上插的箭 +1（上限是長弓的張數）；換目標或牠死了就重來
function trackFocus(e, m) {
    if (e.focusM === m && m.isAlive) e.focusN = Math.min(schoolPoints('longbow'), e.focusN + 1);
    else { e.focusM = m; e.focusN = 0; }
    if (e.focusN >= FOCUS_INTRO_AT) introduceOnce('focusShot', '連中', '一直射同一隻，插在牠身上的箭越多越痛', FOCUS_FEATHER, 'focusShot');
}
const FOCUS_INTRO_AT = 3;
function focusMult(m) { const e = elfState(); return e.focusM === m ? 1 + blessVal('focusShot') * e.focusN : 1; }
function nextElement() {
    const owned = ['fire', 'ice', 'thunder'].filter(k => bl(k + 'Arrow'));
    if (!owned.length) return null;
    const e = elfState();
    e.elem = (e.elem + 1) % owned.length;
    return owned[e.elem];
}
function fireArrow(x, y, target, elem) {
    const aim = leadPoint(x, y, target, ELF.bow.speed);
    const dx = aim.x - x, dy = aim.y - y, d = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / d, y: dy / d };
    const run = elfMoving(), e = elfState();
    const wind = bl('windArrow') > 0 && ++e.windN % WIND_ARROW.every === 0;
    const pierce = (rareLv('longbow') >= 1 ? 1 : 0) + (run && rareLv('parthian') >= 1 ? 999 : 0);
    const dmg = ELF.bow.damage * arrowMult(run) * (wind ? 1 + blessVal('windArrow') : 1);
    const a = new Arrow(x, y, dir, target, dmg, pierce, run, elem, bl('windBow') && run, bl('noReturn') ? BLESSINGS.noReturn.per : 0);
    a.wind = wind;
    gameState.visualEffects.push(a);
}
// 疾風箭炸開：幾道青色風刃繞著中心掃一圈，外面一圈風環；旁邊的怪挨一部分傷害
function windBurst(m, dmg) {
    const W = WIND_ARROW, x = m.pos.x, y = m.pos.y, rSq = W.burstR * W.burstR;
    monsterGrid.forEachInRadius(m.pos, W.burstR, o => { if (o !== m && o.isAlive && distanceSq(o.pos, m.pos) <= rSq) o.takeDamage(dmg * W.burstShare); });
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < W.blades; i++) addWorldFx({ kind: 'slash', x, y, r: W.burstR * 0.7, a: a0 + i * Math.PI * 2 / W.blades, arc: W.bladeArc, width: W.bladeW, color: W.color, life: W.life });
    addWorldFx({ kind: 'ring', x, y, r0: W.burstR * 0.2, r1: W.burstR, width: 5, color: W.color, life: W.life });
}

// 箭：直線飛、碰到怪就打（可以穿透）；不用 Projectile 是因為要穿透、要記「是不是移動中射的」
const ARROW_HIT_R = 12, ARROW_LIFE = 0.9, ARROW_TURN = 7;
class Arrow extends TimedEffect {
    constructor(x, y, dir, target, dmg, pierce, run, elem, homing, chains) {
        super({ x, y }, ARROW_LIFE);
        this.dir = dir; this.target = target; this.dmg = dmg; this.pierce = pierce; this.run = run; this.elem = elem; this.homing = homing; this.chains = chains;
        this.hit = new Set();
        this.from = { x, y };
    }
    update(dt) {
        super.update(dt);
        if (!this.isAlive) return;
        if (this.homing && this.target && this.target.isAlive) {
            const want = Math.atan2(this.target.pos.y - this.pos.y, this.target.pos.x - this.pos.x), cur = Math.atan2(this.dir.y, this.dir.x);
            let df = want - cur;
            while (df > Math.PI) df -= Math.PI * 2;
            while (df < -Math.PI) df += Math.PI * 2;
            const a = cur + Math.sign(df) * Math.min(Math.abs(df), ARROW_TURN * dt);
            this.dir = { x: Math.cos(a), y: Math.sin(a) };
        }
        const step = ELF.bow.speed * dt;
        this.pos.x += this.dir.x * step; this.pos.y += this.dir.y * step;
        const rSq = ARROW_HIT_R * ARROW_HIT_R;
        monsterGrid.forEachInRadius(this.pos, ARROW_HIT_R + 16, m => {
            if (!this.isAlive || !m.isAlive || this.hit.has(m) || distanceSq(m.pos, this.pos) > rSq + m.radius * m.radius) return;
            this.hit.add(m);
            this.strike(m);
            if (this.pierce-- <= 0) this.isAlive = false;
        });
    }
    strike(m) {
        let dmg = this.dmg;
        dmg *= focusMult(m);
        if (bl('heartShot') && Math.random() < HEART_SHOT_CHANCE) {
            dmg *= HEART_SHOT_MULT;
            spawnParticles(m.pos.x, m.pos.y, HEART_SHOT_COLOR, 8, 110, 0.3, 2.5);
        }
        if (m.hawkMarkUntil > worldTime) dmg *= HAWK_MARK_MULT;
        const el = this.elem;
        if (el === 'fire') dmg *= 1 + FIRE_BASE + blessVal('fireArrow');
        m.takeDamage(dmg);
        m.lastArrowHit = true;
        if (this.wind) { this.wind = false; windBurst(m, dmg); }
        if (this.run) {
            if (!m.isAlive) {
                stats().elfBackKills = (stats().elfBackKills || 0) + 1;
                if (bl('backRush')) elfState().rushT = BACK_RUSH_TIME;
            }
            if (bl('pushArrow') && m.isAlive && !(m instanceof BossMonster)) m.knockVel = { x: this.dir.x * PUSH_ARROW_KNOCK, y: this.dir.y * PUSH_ARROW_KNOCK };
            if (bl('backSlow') && m.isAlive) m.applySlow(blessVal('backSlow'), 1);
            // 雙流派「誘敵深入」：追著你的那隻腳下留一個小陷阱
            const e = elfState();
            if (bl('lureTrap') && e.lureCd <= 0) { e.lureCd = LURE_TRAP_EVERY; placeTrap(m.pos.x, m.pos.y, LURE_TRAP_SCALE); spawnParticles(m.pos.x, m.pos.y, '#FFCC80', 5, 40, 0.3, 2); }
        }
        if (el === 'ice' && m.isAlive) m.applySlow(Math.min(0.9, ICE_BASE + blessVal('iceArrow')), ICE_TIME);
        if (el === 'thunder') {
            let left = Math.max(1, bl('thunderArrow'));
            const rSq = THUNDER_RADIUS * THUNDER_RADIUS;
            monsterGrid.forEachInRadius(m.pos, THUNDER_RADIUS, o => {
                if (left <= 0 || o === m || !o.isAlive || distanceSq(o.pos, m.pos) > rSq) return;
                o.takeDamage(dmg * THUNDER_SHARE); left--;
                gameState.visualEffects.push(new ZapEffect(m.pos, o.pos));
            });
        }
        if (el) spawnParticles(m.pos.x, m.pos.y, ELEM_COLORS[el], 4, 50, 0.3, 2);
        // 不歸之箭：打倒就彈向下一隻
        if (!m.isAlive && this.chains > 0) {
            const next = monsterGrid.nearestShared(m.pos, ELF.bow.range * 0.5);
            if (next && next.isAlive && !this.hit.has(next)) {
                this.chains--;
                const dx = next.pos.x - this.pos.x, dy = next.pos.y - this.pos.y, d = Math.hypot(dx, dy) || 1;
                this.dir = { x: dx / d, y: dy / d }; this.target = next; this.pierce++; this.life = ARROW_LIFE;
            }
        }
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        // 元素箭身上帶那個元素的光；背射（加倍）的箭換成青色箭桿＋青光
        const glow = this.elem ? ELEM_COLORS[this.elem] : this.run ? ARROW_RUN_GLOW : null;
        if (glow) {
            const g = ARROW_GLOW_SIZE;
            ctx.globalAlpha = 0.7;
            ctx.drawImage(getGlowSprite(glow), this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        if (this.wind) {
            const g = ARROW_GLOW_SIZE * WIND_ARROW_SCALE;
            ctx.globalAlpha = 0.8;
            ctx.drawImage(getGlowSprite(WIND_ARROW.color), this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        drawShaped(this.wind ? 'arrowWind' : this.run ? 'arrowRun' : 'arrow', this.pos.x - this.dir.x * 6, this.pos.y - this.dir.y * 6, Math.atan2(this.dir.y, this.dir.x), 0);
    }
}
const ELEM_COLORS = { fire: '#FF7043', ice: '#81D4FA', thunder: '#FFF176' };
const ARROW_RUN_GLOW = '#80CBC4', ARROW_GLOW_SIZE = 26;
// 箭：細長木桿、葉形箭頭、綠色羽毛；永遠朝飛行方向
function drawArrowShape(g, shaft, feather) {
    g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = feather;
    g.beginPath(); g.moveTo(-13, -0.6); g.lineTo(-7.5, -0.6); g.lineTo(-10, -3.4); g.lineTo(-14, -3.4); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-13, 0.6); g.lineTo(-7.5, 0.6); g.lineTo(-10, 3.4); g.lineTo(-14, 3.4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = shaft;
    g.beginPath(); g.rect(-13, -0.9, 21, 1.8); g.fill(); g.stroke();
    g.fillStyle = '#ECEFF1';
    g.beginPath(); g.moveTo(7.5, 0); g.quadraticCurveTo(10, -2.8, 13.5, 0); g.quadraticCurveTo(10, 2.8, 7.5, 0); g.closePath(); g.fill(); g.stroke();
}
SHAPE_SPRITES.arrow = { len: 28, wid: 8, spin: 0, streak: 10, draw: g => drawArrowShape(g, '#A1887F', '#66BB6A') };
SHAPE_SPRITES.arrowRun = { len: 28, wid: 8, spin: 0, streak: 16, streakColor: ARROW_RUN_GLOW, draw: g => drawArrowShape(g, '#4DB6AC', '#B2DFDB') };
const WIND_ARROW_SCALE = 1.7;
SHAPE_SPRITES.arrowWind = { len: 28 * WIND_ARROW_SCALE, wid: 8 * WIND_ARROW_SCALE, spin: 0, streak: 30, streakColor: WIND_ARROW.color, draw: g => { g.scale(WIND_ARROW_SCALE, WIND_ARROW_SCALE); drawArrowShape(g, '#00ACC1', '#E0F7FA'); } };
class ZapEffect extends TimedEffect {
    constructor(a, b) { super(a, 0.15); this.b = { ...b.pos ? b.pos : b }; }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.life / this.duration;
        ctx.strokeStyle = '#FFF176'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(this.pos.x, this.pos.y);
        const mx = (this.pos.x + this.b.x) / 2 + randomInRange(-8, 8), my = (this.pos.y + this.b.y) / 2 + randomInRange(-8, 8);
        ctx.lineTo(mx, my); ctx.lineTo(this.b.x, this.b.y); ctx.stroke();
        ctx.restore();
    }
}

// ---------- 陷阱 ----------
const TRAP_KINDS = ['blast', 'slow', 'root'];
function trapThrows() { return 1 + blessVal('trapCount') + classMeta('trapCount'); }
// 射程內最近的 n 隻怪，近的排前面
function nearestMonsters(pos, range, n) {
    const out = [], rSq = range * range;
    monsterGrid.forEachInRadius(pos, range, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, pos) <= rSq) out.push(m); });
    return out.sort((a, b) => distanceSq(a.pos, pos) - distanceSq(b.pos, pos)).slice(0, n);
}
// from：甩出去的起點，飛 TRAP_THROW.time 秒落地就炸；target：飛行中跟著牠走，落在牠腳下。
// 只有放在腳下等怪踩的才算「腳下最多 max 個」
function placeTrap(x, y, scale, big = false, from = null, target = null) {
    const e = elfState();
    if (!from && e.traps.filter(t => !t.fly).length >= ELF.trap.max) e.traps.splice(e.traps.findIndex(t => !t.fly), 1);
    const kind = TRAP_KINDS[e.trapKind++ % TRAP_KINDS.length];
    const trap = { x, y, kind, scale, big, life: ELF.trap.life, lureT: 0, fly: from ? { x: from.x, y: from.y, t: TRAP_THROW.time, target } : null };
    e.traps.push(trap);
    return trap;
}
function nearestBoss(pos, range) {
    let best = null, bd = range * range;
    for (const m of gameState.monsters) {
        if (!m.isAlive || m.stealthed || !(m instanceof BossMonster)) continue;
        const d = distanceSq(m.pos, pos);
        if (d < bd) { bd = d; best = m; }
    }
    return best;
}
function updateTraps(dt) {
    const e = elfState(), T = ELF.trap;
    for (let i = e.traps.length - 1; i >= 0; i--) {
        const t = e.traps[i];
        t.life -= dt;
        if (t.life <= 0) { e.traps.splice(i, 1); continue; }
        if (t.fly) {
            const tg = t.fly.target;
            if (tg?.isAlive) { t.x = tg.pos.x; t.y = tg.pos.y; }
            t.fly.t -= dt;
            if (t.fly.t > 0) continue;
            // 甩過去的落地當場炸（怪一動，等牠踩就踩不到）
            t.fly = null;
            t.boom = true;
            spawnParticles(t.x, t.y, TRAP_BIG_COLOR, 10, 80, 0.4, 3);
        }
        // 誘餌：落地（放下）時把身邊的怪引過來
        if (bl('trapLure') && t.lureT <= 0) {
            t.lureT = 99;
            const lr = LURE_RADIUS + blessVal('trapLure') - LURE_PER;
            monsterGrid.forEachInRadius(t, lr, m => { if (m.isAlive && !(m instanceof BossMonster)) { m.tauntBy = { isAlive: true, pos: { x: t.x, y: t.y }, takeDamage() {} }; m.tauntT = LURE_TIME; } });
        }
        if (!t.boom && !monsterGrid.anyWithin(t, T.trigger * t.scale)) continue;
        e.traps.splice(i, 1);
        const r = T.radius * t.scale * schoolGrowthMult('trapRadius'), rSq = r * r;
        const dmg = T.damage * schoolGrowthMult('trapPower') * Math.min(1, t.scale) * (t.big ? TRAP_BIG.mult : 1);
        // 圈擴到牠那裡才挨打、被減速定住
        const kind = t.kind;
        monsterGrid.forEachInRadius(t, r, m => {
            const dSq = distanceSq(m.pos, t);
            if (!m.isAlive || dSq > rSq) return;
            afterDelay(trapReach(kind, Math.sqrt(dSq), r), () => {
                if (!m.isAlive) return;
                m.takeDamage(kind === 'blast' ? dmg * 1.6 : dmg * 0.6);
                if (m instanceof BossMonster) {
                    if (kind === 'root' && bl('trapRoot') && m.armor > 0) {
                        m.shredArmor(dmg * TRAP_ROOT_SHRED * bl('trapRoot'));
                        spawnParticles(m.pos.x, m.pos.y, TRAP_BIG_COLOR, 10, 100, 0.45, 3);
                    }
                    return;
                }
                if (!m.isAlive) return;
                if (kind === 'slow') m.applySlow(T.slow, T.slowTime);
                if (kind === 'root') m.applySlow(0.95, T.rootTime + blessVal('trapRoot'));
            });
        });
        gameState.visualEffects.push(new TrapBurstEffect(t, r, t.kind));
        if (bl('trapHeal')) {
            const hero = gameState.player;
            healHero(hero.maxHealth * schoolShare('trapHeal'));
            addWorldFx({ kind: 'beam', x: t.x, y: t.y, ...beamTo(t, hero.pos), w: TRAP_HEAL_VINE.w, life: TRAP_HEAL_VINE.life, color: TRAP_HEAL_VINE.color });
        }
        if (bl('hunterNet')) castNet(t, r * NET_SCALE);
        if (bl('elemTrap')) elementalTrap(t, r, dmg);
        // 傳說「連環爆破」：炸開後再彈一個到圈外最近的怪腳下
        if (bl('chainTrap') && !t.chained) {
            const next = nearestMonsters(t, CHAIN_TRAP_RADIUS, Infinity).find(m => distanceSq(m.pos, t) > rSq);
            if (next) placeTrap(next.pos.x, next.pos.y, 1, false, t, next).chained = true;
        }
        // 獵場：炸開後原地再補一個小的
        if (rareLv('trapper') >= 1 && t.scale >= 1) e.traps.push({ x: t.x, y: t.y, kind: TRAP_KINDS[e.trapKind++ % 3], scale: HUNTGROUND_SCALE, life: T.life, lureT: 99 });
    }
}
const TRAP_BIG_COLOR = '#FFD54F';
// 陷阱甩向怪：飛幾秒、弧線最高多高、轉幾圈
const TRAP_THROW = { time: 0.4, arc: 60, spins: 1.5 };
// 獵場（陷阱派稀有）：炸開後原地留的小陷阱多大
const HUNTGROUND_SCALE = 0.6;
// 陷阱的顏色：爆炸金橘、冰霜淺藍、荊棘綠（我方的東西不用紅，見專案 CLAUDE.md）
const TRAP_COLORS = { blast: '#FFB300', slow: '#4FC3F7', root: '#9CCC65' };
// 陷阱長得像陷阱：爆炸是一顆帶尖刺的鐵地雷、中間一圈金色符文；冰霜是地上一個六角冰晶符印；荊棘是一圈帶刺的藤蔓套索。
// 平常微微發光、一亮一暗（看得出「埋好了、還沒觸發」）；每種事先畫好一張，直接貼
const TRAP_PX = 3, TRAP_SIZE = 26;
const trapSprites = spriteCache();
const TRAP_DRAW = {
    blast(g) {
        g.fillStyle = '#455A64'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            g.beginPath(); g.moveTo(Math.cos(a - 0.22) * 7, Math.sin(a - 0.22) * 7); g.lineTo(Math.cos(a) * 11, Math.sin(a) * 11); g.lineTo(Math.cos(a + 0.22) * 7, Math.sin(a + 0.22) * 7); g.closePath(); g.fill(); g.stroke();
        }
        g.fillStyle = '#546E7A';
        g.beginPath(); g.arc(0, 0, 7.5, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = '#FFB300'; g.lineWidth = 1.4;
        g.beginPath(); g.arc(0, 0, 4.2, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#FFE082';
        g.beginPath(); g.arc(0, 0, 1.8, 0, Math.PI * 2); g.fill();
    },
    slow(g) {
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3.2;
        const hex = () => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; if (i) g.lineTo(Math.cos(a) * 9, Math.sin(a) * 9); else g.moveTo(Math.cos(a) * 9, Math.sin(a) * 9); } g.closePath(); };
        hex(); g.stroke();
        g.strokeStyle = '#81D4FA'; g.lineWidth = 1.6; hex(); g.stroke();
        for (let i = 0; i < 3; i++) {
            const a = i * Math.PI / 3;
            g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3;
            g.beginPath(); g.moveTo(Math.cos(a) * -7, Math.sin(a) * -7); g.lineTo(Math.cos(a) * 7, Math.sin(a) * 7); g.stroke();
            g.strokeStyle = '#E1F5FE'; g.lineWidth = 1.4;
            g.beginPath(); g.moveTo(Math.cos(a) * -7, Math.sin(a) * -7); g.lineTo(Math.cos(a) * 7, Math.sin(a) * 7); g.stroke();
        }
    },
    root(g) {
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 4;
        g.beginPath(); g.arc(0, 0, 8, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = '#7CB342'; g.lineWidth = 2.4;
        g.beginPath(); g.arc(0, 0, 8, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#C5E1A5'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
        for (let i = 0; i < 7; i++) {
            const a = i * Math.PI * 2 / 7;
            g.beginPath(); g.moveTo(Math.cos(a - 0.2) * 8, Math.sin(a - 0.2) * 8); g.lineTo(Math.cos(a) * 3.5, Math.sin(a) * 3.5); g.lineTo(Math.cos(a + 0.2) * 8, Math.sin(a + 0.2) * 8); g.closePath(); g.fill(); g.stroke();
        }
    },
};
function trapSprite(kind) {
    return trapSprites.get(kind) || trapSprites.canvas(kind, TRAP_SIZE * TRAP_PX, TRAP_SIZE * TRAP_PX, (g, c) => {
        g.translate(c.width / 2, c.height / 2); g.scale(TRAP_PX, TRAP_PX);
        g.lineJoin = 'round'; g.lineCap = 'round';
        TRAP_DRAW[kind](g);
    });
}
// 觸發：爆炸是金橘火球＋碎片、冰霜是一圈冰晶往外炸、荊棘是藤蔓從地面竄出來纏住
// 三種的圈都等速長大，半徑從 r × start 長到 r × end（荊棘長得最快，前四成時間就竄到底）
const TRAP_BURST_TIME = 0.45;
const TRAP_RING = { blast: { start: 0.3, end: 1.1 }, slow: { start: 0.5, end: 1 }, root: { start: 0, end: 2.5 } };
function trapRingR(kind, r, k) { const g = TRAP_RING[kind]; return r * (g.start + (g.end - g.start) * k); }
function trapReach(kind, d, r) { const g = TRAP_RING[kind]; return ringReach(d, r, TRAP_BURST_TIME, 1, g.start, g.end); }
class TrapBurstEffect extends TimedEffect {
    constructor(pos, r, kind) {
        super(pos, TRAP_BURST_TIME); this.r = r; this.kind = kind;
        const col = TRAP_COLORS[kind];
        if (kind === 'blast') { spawnParticles(pos.x, pos.y, col, 18, 160, 0.5, 3); spawnParticles(pos.x, pos.y, '#90A4AE', 8, 110, 0.6, 3); addShake(3); }
        else if (kind === 'slow') spawnParticles(pos.x, pos.y, '#E1F5FE', 14, 120, 0.5, 3);
        else spawnParticles(pos.x, pos.y, col, 10, 70, 0.5, 3);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, col = TRAP_COLORS[this.kind], x = this.pos.x, y = this.pos.y;
        ctx.save();
        if (this.kind === 'blast') {
            const g = this.r * 2.4 * (0.4 + 0.6 * k);
            ctx.globalAlpha = (1 - k) * 0.9;
            ctx.drawImage(getGlowSprite(col), x - g / 2, y - g / 2, g, g);
            ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 6 * (1 - k) + 1;
            ctx.beginPath(); ctx.arc(x, y, trapRingR('blast', this.r, k), 0, Math.PI * 2); ctx.stroke();
        } else if (this.kind === 'slow') {
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.fillStyle = '#E1F5FE';
            for (let i = 0; i < 8; i++) {
                const a = i * Math.PI / 4, rr = this.r * (0.3 + 0.7 * k);
                const cx = x + Math.cos(a) * rr, cy = y + Math.sin(a) * rr;
                ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6); ctx.lineTo(cx + Math.cos(a + 1.7) * 3, cy + Math.sin(a + 1.7) * 3); ctx.lineTo(cx - Math.cos(a) * 4, cy - Math.sin(a) * 4); ctx.lineTo(cx + Math.cos(a - 1.7) * 3, cy + Math.sin(a - 1.7) * 3); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
            ctx.globalAlpha = (1 - k) * 0.35; ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(x, y, trapRingR('slow', this.r, k), 0, Math.PI * 2); ctx.fill();
        } else {
            // 藤蔓從中心往外竄、再縮回去（同德魯伊種子落地）
            const grow = Math.min(1, trapRingR('root', 1, k));
            ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
            ctx.strokeStyle = '#558B2F'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
            for (let i = 0; i < 7; i++) {
                const a = i / 7 * Math.PI * 2, rr = this.r * grow;
                ctx.beginPath(); ctx.moveTo(x, y);
                ctx.quadraticCurveTo(x + Math.cos(a + 0.7) * rr * 0.6, y + Math.sin(a + 0.7) * rr * 0.6 - 8, x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.6);
                ctx.stroke();
            }
            ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 雙流派「元素陷阱」：陷阱炸開時輪流帶火、冰、雷 ----------
const ELEM_TRAP_ORDER = ['fire', 'ice', 'thunder'], ELEM_TRAP_CHAIN_RANGE = 120;
function elementalTrap(c, r, dmg) {
    const e = elfState(), el = ELEM_TRAP_ORDER[(e.elemTrapIdx = ((e.elemTrapIdx || 0) + 1) % ELEM_TRAP_ORDER.length)];
    const rSq = r * r, inside = [];
    monsterGrid.forEachInRadius(c, r, m => { if (m.isAlive && distanceSq(m.pos, c) <= rSq) inside.push(m); });
    if (el === 'fire') for (const m of inside) m.takeDamage(dmg * ELEM_TRAP_FIRE);
    if (el === 'ice') for (const m of inside) if (!(m instanceof BossMonster)) m.applySlow(0.95, ELEM_TRAP_FREEZE);
    if (el === 'thunder') {
        const near = [], cr = ELEM_TRAP_CHAIN_RANGE;
        monsterGrid.forEachInRadius(c, cr, m => { if (m.isAlive && distanceSq(m.pos, c) <= cr * cr) near.push(m); });
        near.sort((a, b) => distanceSq(a.pos, c) - distanceSq(b.pos, c));
        for (const m of near.slice(0, ELEM_TRAP_CHAINS)) { m.takeDamage(dmg); gameState.visualEffects.push(new ZapEffect(c, m.pos)); }
    }
    addWorldFx({ kind: 'ring', x: c.x, y: c.y, r0: r * 0.3, r1: r * 1.1, life: 0.4, color: ELEM_COLORS[el], width: 6 });
    spawnParticles(c.x, c.y, ELEM_COLORS[el], 12, 100, 0.45, 3);
}
// 連中：箭從精靈射來的那一側插在目標身上（箭頭沒入、箭尾朝精靈），一支比一支多、往兩邊散開；
// 最多畫 FOCUS_DRAWN 支，再多就在頭上寫數字。箭羽用亮綠、比平射的箭大一號：跟滿天的箭雨分得出來
// 插的位置：在身體朝精靈那一面，沿著跟精靈連線垂直的方向一支一支排開（FOCUS_SLOTS 是相對身體寬度的位置與上下錯開），
// 每支稍微歪一點；箭頭藏進身體（只畫箭尾那 FOCUS_SHOW 長），不要從同一點放射出去（那樣像一把扇子）
const FOCUS_DRAWN = 8, FOCUS_FEATHER = '#CCFF90', FOCUS_SHAFT = '#BCAAA4', FOCUS_SCALE = 1.35, FOCUS_SHOW = 19, FOCUS_SINK = 5, FOCUS_WOUND = 'rgba(40,20,30,0.75)';
const FOCUS_SLOTS = [[0, 0, 0.1], [-0.5, -0.35, -0.4], [0.5, 0.25, 0.35], [-0.2, 0.6, -0.15], [0.3, -0.65, 0.25], [-0.8, 0.2, -0.55], [0.8, -0.15, 0.5], [0.05, -1, -0.2]];
function drawFocusArrows(ctx) {
    const e = elfState(), m = e.focusM, p = gameState.player;
    if (!bl('focusShot') || !m || !m.isAlive || !e.focusN || !inView(m.pos)) return;
    const shown = Math.min(e.focusN, FOCUS_DRAWN), w = Math.min(m.radius, m.imageHeight * 0.3), cy = m.pos.y;
    const a = Math.atan2(p.pos.y - cy, p.pos.x - m.pos.x), ux = Math.cos(a), uy = Math.sin(a);
    for (let i = 0; i < shown; i++) {
        const [across, along, tilt] = FOCUS_SLOTS[i];
        ctx.save();
        // 身體中心往精靈那一面推一點，再沿垂直方向排開
        ctx.translate(m.pos.x + ux * w * 0.3 - uy * across * w + ux * along * w * 0.6, cy + uy * w * 0.3 + ux * across * w + uy * along * w * 0.6);
        ctx.rotate(a + Math.PI + tilt);
        ctx.scale(FOCUS_SCALE, FOCUS_SCALE);
        // 入口一個小暗點（箭扎進去的洞），箭頭那一截藏進身體
        ctx.fillStyle = FOCUS_WOUND; ctx.beginPath(); ctx.ellipse(0, 0, 1.6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.rect(-FOCUS_SHOW - 1, -5, FOCUS_SHOW, 10); ctx.clip();
        ctx.translate(-FOCUS_SINK, 0);
        drawArrowShape(ctx, FOCUS_SHAFT, FOCUS_FEATHER);
        ctx.restore();
    }
    if (e.focusN > FOCUS_DRAWN) spawnFloatTextOnce(m, e.focusN);
}
// 超過畫得下的支數時，頭上寫目前幾支（每多一支換一次字）
function spawnFloatTextOnce(m, n) {
    const e = elfState();
    if (e.focusShown === n) return;
    e.focusShown = n;
    spawnFloatText(m.pos.x, m.pos.y - m.imageHeight * 0.6, `×${n}`, FOCUS_FEATHER, 13, 0.5);
}
// 雙流派「鷹眼標記」：被鷹抓過的怪頭上一根金色的鷹羽
function drawHawkMarks(ctx) {
    if (!bl('hawkMark')) return;
    for (const m of gameState.monsters) {
        if (!m.isAlive || !(m.hawkMarkUntil > worldTime) || !inView(m.pos)) continue;
        const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.5 - 12, left = m.hawkMarkUntil - worldTime;
        ctx.save();
        ctx.globalAlpha = Math.min(1, left / 0.5);
        ctx.translate(x, y); ctx.rotate(-0.5 + Math.sin(worldTime * 3 + x) * 0.1);
        ctx.beginPath(); ctx.moveTo(0, 9); ctx.quadraticCurveTo(-6, 0, 0, -9); ctx.quadraticCurveTo(6, 0, 0, 9); ctx.closePath();
        ctx.fillStyle = '#FFD54F'; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.strokeStyle = '#8D6E63'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(0, -7); ctx.moveTo(0, -2); ctx.lineTo(-3, -5); ctx.moveTo(0, 2); ctx.lineTo(3, -1); ctx.stroke();
        ctx.restore();
    }
}

// ---------- 傳說「獵人之網」：陷阱炸開時撒出一張網 ----------
function castNet(c, r) {
    const rSq = r * r;
    monsterGrid.forEachInRadius(c, r, m => {
        if (!m.isAlive || distanceSq(m.pos, c) > rSq) return;
        m.applySlow(m instanceof BossMonster ? NET_BOSS_SLOW : 1, NET_TIME);
    });
    elfState().nets.push({ x: c.x, y: c.y, r, life: NET_TIME, spin: Math.random() * Math.PI });
}
// 網：菱形網眼的繩網（兩組斜繩，裁在一圈粗的邊繩裡）、邊繩上綁著鉛墜，先往外張開、最後淡掉。
// 不要畫成「放射線＋同心圓」：那是蜘蛛網的樣子
const NET_ROPE = '#D7CCC8', NET_RIM = '#A1887F', NET_WEIGHT = '#546E7A', NET_MESH = 14, NET_WEIGHTS = 8, NET_OPEN = 0.18, NET_FADE = 0.35, NET_FLAT = 0.8;
function drawNet(ctx, n) {
    const age = NET_TIME - n.life, open = Math.min(1, age / NET_OPEN), r = n.r * (0.35 + 0.65 * open), ry = r * NET_FLAT;
    ctx.save();
    ctx.globalAlpha = Math.min(1, n.life / NET_FADE);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.save();
    ctx.beginPath(); ctx.ellipse(n.x, n.y, r, ry, 0, 0, Math.PI * 2); ctx.clip();
    ctx.translate(n.x, n.y); ctx.rotate(n.spin);
    for (const [col, lw] of [[SHAPE_OUTLINE, 3], [NET_ROPE, 1.4]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        for (let c = -r * 1.5; c <= r * 1.5; c += NET_MESH) {
            ctx.moveTo(c - r * 1.5, -r * 1.5); ctx.lineTo(c + r * 1.5, r * 1.5);
            ctx.moveTo(c + r * 1.5, -r * 1.5); ctx.lineTo(c - r * 1.5, r * 1.5);
        }
        ctx.stroke();
    }
    ctx.restore();
    for (const [col, lw] of [[SHAPE_OUTLINE, 5], [NET_RIM, 2.4]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.ellipse(n.x, n.y, r, ry, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = NET_WEIGHT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
    for (let i = 0; i < NET_WEIGHTS; i++) {
        const a = n.spin + i * Math.PI * 2 / NET_WEIGHTS;
        ctx.beginPath(); ctx.arc(n.x + Math.cos(a) * r, n.y + Math.sin(a) * ry, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}

// ---------- 傳說「狐火」：靈狐咬一口，點起一團追著怪飛的狐火 ----------
function lightFoxfire(fox) {
    const e = elfState();
    if (e.foxfires.length >= FOXFIRE_MAX) return;
    e.foxfires.push({ x: fox.pos.x, y: fox.pos.y - 10, vx: randomInRange(-40, 40), vy: -80, life: FOXFIRE_LIFE, dmg: fox.attack * FOXFIRE_SHARE, target: null, seed: Math.random() * 6 });
}
function updateFoxfires(dt) {
    const e = elfState(), STEER = 6;
    for (let i = e.foxfires.length - 1; i >= 0; i--) {
        const f = e.foxfires[i];
        f.life -= dt;
        if (!f.target || !f.target.isAlive) { const m = monsterGrid.nearestShared(f, FOXFIRE_SEEK); f.target = m && m.isAlive ? m : null; }
        if (f.target) {
            const dx = f.target.pos.x - f.x, dy = f.target.pos.y - f.y, d = Math.hypot(dx, dy) || 1;
            if (d <= f.target.radius + 6) {
                const rSq = FOXFIRE_RADIUS * FOXFIRE_RADIUS;
                monsterGrid.forEachInRadius(f, FOXFIRE_RADIUS, m => { if (m.isAlive && distanceSq(m.pos, f) <= rSq) m.takeDamage(f.dmg); });
                if (inView(f)) { spawnParticles(f.x, f.y, FOXFIRE_COLOR, 10, 90, 0.4, 3); spawnParticles(f.x, f.y, FOXFIRE_CORE, 5, 50, 0.3, 2); }
                e.foxfires.splice(i, 1);
                continue;
            }
            const k = Math.min(1, dt * STEER);
            f.vx += (dx / d * FOXFIRE_SPEED - f.vx) * k; f.vy += (dy / d * FOXFIRE_SPEED - f.vy) * k;
        } else f.vy -= 20 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.life <= 0) { if (inView(f)) spawnParticles(f.x, f.y, FOXFIRE_COLOR, 4, 30, 0.3, 2); e.foxfires.splice(i, 1); }
    }
}
// 狐火：一團青藍色的鬼火，火舌朝飛行的反方向拖，一閃一閃（我方特效不用紅）
const FOXFIRE_COLOR = '#26C6DA', FOXFIRE_CORE = '#E0F7FA';
function drawFoxfire(ctx, f) {
    const sp = Math.hypot(f.vx, f.vy) || 1, ux = f.vx / sp, uy = f.vy / sp, flick = 1 + 0.15 * Math.sin(worldTime * 25 + f.seed);
    const tail = 17 * flick, w = 7 * flick;
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.drawImage(getGlowSprite(FOXFIRE_COLOR), f.x - 20, f.y - 20, 40, 40);
    ctx.globalAlpha = Math.min(1, f.life / 0.2);
    const flame = (s) => {
        ctx.beginPath();
        ctx.moveTo(f.x - ux * tail * s, f.y - uy * tail * s);
        ctx.quadraticCurveTo(f.x - uy * w * s, f.y + ux * w * s, f.x + ux * w * 0.9 * s, f.y + uy * w * 0.9 * s);
        ctx.quadraticCurveTo(f.x + uy * w * s, f.y - ux * w * s, f.x - ux * tail * s, f.y - uy * tail * s);
        ctx.closePath();
    };
    flame(1); ctx.fillStyle = FOXFIRE_COLOR; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
    flame(0.55); ctx.fillStyle = FOXFIRE_CORE; ctx.fill();
    ctx.restore();
}

// ---------- 大招：箭雨 ----------
function useArrowRain() {
    const e = elfState(), p = gameState.player;
    e.rainT = ELF.rain.duration; e.rainTick = 0; e.rainKills = 0;
    spawnFloatText(p.pos.x, p.pos.y - 40, '箭雨！', '#B2EBF2', 18, 1.2, 'arrowrain');
    addShake(4);
    Sfx.play('nova');
    gameState.ultCooldown = ELF.rain.cooldown;
    gameState.run.novas++;
    stats().novas++;
    return true;
}
// 每一箭落地才扣血（見 afterDelay）。已經有夠多箭在路上、落地就會死的怪不再挑，箭分給別隻
function rainVolley() {
    const e = elfState();
    const pool = gameState.monsters.filter(m => m.isAlive && !m.stealthed && inView(m.pos) && m.currentHealth > (m.rainIncoming || 0));
    const dmg = ELF.rain.damage * schoolGrowthMult('arrowPower');
    for (let i = 0; i < ELF.rain.perTick + blessVal('downpour') && pool.length; i++) {
        const m = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        m.rainIncoming = (m.rainIncoming || 0) + dmg;
        gameState.visualEffects.push(new FallingShotEffect(m.pos, 'rainArrow', RAIN_TRAIL, m));
        afterDelay(FALL_SHOT.fall, () => {
            m.rainIncoming -= dmg;
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, RAIN_TRAIL, 4, 70, 0.3, 2.5);
            if (!m.isAlive) { e.rainKills++; gameState.run.novaBest = Math.max(gameState.run.novaBest, e.rainKills); }
        });
    }
}
// 箭雨的箭：跟平射同一支箭，放大、木桿換淺色（暗色地面上才看得到一整片落下來），落下時拖淡青色殘影
const RAIN_AMBIENT_PER_SEC = 45, RAIN_TRAIL = '#B2EBF2', RAIN_ARROW_SCALE = 1.45;
SHAPE_SPRITES.rainArrow = { len: 28 * RAIN_ARROW_SCALE, wid: 8 * RAIN_ARROW_SCALE, spin: 0, draw: g => { g.scale(RAIN_ARROW_SCALE, RAIN_ARROW_SCALE); drawArrowShape(g, '#D7CCC8', '#66BB6A'); } };

// ---------- 月光箭：貫穿怪最多的那個方向 ----------
function moonBeam(p) {
    const e = elfState();
    let best = null, bestN = 0;
    for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
        let n = 0;
        for (const m of gameState.monsters) {
            if (!m.isAlive) continue;
            const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, along = dx * ux + dy * uy;
            if (along > 0 && along < MOONBEAM_LENGTH && Math.abs(dx * -uy + dy * ux) < MOONBEAM_WIDTH) n++;
        }
        if (n > bestN) { bestN = n; best = { ux, uy }; }
    }
    if (!best) return;
    const dmg = MOONBEAM_DAMAGE * schoolGrowthMult('arrowPower');
    for (const m of gameState.monsters) {
        if (!m.isAlive) continue;
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, along = dx * best.ux + dy * best.uy;
        if (along > 0 && along < MOONBEAM_LENGTH && Math.abs(dx * -best.uy + dy * best.ux) < MOONBEAM_WIDTH) m.takeDamage(dmg);
    }
    e.beams.push({ x: p.pos.x, y: p.pos.y, ux: best.ux, uy: best.uy, life: 0.5 });
    addShake(3);
}

// ---------- 鹿鳴：一群鹿從畫面一端衝到另一端（跟夥伴一樣，森林之友的卡每張乘上去） ----------
function startStampede(p) {
    const e = elfState(), left = Math.random() < 0.5;
    const y0 = p.pos.y + randomInRange(-60, 60), x0 = p.pos.x + (left ? -1 : 1) * (view.cssW / view.zoom / 2 + 60);
    const dmg = STAMPEDE_DAMAGE * unitCardMult('Companion');
    for (let i = 0; i < deerCount(); i++) e.deer.push({ x: x0 - (left ? 1 : -1) * i * 26, y: y0 + randomInRange(-STAMPEDE_WIDTH / 2, STAMPEDE_WIDTH / 2), vx: (left ? 1 : -1) * STAMPEDE_SPEED, dist: 0, dmg, hit: new Set() });
}
function updateStampede(dt) {
    const e = elfState(), maxDist = view.cssW / view.zoom + 240;
    for (let i = e.deer.length - 1; i >= 0; i--) {
        const d = e.deer[i];
        d.x += d.vx * dt; d.dist += Math.abs(d.vx * dt);
        monsterGrid.forEachInRadius(d, 22, m => { if (m.isAlive && !d.hit.has(m) && distanceSq(m.pos, d) < 22 * 22) { d.hit.add(m); m.takeDamage(d.dmg); if (m.isAlive && !(m instanceof BossMonster)) m.knockVel = { x: Math.sign(d.vx) * 160, y: randomInRange(-60, 60) }; } });
        if (d.dist > maxDist) e.deer.splice(i, 1);
    }
}

// ---------- 畫面 ----------
function drawElfHud(ctx, p) {
    const e = elfState();
    // 腳底抹油：加速期間身後拖著幾道青色的速度線（往移動的反方向），快沒了就變淡
    if (e.rushT > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, e.rushT / 0.4) * 0.85;
        ctx.strokeStyle = BACK_RUSH_COLOR; ctx.lineCap = 'round';
        const nx = -e.my, ny = e.mx;
        for (let i = 0; i < 4; i++) {
            const off = (i - 1.5) * 9, flick = (worldTime * 9 + i * 0.37) % 1;
            const sx = p.pos.x - e.mx * (14 + flick * 10) + nx * off, sy = p.pos.y - e.my * (14 + flick * 10) + ny * off;
            const len = 16 + (i % 2) * 10;
            ctx.lineWidth = 3 - (i % 2);
            ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - e.mx * len, sy - e.my * len); ctx.stroke();
        }
        ctx.restore();
    }
    // 疾風箭：腳下一排小點，射一支亮一顆，亮滿下一支就是疾風箭
    if (bl('windArrow')) {
        const W = WIND_ARROW, n = W.every - 1, lit = e.windN % W.every, y = p.pos.y + p.imageHeight * 0.55;
        ctx.save();
        ctx.lineWidth = 1.5; ctx.strokeStyle = '#1b1424';
        for (let i = 0; i < n; i++) {
            ctx.fillStyle = i < lit ? W.color : 'rgba(255,255,255,0.25)';
            ctx.beginPath(); ctx.arc(p.pos.x + (i - (n - 1) / 2) * W.pipGap, y, W.pipR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
    // 移動中射速加成時，腳下一圈風
    if (!elfMoving()) return;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#B2EBF2'; ctx.lineWidth = 2;
    const t = worldTime * 6;
    ctx.beginPath(); ctx.ellipse(p.pos.x, p.pos.y + p.imageHeight * 0.4, 18, 6, 0, t % (Math.PI * 2), t % (Math.PI * 2) + Math.PI * 1.2); ctx.stroke();
    ctx.restore();
}
function drawElfWorld(ctx) {
    const e = elfState();
    for (const t of e.traps) {
        if (t.fly) {
            // 飛行中：沿弧線從主角飛到怪腳下、邊飛邊轉，後面拖一道金色殘影
            const k = 1 - t.fly.t / TRAP_THROW.time, s = TRAP_SIZE * t.scale;
            const x = t.fly.x + (t.x - t.fly.x) * k, y = t.fly.y + (t.y - t.fly.y) * k - Math.sin(k * Math.PI) * TRAP_THROW.arc;
            ctx.save();
            ctx.globalAlpha = 0.5;
            ctx.drawImage(getGlowSprite(TRAP_BIG_COLOR), x - s * 0.7, y - s * 0.7, s * 1.4, s * 1.4);
            ctx.globalAlpha = 1;
            ctx.translate(x, y); ctx.rotate(k * Math.PI * 2 * TRAP_THROW.spins);
            ctx.drawImage(trapSprite(t.kind), -s / 2, -s / 2, s, s);
            ctx.restore();
            continue;
        }
        if (!inView(t)) continue;
        const s = TRAP_SIZE * t.scale, pulse = 0.5 + 0.5 * Math.sin(worldTime * 3 + t.x);
        ctx.globalAlpha = 0.25 + 0.25 * pulse;
        ctx.drawImage(getGlowSprite(TRAP_COLORS[t.kind]), t.x - s * 0.8, t.y - s * 0.8, s * 1.6, s * 1.6);
        ctx.globalAlpha = 1;
        ctx.drawImage(trapSprite(t.kind), t.x - s / 2, t.y - s / 2, s, s);
        // 大陷阱：外面一圈慢慢轉的金色虛線，跟一般陷阱分得開
        if (t.big) {
            ctx.save();
            ctx.strokeStyle = TRAP_BIG_COLOR; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]); ctx.lineDashOffset = -worldTime * 20;
            ctx.beginPath(); ctx.arc(t.x, t.y, s * 0.62, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
    }
    for (const b of e.beams) {
        ctx.save();
        ctx.globalAlpha = b.life * 1.6;
        ctx.strokeStyle = '#E3F2FD'; ctx.lineWidth = MOONBEAM_WIDTH * 0.6 * b.life * 2;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + b.ux * MOONBEAM_LENGTH, b.y + b.uy * MOONBEAM_LENGTH); ctx.stroke();
        ctx.restore();
    }
    for (const n of e.nets) if (inView(n)) drawNet(ctx, n);
    drawHawkMarks(ctx);
    drawFocusArrows(ctx);
    for (const f of e.foxfires) if (inView(f)) drawFoxfire(ctx, f);
    const deer = images.deer;
    if (deer) for (const d of e.deer) {
        if (!inView(d)) continue;
        const w = 40, h = w * deer.naturalHeight / deer.naturalWidth;
        ctx.save();
        ctx.translate(d.x, d.y);
        if (d.vx < 0) ctx.scale(-1, 1);
        ctx.drawImage(deer, -w / 2, -h / 2, w, h);
        ctx.restore();
    }
}

// ---------- 夥伴：靈狐（近戰、快）與鷹（俯衝、出手慢但痛）輪流 ----------
class Companion extends SummonUnit {
    constructor(x, y, level, p) {
        super(x, y, CONFIG.companion, level, p);
        this.setKind(gameState.units.Companion.count % 2 ? 'hawk' : 'fox');
    }
    setKind(kind) {
        this.kind = kind;
        this.config = kind === 'hawk' ? CONFIG.hawk : CONFIG.companion;
        const img = images[this.config.imageName];
        this.radius = this.config.radius;
        if (img) {
            this.image = img;
            this.imageWidth = this.radius * this.config.imgScaleMultiplier;
            this.imageHeight = this.imageWidth * img.naturalHeight / img.naturalWidth;
            this._spriteW = null; this._flashSprites = null;
        }
        this.refreshStats();
    }
    computeStats() {
        super.computeStats();
        const sp = 1 + blessVal('foxSwift');
        this.moveSpeed *= sp;
        this.attackSpeed *= sp;
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const hits = 1 + (rareLv('wildfriends') >= 1 ? 1 : 0);
        for (let i = 0; i < hits && t.isAlive; i++) t.takeDamage(this.attack);
        this.healFromDamage(this.attack);
        if (this.kind === 'hawk') {
            spawnParticles(t.pos.x, t.pos.y, '#D7CCC8', 6, 70, 0.35, 2);
            if (bl('hawkMark') && t.isAlive) t.hawkMarkUntil = worldTime + HAWK_MARK_TIME;
            if (bl('hawkDive') && t.isAlive && !(t instanceof BossMonster) && !t.isElite) t.stun(hawkDiveTime());
        }
        else if (bl('foxfire')) lightFoxfire(this);
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(this.pos, t.pos); gameState.visualEffects.push(fx); }
        const sync = elfMoving() ? 1 + blessVal('compSync') : 1;
        this.attackCooldown = 1 / (this.attackSpeed * sync);
    }
    die() {
        if (!this.isAlive) return;
        this.isAlive = false;
        gameState.units.Companion.count--;
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#FFE082', 12, 70, 0.5);
        updateUI();
    }
}
