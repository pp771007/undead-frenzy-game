// 刺客 · 阿拉穆特之影（規劃見 docs/characters.md 第 4 節）
// 核心是「暗殺目標」：場上最有威脅的那隻怪被標成目標（邊緣有箭頭指著）。怪照常衝著刺客來，飛刀一次射好幾隻清身邊的雜兵，
// 同時優先射目標；殺掉目標時牠身邊的怪潰散逃跑，正在追刺客的怪追丟（轉去砍原地的殘影），下一把射向新目標的飛刀是伏擊 ×4。
// 成長全看卡片（同亡靈法師）：四個流派＝四種走位 —— 暗殺追著目標殺、劇毒帶著怪繞圈、影子替你去殺而你躲遠、煙霧進出煙團打帶跑。
// 主角的位置只有玩家能動：任何招式都不位移刺客本人（要衝的是影子、飛刀）。
// 典故：十一世紀以阿拉穆特堡為據點的尼查里派「哈薩辛」，潛伏的菲達伊專門刺殺掌權者，以少擊眾。

import { getIconImage } from './icons.js';
import { CLASSES } from './registry.js';
import { gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { monsterGrid } from './spatial.js';
import { camera, inView, spriteCache, view } from './view.js';
import { distanceSq, randomInRange } from './util.js';
import { CONFIG } from './config.js';
import { updateUI } from './hud.js';
import { afterDelay, ringReach } from './skills.js';
import { BossMonster } from './bosses.js';
import { ThiefMonster } from './foes.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped } from './projectiles.js';
import { SummonUnit } from './units.js';
import { onSummonDeath } from './corpse.js';
import { turnMonster } from './necro-skills.js';
import { addWorldFx } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, getProjectileFromPool, getVisualEffectFromPool } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, GROWTH_KINDS, SCHOOLS, bl, blessVal, pct, rareLv, schoolGrowthFlat, schoolGrowthMult, schoolLearned, schoolPoints, schoolShare } from './blessings.js';
import { META_SUMMON_HP, classMeta, stats } from './meta.js';
import { SlashEffect, TimedEffect } from './effects.js';
import { CANVAS_FONT_FAMILY, TEXT_OUTLINE, addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';

// 暗殺每張卡讓飛刀痛幾成（兵的成長是 blessings.js 的 SUMMON_STAT_STEP）：飛刀不跟著波數長、全靠這條，
// 用一樣的 12% 時整派拿滿打第 15 波首領 40 秒只扣得掉一成血（煙霧、劇毒、影都超過一隻），首領波一直拖到被打死
// 拿掉賞金（經驗跟別的職業一樣）之後 ×1.18 時局外不點專心暗殺平均撐到第 16 波（要 12～14）
const KNIFE_POWER_STEP = 0.16;
// 毒、煙中殺每張長幾成：比兵的 12% 陡，補回「目標 ×2」做成破綻卡之後打首領少掉的那一倍（1.16²⁰ ≈ 1.12²⁰ × 2）。
// 只有專心那派長得回來，亂選每派六七張只多一點點
const VENOM_SMOKE_STEP = 0.16;
// 毒起步多一點：毒要一層層疊、毒跡要繞圈才鋪得開，局外不點專心劇毒常倒在第 5 波首領（8 局平均 10.9 波）。
// 多三成時局外不點 14.5 波，亂選撿劇毒也跟著變強（亂選贏的局主流派一半是劇毒）
const POISON_BASE = 1.15;
// 沒有賞金，靈魂跟別的職業一樣照怪掉。以前雜兵只給 0.8、刺殺目標再噴一筆賞金：經驗約 1.4 倍＝一局多抽好幾張卡（balance.md 第三節不做加張數），
// 亂選打到後期平均 65 張卡（戰士 58、吸血鬼 48），四派都快拿滿、跟專心差不多，局外點滿亂選 6/24 過關
// （砍飛刀、砍每張加的血、目標 ×2 做成卡、禁經驗收割都壓不下來，總量拉回 1 倍時 1/24）。
// 總量 1 倍的賞金不管怎麼分（0.8＋0.2、一半一半）玩起來都沒意思，整條拿掉
const ROGUE = {
    baseHealth: 36,
    moveSpeed: 108,
    // 飛刀：一次射 count 隻（射程內的目標優先，其餘挑最近的）。不跟著波數長：成長全看暗殺流派的卡
    knife: { interval: 0.6, range: 190, damage: 0.95, count: 2 },
    // 脫身：殺掉目標時原地留殘影，正在追你的怪追丟 slip 秒（去砍殘影），外圍的怪照樣看得到你。
    // 不做成「怪看不到你」：那樣幾乎整場怪都不理刺客，不用走位，局外不點也通關（自動遊玩量到七成多的時間怪看不到主角）。
    // 真的隱身只有保命：煙霧派「煙遁」（血掉到 panicHp 以下，冷卻 panicCd 秒），和大招斬首之後。
    // 脫身、隱身中移速 +hideSpeed；伏擊＝下一把射向目標的飛刀 ×ambushMult（留著直到射出去）
    slip: 1.5, panicHp: 0.35, panicCd: 20, hideSpeed: 0.2, ambushMult: 4,
    // 隱身（煙遁、斬首）時每秒回最大血量的 hideRegen
    hideRegen: 0.03,
    // 處決：血量低於 execute 的怪（首領除外）被飛刀打中直接處決
    execute: 0.1,
    // 目標死時，身邊 fearRadius 內的怪逃跑 fearTime 秒；下一個目標隔 markDelay 秒才標
    fearRadius: 150, fearTime: 1.2, markDelay: 6,
    // 大招「斬首」：影子飛到目標身邊連斬 hits 下（每下是飛刀的 mult 倍），主角留在原地；沒有目標就斬最近的幾隻。斬完隱身 hide 秒
    behead: { cooldown: 18, hits: 5, mult: 3.5, fallback: 8, hide: 1.5 },
};

OPTIONAL_ART.rogue = 'rogue.webp';

// 影：影子流派帶的兵（常駐、陣亡了會補）。山中老人、煙中影另外叫出來的影子會自己消失、不佔人數
CONFIG.shadowClone = {
    type: 'Shadow', imageName: 'rogue', color: '#4527A0', radius: 11, imgScaleMultiplier: 3.3,
    baseHealth: 70, baseAttack: 5.75, attackRange: 24, attackSpeed: 1.5, moveSpeed: 150, upgradeBonus: 0,
    targetSearchRadius: 200, returnDistance: 50, avoidanceRadius: 13, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 20, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
};
// 暗殺標記、伏擊、處決用金色：紅色是警示色，敵人頭上掛紅圈會看成「這隻很危險」而不是「這是你的目標」
const ROGUE_MARK_COLOR = '#FFD740';
const STEALTH_COLOR = '#B39DDB', STEALTH_DARK = '#311B92', LOST_RADIUS = 280;
// 殘影：主角的身影留在原地慢慢淡掉；追丟的怪頭上一個上下浮動的問號
// 殘影是染成紫色的身影：照原色半透明的話壓在暗色地板上、半途就幾乎看不見。最後 fade 秒才淡掉
// 畫在怪上面：圍著砍它的怪會把畫在地上的殘影整個蓋住
const AFTERIMAGE_TINT = '#B39DDB', AFTERIMAGE_TINT_STRENGTH = 0.75, AFTERIMAGE_ALPHA = 0.75, AFTERIMAGE_FADE = 0.4;
const LOST_MARK_SIZE = 20, LOST_MARK_BOB = 3;

// ---------- 暗殺（追著目標殺） ----------
// 斷魂刀：目標倒下時屍體炸出一圈飛刀（base 把，每張多 per 把），每把是飛刀的 mult 倍、貫穿 pierce 隻
const DEATH_BURST = { base: 8, per: 4, mult: 2, pierce: 2, speed: 460, range: 200 };
// 連環處決（稀有）：處決一隻就朝 range 內血最少的怪甩出一把 mult 倍的刀，夠低就再處決
const CHAIN_EXEC = { range: 170, mult: 1.5 };
// 回旋飛刀（傳說）：飛到射程盡頭再飛回你手上，來回都貫穿
const BOOMERANG = { speed: 420, returnSpeed: 480 };
// 死亡宣告（傳說）：標記中的目標血量低於 hp 被飛刀打中就處決；首領是 boss
const DEATH_MARK = { hp: 0.5, boss: 0.15 };

// ---------- 劇毒（帶著怪繞圈） ----------
// 毒：每層每秒傷害、一層持續幾秒、最多幾層。不跟著波數長：成長全看劇毒流派的卡
// 毒傷比其他三派低一截、局外的毒層上限（metaUpgrades.poisonStacks）補回來：3.25 時專精劇毒不點局外撐到第 20 波（規範第 12～14 波）、
// 點滿卻常倒在最後一隻首領 —— 曲線是平的
const POISON = { dps: 2.6, time: 3, maxStacks: 5, tick: 0.5 };
// 毒跡：每走 gap 留一點、留 life 秒、半寬 width；站在上面的怪每 tick 秒疊一層
const TRAIL = { gap: 10, life: 3, width: 18 };
// 毒爆：毒疊到 at 層的怪炸開、扣掉 at 層，radius 內的怪挨 mult 倍「at 層每秒毒傷」、各疊 stacks 層；同一隻 cd 秒內不再爆。
// 門檻固定、不是「疊滿」：毒層上限跟著劇毒的卡長，疊滿的話雜兵死前根本疊不到，毒爆只剩打首領。
// delay：一隻一隻接著爆（看得出是連鎖，也不會一格裡遞迴爆整片）
const TOXIC_BURST = { at: 5, radius: 55, mult: 2, stacks: 2, cd: 3, delay: 0.12 };
// 傳染：毒死的怪把毒傳給身邊幾隻（每張 per 隻）
const SPREAD = { radius: 70, per: 2 };
// 腐蝕（稀有）：站在毒跡上的怪受到你的傷害乘這個
const CORRODE_TAKEN = 1.3;
// 畫地為牢（傳說）：毒跡繞回 close 以內、圈起來的面積夠大，圈裡的怪毒疊滿、定住 root 秒
const CAGE = { close: 26, minPoints: 14, minArea: 6000, root: 1.2, cd: 1.2 };
// 迷魂毒（傳說）：疊到 MAD_STACKS 層發瘋幾秒、同一隻多久才能再瘋（倒戈的機制在 src/necro-skills.js 的 turnMonster）
const MAD_TIME = 3, MAD_COOLDOWN = 2, MAD_STACKS = 4;

// ---------- 影（影子替你去殺，你躲遠） ----------
// 追獵：影子在 range 內看到目標就撲過去，遠於 near 時用 dash 倍速衝（要小於召喚物丟掉目標的距離，不然撲一下就放掉）
const SHADOW_HUNT = { range: 230, near: 60, dash: 2.6 };
// 影刃：你丟飛刀時，每個影子朝 range 內最近的怪丟一把，傷害是影子攻擊的 share
const SHADOW_KNIFE = { range: 170, share: 0.6 };
// 替身：每 every 秒（每張快 step 秒），range 內的影子替你擋下一次攻擊（那個影子散掉）
const SHADOW_GUARD = { every: 10, step: 2, range: 130 };
// 影爆：影子倒下時炸開，radius 內的怪挨影子攻擊的 mult 倍（每張多 multPer 倍）
const SHADOW_BURST = { radius: 50, mult: 3, multPer: 1.5, time: 0.45, ease: 2 };
// 影縛：影子打中的怪被纏住 base 秒（每張多 per 秒）；首領纏不住，改成那一下多挨 bossMult 倍
const SHADOW_BIND = { base: 0.5, per: 0.25, bossMult: 1.5 };
// 山中老人（傳說）：目標倒下時身邊 per 隻倒戈成影子，存在 life 秒
const OLD_MAN_LIFE = 15;
// 百鬼夜行（傳說）：每次隱身，每個影子化成一道鬼影朝目標飛去再飛回，路上 width 內的怪挨影子攻擊的 mult 倍
const NIGHT_PARADE = { mult: 4, width: 20, speed: 620, reach: 320 };

// ---------- 煙霧（進出煙團，打帶跑） ----------
// 煙霧彈：每 every 秒在腳下炸一團（開打 first 秒後第一團），存在 life 秒、半徑 radius；煙裡的怪緩速 slow、看不到你。
// 煙還在時走出去，之後 strikeKeep 秒內每輪的前 strikeKnives 把飛刀是「煙中殺」：每把多 strike 傷害（只有一輪的話打首領時太少，進出煙的節奏撐不起一派）。
// 用加的、只加固定幾把：乘飛刀的話煙霧的成長和暗殺的飛刀成長乘在一起，每把都加的話又跟暗殺多出來的刀乘在一起，
// 兩派都拿一點比專精一派強（木樁：亂拿 45 張打首領的每秒傷害，比四派各拿滿共 72 張加起來還高），亂選反而最強
// 煙只讓怪變慢、不讓怪看不到你：煙每 4 秒多炸一團、一團留 5 秒多，身邊幾乎一直有煙，
// 煙裡的怪看不到的話等於常態安全（見 heroHidden 那段）。保命交給閃光彈（暈）、煙遁（低血隱身）、金蟬脫殼（斗篷）
// 煙遁每層 × 煙霧張數的隱身秒數：專心二十張點滿 3 層 3 秒，亂選撿一兩層、煙霧七八張不到 1 秒
const SMOKE_VANISH_PER = 0.05;
const SMOKE = { every: 5, first: 1.5, life: 4, radius: 70, slow: 0.5, strike: 4.5, strikeKnives: 3, strikeKeep: 2 };
// 閃光彈：煙霧彈炸開時暈住煙裡的怪 base 秒（每張多 per 秒）；首領暈不住，改成挨 bossMult 把飛刀
const FLASH = { base: 0.6, per: 0.3, bossMult: 5 };
// 金蟬脫殼（稀有）：煙還在時走出去，原地留下一件空斗篷 life 秒，radius 內的怪改去打它
const DECOY = { life: 3, radius: 170 };
// 菲達伊（傳說）：隱身或在煙裡時，穿過的怪被割喉，每隻一刀（伏擊的傷害），同一隻 cd 秒一次
const FIDAI = { reach: 8, cd: 1.5 };

// 雙流派「毒煙」：煙裡的怪每 tick 秒疊一層毒
// 雙流派「煙中影」：每團煙站起一個影子，煙散了再多留 extra 秒
const SMOKE_SHADE_EXTRA = 2;

const ROGUE_ACHV = { targets: 100, waveTargets: 5, shadows: 6 };
// 目標優先：首領 > 精英 > 這幾種會幫別人的怪 > 血最多的
const TARGET_PRIORITY = { WitchDoctor: 1, GravePriest: 1, Tombstone: 1, Assassin: 1 };

// ---------- 四個流派：四種走位 ----------
Object.assign(SCHOOLS, {
    assassination: { name: '暗殺', icon: 'assassination', color: '#FFE57F', rareFx: [{ name: '連環處決', desc: `處決一隻，就朝附近血最少的怪甩出一把刀；夠低就再處決，一路連下去` }] },
    venomschool: { name: '劇毒', icon: 'venomschool', color: '#AED581', rareFx: [{ name: '腐蝕', desc: `站在毒跡上的怪被腐蝕：受到你的傷害 ×${CORRODE_TAKEN}` }] },
    shadowschool: { name: '影', img: 'rogue.webp', color: '#B39DDB', rareFx: [{ name: '千面', desc: '你脫身、隱身時，所有影子下一擊也是伏擊' }] },
    smoke: { name: '煙霧', icon: 'smoke', color: '#B0BEC5', rareFx: [{ name: '金蟬脫殼', desc: `煙還在時走出去，原地留下一件空斗篷，身邊的怪改去打它 ${DECOY.life} 秒` }] },
});
Object.assign(GROWTH_KINDS, {
    knifePower: { compound: true, step: KNIFE_POWER_STEP, text: () => `飛刀傷害 +${pct(KNIFE_POWER_STEP)}` },
    poisonPower: { compound: true, step: VENOM_SMOKE_STEP, base: POISON_BASE, text: () => `毒傷 +${pct(VENOM_SMOKE_STEP)}` },
    // 只在這張剛好湊滿一把時寫（不寫「多 0.5 把」這種看不懂的數字）
    knifeCount: { text: v => { const f = schoolGrowthFlat('knifeCount'); return Math.floor(f + v) > Math.floor(f) ? `飛刀 +${Math.floor(f + v) - Math.floor(f)} 把` : ''; } },
    trailTime: { text: v => `毒跡多留 ${pct(v)}` },
    poisonCap: { text: v => `毒層上限 +${v}` },
    smokePower: { compound: true, step: VENOM_SMOKE_STEP, text: () => `煙中殺傷害 +${pct(VENOM_SMOKE_STEP)}` },
    strikeDamage: { text: v => `煙中殺每把 +${v}` },
});
// 每派五張卡的上限合計 SCHOOL_SLOTS（blessings.js，開頁面時檢查）。
// 疊多會壞的給 3 張（透甲：削甲疊太多首領沒有護甲可言；破綻、麻痺、替身：打首領翻好幾倍、緩速、擋刀疊到失控），數量型的補足
Object.assign(BLESSINGS, {
    // ---- 暗殺：追著目標殺 ----
    fanKnife: { school: 'assassination', name: '扇刀', max: 5, per: 1, desc: b => `每次多丟 ${b.per} 把飛刀` },
    // 破綻：目標（首領一定是）受到刺客所有傷害（飛刀、毒、影子、割喉）的加成。原本是每個刺客天生 ×2，
    // 亂選撿什麼打首領都翻倍：局外點滿亂選 6/24 過關，砍飛刀、砍每張加的血、禁掉任一派都壓不下來，只有這個 ×2 降成 ×1.5 時減半（3/23）。
    // 首領的護甲只有破防那幾秒才扣得到血，火力低的話每輪破甲都拖很久，打完的時間跟火力的平方成反比：專心暗殺要靠這張打首領
    weakSpot: { school: 'assassination', name: '破綻', max: 3, per: 0.5, desc: b => bl('weakSpot') ? `目標再多挨 ${pct(b.per)}` : `看穿目標的破綻：目標挨你的傷害 +${pct(b.per)}（首領一定是目標）`,
        totalDesc: () => `目標挨你的傷害 +${pct(blessVal('weakSpot'))}` },
    ambushPower: { school: 'assassination', name: '暗刃', max: 4, per: 1.3, desc: b => `伏擊多打 ${b.per} 倍` },
    execHeal: { school: 'assassination', name: '續命', max: 3, per: 0.004, desc: b => bl('execHeal') ? `處決再多回 ${pct(b.per)} 血` : `每處決一隻怪，回 ${pct(b.per)} 血` },
    deathBurst: { school: 'assassination', name: '斷魂刀', max: 5, per: DEATH_BURST.per,
        desc: b => bl('deathBurst') ? `多炸出 ${b.per} 把` : `目標倒下時，屍體炸出一圈 ${DEATH_BURST.base} 把飛刀（每把 ${DEATH_BURST.mult} 倍、貫穿）`,
        totalDesc: () => `目標倒下時炸出 ${deathBurstCount()} 把飛刀` },
    // ---- 劇毒：帶著怪繞圈（招式卡是毒跡） ----
    venomKnife: { school: 'venomschool', name: '淬毒', max: 4, per: 1, desc: b => bl('venomKnife') ? `飛刀多疊 ${b.per} 層` : `飛刀命中疊 ${b.per} 層毒`,
        totalDesc: () => `飛刀命中疊 ${bl('venomKnife')} 層毒` },
    // 蝕甲：首領身上的毒每一跳另外直接蝕掉護甲（毒傷 × 這張的倍數），不吃每秒削護甲的上限（同屍爆）。
    // 沒有它時點滿專心劇毒 0/8 都倒在最後一隻首領；4 張 ×2.5 時專心 7/8，×5 時亂選拿十幾張劇毒也蝕得穿（3/12）
    venomArmor: { school: 'venomschool', name: '蝕甲', max: 4, per: 0.8, desc: b => bl('venomArmor') ? `蝕掉的護甲再多毒傷的 ${b.per} 倍` : `首領身上的毒每跳一次，蝕掉毒傷 ${b.per} 倍的護甲` },
    poisonSlow: { school: 'venomschool', name: '麻痺', max: 3, per: 0.15, desc: b => `中毒的怪緩速 ${pct(b.per)}` },
    poisonSpread: { school: 'venomschool', name: '傳染', max: 4, per: SPREAD.per, desc: b => `毒死的怪把毒傳給身邊 ${b.per} 隻` },
    toxicBurst: { school: 'venomschool', name: '毒爆', max: 5, per: 1, desc: b => bl('toxicBurst') ? `毒爆多 ${b.per} 倍傷害` : `毒疊到 ${TOXIC_BURST.at} 層的怪炸開、扣掉 ${TOXIC_BURST.at} 層：炸傷身邊、身邊的怪各疊 ${TOXIC_BURST.stacks} 層（會連鎖）`,
        totalDesc: () => `毒疊到 ${TOXIC_BURST.at} 層的怪炸開（${toxicBurstMult()} 倍）` },
    // ---- 影：影子替你去殺 ----
    // 每張 2：目標不再天生 ×2，影子打首領全靠這張。1.8 時（點滿 1 + 9 ≈ 原本 (1 + 4.5) × 2）局外點滿專心影 6 局 2 局最後一隻首領時間到、
    // 局外不點 8 局都倒在第 15 波首領；2.4 時局外不點平均撐到第 16.6 波（要 12～14）
    shadowHunt: { school: 'shadowschool', name: '追獵', max: 5, per: 2, desc: b => bl('shadowHunt') ? `影子打目標再 +${pct(b.per)}` : `影子撲向目標，打目標傷害 +${pct(b.per)}`,
        totalDesc: b => `影子撲向目標，打目標傷害 +${pct(b.per * bl('shadowHunt'))}` },
    shadowKnife: { school: 'shadowschool', name: '影刃', max: 3, per: 1, desc: b => bl('shadowKnife') ? `影子多丟 ${b.per} 把` : '你丟飛刀時，每個影子也朝身邊的怪丟一把',
        totalDesc: () => `你丟飛刀時，每個影子丟 ${bl('shadowKnife')} 把` },
    shadowGuard: { school: 'shadowschool', name: '替身', max: 3, per: SHADOW_GUARD.step, desc: b => bl('shadowGuard') ? `快 ${b.per} 秒` : `每 ${SHADOW_GUARD.every} 秒，身邊的影子替你擋下一次攻擊`,
        totalDesc: () => `每 ${guardEvery()} 秒，影子替你擋一次攻擊` },
    shadowBurst: { school: 'shadowschool', name: '影爆', max: 5, per: SHADOW_BURST.multPer, desc: b => bl('shadowBurst') ? `影爆多 ${b.per} 倍` : '影子倒下時炸開，炸傷身邊的怪',
        totalDesc: () => `影子倒下時炸開（${shadowBurstMult()} 倍）` },
    shadowBind: { school: 'shadowschool', name: '影縛', max: 4, per: SHADOW_BIND.per, desc: b => bl('shadowBind') ? `多纏 ${b.per} 秒` : `影子打中的怪被纏住 ${SHADOW_BIND.base} 秒（首領改成多挨傷害）`,
        totalDesc: () => `影子打中的怪被纏住 ${bindTime()} 秒` },
    // ---- 煙霧：打帶跑（招式卡是煙霧彈） ----
    smokeBlind: { school: 'smoke', name: '迷煙', max: 4, per: 0.15, desc: b => bl('smokeBlind') ? `煙裡的怪再多挨 ${pct(b.per)}` : `煙裡的怪看不清，挨你的傷害 +${pct(b.per)}（首領也算）` },
    flashBang: { school: 'smoke', name: '閃光彈', max: 5, per: FLASH.per, desc: b => bl('flashBang') ? `多暈 ${b.per} 秒` : `煙霧彈炸開時一道強光，暈住煙裡的怪 ${FLASH.base} 秒（首領改成挨傷害）`,
        totalDesc: () => `煙霧彈炸開時暈住煙裡的怪 ${roundTo1(flashTime())} 秒` },
    // 原本是天生的低血遁形：每個刺客都有，亂選撿什麼都一樣能躲過致命的那一下（拿掉後局外點滿亂選 5/12 → 2/12，煙霧專心 8/8 → 1/8）。
    // 換掉身法（固定機率閃避，亂選撿一兩張就很賺）；隱身多久看煙霧拿了幾張（schoolShare）
    smokeVanish: { school: 'smoke', name: '煙遁', max: 3, per: SMOKE_VANISH_PER, desc: b => bl('smokeVanish') ? `煙霧每張卡再讓煙遁多隱身 ${b.per} 秒` : `血掉到 ${pct(ROGUE.panicHp)} 以下時炸一團煙遁走隱身（每 ${ROGUE.panicCd} 秒一次）：煙霧每有一張卡，隱身 ${b.per} 秒`,
        totalDesc: () => `煙遁隱身 ${roundTo1(schoolShare('smokeVanish'))} 秒（煙霧 ${schoolPoints('smoke')} 張，每 ${ROGUE.panicCd} 秒一次）` },
    smokePierce: { school: 'smoke', name: '透甲', max: 3, per: 1.3, desc: b => bl('smokePierce') ? `透掉的護甲再多煙中殺傷害的 ${b.per} 倍` : `煙刃扎中首領時透進護甲縫，削掉煙中殺傷害 ${b.per} 倍的護甲` },
    smokeKnife: { school: 'smoke', name: '煙中刀', max: 5, per: 1, desc: b => `在煙裡丟的飛刀、煙中殺的飛刀彈到 ${b.per} 隻別的怪` },
    // ---- 傳說 ----
    boomerangKnife: { school: 'assassination', name: '回旋飛刀', legendary: true, max: 1, per: 1, desc: () => '飛刀飛到盡頭再飛回你手上，來回都貫穿' },
    deathMark: { school: 'assassination', name: '死亡宣告', legendary: true, max: 1, per: DEATH_MARK.hp, desc: b => `目標血量低於 ${pct(b.per)} 就處決（首領低於 ${pct(DEATH_MARK.boss)}）` },
    // 迷魂毒：疊層要時間，所以要挑一隻大的一直射；換來的是牠在怪堆裡替你打
    madVenom: { school: 'venomschool', name: '迷魂毒', legendary: true, max: 1, per: MAD_TIME, desc: b => `毒疊到 ${MAD_STACKS} 層的怪發瘋 ${b.per} 秒，改打身邊的怪（首領不會）` },
    // 畫地為牢：繞圈的走法推到底 —— 毒跡把怪群圈起來，圈裡整片毒滿、定住
    cage: { school: 'venomschool', name: '畫地為牢', legendary: true, max: 1, per: CAGE.root, desc: () => '毒跡繞成一圈時，圈裡的怪毒疊滿、定住' },
    oldMan: { school: 'shadowschool', name: '山中老人', legendary: true, max: 1, per: 3, desc: b => `目標倒下時，牠身邊 ${b.per} 隻怪倒戈成為你的影子` },
    nightParade: { school: 'shadowschool', name: '百鬼夜行', legendary: true, max: 1, per: NIGHT_PARADE.mult, desc: () => '每次脫身、隱身，每個影子化成鬼影朝目標飛去再飛回，貫穿路上的怪' },
    // 菲達伊：脫身、隱身變成「衝進怪堆的時間」—— 穿過去的怪全部被割喉（主角自己走，招式不位移主角）
    fidai: { school: 'smoke', name: '菲達伊', legendary: true, max: 1, per: 1, desc: () => '脫身、隱身或在煙裡時，你穿過的怪被割喉（伏擊的傷害）' },
    chainSmoke: { school: 'smoke', name: '連環煙', legendary: true, max: 1, per: 1, desc: () => '煙中殺打倒怪時，那裡再炸一團煙' },
    // ---- 雙流派傳說（兩派都學會才出） ----
    poisonAmbush: { school: DUO_SCHOOL, duo: ['assassination', 'venomschool'], name: '淬毒匕首', legendary: true, max: 1, per: 1, desc: () => '伏擊的那一刀把毒直接疊滿' },
    smokeShades: { school: DUO_SCHOOL, duo: ['shadowschool', 'smoke'], name: '煙中影', legendary: true, max: 1, per: 1, desc: () => '每團煙裡站起一個影子' },
    toxicSmoke: { school: DUO_SCHOOL, duo: ['venomschool', 'smoke'], name: '毒煙', legendary: true, max: 1, per: 1, desc: () => '煙霧彈變成毒煙，煙裡的怪一直疊毒' },
});
const roundTo1 = x => Math.round(x * 10) / 10;
function deathBurstCount() { return DEATH_BURST.base + DEATH_BURST.per * Math.max(0, bl('deathBurst') - 1); }
function toxicBurstMult() { return TOXIC_BURST.mult + Math.max(0, bl('toxicBurst') - 1); }
function guardEvery() { return SHADOW_GUARD.every - SHADOW_GUARD.step * Math.max(0, bl('shadowGuard') - 1); }
function shadowBurstMult() { return SHADOW_BURST.mult + SHADOW_BURST.multPer * Math.max(0, bl('shadowBurst') - 1); }
function bindTime() { return SHADOW_BIND.base + SHADOW_BIND.per * Math.max(0, bl('shadowBind') - 1); }
function flashTime() { return FLASH.base + FLASH.per * Math.max(0, bl('flashBang') - 1); }

Object.assign(UNIT_TYPES, {
    Shadow: {
        school: 'shadowschool', card: { cap: 2, capPer: 1, every: 6 },
        cfg: () => CONFIG.shadowClone, Cls: () => ShadowClone, name: '影', img: 'rogue.webp', face: [50, 8, 150],
    },
});

CLASSES.rogue = {
    name: '刺客', title: '阿拉穆特之影', portrait: 'rogue.webp', tagline: '潛進怪堆，刺殺標記的目標',
    unlock: 'elite500',
    // 成長全看卡片（同亡靈法師）：主角升級不加數值、飛刀與毒不跟著波數長，每張卡只強化卡上寫的東西
    cardGrowth: true,
    startCards: [],
    // 斬首（影子飛到目標身邊連斬）是暗殺的招式：暗殺第一張就學會
    cards: ['Shadow'], schools: ['assassination', 'venomschool', 'shadowschool', 'smoke', 'soul'], ultSchool: 'assassination',
    schoolLearn: {
        venomschool: { name: '毒跡', icon: 'venomTrail', text: `走過的地方留下一條毒，踩到的怪一層層中毒：帶著怪繞圈` },
        smoke: { name: '煙霧彈', icon: 'smoke', text: `每 ${SMOKE.every} 秒腳下炸一團煙，煙裡的怪變慢；煙還在時走出去，${SMOKE.strikeKeep} 秒內每輪 ${SMOKE.strikeKnives} 把飛刀各多 ${SMOKE.strike} 傷害` },
    },
    // 暗殺、煙霧站在前線，劇毒帶著怪繞圈、打首領時一直挨彈幕：每張加血（升級不加血）。影的成長是影子本身（多一個、攻擊血量 ×1.12）。
    // 劇毒沒有加血時，局外點滿也常倒在最後一隻首領（固定種子 4 局倒 3 局，其他三派 15/16 過）
    // 其他三派也要有「數量」的成長（多一把刀、毒跡長一截、煙中殺多一筆傷害），跟兵一樣「數量 × 傷害」越疊越陡：
    // 只有 ×1.12 的話專精 18 張（×7.7）跟四派各 4、5 張（各 ×1.5，四份加起來）差不多，亂選不吃虧
    schoolGrowth: {
        // 每兩張多一把：每張一把的話二十張是 22 把 × 飛刀二十張的傷害，局外不點專心暗殺 4 局通關 2 局
        assassination: { knifePower: true, knifeCount: 0.5, maxHp: 10 },
        // 毒層上限：打首領時毒一下就疊滿，只靠 ×1.12 的話專精劇毒打最後一隻首領跟亂選差不多慢
        venomschool: { poisonPower: true, trailTime: 0.25, poisonCap: 1, maxHp: 10 },
        // 煙不跟著變大：變大的話點滿後煙一團疊一團、走不出去，煙中殺反而打不出來
        // 每張加的血比別派多：煙霧站在怪堆裡進煙出煙，煙外的遠程怪（血瞳）一直射得到（局外點滿專心 6 局 3 局倒，挨的傷害一半以上是血瞳）
        smoke: { smokePower: true, strikeDamage: SMOKE.strike, maxHp: 14 },
    },
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        longHide: { icon: 'longHide', name: '脫身時間', max: 5, per: 0.4, costBase: 30, desc: m => `怪追丟你、隱身 +${m.per} 秒`, total: (m, lv) => `+${(m.per * lv).toFixed(1)} 秒` },
        ambushPower: { icon: 'ambushPower', name: '伏擊傷害', max: 5, per: 0.3, costBase: 30, desc: m => `伏擊多打 ${m.per} 倍`, total: (m, lv) => `+${(m.per * lv).toFixed(1)} 倍` },
        // 一派一項：影子血量（影）、脫身時間（煙霧）、伏擊傷害（暗殺）、毒層上限（劇毒）
        poisonStacks: { icon: 'poisonStacks', name: '毒層上限', max: 5, per: 2, costBase: 35, desc: m => `毒層上限 +${m.per}`, total: (m, lv) => `+${m.per * lv}` },
        // 解鎖傳說（unlock）：最破格的幾張要買了才會出現在卡池（同亡靈法師）
        unlockDeathMark: { icon: 'deathMark', name: '死亡宣告', unlock: 'deathMark', max: 1, per: 1, costBase: 200, desc: () => '傳說「死亡宣告」加入卡池' },
        unlockNightParade: { icon: 'nightParade', name: '百鬼夜行', unlock: 'nightParade', max: 1, per: 1, costBase: 150, desc: () => '傳說「百鬼夜行」加入卡池' },
        unlockChainSmoke: { icon: 'chainSmoke', name: '連環煙', unlock: 'chainSmoke', max: 1, per: 1, costBase: 150, desc: () => '傳說「連環煙」加入卡池' },
    },
    hero: { imageName: 'rogue', baseHealth: ROGUE.baseHealth, moveSpeed: ROGUE.moveSpeed },
    attack: (p, dt) => rogueKnives(p, dt),
    update: (dt) => rogueUpdate(dt),
    reset: () => { gameState.rogue = newRogueState(); },
    // 煙不算隱身：站在煙裡就隱身的話全場的怪都不理你，自動遊玩量到七八成時間怪都看不到主角，局外不點也過得了。
    // 隱身只有保命（煙遁、斬首之後）；刺殺得手是脫身（怪追丟去砍殘影），不是隱身
    heroHidden: () => rogueState().hideT > 0,
    heroSpeedMult: () => slipping() ? 1 + ROGUE.hideSpeed : 1,
    heroAlpha: () => rogueState().hideT > 0 ? 0.45 : 1,
    drawHeroUnder: (ctx, p) => drawRogueStealthGround(ctx, p),
    heroDamageTakenMult: () => {
        const p = gameState.player;
        if (shadowGuardBlock(p)) return 0;
        return 1;
    },
    // 被打不會打斷隱身（隱身是殺出來的獎勵，時間到才現身）。煙遁：血掉到三成半以下腳下炸一團煙、遁走隱身
    onHeroHurt: () => {
        const r = rogueState(), p = gameState.player;
        if (bl('smokeVanish') && p.isAlive && p.currentHealth < p.maxHealth * ROGUE.panicHp && r.panicT <= 0) {
            r.panicT = ROGUE.panicCd;
            addSmoke(p.pos);
            enterHide(schoolShare('smokeVanish'), '煙遁');
        }
    },
    onMonsterKill: (m) => { if (rogueState().targets.includes(m)) targetDown(m); },
    onWaveStart: () => { const r = rogueState(); r.markT = 0; r.waveTargets = 0; r.smokeBombT = SMOKE.first; },
    relicChannelMult: () => slipping() ? RELIC_STEALTH_CHANNEL : 1,
    drawHero: (ctx, p) => drawRogueHud(ctx, p),
    drawGround: (ctx) => drawRogueGround(ctx),
    drawWorld: (ctx) => drawRogueWorld(ctx),
    drawScreen: (ctx) => drawTargetPointers(ctx),
    achv: {
        win: '山中之王', speed: ['無聲', '暗流', '一瞬'],
        feats: [
            ['targets', '百人斬首', `累計刺殺 ${ROGUE_ACHV.targets} 個目標`, 60, () => (stats().rogueTargets || 0) >= ROGUE_ACHV.targets],
            ['executeElite', '處刑人', '處決一隻精英怪', 30, () => !!gameState.run.flags.rogueExecElite],
            ['oneShot', '一擊必殺', '一刀打倒滿血的目標', 50, () => !!gameState.run.flags.rogueOneShot],
            ['ghost', '來無影', `一波內刺殺 ${ROGUE_ACHV.waveTargets} 個目標`, 40, () => rogueState().waveTargets >= ROGUE_ACHV.waveTargets],
            ['shadows', '影武者', `同時有 ${ROGUE_ACHV.shadows} 個影子`, 50, () => gameState.summons.filter(s => s.isAlive && s instanceof ShadowClone).length >= ROGUE_ACHV.shadows],
        ],
    },
    ultimate: {
        name: '斬首', icon: 'behead', hint: '斬首：影子飛到目標身邊連斬',
        use: () => useBehead(),
    },
};
const RELIC_STEALTH_CHANNEL = 3;

