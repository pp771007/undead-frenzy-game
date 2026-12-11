// 武僧 · 少林拳師（規劃見 docs/characters.md 第 3 節）
// 沒有手下，四個流派都是武僧自己的招式。基本功是「隔空出拳」：拳影飛向身邊的怪，武僧本人不動（主角的位置只有玩家能動）。
// 每打中一下連擊 +1，連擊越高傷害越高、拳影越大；被打中連擊歸零。四派四種走位：
// 外功找角度把怪打進怪堆、輕功一直走留下殘影、硬功直接走進怪群、氣功站定蓄氣一走動轟出去。
// 典故：少林「七十二藝」的外功、硬功、輕功、氣功；十八羅漢；十三棍僧救唐王；燕子三抄、金鐘罩、鐵布衫、千斤墜。

import { CLASSES } from './registry.js';
import { gameState, worldTime } from './state.js';
import { drawImageAt, inView, spriteCache, spriteOnce } from './view.js';
import { distanceSq, formatNumberK, normalizeVector } from './util.js';
import { monsterGrid, touchesBand, touchesSector } from './spatial.js';
import { Sfx } from './sfx.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { CONFIG, stageOf } from './config.js';
import { afterDelay, ringReach } from './skills.js';
import { BossMonster } from './bosses.js';
import { exposeMonster } from './monsters.js';
import { SHAPE_OUTLINE } from './projectiles.js';
import { SummonUnit, healHero } from './units.js';
import { onSummonDeath } from './corpse.js';
import { RELIC_RADIUS, introduceOnce } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, getMoveVector, images } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, schoolLearned, secText, stepUp, timesText } from './blessings.js';
// 卡面不寫小數：步步生蓮（每朵回 0.1%）寫成「每 LOTUS_TEXT_COUNT 朵回幾 %」，聚氣（每縷 0.15 秒）寫成「每 QI_GATHER_TEXT_COUNT 縷蓄幾秒」
const LOTUS_TEXT_COUNT = 10;
const QI_GATHER_TEXT_COUNT = 10;
import { classMeta, heroStrike, stats } from './meta.js';
import { TimedEffect } from './effects.js';
import { addShake, drawOutlinedText } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';

OPTIONAL_ART.monk = 'monk.webp';
OPTIONAL_ART.arhat = 'arhat.webp';
OPTIONAL_ART.staff_monk = 'staff_monk.webp';

// 十三棍僧（傳說）：每一棍吃連擊加成（見 StaffMonk.attackTarget）
CONFIG.staffMonk = {
    type: 'StaffMonk', imageName: 'staff_monk', color: '#FFB74D', radius: 11, imgScaleMultiplier: 3.6,
    baseHealth: 80, baseAttack: 10, attackRange: 30, attackSpeed: 1.2, moveSpeed: 120, upgradeBonus: 0.15,
    targetSearchRadius: 220, returnDistance: 50, avoidanceRadius: 13, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 20, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
};

const MONK = {
    baseHealth: 100,
    moveSpeed: 105,
    // 隔空出拳：每 interval 秒朝 range 內最近的怪打出一記拳影（主角不動，拳影飛過去）。
    // 射程短：要靠近怪才打得到，「衝進去還是待在外面」的風險還在。
    // 起步是全力的拳頭，不跟著外功長：以前吃外功的成長、起步只有一半，沒走外功的局一開場就是半力拳頭，
    // 局外不點走硬功 24 局有 18 局倒在第 2 波
    fist: { interval: 0.4, range: 95, speed: 640, damage: 14 },
    // 連擊：每 10 下傷害 +comboStep，最多 +comboMax
    comboStep: 0.05, comboMax: 2,
    // 入定：不動、沒被打 zenDelay 秒，而且 zenSafe 內沒有怪就入定；每秒回 zenHeal，連擊每秒掉 zenDecay
    zenDelay: 1.5, zenSafe: 70, zenHeal: 0.03, zenDecay: 5,
    // 大招「十八羅漢陣」（硬功的招式卡）：radius 內所有怪每 tick 秒挨一輪拳，duration 秒，武僧在陣中無敵
    arhats: { cooldown: 26, duration: 6, radius: 95, tick: 0.5, damage: 36, count: 18 },
};
// 羅漢陣看陣裡圍了幾隻：每隻怪讓每一拳多 perFoe（硬功的走法是走進怪群，圍得越多打得越痛；
// 不然陣的傷害跟站在空地放一樣，硬功局外不點只靠天生拳影撐前幾波）
const ARHAT_CROWD = { perFoe: 0.12 };
// 行陣：羅漢陣跟著你走，每秒 speed（之後每層 +speedPer；主角走速 105，跟不上就會走出陣外）。
// 陣放下就不動的話，硬功只能站在原地等怪進陣；跟著走就能拖著陣走進怪群：鐵牛撞開的、震腳踩到的都在陣裡，千斤墜一路疊。
// 陣的時間、無敵的範圍都沒變（第 14 條：安全只在陣的 6 秒裡，冷卻 26 秒）。不動主角的位置，是陣跟著主角（第 12 條）
const MARCH_ARRAY = { speed: 55, speedPer: 12, trailEvery: 0.12, trail: 3 };
// 連擊越高拳影越大：每 FIST_COMBO_STEP 下大一成，最多大 FIST_COMBO_MAX
const FIST_COMBO_STEP = 50, FIST_COMBO_MAX = 0.6;
// 拳影的顏色：主角的拳金橘（我方不用紅），殘影的拳是竹青色
const FIST_COLORS = { hero: ['#FFB74D', '#E0912E', '#FFE0B2'], image: ['#C5E1A5', '#8BAF6B', '#F1F8E9'], bronze: ['#C68A4A', '#8D5A2B', '#FFE0B2'] };

// ---- 外功：拳影把怪打飛，飛出去的怪撞到別的怪一起受傷 ----
// speed：打飛的初速（每秒摩擦 CONFIG.nova.knockbackFriction，飛的距離約 speed ÷ 摩擦）；慢到 minSpeed 以下算落地。
// impactShare：撞到別的怪時打出那一拳的幾成；hitPad：兩隻怪的邊緣差多少算撞到
const LAUNCH = { speed: 760, minSpeed: 90, impactShare: 0.6, hitPad: 4 };
// 點穴：主角的拳打中的怪變慢 slow（每張多 slowPer），time 秒，每一拳重新算；首領照 bosses.js 的 slowResist 減半（第 15 條），
// 單挑首領照樣把牠拖慢（第 16 條）。「拳」跟易筋經同一套（見 addCombo 的 fist）：外功的拳、打飛的怪撞到的、龍拳都點，殘影的拳不點
const PRESSURE_POINT = { slow: 0.25, slowPer: 0.08, time: 1.2 };
function pressureSlow() { return PRESSURE_POINT.slow + PRESSURE_POINT.slowPer * Math.max(0, bl('pressurePoint') - 1); }
// 崩拳：拳影打中時震開一圈（第一層半徑 radius，之後每層 +radiusPer）、波及的怪吃 share；每層拳影大 scale
// 震開的那一圈連被打的那隻一起算：只波及旁邊的話，單挑首領時整張卡沒用（外功五張卡有四張打首領是空的，火力只有目標的兩成）
const HEAVY_FIST = { radius: 22, radiusPer: 8, share: 0.8, scale: 0.12 };
// 餘勁：主角的拳影打倒一隻怪不散，轉向 reach 內最近的下一隻（每張多傳 per 隻），一樣是那一拳的傷害、一樣打飛。換掉「拳勁」（拳影傷害 +%）
const FIST_CARRY = { per: 1, reach: 110 };
// 傳說「龍拳」：每 every 拳放出一條金龍，沿著那一拳的方向衝 length、寬 width，路上的怪吃 mult 倍的拳並被打飛
const DRAGON = { every: 10, length: 300, width: 26, speed: 720, mult: 3, color: '#FFB74D' };
// 十三棍僧（傳說）：每波開頭來助陣、時間到離開
const STAFF_MONKS = 13, STAFF_MONK_TIME = 15;
// 易筋經：拳影（含殘影、分身、震開那一下……所有加連擊的打中）累計每 every 下回 heal 的血（每張多 heal）。
// 數的是打中的總下數，不看連擊：連擊一挨打就歸零，怪海裡一直挨打的外功永遠數不到
const SUTRA = { every: 30, heal: 0.01 };
// 流星：打飛的怪落地時砸出一圈（第一層半徑 radius，之後每層 +radiusPer），圈裡每一隻挨那一下撞擊的傷害（跟撞到別的怪同一個數）。
// 打飛得越多（連珠拳、龍拳）、捲得越多（勢如破竹），砸的地方就越多；首領打不飛，單挑時靠換階段叫出來的小怪
const METEOR = { radius: 34, radiusPer: 10 };

// ---- 輕功：走動時每走 gap 留下一個殘影，殘影留 life 秒、每 interval 秒對 reach 內最近的怪出一拳（damage） ----
const IMAGE = { gap: 46, life: 1.6, reach: 70, interval: 0.55, damage: 6 };
// 幻影：每一級間距累計少幾成（46 → 40 → 35 → 31 → 27 → 24 → 21 → 19）。每一級都要變密：舊的每層 -15% 配「最密 26」第 3 級就到底，第 4、5 級沒有效果（隱形上限）
const MORE_IMAGES_STEPS = [0.13, 0.24, 0.33, 0.41, 0.48, 0.54, 0.59];
// 燕子三抄：殘影消失時往主角衝回來，路上的怪吃 share 倍殘影的拳；碰到的寬度第一層 width、之後每層 +widthPer
const IMAGE_DASH = { speed: 520, width: 14, widthPer: 8, share: 1.2, maxTravel: 420, catch: 16 };
// 旋風腿：每個殘影（分身也算）每出 every 拳，那一下改成一記旋風腿，踢中身邊 r 內每一隻（殘影一拳的 per 倍，每張多 per 倍）；
// 身邊沒有怪就照常出拳。換掉「殘影」（殘影傷害 +%）
const IMAGE_KICK = { every: 3, per: 1, r: 46, time: 0.3 };
// 追影：走動時每 every 秒（每張快 everyStep 秒），畫面裡「目標是你」的怪裡離你最遠的那隻（血瞳、投手、站在遠處施法的首領），
// 身邊冒出一個殘影、馬上出拳。殘影要靠走才留得下，輕功打得到的只有走過的路旁邊；遠處盯著你的怪靠這張打。
// 只在走動時計時：輕功的成長綁在一直走上（第 20 條）。範圍用「畫面裡」不用一個半徑：玩家看得到的就是全部（第 11 條）。
// 單挑首領時首領一直盯著你，照樣每幾秒追一個（第 16 條）
// 不用「引怪」（迷蹤）：首領不吃引怪，單挑時是空卡；只讓怪先打殘影的話主角整場安全（第 14 條）
const CHASE = { every: 3, everyStep: 0.5, gap: 12 };
// 追影的身影：從你身上一閃一閃落到那隻怪身邊（steps 個越來越濃的身影，time 秒，第一個 alpha0、最後一個 alpha0 + alphaStep）；
// 落地一圈風（半徑 ring0 長到 ring0 + ringGrow，扁 flat、畫在腳下 feet）
const CHASE_FX = { time: 0.35, steps: 4, alpha0: 0.35, alphaStep: 0.6, fade: 0.5, ring0: 12, ringGrow: 22, flat: 0.4, feet: 10, arcFrom: Math.PI * 0.1, arcTo: Math.PI * 0.9 };
// 傳說「無影分身」：count 個分身排在主角走過的路上，一個隔 spacing；路線每走 step 記一個點（站著不動時分身也停在原地）
const CLONES = { count: 3, spacing: 34, step: 4, punchStagger: 0.15 };
const IMAGE_TINT = '#DCEDC8', CLONE_TINT = '#AED581';
// 步步生蓮：殘影散去的地方開一朵蓮花，替你回血（跟站著入定一樣吃局外的入定回血）。輕功要一直走、站著入定用不上，
// 沒有這張整局的血只減不回。heal 是每個殘影回最大生命的幾成；time、lotus 是那朵蓮花開多久、多大
const IMAGE_ZEN = { heal: 0.001, time: 0.6, lotus: 0.6, rise: 10 };
// 移形換影：殘影（分身的拳也算）打倒怪時，那隻怪倒下的地方換出一個新殘影、馬上出拳，留 life 秒（每層 +lifePer）。
// 換出來的跟走出來的殘影一樣（散去時照樣開蓮花、衝回來），所以會一個接一個往怪堆裡長：幻影、旋風腿、燕子三抄、步步生蓮都跟著多。
// 首領打不倒，單挑時靠換階段叫出來的小怪
const IMAGE_SWAP = { life: 0.8, lifePer: 0.2 };

// ---- 硬功：走進怪群時把擋路的怪撞開（鐵牛）；招式卡是十八羅漢陣 ----
// reach：主角邊緣再多多遠算撞到（第一層，之後每層 +reachPer）；push：撞開的速度；同一隻怪每 every 秒最多被撞一次；
// 撞開的方向一半是離主角的方向、一半是主角走的方向（看起來是被推著走）。
// 撞得到的是走的方向前面那半圈（±arc 弧度，身體碰到就算），畫的氣牆就是那條弧：卡面寫「擋路的怪」，正後方追來的不算。
// 半圈而不是更窄：±63° 時同種子 14/16 → 8/16、±90° 回到 14/16（機制沒量，只知道窄弧變差）
const BULLDOZE = { reach: 22, reachPer: 6, push: 260, damage: 55, every: 0.25, moveBlend: 0.6, arc: Math.PI / 2 };
// 金鐘罩：碎掉的金鐘幾秒長回一口（數字只看卡自己，見 docs/balance.md 第七節）。6 秒時亂選拿一張就有一口一直在的鐘（亂選有金鐘的 12 局贏 7 局）
const GOLD_BELL_REGROW = 10;
// 千斤墜：衝撞或羅漢陣每打中一隻，那隻頭上疊一塊秤砣；疊滿 stacks 塊（之後每張少疊 1 塊）整疊砸下，那一隻挨主角一拳的 mult 倍，重新疊。
// 不用暈（舊的千斤墜）：只有控制，單挑首領是空卡（第 16 條）。不用「停下腳步往下一墜」：硬功的走法是走進怪群
// （docs/characters.md「硬功（走進怪群）」），停下不是這一派會做的事。
// 不做打中後震開一圈（崩拳是拳影打中震開一圈）、主角身邊一圈（震腳）：第 5 條。單挑首領時首領頭上照樣疊（第 16 條）
// 外觀：頭上每一塊是一個小石秤砣（w×h，一塊比一塊往上疊 gap）；砸下時一個大秤砣（big 倍）從 drop 高處落下（fall 秒）、落地塵土和裂痕（time 秒）
// stacks 從 6 起（每張少一塊）：7 種 42 張時千斤墜上限 5，從 5 起的話第 5 級變成「每打中一下就砸」，鐵牛每 0.25 秒撞一群，每一撞都是 8 倍拳
const CRUSH = { stacks: 6, mult: 8, w: 14, h: 9, gap: 8, lift: 6, big: 2.4, drop: 90, fall: 0.12, time: 0.5, cracks: 6, crack: 22 };
// 借力：近身（reach 內）打中主角的怪被震飛（knock），勁道穿過牠：從主角往牠的方向一道窄扇形（半角 half、長 range），
// 碰到的怪每一隻都挨 base 倍的拳（之後每層 +1 倍）。只打那一隻時怪海裡貢獻 0%（damage-source），被圍住時才是硬功「站在怪堆硬吃」的回報
const COUNTER = { base: 2, knock: 320, reach: 60, range: 130, half: 0.3 };
// 傳說「不壞金身」：倒下時化成金身幾秒無敵，站起來回幾成血；金身的顏色
const DIAMOND = { time: 3, heal: 0.5, gold: '#FFD54F' };
// 雙流派「金鐘氣場」：衝撞撞開怪時轟出的小氣功波（寬度、傷害是一般波的幾倍），最快每 every 秒一道
const BELL_QI = { width: 0.6, power: 0.6, every: 0.6 };
// 震腳：每走 step 重重踏一腳，身邊 r 內每一隻挨主角一拳的 per 倍（每張多 per 倍）。換掉「硬功」（衝撞、借力、羅漢陣傷害 +%）
// r：塵土環推到的半徑（腳下為圓心的正圓），環碰到的怪都挨。
// 同種子（9719）量過：照壓扁橢圓打 4/16、照正圓但只算中心 5/16、正圓碰到身體 13/16（t124／t126／t130）；為什麼差這麼多沒量出來
const STOMP = { step: 70, per: 2, r: 55, time: 0.5 };

// ---- 氣功：站著不動 delay 秒後開始蓄氣（最多 max 秒），一走動就轟出去；蓄不到 min 秒不放 ----
const CHARGE = { delay: 0.2, max: 1.5, min: 0.3 };
// 氣功波：飛行速度、射程、寬度、傷害；每多蓄 1 秒寬度多 widthPerCharge、傷害多 1 倍；雙掌每多一道散開 spread 弧度
// push：打中的怪順著波推開的初速（× 蓄氣的威力）。專心氣功第 11～14 波被一群近戰圍死，波打得死前排卻擋不住後面湧上來的
// damage：起步降到 0.6 之後局外不點專心氣功平均 10 波（站著蓄氣時被圍死），100 → 120
const QI = { speed: 460, length: 240, width: 30, damage: 120, widthPerCharge: 0.35, spread: 0.3, push: 300 };
// 聚氣：氣功波打倒的怪化成一縷真氣飛回武僧（speed），每縷替你蓄 per 秒的氣（每張多 per 秒）；
// 正在蓄就直接加上去，走動中就先存著、一站定馬上補進去（最多存到蓄滿）。換掉「真氣」（氣功波傷害 +%）
const QI_GATHER = { per: 0.15, speed: 300, accel: 600, catch: 12, trail: 7 };
// 吐納：保命綁在氣功的走法上 —— 放出氣功波時，蓄了幾秒就回幾份血（每張每秒 perSec）。
// 蓄得越久回越多，跟蓄勁（蓄更久）、聚氣（替你蓄）互相放大；單挑首領時一樣每道波都回
const QI_BREATH = { perSec: 0.01 };
// 氣牆：氣功波飛過的路留下一道氣牆（波飛完之後再留 time 秒，每層 +timePer）。碰到的怪往牆外彈開（knock）、挨那道波 share 的傷害，
// 同一隻每 every 秒最多被同一道牆彈一次。牆寬是波的 widthShare（排山變寬、蓄勁蓄滿更粗都跟著寬），雙掌每道波各留一道。
// 氣功站著蓄氣時最怕被湧上來的近戰圍住：牆擋在波打過的那條路上。首領不吃擊退（跳「免疫」），傷害照算
const QI_WALL = { time: 1, timePer: 0.5, share: 0.3, knock: 260, every: 0.5, widthShare: 0.7 };
// 裂地（外功）：主角的拳影每打中 every 下，被打的那隻腳下往外裂出 1 道地縫（每張多 1 道，平均散開、整組轉一個隨機角度），
// 地縫 grow 秒竄到 len 格，碰到的怪（離地縫 hitW 以內、碰到身體就算）各挨那一拳的 share 倍；被打的那隻站在裂口上，每道地縫都算牠一下 ——
// 單挑首領時地縫越多、首領挨得越多（第 16 條）。跟崩拳（震一圈）、流星（打飛落地砸）都長在拳影上，效果疊效果（第 4 條）。升級只加道數
const GROUND_CRACK = { every: 3, count: 1, countPer: 1, len: 110, grow: 0.15, hold: 0.25, fade: 0.4, hitW: 10, share: 1, segs: 6, jag: 8,
    glow: '#FFB74D', core: '#FFF3E0', lip: '#3E2723', shade: 'rgba(0, 0, 0, 0.35)', rock: '#8D6E63', rockLight: '#BCAAA4', rocks: 3 };
function crackCount() { return GROUND_CRACK.count + GROUND_CRACK.countPer * Math.max(0, bl('groundCrack') - 1); }
// 飛踢（輕功）：殘影散去時往最近的 1 隻怪飛出一道腿影（每張多 1 道，先踢不同的怪），追著目標飛、打中挨殘影一拳的 share 倍（身法走滿一樣加倍）。
// 殘影一直在散：一直走就一直踢，單挑首領全踢首領。跟燕子三抄（散了衝回你身邊）、步步生蓮（散了開蓮花）同一個時機，三張搭起來一散就三件事。升級只加道數
const FLY_KICK = { count: 1, countPer: 1, reach: 220, speed: 560, share: 2.5, size: 24, trail: 6, color: '#C5E1A5', shoe: '#AED581', light: '#F1F8E9', deep: '#558B2F' };
function kickCount() { return FLY_KICK.count + FLY_KICK.countPer * Math.max(0, bl('flyKick') - 1); }
// 金剛掌（硬功）：身邊 near 內有怪時，每 every 秒從天上拍下 1 隻金色巨掌（每張多 1 隻），落在身邊 reach 內怪最擠的幾處（隔開 r 挑不同的地方），
// 半徑 r 內的怪各挨鐵牛一撞的 mult 倍（吃連擊）。走進怪群才有（硬功的走法），單挑首領就拍首領。升級只加掌數
const VAJRA_PALM = { count: 1, countPer: 1, every: 1.5, near: 90, reach: 150, r: 40, mult: 1.5, fall: 0.22, hold: 0.12, fade: 0.35, height: 120, size: 30,
    gold: '#FFD54F', goldLight: '#FFF8E1', goldDeep: '#C79100', candidates: 12 };
function palmCount() { return VAJRA_PALM.count + VAJRA_PALM.countPer * Math.max(0, bl('vajraPalm') - 1); }
// 氣珠（氣功）：站著蓄氣時每蓄 every 秒凝出一顆氣珠繞著身子轉，最多 1 顆（每張多 1 顆）；放出氣功波時氣珠一起射向最近的怪（先射不同的），
// 打中炸開 r，圈裡各挨氣功波的 share 倍。站得越久珠越多：蓄勁（蓄更久）、聚氣（替你蓄）都會多凝珠。升級只加最多幾顆
const QI_PEARL = { count: 1, countPer: 1, every: 0.4, orbit: 24, spin: 3, size: 5.5, speed: 520, reach: 260, r: 34, share: 0.5, trail: 5 };
function pearlMax() { return QI_PEARL.count + QI_PEARL.countPer * Math.max(0, bl('qiPearl') - 1); }
function pearlsHeld() { return Math.min(pearlMax(), Math.floor(monkState().charge / QI_PEARL.every)); }
// 瞄準：拿最近 aimCandidates 隻怪的方向當候選，挑打得到最多隻的那一個
const QI_AIM_CANDIDATES = 16;
// 氣旋（稀有）：蓄氣時每 every 秒把 radius 內的怪彈開（knock）、吃氣功波 share 的傷害
const QI_SWIRL = { radius: 46, every: 0.3, knock: 240, share: 0.15 };
// 回龍勁：回程最多飛多遠（追著武僧跑，離太遠就散掉）、碰到武僧多近算收回
const RETURN_QI_MAX = 1.6, RETURN_QI_CATCH = 18, RETURN_QI_TRAIL = 9;
// 爆勁：氣功波盡頭炸多大、傷害是波的幾成
const QI_BURST_RADIUS = 55, QI_BURST_SHARE = 0.6;
// 金剛怒目：震波半徑 = 基礎 + 每下連擊多少（封頂），傷害 = 拳 × 斷掉當下的連擊加成 × share
const VAJRA_MIN_COMBO = 20, VAJRA_RADIUS = 40, VAJRA_RADIUS_PER = 0.6, VAJRA_RADIUS_MAX = 150, VAJRA_SHARE = 1.5, VAJRA_KNOCK = 240;

const MONK_ACHV = { combo: 500, cleanWave: 8, zen: 9, arhatKills: 100 };
const ALTAR_COMBO = 50;
const ZEN_SPRING_MULT = 2;
// ---- 每派補到 4 張的傳說 ----
// 千手：每 every 秒身後現出千手法相（arms 隻手臂、手臂從離中心 start 處長出去 armW 長，拳從半徑 r 的手掌打出去），
// 一口氣打出 count 記拳影，分給 range 內的怪（比拳少就輪流打同幾隻，同連珠拳），stagger 秒內打完
const HANDS = { every: 12, count: 30, range: 170, arms: 13, r: 60, start: 22, armW: 40, armH: 18, lift: 26, edge: 0.12, stagger: 0.6, time: 1.2, fadeIn: 0.15, fadeOut: 0.3 };
// 擒拿手：連擊每過 every 下，下一拳打中的那隻被大手抓住打一下（拳的 mult 倍），往 seek 內最擠（crowd 半徑內最多隻）的地方摔。
// 不數「同一隻挨幾拳」：外功每拳都把怪打飛，同一隻湊不滿（實測 14 秒一次都沒有）
const GRAB = { every: 25, mult: 6, seek: 260, crowd: 60, speed: 900, time: 0.4 };
// 銅人：每被打中 hits 下立起一尊，站 life 秒（rise 秒從地裡升上來、最後 fade 秒淡掉），每 interval 秒朝 reach 內最近的怪打一拳（拳的 mult 倍）
const BRONZE = { hits: 6, life: 8, rise: 0.35, fade: 0.5, first: 0.4, interval: 0.5, reach: 80, mult: 2, fist: 1, tint: '#7A4A1E', strength: 0.62 };
// 羅漢下山：陣散時每尊羅漢衝向 seek 內離牠最近的怪，speed 衝 travel 遠，寬 width 內撞到的每隻挨羅漢一拳的 mult 倍
const DESCENT = { mult: 3, speed: 560, travel: 320, width: 16, seek: 360, ghosts: 3, ghostGap: 0.035, fade: 0.25 };
// 萬影歸一：身法滿了一停步，所有殘影以 speed 撲向 seek 內最壯的怪，每個打殘影一拳的 mult 倍；目標先倒了就改撲 retarget 內最近的
const CONVERGE = { mult: 10, seek: 300, speed: 620, retarget: 120, fist: 1.3, trail: 4, burst: 0.45 };
// 一葦渡江：身法滿了還在走，每 every 秒從腳下往左右各掀一道浪頭，speed 往外推 life 秒，碰到的怪挨殘影一拳的 share 倍、被往外推開
const REED = { every: 0.22, speed: 230, life: 0.45, r: 16, share: 1.5, knock: 220 };
// 伏影：怪的身體碰到殘影（再多 touch）就炸開，r 內的怪挨殘影一拳的 mult 倍
const AMBUSH = { touch: 8, r: 56, mult: 5, time: 0.45, shards: 10 };
// 一指禪：蓄氣時每 every 秒點 range 內最近的怪，氣功波 share 倍 ×（1 + 蓄了幾秒）；指風寬 w + wPer × 蓄了幾秒
const FINGER = { every: 0.5, range: 220, share: 0.25, w: 2, wPer: 1.6, time: 0.2 };
// 佛光：蓄滿氣放波時，照在 seek 內最擠（r 內最多隻）的地方，time 秒每 tick 秒打 r 內的怪，氣功波 share 倍 × 放波的威力
const LIGHT = { r: 70, time: 2, tick: 0.25, share: 0.4, seek: 320, height: 260, fadeIn: 0.25, fadeOut: 0.4, motes: 7, spin: 0.8 };
// 挑「最擠的地方」時拿最近幾隻怪當候選
const DENSE_CANDIDATES = 12;
// ---- 外功補到 14 種：每張都打在拳打中的那隻身上（首領打不飛，只在打飛、撞擊上長的卡單挑是空卡，第 16 條） ----
// 虎爪：每出 every 拳，第一個目標多挨一記虎爪（那一拳的 blessVal 倍）
const TIGER_CLAW = { every: 5, per: 1.5, time: 0.4 };
// 拳印：拳打中的地方留一個拳印，delay 秒後爆開再打一次（那一拳的 blessVal 倍）；怪被打飛，拳印跟著牠走
const FIST_SEAL = { delay: 1, per: 0.3, size: 14, burst: 0.3 };
// 鐵砂掌：拳每打中一下疊一層鐵砂，每層每秒掉一拳的 blessVal 倍，time 秒沒再挨拳就全散（每一拳都重算時間）；tick 秒結算一次
const IRON_SAND = { per: 0.04, time: 3, tick: 0.25, grains: 9 };
// 拳勢：連擊 from 以上時走路快 blessVal
const COMBO_STRIDE = { from: 20, per: 0.05, streaks: 3 };
// 鷹爪：拳打完血量剩不到 below 的怪，鷹爪一抓多挨一下（那一拳的 blessVal 倍）。看「打完」：小怪多半一拳就倒，看打之前一局只抓得到幾次
const EAGLE_CLAW = { below: 0.3, per: 0.5, time: 0.35 };
// 頂心肘：身體貼著你（邊緣差 reach 以內）的怪，每 every 秒挨一記肘（一拳的 blessVal 倍）、被頂飛
const ELBOW = { every: 1, reach: 20, per: 2, time: 0.3 };
// 衝拳：每走 walk 秒的路（停下來不歸零），手上蓄起勁，下一拳多挨一下（那一拳的 blessVal 倍）。
// 不用「範圍裡沒有怪滿幾秒」：自動遊玩一整局只蓄到 5 次（怪海裡拳的範圍幾乎一直有怪，百步神拳更是永遠有）
const RUSH_FIST = { walk: 1, per: 1, time: 0.35 };
// 百步神拳（稀有）：拳影射程變 mult 倍
const HUNDRED_STEP = { mult: 3 };
// 寸勁（稀有）：主角的拳不再把怪打飛，勁道全打進牠身體：每拳挨 mult 倍
const INCH_FORCE = { mult: 2, time: 0.3 };
// ---- 硬功補到 14 種：硬功的走法是走進怪群、硬吃（docs/characters.md），新卡掛在「走路、被打、羅漢陣、衝撞」上，單挑首領每張都打得到首領 ----
// 石鎖：身邊甩著 blessVal 個石鎖（半徑 r、每秒轉 spin 弧度），掃到的怪挨一拳的 mult 倍；同一個石鎖每隻怪 cd 秒最多打一次
const STONE_LOCK = { r: 46, spin: 3.2, hit: 14, mult: 0.6, cd: 0.3, size: 20 };
// 開碑手：衝撞撞到的怪裂開，time 秒內挨的每一下多 blessVal（碎甲 exposeMonster，同德魯伊狼咬）
const ARMOR_CRACK = { time: 3, per: 0.1 };
// 佛號：擺出羅漢陣那一刻，陣裡每一隻挨一拳的 blessVal 倍；金色的「南無阿彌陀佛」從陣心推到陣邊
const ARHAT_CHANT = { per: 4, time: 0.7, words: '南無阿彌陀佛' };
// 踏痕：每走 STOMP.step 留一個深腳印（life 秒），踩在上面（r 內）的怪每秒挨一拳的 blessVal 倍，tick 秒結算一次。
// 照走的路留、不靠震腳那張卡：只看這張卡自己（第 11 條）
const FOOT_PIT = { life: 3, r: 26, per: 0.5, tick: 0.25 };
// 舉鼎：連擊每滿 every，舉起一座銅鼎砸向 reach 內血最多的那隻（單挑首領就是首領）：一拳的 blessVal 倍；鼎從 drop 高處 fall 秒落下。
// 不用「遠處打中你時彈回去」（反震）：被遠攻打中太少，自動遊玩一整局只發動 14 次
const CAULDRON = { every: 30, reach: 240, per: 6, drop: 110, fall: 0.35, size: 42, dust: 0.45 };
// 鐵環：每 every 秒朝最近的 blessVal 隻怪（reach 內）各丟一個鐵環，飛 reach 再飛回主角，一路碰到的怪每一程挨一拳的 mult 倍
const IRON_RING = { every: 2, reach: 210, speed: 380, hit: 14, mult: 1, size: 13 };
// 吞勁：被打中一下存一股勁（最多 max 股），下一拳一次吐出：每股多一拳的 blessVal 倍
const SWALLOW = { max: 5, per: 1, time: 0.4 };
// 推山（稀有）：衝撞不把怪撞開，推著往前走（比主角快 speed 倍，才會一直頂在前面被衝撞打）
const PUSH_MOUNTAIN = { speed: 1.15 };
// ---- 輕功補到 14 種：殘影是這一派的身體，新卡讓殘影多做一件事；單挑首領時繞著首領走，殘影就留在首領身邊 ----
// 連影：你和 max 以內每個走路留下的殘影之間連一道勁，碰到的怪每秒挨殘影一拳的 blessVal 倍（tick 秒結算一次）。
// 不連「相鄰兩個殘影」：那條線拖在身後，怪多半從前面撲上來，自動遊玩到第 15 波只打到 15 下；連到主角的線，追你的怪一定會穿過。
// 黏住怪的、被風捲走的殘影也照連：拿掉的話纏影點滿時，靠近怪的殘影全黏走了
const LINKED = { max: 150, half: 8, per: 1, tick: 0.25 };
// 飛葉：走路每留一個殘影，殘影朝 reach 內最近的怪彈出一片竹葉：殘影一拳的 blessVal 倍
const LEAF = { reach: 200, speed: 460, per: 1, size: 12 };
// 疾風：身法走滿、還在走時，每 every 秒朝走的方向颳出一道風刃（飛 len、半寬 half），一路碰到的怪挨殘影一拳的 blessVal 倍
const GUST = { every: 1, len: 240, speed: 520, half: 26, per: 3 };
// 踏影：你走到自己的殘影上（距離 reach）時，那個殘影朝身邊（IMAGE.reach）最近的 hits 隻各打一記重拳：殘影一拳的 blessVal 倍；每個殘影一次
// reach 原本 16：自動遊玩到第 15 波只踩到 14 次（走回頭的路很少剛好踩中），放寬到 30
const IMAGE_STEP = { reach: 30, hits: 3, per: 2, age: 0.4 };
// 步步連環：走路每留一個殘影，連擊 +blessVal
const STEP_COMBO = { per: 1 };
// 纏影：殘影出拳後黏住那一隻，跟著牠走（貼在牠身邊 gap），黏住後多留 blessVal 秒
const STICKY = { per: 0.5, gap: 10 };
// 護影：每 every 秒，靠近你（邊緣差 reach 以內）最近的那隻怪背後（離你那一側 gap）冒出 blessVal 個殘影，馬上出拳。
// 不用「被打中時散出殘影」（散影）：輕功一直在走，自動遊玩一整局只被打中觸發 9 次。
// reach 原本 20（貼身）：一整局 18 次，輕功一直走，怪很少貼上來；50 是追在身後的距離
const GUARD = { every: 1, reach: 50, gap: 14, spread: 0.7 };
// 靜中生影（稀有）：站著不動時，每 every 秒在身邊（r）冒出一個殘影
const STILL_IMAGES = { every: 0.5, r: 54 };
// 風捲殘雲（稀有）：走路留下的殘影化成旋風，朝你走的方向捲出去（每秒 speed），一路碰到的怪各挨一次殘影一拳的 mult 倍
const WIND_SWEEP = { speed: 170, hit: 16, mult: 2 };
// 埋勁：氣功波打中的怪身上埋一道勁（留 time 秒）；牠倒下（誰打倒的都算）、或再被一道波打中時炸開，半徑 r 裡的怪（含牠自己）各挨那道波的 blessVal 倍，挨波炸完再埋一道。
// 只在「再挨一波」才炸的那版，小怪多半第一波就倒，自動遊玩一整局只炸 9 次（首領 33）
const BURIED = { time: 4, r: 56, per: 0.5 };
// 八卦掌：放波時腳下的八卦炸開，半徑 r 裡的怪挨一道（照蓄了幾秒算的）波的 blessVal 倍，被往外震開（跟氣功波推怪同一個速度）。
// 震開是這張的主角：氣功站定蓄氣最怕被圍，原本的解圍卡（氣牆、吐納、聚氣）在 14 種卡裡常抽不到，monk-pool14b 輸的兩局都是被一群近戰圍住咬死。
// r 原本 70：氣功都在離怪有段距離的地方蓄氣，自動遊玩放 91 次波只震到 6 隻；放大到接近波的一半射程
const BAGUA_PALM = { r: 150, per: 0.5, time: 0.4 };
// 分浪：氣功波飛到盡頭，朝左右各偏 angle 弧度分出一道浪（射程 len 倍、寬 width 倍），傷害是原本那道的 blessVal 倍；分出來的不再分、不折返
const SPLIT_WAVE = { angle: 0.9, len: 0.5, width: 0.7, per: 0.3 };
// 八門：蓄氣時每 every 秒，八卦朝八個方向射出氣線（長 len、半寬 half），每一輪轉八分之一個卦位；線上的怪挨一道波的 blessVal 倍。
// len 原本 130：蓄氣時怪多半在更遠的地方，一整局只打到 19 下
const EIGHT_GATES = { every: 1, len: 210, half: 8, per: 0.3, show: 0.3 };
// 留掌：放波的地方留下一隻氣掌，delay 秒後朝怪最多的方向再推一道同樣蓄力的波，傷害是 blessVal 倍
const LINGER_PALM = { delay: 1, per: 0.4, size: 26, lift: 16 };
// 氣雲：每次放波，波打中的第一隻怪身上冒出一團氣雲，順著波的方向慢慢飄（每秒 speed，留 life 秒），雲裡（半徑 r）的怪每秒挨一道波的 blessVal 倍（tick 秒結算一次）。
// 不從主角身上吐：怪離主角遠，雲飄到怪那裡時已經快散了，一整局只打到 16 下
const QI_CLOUD = { speed: 50, life: 3, r: 44, tick: 0.5, per: 0.2 };
// 氣絲：蓄氣時跟最近的 blessVal 隻怪（reach 以內）牽著氣絲，每秒打一道波的 share 倍（tick 秒結算一次）。reach 約等於波的射程（理由同八門）
const QI_THREAD = { reach: 220, share: 0.5, tick: 0.25 };
// 周天（稀有）：氣功波改成往四周平均轟出 count 道（雙掌每級多一道），每道 share 倍痛
const QI_RING = { count: 8, share: 0.5 };
// 御氣（稀有）：氣功波每秒最多轉 turn 弧度，追前方 seek 以內最近、這道波還沒打過的怪
const GUIDED_QI = { turn: 5, seek: 170, trail: 8 };

// ---------- 四個流派：四種走位 ----------
Object.assign(SCHOOLS, {
    external: { name: '外功', icon: 'external', color: '#FFB74D' },
    hardstyle: { name: '硬功', icon: 'hardstyle', color: '#BCAAA4' },
    lightfoot: { name: '輕功', icon: 'lightfoot', color: '#C5E1A5' },
    qigong: { name: '氣功', icon: 'qigong', color: '#80DEEA' },
});
// 身法（輕功）：一直走、走滿 time 秒時殘影傷害 ×(1 + bonus)；一停下來每秒掉 decay 秒的量，很快就散掉
const FLOW = { time: 3, bonus: 1, decay: 4 };
// 風痕：身後幾道速度線，高度分在身體不同位置（imageHeight 的比例），走越久越長
const FLOW_STREAKS = [-0.22, 0.02, 0.26], FLOW_LEN = 56, FLOW_WIDTH = 3.2, FLOW_SAMPLES = 8, FLOW_COLOR = '#F1F8E9', FLOW_EDGE = '#33691E';
Object.assign(BLESSINGS, {
    // 稀有（只從寶棺出）；achvIcon：卡上的圖借成就裡的那張
    unstoppable: { school: 'external', name: '勢如破竹', rare: true, max: 1, achvIcon: 'monk_res_external', desc: () => '打飛的怪撞到別的怪不會停下，把牠們一起捲著往前飛' },
    hundredStep: { school: 'external', name: '百步神拳', rare: true, max: 1, desc: () => `拳影的射程${timesText(HUNDRED_STEP.mult)}，遠遠就能打` },
    inchForce: { school: 'external', name: '寸勁', rare: true, max: 1, desc: () => `拳不再把怪打飛，勁道全打進身體：每拳傷害${timesText(INCH_FORCE.mult)}` },
    immovable: { school: 'hardstyle', name: '不動明王', rare: true, max: 1, desc: () => '站著不動也能衝撞：貼上來的怪整圈被撞開、撞傷' },
    pushMountain: { school: 'hardstyle', name: '推山', rare: true, max: 1, desc: () => '衝撞的怪不會被撞開，被你推著往前走，一路一直挨撞' },
    stillImages: { school: 'lightfoot', name: '靜中生影', rare: true, max: 1, desc: () => '站著不動時，身邊也會一直冒出殘影' },
    windSweep: { school: 'lightfoot', name: '風捲殘雲', rare: true, max: 1, desc: () => '走路留下的殘影化成旋風往前捲，一路打過去' },
    ironShirt: { school: 'hardstyle', name: '鐵布衫', rare: true, max: 1, achvIcon: 'monk_res_hardstyle', desc: () => '被打中也不會斷連擊' },
    snowStep: { school: 'lightfoot', name: '踏雪無痕', rare: true, max: 1, achvIcon: 'monk_res_lightfoot', desc: () => '你每出一拳，每個殘影也跟著出一拳' },
    qiCyclone: { school: 'qigong', name: '氣旋', rare: true, max: 1, achvIcon: 'monk_res_qigong', desc: () => '蓄氣時身邊捲起氣旋，靠近的怪被彈開、受傷' },
    qiRing: { school: 'qigong', name: '周天', rare: true, max: 1, desc: () => '氣功波改成往四面八方一起轟出去，每道只有一半痛' },
    guidedQi: { school: 'qigong', name: '御氣', rare: true, max: 1, desc: () => '氣功波會轉彎，追著前面的怪飛' },
    // ---- 外功：找角度，把怪往怪堆裡打 ----
    heavyFist: { school: 'external', name: '崩拳', max: 7, per: HEAVY_FIST.radiusPer, desc: () => bl('heavyFist') ? '拳影震開的範圍再大一圈，拳影變大' : '拳影打中時震開一圈，圈裡的怪再挨一下',
        totalDesc: () => '拳影打中時震開一圈，圈裡的怪再挨一下' },
    flurry: { school: 'external', name: '連珠拳', max: 5, steps: [2, 4, 6, 8, 10], desc: () => `每次多打出 ${stepUp('flurry')} 記拳影，先打不同的怪` },
    // 餘勁：打倒一隻、拳勁接著打下一隻（外功＝把怪打進怪堆，越打越順）
    fistCarry: { school: 'external', name: '餘勁', max: 7, per: FIST_CARRY.per, desc: b => bl('fistCarry') ? `餘勁多傳 ${b.per} 隻` : `拳影打倒一隻怪不散，飛向下一隻（傳 ${b.per} 隻）`,
        totalDesc: () => `拳影打倒怪後再傳 ${bl('fistCarry')} 隻` },
    pressurePoint: { school: 'external', name: '點穴', max: 6, per: PRESSURE_POINT.slowPer, desc: b => bl('pressurePoint') ? `被點的怪再慢 ${pct(b.per)}` : `拳點中穴道，被打的怪變慢 ${pct(PRESSURE_POINT.slow)}`,
        totalDesc: () => `拳點中的怪變慢 ${pct(pressureSlow())}` },
    sutra: { school: 'external', name: '易筋經', max: 5, per: SUTRA.heal, desc: b => bl('sutra') ? `每次多回 ${pct(b.per)} 血` : `拳每打中 ${SUTRA.every} 下運一次易筋經，回 ${pct(b.per)} 血`,
        totalDesc: () => `拳每打中 ${SUTRA.every} 下回 ${pct(blessVal('sutra'))} 血` },
    // 流星：打飛的怪變成流星砸進怪堆（外功＝把怪往怪堆裡打）
    tigerClaw: { school: 'external', name: '虎爪', max: 6, per: TIGER_CLAW.per, desc: () => bl('tigerClaw') ? '虎爪更痛' : `每出 ${TIGER_CLAW.every} 拳，多抓一記虎爪`,
        totalDesc: () => `每出 ${TIGER_CLAW.every} 拳，多抓一記虎爪` },
    fistSeal: { school: 'external', name: '拳印', max: 6, per: FIST_SEAL.per, desc: () => bl('fistSeal') ? `拳印再痛 ${pct(FIST_SEAL.per)}` : `拳打中的地方留下拳印，${FIST_SEAL.delay} 秒後爆開，再打 ${pct(FIST_SEAL.per)}`,
        totalDesc: () => `拳印 ${FIST_SEAL.delay} 秒後爆開，再打 ${pct(blessVal('fistSeal'))}` },
    ironSand: { school: 'external', name: '鐵砂掌', max: 6, per: IRON_SAND.per, desc: () => bl('ironSand') ? `每層再多掉 ${pct(IRON_SAND.per)}` : `拳打中就沾一層鐵砂，每層每秒掉一拳的 ${pct(IRON_SAND.per)}`,
        totalDesc: () => `每層鐵砂每秒掉一拳的 ${pct(blessVal('ironSand'))}` },
    comboStride: { school: 'external', name: '拳勢', max: 6, per: COMBO_STRIDE.per, desc: () => bl('comboStride') ? `再快 ${pct(COMBO_STRIDE.per)}` : `連擊 ${COMBO_STRIDE.from} 以上時，走路快 ${pct(COMBO_STRIDE.per)}`,
        totalDesc: () => `連擊 ${COMBO_STRIDE.from} 以上時，走路快 ${pct(blessVal('comboStride'))}` },
    eagleClaw: { school: 'external', name: '鷹爪', max: 6, per: EAGLE_CLAW.per, desc: () => bl('eagleClaw') ? '鷹爪更痛' : `拳打完血剩不到 ${pct(EAGLE_CLAW.below)} 的怪，鷹爪再抓一下`,
        totalDesc: () => `拳打完血剩不到 ${pct(EAGLE_CLAW.below)} 的怪，鷹爪再抓一下` },
    elbowStrike: { school: 'external', name: '頂心肘', max: 6, per: ELBOW.per, desc: () => bl('elbowStrike') ? '頂心肘更痛' : '貼著你的怪挨一記頂心肘，被頂飛出去',
        totalDesc: () => `貼著你的怪每${secText(ELBOW.every)}挨一記頂心肘，被頂飛出去` },
    rushFist: { school: 'external', name: '衝拳', max: 6, per: RUSH_FIST.per, desc: () => bl('rushFist') ? '衝拳更痛' : `每走${secText(RUSH_FIST.walk)}的路就蓄起勁，下一拳多打一下`,
        totalDesc: () => `每走${secText(RUSH_FIST.walk)}的路就蓄起勁，下一拳多打一下` },
    meteor: { school: 'external', name: '流星', max: 6, per: METEOR.radiusPer, desc: () => bl('meteor') ? '砸出的範圍再大一圈' : '打飛的怪落地時砸出一圈衝擊',
        totalDesc: () => '打飛的怪落地時砸出一圈衝擊' },
    groundCrack: { school: 'external', name: '裂地', max: 6, per: GROUND_CRACK.countPer, desc: b => bl('groundCrack') ? `多裂 ${b.per} 道地縫` : `拳影每打中 ${GROUND_CRACK.every} 下，被打的怪腳下裂出一道地縫往外竄`,
        totalDesc: () => `拳影每打中 ${GROUND_CRACK.every} 下，裂出 ${crackCount()} 道地縫` },
    // ---- 輕功：一直走，走過的路留下會出拳的殘影 ----
    linkedShadows: { school: 'lightfoot', name: '連影', max: 6, per: LINKED.per, desc: () => bl('linkedShadows') ? '連影更痛' : '你和身後的殘影之間連著一道勁，穿過的怪一直挨打',
        totalDesc: () => '你和身後的殘影之間連著一道勁，穿過的怪一直挨打' },
    flyingLeaf: { school: 'lightfoot', name: '飛葉', max: 6, per: LEAF.per, desc: () => bl('flyingLeaf') ? '竹葉更痛' : '每留下一個殘影，殘影朝最近的怪彈出一片竹葉',
        totalDesc: () => '每留下一個殘影，殘影朝最近的怪彈出一片竹葉' },
    gust: { school: 'lightfoot', name: '疾風', max: 6, per: GUST.per, desc: () => bl('gust') ? '風刃更痛' : `身法走滿後，每${secText(GUST.every)}朝走的方向颳出一道風刃`,
        totalDesc: () => `身法走滿後，每${secText(GUST.every)}朝走的方向颳出一道風刃` },
    imageStep: { school: 'lightfoot', name: '踏影', max: 6, per: IMAGE_STEP.per, desc: () => bl('imageStep') ? '踏影的重拳更痛' : `走回自己的殘影上，那個殘影朝身邊 ${IMAGE_STEP.hits} 隻怪各打一記重拳`,
        totalDesc: () => `走回自己的殘影上，那個殘影朝身邊 ${IMAGE_STEP.hits} 隻怪各打一記重拳` },
    stepCombo: { school: 'lightfoot', name: '步步連環', max: 6, per: STEP_COMBO.per, desc: b => bl('stepCombo') ? `每個殘影再 +${b.per} 連擊` : `每留下一個殘影，連擊 +${b.per}`,
        totalDesc: () => `每留下一個殘影，連擊 +${blessVal('stepCombo')}` },
    stickyShadow: { school: 'lightfoot', name: '纏影', max: 6, per: STICKY.per, desc: () => bl('stickyShadow') ? `黏住的殘影多留${secText(STICKY.per)}` : `殘影出拳就黏住那隻怪跟著牠走，多留${secText(STICKY.per)}`,
        totalDesc: () => `殘影出拳就黏住那隻怪跟著牠走，多留${secText(blessVal('stickyShadow'))}` },
    guardShadow: { school: 'lightfoot', name: '護影', max: 6, per: 1, desc: b => bl('guardShadow') ? `多冒出 ${b.per} 個` : `追到你身邊的怪，每${secText(GUARD.every)}背後冒出一個殘影揍牠`,
        totalDesc: () => `追到你身邊的怪，每${secText(GUARD.every)}背後冒出 ${blessVal('guardShadow')} 個殘影揍牠` },
    moreImages: { school: 'lightfoot', name: '幻影', max: 7, steps: MORE_IMAGES_STEPS, desc: () => `殘影留得更密（間距 -${pct(stepUp('moreImages'))}）`,
        totalDesc: () => `殘影間距 ${Math.round(imageGap())}` },
    imageZen: { school: 'lightfoot', name: '步步生蓮', max: 5, per: IMAGE_ZEN.heal, desc: b => `殘影散去的地方開一朵蓮花，每 ${LOTUS_TEXT_COUNT} 朵替你回 ${pct(b.per * LOTUS_TEXT_COUNT)} 血` },
    imageDash: { school: 'lightfoot', name: '燕子三抄', max: 5, per: IMAGE_DASH.widthPer, desc: () => bl('imageDash') ? '衝回來的殘影掃得更寬' : '殘影消失時衝回你身邊，路上的怪都挨一拳',
        totalDesc: () => '殘影消失時衝回你身邊，路上的怪都挨一拳' },
    // 旋風腿：殘影不只會出拳，隔幾拳掃一圈（輕功＝一直走，殘影排在怪堆裡）
    imageKick: { school: 'lightfoot', name: '旋風腿', max: 7, per: IMAGE_KICK.per, desc: () => bl('imageKick') ? '旋風腿更痛' : `殘影每出 ${IMAGE_KICK.every} 拳，那一下改成旋風腿，踢中身邊一圈的怪`,
        totalDesc: () => `殘影每出 ${IMAGE_KICK.every} 拳，那一下改成旋風腿，踢中身邊一圈的怪` },
    shadowChase: { school: 'lightfoot', name: '追影', max: 6, per: CHASE.everyStep, desc: b => bl('shadowChase') ? `追影快${secText(b.per)}` : `走動時每${secText(CHASE.every)}，畫面裡最遠的追兵旁冒出殘影`,
        totalDesc: () => `走動時每${secText(chaseEvery())}，畫面裡最遠的追兵旁冒出殘影` },
    // 移形換影：殘影一路往怪堆裡換過去（輕功＝一直走，殘影排在怪堆裡）
    imageSwap: { school: 'lightfoot', name: '移形換影', max: 6, per: IMAGE_SWAP.lifePer, desc: () => bl('imageSwap') ? '換出來的殘影留得更久' : '殘影打倒怪時，原地換出一個新殘影',
        totalDesc: () => '殘影打倒怪時，原地換出一個新殘影' },
    flyKick: { school: 'lightfoot', name: '飛踢', max: 6, per: FLY_KICK.countPer, desc: b => bl('flyKick') ? `多踢出 ${b.per} 道腿影` : '殘影散去時，朝最近的怪飛踢出一道腿影',
        totalDesc: () => `殘影散去時飛踢出 ${kickCount()} 道腿影` },
    // ---- 硬功：不用閃，直接走進怪群 ----
    stoneLock: { school: 'hardstyle', name: '石鎖', max: 6, per: 1, desc: b => bl('stoneLock') ? `多甩 ${b.per} 個石鎖` : '身邊甩著一個石鎖，掃到的怪挨一下',
        totalDesc: () => `身邊甩著 ${blessVal('stoneLock')} 個石鎖，掃到的怪挨一下` },
    armorCrack: { school: 'hardstyle', name: '開碑手', max: 6, per: ARMOR_CRACK.per, desc: () => bl('armorCrack') ? `再多痛 ${pct(ARMOR_CRACK.per)}` : `衝撞撞到的怪裂開，${ARMOR_CRACK.time} 秒內挨打多痛 ${pct(ARMOR_CRACK.per)}`,
        totalDesc: () => `衝撞撞到的怪裂開，${ARMOR_CRACK.time} 秒內挨打多痛 ${pct(blessVal('armorCrack'))}` },
    arhatChant: { school: 'hardstyle', name: '佛號', max: 6, per: ARHAT_CHANT.per, desc: () => bl('arhatChant') ? '佛號更痛' : '擺出羅漢陣時唸一聲佛號，陣裡的怪全挨一下',
        totalDesc: () => '擺出羅漢陣時唸一聲佛號，陣裡的怪全挨一下' },
    stompPrint: { school: 'hardstyle', name: '踏痕', max: 6, per: FOOT_PIT.per, desc: () => bl('stompPrint') ? '踏痕更痛' : `每走一段路踩下一個深腳印（留 ${FOOT_PIT.life} 秒），踩在上面的怪一直掉血`,
        totalDesc: () => `每走一段路踩下一個深腳印（留 ${FOOT_PIT.life} 秒），踩在上面的怪一直掉血` },
    liftCauldron: { school: 'hardstyle', name: '舉鼎', max: 6, per: CAULDRON.per, desc: () => bl('liftCauldron') ? '銅鼎更痛' : `連擊每滿 ${CAULDRON.every}，舉起銅鼎砸向附近血最多的怪`,
        totalDesc: () => `連擊每滿 ${CAULDRON.every}，舉起銅鼎砸向附近血最多的怪` },
    ironRing: { school: 'hardstyle', name: '鐵環', max: 6, per: 1, desc: b => bl('ironRing') ? `多丟 ${b.per} 個鐵環` : `每${secText(IRON_RING.every)}丟出一個鐵環，飛出去再飛回來，一路打過去`,
        totalDesc: () => `每${secText(IRON_RING.every)}丟出 ${blessVal('ironRing')} 個鐵環，飛出去再飛回來，一路打過去` },
    swallowForce: { school: 'hardstyle', name: '吞勁', max: 6, per: SWALLOW.per, desc: () => bl('swallowForce') ? '吐出的勁更痛' : `被打中時把勁吞下（最多 ${SWALLOW.max} 股），下一拳一次吐出來`,
        totalDesc: () => `被打中時把勁吞下（最多 ${SWALLOW.max} 股），下一拳一次吐出來` },
    bulldoze: { school: 'hardstyle', name: '鐵牛', max: 7, per: BULLDOZE.reachPer, desc: () => bl('bulldoze') ? '衝撞的範圍再大一圈' : '走進怪群時把擋路的怪撞開、撞傷',
        totalDesc: () => '走進怪群時把擋路的怪撞開、撞傷' },
    goldBell: { school: 'hardstyle', name: '金鐘罩', max: 5, per: 1, desc: b => `身邊多 ${b.per} 口金鐘，擋一次傷害，碎了 ${GOLD_BELL_REGROW} 秒長回來` },
    crushDrop: { school: 'hardstyle', name: '千斤墜', max: 5, per: 1, desc: b => bl('crushDrop') ? `少疊 ${b.per} 塊就砸下` : `衝撞、羅漢陣打中就疊秤砣，${CRUSH.stacks} 塊砸下`,
        totalDesc: () => `衝撞、羅漢陣打中就疊秤砣，${crushStacks()} 塊砸下` },
    // 震腳：走進怪群，每一步都踩在怪堆裡（硬功＝不閃，直接走進去）
    stomp: { school: 'hardstyle', name: '震腳', max: 7, per: STOMP.per, desc: () => bl('stomp') ? '震腳更痛' : '每走一段重重踏一腳，震傷身邊一圈的怪',
        totalDesc: () => '每走一段重重踏一腳，震傷身邊一圈的怪' },
    counter: { school: 'hardstyle', name: '借力', max: 6, per: 1, desc: () => bl('counter') ? '震飛的那一拳更痛' : '打你的怪被震飛，連身後一排都挨一拳',
        totalDesc: () => '打你的怪被震飛，連身後一排都挨一拳' },
    // 行陣：硬功走進怪群，陣跟著走進去
    marchArray: { school: 'hardstyle', name: '行陣', max: 6, per: MARCH_ARRAY.speedPer, desc: b => bl('marchArray') ? `陣跟得快 ${b.per}` : `羅漢陣跟著你走（每秒 ${MARCH_ARRAY.speed}）`,
        totalDesc: () => `羅漢陣跟著你走，每秒 ${marchSpeed()}` },
    vajraPalm: { school: 'hardstyle', name: '金剛掌', max: 6, per: VAJRA_PALM.countPer, desc: b => bl('vajraPalm') ? `多拍下 ${b.per} 隻金剛掌` : `身邊有怪時，每${secText(VAJRA_PALM.every)}拍下一隻金剛掌砸向怪堆`,
        totalDesc: () => `身邊有怪時，每${secText(VAJRA_PALM.every)}拍下 ${palmCount()} 隻金剛掌砸向怪堆` },
    // ---- 氣功：站定蓄氣，一走動轟出去 ----
    qiWidth: { school: 'qigong', name: '排山', max: 7, per: 0.3, desc: b => `氣功波變寬 ${pct(b.per)}` },
    qiCount: { school: 'qigong', name: '雙掌', max: 4, per: 1, desc: b => `多轟出 ${b.per} 道氣功波` },
    qiBreath: { school: 'qigong', name: '吐納', max: 7, per: QI_BREATH.perSec, desc: b => bl('qiBreath') ? `每蓄 1 秒多回 ${pct(b.per)} 血` : `放出氣功波時，每蓄 1 秒回 ${pct(b.per)} 血`,
        totalDesc: () => `放出氣功波時，每蓄 1 秒回 ${pct(blessVal('qiBreath'))} 血` },
    zenCharge: { school: 'qigong', name: '蓄勁', max: 6, per: 1, desc: b => `最多多蓄 ${b.per} 秒的氣，蓄滿的波更粗更痛` },
    // 聚氣：一波打倒一排，下一波馬上蓄好（氣功＝站定蓄氣、一走動轟出去）
    qiGather: { school: 'qigong', name: '聚氣', max: 6, per: QI_GATHER.per, desc: b => bl('qiGather') ? `每 ${QI_GATHER_TEXT_COUNT} 縷真氣多蓄${secText(b.per * QI_GATHER_TEXT_COUNT)}的氣` : `氣功波打倒的怪化成一縷真氣飛回來，每 ${QI_GATHER_TEXT_COUNT} 縷替你蓄${secText(b.per * QI_GATHER_TEXT_COUNT)}的氣`,
        totalDesc: () => `氣功波打倒的怪化成一縷真氣飛回來，每 ${QI_GATHER_TEXT_COUNT} 縷替你蓄${secText(blessVal('qiGather') * QI_GATHER_TEXT_COUNT)}的氣` },
    // 氣牆：一波打過去，那條路就是一道牆（氣功＝站定蓄氣，最怕被圍）
    qiWall: { school: 'qigong', name: '氣牆', max: 6, per: QI_WALL.timePer, desc: b => bl('qiWall') ? `氣牆多留${secText(b.per)}` : `氣功波飛過的路留下氣牆${secText(QI_WALL.time)}，碰到的怪被彈開`,
        totalDesc: () => `氣功波飛過的路留下氣牆${secText(qiWallTime())}，碰到的怪被彈開` },
    qiPearl: { school: 'qigong', name: '氣珠', max: 6, per: QI_PEARL.countPer, desc: b => bl('qiPearl') ? `最多多凝 ${b.per} 顆氣珠` : `蓄氣時凝出氣珠繞著你轉，放波時一起射向怪`,
        totalDesc: () => `蓄氣時凝出氣珠繞著你轉，最多 ${pearlMax()} 顆，放波時一起射向怪` },
    buriedForce: { school: 'qigong', name: '埋勁', max: 6, per: BURIED.per, desc: () => bl('buriedForce') ? '埋勁炸得更痛' : '氣功波在怪身上埋一道勁，牠倒下或再挨一波時炸開' },
    baguaPalm: { school: 'qigong', name: '八卦掌', max: 6, per: BAGUA_PALM.per, desc: () => bl('baguaPalm') ? '八卦炸得更痛' : '放波時腳下的八卦跟著炸開，把周圍的怪震開' },
    splitWave: { school: 'qigong', name: '分浪', max: 6, per: SPLIT_WAVE.per, desc: () => bl('splitWave') ? '分出的浪更痛' : '氣功波飛到盡頭，往左右各分出一道浪' },
    eightGates: { school: 'qigong', name: '八門', max: 6, per: EIGHT_GATES.per, desc: () => bl('eightGates') ? '氣線更痛' : `蓄氣時每${secText(EIGHT_GATES.every)}，八卦朝八個方向射出氣線` },
    lingeringPalm: { school: 'qigong', name: '留掌', max: 6, per: LINGER_PALM.per, desc: () => bl('lingeringPalm') ? '留下的掌更痛' : `放波的地方留下一隻氣掌，過${secText(LINGER_PALM.delay)}再推一道波` },
    qiCloud: { school: 'qigong', name: '氣雲', max: 6, per: QI_CLOUD.per, desc: () => bl('qiCloud') ? '氣雲更痛' : '放波打中的第一隻怪身上冒出氣雲，雲裡的怪一直挨打' },
    qiThread: { school: 'qigong', name: '氣絲', max: 6, per: 1, desc: b => bl('qiThread') ? `多牽 ${b.per} 條` : '蓄氣時跟最近的怪牽一條氣絲，一直打牠',
        totalDesc: () => `蓄氣時跟最近的 ${blessVal('qiThread')} 隻怪牽著氣絲，一直打牠們` },
    // ---- 傳說 ----
    dragonFist: { school: 'external', name: '龍拳', legendary: true, max: 1, per: DRAGON.every, desc: b => `每 ${b.per} 拳放出一條金龍往前衝，路上的怪全被打飛` },
    // 沒有手下的職業突然來一群助陣：打法整個變掉
    thirteenMonks: { school: 'external', name: '十三棍僧', legendary: true, max: 1, per: STAFF_MONKS, desc: b => `每段怪海開始時 ${b.per} 名棍僧助陣 ${STAFF_MONK_TIME} 秒` },
    shadowClones: { school: 'lightfoot', name: '無影分身', legendary: true, max: 1, per: CLONES.count, desc: b => `${b.per} 個分身一直跟在你身後出拳` },
    // 金剛怒目：被打斷是武僧最大的懲罰，硬功把它變成反擊——疊得越高，斷的那一下炸得越大
    vajraWrath: { school: 'hardstyle', name: '金剛怒目', legendary: true, max: 1, per: VAJRA_MIN_COMBO, desc: b => `連擊 ${b.per} 以上被打斷時炸出震波，斷掉的連擊越多炸得越大` },
    diamondBody: { school: 'hardstyle', name: '不壞金身', legendary: true, max: 1, per: DIAMOND.heal, desc: b => `倒下時化成金身 ${DIAMOND.time} 秒無敵，站起來回 ${pct(b.per)} 血（每段怪海一次）` },
    // 回龍勁：同一排怪挨兩次，站位要讓怪排在你和波的路線上
    returningQi: { school: 'qigong', name: '回龍勁', legendary: true, max: 1, per: 1, desc: () => '氣功波飛到盡頭會折返，回程再打一次' },
    qiBurst: { school: 'qigong', name: '爆勁', legendary: true, max: 1, per: QI_BURST_SHARE, desc: () => '氣功波飛到盡頭炸開，炸傷周圍的怪' },
    // 千手：拳影一次打一隻，千手一口氣全打出去；單挑首領時三十拳全打在牠身上
    thousandHands: { school: 'external', name: '千手', legendary: true, max: 1, per: HANDS.count, desc: b => `每${secText(HANDS.every)}身後現出千手法相，一口氣打出 ${b.per} 記拳影，分給身邊的怪` },
    // 擒拿手：連擊疊得越快抓得越勤；摔出去的怪去撞怪堆（外功＝把怪往怪堆裡打），首領摔不動就吃那一下
    grabThrow: { school: 'external', name: '擒拿手', legendary: true, max: 1, per: GRAB.every, desc: b => `連擊每過 ${b.per} 下，一隻金色大手抓住你正在打的那隻，往怪最多的地方摔過去` },
    // 銅人：硬功不閃，挨打越多，身邊站的銅人越多
    bronzeMen: { school: 'hardstyle', name: '銅人', legendary: true, max: 1, per: BRONZE.hits, desc: b => `每被打中 ${b.per} 下，原地立起一尊銅人，站${secText(BRONZE.life)}替你出拳` },
    // 羅漢下山：陣放完不是就散了，十八羅漢各自衝出去
    arhatCharge: { school: 'hardstyle', name: '羅漢下山', legendary: true, max: 1, per: MONK.arhats.count, desc: b => `羅漢陣散的時候，${b.per} 尊羅漢各自衝向一隻怪，一路撞過去` },
    // 萬影歸一：輕功一直走，這張讓「停下來」變成收招
    converge: { school: 'lightfoot', name: '萬影歸一', legendary: true, max: 1, per: 1, desc: () => '身法走滿後一停下，所有殘影一齊撲向身邊最壯的那隻怪' },
    reedCross: { school: 'lightfoot', name: '一葦渡江', legendary: true, max: 1, per: 1, desc: () => '身法走滿時踩著一葉蘆葦，走過的路掀起浪頭，把路邊的怪往外打開' },
    // 伏影：追著你跑的怪（包括首領）一路踩到你留下的殘影
    ambushImage: { school: 'lightfoot', name: '伏影', legendary: true, max: 1, per: 1, desc: () => '怪撞上殘影時，殘影炸開震傷一圈' },
    // 一指禪：氣功站著蓄氣時本來什麼都不做，這張讓蓄氣的時候也在打
    oneFinger: { school: 'qigong', name: '一指禪', legendary: true, max: 1, per: FINGER.every, desc: b => `蓄氣時每${secText(b.per)}一指點向最近的怪，氣蓄得越多指力越重` },
    buddhaLight: { school: 'qigong', name: '佛光', legendary: true, max: 1, per: 1, desc: () => '蓄滿氣放波時，天上照下一道佛光，罩住怪最多的地方一直打' },
    // ---- 雙流派傳說：把兩種走位接起來 ----
    shadowFist: { school: DUO_SCHOOL, duo: ['external', 'lightfoot'], name: '如影隨形', legendary: true, max: 1, per: 1, desc: () => '殘影的拳也會把怪打飛' },
    ironShoulder: { school: DUO_SCHOOL, duo: ['hardstyle', 'external'], name: '鐵山靠', legendary: true, max: 1, per: 1, desc: () => '衝撞撞開的怪也算被打飛，會去撞別的怪' },
    bellQi: { school: DUO_SCHOOL, duo: ['hardstyle', 'qigong'], name: '金鐘氣場', legendary: true, max: 1, per: BELL_QI.power, desc: () => '衝撞撞開怪時，順勢轟出一道小氣功波' },
});

Object.assign(UNIT_TYPES, {
    StaffMonk: { cfg: () => CONFIG.staffMonk, Cls: () => StaffMonk, name: '棍僧', img: 'staff_monk.webp' },
});

CLASSES.monk = {
    name: '武僧', title: '少林拳師', portrait: 'monk.webp', tagline: '沒有手下，連擊就是一切',
    // unlockOld：已經沒有的舊解鎖條件（連殺 1000），舊存檔靠它解鎖的照樣算數
    unlock: 'wave40', unlockOld: 'streak1000',
    // 成長全看卡片（同亡靈法師）：主角升級不加數值、招式不跟著波數長，每張卡只強化卡上寫的東西。
    // 沒有兵：四個流派都是主角自己的招式，各是一張招式卡（硬功的是大招），之後每張卡加一個看得見的效果
    cardGrowth: true,
    cards: [], schools: ['external', 'hardstyle', 'lightfoot', 'qigong', 'soul'], ultSchool: 'hardstyle',
    schoolLearn: {
        external: { name: '擊飛', icon: 'knockFly', text: '拳影把怪打飛，飛出去的怪撞到別的怪一起受傷' },
        lightfoot: { name: '殘影', icon: 'afterimage', text: '走動時留下殘影，殘影會對身邊的怪出拳；一直走越久殘影越痛，停下就散掉' },
        qigong: { name: '氣功波', icon: 'qiWave', text: '站著不動就蓄氣，一走動就朝怪最多的方向轟出去，把怪推開' },
    },
    metaUpgrades: {
        evade: { icon: 'evade', name: '閃避率', max: 5, per: 0.02, costBase: 30, desc: m => `${pct(m.per)} 機率閃過攻擊`, total: (m, lv) => `${pct(m.per * lv)}` },
        comboCap: { icon: 'comboCap', name: '連擊加成上限', max: 5, per: 0.1, costBase: 30, desc: m => `連擊加成上限 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
        zenHeal: { icon: 'zenHeal', name: '入定回血', max: 4, per: 0.15, costBase: 25, desc: m => `入定回血 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
        // 解鎖傳說（unlock）：最破格的幾張要買了才會出現在卡池（同亡靈法師）
        unlockShadowClones: { icon: 'shadowClones', name: '無影分身', unlock: 'shadowClones', max: 1, per: 1, costBase: 200, desc: () => '傳說「無影分身」加入卡池' },
        unlockDiamondBody: { icon: 'diamondBody', name: '不壞金身', unlock: 'diamondBody', max: 1, per: 1, costBase: 150, desc: () => '傳說「不壞金身」加入卡池' },
        unlockThirteenMonks: { icon: 'thirteenMonks', name: '十三棍僧', unlock: 'thirteenMonks', max: 1, per: 1, costBase: 150, desc: () => '傳說「十三棍僧」加入卡池' },
    },
    hero: { imageName: 'monk', baseHealth: MONK.baseHealth, moveSpeed: MONK.moveSpeed, mightPer: 1.4, strikeBase: MONK.fist.damage },
    attack: (p, dt) => monkPunch(p, dt),
    heroSpeedMult: () => (bl('comboStride') && monkState().combo >= COMBO_STRIDE.from ? 1 + blessVal('comboStride') : 1),
    update: (dt) => monkUpdate(dt),
    reset: () => { gameState.monk = newMonkState(); },
    onWaveStart: () => {
        const k = monkState();
        k.waveHit = false;
        k.diamondUsed = false;
        if (bl('thirteenMonks')) for (let i = 0; i < STAFF_MONKS; i++) {
            const a = i / STAFF_MONKS * Math.PI * 2, p = gameState.player;
            gameState.summons.push(new StaffMonk(p.pos.x + Math.cos(a) * 50, p.pos.y + Math.sin(a) * 50, 0, p));
            gameState.units.StaffMonk.count++;
        }
    },
    onWaveEnd: () => { if (gameState.currentWave >= MONK_ACHV.cleanWave && !monkState().waveHit) gameState.run.flags.monkClean = true; },
    blockHeroHit: () => blockWithGoldBell(),
    // 保命綁走法：氣功的吐納（放波時照蓄了幾秒回血）、硬功的金鐘；局外的閃避率人人有。
    // 原本天生受傷 ×0.75、8% 閃避、拳拳吸血，不管怎麼選都有，亂選武僧撐到後期跟專心選差不多（局外點滿亂選 4～6/12）
    heroDamageTakenMult: () => {
        const k = monkState(), p = gameState.player;
        if (inArhats(k, p) || k.diamondT > 0) return 0;
        if (Math.random() < classMeta('evade')) {
            spawnFloatText(p.pos.x, p.pos.y - 30, '閃', '#E0F7FA', 12, 0.5);
            gameState.visualEffects.push(new DodgeEffect(p));
            return 0;
        }
        return 1;
    },
    // 被打中：連擊歸零（鐵布衫撐得住）、入定被打斷、借力把打你的怪震飛
    onHeroHurt: (lostFrac, source) => {
        const k = monkState(), p = gameState.player;
        k.waveHit = true;
        k.zenT = 0; k.stillT = 0;
        if (bl('bronzeMen')) bronzeHit(k, p);
        if (bl('ironShirt')) { if (k.combo >= 10) ironSkinHold(p); }
        else {
            if (bl('vajraWrath') && k.combo >= VAJRA_MIN_COMBO) vajraBlast(k.combo);
            else if (k.combo >= 20) spawnFloatText(p.pos.x, p.pos.y - 40, '斷', '#90A4AE', 14, 0.7);
            k.combo = 0;
        }
        if (bl('counter') && source && source.isAlive && source.pos && distanceSq(source.pos, p.pos) <= COUNTER.reach * COUNTER.reach) counterStrike(source);
        if (bl('swallowForce')) k.swallow = Math.min(SWALLOW.max, k.swallow + 1);
    },
    preventDeath: () => {
        const k = monkState(), p = gameState.player;
        if (!bl('diamondBody') || k.diamondUsed) return false;
        k.diamondUsed = true;
        k.diamondT = DIAMOND.time;
        p.currentHealth = Math.max(1, Math.round(p.maxHealth * DIAMOND.heal));
        spawnFloatText(p.pos.x, p.pos.y - 46, '不壞金身', DIAMOND.gold, 20, 1.6, 'diamondBody');
        spawnParticles(p.pos.x, p.pos.y, DIAMOND.gold, 40, 200, 0.8, 3);
        addShake(8);
        Sfx.play('victory');
        return true;
    },
    onBossKill: (b) => { if (b.lastQiHit) gameState.run.flags.monkQiBoss = true; },
    // 戰場遺跡：靈泉變成禪修之地（站在裡面入定效果加倍，見 updateZen）；戰鼓祭壇給連擊 +50
    onRelic: (r) => {
        if (r.kind !== 'altar') return false;
        const p = gameState.player;
        addCombo(ALTAR_COMBO);
        spawnFloatText(p.pos.x, p.pos.y - 34, `連擊 +${ALTAR_COMBO}`, '#FFB74D', 18, 1.2, 'external');
        addShake(5);
        Sfx.play('nova');
        return true;
    },
    drawGround: (ctx) => drawMonkGround(ctx),
    drawHeroUnder: (ctx, p) => drawMonkUnder(ctx, p),
    drawHeroOver: (ctx, p) => drawMonkOver(ctx, p),
    drawHero: (ctx, p) => drawMonkHud(ctx, p),
    drawWorld: (ctx) => drawMonkWorld(ctx),
    // 金鐘也要記：首領戰打完還原成進場前（core-design 第 10 條），reset() 會把金鐘清空
    saveExtra: () => { const k = monkState(); return { combo: k.combo, bells: k.bells, bellMax: k.bellMax, bellGrow: k.bellGrow }; },
    loadExtra: (data) => { const k = monkState(); k.combo = data.combo || 0; k.bells = data.bells || 0; k.bellMax = data.bellMax || 0; k.bellGrow = data.bellGrow || []; },
    achv: {
        win: '少林方丈', speed: ['腳踏實地', '健步如飛', '一日千里'],
        feats: [
            ['combo', '千錘百鍊', `連擊 ${MONK_ACHV.combo}`, 50, () => monkState().bestCombo >= MONK_ACHV.combo],
            ['clean', '片葉不沾身', `第 ${stageOf(MONK_ACHV.cleanWave + 1)} 波以後，一整段怪海沒被打中`, 50, () => !!gameState.run.flags.monkClean],
            ['zen', '面壁', `入定滿 ${MONK_ACHV.zen} 秒`, 30, () => monkState().bestZen >= MONK_ACHV.zen],
            ['arhats', '羅漢降世', `一次十八羅漢陣打倒 ${MONK_ACHV.arhatKills} 隻`, 50, () => gameState.run.novaBest >= MONK_ACHV.arhatKills],
            ['qiBoss', '氣貫長虹', '用氣功波打倒首領', 40, () => !!gameState.run.flags.monkQiBoss],
        ],
    },
    ultimate: {
        name: '羅漢陣', icon: 'arhats', hint: '十八羅漢陣：陣裡的怪挨打，圍得越多每拳越痛；你站在陣裡無敵',
        use: () => useArhats(),
    },
};

// ---------- 狀態 ----------
// combo：目前連擊；stillT：站著不動、沒被打多久；zenT：入定了多久；charge：蓄了幾秒的氣（氣功）；bells：手上幾口金鐘；bellGrow：每口正在長回來的金鐘長了幾秒
// fists：飛行中的拳影；flying：被打飛、還在飛的怪；images：殘影；dashes：衝回來的殘影；trail：主角走過的路（分身照著走）
function newMonkState() {
    return { combo: 0, bestCombo: 0, sutraHits: 0, punchT: 0, punches: 0, stillT: 0, zenT: 0, bestZen: 0, charge: 0, chargeT: 0, swirlT: 0, bells: 0, bellMax: 0, bellGrow: [], bellQiT: 0,
        arhatT: 0, arhatTick: 0, arhatKills: 0, arhatPos: null, diamondT: 0, diamondUsed: false, waveHit: false,
        cracks: [], crackN: 0, kicks: [], palms: [], palmT: 0, pearls: [],
        seals: [], sanded: [], sandT: 0, rushT: 0, rushReady: false, elbowT: 0,
        leaves: [], gusts: [], gustT: 0, linkT: 0, stillImageT: 0, guardT: 0,
        buried: new Set(), lingers: [], clouds: [], cloudPower: 0, gateT: 0, gateA: 0, threadT: 0, threads: [],
        lockHits: [], cracked: [], prints: [], printT: 0, printDist: 0, cauldrons: [], cauldronN: 0, rings: [], ringT: 0, swallow: 0,
        fists: [], flying: [], points: [], walls: [], crushed: new Set(), images: [], imageDist: 0, stompDist: 0, qiWisps: [], qiBank: 0, dashes: [], trail: [], clones: [], waves: [], dragons: [], bullHit: new WeakMap(), chaseT: 0, bullT: 0, ironT: 0, flowT: 0,
        moving: false, moveDir: { x: 1, y: 0 }, lastX: null, lastY: null,
        handsT: 0, bronzeN: 0, bronze: [], descents: [], converging: [], crests: [], crestT: 0, fingerT: 0, lights: [] };
}
function monkState() { return gameState.monk || (gameState.monk = newMonkState()); }
function comboMult() {
    const k = monkState();
    return 1 + Math.min(MONK.comboMax + classMeta('comboCap'), Math.floor(k.combo / 10) * MONK.comboStep);
}
// fist：這幾下是外功的拳打中（拳、打飛的怪撞到的、龍拳）。易筋經只數這種：卡面寫「拳每打中」，
// 硬功震腳、輕功殘影、氣功波、祭壇送的連擊都不算（docs/balance.md 第七節第 11、20 條）
function addCombo(n, fist = false) {
    const k = monkState();
    k.combo += n;
    k.bestCombo = Math.max(k.bestCombo, k.combo);
    if (bl('grabThrow') && Math.floor((k.combo - n) / GRAB.every) < Math.floor(k.combo / GRAB.every)) k.grabReady = true;
    if (bl('liftCauldron')) k.cauldronN += Math.floor(k.combo / CAULDRON.every) - Math.floor((k.combo - n) / CAULDRON.every);
    if (bl('sutra') && fist) { k.sutraHits += n; if (k.sutraHits >= SUTRA.every) { k.sutraHits -= SUTRA.every; runSutra(gameState.player); } }
}
// 各流派的核心數字
function fistDamage() { return heroStrike(MONK.fist.damage); }
function flow() { return monkState().flowT / FLOW.time; }
function fistRange() { return MONK.fist.range * (bl('hundredStep') ? HUNDRED_STEP.mult : 1); }
function fistScale() { return (1 + Math.min(FIST_COMBO_MAX, monkState().combo / FIST_COMBO_STEP * 0.1)) * (1 + HEAVY_FIST.scale * bl('heavyFist')); }
function heavyFistRadius() { return HEAVY_FIST.radius + HEAVY_FIST.radiusPer * Math.max(0, bl('heavyFist') - 1); }
function imageDamage() { return IMAGE.damage * (1 + FLOW.bonus * flow()); }
function imageLife() { return IMAGE.life; }
function imageGap() { return IMAGE.gap * (1 - blessVal('moreImages')); }
function swapLife() { return IMAGE_SWAP.life + IMAGE_SWAP.lifePer * Math.max(0, bl('imageSwap') - 1); }
function meteorRadius() { return METEOR.radius + METEOR.radiusPer * Math.max(0, bl('meteor') - 1); }
function marchSpeed() { return MARCH_ARRAY.speed + MARCH_ARRAY.speedPer * Math.max(0, bl('marchArray') - 1); }
function qiWallTime() { return QI_WALL.time + QI_WALL.timePer * Math.max(0, bl('qiWall') - 1); }
function imageInterval() { return IMAGE.interval; }
function chaseEvery() { return CHASE.every - CHASE.everyStep * Math.max(0, bl('shadowChase') - 1); }
function dashWidth() { return IMAGE_DASH.width + IMAGE_DASH.widthPer * Math.max(0, bl('imageDash') - 1); }
function bulldozeReach() { return BULLDOZE.reach + BULLDOZE.reachPer * Math.max(0, bl('bulldoze') - 1); }
function crushStacks() { return CRUSH.stacks - Math.max(0, bl('crushDrop') - 1); }
function counterMult() { return COUNTER.base + Math.max(0, bl('counter') - 1); }
function chargeMax() { return CHARGE.max + blessVal('zenCharge'); }
function qiDamage() { return QI.damage; }
function qiLength() { return QI.length; }
function isBoss(m) { return m instanceof BossMonster; }

// ---------- 每格 ----------
function monkUpdate(dt) {
    const k = monkState(), p = gameState.player;
    if (!p) return;
    const mv = getMoveVector(), moving = Math.hypot(mv.x, mv.y) > 0.1;
    // 萬影歸一看「這一格剛停下、停下前身法是滿的」
    const wasMoving = k.moving, wasFull = k.flowT >= FLOW.time;
    if (moving) { const d = Math.hypot(mv.x, mv.y); k.moveDir = { x: mv.x / d, y: mv.y / d }; }
    k.moving = moving;
    k.diamondT = Math.max(0, k.diamondT - dt);
    k.bullT = Math.max(0, k.bullT - dt);
    k.ironT = Math.max(0, k.ironT - dt);
    k.bellQiT = Math.max(0, k.bellQiT - dt);
    // 金身：主角整個鍍金
    const gold = k.diamondT > 0 ? DIAMOND.gold : null;
    if (p.tint !== gold) { p.tint = gold; p.tintStrength = 0.65; }
    k.moving = moving;
    if (schoolLearned('lightfoot')) k.flowT = moving ? Math.min(FLOW.time, k.flowT + dt) : Math.max(0, k.flowT - FLOW.decay * dt);
    updateZen(dt, p, moving);
    updateCharge(dt, p, moving);
    updateGoldBells(dt);
    updateArhats(dt);
    updateFists(dt);
    updateExternalExtras(dt, p, k);
    updateFlying(dt);
    updateDragons(dt);
    updateImages(dt, p);
    if (bl('converge') && wasMoving && !moving && wasFull) converge(k, p);
    if (k.converging.length) updateConverging(dt, k);
    if (bl('ambushImage')) ambushImages(k);
    if (bl('reedCross')) updateReed(dt, k, p);
    if (k.crests.length) updateCrests(dt, k);
    updateClones(dt, p);
    if (bl('thousandHands')) updateThousandHands(dt, p, k);
    if (k.bronze.length) updateBronze(dt, k);
    if (k.descents.length) updateDescents(dt, k);
    if (k.lights.length) updateLights(dt, k);
    updateBulldoze(p, moving);
    updateStomp(p);
    updateHardExtras(dt, p, k);
    // 頭上掛東西的清單在這裡收（不在畫面函式裡收：自動遊玩快轉時不畫畫面，死掉的怪會一直留在清單裡）
    if (k.points.length) k.points = k.points.filter(m => m.isAlive && m.pointedUntil > worldTime);
    for (const m of k.crushed) if (!m.isAlive || !m.crushN) k.crushed.delete(m);
    updateQiWaves(dt);
    updateQiExtras(dt, k);
    updateQiWalls(dt);
    updateQiWisps(dt, p);
    if (k.cracks.length) updateCracks(dt);
    if (k.kicks.length) updateFlyKicks(dt);
    if (bl('vajraPalm')) updateVajraPalms(dt, p);
    if (k.palms.length) updatePalmFx(dt);
    if (k.pearls.length) updatePearls(dt);
    k.lastX = p.pos.x; k.lastY = p.pos.y;
}

// ---------- 裂地（外功）：拳影打中幾下，被打的怪腳下裂出地縫往外竄 ----------
function groundCrack(m, dmg) {
    const G = GROUND_CRACK, n = crackCount(), a0 = Math.random() * Math.PI * 2, o = { x: m.pos.x, y: m.pos.y };
    for (let i = 0; i < n; i++) {
        const a = a0 + i / n * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
        // 鋸齒折線：每一節往兩側偏一點，頭尾在中線上；中間岔出一小道支縫
        const pts = [];
        for (let j = 0; j <= G.segs; j++) {
            const t = j / G.segs, off = j === 0 || j === G.segs ? 0 : (Math.random() * 2 - 1) * G.jag;
            pts.push({ x: o.x + ux * G.len * t - uy * off, y: o.y + uy * G.len * t + ux * off });
        }
        const fj = 2 + Math.floor(Math.random() * (G.segs - 3)), fa = a + (Math.random() < 0.5 ? -1 : 1) * 0.7, fl = G.len * 0.28;
        const fork = [pts[fj], { x: pts[fj].x + Math.cos(fa) * fl * 0.55 + (Math.random() - 0.5) * 6, y: pts[fj].y + Math.sin(fa) * fl * 0.55 }, { x: pts[fj].x + Math.cos(fa) * fl, y: pts[fj].y + Math.sin(fa) * fl }];
        const c = { x: o.x + ux * G.len / 2, y: o.y + uy * G.len / 2 };
        monsterGrid.forEachTouching(c, G.len / 2 + G.hitW, t => {
            if (t.isAlive && touchesBand(o, ux, uy, G.len, G.hitW, t)) t.takeDamage(dmg * G.share);
        });
        monkState().cracks.push({ pts, fork, fj, age: 0, rocks: Array.from({ length: G.rocks }, (_, r) => ({ at: (r + 1) / (G.rocks + 1), side: Math.random() < 0.5 ? -1 : 1, spin: Math.random() * 6 })) });
    }
    if (inView(o)) spawnParticles(o.x, o.y, G.rock, 6, 70, 0.35, 2.4);
}
function updateCracks(dt) {
    const k = monkState(), G = GROUND_CRACK, end = G.grow + G.hold + G.fade;
    for (let i = k.cracks.length - 1; i >= 0; i--) if ((k.cracks[i].age += dt) >= end) k.cracks.splice(i, 1);
}
// 地縫的樣子：一道往外竄的鋸齒裂口 —— 外層深褐的裂唇、中間透出金橘的光、最裡面一條白芯，越往尾端越細；
// 中間岔出一小道支縫；裂口竄過的地方蹦起幾塊碎石（上緣亮、深色描邊），裂口起點一團金光
function drawCrack(ctx, c) {
    const G = GROUND_CRACK, pts = c.pts, grow = Math.min(1, c.age / G.grow), end = G.grow + G.hold;
    if (!inView(pts[0]) && !inView(pts[G.segs])) return;
    const alpha = c.age < end ? 1 : Math.max(0, 1 - (c.age - end) / G.fade), front = grow * G.segs;
    ctx.save();
    ctx.globalAlpha = alpha * 0.8 * (1 - grow * 0.5);
    ctx.drawImage(getGlowSprite(G.glow), pts[0].x - 20, pts[0].y - 20, 40, 40);
    ctx.globalAlpha = alpha; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const seg = (a, b, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
    // 一道淡淡的地面陰影、深褐寬裂口、裡面窄窄透出的金光、最裡一條白芯：讀起來是「地裂開、裡面在發光」，不是一道閃電
    for (const [col, w0] of [[G.shade, 15], [G.lip, 9], [G.glow, 3.4], [G.core, 1.2]]) {
        ctx.strokeStyle = col;
        for (let j = 0; j < Math.ceil(front); j++) {
            const f = Math.min(1, front - j), a = pts[j], b = { x: a.x + (pts[j + 1].x - a.x) * f, y: a.y + (pts[j + 1].y - a.y) * f };
            seg(a, b, Math.max(0.8, w0 * (1 - j / G.segs * 0.65)));
        }
        if (front > c.fj + 0.5) for (let j = 0; j < 2; j++) seg(c.fork[j], c.fork[j + 1], Math.max(0.6, w0 * 0.45 * (1 - j * 0.4)));
    }
    // 碎石：裂口竄過那一點時蹦起來、落回去
    for (const r of c.rocks) {
        const ph = (c.age - r.at * G.grow) / (G.grow + G.hold);
        if (ph < 0 || ph > 1) continue;
        const j = Math.min(G.segs - 1, Math.floor(r.at * G.segs)), f = r.at * G.segs - j, a = pts[j], b = pts[j + 1];
        const x = a.x + (b.x - a.x) * f + r.side * 6 * ph, y = a.y + (b.y - a.y) * f - Math.sin(ph * Math.PI) * 14;
        ctx.save(); ctx.translate(x, y); ctx.rotate(r.spin + ph * 5);
        ctx.fillStyle = G.rock; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-3.5, -1.5); ctx.lineTo(-0.5, -3.5); ctx.lineTo(3.5, -1); ctx.lineTo(2.5, 2.5); ctx.lineTo(-2.5, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = G.rockLight; ctx.beginPath(); ctx.moveTo(-2.5, -1.4); ctx.lineTo(-0.5, -2.6); ctx.lineTo(2, -0.9); ctx.closePath(); ctx.fill();
        ctx.restore();
    }
    ctx.restore();
}

// ---------- 飛踢（輕功）：殘影散去時朝最近的怪飛踢出腿影 ----------
function flyKicks(im) {
    const n = kickCount(), list = nearestMonsters(im.pos, FLY_KICK.reach, n);
    if (!list.length) return;
    const dmg = imageDamage() * FLY_KICK.share;
    for (let i = 0; i < n; i++) {
        const t = list[i % list.length];
        monkState().kicks.push({ x: im.pos.x, y: im.pos.y - 6, t, tx: t.pos.x, ty: t.pos.y, a: Math.atan2(t.pos.y - im.pos.y, t.pos.x - im.pos.x), dmg, trail: [] });
    }
}
function updateFlyKicks(dt) {
    const k = monkState(), F = FLY_KICK;
    for (let i = k.kicks.length - 1; i >= 0; i--) {
        const q = k.kicks[i];
        if (q.t.isAlive) { q.tx = q.t.pos.x; q.ty = q.t.pos.y; }
        const dx = q.tx - q.x, dy = q.ty - q.y, d = Math.hypot(dx, dy), step = F.speed * dt;
        q.a = Math.atan2(dy, dx);
        q.trail.unshift({ x: q.x, y: q.y });
        if (q.trail.length > F.trail) q.trail.pop();
        if (d > step + (q.t.isAlive ? q.t.radius : 0)) { q.x += dx / d * step; q.y += dy / d * step; continue; }
        k.kicks.splice(i, 1);
        if (q.t.isAlive) q.t.takeDamage(q.dmg);
        if (inView(q)) gameState.visualEffects.push(new KickImpactEffect({ x: q.tx, y: q.ty }, q.a));
    }
}
// 腿影（同圖示 flyKick）：一條往前蹬直的竹青褲管（深色描邊、上緣一道亮邊）、白色綁腿、往上翹的布鞋、深綠鞋底；
// 身後一道寬寬的、越來越淡的竹青風（不畫細線：細白線拖在後面會看成針筒）和一團青光
function drawFlyKick(ctx, q) {
    const F = FLY_KICK, s = F.size / 24;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < q.trail.length; i++) {
        const t = q.trail[i], n = q.trail[i - 1] || q, k = 1 - i / F.trail;
        ctx.globalAlpha = 0.35 * k; ctx.strokeStyle = F.color; ctx.lineWidth = 12 * s * k + 2;
        ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(t.x, t.y); ctx.stroke();
    }
    ctx.globalAlpha = 0.6;
    ctx.drawImage(getGlowSprite(F.color), q.x - 20 * s, q.y - 20 * s, 40 * s, 40 * s);
    ctx.globalAlpha = 0.95;
    ctx.translate(q.x, q.y); ctx.rotate(q.a); ctx.scale(s, s);
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
    // 褲管：後寬前窄
    ctx.fillStyle = F.color;
    ctx.beginPath(); ctx.moveTo(-22, -7); ctx.lineTo(0, -5); ctx.lineTo(0, 5); ctx.lineTo(-22, 8); ctx.quadraticCurveTo(-25.5, 0.5, -22, -7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = F.light; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-20, -4); ctx.lineTo(-2, -2.8); ctx.stroke();
    // 綁腿
    ctx.fillStyle = F.light; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(4.5, -4.5); ctx.lineTo(4.5, 4.5); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(2.2, -4.8); ctx.lineTo(2.2, 4.8); ctx.stroke();
    // 布鞋：腳背往上翹，鞋底朝前
    ctx.fillStyle = F.shoe; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(4.5, -4.5); ctx.quadraticCurveTo(7, -11, 12, -10.5); ctx.quadraticCurveTo(14.5, -10, 14.5, -6); ctx.lineTo(14.5, 5); ctx.lineTo(4.5, 4.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = F.deep;
    ctx.beginPath(); ctx.moveTo(12, -9.5); ctx.lineTo(14.5, -6); ctx.lineTo(14.5, 5); ctx.lineTo(12, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
}
// 腿影踢中：一彎往踢的方向張開的白弧（腳背掃過的那一下）和幾點竹青的碎光
class KickImpactEffect extends TimedEffect {
    constructor(pos, a) { super(pos, 0.25); this.a = a; spawnParticles(pos.x, pos.y, FLY_KICK.color, 5, 60, 0.3, 2); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, r = 8 + 12 * k;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [col, lw] of [[SHAPE_OUTLINE, 5], [FLY_KICK.light, 2.6]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw * (1 - k * 0.5);
            ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, this.a - 1.1, this.a + 1.1); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 金剛掌（硬功）：身邊有怪時，天上拍下金色巨掌 ----------
function updateVajraPalms(dt, p) {
    const k = monkState(), V = VAJRA_PALM;
    if ((k.palmT -= dt) > 0 || gameState.betweenWaves || !monsterGrid.anyWithin(p.pos, V.near)) return;
    k.palmT = V.every;
    const dmg = BULLDOZE.damage * comboMult() * V.mult;
    for (const s of palmSpots(p.pos, palmCount())) k.palms.push({ x: s.x, y: s.y, age: 0, hit: false, dmg, tilt: (Math.random() - 0.5) * 0.4 });
}
// 怪最擠的幾處：拿最近幾隻怪當候選、數各自 r 內有幾隻，從最擠的挑起、彼此隔開 r；挑不出那麼多處就疊在最擠的地方（單挑首領全拍首領）
function palmSpots(pos, n) {
    const V = VAJRA_PALM, cands = nearestMonsters(pos, V.reach, V.candidates).map(m => {
        let c = 0;
        monsterGrid.forEachTouching(m.pos, V.r, o => { if (o.isAlive) c++; });
        return { x: m.pos.x, y: m.pos.y, c };
    });
    cands.sort((a, b) => b.c - a.c);
    const out = [];
    for (const s of cands) if (out.length < n && out.every(o => distanceSq(o, s) > V.r * V.r)) out.push(s);
    for (let i = 0; out.length < n && cands.length; i++) out.push(cands[i % cands.length]);
    return out;
}
function updatePalmFx(dt) {
    const k = monkState(), V = VAJRA_PALM;
    for (let i = k.palms.length - 1; i >= 0; i--) {
        const pm = k.palms[i];
        pm.age += dt;
        if (!pm.hit && pm.age >= V.fall) {
            pm.hit = true;
            monsterGrid.forEachTouching(pm, V.r, m => { if (m.isAlive) m.takeDamage(pm.dmg); });
            if (inView(pm)) { spawnParticles(pm.x, pm.y, V.gold, 8, 90, 0.35, 2.4); addShake(1.2); }
        }
        if (pm.age >= V.fall + V.hold + V.fade) k.palms.splice(i, 1);
    }
}
// 金剛掌的樣子：天上落下一隻五指張開、掌心朝下拍的金色巨掌（深色描邊、亮金掌心、深金指縫），地上先出現越來越濃的掌影；
// 拍下去那一刻地上一圈金色的衝擊環往外擴、掌慢慢淡掉
function drawVajraPalm(ctx, pm) {
    const V = VAJRA_PALM, fall = Math.min(1, pm.age / V.fall), after = Math.max(0, pm.age - V.fall), out = Math.min(1, after / (V.hold + V.fade));
    ctx.save();
    // 地上的掌影／衝擊環
    ctx.globalAlpha = pm.hit ? 0.35 * (1 - out) : 0.15 + 0.3 * fall;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.ellipse(pm.x, pm.y, V.r * (0.5 + 0.5 * fall), V.r * 0.42 * (0.5 + 0.5 * fall), 0, 0, Math.PI * 2); ctx.fill();
    if (pm.hit) {
        const rr = V.r * (0.8 + out * 0.7);
        ctx.globalAlpha = 1 - out;
        for (const [col, lw] of [[SHAPE_OUTLINE, 6], [V.gold, 3.4], [V.goldLight, 1.2]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw * (1 - out * 0.6);
            ctx.beginPath(); ctx.ellipse(pm.x, pm.y, rr, rr * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
        }
    }
    // 掌：落下時從 height 高處往下，拍下後停一下再淡掉
    const y = pm.y - V.height * (1 - fall) * (1 - fall) - V.size * 0.55, a = pm.hit ? 1 - Math.max(0, (after - V.hold) / V.fade) : Math.min(1, fall * 2.5);
    ctx.globalAlpha = Math.max(0, a) * 0.55;
    ctx.drawImage(getGlowSprite(V.gold), pm.x - V.size * 1.1, y - V.size * 1.1, V.size * 2.2, V.size * 2.2);
    ctx.globalAlpha = Math.max(0, a);
    ctx.translate(pm.x, y); ctx.rotate(pm.tilt);
    const s = V.size / 30 * (pm.hit ? 1 + 0.08 * (1 - out) : 1);
    ctx.scale(s, pm.hit ? s * (1 - 0.12 * (1 - out)) : s);
    drawPalmShape(ctx);
    ctx.restore();
}
// 一隻張開的手掌（掌心朝外、指頭朝上），原點在掌心中間，約 30 寬
function drawPalmShape(ctx) {
    const V = VAJRA_PALM;
    ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.2;
    // 四根指頭（中指最長）：圓頭的長條
    const fingers = [[-9, 13], [-3, 16], [3, 15], [9, 12]];
    for (const [fx, len] of fingers) {
        ctx.fillStyle = V.gold;
        ctx.beginPath(); ctx.moveTo(fx - 2.8, 0); ctx.lineTo(fx - 2.8, -len); ctx.arc(fx, -len, 2.8, Math.PI, 0); ctx.lineTo(fx + 2.8, 0); ctx.closePath();
        ctx.fill(); ctx.stroke();
    }
    // 大拇指：往左下斜出去
    ctx.beginPath(); ctx.moveTo(-10, 4); ctx.lineTo(-16, -3); ctx.arc(-14, -5.5, 3, Math.PI * 1.1, Math.PI * 0.05, false); ctx.lineTo(-6, 0); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // 掌心
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.quadraticCurveTo(13, 9, 8, 13); ctx.lineTo(-8, 13); ctx.quadraticCurveTo(-13, 9, -12, -2); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = V.goldLight;
    ctx.beginPath(); ctx.ellipse(-2, 4, 6, 4.5, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = V.goldDeep; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-8, 7); ctx.quadraticCurveTo(0, 10, 7, 5); ctx.stroke();
    for (const fx of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(fx, -2); ctx.lineTo(fx, -6); ctx.stroke(); }
}

// ---------- 氣珠（氣功）：蓄氣時凝出氣珠繞身，放波時一起射出 ----------
function heldPearlPos(p, i, n) {
    const P = QI_PEARL, a = worldTime * P.spin + i / n * Math.PI * 2;
    return { x: p.pos.x + Math.cos(a) * P.orbit, y: p.pos.y - 6 + Math.sin(a) * P.orbit * 0.5 };
}
function shootPearls(p) {
    const n = pearlsHeld();
    if (!n) return;
    const list = nearestMonsters(p.pos, QI_PEARL.reach, n);
    if (!list.length) return;
    const dmg = qiDamage() * QI_PEARL.share;
    for (let i = 0; i < n; i++) {
        const t = list[i % list.length], at = heldPearlPos(p, i, n);
        monkState().pearls.push({ x: at.x, y: at.y, t, tx: t.pos.x, ty: t.pos.y, dmg, trail: [] });
    }
}
function updatePearls(dt) {
    const k = monkState(), P = QI_PEARL;
    for (let i = k.pearls.length - 1; i >= 0; i--) {
        const q = k.pearls[i];
        if (q.t.isAlive) { q.tx = q.t.pos.x; q.ty = q.t.pos.y; }
        const dx = q.tx - q.x, dy = q.ty - q.y, d = Math.hypot(dx, dy), step = P.speed * dt;
        q.trail.unshift({ x: q.x, y: q.y });
        if (q.trail.length > P.trail) q.trail.pop();
        if (d > step + (q.t.isAlive ? q.t.radius * 0.5 : 0)) { q.x += dx / d * step; q.y += dy / d * step; continue; }
        k.pearls.splice(i, 1);
        monsterGrid.forEachTouching({ x: q.tx, y: q.ty }, P.r, m => { if (m.isAlive) m.takeDamage(q.dmg); });
        if (inView(q)) gameState.visualEffects.push(new PearlBurstEffect({ x: q.tx, y: q.ty }));
    }
}
// 氣珠：一顆珍珠白的珠子（深色描邊、淡青的珠光、左上一點白亮），裡面一道青色的雲紋，外面一團青光；飛的時候拖一條漸細的青色尾巴
function drawPearl(ctx, x, y, trail) {
    const P = QI_PEARL, r = P.size;
    ctx.save();
    if (trail) {
        ctx.lineCap = 'round';
        trail.forEach((t, i) => {
            const n = trail[i - 1] || { x, y };
            ctx.globalAlpha = 0.7 * (1 - i / P.trail); ctx.strokeStyle = QI_COLOR; ctx.lineWidth = r * 1.4 * (1 - i / P.trail) + 1;
            ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(t.x, t.y); ctx.stroke();
        });
    }
    ctx.globalAlpha = 0.75;
    ctx.drawImage(getGlowSprite(QI_COLOR), x - r * 3, y - r * 3, r * 6, r * 6);
    ctx.globalAlpha = 1;
    ctx.fillStyle = QI_LIGHT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = QI_MID; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x + r * 0.1, y + r * 0.1, r * 0.5, 0.3, Math.PI * 1.4); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// 蓄氣時繞著身子轉的氣珠：轉到身後的那幾顆淡一點
function drawHeldPearls(ctx, p) {
    const n = pearlsHeld();
    for (let i = 0; i < n; i++) {
        const at = heldPearlPos(p, i, n), behind = at.y < p.pos.y - 6;
        ctx.save(); ctx.globalAlpha = behind ? 0.55 : 1;
        drawPearl(ctx, at.x, at.y, null);
        ctx.restore();
    }
}
// 氣珠打中：一圈青白的氣往外散（兩道雲紋捲開）、一團青光
class PearlBurstEffect extends TimedEffect {
    constructor(pos) { super(pos, 0.3); spawnParticles(pos.x, pos.y, QI_LIGHT, 5, 70, 0.3, 2); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, r = QI_PEARL.r * (0.4 + 0.6 * k), { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 0.6 * (1 - k);
        ctx.drawImage(getGlowSprite(QI_COLOR), x - r, y - r, r * 2, r * 2);
        ctx.globalAlpha = 1 - k;
        for (const [col, lw] of [[SHAPE_OUTLINE, 4.4], [QI_LIGHT, 2]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw * (1 - k * 0.5);
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 入定：不動、沒被打一陣子，而且身邊沒有怪 ----------
function updateZen(dt, p, moving) {
    const k = monkState();
    if (moving || monsterGrid.anyWithin(p.pos, MONK.zenSafe)) { k.stillT = 0; k.zenT = 0; return; }
    k.stillT += dt;
    if (k.stillT < MONK.zenDelay) return;
    k.zenT += dt;
    k.bestZen = Math.max(k.bestZen, k.zenT);
    const spring = gameState.relics.some(r => r.kind === 'spring' && !r.done && distanceSq(r, p.pos) <= RELIC_RADIUS * RELIC_RADIUS);
    healHero(p.maxHealth * MONK.zenHeal * (1 + classMeta('zenHeal')) * (spring ? ZEN_SPRING_MULT : 1) * dt);
    k.combo = Math.max(0, k.combo - MONK.zenDecay * dt);
}

// ---------- 隔空出拳：拳影飛過去，主角不動 ----------
function monkPunch(p, dt) {
    const k = monkState();
    k.punchT -= dt;
    if (k.punchT > 0) return;
    // 連珠拳：先打不同的怪；身邊的怪比拳少（單挑首領），多出來的拳輪流打在同幾隻身上
    const n = 1 + blessVal('flurry'), near = nearestMonsters(p.pos, fistRange(), n);
    if (!near.length) return;
    const targets = Array.from({ length: n }, (_, i) => near[i % near.length]);
    k.punchT = MONK.fist.interval;
    k.punches++;
    const dmg = fistDamage() * comboMult();
    for (const t of targets) throwFist(p.pos, t, dmg, 'hero', fistScale());
    if (k.rushReady) { k.rushReady = false; k.fists[k.fists.length - n].rush = true; }
    if (k.swallow > 0 && bl('swallowForce')) { k.fists[k.fists.length - n].swallow = k.swallow; k.swallow = 0; }
    if (bl('tigerClaw') && k.punches % TIGER_CLAW.every === 0) k.fists[k.fists.length - n].tiger = true;
    if (bl('dragonFist') && k.punches % DRAGON.every === 0) releaseDragon(p, targets[0]);
    // 踏雪無痕：每個殘影跟著出一拳
    if (bl('snowStep')) for (const im of k.images) imagePunch(im);
    Sfx.play('hit');
}
// 離 pos 最近的 n 隻（range 內、看得到的）
// 距離量到怪的邊緣（同這個檔其他的命中判定）：量中心的話，體型大的首領站在拳影打得到的地方也挑不到
function nearestMonsters(pos, range, n) {
    const list = [];
    monsterGrid.forEachTouching(pos, range, m => {
        if (!m.isAlive || m.stealthed) return;
        const edge = Math.sqrt(distanceSq(m.pos, pos)) - m.radius;
        if (edge <= range) list.push([edge, m]);
    });
    list.sort((a, b) => a[0] - b[0]);
    return list.slice(0, n).map(e => e[1]);
}
// kind：hero（主角的拳，外功打飛）、image（殘影的拳，如影隨形才打飛）
// 拳影從出拳的那隻手冒出來（身體前方 FIST_OUT），不從臉上長出來
const FIST_OUT = 12;
function throwFist(from, target, dmg, kind, scale, hops = 0) {
    const a = Math.atan2(target.pos.y - from.y, target.pos.x - from.x), x = from.x + Math.cos(a) * FIST_OUT, y = from.y + Math.sin(a) * FIST_OUT;
    monkState().fists.push({ x, y, fx: x, fy: y, t: target, tx: target.pos.x, ty: target.pos.y, dmg, kind, scale, a, hops });
}
// 餘勁：從倒下那隻身上彈向最近的下一隻，彈出去的地方迸一圈金橘的勁
function carryFist(f, m) {
    const next = nearestMonsters(m.pos, FIST_CARRY.reach, 1)[0];
    if (!next) return;
    throwFist(m.pos, next, f.dmg, 'hero', f.scale, f.hops + 1);
    if (inView(m.pos)) gameState.visualEffects.push(new FistCarryEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(next.pos.y - m.pos.y, next.pos.x - m.pos.x)));
}
function updateFists(dt) {
    const k = monkState();
    for (let i = k.fists.length - 1; i >= 0; i--) {
        const f = k.fists[i];
        // 追著目標飛；目標半路死了就飛到牠倒下的地方散掉
        if (f.t.isAlive) { f.tx = f.t.pos.x; f.ty = f.t.pos.y; }
        const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy), step = MONK.fist.speed * dt;
        f.a = Math.atan2(dy, dx);
        if (d > step + (f.t.isAlive ? f.t.radius : 0)) { f.x += dx / d * step; f.y += dy / d * step; continue; }
        k.fists.splice(i, 1);
        if (f.t.isAlive) fistHit(f);
        else spawnParticles(f.tx, f.ty, FIST_COLORS[f.kind][2], 4, 40, 0.25, 2);
    }
}
function fistHit(f) {
    const m = f.t, hero = f.kind === 'hero';
    // 虎爪、衝拳跟這一拳一起算：分開打的話小怪多半被拳本身打倒，爪子和蓄的勁落空
    const extra = (f.tiger ? blessVal('tigerClaw') : 0) + (f.rush ? blessVal('rushFist') : 0) + (f.swallow ? f.swallow * blessVal('swallowForce') : 0);
        if (f.swallow && inView(m.pos)) gameState.visualEffects.push(new SwallowReleaseEffect({ x: m.pos.x, y: m.pos.y }, f.swallow));
    m.takeDamage(f.dmg * ((hero && bl('inchForce') ? INCH_FORCE.mult : 1) + extra));
    if (hero) externalHit(f, m);
    addCombo(1, f.kind === 'hero');
    if (!m.isAlive && f.kind === 'image') swapImage(m);
    gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, f.a, f.scale, f.kind));
    if (!m.isAlive && f.kind === 'hero' && f.hops < bl('fistCarry')) carryFist(f, m);
    if (m.isAlive && f.kind === 'hero' && bl('pressurePoint')) pressPoint(m);
    // 崩拳：震開一圈
    if (f.kind === 'hero' && bl('heavyFist')) {
        const r = heavyFistRadius();
        monsterGrid.forEachTouching(m.pos, r, o => { if (o.isAlive) o.takeDamage(f.dmg * HEAVY_FIST.share); });
        gameState.visualEffects.push(new HeavyFistEffect({ x: m.pos.x, y: m.pos.y }, r, f.a));
    }
    if (f.kind === 'hero' && bl('groundCrack') && ++monkState().crackN % GROUND_CRACK.every === 0) groundCrack(m, f.dmg);
    const k = monkState();
    if (f.kind === 'hero' && m.isAlive && k.grabReady) { k.grabReady = false; grabThrow(m, f); return; }
    const launches = f.kind === 'hero' ? schoolLearned('external') && !bl('inchForce') : bl('shadowFist') > 0;
    if (launches && m.isAlive) launchMonster(m, Math.cos(f.a), Math.sin(f.a), LAUNCH.speed, f.dmg * LAUNCH.impactShare, null, f.kind === 'hero');
}
// ---------- 外功補的卡（規則在 TIGER_CLAW 那一段） ----------
function externalHit(f, m) {
    const k = monkState();
    if (bl('inchForce') && inView(m.pos)) gameState.visualEffects.push(new InchForceEffect(m));
    if (f.tiger && inView(m.pos)) gameState.visualEffects.push(new TigerClawEffect(m, f.a));
    if (f.rush && inView(m.pos)) gameState.visualEffects.push(new RushFistEffect({ x: m.pos.x, y: m.pos.y }, f.a));
    if (!m.isAlive) return;
    if (bl('eagleClaw') && m.currentHealth <= m.maxHealth * EAGLE_CLAW.below) {
        m.takeDamage(f.dmg * blessVal('eagleClaw'));
        if (inView(m.pos)) gameState.visualEffects.push(new EagleClawEffect(m));
    }
    if (bl('fistSeal') && m.isAlive) k.seals.push({ m, t: worldTime + FIST_SEAL.delay, dmg: f.dmg * blessVal('fistSeal'), a: f.a });
    if (bl('ironSand') && m.isAlive) {
        if (!(m.sandN > 0)) k.sanded.push(m);
        m.sandN = (m.sandN || 0) + 1;
        m.sandUntil = worldTime + IRON_SAND.time;
        m.sandDmg = fistDamage();
    }
}
function updateExternalExtras(dt, p, k) {
    // 衝拳：走路的時間累計滿 walk 秒
    if (bl('rushFist') && !k.rushReady && k.moving) {
        k.rushT += dt;
        if (k.rushT >= RUSH_FIST.walk) { k.rushReady = true; k.rushT = 0; }
    }
    // 拳印到時間爆開
    for (let i = k.seals.length - 1; i >= 0; i--) {
        const s = k.seals[i];
        if (!s.m.isAlive) { k.seals.splice(i, 1); continue; }
        if (worldTime < s.t) continue;
        k.seals.splice(i, 1);
        s.m.takeDamage(s.dmg);
        if (inView(s.m.pos)) gameState.visualEffects.push(new SealBurstEffect({ x: s.m.pos.x, y: s.m.pos.y - 6 }, s.a));
    }
    // 鐵砂：每 tick 秒結算一次
    if (k.sanded.length && (k.sandT -= dt) <= 0) {
        k.sandT = IRON_SAND.tick;
        const per = blessVal('ironSand') * IRON_SAND.tick;
        for (let i = k.sanded.length - 1; i >= 0; i--) {
            const m = k.sanded[i];
            if (!m.isAlive || !(m.sandUntil > worldTime)) { m.sandN = 0; k.sanded.splice(i, 1); continue; }
            m.takeDamage(m.sandDmg * m.sandN * per);
        }
    }
    // 頂心肘
    if (bl('elbowStrike') && (k.elbowT -= dt) <= 0) {
        let best = null, bd = Infinity;
        monsterGrid.forEachTouching(p.pos, p.radius + ELBOW.reach, m => {
            if (!m.isAlive || m.stealthed) return;
            const edge = Math.sqrt(distanceSq(m.pos, p.pos)) - m.radius - p.radius;
            if (edge <= ELBOW.reach && edge < bd) { bd = edge; best = m; }
        });
        if (best) {
            k.elbowT = ELBOW.every;
            const a = Math.atan2(best.pos.y - p.pos.y, best.pos.x - p.pos.x), dmg = fistDamage() * comboMult() * blessVal('elbowStrike');
            best.takeDamage(dmg);
            addCombo(1, true);
            gameState.visualEffects.push(new ElbowEffect({ x: (p.pos.x + best.pos.x) / 2, y: (p.pos.y + best.pos.y) / 2 }, a));
            if (best.isAlive) launchMonster(best, Math.cos(a), Math.sin(a), LAUNCH.speed, dmg * LAUNCH.impactShare, null, true);
            Sfx.play('hit');
        }
    }
}
// 鐵砂：一小撮黑灰色的砂粒（幾顆亮的鐵屑），貼在怪身上；層數越多貼越多撮
const IRON_SAND_PX = 2;
const sandSprite = spriteOnce(24 * IRON_SAND_PX, 16 * IRON_SAND_PX, g => {
    g.scale(IRON_SAND_PX, IRON_SAND_PX);
    for (let i = 0; i < 10; i++) {
        const x = 12 + Math.cos(i * 2.4) * (2 + (i % 4) * 2.2), y = 8 + Math.sin(i * 2.4) * (1.5 + (i % 3) * 1.6);
        g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = i % 4 === 0 ? '#ECEFF1' : '#78909C'; g.beginPath(); g.arc(x, y, 1.5, 0, Math.PI * 2); g.fill();
    }
});
function drawIronSand(ctx, k) {
    const img = sandSprite();
    for (const m of k.sanded) {
        if (!m.isAlive || !inView(m.pos)) continue;
        const n = Math.min(IRON_SAND.grains, m.sandN), h = m.imageHeight || 30;
        for (let i = 0; i < n; i++) {
            const a = i * 2.39996 + worldTime * 0.8, r = (m.radius || 12) * (0.4 + 0.5 * ((i * 0.37) % 1));
            ctx.drawImage(img, m.pos.x + Math.cos(a) * r - 12, m.pos.y - h * 0.15 + Math.sin(a) * r * 0.7 - 8, 24, 16);
        }
    }
}
// 拳印：貼在怪身上的金色小拳頭，快爆開時越來越亮
function drawSeals(ctx, k) {
    const img = fistSprite('hero'), S = FIST_SEAL.size;
    for (const s of k.seals) {
        if (!inView(s.m.pos)) continue;
        const left = s.t - worldTime;
        ctx.globalAlpha = left < 0.3 ? 0.6 + 0.4 * Math.sin(worldTime * 40) : 0.75;
        ctx.drawImage(img, s.m.pos.x - S / 2, s.m.pos.y - 6 - S / 2, S, S);
    }
    ctx.globalAlpha = 1;
}
// 拳印爆開：拳頭放大淡掉，四周一圈金色光芒
class SealBurstEffect extends TimedEffect {
    constructor(at, a) { super(at, FIST_SEAL.burst); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, S = FIST_SEAL.size * (1 + k * 1.5);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = FIST_COLORS.hero[2]; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) { const a = this.a + i * Math.PI / 4, r0 = 6 + k * 10, r1 = r0 + 8; ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
        ctx.stroke();
        ctx.drawImage(fistSprite('hero'), x - S / 2, y - S / 2, S, S);
        ctx.restore();
    }
}
// 虎爪：一個淡淡的虎掌印，三道金橘爪痕斜斜耙過去（深色描邊、白芯）
class TigerClawEffect extends TimedEffect {
    constructor(m, a) { super(m.pos, TIGER_CLAW.time); this.at = { x: m.pos.x, y: m.pos.y - 8 }; this.a = a + Math.PI / 4; this.R = (m.radius || 14) + 10; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.at, R = this.R, rake = Math.min(1, k / 0.4), c = Math.cos(this.a), s = Math.sin(this.a);
        ctx.save();
        ctx.globalAlpha = 1 - Math.max(0, k - 0.5) / 0.5;
        // 虎掌印：一大塊掌墊、四顆趾墊
        ctx.fillStyle = 'rgba(255, 183, 77, 0.45)';
        ctx.beginPath(); ctx.ellipse(x - c * R * 0.9, y - s * R * 0.9, R * 0.32, R * 0.26, this.a, 0, Math.PI * 2); ctx.fill();
        for (let i = 0; i < 4; i++) { const o = (i - 1.5) * 0.42, px = x - c * R * 1.35 - s * R * o, py = y - s * R * 1.35 + c * R * o; ctx.beginPath(); ctx.arc(px, py, R * 0.12, 0, Math.PI * 2); ctx.fill(); }
        ctx.lineCap = 'round';
        for (let i = -1; i <= 1; i++) {
            const ox = -s * i * 9, oy = c * i * 9, x0 = x - c * R + ox, y0 = y - s * R + oy, x1 = x0 + c * R * 2 * rake, y1 = y0 + s * R * 2 * rake;
            for (const [col, lw] of [[SHAPE_OUTLINE, 6.5], ['#FFB74D', 4], ['#FFF3E0', 1.6]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2 + ox * 0.3 - s * 6, (y0 + y1) / 2 + oy * 0.3 + c * 6, x1, y1); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 鷹爪：三根彎彎的鷹爪從上往下一收，抓住那隻（深褐爪、金色指節）
class EagleClawEffect extends TimedEffect {
    constructor(m) { super(m.pos, EAGLE_CLAW.time); this.m = m; this.R = (m.radius || 14) + 6; }
    draw(ctx) {
        const m = this.m, k = 1 - this.life / this.duration, x = m.pos.x, y = m.pos.y - (m.imageHeight || 30) * 0.2, R = this.R * (1.5 - 0.6 * Math.min(1, k / 0.4));
        ctx.save();
        ctx.globalAlpha = 1 - Math.max(0, k - 0.6) / 0.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // 爪根：一塊金色的指節
        ctx.fillStyle = '#FFD54F'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y - R, 7, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        for (const side of [-1, 0, 1]) {
            const a = -Math.PI / 2 + side * 0.9, bx = x + Math.cos(a) * R * 0.2, by = y - R + 3, tx = x + Math.cos(a + Math.PI) * R * 0.15 * side + side * R * 0.75, ty = y + R * (side ? 0.2 : 0.45);
            for (const [col, lw] of [[SHAPE_OUTLINE, 6], ['#6D4C41', 3.6]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + side * R * 0.9, (by + ty) / 2, tx, ty); ctx.stroke(); }
            ctx.fillStyle = '#ECEFF1'; ctx.beginPath(); ctx.arc(tx, ty, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 頂心肘：撞上的地方一道往外彎的弧形衝擊（深描邊、金芯），三條往前的速度線
class ElbowEffect extends TimedEffect {
    constructor(at, a) { super(at, ELBOW.time); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 14 + k * 22;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        // 兩道一前一後的弧（前面那道大），金芯
        for (const [r, w] of [[R, 1], [R * 0.65, 0.7]]) for (const [col, lw] of [[SHAPE_OUTLINE, 9 * w], ['#FFB74D', 5.5 * w], ['#FFF3E0', 2 * w]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, r, this.a - 1.1, this.a + 1.1); ctx.stroke(); }
        for (let i = -1; i <= 1; i++) {
            const a = this.a + i * 0.45;
            for (const [col, lw] of [[SHAPE_OUTLINE, 5], ['#FFE0B2', 2.4]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * (R + 6), y + Math.sin(a) * (R + 6)); ctx.lineTo(x + Math.cos(a) * (R + 18), y + Math.sin(a) * (R + 18)); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 衝拳：打中的地方一圈往外推的金色衝擊環，加一道往前噴的粗速度線
class RushFistEffect extends TimedEffect {
    constructor(at, a) { super(at, RUSH_FIST.time); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 12 + k * 26;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        for (const [col, lw] of [[SHAPE_OUTLINE, 6], ['#FFB74D', 3]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
        ctx.lineCap = 'round';
        for (const [col, lw] of [[SHAPE_OUTLINE, 8], ['#FFF3E0', 4]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + Math.cos(this.a) * R * 0.6, y + Math.sin(this.a) * R * 0.6); ctx.lineTo(x + Math.cos(this.a) * (R + 22), y + Math.sin(this.a) * (R + 22)); ctx.stroke(); }
        ctx.restore();
    }
}
// 寸勁：幾圈金色的環往怪身上收進去（勁道打進身體，不往外飛）
class InchForceEffect extends TimedEffect {
    constructor(m) { super(m.pos, INCH_FORCE.time); this.at = { x: m.pos.x, y: m.pos.y - 6 }; this.R = (m.radius || 14) + 16; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.at;
        ctx.save();
        for (let i = 0; i < 3; i++) {
            const t = Math.min(1, Math.max(0, k * 1.6 - i * 0.25)), R = this.R * (1 - t * 0.85);
            if (t <= 0 || t >= 1) continue;
            ctx.globalAlpha = 1 - t;
            for (const [col, lw] of [[SHAPE_OUTLINE, 4], ['#FFD54F', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 衝拳蓄好了：出拳那隻手上一團金光；拳勢：連擊夠時腳邊幾道金色風痕
function drawExternalHero(ctx, k, p) {
    if (k.rushReady) {
        ctx.save(); ctx.globalAlpha = 0.6 + 0.3 * Math.sin(worldTime * 12);
        ctx.drawImage(getGlowSprite('#FFB74D'), p.pos.x + 4, p.pos.y - 14, 22, 22);
        ctx.drawImage(fistSprite('hero'), p.pos.x + 8, p.pos.y - 10, 14, 14);
        ctx.restore();
    }
    if (bl('comboStride') && k.combo >= COMBO_STRIDE.from && k.moving) {
        const feet = p.pos.y + p.imageHeight * 0.35, ux = k.moveDir.x, uy = k.moveDir.y;
        ctx.save(); ctx.lineCap = 'round';
        for (let i = 0; i < COMBO_STRIDE.streaks; i++) {
            const o = (i - 1) * 7, x0 = p.pos.x - ux * 12 - uy * o, y0 = feet - uy * 6 + ux * o * 0.5, L = 14 + 6 * Math.sin(worldTime * 20 + i * 2);
            for (const [col, lw] of [[SHAPE_OUTLINE, 4], ['#FFE0B2', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 - ux * L, y0 - uy * L); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// ---------- 硬功補的卡（規則在 STONE_LOCK 那一段） ----------
function lockAngle(i, n) { return worldTime * STONE_LOCK.spin + i * Math.PI * 2 / n; }
function updateHardExtras(dt, p, k) {
    // 石鎖
    const locks = bl('stoneLock');
    if (locks) {
        const dmg = fistDamage() * comboMult() * STONE_LOCK.mult;
        for (let i = 0; i < locks; i++) {
            const hits = k.lockHits[i] || (k.lockHits[i] = new WeakMap()), a = lockAngle(i, locks);
            const at = { x: p.pos.x + Math.cos(a) * STONE_LOCK.r, y: p.pos.y + Math.sin(a) * STONE_LOCK.r };
            monsterGrid.forEachTouching(at, STONE_LOCK.hit, m => {
                if (!m.isAlive || m.stealthed || (hits.get(m) || 0) > worldTime) return;
                hits.set(m, worldTime + STONE_LOCK.cd);
                m.takeDamage(dmg);
                addCombo(1);
                if (inView(at)) gameState.visualEffects.push(new LockHitEffect(at, a + Math.PI / 2));
            });
        }
    }
    // 開碑手：裂開的怪（畫裂痕用）
    if (k.cracked.length) k.cracked = k.cracked.filter(m => m.isAlive && m.exposedUntil > worldTime);
    // 踏痕：照走的路留腳印
    if (bl('stompPrint') && k.lastX !== null) {
        k.printDist += Math.hypot(p.pos.x - k.lastX, p.pos.y - k.lastY);
        if (k.printDist >= STOMP.step) {
            k.printDist = 0;
            k.prints.push({ x: p.pos.x, y: p.pos.y + STOMP_FEET, t: FOOT_PIT.life, a: Math.atan2(k.moveDir.y, k.moveDir.x), side: (k.prints.length % 2) * 2 - 1 });
        }
    }
    if (k.prints.length) {
        for (const q of k.prints) q.t -= dt;
        k.prints = k.prints.filter(q => q.t > 0);
        if ((k.printT -= dt) <= 0) {
            k.printT = FOOT_PIT.tick;
            const dmg = fistDamage() * comboMult() * blessVal('stompPrint') * FOOT_PIT.tick;
            for (const q of k.prints) monsterGrid.forEachTouching(q, FOOT_PIT.r, m => { if (m.isAlive) m.takeDamage(dmg); });
        }
    }
    // 舉鼎：攢下的鼎一次丟一座（這一格丟不出去就留著）；鼎跟著目標落下
    if (k.cauldronN > 0) {
        let best = null;
        monsterGrid.forEachTouching(p.pos, CAULDRON.reach, m => { if (m.isAlive && !m.stealthed && (!best || m.currentHealth > best.currentHealth)) best = m; });
        if (best) { k.cauldronN--; k.cauldrons.push({ t: best, x: best.pos.x, y: best.pos.y, left: CAULDRON.fall }); }
    }
    for (let i = k.cauldrons.length - 1; i >= 0; i--) {
        const c = k.cauldrons[i];
        if (c.t.isAlive) { c.x = c.t.pos.x; c.y = c.t.pos.y; }
        if ((c.left -= dt) > 0) continue;
        k.cauldrons.splice(i, 1);
        if (c.t.isAlive) {
            c.t.takeDamage(fistDamage() * comboMult() * blessVal('liftCauldron'));
            addCombo(1);
        }
        if (inView(c)) { gameState.visualEffects.push(new CauldronLandEffect({ x: c.x, y: c.y })); addShake(3); }
    }
    // 鐵環
    if (bl('ironRing') && (k.ringT -= dt) <= 0) {
        const near = nearestMonsters(p.pos, IRON_RING.reach, bl('ironRing'));
        if (near.length) {
            k.ringT = IRON_RING.every;
            for (let i = 0; i < bl('ironRing'); i++) {
                const t = near[i % near.length], a = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x) + Math.floor(i / near.length) * 0.35;
                k.rings.push({ x: p.pos.x, y: p.pos.y, ux: Math.cos(a), uy: Math.sin(a), went: 0, back: false, hit: new Set(), spin: 0 });
            }
        }
    }
    for (let i = k.rings.length - 1; i >= 0; i--) {
        const r = k.rings[i], step = IRON_RING.speed * dt;
        r.spin += dt * 14;
        if (!r.back) {
            r.x += r.ux * step; r.y += r.uy * step; r.went += step;
            if (r.went >= IRON_RING.reach) { r.back = true; r.hit = new Set(); }
        } else {
            const dx = p.pos.x - r.x, dy = p.pos.y - r.y, d = Math.hypot(dx, dy);
            if (d <= step + p.radius) { k.rings.splice(i, 1); continue; }
            r.x += dx / d * step; r.y += dy / d * step;
        }
        const dmg = fistDamage() * comboMult() * IRON_RING.mult;
        monsterGrid.forEachTouching(r, IRON_RING.hit, m => {
            if (!m.isAlive || m.stealthed || r.hit.has(m)) return;
            r.hit.add(m);
            m.takeDamage(dmg);
            addCombo(1);
            if (inView(m.pos)) gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(m.pos.y - r.y, m.pos.x - r.x), 0.7, 'hero'));
        });
    }
}
// 佛號：陣裡每一隻挨一下；畫一圈金字往外推
function arhatChant(c) {
    const dmg = fistDamage() * comboMult() * blessVal('arhatChant');
    monsterGrid.forEachTouching(c, MONK.arhats.radius, m => { if (m.isAlive) { m.takeDamage(dmg); addCombo(1); } });
    gameState.visualEffects.push(new ChantEffect({ x: c.x, y: c.y }));
}
// 佛號：「南無阿彌陀佛」六個金字繞成一圈，從陣心推到陣邊、一邊轉一邊淡掉；字後面一圈金色的聲波
class ChantEffect extends TimedEffect {
    constructor(at) { super(at, ARHAT_CHANT.time); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, e = 1 - (1 - k) * (1 - k), R = MONK.arhats.radius * (0.2 + 0.8 * e), { x, y } = this.pos, W = ARHAT_CHANT.words;
        ctx.save();
        ctx.globalAlpha = 1 - k * k;
        for (const [col, lw] of [[SHAPE_OUTLINE, 6], ['#FFD54F', 3]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R + 12, 0, Math.PI * 2); ctx.stroke(); }
        ctx.font = '900 16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        for (let i = 0; i < W.length; i++) {
            const a = i / W.length * Math.PI * 2 + k * 0.8 - Math.PI / 2, tx = x + Math.cos(a) * R, ty = y + Math.sin(a) * R;
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4; ctx.strokeText(W[i], tx, ty);
            ctx.fillStyle = '#FFE082'; ctx.fillText(W[i], tx, ty);
        }
        ctx.restore();
    }
}
// 石鎖：一塊方方正正的灰石，上面一個石把手（舉重練功的那種）；暗面、亮面、深描邊
const stoneLockSprite = spriteOnce(32 * 2, 32 * 2, g => {
    g.scale(2, 2);
    g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.4;
    g.fillStyle = '#90A4AE';
    g.beginPath(); g.moveTo(10, 14); g.lineTo(10, 6); g.quadraticCurveTo(16, 1, 22, 6); g.lineTo(22, 14); g.lineTo(18, 14); g.lineTo(18, 8); g.quadraticCurveTo(16, 6, 14, 8); g.lineTo(14, 14); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#78909C';
    g.beginPath(); g.moveTo(5, 14); g.lineTo(27, 14); g.lineTo(29, 29); g.lineTo(3, 29); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#546E7A'; g.beginPath(); g.moveTo(20, 15); g.lineTo(27, 15); g.lineTo(28.5, 28); g.lineTo(21, 28); g.closePath(); g.fill();
    g.fillStyle = '#B0BEC5'; g.beginPath(); g.moveTo(6, 15.5); g.lineTo(14, 15.5); g.lineTo(13, 19); g.lineTo(5.5, 19); g.closePath(); g.fill();
    g.strokeStyle = '#455A64'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(9, 22); g.lineTo(12, 25); g.moveTo(16, 20); g.lineTo(15, 24); g.stroke();
});
function drawStoneLocks(ctx, p) {
    const n = bl('stoneLock'), S = STONE_LOCK.size, img = stoneLockSprite(), base = ctx.getTransform();
    for (let i = 0; i < n; i++) {
        const a = lockAngle(i, n), x = p.pos.x + Math.cos(a) * STONE_LOCK.r, y = p.pos.y + Math.sin(a) * STONE_LOCK.r;
        // 甩的那一條：從主角手上一道淡淡的弧線拖到石鎖
        ctx.globalAlpha = 0.35; ctx.strokeStyle = '#CFD8DC'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, STONE_LOCK.r, a - 0.6, a); ctx.stroke();
        ctx.globalAlpha = 1;
        drawImageAt(ctx, base, img, x, y, a + Math.PI / 2, 1, -S / 2, -S / 2, S, S);
    }
    ctx.setTransform(base);
}
class LockHitEffect extends TimedEffect {
    constructor(at, a) { super({ x: at.x, y: at.y }, 0.25); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save(); ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (let i = 0; i < 5; i++) {
            const a = this.a + (i - 2) * 0.5, r0 = 6 + k * 8, r1 = r0 + 7;
            for (const [col, lw] of [[SHAPE_OUTLINE, 4], ['#CFD8DC', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 開碑手：怪身上幾道石碑一樣的裂痕（深色的縫、一側亮邊）
const crackSprite = spriteOnce(32 * 2, 32 * 2, g => {
    g.scale(2, 2); g.lineCap = 'round'; g.lineJoin = 'round';
    const path = () => { g.beginPath(); g.moveTo(16, 2); g.lineTo(13, 10); g.lineTo(18, 15); g.lineTo(12, 23); g.lineTo(15, 30); g.moveTo(18, 15); g.lineTo(26, 18); g.lineTo(29, 24); g.moveTo(13, 10); g.lineTo(5, 12); };
    path(); g.strokeStyle = '#FFE0B2'; g.lineWidth = 4; g.stroke();
    path(); g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2; g.stroke();
});
function drawCracked(ctx, k) {
    const img = crackSprite();
    for (const m of k.cracked) {
        if (!inView(m.pos)) continue;
        const s = Math.max(18, m.radius * 1.5), left = m.exposedUntil - worldTime;
        ctx.globalAlpha = Math.min(1, left * 2);
        ctx.drawImage(img, m.pos.x - s / 2, m.pos.y - (m.imageHeight || 30) * 0.2 - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
}
// 踏痕：地上一個深深陷下去的腳印（暗褐的坑、四周幾道裂痕），快消失時淡掉
const printSprite = spriteOnce(32 * 2, 40 * 2, g => {
    g.scale(2, 2); g.lineJoin = 'round'; g.lineCap = 'round';
    g.fillStyle = 'rgba(62, 39, 35, 0.75)'; g.strokeStyle = 'rgba(141, 110, 99, 0.9)'; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(16, 25, 7, 10, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const [x, y, r] of [[10, 11, 2.6], [14.5, 9, 2.8], [19, 9.5, 2.6], [22.5, 12, 2.2]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.strokeStyle = 'rgba(62, 39, 35, 0.8)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(8, 28); g.lineTo(3, 32); g.lineTo(2, 37); g.moveTo(24, 22); g.lineTo(29, 20); g.moveTo(17, 35); g.lineTo(19, 39); g.stroke();
});
function drawPrints(ctx, k) {
    const img = printSprite(), base = ctx.getTransform();
    for (const q of k.prints) {
        if (!inView(q)) continue;
        ctx.globalAlpha = Math.min(1, q.t / 0.6);
        drawImageAt(ctx, base, img, q.x - Math.sin(q.a) * 6 * q.side, q.y + Math.cos(q.a) * 4 * q.side, q.a + Math.PI / 2, 1, -12, -15, 24, 30);
    }
    ctx.setTransform(base); ctx.globalAlpha = 1;
}
// 舉鼎：一座三足銅鼎（青銅綠鏽的鼎身、兩隻立耳、三隻腳、腰上一圈紋）從上面落下，地上的影子越落越大；落地一圈塵土和裂痕
const cauldronSprite = spriteOnce(40 * 2, 40 * 2, g => {
    g.scale(2, 2); g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.4;
    g.fillStyle = '#8D6E63';
    for (const x of [9, 20, 31]) { g.beginPath(); g.moveTo(x - 2.5, 26); g.lineTo(x - 3, 37); g.lineTo(x + 3, 37); g.lineTo(x + 2.5, 26); g.closePath(); g.fill(); g.stroke(); }
    g.fillStyle = '#A1887F';
    for (const x of [9, 31]) { g.beginPath(); g.rect(x - 3, 3, 6, 9); g.fill(); g.stroke(); }
    g.fillStyle = '#6D8B74';
    g.beginPath(); g.moveTo(3, 10); g.lineTo(37, 10); g.quadraticCurveTo(37, 30, 20, 30); g.quadraticCurveTo(3, 30, 3, 10); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#4E6B57'; g.beginPath(); g.moveTo(26, 11); g.lineTo(36, 11); g.quadraticCurveTo(35, 27, 24, 29); g.closePath(); g.fill();
    g.strokeStyle = '#C5A46E'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(5, 16); g.lineTo(35, 16); g.stroke();
    g.beginPath(); for (let x = 7; x < 34; x += 5) { g.moveTo(x, 19); g.lineTo(x + 2.5, 21.5); g.lineTo(x + 5, 19); } g.stroke();
    g.fillStyle = '#B2CCB8'; g.beginPath(); g.ellipse(10, 14, 3, 1.6, -0.3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.4; g.fillStyle = '#5D4037'; g.beginPath(); g.ellipse(20, 10, 17, 3, 0, 0, Math.PI * 2); g.fill(); g.stroke();
});
function drawCauldron(ctx, c) {
    const k = 1 - c.left / CAULDRON.fall, S = CAULDRON.size, h = CAULDRON.drop * (1 - k * k);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y + 6, S * 0.5 * (0.4 + 0.6 * k), S * 0.18 * (0.4 + 0.6 * k), 0, 0, Math.PI * 2); ctx.fill();
    ctx.drawImage(cauldronSprite(), c.x - S / 2, c.y - h - S * 0.8, S, S);
}
class CauldronLandEffect extends TimedEffect {
    constructor(at) { super(at, CAULDRON.dust); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, S = CAULDRON.size;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        ctx.drawImage(cauldronSprite(), x - S / 2, y - S * 0.8 + 2, S, S);
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = 'rgba(215, 204, 200, 0.7)';
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, r = 12 + k * 22; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, y + 6 + Math.sin(a) * r * 0.45, 6 * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill(); }
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.4, r = 14 + 10 * Math.min(1, k * 3); ctx.moveTo(x + Math.cos(a) * 10, y + 6 + Math.sin(a) * 4); ctx.lineTo(x + Math.cos(a) * r, y + 6 + Math.sin(a) * r * 0.45); }
        ctx.stroke();
        ctx.restore();
    }
}
// 鐵環：一個黑鐵環（粗描邊、鐵灰環身、一段亮光），飛的時候一直翻（橢圓一扁一圓）
function drawIronRing(ctx, r) {
    const S = IRON_RING.size, squash = 0.45 + 0.55 * Math.abs(Math.cos(r.spin));
    ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.spin * 0.3);
    for (const [col, lw] of [[SHAPE_OUTLINE, 7], ['#607D8B', 4]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(0, 0, S, S * squash, 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.ellipse(0, 0, S, S * squash, 0, Math.PI * 1.1, Math.PI * 1.5); ctx.stroke();
    ctx.restore();
}
// 吞勁：吞下的勁是肚子前面幾顆繞著轉的金珠（一股一顆）；吐出來時打中的地方炸一圈大金光
function drawSwallow(ctx, p, n) {
    const y = p.pos.y + 2;
    for (let i = 0; i < n; i++) {
        const a = worldTime * 4 + i * Math.PI * 2 / n, x = p.pos.x + Math.cos(a) * 12, yy = y + Math.sin(a) * 4;
        ctx.drawImage(getGlowSprite('#FFD54F'), x - 6, yy - 6, 12, 12);
        ctx.fillStyle = '#FFF8E1'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(x, yy, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
}
class SwallowReleaseEffect extends TimedEffect {
    constructor(at, n) { super(at, SWALLOW.time); this.n = n; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = (12 + this.n * 4) * (0.4 + k);
        ctx.save(); ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite('#FFD54F'), x - R, y - R, R * 2, R * 2);
        for (let i = 0; i < this.n * 3; i++) {
            const a = i / (this.n * 3) * Math.PI * 2, r0 = R * 0.5, r1 = R * 1.1;
            for (const [col, lw] of [[SHAPE_OUTLINE, 4], ['#FFE082', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 不動明王：站著時身邊一整圈氣牆（同鐵牛的牆，整圈）
function drawStillWall(ctx, k, p) {
    const r = p.radius + bulldozeReach(), glow = k.bullT / BULL_GLOW_TIME, { x, y } = p.pos;
    for (const [col, lw, al] of [[SHAPE_OUTLINE, 6, 0.35], ['#BCAAA4', 4, 0.35 + glow * 0.4]]) {
        ctx.globalAlpha = al; ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
}
// 點穴：拖慢，記下來畫穴位
function pressPoint(m) {
    m.applySlow(pressureSlow(), PRESSURE_POINT.time);
    if (!(m.pointedUntil > worldTime)) monkState().points.push(m);
    m.pointedUntil = worldTime + PRESSURE_POINT.time;
    introduceOnce('pressurePoint', '點穴', '拳點中穴道：被打的怪身上亮起穴位，手腳變慢', POINT_GOLD, 'pressurePoint');
}

// ---------- 外功：打飛、撞擊、落地 ----------
// group：一起飛的那一串（勢如破竹捲起來的同一團），共用撞過誰的名單，不會互撞
// 首領不吃控制（打不飛，跳「免疫」）：打首領靠拳影本身的傷害，不另外換算成別的傷害（docs/balance.md 第七節）
// fist：是外功的拳（主角的拳、龍拳）打飛的。撞到別的怪時只有這種算「拳」（點穴、易筋經）；鐵山靠、如影隨形打飛的撞到不算
function launchMonster(m, dx, dy, speed, impact, group = null, fist = false) {
    if (isBoss(m)) { m.showImmune(); return; }
    m.knockVel = { x: dx * speed, y: dy * speed };
    const k = monkState(), g = group || { hit: new Set(), fist };
    g.hit.add(m);
    const cur = k.flying.find(f => f.m === m);
    if (cur) { cur.impact = Math.max(cur.impact, impact); cur.group = g; return; }
    k.flying.push({ m, impact, group: g, t: 0 });
}
function updateFlying(dt) {
    const k = monkState();
    for (let i = k.flying.length - 1; i >= 0; i--) {
        const f = k.flying[i], m = f.m, v = m.knockVel, sp = v ? Math.hypot(v.x, v.y) : 0;
        f.t += dt;
        if (!m.isAlive || sp < LAUNCH.minSpeed) {
            if (m.isAlive && bl('meteor')) meteorLand(f);
            k.flying.splice(i, 1);
            continue;
        }
        const ux = v.x / sp, uy = v.y / sp;
        monsterGrid.forEachTouching(m.pos, m.radius + LAUNCH.hitPad, o => {
            if (o === m || !o.isAlive || f.group.hit.has(o)) return;
            const rr = m.radius + o.radius + LAUNCH.hitPad;
            if (distanceSq(o.pos, m.pos) > rr * rr) return;
            f.group.hit.add(o);
            o.takeDamage(f.impact);
            addCombo(1, f.group.fist);
            if (o.isAlive && f.group.fist && bl('pressurePoint')) pressPoint(o);
            gameState.visualEffects.push(new CollisionEffect({ x: (m.pos.x + o.pos.x) / 2, y: (m.pos.y + o.pos.y) / 2 }, Math.atan2(uy, ux)));
            addShake(1.5);
            if (!o.isAlive) return;
            // 勢如破竹：一起捲著飛（同一團、同樣的速度）
            if (bl('unstoppable')) launchMonster(o, ux, uy, sp, f.impact, f.group);
        });
    }
}
// 流星：落地那一下砸出一圈，落地的那隻自己也在圈裡
function meteorLand(f) {
    const m = f.m, r = meteorRadius();
    monsterGrid.forEachTouching(m.pos, r, o => {
        if (!o.isAlive) return;
        o.takeDamage(f.impact);
        addCombo(1, f.group.fist);
    });
    if (inView(m.pos)) {
        gameState.visualEffects.push(new MeteorImpactEffect({ x: m.pos.x, y: m.pos.y }, r));
        addShake(1.2);
    }
}
// 傳說「龍拳」：金龍沿著那一拳的方向往前衝
function releaseDragon(p, t) {
    const a = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
    monkState().dragons.push({ x: p.pos.x, y: p.pos.y, sx: p.pos.x, sy: p.pos.y, ux: Math.cos(a), uy: Math.sin(a), dist: 0, hit: new Set(), body: [], dmg: fistDamage() * comboMult() * DRAGON.mult });
    spawnFloatText(p.pos.x, p.pos.y - 34, '龍拳', DRAGON.color, 16, 0.9, 'dragonFist');
    addShake(4);
    Sfx.play('nova');
}
function updateDragons(dt) {
    const k = monkState();
    for (let i = k.dragons.length - 1; i >= 0; i--) {
        const d = k.dragons[i];
        if (d.dist < DRAGON.length) {
            const step = DRAGON.speed * dt;
            d.x += d.ux * step; d.y += d.uy * step; d.dist += step;
            d.body.unshift(d.dist);
            if (d.body.length > DRAGON_BODY_POINTS) d.body.pop();
            const half = DRAGON.width / 2;
            monsterGrid.forEachTouching(d, half, m => {
                if (!m.isAlive || d.hit.has(m)) return;
                d.hit.add(m);
                m.takeDamage(d.dmg);
                addCombo(1, true);
                if (m.isAlive && bl('pressurePoint')) pressPoint(m);
                if (m.isAlive) launchMonster(m, d.ux, d.uy, LAUNCH.speed * 1.2, d.dmg * LAUNCH.impactShare, null, true);
            });
        } else {
            // 衝到底：身體從尾巴收掉
            d.body.pop();
            if (!d.body.length) { k.dragons.splice(i, 1); continue; }
        }
    }
}
const DRAGON_BODY_POINTS = 22;

// ---------- 輕功：殘影 ----------
function updateImages(dt, p) {
    const k = monkState();
    if (schoolLearned('lightfoot') && k.lastX !== null) {
        k.imageDist += Math.hypot(p.pos.x - k.lastX, p.pos.y - k.lastY);
        const gap = imageGap();
        while (k.imageDist >= gap) { k.imageDist -= gap; spawnImage(p); walkImage(p, k, k.images[k.images.length - 1]); }
    }
    updateLightExtras(dt, p, k);
    if (k.moving) k.chaseT -= dt;
    if (bl('shadowChase') && k.moving && k.chaseT <= 0 && chaseImage(p)) k.chaseT = chaseEvery();
    for (let i = k.images.length - 1; i >= 0; i--) {
        const im = k.images[i];
        im.life -= dt; im.punchT -= dt; im.flash = Math.max(0, im.flash - dt);
        moveImage(im, dt);
        if (im.life <= 0) {
            im.isAlive = false;
            k.images.splice(i, 1);
            if (bl('imageDash')) k.dashes.push({ x: im.pos.x, y: im.pos.y, face: im.face, travel: 0, hit: new Set(), trail: [] });
            if (bl('flyKick')) flyKicks(im);
            if (bl('imageZen')) {
                healHero(p.maxHealth * blessVal('imageZen') * (1 + classMeta('zenHeal')));
                if (inView(im.pos)) gameState.visualEffects.push(new ImageZenEffect(im, p));
            }
            continue;
        }
        if (im.punchT <= 0) { im.punchT = imageInterval(); imagePunch(im); }
    }
    updateImageDashes(dt, p);
}
// 殘影：怪打它沒事。at：放在哪裡（沒給就是主角腳下）、punchT：多久後出第一拳
function spawnImage(p, at = p.pos, face = p.facingDirection, punchT = imageInterval() * 0.5, life = imageLife()) {
    monkState().images.push({ pos: { x: at.x, y: at.y }, face, life, maxLife: life, punchT, flash: 0,
        isAlive: true, radius: p.radius, maxHealth: 1, takeDamage() {} });
}
// 追影：挑畫面裡目標是你、離你最遠的怪，在牠靠你這一側冒出殘影；沒有這種怪回 false（下一格再找）
function chaseImage(p) {
    let best = null, bdSq = 0;
    for (const m of gameState.monsters) {
        if (!m.isAlive || m.stealthed || m.target !== p || !inView(m.pos)) continue;
        const dSq = distanceSq(m.pos, p.pos);
        if (dSq >= bdSq) { bdSq = dSq; best = m; }
    }
    if (!best) return false;
    const bd = Math.sqrt(bdSq) || 1, ux = (p.pos.x - best.pos.x) / bd, uy = (p.pos.y - best.pos.y) / bd, off = best.radius + CHASE.gap;
    const at = { x: best.pos.x + ux * off, y: best.pos.y + uy * off }, face = best.pos.x >= at.x ? 1 : -1;
    spawnImage(p, at, face, 0);
    gameState.visualEffects.push(new ChaseEffect(p.pos, at, face));
    introduceOnce('shadowChase', '追影', '走動時，畫面裡盯著你的怪離得再遠，身邊也會冒出殘影揍牠', IMAGE_TINT, 'shadowChase');
    return true;
}
// 移形換影：倒下的那隻怪原地換成一個殘影（面向主角），馬上出拳
function swapImage(m) {
    if (!bl('imageSwap')) return;
    const p = gameState.player, at = { x: m.pos.x, y: m.pos.y };
    spawnImage(p, at, p.pos.x >= at.x ? 1 : -1, 0, swapLife());
    if (inView(at)) gameState.visualEffects.push(new SwapEffect(at));
}
function imagePunch(im) {
    if (bl('imageKick') && (im.kickN = (im.kickN || 0) + 1) % IMAGE_KICK.every === 0 && imageKick(im)) return;
    const t = nearestMonsters(im.pos, IMAGE.reach, 1)[0];
    if (!t) return;
    im.face = t.pos.x >= im.pos.x ? 1 : -1;
    im.flash = IMAGE_PUNCH_FLASH;
    throwFist(im.pos, t, imageDamage() * comboMult(), 'image', IMAGE_FIST_SCALE);
    if (bl('stickyShadow') && !im.stick) stickImage(im, t);
}
// ---------- 輕功補的卡（規則在 LINKED 那一段） ----------
// 走路留下的殘影：記下是走出來的（連影只連這種）、飛葉、步步連環、風捲殘雲
function walkImage(p, k, im) {
    im.walk = true;
    im.age = 0;
    if (bl('windSweep')) im.vel = { x: k.moveDir.x * WIND_SWEEP.speed, y: k.moveDir.y * WIND_SWEEP.speed, hit: new Set() };
    if (bl('stepCombo')) { addCombo(blessVal('stepCombo')); if (inView(im.pos)) gameState.visualEffects.push(new StepComboEffect({ x: im.pos.x, y: im.pos.y + STOMP_FEET })); }
    if (bl('flyingLeaf')) {
        const t = nearestMonsters(im.pos, LEAF.reach, 1)[0];
        if (t) k.leaves.push({ x: im.pos.x, y: im.pos.y - 8, t, a: 0, spin: Math.random() * 6 });
    }
}
function stickImage(im, t) {
    const dx = im.pos.x - t.pos.x, dy = im.pos.y - t.pos.y, d = Math.hypot(dx, dy) || 1, r = t.radius + STICKY.gap;
    im.stick = t; im.off = { x: dx / d * r, y: dy / d * r };
    im.life += blessVal('stickyShadow'); im.maxLife += blessVal('stickyShadow');
}
function moveImage(im, dt) {
    if (im.age !== undefined) im.age += dt;
    if (im.stick) {
        if (im.stick.isAlive) { im.pos.x = im.stick.pos.x + im.off.x; im.pos.y = im.stick.pos.y + im.off.y; return; }
        im.stick = null;
    }
    const v = im.vel;
    if (!v) return;
    im.pos.x += v.x * dt; im.pos.y += v.y * dt;
    const dmg = imageDamage() * comboMult() * WIND_SWEEP.mult;
    monsterGrid.forEachTouching(im.pos, WIND_SWEEP.hit, m => {
        if (!m.isAlive || m.stealthed || v.hit.has(m)) return;
        v.hit.add(m);
        m.takeDamage(dmg);
        addCombo(1);
        if (inView(m.pos)) gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(v.y, v.x), IMAGE_FIST_SCALE, 'image'));
    });
}
// 護影：挑靠近你、離你最近的那隻，殘影冒在牠背後（扇開 spread 弧度）
function guardShadow(p) {
    let best = null, bd = Infinity;
    monsterGrid.forEachTouching(p.pos, p.radius + GUARD.reach, m => {
        if (!m.isAlive || m.stealthed) return;
        const edge = Math.sqrt(distanceSq(m.pos, p.pos)) - m.radius - p.radius;
        if (edge <= GUARD.reach && edge < bd) { bd = edge; best = m; }
    });
    if (!best) return false;
    const n = blessVal('guardShadow'), a0 = Math.atan2(best.pos.y - p.pos.y, best.pos.x - p.pos.x), r = best.radius + GUARD.gap;
    for (let i = 0; i < n; i++) {
        const a = a0 + (i - (n - 1) / 2) * GUARD.spread, at = { x: best.pos.x + Math.cos(a) * r, y: best.pos.y + Math.sin(a) * r };
        spawnImage(p, at, best.pos.x >= at.x ? 1 : -1, 0);
        if (inView(at)) gameState.visualEffects.push(new SwapEffect(at));
    }
    return true;
}
function updateLightExtras(dt, p, k) {
    // 連影：相鄰的走路殘影連成一條條的勁
    if (bl('linkedShadows') && (k.linkT -= dt) <= 0) {
        k.linkT = LINKED.tick;
        const dmg = imageDamage() * comboMult() * blessVal('linkedShadows') * LINKED.tick;
        forEachLink(k, p, (a, b) => {
            const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
            monsterGrid.forEachTouching({ x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 }, L / 2 + LINKED.half, m => {
                if (m.isAlive && !m.stealthed && touchesBand(a.pos, ux, uy, L, LINKED.half, m)) m.takeDamage(dmg);
            });
        });
    }
    // 踏影：走到夠老的殘影上
    if (bl('imageStep')) for (const im of k.images) {
        if (im.stepped || !(im.age >= IMAGE_STEP.age) || distanceSq(im.pos, p.pos) > IMAGE_STEP.reach * IMAGE_STEP.reach) continue;
        im.stepped = true;
        const near = nearestMonsters(im.pos, IMAGE.reach, IMAGE_STEP.hits), dmg = imageDamage() * comboMult() * blessVal('imageStep');
        if (!near.length) continue;
        im.flash = IMAGE_PUNCH_FLASH;
        for (const m of near) throwFist(im.pos, m, dmg, 'image', IMAGE_FIST_SCALE * 1.5);
        gameState.visualEffects.push(new ImageStepEffect(im));
    }
    if (bl('guardShadow') && (k.guardT -= dt) <= 0 && guardShadow(p)) k.guardT = GUARD.every;
    // 靜中生影
    if (bl('stillImages') && !k.moving && (k.stillImageT -= dt) <= 0) {
        k.stillImageT = STILL_IMAGES.every;
        const a = Math.random() * Math.PI * 2, at = { x: p.pos.x + Math.cos(a) * STILL_IMAGES.r, y: p.pos.y + Math.sin(a) * STILL_IMAGES.r };
        spawnImage(p, at, Math.cos(a) >= 0 ? 1 : -1, 0);
        gameState.visualEffects.push(new SwapEffect(at));
    }
    // 飛葉：追著目標飛
    for (let i = k.leaves.length - 1; i >= 0; i--) {
        const f = k.leaves[i];
        if (!f.t.isAlive) { k.leaves.splice(i, 1); continue; }
        const dx = f.t.pos.x - f.x, dy = f.t.pos.y - f.y, d = Math.hypot(dx, dy), step = LEAF.speed * dt;
        f.a = Math.atan2(dy, dx); f.spin += dt * 12;
        if (d > step + f.t.radius) { f.x += dx / d * step; f.y += dy / d * step; continue; }
        k.leaves.splice(i, 1);
        f.t.takeDamage(imageDamage() * comboMult() * blessVal('flyingLeaf'));
        addCombo(1);
        if (inView(f.t.pos)) spawnParticles(f.t.pos.x, f.t.pos.y, '#AED581', 4, 60, 0.3, 2);
    }
    // 疾風
    if (bl('gust') && k.moving && k.flowT >= FLOW.time && (k.gustT -= dt) <= 0) {
        k.gustT = GUST.every;
        k.gusts.push({ x: p.pos.x, y: p.pos.y, ux: k.moveDir.x, uy: k.moveDir.y, went: 0, hit: new Set() });
    }
    for (let i = k.gusts.length - 1; i >= 0; i--) {
        const g = k.gusts[i], step = GUST.speed * dt;
        g.x += g.ux * step; g.y += g.uy * step; g.went += step;
        if (g.went >= GUST.len) { k.gusts.splice(i, 1); continue; }
        const dmg = imageDamage() * comboMult() * blessVal('gust');
        monsterGrid.forEachTouching(g, GUST.half, m => {
            if (!m.isAlive || m.stealthed || g.hit.has(m)) return;
            g.hit.add(m);
            m.takeDamage(dmg);
            addCombo(1);
            if (inView(m.pos)) gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(g.uy, g.ux), IMAGE_FIST_SCALE, 'image'));
        });
    }
}
// 主角和 LINKED.max 以內每個走路殘影一對（a 是主角）
function forEachLink(k, p, fn) {
    const hero = { pos: p.pos, life: 1 };
    for (const im of k.images) if (im.walk && distanceSq(p.pos, im.pos) <= LINKED.max * LINKED.max) fn(hero, im);
}
// 連影：主角和殘影之間一道淡綠的勁（深綠描邊、白芯，中間一點波動）
function drawLinks(ctx, k, p) {
    ctx.save(); ctx.lineCap = 'round';
    forEachLink(k, p, (a, b) => {
        if (!inView(a.pos) && !inView(b.pos)) return;
        const mx = (a.pos.x + b.pos.x) / 2, my = (a.pos.y + b.pos.y) / 2 + Math.sin(worldTime * 10 + a.pos.x * 0.05) * 3, y0 = a.pos.y - 4, y1 = b.pos.y - 4;
        ctx.globalAlpha = Math.min(1, Math.min(a.life, b.life) * 2) * 0.85;
        for (const [col, lw] of [[FLOW_EDGE, 5], ['#AED581', 3], ['#F1F8E9', 1.2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(a.pos.x, y0); ctx.quadraticCurveTo(mx, my - 4, b.pos.x, y1); ctx.stroke(); }
    });
    ctx.restore();
}
// 飛葉：一片細長的竹葉（深綠描邊、淺綠葉面、一條葉脈），邊飛邊轉
const leafSprite = spriteOnce(24 * 2, 12 * 2, g => {
    g.scale(2, 2); g.lineJoin = 'round';
    g.fillStyle = '#9CCC65'; g.strokeStyle = FLOW_EDGE; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(1, 6); g.quadraticCurveTo(10, -1, 23, 6); g.quadraticCurveTo(10, 13, 1, 6); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#F1F8E9'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(3, 6); g.lineTo(20, 6); g.stroke();
});
function drawLeaves(ctx, k) {
    const img = leafSprite(), base = ctx.getTransform(), S = LEAF.size;
    for (const f of k.leaves) if (inView(f)) drawImageAt(ctx, base, img, f.x, f.y, f.a + Math.sin(f.spin) * 0.6, 1, -S, -S / 4, S * 2, S / 2);
    ctx.setTransform(base);
}
// 疾風：一道彎彎的風刃（朝前凸的月牙，淡綠到白），後面三道細風痕
function drawGust(ctx, g) {
    const a = Math.atan2(g.uy, g.ux), H = GUST.half, fade = 1 - g.went / GUST.len;
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(a);
    ctx.globalAlpha = Math.min(1, fade * 2.5); ctx.lineCap = 'round';
    for (const [col, lw] of [[FLOW_EDGE, 11], ['#C5E1A5', 7], ['#F1F8E9', 2.6]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(-6, -H); ctx.quadraticCurveTo(16, 0, -6, H); ctx.stroke(); }
    ctx.strokeStyle = '#F1F8E9'; ctx.lineWidth = 2;
    for (const o of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(-14, o * H); ctx.lineTo(-34 + Math.abs(o) * 10, o * H); ctx.stroke(); }
    ctx.restore();
}
// 風捲殘雲：殘影腳下一團往上捲的淡綠旋風
function drawWindImage(ctx, im) {
    const x = im.pos.x, y = im.pos.y + 10;
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
        const r = 8 + i * 6, t = worldTime * 9 + i;
        for (const [col, lw] of [[FLOW_EDGE, 4], ['#DCEDC8', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(x, y - i * 9, r, r * 0.35, 0, t, t + Math.PI * 1.3); ctx.stroke(); }
    }
    ctx.restore();
}
// 纏影：殘影和黏住的那隻之間幾道淡綠的絲
function drawSticky(ctx, im) {
    const t = im.stick;
    ctx.save(); ctx.globalAlpha = 0.7; ctx.lineCap = 'round';
    for (const o of [-4, 4]) for (const [col, lw] of [[FLOW_EDGE, 3], ['#DCEDC8', 1.4]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(im.pos.x, im.pos.y + o); ctx.quadraticCurveTo((im.pos.x + t.pos.x) / 2 + o, (im.pos.y + t.pos.y) / 2 - 6, t.pos.x, t.pos.y + o); ctx.stroke();
    }
    ctx.restore();
}
// 步步連環：殘影腳下一圈小小的金綠漣漪
class StepComboEffect extends TimedEffect {
    constructor(at) { super(at, 0.35); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save(); ctx.globalAlpha = 1 - k;
        for (const [col, lw] of [[FLOW_EDGE, 4], ['#FFE082', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(x, y, 8 + k * 14, (8 + k * 14) * 0.4, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
}
// 踏影：被踩到的殘影全身亮一下，腳下一圈綠光往外炸
class ImageStepEffect extends TimedEffect {
    constructor(im) { super({ x: im.pos.x, y: im.pos.y }, 0.4); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 10 + k * 30;
        ctx.save(); ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite('#C5E1A5'), x - R, y - R, R * 2, R * 2);
        for (const [col, lw] of [[FLOW_EDGE, 5], ['#F1F8E9', 2.4]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(x, y + 12, R, R * 0.4, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
}
const IMAGE_PUNCH_FLASH = 0.15, IMAGE_FIST_SCALE = 0.75;
// 旋風腿：腿掃的那一圈（殘影腰間為圓心、鞋尖到 r）碰到的每一隻挨一腳；一隻都沒有就不踢（回 false，照常出拳）
function imageKick(im) {
    const r = IMAGE_KICK.r, hit = [], hip = { x: im.pos.x, y: im.pos.y - KICK_FX.hip };
    monsterGrid.forEachTouching(hip, r, m => { if (m.isAlive && !m.stealthed) hit.push(m); });
    if (!hit.length) return false;
    const dmg = imageDamage() * comboMult() * blessVal('imageKick');
    for (const m of hit) {
        m.takeDamage(dmg);
        addCombo(1);
        if (!m.isAlive) swapImage(m);
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, FIST_COLORS.image[2], 3, 60, 0.25, 2);
    }
    im.flash = IMAGE_PUNCH_FLASH;
    if (inView(im.pos)) gameState.visualEffects.push(new ImageKickEffect(im.pos, r, im.face));
    return true;
}
function updateImageDashes(dt, p) {
    const k = monkState();
    for (let i = k.dashes.length - 1; i >= 0; i--) {
        const d = k.dashes[i], dx = p.pos.x - d.x, dy = p.pos.y - d.y, dist = Math.hypot(dx, dy) || 1, step = IMAGE_DASH.speed * dt;
        d.trail.unshift({ x: d.x, y: d.y });
        if (d.trail.length > DASH_TRAIL) d.trail.pop();
        if (dist <= IMAGE_DASH.catch || d.travel >= IMAGE_DASH.maxTravel) { k.dashes.splice(i, 1); continue; }
        d.x += dx / dist * Math.min(step, dist); d.y += dy / dist * Math.min(step, dist); d.travel += step;
        d.face = dx >= 0 ? 1 : -1;
        const w = dashWidth(), dmg = imageDamage() * comboMult() * IMAGE_DASH.share;
        monsterGrid.forEachTouching(d, w, m => {
            if (!m.isAlive || d.hit.has(m)) return;
            d.hit.add(m);
            m.takeDamage(dmg);
            addCombo(1);
            if (!m.isAlive) swapImage(m);
            gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(dy, dx), IMAGE_FIST_SCALE, 'image'));
        });
    }
}
const DASH_TRAIL = 5;
// 傳說「無影分身」：分身走在主角走過的路上，一個比一個晚
function updateClones(dt, p) {
    const k = monkState();
    if (!bl('shadowClones')) { k.clones.length = 0; k.trail.length = 0; return; }
    const last = k.trail[0];
    if (!last || Math.hypot(p.pos.x - last.x, p.pos.y - last.y) >= CLONES.step) k.trail.unshift({ x: p.pos.x, y: p.pos.y, face: p.facingDirection });
    const keep = Math.ceil(CLONES.spacing * CLONES.count / CLONES.step) + 1;
    if (k.trail.length > keep) k.trail.length = keep;
    while (k.clones.length < CLONES.count) k.clones.push({ pos: { x: p.pos.x, y: p.pos.y }, face: 1, punchT: k.clones.length * CLONES.punchStagger, flash: 0 });
    k.clones.forEach((c, i) => {
        const at = k.trail[Math.min(k.trail.length - 1, Math.round(CLONES.spacing * (i + 1) / CLONES.step))];
        c.pos.x = at.x; c.pos.y = at.y;
        if (c.flash <= 0) c.face = at.face;
        c.flash = Math.max(0, c.flash - dt);
        c.punchT -= dt;
        if (c.punchT <= 0) { c.punchT = imageInterval(); imagePunch(c); }
    });
}

// ---------- 硬功：衝撞、金鐘、羅漢陣、千斤墜、借力 ----------
function updateBulldoze(p, moving) {
    const k = monkState();
    // 不動明王：站著不動也撞，整圈都算（不用鐵牛那張卡）
    const still = bl('immovable') && !moving;
    if (!(bl('bulldoze') && moving) && !still) return;
    const reach = p.radius + bulldozeReach(), blend = still ? 0 : BULLDOZE.moveBlend;
    monsterGrid.forEachTouching(p.pos, reach, m => {
        if (!m.isAlive || (k.bullHit.get(m) || 0) > worldTime) return;
        if (still ? Math.sqrt(distanceSq(m.pos, p.pos)) - m.radius > reach : !touchesSector(p.pos, k.moveDir.x, k.moveDir.y, BULLDOZE.arc, reach, m)) return;
        const ox = m.pos.x - p.pos.x, oy = m.pos.y - p.pos.y, od = Math.hypot(ox, oy) || 1;
        k.bullHit.set(m, worldTime + BULLDOZE.every);
        const ax = ox / od + k.moveDir.x * blend, ay = oy / od + k.moveDir.y * blend, ad = Math.hypot(ax, ay) || 1;
        const ux = ax / ad, uy = ay / ad, dmg = BULLDOZE.damage * comboMult();
        m.takeDamage(dmg);
        addCombo(1);
        // 塵土每一撞（BULL_GLOW_TIME 內）噴一次，不是每隻怪各噴一團：一次撞進怪堆時不會整片糊掉
        if (k.bullT <= 0) gameState.visualEffects.push(new DustPuffEffect({ x: p.pos.x + ux * reach, y: p.pos.y + uy * reach }, Math.atan2(uy, ux)));
        k.bullT = BULL_GLOW_TIME;
        if (m.isAlive) {
            if (bl('armorCrack')) { exposeMonster(m, 1 + blessVal('armorCrack'), ARMOR_CRACK.time); if (!k.cracked.includes(m)) k.cracked.push(m); }
            if (bl('ironShoulder')) launchMonster(m, ux, uy, LAUNCH.speed, dmg * LAUNCH.impactShare);
            else if (bl('pushMountain') && !still) m.knockVel = { x: k.moveDir.x * p.moveSpeed * PUSH_MOUNTAIN.speed, y: k.moveDir.y * p.moveSpeed * PUSH_MOUNTAIN.speed };
            else m.knockVel = { x: ux * BULLDOZE.push, y: uy * BULLDOZE.push };
        }
        if (m.isAlive) crushStack(m);
        if (bl('bellQi') && k.bellQiT <= 0) { k.bellQiT = BELL_QI.every; fireQi(p, ux, uy, BELL_QI.width, BELL_QI.power); }
    });
}
const BULL_GLOW_TIME = 0.3;
// 震腳：照走的路算，站著不動不踏
function updateStomp(p) {
    const k = monkState();
    if (!bl('stomp') || k.lastX === null) return;
    k.stompDist += Math.hypot(p.pos.x - k.lastX, p.pos.y - k.lastY);
    if (k.stompDist < STOMP.step) return;
    k.stompDist = 0;
    const r = STOMP.r, dmg = fistDamage() * comboMult() * blessVal('stomp');
    const feet = { x: p.pos.x, y: p.pos.y + STOMP_FEET };
    // 塵土環從 STOMP_RING_FROM 倍推到 r（StompEffect 同一條曲線），推到碰到身體才挨
    monsterGrid.forEachTouching(feet, r, m => {
        if (!m.isAlive || m.stealthed) return;
        afterDelay(ringReach(feet, m, r, STOMP.time, STOMP_RING_EASE, STOMP_RING_FROM), () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            addCombo(1);
        });
    });
    if (inView(p.pos)) gameState.visualEffects.push(new StompEffect(feet, r, Math.atan2(k.moveDir.y, k.moveDir.x)));
}
// 千斤墜：疊一塊；疊滿就砸（大秤砣落地那一刻才打）
function crushStack(m) {
    if (!bl('crushDrop')) return;
    monkState().crushed.add(m);
    m.crushN = (m.crushN || 0) + 1;
    if (m.crushN < crushStacks()) return;
    m.crushN = 0;
    if (inView(m.pos)) gameState.visualEffects.push(new CrushDropEffect(m));
    afterDelay(CRUSH.fall, () => {
        if (!m.isAlive) return;
        m.takeDamage(fistDamage() * comboMult() * CRUSH.mult);
        addCombo(1);
        if (inView(m.pos)) addShake(3);
        Sfx.play('hit');
    });
    introduceOnce('crushDrop', '千斤墜', '衝撞與羅漢陣打中的怪頭上疊秤砣，疊滿就砸下來', SCHOOLS.hardstyle.color, 'crushDrop');
}
// 金鐘罩：手上的金鐘擋下一次傷害；每口碎掉的各自計時，GOLD_BELL_REGROW 秒後長回來（照卡面，不排隊）
function updateGoldBells(dt) {
    const k = monkState(), max = bl('goldBell');
    // 剛選到這張（上限變多）：當場多一口，選了就看得到（卡面「身邊多 1 口」）
    if (max > k.bellMax) { k.bells += max - k.bellMax; k.bellMax = max; }
    for (let i = 0; i < k.bellGrow.length; i++) k.bellGrow[i] += dt;
    const grown = k.bellGrow.filter(t => t >= GOLD_BELL_REGROW).length;
    if (grown) { k.bells += grown; k.bellGrow = k.bellGrow.filter(t => t < GOLD_BELL_REGROW); }
}
function blockWithGoldBell() {
    const k = monkState(), p = gameState.player;
    if (inArhats(k, gameState.player) || k.diamondT > 0 || k.bells <= 0) return false;
    k.bells--;
    k.bellGrow.push(0);
    gameState.visualEffects.push(new BellShatterEffect({ x: p.pos.x, y: p.pos.y - 6 }));
    spawnFloatText(p.pos.x, p.pos.y - 36, '鐺', '#FFE082', 15, 0.7, 'goldBell');
    Sfx.play('hit');
    return true;
}
function counterStrike(m) {
    const p = gameState.player, ox = m.pos.x - p.pos.x, oy = m.pos.y - p.pos.y, od = Math.hypot(ox, oy) || 1;
    // 借力是硬功的卡：吃硬功的成長，不吃外功的
    const dmg = fistDamage() * comboMult() * counterMult(), ux = ox / od, uy = oy / od;
    gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(oy, ox), 1.4, 'hero'));
    gameState.visualEffects.push(new CounterEffect(p.pos, m.pos));
    gameState.visualEffects.push(new CounterWaveEffect(p.pos, Math.atan2(oy, ox)));
    const hit = [];
    monsterGrid.forEachTouching(p.pos, COUNTER.range, o => {
        if (o.isAlive && (o === m || touchesSector(p.pos, ux, uy, COUNTER.half, COUNTER.range, o))) hit.push(o);
    });
    for (const o of hit) {
        o.takeDamage(dmg);
        if (o.isAlive) o.knockVel = { x: ux * COUNTER.knock, y: uy * COUNTER.knock };
    }
}
// 借力的勁道穿過去：甩回去的金色勁從武僧身前沿著那一道窄扇形往外推，幾道一前一後的金色弧（跟著扇形變寬），扇形裡一層淡金
const COUNTER_WAVE = { time: 0.32, from: 18, arcs: 3, lag: 0.16, fill: 'rgba(255, 236, 160, 0.3)', gold: '#FFD54F', core: '#FFF8E1' };
class CounterWaveEffect extends TimedEffect {
    constructor(from, a) { super({ x: from.x, y: from.y }, COUNTER_WAVE.time); this.a = a; }
    draw(ctx) {
        const W = COUNTER_WAVE, k = 1 - this.life / this.duration, { x, y } = this.pos, a = this.a, h = COUNTER.half, R = COUNTER.range;
        ctx.save();
        ctx.lineCap = 'round';
        // 扇形裡一層淡金，往外推到哪亮到哪
        const reach = W.from + (R - W.from) * Math.min(1, k * 1.4);
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = W.fill;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, reach, a - h, a + h); ctx.closePath(); ctx.fill();
        for (let i = 0; i < W.arcs; i++) {
            const t = (k - i * W.lag) / (1 - (W.arcs - 1) * W.lag);
            if (t <= 0 || t >= 1) continue;
            const r = W.from + (R - W.from) * t, span = h * (0.7 + 0.3 * t);
            ctx.globalAlpha = 1 - t;
            for (const [c, lw] of [[SHAPE_OUTLINE, 7 - i * 1.5], [W.gold, 4 - i], [W.core, 1.6]]) {
                ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, lw);
                ctx.beginPath(); ctx.arc(x, y, r, a - span, a + span); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 借力：撲過來的勁被掌一圈轉掉 —— 一道紫色的勁從怪那邊進來，在武僧身前繞大半圈，變成金色原路甩回去（同借力的圖示）
const COUNTER_FX = { time: 0.38, r: 15, sweep: Math.PI * 1.4 };
class CounterEffect extends TimedEffect {
    constructor(from, to) {
        const a = Math.atan2(to.y - from.y, to.x - from.x);
        super({ x: from.x + Math.cos(a) * 14, y: from.y + Math.sin(a) * 14 }, COUNTER_FX.time);
        this.a = a; this.to = { x: to.x, y: to.y };
    }
    draw(ctx) {
        const C = COUNTER_FX, k = 1 - this.life / this.duration, { x, y } = this.pos, start = this.a - C.sweep / 2, head = start + C.sweep * Math.min(1, k * 2.2);
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        // 繞的那一圈：前半紫（怪的勁）、後半金（轉回去的勁）
        const mid = start + C.sweep * 0.45;
        for (const [a0, a1, col] of [[start, Math.min(head, mid), '#B39DDB'], [mid, head, '#FFD54F']]) {
            if (a1 <= a0) continue;
            for (const [c, lw] of [[SHAPE_OUTLINE, 6], [col, 3.2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, C.r, a0, a1); ctx.stroke(); }
        }
        // 箭頭跟著繞的那一端走
        const hx = x + Math.cos(head) * C.r, hy = y + Math.sin(head) * C.r, ta = head + Math.PI / 2;
        ctx.fillStyle = head > mid ? '#FFD54F' : '#B39DDB'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(hx + Math.cos(ta) * 7, hy + Math.sin(ta) * 7);
        ctx.lineTo(hx + Math.cos(ta + 2.4) * 5, hy + Math.sin(ta + 2.4) * 5);
        ctx.lineTo(hx + Math.cos(ta - 2.4) * 5, hy + Math.sin(ta - 2.4) * 5);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // 繞完：一道金色的勁甩回怪身上
        if (k > 0.45) {
            const t = (k - 0.45) / 0.55, ex = x + (this.to.x - x) * Math.min(1, t * 1.6), ey = y + (this.to.y - y) * Math.min(1, t * 1.6);
            ctx.globalAlpha = 1 - t;
            for (const [c, lw] of [[SHAPE_OUTLINE, 6], ['#FFD54F', 3.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 閃避：武僧往旁邊一側身，原地留下一個淡青色的殘影往後散，旁邊幾道風
const DODGE_FX = { time: 0.35, slide: 10, tint: '#E0F7FA' };
// 步步生蓮：殘影散去的地方開一朵小蓮花（跟入定同一朵），身影在蓮花上淡掉、往上飄
class ImageZenEffect extends TimedEffect {
    constructor(im, p) { super(im.pos, IMAGE_ZEN.time); this.face = im.face; this.feet = im.pos.y + p.imageHeight * 0.4; }
    draw(ctx) {
        const p = gameState.player, k = 1 - this.life / this.duration;
        if (!p) return;
        ctx.save();
        const w = LOTUS.size * IMAGE_ZEN.lotus * (0.6 + 0.4 * Math.min(1, k * 3)), h = w * LOTUS.h / LOTUS.w;
        ctx.globalAlpha = 1 - k * k;
        ctx.drawImage(lotusSprite(), this.pos.x - w / 2, this.feet + 4 - h * 34 / LOTUS.h, w, h);
        drawFigure(ctx, p, { pos: { x: this.pos.x, y: this.pos.y - IMAGE_ZEN.rise * k }, face: this.face, flash: 0 }, IMAGE_TINT, IMAGE_ALPHA * (1 - k));
        ctx.restore();
    }
}
// 追影發動：從你身上到那隻怪身邊，一路一閃一閃冒出幾個身影（越靠近怪越濃、越晚出現），像一步一步瞬身過去；落地揚起一圈竹青的風
class ChaseEffect extends TimedEffect {
    constructor(from, to, face) { super(to, CHASE_FX.time); this.from = { x: from.x, y: from.y }; this.face = face; }
    draw(ctx) {
        const p = gameState.player, k = 1 - this.life / this.duration, { x, y } = this.pos;
        if (!p) return;
        ctx.save();
        for (let i = 1; i <= CHASE_FX.steps; i++) {
            const f = i / CHASE_FX.steps, show = k * (CHASE_FX.steps + 1) - i;
            if (show <= 0) continue;
            const pos = { x: this.from.x + (x - this.from.x) * f, y: this.from.y + (y - this.from.y) * f };
            drawFigure(ctx, p, { pos, face: this.face, flash: i === CHASE_FX.steps ? 1 : 0 }, IMAGE_TINT, (CHASE_FX.alpha0 + CHASE_FX.alphaStep * f) * Math.min(1, show) * (1 - k * CHASE_FX.fade));
        }
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        const rr = CHASE_FX.ring0 + CHASE_FX.ringGrow * k;
        for (const [c, lw] of [[SHAPE_OUTLINE, 4], [IMAGE_TINT, 2]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.ellipse(x, y + CHASE_FX.feet, rr, rr * CHASE_FX.flat, 0, CHASE_FX.arcFrom, CHASE_FX.arcTo, true); ctx.stroke();
        }
        ctx.restore();
    }
}
class DodgeEffect extends TimedEffect {
    constructor(p) { super(p.pos, DODGE_FX.time); this.face = p.facingDirection; }
    draw(ctx) {
        const p = gameState.player, k = 1 - this.life / this.duration, back = -this.face * DODGE_FX.slide * k, { x, y } = this.pos;
        if (!p) return;
        ctx.save();
        drawFigure(ctx, p, { pos: { x: x + back, y }, face: this.face, flash: 0 }, DODGE_FX.tint, 0.6 * (1 - k));
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 3.6], [DODGE_FX.tint, 1.8]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath();
            for (const dy of [-10, 0, 10]) { const sx = x + back - this.face * (6 + k * 10); ctx.moveTo(sx, y + dy); ctx.lineTo(sx - this.face * (10 - Math.abs(dy) * 0.4), y + dy); }
            ctx.stroke();
        }
        ctx.restore();
    }
}
function updateArhats(dt) {
    const k = monkState();
    if (k.arhatT <= 0) return;
    k.arhatT -= dt; k.arhatTick -= dt;
    if (bl('marchArray')) marchArhats(k, dt);
    if (k.arhatTick <= 0) {
        k.arhatTick = MONK.arhats.tick;
        const A = MONK.arhats, c = k.arhatPos;
        const inArray = [];
        monsterGrid.forEachTouching(c, A.radius, m => { if (m.isAlive) inArray.push(m); });
        const crowd = arhatCrowdMult(inArray);
        k.arhatCrowd = crowd;
        const dmg = A.damage * comboMult() * crowd;
        // 拳花跟著圍的隻數變大：看得出圍越多打越痛
        const fxScale = Math.min(ARHAT_FX_MAX, 1 + (crowd - 1) * ARHAT_FX_PER);
        let fx = 0;
        for (const m of inArray) {
            if (!m.isAlive) continue;
            m.takeDamage(dmg);
            // 每一輪羅漢一起出拳：打中的怪身上爆一朵拳花（太多隻時只畫前幾朵，免得滿畫面）
            if (fx++ < ARHAT_HIT_FX) gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(m.pos.y - c.y, m.pos.x - c.x), fxScale, 'hero'));
            if (!m.isAlive) { k.arhatKills++; continue; }
            crushStack(m);
        }
        if (inArray.length && inView(c)) spawnFloatText(c.x, c.y - A.radius - 10, `×${crowd.toFixed(1)}`, '#FFE082', 13 + Math.min(9, crowd * 2), 0.45, 'arhats');
    }
    if (k.arhatT <= 0) gameState.run.novaBest = Math.max(gameState.run.novaBest, k.arhatKills);
    if (k.arhatT <= 0 && bl('arhatCharge')) arhatDescend(k);
}
// 行陣：陣心往主角走，最快每秒 marchSpeed；走過的地方留幾圈淡掉的陣影（arhatTrail，畫在 drawMonkGround）
function marchArhats(k, dt) {
    const p = gameState.player, c = k.arhatPos, dx = p.pos.x - c.x, dy = p.pos.y - c.y, d = Math.hypot(dx, dy);
    if (d < 1) return;
    const step = Math.min(d, marchSpeed() * dt);
    c.x += dx / d * step; c.y += dy / d * step;
    k.arhatTrailT = (k.arhatTrailT || 0) - dt;
    if (k.arhatTrailT <= 0) {
        k.arhatTrailT = MARCH_ARRAY.trailEvery;
        (k.arhatTrail ||= []).unshift({ x: c.x, y: c.y });
        if (k.arhatTrail.length > MARCH_ARRAY.trail) k.arhatTrail.pop();
    }
}

// ---------- 氣功：站定蓄氣，一走動轟出去 ----------
function updateCharge(dt, p, moving) {
    const k = monkState();
    if (!schoolLearned('qigong')) { k.charge = 0; return; }
    if (!moving) {
        k.chargeT += dt;
        if (k.chargeT < CHARGE.delay) return;
        k.charge = Math.min(chargeMax(), k.charge + dt + k.qiBank);
        k.qiBank = 0;
        if (bl('qiCyclone')) qiSwirl(dt, p);
        if (bl('oneFinger')) oneFinger(dt, p, k);
        if (bl('eightGates')) eightGates(dt, p, k);
        if (bl('qiThread')) qiThreads(dt, p, k);
        return;
    }
    k.chargeT = 0;
    k.threads.length = 0;
    if (k.charge >= CHARGE.min) releaseQi(p);
    k.charge = 0;
}
function releaseQi(p) {
    const k = monkState(), c = k.charge, dir = qiAimDir(p.pos) || k.moveDir;
    fireQi(p, dir.x, dir.y, 1 + c * QI.widthPerCharge, 1 + c);
    if (bl('qiPearl')) shootPearls(p);
    if (bl('qiBreath')) runBreath(p, c);
    if (bl('buddhaLight') && c >= chargeMax()) buddhaLight(p, 1 + c);
    if (bl('baguaPalm')) baguaPalm(p, c);
    if (bl('lingeringPalm')) k.lingers.push({ x: p.pos.x, y: p.pos.y, t: LINGER_PALM.delay, c });
    if (bl('qiCloud')) k.cloudPower = 1 + c;
    gameState.visualEffects.push(new QiReleaseEffect(p.pos, Math.atan2(dir.y, dir.x), c));
    addShake(2 + c * 1.5);
    Sfx.play('nova');
}
// 聚氣：真氣從倒下的地方飛回武僧，越飛越快；到了正在蓄就直接加，不然先存著
function updateQiWisps(dt, p) {
    const k = monkState(), G = QI_GATHER;
    for (let i = k.qiWisps.length - 1; i >= 0; i--) {
        const w = k.qiWisps[i], dx = p.pos.x - w.x, dy = p.pos.y - 8 - w.y, d = Math.hypot(dx, dy) || 1;
        w.v += G.accel * dt;
        const step = w.v * dt;
        w.trail.unshift({ x: w.x, y: w.y });
        if (w.trail.length > G.trail) w.trail.pop();
        if (d <= G.catch + step) {
            k.qiWisps.splice(i, 1);
            const gain = blessVal('qiGather');
            if (!k.moving && k.chargeT >= CHARGE.delay) k.charge = Math.min(chargeMax(), k.charge + gain);
            else k.qiBank = Math.min(chargeMax(), k.qiBank + gain);
            if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y - 8, QI_LIGHT, 4, 50, 0.3, 2);
            continue;
        }
        // 先往外飄一點再拐回來：一縷一縷的，不是直線子彈
        const curl = Math.max(0, 1 - w.t * 3) * w.side;
        w.t += dt;
        w.x += (dx / d - dy / d * curl) * step; w.y += (dy / d + dx / d * curl) * step;
    }
}
// 朝怪最多的方向：拿最近幾隻怪的方向當候選，挑那條路上打得到最多隻的
function qiAimDir(at) {
    const len = qiLength(), cands = nearestMonsters(at, len, QI_AIM_CANDIDATES);
    if (!cands.length) return null;
    const half = QI.width * (1 + blessVal('qiWidth')) / 2;
    let best = null, bestN = -1;
    for (const c of cands) {
        const dx = c.pos.x - at.x, dy = c.pos.y - at.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
        let n = 0;
        for (const o of cands) {
            const ox = o.pos.x - at.x, oy = o.pos.y - at.y, along = ox * ux + oy * uy;
            if (along >= 0 && Math.abs(ox * -uy + oy * ux) <= half + o.radius) n++;
        }
        if (n > bestN) { bestN = n; best = { x: ux, y: uy }; }
    }
    return best;
}
function qiSwirl(dt, p) {
    const k = monkState();
    k.swirlT -= dt;
    if (k.swirlT > 0) return;
    k.swirlT = QI_SWIRL.every;
    const r = QI_SWIRL.radius, dmg = qiDamage() * comboMult() * QI_SWIRL.share;
    monsterGrid.forEachTouching(p.pos, r, m => {
        if (!m.isAlive) return;
        m.takeDamage(dmg);
        if (!m.isAlive) return;
        const ox = m.pos.x - p.pos.x, oy = m.pos.y - p.pos.y, od = Math.hypot(ox, oy) || 1;
        m.knockVel = { x: ox / od * QI_SWIRL.knock, y: oy / od * QI_SWIRL.knock };
    });
}

// ---------- 氣功補的卡（規則在 BURIED 那一段） ----------
function buryForce(k, m, dmg, pops) {
    const had = m.buriedUntil > worldTime, boom = dmg * blessVal('buriedForce');
    if (had || !m.isAlive) pops.push({ x: m.pos.x, y: m.pos.y, dmg: boom });
    if (!m.isAlive) { k.buried.delete(m); m.buriedUntil = 0; return; }
    k.buried.add(m);
    m.buriedUntil = worldTime + BURIED.time; m.buriedDmg = boom;
}
function popBuried(b) {
    monsterGrid.forEachTouching(b, BURIED.r, o => { if (o.isAlive) o.takeDamage(b.dmg); });
    if (inView(b)) gameState.visualEffects.push(new BuriedBurstEffect(b));
}
function baguaPalm(p, c) {
    const dmg = qiDamage() * comboMult() * (1 + c) * blessVal('baguaPalm');
    monsterGrid.forEachTouching(p.pos, BAGUA_PALM.r, m => {
        if (!m.isAlive) return;
        m.takeDamage(dmg);
        if (!m.isAlive) return;
        const ox = m.pos.x - p.pos.x, oy = m.pos.y - p.pos.y, od = Math.hypot(ox, oy) || 1;
        m.knockVel = { x: ox / od * QI.push, y: oy / od * QI.push };
    });
    if (inView(p.pos)) gameState.visualEffects.push(new BaguaBurstEffect(p));
}
function splitWave(k, q) {
    const S = SPLIT_WAVE, base = Math.atan2(q.uy, q.ux), dmg = q.dmg * blessVal('splitWave');
    for (const s of [-1, 1]) {
        const a = base + s * S.angle;
        k.waves.push({ x: q.x, y: q.y, ux: Math.cos(a), uy: Math.sin(a), dist: 0, dmg, w: q.w * S.width, len: q.len * S.len, push: q.push * S.width, hit: new Set(), split: true });
    }
    if (inView(q)) gameState.visualEffects.push(new QiForkEffect(q, base));
}
function eightGates(dt, p, k) {
    if ((k.gateT -= dt) > 0) return;
    k.gateT = EIGHT_GATES.every;
    k.gateA += Math.PI / 8;
    const G = EIGHT_GATES, dmg = qiDamage() * comboMult() * blessVal('eightGates');
    for (let i = 0; i < 8; i++) {
        const a = k.gateA + i * Math.PI / 4, ux = Math.cos(a), uy = Math.sin(a);
        monsterGrid.forEachTouching({ x: p.pos.x + ux * G.len / 2, y: p.pos.y + uy * G.len / 2 }, G.len / 2 + G.half, m => {
            if (m.isAlive && touchesBand(p.pos, ux, uy, G.len, G.half, m)) m.takeDamage(dmg);
        });
    }
    if (inView(p.pos)) gameState.visualEffects.push(new GateLinesEffect(p.pos, k.gateA));
}
function qiThreads(dt, p, k) {
    k.threads = nearestMonsters(p.pos, QI_THREAD.reach, blessVal('qiThread'));
    if ((k.threadT -= dt) > 0) return;
    k.threadT = QI_THREAD.tick;
    const dmg = qiDamage() * comboMult() * QI_THREAD.share * QI_THREAD.tick;
    for (const m of k.threads) m.takeDamage(dmg);
}
function steerQi(q, dt) {
    const G = GUIDED_QI;
    (q.path ||= []).push({ x: q.x, y: q.y });
    if (q.path.length > G.trail) q.path.shift();
    let best = null, bd = G.seek * G.seek;
    monsterGrid.forEachTouching(q, G.seek, m => {
        if (!m.isAlive || m.stealthed || q.hit.has(m)) return;
        const dx = m.pos.x - q.x, dy = m.pos.y - q.y, d = dx * dx + dy * dy;
        if (d < bd && dx * q.ux + dy * q.uy > 0) { bd = d; best = m; }
    });
    if (!best) return;
    const cur = Math.atan2(q.uy, q.ux), want = Math.atan2(best.pos.y - q.y, best.pos.x - q.x), turn = G.turn * dt;
    const d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur)), a = cur + Math.max(-turn, Math.min(turn, d));
    q.ux = Math.cos(a); q.uy = Math.sin(a);
}
function updateQiExtras(dt, k) {
    for (const m of k.buried) {
        if (!m.isAlive) { k.buried.delete(m); popBuried({ x: m.pos.x, y: m.pos.y, dmg: m.buriedDmg }); }
        else if (!(m.buriedUntil > worldTime)) k.buried.delete(m);
    }
    for (let i = k.lingers.length - 1; i >= 0; i--) {
        const l = k.lingers[i];
        if ((l.t -= dt) > 0) continue;
        k.lingers.splice(i, 1);
        const dir = qiAimDir(l);
        if (!dir) { if (inView(l)) spawnParticles(l.x, l.y - LINGER_PALM.lift, QI_LIGHT, 6, 50, 0.3, 2); continue; }
        const power = 1 + l.c, w = QI.width * (1 + blessVal('qiWidth')) * (1 + l.c * QI.widthPerCharge);
        k.waves.push({ x: l.x, y: l.y, ux: dir.x, uy: dir.y, dist: 0, dmg: qiDamage() * comboMult() * power * blessVal('lingeringPalm'), w, len: qiLength(), push: QI.push * power, hit: new Set() });
        if (inView(l)) gameState.visualEffects.push(new QiReleaseEffect(l, Math.atan2(dir.y, dir.x), l.c));
    }
    for (let i = k.clouds.length - 1; i >= 0; i--) {
        const c = k.clouds[i];
        if ((c.age += dt) >= QI_CLOUD.life) { k.clouds.splice(i, 1); continue; }
        c.x += c.ux * QI_CLOUD.speed * dt; c.y += c.uy * QI_CLOUD.speed * dt;
        if ((c.tickT -= dt) > 0) continue;
        c.tickT = QI_CLOUD.tick;
        const dmg = qiDamage() * comboMult() * c.power * blessVal('qiCloud') * QI_CLOUD.tick;
        monsterGrid.forEachTouching(c, QI_CLOUD.r, m => { if (m.isAlive) m.takeDamage(dmg); });
    }
}
// 埋勁：怪身上一團慢慢轉的青色氣旋結（三道勾起來的氣、白亮的芯，外面一圈淡淡的青光）
const BURIED_LOOK = { box: 24, res: 3 };
const buriedSprite = spriteOnce(BURIED_LOOK.box * BURIED_LOOK.res, BURIED_LOOK.box * BURIED_LOOK.res, g => {
    const B = BURIED_LOOK.box;
    g.scale(BURIED_LOOK.res, BURIED_LOOK.res); g.translate(B / 2, B / 2);
    const glow = g.createRadialGradient(0, 0, 2, 0, 0, B / 2);
    glow.addColorStop(0, 'rgba(128, 222, 234, 0.55)'); glow.addColorStop(1, 'rgba(128, 222, 234, 0)');
    g.fillStyle = glow; g.beginPath(); g.arc(0, 0, B / 2, 0, Math.PI * 2); g.fill();
    g.lineCap = 'round';
    for (const [c, lw] of [[SHAPE_OUTLINE, 4], [QI_COLOR, 2.4], [QI_LIGHT, 0.9]]) {
        g.strokeStyle = c; g.lineWidth = lw;
        for (let i = 0; i < 3; i++) {
            const a = i * Math.PI * 2 / 3;
            g.beginPath(); g.moveTo(Math.cos(a) * 2, Math.sin(a) * 2);
            g.quadraticCurveTo(Math.cos(a + 0.9) * 8, Math.sin(a + 0.9) * 8, Math.cos(a + 1.9) * 8.5, Math.sin(a + 1.9) * 8.5);
            g.stroke();
        }
    }
    g.fillStyle = '#FFFFFF'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, 0, 2.4, 0, Math.PI * 2); g.fill(); g.stroke();
});
function drawBuried(ctx, k) {
    const img = buriedSprite(), base = ctx.getTransform(), B = BURIED_LOOK.box;
    for (const m of k.buried) if (inView(m.pos)) drawImageAt(ctx, base, img, m.pos.x, m.pos.y, worldTime * 4, 1, -B / 2, -B / 2, B, B);
    ctx.setTransform(base);
}
// 埋勁炸開：一圈往外擴的青色氣環，六道勾著的氣往外甩
class BuriedBurstEffect extends TimedEffect {
    constructor(at) { super(at, 0.35); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, e = 1 - (1 - k) * (1 - k), R = 8 + e * BURIED.r, { x, y } = this.pos;
        ctx.save(); ctx.lineCap = 'round';
        ctx.globalAlpha = (1 - k) * 0.7;
        ctx.drawImage(getGlowSprite(QI_COLOR), x - R * 1.2, y - R * 1.2, R * 2.4, R * 2.4);
        ctx.globalAlpha = 1 - k;
        for (const [c, lw] of [[SHAPE_OUTLINE, 5], [QI_COLOR, 3], ['#FFFFFF', 1.1]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
        for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3 + k * 2, r0 = R * 0.35, r1 = R * 0.9;
            for (const [c, lw] of [[SHAPE_OUTLINE, 4], [QI_LIGHT, 2]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath();
                ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
                ctx.quadraticCurveTo(x + Math.cos(a + 0.5) * r1 * 0.75, y + Math.sin(a + 0.5) * r1 * 0.75, x + Math.cos(a + 0.8) * r1, y + Math.sin(a + 0.8) * r1);
                ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 八卦掌：腳下的八卦一邊轉一邊撐大到整個範圍再淡掉，外緣八道往上崩的氣
class BaguaBurstEffect extends TimedEffect {
    constructor(p) { super({ x: p.pos.x, y: p.pos.y + p.imageHeight * 0.4 }, BAGUA_PALM.time); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, e = 1 - (1 - k) * (1 - k), R = BAGUA.min + e * (BAGUA_PALM.r - BAGUA.min), B = BAGUA.box * R / BAGUA.r, { x, y } = this.pos;
        ctx.save();
        ctx.translate(x, y); ctx.scale(1, GROUND_TILT);
        ctx.globalAlpha = (1 - k) * 0.6;
        ctx.drawImage(getGlowSprite(QI_COLOR), -R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
        ctx.globalAlpha = 1 - k; ctx.rotate(k * 1.2);
        ctx.drawImage(baguaSprite(), -B / 2, -B / 2, B, B);
        ctx.restore();
        ctx.save(); ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4 + Math.PI / 8, cx = x + Math.cos(a) * R, cy = y + Math.sin(a) * R * GROUND_TILT, up = 8 + e * 14;
            for (const [c, lw] of [[SHAPE_OUTLINE, 5], [QI_LIGHT, 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 4, cy - up); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 分浪：波分岔的地方一團青光，左右各甩出一道捲雲
class QiForkEffect extends TimedEffect {
    constructor(q, a) { super({ x: q.x, y: q.y }, 0.3); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 14 + k * 26;
        ctx.save(); ctx.globalAlpha = (1 - k) * 0.7;
        ctx.drawImage(getGlowSprite(QI_COLOR), x - R, y - R, R * 2, R * 2);
        ctx.globalAlpha = 1 - k;
        for (const s of [-1, 1]) {
            const a = this.a + s * SPLIT_WAVE.angle, d = 6 + k * 18;
            drawCloudCurl(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, 6, a, s, QI_LIGHT, 2.2);
        }
        ctx.restore();
    }
}
// 八門：從身上往八方竄出的青色氣線（深色描邊、白芯），線頭一個卦象（三爻，陽爻整條、陰爻斷開）
class GateLinesEffect extends TimedEffect {
    constructor(at, a) { super(at, EIGHT_GATES.show); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, L = EIGHT_GATES.len * Math.min(1, k * 3), { x, y } = this.pos;
        ctx.save(); ctx.lineCap = 'round'; ctx.globalAlpha = 1 - k * k;
        for (let i = 0; i < 8; i++) {
            const a = this.a + i * Math.PI / 4, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
            for (const [c, lw] of [[SHAPE_OUTLINE, 6], [QI_COLOR, 3.6], ['#FFFFFF', 1.2]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + ux * 14, y + uy * 14); ctx.lineTo(x + ux * L, y + uy * L); ctx.stroke();
            }
            TRIGRAMS[i].forEach((yang, j) => {
                const d = L + 4 + j * 4, cx = x + ux * d, cy = y + uy * d, h = 5;
                for (const [c, lw] of [[SHAPE_OUTLINE, 3.2], [QI_LIGHT, 1.6]]) {
                    ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath();
                    if (yang) { ctx.moveTo(cx - px * h, cy - py * h); ctx.lineTo(cx + px * h, cy + py * h); }
                    else { ctx.moveTo(cx - px * h, cy - py * h); ctx.lineTo(cx - px * 1.3, cy - py * 1.3); ctx.moveTo(cx + px * 1.3, cy + py * 1.3); ctx.lineTo(cx + px * h, cy + py * h); }
                    ctx.stroke();
                }
            });
        }
        ctx.restore();
    }
}
// 留掌：一隻立起來的青色氣掌浮在放波的地方（上下輕晃），腳下一圈氣環，掌外一道白光繞一圈算時間
function drawLingers(ctx, k) {
    const L = LINGER_PALM;
    ctx.save(); ctx.lineCap = 'round';
    for (const l of k.lingers) {
        if (!inView(l)) continue;
        const grow = Math.min(1, (L.delay - l.t) * 5), s = L.size * (0.6 + 0.4 * grow), hy = l.y - L.lift + Math.sin(worldTime * 8) * 2;
        ctx.globalAlpha = 0.5 * grow;
        ctx.drawImage(getGlowSprite(QI_COLOR), l.x - s * 1.4, hy - s * 1.4, s * 2.8, s * 2.8);
        ctx.globalAlpha = 0.8 * grow;
        for (const [c, lw] of [[SHAPE_OUTLINE, 4.4], [QI_COLOR, 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(l.x, l.y + 12, 16, 16 * GROUND_TILT, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.globalAlpha = 0.95 * grow;
        drawQiPalm(ctx, l.x, hy, -Math.PI / 2, s);
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(l.x, hy, s * 0.95, -Math.PI / 2, -Math.PI / 2 + (1 - l.t / L.delay) * Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
}
// 氣雲：一團青色的雲（幾顆疊起來的雲朵，底下深一階、頂上亮），裡面兩道慢慢轉的捲雲紋
const QI_CLOUD_LOOK = { w: 92, h: 56, res: 2 };
const qiCloudSprite = spriteOnce(QI_CLOUD_LOOK.w * QI_CLOUD_LOOK.res, QI_CLOUD_LOOK.h * QI_CLOUD_LOOK.res, g => {
    g.scale(QI_CLOUD_LOOK.res, QI_CLOUD_LOOK.res); g.translate(QI_CLOUD_LOOK.w / 2, QI_CLOUD_LOOK.h / 2 + 4);
    const puffs = [[-28, 6, 13], [-12, -5, 17], [9, -9, 17], [27, 3, 14], [0, 8, 16], [-18, 10, 11], [18, 11, 11]];
    g.fillStyle = SHAPE_OUTLINE;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r + 2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = QI_MID;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = QI_COLOR;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y - 3, r - 2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = QI_LIGHT;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x - r * 0.3, y - r * 0.45, r * 0.38, 0, Math.PI * 2); g.fill(); }
});
function drawQiClouds(ctx, k) {
    const img = qiCloudSprite(), C = QI_CLOUD, Lk = QI_CLOUD_LOOK;
    ctx.save();
    for (const c of k.clouds) {
        if (!inView(c)) continue;
        const fade = Math.min(1, c.age * 4, (C.life - c.age) * 2.5), w = C.r * 2 + 12, h = w * Lk.h / Lk.w, bob = Math.sin(c.age * 3) * 2;
        ctx.globalAlpha = 0.8 * fade;
        ctx.drawImage(img, c.x - w / 2, c.y - h / 2 + bob, w, h);
        for (const s of [-1, 1]) drawCloudCurl(ctx, c.x + s * 14, c.y + bob, 6, c.age * 3 * s, s, QI_LIGHT, 2);
    }
    ctx.restore();
}
// 氣絲：從胸口牽到怪身上的一條青色細絲（深色描邊、白芯），中段左右飄，怪那頭一團青光
function drawQiThreads(ctx, p, k) {
    const hx = p.pos.x, hy = p.pos.y - 6;
    ctx.save(); ctx.lineCap = 'round';
    for (const m of k.threads) {
        if (!m.isAlive) continue;
        // 兩個控制點往相反兩側飄（S 形），飄的幅度跟著距離變大：遠的那條也看得出是一條軟的絲
        const dx = m.pos.x - hx, dy = m.pos.y - hy, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d, sway = Math.sin(worldTime * 9 + m.pos.x * 0.05) * (6 + d * 0.12);
        const c1x = hx + dx / 3 + nx * sway, c1y = hy + dy / 3 + ny * sway, c2x = hx + dx * 2 / 3 - nx * sway, c2y = hy + dy * 2 / 3 - ny * sway;
        ctx.globalAlpha = 1;
        for (const [c, lw] of [[SHAPE_OUTLINE, 4.4], [QI_COLOR, 2.6], ['#FFFFFF', 0.9]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, m.pos.x, m.pos.y); ctx.stroke(); }
        ctx.globalAlpha = 0.7;
        ctx.drawImage(getGlowSprite(QI_COLOR), m.pos.x - 12, m.pos.y - 12, 24, 24);
    }
    ctx.restore();
}
// 御氣：轉彎的波後面拖一條彎彎的青色氣帶
function drawGuidedTrail(ctx, q) {
    if (q.path.length < 2 || !inView(q)) return;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [c, lw, al] of [[QI_COLOR, q.w * 0.5, 0.35], [QI_LIGHT, q.w * 0.18, 0.7]]) {
        ctx.globalAlpha = al; ctx.strokeStyle = c; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(q.path[0].x, q.path[0].y);
        for (const t of q.path) ctx.lineTo(t.x, t.y);
        ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    ctx.restore();
}

// 易筋經：回血，頭上展開一卷經書、綠色的氣往身上收
function runSutra(p) {
    const got = p.heal(p.maxHealth * blessVal('sutra'));
    if (!inView(p.pos)) return;
    gameState.visualEffects.push(new SutraEffect(p));
    if (got > 0) spawnFloatText(p.pos.x, p.pos.y - SUTRA_LOOK.textLift, `+${formatNumberK(got)}`, SUTRA_LOOK.heal, 12, 0.7);
}

// ---------- 拳影：朝右的拳頭貼圖（手腕纏白布、四根彎起來的指節、拇指壓在前面），畫的時候轉向飛的方向 ----------
const FIST_SPRITE = 96, FIST_SIZE = 22, FIST_GHOSTS = 3;
const fistSprites = spriteCache();
function fistSprite(kind) {
    return fistSprites.get(kind) || fistSprites.canvas(kind, FIST_SPRITE, FIST_SPRITE, g => {
        const [base, shade, light] = FIST_COLORS[kind];
        g.scale(FIST_SPRITE / 64, FIST_SPRITE / 64);
        g.lineJoin = 'round'; g.lineCap = 'round';
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3;
        // 手腕纏布
        g.fillStyle = '#FFF3E0';
        g.beginPath(); g.moveTo(6, 24); g.lineTo(20, 22); g.lineTo(20, 44); g.lineTo(6, 42); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#BCAAA4'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(10, 24); g.lineTo(13, 43); g.moveTo(15, 23); g.lineTo(18, 43); g.stroke();
        // 拳身：上緣是手背，右邊四個指節鼓起
        const grad = g.createLinearGradient(0, 10, 0, 54);
        grad.addColorStop(0, light); grad.addColorStop(0.35, base); grad.addColorStop(1, shade);
        g.fillStyle = grad; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3;
        g.beginPath();
        g.moveTo(18, 20);
        g.bezierCurveTo(22, 12, 34, 10, 42, 12);
        g.bezierCurveTo(52, 11, 58, 15, 58, 21);
        g.bezierCurveTo(61, 25, 61, 30, 57, 32);
        g.bezierCurveTo(61, 35, 61, 40, 56, 42);
        g.bezierCurveTo(59, 47, 55, 52, 47, 52);
        g.bezierCurveTo(37, 54, 26, 52, 18, 46);
        g.closePath(); g.fill(); g.stroke();
        // 指縫
        g.lineWidth = 2;
        g.beginPath();
        for (const y of [22, 32, 42]) { g.moveTo(46, y + 1); g.quadraticCurveTo(52, y - 1, 57, y); }
        g.stroke();
        // 拇指壓在指節前面
        g.fillStyle = base; g.lineWidth = 2.6;
        g.beginPath(); g.moveTo(24, 41); g.bezierCurveTo(30, 34, 42, 33, 48, 37); g.bezierCurveTo(51, 41, 47, 46, 40, 45); g.bezierCurveTo(34, 44, 28, 45, 23, 47); g.closePath(); g.fill(); g.stroke();
        // 亮部
        g.fillStyle = 'rgba(255,255,255,0.55)';
        g.beginPath(); g.ellipse(36, 17, 9, 3, -0.12, 0, Math.PI * 2); g.fill();
    });
}
// 餘勁：倒下那隻身上迸開一圈金橘的勁（短短幾道放射線），朝下一隻的方向拉出一道彎弧，看得出拳是從這裡彈出去的
const CARRY_FX = { time: 0.3, r: 14, rays: 6 };
class FistCarryEffect extends TimedEffect {
    constructor(pos, a) { super(pos, CARRY_FX.time); this.a = a; }
    draw(ctx) {
        const C = CARRY_FX, k = 1 - this.life / this.duration, { x, y } = this.pos, r = C.r * (0.6 + k * 0.8);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        for (let i = 0; i < C.rays; i++) {
            const b = this.a + Math.PI / C.rays + i * Math.PI * 2 / C.rays, r0 = r * 0.45;
            for (const [c, lw] of [[SHAPE_OUTLINE, 4.5], [FIST_COLORS.hero[0], 2]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.moveTo(x + Math.cos(b) * r0, y + Math.sin(b) * r0); ctx.lineTo(x + Math.cos(b) * r * 0.85, y + Math.sin(b) * r * 0.85); ctx.stroke();
            }
        }
        // 朝下一隻拉三道速度線（拳往那邊彈出去）
        const ux = Math.cos(this.a), uy = Math.sin(this.a), nx = -uy, ny = ux;
        for (const o of [-1, 0, 1]) {
            const s0 = r * (0.6 + Math.abs(o) * 0.3) + k * r, s1 = s0 + r * (1.2 - Math.abs(o) * 0.4), off = o * 5;
            for (const [c, lw] of [[SHAPE_OUTLINE, 5], [FIST_COLORS.hero[2], 2.4]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.moveTo(x + ux * s0 + nx * off, y + uy * s0 + ny * off); ctx.lineTo(x + ux * s1 + nx * off, y + uy * s1 + ny * off); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 旋風腿：殘影腰間伸出一條竹青的腿繞一整圈（腿尖一隻布鞋），腿掃過的地方留一道越來越淡的弧光。
// 腿長 r − shoe：鞋和弧光的外緣剛好到 r（踢得到的範圍）
const KICK_FX = { trail: 8, seg: 0.28, hip: 6, shoe: 5 };
class ImageKickEffect extends TimedEffect {
    constructor(pos, r, face) { super({ x: pos.x, y: pos.y }, IMAGE_KICK.time); this.r = r; this.dir = face < 0 ? -1 : 1; this.a0 = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x } = this.pos, y = this.pos.y - KICK_FX.hip, R = this.r - KICK_FX.shoe, d = this.dir;
        const a = this.a0 + d * k * Math.PI * 2, [robe, dark, light] = FIST_COLORS.image;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const fade = Math.min(1, this.life / this.duration * 3);
        for (const [c, extra] of [[SHAPE_OUTLINE, 3], [light, 0]]) {
            for (let i = 0; i < KICK_FX.trail; i++) {
                const t = i / KICK_FX.trail;
                ctx.globalAlpha = fade * 0.8 * (1 - t);
                ctx.strokeStyle = c; ctx.lineWidth = 9 * (1 - t * 0.6) + extra;
                const b1 = a - d * i * KICK_FX.seg, b0 = a - d * (i + 1) * KICK_FX.seg;
                ctx.beginPath(); ctx.arc(x, y, R, Math.min(b0, b1), Math.max(b0, b1)); ctx.stroke();
            }
        }
        ctx.globalAlpha = fade;
        const tx = x + Math.cos(a) * R, ty = y + Math.sin(a) * R;
        for (const [c, lw] of [[SHAPE_OUTLINE, 9], [robe, 5.5]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        }
        // 布鞋：鞋尖朝掃的方向，深色鞋底
        ctx.translate(tx, ty); ctx.rotate(a + d * Math.PI / 2);
        ctx.fillStyle = light; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-3, -3.5); ctx.lineTo(5, -3.5); ctx.bezierCurveTo(11, -3.5, 13, -0.5, 13, 2); ctx.bezierCurveTo(13, 4.5, 10, 5, 7, 5); ctx.lineTo(-3, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = dark; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-2, 3.6); ctx.lineTo(10, 3.6); ctx.stroke();
        ctx.restore();
    }
}
// 震腳：腳下一圈塵土環往外推到震的範圍（環上一團團揚起的土），地上蓋一個布鞋印、幾道短裂痕，碎石往外彈；鞋印最後才淡掉
// 裂痕 STOMP_CRACKS 道，大多往踩下去的方向（鞋尖）偏、長短不一（不要等距放射一圈：看起來像蜘蛛）
const STOMP_FEET = 10, STOMP_DUST = '#D7CCC8', STOMP_PRINT = 'rgba(215, 204, 200, 0.75)', STOMP_CRACKS = 4, STOMP_CRACK_SPREAD = 1.3;
const STOMP_RING_FROM = 0.3, STOMP_RING_EASE = 2, STOMP_PUFFS = 10, STOMP_PUFF_R = 7, STOMP_PUFF_ALPHA = 0.55;
class StompEffect extends TimedEffect {
    constructor(pos, r, a) {
        super(pos, STOMP.time);
        this.r = r; this.a = a;
        this.cracks = Array.from({ length: STOMP_CRACKS }, (_, i) => ({ a: a + (i === 0 ? Math.PI + (Math.random() - 0.5) : (Math.random() - 0.5) * 2 * STOMP_CRACK_SPREAD), len: 6 + Math.random() * 14 }));
        this.rocks = Array.from({ length: 5 }, () => ({ a: Math.random() * Math.PI * 2, s: 0.6 + Math.random() * 0.5 }));
    }
    draw(ctx) {
        const t = 1 - this.life / this.duration, ease = 1 - Math.pow(1 - t, STOMP_RING_EASE), { x, y } = this.pos, R = this.r * (STOMP_RING_FROM + (1 - STOMP_RING_FROM) * ease);
        ctx.save();
        ctx.lineCap = 'round';
        // 裂痕與鞋印（貼在地上，比環留得久）
        ctx.globalAlpha = Math.min(1, (1 - t) * 2.5);
        for (const [c, lw] of [[SHAPE_OUTLINE, 3.6], [STOMP_DUST, 1.6]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath();
            for (const k of this.cracks) {
                const l = k.len * Math.min(1, t * 4), cx = Math.cos(k.a), cy = Math.sin(k.a);
                ctx.moveTo(x + cx * 8, y + cy * 8); ctx.lineTo(x + cx * (8 + l * 0.5) + cy * 3, y + cy * (8 + l * 0.5) - cx * 1.5); ctx.lineTo(x + cx * (8 + l), y + cy * (8 + l));
            }
            ctx.stroke();
        }
        ctx.save();
        ctx.translate(x, y); ctx.rotate(this.a);
        ctx.fillStyle = STOMP_PRINT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(-7, -3.5); ctx.lineTo(3, -4); ctx.bezierCurveTo(9, -4, 10, -1, 10, 0.5); ctx.bezierCurveTo(10, 2.5, 8, 4, 3, 4); ctx.lineTo(-7, 3.5); ctx.bezierCurveTo(-10, 3, -10, -3, -7, -3.5); ctx.fill(); ctx.stroke();
        ctx.restore();
        // 塵土環：一圈往外推到 R（就是踩得到的範圍），越推越淡
        ctx.globalAlpha = (1 - t) * 0.9;
        ctx.save();
        ctx.translate(x, y);
        for (const [c, lw] of [[SHAPE_OUTLINE, 9 * (1 - t) + 3], [STOMP_DUST, 6 * (1 - t) + 1.5]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
        }
        // 環上揚起的土：一團團跟著環往外推、往上飄、變大變淡
        ctx.globalAlpha = (1 - t) * STOMP_PUFF_ALPHA;
        ctx.fillStyle = STOMP_DUST;
        for (let i = 0; i < STOMP_PUFFS; i++) {
            const a = this.a + i * Math.PI * 2 / STOMP_PUFFS, s = STOMP_PUFF_R * (0.6 + t);
            ctx.beginPath(); ctx.arc(Math.cos(a) * Math.max(0, R - s), Math.sin(a) * Math.max(0, R - s) - t * s, s, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        // 碎石：往外彈、拋起又落下
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = SCHOOLS.hardstyle.color; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        for (const o of this.rocks) {
            const d = R * 0.85, rx = x + Math.cos(o.a) * d, ry = y + Math.sin(o.a) * d - Math.sin(t * Math.PI) * 14 * o.s, s = 3 * o.s;
            ctx.beginPath(); ctx.moveTo(rx - s, ry + s * 0.6); ctx.lineTo(rx - s * 0.2, ry - s); ctx.lineTo(rx + s, ry - s * 0.2); ctx.lineTo(rx + s * 0.4, ry + s); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 一塊石秤砣（上窄下寬的梯形、中間一道箍、左邊一道亮面、頂上提把），底邊中點在 (x, y)，寬 w 高 h。
// WEIGHT 的數字都是寬或高的比例：top 頂邊半寬、handle 提把半寬、handleH 提把高、band 箍的半寬與高度、shine 亮面的上下兩點、line* 線寬
const CRUSH_STONE = '#78909C', CRUSH_BAND = '#546E7A', CRUSH_LIGHT = '#CFD8DC';
const WEIGHT = { top: 0.34, handle: 0.22, handleH: 1.5, band: 0.42, bandY: 0.5, shine: [[0.24, 0.82], [0.33, 0.2]], lineOut: 0.09, lineBand: 0.08, lineShine: 0.06, minOut: 1.2, minBand: 1, minShine: 0.8 };
function drawWeight(ctx, x, y, w, h) {
    const S = WEIGHT;
    ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = Math.max(S.minOut, w * S.lineOut);
    ctx.beginPath(); ctx.moveTo(x - w * S.handle, y - h); ctx.bezierCurveTo(x - w * S.handle, y - h * S.handleH, x + w * S.handle, y - h * S.handleH, x + w * S.handle, y - h); ctx.stroke();
    ctx.fillStyle = CRUSH_STONE;
    ctx.beginPath(); ctx.moveTo(x - w * S.top, y - h); ctx.lineTo(x + w * S.top, y - h); ctx.lineTo(x + w * 0.5, y); ctx.lineTo(x - w * 0.5, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = CRUSH_BAND; ctx.lineWidth = Math.max(S.minBand, w * S.lineBand);
    ctx.beginPath(); ctx.moveTo(x - w * S.band, y - h * S.bandY); ctx.lineTo(x + w * S.band, y - h * S.bandY); ctx.stroke();
    ctx.strokeStyle = CRUSH_LIGHT; ctx.lineWidth = Math.max(S.minShine, w * S.lineShine);
    const [[ax, ay], [bx, by]] = S.shine;
    ctx.beginPath(); ctx.moveTo(x - w * ax, y - h * ay); ctx.lineTo(x - w * bx, y - h * by); ctx.stroke();
}
// 頭上疊著的秤砣：一塊一塊往上疊，看得出還差幾塊
function drawCrushStacks(ctx, k) {
    if (!k.crushed.size) return;
    ctx.save();
    for (const m of k.crushed) {
        if (!inView(m.pos)) continue;
        const top = m.pos.y - (m.imageHeight || m.radius * 2.4) * 0.5 - CRUSH.lift;
        for (let i = 0; i < m.crushN; i++) drawWeight(ctx, m.pos.x, top - i * CRUSH.gap, CRUSH.w, CRUSH.h);
    }
    ctx.restore();
}
// 千斤墜砸下：一個大秤砣從頭頂高處直直落到那隻怪身上（落下時拖三道速度線），落地噴塵土、地面裂開，秤砣留著淡掉。
// CRUSH_FX：裂痕從大秤砣寬的 crackFrom 處往外裂、crackGrow 倍速長滿、在一半處折 crackBendX/Y；
// 塵土兩團從寬的 dustFrom 往外噴 dustSpread、往上 dustRise、半徑是高的 dustR→+dustGrow；速度線在 ±streakX 寬、從高的 streakTop 往上拖 drop 的 streakLen
const CRUSH_FX = { crackFrom: 0.4, crackGrow: 5, crackBendX: 3, crackBendY: 1.5, crackLine: 3.4, crackInner: 1.5, crackLenMin: 0.6, crackLenRand: 0.6, crackJitter: 0.6,
    dustFrom: 0.5, dustSpread: 0.6, dustRise: 6, dustY: 0.2, dustR: 0.35, dustGrow: 0.4, dustAlpha: 0.8, streakX: 0.3, streakTop: 1.6, streakLen: 0.35, streakLine: 2 };
class CrushDropEffect extends TimedEffect {
    constructor(m) {
        super({ x: m.pos.x, y: m.pos.y }, CRUSH.time);
        this.m = m;
        const F = CRUSH_FX;
        this.cracks = Array.from({ length: CRUSH.cracks }, (_, i) => ({ a: (i + Math.random() * F.crackJitter) * Math.PI * 2 / CRUSH.cracks, len: CRUSH.crack * (F.crackLenMin + Math.random() * F.crackLenRand) }));
    }
    draw(ctx) {
        const C = CRUSH, F = CRUSH_FX, el = this.duration - this.life, fallK = Math.min(1, el / C.fall), landed = el >= C.fall;
        const t = landed ? (el - C.fall) / (this.duration - C.fall) : 0;
        if (this.m.isAlive && !landed) { this.pos.x = this.m.pos.x; this.pos.y = this.m.pos.y; }
        const { x, y } = this.pos, w = C.w * C.big, h = C.h * C.big;
        ctx.save();
        ctx.lineCap = 'round';
        if (landed) {
            // 裂痕：從落點往外裂，折一下
            ctx.globalAlpha = Math.min(1, (1 - t) * 2);
            for (const [c, lw] of [[SHAPE_OUTLINE, F.crackLine], [STOMP_DUST, F.crackInner]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath();
                for (const k of this.cracks) {
                    const l = k.len * Math.min(1, t * F.crackGrow), cx = Math.cos(k.a), cy = Math.sin(k.a), r0 = w * F.crackFrom;
                    ctx.moveTo(x + cx * r0, y + cy * r0); ctx.lineTo(x + cx * (r0 + l * 0.5) + cy * F.crackBendX, y + cy * (r0 + l * 0.5) - cx * F.crackBendY); ctx.lineTo(x + cx * (r0 + l), y + cy * (r0 + l));
                }
                ctx.stroke();
            }
            // 塵土：兩團往左右噴
            ctx.globalAlpha = F.dustAlpha * (1 - t); ctx.fillStyle = STOMP_DUST;
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + s * w * (F.dustFrom + t * F.dustSpread), y - h * F.dustY - t * F.dustRise, h * (F.dustR + F.dustGrow * t), 0, Math.PI * 2); ctx.fill(); }
        }
        const sy = y - C.drop * (1 - fallK * fallK);
        ctx.globalAlpha = landed ? 1 - t : 1;
        if (!landed) {
            ctx.strokeStyle = CRUSH_LIGHT; ctx.lineWidth = F.streakLine;
            ctx.beginPath(); for (const dx of [-w * F.streakX, 0, w * F.streakX]) { ctx.moveTo(x + dx, sy - h * F.streakTop); ctx.lineTo(x + dx, sy - h * F.streakTop - C.drop * F.streakLen); } ctx.stroke();
        }
        drawWeight(ctx, x, sy, w, h);
        ctx.restore();
    }
}
// 畫一記飛行中的拳影：後面拖三個漸淡的殘影和兩道速度線
function drawFist(ctx, f) {
    const s = FIST_SIZE * f.scale, img = fistSprite(f.kind), [base, , light] = FIST_COLORS[f.kind];
    const c = Math.cos(f.a), sn = Math.sin(f.a), back = Math.min(FIST_GHOSTS, Math.hypot(f.x - f.fx, f.y - f.fy) / (s * FIST_GHOST_GAP));
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.drawImage(getGlowSprite(base), f.x - s, f.y - s, s * 2, s * 2);
    ctx.strokeStyle = light; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    for (const o of [-0.28, 0.28]) {
        const px = -sn * s * o, py = c * s * o;
        ctx.moveTo(f.x - c * s * 0.5 + px, f.y - sn * s * 0.5 + py);
        ctx.lineTo(f.x - c * s * (0.5 + back * 0.5) + px, f.y - sn * s * (0.5 + back * 0.5) + py);
    }
    ctx.stroke();
    // 往左飛的拳上下翻過來，拇指才不會跑到上面
    for (let i = Math.floor(back); i >= 0; i--) {
        ctx.save();
        ctx.globalAlpha = i === 0 ? 1 : FIST_GHOST_ALPHA / i;
        ctx.translate(f.x - c * s * FIST_GHOST_GAP * i, f.y - sn * s * FIST_GHOST_GAP * i); ctx.rotate(f.a);
        if (c < 0) ctx.scale(1, -1);
        ctx.drawImage(img, -s * 0.6, -s / 2, s, s);
        ctx.restore();
    }
    ctx.restore();
}
const FIST_GHOST_ALPHA = 0.32, FIST_GHOST_GAP = 0.45;

// 拳影打中：一朵往外炸的星形拳花，加幾道往前噴的速度線
class FistImpactEffect extends TimedEffect {
    constructor(pos, a, scale, kind) { super(pos, 0.22); this.a = a; this.scale = scale; this.kind = kind; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, s = this.scale, [base, , light] = FIST_COLORS[this.kind], { x, y } = this.pos;
        const r = (9 + 9 * k) * s;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = light; ctx.strokeStyle = base; ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
            const rr = i % 2 === 0 ? r : r * 0.45, a = this.a + i * Math.PI / 8;
            ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = light; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = -2; i <= 2; i++) {
            const a = this.a + i * 0.35, r0 = r * 1.1, r1 = r * (1.6 + 0.4 * (2 - Math.abs(i)) / 2);
            ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
            ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        }
        ctx.stroke();
        ctx.restore();
    }
}
// 崩拳：拳勁在怪身上炸開 —— 中間一團壓縮的白光、一圈被震碎的空氣（環的內緣是一塊塊碎片）、
// 一圈往外噴的集中線（漫畫的打擊框），打的那一側噴得最長
const HEAVY_FIST_TIME = 0.32, HEAVY_FIST_SHARDS = 10, HEAVY_FIST_LINES = 14;
class HeavyFistEffect extends TimedEffect {
    constructor(pos, radius, a) {
        super(pos, HEAVY_FIST_TIME); this.radius = radius; this.a = a;
        this.lines = Array.from({ length: HEAVY_FIST_LINES }, (_, i) => ({ a: i / HEAVY_FIST_LINES * Math.PI * 2 + Math.random() * 0.3, len: 0.5 + Math.random() * 0.5 }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, fade = 1 - k, e = 1 - fade * fade, r = this.radius * (0.35 + 0.65 * e), { x, y } = this.pos;
        const [base, shade, light] = FIST_COLORS.hero;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // 壓縮的白光：一開始最亮，很快縮掉
        ctx.globalAlpha = Math.max(0, 1 - k * 2.5);
        ctx.drawImage(getGlowSprite(light), x - r, y - r, r * 2, r * 2);
        ctx.fillStyle = '#FFFDF5';
        ctx.beginPath(); ctx.arc(x, y, r * 0.35 * (1 - k), 0, Math.PI * 2); ctx.fill();
        // 集中線：往外噴，朝出拳方向的那幾道最長
        ctx.globalAlpha = fade;
        for (const [col, lw] of [[SHAPE_OUTLINE, 3.6], [light, 1.8]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw * fade + 0.6;
            ctx.beginPath();
            for (const l of this.lines) {
                const forward = 1 + 0.8 * Math.max(0, Math.cos(l.a - this.a)), r0 = r * (0.9 + 0.2 * k), r1 = r0 + r * 0.55 * l.len * forward;
                ctx.moveTo(x + Math.cos(l.a) * r0, y + Math.sin(l.a) * r0);
                ctx.lineTo(x + Math.cos(l.a) * r1, y + Math.sin(l.a) * r1);
            }
            ctx.stroke();
        }
        // 被震碎的空氣：一圈環，內緣是一塊塊往外推的三角碎片
        for (const [col, lw] of [[SHAPE_OUTLINE, 6 * fade + 2.5], [base, 4 * fade + 1]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = light; ctx.strokeStyle = shade; ctx.lineWidth = 1.2;
        for (let i = 0; i < HEAVY_FIST_SHARDS; i++) {
            const a = i / HEAVY_FIST_SHARDS * Math.PI * 2 + this.a, w = 0.18, d = r * 0.72;
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(a - w) * r, y + Math.sin(a - w) * r);
            ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
            ctx.lineTo(x + Math.cos(a + w) * r, y + Math.sin(a + w) * r);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 被打飛的怪撞上別的怪：一朵白金色的大撞擊花，碎片往兩側噴
class CollisionEffect extends TimedEffect {
    constructor(pos, a) {
        super(pos, 0.32); this.a = a;
        this.bits = Array.from({ length: 6 }, (_, i) => ({ a: a + Math.PI / 2 * (i % 2 ? 1 : -1) + (Math.random() - 0.5) * 1.2, v: 40 + Math.random() * 40, spin: Math.random() * 6 }));
        this.spikes = Array.from({ length: 10 }, () => 0.75 + Math.random() * 0.5);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, r = 10 + 12 * Math.min(1, k * 3);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite('#FFE0B2'), x - r * 2, y - r * 2, r * 4, r * 4);
        ctx.fillStyle = '#FFF8E1'; ctx.strokeStyle = '#FFB74D'; ctx.lineWidth = 3;
        ctx.beginPath();
        this.spikes.forEach((m, i) => {
            const a = this.a + i * Math.PI / 5;
            ctx.lineTo(x + Math.cos(a) * r * m, y + Math.sin(a) * r * m);
            ctx.lineTo(x + Math.cos(a + Math.PI / 10) * r * 0.4, y + Math.sin(a + Math.PI / 10) * r * 0.4);
        });
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FFCC80'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        for (const b of this.bits) {
            const d = b.v * k, bx = x + Math.cos(b.a) * d, by = y + Math.sin(b.a) * d, a = b.spin * k;
            ctx.beginPath();
            ctx.moveTo(bx + Math.cos(a) * 3.5, by + Math.sin(a) * 3.5);
            ctx.lineTo(bx + Math.cos(a + 2.2) * 2.5, by + Math.sin(a + 2.2) * 2.5);
            ctx.lineTo(bx + Math.cos(a + 4) * 2.5, by + Math.sin(a + 4) * 2.5);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 流星落地：一閃金光，地上砸出一個坑（深色坑底、亮色坑緣），坑緣往外裂出幾道透著金光的裂縫，
// 一圈金橘色的衝擊波推到砸出的半徑，幾塊碎石往外蹦起來再落下。地面上的形狀都壓成俯視的橢圓（GROUND_TILT）
const METEOR_FX = { time: 0.55, cracks: 7, rocks: 6, crater: 0.42, flash: 0.25, ring0: 0.3, hop: 26,
    pit: 'rgba(62, 39, 35, 0.75)', rim: '#A1887F', glow: '#FFE0B2', ring: '#FFB74D', ringCore: '#FFF3C4', vein: '#FFCC80', rock: '#8D6E63', rockLit: '#BCAAA4' };
class MeteorImpactEffect extends TimedEffect {
    constructor(pos, r) {
        super(pos, METEOR_FX.time); this.r = r;
        const S = METEOR_FX;
        this.cracks = Array.from({ length: S.cracks }, (_, i) => {
            const a = (i + Math.random() * 0.6) / S.cracks * Math.PI * 2, len = 0.55 + Math.random() * 0.35;
            return { a, len, kink: (Math.random() - 0.5) * 0.5 };
        });
        this.rocks = Array.from({ length: S.rocks }, () => ({ a: Math.random() * Math.PI * 2, v: 0.6 + Math.random() * 0.5, s: 2.5 + Math.random() * 2, spin: Math.random() * 8 }));
    }
    draw(ctx) {
        const S = METEOR_FX, k = 1 - this.life / this.duration, { x, y } = this.pos, r = this.r, tilt = GROUND_TILT;
        const fade = Math.min(1, (1 - k) / 0.4);
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (k < S.flash) {
            const f = 1 - k / S.flash, gr = r * (0.6 + k * 2);
            ctx.globalAlpha = f;
            ctx.drawImage(getGlowSprite(S.glow), x - gr, y - gr, gr * 2, gr * 2);
        }
        ctx.globalAlpha = fade;
        // 坑
        const cr = r * S.crater;
        ctx.fillStyle = S.pit; ctx.strokeStyle = S.rim; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(x, y, cr, cr * tilt, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // 裂縫：深色描邊＋透出來的金光，從坑緣往外
        for (const [col, lw] of [[SHAPE_OUTLINE, 3.6], [S.vein, 1.6]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath();
            for (const c of this.cracks) {
                const grow = Math.min(1, k * 4), a1 = c.a + c.kink;
                ctx.moveTo(x + Math.cos(c.a) * cr, y + Math.sin(c.a) * cr * tilt);
                ctx.lineTo(x + Math.cos(c.a) * r * c.len * 0.65 * grow, y + Math.sin(c.a) * r * c.len * 0.65 * tilt * grow);
                ctx.lineTo(x + Math.cos(a1) * r * c.len * grow, y + Math.sin(a1) * r * c.len * tilt * grow);
            }
            ctx.stroke();
        }
        // 衝擊波
        const rr = r * (S.ring0 + (1 - S.ring0) * Math.min(1, k * 2.2));
        ctx.globalAlpha = fade * (1 - k * 0.6);
        for (const [col, lw] of [[SHAPE_OUTLINE, 6 * (1 - k) + 2], [S.ring, 4 * (1 - k) + 1], [S.ringCore, 1.4 * (1 - k) + 0.4]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.ellipse(x, y, rr, rr * tilt, 0, 0, Math.PI * 2); ctx.stroke();
        }
        // 碎石：往外蹦、拋物線落下
        ctx.globalAlpha = fade;
        for (const b of this.rocks) {
            const d = r * b.v * k, bx = x + Math.cos(b.a) * d, by = y + Math.sin(b.a) * d * tilt - S.hop * 4 * k * (1 - k), a = b.spin * k;
            ctx.fillStyle = S.rock; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
            ctx.beginPath();
            for (let j = 0; j < 5; j++) {
                const aa = a + j * Math.PI * 2 / 5, rad = b.s * (j % 2 ? 0.75 : 1.1);
                if (j === 0) ctx.moveTo(bx + Math.cos(aa) * rad, by + Math.sin(aa) * rad); else ctx.lineTo(bx + Math.cos(aa) * rad, by + Math.sin(aa) * rad);
            }
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = S.rockLit;
            ctx.beginPath(); ctx.arc(bx - b.s * 0.3, by - b.s * 0.3, b.s * 0.35, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }
}
// 移形換影：幾片竹葉繞著一陣旋風往中間捲進去，捲到中間一閃白光，新殘影就在那裡（殘影本身照一般的殘影畫）
const SWAP_FX = { time: 0.38, leaves: 5, r0: 26, turns: 1.1, leafL: 7, leafW: 2.6, arcs: 3,
    leaf: '#9CCC65', leafLit: '#DCEDC8', vein: '#558B2F', wind: '#F1F8E9', flash: '#F1F8E9' };
class SwapEffect extends TimedEffect {
    constructor(pos) { super(pos, SWAP_FX.time); this.spin = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const S = SWAP_FX, k = 1 - this.life / this.duration, { x, y } = this.pos, cy = y - 6;
        ctx.save();
        ctx.lineCap = 'round';
        // 旋風：幾道往中間收的弧
        ctx.globalAlpha = 0.8 * (1 - k);
        for (let i = 0; i < S.arcs; i++) {
            const rad = S.r0 * (1 - k * 0.7) * (0.6 + i * 0.2), a0 = this.spin + i * 2.1 + k * S.turns * Math.PI * 2;
            for (const [col, lw] of [[SHAPE_OUTLINE, 3.4], [S.wind, 1.6]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.ellipse(x, cy, rad, rad * 0.55, 0, a0, a0 + 1.6); ctx.stroke();
            }
        }
        // 竹葉：尖長的葉子，一條葉脈，沿螺旋往中間捲、越捲越小
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        for (let i = 0; i < S.leaves; i++) {
            const a = this.spin + i / S.leaves * Math.PI * 2 + k * S.turns * Math.PI * 2, rad = S.r0 * (1 - k), s = 1 - k * 0.5;
            const lx = x + Math.cos(a) * rad, ly = cy + Math.sin(a) * rad * 0.55, rot = a + Math.PI / 2;
            ctx.save();
            ctx.translate(lx, ly); ctx.rotate(rot); ctx.scale(s, s);
            ctx.fillStyle = S.leaf; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(-S.leafL, 0);
            ctx.quadraticCurveTo(0, -S.leafW * 1.6, S.leafL, 0);
            ctx.quadraticCurveTo(0, S.leafW * 1.6, -S.leafL, 0);
            ctx.fill(); ctx.stroke();
            ctx.strokeStyle = S.vein; ctx.lineWidth = 0.8;
            ctx.beginPath(); ctx.moveTo(-S.leafL * 0.8, 0); ctx.lineTo(S.leafL * 0.8, 0); ctx.stroke();
            ctx.fillStyle = S.leafLit;
            ctx.beginPath(); ctx.ellipse(-S.leafL * 0.2, -S.leafW * 0.45, S.leafL * 0.35, S.leafW * 0.3, 0, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }
        // 捲到中間：一閃白光
        if (k > 0.6) {
            const f = (k - 0.6) / 0.4, gr = 10 + 14 * f;
            ctx.globalAlpha = 1 - f;
            ctx.drawImage(getGlowSprite(S.flash), x - gr, cy - gr, gr * 2, gr * 2);
        }
        ctx.restore();
    }
}
// 衝撞撞開怪：撞到的那一側噴出幾朵塵土雲（每朵是三團疊起來的土，上緣亮、下緣暗）和幾顆蹦起來的碎石
const DUST_LOBES = [[0, 0, 1], [-0.7, 0.25, 0.75], [0.65, 0.3, 0.7]];
class DustPuffEffect extends TimedEffect {
    constructor(pos, a) {
        super(pos, 0.4);
        this.puffs = Array.from({ length: 3 }, () => ({ a: a + (Math.random() - 0.5) * 1.8, v: 18 + Math.random() * 18, r: 3 + Math.random() * 1.5 }));
        this.rocks = Array.from({ length: 2 }, () => ({ a: a + (Math.random() - 0.5) * 1.2, v: 30 + Math.random() * 20, h: 6 + Math.random() * 6, spin: Math.random() * 6 }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, e = 1 - (1 - k) ** 2;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.9;
        const lobes = (pad, fill, dy, shrink) => {
            for (const p of this.puffs) {
                const d = p.v * e, cx = x + Math.cos(p.a) * d, cy = y + Math.sin(p.a) * d - k * 6, r = p.r * (1 + k * 1.3);
                for (const [ox, oy, s] of DUST_LOBES) {
                    ctx.beginPath(); ctx.arc(cx + ox * r, cy + oy * r + dy * r, r * s * shrink + pad, 0, Math.PI * 2);
                    if (fill) { ctx.fillStyle = fill; ctx.fill(); } else ctx.stroke();
                }
            }
        };
        // 先描外框、再填底色、最後蓋上緣的亮面：三團接起來是一整朵
        ctx.strokeStyle = '#6D4C41'; ctx.lineWidth = 2.4;
        lobes(0, null, 0, 1);
        lobes(0, '#BCAAA4', 0, 1);
        lobes(0, '#EFEBE9', -0.22, 0.6);
        ctx.fillStyle = '#8D6E63'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (const rk of this.rocks) {
            const rx = x + Math.cos(rk.a) * rk.v * e, ry = y + Math.sin(rk.a) * rk.v * e - Math.sin(k * Math.PI) * rk.h, a = rk.spin + k * 8;
            ctx.beginPath();
            ctx.moveTo(rx + Math.cos(a) * 2.8, ry + Math.sin(a) * 2.8);
            ctx.lineTo(rx + Math.cos(a + 2.1) * 2.2, ry + Math.sin(a + 2.1) * 2.2);
            ctx.lineTo(rx + Math.cos(a + 4.2) * 2.5, ry + Math.sin(a + 4.2) * 2.5);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 金鐘：鐘口朝下的銅鐘（頂上掛環、鐘身漸層、鐘口一圈厚邊、底下一顆鐘錘） ----------
function bellPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x - 0.34 * s, y - 0.42 * s);
    ctx.bezierCurveTo(x - 0.34 * s, y - 0.8 * s, x + 0.34 * s, y - 0.8 * s, x + 0.34 * s, y - 0.42 * s);
    ctx.bezierCurveTo(x + 0.36 * s, y - 0.05 * s, x + 0.4 * s, y + 0.22 * s, x + 0.56 * s, y + 0.38 * s);
    ctx.lineTo(x - 0.56 * s, y + 0.38 * s);
    ctx.bezierCurveTo(x - 0.4 * s, y + 0.22 * s, x - 0.36 * s, y - 0.05 * s, x - 0.34 * s, y - 0.42 * s);
    ctx.closePath();
}
function drawBell(ctx, x, y, s) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = Math.max(1.2, s * 0.08);
    ctx.beginPath(); ctx.arc(x, y - 0.82 * s, 0.1 * s, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#8D6E63';
    ctx.beginPath(); ctx.arc(x, y + 0.48 * s, 0.11 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const grad = ctx.createLinearGradient(x - 0.5 * s, 0, x + 0.5 * s, 0);
    grad.addColorStop(0, '#E0A82E'); grad.addColorStop(0.4, '#FFE082'); grad.addColorStop(1, '#C88A1E');
    ctx.fillStyle = grad;
    bellPath(ctx, x, y, s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#C88A1E';
    ctx.beginPath(); ctx.rect(x - 0.56 * s, y + 0.26 * s, 1.12 * s, 0.12 * s); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#A0701A'; ctx.lineWidth = Math.max(1, s * 0.05);
    ctx.beginPath(); ctx.moveTo(x - 0.33 * s, y - 0.2 * s); ctx.lineTo(x + 0.33 * s, y - 0.2 * s); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.ellipse(x - 0.14 * s, y - 0.45 * s, 0.07 * s, 0.18 * s, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// 金鐘碎掉：一聲「鐺」的金色音環，鐘的碎片轉著飛出去
class BellShatterEffect extends TimedEffect {
    constructor(pos) {
        super(pos, 0.5);
        this.shards = Array.from({ length: 8 }, (_, i) => ({ a: i * Math.PI / 4 + Math.random() * 0.4, v: 50 + Math.random() * 40, spin: (Math.random() - 0.5) * 12 }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 3;
        for (let i = 0; i < 2; i++) { const r = 14 + (k + i * 0.25) * 34; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = '#FFCA28'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        for (const s of this.shards) {
            const d = s.v * k, sx = x + Math.cos(s.a) * d, sy = y + Math.sin(s.a) * d + k * k * 20, a = s.spin * k;
            ctx.beginPath();
            ctx.moveTo(sx + Math.cos(a) * 5, sy + Math.sin(a) * 5);
            ctx.lineTo(sx + Math.cos(a + 1.8) * 3, sy + Math.sin(a + 1.8) * 3);
            ctx.lineTo(sx + Math.cos(a + 3.3) * 4, sy + Math.sin(a + 3.3) * 4);
            ctx.lineTo(sx + Math.cos(a + 4.8) * 2.5, sy + Math.sin(a + 4.8) * 2.5);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// ---------- 易筋經：武僧頭上一卷經書從中間往兩邊展開（木軸、黃紙、直排的經文），一圈綠色的氣從外面收進身體 ----------
// lift：經書浮在頭上連擊數字的上面，不蓋住數字
const SUTRA_LOOK = { time: 0.9, open: 0.22, lift: 62, w: 46, h: 20, roller: 4, motes: 8, ring: 34, paper: '#FFF3C4', ink: '#6D4C41', wood: '#8D6E63', knob: '#FFCA28', glow: '#FFE082', heal: '#A5D6A7', textLift: 90 };
class SutraEffect extends TimedEffect {
    constructor(p) { super(p.pos, SUTRA_LOOK.time); this.p = p; this.rot = Math.random() * Math.PI; }
    draw(ctx) {
        const L = SUTRA_LOOK, el = this.duration - this.life, k = el / this.duration, x = this.p.pos.x, y = this.p.pos.y;
        const open = Math.min(1, el / L.open), fade = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.save();
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        // 綠色的氣：一圈光點從外往身上收
        ctx.globalAlpha = fade;
        for (let i = 0; i < L.motes; i++) {
            const a = this.rot + i / L.motes * Math.PI * 2 + k * 2, r = L.ring * (1 - k);
            ctx.fillStyle = L.heal; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, y - 8 + Math.sin(a) * r * 0.6, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        // 經書：先亮一圈金光，紙從中間往兩邊拉開
        const cy = y - L.lift, half = (L.w / 2) * open, hh = L.h / 2;
        ctx.globalAlpha = fade * 0.55;
        const g = L.w * 1.4; ctx.drawImage(getGlowSprite(L.glow), x - g / 2, cy - g / 2, g, g);
        ctx.globalAlpha = fade;
        ctx.fillStyle = L.paper; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.rect(x - half, cy - hh, half * 2, hh * 2); ctx.fill(); ctx.stroke();
        // 直排的經文：每一行幾小段墨線，紙拉開到哪就露到哪
        ctx.strokeStyle = L.ink; ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let c = -2; c <= 2; c++) {
            const cx = x + c * 7.5;
            if (Math.abs(cx - x) > half - 4) continue;
            for (let r = 0; r < 3; r++) { const ty = cy - hh + 4 + r * 4.6; ctx.moveTo(cx, ty); ctx.lineTo(cx, ty + 2.6); }
        }
        ctx.stroke();
        // 兩根木軸，軸頭是金色的
        for (const s of [-1, 1]) {
            const rx = x + s * (half + L.roller / 2);
            ctx.fillStyle = L.wood; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.rect(rx - L.roller / 2, cy - hh - 3, L.roller, hh * 2 + 6); ctx.fill(); ctx.stroke();
            ctx.fillStyle = L.knob;
            for (const e of [-1, 1]) { ctx.beginPath(); ctx.arc(rx, cy + e * (hh + 4), 2.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        }
        ctx.restore();
    }
}

// ---------- 氣功的形：一隻青色的大手掌、祥雲捲 ----------
// 掌的貼圖：張開的手掌（指尖朝右、掌心朝畫面），掌紋、指節、亮部。氣功波、出掌、爆勁的掌印都是它。
// 單位：掌心在原點，含拇指橫跨 span 個單位（畫的時候拿來換算大小）
const QI_PALM = { box: 72, res: 3, span: 40 };
const QI_COLOR = '#80DEEA', QI_LIGHT = '#E0F7FA', QI_MID = '#26C6DA', QI_DEEP = '#00838F';
const QI_FINGERS = [[-10.5, -25, 6], [-3.5, -31, 6.4], [3.5, -30, 6.2], [10.5, -23, 5.6]];
const qiPalmSprite = spriteOnce(QI_PALM.box * QI_PALM.res, QI_PALM.box * QI_PALM.res, g => {
    g.scale(QI_PALM.res, QI_PALM.res);
    g.translate(QI_PALM.box / 2, QI_PALM.box / 2);
    g.rotate(Math.PI / 2);   // 下面照「指尖朝上」畫，轉成指尖朝右
    g.lineCap = 'round'; g.lineJoin = 'round';
    const palm = () => {
        g.beginPath();
        g.moveTo(-13, -8); g.lineTo(13, -8); g.lineTo(13.5, 8);
        g.quadraticCurveTo(13, 18, 6, 22); g.lineTo(-6, 22); g.quadraticCurveTo(-13, 18, -13.5, 8);
        g.closePath();
    };
    const digits = (pad, style) => {
        g.strokeStyle = style;
        for (const [x, top, w] of QI_FINGERS) { g.lineWidth = w + pad; g.beginPath(); g.moveTo(x, -4); g.lineTo(x, top); g.stroke(); }
        g.lineWidth = 6.6 + pad; g.beginPath(); g.moveTo(-11, 9); g.lineTo(-21, -5); g.stroke();
    };
    const grad = g.createRadialGradient(0, 2, 2, 0, -4, 34);
    grad.addColorStop(0, QI_LIGHT); grad.addColorStop(0.45, QI_COLOR); grad.addColorStop(1, QI_MID);
    // 先描整隻手的外框，再整隻填色蓋上去：手指和掌心接起來的地方不留線
    digits(3.4, SHAPE_OUTLINE);
    palm(); g.lineWidth = 3.4; g.strokeStyle = SHAPE_OUTLINE; g.stroke();
    digits(0, grad);
    palm(); g.fillStyle = grad; g.fill();
    // 掌紋：感情線、智慧線、生命線；指節
    g.strokeStyle = QI_DEEP; g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(13, -1); g.quadraticCurveTo(4, 0, -4, -7);
    g.moveTo(-10, -1); g.quadraticCurveTo(0, 2, 11, 6);
    g.moveTo(-10, -2); g.quadraticCurveTo(-4, 8, -5, 20);
    g.stroke();
    g.lineWidth = 1;
    g.beginPath();
    for (const [x, top, w] of QI_FINGERS) for (const j of [0.38, 0.68]) { const y = -4 + (top + 4) * j; g.moveTo(x - w * 0.28, y); g.lineTo(x + w * 0.28, y); }
    g.stroke();
    // 亮部：掌心一塊、指尖各一點
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath(); g.ellipse(5, -1, 2.6, 6, 0.25, 0, Math.PI * 2); g.fill();
    for (const [x, top] of QI_FINGERS) { g.beginPath(); g.ellipse(x + 0.8, top + 2, 0.9, 1.6, 0, 0, Math.PI * 2); g.fill(); }
});
// 掌心在 (x, y)、指尖朝 a 的方向；size：含拇指橫跨多寬
function drawQiPalm(ctx, x, y, a, size) {
    const s = size / QI_PALM.span, B = QI_PALM.box * s;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.drawImage(qiPalmSprite(), -B / 2, -B / 2, B, B);
    ctx.restore();
}
// 祥雲捲：一條往後甩的尾巴接一圈往內收的螺旋（氣功專用的形狀：出掌往後噴的氣、爆勁、回龍勁折返）
const CLOUD_CURL_TURN = Math.PI * 1.5, CLOUD_CURL_STEPS = 14;
function cloudCurlPath(ctx, x, y, s, a, dir) {
    const sx = x + Math.cos(a) * s, sy = y + Math.sin(a) * s, tx = -Math.sin(a) * dir, ty = Math.cos(a) * dir;
    ctx.beginPath();
    ctx.moveTo(sx - tx * s * 1.6, sy - ty * s * 1.6);
    for (let i = 0; i <= CLOUD_CURL_STEPS; i++) {
        const t = i / CLOUD_CURL_STEPS, ang = a + dir * t * CLOUD_CURL_TURN, r = s * (1 - t * 0.72);
        ctx.lineTo(x + Math.cos(ang) * r, y + Math.sin(ang) * r);
    }
}
function drawCloudCurl(ctx, x, y, s, a, dir, col, lw) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [c, w] of [[SHAPE_OUTLINE, lw + 2.6], [col, lw]]) {
        ctx.strokeStyle = c; ctx.lineWidth = w;
        cloudCurlPath(ctx, x, y, s, a, dir); ctx.stroke();
    }
}
// 出掌：手掌在身前亮一下往前推，身後往兩邊噴出兩團祥雲（反作用力），前方一道半圈氣浪
const QI_RELEASE_TIME = 0.32;
class QiReleaseEffect extends TimedEffect {
    constructor(pos, a, power) { super(pos, QI_RELEASE_TIME); this.a = a; this.power = power; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, fade = 1 - k, e = 1 - fade * fade, { x, y } = this.pos, a = this.a;
        const ux = Math.cos(a), uy = Math.sin(a), size = 22 + this.power * 7, push = 12 + e * 24;
        ctx.save();
        ctx.globalAlpha = fade * 0.7;
        ctx.drawImage(getGlowSprite(QI_COLOR), x + ux * push - size, y + uy * push - size, size * 2, size * 2);
        for (const s of [-1, 1]) {
            const ang = a + Math.PI + s * 0.75, d = 8 + e * 22;
            ctx.globalAlpha = fade;
            drawCloudCurl(ctx, x + Math.cos(ang) * d, y + Math.sin(ang) * d, 5 + this.power * 1.5, ang - s * 1.2, -s, QI_LIGHT, 2.2);
        }
        const r = 16 + e * (20 + this.power * 10);
        for (const [col, lw] of [[SHAPE_OUTLINE, 5 * fade + 2.5], [QI_COLOR, 3.5 * fade + 1]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.arc(x, y, r, a - 1.2, a + 1.2); ctx.stroke();
        }
        ctx.globalAlpha = Math.min(1, fade * 1.8);
        drawQiPalm(ctx, x + ux * push, y + uy * push, a, size);
        ctx.restore();
    }
}
// 傳說「爆勁」：掌印到了盡頭往下一拍（先放大再縮回）、一圈祥雲往外翻、一道青色氣浪
const QI_BURST_COLOR = QI_COLOR, QI_BURST_TIME = 0.45, QI_BURST_EASE = 2, QI_BURST_CURLS = 8;
class QiBurstEffect extends TimedEffect {
    constructor(pos, radius, a) { super(pos, QI_BURST_TIME); this.radius = radius; this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, fade = 1 - k;
        const r = this.radius * (1 - Math.pow(1 - k, QI_BURST_EASE));
        ctx.save();
        ctx.globalAlpha = fade * 0.8;
        ctx.drawImage(getGlowSprite(QI_BURST_COLOR), x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6);
        for (const [col, lw] of [[SHAPE_OUTLINE, 7 * fade + 2.5], [QI_BURST_COLOR, 5 * fade + 1]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = fade;
        for (let i = 0; i < QI_BURST_CURLS; i++) {
            const ang = i / QI_BURST_CURLS * Math.PI * 2 + this.a, dir = i % 2 ? 1 : -1;
            drawCloudCurl(ctx, x + Math.cos(ang) * r, y + Math.sin(ang) * r, 4 + 5 * fade, ang + dir * k * 3, dir, QI_LIGHT, 2.2);
        }
        const slam = 1.45 - 0.45 * Math.min(1, k * 4);
        ctx.globalAlpha = Math.min(1, fade * 1.6);
        drawQiPalm(ctx, x, y, this.a, this.radius * 0.85 * slam);
        ctx.restore();
    }
}

// ---------- 殘影、分身：染成竹青色的武僧本人，出拳那一下往前探 ----------
// 平常只是淡淡的人形（一排排疊起來才看得出一個個殘影），出拳那一下往前探、身上亮一下
const IMAGE_ALPHA = 0.5, CLONE_ALPHA = 0.75, IMAGE_TINT_STRENGTH = 0.5, PUNCH_LEAN = 4;
function drawFigure(ctx, p, fig, tint, alpha) {
    if (!p.image || !inView(fig.pos)) return;
    const w = p.imageWidth, h = p.imageHeight, flipped = fig.face < 0;
    const lean = fig.flash > 0 ? PUNCH_LEAN * (fig.face < 0 ? -1 : 1) : 0;
    if (fig.flash > 0) {
        ctx.globalAlpha = Math.min(1, alpha * 1.5);
        ctx.drawImage(getGlowSprite(tint), fig.pos.x - w * 0.5 + lean, fig.pos.y - h * 0.45, w, h * 0.9);
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(getSprite(p.image, w, h, tint, IMAGE_TINT_STRENGTH, flipped), fig.pos.x - w / 2 + lean, fig.pos.y - h / 2, w, h);
}
function drawMonkGround(ctx) {
    const k = monkState(), p = gameState.player;
    if (!p) return;
    ctx.save();
    if (k.prints.length) drawPrints(ctx, k);
    if (bl('linkedShadows') && p.isAlive) drawLinks(ctx, k, p);
    for (const im of k.images) {
        if (im.vel && inView(im.pos)) drawWindImage(ctx, im);
        if (im.stick && inView(im.pos)) drawSticky(ctx, im);
    }
    for (const im of k.images) drawFigure(ctx, p, im, IMAGE_TINT, IMAGE_ALPHA * im.life / im.maxLife);
    for (const c of k.clones) drawFigure(ctx, p, c, CLONE_TINT, CLONE_ALPHA);
    if (k.arhatT > 0) {
        // 行陣：身後幾圈越來越淡的金色陣影，看得出陣在走
        if (bl('marchArray') && k.arhatTrail) k.arhatTrail.forEach((t, i) => {
            ctx.globalAlpha = 0.35 * (1 - i / MARCH_ARRAY.trail) * Math.min(1, k.arhatT * 2);
            ctx.strokeStyle = '#FFD54F'; ctx.lineWidth = 2;
            ctx.setLineDash([6, 8]);
            ctx.beginPath(); ctx.arc(t.x, t.y, MONK.arhats.radius, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
        });
        ctx.globalAlpha = 1;
        drawDharmaWheel(ctx, k.arhatPos, MONK.arhats.radius, Math.min(1, k.arhatT * 2));
    }
    for (const b of k.bronze) drawBronze(ctx, p, b);
    for (const c of k.crests) if (inView(c)) drawCrest(ctx, c);
    for (const wl of k.walls) drawQiWall(ctx, wl);
    for (const c of k.cracks) drawCrack(ctx, c);
    // 燕子三抄：殘影化成一道竹青色的風衝回來，後面拖著越來越淡的身影
    for (const d of k.dashes) {
        const w = dashWidth();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = IMAGE_TINT; ctx.lineCap = 'round'; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); d.trail.forEach(t => ctx.lineTo(t.x, t.y)); ctx.stroke();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#F1F8E9'; ctx.lineWidth = Math.max(2, w * 0.25);
        ctx.beginPath(); ctx.moveTo(d.x, d.y); d.trail.forEach(t => ctx.lineTo(t.x, t.y)); ctx.stroke();
        d.trail.forEach((t, i) => drawFigure(ctx, p, { pos: t, face: d.face, flash: 0 }, IMAGE_TINT, 0.25 / (i + 1)));
        drawFigure(ctx, p, { pos: d, face: d.face, flash: 1 }, IMAGE_TINT, 0.8);
    }
    ctx.restore();
}

// ---------- 腳下：入定的金蓮、蓄氣的八卦、氣旋、鐵牛、金身的背光、身後那半圈金鐘 ----------
// 地面的圓畫成橢圓（俯視的斜角）：高 = 寬 × GROUND_TILT
const GROUND_TILT = 0.42, BELL_ORBIT = { rx: 26, ry: 11, size: 12, spin: 1.6 };
function drawMonkUnder(ctx, p) {
    const k = monkState(), { x, y } = p.pos, feet = y + p.imageHeight * 0.4;
    ctx.save();
    if (k.diamondT > 0) drawDiamondHalo(ctx, x, y);
    if (k.charge > 0) drawCharge(ctx, k, x, y, feet);
    if (k.zenT > 0) drawZenLotus(ctx, k, x, feet);
    if (k.charge > 0 && bl('qiCyclone')) drawQiSwirl(ctx, x, y);
    if (bl('bulldoze') && k.moving) drawBullWall(ctx, k, p);
    if (bl('immovable') && !k.moving) drawStillWall(ctx, k, p);
    if (k.flowT > 0) drawFlowStreaks(ctx, k, p);
    if (bl('reedCross') && k.flowT >= FLOW.time && k.moving) drawReed(ctx, k, x, feet);
    ctx.restore();
    drawBells(ctx, k, x, feet, false);
}

// 身法：身後拖出幾道弧形風痕（深綠描邊、淡綠芯，越往後越細越淡），走越久越長、一道一道多出來
function drawFlowStreaks(ctx, k, p) {
    const f = flow(), dx = -k.moveDir.x, dy = -k.moveDir.y, n = FLOW_STREAKS.length;
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
        const on = f * n - i;
        if (on <= 0) break;
        const len = FLOW_LEN * Math.min(1, on) * (i === 1 ? 1 : 0.75), wob = Math.sin(worldTime * 10 + i * 2.1) * 3;
        const sx = p.pos.x + dx * p.radius * 0.8, sy = p.pos.y + p.imageHeight * FLOW_STREAKS[i];
        const ex = sx + dx * len, ey = sy + dy * len * 0.5 + wob;
        const bow = -5;   // 中段往上拱一點：弧形的風，不是直線
        // 一條收尖的緞帶：頭粗尾尖，沿著弧線取點，左右兩邊各走一趟圍成一塊填色、描邊
        const pts = [];
        for (let s = 0; s <= FLOW_SAMPLES; s++) {
            const t = s / FLOW_SAMPLES;
            pts.push([sx + (ex - sx) * t, sy + (ey - sy) * t + bow * 4 * t * (1 - t), FLOW_WIDTH * (1 - t)]);
        }
        const lx = -(ey - sy) / (len || 1), ly = (ex - sx) / (len || 1);
        ctx.beginPath();
        for (const [px, py, w] of pts) ctx.lineTo(px + lx * w, py + ly * w);
        for (let s = pts.length - 1; s >= 0; s--) ctx.lineTo(pts[s][0] - lx * pts[s][2], pts[s][1] - ly * pts[s][2]);
        ctx.closePath();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = FLOW_COLOR; ctx.fill();
        ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.strokeStyle = FLOW_EDGE; ctx.stroke();
    }
    ctx.globalAlpha = 1;
}

// 入定：腳下開出一朵金蓮（側面的蓮座：後排金色花瓣、前排象牙白花瓣、底下一片蓮台），入定越久開得越大
const LOTUS = { w: 64, h: 44, res: 3, size: 66, bloom: 0.6 };
const lotusSprite = spriteOnce(LOTUS.w * LOTUS.res, LOTUS.h * LOTUS.res, g => {
    g.scale(LOTUS.res, LOTUS.res);
    g.lineJoin = 'round'; g.lineCap = 'round';
    const bx = LOTUS.w / 2, by = 34;
    const petal = (len, deg, w) => {
        const a = (deg - 90) * Math.PI / 180, tx = bx + Math.cos(a) * len, ty = by + Math.sin(a) * len;
        const nx = -Math.sin(a) * w, ny = Math.cos(a) * w, mx = bx + Math.cos(a) * len * 0.45, my = by + Math.sin(a) * len * 0.45;
        g.beginPath(); g.moveTo(bx, by);
        g.quadraticCurveTo(mx + nx, my + ny, tx, ty);
        g.quadraticCurveTo(mx - nx, my - ny, bx, by);
        g.closePath();
        return [tx, ty];
    };
    const row = (petals, top, bottom, vein) => {
        for (const [len, deg, w] of petals) {
            const grad = g.createLinearGradient(0, by - len, 0, by);
            grad.addColorStop(0, top); grad.addColorStop(1, bottom);
            g.fillStyle = grad; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.8;
            const [tx, ty] = petal(len, deg, w);
            g.fill(); g.stroke();
            g.strokeStyle = vein; g.lineWidth = 1;
            g.beginPath(); g.moveTo(bx + (tx - bx) * 0.25, by + (ty - by) * 0.25); g.lineTo(bx + (tx - bx) * 0.8, by + (ty - by) * 0.8); g.stroke();
        }
    };
    // 蓮台：一片扁扁的金綠色圓盤
    g.fillStyle = '#C8A24A'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.8;
    g.beginPath(); g.ellipse(bx, by + 2, 24, 5.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    row([[24, -78, 8], [24, 78, 8], [28, -52, 9.5], [28, 52, 9.5], [30, -24, 10], [30, 24, 10]], '#FFE082', '#FFB300', '#E0A82E');
    row([[21, -62, 9], [21, 62, 9], [25, -32, 10], [25, 32, 10], [27, 0, 10.5]], '#FFFDF5', '#FFE082', '#E8C46A');
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath(); g.ellipse(bx - 3, by - 18, 1.6, 4, -0.1, 0, Math.PI * 2); g.fill();
});
function drawZenLotus(ctx, k, x, feet) {
    const open = Math.min(1, k.zenT / LOTUS.bloom), w = LOTUS.size * (0.6 + 0.4 * open), h = w * LOTUS.h / LOTUS.w;
    ctx.globalAlpha = 0.25 + 0.1 * Math.sin(worldTime * 3);
    ctx.drawImage(getGlowSprite('#FFE082'), x - w * 0.8, feet - w * 0.9, w * 1.6, w * 1.4);
    ctx.globalAlpha = open * 0.95;
    ctx.drawImage(lotusSprite(), x - w / 2, feet + 4 - h * 34 / LOTUS.h, w, h);
    ctx.globalAlpha = 1;
}

// 蓄氣：腳下一面八卦（外環、八個卦象、中間太極）照蓄了幾成變大變亮、外環亮起那幾成，四周的氣絲往身上收；蓄滿了整面發亮
const BAGUA = { box: 72, res: 3, r: 30, min: 24, grow: 14 };
const TRIGRAMS = [[1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]];
const baguaSprite = spriteOnce(BAGUA.box * BAGUA.res, BAGUA.box * BAGUA.res, g => {
    g.scale(BAGUA.res, BAGUA.res);
    g.translate(BAGUA.box / 2, BAGUA.box / 2);
    const ring = (r, w) => { for (const [c, lw] of [[SHAPE_OUTLINE, w + 2.4], [QI_COLOR, w]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); } };
    g.fillStyle = 'rgba(128, 222, 234, 0.18)';
    g.beginPath(); g.arc(0, 0, BAGUA.r, 0, Math.PI * 2); g.fill();
    ring(BAGUA.r, 2.6);
    ring(13, 1.4);
    // 卦象：三爻由內往外，陽爻一整條、陰爻中間斷開
    TRIGRAMS.forEach((tri, i) => {
        g.save();
        g.rotate(i * Math.PI / 4);
        tri.forEach((yang, j) => {
            const d = -(16.5 + j * 4), half = 5.2 + j * 0.8;
            for (const [c, lw] of [[SHAPE_OUTLINE, 3.4], [QI_LIGHT, 1.8]]) {
                g.strokeStyle = c; g.lineWidth = lw; g.beginPath();
                if (yang) { g.moveTo(-half, d); g.lineTo(half, d); }
                else { g.moveTo(-half, d); g.lineTo(-1.3, d); g.moveTo(1.3, d); g.lineTo(half, d); }
                g.stroke();
            }
        });
        g.restore();
    });
    // 太極：亮的一半、深的一半，各帶一顆對面顏色的眼
    const T = 9;
    g.fillStyle = QI_LIGHT; g.beginPath(); g.arc(0, 0, T, 0, Math.PI * 2); g.fill();
    g.fillStyle = QI_DEEP;
    g.beginPath(); g.arc(0, 0, T, -Math.PI / 2, Math.PI / 2); g.arc(0, T / 2, T / 2, Math.PI / 2, -Math.PI / 2, true); g.arc(0, -T / 2, T / 2, Math.PI / 2, -Math.PI / 2, false); g.fill();
    g.fillStyle = QI_DEEP; g.beginPath(); g.arc(0, T / 2, T * 0.17, 0, Math.PI * 2); g.fill();
    g.fillStyle = QI_LIGHT; g.beginPath(); g.arc(0, -T / 2, T * 0.17, 0, Math.PI * 2); g.fill();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, T, 0, Math.PI * 2); g.stroke();
});
const CHARGE_WISPS = 7, CHARGE_WISP_SEGS = 6, CHARGE_WISP_REACH = 54, CHARGE_SPIN = 0.7;
function drawCharge(ctx, k, x, y, feet) {
    const full = k.charge / chargeMax(), done = full >= 1, r = BAGUA.min + full * BAGUA.grow, B = BAGUA.box * r / BAGUA.r;
    ctx.save();
    ctx.translate(x, feet); ctx.scale(1, GROUND_TILT);
    ctx.globalAlpha = done ? 0.5 + 0.3 * Math.sin(worldTime * 10) : 0.15 + full * 0.35;
    ctx.drawImage(getGlowSprite(QI_COLOR), -B * 0.75, -B * 0.75, B * 1.5, B * 1.5);
    ctx.globalAlpha = 0.6 + full * 0.4;
    ctx.save(); ctx.rotate(worldTime * CHARGE_SPIN); ctx.drawImage(baguaSprite(), -B / 2, -B / 2, B, B); ctx.restore();
    // 蓄了幾成：外環上一道白光沿著順時針跑滿
    ctx.globalAlpha = done ? 1 : 0.9; ctx.lineCap = 'round';
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = done ? 3 : 2;
    ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + full * Math.PI * 2); ctx.stroke();
    ctx.restore();
    // 氣絲：從四周螺旋著收進身體，越靠近越粗越亮
    ctx.lineCap = 'round';
    for (let i = 0; i < CHARGE_WISPS; i++) {
        const ph = (worldTime * 1.3 + i / CHARGE_WISPS) % 1;
        let px = null, py = null;
        for (let j = 0; j <= CHARGE_WISP_SEGS; j++) {
            const t = Math.min(1, ph + j * 0.035), ang = i * Math.PI * 2 / CHARGE_WISPS + t * 2.4, rr = CHARGE_WISP_REACH * (1 - t);
            const sx = x + Math.cos(ang) * rr, sy = y + Math.sin(ang) * rr * 0.8;
            if (px !== null) {
                ctx.globalAlpha = Math.min(1, t * 2) * Math.min(1, (1 - t) * 5);
                ctx.strokeStyle = j > CHARGE_WISP_SEGS / 2 ? QI_LIGHT : QI_COLOR; ctx.lineWidth = 0.8 + j * 0.45;
                ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
            }
            px = sx; py = sy;
        }
    }
    ctx.globalAlpha = 1;
}
// 氣旋（稀有）：四片頭粗尾細的青色氣刃繞著身體高速轉，刃上一道白亮的邊
const SWIRL_BLADES = 4, SWIRL_ARC = 1.5, SWIRL_SEGS = 12, SWIRL_THICK = 8;
function drawQiSwirl(ctx, x, y) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let j = 0; j < SWIRL_BLADES; j++) {
        const a0 = -worldTime * 7 + j * Math.PI * 2 / SWIRL_BLADES, R = QI_SWIRL.radius * (0.82 + 0.08 * Math.sin(worldTime * 5 + j));
        // 刃頭在前（轉的方向是角度變小），越往後越細
        const pt = (t, off) => { const a = a0 + t * SWIRL_ARC, rr = R + off; return [x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8]; };
        const half = t => SWIRL_THICK * (1 - t) * Math.min(1, t * 6 + 0.35) / 2;
        ctx.beginPath();
        for (let i = 0; i <= SWIRL_SEGS; i++) { const t = i / SWIRL_SEGS, [px, py] = pt(t, half(t)); ctx.lineTo(px, py); }
        for (let i = SWIRL_SEGS; i >= 0; i--) { const t = i / SWIRL_SEGS, [px, py] = pt(t, -half(t)); ctx.lineTo(px, py); }
        ctx.closePath();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = QI_COLOR; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
        ctx.fill(); ctx.stroke();
        ctx.strokeStyle = QI_LIGHT; ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 1; i <= SWIRL_SEGS * 0.7; i++) { const t = i / SWIRL_SEGS, [px, py] = pt(t, half(t) * 0.5); ctx.lineTo(px, py); }
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
}

// 鐵牛：身前頂著一顆半透明的鐵灰牛頭（側面、低頭往前衝、一對大彎角、金鼻環），撞到怪的那一下往前一頂、亮起來、鼻孔噴氣
const BULL_HEAD = { box: 64, res: 3, size: 40, lunge: 5 };
const bullHeadSprite = spriteOnce(BULL_HEAD.box * BULL_HEAD.res, BULL_HEAD.box * BULL_HEAD.res, g => {
    g.scale(BULL_HEAD.res, BULL_HEAD.res);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2;
    // 後面那支角、隆起的頸背
    g.fillStyle = '#CFC4AE';
    g.beginPath(); g.moveTo(21, 21); g.bezierCurveTo(18, 11, 26, 4, 37, 4); g.bezierCurveTo(31, 7, 28, 12, 29, 20); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#455A64';
    g.beginPath(); g.moveTo(9, 44); g.bezierCurveTo(3, 32, 9, 20, 22, 19); g.lineTo(27, 46); g.closePath(); g.fill(); g.stroke();
    // 耳朵（往後）
    g.fillStyle = '#78909C';
    g.beginPath(); g.moveTo(24, 24); g.quadraticCurveTo(15, 17, 9, 19); g.quadraticCurveTo(15, 26, 24, 27); g.closePath(); g.fill(); g.stroke();
    // 頭
    const grad = g.createLinearGradient(0, 16, 0, 50);
    grad.addColorStop(0, '#B0BEC5'); grad.addColorStop(0.6, '#78909C'); grad.addColorStop(1, '#546E7A');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(15, 27); g.bezierCurveTo(18, 17, 34, 15, 42, 21);
    g.lineTo(53, 30); g.bezierCurveTo(60, 34, 60, 44, 54, 47);
    g.lineTo(40, 49); g.bezierCurveTo(30, 51, 18, 47, 15, 38);
    g.closePath(); g.fill(); g.stroke();
    // 前面那支角：從頭頂往前上方彎出去
    const horn = g.createLinearGradient(26, 20, 50, 4);
    horn.addColorStop(0, '#D7CCC8'); horn.addColorStop(1, '#FFFDF5');
    g.fillStyle = horn;
    g.beginPath(); g.moveTo(27, 21); g.bezierCurveTo(26, 9, 38, 2, 51, 6); g.bezierCurveTo(43, 7, 37, 11, 36, 20); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#A1887F'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(30, 14); g.lineTo(34, 16); g.moveTo(35, 9); g.lineTo(38, 12); g.stroke();
    // 口鼻、鼻孔、下顎線
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2;
    g.fillStyle = '#CFD8DC';
    g.beginPath(); g.ellipse(52, 40, 8, 7, -0.2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE;
    g.beginPath(); g.ellipse(56.5, 37.5, 1.5, 2.3, 0.3, 0, Math.PI * 2); g.fill();
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(41, 48); g.bezierCurveTo(46, 50, 51, 49, 53, 47); g.stroke();
    // 怒眼、壓低的眉骨
    g.fillStyle = '#FFF8E1';
    g.beginPath(); g.moveTo(33, 29); g.quadraticCurveTo(38, 25, 43, 29); g.quadraticCurveTo(38, 32, 33, 29); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(39, 29, 1.6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 3; g.beginPath(); g.moveTo(32, 24.5); g.lineTo(44, 27.5); g.stroke();
    // 金鼻環
    for (const [c, lw] of [[SHAPE_OUTLINE, 4.2], ['#FFCA28', 2.2]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(55, 45.5, 4.5, -0.4 * Math.PI, 1.1 * Math.PI); g.stroke(); }
    // 亮部
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath(); g.ellipse(27, 23, 5, 1.8, -0.35, 0, Math.PI * 2); g.fill();
});
// 撞得到的那半圈：腳下一道淡淡的土黃氣牆
function drawBullWall(ctx, k, p) {
    const r = p.radius + bulldozeReach(), a = Math.atan2(k.moveDir.y, k.moveDir.x), glow = k.bullT / BULL_GLOW_TIME, { x, y } = p.pos;
    ctx.lineCap = 'round';
    for (const [col, lw, al] of [[SHAPE_OUTLINE, 6, 0.35], ['#BCAAA4', 4, 0.35 + glow * 0.4]]) {
        ctx.globalAlpha = al;
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(x, y, r, a - BULLDOZE.arc, a + BULLDOZE.arc); ctx.stroke();
    }
}
// 牛頭畫在最上層（怪和主角身體都不會蓋住它），頂在撞得到的那條邊上；往左走時上下翻過來，角才會一直朝上
function drawBullHead(ctx, k, p) {
    const r = p.radius + bulldozeReach(), a = Math.atan2(k.moveDir.y, k.moveDir.x), glow = k.bullT / BULL_GLOW_TIME;
    const { x, y } = p.pos, ux = Math.cos(a), uy = Math.sin(a);
    const s = BULL_HEAD.size * (1 + glow * 0.12), d = r + glow * BULL_HEAD.lunge, B = BULL_HEAD.box * s / BULL_HEAD.box;
    ctx.save();
    ctx.translate(x + ux * d, y + uy * d); ctx.rotate(a);
    if (ux < 0) ctx.scale(1, -1);
    ctx.globalAlpha = 0.3 + glow * 0.35;
    ctx.drawImage(getGlowSprite('#D7CCC8'), -B * 0.6, -B * 0.6, B * 1.2, B * 1.2);
    ctx.globalAlpha = 0.45 + glow * 0.45;
    ctx.drawImage(bullHeadSprite(), -B * 0.55, -B * 0.5, B, B);
    // 撞到的那一下鼻孔噴出兩團白氣
    if (glow > 0) {
        ctx.globalAlpha = glow * 0.8; ctx.fillStyle = '#ECEFF1';
        for (let i = 0; i < 2; i++) { const t = 1 - glow, px = B * (0.42 + t * 0.25), py = B * (0.02 + i * 0.12 - t * 0.08); ctx.beginPath(); ctx.arc(px, py, 2 + t * 4, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
}

// 不壞金身：身後一面火焰背光（外圈一圈金色火舌、裡面放射的光、兩道光環）慢慢轉；身體本身鍍成金色（drawMonkOver）
const HALO = { box: 100, res: 2, size: 86, tongues: 18, rays: 24, spin: 0.35, lift: 14 };
const haloSprite = spriteOnce(HALO.box * HALO.res, HALO.box * HALO.res, g => {
    g.scale(HALO.res, HALO.res);
    g.translate(HALO.box / 2, HALO.box / 2);
    g.lineJoin = 'round'; g.lineCap = 'round';
    // 火舌：每一條往同一個方向彎（看起來在燒、在轉）
    const tongue = (r0, r1, w, fill, outlined) => {
        for (let i = 0; i < HALO.tongues; i++) {
            const a = i / HALO.tongues * Math.PI * 2, tip = a + 0.12;
            g.beginPath();
            g.moveTo(Math.cos(a - w) * r0, Math.sin(a - w) * r0);
            g.quadraticCurveTo(Math.cos(a - w * 0.3) * (r0 + r1) / 2, Math.sin(a - w * 0.3) * (r0 + r1) / 2, Math.cos(tip) * r1, Math.sin(tip) * r1);
            g.quadraticCurveTo(Math.cos(a + w * 1.1) * (r0 + r1) / 2, Math.sin(a + w * 1.1) * (r0 + r1) / 2, Math.cos(a + w) * r0, Math.sin(a + w) * r0);
            g.closePath();
            g.fillStyle = fill; g.fill();
            if (outlined) { g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4; g.stroke(); }
        }
    };
    tongue(35, 48, 0.17, DIAMOND.gold, true);
    tongue(35, 43, 0.09, '#FFF59D', false);
    const disc = g.createRadialGradient(0, 0, 4, 0, 0, 37);
    disc.addColorStop(0, 'rgba(255, 253, 240, 0.5)'); disc.addColorStop(0.6, 'rgba(255, 236, 179, 0.25)'); disc.addColorStop(1, 'rgba(255, 213, 79, 0.3)');
    g.fillStyle = disc;
    g.beginPath(); g.arc(0, 0, 37, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255, 248, 225, 0.6)'; g.lineWidth = 1.2;
    g.beginPath();
    for (let i = 0; i < HALO.rays; i++) { const a = i / HALO.rays * Math.PI * 2; g.moveTo(Math.cos(a) * 12, Math.sin(a) * 12); g.lineTo(Math.cos(a) * 29, Math.sin(a) * 29); }
    g.stroke();
    for (const [r, w] of [[37, 2.6], [30, 1.4]]) {
        for (const [c, lw] of [[SHAPE_OUTLINE, w + 2.2], ['#FFB300', w]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
    }
});
function drawDiamondHalo(ctx, x, y) {
    const s = HALO.size * (1 + 0.04 * Math.sin(worldTime * 4));
    ctx.save();
    ctx.translate(x, y - HALO.lift); ctx.rotate(worldTime * HALO.spin);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(haloSprite(), -s / 2, -s / 2, s, s);
    ctx.restore();
}
// 鐵布衫（稀有）：被打中沒斷連擊的那一下，身體閃一下鐵灰、迸出一圈火星（金身的鍍金是主角自己的 tint，見 monkUpdate）
const IRON_TINT = '#B0BEC5', IRON_STRENGTH = 0.85, IRON_FLASH_TIME = 0.3;
function ironSkinHold(p) {
    monkState().ironT = IRON_FLASH_TIME;
    gameState.visualEffects.push(new IronSparkEffect(p.pos));
}
// ---------- 吐納：放出氣功波時吸一口氣回血 —— 三股綠色的氣捲成漩渦收進胸口，胸口亮起來 ----------
// R：漩渦外圈半徑，收到 shrink 那麼緊；turn：每股氣從外圈捲到胸口轉幾個半圈；spin：整個漩渦在 time 秒裡轉幾個半圈
const BREATH_LOOK = { time: 0.8, arms: 3, R: 38, shrink: 0.75, turn: 1.2, spin: 1.2, steps: 14, taper: 0.75, chest: 6, glow: 28, fadeAt: 0.7,
    layers: [[4.6, SHAPE_OUTLINE, 0.55], [3, '#A5D6A7', 0.8], [1.2, '#F1F8E9', 0.9]], mist: '#A5D6A7', textLift: 40 };
function runBreath(p, charged) {
    const got = p.heal(p.maxHealth * blessVal('qiBreath') * charged);
    if (!inView(p.pos)) return;
    gameState.visualEffects.push(new BreathEffect(p));
    if (got > 0) spawnFloatText(p.pos.x, p.pos.y - BREATH_LOOK.textLift, `+${formatNumberK(got)}`, BREATH_LOOK.mist, 12, 0.7);
}
class BreathEffect extends TimedEffect {
    constructor(p) { super(p.pos, BREATH_LOOK.time); this.p = p; this.rot = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const L = BREATH_LOOK, k = 1 - this.life / this.duration, x = this.p.pos.x, y = this.p.pos.y - L.chest;
        const fade = k < L.fadeAt ? 1 : 1 - (k - L.fadeAt) / (1 - L.fadeAt), R = L.R * (1 - L.shrink * k);
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (let i = 0; i < L.arms; i++) {
            const a0 = this.rot + i * Math.PI * 2 / L.arms + k * L.spin * Math.PI, pts = [];
            for (let s = 0; s <= L.steps; s++) {
                const t = s / L.steps, a = a0 + t * L.turn * Math.PI, r = R * (1 - t);
                pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
            }
            // 描邊、綠色的氣、亮芯三層，越往胸口越細
            for (const [w, color, alpha] of L.layers) {
                ctx.strokeStyle = color; ctx.globalAlpha = fade * alpha;
                for (let s = 0; s < L.steps; s++) {
                    ctx.lineWidth = w * (1 - s / L.steps * L.taper);
                    ctx.beginPath(); ctx.moveTo(pts[s][0], pts[s][1]); ctx.lineTo(pts[s + 1][0], pts[s + 1][1]); ctx.stroke();
                }
            }
        }
        ctx.globalAlpha = fade * (0.3 + 0.6 * k);
        const g = L.glow * (0.6 + 0.4 * k);
        ctx.drawImage(getGlowSprite(L.mist), x - g / 2, y - g / 2, g, g);
        ctx.restore();
    }
}
function drawMonkOver(ctx, p) {
    const k = monkState();
    if (!p.image) return;
    const s = p.drawScale || 1, w = p.imageWidth * s, h = p.imageHeight * s;
    if (k.ironT <= 0) return;
    ctx.save();
    ctx.globalAlpha = k.ironT / IRON_FLASH_TIME;
    ctx.drawImage(getSprite(p.image, w, h, IRON_TINT, IRON_STRENGTH, p.facingDirection < 0), p.pos.x - w / 2, p.pos.y - h / 2, w, h);
    ctx.restore();
}
const IRON_SPARKS = 9;
class IronSparkEffect extends TimedEffect {
    constructor(pos) {
        super({ x: pos.x, y: pos.y - 4 }, 0.3);
        this.sparks = Array.from({ length: IRON_SPARKS }, () => ({ a: Math.random() * Math.PI * 2, v: 40 + Math.random() * 40 }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        for (const [col, lw] of [['#455A64', 3.2], ['#FFF8E1', 1.6]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath();
            for (const s of this.sparks) {
                const d0 = 8 + s.v * k, d1 = d0 + 5 + 6 * (1 - k);
                ctx.moveTo(x + Math.cos(s.a) * d0, y + Math.sin(s.a) * d0);
                ctx.lineTo(x + Math.cos(s.a) * d1, y + Math.sin(s.a) * d1);
            }
            ctx.stroke();
        }
        ctx.restore();
    }
}
// 金鐘罩：金鐘繞著主角轉，在身後的那半圈畫在身體前面之前（front=false），身前的畫在身體之後；正在長回來的那口半透明
function drawBells(ctx, k, x, feet, front) {
    const max = bl('goldBell');
    if (!max) return;
    const cy = feet - 14, growing = [...k.bellGrow].sort((a, b) => b - a);
    for (let i = 0; i < max; i++) {
        const a = worldTime * BELL_ORBIT.spin + i * Math.PI * 2 / max, isFront = Math.sin(a) > 0;
        if (isFront !== front) continue;
        const ready = i < k.bells, grow = ready ? 0 : (growing[i - k.bells] || 0) / GOLD_BELL_REGROW;
        if (!ready && grow <= 0) continue;
        ctx.save();
        ctx.globalAlpha = ready ? 1 : 0.25 + grow * 0.35;
        drawBell(ctx, x + Math.cos(a) * BELL_ORBIT.rx, cy + Math.sin(a) * BELL_ORBIT.ry, BELL_ORBIT.size * (ready ? 1 : 0.6 + grow * 0.4));
        ctx.restore();
    }
}

// ---------- 主角頭上：連擊數、身前那半圈金鐘 ----------
const COMBO_HOT = 100;
function drawMonkHud(ctx, p) {
    const k = monkState();
    drawBells(ctx, k, p.pos.x, p.pos.y + p.imageHeight * 0.4, true);
    if (k.combo >= 10) {
        const c = Math.floor(k.combo), size = Math.min(22, 12 + c / 25);
        drawOutlinedText(`${c}`, p.pos.x - 24, p.pos.y - p.imageHeight * 0.5 - 4, size, c >= COMBO_HOT ? '#FFD54F' : '#FFE0B2');
    }
}

// ---------- 飛行物：氣功波、金龍、拳影、羅漢陣 ----------
// 點穴：被點的怪身上沿正中一條經脈亮起三個金色穴位（深色描邊），每個穴位外一圈光暈一脈一脈往外擴；快解開時淡掉
const POINT_GOLD = '#FFD54F', POINT_CORE = '#FFF8E1', POINT_LINE = 'rgba(255, 213, 79, 0.55)', POINT_PULSE = 0.6, POINT_FADE = 0.3;
// 穴位半徑是怪身體半徑的 POINT_R，最小 POINT_MIN_R：小怪身上也要一眼看得到
const POINT_SPOTS = [-0.45, -0.05, 0.35], POINT_R = 0.3, POINT_MIN_R = 3.5;
function drawPressurePoints(ctx, k) {
    if (!k.points.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const m of k.points) {
        if (!inView(m.pos)) continue;
        const left = m.pointedUntil - worldTime, h = (m.imageHeight || m.radius * 2.4) * 0.5, x = m.pos.x, s = Math.max(POINT_MIN_R, m.radius * POINT_R);
        ctx.globalAlpha = Math.min(1, left / POINT_FADE);
        // 經脈：三個穴位之間一條細金線
        ctx.strokeStyle = POINT_LINE; ctx.lineWidth = Math.max(1, s * 0.5);
        ctx.beginPath(); ctx.moveTo(x, m.pos.y + POINT_SPOTS[0] * h); ctx.lineTo(x, m.pos.y + POINT_SPOTS[2] * h); ctx.stroke();
        const k0 = (worldTime / POINT_PULSE) % 1;
        for (const [i, f] of POINT_SPOTS.entries()) {
            const y = m.pos.y + f * h, pk = (k0 + i / POINT_SPOTS.length) % 1;
            ctx.strokeStyle = POINT_GOLD; ctx.lineWidth = Math.max(1, s * 0.4);
            ctx.globalAlpha = Math.min(1, left / POINT_FADE) * (1 - pk);
            ctx.beginPath(); ctx.arc(x, y, s * (1 + 1.6 * pk), 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = Math.min(1, left / POINT_FADE);
            ctx.fillStyle = SHAPE_OUTLINE; ctx.beginPath(); ctx.arc(x, y, s + 1, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = POINT_GOLD; ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = POINT_CORE; ctx.beginPath(); ctx.arc(x - s * 0.3, y - s * 0.3, s * 0.4, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.restore();
}
function drawMonkWorld(ctx) {
    const k = monkState();
    if (k.clouds.length) drawQiClouds(ctx, k);
    for (const q of k.waves) {
        if (q.back) drawReturningQi(ctx, q);
        else { if (q.path) drawGuidedTrail(ctx, q); drawQiWave(ctx, q); }
    }
    if (k.lingers.length) drawLingers(ctx, k);
    if (k.buried.size) drawBuried(ctx, k);
    for (const f of k.flying) if (inView(f.m.pos)) drawLaunchStreak(ctx, f.m);
    drawPressurePoints(ctx, k);
    drawCrushStacks(ctx, k);
    if (k.sanded.length) drawIronSand(ctx, k);
    if (k.seals.length) drawSeals(ctx, k);
    if (k.cracked.length) drawCracked(ctx, k);
    for (const c of k.cauldrons) if (inView(c)) drawCauldron(ctx, c);
    if (k.leaves.length) drawLeaves(ctx, k);
    for (const g of k.gusts) if (inView(g)) drawGust(ctx, g);
    for (const r of k.rings) if (inView(r)) drawIronRing(ctx, r);
    for (const w of k.qiWisps) if (inView(w)) drawQiWisp(ctx, w);
    const p = gameState.player;
    if (p && p.isAlive && bl('bulldoze') && k.moving) drawBullHead(ctx, k, p);
    if (p && p.isAlive) drawExternalHero(ctx, k, p);
    if (p && p.isAlive && bl('stoneLock')) drawStoneLocks(ctx, p);
    if (p && p.isAlive && k.swallow > 0) drawSwallow(ctx, p, k.swallow);
    for (const d of k.dragons) drawDragon(ctx, d);
    for (const f of k.fists) if (inView(f)) drawFist(ctx, f);
    for (const q of k.kicks) if (inView(q)) drawFlyKick(ctx, q);
    for (const q of k.pearls) if (inView(q)) drawPearl(ctx, q.x, q.y, q.trail);
    if (p && p.isAlive && bl('qiPearl') && k.charge > 0) drawHeldPearls(ctx, p);
    if (p && p.isAlive && k.threads.length && k.charge > 0) drawQiThreads(ctx, p, k);
    for (const pm of k.palms) if (inView(pm)) drawVajraPalm(ctx, pm);
    for (const l of k.lights) if (inView(l)) drawLight(ctx, l);
    if (k.descents.length) drawDescents(ctx, k);
    if (p && k.converging.length) drawConverging(ctx, p, k);
    // 十八羅漢：圍成一圈，每一輪一起往圈裡出拳（往中間探一下）
    if (k.arhatT > 0 && images.arhat) {
        const A = MONK.arhats, img = images.arhat, w = 26, h = w * img.naturalHeight / img.naturalWidth;
        const punch = ARHAT_LUNGE * Math.max(0, 1 - (A.tick - k.arhatTick) / ARHAT_LUNGE_TIME);
        ctx.save();
        ctx.globalAlpha = Math.min(1, k.arhatT * 2);
        for (let i = 0; i < A.count; i++) {
            const a = i / A.count * Math.PI * 2 + worldTime * ARHAT_SPIN;
            const x = k.arhatPos.x + Math.cos(a) * (A.radius - punch), y = k.arhatPos.y + Math.sin(a) * (A.radius - punch);
            ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
        }
        ctx.restore();
    }
}
// 被打飛的怪：身後拖幾道白金色的速度線，飛得越快越長；最前面一圈被風壓扭曲的弧。
// 有流星時速度線換成一條彗星尾：頭寬尾尖的火尾（白→金→淡掉），尾巴上幾顆一閃一閃的火星
const STREAK_LINES = [-0.6, 0, 0.6], STREAK_LEN = 0.06, STREAK_MAX = 46;
const COMET = { len: 1.7, head: 1.05, embers: 4, ember: 2.2, flick: 9, core: '#FFF8E1', mid: '#FFCA28', tail: 'rgba(255, 183, 77, 0)', emberCol: '#FFE082' };
function drawCometTail(ctx, m, ux, uy, len) {
    const r = m.radius, L = r + len * COMET.len, hw = r * COMET.head, px = -uy, py = ux, x = m.pos.x, y = m.pos.y;
    const g = ctx.createLinearGradient(x, y, x - ux * L, y - uy * L);
    g.addColorStop(0, COMET.core); g.addColorStop(0.35, COMET.mid); g.addColorStop(1, COMET.tail);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x + px * hw, y + py * hw);
    ctx.quadraticCurveTo(x - ux * L * 0.45 + px * hw * 0.7, y - uy * L * 0.45 + py * hw * 0.7, x - ux * L, y - uy * L);
    ctx.quadraticCurveTo(x - ux * L * 0.45 - px * hw * 0.7, y - uy * L * 0.45 - py * hw * 0.7, x - px * hw, y - py * hw);
    ctx.arc(x, y, hw, Math.atan2(-py, -px), Math.atan2(py, px), true);
    ctx.fill();
    ctx.fillStyle = COMET.emberCol;
    for (let i = 0; i < COMET.embers; i++) {
        const t = ((worldTime * 2.2 + i / COMET.embers) % 1), side = Math.sin(worldTime * COMET.flick + i * 2.1) * hw * 0.6 * t;
        ctx.globalAlpha = (1 - t);
        ctx.beginPath(); ctx.arc(x - ux * L * t + px * side, y - uy * L * t + py * side, COMET.ember * (1 - t * 0.5), 0, Math.PI * 2); ctx.fill();
    }
}
function drawLaunchStreak(ctx, m) {
    const v = m.knockVel;
    if (!v) return;
    const sp = Math.hypot(v.x, v.y), ux = v.x / sp, uy = v.y / sp, len = Math.min(STREAK_MAX, sp * STREAK_LEN), r = m.radius;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = Math.min(1, sp / LAUNCH.speed + 0.3);
    if (bl('meteor')) {
        const a0 = ctx.globalAlpha;
        drawCometTail(ctx, m, ux, uy, len);
        ctx.globalAlpha = a0;
    } else for (const [col, lw] of [[SHAPE_OUTLINE, 4.5], ['#FFE0B2', 2.2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        for (const o of STREAK_LINES) {
            const px = -uy * r * o, py = ux * r * o, l = len * (1 - Math.abs(o) * 0.4);
            ctx.moveTo(m.pos.x - ux * r * 0.8 + px, m.pos.y - uy * r * 0.8 + py);
            ctx.lineTo(m.pos.x - ux * (r * 0.8 + l) + px, m.pos.y - uy * (r * 0.8 + l) + py);
        }
        ctx.stroke();
    }
    const a = Math.atan2(uy, ux);
    ctx.strokeStyle = '#FFF8E1'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(m.pos.x, m.pos.y, r + 4, a - 0.9, a + 0.9); ctx.stroke();
    ctx.restore();
}
// 氣功波：一隻青色大手掌指尖朝前推過去（大小照波的寬度），身後兩道漸淡的掌影、兩條左右擺動的掌風
const QI_PALM_SCALE = 1, QI_PALM_GHOSTS = [[0.5, 0.35], [1, 0.16]], QI_STREAM = { len: 2.2, segs: 10, sway: 0.13, wave: 7, speed: 18 };
// 聚氣的一縷真氣：青色的氣團帶白芯，身後拖一條越來越細、越來越淡的氣尾
function drawQiWisp(ctx, w) {
    ctx.save();
    ctx.lineCap = 'round';
    const pts = [w, ...w.trail];
    for (const [c, extra] of [[SHAPE_OUTLINE, 3], [QI_COLOR, 0]]) {
        for (let i = 1; i < pts.length; i++) {
            const t = i / pts.length;
            ctx.globalAlpha = 1 - t * 0.8;
            ctx.strokeStyle = c; ctx.lineWidth = 6 * (1 - t) + 1 + extra;
            ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
        }
    }
    ctx.globalAlpha = 0.7;
    ctx.drawImage(getGlowSprite(QI_COLOR), w.x - 12, w.y - 12, 24, 24);
    ctx.globalAlpha = 1;
    ctx.fillStyle = QI_MID; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w.x, w.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(w.x - 1, w.y - 1, 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
function drawQiWave(ctx, q) {
    if (!inView(q)) return;
    const a = Math.atan2(q.uy, q.ux), size = q.w * QI_PALM_SCALE;
    ctx.save();
    drawQiStreamers(ctx, q.x, q.y, q.ux, q.uy, size);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(getGlowSprite(QI_COLOR), q.x - size, q.y - size, size * 2, size * 2);
    for (const [back, al] of QI_PALM_GHOSTS) {
        ctx.globalAlpha = al;
        drawQiPalm(ctx, q.x - q.ux * size * back, q.y - q.uy * size * back, a, size);
    }
    ctx.globalAlpha = 0.95;
    drawQiPalm(ctx, q.x, q.y, a, size);
    ctx.restore();
}
// 掌風：從手腕往後拖兩條青色氣流，越後面越細越淡
function drawQiStreamers(ctx, x, y, ux, uy, size) {
    const px = -uy, py = ux, S = QI_STREAM;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
        let lx = null, ly = null;
        for (let i = 0; i <= S.segs; i++) {
            const t = i / S.segs, back = size * 0.35 + t * size * S.len;
            const off = side * size * (0.2 + 0.15 * t) + Math.sin(t * S.wave - worldTime * S.speed + side) * size * S.sway;
            const sx = x - ux * back + px * off, sy = y - uy * back + py * off;
            if (lx !== null) {
                ctx.globalAlpha = 0.75 * (1 - t);
                ctx.strokeStyle = t < 0.4 ? QI_LIGHT : QI_COLOR; ctx.lineWidth = size * 0.13 * (1 - t) + 1;
                ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(sx, sy); ctx.stroke();
            }
            lx = sx; ly = sy;
        }
    }
}
// 金龍：龍頭（角、眼、鬚、張開的嘴）帶著一條由粗到細的金鱗身體，背上一排鰭
const DRAGON_BODY = '#FFB74D', DRAGON_BELLY = '#FFE0B2', DRAGON_SHADE = '#E0912E', DRAGON_FIN = '#FF8F00';
// 身體沿著衝的路線左右游動（波往尾巴推）；龍頭放大 HEAD 倍、身體最粗是寬度的 BODY 倍
const DRAGON_WAVE = { amp: 11, len: 95, speed: 10 }, DRAGON_DRAW = { head: 0.85, body: 1.15, glow: 90 };
function dragonPoint(d, s) {
    const off = Math.sin(s / DRAGON_WAVE.len * Math.PI * 2 - worldTime * DRAGON_WAVE.speed) * DRAGON_WAVE.amp;
    return { x: d.sx + d.ux * s - d.uy * off, y: d.sy + d.uy * s + d.ux * off };
}
function drawDragon(ctx, d) {
    if (d.body.length < 2) return;
    const pts = d.body.map(s => dragonPoint(d, s)), n = pts.length, W = DRAGON.width * DRAGON_DRAW.body, G = DRAGON_DRAW.glow;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(getGlowSprite(DRAGON_BODY), pts[0].x - G / 2, pts[0].y - G / 2, G, G);
    ctx.globalAlpha = 1;
    // 身體：一段一段由粗到細（先描邊、再上色、再畫肚子那條淺色）
    for (const [col, extra, frac] of [[SHAPE_OUTLINE, 3, 1], [DRAGON_BODY, 0, 1], [DRAGON_BELLY, 0, 0.35]]) {
        ctx.strokeStyle = col;
        for (let i = 1; i < n; i++) {
            ctx.lineWidth = (W * (1 - i / n * 0.75)) * frac + extra;
            ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
        }
    }
    // 鱗片與背鰭
    ctx.strokeStyle = DRAGON_SHADE; ctx.lineWidth = 1.4;
    ctx.fillStyle = DRAGON_FIN;
    for (let i = 2; i < n - 1; i += 2) {
        const a = Math.atan2(pts[i - 1].y - pts[i + 1].y, pts[i - 1].x - pts[i + 1].x), w = W * (1 - i / n * 0.75) / 2;
        const c = Math.cos(a), s = Math.sin(a), { x, y } = pts[i];
        ctx.beginPath(); ctx.moveTo(x - s * w * 0.6 - c * 3, y + c * w * 0.6 - s * 3); ctx.lineTo(x, y); ctx.lineTo(x + s * w * 0.6 - c * 3, y - c * w * 0.6 - s * 3); ctx.stroke();
        if (i % 4 === 2) {
            ctx.save(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(x - s * w - c * 4, y + c * w - s * 4); ctx.lineTo(x - s * (w + 6) + c * 2, y + c * (w + 6) + s * 2); ctx.lineTo(x - s * w + c * 4, y + c * w + s * 4); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
    }
    // 龍頭
    const h = pts[0], a = Math.atan2(h.y - pts[1].y, h.x - pts[1].x);
    ctx.translate(h.x, h.y); ctx.rotate(a);
    ctx.scale(DRAGON_DRAW.head, Math.cos(a) < 0 ? -DRAGON_DRAW.head : DRAGON_DRAW.head);
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    // 鬚：從鼻頭往後飄
    ctx.strokeStyle = DRAGON_BELLY; ctx.lineWidth = 1.6;
    for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(30, s * 1.5 - 1);
        for (let t = 1; t <= 8; t++) ctx.lineTo(30 - t * 6, s * (3 + t * 2) + Math.sin(worldTime * 14 + t * 0.9 + s) * 2.5);
        ctx.stroke();
    }
    const H = DRAGON_HEAD_BOX;
    ctx.drawImage(dragonHeadSprite(), -H.ox, -H.oy, H.w, H.h);
    ctx.restore();
}
// 龍頭貼圖（朝右、脖子在原點）：往後掃的鬃毛、兩支鹿角、皺起的眉骨、怒眼、張開的嘴（上下兩排獠牙）、鼻孔
// 單位跟龍頭的畫法一樣，貼圖畫成 DRAGON_HEAD_RES 倍解析度
const DRAGON_HEAD_BOX = { ox: 18, oy: 32, w: 56, h: 48 }, DRAGON_HEAD_RES = 3;
const dragonHeadSprite = spriteOnce(DRAGON_HEAD_BOX.w * DRAGON_HEAD_RES, DRAGON_HEAD_BOX.h * DRAGON_HEAD_RES, g => {
    g.scale(DRAGON_HEAD_RES, DRAGON_HEAD_RES);
    g.translate(DRAGON_HEAD_BOX.ox, DRAGON_HEAD_BOX.oy);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    // 鬃毛：三撮往後掃的火焰形
    g.fillStyle = DRAGON_FIN;
    for (const [y0, tx, ty] of [[-9, -16, -18], [-2, -18, -5], [5, -15, 9]]) {
        g.beginPath(); g.moveTo(0, y0 - 3);
        g.quadraticCurveTo(-6, y0 - 6, tx, ty);
        g.quadraticCurveTo(-7, y0 + 1, -1, y0 + 4);
        g.closePath(); g.fill(); g.stroke();
    }
    // 鹿角：主幹往後上方彎，中間岔一支
    g.fillStyle = '#FFF3E0';
    for (const [bx, tx, ty] of [[7, -9, -29], [2, -15, -21]]) {
        g.beginPath(); g.moveTo(bx, -10);
        g.quadraticCurveTo(bx - 4, -18, tx, ty);
        g.quadraticCurveTo(bx - 3, -15, bx + 3, -10);
        g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(bx - 4, -17); g.lineTo(bx - 1, -23); g.stroke();
    }
    // 下顎（張開）與口腔
    g.fillStyle = '#4E342E';
    g.beginPath(); g.moveTo(8, 1); g.lineTo(31, 1); g.lineTo(27, 6); g.lineTo(9, 7); g.closePath(); g.fill();
    g.fillStyle = DRAGON_SHADE;
    g.beginPath(); g.moveTo(3, 5); g.lineTo(27, 6); g.quadraticCurveTo(29, 10, 22, 12); g.lineTo(4, 12); g.quadraticCurveTo(-1, 9, 3, 5); g.closePath(); g.fill(); g.stroke();
    // 頭：額頭、眉骨、長吻、鼻頭
    const grad = g.createLinearGradient(0, -15, 0, 6);
    grad.addColorStop(0, '#FFE0B2'); grad.addColorStop(0.45, DRAGON_BODY); grad.addColorStop(1, DRAGON_SHADE);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-4, -9);
    g.bezierCurveTo(2, -16, 12, -16, 17, -11);
    g.bezierCurveTo(21, -9, 25, -9, 29, -9);
    g.bezierCurveTo(33, -8, 35, -4, 33, 0);
    g.lineTo(31, 1);
    g.lineTo(8, 2);
    g.bezierCurveTo(4, 5, 0, 7, -4, 5);
    g.closePath(); g.fill(); g.stroke();
    // 獠牙：上排朝下、下排朝上
    g.fillStyle = '#FFFFFF'; g.lineWidth = 0.9;
    for (const x of [13, 19, 25, 29]) { g.beginPath(); g.moveTo(x - 1.6, 1.5); g.lineTo(x, 5); g.lineTo(x + 1.6, 1.5); g.closePath(); g.fill(); g.stroke(); }
    for (const x of [15, 21, 26]) { g.beginPath(); g.moveTo(x - 1.4, 6.6); g.lineTo(x, 3.6); g.lineTo(x + 1.4, 6.4); g.closePath(); g.fill(); g.stroke(); }
    // 鼻孔、眉骨、臉頰的鱗
    g.lineWidth = 1.4;
    g.beginPath(); g.arc(30, -5, 1.6, Math.PI * 0.2, Math.PI * 1.6); g.stroke();
    g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(7, -11); g.quadraticCurveTo(13, -11, 18, -8); g.stroke();
    g.strokeStyle = '#B26A00'; g.lineWidth = 1;
    for (const [x, y] of [[0, -1], [4, 1], [-1, 3]]) { g.beginPath(); g.arc(x, y, 2.2, Math.PI * 0.1, Math.PI * 0.9); g.stroke(); }
    // 怒眼：杏仁形眼白、直立的瞳孔、一點反光
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.fillStyle = '#FFF8E1';
    g.beginPath(); g.moveTo(9, -6); g.quadraticCurveTo(13, -10, 17, -6.5); g.quadraticCurveTo(13, -3.5, 9, -6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE;
    g.beginPath(); g.ellipse(13.6, -6.4, 0.9, 2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.arc(14.4, -7.3, 0.6, 0, Math.PI * 2); g.fill();
    // 亮部
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath(); g.ellipse(22, -8, 5, 1.2, 0.05, 0, Math.PI * 2); g.fill();
});

// ---------- 氣功波：一道穿透的月牙，飛到盡頭消失（爆勁炸開、回龍勁折返） ----------
// widthMult／power：蓄了幾秒的氣算出來的寬度和傷害倍數（金鐘氣場的小波是固定的小倍數）
function fireQi(p, ux, uy, widthMult, power) {
    const k = monkState(), ring = bl('qiRing'), n = (ring ? QI_RING.count : 1) + bl('qiCount'), base = Math.atan2(uy, ux), gap = ring ? Math.PI * 2 / n : QI.spread;
    const dmg = qiDamage() * comboMult() * power * (ring ? QI_RING.share : 1), w = QI.width * (1 + blessVal('qiWidth')) * widthMult, len = qiLength();
    for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * gap;
        k.waves.push({ x: p.pos.x, y: p.pos.y, ux: Math.cos(a), uy: Math.sin(a), dist: 0, dmg, w, len, push: QI.push * power, hit: new Set() });
        if (bl('qiWall')) k.walls.push({ x: p.pos.x, y: p.pos.y, ux: Math.cos(a), uy: Math.sin(a), len, w: w * QI_WALL.widthShare, dmg: dmg * QI_WALL.share, age: 0, hold: qiWallTime(), hit: new Map() });
    }
}
function updateQiWaves(dt) {
    const k = monkState(), p = gameState.player;
    for (let i = k.waves.length - 1; i >= 0; i--) {
        const q = k.waves[i], step = QI.speed * dt;
        // 回程：每格重新瞄準武僧現在的位置
        if (q.back) {
            const dx = p.pos.x - q.x, dy = p.pos.y - q.y, d = Math.hypot(dx, dy) || 1;
            if (d <= RETURN_QI_CATCH || q.dist >= q.len * RETURN_QI_MAX) {
                spawnParticles(q.x, q.y, '#B2EBF2', 8, 60, 0.3, 2);
                k.waves.splice(i, 1);
                continue;
            }
            q.ux = dx / d; q.uy = dy / d;
            q.trail.push({ x: q.x, y: q.y });
            if (q.trail.length > RETURN_QI_TRAIL) q.trail.shift();
        }
        if (!q.back && bl('guidedQi')) steerQi(q, dt);
        q.x += q.ux * step; q.y += q.uy * step; q.dist += step;
        const half = q.w / 2, pops = [];
        monsterGrid.forEachTouching(q, half, m => {
            if (!m.isAlive || q.hit.has(m)) return;
            q.hit.add(m);
            m.lastQiHit = true;
            m.takeDamage(q.dmg);
            if (bl('buriedForce')) buryForce(k, m, q.dmg, pops);
            if (k.cloudPower) { k.clouds.push({ x: m.pos.x, y: m.pos.y, ux: q.ux, uy: q.uy, age: 0, tickT: 0, power: k.cloudPower }); k.cloudPower = 0; }
            addCombo(1);
            if (m.isAlive) m.lastQiHit = false;
            else if (bl('qiGather')) k.qiWisps.push({ x: m.pos.x, y: m.pos.y, v: QI_GATHER.speed, t: 0, side: Math.random() < 0.5 ? -1 : 1, trail: [] });
            // 轟出去：怪順著波的方向被推開（首領不吃控制，跳「免疫」）
            if (m.isAlive && q.push) m.knockVel = { x: q.ux * q.push, y: q.uy * q.push };
        });
        for (const b of pops) popBuried(b);
        if (!q.back && q.dist >= q.len) {
            if (bl('splitWave') && !q.split) splitWave(k, q);
            if (bl('qiBurst')) {
                const burstDmg = q.dmg * QI_BURST_SHARE;
                monsterGrid.forEachTouching(q, QI_BURST_RADIUS, m => {
                    if (m.isAlive) afterDelay(ringReach(q, m, QI_BURST_RADIUS, QI_BURST_TIME, QI_BURST_EASE), () => { if (m.isAlive) m.takeDamage(burstDmg); });
                });
                gameState.visualEffects.push(new QiBurstEffect({ x: q.x, y: q.y }, QI_BURST_RADIUS, Math.atan2(q.uy, q.ux)));
            }
            if (bl('returningQi') && !q.split) {
                q.back = true; q.dist = 0; q.hit = new Set(); q.trail = [];
                gameState.visualEffects.push(new QiTurnEffect({ x: q.x, y: q.y }));
            } else k.waves.splice(i, 1);
        }
    }
}

// ---------- 氣牆 ----------
// 牆跟著波長出去（長度 = 飛了多久 × 波速，最長到波的射程），波飛完之後再留 hold 秒
function qiWallLen(wl) { return Math.min(wl.len, wl.age * QI.speed); }
function qiWallLeft(wl) { return wl.len / QI.speed + wl.hold - wl.age; }
function updateQiWalls(dt) {
    const k = monkState();
    for (let i = k.walls.length - 1; i >= 0; i--) {
        const wl = k.walls[i];
        wl.age += dt;
        if (qiWallLeft(wl) <= 0) { k.walls.splice(i, 1); continue; }
        const L = qiWallLen(wl), half = wl.w / 2, c = { x: wl.x + wl.ux * L / 2, y: wl.y + wl.uy * L / 2 };
        monsterGrid.forEachTouching(c, Math.hypot(L / 2, half), m => {
            if (!m.isAlive || (wl.hit.get(m) || 0) > worldTime || !touchesBand(wl, wl.ux, wl.uy, L, half, m)) return;
            wl.hit.set(m, worldTime + QI_WALL.every);
            m.takeDamage(wl.dmg);
            addCombo(1);
            if (!m.isAlive) return;
            // 往牆外彈：牠在牆的哪一側就往哪一側彈
            const side = (m.pos.x - wl.x) * -wl.uy + (m.pos.y - wl.y) * wl.ux >= 0 ? 1 : -1, px = -wl.uy * side, py = wl.ux * side;
            m.knockVel = { x: px * QI_WALL.knock, y: py * QI_WALL.knock };
            if (inView(m.pos)) gameState.visualEffects.push(new QiWallHitEffect({ x: m.pos.x - px * m.radius, y: m.pos.y - py * m.radius }, Math.atan2(py, px)));
        });
    }
}
// 氣牆的樣子：地上一條青色的氣帶（兩條起伏的亮邊），帶子上一根根往上冒的氣柱（越往上越淡、高低起伏），氣柱頂上飄著往上升的氣點；
// 剛長出來時從波經過的地方立起來，快散的時候整道淡掉
const QI_WALL_LOOK = { gap: 13, height: 24, sway: 0.35, flick: 5, rise: 0.9, edgeWave: 0.07, edgeSpeed: 6, rim: 0.85, grow: 0.12, fade: 0.35, mote: 2.2,
    band: 'rgba(178, 235, 242, 0.32)', clear: 'rgba(128, 222, 234, 0)', edge: '#B2EBF2', pillarFoot: 'rgba(128, 222, 234, 0.75)', pillarTop: 'rgba(224, 247, 250, 0)', moteCol: '#E0F7FA' };
function drawQiWall(ctx, wl) {
    const L = qiWallLen(wl);
    if (L < 2) return;
    const S = QI_WALL_LOOK, half = wl.w / 2, alpha = Math.min(1, qiWallLeft(wl) / S.fade);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(wl.x, wl.y);
    ctx.rotate(Math.atan2(wl.uy, wl.ux));
    const g = ctx.createLinearGradient(0, -half, 0, half);
    g.addColorStop(0, S.clear); g.addColorStop(0.5, S.band); g.addColorStop(1, S.clear);
    ctx.fillStyle = g;
    ctx.fillRect(0, -half, L, half * 2);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of [-1, 1]) {
        for (const [col, lw] of [[SHAPE_OUTLINE, 3.5], [S.edge, 1.8]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath();
            for (let x = 0; x <= L; x += 6) {
                const y = s * half * (S.rim + (1 - S.rim) * Math.sin(x * S.edgeWave + worldTime * S.edgeSpeed * s));
                if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
    }
    ctx.restore();
    // 氣柱：畫面上一律往上冒（牆是立著的），從牆的起點長到現在的長度
    ctx.save();
    ctx.lineCap = 'round';
    for (let d = S.gap / 2; d < L; d += S.gap) {
        const up = Math.min(1, (L - d) / (QI.speed * S.grow));
        const px = wl.x + wl.ux * d, py = wl.y + wl.uy * d, h = S.height * up * (1 - S.sway + S.sway * Math.sin(worldTime * S.flick + d * 0.7));
        const lg = ctx.createLinearGradient(px, py, px, py - h);
        lg.addColorStop(0, S.pillarFoot); lg.addColorStop(1, S.pillarTop);
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = lg; ctx.lineWidth = Math.max(3, half * 0.35);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - h); ctx.stroke();
        const ph = (worldTime * S.rise + d * 0.053) % 1;
        ctx.globalAlpha = alpha * (1 - ph);
        ctx.fillStyle = S.moteCol;
        ctx.beginPath(); ctx.arc(px + Math.sin(d + worldTime * 3) * 2, py - h * (0.4 + ph * 0.9), S.mote, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}
// 怪撞到氣牆：撞到的那一側鼓起一道青色的弧（往彈開的方向凸），濺出幾點氣
class QiWallHitEffect extends TimedEffect {
    constructor(pos, a) {
        super(pos, 0.28); this.a = a;
        this.bits = Array.from({ length: 4 }, () => ({ a: a + (Math.random() - 0.5) * 1.6, v: 30 + Math.random() * 30 }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, r = 9 + 10 * k;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.lineCap = 'round';
        for (const [col, lw] of [[SHAPE_OUTLINE, 5], ['#B2EBF2', 2.6], ['#E0F7FA', 1]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(x - Math.cos(this.a) * r * 0.6, y - Math.sin(this.a) * r * 0.6, r, this.a - 0.9, this.a + 0.9); ctx.stroke();
        }
        ctx.fillStyle = '#E0F7FA';
        for (const b of this.bits) { ctx.beginPath(); ctx.arc(x + Math.cos(b.a) * b.v * k, y + Math.sin(b.a) * b.v * k, 1.8, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }
}

// ---------- 傳說「回龍勁」：折返的氣功波 ----------
// 回程：手掌掉頭朝武僧飛回來，身後拖著兩股互相纏繞的青色氣（去程是兩條平行的掌風，一看就分得出去跟回）
const RETURN_QI_HELIX = { twist: 1.1, spin: 14, amp: 0.38 };
function drawReturningQi(ctx, q) {
    const pts = [...q.trail, { x: q.x, y: q.y }], n = pts.length, size = q.w * QI_PALM_SCALE, H = RETURN_QI_HELIX;
    ctx.save();
    ctx.lineCap = 'round';
    for (const ph of [0, Math.PI]) {
        let lx = null, ly = null;
        for (let i = 0; i < n; i++) {
            const a = pts[Math.min(n - 1, i + 1)], b = pts[Math.max(0, i - 1)], dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 1;
            const t = i / Math.max(1, n - 1), off = Math.sin(i * H.twist - worldTime * H.spin + ph) * size * H.amp * t;
            const sx = pts[i].x - dy / d * off, sy = pts[i].y + dx / d * off;
            if (lx !== null) {
                ctx.globalAlpha = 0.25 + 0.65 * t;
                for (const [col, lw] of [[SHAPE_OUTLINE, size * 0.16 * t + 2.6], [ph ? QI_COLOR : QI_LIGHT, size * 0.16 * t + 1]]) {
                    ctx.strokeStyle = col; ctx.lineWidth = lw;
                    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(sx, sy); ctx.stroke();
                }
            }
            lx = sx; ly = sy;
        }
    }
    ctx.globalAlpha = 0.5;
    ctx.drawImage(getGlowSprite(QI_COLOR), q.x - size, q.y - size, size * 2, size * 2);
    ctx.globalAlpha = 0.95;
    drawQiPalm(ctx, q.x, q.y, Math.atan2(q.uy, q.ux), size);
    ctx.restore();
}
// 折返那一下：三團祥雲繞著掌心捲成一個漩渦往內收
const QI_TURN_TIME = 0.4, QI_TURN_CURLS = 3;
class QiTurnEffect extends TimedEffect {
    constructor(pos) { super(pos, QI_TURN_TIME); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, r = 26 * (1 - k * 0.6);
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.7;
        ctx.drawImage(getGlowSprite(QI_COLOR), x - 30, y - 30, 60, 60);
        ctx.globalAlpha = 1 - k;
        for (let j = 0; j < QI_TURN_CURLS; j++) {
            const a = k * 7 + j * Math.PI * 2 / QI_TURN_CURLS;
            drawCloudCurl(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r, 7 * (1 - k * 0.4), a + Math.PI / 2, 1, QI_LIGHT, 2.4);
        }
        ctx.restore();
    }
}

// ---------- 傳說「金剛怒目」：連擊被打斷時炸開 ----------
function vajraBlast(combo) {
    const p = gameState.player;
    const r = Math.min(VAJRA_RADIUS_MAX, VAJRA_RADIUS + combo * VAJRA_RADIUS_PER);
    const dmg = fistDamage() * comboMult() * VAJRA_SHARE;
    const cx = p.pos.x, cy = p.pos.y;
    // 震波環推到碰到牠的身體才挨打、被震開
    monsterGrid.forEachTouching(p.pos, r, m => {
        if (!m.isAlive) return;
        afterDelay(ringReach(p.pos, m, r, VAJRA_BLAST_TIME, VAJRA_BLAST_EASE), () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (m.isAlive) { const d = normalizeVector({ x: m.pos.x - cx, y: m.pos.y - cy }); m.knockVel = { x: d.x * VAJRA_KNOCK, y: d.y * VAJRA_KNOCK }; }
        });
    });
    gameState.visualEffects.push(new VajraBlastEffect(p.pos, r));
    spawnFloatText(p.pos.x, p.pos.y - 44, `金剛怒目 ${Math.floor(combo)}`, VAJRA_GOLD, 16, 1.0, 'vajraWrath');
    spawnParticles(p.pos.x, p.pos.y, VAJRA_GOLD, 24, r * 2, 0.5, 3);
    addShake(Math.min(10, 4 + combo / 30));
    Sfx.play('nova');
}
// 震波：琥珀金的粗環往外推，環上一圈金剛杵的尖刺朝外，地上留下放射狀的裂痕
const VAJRA_GOLD = '#FFB300', VAJRA_LIGHT = '#FFF8E1', VAJRA_PRONGS = 12, VAJRA_CRACK = 'rgba(30, 20, 10, 0.5)';
const VAJRA_BLAST_TIME = 0.55, VAJRA_BLAST_EASE = 2;
class VajraBlastEffect extends TimedEffect {
    constructor(pos, radius) {
        super({ x: pos.x, y: pos.y }, VAJRA_BLAST_TIME);
        this.radius = radius;
        this.cracks = Array.from({ length: 9 }, () => ({ a: Math.random() * Math.PI * 2, len: radius * (0.5 + Math.random() * 0.4), bend: (Math.random() - 0.5) * 0.4 }));
    }
    draw(ctx) {
        const t = 1 - this.life / this.duration, ease = 1 - Math.pow(1 - t, VAJRA_BLAST_EASE);
        const r = this.radius * ease, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / 0.25);
        ctx.strokeStyle = VAJRA_CRACK; ctx.lineWidth = 2;
        ctx.beginPath();
        for (const c of this.cracks) {
            const l = c.len * Math.min(1, t * 2.5), mx = x + Math.cos(c.a) * l * 0.5, my = y + Math.sin(c.a) * l * 0.5;
            ctx.moveTo(x, y); ctx.lineTo(mx + Math.cos(c.a + c.bend) * 4, my + Math.sin(c.a + c.bend) * 4); ctx.lineTo(x + Math.cos(c.a + c.bend) * l, y + Math.sin(c.a + c.bend) * l);
        }
        ctx.stroke();
        ctx.globalAlpha = (1 - t) * 0.35;
        ctx.fillStyle = VAJRA_LIGHT;
        ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1 - t;
        for (const [col, lw] of [[SHAPE_OUTLINE, 11 * (1 - t) + 4], [VAJRA_GOLD, 8 * (1 - t) + 2]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = VAJRA_GOLD; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        for (let i = 0; i < VAJRA_PRONGS; i++) {
            const a = i * Math.PI * 2 / VAJRA_PRONGS + t * 0.6, c = Math.cos(a), s = Math.sin(a), len = 12 * (1 - t) + 4;
            ctx.beginPath();
            ctx.moveTo(x + c * r - s * 4, y + s * r + c * 4);
            ctx.lineTo(x + c * (r + len), y + s * (r + len));
            ctx.lineTo(x + c * r + s * 4, y + s * r - c * 4);
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 大招：十八羅漢陣（硬功的招式卡） ----------
// 每一輪最多畫幾朵拳花；羅漢出拳往圈裡探多遠、探多久
const ARHAT_HIT_FX = 10, ARHAT_LUNGE = 9, ARHAT_LUNGE_TIME = 0.15, ARHAT_FX_PER = 0.25, ARHAT_FX_MAX = 2;
// 地上的法輪：雙層金環（陣的範圍）、八根輪輻、中間輪轂，慢慢轉
const DHARMA_SPOKES = 8, DHARMA_SPIN = 0.4;
function drawDharmaWheel(ctx, c, r, alpha) {
    const spin = worldTime * DHARMA_SPIN;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.globalAlpha = alpha * 0.18;
    ctx.fillStyle = '#FFE082';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineCap = 'round';
    for (const [col, lw] of [[SHAPE_OUTLINE, 5], ['#FFCA28', 2.6]]) {
        ctx.globalAlpha = alpha * 0.8;
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, r - 8, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
        // 輪輻淡一點：陣裡擠滿了怪，線太實會把整片切碎
        ctx.globalAlpha = alpha * 0.3;
        ctx.beginPath();
        for (let i = 0; i < DHARMA_SPOKES; i++) { const a = spin + i * Math.PI * 2 / DHARMA_SPOKES; ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14); ctx.lineTo(Math.cos(a) * (r - 8), Math.sin(a) * (r - 8)); }
        ctx.stroke();
    }
    ctx.globalAlpha = alpha * 0.8;
    // 輪輻穿出外環的地方各一顆寶珠
    ctx.fillStyle = '#FFE082'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
    for (let i = 0; i < DHARMA_SPOKES; i++) {
        const a = spin + i * Math.PI * 2 / DHARMA_SPOKES;
        ctx.beginPath(); ctx.arc(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4), 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
// 陣中無敵：只有站在陣裡才無敵（陣放下就不動）。以前走到哪都無敵，亂選拿到羅漢陣就是每 26 秒 6 秒無敵，
// 不管有沒有走硬功的路子（亂選贏的局全都有羅漢陣）
function inArhats(k, p) {
    if (k.arhatT <= 0 || !p) return false;
    const r = MONK.arhats.radius;
    return distanceSq(p.pos, k.arhatPos) <= r * r;
}
function arhatCrowdMult(inArray) {
    return 1 + ARHAT_CROWD.perFoe * inArray.length;
}
function useArhats() {
    const k = monkState(), p = gameState.player, A = MONK.arhats;
    k.arhatT = A.duration; k.arhatTick = 0; k.arhatKills = 0;
    k.arhatPos = { x: p.pos.x, y: p.pos.y };
    k.arhatTrail = [];
    if (bl('arhatChant')) arhatChant(k.arhatPos);
    spawnFloatText(p.pos.x, p.pos.y - 44, '十八羅漢陣！', '#FFE082', 18, 1.3, 'arhats');
    spawnParticles(p.pos.x, p.pos.y, '#FFE082', 36, 200, 0.7, 3);
    addShake(6);
    Sfx.play('boss');
    gameState.ultCooldown = A.cooldown;
    gameState.run.novas++;
    stats().novas++;
    return true;
}

// ---------- 十三棍僧（傳說）：每波開頭助陣、時間到離開 ----------
class StaffMonk extends SummonUnit {
    constructor(x, y, level, p) { super(x, y, CONFIG.staffMonk, level, p); this.life = STAFF_MONK_TIME; }
    update(dt, monsters, summons, player) {
        if (!this.isAlive) return;
        this.life -= dt;
        if (this.life <= 0) { this.die(); return; }
        super.update(dt, monsters, summons, player);
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        t.takeDamage(this.attack * comboMult());
        gameState.visualEffects.push(new StaffSwingEffect(this.pos, t.pos));
        this.attackCooldown = 1 / this.attackSpeed;
    }
    die() {
        if (!this.isAlive) return;
        this.isAlive = false;
        gameState.units.StaffMonk.count--;
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#FFB74D', 8, 60, 0.4);
    }
}
// 棍僧一棍掃過去：齊眉棍（木色棍身、兩頭包銅）從身側掄一個弧打到怪身上，掃過的地方留一道淡淡的弧影，打中的那一下迸一圈木屑
const STAFF_SWING = { time: 0.22, len: 30, from: -1.3, to: 0.5, hitAt: 0.6 };
class StaffSwingEffect extends TimedEffect {
    constructor(from, to) {
        super({ x: from.x, y: from.y }, STAFF_SWING.time);
        this.a = Math.atan2(to.y - from.y, to.x - from.x);
        this.side = Math.random() < 0.5 ? 1 : -1;
        this.hit = { x: to.x, y: to.y };
    }
    draw(ctx) {
        const S = STAFF_SWING, k = 1 - this.life / this.duration, e = 1 - (1 - Math.min(1, k / S.hitAt)) ** 2;
        const { x, y } = this.pos, a0 = this.a + S.from * this.side, cur = a0 + (S.to - S.from) * this.side * e;
        ctx.save();
        ctx.lineCap = 'round';
        // 弧影
        ctx.globalAlpha = 0.35 * (1 - k);
        ctx.fillStyle = '#FFE0B2';
        ctx.beginPath(); ctx.arc(x, y, S.len, Math.min(a0, cur), Math.max(a0, cur)); ctx.arc(x, y, S.len * 0.35, Math.max(a0, cur), Math.min(a0, cur), true); ctx.closePath(); ctx.fill();
        // 棍身
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        const ex = x + Math.cos(cur) * S.len, ey = y + Math.sin(cur) * S.len, bx = x - Math.cos(cur) * S.len * 0.25, by = y - Math.sin(cur) * S.len * 0.25;
        for (const [col, lw] of [[SHAPE_OUTLINE, 5.2], ['#A1887F', 3]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke(); }
        ctx.fillStyle = '#FFCA28'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        for (const [px, py] of [[ex, ey], [bx, by]]) { ctx.beginPath(); ctx.arc(px, py, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        // 打中：一圈往外蹦的木屑
        if (k >= S.hitAt) {
            const t = (k - S.hitAt) / (1 - S.hitAt);
            ctx.globalAlpha = 1 - t; ctx.strokeStyle = '#FFE0B2'; ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + this.a, d0 = 4 + t * 8, d1 = d0 + 5; ctx.moveTo(this.hit.x + Math.cos(a) * d0, this.hit.y + Math.sin(a) * d0); ctx.lineTo(this.hit.x + Math.cos(a) * d1, this.hit.y + Math.sin(a) * d1); }
            ctx.stroke();
        }
        ctx.restore();
    }
}

// ================= 每派補到 4 張的傳說 =================
// 十八羅漢圍成的圈轉多快（畫陣、羅漢下山從哪裡衝出去都用這個）
const ARHAT_SPIN = 0.3;
// r 半徑內圍最多隻的那隻怪（拿 pos 附近 range 內最近幾隻當候選）；skip 那隻不算
function densestMonster(pos, range, r, skip = null) {
    let best = null, bestN = -1;
    for (const c of nearestMonsters(pos, range, DENSE_CANDIDATES)) {
        if (c === skip) continue;
        let n = 0;
        monsterGrid.forEachTouching(c.pos, r, o => { if (o.isAlive && !o.stealthed && o !== skip) n++; });
        if (n > bestN) { bestN = n; best = c; }
    }
    return best;
}

// ---------- 傳說「千手」（外功）：身後現出千手法相，拳影從一隻隻手掌打出去 ----------
function handAngle(i) { return Math.PI + HANDS.edge + (Math.PI - HANDS.edge * 2) * i / (HANDS.arms - 1); }
function handTip(p, i) { const a = handAngle(i % HANDS.arms); return { x: p.pos.x + Math.cos(a) * HANDS.r, y: p.pos.y - HANDS.lift + Math.sin(a) * HANDS.r }; }
function updateThousandHands(dt, p, k) {
    if ((k.handsT -= dt) > 0) return;
    const near = nearestMonsters(p.pos, HANDS.range, HANDS.count);
    if (!near.length) { k.handsT = 0; return; }
    k.handsT = HANDS.every;
    const dmg = fistDamage() * comboMult();
    for (let i = 0; i < HANDS.count; i++) {
        const t = near[i % near.length];
        afterDelay(HANDS.stagger * i / HANDS.count, () => {
            const q = gameState.player;
            if (!t.isAlive || !q || !q.isAlive) return;
            throwFist(handTip(q, i), t, dmg, 'hero', fistScale());
        });
    }
    gameState.visualEffects.push(new ThousandHandsEffect(p));
    introduceOnce('thousandHands', '千手', '身後現出千手法相，一口氣打出一堆拳影，分給身邊的怪', SCHOOLS.external.color, 'thousandHands');
    addShake(3);
    Sfx.play('nova');
}
// 法相：頭後一圈金光，二十幾隻金色手臂扇形張開，一波一波從左到右往外打
const HANDS_GOLD = '#FFD54F';
class ThousandHandsEffect extends TimedEffect {
    constructor(p) { super(p.pos, HANDS.time); }
    draw(ctx) {
        const H = HANDS, t = this.duration - this.life, k = t / this.duration, { x, y } = this.pos, cy = y - H.lift;
        const a = Math.min(1, t / H.fadeIn, this.life / H.fadeOut), base = ctx.getTransform(), img = getHandArm();
        ctx.save();
        ctx.globalAlpha = a * 0.5;
        ctx.drawImage(getGlowSprite(HANDS_GOLD), x - H.r * 1.6, cy - H.r * 1.6, H.r * 3.2, H.r * 3.2);
        ctx.globalAlpha = a;
        for (let i = 0; i < H.arms; i++) {
            const ph = Math.max(0, Math.sin((k * 3 - i / H.arms) * Math.PI * 2));
            drawImageAt(ctx, base, img, x, cy, handAngle(i), 0.85 + 0.25 * ph, H.start, -H.armH / 2, H.armW, H.armH);
        }
        ctx.setTransform(base);
        for (const [c, lw] of [[SHAPE_OUTLINE, 5], [HANDS_GOLD, 2.6]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, cy, H.start - 2, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
}
// 一隻手臂（朝 +x）：細長的金色前臂、手腕一圈深金手環、張開的手掌——四根手指分開、拇指往上翹，亮面一道
const ARM_RES = 3;
// 手指（描邊粗線再疊一條金線）：從 (x0, y0) 經 (x1, y1) 到 (x2, y2)
function armFinger(g, x0, y0, x1, y1, x2, y2, w) {
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1, y1, x2, y2);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = w + 1.6; g.stroke();
    g.strokeStyle = '#FFE082'; g.lineWidth = w; g.stroke();
}
const getHandArm = spriteOnce(HANDS.armW * ARM_RES, HANDS.armH * ARM_RES, g => {
    g.scale(ARM_RES, ARM_RES); g.translate(0, HANDS.armH / 2);
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.fillStyle = '#FFCA28';
    g.beginPath(); g.moveTo(0, -1.8); g.lineTo(20, -2.8); g.lineTo(20, 2.8); g.lineTo(0, 1.8); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFB300'; g.beginPath(); g.rect(18, -3.8, 3.4, 7.6); g.fill(); g.stroke();
    for (const [dy, len] of [[-3.3, 8], [-1.1, 9.4], [1.1, 9], [3.3, 7.4]]) armFinger(g, 27, dy * 0.8, 27 + len * 0.6, dy * 1.2, 27 + len, dy * 1.7, 2);
    armFinger(g, 23.5, -3.4, 25, -7.4, 28.4, -8.2, 2.2);
    g.fillStyle = '#FFE082'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(21.4, -3.6); g.quadraticCurveTo(25, -4.8, 28.4, -3.8); g.quadraticCurveTo(29.6, 0, 28.4, 3.8); g.quadraticCurveTo(25, 4.8, 21.4, 3.6); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#B07A18'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(23.4, -1.6); g.quadraticCurveTo(25.4, 0, 23.4, 1.8); g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(3, -0.8); g.lineTo(16, -1.6); g.stroke();
});

// ---------- 傳說「擒拿手」（外功）：同一隻挨滿幾拳，金色大手抓住牠往怪堆裡摔 ----------
function grabThrow(m, f) {
    const dmg = f.dmg * GRAB.mult;
    m.takeDamage(dmg);
    addCombo(1, true);
    if (inView(m.pos)) gameState.visualEffects.push(new GrabHandEffect(m.pos, m.radius));
    introduceOnce('grabThrow', '擒拿手', '連擊每過一段，金色大手抓住你正在打的那隻，往怪最多的地方摔過去', SCHOOLS.external.color, 'grabThrow');
    if (!m.isAlive) return;
    const to = densestMonster(m.pos, GRAB.seek, GRAB.crowd, m), a = to ? Math.atan2(to.pos.y - m.pos.y, to.pos.x - m.pos.x) : f.a;
    launchMonster(m, Math.cos(a), Math.sin(a), GRAB.speed, dmg * LAUNCH.impactShare, null, true);
}
// 大手從上面張開爪子罩下來，一半時間收成抓握，抓住的那一下爆一圈金光
const GRAB_SIZE = 48, GRAB_RES = 3;
class GrabHandEffect extends TimedEffect {
    constructor(pos, r) { super({ x: pos.x, y: pos.y }, GRAB.time); this.r = r; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, S = GRAB_SIZE * (0.8 + this.r / 40), closed = k >= 0.45;
        const drop = closed ? 0 : (1 - k / 0.45) * 30;
        ctx.save();
        ctx.globalAlpha = k < 0.8 ? 1 : (1 - k) / 0.2;
        if (closed) {
            const t = (k - 0.45) / 0.55;
            ctx.globalAlpha *= 1 - t;
            for (const [c, lw] of [[SHAPE_OUTLINE, 5], [HANDS_GOLD, 3]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, S * (0.35 + 0.5 * t), 0, Math.PI * 2); ctx.stroke(); }
            ctx.globalAlpha = k < 0.8 ? 1 : (1 - k) / 0.2;
        }
        ctx.drawImage(closed ? getGrabClosed() : getGrabOpen(), x - S / 2, y - S * 0.75 - drop, S, S);
        ctx.restore();
    }
}
// 從上面伸下來的大手：上緣是前臂和深金手環，中間掌心朝下；open 四指張開成爪、拇指往外撐，closed 收成拳頭（一排指節、拇指橫扣在前面）
const GRAB_GOLD = '#FFCA28', GRAB_PALM = '#FFE082', GRAB_CUFF = '#FFB300', GRAB_CREASE = '#B07A18';
function grabStroke(g, path, w) {
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = w + 2.4; path(); g.stroke();
    g.strokeStyle = GRAB_PALM; g.lineWidth = w; path(); g.stroke();
}
function paintGrab(g, open) {
    g.scale(GRAB_RES, GRAB_RES); g.lineJoin = 'round'; g.lineCap = 'round';
    const C = GRAB_SIZE / 2;
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.8;
    g.fillStyle = GRAB_GOLD; g.beginPath(); g.rect(C - 6, 0, 12, 10); g.fill(); g.stroke();
    g.fillStyle = GRAB_CUFF; g.beginPath(); g.rect(C - 7.5, 8, 15, 4); g.fill(); g.stroke();
    if (open) {
        for (let i = 0; i < 4; i++) {
            const bx = C - 7.5 + i * 5, dx = (i - 1.5) * 7;
            grabStroke(g, () => { g.beginPath(); g.moveTo(bx, 24); g.lineTo(bx + dx * 0.7, 32); g.lineTo(bx + dx * 0.75, 40); }, 4.4);
        }
        grabStroke(g, () => { g.beginPath(); g.moveTo(C - 9, 17); g.lineTo(C - 18, 21); g.lineTo(C - 21, 28); }, 4.6);
        g.fillStyle = GRAB_PALM; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(C - 9, 12); g.lineTo(C + 9, 12); g.quadraticCurveTo(C + 11, 19, C + 9.5, 26); g.lineTo(C - 9.5, 26); g.quadraticCurveTo(C - 11, 19, C - 9, 12); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = GRAB_CREASE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(C - 6, 17); g.quadraticCurveTo(C, 15.5, C + 6, 17.5); g.moveTo(C - 5, 21); g.quadraticCurveTo(C, 19.5, C + 5, 21.5); g.stroke();
    } else {
        g.fillStyle = GRAB_GOLD; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(C - 10, 12); g.lineTo(C + 10, 12); g.quadraticCurveTo(C + 13, 22, C + 11, 30); g.lineTo(C - 11, 30); g.quadraticCurveTo(C - 13, 22, C - 10, 12); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = GRAB_PALM;
        for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(C - 7.8 + i * 5.2, 31, 2.9, 3.6, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
        grabStroke(g, () => { g.beginPath(); g.moveTo(C - 12, 19); g.quadraticCurveTo(C - 8, 26, C + 1, 25); }, 3.8);
        g.strokeStyle = GRAB_CREASE; g.lineWidth = 1;
        g.beginPath(); for (let i = 0; i < 3; i++) { const x = C - 5.2 + i * 5.2; g.moveTo(x, 28); g.lineTo(x, 31); } g.stroke();
    }
    g.strokeStyle = 'rgba(255, 255, 255, 0.7)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(C - 3.5, 1.5); g.lineTo(C - 3.5, 7.5); g.stroke();
}
const getGrabOpen = spriteOnce(GRAB_SIZE * GRAB_RES, GRAB_SIZE * GRAB_RES, g => paintGrab(g, true));
const getGrabClosed = spriteOnce(GRAB_SIZE * GRAB_RES, GRAB_SIZE * GRAB_RES, g => paintGrab(g, false));

// ---------- 傳說「銅人」（硬功）：挨滿幾下，原地立起一尊銅人出拳 ----------
const BRONZE_DUST = '#A1887F';
function bronzeHit(k, p) {
    if (++k.bronzeN < BRONZE.hits) return;
    k.bronzeN = 0;
    k.bronze.push({ pos: { x: p.pos.x, y: p.pos.y }, face: p.facingDirection, t: 0, punchT: BRONZE.first, flash: 0 });
    spawnParticles(p.pos.x, p.pos.y + 12, BRONZE_DUST, 14, 90, 0.5, 3);
    addShake(3);
    introduceOnce('bronzeMen', '銅人', `每被打中 ${BRONZE.hits} 下，原地立起一尊銅人替你出拳`, SCHOOLS.hardstyle.color, 'bronzeMen');
    Sfx.play('hit');
}
function updateBronze(dt, k) {
    for (let i = k.bronze.length - 1; i >= 0; i--) {
        const b = k.bronze[i];
        b.t += dt; b.flash = Math.max(0, b.flash - dt);
        if (b.t >= BRONZE.life) { k.bronze.splice(i, 1); if (inView(b.pos)) spawnParticles(b.pos.x, b.pos.y, BRONZE_DUST, 12, 70, 0.5, 3); continue; }
        if (b.t < BRONZE.rise || (b.punchT -= dt) > 0) continue;
        const t = nearestMonsters(b.pos, BRONZE.reach, 1)[0];
        if (!t) continue;
        b.punchT = BRONZE.interval;
        b.face = t.pos.x >= b.pos.x ? 1 : -1;
        b.flash = IMAGE_PUNCH_FLASH;
        throwFist(b.pos, t, fistDamage() * comboMult() * BRONZE.mult, 'bronze', BRONZE.fist);
    }
}
// 銅人：主角的身形鑄成深銅色，站在一塊石座上；剛立起時從石座裡往上升，出拳時往前探、亮一下
function drawBronze(ctx, p, b) {
    if (!p.image || !inView(b.pos)) return;
    const w = p.imageWidth, h = p.imageHeight, x = b.pos.x, y = b.pos.y, feet = y + h * 0.4;
    const rise = Math.min(1, b.t / BRONZE.rise), lean = b.flash > 0 ? PUNCH_LEAN * b.face : 0;
    ctx.globalAlpha = Math.min(1, (BRONZE.life - b.t) / BRONZE.fade);
    ctx.drawImage(getBronzeBase(), x - BRONZE_BASE.w / 2, feet - BRONZE_BASE.h * 0.4, BRONZE_BASE.w, BRONZE_BASE.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(x - w, y - h, w * 2, feet - (y - h)); ctx.clip();
    if (b.flash > 0) ctx.drawImage(getGlowSprite(FIST_COLORS.bronze[0]), x - w * 0.5 + lean, y - h * 0.45, w, h * 0.9);
    ctx.drawImage(getSprite(p.image, w, h, BRONZE.tint, BRONZE.strength, b.face < 0), x - w / 2 + lean, y - h / 2 + (1 - rise) * h, w, h);
    ctx.restore();
    ctx.globalAlpha = 1;
}
// 石座：灰石圓台（頂面亮、側面暗）、上緣一圈銅邊
const BRONZE_BASE = { w: 34, h: 14, res: 3 };
const getBronzeBase = spriteOnce(BRONZE_BASE.w * BRONZE_BASE.res, BRONZE_BASE.h * BRONZE_BASE.res, g => {
    const W = BRONZE_BASE.w, H = BRONZE_BASE.h;
    g.scale(BRONZE_BASE.res, BRONZE_BASE.res); g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.fillStyle = '#616161'; g.beginPath(); g.ellipse(W / 2, H * 0.55, W / 2 - 1, H * 0.4, 0, 0, Math.PI); g.lineTo(1, H * 0.35); g.ellipse(W / 2, H * 0.35, W / 2 - 1, H * 0.3, 0, Math.PI, 0, true); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#9E9E9E'; g.beginPath(); g.ellipse(W / 2, H * 0.35, W / 2 - 1, H * 0.3, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = FIST_COLORS.bronze[0]; g.lineWidth = 1.2; g.beginPath(); g.ellipse(W / 2, H * 0.35, W / 2 - 4, H * 0.2, 0, 0, Math.PI * 2); g.stroke();
});

// ---------- 傳說「羅漢下山」（硬功）：陣散時十八羅漢各自衝向一隻怪 ----------
function arhatDescend(k) {
    const A = MONK.arhats, c = k.arhatPos, D = DESCENT, dmg = A.damage * comboMult() * D.mult;
    for (let i = 0; i < A.count; i++) {
        const a = i / A.count * Math.PI * 2 + worldTime * ARHAT_SPIN, x = c.x + Math.cos(a) * A.radius, y = c.y + Math.sin(a) * A.radius;
        const t = nearestMonsters({ x, y }, D.seek, 1)[0], ang = t ? Math.atan2(t.pos.y - y, t.pos.x - x) : a;
        k.descents.push({ x, y, ux: Math.cos(ang), uy: Math.sin(ang), travel: 0, hit: new Set(), dmg });
    }
    if (inView(c)) spawnFloatText(c.x, c.y - A.radius - 14, '羅漢下山', '#FFE082', 16, 1, 'arhatCharge');
    introduceOnce('arhatCharge', '羅漢下山', '羅漢陣散的時候，十八羅漢各自衝向一隻怪，一路撞過去', SCHOOLS.hardstyle.color, 'arhatCharge');
    addShake(4);
    Sfx.play('nova');
}
function updateDescents(dt, k) {
    const D = DESCENT;
    for (let i = k.descents.length - 1; i >= 0; i--) {
        const d = k.descents[i], step = D.speed * dt;
        d.travel += step; d.x += d.ux * step; d.y += d.uy * step;
        if (d.travel >= D.travel) { k.descents.splice(i, 1); continue; }
        monsterGrid.forEachTouching(d, D.width, m => {
            if (!m.isAlive || m.stealthed || d.hit.has(m) || distanceSq(m.pos, d) > (D.width + m.radius) ** 2) return;
            d.hit.add(m);
            m.takeDamage(d.dmg);
            addCombo(1);
            if (inView(m.pos)) gameState.visualEffects.push(new FistImpactEffect({ x: m.pos.x, y: m.pos.y }, Math.atan2(d.uy, d.ux), 1, 'hero'));
            if (m.isAlive) crushStack(m);
        });
    }
}
// 衝出去的羅漢：前面一尊、身後幾尊越來越淡的殘身、一道金色風線；衝到最後一段淡掉
function drawDescents(ctx, k) {
    const img = images.arhat;
    if (!img) return;
    const D = DESCENT, w = ARHAT_W, h = w * img.naturalHeight / img.naturalWidth;
    ctx.save();
    ctx.lineCap = 'round';
    for (const d of k.descents) {
        if (!inView(d)) continue;
        const fade = Math.min(1, (D.travel - d.travel) / (D.travel * D.fade)), back = D.speed * D.ghostGap, flip = d.ux < 0;
        ctx.globalAlpha = 0.6 * fade; ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(d.x - d.ux * back * (D.ghosts + 1), d.y - d.uy * back * (D.ghosts + 1)); ctx.lineTo(d.x, d.y); ctx.stroke();
        const sp = getSprite(img, w, h, null, 0, flip);
        for (let j = D.ghosts; j >= 1; j--) {
            ctx.globalAlpha = fade * 0.35 / j;
            ctx.drawImage(sp, d.x - d.ux * back * j - w / 2, d.y - d.uy * back * j - h / 2, w, h);
        }
        ctx.globalAlpha = fade;
        ctx.drawImage(sp, d.x - w / 2, d.y - h / 2, w, h);
    }
    ctx.restore();
}
const ARHAT_W = 26;

// ---------- 傳說「萬影歸一」（輕功）：身法滿了一停步，所有殘影撲向同一隻 ----------
function converge(k, p) {
    if (!k.images.length) return;
    let t = null;
    monsterGrid.forEachTouching(p.pos, CONVERGE.seek, m => { if (m.isAlive && !m.stealthed && (!t || m.maxHealth > t.maxHealth)) t = m; });
    if (!t) return;
    const g = { t, tx: t.pos.x, ty: t.pos.y, left: k.images.length, dmg: imageDamage() * comboMult() * CONVERGE.mult };
    for (const im of k.images) { im.isAlive = false; k.converging.push({ x: im.pos.x, y: im.pos.y, face: im.face, g, trail: [] }); }
    k.images.length = 0;
    spawnFloatText(p.pos.x, p.pos.y - 40, '萬影歸一', IMAGE_TINT, 16, 0.9, 'converge');
    introduceOnce('converge', '萬影歸一', '身法走滿後一停下，所有殘影一齊撲向身邊最壯的那隻怪', IMAGE_TINT, 'converge');
    Sfx.play('nova');
}
function updateConverging(dt, k) {
    const C = CONVERGE;
    for (let i = k.converging.length - 1; i >= 0; i--) {
        const c = k.converging[i], g = c.g;
        if (!g.t.isAlive) { const n = nearestMonsters({ x: g.tx, y: g.ty }, C.retarget, 1)[0]; if (n) g.t = n; }
        if (g.t.isAlive) { g.tx = g.t.pos.x; g.ty = g.t.pos.y; }
        const dx = g.tx - c.x, dy = g.ty - c.y, d = Math.hypot(dx, dy), step = C.speed * dt;
        c.trail.unshift({ x: c.x, y: c.y });
        if (c.trail.length > C.trail) c.trail.pop();
        c.face = dx >= 0 ? 1 : -1;
        if (d > step + (g.t.isAlive ? g.t.radius : 0)) { c.x += dx / d * step; c.y += dy / d * step; continue; }
        k.converging.splice(i, 1);
        if (g.t.isAlive) {
            g.t.takeDamage(g.dmg);
            addCombo(1);
            gameState.visualEffects.push(new FistImpactEffect({ x: g.tx, y: g.ty }, Math.atan2(dy, dx), C.fist, 'image'));
        }
        if (--g.left === 0 && inView({ x: g.tx, y: g.ty })) { gameState.visualEffects.push(new ConvergeBurstEffect({ x: g.tx, y: g.ty })); addShake(3); }
    }
}
function drawConverging(ctx, p, k) {
    ctx.save();
    for (const c of k.converging) {
        c.trail.forEach((t, i) => drawFigure(ctx, p, { pos: t, face: c.face, flash: 0 }, IMAGE_TINT, 0.3 / (i + 1)));
        drawFigure(ctx, p, { pos: c, face: c.face, flash: 1 }, IMAGE_TINT, 0.85);
    }
    ctx.restore();
}
// 全部撲到：一圈竹青色往內收的速度線，接著一圈白光往外炸
class ConvergeBurstEffect extends TimedEffect {
    constructor(pos) { super(pos, CONVERGE.burst); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 18 + 40 * k;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 6], [IMAGE_TINT, 3.6], ['#FFFFFF', 1.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw * (1 - k * 0.5); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
        ctx.strokeStyle = '#F1F8E9'; ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, r0 = 60 - 44 * k, r1 = r0 + 14; ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
        ctx.stroke();
        ctx.restore();
    }
}

// ---------- 傳說「一葦渡江」（輕功）：身法滿了踩著蘆葦走，走過的路往兩旁掀起浪頭 ----------
function updateReed(dt, k, p) {
    if (k.flowT < FLOW.time || !k.moving) return;
    if ((k.crestT -= dt) > 0) return;
    k.crestT = REED.every;
    const nx = -k.moveDir.y, ny = k.moveDir.x, dmg = imageDamage() * comboMult() * REED.share;
    for (const s of [-1, 1]) k.crests.push({ x: p.pos.x, y: p.pos.y, ux: nx * s, uy: ny * s, t: 0, hit: new Set(), dmg });
    introduceOnce('reedCross', '一葦渡江', '身法走滿時踩著一葉蘆葦，走過的路掀起浪頭，把路邊的怪往外打開', IMAGE_TINT, 'reedCross');
}
function updateCrests(dt, k) {
    for (let i = k.crests.length - 1; i >= 0; i--) {
        const c = k.crests[i];
        c.t += dt;
        if (c.t >= REED.life) { k.crests.splice(i, 1); continue; }
        c.x += c.ux * REED.speed * dt; c.y += c.uy * REED.speed * dt;
        monsterGrid.forEachTouching(c, REED.r, m => {
            if (!m.isAlive || m.stealthed || c.hit.has(m) || distanceSq(m.pos, c) > (REED.r + m.radius) ** 2) return;
            c.hit.add(m);
            m.takeDamage(c.dmg);
            addCombo(1);
            if (!m.isAlive) { swapImage(m); return; }
            m.knockVel = { x: c.ux * REED.knock, y: c.uy * REED.knock };
        });
    }
}
// 浪頭：往外捲的白浪（淡綠的浪身、白浪花、幾點水花），越推越大越淡
const CREST = { w: 34, h: 18, res: 3 };
function drawCrest(ctx, c) {
    const k = c.t / REED.life, base = ctx.getTransform();
    ctx.globalAlpha = 1 - k * k;
    drawImageAt(ctx, base, getCrest(), c.x, c.y, Math.atan2(c.uy, c.ux), 0.8 + 0.5 * k, -CREST.w / 2, -CREST.h / 2, CREST.w, CREST.h);
    ctx.setTransform(base);
    ctx.globalAlpha = 1;
}
const getCrest = spriteOnce(CREST.w * CREST.res, CREST.h * CREST.res, g => {
    const W = CREST.w, H = CREST.h;
    g.scale(CREST.res, CREST.res); g.translate(W / 2, H / 2); g.lineJoin = 'round'; g.lineCap = 'round';
    g.fillStyle = '#C5E1A5'; g.strokeStyle = FLOW_EDGE; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-6, -8); g.quadraticCurveTo(9, -7, 10, 0); g.quadraticCurveTo(9, 7, -6, 8); g.quadraticCurveTo(2, 0, -6, -8); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.moveTo(-2, -7); g.quadraticCurveTo(11, -5, 12.5, 0); g.quadraticCurveTo(11, 5, -2, 7); g.quadraticCurveTo(7, 0, -2, -7); g.closePath(); g.fill(); g.stroke();
    for (const [x, y, r] of [[14.5, -4, 1.4], [15.5, 2.5, 1.2], [13, 6, 1], [-9, -3, 1], [-10, 3, 1.2]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.lineWidth = 0.8; g.stroke(); }
});
// 腳下的蘆葦：一葉順著走的方向的細長蘆葦（綠葉、一條葉脈、尾端一撮蘆花），旁邊兩圈漣漪
const REED_LEAF = { w: 46, h: 10, res: 3 };
function drawReed(ctx, k, x, feet) {
    const base = ctx.getTransform(), a = Math.atan2(k.moveDir.y, k.moveDir.x), rip = (worldTime * 2) % 1;
    ctx.globalAlpha = 0.6 * (1 - rip); ctx.strokeStyle = '#F1F8E9'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(x, feet, 18 + rip * 16, (18 + rip * 16) * GROUND_TILT, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    drawImageAt(ctx, base, getReedLeaf(), x, feet, a, 1, -REED_LEAF.w / 2, -REED_LEAF.h / 2, REED_LEAF.w, REED_LEAF.h);
    ctx.setTransform(base);
}
const getReedLeaf = spriteOnce(REED_LEAF.w * REED_LEAF.res, REED_LEAF.h * REED_LEAF.res, g => {
    const W = REED_LEAF.w, H = REED_LEAF.h;
    g.scale(REED_LEAF.res, REED_LEAF.res); g.translate(W / 2, H / 2); g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = '#D7CCC8'; g.lineWidth = 1.2;
    for (const dy of [-2.6, 0, 2.6]) { g.beginPath(); g.moveTo(-17, 0); g.quadraticCurveTo(-20, dy * 0.6, -22.5, dy); g.stroke(); }
    g.fillStyle = '#9CCC65'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-18, 0); g.quadraticCurveTo(0, -4.6, 22, -0.4); g.quadraticCurveTo(0, 4.2, -18, 0); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#558B2F'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(-16, 0); g.lineTo(19, -0.3); g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.6)'; g.beginPath(); g.moveTo(-8, -1.6); g.quadraticCurveTo(2, -3, 12, -1.6); g.stroke();
});

// ---------- 傳說「伏影」（輕功）：怪碰到殘影，殘影炸開 ----------
function ambushImages(k) {
    for (let i = k.images.length - 1; i >= 0; i--) {
        const im = k.images[i];
        let touched = false;
        monsterGrid.forEachTouching(im.pos, AMBUSH.touch, m => { if (!touched && m.isAlive && !m.stealthed && distanceSq(m.pos, im.pos) <= (m.radius + AMBUSH.touch) ** 2) touched = true; });
        if (!touched) continue;
        k.images.splice(i, 1);
        im.isAlive = false;
        const dmg = imageDamage() * comboMult() * AMBUSH.mult;
        monsterGrid.forEachTouching(im.pos, AMBUSH.r, m => {
            if (!m.isAlive || m.stealthed || distanceSq(m.pos, im.pos) > (AMBUSH.r + m.radius) ** 2) return;
            m.takeDamage(dmg);
            addCombo(1);
            if (!m.isAlive) swapImage(m);
        });
        if (inView(im.pos)) { gameState.visualEffects.push(new AmbushBurstEffect(im.pos, im.face)); addShake(1.5); }
        introduceOnce('ambushImage', '伏影', '怪撞上殘影時，殘影炸開震傷一圈', IMAGE_TINT, 'ambushImage');
    }
}
// 殘影先亮白一下，碎成一圈竹葉往外飛，外面一圈竹青色的震波
class AmbushBurstEffect extends TimedEffect {
    constructor(pos, face) { super({ x: pos.x, y: pos.y }, AMBUSH.time); this.face = face; this.a0 = Math.random() * Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, p = gameState.player, R = AMBUSH.r * (0.3 + 0.7 * Math.sqrt(k));
        ctx.save();
        if (p && p.image && k < 0.35) {
            ctx.globalAlpha = 1 - k / 0.35;
            ctx.drawImage(getSprite(p.image, p.imageWidth, p.imageHeight, '#FFFFFF', 0.8, this.face < 0), x - p.imageWidth / 2, y - p.imageHeight / 2, p.imageWidth, p.imageHeight);
        }
        ctx.globalAlpha = 1 - k;
        for (const [c, lw] of [[SHAPE_OUTLINE, 6], [IMAGE_TINT, 3.4], ['#FFFFFF', 1.2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = '#9CCC65'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        for (let i = 0; i < AMBUSH.shards; i++) {
            const a = this.a0 + i * Math.PI * 2 / AMBUSH.shards, d = 6 + R * 0.9, lx = x + Math.cos(a) * d, ly = y + Math.sin(a) * d - 6, r = a + k * 6;
            const cx = Math.cos(r) * 5, cy = Math.sin(r) * 5, px = -Math.sin(r) * 2, py = Math.cos(r) * 2;
            ctx.beginPath(); ctx.moveTo(lx - cx, ly - cy); ctx.quadraticCurveTo(lx + px, ly + py, lx + cx, ly + cy); ctx.quadraticCurveTo(lx - px, ly - py, lx - cx, ly - cy); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 傳說「一指禪」（氣功）：蓄氣時一指一指點向最近的怪 ----------
function oneFinger(dt, p, k) {
    if ((k.fingerT -= dt) > 0) return;
    const t = nearestMonsters(p.pos, FINGER.range, 1)[0];
    if (!t) { k.fingerT = 0; return; }
    k.fingerT = FINGER.every;
    t.takeDamage(qiDamage() * comboMult() * FINGER.share * (1 + k.charge));
    addCombo(1);
    if (inView(t.pos) || inView(p.pos)) gameState.visualEffects.push(new FingerBeamEffect(p, t.pos, k.charge));
    introduceOnce('oneFinger', '一指禪', '蓄氣時一指一指點向最近的怪，氣蓄得越多指力越重', QI_COLOR, 'oneFinger');
}
// 指風：武僧手前一隻伸出食指的手，一道青白的氣直直點過去（蓄越多越粗），點中的地方一圈氣環
const FINGER_HAND = { w: 26, h: 16, res: 3, out: 14, lift: 10 };
class FingerBeamEffect extends TimedEffect {
    constructor(p, to, charge) {
        super({ x: to.x, y: to.y }, FINGER.time);
        const a = Math.atan2(to.y - (p.pos.y - FINGER_HAND.lift), to.x - p.pos.x);
        this.a = a; this.from = { x: p.pos.x + Math.cos(a) * FINGER_HAND.out, y: p.pos.y - FINGER_HAND.lift + Math.sin(a) * FINGER_HAND.out };
        this.w = FINGER.w + FINGER.wPer * charge;
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, f = this.from, w = this.w, H = FINGER_HAND;
        const tip = { x: f.x + Math.cos(this.a) * (H.w - 6), y: f.y + Math.sin(this.a) * (H.w - 6) };
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, w + 3], [QI_MID, w + 1], [QI_LIGHT, Math.max(1, w * 0.45)]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(x, y); ctx.stroke(); }
        for (const [c, lw] of [[SHAPE_OUTLINE, 4], [QI_COLOR, 2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, 5 + 12 * k, 0, Math.PI * 2); ctx.stroke(); }
        const base = ctx.getTransform();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        drawImageAt(ctx, base, getFingerHand(), f.x, f.y, this.a, 1, -4, -H.h / 2, H.w, H.h);
        ctx.setTransform(base);
        ctx.restore();
    }
}
// 伸出食指的手（朝 +x）：膚色握拳、食指直直伸出去、拇指壓在中指上，指尖一點青光
const getFingerHand = spriteOnce(FINGER_HAND.w * FINGER_HAND.res, FINGER_HAND.h * FINGER_HAND.res, g => {
    g.scale(FINGER_HAND.res, FINGER_HAND.res); g.translate(4, FINGER_HAND.h / 2); g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.fillStyle = '#FFE0B2'; g.beginPath(); g.rect(-3, -3.4, 4, 6.8); g.fill(); g.stroke();
    g.fillStyle = '#FFCC80'; g.beginPath(); g.moveTo(1, -5); g.quadraticCurveTo(10, -6.4, 11, -2.4); g.lineTo(11, 4.4); g.quadraticCurveTo(6, 6.6, 1, 5); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(9, -5); g.lineTo(19.5, -4.6); g.quadraticCurveTo(21.5, -3.2, 19.5, -1.8); g.lineTo(9, -1.6); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#B07A4A'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(7, 0.4); g.lineTo(10.6, 0.4); g.moveTo(7, 2.8); g.lineTo(10.6, 2.8); g.stroke();
    g.fillStyle = '#FFB74D'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2; g.beginPath(); g.ellipse(6, -0.8, 3.4, 1.8, -0.3, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = QI_LIGHT; g.beginPath(); g.arc(20.4, -3.2, 1.6, 0, Math.PI * 2); g.fill();
});

// ---------- 傳說「佛光」（氣功）：蓄滿氣放波時，天上一道佛光照在怪最擠的地方 ----------
function buddhaLight(p, power) {
    const t = densestMonster(p.pos, LIGHT.seek, LIGHT.r);
    if (!t) return;
    monkState().lights.push({ x: t.pos.x, y: t.pos.y, t: 0, tick: 0, dmg: qiDamage() * comboMult() * LIGHT.share * power });
    if (inView(t.pos)) spawnFloatText(t.pos.x, t.pos.y - LIGHT.r * 0.6, '佛光', LIGHT_GOLD, 16, 0.9, 'buddhaLight');
    introduceOnce('buddhaLight', '佛光', '蓄滿氣放波時，天上照下一道佛光，罩住怪最多的地方一直打', LIGHT_GOLD, 'buddhaLight');
}
function updateLights(dt, k) {
    for (let i = k.lights.length - 1; i >= 0; i--) {
        const l = k.lights[i];
        l.t += dt;
        if (l.t >= LIGHT.time) { k.lights.splice(i, 1); continue; }
        if ((l.tick -= dt) > 0) continue;
        l.tick = LIGHT.tick;
        monsterGrid.forEachTouching(l, LIGHT.r, m => {
            if (!m.isAlive || m.stealthed || distanceSq(m.pos, l) > (LIGHT.r + m.radius) ** 2) return;
            m.takeDamage(l.dmg);
            addCombo(1);
            if (inView(m.pos) && Math.random() < 0.3) spawnParticles(m.pos.x, m.pos.y - 6, LIGHT_GOLD, 2, 50, 0.3, 2);
        });
    }
}
// 光柱從畫面上方照下來（中間白、兩側金、上淡下亮），地上一圈轉動的金色光輪，光裡幾點往上飄的金光
const LIGHT_GOLD = '#FFE082', LIGHT_CORE = '#FFF8E1';
function drawLight(ctx, l) {
    const L = LIGHT, a = Math.min(1, l.t / L.fadeIn, (L.time - l.t) / L.fadeOut), grow = Math.min(1, l.t / L.fadeIn);
    const w = L.r * 2 * (0.5 + 0.5 * grow);
    ctx.save();
    ctx.globalAlpha = a * 0.65;
    ctx.drawImage(getLightColumn(), l.x - w / 2, l.y - L.height, w, L.height);
    ctx.globalAlpha = a;
    ctx.translate(l.x, l.y); ctx.scale(1, GROUND_TILT); ctx.rotate(worldTime * L.spin);
    ctx.drawImage(getLightRing(), -L.r, -L.r, L.r * 2, L.r * 2);
    ctx.restore();
    ctx.save();
    for (let i = 0; i < L.motes; i++) {
        const h = ((worldTime * 45 + i * 41) % (L.height * 0.7)), mx = l.x + (i / (L.motes - 1) - 0.5) * L.r * 1.2 + Math.sin(worldTime * 3 + i) * 4;
        ctx.globalAlpha = a * (1 - h / (L.height * 0.7));
        ctx.drawImage(getGlowSprite(LIGHT_CORE), mx - 5, l.y - h - 5, 10, 10);
    }
    ctx.restore();
}
const LIGHT_COL = { w: 64, h: 256 };
const getLightColumn = spriteOnce(LIGHT_COL.w, LIGHT_COL.h, g => {
    const W = LIGHT_COL.w, H = LIGHT_COL.h, gx = g.createLinearGradient(0, 0, W, 0);
    gx.addColorStop(0, 'rgba(255, 224, 130, 0)'); gx.addColorStop(0.3, 'rgba(255, 224, 130, 0.7)'); gx.addColorStop(0.5, LIGHT_CORE); gx.addColorStop(0.7, 'rgba(255, 224, 130, 0.7)'); gx.addColorStop(1, 'rgba(255, 224, 130, 0)');
    g.fillStyle = gx; g.fillRect(0, 0, W, H);
    const gy = g.createLinearGradient(0, 0, 0, H);
    gy.addColorStop(0, 'rgba(0, 0, 0, 0)'); gy.addColorStop(0.35, 'rgba(0, 0, 0, 0.6)'); gy.addColorStop(1, 'rgba(0, 0, 0, 1)');
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = gy; g.fillRect(0, 0, W, H);
});
const LIGHT_RING = { size: 140, res: 2 };
const getLightRing = spriteOnce(LIGHT_RING.size * LIGHT_RING.res, LIGHT_RING.size * LIGHT_RING.res, g => {
    const S = LIGHT_RING.size, C = S / 2, R = LIGHT.r;
    g.scale(LIGHT_RING.res, LIGHT_RING.res); g.translate(C, C); g.lineCap = 'round';
    g.fillStyle = 'rgba(255, 236, 160, 0.25)'; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
    for (const [c, lw] of [[SHAPE_OUTLINE, 5], [LIGHT_GOLD, 3]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(0, 0, R - 2, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, R * 0.62, 0, Math.PI * 2); g.stroke(); }
    g.strokeStyle = LIGHT_CORE; g.lineWidth = 2.2;
    g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; g.moveTo(Math.cos(a) * R * 0.68, Math.sin(a) * R * 0.68); g.lineTo(Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92); } g.stroke();
    g.fillStyle = LIGHT_CORE; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; g.beginPath(); g.arc(Math.cos(a) * (R - 2), Math.sin(a) * (R - 2), 3.4, 0, Math.PI * 2); g.fill(); g.stroke(); }
});
