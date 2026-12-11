// 戰士 · 鐵血軍團長（規劃見 docs/characters.md 第 2 節）
// 跟亡靈法師「人海、大軍散開圍上去」相反：少數精兵排成陣型跟著戰士、陣型面向移動方向、轉向慢，
// 從背後與側翼挨打的士兵傷害加倍；士兵各自累積擊殺升老兵，陣亡就沒了；戰士本人站在陣型中央揮大劍。
// 成長全看卡片（同亡靈法師）：主角升級不加任何數值，盾牆、長槍、弩陣的卡帶兵，狂戰的卡練主角自己。
// 四個流派＝四種走位：盾牆站定縮成龜甲、長槍迎上去推進、弩陣邊退邊射、狂戰衝進怪堆。
// 典故：羅馬軍團的龜甲陣（testudo）、先擲標槍再衝鋒、鷹旗；斯巴達三百壯士；維京狂戰士。

import { getIconImage } from './icons.js';
import { CLASSES } from './registry.js';
import { frameNo, gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { ambientEffectCap, particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { TARGET_SEARCH_FRAMES, monsterGrid, summonGrid, touchesBand, touchesBlob, touchesSector, wavyEdge } from './spatial.js';
import { drawImageAt, inView, spriteOnce } from './view.js';
import { distanceSq, formatNumberK, leadPoint, randomInRange } from './util.js';
import { CONFIG, clearedText, stageOf } from './config.js';
import { getSurvivedWaves } from './hud.js';
import { FALL_SHOT, FallingShotEffect, afterDelay, ringReach } from './skills.js';
import { BossMonster, dangerExit } from './bosses.js';
import { DOT_TICK, afflictMonster } from './monsters.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped, traceBlob } from './projectiles.js';
import { STRAGGLER_SEARCH_RADIUS, SUMMON_TELEPORT_DIST, SummonUnit } from './units.js';
import { onSummonDeath } from './corpse.js';
import { addWorldFx } from './worldfx.js';
import { RELIC_TYPES, introduceOnce } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, classDef, getMoveVector, getProjectileFromPool } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, schoolLearned, schoolPoints, secText, stepUp, timesText } from './blessings.js';
import { META_SUMMON_HP, classMeta, heroStrike, stats } from './meta.js';
import { TimedEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';
import { drawCaltropAt } from './elf.js';

// 鐵甲（狂戰的卡）：每張受傷 -per；被打中時身體泛 flash 秒鋼色（tint、strength）、迸 sparks 顆火星。
// 換掉的嗜血是砍殺回血，0.12（三張 -36%，跟以前天生的一樣）時狂戰局外點滿專心 3/10、全倒在最後一隻首領；0.16 → 8/10
// per 0.12：4 張 -48%，跟原本 3 張 × 16% 一樣；照 16% 算 4 張就是 -64%，狂怒再 ×0.4 幾乎打不痛
const IRON_HIDE = { per: 0.12, flash: 0.25, tint: '#90A4AE', strength: 0.75, spark: '#FFE082', sparks: 5 };
const WARRIOR = {
    // 站最前線、波與波之間不回血：血要比躲在大軍後面的法師（50）厚得多
    baseHealth: 120,
    moveSpeed: 100,
    // 大劍橫掃：每 swingInterval 秒砍一次面向前方 swingArc 弧度內、swingRange 內的所有怪。
    // 傷害不跟著波數長，只靠狂戰的卡（見 swordDamage）
    swingInterval: 0.7, swingRange: 52, swingArc: Math.PI * 1.1, swingDamage: 38,
    // 大劍每砍死一隻回最大血量的 killHeal，一刀最多 killHealMax
    killHeal: 0.025, killHealMax: 0.07,
    // 陣型每秒最多轉多少弧度：轉向慢，從背後殺來的怪要先「轉過去」才擋得住
    turnRate: 2.2,
    // 從背後（相對陣型面向）打到士兵的傷害倍率
    flankMult: 2,
    // 陣型：每排幾人、排距、人距；盾兵、長槍排在戰士前方 frontDist 起，弩手、退下來休息的盾兵排在戰士後方 rearDist 起
    rowSize: 6, rowGap: 17, colGap: 19, frontDist: 40, rearDist: 22,
    // 士兵離自己的位置超過這麼遠才去追怪（近戰）；離位置太遠時加速歸隊
    engageRadius: 75, regroupDist: 110, regroupMult: 2.4, marchMult: 1.3,
    // 盾兵血量低於 rotateBelow 退到最後一排、每秒回 rotateRegen，回到 rotateBackAbove 再上前（三線輪替）
    rotateBelow: 0.4, rotateBackAbove: 0.85, rotateRegen: 0.06,
    // 老兵：累計擊殺到這些數字各升一星（老兵、精銳、百戰），每星血量與攻擊 +vetBonus
    vetKills: [8, 25, 60], vetBonus: 0.3, vetNames: ['老兵', '精銳', '百戰'],
    // 狂怒（狂戰的招式卡）：失去 1% 血量 +ragePerHp、大劍每砍中一隻 +ragePerHit、士兵陣亡 +ragePerFallen；滿了自動狂怒
    rageMax: 100, ragePerHp: 2.2, ragePerHit: 1, ragePerFallen: 6,
    berserkTime: 10, exhaustTime: 3,
    berserkSwingRate: 2, berserkTaken: 0.4, berserkSpeed: 1.15, berserkRange: 1.25,
    exhaustSpeed: 0.5, exhaustSwingRate: 0.5,
    // 大招「標槍齊射」：全軍朝最近的怪擲出標槍（長條範圍），傷害 =（大劍＋場上每個士兵的攻擊）× share：
    // 兵越多、越老練、卡疊越多就越痛，不跟著波數長。之後全軍衝鋒 chargeTime 秒
    javelin: { cooldown: 20, length: 290, width: 90, back: 20, share: 1.2, chargeTime: 3, chargeSpeed: 1.6, flight: 0.3 },
    // 盾牆：血彈離盾兵這麼近就被擋下，盾兵吃最大血量的 boltBlockCost
    boltBlockRadius: 16, boltBlockCost: 0.06,
    // 盾兵的嘲諷：身邊這麼近的怪改打盾兵（不撲向戰士）
    tauntRadius: 65, tauntTime: 1.2, tauntEvery: 0.5,
};

OPTIONAL_ART.warrior = 'warrior.webp';
OPTIONAL_ART.soldier_shield = 'soldier_shield.webp';
OPTIONAL_ART.soldier_spear = 'soldier_spear.webp';
OPTIONAL_ART.soldier_crossbow = 'soldier_crossbow.webp';

// 士兵的設定：欄位跟骷髏一樣（SummonUnit 會讀 wander*、targetSearchRadius 這些），rank 決定排在陣型第幾段。
// 成長全看卡片：士兵不跟著主角升級（level 一直是 0），拿那派的卡只多兵、不變壯，變強靠祝福的效果與老兵星星
const SOLDIER_COMMON = {
    radius: 11, imgScaleMultiplier: 3.2, moveSpeed: 85, upgradeBonus: 0,
    targetSearchRadius: 150, returnDistance: 30, avoidanceRadius: 14, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 0, wanderSpeedFactor: 0, wanderIntervalMin: 99, wanderIntervalMax: 99,
};
CONFIG.shieldman = {
    ...SOLDIER_COMMON, type: 'Shieldman', rank: 0, imageName: 'soldier_shield', color: '#90A4AE',
    baseHealth: 160, baseAttack: 10, attackRange: 26, attackSpeed: 0.9,
};
CONFIG.spearman = {
    ...SOLDIER_COMMON, type: 'Spearman', rank: 1, imageName: 'soldier_spear', color: '#B0BEC5',
    // 長槍越過盾牌刺：攻擊距離長；對大型怪（首領、體型大的、會飛的）傷害 ×bigMult
    baseHealth: 130, baseAttack: 20, attackRange: 46, attackSpeed: 0.9, bigMult: 2.5, bigRadius: 16,
};
CONFIG.crossbowman = {
    ...SOLDIER_COMMON, type: 'Crossbowman', rank: 2, imageName: 'soldier_crossbow', color: '#A1887F',
    baseHealth: 45, baseAttack: 22, attackRange: 200, attackSpeed: 0.5,
    projectileColor: '#D7CCC8', boltStyle: 'crossbowBolt', projectileSpeed: 420, projectileRadius: 3,
};
// 我方飛彈、特效不用紅（紅色是警示色，見專案 CLAUDE.md）：軍團藍金、狂怒金黃
const LEGION_BLUE = '#1E88E5', LEGION_GOLD = '#FFE082', CHARGE_ORANGE = '#FFAB40', STEEL_LIGHT = '#ECEFF1', STEEL_MID = '#B0BEC5', STEEL_DARK = '#78909C';
const WOOD = '#8D6E63', WOOD_DARK = '#5D4037', BRASS = '#FFCA28';
const BERSERK_COLOR = '#FFD600';

// 弩箭：短而粗的木桿、方錐鐵頭、軍團藍尾羽，永遠朝飛行方向
SHAPE_SPRITES.crossbowBolt = {
    len: 20, wid: 7, spin: 0, streak: 14,
    draw(g) {
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = LEGION_BLUE;
        g.beginPath(); g.moveTo(-9.5, -0.8); g.lineTo(-6, -0.8); g.lineTo(-8.5, -3.2); g.lineTo(-10.5, -3.2); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(-9.5, 0.8); g.lineTo(-6, 0.8); g.lineTo(-8.5, 3.2); g.lineTo(-10.5, 3.2); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = WOOD;
        g.beginPath(); g.rect(-9.5, -1.2, 15, 2.4); g.fill(); g.stroke();
        g.fillStyle = STEEL_MID;
        g.beginPath(); g.moveTo(5, -2.4); g.lineTo(10.5, 0); g.lineTo(5, 2.4); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = STEEL_LIGHT; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(5.8, -1); g.lineTo(9, 0); g.stroke();
    },
};
// 火矢：弩箭點燃打中的怪，燒幾秒（第一層），之後每層多幾秒；每秒燒那支弩手攻擊的幾成。火是火焰橘（我方不用紅）
// 火矢：每支箭各燒各的（afflictMonster 的 stack）。只燒一份、多中只是重新計時的話，一直被射的首領身上「多燒 1 秒」的五張卡全是空的
const FIRE_ARROW = { time: 2, dps: 0.4, look: { fill: '#FFA726', core: '#FFF3C4' } };
// 火矢：同一支弩箭，鐵頭後面綁著一團燒著的油布，火舌往後拖、身後的速度線是橘的
SHAPE_SPRITES.fireBolt = {
    len: 22, wid: 9, spin: 0, streak: 16, streakColor: FIRE_ARROW.look.fill, glow: FIRE_ARROW.look.fill,
    draw(g) {
        SHAPE_SPRITES.crossbowBolt.draw(g);
        g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = FIRE_ARROW.look.fill;
        g.beginPath(); g.moveTo(6, -3.2); g.quadraticCurveTo(0, -4.6, -6, -1.8); g.quadraticCurveTo(-1, -1, -3, 0); g.quadraticCurveTo(-1, 1, -6, 1.8); g.quadraticCurveTo(0, 4.6, 6, 3.2); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = FIRE_ARROW.look.core;
        g.beginPath(); g.moveTo(5, -1.6); g.quadraticCurveTo(1, -2, -2, 0); g.quadraticCurveTo(1, 2, 5, 1.6); g.closePath(); g.fill();
    },
};
// 燕尾箭裂出來的小箭：同樣的弩箭（或火矢）縮成七成
const SPLIT_BOLT_SCALE = 0.7;
SHAPE_SPRITES.splitBolt = { len: 20 * SPLIT_BOLT_SCALE, wid: 7 * SPLIT_BOLT_SCALE, spin: 0, streak: 10, draw: g => { g.scale(SPLIT_BOLT_SCALE, SPLIT_BOLT_SCALE); SHAPE_SPRITES.crossbowBolt.draw(g); } };
SHAPE_SPRITES.splitFireBolt = { len: 22 * SPLIT_BOLT_SCALE, wid: 9 * SPLIT_BOLT_SCALE, spin: 0, streak: 11, streakColor: FIRE_ARROW.look.fill, glow: FIRE_ARROW.look.fill, draw: g => { g.scale(SPLIT_BOLT_SCALE, SPLIT_BOLT_SCALE); SHAPE_SPRITES.fireBolt.draw(g); } };
// 雙流派「怒射」：狂怒時的弩箭拖著金黃的光、一路穿過去
SHAPE_SPRITES.furyBolt = { len: 24, wid: 8, spin: 0, streak: 26, streakColor: BERSERK_COLOR, glow: CHARGE_ORANGE, draw: g => { g.scale(1.2, 1.2); SHAPE_SPRITES.crossbowBolt.draw(g); } };
// 標槍：細長木桿、葉形鐵槍頭、槍頭下綁一截軍團藍布
SHAPE_SPRITES.javelin = {
    len: 36, wid: 7, spin: 0, streak: 0,
    draw(g) {
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#6D4C41';
        g.beginPath(); g.rect(-17, -1, 26, 2); g.fill(); g.stroke();
        g.fillStyle = LEGION_BLUE;
        g.beginPath(); g.moveTo(7, -1); g.lineTo(3, -3.2); g.lineTo(4, 0); g.lineTo(3, 3.2); g.lineTo(7, 1); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#CFD8DC';
        g.beginPath(); g.moveTo(8.5, 0); g.quadraticCurveTo(12, -3, 17.5, 0); g.quadraticCurveTo(12, 3, 8.5, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(10, -0.6); g.lineTo(15.5, -0.3); g.stroke();
    },
};
// 長槍兵手上那支長槍（刺擊、槍林、方陣突擊都畫這支）：比標槍長，銅箍、寬葉槍頭、槍頭中間一道脊
SHAPE_SPRITES.longSpear = {
    len: 50, wid: 8, spin: 0, streak: 0,
    draw(g) {
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = WOOD;
        g.beginPath(); g.rect(-25, -1.3, 38, 2.6); g.fill(); g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(-23, -0.6); g.lineTo(11, -0.6); g.stroke();
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = BRASS;
        g.beginPath(); g.rect(11, -2.2, 3.5, 4.4); g.fill(); g.stroke();
        g.fillStyle = '#CFD8DC';
        g.beginPath(); g.moveTo(14, 0); g.bezierCurveTo(17, -4.2, 21, -3.6, 25, 0); g.bezierCurveTo(21, 3.6, 17, 4.2, 14, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = STEEL_DARK; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(15.5, 0); g.lineTo(23, 0); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(16.5, -1.3); g.quadraticCurveTo(19, -2.2, 21.5, -1.2); g.stroke();
    },
};
// 巨弩的箭：一支粗大的攻城弩矢，三角鐵頭、木桿上兩道鐵箍、三片藍色硬尾翼
SHAPE_SPRITES.ballistaBolt = {
    len: 52, wid: 14, spin: 0, streak: 40, streakColor: LEGION_GOLD,
    draw(g) {
        g.lineWidth = 1.8; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = LEGION_BLUE;
        g.beginPath(); g.moveTo(-26, -1.5); g.lineTo(-15, -1.5); g.lineTo(-20, -6.5); g.lineTo(-26, -6.5); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(-26, 1.5); g.lineTo(-15, 1.5); g.lineTo(-20, 6.5); g.lineTo(-26, 6.5); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#6D4C41';
        g.beginPath(); g.rect(-26, -2.4, 40, 4.8); g.fill(); g.stroke();
        g.fillStyle = STEEL_MID;
        for (const x of [-12, 4]) { g.beginPath(); g.rect(x, -3, 3, 6); g.fill(); g.stroke(); }
        g.fillStyle = '#CFD8DC';
        g.beginPath(); g.moveTo(13, -6.5); g.lineTo(26, 0); g.lineTo(13, 6.5); g.lineTo(15.5, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(16, -2.5); g.lineTo(23, -0.6); g.stroke();
    },
};
// 反射盾彈回去的血彈：被盾面轉成金色、外圈一道鋼環（不再是要躲的紅色）
SHAPE_SPRITES.reflectBolt = {
    len: 18, wid: 12, spin: 0, streak: 22, streakColor: LEGION_GOLD, glow: LEGION_GOLD,
    draw(g) {
        g.lineWidth = 1.8; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = BRASS;
        g.beginPath(); g.moveTo(9, 0); g.bezierCurveTo(6, -6, -6, -6, -9, 0); g.bezierCurveTo(-6, 6, 6, 6, 9, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = STEEL_LIGHT; g.lineWidth = 1.4;
        g.beginPath(); g.arc(1, 0, 3.4, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#FFFDE7';
        g.beginPath(); g.arc(1, 0, 1.6, 0, Math.PI * 2); g.fill();
    },
};

const SPEAR_PIERCE_RADIUS = 28;

// ---------- 盾牆：站定 ----------
// 盾擊：每 every 秒（之後每層 ×(1 - everyStep)）盾兵用盾撞面前的怪，傷害 = 攻擊 × mult、撞退、暈 stun 秒（首領不吃控制）
const BASH = { every: 3, everyStep: 0.15, reach: 16, mult: 3, knock: 300, stun: 0.6 };
// 格擋：第一層每 base 秒擋一次，之後每層快 per 秒
// per 0.75：4 張時每 1.75 秒格擋一次，跟原本 3 張 × 1 秒（每 2 秒）差不多；照 1 秒算 4 張就是每秒擋一次
const BLOCK = { base: 4, per: 0.5 };
// 擲盾：主角站定時，每個盾兵每 every 秒把腰間的小圓盾直直擲向 range（每張多 rangePer）內最近的怪，飛到那裡再直直飛回盾兵手上；
// 走動時不擲（間隔照算，一停下來整排一起擲）：盾牆的走法是站定（docs/balance.md 第七節第 20 條）。擲的是小圓盾，手上的大方盾照樣舉著格擋。
// 去程、回程碰到的怪各挨一次 盾兵攻擊 × share（比例固定、升級只加多遠，balance.md 第 4 條）。hit：轉著的小圓盾（drawBuckler）的半徑，畫的就是打的
// 盾從盾兵手上的高度擲出、飛回同一個高度（腳底往上 SHIELD_HAND_LIFT）
const SHIELD_HAND_LIFT = 4;
const SHIELD_THROW = { every: 2, range: 150, rangePer: 40, share: 1.2, speed: 460, hit: 12, spin: 14, trail: 6, trailAlpha: 0.3 };
function shieldThrowRange() { return SHIELD_THROW.range + SHIELD_THROW.rangePer * Math.max(0, bl('shieldThrow') - 1); }
// 盾刃：盾兵每一下之後順著盾緣橫掃，打到面前 arc 弧度（每張多 arcPer）、離盾兵 reach 內的每一隻怪，含打中的那隻（各吃那一下的 share）
// share：橫掃到的每一隻（含打中的那隻，單挑首領時才不是空卡）吃那一下的幾成
// 盾刃：reach 是新月刃外弧的半徑（正圓、圓心比盾兵腳下高 lift），刃掃過的扇形碰到的怪都挨
const SHIELD_EDGE = { arc: 1.2, arcPer: 0.5, reach: 34, time: 0.2, share: 0.8, lift: 4 };
function shieldEdgeArc() { return SHIELD_EDGE.arc + SHIELD_EDGE.arcPer * Math.max(0, bl('shieldEdge') - 1); }
function berserkDuration() { return WARRIOR.berserkTime; }
// 護主：戰士身邊 reach 內的盾兵替他擋下一擊，每個盾兵每 every 秒一次（每多一張少 everyPer 秒）。
// 盾牆原本只護盾兵自己：局外點滿專心盾牆 10 局 4 局在第 19～24 波被繞過盾牆的史萊姆、腐屍連打幾下打死（一下一到四成血）。換掉「挑釁」（嘲諷範圍，純加數字）
// everyPer 1.1：5 張時每 2.6 秒，跟原本 4 張 × 1.5（每 2.5 秒）差不多；照 1.5 算 5 張就是每個盾兵每秒擋一下，主角一直安全（第 14 條）
const GUARD = { reach: 90, every: 7, everyPer: 1 };
function guardEvery() { return GUARD.every - blessVal('wallGuard'); }
// 盾飛到主角面前多遠、特效幾秒
const GUARD_FX = { off: 20, time: 0.42, streak: 0.4 };
// 龜甲陣：受傷打折、盾兵圍成一圈的半徑（人多就撐大一點）、戰士每秒回多少血
const TURTLE = { taken: 0.5, ringR: 28, ringPer: 2, regen: 0.02 };
// 並肩（卡）：戰士身邊 radius 內每一個長槍兵，戰士和那一圈裡的長槍兵受傷都再少「卡的總值」（乘上去，方陣裡的人互相掩護）。長槍兵的數量跟著長槍方陣的卡長，
// 專心的十幾支槍圍著受傷只剩三成上下，亂拿幾張的只少一點（每支 ×0.93：專心 6/8、亂選 1/12；×0.96 時專心 2/8）。長槍方陣是唯一一派戰士本人沒有保命手段的（盾牆有龜甲、弩陣在射程外、狂戰有狂怒），
// 長槍兵自己頂在最前面又最先死光；沒有這張時點滿專心 2/8，多半兵先死光、戰士再被雜兵打死。身邊畫出一圈朝外的槍尖，最多畫 drawn 支
const PHALANX_COVER = { radius: 100, drawn: 10, ringR: 24, len: 13, introAt: 4 };
// 鷹旗：戰士身邊多遠的士兵受致命傷時撐住、留幾成血
const AQUILA = { radius: 140, hp: 0.3 };
// 反射盾：彈回去的血彈傷害是擋下它的盾兵攻擊的幾倍、飛多快多遠、貫穿的寬度
const REFLECT = { mult: 5, speed: 520, range: 380, width: 12 };

// ---------- 長槍方陣：推進 ----------
// 拒馬：長槍兵每刺中 every 下，在刺中的地方插一座拒馬（一根橫木、上面交叉釘著削尖的木樁），橫擋在刺的方向上，留 life 秒。
// 碰到的怪（飛的不算）每 tick 秒挨一下，每秒是插下它的那個長槍兵攻擊的 dps 倍（每張多 dpsPer）。首領撞上照樣挨（第 16 條）
// len：橫木多長；half：碰到要多近（離橫木的距離）；pop：插下去的那一下多快；fade：最後淡掉的那段
const BRACE = { every: 5, life: 5, dps: 0.8, dpsPer: 0.4, tick: 0.25, len: 38, half: 8, pop: 0.15, fade: 0.5 };
function braceDps() { return BRACE.dps + BRACE.dpsPer * Math.max(0, bl('spearBrace') - 1); }
// 投槍：第一層每 every 秒、之後每層 ×(1 - everyStep)，朝刺不到、range 內最近的怪擲一根短槍（攻擊 × mult）
// 三種兵看到首領的預警就退到圈外多 DODGE_MARGIN 的地方
const DODGE_MARGIN = 12;
const THROW = { every: 4, everyStep: 0.2, range: 200, mult: 2, speed: 420, arc: 24 };
// 槍林（稀有）：每 every 秒陣型前方整排刺出 length 遠，傷害 = 長槍兵平均攻擊 × mult；flight：槍尖刺到最遠要幾秒
const SPEAR_WALL = { every: 2, length: 70, mult: 1.5, flight: 0.12 };
// 方陣突擊（傳說）：往前走時每 every 秒，長槍兵一起往前衝 time 秒（速度 speed），撞到的怪挨攻擊 × mult、被撞飛
const ASSAULT = { every: 4, time: 0.32, speed: 360, mult: 2.5, knock: 260, hitPad: 12, reach: 170 };
// 三百壯士（傳說）：每個士兵畫大幾倍
const SPARTAN_SCALE = 1.3;

// ---------- 弩陣：邊退邊射 ----------
// 瀝青箭：弩手的箭每打中 every 支，打中的地方碎開一灘瀝青（半徑 radius，每張多 radiusPer），留 life 秒；
// 踩在裡面的怪（飛的不算）變慢 slow，每 tick 秒重上一次。首領照 bosses.js 的 slowResist 減半（第 15 條），單挑首領照樣把牠拖慢（第 16 條）
const TAR_BOLT = { every: 4, radius: 26, radiusPer: 8, life: 4, slow: 0.45, tick: 0.25, spread: 0.15, fade: 0.6 };
function tarRadius() { return TAR_BOLT.radius + TAR_BOLT.radiusPer * Math.max(0, bl('tarBolt') - 1); }
// 爆裂箭：弩箭打中時在那隻怪身上炸開，半徑 radius（每張多 radiusPer）內的怪（連被打的那隻）挨弩手攻擊的 share。
// 連被打的那隻一起算：只炸旁邊的話，單挑首領時這張卡是空的（第 16 條）
const BLAST_BOLT = { radius: 28, radiusPer: 10, share: 0.4 };
function blastRadius() { return BLAST_BOLT.radius + BLAST_BOLT.radiusPer * Math.max(0, bl('blastBolt') - 1); }
function fireArrowTime() { return FIRE_ARROW.time + Math.max(0, bl('fireArrow') - 1) * BLESSINGS.fireArrow.per; }
// 游擊：你走動時，弩手的箭每射中 every 支，你回 heal 的血（每張多 healPer）。邊退邊射才回，站著不回；單挑首領照樣射中（第 16 條）
const SKIRMISH = { every: 20, heal: 0.01, healPer: 0.005 };
// 卡面寫成「每射中 SKIRMISH_TEXT_SHOTS 支回幾 %」：每 20 支多回 0.5% 是小數，卡面不寫小數
const SKIRMISH_TEXT_SHOTS = 40;
const skirmishText = (heal) => pct(heal * SKIRMISH_TEXT_SHOTS / SKIRMISH.every);
function skirmishHeal() { return SKIRMISH.heal + SKIRMISH.healPer * Math.max(0, bl('skirmish') - 1); }
// 箭雨（稀有）：每 every 秒射程內最密的一群（radius）被所有弩手齊射，每支 = 弩手攻擊總和 × share
const ARROW_RAIN = { every: 6, radius: 70, range: 280, share: 0.6, drops: 14, stagger: 0.15 };
// 燕尾箭（傳說）：弩箭打中後裂成 count 支小箭，射向 range 內最近的幾隻別的怪，每支是那名弩手攻擊的 share 倍；裂出來的不再裂
const SWALLOW_TAIL = { count: 3, range: 150, share: 0.6 };
// 巨弩（傳說）：陣型後方一台巨弩，每 every 秒射出一支巨箭，傷害 = 弩手（有幾張卡就多強）攻擊 × mult，貫穿整條線
// back：擺在陣型最後一排弩手後面，不疊在主角身上
const BALLISTA = { every: 5, mult: 6, length: 560, width: 16, speed: 760, back: 72, aimCandidates: 12, recoil: 0.35 };
// 怒射（雙流派）：狂怒時弩箭貫穿，飛到射程的幾倍
const FURY_BOLT = { width: 8, reach: 1.15 }, FURY_BOLT_SPEED = 1.3;

// ---------- 狂戰：衝進怪堆 ----------
// 重劈：每第 every 刀，傷害 × mult（之後每層 +multPer），把怪劈退。狂戰的核心傷害：大劍不跟著卡長，打不打得動看這張
const HEAVY_CHOP = { every: 3, mult: 3, multPer: 4.5, knock: 280 };
// 劍痕：狂怒中大劍砍中的怪（砍死的也算，劍痕留在倒下的地方）身上留一道劍痕，delay 秒後炸開，radius（之後每張 +radiusPer）內每一隻
// 挨大劍一刀基本傷害的 share。同一隻身上的劍痕炸開之前不會再疊一道。
// 不做身邊一圈（狂怒本身就是大劍整圈砍）、主角往外一條線（標槍）：第 5 條看的是「同一個形狀、從同一種東西發出來」。
// 從基本劍傷算、不跟哪一刀走：重劈、巨人之血不會再乘一次；炸的是一圈，不是被砍那一下多打幾成（第 4 條）。單挑首領時劍痕刻在首領身上（第 16 條）
// 外觀：劍痕是兩道交叉的彎刀口（像大劍來回砍出的 X，中間寬兩頭尖、深色描邊、橘色刀口裡一道亮芯），長度跟著怪的身體（body 倍半徑，最短 size），
// 快炸時亮芯越來越粗、越來越白（swell）；炸開時兩道刀口沿原方向劈長成兩道劍光（半長到範圍的 flashLen 倍、不超出光環）、碎光往外噴，一圈光環長到 radius
// gashWidth、gashBend：刀口最寬處、彎的幅度是半長的幾倍；core：亮芯線寬（快炸時 ×(1+swell×2)）；coreLen：亮芯畫到半長的幾倍（兩頭留尖）；
// hotAt：倒數過了這個比例，亮芯從橘轉白
const RAGE_SCAR = { delay: 1, radius: 50, radiusPer: 10, share: 0.35, size: 10, body: 0.9, swell: 0.5, blast: 0.35, flashLen: 0.95,
    gashWidth: 0.16, gashBend: 0.18, core: 1.2, gashLine: 1.6, coreLen: 0.8, hotAt: 0.5, shards: 8, outline: 4.5, line: 2.2, ringFrom: 0.4, glow: '#FFE0B2' };
function rageScarRadius() { return RAGE_SCAR.radius + RAGE_SCAR.radiusPer * Math.max(0, bl('rageScar') - 1); }
const CHAIN_CUT_DELAY = 0.1;
// 巨人之血（傳說）：狂怒時身體大幾倍、大劍範圍幾倍
const GIANT = { scale: 1.45, range: 1.6 };
const UNBREAKABLE_TEXT_EVERY = 0.6;
// 盾震（盾牆）：盾兵挨打時（被格擋下來的那一下也算）用盾往外一震，半徑內的怪挨盾兵攻擊的 mult 倍、被震開；每個盾兵每 every 秒最多一次（卡上寫著）。
// 升級只加範圍：首領打盾兵時一下的傷害固定，不跟著張數長（第 4 條）；首領不吃擊退（跳免疫），照樣挨那一下（第 15、16 條）
// mult 10：盾牆一派拿不滿，沒有餘下的升級去拿弩陣補火力，打首領、清怪海的火力要從這張來。
// 2 倍時拿不拿都一樣（同種子盾牆 7/16、禁掉也 7/16），10 倍時 15/16（轉成 30 張前 13/16，那時是拿滿 20 張再去拿弩陣）
const SHIELD_QUAKE = { every: 2, radius: 34, radiusPer: 8, mult: 10, knock: 240 };
function shieldQuakeRadius() { return SHIELD_QUAKE.radius + SHIELD_QUAKE.radiusPer * Math.max(0, bl('shieldQuake') - 1); }
// 捅飛（長槍方陣）：每個長槍兵每刺中 every 下，把那隻怪往刺的方向捅飛（knock），delay 秒後在牠落下的地方撞傷一圈（長槍兵攻擊的 mult 倍）。
// 首領捅不動（跳免疫），撞在牠身上那一圈照樣有；升級只加範圍
const SPEAR_RAM = { every: 5, knock: 420, delay: 0.32, radius: 30, radiusPer: 8, mult: 2 };
function spearRamRadius() { return SPEAR_RAM.radius + SPEAR_RAM.radiusPer * Math.max(0, bl('spearRam') - 1); }
// 鐵蒺藜（弩陣）：你走動時，每 every 秒在腳下撒一片鐵蒺藜（要有弩手活著），留 life 秒；每 tick 秒扎一下踩在上面的怪（弩手一箭的 share）。
// 邊退邊射：追在背後的怪正好踩上去，瀝青黏住的怪站在上面扎更久。會飛的不會踩到（同瀝青）。升級只加範圍
// share 2.5：弩陣沒有盾兵擋在前面，追上來的怪要在鐵刺上死掉主角才撐得過最終首領那波的怪海。
// 0.5 時這張佔掉 5 次升級卻救不了命（同種子弩陣 8/16；禁掉它、那 5 次改拿盾牆的卡 14/16），2.5 時本派自己 14/16
const CALTROPS = { every: 1.2, life: 6, radius: 22, radiusPer: 6, tick: 0.5, share: 2.5, pieces: 7, fade: 0.6 };
function caltropRadius() { return CALTROPS.radius + CALTROPS.radiusPer * Math.max(0, bl('caltrops') - 1); }
// 劍氣（狂戰）：狂怒中大劍每一刀往面向斬出一道劍氣，貫穿一路（大劍一刀的 share）；升級只加飛多遠。一刀一道、傷害比例固定（第 4 條）
const SWORD_WAVE = { range: 140, rangePer: 30, width: 14, speed: 520, share: 0.6, arcR: 26, arcHalf: 1.15, thick: 15, core: '#FFFDE7' };
function swordWaveRange() { return SWORD_WAVE.range + SWORD_WAVE.rangePer * Math.max(0, bl('swordWave') - 1); }
// ---------- 四派的第七種卡：盾刺（盾牆）、連刺（長槍方陣）、扇射（弩陣）、旋風斬（狂戰） ----------
// 盾刺：盾兵每挨一下（被格擋的那一下也算），盾上的尖刺扎回打他的那隻，再扎身邊 reach 內最近的，共 count 隻（每張多 countPer 隻），一下是盾兵攻擊的 mult 倍。
// 盾兵會把身邊的怪拉到自己身上（挑釁），拉得越多挨得越多、扎得越多；盾震是挨打震開一圈（每 2 秒一次），這張是每一下都扎回去
const SHIELD_SPIKE = { count: 1, countPer: 1, reach: 40, mult: 1.5 };
function spikeCount() { return bl('shieldSpike') ? SHIELD_SPIKE.count + (bl('shieldSpike') - 1) * SHIELD_SPIKE.countPer : 0; }
// 連刺：長槍兵每刺 every 下，接著再連刺 count 下（每張多 countPer 下），一下隔 gap 秒、各是長槍攻擊的 mult 倍；刺的那隻倒了就刺搆得到的下一隻。
// 掃槍串一排、投槍丟遠處、捅飛撞一圈；這張是同一隻多挨幾槍（單挑首領照樣連刺，第 16 條）
const SPEAR_FLURRY = { every: 4, count: 2, countPer: 1, gap: 0.08, mult: 0.6, pad: 10, jitter: 7 };
function flurryCount() { return bl('spearFlurry') ? SPEAR_FLURRY.count + (bl('spearFlurry') - 1) * SPEAR_FLURRY.countPer : 0; }
// 扇射：怪貼到弩手 near 以內時，那個弩手每 every 秒朝牠射出一扇 count 支短箭（每張多 countPer 支），張開 fan 弧度、飛 range 遠，每支是弩手攻擊的 share 倍；
// 打中照樣點火、炸開、灑瀝青（算弩箭打中）。弩陣邊退邊射，被追上時這張是近身的那一下；箭越多扇越密，貼身的首領挨得越多（第 16 條）
const FAN_SHOT = { near: 70, every: 2, count: 3, countPer: 1, fan: 0.9, range: 120, speed: 560, width: 5, share: 0.6 };
function fanShotCount() { return bl('fanShot') ? FAN_SHOT.count + (bl('fanShot') - 1) * FAN_SHOT.countPer : 0; }
// 旋風斬：大劍每砍 every 刀，原地掄 count 圈（每張多 countPer 圈，一圈 spin 秒），每圈砍到大劍範圍裡整圈的怪，一下是大劍的 share 倍。
// 平常只砍前面，這張讓背後的怪也挨刀；狂怒時本來就砍整圈，多轉的圈照樣多砍
const WHIRLWIND = { every: 4, count: 1, countPer: 1, spin: 0.2, share: 0.5 };
function whirlCount() { return bl('whirlwind') ? WHIRLWIND.count + (bl('whirlwind') - 1) * WHIRLWIND.countPer : 0; }
// 盾潮：主角站定時盾兵挨的每一下（含格擋、擋血彈那一下，算扣減前的數字）存進盾裡；主角一走動，每個有存的盾兵朝自己所在的那一側
// （主角 → 盾兵的方向）轟出一道扇形衝擊，扇形 half 弧度、reach 遠，傷害 = 存的 × mult，把怪往外推 knock；存到盾兵最大血量的 glowAt 倍時盾光最亮
const SHIELD_SURGE = { mult: 2, reach: 95, half: 0.75, knock: 320, glowAt: 1, time: 0.4 };
// 援軍：主角站定時每 every 秒，一名盾兵從主角背後 from 遠（畫面外）以 speed 衝進陣裡，路上撞到的怪各挨盾兵攻擊的 mult 倍、被撞開 knock；
// 撐 life 秒後退場，不佔盾兵人數（陣亡、退場都不算折損）。最後 blink 秒腳下的金圈閃爍
const REINFORCE = { every: 8, life: 16, from: 420, speed: 380, mult: 3, knock: 260, arrive: 60, blink: 2, ringR: 15 };
// 橫掃千軍：走動中轉向超過 turn 弧度（cd 秒一次），每個長槍兵朝新的方向半圈橫掃 attackRange × reach、傷害是長槍攻擊的 mult 倍
const PIKE_SWING = { turn: 1.2, cd: 1.2, reach: 1.6, mult: 2, time: 0.24 };
// 槍芒：主角走動時，每個長槍兵槍尖（身前 tip）拖一道槍芒，碰到 radius 內的怪扎長槍攻擊的 mult 倍；同一隻每 every 秒最多被扎一次；槍芒留 trail 秒
const LANCE_GLEAM = { tip: 34, radius: 14, every: 0.35, mult: 0.7, trail: 0.28 };
// 神射手：陣裡最老的弩手每 every 秒瞄準畫面上血最多的怪 aim 秒（金色瞄準線），一箭打出弩手攻擊的 mult 倍（照樣點火、炸開、裂箭）
const MARKSMAN = { every: 6, aim: 0.8, mult: 14, cross: 26, crossEnd: 11, streak: 0.25 };
// 一窩蜂：主角走動時每 every 秒，弩手輪流點燃 count 支火箭（一支隔 stagger 秒），射向 range 內最近的幾隻怪（最多 pool 隻輪流分），
// 每支是弩手平均攻擊的 share 倍、炸 radius 一圈；火箭邊飛邊轉向目標（每秒 turn 弧度），最多飛 life 秒
const ROCKET_NEST = { every: 7, count: 16, range: 260, pool: 10, speed: 300, turn: 5, life: 1.6, radius: 26, share: 1.2, stagger: 0.06, spread: 0.9, scatter: 14 };
// 狂吼：狂怒爆發那一下大吼，radius 內的怪各挨大劍的 mult 倍、被震開 knock
const WAR_CRY = { radius: 140, mult: 6, knock: 380, time: 0.6, rings: 3 };
// 燎原：主角狂怒時，身邊 radius 內的士兵也狂怒，出手快 rate 倍（腳下一圈金色怒焰）
const RAGE_SPREAD = { radius: 160, rate: 2, glow: 44 };
// ---- 盾牆補到 14 種：傷害都是盾兵攻擊的倍數（shieldAtk：場上盾兵的平均）；照盾牆的走法，多半是站定時的節奏 ----
// 鼓點：站定時每 every 秒擂鼓，每個手邊有怪的盾兵跟著鼓點打 steps 下（隔 gap 秒），每下盾兵攻擊的 mult 倍
const WAR_DRUM = { every: 4, steps: [1, 2, 3, 4, 5, 6], mult: 3, gap: 0.14, pad: 12, swing: 0.25 };
// 連盾：盾兵挨打時，身邊 reach 內最近的 steps 個盾兵一起扛（這一下平分）
const SHIELD_LINK = { reach: 60, steps: [1, 2, 3, 4, 5, 6], time: 0.3 };
// 號角：站定時每 every 秒吹號，你身邊 reach 內的士兵回最大血量的 steps
const RALLY_HORN = { every: 6, reach: 170, steps: [0.1, 0.14, 0.18, 0.22, 0.26, 0.3], time: 0.9 };
// 陷坑：站定時每 every 秒在陣前 ahead 處挖 steps 個陷坑（左右散開 spread），第一隻踩到的怪挨盾兵攻擊的 mult 倍；沒人踩的留 life 秒
const PITFALL = { every: 5, steps: [1, 2, 3, 4, 5, 6], ahead: 70, spread: 60, r: 13, mult: 15, life: 15, open: 0.6 };
// 狼牙拍：站定時每 every 秒，steps 個盾兵把釘滿鐵釘的木板往前拍下，面前 len 長、width 寬的怪挨盾兵攻擊的 mult 倍
const WOLF_TOOTH = { every: 6, steps: [1, 2, 3, 4, 5, 6], len: 46, width: 26, mult: 12, drop: 0.2, hold: 0.45, from: 6 };
// 鉗形：站定時每 every 秒兩翼往內一夾，陣前 from～to、左右 halfW 內的怪挨盾兵攻擊的 mult 倍；一次夾 steps 下（隔 gap 秒）
const PINCER = { every: 5, steps: [1, 2, 3, 4, 5, 6], from: 20, to: 90, halfW: 70, mult: 6, gap: 0.3, time: 0.26 };
// 壓陣：貼著盾的怪（盾兵攻擊距離＋pad 內）每 tick 秒挨盾兵攻擊的 crushPer() × 已經貼了幾下；離開就重算
const SHIELD_CRUSH = { tick: 1, per: 1, perStep: 0.5, pad: 6 };
function crushPer() { return SHIELD_CRUSH.per + SHIELD_CRUSH.perStep * Math.max(0, bl('shieldCrush') - 1); }
// 巨盾（稀有）：站定時每 every 秒陣前推出一面巨盾，time 秒往前推 dist；碰到的怪每 tick 秒挨盾兵攻擊的 mult 倍、被推著走
const TOWER_SHIELD = { every: 10, dist: 170, time: 2.2, start: 26, half: 30, thick: 14, tick: 0.25, mult: 2, push: 260, size: 56 };
// 磐石（稀有）：站定時盾兵 grow 秒長到最大：體型 ×(1+scale)、攻擊 ×(1+atk)；走動時 shrink 秒縮回
const BEDROCK = { grow: 4, shrink: 1, scale: 0.6, atk: 1.5 };
// ---- 方陣補到 14 種：傷害都是那個長槍兵攻擊的倍數 ----
// 火槍：每個長槍兵每刺 every 下，槍頭綁的火筒朝刺的方向噴 steps 口火（隔 gap 秒），reach 長、張開 arc 的扇形裡的怪各挨 mult 倍
const FIRE_LANCE = { every: 6, steps: [1, 2, 3, 4, 5, 6], reach: 80, arc: 0.9, mult: 2.5, gap: 0.16, time: 0.3 };
// 齊步：你走動時每 every 秒，長槍兵一起重踏 steps 步（隔 gap 秒），每個長槍兵身邊 r 內的怪各挨 mult 倍
const LOCKSTEP = { every: 3, steps: [1, 2, 3, 4, 5, 6], r: 42, mult: 2, gap: 0.3 };
// 回馬槍：每個長槍兵每 every 秒看一次背後（陣型背面那一側）reach 內有沒有怪，有就回身用槍尾捅 steps 下（隔 gap 秒），每下 mult 倍
const TURN_STAB = { every: 2, reach: 52, steps: [1, 2, 3, 4, 5, 6], mult: 3, gap: 0.14, time: 0.22 };
// 鉤鐮：每個長槍兵每 every 秒用鉤鐮鉤倒貼到身邊 near 內的 steps 隻怪：各挨 mult 倍、倒地 stun 秒（首領不吃倒地，傷害照吃）
const HOOK_SPEAR = { every: 3, near: 34, steps: [1, 2, 3, 4, 5, 6], mult: 3, stun: 1, time: 0.3 };
// 槍花：每個長槍兵每刺 every 下抖出一朵槍花，面前 arc 扇形、reach 內最近的 steps 隻怪各挨一槍（mult 倍）
const SPEAR_FLOWER = { every: 4, steps: [3, 4, 5, 6, 7, 8], arc: 1.6, pad: 24, mult: 1.5, time: 0.35 };
// 磨槍：站定時每 every 秒磨一次槍，每個長槍兵接下來 steps 槍各重 mult 倍（沒用完的不會疊上去）
const WHET_SPEAR = { every: 3, steps: [2, 3, 4, 5, 6, 7], mult: 3 };
// 隨刺：大劍每砍一刀，你身邊 reach 內最近的 steps 個長槍兵跟著朝被砍的怪刺一槍（mult 倍），刺得到 pad 外
const FOLLOW_STAB = { reach: 140, steps: [1, 2, 3, 4, 5, 6], mult: 2, pad: 30 };
// 英靈（稀有）：長槍兵倒下後化成英靈再戰 time 秒：每 every 秒刺 reach 內最近的怪（mult 倍），走 speed 去追
const HEROIC_SPIRIT = { time: 8, every: 0.6, reach: 52, mult: 2, speed: 110, fade: 1 };
// 鐵索（稀有）：每個長槍兵跟 reach 內最近的長槍兵拉一條鐵索；每 tick 秒碰到鐵索的怪挨 mult 倍（兩端長槍兵攻擊的平均）
const IRON_CHAIN = { reach: 110, tick: 0.3, mult: 1, width: 7, link: 8 };
// ---- 弩陣補到 14 種：傷害都是弩手攻擊的倍數（沒有弩手時用 CONFIG 的基礎攻擊） ----
// 重矢：每個弩手每射中 every 支，接下來 steps 支是重矢：多挨 mult 倍、被往後撞開 knock
const HEAVY_BOLT = { every: 6, steps: [1, 2, 3, 4, 5, 6], mult: 2, knock: 320, time: 0.35 };
// 拾箭：弩箭每射中 every 支，在打中的地方往你這邊（最遠 far）掉一支箭，留 life 秒；你走到 pick 內撿起來，朝身邊 aim 內的怪射 steps 支（mult 倍）
// 撿起來射的箭不掛弩手（owner 是 null）：不會再掉箭、不會自己養自己
const ARROW_RECOVER = { every: 10, far: 90, life: 10, pick: 26, aim: 300, steps: [3, 4, 5, 6, 7, 8], mult: 1.5 };
// 破風：每支弩箭射出時，飛過的路上 width 內最近的 steps 隻怪（不含目標）各挨 mult 倍
const WIND_CUT = { width: 20, steps: [2, 3, 4, 5, 6, 7], mult: 0.6, time: 0.3 };
// 定射：走了至少 need 秒之後停下來的那一刻，每個弩手朝射程內最近的怪齊射 steps 輪（隔 gap 秒）
const HALT_VOLLEY = { need: 1, steps: [1, 2, 3, 4, 5, 6], gap: 0.12 };
// 鳴鏑：每 every 秒 steps 個弩手各朝射程內一隻怪射一支鳴鏑（飛 flight 秒），落點 r 內的怪挨 mult 倍、愣住 stun 秒
const WHISTLE = { every: 4, steps: [1, 2, 3, 4, 5, 6], flight: 0.45, r: 56, mult: 1.5, stun: 0.6, arc: 26 };
// 掩護：你被怪打到時（每 cd 秒最多一次），離打你的怪最近的 steps 個弩手各朝牠射一箭（mult 倍）
const COVER_FIRE = { cd: 1, steps: [1, 2, 3, 4, 5, 6], mult: 1.5 };
// 箭蝟：每支射中的弩箭插在怪身上，每根每秒刺 quillPer() 倍弩手攻擊；每 tick 秒結算一次，插著的箭平均 stay 秒掉光
const PORCUPINE = { per: 0.08, perStep: 0.04, stay: 6, tick: 0.5, show: 4 };
function quillPer() { return PORCUPINE.per + PORCUPINE.perStep * Math.max(0, bl('porcupine') - 1); }
// 伏兵（稀有）：你走動時每 every 秒，在你身邊 side 處留一名弩手埋伏 life 秒（臨時兵，不佔人數上限）
const AMBUSH = { every: 3, life: 8, side: 26 };
// 風箏（稀有）：一隻風箏用 len 長的線跟在你身後（站著時繞著你飄），每 tick 秒碰到風箏線的怪挨 mult 倍
const KITE = { len: 130, tick: 0.25, mult: 1.2, width: 6, follow: 2.2, orbit: 0.8, size: 34 };
// ---- 狂戰補到 14 種：傷害都是大劍傷害（swordDamage）的倍數 ----
// 怒甲：狂怒結束的那一刻披上怒甲，time 秒內整下擋掉 steps 下攻擊
const RAGE_WARD = { steps: [1, 2, 3, 4, 5, 6], time: 4 };
// 飛斧：大劍每砍 every 刀，朝 reach 內的怪甩出 steps 把飛斧（飛出去 reach、再飛回你手上，來回各砍一次碰到的怪，mult 倍）
const THROW_AXE = { every: 4, steps: [1, 2, 3, 4, 5, 6], reach: 190, out: 0.42, back: 0.42, r: 16, mult: 1, spin: 18, size: 26 };
// 雷擊：狂怒中大劍每砍 every 刀，天降 steps 道雷劈 reach 內的怪（每道劈中落點 r 內的怪，mult 倍）
const THUNDER_CHOP = { every: 3, steps: [1, 2, 3, 4, 5, 6], reach: 170, r: 34, mult: 2, time: 0.32 };
// 衝撞：狂怒中碰到你的怪（你的半徑 + pad 內）挨 rushPer() 倍、被撞開 knock；同一隻每 cd 秒最多撞一次
const BULL_RUSH = { pad: 10, per: 1, perStep: 0.5, knock: 380, cd: 0.6, time: 0.3 };
function rushPer() { return BULL_RUSH.per + BULL_RUSH.perStep * Math.max(0, bl('bullRush') - 1); }
// 頭槌：大劍每砍 every 刀，用頭撞面前 reach 內最近的怪（mult 倍），連牠身邊 near 內共 steps 隻怪暈 stun 秒（首領不吃暈）
const HEADBUTT = { every: 5, steps: [1, 2, 3, 4, 5, 6], reach: 70, near: 50, mult: 2, stun: 1.2, time: 0.35 };
// 迸裂：被大劍砍死的怪迸出碎片，射向 reach 內最近的 steps 隻怪（各 mult 倍）
const SHATTER = { steps: [1, 2, 3, 4, 5, 6], reach: 80, mult: 0.5, time: 0.22 };
// 背水：被打到血量剩 below 以下時立刻狂怒（虛脫中也一樣）；每波 steps 次
const LAST_STAND = { below: 0.3, steps: [1, 2, 3, 4, 5, 6] };
// 怒影（稀有）：狂怒時身後 back、身側 side 處站著一個影子，你每砍一刀它也在自己身邊砍一整圈（mult 倍）
const SHADOW_BERSERKER = { back: 30, side: 34, mult: 1, follow: 8 };
// 劍陣（稀有）：狂怒時 count 把大劍繞著你轉（半徑 r、每秒 spin 弧度），劍身碰到的怪挨 mult 倍；同一把劍砍同一隻每 every 秒最多一次
const SWORD_STORM = { count: 4, r: 74, spin: 2.6, len: 40, width: 12, mult: 0.6, every: 0.35, size: 46 };

// ---------- 四個流派：四種走位 ----------
Object.assign(SCHOOLS, {
    shieldwall: { name: '盾牆', img: 'soldier_shield.webp', color: '#B0BEC5' },
    phalanx: { name: '長槍方陣', img: 'soldier_spear.webp', color: '#CFD8DC' },
    crossbow: { name: '弩陣', img: 'soldier_crossbow.webp', color: '#BCAAA4' },
    berserk: { name: '狂戰', icon: 'rage', color: '#FFAB40' },
});
Object.assign(BLESSINGS, {
    // 稀有（只從寶棺出）；achvIcon：卡上的圖借成就裡的那張
    testudo: { school: 'shieldwall', name: '龜甲陣', rare: true, max: 1, achvIcon: 'warrior_res_shieldwall', desc: () => `站定時盾兵圍圈舉盾：全軍受傷 -${pct(1 - TURTLE.taken)}、你每秒回 ${pct(TURTLE.regen)} 血` },
    spearForest: { school: 'phalanx', name: '槍林', rare: true, max: 1, achvIcon: 'warrior_res_phalanx', desc: () => `每 ${SPEAR_WALL.every} 秒陣型前方整排長槍一起刺出` },
    arrowRain: { school: 'crossbow', name: '箭雨', rare: true, max: 1, achvIcon: 'warrior_res_crossbow', desc: () => `每 ${ARROW_RAIN.every} 秒弩手對最密的一群怪齊射` },
    chainSlash: { school: 'berserk', name: '連斬', rare: true, max: 1, achvIcon: 'warrior_res_berserk', desc: () => '狂怒中大劍每砍死怪，馬上再砍一刀' },
    towerShield: { school: 'shieldwall', name: '巨盾', rare: true, max: 1, desc: () => `站定時每${secText(TOWER_SHIELD.every)}推出一面巨盾，輾開陣前的怪` },
    bedrock: { school: 'shieldwall', name: '磐石', rare: true, max: 1, desc: () => '站定越久，盾兵長得越大、打得越重' },
    heroicSpirit: { school: 'phalanx', name: '英靈', rare: true, max: 1, desc: () => `長槍兵倒下後化成英靈，再戰${secText(HEROIC_SPIRIT.time)}` },
    ironChain: { school: 'phalanx', name: '鐵索', rare: true, max: 1, desc: () => '長槍兵之間拉起鐵索，碰到鐵索的怪持續受傷' },
    ambushers: { school: 'crossbow', name: '伏兵', rare: true, max: 1, desc: () => `你走動時每${secText(AMBUSH.every)}在路邊留下一名弩手，埋伏${secText(AMBUSH.life)}` },
    kiteString: { school: 'crossbow', name: '風箏', rare: true, max: 1, desc: () => '一隻風箏跟在你身後，風箏線割傷碰到的怪' },
    shadowBerserker: { school: 'berserk', name: '怒影', rare: true, max: 1, desc: () => '狂怒時身邊多一個影子，你砍一刀它也跟著砍一圈' },
    swordStorm: { school: 'berserk', name: '劍陣', rare: true, max: 1, desc: () => `狂怒時 ${SWORD_STORM.count} 把大劍繞著你轉，砍碰到的怪` },
    // ---- 盾牆：站定，盾兵擋在前面 ----
    // 第 2～5 張每張快 1.1 秒，第 6 張只快 0.6 秒（每 2 秒）：照 1.1 加的話第 6 張每 1.5 秒擋一次，幾個盾兵輪流擋就幾乎不會被打到
    // 每層少整數秒，卡面才寫得成「少 1 秒」（原本每層 1.1 秒）
    wallGuard: { school: 'shieldwall', name: '護主', max: 6, per: GUARD.everyPer, steps: [0, 1, 2, 3, 4, 5], desc: () => bl('wallGuard') ? `每個盾兵擋的間隔少${secText(stepUp('wallGuard'))}`
        : `身邊的盾兵每${secText(GUARD.every)}衝到你面前擋下一擊`,
        totalDesc: () => `你身邊的盾兵替你擋下一擊，每個盾兵每${secText(guardEvery())}一次` },
    // 龜甲陣圍一圈時怪只從一邊來，另一邊整排盾兵閒著（probe_unit：活 22～23 隻、閒 11～14 隻）：擲盾讓每個盾兵都定時出手，閒著的那排也打得到
    shieldThrow: { school: 'shieldwall', name: '擲盾', max: 6, per: SHIELD_THROW.rangePer, desc: () => bl('shieldThrow') ? '擲得更遠'
        : `站定時盾兵每 ${SHIELD_THROW.every} 秒擲盾，來回砸穿一路`,
        totalDesc: () => `站定時盾兵每 ${SHIELD_THROW.every} 秒擲盾，來回砸穿一路` },
    shieldBash: { school: 'shieldwall', name: '盾擊', max: 7, per: BASH.everyStep, desc: b => bl('shieldBash') ? `盾擊更頻繁（間隔 -${pct(b.per)}）` : `盾兵每 ${BASH.every} 秒用盾撞暈面前的怪`,
        totalDesc: () => '盾兵不時用盾撞暈面前的怪' },
    // 第 2～4 張每張快 0.75 秒，第 5 張只快 0.35 秒（每 1.4 秒）：照 0.75 加的話第 5 張每秒格擋一次
    // 每層快多少取半秒的倍數，卡面才寫得成「快半秒」（原本 0.75、0.35，滿級 1.4 秒一次 → 1.5 秒一次）
    ironWall: { school: 'shieldwall', name: '格擋', max: 5, per: BLOCK.per, steps: [0, 0.5, 1.5, 2, 2.5], desc: () => bl('ironWall') ? `格擋快${secText(stepUp('ironWall'))}` : `盾兵每${secText(BLOCK.base)}格擋一次攻擊`,
        totalDesc: () => `盾兵每${secText(blockEvery())}格擋一次攻擊` },
    shieldEdge: { school: 'shieldwall', name: '盾刃', max: 6, per: SHIELD_EDGE.arcPer, desc: () => bl('shieldEdge') ? '橫掃更寬' : '盾兵每下都橫掃面前一片',
        totalDesc: () => '盾兵每下都橫掃面前一片' },
    // 盾震：盾兵從「擋」多了「擋完還手」—— 站定讓怪撞上盾牆，撞得越多震得越多；格擋、護主擋下的那一下也震
    shieldQuake: { school: 'shieldwall', name: '盾震', max: 6, per: SHIELD_QUAKE.radiusPer, desc: () => bl('shieldQuake') ? '震開的範圍再大一圈' : `盾兵挨打時把身邊的怪震開（每個盾兵每 ${SHIELD_QUAKE.every} 秒一次）`,
        totalDesc: () => `盾兵挨打時把身邊的怪震開（每個盾兵每 ${SHIELD_QUAKE.every} 秒一次）` },
    // 盾刺：盾兵從「挨打」多了「每一下都扎回去」—— 挑釁拉來的怪越多，扎得越多
    shieldSpike: { school: 'shieldwall', name: '盾刺', max: 6, per: SHIELD_SPIKE.countPer, desc: b => bl('shieldSpike') ? `多扎 ${b.per} 隻` : '盾兵每挨一下，盾上的尖刺扎回打他的那隻怪',
        totalDesc: () => `盾兵每挨一下，尖刺扎回打他的怪和身邊共 ${spikeCount()} 隻` },
    warDrum: { school: 'shieldwall', name: '鼓點', max: 6, steps: WAR_DRUM.steps, desc: () => bl('warDrum') ? `多打 ${stepUp('warDrum')} 下` : `站定時每${secText(WAR_DRUM.every)}擂鼓，盾兵跟著鼓點多打 ${WAR_DRUM.steps[0]} 下`,
        totalDesc: () => `站定時每${secText(WAR_DRUM.every)}擂鼓，盾兵跟著鼓點多打 ${blessVal('warDrum')} 下` },
    shieldLink: { school: 'shieldwall', name: '連盾', max: 6, steps: SHIELD_LINK.steps, desc: () => bl('shieldLink') ? `多 ${stepUp('shieldLink')} 個盾兵分擔` : '盾兵挨打時，身邊 1 個盾兵分去一半的痛',
        totalDesc: () => `盾兵挨打時，身邊 ${blessVal('shieldLink')} 個盾兵一起扛` },
    rallyHorn: { school: 'shieldwall', name: '號角', max: 6, steps: RALLY_HORN.steps, desc: () => bl('rallyHorn') ? `多回 ${pct(stepUp('rallyHorn'))}` : `站定時每${secText(RALLY_HORN.every)}吹號，身邊的士兵回 ${pct(RALLY_HORN.steps[0])} 血`,
        totalDesc: () => `站定時每${secText(RALLY_HORN.every)}吹號，身邊的士兵回 ${pct(blessVal('rallyHorn'))} 血` },
    pitfall: { school: 'shieldwall', name: '陷坑', max: 6, steps: PITFALL.steps, desc: () => bl('pitfall') ? `多挖 ${stepUp('pitfall')} 個` : `站定時每${secText(PITFALL.every)}在陣前挖 ${PITFALL.steps[0]} 個陷坑，踩到的怪重傷`,
        totalDesc: () => `站定時每${secText(PITFALL.every)}在陣前挖 ${blessVal('pitfall')} 個陷坑，踩到的怪重傷` },
    wolfTooth: { school: 'shieldwall', name: '狼牙拍', max: 6, steps: WOLF_TOOTH.steps, desc: () => bl('wolfTooth') ? `多拍 ${stepUp('wolfTooth')} 塊` : `站定時每${secText(WOLF_TOOTH.every)}，盾兵拍下 ${WOLF_TOOTH.steps[0]} 塊狼牙拍壓扁面前的怪`,
        totalDesc: () => `站定時每${secText(WOLF_TOOTH.every)}，盾兵拍下 ${blessVal('wolfTooth')} 塊狼牙拍壓扁面前的怪` },
    pincer: { school: 'shieldwall', name: '鉗形', max: 6, steps: PINCER.steps, desc: () => bl('pincer') ? `多夾 ${stepUp('pincer')} 下` : `站定時每${secText(PINCER.every)}，兩翼盾兵往內夾陣前的怪 ${PINCER.steps[0]} 下`,
        totalDesc: () => `站定時每${secText(PINCER.every)}，兩翼盾兵往內夾陣前的怪 ${blessVal('pincer')} 下` },
    shieldCrush: { school: 'shieldwall', name: '壓陣', max: 6, per: SHIELD_CRUSH.perStep, desc: () => bl('shieldCrush') ? '擠得更痛' : '貼著盾的怪每秒被擠傷，貼越久越痛',
        totalDesc: () => '貼著盾的怪每秒被擠傷，貼越久越痛' },
    // ---- 長槍方陣：迎上去推進 ----
    // 並肩的條件「身邊有幾個長槍兵」玩家自己掌控（docs/balance.md 第七節第 8 條）：長槍兵照陣型排在戰士前方幾十格內、不會自己跑遠，
    // 所以數的是「還活著幾個」；把兵帶進會被掃到的地方、或自己衝出陣型，減傷才會掉
    // 每張 2.8%，第 6 張只補到 15%（每個長槍兵相乘一次，照 2.8% 加的話整排減傷疊太深）
    // 每層取整數 %，卡面不寫小數（原本每層 2.8%）
    phalanxCover: { school: 'phalanx', name: '並肩', max: 6, per: 0.03, steps: [0.03, 0.06, 0.09, 0.12, 0.14, 0.15], desc: () => bl('phalanxCover') ? `身邊每個長槍兵再讓受傷少 ${pct(stepUp('phalanxCover'))}` : `你身邊每有 1 個長槍兵，你和身邊的長槍兵受傷少 ${pct(stepUp('phalanxCover'))}`,
        totalDesc: () => `身邊每個長槍兵讓受傷少 ${pct(blessVal('phalanxCover'))}` },
    spearBrace: { school: 'phalanx', name: '拒馬', max: 6, per: BRACE.dpsPer, desc: b => bl('spearBrace') ? `拒馬每秒多扎槍兵攻擊的 ${pct(b.per)}` : `長槍每刺中 ${BRACE.every} 下插一座拒馬，扎走過的怪`,
        totalDesc: () => `長槍每刺中 ${BRACE.every} 下插一座拒馬，每秒扎長槍兵攻擊的 ${pct(braceDps())}` },
    spearSweep: { school: 'phalanx', name: '掃槍', max: 6, per: 1, desc: b => `長槍每一刺多刺穿 ${b.per} 隻` },
    // 挺進：推進的節奏 —— 往前走時長槍出得快，停下來就回到原本的速度。長槍方陣的核心傷害（兵拿卡不會變壯）
    // 每張 27%、相乘：5 張約 3.3 倍，跟原本 4 張 × 35% 一樣
    spearAdvance: { school: 'phalanx', name: '挺進', compound: true, max: 6, per: 0.27, desc: b => `你走動時，長槍兵出槍快 ${pct(b.per)}` },
    spearThrow: { school: 'phalanx', name: '投槍', max: 6, per: THROW.everyStep, desc: b => bl('spearThrow') ? `投槍更頻繁（間隔 -${pct(b.per)}）` : `長槍兵每 ${THROW.every} 秒朝刺不到的怪擲一根短槍`,
        totalDesc: () => '長槍兵不時朝刺不到的怪擲短槍' },
    // 捅飛：推進時槍尖把擋路的怪捅回去，砸進後面那群；掃槍串得越多、挺進出槍越快，捅飛得越頻繁
    spearRam: { school: 'phalanx', name: '捅飛', max: 6, per: SPEAR_RAM.radiusPer, desc: () => bl('spearRam') ? '撞開的範圍再大一圈' : `長槍每刺中 ${SPEAR_RAM.every} 下把怪捅飛，撞傷落地那一圈`,
        totalDesc: () => `長槍每刺中 ${SPEAR_RAM.every} 下把怪捅飛，撞傷落地那一圈` },
    // 連刺：長槍一刺一隻，每幾下接一串快刺 —— 挺進出槍越快，連刺越密
    spearFlurry: { school: 'phalanx', name: '連刺', max: 6, per: SPEAR_FLURRY.countPer, desc: b => bl('spearFlurry') ? `多刺 ${b.per} 下` : `長槍兵每刺 ${SPEAR_FLURRY.every} 下，接著連刺 ${SPEAR_FLURRY.count} 下`,
        totalDesc: () => `長槍兵每刺 ${SPEAR_FLURRY.every} 下，接著連刺 ${flurryCount()} 下` },
    fireLance: { school: 'phalanx', name: '火槍', max: 6, steps: FIRE_LANCE.steps, desc: () => bl('fireLance') ? `多噴 ${stepUp('fireLance')} 口` : `長槍兵每刺 ${FIRE_LANCE.every} 下，槍頭的火筒噴 ${FIRE_LANCE.steps[0]} 口火`,
        totalDesc: () => `長槍兵每刺 ${FIRE_LANCE.every} 下，槍頭的火筒噴 ${blessVal('fireLance')} 口火` },
    lockstep: { school: 'phalanx', name: '齊步', max: 6, steps: LOCKSTEP.steps, desc: () => bl('lockstep') ? `多踏 ${stepUp('lockstep')} 步` : `你走動時每${secText(LOCKSTEP.every)}，長槍兵一起重踏 ${LOCKSTEP.steps[0]} 步，震傷身邊的怪`,
        totalDesc: () => `你走動時每${secText(LOCKSTEP.every)}，長槍兵一起重踏 ${blessVal('lockstep')} 步，震傷身邊的怪` },
    turnStab: { school: 'phalanx', name: '回馬槍', max: 6, steps: TURN_STAB.steps, desc: () => bl('turnStab') ? `多捅 ${stepUp('turnStab')} 下` : `陣型背後有怪時，長槍兵每${secText(TURN_STAB.every)}回身用槍尾捅 ${TURN_STAB.steps[0]} 下`,
        totalDesc: () => `陣型背後有怪時，長槍兵每${secText(TURN_STAB.every)}回身用槍尾捅 ${blessVal('turnStab')} 下` },
    hookSpear: { school: 'phalanx', name: '鉤鐮', max: 6, steps: HOOK_SPEAR.steps, desc: () => bl('hookSpear') ? `多鉤 ${stepUp('hookSpear')} 隻` : `長槍兵每${secText(HOOK_SPEAR.every)}鉤倒貼身的 ${HOOK_SPEAR.steps[0]} 隻怪`,
        totalDesc: () => `長槍兵每${secText(HOOK_SPEAR.every)}鉤倒貼身的 ${blessVal('hookSpear')} 隻怪` },
    spearFlower: { school: 'phalanx', name: '槍花', max: 6, steps: SPEAR_FLOWER.steps, desc: () => bl('spearFlower') ? `多刺 ${stepUp('spearFlower')} 隻` : `長槍兵每刺 ${SPEAR_FLOWER.every} 下抖出槍花，面前 ${SPEAR_FLOWER.steps[0]} 隻怪各挨一槍`,
        totalDesc: () => `長槍兵每刺 ${SPEAR_FLOWER.every} 下抖出槍花，面前 ${blessVal('spearFlower')} 隻怪各挨一槍` },
    whetSpear: { school: 'phalanx', name: '磨槍', max: 6, steps: WHET_SPEAR.steps, desc: () => bl('whetSpear') ? `多 ${stepUp('whetSpear')} 槍` : `站定時每${secText(WHET_SPEAR.every)}磨槍，長槍兵接下來 ${WHET_SPEAR.steps[0]} 槍傷害${timesText(WHET_SPEAR.mult)}`,
        totalDesc: () => `站定時每${secText(WHET_SPEAR.every)}磨槍，長槍兵接下來 ${blessVal('whetSpear')} 槍傷害${timesText(WHET_SPEAR.mult)}` },
    followStab: { school: 'phalanx', name: '隨刺', max: 6, steps: FOLLOW_STAB.steps, desc: () => bl('followStab') ? `多 ${stepUp('followStab')} 個長槍兵跟刺` : `大劍每砍一刀，身邊 ${FOLLOW_STAB.steps[0]} 個長槍兵跟著刺那隻怪`,
        totalDesc: () => `大劍每砍一刀，身邊 ${blessVal('followStab')} 個長槍兵跟著刺那隻怪` },
    // ---- 弩陣：邊退邊射（陣型面向你走的方向，往後退時弩手就在最靠近怪的那一排） ----
    bowVolley: { school: 'crossbow', name: '連弩', max: 4, per: 1, desc: b => `弩手每次多射 ${b.per} 支` },
    // 火矢：換掉「快速裝填」（弩手攻速 +X%，docs/balance.md 第七節）。連弩多射幾支就點燃幾隻，陷在瀝青裡的怪走得慢，還沒走到兵面前就燒完了
    fireArrow: { school: 'crossbow', name: '火矢', max: 8, per: 1, desc: b => bl('fireArrow') ? `每支多燒 ${b.per} 秒` : `弩箭點燃打中的怪，每支各燒 ${FIRE_ARROW.time} 秒`,
        totalDesc: () => `弩箭點燃打中的怪，每支各燒 ${fireArrowTime()} 秒` },
    blastBolt: { school: 'crossbow', name: '爆裂箭', max: 6, per: BLAST_BOLT.radiusPer, desc: () => bl('blastBolt') ? '炸開的範圍再大一圈' : '弩箭打中時炸開，炸傷一圈的怪',
        totalDesc: () => '弩箭打中時炸開，炸傷一圈的怪' },
    tarBolt: { school: 'crossbow', name: '瀝青箭', max: 6, per: TAR_BOLT.radiusPer, desc: () => bl('tarBolt') ? '瀝青灘再大一圈' : `每 ${TAR_BOLT.every} 支弩箭灑一灘瀝青，踩到的怪變慢`,
        totalDesc: () => `每 ${TAR_BOLT.every} 支弩箭灑一灘瀝青，踩到的怪變慢` },
    skirmish: { school: 'crossbow', name: '游擊', max: 6, per: SKIRMISH.healPer, desc: b => bl('skirmish') ? `每 ${SKIRMISH_TEXT_SHOTS} 支多回 ${skirmishText(b.per)} 血` : `你走動時，弩箭每射中 ${SKIRMISH_TEXT_SHOTS} 支回 ${skirmishText(SKIRMISH.heal)} 血`,
        totalDesc: () => `你走動時，弩箭每射中 ${SKIRMISH_TEXT_SHOTS} 支回 ${skirmishText(skirmishHeal())} 血` },
    // 鐵蒺藜：邊退邊射的路上留下一路鐵刺 —— 追在背後的怪自己踩上去；瀝青箭黏住的怪站在上面扎得更久
    caltrops: { school: 'crossbow', name: '鐵蒺藜', max: 6, per: CALTROPS.radiusPer, desc: () => bl('caltrops') ? '鐵蒺藜撒得更開' : '你走動時，弩手一路在你腳下撒鐵蒺藜',
        totalDesc: () => '你走動時，弩手一路在你腳下撒鐵蒺藜，扎踩到的怪' },
    // 扇射：弩手被追上時不再只能一支一支射，近身那一下射一扇
    fanShot: { school: 'crossbow', name: '扇射', max: 6, per: FAN_SHOT.countPer, desc: b => bl('fanShot') ? `多射 ${b.per} 支` : `怪貼近弩手時，弩手朝牠射出一扇 ${FAN_SHOT.count} 支短箭（每 ${FAN_SHOT.every} 秒）`,
        totalDesc: () => `怪貼近弩手時，弩手朝牠射出一扇 ${fanShotCount()} 支短箭（每 ${FAN_SHOT.every} 秒）` },
    heavyBolt: { school: 'crossbow', name: '重矢', max: 6, steps: HEAVY_BOLT.steps, desc: () => bl('heavyBolt') ? `多 ${stepUp('heavyBolt')} 支重矢` : `弩手每射中 ${HEAVY_BOLT.every} 支，下 ${HEAVY_BOLT.steps[0]} 支換成重矢，撞退打中的怪`,
        totalDesc: () => `弩手每射中 ${HEAVY_BOLT.every} 支，下 ${blessVal('heavyBolt')} 支換成重矢，撞退打中的怪` },
    arrowRecover: { school: 'crossbow', name: '拾箭', max: 6, steps: ARROW_RECOVER.steps, desc: () => bl('arrowRecover') ? `撿起來多射 ${stepUp('arrowRecover')} 支` : `弩箭每射中 ${ARROW_RECOVER.every} 支掉一支在地上，撿起來朝怪射出 ${ARROW_RECOVER.steps[0]} 支`,
        totalDesc: () => `弩箭每射中 ${ARROW_RECOVER.every} 支掉一支在地上，撿起來朝怪射出 ${blessVal('arrowRecover')} 支` },
    windCut: { school: 'crossbow', name: '破風', max: 6, steps: WIND_CUT.steps, desc: () => bl('windCut') ? `多割 ${stepUp('windCut')} 隻` : `弩箭飛過時颳起一陣風，割傷路旁的 ${WIND_CUT.steps[0]} 隻怪`,
        totalDesc: () => `弩箭飛過時颳起一陣風，割傷路旁的 ${blessVal('windCut')} 隻怪` },
    haltVolley: { school: 'crossbow', name: '定射', max: 6, steps: HALT_VOLLEY.steps, desc: () => bl('haltVolley') ? `多射 ${stepUp('haltVolley')} 輪` : `走了${secText(HALT_VOLLEY.need)}以上再停下，弩手當場齊射 ${HALT_VOLLEY.steps[0]} 輪`,
        totalDesc: () => `走了${secText(HALT_VOLLEY.need)}以上再停下，弩手當場齊射 ${blessVal('haltVolley')} 輪` },
    whistle: { school: 'crossbow', name: '鳴鏑', max: 6, steps: WHISTLE.steps, desc: () => bl('whistle') ? `多射 ${stepUp('whistle')} 支` : `每${secText(WHISTLE.every)}弩手射出 ${WHISTLE.steps[0]} 支鳴鏑，落點一圈的怪嚇得愣住`,
        totalDesc: () => `每${secText(WHISTLE.every)}弩手射出 ${blessVal('whistle')} 支鳴鏑，落點一圈的怪嚇得愣住` },
    coverFire: { school: 'crossbow', name: '掩護', max: 6, steps: COVER_FIRE.steps, desc: () => bl('coverFire') ? `多 ${stepUp('coverFire')} 個弩手` : `你挨打時，${COVER_FIRE.steps[0]} 個弩手朝打你的怪射一箭（每秒一次）`,
        totalDesc: () => `你挨打時，${blessVal('coverFire')} 個弩手朝打你的怪射一箭（每秒一次）` },
    porcupine: { school: 'crossbow', name: '箭蝟', max: 6, per: PORCUPINE.perStep, desc: () => bl('porcupine') ? '刺得更痛' : `射中的弩箭插在怪身上${secText(PORCUPINE.stay)}，每根每秒刺痛`,
        totalDesc: () => `射中的弩箭插在怪身上${secText(PORCUPINE.stay)}，每根每秒刺痛` },
    // ---- 狂戰：衝進怪堆（招式卡是狂怒） ----
    rageGain: { school: 'berserk', name: '戰意', max: 6, per: 0.3, desc: b => `怒氣累積 +${pct(b.per)}` },
    rageCleave: { school: 'berserk', name: '巨劍', max: 7, per: 0.15, desc: b => `大劍變長，範圍 +${pct(b.per)}` },
    // 鐵甲以前是天生的（常駐受傷 ×0.65、看不到）：特性要做成卡（平衡規範第六節第 7 條），換掉只加一點砍殺回血的「嗜血」
    // 每張 12%，第 5 張只補到 54%：照 12% 加的話受傷少 60%，狂戰站在怪堆裡幾乎不痛
    ironHide: { school: 'berserk', name: '鐵甲', icon: 'plateArmor', max: 5, per: IRON_HIDE.per, steps: [0.12, 0.24, 0.36, 0.48, 0.54], desc: () => `穿上板甲：受到的傷害 -${pct(stepUp('ironHide'))}`,
        totalDesc: () => `受到的傷害 -${pct(blessVal('ironHide'))}` },
    heavyChop: { school: 'berserk', name: '重劈', max: 7, per: HEAVY_CHOP.multPer, desc: () => bl('heavyChop') ? '重劈更痛' : `大劍每第 ${HEAVY_CHOP.every} 刀重重一劈`,
        totalDesc: () => `大劍每第 ${HEAVY_CHOP.every} 刀重重一劈` },
    rageScar: { school: 'berserk', name: '劍痕', max: 5, per: RAGE_SCAR.radiusPer, desc: () => bl('rageScar') ? '劍痕炸開的範圍再大一圈' : `狂怒中砍中的怪留下劍痕，${RAGE_SCAR.delay} 秒後炸開`,
        totalDesc: () => `狂怒中砍中的怪留下劍痕，${RAGE_SCAR.delay} 秒後炸開` },
    // 劍氣：狂怒時大劍搆得到外面那圈 —— 怒氣攢得越快（戰意）、狂怒裡砍得越多，斬出去的劍氣越多
    swordWave: { school: 'berserk', name: '劍氣', max: 6, per: SWORD_WAVE.rangePer, desc: () => bl('swordWave') ? '劍氣飛得更遠' : '狂怒中大劍每一刀往前斬出一道劍氣',
        totalDesc: () => '狂怒中大劍每一刀往前斬出一道劍氣' },
    // 旋風斬：平常只砍前面，背後的怪要等狂怒才砍得到 —— 這張每幾刀轉一圈
    whirlwind: { school: 'berserk', name: '旋風斬', max: 6, per: WHIRLWIND.countPer, desc: b => bl('whirlwind') ? `多轉 ${b.per} 圈` : `大劍每砍 ${WHIRLWIND.every} 刀，原地轉一圈砍身邊整圈的怪`,
        totalDesc: () => `大劍每砍 ${WHIRLWIND.every} 刀，原地轉 ${whirlCount()} 圈` },
    rageWard: { school: 'berserk', name: '怒甲', max: 6, steps: RAGE_WARD.steps, desc: () => bl('rageWard') ? `多擋 ${stepUp('rageWard')} 下` : `狂怒結束時披上怒甲，${secText(RAGE_WARD.time).trim()}內擋下 ${RAGE_WARD.steps[0]} 下攻擊`,
        totalDesc: () => `狂怒結束時披上怒甲，${secText(RAGE_WARD.time).trim()}內擋下 ${blessVal('rageWard')} 下攻擊` },
    throwAxe: { school: 'berserk', name: '飛斧', max: 6, steps: THROW_AXE.steps, desc: () => bl('throwAxe') ? `多甩 ${stepUp('throwAxe')} 把` : `大劍每砍 ${THROW_AXE.every} 刀，甩出 ${THROW_AXE.steps[0]} 把飛斧，飛出去再飛回來`,
        totalDesc: () => `大劍每砍 ${THROW_AXE.every} 刀，甩出 ${blessVal('throwAxe')} 把飛斧，飛出去再飛回來` },
    thunderChop: { school: 'berserk', name: '雷擊', max: 6, steps: THUNDER_CHOP.steps, desc: () => bl('thunderChop') ? `多劈 ${stepUp('thunderChop')} 道` : `狂怒中大劍每砍 ${THUNDER_CHOP.every} 刀，天降 ${THUNDER_CHOP.steps[0]} 道雷劈身邊的怪`,
        totalDesc: () => `狂怒中大劍每砍 ${THUNDER_CHOP.every} 刀，天降 ${blessVal('thunderChop')} 道雷劈身邊的怪` },
    bullRush: { school: 'berserk', name: '衝撞', max: 6, per: BULL_RUSH.perStep, desc: () => bl('bullRush') ? '撞得更痛' : '狂怒中碰到你的怪被撞傷、撞飛',
        totalDesc: () => '狂怒中碰到你的怪被撞傷、撞飛' },
    headbutt: { school: 'berserk', name: '頭槌', max: 6, steps: HEADBUTT.steps, desc: () => bl('headbutt') ? `多撞暈 ${stepUp('headbutt')} 隻` : `大劍每砍 ${HEADBUTT.every} 刀，一頭撞暈面前 ${HEADBUTT.steps[0]} 隻怪`,
        totalDesc: () => `大劍每砍 ${HEADBUTT.every} 刀，一頭撞暈面前 ${blessVal('headbutt')} 隻怪` },
    shatter: { school: 'berserk', name: '迸裂', max: 6, steps: SHATTER.steps, desc: () => bl('shatter') ? `多濺 ${stepUp('shatter')} 隻` : `被大劍砍死的怪迸出碎片，濺傷身邊 ${SHATTER.steps[0]} 隻怪`,
        totalDesc: () => `被大劍砍死的怪迸出碎片，濺傷身邊 ${blessVal('shatter')} 隻怪` },
    lastStand: { school: 'berserk', name: '背水', max: 6, steps: LAST_STAND.steps, desc: () => bl('lastStand') ? `每波多 ${stepUp('lastStand')} 次` : `血量掉到 ${pct(LAST_STAND.below)} 以下時立刻狂怒（每波 ${LAST_STAND.steps[0]} 次）`,
        totalDesc: () => `血量掉到 ${pct(LAST_STAND.below)} 以下時立刻狂怒（每波 ${blessVal('lastStand')} 次）` },
    // ---- 傳說 ----
    // 鷹旗：軍團的魂。保住老兵比補新兵重要，這張讓「快死的那一個」撐下來
    aquila: { school: 'shieldwall', name: '鷹旗', legendary: true, max: 1, per: AQUILA.hp, desc: b => `你身邊的士兵受致命傷時撐住一次（每段怪海），留 ${pct(b.per)} 血` },
    // 反射盾：怪的遠程變成自己的武器 —— 盾兵越多、站在越前面，彈回去的越多
    reflectShield: { school: 'shieldwall', name: '反射盾', legendary: true, max: 1, per: REFLECT.mult, desc: () => '盾兵擋下的血彈原路彈回去，貫穿路上的怪' },
    // 三百壯士：人少而精推到極端
    spartans: { school: 'phalanx', name: '三百壯士', legendary: true, max: 1, per: 2.5, desc: () => '每種兵的人數上限減半，每個士兵血量與攻擊大增、體型變大' },
    // 方陣突擊：推進的極致 —— 不是主角衝（主角的位置只有玩家能動），是整排長槍兵往前撞出去
    phalanxCharge: { school: 'phalanx', name: '方陣突擊', legendary: true, max: 1, per: ASSAULT.every, desc: b => `你走動時，長槍兵每 ${b.per} 秒一起往前衝，撞飛路上的怪` },
    // 巨弩：不靠弩手人數，一台攻城弩貫穿整條線；有幾張弩陣的卡就多痛
    ballista: { school: 'crossbow', name: '巨弩', legendary: true, max: 1, per: BALLISTA.every, desc: b => `陣型後方架起一台巨弩，每 ${b.per} 秒射出一支巨箭，貫穿整條線` },
    // 千里弩：射程的上限打破 —— 遠處射你的血瞳、躲在後面的首領都射得到
    // 燕尾箭：換掉「千里弩」（射程遠到整個畫面：遠射的加強版，而且無趣）。打一隻變打四隻，火矢、爆裂箭、瀝青箭在裂出來的箭上照樣有
    swallowTail: { school: 'crossbow', name: '燕尾箭', legendary: true, max: 1, per: SWALLOW_TAIL.count, desc: b => `弩箭打中後裂成 ${b.per} 支小箭，射向附近的怪` },
    // 刀槍不入：維京傳說裡狂戰士不怕刀劍。狂怒變成「衝進怪堆的時間」；不延長狂怒 ——
    // 延長的話跟戰意、血怒、連斬疊在一起幾乎整局無敵
    unbreakable: { school: 'berserk', name: '刀槍不入', legendary: true, max: 1, per: 1, desc: () => '狂怒中血量不會掉到 1 以下（狂怒結束時剩多少就是多少）' },
    giantBlood: { school: 'berserk', name: '巨人之血', legendary: true, max: 1, per: GIANT.range, desc: () => '狂怒時身體變大，大劍跟著變長' },
    // 盾潮：盾牆站著挨打的那些傷害有地方去 —— 站多久、被打多兇，走的那一刻就轟多大；什麼時候放由玩家決定（第 8 條）
    shieldSurge: { school: 'shieldwall', name: '盾潮', legendary: true, max: 1, per: SHIELD_SURGE.mult, desc: () => '站定時盾兵挨的打都存進盾裡，你一走動就整排轟出去' },
    // 援軍：站定守陣，人從外面補進來（數量突破上限，第 19 條）；衝進來的那一路也撞怪
    reinforce: { school: 'shieldwall', name: '援軍', legendary: true, max: 1, per: REINFORCE.every, desc: () => `站定時每${secText(REINFORCE.every)}一名援軍盾兵從畫面外衝進陣裡` },
    // 橫掃千軍：推進的陣型最怕側面 —— 轉身的那一下整排槍跟著掃過去；閃躲本來就要轉向（第 7 條）
    pikeSwing: { school: 'phalanx', name: '橫掃千軍', legendary: true, max: 1, per: PIKE_SWING.mult, desc: () => '你轉向時，長槍兵整排橫掃過去' },
    // 槍芒：推進時槍尖本身就是武器，走到哪掃到哪
    lanceGleam: { school: 'phalanx', name: '槍芒', legendary: true, max: 1, per: LANCE_GLEAM.mult, desc: () => '你走動時，長槍兵的槍尖拖出槍芒，掃到的怪都受傷' },
    // 神射手：弩陣的箭雨散給一群，這張專打最硬的那一隻（首領、精英）
    marksman: { school: 'crossbow', name: '神射手', legendary: true, max: 1, per: MARKSMAN.every, desc: () => `一名弩手每${secText(MARKSMAN.every)}瞄準畫面上血最多的怪，一箭重創` },
    // 一窩蜂：明朝的火箭車。邊退邊射時整窩火箭撒向追兵
    rocketNest: { school: 'crossbow', name: '一窩蜂', legendary: true, max: 1, per: ROCKET_NEST.every, desc: () => `你走動時，每${secText(ROCKET_NEST.every)}弩手齊放一窩火箭` },
    // 狂吼：狂怒從「開始變強」變成一個爆點 —— 怒氣攢滿那一刻把貼身的整圈震開
    warCry: { school: 'berserk', name: '狂吼', legendary: true, max: 1, per: WAR_CRY.mult, desc: () => '狂怒爆發時大吼一聲，震傷、震飛身邊的怪' },
    // 燎原：狂戰帶著軍團一起瘋（狂戰和帶兵的派接在一起，第 20 條）
    rageSpread: { school: 'berserk', name: '燎原', legendary: true, max: 1, per: RAGE_SPREAD.rate, desc: () => '你狂怒時，身邊的士兵也跟著狂怒，出手快一倍' },
    // ---- 雙流派傳說（兩派都學會才出） ----
    shieldFury: { school: DUO_SCHOOL, duo: ['shieldwall', 'berserk'], name: '盾怒', legendary: true, max: 1, per: 4, desc: b => `盾兵每擋下一次攻擊，你的怒氣 +${b.per}` },
    // 怒射：狂怒時弩箭貫穿整排（弩陣打怪海、狂戰打近身，兩邊接在一起）
    furyVolley: { school: DUO_SCHOOL, duo: ['crossbow', 'berserk'], name: '怒射', legendary: true, max: 1, per: 1, desc: () => '你狂怒時，弩箭貫穿整排' },
    // 槍弩陣：換掉「蠍弩」（被弩手釘住的怪挨長槍加倍：要長槍兵剛好去捅那一隻，玩家管不了）。
    // 長槍在前面收割、弩手跟著齊放；火矢、瀝青箭、燕尾箭在這些箭上照樣有
    pikeShot: { school: DUO_SCHOOL, duo: ['phalanx', 'crossbow'], name: '槍弩陣', legendary: true, max: 1, per: 1, desc: () => '長槍兵每刺倒一隻怪，每名弩手立刻多射一支箭' },
});
function bashEvery() { return BASH.every * (1 - BASH.everyStep) ** Math.max(0, bl('shieldBash') - 1); }
function blockEvery() { return BLOCK.base - blessVal('ironWall'); }
function throwEvery() { return THROW.every * (1 - THROW.everyStep) ** Math.max(0, bl('spearThrow') - 1); }
function heavyChopMult() { return HEAVY_CHOP.mult + HEAVY_CHOP.multPer * Math.max(0, bl('heavyChop') - 1); }
function swordDamage() { return heroStrike(WARRIOR.swingDamage); }

// 戰士專屬成就的門檻
const WAR_ACHV = { veterans: 10, noLossWave: 10, javelinKills: 50, soloWave: 15 };

// 傳說「三百壯士」：每種兵的上限減半（至少 1 個；還沒學的兵種照樣 0）
const spartanCap = n => bl('spartans') && n > 0 ? Math.max(1, Math.floor(n / 2)) : n;
Object.assign(UNIT_TYPES, {
    // 精兵少而貴：第一張那一派的卡學會那種兵（2 個人），之後每張多 1 個人。有幾個人只看那一派疊幾張
    // face：左邊兵種頭像對準頭（見 UNIT_FACE_DEFAULT）
    Shieldman: { school: 'shieldwall', card: { cap: 2, capPer: 1, every: 6 }, capMod: spartanCap, cfg: () => CONFIG.shieldman, Cls: () => Shieldman, name: '盾兵', img: 'soldier_shield.webp', face: [50, 5, 150] },
    Spearman: { school: 'phalanx', card: { cap: 2, capPer: 1, every: 6 }, capMod: spartanCap, cfg: () => CONFIG.spearman, Cls: () => Spearman, name: '長槍兵', img: 'soldier_spear.webp', face: [50, 5, 150] },
    Crossbowman: { school: 'crossbow', card: { cap: 2, capPer: 1, every: 6 }, capMod: spartanCap, cfg: () => CONFIG.crossbowman, Cls: () => Crossbowman, name: '弩手', img: 'soldier_crossbow.webp', face: [50, 5, 150] },
});

CLASSES.warrior = {
    name: '戰士', title: '鐵血軍團長', portrait: 'warrior.webp', tagline: '少數精兵排成陣型，自己站最前線',
    unlock: 'wave20',
    // 成長全看卡片（同亡靈法師）：開局一個兵都沒有，開打前先選一張卡（見 resetGame），第一張就決定這局往哪走
    cardGrowth: true,
    startCards: [],
    // 標槍（全軍齊射再衝鋒）是槍陣「推進」的招式卡；槍陣第一張普通卡學會槍兵
    cards: ['Shieldman', 'Spearman', 'Crossbowman'], schools: ['shieldwall', 'phalanx', 'crossbow', 'berserk', 'soul'], ultSchool: 'phalanx',
    schoolLearn: {
        berserk: { name: '狂怒', icon: 'rage', text: `受傷、砍怪累積怒氣，滿了狂怒 ${WARRIOR.berserkTime} 秒：大劍整圈砍、受傷 -${pct(1 - WARRIOR.berserkTaken)}，之後虛脫 ${WARRIOR.exhaustTime} 秒` },
    },
    hero: { imageName: 'warrior', baseHealth: WARRIOR.baseHealth, moveSpeed: WARRIOR.moveSpeed, mightPer: 4, strikeBase: WARRIOR.swingDamage },
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        armor: { icon: 'plateArmor', name: '受到的傷害', max: 5, per: 0.04, costBase: 30, desc: m => `你受到的傷害 -${pct(m.per)}`, total: (m, lv) => `-${pct(m.per * lv)}` },
        // 解鎖傳說（unlock）：最破格的幾張要買了才會出現在卡池（同亡靈法師）
        unlockUnbreakable: { icon: 'unbreakable', name: '刀槍不入', unlock: 'unbreakable', max: 1, per: 1, costBase: 200, desc: () => '傳說「刀槍不入」加入卡池' },
        unlockBallista: { icon: 'ballista', name: '巨弩', unlock: 'ballista', max: 1, per: 1, costBase: 150, desc: () => '傳說「巨弩」加入卡池' },
        unlockSpartans: { icon: 'spartans', name: '三百壯士', unlock: 'spartans', max: 1, per: 1, costBase: 150, desc: () => '傳說「三百壯士」加入卡池' },
    },
    blockHeroHit: (p, src) => guardHero(p, src) || rageWardBlock(p),
    attack: (p, dt) => warriorSwing(p, dt),
    update: (dt) => warriorUpdate(dt),
    reset: () => { gameState.war = newWarState(); },
    // 每波開始：鷹旗重新可用
    onWaveStart: () => {
        for (const s of gameState.summons) if (s instanceof Soldier) s.aquilaUsed = false;
        warState().waveLosses = 0;
    },
    onWaveEnd: () => {
        if (gameState.currentWave >= WAR_ACHV.noLossWave && troopCount() > 0 && warState().waveLosses === 0) gameState.run.flags.warNoLoss = true;
    },
    onBossKill: () => { if (warState().berserkT > 0) gameState.run.flags.warBerserkBoss = true; },
    // 戰場遺跡：戰鼓祭壇＝全軍衝鋒（學會狂怒的話怒氣灌滿）；封印寶棺跟其他職業一樣是轉盤
    onRelic: (r) => {
        if (r.kind !== 'altar') return false;
        const p = gameState.player, w = warState();
        gameState.frenzyTimer = Math.max(gameState.frenzyTimer, RELIC_TYPES.altar.frenzy);
        w.chargeT = WARRIOR.javelin.chargeTime;
        w.exhaustT = 0;
        addRage(WARRIOR.rageMax);
        spawnFloatText(p.pos.x, p.pos.y - 34, '衝鋒！', '#FFAB40', 18, 1.1, 'javelin');
        addShake(5);
        Sfx.play('nova');
        return true;
    },
    // 成就（通關、速通、稀有祝福由 meta.js 照職業產生；這裡只列戰士自己做得到的事）
    achv: {
        win: '軍團凱旋', speed: ['強行軍', '閃電突擊', '神兵天降'],
        feats: [
            ['veterans', '百戰精兵', `陣型裡同時有 ${WAR_ACHV.veterans} 個百戰老兵`, 60,
                () => gameState.summons.filter(s => s.isAlive && s instanceof Soldier && s.vet >= WARRIOR.vetKills.length).length >= WAR_ACHV.veterans],
            ['noLoss', '寸土不讓', `第 ${stageOf(WAR_ACHV.noLossWave + 1)} 波以後，一整段怪海沒有任何士兵陣亡`, 40, () => !!gameState.run.flags.warNoLoss],
            ['berserkBoss', '血怒弒王', '狂怒中打倒首領', 40, () => !!gameState.run.flags.warBerserkBoss],
            ['javelin', '投槍如雨', `一次標槍齊射打倒 ${WAR_ACHV.javelinKills} 隻`, 50, () => gameState.run.novaBest >= WAR_ACHV.javelinKills],
            ['solo', '孤身陷陣', `一個兵都不帶，${clearedText(WAR_ACHV.soloWave)}`, 60, () => getSurvivedWaves() >= WAR_ACHV.soloWave && classDef().cards.every(t => schoolPoints(UNIT_TYPES[t].school) === 0)],
        ],
    },
    heroSpeedMult: () => warState().berserkT > 0 ? WARRIOR.berserkSpeed : warState().exhaustT > 0 ? WARRIOR.exhaustSpeed : 1,
    heroDamageTakenMult: () => ironHideTaken() * (1 - classMeta('armor')) * (warState().berserkT > 0 ? WARRIOR.berserkTaken : 1) * turtleTaken() * coverTaken(),
    onHeroHurt: (lostFrac, source) => { addRage(lostFrac * 100 * WARRIOR.ragePerHp); if (source && bl('coverFire')) coverFire(source); if (bl('lastStand')) lastStand(); },
    preventDeath: () => unbreakableSave(),
    drawHero: (ctx, p) => drawWarriorHud(ctx, p),
    drawHeroUnder: (ctx, p) => { drawUnbreakableRunes(ctx, p); drawAquila(ctx, p); drawPhalanxCover(ctx, p); },
    drawHeroOver: (ctx, p) => drawIronHideFlash(ctx, p),
    drawWorld: (ctx) => drawWarriorWorld(ctx),
    drawGround: (ctx) => { drawTars(ctx); drawBraces(ctx); drawCaltrops(ctx); drawWallGround(ctx); if (bl('ironChain')) drawChains(ctx, warState().lance); drawBowGround(ctx); drawSoldierRings(ctx); },
    // 盾牆：射向戰士的血彈碰到站在前排（沒退下來休息）的盾兵就被擋下，盾兵吃一點傷害；反射盾把它彈回去
    blockBolt: (b) => {
        let blocker = null;
        const r = WARRIOR.boltBlockRadius, rSq = r * r;
        summonGrid.forEachInRadius(b.pos, r, s => {
            if (!blocker && s.isAlive && s instanceof Shieldman && !s.resting && distanceSq(s.pos, b.pos) <= rSq) blocker = s;
        });
        if (!blocker) return false;
        blocker.takeDamage(blocker.maxHealth * WARRIOR.boltBlockCost);
        shieldFury(blocker);
        if (bl('reflectShield')) reflectBolt(b, blocker);
        return true;
    },
    // 老兵的擊殺數要跟著存檔：讀檔重建士兵時照兵種、依序把擊殺數還回去
    saveExtra: () => {
        const kills = {};
        for (const s of gameState.summons) if (s.isAlive && s instanceof Soldier && !s.temp) (kills[s.config.type] = kills[s.config.type] || []).push(s.kills);
        return { kills, rage: warState().rage };
    },
    loadExtra: (data) => {
        const left = { ...(data.kills || {}) };
        for (const s of gameState.summons) {
            if (!(s instanceof Soldier)) continue;
            const list = left[s.config.type];
            if (!list || !list.length) continue;
            s.kills = list.shift();
            s.vet = vetFromKills(s.kills);
            s.refreshStats();
            s.currentHealth = s.maxHealth;
        }
        warState().rage = data.rage || 0;
    },
    ultimate: {
        name: '標槍', icon: 'javelin', hint: '標槍：全軍朝最近的怪齊射，再衝鋒',
        use: () => useJavelin(),
    },
};

// still：戰士這一格有沒有站著不動（龜甲陣）；moving：這一格有沒有在走（挺進、方陣突擊）；
// shots：飛行中會貫穿的直線飛彈（反射的血彈、巨弩、怒射）；flyShields：擲出去還沒飛回來的盾；stunned：被盾擊暈住的怪
function newWarState() {
    return { waveLosses: 0, rage: 0, berserkT: 0, exhaustT: 0, berserkAt: -1, fx: 1, fy: 0, swingT: 0, swings: 0, chain: 0, chargeT: 0, tauntT: 0, tauntN: 0,
        still: false, spearT: 0, rainT: 0, assaultT: 0, ballistaT: 0, ballistaAim: 0, ballistaFiredAt: -9, aquilaAt: -9,
        shots: [], flyShields: [], tars: [], tarN: 0, braces: [], braceN: 0, skirmishN: 0, scars: [], caltrops: [], caltropT: 0,
        reinT: 0, swingRefA: null, pikeT: 0, gleamHit: new WeakMap(), snipeT: MARKSMAN.every, snipe: null, rocketT: 0, rockets: [],
        wall: { drumT: WAR_DRUM.every, beatAt: -9, hornT: RALLY_HORN.every, pitT: PITFALL.every, pits: [], toothT: WOLF_TOOTH.every, pincerT: PINCER.every,
            crushT: SHIELD_CRUSH.tick, crushTick: 0, towerT: TOWER_SHIELD.every, towers: [], rock: 0 },
        lance: { stepT: LOCKSTEP.every, whetT: WHET_SPEAR.every, spirits: [], chainT: 0, chains: [] },
        bow: { recoverN: 0, heavyN: 0, heavyLeft: 0, drops: [], moveT: 0, whistleT: WHISTLE.every, whistles: [], coverAt: -9, quillT: 0, ambushT: AMBUSH.every, kite: null },
        fury: { ward: 0, wardT: 0, axes: [], standWave: -1, standUsed: 0, shadow: null, stormA: 0, stormHit: [new WeakMap(), new WeakMap(), new WeakMap(), new WeakMap()] } };
}
function warState() { return gameState.war || (gameState.war = newWarState()); }
// 鐵甲（狂戰的卡）：受傷變少，被打中時甲上迸出火星、身體泛一下鋼色
function ironHideTaken() {
    if (!bl('ironHide')) return 1;
    const w = warState(), p = gameState.player;
    w.hideT = IRON_HIDE.flash;
    if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y - 8, IRON_HIDE.spark, IRON_HIDE.sparks, 90, 0.25, 2);
    introduceOnce('ironHide', '鐵甲', '被打中時甲上迸出火星：受到的傷害變少', IRON_HIDE.spark, 'plateArmor');
    return 1 - blessVal('ironHide');
}
function drawIronHideFlash(ctx, p) {
    const w = warState();
    if (!(w.hideT > 0) || !p.image) return;
    const s = p.drawScale || 1, iw = p.imageWidth * s, ih = p.imageHeight * s;
    ctx.save();
    ctx.globalAlpha = w.hideT / IRON_HIDE.flash;
    ctx.drawImage(getSprite(p.image, iw, ih, IRON_HIDE.tint, IRON_HIDE.strength, p.facingDirection < 0), p.pos.x - iw / 2, p.pos.y - ih / 2, iw, ih);
    ctx.restore();
}
function troopCount() { return classDef().cards.reduce((n, t) => n + gameState.units[t].count, 0); }
function isBoss(m) { return m instanceof BossMonster; }
// 護主：離戰士最近、這一下擋得動的盾兵衝過來擋
function guardHero(p, src) {
    if (!bl('wallGuard')) return false;
    let best = null, bd = GUARD.reach * GUARD.reach;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Shieldman) || s.resting || (s.guardReadyAt || 0) > worldTime) continue;
        const d = distanceSq(s.pos, p.pos);
        if (d < bd) { bd = d; best = s; }
    }
    if (!best) return false;
    best.guardReadyAt = worldTime + guardEvery();
    gameState.visualEffects.push(new GuardEffect(best, p, src));
    Sfx.play('hit');
    return true;
}
function vetFromKills(kills) { return WARRIOR.vetKills.filter(n => kills >= n).length; }
// 龜甲陣：戰士站著不動時全軍受傷打折
function coverTaken() { return (1 - blessVal('phalanxCover')) ** (warState().coverN || 0); }
function countCover(p) {
    const rSq = PHALANX_COVER.radius ** 2;
    let n = 0;
    for (const s of gameState.summons) if (s.isAlive && s instanceof Spearman && distanceSq(s.pos, p.pos) <= rSq) n++;
    return n;
}
// 並肩：戰士身邊一圈朝外的槍尖（木桿＋鐵槍頭），身邊的長槍兵越多、槍尖越多，慢慢轉
const COVER_SHAFT = '#8D6E63', COVER_TIP = '#ECEFF1';
function drawPhalanxCover(ctx, p) {
    const n = Math.min(warState().coverN || 0, PHALANX_COVER.drawn);
    if (!n) return;
    const C = PHALANX_COVER, cy = p.pos.y + p.imageHeight * 0.1;
    ctx.save();
    ctx.lineWidth = 1.4; ctx.strokeStyle = SHAPE_OUTLINE;
    for (let i = 0; i < n; i++) {
        const a = worldTime * 0.4 + i / C.drawn * Math.PI * 2;
        ctx.save();
        ctx.translate(p.pos.x + Math.cos(a) * C.ringR, cy + Math.sin(a) * C.ringR * 0.75);
        ctx.rotate(a);
        ctx.fillStyle = COVER_SHAFT; ctx.beginPath(); ctx.rect(-2, -1, C.len, 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = COVER_TIP; ctx.beginPath(); ctx.moveTo(C.len - 1, -3); ctx.lineTo(C.len + 6, 0); ctx.lineTo(C.len - 1, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
    ctx.restore();
}
function turtleTaken() { return bl('testudo') && warState().still ? TURTLE.taken : 1; }
// 被撞、被推（首領不吃控制，見 bosses.js 的 showImmune）
function shove(m, dx, dy, speed) {
    if (!m.isAlive) return;
    const d = Math.hypot(dx, dy) || 1;
    m.knockVel = { x: dx / d * speed, y: dy / d * speed };
}
// 雙流派「盾怒」：盾兵擋下一下，一顆橘色怒火從盾飛回戰士身上
function shieldFury(s) {
    if (!bl('shieldFury')) return;
    addRage(BLESSINGS.shieldFury.per);
    if (inView(s.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new RageSparkEffect(s.pos));
}

function addRage(amount) {
    const w = warState();
    if (!schoolLearned('berserk') || w.berserkT > 0 || w.exhaustT > 0) return;
    w.rage = Math.min(WARRIOR.rageMax, w.rage + amount * (1 + blessVal('rageGain')));
    if (w.rage < WARRIOR.rageMax) return;
    startBerserk(w);
}
function startBerserk(w) {
    w.rage = 0;
    w.exhaustT = 0;
    w.berserkT = berserkDuration();
    w.berserkAt = worldTime;
    const p = gameState.player;
    spawnParticles(p.pos.x, p.pos.y, BERSERK_COLOR, 36, 200, 0.7, 3);
    spawnFloatText(p.pos.x, p.pos.y - 40, '狂怒！', '#FFAB40', 20, 1.2, 'rage');
    addShake(8);
    if (bl('warCry')) warCry(p);
    Sfx.play('boss');
}

// ---------- 每格：陣型面向、狂怒計時、嘲諷、排位、各流派的定時招式 ----------
let soldierSeq = 0;
function warriorUpdate(dt) {
    const w = warState(), p = gameState.player;
    if (!p) return;
    w.hideT = Math.max(0, (w.hideT || 0) - dt);
    if (w.berserkT > 0) {
        w.berserkT -= dt;
        if (w.berserkT <= 0) {
            w.berserkT = 0;
            w.exhaustT = WARRIOR.exhaustTime;
            spawnFloatText(p.pos.x, p.pos.y - 40, '虛脫', '#B0BEC5', 15, 1.2);
            if (bl('rageWard')) { w.fury.ward = blessVal('rageWard'); w.fury.wardT = RAGE_WARD.time; }
        }
    }
    else if (w.exhaustT > 0) w.exhaustT = Math.max(0, w.exhaustT - dt);
    // 巨人之血：狂怒時身體變大
    p.drawScale = w.berserkT > 0 && bl('giantBlood') ? GIANT.scale : 1;
    w.chargeT = Math.max(0, w.chargeT - dt);
    // 衝鋒中：全軍腳下揚起塵土
    if (w.chargeT > 0 && gameState.particles.length < particleCap()) {
        for (const s of gameState.summons) if (s.isAlive && s instanceof Soldier && Math.random() < CHARGE_DUST_CHANCE) spawnParticles(s.pos.x - w.fx * 8, s.pos.y + 8 - w.fy * 8, CHARGE_DUST, 1, 30, 0.5, 4);
    }
    // 面向慢慢轉向移動方向
    const mv = getMoveVector();
    const wasStill = w.still;
    w.still = Math.hypot(mv.x, mv.y) <= 0.1;
    if (wasStill && !w.still && bl('shieldSurge')) releaseSurge(p);
    if (!w.still && bl('pikeSwing')) checkPikeSwing(w, Math.atan2(mv.y, mv.x), dt);
    w.coverN = bl('phalanxCover') ? countCover(p) : 0;
    if (w.coverN >= PHALANX_COVER.introAt) introduceOnce('phalanxCover', '並肩', '你身邊的長槍兵越多，你和他們受的傷越少', '#CFD8DC', 'phalanx');
    if (!w.still) {
        const cur = Math.atan2(w.fy, w.fx), want = Math.atan2(mv.y, mv.x);
        let d = want - cur;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const step = Math.sign(d) * Math.min(Math.abs(d), WARRIOR.turnRate * dt);
        w.fx = Math.cos(cur + step); w.fy = Math.sin(cur + step);
    }
    if (bl('spearForest')) { w.spearT -= dt; if (w.spearT <= 0) { w.spearT = SPEAR_WALL.every; spearWall(p, w); } }
    if (bl('arrowRain')) { w.rainT -= dt; if (w.rainT <= 0) { w.rainT = ARROW_RAIN.every; arrowRain(p); } }
    if (bl('phalanxCharge') && !w.still) { w.assaultT -= dt; if (w.assaultT <= 0 && phalanxAssault(w)) w.assaultT = ASSAULT.every; }
    if (bl('ballista')) { w.ballistaT -= dt; if (w.ballistaT <= 0 && fireBallista(p, w)) w.ballistaT = BALLISTA.every; }
    if (bl('reinforce') && w.still) { w.reinT -= dt; if (w.reinT <= 0) { w.reinT = REINFORCE.every; callReinforcement(p, w); } }
    if (bl('marksman')) updateMarksman(dt, w);
    if (bl('rocketNest') && !w.still) { w.rocketT -= dt; if (w.rocketT <= 0 && launchRockets(p, w)) w.rocketT = ROCKET_NEST.every; }
    if (bl('lanceGleam')) updateLanceGleam(w);
    updateRockets(dt, w);
    updateShots(dt);
    updateFlyShields(dt);
    updateTars(dt);
    updateBraces(dt);
    updateScars(dt, w);
    updateCaltrops(dt, w, p);
    updateWallExtras(dt, w, p);
    updateLanceExtras(dt, w, p);
    updateBowExtras(dt, w, p);
    updateFuryExtras(dt, w, p);
    // 盾兵每隔一下把身邊的怪的仇恨拉到自己身上
    w.tauntT -= dt;
    const taunt = w.tauntT <= 0;
    if (taunt) { w.tauntT = WARRIOR.tauntEvery; w.tauntN++; }
    // 排位：各兵種依加入順序排成一排排，盾兵最前；退下來休息的盾兵排在最後
    const groups = [[], [], [], []];
    const tauntR = WARRIOR.tauntRadius;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Soldier) || s.ambush) continue;
        groups[s.resting ? 3 : s.config.rank].push(s);
        if (taunt && s instanceof Shieldman && !s.resting) {
            monsterGrid.forEachInRadius(s.pos, tauntR, m => { if (m.isAlive) m.taunt(s, WARRIOR.tauntTime); });
        }
    }
    // 龜甲陣：站著不動時戰士回血（身上冒小小的綠色光點）
    if (bl('testudo') && w.still && p.currentHealth < p.maxHealth) {
        p.heal(p.maxHealth * TURTLE.regen * dt);
        if (Math.random() < dt * 6) spawnParticles(p.pos.x + randomInRange(-10, 10), p.pos.y, '#A5D6A7', 1, 25, 0.6, 3);
    }
    // 龜甲陣：站著不動時，前排的盾兵收攏成一圈圍住戰士（從面向那一側開始排）
    if (bl('testudo') && w.still && groups[0].length) {
        const ring = groups[0].sort((a, b) => a.uid - b.uid), R = TURTLE.ringR + ring.length * TURTLE.ringPer, a0 = Math.atan2(w.fy, w.fx);
        ring.forEach((s, i) => { const a = a0 + i * Math.PI * 2 / ring.length; s.slot.x = p.pos.x + Math.cos(a) * R; s.slot.y = p.pos.y + Math.sin(a) * R; });
        groups[0] = [];
    }
    // 戰士站在陣型中間：盾兵、長槍從前方 frontDist 往後排，弩手、休息的盾兵從後方 rearDist 往後排
    const rx = -w.fy, ry = w.fx;
    let row = 0;
    groups.forEach((g, gi) => {
        if (gi === 2) row = 0;
        const start = gi < 2 ? WARRIOR.frontDist : -WARRIOR.rearDist;
        g.sort((a, b) => a.uid - b.uid);
        for (let i = 0; i < g.length; i += WARRIOR.rowSize) {
            const n = Math.min(WARRIOR.rowSize, g.length - i);
            const d = start - row * WARRIOR.rowGap;
            for (let j = 0; j < n; j++) {
                const lat = (j - (n - 1) / 2) * WARRIOR.colGap;
                g[i + j].slot.x = p.pos.x + w.fx * d + rx * lat;
                g[i + j].slot.y = p.pos.y + w.fy * d + ry * lat;
            }
            row++;
        }
    });
}

// ---------- 戰士本人：大劍橫掃 ----------
function warriorSwing(p, dt) {
    const w = warState(), rage = w.berserkT > 0;
    w.swingT -= dt * (rage ? WARRIOR.berserkSwingRate : w.exhaustT > 0 ? WARRIOR.exhaustSwingRate : 1);
    if (w.swingT > 0) return;
    const range = WARRIOR.swingRange * (rage ? WARRIOR.berserkRange : 1) * (1 + blessVal('rageCleave')) * (rage && bl('giantBlood') ? GIANT.range : 1);
    // 狂怒時整圈都砍；平常只砍面向前方
    const halfArc = rage ? Math.PI : WARRIOR.swingArc / 2;
    const hits = [];
    monsterGrid.forEachTouching(p.pos, range, m => { if (m.isAlive && !m.stealthed && touchesSector(p.pos, w.fx, w.fy, halfArc, range, m)) hits.push(m); });
    if (!hits.length) { w.chain = 0; return; }
    w.swingT = WARRIOR.swingInterval;
    w.swings++;
    const chop = bl('heavyChop') > 0 && w.swings % HEAVY_CHOP.every === 0;
    const dmg = swordDamage() * (chop ? heavyChopMult() : 1);
    let kills = 0;
    for (const m of hits) {
        m.takeDamage(dmg);
        if (rage && bl('rageScar')) carveScar(w, m);
        if (!m.isAlive) { kills++; if (bl('shatter')) shatter(m.pos); }
        else if (chop) shove(m, m.pos.x - p.pos.x, m.pos.y - p.pos.y, HEAVY_CHOP.knock);
    }
    if (bl('followStab')) followStab(p, hits);
    // 大劍親手砍死的怪回血：站最前線又沒有波間回血，戰士要靠打下去撐住
    if (kills > 0 && p.currentHealth < p.maxHealth) {
        const heal = Math.max(1, Math.round(p.maxHealth * Math.min(WARRIOR.killHealMax, kills * WARRIOR.killHeal)));
        p.heal(heal);
        spawnFloatText(p.pos.x, p.pos.y - 26, `+${formatNumberK(heal)}`, '#81C784', 12, 0.6);
    }
    // 連斬：狂怒中砍死了怪，下一刀馬上接上
    if (rage && bl('chainSlash') && kills > 0) {
        w.swingT = CHAIN_CUT_DELAY;
        w.chain++;
        if (w.chain % 3 === 0) spawnFloatText(p.pos.x, p.pos.y - 48, `連斬 ×${w.chain}`, BERSERK_COLOR, 14, 0.7, 'chainSlash');
    } else w.chain = 0;
    addRage(hits.length * WARRIOR.ragePerHit);
    if (bl('whirlwind') && w.swings % WHIRLWIND.every === 0) whirlwind(p, range);
    if (bl('throwAxe') && w.swings % THROW_AXE.every === 0) throwAxes(p, w);
    if (rage && bl('thunderChop') && w.swings % THUNDER_CHOP.every === 0) thunderChop(p);
    if (bl('headbutt') && w.swings % HEADBUTT.every === 0) headbutt(p);
    if (rage && bl('shadowBerserker') && w.fury.shadow) shadowSwing(w.fury.shadow, range);
    const a = Math.atan2(w.fy, w.fx);
    gameState.visualEffects.push(new GreatswordSweepEffect(p, a, halfArc, range, rage, w.swings % 2 === 0));
    if (rage && bl('swordWave')) swordWave(p, w);
    if (chop) {
        const cx = p.pos.x + w.fx * range * 0.6, cy = p.pos.y + w.fy * range * 0.6;
        gameState.visualEffects.push(new HeavyChopEffect({ x: cx, y: cy }, a, range));
        addShake(3);
    }
    Sfx.play('hit');
}
// 劍痕：刻在怪身上（跟著牠走；牠倒下就留在倒下的地方），時間到在那裡炸開
function carveScar(w, m) {
    if (w.scars.some(s => s.m === m)) return;
    w.scars.push({ m, x: m.pos.x, y: m.pos.y, t: RAGE_SCAR.delay, rot: Math.random() * Math.PI });
}
function updateScars(dt, w) {
    for (let i = w.scars.length - 1; i >= 0; i--) {
        const s = w.scars[i];
        if (s.m.isAlive) { s.x = s.m.pos.x; s.y = s.m.pos.y; }
        if ((s.t -= dt) > 0) continue;
        w.scars.splice(i, 1);
        scarBlast(s);
    }
}
function scarBlast(s) {
    const R = rageScarRadius(), dmg = swordDamage() * RAGE_SCAR.share;
    monsterGrid.forEachTouching(s, R, o => {
        if (!o.isAlive) return;
        o.takeDamage(dmg);
    });
    if (inView(s)) {
        gameState.visualEffects.push(new ScarBlastEffect(s, R));
        spawnParticles(s.x, s.y, RAGE_SCAR.glow, RAGE_SCAR.shards, 120, 0.3, 2);
    }
    introduceOnce('rageScar', '劍痕', '狂怒中大劍砍中的怪留下劍痕，一會兒就炸開', CHARGE_ORANGE, 'rageScar');
}
// 一道彎刀口：沿 a 方向、半長 len，中間寬 len×gashWidth、往法線彎 len×gashBend；深色描邊、填 fill，中間沿弧一道 core 粗的亮芯
// （二次曲線的中點在弦中點與控制點的正中間，所以控制點要放兩倍的偏移）
function gashPath(ctx, x, y, len, a, wid, bend) {
    const c = Math.cos(a), sn = Math.sin(a), nx = -sn, ny = c;
    ctx.beginPath();
    ctx.moveTo(x - c * len, y - sn * len);
    ctx.quadraticCurveTo(x + nx * 2 * (bend + wid), y + ny * 2 * (bend + wid), x + c * len, y + sn * len);
    ctx.quadraticCurveTo(x + nx * 2 * (bend - wid), y + ny * 2 * (bend - wid), x - c * len, y - sn * len);
    ctx.closePath();
}
function drawGash(ctx, x, y, len, a, fill, core, coreW) {
    const S = RAGE_SCAR, c = Math.cos(a), sn = Math.sin(a), bend = len * S.gashBend;
    gashPath(ctx, x, y, len, a, len * S.gashWidth, bend);
    ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = S.gashLine; ctx.stroke();
    ctx.strokeStyle = core; ctx.lineWidth = coreW;
    const cl = len * S.coreLen;
    ctx.beginPath(); ctx.moveTo(x - c * cl, y - sn * cl); ctx.quadraticCurveTo(x - sn * 2 * bend, y + c * 2 * bend, x + c * cl, y + sn * cl); ctx.stroke();
}
function scarLen(s) { return Math.max(RAGE_SCAR.size, (s.m.radius || 0) * RAGE_SCAR.body); }
function drawScars(ctx, w) {
    const S = RAGE_SCAR;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const s of w.scars) {
        if (!inView(s)) continue;
        const k = 1 - s.t / S.delay, len = scarLen(s) * (1 + S.swell * k);
        // 越接近炸開，刀口裡的亮芯越粗、越白
        const core = k < S.hotAt ? BERSERK_COLOR : S.glow, coreW = S.core * (1 + S.swell * 2 * k);
        for (const a of [s.rot, s.rot + Math.PI / 2]) drawGash(ctx, s.x, s.y, len, a, CHARGE_ORANGE, core, coreW);
    }
    ctx.restore();
}
// 劍痕炸開：兩道刀口沿原方向劈長成兩道劍光（半長到範圍的 flashLen 倍再縮），一圈光環從 ringFrom 長到打得到的範圍（正圓）
class ScarBlastEffect extends TimedEffect {
    constructor(s, r) { super({ x: s.x, y: s.y }, RAGE_SCAR.blast); this.r = r; this.rot = s.rot; }
    draw(ctx) {
        const S = RAGE_SCAR, k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.r;
        ctx.save();
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        const rr = R * (S.ringFrom + (1 - S.ringFrom) * Math.min(1, k * 2));
        for (const [col, lw] of [[SHAPE_OUTLINE, S.outline], [CHARGE_ORANGE, S.line]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke(); }
        const len = R * S.flashLen * Math.sin(Math.min(1, k * 1.5) * Math.PI / 2);
        for (const a of [this.rot, this.rot + Math.PI / 2]) drawGash(ctx, x, y, len, a, BERSERK_COLOR, S.glow, S.core * (1 + S.swell * 2) * (1 - k));
        ctx.restore();
    }
}
// ---------- 大招：標槍齊射，然後衝鋒 ----------
function useJavelin() {
    const p = gameState.player, w = warState(), J = WARRIOR.javelin;
    // 自動放：轉向最近的怪再擲（面向是走路的方向，邊退邊放的話會擲向空地）；附近沒有怪就先留著
    const aim = monsterGrid.nearestShared(p.pos, J.length);
    if (!aim) return false;
    const ax = aim.pos.x - p.pos.x, ay = aim.pos.y - p.pos.y, ad = Math.hypot(ax, ay) || 1;
    w.fx = ax / ad; w.fy = ay / ad;
    const soldiers = gameState.summons.filter(s => s.isAlive && s instanceof Soldier);
    const dmg = (swordDamage() + soldiers.reduce((n, s) => n + s.attack, 0)) * J.share;
    const halfW = J.width / 2, start = { x: p.pos.x - w.fx * J.back, y: p.pos.y - w.fy * J.back };
    let kills = 0;
    // 一整排標槍（身後 back 的兵也擲）掃過的帶子：碰到牠的身體就中，飛到牠那裡才扣血（等速飛出去，越遠越晚）
    for (const m of gameState.monsters) {
        if (!m.isAlive || m.stealthed || !touchesBand(start, w.fx, w.fy, J.length + J.back, halfW, m)) continue;
        const along = (m.pos.x - p.pos.x) * w.fx + (m.pos.y - p.pos.y) * w.fy;
        afterDelay(J.flight * Math.max(0, along) / J.length, () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (!m.isAlive) { kills++; gameState.run.novaBest = Math.max(gameState.run.novaBest, kills); }
        });
    }
    // 每個士兵（和戰士自己）各丟一根：畫面上看得到一整排標槍飛出去
    const throwers = [p, ...soldiers];
    gameState.visualEffects.push(new JavelinEffect(throwers.map(t => ({ x: t.pos.x, y: t.pos.y })), w.fx, w.fy, J.length, J.flight));
    w.chargeT = J.chargeTime;
    gameState.frenzyTimer = Math.max(gameState.frenzyTimer, J.chargeTime);
    gameState.ultCooldown = J.cooldown;
    spawnFloatText(p.pos.x, p.pos.y - 34, '衝鋒！', '#FFCC80', 18, 1.1, 'javelin');
    // 戰吼：從戰士身上衝出兩圈橘金衝擊波
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 20, r1: 160, life: 0.55, color: CHARGE_ORANGE, width: 9 });
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 10, r1: 100, life: 0.4, color: '#FFCC80', width: 5, delay: 0.1 });
    addShake(6);
    Sfx.play('nova');
    gameState.run.novas++;
    stats().novas++;
    return true;
}

// ---------- 士兵 ----------
class Soldier extends SummonUnit {
    constructor(x, y, config, level, playerTransform) {
        super(x, y, config, level, playerTransform);
        this.uid = ++soldierSeq;
        this.kills = 0;
        this.vet = 0;
        this.resting = false;
        this.slot = { x, y };
        this.blockT = 0;
        this.shieldThrowT = 0;
        // 盾擊、投槍的計時錯開：同一種兵不會整排同一格出手
        this.bashT = Math.random() * BASH.every;
        this.throwT = Math.random() * THROW.every;
        this.dash = null;
    }
    computeStats() {
        super.computeStats();
        // SummonUnit 的建構子會先算一次數值，那時還沒設 vet
        const v = (1 + (this.vet || 0) * WARRIOR.vetBonus) * (bl('spartans') ? BLESSINGS.spartans.per : 1);
        this.maxHealth = Math.round(this.maxHealth * v);
        this.attack *= v;
        if (bl('spartans')) this.drawScale *= SPARTAN_SCALE;
        this.attackRangeSq = this.attackRange * this.attackRange;
        // 磐石每格從這兩個基準放大（update 裡），重算數值（升老兵）時跟著更新
        this.atkBase = this.attack;
        this.scaleBase = this.drawScale;
    }
    // 燕尾箭：從打中的地方往最近的幾隻別的怪各射一支小箭（像燕子尾巴一樣散開）；附近沒有別的怪就不裂
    splitBolt(hit) {
        const S = SWALLOW_TAIL, rSq = S.range * S.range, near = [];
        monsterGrid.forEachInRadius(hit.pos, S.range, o => { if (o !== hit && o.isAlive && !o.stealthed && distanceSq(o.pos, hit.pos) <= rSq) near.push(o); });
        if (!near.length) return;
        near.sort((a, b) => distanceSq(a.pos, hit.pos) - distanceSq(b.pos, hit.pos));
        this.splitOwner ??= { healFromDamage: d => this.healFromDamage(d), onHit: mm => this.onHit(mm, true) };
        const style = bl('fireArrow') ? 'splitFireBolt' : 'splitBolt';
        for (let i = 0; i < Math.min(S.count, near.length); i++) {
            const pr = getProjectileFromPool();
            pr.init(hit.pos.x, hit.pos.y, near[i], this.config, this.attack * S.share, this.splitOwner, 0, false);
            pr.style = style;
            gameState.projectiles.push(pr);
        }
        if (inView(hit.pos)) spawnParticles(hit.pos.x, hit.pos.y, STEEL_LIGHT, 5, 70, 0.25, 2);
    }
    update(deltaTime) {
        if (!this.isAlive) return;
        this.tickFlash(deltaTime);
        // 援軍：時間到退場；剛來的那一段先衝進陣裡
        if (this.temp && worldTime >= this.temp) { this.leave(); return; }
        if (this.charge) { this.updateCharge(deltaTime); return; }
        const w = warState(), p = this.playerTransform, type = this.config.type;
        if (type === 'Shieldman' && bl('bedrock')) {
            const g = w.wall.rock;
            this.attack = this.atkBase * (1 + BEDROCK.atk * g);
            this.drawScale = this.scaleBase * (1 + BEDROCK.scale * g);
        }
        // 挺進：戰士在走的時候長槍出得快
        const advance = type === 'Spearman' && !w.still ? 1 + blessVal('spearAdvance') : 1;
        this.attackCooldown -= deltaTime * (gameState.frenzyTimer > 0 ? CONFIG.nova.frenzyAttackRate : 1) * advance * (raging(this) ? RAGE_SPREAD.rate : 1);
        if (this.blockT > 0) this.blockT -= deltaTime;
        // 方陣突擊：衝刺中只管往前撞
        if (this.dash) { this.updateDash(deltaTime); return; }
        // 三線輪替：盾兵殘血退到後排回血，回滿再上前
        if (type === 'Shieldman') {
            if (!this.resting && this.currentHealth < this.maxHealth * WARRIOR.rotateBelow) { this.resting = true; this.target = null; }
            if (this.resting) {
                this.currentHealth = Math.min(this.maxHealth, this.currentHealth + this.maxHealth * WARRIOR.rotateRegen * deltaTime);
                if (this.currentHealth >= this.maxHealth * WARRIOR.rotateBackAbove) this.resting = false;
            }
        }
        // 找目標：近戰只追離自己位置不遠的（守住陣型），弩手打射程內最近的
        if (this.target && (!this.target.isAlive || this.target.stealthed)) this.target = null;
        const ranged = type === 'Crossbowman';
        if (!this.resting && (!this.target || (frameNo + this.uid) % TARGET_SEARCH_FRAMES === 0)) {
            const from = ranged ? this.pos : this.slot;
            const r = ranged ? this.attackRange : WARRIOR.engageRadius + this.attackRange;
            const m = monsterGrid.nearestShared(from, gameState.straggling ? STRAGGLER_SEARCH_RADIUS : r);
            this.target = m && m.isAlive && !m.stealthed ? m : null;
        }
        if (type === 'Shieldman' && bl('shieldBash') && !this.resting) this.tryBash(deltaTime);
        if (type === 'Shieldman' && bl('shieldThrow') && !this.resting) this.tryShieldThrow(deltaTime);
        if (type === 'Spearman' && bl('spearThrow')) this.tryThrow(deltaTime);
        if (type === 'Spearman' && bl('turnStab')) this.tryTurnStab(deltaTime, w);
        if (type === 'Spearman' && bl('hookSpear')) this.tryHook(deltaTime);
        if (ranged && bl('fanShot')) this.tryFanShot(deltaTime);
        // 移動：近戰走到目標身邊，其他時候回自己的位置；離位置太遠加速歸隊，遠到出了畫面直接傳送
        let gx = this.slot.x, gy = this.slot.y;
        if (this.target && !ranged) {
            const dSq = distanceSq(this.pos, this.target.pos);
            if (dSq > this.attackRangeSq * 0.8) { gx = this.target.pos.x; gy = this.target.pos.y; } else { gx = this.pos.x; gy = this.pos.y; }
        }
        // 三種兵看到首領的預警、地上的毒池與詛咒地面都退到圈外，炸完（池子散了）再回去：弩本來就是遠程；
        // 長槍兵、盾兵退到預警外搆得到圈邊的怪，站在毒池正中間的怪要等牠走出來才打得到（站進去硬吃更虧：詛咒地面一局燒死十幾隻）。
        // 最終首領的新星一下就把貼身的整排炸光（方陣派打最終首領 189 秒死 155 隻；弩手 45 血，開打 4 隻、之後一直只剩 0～2 隻）。
        // 盾兵也躲：格擋一次只擋一下，一張卡一隻、三十幾隻擠在首領腳邊時，新星接彈幕五秒內全滅，之後每 6 秒才補一隻，
        // 盾牆的火力（盾震、盾擊、擲盾全靠盾兵）掉到一成，最終首領打兩分多鐘被耗死（wr7a 盾牆 12/16，輸的 4 局全是這樣）
        // 要去的地方也不能在危險裡：毒池、詛咒地面會留好幾秒，只看自己站的位置的話，走出去之後陣型位置還在池裡，又走回去
        const out = dangerExit(this.pos, DODGE_MARGIN) || dangerExit({ x: gx, y: gy }, DODGE_MARGIN);
        if (out) { gx = out.x; gy = out.y; }
        const dpx = p.pos.x - this.pos.x, dpy = p.pos.y - this.pos.y;
        if (dpx * dpx + dpy * dpy > SUMMON_TELEPORT_DIST * SUMMON_TELEPORT_DIST && !inView(this.pos)) {
            this.pos.x = this.slot.x; this.pos.y = this.slot.y; this.target = null;
        }
        const dx = gx - this.pos.x, dy = gy - this.pos.y, dist = Math.hypot(dx, dy);
        if (dist > 2) {
            const far = Math.hypot(this.slot.x - this.pos.x, this.slot.y - this.pos.y) > WARRIOR.regroupDist && !this.target;
            // 跟著戰士行軍時要跟得上：歸隊的速度至少是戰士的 marchMult 倍，不然邊走邊掉隊、陣型排不起來
            const base = this.target ? this.moveSpeed : Math.max(this.moveSpeed, p.moveSpeed * WARRIOR.marchMult);
            const speed = base * (w.chargeT > 0 ? WARRIOR.javelin.chargeSpeed : 1) * (far ? WARRIOR.regroupMult : 1);
            const step = Math.min(dist, speed * deltaTime);
            this.pos.x += dx / dist * step;
            this.pos.y += dy / dist * step;
            if (Math.abs(dx) > 0.5) this.facingDirection = dx > 0 ? 1 : -1;
        } else if (!this.target) {
            // 站定時跟陣型面向同一邊
            this.facingDirection = w.fx >= 0 ? 1 : -1;
        }
        if (this.target && this.attackCooldown <= 0 && distanceSq(this.pos, this.target.pos) <= this.attackRangeSq) {
            this.facingDirection = this.target.pos.x >= this.pos.x ? 1 : -1;
            this.attackTarget();
        }
    }
    // 盾擊：面前有怪就用盾撞過去
    tryBash(dt) {
        this.bashT -= dt;
        const t = this.target;
        if (this.bashT > 0 || !t || !t.isAlive) return;
        const reach = this.attackRange + BASH.reach + t.radius;
        if (distanceSq(this.pos, t.pos) > reach * reach) return;
        this.bashT = bashEvery();
        const hit = this.attack * BASH.mult;
        t.takeDamage(hit);
        this.onHit(t);
        shove(t, t.pos.x - this.pos.x, t.pos.y - this.pos.y, BASH.knock);
        if (t.isAlive) t.stun(BASH.stun);
        if (inView(this.pos)) gameState.visualEffects.push(new ShieldBashEffect(this, t.pos));
    }
    // 鼓點：跟著鼓點朝手邊的怪補一下（盾刃照樣掃）；手邊沒怪就不打
    drumStrike() {
        if (!this.isAlive || this.resting) return;
        const t = this.target, reach = this.attackRange + WAR_DRUM.pad;
        if (!t || !t.isAlive || t.stealthed || distanceSq(this.pos, t.pos) > (reach + t.radius) ** 2) return;
        t.takeDamage(this.attack * WAR_DRUM.mult);
        this.onHit(t);
        if (bl('shieldEdge')) this.edgeSweep(t, this.attack * SHIELD_EDGE.share);
        if (inView(this.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new ShieldBashEffect(this, t.pos));
    }
    // 投槍：刺不到的怪就擲一根短槍過去，落地才扣血。投得到首領就先投首領（同弩兵）：
    // 最終首領站在遠處一直叫骷髏，投最近的話全投在骷髏身上
    tryThrow(dt) {
        this.throwT -= dt;
        if (this.throwT > 0) return;
        let best = null, bd = THROW.range * THROW.range, boss = null, bossD = 0;
        const minSq = this.attackRangeSq;
        monsterGrid.forEachInRadius(this.pos, THROW.range, m => {
            if (!m.isAlive || m.stealthed) return;
            const d = distanceSq(this.pos, m.pos);
            if (d <= minSq || d >= THROW.range * THROW.range) return;
            if (m.isBoss && !boss) { boss = m; bossD = d; }
            if (d < bd) { bd = d; best = m; }
        });
        if (boss) { best = boss; bd = bossD; }
        if (!best) return;
        this.throwT = throwEvery();
        const m = best, dmg = this.attack * THROW.mult, flight = Math.sqrt(bd) / THROW.speed;
        gameState.visualEffects.push(new ThrownSpearEffect(this.pos, m, flight));
        afterDelay(flight, () => { if (m.isAlive && this.isAlive) { m.takeDamage(dmg); this.onHit(m); } });
    }
    // 擲盾：主角站定時每隻盾兵定時擲向最近的怪（還沒飛回來不會再擲）。條件只看主角停不停（玩家自己掌控），
    // 不看盾兵手邊有沒有怪：那取決於盾兵站在哪（docs/balance.md 第七節第 8 條）
    tryShieldThrow(dt) {
        this.shieldThrowT -= dt;
        if (this.shieldThrowT > 0 || this.shieldOut || !warState().still) return;
        const m = monsterGrid.nearestShared(this.pos, shieldThrowRange());
        if (!m || !m.isAlive || m.stealthed) return;
        this.shieldThrowT = SHIELD_THROW.every;
        this.shieldOut = true;
        warState().flyShields.push({ x: this.pos.x, y: this.pos.y - SHIELD_HAND_LIFT, tx: m.pos.x, ty: m.pos.y, back: false, hit: new Set(), owner: this,
            dmg: this.attack * SHIELD_THROW.share, spin: 0, trail: [] });
    }
    // 方陣突擊：往陣型面向衝一段，撞到的怪挨打、被撞飛（每隻只撞一次）
    startDash(fx, fy) { this.dash = { t: ASSAULT.time, vx: fx * ASSAULT.speed, vy: fy * ASSAULT.speed, hit: new Set() }; }
    updateDash(dt) {
        const d = this.dash;
        d.t -= dt;
        this.pos.x += d.vx * dt; this.pos.y += d.vy * dt;
        this.facingDirection = d.vx >= 0 ? 1 : -1;
        const reach = this.radius + ASSAULT.hitPad;
        monsterGrid.forEachTouching(this.pos, reach, m => {
            if (!m.isAlive || d.hit.has(m)) return;
            const r = reach + m.radius;
            if (distanceSq(this.pos, m.pos) > r * r) return;
            d.hit.add(m);
            const hit = this.attack * ASSAULT.mult;
            m.takeDamage(hit);
            this.onHit(m);
            shove(m, d.vx, d.vy, ASSAULT.knock, hit, 0);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, STEEL_LIGHT, 5, 80, 0.3, 2.5);
        });
        if (gameState.particles.length < particleCap() && Math.random() < 0.6) spawnParticles(this.pos.x - d.vx * 0.03, this.pos.y + 8, CHARGE_DUST, 1, 30, 0.45, 4);
        if (d.t <= 0) this.dash = null;
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const c = this.config, w = warState();
        let dmg = this.attack;
        if (c.type === 'Crossbowman') {
            // 射程內有首領，第一支先射首領（齊射的其他支照舊射最近的）：最終首領站在遠處一直叫骷髏，
            // 只射最近的話箭全落在骷髏身上，弩兵派打最終首領 240 秒打不完（第 20 波首領 35 秒）。同精靈的箭
            let boss = null;
            if (!t.isBoss) monsterGrid.forEachInRadius(this.pos, this.attackRange, m => { if (!boss && m.isAlive && m.isBoss && !m.stealthed && distanceSq(this.pos, m.pos) <= this.attackRangeSq) boss = m; });
            const targets = [boss || t];
            const extra = bl('bowVolley');
            if (extra > 0) {
                const others = [];
                const rSq = this.attackRangeSq;
                monsterGrid.forEachInRadius(this.pos, this.attackRange, m => { if (m.isAlive && m !== t && !m.stealthed && distanceSq(this.pos, m.pos) <= rSq) others.push(m); });
                others.sort((a, b) => distanceSq(this.pos, a.pos) - distanceSq(this.pos, b.pos));
                for (let i = 0; i < extra; i++) targets.push(others[i] || t);
            }
            // 怒射：狂怒時射出去的弩箭一路貫穿
            const pierce = bl('furyVolley') && w.berserkT > 0;
            for (const target of targets) {
                if (pierce) {
                    const aim = leadPoint(this.pos.x, this.pos.y, target, c.projectileSpeed * FURY_BOLT_SPEED);
                    const dx = aim.x - this.pos.x, dy = aim.y - this.pos.y, d = Math.hypot(dx, dy) || 1;
                    addShot({ x: this.pos.x, y: this.pos.y, dx: dx / d, dy: dy / d, speed: c.projectileSpeed * FURY_BOLT_SPEED, range: this.attackRange * FURY_BOLT.reach, width: FURY_BOLT.width, dmg, sprite: 'furyBolt', owner: this });
                    continue;
                }
                const pr = getProjectileFromPool();
                pr.init(this.pos.x, this.pos.y, target, c, dmg, this, 0, false);
                if (bl('fireArrow')) pr.style = 'fireBolt';
                gameState.projectiles.push(pr);
                if (bl('windCut')) windCut(this, target);
            }
        } else {
            if (c.bigMult && (isBoss(t) || t.flying || t.radius >= c.bigRadius)) dmg *= c.bigMult;
            if (this.whet > 0) {
                this.whet--;
                dmg *= WHET_SPEAR.mult;
                if (inView(t.pos)) spawnParticles(t.pos.x, t.pos.y - 6, LEGION_GOLD, 6, 90, 0.3, 2.5);
            }
            t.takeDamage(dmg);
            this.healFromDamage(dmg);
            this.onHit(t);
            let reachEnd = t.pos;
            if (c.type === 'Shieldman' && bl('shieldEdge')) this.edgeSweep(t, this.attack * SHIELD_EDGE.share);
            if (c.type === 'Spearman') {
                if (bl('spearBrace') && ++warState().braceN % BRACE.every === 0) plantBrace(t.pos, Math.atan2(t.pos.y - this.pos.y, t.pos.x - this.pos.x) + Math.PI / 2, this.attack * braceDps());
                if (bl('spearRam') && (this.ramN = (this.ramN || 0) + 1) % SPEAR_RAM.every === 0) spearRam(this, t);
                if (bl('spearFlurry') && (this.flurryN = (this.flurryN || 0) + 1) % SPEAR_FLURRY.every === 0) this.spearFlurry(t);
                if (bl('fireLance') && (this.fireN = (this.fireN || 0) + 1) % FIRE_LANCE.every === 0) this.fireLance(t);
                if (bl('spearFlower') && (this.flowerN = (this.flowerN || 0) + 1) % SPEAR_FLOWER.every === 0) this.spearFlower(t);
                const pierce = bl('spearSweep');
                if (pierce > 0) {
                    // 掃槍：順著刺的方向再串起後面的怪
                    const ux = t.pos.x - this.pos.x, uy = t.pos.y - this.pos.y, ud = Math.hypot(ux, uy) || 1;
                    const behind = [];
                    monsterGrid.forEachInRadius(t.pos, SPEAR_PIERCE_RADIUS, m => {
                        if (m === t || !m.isAlive || distanceSq(t.pos, m.pos) > SPEAR_PIERCE_RADIUS * SPEAR_PIERCE_RADIUS) return;
                        if ((m.pos.x - t.pos.x) * ux + (m.pos.y - t.pos.y) * uy < -ud * 4) return;
                        behind.push(m);
                    });
                    behind.sort((a, b) => distanceSq(t.pos, a.pos) - distanceSq(t.pos, b.pos));
                    for (const m of behind.slice(0, pierce)) { m.takeDamage(dmg); this.onHit(m); reachEnd = m.pos; }
                }
                if (inView(this.pos)) gameState.visualEffects.push(new SpearThrustEffect(this.pos, reachEnd));
            } else if (inView(this.pos)) {
                gameState.visualEffects.push(new ShieldStrikeEffect(this.pos, t.pos));
            }
        }
        this.attackCooldown = 1 / this.attackSpeed;
    }
    // 連刺：規則見 SPEAR_FLURRY；每一槍左右錯開一點，看得出是一串快刺
    spearFlurry(t) {
        const F = SPEAR_FLURRY, n = flurryCount(), dmg = this.attack * F.mult, reach = this.attackRange + F.pad;
        for (let i = 1; i <= n; i++) afterDelay(i * F.gap, () => {
            if (!this.isAlive) return;
            let m = t.isAlive && !t.stealthed && distanceSq(this.pos, t.pos) <= reach * reach ? t : null;
            if (!m) { const c = monsterGrid.nearestShared(this.pos, reach); m = c && c.isAlive && !c.stealthed ? c : null; }
            if (!m) return;
            m.takeDamage(dmg);
            this.onHit(m);
            if (!inView(this.pos) || gameState.visualEffects.length >= ambientEffectCap()) return;
            const a = Math.atan2(m.pos.y - this.pos.y, m.pos.x - this.pos.x), off = (i % 2 ? 1 : -1) * F.jitter;
            gameState.visualEffects.push(new SpearThrustEffect(this.pos, { x: m.pos.x - Math.sin(a) * off, y: m.pos.y + Math.cos(a) * off }));
        });
    }
    // 火槍：規則見 FIRE_LANCE；朝這一槍的方向噴
    fireLance(t) {
        const F = FIRE_LANCE, a = Math.atan2(t.pos.y - this.pos.y, t.pos.x - this.pos.x), dmg = this.attack * F.mult, n = blessVal('fireLance');
        for (let i = 0; i < n; i++) afterDelay(i * F.gap, () => {
            if (!this.isAlive) return;
            const fx = Math.cos(a), fy = Math.sin(a);
            monsterGrid.forEachTouching(this.pos, F.reach, m => {
                if (m.isAlive && !m.stealthed && touchesSector(this.pos, fx, fy, F.arc / 2, F.reach, m)) m.takeDamage(dmg);
            });
            if (inView(this.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new FireLanceEffect(this.pos, a));
        });
    }
    // 槍花：面前扇形裡最近的幾隻各挨一槍
    spearFlower(t) {
        const F = SPEAR_FLOWER, a = Math.atan2(t.pos.y - this.pos.y, t.pos.x - this.pos.x), fx = Math.cos(a), fy = Math.sin(a), R = this.attackRange + F.pad;
        const list = [];
        monsterGrid.forEachTouching(this.pos, R, m => { if (m.isAlive && !m.stealthed && touchesSector(this.pos, fx, fy, F.arc / 2, R, m)) list.push(m); });
        if (!list.length) return;
        list.sort((p, q) => distanceSq(this.pos, p.pos) - distanceSq(this.pos, q.pos));
        const hit = list.slice(0, blessVal('spearFlower')), dmg = this.attack * F.mult;
        for (const m of hit) { m.takeDamage(dmg); this.onHit(m); }
        if (inView(this.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new SpearFlowerEffect(this.pos, hit.map(m => ({ x: m.pos.x, y: m.pos.y })), a));
    }
    // 回馬槍：背後（陣型背面那一側）有怪就回身捅
    tryTurnStab(dt, w) {
        if ((this.turnT = (this.turnT ?? Math.random() * TURN_STAB.every) - dt) > 0) return;
        this.turnT = TURN_STAB.every;
        const R = TURN_STAB.reach;
        let best = null, bd = Infinity;
        monsterGrid.forEachTouching(this.pos, R, m => {
            if (!m.isAlive || m.stealthed) return;
            const dx = m.pos.x - this.pos.x, dy = m.pos.y - this.pos.y, d = dx * dx + dy * dy;
            if (dx * w.fx + dy * w.fy >= 0 || d > (R + m.radius) ** 2 || d >= bd) return;
            best = m; bd = d;
        });
        if (!best) return;
        const n = blessVal('turnStab'), dmg = this.attack * TURN_STAB.mult;
        for (let i = 0; i < n; i++) afterDelay(i * TURN_STAB.gap, () => {
            if (!this.isAlive || !best.isAlive) return;
            best.takeDamage(dmg);
            this.onHit(best);
            if (inView(this.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new TurnStabEffect(this.pos, best.pos));
        });
    }
    // 鉤鐮：鉤倒貼到身邊的怪
    tryHook(dt) {
        if ((this.hookT = (this.hookT ?? Math.random() * HOOK_SPEAR.every) - dt) > 0) return;
        const H = HOOK_SPEAR, list = [];
        monsterGrid.forEachTouching(this.pos, H.near, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, this.pos) <= (H.near + m.radius) ** 2) list.push(m); });
        if (!list.length) return;
        this.hookT = H.every;
        list.sort((p, q) => distanceSq(this.pos, p.pos) - distanceSq(this.pos, q.pos));
        const dmg = this.attack * H.mult;
        for (const m of list.slice(0, blessVal('hookSpear'))) {
            m.takeDamage(dmg);
            this.onHit(m);
            if (m.isAlive) m.stun(H.stun);
            if (inView(this.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new HookEffect(this.pos, m.pos));
        }
    }
    // 重矢：全部弩手一起數，數到第 every 支就換下面幾支當重矢（每個弩手各數的話，一個弩手一局射中不到幾支，幾乎輪不到）
    heavyHit(m) {
        const B = warState().bow;
        if (B.heavyLeft > 0) {
            B.heavyLeft--;
            if (m.isAlive) m.takeDamage(this.attack * HEAVY_BOLT.mult);
            if (m.isAlive) shove(m, m.pos.x - this.pos.x, m.pos.y - this.pos.y, HEAVY_BOLT.knock);
            if (inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new HeavyBoltEffect(m.pos, Math.atan2(m.pos.y - this.pos.y, m.pos.x - this.pos.x)));
            return;
        }
        if (++B.heavyN % HEAVY_BOLT.every === 0) B.heavyLeft = blessVal('heavyBolt');
    }
    // 扇射：規則見 FAN_SHOT
    tryFanShot(dt) {
        if ((this.fanT = (this.fanT || 0) - dt) > 0) return;
        const F = FAN_SHOT, m = monsterGrid.nearestShared(this.pos, F.near);
        if (!m || !m.isAlive || m.stealthed) return;
        this.fanT = F.every;
        const n = fanShotCount(), a0 = Math.atan2(m.pos.y - this.pos.y, m.pos.x - this.pos.x), dmg = this.attack * F.share;
        for (let i = 0; i < n; i++) {
            const a = a0 + (i / (n - 1) - 0.5) * F.fan;
            addShot({ x: this.pos.x, y: this.pos.y - 4, dx: Math.cos(a), dy: Math.sin(a), speed: F.speed, range: F.range, width: F.width, dmg, sprite: 'crossbowBolt', owner: this });
        }
        if (inView(this.pos)) gameState.visualEffects.push(new FanShotEffect(this.pos, a0));
    }
    // 盾刃：朝 t 那一邊橫掃，弧裡、reach 內的怪（含 t）各挨 dmg
    edgeSweep(t, dmg) {
        const c = { x: this.pos.x, y: this.pos.y - SHIELD_EDGE.lift }, half = shieldEdgeArc() / 2, R = SHIELD_EDGE.reach;
        const a = Math.atan2(t.pos.y - c.y, t.pos.x - c.x);
        monsterGrid.forEachTouching(c, R, m => {
            if (!m.isAlive || m.stealthed || !touchesSector(c, Math.cos(a), Math.sin(a), half, R, m)) return;
            m.takeDamage(dmg); this.onHit(m);
        });
        if (inView(this.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new ShieldEdgeEffect(this, a, half * 2, R));
    }
    // 打中了（弩箭由 Projectile 命中時呼叫）：火矢點火、瀝青箭數到第幾支灑瀝青、燕尾箭裂開；長槍兵刺倒怪時槍弩陣齊放；打死了就記一筆，累積到門檻升老兵。
    // split：這支是燕尾箭裂出來的小箭（不再裂）
    onHit(m, split = false) {
        const crossbow = this.config.type === 'Crossbowman';
        if (crossbow && m.isAlive) {
            if (bl('fireArrow')) afflictMonster(m, 'burn', this.attack * FIRE_ARROW.dps * DOT_TICK, fireArrowTime(), FIRE_ARROW.look, true);
        }
        if (crossbow && bl('tarBolt') && ++warState().tarN % TAR_BOLT.every === 0) dropTar(m.pos);
        if (crossbow && bl('skirmish') && !warState().still && ++warState().skirmishN % SKIRMISH.every === 0) skirmishMend();
        if (crossbow && bl('blastBolt')) blastAt(m.pos, this.attack * BLAST_BOLT.share);
        if (crossbow && !split && bl('swallowTail')) this.splitBolt(m);
        if (crossbow && !split && bl('heavyBolt')) this.heavyHit(m);
        if (crossbow && !split && bl('arrowRecover') && ++warState().bow.recoverN % ARROW_RECOVER.every === 0) dropArrow(m.pos);
        if (crossbow && bl('porcupine') && m.isAlive) m.quills = (m.quills || 0) + 1;
        if (m.isAlive) return;
        if (this.config.type === 'Spearman' && bl('pikeShot')) pikeVolley();
        this.kills++;
        const v = vetFromKills(this.kills);
        if (v <= this.vet) return;
        this.vet = v;
        this.refreshStats();
        spawnFloatText(this.pos.x, this.pos.y - 22, WARRIOR.vetNames[v - 1], '#FFD54F', 12, 1.0, 'star');
    }
    // 援軍衝進陣裡：朝主角直衝，路上撞到的怪各撞一次
    updateCharge(dt) {
        const c = this.charge, p = gameState.player;
        const dx = p.pos.x - this.pos.x, dy = p.pos.y - this.pos.y, d = Math.hypot(dx, dy) || 1;
        if (d <= REINFORCE.arrive) { this.charge = null; return; }
        const step = Math.min(d, REINFORCE.speed * dt);
        this.pos.x += dx / d * step; this.pos.y += dy / d * step;
        this.facingDirection = dx >= 0 ? 1 : -1;
        const reach = this.radius + ASSAULT.hitPad;
        monsterGrid.forEachTouching(this.pos, reach, m => {
            if (!m.isAlive || c.hit.has(m)) return;
            if (distanceSq(this.pos, m.pos) > (reach + m.radius) ** 2) return;
            c.hit.add(m);
            m.takeDamage(this.attack * REINFORCE.mult);
            this.onHit(m);
            // 往兩旁撞開（撞的方向偏向牠在衝刺線的哪一側）
            const side = (m.pos.x - this.pos.x) * -dy + (m.pos.y - this.pos.y) * dx >= 0 ? 1 : -1;
            shove(m, -dy * side + dx * 0.5, dx * side + dy * 0.5, REINFORCE.knock);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, STEEL_LIGHT, 5, 80, 0.3, 2.5);
        });
        if (gameState.particles.length < particleCap() && Math.random() < 0.7) spawnParticles(this.pos.x - dx / d * 8, this.pos.y + 8, CHARGE_DUST, 1, 30, 0.45, 4);
    }
    // 援軍退場：一圈金光散掉（不算陣亡）
    leave() {
        this.isAlive = false;
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, LEGION_GOLD, 12, 70, 0.5, 2.5);
    }
    takeDamage(amount, source = null) {
        if (!this.isAlive) return;
        const shield = this.config.type === 'Shieldman';
        if (shield && bl('shieldSurge') && warState().still && !this.resting) this.surge = (this.surge || 0) + amount;
        if (shield && source && bl('shieldSpike') && !this.resting && source.isAlive) shieldSpike(this, source);
        // 盾震：挨打（含被格擋下來的那一下）就震，每個盾兵每 every 秒一次
        if (shield && bl('shieldQuake') && !this.resting && (this.quakeAt || 0) <= worldTime) { this.quakeAt = worldTime + SHIELD_QUAKE.every; shieldQuake(this); }
        // 格擋：盾兵每幾秒擋一次
        if (shield && bl('ironWall') && this.blockT <= 0 && !this.resting) {
            this.blockT = blockEvery();
            if (inView(this.pos)) gameState.visualEffects.push(new BlockFlashEffect(this));
            shieldFury(this);
            return;
        }
        let k = turtleTaken();
        // 從陣型背後打來的加倍
        if (source && source.pos) {
            const w = warState(), p = gameState.player;
            if ((source.pos.x - p.pos.x) * w.fx + (source.pos.y - p.pos.y) * w.fy < 0) k *= WARRIOR.flankMult;
        }
        let take = amount * k;
        if (shield && bl('shieldLink') && !this.resting) take = linkShare(this, take);
        // 鷹旗：戰士身邊的士兵受致命傷時，每波撐住一次
        if (bl('aquila') && !this.aquilaUsed && this.currentHealth - take <= 0 && distanceSq(this.pos, gameState.player.pos) <= AQUILA.radius * AQUILA.radius) {
            this.aquilaUsed = true;
            this.currentHealth = Math.max(1, Math.round(this.maxHealth * AQUILA.hp));
            this.hitFlash = CONFIG.visuals.hitFlashDuration;
            warState().aquilaAt = worldTime;
            gameState.visualEffects.push(new AquilaSaveEffect(this));
            spawnFloatText(this.pos.x, this.pos.y - 20, '鷹旗', '#FFE082', 12, 1.0, 'aquila');
            return;
        }
        super.takeDamage(take);
    }
    die() {
        if (!this.isAlive) return;
        if (this.temp) { this.leave(); return; }
        this.isAlive = false;
        gameState.units[this.config.type].count--;
        warState().waveLosses++;
        onSummonDeath(this);
        if (this.config.type === 'Spearman' && bl('heroicSpirit')) raiseSpirit(this);
        addRage(WARRIOR.ragePerFallen);
        spawnParticles(this.pos.x, this.pos.y, '#B0BEC5', 10, 70, 0.45);
    }
    // 老兵的星星畫在血條上方
    drawHealthBar(ctx) {
        super.drawHealthBar(ctx);
        if (!this.vet) return;
        const star = getIconImage('star');
        if (!star) return;
        const y = this.pos.y - this.imageHeight * 0.5 * (this.drawScale || 1) - 12;
        for (let i = 0; i < this.vet; i++) ctx.drawImage(star, this.pos.x - this.vet * 4 + i * 8, y, 8, 8);
    }
}
class Shieldman extends Soldier { constructor(x, y, level, p) { super(x, y, CONFIG.shieldman, level, p); } }
class Spearman extends Soldier {
    constructor(x, y, level, p) { super(x, y, CONFIG.spearman, level, p); }
    takeDamage(amount, source = null) {
        const p = gameState.player;
        super.takeDamage(p && distanceSq(this.pos, p.pos) <= PHALANX_COVER.radius ** 2 ? amount * coverTaken() : amount, source);
    }
}
class Crossbowman extends Soldier { constructor(x, y, level, p) { super(x, y, CONFIG.crossbowman, level, p); } }

// ---------- 盾牆補的卡（規則在檔頭 WAR_DRUM 那一段） ----------
function activeShieldmen() { return gameState.summons.filter(s => s.isAlive && s instanceof Shieldman && !s.resting && !s.charge); }
function shieldAtk(list) { return list.length ? list.reduce((n, s) => n + s.attack, 0) / list.length : CONFIG.shieldman.baseAttack; }
// 連盾：身邊最近的幾個盾兵各扛一份（直接扣血，不再觸發他們的盾震、盾刺、格擋），回傳自己扛的那份
function linkShare(s, take) {
    const R = SHIELD_LINK.reach, mates = [];
    summonGrid.forEachInRadius(s.pos, R, o => { if (o !== s && o.isAlive && o instanceof Shieldman && !o.resting && distanceSq(o.pos, s.pos) <= R * R) mates.push(o); });
    if (!mates.length) return take;
    mates.sort((a, b) => distanceSq(a.pos, s.pos) - distanceSq(b.pos, s.pos));
    const use = mates.slice(0, blessVal('shieldLink')), part = take / (use.length + 1);
    for (const o of use) SummonUnit.prototype.takeDamage.call(o, part);
    if (inView(s.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new ShieldLinkEffect(s, use));
    return part;
}
// 陣型前方的單位向量與橫向
function formFront(w) { return { fx: w.fx, fy: w.fy, rx: -w.fy, ry: w.fx }; }
function updateWallExtras(dt, w, p) {
    const X = w.wall, fight = p.isAlive && !gameState.betweenWaves;
    if (bl('bedrock')) X.rock = Math.max(0, Math.min(1, X.rock + (w.still ? dt / BEDROCK.grow : -dt / BEDROCK.shrink)));
    const stand = w.still && fight;
    if (stand && bl('warDrum') && (X.drumT -= dt) <= 0) {
        X.drumT = WAR_DRUM.every;
        X.beatAt = worldTime;
        const n = blessVal('warDrum');
        for (const s of activeShieldmen()) for (let i = 0; i < n; i++) afterDelay(i * WAR_DRUM.gap, () => s.drumStrike());
        const d = drumPos(p, w);
        if (inView(d)) addWorldFx({ kind: 'ring', x: d.x, y: d.y - 6, r0: 10, r1: 64, width: 4, color: LEGION_GOLD, life: 0.35 });
    }
    if (stand && bl('rallyHorn') && (X.hornT -= dt) <= 0) {
        X.hornT = RALLY_HORN.every;
        const v = blessVal('rallyHorn'), rSq = RALLY_HORN.reach ** 2;
        for (const s of gameState.summons) {
            if (!s.isAlive || !(s instanceof Soldier) || distanceSq(s.pos, p.pos) > rSq || s.currentHealth >= s.maxHealth) continue;
            s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * v);
            if (inView(s.pos)) spawnParticles(s.pos.x, s.pos.y - 6, '#A5D6A7', 4, 40, 0.6, 2.5);
        }
        if (inView(p.pos)) gameState.visualEffects.push(new HornEffect(p));
    }
    if (stand && bl('pitfall') && (X.pitT -= dt) <= 0) {
        X.pitT = PITFALL.every;
        const P = PITFALL, f = formFront(w), n = blessVal('pitfall');
        for (let i = 0; i < n; i++) {
            const lat = n > 1 ? (i / (n - 1) - 0.5) * 2 * P.spread : 0, ahead = P.ahead + Math.random() * 30;
            X.pits.push({ x: p.pos.x + f.fx * ahead + f.rx * (lat + randomInRange(-8, 8)), y: p.pos.y + f.fy * ahead + f.ry * (lat + randomInRange(-8, 8)), t: 0, sprung: -1 });
        }
    }
    for (let i = X.pits.length - 1; i >= 0; i--) {
        const q = X.pits[i];
        q.t += dt;
        if (q.sprung >= 0) { if (worldTime - q.sprung > PITFALL.open) X.pits.splice(i, 1); continue; }
        if (q.t > PITFALL.life) { X.pits.splice(i, 1); continue; }
        let hit = null;
        monsterGrid.forEachTouching(q, PITFALL.r, m => { if (!hit && m.isAlive && !m.flying && !m.stealthed) hit = m; });
        if (!hit) continue;
        q.sprung = worldTime;
        hit.takeDamage(shieldAtk(activeShieldmen()) * PITFALL.mult);
        if (inView(q)) { spawnParticles(q.x, q.y, CHARGE_DUST, 10, 80, 0.45, 3.5); spawnParticles(q.x, q.y, WOOD, 5, 70, 0.4, 2); }
    }
    if (stand && bl('wolfTooth') && (X.toothT -= dt) <= 0) {
        const busy = activeShieldmen().filter(s => s.target && s.target.isAlive);
        if (busy.length) {
            X.toothT = WOLF_TOOTH.every;
            busy.sort(() => Math.random() - 0.5);
            const n = blessVal('wolfTooth'), dmg = shieldAtk(busy) * WOLF_TOOTH.mult;
            for (let i = 0; i < n; i++) wolfTooth(busy[i % busy.length], dmg, i >= busy.length ? (Math.random() - 0.5) * 1.2 : 0, Math.floor(i / busy.length) * WOLF_TOOTH.drop);
        }
    }
    if (stand && bl('pincer') && (X.pincerT -= dt) <= 0) {
        X.pincerT = PINCER.every;
        const P = PINCER, f = formFront(w), at = { x: p.pos.x, y: p.pos.y }, n = blessVal('pincer'), dmg = shieldAtk(activeShieldmen()) * P.mult;
        for (let i = 0; i < n; i++) afterDelay(i * P.gap, () => {
            const mid = (P.from + P.to) / 2;
            monsterGrid.forEachTouching({ x: at.x + f.fx * mid, y: at.y + f.fy * mid }, Math.hypot(P.halfW, (P.to - P.from) / 2), m => {
                if (!m.isAlive || m.stealthed) return;
                const dx = m.pos.x - at.x, dy = m.pos.y - at.y, along = dx * f.fx + dy * f.fy, lat = dx * f.rx + dy * f.ry;
                if (along < P.from - m.radius || along > P.to + m.radius || Math.abs(lat) > P.halfW + m.radius) return;
                m.takeDamage(dmg);
            });
            if (inView(at)) gameState.visualEffects.push(new PincerEffect(at, f));
        });
    }
    if (bl('shieldCrush') && fight && (X.crushT -= dt) <= 0) {
        X.crushT = SHIELD_CRUSH.tick;
        const tick = ++X.crushTick, list = activeShieldmen(), dmg = shieldAtk(list) * crushPer(), seen = new Set();
        for (const s of list) {
            const R = s.attackRange + SHIELD_CRUSH.pad;
            monsterGrid.forEachTouching(s.pos, R, m => {
                if (!m.isAlive || m.stealthed || seen.has(m) || distanceSq(m.pos, s.pos) > (R + m.radius) ** 2) return;
                seen.add(m);
                m.crushN = m.crushTick === tick - 1 ? m.crushN + 1 : 1;
                m.crushTick = tick;
                m.takeDamage(dmg * m.crushN);
                if (inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new CrushEffect(m, s, m.crushN));
            });
        }
    }
    if (stand && bl('towerShield') && (X.towerT -= dt) <= 0) {
        X.towerT = TOWER_SHIELD.every;
        const T = TOWER_SHIELD;
        X.towers.push({ x: p.pos.x + w.fx * T.start, y: p.pos.y + w.fy * T.start, fx: w.fx, fy: w.fy, t: 0, tickT: 0, dmg: shieldAtk(activeShieldmen()) * T.mult });
    }
    for (let i = X.towers.length - 1; i >= 0; i--) {
        const q = X.towers[i], T = TOWER_SHIELD;
        q.t += dt;
        if (q.t >= T.time + 0.4) { X.towers.splice(i, 1); continue; }
        if (q.t >= T.time) continue;
        q.x += q.fx * T.dist / T.time * dt; q.y += q.fy * T.dist / T.time * dt;
        if ((q.tickT -= dt) > 0) continue;
        q.tickT = T.tick;
        const back = { x: q.x - q.fx * T.thick, y: q.y - q.fy * T.thick };
        monsterGrid.forEachTouching(q, T.half + T.thick, m => {
            if (!m.isAlive || m.stealthed || !touchesWall(q, back, m)) return;
            m.takeDamage(q.dmg);
            shove(m, q.fx, q.fy, T.push);
        });
        if (inView(q)) spawnParticles(q.x - q.fx * 10, q.y + 8, CHARGE_DUST, 3, 40, 0.5, 4);
    }
}
// 巨盾碰到的範圍：盾面前後 thick、左右 half 的一塊
function touchesWall(q, back, m) {
    const T = TOWER_SHIELD, dx = m.pos.x - back.x, dy = m.pos.y - back.y, along = dx * q.fx + dy * q.fy, lat = dx * -q.fy + dy * q.fx;
    return along >= -m.radius && along <= T.thick * 2 + m.radius && Math.abs(lat) <= T.half + m.radius;
}
// 狼牙拍：盾兵朝手邊的怪那邊拍下（off：同一個盾兵拍第二塊時偏一點角度、delay：晚一點拍）
function wolfTooth(s, dmg, off, delay) {
    const t = s.target, a = Math.atan2(t.pos.y - s.pos.y, t.pos.x - s.pos.x) + off, ux = Math.cos(a), uy = Math.sin(a), W = WOLF_TOOTH;
    afterDelay(delay, () => {
        if (!s.isAlive) return;
        const start = { x: s.pos.x + ux * W.from, y: s.pos.y + uy * W.from };
        if (inView(start)) gameState.visualEffects.push(new WolfToothEffect(start, a));
        afterDelay(W.drop, () => {
            monsterGrid.forEachTouching({ x: start.x + ux * W.len / 2, y: start.y + uy * W.len / 2 }, W.len / 2 + W.width, m => {
                if (m.isAlive && !m.stealthed && touchesBand(start, ux, uy, W.len, W.width / 2, m)) m.takeDamage(dmg);
            });
            if (inView(start)) { spawnParticles(start.x + ux * W.len * 0.6, start.y + uy * W.len * 0.6, CHARGE_DUST, 8, 70, 0.4, 3.5); addShake(1.2); }
        });
    });
}
// 鼓的位置：戰士身後偏一邊
function drumPos(p, w) { return { x: p.pos.x - w.fx * 20 - w.fy * 16, y: p.pos.y - w.fy * 20 + w.fx * 16 + 6 }; }
// 戰鼓：一面大鼓（褐木鼓身、兩道金箍、一圈銅釘、米黃鼓皮），鼓架兩根木腳；鼓槌另外畫
const drumSprite = spriteOnce(30 * 3, 30 * 3, g => {
    g.scale(3, 3); g.translate(15, 15);
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = SHAPE_OUTLINE;
    g.lineWidth = 2.4; g.beginPath(); g.moveTo(-9, 4); g.lineTo(-12, 14); g.moveTo(9, 4); g.lineTo(12, 14); g.stroke();
    g.strokeStyle = WOOD_DARK; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-9, 4); g.lineTo(-12, 14); g.moveTo(9, 4); g.lineTo(12, 14); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.fillStyle = WOOD; g.beginPath(); g.moveTo(-11, -4); g.quadraticCurveTo(-13, 3, -10, 9); g.lineTo(10, 9); g.quadraticCurveTo(13, 3, 11, -4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(0, 0, 0, 0.18)'; g.beginPath(); g.moveTo(4, -4); g.lineTo(11, -4); g.quadraticCurveTo(13, 3, 10, 9); g.lineTo(5, 9); g.closePath(); g.fill();
    g.strokeStyle = BRASS; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-11.8, 0); g.lineTo(11.8, 0); g.moveTo(-11.2, 6); g.lineTo(11.2, 6); g.stroke();
    g.fillStyle = '#F5E6C8'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(0, -4, 11, 4.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 0.5)'; g.beginPath(); g.ellipse(-3, -5, 4, 1.4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = LEGION_GOLD;
    for (let i = 0; i < 9; i++) { const a = Math.PI * (0.05 + 0.9 * i / 8); g.beginPath(); g.arc(-Math.cos(a) * 10.6, -4 + Math.sin(a) * 4.6 + 0.6, 0.8, 0, Math.PI * 2); g.fill(); }
});
// 鼓槌：木柄、頭上一團纏布
function drawDrumStick(ctx, x, y, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.lineCap = 'round';
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(13, 0); ctx.stroke();
    ctx.strokeStyle = WOOD; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(13, 0); ctx.stroke();
    ctx.fillStyle = '#ECEFF1'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(14, 0, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
}
function drawWarDrum(ctx, p, w) {
    const d = drumPos(p, w), k = Math.min(1, (worldTime - w.wall.beatAt) / WAR_DRUM.swing), hit = Math.sin(k * Math.PI);
    ctx.drawImage(drumSprite(), d.x - 15, d.y - 15, 30, 30);
    // 兩根鼓槌：平常懸在鼓面上方，鼓點那一下交替砸下去
    drawDrumStick(ctx, d.x - 13, d.y - 14 + hit * 4, 0.5 + hit * 0.5);
    drawDrumStick(ctx, d.x + 13, d.y - 14, Math.PI - 0.5);
    if (hit > 0.6) {
        ctx.save(); ctx.globalAlpha = hit; ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d.x + s * 14, d.y - 10); ctx.lineTo(d.x + s * 20, d.y - 14); ctx.moveTo(d.x + s * 14, d.y - 4); ctx.lineTo(d.x + s * 21, d.y - 4); ctx.stroke(); }
        ctx.restore();
    }
}
// 連盾：挨打的盾兵跟分擔的盾兵之間閃一道藍金的連線，中間一顆金點
class ShieldLinkEffect extends TimedEffect {
    constructor(s, mates) { super(s.pos, SHIELD_LINK.time); this.s = s; this.mates = mates; }
    draw(ctx) {
        const k = this.life / this.duration, a = this.s.pos;
        ctx.save();
        ctx.globalAlpha = k; ctx.lineCap = 'round';
        for (const o of this.mates) {
            const b = o.pos;
            for (const [c, wd] of [[SHAPE_OUTLINE, 5], [LEGION_BLUE, 3], [LEGION_GOLD, 1]]) { ctx.strokeStyle = c; ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(a.x, a.y - 6); ctx.lineTo(b.x, b.y - 6); ctx.stroke(); }
            ctx.fillStyle = LEGION_GOLD; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2 - 6, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 號角：戰士肩上舉起一支羅馬號角（銅管彎成一個大圈、喇叭口朝前、中間一根木撐），喇叭口噴出一圈圈金色聲波
function drawCornu(g) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [c, wd] of [[SHAPE_OUTLINE, 5], [BRASS, 3], ['#FFF3C4', 0.9]]) {
        g.strokeStyle = c; g.lineWidth = wd;
        g.beginPath(); g.moveTo(-10, 10); g.arc(0, 0, 11, Math.PI * 0.75, Math.PI * 2.35); g.stroke();
    }
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3.2; g.beginPath(); g.moveTo(-7, 7); g.lineTo(7, -7); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-7, 7); g.lineTo(7, -7); g.stroke();
    g.fillStyle = BRASS; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(9, -6); g.lineTo(17, -12); g.quadraticCurveTo(19, -6, 15, -1); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#5D4037'; g.beginPath(); g.ellipse(16.2, -6.6, 1.5, 5, 0.6, 0, Math.PI * 2); g.fill();
}
const cornuSprite = spriteOnce(40 * 3, 34 * 3, g => { g.scale(3, 3); g.translate(18, 18); drawCornu(g); });
class HornEffect extends TimedEffect {
    constructor(p) { super(p.pos, RALLY_HORN.time); this.p = p; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, p = this.p, x = p.pos.x + 10, y = p.pos.y - p.imageHeight * 0.45;
        const rise = Math.min(1, k / 0.2), fade = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.drawImage(cornuSprite(), x - 18, y - 18 + (1 - rise) * 8, 40, 34);
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const kk = k * 1.4 - i * 0.18;
            if (kk <= 0 || kk >= 1) continue;
            const r = 8 + kk * 60;
            ctx.globalAlpha = fade * (1 - kk);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4.5; ctx.beginPath(); ctx.arc(x + 15, y - 6, r, -1.1, 0.5); ctx.stroke();
            ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x + 15, y - 6, r, -1.1, 0.5); ctx.stroke();
        }
        ctx.restore();
    }
}
// 陷坑：沒踩到之前是一張樹枝編的蓋子（交叉的枝條、幾片葉子）蓋在黑坑上；踩到就塌開，坑底露出削尖的木樁
const pitCoverSprite = spriteOnce(30 * 3, 18 * 3, g => {
    g.scale(3, 3); g.translate(15, 9);
    g.fillStyle = 'rgba(20, 14, 10, 0.75)'; g.beginPath(); g.ellipse(0, 0, 13, 7.5, 0, 0, Math.PI * 2); g.fill();
    g.lineCap = 'round';
    for (const [c, wd] of [[SHAPE_OUTLINE, 2.6], [WOOD, 1.4]]) {
        g.strokeStyle = c; g.lineWidth = wd; g.beginPath();
        for (const x of [-8, -3, 2, 7]) { g.moveTo(x - 3, -6.5); g.lineTo(x + 3, 6.5); }
        for (const y of [-3.5, 0.5, 4]) { g.moveTo(-12, y - 1); g.lineTo(12, y + 1); }
        g.stroke();
    }
    g.fillStyle = '#8D9A4E'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
    for (const [x, y, a] of [[-6, -2, 0.5], [5, 3, -0.8], [1, -4, 2.2]]) { g.beginPath(); g.ellipse(x, y, 2.6, 1.2, a, 0, Math.PI * 2); g.fill(); g.stroke(); }
});
const pitOpenSprite = spriteOnce(30 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(15, 12);
    g.fillStyle = '#6D4C41'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, 0, 14, 8.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#120D0A'; g.beginPath(); g.ellipse(0, 0.8, 11, 6.2, 0, 0, Math.PI * 2); g.fill();
    for (const x of [-6, -2, 2.5, 6.5]) {
        g.fillStyle = '#D7CCC8'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(x - 1.6, 5); g.lineTo(x, -3.5 - Math.abs(x) * 0.2); g.lineTo(x + 1.6, 5); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = WOOD; g.fillRect(x - 1.5, 2.5, 3, 2.5);
    }
});
// 狼牙拍：一塊厚木板（三道鐵箍、正面兩排鐵釘），從立著往前倒下拍在地上 —— 長度從短（立著、只看到頂端）拉到全長
const toothBoardSprite = spriteOnce(48 * 3, 26 * 3, g => {
    g.scale(3, 3); g.translate(2, 13);
    g.lineJoin = 'round';
    g.fillStyle = WOOD; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.rect(0, -10, 44, 20); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(62, 39, 35, 0.55)'; g.lineWidth = 0.7;
    for (const y of [-5, 0, 5]) { g.beginPath(); g.moveTo(1, y); g.lineTo(43, y); g.stroke(); }
    g.fillStyle = STEEL_DARK; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (const x of [4, 22, 40]) { g.beginPath(); g.rect(x - 1.3, -10, 2.6, 20); g.fill(); g.stroke(); }
    for (let i = 0; i < 6; i++) for (const y of [-5.5, 5.5]) {
        const x = 8 + i * 5.6 + (y > 0 ? 2.8 : 0);
        g.fillStyle = STEEL_LIGHT; g.beginPath(); g.moveTo(x - 1.8, y + 1.6); g.lineTo(x, y - 2.6); g.lineTo(x + 1.8, y + 1.6); g.closePath(); g.fill(); g.stroke();
    }
});
class WolfToothEffect extends TimedEffect {
    constructor(start, a) { super(start, WOLF_TOOTH.drop + WOLF_TOOTH.hold + 0.25); this.a = a; }
    draw(ctx) {
        const W = WOLF_TOOTH, age = this.duration - this.life, fall = Math.min(1, age / W.drop), out = Math.max(0, (age - W.drop - W.hold) / 0.25);
        const base = ctx.getTransform(), L = W.len * (0.25 + 0.75 * fall * fall);
        ctx.save();
        ctx.globalAlpha = 1 - out;
        // 板子底下的影子：跟著板子倒下越拉越長
        ctx.translate(this.pos.x, this.pos.y + 4); ctx.rotate(this.a);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'; ctx.fillRect(0, -W.width / 2, L, W.width);
        ctx.setTransform(base);
        drawImageAt(ctx, base, toothBoardSprite(), this.pos.x, this.pos.y - (1 - fall) * 14, this.a, 1, 0, -W.width / 2, L, W.width);
        ctx.setTransform(base);
        if (fall >= 1 && age < W.drop + 0.12) {
            const cx = this.pos.x + Math.cos(this.a) * W.len * 0.6, cy = this.pos.y + Math.sin(this.a) * W.len * 0.6;
            ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 3; ctx.globalAlpha = 1 - (age - W.drop) / 0.12;
            ctx.beginPath(); ctx.ellipse(cx, cy + 4, W.len * 0.55, W.width * 0.5, this.a, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}
// 鉗形：陣前兩翼各一面方盾從左右往中間猛夾，夾到中間迸一顆金星，兩道速度線拖在盾後
class PincerEffect extends TimedEffect {
    constructor(at, f) { super({ x: at.x, y: at.y }, PINCER.time); this.f = f; }
    draw(ctx) {
        const P = PINCER, f = this.f, k = 1 - this.life / this.duration, close = k < 0.5 ? Math.sin(k / 0.5 * Math.PI / 2) : 1 - (k - 0.5) / 0.5 * 0.6;
        const mid = (P.from + P.to) / 2, cx = this.pos.x + f.fx * mid, cy = this.pos.y + f.fy * mid, lat = P.halfW * (1 - close) + 10;
        ctx.save();
        ctx.lineCap = 'round';
        for (const s of [-1, 1]) {
            const x = cx + f.rx * lat * s, y = cy + f.ry * lat * s;
            ctx.globalAlpha = 0.6 * close; ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 2;
            for (const o of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(x + f.rx * s * 6 + f.fx * o, y + f.ry * s * 6 + f.fy * o); ctx.lineTo(x + f.rx * s * (6 + 22 * close) + f.fx * o, y + f.ry * s * (6 + 22 * close) + f.fy * o); ctx.stroke(); }
            ctx.globalAlpha = 1;
            ctx.save(); ctx.translate(x, y - 4); drawScutum(ctx, 1.25); ctx.restore();
        }
        if (k > 0.4 && k < 0.8) {
            const kk = (k - 0.4) / 0.4, r = 8 + 14 * kk;
            ctx.globalAlpha = 1 - kk; ctx.fillStyle = LEGION_GOLD; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, rr = i % 2 ? r * 0.45 : r; ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy - 4 + Math.sin(a) * rr); }
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 壓陣：被擠住的怪兩側各一道往內壓的鋼色括弧，貼越久括弧越粗、越亮（第 3 下起變金）
class CrushEffect extends TimedEffect {
    constructor(m, s, n) { super(m.pos, 0.35); this.m = m; this.a = Math.atan2(m.pos.y - s.pos.y, m.pos.x - s.pos.x); this.n = n; }
    draw(ctx) {
        const m = this.m, k = 1 - this.life / this.duration, r = (m.radius || 12) + 8 - 5 * Math.sin(Math.min(1, k * 3) * Math.PI / 2);
        const x = m.isAlive ? m.pos.x : this.pos.x, y = (m.isAlive ? m.pos.y : this.pos.y) - (m.imageHeight || 20) * 0.2;
        const wd = Math.min(6, 3 + this.n * 0.8), col = this.n >= 3 ? LEGION_GOLD : STEEL_LIGHT;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const s of [0, Math.PI]) {
            const a = this.a + s;
            for (const [c, lw] of [[SHAPE_OUTLINE, wd + 2.5], [col, wd]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, r, a - 0.55, a + 0.55); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 巨盾：一面比人還高的方盾（藍底、金邊、金色十字盾脊、大盾心），立著往前推，底下拖一道塵
const towerSprite = spriteOnce(40 * 3, 60 * 3, g => {
    g.scale(3, 3); g.translate(20, 30);
    g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.2;
    g.fillStyle = '#1565C0';
    g.beginPath(); g.moveTo(-15, -27); g.quadraticCurveTo(-19, 0, -15, 27); g.lineTo(15, 27); g.quadraticCurveTo(19, 0, 15, -27); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = LEGION_BLUE; g.beginPath(); g.moveTo(-15, -27); g.quadraticCurveTo(-19, 0, -15, 27); g.lineTo(0, 27); g.lineTo(0, -27); g.closePath(); g.fill();
    g.strokeStyle = LEGION_GOLD; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-12, -23); g.quadraticCurveTo(-15.5, 0, -12, 23); g.lineTo(12, 23); g.quadraticCurveTo(15.5, 0, 12, -23); g.closePath(); g.stroke();
    g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, -23); g.lineTo(0, 23); g.moveTo(-13, 0); g.lineTo(13, 0); g.stroke();
    g.fillStyle = LEGION_GOLD; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.arc(0, 0, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const [x, y] of [[-9, -18], [9, -18], [-9, 18], [9, 18]]) { g.beginPath(); g.arc(x, y, 1.4, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255, 255, 255, 0.3)'; g.beginPath(); g.ellipse(-8, -12, 2, 8, 0.15, 0, Math.PI * 2); g.fill();
});
// 磐石：長大的盾兵腳下壓出一塊裂開的灰石地
const rockBaseSprite = spriteOnce(40 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(20, 8);
    g.fillStyle = '#78909C'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 0, 18, 6.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#B0BEC5'; g.beginPath(); g.ellipse(-3, -1.5, 12, 3.5, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#37474F'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(-10, -1); g.lineTo(-5, 1); g.lineTo(-1, -1.5); g.moveTo(3, 2); g.lineTo(7, -1); g.lineTo(12, 1); g.moveTo(-1, -1.5); g.lineTo(1, 3.5); g.stroke();
});
function drawWallGround(ctx) {
    const w = warState(), X = w.wall;
    for (const q of X.pits) {
        if (!inView(q)) continue;
        if (q.sprung < 0) { ctx.globalAlpha = Math.min(1, q.t / 0.3); ctx.drawImage(pitCoverSprite(), q.x - 15, q.y - 9, 30, 18); }
        else { ctx.globalAlpha = 1 - Math.max(0, (worldTime - q.sprung - PITFALL.open * 0.6) / (PITFALL.open * 0.4)); ctx.drawImage(pitOpenSprite(), q.x - 15, q.y - 11, 30, 22); }
    }
    ctx.globalAlpha = 1;
    if (bl('bedrock') && X.rock > 0.05) {
        const spr = rockBaseSprite(), k = X.rock;
        ctx.globalAlpha = k;
        for (const s of gameState.summons) {
            if (!s.isAlive || !(s instanceof Shieldman) || !inView(s.pos)) continue;
            const sc = s.drawScale || 1, wd = 30 * sc;
            ctx.drawImage(spr, s.pos.x - wd / 2, s.pos.y + s.imageHeight * 0.32 * sc - wd * 0.2, wd, wd * 0.4);
        }
        ctx.globalAlpha = 1;
    }
}
function drawWallExtras(ctx, w, p) {
    const X = w.wall;
    if (p && bl('warDrum') && w.still) drawWarDrum(ctx, p, w);
    for (const q of X.towers) {
        if (!inView(q)) continue;
        const T = TOWER_SHIELD, out = Math.max(0, (q.t - T.time) / 0.4), S = T.size;
        ctx.save();
        ctx.globalAlpha = 1 - out;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'; ctx.beginPath(); ctx.ellipse(q.x, q.y + S * 0.42, S * 0.36, S * 0.09, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(207, 216, 220, 0.5)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (const o of [-14, 0, 14]) { ctx.beginPath(); ctx.moveTo(q.x - q.fx * 12 - q.fy * o, q.y - q.fy * 12 + q.fx * o); ctx.lineTo(q.x - q.fx * 34 - q.fy * o, q.y - q.fy * 34 + q.fx * o); ctx.stroke(); }
        ctx.drawImage(towerSprite(), q.x - S * 0.34, q.y - S / 2, S * 0.68, S);
        ctx.restore();
    }
}

// ---------- 方陣補的卡（規則在檔頭 FIRE_LANCE 那一段） ----------
function activeSpearmen() { return gameState.summons.filter(s => s.isAlive && s instanceof Spearman && !s.charge && !s.dash); }
function updateLanceExtras(dt, w, p) {
    const L = w.lance, fight = p.isAlive && !gameState.betweenWaves;
    if (fight && !w.still && bl('lockstep') && (L.stepT -= dt) <= 0) {
        L.stepT = LOCKSTEP.every;
        const n = blessVal('lockstep');
        for (let i = 0; i < n; i++) afterDelay(i * LOCKSTEP.gap, lockstepStomp);
    }
    if (fight && w.still && bl('whetSpear') && (L.whetT -= dt) <= 0) {
        L.whetT = WHET_SPEAR.every;
        const n = blessVal('whetSpear');
        for (const s of activeSpearmen()) {
            s.whet = n;
            if (inView(s.pos)) spawnParticles(s.pos.x + (s.facingDirection || 1) * 10, s.pos.y - 12, '#FFF59D', 5, 80, 0.3, 2);
        }
    }
    for (let i = L.spirits.length - 1; i >= 0; i--) {
        const g = L.spirits[i];
        g.t += dt;
        if (g.t >= HEROIC_SPIRIT.time) { L.spirits.splice(i, 1); continue; }
        if (g.t > HEROIC_SPIRIT.time - HEROIC_SPIRIT.fade) continue;
        const m = monsterGrid.nearestShared(g, STRAGGLER_SEARCH_RADIUS);
        if (!m || !m.isAlive || m.stealthed) continue;
        const dx = m.pos.x - g.x, dy = m.pos.y - g.y, d = Math.hypot(dx, dy) || 1;
        g.face = dx >= 0 ? 1 : -1;
        if (d > HEROIC_SPIRIT.reach + m.radius) { const step = Math.min(d - HEROIC_SPIRIT.reach * 0.8, HEROIC_SPIRIT.speed * dt); g.x += dx / d * step; g.y += dy / d * step; continue; }
        if ((g.cd -= dt) > 0) continue;
        g.cd = HEROIC_SPIRIT.every;
        m.takeDamage(g.atk * HEROIC_SPIRIT.mult);
        if (inView(g) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new SpiritThrustEffect(g, m.pos));
    }
    if (bl('ironChain') && fight && (L.chainT -= dt) <= 0) {
        L.chainT = IRON_CHAIN.tick;
        L.chains = chainPairs();
        const W = IRON_CHAIN.width;
        for (const [a, b] of L.chains) {
            const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
            const dmg = (a.attack + b.attack) / 2 * IRON_CHAIN.mult;
            monsterGrid.forEachTouching({ x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 }, len / 2 + W, m => {
                if (!m.isAlive || m.stealthed || !touchesBand(a.pos, ux, uy, len, W, m)) return;
                m.takeDamage(dmg);
                if (inView(m.pos) && Math.random() < 0.3) spawnParticles(m.pos.x, m.pos.y - 4, STEEL_LIGHT, 2, 60, 0.2, 2);
            });
        }
    } else if (!bl('ironChain') || !fight) L.chains.length = 0;
}
// 鐵索：每個長槍兵跟最近的另一個長槍兵連一條（同一對只連一次）
function chainPairs() {
    const list = activeSpearmen(), R = IRON_CHAIN.reach, pairs = [], seen = new Set();
    for (const s of list) {
        let best = null, bd = R * R;
        for (const o of list) { if (o === s) continue; const d = distanceSq(o.pos, s.pos); if (d < bd) { bd = d; best = o; } }
        if (!best) continue;
        const key = s.uid < best.uid ? `${s.uid}:${best.uid}` : `${best.uid}:${s.uid}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push([s, best]);
    }
    return pairs;
}
function lockstepStomp() {
    const R = LOCKSTEP.r, seen = new Set();
    for (const s of activeSpearmen()) {
        const dmg = s.attack * LOCKSTEP.mult;
        monsterGrid.forEachTouching(s.pos, R, m => {
            if (!m.isAlive || m.stealthed || seen.has(m) || distanceSq(m.pos, s.pos) > (R + m.radius) ** 2) return;
            seen.add(m);
            m.takeDamage(dmg);
        });
        if (inView(s.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new StompEffect(s));
    }
}
// 隨刺：被砍的怪裡，挑離每個長槍兵最近的一隻刺
function followStab(p, hits) {
    const R = FOLLOW_STAB.reach, near = [];
    summonGrid.forEachInRadius(p.pos, R, s => { if (s.isAlive && s instanceof Spearman && !s.charge && !s.dash && distanceSq(s.pos, p.pos) <= R * R) near.push(s); });
    near.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    for (const s of near.slice(0, blessVal('followStab'))) {
        const reach = s.attackRange + FOLLOW_STAB.pad;
        let t = null, bd = reach * reach;
        for (const m of hits) { if (!m.isAlive) continue; const d = distanceSq(m.pos, s.pos); if (d <= bd) { bd = d; t = m; } }
        if (!t) continue;
        t.takeDamage(s.attack * FOLLOW_STAB.mult);
        s.onHit(t);
        s.facingDirection = t.pos.x >= s.pos.x ? 1 : -1;
        if (inView(s.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new FollowStabEffect(s.pos, t.pos));
    }
}
function raiseSpirit(s) {
    if (!s.image) return;
    warState().lance.spirits.push({ x: s.pos.x, y: s.pos.y, t: 0, cd: 0, atk: s.attack, face: s.facingDirection || 1, img: s.image, w: s.imageWidth * (s.drawScale || 1), h: s.imageHeight * (s.drawScale || 1), iw: s.imageWidth, ih: s.imageHeight });
    if (inView(s.pos)) spawnParticles(s.pos.x, s.pos.y - 8, SPIRIT_COLOR, 12, 70, 0.6, 3);
}
// 火槍：槍頭綁著一支竹火筒，筒口朝前噴出三層火舌（外橘、中黃、芯白），火舌邊緣抖動，前端噴出火星
const FIRE_OUTER = '#FB8C00', FIRE_MID = '#FFC107', FIRE_CORE = '#FFF8E1';
class FireLanceEffect extends TimedEffect {
    constructor(from, a) { super({ x: from.x, y: from.y }, FIRE_LANCE.time); this.a = a; this.seed = Math.random() * 10; }
    draw(ctx) {
        const F = FIRE_LANCE, k = 1 - this.life / this.duration, grow = Math.min(1, k / 0.35), fade = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        const base = ctx.getTransform();
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y - 6); ctx.rotate(this.a);
        // 火筒：竹節、兩道銅箍
        ctx.fillStyle = '#A1887F'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.rect(10, -3.5, 13, 7); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = BRASS; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(13, -3.5); ctx.lineTo(13, 3.5); ctx.moveTo(20, -3.5); ctx.lineTo(20, 3.5); ctx.stroke();
        ctx.globalAlpha = fade;
        const L = F.reach * grow, half = Math.tan(F.arc / 2);
        for (const [col, s] of [[FIRE_OUTER, 1], [FIRE_MID, 0.68], [FIRE_CORE, 0.36]]) {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.moveTo(22, -2.5 * s);
            for (let i = 1; i <= 6; i++) {
                const x = 22 + (L * s) * i / 6, w = half * (x - 22) * (s < 1 ? s + 0.2 : 1) + 3 * s, wob = Math.sin(this.seed + i * 1.9 + k * 18) * 4 * s;
                ctx.lineTo(x, -w + wob);
            }
            ctx.quadraticCurveTo(22 + L * s * 1.08, 0, 22 + L * s, half * L * s * (s < 1 ? s + 0.2 : 1));
            for (let i = 5; i >= 1; i--) {
                const x = 22 + (L * s) * i / 6, w = half * (x - 22) * (s < 1 ? s + 0.2 : 1) + 3 * s, wob = Math.sin(this.seed + i * 2.3 + k * 16) * 4 * s;
                ctx.lineTo(x, w + wob);
            }
            ctx.lineTo(22, 2.5 * s); ctx.closePath(); ctx.fill();
            if (s === 1) { ctx.strokeStyle = 'rgba(62, 39, 35, 0.6)'; ctx.lineWidth = 1.2; ctx.stroke(); }
        }
        ctx.setTransform(base);
        ctx.restore();
        if (k < 0.5 && Math.random() < 0.5) {
            const d = 22 + F.reach * grow, x = this.pos.x + Math.cos(this.a) * d, y = this.pos.y - 6 + Math.sin(this.a) * d;
            spawnParticles(x, y, FIRE_MID, 2, 80, 0.3, 2);
        }
    }
}
// 槍花：每隻被刺的怪各一道槍，槍頭那一端抖出一朵白梅（五瓣、金蕊），轉著散開
const plumSprite = spriteOnce(24 * 3, 24 * 3, g => {
    g.scale(3, 3); g.translate(12, 12);
    g.fillStyle = '#FFFDF5'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1;
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 - Math.PI / 2; g.beginPath(); g.arc(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 4.4, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#FFFDF5'; g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = LEGION_GOLD; g.strokeStyle = '#F9A825'; g.lineWidth = 0.7;
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 - Math.PI / 2 + 0.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 3.4, Math.sin(a) * 3.4); g.stroke(); g.beginPath(); g.arc(Math.cos(a) * 3.6, Math.sin(a) * 3.6, 0.9, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.arc(0, 0, 1.4, 0, Math.PI * 2); g.fill();
});
class SpearFlowerEffect extends TimedEffect {
    constructor(from, tos, a) {
        super({ x: from.x, y: from.y }, SPEAR_FLOWER.time);
        this.thrusts = tos.map(t => new SpearThrustEffect(from, t));
        this.a = a;
    }
    update(dt) { super.update(dt); for (const t of this.thrusts) t.update(dt); }
    draw(ctx) {
        for (const t of this.thrusts) if (t.life > 0) t.draw(ctx);
        const k = 1 - this.life / this.duration, x = this.pos.x + Math.cos(this.a) * 30, y = this.pos.y - 8 + Math.sin(this.a) * 30;
        const base = ctx.getTransform(), S = 14 + 12 * Math.sin(Math.min(1, k * 2) * Math.PI / 2);
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        drawImageAt(ctx, base, plumSprite(), x, y, k * 2.4, 1, -S / 2, -S / 2, S, S);
        ctx.setTransform(base);
        ctx.restore();
    }
}
// 回馬槍：長槍倒過來，槍尾的銅錐往背後捅出去，身邊一道白色的回身弧
const sauroterSprite = spriteOnce(44 * 3, 10 * 3, g => {
    g.scale(3, 3); g.translate(2, 5);
    g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3.4; g.beginPath(); g.moveTo(0, 0); g.lineTo(30, 0); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(30, 0); g.stroke();
    g.fillStyle = BRASS; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(28, -2.6); g.lineTo(32, -2.6); g.lineTo(32, -1.6); g.lineTo(40, 0); g.lineTo(32, 1.6); g.lineTo(32, 2.6); g.lineTo(28, 2.6); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#FFF3C4'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(32.5, -0.6); g.lineTo(37.5, -0.2); g.stroke();
});
class TurnStabEffect extends TimedEffect {
    constructor(from, to) { super({ x: from.x, y: from.y }, TURN_STAB.time); this.a = Math.atan2(to.y - from.y, to.x - from.x); this.len = Math.hypot(to.x - from.x, to.y - from.y); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, ext = Math.sin(Math.min(1, k * 1.8) * Math.PI / 2) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
        const base = ctx.getTransform(), tip = Math.max(0, this.len * ext - 40);
        ctx.save();
        ctx.globalAlpha = Math.min(1, ext * 1.5);
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y - 6, 16, this.a + Math.PI * 0.35, this.a + Math.PI * 1.05); ctx.stroke();
        drawImageAt(ctx, base, sauroterSprite(), this.pos.x, this.pos.y - 5, this.a, 1, tip - 2, -5, 44, 10);
        ctx.setTransform(base);
        ctx.restore();
    }
}
// 鉤鐮：長槍側邊的彎鉤從怪的腳下掃過去再往回一扯，扯的那一下腳邊揚起塵土
const hookSprite = spriteOnce(40 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(2, 12);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3.4; g.beginPath(); g.moveTo(0, 0); g.lineTo(28, 0); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(28, 0); g.stroke();
    g.fillStyle = STEEL_LIGHT; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(27, -1.8); g.lineTo(37, 0); g.lineTo(27, 1.8); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(26, -1); g.quadraticCurveTo(30, -9, 24, -10.5); g.quadraticCurveTo(27, -6, 23, -1.5); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(26.5, -3); g.quadraticCurveTo(28, -7, 25.5, -8.8); g.stroke();
});
class HookEffect extends TimedEffect {
    constructor(from, to) { super({ x: from.x, y: from.y }, HOOK_SPEAR.time); this.to = { x: to.x, y: to.y }; this.a = Math.atan2(to.y - from.y, to.x - from.x); this.len = Math.hypot(to.x - from.x, to.y - from.y); this.dust = false; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, reach = k < 0.45 ? k / 0.45 : 1 - (k - 0.45) / 0.55 * 0.7;
        const base = ctx.getTransform(), tip = Math.max(-8, this.len + 6 - 36 + (reach - 1) * 20), dip = Math.sin(Math.min(1, k / 0.45) * Math.PI) * 0.35;
        if (k > 0.45 && !this.dust) { this.dust = true; if (inView(this.to)) spawnParticles(this.to.x, this.to.y + 6, CHARGE_DUST, 6, 60, 0.35, 3); }
        ctx.save();
        ctx.globalAlpha = k < 0.8 ? 1 : 1 - (k - 0.8) / 0.2;
        drawImageAt(ctx, base, hookSprite(), this.pos.x, this.pos.y + 4, this.a + dip, 1, tip - 2, -12, 40, 20);
        ctx.setTransform(base);
        ctx.restore();
    }
}
// 齊步：每個長槍兵腳下踏出一個釘靴印（鞋底一排鞋釘），一圈塵土往外推
const bootSprite = spriteOnce(16 * 3, 24 * 3, g => {
    g.scale(3, 3); g.translate(8, 12);
    g.fillStyle = 'rgba(62, 39, 35, 0.75)'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.ellipse(0, -4, 5, 6.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(0, 7, 3.8, 3.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = STEEL_LIGHT;
    for (const [x, y] of [[-2.6, -7], [0, -8], [2.6, -7], [-3, -3.5], [0, -3.5], [3, -3.5], [-2, 0], [2, 0], [-1.6, 7], [1.6, 7]]) { g.beginPath(); g.arc(x, y, 0.8, 0, Math.PI * 2); g.fill(); }
});
class StompEffect extends TimedEffect {
    constructor(s) { super({ x: s.pos.x, y: s.pos.y + s.imageHeight * 0.36 }, 0.45); this.side = Math.random() < 0.5 ? -1 : 1; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, R = LOCKSTEP.r * (0.4 + 0.6 * Math.sin(Math.min(1, k * 1.6) * Math.PI / 2));
        ctx.save();
        ctx.globalAlpha = 0.7 * (1 - k);
        ctx.strokeStyle = '#D7CCC8'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y, R, R * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.drawImage(bootSprite(), this.pos.x + this.side * 5 - 6, this.pos.y - 9, 12, 18);
        ctx.restore();
    }
}
// 英靈：倒下的長槍兵變成淡青色的半透明身影（身上一層光暈、腳下漸淡、往上飄小光點），出槍時槍也是淡青的
const SPIRIT_COLOR = '#B3E5FC';
class SpiritThrustEffect extends TimedEffect {
    constructor(from, to) { super({ x: from.x, y: from.y }, THRUST_TIME); this.to = { x: to.x, y: to.y }; this.a = Math.atan2(to.y - from.y, to.x - from.x); this.len = Math.hypot(to.x - from.x, to.y - from.y); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, ext = Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
        const ux = Math.cos(this.a), uy = Math.sin(this.a), tip = this.len * ext;
        ctx.save();
        ctx.lineCap = 'round';
        for (const [c, wd, al] of [[SPIRIT_COLOR, 7, 0.35], ['#E1F5FE', 3, 0.9]]) {
            ctx.globalAlpha = al * ext; ctx.strokeStyle = c; ctx.lineWidth = wd;
            ctx.beginPath(); ctx.moveTo(this.pos.x + ux * 4, this.pos.y + uy * 4 - 6); ctx.lineTo(this.pos.x + ux * tip, this.pos.y + uy * tip - 6); ctx.stroke();
        }
        ctx.globalAlpha = ext; ctx.fillStyle = '#FFFFFF';
        ctx.beginPath(); ctx.moveTo(this.pos.x + ux * (tip + 8), this.pos.y + uy * (tip + 8) - 6);
        ctx.lineTo(this.pos.x + ux * tip - uy * 3.5, this.pos.y + uy * tip + ux * 3.5 - 6); ctx.lineTo(this.pos.x + ux * tip + uy * 3.5, this.pos.y + uy * tip - ux * 3.5 - 6); ctx.closePath(); ctx.fill();
        ctx.restore();
    }
}
function drawSpirits(ctx, L) {
    for (const g of L.spirits) {
        if (!inView(g)) continue;
        const left = HEROIC_SPIRIT.time - g.t, fade = Math.min(1, left / HEROIC_SPIRIT.fade, g.t / 0.4), bob = Math.sin(g.t * 4) * 2;
        ctx.globalAlpha = 0.5 * fade;
        const glow = getGlowSprite(SPIRIT_COLOR);
        ctx.drawImage(glow, g.x - g.w * 0.75, g.y - g.h * 0.7 + bob, g.w * 1.5, g.h * 1.4);
        ctx.globalAlpha = 0.75 * fade;
        ctx.drawImage(getSprite(g.img, g.iw, g.ih, SPIRIT_COLOR, 0.85, g.face < 0), g.x - g.w / 2, g.y - g.h / 2 - 6 + bob, g.w, g.h);
        ctx.globalAlpha = 1;
        if (Math.random() < 0.15) spawnParticles(g.x + randomInRange(-8, 8), g.y + 8, '#E1F5FE', 1, 30, 0.7, 2);
    }
}
// 鐵索：兩個長槍兵之間一串鐵環（正面的橢圓環、側面的扁環交替），中間微微下垂
const linkFace = spriteOnce(12 * 3, 8 * 3, g => {
    g.scale(3, 3); g.translate(6, 4);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.8; g.beginPath(); g.ellipse(0, 0, 4, 2.2, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = STEEL_DARK; g.lineWidth = 1.3; g.beginPath(); g.ellipse(0, 0, 4, 2.2, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = STEEL_LIGHT; g.lineWidth = 0.6; g.beginPath(); g.ellipse(0, 0, 4, 2.2, 0, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
});
const linkSide = spriteOnce(12 * 3, 6 * 3, g => {
    g.scale(3, 3); g.translate(6, 3);
    g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3.4; g.beginPath(); g.moveTo(-4.4, 0); g.lineTo(4.4, 0); g.stroke();
    g.strokeStyle = STEEL_DARK; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-4.4, 0); g.lineTo(4.4, 0); g.stroke();
    g.strokeStyle = STEEL_LIGHT; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-3, -0.5); g.lineTo(2, -0.5); g.stroke();
});
function drawChains(ctx, L) {
    if (!L.chains.length) return;
    const base = ctx.getTransform(), face = linkFace(), side = linkSide(), step = IRON_CHAIN.link;
    for (const [a, b] of L.chains) {
        if (!a.isAlive || !b.isAlive || (!inView(a.pos) && !inView(b.pos))) continue;
        // 拉在小腿的高度、畫在士兵底下：拉在腰上的話整串橫過士兵的身體，一群兵擠在一起時看不出誰是誰
        const fy = a.imageHeight * 0.28, x0 = a.pos.x, y0 = a.pos.y + fy, x1 = b.pos.x, y1 = b.pos.y + fy, len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(len / step)), ang = Math.atan2(y1 - y0, x1 - x0);
        const sag = Math.min(10, len * 0.08);
        for (let i = 0; i <= n; i++) {
            const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag;
            if (i % 2) drawImageAt(ctx, base, side, x, y, ang, 1, -6, -3, 12, 6);
            else drawImageAt(ctx, base, face, x, y, ang, 1, -6, -4, 12, 8);
        }
    }
    ctx.setTransform(base);
}
// 磨好的槍：槍尖一閃一閃的金色四角星（每個長槍兵一顆，貼圖分 4 檔亮度）
const whetGlint = spriteOnce(16 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(8, 8);
    g.fillStyle = '#FFF59D'; g.strokeStyle = '#F9A825'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, -7); g.quadraticCurveTo(1, -1, 7, 0); g.quadraticCurveTo(1, 1, 0, 7); g.quadraticCurveTo(-1, 1, -7, 0); g.quadraticCurveTo(-1, -1, 0, -7); g.fill(); g.stroke();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(0, 0, 1.6, 0, Math.PI * 2); g.fill();
});
function drawWhetGlints(ctx) {
    const img = whetGlint();
    for (const s of gameState.summons) {
        if (!s.whet || !s.isAlive || !(s instanceof Spearman) || !inView(s.pos)) continue;
        const sc = s.drawScale || 1, S = 9 + 3 * Math.sin(worldTime * 9 + s.uid);
        ctx.drawImage(img, s.pos.x + (s.facingDirection || 1) * 13 * sc - S / 2, s.pos.y - s.imageHeight * 0.42 * sc - S / 2, S, S);
    }
}
function drawLanceExtras(ctx, w) {
    const L = w.lance;
    if (bl('whetSpear')) drawWhetGlints(ctx);
    if (L.spirits.length) drawSpirits(ctx, L);
}

// ---------- 弩陣補的卡（規則在檔頭 HEAVY_BOLT 那一段） ----------
function liveCrossbowmen() { return gameState.summons.filter(s => s.isAlive && s instanceof Crossbowman); }
function bowAtk() { const l = liveCrossbowmen(); return l.length ? l.reduce((n, s) => n + s.attack, 0) / l.length : CONFIG.crossbowman.baseAttack; }
function shootBolt(x, y, target, dmg, owner) {
    const pr = getProjectileFromPool();
    pr.init(x, y, target, CONFIG.crossbowman, dmg, owner, 0, false);
    if (bl('fireArrow')) pr.style = 'fireBolt';
    gameState.projectiles.push(pr);
}
function windCut(s, t) {
    const W = WIND_CUT, dx = t.pos.x - s.pos.x, dy = t.pos.y - s.pos.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, list = [];
    monsterGrid.forEachTouching({ x: (s.pos.x + t.pos.x) / 2, y: (s.pos.y + t.pos.y) / 2 }, len / 2 + W.width, m => {
        if (m !== t && m.isAlive && !m.stealthed && touchesBand(s.pos, ux, uy, len, W.width, m)) list.push(m);
    });
    list.sort((a, b) => distanceSq(a.pos, s.pos) - distanceSq(b.pos, s.pos));
    const hit = list.slice(0, blessVal('windCut')), dmg = s.attack * W.mult;
    for (const m of hit) m.takeDamage(dmg);
    if (inView(s.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new WindCutEffect(s.pos, t.pos, hit.map(m => ({ x: m.pos.x, y: m.pos.y }))));
}
// 拾箭：掉在打中的地方，但最遠只離你 far（不會掉進遠處的怪堆裡要你衝進去撿）
function dropArrow(at) {
    const p = gameState.player, A = ARROW_RECOVER, dx = at.x - p.pos.x, dy = at.y - p.pos.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, A.far / d);
    warState().bow.drops.push({ x: p.pos.x + dx * k + randomInRange(-10, 10), y: p.pos.y + dy * k + randomInRange(-10, 10), t: 0, a: randomInRange(-0.5, 0.5) });
}
function pickArrow(q, p) {
    const A = ARROW_RECOVER, list = [];
    monsterGrid.forEachTouching(p.pos, A.aim, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, p.pos) <= A.aim * A.aim) list.push(m); });
    if (inView(q)) { spawnParticles(q.x, q.y, LEGION_GOLD, 10, 90, 0.4, 2.5); gameState.visualEffects.push(new PickupFlashEffect(q)); }
    if (!list.length) return;
    list.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    const n = blessVal('arrowRecover'), dmg = bowAtk() * A.mult;
    for (let i = 0; i < n; i++) afterDelay(i * 0.05, () => { const t = list[i % list.length]; if (t.isAlive) shootBolt(p.pos.x, p.pos.y - 8, t, dmg, null); });
}
function coverFire(src) {
    const B = warState().bow;
    if (!src.isAlive || !src.pos || worldTime - B.coverAt < COVER_FIRE.cd) return;
    const list = liveCrossbowmen().filter(s => distanceSq(s.pos, src.pos) <= s.attackRangeSq * 1.5);
    if (!list.length) return;
    B.coverAt = worldTime;
    list.sort((a, b) => distanceSq(a.pos, src.pos) - distanceSq(b.pos, src.pos));
    for (const s of list.slice(0, blessVal('coverFire'))) shootBolt(s.pos.x, s.pos.y, src, s.attack * COVER_FIRE.mult, s);
    if (inView(src.pos)) gameState.visualEffects.push(new CoverMarkEffect(src));
}
function whistleBurst(q) {
    const W = WHISTLE;
    monsterGrid.forEachTouching(q, W.r, m => {
        if (!m.isAlive || m.stealthed || distanceSq(m.pos, q) > (W.r + m.radius) ** 2) return;
        m.takeDamage(q.dmg);
        m.stun(W.stun);
    });
    if (inView(q)) { gameState.visualEffects.push(new WhistleBurstEffect(q)); spawnParticles(q.x, q.y, '#ECEFF1', 6, 60, 0.3, 2); }
}
function spawnAmbusher(p, w) {
    const side = Math.random() < 0.5 ? -1 : 1, x = p.pos.x - w.fy * AMBUSH.side * side, y = p.pos.y + w.fx * AMBUSH.side * side;
    const s = new Crossbowman(x, y, gameState.units.Crossbowman.level, p);
    s.temp = worldTime + AMBUSH.life;
    s.ambush = true;
    gameState.summons.push(s);
    if (inView(s.pos)) spawnParticles(x, y + 6, '#66BB6A', 10, 60, 0.45, 3);
}
function updateBowExtras(dt, w, p) {
    const B = w.bow, fight = p.isAlive && !gameState.betweenWaves;
    if (w.still) {
        if (fight && bl('haltVolley') && B.moveT >= HALT_VOLLEY.need) {
            const n = blessVal('haltVolley');
            for (const s of liveCrossbowmen()) {
                if (inView(s.pos)) addWorldFx({ kind: 'ring', x: s.pos.x, y: s.pos.y + s.imageHeight * 0.3, r0: 4, r1: 22, width: 3, color: LEGION_GOLD, life: 0.3 });
                for (let i = 0; i < n; i++) afterDelay(i * HALT_VOLLEY.gap, () => {
                    if (!s.isAlive) return;
                    const t = monsterGrid.nearestShared(s.pos, s.attackRange);
                    if (t && t.isAlive && !t.stealthed) shootBolt(s.pos.x, s.pos.y, t, s.attack, s);
                });
            }
        }
        B.moveT = 0;
    } else B.moveT += dt;
    for (let i = B.drops.length - 1; i >= 0; i--) {
        const q = B.drops[i];
        q.t += dt;
        if (q.t > ARROW_RECOVER.life) { B.drops.splice(i, 1); continue; }
        if (p.isAlive && distanceSq(q, p.pos) <= ARROW_RECOVER.pick ** 2) { B.drops.splice(i, 1); pickArrow(q, p); }
    }
    if (fight && bl('whistle') && (B.whistleT -= dt) <= 0) {
        B.whistleT = WHISTLE.every;
        const list = liveCrossbowmen().sort(() => Math.random() - 0.5), n = blessVal('whistle');
        for (let i = 0; i < Math.min(n, list.length * 3); i++) {
            const s = list[i % list.length], t = monsterGrid.nearestShared(s.pos, s.attackRange);
            if (!t || !t.isAlive) continue;
            B.whistles.push({ x0: s.pos.x, y0: s.pos.y - 8, x: t.pos.x + randomInRange(-14, 14), y: t.pos.y + randomInRange(-14, 14), t: -i * 0.1, dmg: s.attack * WHISTLE.mult });
        }
    }
    for (let i = B.whistles.length - 1; i >= 0; i--) {
        const q = B.whistles[i];
        if ((q.t += dt) < WHISTLE.flight) continue;
        B.whistles.splice(i, 1);
        whistleBurst(q);
    }
    if (bl('porcupine') && (B.quillT -= dt) <= 0) {
        B.quillT = PORCUPINE.tick;
        const per = bowAtk() * quillPer() * PORCUPINE.tick, fall = PORCUPINE.tick / PORCUPINE.stay;
        for (const m of gameState.monsters) {
            if (!m.quills || !m.isAlive) continue;
            m.takeDamage(per * m.quills);
            // 每根箭每次結算有 fall 的機會掉下來：插著的箭平均留 stay 秒
            const drop = m.quills * fall;
            m.quills = Math.max(0, m.quills - Math.floor(drop) - (Math.random() < drop % 1 ? 1 : 0));
        }
    }
    if (fight && !w.still && bl('ambushers') && (B.ambushT -= dt) <= 0) { B.ambushT = AMBUSH.every; spawnAmbusher(p, w); }
    if (bl('kiteString')) updateKite(dt, w, p, B);
}
function updateKite(dt, w, p, B) {
    const K = KITE;
    if (!B.kite) B.kite = { x: p.pos.x - w.fx * K.len, y: p.pos.y - w.fy * K.len, a: Math.atan2(-w.fy, -w.fx), tickT: 0, trail: [] };
    const k = B.kite;
    // 走動時風箏落在你身後；站著時繞著你慢慢飄
    if (w.still) k.a += K.orbit * dt; else k.a = Math.atan2(-w.fy, -w.fx);
    const tx = p.pos.x + Math.cos(k.a) * K.len, ty = p.pos.y + Math.sin(k.a) * K.len, f = Math.min(1, K.follow * dt);
    k.x += (tx - k.x) * f; k.y += (ty - k.y) * f;
    k.trail.unshift({ x: k.x, y: k.y });
    if (k.trail.length > 18) k.trail.length = 18;
    if (!p.isAlive || gameState.betweenWaves || (k.tickT -= dt) > 0) return;
    k.tickT = K.tick;
    const hx = p.pos.x, hy = p.pos.y - 10, dx = k.x - hx, dy = k.y - hy, len = Math.hypot(dx, dy) || 1, dmg = bowAtk() * K.mult;
    monsterGrid.forEachTouching({ x: (hx + k.x) / 2, y: (hy + k.y) / 2 }, len / 2 + K.width, m => {
        if (!m.isAlive || m.stealthed || !touchesBand({ x: hx, y: hy }, dx / len, dy / len, len, K.width, m)) return;
        m.takeDamage(dmg);
        if (inView(m.pos) && Math.random() < 0.4) spawnParticles(m.pos.x, m.pos.y - 4, '#ECEFF1', 2, 60, 0.2, 2);
    });
}
// 重矢：一支粗鐵弩箭（鐵箭頭、三片硬羽）插在打中的地方，後面一圈灰色衝擊波和塵土
const heavyBoltSprite = spriteOnce(40 * 3, 14 * 3, g => {
    g.scale(3, 3); g.translate(2, 7);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.fillStyle = '#90A4AE'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -4.5); g.lineTo(8, -1.6); g.lineTo(8, 1.6); g.lineTo(0, 4.5); g.lineTo(3, 0); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 4.4; g.beginPath(); g.moveTo(4, 0); g.lineTo(28, 0); g.stroke();
    g.strokeStyle = WOOD_DARK; g.lineWidth = 2.6; g.beginPath(); g.moveTo(4, 0); g.lineTo(28, 0); g.stroke();
    g.strokeStyle = STEEL_DARK; g.lineWidth = 2.8; g.beginPath(); g.moveTo(12, 0); g.lineTo(14, 0); g.moveTo(20, 0); g.lineTo(22, 0); g.stroke();
    g.fillStyle = STEEL_MID; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(27, -1.6); g.lineTo(38, 0); g.lineTo(27, 1.6); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(27, -1.4); g.lineTo(35, -1.2); g.lineTo(37, 0); g.closePath(); g.fillStyle = STEEL_LIGHT; g.fill();
});
class HeavyBoltEffect extends TimedEffect {
    constructor(at, a) { super(at, HEAVY_BOLT.time); this.a = a; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, base = ctx.getTransform(), x = this.pos.x, y = this.pos.y - 6;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#CFD8DC'; ctx.lineWidth = 3.5 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(x, y, 8 + 26 * k, this.a - 1.1, this.a + 1.1); ctx.stroke();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        drawImageAt(ctx, base, heavyBoltSprite(), x, y, this.a, 1, -32 + 6 * Math.min(1, k * 4), -7, 40, 14);
        ctx.setTransform(base);
        ctx.restore();
    }
}
// 破風：沿著弩箭飛的路颳過兩三道淡青的風線（彎彎的弧），被割到的怪身上一道白色斜切
class WindCutEffect extends TimedEffect {
    constructor(from, to, cuts) { super({ x: from.x, y: from.y }, WIND_CUT.time); this.to = { x: to.x, y: to.y }; this.cuts = cuts; this.side = Math.random() < 0.5 ? -1 : 1; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, x0 = this.pos.x, y0 = this.pos.y - 6, x1 = this.to.x, y1 = this.to.y - 6, dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
        const head = Math.min(1, k * 2.2), tail = Math.max(0, k * 2.2 - 0.9);
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const off = (i - 1) * 9 * this.side, bend = 10 * (i === 1 ? 1 : -0.6);
            const ax = x0 + dx * tail + nx * off, ay = y0 + dy * tail + ny * off, bx = x0 + dx * head + nx * off, by = y0 + dy * head + ny * off;
            const cx = (ax + bx) / 2 + nx * bend, cy = (ay + by) / 2 + ny * bend;
            ctx.globalAlpha = (1 - k) * (i === 1 ? 0.9 : 0.55);
            ctx.strokeStyle = '#B2EBF2'; ctx.lineWidth = i === 1 ? 2.6 : 1.6;
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke();
        }
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.2;
        for (const c of this.cuts) { ctx.beginPath(); ctx.moveTo(c.x - 7, c.y - 12); ctx.lineTo(c.x + 7, c.y + 2); ctx.stroke(); }
        ctx.restore();
    }
}
// 拾箭：地上一支斜插的弩箭（箭羽朝上、箭桿入土、腳邊一小撮土），一明一暗地閃金光提示可以撿
const groundBoltSprite = spriteOnce(20 * 3, 26 * 3, g => {
    g.scale(3, 3); g.translate(10, 22);
    g.fillStyle = '#6D4C41'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.ellipse(0, 1, 6, 2.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(4, -16); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(4, -16); g.stroke();
    g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(3.4, -13); g.lineTo(0, -17); g.lineTo(1.2, -20.5); g.lineTo(4.4, -17.5); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(3.8, -13); g.lineTo(7.6, -16); g.lineTo(7.4, -19.6); g.lineTo(4.6, -17.2); g.closePath(); g.fill(); g.stroke();
});
const pickGlow = () => getGlowSprite(LEGION_GOLD);
class PickupFlashEffect extends TimedEffect {
    constructor(q) { super(q, 0.35); }
    draw(ctx) {
        const k = 1 - this.life / this.duration;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y - 8, 6 + 22 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 掩護：打你的那隻怪身上一個金色準星（外圈＋四道刻度），收縮一下就消失
class CoverMarkEffect extends TimedEffect {
    constructor(m) { super(m.pos, 0.45); this.m = m; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, m = this.m, x = m.isAlive ? m.pos.x : this.pos.x, y = (m.isAlive ? m.pos.y : this.pos.y) - (m.imageHeight || 20) * 0.15;
        const r = (m.radius || 12) + 12 - 6 * Math.min(1, k * 3);
        ctx.save();
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        for (const [c, lw] of [[SHAPE_OUTLINE, 4.5], [LEGION_GOLD, 2.2]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + ux * (r - 5), y + uy * (r - 5)); ctx.lineTo(x + ux * (r + 6), y + uy * (r + 6)); }
            ctx.stroke();
        }
        ctx.restore();
    }
}
// 鳴鏑：箭頭是一顆帶孔的骨哨（米白哨球、兩個黑孔），飛的時候拖一串小聲紋；落地炸出三圈往外擴的聲波弧
const whistleSprite = spriteOnce(30 * 3, 12 * 3, g => {
    g.scale(3, 3); g.translate(2, 6);
    g.lineCap = 'round';
    g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(0, -3); g.lineTo(5, -1); g.lineTo(5, 1); g.lineTo(0, 3); g.lineTo(2, 0); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.8; g.beginPath(); g.moveTo(3, 0); g.lineTo(19, 0); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 1.4; g.beginPath(); g.moveTo(3, 0); g.lineTo(19, 0); g.stroke();
    g.fillStyle = '#FFF8E1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(22, 0, 4.4, 3.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(21, -1.2, 0.9, 0, Math.PI * 2); g.arc(23.4, 1, 0.9, 0, Math.PI * 2); g.fill();
    g.fillStyle = STEEL_MID; g.beginPath(); g.moveTo(26, -1.4); g.lineTo(29, 0); g.lineTo(26, 1.4); g.closePath(); g.fill(); g.stroke();
});
class WhistleBurstEffect extends TimedEffect {
    constructor(q) { super({ x: q.x, y: q.y }, 0.5); }
    draw(ctx) {
        const k = 1 - this.life / this.duration;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const kk = k * 1.5 - i * 0.2;
            if (kk <= 0 || kk >= 1) continue;
            const r = 10 + WHISTLE.r * kk;
            ctx.globalAlpha = 1 - kk;
            for (const [c, lw] of [[SHAPE_OUTLINE, 4.5], ['#FFF8E1', 2.4]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw;
                for (const a0 of [-Math.PI * 0.9, -Math.PI * 0.4, Math.PI * 0.1, Math.PI * 0.6]) { ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y - 6, r, a0, a0 + 0.7); ctx.stroke(); }
            }
        }
        ctx.restore();
    }
}
// 箭蝟：怪身上插著的弩箭（貼圖分 1～4 根四張，插越多根越多，最多畫 show 根）
const quillSprites = [1, 2, 3, 4].map(n => spriteOnce(28 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(14, 14);
    g.lineCap = 'round';
    const spots = [[-4, 0, -2.3], [4, -2, -0.7], [0, -4, -1.6], [-1, 2, -0.2]];
    for (let i = 0; i < n; i++) {
        const [x, y, a] = spots[i], ex = x + Math.cos(a) * 11, ey = y + Math.sin(a) * 11;
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.6; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
        g.strokeStyle = WOOD; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
        g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
        const nx = -Math.sin(a) * 2.2, ny = Math.cos(a) * 2.2, bx = x + Math.cos(a) * 7, by = y + Math.sin(a) * 7;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(ex + nx, ey + ny); g.lineTo(ex, ey); g.lineTo(ex - nx, ey - ny); g.closePath(); g.fill(); g.stroke();
    }
}));
// 伏兵：埋伏的弩手下半身藏在一叢灌木後面（深淺兩層綠葉、幾片亮葉）
const bushSprite = spriteOnce(40 * 3, 24 * 3, g => {
    g.scale(3, 3); g.translate(20, 14);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    g.fillStyle = '#2E7D32';
    for (const [x, y, r] of [[-12, 2, 7], [12, 2, 7], [-5, -2, 8], [6, -2, 8], [0, 4, 9]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#43A047';
    for (const [x, y, r] of [[-12, 2, 5.5], [12, 2, 5.5], [-5, -2, 6.5], [6, -2, 6.5], [0, 4, 7.5]]) { g.beginPath(); g.arc(x, y - 0.8, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#81C784';
    for (const [x, y, a] of [[-8, -5, 0.6], [4, -7, -0.5], [10, -1, 0.9], [-2, 1, -0.3], [-14, 0, 0.2]]) { g.beginPath(); g.ellipse(x, y, 2.6, 1.2, a, 0, Math.PI * 2); g.fill(); }
});
// 風箏：菱形紙鳶（藍底、金邊、中間一隻金色的鷹、木十字骨架），尾巴一串金色蝴蝶結隨風擺
const kiteSprite = spriteOnce(36 * 3, 44 * 3, g => {
    g.scale(3, 3); g.translate(18, 20);
    g.lineJoin = 'round';
    g.fillStyle = '#1565C0'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(0, -19); g.lineTo(15, -4); g.lineTo(0, 22); g.lineTo(-15, -4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = LEGION_BLUE; g.beginPath(); g.moveTo(0, -19); g.lineTo(15, -4); g.lineTo(0, -4); g.closePath(); g.fill(); g.beginPath(); g.moveTo(0, -4); g.lineTo(-15, -4); g.lineTo(0, 22); g.closePath(); g.fill();
    g.strokeStyle = LEGION_GOLD; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, -16); g.lineTo(12.5, -4); g.lineTo(0, 18.5); g.lineTo(-12.5, -4); g.closePath(); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 1.1; g.beginPath(); g.moveTo(0, -19); g.lineTo(0, 22); g.moveTo(-15, -4); g.lineTo(15, -4); g.stroke();
    g.fillStyle = LEGION_GOLD; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, -10); g.quadraticCurveTo(5, -7, 10, -9); g.quadraticCurveTo(6, -3, 2, -3); g.lineTo(1.5, 3); g.lineTo(0, 1.5); g.lineTo(-1.5, 3); g.lineTo(-2, -3); g.quadraticCurveTo(-6, -3, -10, -9); g.quadraticCurveTo(-5, -7, 0, -10); g.closePath(); g.fill(); g.stroke();
});
const kiteBow = spriteOnce(12 * 3, 8 * 3, g => {
    g.scale(3, 3); g.translate(6, 4);
    g.fillStyle = LEGION_GOLD; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-5, -3); g.lineTo(-5, 3); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(5, -3); g.lineTo(5, 3); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#F9A825'; g.beginPath(); g.arc(0, 0, 1.3, 0, Math.PI * 2); g.fill(); g.stroke();
});
function drawKite(ctx, k, p) {
    const hx = p.pos.x + 6, hy = p.pos.y - 12, mx = (hx + k.x) / 2, my = (hy + k.y) / 2 + Math.min(18, Math.hypot(k.x - hx, k.y - hy) * 0.12);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(38, 50, 56, 0.85)'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(mx, my, k.x, k.y); ctx.stroke();
    ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(mx, my, k.x, k.y); ctx.stroke();
    // 尾巴：沿著風箏剛飛過的路排一串蝴蝶結
    const bow = kiteBow(), t = k.trail;
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.9)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(k.x, k.y + 18);
    for (let i = 3; i < t.length; i += 3) ctx.lineTo(t[i].x + Math.sin(worldTime * 6 + i) * 3, t[i].y + 18 + i * 1.2);
    ctx.stroke();
    for (let i = 3; i < t.length; i += 3) ctx.drawImage(bow, t[i].x + Math.sin(worldTime * 6 + i) * 3 - 6, t[i].y + 18 + i * 1.2 - 4, 12, 8);
    const base = ctx.getTransform(), S = KITE.size, tilt = Math.sin(worldTime * 2.4) * 0.18;
    drawImageAt(ctx, base, kiteSprite(), k.x, k.y, tilt, 1, -S * 0.41, -S * 0.45, S * 0.82, S);
    ctx.setTransform(base);
    ctx.restore();
}
function drawBowGround(ctx) {
    const B = warState().bow;
    if (!B.drops.length) return;
    const spr = groundBoltSprite(), glow = pickGlow(), blink = Math.sin(worldTime * 8) > 0;
    for (const q of B.drops) {
        if (!inView(q)) continue;
        const fade = Math.min(1, (ARROW_RECOVER.life - q.t) / 1.5);
        ctx.globalAlpha = (blink ? 0.7 : 0.35) * fade;
        ctx.drawImage(glow, q.x - 24, q.y - 30, 48, 48);
        ctx.globalAlpha = fade;
        ctx.drawImage(spr, q.x - 14, q.y - 31, 28, 36);
    }
    ctx.globalAlpha = 1;
}
function drawBowExtras(ctx, w, p) {
    const B = w.bow;
    if (bl('porcupine')) {
        for (const m of gameState.monsters) {
            if (!m.quills || !m.isAlive || !inView(m.pos)) continue;
            const n = Math.min(PORCUPINE.show, Math.ceil(m.quills / 2)), s = (m.radius || 12) / 12 * 36;
            ctx.drawImage(quillSprites[n - 1](), m.pos.x - s / 2, m.pos.y - (m.imageHeight || 24) * 0.2 - s * 0.4, s, s * 22 / 28);
        }
    }
    if (bl('ambushers')) {
        const bush = bushSprite();
        for (const s of gameState.summons) {
            if (!s.ambush || !s.isAlive || !inView(s.pos)) continue;
            const left = s.temp - worldTime;
            ctx.globalAlpha = left < 1 ? left : 1;
            const sc = s.drawScale || 1, bw = 52 * sc;
            ctx.drawImage(bush, s.pos.x - bw / 2, s.pos.y - s.imageHeight * 0.12 * sc, bw, bw * 0.6);
        }
        ctx.globalAlpha = 1;
    }
    if (B.whistles.length) {
        const base = ctx.getTransform(), spr = whistleSprite();
        for (const q of B.whistles) {
            if (q.t < 0) continue;
            const k = q.t / WHISTLE.flight, x = q.x0 + (q.x - q.x0) * k, y = q.y0 + (q.y - q.y0) * k - Math.sin(k * Math.PI) * WHISTLE.arc;
            const a = Math.atan2(q.y - q.y0 - Math.cos(k * Math.PI) * WHISTLE.arc * Math.PI, q.x - q.x0);
            if (!inView({ x, y })) continue;
            ctx.globalAlpha = 0.7; ctx.strokeStyle = '#FFF8E1'; ctx.lineWidth = 1.6;
            for (let i = 1; i <= 2; i++) { ctx.beginPath(); ctx.arc(x - Math.cos(a) * 8 * i, y - Math.sin(a) * 8 * i, 3 + i * 2, a + Math.PI * 0.6, a + Math.PI * 1.4); ctx.stroke(); }
            ctx.globalAlpha = 1;
            drawImageAt(ctx, base, spr, x, y, a, 1, -24, -6, 30, 12);
            ctx.setTransform(base);
        }
    }
    if (p && B.kite && bl('kiteString')) drawKite(ctx, B.kite, p);
}

// ---------- 狂戰補的卡（規則在檔頭 RAGE_WARD 那一段） ----------

function rageWardBlock(p) {
    const F = warState().fury;
    if (F.ward <= 0) return false;
    F.ward--;
    if (inView(p.pos)) { gameState.visualEffects.push(new WardBreakEffect(p)); spawnParticles(p.pos.x, p.pos.y - 8, BERSERK_COLOR, 8, 90, 0.3, 2.5); }
    Sfx.play('hit');
    return true;
}
function lastStand() {
    const w = warState(), F = w.fury, p = gameState.player;
    if (w.berserkT > 0 || !p.isAlive || p.currentHealth > p.maxHealth * LAST_STAND.below) return;
    if (F.standWave !== gameState.currentWave) { F.standWave = gameState.currentWave; F.standUsed = 0; }
    if (F.standUsed >= blessVal('lastStand')) return;
    F.standUsed++;
    startBerserk(w);
    spawnFloatText(p.pos.x, p.pos.y - 58, '背水', BERSERK_COLOR, 15, 1.0, 'lastStand');
}
function shatter(at) {
    const S = SHATTER, list = [];
    monsterGrid.forEachTouching(at, S.reach, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, at) <= (S.reach + m.radius) ** 2) list.push(m); });
    if (!list.length) return;
    list.sort((a, b) => distanceSq(a.pos, at) - distanceSq(b.pos, at));
    const hit = list.slice(0, blessVal('shatter')), dmg = swordDamage() * S.mult;
    for (const m of hit) m.takeDamage(dmg);
    if (inView(at) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new ShardEffect(at, hit.map(m => ({ x: m.pos.x, y: m.pos.y }))));
}
function throwAxes(p, w) {
    const T = THROW_AXE, list = [];
    monsterGrid.forEachTouching(p.pos, T.reach, m => { if (m.isAlive && !m.stealthed) list.push(m); });
    if (!list.length) return;
    list.sort((a, b) => distanceSq(b.pos, p.pos) - distanceSq(a.pos, p.pos));
    const n = blessVal('throwAxe'), dmg = swordDamage() * T.mult;
    for (let i = 0; i < n; i++) {
        const m = list[Math.floor(i * list.length / n)], dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1;
        w.fury.axes.push({ x: p.pos.x, y: p.pos.y, ux: dx / d, uy: dy / d, t: -i * 0.06, dmg, hit: new Set(), back: false });
    }
}
function updateAxes(dt, F, p) {
    const T = THROW_AXE;
    for (let i = F.axes.length - 1; i >= 0; i--) {
        const a = F.axes[i];
        a.t += dt;
        if (a.t < 0) { a.x = p.pos.x; a.y = p.pos.y; continue; }
        let x, y;
        if (a.t < T.out) { const k = Math.sin(a.t / T.out * Math.PI / 2); x = p.pos.x + a.ux * T.reach * k; y = p.pos.y + a.uy * T.reach * k; a.far = { x, y }; }
        else {
            if (!a.back) { a.back = true; a.hit.clear(); }
            const k = Math.min(1, (a.t - T.out) / T.back), e = k * k;
            x = a.far.x + (p.pos.x - a.far.x) * e; y = a.far.y + (p.pos.y - a.far.y) * e;
            if (k >= 1) { F.axes.splice(i, 1); continue; }
        }
        a.x = x; a.y = y;
        monsterGrid.forEachTouching(a, T.r, m => {
            if (!m.isAlive || m.stealthed || a.hit.has(m) || distanceSq(m.pos, a) > (T.r + m.radius) ** 2) return;
            a.hit.add(m);
            m.takeDamage(a.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, STEEL_LIGHT, 3, 70, 0.2, 2);
        });
    }
}
function thunderChop(p) {
    const T = THUNDER_CHOP, list = [];
    monsterGrid.forEachTouching(p.pos, T.reach, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, p.pos) <= T.reach * T.reach) list.push(m); });
    if (!list.length) return;
    list.sort(() => Math.random() - 0.5);
    const n = blessVal('thunderChop'), dmg = swordDamage() * T.mult;
    for (let i = 0; i < n; i++) afterDelay(i * 0.07, () => {
        const m = list[i % list.length], at = { x: m.pos.x, y: m.pos.y };
        monsterGrid.forEachTouching(at, T.r, o => { if (o.isAlive && !o.stealthed && distanceSq(o.pos, at) <= (T.r + o.radius) ** 2) o.takeDamage(dmg); });
        if (inView(at)) { gameState.visualEffects.push(new ThunderEffect(at)); spawnParticles(at.x, at.y, '#FFF59D', 8, 120, 0.3, 2.5); }
    });
    addShake(2);
}
function headbutt(p) {
    const H = HEADBUTT;
    let t = null, bd = Infinity;
    monsterGrid.forEachTouching(p.pos, H.reach, m => {
        if (!m.isAlive || m.stealthed) return;
        const d = distanceSq(m.pos, p.pos);
        if (d <= (H.reach + m.radius) ** 2 && d < bd) { bd = d; t = m; }
    });
    if (!t) return;
    t.takeDamage(swordDamage() * H.mult);
    const near = [];
    monsterGrid.forEachTouching(t.pos, H.near, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, t.pos) <= (H.near + m.radius) ** 2) near.push(m); });
    near.sort((a, b) => distanceSq(a.pos, t.pos) - distanceSq(b.pos, t.pos));
    for (const m of near.slice(0, blessVal('headbutt'))) m.stun(H.stun);
    if (inView(t.pos)) gameState.visualEffects.push(new HeadbuttEffect(p, t.pos));
    addShake(2);
}
function shadowSwing(s, range) {
    const dmg = swordDamage() * SHADOW_BERSERKER.mult;
    monsterGrid.forEachTouching(s, range, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, s) <= (range + m.radius) ** 2) m.takeDamage(dmg); });
    if (inView(s)) gameState.visualEffects.push(new GreatswordSweepEffect({ pos: s }, s.a, Math.PI, range, true, Math.random() < 0.5));
}
function updateFuryExtras(dt, w, p) {
    const F = w.fury;
    if (F.ward > 0 && (F.wardT -= dt) <= 0) F.ward = 0;
    if (F.axes.length) updateAxes(dt, F, p);
    const rage = w.berserkT > 0 && p.isAlive;
    if (rage && bl('bullRush')) {
        const R = p.radius + BULL_RUSH.pad, dmg = swordDamage() * rushPer();
        monsterGrid.forEachTouching(p.pos, R, m => {
            if (!m.isAlive || m.stealthed || (m.rushAt || -9) > worldTime - BULL_RUSH.cd || distanceSq(m.pos, p.pos) > (R + m.radius) ** 2) return;
            m.rushAt = worldTime;
            m.takeDamage(dmg);
            if (m.isAlive) shove(m, m.pos.x - p.pos.x, m.pos.y - p.pos.y, BULL_RUSH.knock);
            if (inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new RushEffect(p, m.pos));
        });
    }
    // 怒影站在你身後偏一側，跟著你走
    if (rage && bl('shadowBerserker')) {
        const S = SHADOW_BERSERKER, tx = p.pos.x - w.fx * S.back - w.fy * S.side, ty = p.pos.y - w.fy * S.back + w.fx * S.side;
        if (!F.shadow) { F.shadow = { x: tx, y: ty, a: Math.atan2(w.fy, w.fx), t: 0 }; if (inView(p.pos)) spawnParticles(tx, ty, '#5E35B1', 14, 80, 0.5, 3); }
        const f = Math.min(1, S.follow * dt);
        F.shadow.x += (tx - F.shadow.x) * f; F.shadow.y += (ty - F.shadow.y) * f; F.shadow.a = Math.atan2(w.fy, w.fx); F.shadow.t += dt;
    } else F.shadow = null;
    if (rage && bl('swordStorm')) {
        const S = SWORD_STORM, dmg = swordDamage() * S.mult;
        F.stormA += S.spin * dt;
        for (let i = 0; i < S.count; i++) {
            const a = F.stormA + i * Math.PI * 2 / S.count, ux = Math.cos(a), uy = Math.sin(a), from = { x: p.pos.x + ux * (S.r - S.len / 2), y: p.pos.y + uy * (S.r - S.len / 2) }, seen = F.stormHit[i];
            monsterGrid.forEachTouching({ x: p.pos.x + ux * S.r, y: p.pos.y + uy * S.r }, S.len / 2 + S.width, m => {
                if (!m.isAlive || m.stealthed || (seen.get(m) || -9) > worldTime - S.every || !touchesBand(from, ux, uy, S.len, S.width, m)) return;
                seen.set(m, worldTime);
                m.takeDamage(dmg);
                if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, STEEL_LIGHT, 3, 80, 0.2, 2);
            });
        }
    }
}
// 怒甲：戰士身上罩一層金色的鱗甲殼（六角片拼成的半透明罩），還能擋幾下就在頭上亮幾片甲片；被擋下時一片碎掉
const wardPlate = spriteOnce(14 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(7, 8);
    g.fillStyle = '#FFE082'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; g.lineTo(Math.cos(a) * 6, Math.sin(a) * 7); } g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFF8E1'; g.beginPath(); g.moveTo(-3, -3); g.lineTo(0, -5); g.lineTo(1, -2); g.closePath(); g.fill();
    g.strokeStyle = '#F9A825'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, -5); g.lineTo(0, 5); g.stroke();
});
function drawRageWard(ctx, p, F) {
    const n = F.ward, R = p.imageHeight * 0.55, cy = p.pos.y - 4, pulse = 0.85 + 0.15 * Math.sin(worldTime * 10);
    ctx.save();
    ctx.globalAlpha = 0.28 * pulse; ctx.fillStyle = BERSERK_COLOR;
    ctx.beginPath(); ctx.ellipse(p.pos.x, cy, R * 0.8, R, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9; ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(p.pos.x, cy, R * 0.8, R, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    const img = wardPlate(), y = p.pos.y - p.imageHeight * 0.62 - 12;
    for (let i = 0; i < n; i++) ctx.drawImage(img, p.pos.x + (i - (n - 1) / 2) * 11 - 6, y, 12, 14);
    ctx.restore();
}
class WardBreakEffect extends TimedEffect {
    constructor(p) { super(p.pos, 0.35); this.p = p; this.bits = Array.from({ length: 5 }, (_, i) => i * Math.PI * 2 / 5 + Math.random() * 0.6); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, p = this.p, img = wardPlate();
        ctx.save();
        ctx.globalAlpha = 1 - k;
        for (const a of this.bits) ctx.drawImage(img, p.pos.x + Math.cos(a) * (14 + 30 * k) - 4, p.pos.y - 8 + Math.sin(a) * (14 + 30 * k) - 5, 8, 10);
        ctx.restore();
    }
}
// 飛斧：一把單刃手斧（木柄、鋼刃、刃口一道亮線），飛的時候轉圈，後面拖一圈白色旋痕
const axeSprite = spriteOnce(28 * 3, 28 * 3, g => {
    g.scale(3, 3); g.translate(14, 14);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 4; g.beginPath(); g.moveTo(-9, 9); g.lineTo(6, -6); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-9, 9); g.lineTo(6, -6); g.stroke();
    g.fillStyle = STEEL_MID; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(2, -8); g.quadraticCurveTo(8, -13, 12, -6); g.quadraticCurveTo(13, 0, 8, 3); g.lineTo(4, -2); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 1; g.beginPath(); g.moveTo(9, -11); g.quadraticCurveTo(13, -6, 9.5, 1); g.stroke();
    g.fillStyle = BRASS; g.beginPath(); g.arc(-9, 9, 1.8, 0, Math.PI * 2); g.fill(); g.stroke();
});
function drawAxes(ctx, F) {
    const base = ctx.getTransform(), img = axeSprite(), S = THROW_AXE.size;
    for (const a of F.axes) {
        if (a.t < 0 || !inView(a)) continue;
        const rot = a.t * THROW_AXE.spin;
        ctx.globalAlpha = 0.5; ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(a.x, a.y - 6, S * 0.45, rot + Math.PI * 0.3, rot + Math.PI * 1.2); ctx.stroke();
        ctx.globalAlpha = 1;
        drawImageAt(ctx, base, img, a.x, a.y - 6, rot, 1, -S / 2, -S / 2, S, S);
        ctx.setTransform(base);
    }
}
// 雷擊：一道從畫面上方劈下來的鋸齒閃電（外層淡黃、芯白），落點一圈電光和幾道小電弧
class ThunderEffect extends TimedEffect {
    constructor(at) {
        super(at, THUNDER_CHOP.time);
        const pts = [];
        let x = at.x;
        for (let y = at.y - 220; y < at.y; y += 22) { pts.push({ x, y }); x += randomInRange(-14, 14); }
        pts.push({ x: at.x, y: at.y });
        this.pts = pts;
        this.arcs = Array.from({ length: 4 }, () => randomInRange(0, Math.PI * 2));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = k < 0.15 ? 1 : 1 - (k - 0.15) / 0.85;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [c, lw, al] of [['#FFF59D', 9, 0.45], ['#FFF176', 4.5, 0.9], ['#FFFFFF', 2, 1]]) {
            ctx.globalAlpha = al * a; ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); this.pts.forEach((q, i) => ctx[i ? 'lineTo' : 'moveTo'](q.x, q.y)); ctx.stroke();
        }
        ctx.globalAlpha = a; ctx.strokeStyle = '#FFF176'; ctx.lineWidth = 2;
        const R = THUNDER_CHOP.r * (0.5 + 0.5 * k);
        ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y, R, R * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        for (const b of this.arcs) {
            ctx.beginPath(); ctx.moveTo(this.pos.x, this.pos.y);
            ctx.lineTo(this.pos.x + Math.cos(b) * R * 0.5 + 4, this.pos.y + Math.sin(b) * R * 0.25 - 4); ctx.lineTo(this.pos.x + Math.cos(b) * R, this.pos.y + Math.sin(b) * R * 0.45);
            ctx.stroke();
        }
        ctx.restore();
    }
}
// 衝撞：撞到的地方炸開兩道往外彎的金色牛角形衝擊弧，中間一團塵
class RushEffect extends TimedEffect {
    constructor(p, at) { super(at, BULL_RUSH.time); this.a = Math.atan2(at.y - p.pos.y, at.x - p.pos.x); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, r = 10 + 18 * k, x = this.pos.x, y = this.pos.y - 6, a = this.a;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 6], [BERSERK_COLOR, 3]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x - Math.cos(a) * 6, y - Math.sin(a) * 6, r, a + s * 0.35, a + s * 1.25); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 頭槌：戰士朝那隻怪點一下頭（身前一個鋼盔頭撞過去），撞到的地方一顆大金星、一圈震波
const helmSprite = spriteOnce(24 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(12, 12);
    g.fillStyle = STEEL_MID; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-9, 6); g.quadraticCurveTo(-10, -9, 0, -10); g.quadraticCurveTo(10, -9, 9, 6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = STEEL_DARK; g.fillRect(-8, 0, 16, 3);
    g.fillStyle = STEEL_LIGHT; g.beginPath(); g.ellipse(-4, -5, 2.5, 3.5, -0.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 7, -4); g.quadraticCurveTo(s * 13, -8, s * 12, -14); g.quadraticCurveTo(s * 10, -9, s * 6, -7); g.closePath(); g.fill(); g.stroke(); }
});
class HeadbuttEffect extends TimedEffect {
    constructor(p, at) { super(at, HEADBUTT.time); this.from = { x: p.pos.x, y: p.pos.y - p.imageHeight * 0.3 }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, go = k < 0.35 ? Math.sin(k / 0.35 * Math.PI / 2) : 1 - (k - 0.35) / 0.65;
        const x = this.from.x + (this.pos.x - this.from.x) * go * 0.85, y = this.from.y + (this.pos.y - 10 - this.from.y) * go * 0.85;
        ctx.save();
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.drawImage(helmSprite(), x - 12, y - 11, 24, 22);
        if (k > 0.3) {
            const kk = (k - 0.3) / 0.7, r = 10 + 16 * kk;
            ctx.globalAlpha = 1 - kk; ctx.fillStyle = '#FFF59D'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
            ctx.beginPath();
            for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(this.pos.x + Math.cos(a) * rr, this.pos.y - 14 + Math.sin(a) * rr); }
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y - 10, 14 + 22 * kk, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}
// 迸裂：砍死的地方往外噴出幾片灰白的碎片（不規則的小多邊形，轉著飛），各自飛到被濺到的怪身上
const shardSprite = spriteOnce(10 * 3, 10 * 3, g => {
    g.scale(3, 3); g.translate(5, 5);
    g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-3.5, -1); g.lineTo(-1, -4); g.lineTo(3.5, -2.5); g.lineTo(2.5, 3); g.lineTo(-2, 3.5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#B0BEC5'; g.beginPath(); g.moveTo(0.5, 0); g.lineTo(3.5, -2.5); g.lineTo(2.5, 3); g.closePath(); g.fill();
});
class ShardEffect extends TimedEffect {
    constructor(at, tos) { super({ x: at.x, y: at.y }, SHATTER.time); this.tos = tos; this.spin = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, base = ctx.getTransform(), img = shardSprite();
        ctx.save();
        for (const t of this.tos) {
            const x = this.pos.x + (t.x - this.pos.x) * k, y = this.pos.y - 6 + (t.y - this.pos.y) * k - Math.sin(k * Math.PI) * 10;
            drawImageAt(ctx, base, img, x, y, this.spin + k * 12, 1, -5, -5, 10, 10);
        }
        ctx.setTransform(base);
        if (k < 0.4) { ctx.globalAlpha = 1 - k / 0.4; ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y - 6, 6 + 20 * k, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
}
// 怒影：戰士的影子（深紫灰的剪影、外圍一圈金色怒氣、腳下一團煙），面向跟著戰士
const SHADOW_TINT = '#311B92';
function drawShadowBerserker(ctx, p, s) {
    if (!p.image || !inView(s)) return;
    const sc = p.drawScale || 1, w = p.imageWidth * sc, h = p.imageHeight * sc, flip = (p.facingDirection || 1) < 0, fade = Math.min(1, s.t / 0.3);
    ctx.save();
    ctx.globalAlpha = 0.55 * fade;
    const glow = getGlowSprite(BERSERK_COLOR);
    ctx.drawImage(glow, s.x - w * 0.8, s.y - h * 0.75, w * 1.6, h * 1.5);
    ctx.globalAlpha = 0.85 * fade;
    ctx.drawImage(getSprite(p.image, p.imageWidth, p.imageHeight, SHADOW_TINT, 0.85, flip), s.x - w / 2, s.y - h / 2, w, h);
    ctx.restore();
    if (Math.random() < 0.2) spawnParticles(s.x + randomInRange(-8, 8), s.y + h * 0.35, '#5E35B1', 1, 25, 0.6, 3);
}
// 劍陣：幾把大劍（鋼刃、金色護手、皮纏握柄）劍尖朝外繞著戰士轉，每把後面拖一道淡金的弧光
const stormSword = spriteOnce(48 * 3, 14 * 3, g => {
    g.scale(3, 3); g.translate(2, 7);
    g.lineJoin = 'round';
    g.fillStyle = WOOD_DARK; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.rect(0, -1.8, 9, 3.6); g.fill(); g.stroke();
    g.fillStyle = BRASS; g.beginPath(); g.arc(0, 0, 2.2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.rect(9, -5.5, 3, 11); g.fill(); g.stroke();
    g.fillStyle = STEEL_LIGHT;
    g.beginPath(); g.moveTo(12, -3.2); g.lineTo(40, -2.6); g.lineTo(45, 0); g.lineTo(40, 2.6); g.lineTo(12, 3.2); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = STEEL_MID; g.beginPath(); g.moveTo(12, 0); g.lineTo(42, 0); g.lineTo(40, 2.6); g.lineTo(12, 3.2); g.closePath(); g.fill();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(14, -1.6); g.lineTo(38, -1.3); g.stroke();
});
function drawSwordStorm(ctx, p, F) {
    const S = SWORD_STORM, base = ctx.getTransform(), img = stormSword(), L = S.size;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < S.count; i++) {
        const a = F.stormA + i * Math.PI * 2 / S.count;
        ctx.globalAlpha = 0.45; ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, S.r, a - 0.5, a); ctx.stroke();
        ctx.globalAlpha = 1;
        drawImageAt(ctx, base, img, p.pos.x + Math.cos(a) * (S.r - L / 2), p.pos.y + Math.sin(a) * (S.r - L / 2), a, 1, 0, -7, L, 14);
        ctx.setTransform(base);
    }
    ctx.restore();
}
function drawFuryExtras(ctx, w, p) {
    const F = w.fury;
    if (F.axes.length) drawAxes(ctx, F);
    if (!p) return;
    if (F.ward > 0) drawRageWard(ctx, p, F);
    if (F.shadow && w.berserkT > 0) drawShadowBerserker(ctx, p, F.shadow);
    if (w.berserkT > 0 && bl('swordStorm')) drawSwordStorm(ctx, p, F);
}

// ---------- 會貫穿的直線飛彈：反射的血彈、巨弩的巨箭、怒射 ----------
// 每格往前飛，掃過的這一段碰到的怪各挨一次（同一隻不會挨兩次）
function addShot(s) { warState().shots.push({ travel: 0, hit: new Set(), ...s }); }
function updateShots(dt) {
    const w = warState();
    for (const s of w.shots) {
        const step = s.speed * dt, x0 = s.x, y0 = s.y;
        s.x += s.dx * step; s.y += s.dy * step; s.travel += step;
        const mx = (x0 + s.x) / 2, my = (y0 + s.y) / 2;
        monsterGrid.forEachTouching({ x: mx, y: my }, step / 2 + s.width, m => {
            if (!m.isAlive || m.stealthed || s.hit.has(m)) return;
            // 怪到這一段線段的距離
            const px = m.pos.x - x0, py = m.pos.y - y0, t = Math.max(0, Math.min(step, px * s.dx + py * s.dy));
            const ex = px - s.dx * t, ey = py - s.dy * t, r = s.width + m.radius;
            if (ex * ex + ey * ey > r * r) return;
            s.hit.add(m);
            m.takeDamage(s.dmg);
            if (s.owner && s.owner.isAlive) s.owner.onHit(m);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, LEGION_GOLD, 4, 80, 0.3, 2.5);
        });
    }
    w.shots = w.shots.filter(s => s.travel < s.range);
}
function drawShots(ctx) {
    for (const s of warState().shots) {
        if (!inView(s)) continue;
        if (s.wave) drawSwordWave(ctx, s);
        else drawShaped(s.sprite, s.x, s.y, Math.atan2(s.dy, s.dx), 0);
    }
}

// ---------- 第七種卡的效果（規則在檔頭 SHIELD_SPIKE 那一段） ----------
function shieldSpike(s, src) {
    const S = SHIELD_SPIKE, n = spikeCount(), dmg = s.attack * S.mult, hit = [src];
    if (n > 1) {
        const near = [];
        monsterGrid.forEachInRadius(s.pos, S.reach, m => { if (m !== src && m.isAlive && !m.stealthed) near.push(m); });
        near.sort((a, b) => distanceSq(s.pos, a.pos) - distanceSq(s.pos, b.pos));
        hit.push(...near.slice(0, n - 1));
    }
    const see = inView(s.pos) && gameState.visualEffects.length < ambientEffectCap();
    for (const m of hit) {
        m.takeDamage(dmg);
        s.onHit(m);
        if (see) gameState.visualEffects.push(new ShieldSpikeEffect(s, m.pos));
    }
}
// 盾刺：盾面朝怪那一邊冒出三根鐵刺（鉚釘座、一半亮一半暗的錐形、深色描邊），一下扎出去再縮回
const SPIKE_FX = { out: 0.05, back: 0.13, from: 7, len: 17, base: 3.2, spread: 0.45, lift: 6, light: '#ECEFF1', dark: '#90A4AE', rivet: '#FFD54F' };
class ShieldSpikeEffect extends TimedEffect {
    constructor(s, to) { super(s.pos, SPIKE_FX.out + SPIKE_FX.back); this.a = Math.atan2(to.y - s.pos.y, to.x - s.pos.x); }
    draw(ctx) {
        const F = SPIKE_FX, age = this.duration - this.life, k = age < F.out ? age / F.out : 1 - (age - F.out) / F.back;
        if (k <= 0) return;
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y - F.lift);
        ctx.lineJoin = 'round';
        for (const d of [-1, 0, 1]) {
            ctx.save();
            ctx.rotate(this.a + d * F.spread);
            const x0 = F.from + Math.abs(d) * -2, L = F.len * k * (d ? 0.75 : 1), b = F.base;
            ctx.fillStyle = F.light; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
            ctx.beginPath(); ctx.moveTo(x0, -b); ctx.lineTo(x0 + L, 0); ctx.lineTo(x0, b); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = F.dark;
            ctx.beginPath(); ctx.moveTo(x0, b - 0.7); ctx.lineTo(x0 + L - 1.5, 0.3); ctx.lineTo(x0, 0.3); ctx.closePath(); ctx.fill();
            ctx.fillStyle = F.rivet; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(x0, 0, b * 0.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }
}
// 扇射：弩手面前一閃一片淡金色的扇形（弩弦一放，一扇箭散出去）
const FAN_FX = { time: 0.16, r: 34, color: 'rgba(255, 224, 130, 0.35)' };
class FanShotEffect extends TimedEffect {
    constructor(pos, a) { super({ x: pos.x, y: pos.y - 4 }, FAN_FX.time); this.a = a; }
    draw(ctx) {
        const k = this.life / this.duration, h = FAN_SHOT.fan / 2;
        ctx.save();
        ctx.globalAlpha = k;
        ctx.fillStyle = FAN_FX.color;
        ctx.beginPath(); ctx.moveTo(this.pos.x, this.pos.y); ctx.arc(this.pos.x, this.pos.y, FAN_FX.r * (1.4 - k * 0.4), this.a - h, this.a + h); ctx.closePath(); ctx.fill();
        ctx.restore();
    }
}
// 旋風斬：每圈砍一次整圈，圈與圈隔 spin 秒
function whirlwind(p, range) {
    const W = WHIRLWIND, n = whirlCount(), dmg = swordDamage() * W.share, a0 = Math.atan2(warState().fy, warState().fx);
    for (let i = 0; i < n; i++) afterDelay(i * W.spin, () => {
        if (!p.isAlive) return;
        monsterGrid.forEachTouching(p.pos, range, m => { if (m.isAlive && !m.stealthed && touchesSector(p.pos, 1, 0, Math.PI, range, m)) m.takeDamage(dmg); });
        if (inView(p.pos)) gameState.visualEffects.push(new WhirlwindEffect(p, a0, range));
    });
}
// 旋風斬的樣子：大劍繞著戰士轉一整圈，劍刃後面拖著一圈越來越淡的鋼白刀光，外緣幾道旋轉的風痕
const WHIRL_FX = { trail: 1.6, steps: 10, winds: 3, wind: 'rgba(236, 239, 241, 0.55)' };
class WhirlwindEffect extends TimedEffect {
    constructor(owner, a0, range) { super(owner.pos, WHIRLWIND.spin); this.owner = owner; this.a0 = a0; this.range = range; }
    draw(ctx) {
        const F = WHIRL_FX, k = 1 - this.life / this.duration, x = this.owner.pos.x, y = this.owner.pos.y, R = this.range, inner = R * 0.35;
        const cur = this.a0 + k * Math.PI * 2, trail = Math.min(F.trail, k * Math.PI * 2);
        ctx.save();
        for (let i = 0; i < F.steps; i++) {
            const t1 = cur - trail * i / F.steps, t0 = cur - trail * (i + 1) / F.steps;
            ctx.globalAlpha = (1 - i / F.steps) * 0.5;
            ctx.fillStyle = STEEL_LIGHT;
            ctx.beginPath(); ctx.arc(x, y, R, t0, t1); ctx.arc(x, y, inner, t1, t0, true); ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = 0.8; ctx.strokeStyle = F.wind; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (let i = 0; i < F.winds; i++) {
            const b = cur - 0.5 - i * Math.PI * 2 / F.winds;
            ctx.beginPath(); ctx.arc(x, y, R + 5, b - 0.6, b); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.translate(x, y); ctx.rotate(cur);
        drawGreatsword(ctx, inner * 0.4, R);
        ctx.restore();
    }
}

// ---------- 四派的第六種卡：盾震（盾牆）、捅飛（長槍方陣）、鐵蒺藜（弩陣）、劍氣（狂戰） ----------
// 盾震：半徑內的怪挨一下、往外震開（首領跳免疫）
function shieldQuake(s) {
    const Q = SHIELD_QUAKE, R = shieldQuakeRadius(), c = { x: s.pos.x, y: s.pos.y }, dmg = s.attack * Q.mult;
    monsterGrid.forEachTouching(c, R, m => {
        if (!m.isAlive || m.stealthed) return;
        m.takeDamage(dmg);
        s.onHit(m);
        if (m.isAlive) shove(m, m.pos.x - c.x, m.pos.y - c.y, Q.knock);
    });
    if (inView(c) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new ShieldQuakeEffect(c, R, s.facingDirection || 1));
    addShake(1.5);
}
// 盾猛地往前一頂（方盾放大），腳下一圈藍色震波往外擴、外緣金色，地上幾道塵土往外噴
const QUAKE_FX = { time: 0.38, dust: '#CFD8DC', streaks: 8 };
class ShieldQuakeEffect extends TimedEffect {
    constructor(pos, r, face) {
        super(pos, QUAKE_FX.time);
        this.r = r; this.face = face;
        this.rot = Math.random() * Math.PI;
        if (inView(pos)) spawnParticles(pos.x, pos.y + 4, QUAKE_FX.dust, 8, 120, 0.35, 2.5);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, rr = this.r * (0.3 + 0.7 * Math.min(1, k * 2.2));
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = 'rgba(30, 136, 229, 0.18)';
        ctx.beginPath(); ctx.ellipse(x, y + 4, rr, rr * 0.5, 0, 0, Math.PI * 2); ctx.fill();
        for (const [col, lw] of [[SHAPE_OUTLINE, 6 * (1 - k) + 2.5], [LEGION_BLUE, 4 * (1 - k) + 1.5], [LEGION_GOLD, 1.6]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.ellipse(x, y + 4, rr, rr * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
        }
        // 塵土往外噴的短線
        ctx.lineCap = 'round'; ctx.strokeStyle = QUAKE_FX.dust; ctx.lineWidth = 2;
        for (let i = 0; i < QUAKE_FX.streaks; i++) {
            const a = this.rot + i * Math.PI * 2 / QUAKE_FX.streaks, r0 = rr * 0.75, r1 = rr * 1.05;
            ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + 4 + Math.sin(a) * r0 * 0.5); ctx.lineTo(x + Math.cos(a) * r1, y + 4 + Math.sin(a) * r1 * 0.5); ctx.stroke();
        }
        // 盾往前一頂：先放大再收回
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        ctx.translate(x + this.face * 9, y - 5);
        drawScutum(ctx, 1 + 0.6 * Math.sin(Math.min(1, k * 2.5) * Math.PI));
        ctx.restore();
    }
}

// 捅飛：活著就往刺的方向捅出去，落下的地方撞一圈；首領捅不動，直接撞在牠身上
function spearRam(s, t) {
    const R = SPEAR_RAM, ux = t.pos.x - s.pos.x, uy = t.pos.y - s.pos.y;
    const fly = t.isAlive && !isBoss(t);
    if (t.isAlive) shove(t, ux, uy, R.knock);
    if (fly && inView(t.pos)) gameState.visualEffects.push(new RamStreakEffect(t, ux, uy));
    afterDelay(fly ? R.delay : 0, () => {
        const c = { x: t.pos.x, y: t.pos.y }, rad = spearRamRadius(), dmg = s.attack * R.mult;
        monsterGrid.forEachTouching(c, rad, m => { if (m.isAlive && !m.stealthed) m.takeDamage(dmg); });
        if (inView(c) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new RamCrashEffect(c, rad));
    });
}
// 被捅飛的那隻身後拖三道速度線，跟著牠飛
class RamStreakEffect extends TimedEffect {
    constructor(m, ux, uy) {
        super(m.pos, SPEAR_RAM.delay);
        this.m = m;
        const d = Math.hypot(ux, uy) || 1;
        this.ux = ux / d; this.uy = uy / d;
    }
    draw(ctx) {
        const m = this.m, k = 1 - this.life / this.duration;
        if (!m.isAlive) return;
        const px = -this.uy, py = this.ux, R = (m.radius || 10) + 4, L = 18 * (1 - k * 0.5);
        ctx.save();
        ctx.globalAlpha = 1 - k * 0.6; ctx.lineCap = 'round';
        for (const [col, lw] of [[SHAPE_OUTLINE, 4.5], [STEEL_LIGHT, 2.2]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            for (const o of [-0.6, 0, 0.6]) {
                const sx = m.pos.x - this.ux * R + px * o * R, sy = m.pos.y - 6 - this.uy * R + py * o * R;
                ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - this.ux * L, sy - this.uy * L); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 撞下去那一下：一圈塵土往外擴、幾道鋼色的撞擊線往外迸，中間一顆金色的撞擊星
const RAM_FX = { time: 0.4, dust: '#BCAAA4', lines: 7 };
class RamCrashEffect extends TimedEffect {
    constructor(pos, r) { super(pos, RAM_FX.time); this.r = r; this.rot = Math.random() * Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, rr = this.r * (0.35 + 0.65 * Math.min(1, k * 2));
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = 'rgba(188, 170, 164, 0.35)';
        ctx.beginPath(); ctx.ellipse(x, y + 3, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = RAM_FX.dust; ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(x, y + 3, rr, rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.lineCap = 'round';
        for (let i = 0; i < RAM_FX.lines; i++) {
            const a = this.rot + i * Math.PI * 2 / RAM_FX.lines, r0 = 6 + rr * 0.3 * k, r1 = r0 + 10 * (1 - k) + 4;
            for (const [col, lw] of [[SHAPE_OUTLINE, 4], [STEEL_LIGHT, 2]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y - 6 + Math.sin(a) * r0 * 0.7); ctx.lineTo(x + Math.cos(a) * r1, y - 6 + Math.sin(a) * r1 * 0.7); ctx.stroke();
            }
        }
        if (k < 0.5) {
            const s = 7 * (1 - k * 1.6) + 3, pts = 8;
            ctx.fillStyle = LEGION_GOLD; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let i = 0; i < pts * 2; i++) { const rr2 = i % 2 ? s * 0.45 : s, a = i * Math.PI / pts; ctx.lineTo(x + Math.cos(a) * rr2, y - 6 + Math.sin(a) * rr2); }
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// 鐵蒺藜：走動時每 every 秒在腳下撒一片（要有弩手活著，用那名弩手的攻擊算），踩在上面的怪每 tick 秒被扎一下
function updateCaltrops(dt, w, p) {
    if (bl('caltrops') && !w.still && (w.caltropT -= dt) <= 0) {
        const xb = gameState.summons.find(s => s.isAlive && s instanceof Crossbowman);
        if (xb) { w.caltropT = CALTROPS.every; dropCaltrops(p.pos, xb.attack * CALTROPS.share); }
    }
    for (let i = w.caltrops.length - 1; i >= 0; i--) {
        const c = w.caltrops[i];
        c.life -= dt;
        if (c.life <= 0) { w.caltrops.splice(i, 1); continue; }
        if ((c.tickT -= dt) > 0) continue;
        c.tickT = CALTROPS.tick;
        monsterGrid.forEachTouching(c, c.r, m => {
            if (!m.isAlive || m.stealthed || m.flying || m.config?.flying) return;
            m.takeDamage(c.dmg);
            if (inView(m.pos) && Math.random() < 0.35) spawnParticles(m.pos.x, m.pos.y + m.radius * 0.6, STEEL_LIGHT, 2, 50, 0.25, 1.8);
        });
    }
}
function dropCaltrops(pos, dmg) {
    const r = caltropRadius();
    const pieces = Array.from({ length: CALTROPS.pieces }, () => { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.85; return { dx: Math.cos(a) * d, dy: Math.sin(a) * d * 0.55, rot: Math.random() * Math.PI }; });
    warState().caltrops.push({ x: pos.x, y: pos.y + 6, r, dmg, life: CALTROPS.life, tickT: 0, pieces });
    introduceOnce('caltrops', '鐵蒺藜', '邊走邊撒鐵蒺藜：追在後面的怪踩上去就被扎', STEEL_LIGHT, 'caltrops');
}
// 一顆一顆的鐵蒺藜跟精靈捕獸夾撒出來的是同一種東西，貼同一張圖（elf.js 的 drawCaltropAt）
function drawCaltrops(ctx) {
    const w = warState();
    if (!w.caltrops.length) return;
    const base = ctx.getTransform();
    for (const c of w.caltrops) {
        if (!inView(c)) continue;
        ctx.globalAlpha = Math.min(1, c.life / CALTROPS.fade);
        for (const pc of c.pieces) drawCaltropAt(ctx, base, c.x + pc.dx, c.y + pc.dy, pc.rot);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(base);
}

// 劍氣：從戰士身上往面向斬出去的一道金色月牙，貫穿一路（打中的處理同其他貫穿的飛行物，見 updateShots）
function swordWave(p, w) {
    const S = SWORD_WAVE;
    addShot({ x: p.pos.x, y: p.pos.y - 6, dx: w.fx, dy: w.fy, speed: S.speed, range: swordWaveRange(), width: S.width, dmg: swordDamage() * S.share, wave: true });
}
// 月牙：外弧是半徑 arcR 的圓、內弧往後縮 thick，中間最厚、兩端尖；金黃底、深色描邊、外緣一道亮白；飛越遠越淡
function drawSwordWave(ctx, s) {
    const S = SWORD_WAVE, k = s.travel / s.range, R = S.arcR, h = S.arcHalf;
    ctx.save();
    ctx.globalAlpha = 1 - k * 0.6;
    ctx.translate(s.x, s.y); ctx.rotate(Math.atan2(s.dy, s.dx));
    ctx.beginPath();
    ctx.arc(-R, 0, R, -h, h);
    ctx.arc(-R - S.thick, 0, R + S.thick * 0.35, h * 0.92, -h * 0.92, true);
    ctx.closePath();
    ctx.fillStyle = BERSERK_COLOR; ctx.fill();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = S.core; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-R, 0, R - 2.5, -h * 0.75, h * 0.75); ctx.stroke();
    ctx.restore();
}
// 擲出去的盾：飛到擲的那一點掉頭飛回盾兵（盾兵倒了就飛回擲出的地方消失），這一格飛過的那一段碰到身體的怪挨一次；
// 去程、回程各記一份打過的（同一程同一隻只挨一次）
function updateFlyShields(dt) {
    const w = warState(), S = SHIELD_THROW;
    for (const f of w.flyShields) {
        const o = f.owner, gx = f.back ? (o.isAlive ? o.pos.x : f.tx) : f.tx, gy = f.back ? (o.isAlive ? o.pos.y - SHIELD_HAND_LIFT : f.ty) : f.ty;
        const dx = gx - f.x, dy = gy - f.y, d = Math.hypot(dx, dy) || 1, step = Math.min(d, S.speed * dt), ux = dx / d, uy = dy / d, x0 = f.x, y0 = f.y;
        f.x += ux * step; f.y += uy * step; f.spin += S.spin * dt;
        f.trail.push({ x: f.x, y: f.y }); if (f.trail.length > S.trail) f.trail.shift();
        monsterGrid.forEachTouching({ x: (x0 + f.x) / 2, y: (y0 + f.y) / 2 }, step / 2 + S.hit, m => {
            if (!m.isAlive || m.stealthed || f.hit.has(m)) return;
            const px = m.pos.x - x0, py = m.pos.y - y0, k = Math.max(0, Math.min(step, px * ux + py * uy));
            const ex = px - ux * k, ey = py - uy * k, r = S.hit + m.radius;
            if (ex * ex + ey * ey > r * r) return;
            f.hit.add(m);
            m.takeDamage(f.dmg);
            if (o.isAlive) o.onHit(m);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, STEEL_LIGHT, 5, 90, 0.25, 2);
        });
        if (step >= d - 0.01) {
            if (!f.back) { f.back = true; f.hit = new Set(); }
            else f.done = true;
        }
    }
    for (const f of w.flyShields) if (f.done) f.owner.shieldOut = false;
    w.flyShields = w.flyShields.filter(f => !f.done);
}
// 轉著飛的小圓盾（drawBuckler），身後拖一道淡淡的鋼色風痕（寬度就是掃得到的寬度 hit × 2，留最近 trail 格）
function drawFlyShields(ctx) {
    const S = SHIELD_THROW;
    for (const f of warState().flyShields) {
        if (!inView(f)) continue;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (f.trail.length > 1) {
            ctx.globalAlpha = S.trailAlpha;
            ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = S.hit * 2;
            ctx.beginPath(); ctx.moveTo(f.trail[0].x, f.trail[0].y);
            for (const q of f.trail) ctx.lineTo(q.x, q.y);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
        ctx.translate(f.x, f.y); ctx.rotate(f.spin);
        drawBuckler(ctx, S.hit);
        ctx.restore();
    }
}
// 反射盾：被擋下的血彈掉頭，從盾面原路飛回去
function reflectBolt(b, blocker) {
    addShot({ x: b.pos.x, y: b.pos.y, dx: -b.dir.x, dy: -b.dir.y, speed: REFLECT.speed, range: REFLECT.range, width: REFLECT.width, dmg: blocker.attack * REFLECT.mult, sprite: 'reflectBolt', owner: blocker });
    if (inView(blocker.pos)) gameState.visualEffects.push(new BlockFlashEffect(blocker));
}

// ---------- 稀有「槍林」：陣型前方一整排長槍一起刺出 ----------
function spearWall(p, w) {
    const spears = gameState.summons.filter(s => s.isAlive && s instanceof Spearman && !s.dash);
    if (!spears.length) return;
    const dmg = spears.reduce((a, s) => a + s.attack, 0) / spears.length * SPEAR_WALL.mult;
    const halfW = WARRIOR.rowSize * WARRIOR.colGap / 2, from = WARRIOR.frontDist - WARRIOR.rowGap, to = WARRIOR.frontDist + SPEAR_WALL.length;
    let any = false;
    for (const m of gameState.monsters) {
        if (!m.isAlive || m.stealthed) continue;
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y;
        const along = dx * w.fx + dy * w.fy, side = Math.abs(dx * -w.fy + dy * w.fx);
        if (along < from - m.radius || along > to + m.radius || side > halfW + m.radius) continue;
        // 槍尖刺到牠那裡才扣血
        afterDelay(SPEAR_WALL.flight * Math.max(0, along - from) / (to - from), () => { if (m.isAlive) m.takeDamage(dmg); });
        any = true;
    }
    if (!any) return;
    gameState.visualEffects.push(new SpearWallEffect(p.pos, w.fx, w.fy, Math.min(WARRIOR.rowSize, Math.max(3, spears.length)), halfW, from, to));
}
// ---------- 傳說「方陣突擊」：走動中，前方有怪就讓長槍兵整排衝出去 ----------
function phalanxAssault(w) {
    const p = gameState.player;
    const spears = gameState.summons.filter(s => s.isAlive && s instanceof Spearman && !s.dash);
    if (!spears.length) return false;
    let ahead = false;
    monsterGrid.forEachInRadius(p.pos, ASSAULT.reach, m => {
        if (!ahead && m.isAlive && (m.pos.x - p.pos.x) * w.fx + (m.pos.y - p.pos.y) * w.fy > 0) ahead = true;
    });
    if (!ahead) return false;
    for (const s of spears) s.startDash(w.fx, w.fy);
    addShake(3);
    return true;
}
// ---------- 稀有「箭雨」：射程內最密的一群怪被所有弩手齊射一輪 ----------
function arrowRain(p) {
    const bows = gameState.summons.filter(s => s.isAlive && s instanceof Crossbowman);
    if (!bows.length) return;
    const near = gameState.monsters.filter(m => m.isAlive && !m.stealthed && distanceSq(m.pos, p.pos) <= ARROW_RAIN.range * ARROW_RAIN.range);
    if (!near.length) return;
    const rSq = ARROW_RAIN.radius * ARROW_RAIN.radius;
    let best = near[0], bestN = 0;
    for (const m of near) {
        let n = 0;
        for (const o of near) if (distanceSq(m.pos, o.pos) <= rSq) n++;
        if (n > bestN) { bestN = n; best = m; }
    }
    const dmg = bows.reduce((a, s) => a + s.attack, 0) * ARROW_RAIN.share;
    const c = { x: best.pos.x, y: best.pos.y };
    // 一陣弩箭先後從天上插進那一圈：圈裡的怪各分到一支（箭跟著牠落、落地才扣血），多的箭落在圈裡的空地上
    const inside = near.filter(m => distanceSq(m.pos, c) <= (ARROW_RAIN.radius + m.radius) ** 2);
    const drops = Math.max(ARROW_RAIN.drops, inside.length);
    for (let i = 0; i < drops; i++) {
        const m = inside[i] || null, delay = Math.random() * ARROW_RAIN.stagger;
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * ARROW_RAIN.radius;
        const pos = m ? m.pos : { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
        afterDelay(delay, () => {
            if (m && !m.isAlive) return;
            gameState.visualEffects.push(new FallingShotEffect(pos, 'rainBolt', LEGION_GOLD, m));
            if (m) afterDelay(FALL_SHOT.fall, () => {
                if (!m.isAlive) return;
                m.takeDamage(dmg);
                if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, LEGION_GOLD, 4, 70, 0.3, 2.5);
            });
        });
    }
}
// 齊射的弩箭：弩手平射那支放大，從天上插下來時拖金色殘影（軍團藍金）
const RAIN_BOLT_SCALE = 1.5;
SHAPE_SPRITES.rainBolt = { len: 20 * RAIN_BOLT_SCALE, wid: 7 * RAIN_BOLT_SCALE, spin: 0, draw: g => { g.scale(RAIN_BOLT_SCALE, RAIN_BOLT_SCALE); SHAPE_SPRITES.crossbowBolt.draw(g); } };

// ---------- 傳說「巨弩」：陣型後方一台攻城弩，朝怪排得最長的那一條線射 ----------
function ballistaPos(p, w) { return { x: p.pos.x - w.fx * BALLISTA.back, y: p.pos.y - w.fy * BALLISTA.back }; }
function fireBallista(p, w) {
    const at = ballistaPos(p, w);
    const near = [];
    monsterGrid.forEachInRadius(at, BALLISTA.length, m => { if (m.isAlive && !m.stealthed) near.push(m); });
    if (!near.length) return false;
    near.sort((a, b) => distanceSq(a.pos, at) - distanceSq(b.pos, at));
    // 候選方向：最近幾隻怪的方向，挑那條線上最多怪的
    let bestA = 0, bestN = -1;
    for (const c of near.slice(0, BALLISTA.aimCandidates)) {
        const a = Math.atan2(c.pos.y - at.y, c.pos.x - at.x), ux = Math.cos(a), uy = Math.sin(a);
        let n = 0;
        for (const m of near) {
            const dx = m.pos.x - at.x, dy = m.pos.y - at.y, along = dx * ux + dy * uy;
            if (along > 0 && Math.abs(dx * -uy + dy * ux) <= BALLISTA.width + m.radius) n++;
        }
        if (n > bestN) { bestN = n; bestA = a; }
    }
    w.ballistaAim = bestA;
    w.ballistaFiredAt = worldTime;
    const dmg = CONFIG.crossbowman.baseAttack * BALLISTA.mult;
    addShot({ x: at.x + Math.cos(bestA) * 16, y: at.y + Math.sin(bestA) * 16, dx: Math.cos(bestA), dy: Math.sin(bestA), speed: BALLISTA.speed, range: BALLISTA.length, width: BALLISTA.width, dmg, sprite: 'ballistaBolt', owner: null });
    if (inView(at)) spawnParticles(at.x, at.y, '#D7CCC8', 8, 70, 0.4, 3);
    addShake(2);
    Sfx.play('hit');
    return true;
}
// 巨弩本體：兩個輪子上一座木架、一張鋼弓臂、絞盤；裝填時弦往後拉、一支巨箭架在溝槽上，射出去時弦往前彈
function drawBallista(ctx, p, w) {
    const at = ballistaPos(p, w);
    if (!inView(at)) return;
    const since = worldTime - w.ballistaFiredAt, ready = Math.min(1, since / BALLISTA.every);
    const kick = since < BALLISTA.recoil ? Math.sin(since / BALLISTA.recoil * Math.PI) * 4 : 0;
    ctx.save();
    ctx.translate(at.x, at.y);
    // 輪子在地上（不跟著瞄準轉）
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    for (const sx of [-11, 11]) {
        ctx.fillStyle = WOOD_DARK;
        ctx.beginPath(); ctx.ellipse(sx, 9, 5, 6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = WOOD; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(sx, 4); ctx.lineTo(sx, 14); ctx.moveTo(sx - 4, 9); ctx.lineTo(sx + 4, 9); ctx.stroke();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    }
    ctx.rotate(w.ballistaAim);
    ctx.translate(-kick, 0);
    // 木架（溝槽）
    ctx.fillStyle = WOOD;
    ctx.beginPath(); ctx.rect(-16, -3.5, 30, 7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-14, -1.8); ctx.lineTo(12, -1.8); ctx.stroke();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    // 絞盤
    ctx.fillStyle = BRASS;
    ctx.beginPath(); ctx.arc(-15, 0, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-15, -7); ctx.lineTo(-15, 7); ctx.stroke();
    // 弓臂：兩邊往後彎的鋼臂，弦拉到絞盤那邊（射出瞬間彈到前面）
    const pull = since < BALLISTA.recoil ? 2 : -10 * ready;
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(4, -20); ctx.quadraticCurveTo(12, -8, 9, 0); ctx.quadraticCurveTo(12, 8, 4, 20); ctx.stroke();
    ctx.strokeStyle = STEEL_DARK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(4, -20); ctx.quadraticCurveTo(12, -8, 9, 0); ctx.quadraticCurveTo(12, 8, 4, 20); ctx.stroke();
    ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(4, -20); ctx.lineTo(pull, 0); ctx.lineTo(4, 20); ctx.stroke();
    ctx.fillStyle = BRASS; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.rect(6, -4, 5, 8); ctx.fill(); ctx.stroke();
    ctx.restore();
    // 裝填好一半以上：一支巨箭架在溝槽上
    if (ready > 0.5) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (ready - 0.5) * 4);
        drawShaped('ballistaBolt', at.x + Math.cos(w.ballistaAim) * (pull + 22) - Math.cos(w.ballistaAim) * kick, at.y + Math.sin(w.ballistaAim) * (pull + 22) - Math.sin(w.ballistaAim) * kick, w.ballistaAim, 0);
        ctx.restore();
    }
}

// ---------- 雙流派「槍弩陣」：長槍兵刺倒一隻怪，每名弩手立刻朝射程內最近的怪多射一支（不佔裝填），手上閃一下金光 ----------
function pikeVolley() {
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Crossbowman)) continue;
        const t = monsterGrid.nearestShared(s.pos, s.attackRange);
        if (!t) continue;
        const pr = getProjectileFromPool();
        pr.init(s.pos.x, s.pos.y, t, s.config, s.attack, s, 0, false);
        if (bl('fireArrow')) pr.style = 'fireBolt';
        gameState.projectiles.push(pr);
        if (inView(s.pos)) spawnParticles(s.pos.x, s.pos.y - 6, LEGION_GOLD, 3, 50, 0.25, 2);
    }
}

// ---------- 傳說「刀槍不入」：狂怒中倒不下 ----------
function unbreakableSave() {
    const w = warState(), p = gameState.player;
    // 狂怒要在這一下之前就開始：主角扣血時 onHeroHurt 會先加怒氣，致命的那一下本身就可能把怒氣灌滿、當場進入狂怒，
    // 不排除的話「打死你的那一下」反而觸發狂怒救命，剩 1 血、下一下又一樣，整局死不了
    if (!bl('unbreakable') || w.berserkT <= 0 || w.berserkAt === worldTime) return false;
    p.currentHealth = 1;
    if (!(w.unbreakableTextAt > worldTime)) {
        w.unbreakableTextAt = worldTime + UNBREAKABLE_TEXT_EVERY;
        spawnFloatText(p.pos.x, p.pos.y - 40, '刀槍不入', BERSERK_COLOR, 15, 0.9, 'unbreakable');
        spawnParticles(p.pos.x, p.pos.y, '#ECEFF1', 10, 110, 0.35, 2);
    }
    return true;
}
// 腳下一圈轉動的金色符文環（狂怒中、有這張傳說時）：一眼看得出「現在打不死」
const RUNE_RING_R = 30, RUNE_RING_FLAT = 0.42, RUNE_SPIN = 1.6, RUNE_COUNT = 8;
// 幾個盧恩字母的筆畫（單位座標，高 1）
const RUNE_GLYPHS = [
    [[0, -0.5, 0, 0.5], [0, -0.3, 0.3, -0.05], [0.3, -0.05, 0, 0.15]],
    [[0, -0.5, 0, 0.5], [0, -0.1, -0.3, -0.45], [0, -0.1, 0.3, -0.45]],
    [[0, -0.5, 0, 0.5], [0, -0.5, -0.3, -0.2], [0, -0.5, 0.3, -0.2]],
    [[-0.2, -0.5, -0.2, 0.5], [0.2, -0.5, 0.2, 0.5], [-0.2, -0.2, 0.2, 0.2]],
];
function drawUnbreakableRunes(ctx, p) {
    if (!bl('unbreakable') || warState().berserkT <= 0) return;
    const cx = p.pos.x, cy = p.pos.y + p.imageHeight * 0.38, spin = worldTime * RUNE_SPIN;
    ctx.save();
    ctx.globalAlpha = 0.75 + 0.25 * Math.sin(worldTime * 8);
    ctx.lineCap = 'round';
    for (const [col, lw] of [[SHAPE_OUTLINE, 5], [BERSERK_COLOR, 2.2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.ellipse(cx, cy, RUNE_RING_R, RUNE_RING_R * RUNE_RING_FLAT, 0, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < RUNE_COUNT; i++) {
            const a = spin + i * Math.PI * 2 / RUNE_COUNT;
            const rx = cx + Math.cos(a) * RUNE_RING_R, ry = cy + Math.sin(a) * RUNE_RING_R * RUNE_RING_FLAT;
            const sz = 9 * (0.75 + 0.25 * Math.sin(a));
            ctx.beginPath();
            for (const [x1, y1, x2, y2] of RUNE_GLYPHS[i % RUNE_GLYPHS.length]) { ctx.moveTo(rx + x1 * sz, ry - 6 + y1 * sz); ctx.lineTo(rx + x2 * sz, ry - 6 + y2 * sz); }
            ctx.stroke();
        }
    }
    ctx.restore();
}

// ---------- 傳說「盾潮」：主角一走動，存了力道的盾兵各朝自己那一側轟出去 ----------
function releaseSurge(p) {
    let any = false;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Shieldman) || !(s.surge > 0)) continue;
        const S = SHIELD_SURGE, dmg = s.surge * S.mult;
        s.surge = 0;
        let dx = s.pos.x - p.pos.x, dy = s.pos.y - p.pos.y;
        const d = Math.hypot(dx, dy);
        if (d < 4) { dx = warState().fx; dy = warState().fy; } else { dx /= d; dy /= d; }
        monsterGrid.forEachTouching(s.pos, S.reach, m => {
            if (!m.isAlive || m.stealthed || !touchesSector(s.pos, dx, dy, S.half, S.reach, m)) return;
            m.takeDamage(dmg);
            s.onHit(m);
            shove(m, m.pos.x - s.pos.x, m.pos.y - s.pos.y, S.knock);
        });
        if (inView(s.pos)) gameState.visualEffects.push(new SurgeWaveEffect(s.pos, Math.atan2(dy, dx)));
        any = true;
    }
    if (!any) return;
    addShake(4);
    Sfx.play('slam');
    introduceOnce('shieldSurge', '盾潮', '站定時盾兵挨的打存進盾裡，你一走動就轟出去', LEGION_GOLD, 'shieldSurge');
}
// 存了力道的盾兵：盾上一團金光，存得越多越亮（同時最多十來個盾兵，直接貼光暈圖）
function drawSurgeGlow(ctx) {
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s.surge > 0) || !inView(s.pos)) continue;
        const k = Math.min(1, s.surge / (s.maxHealth * SHIELD_SURGE.glowAt)), g = 18 + 22 * k;
        ctx.globalAlpha = 0.35 + 0.55 * k * (0.85 + 0.15 * Math.sin(worldTime * 9 + s.uid));
        ctx.drawImage(getGlowSprite(LEGION_GOLD), s.pos.x + s.facingDirection * 7 - g / 2, s.pos.y - 4 - g / 2, g, g);
    }
    ctx.globalAlpha = 1;
}
// 盾潮的衝擊：盾牌往前一頂（金邊方盾放大），一道金色的弧形氣浪往外推，弧後拖塵土
class SurgeWaveEffect extends TimedEffect {
    constructor(pos, a) {
        super({ x: pos.x, y: pos.y }, SHIELD_SURGE.time);
        this.a = a;
        const S = SHIELD_SURGE;
        for (let i = 0; i < 6; i++) {
            const t = a + (i / 5 - 0.5) * S.half * 1.6;
            spawnParticles(pos.x + Math.cos(t) * S.reach * 0.6, pos.y + Math.sin(t) * S.reach * 0.6, CHARGE_DUST, 2, 60, 0.45, 3.5);
        }
    }
    draw(ctx) {
        const S = SHIELD_SURGE, k = 1 - this.life / this.duration, e = 1 - (1 - k) ** 2, r = 14 + (S.reach - 14) * e;
        const { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        for (const [col, lw] of [[SHAPE_OUTLINE, 11 * (1 - k) + 4], [LEGION_GOLD, 8 * (1 - k) + 2], ['#FFFDE7', 3 * (1 - k) + 1]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(x, y - 4, r, this.a - S.half, this.a + S.half); ctx.stroke();
        }
        // 弧後面幾道往外的氣流線
        ctx.strokeStyle = 'rgba(255, 236, 179, 0.7)'; ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
            const t = this.a + (i / 4 - 0.5) * S.half * 1.5;
            ctx.beginPath(); ctx.moveTo(x + Math.cos(t) * r * 0.55, y - 4 + Math.sin(t) * r * 0.55); ctx.lineTo(x + Math.cos(t) * r * 0.9, y - 4 + Math.sin(t) * r * 0.9); ctx.stroke();
        }
        ctx.globalAlpha = k < 0.5 ? 1 : 1 - (k - 0.5) * 2;
        ctx.translate(x + Math.cos(this.a) * (8 + 10 * e), y - 4 + Math.sin(this.a) * (8 + 10 * e));
        drawScutum(ctx, 1 + 0.5 * Math.sin(Math.min(1, k * 3) * Math.PI));
        ctx.restore();
    }
}
// ---------- 傳說「援軍」：一名盾兵從主角背後的畫面外衝進陣裡，撐一陣子退場 ----------
function callReinforcement(p, w) {
    const U = gameState.units.Shieldman, R = REINFORCE;
    const s = new Shieldman(p.pos.x - w.fx * R.from, p.pos.y - w.fy * R.from, U.level, p);
    s.temp = worldTime + R.life;
    s.charge = { hit: new Set() };
    gameState.summons.push(s);
    Sfx.play('dash');
    introduceOnce('reinforce', '援軍', '站著不動時，援軍盾兵從畫面外衝進陣裡', LEGION_GOLD, 'reinforce');
}
// 地上的圈：援軍腳下一圈金環（快退場時閃），燎原中的士兵腳下一團金色怒焰
function drawSoldierRings(ctx) {
    const rage = bl('rageSpread') && warState().berserkT > 0;
    if (!rage && !bl('reinforce')) return;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Soldier) || !inView(s.pos)) continue;
        const fy = s.pos.y + s.imageHeight * 0.3 * (s.drawScale || 1);
        if (rage && raging(s)) {
            const g = RAGE_SPREAD.glow * (0.9 + 0.1 * Math.sin(worldTime * 14 + s.uid));
            ctx.globalAlpha = 0.75;
            ctx.drawImage(getGlowSprite(BERSERK_COLOR), s.pos.x - g / 2, fy - g * 0.35, g, g * 0.7);
            if (Math.random() < 0.08 && gameState.particles.length < particleCap()) spawnParticles(s.pos.x + randomInRange(-6, 6), fy, CHARGE_ORANGE, 1, 40, 0.4, 2.5);
        }
        if (s.temp) {
            const left = s.temp - worldTime;
            ctx.globalAlpha = left < REINFORCE.blink && Math.floor(left * 6) % 2 ? 0.25 : 0.9;
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.ellipse(s.pos.x, fy, REINFORCE.ringR, REINFORCE.ringR * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 2;
            ctx.stroke();
        }
    }
    ctx.globalAlpha = 1;
}
// ---------- 傳說「燎原」：主角狂怒時，身邊的士兵出手快 ----------
function raging(s) {
    const p = gameState.player;
    return bl('rageSpread') && warState().berserkT > 0 && !!p && distanceSq(s.pos, p.pos) <= RAGE_SPREAD.radius * RAGE_SPREAD.radius;
}
// ---------- 傳說「橫掃千軍」：走動中轉向超過門檻，長槍兵整排朝新方向掃半圈 ----------
function checkPikeSwing(w, a, dt) {
    w.pikeT = Math.max(0, w.pikeT - dt);
    if (w.swingRefA === null) { w.swingRefA = a; return; }
    let d = a - w.swingRefA;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < PIKE_SWING.turn) return;
    w.swingRefA = a;
    if (w.pikeT > 0) return;
    let any = false;
    const ux = Math.cos(a), uy = Math.sin(a), half = Math.PI / 2;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Spearman) || s.dash) continue;
        const R = s.attackRange * PIKE_SWING.reach, dmg = s.attack * PIKE_SWING.mult;
        monsterGrid.forEachTouching(s.pos, R, m => {
            if (!m.isAlive || m.stealthed || !touchesSector(s.pos, ux, uy, half, R, m)) return;
            m.takeDamage(dmg);
            s.onHit(m);
        });
        if (inView(s.pos)) gameState.visualEffects.push(new PikeSwingEffect(s, a, d > 0 ? 1 : -1, R));
        any = true;
    }
    if (!any) return;
    w.pikeT = PIKE_SWING.cd;
    Sfx.play('hit');
}
// 橫掃：長槍從新方向的一邊掃到另一邊（順著轉的方向），掃過的地方留一片淡金色扇面
class PikeSwingEffect extends TimedEffect {
    constructor(s, a, dir, R) {
        super(s.pos, PIKE_SWING.time);
        this.s = s; this.a = a; this.dir = dir; this.R = R;
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, e = Math.sin(Math.min(1, k * 1.3) * Math.PI / 2);
        const half = Math.PI / 2, a0 = this.a - this.dir * half, cur = a0 + this.dir * 2 * half * e;
        const x = this.s.pos.x, y = this.s.pos.y - 4, R = this.R;
        const lo = Math.min(a0, cur), hi = Math.max(a0, cur);
        ctx.save();
        ctx.globalAlpha = 0.5 * (1 - k * 0.7);
        ctx.fillStyle = 'rgba(255, 236, 179, 0.55)';
        ctx.beginPath(); ctx.arc(x, y, R, lo, hi); ctx.arc(x, y, R * 0.45, hi, lo, true); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1 - k * 0.8;
        ctx.strokeStyle = '#FFFDE7'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(x, y, R * 0.95, lo, hi); ctx.stroke();
        ctx.restore();
        const halfLen = SHAPE_SPRITES.longSpear.len / 2;
        drawShaped('longSpear', x + Math.cos(cur) * (R - halfLen + 4), y + Math.sin(cur) * (R - halfLen + 4), cur, 0);
    }
}
// ---------- 傳說「槍芒」：主角走動時，每個長槍兵槍尖一路扎 ----------
// 槍尖朝陣型面向（不跟著各自的目標轉）：整排槍芒平行地往前拖，看得出是一個方陣在推進
function spearTip(s, w) { return { x: s.pos.x + w.fx * LANCE_GLEAM.tip, y: s.pos.y - 4 + w.fy * LANCE_GLEAM.tip }; }
function updateLanceGleam(w) {
    const L = LANCE_GLEAM;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Spearman)) continue;
        const tr = s.gleam || (s.gleam = []);
        while (tr.length && worldTime - tr[0].t > L.trail) tr.shift();
        if (w.still) continue;
        const tip = spearTip(s, w);
        tr.push({ x: tip.x, y: tip.y, t: worldTime });
        monsterGrid.forEachTouching(tip, L.radius, m => {
            if (!m.isAlive || m.stealthed || (w.gleamHit.get(m) || 0) > worldTime) return;
            if (distanceSq(tip, m.pos) > (L.radius + m.radius) ** 2) return;
            w.gleamHit.set(m, worldTime + L.every);
            m.takeDamage(s.attack * L.mult);
            s.onHit(m);
            if (inView(m.pos) && gameState.particles.length < particleCap()) spawnParticles(tip.x, tip.y, '#FFFDE7', 2, 60, 0.2, 2);
        });
    }
}
// 槍芒：槍尖走過的路拖一道金色的光、中間一線白芯，越舊越細越淡；槍尖本身一顆小亮點（同時最多十來個長槍兵，每個一條折線）
function drawLanceGleam(ctx) {
    const L = LANCE_GLEAM;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of gameState.summons) {
        const tr = s.gleam;
        if (!s.isAlive || !tr || tr.length < 2 || !inView(s.pos)) continue;
        for (let i = 1; i < tr.length; i++) {
            const k = 1 - (worldTime - tr[i].t) / L.trail;
            if (k <= 0) continue;
            ctx.globalAlpha = 0.55 * k;
            ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 4.5 * k + 1;
            ctx.beginPath(); ctx.moveTo(tr[i - 1].x, tr[i - 1].y); ctx.lineTo(tr[i].x, tr[i].y); ctx.stroke();
            ctx.globalAlpha = 0.9 * k;
            ctx.strokeStyle = '#FFFDE7'; ctx.lineWidth = 1.4 * k + 0.4;
            ctx.stroke();
        }
        const tip = tr[tr.length - 1];
        if (worldTime - tip.t < 0.05) { ctx.globalAlpha = 0.9; ctx.drawImage(getGlowSprite(LEGION_GOLD), tip.x - 8, tip.y - 8, 16, 16); }
    }
    ctx.restore();
}
// ---------- 傳說「神射手」：最老的弩手瞄準畫面上血最多的怪，瞄好一箭重創 ----------
function marksmanOf() {
    let best = null;
    for (const s of gameState.summons) if (s.isAlive && s instanceof Crossbowman && !s.temp && (!best || s.uid < best.uid)) best = s;
    return best;
}
function updateMarksman(dt, w) {
    const M = MARKSMAN;
    if (w.snipe) {
        const c = w.snipe;
        c.t -= dt;
        if (!c.s.isAlive) { w.snipe = null; return; }
        if (!c.m.isAlive) { const m = snipeTarget(); if (!m) { w.snipe = null; return; } c.m = m; }
        if (c.t > 0) return;
        const dmg = c.s.attack * M.mult;
        c.m.takeDamage(dmg);
        c.s.onHit(c.m);
        gameState.visualEffects.push(new SnipeEffect(c.s.pos, c.m.pos));
        Sfx.play('enemyShot');
        w.snipe = null;
        return;
    }
    w.snipeT -= dt;
    if (w.snipeT > 0) return;
    const s = marksmanOf(), m = s && snipeTarget();
    if (!m) return;
    w.snipeT = M.every;
    w.snipe = { s, m, t: M.aim };
    introduceOnce('marksman', '神射手', '一名弩手瞄準畫面上血最多的怪，金線瞄好就一箭重創', LEGION_GOLD, 'marksman');
}
function snipeTarget() {
    let best = null;
    for (const m of gameState.monsters) if (m.isAlive && !m.stealthed && inView(m.pos) && (!best || m.currentHealth > best.currentHealth)) best = m;
    return best;
}
// 瞄準中：弩手頭上一點金光、一條往目標的金色虛線、目標身上一個往內收的準星；神射手平常頭上也有一顆小金星，看得出是哪一個
function drawMarksman(ctx, w) {
    const s = w.snipe ? w.snipe.s : marksmanOf();
    if (!s) return;
    const sy = s.pos.y - s.imageHeight * 0.5 * (s.drawScale || 1) - 6;
    ctx.save();
    ctx.globalAlpha = 0.8 + 0.2 * Math.sin(worldTime * 6);
    ctx.drawImage(getGlowSprite(LEGION_GOLD), s.pos.x - 9, sy - 9, 18, 18);
    ctx.fillStyle = '#FFFDE7'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4, r = i % 2 ? 1.6 : 4.2; ctx[i ? 'lineTo' : 'moveTo'](s.pos.x + Math.cos(a) * r, sy + Math.sin(a) * r); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    if (w.snipe) {
        const M = MARKSMAN, c = w.snipe, k = 1 - Math.max(0, c.t) / M.aim, m = c.m;
        ctx.globalAlpha = 0.5 + 0.4 * k;
        ctx.setLineDash([6, 5]); ctx.lineDashOffset = -worldTime * 40;
        ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 1.5 + k;
        ctx.beginPath(); ctx.moveTo(s.pos.x, s.pos.y - 6); ctx.lineTo(m.pos.x, m.pos.y); ctx.stroke();
        ctx.setLineDash([]);
        const r = M.cross + (M.crossEnd - M.cross) * k + (m.radius || 0) * 0.5;
        ctx.save();
        ctx.translate(m.pos.x, m.pos.y);
        ctx.rotate(k * Math.PI / 2);
        for (const [col, lw] of [[SHAPE_OUTLINE, 4.5], [LEGION_GOLD, 2]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; ctx.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55); ctx.lineTo(Math.cos(a) * r * 1.35, Math.sin(a) * r * 1.35); }
            ctx.stroke();
        }
        ctx.restore();
    }
    ctx.restore();
}
// 狙擊那一箭：一道金白色的直線閃過去，目標身上一圈金光、迸出碎片
class SnipeEffect extends TimedEffect {
    constructor(from, to) {
        super({ x: to.x, y: to.y }, MARKSMAN.streak);
        this.from = { x: from.x, y: from.y - 6 };
        spawnParticles(to.x, to.y, LEGION_GOLD, 12, 140, 0.35, 2.5);
        spawnParticles(to.x, to.y, STEEL_LIGHT, 6, 100, 0.3, 2);
        addShake(3);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.lineCap = 'round';
        for (const [col, lw] of [[LEGION_GOLD, 7], ['#FFFFFF', 2.5]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw * (1 - k * 0.6);
            ctx.beginPath(); ctx.moveTo(this.from.x, this.from.y); ctx.lineTo(x, y); ctx.stroke();
        }
        ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(x, y, 8 + 26 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// ---------- 傳說「一窩蜂」：弩手輪流點燃一窩火箭，撒向附近的怪 ----------
function launchRockets(p, w) {
    const R = ROCKET_NEST;
    const bows = gameState.summons.filter(s => s.isAlive && s instanceof Crossbowman);
    if (!bows.length) return false;
    const near = [];
    monsterGrid.forEachInRadius(p.pos, R.range, m => { if (m.isAlive && !m.stealthed) near.push(m); });
    if (!near.length) return false;
    near.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    const pool = near.slice(0, R.pool), dmg = bows.reduce((a, s) => a + s.attack, 0) / bows.length * R.share;
    for (let i = 0; i < R.count; i++) {
        const s = bows[i % bows.length], m = pool[i % pool.length];
        afterDelay(i * R.stagger, () => {
            if (!s.isAlive) return;
            const a = Math.atan2(m.pos.y - s.pos.y, m.pos.x - s.pos.x) + randomInRange(-R.spread, R.spread);
            w.rockets.push({ x: s.pos.x, y: s.pos.y - 8, a, m, tx: m.pos.x + randomInRange(-R.scatter, R.scatter), ty: m.pos.y + randomInRange(-R.scatter, R.scatter), life: R.life, dmg });
            if (inView(s.pos)) spawnParticles(s.pos.x, s.pos.y - 8, '#FFE0B2', 3, 50, 0.25, 2);
        });
    }
    Sfx.play('fwBurst');
    introduceOnce('rocketNest', '一窩蜂', '走動中弩手齊放一窩火箭，撒向附近的怪', CHARGE_ORANGE, 'rocketNest');
    return true;
}
function updateRockets(dt, w) {
    const R = ROCKET_NEST;
    for (let i = w.rockets.length - 1; i >= 0; i--) {
        const r = w.rockets[i];
        if (r.m.isAlive) { r.tx += (r.m.pos.x - r.tx) * Math.min(1, dt * 4); r.ty += (r.m.pos.y - r.ty) * Math.min(1, dt * 4); }
        let d = Math.atan2(r.ty - r.y, r.tx - r.x) - r.a;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        r.a += Math.sign(d) * Math.min(Math.abs(d), R.turn * dt);
        r.x += Math.cos(r.a) * R.speed * dt; r.y += Math.sin(r.a) * R.speed * dt;
        r.life -= dt;
        // 尾巴冒煙
        if (inView(r) && gameState.particles.length < particleCap() && Math.random() < 0.5) spawnParticles(r.x - Math.cos(r.a) * 9, r.y - Math.sin(r.a) * 9, '#9E9E9E', 1, 15, 0.5, 3);
        if (r.life > 0 && (r.x - r.tx) ** 2 + (r.y - r.ty) ** 2 > 100) continue;
        w.rockets.splice(i, 1);
        const at = { x: r.x, y: r.y };
        monsterGrid.forEachTouching(at, R.radius, m => {
            if (!m.isAlive || distanceSq(at, m.pos) > (R.radius + m.radius) ** 2) return;
            m.takeDamage(r.dmg);
        });
        if (inView(at)) gameState.visualEffects.push(new RocketBurstEffect(at));
    }
}
function drawRockets(ctx, w) {
    for (const r of w.rockets) {
        if (!inView(r)) continue;
        const fx = r.x - Math.cos(r.a) * 11, fy = r.y - Math.sin(r.a) * 11, g = 14 + Math.random() * 4;
        ctx.globalAlpha = 0.9;
        ctx.drawImage(getGlowSprite(CHARGE_ORANGE), fx - g / 2, fy - g / 2, g, g);
        ctx.globalAlpha = 1;
        drawShaped('warRocket', r.x, r.y, r.a, 0);
    }
}
// 火箭：竹筒火藥管綁在細竹桿上，前面一個鐵箭頭、後面兩片尾翼（明朝的「一窩蜂」火箭）
SHAPE_SPRITES.warRocket = {
    len: 26, wid: 9, spin: 0,
    draw(g) {
        g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#A1887F';
        g.beginPath(); g.rect(-12, -0.9, 18, 1.8); g.fill(); g.stroke();
        g.fillStyle = LEGION_BLUE;
        g.beginPath(); g.moveTo(-12, -0.8); g.lineTo(-8, -0.8); g.lineTo(-10, -3.6); g.lineTo(-12.5, -3.6); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(-12, 0.8); g.lineTo(-8, 0.8); g.lineTo(-10, 3.6); g.lineTo(-12.5, 3.6); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#C5A15A';
        g.beginPath(); g.rect(-3, -2.6, 9, 5.2); g.fill(); g.stroke();
        g.strokeStyle = '#6D4C41'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, -2.6); g.lineTo(0, 2.6); g.moveTo(3, -2.6); g.lineTo(3, 2.6); g.stroke();
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
        g.fillStyle = STEEL_MID;
        g.beginPath(); g.moveTo(6, -2.4); g.lineTo(12.5, 0); g.lineTo(6, 2.4); g.closePath(); g.fill(); g.stroke();
    },
};
// 火箭炸開：一團橘黃火光、一圈往外的星火、幾縷灰煙（我方不用紅）
const ROCKET_BURST_TIME = 0.32;
class RocketBurstEffect extends TimedEffect {
    constructor(at) {
        super({ x: at.x, y: at.y }, ROCKET_BURST_TIME);
        spawnParticles(at.x, at.y, '#FFD54F', 6, 110, 0.3, 2.2);
        spawnParticles(at.x, at.y, '#BDBDBD', 2, 30, 0.6, 4);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = ROCKET_NEST.radius;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        const g = R * 2.4 * (0.6 + 0.6 * k);
        ctx.drawImage(getGlowSprite(CHARGE_ORANGE), x - g / 2, y - g / 2, g, g);
        ctx.fillStyle = '#FFF8E1';
        ctx.beginPath(); ctx.arc(x, y, R * 0.45 * (1 - k), 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#FFD54F'; ctx.lineWidth = 2.5 * (1 - k) + 0.5;
        ctx.beginPath(); ctx.arc(x, y, R * (0.4 + 0.7 * k), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// ---------- 傳說「狂吼」：狂怒爆發那一下，整圈的怪挨震、被震開 ----------
function warCry(p) {
    const C = WAR_CRY, dmg = swordDamage() * C.mult;
    monsterGrid.forEachTouching(p.pos, C.radius, m => {
        if (!m.isAlive || distanceSq(p.pos, m.pos) > (C.radius + m.radius) ** 2) return;
        m.takeDamage(dmg);
        shove(m, m.pos.x - p.pos.x, m.pos.y - p.pos.y, C.knock);
    });
    gameState.visualEffects.push(new WarCryEffect(p.pos));
    addShake(6);
    Sfx.play('slam');
}
// 狂吼：主角身上一圈圈金橘色的聲浪往外擴（扁圓，貼著地面），聲浪上一道道往外噴的短線，地上揚起一圈塵土
class WarCryEffect extends TimedEffect {
    constructor(at) {
        super({ x: at.x, y: at.y }, WAR_CRY.time);
        for (let i = 0; i < 14; i++) {
            const a = i * Math.PI * 2 / 14;
            spawnParticles(at.x + Math.cos(a) * WAR_CRY.radius * 0.7, at.y + Math.sin(a) * WAR_CRY.radius * 0.5, CHARGE_DUST, 1, 70, 0.5, 4);
        }
    }
    draw(ctx) {
        const C = WAR_CRY, k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < C.rings; i++) {
            const t = k * 1.4 - i * 0.18;
            if (t <= 0 || t >= 1) continue;
            const r = C.radius * (0.15 + 0.85 * (1 - (1 - t) ** 2));
            ctx.globalAlpha = (1 - t) * 0.9;
            for (const [col, lw] of [[SHAPE_OUTLINE, 9 * (1 - t) + 3], [i % 2 ? BERSERK_COLOR : CHARGE_ORANGE, 6 * (1 - t) + 1.5]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
            }
        }
        ctx.globalAlpha = Math.max(0, 1 - k * 1.3);
        ctx.strokeStyle = '#FFF8E1'; ctx.lineWidth = 2.5;
        const r0 = C.radius * (0.25 + 0.6 * k);
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
            const a = i * Math.PI / 8 + 0.2;
            ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.6);
            ctx.lineTo(x + Math.cos(a) * (r0 + 16), y + Math.sin(a) * (r0 + 16) * 0.6);
        }
        ctx.stroke();
        ctx.restore();
    }
}

// ---------- 畫面：戰士頭上的怒氣條、世界上的龜甲、鷹旗、巨弩、被嚇跑的怪 ----------
// 狂怒用金黃不用紅：紅色是警示色，主角身上發紅光會讓人以為自己有危險
const RAGE_BAR_W = 38, RAGE_BAR_H = 4;
function drawWarriorHud(ctx, p) {
    if (!schoolLearned('berserk')) return;
    const w = warState();
    const x = p.pos.x - RAGE_BAR_W / 2, y = p.pos.y + p.imageHeight * 0.5 * (p.drawScale || 1) + 9;
    if (w.berserkT > 0) {
        ctx.save();
        ctx.globalAlpha = 0.35 + 0.15 * Math.sin(worldTime * 12);
        const g = 90 * (p.drawScale || 1);
        ctx.drawImage(getGlowSprite(BERSERK_COLOR), p.pos.x - g / 2, p.pos.y - g / 2, g, g);
        ctx.restore();
    }
    const k = w.berserkT > 0 ? Math.min(1, w.berserkT / berserkDuration()) : w.exhaustT > 0 ? 0 : w.rage / WARRIOR.rageMax;
    ctx.fillStyle = 'rgba(14, 10, 20, 0.85)';
    ctx.fillRect(x - 1.5, y - 1.5, RAGE_BAR_W + 3, RAGE_BAR_H + 3);
    ctx.fillStyle = w.berserkT > 0 ? BERSERK_COLOR : w.exhaustT > 0 ? '#607D8B' : '#FF9100';
    ctx.fillRect(x, y, RAGE_BAR_W * (w.exhaustT > 0 ? 1 - w.exhaustT / WARRIOR.exhaustTime : k), RAGE_BAR_H);
}
function drawWarriorWorld(ctx) {
    const w = warState(), p = gameState.player;
    if (bl('testudo') && w.still) drawTestudoRoof(ctx);
    drawDashingSpears(ctx);
    if (p && bl('ballista')) drawBallista(ctx, p, w);
    drawShots(ctx);
    drawFlyShields(ctx);
    drawScars(ctx, w);
    if (bl('shieldSurge')) drawSurgeGlow(ctx);
    if (bl('lanceGleam')) drawLanceGleam(ctx);
    drawRockets(ctx, w);
    if (bl('marksman')) drawMarksman(ctx, w);
    drawWallExtras(ctx, w, p);
    drawLanceExtras(ctx, w);
    drawBowExtras(ctx, w, p);
    drawFuryExtras(ctx, w, p);
}
// 龜甲陣：每個圍在身邊的盾兵頭頂舉著一面盾（羅馬長方盾從斜上方看），往外傾，拼成一圈殼
const TESTUDO_SHIELD = '#1E88E5', TESTUDO_RIM = '#FFD54F';
function drawTestudoRoof(ctx) {
    const p = gameState.player;
    ctx.save();
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Shieldman) || s.resting || !inView(s.pos)) continue;
        const x = s.pos.x, y = s.pos.y - s.imageHeight * 0.5 * (s.drawScale || 1) - 6;
        const tilt = Math.atan2(s.pos.y - p.pos.y, s.pos.x - p.pos.x) * 0.15;
        ctx.save();
        ctx.translate(x, y); ctx.rotate(tilt);
        ctx.beginPath();
        ctx.moveTo(-12, -6); ctx.quadraticCurveTo(0, -10, 12, -6); ctx.lineTo(12, 6); ctx.quadraticCurveTo(0, 10, -12, 6); ctx.closePath();
        ctx.fillStyle = TESTUDO_SHIELD; ctx.fill();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = TESTUDO_RIM; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-9.5, -4.5); ctx.quadraticCurveTo(0, -7.5, 9.5, -4.5); ctx.lineTo(9.5, 4.5); ctx.quadraticCurveTo(0, 7.5, -9.5, 4.5); ctx.closePath(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, 7); ctx.stroke();
        ctx.fillStyle = TESTUDO_RIM; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.ellipse(-5, -3, 3.5, 1.4, -0.2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
    ctx.restore();
}
// 方陣突擊中的長槍兵：長槍放平朝前，槍尖拖一道白光
function drawDashingSpears(ctx) {
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Spearman) || !s.dash || !inView(s.pos)) continue;
        const a = Math.atan2(s.dash.vy, s.dash.vx), ux = Math.cos(a), uy = Math.sin(a);
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s.pos.x + ux * 30, s.pos.y + uy * 30); ctx.lineTo(s.pos.x - ux * 14, s.pos.y - uy * 14); ctx.stroke();
        ctx.restore();
        drawShaped('longSpear', s.pos.x + ux * 14, s.pos.y + uy * 14 - 4, a, 0);
    }
}
// 鷹旗：戰士背後一根軍旗竿，頂上一隻展翅的金鷹，下面掛一面藍底金邊的旗；剛撐住一個士兵時金鷹發光
const AQUILA_GLOW_TIME = 0.6;
function drawAquila(ctx, p) {
    if (!bl('aquila')) return;
    const s = p.drawScale || 1;
    const x = p.pos.x - p.facingDirection * 12 * s, base = p.pos.y + p.imageHeight * 0.3 * s, top = p.pos.y - p.imageHeight * 0.5 * s - 22;
    const glow = Math.max(0, 1 - (worldTime - warState().aquilaAt) / AQUILA_GLOW_TIME);
    ctx.save();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, top); ctx.stroke();
    ctx.strokeStyle = WOOD; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, top); ctx.stroke();
    // 旗
    const fy = top + 12, sway = Math.sin(worldTime * 3) * 1.5;
    ctx.lineWidth = 1.5; ctx.strokeStyle = SHAPE_OUTLINE;
    ctx.fillStyle = LEGION_BLUE;
    ctx.beginPath(); ctx.moveTo(x - 9, fy); ctx.lineTo(x + 9, fy); ctx.lineTo(x + 9 + sway, fy + 13); ctx.lineTo(x + 4.5 + sway, fy + 10); ctx.lineTo(x + sway, fy + 13); ctx.lineTo(x - 4.5 + sway, fy + 10); ctx.lineTo(x - 9 + sway, fy + 13); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - 6, fy + 3.5); ctx.lineTo(x + 6, fy + 3.5); ctx.stroke();
    ctx.fillStyle = BRASS; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.rect(x - 11, fy - 2, 22, 3); ctx.fill(); ctx.stroke();
    // 金鷹：張開的兩翼（三片羽尖）、身體、往側邊看的頭和鉤嘴
    if (glow > 0) { ctx.globalAlpha = glow; ctx.drawImage(getGlowSprite(LEGION_GOLD), x - 24, top - 24, 48, 48); ctx.globalAlpha = 1; }
    const ey = top - 2;
    ctx.fillStyle = BRASS;
    for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x + d * 2, ey);
        ctx.quadraticCurveTo(x + d * 8, ey - 10, x + d * 14, ey - 9);
        ctx.lineTo(x + d * 12, ey - 6); ctx.lineTo(x + d * 14, ey - 4.5); ctx.lineTo(x + d * 11, ey - 2.5); ctx.lineTo(x + d * 12.5, ey - 0.5);
        ctx.quadraticCurveTo(x + d * 7, ey + 1, x + d * 2, ey + 3);
        ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(x, ey + 2, 3.2, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + p.facingDirection * 1.5, ey - 4.5, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFF59D';
    ctx.beginPath(); ctx.moveTo(x + p.facingDirection * 3.5, ey - 5.5); ctx.lineTo(x + p.facingDirection * 6.5, ey - 4); ctx.lineTo(x + p.facingDirection * 3.5, ey - 3.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
}

// ---------- 特效 ----------
// 大劍：一把雙手大劍掃過整個弧，劍刃後面拖一片刀光（平常鋼白、狂怒金黃）；flip：回手那一刀反方向掃
const SWEEP_TIME = 0.2;
class GreatswordSweepEffect extends TimedEffect {
    constructor(owner, angle, halfArc, range, rage, flip) {
        super(owner.pos, SWEEP_TIME);
        this.owner = owner; this.angle = angle; this.halfArc = halfArc; this.range = range; this.rage = rage; this.flip = flip;
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, e = 1 - (1 - k) ** 2;
        const x = this.owner.pos.x, y = this.owner.pos.y, dir = this.flip ? -1 : 1;
        const a0 = this.angle - dir * this.halfArc, cur = a0 + dir * this.halfArc * 2 * e;
        const inner = this.range * 0.35, outer = this.range;
        ctx.save();
        // 刀光：從起點到劍刃現在的位置，一片月牙，越靠劍刃越亮
        const trail = Math.min(this.halfArc * 2 * e, Math.PI * 0.9);
        const steps = 8;
        for (let i = 0; i < steps; i++) {
            const t0 = cur - dir * trail * (i + 1) / steps, t1 = cur - dir * trail * i / steps;
            ctx.globalAlpha = (1 - i / steps) * 0.5 * (1 - k * 0.6);
            ctx.fillStyle = this.rage ? BERSERK_COLOR : STEEL_LIGHT;
            ctx.beginPath();
            ctx.arc(x, y, outer, Math.min(t0, t1), Math.max(t0, t1));
            ctx.arc(x, y, inner + (outer - inner) * 0.35 * (i / steps), Math.max(t0, t1), Math.min(t0, t1), true);
            ctx.closePath(); ctx.fill();
        }
        // 劍刃外緣一道亮線
        ctx.globalAlpha = 0.9 * (1 - k);
        ctx.strokeStyle = this.rage ? '#FFF59D' : '#FFFFFF'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(x, y, outer - 1, Math.min(cur, cur - dir * trail * 0.6), Math.max(cur, cur - dir * trail * 0.6)); ctx.stroke();
        // 大劍本體
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        ctx.translate(x, y); ctx.rotate(cur);
        drawGreatsword(ctx, inner * 0.4, outer);
        ctx.restore();
    }
}
// 雙手大劍：配重球、纏布握把、銅護手、有血槽的劍身；從 from 畫到 to（朝 +x）
function drawGreatsword(ctx, from, to) {
    const len = to - from;
    ctx.save();
    ctx.translate(from, 0);
    ctx.lineWidth = 1.6; ctx.strokeStyle = SHAPE_OUTLINE;
    ctx.fillStyle = BRASS;
    ctx.beginPath(); ctx.arc(-2, 0, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4E342E';
    ctx.beginPath(); ctx.rect(0, -2, 9, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = BRASS;
    ctx.beginPath(); ctx.rect(9, -7, 3.5, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#CFD8DC';
    ctx.beginPath(); ctx.moveTo(12.5, -3.6); ctx.lineTo(len - 6, -3.6); ctx.lineTo(len, 0); ctx.lineTo(len - 6, 3.6); ctx.lineTo(12.5, 3.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = STEEL_DARK; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(14.5, 0); ctx.lineTo(len - 8, 0); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(14.5, -2); ctx.lineTo(len - 9, -2); ctx.stroke();
    ctx.restore();
}
// 重劈：大劍從高處劈下來砸在地上 —— 劍落下、落點震開一圈塵土、地上幾道短裂痕、碎石往外噴
const CHOP_DROP = 0.1, CHOP_LINGER = 0.4, CHOP_DUST = '#BCAAA4', CHOP_CRACK = 'rgba(30, 20, 14, 0.6)';
class HeavyChopEffect extends TimedEffect {
    constructor(pos, angle, range) {
        super(pos, CHOP_DROP + CHOP_LINGER);
        this.angle = angle; this.range = range; this.burst = false;
        this.cracks = Array.from({ length: 6 }, (_, i) => ({ a: angle + (i - 2.5) * 0.55 + randomInRange(-0.15, 0.15), l: randomInRange(0.35, 0.6) }));
    }
    update(dt) {
        super.update(dt);
        if (this.burst || this.duration - this.life < CHOP_DROP) return;
        this.burst = true;
        spawnParticles(this.pos.x, this.pos.y, CHOP_DUST, 12, 120, 0.45, 3.5);
        spawnParticles(this.pos.x, this.pos.y, STEEL_LIGHT, 6, 160, 0.25, 2);
    }
    draw(ctx) {
        const t = this.duration - this.life, x = this.pos.x, y = this.pos.y;
        ctx.save();
        if (t < CHOP_DROP) {
            // 劍從上方落下：劍尖朝下、越來越近（越來越小）
            const k = t / CHOP_DROP, lift = (1 - k) * 34;
            ctx.translate(x, y - lift);
            ctx.rotate(Math.PI / 2 + Math.cos(this.angle) * 0.25);
            ctx.scale(1 + (1 - k) * 0.4, 1 + (1 - k) * 0.4);
            drawGreatsword(ctx, -this.range * 0.55, 6);
            ctx.restore();
            return;
        }
        const k = (t - CHOP_DROP) / CHOP_LINGER;
        ctx.globalAlpha = 1 - k;
        // 裂痕
        ctx.strokeStyle = CHOP_CRACK; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath();
        for (const c of this.cracks) {
            const L = this.range * c.l, mx = x + Math.cos(c.a) * L * 0.5 + Math.cos(c.a + 1.3) * 3, my = y + Math.sin(c.a) * L * 0.5 * 0.6 + Math.sin(c.a + 1.3) * 2;
            ctx.moveTo(x, y); ctx.lineTo(mx, my); ctx.lineTo(x + Math.cos(c.a) * L, y + Math.sin(c.a) * L * 0.6);
        }
        ctx.stroke();
        // 塵土圈
        const r = this.range * (0.3 + 0.5 * (1 - (1 - k) ** 2));
        ctx.strokeStyle = CHOP_DUST; ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
        // 插在地上的劍
        ctx.globalAlpha = Math.min(1, (1 - k) * 1.6);
        ctx.translate(x, y - 6);
        ctx.rotate(Math.PI / 2);
        drawGreatsword(ctx, -this.range * 0.55, 6);
        ctx.restore();
    }
}
// 游擊：回血，戰士腳邊揚起一圈綠色的光點往上飄
const SKIRMISH_GREEN = '#81C784';
function skirmishMend() {
    const p = gameState.player;
    if (!p || p.currentHealth >= p.maxHealth) return;
    const heal = Math.max(1, Math.round(p.maxHealth * skirmishHeal()));
    p.heal(heal);
    spawnFloatText(p.pos.x, p.pos.y - 26, `+${formatNumberK(heal)}`, SKIRMISH_GREEN, 12, 0.6);
    spawnParticles(p.pos.x, p.pos.y + 10, SKIRMISH_GREEN, 6, 40, 0.5, 2.5);
    introduceOnce('skirmish', '游擊', '邊走邊讓弩手射：箭射中得夠多就回血，站著不回', SKIRMISH_GREEN, 'skirmish');
}
// 拒馬：插一座（a 是橫木的方向）、每 tick 扎碰到的怪
function plantBrace(pos, a, dps) {
    warState().braces.push({ x: pos.x, y: pos.y, a, dps, life: BRACE.life, tickT: BRACE.tick });
    if (inView(pos)) spawnParticles(pos.x, pos.y + 4, BRACE_DUST, 6, 50, 0.3, 2.5);
    introduceOnce('spearBrace', '拒馬', '長槍兵刺著刺著插下拒馬：撞上來的怪被木樁扎傷', BRACE_TIP, 'spearBrace');
}
function updateBraces(dt) {
    const w = warState(), L = BRACE.len / 2;
    for (let i = w.braces.length - 1; i >= 0; i--) {
        const b = w.braces[i];
        b.life -= dt;
        if (b.life <= 0) { w.braces.splice(i, 1); continue; }
        b.tickT -= dt;
        if (b.tickT > 0) continue;
        b.tickT = BRACE.tick;
        const ux = Math.cos(b.a), uy = Math.sin(b.a), dmg = b.dps * BRACE.tick;
        monsterGrid.forEachTouching(b, L + BRACE.half, m => {
            if (!m.isAlive) return;
            const dx = m.pos.x - b.x, dy = m.pos.y - b.y, along = Math.max(-L, Math.min(L, dx * ux + dy * uy));
            const ex = dx - ux * along, ey = dy - uy * along, reach = BRACE.half + m.radius;
            if (ex * ex + ey * ey > reach * reach) return;
            m.takeDamage(dmg);
            if (inView(m.pos) && Math.random() < BRACE_SPLINTER_CHANCE) spawnParticles(m.pos.x, m.pos.y, BRACE_TIP, 2, 40, 0.25, 2);
        });
    }
}
// 拒馬：一根粗橫木（深色描邊、上緣一道亮面），三組削尖的木樁交叉釘在上面，尖端是削開露出的淺色木頭；插下去時從大變回原本大小、揚一點土，最後一段淡掉
const BRACE_WOOD = '#8a7556', BRACE_LOG = '#5f4b35', BRACE_SHINE = '#b39b74', BRACE_TIP = '#f3e6c8', BRACE_DUST = '#a1937c', BRACE_SPLINTER_CHANCE = 0.3;
function drawBraces(ctx) {
    const w = warState();
    if (!w.braces.length) return;
    const L = BRACE.len / 2;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const b of w.braces) {
        if (!inView(b)) continue;
        const age = BRACE.life - b.life, s = 1 + 0.4 * Math.max(0, 1 - age / BRACE.pop);
        ctx.save();
        ctx.globalAlpha = Math.min(1, b.life / BRACE.fade);
        ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.scale(s, s);
        // 木樁：每組兩根交叉成 X，往上斜（俯視時看得到兩端的尖）
        for (const x of [-L * 0.62, 0, L * 0.62]) {
            for (const d of [-1, 1]) {
                const x0 = x - d * 5, y0 = 7, x1 = x + d * 6, y1 = -11;
                ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
                ctx.strokeStyle = BRACE_WOOD; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
                // 削尖的那一截
                const tx = x0 + (x1 - x0) * 0.75, ty = y0 + (y1 - y0) * 0.75;
                ctx.strokeStyle = BRACE_TIP; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x1, y1); ctx.stroke();
            }
        }
        // 橫木
        ctx.fillStyle = BRACE_LOG; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(-L, -3.5, L * 2, 7, 3.5); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = BRACE_SHINE; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-L + 3, -1.5); ctx.lineTo(L - 3, -1.5); ctx.stroke();
        ctx.restore();
    }
    ctx.restore();
}
// 瀝青箭：灑一灘、每 tick 把踩在裡面的怪拖慢
function dropTar(pos) {
    const w = warState();
    // 一灘的形狀照 seed（tarEdge），外加兩三顆會冒起來破掉的泡
    const bubbles = Array.from({ length: 3 }, () => ({ a: Math.random() * Math.PI * 2, d: randomInRange(0.15, 0.6), phase: Math.random() }));
    w.tars.push({ x: pos.x, y: pos.y, r: tarRadius(), life: TAR_BOLT.life, tickT: 0, seed: Math.random() * 10, bubbles });
    if (inView(pos)) spawnParticles(pos.x, pos.y, TAR_RIM, 8, 70, 0.35, 2.5);
    introduceOnce('tarBolt', '瀝青箭', '弩箭不時灑下一灘瀝青：踩進去的怪走不快', TAR_GLOSS, 'tarBolt');
}
function updateTars(dt) {
    const w = warState();
    for (let i = w.tars.length - 1; i >= 0; i--) {
        const t = w.tars[i];
        t.life -= dt;
        if (t.life <= 0) { w.tars.splice(i, 1); continue; }
        t.tickT -= dt;
        if (t.tickT > 0) continue;
        t.tickT = TAR_BOLT.tick;
        const R = tarSpread(t), edge = tarEdge(t);
        monsterGrid.forEachTouching(t, R, m => {
            if (!m.isAlive || m.flying || m.config?.flying || !touchesBlob(t, R, edge, m)) return;
            m.applySlow(TAR_BOLT.slow, TAR_BOLT.tick + 0.1);
            // 黏在腳上：踩在裡面的怪腳邊甩出黑色的瀝青滴
            if (inView(m.pos) && Math.random() < TAR_DRIP_CHANCE) spawnParticles(m.pos.x, m.pos.y + m.radius * 0.6, TAR_FILL, 1, 25, 0.4, 2);
        });
    }
}
// 瀝青：深褐近黑的一灘，邊緣一圈褐色（TAR_RIM_W 寬，最外緣就是碰得到的範圍）、表面幾道琥珀色的反光，泡泡慢慢鼓起來再破掉；
// 剛灑下時 spread 秒從 TAR_FROM 倍攤開到 r（tarSpread，畫的和判定都讀它），最後一段淡掉
const TAR_WAVES = [[4, 0.16], [7, 0.08]], TAR_FROM = 0.4, TAR_RIM_W = 0.08, TAR_FILL = '#1f1a12', TAR_RIM = '#6b5a38', TAR_GLOSS = '#ffcc80', TAR_DRIP_CHANCE = 0.15, TAR_BUBBLE_PERIOD = 1.3;
function tarEdge(t) { return wavyEdge(t.seed, TAR_WAVES); }
function tarSpread(t) { return t.r * Math.min(1, TAR_FROM + (1 - TAR_FROM) * (TAR_BOLT.life - t.life) / TAR_BOLT.spread); }
function drawTars(ctx) {
    const w = warState();
    if (!w.tars.length) return;
    ctx.save();
    for (const t of w.tars) {
        if (!inView(t)) continue;
        const age = TAR_BOLT.life - t.life, R = tarSpread(t), s = R / t.r, edge = tarEdge(t);
        ctx.globalAlpha = Math.min(1, t.life / TAR_BOLT.fade) * 0.92;
        ctx.fillStyle = TAR_RIM; traceBlob(ctx, t, R, edge); ctx.fill();
        ctx.fillStyle = TAR_FILL; traceBlob(ctx, t, R, edge, 1 - TAR_RIM_W); ctx.fill();
        // 反光：左上一道長的、旁邊一點小的
        ctx.fillStyle = TAR_GLOSS; ctx.globalAlpha *= 0.55;
        ctx.beginPath(); ctx.ellipse(t.x - t.r * 0.32 * s, t.y - t.r * 0.22 * s, t.r * 0.3 * s, t.r * 0.07 * s, -0.35, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(t.x + t.r * 0.1 * s, t.y - t.r * 0.3 * s, t.r * 0.05 * s, 0, Math.PI * 2); ctx.fill();
        // 泡泡：鼓到最大就破掉重來
        for (const b of t.bubbles) {
            const k = ((age / TAR_BUBBLE_PERIOD) + b.phase) % 1, br = t.r * 0.12 * s * k;
            if (k > 0.9) continue;
            const bx = t.x + Math.cos(b.a) * t.r * b.d * s, by = t.y + Math.sin(b.a) * t.r * b.d * s;
            ctx.fillStyle = TAR_RIM; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = TAR_GLOSS; ctx.beginPath(); ctx.arc(bx - br * 0.35, by - br * 0.35, br * 0.3, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.restore();
}
// 爆裂箭：在 pos 炸開，圈裡的怪各挨 dmg
function blastAt(pos, dmg) {
    const r = blastRadius(), c = { x: pos.x, y: pos.y };
    // 火焰尖角在 BLAST_TIME × BLAST_OPEN 秒內從 BLAST_FROM 倍炸到 r（BoltBlastEffect 同一條），碰到身體才挨
    monsterGrid.forEachTouching(c, r, o => {
        if (o.isAlive) afterDelay(ringReach(c, o, r, BLAST_TIME * BLAST_OPEN, 1, BLAST_FROM), () => { if (o.isAlive) o.takeDamage(dmg); });
    });
    if (inView(c) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new BoltBlastEffect(c, r));
}
// 爆裂箭的爆炸：一閃白黃的芯，外面一圈橘黃的火焰尖角往外炸開（深色描邊），幾片木屑往外飛、幾團灰煙留一下才散
const BLAST_TIME = 0.35, BLAST_OPEN = 0.45, BLAST_FROM = 0.45, BLAST_SPIKES = 9, BLAST_CORE = '#FFF8E1', BLAST_FLAME = '#FFB74D', BLAST_FLAME_IN = '#FFE082', BLAST_SMOKE = 'rgba(96, 88, 80, 0.55)', BLAST_CHIP = '#8D6E63';
class BoltBlastEffect extends TimedEffect {
    constructor(pos, r) {
        super(pos, BLAST_TIME);
        this.r = r; this.rot = Math.random() * Math.PI;
        this.chips = Array.from({ length: 5 }, () => ({ a: Math.random() * Math.PI * 2, s: randomInRange(0.7, 1.15), spin: randomInRange(-8, 8) }));
        this.puffs = Array.from({ length: 3 }, () => ({ a: Math.random() * Math.PI * 2, d: randomInRange(0.3, 0.6) }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y, r = this.r;
        ctx.save();
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        // 煙：一直變大、慢慢淡掉
        ctx.fillStyle = BLAST_SMOKE; ctx.globalAlpha = (1 - k) * 0.8;
        for (const p of this.puffs) { const d = r * p.d * (0.6 + k), pr = r * (0.25 + 0.3 * k); ctx.beginPath(); ctx.arc(x + Math.cos(p.a) * d, y + Math.sin(p.a) * d, pr, 0, Math.PI * 2); ctx.fill(); }
        // 火焰尖角：前半段炸到全開，後半段縮回去
        const open = k < BLAST_OPEN ? k / BLAST_OPEN : 1 - (k - BLAST_OPEN) / (1 - BLAST_OPEN), R = r * (BLAST_FROM + (1 - BLAST_FROM) * Math.min(1, k / BLAST_OPEN));
        if (open > 0.02) {
            ctx.globalAlpha = 1;
            for (const [col, lw, sc] of [[SHAPE_OUTLINE, 2.4, 1], [BLAST_FLAME, 0, 1], [BLAST_FLAME_IN, 0, 0.58]]) {
                ctx.beginPath();
                for (let i = 0; i < BLAST_SPIKES * 2; i++) {
                    const a = this.rot + i / (BLAST_SPIKES * 2) * Math.PI * 2, rr = R * sc * (i % 2 ? 0.5 : 1) * (0.55 + 0.45 * open);
                    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
                }
                ctx.closePath();
                if (lw) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); } else { ctx.fillStyle = col; ctx.fill(); }
            }
        }
        // 芯：一開始最亮
        if (k < 0.4) { ctx.globalAlpha = 1 - k / 0.4; ctx.fillStyle = BLAST_CORE; ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, Math.PI * 2); ctx.fill(); }
        // 木屑：箭桿炸碎往外飛
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = SHAPE_OUTLINE; ctx.fillStyle = BLAST_CHIP; ctx.lineWidth = 1;
        for (const c of this.chips) {
            const d = r * c.s * (0.3 + k), cx = x + Math.cos(c.a) * d, cy = y + Math.sin(c.a) * d;
            ctx.save(); ctx.translate(cx, cy); ctx.rotate(c.a + c.spin * k);
            ctx.beginPath(); ctx.rect(-3.5, -1.1, 7, 2.2); ctx.fill(); ctx.stroke(); ctx.restore();
        }
        ctx.restore();
    }
}
// 長槍刺擊：長槍從長槍兵身上刺到目標（掃槍刺穿時刺到最後那隻），再收回來；槍尖後面一道白光
const THRUST_TIME = 0.2;
class SpearThrustEffect extends TimedEffect {
    constructor(from, to) {
        super(from, THRUST_TIME);
        this.to = { x: to.x, y: to.y };
        this.a = Math.atan2(to.y - from.y, to.x - from.x);
        this.len = Math.hypot(to.x - from.x, to.y - from.y);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, ext = Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
        const ux = Math.cos(this.a), uy = Math.sin(this.a);
        const tip = this.len * ext;
        const half = SHAPE_SPRITES.longSpear.len / 2;
        ctx.save();
        ctx.globalAlpha = 0.45 * ext;
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(this.pos.x + ux * 8, this.pos.y + uy * 8 - 4); ctx.lineTo(this.pos.x + ux * tip, this.pos.y + uy * tip - 4); ctx.stroke();
        ctx.restore();
        drawShaped('longSpear', this.pos.x + ux * (tip - half + 4), this.pos.y + uy * (tip - half + 4) - 4, this.a, 0);
    }
}
// 隨刺：一道普通的長槍刺擊，再加一圈金色的「跟上」光環在槍尖（要寫在 SpearThrustEffect 後面：載入當下就要它）
class FollowStabEffect extends SpearThrustEffect {
    draw(ctx) {
        super.draw(ctx);
        const k = 1 - this.life / this.duration;
        if (k < 0.3) return;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(this.to.x, this.to.y - 4, 6 + 14 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 槍林：前排一整排長槍同時刺出到最遠再收回，每支槍尖後拖一道白光
const SPEAR_WALL_TIME = 0.32;
class SpearWallEffect extends TimedEffect {
    constructor(at, fx, fy, count, halfW, from, to) {
        super(at, SPEAR_WALL_TIME);
        this.fx = fx; this.fy = fy; this.count = count; this.halfW = halfW; this.from = from; this.to = to;
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, out = k < 0.4 ? Math.sin(k / 0.4 * Math.PI / 2) : 1 - (k - 0.4) / 0.6;
        const a = Math.atan2(this.fy, this.fx), rx = -this.fy, ry = this.fx, half = SHAPE_SPRITES.longSpear.len / 2;
        for (let i = 0; i < this.count; i++) {
            const lat = (i - (this.count - 1) / 2) * (this.halfW * 2 / this.count);
            const d = this.from + (this.to - this.from) * out;
            const tx = this.pos.x + this.fx * d + rx * lat, ty = this.pos.y + this.fy * d + ry * lat;
            ctx.save();
            ctx.globalAlpha = 0.4 * out;
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(tx - this.fx * (d - this.from + 10), ty - this.fy * (d - this.from + 10)); ctx.lineTo(tx, ty); ctx.stroke();
            ctx.restore();
            drawShaped('longSpear', tx - this.fx * half, ty - this.fy * half, a, 0);
        }
    }
}
// 投槍：一根短標槍沿弧線飛向那隻怪（跟著牠落），落地揚起一點塵土
class ThrownSpearEffect extends TimedEffect {
    constructor(from, target, flight) {
        super(from, flight);
        this.from = { x: from.x, y: from.y }; this.target = target; this.to = { x: target.pos.x, y: target.pos.y };
    }
    update(dt) {
        super.update(dt);
        if (this.target.isAlive) this.to = { x: this.target.pos.x, y: this.target.pos.y };
        if (!this.isAlive && inView(this.to)) spawnParticles(this.to.x, this.to.y, CHARGE_DUST, 4, 50, 0.35, 3);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration;
        const x = this.from.x + (this.to.x - this.from.x) * k, gy = this.from.y + (this.to.y - this.from.y) * k;
        const lift = Math.sin(k * Math.PI) * THROW.arc;
        const dx = this.to.x - this.from.x, dy = this.to.y - this.from.y, L = Math.hypot(dx, dy) || 1;
        const slope = Math.cos(k * Math.PI) * THROW.arc * Math.PI / L;
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
        ctx.beginPath(); ctx.ellipse(x, gy + 4, 7, 2.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        drawShaped('javelin', x, gy - lift, Math.atan2(dy / L - slope, dx / L), 0);
    }
}
// 盾兵平常的近戰：一下盾緣撞擊（短短一道弧光＋盾心金點），跟長槍的刺分得開
class ShieldStrikeEffect extends TimedEffect {
    constructor(from, to) { super(to, 0.15); this.a = Math.atan2(to.y - from.y, to.x - from.x); }
    draw(ctx) {
        const k = 1 - this.life / this.duration;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 4 * (1 - k) + 1.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(this.pos.x - Math.cos(this.a) * 8, this.pos.y - Math.sin(this.a) * 8, 10 + 4 * k, this.a - 0.9, this.a + 0.9); ctx.stroke();
        ctx.restore();
    }
}
// 盾刃：盾兵面前一道鋼色的新月刃光從一邊掃到另一邊（深色描邊、亮白刃口），後面拖幾條掃過的殘影，掃完淡掉
const EDGE_STEPS = 10;
class ShieldEdgeEffect extends TimedEffect {
    constructor(soldier, a, arc, R) {
        super(soldier.pos, SHIELD_EDGE.time);
        this.soldier = soldier; this.a = a; this.arc = arc; this.R = R;
        this.dir = Math.random() < 0.5 ? 1 : -1;
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, s = this.soldier, x = s.pos.x, y = s.pos.y - SHIELD_EDGE.lift;
        const sweep = Math.min(1, k / 0.6), a0 = this.a - this.dir * this.arc / 2;
        const head = a0 + this.dir * this.arc * sweep, tail = a0 + this.dir * this.arc * Math.max(0, sweep - 0.55);
        const R = this.R, r = R - 9;
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        // 新月刃：外弧 R、內弧 r，越靠刃頭越粗
        const pt = (t, rr) => ctx.lineTo(x + Math.cos(t) * rr, y + Math.sin(t) * rr);
        if (Math.abs(head - tail) > 0.05) {
            ctx.beginPath();
            for (let i = 0; i <= EDGE_STEPS; i++) pt(tail + (head - tail) * i / EDGE_STEPS, R);
            for (let i = EDGE_STEPS; i >= 0; i--) pt(tail + (head - tail) * i / EDGE_STEPS, R - (R - r) * (0.35 + 0.65 * i / EDGE_STEPS));
            ctx.closePath();
            ctx.fillStyle = STEEL_MID; ctx.fill();
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.stroke();
            // 亮白刃口沿著外弧
            ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x, y, R - 1.5, Math.min(tail, head), Math.max(tail, head)); ctx.stroke();
            // 殘影：刃後面幾條細弧
            ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 1.2; ctx.globalAlpha *= 0.6;
            for (const rr of [r - 4, r - 9]) {
                const t0 = a0 + this.dir * this.arc * Math.max(0, sweep - 0.8);
                ctx.beginPath(); for (let i = 0; i <= EDGE_STEPS; i++) { const t = t0 + (head - t0) * i / EDGE_STEPS; ctx.lineTo(x + Math.cos(t) * rr, y + Math.sin(t) * rr * 0.8); } ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 盾擊：一面羅馬方盾往前猛推到怪身上再收回，撞到的瞬間迸出一顆衝擊星
const BASH_TIME = 0.28;
class ShieldBashEffect extends TimedEffect {
    constructor(soldier, to) {
        super(soldier.pos, BASH_TIME);
        this.soldier = soldier; this.to = { x: to.x, y: to.y };
    }
    draw(ctx) {
        const s = this.soldier, k = 1 - this.life / this.duration;
        const out = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65;
        const dx = this.to.x - s.pos.x, dy = this.to.y - s.pos.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
        const reach = Math.max(10, d - 6) * out, x = s.pos.x + ux * reach, y = s.pos.y + uy * reach - 2;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(Math.abs(ux) > 0.4 ? 0.75 : 1, 1);
        drawScutum(ctx, 1.05);
        ctx.restore();
        if (k > 0.3 && k < 0.7) {
            const kk = (k - 0.3) / 0.4, r = 6 + 12 * kk;
            ctx.save();
            ctx.globalAlpha = 1 - kk;
            ctx.fillStyle = LEGION_GOLD; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
            const cx = s.pos.x + ux * (d - 2), cy = s.pos.y + uy * (d - 2) - 2;
            ctx.beginPath();
            for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, rr = i % 2 ? r * 0.45 : r; ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
    }
}
// 羅馬方盾（正面）：藍底、金邊、金盾心、上下一道盾脊；以原點為中心，高約 22 × s
function drawScutum(ctx, s) {
    ctx.save();
    ctx.scale(s, s);
    ctx.lineWidth = 1.8; ctx.strokeStyle = SHAPE_OUTLINE;
    ctx.fillStyle = LEGION_BLUE;
    ctx.beginPath(); ctx.moveTo(-7.5, -11); ctx.quadraticCurveTo(-9.5, 0, -7.5, 11); ctx.lineTo(7.5, 11); ctx.quadraticCurveTo(9.5, 0, 7.5, -11); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-5.8, -9); ctx.quadraticCurveTo(-7.5, 0, -5.8, 9); ctx.lineTo(5.8, 9); ctx.quadraticCurveTo(7.5, 0, 5.8, -9); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, -3.5); ctx.moveTo(0, 3.5); ctx.lineTo(0, 9); ctx.stroke();
    ctx.fillStyle = LEGION_GOLD; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(-3.5, -6, 1.4, 3, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// 擲盾的小圓盾（正面）：藍底、一圈鋼邊、四根金鉚釘、金色凸起的盾心；以原點為中心、半徑 r
function drawBuckler(ctx, r) {
    ctx.save();
    ctx.lineWidth = Math.max(1.6, r * 0.15); ctx.strokeStyle = SHAPE_OUTLINE;
    ctx.fillStyle = STEEL_LIGHT;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = LEGION_BLUE; ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = LEGION_GOLD;
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.87, Math.sin(a) * r * 0.87, r * 0.09, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.35, r * 0.12, r * 0.24, Math.PI / 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// 格擋、反射：盾兵身前猛地亮出一面方盾、盾面一道閃光，鋼色火星往外噴
const BLOCK_TIME = 0.35;
class BlockFlashEffect extends TimedEffect {
    constructor(soldier) {
        super(soldier.pos, BLOCK_TIME);
        this.soldier = soldier;
        spawnParticles(soldier.pos.x, soldier.pos.y - 4, STEEL_LIGHT, 7, 110, 0.3, 2);
    }
    draw(ctx) {
        const s = this.soldier, k = 1 - this.life / this.duration;
        const pop = k < 0.25 ? 0.7 + 0.6 * (k / 0.25) : 1.3 - 0.3 * Math.min(1, (k - 0.25) / 0.3);
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        ctx.translate(s.pos.x + s.facingDirection * 8, s.pos.y - 4);
        drawScutum(ctx, pop);
        // 盾面斜斜一道閃光
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.5 * pop; ctx.lineCap = 'round';
        const sweep = -12 + 24 * Math.min(1, k * 2.5);
        ctx.beginPath(); ctx.moveTo(sweep * pop - 5, -9 * pop); ctx.lineTo(sweep * pop + 5, 9 * pop); ctx.stroke();
        ctx.restore();
    }
}
// 護主：一道鋼色殘影從盾兵那裡劃到戰士面前（擋的方向朝打來的那隻），盾牌在那裡猛地放大、一圈金光、迸出火星
class GuardEffect extends TimedEffect {
    constructor(s, p, src) {
        const w = warState(), a = src && src.pos ? Math.atan2(src.pos.y - p.pos.y, src.pos.x - p.pos.x) : Math.atan2(w.fy, w.fx);
        const at = { x: p.pos.x + Math.cos(a) * GUARD_FX.off, y: p.pos.y - 4 + Math.sin(a) * GUARD_FX.off };
        super(at, GUARD_FX.time);
        this.from = { x: s.pos.x, y: s.pos.y - 4 };
        spawnParticles(at.x, at.y, LEGION_GOLD, 8, 130, 0.3, 2.5);
        spawnParticles(at.x, at.y, STEEL_LIGHT, 6, 100, 0.25, 2);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.lineCap = 'round';
        if (k < GUARD_FX.streak) {
            ctx.globalAlpha = 1 - k / GUARD_FX.streak;
            ctx.beginPath(); ctx.moveTo(this.from.x, this.from.y); ctx.lineTo(x, y);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 7; ctx.stroke();
            ctx.strokeStyle = STEEL_MID; ctx.lineWidth = 4; ctx.stroke();
            ctx.strokeStyle = STEEL_LIGHT; ctx.lineWidth = 1.5; ctx.stroke();
        }
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.beginPath(); ctx.arc(x, y, 8 + 18 * k, 0, Math.PI * 2);
        ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 3 * (1 - k) + 1; ctx.stroke();
        ctx.translate(x, y);
        drawScutum(ctx, k < 0.2 ? 0.6 + 3 * k : 1.2 - 0.2 * Math.min(1, (k - 0.2) / 0.3));
        ctx.restore();
    }
}
// 鷹旗撐住士兵：一道金光從鷹旗頂端射到那個士兵身上，士兵腳下一圈金色羽毛往外散
class AquilaSaveEffect extends TimedEffect {
    constructor(soldier) {
        super(soldier.pos, 0.5);
        this.soldier = soldier;
        spawnParticles(soldier.pos.x, soldier.pos.y, LEGION_GOLD, 14, 90, 0.6, 3);
    }
    draw(ctx) {
        const p = gameState.player, s = this.soldier, k = 1 - this.life / this.duration;
        if (!p) return;
        const sx = p.pos.x - p.facingDirection * 12, sy = p.pos.y - p.imageHeight * 0.5 - 24;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = LEGION_GOLD; ctx.lineWidth = 4 * (1 - k) + 1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(s.pos.x, s.pos.y - 6); ctx.stroke();
        ctx.drawImage(getGlowSprite(LEGION_GOLD), s.pos.x - 22, s.pos.y - 26, 44, 44);
        ctx.restore();
    }
}
class RageSparkEffect extends TimedEffect {
    constructor(from) { super({ x: from.x, y: from.y }, 0.3); this.from = { x: from.x, y: from.y }; }
    draw(ctx) {
        const p = gameState.player;
        if (!p) return;
        const k = 1 - this.life / this.duration, e = k * k;
        const x = this.from.x + (p.pos.x - this.from.x) * e, y = this.from.y + (p.pos.y - this.from.y) * e - Math.sin(k * Math.PI) * 14;
        ctx.save();
        ctx.globalAlpha = 0.9;
        ctx.drawImage(getGlowSprite(CHARGE_ORANGE), x - 12, y - 12, 24, 24);
        ctx.fillStyle = '#FFE0B2';
        ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
// 一排標槍：沿拋物線飛出（地上的影子跟著走、槍頭跟著弧線轉）→ 落地揚起塵土 → 插在地上一會兒再淡掉
const JAVELIN_ARC = 30, JAVELIN_STUCK = 0.7, CHARGE_DUST = '#A1887F', CHARGE_DUST_CHANCE = 0.35;
const JAVELIN_SHADOW = 'rgba(0, 0, 0, 0.3)', JAVELIN_DUST = '#BCAAA4';
class JavelinEffect extends TimedEffect {
    constructor(starts, fx, fy, length, flight) {
        super(starts[0], flight + JAVELIN_STUCK);
        this.starts = starts; this.fx = fx; this.fy = fy; this.length = length; this.flight = flight; this.landed = false;
    }
    update(dt) {
        super.update(dt);
        if (this.landed || this.duration - this.life < this.flight) return;
        this.landed = true;
        for (const s of this.starts) spawnParticles(s.x + this.fx * this.length, s.y + this.fy * this.length, JAVELIN_DUST, 4, 60, 0.45, 3);
        addShake(3);
    }
    draw(ctx) {
        const t = this.duration - this.life, k = Math.min(1, t / this.flight);
        const ang = Math.atan2(this.fy, this.fx);
        // 弧線的切線：上升時槍頭朝上、落下時朝下
        const lift = Math.cos(k * Math.PI) * JAVELIN_ARC * Math.PI / this.length;
        const tilt = Math.atan2(this.fy - lift, this.fx);
        ctx.globalAlpha = this.landed ? Math.min(1, this.life / (JAVELIN_STUCK * 0.5)) : 1;
        for (const s of this.starts) {
            const gx = s.x + this.fx * this.length * k, gy = s.y + this.fy * this.length * k;
            if (!this.landed) {
                ctx.fillStyle = JAVELIN_SHADOW;
                ctx.beginPath(); ctx.ellipse(gx, gy + 4, 9, 3, ang, 0, Math.PI * 2); ctx.fill();
            }
            drawShaped('javelin', gx, gy - Math.sin(k * Math.PI) * JAVELIN_ARC - (this.landed ? 6 : 0), this.landed ? Math.atan2(this.fy + 0.9, this.fx) : tilt, 0);
        }
        ctx.globalAlpha = 1;
    }
}