// targets：目前標記的目標；markT：下一次標記還要等幾秒
// smokeIn：上一格站在哪一團煙裡（走出去時那團還在，才算「走出煙」）；trail：毒跡的點；flyKnives：直線飛的刀（斷魂刀、回旋飛刀）
function newRogueState() {
    return { targets: [], markT: 0, knifeT: 0, hideT: 0, hideMax: 1, slipT: 0, slipMax: 1, afterimages: [], lost: [], panicT: 0, ambush: false,
        smokes: [], smokeBombT: SMOKE.first, smokeIn: null, smokeStrikeT: 0, strikeFresh: false, chainSmoked: false, decoys: [],
        poisoned: [], poisonT: 0, trail: [], trailDist: 0, lastPos: null, cageCd: 0, trailTick: 0,
        flyKnives: [], guardT: 0, bound: [], waveTargets: 0, wisps: [], smokeBolts: [], wispT: 0 };
}
export function rogueState() { return gameState.rogue || (gameState.rogue = newRogueState()); }
function isBoss(m) { return m instanceof BossMonster; }
function smokeRadius() { return SMOKE.radius; }
function smokeAt(pos) {
    const R = smokeRadius();
    for (const s of rogueState().smokes) if (distanceSq(s, pos) <= R * R) return s;
    return null;
}
function knifeDamage() { return ROGUE.knife.damage * schoolGrowthMult('knifePower'); }
function knifeCount() { return ROGUE.knife.count + bl('fanKnife') + Math.floor(schoolGrowthFlat('knifeCount')); }
function ambushMult() { return ROGUE.ambushMult + blessVal('ambushPower') + classMeta('ambushPower'); }
function smokeStrikeDamage() { return (SMOKE.strike + schoolGrowthFlat('strikeDamage')) * schoolGrowthMult('smokePower'); }
function onTrail(m) { return m.onTrailUntil > worldTime; }
// 刺客這邊的傷害（飛刀、毒、影子、割喉）打在怪身上前乘的：目標（標記看穿了破綻）、腐蝕、迷煙
function hitMult(m) {
    return (rogueState().targets.includes(m) ? 1 + blessVal('weakSpot') : 1) * (rareLv('venomschool') >= 1 && onTrail(m) ? CORRODE_TAKEN : 1)
        * (bl('smokeBlind') && smokeAt(m.pos) ? 1 + blessVal('smokeBlind') : 1);
}

