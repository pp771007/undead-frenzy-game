// 吸血鬼 · 血月伯爵（規劃見 docs/characters.md 第 6 節）
// 核心是「血就是錢」：怪掉的是血珠，撿到先補自己的血、補滿才存進血池；召喚、升級花血池，不夠就拿自己的血付。
// 被打倒的怪有機率站起來成為眷屬，保留原本的能力（遠程怪會射血彈、巫醫會幫你補血、腐屍死了會爆）——
// 這局的軍隊長什麼樣，取決於這局遇到了什麼怪。白天吸血鬼被曬傷、眷屬變弱；入夜眷屬強化。
// 典故：斯拉夫民間的 upir（被害者死後也起身成為同類、能化身為狼、怕大蒜與聖物）。

import { getIconImage, iconDataUrl } from './icons.js';
import { CLASSES } from './registry.js';
import { gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { monsterGrid, summonGrid, touchesBand, touchesBlob, touchesSector, wavyEdge } from './spatial.js';
import { camera, drawImageAt, inView, spriteOnce, view } from './view.js';
import { distanceSq, normalizeVector, randomInRange } from './util.js';
import { CONFIG } from './config.js';
import { updateUI } from './hud.js';
import { afterDelay, ringReach } from './skills.js';
import { BOSS_CONFIG_BY_ID, BOSS_ID_OF, BossMonster } from './bosses.js';
import { ThiefMonster } from './foes.js';
import { afterDuelWin } from './arena.js';
import { exposeMonster, monsterLook } from './monsters.js';
import { BOLT_STYLES, SHAPE_OUTLINE, SHAPE_SPRITES, traceBlob } from './projectiles.js';
import { SummonUnit, healHero } from './units.js';
import { onSummonDeath } from './corpse.js';
import { addWorldFx } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { OPTIONAL_ART, SWARM_REFILL, UNIT_TYPES, getMoveVector, getProjectileFromPool, getVisualEffectFromPool, images } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, schoolLearned, secText, stepUp, summonCap, timesText, unitStacks } from './blessings.js';
// 卡面不寫小數：饗宴（每隻回 0.4%）寫成「每打倒 KIN_FEAST_TEXT_KILLS 隻回幾 %」，長夜（每隻晚 0.15 秒）寫成「每打倒 LONG_NIGHT_TEXT_KILLS 隻晚幾秒」
const KIN_FEAST_TEXT_KILLS = 5;
const LONG_NIGHT_TEXT_KILLS = 20;
import { META_SUMMON_HP, classMeta, heroHpScale, heroStrike, stats } from './meta.js';
import { SlashEffect, TimedEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';

const VAMPIRE = {
    baseHealth: 90,
    moveSpeed: 100,
    // 普攻「血之飛刃」：射程內最近的怪，命中時吸 leech 的傷害回血。不跟著波數長：血魔法（bladePower）、月夜（nightPower）各自一條成長，取高的那條（bladeMult）
    blade: { interval: 0.7, range: 170, damage: 16, leech: 0.15 },
    // 撿到 1 點血珠補幾點血（補滿才存進血池）。月夜、血魔法要貼著怪打，靠這個撐住
    hpPerBlood: 1,
    // 晝夜：只有開戰中才走時間；白天 dayTime 秒、黑夜 nightTime 秒輪流
    dayTime: 20, nightTime: 20,
    // 白天每秒曬掉最大血量的 sunBurn（不會曬到 sunFloor 以下）、眷屬傷害 ×dayMult；黑夜眷屬 ×nightMult
    sunBurn: 0.005, sunFloor: 0.4, dayMult: 0.8, nightMult: 1.25,
    // 轉化：打倒的怪站起來的機率（入夜 ×nightConvert）；眷屬上限看眷屬卡（UNIT_TYPES.Thrall.card）
    convertChance: 0.08, nightConvert: 1.5, convertRange: 170,
    // 血月（月夜派的招式卡）：立刻入夜 duration 秒，全軍狂暴、飛刃吸血 ×leechMult、飛刃與撕咬傷害 ×heroMult
    bloodMoon: { cooldown: 20, duration: 10, leechMult: 3, heroMult: 3 },
};

OPTIONAL_ART.vampire = 'vampire.webp';
OPTIONAL_ART.blood_bat = 'blood_bat.webp';
OPTIONAL_ART.blood_wolf = 'blood_wolf.webp';
// 吸血鬼的攻擊、特效用夜紫：紅色是警示色，留給敵人與危險
BOLT_STYLES.nightblade = { glowIn: 'rgba(209, 196, 255, 0.9)', glowMid: 'rgba(124, 77, 255, 0.4)', glowOut: 'rgba(124, 77, 255, 0)', body: '#7C4DFF', core: '#EDE7F6' };
const VAMP_ATTACK_COLOR = '#7C4DFF', VAMP_ATTACK_DARK = '#4527A0';

// 眷屬的共通設定；每隻實際的數值照牠生前是什麼怪（thrallConfig）
const THRALL_COMMON = {
    targetSearchRadius: 170, returnDistance: 45, avoidanceRadius: 13, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 30, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
    upgradeBonus: 0.15, projectileSpeed: 300, projectileRadius: 4, projectileColor: VAMP_ATTACK_COLOR, boltStyle: 'nightblade',
};
// 生前的血量、攻擊乘上這個倍數（怪的基礎值是給「一大群」用的，眷屬一隻要頂一隻）；沒有攻擊力的怪（巫醫、血瞳）給 minAtk
const THRALL_HP_MULT = 6, THRALL_ATK_MULT = 3.5, THRALL_MIN_HP = 48, THRALL_MIN_ATK = 9;
const THRALL_RANGED_RANGE = 150;
// 眷屬保留原本的能力：照怪的種類分幾種打法（沒列到的：射程夠遠就是遠程，其他近戰）
const THRALL_ARCHE = { WitchDoctor: 'mender', GravePriest: 'mender', Bloater: 'bomber', CorpseWorm: 'burrower', BloodEye: 'ranged', Spitter: 'ranged' };
const MENDER_HEAL = 0.08, MENDER_RADIUS = 130, MENDER_HERO_BELOW = 0.7;
const BOMBER_RADIUS = 55, BOMBER_MULT = 3;
// 鑽地者咬下去，身邊 RADIUS 內的其他怪各挨這一口的 SPLASH 倍
const BURROWER_RADIUS = 40, BURROWER_SPLASH = 0.6;
const THRALL_TINT = '#CE93D8', THRALL_TINT_STRENGTH = 0.45;

CONFIG.thrall = { ...THRALL_COMMON, type: 'Thrall', radius: 11, color: '#CE93D8', imageName: 'basic_melee', imgScaleMultiplier: 3,
    baseHealth: 40, baseAttack: 8, attackRange: 22, attackSpeed: 1, moveSpeed: 80 };
CONFIG.bloodBat = {
    ...THRALL_COMMON, type: 'BloodBat', imageName: 'blood_bat', color: '#9575CD', radius: 9, imgScaleMultiplier: 3.6,
    baseHealth: 140, baseAttack: 12, attackRange: 20, attackSpeed: 1.4, moveSpeed: 150, upgradeBonus: 0.14,
};
// 血爆（血魔法的招式卡）：每 interval 秒花自己 hpCost 的血炸開身邊。上一發之後掉的血（挨打＋血爆自己花的，佔最大血量幾成、最多 1 成整）
// 每 1 成整多 lostBonus 倍傷害，炸完歸零。算的是「掉了多少」不是「剩多少」：吸血鬼補血很快（飛刃吸血、血珠、回流），
// 照剩多少算的話主角一直是滿血（實測第 3～5 大波平均 97～100%），越殘越痛從來不會發生；照掉多少算，補回來也不抵銷，站進怪堆就是蓄力。
// 不跟著波數長：靠血魔法各張卡的效果疊起來
const BLOOD_BURST = { interval: 3.5, radius: 80, damage: 65, hpCost: 0.04, lostBonus: 2.5, lostCap: 1 };
// ---- 血魔法補到 14 種：傷害都是血爆傷害（burstDamage，含蓄的血）的倍數 ----
// 血盾：每次血爆後 time 秒內，擋下 steps 下攻擊
const BLOOD_WARD = { steps: [1, 2, 3, 4, 5, 6], time: 1.5 };
// 血矛：每第 every 次血爆，朝最近的 steps 隻怪射出穿透一整排的血矛（長 len、半寬 half），每根 mult 倍
const BLOOD_LANCE = { every: 3, steps: [1, 2, 3, 4, 5, 6], len: 300, half: 9, mult: 0.8, time: 0.32, reach: 320 };
// 血步：你每走 walk 的路留下一個血腳印（留 life 秒），怪踩上去（trig 內）就炸開 r 內 per 倍（每張多 perStep）
const BLOOD_STEP = { walk: 55, life: 4, r: 34, trig: 10, per: 0.5, perStep: 0.25, maxStep: 50, side: 6 };
function stridePer() { return BLOOD_STEP.per + BLOOD_STEP.perStep * Math.max(0, bl('bmStride') - 1); }
// 血陣：站著不動 still 秒，腳下畫出半徑 r 的血陣，之後每 tick 秒割陣裡的怪 per 倍（每張多 perStep）；一走就散
const BLOOD_CIRCLE = { still: 1, r: 92, tick: 1, per: 0.3, perStep: 0.15, grow: 0.4, spin: 0.6 };
function circlePer() { return BLOOD_CIRCLE.per + BLOOD_CIRCLE.perStep * Math.max(0, bl('bmCircle') - 1); }
// 血針：飛刃每打中 every 下（月狼的爪也算），身邊凝出 steps 根血針，hold 秒後各射向 reach 內一隻最近的怪（mult 倍）
const BLOOD_NEEDLE = { every: 4, steps: [2, 3, 4, 5, 6, 7], hold: 0.35, flight: 0.22, reach: 260, mult: 0.35, ring: 26 };
// 血漲：定時的血爆每打中一隻怪，下一次血爆的半徑就多 steps（炸完重新算）
const BLOOD_SWELL = { steps: [0.03, 0.04, 0.05, 0.06, 0.07, 0.08] };
// 血鏡：你挨打時，打你的怪挨一下血的反噬（per 倍，每張多 perStep）
const BLOOD_MIRROR = { per: 0.5, perStep: 0.25 };
function mirrorPer() { return BLOOD_MIRROR.per + BLOOD_MIRROR.perStep * Math.max(0, bl('bmMirror') - 1); }
// 血浪（稀有）：每次血爆再掀起一道血浪，從你腳下往外推到 reach（每秒 speed），碰到的怪各挨 mult 倍、往外推 knock（首領不推）
const BLOOD_TIDE = { reach: 460, speed: 640, mult: 0.6, knock: 200, band: 22 };
// 血心（稀有）：頭上一顆心臟每 beat 秒跳一下，在你身邊炸一圈小血爆（半徑 ×radius、傷害 ×mult），不花血、不用掉蓄的血
const BLOOD_HEART = { beat: 1, radius: 0.75, mult: 0.35, lift: 30 };
// ---- 眷屬補到 14 種：傷害都是那隻眷屬攻擊力的倍數 ----
// 號令：你站著不動 still 秒之後，每 every 秒叫 reach 內最近的 steps 隻眷屬去咬離你最近的怪（牠打完或死了才換）
const KIN_COMMAND = { still: 1, every: 0.5, reach: 360, steps: [2, 3, 4, 5, 6, 7], near: 220 };
// 衝撞：你在走路時，眷屬自己也在跑的話，撞到的怪挨 per 倍（每張多 perStep）、被撞開 knock（首領不撞開）；每隻眷屬每 cd 秒撞一次
const KIN_CHARGE = { per: 0.8, perStep: 0.4, cd: 0.6, knock: 240, minSpeed: 30 };
function kinChargePer() { return KIN_CHARGE.per + KIN_CHARGE.perStep * Math.max(0, bl('kinCharge') - 1); }
// 獻身：你的血少於 below 時，reach 內最近的眷屬化成血補你 steps 的血；每 cd 秒一次
const KIN_SACRIFICE = { below: 0.4, cd: 10, reach: 320, steps: [0.1, 0.14, 0.18, 0.22, 0.26, 0.3], flight: 0.45 };
// 獠牙：眷屬每咬 every 口（全部的眷屬一起數），那一口多撕一下（攻擊力 × per，每張多 perStep）
const KIN_FANG = { every: 4, per: 2, perStep: 1 };
function kinFangPer() { return KIN_FANG.per + KIN_FANG.perStep * Math.max(0, bl('kinFang') - 1); }
// 血咒：眷屬被打倒時，打倒牠的怪被詛咒，steps 秒內挨打 mult 倍痛
const KIN_CURSE = { steps: [3, 4, 5, 6, 7, 8], mult: 1.5 };
// 復仇：你挨打時，reach 內最近的 steps 隻眷屬各咬打你的那隻一口（攻擊力 × mult）
const KIN_VENGE = { reach: 240, steps: [2, 3, 4, 5, 6, 7], mult: 1, gap: 0.05 };
// 血甲：每 every 秒所有眷屬披上血甲，擋下 steps 下攻擊
const KIN_ARMOR = { every: 10, steps: [1, 2, 3, 4, 5, 6] };
// 血脈（稀有）：reach 內有眷屬時，你受的傷少 share，那份平分給身邊的眷屬
const KIN_BOND = { reach: 220, share: 0.5 };
// 齊射（稀有）：你丟出飛刃時，每隻眷屬也朝自己身邊 range 內最近的怪丟一把（飛刃傷害 × mult，不吸血）
const KIN_VOLLEY = { range: 200, mult: 0.4 };
// 蓄力血環：主角腳下一圈橢圓，掉的血蓄到多少就填多長；蓄得越滿越粗、繞著它轉的血滴越多。
// 比身體寬、從左邊往上填：後半圈被身體擋住，先填看得到的那段
const CHARGE_RING = { rx: 30, ry: 11, width: 2, widthFull: 6, drops: 6, spin: 2.2, start: Math.PI * 0.8, track: 'rgba(124, 77, 255, 0.3)', drop: '#D1C4E9' };
// 血印（卡）：血爆打中的怪留下血印 time 秒（記下那一下血爆傷害的卡上幾成），被飛刃（或月狼的爪擊）打中時炸開扣掉、血印消失。
// 換掉「沸血」（血爆傷害 +%）：血爆和飛刃各打各的，有了血印才接在一起
const BLOOD_MARK = { time: 4 };
// 血債（卡）：血爆打中的怪背上血債 time 秒；你每掉最大血量的 1%（挨打、血爆花的血都算），背債的怪平分扣 per（每張多 per）。
// 換掉「血刃」（飛刃多射：打單獨一隻首領等於主攻擊傷害翻倍，又不是血魔法自己的東西）。
// 平分：打單獨一隻首領時全扣在牠身上，被怪海圍住時攤開（怪海靠血爆、血沼）。
// 付債時從主角拉一道血線到背債的怪，同一隻 beamGap 秒內只拉一次（被一群蝙蝠一直咬時不會整片都是線）
// 無償血祭（傳說）：血爆花的血幾秒後補回來。不是「不花血」：掉血就是血魔法的力量來源（蓄力、血債），不花血等於拿了變弱
const FREE_BLOOD_BACK = 1;
const BLOOD_DEBT = { time: 4, per: 100, beamGap: 0.3, beamW: 2.4, color: '#9575CD', ring: 0.45, links: 10, alpha: 0.85 };
// 血疫（卡）：眷屬打倒的怪（沒轉成正式眷屬的那些）站起來當臨時眷屬 time 秒（每多一張多 per 秒），不佔上限、時間到散成一團紫霧；
// 臨時眷屬打倒的怪也會站起來（疫病一路傳下去，靠時間收掉）。換掉「血契」（眷屬的傷害 +%、變大）
const KIN_PLAGUE = { time: 4, per: 2, color: '#9575CD', mist: '#D1C4E9', mistChance: 0.08 };
function kinPlagueTime() { return KIN_PLAGUE.time + Math.max(0, bl('kinPlague') - 1) * KIN_PLAGUE.per; }

// 蝙蝠咬怪本身不回你血：回血全在「血線」這張卡上（卡上寫的就是全部，祝福規則第 11 條不加看不到的能力）。
// 原本天生回 25%、卡上寫「多 10%」：亂選拿幾張蝠群卡就有一群會回血的蝙蝠，探針量到亂選吸血鬼的回血六七成是它（詛咒 8 一大波回到 10 條血），
// 亂選不用搭就撐得住。傳說「蝠群風暴」卡上寫明吸血，那一段照它自己的 STORM_DRAIN
const STORM_DRAIN = 0.25;
// 傳說「不滅眷屬」：眷屬倒下時站起來的機率、站起來剩幾成血
const UNDYING_THRALL_CHANCE = 0.5, UNDYING_THRALL_HP = 0.5, UNDYING_RING = '#E1BEE7';

// 蝠群風暴：轉幾秒、繞多遠（每隻蝙蝠半徑錯開一點，看起來是一團不是一條線）、轉多快、每隻多久咬一次、咬的傷害倍率
const STORM_TIME = 5, STORM_RADIUS = 52, STORM_SPREAD = 22, STORM_SPIN = 3.2, STORM_BITE_EVERY = 0.3, STORM_HIT_RADIUS = 18, STORM_MULT = 1.5;
// 月狼：爪擊範圍、扇形角度、間隔、傷害是飛刃的幾倍（近戰要貼身，比遠程危險）、吸血倍率、夜裡移速
// 雙流派「蝠潮」：入夜後蝙蝠的上限 ×mult；天亮時多出來的蝙蝠往天上飛走（leave 秒內淡掉，不化血霧、不算倒下）。
// 換掉「蝠群護主」（身邊的蝙蝠替你擋傷害：要蝙蝠剛好在你身邊，玩家管不了）
const BAT_TIDE = { mult: 2, leave: 0.8, rise: 160 };
// 雙流派「血祭」：你血爆時，每隻眷屬花自己 cost 的血（扣不死），在自己身邊炸一圈血爆（範圍 radius 倍、傷害 share 倍）。
// 換掉「血之紐帶」（血爆替範圍裡的眷屬回血：要眷屬剛好站在你身邊，玩家管不了）
const BLOOD_RITE = { cost: 0.1, radius: 0.6, share: 0.5 };
const MOONWOLF_RANGE = 62, MOONWOLF_ARC = Math.PI * 0.75, MOONWOLF_EVERY = 0.55, MOONWOLF_MULT = 2.4, MOONWOLF_LEECH = 2, MOONWOLF_SPEED = 1.4;

// 血崩（血魔法稀有）：炸死的怪原地再炸一圈，範圍是血爆的 radius 倍、傷害是上一圈的 mult 倍（一圈比一圈弱，自己會停）
const BURST_CHAIN = { radius: 0.5, mult: 0.5 };
// 血沼：血爆在腳下留一灘，time 秒（每張多 per 秒）、範圍是血爆的 radius 倍；踩在上面的怪每 tick 秒受血爆 share 倍的傷害
const BLOOD_POOL = { time: 1.5, per: 0.5, radius: 0.6, share: 0.25, tick: 0.5 };
// 血影（卡）：血爆之後原地留下一個血影（你的紫色剪影），每 gap 秒在那裡再炸一次真的血爆（burstAt：血印、血債、回流、血崩照樣吃），
// 一共炸卡上那幾次（每張多一次），傷害是那一發血爆的 share 倍。血影不跟你走：衝過怪群時身後一路炸，站著不動就是同一群挨好幾次。
// 外觀：剪影 alpha 透明、越接近下一炸越亮（pulse），腳下一圈 ring 寬的橢圓照下一炸的倒數填滿，頭上幾顆小血滴是還剩幾炸；最後一炸完 fade 秒淡掉
const BLOOD_ECHO = { gap: 0.8, share: 0.35, tint: '#7C4DFF', tintStrength: 0.75, alpha: 0.4, pulse: 0.35, fade: 0.3, ring: 15, ringY: 0.42, dot: 2.6, dotGap: 7 };
// 血湧：被打到時有機率立刻血爆一次（不花血）；兩次之間至少隔 cd 秒，被一群怪圍著咬才不會每格都炸
const BLOOD_SURGE_CD = 0.6;
// 眷屬：饗宴（打倒怪你回幾成血）、嗜血（打倒怪自己回幾成血）、殉主（倒下時炸開，傷害是攻擊的幾倍、範圍）
const KIN_FEAST = 0.004, KIN_THIRST = 0.25, KIN_BURST = { mult: 1.5, radius: 55 };
// 撲殺（卡）：每隻眷屬每 every 秒（每張快 everyStep 秒）撲向 reach 內最近的怪：time 秒拋一道高 hop 的弧跳過去，
// 落地撕開身邊 radius 一圈，每隻挨牠攻擊的 mult 倍（算牠打的：饗宴、嗜血、血疫照樣認）。眷屬的近戰一次只打一隻，撲殺是牠們自己清一小群的手段；
// 遠程、巫醫變的也會撲（撲完照原本的打法）。附近沒怪就隔 retry 秒再找
const KIN_POUNCE = { every: 5, everyStep: 0.6, reach: 150, time: 0.32, hop: 26, radius: 42, mult: 2, retry: 0.3, claw: '#F3E5F5', dust: '#CE93D8' };
function kinPounceEvery() { return KIN_POUNCE.every - KIN_POUNCE.everyStep * Math.max(0, bl('kinPounce') - 1); }
const THIRST_COLOR = '#A5D6A7';
// 蝙蝠：超音波（每咬 every 口尖叫一聲，每張少咬 per 口（4 張是 3 口）；radius 內每一隻挨那隻蝙蝠一口的 mult 倍，咬的那隻也算 —— 單挑首領時才不是空卡）、血霧（倒下時化成的霧多大、慢多少、留幾秒、每張多幾秒）、
// 分裂（傳說：每咬幾口分出一隻、小蝙蝠活幾秒）、血線（咬一口畫一道線回到你身上的機率：四五十隻一起畫會糊成一片）
// every 從 7 起：上限 6 張時第 6 張是每 2 口叫一聲（從 6 起的話第 6 張每一口都叫）
const BAT_SONIC = { every: 7, per: 1, radius: 45, mult: 1, spark: '#EDE7F6' };
// 超音波的外觀：三圈音波從 r0 長到 radius（打到的範圍：碰到圈的怪），第 i 圈晚 lag、速度 speed 倍（1 是整個特效的時間長滿）
const SONIC_FX = { time: 0.4, r0: 8, speed: 1.6, lag: 0.18, alpha: 0.95 };
const BAT_MIST = { radius: 38, slow: 0.35, time: 1, per: 0.75, tick: 0.1, hold: 0.25 };
// 放血（卡）：蝙蝠每咬一口，那隻怪多一層流血（time 秒，每張多 per 秒）；每一層每秒扣那一口的 share 倍，每 tick 秒結算一次。
// 被一群蝙蝠圍著咬的怪層數疊得很快；單挑首領時整群蝙蝠都咬牠，層數最多。
// 外觀：怪身上往下滴夜紫的血，層數越多滴得越密（畫最多 drops 滴：只是畫面，流血本身不設上限），每滴 fall 秒落到腳下
const BAT_BLEED = { time: 2, per: 1, share: 0.25, tick: 0.25, drops: 6, fall: 0.7, size: 3.2, color: '#9575CD', light: '#D1C4E9' };
function batBleedTime() { return BAT_BLEED.time + BAT_BLEED.per * Math.max(0, bl('batBleed') - 1); }
const BAT_SPLIT = { every: 8, life: 8, scale: 0.72 };
const BAT_THREAD_CHANCE = 0.2;
// 月夜：撕咬（每幾秒、多近、傷害）、狼嚎（入夜後每 every 秒嚎一聲（每張快 everyStep 秒），嚎聲先打 reach 內最近的怪，
// 再從牠跳到 hop 內最近、還沒被這一聲打過的怪（都打過了就跳回打過的，只剩一隻就再打牠），一共 jumps 下，每跳隔 hopDelay 秒；每隻挨 damage（跟撕咬一樣是月夜自己的數字、吃夜裡的倍率，
// 不跟飛刃走：第 4 條）。不做成一圈（超音波、殉主）、一條線（俯衝）：第 5 條。
// 外觀：嚎的時候頭上浮出圖示（face 大、往上浮 cueRise、cueTime 秒）；每跳一道波浪狀的聲波線（waves 個波、振幅 amp）連到下一隻，
// 打到的怪身上一圈比牠大 ringPad 的音環（echo 秒，從 ringFrom 倍長到 ringFrom + ringGrow 倍）；線寬 outline／line
const NIGHT_HOWL = { every: 4, everyStep: 0.5, reach: 200, hop: 130, jumps: 5, damage: 240, hopDelay: 0.09,
    head: 0.5, face: 30, cueRise: 14, cueTime: 0.7, echo: 0.4, waves: 3, amp: 5, ringPad: 10, samples: 16,
    ringFrom: 0.6, ringGrow: 0.6, outline: 5, line: 2.2 };
let howlChains = [];
// 影噬（卡）：入夜後每 every 秒，你的影子沿著地面撲向 reach 內最近的幾隻怪（卡上的張數，一張一隻），time 秒伸過去、咬下去的那一刻扣 damage
// （吃夜裡和血月的倍率，算你親手打的：長夜認）。撕咬要貼身、狼嚎在怪之間跳；影噬是夜裡你的影子變長，咬得到撕咬碰不到的那一圈。
// 外觀：腳下一道深紫的影子往那隻怪拉長（根部寬 w、越往前越細），前端張開一副狼顎（jaw 大），伸到之後合上
const NIGHT_SHADE = { every: 1, reach: 160, damage: 150, time: 0.3, hold: 0.12, w: 10, jaw: 16, body: 'rgba(49, 27, 146, 0.82)', edge: '#B39DDB', fang: '#EDE7F6' };
// 倒下的眷屬記幾隻（喚回時從最近倒下的開始）
const FALLEN_KEEP = 60;
// 撕咬吸血寫在撕咬卡上（VW_BITE_LEECH，加在飛刃吸血上面）：月夜要貼著怪打，後期史萊姆堆裡每秒掉的血比飛刃吸回來的多
const VW_BITE_EVERY = 0.7, VW_BITE_RADIUS = 50, VW_BITE_DAMAGE = 160, VW_BITE_LEECH = 0.4;
// 一口咬幾隻：第一張 VW_BITE_FIRST、之後每張多 VW_BITE_MORE。月夜身邊沒有兵、只有自己貼著怪咬，
// 一張一隻（最多 4 隻）的時候後期一波 140 隻圍上來，1.5 秒被六十幾下打死（自動遊玩錄影、BURST 量的），咬得越多吸得越多
const VW_BITE_FIRST = 3, VW_BITE_MORE = 2;
function biteCount() { return bl('vwBite') ? VW_BITE_FIRST + (bl('vwBite') - 1) * VW_BITE_MORE : 0; }
// 叼走（卡）：蝙蝠每咬 every 口（每多一張少 per 口）把咬的那隻小怪叼起來，往遠離你的方向飛 time 秒、丟在 dist 外（被叼著的怪不能動）。
// 首領、精英太重叼不動。換掉「夜風」（蝙蝠的速度 +%）
const BAT_CARRY = { every: 8, per: 1, dist: 110, time: 0.45, lift: 12, dust: '#B39DDB' };
function batCarryEvery() { return BAT_CARRY.every - Math.max(0, bl('batCarry') - 1) * BAT_CARRY.per; }
// 俯衝（卡）：蝙蝠每咬 every 口（每多一張少 per 口）朝咬的那隻怪直直衝過去、穿過牠再飛到 dist 遠（time 秒），
// 翅膀（左右各 hitR 寬）掃到的怪各割一次，跟咬一口一樣痛；割的不算一口（不回血、不算進各張卡的口數）。
// 蝙蝠的數量跟著卡一張一張加、每口傷害不變，後段怪海的血量長得比這快得多：一次割一整排的傷害跟著怪的密度長，這一派清怪海靠它。
// 打單獨一隻首領時衝過去也割到牠一次。streak、span、fade 是翼尖割痕的長度、離身體多遠、衝完多久淡掉
// dist、hitR 照後段怪海的間距定：衝 130、寬 30 時一次平均只割到 3 隻
// every 從 7 起：上限 6 張時第 6 張是每 2 口衝一次（從 6 起的話第 6 張每一口都衝）
const BAT_DIVE = { every: 7, per: 1, dist: 200, time: 0.35, hitR: 22, streak: 64, span: 16, fade: 0.18 };
function batDiveEvery() { return BAT_DIVE.every - Math.max(0, bl('batDive') - 1) * BAT_DIVE.per; }
// 血濺（卡）：血爆炸開時濺出 count 顆血珠（每張多 countPer 顆）：先挑 reach 內、血爆圈外最近的怪，不夠就挑圈裡離得遠的，
// 只剩一隻（單挑首領）就全落在牠身上（第 16 條）。飛 time 秒（拋物線高 arc）落下，在牠身上炸開半徑 r 的一小圈，血爆的 share 倍
// （照樣吸血、留血印、背血債、血崩）。血爆打身邊、血影在原地再炸、血沼燙腳下；這張把血爆濺到外圈的怪堆
const BLOOD_SPLASH = { count: 2, countPer: 1, reach: 200, r: 36, share: 0.5, time: 0.32, arc: 38, size: 8, fill: '#7C4DFF', light: '#D1C4E9', dark: '#311B92', drops: 7 };
function splashCount() { return bl('bmSplash') ? BLOOD_SPLASH.count + (bl('bmSplash') - 1) * BLOOD_SPLASH.countPer : 0; }
// 血鏈（卡）：每隻眷屬跟最近的 links 隻眷屬（每張多 linksPer 隻）牽起一道血線（隔得比 len 遠的不牽），每 tick 秒重新牽一次、割一次碰到線的怪，
// 一條線寬 half×2，傷害是兩頭眷屬攻擊的平均 × share（算眷屬打的：饗宴、嗜血認）。撲殺是跳過去撕一圈、殉主是倒下炸開；
// 這張是眷屬圍著怪堆站，線就從怪堆中間穿過去，眷屬越多網子越密。外觀：深紫描邊的淡紫線，一顆顆血珠沿著線流，割的那一下整條亮起來
const KIN_CHAIN = { links: 1, linksPer: 1, len: 150, tick: 0.5, share: 0.6, half: 7, color: '#CE93D8', light: '#F3E5F5', dark: '#4A148C', flash: 0.18, beads: 3, beadSpeed: 0.9 };
function chainLinks() { return bl('kinChain') ? KIN_CHAIN.links + (bl('kinChain') - 1) * KIN_CHAIN.linksPer : 0; }
// 連咬（卡）：蝙蝠每咬 every 口，從咬的那隻跳去咬 hop 內最近、這一串還沒咬過的怪，連跳 count 下（每張多 countPer 下），每下飛 time 秒、
// 咬一口（跟咬一口一樣痛；不算口數、不回血）。都咬過了就跳回咬過的（剛咬的除外），只剩一隻（單挑首領）就再咬牠：第 16 條。
// 俯衝是直直穿過一排、超音波震身邊一圈、叼走把怪丟遠；這張是一隻蝙蝠在怪堆裡跳來跳去。外觀：每跳一道弧形的淡紫飛痕，咬到的怪身上兩個牙洞
const BAT_LEAP = { every: 5, count: 2, countPer: 1, hop: 90, time: 0.12, bend: 0.3, fade: 0.3, fang: '#EDE7F6', glow: '#B39DDB' };
// ---- 蝠群補到 14 種：傷害都是蝙蝠咬一口（batBite）的倍數 ----
// 驚飛：你挨打時（每 cd 秒一次），steps 隻蝙蝠從你身上往四面八方飛出去，各割一路上 reach 長、半寬 half 的怪（mult 倍）
const BAT_SCATTER = { cd: 2, steps: [4, 5, 6, 7, 8, 9], reach: 150, half: 12, mult: 1, time: 0.35 };
// 叼珠：每 every 秒，蝙蝠把離你 min 以外、reach 以內最遠的 steps 顆經驗球叼回來
const BAT_FETCH = { every: 1.5, steps: [1, 2, 3, 4, 5, 6], min: 140, reach: 600 };
// 蝠旋：蝙蝠每咬 every 口（全部一起數），被咬的那隻身邊捲起一圈蝠旋，steps 秒內每 tick 秒割半徑 r 內的怪（mult 倍）
const BAT_WHIRL = { every: 8, steps: [1.5, 2, 2.5, 3, 3.5, 4], r: 46, tick: 0.25, mult: 0.4, spin: 7 };
// 雁陣：你走路時，五隻蝙蝠在你前面排成人字，每 tick 秒割前方 reach 內、左右 cone 弧度內的怪（per 倍，每張多 perStep）
const BAT_PLOW = { tick: 0.3, reach: 120, cone: 0.55, per: 0.6, perStep: 0.3, lead: 46 };
function plowPer() { return BAT_PLOW.per + BAT_PLOW.perStep * Math.max(0, bl('batPlow') - 1); }
// 倒掛：每隻蝙蝠每咬 every 口，就倒掛在那隻怪頭上 steps 秒，每 gap 秒咬一口（每一口都算咬，咬的效果照樣觸發）
const BAT_LATCH = { every: 6, steps: [1, 1.5, 2, 2.5, 3, 3.5], gap: 0.3 };
// 蝠雨：每 every 秒，steps 隻蝙蝠從天上一隻接一隻撲進畫面上怪最擠的地方（半徑 crowd 內數隻數），各炸開半徑 r（mult 倍）
const BAT_RAIN = { every: 12, steps: [4, 5, 6, 7, 8, 9], r: 40, mult: 1.2, gap: 0.12, fall: 0.35, crowd: 90, spread: 50, retry: 1 };
// 蝠吻：被蝙蝠咬過的怪 time 秒內打你少痛 steps
const BAT_KISS = { time: 2, steps: [0.15, 0.2, 0.25, 0.3, 0.35, 0.4] };
// 夜翼（稀有）：飛刃打中時化成一隻蝙蝠，time 秒內每 hop 秒跳到 reach 內最近的怪咬一口（mult 倍）
const BAT_WING = { time: 2, hop: 0.3, reach: 140, mult: 1 };
// 蝠巢（稀有）：蝙蝠倒下 delay 秒後，從你背上的蝠巢飛回來（不用等補）
const BAT_HIVE = { delay: 1 };
// ---- 月夜補到 14 種：傷害都是飛刃傷害（bladeDamage，入夜、血月照樣加）的倍數 ----
// 血瞳：入夜後站著不動 still 秒，眼睛射出一道凝視，盯著 reach 內最近的怪，每 tick 秒 per 倍（每張多 perStep）
const NIGHT_GAZE = { still: 1, reach: 240, tick: 0.2, per: 0.25, perStep: 0.12 };
function gazePer() { return NIGHT_GAZE.per + NIGHT_GAZE.perStep * Math.max(0, bl('crimsonEye') - 1); }
// 夜臨：入夜那一刻，一片夜色從畫面左邊掃到右邊（time 秒），掃過的怪各挨 per 倍（每張多 perStep）
const NIGHTFALL = { time: 0.6, per: 2, perStep: 1, band: 70 };
function nightfallPer() { return NIGHTFALL.per + NIGHTFALL.perStep * Math.max(0, bl('nightfall') - 1); }
// 月鐮：放血月時，一把巨大的月鐮繞著你掃 steps 圈（每圈 time 秒、半徑 r），每圈每隻怪挨一下 mult 倍
const MOON_SICKLE = { steps: [1, 2, 3, 4, 5, 6], time: 0.45, r: 170, mult: 1.5 };
// 夜染：入夜後飛刃打中、撕咬咬到的怪，貼著牠的怪也挨到 steps 的傷害
const NIGHT_TAINT = { steps: [0.3, 0.4, 0.5, 0.6, 0.7, 0.8], touch: 10 };
// 夜環：入夜後你身邊一圈半徑 r 的黑環，怪從外面跨進來的那一刻挨 per 倍（每張多 perStep）；同一隻每 cd 秒最多一次
const NIGHT_RING = { r: 110, per: 1, perStep: 0.5, cd: 1, scan: 60, spin: 0.5 };
function nightRingPer() { return NIGHT_RING.per + NIGHT_RING.perStep * Math.max(0, bl('nightRing') - 1); }
// 月照：入夜後每 every 秒，月光照在畫面上離你最遠的 steps 隻怪身上（mult 倍）
const MOON_ARROW = { every: 3, steps: [1, 2, 3, 4, 5, 6], mult: 2, time: 0.35 };
// 夜梟：入夜後肩上停一隻夜梟，你一轉身（面向換邊），牠就撲向你背後（剛轉離的那一側）reach 內最近的怪，抓一下 per 倍（每張多 perStep）；
// 跟影噬（每秒自己咬）分開：這張要玩家左右走位才會發動。抓完 cd 秒內轉身不算，免得原地抖動一直抓
const NIGHT_OWL = { cd: 0.5, reach: 160, per: 3, perStep: 1.5, time: 0.3 };
function owlPer() { return NIGHT_OWL.per + NIGHT_OWL.perStep * Math.max(0, bl('nightOwl') - 1); }
// 月輪（稀有）：入夜後丟飛刃時，同時甩出一輪月輪，飛出去 reach 再飛回你身上（各 time 秒），來回各割一次碰到的怪（mult 倍）
const MOON_DISC = { reach: 240, time: 0.4, r: 18, mult: 1, spin: 18 };
// 月晷（稀有）：白天過得比較快：快 1 + (1 - 血量比例) × speed 倍（血剩一半時快一倍）
const MOON_DIAL = { speed: 2 };
function leapCount() { return BAT_LEAP.count + (bl('batLeap') - 1) * BAT_LEAP.countPer; }
// 裂爪（卡）：撕咬咬下去的那一刻撕出 count 道影爪（每張多 countPer 道）：第幾道就朝第幾近的那隻被咬的怪，被咬的不夠就在最近那隻兩側散開 fan，
// 每道一條從你身上往外長 reach、寬 half×2 的直線，碰到的怪各挨撕咬的 share 倍（吃夜裡和血月的倍率，算你親手打的：長夜認）。
// 撕咬只咬貼身那圈、影噬撲咬單隻、狼嚎在怪之間跳；這張把撕咬劃進貼身那圈後面的怪堆。外觀：三道平行、兩頭尖的淡紫爪痕往外劃出去
const NIGHT_CLAW = { count: 1, countPer: 1, fan: 0.4, reach: 170, half: 13, share: 0.5, time: 0.14, hold: 0.08, fade: 0.22, lines: 3, gap: 12, w: 8, edge: '#B39DDB', core: '#F3E5F5' };
function clawCount() { return bl('nightClaw') ? NIGHT_CLAW.count + (bl('nightClaw') - 1) * NIGHT_CLAW.countPer : 0; }
// 長夜（卡）：入夜後你親手打倒一隻怪（飛刃、撕咬、月狼爪擊），天亮就晚卡上那幾秒（晝夜的時鐘往回撥，最多撥回剛入夜）。
// 打得夠快夜晚就一直延下去。換掉「夜獵」（入夜後你的傷害 +%）。主角旁的月亮圖示外圈畫出夜晚還剩多少
const LONG_NIGHT = { ring: 9, color: '#E1D5FF' };
const RES_NIGHTVEIL_RADIUS = 18, RES_NIGHTVEIL_COST = 0.15;
const RES_REBORN_HP = 0.5;
// 伯爵夫人：溢出轉最大血量的上限（基礎血量的幾倍）
const COUNTESS_MAX = 2;

// ---------- 每派補到 4 張的傳說 ----------
// 穿刺公（血魔法）：每次血爆，reach 內血最多的那隻怪腳下竄出一根血樁，扣那一發血爆的 mult 倍。
// 血爆打身邊一圈、血濺落在外圈的怪堆、血影在原地再炸；這張專挑最壯的那隻（單挑首領時每一發都刺在牠身上）。
// 外觀：地面先裂開（warn 秒），木樁從地底竄出（rise 秒、高 h、底寬 w），停 hold 秒再縮回地下（sink 秒）；上段沾滿夜紫的血、往下滴
const IMPALE = { reach: 230, mult: 3, warn: 0.12, rise: 0.08, hold: 0.45, sink: 0.22, h: 74, w: 15,
    wood: '#5D4037', woodLight: '#8D6E63', blood: '#7C4DFF', bloodDark: '#4527A0', light: '#D1C4E9', crack: '#1A0F3D' };
// 血繭（血魔法）：你每掉滿一整條血（挨打、血爆花的血都算，跟蓄力同一筆），血凝成繭包住你 wind 秒，破繭時炸開整個畫面：
// 畫面上每一隻怪挨一發血爆（burstAt：血印、血債、回流、血崩照樣吃），傷害是當下血爆的 mult 倍。
// 看「掉了多少」不看「剩多少」：吸血鬼補血很快，看剩多少的話永遠不會發生；站在怪堆裡挨打、一直血爆，就一直會來。
// 繭不擋傷害（只是蓄力的外觀，第 14 條）。外觀：threads 條血絲一圈圈纏上來（rx×ry 的橢圓），快破時裂出亮縫；破繭時 shards 片繭殼往外飛
const COCOON = { wind: 0.7, mult: 2.5, pad: 40, threads: 9, rx: 22, ry: 32, shards: 10, shake: 9, shell: '#4527A0', thread: '#9575CD', light: '#EDE7F6' };
// 君臨（眷屬）：每 every 秒，所有眷屬（血疫站起來的也算）同時拋一道弧跳回你身邊，落在你四周 ring 遠的一圈上，
// 落地各撕開身邊 radius 一圈，每隻挨牠攻擊的 mult 倍（算牠打的：饗宴、嗜血、血疫認）。
// 撲殺是各自撲向附近的怪；這張是全軍一起回來護駕：被圍住時，你身邊整圈的怪一起挨。
// 跳的時間照距離（time 秒起、每 100 遠多 per 秒），撲跳與落地同撲殺（同一個動作）；你腳下亮起伯爵紋章 sigil 秒
const LORD_CALL = { every: 10, ring: 46, time: 0.3, per: 0.07, hop: 44, radius: 46, mult: 3, sigil: 0.9, retry: 0.5, ink: '#CE93D8', gold: '#FFD54F' };
// 血肉巨像（眷屬）：同一種怪變的眷屬湊滿 need 隻，就合成一隻巨像：血量、攻擊 mult 倍，身體放大 scale 倍，名額只佔一個（空出來的再轉化）。
// 巨像不再合（不然越滾越大）；血疫站起來的、首領變的不合；精英在裡面就留精英。每 check 秒看一次。
// 外觀：另外兩隻化成兩道血流湧進留下來的那隻（flow 秒），那隻腳下多一圈粗的血環
const COLOSSUS = { need: 3, mult: 3, scale: 1.7, check: 0.5, flow: 0.4, rise: 0.6 };
// 吸乾（蝠群）：蝙蝠咬下去之後，那隻怪的血剩不到 below 就被吸乾、化成乾屍（首領也一樣，門檻統一：第 15 條；首領的階段門擋得住，所以只在最後一階有用）。
// 外觀：血被抽成一串夜紫血珠往上飄（drops 顆），怪縮瘦成一具褐灰的乾屍（shrink 秒），站一下（hold），碎成一地灰（crumble 秒）
const DRAIN_DRY = { below: 0.1, overkill: 100, shrink: 0.22, hold: 0.3, crumble: 0.35, tint: '#5D4E44', strength: 0.62, thin: 0.42, drops: 5, rise: 46, dust: '#A1887F', dustDark: '#6D4C41' };
// 巨蝠（蝠群）：每 every 秒，蝠群的影子聚成一隻巨蝠，從你身後橫衝過整個畫面，穿過 reach 內最近的那隻怪（附近沒怪就等 retry 秒再找）；
// 一路上碰到（半寬 half）的怪各挨「每隻蝙蝠咬一口」的 share 倍：蝙蝠越多越痛，蝠群的成長就是數量。飛完整段要 time 秒。
// 外觀：深紫剪影的大蝙蝠（蝙蝠的圖放大到 size、染深）邊飛邊振翅，地上一片影子，身後拖 ghosts 個越來越淡的殘影
const GIANT_BAT = { every: 10, retry: 0.5, reach: 260, share: 0.5, time: 0.9, half: 40, size: 150, flap: 26, ghosts: 4, ghostGap: 34, tint: '#311B92', strength: 0.55 };
// 月墜（月夜）：血月結束的那一刻，月亮墜下來砸在你剛才站的地方：radius 內每一隻怪挨飛刃基礎傷害的 mult 倍（吃晝夜的倍率，算你親手打的）。
// 外觀：一輪淡紫的月亮從上方 drop 高處落下（fall 秒，越落越大：size0 → size1），地上的影子跟著變大；砸地一圈衝擊波、碎月片、震畫面
const MOON_FALL = { radius: 170, mult: 60, fall: 0.55, after: 0.6, drop: 300, size0: 40, size1: 120, shards: 9, shake: 10, face: '#EDE7F6', crater: '#B39DDB', edge: '#7E57C2' };
// 夜行者（月夜）：入夜後你走路時，身體擦過（reach 內）的怪各被劃一刀，扣撕咬的 mult 倍（吃夜裡和血月的倍率，算你親手打的：長夜、狼群初擁認）；
// 同一隻 gap 秒內只劃一次。撕咬是站著咬貼身的、影噬撲咬單隻；這張是夜裡衝過怪堆，走到哪劃到哪。搖桿推到 minMove 以上才算在走。
// 外觀：身後每 ghostGap 秒留一個夜紫的殘影（留 ghostLife 秒），被劃到的怪身上一道爪痕
const NIGHT_WALK = { reach: 36, gap: 0.5, mult: 1, minMove: 0.5, ghostGap: 0.07, ghostLife: 0.32, tint: '#4527A0', strength: 0.7, cut: 0.26 };

// ---------- 四個流派：每派幾種、幾張照 blessings.js 的 SCHOOL_KINDS / SCHOOL_SLOTS / SCHOOL_RARES / SCHOOL_LEGENDS。圖示名稱 = 祝福 id（icons.js） ----------
// 血魔法＝站在怪堆裡掉血換傷害；眷屬＝這局遇到什麼怪就帶什麼兵；蝠群＝一大群吸血的小兵；月夜＝等天黑、天黑就是你的
Object.assign(SCHOOLS, {
    bloodmagic: { name: '血魔法', icon: 'bloodmagic', color: '#B388FF' },
    kin: { name: '眷屬', icon: 'kin', color: '#CE93D8' },
    bats: { name: '蝠群', img: 'blood_bat.webp', color: '#9575CD' },
    night: { name: '月夜', icon: 'moon', color: '#B39DDB' },
});
Object.assign(BLESSINGS, {
    // 稀有（只從寶棺出）；achvIcon：卡上的圖借成就裡的那張
    moonDisc: { school: 'night', name: '月輪', rare: true, max: 1, desc: () => '入夜後丟飛刃時，同時甩出一輪月輪，飛出去再飛回來' },
    moonDial: { school: 'night', name: '月晷', rare: true, max: 1, desc: () => '血越少，白天過得越快（剩一半時快一倍）' },
    batWing: { school: 'bats', name: '夜翼', rare: true, max: 1, desc: () => '飛刃打中時化成一隻蝙蝠，在怪群裡亂咬一陣' },
    batHive: { school: 'bats', name: '蝠巢', rare: true, max: 1, desc: () => `蝙蝠倒下${secText(BAT_HIVE.delay)}後，從你背上的蝠巢飛回來` },
    kinBond: { school: 'kin', name: '血脈', rare: true, max: 1, desc: () => `身邊有眷屬時，你受的傷一半分給牠們` },
    kinVolley: { school: 'kin', name: '齊射', rare: true, max: 1, desc: () => '你丟飛刃時，每隻眷屬也跟著丟一把' },
    bloodTide: { school: 'bloodmagic', name: '血浪', rare: true, max: 1, desc: () => '每次血爆掀起一道血浪，一路往外推到畫面邊緣' },
    bloodHeart: { school: 'bloodmagic', name: '血心', rare: true, max: 1, desc: () => '頭上一顆心臟每秒跳一下，在你身邊炸一小圈（不花血）' },
    bloodCascade: { school: 'bloodmagic', name: '血崩', rare: true, max: 1, achvIcon: 'vampire_res_bloodmagic', desc: () => '血爆炸死的怪原地再炸開一圈，一圈接一圈' },
    bloodKin: { school: 'kin', name: '血親', rare: true, max: 1, achvIcon: 'vampire_res_kin', desc: () => '精英怪也能轉化，而且保留精英的強度' },
    nightVeil: { school: 'bats', name: '夜幕', rare: true, max: 1, achvIcon: 'vampire_res_bats', desc: () => '蝙蝠擋下射向你的飛彈' },
    undying: { school: 'night', name: '永生', rare: true, max: 1, achvIcon: 'vampire_res_night', desc: () => '每局可以從棺木復活一次' },
    bmMark: { school: 'bloodmagic', name: '血印', max: 6, per: 0.5, desc: () => bl('bmMark') ? '血印炸得更痛' : '血爆打中的怪留下血印，被飛刃打中時炸開',
        totalDesc: () => '血爆打中的怪留下血印，被飛刃打中時炸開' },
    kinCommand: { school: 'kin', name: '號令', max: 6, steps: KIN_COMMAND.steps, desc: () => bl('kinCommand') ? `多叫 ${stepUp('kinCommand')} 隻` : `站著不動時，叫 ${KIN_COMMAND.steps[0]} 隻眷屬去咬離你最近的怪`,
        totalDesc: () => `站著不動時，叫 ${blessVal('kinCommand')} 隻眷屬去咬離你最近的怪` },
    kinCharge: { school: 'kin', name: '衝撞', max: 6, per: KIN_CHARGE.perStep, desc: () => bl('kinCharge') ? '撞得更痛' : '你走路時，跟著跑的眷屬撞開擋路的怪',
        totalDesc: () => '你走路時，跟著跑的眷屬撞開擋路的怪' },
    kinSacrifice: { school: 'kin', name: '獻身', max: 6, steps: KIN_SACRIFICE.steps, desc: () => bl('kinSacrifice') ? `多補 ${pct(stepUp('kinSacrifice'))}` : `血少於四成時，最近的眷屬化成血補你 ${pct(KIN_SACRIFICE.steps[0])}（每${secText(KIN_SACRIFICE.cd)}）`,
        totalDesc: () => `血少於四成時，最近的眷屬化成血補你 ${pct(blessVal('kinSacrifice'))}（每${secText(KIN_SACRIFICE.cd)}）` },
    kinFang: { school: 'kin', name: '獠牙', max: 6, per: KIN_FANG.perStep, desc: () => bl('kinFang') ? '撕得更痛' : `眷屬每咬 ${KIN_FANG.every} 口，用獠牙多撕一下`,
        totalDesc: () => `眷屬每咬 ${KIN_FANG.every} 口，用獠牙多撕一下` },
    kinCurse: { school: 'kin', name: '血咒', max: 6, steps: KIN_CURSE.steps, desc: () => bl('kinCurse') ? `詛咒多${secText(stepUp('kinCurse'))}` : `打倒眷屬的怪被詛咒，${secText(KIN_CURSE.steps[0]).trim()}內挨打更痛`,
        totalDesc: () => `打倒眷屬的怪被詛咒，${secText(blessVal('kinCurse')).trim()}內挨打更痛` },
    kinVenge: { school: 'kin', name: '復仇', max: 6, steps: KIN_VENGE.steps, desc: () => bl('kinVenge') ? `多 ${stepUp('kinVenge')} 隻來咬` : `你挨打時，身邊 ${KIN_VENGE.steps[0]} 隻眷屬咬打你的怪`,
        totalDesc: () => `你挨打時，身邊 ${blessVal('kinVenge')} 隻眷屬咬打你的怪` },
    kinArmor: { school: 'kin', name: '血甲', max: 6, steps: KIN_ARMOR.steps, desc: () => bl('kinArmor') ? `多擋 ${stepUp('kinArmor')} 下` : `每${secText(KIN_ARMOR.every)}眷屬披上血甲，擋下 ${KIN_ARMOR.steps[0]} 下攻擊`,
        totalDesc: () => `每${secText(KIN_ARMOR.every)}眷屬披上血甲，擋下 ${blessVal('kinArmor')} 下攻擊` },
    bmWard: { school: 'bloodmagic', name: '血盾', max: 6, steps: BLOOD_WARD.steps, desc: () => bl('bmWard') ? `多擋 ${stepUp('bmWard')} 下` : `血爆後${secText(BLOOD_WARD.time)}內擋下 ${BLOOD_WARD.steps[0]} 下攻擊`,
        totalDesc: () => `血爆後${secText(BLOOD_WARD.time)}內擋下 ${blessVal('bmWard')} 下攻擊` },
    bmLance: { school: 'bloodmagic', name: '血矛', max: 6, steps: BLOOD_LANCE.steps, desc: () => bl('bmLance') ? `多射 ${stepUp('bmLance')} 根` : `每 ${BLOOD_LANCE.every} 次血爆，射出血矛刺穿一整排怪`,
        totalDesc: () => `每 ${BLOOD_LANCE.every} 次血爆，射出 ${blessVal('bmLance')} 根血矛刺穿一整排怪` },
    bmStride: { school: 'bloodmagic', name: '血步', max: 6, per: BLOOD_STEP.perStep, desc: () => bl('bmStride') ? '血腳印炸得更痛' : '你走過的地方留下血腳印，怪踩到就炸開',
        totalDesc: () => '你走過的地方留下血腳印，怪踩到就炸開' },
    bmCircle: { school: 'bloodmagic', name: '血陣', max: 6, per: BLOOD_CIRCLE.perStep, desc: () => bl('bmCircle') ? '血陣割得更痛' : '站著不動時腳下畫出血陣，一直割陣裡的怪',
        totalDesc: () => '站著不動時腳下畫出血陣，一直割陣裡的怪' },
    bmNeedle: { school: 'bloodmagic', name: '血針', max: 6, steps: BLOOD_NEEDLE.steps, desc: () => bl('bmNeedle') ? `多 ${stepUp('bmNeedle')} 根血針` : `飛刃每打中 ${BLOOD_NEEDLE.every} 下，凝出 ${BLOOD_NEEDLE.steps[0]} 根血針射向怪`,
        totalDesc: () => `飛刃每打中 ${BLOOD_NEEDLE.every} 下，凝出 ${blessVal('bmNeedle')} 根血針射向怪` },
    crimsonEye: { school: 'night', name: '血瞳', max: 6, per: NIGHT_GAZE.perStep, desc: () => bl('crimsonEye') ? '瞪得更痛' : '入夜後站著不動時，眼睛盯著最近的怪一直燒',
        totalDesc: () => '入夜後站著不動時，眼睛盯著最近的怪一直燒' },
    nightfall: { school: 'night', name: '夜臨', max: 6, per: NIGHTFALL.perStep, desc: () => bl('nightfall') ? '夜色掃得更痛' : '入夜那一刻，夜色掃過整個畫面，割傷每一隻怪',
        totalDesc: () => '入夜那一刻，夜色掃過整個畫面，割傷每一隻怪' },
    moonSickle: { school: 'night', name: '月鐮', max: 6, steps: MOON_SICKLE.steps, desc: () => bl('moonSickle') ? `多掃 ${stepUp('moonSickle')} 圈` : '放血月時，一把巨大的月鐮繞著你掃一圈',
        totalDesc: () => `放血月時，一把巨大的月鐮繞著你掃 ${blessVal('moonSickle')} 圈` },
    nightTaint: { school: 'night', name: '夜染', max: 6, steps: NIGHT_TAINT.steps, desc: () => bl('nightTaint') ? `貼著的多受 ${pct(stepUp('nightTaint'))}` : `入夜後你打中的怪，貼著牠的怪也挨到 ${pct(NIGHT_TAINT.steps[0])}`,
        totalDesc: () => `入夜後你打中的怪，貼著牠的怪也挨到 ${pct(blessVal('nightTaint'))}` },
    nightRing: { school: 'night', name: '夜環', max: 6, per: NIGHT_RING.perStep, desc: () => bl('nightRing') ? '夜環割得更痛' : '入夜後身邊一圈黑環，怪跨進來就被割一刀',
        totalDesc: () => '入夜後身邊一圈黑環，怪跨進來就被割一刀' },
    moonShaft: { school: 'night', name: '月照', max: 6, steps: MOON_ARROW.steps, desc: () => bl('moonShaft') ? `多照 ${stepUp('moonShaft')} 隻` : `入夜後每${secText(MOON_ARROW.every)}，月光照下來打離你最遠的怪`,
        totalDesc: () => `入夜後每${secText(MOON_ARROW.every)}，月光照下來打離你最遠的 ${blessVal('moonShaft')} 隻怪` },
    nightOwl: { school: 'night', name: '夜梟', max: 6, per: NIGHT_OWL.perStep, desc: () => bl('nightOwl') ? '夜梟抓得更痛' : '入夜後你一轉身，肩上的夜梟就撲向背後的怪',
        totalDesc: () => '入夜後你一轉身，肩上的夜梟就撲向背後的怪' },
    batScatter: { school: 'bats', name: '驚飛', max: 6, steps: BAT_SCATTER.steps, desc: () => bl('batScatter') ? `多飛 ${stepUp('batScatter')} 隻` : `你挨打時，${BAT_SCATTER.steps[0]} 隻蝙蝠從你身上往外飛，割傷一路上的怪`,
        totalDesc: () => `你挨打時，${blessVal('batScatter')} 隻蝙蝠從你身上往外飛，割傷一路上的怪` },
    batFetch: { school: 'bats', name: '叼珠', max: 6, steps: BAT_FETCH.steps, desc: () => bl('batFetch') ? `多叼 ${stepUp('batFetch')} 顆` : `每${secText(BAT_FETCH.every)}，蝙蝠把遠處 ${BAT_FETCH.steps[0]} 顆經驗球叼回來`,
        totalDesc: () => `每${secText(BAT_FETCH.every)}，蝙蝠把遠處 ${blessVal('batFetch')} 顆經驗球叼回來` },
    batWhirl: { school: 'bats', name: '蝠旋', max: 6, steps: BAT_WHIRL.steps, desc: () => bl('batWhirl') ? `多轉${secText(stepUp('batWhirl'))}` : `蝙蝠每咬 ${BAT_WHIRL.every} 口，被咬的怪身邊捲起蝠旋${secText(BAT_WHIRL.steps[0])}`,
        totalDesc: () => `蝙蝠每咬 ${BAT_WHIRL.every} 口，被咬的怪身邊捲起蝠旋${secText(blessVal('batWhirl'))}` },
    batPlow: { school: 'bats', name: '雁陣', max: 6, per: BAT_PLOW.perStep, desc: () => bl('batPlow') ? '割得更痛' : '你走路時，蝙蝠在前面排成人字，割開前方的怪',
        totalDesc: () => '你走路時，蝙蝠在前面排成人字，割開前方的怪' },
    batLatch: { school: 'bats', name: '倒掛', max: 6, steps: BAT_LATCH.steps, desc: () => bl('batLatch') ? `多掛${secText(stepUp('batLatch'))}` : `蝙蝠每咬 ${BAT_LATCH.every} 口，倒掛在那隻怪頭上一直咬${secText(BAT_LATCH.steps[0])}`,
        totalDesc: () => `蝙蝠每咬 ${BAT_LATCH.every} 口，倒掛在那隻怪頭上一直咬${secText(blessVal('batLatch'))}` },
    batRain: { school: 'bats', name: '蝠雨', max: 6, steps: BAT_RAIN.steps, desc: () => bl('batRain') ? `多 ${stepUp('batRain')} 隻撲下來` : `每${secText(BAT_RAIN.every)}，${BAT_RAIN.steps[0]} 隻蝙蝠從天上撲進怪最擠的地方`,
        totalDesc: () => `每${secText(BAT_RAIN.every)}，${blessVal('batRain')} 隻蝙蝠從天上撲進怪最擠的地方` },
    batKiss: { school: 'bats', name: '蝠吻', max: 6, steps: BAT_KISS.steps, desc: () => bl('batKiss') ? `再少痛 ${pct(stepUp('batKiss'))}` : `被蝙蝠咬過的怪，${secText(BAT_KISS.time).trim()}內打你少痛 ${pct(BAT_KISS.steps[0])}`,
        totalDesc: () => `被蝙蝠咬過的怪，${secText(BAT_KISS.time).trim()}內打你少痛 ${pct(blessVal('batKiss'))}` },
    bmSwell: { school: 'bloodmagic', name: '血漲', max: 6, steps: BLOOD_SWELL.steps, desc: () => bl('bmSwell') ? `每隻多漲 ${pct(stepUp('bmSwell'))}` : `血爆每打中一隻怪，下一次血爆大 ${pct(BLOOD_SWELL.steps[0])}`,
        totalDesc: () => `血爆每打中一隻怪，下一次血爆大 ${pct(blessVal('bmSwell'))}` },
    bmMirror: { school: 'bloodmagic', name: '血鏡', max: 6, per: BLOOD_MIRROR.perStep, desc: () => bl('bmMirror') ? '反噬得更痛' : '你挨打時，打你的怪挨一下血的反噬',
        totalDesc: () => '你挨打時，打你的怪挨一下血的反噬' },
    bmLeech: { school: 'bloodmagic', name: '回流', max: 6, per: 0.05, desc: b => `血爆傷害的 ${pct(b.per)} 回到你身上` },
    bmDebt: { school: 'bloodmagic', name: '血債', max: 6, per: BLOOD_DEBT.per,
        desc: b => bl('bmDebt') ? `每掉 1% 血多扣 ${b.per}` : `血爆打中的怪背上血債，你每掉 1% 血，牠們平分扣 ${b.per}`,
        totalDesc: () => `你每掉 1% 血，背血債的怪平分扣 ${blessVal('bmDebt')}` },
    bmPool: { school: 'bloodmagic', name: '血沼', max: 6, per: BLOOD_POOL.per,
        desc: b => bl('bmPool') ? `血沼多留${secText(b.per)}` : `血爆在腳下留一灘血沼${secText(BLOOD_POOL.time)}，踩在上面的怪一直受傷`,
        totalDesc: () => `血爆在腳下留一灘血沼${secText(bloodPoolTime())}` },
    bmSurge: { school: 'bloodmagic', name: '血湧', max: 6, per: 0.1, desc: b => `被打到時 ${pct(b.per)} 機率立刻血爆一次（不花血）` },
    bmEcho: { school: 'bloodmagic', name: '血影', max: 6, per: 1, desc: b => bl('bmEcho') ? `血影多炸 ${b.per} 次` : `血爆後原地留下血影，再炸 ${b.per} 次`,
        totalDesc: () => `血爆後原地留下血影，再炸 ${bl('bmEcho')} 次` },
    bmSplash: { school: 'bloodmagic', name: '血濺', max: 6, per: BLOOD_SPLASH.countPer,
        desc: b => bl('bmSplash') ? `多濺 ${b.per} 顆血珠` : `血爆時濺出 ${BLOOD_SPLASH.count} 顆血珠，落在外圈的怪身上炸開`,
        totalDesc: () => `血爆時濺出 ${splashCount()} 顆血珠，落在外圈的怪身上炸開` },
    kinPlague: { school: 'kin', name: '血疫', max: 6, per: KIN_PLAGUE.per, desc: b => bl('kinPlague') ? `血疫站起來的怪多撐 ${b.per} 秒` : `眷屬打倒的怪站起來幫你打 ${KIN_PLAGUE.time} 秒（不佔上限）`,
        totalDesc: () => `眷屬打倒的怪站起來幫你打 ${kinPlagueTime()} 秒（不佔上限）` },
    kinFeast: { school: 'kin', name: '饗宴', max: 6, per: KIN_FEAST, desc: b => `眷屬每打倒 ${KIN_FEAST_TEXT_KILLS} 隻怪，你回 ${pct(b.per * KIN_FEAST_TEXT_KILLS)} 血` },
    kinThirst: { school: 'kin', name: '嗜血', max: 6, per: KIN_THIRST, desc: b => `眷屬打倒怪時自己回 ${pct(b.per)} 血` },
    kinBurst: { school: 'kin', name: '殉主', max: 6, per: KIN_BURST.mult, desc: () => bl('kinBurst') ? '殉主炸得更痛' : '眷屬倒下時炸開，炸傷身邊的怪',
        totalDesc: () => '眷屬倒下時炸開，炸傷身邊的怪' },
    vwPack: { school: 'kin', name: '狼伴', max: 6, per: 1, desc: b => `每段怪海開始時多 ${b.per} 隻狼加入眷屬` },
    kinPounce: { school: 'kin', name: '撲殺', max: 6, per: KIN_POUNCE.everyStep,
        desc: () => bl('kinPounce') ? '撲殺更頻繁' : `眷屬每 ${KIN_POUNCE.every} 秒撲向附近的怪，落地撕開一圈`,
        totalDesc: () => '眷屬不時撲向附近的怪，落地撕開一圈' },
    kinChain: { school: 'kin', name: '血鏈', max: 6, per: KIN_CHAIN.linksPer,
        desc: b => bl('kinChain') ? `每隻眷屬多牽 ${b.per} 條血線` : `眷屬跟最近的眷屬牽起血線，每秒割 ${Math.round(1 / KIN_CHAIN.tick)} 下碰到線的怪`,
        totalDesc: () => `每隻眷屬跟最近的 ${chainLinks()} 隻眷屬牽起血線，每秒割 ${Math.round(1 / KIN_CHAIN.tick)} 下碰到線的怪` },
    batDive: { school: 'bats', name: '俯衝', max: 6, per: BAT_DIVE.per, desc: b => bl('batDive') ? `俯衝要咬的口數少 ${b.per} 口` : `蝙蝠每咬 ${BAT_DIVE.every} 口俯衝一次，翅膀割傷一路上的怪`,
        totalDesc: () => `蝙蝠每咬 ${batDiveEvery()} 口俯衝一次，翅膀割傷一路上的怪` },
    batDrain: { school: 'bats', name: '血線', max: 6, per: 0.15, desc: b => bl('batDrain') ? `多回 ${pct(b.per)}` : `蝙蝠咬到的傷害 ${pct(b.per)} 順著血線回給你` },
    batCarry: { school: 'bats', name: '叼走', max: 6, per: BAT_CARRY.per, desc: b => bl('batCarry') ? `叼走要咬的口數少 ${b.per} 口` : `蝙蝠每咬 ${BAT_CARRY.every} 口把小怪叼起來，丟到離你遠一點的地方`,
        totalDesc: () => `蝙蝠每咬 ${batCarryEvery()} 口把小怪叼起來，丟到離你遠一點的地方` },
    batSonic: { school: 'bats', name: '超音波', max: 6, per: BAT_SONIC.per,
        desc: b => bl('batSonic') ? `尖叫要咬的口數少 ${b.per} 口` : `蝙蝠每咬 ${BAT_SONIC.every} 口尖叫一聲，震傷身邊的怪`,
        totalDesc: () => `蝙蝠每咬 ${batSonicEvery()} 口尖叫一聲，身邊的怪各挨一口` },
    batMist: { school: 'bats', name: '血霧', max: 6, per: BAT_MIST.per,
        desc: () => bl('batMist') ? '血霧留得更久' : `蝙蝠倒下時化成一團血霧${secText(BAT_MIST.time)}，霧裡的怪慢 ${pct(BAT_MIST.slow)}`,
        totalDesc: () => `蝙蝠倒下時化成一團血霧，霧裡的怪慢 ${pct(BAT_MIST.slow)}` },
    batBleed: { school: 'bats', name: '放血', max: 6, per: BAT_BLEED.per,
        desc: b => bl('batBleed') ? `流血多留 ${b.per} 秒` : `蝙蝠咬過的怪流血 ${BAT_BLEED.time} 秒，咬幾口疊幾層`,
        totalDesc: () => `蝙蝠咬過的怪流血 ${batBleedTime()} 秒，咬幾口疊幾層` },
    batLeap: { school: 'bats', name: '連咬', max: 6, per: BAT_LEAP.countPer,
        desc: b => bl('batLeap') ? `多跳 ${b.per} 下` : `蝙蝠每咬 ${BAT_LEAP.every} 口，就在附近的怪之間連跳 ${BAT_LEAP.count} 下、一下咬一口`,
        totalDesc: () => `蝙蝠每咬 ${BAT_LEAP.every} 口，就在附近的怪之間連跳 ${leapCount()} 下、一下咬一口` },
    vwBite: { school: 'night', name: '撕咬', max: 6, per: VW_BITE_MORE, desc: () => bl('vwBite') ? `撕咬多咬 ${VW_BITE_MORE} 隻` : `你一直咬貼身的 ${VW_BITE_FIRST} 隻怪，吸回傷害的 ${pct(VW_BITE_LEECH)}`,
        totalDesc: () => `你一直咬貼身的 ${biteCount()} 隻怪` },
    // 夜之軀：沒有它時點滿專心月夜 2/8，後期一波掉好幾條血條、補不回來（4 張 ×8% 左右時 6/8）。拿滿 6 張 60%
    nightGuard: { school: 'night', name: '夜之軀', max: 6, per: 0.1, desc: b => bl('nightGuard') ? `入夜後受傷再 -${pct(b.per)}` : `入夜後你受的傷 -${pct(b.per)}`,
        totalDesc: () => `入夜後你受的傷 -${pct(blessVal('nightGuard'))}` },
    longNight: { school: 'night', name: '長夜', max: 6, per: 0.15, desc: b => bl('longNight') ? `每打倒 ${LONG_NIGHT_TEXT_KILLS} 隻怪，天亮再晚${secText(b.per * LONG_NIGHT_TEXT_KILLS)}` : `入夜後你每親手打倒 ${LONG_NIGHT_TEXT_KILLS} 隻怪，天亮晚${secText(b.per * LONG_NIGHT_TEXT_KILLS)}`,
        totalDesc: () => `入夜後你每親手打倒 ${LONG_NIGHT_TEXT_KILLS} 隻怪，天亮晚${secText(blessVal('longNight') * LONG_NIGHT_TEXT_KILLS)}` },
    nightHowl: { school: 'night', name: '狼嚎', max: 6, per: NIGHT_HOWL.everyStep,
        desc: b => bl('nightHowl') ? `狼嚎快${secText(b.per)}` : `入夜後每${secText(NIGHT_HOWL.every)}嚎一聲，在怪之間連跳 ${NIGHT_HOWL.jumps} 下`,
        totalDesc: () => `入夜後每${secText(nightHowlEvery())}嚎一聲，在怪之間連跳 ${NIGHT_HOWL.jumps} 下` },
    // 月引：前 5 張每張 -8%（20 → 12 秒，血月 10 秒），第 6 張只多 5%（20 → 11 秒）：冷卻縮到 10 秒就是血月永遠不停
    moonCall: { school: 'night', name: '月引', max: 6, per: 0.08, steps: [0.08, 0.16, 0.24, 0.32, 0.4, 0.45], desc: () => `血月冷卻 -${pct(stepUp('moonCall'))}`,
        totalDesc: () => `血月冷卻 -${pct(blessVal('moonCall'))}` },
    nightShade: { school: 'night', name: '影噬', max: 6, per: 1,
        desc: b => bl('nightShade') ? `影子多咬 ${b.per} 隻` : `入夜後每 ${NIGHT_SHADE.every} 秒，你的影子撲咬附近 ${b.per} 隻怪`,
        totalDesc: () => `入夜後每 ${NIGHT_SHADE.every} 秒，你的影子撲咬附近 ${bl('nightShade')} 隻怪` },
    nightClaw: { school: 'night', name: '裂爪', max: 6, per: NIGHT_CLAW.countPer,
        desc: b => bl('nightClaw') ? `多撕 ${b.per} 道影爪` : '撕咬時撕出一道影爪，劃傷後面整排怪',
        totalDesc: () => `撕咬時往外撕出 ${clawCount()} 道影爪，劃傷後面整排的怪` },
    dracula: { school: 'kin', name: '德古拉', legendary: true, max: 1, per: 0.5, desc: () => '打倒的首領會站起來成為你的眷屬' },
    undyingThrall: { school: 'kin', name: '不滅眷屬', legendary: true, max: 1, per: UNDYING_THRALL_CHANCE, desc: b => `眷屬倒下時，${pct(b.per)} 機率再站起來一次（不佔上限）` },
    countess: { school: 'bloodmagic', name: '血伯爵夫人', legendary: true, max: 1, per: 0.2, desc: b => `補到滿血以上的部分，${pct(b.per)} 變成最大血量` },
    freeBlood: { school: 'bloodmagic', name: '無償血祭', legendary: true, max: 1, per: 1, desc: () => `血爆花的血 ${FREE_BLOOD_BACK} 秒後全部補回來` },
    garlic: { school: 'night', name: '蒜也不怕', legendary: true, max: 1, per: 1, desc: () => '白天不再曬傷，眷屬白天也不變弱' },
    // 蝠群風暴：入夜那一刻是衝進怪堆的訊號
    batStorm: { school: 'bats', name: '蝠群風暴', legendary: true, max: 1, per: STORM_TIME, desc: b => `入夜那一刻，所有蝙蝠圍著你轉 ${b.per} 秒，碰到的怪都被吸血` },
    // 分裂：蝙蝠越咬越多，卡上的上限管不住牠們（傳說的破格）
    batSplit: { school: 'bats', name: '分裂', legendary: true, max: 1, per: BAT_SPLIT.every, desc: b => `蝙蝠每咬 ${b.per} 口分裂出一隻小蝙蝠（活 ${BAT_SPLIT.life} 秒，不佔上限）` },
    // 月狼：夜裡從遠程換成近戰，月夜「天黑就是你的」推到底
    moonWolf: { school: 'night', name: '月狼', legendary: true, max: 1, per: MOONWOLF_LEECH, desc: b => `入夜時飛刃換成扇形爪擊，吸血${timesText(b.per)}、移速 +${pct(MOONWOLF_SPEED - 1)}` },
    impaler: { school: 'bloodmagic', name: '穿刺公', legendary: true, max: 1, per: IMPALE.mult, desc: () => '每次血爆，地底竄出一根血樁刺穿附近最壯的怪' },
    bloodCocoon: { school: 'bloodmagic', name: '血繭', legendary: true, max: 1, per: COCOON.mult, desc: () => '每掉滿一整條血，血凝成繭，破繭時炸開整個畫面' },
    lordCall: { school: 'kin', name: '君臨', legendary: true, max: 1, per: LORD_CALL.every, desc: b => `每${secText(b.per)}所有眷屬跳回你身邊，落地一起撕開一圈` },
    fleshColossus: { school: 'kin', name: '血肉巨像', legendary: true, max: 1, per: COLOSSUS.need, desc: b => `${b.per} 隻同種的眷屬合成一隻巨像，空出的名額再轉化` },
    drainDry: { school: 'bats', name: '吸乾', legendary: true, max: 1, per: DRAIN_DRY.below, desc: b => `蝙蝠咬到血剩 ${pct(b.per)} 以下的怪，直接吸成乾屍` },
    giantBat: { school: 'bats', name: '巨蝠', legendary: true, max: 1, per: GIANT_BAT.every, desc: b => `每${secText(b.per)}蝠群聚成一隻巨蝠，衝過整個畫面` },
    moonFall: { school: 'night', name: '月墜', legendary: true, max: 1, per: MOON_FALL.mult, desc: () => '血月結束時，月亮墜下來砸碎你身邊的怪' },
    nightWalker: { school: 'night', name: '夜行者', legendary: true, max: 1, per: NIGHT_WALK.mult, desc: () => '入夜後你走路時，擦身而過的怪都被劃一刀' },
    // ---- 雙流派傳說 ----
    bloodRite: { school: DUO_SCHOOL, duo: ['bloodmagic', 'kin'], name: '血祭', legendary: true, max: 1, per: BLOOD_RITE.share, desc: () => '你血爆時，每隻眷屬也花自己的血炸一圈' },
    batTide: { school: DUO_SCHOOL, duo: ['bats', 'night'], name: '蝠潮', legendary: true, max: 1, per: BAT_TIDE.mult, desc: b => `入夜後蝙蝠的上限${timesText(b.per)}，天亮時多的飛走` },
    wolfEmbrace: { school: DUO_SCHOOL, duo: ['night', 'kin'], name: '狼群初擁', legendary: true, max: 1, per: 1, desc: () => '入夜時，你親手打倒的怪一定轉化成眷屬' },
});
function bloodPoolTime() { return BLOOD_POOL.time + BLOOD_POOL.per * Math.max(0, bl('bmPool') - 1); }
function batSonicEvery() { return BAT_SONIC.every - BAT_SONIC.per * Math.max(0, bl('batSonic') - 1); }
function batMistTime() { return BAT_MIST.time + BAT_MIST.per * Math.max(0, bl('batMist') - 1); }
function nightHowlEvery() { return NIGHT_HOWL.every - NIGHT_HOWL.everyStep * Math.max(0, bl('nightHowl') - 1); }
const VAMP_ACHV = { horde: 80, kinds: 8 };

Object.assign(UNIT_TYPES, {
    Thrall: {
        // 上限就是卡上寫的數字：主動轉化（這張卡）和打倒的怪站起來（onMonsterKill）共用同一個上限。
        // 每張 +3 隻時局外不點專心眷屬平均撐到 17 波（規範 12～14），+1 隻 10 波
        school: 'kin', card: { cap: 4, capPer: 2, every: 3 },
        // face：圖示整張放（見 UNIT_FACE_DEFAULT）
        cfg: () => CONFIG.thrall, Cls: () => Thrall, name: '眷屬', img: iconDataUrl('kin'), face: [50, 50, 100],
        // 補一隻：把身邊最近的一隻怪當場轉化；身邊沒有怪可以轉化（首領戰），就從倒下的眷屬裡喚回一隻
        canSummon: () => !!convertTarget() || (vampState().fallen.length > 0 && gameState.units.Thrall.count < thrallCap()),
        summon: (level) => {
            const m = convertTarget();
            if (m) { m.isAlive = false; raiseThrall(m, level); return; }
            const src = vampState().fallen.pop(), p = gameState.player, pos = p.getSummonPosition();
            spawnThrall(pos.x, pos.y, src, level);
            gameState.visualEffects.push(new ThrallRiseEffect(pos));
        },
    },
    // face：左邊兵種頭像對準頭（張開翅膀，頭在中間偏右）
    // 蝠群是一大群小兵：一隻很脆、一大波會死掉好幾輪，所以數量給得多（每張 +2）、補得快（同骷髏），被首領掃光也很快補回來
    // 蝙蝠不會升級（成長全看卡片），每口傷害一局都一樣：能跟上後段怪海的只有數量，所以跟骷髏一樣越後面的卡多給越多隻（capAccel）。
    BloodBat: { school: 'bats', card: { cap: 3, capPer: 2, capAccel: 0.2, every: 0.5, refill: SWARM_REFILL }, cfg: () => CONFIG.bloodBat, Cls: () => BloodBat, name: '蝠群', img: 'blood_bat.webp', face: [82, 5, 200],
        capMod: c => (bl('batTide') && vampState().night ? c * BAT_TIDE.mult : c) },
});

CLASSES.vampire = {
    name: '吸血鬼', title: '血月伯爵', portrait: 'vampire.webp', tagline: '吸血續命，打倒的怪站起來為你而戰',
    // unlockOld：已經沒有的舊解鎖條件（一局立下 3 份契約），舊存檔靠它解鎖的照樣算數
    unlock: 'wave30', unlockOld: 'pacts',
    // 成長全看卡片（同亡靈法師）：開局只有飛刃，開打前先選一張卡；眷屬、蝙蝠是那一派的卡帶的
    cardGrowth: true,
    startCards: [],
    // 血月是月夜派的招式卡；血爆是血魔法的招式卡（見 buildSkillBlessings）
    cards: ['Thrall', 'BloodBat'], schools: ['bloodmagic', 'kin', 'bats', 'night', 'soul'], ultSchool: 'night',
    schoolLearn: {
        bloodmagic: { name: '血爆', icon: 'bloodBurst', text: `每${secText(BLOOD_BURST.interval)}花 ${pct(BLOOD_BURST.hpCost)} 的血炸開身邊，中間掉的血越多越痛` },
    },
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        kinRate: { icon: 'kinRate', name: '轉化機率', max: 4, per: 0.02, costBase: 35, desc: m => `轉化機率 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
        sunWard: { icon: 'sunWard', name: '白天曬傷', max: 4, per: 0.12, costBase: 25, desc: m => `白天曬傷 -${pct(m.per)}`, total: (m, lv) => `-${pct(m.per * lv)}` },
    },
    hero: { imageName: 'vampire', baseHealth: VAMPIRE.baseHealth, moveSpeed: VAMPIRE.moveSpeed, mightPer: 1.6, strikeBase: VAMPIRE.blade.damage },
    currency: { icon: 'blood', glow: [124, 77, 255] },
    attack: (p, dt) => vampAttack(p, dt),
    update: (dt) => vampUpdate(dt),
    reset: () => { gameState.vamp = newVampState(); howlChains = []; },
    onOrbCollect: (value) => bloodPickup(value),
    onMonsterKill: (m) => {
        kinKill(m);
        if (bl('longNight')) longNightKill(m);
        if (!convertOnKill(m)) plagueRise(m);
    },
    onWaveStart: () => {
        const p = gameState.player;
        for (let i = 0; i < bl('vwPack') * BLESSINGS.vwPack.per && gameState.units.Thrall.count < thrallCap(); i++) {
            const pos = p.getSummonPosition();
            spawnThrall(pos.x, pos.y, 'wolf', gameState.units.Thrall.level, false);
        }
    },
    onBossKill: () => { if (!vampState().night) gameState.run.flags.vampDayBoss = true; },
    heroSpeedMult: () => moonWolfActive() ? MOONWOLF_SPEED : 1,
    onHeroOverheal: (over) => countessOverheal(over),
    heroDamageTakenMult: (src) => {
        return (vampState().night ? 1 - blessVal('nightGuard') : 1) * (bl('kinBond') && bondThralls().length ? 1 - KIN_BOND.share : 1)
            * (src && src.kissUntil > worldTime ? 1 - blessVal('batKiss') : 1);
    },
    // 掉的血蓄進下一發血爆；血湧：挨一下就有機率立刻血爆（不花血）
    onHeroHurt: (lostFrac, source) => {
        const v = vampState();
        kinOnHeroHurt(lostFrac, source);
        if (bl('batScatter')) batScatter();
        if (!schoolLearned('bloodmagic')) return;
        v.bloodLost += lostFrac;
        cocoonCharge(lostFrac);
        payBloodDebt(lostFrac);
        if (bl('bmMirror')) bloodMirror(source);
        if (!bl('bmSurge') || v.surgeCd > 0 || Math.random() >= blessVal('bmSurge')) return;
        v.surgeCd = BLOOD_SURGE_CD;
        heroBurst(gameState.player, burstRadius());
    },
    // 永生：每局一次，從棺木裡站起來
    preventDeath: () => {
        const v = vampState(), p = gameState.player;
        if (!bl('undying') || v.reborn) return false;
        v.reborn = true;
        gameState.run.flags.vampReborn = true;
        p.currentHealth = Math.round(p.maxHealth * RES_REBORN_HP);
        spawnParticles(p.pos.x, p.pos.y, '#9575CD', 40, 200, 0.8, 3);
        spawnFloatText(p.pos.x, p.pos.y - 40, '永生', '#D1C4E9', 20, 1.6, 'coffin');
        addShake(8);
        return true;
    },
    blockBolt: (b) => {
        if (!bl('nightVeil')) return false;
        let blocker = null;
        const rSq = RES_NIGHTVEIL_RADIUS * RES_NIGHTVEIL_RADIUS;
        summonGrid.forEachInRadius(b.pos, RES_NIGHTVEIL_RADIUS, s => { if (!blocker && s.isAlive && s instanceof BloodBat && distanceSq(s.pos, b.pos) <= rSq) blocker = s; });
        if (!blocker) return false;
        blocker.takeDamage(blocker.maxHealth * RES_NIGHTVEIL_COST);
        return true;
    },
    // 靈泉是聖水：站進去會燙
    onSpring: (r, dt) => {
        const v = vampState(), p = gameState.player;
        v.holyT -= dt;
        if (v.holyT > 0) return;
        v.holyT = HOLY_WATER_TICK;
        p.takeDamage(p.maxHealth * HOLY_WATER_BURN * HOLY_WATER_TICK, HOLY_WATER_KILLER);
        spawnParticles(p.pos.x, p.pos.y + 6, '#E3F2FD', 4, 40, 0.4, 3);
    },
    // 封印寶棺是吸血鬼的棺木：躺進去血全滿、立刻入夜
    onRelic: (r) => {
        if (r.kind !== 'coffin') return false;
        const p = gameState.player, v = vampState();
        p.currentHealth = p.maxHealth;
        v.moonT = Math.max(v.moonT, VAMPIRE.bloodMoon.duration);
        spawnFloatText(p.pos.x, p.pos.y - 34, '棺中長眠：血全滿、入夜', '#D1C4E9', 15, 1.6, 'coffinRelic');
        spawnParticles(p.pos.x, p.pos.y, '#9575CD', 30, 140, 0.7, 3);
        Sfx.play('pick');
        updateUI();
        return true;
    },
    blockHeroHit: () => bl('bmWard') > 0 && bloodWardBlock(),
    drawHero: (ctx, p) => { drawNightOwl(ctx, p); drawCocoon(ctx, p); drawBloodWard(ctx, p); drawBloodHeart(ctx, p); drawVampHud(ctx, p); },
    drawHeroUnder: (ctx, p) => { drawBatHive(ctx, p); drawNightGhosts(ctx, p); drawBurstCharge(ctx, p); drawMoonWolfAura(ctx, p); },
    drawWorld: (ctx) => { drawKinExtras(ctx); drawBatExtras(ctx); drawNightExtras(ctx); drawBloodEchoes(ctx); drawBloodMarks(ctx); drawBleeds(ctx); drawBatStorm(ctx); drawKinChains(ctx); drawGiantBats(ctx); },
    drawGround: (ctx) => { drawVampGround(ctx); drawBloodGround(ctx); drawNightRing(ctx); },
    drawScreen: (ctx) => drawVampSky(ctx),
    saveExtra: () => {
        const v = vampState();
        // 只存佔名額的：讀檔照名額數生回眷屬再依序套上種類，血疫、不滅站起來的混進來會把種類往後錯開
        return { thralls: gameState.summons.filter(s => s.isAlive && s instanceof Thrall && !s.plagueUntil && !s.revived).map(s => [s.config.srcType, s.elite ? 1 : 0, s.isBoss ? 1 : 0, s.colossus ? 1 : 0]),
            cycle: v.cycle, reborn: v.reborn, bonusHp: v.bonusHp };
    },
    loadExtra: (data) => {
        const list = (data.thralls || []).slice();
        for (const s of gameState.summons) if (s instanceof Thrall && list.length) { const [type, elite, boss, colossus] = list.shift(); s.colossus = !!colossus; s.setSource(type, !!elite, !!boss); s.currentHealth = s.maxHealth; }
        const v = vampState();
        v.cycle = data.cycle || 0; v.reborn = !!data.reborn; v.bonusHp = data.bonusHp || 0;
    },
    achv: {
        win: '永夜君王', speed: ['夜行', '血之疾行', '瞬息千里'],
        feats: [
            ['boss', '血之王冠', '轉化一隻首領', 60, () => gameState.summons.some(s => s.isAlive && s.isBoss)],
            ['horde', '夜之軍團', `同時有 ${VAMP_ACHV.horde} 隻眷屬與蝙蝠`, 50, () => gameState.units.Thrall.count + gameState.units.BloodBat.count >= VAMP_ACHV.horde],
            ['menagerie', '百鬼夜行', `眷屬裡同時有 ${VAMP_ACHV.kinds} 種不同的怪`, 50, () => new Set(gameState.summons.filter(s => s.isAlive && s instanceof Thrall).map(s => s.config.srcType)).size >= VAMP_ACHV.kinds],
            ['dayBoss', '日行者', '白天打倒首領', 40, () => !!gameState.run.flags.vampDayBoss],
            ['reborn', '不死之身', '從棺木復活之後通關', 80, () => gameState.endless && !!gameState.run.flags.vampReborn],
        ],
    },
    ultimate: {
        name: '血月', icon: 'bloodmoon', hint: '血月降臨：立刻入夜、全軍狂暴、吸血三倍、你的傷害三倍',
        use: () => useBloodMoon(),
    },
};
const HOLY_WATER_TICK = 0.5, HOLY_WATER_BURN = 0.06;
// 被聖水燙死時記的兇手：結算畫面、排行榜、對局紀錄都照怪物的格式讀兇手（config 的 type／name／imageName），圖用靈泉
const HOLY_WATER_KILLER = { config: { type: 'HolyWater', name: '聖水', imageName: 'relic_spring' } };

// cycle：晝夜走到哪（0～dayTime+nightTime()）；moonT：血月或棺木強制入夜的剩餘秒數；night：這一格是不是黑夜；
// pools：地上的血沼；mists：蝙蝠倒下化成的血霧；surgeCd：血湧還要等幾秒
function newVampState() {
    return { commandT: 0, commandOn: null, sacrificeAt: -99, fangN: 0, armorT: KIN_ARMOR.every, gazeT: 0, gazeOn: null, falls: [], sickles: [], arrowT: 0, owlT: 0, owlDive: null, discs: [], scatterAt: -99, fetchT: 0, whirlN: 0, whirls: [], plowT: 0, plowOn: 0, rainT: BAT_RAIN.every, swell: 0, burstN: 0, wardUntil: 0, wardLeft: 0, stepWalk: 0, lastX: 0, lastY: 0, prints: [], stillT: 0, circle: null, bladeN: 0, tides: [], heartT: BLOOD_HEART.beat, heartPulse: 0,
        cycle: 0, moonT: 0, night: false, bladeT: 0, burstT: 0, bloodLost: 0, biteT: 0, holyT: 0, reborn: false, bonusHp: 0, stormT: 0, clawT: 0, surgeCd: 0, pools: [], debtors: [], mists: [], fallen: [],
        echoes: [], bleeders: [], shadeT: 0, shades: [], chainT: 0, chains: [], chainFlash: 0,
        cocoonLost: 0, cocoonT: 0, lordT: LORD_CALL.every, colossusT: 0, giantBatT: GIANT_BAT.every, giantBats: [], ghostT: 0, ghosts: [] };
}
function vampState() { return gameState.vamp || (gameState.vamp = newVampState()); }
function thrallCap() { return summonCap('Thrall', unitStacks('Thrall')); }
function nightTime() { return VAMPIRE.nightTime; }
// 飛刃、撕咬跟眷屬一樣：黑夜變強、白天變弱（nightMult）；血月期間再乘上去
function heroNightMult() { return nightMult() * (vampState().moonT > 0 ? VAMPIRE.bloodMoon.heroMult : 1); }
// 長夜：親手打倒的怪把晝夜的時鐘往回撥（只在真的黑夜裡：血月強制入夜的白天不算）
function longNightKill(m) {
    const v = vampState();
    if (gameState.betweenWaves || m.heroBlowAt !== worldTime || v.cycle < VAMPIRE.dayTime) return;
    v.cycle = Math.max(VAMPIRE.dayTime, v.cycle - blessVal('longNight'));
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 8, LONG_NIGHT.color, 3, 40, 0.4, 2);
}
function bladeDamage() { return heroStrike(VAMPIRE.blade.damage) * heroNightMult(); }
function convertChance() {
    return (VAMPIRE.convertChance + classMeta('kinRate')) * (vampState().night ? VAMPIRE.nightConvert : 1);
}
function nightMult() {
    const v = vampState();
    if (v.night) return VAMPIRE.nightMult;
    return bl('garlic') ? 1 : VAMPIRE.dayMult;
}
// ---------- 血的經濟 ----------
// 伯爵夫人：補滿以上的部分一點一點長成最大血量（主角的 onHeroOverheal）
function countessOverheal(over) {
    if (!bl('countess')) return;
    const p = gameState.player, v = vampState(), cap = VAMPIRE.baseHealth * heroHpScale() * COUNTESS_MAX;
    const gain = Math.min(over * BLESSINGS.countess.per, cap - v.bonusHp);
    if (gain > 0) { v.bonusHp += gain; p.maxHealth = Math.round(p.maxHealth + gain); }
}
// 撿到血珠：回血（經驗照算，見 src/blessings.js 的 gainXp）
function bloodPickup(value) {
    healHero(value * VAMPIRE.hpPerBlood);
}

// ---------- 每格 ----------
function vampUpdate(dt) {
    const v = vampState(), p = gameState.player;
    if (!p) return;
    const fighting = !gameState.betweenWaves;
    if (fighting) v.cycle = (v.cycle + dt * dialSpeed(v, p)) % (VAMPIRE.dayTime + nightTime());
    const hadMoon = v.moonT > 0;
    v.moonT = Math.max(0, v.moonT - dt);
    if (hadMoon && v.moonT <= 0 && fighting && bl('moonFall')) moonFall(p);
    const wasNight = v.night;
    v.night = v.moonT > 0 || !fighting || v.cycle >= VAMPIRE.dayTime;
    if (wasNight !== v.night && fighting) spawnFloatText(p.pos.x, p.pos.y - 44, v.night ? '入夜' : '天亮了', v.night ? '#B39DDB' : '#FFE082', 15, 1.2, v.night ? 'moon' : 'sun');
    if (!wasNight && v.night && fighting) {
        if (bl('batStorm')) startBatStorm();
        if (bl('nightfall')) startNightfall(v);
        if (bl('moonWolf')) { spawnFloatText(p.pos.x, p.pos.y - 60, '月狼', MOONWOLF_SILVER, 15, 1.2, 'moonWolf'); spawnParticles(p.pos.x, p.pos.y, MOONWOLF_SILVER, 20, 120, 0.6, 3); }
        v.howlT = 0;
        if (bl('nightGuard')) introduceOnce('nightGuard', '夜之軀', '入夜後你受的傷變少', '#B39DDB', 'night');
    }
    v.stormT = Math.max(0, v.stormT - dt);
    if (wasNight !== v.night) for (const s of gameState.summons) if (s.isAlive && (s instanceof Thrall || s instanceof BloodBat)) s.refreshStats();
    if (wasNight && !v.night && bl('batTide')) batTideDawn();
    // 狼嚎：入夜那一刻先嚎一聲，之後整夜每幾秒一聲
    if (fighting && v.night && bl('nightHowl') && (v.howlT = (v.howlT || 0) - dt) <= 0 && nightHowl(p)) v.howlT = nightHowlEvery();
    updateHowlChains(dt);
    v.surgeCd = Math.max(0, v.surgeCd - dt);
    // 白天曬傷（不會曬到 sunFloor 以下）
    if (fighting && !v.night && !bl('garlic') && p.currentHealth > p.maxHealth * VAMPIRE.sunFloor) {
        p.currentHealth = Math.max(p.maxHealth * VAMPIRE.sunFloor, p.currentHealth - p.maxHealth * VAMPIRE.sunBurn * Math.max(0, 1 - classMeta('sunWard')) * dt);
    }
    // 血魔法：定時花一點自己的血炸開身邊
    bloodBurst(p, dt);
    updateBloodExtras(dt, v, p, fighting);
    updateKinExtras(dt, v, p, fighting);
    updateBatExtras(dt, v, p, fighting);
    updateNightExtras(dt, v, p, fighting);
    updateEchoes(dt);
    updatePools(dt);
    updateMists(dt);
    updateBleeds(dt);
    updateShades(dt);
    if (bl('kinChain')) updateKinChains(dt);
    if (bl('vwBite')) vampBite(p, dt);
    if (fighting && v.night && bl('nightShade')) nightShade(p, dt);
    updateCocoon(dt, p);
    if (fighting && bl('lordCall') && (v.lordT -= dt) <= 0) v.lordT = lordCall(p) ? LORD_CALL.every : LORD_CALL.retry;
    if (bl('fleshColossus')) updateColossus(dt);
    updateGiantBats(dt, p, fighting);
    if (fighting && v.night && bl('nightWalker')) nightWalk(p, dt);
    updateNightGhosts(dt);
}
// 影噬：每 every 秒撲咬最近的幾隻（附近沒怪就等到有）
const shadeTargets = [];
function nightShade(p, dt) {
    const v = vampState(), S = NIGHT_SHADE;
    if ((v.shadeT -= dt) > 0) return;
    shadeTargets.length = 0;
    monsterGrid.forEachTouching(p.pos, S.reach, m => { if (m.isAlive && !m.stealthed) shadeTargets.push({ m, d: distanceSq(m.pos, p.pos) }); });
    if (!shadeTargets.length) return;
    v.shadeT = S.every;
    shadeTargets.sort((a, b) => a.d - b.d);
    const dmg = S.damage * heroNightMult();
    for (let i = 0; i < Math.min(bl('nightShade'), shadeTargets.length); i++) {
        const m = shadeTargets[i].m;
        v.shades.push(new ShadeBiteEffect(p, m));
        afterDelay(S.time, () => {
            if (!m.isAlive) return;
            m.heroBlowAt = worldTime;
            m.takeDamage(dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, S.edge, 4, 50, 0.3, 2.2);
        });
    }
}
// 影噬的樣子：從主角腳下沿地面伸過去的一道影子（根部寬、越往前越細，兩側波浪起伏），前端一副上下顎張開、伸到牠身上時合上；咬完影子縮回去。
// 影子貼在地上：放在 v.shades、畫在地面那一層（drawVampGround），不蓋過主角和怪
function updateShades(dt) {
    const list = vampState().shades;
    for (let i = list.length - 1; i >= 0; i--) { list[i].update(dt); if (!list[i].isAlive) list.splice(i, 1); }
}
class ShadeBiteEffect extends TimedEffect {
    constructor(p, m) { super(p.pos, NIGHT_SHADE.time + NIGHT_SHADE.hold); this.p = p; this.m = m; this.to = { x: m.pos.x, y: m.pos.y }; }
    draw(ctx) {
        const S = NIGHT_SHADE, age = this.duration - this.life, p = this.p;
        if (this.m.isAlive) { this.to.x = this.m.pos.x; this.to.y = this.m.pos.y; }
        const fx = p.pos.x, fy = p.pos.y + p.imageHeight * 0.38, tx = this.to.x, ty = this.to.y + this.m.radius * 0.4;
        const grow = Math.min(1, age / S.time), back = age > S.time ? (age - S.time) / S.hold : 0, reach = grow * (1 - back);
        const dx = tx - fx, dy = ty - fy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, nx = -uy, ny = ux, L = len * reach;
        if (L < 2) return;
        ctx.save();
        ctx.globalAlpha = 1 - back * 0.6;
        // 影子身體：兩側各一條往前收細的波浪邊
        const N = 10, wave = age * 18;
        ctx.beginPath();
        for (let i = 0; i <= N; i++) {
            const t = i / N, w = S.w * (1 - t * 0.65) * (1 + 0.18 * Math.sin(wave + t * 9));
            const x = fx + ux * L * t + nx * w, y = fy + uy * L * t + ny * w;
            if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        for (let i = N; i >= 0; i--) {
            const t = i / N, w = S.w * (1 - t * 0.65) * (1 + 0.18 * Math.sin(wave + 2 + t * 9));
            ctx.lineTo(fx + ux * L * t - nx * w, fy + uy * L * t - ny * w);
        }
        ctx.closePath();
        ctx.fillStyle = S.body; ctx.fill();
        ctx.strokeStyle = S.edge; ctx.lineWidth = 1.4; ctx.stroke();
        // 前端的狼顎：伸到之前張開，到了合上
        const hx = fx + ux * L, hy = fy + uy * L, open = (1 - grow) * 0.9 + 0.12, J = S.jaw;
        for (const side of [1, -1]) {
            const a = Math.atan2(uy, ux) + side * open;
            const bx = hx - ux * 4, by = hy - uy * 4, ex = bx + Math.cos(a) * J, ey = by + Math.sin(a) * J;
            const cx = bx + Math.cos(a + side * 0.5) * J * 0.6, cy = by + Math.sin(a + side * 0.5) * J * 0.6;
            ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.lineTo(bx + Math.cos(a) * J * 0.35 - side * nx * 2, by + Math.sin(a) * J * 0.35 - side * ny * 2); ctx.closePath();
            ctx.fillStyle = '#1A0F3D'; ctx.strokeStyle = S.edge; ctx.lineWidth = 1.6; ctx.fill(); ctx.stroke();
            // 兩顆獠牙
            ctx.fillStyle = S.fang; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
            for (const f of [0.55, 0.85]) {
                const gx = bx + Math.cos(a) * J * f, gy = by + Math.sin(a) * J * f, ia = a - side * Math.PI / 2;
                ctx.beginPath(); ctx.moveTo(gx - Math.cos(a) * 1.6, gy - Math.sin(a) * 1.6); ctx.lineTo(gx + Math.cos(ia) * 4, gy + Math.sin(ia) * 4); ctx.lineTo(gx + Math.cos(a) * 1.6, gy + Math.sin(a) * 1.6); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 血影：每 gap 秒在原地炸一次，炸完卡上的次數就淡掉
function updateEchoes(dt) {
    const list = vampState().echoes;
    for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        if (e.left <= 0) { if ((e.fade -= dt) <= 0) list.splice(i, 1); continue; }
        if ((e.t -= dt) > 0) continue;
        burstAt(e, e.r, e.dmg);
        e.left--; e.t = BLOOD_ECHO.gap;
    }
}
function drawBloodEchoes(ctx) {
    const p = gameState.player, E = BLOOD_ECHO;
    if (!p || !p.image) return;
    for (const e of vampState().echoes) {
        if (!inView(e)) continue;
        const w = p.imageWidth, h = p.imageHeight, k = e.left > 0 ? 1 - e.t / E.gap : 0, fade = e.left > 0 ? 1 : e.fade / E.fade;
        ctx.save();
        ctx.globalAlpha = (E.alpha + E.pulse * k * k) * fade;
        ctx.drawImage(getSprite(p.image, w, h, E.tint, E.tintStrength, e.face < 0), e.x - w / 2, e.y - h / 2, w, h);
        if (e.left > 0) {
            // 腳下倒數圈：填滿就炸
            const fy = e.y + h * E.ringY;
            ctx.globalAlpha = 0.9;
            for (const [c, lw, end] of [[SHAPE_OUTLINE, 4, Math.PI * 2], [VAMP_ATTACK_COLOR, 2.2, Math.PI * 2 * k]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.ellipse(e.x, fy, E.ring, E.ring * 0.38, 0, -Math.PI / 2, -Math.PI / 2 + end); ctx.stroke();
            }
            // 頭上：還剩幾炸
            const top = e.y - h * 0.55, x0 = e.x - (e.left - 1) * E.dotGap / 2;
            ctx.fillStyle = '#D1C4E9'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
            for (let j = 0; j < e.left; j++) {
                const x = x0 + j * E.dotGap, d = E.dot;
                ctx.beginPath(); ctx.moveTo(x, top - d * 1.8); ctx.quadraticCurveTo(x + d * 1.2, top, x, top + d); ctx.quadraticCurveTo(x - d * 1.2, top, x, top - d * 1.8); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 放血：蝙蝠咬一口疊一層（同一張卡的層一樣長，先疊的先到期：從前面拿掉就好）
function addBleed(m, dps) {
    if (!m.isAlive) return;
    if (!m.bleed || !m.bleed.length) { m.bleed = []; m.bleedDps = 0; m.bleedAcc = 0; m.bleedT = BAT_BLEED.tick; vampState().bleeders.push(m); }
    m.bleed.push({ until: worldTime + batBleedTime(), dps });
    m.bleedDps += dps;
}
function updateBleeds(dt) {
    const list = vampState().bleeders;
    for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        while (m.bleed.length && m.bleed[0].until <= worldTime) m.bleedDps -= m.bleed.shift().dps;
        if (!m.isAlive || !m.bleed.length) { m.bleed = null; list.splice(i, 1); continue; }
        m.bleedAcc += m.bleedDps * dt;
        if ((m.bleedT -= dt) > 0) continue;
        m.bleedT = BAT_BLEED.tick;
        m.takeDamage(m.bleedAcc);
        m.bleedAcc = 0;
    }
}
// 放血的樣子：一滴一滴夜紫的血從怪身上往下滴，每滴各自錯開時間、位置；落到腳下淡掉
function drawBleeds(ctx) {
    const B = BAT_BLEED;
    ctx.save();
    ctx.lineWidth = 1.3; ctx.strokeStyle = SHAPE_OUTLINE;
    for (const m of vampState().bleeders) {
        if (!m.isAlive || !m.bleed || !inView(m.pos)) continue;
        const n = Math.min(B.drops, m.bleed.length), top = m.pos.y - m.imageHeight * 0.15, foot = m.pos.y + m.imageHeight * 0.4, half = m.radius * 0.8;
        for (let j = 0; j < n; j++) {
            const seed = (j * 0.618 + (m.radius % 1)) % 1, t = (worldTime / B.fall + seed) % 1;
            const x = m.pos.x + (seed * 2 - 1) * half, y = top + (foot - top) * t * t, s = B.size * (0.8 + 0.4 * seed);
            ctx.globalAlpha = Math.min(1, (1 - t) * 3);
            ctx.fillStyle = j % 2 ? B.light : B.color;
            ctx.beginPath(); ctx.moveTo(x, y - s * 1.9); ctx.quadraticCurveTo(x + s * 1.2, y, x, y + s); ctx.quadraticCurveTo(x - s * 1.2, y, x, y - s * 1.9); ctx.fill(); ctx.stroke();
        }
    }
    ctx.restore();
}
// 撕咬：咬貼身最近的幾隻（卡的張數），咬到的血吸回來
const biteTargets = [];
function vampBite(p, dt) {
    const v = vampState();
    v.biteT -= dt;
    if (v.biteT > 0) return;
    biteTargets.length = 0;
    monsterGrid.forEachTouching(p.pos, VW_BITE_RADIUS, m => {
        if (!m.isAlive || m.stealthed) return;
        const d = Math.sqrt(distanceSq(m.pos, p.pos)) - m.radius;
        if (d <= VW_BITE_RADIUS) biteTargets.push({ m, d });
    });
    if (!biteTargets.length) return;
    v.biteT = VW_BITE_EVERY;
    biteTargets.sort((a, b) => a.d - b.d);
    const dmg = VW_BITE_DAMAGE * heroNightMult();
    for (let i = 0; i < Math.min(biteCount(), biteTargets.length); i++) {
        const m = biteTargets[i].m;
        m.heroBlowAt = worldTime;
        m.takeDamage(dmg);
        healHero(dmg * (bladeLeech() + VW_BITE_LEECH));
        if (bl('nightTaint') && v.night) nightTaint(m, dmg);
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(p.pos, m.pos); gameState.visualEffects.push(fx); }
    }
    if (bl('nightClaw')) nightClaws(p, dmg * NIGHT_CLAW.share);
}
// 狼嚎：嚎聲先打最近的怪（照樣打最近的），再一隻跳一隻，一共 jumps 下（跳的規則見 updateHowlChains）。附近沒有怪就等到有再嚎
function nightHowl(p) {
    const t = monsterGrid.nearestShared(p.pos, NIGHT_HOWL.reach);
    if (!t || !t.isAlive) return false;
    howlChains.push({ x: p.pos.x, y: p.pos.y - p.imageHeight * NIGHT_HOWL.head, next: t, hit: new Set(), left: NIGHT_HOWL.jumps, t: 0, dmg: NIGHT_HOWL.damage * heroNightMult() });
    gameState.visualEffects.push(new HowlEffect(p));
    introduceOnce('nightHowl', '狼嚎', '入夜後每幾秒仰天一嚎，嚎聲在怪之間一隻跳一隻', MOONWOLF_SILVER, 'nightHowl');
    return true;
}
function updateHowlChains(dt) {
    const H = NIGHT_HOWL;
    for (let i = howlChains.length - 1; i >= 0; i--) {
        const c = howlChains[i];
        if ((c.t -= dt) > 0) continue;
        const m = c.next;
        // 跳到半路那隻被別人打倒了：照樣從牠倒下的地方跳下一隻，不算一跳
        if (m.isAlive) { m.takeDamage(c.dmg); c.left--; }
        c.hit.add(m);
        if (inView(m.pos) || inView(c)) gameState.visualEffects.push(new HowlEchoEffect(c, m));
        c.x = m.pos.x; c.y = m.pos.y;
        // 先跳沒打過的；都打過了就跳回打過的（剛打的那隻除外）；身邊只剩這一隻（單挑首領）就再打牠，跳幾隻就打幾下（第 16 條）
        let best = null, bd = Infinity, again = null, ad = Infinity;
        if (c.left > 0) monsterGrid.forEachTouching(c, H.hop, o => {
            if (!o.isAlive || o === m) return;
            const d = distanceSq(o.pos, c);
            if (!c.hit.has(o)) { if (d < bd) { bd = d; best = o; } } else if (d < ad) { ad = d; again = o; }
        });
        best = best || again || (c.left > 0 && m.isAlive ? m : null);
        if (!best) { howlChains.splice(i, 1); continue; }
        c.next = best; c.t = H.hopDelay;
    }
}
function bladeLeech() {
    return VAMPIRE.blade.leech * (vampState().moonT > 0 ? VAMPIRE.bloodMoon.leechMult : 1);
}

// ---------- 普攻：血之飛刃 ----------
const VAMP_BLADE = { projectileSpeed: 360, projectileRadius: 4, projectileColor: VAMP_ATTACK_COLOR, boltStyle: 'nightCrescent' };
// 血之飛刃：一彎夜紫色的月牙刃，邊飛邊轉，身後一圈紫光（我方攻擊不用紅，見專案 CLAUDE.md）
SHAPE_SPRITES.nightCrescent = {
    len: 18, wid: 18, spin: 3, glow: VAMP_ATTACK_COLOR,
    draw(g) {
        g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
        // 月牙：外圓減掉偏一邊的內圓
        g.fillStyle = VAMP_ATTACK_COLOR;
        g.beginPath(); g.arc(0, 0, 8, -Math.PI * 0.85, Math.PI * 0.85); g.arc(-3.5, 0, 6.2, Math.PI * 0.62, -Math.PI * 0.62, true); g.closePath(); g.fill(); g.stroke();
        // 刃口的亮邊
        g.strokeStyle = '#EDE7F6'; g.lineWidth = 1.2;
        g.beginPath(); g.arc(0, 0, 6.8, -Math.PI * 0.6, Math.PI * 0.6); g.stroke();
    },
};
// 飛刃命中時吸血：Projectile 打中會呼叫 owner.healFromDamage
// preHit 在傷害之前呼叫：怪在 takeDamage 裡就會死、觸發 onMonsterKill，事後才標記就來不及（狼群初擁要認「是你親手打倒的」）
const vampBladeOwner = { healFromDamage: (dealt) => healHero(dealt * bladeLeech()), preHit: (m) => { m.heroBlowAt = worldTime; }, onHit: (m) => bladeHit(m) };
const vampTargets = [];
function vampAttack(p, dt) {
    const v = vampState(), B = VAMPIRE.blade;
    if (moonWolfActive()) { moonClaw(p, dt); return; }
    v.bladeT -= dt;
    if (v.bladeT > 0) return;
    const rSq = B.range * B.range;
    vampTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, B.range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, p.pos); if (d <= rSq) vampTargets.push({ m, d }); } });
    if (!vampTargets.length) return;
    vampTargets.sort((a, b) => a.d - b.d);
    v.bladeT = B.interval;
    const pr = getProjectileFromPool();
    pr.init(p.pos.x, p.pos.y - 6, vampTargets[0].m, VAMP_BLADE, bladeDamage(), vampBladeOwner, 0, false);
    gameState.projectiles.push(pr);
    if (bl('moonDisc') && vampState().night) throwMoonDisc(p, vampTargets[0].m);
    if (bl('kinVolley')) kinVolley();
    Sfx.play('mageBolt');
}

// ---------- 雙流派「蝠潮」：天亮時超出上限的蝙蝠飛走 ----------
function batTideDawn() {
    let extra = gameState.units.BloodBat.count - summonCap('BloodBat', unitStacks('BloodBat'));
    for (const s of gameState.summons) {
        if (extra <= 0) break;
        if (!s.isAlive || !(s instanceof BloodBat) || s.life !== undefined || s.leaving) continue;
        s.leaving = BAT_TIDE.leave; s.carry = null;
        gameState.units.BloodBat.count--;
        extra--;
    }
    updateUI();
}

// ---------- 傳說「月狼」：入夜時飛刃換成扇形爪擊 ----------
const MOONWOLF_SILVER = '#E1D5FF';
function moonWolfActive() { return bl('moonWolf') && vampState().night; }
function moonClaw(p, dt) {
    const v = vampState();
    v.clawT -= dt;
    if (v.clawT > 0) return;
    const t = monsterGrid.nearestShared(p.pos, MOONWOLF_RANGE);
    if (!t || !t.isAlive || t.stealthed) return;
    v.clawT = MOONWOLF_EVERY;
    const ang = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
    const dmg = bladeDamage() * MOONWOLF_MULT;
    let total = 0;
    monsterGrid.forEachTouching(p.pos, MOONWOLF_RANGE, m => {
        if (!m.isAlive || m.stealthed || !touchesSector(p.pos, Math.cos(ang), Math.sin(ang), MOONWOLF_ARC / 2, MOONWOLF_RANGE, m)) return;
        m.heroBlowAt = worldTime;
        m.takeDamage(dmg); total += dmg;
        bladeHit(m);
    });
    healHero(total * bladeLeech() * MOONWOLF_LEECH);
    p.facingDirection = Math.cos(ang) >= 0 ? 1 : -1;
    gameState.visualEffects.push(new MoonClawEffect(p.pos, ang));
    Sfx.play('hit');
}
// 爪擊：三道彎月形的爪痕沿著扇形劃過去，銀紫色（我方攻擊不用紅）；三道起點各錯開 STAGGER，終點都停在扇形的邊（不畫出抓得到的範圍）
const MOONWOLF_CLAW_STAGGER = 0.08;
class MoonClawEffect extends TimedEffect {
    constructor(pos, ang) { super({ x: pos.x, y: pos.y }, 0.28); this.ang = ang; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, half = MOONWOLF_ARC / 2;
        const sweep = Math.min(1, k * 2.2), from = this.ang - half, to = from + MOONWOLF_ARC * sweep;
        ctx.save();
        ctx.globalAlpha = k < 0.5 ? 1 : (1 - k) / 0.5;
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const r = MOONWOLF_RANGE * (0.55 + i * 0.2);
            for (const [col, lw] of [[VAMP_ATTACK_DARK, 7], [VAMP_ATTACK_COLOR, 4.5], [MOONWOLF_SILVER, 1.8]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw * (1 - i * 0.15);
                ctx.beginPath(); ctx.arc(x, y, r, from + i * MOONWOLF_CLAW_STAGGER, Math.max(from + i * MOONWOLF_CLAW_STAGGER, to)); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 入夜的月狼：腳下一圈銀紫光，頭頂冒出兩隻尖尖的狼耳（畫在身體之前，看起來是從頭後面長出來的）
function drawMoonWolfAura(ctx, p) {
    if (!moonWolfActive()) return;
    const top = p.pos.y - p.imageHeight * 0.5 + 4;
    ctx.save();
    ctx.globalAlpha = 0.45 + 0.15 * Math.sin(worldTime * 5);
    ctx.drawImage(getGlowSprite(MOONWOLF_SILVER), p.pos.x - 36, p.pos.y + p.imageHeight * 0.3 - 14, 72, 28);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#B0A8C8'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(p.pos.x + s * 3, top + 2); ctx.lineTo(p.pos.x + s * 11, top - 11); ctx.lineTo(p.pos.x + s * 13, top + 3); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = MOONWOLF_SILVER;
        ctx.beginPath(); ctx.moveTo(p.pos.x + s * 6, top + 1); ctx.lineTo(p.pos.x + s * 10.5, top - 6); ctx.lineTo(p.pos.x + s * 11.5, top + 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#B0A8C8';
    }
    ctx.restore();
}

// ---------- 傳說「蝠群風暴」：入夜那一刻，所有蝙蝠繞著你轉 ----------
function startBatStorm() {
    const v = vampState(), bats = gameState.summons.filter(s => s.isAlive && s instanceof BloodBat);
    if (!bats.length) return;
    v.stormT = STORM_TIME;
    bats.forEach((b, i) => { b.stormSlot = i / bats.length; b.stormR = STORM_RADIUS + STORM_SPREAD * ((i * 0.618) % 1); b.stormBite = Math.random() * STORM_BITE_EVERY; });
    const p = gameState.player;
    spawnFloatText(p.pos.x, p.pos.y - 72, '蝠群風暴', '#D1C4E9', 15, 1.2, 'batStorm');
}
function stormBat(b, dt) {
    const p = gameState.player, a = worldTime * STORM_SPIN + b.stormSlot * Math.PI * 2;
    const gx = p.pos.x + Math.cos(a) * b.stormR, gy = p.pos.y + Math.sin(a) * b.stormR * 0.8;
    const f = Math.min(1, dt * 12), dx = (gx - b.pos.x) * f;
    b.pos.x += dx; b.pos.y += (gy - b.pos.y) * f;
    if (Math.abs(dx) > 0.2) b.facingDirection = dx > 0 ? 1 : -1;
    b.stormBite -= dt;
    if (b.stormBite > 0) return;
    b.stormBite = STORM_BITE_EVERY;
    const dmg = b.attack * STORM_MULT;
    let hit = 0;
    monsterGrid.forEachTouching(b.pos, STORM_HIT_RADIUS, m => { if (m.isAlive) { m.takeDamage(dmg); m.lastHitByThrall = true; hit += dmg; } });
    if (hit > 0) { healHero(hit * (STORM_DRAIN + blessVal('batDrain'))); if (inView(b.pos)) spawnParticles(b.pos.x, b.pos.y, VAMP_ATTACK_COLOR, 2, 40, 0.3, 2); }
}
// 風暴：繞著吸血鬼的幾道紫色氣旋（蝙蝠本身照常畫，氣旋讓「一圈在轉」一眼看得出來）
const STORM_ARCS = 4, STORM_TRAIL = 0.7;
function drawBatStorm(ctx) {
    const v = vampState(), p = gameState.player;
    if (v.stormT <= 0 || !p) return;
    const alpha = Math.min(1, v.stormT / 0.5, (STORM_TIME - v.stormT) / 0.3);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < STORM_ARCS; i++) {
        const r = STORM_RADIUS + STORM_SPREAD * (i / STORM_ARCS), a = worldTime * STORM_SPIN * (1 + i * 0.1) + i * 1.7;
        ctx.globalAlpha = alpha * (0.5 - i * 0.08);
        ctx.strokeStyle = i % 2 ? '#B39DDB' : VAMP_ATTACK_COLOR; ctx.lineWidth = 5 - i;
        ctx.beginPath(); ctx.ellipse(p.pos.x, p.pos.y, r, r * 0.8, 0, a, a + Math.PI * 0.9); ctx.stroke();
    }
    // 每隻蝙蝠身後一道拖尾、身上一圈光：黑夜裡深紫的蝙蝠才看得出在繞圈
    const glow = getGlowSprite('#B39DDB');
    for (const b of gameState.summons) {
        if (!b.isAlive || !(b instanceof BloodBat) || b.stormSlot === undefined) continue;
        const a = worldTime * STORM_SPIN + b.stormSlot * Math.PI * 2;
        ctx.globalAlpha = alpha * 0.8;
        ctx.strokeStyle = '#D1C4E9'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(p.pos.x, p.pos.y, b.stormR, b.stormR * 0.8, 0, a - STORM_TRAIL, a); ctx.stroke();
        ctx.globalAlpha = alpha * 0.55;
        ctx.drawImage(glow, b.pos.x - 15, b.pos.y - 15, 30, 30);
    }
    ctx.restore();
}

// ---------- 血魔法：花一點自己的血，炸開身邊；中間掉的血越多越痛 ----------
function burstRadius() { return BLOOD_BURST.radius * (1 + vampState().swell); }
function burstCharge() { return Math.min(BLOOD_BURST.lostCap, vampState().bloodLost); }
function burstDamage() { return BLOOD_BURST.damage * (1 + burstCharge() * BLOOD_BURST.lostBonus); }
// 主角腳下的蓄力血環（見 CHARGE_RING）
function drawBurstCharge(ctx, p) {
    if (!schoolLearned('bloodmagic')) return;
    const C = CHARGE_RING, k = burstCharge() / BLOOD_BURST.lostCap, x = p.pos.x, y = p.pos.y + p.imageHeight * 0.42;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.ellipse(x, y, C.rx, C.ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = C.track; ctx.lineWidth = C.width; ctx.stroke();
    if (k > 0) {
        const w = C.width + (C.widthFull - C.width) * k, a0 = C.start;
        ctx.beginPath(); ctx.ellipse(x, y, C.rx, C.ry, 0, a0, a0 + Math.PI * 2 * k);
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = w + 2; ctx.stroke();
        ctx.strokeStyle = VAMP_ATTACK_COLOR; ctx.lineWidth = w; ctx.stroke();
        const n = Math.ceil(k * C.drops);
        ctx.fillStyle = C.drop; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (let i = 0; i < n; i++) {
            const a = worldTime * C.spin + i * Math.PI * 2 / C.drops, dx = x + Math.cos(a) * C.rx, dy = y + Math.sin(a) * C.ry;
            ctx.beginPath(); ctx.moveTo(dx, dy - 4); ctx.quadraticCurveTo(dx + 3, dy + 0.5, dx, dy + 2.6); ctx.quadraticCurveTo(dx - 3, dy + 0.5, dx, dy - 4); ctx.fill(); ctx.stroke();
        }
    }
    ctx.restore();
}
function bloodBurst(p, dt) {
    const v = vampState();
    if (!schoolLearned('bloodmagic')) return;
    v.burstT -= dt;
    if (v.burstT > 0) return;
    const radius = burstRadius();
    if (!monsterGrid.anyWithin(p.pos, radius)) return;
    v.burstT = BLOOD_BURST.interval;
    const hp0 = p.currentHealth;
    p.currentHealth = Math.max(1, hp0 - hp0 * BLOOD_BURST.hpCost);
    const lost = (hp0 - p.currentHealth) / p.maxHealth;
    v.bloodLost += lost;
    cocoonCharge(lost);
    payBloodDebt(lost);
    // 無償血祭：花掉的血過一下全部補回來（掉的那一下照樣蓄力、付血債）
    if (bl('freeBlood')) { const back = hp0 - p.currentHealth; afterDelay(FREE_BLOOD_BACK, () => healHero(back)); }
    heroBurst(p, radius);
}
// 主角腳下炸一次（定時的血爆、血湧）：血環、血祭、血沼。蓄的血這一發用掉
function heroBurst(p, radius) {
    const dmg = burstDamage(), v = vampState();
    v.bloodLost = 0;
    burstAt(p.pos, radius, dmg);
    // 血漲：這一炸圈到幾隻，下一炸就大多少
    if (bl('bmSwell')) {
        let n = 0;
        monsterGrid.forEachTouching(p.pos, radius, m => { if (m.isAlive && distanceSq(m.pos, p.pos) <= (radius + m.radius) ** 2) n++; });
        v.swell = n * blessVal('bmSwell');
    }
    if (bl('impaler')) impale(p, dmg);
    if (bl('bmSplash')) bloodSplash(p, dmg * BLOOD_SPLASH.share);
    if (bl('bmEcho')) vampState().echoes.push({ x: p.pos.x, y: p.pos.y, face: p.facingDirection || 1, left: bl('bmEcho'), t: BLOOD_ECHO.gap, dmg: dmg * BLOOD_ECHO.share, r: radius, fade: BLOOD_ECHO.fade });
    // 雙流派「血祭」：每隻眷屬花一點自己的血，在身邊跟著炸（扣不死）
    if (bl('bloodRite')) for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Thrall)) continue;
        s.currentHealth = Math.max(1, s.currentHealth - s.maxHealth * BLOOD_RITE.cost);
        burstAt(s.pos, radius * BLOOD_RITE.radius, dmg * BLOOD_RITE.share);
    }
    if (bl('bmPool')) {
        const life = bloodPoolTime();
        vampState().pools.push({ x: p.pos.x, y: p.pos.y, r: radius * BLOOD_POOL.radius, t: life, life, tick: BLOOD_POOL.tick, dmg: dmg * BLOOD_POOL.share, seed: Math.random() * 10 });
    }
    addShake(3);
    burstExtras(p, dmg);
}
// 炸開一圈：血環擴到牠那裡才挨打（吸血也跟著那一下回）。血崩：炸死的怪原地再炸一圈，傷害一圈比一圈小
function burstAt(center, radius, dmg) {
    const c = { x: center.x, y: center.y }, leech = blessVal('bmLeech');
    monsterGrid.forEachTouching(c, radius, m => {
        if (!m.isAlive) return;
        afterDelay(ringReach(c, m, radius, BLOOD_BURST_TIME, 1, BLOOD_BURST_RING_START), () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (leech) healHero(dmg * leech);
            if (m.isAlive && bl('bmMark')) { m.bloodMarkUntil = worldTime + BLOOD_MARK.time; m.bloodMarkDmg = dmg * blessVal('bmMark'); }
            if (m.isAlive && bl('bmDebt')) { if (!(m.bloodDebtUntil > worldTime)) vampState().debtors.push(m); m.bloodDebtUntil = worldTime + BLOOD_DEBT.time; }
            if (!m.isAlive && bl('bloodCascade')) burstAt(m.pos, burstRadius() * BURST_CHAIN.radius, dmg * BURST_CHAIN.mult);
        });
    });
    gameState.visualEffects.push(new BloodBurstEffect(c, radius));
}
// ---------- 月夜補的卡（規則在 NIGHT_GAZE 那一段） ----------
function dialSpeed(v, p) {
    if (!bl('moonDial') || v.cycle >= VAMPIRE.dayTime) return 1;
    return 1 + (1 - Math.max(0, Math.min(1, p.currentHealth / p.maxHealth))) * MOON_DIAL.speed;
}
function startNightfall(v) {
    v.falls.push({ t: 0, x0: camera.x - NIGHTFALL.band, w: view.w + NIGHTFALL.band * 2, hit: new Set(), dmg: bladeDamage() * nightfallPer() });
}
function nightTaint(m, dmg) {
    const share = dmg * blessVal('nightTaint'), T = NIGHT_TAINT.touch;
    monsterGrid.forEachTouching(m.pos, m.radius + T, o => {
        if (o === m || !o.isAlive || distanceSq(o.pos, m.pos) > (o.radius + m.radius + T) ** 2) return;
        o.takeDamage(share);
        if (inView(o.pos) && Math.random() < 0.5) gameState.visualEffects.push(new TaintEffect(m.pos, o.pos));
    });
}
function throwMoonDisc(p, t) {
    let ux = t.pos.x - p.pos.x, uy = t.pos.y - p.pos.y;
    const d = Math.hypot(ux, uy) || 1;
    ux /= d; uy /= d;
    vampState().discs.push({ t: 0, ux, uy, x: p.pos.x, y: p.pos.y - 6, out: new Set(), back: new Set(), dmg: bladeDamage() * MOON_DISC.mult });
}
function updateNightExtras(dt, v, p, fighting) {
    if (!p.isAlive) return;
    // 血瞳：夜裡站定才瞪，瞪著最近的那隻
    v.gazeOn = null;
    if (bl('crimsonEye') && fighting && v.night && v.stillT >= NIGHT_GAZE.still) {
        const m = monsterGrid.nearest(p.pos, NIGHT_GAZE.reach);
        if (m && m.isAlive && distanceSq(m.pos, p.pos) <= NIGHT_GAZE.reach ** 2) {
            v.gazeOn = m;
            if ((v.gazeT -= dt) <= 0) { v.gazeT = NIGHT_GAZE.tick; m.takeDamage(bladeDamage() * gazePer()); }
        }
    }
    // 夜臨：一條夜色從左掃到右
    for (let i = v.falls.length - 1; i >= 0; i--) {
        const f = v.falls[i];
        f.t += dt;
        const edge = f.x0 + f.w * Math.min(1, f.t / NIGHTFALL.time);
        for (const m of gameState.monsters) {
            if (!m.isAlive || f.hit.has(m) || m.pos.x > edge || m.pos.x < f.x0 || m.pos.y < camera.y - 40 || m.pos.y > camera.y + view.h + 40) continue;
            f.hit.add(m);
            m.takeDamage(f.dmg);
        }
        if (f.t >= NIGHTFALL.time + 0.4) v.falls.splice(i, 1);
    }
    // 月鐮：一圈一圈掃，每圈每隻一下
    for (let i = v.sickles.length - 1; i >= 0; i--) {
        const s = v.sickles[i], S = MOON_SICKLE, a0 = s.a0 + (s.t / S.time) * Math.PI * 2;
        s.t += dt;
        const a1 = s.a0 + (s.t / S.time) * Math.PI * 2, lap = Math.floor(s.t / S.time);
        if (lap !== s.lap) { s.lap = lap; s.hit.clear(); }
        if (lap >= s.n) { v.sickles.splice(i, 1); continue; }
        const dmg = bladeDamage() * S.mult;
        monsterGrid.forEachTouching(p.pos, S.r, m => {
            if (!m.isAlive || s.hit.has(m)) return;
            let a = Math.atan2(m.pos.y - p.pos.y, m.pos.x - p.pos.x);
            while (a < a0) a += Math.PI * 2;
            while (a - Math.PI * 2 >= a0) a -= Math.PI * 2;
            if (a > a1 + 0.2) return;
            s.hit.add(m);
            m.takeDamage(dmg);
        });
    }
    // 夜環：跨進來的那一刻
    if (bl('nightRing') && fighting && v.night) {
        const R = NIGHT_RING, dmg = bladeDamage() * nightRingPer();
        monsterGrid.forEachInRadius(p.pos, R.r + R.scan, m => {
            if (!m.isAlive) return;
            const inside = distanceSq(m.pos, p.pos) <= R.r * R.r;
            if (inside && m.ringOut && !(m.ringCd > worldTime)) {
                m.ringCd = worldTime + R.cd;
                m.takeDamage(dmg);
                if (inView(m.pos)) gameState.visualEffects.push(new RingCutEffect(p.pos, m.pos));
            }
            m.ringOut = !inside;
        });
    }
    // 月照：最遠的幾隻
    if (bl('moonShaft') && fighting && v.night && (v.arrowT -= dt) <= 0) {
        v.arrowT = MOON_ARROW.every;
        const list = gameState.monsters.filter(m => m.isAlive && m.pos.x > camera.x && m.pos.x < camera.x + view.w && m.pos.y > camera.y && m.pos.y < camera.y + view.h);
        list.sort((a, b) => distanceSq(b.pos, p.pos) - distanceSq(a.pos, p.pos));
        const dmg = bladeDamage() * MOON_ARROW.mult;
        for (const m of list.slice(0, blessVal('moonShaft'))) gameState.visualEffects.push(new MoonArrowEffect(m, dmg));
    }
    // 夜梟：背後來的
    const face = p.facingDirection < 0 ? -1 : 1, turned = v.owlFace !== undefined && face !== v.owlFace;
    v.owlFace = face;
    v.owlT -= dt;
    if (bl('nightOwl') && fighting && v.night && !v.owlDive && turned && v.owlT <= 0) {
        const f = face;
        let best = null, bd = NIGHT_OWL.reach ** 2;
        monsterGrid.forEachInRadius(p.pos, NIGHT_OWL.reach, m => {
            if (!m.isAlive || (m.pos.x - p.pos.x) * f > 0) return;
            const d = distanceSq(m.pos, p.pos);
            if (d < bd) { bd = d; best = m; }
        });
        if (best) { v.owlT = NIGHT_OWL.cd; v.owlDive = { m: best, t: 0, x: best.pos.x, y: best.pos.y, hit: false }; }
    }
    if (v.owlDive) {
        const o = v.owlDive;
        o.t += dt;
        if (o.m.isAlive) { o.x = o.m.pos.x; o.y = o.m.pos.y; }
        if (!o.hit && o.t >= NIGHT_OWL.time * 0.5) { o.hit = true; if (o.m.isAlive) o.m.takeDamage(bladeDamage() * owlPer()); if (inView(o)) spawnParticles(o.x, o.y - 8, '#D7CCC8', 5, 60, 0.3, 2); }
        if (o.t >= NIGHT_OWL.time) v.owlDive = null;
    }
    // 月輪：飛出去、飛回你身上
    for (let i = v.discs.length - 1; i >= 0; i--) {
        const d = v.discs[i], D = MOON_DISC;
        d.t += dt;
        let k, set;
        if (d.t < D.time) { k = 1 - (1 - d.t / D.time) ** 2; set = d.out; d.x = p.pos.x + d.ux * D.reach * k; d.y = p.pos.y - 6 + d.uy * D.reach * k; d.tx = d.x; d.ty = d.y; }
        else {
            const b = Math.min(1, (d.t - D.time) / D.time); set = d.back;
            d.x = d.tx + (p.pos.x - d.tx) * b * b; d.y = d.ty + (p.pos.y - 6 - d.ty) * b * b;
            if (b >= 1) { v.discs.splice(i, 1); continue; }
        }
        monsterGrid.forEachTouching(d, D.r, m => { if (m.isAlive && !set.has(m) && distanceSq(m.pos, d) <= (D.r + m.radius) ** 2) { set.add(m); m.takeDamage(d.dmg); } });
    }
}
// 夜染：被咬的那隻往貼著牠的怪伸出一道墨黑的觸鬚
class TaintEffect extends TimedEffect {
    constructor(a, b) { super({ x: b.x, y: b.y }, 0.3); this.a = { x: a.x, y: a.y - 8 }; this.b = { x: b.x, y: b.y - 8 }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = this.a, b = this.b, mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.3, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.3;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, w] of [['#1A0F3D', 5], ['#5E35B1', 2.2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, b.x, b.y); ctx.stroke(); }
        ctx.fillStyle = '#1A0F3D'; ctx.beginPath(); ctx.arc(b.x, b.y, 4 + k * 3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
// 夜環：怪跨進來的地方，環上亮起一道淡紫的割痕
class RingCutEffect extends TimedEffect {
    constructor(c, m) { super({ x: m.x, y: m.y }, 0.3); this.a = Math.atan2(m.y - c.y, m.x - c.x); this.at = { x: c.x + Math.cos(this.a) * NIGHT_RING.r, y: c.y + Math.sin(this.a) * NIGHT_RING.r * 0.62 }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, n = this.a + Math.PI / 2, L = 14 + k * 8, x = this.at.x, y = this.at.y - 6;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 5], ['#EDE7F6', 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x - Math.cos(n) * L, y - Math.sin(n) * L); ctx.lineTo(x + Math.cos(n) * L, y + Math.sin(n) * L); ctx.stroke(); }
        ctx.restore();
    }
}
// 月照：一道銀紫的月光從畫面上方直直照下來，打在那隻怪身上，落地一圈月白的光
class MoonArrowEffect extends TimedEffect {
    constructor(m, dmg) { super({ x: m.pos.x, y: m.pos.y }, MOON_ARROW.time + 0.25); this.m = m; this.dmg = dmg; this.x = m.pos.x; this.y = m.pos.y; }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive && !this.hit) { this.x = this.m.pos.x; this.y = this.m.pos.y; }
        if (this.hit || this.duration - this.life < MOON_ARROW.time) return;
        this.hit = true;
        if (this.m.isAlive) this.m.takeDamage(this.dmg);
    }
    draw(ctx) {
        const t = this.duration - this.life, T = MOON_ARROW.time, top = camera.y - 20, x = this.x, y = this.y - 8;
        ctx.save();
        ctx.lineCap = 'round';
        if (t < T) {
            const k = t / T, head = top + (y - top) * k;
            ctx.globalAlpha = 0.85;
            for (const [c, w] of [['rgba(179, 157, 219, 0.35)', 10], ['#D1C4E9', 3.2], ['#FAFAFA', 1.4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, Math.max(top, head - 120)); ctx.lineTo(x, head); ctx.stroke(); }
            ctx.fillStyle = '#FAFAFA'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(x, head + 10); ctx.lineTo(x - 5, head - 2); ctx.lineTo(x + 5, head - 2); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else {
            const k = (t - T) / 0.25;
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.ellipse(x, y + 8, 10 + k * 16, (10 + k * 16) * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = '#B39DDB'; ctx.lineWidth = 6 * (1 - k);
            ctx.beginPath(); ctx.moveTo(x, y - 60 * (1 - k)); ctx.lineTo(x, y + 4); ctx.stroke();
        }
        ctx.restore();
    }
}
// 夜環：腳下一圈深紫的環，環上一圈尖刺朝外，慢慢轉（同時只有一個）
const nightRingSpr = spriteOnce(240, 240, g => {
    g.translate(120, 120);
    g.strokeStyle = 'rgba(26, 15, 61, 0.85)'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, 110, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(126, 87, 194, 0.95)'; g.lineWidth = 3.5; g.beginPath(); g.arc(0, 0, 110, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(209, 196, 233, 0.95)'; g.strokeStyle = 'rgba(26, 15, 61, 0.9)'; g.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        g.beginPath(); g.moveTo(c * 106 - s * 4, s * 106 + c * 4); g.lineTo(c * 118, s * 118); g.lineTo(c * 106 + s * 4, s * 106 - c * 4); g.closePath(); g.fill(); g.stroke();
    }
});
function drawNightRing(ctx) {
    const v = vampState(), p = gameState.player;
    if (!bl('nightRing') || !v.night || !p || gameState.betweenWaves) return;
    const base = ctx.getTransform(), R = NIGHT_RING.r;
    ctx.globalAlpha = 0.8;
    ctx.translate(p.pos.x, p.pos.y); ctx.scale(1, 0.62); ctx.rotate(worldTime * NIGHT_RING.spin);
    ctx.drawImage(nightRingSpr(), -R - 10, -R - 10, R * 2 + 20, R * 2 + 20);
    ctx.setTransform(base);
    ctx.globalAlpha = 1;
}
// 月輪：一輪銀白的月牙，外緣一圈淡紫光，轉著飛
const moonDiscSpr = spriteOnce(40 * 2, 40 * 2, g => {
    g.scale(2, 2); g.translate(20, 20);
    g.shadowColor = '#B39DDB'; g.shadowBlur = 6;
    g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.arc(0, 0, 15, 0, Math.PI * 2); g.arc(5, -3, 12, Math.PI * 2, 0, true); g.fill(); g.stroke();
    g.shadowBlur = 0;
    g.strokeStyle = '#B39DDB'; g.lineWidth = 1.2; g.beginPath(); g.arc(0, 0, 12, Math.PI * 0.55, Math.PI * 1.3); g.stroke();
});
// 月鐮：一把巨大的月白鐮刃（深紫的柄從你身上伸出去，鐮刃彎向掃的方向），身後一道淡紫的弧形殘影
function drawSickle(ctx, p, s) {
    const S = MOON_SICKLE, a = s.a0 + (s.t / S.time) * Math.PI * 2, x = p.pos.x, y = p.pos.y - 10, R = S.r;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.45; ctx.strokeStyle = '#B39DDB'; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.ellipse(x, y, R * 0.85, R * 0.85 * 0.7, 0, a - 1.4, a); ctx.stroke();
    ctx.globalAlpha = 1;
    const ex = x + Math.cos(a) * R * 0.85, ey = y + Math.sin(a) * R * 0.85 * 0.7;
    for (const [c, w] of [[SHAPE_OUTLINE, 7], ['#4527A0', 4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke(); }
    ctx.translate(ex, ey); ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#ECEFF1'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(30, -30, 70, -8); ctx.quadraticCurveTo(34, -14, 0, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#B39DDB'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(8, -2); ctx.quadraticCurveTo(32, -20, 60, -8); ctx.stroke();
    ctx.restore();
}
function drawNightExtras(ctx) {
    const v = vampState(), p = gameState.player;
    if (!p) return;
    // 血瞳：兩道從眼睛射出去的淡紫光，在怪身上會合，怪身上一圈燒灼的光
    if (v.gazeOn && v.gazeOn.isAlive) {
        const m = v.gazeOn, ey = p.pos.y - p.imageHeight * 0.36, tx = m.pos.x, ty = m.pos.y - m.imageHeight * 0.2, fl = 0.8 + 0.2 * Math.sin(worldTime * 40);
        ctx.save();
        ctx.lineCap = 'round';
        for (const ox of [-3, 3]) for (const [c, w] of [['rgba(179, 136, 255, 0.35)', 8], ['#B388FF', 3], ['#F3E5F5', 1.2]]) {
            ctx.globalAlpha = fl; ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(p.pos.x + ox, ey); ctx.lineTo(tx, ty); ctx.stroke();
        }
        ctx.drawImage(getGlowSprite('#B388FF'), tx - 18, ty - 18, 36, 36);
        ctx.restore();
    }
    // 夜臨：一面深紫的夜幕從左往右推過畫面，前緣一排淡紫的星點
    for (const f of v.falls) {
        const edge = f.x0 + f.w * Math.min(1, f.t / NIGHTFALL.time), fade = f.t > NIGHTFALL.time ? 1 - (f.t - NIGHTFALL.time) / 0.4 : 1, top = camera.y - 20, h = view.h + 40;
        ctx.save();
        const g = ctx.createLinearGradient(edge - NIGHTFALL.band * 3, 0, edge, 0);
        g.addColorStop(0, 'rgba(26, 15, 61, 0)'); g.addColorStop(0.7, 'rgba(26, 15, 61, 0.45)'); g.addColorStop(1, 'rgba(69, 39, 160, 0.7)');
        ctx.globalAlpha = fade; ctx.fillStyle = g;
        ctx.fillRect(edge - NIGHTFALL.band * 3, top, NIGHTFALL.band * 3, h);
        ctx.strokeStyle = '#D1C4E9'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(edge, top); ctx.lineTo(edge, top + h); ctx.stroke();
        ctx.fillStyle = '#EDE7F6';
        for (let i = 0; i < 12; i++) { const yy = top + (i + 0.5) * h / 12; ctx.beginPath(); ctx.arc(edge - 6 - (i % 3) * 8, yy, 2, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }
    for (const s of v.sickles) drawSickle(ctx, p, s);
    if (v.discs.length) {
        const base = ctx.getTransform();
        for (const d of v.discs) if (inView(d)) drawImageAt(ctx, base, moonDiscSpr(), d.x, d.y, worldTime * MOON_DISC.spin, 1, -20, -20, 40, 40);
        ctx.setTransform(base);
    }
    // 夜梟撲下去：從肩上斜飛到那隻怪身上再飛回來
    if (v.owlDive) {
        const o = v.owlDive, k = o.t / NIGHT_OWL.time, b = k < 0.5 ? k * 2 : 2 - k * 2, sx = p.pos.x - (p.facingDirection < 0 ? -1 : 1) * 14, sy = p.pos.y - p.imageHeight * 0.45;
        const x = sx + (o.x - sx) * b, y = sy + (o.y - 10 - sy) * b - Math.sin(b * Math.PI) * 20;
        ctx.drawImage(owlSpr(), x - 14, y - 14, 28, 28);
        if (k >= 0.4 && k <= 0.7) for (const ox of [-5, 0, 5]) { ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(o.x - 6 + ox, o.y - 18); ctx.lineTo(o.x + 4 + ox, o.y - 2); ctx.stroke(); ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 1.6; ctx.stroke(); }
    }
}
// 夜梟：灰褐色的貓頭鷹（圓臉盤、兩撮耳羽、金黃大眼、翅膀收著），停在你背後那側的肩上
const owlSpr = spriteOnce(28 * 3, 28 * 3, g => {
    g.scale(3, 3); g.translate(14, 15);
    g.fillStyle = '#6D4C41'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 3, 8, 10, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-7, -5); g.lineTo(-9, -12); g.lineTo(-3, -7); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(7, -5); g.lineTo(9, -12); g.lineTo(3, -7); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#D7CCC8'; g.beginPath(); g.ellipse(0, -2, 7, 5.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#A1887F'; g.beginPath(); g.ellipse(0, 7, 5, 5, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#5D4037'; g.lineWidth = 0.6; for (const y of [5, 8, 11]) { g.beginPath(); g.moveTo(-2.5, y); g.lineTo(0, y + 1); g.lineTo(2.5, y); g.stroke(); }
    g.fillStyle = '#FFD54F'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
    for (const x of [-3.2, 3.2]) { g.beginPath(); g.arc(x, -2, 2.4, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = '#1A0F3D'; g.beginPath(); g.arc(x, -2, 1.1, 0, Math.PI * 2); g.fill(); g.fillStyle = '#FFD54F'; }
    g.fillStyle = '#FFB300'; g.beginPath(); g.moveTo(-1, 0.4); g.lineTo(1, 0.4); g.lineTo(0, 2.6); g.closePath(); g.fill();
});
function drawNightOwl(ctx, p) {
    const v = vampState();
    if (!bl('nightOwl') || !v.night || v.owlDive || gameState.betweenWaves) return;
    const f = p.facingDirection < 0 ? -1 : 1, bob = Math.sin(worldTime * 3) * 1.5;
    ctx.drawImage(owlSpr(), p.pos.x - f * 14 - 11, p.pos.y - p.imageHeight * 0.45 - 11 + bob, 22, 22);
}
// ---------- 蝠群補的卡（規則在 BAT_SCATTER 那一段） ----------
function batBite() {
    for (const s of gameState.summons) if (s.isAlive && s instanceof BloodBat && s.life === undefined) return s.attack;
    return 0;
}
function hiveBat() {
    const p = gameState.player;
    if (!p || !p.isAlive) return;
    const u = gameState.units.BloodBat, b = new BloodBat(p.pos.x, p.pos.y - p.imageHeight * 0.3, u.level, p);
    b.refreshStats();
    gameState.summons.push(b);
    if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y - p.imageHeight * 0.3, '#B39DDB', 6, 50, 0.35, 2);
}
function batScatter() {
    const v = vampState(), p = gameState.player, S = BAT_SCATTER;
    if (worldTime - v.scatterAt < S.cd) return;
    const dmg = batBite() * S.mult;
    if (!dmg) return;
    v.scatterAt = worldTime;
    const n = blessVal('batScatter'), a0 = Math.random() * Math.PI * 2, from = { x: p.pos.x, y: p.pos.y - 8 };
    for (let i = 0; i < n; i++) {
        const a = a0 + i / n * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
        monsterGrid.forEachTouching({ x: from.x + ux * S.reach / 2, y: from.y + uy * S.reach / 2 }, S.reach / 2 + S.half, m => {
            if (m.isAlive && touchesBand(from, ux, uy, S.reach, S.half, m)) m.takeDamage(dmg);
        });
        gameState.visualEffects.push(new BatFlightEffect(from, { x: from.x + ux * S.reach, y: from.y + uy * S.reach }, S.time));
    }
}
function updateBatExtras(dt, v, p, fighting) {
    if (!p.isAlive) return;
    // 叼珠：最遠的幾顆先叼
    if (bl('batFetch') && (v.fetchT -= dt) <= 0) {
        v.fetchT = BAT_FETCH.every;
        const minSq = BAT_FETCH.min ** 2, maxSq = BAT_FETCH.reach ** 2;
        const list = gameState.orbs.filter(o => o.isAlive && !o.attracted && !o.inedible && distanceSq(o.pos, p.pos) > minSq && distanceSq(o.pos, p.pos) < maxSq);
        list.sort((a, b) => distanceSq(b.pos, p.pos) - distanceSq(a.pos, p.pos));
        for (const o of list.slice(0, blessVal('batFetch'))) { o.attracted = true; o.batCarry = true; }
    }
    // 蝠旋：跟著那隻怪轉，牠倒了就留在原地轉完
    for (let i = v.whirls.length - 1; i >= 0; i--) {
        const w = v.whirls[i];
        if (w.m.isAlive) { w.x = w.m.pos.x; w.y = w.m.pos.y; }
        w.a += BAT_WHIRL.spin * dt;
        if ((w.t -= dt) <= 0) { v.whirls.splice(i, 1); continue; }
        if ((w.tick -= dt) > 0) continue;
        w.tick = BAT_WHIRL.tick;
        monsterGrid.forEachTouching(w, BAT_WHIRL.r, m => { if (m.isAlive && distanceSq(m.pos, w) <= (BAT_WHIRL.r + m.radius) ** 2) m.takeDamage(w.dmg); });
    }
    // 雁陣：走路才排，站下來就散
    const mv = getMoveVector(), len = Math.hypot(mv.x, mv.y);
    v.plowOn = bl('batPlow') && fighting && len > 0.1 ? Math.min(1, v.plowOn + dt * 4) : Math.max(0, v.plowOn - dt * 4);
    if (len > 0.1) v.plowDir = Math.atan2(mv.y, mv.x);
    if (bl('batPlow') && fighting && len > 0.1 && (v.plowT -= dt) <= 0) {
        v.plowT = BAT_PLOW.tick;
        const P = BAT_PLOW, dmg = batBite() * plowPer(), a = v.plowDir;
        monsterGrid.forEachTouching(p.pos, P.reach, m => {
            if (!m.isAlive) return;
            const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy);
            if (d - m.radius > P.reach) return;
            let da = Math.abs(Math.atan2(dy, dx) - a);
            if (da > Math.PI) da = Math.PI * 2 - da;
            if (da <= P.cone || d < m.radius) m.takeDamage(dmg);
        });
    }
    // 蝠雨：找怪最擠的地方
    if (bl('batRain') && fighting && (v.rainT -= dt) <= 0) {
        const R = BAT_RAIN, dmg = batBite() * R.mult;
        let best = null, bn = 0;
        if (dmg) for (const m of gameState.monsters) {
            if (!m.isAlive || !inView(m.pos)) continue;
            let n = 0;
            monsterGrid.forEachInRadius(m.pos, R.crowd, () => n++);
            if (n > bn) { bn = n; best = m; }
        }
        if (!best) v.rainT = R.retry;
        else {
            v.rainT = R.every;
            const c = { x: best.pos.x, y: best.pos.y };
            for (let i = 0; i < blessVal('batRain'); i++) {
                const at = { x: c.x + randomInRange(-R.spread, R.spread), y: c.y + randomInRange(-R.spread, R.spread) * 0.7 };
                afterDelay(i * R.gap, () => gameState.visualEffects.push(new BatRainEffect(at, dmg)));
            }
        }
    }
}
// 一隻飛著的蝙蝠（拿蝠群的圖縮小、染一層淡紫的光邊，分得出是招式不是蝠群本身），飛行的特效都用這張；同時會有很多隻。
// 蝠群的圖是選配圖（OPTIONAL_ART），晚一點才載好：載好之前不畫，免得把空白的貼圖存起來
const batGhostSpr = spriteOnce(40 * 2, 30 * 2, g => {
    const img = images.blood_bat, k = Math.min(64 / img.naturalWidth, 48 / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    g.shadowColor = '#D1C4E9'; g.shadowBlur = 8;
    g.drawImage(img, 40 - w / 2, 30 - h / 2, w, h);
});
function drawBatGhost(ctx, base, x, y, rot, s = 1) {
    const img = images.blood_bat;
    if (img && img.naturalWidth) drawImageAt(ctx, base, batGhostSpr(), x, y, rot, s, -20, -15, 40, 30);
}
// 驚飛：一隻蝙蝠從你身上衝出去，身後一道淡紫的風痕
class BatFlightEffect extends TimedEffect {
    constructor(from, to, time) { super({ ...to }, time); this.from = { ...from }; this.to = { ...to }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, e = 1 - (1 - k) * (1 - k), x = this.from.x + (this.to.x - this.from.x) * e, y = this.from.y + (this.to.y - this.from.y) * e;
        ctx.save();
        ctx.globalAlpha = 1 - k * 0.6; ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(209, 196, 233, 0.8)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(this.from.x + (x - this.from.x) * 0.35, this.from.y + (y - this.from.y) * 0.35); ctx.lineTo(x, y); ctx.stroke();
        const base = ctx.getTransform();
        drawBatGhost(ctx, base, x, y, 0, 1);
        ctx.setTransform(base);
        ctx.restore();
    }
}
// 蝠雨：一隻蝙蝠從上面斜斜撲下來，落地炸開一圈淡紫的爪痕
class BatRainEffect extends TimedEffect {
    constructor(at, dmg) { super({ ...at }, BAT_RAIN.fall + 0.3); this.dmg = dmg; }
    update(dt) {
        super.update(dt);
        if (this.hit || this.duration - this.life < BAT_RAIN.fall) return;
        this.hit = true;
        const R = BAT_RAIN.r;
        monsterGrid.forEachTouching(this.pos, R, m => { if (m.isAlive && distanceSq(m.pos, this.pos) <= (R + m.radius) ** 2) m.takeDamage(this.dmg); });
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, '#B39DDB', 6, 70, 0.35, 2.5);
    }
    draw(ctx) {
        const t = this.duration - this.life, F = BAT_RAIN.fall, x = this.pos.x, y = this.pos.y;
        ctx.save();
        if (t < F) {
            const k = t / F, base = ctx.getTransform();
            ctx.globalAlpha = 0.35; ctx.fillStyle = '#1A0F3D';
            ctx.beginPath(); ctx.ellipse(x, y, 10 + k * 10, 4 + k * 4, 0, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 1;
            drawBatGhost(ctx, base, x - (1 - k) * 60, y - (1 - k) * 160, 0.6, 1.2);
            ctx.setTransform(base);
        } else {
            const k = (t - F) / 0.3, R = BAT_RAIN.r * (0.5 + 0.5 * k);
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = '#B39DDB'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.lineCap = 'round';
            for (const o of [-8, 0, 8]) { ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + o - 6, y - 12); ctx.lineTo(x + o + 4, y + 6); ctx.stroke(); ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 2; ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 夜翼：飛刃化成的蝙蝠，在怪群裡一隻跳一隻咬
class NightWingEffect extends TimedEffect {
    constructor(m) { super({ x: m.pos.x, y: m.pos.y }, BAT_WING.time); this.m = m; this.from = { x: m.pos.x, y: m.pos.y - 10 }; this.at = { ...this.from }; this.hop = 0; this.bite(); }
    bite() {
        const m = this.m;
        if (m && m.isAlive) { m.takeDamage(batBite() * BAT_WING.mult); if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 6, VAMP_ATTACK_COLOR, 3, 40, 0.3, 2); }
    }
    update(dt) {
        super.update(dt);
        if (this.life <= 0) return;
        if ((this.hop += dt) < BAT_WING.hop) return;
        this.hop = 0;
        this.from = { ...this.at };
        let best = null, bd = Infinity;
        monsterGrid.forEachTouching(this.at, BAT_WING.reach, o => { if (!o.isAlive || o === this.m) return; const d = distanceSq(o.pos, this.at); if (d < bd) { bd = d; best = o; } });
        this.m = best || (this.m && this.m.isAlive ? this.m : null);
        if (!this.m) { this.life = 0; return; }
        this.bite();
    }
    draw(ctx) {
        const k = Math.min(1, this.hop / BAT_WING.hop * 3), m = this.m;
        if (m) { this.at.x = this.from.x + (m.pos.x - this.from.x) * k; this.at.y = this.from.y + (m.pos.y - 10 - this.from.y) * k; }
        const base = ctx.getTransform();
        ctx.globalAlpha = Math.min(1, this.life / 0.3);
        ctx.drawImage(getGlowSprite('#B39DDB'), this.at.x - 18, this.at.y - 18, 36, 36);
        drawBatGhost(ctx, base, this.at.x, this.at.y + Math.sin(worldTime * 30) * 2, 0, 0.9);
        ctx.setTransform(base);
        ctx.globalAlpha = 1;
    }
}
// 蝠吻：被咬過的怪頭上一個淡紫的蝠翼唇印，往下垂的兩顆小牙
const kissMark = spriteOnce(18 * 3, 10 * 3, g => {
    g.scale(3, 3); g.translate(9, 5);
    g.fillStyle = '#9575CD'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(0, -1.5); g.quadraticCurveTo(-4, -5, -8.4, -2); g.lineTo(-6, -1); g.lineTo(-7, 1.4); g.lineTo(-4, 0.6); g.quadraticCurveTo(-2, 3, 0, 1.6);
    g.quadraticCurveTo(2, 3, 4, 0.6); g.lineTo(7, 1.4); g.lineTo(6, -1); g.lineTo(8.4, -2); g.quadraticCurveTo(4, -5, 0, -1.5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FAFAFA'; g.lineWidth = 0.5;
    g.beginPath(); g.moveTo(-1.6, 1.4); g.lineTo(-1, 3.8); g.lineTo(-0.4, 1.6); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0.4, 1.6); g.lineTo(1, 3.8); g.lineTo(1.6, 1.4); g.closePath(); g.fill(); g.stroke();
});
// 蝠巢：主角背後肩上一團深紫的枯枝巢，裡面露出兩對發光的小眼睛
const hiveSpr = spriteOnce(24 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(12, 11);
    g.fillStyle = '#311B92'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1;
    g.beginPath(); g.ellipse(0, 0, 10, 7.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#7E57C2'; g.lineWidth = 0.9;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(-10 + i * 3, -6 + (i % 2) * 2); g.quadraticCurveTo(-4 + i * 2, 2, -9 + i * 3.6, 7); g.stroke(); }
    g.fillStyle = '#1A0F3D'; g.beginPath(); g.ellipse(0, -1, 6, 3.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#D1C4E9';
    for (const [x, y] of [[-3.4, -1.4], [-1.8, -1.4], [1.8, -0.6], [3.4, -0.6]]) { g.beginPath(); g.arc(x, y, 0.7, 0, Math.PI * 2); g.fill(); }
});
function drawBatHive(ctx, p) {
    if (!bl('batHive')) return;
    const f = p.facingDirection < 0 ? 1 : -1;
    ctx.drawImage(hiveSpr(), p.pos.x + f * p.radius * 0.9 - 15, p.pos.y - p.imageHeight * 0.12 - 12, 30, 25);
}
function drawBatExtras(ctx) {
    const v = vampState(), p = gameState.player, base = ctx.getTransform();
    if (bl('batFetch')) for (const o of gameState.orbs) {
        if (!o.batCarry || !o.isAlive || !inView(o.pos)) continue;
        drawBatGhost(ctx, base, o.pos.x, o.pos.y - 12 + Math.sin(worldTime * 24 + o.pos.x) * 2, 0, 0.75);
    }
    for (const w of v.whirls) {
        if (!inView(w)) continue;
        ctx.setTransform(base);
        ctx.globalAlpha = Math.min(1, w.t / 0.3) * 0.5;
        ctx.strokeStyle = '#B39DDB'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(w.x, w.y, BAT_WHIRL.r, BAT_WHIRL.r * 0.6, 0, w.a, w.a + Math.PI * 1.2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(w.x, w.y, BAT_WHIRL.r * 0.7, BAT_WHIRL.r * 0.42, 0, w.a + Math.PI, w.a + Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = Math.min(1, w.t / 0.3);
        for (let i = 0; i < 3; i++) { const a = w.a + i * Math.PI * 2 / 3; drawBatGhost(ctx, base, w.x + Math.cos(a) * BAT_WHIRL.r * 0.85, w.y - 8 + Math.sin(a) * BAT_WHIRL.r * 0.5, Math.cos(a) * 0.3, 0.8); }
    }
    ctx.setTransform(base);
    ctx.globalAlpha = 1;
    if (v.plowOn > 0 && p) {
        const a = v.plowDir || 0, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux, L = BAT_PLOW.lead;
        ctx.globalAlpha = v.plowOn;
        for (const [f, s] of [[1, 0], [0.62, 1], [0.62, -1], [0.24, 2], [0.24, -2]]) {
            const x = p.pos.x + ux * L * (0.6 + f) + nx * s * 18, y = p.pos.y - 10 + uy * L * (0.6 + f) + ny * s * 18;
            drawBatGhost(ctx, base, x, y + Math.sin(worldTime * 26 + s) * 2, 0, 0.85);
        }
        ctx.setTransform(base);
        ctx.globalAlpha = 1;
    }
    if (bl('batKiss')) for (const m of gameState.monsters) {
        if (!(m.kissUntil > worldTime) || !m.isAlive || !inView(m.pos)) continue;
        ctx.globalAlpha = Math.min(1, (m.kissUntil - worldTime) / 0.4);
        ctx.drawImage(kissMark(), m.pos.x - 9, m.pos.y - m.imageHeight * 0.55 - 6, 18, 10);
    }
    ctx.globalAlpha = 1;
}
// ---------- 眷屬補的卡（規則在 KIN_COMMAND 那一段） ----------
function thralls() { return gameState.summons.filter(s => s.isAlive && s instanceof Thrall); }
function nearThralls(at, reach) {
    const list = [];
    summonGrid.forEachInRadius(at, reach, s => { if (s.isAlive && s instanceof Thrall) list.push(s); });
    return list.sort((a, b) => distanceSq(a.pos, at) - distanceSq(b.pos, at));
}
function bondThralls() { return nearThralls(gameState.player.pos, KIN_BOND.reach); }
function updateKinExtras(dt, v, p, fighting) {
    if (!p.isAlive || !fighting) { v.commandOn = null; return; }
    // 號令：站定才下令；被叫到的眷屬咬那隻，咬死了或你一走就放回去自己找
    if (bl('kinCommand') && v.stillT >= KIN_COMMAND.still) {
        if ((v.commandT -= dt) <= 0) {
            v.commandT = KIN_COMMAND.every;
            const m = monsterGrid.nearest(p.pos, KIN_COMMAND.near);
            v.commandOn = m && m.isAlive ? m : null;
            if (v.commandOn) for (const s of nearThralls(p.pos, KIN_COMMAND.reach).slice(0, blessVal('kinCommand'))) if (s.target !== m && !s.leap) { s.target = m; s.isReturning = false; s.isWandering = false; }
        }
    } else v.commandOn = null;
    if (v.commandOn && !v.commandOn.isAlive) v.commandOn = null;
    // 衝撞：你在走、眷屬也在跑的時候，撞到的怪挨一下
    if (bl('kinCharge') && Math.hypot(getMoveVector().x, getMoveVector().y) > 0.1) {
        const C = KIN_CHARGE;
        for (const s of gameState.summons) {
            if (!s.isAlive || !(s instanceof Thrall) || s.leap) continue;
            const ox = s.chargeX ?? s.pos.x, oy = s.chargeY ?? s.pos.y;
            s.chargeX = s.pos.x; s.chargeY = s.pos.y;
            if ((s.chargeCd = (s.chargeCd || 0) - dt) > 0 || Math.hypot(s.pos.x - ox, s.pos.y - oy) < C.minSpeed * dt) continue;
            let hit = null;
            monsterGrid.forEachTouching(s.pos, s.radius + 4, m => { if (!hit && m.isAlive && distanceSq(m.pos, s.pos) <= (m.radius + s.radius + 4) ** 2) hit = m; });
            if (!hit) continue;
            s.chargeCd = C.cd;
            hit.lastThrall = s;
            hit.takeDamage(s.attack * kinChargePer());
            if (hit.isAlive && !(hit instanceof BossMonster)) { const d = Math.sqrt(distanceSq(hit.pos, s.pos)) || 1, k = C.knock / d; hit.knockVel = { x: (hit.pos.x - s.pos.x) * k, y: (hit.pos.y - s.pos.y) * k }; }
            if (inView(hit.pos)) gameState.visualEffects.push(new ChargeImpactEffect(s.pos, hit.pos));
        }
    }
    if (bl('kinArmor') && (v.armorT -= dt) <= 0) {
        v.armorT = KIN_ARMOR.every;
        const n = blessVal('kinArmor');
        for (const s of thralls()) { s.armorLeft = n; if (inView(s.pos)) spawnParticles(s.pos.x, s.pos.y - s.imageHeight * 0.2, '#B388FF', 5, 50, 0.4, 2.5); }
    }
}
function kinOnHeroHurt(lostFrac, src) {
    const p = gameState.player, v = vampState();
    if (bl('kinVenge') && src && src.isAlive && src.pos && gameState.monsters.includes(src)) {
        const list = nearThralls(p.pos, KIN_VENGE.reach).slice(0, blessVal('kinVenge'));
        list.forEach((s, i) => afterDelay(i * KIN_VENGE.gap, () => {
            if (!s.isAlive || !src.isAlive) return;
            src.lastThrall = s;
            src.takeDamage(s.attack * KIN_VENGE.mult);
            if (inView(src.pos)) gameState.visualEffects.push(new VengeLungeEffect(s.pos, src.pos));
        }));
    }
    if (bl('kinBond')) {
        const list = bondThralls();
        if (list.length) {
            // 主角那一下已經先扣掉一半（heroDamageTakenMult），掉的 lostFrac 是剩下那一半：另一半一樣多，平分給身邊的眷屬
            const each = lostFrac * p.maxHealth / list.length;
            for (const s of list) { s.takeDamage(each); if (inView(s.pos)) gameState.visualEffects.push(new BondThreadEffect(p, s)); }
        }
    }
    if (bl('kinSacrifice') && p.currentHealth < p.maxHealth * KIN_SACRIFICE.below && worldTime - v.sacrificeAt >= KIN_SACRIFICE.cd) {
        const s = nearThralls(p.pos, KIN_SACRIFICE.reach).find(t => !t.plagueUntil);
        if (s) {
            v.sacrificeAt = worldTime;
            const heal = p.maxHealth * blessVal('kinSacrifice');
            gameState.visualEffects.push(new SacrificeStreamEffect(s.pos, p, heal));
            s.currentHealth = 0;
            s.die();
        }
    }
}
function kinFangBite(s, t) {
    t.lastThrall = s;
    t.takeDamage(s.attack * kinFangPer());
    if (inView(t.pos)) gameState.visualEffects.push(new FangBiteEffect(t));
}
function kinCurse(m) {
    if (!m || !m.isAlive || !gameState.monsters.includes(m)) return;
    exposeMonster(m, KIN_CURSE.mult, blessVal('kinCurse'));
    m.cursedUntil = worldTime + blessVal('kinCurse');
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - m.imageHeight * 0.4, '#4527A0', 8, 50, 0.5, 2.5);
}
const volleyOwner = { healFromDamage: () => {}, preHit: () => {}, onHit: () => {} };
function kinVolley() {
    const dmg = bladeDamage() * KIN_VOLLEY.mult, rSq = KIN_VOLLEY.range * KIN_VOLLEY.range;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Thrall)) continue;
        const t = monsterGrid.nearest(s.pos, KIN_VOLLEY.range);
        if (!t || distanceSq(t.pos, s.pos) > rSq) continue;
        const pr = getProjectileFromPool();
        pr.init(s.pos.x, s.pos.y - s.imageHeight * 0.2, t, VAMP_BLADE, dmg, volleyOwner, 0, false);
        gameState.projectiles.push(pr);
    }
}
// 衝撞：眷屬撞上怪的那一下，撞擊點炸開一圈淡紫的衝擊弧和幾道速度線
class ChargeImpactEffect extends TimedEffect {
    constructor(from, to) { super({ x: to.x, y: to.y }, 0.3); this.a = Math.atan2(to.y - from.y, to.x - from.x); this.at = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 8 }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, x = this.at.x, y = this.at.y, a = this.a;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 5], ['#E1BEE7', 2.6]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(x, y, 8 + k * 14, a - 1, a + 1); ctx.stroke();
            for (const o of [-6, 0, 6]) { const nx = -Math.sin(a) * o, ny = Math.cos(a) * o; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * (10 + k * 8) + nx, y - Math.sin(a) * (10 + k * 8) + ny); ctx.lineTo(x - Math.cos(a) * (22 + k * 8) + nx, y - Math.sin(a) * (22 + k * 8) + ny); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 號令：被點名的那隻怪頭上一面倒掛的紫色令旗（旗桿、燕尾旗面上一個獠牙印），上下晃
const commandFlag = spriteOnce(18 * 3, 24 * 3, g => {
    g.scale(3, 3); g.translate(9, 12);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-5, -10); g.lineTo(-5, 10); g.stroke();
    g.strokeStyle = '#D1C4E9'; g.lineWidth = 1.1; g.stroke();
    g.fillStyle = '#7E57C2'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-4.4, -9); g.lineTo(7, -9); g.lineTo(4, -4); g.lineTo(7, 1); g.lineTo(-4.4, 1); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FAFAFA'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(-1.6, -7); g.lineTo(-0.4, -2.4); g.lineTo(0.8, -7); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(1.6, -7); g.lineTo(2.8, -2.4); g.lineTo(4, -7); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#B388FF'; g.beginPath(); g.moveTo(-5, 10); g.lineTo(-3, 7); g.lineTo(-7, 7); g.closePath(); g.fill();
});
// 獠牙：兩根長長的白獠牙從上下咬住怪，咬合的地方噴出紫血
class FangBiteEffect extends TimedEffect {
    constructor(m) { super({ x: m.pos.x, y: m.pos.y - m.imageHeight * 0.2 }, 0.3); this.s = Math.max(18, Math.min(30, m.radius * 1.8)); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, close = Math.min(1, k / 0.35), gap = this.s * (1 - close) + 2, x = this.pos.x, y = this.pos.y, s = this.s;
        ctx.save();
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.fillStyle = '#FAFAFA'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        for (const d of [-1, 1]) for (const ox of [-0.45, 0.45]) {
            const bx = x + ox * s, by = y + d * (gap + s * 0.7);
            ctx.beginPath(); ctx.moveTo(bx - s * 0.18, by); ctx.lineTo(bx, by - d * s * 0.7); ctx.lineTo(bx + s * 0.18, by); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
        if (close >= 1 && !this.splat) { this.splat = true; spawnParticles(x, y, VAMP_ATTACK_COLOR, 6, 70, 0.35, 2.5); }
    }
}
// 復仇／血咒：一道淡紫的撲擊虛線從眷屬衝到那隻怪，末端一道爪痕（血咒是深紫、比較細）
class VengeLungeEffect extends TimedEffect {
    constructor(from, to, curse = false) { super({ x: to.x, y: to.y }, 0.3); this.from = { x: from.x, y: from.y - 6 }; this.to = { x: to.x, y: to.y - 6 }; this.curse = curse; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, t = Math.min(1, k / 0.5), x = this.from.x + (this.to.x - this.from.x) * t, y = this.from.y + (this.to.y - this.from.y) * t;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        ctx.strokeStyle = this.curse ? '#4527A0' : '#CE93D8'; ctx.lineWidth = this.curse ? 2 : 3; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(this.from.x, this.from.y); ctx.lineTo(x, y); ctx.stroke();
        ctx.setLineDash([]);
        if (t >= 1) for (const o of [-5, 0, 5]) { ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(this.to.x - 7 + o, this.to.y - 8); ctx.lineTo(this.to.x + 5 + o, this.to.y + 8); ctx.stroke(); ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 1.6; ctx.stroke(); }
        ctx.restore();
    }
}
// 血脈：你挨打的那一下，紫色的血線從你身上牽到分擔的那幾隻眷屬
class BondThreadEffect extends TimedEffect {
    constructor(p, s) { super(s.pos, 0.35); this.p = p; this.s = s; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = this.p.pos, b = this.s.pos;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.9; ctx.lineCap = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 4], ['#9575CD', 2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a.x, a.y - 10); ctx.quadraticCurveTo((a.x + b.x) / 2, Math.min(a.y, b.y) - 24, b.x, b.y - 8); ctx.stroke(); }
        ctx.restore();
    }
}
// 獻身：那隻眷屬整隻化成一道紫血流，弧線飛進你身上，到了才補血
class SacrificeStreamEffect extends TimedEffect {
    constructor(from, p, heal) { super({ x: from.x, y: from.y }, KIN_SACRIFICE.flight); this.from = { x: from.x, y: from.y - 8 }; this.p = p; this.heal = heal; }
    update(dt) {
        super.update(dt);
        if (this.life > 0 || this.done) return;
        this.done = true;
        healHero(this.heal);
        spawnFloatText(this.p.pos.x, this.p.pos.y - 34, '獻身', '#E1BEE7', 14, 1, 'kinSacrifice');
        spawnParticles(this.p.pos.x, this.p.pos.y, '#B388FF', 12, 80, 0.5, 3);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, b = this.p.pos;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < 8; i++) {
            const t = Math.max(0, Math.min(1, k * 1.4 - i * 0.05)), x = this.from.x + (b.x - this.from.x) * t, y = this.from.y + (b.y - 10 - this.from.y) * t - Math.sin(t * Math.PI) * 50;
            ctx.globalAlpha = 1 - i / 9;
            ctx.drawImage(bloodDrop(), x - 4, y - 6, 8, 11);
        }
        ctx.restore();
    }
}
// 血咒：怪頭上浮著一顆深紫的小骷髏，眼窩透出淡紫光（同時會有很多隻，畫成貼圖）
const curseSkull = spriteOnce(14 * 3, 14 * 3, g => {
    g.scale(3, 3); g.translate(7, 7);
    g.fillStyle = '#4527A0'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.arc(0, -1, 5.2, Math.PI * 0.9, Math.PI * 0.1); g.lineTo(3.4, 3.4); g.lineTo(-3.4, 3.4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#E1BEE7'; g.beginPath(); g.arc(-2, -1, 1.4, 0, Math.PI * 2); g.arc(2, -1, 1.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-1.5, 3.4); g.lineTo(-1.5, 5); g.moveTo(0, 3.4); g.lineTo(0, 5); g.moveTo(1.5, 3.4); g.lineTo(1.5, 5); g.stroke();
});
// 血甲：眷屬頭上一面小小的紫盾牌，上面幾道刻痕代表還能擋幾下
const kinShield = spriteOnce(12 * 3, 14 * 3, g => {
    g.scale(3, 3); g.translate(6, 7);
    g.fillStyle = '#7E57C2'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -6); g.lineTo(5, -4); g.quadraticCurveTo(5, 3, 0, 6.4); g.quadraticCurveTo(-5, 3, -5, -4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#B388FF'; g.beginPath(); g.moveTo(0, -4.4); g.lineTo(3.4, -3); g.quadraticCurveTo(3.4, 2, 0, 4.6); g.closePath(); g.fill();
    g.fillStyle = '#EDE7F6'; g.beginPath(); g.ellipse(-2, -2.6, 0.8, 1.4, 0.3, 0, Math.PI * 2); g.fill();
});
function drawKinExtras(ctx) {
    const v = vampState();
    if (v.commandOn && v.commandOn.isAlive) {
        const m = v.commandOn, y = m.pos.y - m.imageHeight * 0.55 - 22 + Math.sin(worldTime * 6) * 2;
        ctx.drawImage(commandFlag(), m.pos.x - 13, y - 17, 27, 36);
    }
    if (bl('kinCurse')) for (const m of gameState.monsters) {
        if (!(m.cursedUntil > worldTime) || !m.isAlive || !inView(m.pos)) continue;
        const bob = Math.sin(worldTime * 4 + m.pos.x) * 2;
        ctx.globalAlpha = Math.min(1, (m.cursedUntil - worldTime) / 0.4);
        ctx.drawImage(curseSkull(), m.pos.x - 11, m.pos.y - m.imageHeight * 0.55 - 22 + bob, 22, 22);
        ctx.globalAlpha = 1;
    }
    if (!bl('kinArmor')) return;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s.armorLeft > 0) || !(s instanceof Thrall) || !inView(s.pos)) continue;
        const y = s.pos.y - s.imageHeight * 0.5 * (s.drawScale || 1) - 10;
        ctx.drawImage(kinShield(), s.pos.x - 6, y - 7, 12, 14);
    }
}
// ---------- 血魔法補的卡（規則在 BLOOD_WARD 那一段） ----------
// 每次血爆（定時的、血湧的）之後：血盾、血矛、血浪
function burstExtras(p, dmg) {
    const v = vampState();
    if (bl('bmWard')) { v.wardUntil = worldTime + BLOOD_WARD.time; v.wardLeft = blessVal('bmWard'); }
    if (bl('bmLance') && ++v.burstN % BLOOD_LANCE.every === 0) bloodLances(p, dmg);
    if (bl('bloodTide')) v.tides.push({ x: p.pos.x, y: p.pos.y, r: burstRadius() * 0.5, dmg: dmg * BLOOD_TIDE.mult, hit: new Set() });
}
function bloodWardBlock() {
    const v = vampState(), p = gameState.player;
    if (v.wardLeft <= 0 || v.wardUntil <= worldTime) return false;
    v.wardLeft--;
    gameState.visualEffects.push(new WardCrackEffect(p.pos));
    Sfx.play('hit');
    return true;
}
function bladeHit(m) {
    popBloodMark(m);
    if (bl('batWing') && m.isAlive) gameState.visualEffects.push(new NightWingEffect(m));
    if (bl('nightTaint') && vampState().night) nightTaint(m, bladeDamage());
    if (!bl('bmNeedle')) return;
    const v = vampState();
    if (++v.bladeN % BLOOD_NEEDLE.every) return;
    const p = gameState.player, n = blessVal('bmNeedle'), list = [];
    monsterGrid.forEachInRadius(p.pos, BLOOD_NEEDLE.reach, t => { if (t.isAlive && !t.stealthed) list.push(t); });
    if (!list.length) return;
    list.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    const dmg = burstDamage() * BLOOD_NEEDLE.mult;
    for (let i = 0; i < n; i++) gameState.visualEffects.push(new BloodNeedleEffect(p, list[i % list.length], dmg, i, n));
}
function bloodLances(p, dmg) {
    const L = BLOOD_LANCE, n = blessVal('bmLance'), list = [];
    monsterGrid.forEachInRadius(p.pos, L.reach, t => { if (t.isAlive && !t.stealthed) list.push(t); });
    if (!list.length) return;
    list.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    const from = { x: p.pos.x, y: p.pos.y - 6 };
    for (let i = 0; i < n; i++) {
        const t = list[i % list.length], spread = i < list.length ? 0 : (i - list.length + 1) * 0.12 * (i % 2 ? 1 : -1);
        const a = Math.atan2(t.pos.y - from.y, t.pos.x - from.x) + spread, ux = Math.cos(a), uy = Math.sin(a), hit = dmg * L.mult;
        monsterGrid.forEachTouching({ x: from.x + ux * L.len / 2, y: from.y + uy * L.len / 2 }, L.len / 2 + L.half, m => {
            if (m.isAlive && touchesBand(from, ux, uy, L.len, L.half, m)) m.takeDamage(hit);
        });
        gameState.visualEffects.push(new BloodLanceEffect(from, ux, uy));
    }
}
function bloodMirror(src) {
    if (!src || !src.isAlive || !src.pos || !gameState.monsters.includes(src)) return;
    const p = gameState.player;
    src.takeDamage(burstDamage() * mirrorPer());
    gameState.visualEffects.push(new MirrorShardEffect(p.pos, src.pos));
}
function updateBloodExtras(dt, v, p, fighting) {
    if (!p.isAlive) return;
    const mv = getMoveVector(), moving = Math.hypot(mv.x, mv.y) > 0.1;
    // 血步：量真的走了多遠（被擋住原地踏步不算）
    const step = Math.min(BLOOD_STEP.maxStep, Math.hypot(p.pos.x - v.lastX, p.pos.y - v.lastY));
    if (bl('bmStride') && fighting && (v.stepWalk += step) >= BLOOD_STEP.walk) {
        v.stepWalk -= BLOOD_STEP.walk;
        const a = Math.atan2(p.pos.y - v.lastY, p.pos.x - v.lastX), side = v.prints.length % 2 ? 1 : -1;
        v.prints.push({ x: p.pos.x - Math.sin(a) * BLOOD_STEP.side * side, y: p.pos.y + 8 + Math.cos(a) * BLOOD_STEP.side * side, a, t: BLOOD_STEP.life });
    }
    v.lastX = p.pos.x; v.lastY = p.pos.y;
    for (let i = v.prints.length - 1; i >= 0; i--) {
        const f = v.prints[i];
        if ((f.t -= dt) <= 0) { v.prints.splice(i, 1); continue; }
        if (!monsterGrid.anyWithin(f, BLOOD_STEP.trig)) continue;
        v.prints.splice(i, 1);
        burstAt(f, BLOOD_STEP.r, burstDamage() * stridePer());
    }
    // 血陣：站定才畫，一走就散
    v.stillT = moving ? 0 : v.stillT + dt;
    if (bl('bmCircle') && fighting) {
        if (moving && v.circle) v.circle = null;
        if (!v.circle && v.stillT >= BLOOD_CIRCLE.still) v.circle = { x: p.pos.x, y: p.pos.y, t: 0, tick: BLOOD_CIRCLE.grow };
        const c = v.circle;
        if (c && (c.t += dt) && (c.tick -= dt) <= 0) {
            c.tick = BLOOD_CIRCLE.tick;
            const dmg = burstDamage() * circlePer();
            monsterGrid.forEachTouching(c, BLOOD_CIRCLE.r, m => {
                if (!m.isAlive || distanceSq(m.pos, c) > (BLOOD_CIRCLE.r + m.radius) ** 2) return;
                m.takeDamage(dmg);
                if (inView(m.pos)) { const fx = getVisualEffectFromPool(SlashEffect); if (fx) { fx.init({ x: m.pos.x - 10, y: m.pos.y - 14 }, { x: m.pos.x + 10, y: m.pos.y + 6 }); gameState.visualEffects.push(fx); } }
            });
            c.flash = 0.25;
        }
        if (c) c.flash = Math.max(0, (c.flash || 0) - dt);
    } else v.circle = null;
    // 血浪：一圈一圈往外推
    for (let i = v.tides.length - 1; i >= 0; i--) {
        const w = v.tides[i], r0 = w.r;
        w.r += BLOOD_TIDE.speed * dt;
        monsterGrid.forEachTouching(w, w.r + BLOOD_TIDE.band, m => {
            if (!m.isAlive || w.hit.has(m)) return;
            const d = Math.sqrt(distanceSq(m.pos, w));
            if (d + m.radius < r0 || d - m.radius > w.r + BLOOD_TIDE.band) return;
            w.hit.add(m);
            m.takeDamage(w.dmg);
            if (m.isAlive && !(m instanceof BossMonster)) { const k = BLOOD_TIDE.knock / (d || 1); m.knockVel = { x: (m.pos.x - w.x) * k, y: (m.pos.y - w.y) * k }; }
        });
        if (w.r >= BLOOD_TIDE.reach) v.tides.splice(i, 1);
    }
    // 血心：跳一下炸一小圈
    v.heartPulse = Math.max(0, v.heartPulse - dt);
    if (bl('bloodHeart') && fighting && (v.heartT -= dt) <= 0) {
        v.heartT = BLOOD_HEART.beat;
        v.heartPulse = 0.25;
        if (monsterGrid.anyWithin(p.pos, burstRadius() * BLOOD_HEART.radius)) burstAt(p.pos, burstRadius() * BLOOD_HEART.radius, burstDamage() * BLOOD_HEART.mult);
    }
}
// 血盾：你身邊一層淡紫的半透明護殼，上面幾顆紫血珠表示還能擋幾下；時間快到時閃
function drawBloodWard(ctx, p) {
    const v = vampState();
    if (!bl('bmWard') || v.wardLeft <= 0 || v.wardUntil <= worldTime) return;
    const left = v.wardUntil - worldTime, R = p.radius + 18, cy = p.pos.y - p.imageHeight * 0.15;
    ctx.save();
    ctx.globalAlpha = left < 0.4 ? 0.5 + 0.5 * Math.sin(worldTime * 40) : 1;
    ctx.fillStyle = 'rgba(124, 77, 255, 0.16)'; ctx.strokeStyle = '#B388FF'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; ctx[i ? 'lineTo' : 'moveTo'](p.pos.x + Math.cos(a) * R, cy + Math.sin(a) * R * 1.15); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(237, 231, 246, 0.6)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p.pos.x, cy, R * 0.82, Math.PI * 1.1, Math.PI * 1.45); ctx.stroke();
    for (let i = 0; i < v.wardLeft; i++) {
        const a = -Math.PI / 2 + (i - (v.wardLeft - 1) / 2) * 0.32;
        ctx.drawImage(bloodDrop(), p.pos.x + Math.cos(a) * R - 4, cy + Math.sin(a) * R * 1.15 - 6, 8, 11);
    }
    ctx.restore();
}
// 一滴紫血（深紫描邊、中間夜紫、左上亮點）
const bloodDrop = spriteOnce(8 * 3, 11 * 3, g => {
    g.scale(3, 3); g.translate(4, 7);
    g.fillStyle = VAMP_ATTACK_COLOR; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(0, -6.4); g.quadraticCurveTo(3.4, -1.5, 3.2, 1); g.arc(0, 1, 3.2, 0, Math.PI); g.quadraticCurveTo(-3.4, -1.5, 0, -6.4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#EDE7F6'; g.beginPath(); g.ellipse(-1.2, 0.5, 0.8, 1.3, 0.4, 0, Math.PI * 2); g.fill();
});
class WardCrackEffect extends TimedEffect {
    constructor(at) { super({ x: at.x, y: at.y }, 0.35); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, p = gameState.player, R = p.radius + 18 + k * 12, cy = p.pos.y - p.imageHeight * 0.15;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; ctx[i ? 'lineTo' : 'moveTo'](p.pos.x + Math.cos(a) * R, cy + Math.sin(a) * R * 1.15); }
        ctx.closePath(); ctx.stroke();
        ctx.restore();
    }
}
// 血矛：一根結晶的血矛（深紫的長桿、淺紫的刃邊、白亮的矛尖）從你身前一口氣刺出去，再淡掉
class BloodLanceEffect extends TimedEffect {
    constructor(from, ux, uy) { super(from, BLOOD_LANCE.time); this.from = { ...from }; this.ux = ux; this.uy = uy; }
    draw(ctx) {
        const L = BLOOD_LANCE, k = 1 - this.life / this.duration, ext = Math.min(1, k / 0.3), len = L.len * ext, nx = -this.uy, ny = this.ux, f = this.from;
        const tip = { x: f.x + this.ux * len, y: f.y + this.uy * len }, back = { x: f.x + this.ux * Math.max(0, len - 140), y: f.y + this.uy * Math.max(0, len - 140) };
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        ctx.lineCap = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 7], [VAMP_ATTACK_DARK, 4.5], ['#B388FF', 1.6]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(back.x, back.y); ctx.lineTo(tip.x - this.ux * 10, tip.y - this.uy * 10); ctx.stroke(); }
        ctx.fillStyle = '#EDE7F6'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(tip.x + this.ux * 6, tip.y + this.uy * 6); ctx.lineTo(tip.x - this.ux * 14 + nx * 6, tip.y - this.uy * 14 + ny * 6); ctx.lineTo(tip.x - this.ux * 10, tip.y - this.uy * 10); ctx.lineTo(tip.x - this.ux * 14 - nx * 6, tip.y - this.uy * 14 - ny * 6); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 血針：一根細長的紫色結晶針（亮邊、白尖），先在你身邊排成一圈指向外，再一根根射出去
const needleSpr = spriteOnce(18 * 3, 6 * 3, g => {
    g.scale(3, 3); g.translate(9, 3);
    g.fillStyle = '#9575CD'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(8.5, 0); g.lineTo(-6, -1.8); g.lineTo(-8, 0); g.lineTo(-6, 1.8); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#EDE7F6'; g.beginPath(); g.moveTo(8.5, 0); g.lineTo(3, -0.9); g.lineTo(3, 0.9); g.closePath(); g.fill();
    g.strokeStyle = '#D1C4E9'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(-5, -0.6); g.lineTo(3, -0.4); g.stroke();
});
class BloodNeedleEffect extends TimedEffect {
    constructor(p, m, dmg, i, n) {
        super(p.pos, BLOOD_NEEDLE.hold + BLOOD_NEEDLE.flight + i * 0.04);
        this.p = p; this.m = m; this.dmg = dmg; this.a = i / n * Math.PI * 2; this.last = { x: m.pos.x, y: m.pos.y }; this.hold = BLOOD_NEEDLE.hold + i * 0.04;
    }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.last.x = this.m.pos.x; this.last.y = this.m.pos.y; }
        if (this.life > 0 || this.done) return;
        this.done = true;
        if (this.m.isAlive) this.m.takeDamage(this.dmg);
        if (inView(this.last)) spawnParticles(this.last.x, this.last.y, '#B388FF', 3, 50, 0.25, 2);
    }
    draw(ctx) {
        const t = this.duration - this.life, R = BLOOD_NEEDLE.ring, cx = this.p.pos.x, cy = this.p.pos.y - 10;
        const hx = cx + Math.cos(this.a) * R, hy = cy + Math.sin(this.a) * R, base = ctx.getTransform();
        if (t < this.hold) {
            ctx.globalAlpha = Math.min(1, t / 0.12);
            drawImageAt(ctx, base, needleSpr(), hx, hy, Math.atan2(this.last.y - hy, this.last.x - hx), 1, -9, -3, 18, 6);
        } else {
            const k = Math.min(1, (t - this.hold) / BLOOD_NEEDLE.flight), x = hx + (this.last.x - hx) * k, y = hy + (this.last.y - hy) * k;
            drawImageAt(ctx, base, needleSpr(), x, y, Math.atan2(this.last.y - hy, this.last.x - hx), 1, -9, -3, 18, 6);
        }
        ctx.setTransform(base);
        ctx.globalAlpha = 1;
    }
}
// 血鏡：從你身上飛出一串紫色的鏡面碎片打向那隻怪，牠身上一圈碎裂的亮紋
class MirrorShardEffect extends TimedEffect {
    constructor(from, to) { super({ x: to.x, y: to.y }, 0.35); this.from = { x: from.x, y: from.y - 10 }; this.to = { x: to.x, y: to.y }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = Math.atan2(this.to.y - this.from.y, this.to.x - this.from.x);
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        for (let i = 0; i < 3; i++) {
            const t = Math.min(1, k * 2.2 - i * 0.12);
            if (t <= 0) continue;
            const x = this.from.x + (this.to.x - this.from.x) * t, y = this.from.y + (this.to.y - this.from.y) * t;
            ctx.save(); ctx.translate(x, y); ctx.rotate(a + i);
            ctx.fillStyle = '#D1C4E9'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-3, -4); ctx.lineTo(-5, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        if (k > 0.4) {
            const g = (k - 0.4) / 0.6;
            ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 2;
            for (let i = 0; i < 5; i++) { const b = i * 1.26; ctx.beginPath(); ctx.moveTo(this.to.x + Math.cos(b) * 4, this.to.y - 8 + Math.sin(b) * 4); ctx.lineTo(this.to.x + Math.cos(b) * (8 + g * 12), this.to.y - 8 + Math.sin(b) * (8 + g * 12)); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 血腳印：一個尖頭靴的紫血腳印（同時有好幾個，畫成貼圖），快乾的時候淡掉
const bootPrint = spriteOnce(20 * 3, 10 * 3, g => {
    g.scale(3, 3); g.translate(10, 5);
    g.fillStyle = 'rgba(81, 45, 168, 0.85)'; g.strokeStyle = 'rgba(26, 18, 40, 0.8)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(9, 0); g.quadraticCurveTo(6, -3.6, -1, -3.2); g.lineTo(-1, 3.2); g.quadraticCurveTo(6, 3.6, 9, 0); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(-6, 0, 3, 2.8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(179, 136, 255, 0.7)'; g.beginPath(); g.ellipse(3, -1, 2.5, 0.9, 0, 0, Math.PI * 2); g.fill();
});
// 血陣：兩圈紫色的環，中間一圈血字符號，外圈六個尖角，慢慢轉（同時只有一個）
const circleSpr = spriteOnce(200, 200, g => {
    g.translate(100, 100);
    g.strokeStyle = 'rgba(179, 136, 255, 0.9)'; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 80, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(124, 77, 255, 0.9)'; g.lineWidth = 2.4;
    g.beginPath();
    for (let i = 0; i <= 6; i++) { const a = i * Math.PI * 2 / 6 * 2 - Math.PI / 2; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 80, Math.sin(a) * 80); }
    g.stroke();
    g.beginPath();
    for (let i = 0; i <= 6; i++) { const a = i * Math.PI * 2 / 6 * 2 + Math.PI / 6 * 1; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 80, Math.sin(a) * 80); }
    g.stroke();
    g.fillStyle = 'rgba(237, 231, 246, 0.9)'; g.font = 'bold 13px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.save(); g.translate(Math.cos(a) * 88, Math.sin(a) * 88); g.rotate(a + Math.PI / 2); g.fillRect(-1, -4, 2, 8); g.fillRect(-4, -1, 8, 2); g.restore(); }
});
function drawBloodGround(ctx) {
    const v = vampState(), base0 = ctx.getTransform();
    // 血漲：地上一圈紫色虛線，標出下一次血爆會炸多大，虛線一直往外流
    if (bl('bmSwell') && v.swell > 0) {
        const p = gameState.player, R = burstRadius();
        ctx.save();
        ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -worldTime * 30;
        ctx.strokeStyle = 'rgba(179, 136, 255, 0.75)';
        ctx.beginPath(); ctx.ellipse(p.pos.x, p.pos.y, R, R * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(124, 77, 255, 0.5)';
        ctx.beginPath(); ctx.ellipse(p.pos.x, p.pos.y, R - 6, (R - 6) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
    for (const f of v.prints) {
        if (!inView(f)) continue;
        ctx.globalAlpha = Math.min(1, f.t / 0.8);
        drawImageAt(ctx, base0, bootPrint(), f.x, f.y, f.a, 1, -14, -7, 28, 14);
    }
    ctx.setTransform(base0);
    ctx.globalAlpha = 1;
    if (v.circle) {
        const c = v.circle, k = Math.min(1, c.t / BLOOD_CIRCLE.grow), R = BLOOD_CIRCLE.r * k, base = ctx.getTransform();
        ctx.globalAlpha = 0.55 + (c.flash || 0) * 1.6;
        ctx.translate(c.x, c.y); ctx.scale(1, 0.62); ctx.rotate(worldTime * BLOOD_CIRCLE.spin);
        ctx.drawImage(circleSpr(), -R, -R, R * 2, R * 2);
        ctx.setTransform(base);
        ctx.globalAlpha = 1;
    }
    for (const w of v.tides) {
        const fade = 1 - w.r / BLOOD_TIDE.reach;
        ctx.save();
        ctx.globalAlpha = 0.85 * fade;
        ctx.strokeStyle = VAMP_ATTACK_DARK; ctx.lineWidth = BLOOD_TIDE.band;
        ctx.beginPath(); ctx.ellipse(w.x, w.y, w.r, w.r * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#B388FF'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.ellipse(w.x, w.y, w.r + BLOOD_TIDE.band * 0.45, (w.r + BLOOD_TIDE.band * 0.45) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#EDE7F6'; ctx.lineWidth = 2; ctx.setLineDash([6, 10]);
        ctx.beginPath(); ctx.ellipse(w.x, w.y, w.r + BLOOD_TIDE.band * 0.5, (w.r + BLOOD_TIDE.band * 0.5) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 血心：頭上一顆深紫的心臟（兩條血管從頂上伸出、左上一點亮光），每跳一下脹大一下
const heartSpr = spriteOnce(22 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(11, 12);
    g.lineJoin = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-2, -6); g.quadraticCurveTo(-3, -10, -5, -10.5); g.moveTo(2, -6); g.quadraticCurveTo(3, -9, 6, -9); g.stroke();
    g.strokeStyle = '#9575CD'; g.lineWidth = 1.4; g.stroke();
    g.fillStyle = '#6A1B9A'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(0, 9); g.bezierCurveTo(-11, 1, -9, -9, -2, -6); g.quadraticCurveTo(0, -4.6, 2, -6); g.bezierCurveTo(9, -9, 11, 1, 0, 9); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#7C4DFF'; g.beginPath(); g.moveTo(0, 7); g.bezierCurveTo(-8, 1, -7, -6, -2, -4.5); g.quadraticCurveTo(0, -3, 1, -4.5); g.bezierCurveTo(-1, -1, -1, 3, 0, 7); g.closePath(); g.fill();
    g.strokeStyle = '#B388FF'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(2, -3); g.quadraticCurveTo(4, 0, 2, 4); g.stroke();
    g.fillStyle = '#EDE7F6'; g.beginPath(); g.ellipse(-4.5, -2.5, 1.4, 2, 0.5, 0, Math.PI * 2); g.fill();
});
function drawBloodHeart(ctx, p) {
    if (!bl('bloodHeart')) return;
    const v = vampState(), s = 22 * (1 + v.heartPulse * 1.2), y = p.pos.y - p.imageHeight * 0.5 - BLOOD_HEART.lift + Math.sin(worldTime * 2) * 2;
    ctx.drawImage(heartSpr(), p.pos.x - s / 2, y - s / 2, s, s);
}
// 血債：主角掉了 lostFrac 的血，背債的怪平分扣（見 BLOOD_DEBT）
function payBloodDebt(lostFrac) {
    if (!bl('bmDebt') || lostFrac <= 0) return;
    const ds = vampState().debtors;
    for (let i = ds.length - 1; i >= 0; i--) if (!ds[i].isAlive || !(ds[i].bloodDebtUntil > worldTime)) ds.splice(i, 1);
    if (!ds.length) return;
    const p = gameState.player, each = lostFrac * 100 * blessVal('bmDebt') / ds.length;
    for (const m of ds.slice()) {
        if (!m.isAlive) continue;
        m.takeDamage(each);
        if (!inView(m.pos) || m.bloodDebtBeam > worldTime) continue;
        m.bloodDebtBeam = worldTime + BLOOD_DEBT.beamGap;
        const y = m.pos.y - m.imageHeight * 0.25, dx = m.pos.x - p.pos.x, dy = y - p.pos.y, len = Math.hypot(dx, dy) || 1;
        addWorldFx({ kind: 'beam', x: p.pos.x, y: p.pos.y, dx: dx / len, dy: dy / len, len, w: BLOOD_DEBT.beamW, life: 0.25, color: BLOOD_DEBT.color });
        spawnParticles(m.pos.x, y, '#B388FF', 4, 70, 0.3, 2.2);
    }
}
// 背血債的怪：腳下地上一圈細細的紫色血鏈（平放的鏈環與側立的短槓輪流），畫在地上、被怪的身體擋住後半圈；快到期時淡掉。
// 畫在怪上面的話，怪海擠在主角身邊時一圈圈疊成一團、把主角蓋住（實測截圖）
function drawBloodDebts(ctx) {
    if (!bl('bmDebt')) return;
    const D = BLOOD_DEBT;
    ctx.save();
    for (const m of vampState().debtors) {
        if (!m.isAlive || !(m.bloodDebtUntil > worldTime) || !inView(m.pos)) continue;
        const rx = m.radius + 3, ry = rx * D.ring, cx = m.pos.x, cy = m.pos.y + m.imageHeight * 0.4;
        ctx.globalAlpha = D.alpha * Math.min(1, (m.bloodDebtUntil - worldTime) / 0.5);
        for (let i = 0; i < D.links; i++) {
            const a = i / D.links * Math.PI * 2 + worldTime * 0.8, x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
            ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx));
            ctx.beginPath();
            if (i % 2) { ctx.moveTo(-2, 0); ctx.lineTo(2, 0); ctx.lineCap = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = D.color; ctx.lineWidth = 1.3; ctx.stroke(); }
            else { ctx.ellipse(0, 0, 2.6, 1.6, 0, 0, Math.PI * 2); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.6; ctx.stroke(); ctx.strokeStyle = D.color; ctx.lineWidth = 1.2; ctx.stroke(); }
            ctx.restore();
        }
    }
    ctx.restore();
}
// 血印炸開：扣掉記下的傷害（算你親手打的，回流照算），濺一圈紫血
function popBloodMark(m) {
    if (!m.isAlive || !(m.bloodMarkUntil > worldTime)) return;
    m.bloodMarkUntil = 0;
    m.takeDamage(m.bloodMarkDmg);
    const leech = blessVal('bmLeech');
    if (leech) healHero(m.bloodMarkDmg * leech);
    if (!inView(m.pos)) return;
    const y = m.pos.y - m.imageHeight * 0.25;
    addWorldFx({ kind: 'ring', x: m.pos.x, y, r0: 4, r1: 24, life: 0.3, color: VAMP_ATTACK_COLOR, width: 4 });
    spawnParticles(m.pos.x, y, '#B388FF', 7, 90, 0.35, 2.5);
}
// 血印的樣子：怪頭上一個深紫的圓印，中間一滴紫血，外圈三段弧慢慢轉；快消失時淡掉
const MARK_DRAW = { r: 6, ring: 9.5, spin: 2, fill: '#311B92', edge: '#B388FF', drop: '#D1C4E9', fade: 0.5 };
function drawBloodMarks(ctx) {
    if (!bl('bmMark')) return;
    const M = MARK_DRAW;
    ctx.save();
    for (const m of gameState.monsters) {
        if (!m.isAlive || !(m.bloodMarkUntil > worldTime) || !inView(m.pos)) continue;
        const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.55 - M.ring;
        ctx.globalAlpha = Math.min(1, (m.bloodMarkUntil - worldTime) / M.fade);
        ctx.lineWidth = 1.5; ctx.strokeStyle = SHAPE_OUTLINE; ctx.fillStyle = M.fill;
        ctx.beginPath(); ctx.arc(x, y, M.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = M.drop;
        ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.quadraticCurveTo(x + 3.2, y + 0.5, x, y + 3.2); ctx.quadraticCurveTo(x - 3.2, y + 0.5, x, y - 4); ctx.fill();
        const a0 = worldTime * M.spin;
        for (const pass of [[SHAPE_OUTLINE, 3.4], [M.edge, 1.6]]) {
            ctx.strokeStyle = pass[0]; ctx.lineWidth = pass[1];
            ctx.beginPath();
            for (let i = 0; i < 3; i++) { const a = a0 + i * Math.PI * 2 / 3; ctx.moveTo(x + Math.cos(a) * M.ring, y + Math.sin(a) * M.ring); ctx.arc(x, y, M.ring, a, a + 1.1); }
            ctx.stroke();
        }
    }
    ctx.restore();
}
// 血沼：每 tick 秒燙一次踩在上面的怪（飛的不算）
function updatePools(dt) {
    const pools = vampState().pools;
    for (let i = pools.length - 1; i >= 0; i--) {
        const o = pools[i];
        o.t -= dt; o.tick -= dt;
        if (o.t <= 0) { pools.splice(i, 1); continue; }
        if (o.tick > 0) continue;
        o.tick = BLOOD_POOL.tick;
        const R = bloodPoolRadius(o), edge = bloodPoolEdge(o);
        monsterGrid.forEachTouching(o, R, m => { if (m.isAlive && !m.flying && touchesBlob(o, R, edge, m)) m.takeDamage(o.dmg); });
    }
}
// 血霧：霧裡的怪一直被拖慢（每 tick 秒補一次、撐 hold 秒，走出霧很快就恢復）
function updateMists(dt) {
    const mists = vampState().mists;
    for (let i = mists.length - 1; i >= 0; i--) {
        const o = mists[i];
        o.t -= dt; o.tick -= dt;
        if (o.t <= 0) { mists.splice(i, 1); continue; }
        if (o.tick > 0) continue;
        o.tick = BAT_MIST.tick;
        monsterGrid.forEachTouching(o, BAT_MIST.radius, m => { if (m.isAlive) m.applySlow(BAT_MIST.slow, BAT_MIST.hold); });
    }
}
// 傳說「不滅眷屬」：倒下的眷屬腳下升起一道夜紫色的光柱，光點往上飄，再站起來
const RISE_LIGHT = '#B388FF', RISE_CORE = '#EDE7F6';
class ThrallRiseEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, 0.6); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, fade = 1 - k;
        const h = 46 * Math.min(1, k * 3), w = 14 * fade + 4;
        ctx.save();
        ctx.globalAlpha = fade * 0.8;
        ctx.drawImage(getGlowSprite(RISE_LIGHT), x - 22, y - 8, 44, 24);
        const g = ctx.createLinearGradient(x, y, x, y - h);
        g.addColorStop(0, RISE_LIGHT); g.addColorStop(1, 'rgba(179, 136, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - w / 2, y - h, w, h);
        ctx.fillStyle = RISE_CORE;
        for (let i = 0; i < 5; i++) {
            const ph = (k * 1.4 + i / 5) % 1;
            ctx.globalAlpha = fade * (1 - ph);
            ctx.beginPath(); ctx.arc(x + (i - 2) * 4, y - ph * 40, 2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }
}
// 血環等速從半徑的 BLOOD_BURST_RING_START 倍擴到整圈
const BLOOD_BURST_TIME = 0.35, BLOOD_BURST_RING_START = 0.4;
class BloodBurstEffect extends TimedEffect {
    constructor(pos, radius) { super(pos, BLOOD_BURST_TIME); this.radius = radius; }
    draw(ctx) {
        const k = 1 - this.life / this.duration;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.strokeStyle = VAMP_ATTACK_COLOR; ctx.lineWidth = 8 * (1 - k) + 2;
        const r = this.radius * (BLOOD_BURST_RING_START + (1 - BLOOD_BURST_RING_START) * k);
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = (1 - k) * 0.25;
        ctx.fillStyle = VAMP_ATTACK_DARK;
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}

// 撲殺起跳：從起跳點到落點一道拋物線的虛線殘影（三個越來越淡的眷屬輪廓位置用小圈代替），淡紫
class PounceTrailEffect extends TimedEffect {
    constructor(s) { const P = s.leap.cfg || KIN_POUNCE; super({ x: s.pos.x, y: s.pos.y }, P.time + 0.15); this.L = { ...s.leap }; this.P = P; this.lift = s.imageHeight * 0.1; }
    draw(ctx) {
        const L = this.L, P = this.P, age = this.duration - this.life, head = Math.min(1, age / P.time), tail = Math.max(0, (age - 0.12) / P.time);
        if (head <= tail) return;
        const at = k => ({ x: L.x0 + (L.x1 - L.x0) * k, y: L.y0 + (L.y1 - L.y0) * k - Math.sin(Math.PI * k) * P.hop - this.lift });
        ctx.save();
        ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 5], [KIN_POUNCE.dust, 2.6]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath();
            for (let i = 0; i <= 8; i++) { const q = at(tail + (head - tail) * i / 8); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
            ctx.stroke();
        }
        ctx.restore();
    }
}
// 撲殺落地：三道淡紫白的爪痕交叉劃過落點，腳下一圈紫色塵土往外散
const POUNCE_LAND_TIME = 0.32;
class PounceLandEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, POUNCE_LAND_TIME); this.rot = Math.random() * Math.PI; }
    draw(ctx) {
        const P = KIN_POUNCE, k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        // 塵土圈
        ctx.strokeStyle = P.dust; ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(x, y + 6, P.radius * (0.4 + 0.6 * k), P.radius * (0.4 + 0.6 * k) * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
        // 三道爪痕：一道一道劃出來
        const len = P.radius * 0.9;
        for (let i = 0; i < 3; i++) {
            const g = Math.min(1, Math.max(0, k * 4 - i * 0.5));
            if (g <= 0) continue;
            const a = this.rot + 0.9, off = (i - 1) * 7, cx = x + Math.cos(a + Math.PI / 2) * off, cy = y - 8 + Math.sin(a + Math.PI / 2) * off * 0.6;
            const sx = cx - Math.cos(a) * len / 2, sy = cy - Math.sin(a) * len / 2 * 0.7, ex = sx + Math.cos(a) * len * g, ey = sy + Math.sin(a) * len * g * 0.7;
            for (const [c, lw] of [[SHAPE_OUTLINE, 5], [P.claw, 2.6]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke(); }
        }
        ctx.restore();
    }
}

// ---------- 血濺 ----------
function bloodSplash(p, dmg) {
    const S = BLOOD_SPLASH, R = burstRadius(), out = [], inner = [];
    monsterGrid.forEachTouching(p.pos, S.reach, m => {
        if (!m.isAlive || m.stealthed) return;
        const d = distanceSq(m.pos, p.pos);
        (d > R * R ? out : inner).push({ m, d });
    });
    out.sort((a, b) => a.d - b.d);
    inner.sort((a, b) => b.d - a.d);
    const list = out.concat(inner);
    if (!list.length) return;
    for (let i = 0; i < splashCount(); i++) {
        const m = list[i % list.length].m, fx = new SplashDropEffect(p.pos, m, i);
        gameState.visualEffects.push(fx);
        afterDelay(S.time, () => burstAt(fx.to, S.r, dmg));
    }
}
// 血珠：一顆深色描邊的夜紫水滴沿拋物線飛向那隻怪（飛的時候跟著牠，頭朝飛的方向），身後兩點小血滴；落地時往四周濺開一圈小血滴
class SplashDropEffect extends TimedEffect {
    constructor(from, m, i) {
        super(from, BLOOD_SPLASH.time + 0.25);
        this.m = m; this.to = { x: m.pos.x, y: m.pos.y }; this.lift = BLOOD_SPLASH.arc * (0.8 + 0.25 * (i % 3)); this.seed = Math.random() * Math.PI * 2;
    }
    at(k) { return { x: this.pos.x + (this.to.x - this.pos.x) * k, y: this.pos.y + (this.to.y - this.pos.y) * k - Math.sin(Math.PI * k) * this.lift }; }
    draw(ctx) {
        const S = BLOOD_SPLASH, age = this.duration - this.life;
        if (this.m.isAlive && age < S.time) { this.to.x = this.m.pos.x; this.to.y = this.m.pos.y; }
        ctx.save();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineJoin = 'round';
        if (age < S.time) {
            const k = age / S.time, q = this.at(k), q2 = this.at(Math.min(1, k + 0.05)), a = Math.atan2(q2.y - q.y, q2.x - q.x);
            for (let j = 1; j <= 2; j++) {
                const t = this.at(Math.max(0, k - j * 0.08));
                ctx.globalAlpha = 0.7 - j * 0.2; ctx.fillStyle = S.light;
                ctx.beginPath(); ctx.arc(t.x, t.y, S.size * (0.6 - j * 0.15), 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;
            ctx.translate(q.x, q.y); ctx.rotate(a);
            const s = S.size;
            ctx.fillStyle = S.fill; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(0, 0, s, -Math.PI / 2, Math.PI / 2); ctx.quadraticCurveTo(-s * 0.8, s * 0.8, -s * 2.2, 0); ctx.quadraticCurveTo(-s * 0.8, -s * 0.8, 0, -s); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = S.light; ctx.beginPath(); ctx.ellipse(s * 0.2, -s * 0.4, s * 0.35, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
        } else {
            // 落地濺開：一圈小血滴往外飛、往下掉，越飛越小
            const k = (age - S.time) / (this.duration - S.time), { x, y } = this.to;
            ctx.globalAlpha = 1 - k; ctx.lineWidth = 1.4;
            for (let j = 0; j < S.drops; j++) {
                const a = this.seed + j / S.drops * Math.PI * 2, r = 8 + 22 * k, s = S.size * 0.55 * (1 - k * 0.6);
                const dx = x + Math.cos(a) * r, dy = y + Math.sin(a) * r * 0.55 - 10 * Math.sin(Math.PI * k) + 6 * k;
                ctx.fillStyle = j % 2 ? S.light : S.fill;
                ctx.beginPath(); ctx.arc(dx, dy, s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}

// ---------- 血鏈 ----------
// 每 tick 秒：重新牽線（每隻牽最近的幾隻，同一對只牽一次），再割一次碰到線的怪。兩次之間線跟著眷屬走
function updateKinChains(dt) {
    const v = vampState(), C = KIN_CHAIN;
    v.chainFlash = Math.max(0, v.chainFlash - dt);
    if ((v.chainT -= dt) > 0) return;
    v.chainT = C.tick;
    const ts = gameState.summons.filter(s => s.isAlive && s instanceof Thrall), n = chainLinks(), seen = new Set();
    v.chains.length = 0;
    for (let i = 0; i < ts.length; i++) {
        const a = ts[i], near = [];
        for (let j = 0; j < ts.length; j++) {
            if (i === j) continue;
            const d = distanceSq(a.pos, ts[j].pos);
            if (d <= C.len * C.len) near.push({ j, d });
        }
        near.sort((x, y) => x.d - y.d);
        for (let k = 0; k < Math.min(n, near.length); k++) {
            const j = near[k].j, key = i < j ? i * 10000 + j : j * 10000 + i;
            if (seen.has(key)) continue;
            seen.add(key);
            v.chains.push({ a, b: ts[j], seed: Math.random() });
        }
    }
    if (gameState.betweenWaves || !v.chains.length) return;
    v.chainFlash = C.flash;
    for (const e of v.chains) {
        const a = e.a, b = e.b, dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, L = Math.hypot(dx, dy);
        if (L < 1) continue;
        const ux = dx / L, uy = dy / L, dmg = (a.attack + b.attack) / 2 * C.share, mid = { x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 };
        monsterGrid.forEachTouching(mid, L / 2 + C.half, m => {
            if (!m.isAlive || !touchesBand(a.pos, ux, uy, L, C.half, m)) return;
            m.lastThrall = a;
            m.takeDamage(dmg);
        });
    }
}
// 血線：深紫描邊的淡紫線，三顆血珠順著線來回流；割的那一下整條變粗變亮
function drawKinChains(ctx) {
    const v = vampState(), C = KIN_CHAIN;
    if (!bl('kinChain') || !v.chains.length) return;
    const f = v.chainFlash / C.flash;
    ctx.save();
    ctx.lineCap = 'round';
    for (const e of v.chains) {
        const a = e.a, b = e.b;
        if (!a.isAlive || !b.isAlive || (!inView(a.pos) && !inView(b.pos))) continue;
        const ay = a.pos.y - a.imageHeight * 0.15, by = b.pos.y - b.imageHeight * 0.15;
        ctx.globalAlpha = 0.55 + 0.4 * f;
        for (const [col, w] of [[C.dark, 3 + 3 * f], [C.color, 1.5 + 1.5 * f], [C.light, 0.6 + 0.8 * f]]) {
            ctx.strokeStyle = col; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(a.pos.x, ay); ctx.lineTo(b.pos.x, by); ctx.stroke();
        }
        // 血珠：小小的淡紫水滴，頭朝流的方向
        ctx.globalAlpha = 1; ctx.fillStyle = C.light;
        const ang = Math.atan2(by - ay, b.pos.x - a.pos.x);
        for (let i = 0; i < C.beads; i++) {
            const t = (worldTime * C.beadSpeed + e.seed + i / C.beads) % 1, x = a.pos.x + (b.pos.x - a.pos.x) * t, y = ay + (by - ay) * t;
            ctx.beginPath(); ctx.ellipse(x, y, 3 + f, 1.7, ang, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.restore();
}

// ---------- 連咬 ----------
// 一跳：從起跳點到那隻怪一道往上拱的弧形飛痕（深色描邊、淡紫），落點那隻怪身上兩個咬痕牙洞、一圈小光
class BatLeapEffect extends TimedEffect {
    constructor(from, m) { super(from, BAT_LEAP.fade); this.to = { x: m.pos.x, y: m.pos.y - m.imageHeight * 0.1 }; }
    draw(ctx) {
        const B = BAT_LEAP, k = 1 - this.life / this.duration, { x, y } = this.pos, tx = this.to.x, ty = this.to.y;
        const cx = (x + tx) / 2 - (ty - y) * B.bend, cy = (y + ty) / 2 + (tx - x) * B.bend - 10;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        for (const [col, w] of [[SHAPE_OUTLINE, 5], [B.glow, 2.6]]) {
            ctx.strokeStyle = col; ctx.lineWidth = w * (1 - k * 0.5);
            ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
        }
        ctx.strokeStyle = B.fang; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(tx, ty, 6 + 10 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = B.fang; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        for (const sx of [-3.5, 3.5]) { ctx.beginPath(); ctx.moveTo(tx + sx - 2, ty - 3); ctx.lineTo(tx + sx + 2, ty - 3); ctx.lineTo(tx + sx, ty + 3); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}

// ---------- 裂爪 ----------
function nightClaws(p, dmg) {
    const C = NIGHT_CLAW, n = clawCount(), got = Math.min(biteCount(), biteTargets.length);
    const base = Math.atan2(biteTargets[0].m.pos.y - p.pos.y, biteTargets[0].m.pos.x - p.pos.x);
    for (let i = 0; i < n; i++) {
        let a;
        if (i < got) { const m = biteTargets[i].m; a = Math.atan2(m.pos.y - p.pos.y, m.pos.x - p.pos.x); }
        else { const j = i - got + 1; a = base + Math.ceil(j / 2) * C.fan * (j % 2 ? 1 : -1); }
        const ux = Math.cos(a), uy = Math.sin(a), c = { x: p.pos.x, y: p.pos.y };
        monsterGrid.forEachTouching({ x: c.x + ux * C.reach / 2, y: c.y + uy * C.reach / 2 }, C.reach / 2 + C.half, m => {
            if (!m.isAlive || !touchesBand(c, ux, uy, C.reach, C.half, m)) return;
            const along = (m.pos.x - c.x) * ux + (m.pos.y - c.y) * uy;
            afterDelay(C.time * Math.max(0, Math.min(1, along / C.reach)), () => {
                if (!m.isAlive) return;
                m.heroBlowAt = worldTime;
                m.takeDamage(dmg);
            });
        });
        if (inView(c) || inView({ x: c.x + ux * C.reach, y: c.y + uy * C.reach })) gameState.visualEffects.push(new NightClawEffect(c, a));
    }
}
// 影爪：三道平行、兩頭尖中間寬的爪痕從你身上往外劃出去（深色描邊、淡紫，中間一條白芯），劃到底停一下再淡掉
class NightClawEffect extends TimedEffect {
    constructor(c, a) { const C = NIGHT_CLAW; super(c, C.time + C.hold + C.fade); this.a = a; }
    draw(ctx) {
        const C = NIGHT_CLAW, age = this.duration - this.life, grow = Math.min(1, age / C.time), fade = Math.max(0, (age - C.time - C.hold) / C.fade);
        const tail = fade * 0.7;
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y); ctx.rotate(this.a);
        ctx.globalAlpha = 1 - fade;
        ctx.lineJoin = 'round';
        for (let i = 0; i < C.lines; i++) {
            const off = (i - (C.lines - 1) / 2) * C.gap, x0 = 14 + C.reach * tail, x1 = 14 + (C.reach - 14) * grow;
            if (x1 <= x0) continue;
            const mx = (x0 + x1) / 2, w = C.w * (i === 1 ? 1 : 0.8);
            ctx.fillStyle = C.edge; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x0, off); ctx.quadraticCurveTo(mx, off - w * 2, x1, off + 1); ctx.quadraticCurveTo(mx, off + w * 0.6, x0, off); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.strokeStyle = C.core; ctx.lineWidth = 1.3;
            ctx.beginPath(); ctx.moveTo(x0 + (x1 - x0) * 0.12, off - w * 0.4); ctx.quadraticCurveTo(mx, off - w * 1.1, x0 + (x1 - x0) * 0.85, off - w * 0.1); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 大招：血月降臨 ----------
function useBloodMoon() {
    const v = vampState(), p = gameState.player, M = VAMPIRE.bloodMoon;
    v.moonT = M.duration;
    gameState.frenzyTimer = Math.max(gameState.frenzyTimer, M.duration);
    spawnFloatText(p.pos.x, p.pos.y - 40, '血月降臨！', '#B39DDB', 18, 1.3, 'bloodmoon');
    spawnParticles(p.pos.x, p.pos.y, VAMP_ATTACK_DARK, 36, 200, 0.7, 3);
    // 兩圈夜紫衝擊波，一群血蝙蝠從身上往四面八方飛散
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 20, r1: 200, life: 0.7, color: VAMP_ATTACK_COLOR, width: 10 });
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 10, r1: 120, life: 0.5, color: '#D1C4E9', width: 5, delay: 0.12 });
    addWorldFx({ kind: 'sprites', image: 'blood_bat', x: p.pos.x, y: p.pos.y, size: 26, life: 0.9, list: Array.from({ length: MOON_BATS }, (_, i) => { const a = i / MOON_BATS * Math.PI * 2 + Math.random() * 0.4, s = 160 + Math.random() * 120; return { vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7 }; }) });
    addShake(7);
    Sfx.play('boss');
    gameState.ultCooldown = M.cooldown * (1 - blessVal('moonCall'));
    if (bl('moonSickle')) v.sickles.push({ t: 0, n: blessVal('moonSickle'), a0: Math.random() * Math.PI * 2, hit: new Set(), lap: 0 });
    gameState.run.novas++;
    stats().novas++;
    return true;
}

// ---------- 轉化 ----------
// 打倒的怪轉成正式眷屬（佔上限）；回傳有沒有轉
function convertOnKill(m) {
    if (m instanceof BossMonster) {
        if (!bl('dracula')) return false;
        // 首領戰收場會還原成進場前的樣子：在平台上收的眷屬會被洗掉，回到怪海後才站起來
        const src = BOSS_SRC + BOSS_ID_OF.get(m.constructor), elite = m.isElite && bl('bloodKin'), name = m.config.name;
        afterDuelWin(() => {
            const at = gameState.player.getSummonPosition();
            spawnThrall(at.x, at.y, src, gameState.units.Thrall.level, elite, true);
            gameState.visualEffects.push(new ThrallRiseEffect(at));
            spawnParticles(at.x, at.y, '#CE93D8', 14, 80, 0.6, 3);
            spawnFloatText(at.x, at.y - 30, `${name}向你下跪`, '#E1BEE7', 16, 1.8, 'dracula');
        });
        return true;
    }
    // 竊賊不會打人，轉成眷屬只是白佔一個名額
    if (m instanceof ThiefMonster || gameState.units.Thrall.count >= thrallCap() || (m.isElite && !bl('bloodKin'))) return false;
    // 雙流派「狼群初擁」：入夜時親手打倒的一定轉化
    if (bl('wolfEmbrace') && vampState().night && m.heroBlowAt === worldTime) {
        raiseThrall(m, gameState.units.Thrall.level);
        if (inView(m.pos)) spawnFloatText(m.pos.x, m.pos.y - 24, '初擁', '#E1BEE7', 12, 0.9, 'wolfEmbrace');
        return true;
    }
    if (Math.random() < convertChance()) { raiseThrall(m, gameState.units.Thrall.level); return true; }
    return false;
}
// 血疫：眷屬打倒、又沒轉成正式眷屬的怪站起來當臨時眷屬（不佔上限、不算在兵數裡）
function plagueRise(m) {
    if (!bl('kinPlague') || !m.lastThrall || m instanceof BossMonster || m instanceof ThiefMonster || (m.isElite && !bl('bloodKin'))) return;
    const t = new Thrall(m.pos.x, m.pos.y, gameState.units.Thrall.level, gameState.player);
    t.plagueUntil = worldTime + kinPlagueTime();
    t.setSource(configKeyOf(m.config), m.isElite && bl('bloodKin'), false);
    t.currentHealth = t.maxHealth;
    gameState.summons.push(t);
    if (inView(m.pos)) { gameState.visualEffects.push(new ThrallRiseEffect(m.pos)); spawnParticles(m.pos.x, m.pos.y, KIN_PLAGUE.mist, 8, 60, 0.5, 3); }
}
function convertTarget() {
    const p = gameState.player;
    if (!p || gameState.units.Thrall.count >= thrallCap()) return null;
    let best = null, bd = VAMPIRE.convertRange * VAMPIRE.convertRange;
    for (const m of gameState.monsters) {
        // 竊賊被轉化就憑空消失、大把經驗跟著沒了
        if (!m.isAlive || m instanceof BossMonster || m instanceof ThiefMonster || m.stealthed || (m.isElite && !bl('bloodKin'))) continue;
        const d = distanceSq(m.pos, p.pos);
        if (d < bd) { bd = d; best = m; }
    }
    return best;
}
function raiseThrall(m, level) {
    const s = spawnThrall(m.pos.x, m.pos.y, configKeyOf(m.config), level, m.isElite && bl('bloodKin'));
    spawnParticles(m.pos.x, m.pos.y, '#CE93D8', 14, 80, 0.6, 3);
    return s;
}
// src：牠生前是哪一種怪（CONFIG 的鍵；首領是 BOSS_SRC 加首領代號：外觀首領的設定不在 CONFIG 第一層，用 configKeyOf 會變成殭屍）
function spawnThrall(x, y, src, level, elite = false, boss = false) {
    const t = new Thrall(x, y, level, gameState.player);
    t.setSource(src, elite, boss);
    t.currentHealth = t.maxHealth;
    gameState.summons.push(t);
    gameState.units.Thrall.count++;
    return t;
}

// 每種怪轉化後的設定（同一種怪共用一份）
const thrallCfgCache = {};
const BOSS_SRC = 'boss:';
// 狼伴：不是怪變的，有自己的圖（黑毛紫紋的血月之狼）
const THRALL_WOLF = { type: 'wolf', name: '狼', baseHealth: 30, baseAttack: 7, radius: 10, attackRange: 22, attackSpeed: 1.3, moveSpeed: 120, imageName: 'blood_wolf', imgScaleMultiplier: 4.1 };
const configKeys = new Map();
function configKeyOf(config) {
    if (!configKeys.size) for (const k in CONFIG) if (CONFIG[k] && typeof CONFIG[k] === 'object') configKeys.set(CONFIG[k], k);
    return configKeys.get(config) || 'basicMeleeMonster';
}
function thrallConfig(srcKey) {
    if (thrallCfgCache[srcKey]) return thrallCfgCache[srcKey];
    const src = srcKey === 'wolf' ? THRALL_WOLF
        : srcKey.startsWith(BOSS_SRC) ? BOSS_CONFIG_BY_ID.get(srcKey.slice(BOSS_SRC.length))()
            : (CONFIG[srcKey] || CONFIG.basicMeleeMonster);
    const srcType = srcKey;
    const look = src === THRALL_WOLF ? { imageName: src.imageName, scale: src.imgScaleMultiplier } : monsterLook(src);
    const arche = THRALL_ARCHE[src.type] || ((src.attackRange || 0) >= 60 ? 'ranged' : 'melee');
    const ranged = arche === 'ranged' || arche === 'mender';
    return (thrallCfgCache[srcType] = {
        ...CONFIG.thrall, srcType, arche, srcName: src.name,
        imageName: look.imageName, imgScaleMultiplier: look.scale, radius: src.radius, color: src.color || '#CE93D8',
        baseHealth: Math.max(THRALL_MIN_HP, src.baseHealth) * THRALL_HP_MULT, baseAttack: Math.max(THRALL_MIN_ATK, src.baseAttack) * THRALL_ATK_MULT,
        attackRange: ranged ? THRALL_RANGED_RANGE : Math.max(20, src.attackRange || 22), attackSpeed: src.attackSpeed || 1,
        moveSpeed: Math.max(50, src.moveSpeed || 60), flying: !!src.flying,
    });
}

// ---------- 眷屬 ----------
class Thrall extends SummonUnit {
    constructor(x, y, level, p) {
        super(x, y, CONFIG.thrall, level, p);
    }
    update(dt, monsters, summons, player) {
        if (!this.isAlive) return;
        // 血疫站起來的：時間到散成一團紫霧（不是戰死：不殉主、不記進倒下名單）
        if (this.plagueUntil) {
            if (worldTime >= this.plagueUntil) {
                this.isAlive = false;
                if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, KIN_PLAGUE.mist, 12, 50, 0.6, 3);
                return;
            }
            if (inView(this.pos) && Math.random() < KIN_PLAGUE.mistChance) spawnParticles(this.pos.x, this.pos.y - this.imageHeight * 0.3, KIN_PLAGUE.mist, 1, 20, 0.6, 2.5);
        }
        if (this.leap) { this.tickFlash(dt); this.leapOn(dt); return; }
        if (bl('kinPounce')) {
            if (this.pounceT === undefined) this.pounceT = Math.random() * kinPounceEvery();
            if ((this.pounceT -= dt) <= 0) this.pounceT = this.startPounce() ? kinPounceEvery() : KIN_POUNCE.retry;
        }
        super.update(dt, monsters, summons, player);
    }
    // 撲殺：跳向最近的怪，落在牠身上
    startPounce() {
        const t = monsterGrid.nearest(this.pos, KIN_POUNCE.reach);
        if (!t || !t.isAlive) return false;
        this.leap = { t: 0, x0: this.pos.x, y0: this.pos.y, x1: t.pos.x, y1: t.pos.y, h: 0 };
        this.facingDirection = t.pos.x < this.pos.x ? -1 : 1;
        if (inView(this.pos)) gameState.visualEffects.push(new PounceTrailEffect(this));
        return true;
    }
    leapOn(dt) {
        const L = this.leap, P = L.cfg || KIN_POUNCE, k = Math.min(1, (L.t += dt) / P.time);
        this.pos.x = L.x0 + (L.x1 - L.x0) * k; this.pos.y = L.y0 + (L.y1 - L.y0) * k;
        L.h = Math.sin(Math.PI * k) * P.hop;
        if (k < 1) return;
        this.leap = null;
        const dmg = this.attack * P.mult;
        monsterGrid.forEachTouching(this.pos, P.radius, m => {
            if (!m.isAlive) return;
            m.lastThrall = this;
            m.takeDamage(dmg);
        });
        if (inView(this.pos)) gameState.visualEffects.push(new PounceLandEffect(this.pos));
    }
    draw(ctx) {
        const L = this.leap;
        if (!L) { super.draw(ctx); return; }
        // 跳在半空：地上留影子，身體往上提
        const y = this.pos.y, s = this.drawScale || 1;
        ctx.save();
        ctx.globalAlpha = 0.35; ctx.fillStyle = '#1A0F3D';
        ctx.beginPath(); ctx.ellipse(this.pos.x, y + this.imageHeight * 0.38 * s, this.radius * (1.1 - L.h / (L.cfg || KIN_POUNCE).hop * 0.4), this.radius * 0.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        this.pos.y = y - L.h;
        super.draw(ctx);
        this.pos.y = y;
    }
    setSource(srcType, elite, boss) {
        this.src = srcType;
        this.config = thrallConfig(srcType);
        this.elite = elite; this.isBoss = boss;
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
        this.maxHealth = Math.round(this.maxHealth * (this.elite ? CONFIG.elite.hpMult : 1));
        this.attack *= (this.elite ? CONFIG.elite.atkMult : 1) * nightMult();
        // 眷屬染成淡紫，一眼分得出是自己人；精英、首領保留原本的大小
        // 狼伴不是怪變的、圖本來就是我方的紫色配色，不染（染了整隻變粉紫，細節被洗掉）
        if (this.config.srcType !== 'wolf') { this.tint = THRALL_TINT; this.tintStrength = THRALL_TINT_STRENGTH; }
        if (this.elite) this.drawScale *= CONFIG.elite.sizeMult;
        // 旗標不叫 giant：SummonUnit 的 giant 是亡靈法師「巨骨」的巨人（會換成巨人的圖）
        if (this.colossus) { this.maxHealth = Math.round(this.maxHealth * COLOSSUS.mult); this.attack *= COLOSSUS.mult; this.drawScale *= COLOSSUS.scale; }
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const a = this.config.arche;
        const dmg = this.attack;
        if (a === 'mender') {
            // 巫醫、祭司：先救人（最殘的眷屬，或血不到七成的你），沒人要救才出手
            const p = gameState.player;
            let ward = null, worst = 1;
            summonGrid.forEachInRadius(this.pos, MENDER_RADIUS, s => { if (s.isAlive && s !== this && s instanceof Thrall) { const r = s.currentHealth / s.maxHealth; if (r < worst) { worst = r; ward = s; } } });
            if (p.currentHealth < p.maxHealth * MENDER_HERO_BELOW && distanceSq(p.pos, this.pos) <= MENDER_RADIUS * MENDER_RADIUS) { healHero(p.maxHealth * MENDER_HEAL * 0.5); spawnParticles(p.pos.x, p.pos.y, '#A5D6A7', 4, 40, 0.4, 2); }
            else if (ward && worst < 0.9) { ward.currentHealth = Math.min(ward.maxHealth, ward.currentHealth + ward.maxHealth * MENDER_HEAL); spawnParticles(ward.pos.x, ward.pos.y, '#A5D6A7', 4, 40, 0.4, 2); }
            else this.shoot(t, dmg);
        } else if (a === 'ranged') {
            this.shoot(t, dmg);
        } else {
            const hitT = t;
            // 先記是誰打的再打：這一下打死的話 onMonsterKill 才認得到（饗宴、嗜血）
            hitT.lastThrall = this;
            hitT.takeDamage(dmg);
            if (bl('kinFang') && ++vampState().fangN % KIN_FANG.every === 0 && hitT.isAlive) kinFangBite(this, hitT);
            if (a === 'burrower') {
                monsterGrid.forEachTouching(hitT.pos, BURROWER_RADIUS, m => { if (m !== hitT && m.isAlive) m.takeDamage(dmg * BURROWER_SPLASH); });
            }
            this.healFromDamage(dmg);
            const fx = getVisualEffectFromPool(SlashEffect);
            if (fx) { fx.init(this.pos, hitT.pos); gameState.visualEffects.push(fx); }
        }
        this.attackCooldown = 1 / this.attackSpeed;
    }
    shoot(t, dmg) {
        const pr = getProjectileFromPool();
        pr.init(this.pos.x, this.pos.y, t, this.config, dmg, this, 0, false);
        gameState.projectiles.push(pr);
    }
    preHit(m) { m.lastThrall = this; }
    // 血甲：披著的時候整下擋掉
    takeDamage(amount, source = null) {
        if (this.armorLeft > 0 && this.isAlive) {
            this.armorLeft--;
            if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y - this.imageHeight * 0.2, '#D1C4E9', 4, 60, 0.25, 2);
            return;
        }
        if (source) this.lastHitBy = source;
        super.takeDamage(amount, source);
    }
    die() {
        if (!this.isAlive) return;
        if (bl('undyingThrall') && !this.revived && !this.plagueUntil && Math.random() < UNDYING_THRALL_CHANCE) {
            this.revived = true;
            this.currentHealth = Math.round(this.maxHealth * UNDYING_THRALL_HP);
            // 站起來的不佔名額：佔著的話，空出來的位子本來就會被新轉化的怪補上，復活等於沒有效果
            gameState.units.Thrall.count--;
            gameState.visualEffects.push(new ThrallRiseEffect(this.pos));
            return;
        }
        this.isAlive = false;
        // 血疫、不滅站起來的不佔名額，也不記進倒下名單（不會被喚回）
        if (!this.plagueUntil && !this.revived) {
            gameState.units.Thrall.count--;
            // 記住倒下的是哪種怪：沒怪可以轉化時從這裡喚回（首領變的不算，那是德古拉一隻一隻收的）
            if (!this.isBoss) { const f = vampState().fallen; f.push(this.src); if (f.length > FALLEN_KEEP) f.shift(); }
        }
        if (bl('kinBurst')) kinBurst(this);
        if (bl('kinCurse')) kinCurse(this.lastHitBy);
        // 腐屍：死了會爆
        if (this.config.arche === 'bomber') {
            const dmg = this.attack * BOMBER_MULT;
            monsterGrid.forEachTouching(this.pos, BOMBER_RADIUS, m => { if (m.isAlive) m.takeDamage(dmg); });
            spawnParticles(this.pos.x, this.pos.y, '#9CCC65', 22, 130, 0.6, 3);
            addShake(3);
        }
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#CE93D8', 10, 70, 0.45);
        updateUI();
    }
    drawHealthBar(ctx) {
        // 腳下一圈紫：自己人（不用紅，紅色是敵人與危險）。血疫站起來的：粗一點的淡紫圈，剩多少時間就剩多少圈
        const fy = this.pos.y + this.imageHeight * 0.38 * (this.drawScale || 1);
        if (this.plagueUntil) {
            const left = Math.max(0, (this.plagueUntil - worldTime) / kinPlagueTime());
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.ellipse(this.pos.x, fy, this.radius * 1.2, this.radius * 0.45, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
            ctx.strokeStyle = KIN_PLAGUE.color; ctx.lineWidth = 2.2; ctx.stroke();
        } else if (this.revived) {
            // 不滅站起來的（多出來、不佔名額）：腳下一圈淡紫虛線，跟佔名額的眷屬分得開
            ctx.save();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.ellipse(this.pos.x, fy, this.radius * 1.2, this.radius * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = UNDYING_RING; ctx.lineWidth = 2.2; ctx.stroke();
            ctx.restore();
        } else if (this.colossus) {
            // 巨像：腳下一圈粗的血環（深紫描邊＋淡紫），比一般眷屬那一圈大
            const rx = this.radius * 1.1 * COLOSSUS.scale;
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.ellipse(this.pos.x, fy, rx, rx * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = '#B388FF'; ctx.lineWidth = 2.6; ctx.stroke();
        } else {
            ctx.strokeStyle = 'rgba(124, 77, 255, 0.75)'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.ellipse(this.pos.x, fy, this.radius * 1.1, this.radius * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
        }
        super.drawHealthBar(ctx);
    }
}

// ---------- 蝙蝠 ----------
class BloodBat extends SummonUnit {
    constructor(x, y, level, p) { super(x, y, CONFIG.bloodBat, level, p); this.bites = 0; this.diveBites = 0; this.leapBites = 0; }
    update(dt, monsters, summons, player) {
        if (!this.isAlive) return;
        // 分裂出來的小蝙蝠：時間到就散掉
        if (this.life !== undefined && (this.life -= dt) <= 0) { this.die(); return; }
        // 蝠潮：天亮了，多出來的往天上飛走（名額在天亮那一刻就還了）
        if (this.leaving) {
            this.pos.y -= BAT_TIDE.rise * dt;
            if ((this.leaving -= dt) <= 0) this.isAlive = false;
            return;
        }
        if (this.carry) { this.tickFlash(dt); this.carryOn(dt); return; }
        if (this.dive) { this.tickFlash(dt); this.diveOn(dt); return; }
        if (this.leapChain) { this.tickFlash(dt); this.leapOn(dt); return; }
        if (this.latch) { this.tickFlash(dt); this.latchOn(dt); return; }
        if (vampState().stormT > 0 && this.stormSlot !== undefined) { this.tickFlash(dt); stormBat(this, dt); return; }
        super.update(dt, monsters, summons, player);
    }
    // 叼走：抓住咬的那隻往外飛（方向是主角 → 那隻怪），怪吊在蝙蝠腳下
    startCarry(m) {
        const p = gameState.player, C = BAT_CARRY;
        let d = normalizeVector({ x: m.pos.x - p.pos.x, y: m.pos.y - p.pos.y });
        if (!d.x && !d.y) d = { x: 1, y: 0 };
        this.carry = { m, t: C.time, vx: d.x * C.dist / C.time, vy: d.y * C.dist / C.time };
        this.pos.x = m.pos.x; this.pos.y = m.pos.y - C.lift;
        this.facingDirection = d.x < 0 ? -1 : 1;
        m.stun(C.time + 0.1);
    }
    carryOn(dt) {
        const c = this.carry, m = c.m;
        c.t -= dt;
        if (!m.isAlive || c.t <= 0) {
            this.carry = null;
            if (m.isAlive && inView(m.pos)) spawnParticles(m.pos.x, m.pos.y + m.radius * 0.5, BAT_CARRY.dust, 6, 50, 0.35, 2.5);
            return;
        }
        this.pos.x += c.vx * dt; this.pos.y += c.vy * dt;
        m.pos.x = this.pos.x; m.pos.y = this.pos.y + BAT_CARRY.lift;
    }
    computeStats() {
        super.computeStats();
        this.attack *= nightMult();
        if (this.life !== undefined) this.drawScale = BAT_SPLIT.scale;
    }
    // 倒掛：吊在那隻怪頭上，每 gap 秒咬一口；牠倒了、時間到、或這一口剛好開始俯衝／叼走／連咬就放開
    latchOn(dt) {
        const L = this.latch, m = L.m;
        if (!m.isAlive || (L.t -= dt) <= 0) { this.latch = null; return; }
        this.pos.x = m.pos.x; this.pos.y = m.pos.y - m.imageHeight * 0.45;
        if ((L.gap -= dt) > 0) return;
        L.gap = BAT_LATCH.gap;
        this.target = m;
        this.attackTarget();
        if (this.dive || this.carry || this.leapChain) this.latch = null;
    }
    // 俯衝：方向是蝙蝠 → 咬的那隻怪（疊在一起就用主角 → 那隻怪）
    startDive(t) {
        const p = gameState.player;
        let d = normalizeVector({ x: t.pos.x - this.pos.x, y: t.pos.y - this.pos.y });
        if (!d.x && !d.y) d = normalizeVector({ x: t.pos.x - p.pos.x, y: t.pos.y - p.pos.y });
        if (!d.x && !d.y) d = { x: this.facingDirection, y: 0 };
        this.diveBites = 0;
        this.dive = { t: BAT_DIVE.time, dx: d.x, dy: d.y, x0: this.pos.x, y0: this.pos.y, hit: new Set() };
        this.facingDirection = d.x < 0 ? -1 : 1;
        if (inView(this.pos)) gameState.visualEffects.push(new BatDiveEffect(this));
    }
    diveOn(dt) {
        const c = this.dive, D = BAT_DIVE, step = Math.min(dt, c.t) * D.dist / D.time;
        this.pos.x += c.dx * step; this.pos.y += c.dy * step;
        monsterGrid.forEachTouching(this.pos, D.hitR, m => {
            if (!m.isAlive || c.hit.has(m)) return;
            c.hit.add(m);
            m.takeDamage(this.attack);
        });
        if ((c.t -= dt) <= 0) this.dive = null;
    }
    // 連咬：從咬的那隻開始一隻跳一隻（規則見 BAT_LEAP）
    startLeap(t) {
        this.leapBites = 0;
        this.leapChain = { m: t, next: null, hit: new Set([t]), left: leapCount(), t: 0, x0: 0, y0: 0 };
        this.leapNext();
    }
    leapNext() {
        const c = this.leapChain, from = c.m;
        let best = null, bd = Infinity, again = null, ad = Infinity;
        if (c.left > 0) monsterGrid.forEachTouching(from.pos, BAT_LEAP.hop, o => {
            if (!o.isAlive || o === from) return;
            const d = distanceSq(o.pos, from.pos);
            if (!c.hit.has(o)) { if (d < bd) { bd = d; best = o; } } else if (d < ad) { ad = d; again = o; }
        });
        best = best || again || (c.left > 0 && from.isAlive ? from : null);
        if (!best) { this.leapChain = null; return; }
        c.next = best; c.t = 0; c.x0 = this.pos.x; c.y0 = this.pos.y;
        this.facingDirection = best.pos.x < this.pos.x ? -1 : 1;
    }
    leapOn(dt) {
        const c = this.leapChain, m = c.next, k = Math.min(1, (c.t += dt) / BAT_LEAP.time);
        this.pos.x = c.x0 + (m.pos.x - c.x0) * k; this.pos.y = c.y0 + (m.pos.y - c.y0) * k;
        if (k < 1) return;
        // 跳到半路那隻被別人打倒了：從牠倒下的地方跳下一隻，不算一跳
        if (m.isAlive) { m.takeDamage(this.attack); c.left--; }
        c.hit.add(m);
        if (inView(m.pos)) gameState.visualEffects.push(new BatLeapEffect({ x: c.x0, y: c.y0 }, m));
        c.m = m;
        this.leapNext();
    }
    // 俯衝中頭朝衝的方向斜過去（同時最多十來隻，轉一次畫布不貴）
    draw(ctx) {
        const c = this.dive;
        if (this.latch && this.image) {
            // 倒掛：頭朝下吊在怪頭上
            const s = this.drawScale || 1, w = this.imageWidth * s, h = this.imageHeight * s;
            ctx.save(); ctx.translate(this.pos.x, this.pos.y); ctx.scale(1, -1);
            ctx.drawImage(this.getCachedSprite(this.facingDirection < 0), -w / 2, -h / 2, w, h);
            ctx.restore();
            return;
        }
        if (!c || !this.image) { super.draw(ctx); return; }
        const s = this.drawScale || 1, w = this.imageWidth * s, h = this.imageHeight * s, flipped = this.facingDirection < 0;
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y);
        ctx.rotate(flipped ? Math.atan2(-c.dy, -c.dx) : Math.atan2(c.dy, c.dx));
        ctx.drawImage(this.getCachedSprite(flipped), -w / 2, -h / 2, w, h);
        ctx.restore();
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        t.takeDamage(this.attack);
        if (bl('drainDry') && t.isAlive && t.currentHealth <= t.maxHealth * DRAIN_DRY.below) drainDry(t);
        if (bl('batDrain')) healHero(this.attack * blessVal('batDrain'));
        if (bl('batDrain') && Math.random() < BAT_THREAD_CHANCE && inView(this.pos)) bloodThread(this);
        this.attackCooldown = 1 / this.attackSpeed;
        if (Math.random() < 0.25) spawnParticles(t.pos.x, t.pos.y, VAMP_ATTACK_COLOR, 2, 40, 0.3, 2);
        this.bites++;
        if (bl('batBleed')) addBleed(t, this.attack * BAT_BLEED.share);
        if (bl('batKiss')) t.kissUntil = worldTime + BAT_KISS.time;
        if (bl('batWhirl') && ++vampState().whirlN % BAT_WHIRL.every === 0) vampState().whirls.push({ m: t, x: t.pos.x, y: t.pos.y, t: blessVal('batWhirl'), tick: 0, dmg: this.attack * BAT_WHIRL.mult, a: Math.random() * 6 });
        if (bl('batLatch') && !this.latch && (this.latchBites = (this.latchBites || 0) + 1) >= BAT_LATCH.every && t.isAlive && !this.carry && !this.dive && !this.leapChain) {
            this.latchBites = 0;
            this.latch = { m: t, t: blessVal('batLatch'), gap: BAT_LATCH.gap };
        }
        if (bl('batSonic') && this.bites % batSonicEvery() === 0) batSonic(this);
        if (bl('batCarry') && this.bites % batCarryEvery() === 0 && t.isAlive && !(t instanceof BossMonster) && !t.isElite) this.startCarry(t);
        // 叼著怪的那一口不衝：口數留著，下一口再衝
        if (bl('batDive') && ++this.diveBites >= batDiveEvery() && !this.carry) this.startDive(t);
        // 這一口剛好要衝：口數留著，下一口再連咬
        if (bl('batLeap') && ++this.leapBites >= BAT_LEAP.every && !this.carry && !this.dive) this.startLeap(t);
        // 分裂：小蝙蝠自己不再分（不然一隻變一群、一群變滿畫面）
        if (bl('batSplit') && this.life === undefined && this.bites % BAT_SPLIT.every === 0) splitBat(this);
    }
    die() {
        if (!this.isAlive) return;
        this.isAlive = false;
        if (this.life !== undefined || this.leaving) { spawnParticles(this.pos.x, this.pos.y, VAMP_ATTACK_COLOR, 5, 40, 0.3); return; }
        // 蝠巢：名額不還，過一下從主角背上飛一隻新的出來
        if (bl('batHive')) afterDelay(BAT_HIVE.delay, hiveBat);
        else gameState.units.BloodBat.count--;
        if (bl('batMist')) { const life = batMistTime(); vampState().mists.push({ x: this.pos.x, y: this.pos.y, t: life, life, tick: 0, seed: Math.random() * 10 }); }
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, VAMP_ATTACK_DARK, 8, 60, 0.4);
        updateUI();
    }
}
// 分裂：從咬人的那隻身上分出一隻小蝙蝠，不算進蝙蝠的數量（卡上的上限管不到牠）
function splitBat(b) {
    const s = new BloodBat(b.pos.x + randomInRange(-6, 6), b.pos.y + randomInRange(-6, 6), b.level, gameState.player);
    s.life = BAT_SPLIT.life;
    s.refreshStats();
    gameState.summons.push(s);
    if (inView(b.pos)) spawnParticles(b.pos.x, b.pos.y, '#D1C4E9', 6, 50, 0.35, 2);
}
// 超音波：蝙蝠尖叫一聲，身邊每一隻怪被音波震傷
function batSonic(b) {
    const R = BAT_SONIC.radius, dmg = b.attack * BAT_SONIC.mult, see = inView(b.pos);
    monsterGrid.forEachTouching(b.pos, R, m => {
        if (!m.isAlive) return;
        m.takeDamage(dmg);
        if (see) spawnParticles(m.pos.x, m.pos.y, BAT_SONIC.spark, 2, 50, 0.25, 2);
    });
    if (inView(b.pos)) gameState.visualEffects.push(new SonicEffect(b.pos));
}
// 血線：咬下去的血順著一道細細的紫線流回主角
function bloodThread(b) {
    const p = gameState.player, dx = p.pos.x - b.pos.x, dy = p.pos.y - b.pos.y, len = Math.hypot(dx, dy) || 1;
    addWorldFx({ kind: 'beam', x: b.pos.x, y: b.pos.y, dx: dx / len, dy: dy / len, len, w: 1.6, life: 0.3, color: '#B39DDB' });
}
// 眷屬打倒了怪：饗宴（你回血）、嗜血（牠自己回血）
function kinKill(m) {
    const t = m.lastThrall;
    if (!t) return;
    if (bl('kinFeast')) healHero(gameState.player.maxHealth * blessVal('kinFeast'));
    if (bl('kinThirst') && t.isAlive) {
        t.currentHealth = Math.min(t.maxHealth, t.currentHealth + t.maxHealth * blessVal('kinThirst'));
        if (inView(t.pos)) spawnParticles(t.pos.x, t.pos.y - 6, THIRST_COLOR, 5, 40, 0.4, 2);
    }
}
// 殉主：眷屬倒下時炸開
function kinBurst(s) {
    const dmg = s.attack * blessVal('kinBurst');
    // 血刺在 KIN_BURST_FX.time × open 秒內從 from 倍噴到半徑（KinBurstEffect 同一條），碰到身體才挨
    const c = { x: s.pos.x, y: s.pos.y }, R = KIN_BURST.radius, F = KIN_BURST_FX;
    monsterGrid.forEachTouching(c, R, m => { if (m.isAlive) afterDelay(ringReach(c, m, R, F.time * F.open, 1, F.from), () => { if (m.isAlive) m.takeDamage(dmg); }); });
    if (inView(c)) gameState.visualEffects.push(new KinBurstEffect(c));
}

// ---------- 畫面：太陽／月亮貼在血條旁、天色 ----------
function drawVampHud(ctx, p) {
    const v = vampState();
    const icon = getIconImage(v.night ? (v.moonT > 0 ? 'bloodmoon' : 'moon') : 'sun');
    if (icon) ctx.drawImage(icon, p.pos.x + 22, p.pos.y + p.imageHeight * 0.5 - 4, 14, 14);
    // 月晷：白天被催快時，太陽外圈三道淡紫的指針影子跟著轉，催得越快轉得越快
    const dial = dialSpeed(v, p);
    if (dial > 1 && !v.night && !gameState.betweenWaves) {
        const cx = p.pos.x + 29, cy = p.pos.y + p.imageHeight * 0.5 + 3;
        v.dialA = (v.dialA || 0) + dial * 0.05;
        ctx.save(); ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const a = v.dialA - i * 0.5;
            ctx.globalAlpha = 1 - i * 0.3;
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.4;
            ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8); ctx.lineTo(cx + Math.cos(a) * 13, cy + Math.sin(a) * 13); ctx.stroke();
            ctx.strokeStyle = '#B39DDB'; ctx.lineWidth = 1.8; ctx.stroke();
        }
        ctx.restore();
    }
    // 長夜：月亮外圈一道銀紫弧，剩多少夜晚就剩多長；打倒怪時看得到它變長
    if (bl('longNight') && v.night && v.cycle >= VAMPIRE.dayTime && !gameState.betweenWaves) {
        const left = (VAMPIRE.dayTime + nightTime() - v.cycle) / nightTime(), cx = p.pos.x + 29, cy = p.pos.y + p.imageHeight * 0.5 + 3;
        ctx.save(); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, LONG_NIGHT.ring, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.4; ctx.stroke();
        ctx.strokeStyle = LONG_NIGHT.color; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.restore();
    }
}
// ---------- 地上：血沼、血霧 ----------
// 血沼：一灘深紫的血，邊緣不規則地起伏，表面一圈圈漣漪往外擴、幾顆氣泡冒上來破掉；快乾的時候縮小變淡
// （吸血鬼的血一律畫夜紫：紅色是警示色，見專案 CLAUDE.md）
// 血沼現在多大：冒出來 BLOOD_POOL_GROW 秒從 0 漲到 r，快乾時縮到 BLOOD_POOL_DRY 倍；邊緣起伏 BLOOD_POOL_WAVES（畫的輪廓和燙得到的範圍都讀這兩個）
const BLOOD_POOL_GROW = 0.2, BLOOD_POOL_DRY = 0.85, BLOOD_POOL_FADE = 0.5, BLOOD_POOL_WAVES = [[5, 0.14], [2, 0.1]], BLOOD_POOL_INNER = 0.88;
function bloodPoolRadius(o) { return o.r * Math.min(1, (o.life - o.t) / BLOOD_POOL_GROW) * (BLOOD_POOL_DRY + (1 - BLOOD_POOL_DRY) * Math.min(1, o.t / BLOOD_POOL_FADE)); }
function bloodPoolEdge(o) { return wavyEdge(o.seed, BLOOD_POOL_WAVES); }
const POOL_DARK = '#311B92', POOL_BODY = 'rgba(69, 39, 160, 0.55)', POOL_BODY_LIGHT = 'rgba(149, 117, 205, 0.5)', POOL_SHEEN = 'rgba(209, 196, 233, 0.55)';
// 血霧：幾團淡紫的霧，各自慢慢飄、慢慢轉，中間一隻半透明的蝙蝠剪影（看得出是蝙蝠化成的）
const MIST_PUFFS = 6, MIST_COLOR = 'rgba(179, 157, 219, 0.42)', MIST_EDGE = 'rgba(209, 196, 233, 0.3)';
function drawVampGround(ctx) {
    const v = vampState();
    for (const o of v.pools) if (inView(o)) drawBloodPool(ctx, o);
    drawBloodDebts(ctx);
    for (const o of v.mists) if (inView(o)) drawBloodMist(ctx, o);
    for (const s of v.shades) s.draw(ctx);
}
function drawBloodPool(ctx, o) {
    const age = o.life - o.t, fade = Math.min(1, o.t / BLOOD_POOL_FADE), r = bloodPoolRadius(o), edge = bloodPoolEdge(o);
    if (r <= 0) return;
    ctx.save();
    ctx.globalAlpha = fade;
    // 外圈深色的邊就是燙得到的範圍
    traceBlob(ctx, o, r, edge); ctx.fillStyle = POOL_DARK; ctx.globalAlpha = fade * 0.75; ctx.fill();
    const g = ctx.createRadialGradient(o.x - r * 0.2, o.y - r * 0.2, r * 0.05, o.x, o.y, r);
    g.addColorStop(0, POOL_BODY_LIGHT); g.addColorStop(1, POOL_BODY);
    traceBlob(ctx, o, r, edge, BLOOD_POOL_INNER); ctx.fillStyle = g; ctx.globalAlpha = fade; ctx.fill();
    // 漣漪
    ctx.strokeStyle = POOL_SHEEN; ctx.lineWidth = 1.5;
    for (let i = 0; i < 2; i++) {
        const k = ((age * 1.2 + i * 0.5) % 1);
        ctx.globalAlpha = fade * (1 - k) * 0.8;
        ctx.beginPath(); ctx.arc(o.x, o.y, r * 0.75 * k, 0, Math.PI * 2); ctx.stroke();
    }
    // 氣泡：冒上來、變大、破掉
    ctx.fillStyle = POOL_SHEEN;
    for (let i = 0; i < 3; i++) {
        const ph = (age * 1.6 + i / 3 + o.seed) % 1, a = o.seed * 7 + i * 2.1;
        ctx.globalAlpha = fade * (1 - ph);
        ctx.beginPath(); ctx.arc(o.x + Math.cos(a) * r * 0.5, o.y + Math.sin(a) * r * 0.5, 1.5 + ph * 2.5, 0, Math.PI * 2); ctx.fill();
    }
    // 亮面：左上一道反光
    ctx.globalAlpha = fade * 0.7;
    ctx.strokeStyle = POOL_SHEEN; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(o.x, o.y, r * 0.6, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
    ctx.restore();
}
function drawBloodMist(ctx, o) {
    const age = o.life - o.t, a = Math.min(1, age / 0.25, o.t / 0.5), R = BAT_MIST.radius;
    ctx.save();
    for (let i = 0; i < MIST_PUFFS; i++) {
        // 每團霧離中心 d、半徑 pr，d＋pr 最多到 R：霧的外緣就是拖慢的範圍 BAT_MIST.radius
        const ang = o.seed + i / MIST_PUFFS * Math.PI * 2 + age * 0.4, d = R * (0.35 + 0.15 * Math.sin(age * 1.5 + i));
        const x = o.x + Math.cos(ang) * d, y = o.y + Math.sin(ang) * d, pr = R * (0.42 + 0.08 * Math.sin(age * 2 + i * 1.7));
        ctx.globalAlpha = a;
        ctx.fillStyle = i % 2 ? MIST_COLOR : MIST_EDGE;
        ctx.beginPath(); ctx.arc(x, y, pr, 0, Math.PI * 2); ctx.fill();
    }
    // 蝙蝠剪影：剛化成霧時最清楚，慢慢散掉
    const img = images.blood_bat;
    if (img) {
        const s = 22 * (1 + age * 0.3);
        ctx.globalAlpha = a * Math.max(0, 0.55 - age * 0.25);
        ctx.drawImage(img, o.x - s / 2, o.y - s / 2 - age * 6, s, s * img.naturalHeight / img.naturalWidth);
    }
    ctx.restore();
}
// 嚎了一聲：主角頭上浮出狼嚎的圖示（張嘴的狼頭、聲波連到兩隻怪），往上浮、淡掉
class HowlEffect extends TimedEffect {
    constructor(p) { super({ x: p.pos.x, y: p.pos.y - p.imageHeight * NIGHT_HOWL.head }, NIGHT_HOWL.cueTime); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, s = NIGHT_HOWL.face, icon = getIconImage('nightHowl');
        if (!icon) return;
        ctx.save();
        ctx.globalAlpha = 1 - k * k;
        ctx.drawImage(icon, x - s / 2, y - s - k * NIGHT_HOWL.cueRise, s, s);
        ctx.restore();
    }
}
// 嚎聲跳一下：從上一個點到這隻怪一道波浪狀的聲波線（越到後面波越平），打到的怪身上一圈音環往外擴
class HowlEchoEffect extends TimedEffect {
    constructor(from, m) { super(m.pos, NIGHT_HOWL.echo); this.from = { x: from.x, y: from.y }; this.r = m.radius + NIGHT_HOWL.ringPad; }
    draw(ctx) {
        const H = NIGHT_HOWL, k = 1 - this.life / this.duration, a = this.from, b = this.pos;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.globalAlpha = 1 - k;
        for (const [col, lw] of [[VAMP_ATTACK_DARK, H.outline], [MOONWOLF_SILVER, H.line]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath();
            for (let i = 0; i <= H.samples; i++) {
                const s = i / H.samples, off = Math.sin(s * Math.PI * 2 * H.waves) * H.amp * (1 - k) * Math.sin(s * Math.PI);
                const px = a.x + dx * s + nx * off, py = a.y + dy * s + ny * off;
                if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
            }
            ctx.stroke();
            ctx.beginPath(); ctx.arc(b.x, b.y, this.r * (H.ringFrom + H.ringGrow * k), 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}
// 俯衝：兩邊翼尖各拖出一道彎彎的割痕（靠蝙蝠那頭寬、尾巴尖、往中間收），中間一道淡紫的殘影；衝完留在原地淡掉
class BatDiveEffect extends TimedEffect {
    constructor(bat) { super({ x: bat.pos.x, y: bat.pos.y }, BAT_DIVE.time + BAT_DIVE.fade); this.bat = bat; this.dive = bat.dive; this.head = { x: bat.pos.x, y: bat.pos.y }; }
    draw(ctx) {
        const D = BAT_DIVE, c = this.dive, h = this.head, flying = this.bat.dive === c && this.bat.isAlive;
        if (flying) { h.x = this.bat.pos.x; h.y = this.bat.pos.y; }
        const len = Math.min(D.streak, Math.hypot(h.x - c.x0, h.y - c.y0));
        if (len < 2) return;
        const a = flying ? 1 : Math.min(1, this.life / D.fade), nx = -c.dy, ny = c.dx, tx = h.x - c.dx * len, ty = h.y - c.dy * len;
        ctx.save();
        ctx.globalAlpha = a * 0.38;
        ctx.fillStyle = VAMP_ATTACK_COLOR;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(h.x + nx * 5, h.y + ny * 5); ctx.lineTo(h.x - nx * 5, h.y - ny * 5); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = a;
        ctx.fillStyle = '#EDE7F6'; ctx.strokeStyle = VAMP_ATTACK_DARK; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
        for (const s of [-1, 1]) {
            const wx = h.x + nx * D.span * s, wy = h.y + ny * D.span * s, ex = tx + nx * D.span * 0.45 * s, ey = ty + ny * D.span * 0.45 * s;
            const mx = (wx + ex) / 2 + nx * 5 * s, my = (wy + ey) / 2 + ny * 5 * s;
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.quadraticCurveTo(mx + nx * 1.6 * s, my + ny * 1.6 * s, wx + nx * 1.8 * s, wy + ny * 1.8 * s);
            ctx.lineTo(wx - nx * 1.8 * s, wy - ny * 1.8 * s);
            ctx.quadraticCurveTo(mx - nx * 1.2 * s, my - ny * 1.2 * s, ex, ey);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 超音波：蝙蝠身上推出三圈音波，長到打得到的那一圈（整圈都打，所以畫整圈）就停住淡掉
class SonicEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, SONIC_FX.time); }
    draw(ctx) {
        const F = SONIC_FX, k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        for (let i = 0; i < 3; i++) {
            const kk = Math.min(1, Math.max(0, k * F.speed - i * F.lag));
            if (kk <= 0) continue;
            const r = F.r0 + (BAT_SONIC.radius - F.r0) * kk;
            ctx.globalAlpha = F.alpha * (1 - k * k);
            for (const [col, lw] of [[VAMP_ATTACK_DARK, 4.5], [BAT_SONIC.spark, 2]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 殉主：眷屬倒下的地方炸出一圈夜紫的血花，幾道血刺往外噴
const KIN_BURST_SPIKES = 8, KIN_BURST_FX = { time: 0.4, open: 0.5, from: 0.3 };
class KinBurstEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, KIN_BURST_FX.time); this.rot = Math.random() * Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = KIN_BURST.radius;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.5;
        ctx.drawImage(getGlowSprite(VAMP_ATTACK_COLOR), x - R, y - R, R * 2, R * 2);
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        for (let i = 0; i < KIN_BURST_SPIKES; i++) {
            const a = this.rot + i / KIN_BURST_SPIKES * Math.PI * 2, r0 = R * 0.25 * k, r1 = R * (KIN_BURST_FX.from + (1 - KIN_BURST_FX.from) * Math.min(1, k / KIN_BURST_FX.open)), w = 4 * (1 - k) + 1.5;
            const cx = Math.cos(a), cy = Math.sin(a);
            ctx.fillStyle = i % 2 ? VAMP_ATTACK_COLOR : '#B388FF';
            ctx.beginPath();
            ctx.moveTo(x + cx * r0 - cy * w, y + cy * r0 + cx * w);
            ctx.lineTo(x + cx * r1, y + cy * r1);
            ctx.lineTo(x + cx * r0 + cy * w, y + cy * r0 - cx * w);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = '#EDE7F6';
        ctx.beginPath(); ctx.arc(x, y, 6 * (1 - k), 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
// 白天一層淡淡的暖光、黑夜一層藍黑（血月是深紫：整個畫面泛紅會跟低血量的紅暈搞混）。整個畫面一次 fillRect，不影響效能。
// 血月不另外畫一顆大月亮：畫在畫面上方會擋住走位、整片發光刺眼（試玩回報）；血月還在不在看主角旁的小月亮圖示
function drawVampSky(ctx) {
    const v = vampState();
    ctx.fillStyle = v.moonT > 0 ? 'rgba(45, 10, 90, 0.26)' : v.night ? 'rgba(10, 6, 40, 0.24)' : 'rgba(255, 196, 110, 0.07)';
    ctx.fillRect(0, 0, view.cssW, view.cssH);
}
// 血月降臨時四散飛出幾隻蝙蝠
const MOON_BATS = 12;

// ========== 每派補到 4 張的傳說（數值、外觀的規則寫在檔頭的常數旁） ==========
// ---------- 穿刺公：血爆時，最壯的那隻怪腳下竄出血樁 ----------
function impale(p, dmg) {
    const I = IMPALE, rSq = I.reach * I.reach;
    let best = null, hp = -1;
    monsterGrid.forEachInRadius(p.pos, I.reach, m => { if (m.isAlive && !m.stealthed && m.currentHealth > hp && distanceSq(m.pos, p.pos) <= rSq) { hp = m.currentHealth; best = m; } });
    if (!best) return;
    const m = best;
    gameState.visualEffects.push(new ImpaleEffect(m.pos));
    afterDelay(I.warn, () => {
        if (!m.isAlive) return;
        m.takeDamage(dmg * I.mult);
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 10, I.blood, 10, 110, 0.45, 3);
    });
}
// 樁身在高度比例 k（0 底、1 尖）的半寬：底下 0.72 是直身微收，上面收成尖
function stakeHalf(k) { const w = IMPALE.w; return k <= 0.72 ? w / 2 - w * 0.14 * (k / 0.72) : w * 0.36 * (1 - k) / 0.28; }
class ImpaleEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y + 6 }, IMPALE.warn + IMPALE.rise + IMPALE.hold + IMPALE.sink); this.lean = randomInRange(-0.12, 0.12); }
    draw(ctx) {
        const I = IMPALE, age = this.duration - this.life, { x, y } = this.pos;
        const open = Math.min(1, age / I.warn), fade = Math.min(1, this.life / I.sink);
        ctx.save();
        // 地面裂開：一個深色的洞、四道裂縫往外爬
        ctx.globalAlpha = 0.85 * fade;
        ctx.fillStyle = I.crack;
        ctx.beginPath(); ctx.ellipse(x, y, I.w * 0.9 * open, I.w * 0.32 * open, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = I.crack; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2 + 0.5, r0 = I.w * 0.8, r1 = I.w * (0.8 + open);
            ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.35); ctx.lineTo(x + Math.cos(a + 0.25) * r1, y + Math.sin(a + 0.25) * r1 * 0.35);
        }
        ctx.stroke();
        const t = age - I.warn;
        if (t > 0) {
            const up = Math.min(1, t / I.rise), down = Math.max(0, (t - I.rise - I.hold) / I.sink), H = I.h * up * (1 - down);
            ctx.globalAlpha = 1;
            if (H > 1) this.drawStake(ctx, x, y, H, t);
        }
        ctx.restore();
    }
    drawStake(ctx, x, y, H, t) {
        const I = IMPALE, X = k => x + this.lean * H * k, Y = k => y - H * k;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        // 木樁
        ctx.fillStyle = I.wood; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(X(0) - stakeHalf(0), Y(0)); ctx.lineTo(X(0.72) - stakeHalf(0.72), Y(0.72)); ctx.lineTo(X(1), Y(1));
        ctx.lineTo(X(0.72) + stakeHalf(0.72), Y(0.72)); ctx.lineTo(X(0) + stakeHalf(0), Y(0));
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // 左邊一道亮面、中間兩道木紋
        ctx.strokeStyle = I.woodLight; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(0.04) - stakeHalf(0.04) * 0.55, Y(0.04)); ctx.lineTo(X(0.6) - stakeHalf(0.6) * 0.55, Y(0.6)); ctx.stroke();
        ctx.strokeStyle = '#3E2723'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(X(0.08) + 2, Y(0.08)); ctx.lineTo(X(0.48) + 1, Y(0.48)); ctx.moveTo(X(0.22) - 1, Y(0.22)); ctx.lineTo(X(0.4) - 2, Y(0.4)); ctx.stroke();
        // 上段沾滿夜紫的血：下緣不規則、掛著兩滴
        const b = 0.58, hw = stakeHalf(b);
        ctx.fillStyle = I.blood; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(X(1), Y(1)); ctx.lineTo(X(b) + hw, Y(b));
        ctx.lineTo(X(b) + hw * 0.45, Y(b) + 8); ctx.lineTo(X(b) + hw * 0.1, Y(b) - 1);
        ctx.lineTo(X(b) - hw * 0.35, Y(b) + 5); ctx.lineTo(X(b) - hw, Y(b));
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = I.light; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(X(0.95) - 1, Y(0.95)); ctx.lineTo(X(0.66) - stakeHalf(0.66) * 0.5, Y(0.66)); ctx.stroke();
        // 往下滴的血
        ctx.fillStyle = I.bloodDark;
        for (let i = 0; i < 2; i++) {
            const k = (t * 1.6 + i * 0.5) % 1;
            ctx.globalAlpha = 1 - k;
            ctx.beginPath(); ctx.arc(X(b) + (i ? -hw * 0.35 : hw * 0.45), Y(b) + 8 + k * H * b * 0.9, 2.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
    }
}

// ---------- 血繭：每掉滿一整條血，凝成繭、破繭炸開整個畫面 ----------
function cocoonCharge(frac) {
    if (!bl('bloodCocoon') || frac <= 0) return;
    const v = vampState();
    if (v.cocoonT > 0) return;
    v.cocoonLost += frac;
    if (v.cocoonLost < 1) return;
    v.cocoonLost -= 1;
    v.cocoonT = COCOON.wind;
    const p = gameState.player;
    spawnFloatText(p.pos.x, p.pos.y - 54, '血繭', COCOON.light, 15, 1.1, 'bloodCocoon');
}
function cocoonY(p) { return p.pos.y - p.imageHeight * 0.12; }
function updateCocoon(dt, p) {
    const v = vampState();
    if (v.cocoonT <= 0 || (v.cocoonT -= dt) > 0) return;
    v.cocoonT = 0;
    burstAt(p.pos, Math.hypot(view.w, view.h) / 2 + COCOON.pad, burstDamage() * COCOON.mult);
    gameState.visualEffects.push(new CocoonBreakEffect({ x: p.pos.x, y: cocoonY(p) }));
    addShake(COCOON.shake);
    Sfx.play('boss');
}
function drawCocoon(ctx, p) {
    const v = vampState();
    if (v.cocoonT <= 0) return;
    const C = COCOON, k = 1 - v.cocoonT / C.wind, x = p.pos.x, y = cocoonY(p);
    const pulse = 1 + 0.05 * Math.sin(worldTime * 30) * k, rx = C.rx * pulse, ry = C.ry * pulse;
    ctx.save();
    // 繭殼：深紫，越纏越實
    ctx.globalAlpha = 0.35 + 0.5 * k;
    ctx.fillStyle = C.shell;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3; ctx.stroke();
    // 血絲一條條纏上來，左右交錯斜著繞過繭身
    const n = Math.ceil(C.threads * Math.min(1, k * 1.4));
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
        const yy = y - ry * 0.8 + i / (C.threads - 1) * ry * 1.6, tilt = (i % 2 ? 1 : -1) * 6;
        const half = rx * Math.sqrt(Math.max(0, 1 - ((yy - y) / ry) ** 2));
        for (const [c, lw] of [[SHAPE_OUTLINE, 4], [C.thread, 2]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(x - half, yy - tilt); ctx.quadraticCurveTo(x, yy + tilt + 5, x + half, yy + tilt); ctx.stroke();
        }
    }
    // 快破了：裂出幾道亮縫、透出光
    if (k > 0.6) {
        const c = (k - 0.6) / 0.4;
        ctx.globalAlpha = c * 0.5;
        ctx.drawImage(getGlowSprite('#B388FF'), x - rx * 2, y - ry * 1.6, rx * 4, ry * 3.2);
        ctx.globalAlpha = c;
        ctx.strokeStyle = C.light; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 4, y - ry * 0.7); ctx.lineTo(x + 3, y - ry * 0.3); ctx.lineTo(x - 2, y + ry * 0.1); ctx.lineTo(x + 5, y + ry * 0.5);
        ctx.moveTo(x - rx * 0.6, y - 4); ctx.lineTo(x - rx * 0.25, y + 3);
        ctx.moveTo(x + rx * 0.6, y - 8); ctx.lineTo(x + rx * 0.2, y - 2);
        ctx.stroke();
    }
    ctx.restore();
}
// 破繭：一團白光，繭殼碎成幾片弧形的殼往外飛、往下掉
class CocoonBreakEffect extends TimedEffect {
    constructor(pos) {
        super(pos, 0.6);
        this.shards = Array.from({ length: COCOON.shards }, (_, i) => ({ a: i / COCOON.shards * Math.PI * 2 + randomInRange(-0.2, 0.2), v: randomInRange(160, 260), spin: randomInRange(-9, 9), s: randomInRange(6, 10) }));
    }
    draw(ctx) {
        const C = COCOON, k = 1 - this.life / this.duration, t = this.duration - this.life, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - k * 2.5);
        ctx.drawImage(getGlowSprite(C.light), x - 70, y - 70, 140, 140);
        ctx.globalAlpha = 1 - k;
        ctx.lineJoin = 'round';
        for (const s of this.shards) {
            const d = s.v * t * (1 - k * 0.4);
            ctx.save();
            ctx.translate(x + Math.cos(s.a) * d, y + Math.sin(s.a) * d * 0.8 + 120 * t * t);
            ctx.rotate(s.a + s.spin * t);
            ctx.fillStyle = C.shell; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.moveTo(-s.s, 0); ctx.quadraticCurveTo(0, -s.s * 0.9, s.s, 0); ctx.quadraticCurveTo(0, -s.s * 0.35, -s.s, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.strokeStyle = C.thread; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(-s.s * 0.6, -s.s * 0.15); ctx.quadraticCurveTo(0, -s.s * 0.6, s.s * 0.6, -s.s * 0.15); ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }
}

// ---------- 君臨：所有眷屬跳回你身邊，落地一起撕開一圈 ----------
function lordCall(p) {
    const ts = gameState.summons.filter(s => s.isAlive && s instanceof Thrall && !s.leap);
    if (!ts.length) return false;
    const L = LORD_CALL, off = Math.random() * Math.PI * 2;
    ts.forEach((s, i) => {
        const a = off + i / ts.length * Math.PI * 2, x1 = p.pos.x + Math.cos(a) * L.ring, y1 = p.pos.y + Math.sin(a) * L.ring * 0.7;
        const d = Math.hypot(x1 - s.pos.x, y1 - s.pos.y);
        s.leap = { t: 0, x0: s.pos.x, y0: s.pos.y, x1, y1, h: 0, cfg: { time: L.time + d / 100 * L.per, hop: L.hop, radius: L.radius, mult: L.mult } };
        s.facingDirection = x1 < s.pos.x ? -1 : 1;
        if (inView(s.pos) || inView({ x: x1, y: y1 })) gameState.visualEffects.push(new PounceTrailEffect(s));
    });
    gameState.visualEffects.push(new LordSigilEffect(p.pos));
    spawnFloatText(p.pos.x, p.pos.y - 58, '君臨', L.ink, 15, 1.1, 'lordCall');
    return true;
}
// 伯爵紋章：你腳下兩圈（淡紫、金）之間一圈尖角，從小張開、慢慢轉、淡掉
class LordSigilEffect extends TimedEffect {
    constructor(pos) { super(pos, LORD_CALL.sigil); }
    draw(ctx) {
        const L = LORD_CALL, k = 1 - this.life / this.duration, p = gameState.player, x = p ? p.pos.x : this.pos.x, y = (p ? p.pos.y : this.pos.y) + 10;
        const R = (L.ring + 14) * (0.55 + 0.45 * Math.min(1, k * 3));
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 6], [L.ink, 3]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.38, 0, 0, Math.PI * 2); ctx.stroke(); }
        for (const [c, lw] of [[SHAPE_OUTLINE, 4], [L.gold, 2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(x, y, R * 0.72, R * 0.72 * 0.38, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = L.ink; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
        for (let i = 0; i < 8; i++) {
            const t = i / 8 * Math.PI * 2 + k * 1.2, c = Math.cos(t), s = Math.sin(t);
            ctx.beginPath();
            ctx.moveTo(x + c * R * 0.74 - s * 4, y + (s * R * 0.74 + c * 4) * 0.38);
            ctx.lineTo(x + c * R * 0.98, y + s * R * 0.98 * 0.38);
            ctx.lineTo(x + c * R * 0.74 + s * 4, y + (s * R * 0.74 - c * 4) * 0.38);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 血肉巨像：三隻同種的眷屬合成一隻 ----------
function updateColossus(dt) {
    const v = vampState();
    if ((v.colossusT -= dt) > 0) return;
    v.colossusT = COLOSSUS.check;
    const groups = new Map();
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Thrall) || s.colossus || s.plagueUntil || s.isBoss || s.leap) continue;
        const g = groups.get(s.src) || [];
        g.push(s);
        if (g.length >= COLOSSUS.need) { mergeColossus(g); groups.delete(s.src); } else groups.set(s.src, g);
    }
}
function mergeColossus(g) {
    g.sort((a, b) => (b.elite ? 1 : 0) - (a.elite ? 1 : 0) || b.currentHealth / b.maxHealth - a.currentHealth / a.maxHealth);
    const keep = g[0];
    for (const s of g.slice(1)) {
        s.isAlive = false;
        gameState.units.Thrall.count--;
        if (inView(s.pos) || inView(keep.pos)) gameState.visualEffects.push(new ColossusFlowEffect(s.pos, keep));
    }
    keep.colossus = true;
    keep.refreshStats();
    keep.currentHealth = keep.maxHealth;
    if (inView(keep.pos)) {
        gameState.visualEffects.push(new ColossusRiseEffect(keep));
        spawnFloatText(keep.pos.x, keep.pos.y - keep.imageHeight * 0.9, '血肉巨像', '#E1BEE7', 13, 1.1, 'fleshColossus');
    }
    updateUI();
}
// 合體：被吞掉的那隻化成一串血珠，拋一道弧流進巨像
class ColossusFlowEffect extends TimedEffect {
    constructor(from, to) { super({ x: from.x, y: from.y }, COLOSSUS.flow); this.to = to; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, tx = this.to.pos.x, ty = this.to.pos.y - this.to.imageHeight * 0.3;
        const mx = (x + tx) / 2, my = Math.min(y, ty) - 30;
        ctx.save();
        for (let i = 0; i < 7; i++) {
            const q = k * 1.3 - i * 0.07;
            if (q <= 0 || q >= 1) continue;
            const px = (1 - q) * (1 - q) * x + 2 * (1 - q) * q * mx + q * q * tx, py = (1 - q) * (1 - q) * (y - 8) + 2 * (1 - q) * q * my + q * q * ty, r = 4.5 - i * 0.4;
            ctx.fillStyle = SHAPE_OUTLINE; ctx.beginPath(); ctx.arc(px, py, r + 1.4, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = i % 2 ? '#B388FF' : VAMP_ATTACK_COLOR; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }
}
// 巨像站起來：腳下一圈血環往外擴、身上一團淡紫光
class ColossusRiseEffect extends TimedEffect {
    constructor(s) { super(s.pos, COLOSSUS.rise); this.s = s; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, s = this.s, x = s.pos.x, y = s.pos.y + s.imageHeight * 0.38 * (s.drawScale || 1);
        const r = s.radius * COLOSSUS.scale * (1 + k * 1.6);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        for (const [c, lw] of [[SHAPE_OUTLINE, 6], ['#B388FF', 3]]) { ctx.strokeStyle = c; ctx.lineWidth = lw * (1 - k * 0.5); ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.globalAlpha = (1 - k) * 0.6;
        ctx.drawImage(getGlowSprite('#B388FF'), x - r, s.pos.y - r, r * 2, r * 2);
        ctx.restore();
    }
}

// ---------- 吸乾：血剩一成以下的怪被蝙蝠吸成乾屍 ----------
function drainDry(m) {
    if (m.invulnerable) return;
    const fx = !(m instanceof BossMonster) && m.image && inView(m.pos) ? new HuskEffect(m) : null;
    m.noDeathFade = !!fx;
    m.takeDamage(m.currentHealth * DRAIN_DRY.overkill + 1);
    if (m.isAlive) { m.noDeathFade = false; return; }
    if (fx) gameState.visualEffects.push(fx);
}
// 乾屍：那隻怪的圖染成褐灰，縮瘦一圈、站一下，往下垮成一地灰
class HuskEffect extends TimedEffect {
    constructor(m) {
        const D = DRAIN_DRY, s = m.drawScale || 1;
        super(m.pos, D.shrink + D.hold + D.crumble);
        this.w = m.imageWidth * s; this.h = m.imageHeight * s;
        this.img = getSprite(m.image, m.imageWidth, m.imageHeight, D.tint, D.strength, (m.facingDirection || 1) < 0);
        this.dusted = false;
    }
    update(dt) {
        super.update(dt);
        const D = DRAIN_DRY;
        if (this.dusted || this.duration - this.life < D.shrink + D.hold) return;
        this.dusted = true;
        spawnParticles(this.pos.x, this.pos.y + this.h * 0.2, D.dust, 10, 50, 0.6, 3);
        spawnParticles(this.pos.x, this.pos.y + this.h * 0.3, D.dustDark, 6, 30, 0.5, 2.5);
    }
    draw(ctx) {
        const D = DRAIN_DRY, t = this.duration - this.life;
        const sh = Math.min(1, t / D.shrink), cr = Math.max(0, (t - D.shrink - D.hold) / D.crumble);
        const w = this.w * (1 - D.thin * sh), h = this.h * (1 - 0.12 * sh) * (1 - 0.7 * cr), foot = this.pos.y + this.h / 2;
        ctx.globalAlpha = 1 - cr;
        ctx.drawImage(this.img, this.pos.x - w / 2, foot - h, w, h);
        // 被抽走的血：一串血珠從身體往上飄、越飄越淡
        const flow = t / (D.shrink + D.hold), top = foot - this.h * 0.55;
        if (flow < 1) {
            const drop = getDrainDrop();
            for (let i = 0; i < D.drops; i++) {
                const q = flow * 1.4 - i * 0.12;
                if (q <= 0 || q >= 1) continue;
                ctx.globalAlpha = 1 - q;
                ctx.drawImage(drop, this.pos.x - DROP_PX / 2 + Math.sin(i * 2.1 + q * 6) * 5, top - q * D.rise - DROP_PX / 2, DROP_PX, DROP_PX);
            }
        }
        ctx.globalAlpha = 1;
    }
}
// 血珠：夜紫的一滴（深色描邊、一點亮部），一次畫好貼上去
const DROP_PX = 12;
const getDrainDrop = spriteOnce(DROP_PX, DROP_PX, g => {
    g.beginPath(); g.moveTo(6, 1.2); g.quadraticCurveTo(10.6, 7, 9.6, 8.4); g.arc(6, 8, 3.6, 0.1, Math.PI - 0.1); g.quadraticCurveTo(1.4, 7, 6, 1.2); g.closePath();
    g.fillStyle = VAMP_ATTACK_COLOR; g.fill();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4; g.stroke();
    g.fillStyle = '#E1BEE7'; g.beginPath(); g.arc(4.8, 7.4, 1, 0, Math.PI * 2); g.fill();
});

// ---------- 巨蝠：蝠群聚成一隻巨蝠衝過整個畫面 ----------
function updateGiantBats(dt, p, fighting) {
    const v = vampState(), G = GIANT_BAT;
    for (let i = v.giantBats.length - 1; i >= 0; i--) {
        const b = v.giantBats[i], k = Math.min(1, (b.t += dt) / G.time);
        b.x = b.x0 + b.dx * b.len * k; b.y = b.y0 + b.dy * b.len * k;
        monsterGrid.forEachTouching(b, G.half, m => {
            if (!m.isAlive || b.hit.has(m)) return;
            b.hit.add(m);
            m.takeDamage(b.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, VAMP_ATTACK_COLOR, 3, 60, 0.3, 2);
        });
        if (k >= 1) v.giantBats.splice(i, 1);
    }
    if (!fighting || !bl('giantBat') || (v.giantBatT -= dt) > 0) return;
    let power = 0;
    for (const s of gameState.summons) if (s.isAlive && s instanceof BloodBat && !s.leaving) power += s.attack;
    const t = power > 0 ? monsterGrid.nearest(p.pos, G.reach) : null;
    if (!t || !t.isAlive) { v.giantBatT = G.retry; return; }
    v.giantBatT = G.every;
    let d = normalizeVector({ x: t.pos.x - p.pos.x, y: t.pos.y - p.pos.y });
    if (!d.x && !d.y) d = { x: 1, y: 0 };
    const L = Math.hypot(view.w, view.h) * 0.6, x0 = t.pos.x - d.x * L, y0 = t.pos.y - d.y * L;
    v.giantBats.push({ x0, y0, x: x0, y: y0, dx: d.x, dy: d.y, len: L * 2, t: 0, hit: new Set(), dmg: power * G.share });
    spawnFloatText(p.pos.x, p.pos.y - 60, '巨蝠', '#D1C4E9', 15, 1.1, 'giantBat');
}
function drawGiantBats(ctx) {
    const v = vampState(), img = images.blood_bat, G = GIANT_BAT;
    if (!v.giantBats.length || !img) return;
    const w = G.size, h = w * img.naturalHeight / img.naturalWidth;
    ctx.save();
    for (const b of v.giantBats) {
        const flipped = b.dx < 0, ang = flipped ? Math.atan2(-b.dy, -b.dx) : Math.atan2(b.dy, b.dx);
        const spr = getSprite(img, w, h, G.tint, G.strength, flipped), k = b.t / G.time, fade = Math.min(1, k / 0.12, (1 - k) / 0.12);
        // 地上一片影子
        ctx.globalAlpha = 0.3 * fade; ctx.fillStyle = '#0D0820';
        ctx.beginPath(); ctx.ellipse(b.x, b.y + h * 0.7, w * 0.4, w * 0.1, 0, 0, Math.PI * 2); ctx.fill();
        // 身後的殘影：越後面越淡、越小
        const base = ctx.getTransform();
        for (let i = G.ghosts; i >= 1; i--) {
            ctx.globalAlpha = fade * (0.32 - i * 0.06);
            drawImageAt(ctx, base, spr, b.x - b.dx * G.ghostGap * i, b.y - b.dy * G.ghostGap * i, ang, 1 - i * 0.06, -w / 2, -h / 2, w, h);
        }
        ctx.setTransform(base);
        // 本體：邊飛邊振翅（上下壓扁、拉長）
        ctx.globalAlpha = fade;
        ctx.save();
        ctx.translate(b.x, b.y); ctx.rotate(ang); ctx.scale(1, 1 + 0.2 * Math.sin(b.t * G.flap));
        ctx.drawImage(spr, -w / 2, -h / 2, w, h);
        ctx.restore();
    }
    ctx.restore();
}

// ---------- 月墜：血月結束時月亮墜下來 ----------
function moonFall(p) {
    const at = { x: p.pos.x, y: p.pos.y }, M = MOON_FALL;
    gameState.visualEffects.push(new MoonFallEffect(at));
    spawnFloatText(p.pos.x, p.pos.y - 60, '月墜', M.face, 16, 1.2, 'moonFall');
    afterDelay(M.fall, () => {
        const dmg = heroStrike(VAMPIRE.blade.damage) * M.mult * nightMult();
        monsterGrid.forEachTouching(at, M.radius, m => { if (!m.isAlive) return; m.heroBlowAt = worldTime; m.takeDamage(dmg); });
        addShake(M.shake);
        Sfx.play('boss');
        if (inView(at)) { spawnParticles(at.x, at.y, M.face, 24, 240, 0.7, 3); spawnParticles(at.x, at.y, M.crater, 16, 160, 0.6, 3); }
    });
}
// 月亮：淡紫的圓、右下一彎暗面、幾個坑洞（坑邊深紫、左上亮一點）、深色描邊、一點亮部
const MOON_PX = 128;
const getMoonSprite = spriteOnce(MOON_PX, MOON_PX, g => {
    const M = MOON_FALL, c = MOON_PX / 2, r = c - 4;
    g.fillStyle = M.face;
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill();
    g.save();
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(126, 87, 194, 0.45)';
    g.beginPath(); g.arc(c + r * 0.5, c + r * 0.45, r * 1.05, 0, Math.PI * 2); g.fill();
    for (const [x, y, rr] of [[-0.35, -0.3, 0.2], [0.2, -0.45, 0.12], [0.3, 0.15, 0.22], [-0.25, 0.35, 0.14], [-0.55, 0.05, 0.09]]) {
        g.fillStyle = M.crater; g.strokeStyle = M.edge; g.lineWidth = 2;
        g.beginPath(); g.arc(c + x * r, c + y * r, rr * r, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = 'rgba(255, 255, 255, 0.45)';
        g.beginPath(); g.arc(c + (x - rr * 0.3) * r, c + (y - rr * 0.3) * r, rr * r * 0.35, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 5;
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 0.6)';
    g.beginPath(); g.ellipse(c - r * 0.45, c - r * 0.5, r * 0.18, r * 0.09, -0.7, 0, Math.PI * 2); g.fill();
});
class MoonFallEffect extends TimedEffect {
    constructor(at) {
        super(at, MOON_FALL.fall + MOON_FALL.after);
        this.shards = Array.from({ length: MOON_FALL.shards }, (_, i) => ({ a: i / MOON_FALL.shards * Math.PI * 2 + randomInRange(-0.25, 0.25), v: randomInRange(150, 260), s: randomInRange(7, 12), spin: randomInRange(-8, 8) }));
    }
    draw(ctx) {
        const M = MOON_FALL, t = this.duration - this.life, { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (t < M.fall) {
            // 落下：越落越快、越落越大；地上的影子跟著變大變深，上方拖幾道速度線
            const e = (t / M.fall) ** 2, size = M.size0 + (M.size1 - M.size0) * e, my = y - M.drop * (1 - e) - size * 0.3, sr = M.radius * (0.3 + 0.7 * e);
            ctx.globalAlpha = 0.15 + 0.35 * e; ctx.fillStyle = '#1A0F3D';
            ctx.beginPath(); ctx.ellipse(x, y, sr, sr * 0.36, 0, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.6; ctx.strokeStyle = M.crater; ctx.lineWidth = 3;
            ctx.beginPath();
            for (const o of [-0.35, 0, 0.35]) { ctx.moveTo(x + o * size, my - size * 0.55); ctx.lineTo(x + o * size * 0.8, my - size * 0.55 - 30 - 60 * (1 - e)); }
            ctx.stroke();
            ctx.globalAlpha = 0.5; ctx.drawImage(getGlowSprite('#D1C4E9'), x - size, my - size, size * 2, size * 2);
            ctx.globalAlpha = 1; ctx.drawImage(getMoonSprite(), x - size / 2, my - size / 2, size, size);
        } else {
            // 砸地：一圈衝擊波、一個坑、碎月片往外噴再落下
            const a = t - M.fall, k = a / M.after, r = M.radius * (0.4 + 0.6 * Math.sqrt(k));
            ctx.globalAlpha = 1 - k;
            for (const [c, lw] of [[SHAPE_OUTLINE, 9], [M.face, 5]]) { ctx.strokeStyle = c; ctx.lineWidth = lw * (1 - k * 0.6); ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.38, 0, 0, Math.PI * 2); ctx.stroke(); }
            ctx.globalAlpha = 0.6 * (1 - k); ctx.fillStyle = '#1A0F3D';
            ctx.beginPath(); ctx.ellipse(x, y, M.radius * 0.35, M.radius * 0.35 * 0.36, 0, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 1 - k;
            for (const s of this.shards) {
                const d = s.v * a;
                ctx.save();
                ctx.translate(x + Math.cos(s.a) * d, y - 20 + Math.sin(s.a) * d * 0.5 - 160 * a + 380 * a * a);
                ctx.rotate(s.spin * a);
                ctx.fillStyle = M.face; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
                ctx.beginPath(); ctx.moveTo(-s.s, -s.s * 0.3); ctx.lineTo(s.s * 0.2, -s.s * 0.6); ctx.lineTo(s.s, s.s * 0.2); ctx.lineTo(-s.s * 0.3, s.s * 0.5); ctx.closePath(); ctx.fill(); ctx.stroke();
                ctx.fillStyle = M.crater; ctx.beginPath(); ctx.arc(0, 0, s.s * 0.22, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
        }
        ctx.restore();
    }
}

// ---------- 夜行者：入夜後走過的怪都被劃一刀 ----------
function nightWalk(p, dt) {
    const mv = getMoveVector(), W = NIGHT_WALK;
    if (Math.hypot(mv.x, mv.y) < W.minMove) return;
    const v = vampState();
    if ((v.ghostT -= dt) <= 0) { v.ghostT = W.ghostGap; v.ghosts.push({ x: p.pos.x, y: p.pos.y, face: p.facingDirection || 1, t: W.ghostLife }); }
    const dmg = VW_BITE_DAMAGE * W.mult * heroNightMult(), ang = Math.atan2(mv.y, mv.x);
    monsterGrid.forEachTouching(p.pos, W.reach, m => {
        if (!m.isAlive || m.stealthed || worldTime - (m.nightCutAt || -1e9) < W.gap) return;
        m.nightCutAt = worldTime;
        m.heroBlowAt = worldTime;
        m.takeDamage(dmg);
        if (inView(m.pos)) gameState.visualEffects.push(new NightCutEffect(m.pos, ang));
    });
}
function updateNightGhosts(dt) {
    const g = vampState().ghosts;
    for (let i = g.length - 1; i >= 0; i--) if ((g[i].t -= dt) <= 0) g.splice(i, 1);
}
// 殘影：主角的圖染成深夜紫，越舊越淡（同時只有四五個，各切一次透明度）
function drawNightGhosts(ctx, p) {
    const g = vampState().ghosts;
    if (!g.length || !p.image) return;
    const W = NIGHT_WALK, w = p.imageWidth, h = p.imageHeight;
    for (const o of g) {
        ctx.globalAlpha = 0.5 * o.t / W.ghostLife;
        ctx.drawImage(getSprite(p.image, w, h, W.tint, W.strength, o.face < 0), o.x - w / 2, o.y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
}
// 爪痕：三道平行、微彎的淡紫爪痕（深色描邊、白芯），一次畫好貼上去
const CUT_PX = 40;
const getNightCut = spriteOnce(CUT_PX, CUT_PX, g => {
    g.lineCap = 'round';
    for (const [c, lw] of [[SHAPE_OUTLINE, 6], ['#B39DDB', 3.6], ['#F3E5F5', 1.4]]) {
        g.strokeStyle = c; g.lineWidth = lw;
        g.beginPath();
        for (let i = -1; i <= 1; i++) { g.moveTo(8, 16 + i * 8); g.quadraticCurveTo(20, 23 + i * 8, 32, 16 + i * 8); }
        g.stroke();
    }
});
class NightCutEffect extends TimedEffect {
    constructor(pos, ang) { super({ x: pos.x, y: pos.y - 8 }, NIGHT_WALK.cut); this.rot = ang + Math.PI / 2 + randomInRange(-0.3, 0.3); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, base = ctx.getTransform();
        ctx.globalAlpha = k < 0.3 ? 1 : (1 - k) / 0.7;
        drawImageAt(ctx, base, getNightCut(), this.pos.x, this.pos.y, this.rot, 0.7 + 0.3 * Math.min(1, k * 4), -CUT_PX / 2, -CUT_PX / 2, CUT_PX, CUT_PX);
        ctx.setTransform(base);
        ctx.globalAlpha = 1;
    }
}