function hideTime(dur) { return dur + classMeta('longHide'); }
// 脫身或隱身中（移速、遺跡讀條、菲達伊都看這個）
function slipping() { const r = rogueState(); return r.hideT > 0 || r.slipT > 0; }
// 正在追你的怪追丟 t 秒：頭上冒問號；decoy 是牠們轉去打的東西（殘影），沒有的話（隱身）牠們本來就找不到你
function loseChasers(t, decoy) {
    const r = rogueState(), p = gameState.player;
    monsterGrid.forEachInRadius(p.pos, LOST_RADIUS, m => {
        // 正在逃（潰散）的不蓋掉
        if (!m.isAlive || m.target !== p || isBoss(m) || m.tauntT > 0) return;
        if (decoy) { m.tauntBy = decoy; m.tauntT = t; m.target = decoy; }
        const cur = r.lost.find(l => l.m === m);
        if (cur) cur.until = Math.max(cur.until, worldTime + t);
        else r.lost.push({ m, until: worldTime + t });
    });
}
// 刺殺得手：脫身。原地留一個殘影，正在追你的怪追丟、轉去砍它；外圍的怪照樣看得到你
function slipAway(dur) {
    const r = rogueState(), p = gameState.player, t = hideTime(dur);
    r.slipT = Math.max(r.slipT, t);
    r.slipMax = r.slipT;
    const img = { isAlive: true, pos: { x: p.pos.x, y: p.pos.y }, life: t, max: t, face: p.facingDirection, takeDamage() {}, radius: p.radius };
    r.afterimages.push(img);
    loseChasers(t, img);
    vanish('脫身');
}
// 隱身 dur 秒（局外「脫身時間」加秒）：怪看不到你。只有煙遁、斬首；已經在隱身就延長
function enterHide(dur, label = '隱身') {
    const r = rogueState(), t = hideTime(dur);
    const fresh = r.hideT <= 0;
    r.hideT = Math.max(r.hideT, t);
    r.hideMax = r.hideT;
    loseChasers(t, null);
    if (fresh) vanish(label);
    else r.ambush = true;
}
// 消失的那一下（脫身、隱身共用）：煙、字、伏擊備好、千面、百鬼夜行
function vanish(label) {
    const r = rogueState(), p = gameState.player;
    r.ambush = true;
    spawnParticles(p.pos.x, p.pos.y, '#7E57C2', 22, 110, 0.6, 4);
    spawnParticles(p.pos.x, p.pos.y, '#B0BEC5', 10, 60, 0.8, 5);
    spawnFloatText(p.pos.x, p.pos.y - 44, label, STEALTH_COLOR, 15, 1.1, 'smoke');
    Sfx.play('vanish');
    // 千面：影子下一擊也是伏擊
    if (rareLv('shadowschool') >= 1) for (const s of gameState.summons) if (s.isAlive && s instanceof ShadowClone) s.ambush = true;
    if (bl('nightParade')) nightParade();
}

// ---------- 每格：潛行、目標、毒、煙 ----------
function rogueUpdate(dt) {
    const r = rogueState(), p = gameState.player;
    if (!p) return;
    if (r.panicT > 0) r.panicT -= dt;
    if (r.guardT > 0) r.guardT -= dt;
    if (r.cageCd > 0) r.cageCd -= dt;
    // 隱身：時間到現身（現身時一小團煙）；隱身中回血、身邊冒紫煙
    if (r.hideT > 0) {
        r.hideT -= dt;
        p.heal(p.maxHealth * ROGUE.hideRegen * dt);
        if (Math.random() < dt * 14) spawnParticles(p.pos.x + (Math.random() - 0.5) * 20, p.pos.y + 8, '#5E35B1', 1, 18, 0.7, 3);
        if (r.hideT <= 0) { r.hideT = 0; spawnParticles(p.pos.x, p.pos.y, '#7E57C2', 10, 70, 0.4, 3); }
    }
    if (r.slipT > 0) r.slipT = Math.max(0, r.slipT - dt);
    for (let i = r.afterimages.length - 1; i >= 0; i--) {
        const a = r.afterimages[i];
        a.life -= dt;
        if (a.life <= 0) { a.isAlive = false; spawnParticles(a.pos.x, a.pos.y, STEALTH_COLOR, 8, 50, 0.5, 3); r.afterimages.splice(i, 1); }
    }
    // 追丟的怪：時間到、死了、或被別的東西引走（逃跑、斗篷）就不再冒問號
    r.lost = r.lost.filter(l => l.m.isAlive && l.until > worldTime && (!l.m.tauntBy || !(l.m.tauntT > 0) || r.afterimages.includes(l.m.tauntBy)));
    // 目標：死了或不見了就清掉，隔一下再標新的
    r.targets = r.targets.filter(t => t.isAlive);
    if (!gameState.betweenWaves && r.targets.length < 1) {
        r.markT -= dt;
        if (r.markT <= 0) markTarget();
    }
    r.poisonT -= dt;
    if (r.poisonT <= 0) { r.poisonT = POISON.tick; r.trailTick++; trailPoisonTick(); tickPoison(); }
    if (schoolLearned('venomschool')) updateTrail(p);
    else r.trail.length = 0;
    updateSmoke(dt, p);
    updateWisps(dt, p);
    updateFlyKnives(dt);
    if (bl('fidai') && (slipping() || smokeAt(p.pos))) fidaiSlash(p);
    for (let i = r.bound.length - 1; i >= 0; i--) if (!r.bound[i].m.isAlive || r.bound[i].until <= worldTime) r.bound.splice(i, 1);
}

function markTarget() {
    const r = rogueState();
    let best = null, bestScore = -1;
    for (const m of gameState.monsters) {
        if (!m.isAlive || m.stealthed || r.targets.includes(m)) continue;
        const score = (isBoss(m) ? 1e6 : 0) + (m.isElite ? 1e4 : 0) + (TARGET_PRIORITY[m.config.type] ? 5e3 : 0) + m.maxHealth;
        if (score > bestScore) { bestScore = score; best = m; }
    }
    if (!best) return;
    r.targets.push(best);
    best.markedFullHp = best.currentHealth >= best.maxHealth;
    r.markT = ROGUE.markDelay;
    spawnFloatText(best.pos.x, best.pos.y - 30, '目標', ROGUE_MARK_COLOR, 14, 1.2, 'assassination');
    Sfx.play('mark');
}
function targetDown(m) {
    const r = rogueState();
    spawnFloatText(m.pos.x, m.pos.y - 34, '刺殺', '#FFD54F', 16, 1.6, 'assassination');
    stats().rogueTargets = (stats().rogueTargets || 0) + 1;
    r.waveTargets++;
    if (m.markedFullHp && m.lastHitWasOneShot) gameState.run.flags.rogueOneShot = true;
    if (bl('deathBurst')) deathBurst(m.pos);
    // 身邊的怪潰散逃跑（山中老人：其中幾隻倒戈成影子）
    let turned = 0;
    monsterGrid.forEachInRadius(m.pos, ROGUE.fearRadius, o => {
        // 竊賊不倒戈：倒戈就憑空消失、大把經驗跟著沒了
        if (!o.isAlive || o === m || isBoss(o) || o instanceof ThiefMonster) return;
        if (bl('oldMan') && turned < BLESSINGS.oldMan.per) {
            turned++; o.isAlive = false;
            spawnShadow(o.pos.x, o.pos.y, OLD_MAN_LIFE);
            gameState.visualEffects.push(new DefectEffect(o.pos));
            return;
        }
        const dx = o.pos.x - m.pos.x, dy = o.pos.y - m.pos.y, d = Math.hypot(dx, dy) || 1;
        o.tauntBy = { isAlive: true, pos: { x: o.pos.x + dx / d * 400, y: o.pos.y + dy / d * 400 }, takeDamage() {} };
        o.tauntT = ROGUE.fearTime;
    });
    if (turned) spawnFloatText(m.pos.x, m.pos.y - 56, '倒戈', STEALTH_COLOR, 14, 1.2, 'oldMan');
    addShake(5);
    Sfx.play('boss');
    // 刺殺得手：脫身；伏擊留給下一個目標
    slipAway(ROGUE.slip);
}

// ---------- 飛刀：一次射好幾隻，射程內的目標一定分到一把；伏擊只用在射向目標的那一把 ----------
const ROGUE_KNIFE = { projectileSpeed: 520, projectileRadius: 3, projectileColor: '#CFD8DC', boltStyle: 'knife' };
// 飛刀：銀色刀身、皮繩纏的刀柄、尾端一個環，邊飛邊轉
SHAPE_SPRITES.knife = {
    len: 22, wid: 8, spin: 4, streak: 12,
    draw(g) {
        g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#4E342E';
        g.beginPath(); g.rect(-8, -1.6, 6, 3.2); g.fill(); g.stroke();
        g.strokeStyle = '#A1887F'; g.lineWidth = 0.9;
        for (const x of [-6.5, -4.8, -3.1]) { g.beginPath(); g.moveTo(x, -1.6); g.lineTo(x + 0.8, 1.6); g.stroke(); }
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
        g.beginPath(); g.arc(-9.6, 0, 1.8, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#90A4AE';
        g.beginPath(); g.rect(-2.4, -3.2, 1.6, 6.4); g.fill(); g.stroke();
        g.fillStyle = '#ECEFF1';
        g.beginPath(); g.moveTo(-0.8, -2.4); g.lineTo(8, -2.4); g.lineTo(11, 0); g.lineTo(8, 2.4); g.lineTo(-0.8, 2.4); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, -0.9); g.lineTo(8.5, -0.9); g.stroke();
    },
};
// 金刀：斷魂刀、連環處決甩出去的刀（刀身金色、刀柄黑），一眼分得出是「卡片給的刀」不是普通飛刀
SHAPE_SPRITES.goldKnife = {
    len: 24, wid: 9, spin: 0, streak: 16, streakColor: '#FFE57F', glow: '#FFD740',
    draw(g) {
        g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#263238';
        g.beginPath(); g.rect(-9, -1.8, 7, 3.6); g.fill(); g.stroke();
        g.fillStyle = '#FFB300';
        g.beginPath(); g.rect(-2.6, -3.6, 1.8, 7.2); g.fill(); g.stroke();
        g.fillStyle = '#FFE57F';
        g.beginPath(); g.moveTo(-0.8, -2.6); g.lineTo(9, -2.6); g.lineTo(12, 0); g.lineTo(9, 2.6); g.lineTo(-0.8, 2.6); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFDE7'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, -1); g.lineTo(9.5, -1); g.stroke();
    },
};
// 影刃：影子丟的刀是紫黑色、刀刃一道淡紫光
SHAPE_SPRITES.shadowKnife = {
    len: 20, wid: 7, spin: 5, streak: 12, streakColor: '#B39DDB',
    draw(g) {
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#212121';
        g.beginPath(); g.rect(-7, -1.5, 5, 3); g.fill(); g.stroke();
        g.fillStyle = '#4527A0';
        g.beginPath(); g.moveTo(-1.5, -2.2); g.lineTo(7, -2.2); g.lineTo(10, 0); g.lineTo(7, 2.2); g.lineTo(-1.5, 2.2); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#D1C4E9'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(-0.5, -0.8); g.lineTo(7.5, -0.8); g.stroke();
    },
};
const SHADOW_KNIFE_BOLT = { projectileSpeed: 480, projectileRadius: 3, projectileColor: '#B39DDB', boltStyle: 'shadowKnife' };
// 煙刃：煙中殺加了傷害的那幾把。刀身煙灰、刀柄纏灰布，刀背捲著一縷白煙
SHAPE_SPRITES.smokeKnife = {
    len: 24, wid: 10, spin: 4, streak: 18, streakColor: '#CFD8DC',
    draw(g) {
        g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#37474F';
        g.beginPath(); g.rect(-8, -1.6, 6, 3.2); g.fill(); g.stroke();
        g.strokeStyle = '#B0BEC5'; g.lineWidth = 0.9;
        for (const x of [-6.5, -4.8, -3.1]) { g.beginPath(); g.moveTo(x, -1.6); g.lineTo(x + 0.8, 1.6); g.stroke(); }
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
        g.beginPath(); g.arc(-9.6, 0, 1.8, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#607D8B';
        g.beginPath(); g.rect(-2.4, -3.2, 1.6, 6.4); g.fill(); g.stroke();
        g.fillStyle = '#78909C';
        g.beginPath(); g.moveTo(-0.8, -2.4); g.lineTo(8, -2.4); g.lineTo(11, 0); g.lineTo(8, 2.4); g.lineTo(-0.8, 2.4); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#ECEFF1'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, 0.9); g.lineTo(8.5, 0.9); g.stroke();
        // 從刀尖往後捲起的一縷煙：越往後越粗，尾巴捲一圈
        for (const [col, lw] of [['rgba(38, 50, 56, 0.75)', 2.8], ['rgba(236, 239, 241, 0.95)', 1.5]]) {
            g.strokeStyle = col; g.lineWidth = lw;
            g.beginPath(); g.moveTo(9.5, -1.2); g.bezierCurveTo(6, -4.5, 1, -2.5, -2.5, -4.6); g.bezierCurveTo(-5.5, -6.4, -7.5, -4, -5.6, -3); g.stroke();
        }
    },
};
const SMOKE_KNIFE_BOLT = { projectileSpeed: 520, projectileRadius: 3, projectileColor: '#CFD8DC', boltStyle: 'smokeKnife' };
const GOLD_KNIFE_BOLT = { projectileSpeed: 560, projectileRadius: 3, projectileColor: '#FFD740', boltStyle: 'goldKnife' };

const rogueTargets = [];
// 續命回血的光點：回血的綠（我方不用紅）
const EXEC_HEAL_COLOR = '#A5D6A7';
const KNIFE_SPREAD = 7, HIDE_REVEAL = 0.001;
function rogueKnives(p, dt) {
    const r = rogueState(), K = ROGUE.knife;
    if (r.smokeStrikeT > 0) r.smokeStrikeT -= dt;
    r.knifeT -= dt;
    if (r.knifeT > 0) return;
    const range = K.range, rSq = range * range;
    rogueTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, p.pos); if (d <= rSq) rogueTargets.push({ m, d: r.targets.includes(m) ? -1 : d }); } });
    if (!rogueTargets.length) return;
    rogueTargets.sort((a, b) => a.d - b.d);
    r.knifeT = K.interval;
    const strike = r.smokeStrikeT > 0, inSmoke = !!smokeAt(p.pos);
    // 這一輪的刀：煙中殺打倒怪時，連環煙在那裡再炸一團（每次走出煙只炸一團）
    const owner = { strike, healFromDamage() {}, onHit: (m) => {
        knifeHit(m);
        if (owner.strike && !r.chainSmoked && !m.isAlive && bl('chainSmoke')) { r.chainSmoked = true; addSmoke(m.pos, '連環煙'); }
    } };
    // 透甲：煙刃打中之前先削護甲（不吃每秒上限）。煙中殺是一陣一陣的爆發，打在護甲上會被每秒上限吃掉大半，
    // 煙霧派首領波打得比別派久一倍（自動遊玩量的：第 5、10、15 波都要 90 秒，暗殺 55 秒），破甲要靠這張
    const smokyOwner = { ...owner, preHit: (m) => { if (bl('smokePierce') && isBoss(m) && m.armor > 0) m.shredArmor(smokeStrikeDamage() * hitMult(m) * blessVal('smokePierce')); } };
    // 一輪丟 knifeCount 把：先一隻分一把，怪比刀少時剩下的刀再從頭分（只剩首領時整輪都射牠）
    // 煙中殺那幾輪至少丟 strikeKnives 把（沒拿扇刀的話飛刀只有 2 把，卡上寫的 3 把煙刃丟不滿）
    // 煙中殺的煙刃（每輪前 strikeKnives 把）全射目標：目標（首領一定是）在射程內就三把一起扎牠，不分給旁邊的雜兵
    const n = strike ? Math.max(knifeCount(), SMOKE.strikeKnives) : knifeCount(), len = rogueTargets.length;
    const smokyKnife = i => strike && i < SMOKE.strikeKnives, focus = rogueTargets[0].d < 0;
    for (let i = 0, j = 0; i < n; i++) {
        const k = smokyKnife(i) && focus ? 0 : j++ % len;
        const t = rogueTargets[k].m, isTarget = rogueTargets[k].d < 0, lap = smokyKnife(i) && focus ? i : Math.floor((j - 1) / len);
        let dmg = knifeDamage();
        // 伏擊：刺殺得手（或隱身）換來的那一刀，留給目標
        if (r.ambush && isTarget) {
            const mult = ambushMult();
            dmg *= mult;
            r.ambush = false;
            // 伏擊出手就現身：隱身是「消失 → 換位 → 從暗處出手」那一段，不是常態（下一格冒現身的煙）
            if (r.hideT > 0) r.hideT = Math.min(r.hideT, HIDE_REVEAL);
            if (bl('poisonAmbush')) t.ambushPoison = true;
            spawnFloatText(t.pos.x, t.pos.y - (t.imageHeight || 30) * 0.5 - 10, `伏擊 ×${+mult.toFixed(1)}`, ROGUE_MARK_COLOR, 16, 1.0, 'ambush');
            spawnParticles(t.pos.x, t.pos.y, ROGUE_MARK_COLOR, 6, 60, 0.3, 2);
            Sfx.play('ambush');
        }
        if (smokyKnife(i)) dmg += smokeStrikeDamage();
        const mult = hitMult(t);
        t.lastHitWasOneShot = t.currentHealth >= t.maxHealth && dmg * mult >= t.currentHealth;
        // 回旋飛刀打中誰才乘誰的 hitMult（updateFlyKnives），這裡先乘的話打首領會乘兩次
        if (bl('boomerangKnife')) { throwBoomerang(p.pos, t, dmg, owner); continue; }
        dmg *= mult;
        const pr = getProjectileFromPool();
        // 同一隻分到第二把以上：出手點往兩側錯開，看得出是好幾把
        const side = lap ? (lap % 2 ? 1 : -1) * Math.ceil(lap / 2) * KNIFE_SPREAD : 0, ang = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
        // 煙中殺的那幾把是煙刃：刀身煙灰、沿路拖一道煙（updateWisps），看得出哪幾把多了傷害
        const smoky = smokyKnife(i);
        // 煙中刀：煙裡丟的、和煙中殺的煙刃都會彈。只有煙裡的會彈的話，出煙才有的煙中殺永遠彈不到，煙霧派清雜兵一輪只打得到幾隻
        pr.init(p.pos.x - Math.sin(ang) * side, p.pos.y - 6 + Math.cos(ang) * side, t, smoky ? SMOKE_KNIFE_BOLT : ROGUE_KNIFE, dmg, smoky ? smokyOwner : owner, inSmoke || smoky ? bl('smokeKnife') : 0, false);
        gameState.projectiles.push(pr);
        if (smoky) r.smokeBolts.push(pr);
    }
    if (strike && r.strikeFresh) {
        r.strikeFresh = false;
        spawnFloatText(p.pos.x, p.pos.y - 46, `煙中殺 +${Math.round(smokeStrikeDamage())}`, '#ECEFF1', 15, 0.9, 'smoke');
        spawnParticles(p.pos.x, p.pos.y, '#CFD8DC', 12, 90, 0.5, 4);
    }
    if (bl('shadowKnife')) shadowVolley();
    Sfx.play('mageBolt');
}
// 一般的處決門檻（不含死亡宣告）：低於最大血量的這個比例，飛刀一碰就處決
function baseExecute() { return ROGUE.execute; }
function executeThreshold(m) {
    const boss = isBoss(m);
    let th = boss ? 0 : baseExecute();
    if (bl('deathMark') && rogueState().targets.includes(m)) th = Math.max(th, boss ? DEATH_MARK.boss : DEATH_MARK.hp);
    return th;
}
// 飛刀（含斷魂刀、回旋飛刀、連環處決的刀）打中之後：處決、上毒
function knifeHit(m) {
    if (m.isAlive && m.currentHealth < m.maxHealth * executeThreshold(m)) {
        const marked = rogueState().targets.includes(m), big = isBoss(m) || (marked && m.currentHealth >= m.maxHealth * baseExecute());
        if (m.isElite) gameState.run.flags.rogueExecElite = true;
        const x = m.pos.x, y = m.pos.y;
        m.takeDamage(m.currentHealth * 10 + 1);
        spawnFloatText(x, y - 20, '處決', '#FFE57F', 12, 0.8);
        // 續命：處決一隻就回一點血，一縷綠光從屍體飄回刺客身上
        if (bl('execHeal')) {
            const p = gameState.player;
            p.heal(p.maxHealth * blessVal('execHeal'));
            if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y - 6, EXEC_HEAL_COLOR, 3, 40, 0.35, 2);
        }
        // 死亡宣告處決的（一般處決門檻以上、或首領）：頭上蓋一個大骷髏印
        if (big && bl('deathMark')) { gameState.visualEffects.push(new DeathMarkEffect({ x, y }, m.imageWidth || 40)); addShake(6); Sfx.play('boss'); }
        if (rareLv('assassination') >= 1) chainExecute({ x, y }, m);
    }
    if (!m.isAlive) return;
    const stacks = bl('venomKnife');
    if (m.ambushPoison) {
        // 雙流派「淬毒匕首」：伏擊那一刀一次疊滿，綠毒整團炸開
        m.ambushPoison = false;
        addPoison(m, poisonCap());
        spawnParticles(m.pos.x, m.pos.y, POISON_GREEN, 18, 90, 0.5, 3);
        addWorldFx({ kind: 'ring', x: m.pos.x, y: m.pos.y, r0: 6, r1: 34, life: 0.35, color: POISON_GREEN, width: 5 });
    } else if (stacks > 0) {
        addPoison(m, stacks);
        spawnParticles(m.pos.x, m.pos.y - 4, POISON_GREEN, POISON_HIT_SPARKS, 50, 0.3, 2);
    }
}
// 連環處決（稀有）：朝附近血量比例最低的怪甩出一把金刀，金鏈子從屍體連過去
function chainExecute(from, dead) {
    let best = null, bestK = Infinity;
    monsterGrid.forEachInRadius(from, CHAIN_EXEC.range, o => {
        if (!o.isAlive || o === dead || o.stealthed) return;
        const k = o.currentHealth / o.maxHealth;
        if (k < bestK) { bestK = k; best = o; }
    });
    if (!best) return;
    const pr = getProjectileFromPool();
    pr.init(from.x, from.y, best, GOLD_KNIFE_BOLT, knifeDamage() * CHAIN_EXEC.mult * hitMult(best), chainOwner, 0, false);
    gameState.projectiles.push(pr);
    gameState.visualEffects.push(new ChainLinkEffect(from, best));
}
const chainOwner = { healFromDamage() {}, onHit: (m) => knifeHit(m) };

// ---------- 直線飛的刀：斷魂刀（往外炸）、回旋飛刀（飛出去再回來）。貫穿，同一把刀每隻只打一次（回程重算） ----------
function deathBurst(pos) {
    const n = deathBurstCount(), dmg = knifeDamage() * DEATH_BURST.mult, a0 = Math.random() * Math.PI;
    for (let i = 0; i < n; i++) {
        const a = a0 + i / n * Math.PI * 2;
        rogueState().flyKnives.push({ x: pos.x, y: pos.y, vx: Math.cos(a) * DEATH_BURST.speed, vy: Math.sin(a) * DEATH_BURST.speed,
            left: DEATH_BURST.range, dmg, pierce: DEATH_BURST.pierce, hit: new Set(), sprite: 'goldKnife', seed: i });
    }
    gameState.visualEffects.push(new DeathBurstEffect(pos));
    Sfx.play('nova');
}
function throwBoomerang(from, t, dmg, owner) {
    const dx = t.pos.x - from.x, dy = t.pos.y - from.y, d = Math.hypot(dx, dy) || 1;
    rogueState().flyKnives.push({ x: from.x, y: from.y - 6, vx: dx / d * BOOMERANG.speed, vy: dy / d * BOOMERANG.speed,
        left: ROGUE.knife.range * 1.1, dmg, pierce: Infinity, hit: new Set(), sprite: 'knife', seed: Math.random() * 6, boomerang: true, owner });
}
const FLY_HIT_R = 12;
function updateFlyKnives(dt) {
    const r = rogueState(), p = gameState.player;
    for (let i = r.flyKnives.length - 1; i >= 0; i--) {
        const k = r.flyKnives[i];
        if (k.back) {
            // 回程：追著刺客飛，碰到手就收回
            const dx = p.pos.x - k.x, dy = p.pos.y - 6 - k.y, d = Math.hypot(dx, dy) || 1;
            if (d < 14) { r.flyKnives.splice(i, 1); continue; }
            k.vx = dx / d * BOOMERANG.returnSpeed; k.vy = dy / d * BOOMERANG.returnSpeed;
        }
        const step = Math.hypot(k.vx, k.vy) * dt;
        k.x += k.vx * dt; k.y += k.vy * dt;
        if (!k.back) {
            k.left -= step;
            if (k.left <= 0) {
                if (k.boomerang) { k.back = true; k.hit.clear(); } else { r.flyKnives.splice(i, 1); continue; }
            }
        }
        let done = false;
        monsterGrid.forEachInRadius(k, FLY_HIT_R + 30, m => {
            if (done || !m.isAlive || m.stealthed || k.hit.has(m)) return;
            const rr = FLY_HIT_R + m.radius;
            if (distanceSq(m.pos, k) > rr * rr) return;
            k.hit.add(m);
            m.takeDamage(k.dmg * hitMult(m));
            spawnParticles(m.pos.x, m.pos.y, k.sprite === 'goldKnife' ? ROGUE_MARK_COLOR : '#CFD8DC', 3, 60, 0.25, 2);
            if (k.owner) k.owner.onHit(m); else knifeHit(m);
            if (--k.pierce <= 0) done = true;
        });
        if (done) r.flyKnives.splice(i, 1);
    }
}

// ---------- 毒 ----------
const POISON_GREEN = '#76FF03', POISON_BUBBLE = '#CCFF90', POISON_BUBBLE_EDGE = '#1B5E20';
const POISON_GLOW_BASE = 0.35, POISON_GLOW_PER_STACK = 0.07, POISON_GLOW_MAX = 0.75, POISON_GLOW_SIZE = 1.4;  // 大小 × 圖寬
const POISON_BUBBLES = 3, POISON_BUBBLE_RISE = 22, POISON_BUBBLE_SPEED = 0.9;
const POISON_HIT_SPARKS = 3, POISON_DEATH_PUFF = 10;
function poisonCap() { return POISON.maxStacks + schoolGrowthFlat('poisonCap') + classMeta('poisonStacks'); }
function poisonDps() { return POISON.dps * schoolGrowthMult('poisonPower'); }
function addPoison(m, stacks) {
    if (!m.isAlive) return;
    const r = rogueState();
    if (!m.poisonStacks) { m.poisonStacks = 0; r.poisoned.push(m); }
    m.poisonStacks = Math.min(poisonCap(), m.poisonStacks + stacks);
    m.poisonTime = POISON.time;
    if (bl('madVenom') && m.poisonStacks >= MAD_STACKS && !isBoss(m) && !(m.turnT > 0) && !(m.madCd > worldTime)) goMad(m);
    if (bl('toxicBurst') && m.poisonStacks >= TOXIC_BURST.at && !(m.burstCd > worldTime)) {
        m.burstCd = worldTime + TOXIC_BURST.cd;
        afterDelay(TOXIC_BURST.delay, () => toxicBurst(m));
    }
    introduceOnce('venom', '中毒', `一層層疊上去，最多 ${poisonCap()} 層`, '#AED581', 'venomschool');
}
function tickPoison() {
    const r = rogueState();
    if (!r.poisoned.length) return;
    const per = poisonDps() * POISON.tick;
    const live = [];
    for (const m of r.poisoned) {
        if (!m.isAlive) { if (m.poisonStacks > 0) poisonDeath(m); m.poisonStacks = 0; continue; }
        m.poisonTime -= POISON.tick;
        if (m.poisonTime <= 0) { m.poisonStacks = 0; continue; }
        if (bl('poisonSlow')) m.applySlow(blessVal('poisonSlow'), POISON.tick * 2);
        const dmg = per * m.poisonStacks * hitMult(m);
        if (isBoss(m) && m.armor > 0 && bl('venomArmor')) corrodeArmor(m, dmg);
        m.takeDamage(dmg);
        if (!m.isAlive) { poisonDeath(m); m.poisonStacks = 0; continue; }
        live.push(m);
    }
    r.poisoned = live;
}
// 毒死的怪：傳染（綠色毒液一道道甩到身邊的怪身上）
function corrodeArmor(m, dmg) {
    m.shredArmor(dmg * blessVal('venomArmor'));
    // 綠色的毒從護甲上冒出來、往下滴：看得出是毒在蝕護甲，不是被打的
    spawnParticles(m.pos.x + randomInRange(-m.radius, m.radius) * 0.6, m.pos.y - m.radius * 0.4, POISON_GREEN, 3, 50, 0.5, 3);
    introduceOnce('venomArmor', '毒蝕護甲', '首領身上的毒會直接蝕穿牠的護甲', '#AED581', 'venomschool');
}
function poisonDeath(m) {
    const stacks = m.poisonStacks;
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, POISON_GREEN, POISON_DEATH_PUFF, 70, 0.5, 3);
    if (!bl('poisonSpread')) return;
    let left = blessVal('poisonSpread');
    monsterGrid.forEachInRadius(m.pos, SPREAD.radius, o => {
        if (left <= 0 || !o.isAlive || o === m) return;
        left--;
        addPoison(o, stacks);
        if (inView(o.pos)) gameState.visualEffects.push(new VenomArcEffect(m.pos, o.pos));
    });
}
// 毒爆：疊到門檻的那隻鼓起來炸開
function toxicBurst(m) {
    if (!m.isAlive) return;
    const R = TOXIC_BURST.radius, dmg = poisonDps() * TOXIC_BURST.at * toxicBurstMult();
    // 炸完那隻扣掉門檻那幾層：再疊上去會再炸（單挑首領時毒爆才不是只炸一次）
    m.poisonStacks = Math.max(0, m.poisonStacks - TOXIC_BURST.at);
    monsterGrid.forEachInRadius(m.pos, R, o => {
        if (!o.isAlive || distanceSq(o.pos, m.pos) > R * R) return;
        o.takeDamage(dmg * hitMult(o));
        if (o !== m) addPoison(o, TOXIC_BURST.stacks);
    });
    if (inView(m.pos)) gameState.visualEffects.push(new ToxicBurstEffect(m.pos, R));
}

// 毒跡：每走 gap 留一點；站在上面的怪每 tick 疊一層（同一 tick 一隻只疊一次）
function trailLife() { return TRAIL.life * schoolGrowthMult('trailTime'); }
function updateTrail(p) {
    const r = rogueState(), life = trailLife();
    while (r.trail.length && worldTime - r.trail[0].t > life) r.trail.shift();
    if (!r.lastPos) r.lastPos = { x: p.pos.x, y: p.pos.y };
    r.trailDist += Math.hypot(p.pos.x - r.lastPos.x, p.pos.y - r.lastPos.y);
    r.lastPos.x = p.pos.x; r.lastPos.y = p.pos.y;
    if (r.trailDist >= TRAIL.gap) {
        r.trailDist = 0;
        r.trail.push({ x: p.pos.x, y: p.pos.y + 10, t: worldTime });
        if (bl('cage') && r.cageCd <= 0) tryCage();
    }
}
// 毒跡疊毒跟毒傷同一個節拍（tickPoison 前呼叫，trailTick 是這一拍的編號），一隻怪一拍只疊一層
function trailPoisonTick() {
    const r = rogueState();
    if (!r.trail.length) return;
    const tick = r.trailTick, W = TRAIL.width;
    for (let i = 0; i < r.trail.length; i += 2) {
        const pt = r.trail[i];
        monsterGrid.forEachInRadius(pt, W + 20, m => {
            if (!m.isAlive || m.trailTickId === tick) return;
            const rr = W + m.radius;
            if (distanceSq(m.pos, pt) > rr * rr) return;
            m.trailTickId = tick;
            m.onTrailUntil = worldTime + POISON.tick * 1.6;
            addPoison(m, 1);
        });
    }
}
// 畫地為牢：剛放下的點碰到夠舊的一點、中間圈起來的面積夠大 → 圈裡的怪毒滿、定住，用掉這一圈
function tryCage() {
    const r = rogueState(), T = r.trail, last = T[T.length - 1], C = CAGE;
    for (let i = 0; i < T.length - C.minPoints; i++) {
        if (distanceSq(T[i], last) > C.close * C.close) continue;
        const poly = T.slice(i).map(q => ({ x: q.x, y: q.y }));
        let area = 0;
        for (let j = 0; j < poly.length; j++) { const a = poly[j], b = poly[(j + 1) % poly.length]; area += a.x * b.y - b.x * a.y; }
        if (Math.abs(area) / 2 < C.minArea) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const q of poly) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, R = Math.hypot(maxX - minX, maxY - minY) / 2;
        let caught = 0;
        monsterGrid.forEachInRadius({ x: cx, y: cy }, R, m => {
            if (!m.isAlive || !insidePoly(m.pos, poly)) return;
            caught++;
            addPoison(m, poisonCap());
            if (!isBoss(m)) m.applySlow(1, C.root);
        });
        gameState.visualEffects.push(new CageEffect(poly));
        if (caught) spawnFloatText(cx, cy - 20, '畫地為牢', POISON_BUBBLE, 16, 1.2, 'cage');
        Sfx.play('nova');
        addShake(4);
        r.trail.splice(0, T.length - 1);
        r.cageCd = C.cd;
        return;
    }
}
function insidePoly(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

// ---------- 傳說「迷魂毒」：毒疊滿的怪發瘋，改打身邊的怪（倒戈的機制在 src/necro-skills.js 的 turnMonster） ----------
function goMad(m) {
    m.madCd = worldTime + MAD_TIME + MAD_COOLDOWN;
    turnMonster(m, MAD_TIME, 'mad');
    if (inView(m.pos)) {
        spawnFloatText(m.pos.x, m.pos.y - (m.imageHeight || 30) * 0.5 - 8, '發瘋', MAD_GREEN, 13, 0.9, 'madVenom');
        spawnParticles(m.pos.x, m.pos.y - 10, MAD_GREEN, 8, 60, 0.4, 3);
    }
}
// 頭上一圈轉動的毒綠漩渦，兩顆小星星繞著轉：一眼看得出「這隻瘋了、現在是幫你打的」
const MAD_GREEN = '#B2FF59', MAD_SPIN = 7;
function drawMadness(ctx, m) {
    const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.5 - 12, a0 = worldTime * MAD_SPIN;
    ctx.save();
    ctx.lineCap = 'round';
    for (const [col, lw] of [[SHAPE_OUTLINE, 4.5], [MAD_GREEN, 2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
            const t = i / 24, a = a0 + t * Math.PI * 3, rr = 1.5 + t * 8;
            const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.6;
            i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
    }
    ctx.fillStyle = '#FFF59D'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
    for (let i = 0; i < 2; i++) {
        const a = -a0 * 0.8 + i * Math.PI, sx = x + Math.cos(a) * 13, sy = y + Math.sin(a) * 5;
        ctx.beginPath();
        for (let j = 0; j < 8; j++) { const b = j * Math.PI / 4, rr = j % 2 ? 1.3 : 3.2; ctx.lineTo(sx + Math.cos(b) * rr, sy + Math.sin(b) * rr); }
        ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}

// ---------- 煙霧 ----------
// 一團煙（label：頭上冒的字）；閃光彈暈住煙裡的怪；雙流派「煙中影」：煙裡站起一個影子
function addSmoke(pos, label) {
    const r = rogueState(), life = SMOKE.life, R = smokeRadius();
    const s = { x: pos.x, y: pos.y, life, max: life, seed: Math.random() * 10, toxic: bl('toxicSmoke') > 0 };
    r.smokes.push(s);
    gameState.visualEffects.push(new SmokePopEffect(pos, R, s.toxic));
    if (label) spawnFloatText(pos.x, pos.y - R * 0.6, label, '#ECEFF1', 13, 0.9, 'smoke');
    if (bl('flashBang')) {
        const t = flashTime();
        monsterGrid.forEachInRadius(pos, R, m => {
            if (!m.isAlive || distanceSq(m.pos, pos) > R * R) return;
            if (isBoss(m)) m.takeDamage(knifeDamage() * FLASH.bossMult);
            else {
                m.stun(t);
            }
        });
        gameState.visualEffects.push(new FlashBangEffect(pos, R));
    }
    if (bl('smokeShades')) {
        const a = Math.random() * Math.PI * 2;
        spawnShadow(pos.x + Math.cos(a) * 20, pos.y + Math.sin(a) * 20, life + SMOKE_SHADE_EXTRA);
    }
    Sfx.play('vanish');
}
function updateSmoke(dt, p) {
    const r = rogueState(), R = smokeRadius();
    if (schoolLearned('smoke') && !gameState.betweenWaves) {
        r.smokeBombT -= dt;
        if (r.smokeBombT <= 0) { r.smokeBombT = SMOKE.every; addSmoke(p.pos, null); }
    }
    for (let i = r.smokes.length - 1; i >= 0; i--) {
        const s = r.smokes[i];
        s.life -= dt;
        if (s.life <= 0) { r.smokes.splice(i, 1); continue; }
        monsterGrid.forEachInRadius(s, R, m => {
            if (!m.isAlive || distanceSq(m.pos, s) > R * R) return;
            m.applySlow(SMOKE.slow, 0.3);
            if (s.toxic && m.smokeTox !== r.trailTick) { m.smokeTox = r.trailTick; addPoison(m, 1); }
        });
    }
    // 走出煙：那團還在（不是散掉），就給一輪煙中殺；金蟬脫殼在原地留斗篷
    const cur = smokeAt(p.pos);
    if (!cur && r.smokeIn && r.smokeIn.life > 0 && r.smokes.includes(r.smokeIn)) {
        if (schoolLearned('smoke')) {
            r.smokeStrikeT = SMOKE.strikeKeep; r.strikeFresh = true; r.chainSmoked = false;
            // 衝出煙的那一下：身上帶出一圈煙往外甩
            const pal = r.smokeIn.toxic ? 'toxic' : 'grey';
            for (let i = 0; i < STRIKE_BURST_WISPS; i++) {
                const a = i / STRIKE_BURST_WISPS * Math.PI * 2;
                addWisp(p.pos.x, p.pos.y, Math.cos(a) * 70, Math.sin(a) * 40 - 10, 16, 0.6, pal);
            }
        }
        if (rareLv('smoke') >= 1) dropDecoy(p.pos);
    }
    r.smokeIn = cur;
    for (let i = r.decoys.length - 1; i >= 0; i--) {
        const d = r.decoys[i];
        d.life -= dt;
        if (d.life <= 0) { d.isAlive = false; spawnParticles(d.pos.x, d.pos.y, '#B0BEC5', 10, 60, 0.5, 4); r.decoys.splice(i, 1); }
    }
}
function dropDecoy(pos) {
    const d = { isAlive: true, pos: { x: pos.x, y: pos.y }, life: DECOY.life, takeDamage() {}, radius: 12 };
    rogueState().decoys.push(d);
    monsterGrid.forEachInRadius(pos, DECOY.radius, m => {
        if (!m.isAlive || isBoss(m)) return;
        m.tauntBy = d; m.tauntT = DECOY.life;
    });
    spawnFloatText(pos.x, pos.y - 40, '金蟬脫殼', ROGUE_MARK_COLOR, 14, 1.0, 'smoke');
    spawnParticles(pos.x, pos.y, '#FFD54F', 8, 50, 0.4, 3);
}
// 菲達伊：隱身／煙裡穿過去的怪，每隻一刀
function fidaiSlash(p) {
    const reach = (p.radius || 12) + FIDAI.reach, dmg = knifeDamage() * ambushMult();
    monsterGrid.forEachInRadius(p.pos, reach + 30, m => {
        if (!m.isAlive || m.stealthed || m.fidaiT > worldTime) return;
        const rr = reach + m.radius;
        if (distanceSq(m.pos, p.pos) > rr * rr) return;
        m.fidaiT = worldTime + FIDAI.cd;
        m.takeDamage(dmg * hitMult(m));
        knifeHit(m);
        const a = Math.atan2(m.pos.y - p.pos.y, m.pos.x - p.pos.x);
        addWorldFx({ kind: 'slash', x: m.pos.x, y: m.pos.y, a: a + Math.PI / 2, arc: Math.PI * 0.8, r: Math.max(16, (m.imageWidth || 30) * 0.45), width: 6, life: 0.28, color: ROGUE_MARK_COLOR });
        spawnParticles(m.pos.x, m.pos.y, ROGUE_MARK_COLOR, 5, 70, 0.3, 2);
    });
}

// ---------- 影子 ----------
// life：會自己消失的影子（山中老人、煙中影）幾秒後消失，不佔人數；沒給就是影子流派的常駐兵
function spawnShadow(x, y, life = 0) {
    const s = new ShadowClone(x, y, 0, gameState.player, life);
    gameState.summons.push(s);
    if (!life) gameState.units.Shadow.count++;
    spawnParticles(x, y, '#7E57C2', 8, 60, 0.4, 2);
    return s;
}
UNIT_TYPES.Shadow.summon = () => { const p = gameState.player, pos = p.getSummonPosition(); spawnShadow(pos.x, pos.y); };
class ShadowClone extends SummonUnit {
    constructor(x, y, level, p, life) {
        super(x, y, CONFIG.shadowClone, level, p);
        this.life = life;
        this.temp = life > 0;
        this.trail = [];
    }
    computeStats() {
        super.computeStats();
        this.baseMove = this.moveSpeed;
        this.tint = '#311B92'; this.tintStrength = 0.6;
    }
    update(dt, monsters, summons, player) {
        if (!this.isAlive) return;
        if (this.temp) { this.life -= dt; if (this.life <= 0) { this.die(); return; } }
        // 追獵：撲向範圍裡的目標，遠的時候用衝的（身後拖一道紫影）
        this.dashing = false;
        this.moveSpeed = this.baseMove;
        if (bl('shadowHunt')) {
            const t = rogueState().targets.find(m => m.isAlive && distanceSq(m.pos, this.pos) <= SHADOW_HUNT.range * SHADOW_HUNT.range);
            if (t) {
                this.target = t;
                if (distanceSq(t.pos, this.pos) > SHADOW_HUNT.near * SHADOW_HUNT.near) { this.moveSpeed = this.baseMove * SHADOW_HUNT.dash; this.dashing = true; }
            }
        }
        if (this.dashing) { this.trail.push({ x: this.pos.x, y: this.pos.y }); if (this.trail.length > 6) this.trail.shift(); }
        else if (this.trail.length) this.trail.shift();
        super.update(dt, monsters, summons, player);
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        let dmg = this.attack * hitMult(t);
        if (rogueState().targets.includes(t)) dmg *= 1 + blessVal('shadowHunt');
        // 千面：隱身時拿到的伏擊，這一擊打出去
        if (this.ambush) {
            this.ambush = false;
            const mult = ambushMult();
            dmg *= mult;
            spawnFloatText(t.pos.x, t.pos.y - (t.imageHeight || 30) * 0.5 - 6, `伏擊 ×${+mult.toFixed(1)}`, STEALTH_COLOR, 13, 0.8, 'ambush');
        }
        if (bl('shadowBind')) {
            if (isBoss(t)) dmg *= SHADOW_BIND.bossMult;
            else bindMonster(t, bindTime());
        }
        t.takeDamage(dmg);
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(this.pos, t.pos); gameState.visualEffects.push(fx); }
        this.attackCooldown = 1 / this.attackSpeed;
    }
    die() {
        if (!this.isAlive) return;
        this.isAlive = false;
        if (!this.temp) gameState.units.Shadow.count--;
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#4527A0', 10, 60, 0.4);
        if (bl('shadowBurst')) shadowBurst(this);
        updateUI();
    }
}
function bindMonster(m, t) {
    m.applySlow(1, t);
    const r = rogueState(), cur = r.bound.find(b => b.m === m);
    if (cur) cur.until = Math.max(cur.until, worldTime + t);
    else r.bound.push({ m, until: worldTime + t, seed: Math.random() * 6 });
}
// 影刃：每個影子朝身邊最近的怪丟刀
function shadowVolley() {
    const n = bl('shadowKnife');
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof ShadowClone)) continue;
        let best = null, bd = SHADOW_KNIFE.range * SHADOW_KNIFE.range;
        monsterGrid.forEachInRadius(s.pos, SHADOW_KNIFE.range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, s.pos); if (d < bd) { bd = d; best = m; } } });
        if (!best) continue;
        for (let i = 0; i < n; i++) {
            const pr = getProjectileFromPool();
            pr.init(s.pos.x, s.pos.y - 4, best, SHADOW_KNIFE_BOLT, s.attack * SHADOW_KNIFE.share * hitMult(best), null, i, false);
            gameState.projectiles.push(pr);
        }
    }
}
// 替身：冷卻好了、身邊有影子 → 那個影子撲到你面前散掉，這一下不扣血
function shadowGuardBlock(p) {
    const r = rogueState();
    if (!bl('shadowGuard') || r.guardT > 0) return false;
    let best = null, bd = SHADOW_GUARD.range * SHADOW_GUARD.range;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof ShadowClone)) continue;
        const d = distanceSq(s.pos, p.pos);
        if (d < bd) { bd = d; best = s; }
    }
    if (!best) return false;
    r.guardT = guardEvery();
    gameState.visualEffects.push(new ShadowGuardEffect(best.pos, p.pos));
    best.die();
    spawnFloatText(p.pos.x, p.pos.y - 36, '替身', STEALTH_COLOR, 14, 0.9, 'shadowGuard');
    Sfx.play('vanish');
    return true;
}
// 影爆：影子縮成一點再炸開
function shadowBurst(s) {
    const R = SHADOW_BURST.radius, rSq = R * R, dmg = s.attack * shadowBurstMult();
    monsterGrid.forEachInRadius(s.pos, R, m => {
        const dSq = distanceSq(m.pos, s.pos);
        if (m.isAlive && dSq <= rSq) afterDelay(ringReach(Math.sqrt(dSq), R, SHADOW_BURST.time, SHADOW_BURST.ease), () => { if (m.isAlive) m.takeDamage(dmg * hitMult(m)); });
    });
    if (inView(s.pos)) gameState.visualEffects.push(new ShadowBurstEffect(s.pos, R));
}
// 百鬼夜行：每個影子化成鬼影朝目標（沒有目標就最近的怪）飛去再飛回，路上的怪挨一下
function nightParade() {
    const r = rogueState(), p = gameState.player;
    let goal = r.targets.find(t => t.isAlive), flew = 0;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof ShadowClone)) continue;
        let to = goal ? goal.pos : null;
        if (!to) {
            let bd = NIGHT_PARADE.reach * NIGHT_PARADE.reach;
            monsterGrid.forEachInRadius(s.pos, NIGHT_PARADE.reach, m => { if (m.isAlive) { const d = distanceSq(m.pos, s.pos); if (d < bd) { bd = d; to = m.pos; } } });
        }
        if (!to) continue;
        const dx = to.x - s.pos.x, dy = to.y - s.pos.y, d = Math.hypot(dx, dy) || 1, len = Math.min(NIGHT_PARADE.reach, d + 30);
        const ux = dx / d, uy = dy / d, from = { x: s.pos.x, y: s.pos.y }, dmg = s.attack * NIGHT_PARADE.mult, W = NIGHT_PARADE.width;
        monsterGrid.forEachInRadius({ x: from.x + ux * len / 2, y: from.y + uy * len / 2 }, len / 2 + W + 20, m => {
            if (!m.isAlive) return;
            const rx = m.pos.x - from.x, ry = m.pos.y - from.y, along = rx * ux + ry * uy;
            if (along < 0 || along > len || Math.abs(rx * uy - ry * ux) > W + m.radius) return;
            afterDelay(along / NIGHT_PARADE.speed, () => { if (m.isAlive) m.takeDamage(dmg * hitMult(m)); });
        });
        gameState.visualEffects.push(new NightParadeEffect(from, ux, uy, len, len * 2 / NIGHT_PARADE.speed));
        flew++;
    }
    if (flew && inView(p.pos)) spawnFloatText(p.pos.x, p.pos.y - 60, '百鬼夜行', STEALTH_COLOR, 15, 1.1, 'nightParade');
}

// ---------- 大招：斬首 ----------
function useBehead() {
    const r = rogueState(), p = gameState.player, B = ROGUE.behead;
    const dmg = knifeDamage() * B.mult;
    let victims = r.targets.filter(t => t.isAlive);
    if (!victims.length) {
        victims = gameState.monsters.filter(m => m.isAlive && !m.stealthed && inView(m.pos)).sort((a, b) => (b.isElite - a.isElite) || (distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos))).slice(0, B.fallback);
        if (!victims.length) return false;
    }
    const main = victims[0];
    spawnParticles(p.pos.x, p.pos.y, '#4527A0', 16, 90, 0.4, 3);
    // 影子：從主角到目標身邊一道紫色殘影
    const fromX = p.pos.x, fromY = p.pos.y, toX = main.pos.x - 14, toY = main.pos.y, dist = Math.hypot(toX - fromX, toY - fromY) || 1;
    addWorldFx({ kind: 'beam', x: fromX, y: fromY, dx: (toX - fromX) / dist, dy: (toY - fromY) / dist, len: dist, w: 7, life: 0.45, color: BEHEAD_SHADOW });
    let kills = 0;
    victims.forEach((v, vi) => {
        const hits = v === main ? B.hits : 1;
        // 刀光：主目標連砍幾刀交錯成米字，其他的一人一刀、一個接一個。每一刀的刀光出現時才扣那一刀的血
        const base = Math.random() * Math.PI, R = Math.max(BEHEAD_SLASH_R, v.imageWidth * 0.5);
        for (let i = 0; i < hits; i++) {
            const delay = (vi + i) * BEHEAD_SLASH_GAP;
            addWorldFx({ kind: 'slash', x: v.pos.x, y: v.pos.y, a: base + i * Math.PI / hits * 1.6, arc: Math.PI * 0.9, r: R, width: BEHEAD_SLASH_W, life: 0.32, color: i % 2 ? BEHEAD_SLASH_ALT : BEHEAD_SLASH, delay });
            afterDelay(delay, () => {
                if (!v.isAlive) return;
                if (i === 0) spawnParticles(v.pos.x, v.pos.y, BEHEAD_SLASH, 10, 120, 0.4, 3);
                v.lastHitWasOneShot = false;
                v.takeDamage(dmg * hitMult(v));
                knifeHit(v);
                if (!v.isAlive) { kills++; gameState.run.novaBest = Math.max(gameState.run.novaBest, kills); }
            });
        }
    });
    enterHide(ROGUE.behead.hide);
    spawnFloatText(p.pos.x, p.pos.y - 40, '斬首！', '#FFE57F', 18, 1.1, 'behead');
    addShake(6);
    Sfx.play('nova');
    gameState.ultCooldown = B.cooldown;
    gameState.run.novas++;
    stats().novas++;
    return true;
}
// 刀光用刺客的標記金色、一刀金一刀白（我方特效不用紅，見專案 CLAUDE.md）
const BEHEAD_SHADOW = STEALTH_COLOR, BEHEAD_SLASH = ROGUE_MARK_COLOR, BEHEAD_SLASH_ALT = '#FFF8E1';
const BEHEAD_SLASH_R = 22, BEHEAD_SLASH_W = 8, BEHEAD_SLASH_GAP = 0.06;

// ---------- 特效 ----------
// 斷魂刀：屍體上一圈金光往外擴，金刀從圈裡射出去
class DeathBurstEffect extends TimedEffect {
    constructor(pos) { super(pos, 0.35); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, r = 10 + 60 * k;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite(ROGUE_MARK_COLOR), x - r, y - r, r * 2, r * 2);
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = ROGUE_MARK_COLOR; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 連環處決：一條金鏈子從屍體一節一節伸向下一隻（跟著牠走），伸到了再淡掉
const CHAIN_LINK_GAP = 9, CHAIN_LINK_RX = 5.5, CHAIN_LINK_RY = 3;
class ChainLinkEffect extends TimedEffect {
    constructor(from, to) { super(from, 0.5); this.to = to; this.end = { ...to.pos }; }
    draw(ctx) {
        if (this.to.isAlive) { this.end.x = this.to.pos.x; this.end.y = this.to.pos.y; }
        const k = 1 - this.life / this.duration, { x, y } = this.pos, dx = this.end.x - x, dy = this.end.y - y, d = Math.hypot(dx, dy) || 1;
        const a = Math.atan2(dy, dx), reach = Math.min(1, k / 0.4), n = Math.floor(d * reach / CHAIN_LINK_GAP);
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        for (let i = 0; i <= n; i++) {
            const t = i * CHAIN_LINK_GAP / d, cx = x + dx * t, cy = y + dy * t + Math.sin(t * Math.PI) * 6;
            ctx.save();
            ctx.translate(cx, cy); ctx.rotate(a);
            // 一節直放、一節橫放，像真的鐵鏈
            const flat = i % 2;
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.ellipse(0, 0, CHAIN_LINK_RX, flat ? 1.2 : CHAIN_LINK_RY, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = flat ? '#FFB300' : ROGUE_MARK_COLOR; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(0, 0, CHAIN_LINK_RX, flat ? 1.2 : CHAIN_LINK_RY, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }
}
// 死亡宣告：一個大骷髏印從空中蓋下來（大→小、蓋到時震一下），外面一圈金色準星，慢慢淡掉
class DeathMarkEffect extends TimedEffect {
    constructor(pos, w) { super(pos, 0.8); this.size = Math.max(34, w * 0.9); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, s = this.size * (k < 0.18 ? 2 - k / 0.18 : 1), { x } = this.pos, y = this.pos.y - this.size * 0.4;
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        ctx.translate(x, y);
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(0, 0, s * 0.75, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = ROGUE_MARK_COLOR; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, s * 0.75, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 4; i++) {
            const b = i * Math.PI / 2 + k * 2;
            ctx.beginPath(); ctx.moveTo(Math.cos(b) * s * 0.62, Math.sin(b) * s * 0.62); ctx.lineTo(Math.cos(b) * s * 0.9, Math.sin(b) * s * 0.9); ctx.stroke();
        }
        // 骷髏：頭蓋、下顎、兩個黑眼窩、鼻孔、牙縫
        ctx.lineWidth = 2.5; ctx.strokeStyle = SHAPE_OUTLINE;
        ctx.fillStyle = '#FFF8E1';
        ctx.beginPath(); ctx.arc(0, -s * 0.08, s * 0.38, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(s * 0.22, s * 0.28); ctx.lineTo(-s * 0.22, s * 0.28); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = SHAPE_OUTLINE;
        for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * s * 0.15, -s * 0.06, s * 0.1, s * 0.12, 0, 0, Math.PI * 2); ctx.fill(); }
        ctx.beginPath(); ctx.moveTo(0, s * 0.06); ctx.lineTo(-s * 0.05, s * 0.15); ctx.lineTo(s * 0.05, s * 0.15); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 1.6;
        for (const tx of [-0.1, 0, 0.1]) { ctx.beginPath(); ctx.moveTo(tx * s, s * 0.2); ctx.lineTo(tx * s, s * 0.28); ctx.stroke(); }
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.ellipse(-s * 0.18, -s * 0.3, s * 0.08, s * 0.04, -0.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
// 山中老人：倒戈的怪被一圈紫影捲住、縮成影子站起來
class DefectEffect extends TimedEffect {
    constructor(pos) { super(pos, 0.6); this.spin = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 30 * (1 - k * 0.7);
        ctx.save();
        ctx.globalAlpha = 1 - k * 0.8;
        ctx.drawImage(getGlowSprite('#7E57C2'), x - R * 1.4, y - R * 1.4, R * 2.8, R * 2.8);
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const a = this.spin + k * 7 + i * Math.PI * 2 / 3;
            for (const [col, lw] of [[STEALTH_DARK, 6], [STEALTH_COLOR, 2.5]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.arc(x, y - k * 10, R, a, a + 1.6); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 傳染：一團綠毒液沿著拋物線甩到身邊那隻身上，後面拖一條細線
class VenomArcEffect extends TimedEffect {
    constructor(a, b) { super(a, 0.35); this.b = { ...b }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, { b } = this, h = 26;
        const at = t => [x + (b.x - x) * t, y + (b.y - y) * t - Math.sin(t * Math.PI) * h];
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) { const [px, py] = at(Math.max(0, k - 0.4) + Math.min(k, 0.4) * i / 10); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.stroke();
        ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 2;
        ctx.stroke();
        const [hx, hy] = at(k);
        ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 毒爆：那隻身上的毒鼓成一顆綠泡泡，破掉時毒液往外噴成一圈水滴、地上留一圈毒漬
const TOXIC_DROPS = 9;
class ToxicBurstEffect extends TimedEffect {
    constructor(pos, R) { super(pos, 0.5); this.R = R; this.spin = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.R;
        ctx.save();
        if (k < 0.3) {
            const s = 8 + 14 * (k / 0.3);
            ctx.fillStyle = PLAGUE_MID; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(x, y - 6, s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.beginPath(); ctx.ellipse(x - s * 0.35, y - 6 - s * 0.4, s * 0.3, s * 0.16, -0.5, 0, Math.PI * 2); ctx.fill();
        } else {
            const t = (k - 0.3) / 0.7, r = R * (1 - (1 - t) * (1 - t));
            ctx.globalAlpha = 1 - t;
            ctx.fillStyle = 'rgba(85, 139, 47, 0.35)';
            ctx.beginPath(); ctx.ellipse(x, y + 4, r, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.ellipse(x, y + 4, r, r * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.5;
            for (let i = 0; i < TOXIC_DROPS; i++) {
                const a = this.spin + i / TOXIC_DROPS * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
                const px = x + dx * r, py = y - 6 + dy * r * 0.7 - Math.sin(t * Math.PI) * 14;
                // 水滴：圓圓的頭朝外飛，尖尾巴拖在後面
                const hr = 4, a0 = Math.atan2(dy, dx);
                ctx.fillStyle = i % 2 ? POISON_GREEN : POISON_BUBBLE;
                ctx.beginPath(); ctx.moveTo(px - dx * 10, py - dy * 10); ctx.arc(px, py, hr, a0 - Math.PI * 0.6, a0 + Math.PI * 0.6); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 畫地為牢：圈起來的那片地閃一下綠光，沿著圈長出一根根毒綠柵欄、頂上一條橫桿，像一座牢籠
const CAGE_BAR_EVERY = 3, CAGE_BAR_H = 34;
const PLAGUE_MID = '#9CCC65', PLAGUE_LIGHT = '#DCEDC8';
class CageEffect extends TimedEffect {
    constructor(poly) { super(poly[0], 1); this.poly = poly; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, P = this.poly, rise = Math.min(1, k / 0.25), h = CAGE_BAR_H * (1 - (1 - rise) ** 2);
        ctx.save();
        ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
        ctx.fillStyle = `rgba(118, 255, 3, ${0.3 * (1 - k)})`;
        ctx.beginPath(); P.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.fill();
        ctx.lineCap = 'round';
        const bars = P.filter((_, i) => i % CAGE_BAR_EVERY === 0);
        // 柵欄：深綠描邊、亮綠桿身；頂上一條橫桿把它們連起來
        for (const [col, lw] of [[SHAPE_OUTLINE, 7], [PLAGUE_MID, 3.5]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            for (const q of bars) { ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - h); ctx.stroke(); }
            ctx.beginPath(); bars.forEach((q, i) => i ? ctx.lineTo(q.x, q.y - h) : ctx.moveTo(q.x, q.y - h)); ctx.closePath(); ctx.stroke();
        }
        ctx.fillStyle = PLAGUE_LIGHT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        for (const q of bars) { ctx.beginPath(); ctx.arc(q.x, q.y - h, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}
// 煙霧彈炸開：一下白光，煙球往外噴、地上揚起一圈塵、幾點火星飛出去（煙團本身同時從中心長出來，見 drawSmokeCloud）
const POP_PUFFS = 10, POP_SPARKS = 8;
class SmokePopEffect extends TimedEffect {
    constructor(pos, R, toxic) { super(pos, 0.55); this.R = R; this.pal = toxic ? 'toxic' : 'grey'; this.seed = Math.random() * 10; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.R, out = 1 - (1 - k) ** 3;
        ctx.save();
        if (k < 0.3) {
            const f = 1 - k / 0.3, g = R * (0.6 + 0.8 * k);
            ctx.globalAlpha = f;
            ctx.drawImage(getGlowSprite(this.pal === 'toxic' ? '#DCEDC8' : '#FFF8E1'), x - g, y - g * 0.8, g * 2, g * 1.6);
        }
        const ring = R * (0.35 + 1.05 * out);
        for (const [col, lw] of [['rgba(38, 50, 56, 0.55)', 9], ['rgba(207, 216, 220, 0.8)', 3.5]]) {
            ctx.globalAlpha = (1 - k) * 0.9;
            ctx.strokeStyle = col; ctx.lineWidth = lw * (1 - k) + 1;
            ctx.beginPath(); ctx.ellipse(x, y + 8, ring, ring * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.lineCap = 'round';
        for (let i = 0; i < POP_SPARKS; i++) {
            const a = this.seed + i / POP_SPARKS * Math.PI * 2, d = R * (0.2 + 1.25 * out), dx = Math.cos(a), dy = Math.sin(a) * 0.6;
            ctx.globalAlpha = (1 - k) * 0.95;
            ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 2.4 * (1 - k) + 0.6;
            ctx.beginPath(); ctx.moveTo(x + dx * (d - 9), y + dy * (d - 9) - 6); ctx.lineTo(x + dx * d, y + dy * d - 6); ctx.stroke();
        }
        for (let i = 0; i < POP_PUFFS; i++) {
            const a = this.seed * 2 + i / POP_PUFFS * Math.PI * 2, d = R * (0.1 + 0.95 * out), sz = R * (0.38 + 0.12 * (i % 3)) * (1 - 0.35 * k);
            ctx.globalAlpha = (1 - k) ** 1.4;
            ctx.drawImage(smokePuff(this.pal, i % PUFF_VARIANTS), x + Math.cos(a) * d - sz / 2, y + Math.sin(a) * d * 0.55 - sz / 2 - out * 10, sz, sz * PUFF_SQUASH);
        }
        ctx.restore();
    }
}
// 閃光彈：一道白光蓋過整團煙，八道光芒往外射
class FlashBangEffect extends TimedEffect {
    constructor(pos, R) { super(pos, 0.35); this.R = R; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.R * 1.3;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.drawImage(getGlowSprite('#FFFFFF'), x - R, y - R, R * 2, R * 2);
        ctx.lineCap = 'round';
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4 + 0.2, r0 = R * 0.2 + R * 0.5 * k, r1 = r0 + R * 0.35;
            ctx.strokeStyle = '#FFF9C4'; ctx.lineWidth = 4 * (1 - k) + 1;
            ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke();
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath(); ctx.arc(x, y, 10 * (1 - k) + 2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
// 替身：影子化成一道紫影撲到你身前，碎成一片片紫色碎片往外飛
const GUARD_SHARDS = 8;
class ShadowGuardEffect extends TimedEffect {
    constructor(from, to) { super(to, 0.45); this.from = { ...from }; this.spin = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round';
        if (k < 0.3) {
            const t = k / 0.3, hx = this.from.x + (x - this.from.x) * t, hy = this.from.y + (y - this.from.y) * t;
            ctx.strokeStyle = STEALTH_DARK; ctx.lineWidth = 9;
            ctx.beginPath(); ctx.moveTo(this.from.x + (x - this.from.x) * Math.max(0, t - 0.5), this.from.y + (y - this.from.y) * Math.max(0, t - 0.5)); ctx.lineTo(hx, hy); ctx.stroke();
            ctx.strokeStyle = STEALTH_COLOR; ctx.lineWidth = 3.5; ctx.stroke();
        } else {
            const t = (k - 0.3) / 0.7, r = 8 + 34 * t;
            ctx.globalAlpha = 1 - t;
            ctx.drawImage(getGlowSprite('#7E57C2'), x - 30, y - 36, 60, 60);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
            for (let i = 0; i < GUARD_SHARDS; i++) {
                const a = this.spin + i / GUARD_SHARDS * Math.PI * 2, cx = x + Math.cos(a) * r, cy = y - 8 + Math.sin(a) * r * 0.8, rot = a + t * 5;
                ctx.fillStyle = i % 2 ? '#4527A0' : STEALTH_COLOR;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(rot) * 6, cy + Math.sin(rot) * 6);
                ctx.lineTo(cx + Math.cos(rot + 2.4) * 4, cy + Math.sin(rot + 2.4) * 4);
                ctx.lineTo(cx + Math.cos(rot + 3.8) * 4, cy + Math.sin(rot + 3.8) * 4);
                ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 影爆：影子縮成一點再炸開，一圈紫黑色的影刃往外甩
const SHADOW_BURST_BLADES = 8;
class ShadowBurstEffect extends TimedEffect {
    constructor(pos, radius) { super(pos, SHADOW_BURST.time); this.radius = radius; this.spin = Math.random() * Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.radius, fade = 1 - k;
        const r = R * (1 - Math.pow(1 - k, SHADOW_BURST.ease));
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.drawImage(getGlowSprite('#7E57C2'), x - r, y - r, r * 2, r * 2);
        ctx.lineCap = 'round';
        for (let i = 0; i < SHADOW_BURST_BLADES; i++) {
            const a = this.spin + i / SHADOW_BURST_BLADES * Math.PI * 2 + k * 1.2;
            const x0 = x + Math.cos(a) * r * 0.45, y0 = y + Math.sin(a) * r * 0.45, x1 = x + Math.cos(a + 0.35) * r, y1 = y + Math.sin(a + 0.35) * r;
            ctx.strokeStyle = STEALTH_DARK; ctx.lineWidth = 6 * fade + 1;
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x + Math.cos(a + 0.1) * r * 0.85, y + Math.sin(a + 0.1) * r * 0.85, x1, y1); ctx.stroke();
            ctx.strokeStyle = STEALTH_COLOR; ctx.lineWidth = 2.5 * fade + 0.5;
            ctx.stroke();
        }
        ctx.strokeStyle = STEALTH_COLOR; ctx.lineWidth = 3 * fade;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 百鬼夜行：一隻鬼影（兜帽、兩顆發亮的白眼、飄動的尾巴）飛出去再飛回來，身後拖著幾個越來越淡的殘影
const GHOST_TRAIL = 4, GHOST_TRAIL_GAP = 0.05, GHOST_SCALE = 1.5;
function drawGhost(ctx, x, y, s, dir, wob, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y); ctx.scale(s * (dir < 0 ? -1 : 1), s);
    ctx.lineWidth = 2.2; ctx.strokeStyle = SHAPE_OUTLINE; ctx.fillStyle = '#4527A0';
    ctx.beginPath();
    ctx.moveTo(-9, 2); ctx.bezierCurveTo(-10, -14, 10, -14, 9, 2);
    // 尾巴：三個波浪往後飄
    ctx.lineTo(12, 8 + Math.sin(wob) * 2); ctx.lineTo(4, 6); ctx.lineTo(-1, 11 + Math.sin(wob + 1.5) * 2); ctx.lineTo(-5, 6); ctx.lineTo(-12, 9 + Math.sin(wob + 3) * 2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1A0B3D';
    ctx.beginPath(); ctx.ellipse(1, -4, 6, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(-1, -5, 1.6, 0, Math.PI * 2); ctx.arc(3.5, -5, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
class NightParadeEffect extends TimedEffect {
    constructor(from, ux, uy, len, dur) { super(from, dur); this.ux = ux; this.uy = uy; this.len = len; }
    posAt(k) { const t = k < 0.5 ? k * 2 : 2 - k * 2; return [this.pos.x + this.ux * this.len * t, this.pos.y + this.uy * this.len * t]; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, dir = (k < 0.5 ? 1 : -1) * (this.ux >= 0 ? 1 : -1);
        for (let i = GHOST_TRAIL; i >= 0; i--) {
            const kk = Math.max(0, k - i * GHOST_TRAIL_GAP), [x, y] = this.posAt(kk);
            if (i) ctx.drawImage(getGlowSprite('#7E57C2'), x - 20, y - 26, 40, 40);
            drawGhost(ctx, x, y - 10, GHOST_SCALE, dir, worldTime * 12 + i, i ? 0.25 * (1 - i / (GHOST_TRAIL + 1)) : 1);
        }
    }
}

// ---------- 畫面：隱身、伏擊、目標、煙、毒跡、斗篷 ----------
// 腳下：外圈淡紫的倒數環（怪還要多久才找回你，一眼看得到）；隱身時再墊一灘暗影。畫在主角身體之前
// 煙中殺：兩條煙帶繞著腰轉，頭粗尾細、越往後越淡；轉到身後的那半畫在刺客下面（front=false），轉到身前的畫在上面
const STRIKE_COIL_STEP = 0.16, STRIKE_COIL_R = 22, STRIKE_COIL_SIZE = 15;
function drawStrikeCoil(ctx, p, front) {
    const r = rogueState();
    if (r.smokeStrikeT <= 0) return;
    ctx.save();
    const fade = Math.min(1, r.smokeStrikeT / 0.3), y0 = p.pos.y + p.imageHeight * 0.12;
    for (let i = 0; i < 2; i++) {
        for (let j = STRIKE_COIL_PUFFS - 1; j >= 0; j--) {
            const a = worldTime * 6 + i * Math.PI - j * STRIKE_COIL_STEP;
            if ((Math.sin(a) > 0) !== front) continue;
            const t = j / STRIKE_COIL_PUFFS, sz = STRIKE_COIL_SIZE * (1 - 0.6 * t);
            const px = p.pos.x + Math.cos(a) * STRIKE_COIL_R, py = y0 + Math.sin(a) * 9 - j * 1.2;
            ctx.globalAlpha = fade * 0.9 * (1 - t);
            ctx.drawImage(smokePuff('grey', (i + j) % PUFF_VARIANTS), px - sz / 2, py - sz / 2, sz, sz * PUFF_SQUASH);
        }
    }
    ctx.restore();
}
function drawRogueStealthGround(ctx, p) {
    const r = rogueState();
    drawStrikeCoil(ctx, p, false);
    if (!slipping()) return;
    const x = p.pos.x, y = p.pos.y + p.imageHeight * 0.32, R = 24;
    ctx.save();
    if (r.hideT > 0) {
        ctx.globalAlpha = 0.7;
        ctx.drawImage(getGlowSprite(STEALTH_DARK), x - 46, y - 30, 92, 60);
    }
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = 'rgba(20, 10, 40, 0.8)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = STEALTH_COLOR; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const k = Math.max(0, Math.min(1, r.hideT > 0 ? r.hideT / r.hideMax : r.slipT / r.slipMax));
    ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.45, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
    ctx.restore();
}
// 身體畫完之後：隱身時一圈忽明忽暗的紫色輪廓光；伏擊備好時頭上一把金匕首，隱身中再拉一條金色虛線指向目標；
// 煙中殺備好時，兩縷白煙繞著刺客轉
function drawRogueHud(ctx, p) {
    const r = rogueState();
    if (r.hideT > 0) {
        ctx.save();
        ctx.globalAlpha = 0.35 + 0.15 * Math.sin(worldTime * 8);
        ctx.drawImage(getGlowSprite('#7E57C2'), p.pos.x - 34, p.pos.y - 38, 68, 68);
        ctx.restore();
    }
    drawStrikeCoil(ctx, p, true);
    if (!r.ambush) return;
    const t = r.targets.find(m => m.isAlive);
    if (slipping() && t) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = ROGUE_MARK_COLOR; ctx.lineWidth = 2; ctx.setLineDash([6, 7]); ctx.lineDashOffset = -worldTime * 30;
        const dx = t.pos.x - p.pos.x, dy = t.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1, end = Math.max(0, d - Math.max(16, t.imageWidth * 0.45));
        ctx.beginPath(); ctx.moveTo(p.pos.x + dx / d * 20, p.pos.y + dy / d * 20); ctx.lineTo(p.pos.x + dx / d * end, p.pos.y + dy / d * end); ctx.stroke();
        ctx.restore();
    }
    const icon = getIconImage('ambush');
    if (icon) {
        const s = 26 + 2 * Math.sin(worldTime * 6), top = p.pos.y - p.imageHeight * 0.5 - s;
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.drawImage(getGlowSprite(ROGUE_MARK_COLOR), p.pos.x - s, top - s / 2, s * 2, s * 2);
        ctx.globalAlpha = 1;
        ctx.drawImage(icon, p.pos.x - s / 2, top, s, s);
        ctx.restore();
    }
}
// ---------- 煙的畫法 ----------
// 一顆煙球：幾個軟邊圓疊成一團，每個圓左上亮、右下暗、邊緣漸淡到透明；重疊處前一個的暗邊壓在後一個的亮面上，疊出翻捲的皺褶。
// 事先畫好幾種形狀（每格只貼圖）；毒煙是綠的
const PUFF_PX = 96, PUFF_VARIANTS = 4, PUFF_LUMPS = 5, PUFF_SQUASH = 0.85;
const PUFF_PALETTES = { grey: ['#F5F7F8', '#A7B4BA', '#4F616B'], toxic: ['#F1F8E9', '#9CCC65', '#33691E'] };
const puffCache = spriteCache();
function hexAlpha(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
function smokePuff(pal, v) {
    const key = pal + v;
    return puffCache.get(key) || puffCache.canvas(key, PUFF_PX, PUFF_PX, g => {
        const [hi, mid, lo] = PUFF_PALETTES[pal], c = PUFF_PX / 2;
        const lumps = [];
        for (let i = 1; i < PUFF_LUMPS; i++) {
            const a = (i / (PUFF_LUMPS - 1) + smokeRand(v, i, 1) * 0.3) * Math.PI * 2;
            lumps.push([Math.cos(a) * 0.36, Math.sin(a) * 0.28, 0.38 + smokeRand(v, i, 2) * 0.14]);
        }
        // 上面的先畫、下面的壓上去：光從上方來，下緣的暗邊才會蓋在上面那坨的亮面上
        lumps.sort((p, q) => p[1] - q[1]);
        lumps.push([0, -0.04, 0.6]);
        for (const [ox, oy, rr] of lumps) {
            const x = c + ox * c, y = c + oy * c, R = rr * c;
            const gr = g.createRadialGradient(x - R * 0.35, y - R * 0.45, R * 0.05, x, y, R);
            gr.addColorStop(0, hexAlpha(hi, 1));
            gr.addColorStop(0.45, hexAlpha(mid, 0.95));
            gr.addColorStop(0.8, hexAlpha(lo, 0.8));
            gr.addColorStop(1, hexAlpha(lo, 0));
            g.fillStyle = gr;
            g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
        }
    });
}
// 0～1 的固定亂數：同一團煙每格算出同一個佈局
function smokeRand(seed, i, k) {
    const x = Math.sin(seed * 12.9898 + i * 78.233 + k * 37.719) * 43758.5453;
    return x - Math.floor(x);
}
// 一團煙：十幾顆煙球各自從底部冒出、往上翻、長大、淡掉，再從底部補上（錯開時間，整團一直在湧），
// 邊緣幾縷煙捲著往外散；地上一圈陰影。炸開時從中心長出來，快散時每顆各自往上飄、往外散開。
// 整團畫在地上（怪和刺客的下面，看得到誰在煙裡），上面再蓋一層 SMOKE_HAZE 的薄霧（haze），站在煙裡的東西像被煙罩著
const SMOKE_HAZE = 0.22;
const SMOKE_BODY_PUFFS = 16, SMOKE_WISPS = 6, SMOKE_CHURN = 0.3, SMOKE_BIRTH = 0.45, SMOKE_DIE = 0.9;
const smokeDraw = [];
function drawSmokeCloud(ctx, s, R, alpha, haze) {
    const pal = s.toxic ? 'toxic' : 'grey', age = s.max - s.life;
    const born = 1 - (1 - Math.min(1, age / SMOKE_BIRTH)) ** 3, die = Math.max(0, 1 - s.life / SMOKE_DIE), keep = 1 - die;
    ctx.save();
    if (!haze) {
        ctx.globalAlpha = 0.5 * alpha * born * keep;
        ctx.drawImage(getGlowSprite('#000000'), s.x - R * 1.25, s.y - R * 0.3, R * 2.5, R * 0.95);
        for (let j = 0; j < SMOKE_WISPS; j++) {
            const q = (worldTime * 0.45 + smokeRand(s.seed, j, 5)) % 1, th = smokeRand(s.seed, j, 6) * Math.PI * 2 + q * 1.2;
            const d = R * (0.7 + 0.6 * q), sz = R * 0.34 * (0.7 + 0.9 * q);
            ctx.globalAlpha = alpha * born * keep * (1 - q) * 0.75;
            ctx.drawImage(smokePuff(pal, j % PUFF_VARIANTS), s.x + Math.cos(th) * d - sz / 2, s.y + Math.sin(th) * d * 0.55 - q * R * 0.5 - sz / 2, sz, sz * PUFF_SQUASH);
        }
    }
    smokeDraw.length = 0;
    for (let i = 0; i < SMOKE_BODY_PUFFS; i++) {
        const ph = (worldTime * SMOKE_CHURN + smokeRand(s.seed, i, 4)) % 1;
        const a = smokeRand(s.seed, i, 1) * Math.PI * 2 + worldTime * 0.18 * (i % 2 ? 1 : -1);
        const d = Math.sqrt(smokeRand(s.seed, i, 2)) * R * 0.62 * (0.25 + 0.75 * born) * (1 + 0.5 * die);
        const sz = R * (0.6 + 0.3 * smokeRand(s.seed, i, 3)) * (0.85 + 0.35 * ph) * (0.5 + 0.5 * born) * (1 + 0.3 * die);
        smokeDraw.push({
            x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d * 0.55 - ph * R * 0.3 - die * R * 0.4,
            sz, a: Math.min(1, ph / 0.2, (1 - ph) / 0.3), v: i % PUFF_VARIANTS,
        });
    }
    smokeDraw.sort((p, q) => p.y - q.y);
    for (const b of smokeDraw) {
        ctx.globalAlpha = alpha * b.a * keep * Math.min(1, 0.4 + born);
        ctx.drawImage(smokePuff(pal, b.v), b.x - b.sz / 2, b.y - b.sz / 2, b.sz, b.sz * PUFF_SQUASH);
    }
    ctx.restore();
}
// 飄散的小煙（衝出煙時甩出去的、煙中殺時腳下拖的、煙刃沿路拖的）：越飄越大、越淡、慢慢往上
const WISP_CAP = 160, WISP_DRAG = 3, WISP_RISE = 18, STRIKE_BURST_WISPS = 10, STRIKE_COIL_PUFFS = 14;
const STRIKE_TRAIL_EVERY = 0.05, BOLT_WISP_RATE = 45;
function addWisp(x, y, vx, vy, size, life, pal) {
    const r = rogueState();
    if (r.wisps.length >= WISP_CAP) return;
    r.wisps.push({ x, y, vx, vy, size, life, max: life, v: (Math.random() * PUFF_VARIANTS) | 0, pal });
}
function updateWisps(dt, p) {
    const r = rogueState();
    for (let i = r.wisps.length - 1; i >= 0; i--) {
        const w = r.wisps[i];
        w.life -= dt;
        if (w.life <= 0) { r.wisps.splice(i, 1); continue; }
        const drag = Math.max(0, 1 - WISP_DRAG * dt);
        w.vx *= drag; w.vy = w.vy * drag - WISP_RISE * dt;
        w.x += w.vx * dt; w.y += w.vy * dt;
    }
    // 煙中殺時腳下拖一道煙
    if (r.smokeStrikeT > 0) {
        r.wispT -= dt;
        if (r.wispT <= 0) { r.wispT = STRIKE_TRAIL_EVERY; addWisp(p.pos.x + (Math.random() - 0.5) * 10, p.pos.y + 10, (Math.random() - 0.5) * 20, -8, 13, 0.7, 'grey'); }
    }
    r.smokeBolts = r.smokeBolts.filter(b => b.isAlive && b.style === 'smokeKnife');
    for (const b of r.smokeBolts) if (Math.random() < dt * BOLT_WISP_RATE) addWisp(b.pos.x, b.pos.y, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, 9, 0.45, 'grey');
}
function drawWisp(ctx, w) {
    const k = w.life / w.max, sz = w.size * (1.7 - 0.7 * k);
    ctx.globalAlpha = 0.7 * k;
    ctx.drawImage(smokePuff(w.pal, w.v), w.x - sz / 2, w.y - sz / 2, sz, sz * PUFF_SQUASH);
}
// 金蟬脫殼：一件空的兜帽斗篷站在原地（兜帽裡一片黑），胸口趴著一隻金蟬，快消失時變淡
function drawDecoy(ctx, d) {
    const x = d.pos.x, y = d.pos.y + Math.sin(worldTime * 3) * 1.5, a = Math.min(1, d.life / 0.5);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y);
    ctx.lineWidth = 2.5; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(0, 14, 13, 4, 0, 0, Math.PI * 2); ctx.fill();
    // 斗篷：下擺開叉、兩邊垂下
    ctx.fillStyle = '#4527A0';
    ctx.beginPath(); ctx.moveTo(-6, -16); ctx.bezierCurveTo(-14, -8, -15, 6, -13, 14); ctx.lineTo(-4, 11); ctx.lineTo(0, 14); ctx.lineTo(4, 11); ctx.lineTo(13, 14); ctx.bezierCurveTo(15, 6, 14, -8, 6, -16); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#311B92';
    ctx.beginPath(); ctx.moveTo(-3, -14); ctx.lineTo(-5, 10); ctx.lineTo(-1, 12); ctx.closePath(); ctx.fill();
    // 兜帽：裡面一片黑
    ctx.fillStyle = '#5E35B1';
    ctx.beginPath(); ctx.arc(0, -18, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0D0221';
    ctx.beginPath(); ctx.ellipse(0, -17, 5.5, 5, 0, 0, Math.PI * 2); ctx.fill();
    // 金蟬：金色身體、兩片半透明翅膀、兩顆小眼
    ctx.translate(0, -2);
    ctx.fillStyle = 'rgba(255, 248, 225, 0.75)'; ctx.lineWidth = 1.4;
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * 4.5, 3, 3, 7, sx * 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = '#FFB300';
    ctx.beginPath(); ctx.ellipse(0, 1, 3.4, 6.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFE57F';
    ctx.beginPath(); ctx.ellipse(0, -4, 3.8, 2.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = SHAPE_OUTLINE;
    ctx.beginPath(); ctx.arc(-2.4, -4.5, 0.9, 0, Math.PI * 2); ctx.arc(2.4, -4.5, 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// 毒跡：一條深綠描邊、亮綠芯的毒液帶，越舊越淡；上面冒幾顆毒泡
const TRAIL_BUBBLE_EVERY = 4;
function drawTrail(ctx) {
    const r = rogueState(), T = r.trail, life = trailLife();
    if (T.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [col, w, al] of [['rgba(27, 94, 32, ', TRAIL.width * 1.5, 0.45], ['rgba(156, 204, 101, ', TRAIL.width * 0.55, 0.35]]) {
        ctx.lineWidth = w;
        for (let i = 1; i < T.length; i++) {
            const a = T[i - 1], b = T[i];
            if (Math.hypot(b.x - a.x, b.y - a.y) > TRAIL.gap * 3) continue;
            const age = (worldTime - b.t) / life;
            ctx.strokeStyle = col + (al * Math.max(0, 1 - age)).toFixed(3) + ')';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
    }
    ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.2;
    for (let i = 0; i < T.length; i += TRAIL_BUBBLE_EVERY) {
        const q = T[i], ph = (worldTime * 0.8 + i * 0.37) % 1, age = (worldTime - q.t) / life;
        ctx.globalAlpha = Math.max(0, 1 - age) * (1 - ph);
        ctx.beginPath(); ctx.arc(q.x + Math.sin(i) * 6, q.y - ph * 14, 2 + ph * 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
// 腐蝕（稀有）：站在毒跡上的怪身上往下滴綠色毒液、腳邊冒一縷白煙
function drawCorrode(ctx, m) {
    const x = m.pos.x, y = m.pos.y, w = (m.imageWidth || 30) * 0.35;
    ctx.save();
    ctx.fillStyle = POISON_GREEN; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
        const ph = (worldTime * 1.4 + i / 3 + (m.pos.x % 1)) % 1, dx = (i - 1) * w * 0.7, dy = -m.imageHeight * 0.2 + ph * m.imageHeight * 0.5;
        ctx.globalAlpha = 1 - ph * 0.6;
        ctx.beginPath(); ctx.moveTo(x + dx, y + dy - 4); ctx.quadraticCurveTo(x + dx + 3, y + dy + 1, x + dx, y + dy + 3); ctx.quadraticCurveTo(x + dx - 3, y + dy + 1, x + dx, y + dy - 4); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
// 影縛：地上一圈暗影，三條紫黑色的觸手從裡面伸出來纏住怪的腳
function drawBind(ctx, b) {
    const m = b.m, x = m.pos.x, y = m.pos.y + m.imageHeight * 0.3, w = Math.max(14, (m.imageWidth || 30) * 0.45);
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = STEALTH_DARK;
    ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
        const sx = x + (i - 1) * w * 0.7, sway = Math.sin(worldTime * 5 + b.seed + i * 2) * 4, top = y - m.imageHeight * (0.35 + 0.1 * (i % 2));
        for (const [col, lw] of [[SHAPE_OUTLINE, 6], ['#5E35B1', 3]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(sx, y); ctx.quadraticCurveTo(sx + sway + (1 - i) * w * 0.8, (y + top) / 2, x + sway * 0.5, top); ctx.stroke();
        }
    }
    ctx.restore();
}
// 地上：毒跡、煙團、空斗篷（怪和刺客畫在它們上面）
function drawRogueGround(ctx) {
    const r = rogueState(), R = smokeRadius();
    drawTrail(ctx);
    for (const s of r.smokes) if (inView(s)) drawSmokeCloud(ctx, s, R, 1);
    for (const d of r.decoys) if (inView(d.pos)) drawDecoy(ctx, d);
}
// 殘影：刺客的身影留在原地，腳下一圈紫光、身上往上飄紫煙，慢慢淡掉（追丟的怪在砍它）
function drawAfterimage(ctx, a) {
    const p = gameState.player, k = Math.max(0, Math.min(1, a.life / AFTERIMAGE_FADE)), w = p.imageWidth, h = p.imageHeight;
    ctx.save();
    ctx.globalAlpha = 0.6 * k;
    ctx.drawImage(getGlowSprite(STEALTH_DARK), a.pos.x - w * 0.8, a.pos.y - h * 0.2, w * 1.6, h * 0.8);
    ctx.globalAlpha = 0.45 * k;
    ctx.drawImage(getGlowSprite(STEALTH_COLOR), a.pos.x - w * 0.6, a.pos.y - h * 0.6, w * 1.2, h * 1.2);
    // 身影一閃一閃（像訊號不穩），每閃一次往旁邊偏一點
    const flick = 0.85 + 0.15 * Math.sin(worldTime * 18), jitter = Math.sin(worldTime * 23) * 1.5;
    ctx.globalAlpha = AFTERIMAGE_ALPHA * k * flick;
    ctx.drawImage(getSprite(p.image, w, h, AFTERIMAGE_TINT, AFTERIMAGE_TINT_STRENGTH, a.face < 0), a.pos.x - w / 2 + jitter, a.pos.y - h / 2, w, h);
    // 身上往上飄、往外散的紫煙（每縷錯開時間）
    ctx.fillStyle = STEALTH_COLOR;
    for (let i = 0; i < 5; i++) {
        const ph = (worldTime * 0.9 + i / 5) % 1;
        ctx.globalAlpha = k * 0.55 * (1 - ph);
        ctx.beginPath(); ctx.arc(a.pos.x + Math.sin(i * 2.4 + worldTime) * w * 0.25, a.pos.y + h * 0.2 - ph * h * 0.8, 3 + ph * 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}
// 追丟的怪頭上：淡紫色問號，深色描邊，上下浮動
function drawLostMark(ctx, m) {
    const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.55 - 6 + Math.sin(worldTime * 6 + m.pos.x) * LOST_MARK_BOB;
    ctx.font = `900 ${LOST_MARK_SIZE}px ${CANVAS_FONT_FAMILY}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 5; ctx.strokeStyle = TEXT_OUTLINE;
    ctx.strokeText('?', x, y);
    ctx.fillStyle = STEALTH_COLOR;
    ctx.fillText('?', x, y);
}
// 迷煙：煙裡的怪眼前蒙著一縷飄動的灰煙（看不清 → 多挨傷害）
const BLIND_BAND = { color: '#CFD8DC', edge: '#546E7A', waves: 2, amp: 2.5 };
function drawSmokeBlind(ctx, m) {
    const w = (m.imageWidth || 30) * 0.42, y = m.pos.y - (m.imageHeight || 30) * 0.22, x0 = m.pos.x - w, ph = worldTime * 4 + (m.pos.x % 7);
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
        const t = i / 12, px = x0 + t * w * 2, py = y + Math.sin(ph + t * Math.PI * 2 * BLIND_BAND.waves) * BLIND_BAND.amp;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = BLIND_BAND.edge; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = BLIND_BAND.color; ctx.lineWidth = 3.5; ctx.stroke();
}
function drawRogueWorld(ctx) {
    const r = rogueState(), R = smokeRadius();
    for (const s of r.smokes) if (inView(s)) drawSmokeCloud(ctx, s, R, SMOKE_HAZE, true);
    if (bl('smokeBlind') && r.smokes.length) {
        ctx.save(); ctx.lineCap = 'round'; ctx.globalAlpha = 0.9;
        for (const m of gameState.monsters) if (m.isAlive && inView(m.pos) && smokeAt(m.pos)) drawSmokeBlind(ctx, m);
        ctx.restore();
    }
    ctx.save();
    for (const w of r.wisps) if (inView(w)) drawWisp(ctx, w);
    ctx.restore();
    for (const b of r.bound) if (inView(b.m.pos)) drawBind(ctx, b);
    // 目標頭上的金色準星
    for (const t of r.targets) {
        if (!t.isAlive || !inView(t.pos)) continue;
        const RR = Math.max(16, t.imageWidth * 0.45), a = worldTime * 2;
        ctx.save();
        ctx.strokeStyle = ROGUE_MARK_COLOR; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(t.pos.x, t.pos.y, RR, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 4; i++) {
            const b = a + i * Math.PI / 2;
            ctx.beginPath(); ctx.moveTo(t.pos.x + Math.cos(b) * (RR - 6), t.pos.y + Math.sin(b) * (RR - 6)); ctx.lineTo(t.pos.x + Math.cos(b) * (RR + 6), t.pos.y + Math.sin(b) * (RR + 6)); ctx.stroke();
        }
        ctx.restore();
    }
    // 中毒的怪：身上一層綠光（層數越多越濃），頭上一串往上飄的毒泡（層數越多越多顆）；腐蝕中的往下滴毒
    const glow = getGlowSprite(POISON_GREEN), corrode = rareLv('venomschool') >= 1;
    for (const m of r.poisoned) {
        if (!m.isAlive || !(m.poisonStacks > 0) || !inView(m.pos)) continue;
        const g = m.imageWidth * POISON_GLOW_SIZE;
        ctx.globalAlpha = Math.min(POISON_GLOW_MAX, POISON_GLOW_BASE + POISON_GLOW_PER_STACK * m.poisonStacks);
        ctx.drawImage(glow, m.pos.x - g / 2, m.pos.y - g / 2, g, g);
        const top = m.pos.y - m.imageHeight * 0.45, n = Math.min(POISON_BUBBLES, m.poisonStacks);
        ctx.fillStyle = POISON_BUBBLE;
        ctx.strokeStyle = POISON_BUBBLE_EDGE;
        ctx.lineWidth = 1.5;
        for (let i = 0; i < n; i++) {
            const ph = (worldTime * POISON_BUBBLE_SPEED + i / n + (m.pos.x % 1)) % 1;
            ctx.globalAlpha = 1 - ph * 0.8;
            ctx.beginPath(); ctx.arc(m.pos.x + (i - (n - 1) / 2) * 7, top - ph * POISON_BUBBLE_RISE, 3 + ph * 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (corrode && onTrail(m)) drawCorrode(ctx, m);
    }
    ctx.globalAlpha = 1;
    for (const a of r.afterimages) if (inView(a.pos)) drawAfterimage(ctx, a);
    for (const l of r.lost) if (inView(l.m.pos)) drawLostMark(ctx, l.m);
    for (const m of gameState.turned) if (m.isAlive && m.turnKind === 'mad' && inView(m.pos)) drawMadness(ctx, m);
    // 影子：追獵衝刺時身後一串紫影；千面拿到伏擊時頭上一把小金匕首
    const amb = getIconImage('ambush');
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof ShadowClone) || !inView(s.pos)) continue;
        s.trail.forEach((q, i) => {
            ctx.globalAlpha = 0.12 + 0.1 * i;
            ctx.drawImage(getGlowSprite('#7E57C2'), q.x - 14, q.y - 20, 28, 28);
        });
        ctx.globalAlpha = 1;
        if (s.ambush && amb) ctx.drawImage(amb, s.pos.x - 8, s.pos.y - s.imageHeight * 0.5 - 18, 16, 16);
    }
    // 直線飛的刀
    for (const k of r.flyKnives) if (inView(k)) drawShaped(k.sprite, k.x, k.y, Math.atan2(k.vy, k.vx), k.seed);
}
// 目標在畫面外時，邊緣一個金箭頭指著牠
function drawTargetPointers(ctx) {
    const r = rogueState(), W = view.cssW, H = view.cssH, z = view.zoom, pad = 30;
    for (const t of r.targets) {
        if (!t.isAlive || inView(t.pos)) continue;
        const sx = (t.pos.x - camera.x) * z, sy = (t.pos.y - camera.y) * z;
        const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
        const k = Math.min((W / 2 - pad) / Math.abs(dx || 1), (H / 2 - pad) / Math.abs(dy || 1));
        const x = cx + dx * k, y = cy + dy * k, a = Math.atan2(dy, dx);
        ctx.save();
        ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = ROGUE_MARK_COLOR; ctx.strokeStyle = '#1b1424'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -9); ctx.lineTo(-4, 0); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
