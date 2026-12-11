// 精靈弓箭手 · 風行者（規劃見 docs/characters.md 第 7 節）
// 天生的弓：射程全職業最遠；移動中射速加快，移動中射的箭換成青色（風行的卡都只看這種箭）。停下來超過一下下，射速就掉回原本。
// 四派各綁一種走法：風行一直跑、陷阱停一下再跑開、月光帶著月光圈慢慢走、森林之友帶夥伴。
// 不做「朝身後射才算」（回頭射）：要背對怪、箭往身後飛才算，打首領時自然會繞圈、射的是側面，玩家做不到也看不出為什麼（一場首領戰 160 支箭只有 11 支算）
// 典故：帕提亞騎射手的「回馬射」；英格蘭長弓手在阿金庫爾以箭雨壓制騎士衝鋒。

import { CLASSES } from './registry.js';
import { gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { ambientEffectCap, spawnFloatText, spawnParticles } from './fx.js';
import { monsterGrid, touchesBand } from './spatial.js';
import { camera, drawImageAt, inView, spriteCache, view } from './view.js';
import { distanceSq, leadPoint, randomInRange } from './util.js';
import { CONFIG, stageOf } from './config.js';
import { updateUI } from './hud.js';
import { FALL_SHOT, FallingShotEffect, afterDelay, ringReach } from './skills.js';
import { BossMonster } from './bosses.js';
import { segmentDistSq } from './monsters.js';
import { BOLT_STYLES, SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped } from './projectiles.js';
import { SummonUnit, summonSearchRadius } from './units.js';
import { onSummonDeath } from './corpse.js';
import { WORLD_FX_RING_EASE, addWorldFx } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, getMoveVector, getVisualEffectFromPool, images } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, schoolLearned, secText, stepUp } from './blessings.js';
import { META_SUMMON_HP, classMeta, heroStrike, stats } from './meta.js';
import { SlashEffect, TimedEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';

const ELF = {
    baseHealth: 70,
    moveSpeed: 100,
    // 弓：射程內最近的怪；站著不動時每 interval 秒一箭，移動中射速 ×movingRate；停下來 keepMoving 秒內還算在移動。
    // 不跟著波數長：變強靠各派卡片的效果疊起來。
    // 站著射的箭不能太痛：22 時專心陷阱局外點滿 9/10 → 3/10（怪還沒走到夾子就被射倒，夾子的回春藤也跟著不觸發）
    bow: { range: 250, interval: 0.75, damage: 15, speed: 560, movingRate: 1.6, keepMoving: 0.6 },
    // 箭雨（風行的招式卡）：duration 秒內每 tick 秒對畫面上 perTick 隻怪降下一箭
    rain: { cooldown: 26, duration: 5, tick: 0.2, perTick: 8, damage: 24 },
};

OPTIONAL_ART.elf_archer = 'elf_archer.webp';
OPTIONAL_ART.spirit_fox = 'spirit_fox.webp';
OPTIONAL_ART.hawk = 'hawk.webp';
OPTIONAL_ART.deer = 'deer.webp';
OPTIONAL_ART.white_stag = 'white_stag.webp';

const COMPANION_COMMON = {
    targetSearchRadius: 220, returnDistance: 50, avoidanceRadius: 14, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 30, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
};
CONFIG.companion = { ...COMPANION_COMMON, type: 'Companion', imageName: 'spirit_fox', color: '#FFCC80', radius: 12, imgScaleMultiplier: 3.6,
    baseHealth: 160, baseAttack: 30, attackRange: 26, attackSpeed: 1.2, moveSpeed: 140, upgradeBonus: 0.27,
};
// 鷹：從高空俯衝，攻擊距離長、出手慢但很痛
CONFIG.hawk = { ...CONFIG.companion, imageName: 'hawk', color: '#A1887F', radius: 11, imgScaleMultiplier: 3.8,
    baseHealth: 110, baseAttack: 64, attackRange: 70, attackSpeed: 0.6, moveSpeed: 170, flying: true };

// 傳說「破風箭」：移動中射中的怪被推開的速度；「不歸之箭」：打倒怪時彈幾次
const NO_RETURN_CHAINS = 3;
// 截彈箭（風行傳說）：移動中每秒射掉 perSec 顆飛向你的子彈 —— 挑 near～range 之間、方向對著你（夾角餘弦 aim 以上）最近的那顆，
// 一支青箭 shot 秒飛到、子彈碎掉（交叉兩道青色刀光）。不做成「普通的箭剛好撞到子彈」：箭是射向怪的，量過 15 顆子彈只撞掉 2 顆
const INTERCEPT = { perSec: 2, range: 170, near: 45, aim: 0.8, shot: 0.12, cut: 10, arc: 2.2, life: 0.25, color: '#80DEEA' };
// 活夾（陷阱傳說）：還沒夾到東西的捕獸夾每 retarget 秒找一次 seek 以內最近的地面怪、每秒爬 speed；
// 腳每爬 stride 換一步（兩格貼圖輪流），貼圖是捕獸夾的 sprite 倍大（裝得下兩側的腳）
const CRAWL_TRAP = { seek: 170, speed: 95, retarget: 0.3, stride: 7, sprite: 1.35 };
// 火藥夾（陷阱傳說）：鐵顎放開那一刻底板裡的火藥炸開，radius 以內每隻挨 damage；火光 flash 秒
const POWDER_TRAP = { radius: 62, damage: 120, flash: 0.3, color: '#FFB300', core: '#FFF59D', spark: '#FFE082', smoke: '#9E9E9E' };
// 月晶（月光傳說）：月光矛打倒的怪在原地長出一叢月晶，grow 秒後碎開、往四周射 spears 支月光矛（矛再打倒的又結晶）
const MOON_CRYSTAL = { grow: 0.45, spears: 3, size: 26 };
// 月蝕（月光傳說）：每 every 秒月蝕 time 秒，畫面上每隻怪每 MOON.tick 秒挨一次月光灼燒；圈外的地面暗下來，fade 秒淡入淡出
const ECLIPSE = { every: 15, time: 3, fade: 0.35, shade: 'rgba(20,12,44,0.5)', corona: '#FFFFFF', mote: 0.3 };
// 同仇（森林之友傳說）：你被打中時，夥伴花 time 秒撲到打你的怪面前（跳起 hop 高），落地就咬
const POUNCE = { time: 0.3, hop: 26, trail: '#FFE082' };
// 巨狐（森林之友傳說）：一隻靈狐畫成 scale 倍、身體 body 倍，每口咬下 bite 以內所有的怪；咬合特效 biteTime 秒
const GIANT_FOX = { scale: 2.2, body: 1.6, bite: 52, biteTime: 0.35, gum: '#B2EBF2', teeth: 7 };
// 群鷹（森林之友傳說）：每隻鷹身邊繞著 n 隻小鷹（鷹擊、落羽也帶）（size 倍大、繞 orbit、每秒轉 spin 弧度）；鷹抓一下，小鷹各撲一隻（花 dive 秒，share 的鷹的攻擊），back 秒後飛回來
const HAWK_FLOCK = { n: 2, size: 0.45, orbit: 22, lift: 12, spin: 2.4, dive: 0.2, back: 0.35, share: 0.5, spread: 70 };
// 龍捲箭（風行傳說）：移動中每 every 秒朝最近的怪射出一道龍捲，活 life 秒。龍捲追著目標走（轉向每秒 turn 弧度；目標倒了換龍捲 retarget 內最近的），
// 地上那一圈 r 就是打得到的範圍（身體碰到圈就算，跟其他畫出來的圈同一個判準）：圈裡的怪每 tick 秒挨基本箭傷 × share；小怪被捲到離中心 orbit 倍 r 的那圈（每秒拉近差距的 pull 倍）、
// 繞著中心轉（每秒 whirl 格）、跟著龍捲走，首領不吃捲、照樣挨割。捲到一圈上而不是中心一點：疊成一點的話看起來像只捲了一隻
// 其餘是畫法：漏斗高 height、分 rings 層、頂端寬 top 倍 r、左右擺 sway、轉速 spin；碎屑 bits 塊
const COMP_HEAL_TEXT_EVERY = 5;
const TORNADO = { every: 3, life: 2.5, speed: 150, turn: 4, r: 34, tick: 0.25, share: 1, pull: 6, orbit: 0.7, whirl: 160, retarget: 200, height: 78, rings: 8, top: 1.15, sway: 5, spin: 9, bits: 6, fadeIn: 0.2, fadeOut: 0.3 };
const TORNADO_LIGHT = '#E0F7FA', TORNADO_MID = '#80DEEA', TORNADO_DEEP = '#26A69A', TORNADO_EDGE = '#00525B', TORNADO_DUST = '#8D7B68', TORNADO_BIT = '#6D4C41', TORNADO_SHAFT = '#A1887F', TORNADO_HEAD = '#CFD8DC';
// 畫法：底部腰寬 waist、每層寬窄起伏 wobble、橢圓扁度 flat；地上塵煙 puffs 團（半徑 puff）；螺旋風絲 strands 條、繞 twist 弧度、分 strandSteps 段；頂端甩出 flares 縷、長 flare
// 漏斗：每層寬窄起伏的快慢 wobRate、層與層差 wobPhase；整條左右扭的快慢 swayRate、沿高度的波數 swayWave、底部也扭的比例 swayBase；由窄到寬的曲線 taper；
// 地上虛線圈：線段 dash、空隙 gap、轉速 dashSpeed；芯的箭翻轉快慢 coreSpin、箭尾在龍捲高度的幾成 coreTop
const TORNADO_FX = { waist: 6, wobble: 0.14, flat: 0.28, puffs: 5, puff: 7, strands: 3, twist: 9, strandSteps: 28, flares: 3, flare: 14,
    wobRate: 0.45, wobPhase: 1.7, swayRate: 0.35, swayWave: 3, swayBase: 0.3, taper: 0.85, dash: 7, gap: 6, dashSpeed: 4, coreSpin: 0.6, coreTop: 0.72,
    puffSpin: 0.5, puffRx: 0.75, puffRy: 0.45, coreMinW: 0.35, strandR: 0.92, flareSpin: 0.7 };
// 塵煙繞圈的快慢 puffSpin、繞的橢圓是 r 的 puffRx × puffRy 倍；芯的箭翻到側面時最窄 coreMinW 倍；風絲貼在漏斗半徑的 strandR 倍；頂端風縷繞的快慢 flareSpin
// 各層的不透明度（A）與線寬（W）：地上塵土 dust、虛線圈 ring、塵煙 puff；漏斗填色 funnel、兩側描邊 edge、頂端開口 mouth；
// 風絲轉到前面 front／後面 back；頂端風縷 flare；碎屑繞的快慢 bitSpin、離漏斗邊 bitOut 倍、大小 bitW×bitH、描邊 bitLine；
// 芯那支箭：箭桿描邊 shaftOutline、箭桿 shaftW、箭頭描邊 headLine
const TORNADO_LOOK = { dustA: 0.22, ringA: 0.75, ringW: 2, puffA: 0.4, funnelA: 0.4, edgeA: 0.9, edgeW: 2.5, mouthA: 0.55, mouthW: 2.2,
    frontA: 0.95, frontW: 2.6, backA: 0.35, backW: 1.8, flareA: 0.8, flareW: 2.2, bitSpin: 0.8, bitOut: 1.08, bitW: 5, bitH: 3.6, bitLine: 1.2,
    shaftOutline: 5, shaftW: 2.5, headLine: 1.8 };
// 獵人之網：網住幾秒、網多大；連環爆破：彈到多遠的怪
const NET_TIME = 2, NET_RADIUS = 70, CHAIN_TRAP_RADIUS = 110;
// 狐火：傷害是靈狐攻擊的幾成、飛多快、找多遠的怪、爆炸範圍、飛多久沒碰到就散掉；場上最多幾團
const FOXFIRE_SHARE = 0.6, FOXFIRE_SPEED = 230, FOXFIRE_SEEK = 170, FOXFIRE_RADIUS = 32, FOXFIRE_LIFE = 1.4, FOXFIRE_MAX = 30;
// 雙流派：誘敵深入（每幾秒最多留一個小捕獸夾、多大）、月下陷阱（陷阱在月光圈裡觸發時往四周射幾支月光矛）
const LURE_TRAP_EVERY = 0.8, LURE_TRAP_SCALE = 0.7, MOON_TRAP_SPEARS = 6;
// 雙流派「鷹隨風」：你跑著射中怪時，離牠最近的一隻鷹順著風衝到牠身上抓一下（每隻鷹每 every 秒一次）；
// 衝過去那一下畫一道 time 秒的風（殘影在 ghosts 的位置）。換掉「鷹眼標記」（鷹抓過的怪挨箭 ×2：倍率卡）
const HAWK_WIND = { every: 2, time: 0.32, ghosts: [0.3, 0.62], ghostAlpha: 0.65, color: '#B2EBF2', edge: '#4DD0E1' };
// 鹿鳴：每幾秒一群鹿踏過（第一張幾隻、每張多幾隻）；鷹擊：鷹撞到的小怪暈幾秒（每張多幾秒）
const DEER_CALL = { every: 15, deer: 4, per: 2 };
const HAWK_DIVE = { time: 0.5, per: 0.15 };
// 落羽（卡）：鷹每抓一下，抖出 count 根羽毛（每張多 per 根），射向被抓那隻身邊 reach 內其他的怪（怪不夠就輪著射），
// 每根打鷹一爪的 share 倍。換掉「疾奔」（夥伴速度 +%）
const FEATHER = { count: 2, per: 1, reach: 160, share: 0.5, speed: 420, turn: 9, spread: 0.9, life: 0.9, size: 24, hit: 10 };
function featherCount() { return FEATHER.count + Math.max(0, bl('hawkFeather') - 1) * FEATHER.per; }

// ---------- 四個流派：每派幾種、幾張照 blessings.js 的 SCHOOL_KINDS / SCHOOL_SLOTS / SCHOOL_RARES / SCHOOL_LEGENDS。圖示名稱 = 祝福 id（icons.js） ----------
// 每派綁一種走法，成長只在照那派走法時生效（見 docs/characters.md 第 7 節）：
// 風行＝一直跑（只有跑著射的青箭會長）；陷阱＝停一下、再跑開（每停下來一次佈一次）；月光＝帶著月光圈慢慢走（圈以你一半的走速跟在後面，跑太快就出圈、沒傷害）；森林之友＝靈狐、鷹、鹿群幫你打
Object.assign(SCHOOLS, {
    windrunner: { name: '風行', icon: 'windrunner', color: '#80DEEA' },
    trapper: { name: '陷阱', icon: 'trapper', color: '#FFCC80' },
    moonlight: { name: '月光', icon: 'moonlight', color: '#E1F5FE' },
    wildfriends: { name: '森林之友', img: 'spirit_fox.webp', color: '#FFE082' },
});

// ---- 風行 ----
// 回旋箭：移動中每跑 stride 格，朝最近的怪射出一支回旋箭：沿一個淚滴形的圈飛出去 out 格（每多一張 +outPer）、側偏 bend 倍、time 秒後回到主角手上，
// 去程、回程各打一次碰到的怪（hitR 是箭身半徑，碰到怪的身體就算），每次挨基本箭傷 × share。比例固定、升級只加飛多遠（balance.md 第 4 條）。
// 用跑的距離觸發不用射幾箭：疾風箭已經是數箭數；跑多遠是風行本來就在做的事
// 畫法：飛一趟翻 spin 圈、後面拖 trail 格長的風帶
const BOOMER = { stride: 150, out: 170, outPer: 40, bend: 0.45, time: 1.3, share: 1.2, hitR: 16, spin: 3, trail: 16 };
// 箭身外面那團羽毛色的光：直徑 BOOMER_GLOW、不透明度 BOOMER_GLOW_ALPHA
const BOOMER_SHAFT = '#8D6E63', BOOMER_FEATHER = '#AED581', BOOMER_TRAIL = '#DCEDC8', BOOMER_TRAIL_EDGE = '#558B2F', BOOMER_SCALE = 2.1, BOOMER_GLOW = 56, BOOMER_GLOW_ALPHA = 0.7;
// 風帶：越靠近箭越不透明（最多 alpha）、越粗（描邊 edge0→edge0+edge1、裡面 core0→core0+core1）
const BOOMER_TRAIL_FX = { alpha: 0.85, edge0: 3, edge1: 8, core0: 1.2, core1: 4.5 };
function boomerOut() { return BOOMER.out + BOOMER.outPer * Math.max(0, bl('boomerArrow') - 1); }
// 風痕（卡）：你移動時每 drop 秒在腳下留一個風點，風點撐 time 秒（每多一張多 per 秒）；
// 每 tick 秒，碰到風痕（任一風點 hit 內）的怪被割一下（弓的基本傷害 × share，一隻一次）。換掉「風勁」（移動中射的箭傷害 +%）
const WIND_TRAIL = { time: 1.5, per: 0.5, drop: 0.08, hit: 18, tick: 0.5, share: 0.6, color: '#B2EBF2', edge: '#4DD0E1' };
function windTrailTime() { return WIND_TRAIL.time + Math.max(0, bl('windTrail') - 1) * WIND_TRAIL.per; }
// 腳底抹油：移動中射的箭打倒怪時移速加成撐幾秒
// 連珠箭：多射的箭從主角兩側錯開 spread 出手，同一隻怪連中好幾支時看得出是好幾支
const MULTI_SHOT = { spread: 7 };
// 疾風箭：移動中每射 every 支箭，下一支是疾風箭（大支青箭），打中第一隻時炸開一圈風刃，圈裡（連那一隻）每隻挨這支箭 burstShare 倍的傷害；
// 圈半徑 burstR，每多一張 +burstPer。比例固定、升級只加範圍（balance.md 第 4 條：炸開連目標一起打的卡不隨張數加傷害）。
// 數箭數觸發：被圍住時一圈風刃反而打得最多。不做「一直跑不停才疊」（追風）：一停下來或被圍住就散掉，最需要火力的時候發揮不出來
const WIND_ARROW = { every: 2, burstR: 60, burstPer: 15, burstShare: 1.5, color: '#4DD0E1', blades: 3, bladeArc: 2.2, bladeW: 7, life: 0.35, ringFrom: 0.2, pipR: 2.6, pipGap: 8 };
function windBurstR() { return WIND_ARROW.burstR + WIND_ARROW.burstPer * Math.max(0, bl('windArrow') - 1); }
// 雷箭：移動中射的箭打中時跳到 chainR 內 chains 隻（每張多跳 1 隻），打 share 的傷害。
// 原本是火、冰、雷輪流的「元素箭」：一張三個效果、升級三個數字一起長（docs/balance.md 第七節），火的傷害風勁已經在做，只留雷
const THUNDER_ARROW = { chains: 1, chainR: 90, share: 0.5, color: '#FFF176' };
// 旁邊沒有別隻時劈回目標身上的那道雷：從目標圖的頭頂再往上 up 格、往旁偏 dx 格的地方劈下來，折 segs 段、每段左右亂偏 jag 格，
// 分出 forks 條短岔（長度是整道雷的 forkLen，折點在往旁 forkBendX、往下 forkBendY 成處，線寬是主幹的 forkW）；留 time 秒，
// 打中的地方炸 sparks 道電光（從 sparkIn 倍半徑畫到外緣，外緣從 spark × sparkFrom 長到 spark × (sparkFrom + sparkGrow)）
const THUNDER_DROP = { up: 60, dx: 14, segs: 7, jag: 9, forks: 2, forkLen: 0.35, forkBendX: 0.6, forkBendY: 0.5, forkW: 0.6, time: 0.28,
    spark: 18, sparks: 6, sparkIn: 0.4, sparkFrom: 0.8, sparkGrow: 0.6, sparkW: 2.5, glow: 56, outline: 9, body: 5, core: 2 };
const THUNDER_EDGE = '#3E2723', THUNDER_CORE = '#FFFDE7';
// 跳雷（從打中的那隻跳到旁邊那隻）：同劈回的畫法縮小一號 —— 折成 segs 段（中間的折點往兩旁偏 jag 以內）、一條 forkLen 長的短岔，
// 短岔先往旁邊折（折點在 forkBend 處），岔尖往前 forkAhead、往旁 1 倍；
// 兩頭各一團 glow 大的黃光，被跳到的那隻身上炸 sparks 道電光（外緣從 spark × sparkFrom 長到 spark × (sparkFrom + sparkGrow)）；留 time 秒
const THUNDER_ZAP = { segs: 5, jag: 7, forkLen: 0.3, forkBend: 0.5, forkAhead: 0.5, forkW: 0.6, time: 0.2, glow: 30, outline: 6, body: 3.2, core: 1.3,
    spark: 11, sparks: 4, sparkIn: 0.35, sparkFrom: 1, sparkGrow: 0.5, sparkW: 2 };
// 一道雷：深色描邊、黃色電身、白芯，岔的線寬是主幹的 forkW 倍（劈回、跳雷共用）
function strokeBolt(ctx, pts, forks, D) {
    const line = q => { ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < q.length; i++) ctx.lineTo(q[i].x, q[i].y); ctx.stroke(); };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [col, w] of [[THUNDER_EDGE, D.outline], [THUNDER_ARROW.color, D.body], [THUNDER_CORE, D.core]]) {
        ctx.strokeStyle = col; ctx.lineWidth = w; line(pts);
        ctx.lineWidth = w * D.forkW; for (const f of forks) line(f);
    }
}
// 打中的地方往外散的電光：sparks 道，從 r × sparkIn 畫到 r
function strokeSparks(ctx, at, r, D, phase) {
    ctx.strokeStyle = THUNDER_ARROW.color; ctx.lineWidth = D.sparkW;
    for (let i = 0; i < D.sparks; i++) {
        const ang = i * Math.PI * 2 / D.sparks + phase;
        ctx.beginPath(); ctx.moveTo(at.x + Math.cos(ang) * r * D.sparkIn, at.y + Math.sin(ang) * r * D.sparkIn); ctx.lineTo(at.x + Math.cos(ang) * r, at.y + Math.sin(ang) * r); ctx.stroke();
    }
}

// ---- 陷阱：每「停下來一次」佈一次。站著不動不會一直佈：走了 rearm 以上、再停 settle 秒才算停下來一次 ----
const TRAP_STOP = { settle: 0.25, rearm: 60 };
// 捕獸夾（招式卡）：放在腳下，怪踩到（trigger 內）就夾住：挨 damage、定住 hold 秒（首領的緩速抗性照常算）。
// life 秒沒人踩就收掉（最後 fade 秒變淡）。好幾個一起放時散開（不然疊成一個看不出來）
const BEAR_TRAP = { trigger: 20, damage: 100, hold: 2, life: 25, fade: 2, size: 34, spread: 22 };
// 鐵蒺藜（卡）：捕獸夾夾住時往四周撒 count 顆（每張多 per 顆），落在 spread 範圍裡、飛 fly 秒；
// 每顆撐 life 秒，第一隻踩到的怪（trigger 內）被扎一下（捕獸夾傷害 × share），扎完就沒了。換掉「機關」（陷阱傷害 +%）。
// 鐵蒺藜太小，不算「陷阱觸發一次」（月下陷阱不跟著射）
const CALTROP = { steps: [3, 6, 9, 12, 15, 18], share: 0.4, life: 8, fade: 1, size: 18, trigger: 8, fly: 0.3, arc: 22, spread: [28, 58] };
function caltropCount() { return blessVal('caltrop'); }
// 爆裂松果：往射程內怪最擠的地方丟（有首領就丟首領），每張多丟一顆；飛 flight 秒落地炸開 radius。好幾顆時在落點附近散開 spread
const PINECONE = { damage: 70, radius: 55, flight: 0.5, arc: 70, spread: 30, crowd: 50 };
// 荊棘叢：每次停下來佈陷阱時腳下長一叢，半徑 radius（每張多 radiusPer）、撐 life 秒；叢裡的小怪慢 slow，每 tick 秒扎 damage。
// 不要求站滿幾秒才長：怪海裡站不住 1.5 秒，四張荊棘只佔傷害 0～9%（實測，第 7 條：被圍住的那一刻也要有效）
const THORN = { radius: 60, radiusPer: 11, life: 6, slow: 0.45, tick: 0.5, damage: 20, rise: 0.5 };
// 地穴：停下來時挖在腳下（每 cooldown 秒最多一個）。走進去的小怪掉下去（直接倒），吞 swallow 隻（每張多 swallowPer）就封起來；
// 精英、首領太大掉不下去（直接走過去，不另外給效果：見 docs/balance.md 第七節）；life 秒沒吞滿也塌掉。會飛的不會掉
const PIT = { radius: 24, cooldown: 6, swallow: 1, swallowPer: 2, life: 15, seal: 0.5, sink: 0.45 };
// 窩弓：停下來時在腳下架一把弩（每 cooldown 秒最多一把），撐 life 秒；每 every 秒朝 range 內最近的怪射一輪，一輪幾支看張數（steps 累加），
// 一支 dmg。怪比箭少，同一隻的第二、三支從弩兩側錯開 side 出手、照樣對準牠（單挑首領時數量不縮水）。弩架在 lift 高的三腳架上，射完往後縮 recoil 秒。
// 架在主角左邊 offset（腳下那格是捕獸夾），畫成 scale 倍大
const NEST_BOW = { cooldown: 6, life: 6, every: 0.3, dmg: 20, range: 230, steps: [2, 4, 6, 8, 10, 12], side: 5, lift: 20, recoil: 0.12, offset: 22, scale: 1.25 };

// ---- 月光 ----
// 月光圈：半徑 radius，跟在主角後面漂，速度是主角走速的 follow 倍（精靈是邊走邊打的職業：圈釘在地上的話被貼身只能退出圈外，
// 整段打不出傷害；慢慢跟著就能繞小圈帶著它走）。apart：兩圈（雙月）互相推開的速度。
// 主角站在圈裡：每 tick 秒灼燒圈裡的怪 burn；每 spearEvery 秒往圈外最近的怪射 spears 支貫穿的月光矛（傷害 spear）。
const MOON = { radius: 72, follow: 0.5, apart: 14, tick: 0.25, burn: 8, spearEvery: 1, spears: 2, spear: 18, spearSpeed: 520, spearRange: 340 };
// 回月（卡）：月光矛飛到盡頭折回來（每張多折一次），每一趟重新算打過誰；折返處一彎銀月轉半圈（flash 秒、半徑 size）。
// 換掉「月輝」（月光傷害 +%）
const MOON_RETURN = { per: 1, flash: 0.35, size: 13 };
// 滿月：每 every 秒滿月 time 秒（每張多 timePer），圈大 scale 倍、灼燒 ×mult
const FULL_MOON = { every: 10, time: 3, timePer: 0.55, scale: 1.5 };
// 潮汐：站在圈裡每 every 秒湧出一道浪（每多一張間隔少 everyPer 秒），圈裡每一隻挨 damage、被推到圈外 out 格。
// 推的距離要算到圈外：擊退是疊在怪走路上的（monsters.js 的 knockVel），只推幾十格的話怪邊被推邊往主角走、淨退接近 0，看不出推開。
// 只推不打的話單挑首領是空卡（首領不吃擊退，第 16 條「只有控制的卡要另有作用」）；傷害跟月光矛一樣是月光自己的固定數字
const TIDE = { every: 4, everyPer: 0.375, out: 60, damage: 60, time: 0.5, from: 0.45 };
function tideEvery() { return TIDE.every - TIDE.everyPer * Math.max(0, bl('tide') - 1); }
// 星落：站在圈裡時每秒落幾顆星（星落張數），落在圈裡的怪身上（圈裡沒怪就圈外最近的），炸開 r，月光矛的 mult 倍
const STARFALL = { r: 36, mult: 1.5 };
// 追月（傳說）：月光圈跟得跟你一樣快，等於一直罩著你
const MOON_FOLLOW = 1;

// ---- 四派的第六種卡：旋風步（風行）、絆索（陷阱）、月刃（月光）、掃尾（森林之友） ----
// 旋風步（風行）：跑動中身邊繞著 blades 道風刃，每 tick 秒割一下碰到風刃圈的怪（離你 radius 以內、碰到身體就算），每下弓箭的 share 倍。
// 停下來風就散（風行＝一直跑）；被圍的時候一樣在割，首領追到身邊照樣挨。升級只加圈多大（第 4 條）
// 風行是邊跑邊射的派，這是唯一打貼身怪的卡：被追上、被圍住時才補得上。0.8 倍時專心風行 15→9（拿掉這張 13）：
// 一派 30 張時升級全留在本派，這張佔 5 次升級卻幾乎沒傷害；4 倍是 14/16
const WIND_STEP = { radius: 44, radiusPer: 8, tick: 0.4, share: 4, blades: 3, spin: 6, arc: 1.3, width: 8, fadeIn: 6, color: '#80DEEA', core: '#FFFFFF' };
function windStepR() { return WIND_STEP.radius + WIND_STEP.radiusPer * Math.max(0, bl('windStep') - 1); }
// 絆索（陷阱）：每停下來佈一次陷阱，從這次停的地方各拉一條絆索到前 1 次停的地方（每張多連前 1 次：拿 3 張連到前三次，地上織成一張網；
// 相距 reach 以內才拉得到），留 life 秒。怪跨過絆索就被絆倒 trip 秒（首領免控照樣挨）、挨 damage；同一隻在同一條上 cd 秒才再絆一次。
// 會飛的跨得過。升級只加連幾條（第 4 條）。
// 升級加條數、不加拉多遠：只加距離的話拿滿也是一條繩子，7 種 42 張時佔 6 次升級卻幾乎沒有傷害（damage-source 0～1%，el7d 陷阱 8/16 輸的局常拿滿這張）
const TRIP_WIRE = { links: 1, linksPer: 1, reach: 260, life: 12, fade: 1, tick: 0.1, hitW: 5, damage: 60, trip: 0.6, cd: 1.5, twang: 0.35, sag: 3, lift: 6,
    rope: '#D7CCC8', ropeDark: '#6D4C41', stake: '#8D6E63', stakeTop: '#BCAAA4' };
function wireLinks() { return TRIP_WIRE.links + TRIP_WIRE.linksPer * Math.max(0, bl('tripWire') - 1); }
// 月刃（月光）：站在月光圈裡時，圈邊轉著 blades 把銀色新月刃，刃掃過的怪（離圈心 R 那一圈、碰到身體）挨月光矛的 share 倍；同一隻 cd 秒內只挨一下。
// 怪要走進圈裡得先穿過圈邊；首領走到圈邊一樣被掃。升級只加刃多寬（刃從圈邊往內外各多掃多少；每一下的比例固定，第 4 條）
const MOON_BLADE = { blades: 3, spin: 2.6, arc: 0.8, width: 14, widthPer: 5, share: 1.5, cd: 0.4 };
function moonBladeW() { return MOON_BLADE.width + MOON_BLADE.widthPer * Math.max(0, bl('moonBlade') - 1); }
// 掃尾（森林之友）：靈狐每咬 every 口，甩尾巴掃一圈，身邊 radius 以內的怪都挨這一口（靈狐攻擊的 share 倍）。
// 鷹不算（鷹有落羽、鷹擊）。單挑首領時一樣掃到首領。升級只加掃多大（第 4 條）
// 顏色跟靈狐（spirit_fox.webp）一樣：白毛、青色尾尖
const FOX_TAIL = { every: 3, radius: 40, radiusPer: 8, share: 1, time: 0.32, sweep: 5.4, trail: 1.4, fur: '#F1FBFF', furLight: '#B2EBF2', tip: '#4DD0E1' };
function foxTailR() { return FOX_TAIL.radius + FOX_TAIL.radiusPer * Math.max(0, bl('foxTail') - 1); }
// 風影（風行）：移動中每跑 stride 格，原地留下一道青色的風影，time 秒內照站著的射速朝射程內最近的怪射「移動中的青箭」（吃疾風箭、雷箭這些風行的卡）；
// 每張多 per 秒。風影只會射，怪不理它（第 14 條）。主角一直跑，風影一道道排在身後：被追的時候身後那串風影正好射追兵
const WIND_SHADOW = { stride: 300, time: 1.5, per: 0.75, alpha: 0.45, fade: 0.3, glow: '#80DEEA', rim: '#E0F7FA' };
function windShadowTime() { return WIND_SHADOW.time + WIND_SHADOW.per * Math.max(0, bl('windShadow') - 1); }
// ---- 風行補到 14 種的卡：每張都只在跑著的時候長（風行＝一直跑） ----
// 回馬箭：跑著急轉身（現在的方向跟「剛剛的方向」內積小於 turn，約 110 度）時，朝最近的怪射一扇 steps 支「跑著射的箭」；
// 剛剛的方向每秒往現在的方向追 follow，轉一次要過 rearm 秒才算下一次（左右亂搖不會連發）。
// 箭從身側一字排開（寬 width）出手、各自對準目標：單挑首領時全部射牠，數量不縮水（第 16 條）
const BACK_FAN = { steps: [3, 4, 5, 6, 7, 8], turn: -0.35, follow: 5, rearm: 0.5, width: 44, r: 30, time: 0.3, color: '#80DEEA', edge: '#00838F' };
// 拾箭：跑著射中怪的箭每 every 支有一支插在牠腳邊（life 秒，最後 fade 秒淡掉）；主角碰到（pick 格）就撿起來，朝最近的怪射 steps 支。
// 射程裡沒有怪就先留在地上
const PICK_ARROW = { every: 3, steps: [2, 3, 4, 5, 6, 7], life: 8, fade: 1, pick: 14, size: 32, glow: '#80DEEA', rise: 0.25 };
// 岔箭：跑著射的箭第一次打中怪，從牠身後往前岔出 forks 支短箭（每張多 per 支，散開 spread 弧度，飛 life 秒，傷害 × share）。
// 牠身邊 near 格沒有別隻（單挑首領）就繞回來再打牠一次：只一次、不看張數（第 4、16 條）
const SPLIT_ARROW = { forks: 2, per: 1, spread: 0.55, life: 0.3, share: 0.5, near: 120, scale: 0.7, loop: 24 };
// 鳴鏑：跑著射的箭每 every 支有一支鳴鏑，打中時響一圈（r），圈裡的怪慢 slow、time 秒（每張多 per 秒；首領統一減半）
const WHISTLE = { every: 4, r: 75, slow: 0.5, time: 1.5, per: 0.5, color: '#E0F7FA', edge: '#4DD0E1', ring: 0.45, gap: 0.12 };
// 風箏：跑著時身後飛一只風箏（線長 len，每張多 per），線割過的怪每 tick 秒挨基本箭傷 × share；停下來風箏掉到腳邊、線鬆了不割。
// 線就是判定：畫的那條線（主角手上到風箏）碰到身體就割
const KITE = { len: 90, per: 22, tick: 0.3, share: 0.7, hitW: 6, lag: 4, rise: 2, lift: 26, size: 34, sway: 0.35, ready: 0.6 };
// 疾風環：跑著時每 every 秒（每張快 everyPer 秒）身邊捲起一圈旋風（r），風頭碰到身體才挨基本箭傷 × share、往外推 push 格（首領不吃推）
const GALE_RING = { every: 6, everyPer: 0.5, r: 95, push: 70, share: 1.5, time: 0.4, from: 0.3, gusts: 7, color: '#B2EBF2', edge: '#00838F' };
// 風鈴：跑著射中的怪身上掛一顆風鈴（keep 秒沒再中就掉光），掛滿 full 顆就響：一圈（r，每張多 per）的怪挨基本箭傷 × share、暈 stun 秒。
// 響完重新掛（單挑首領一樣一直響，第 16 條）
const WIND_CHIME = { full: 5, keep: 4, r: 70, per: 12, share: 2, stun: 0.5, time: 0.4, from: 0.2, orbit: 13, size: 11, color: '#E0F7FA', metal: '#B2EBF2' };
// 繞身箭（稀有）：跑著射的箭先繞主角一圈（半徑 r、spin 秒；前 grow 的時間從手上張開到 r）割碰到的怪，再飛向目標
const ORBIT_ARROW = { r: 42, spin: 0.35, grow: 0.25 };
// 長風箭（稀有）：跑著射的箭每 drop 秒在身後留一段風（life 秒），每 tick 秒割一次碰到的怪（每段風對同一隻只割一次），傷害 × share
const STREAK = { drop: 0.06, life: 0.5, tick: 0.1, share: 0.35, hitW: 7, len: 34, color: '#80DEEA', core: '#E0F7FA', levels: 4 };
function forkCount() { return SPLIT_ARROW.forks + SPLIT_ARROW.per * Math.max(0, bl('splitArrow') - 1); }
function whistleTime() { return WHISTLE.time + WHISTLE.per * Math.max(0, bl('whistleArrow') - 1); }
function kiteLen() { return KITE.len + KITE.per * Math.max(0, bl('windKite') - 1); }
function galeEvery() { return GALE_RING.every - GALE_RING.everyPer * Math.max(0, bl('galeRing') - 1); }
function chimeR() { return WIND_CHIME.r + WIND_CHIME.per * Math.max(0, bl('windChime') - 1); }
// 滾木（陷阱）：每次停下來，往射程內怪最擠的地方滾出 1 根滾木（每張多 1 根，扇形散開、相鄰兩根差 fan 弧度），每秒 speed 格、滾 reach 格，
// 碰到的怪（木頭長 len、粗 thick，碰到身體就算）每根各挨一次 damage。會飛的不挨。單挑首領時滾向首領。升級只加根數（第 4 條）
// 升級加根數、不加滾多遠：陷阱的火力都是「每次停下來佈幾個」（松果拿滿 12 顆、鐵蒺藜 18 顆），只加距離的話拿滿也是一根木頭，
// 7 種 42 張時佔 6 次升級卻長不出份量（el7a 專心陷阱 9/16，輸的局都是大波怪海清不完）
const ROLL_LOG = { count: 1, countPer: 1, fan: 0.28, reach: 280, speed: 300, len: 54, thick: 19, damage: 60, fade: 0.25,
    bark: '#6D4C41', barkLight: '#8D6E63', barkDark: '#4E342E', wood: '#D7B98E', ring: '#A1887F' };
function logCount() { return ROLL_LOG.count + ROLL_LOG.countPer * Math.max(0, bl('rollingLog') - 1); }
// ---- 陷阱補到 14 種的卡：每張都是「停下來那一刻」佈下的一種機關，各管一種抓法 ----
// 落石：每次停下來，在腳下附近（spread）懸 1 塊大石（每張多 1 塊，life 秒）；怪走到底下（trigger）就砸下來（fall 秒），
// 砸到一圈（r）的怪挨 damage、暈 stun 秒
const ROCK = { count: 1, per: 1, spread: 34, life: 15, fade: 1, trigger: 22, fall: 0.35, r: 40, damage: 90, stun: 0.8, height: 80, rope: 70, size: 30, slam: 0.6 };
// 彈板：每次停下來在腳下放一塊彈板（life 秒）；怪踩到就背對主角彈飛 dist 格（每張多 per），飛 time 秒，
// 落地時牠挨 damage、落點一圈（splash）的怪各挨 splashDmg。首領不吃控制（stun 回 false）：不飛，只挨落地那一下
const BOARD = { life: 15, fade: 1, trigger: 16, dist: 90, per: 25, time: 0.5, hop: 60, damage: 80, splash: 40, splashDmg: 40, size: 30, flip: 0.3 };
// 蜂窩：每次停下來放一個蜂窩（life 秒），飛出 steps 隻蜂，各找蜂窩 range 內最近的怪去螫（每 cd 秒一下 damage），沒有怪就繞著蜂窩飛
const HIVE = { steps: [3, 4, 5, 6, 7, 8], life: 8, fade: 0.6, range: 150, speed: 230, cd: 0.5, damage: 10, size: 28, bee: 10, retarget: 0.3 };
// 炸蕈：每次停下來在四周（ring）種 steps 朵炸蕈（life 秒）；怪碰到（trigger）就炸出一團孢子（r，cloud 秒），雲裡的怪每 tick 秒挨 damage
const PUFF = { steps: [2, 3, 4, 5, 6, 7], ring: 36, life: 15, fade: 1, trigger: 12, r: 46, cloud: 3, tick: 0.5, damage: 10, size: 18, color: '#DCE775', dark: '#9E9D24' };
// 鋸齒夾：捕獸夾夾著的時候每 tick 秒鋸一下 damage；升級只加夾多久（每張多 per 秒）
const SAW_JAW = { tick: 0.25, damage: 8, per: 0.5, size: 22, spin: 14 };
// 機簧：每次停下來，場上每個還沒觸發的捕獸夾朝 range 內最近的怪各彈出 steps 根木刺（速度 speed、碰到第一隻挨 damage）
// 傷害比松果低很多：捕獸夾留 25 秒，停得勤的話場上十幾個，每個都彈（拿滿 7 張陷阱跑 24 秒，30 時木刺把怪全清掉、其他陷阱沒機會觸發）
const SPRING_SPIKE = { steps: [1, 2, 3, 4, 5, 6], range: 170, speed: 420, damage: 15, hitR: 8, len: 22 };
// 拒馬：每次停下來，在四周（r）朝最近的怪那一側擺一排 steps 座拒馬（相鄰 gap 格，life 秒）；
// 怪碰到拒馬挨 damage、被頂回外面 push 格（同一座對同一隻每 cd 秒一次，首領不吃推）
const STAKE = { steps: [3, 4, 5, 6, 7, 8], r: 46, gap: 22, life: 8, fade: 0.6, hit: 12, damage: 25, push: 40, cd: 0.5, size: 32 };
// 舊路（稀有）：回頭在上一次停的地方也佈一次（光一道虛線連過去 time 秒）
const OLD_PATH = { time: 0.45, color: '#FFCC80' };
function rockCount() { return ROCK.count + ROCK.per * Math.max(0, bl('rockfall') - 1); }
function boardDist() { return BOARD.dist + BOARD.per * Math.max(0, bl('springBoard') - 1); }
function bearHold() { return BEAR_TRAP.hold + SAW_JAW.per * Math.max(0, bl('sawJaw') - 1); }
// 月灼（月光）：被月光灼過、或被月光矛射中的怪身上燒著銀火 time 秒（每張多 per 秒，再被灼一次重算），圈外照樣每 MOON.tick 秒燒 MOON.burn；
// 在圈裡的那幾跳照常是月光在燒（不重複算）。月光矛射過的那一整排、潮汐推出去的、追著你跑出圈的首領都在燒。
// 月光矛也點火：只接圈的灼燒時，那段灼燒只佔月光派傷害 1%（damage-source），這張等於空卡，
// 7 種 42 張時還分走銀輝、回月的升級（el7a 月光輸的 3 局都拿了 4～6 張月灼、銀輝回月只有 1～2 級，同種子轉換前 16/16、後 12/16）
// 畫成怪身上一彎發亮的新月印記＋光暈＋往上飄的火星，不畫火舌：淡藍白的火舌不管怎麼捲，一簇簇尖角看起來都像冰晶
const MOON_SCORCH = { time: 2, per: 1, mark: 7, glow: '#4FC3F7', mote: '#B3E5FC', motes: 5, pulse: 6 };
function scorchTime() { return MOON_SCORCH.time + MOON_SCORCH.per * Math.max(0, bl('moonScorch') - 1); }
// ---- 森林之友補到 14 種的卡：林子裡的動物各幫一種忙（夥伴＝靈狐和鷹，其他動物是卡帶來的） ----
// 刺蝟：每 every 秒從腳邊放出幾隻（steps）刺蝟，各自滾向射程（reach）裡一隻怪，撞上（或滾了 life 秒）就蜷起來炸開一圈刺（r），挨 damage
const HEDGEHOG = { every: 5, steps: [1, 2, 3, 4, 5, 6], reach: 320, speed: 230, life: 2.2, r: 44, damage: 45, quills: 14, size: 22, pop: 0.45 };
// 青蛇：鷹抓過的怪身上纏一條青蛇 life 秒（每張多 per 秒），每 tick 秒咬一口 damage；再被抓就重新算
const GREEN_SNAKE = { life: 3, per: 1, tick: 0.5, damage: 12, size: 26 };
// 穿山甲：每 every 秒（每張快 per 秒）在射程裡怪最擠的地方鑽出來（rise 秒後掀起），一圈（r）的怪挨 damage、暈 stun 秒
const PANGOLIN = { every: 6, per: 0.5, reach: 320, rise: 0.45, r: 52, damage: 45, stun: 0.5, out: 0.6, size: 34 };
// 抓摔：鷹每抓 every 下，把那隻怪抓起來（暈住）沿弧線摔到 toss 格外最擠的怪堆（time 秒、最高 lift），落地一圈（r，每張大 per）挨 damage
const HAWK_SLAM = { every: 4, r: 44, per: 8, toss: 110, time: 0.4, lift: 46, damage: 50 };
// 螢火：停下來時每 gather 秒身邊聚一隻螢火蟲（最多 steps 隻），繞著你飛；一走起來全部飛去撞射程裡的怪，一小圈（r）挨 damage
// gather 0.5 時停一下（不到一秒）只聚得到一隻
const FIREFLY = { steps: [3, 4, 5, 6, 7, 8], gather: 0.2, orbit: 30, spin: 2.2, speed: 300, reach: 300, r: 28, damage: 40, size: 12, life: 1.5, glow: '#DCE775' };
// 小狐：靈狐每咬 every 口生出一隻小狐，留 life 秒（每張多 per 秒），跑去咬附近（seek 格）的怪，每 cd 秒一口 damage
const FOX_CUBS = { every: 5, life: 6, per: 1, seek: 200, speed: 210, cd: 0.6, damage: 18, bite: 6, scale: 0.5, fade: 0.5 };
// 蟾蜍：蹲在主角身邊（sitX、sitY），每 every 秒（每張快 per 秒）朝射程（reach）裡最近的怪吐舌頭（tongue 秒來回），
// 舌頭黏到的怪挨 damage、慢 slow 秒
const TOAD = { every: 3.5, per: 0.5, reach: 170, tongue: 0.28, damage: 30, slow: 0.5, slowTime: 2, sitX: -32, sitY: 14, follow: 6, size: 36, tip: '#FFCC80' };
// 白鹿（稀有）：一頭白鹿繞著主角（半徑 r）跑，碰到（hit）的怪每 cd 秒挨 damage、被頂開 push 格（首領不吃擊退）
// 畫：寬 width 格的白鹿圖，一步 gait 秒、跳高 hop（圖是躍起的姿勢，跟著步伐上下彈）
const STAG = { r: 74, spin: 1.5, hit: 22, damage: 40, push: 90, cd: 0.6, width: 54, gait: 0.36, hop: 6 };
// 獵號（稀有）：你射中的怪成為獵物 keep 秒（射中別隻就換），夥伴只要在找怪的範圍裡就撲向牠
const PREY = { keep: 4, size: 18, ring: 0.9 };
function snakeLife() { return GREEN_SNAKE.life + GREEN_SNAKE.per * Math.max(0, bl('greenSnake') - 1); }
function pangolinEvery() { return PANGOLIN.every - PANGOLIN.per * Math.max(0, bl('pangolin') - 1); }
function slamR() { return HAWK_SLAM.r + HAWK_SLAM.per * Math.max(0, bl('hawkSlam') - 1); }
function cubLife() { return FOX_CUBS.life + FOX_CUBS.per * Math.max(0, bl('foxCubs') - 1); }
function toadEvery() { return TOAD.every - TOAD.per * Math.max(0, bl('toad') - 1); }
// ---- 月光補到 14 種的卡：每張都要站在月光圈裡（月光＝帶著圈慢慢走），各給圈一種新的打法 ----
// 玉兔：住在第一圈月光裡的玉兔；你站在圈裡時，每 every 秒（每張快 per 秒）跳（hop 秒、跳高 lift）到圈裡最近的怪旁邊搗一下，
// 一圈（r）的怪挨 damage。沒有事做時跳回圈心
// 沒事做時蹲在圈心右下（homeX、homeY）：月光圈跟著主角走，蹲在正中間會被主角擋住
const RABBIT = { every: 2, per: 0.25, hop: 0.3, lift: 18, r: 34, damage: 40, size: 36, pound: 0.25, homeX: 30, homeY: 16 };
// 弦月：站在圈裡時每 every 秒（每張快 per 秒），從圈心朝最近的怪甩出一彎新月（每秒 speed 格、飛 reach 格），碰到的怪（r）各挨一次 damage
const CRESCENT = { every: 6, per: 0.5, speed: 320, reach: 300, r: 30, damage: 54, size: 56 };
// 星座：站在圈裡時每 every 秒（每張快 per 秒）在圈裡一隻怪身上點一顆星（圈裡沒有就點射程裡最近的；只有一隻就三顆都點牠），
// 亮滿 n 顆連成星座：每顆星那隻挨 damage，三條連線碰到的怪各挨 lineDmg
const CONSTEL = { every: 1.2, per: 0.12, n: 3, damage: 50, lineDmg: 30, lineW: 6, link: 0.5, size: 16, keep: 5 };
// 歸月：在圈外待過 rearm 秒以上、再走回圈裡的那一刻，從主角身上往四周射 steps 支月光矛
const MOON_ENTRY = { steps: [6, 8, 10, 12, 14, 16], rearm: 0.6 };
// 月紗：飛進月光圈的子彈速度 × slow（每張再慢 per）；射程照算飛過的距離，所以只是飛得慢、不會飛得比較遠
const GAUZE = { slow: 0.5, per: 0.05, veil: 13 };
// 月蛾：月光矛每打中 every 下，從那隻怪身上飛出一隻月蛾，繞著最近的月光圈圈邊飛 life 秒（每張多 per 秒），碰到的怪（hit）每 cd 秒挨 damage
const MOTH = { every: 5, life: 6, per: 1.5, spin: 1.6, speed: 180, hit: 10, damage: 12, cd: 0.5, size: 16, fade: 0.5 };
// 月暈：站在圈裡時每 every 秒（每張快 per 秒），圈邊往外漾開一圈月暈（從圈邊擴到再外面 out 格，time 秒），掃到的怪各挨 damage
const HALO = { every: 5, per: 0.5, out: 70, time: 0.45, damage: 35, color: '#D1C4E9', core: '#F3E5F5' };
// 月冰（稀有）：在月光裡被灼燒累計 need 秒的怪凍成月冰（暈 hold 秒，首領不吃暈），時間到碎開，一圈（r）的怪（連牠）挨 damage
// need 是 3 秒時，前段的怪在圈裡活不到 3 秒，20 秒只凍到 1 隻
// maxSize：大隻的怪（菁英、首領）冰塊不跟著放大，不然整塊冰把主角蓋住
// damage 照「三張稀有都撐得起一局」定：一派三張稀有、首領給的是其中一張，雙月（第二圈月光）的局打最終首領中位 80 秒、
// 月冰 45 的局（首領每 3 秒凍一次碎一次，每秒 15）全輸在最終首領（moon-sg2-h，HOLDOUT 9455：有雙月 4/4、沒有 0/4）
const MOON_ICE = { need: 1.5, hold: 1.5, r: 50, damage: 120, size: 40, maxSize: 64, shards: 7 };
// 月弓（稀有）：在月光圈裡射的箭換成貫穿的月光矛，一支是一般箭的 mult 倍（同上：要撐得起沒有雙月的局）
const MOON_BOW = { mult: 2 };
function rabbitEvery() { return RABBIT.every - RABBIT.per * Math.max(0, bl('jadeRabbit') - 1); }
function crescentEvery() { return CRESCENT.every - CRESCENT.per * Math.max(0, bl('crescentWave') - 1); }
function constelEvery() { return CONSTEL.every - CONSTEL.per * Math.max(0, bl('constellation') - 1); }
function gauzeSlow() { return GAUZE.slow - GAUZE.per * Math.max(0, bl('moonGauze') - 1); }
function mothLife() { return MOTH.life + MOTH.per * Math.max(0, bl('moonMoth') - 1); }
function haloEvery() { return HALO.every - HALO.per * Math.max(0, bl('moonHalo') - 1); }
// 竄咬（森林之友）：靈狐每咬 every 口，一閃竄到 reach 內另一隻怪身上咬一口，竄過的路上碰到的怪（離路線 hitW 以內）各挨一口；
// 旁邊沒有別隻就穿過牠、再竄回來咬第二口（單挑首領不變空卡，第 16 條）。動的是靈狐，不是主角。升級只加竄多遠（第 4 條）
const FOX_DART = { every: 4, reach: 120, reachPer: 30, hitW: 14, through: 50, time: 0.3, ghosts: [0.25, 0.5, 0.75], ghostAlpha: 0.55, color: '#E0F7FA', edge: '#4DD0E1' };
function foxDartReach() { return FOX_DART.reach + FOX_DART.reachPer * Math.max(0, bl('foxDart') - 1); }

Object.assign(BLESSINGS, {
    // 稀有（只從寶棺出）；achvIcon：卡上的圖借成就裡的那張
    cloudPierce: { school: 'windrunner', name: '穿雲箭', rare: true, max: 1, achvIcon: 'elf_res_windrunner', desc: () => '移動中射的箭穿透所有怪' },
    huntingGround: { school: 'trapper', name: '獵場', rare: true, max: 1, achvIcon: 'elf_res_trapper', desc: () => '捕獸夾夾完，原地再補一個' },
    orbitArrow: { school: 'windrunner', name: '繞身箭', rare: true, max: 1, desc: () => '跑著射的箭先繞你一圈，割過身邊的怪才飛出去' },
    streakArrow: { school: 'windrunner', name: '長風箭', rare: true, max: 1, desc: () => '跑著射的箭在身後拖出一道風，碰到的怪被割' },
    waitHunt: { school: 'trapper', name: '守株', rare: true, max: 1, desc: () => '陷阱抓到怪時，你朝牠補一箭' },
    oldPath: { school: 'trapper', name: '舊路', rare: true, max: 1, desc: () => '停下來佈陷阱時，上一次停的地方也佈一次' },
    twinMoon: { school: 'moonlight', name: '雙月', rare: true, max: 1, achvIcon: 'elf_res_moonlight', desc: () => '地上多一圈月光' },
    moonBow: { school: 'moonlight', name: '月弓', rare: true, max: 1, desc: () => '站在月光圈裡時，你射的箭換成貫穿的月光矛' },
    moonIce: { school: 'moonlight', name: '月冰', rare: true, max: 1, desc: () => `在月光裡燒滿${secText(MOON_ICE.need)}的怪凍成月冰，碎開打旁邊的怪` },
    foxDance: { school: 'wildfriends', name: '靈狐之舞', rare: true, max: 1, achvIcon: 'elf_res_wildfriends', desc: () => '夥伴每擊多打一次' },
    whiteStag: { school: 'wildfriends', name: '白鹿', rare: true, max: 1, desc: () => '一頭白鹿繞著你奔跑，撞開碰到的怪' },
    preyCall: { school: 'wildfriends', name: '獵號', rare: true, max: 1, desc: () => '你射中的怪成為獵物，夥伴都撲向牠' },
    // ---- 風行：卡只加強「跑著射的青箭」，站著射只有基本傷害 ----
    windArrow: { school: 'windrunner', name: '疾風箭', max: 6, per: WIND_ARROW.burstPer, desc: () => bl('windArrow') ? '疾風箭炸開的範圍再大一圈' : `移動中每 ${WIND_ARROW.every} 支箭射出一支疾風箭，炸開風刃`,
        totalDesc: () => `移動中每 ${WIND_ARROW.every} 支箭射出一支疾風箭，炸開風刃` },
    boomerArrow: { school: 'windrunner', name: '回旋箭', max: 6, per: BOOMER.outPer, desc: () => bl('boomerArrow') ? '回旋箭飛得更遠' : '每跑一小段射出回旋箭，飛出去再飛回來，去回都打',
        totalDesc: () => '每跑一小段射出回旋箭，飛出去再飛回來，去回都打' },
    thunderArrow: { school: 'windrunner', name: '雷箭', max: 6, per: 1,
        desc: b => bl('thunderArrow') ? `雷多跳 ${b.per} 隻` : `移動中的箭電到旁邊 ${THUNDER_ARROW.chains} 隻，沒有就劈回目標`,
        totalDesc: () => `移動中的箭電到旁邊 ${thunderChains()} 隻，沒有就劈回目標` },
    // 風痕：跑出來的一條傷害帶，跑得越多割到越多（風行＝一直跑）
    windTrail: { school: 'windrunner', name: '風痕', max: 6, per: WIND_TRAIL.per, desc: b => bl('windTrail') ? `風痕多留${secText(b.per)}` : `你跑過的地上留下一道風痕${secText(WIND_TRAIL.time)}，碰到的怪被風割傷`,
        totalDesc: () => `你跑過的地上留下一道風痕${secText(windTrailTime())}，碰到的怪被風割傷` },
    // 連珠箭：多射的每一支都是「跑著射的箭」，疾風箭、雷箭、穿雲箭照樣算；射程裡只有一隻（首領）就全射牠
    multiShot: { school: 'windrunner', name: '連珠箭', max: 6, per: 1, desc: b => bl('multiShot') ? `移動中再多射 ${b.per} 支` : `移動中每次多射 ${b.per} 支箭，先射別隻怪`,
        totalDesc: () => `移動中每次多射 ${blessVal('multiShot')} 支箭` },
    // 旋風步：跑著的時候身邊自己會割（風行沒有近身的東西，被追上時靠這個）
    windStep: { school: 'windrunner', name: '旋風步', max: 6, per: WIND_STEP.radiusPer, desc: () => bl('windStep') ? '風刃圈再大一圈' : '跑動中身邊繞著三道風刃，割貼近你的怪',
        totalDesc: () => '跑動中身邊繞著三道風刃，割貼近你的怪' },
    // 風影：跑過的路上一道道風影替你射（風行＝一直跑，跑越多身後越多）
    windShadow: { school: 'windrunner', name: '風影', max: 6, per: WIND_SHADOW.per, desc: () => bl('windShadow') ? '風影射得更久' : '每跑一段路留下一道風影，替你射一陣子箭',
        totalDesc: () => '每跑一段路留下一道風影，替你射一陣子箭' },
    // 回馬箭：被追著跑、一轉身就是一扇箭（跑法裡本來就會轉身）
    backFan: { school: 'windrunner', name: '回馬箭', max: 6, steps: BACK_FAN.steps, desc: () => bl('backFan') ? `回馬箭多 ${stepUp('backFan')} 支` : `跑著急轉身時，朝怪射出一扇 ${BACK_FAN.steps[0]} 支箭`,
        totalDesc: () => `跑著急轉身時，朝怪射出一扇 ${blessVal('backFan')} 支箭` },
    // 拾箭：射出去的箭插在怪腳邊，要跑過去撿（往怪堆邊緣掠過去）
    pickArrow: { school: 'windrunner', name: '拾箭', max: 6, steps: PICK_ARROW.steps, desc: () => bl('pickArrow') ? `撿一支多射 ${stepUp('pickArrow')} 支` : `跑著射中的箭不時插在地上，跑過去撿起來射出 ${PICK_ARROW.steps[0]} 支`,
        totalDesc: () => `撿起插在地上的箭，射出 ${blessVal('pickArrow')} 支` },
    splitArrow: { school: 'windrunner', name: '岔箭', max: 6, per: SPLIT_ARROW.per, desc: b => bl('splitArrow') ? `多岔 ${b.per} 支` : `跑著射的箭打中怪後，往後岔出 ${SPLIT_ARROW.forks} 支短箭`,
        totalDesc: () => `跑著射的箭打中怪後，往後岔出 ${forkCount()} 支短箭` },
    whistleArrow: { school: 'windrunner', name: '鳴鏑', max: 6, per: WHISTLE.per, desc: () => bl('whistleArrow') ? '慢得更久' : `跑著每 ${WHISTLE.every} 支箭有一支鳴鏑，響聲讓一圈怪變慢${secText(WHISTLE.time)}`,
        totalDesc: () => `跑著每 ${WHISTLE.every} 支箭有一支鳴鏑，響聲讓一圈怪變慢${secText(whistleTime())}` },
    // 風箏：跑起來才飛得起來，繞著怪群跑就是拿風箏線去割
    windKite: { school: 'windrunner', name: '風箏', max: 6, per: KITE.per, desc: () => bl('windKite') ? '風箏線放得更長' : '跑著時身後飛著一只風箏，風箏線割過的怪會受傷',
        totalDesc: () => '跑著時身後飛著一只風箏，風箏線割過的怪會受傷' },
    galeRing: { school: 'windrunner', name: '疾風環', max: 6, per: GALE_RING.everyPer, desc: () => bl('galeRing') ? '疾風環更頻繁' : `跑著時每${secText(GALE_RING.every)}身邊捲起一圈旋風，把怪推開`,
        totalDesc: () => `跑著時每${secText(galeEvery())}身邊捲起一圈旋風，把怪推開` },
    windChime: { school: 'windrunner', name: '風鈴', max: 6, per: WIND_CHIME.per, desc: () => bl('windChime') ? '風鈴響得更遠' : `跑著射中的怪掛上風鈴，掛滿 ${WIND_CHIME.full} 顆就響，震暈一圈怪`,
        totalDesc: () => `跑著射中的怪掛上風鈴，掛滿 ${WIND_CHIME.full} 顆就響，震暈一圈怪` },
    windBow: { school: 'windrunner', name: '風神之弓', legendary: true, max: 1, per: 1, desc: () => '移動中射出的箭會追蹤目標' },
    tornadoArrow: { school: 'windrunner', name: '龍捲箭', legendary: true, max: 1, per: TORNADO.every, desc: () => `移動中每 ${TORNADO.every} 秒射龍捲捲走小怪，圈裡的怪每秒挨 ${Math.round(1 / TORNADO.tick)} 箭` },
    noReturn: { school: 'windrunner', name: '不歸之箭', legendary: true, max: 1, per: NO_RETURN_CHAINS, desc: b => `移動中射的箭打倒怪時，彈向下一隻（最多 ${b.per} 次）` },
    // 截彈箭：精靈最脆，風行的箭從「只打怪」變成也能把射過來的子彈打掉 —— 邊跑邊對著首領的彈幕射，就是在開路
    interceptArrow: { school: 'windrunner', name: '截彈箭', legendary: true, max: 1, per: INTERCEPT.perSec, desc: b => `移動中，每秒射掉 ${b.per} 顆飛向你的子彈` },
    // ---- 陷阱：招式卡是捕獸夾（schoolLearn），其他卡各是一種陷阱：丟出去的（松果）、長效的（荊棘叢、地穴）、自己會射的（窩弓） ----
    pinecone: { school: 'trapper', name: '爆裂松果', max: 6, steps: [2, 4, 6, 8, 10, 12], desc: () => bl('pinecone') ? `每次停下來多丟 ${stepUp('pinecone')} 顆松果` : '每次停下來，往射程內怪最擠的地方丟 1 顆爆裂松果',
        totalDesc: () => `每次停下來丟 ${blessVal('pinecone')} 顆松果` },
    thornBush: { school: 'trapper', name: '荊棘叢', max: 6, per: THORN.radiusPer, desc: () => bl('thornBush') ? '荊棘叢再大一圈' : `每次停下來，腳下長出一叢荊棘${secText(THORN.life)}：叢裡的怪變慢、一直被扎`,
        totalDesc: () => `每次停下來，腳下長出一叢荊棘${secText(THORN.life)}：叢裡的怪變慢、一直被扎` },
    trapPit: { school: 'trapper', name: '地穴', max: 6, per: PIT.swallowPer, desc: b => bl('trapPit') ? `地穴多吞 ${b.per} 隻` : `停下來時在腳下挖一個地穴：走進去的小怪掉下去，吞 ${PIT.swallow} 隻就封起來`,
        totalDesc: () => `地穴吞 ${pitSwallow()} 隻` },
    nestBow: { school: 'trapper', name: '窩弓', max: 6, steps: NEST_BOW.steps, desc: () => bl('nestBow') ? `窩弓每輪多射 ${stepUp('nestBow')} 支` : `停下來時架一把窩弓（每 ${NEST_BOW.cooldown} 秒一把），朝最近的怪連射 ${NEST_BOW.life} 秒`,
        totalDesc: () => `窩弓每輪射 ${blessVal('nestBow')} 支` },
    // 鐵蒺藜：一個捕獸夾夾完，附近還埋著幾顆小機關（停下來佈陷阱 → 跑開讓怪踩）
    caltrop: { school: 'trapper', name: '鐵蒺藜', max: 6, steps: CALTROP.steps, desc: () => bl('caltrop') ? `多撒 ${stepUp('caltrop')} 顆鐵蒺藜` : `捕獸夾夾住時往四周撒 ${CALTROP.steps[0]} 顆鐵蒺藜，怪踩到被扎一下`,
        totalDesc: () => `捕獸夾夾住時撒 ${caltropCount()} 顆鐵蒺藜` },
    // 絆索：停下來的地方連成一張網，停得越多、跑得越繞，路上的絆索越多
    tripWire: { school: 'trapper', name: '絆索', max: 6, per: TRIP_WIRE.linksPer, desc: b => bl('tripWire') ? `多連 ${b.per} 次停過的地方` : '每停下來一次，拉一條絆索到上一次停的地方，絆倒跨過的怪',
        totalDesc: () => `停下來時各拉一條絆索到前 ${wireLinks()} 次停的地方（${TRIP_WIRE.life} 秒），跨過的怪被絆倒、挨 ${TRIP_WIRE.damage}` },
    // 滾木：停下來的那一刻往怪堆滾一根，輾過一整排（松果是炸一點、絆索是攔一條線，這張是往前輾）
    rollingLog: { school: 'trapper', name: '滾木', max: 6, per: ROLL_LOG.countPer, desc: b => bl('rollingLog') ? `多滾 ${b.per} 根滾木` : '每次停下來，往怪最擠的地方滾出一根滾木，輾過一整排',
        totalDesc: () => `每次停下來往怪最擠的地方滾出 ${logCount()} 根滾木，碰到的怪每根挨 ${ROLL_LOG.damage}` },
    rockfall: { school: 'trapper', name: '落石', max: 6, per: ROCK.per, desc: b => bl('rockfall') ? `多懸 ${b.per} 塊大石` : '每次停下來，頭上懸一塊大石，怪走到底下就砸下來',
        totalDesc: () => `每次停下來懸 ${rockCount()} 塊大石，怪走到底下就砸下來` },
    springBoard: { school: 'trapper', name: '彈板', max: 6, per: BOARD.per, desc: () => bl('springBoard') ? '彈得更遠' : '每次停下來，腳下放一塊彈板，踩到的怪被彈飛、砸向怪群',
        totalDesc: () => '每次停下來，腳下放一塊彈板，踩到的怪被彈飛、砸向怪群' },
    beehive: { school: 'trapper', name: '蜂窩', max: 6, steps: HIVE.steps, desc: () => bl('beehive') ? `多飛出 ${stepUp('beehive')} 隻蜂` : `每次停下來放一個蜂窩，飛出 ${HIVE.steps[0]} 隻蜂去螫附近的怪`,
        totalDesc: () => `每次停下來放一個蜂窩，飛出 ${blessVal('beehive')} 隻蜂` },
    puffball: { school: 'trapper', name: '炸蕈', max: 6, steps: PUFF.steps, desc: () => bl('puffball') ? `多種 ${stepUp('puffball')} 朵炸蕈` : `每次停下來，四周長出 ${PUFF.steps[0]} 朵炸蕈，怪碰到就噴出毒孢子`,
        totalDesc: () => `每次停下來，四周長出 ${blessVal('puffball')} 朵炸蕈` },
    sawJaw: { school: 'trapper', name: '鋸齒夾', max: 6, per: SAW_JAW.per, desc: () => bl('sawJaw') ? '夾得更久' : '捕獸夾夾住的怪一直被鋸',
        totalDesc: () => `捕獸夾夾住的怪被鋸${secText(bearHold())}` },
    springSpike: { school: 'trapper', name: '機簧', max: 6, steps: SPRING_SPIKE.steps, desc: () => bl('springSpike') ? `每個多彈 ${stepUp('springSpike')} 根` : '每次停下來，場上的捕獸夾都朝最近的怪彈出一根木刺',
        totalDesc: () => `每次停下來，場上的捕獸夾各彈出 ${blessVal('springSpike')} 根木刺` },
    stakeWall: { school: 'trapper', name: '拒馬', max: 6, steps: STAKE.steps, desc: () => bl('stakeWall') ? `多擺 ${stepUp('stakeWall')} 座` : `每次停下來，朝怪那一側擺 ${STAKE.steps[0]} 座拒馬，撞上的怪被扎、頂回去`,
        totalDesc: () => `每次停下來，朝怪那一側擺 ${blessVal('stakeWall')} 座拒馬` },
    // 獵人之網：捕獸夾從「夾一隻」變成「攔下一群」
    hunterNet: { school: 'trapper', name: '獵人之網', legendary: true, max: 1, per: NET_TIME, desc: b => `捕獸夾夾住時張開一張網，網住的怪 ${b.per} 秒動不了` },
    chainTrap: { school: 'trapper', name: '連環爆破', legendary: true, max: 1, per: 1, desc: () => '捕獸夾夾住時，再彈一個捕獸夾到附近另一隻怪腳下' },
    // 活夾：捕獸夾從「等怪來踩」變成「自己去找怪」；火藥夾：夾一隻變成炸一圈
    crawlTrap: { school: 'trapper', name: '活夾', legendary: true, max: 1, per: 1, desc: () => '捕獸夾長出腳，自己爬去夾附近的怪' },
    powderTrap: { school: 'trapper', name: '火藥夾', legendary: true, max: 1, per: 1, desc: () => '捕獸夾放開時炸開，炸到身邊一圈的怪' },
    // ---- 月光 ----
    fullMoon: { school: 'moonlight', name: '滿月', max: 6, per: FULL_MOON.timePer, desc: () => bl('fullMoon') ? '滿月撐得更久' : `每 ${FULL_MOON.every} 秒滿月${secText(FULL_MOON.time)}，月光圈大一半`,
        totalDesc: () => `每 ${FULL_MOON.every} 秒滿月一陣子，月光圈大一半` },
    tide: { school: 'moonlight', name: '潮汐', max: 6, per: TIDE.everyPer, totalDesc: () => '站在圈裡時湧浪，把圈裡的怪打出圈外',
        desc: () => bl('tide') ? '湧浪更頻繁' : `站在圈裡每 ${TIDE.every} 秒湧浪，把圈裡的怪打出圈外` },
    silverGlow: { school: 'moonlight', name: '銀輝', max: 6, steps: [2, 4, 6, 8, 10, 12], desc: () => `月光矛多 ${stepUp('silverGlow')} 支`, totalDesc: () => `每次射 ${moonSpears()} 支月光矛` },
    starfall: { school: 'moonlight', name: '星落', max: 6, steps: [1, 2, 3, 4, 5, 6], desc: () => bl('starfall') ? `每秒多落 ${stepUp('starfall')} 顆星` : '站在圈裡時，每秒一顆星落在圈裡或最近的怪身上炸開',
        totalDesc: () => `站在圈裡每秒落 ${blessVal('starfall')} 顆星` },
    // 回月：月光矛來回掃，站在圈裡不動也打得到圈外更多怪
    moonReturn: { school: 'moonlight', name: '回月', max: 6, per: MOON_RETURN.per, desc: b => bl('moonReturn') ? `月光矛多折返 ${b.per} 次` : '月光矛飛到盡頭折回來，回程再打一次',
        totalDesc: () => `月光矛飛到盡頭折返 ${bl('moonReturn')} 次` },
    // 月刃：圈邊是一道會割的門檻，怪越想擠進月光裡越要挨
    moonBlade: { school: 'moonlight', name: '月刃', max: 6, per: MOON_BLADE.widthPer, desc: () => bl('moonBlade') ? '月刃再寬一圈' : '站在月光圈裡時，圈邊轉著三把月刃，掃過的怪被割',
        totalDesc: () => '站在月光圈裡時，圈邊轉著三把月刃，掃過的怪被割' },
    // 月灼：月光燒過的怪帶著銀火離開圈子（潮汐推出去、首領追著你跑出圈都還在燒）
    moonScorch: { school: 'moonlight', name: '月灼', max: 6, per: MOON_SCORCH.per, desc: b => bl('moonScorch') ? `銀火多燒 ${b.per} 秒` : `被月光矛射中、月光灼過的怪，銀火在圈外再燒 ${MOON_SCORCH.time} 秒`,
        totalDesc: () => `被月光灼過的怪身上的銀火燒 ${scorchTime()} 秒，走出圈外照樣燒` },
    jadeRabbit: { school: 'moonlight', name: '玉兔', max: 6, per: RABBIT.per, desc: () => bl('jadeRabbit') ? '玉兔搗得更快' : '站在月光圈裡時，玉兔跳去搗圈裡的怪',
        totalDesc: () => '站在月光圈裡時，玉兔跳去搗圈裡的怪' },
    crescentWave: { school: 'moonlight', name: '弦月', max: 6, per: CRESCENT.per, desc: () => bl('crescentWave') ? '新月更頻繁' : `站在圈裡時，每${secText(CRESCENT.every)}甩出一彎新月，割過一大片`,
        totalDesc: () => `站在圈裡時，每${secText(crescentEvery())}甩出一彎新月，割過一大片` },
    constellation: { school: 'moonlight', name: '星座', max: 6, per: CONSTEL.per, desc: () => bl('constellation') ? '星星亮得更快' : `站在圈裡時，怪身上一顆顆亮起星星，${CONSTEL.n} 顆連成星座就炸`,
        totalDesc: () => `站在圈裡時，怪身上一顆顆亮起星星，${CONSTEL.n} 顆連成星座就炸` },
    moonReentry: { school: 'moonlight', name: '歸月', max: 6, steps: MOON_ENTRY.steps, desc: () => bl('moonReentry') ? `多射 ${stepUp('moonReentry')} 支` : `走回月光圈裡時，往四周射出 ${MOON_ENTRY.steps[0]} 支月光矛`,
        totalDesc: () => `走回月光圈裡時，往四周射出 ${blessVal('moonReentry')} 支月光矛` },
    moonGauze: { school: 'moonlight', name: '月紗', max: 6, per: GAUZE.per, desc: () => bl('moonGauze') ? '子彈更慢' : '飛進月光圈的子彈慢一半',
        totalDesc: () => '飛進月光圈的子彈變慢' },
    moonMoth: { school: 'moonlight', name: '月蛾', max: 6, per: MOTH.per, desc: b => bl('moonMoth') ? `月蛾多飛${secText(b.per)}` : `月光矛每打中 ${MOTH.every} 下，飛出一隻月蛾繞著圈邊飛${secText(MOTH.life)}`,
        totalDesc: () => `月光矛每打中 ${MOTH.every} 下，飛出一隻月蛾繞著圈邊飛${secText(mothLife())}` },
    moonHalo: { school: 'moonlight', name: '月暈', max: 6, per: HALO.per, desc: () => bl('moonHalo') ? '月暈更頻繁' : `站在圈裡時，每${secText(HALO.every)}圈外漾開一圈月暈`,
        totalDesc: () => `站在圈裡時，每${secText(haloEvery())}圈外漾開一圈月暈` },
    moonArrow: { school: 'moonlight', name: '月光箭', legendary: true, max: 1, per: 20, desc: b => `每 ${b.per} 秒，月光圈往怪最多的那個方向射出一道月光` },
    moonFollow: { school: 'moonlight', name: '追月', legendary: true, max: 1, per: MOON_FOLLOW, desc: () => '月光圈緊貼著你走，不再落後' },
    // 月晶：月光矛打倒一隻就多三支矛，怪越擠連鎖越長；月蝕：月光不再只照圈裡，隔一陣子整個畫面都照到
    moonCrystal: { school: 'moonlight', name: '月晶', legendary: true, max: 1, per: MOON_CRYSTAL.spears, desc: b => `月光矛打倒的怪結成月晶，碎開射出 ${b.per} 支月光矛` },
    eclipse: { school: 'moonlight', name: '月蝕', legendary: true, max: 1, per: ECLIPSE.every, desc: b => `每 ${b.per} 秒月蝕 ${ECLIPSE.time} 秒：畫面上的怪都被月光灼燒` },
    // ---- 森林之友 ----
    compSync: { school: 'wildfriends', name: '同步', max: 6, per: 0.16, desc: b => `你移動時，夥伴攻速 +${pct(b.per)}` },
    // 卡面寫成「每 COMP_HEAL_TEXT_EVERY 秒回幾 %」：每秒 0.8% 是小數，卡面不寫小數
    compHeal: { school: 'wildfriends', name: '舔傷', max: 6, per: 0.008, desc: b => `夥伴每 ${COMP_HEAL_TEXT_EVERY} 秒回 ${pct(b.per * COMP_HEAL_TEXT_EVERY)} 血` },
    // 落羽：鷹從「抓一隻」變成會往旁邊撒羽毛（狐狸那邊的往外撒是傳說狐火）
    hawkFeather: { school: 'wildfriends', name: '落羽', max: 6, per: FEATHER.per, desc: b => bl('hawkFeather') ? `多抖 ${b.per} 根羽毛` : `鷹每抓一下，抖出 ${FEATHER.count} 根羽毛射向附近的怪`,
        totalDesc: () => `鷹每抓一下抖出 ${featherCount()} 根羽毛` },
    hawkDive: { school: 'wildfriends', name: '鷹擊', max: 6, per: HAWK_DIVE.per, desc: () => bl('hawkDive') ? '暈得更久' : `鷹撞到的怪暈${secText(HAWK_DIVE.time)}`,
        totalDesc: () => '鷹撞到的怪會暈一下' },
    deerCall: { school: 'wildfriends', name: '鹿鳴', max: 6, per: DEER_CALL.per, desc: b => bl('deerCall') ? `鹿群多 ${b.per} 隻` : `每 ${DEER_CALL.every} 秒一群鹿（${DEER_CALL.deer} 隻）從畫面一端踏過另一端`,
        totalDesc: () => `每 ${DEER_CALL.every} 秒 ${deerCount()} 隻鹿踏過畫面` },
    // 掃尾：靈狐從「咬一隻」變成每幾口掃一圈（鷹那邊的往外撒是落羽）
    foxTail: { school: 'wildfriends', name: '掃尾', max: 6, per: FOX_TAIL.radiusPer, desc: () => bl('foxTail') ? '尾巴掃得更大' : `靈狐每咬 ${FOX_TAIL.every} 口甩尾掃一圈，身邊的怪都挨一口`,
        totalDesc: () => `靈狐每咬 ${FOX_TAIL.every} 口甩尾掃一圈，身邊的怪都挨一口` },
    // 竄咬：靈狐從「咬一隻」變成每幾口竄到下一隻，一路咬過去（掃尾是原地掃一圈）
    foxDart: { school: 'wildfriends', name: '竄咬', max: 6, per: FOX_DART.reachPer, desc: () => bl('foxDart') ? '竄得更遠' : `靈狐每咬 ${FOX_DART.every} 口，竄到另一隻怪身上，路上的怪都挨一口`,
        totalDesc: () => `靈狐每咬 ${FOX_DART.every} 口，竄到另一隻怪身上，路上的怪都挨一口` },
    // 狐火：靈狐從「只打一隻」變成會往旁邊撒火，近戰夥伴也能清一群
    hedgehog: { school: 'wildfriends', name: '刺蝟', max: 6, steps: HEDGEHOG.steps, desc: () => bl('hedgehog') ? `多 ${stepUp('hedgehog')} 隻刺蝟` : `每 ${HEDGEHOG.every} 秒放出 ${HEDGEHOG.steps[0]} 隻刺蝟滾向怪，撞上就炸開一圈刺`,
        totalDesc: () => `每 ${HEDGEHOG.every} 秒放出 ${blessVal('hedgehog')} 隻刺蝟滾向怪，撞上就炸開一圈刺` },
    greenSnake: { school: 'wildfriends', name: '青蛇', max: 6, per: GREEN_SNAKE.per, desc: b => bl('greenSnake') ? `青蛇多纏${secText(b.per)}` : `鷹抓過的怪身上纏一條青蛇，咬${secText(GREEN_SNAKE.life)}`,
        totalDesc: () => `鷹抓過的怪身上纏一條青蛇，咬${secText(snakeLife())}` },
    pangolin: { school: 'wildfriends', name: '穿山甲', max: 6, per: PANGOLIN.per, desc: () => bl('pangolin') ? '鑽得更勤' : `每${secText(PANGOLIN.every)}一隻穿山甲在怪最擠的地方鑽出來，掀翻一圈`,
        totalDesc: () => `每${secText(pangolinEvery())}一隻穿山甲在怪最擠的地方鑽出來，掀翻一圈` },
    hawkSlam: { school: 'wildfriends', name: '抓摔', max: 6, per: HAWK_SLAM.per, desc: () => bl('hawkSlam') ? '砸得更大' : `鷹每抓 ${HAWK_SLAM.every} 下，把那隻怪抓起來摔進怪堆`,
        totalDesc: () => `鷹每抓 ${HAWK_SLAM.every} 下，把那隻怪抓起來摔進怪堆` },
    firefly: { school: 'wildfriends', name: '螢火', max: 6, steps: FIREFLY.steps, desc: () => bl('firefly') ? `多聚 ${stepUp('firefly')} 隻` : `停下來時聚起螢火蟲（最多 ${FIREFLY.steps[0]} 隻），一走就飛去撞怪`,
        totalDesc: () => `停下來時聚起螢火蟲（最多 ${blessVal('firefly')} 隻），一走就飛去撞怪` },
    foxCubs: { school: 'wildfriends', name: '小狐', max: 6, per: FOX_CUBS.per, desc: b => bl('foxCubs') ? `小狐多留${secText(b.per)}` : `靈狐每咬 ${FOX_CUBS.every} 口生出一隻小狐，跟著咬${secText(FOX_CUBS.life)}`,
        totalDesc: () => `靈狐每咬 ${FOX_CUBS.every} 口生出一隻小狐，跟著咬${secText(cubLife())}` },
    toad: { school: 'wildfriends', name: '蟾蜍', max: 6, per: TOAD.per, desc: () => bl('toad') ? '舌頭吐得更勤' : `身邊蹲一隻蟾蜍，每${secText(TOAD.every)}吐舌頭黏住一隻怪，讓牠慢下來`,
        totalDesc: () => `身邊蹲一隻蟾蜍，每${secText(toadEvery())}吐舌頭黏住一隻怪，讓牠慢下來` },
    foxfire: { school: 'wildfriends', name: '狐火', legendary: true, max: 1, per: FOXFIRE_SHARE, desc: () => '靈狐每咬一口就點起一團狐火，飛去炸附近的怪' },
    // 同仇：夥伴從「各打各的」變成「誰打你就一起撲誰」；巨狐：一隻狐變成咬一整圈的巨獸；群鷹：鷹多了兩隻跟班
    packVengeance: { school: 'wildfriends', name: '同仇', legendary: true, max: 1, per: 1, desc: () => '你被打中時，所有夥伴撲向打你的怪' },
    giantFox: { school: 'wildfriends', name: '巨狐', legendary: true, max: 1, per: 1, desc: () => '一隻靈狐長成巨狐，一口咬下一整圈' },
    hawkFlock: { school: 'wildfriends', name: '群鷹', legendary: true, max: 1, per: HAWK_FLOCK.n, desc: b => `每隻鷹帶著 ${b.per} 隻小鷹，跟著牠一起撲` },
    // ---- 雙流派傳說 ----
    lureTrap: { school: DUO_SCHOOL, duo: ['windrunner', 'trapper'], name: '誘敵深入', legendary: true, max: 1, per: LURE_TRAP_EVERY, desc: () => '移動中射中的怪腳下會留一個小捕獸夾' },
    hawkWind: { school: DUO_SCHOOL, duo: ['windrunner', 'wildfriends'], name: '鷹隨風', legendary: true, max: 1, per: HAWK_WIND.every, desc: b => `你跑著射中怪時，一隻鷹順風衝過去抓牠（每隻鷹每 ${b.per} 秒一次）` },
    moonTrap: { school: DUO_SCHOOL, duo: ['trapper', 'moonlight'], name: '月下陷阱', legendary: true, max: 1, per: MOON_TRAP_SPEARS, desc: b => `陷阱在月光圈裡觸發時，往四周射出 ${b.per} 支月光矛` },
});
function thunderChains() { return THUNDER_ARROW.chains + Math.max(0, bl('thunderArrow') - 1); }
function bearCount() { return 1 + classMeta('trapCount'); }
function thornRadius() { return THORN.radius + THORN.radiusPer * Math.max(0, bl('thornBush') - 1); }
function pitSwallow() { return PIT.swallow + PIT.swallowPer * Math.max(0, bl('trapPit') - 1); }
function fullMoonTime() { return FULL_MOON.time + FULL_MOON.timePer * Math.max(0, bl('fullMoon') - 1); }
function moonSpears() { return MOON.spears + blessVal('silverGlow'); }
function hawkDiveTime() { return HAWK_DIVE.time + HAWK_DIVE.per * Math.max(0, bl('hawkDive') - 1); }
function deerCount() { return DEER_CALL.deer + DEER_CALL.per * Math.max(0, bl('deerCall') - 1); }
// 月光箭：光帶半寬 MOONBEAM_HALF（畫的光暈就是這麼寬，碰到光帶的怪都挨），長 MOONBEAM_LENGTH
const MOONBEAM_HALF = 40, MOONBEAM_LENGTH = 900, MOONBEAM_DAMAGE = 90, MOONBEAM_CORE = 0.25;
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
    name: '精靈弓箭手', title: '風行者', portrait: 'elf_archer.webp', tagline: '跑著射箭、停下佈陷阱、站進月光',
    unlock: 'win',
    // 成長全看卡片（同亡靈法師）：開局只有弓，開打前先選一張卡；箭雨是風行的招式卡、捕獸夾是陷阱的、月光圈是月光的，夥伴是森林之友那一派的卡帶的
    cardGrowth: true,
    startCards: [],
    cards: ['Companion'], schools: ['windrunner', 'trapper', 'moonlight', 'wildfriends', 'soul'], ultSchool: 'windrunner',
    schoolLearn: {
        trapper: { name: '捕獸夾', icon: 'trapper', text: `每停下來一次，在腳下放一個捕獸夾：怪踩到就夾住、定住 ${BEAR_TRAP.hold} 秒` },
        moonlight: { name: '月光', icon: 'moonlight', text: '一圈月光慢慢跟著你漂：站在圈裡時，圈裡的怪被灼燒、往外射出貫穿的月光矛' },
    },
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        stride: { icon: 'stride', name: '移速', max: 5, per: 0.04, costBase: 30, desc: m => `你的移速 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
        trapCount: { icon: 'trapCount', name: '捕獸夾數量', max: 3, per: 1, costBase: 40, desc: m => `每次停下來多放 ${m.per} 個捕獸夾`, total: (m, lv) => `+${m.per * lv}` },
    },
    hero: { imageName: 'elf_archer', baseHealth: ELF.baseHealth, moveSpeed: ELF.moveSpeed, mightPer: 1.5, strikeBase: ELF.bow.damage },
    attack: (p, dt) => elfShoot(p, dt),
    update: (dt) => elfUpdate(dt),
    reset: () => { gameState.elf = newElfState(); },
    onWaveStart: () => { elfState().waveStill = false; },
    onWaveEnd: () => { const e = elfState(); if (gameState.currentWave >= ELF_ACHV.movingWave && !e.waveStill) gameState.run.flags.elfMoving = true; },
    onBossKill: (b) => { if (b.lastArrowHit && !inView(b.pos)) gameState.run.flags.elfSnipe = true; },
    onHeroHurt: (lost, source) => { if (bl('packVengeance')) packPounce(source); },
    heroSpeedMult: () => (1 + classMeta('stride')) * (elfState().galeT > 0 ? GALE_MULT : 1),
    boltSlow: (b) => bl('moonGauze') && inMoon(b.pos) ? gauzeSlow() : 1,
    // 戰鼓祭壇變成「疾風」：一陣子移速、射速 ×1.5
    buffs: () => {
        const e = elfState(), out = [];
        if (e.galeT > 0) out.push({ icon: 'gale', t: e.galeT, color: '#B2EBF2' });
        return out;
    },
    onRelic: (r) => {
        if (r.kind !== 'altar') return false;
        const p = gameState.player;
        elfState().galeT = GALE_TIME;
        spawnFloatText(p.pos.x, p.pos.y - 34, '疾風！', '#B2EBF2', 18, 1.2, 'gale');
        spawnParticles(p.pos.x, p.pos.y, '#B2EBF2', 24, 160, 0.6, 3);
        Sfx.play('nova');
        return true;
    },
    drawHero: (ctx, p) => drawElfHud(ctx, p),
    drawGround: (ctx) => drawElfGround(ctx),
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
            ['moving', '不曾停步', `第 ${stageOf(ELF_ACHV.movingWave + 1)} 波以後，一整段怪海都在移動、沒停下來過`, 40, () => !!gameState.run.flags.elfMoving],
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

// movingT：還算「在移動」的剩餘秒數；walked：上次佈陷阱後走了多遠；stopT：這次停了多久；armed：再停下來就會佈陷阱
function newElfState() {
    return { bowT: 0, movingT: 0, stillT: 0, waveStill: false, lastX: null, lastY: null, mx: 1, my: 0, windN: 0, galeT: 0, lureCd: 0,
        rainT: 0, rainTick: 0, rainKills: 0, walked: 0, stopT: 0, armed: true, pitCd: 0, nestCd: 0, shadows: [], shadowRun: 0, logs: [], scorched: [], scorchT: 0,
        traps: [], cones: [], thorns: [], pits: [], nestBows: [], sinks: [], nets: [], caltrops: [],
        moons: [], fullT: FULL_MOON.every, fullLeft: 0, burnT: 0, spearT: 0, tideT: TIDE.every, starAcc: 0, moonT: 0, beams: [], shines: [],
        windStepT: 0, stepGlow: 0, wires: [], stops: [], wireT: 0, bladeA: 0, bladeHit: new WeakMap(),
        tornados: [], tornadoT: 0, boomers: [], boomerRun: 0, stampedeT: DEER_CALL.every, deer: [], foxfires: [], trail: [], trailDrop: 0, trailTick: 0,
        crystals: [], eclipseT: ECLIPSE.every, eclipseLeft: 0, eclipseTick: 0, interceptT: 0,
        backCd: 0, headX: 1, headY: 0, stuck: [], stickN: 0, whistleN: 0, whistled: new Set(), kite: null, galeRingT: GALE_RING.every, chimed: new Set(), streaks: [],
        rocks: [], boards: [], flung: [], hives: [], puffs: [], spores: [], saws: [], stakes: [], prevStop: null,
        rabbit: null, crescentT: CRESCENT.every, starT: CONSTEL.every, stars: [], wasInside: false, outT: 0, moths: [], mothN: 0, haloT: HALO.every, iced: [],
        hogT: HEDGEHOG.every, hogs: [], snakes: [], pangT: PANGOLIN.every, slams: [], flies: [], flyT: 0, cubs: [], toad: null, stag: null, prey: null };
}
export function elfState() { return gameState.elf || (gameState.elf = newElfState()); }

// ---------- 每格：移動狀態、陷阱、月光、箭雨、鹿群 ----------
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
    if (bl('windTrail')) updateWindTrail(e, p, moving, dt);
    if (bl('windStep')) updateWindStep(e, p, moving, dt);
    if (bl('interceptArrow')) updateIntercept(e, p, moving, dt);
    if (bl('tornadoArrow') || e.tornados.length) updateTornados(e, p, dt);
    if (bl('boomerArrow') && moving && e.lastX !== null) e.boomerRun += Math.hypot(p.pos.x - e.lastX, p.pos.y - e.lastY);
    if (bl('boomerArrow') || e.boomers.length) updateBoomers(e, p, dt);
    if (bl('windShadow') && moving && e.lastX !== null) e.shadowRun += Math.hypot(p.pos.x - e.lastX, p.pos.y - e.lastY);
    if (bl('windShadow') || e.shadows.length) updateWindShadows(e, p, dt);
    if (bl('backFan')) updateBackFan(e, p, moving, dt);
    if (e.stuck.length) updateStuckArrows(e, p, dt);
    if (bl('windKite')) updateKite(e, p, moving, dt); else e.kite = null;
    if (bl('galeRing') && moving && !gameState.betweenWaves && (e.galeRingT -= dt) <= 0) { e.galeRingT = galeEvery(); galeBurst(p); }
    if (e.chimed.size) updateChimes(e, dt);
    if (e.whistled.size) for (const m of e.whistled) if (!m.isAlive || m.whistleUntil <= worldTime) e.whistled.delete(m);
    if (e.streaks.length) updateStreaks(e, dt);
    if (e.moths.length) updateMoths(e, dt);
    if (e.stars.length) updateStarMarks(e, dt);
    if (e.iced.length) updateIced(e, dt);
    updateWild(e, p, moving, dt);
    e.galeT = Math.max(0, e.galeT - dt);
    e.lureCd = Math.max(0, e.lureCd - dt);
    e.pitCd = Math.max(0, e.pitCd - dt);
    e.nestCd = Math.max(0, e.nestCd - dt);
    // 停下來一次：走了 rearm 以上、再停 settle 秒 → 佈一次陷阱；繼續站著，停滿 grow 秒再長一叢荊棘
    if (e.lastX !== null && moving) e.walked += Math.hypot(p.pos.x - e.lastX, p.pos.y - e.lastY);
    e.lastX = p.pos.x; e.lastY = p.pos.y;
    if (moving) { e.stopT = 0; if (e.walked >= TRAP_STOP.rearm) e.armed = true; }
    else e.stopT += dt;
    if (schoolLearned('trapper') && !gameState.betweenWaves && !moving) {
        if (e.armed && e.stopT >= TRAP_STOP.settle) { e.armed = false; e.walked = 0; layTraps(p); }
    }
    updateBears(dt);
    updateCaltrops(dt);
    updateCones(dt);
    updateThorns(dt);
    updatePits(dt);
    updateNestBows(dt);
    if (e.logs.length) updateLogs(e, dt);
    if (e.wires.length) updateWires(e, dt);
    if (e.rocks.length) updateRocks(e, dt);
    if (e.boards.length || e.flung.length) updateBoards(e, dt);
    if (e.hives.length) updateHives(e, dt);
    if (e.puffs.length || e.spores.length) updatePuffs(e, dt);
    if (e.saws.length) updateSaws(e, dt);
    if (e.stakes.length) updateStakes(e, dt);
    updateMoons(dt, p);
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
    for (let i = e.beams.length - 1; i >= 0; i--) { e.beams[i].life -= dt; if (e.beams[i].life <= 0) e.beams.splice(i, 1); }
    // 鹿鳴：鹿群
    if (bl('deerCall') && !gameState.betweenWaves) {
        e.stampedeT -= dt;
        if (e.stampedeT <= 0) { e.stampedeT = DEER_CALL.every; startStampede(p); }
    }
    updateStampede(dt);
    for (let i = e.nets.length - 1; i >= 0; i--) { e.nets[i].life -= dt; if (e.nets[i].life <= 0) e.nets.splice(i, 1); }
    if (e.foxfires.length) updateFoxfires(dt);
    if (e.crystals.length) updateCrystals(e, dt);
    if (bl('giantFox')) keepGiantFox();
    // 夥伴回血
    if (bl('compHeal')) for (const s of gameState.summons) if (s.isAlive && s instanceof Companion) s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * blessVal('compHeal') * dt);
}
function elfMoving() { return elfState().movingT > 0; }
// 風痕：真的在走才留風點；風點過期就丟掉；每 tick 割一次碰到風痕的怪
function updateWindTrail(e, p, moving, dt) {
    const W = WIND_TRAIL, tr = e.trail;
    for (const o of tr) o.t -= dt;
    while (tr.length && tr[0].t <= 0) tr.shift();
    if (moving && (e.trailDrop -= dt) <= 0) { e.trailDrop = W.drop; tr.push({ x: p.pos.x, y: p.pos.y + p.imageHeight * 0.35, t: windTrailTime(), life: windTrailTime() }); }
    if ((e.trailTick -= dt) > 0 || !tr.length) return;
    e.trailTick = W.tick;
    const hit = new Set(), dmg = heroStrike(ELF.bow.damage) * W.share;
    for (const o of tr) monsterGrid.forEachTouching(o, W.hit, m => {
        if (hit.has(m) || !m.isAlive || isFlying(m)) return;
        hit.add(m);
        m.takeDamage(dmg);
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, W.color, 2, 50, 0.25, 1.5);
    });
}
// 風痕的樣子：沿著走過的路一條淡青的風帶（深色描邊），上面兩條細白的風紋往前流；越舊越淡越細
function drawWindTrail(ctx, e) {
    const tr = e.trail, W = WIND_TRAIL;
    if (tr.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 1; i < tr.length; i++) {
        const a = tr[i - 1], b = tr[i], k = Math.min(1, b.t / b.life);
        if (!inView(b)) continue;
        // 風帶寬度就是割得到的範圍（hit 的兩倍，碰到帶子就割），越舊越淡；不變窄 —— 舊的那段照樣割得到
        const w = W.hit * 2;
        ctx.globalAlpha = 0.45 * k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = W.edge; ctx.lineWidth = w; ctx.stroke();
        ctx.strokeStyle = W.color; ctx.lineWidth = w * 0.6; ctx.stroke();
    }
    // 風紋：兩條白線在風帶上一段一段往前流
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.4; ctx.setLineDash([6, 10]); ctx.lineDashOffset = -worldTime * 60;
    for (const side of [-3, 3]) {
        ctx.beginPath();
        tr.forEach((o, i) => { const k = Math.min(1, o.t / o.life), y = o.y + side * k; if (i) ctx.lineTo(o.x, y); else ctx.moveTo(o.x, y); });
        ctx.globalAlpha = 0.6; ctx.stroke();
    }
    ctx.restore();
}

// ---------- 弓 ----------
export function bowRange() { return ELF.bow.range; }
const elfTargets = [];
function elfShoot(p, dt) {
    const e = elfState();
    const rate = (elfMoving() ? ELF.bow.movingRate : 1) * (e.galeT > 0 ? GALE_MULT : 1);
    e.bowT -= dt * rate;
    if (e.bowT > 0) return;
    const range = bowRange(), rSq = range * range;
    elfTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, p.pos); if (d <= rSq) elfTargets.push({ m, d }); } });
    if (!elfTargets.length) return;
    // 射最近的；不改成先射首領：被迫先打首領的話身邊的怪清不掉（使用者 2026-12-08 定案，刺客飛刀、袖箭同一條）
    elfTargets.sort((a, b) => a.d - b.d);
    e.bowT = ELF.bow.interval;
    const run = elfMoving();
    fireArrow(p.pos.x, p.pos.y - 8, elfTargets[0].m, run);
    const extra = run ? blessVal('multiShot') : 0;
    if (extra) {
        const t0 = elfTargets[0].m, dx = t0.pos.x - p.pos.x, dy = t0.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1;
        for (let k = 1; k <= extra; k++) {
            const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * MULTI_SHOT.spread;
            fireArrow(p.pos.x - dy / d * side, p.pos.y - 8 + dx / d * side, elfTargets[k % elfTargets.length].m, run);
        }
    }
    Sfx.play('mageBolt');
}
function fireArrow(x, y, target, run) {
    // 月弓（稀有）：在月光圈裡射的換成貫穿的月光矛
    if (bl('moonBow') && inMoon({ x, y })) {
        const at = leadPoint(x, y, target, MOON.spearSpeed);
        gameState.visualEffects.push(new MoonSpear(x, y, Math.atan2(at.y - y, at.x - x), heroStrike(ELF.bow.damage) * MOON_BOW.mult));
        return;
    }
    const aim = leadPoint(x, y, target, ELF.bow.speed);
    const dx = aim.x - x, dy = aim.y - y, d = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / d, y: dy / d };
    const e = elfState();
    const wind = run && bl('windArrow') > 0 && ++e.windN % WIND_ARROW.every === 0;
    const pierce = run && bl('cloudPierce') ? Infinity : 0;
    const dmg = heroStrike(ELF.bow.damage);
    const a = new Arrow(x, y, dir, target, dmg, pierce, run, run && bl('thunderArrow') > 0, bl('windBow') && run, run && bl('noReturn') ? BLESSINGS.noReturn.per : 0);
    a.wind = wind;
    if (run && bl('whistleArrow') && ++e.whistleN % WHISTLE.every === 0) a.whistle = true;
    if (run && bl('orbitArrow') && gameState.player) a.orbit = { t: 0, a0: Math.atan2(dir.y, dir.x), side: Math.random() < 0.5 ? 1 : -1, hit: new Set() };
    if (run && bl('streakArrow')) { a.streak = true; a.streakT = STREAK.drop; a.streakFrom = { x, y }; }
    gameState.visualEffects.push(a);
}
// 疾風箭炸開：幾道青色風刃繞著中心掃一圈，外面一圈風環（ringFrom 倍擴到 R）；風環推到碰到身體才挨（連被射中的那隻）
function windBurst(m, dmg) {
    const W = WIND_ARROW, R = windBurstR(), x = m.pos.x, y = m.pos.y, c = { x, y };
    monsterGrid.forEachTouching(c, R, o => {
        if (o.isAlive) afterDelay(ringReach(c, o, R, W.life, WORLD_FX_RING_EASE, W.ringFrom), () => { if (o.isAlive) o.takeDamage(dmg * W.burstShare); });
    });
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < W.blades; i++) addWorldFx({ kind: 'slash', x, y, r: R * 0.7, a: a0 + i * Math.PI * 2 / W.blades, arc: W.bladeArc, width: W.bladeW, color: W.color, life: W.life });
    addWorldFx({ kind: 'ring', x, y, r0: R * W.ringFrom, r1: R, width: 5, color: W.color, life: W.life });
}

// 箭：直線飛、碰到怪就打（可以穿透）；不用 Projectile 是因為要穿透、要記「是不是移動中射的」
const ARROW_HIT_R = 12, ARROW_LIFE = 0.9, ARROW_TURN = 7;
class Arrow extends TimedEffect {
    constructor(x, y, dir, target, dmg, pierce, run, thunder, homing, chains) {
        super({ x, y }, ARROW_LIFE);
        this.dir = dir; this.target = target; this.dmg = dmg; this.pierce = pierce; this.run = run; this.thunder = thunder; this.homing = homing; this.chains = chains;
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
        if (this.orbit && this.spinAround(dt)) return;
        if (this.streak && (this.streakT -= dt) <= 0) dropStreak(this);
        const step = ELF.bow.speed * dt;
        this.pos.x += this.dir.x * step; this.pos.y += this.dir.y * step;
        monsterGrid.forEachTouching(this.pos, ARROW_HIT_R, m => {
            if (!this.isAlive || !m.isAlive || this.hit.has(m)) return;
            this.hit.add(m);
            this.strike(m);
            if (this.pierce-- <= 0) this.isAlive = false;
        });
    }
    // 繞身箭：繞主角一圈（割碰到的怪）才飛出去，繞完重新對準目標、重新算飛行時間。回傳 true＝還在繞
    spinAround(dt) {
        const O = ORBIT_ARROW, o = this.orbit, p = gameState.player;
        o.t += dt;
        if (o.t >= O.spin || !p) {
            this.orbit = null; this.life = this.duration;
            const t = this.target && this.target.isAlive ? this.target : monsterGrid.nearestShared(this.pos, bowRange());
            if (t) {
                const aim = leadPoint(this.pos.x, this.pos.y, t, ELF.bow.speed), d = Math.hypot(aim.x - this.pos.x, aim.y - this.pos.y) || 1;
                this.dir = { x: (aim.x - this.pos.x) / d, y: (aim.y - this.pos.y) / d }; this.target = t;
            }
            return false;
        }
        const k = o.t / O.spin, r = O.r * Math.min(1, k / O.grow), a = o.a0 + k * Math.PI * 2 * o.side;
        const nx = p.pos.x + Math.cos(a) * r, ny = p.pos.y - 8 + Math.sin(a) * r;
        // 箭身朝著繞的方向（切線）
        this.dir = { x: -Math.sin(a) * o.side, y: Math.cos(a) * o.side };
        this.pos.x = nx; this.pos.y = ny; this.life = this.duration;
        monsterGrid.forEachTouching(this.pos, ARROW_HIT_R, m => {
            if (!m.isAlive || o.hit.has(m)) return;
            o.hit.add(m);
            m.takeDamage(this.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, ARROW_RUN_GLOW, 3, 50, 0.25, 1.8);
        });
        if (this.streak && (this.streakT -= dt) <= 0) dropStreak(this);
        return true;
    }
    strike(m) {
        const dmg = this.dmg;
        m.takeDamage(dmg);
        m.lastArrowHit = true;
        if (this.wind) { this.wind = false; windBurst(m, dmg); }
        if (this.whistle) { this.whistle = false; whistleRing(m); }
        if (this.run && !this.isFork) runHitExtras(this, m);
        if (bl('preyCall') && m.isAlive) markPrey(m);
        if (this.run) {
            if (!m.isAlive) {
                stats().elfBackKills = (stats().elfBackKills || 0) + 1;
            }
            if (bl('hawkWind') && m.isAlive) hawkGust(m);
            // 雙流派「誘敵深入」：追著你的那隻腳下留一個小陷阱
            const e = elfState();
            if (bl('lureTrap') && e.lureCd <= 0) { e.lureCd = LURE_TRAP_EVERY; placeBear(m.pos.x, m.pos.y, LURE_TRAP_SCALE); spawnParticles(m.pos.x, m.pos.y, '#FFCC80', 5, 40, 0.3, 2); }
        }
        if (this.thunder) {
            let left = thunderChains();
            const R = THUNDER_ARROW.chainR;
            monsterGrid.forEachInRadius(m.pos, R, o => {
                if (left <= 0 || o === m || !o.isAlive) return;
                o.takeDamage(dmg * THUNDER_ARROW.share); left--;
                if (inView(m.pos) || inView(o.pos)) gameState.visualEffects.push(new ZapEffect(m.pos, o.pos));
            });
            // 旁邊沒有別隻（單挑首領）：雷從上面劈回牠身上一次。只劈一次、不看張數：多跳幾隻是給怪群的，單隻不能變成張數越多越痛（balance.md 第 4、16 條的取捨）
            if (left === thunderChains() && m.isAlive) {
                m.takeDamage(dmg * THUNDER_ARROW.share);
                if (inView(m.pos)) gameState.visualEffects.push(new ThunderDropEffect(m));
            }
            spawnParticles(m.pos.x, m.pos.y, THUNDER_ARROW.color, 4, 50, 0.3, 2);
        }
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
        // 雷箭身上帶黃色的雷光；移動中射的箭換成青色箭桿＋青光
        const glow = this.thunder ? THUNDER_ARROW.color : this.run ? ARROW_RUN_GLOW : null;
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
        drawShaped(this.isFork ? 'arrowFork' : this.whistle ? 'arrowWhistle' : this.wind ? 'arrowWind' : this.run ? 'arrowRun' : 'arrow', this.pos.x - this.dir.x * 6, this.pos.y - this.dir.y * 6, Math.atan2(this.dir.y, this.dir.x), 0);
    }
}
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
// 岔箭：小一號、白羽青桿
SHAPE_SPRITES.arrowFork = { len: 28 * SPLIT_ARROW.scale, wid: 8 * SPLIT_ARROW.scale, spin: 0, streak: 8, streakColor: ARROW_RUN_GLOW, draw: g => { g.scale(SPLIT_ARROW.scale, SPLIT_ARROW.scale); drawArrowShape(g, '#26A69A', '#E0F2F1'); } };
// 鳴鏑：箭頭後面一顆木頭哨球（兩個哨孔），白羽
SHAPE_SPRITES.arrowWhistle = { len: 30, wid: 10, spin: 0, streak: 18, streakColor: WHISTLE.edge, draw: g => {
    drawArrowShape(g, '#4DB6AC', '#FFFFFF');
    g.fillStyle = '#BCAAA4'; g.beginPath(); g.ellipse(4.5, 0, 3.6, 3.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(3.6, -1.2, 0.8, 0, Math.PI * 2); g.arc(5.6, 1.1, 0.8, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.ellipse(3.8, -2, 1.4, 0.6, -0.4, 0, Math.PI * 2); g.fill();
} };
// 折點建立時就定好（不每格亂跳），慢慢淡掉
class ZapEffect extends TimedEffect {
    constructor(a, b) {
        const D = THUNDER_ZAP;
        super(a, D.time);
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
        this.pts = [];
        for (let i = 0; i <= D.segs; i++) {
            const k = i / D.segs, j = i === 0 || i === D.segs ? 0 : randomInRange(-D.jag, D.jag);
            this.pts.push({ x: a.x + dx * k + nx * j, y: a.y + dy * k + ny * j });
        }
        const at = this.pts[1 + Math.floor(Math.random() * (D.segs - 1))], side = Math.random() < 0.5 ? -1 : 1, len = d * D.forkLen;
        const ux = dx / d, uy = dy / d;
        this.forks = [[at, { x: at.x + (ux + side * nx) * len * D.forkBend, y: at.y + (uy + side * ny) * len * D.forkBend }, { x: at.x + (ux * D.forkAhead + side * nx) * len, y: at.y + (uy * D.forkAhead + side * ny) * len }]];
        this.sparkPhase = Math.random() * Math.PI * 2;
    }
    draw(ctx) {
        const D = THUNDER_ZAP, a = this.life / this.duration, end = this.pts[this.pts.length - 1];
        ctx.save();
        ctx.globalAlpha = a;
        for (const p of [this.pts[0], end]) ctx.drawImage(getGlowSprite(THUNDER_ARROW.color), p.x - D.glow / 2, p.y - D.glow / 2, D.glow, D.glow);
        strokeBolt(ctx, this.pts, this.forks, D);
        strokeSparks(ctx, end, D.spark * (D.sparkFrom + D.sparkGrow * (1 - a)), D, this.sparkPhase);
        ctx.restore();
    }
}

// 劈回的雷：一道從天上折下來的閃電（深色描邊、黃色電身、白芯、外面一層黃光），帶兩條短岔，打中的地方炸開一圈電光；
// 折點建立時就定好（不每格亂跳，看得出是同一道雷），慢慢淡掉
class ThunderDropEffect extends TimedEffect {
    constructor(m) {
        const D = THUNDER_DROP, top = m.pos.y - (m.imageHeight || m.radius * 2) / 2 - D.up;
        super({ x: m.pos.x, y: m.pos.y }, D.time);
        const sx = m.pos.x + D.dx * (Math.random() < 0.5 ? -1 : 1);
        this.pts = [];
        for (let i = 0; i <= D.segs; i++) {
            const k = i / D.segs, j = i === 0 || i === D.segs ? 0 : randomInRange(-D.jag, D.jag);
            this.pts.push({ x: sx + (m.pos.x - sx) * k + j, y: top + (m.pos.y - top) * k });
        }
        this.forks = [];
        for (let f = 0; f < D.forks; f++) {
            const at = this.pts[1 + Math.floor(Math.random() * (D.segs - 2))], side = f % 2 ? 1 : -1, len = (m.pos.y - top) * D.forkLen;
            this.forks.push([at, { x: at.x + side * len * D.forkBendX, y: at.y + len * D.forkBendY }, { x: at.x + side * len, y: at.y + len }]);
        }
        this.sparkPhase = Math.random() * Math.PI * 2;
    }
    draw(ctx) {
        const D = THUNDER_DROP, a = this.life / this.duration, end = this.pts[this.pts.length - 1];
        ctx.save();
        ctx.globalAlpha = a;
        for (const p of [this.pts[Math.floor(this.pts.length / 2)], end]) ctx.drawImage(getGlowSprite(THUNDER_ARROW.color), p.x - D.glow / 2, p.y - D.glow / 2, D.glow, D.glow);
        strokeBolt(ctx, this.pts, this.forks, D);
        // 打中的地方：一圈往外散的電光
        strokeSparks(ctx, end, D.spark * (D.sparkFrom + D.sparkGrow * (1 - a)), D, this.sparkPhase);
        ctx.restore();
    }
}

// ---------- 陷阱：每停下來一次佈一次 ----------
function isFlying(m) { return !!(m.flying || m.config?.flying); }
// 射程內最近的 n 隻怪，近的排前面
function nearestMonsters(pos, range, n) {
    const out = [], rSq = range * range;
    monsterGrid.forEachInRadius(pos, range, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, pos) <= rSq) out.push(m); });
    return out.sort((a, b) => distanceSq(a.pos, pos) - distanceSq(b.pos, pos)).slice(0, n);
}
const TRAP_GLOW = '#FFCC80';
// 停下來一次：佈在腳下的那些（捕獸夾、荊棘叢、地穴、窩弓、落石、彈板、蜂窩、炸蕈、拒馬）佈在每個地點（舊路：連上一次停的地方），
// 丟出去、拉出去的（松果、絆索、滾木、機簧）只從主角這裡出手一次。地穴、窩弓的冷卻一次算，佈在每個地點
function layTraps(p) {
    const e = elfState(), here = { x: p.pos.x, y: p.pos.y }, spots = [here];
    if (bl('oldPath') && e.prevStop) { spots.push(e.prevStop); gameState.visualEffects.push(new OldPathEffect(here, e.prevStop)); }
    e.prevStop = here;
    const pit = bl('trapPit') && e.pitCd <= 0, nest = bl('nestBow') && e.nestCd <= 0;
    if (pit) e.pitCd = PIT.cooldown;
    if (nest) e.nestCd = NEST_BOW.cooldown;
    for (const s of spots) layAt(e, s, pit, nest);
    if (bl('pinecone')) throwPinecones(p);
    if (bl('tripWire')) stretchWire(e, p.pos);
    if (bl('rollingLog')) rollLog(e, p);
    if (bl('springSpike')) fireTrapSpikes(e);
    introduceOnce('trapStop', '停下來佈陷阱', '每停下來一次佈一次陷阱，再跑開讓怪踩', TRAP_GLOW, 'trapper');
}
function layAt(e, s, pit, nest) {
    const S = BEAR_TRAP.spread;
    for (let i = 0; i < bearCount(); i++) placeBear(s.x + (i ? randomInRange(-S, S) : 0), s.y + (i ? randomInRange(-S, S) : 0), 1);
    if (bl('thornBush')) growThorn(s.x, s.y);
    if (pit) digPit(s.x, s.y);
    if (nest) setNestBow(s.x - NEST_BOW.offset, s.y);
    if (bl('rockfall')) hangRocks(e, s);
    if (bl('springBoard')) e.boards.push({ x: s.x + randomInRange(-10, 10), y: s.y + randomInRange(-10, 10), life: BOARD.life, rot: randomInRange(-0.5, 0.5) });
    if (bl('beehive')) addHive(e, s);
    if (bl('puffball')) plantPuffballs(e, s);
    if (bl('stakeWall')) raiseStakes(e, s);
}
// 陷阱抓到一隻怪（夾住、砸中、彈飛、炸開）：月下陷阱在月光圈裡射一圈月光矛；守株朝那隻補一箭
function trapFired(pos, m) {
    if (bl('moonTrap') && inMoon(pos)) moonBurst(pos, MOON_TRAP_SPEARS);
    const p = gameState.player;
    if (bl('waitHunt') && m && m.isAlive && p) { fireArrow(p.pos.x, p.pos.y - 8, m, false); gameState.visualEffects.push(new HuntMarkEffect(m)); }
}

// ---- 捕獸夾 ----
// 彈出去的（連環爆破）：飛 TRAP_THROW.time 秒、沿弧線，落在怪腳下當場夾住
const TRAP_THROW = { time: 0.4, arc: 60, spins: 1.5 };
// 獵場（稀有）補的那個要等被夾的怪走開才會再夾（armT 秒）
const BEAR_REARM = BEAR_TRAP.hold + 0.3;
function placeBear(x, y, scale, from = null, target = null) {
    const t = { x, y, scale, life: BEAR_TRAP.life, armT: 0, chained: false, regrown: false, fly: from ? { x: from.x, y: from.y, t: TRAP_THROW.time, target } : null };
    elfState().traps.push(t);
    return t;
}
function updateBears(dt) {
    const e = elfState();
    for (let i = e.traps.length - 1; i >= 0; i--) {
        const t = e.traps[i];
        t.life -= dt;
        t.armT = Math.max(0, t.armT - dt);
        if (t.life <= 0) { e.traps.splice(i, 1); continue; }
        if (t.fly) {
            const tg = t.fly.target;
            if (tg?.isAlive) { t.x = tg.pos.x; t.y = tg.pos.y; }
            t.fly.t -= dt;
            if (t.fly.t > 0) continue;
            t.fly = null;
            if (tg?.isAlive) { e.traps.splice(i, 1); snapBear(t, tg); continue; }
        }
        if (t.armT > 0) continue;
        if (bl('crawlTrap')) crawlBear(t, dt);
        const R = BEAR_TRAP.trigger * t.scale;
        let hit = null;
        monsterGrid.forEachTouching(t, R, m => {
            if (hit || !m.isAlive || m.stealthed || isFlying(m)) return;
            const rr = R + m.radius * 0.5;
            if (distanceSq(m.pos, t) <= rr * rr) hit = m;
        });
        if (!hit) continue;
        e.traps.splice(i, 1);
        snapBear(t, hit);
    }
}
function snapBear(t, m) {
    const dmg = BEAR_TRAP.damage * t.scale, hold = bearHold();
    m.takeDamage(dmg);
    if (m.isAlive) m.applySlow(1, hold);
    gameState.visualEffects.push(new BearSnapEffect(m, t.scale, !m.isAlive ? BEAR_SNAP.short : hold));
    if (bl('sawJaw') && m.isAlive) elfState().saws.push({ m, t: hold, tick: 0 });
    trapFired(t, m);
    if (bl('caltrop')) scatterCaltrops(t);
    if (bl('hunterNet')) castNet(t, NET_RADIUS);
    if (bl('powderTrap')) { const at = { x: t.x, y: t.y }; afterDelay(m.isAlive ? hold : BEAR_SNAP.short, () => powderBlast(at)); }
    if (bl('chainTrap') && !t.chained) {
        const next = nearestMonsters(t, CHAIN_TRAP_RADIUS, Infinity).find(o => o !== m && !isFlying(o));
        if (next) placeBear(next.pos.x, next.pos.y, 1, t, next).chained = true;
    }
    if (bl('huntingGround') && !t.regrown && t.scale >= 1) {
        const n = placeBear(t.x, t.y, t.scale);
        n.regrown = true; n.armT = BEAR_REARM;
    }
}

// ---- 鐵蒺藜：捕獸夾夾住時撒出去，第一隻踩到的怪被扎 ----
function scatterCaltrops(t) {
    const C = CALTROP, n = caltropCount(), a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
        const a = a0 + i * Math.PI * 2 / n + randomInRange(-0.3, 0.3), d = randomInRange(C.spread[0], C.spread[1]);
        elfState().caltrops.push({ x: t.x + Math.cos(a) * d, y: t.y + Math.sin(a) * d, sx: t.x, sy: t.y, fly: C.fly, life: C.life, rot: Math.random() * Math.PI * 2 });
    }
}
function updateCaltrops(dt) {
    const e = elfState(), C = CALTROP;
    for (let i = e.caltrops.length - 1; i >= 0; i--) {
        const c = e.caltrops[i];
        if (c.fly > 0) { if ((c.fly -= dt) <= 0 && inView(c)) spawnParticles(c.x, c.y, '#A1887F', 3, 30, 0.3, 1.5); continue; }
        if ((c.life -= dt) <= 0) { e.caltrops.splice(i, 1); continue; }
        let hit = null;
        monsterGrid.forEachTouching(c, C.trigger, m => {
            if (hit || !m.isAlive || m.stealthed || isFlying(m)) return;
            const rr = C.trigger + m.radius * 0.5;
            if (distanceSq(m.pos, c) <= rr * rr) hit = m;
        });
        if (!hit) continue;
        e.caltrops.splice(i, 1);
        hit.takeDamage(BEAR_TRAP.damage * C.share);
        if (inView(c)) { spawnParticles(c.x, c.y, '#ECEFF1', 5, 80, 0.3, 2); spawnParticles(c.x, c.y, '#FFE082', 3, 60, 0.25, 1.5); }
    }
}
// 鐵蒺藜（從上面看）：三根鐵刺貼地往外伸（一面亮、一面暗），中間一根朝上的尖刺看成一顆四面的菱形，底下一小片影子
export function drawCaltrop(g) {
    const O = SHAPE_OUTLINE, L = 7.5, W = 2.4;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(0.8, 1.8, 6.8, 4.4, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + Math.PI / 3 + i * Math.PI * 2 / 3, c = Math.cos(a), s = Math.sin(a);
        const tx = c * L, ty = s * L, lx = -s * W, ly = c * W;
        g.fillStyle = '#B0BEC5'; g.strokeStyle = O; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(lx, ly); g.lineTo(tx, ty); g.lineTo(-lx, -ly); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#607D8B'; g.beginPath(); g.moveTo(0, 0); g.lineTo(tx, ty); g.lineTo(-lx, -ly); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(lx, ly); g.lineTo(tx, ty); g.lineTo(-lx, -ly); g.stroke();
    }
    g.lineWidth = 1.1;
    g.fillStyle = '#ECEFF1'; g.beginPath(); g.moveTo(0, -3.4); g.lineTo(-2.8, 0); g.lineTo(0, 0.4); g.closePath(); g.fill();
    g.fillStyle = '#CFD8DC'; g.beginPath(); g.moveTo(0, -3.4); g.lineTo(2.8, 0); g.lineTo(0, 0.4); g.closePath(); g.fill();
    g.fillStyle = '#78909C'; g.beginPath(); g.moveTo(-2.8, 0); g.lineTo(0, 2.6); g.lineTo(2.8, 0); g.lineTo(0, 0.4); g.closePath(); g.fill();
    g.strokeStyle = O; g.beginPath(); g.moveTo(0, -3.4); g.lineTo(2.8, 0); g.lineTo(0, 2.6); g.lineTo(-2.8, 0); g.closePath(); g.stroke();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(-0.8, -1.6, 0.6, 0, Math.PI * 2); g.fill();
}
// 一顆鐵蒺藜的圖（中心在正中間、邊長 CALTROP.size）：戰士撒的鐵蒺藜也貼這張
export function caltropSprite() { return elfSprite('caltrop', CALTROP.size, drawCaltrop); }
export function drawCaltropAt(ctx, base, x, y, rot) {
    const S = CALTROP.size;
    drawImageAt(ctx, base, caltropSprite(), x, y, rot, 1, -S / 2, -S / 2, S, S);
}
// 地上的鐵蒺藜：快沒的時候淡掉
function drawCaltropsGround(ctx, e) {
    const base = ctx.getTransform();
    for (const c of e.caltrops) {
        if (c.fly > 0 || !inView(c)) continue;
        ctx.globalAlpha = Math.min(1, c.life / CALTROP.fade);
        drawCaltropAt(ctx, base, c.x, c.y, c.rot);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(base);
}
// 飛出去的鐵蒺藜：沿小弧線、邊飛邊轉
function drawCaltropsFlying(ctx, e) {
    const C = CALTROP, img = elfSprite('caltrop', C.size, drawCaltrop);
    for (const c of e.caltrops) {
        if (c.fly <= 0) continue;
        const k = 1 - c.fly / C.fly, x = c.sx + (c.x - c.sx) * k, y = c.sy + (c.y - c.sy) * k - Math.sin(k * Math.PI) * C.arc;
        if (!inView({ x, y })) continue;
        ctx.save();
        ctx.translate(x, y); ctx.rotate(c.rot + k * Math.PI * 3);
        ctx.drawImage(img, -C.size / 2, -C.size / 2, C.size, C.size);
        ctx.restore();
    }
}

// ---- 爆裂松果：往射程內怪最擠的地方丟 ----
// 數「最擠」時最多看幾隻怪（每隻再數牠身邊有幾隻）
const CROWD_SAMPLE = 24;
function crowdSpot(pos, range) {
    let best = null, bn = 0;
    const cr = PINECONE.crowd, cSq = cr * cr;
    for (const m of nearestMonsters(pos, range, CROWD_SAMPLE)) {
        let n = 0;
        monsterGrid.forEachInRadius(m.pos, cr, o => { if (o.isAlive && distanceSq(o.pos, m.pos) <= cSq) n++; });
        if (n > bn) { bn = n; best = m; }
    }
    return best;
}
function throwPinecones(p) {
    const e = elfState(), range = bowRange(), S = PINECONE.spread;
    const target = crowdSpot(p.pos, range);
    if (!target) return;
    for (let i = 0; i < blessVal('pinecone'); i++) {
        const ox = i ? randomInRange(-S, S) : 0, oy = i ? randomInRange(-S, S) : 0;
        e.cones.push({ sx: p.pos.x, sy: p.pos.y - 10, x: target.pos.x + ox, y: target.pos.y + oy, ox, oy, t: 0, target, spin: Math.random() * Math.PI * 2 });
    }
}
function updateCones(dt) {
    const e = elfState();
    for (let i = e.cones.length - 1; i >= 0; i--) {
        const c = e.cones[i];
        c.t += dt;
        if (c.target.isAlive) { c.x = c.target.pos.x + c.ox; c.y = c.target.pos.y + c.oy; }
        if (c.t < PINECONE.flight) continue;
        e.cones.splice(i, 1);
        const r = PINECONE.radius, dmg = PINECONE.damage, at = { x: c.x, y: c.y };
        // 亮環從 CONE_BURST.from 倍推到 r（ConeBurstEffect 同一條），推到碰到身體才挨
        monsterGrid.forEachTouching(at, r, m => {
            if (m.isAlive) afterDelay(ringReach(at, m, r, CONE_BURST.time, 1, CONE_BURST.from), () => { if (m.isAlive) m.takeDamage(dmg); });
        });
        gameState.visualEffects.push(new ConeBurstEffect(at, r));
        addShake(2);
        trapFired(c);
    }
}

// ---- 荊棘叢：停下來站一下才長出來 ----
const THORN_LEAF = '#9CCC65';
function growThorn(x, y) {
    elfState().thorns.push({ x, y, r: thornRadius(), life: THORN.life, age: 0, tickT: THORN.tick, rot: Math.random() * Math.PI * 2 });
    spawnParticles(x, y, THORN_LEAF, 10, 60, 0.5, 3);
    introduceOnce('thornBush', '荊棘叢', '每次停下來腳下長出荊棘：叢裡的怪變慢、一直被扎', THORN_LEAF, 'thornBush');
}
function updateThorns(dt) {
    const e = elfState();
    for (let i = e.thorns.length - 1; i >= 0; i--) {
        const t = e.thorns[i];
        t.life -= dt; t.age += dt;
        if (t.life <= 0) { e.thorns.splice(i, 1); continue; }
        t.tickT -= dt;
        if (t.tickT > 0) continue;
        t.tickT = THORN.tick;
        const dmg = THORN.damage;
        monsterGrid.forEachTouching(t, t.r, m => {
            if (!m.isAlive || isFlying(m)) return;
            m.takeDamage(dmg);
            if (m.isAlive) m.applySlow(THORN.slow, THORN.tick + 0.1);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y + 6, THORN_LEAF, 1, 30, 0.3, 2);
        });
    }
}

// ---- 地穴：小怪掉下去，吞滿就封起來 ----
const PIT_DIRT = '#8D6E63';
function digPit(x, y) {
    elfState().pits.push({ x, y, r: PIT.radius, life: PIT.life, left: pitSwallow(), seal: 0, age: 0 });
    spawnParticles(x, y, PIT_DIRT, 12, 70, 0.45, 3);
    introduceOnce('trapPit', '地穴', `小怪走進坑裡就掉下去，吞滿 ${pitSwallow()} 隻封起來`, PIT_DIRT, 'trapPit');
}
function updatePits(dt) {
    const e = elfState();
    for (let i = e.sinks.length - 1; i >= 0; i--) { e.sinks[i].life -= dt; if (e.sinks[i].life <= 0) e.sinks.splice(i, 1); }
    for (let i = e.pits.length - 1; i >= 0; i--) {
        const pit = e.pits[i];
        pit.age += dt;
        if (pit.seal > 0) { pit.seal -= dt; if (pit.seal <= 0) e.pits.splice(i, 1); continue; }
        pit.life -= dt;
        if (pit.life <= 0 || pit.left <= 0) { pit.seal = PIT.seal; spawnParticles(pit.x, pit.y, PIT_DIRT, 8, 50, 0.4, 3); continue; }
        monsterGrid.forEachTouching(pit, pitMouth(pit), m => {
            if (pit.left <= 0 || !m.isAlive || m.stealthed || isFlying(m) || m instanceof BossMonster || m.isElite) return;
            pit.left--;
            if (inView(m.pos) && m.image) e.sinks.push({ m, sprite: m.getCachedSprite ? m.getCachedSprite(m.facingDirection < 0) : m.image, w: m.imageWidth, h: m.imageHeight, px: pit.x, py: pit.y, x0: m.pos.x, y0: m.pos.y, life: PIT.sink });
            // 掉下去就倒（照常掉經驗）
            m.takeDamage(m.currentHealth * 10 + 1);
            spawnParticles(pit.x, pit.y, PIT_DIRT, 6, 50, 0.4, 2.5);
            trapFired(pit);
        });
    }
}

// ---- 窩弓：停下來架一把弩，自己朝射程裡最近的怪連射 ----
const NEST_WOOD = '#8D6E63', NEST_WOOD_DARK = '#5D4037', NEST_ROPE = '#D7B98E', NEST_STEEL = '#B0BEC5', NEST_STRING = '#ECEFF1', NEST_FEATHER = '#FFCC80';
function setNestBow(x, y) {
    elfState().nestBows.push({ x, y, life: NEST_BOW.life, t: 0, a: -Math.PI / 4, kick: 0 });
    spawnParticles(x, y, NEST_WOOD, 8, 60, 0.35, 2.5);
    introduceOnce('nestBow', '窩弓', '停下來架一把窩弓，它自己朝最近的怪連射', NEST_FEATHER, 'nestBow');
}
function updateNestBows(dt) {
    const e = elfState();
    for (let i = e.nestBows.length - 1; i >= 0; i--) {
        const w = e.nestBows[i];
        w.life -= dt; w.kick = Math.max(0, w.kick - dt);
        if (w.life <= 0) { e.nestBows.splice(i, 1); spawnParticles(w.x, w.y - NEST_BOW.lift, NEST_WOOD, 10, 70, 0.5, 2.5); continue; }
        if ((w.t -= dt) > 0) continue;
        const n = blessVal('nestBow'), ox = w.x, oy = w.y - NEST_BOW.lift * NEST_BOW.scale, list = nearestMonsters({ x: ox, y: oy }, NEST_BOW.range, n);
        if (!list.length) continue;
        w.t = NEST_BOW.every; w.kick = NEST_BOW.recoil;
        w.a = Math.atan2(list[0].pos.y - oy, list[0].pos.x - ox);
        for (let k = 0; k < n; k++) {
            const t = list[k % list.length], lap = Math.floor(k / list.length);
            const side = lap ? (lap % 2 ? 1 : -1) * Math.ceil(lap / 2) * NEST_BOW.side : 0;
            const sx = ox - Math.sin(w.a) * side, sy = oy + Math.cos(w.a) * side;
            const dx = t.pos.x - sx, dy = t.pos.y - sy, d = Math.hypot(dx, dy) || 1;
            gameState.visualEffects.push(new Arrow(sx, sy, { x: dx / d, y: dy / d }, t, NEST_BOW.dmg, 0, false, false, false, 0));
        }
    }
}

// ---------- 月光：地上的月光圈，站在圈裡才發威 ----------
const MOON_SILVER = '#E1F5FE', MOON_RIM = '#B3E5FC', MOON_FULL = '#FFF8E1', STAR_GOLD = '#FFF59D', STAR_CORE = '#FFFDE7';
function moonCount() { return 1 + (bl('twinMoon') ? 1 : 0); }
export function moonR() { return MOON.radius * (elfState().fullLeft > 0 ? FULL_MOON.scale : 1); }
function inMoon(pos) { const R = moonR(); return elfState().moons.some(o => distanceSq(o, pos) <= R * R); }
// 兩圈月光（雙月）之間至少隔多遠（半徑的倍數），疊在一起看起來像一圈
const MOON_APART = 1.8;
function updateMoons(dt, p) {
    const e = elfState();
    if (!schoolLearned('moonlight')) { e.moons.length = 0; return; }
    while (e.moons.length < moonCount()) e.moons.push({ x: p.pos.x + e.moons.length * MOON.radius * MOON_APART, y: p.pos.y, a: Math.random() * Math.PI * 2, glow: 0, inside: false });
    const R = moonR();
    for (const o of e.moons) {
        const dx = p.pos.x - o.x, dy = p.pos.y - o.y, d = Math.hypot(dx, dy) || 1;
        const v = Math.min(d, p.moveSpeed * (bl('moonFollow') ? MOON_FOLLOW : MOON.follow) * dt);
        if (d > R * 0.2) { o.x += dx / d * v; o.y += dy / d * v; }
        o.inside = d <= R;
        o.glow += ((o.inside ? 1 : 0) - o.glow) * Math.min(1, dt * 5);
    }
    if (e.moons.length > 1) {
        const [a, b] = e.moons, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, gap = MOON.radius * MOON_APART - d;
        if (gap > 0) { const k = Math.min(gap, MOON.apart * dt) / 2; a.x -= dx / d * k; a.y -= dy / d * k; b.x += dx / d * k; b.y += dy / d * k; }
    }
    if (e.scorched.length) updateScorch(e, dt);
    if (gameState.betweenWaves) return;
    if (bl('fullMoon')) {
        if (e.fullLeft > 0) e.fullLeft = Math.max(0, e.fullLeft - dt);
        else if ((e.fullT -= dt) <= 0) {
            e.fullT = FULL_MOON.every; e.fullLeft = fullMoonTime();
            for (const o of e.moons) addWorldFx({ kind: 'ring', x: o.x, y: o.y, r0: R, r1: R * FULL_MOON.scale, width: 6, color: MOON_FULL, life: 0.5 });
        }
    }
    if (bl('moonArrow')) { e.moonT -= dt; if (e.moonT <= 0) { e.moonT = BLESSINGS.moonArrow.per; for (const o of e.moons) moonBeam(o); } }
    if (bl('eclipse')) updateEclipse(e, dt);
    const inside = e.moons.filter(o => o.inside);
    if (bl('jadeRabbit')) updateRabbit(e, inside, R, dt); else e.rabbit = null;
    // 歸月：在圈外待過一下、走回圈裡的那一刻
    if (!inside.length) e.outT += dt;
    else { if (!e.wasInside && e.outT >= MOON_ENTRY.rearm && bl('moonReentry')) reenterMoon(p); e.outT = 0; }
    e.wasInside = inside.length > 0;
    if (!inside.length) return;
    introduceOnce('moonlight', '月光', '站在月光圈裡：圈裡的怪被灼燒，月光矛往外射', MOON_SILVER, 'moonlight');
    if ((e.burnT -= dt) <= 0) {
        e.burnT = MOON.tick;
        const dmg = MOON.burn;
        for (const o of inside) monsterGrid.forEachTouching(o, R, m => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (bl('moonScorch')) scorch(e, m, true);
            if (bl('moonIce') && m.isAlive) chillMoon(e, m);
            if (Math.random() < MOON_MOTE_CHANCE && inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, MOON_SILVER, 1, 25, 0.5, 2);
        });
    }
    if ((e.spearT -= dt) <= 0) { e.spearT = MOON.spearEvery; for (const o of inside) fireSpears(o, R); }
    if (bl('tide') && (e.tideT -= dt) <= 0) { e.tideT = tideEvery(); for (const o of inside) tideWave(o, R); }
    if (bl('starfall')) {
        e.starAcc += dt * blessVal('starfall');
        while (e.starAcc >= 1) { e.starAcc--; dropStar(inside[Math.floor(Math.random() * inside.length)], R); }
    }
    if (bl('moonBlade')) updateMoonBlades(e, inside, R, dt);
    if (bl('crescentWave') && (e.crescentT -= dt) <= 0) { e.crescentT = crescentEvery(); crescentFrom(inside[0]); }
    if (bl('constellation') && (e.starT -= dt) <= 0) { e.starT = constelEvery(); markStar(e, inside, R); }
    if (bl('moonHalo') && (e.haloT -= dt) <= 0) { e.haloT = haloEvery(); for (const o of inside) gameState.visualEffects.push(new MoonHaloEffect(o, R)); }
    // 站在圈裡時，月光從地上往上飄（看得出「站對地方了」）
    e.moteT = (e.moteT || 0) - dt;
    if (e.moteT <= 0) { e.moteT = MOON_MOTE_EVERY; for (const o of inside) if (inView(o)) spawnParticles(o.x + randomInRange(-R, R) * 0.7, o.y + randomInRange(-R, R) * 0.7, MOON_SILVER, 1, 15, 0.9, 2.5); }
}
const MOON_MOTE_CHANCE = 0.15, MOON_MOTE_EVERY = 0.08;
// 月光矛：從圈心往圈外最近的怪射，貫穿一路上的怪；怪比矛少，同一隻的第二、三支從兩側錯開出手、照樣對準牠。
// 一次打好幾隻的攻擊，單挑時數量不能縮水：扇形散開的話只剩一隻首領時十幾支矛只有正中一兩支打得到
function fireSpears(o, R) {
    const n = moonSpears(), list = nearestMonsters(o, MOON.spearRange, n);
    if (!list.length) return;
    const dmg = MOON.spear;
    for (let i = 0; i < n; i++) {
        const t = list[i % list.length], lap = Math.floor(i / list.length);
        const a0 = Math.atan2(t.pos.y - o.y, t.pos.x - o.x), side = lap ? (lap % 2 ? 1 : -1) * Math.ceil(lap / 2) * SPEAR_SIDE : 0;
        const sx = o.x + Math.cos(a0) * R * 0.3 - Math.sin(a0) * side, sy = o.y + Math.sin(a0) * R * 0.3 + Math.cos(a0) * side;
        gameState.visualEffects.push(new MoonSpear(sx, sy, Math.atan2(t.pos.y - sy, t.pos.x - sx), dmg));
    }
}
const SPEAR_SIDE = 9;
// 往四周射一圈（月下陷阱）
function moonBurst(pos, n) {
    const dmg = MOON.spear, a0 = Math.random() * Math.PI;
    for (let i = 0; i < n; i++) gameState.visualEffects.push(new MoonSpear(pos.x, pos.y, a0 + i * Math.PI * 2 / n, dmg));
}
// 浪從 TIDE.from 倍推到 R（TideEffect 同一條），浪頭碰到牠的身體才打、才推
function tideWave(o, R) {
    const f = CONFIG.nova.knockbackFriction, c = { x: o.x, y: o.y };
    monsterGrid.forEachTouching(c, R, m => {
        if (!m.isAlive) return;
        afterDelay(ringReach(c, m, R, TIDE.time, 1, TIDE.from), () => {
            if (!m.isAlive) return;
            m.takeDamage(TIDE.damage);
            if (!m.isAlive) return;
            // 擊退初速 v 每秒乘 (1 - f·dt) 衰減，總共推開 v / f 格：要推到圈外 out 格，初速就是距離 × f
            const dx = m.pos.x - c.x, dy = m.pos.y - c.y, d = Math.hypot(dx, dy) || 1, v = Math.max(0, R - d + TIDE.out) * f;
            m.knockVel = { x: dx / d * v, y: dy / d * v };
        });
    });
    gameState.visualEffects.push(new TideEffect(c, R));
}
// 星落：落在圈裡的怪身上，圈裡沒有就砸月光矛射程裡最近的那隻。
// 圈外只找兩倍圈半徑的話，單挑首領時首領很少走進主角腳下，四張星落打首領是 0%（實測，第 16 條）
function dropStar(o, R) {
    const rSq = R * R, pool = [];
    monsterGrid.forEachInRadius(o, R, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, o) <= rSq) pool.push(m); });
    const t = pool.length ? pool[Math.floor(Math.random() * pool.length)] : nearestMonsters(o, MOON.spearRange, 1)[0];
    if (!t) return;
    const dmg = MOON.spear * STARFALL.mult;
    gameState.visualEffects.push(new StarfallEffect(t));
    afterDelay(STAR_FALL.time, () => {
        const c = t.isAlive ? { x: t.pos.x, y: t.pos.y } : t.pos;
        // 星光從 STAR_BURST.from 倍炸到 STARFALL.r（StarBurstEffect 同一條），碰到身體才挨
        const at = { x: c.x, y: c.y };
        monsterGrid.forEachTouching(at, STARFALL.r, m => {
            if (m.isAlive) afterDelay(ringReach(at, m, STARFALL.r, STAR_BURST.time, 1, STAR_BURST.from), () => { if (m.isAlive) m.takeDamage(dmg); });
        });
        gameState.visualEffects.push(new StarBurstEffect(at));
    });
}

// ---------- 陷阱、月光的畫法 ----------
// 預先畫好的貼圖：每個單位畫成 ELF_PX 倍大
const ELF_PX = 3;
const elfSprites = spriteCache();
function elfSprite(key, size, draw) {
    return elfSprites.get(key) || elfSprites.canvas(key, size * ELF_PX, size * ELF_PX, (g, c) => {
        g.translate(c.width / 2, c.height / 2); g.scale(ELF_PX, ELF_PX);
        g.lineJoin = 'round'; g.lineCap = 'round';
        draw(g);
    });
}
// 捕獸夾（張開）：左右兩片張開的鐵顎（C 形、中間上下留開口，不畫一整圈：一整圈的同心圓看起來像準星），
// 鐵顎內側一排大白牙；橫的一根彈簧桿、兩頭捲著彈簧；底下一塊深色底板、中間黃銅踏板；右下一截鐵鏈拴在木樁上
const BEAR_JAW = { outer: 13, inner: 9.2, span: 2.35, teeth: 6, toothIn: 4.6, toothW: 0.2 };
function drawBearOpen(g) {
    const O = SHAPE_OUTLINE, J = BEAR_JAW;
    g.strokeStyle = O; g.lineWidth = 1.1;
    for (let i = 0; i < 3; i++) { g.fillStyle = '#90A4AE'; g.beginPath(); g.ellipse(8.5 + i * 2.1, 8.5 + i * 1.5, 1.7, 1, 0.6, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#8D6E63'; g.beginPath(); g.arc(14.2, 13, 2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#4E342E'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(0, 0, 8, 6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.lineWidth = 3.4; g.beginPath(); g.moveTo(-15, 0); g.lineTo(15, 0); g.stroke();
    g.strokeStyle = '#78909C'; g.lineWidth = 1.6; g.stroke();
    g.strokeStyle = O; g.lineWidth = 1;
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { g.fillStyle = '#B0BEC5'; g.beginPath(); g.ellipse(s * (11.6 + k * 1.4), 0, 0.9, 2.2, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    for (const s of [-1, 1]) {
        const mid = s > 0 ? 0 : Math.PI, a0 = mid - J.span / 2, a1 = mid + J.span / 2;
        g.fillStyle = '#B0BEC5'; g.strokeStyle = O; g.lineWidth = 1.3;
        g.beginPath(); g.arc(0, 0, J.outer, a0, a1); g.arc(0, 0, J.inner, a1, a0, true); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#FFFFFF'; g.lineWidth = 1;
        for (let k = 0; k < J.teeth; k++) {
            const a = a0 + (a1 - a0) * (k + 0.5) / J.teeth;
            g.beginPath(); g.moveTo(Math.cos(a - J.toothW) * J.inner, Math.sin(a - J.toothW) * J.inner); g.lineTo(Math.cos(a) * J.toothIn, Math.sin(a) * J.toothIn); g.lineTo(Math.cos(a + J.toothW) * J.inner, Math.sin(a + J.toothW) * J.inner); g.closePath(); g.fill(); g.stroke();
        }
        g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 0.9;
        g.beginPath(); g.arc(0, 0, J.outer - 1.2, a0 + 0.3, a0 + 1.1); g.stroke();
    }
    g.fillStyle = '#C8A55A'; g.strokeStyle = O; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, 0, 2.8, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(-0.9, -0.9, 0.9, 0, Math.PI * 2); g.fill();
}
// 捕獸夾（夾住）：兩片鐵顎立起來合上，從上面看是一道鐵條、中間鋸齒交錯
function drawBearClosed(g) {
    const O = SHAPE_OUTLINE;
    g.strokeStyle = O; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 0, 10.5, 7, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#546E7A'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#90A4AE'; g.strokeStyle = O; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, 0, 12.5, 4.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#ECEFF1'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-10, 0);
    for (let k = 0; k < 8; k++) g.lineTo(-10 + (k + 0.5) * 2.5, k % 2 ? 2.4 : -2.4);
    g.lineTo(10, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#78909C';
    for (const s of [-1, 1]) { g.beginPath(); g.arc(s * 13, 0, 2, 0, Math.PI * 2); g.fill(); g.stroke(); }
}
// 松果：一顆褐色的毬果，一層層鱗片往下疊（上面的先畫、下面的蓋上去），鱗片尖端一點金色松脂
function drawPinecone(g) {
    const O = SHAPE_OUTLINE;
    g.strokeStyle = O; g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, -8); g.lineTo(1, -10.8); g.stroke();
    g.strokeStyle = '#6D4C41'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#5D4037'; g.strokeStyle = O; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, 0, 5.8, 8.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    const rows = [[-6, 3, 3.6], [-3, 4, 5], [0, 4, 5.4], [3, 4, 5], [6, 3, 3.6]];
    g.lineWidth = 1;
    rows.forEach(([y, n, hw], r) => {
        for (let k = 0; k < n; k++) {
            const x = -hw + 2 * hw * (k + 0.5) / n;
            g.fillStyle = r % 2 ? '#8D6E63' : '#A1887F';
            g.beginPath(); g.moveTo(x - 1.7, y - 1.3); g.quadraticCurveTo(x, y + 2.8, x + 1.7, y - 1.3); g.closePath(); g.fill(); g.stroke();
            g.fillStyle = '#FFD54F'; g.beginPath(); g.arc(x, y + 1.2, 0.45, 0, Math.PI * 2); g.fill();
        }
    });
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 0.9;
    g.beginPath(); g.ellipse(-2.2, -2, 1.2, 3.6, 0.25, 0, Math.PI * 2); g.stroke();
}
// 荊棘叢：地上一圈深綠的影子，九條藤蔓從中間彎出去，每條帶三根淡黃的刺、一片葉子
function drawThornBush(g) {
    const O = SHAPE_OUTLINE, N = 9;
    g.fillStyle = 'rgba(46, 85, 30, 0.5)';
    g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
    const quad = (t, cx, cy, ex, ey) => ({ x: 2 * (1 - t) * t * cx + t * t * ex, y: 2 * (1 - t) * t * cy + t * t * ey, tx: 2 * (1 - t) * cx + 2 * t * (ex - cx), ty: 2 * (1 - t) * cy + 2 * t * (ey - cy) });
    for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2 + (i % 2) * 0.2, L = 23 + (i % 3) * 3, bend = (i % 2 ? 1 : -1) * 0.6;
        const ex = Math.cos(a) * L, ey = Math.sin(a) * L, cx = Math.cos(a + bend) * L * 0.55, cy = Math.sin(a + bend) * L * 0.55;
        // 藤蔓細、顏色深：粗的淺綠條看起來像竹竿
        g.strokeStyle = O; g.lineWidth = 2.8; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
        g.strokeStyle = i % 3 ? '#33691E' : '#558B2F'; g.lineWidth = 1.4; g.stroke();
        for (const [t, side] of [[0.38, 1], [0.62, -1], [0.86, 1]]) {
            const q = quad(t, cx, cy, ex, ey), tl = Math.hypot(q.tx, q.ty) || 1, nx = -q.ty / tl * side, ny = q.tx / tl * side, ux = q.tx / tl, uy = q.ty / tl;
            g.fillStyle = '#E6EE9C'; g.strokeStyle = O; g.lineWidth = 0.9;
            g.beginPath(); g.moveTo(q.x - ux * 1.4, q.y - uy * 1.4); g.lineTo(q.x + nx * 3.6 + ux * 0.8, q.y + ny * 3.6 + uy * 0.8); g.lineTo(q.x + ux * 1.4, q.y + uy * 1.4); g.closePath(); g.fill(); g.stroke();
        }
        const q = quad(0.5, cx, cy, ex, ey), la = Math.atan2(q.ty, q.tx) + (i % 2 ? 0.9 : -0.9);
        g.save(); g.translate(q.x, q.y); g.rotate(la);
        g.fillStyle = '#7CB342'; g.strokeStyle = O; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(3, -2.4, 6.5, 0); g.quadraticCurveTo(3, 2.4, 0, 0); g.closePath(); g.fill(); g.stroke();
        g.restore();
    }
    g.fillStyle = '#33691E'; g.strokeStyle = O; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, 0, 3.4, 0, Math.PI * 2); g.fill(); g.stroke();
}
// 月光矛：細長的銀色矛桿、新月形的刃，尾巴一截淡藍的光帶
function drawMoonSpear(g) {
    const O = SHAPE_OUTLINE;
    g.lineWidth = 1.3; g.strokeStyle = O;
    g.fillStyle = MOON_RIM;
    g.beginPath(); g.moveTo(-17, -2.6); g.quadraticCurveTo(-13, 0, -17, 2.6); g.lineTo(-11, 0.9); g.lineTo(-11, -0.9); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ECEFF1';
    g.beginPath(); g.rect(-12, -0.9, 18, 1.8); g.fill(); g.stroke();
    g.fillStyle = MOON_SILVER;
    g.beginPath(); g.moveTo(4.5, -4.8); g.quadraticCurveTo(13, -3.6, 16.5, 0); g.quadraticCurveTo(13, 3.6, 4.5, 4.8); g.quadraticCurveTo(10, 0, 4.5, -4.8); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(7, -3.2); g.quadraticCurveTo(12.5, -2.4, 15, -0.4); g.stroke();
}
SHAPE_SPRITES.moonSpear = { len: 36, wid: 12, spin: 0, streak: 18, streakColor: MOON_RIM, draw: drawMoonSpear };
// 新月：外圈右半圓、內圈往右縮的半個橢圓
function crescentPath(ctx, x, y, r, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); ctx.ellipse(0, 0, r * 0.45, r, 0, Math.PI / 2, -Math.PI / 2, true); ctx.closePath();
    ctx.restore();
}
function starPath(ctx, x, y, r, rot) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath();
}
// 月光圈：一圈照亮地面的藍白月光（疊加上去、地板跟著變亮，不是蓋一層灰），中間一團較亮的光、圈邊更亮；
// 圈邊兩道環、一圈慢慢轉的虛線符文、六個新月繞著轉；主角站進去就變亮，滿月時偏暖白
const MOON_GLYPHS = 6, MOON_SPIN = 0.3, MOON_GLYPH_SIZE = 7;
function drawMoon(ctx, o, R, full) {
    const glow = 0.35 + 0.65 * o.glow, rgb = full ? '255,236,170' : '110,170,255';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grd = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, R);
    grd.addColorStop(0, `rgba(${rgb},${0.16 + 0.14 * glow})`);
    grd.addColorStop(0.6, `rgba(${rgb},${0.08 + 0.08 * glow})`);
    grd.addColorStop(0.92, `rgba(${rgb},${0.16 + 0.18 * glow})`);
    grd.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(o.x, o.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.6; ctx.lineWidth = 4; ctx.strokeStyle = SHAPE_OUTLINE; ctx.stroke();
    ctx.globalAlpha = 0.5 + 0.5 * glow; ctx.lineWidth = 2; ctx.strokeStyle = full ? MOON_FULL : MOON_SILVER; ctx.stroke();
    ctx.lineWidth = 1.4; ctx.strokeStyle = MOON_RIM; ctx.setLineDash([3, 7]); ctx.lineDashOffset = -worldTime * 8;
    ctx.beginPath(); ctx.arc(o.x, o.y, R * 0.86, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = full ? MOON_FULL : MOON_SILVER; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
    for (let i = 0; i < MOON_GLYPHS; i++) {
        const a = worldTime * MOON_SPIN + i * Math.PI * 2 / MOON_GLYPHS;
        crescentPath(ctx, o.x + Math.cos(a) * R * 0.93, o.y + Math.sin(a) * R * 0.93, MOON_GLYPH_SIZE, a + Math.PI);
        ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
// 地穴：一圈土堆、裡面黑到深棕的坑、邊上幾顆石頭；坑上方一排小點是還能吞幾隻。封起來時坑從邊往中間填平
// 坑畫成正圓：洞口半徑 pitMouth（挖開的 PIT_OPEN 秒從 0 長到 pit.r；碰到洞口的怪掉下去），外圈土堆 PIT_RIM 倍、石頭在 PIT_STONE_AT 倍
// 坑壁：上緣是背光的內壁（PIT_WALL_DARK），下緣唇口受光（PIT_LIP），看得出深度
const PIT_STONES = 6, PIT_RIM = 1.3, PIT_STONE_AT = 1.15, PIT_OPEN = 0.25, PIT_PIP = { r: 2.2, gap: 6 };
const PIT_WALL_DARK = 'rgba(0, 0, 0, 0.45)', PIT_LIP = '#A1887F', PIT_MOUND_LIGHT = '#8D6E63';
function pitMouth(pit) { return pit.r * Math.min(1, pit.age / PIT_OPEN); }
function drawPit(ctx, pit) {
    const sealK = pit.seal > 0 ? 1 - pit.seal / PIT.seal : 0;
    const r = pitMouth(pit), x = pit.x, y = pit.y;
    if (r <= 0) return;
    ctx.save();
    ctx.globalAlpha = pit.seal > 0 ? Math.min(1, pit.seal / PIT.seal * 2) : 1;
    ctx.fillStyle = '#6D4C41'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r * PIT_RIM, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // 土堆的亮面（左上）
    ctx.strokeStyle = PIT_MOUND_LIGHT; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, r * (PIT_RIM + 1) / 2, Math.PI * 0.95, Math.PI * 1.6); ctx.stroke();
    const ir = r * (1 - sealK);
    if (ir > 1) {
        const grd = ctx.createRadialGradient(x, y + ir * 0.2, ir * 0.1, x, y, ir);
        grd.addColorStop(0, '#0B0810'); grd.addColorStop(1, '#3E2723');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(x, y, ir, 0, Math.PI * 2); ctx.fill();
        // 上緣內壁背光：一道月牙形的暗影；下緣唇口受光
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, ir, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = PIT_WALL_DARK;
        ctx.beginPath(); ctx.arc(x, y, ir, 0, Math.PI * 2); ctx.arc(x, y + ir * 0.35, ir, 0, Math.PI * 2, true); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#4E342E'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, ir, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = PIT_LIP; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x, y, ir, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    }
    ctx.fillStyle = '#9E9E9E'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
    for (let i = 0; i < PIT_STONES; i++) {
        const a = i * Math.PI * 2 / PIT_STONES + 0.4;
        ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * r * PIT_STONE_AT, y + Math.sin(a) * r * PIT_STONE_AT, 2.6 + (i % 2), 1.8, a, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    if (pit.seal <= 0) {
        const n = pit.left, w = (n - 1) * PIT_PIP.gap, py = y - r * PIT_RIM - 6;
        ctx.fillStyle = '#FFE0B2'; ctx.lineWidth = 1;
        for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(x - w / 2 + i * PIT_PIP.gap, py, PIT_PIP.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
    ctx.restore();
}
// 掉進坑裡的怪：往下沉，坑口那條線以下的部分被切掉（看起來是掉進洞裡）
function drawSink(ctx, s) {
    const k = 1 - s.life / PIT.sink, x = s.x0 + (s.px - s.x0) * Math.min(1, k * 3), top = s.py - s.h * 1.5;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - s.w, top - s.h, s.w * 2, s.py - top + s.h); ctx.clip();
    ctx.globalAlpha = 1 - k * 0.6;
    const y = s.py - s.h / 2 + s.h * k * 1.1;
    ctx.drawImage(s.sprite, x - s.w / 2, y - s.h / 2, s.w, s.h);
    ctx.restore();
}
// 窩弓：三根木棍綁成的腳架，頂上一把弩繞著綁繩轉向牠射的那隻；弩身木頭、鐵弩臂、白弦、上好一支橘羽短矢。
// 剛射完往後一縮、弦拉直、矢沒了，重新上矢的那半段才看得到下一支；架下去時彈出來，快拆的時候變淡
function drawNestBow(ctx, w) {
    const O = SHAPE_OUTLINE, age = NEST_BOW.life - w.life, pop = Math.min(1, age / 0.18), L = NEST_BOW.lift;
    ctx.save();
    ctx.globalAlpha = Math.min(1, w.life / 0.4);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(w.x, w.y, 15, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(w.x, w.y); ctx.scale(pop * NEST_BOW.scale, pop * NEST_BOW.scale);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const [fx, fy] of NEST_LEGS) {
        ctx.strokeStyle = O; ctx.lineWidth = 4.6; ctx.beginPath(); ctx.moveTo(0, -L); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.strokeStyle = NEST_WOOD; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(0, -L); ctx.lineTo(fx, fy); ctx.stroke();
    }
    ctx.strokeStyle = O; ctx.lineWidth = 1.3; ctx.fillStyle = NEST_ROPE;
    ctx.beginPath(); ctx.ellipse(0, -L + 2, 4, 2.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.translate(0, -L); ctx.rotate(w.a);
    const back = w.kick / NEST_BOW.recoil * 3, loaded = w.t < NEST_BOW.every * 0.6;
    ctx.translate(-back, 0);
    // 弩身：一根木頭，尾端加厚的托、底下一點扳機
    ctx.lineWidth = 1.5; ctx.strokeStyle = O;
    ctx.fillStyle = NEST_WOOD; ctx.beginPath(); ctx.roundRect(-12, -2.6, 24, 5.2, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = NEST_WOOD_DARK; ctx.beginPath(); ctx.moveTo(-14, -3.6); ctx.lineTo(-8, -2.6); ctx.lineTo(-8, 2.6); ctx.lineTo(-14, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3, 2.6); ctx.quadraticCurveTo(-3, 6.5, 0, 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-7, -1.2); ctx.lineTo(9, -1.2); ctx.stroke();
    // 弦：上好矢時拉到後面扣住，射完彈直在弩臂上
    const tipX = 8, tipY = 12, nock = loaded ? -5 : tipX + 1;
    ctx.strokeStyle = NEST_STRING; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(tipX, -tipY); ctx.lineTo(nock, 0); ctx.lineTo(tipX, tipY); ctx.stroke();
    // 弩臂：往前彎的一道鐵弓
    for (const [col, lw] of [[O, 4.2], [NEST_STEEL, 2.2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(tipX, -tipY); ctx.quadraticCurveTo(tipX + 9, 0, tipX, tipY); ctx.stroke();
    }
    if (loaded) {
        ctx.strokeStyle = O; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(15, 0); ctx.stroke();
        ctx.strokeStyle = '#A1887F'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(15, 0); ctx.stroke();
        ctx.fillStyle = NEST_STEEL; ctx.strokeStyle = O; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(14, -3); ctx.lineTo(15.5, 0); ctx.lineTo(14, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = NEST_FEATHER;
        ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(-4, -3); ctx.lineTo(-7, -3); ctx.lineTo(-5, 0); ctx.lineTo(-7, 3); ctx.lineTo(-4, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
const NEST_LEGS = [[-11, 2], [11, 2], [2, -4]];
// 夾住的捕獸夾：咬在怪腳上跟著走；剛夾的那一下鐵顎從張開彈到合上，白色的咔一聲
const BEAR_SNAP = { short: 0.6, close: 0.08, flash: 0.15, fade: 0.25 };
class BearSnapEffect extends TimedEffect {
    constructor(m, scale, life) {
        super({ x: m.pos.x, y: m.pos.y }, life);
        this.m = m; this.s = BEAR_TRAP.size * scale;
        this.foot = m.imageHeight ? m.imageHeight * 0.32 : m.radius;
        spawnParticles(m.pos.x, m.pos.y + this.foot, '#ECEFF1', 8, 110, 0.25, 2);
        Sfx.play('hit');
    }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.pos.x = this.m.pos.x; this.pos.y = this.m.pos.y; }
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const age = this.duration - this.life, x = this.pos.x, y = this.pos.y + this.foot, s = this.s;
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / BEAR_SNAP.fade);
        const img = age < BEAR_SNAP.close ? elfSprite('bearOpen', BEAR_TRAP.size, drawBearOpen) : elfSprite('bearShut', BEAR_TRAP.size, drawBearClosed);
        ctx.drawImage(img, x - s / 2, y - s / 2, s, s);
        if (age < BEAR_SNAP.flash) {
            const k = age / BEAR_SNAP.flash;
            ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5;
            for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(x, y, s * (0.45 + 0.3 * k), sd > 0 ? -0.9 : Math.PI - 0.9, sd > 0 ? 0.9 : Math.PI + 0.9); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 松果炸開：金橘的光、一圈亮環，八片鱗片往外飛邊飛邊轉
const CONE_BURST = { time: 0.45, chips: 8, from: 0.3 };
class ConeBurstEffect extends TimedEffect {
    constructor(pos, r) {
        super({ x: pos.x, y: pos.y }, CONE_BURST.time); this.r = r; this.a0 = Math.random() * Math.PI;
        if (inView(pos)) { spawnParticles(pos.x, pos.y, '#8D6E63', 12, 150, 0.5, 3); spawnParticles(pos.x, pos.y, '#FFD54F', 8, 110, 0.4, 2.5); }
        Sfx.play('nova');
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y, r = this.r;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.9;
        const g = r * 2.2 * (0.4 + 0.6 * k);
        ctx.drawImage(getGlowSprite('#FFB300'), x - g / 2, y - g / 2, g, g);
        ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 5 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(x, y, r * (CONE_BURST.from + (1 - CONE_BURST.from) * k), 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (let i = 0; i < CONE_BURST.chips; i++) {
            const a = this.a0 + i * Math.PI * 2 / CONE_BURST.chips, d = r * (0.2 + 0.9 * k);
            ctx.save(); ctx.translate(x + Math.cos(a) * d, y + Math.sin(a) * d); ctx.rotate(a + k * 8);
            ctx.fillStyle = i % 2 ? '#8D6E63' : '#A1887F';
            ctx.beginPath(); ctx.moveTo(-3, -2); ctx.quadraticCurveTo(0, 4.5, 3, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }
}
// 月光矛：直線飛，貫穿一路上的怪（每隻打一次）
const SPEAR_HIT_R = 10;
class MoonSpear extends TimedEffect {
    constructor(x, y, a, dmg) {
        super({ x, y }, MOON.spearRange / MOON.spearSpeed);
        this.dir = { x: Math.cos(a), y: Math.sin(a) }; this.dmg = dmg; this.hit = new Set();
        this.turns = bl('moonReturn') * MOON_RETURN.per;
    }
    update(dt) {
        super.update(dt);
        // 回月：飛到盡頭掉頭，再飛一趟
        if (!this.isAlive && this.turns > 0) {
            this.turns--; this.isAlive = true; this.life = this.duration; this.hit.clear();
            this.dir.x = -this.dir.x; this.dir.y = -this.dir.y;
            if (inView(this.pos)) gameState.visualEffects.push(new MoonTurnEffect(this.pos, Math.atan2(this.dir.y, this.dir.x)));
        }
        if (!this.isAlive) return;
        this.pos.x += this.dir.x * MOON.spearSpeed * dt; this.pos.y += this.dir.y * MOON.spearSpeed * dt;
        monsterGrid.forEachTouching(this.pos, SPEAR_HIT_R, m => {
            if (!m.isAlive || this.hit.has(m)) return;
            const rr = SPEAR_HIT_R + m.radius;
            if (distanceSq(m.pos, this.pos) > rr * rr) return;
            this.hit.add(m);
            m.takeDamage(this.dmg);
            if (!m.isAlive && bl('moonCrystal')) growCrystal(m.pos);
            if (bl('moonMoth')) { const e = elfState(); if (++e.mothN % MOTH.every === 0) e.moths.push({ x: m.pos.x, y: m.pos.y, life: mothLife(), a: Math.random() * Math.PI * 2, side: Math.random() < 0.5 ? 1 : -1, ph: Math.random() * 6, hits: new Map() }); }
            if (bl('moonScorch')) scorch(elfState(), m, false);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, MOON_RIM, 3, 50, 0.3, 2);
        });
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const g = 30;
        ctx.globalAlpha = 0.7;
        ctx.drawImage(getGlowSprite(MOON_RIM), this.pos.x - g / 2, this.pos.y - g / 2, g, g);
        ctx.globalAlpha = 1;
        drawShaped('moonSpear', this.pos.x, this.pos.y, Math.atan2(this.dir.y, this.dir.x), 0);
    }
}
// 回月的折返：一彎銀月（深色描邊、內緣一道白光）在折返處轉半圈、角朝新的方向，邊轉邊淡
class MoonTurnEffect extends TimedEffect {
    constructor(pos, a) {
        super(pos, MOON_RETURN.flash); this.a = a;
        spawnParticles(pos.x, pos.y, MOON_SILVER, 5, 60, 0.35, 2);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const k = 1 - this.life / this.duration, ease = 1 - (1 - k) * (1 - k), r = MOON_RETURN.size * (0.7 + 0.3 * ease);
        // 新月：外圓半徑 r、內圓往角的方向偏 r/2，兩圓交在 (r/4, ±0.97r)
        const t = Math.acos(0.25), u = Math.PI - Math.acos(0.25);
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y); ctx.rotate(this.a + Math.PI * (1 - ease));
        ctx.globalAlpha = 0.5 * (1 - k);
        ctx.drawImage(getGlowSprite(MOON_RIM), -r * 2, -r * 2, r * 4, r * 4);
        ctx.globalAlpha = 1 - k * k;
        ctx.beginPath(); ctx.arc(0, 0, r, t, Math.PI * 2 - t); ctx.arc(r / 2, 0, r, Math.PI + u, Math.PI - u, true); ctx.closePath();
        ctx.fillStyle = MOON_SILVER; ctx.fill();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.72, Math.PI * 0.7, Math.PI * 1.3); ctx.stroke();
        ctx.restore();
    }
}
// 潮汐：從圈裡往外推的一道浪，浪頭淡青、外緣一圈白色浪花
class TideEffect extends TimedEffect {
    constructor(o, R) { super({ x: o.x, y: o.y }, TIDE.time); this.R = R; }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const k = 1 - this.life / this.duration, r = this.R * (TIDE.from + (1 - TIDE.from) * k);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#B2EBF2'; ctx.lineWidth = 12 * (1 - k) + 2;
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 7]); ctx.lineDashOffset = -k * 30;
        ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r + 6 * (1 - k) + 3, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 星落：一顆金白的星從天上斜斜落下、拖一道光尾，地上的影子越來越大；落地炸成一朵四角的星光
const STAR_FALL = { time: 0.45, height: 170, drift: 40, r: 6, trail: 34 };
class StarfallEffect extends TimedEffect {
    constructor(t) { super({ x: t.pos.x, y: t.pos.y }, STAR_FALL.time); this.t = t; this.rot = Math.random() * Math.PI; }
    update(dt) {
        super.update(dt);
        if (this.t.isAlive) { this.pos.x = this.t.pos.x; this.pos.y = this.t.pos.y; }
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const k = 1 - this.life / this.duration, x = this.pos.x + STAR_FALL.drift * (1 - k), y = this.pos.y - STAR_FALL.height * (1 - k);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y + 4, 3 + 7 * k, 1.5 + 2.5 * k, 0, 0, Math.PI * 2); ctx.fill();
        const tx = STAR_FALL.drift / STAR_FALL.height * STAR_FALL.trail, ty = STAR_FALL.trail;
        const grd = ctx.createLinearGradient(x, y, x + tx, y - ty);
        grd.addColorStop(0, STAR_GOLD); grd.addColorStop(1, 'rgba(255,245,157,0)');
        ctx.strokeStyle = grd; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + tx, y - ty); ctx.stroke();
        const g = 26;
        ctx.globalAlpha = 0.8; ctx.drawImage(getGlowSprite(STAR_GOLD), x - g / 2, y - g / 2, g, g); ctx.globalAlpha = 1;
        starPath(ctx, x, y, STAR_FALL.r, this.rot + k * 4);
        ctx.fillStyle = STAR_CORE; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.restore();
    }
}
// 星落炸開：四角星光的尖從 from 倍長到 STARFALL.r（炸到的範圍）
const STAR_BURST = { time: 0.35, from: 0.5 };
class StarBurstEffect extends TimedEffect {
    constructor(pos) {
        super({ x: pos.x, y: pos.y }, STAR_BURST.time);
        if (inView(pos)) spawnParticles(pos.x, pos.y, STAR_GOLD, 10, 120, 0.4, 2.5);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y, r = STARFALL.r * (STAR_BURST.from + (1 - STAR_BURST.from) * k);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite(STAR_GOLD), x - r * 1.5, y - r * 1.5, r * 3, r * 3);
        ctx.fillStyle = STAR_CORE; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.22 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// ---------- 雙流派「鷹隨風」：跑著射中的怪，最近一隻歇夠了的鷹衝過去抓一下 ----------
function hawkGust(m) {
    let best = null, bd = Infinity;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Companion) || s.kind !== 'hawk' || s.gustAt > worldTime) continue;
        const d = distanceSq(s.pos, m.pos);
        if (d < bd) { bd = d; best = s; }
    }
    if (!best) return;
    best.gustAt = worldTime + HAWK_WIND.every;
    const from = { x: best.pos.x, y: best.pos.y };
    best.pos.x = m.pos.x; best.pos.y = m.pos.y - m.radius;
    best.target = m;
    best.attackTarget();
    gameState.visualEffects.push(new HawkGustEffect(best, from));
}
// 鷹衝過去的那一下：從原本的位置到怪身上一道青色的風（深色描邊），風上兩個白色小漩，沿路兩個鷹的殘影
class HawkGustEffect extends TimedEffect {
    constructor(hawk, from) {
        super(from, HAWK_WIND.time);
        this.to = { x: hawk.pos.x, y: hawk.pos.y };
        this.sprite = hawk.getCachedSprite(this.to.x < from.x);
        this.w = hawk.imageWidth; this.h = hawk.imageHeight;
        if (inView(this.to)) spawnParticles(this.to.x, this.to.y, '#D7CCC8', 5, 60, 0.35, 2);
    }
    draw(ctx) {
        const W = HAWK_WIND, a = this.pos, b = this.to, k = 1 - this.life / this.duration;
        if (!inView(a) && !inView(b)) return;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, ang = Math.atan2(dy, dx);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = W.edge; ctx.lineWidth = 9; ctx.stroke();
        ctx.strokeStyle = W.color; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.6;
        for (const [t, side] of [[0.35, 1], [0.7, -1]]) {
            const x = a.x + dx * t + nx * side * 7, y = a.y + dy * t + ny * side * 7;
            ctx.beginPath(); ctx.arc(x, y, 5, ang + Math.PI, ang + Math.PI * 2.4, side < 0); ctx.stroke();
        }
        for (const t of W.ghosts) {
            ctx.globalAlpha = W.ghostAlpha * (0.5 + 0.5 * t) * (1 - k);
            if (this.sprite) ctx.drawImage(this.sprite, a.x + dx * t - this.w / 2, a.y + dy * t - this.h / 2, this.w, this.h);
        }
        ctx.restore();
    }
}

// ---------- 風影（風行）：跑過的路上留下一道道會射箭的風影 ----------
function updateWindShadows(e, p, dt) {
    const S = WIND_SHADOW;
    while (bl('windShadow') && e.shadowRun >= S.stride) {
        e.shadowRun -= S.stride;
        const t = windShadowTime();
        e.shadows.push({ x: p.pos.x, y: p.pos.y, t, life: t, bowT: 0, flip: p.facingDirection < 0 });
        if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y, S.glow, 6, 60, 0.4, 2);
    }
    const range = bowRange(), rSq = range * range;
    for (let i = e.shadows.length - 1; i >= 0; i--) {
        const s = e.shadows[i];
        if ((s.t -= dt) <= 0) { e.shadows.splice(i, 1); continue; }
        if (gameState.betweenWaves || (s.bowT -= dt) > 0) continue;
        let best = null, bd = rSq;
        monsterGrid.forEachInRadius(s, range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, s); if (d <= bd) { bd = d; best = m; } } });
        if (!best) continue;
        s.bowT = ELF.bow.interval;
        s.flip = best.pos.x < s.x;
        fireArrow(s.x, s.y - 8, best, true);
    }
}
// 風影：主角的立繪整個染成淡青、半透明，底下一圈青光；腳邊兩道往後流的白色風紋。剛出現時從淡到實，快散時淡掉
function drawWindShadow(ctx, s) {
    const p = gameState.player, S = WIND_SHADOW;
    if (!p || !p.image || !inView(s)) return;
    const k = Math.min(1, s.t / S.fade, (s.life - s.t) / S.fade + 0.3), w = p.imageWidth, h = p.imageHeight;
    ctx.save();
    ctx.globalAlpha = 0.55 * k;
    ctx.drawImage(getGlowSprite(S.glow), s.x - w * 0.6, s.y - h * 0.6, w * 1.2, h * 1.2);
    ctx.globalAlpha = S.alpha * k;
    ctx.drawImage(getSprite(p.image, w, h, S.glow, 0.7, s.flip), s.x - w / 2, s.y - h / 2, w, h);
    ctx.globalAlpha = 0.8 * k;
    ctx.strokeStyle = S.rim; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    ctx.setLineDash([5, 7]); ctx.lineDashOffset = -worldTime * 50;
    for (const side of [-1, 1]) {
        const y = s.y + h * 0.3 + side * 4;
        ctx.beginPath(); ctx.moveTo(s.x - w * 0.45, y); ctx.quadraticCurveTo(s.x, y - side * 3, s.x + w * 0.45, y); ctx.stroke();
    }
    ctx.restore();
}

// ---------- 回馬箭（風行）：跑著急轉身，朝怪射一扇箭 ----------
function updateBackFan(e, p, moving, dt) {
    const B = BACK_FAN;
    e.backCd = Math.max(0, e.backCd - dt);
    if (!moving) return;
    if (e.mx * e.headX + e.my * e.headY < B.turn && e.backCd <= 0 && !gameState.betweenWaves) {
        e.backCd = B.rearm; e.headX = e.mx; e.headY = e.my;
        backVolley(p);
        return;
    }
    const k = Math.min(1, dt * B.follow);
    e.headX += (e.mx - e.headX) * k; e.headY += (e.my - e.headY) * k;
    const n = Math.hypot(e.headX, e.headY) || 1;
    e.headX /= n; e.headY /= n;
}
function backVolley(p) {
    const B = BACK_FAN, n = blessVal('backFan'), list = nearestMonsters(p.pos, bowRange(), n);
    if (!list.length) return;
    const x0 = p.pos.x, y0 = p.pos.y - 8, base = Math.atan2(list[0].pos.y - y0, list[0].pos.x - x0), sx = -Math.sin(base), sy = Math.cos(base);
    for (let i = 0; i < n; i++) {
        const off = n > 1 ? (i / (n - 1) - 0.5) * B.width : 0;
        fireArrow(x0 + sx * off, y0 + sy * off, list[i % list.length], true);
    }
    gameState.visualEffects.push(new BackFanEffect(p.pos, base));
    Sfx.play('mageBolt');
}
// 回馬箭出手：主角身後甩出半圈青色的風（深色描邊、白芯，從細到粗再收尖），角朝箭飛的方向，幾根白羽飄散
class BackFanEffect extends TimedEffect {
    constructor(pos, a) {
        super({ x: pos.x, y: pos.y - 8 }, BACK_FAN.time); this.a = a;
        if (inView(pos)) spawnParticles(pos.x, pos.y - 8, '#FFFFFF', 6, 90, 0.35, 2);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const B = BACK_FAN, k = 1 - this.life / this.duration, r = B.r * (0.7 + 0.5 * k), x = this.pos.x, y = this.pos.y;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        const a0 = this.a + Math.PI * 0.5, a1 = this.a + Math.PI * 1.5;
        for (const [w, c] of [[9, B.edge], [6, B.color], [2, '#FFFFFF']]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 拾箭（風行）：射中的箭插在地上，跑過去撿起來再射 ----------
function runHitExtras(a, m) {
    const e = elfState();
    if (bl('pickArrow') && ++e.stickN % PICK_ARROW.every === 0) {
        const ang = Math.random() * Math.PI * 2, r = m.radius * 0.7;
        e.stuck.push({ x: m.pos.x + Math.cos(ang) * r, y: m.pos.y + m.radius * 0.4 + Math.abs(Math.sin(ang)) * r * 0.5, flip: a.dir.x < 0, life: PICK_ARROW.life });
    }
    if (bl('windChime') && m.isAlive) hangChime(e, m);
    if (bl('splitArrow') && !a.forked) { a.forked = true; splitFrom(a, m); }
}
function updateStuckArrows(e, p, dt) {
    const P = PICK_ARROW, rr = (P.pick + p.radius) ** 2;
    for (let i = e.stuck.length - 1; i >= 0; i--) {
        const s = e.stuck[i];
        if ((s.life -= dt) <= 0) { e.stuck.splice(i, 1); continue; }
        if (distanceSq(s, p.pos) > rr) continue;
        const n = blessVal('pickArrow'), list = nearestMonsters(p.pos, bowRange(), n);
        if (!list.length) continue;
        e.stuck.splice(i, 1);
        for (let k = 0; k < n; k++) fireArrow(p.pos.x + (k - (n - 1) / 2) * 4, p.pos.y - 8, list[k % list.length], true);
        gameState.visualEffects.push(new PickFlashEffect(s));
    }
}
// 插在地上的箭：一小坨翻起的土，青桿白羽斜斜插著（箭頭埋在土裡）
function drawStuckArrow(g) {
    g.fillStyle = '#6D4C41'; g.beginPath(); g.ellipse(0, 9, 7, 2.8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#8D6E63'; g.beginPath(); g.ellipse(-1.5, 8.2, 3.5, 1.2, 0, 0, Math.PI * 2); g.fill();
    // 箭頭朝下斜插進土裡（縮成 0.75 才放得進格子），箭羽在左上
    g.save(); g.translate(1, 8.5); g.rotate(Math.PI / 2 - 0.5); g.scale(0.75, 0.75); g.translate(-11, 0);
    drawArrowShape(g, '#4DB6AC', '#E0F7FA');
    g.restore();
    g.fillStyle = '#6D4C41'; g.beginPath(); g.ellipse(1.5, 8.6, 3.2, 1.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#A1887F'; g.beginPath(); g.arc(-5, 9.5, 0.9, 0, Math.PI * 2); g.arc(5.2, 9.8, 0.8, 0, Math.PI * 2); g.fill();
}
function drawStuckArrows(ctx, e) {
    if (!e.stuck.length) return;
    const P = PICK_ARROW, S = P.size, spr = elfSprite('stuckArrow', S, drawStuckArrow), sprF = elfSprite('stuckArrowF', S, g => { g.scale(-1, 1); drawStuckArrow(g); });
    for (const s of e.stuck) {
        if (!inView(s)) continue;
        const a = Math.min(1, s.life / P.fade), pulse = 0.5 + 0.5 * Math.sin(worldTime * 5 + s.x);
        // 撿得起來：插箭的地方一圈青光一亮一暗
        ctx.globalAlpha = a * (0.35 + 0.35 * pulse);
        ctx.drawImage(getGlowSprite(P.glow), s.x - 16, s.y - 9, 32, 18);
        ctx.globalAlpha = a;
        ctx.drawImage(s.flip ? sprF : spr, s.x - S / 2, s.y - S * 0.85, S, S);
    }
    ctx.globalAlpha = 1;
}
// 撿起來：那支箭往上拔起、一圈青光散開
class PickFlashEffect extends TimedEffect {
    constructor(s) {
        super({ x: s.x, y: s.y }, PICK_ARROW.rise); this.flip = s.flip;
        if (inView(s)) spawnParticles(s.x, s.y, PICK_ARROW.glow, 8, 70, 0.35, 2);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const P = PICK_ARROW, S = P.size, k = 1 - this.life / this.duration;
        ctx.globalAlpha = 0.7 * (1 - k);
        ctx.drawImage(getGlowSprite(P.glow), this.pos.x - 20, this.pos.y - 20 - k * 10, 40, 40);
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(elfSprite(this.flip ? 'stuckArrowF' : 'stuckArrow', S, drawStuckArrow), this.pos.x - S / 2, this.pos.y - S * 0.85 - k * 18, S, S);
        ctx.globalAlpha = 1;
    }
}

// ---------- 岔箭（風行）：打中怪後往後岔出短箭 ----------
function splitFrom(a, m) {
    const S = SPLIT_ARROW, n = forkCount(), dmg = a.dmg * S.share;
    let other = false;
    monsterGrid.forEachInRadius(m.pos, S.near, o => { if (o !== m && o.isAlive && !o.stealthed) other = true; });
    if (!other) {
        // 單挑：一支短箭繞過牠背後一圈，回頭再紮牠一下
        gameState.visualEffects.push(new ForkLoopEffect(m, Math.atan2(a.dir.y, a.dir.x)));
        afterDelay(S.life, () => { if (m.isAlive) m.takeDamage(dmg); });
        return;
    }
    const base = Math.atan2(a.dir.y, a.dir.x), off = m.radius + 4;
    for (let i = 0; i < n; i++) {
        const ang = base + (n > 1 ? (i / (n - 1) - 0.5) * 2 * S.spread : 0);
        const f = new Arrow(m.pos.x + a.dir.x * off, m.pos.y + a.dir.y * off, { x: Math.cos(ang), y: Math.sin(ang) }, null, dmg, 0, false, false, false, 0);
        f.isFork = true; f.life = f.duration = S.life; f.hit.add(m);
        gameState.visualEffects.push(f);
    }
    if (inView(m.pos)) spawnParticles(m.pos.x + a.dir.x * off, m.pos.y + a.dir.y * off, ARROW_RUN_GLOW, 4, 60, 0.25, 1.8);
}
// 單挑時那支岔箭：從牠背後繞半圈多，箭頭轉回來紮進牠身上
class ForkLoopEffect extends TimedEffect {
    constructor(m, a) { super({ x: m.pos.x, y: m.pos.y }, SPLIT_ARROW.life); this.m = m; this.a = a; }
    draw() {
        const m = this.m, c = m.isAlive ? m.pos : this.pos;
        if (!inView(c)) return;
        const S = SPLIT_ARROW, k = 1 - this.life / this.duration, r = (m.radius + S.loop) * (1 - k * 0.8), t = this.a + k * Math.PI * 1.6;
        const x = c.x + Math.cos(t) * r, y = c.y + Math.sin(t) * r;
        drawShaped('arrowFork', x, y, t + Math.PI * 0.5 + k * 1.2, 0);
    }
}

// ---------- 鳴鏑（風行）：每幾支一支鳴鏑，響一圈讓怪變慢 ----------
function whistleRing(m) {
    const W = WHISTLE, c = { x: m.pos.x, y: m.pos.y }, t = whistleTime(), e = elfState();
    monsterGrid.forEachTouching(c, W.r, o => {
        if (!o.isAlive) return;
        o.applySlow(W.slow, t);
        o.whistleUntil = worldTime + t; e.whistled.add(o);
    });
    for (let i = 0; i < 3; i++) addWorldFx({ kind: 'ring', x: c.x, y: c.y, r0: W.r * 0.15, r1: W.r, width: 3 - i * 0.6, color: i ? W.color : W.edge, life: W.ring, delay: i * W.gap });
}
// 被鳴鏑嚇慢的怪：頭頂左右兩道小聲波（青色、深色描邊），一縮一放
function drawHush(g) {
    g.lineWidth = 3.2; g.strokeStyle = SHAPE_OUTLINE;
    for (const s of [-1, 1]) for (const r of [3.5, 6.5]) { g.beginPath(); g.arc(0, 0, r, s > 0 ? -0.7 : Math.PI - 0.7, s > 0 ? 0.7 : Math.PI + 0.7); g.stroke(); }
    g.lineWidth = 1.6; g.strokeStyle = WHISTLE.color;
    for (const s of [-1, 1]) for (const r of [3.5, 6.5]) { g.beginPath(); g.arc(0, 0, r, s > 0 ? -0.7 : Math.PI - 0.7, s > 0 ? 0.7 : Math.PI + 0.7); g.stroke(); }
}
function drawWhistled(ctx, e) {
    if (!e.whistled.size) return;
    const spr = elfSprite('hush', 16, drawHush), s = 16 * (0.85 + 0.15 * Math.sin(worldTime * 10));
    for (const m of e.whistled) {
        if (!inView(m.pos)) continue;
        const y = m.pos.y - (m.imageHeight || m.radius * 2) * 0.5 - 4;
        ctx.drawImage(spr, m.pos.x - s / 2, y - s / 2, s, s);
    }
}

// ---------- 風箏（風行）：跑著時身後飛一只風箏，線割過的怪受傷 ----------
function updateKite(e, p, moving, dt) {
    const K = KITE, L = kiteLen();
    if (!e.kite) e.kite = { x: p.pos.x, y: p.pos.y, h: 0, tick: 0 };
    const k = e.kite;
    k.h += ((moving ? 1 : 0) - k.h) * Math.min(1, dt * K.rise);
    // 飛起來：在跑的反方向、線長那麼遠、往上飄一點，左右輕輕擺；掉下來：落在腳邊
    const sway = Math.sin(worldTime * 2.3) * K.sway, bx = -e.mx, by = -e.my;
    const fx = p.pos.x + (bx * Math.cos(sway) - by * Math.sin(sway)) * L, fy = p.pos.y - 8 + (bx * Math.sin(sway) + by * Math.cos(sway)) * L - K.lift;
    const tx = p.pos.x + (fx - p.pos.x) * k.h - bx * 14 * (1 - k.h), ty = p.pos.y + 10 * (1 - k.h) + (fy - p.pos.y) * k.h;
    const f = Math.min(1, dt * K.lag);
    k.x += (tx - k.x) * f; k.y += (ty - k.y) * f;
    if (k.h < K.ready || gameState.betweenWaves || (k.tick -= dt) > 0) return;
    k.tick = K.tick;
    const hx = p.pos.x, hy = p.pos.y - 8, c = { x: (hx + k.x) / 2, y: (hy + k.y) / 2 }, half = Math.hypot(k.x - hx, k.y - hy) / 2, dmg = heroStrike(ELF.bow.damage) * K.share;
    monsterGrid.forEachInRadius(c, half + K.hitW + 40, m => {
        if (!m.isAlive || m.stealthed) return;
        const r = K.hitW + m.radius;
        if (segmentDistSq(hx, hy, k.x, k.y, m.pos) > r * r) return;
        m.takeDamage(dmg);
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, '#E0F7FA', 2, 50, 0.25, 1.6);
    });
}
// 風箏：菱形的帆（青綠兩色對分、深色描邊、白色十字骨架），下面一條飄帶綁三個小蝴蝶結；線從主角手上拉過去，鬆的時候垂下來
function drawKite(ctx, e) {
    const k = e.kite, p = gameState.player;
    if (!k || !p) return;
    const K = KITE, hx = p.pos.x, hy = p.pos.y - 8;
    if (!inView(k) && !inView(p.pos)) return;
    const a = Math.atan2(k.y - hy, k.x - hx), mx = (hx + k.x) / 2, my = (hy + k.y) / 2 + 18 * (1 - k.h) + 6;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(mx, my, k.x, k.y); ctx.stroke();
    ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 1.4; ctx.stroke();
    // 飄帶：從風箏尾巴往遠離主角的方向擺
    const tl = 26, wob = Math.sin(worldTime * 7) * 5, ux = Math.cos(a), uy = Math.sin(a);
    const t0x = k.x + ux * 10, t0y = k.y + uy * 10, t1x = t0x + ux * tl - uy * wob, t1y = t0y + uy * tl + ux * wob, t2x = t1x + ux * tl + uy * wob, t2y = t1y + uy * tl - ux * wob;
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(t0x, t0y); ctx.quadraticCurveTo(t1x, t1y, t2x, t2y); ctx.stroke();
    ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 1.6; ctx.stroke();
    const bow = elfSprite('kiteBow', 10, drawKiteBow);
    for (const t of [0.4, 0.75, 1]) {
        const bx = t < 0.6 ? t0x + (t1x - t0x) * t / 0.5 : t1x + (t2x - t1x) * (t - 0.5) / 0.5, by = t < 0.6 ? t0y + (t1y - t0y) * t / 0.5 : t1y + (t2y - t1y) * (t - 0.5) / 0.5;
        ctx.drawImage(bow, bx - 5, by - 5, 10, 10);
    }
    ctx.translate(k.x, k.y); ctx.rotate(a - Math.PI / 2 + Math.sin(worldTime * 3) * 0.12);
    const S = K.size;
    ctx.drawImage(elfSprite('kite', S, drawKiteSail), -S / 2, -S / 2, S, S);
    ctx.restore();
}
function drawKiteSail(g) {
    g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#26A69A'; g.beginPath(); g.moveTo(0, -12); g.lineTo(8, -2); g.lineTo(0, 12); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#80DEEA'; g.beginPath(); g.moveTo(0, -12); g.lineTo(-8, -2); g.lineTo(0, 12); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(0, 11); g.moveTo(-7.4, -2); g.lineTo(7.4, -2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.ellipse(-3.2, -4.5, 1.6, 3, 0.5, 0, Math.PI * 2); g.fill();
}
function drawKiteBow(g) {
    g.lineWidth = 1.1; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = '#FFE082';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-4, -2.6); g.lineTo(-4, 2.6); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(4, -2.6); g.lineTo(4, 2.6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFB300'; g.beginPath(); g.arc(0, 0, 1.2, 0, Math.PI * 2); g.fill(); g.stroke();
}

// ---------- 疾風環（風行）：跑著時身邊不時捲起一圈旋風，把怪推開 ----------
function galeBurst(p) {
    const G = GALE_RING, c = { x: p.pos.x, y: p.pos.y }, dmg = heroStrike(ELF.bow.damage) * G.share, f = CONFIG.nova.knockbackFriction;
    monsterGrid.forEachTouching(c, G.r, m => {
        if (!m.isAlive) return;
        afterDelay(ringReach(c, m, G.r, G.time, 1, G.from), () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg);
            if (!m.isAlive) return;
            const dx = m.pos.x - c.x, dy = m.pos.y - c.y, d = Math.hypot(dx, dy) || 1;
            m.knockVel = { x: dx / d * G.push * f, y: dy / d * G.push * f };
        });
    });
    gameState.visualEffects.push(new GaleRingEffect(c));
    Sfx.play('nova');
}
// 疾風環：七道彎彎的風（深青描邊、淡青身、白芯，像逗號甩出去）一邊旋轉一邊從身邊捲到圈外，最外面一圈細細的風邊
class GaleRingEffect extends TimedEffect {
    constructor(c) {
        super(c, GALE_RING.time); this.a0 = Math.random() * Math.PI * 2;
        if (inView(c)) spawnParticles(c.x, c.y, GALE_RING.color, 14, 160, 0.45, 2.5);
    }
    draw(ctx) {
        if (!circleInView(this.pos, GALE_RING.r)) return;
        const G = GALE_RING, k = 1 - this.life / this.duration, r = G.r * (G.from + (1 - G.from) * (1 - (1 - k) * (1 - k))), x = this.pos.x, y = this.pos.y;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k * k;
        for (let i = 0; i < G.gusts; i++) {
            const a = this.a0 + i * Math.PI * 2 / G.gusts + k * 2.2;
            for (const [w, c] of [[7, G.edge], [4.5, G.color], [1.6, '#FFFFFF']]) {
                ctx.strokeStyle = c; ctx.lineWidth = w * (1 - k * 0.5);
                ctx.beginPath(); ctx.arc(x, y, r * 0.85, a, a + 0.55); ctx.quadraticCurveTo(x + Math.cos(a + 0.7) * r * 0.8, y + Math.sin(a + 0.7) * r * 0.8, x + Math.cos(a + 0.8) * r * 0.62, y + Math.sin(a + 0.8) * r * 0.62);
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 0.6 * (1 - k);
        ctx.strokeStyle = G.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}

// ---------- 風鈴（風行）：射中的怪掛上風鈴，掛滿就響 ----------
function hangChime(e, m) {
    m.chimeN = (m.chimeN || 0) + 1; m.chimeT = WIND_CHIME.keep; e.chimed.add(m);
    if (m.chimeN < WIND_CHIME.full) return;
    m.chimeN = 0; e.chimed.delete(m);
    ringChime(m);
}
function updateChimes(e, dt) {
    for (const m of e.chimed) if (!m.isAlive || (m.chimeT -= dt) <= 0) { m.chimeN = 0; e.chimed.delete(m); }
}
function ringChime(m) {
    const W = WIND_CHIME, c = { x: m.pos.x, y: m.pos.y }, R = chimeR(), dmg = heroStrike(ELF.bow.damage) * W.share;
    monsterGrid.forEachTouching(c, R, o => {
        if (!o.isAlive) return;
        afterDelay(ringReach(c, o, R, W.time, 1, W.from), () => { if (!o.isAlive) return; o.takeDamage(dmg); if (o.isAlive) o.stun(W.stun); });
    });
    gameState.visualEffects.push(new ChimeRingEffect(c, R));
}
// 風鈴：銀青色的小鈴鐺（深色描邊、底下一顆鈴舌、頂上一個小環），一點白色亮部
function drawChimeBell(g) {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = WIND_CHIME.metal;
    g.beginPath(); g.moveTo(-4.5, 3); g.quadraticCurveTo(-4.5, -4.5, 0, -4.5); g.quadraticCurveTo(4.5, -4.5, 4.5, 3); g.lineTo(5.5, 4); g.lineTo(-5.5, 4); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#80DEEA'; g.beginPath(); g.arc(0, 4.8, 1.4, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.arc(0, -5.6, 1.3, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(-2, -1.5, 0.9, 2, 0.3, 0, Math.PI * 2); g.fill();
}
function drawChimes(ctx, e) {
    if (!e.chimed.size) return;
    const W = WIND_CHIME, S = W.size, spr = elfSprite('chime', S, drawChimeBell);
    for (const m of e.chimed) {
        if (!inView(m.pos)) continue;
        const n = m.chimeN, y0 = m.pos.y - (m.imageHeight || m.radius * 2) * 0.55 - 6;
        for (let i = 0; i < n; i++) {
            const a = worldTime * 3 + i * Math.PI * 2 / W.full, swing = Math.sin(worldTime * 9 + i) * 0.3;
            const x = m.pos.x + Math.cos(a) * W.orbit, y = y0 + Math.sin(a) * W.orbit * 0.35;
            ctx.save(); ctx.translate(x, y); ctx.rotate(swing); ctx.drawImage(spr, -S / 2, -S / 2, S, S); ctx.restore();
        }
    }
}
// 風鈴響：一顆大鈴鐺在那隻怪頭上晃一下、淡掉，三道銀白的聲波一圈圈擴到 R
class ChimeRingEffect extends TimedEffect {
    constructor(c, R) {
        super(c, WIND_CHIME.time + 0.2); this.R = R;
        if (inView(c)) spawnParticles(c.x, c.y, WIND_CHIME.color, 10, 110, 0.4, 2);
    }
    draw(ctx) {
        if (!circleInView(this.pos, this.R)) return;
        const W = WIND_CHIME, k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y;
        ctx.save();
        for (let i = 0; i < 3; i++) {
            const t = Math.max(0, Math.min(1, (k - i * 0.15) / 0.7));
            if (t <= 0 || t >= 1) continue;
            ctx.globalAlpha = 1 - t;
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.arc(x, y, this.R * (W.from + (1 - W.from) * t), 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = i ? W.color : W.metal; ctx.lineWidth = 2.6; ctx.stroke();
        }
        const S = W.size * 2.4, swing = Math.sin(k * Math.PI * 4) * 0.4 * (1 - k);
        ctx.globalAlpha = 1 - k;
        ctx.translate(x, y - 30); ctx.rotate(swing);
        ctx.drawImage(elfSprite('chime', W.size, drawChimeBell), -S / 2, -S / 2, S, S);
        ctx.restore();
    }
}

// ---------- 長風箭（風行，稀有）：跑著射的箭在身後拖一道風 ----------
function dropStreak(a) {
    a.streakT = STREAK.drop;
    const s = a.streakFrom;
    elfState().streaks.push({ x1: s.x, y1: s.y, x2: a.pos.x, y2: a.pos.y, life: STREAK.life, tick: 0, hit: new Set() });
    a.streakFrom = { x: a.pos.x, y: a.pos.y };
}
function updateStreaks(e, dt) {
    const S = STREAK, dmg = heroStrike(ELF.bow.damage) * S.share;
    for (let i = e.streaks.length - 1; i >= 0; i--) {
        const s = e.streaks[i];
        if ((s.life -= dt) <= 0) { e.streaks.splice(i, 1); continue; }
        if (gameState.betweenWaves || (s.tick -= dt) > 0) continue;
        s.tick = S.tick;
        const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, half = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) / 2;
        monsterGrid.forEachInRadius(c, half + S.hitW + 40, m => {
            if (!m.isAlive || s.hit.has(m)) return;
            const r = S.hitW + m.radius;
            if (segmentDistSq(s.x1, s.y1, s.x2, s.y2, m.pos) > r * r) return;
            s.hit.add(m);
            m.takeDamage(dmg);
        });
    }
}
// 一段風：青色帶子（兩頭收尖）、中間一條白芯，先畫成貼圖、照段的長度和方向貼；越舊越淡（分 levels 檔，每檔一張）
function drawStreakSeg(g) {
    const L = STREAK.len / 2;
    g.fillStyle = STREAK.color; g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -4, L, 0); g.quadraticCurveTo(0, 4, -L, 0); g.fill();
    g.fillStyle = STREAK.core; g.beginPath(); g.moveTo(-L * 0.8, 0); g.quadraticCurveTo(0, -1.2, L * 0.8, 0); g.quadraticCurveTo(0, 1.2, -L * 0.8, 0); g.fill();
}
function drawStreaks(ctx, e) {
    if (!e.streaks.length) return;
    const S = STREAK, base = ctx.getTransform(), spr = elfSprite('streak', S.len + 4, drawStreakSeg), sz = S.len + 4;
    for (let lv = 1; lv <= S.levels; lv++) {
        ctx.globalAlpha = 0.75 * lv / S.levels;
        for (const s of e.streaks) {
            if (Math.ceil(s.life / S.life * S.levels) !== lv) continue;
            const x = (s.x1 + s.x2) / 2, y = (s.y1 + s.y2) / 2;
            if (!inView({ x, y })) continue;
            const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
            drawImageAt(ctx, base, spr, x, y, Math.atan2(s.y2 - s.y1, s.x2 - s.x1), len / S.len, -sz / 2, -sz / 2, sz, sz);
        }
    }
    ctx.setTransform(base);
    ctx.globalAlpha = 1;
}

// ---------- 陷阱補到 14 種的機關 ----------
// 落石
function hangRocks(e, s) {
    for (let i = 0; i < rockCount(); i++) {
        const a = Math.random() * Math.PI * 2, r = i ? ROCK.spread * (0.6 + 0.4 * Math.random()) : 0;
        e.rocks.push({ x: s.x + Math.cos(a) * r, y: s.y + Math.sin(a) * r, life: ROCK.life, fall: -1, sway: Math.random() * 6 });
    }
}
function updateRocks(e, dt) {
    const R = ROCK;
    for (let i = e.rocks.length - 1; i >= 0; i--) {
        const k = e.rocks[i];
        if (k.fall >= 0) {
            if ((k.fall += dt) >= R.fall) { e.rocks.splice(i, 1); rockSlam(k); }
            continue;
        }
        if ((k.life -= dt) <= 0) { e.rocks.splice(i, 1); continue; }
        let hit = false;
        monsterGrid.forEachTouching(k, R.trigger, m => { if (!hit && m.isAlive && !m.stealthed && !isFlying(m)) hit = true; });
        if (hit) k.fall = 0;
    }
}
function rockSlam(k) {
    const R = ROCK, at = { x: k.x, y: k.y };
    let first = null;
    monsterGrid.forEachTouching(at, R.r, m => {
        if (!m.isAlive) return;
        first = first || m;
        m.takeDamage(R.damage);
        if (m.isAlive) m.stun(R.stun);
    });
    gameState.visualEffects.push(new RockSlamEffect(at));
    addShake(3);
    trapFired(at, first);
}
// 大石：灰色圓石（亮面、暗面、幾道裂紋），上面一圈麻繩綁著、繩頭往上
function drawRock(g) {
    g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#78909C'; g.beginPath(); g.moveTo(-11, 2); g.quadraticCurveTo(-12, -9, -2, -11); g.quadraticCurveTo(10, -12, 12, -1); g.quadraticCurveTo(13, 9, 3, 11); g.quadraticCurveTo(-10, 12, -11, 2); g.fill(); g.stroke();
    g.fillStyle = '#546E7A'; g.beginPath(); g.moveTo(12, -1); g.quadraticCurveTo(13, 9, 3, 11); g.quadraticCurveTo(-6, 12, -9, 6); g.quadraticCurveTo(2, 8, 12, -1); g.fill();
    g.fillStyle = '#B0BEC5'; g.beginPath(); g.ellipse(-4, -5, 4, 2.4, -0.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#37474F'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(2, 2); g.lineTo(5, 5); g.lineTo(4, 8); g.moveTo(-6, 4); g.lineTo(-3, 6); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3; g.beginPath(); g.moveTo(-10, -3); g.quadraticCurveTo(0, -1, 11, -4); g.moveTo(0, -11); g.lineTo(0, -14); g.stroke();
    g.strokeStyle = '#D7CCC8'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-10, -3); g.quadraticCurveTo(0, -1, 11, -4); g.moveTo(0, -11); g.lineTo(0, -14); g.stroke();
}
// 砸下來：大石壓在地上（往下一沉）、四周五道裂縫、一圈塵土往外推，碎石飛開，最後淡掉
class RockSlamEffect extends TimedEffect {
    constructor(at) {
        super(at, ROCK.slam); this.seed = Math.random() * 6;
        if (inView(at)) { spawnParticles(at.x, at.y, '#A1887F', 12, 130, 0.45, 3); spawnParticles(at.x, at.y, '#90A4AE', 6, 90, 0.4, 2.5); }
        Sfx.play('hit');
    }
    draw(ctx) {
        if (!circleInView(this.pos, ROCK.r)) return;
        const R = ROCK, k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y, S = R.size;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = 'rgba(30,20,16,0.85)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (let i = 0; i < 5; i++) {
            const a = this.seed + i * 1.26, L = R.r * (0.6 + 0.3 * ((i * 0.37) % 1));
            ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x + Math.cos(a) * L * 0.5, y + 4 + Math.sin(a) * L * 0.25); ctx.lineTo(x + Math.cos(a + 0.2) * L, y + 4 + Math.sin(a + 0.2) * L * 0.45); ctx.stroke();
        }
        ctx.strokeStyle = '#BCAAA4'; ctx.lineWidth = 4 * (1 - k);
        ctx.beginPath(); ctx.ellipse(x, y + 4, R.r * (0.4 + 0.6 * k), R.r * (0.2 + 0.3 * k), 0, 0, Math.PI * 2); ctx.stroke();
        ctx.drawImage(elfSprite('rock', S, drawRock), x - S / 2, y - S / 2 + 4 * Math.min(1, k * 4), S, S * (1 - 0.1 * Math.min(1, k * 4)));
        ctx.restore();
    }
}

// 彈板
function updateBoards(e, dt) {
    const B = BOARD, p = gameState.player;
    for (let i = e.boards.length - 1; i >= 0; i--) {
        const b = e.boards[i];
        if ((b.life -= dt) <= 0) { e.boards.splice(i, 1); continue; }
        let hit = null;
        monsterGrid.forEachTouching(b, B.trigger, m => { if (!hit && m.isAlive && !m.stealthed && !isFlying(m) && !e.flung.some(f => f.m === m)) hit = m; });
        if (!hit) continue;
        e.boards.splice(i, 1);
        launchFromBoard(e, b, hit, p);
    }
    for (let i = e.flung.length - 1; i >= 0; i--) {
        const f = e.flung[i], m = f.m;
        f.t += dt;
        const k = Math.min(1, f.t / B.time);
        if (m.isAlive) { m.pos.x = f.x0 + (f.x1 - f.x0) * k; m.pos.y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * B.hop; }
        if (k < 1) continue;
        e.flung.splice(i, 1);
        if (m.isAlive) m.pos.y = f.y1;
        boardLand(f, m);
    }
}
function launchFromBoard(e, b, m, p) {
    gameState.visualEffects.push(new BoardFlipEffect(b));
    trapFired(b, m);
    if (!m.isAlive) return;
    if (!m.stun(BOARD.time)) { m.takeDamage(BOARD.damage); return; }
    const ox = p ? p.pos.x : b.x, oy = p ? p.pos.y : b.y, dx = m.pos.x - ox, dy = m.pos.y - oy, d = Math.hypot(dx, dy) || 1, D = boardDist();
    e.flung.push({ m, t: 0, x0: m.pos.x, y0: m.pos.y, x1: m.pos.x + dx / d * D, y1: m.pos.y + dy / d * D });
}
function boardLand(f, m) {
    const B = BOARD, at = { x: f.x1, y: f.y1 };
    if (m.isAlive) m.takeDamage(B.damage);
    monsterGrid.forEachTouching(at, B.splash, o => { if (o !== m && o.isAlive) o.takeDamage(B.splashDmg); });
    addWorldFx({ kind: 'ring', x: at.x, y: at.y + 6, r0: 8, r1: B.splash, width: 4, color: '#BCAAA4', life: 0.35 });
    if (inView(at)) spawnParticles(at.x, at.y + 6, '#A1887F', 10, 110, 0.4, 2.5);
    addShake(1.5);
}
// 彈板：一塊有木紋的木板（兩頭釘子），一頭底下露出一截銀色彈簧圈
function drawBoard(g) {
    g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#90A4AE';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(9 + i * 1.6, 6.5, 3.2, 1.5, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#A1887F'; g.beginPath(); g.rect(-12, -5, 24, 10); g.fill(); g.stroke();
    g.strokeStyle = '#6D4C41'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-10, -2); g.quadraticCurveTo(-2, -3.2, 10, -1.5); g.moveTo(-11, 2); g.quadraticCurveTo(0, 0.8, 9, 2.6); g.stroke();
    g.fillStyle = '#CFD8DC'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
    for (const x of [-9.5, 9.5]) for (const y of [-2.8, 2.8]) { g.beginPath(); g.arc(x, y, 0.9, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-11, -4.2, 21, 1.4);
}
// 踩下去：木板翹起來（往上一折、變扁）、彈簧那頭兩道「彈」的白弧，塵土噴開
class BoardFlipEffect extends TimedEffect {
    constructor(b) {
        super({ x: b.x, y: b.y }, BOARD.flip); this.rot = b.rot;
        if (inView(b)) spawnParticles(b.x, b.y, '#BCAAA4', 8, 90, 0.3, 2.2);
        Sfx.play('hit');
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const B = BOARD, k = 1 - this.life / this.duration, S = B.size;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.translate(this.pos.x, this.pos.y - Math.sin(k * Math.PI) * 10); ctx.rotate(this.rot - k * 1.2);
        ctx.drawImage(elfSprite('board', S, drawBoard), -S / 2, -S / 2 * (1 - 0.6 * k), S, S * (1 - 0.6 * k));
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        for (const r of [8, 13]) { ctx.beginPath(); ctx.arc(S * 0.35, 4, r * (0.6 + k), -2.2, -0.9); ctx.stroke(); }
        ctx.restore();
    }
}

// 蜂窩
function addHive(e, s) {
    const n = blessVal('beehive'), h = { x: s.x + 12, y: s.y + 4, life: HIVE.life, bees: [] };
    for (let i = 0; i < n; i++) h.bees.push({ x: h.x, y: h.y - 12, t: null, cd: Math.random() * HIVE.cd, ph: Math.random() * 6, re: 0, fx: false });
    e.hives.push(h);
}
function updateHives(e, dt) {
    const H = HIVE, rSq = H.range * H.range;
    for (let i = e.hives.length - 1; i >= 0; i--) {
        const h = e.hives[i];
        if ((h.life -= dt) <= 0) { e.hives.splice(i, 1); continue; }
        for (const b of h.bees) {
            b.ph += dt * 12; b.cd -= dt; b.re -= dt;
            if ((!b.t || !b.t.isAlive || distanceSq(b.t.pos, h) > rSq) && b.re <= 0) {
                b.re = H.retarget;
                b.t = gameState.betweenWaves ? null : nearestMonsters(h, H.range, 1)[0] || null;
            }
            const t = b.t && b.t.isAlive ? b.t : null;
            const tx = t ? t.pos.x + Math.cos(b.ph * 0.7) * (t.radius + 5) : h.x + Math.cos(b.ph * 0.4) * 20;
            const ty = t ? t.pos.y - 6 + Math.sin(b.ph) * 6 : h.y - 16 + Math.sin(b.ph * 0.5) * 9;
            const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) || 1, v = Math.min(d, H.speed * dt);
            b.x += dx / d * v; b.y += dy / d * v; b.fx = dx < 0;
            if (t && b.cd <= 0 && distanceSq(b, t.pos) <= (t.radius + 10) ** 2) {
                b.cd = H.cd;
                t.takeDamage(H.damage);
                if (inView(b)) spawnParticles(b.x, b.y, '#FFF59D', 1, 30, 0.2, 1.5);
            }
        }
    }
}
// 蜂窩：一個上窄下寬的金褐色蜂窩（一圈圈的紋、底下一個黑洞口）掛在一截樹樁上
function drawHive(g) {
    g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#6D4C41'; g.beginPath(); g.ellipse(0, 11, 9, 3, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#FFB300'; g.beginPath(); g.moveTo(0, -12); g.quadraticCurveTo(10, -10, 10, 1); g.quadraticCurveTo(10, 10, 0, 10); g.quadraticCurveTo(-10, 10, -10, 1); g.quadraticCurveTo(-10, -10, 0, -12); g.fill(); g.stroke();
    g.strokeStyle = '#E65100'; g.lineWidth = 1;
    for (const y of [-6, -1, 4]) { g.beginPath(); g.moveTo(-9.5 + Math.abs(y) * 0.12, y); g.quadraticCurveTo(0, y + 2, 9.5 - Math.abs(y) * 0.12, y); g.stroke(); }
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.ellipse(0, 6, 2.6, 2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.ellipse(-4.5, -5, 1.8, 3.4, 0.4, 0, Math.PI * 2); g.fill();
}
// 蜂：黃黑條紋的小身體、一根尾刺、兩片白翅（flap＝翅膀往上的那一格）
function drawBee(g, flap) {
    g.lineWidth = 1.1; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath(); g.ellipse(-1, flap ? -4 : -2.5, 2.4, flap ? 3.4 : 1.8, flap ? -0.3 : -0.9, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(1.5, flap ? -4 : -2.5, 2.2, flap ? 3.2 : 1.7, flap ? 0.3 : 0.9, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#FFD54F'; g.beginPath(); g.ellipse(0, 0.5, 4, 2.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.fillRect(-1.6, -1.8, 1.2, 4.6); g.fillRect(1, -1.8, 1.1, 4.6);
    g.beginPath(); g.moveTo(-4, 0.5); g.lineTo(-6, 0.5); g.lineTo(-4, 1.5); g.fill();
    g.beginPath(); g.arc(3.8, 0, 1.5, 0, Math.PI * 2); g.fill();
}

// 炸蕈
function plantPuffballs(e, s) {
    const n = blessVal('puffball'), a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
        const a = a0 + i * Math.PI * 2 / n;
        e.puffs.push({ x: s.x + Math.cos(a) * PUFF.ring, y: s.y + Math.sin(a) * PUFF.ring * 0.8, life: PUFF.life, s: 0.85 + Math.random() * 0.3 });
    }
}
function updatePuffs(e, dt) {
    const P = PUFF;
    for (let i = e.puffs.length - 1; i >= 0; i--) {
        const f = e.puffs[i];
        if ((f.life -= dt) <= 0) { e.puffs.splice(i, 1); continue; }
        let hit = null;
        monsterGrid.forEachTouching(f, P.trigger, m => { if (!hit && m.isAlive && !m.stealthed && !isFlying(m)) hit = m; });
        if (!hit) continue;
        e.puffs.splice(i, 1);
        e.spores.push({ x: f.x, y: f.y, life: P.cloud, tick: 0, rot: Math.random() * Math.PI * 2 });
        if (inView(f)) spawnParticles(f.x, f.y, P.color, 12, 80, 0.5, 2.5);
        trapFired(f, hit);
    }
    for (let i = e.spores.length - 1; i >= 0; i--) {
        const c = e.spores[i];
        if ((c.life -= dt) <= 0) { e.spores.splice(i, 1); continue; }
        if ((c.tick -= dt) > 0) continue;
        c.tick = P.tick;
        monsterGrid.forEachTouching(c, P.r, m => { if (m.isAlive) m.takeDamage(P.damage); });
    }
}
// 炸蕈：一顆圓滾滾的米白色馬勃菇（頂上幾顆淺褐色疙瘩、底下短短的菇柄），一點亮部
function drawPuffball(g) {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#D7CCC8'; g.beginPath(); g.moveTo(-3, 7); g.lineTo(-2.5, 4); g.lineTo(2.5, 4); g.lineTo(3, 7); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#F5F0E1'; g.beginPath(); g.ellipse(0, -0.5, 7.5, 6.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#BCAAA4';
    for (const [x, y, r] of [[-3, -3, 1.1], [1.5, -4.5, 1], [3.5, -1, 0.9], [-0.5, 0.5, 0.8], [-4.5, 1, 0.7]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(-3, -3.5, 1.5, 2.4, -0.6, 0, Math.PI * 2); g.fill();
}
// 毒孢子雲：幾團黃綠色的雲疊在一起（外圈深一點），裡面幾點亮孢子
function drawSporeCloud(g) {
    const P = PUFF;
    for (const [x, y, r] of [[-12, 4, 13], [10, 5, 12], [0, -6, 14], [-4, 10, 11], [8, -10, 9]]) {
        g.fillStyle = P.dark; g.globalAlpha = 0.35; g.beginPath(); g.arc(x, y, r + 2, 0, Math.PI * 2); g.fill();
        g.fillStyle = P.color; g.globalAlpha = 0.45; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 0.9; g.fillStyle = '#F9FBE7';
    for (const [x, y] of [[-8, 0], [6, -4], [2, 8], [-2, -12], [12, 6]]) { g.beginPath(); g.arc(x, y, 1.2, 0, Math.PI * 2); g.fill(); }
}

// 鋸齒夾
function updateSaws(e, dt) {
    const S = SAW_JAW;
    for (let i = e.saws.length - 1; i >= 0; i--) {
        const s = e.saws[i];
        s.t -= dt;
        if (s.t <= 0 || !s.m.isAlive) { e.saws.splice(i, 1); continue; }
        if ((s.tick -= dt) > 0) continue;
        s.tick = S.tick;
        s.m.takeDamage(S.damage);
        if (inView(s.m.pos)) spawnParticles(s.m.pos.x, s.m.pos.y + (s.m.imageHeight ? s.m.imageHeight * 0.32 : s.m.radius), '#FFF8E1', 3, 90, 0.2, 1.6);
    }
}
// 鋸片：一圈銀色的鋸齒圓盤（深色描邊、中間一顆軸），轉著蓋在夾子上
function drawSawBlade(g) {
    g.lineWidth = 1.2; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = '#CFD8DC';
    g.beginPath();
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, r = i % 2 ? 6.5 : 9; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#90A4AE'; g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(0, 0, 1.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.ellipse(-3, -4, 1.4, 2.4, -0.7, 0, Math.PI * 2); g.fill();
}

// 機簧：場上還沒觸發的捕獸夾，各朝最近的怪彈出木刺
function fireTrapSpikes(e) {
    const S = SPRING_SPIKE, k = blessVal('springSpike');
    for (const t of e.traps) {
        if (t.fly) continue;
        const list = nearestMonsters(t, S.range, k);
        if (!list.length) continue;
        for (let j = 0; j < k; j++) {
            const m = list[j % list.length], sx = t.x + randomInRange(-4, 4), sy = t.y + randomInRange(-4, 4);
            const aim = leadPoint(sx, sy, m, S.speed);
            gameState.visualEffects.push(new TrapSpike(sx, sy, Math.atan2(aim.y - sy, aim.x - sx)));
        }
        if (inView(t)) spawnParticles(t.x, t.y, TRAP_GLOW, 3, 60, 0.25, 1.8);
    }
}
class TrapSpike extends TimedEffect {
    constructor(x, y, a) {
        super({ x, y }, SPRING_SPIKE.range / SPRING_SPIKE.speed * 1.3);
        this.dir = { x: Math.cos(a), y: Math.sin(a) }; this.a = a;
    }
    update(dt) {
        super.update(dt);
        if (!this.isAlive) return;
        const S = SPRING_SPIKE;
        this.pos.x += this.dir.x * S.speed * dt; this.pos.y += this.dir.y * S.speed * dt;
        monsterGrid.forEachTouching(this.pos, S.hitR, m => {
            if (!this.isAlive || !m.isAlive) return;
            this.isAlive = false;
            m.takeDamage(S.damage);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, '#D7CCC8', 4, 60, 0.25, 2);
        });
    }
    draw() {
        if (!inView(this.pos)) return;
        drawShaped('trapSpike', this.pos.x, this.pos.y, this.a, 0);
    }
}
// 木刺：一根削尖的木棍（樹皮色桿、淺色削尖的頭、尾端一圈繩）
SHAPE_SPRITES.trapSpike = { len: SPRING_SPIKE.len, wid: 6, spin: 0, streak: 10, streakColor: '#D7CCC8', draw: g => {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#8D6E63'; g.beginPath(); g.rect(-11, -1.6, 15, 3.2); g.fill(); g.stroke();
    g.fillStyle = '#EFEBE9'; g.beginPath(); g.moveTo(4, -1.6); g.lineTo(11, 0); g.lineTo(4, 1.6); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#D7CCC8'; g.lineWidth = 1; g.beginPath(); g.moveTo(-8, -1.6); g.lineTo(-8, 1.6); g.moveTo(-6.5, -1.6); g.lineTo(-6.5, 1.6); g.stroke();
} };

// 拒馬
function raiseStakes(e, s) {
    const S = STAKE, n = blessVal('stakeWall'), t = nearestMonsters(s, bowRange() * 2, 1)[0];
    const base = t ? Math.atan2(t.pos.y - s.y, t.pos.x - s.x) : Math.random() * Math.PI * 2, step = S.gap / S.r;
    for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * step;
        e.stakes.push({ x: s.x + Math.cos(a) * S.r, y: s.y + Math.sin(a) * S.r, a, life: S.life, hits: new Map() });
    }
    if (inView(s)) spawnParticles(s.x + Math.cos(base) * S.r, s.y + Math.sin(base) * S.r, '#A1887F', 8, 60, 0.35, 2.5);
}
function updateStakes(e, dt) {
    const S = STAKE, f = CONFIG.nova.knockbackFriction;
    for (let i = e.stakes.length - 1; i >= 0; i--) {
        const k = e.stakes[i];
        if ((k.life -= dt) <= 0) { e.stakes.splice(i, 1); continue; }
        monsterGrid.forEachTouching(k, S.hit, m => {
            if (!m.isAlive || isFlying(m) || (k.hits.get(m) || 0) > worldTime) return;
            k.hits.set(m, worldTime + S.cd);
            m.takeDamage(S.damage);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, '#D7CCC8', 3, 50, 0.25, 1.8);
            if (m.isAlive) m.knockVel = { x: Math.cos(k.a) * S.push * f, y: Math.sin(k.a) * S.push * f };
        });
    }
}
// 拒馬：兩根削尖的木樁交叉成 X（樹皮色、淺色尖頭朝外），中間一根橫木綁住，底下一圈土影
function drawChevalStake(g) {
    g.fillStyle = 'rgba(40,28,20,0.35)'; g.beginPath(); g.ellipse(0, 3, 10, 4, 0, 0, Math.PI * 2); g.fill();
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#6D4C41'; g.beginPath(); g.rect(-9, -1.8, 18, 3.6); g.fill(); g.stroke();
    for (const s of [-1, 1]) {
        g.save(); g.rotate(s * 0.75);
        g.fillStyle = '#8D6E63'; g.beginPath(); g.rect(-9, -1.7, 15, 3.4); g.fill(); g.stroke();
        g.fillStyle = '#EFEBE9'; g.beginPath(); g.moveTo(6, -1.7); g.lineTo(12, 0); g.lineTo(6, 1.7); g.closePath(); g.fill(); g.stroke();
        g.restore();
    }
    g.strokeStyle = '#D7CCC8'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-1.5, -2.5); g.lineTo(1.5, 2.5); g.moveTo(1.5, -2.5); g.lineTo(-1.5, 2.5); g.stroke();
}

// 舊路（稀有）：一道金色虛線從主角拉到上一次停的地方，那裡冒一圈光
class OldPathEffect extends TimedEffect {
    constructor(from, to) {
        super({ x: to.x, y: to.y }, OLD_PATH.time); this.from = { x: from.x, y: from.y };
        if (inView(to)) spawnParticles(to.x, to.y, OLD_PATH.color, 8, 60, 0.4, 2.2);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = this.from, b = this.pos;
        if (!inView(a) && !inView(b)) return;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        ctx.setLineDash([6, 8]); ctx.lineDashOffset = -k * 40;
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = OLD_PATH.color; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = OLD_PATH.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(b.x, b.y, 10 + 20 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 守株（稀有）：被抓到的那隻頭上一圈金色準星縮緊
class HuntMarkEffect extends TimedEffect {
    constructor(m) { super({ x: m.pos.x, y: m.pos.y }, 0.4); this.m = m; }
    draw(ctx) {
        const m = this.m, c = m.isAlive ? m.pos : this.pos;
        if (!inView(c)) return;
        const k = 1 - this.life / this.duration, r = (m.radius + 8) * (1.6 - 0.6 * k);
        ctx.save();
        ctx.globalAlpha = 1 - k * k;
        for (const [w, col] of [[4.5, SHAPE_OUTLINE], [2.2, '#FFE082']]) {
            ctx.strokeStyle = col; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; ctx.moveTo(c.x + Math.cos(a) * r * 0.6, c.y + Math.sin(a) * r * 0.6); ctx.lineTo(c.x + Math.cos(a) * r * 1.25, c.y + Math.sin(a) * r * 1.25); }
            ctx.stroke();
        }
        ctx.restore();
    }
}

// 陷阱補的機關的畫法：地上的（彈板、炸蕈、蜂窩、落石的影子、彈飛的怪的影子）、天上站著的（懸著的大石、拒馬、蜂、孢子雲、鋸片）
function drawTrapperGround(ctx, e) {
    const base = ctx.getTransform();
    if (e.boards.length) {
        const B = BOARD, S = B.size, spr = elfSprite('board', S, drawBoard);
        for (const b of e.boards) {
            if (!inView(b)) continue;
            ctx.globalAlpha = Math.min(1, b.life / B.fade);
            drawImageAt(ctx, base, spr, b.x, b.y, b.rot, 1, -S / 2, -S / 2, S, S);
        }
        ctx.setTransform(base);
    }
    if (e.puffs.length) {
        const P = PUFF, spr = elfSprite('puffball', P.size, drawPuffball);
        for (const f of e.puffs) {
            if (!inView(f)) continue;
            const s = P.size * f.s * (1 + 0.04 * Math.sin(worldTime * 3 + f.x));
            ctx.globalAlpha = Math.min(1, f.life / P.fade);
            ctx.drawImage(spr, f.x - s / 2, f.y - s * 0.7, s, s);
        }
    }
    if (e.hives.length) {
        const H = HIVE, spr = elfSprite('hive', H.size, drawHive);
        for (const h of e.hives) {
            if (!inView(h)) continue;
            ctx.globalAlpha = Math.min(1, h.life / H.fade);
            ctx.drawImage(spr, h.x - H.size / 2, h.y - H.size * 0.8, H.size, H.size);
        }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (const k of e.rocks) {
        if (!inView(k)) continue;
        const f = k.fall >= 0 ? k.fall / ROCK.fall : 0, r = 9 + 7 * f;
        ctx.globalAlpha = Math.min(1, k.life / ROCK.fade) * (0.6 + 0.4 * f);
        ctx.beginPath(); ctx.ellipse(k.x, k.y + 4, r, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    }
    for (const f of e.flung) {
        if (!f.m.isAlive) continue;
        const k = Math.min(1, f.t / BOARD.time), x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k + f.m.radius * 0.6;
        if (!inView({ x, y })) continue;
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.ellipse(x, y, f.m.radius * 0.8, f.m.radius * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
}
function drawTrapperWorld(ctx, e) {
    const base = ctx.getTransform();
    if (e.rocks.length) {
        const R = ROCK, S = R.size, spr = elfSprite('rock', S, drawRock);
        ctx.lineCap = 'round';
        for (const k of e.rocks) {
            const f = k.fall >= 0 ? k.fall / R.fall : 0, h = R.height * (1 - f * f), sw = k.fall >= 0 ? 0 : Math.sin(worldTime * 1.5 + k.sway) * 2;
            const x = k.x + sw, y = k.y - h;
            if (!inView({ x, y: k.y })) continue;
            ctx.globalAlpha = Math.min(1, k.life / R.fade);
            // 繩子往上拉出畫面（掉下來時繩子斷了，不畫）
            if (k.fall < 0) {
                ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3;
                ctx.beginPath(); ctx.moveTo(x, y - S * 0.45); ctx.lineTo(k.x, y - S * 0.45 - R.rope); ctx.stroke();
                ctx.strokeStyle = '#D7CCC8'; ctx.lineWidth = 1.5; ctx.stroke();
            }
            ctx.drawImage(spr, x - S / 2, y - S / 2, S, S);
        }
    }
    if (e.stakes.length) {
        const S = STAKE.size, spr = elfSprite('cheval', S, drawChevalStake);
        for (const k of e.stakes) {
            if (!inView(k)) continue;
            ctx.globalAlpha = Math.min(1, k.life / STAKE.fade);
            drawImageAt(ctx, base, spr, k.x, k.y, k.a, 1, -S / 2, -S / 2, S, S);
        }
        ctx.setTransform(base);
    }
    if (e.hives.length) {
        const B = HIVE.bee, sA = elfSprite('beeA', B, g => drawBee(g, true)), sB = elfSprite('beeB', B, g => drawBee(g, false));
        const fA = elfSprite('beeAf', B, g => { g.scale(-1, 1); drawBee(g, true); }), fB = elfSprite('beeBf', B, g => { g.scale(-1, 1); drawBee(g, false); });
        for (const h of e.hives) {
            ctx.globalAlpha = Math.min(1, h.life / HIVE.fade);
            for (const b of h.bees) {
                if (!inView(b)) continue;
                const up = Math.sin(b.ph * 3) > 0;
                ctx.drawImage(b.fx ? (up ? fA : fB) : (up ? sA : sB), b.x - B / 2, b.y - B / 2, B, B);
            }
        }
    }
    if (e.spores.length) {
        const P = PUFF, spr = elfSprite('spores', P.r * 2, drawSporeCloud), s = P.r * 2;
        for (const c of e.spores) {
            if (!circleInView(c, P.r)) continue;
            const k = c.life / P.cloud, grow = Math.min(1, (P.cloud - c.life) / 0.25);
            ctx.globalAlpha = Math.min(1, k * 2) * 0.9;
            drawImageAt(ctx, base, spr, c.x, c.y - 6, c.rot + worldTime * 0.3, 0.6 + 0.4 * grow, -s / 2, -s / 2, s, s);
        }
        ctx.setTransform(base);
    }
    if (e.saws.length) {
        const S = SAW_JAW.size, spr = elfSprite('saw', S, drawSawBlade);
        ctx.globalAlpha = 0.95;
        for (const s of e.saws) {
            const m = s.m;
            if (!inView(m.pos)) continue;
            drawImageAt(ctx, base, spr, m.pos.x, m.pos.y + (m.imageHeight ? m.imageHeight * 0.32 : m.radius), worldTime * SAW_JAW.spin, 1, -S / 2, -S / 2, S, S);
        }
        ctx.setTransform(base);
    }
    ctx.globalAlpha = 1;
}

// ---------- 森林之友補到 14 種 ----------
function updateWild(e, p, moving, dt) {
    const fight = !gameState.betweenWaves;
    if (bl('hedgehog') && fight && (e.hogT -= dt) <= 0) { e.hogT = HEDGEHOG.every; releaseHogs(e, p); }
    if (e.hogs.length) updateHogs(e, dt);
    if (e.snakes.length) updateSnakes(e, dt);
    if (bl('pangolin') && fight && (e.pangT -= dt) <= 0) { e.pangT = pangolinEvery(); digPangolin(p); }
    if (e.slams.length) updateSlams(e, dt);
    if (bl('firefly') || e.flies.length) updateFlies(e, p, moving, dt);
    if (e.cubs.length) updateCubs(e, dt);
    if (bl('toad')) updateToad(e, p, dt); else e.toad = null;
    if (bl('whiteStag')) updateStag(e, p, dt); else e.stag = null;
    if (e.prey && (!e.prey.m.isAlive || (e.prey.t -= dt) <= 0)) e.prey = null;
}

// 刺蝟
function releaseHogs(e, p) {
    const H = HEDGEHOG, n = blessVal('hedgehog'), ts = nearestMonsters(p.pos, H.reach, n);
    if (!ts.length) return;
    for (let i = 0; i < n; i++) e.hogs.push({ x: p.pos.x + randomInRange(-8, 8), y: p.pos.y + 8, t: ts[i % ts.length], life: H.life, spin: Math.random() * 6 });
}
function updateHogs(e, dt) {
    const H = HEDGEHOG;
    for (let i = e.hogs.length - 1; i >= 0; i--) {
        const h = e.hogs[i];
        if (!h.t.isAlive) h.t = nearestMonsters(h, H.reach, 1)[0] || h.t;
        const dx = h.t.pos.x - h.x, dy = h.t.pos.y - h.y, d = Math.hypot(dx, dy) || 1, v = H.speed * dt;
        h.x += dx / d * Math.min(v, d); h.y += dy / d * Math.min(v, d);
        h.spin += (dx < 0 ? -1 : 1) * v / (H.size * 0.45);
        if ((h.life -= dt) > 0 && (d > h.t.radius + 8 || !h.t.isAlive)) continue;
        e.hogs.splice(i, 1);
        monsterGrid.forEachTouching(h, H.r, m => { if (m.isAlive) m.takeDamage(H.damage); });
        gameState.visualEffects.push(new QuillBurstEffect(h));
    }
}
// 蜷成球的刺蝟：一圈褐色的尖刺（尖端淡色），中間露出一點米色的臉
function drawHogBall(g) {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#5D4037';
    g.beginPath();
    for (let i = 0; i < 28; i++) { const a = i * Math.PI / 14, r = i % 2 ? 7 : 10.5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#D7CCC8'; g.lineWidth = 0.9;
    g.beginPath();
    for (let i = 0; i < 14; i++) { const a = i * Math.PI / 7; g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8); g.lineTo(Math.cos(a) * 10, Math.sin(a) * 10); }
    g.stroke();
    g.fillStyle = '#8D6E63'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#FFE0B2'; g.beginPath(); g.ellipse(1.5, 1, 3, 2.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(4, 1.5, 0.9, 0, Math.PI * 2); g.arc(1.2, -0.3, 0.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-3, -3, 2, 1.2, -0.6, 0, Math.PI * 2); g.fill();
}
// 刺蝟張開：側身的刺蝟（背上一排排尖刺、米色的臉、黑鼻頭、小腳），炸刺的時候露出來
function drawHedgehog(g) {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#5D4037';
    g.beginPath(); g.moveTo(-11, 3);
    for (let i = 0; i <= 10; i++) { const a = Math.PI + i * Math.PI / 10, r = i % 2 ? 7 : 11; g.lineTo(Math.cos(a) * r - 1, Math.sin(a) * r * 0.85 + 3); }
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFE0B2'; g.beginPath(); g.moveTo(5, -2); g.quadraticCurveTo(13, 0, 13, 3); g.quadraticCurveTo(9, 6, 4, 5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(13, 2.6, 1, 0, Math.PI * 2); g.arc(8, 0.8, 0.8, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#8D6E63';
    for (const x of [-6, 4]) { g.beginPath(); g.ellipse(x, 5, 1.8, 1.4, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
}
// 炸刺：刺蝟張開、一圈尖刺往外射（淡色的尖、深色描邊），然後淡掉
class QuillBurstEffect extends TimedEffect {
    constructor(at) {
        super({ x: at.x, y: at.y }, HEDGEHOG.pop); this.a0 = Math.random() * Math.PI;
        if (inView(at)) spawnParticles(at.x, at.y, '#BCAAA4', 6, 70, 0.3, 2);
        Sfx.play('hit');
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const H = HEDGEHOG, k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y;
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        ctx.lineCap = 'round';
        for (const [w, c] of [[3.4, SHAPE_OUTLINE], [1.6, '#D7CCC8']]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath();
            for (let i = 0; i < H.quills; i++) {
                const a = this.a0 + i * Math.PI * 2 / H.quills, r0 = 6 + H.r * 0.7 * k, r1 = r0 + 9;
                ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
            }
            ctx.stroke();
        }
        const S = H.size;
        ctx.drawImage(elfSprite('hedgehog', S, drawHedgehog), x - S / 2, y - S / 2, S, S);
        ctx.restore();
    }
}

// 青蛇
function coilSnake(m) {
    const e = elfState(), s = e.snakes.find(c => c.m === m);
    if (s) { s.t = snakeLife(); return; }
    e.snakes.push({ m, t: snakeLife(), tick: GREEN_SNAKE.tick, bite: 0 });
}
function updateSnakes(e, dt) {
    const G = GREEN_SNAKE;
    for (let i = e.snakes.length - 1; i >= 0; i--) {
        const s = e.snakes[i];
        if (!s.m.isAlive || (s.t -= dt) <= 0) { e.snakes.splice(i, 1); continue; }
        s.bite = Math.max(0, s.bite - dt);
        if ((s.tick -= dt) > 0) continue;
        s.tick = G.tick; s.bite = 0.15;
        s.m.takeDamage(G.damage);
    }
}
// 青蛇：一條盤成兩圈的青綠色蛇（背上深色菱紋、淡黃肚子），蛇頭抬起、黃眼睛；bite＝咬下去那一格（頭往前伸、張嘴）
function drawGreenSnake(g, bite) {
    g.lineCap = 'round';
    for (const [w, c] of [[6, SHAPE_OUTLINE], [4, '#66BB6A']]) {
        g.strokeStyle = c; g.lineWidth = w;
        g.beginPath(); g.ellipse(0, 6, 10, 3.6, 0, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.ellipse(0, 2.5, 7.5, 2.8, 0, Math.PI * 0.95, Math.PI * 2.2); g.stroke();
    }
    g.fillStyle = '#2E7D32';
    for (const a of [0.4, 1.4, 2.4, 3.6, 4.6, 5.6]) { g.beginPath(); g.arc(Math.cos(a) * 10, 6 + Math.sin(a) * 3.6, 1, 0, Math.PI * 2); g.fill(); }
    const hx = bite ? 9 : 6, hy = bite ? -6 : -4;
    for (const [w, c] of [[6, SHAPE_OUTLINE], [4, '#66BB6A']]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(5, 2); g.quadraticCurveTo(4, -3, hx - 2, hy); g.stroke(); }
    g.lineWidth = 1.2; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = '#81C784';
    g.beginPath(); g.ellipse(hx, hy, 4, 2.8, bite ? -0.3 : 0, 0, Math.PI * 2); g.fill(); g.stroke();
    if (bite) { g.fillStyle = '#FFF9C4'; g.beginPath(); g.moveTo(hx + 2, hy); g.lineTo(hx + 5.5, hy - 1.5); g.lineTo(hx + 5.5, hy + 1.5); g.closePath(); g.fill(); g.stroke(); }
    g.fillStyle = '#FFEB3B'; g.beginPath(); g.arc(hx + 1, hy - 1, 1.1, 0, Math.PI * 2); g.fill();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(hx + 1.2, hy - 1, 0.5, 0, Math.PI * 2); g.fill();
}

// 穿山甲
function digPangolin(p) {
    const P = PANGOLIN, near = nearestMonsters(p.pos, P.reach, 12);
    if (!near.length) return;
    let best = near[0], bestN = -1;
    for (const m of near) {
        let n = 0;
        monsterGrid.forEachTouching(m.pos, P.r, o => { if (o.isAlive) n++; });
        if (n > bestN) { bestN = n; best = m; }
    }
    gameState.visualEffects.push(new PangolinEffect({ x: best.pos.x, y: best.pos.y }));
}
// 穿山甲鑽出來：地上先鼓起一個土包（抖動、冒土屑），掀起時土塊往外噴、一圈怪被掀翻，穿山甲從洞裡探出上半身再縮回去
class PangolinEffect extends TimedEffect {
    constructor(at) { super(at, PANGOLIN.rise + PANGOLIN.out); this.done = false; }
    update(dt) {
        super.update(dt);
        const P = PANGOLIN;
        if (this.done || this.duration - this.life < P.rise) return;
        this.done = true;
        monsterGrid.forEachTouching(this.pos, P.r, m => { if (!m.isAlive) return; m.takeDamage(P.damage); if (m.isAlive) m.stun(P.stun); });
        addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y, r0: 10, r1: P.r, width: 5, color: '#A1887F', life: 0.35 });
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, '#8D6E63', 14, 140, 0.45, 3);
        addShake(1.5);
        Sfx.play('hit');
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const P = PANGOLIN, t = this.duration - this.life, x = this.pos.x, y = this.pos.y;
        ctx.save();
        // 土包／土洞
        const up = t < P.rise ? t / P.rise : 1, jit = t < P.rise ? Math.sin(t * 60) * 1.5 : 0;
        ctx.fillStyle = '#5D4037'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(x + jit, y + 4, 18, 6 + 3 * up, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#8D6E63';
        ctx.beginPath(); ctx.ellipse(x + jit, y + 2 - 3 * up, 13, 3 + 4 * up, 0, Math.PI, 0); ctx.fill(); ctx.stroke();
        if (t >= P.rise) {
            const k = (t - P.rise) / P.out, h = Math.sin(Math.min(1, k * 1.6) * Math.PI) * 16, S = P.size;
            ctx.beginPath(); ctx.ellipse(x, y + 2, 14, 5, 0, 0, Math.PI * 2); ctx.fillStyle = '#3E2723'; ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.rect(x - S, y - S * 2, S * 2, S * 2 + 2); ctx.clip();
            ctx.drawImage(elfSprite('pangolin', S, drawPangolin), x - S / 2, y + 6 - h - S / 2, S, S);
        }
        ctx.restore();
    }
}
// 穿山甲：探出上半身，背上一片片橄欖褐的鱗甲（一排排疊著、亮邊），尖尖的長鼻、小黑眼、兩隻前爪
function drawPangolin(g) {
    g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#8D6E63';
    g.beginPath(); g.moveTo(-10, 12); g.quadraticCurveTo(-12, -6, 0, -9); g.quadraticCurveTo(10, -9, 11, 2); g.lineTo(9, 12); g.closePath(); g.fill(); g.stroke();
    for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 4 - (row === 0 ? 1 : 0); i++) {
            const x = -7 + i * 5 + row * 1.5, y = -6 + row * 5.5;
            g.fillStyle = row % 2 ? '#A1887F' : '#8D6E63';
            g.beginPath(); g.moveTo(x - 3, y); g.quadraticCurveTo(x, y - 3.2, x + 3, y); g.quadraticCurveTo(x, y + 3.6, x - 3, y); g.fill(); g.stroke();
            g.strokeStyle = '#D7CCC8'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(x - 2, y - 0.6); g.quadraticCurveTo(x, y - 2.4, x + 2, y - 0.6); g.stroke();
            g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
        }
    }
    g.fillStyle = '#D7CCC8';
    g.beginPath(); g.moveTo(7, -4); g.quadraticCurveTo(15, -4, 17, 0); g.quadraticCurveTo(13, 3, 7, 3); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(10.5, -1.6, 1, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#BCAAA4';
    for (const x of [-4, 5]) { g.beginPath(); g.ellipse(x, 11, 2.6, 1.8, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
}

// 抓摔
function hawkSlam(t) {
    const H = HAWK_SLAM, e = elfState();
    if (e.slams.some(s => s.m === t)) return;
    // 摔到哪：toss 格內怪最擠的那隻旁邊；附近沒別的怪就往原地砸
    let at = { x: t.pos.x, y: t.pos.y }, bestN = 0;
    for (const m of nearestMonsters(t.pos, H.toss, 10)) {
        if (m === t) continue;
        let n = 0;
        monsterGrid.forEachTouching(m.pos, slamR(), o => { if (o.isAlive && o !== t) n++; });
        if (n > bestN) { bestN = n; at = { x: m.pos.x, y: m.pos.y }; }
    }
    if (!t.stun(H.time + 0.1)) { slamLand({ x: t.pos.x, y: t.pos.y }, t); return; }
    e.slams.push({ m: t, t: 0, x0: t.pos.x, y0: t.pos.y, x1: at.x, y1: at.y });
}
function updateSlams(e, dt) {
    const H = HAWK_SLAM;
    for (let i = e.slams.length - 1; i >= 0; i--) {
        const s = e.slams[i], m = s.m;
        s.t += dt;
        const k = Math.min(1, s.t / H.time);
        if (m.isAlive) { m.pos.x = s.x0 + (s.x1 - s.x0) * k; m.pos.y = s.y0 + (s.y1 - s.y0) * k - Math.sin(k * Math.PI) * H.lift; }
        if (k < 1) continue;
        e.slams.splice(i, 1);
        if (m.isAlive) { m.pos.x = s.x1; m.pos.y = s.y1; }
        slamLand({ x: s.x1, y: s.y1 }, m);
    }
}
function slamLand(at, m) {
    const H = HAWK_SLAM, R = slamR();
    if (m.isAlive) m.takeDamage(H.damage);
    monsterGrid.forEachTouching(at, R, o => { if (o !== m && o.isAlive) o.takeDamage(H.damage); });
    gameState.visualEffects.push(new SlamCrackEffect(at, R));
    addShake(1.5);
}
// 摔在地上：一圈塵土＋地上裂開幾道放射狀的裂紋，幾根鷹羽飄落
class SlamCrackEffect extends TimedEffect {
    constructor(at, R) {
        super({ x: at.x, y: at.y + 6 }, 0.5); this.R = R; this.a0 = Math.random() * Math.PI;
        addWorldFx({ kind: 'ring', x: at.x, y: at.y + 6, r0: 8, r1: R, width: 5, color: '#D7CCC8', life: 0.35 });
        if (inView(at)) { spawnParticles(at.x, at.y + 6, '#A1887F', 12, 120, 0.4, 2.6); spawnParticles(at.x, at.y - 10, '#EFEBE9', 4, 50, 0.6, 2); }
        Sfx.play('hit');
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y, R = this.R * 0.7;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.lineCap = 'round';
        for (const [w, c] of [[3.2, SHAPE_OUTLINE], [1.4, '#8D6E63']]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const a = this.a0 + i * Math.PI / 3, bend = a + 0.25;
                ctx.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 3);
                ctx.lineTo(x + Math.cos(bend) * R * 0.55, y + Math.sin(bend) * R * 0.28);
                ctx.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R * 0.5);
            }
            ctx.stroke();
        }
        ctx.restore();
    }
}

// 螢火
function updateFlies(e, p, moving, dt) {
    const F = FIREFLY, max = blessVal('firefly');
    if (!moving && bl('firefly') && !gameState.betweenWaves) {
        e.flyT += dt;
        const orbiting = e.flies.filter(f => !f.t).length;
        if (e.flyT >= F.gather && orbiting < max) {
            e.flyT = 0;
            e.flies.push({ x: p.pos.x + randomInRange(-30, 30), y: p.pos.y + randomInRange(-30, 10), a: Math.random() * Math.PI * 2, t: null, life: F.life, ph: Math.random() * 6 });
        }
    } else e.flyT = 0;
    if (moving && e.flies.some(f => !f.t)) {
        const idle = e.flies.filter(f => !f.t), ts = nearestMonsters(p.pos, F.reach, idle.length);
        if (ts.length) idle.forEach((f, i) => { f.t = ts[i % ts.length]; f.life = F.life; });
    }
    for (let i = e.flies.length - 1; i >= 0; i--) {
        const f = e.flies[i];
        f.ph += dt * 6;
        if (!f.t) {
            f.a += dt * F.spin;
            const tx = p.pos.x + Math.cos(f.a) * F.orbit, ty = p.pos.y - 10 + Math.sin(f.a) * F.orbit * 0.6;
            f.x += (tx - f.x) * Math.min(1, dt * 6); f.y += (ty - f.y) * Math.min(1, dt * 6);
            continue;
        }
        if (!f.t.isAlive) f.t = nearestMonsters(f, F.reach, 1)[0] || f.t;
        const dx = f.t.pos.x - f.x, dy = f.t.pos.y - f.y, d = Math.hypot(dx, dy) || 1, v = F.speed * dt;
        f.x += dx / d * Math.min(v, d); f.y += dy / d * Math.min(v, d);
        if ((f.life -= dt) > 0 && d > f.t.radius && f.t.isAlive) continue;
        e.flies.splice(i, 1);
        monsterGrid.forEachTouching(f, F.r, m => { if (m.isAlive) m.takeDamage(F.damage); });
        addWorldFx({ kind: 'ring', x: f.x, y: f.y, r0: 4, r1: F.r, width: 3, color: F.glow, life: 0.25 });
        if (inView(f)) spawnParticles(f.x, f.y, '#F0F4C3', 6, 70, 0.3, 2);
    }
}
// 螢火蟲：小小的深褐身體、兩片半透明的翅膀，尾巴一大顆黃綠色的光
function drawFirefly(g) {
    g.lineWidth = 0.9; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 2.6, -2.4, 2.4, 1.4, s * 0.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#4E342E'; g.beginPath(); g.ellipse(0, -1.5, 1.6, 2.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#EEFF41'; g.beginPath(); g.ellipse(0, 2.4, 2.2, 2.8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(-0.5, 1.8, 0.8, 0, Math.PI * 2); g.fill();
}

// 小狐
function spawnCub(f) {
    elfState().cubs.push({ x: f.pos.x, y: f.pos.y, t: null, life: cubLife(), cd: 0, face: f.facingDirection || 1, hop: 0 });
    if (inView(f.pos)) spawnParticles(f.pos.x, f.pos.y, '#E0F7FA', 6, 50, 0.35, 2);
}
function updateCubs(e, dt) {
    const C = FOX_CUBS;
    for (let i = e.cubs.length - 1; i >= 0; i--) {
        const c = e.cubs[i];
        if ((c.life -= dt) <= 0) { e.cubs.splice(i, 1); continue; }
        c.cd = Math.max(0, c.cd - dt);
        if (!c.t || !c.t.isAlive) c.t = nearestMonsters(c, C.seek, 1)[0] || null;
        if (!c.t) continue;
        const dx = c.t.pos.x - c.x, dy = c.t.pos.y - c.y, d = Math.hypot(dx, dy) || 1, reach = c.t.radius + C.bite;
        c.face = dx < 0 ? -1 : 1;
        if (d > reach) { const v = Math.min(d - reach, C.speed * dt); c.x += dx / d * v; c.y += dy / d * v; c.hop += dt * 14; continue; }
        if (c.cd > 0) continue;
        c.cd = C.cd;
        c.t.takeDamage(C.damage);
        if (inView(c.t.pos)) spawnParticles(c.t.pos.x, c.t.pos.y, '#E0F7FA', 3, 50, 0.25, 1.8);
    }
}

// 蟾蜍
function updateToad(e, p, dt) {
    const T = TOAD;
    if (!e.toad) e.toad = { x: p.pos.x + T.sitX, y: p.pos.y + T.sitY, cd: T.every, lick: null, face: 1, hop: 0 };
    const d = e.toad, gx = p.pos.x + T.sitX, gy = p.pos.y + T.sitY, far = Math.hypot(gx - d.x, gy - d.y);
    d.x += (gx - d.x) * Math.min(1, dt * T.follow); d.y += (gy - d.y) * Math.min(1, dt * T.follow);
    d.hop = far > 6 ? d.hop + dt * 12 : 0;
    if (d.lick) {
        d.lick.t += dt;
        const L = d.lick, half = T.tongue / 2;
        if (L.m.isAlive) { L.x = L.m.pos.x; L.y = L.m.pos.y; }
        if (!L.hit && L.t >= half) {
            L.hit = true;
            if (L.m.isAlive) { L.m.takeDamage(T.damage); if (L.m.isAlive) L.m.applySlow(T.slow, T.slowTime); }
            if (inView(L)) spawnParticles(L.x, L.y, T.tip, 5, 50, 0.3, 2);
        }
        if (L.t >= T.tongue) d.lick = null;
        return;
    }
    if (gameState.betweenWaves || (d.cd -= dt) > 0) return;
    const m = nearestMonsters(d, T.reach, 1)[0];
    if (!m) return;
    d.cd = toadEvery();
    d.face = m.pos.x < d.x ? -1 : 1;
    d.lick = { m, t: 0, x: m.pos.x, y: m.pos.y, hit: false };
}
// 蟾蜍：蹲著的胖蟾蜍（橄欖綠的背、深色疣點、淡黃肚子），頭頂兩顆鼓起的大眼睛（金黃眼珠），兩隻前腳撐地；puff＝吐舌時鼓起喉嚨
function drawToad(g, puff) {
    g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#7CB342';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 8, 7, 4.5, 2.6, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#827717'; g.beginPath(); g.ellipse(0, 1, 11, 8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#5D6B10';
    for (const [x, y, r] of [[-5, -2, 1.4], [3, -3, 1.2], [6, 2, 1.3], [-7, 3, 1.1], [-1, 1, 1]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#F0F4C3'; g.beginPath(); g.ellipse(4, 5, puff ? 6 : 5, puff ? 4.2 : 2.8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const x of [2, 8]) {
        g.fillStyle = '#827717'; g.beginPath(); g.arc(x, -6, 3.4, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#FFCA28'; g.beginPath(); g.arc(x + 0.4, -6.4, 2.2, 0, Math.PI * 2); g.fill();
        g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.ellipse(x + 0.6, -6.4, 1.4, 0.7, 0, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1; g.beginPath(); g.moveTo(1, 1.6); g.quadraticCurveTo(7, 3, 11, 0.5); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-4, -4, 3, 1.5, -0.4, 0, Math.PI * 2); g.fill();
}

// 白鹿（稀有）
function updateStag(e, p, dt) {
    const S = STAG;
    if (!e.stag) e.stag = { a: Math.random() * Math.PI * 2, x: p.pos.x, y: p.pos.y, gait: 0, hits: new Map() };
    const s = e.stag;
    s.a += S.spin * dt; s.gait += dt;
    const nx = p.pos.x + Math.cos(s.a) * S.r, ny = p.pos.y + Math.sin(s.a) * S.r * 0.75;
    s.face = nx < s.x ? -1 : 1;
    s.x = nx; s.y = ny;
    if (gameState.betweenWaves) return;
    const f = CONFIG.nova.knockbackFriction;
    monsterGrid.forEachTouching(s, S.hit, m => {
        if (!m.isAlive || (s.hits.get(m) || 0) > worldTime) return;
        s.hits.set(m, worldTime + S.cd);
        m.takeDamage(S.damage);
        if (!m.isAlive) return;
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1;
        m.knockVel = { x: dx / d * S.push * f, y: dy / d * S.push * f };
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, '#FFFFFF', 4, 70, 0.3, 2);
    });
}

// 獵號（稀有）
function markPrey(m) {
    const e = elfState();
    if (e.prey && e.prey.m === m) { e.prey.t = PREY.keep; return; }
    e.prey = { m, t: PREY.keep, born: worldTime };
}
// 獵物頭上：一個淡綠的獸掌印（深色描邊、亮面）
function drawPreyMark(g) {
    g.lineWidth = 1.3; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = '#C5E1A5';
    g.beginPath(); g.ellipse(0, 2.5, 4.6, 3.8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const [x, y] of [[-5, -2.5], [-1.8, -5.2], [1.8, -5.2], [5, -2.5]]) { g.beginPath(); g.ellipse(x, y, 1.7, 2.1, x * 0.08, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.ellipse(-1.5, 1.2, 1.6, 1, -0.4, 0, Math.PI * 2); g.fill();
}

// 森林之友補的卡的畫法：地上的（獵物腳下一圈）與上層的（刺蝟、青蛇、螢火、小狐、蟾蜍、白鹿、被抓起來的怪的影子）
function drawWildGround(ctx, e) {
    const pr = e.prey;
    if (pr && pr.m.isAlive && inView(pr.m.pos)) {
        const m = pr.m, r = m.radius + 10, pulse = 1 + 0.08 * Math.sin(worldTime * 6);
        ctx.save();
        ctx.strokeStyle = '#C5E1A5'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]); ctx.lineDashOffset = -worldTime * 20;
        ctx.beginPath(); ctx.ellipse(m.pos.x, m.pos.y + m.radius * 0.6, r * pulse, r * 0.45 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
    for (const s of e.slams) {
        if (!inView({ x: s.x1, y: s.y1 })) continue;
        const k = Math.min(1, s.t / HAWK_SLAM.time), x = s.x0 + (s.x1 - s.x0) * k, y = s.y0 + (s.y1 - s.y0) * k;
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x, y + 8, 12 * (1 - 0.4 * Math.sin(k * Math.PI)), 4, 0, 0, Math.PI * 2); ctx.fill();
    }
}
function drawWildWorld(ctx, e) {
    if (e.hogs.length) {
        const base = ctx.getTransform(), S = HEDGEHOG.size, spr = elfSprite('hogBall', S, drawHogBall);
        for (const h of e.hogs) {
            if (!inView(h)) continue;
            ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(h.x, h.y + 9, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
            drawImageAt(ctx, base, spr, h.x, h.y, h.spin, 1, -S / 2, -S / 2, S, S);
            ctx.setTransform(base);
        }
    }
    if (e.snakes.length) {
        const S = GREEN_SNAKE.size, a = elfSprite('snakeIdle', S, g => drawGreenSnake(g, false)), b = elfSprite('snakeBite', S, g => drawGreenSnake(g, true));
        for (const s of e.snakes) {
            const m = s.m;
            if (!inView(m.pos)) continue;
            ctx.globalAlpha = Math.min(1, s.t / 0.3);
            ctx.drawImage(s.bite > 0 ? b : a, m.pos.x - S / 2, m.pos.y + m.radius * 0.4 - S / 2, S, S);
        }
        ctx.globalAlpha = 1;
    }
    if (e.cubs.length) {
        const img = images[CONFIG.companion.imageName];
        if (img) {
            const w = CONFIG.companion.radius * CONFIG.companion.imgScaleMultiplier * FOX_CUBS.scale, h = w * img.naturalHeight / img.naturalWidth;
            for (const c of e.cubs) {
                if (!inView(c)) continue;
                const lift = Math.abs(Math.sin(c.hop)) * 4;
                ctx.save();
                ctx.globalAlpha = Math.min(1, c.life / FOX_CUBS.fade);
                ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(c.x, c.y + h * 0.4, w * 0.3, 3, 0, 0, Math.PI * 2); ctx.fill();
                ctx.translate(c.x, c.y - lift); ctx.scale(c.face, 1);
                ctx.drawImage(img, -w / 2, -h / 2, w, h);
                ctx.restore();
            }
        }
    }
    const d = e.toad;
    if (d && inView(d)) {
        const T = TOAD, S = T.size, L = d.lick, mouth = { x: d.x + d.face * 6, y: d.y + 2 };
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(d.x, d.y + 10, 12, 3.5, 0, 0, Math.PI * 2); ctx.fill();
        if (L) {
            const k = 1 - Math.abs(1 - 2 * L.t / T.tongue), tx = mouth.x + (L.x - mouth.x) * k, ty = mouth.y + (L.y - mouth.y) * k;
            ctx.save();
            ctx.lineCap = 'round';
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 5.5; ctx.beginPath(); ctx.moveTo(mouth.x, mouth.y); ctx.lineTo(tx, ty); ctx.stroke();
            ctx.strokeStyle = T.tip; ctx.lineWidth = 3; ctx.stroke();
            ctx.fillStyle = T.tip; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
            ctx.beginPath(); ctx.arc(tx, ty, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        ctx.save();
        ctx.translate(d.x, d.y - Math.abs(Math.sin(d.hop)) * 5); ctx.scale(d.face, 1);
        ctx.drawImage(L ? elfSprite('toadPuff', S, g => drawToad(g, true)) : elfSprite('toad', S, g => drawToad(g, false)), -S / 2, -S / 2, S, S);
        ctx.restore();
    }
    const s = e.stag, stag = images.white_stag;
    if (s && stag && inView(s)) {
        const w = STAG.width, h = w * stag.naturalHeight / stag.naturalWidth, up = Math.abs(Math.sin(s.gait / STAG.gait * Math.PI)) * STAG.hop;
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(s.x, s.y + h * 0.42, w * 0.32 * (1 - up / STAG.hop * 0.25), 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.save();
        ctx.translate(s.x, s.y - up); ctx.scale(s.face || 1, 1);
        ctx.drawImage(stag, -w / 2, -h / 2, w, h);
        ctx.restore();
    }
    if (e.flies.length) {
        const S = FIREFLY.size, spr = elfSprite('firefly', S, drawFirefly), glow = getGlowSprite(FIREFLY.glow);
        for (const f of e.flies) {
            if (!inView(f)) continue;
            const g = S * (1.1 + 0.25 * Math.sin(f.ph));
            ctx.drawImage(glow, f.x - g, f.y - g, g * 2, g * 2);
            ctx.drawImage(spr, f.x - S / 2, f.y - S / 2, S, S);
        }
    }
    const pr = e.prey;
    if (pr && pr.m.isAlive && inView(pr.m.pos)) {
        const m = pr.m, S = PREY.size, pop = Math.min(1, (worldTime - pr.born) / 0.2), z = S * (0.6 + 0.4 * pop);
        const y = m.pos.y - (m.imageHeight || m.radius * 2) * 0.55 - 10;
        ctx.drawImage(elfSprite('preyMark', S, drawPreyMark), m.pos.x - z / 2, y - z / 2, z, z);
    }
}

// ---------- 月光補到 14 種 ----------
// 玉兔
function updateRabbit(e, inside, R, dt) {
    const B = RABBIT, o = e.moons[0];
    if (!o) return;
    const home = { x: o.x + B.homeX, y: o.y + B.homeY };
    if (!e.rabbit) e.rabbit = { x: home.x, y: home.y, hop: null, cd: B.every, pound: 0, lift: 0, flip: false, strike: false };
    const r = e.rabbit;
    r.pound = Math.max(0, r.pound - dt);
    if (r.hop) {
        r.hop.t += dt;
        const k = Math.min(1, r.hop.t / B.hop);
        r.x = r.hop.x0 + (r.hop.x1 - r.hop.x0) * k; r.y = r.hop.y0 + (r.hop.y1 - r.hop.y0) * k; r.lift = Math.sin(k * Math.PI) * B.lift;
        if (k < 1) return;
        r.hop = null; r.lift = 0;
        if (r.strike) { r.strike = false; rabbitPound(r); }
        return;
    }
    const dh = Math.hypot(r.x - home.x, r.y - home.y);
    r.cd -= dt;
    if (inside.length && !gameState.betweenWaves && r.cd <= 0) {
        let t = null, bd = Infinity;
        for (const o of inside) monsterGrid.forEachTouching(o, R, m => { if (!m.isAlive || m.stealthed) return; const d = distanceSq(m.pos, r); if (d < bd) { bd = d; t = m; } });
        if (t) {
            r.cd = rabbitEvery();
            const side = t.pos.x > r.x ? -1 : 1;
            rabbitHop(r, t.pos.x + side * (t.radius + 8), t.pos.y + 4, true);
            return;
        }
    }
    if (dh > R * 0.5) rabbitHop(r, home.x + randomInRange(-6, 6), home.y + randomInRange(-4, 4), false);
}
function rabbitHop(r, x, y, strike) {
    r.hop = { t: 0, x0: r.x, y0: r.y, x1: x, y1: y }; r.strike = strike; r.flip = x < r.x;
}
function rabbitPound(r) {
    const B = RABBIT, at = { x: r.x + (r.flip ? -14 : 14), y: r.y + 4 };
    r.pound = B.pound;
    monsterGrid.forEachTouching(at, B.r, m => { if (m.isAlive) m.takeDamage(B.damage); });
    addWorldFx({ kind: 'ring', x: at.x, y: at.y, r0: 6, r1: B.r, width: 4, color: MOON_SILVER, life: 0.3 });
    if (inView(at)) spawnParticles(at.x, at.y, MOON_RIM, 7, 80, 0.35, 2);
}
// 玉兔：白色的兔子坐著（長耳朵內側淡青、黑眼睛、淡青腮紅），身前一個木臼
function drawRabbit(g) {
    g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = '#8D6E63'; g.beginPath(); g.moveTo(3, 6); g.lineTo(13, 6); g.lineTo(11.5, 12); g.lineTo(4.5, 12); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#5D4037'; g.beginPath(); g.ellipse(8, 6, 5, 1.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#FAFAFA';
    g.beginPath(); g.ellipse(-3, 6, 8, 6.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(-11, 8, 2.6, 2.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const [x, a] of [[-2.5, -0.25], [1, 0.2]]) {
        g.save(); g.translate(x, -6); g.rotate(a);
        g.fillStyle = '#FAFAFA'; g.beginPath(); g.ellipse(0, -6, 2.4, 6.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#B2EBF2'; g.beginPath(); g.ellipse(0, -6, 1, 4.5, 0, 0, Math.PI * 2); g.fill();
        g.restore();
    }
    g.fillStyle = '#FAFAFA'; g.beginPath(); g.ellipse(0, -3, 6, 5.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.beginPath(); g.arc(2.6, -3.6, 1.1, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#B2EBF2'; g.beginPath(); g.ellipse(3, -1, 1.6, 1, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.ellipse(-5, 2, 2, 3, -0.4, 0, Math.PI * 2); g.fill();
}

// 弦月
function crescentFrom(o) {
    const t = nearestMonsters(o, MOON.spearRange, 1)[0];
    if (!t) return;
    gameState.visualEffects.push(new CrescentWave(o.x, o.y, Math.atan2(t.pos.y - o.y, t.pos.x - o.x)));
    Sfx.play('mageBolt');
}
class CrescentWave extends TimedEffect {
    constructor(x, y, a) {
        super({ x, y }, CRESCENT.reach / CRESCENT.speed);
        this.a = a; this.dir = { x: Math.cos(a), y: Math.sin(a) }; this.hit = new Set();
    }
    update(dt) {
        super.update(dt);
        if (!this.isAlive) return;
        const C = CRESCENT, e = elfState();
        this.pos.x += this.dir.x * C.speed * dt; this.pos.y += this.dir.y * C.speed * dt;
        monsterGrid.forEachTouching(this.pos, C.r, m => {
            if (!m.isAlive || this.hit.has(m)) return;
            this.hit.add(m);
            m.takeDamage(C.damage);
            if (bl('moonScorch')) scorch(e, m, false);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, MOON_RIM, 4, 60, 0.3, 2);
        });
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const C = CRESCENT, k = 1 - this.life / this.duration, S = C.size * (0.8 + 0.3 * k);
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / 0.15);
        ctx.drawImage(getGlowSprite(MOON_RIM), this.pos.x - S * 0.7, this.pos.y - S * 0.7, S * 1.4, S * 1.4);
        ctx.translate(this.pos.x, this.pos.y); ctx.rotate(this.a);
        ctx.drawImage(elfSprite('crescentWave', C.size, drawCrescentWave), -S / 2, -S / 2, S, S);
        ctx.restore();
    }
}
// 新月：一彎很寬的銀白新月（深色描邊、外緣淡藍、內緣白光），凸的那面朝飛的方向
function drawCrescentWave(g) {
    g.lineWidth = 1.8; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = MOON_RIM;
    g.beginPath(); g.arc(-6, 0, 24, -1.2, 1.2); g.arc(-14, 0, 20, 1.05, -1.05, true); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.arc(-6, 0, 21, -1.0, 1.0); g.arc(-11, 0, 18.5, 0.85, -0.85, true); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 1;
    g.beginPath(); g.arc(-6, 0, 26, -0.8, 0.8); g.stroke();
}

// 星座
function markStar(e, inside, R) {
    const pool = [], marked = m => e.stars.some(s => s.m === m);
    for (const o of inside) monsterGrid.forEachTouching(o, R, m => { if (m.isAlive && !m.stealthed && !marked(m)) pool.push(m); });
    let t = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
    if (!t) { const near = nearestMonsters(inside[0], MOON.spearRange, CONSTEL.n); t = near.find(m => !marked(m)) || near[0]; }
    if (!t) return;
    e.stars.push({ m: t, x: t.pos.x, y: t.pos.y, t: CONSTEL.keep, k: e.stars.filter(s => s.m === t).length });
    if (inView(t.pos)) spawnParticles(t.pos.x, t.pos.y - 20, STAR_GOLD, 4, 40, 0.3, 2);
    if (e.stars.length >= CONSTEL.n) linkStars(e);
}
function updateStarMarks(e, dt) {
    for (let i = e.stars.length - 1; i >= 0; i--) {
        const s = e.stars[i];
        if (!s.m.isAlive || (s.t -= dt) <= 0) { e.stars.splice(i, 1); continue; }
        s.x = s.m.pos.x; s.y = s.m.pos.y;
    }
}
function linkStars(e) {
    const C = CONSTEL, pts = e.stars.map(s => ({ x: s.x, y: s.y }));
    for (const s of e.stars) if (s.m.isAlive) s.m.takeDamage(C.damage);
    const hit = new Set(e.stars.map(s => s.m));
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, half = Math.hypot(b.x - a.x, b.y - a.y) / 2;
        monsterGrid.forEachInRadius(c, half + C.lineW + 40, m => {
            if (!m.isAlive || hit.has(m)) return;
            const r = C.lineW + m.radius;
            if (segmentDistSq(a.x, a.y, b.x, b.y, m.pos) > r * r) return;
            hit.add(m); m.takeDamage(C.lineDmg);
        });
    }
    gameState.visualEffects.push(new ConstellationEffect(pts));
    e.stars.length = 0;
}
// 星座連起來：三顆金白的星之間拉出銀白的線（深色描邊），每顆星炸開一圈，然後淡掉
class ConstellationEffect extends TimedEffect {
    constructor(pts) {
        super({ x: pts[0].x, y: pts[0].y }, CONSTEL.link); this.pts = pts;
        for (const p of pts) if (inView(p)) spawnParticles(p.x, p.y, STAR_GOLD, 8, 90, 0.4, 2.2);
        Sfx.play('mageBolt');
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, P = this.pts, draw = Math.min(1, k * 3);
        if (!P.some(p => inView(p))) return;
        ctx.save();
        ctx.lineCap = 'round'; ctx.globalAlpha = 1 - k * k;
        for (const [w, c] of [[6, SHAPE_OUTLINE], [3, MOON_RIM], [1.2, '#FFFFFF']]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath();
            for (let i = 0; i < P.length; i++) {
                const a = P[i], b = P[(i + 1) % P.length];
                ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * draw, a.y + (b.y - a.y) * draw);
            }
            ctx.stroke();
        }
        const S = CONSTEL.size * (1.2 + k);
        for (const p of P) ctx.drawImage(elfSprite('starMark', CONSTEL.size, drawStarMark), p.x - S / 2, p.y - S / 2, S, S);
        ctx.restore();
    }
}
// 星：一顆四角的金白星（深色描邊、中間白芯）
function drawStarMark(g) {
    g.lineWidth = 1.4; g.strokeStyle = SHAPE_OUTLINE; g.fillStyle = STAR_GOLD;
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4, r = i % 2 ? 2.6 : 7; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = STAR_CORE; g.beginPath(); g.arc(0, 0, 1.8, 0, Math.PI * 2); g.fill();
}

// 歸月
function reenterMoon(p) {
    moonBurst({ x: p.pos.x, y: p.pos.y }, blessVal('moonReentry'));
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 8, r1: 46, width: 4, color: MOON_SILVER, life: 0.35 });
    if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y, MOON_SILVER, 10, 90, 0.4, 2.2);
}

// 月蛾
function updateMoths(e, dt) {
    const M = MOTH, R = moonR();
    for (let i = e.moths.length - 1; i >= 0; i--) {
        const f = e.moths[i];
        if ((f.life -= dt) <= 0 || !e.moons.length) { e.moths.splice(i, 1); continue; }
        let o = e.moons[0];
        for (const m of e.moons) if (distanceSq(m, f) < distanceSq(o, f)) o = m;
        f.a += dt * M.spin * f.side; f.ph += dt * 14;
        const rr = R * (1 + 0.1 * Math.sin(f.ph * 0.2)), tx = o.x + Math.cos(f.a) * rr, ty = o.y + Math.sin(f.a) * rr;
        const dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy) || 1, v = Math.min(d, M.speed * dt);
        f.x += dx / d * v; f.y += dy / d * v; f.fx = dx < 0;
        if (gameState.betweenWaves) continue;
        monsterGrid.forEachTouching(f, M.hit, m => {
            if (!m.isAlive || (f.hits.get(m) || 0) > worldTime) return;
            f.hits.set(m, worldTime + M.cd);
            m.takeDamage(M.damage);
            if (inView(m.pos)) spawnParticles(f.x, f.y, MOON_RIM, 2, 40, 0.25, 1.6);
        });
    }
}
// 月蛾：淡藍的大翅膀（翅尖兩點白色眼紋）、白色毛茸茸的身體、兩根羽狀觸角；open＝翅膀張開的那一格
function drawMoth(g, open) {
    g.lineWidth = 1.2; g.strokeStyle = SHAPE_OUTLINE;
    const s = open ? 1 : 0.55;
    for (const side of [-1, 1]) {
        g.fillStyle = MOON_RIM;
        g.beginPath(); g.moveTo(0, -1); g.quadraticCurveTo(side * 9 * s, -9, side * 8 * s, -1); g.quadraticCurveTo(side * 7 * s, 3, 0, 1); g.fill(); g.stroke();
        g.fillStyle = '#E1F5FE';
        g.beginPath(); g.moveTo(0, 1); g.quadraticCurveTo(side * 6 * s, 3, side * 5 * s, 7); g.quadraticCurveTo(side * 1.5, 6, 0, 2); g.fill(); g.stroke();
        g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(side * 5.5 * s, -3.5, 1.3, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#FAFAFA'; g.beginPath(); g.ellipse(0, 1, 1.8, 4.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(-0.6, -3); g.quadraticCurveTo(-2, -6, -3.5, -7); g.moveTo(0.6, -3); g.quadraticCurveTo(2, -6, 3.5, -7); g.stroke();
}

// 月暈：圈邊往外漾開的一圈淡紫月暈（外層光暈、中間一條白邊），碰到的怪各挨一次
class MoonHaloEffect extends TimedEffect {
    constructor(o, R) {
        super({ x: o.x, y: o.y }, HALO.time); this.R = R; this.hit = new Set();
    }
    update(dt) {
        super.update(dt);
        const H = HALO, k = 1 - Math.max(0, this.life) / this.duration, r = this.R + H.out * k;
        monsterGrid.forEachTouching(this.pos, r, m => {
            if (!m.isAlive || this.hit.has(m)) return;
            const d = Math.sqrt(distanceSq(m.pos, this.pos));
            if (d + m.radius < this.R) return;
            this.hit.add(m); m.takeDamage(H.damage);
        });
    }
    draw(ctx) {
        const H = HALO, k = 1 - this.life / this.duration, r = this.R + H.out * k;
        if (!circleInView(this.pos, r)) return;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.9;
        for (const [w, c] of [[12, 'rgba(209,196,233,0.35)'], [6, H.color], [2, H.core]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}

// 月冰（稀有）
function chillMoon(e, m) {
    if (m.moonIced) return;
    m.moonChill = (m.moonChill || 0) + MOON.tick;
    if (m.moonChill < MOON_ICE.need) return;
    m.moonChill = 0; m.moonIced = true;
    m.stun(MOON_ICE.hold, { stars: false });
    e.iced.push({ m, t: MOON_ICE.hold });
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, MOON_RIM, 8, 60, 0.35, 2);
}
function updateIced(e, dt) {
    for (let i = e.iced.length - 1; i >= 0; i--) {
        const c = e.iced[i];
        if ((c.t -= dt) > 0 && c.m.isAlive) continue;
        e.iced.splice(i, 1);
        c.m.moonIced = false;
        const I = MOON_ICE, at = { x: c.m.pos.x, y: c.m.pos.y };
        monsterGrid.forEachTouching(at, I.r, o => { if (o.isAlive) o.takeDamage(I.damage); });
        gameState.visualEffects.push(new IceShatterEffect(at));
    }
}
// 月冰：一塊淡青半透明的冰（六角形、亮面一道白光、幾道裂紋），罩在怪身上
function drawMoonIce(g) {
    g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(179,229,252,0.55)';
    g.beginPath();
    for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g.lineTo(Math.cos(a) * 17, Math.sin(a) * 18); }
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.moveTo(-10, -10); g.lineTo(-3, -14); g.lineTo(-8, 4); g.lineTo(-13, 2); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(4, -6); g.lineTo(8, 1); g.lineTo(5, 8); g.moveTo(8, 1); g.lineTo(13, 3); g.stroke();
}
// 月冰碎開：一圈冰屑（淡青菱形，深色描邊）邊轉邊往外飛、淡掉，中間一圈白光
class IceShatterEffect extends TimedEffect {
    constructor(at) {
        super(at, 0.4); this.a0 = Math.random() * Math.PI;
        if (inView(at)) spawnParticles(at.x, at.y, '#E1F5FE', 10, 120, 0.4, 2.2);
        Sfx.play('hit');
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const I = MOON_ICE, k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, I.r * (0.3 + 0.7 * k), 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1.2; ctx.strokeStyle = SHAPE_OUTLINE; ctx.fillStyle = MOON_RIM;
        for (let i = 0; i < I.shards; i++) {
            const a = this.a0 + i * Math.PI * 2 / I.shards, d = I.r * k, sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d;
            ctx.save(); ctx.translate(sx, sy); ctx.rotate(a + k * 6);
            ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(0, -2.5); ctx.lineTo(5, 0); ctx.lineTo(0, 2.5); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }
}

// 月光補的卡的畫法：玉兔、星（標在怪頭上）、月蛾、月冰、月紗罩住的子彈
function drawMoonExtras(ctx, e) {
    const r = e.rabbit;
    if (r && inView(r)) {
        const B = RABBIT, S = B.size, x = r.x, y = r.y - r.lift;
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(r.x, r.y + 10, 11, 3.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.save();
        ctx.translate(x, y); if (r.flip) ctx.scale(-1, 1);
        ctx.drawImage(elfSprite('rabbit', S, drawRabbit), -S / 2, -S / 2, S, S);
        // 杵：搗的時候從高處落進臼裡
        const k = r.pound > 0 ? r.pound / B.pound : 1, a = -0.9 + 0.7 * (1 - Math.abs(1 - 2 * k));
        ctx.translate(1, 0); ctx.rotate(a);
        ctx.lineCap = 'round';
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9, 0); ctx.stroke();
        ctx.strokeStyle = '#D7CCC8'; ctx.lineWidth = 2.6; ctx.stroke();
        ctx.restore();
    }
    if (e.stars.length) {
        const S = CONSTEL.size, spr = elfSprite('starMark', S, drawStarMark), tw = 1 + 0.12 * Math.sin(worldTime * 8);
        for (const s of e.stars) {
            if (!inView(s)) continue;
            const y = s.y - (s.m.imageHeight || s.m.radius * 2) * 0.55 - 8 - s.k * 12, z = S * tw;
            ctx.drawImage(spr, s.x - z / 2, y - z / 2, z, z);
        }
    }
    if (e.moths.length) {
        const S = MOTH.size, oA = elfSprite('mothOpen', S, g => drawMoth(g, true)), oB = elfSprite('mothShut', S, g => drawMoth(g, false));
        for (const f of e.moths) {
            if (!inView(f)) continue;
            ctx.globalAlpha = Math.min(1, f.life / MOTH.fade);
            ctx.drawImage(Math.sin(f.ph) > 0 ? oA : oB, f.x - S / 2, f.y - S / 2, S, S);
        }
        ctx.globalAlpha = 1;
    }
    if (e.iced.length) {
        const spr = elfSprite('moonIce', MOON_ICE.size, drawMoonIce);
        for (const c of e.iced) {
            const m = c.m;
            if (!inView(m.pos)) continue;
            const s = Math.min(MOON_ICE.maxSize, Math.max(28, (m.imageWidth || m.radius * 2) * 1.1));
            ctx.drawImage(spr, m.pos.x - s / 2, m.pos.y - s / 2, s, s);
        }
    }
    if (bl('moonGauze') && gameState.enemyBolts.length && e.moons.length) {
        ctx.save();
        ctx.lineWidth = 2; ctx.strokeStyle = MOON_SILVER; ctx.globalAlpha = 0.75;
        for (const b of gameState.enemyBolts) {
            if (!inView(b.pos) || !inMoon(b.pos)) continue;
            ctx.beginPath(); ctx.arc(b.pos.x, b.pos.y, GAUZE.veil, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 滾木（陷阱）：停下來往怪最擠的地方滾一根，輾過一整排 ----------
function rollLog(e, p) {
    const target = crowdSpot(p.pos, bowRange());
    if (!target) return;
    const n = logCount(), a0 = Math.atan2(target.pos.y - p.pos.y, target.pos.x - p.pos.x);
    for (let i = 0; i < n; i++) {
        const a = a0 + (i - (n - 1) / 2) * ROLL_LOG.fan;
        e.logs.push({ x: p.pos.x, y: p.pos.y, ux: Math.cos(a), uy: Math.sin(a), left: ROLL_LOG.reach, roll: 0, fade: 0, hit: new Set(), fired: false });
    }
}
function updateLogs(e, dt) {
    const L = ROLL_LOG, half = L.len / 2;
    for (let i = e.logs.length - 1; i >= 0; i--) {
        const g = e.logs[i];
        if (g.left <= 0) { if ((g.fade += dt) >= L.fade) e.logs.splice(i, 1); continue; }
        const step = Math.min(g.left, L.speed * dt), c = { x: g.x, y: g.y }, reach = step + L.thick / 2;
        // 這一格木頭滾過的那一條：從上一格的位置往前 step，前緣再多半根木頭粗；兩側到木頭兩端
        const mid = { x: c.x + g.ux * reach / 2, y: c.y + g.uy * reach / 2 };
        monsterGrid.forEachTouching(mid, Math.hypot(reach / 2, half), m => {
            if (!m.isAlive || g.hit.has(m) || isFlying(m) || !touchesBand(c, g.ux, g.uy, reach, half, m)) return;
            g.hit.add(m);
            m.takeDamage(L.damage);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, L.wood, 4, 70, 0.3, 2);
            if (!g.fired) { g.fired = true; trapFired(m.pos, m); }
        });
        g.x += g.ux * step; g.y += g.uy * step; g.left -= step; g.roll += step / (L.thick / 2);
        if (Math.random() < dt * 20 && inView(g)) spawnParticles(g.x - g.ux * L.thick / 2, g.y - g.uy * L.thick / 2, L.barkLight, 1, 30, 0.4, 2);
    }
}
// 滾木：一根橫躺的圓木（跟滾的方向垂直），樹皮深褐、上下兩道亮暗面，幾道樹皮紋跟著滾動往後轉；兩頭的切面是淺木色、畫年輪；底下一片影子
function drawLog(ctx, g) {
    const L = ROLL_LOG, half = L.len / 2, r = L.thick / 2;
    if (!circleInView(g, L.len)) return;
    const a = Math.min(1, 1 - g.fade / L.fade);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(g.x, g.y);
    ctx.rotate(Math.atan2(g.uy, g.ux));
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(2, 4, r * 1.1, half + 3, 0, 0, Math.PI * 2); ctx.fill();
    // 樹皮：木頭沿 y 軸躺著（x 是滾的方向）
    ctx.beginPath(); ctx.rect(-r, -half, r * 2, half * 2);
    ctx.fillStyle = L.bark; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = L.barkLight; ctx.fillRect(-r, -half, r * 0.7, half * 2);
    ctx.fillStyle = L.barkDark; ctx.fillRect(r * 0.45, -half, r * 0.55, half * 2);
    // 樹皮紋：沿著木頭長邊的幾道裂紋，位置跟著 roll 往後轉（轉到背面就看不到）
    ctx.strokeStyle = L.barkDark; ctx.lineWidth = 1.6;
    for (let k = 0; k < 4; k++) {
        const ph = g.roll + k * Math.PI / 2, x = -Math.sin(ph) * r * 0.85;
        if (Math.cos(ph) < 0) continue;
        ctx.beginPath(); ctx.moveTo(x, -half + 3 + k * 2); ctx.lineTo(x + 1, -half * 0.2); ctx.lineTo(x - 1, half * 0.4); ctx.lineTo(x, half - 3 - k); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.rect(-r, -half, r * 2, half * 2); ctx.stroke();
    // 兩頭切面：淺木色橢圓、兩圈年輪
    for (const y of [-half, half]) {
        ctx.beginPath(); ctx.ellipse(0, y, r, r * 0.42, 0, 0, Math.PI * 2);
        ctx.fillStyle = L.wood; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = L.ring; ctx.lineWidth = 1;
        for (const q of [0.62, 0.3]) { ctx.beginPath(); ctx.ellipse(0, y, r * q, r * 0.42 * q, 0, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.restore();
}

// ---------- 月灼（月光）：月光燒過的怪帶著銀火走出圈子 ----------
// byCircle：這一跳是月光圈在燒（之後幾跳銀火不重複燒、也不畫印記）；月光矛點的火不算
function scorch(e, m, byCircle) {
    if (!(m.moonScorch > 0)) e.scorched.push(m);
    m.moonScorch = scorchTime();
    if (byCircle) m.moonBurnedAt = worldTime;
    else if (m.moonBurnedAt === undefined) m.moonBurnedAt = -Infinity;
}
function updateScorch(e, dt) {
    for (const m of e.scorched) {
        m.moonScorch -= dt;
        // 火星往上飄（跟火舌一樣只在銀火自己在燒的時候）
        if (m.isAlive && worldTime - m.moonBurnedAt >= MOON.tick && Math.random() < dt * MOON_SCORCH.motes && inView(m.pos)) spawnParticles(m.pos.x + randomInRange(-m.radius, m.radius) * 0.5, m.pos.y - m.radius * 0.5, MOON_SCORCH.mote, 1, 30, 0.6, 2);
    }
    if ((e.scorchT -= dt) <= 0) {
        e.scorchT = MOON.tick;
        // 這一跳月光已經燒過的（還站在圈裡、主角也在圈裡）不重複燒
        for (const m of e.scorched) if (m.isAlive && m.moonScorch > 0 && worldTime - m.moonBurnedAt >= MOON.tick) m.takeDamage(MOON.burn);
    }
    for (let i = e.scorched.length - 1; i >= 0; i--) if (!e.scorched[i].isAlive || e.scorched[i].moonScorch <= 0) e.scorched.splice(i, 1);
}
// 月灼：只畫在「月光沒在燒、靠銀火在燒」的怪身上（走出圈外、或主角離開了圈子）—— 圈裡被月光燒的怪已經有月光的樣子，再疊一層會糊成一片。
// 怪身上一層一明一暗的淡藍光暈，胸口一彎發亮的銀色新月印記（深色描邊、白色亮邊），火星往上飄（updateScorch）；快燒完時變淡
function drawScorch(ctx, e) {
    const F = MOON_SCORCH;
    for (const m of e.scorched) {
        if (!m.isAlive || !inView(m.pos) || worldTime - m.moonBurnedAt < MOON.tick) continue;
        const k = Math.min(1, m.moonScorch / 0.5), R = m.radius, H = m.imageHeight || R * 2;
        const pulse = 0.75 + 0.25 * Math.sin(worldTime * F.pulse + m.pos.x), x = m.pos.x, y = m.pos.y - H * 0.12;
        ctx.save();
        ctx.globalAlpha = 0.5 * k * pulse;
        ctx.drawImage(getGlowSprite(F.glow), x - R * 1.6, y - H * 0.6, R * 3.2, H * 1.2);
        ctx.globalAlpha = 0.9 * k;
        ctx.drawImage(getGlowSprite(MOON_SILVER), x - F.mark * 2, y - F.mark * 2, F.mark * 4, F.mark * 4);
        crescentPath(ctx, x, y, F.mark, -0.4);
        ctx.fillStyle = MOON_SILVER; ctx.fill();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, F.mark * 0.7, -Math.PI / 2 + 0.1, Math.PI / 2 - 0.9);
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.restore();
    }
}

// ---------- 竄咬（森林之友）：靈狐每咬幾口，一閃竄到下一隻怪身上 ----------
function foxDart(fox, t) {
    const F = FOX_DART, reach = foxDartReach(), from = { x: fox.pos.x, y: fox.pos.y };
    let next = null, nd = reach * reach;
    monsterGrid.forEachInRadius(fox.pos, reach, m => {
        if (m === t || !m.isAlive || m.stealthed) return;
        const d = distanceSq(m.pos, fox.pos);
        if (d < nd) { nd = d; next = m; }
    });
    // 旁邊沒有別隻：穿過牠竄到另一頭，回頭再咬一口
    let to;
    if (next) to = { x: next.pos.x, y: next.pos.y };
    else {
        if (!t.isAlive) return;
        const dx = t.pos.x - from.x, dy = t.pos.y - from.y, d = Math.hypot(dx, dy) || 1;
        to = { x: t.pos.x + dx / d * F.through, y: t.pos.y + dy / d * F.through };
        next = t;
    }
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const dmg = fox.attack, mid = { x: from.x + dx / 2, y: from.y + dy / 2 };
    monsterGrid.forEachTouching(mid, Math.hypot(len / 2, F.hitW), m => {
        if (m.isAlive && !m.stealthed && m !== next && touchesBand(from, ux, uy, len, F.hitW, m)) m.takeDamage(dmg);
    });
    if (next.isAlive) next.takeDamage(dmg);
    fox.pos.x = to.x; fox.pos.y = to.y;
    fox.target = next;
    gameState.visualEffects.push(new FoxDartEffect(fox, from));
}
// 靈狐竄過去的那一下：一道淡青的光痕（深色描邊、中間白芯），沿路三個半透明的狐狸殘影，落點一圈白毛散開
class FoxDartEffect extends TimedEffect {
    constructor(fox, from) {
        super(from, FOX_DART.time);
        this.to = { x: fox.pos.x, y: fox.pos.y };
        this.sprite = fox.getCachedSprite(this.to.x < from.x);
        this.w = fox.imageWidth; this.h = fox.imageHeight;
        if (inView(this.to)) spawnParticles(this.to.x, this.to.y, FOX_TAIL.fur, 8, 90, 0.35, 2);
    }
    draw(ctx) {
        const F = FOX_DART, a = this.pos, b = this.to, k = 1 - this.life / this.duration;
        if (!inView(a) && !inView(b)) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = F.edge; ctx.lineWidth = 8; ctx.stroke();
        ctx.strokeStyle = F.color; ctx.lineWidth = 4.5; ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.4; ctx.stroke();
        for (const t of F.ghosts) {
            ctx.globalAlpha = F.ghostAlpha * (0.4 + 0.6 * t) * (1 - k);
            if (this.sprite) ctx.drawImage(this.sprite, a.x + (b.x - a.x) * t - this.w / 2, a.y + (b.y - a.y) * t - this.h / 2, this.w, this.h);
        }
        ctx.restore();
    }
}

// ---------- 傳說「獵人之網」：捕獸夾夾住時撒出一張網 ----------
// 網張開到碰到牠的身體才罩住（drawNet 同一條：NET_OPEN 秒從 NET_FROM 倍張到 r）
function castNet(c, r) {
    monsterGrid.forEachTouching(c, r, m => {
        if (!m.isAlive) return;
        const t = ringReach(c, m, r, NET_OPEN, 1, NET_FROM);
        afterDelay(t, () => { if (m.isAlive) m.applySlow(1, NET_TIME - t); });
    });
    elfState().nets.push({ x: c.x, y: c.y, r, life: NET_TIME, spin: Math.random() * Math.PI });
}
// 網：菱形網眼的繩網（兩組斜繩，裁在一圈粗的邊繩裡）、邊繩上綁著鉛墜，先往外張開、最後淡掉。
// 不要畫成「放射線＋同心圓」：那是蜘蛛網的樣子
const NET_MESH_ALPHA = 0.7, NET_ROPE = '#D7CCC8', NET_RIM = '#A1887F', NET_WEIGHT = '#546E7A', NET_MESH = 16, NET_WEIGHTS = 8, NET_OPEN = 0.18, NET_FROM = 0.35, NET_FADE = 0.35;
function drawNet(ctx, n) {
    // 網畫成正圓：網口半徑就是 n.r（碰到網的怪被定住）
    const age = NET_TIME - n.life, open = Math.min(1, age / NET_OPEN), r = n.r * (NET_FROM + (1 - NET_FROM) * open);
    ctx.save();
    ctx.globalAlpha = Math.min(1, n.life / NET_FADE);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.save();
    ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(n.x, n.y); ctx.rotate(n.spin);
    // 網眼用細線、半透明：網要罩得住怪又看得到底下網住了什麼（粗線整片蓋住怪，看起來是一塊鐵絲板）
    ctx.globalAlpha *= NET_MESH_ALPHA;
    for (const [col, lw] of [[SHAPE_OUTLINE, 2], [NET_ROPE, 1]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        for (let c = -r * 1.5; c <= r * 1.5; c += NET_MESH) {
            ctx.moveTo(c - r * 1.5, -r * 1.5); ctx.lineTo(c + r * 1.5, r * 1.5);
            ctx.moveTo(c + r * 1.5, -r * 1.5); ctx.lineTo(c - r * 1.5, r * 1.5);
        }
        ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = Math.min(1, n.life / NET_FADE);
    for (const [col, lw] of [[SHAPE_OUTLINE, 5], [NET_RIM, 2.4]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = NET_WEIGHT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
    for (let i = 0; i < NET_WEIGHTS; i++) {
        const a = n.spin + i * Math.PI * 2 / NET_WEIGHTS;
        ctx.beginPath(); ctx.arc(n.x + Math.cos(a) * r, n.y + Math.sin(a) * r, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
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
                monsterGrid.forEachTouching(f, FOXFIRE_RADIUS, m => { if (m.isAlive) m.takeDamage(f.dmg); });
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
    const dmg = ELF.rain.damage;
    for (let i = 0; i < ELF.rain.perTick && pool.length; i++) {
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

// ---------- 傳說「月光箭」：從月光圈往怪最多的那個方向射出一道月光 ----------
function moonBeam(o) {
    const e = elfState();
    let best = null, bestN = 0;
    for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
        let n = 0;
        for (const m of gameState.monsters) {
            if (!m.isAlive) continue;
            const dx = m.pos.x - o.x, dy = m.pos.y - o.y, along = dx * ux + dy * uy;
            if (along > 0 && along < MOONBEAM_LENGTH && Math.abs(dx * -uy + dy * ux) < MOONBEAM_HALF) n++;
        }
        if (n > bestN) { bestN = n; best = { ux, uy }; }
    }
    if (!best) return;
    const dmg = MOONBEAM_DAMAGE;
    for (const m of gameState.monsters) {
        if (!m.isAlive) continue;
        if (touchesBand(o, best.ux, best.uy, MOONBEAM_LENGTH, MOONBEAM_HALF, m)) m.takeDamage(dmg);
    }
    e.beams.push({ x: o.x, y: o.y, ux: best.ux, uy: best.uy, life: 0.5 });
    addShake(3);
}

// ---------- 回旋箭 ----------
// 跑滿一段就射（身邊沒怪就先存著，有怪馬上射，存的不超過一段）；箭在淚滴形的圈上走：往前 sin(πu)、往旁邊 (1-cos 2πu)/2，
// 再把「主角這段時間走了多遠」按 u 加上去，最後落回主角現在的位置
function updateBoomers(e, p, dt) {
    const B = BOOMER;
    if (bl('boomerArrow') && e.boomerRun >= B.stride) {
        const t = !gameState.betweenWaves && monsterGrid.nearest(p.pos, bowRange());
        if (t) {
            e.boomerRun -= B.stride;
            const a = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
            e.boomers.push({ sx: p.pos.x, sy: p.pos.y, ux: Math.cos(a), uy: Math.sin(a), side: Math.random() < 0.5 ? 1 : -1, D: boomerOut(), u: 0, x: p.pos.x, y: p.pos.y, dmg: heroStrike(ELF.bow.damage) * B.share, hitOut: new Set(), hitBack: new Set(), trail: [] });
            introduceOnce('boomerArrow', '回旋箭', '跑一段就射出一支會飛回來的箭，去回都打', BOOMER_FEATHER, 'boomerArrow');
        } else e.boomerRun = Math.min(e.boomerRun, B.stride);
    }
    for (let i = e.boomers.length - 1; i >= 0; i--) {
        const b = e.boomers[i];
        b.u += dt / B.time;
        if (b.u >= 1) { e.boomers.splice(i, 1); continue; }
        const f = Math.sin(Math.PI * b.u) * b.D, s = (1 - Math.cos(2 * Math.PI * b.u)) / 2 * b.D * B.bend * b.side;
        const px = b.sx + b.ux * f - b.uy * s + (p.pos.x - b.sx) * b.u, py = b.sy + b.uy * f + b.ux * s + (p.pos.y - b.sy) * b.u;
        b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > B.trail) b.trail.shift();
        b.x = px; b.y = py;
        const hit = b.u < 0.5 ? b.hitOut : b.hitBack;
        monsterGrid.forEachTouching(b, B.hitR, m => {
            if (!m.isAlive || hit.has(m)) return;
            hit.add(m);
            m.takeDamage(b.dmg);
            spawnParticles(m.pos.x, m.pos.y, BOOMER_TRAIL, 3, 40, 0.25, 2);
        });
    }
}
// 回旋箭：一支大一號的箭（綠箭羽）在空中翻轉著飛，身後一團淡綠光，後面拖一條由粗到細的淡綠風帶
function drawBoomer(ctx, b) {
    if (!inView(b)) return;
    const B = BOOMER, pts = [...b.trail, { x: b.x, y: b.y }];
    ctx.save();
    for (let i = 1; i < pts.length; i++) {
        const k = i / pts.length;
        const TF = BOOMER_TRAIL_FX;
        ctx.globalAlpha = TF.alpha * k;
        ctx.strokeStyle = BOOMER_TRAIL_EDGE; ctx.lineWidth = TF.edge0 + TF.edge1 * k;
        ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
        ctx.strokeStyle = BOOMER_TRAIL; ctx.lineWidth = TF.core0 + TF.core1 * k;
        ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
    }
    ctx.globalAlpha = BOOMER_GLOW_ALPHA;
    ctx.drawImage(getGlowSprite(BOOMER_FEATHER), b.x - BOOMER_GLOW / 2, b.y - BOOMER_GLOW / 2, BOOMER_GLOW, BOOMER_GLOW);
    ctx.globalAlpha = 1;
    ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.uy, b.ux) + b.u * B.spin * Math.PI * 2);
    ctx.scale(BOOMER_SCALE, BOOMER_SCALE);
    drawArrowShape(ctx, BOOMER_SHAFT, BOOMER_FEATHER);
    ctx.restore();
}

// ---------- 龍捲箭 ----------
function updateTornados(e, p, dt) {
    const T = TORNADO;
    if (bl('tornadoArrow') && elfMoving() && !gameState.betweenWaves) {
        e.tornadoT -= dt;
        if (e.tornadoT <= 0) {
            const t = monsterGrid.nearest(p.pos, bowRange());
            if (t) {
                e.tornadoT = T.every;
                const a = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
                e.tornados.push({ x: p.pos.x, y: p.pos.y, a, vx: 0, vy: 0, target: t, life: T.life, tick: 0, dmg: heroStrike(ELF.bow.damage) * T.share, phase: Math.random() * Math.PI * 2, immune: false });
                Sfx.play('mageBolt');
                introduceOnce('tornadoArrow', '龍捲箭', '跑著的時候龍捲自己找怪，把小怪捲著走', TORNADO_MID, 'tornadoArrow');
            }
        }
    }
    for (let i = e.tornados.length - 1; i >= 0; i--) {
        const w = e.tornados[i];
        w.life -= dt;
        if (w.life <= 0) { e.tornados.splice(i, 1); continue; }
        if (!w.target || !w.target.isAlive) w.target = monsterGrid.nearest(w, T.retarget);
        let step = T.speed * dt;
        if (w.target) {
            let df = Math.atan2(w.target.pos.y - w.y, w.target.pos.x - w.x) - w.a;
            while (df > Math.PI) df -= Math.PI * 2;
            while (df < -Math.PI) df += Math.PI * 2;
            w.a += Math.sign(df) * Math.min(Math.abs(df), T.turn * dt);
            // 到了目標身上就停在牠身上（首領戰：龍捲貼著首領割滿整段）
            step = Math.min(step, Math.sqrt(distanceSq(w.target.pos, w)));
        }
        w.vx = Math.cos(w.a) * step / dt; w.vy = Math.sin(w.a) * step / dt;
        w.x += w.vx * dt; w.y += w.vy * dt;
        w.tick -= dt;
        const cut = w.tick <= 0;
        if (cut) w.tick += T.tick;
        monsterGrid.forEachTouching(w, T.r, m => {
            if (!m.isAlive) return;
            if (cut) m.takeDamage(w.dmg);
            if (!m.isAlive) return;
            if (m instanceof BossMonster) { if (!w.immune) { w.immune = true; m.showImmune(); } return; }
            const ox = m.pos.x - w.x, oy = m.pos.y - w.y, d = Math.hypot(ox, oy) || 1, ux = ox / d, uy = oy / d, inward = (T.r * T.orbit - d) * T.pull;
            m.knockVel = { x: w.vx + ux * inward - uy * T.whirl, y: w.vy + uy * inward + ux * T.whirl };
        });
    }
}
// 龍捲：地上一圈揚起、繞著轉的塵土（虛線圈＝打得到的範圍），上面一道由窄到寬、整條左右扭、每一層寬窄起伏的青色漏斗；
// 漏斗上纏著幾條螺旋風絲（亮的是轉到前面的那段），頂端往外捲出幾縷風；中心插著一支箭頭朝下、跟著轉的箭（龍捲的芯），碎石繞著飛
function drawTornado(ctx, w) {
    const T = TORNADO, F = TORNADO_FX, L0 = TORNADO_LOOK, R = T.r;
    if (!inView(w)) return;
    const fade = Math.max(0, Math.min(1, w.life / T.fadeOut, (T.life - w.life) / T.fadeIn)), t = worldTime * T.spin + w.phase;
    const lv = [];
    for (let i = 0; i <= T.rings; i++) {
        const k = i / T.rings, wob = 1 + F.wobble * Math.sin(t * F.wobRate + i * F.wobPhase);
        lv.push({ x: w.x + Math.sin(t * F.swayRate + k * F.swayWave) * T.sway * (F.swayBase + k), y: w.y - k * T.height, h: (F.waist + (R * T.top - F.waist) * Math.pow(k, F.taper)) * wob });
    }
    const topL = lv[lv.length - 1];
    ctx.save();
    // 地上：一層淡淡的塵土、虛線範圍圈、幾團繞著轉的塵煙
    ctx.globalAlpha = L0.dustA * fade;
    ctx.fillStyle = TORNADO_DUST;
    ctx.beginPath(); ctx.arc(w.x, w.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = L0.ringA * fade;
    ctx.strokeStyle = TORNADO_MID; ctx.lineWidth = L0.ringW; ctx.setLineDash([F.dash, F.gap]); ctx.lineDashOffset = -t * F.dashSpeed;
    ctx.beginPath(); ctx.arc(w.x, w.y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = TORNADO_DUST;
    for (let i = 0; i < F.puffs; i++) {
        const a = t * F.puffSpin + i * Math.PI * 2 / F.puffs, pr = F.puff * (0.8 + 0.3 * Math.sin(t + i));
        ctx.globalAlpha = L0.puffA * fade;
        ctx.beginPath(); ctx.arc(w.x + Math.cos(a) * R * F.puffRx, w.y + Math.sin(a) * R * F.puffRy, pr, 0, Math.PI * 2); ctx.fill();
    }
    // 芯：一支直立的箭，箭頭朝下插在地上那一點，左右翻轉＝在轉
    const spinX = Math.cos(t * F.coreSpin), top = w.y - T.height * F.coreTop;
    ctx.globalAlpha = fade;
    ctx.save(); ctx.translate(w.x, 0); ctx.scale(F.coreMinW + (1 - F.coreMinW) * Math.abs(spinX), 1);
    ctx.strokeStyle = TORNADO_EDGE; ctx.lineWidth = L0.shaftOutline; ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(0, w.y - 8); ctx.stroke();
    ctx.strokeStyle = TORNADO_SHAFT; ctx.lineWidth = L0.shaftW; ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(0, w.y - 8); ctx.stroke();
    ctx.fillStyle = TORNADO_HEAD; ctx.strokeStyle = TORNADO_EDGE; ctx.lineWidth = L0.headLine;
    ctx.beginPath(); ctx.moveTo(0, w.y); ctx.lineTo(-5, w.y - 11); ctx.lineTo(0, w.y - 8); ctx.lineTo(5, w.y - 11); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = TORNADO_MID;
    ctx.beginPath(); ctx.moveTo(0, top + 9); ctx.lineTo(-6, top + 2); ctx.lineTo(-6, top - 5); ctx.lineTo(0, top + 1); ctx.lineTo(6, top - 5); ctx.lineTo(6, top + 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // 漏斗本體：兩側用曲線連起各層（起伏的邊），半透明，看得到芯和裡面被捲的怪
    const edge = (side, down) => {
        const pts = lv.map(L => ({ x: L.x + side * L.h, y: L.y }));
        if (down) pts.reverse();
        ctx.lineTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.quadraticCurveTo(pts[i - 1].x, pts[i - 1].y, (pts[i - 1].x + pts[i].x) / 2, (pts[i - 1].y + pts[i].y) / 2);
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    };
    const g = ctx.createLinearGradient(0, w.y, 0, w.y - T.height);
    g.addColorStop(0, TORNADO_DEEP); g.addColorStop(1, TORNADO_LIGHT);
    ctx.beginPath(); ctx.moveTo(lv[0].x - lv[0].h, lv[0].y); edge(-1, false); edge(1, true); ctx.closePath();
    ctx.globalAlpha = L0.funnelA * fade; ctx.fillStyle = g; ctx.fill();
    ctx.globalAlpha = L0.edgeA * fade; ctx.strokeStyle = TORNADO_EDGE; ctx.lineWidth = L0.edgeW;
    ctx.beginPath(); ctx.moveTo(lv[0].x - lv[0].h, lv[0].y); edge(-1, false); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(lv[0].x + lv[0].h, lv[0].y); edge(1, false); ctx.stroke();
    // 頂端開口：一圈扁橢圓
    ctx.globalAlpha = L0.mouthA * fade; ctx.fillStyle = TORNADO_MID;
    ctx.beginPath(); ctx.ellipse(topL.x, topL.y, topL.h, topL.h * F.flat, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = L0.edgeA * fade; ctx.strokeStyle = TORNADO_EDGE; ctx.lineWidth = L0.mouthW; ctx.stroke();
    // 螺旋風絲：每條從底往上繞著漏斗爬，轉到前面（sin > 0）的那段畫亮、後面的畫暗
    for (let s = 0; s < F.strands; s++) {
        const a0 = t + s * Math.PI * 2 / F.strands;
        let prev = null;
        for (let j = 0; j <= F.strandSteps; j++) {
            const k = j / F.strandSteps, fi = k * T.rings, i0 = Math.min(T.rings - 1, Math.floor(fi)), fr = fi - i0;
            const A = lv[i0], B = lv[i0 + 1], cx = A.x + (B.x - A.x) * fr, cy = A.y + (B.y - A.y) * fr, h = A.h + (B.h - A.h) * fr;
            const a = a0 + k * F.twist, x = cx + Math.cos(a) * h * F.strandR, y = cy + Math.sin(a) * h * F.flat;
            if (prev) {
                const front = Math.sin(a) > 0;
                ctx.globalAlpha = (front ? L0.frontA : L0.backA) * fade;
                ctx.strokeStyle = front ? TORNADO_LIGHT : TORNADO_DEEP; ctx.lineWidth = front ? L0.frontW : L0.backW;
                ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); ctx.stroke();
            }
            prev = { x, y };
        }
    }
    // 頂端往外甩出去的風：幾縷弧線從開口邊緣往外捲
    ctx.globalAlpha = L0.flareA * fade; ctx.strokeStyle = TORNADO_LIGHT; ctx.lineWidth = L0.flareW;
    for (let s = 0; s < F.flares; s++) {
        const a = t * F.flareSpin + s * Math.PI * 2 / F.flares, ox = topL.x + Math.cos(a) * topL.h, oy = topL.y + Math.sin(a) * topL.h * F.flat;
        ctx.beginPath(); ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(ox + Math.cos(a) * F.flare, oy - F.flare * 0.5, ox + Math.cos(a + 0.6) * F.flare * 1.4, oy - F.flare * 0.2); ctx.stroke();
    }
    // 碎屑：繞著漏斗轉的小石塊
    ctx.globalAlpha = fade; ctx.fillStyle = TORNADO_BIT; ctx.strokeStyle = TORNADO_EDGE; ctx.lineWidth = L0.bitLine;
    for (let b = 0; b < T.bits; b++) {
        const L = lv[1 + (b * 3) % (lv.length - 1)], a = t * L0.bitSpin + b * Math.PI * 2 / T.bits;
        const x = L.x + Math.cos(a) * L.h * L0.bitOut, y = L.y + Math.sin(a) * L.h * F.flat;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a * 2);
        ctx.fillRect(-L0.bitW / 2, -L0.bitH / 2, L0.bitW, L0.bitH); ctx.strokeRect(-L0.bitW / 2, -L0.bitH / 2, L0.bitW, L0.bitH);
        ctx.restore();
    }
    ctx.restore();
}

// ---------- 鹿鳴：一群鹿從畫面一端衝到另一端（跟夥伴一樣，森林之友的卡每張乘上去） ----------
// 鹿身體的半徑（碰到怪的身體就算撞到）；撞到的怪往鹿跑的方向彈開 knock、上下亂偏最多 jitter
const DEER_HIT_R = 22, DEER_KNOCK = 160, DEER_KNOCK_JITTER = 60;
function startStampede(p) {
    const e = elfState(), left = Math.random() < 0.5;
    const y0 = p.pos.y + randomInRange(-60, 60), x0 = p.pos.x + (left ? -1 : 1) * (view.cssW / view.zoom / 2 + 60);
    const dmg = STAMPEDE_DAMAGE;
    for (let i = 0; i < deerCount(); i++) e.deer.push({ x: x0 - (left ? 1 : -1) * i * 26, y: y0 + randomInRange(-STAMPEDE_WIDTH / 2, STAMPEDE_WIDTH / 2), vx: (left ? 1 : -1) * STAMPEDE_SPEED, dist: 0, dmg, hit: new Set() });
}
function updateStampede(dt) {
    const e = elfState(), maxDist = view.cssW / view.zoom + 240;
    for (let i = e.deer.length - 1; i >= 0; i--) {
        const d = e.deer[i];
        d.x += d.vx * dt; d.dist += Math.abs(d.vx * dt);
        monsterGrid.forEachTouching(d, DEER_HIT_R, m => { if (m.isAlive && !d.hit.has(m)) { d.hit.add(m); m.takeDamage(d.dmg); if (m.isAlive) m.knockVel = { x: Math.sign(d.vx) * DEER_KNOCK, y: randomInRange(-DEER_KNOCK_JITTER, DEER_KNOCK_JITTER) }; } });
        if (d.dist > maxDist) e.deer.splice(i, 1);
    }
}

// ---------- 畫面 ----------
function drawElfHud(ctx, p) {
    const e = elfState();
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
// 地上的東西（在怪下面）：月光圈、荊棘叢、地穴（含掉下去的怪）、捕獸夾
const BEAR_PULSE = 3;
// 大圈（月光圈、荊棘叢、地穴）：圈心在畫面外、圈還碰得到畫面就要畫
function circleInView(c, r) { return c.x > camera.x - r && c.x < camera.x + view.w + r && c.y > camera.y - r && c.y < camera.y + view.h + r; }
function drawElfGround(ctx) {
    const e = elfState();
    drawWindTrail(ctx, e);
    drawStreaks(ctx, e);
    drawStuckArrows(ctx, e);
    drawEclipse(ctx, e);
    if (e.moons.length) { const R = moonR(), full = e.fullLeft > 0; for (const o of e.moons) if (circleInView(o, R)) drawMoon(ctx, o, R, full); }
    for (const t of e.thorns) {
        if (!circleInView(t, t.r)) continue;
        const grow = Math.min(1, t.age / THORN.rise), s = t.r * 2 * (0.3 + 0.7 * grow) * (64 / 60);
        ctx.save();
        ctx.globalAlpha = Math.min(1, t.life / 0.5);
        ctx.translate(t.x, t.y); ctx.rotate(t.rot);
        ctx.drawImage(elfSprite('thorn', 64, drawThornBush), -s / 2, -s / 2, s, s);
        ctx.restore();
    }
    for (const pit of e.pits) if (circleInView(pit, pit.r * 2)) drawPit(ctx, pit);
    for (const s of e.sinks) drawSink(ctx, s);
    drawCaltropsGround(ctx, e);
    for (const w of e.wires) drawWire(ctx, w);
    drawTrapperGround(ctx, e);
    drawWildGround(ctx, e);
    const open = elfSprite('bearOpen', BEAR_TRAP.size, drawBearOpen);
    for (const t of e.traps) {
        if (t.fly || !inView(t)) continue;
        const s = BEAR_TRAP.size * t.scale, pulse = 0.5 + 0.5 * Math.sin(worldTime * BEAR_PULSE + t.x);
        // 平常微微發光、一亮一暗（看得出「埋好了、還沒觸發」）；獵場補的那個還不能夾時半透明
        const a = Math.min(1, t.life / BEAR_TRAP.fade) * (t.armT > 0 ? 0.5 : 1);
        ctx.save();
        ctx.globalAlpha = a * (0.25 + 0.25 * pulse);
        ctx.drawImage(getGlowSprite(TRAP_GLOW), t.x - s * 0.8, t.y - s * 0.8, s * 1.6, s * 1.6);
        ctx.globalAlpha = a;
        if (t.crawl) { const c = s * CRAWL_TRAP.sprite; ctx.drawImage(crawlSprite(Math.floor(t.gait / CRAWL_TRAP.stride) % 2), t.x - c / 2, t.y - c / 2, c, c); }
        else ctx.drawImage(open, t.x - s / 2, t.y - s / 2, s, s);
        ctx.restore();
    }
}
// 天上、站著的東西（在怪上面）：飛行中的捕獸夾與松果、窩弓、月光箭、網、標記
function drawElfWorld(ctx) {
    const e = elfState();
    for (const w of e.tornados) drawTornado(ctx, w);
    drawCaltropsFlying(ctx, e);
    const open = elfSprite('bearOpen', BEAR_TRAP.size, drawBearOpen);
    for (const t of e.traps) {
        if (!t.fly) continue;
        // 彈出去的捕獸夾：沿弧線飛到怪腳下、邊飛邊轉，後面拖一道金色殘影
        const k = 1 - t.fly.t / TRAP_THROW.time, s = BEAR_TRAP.size * t.scale;
        const x = t.fly.x + (t.x - t.fly.x) * k, y = t.fly.y + (t.y - t.fly.y) * k - Math.sin(k * Math.PI) * TRAP_THROW.arc;
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.drawImage(getGlowSprite(TRAP_GLOW), x - s * 0.7, y - s * 0.7, s * 1.4, s * 1.4);
        ctx.globalAlpha = 1;
        ctx.translate(x, y); ctx.rotate(k * Math.PI * 2 * TRAP_THROW.spins);
        ctx.drawImage(open, -s / 2, -s / 2, s, s);
        ctx.restore();
    }
    const cone = elfSprite('pinecone', PINE_SIZE, drawPinecone);
    for (const c of e.cones) {
        // 松果：從主角手上拋一道弧線飛過去，邊飛邊翻滾；地上的影子跟著
        const k = Math.min(1, c.t / PINECONE.flight), x = c.sx + (c.x - c.sx) * k, gy = c.sy + (c.y - c.sy) * k, y = gy - Math.sin(k * Math.PI) * PINECONE.arc;
        if (!inView({ x, y: gy })) continue;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(x, gy + 4, 6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.translate(x, y); ctx.rotate(c.spin + k * Math.PI * 3);
        ctx.drawImage(cone, -PINE_SIZE / 2, -PINE_SIZE / 2, PINE_SIZE, PINE_SIZE);
        ctx.restore();
    }
    for (const w of e.nestBows) if (inView(w)) drawNestBow(ctx, w);
    drawTrapperWorld(ctx, e);
    for (const g of e.logs) drawLog(ctx, g);
    for (const s of e.shadows) drawWindShadow(ctx, s);
    drawWhistled(ctx, e);
    drawChimes(ctx, e);
    drawKite(ctx, e);
    drawCrystals(ctx, e);
    // 兵是整批貼圖畫的（render.js），不呼叫各自的 draw：小鷹畫在天上這層
    if (bl('hawkFlock')) for (const s of gameState.summons) if (s.isAlive && s instanceof Companion && s.kind === 'hawk' && inView(s.pos)) drawFlock(ctx, s);
    drawScorch(ctx, e);
    drawMoonExtras(ctx, e);
    drawWildWorld(ctx, e);
    // 月光箭：一道銀白的光從月光圈射出去，外面一層淡藍的光暈、中間白色的芯；兩頭平切（圓頭會畫到打不到的地方）
    for (const b of e.beams) {
        const k = b.life / MOONBEAM_LIFE, x1 = b.x + b.ux * MOONBEAM_LENGTH, y1 = b.y + b.uy * MOONBEAM_LENGTH;
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.globalAlpha = k * 0.6; ctx.strokeStyle = MOON_RIM; ctx.lineWidth = MOONBEAM_HALF * 2;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.globalAlpha = k; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = MOONBEAM_HALF * 2 * MOONBEAM_CORE;
        ctx.stroke();
        ctx.restore();
    }
    for (const n of e.nets) if (inView(n)) drawNet(ctx, n);
    for (const b of e.boomers) drawBoomer(ctx, b);
    if (bl('moonBlade') && e.moons.length) { const R = moonR(); for (const o of e.moons) if (o.glow > 0.05 && circleInView(o, R)) drawMoonBlades(ctx, e, o, R); }
    if (bl('windStep') && gameState.player) drawWindStep(ctx, e, gameState.player);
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
const PINE_SIZE = 22, MOONBEAM_LIFE = 0.5;

// ---------- 四派的第六種卡：旋風步、絆索、月刃、掃尾 ----------
// 旋風步：跑著才割；停下來風刃慢慢淡掉
function updateWindStep(e, p, moving, dt) {
    const W = WIND_STEP;
    e.stepGlow += ((moving ? 1 : 0) - e.stepGlow) * Math.min(1, dt * W.fadeIn);
    if (!moving || gameState.betweenWaves || (e.windStepT -= dt) > 0) return;
    e.windStepT = W.tick;
    const dmg = heroStrike(ELF.bow.damage) * W.share;
    monsterGrid.forEachTouching(p.pos, windStepR(), m => {
        if (!m.isAlive || m.stealthed) return;
        m.takeDamage(dmg);
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, W.color, 2, 60, 0.25, 1.6);
    });
    introduceOnce('windStep', '旋風步', '跑動中身邊繞著風刃，割貼近你的怪', SCHOOLS.windrunner.color, 'windStep');
}
// 一道風刃（沿著圓弧）：刃頭在角度 a、尖的，往前一點最粗，往後拖成細尾
// profile(t) 回傳 [往外多少, 往內多少]（寬的倍數），t 從刃頭 0 到刃尾 1
function bladeArcPath(ctx, r, a, arc, w, profile) {
    const n = 12, outer = [], inner = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n, ang = a - arc * t, [po, pi] = profile(t);
        outer.push([Math.cos(ang) * (r + w * po), Math.sin(ang) * (r + w * po)]);
        inner.push([Math.cos(ang) * (r - w * pi), Math.sin(ang) * (r - w * pi)]);
    }
    ctx.beginPath();
    outer.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    for (let i = inner.length - 1; i >= 0; i--) ctx.lineTo(inner[i][0], inner[i][1]);
    ctx.closePath();
}
const WIND_BLADE_PROFILE = t => { const s = Math.sin(Math.PI * Math.sqrt(t)) / 2; return [s, s]; };
// 新月：外緣往外鼓、內緣往外凹進去（兩頭尖、中間最寬只有 0.4 倍寬），像一把鐮刀而不是一片葉子
const MOON_BLADE_PROFILE = t => { const s = Math.sin(Math.PI * t); return [0.5 * s, 0.5 * s - 0.6 * s * s]; };
// 旋風步的樣子：主角身邊一圈淡青的虛線（割得到的範圍），三道青色風刃（深色描邊、中間一道白色風紋）繞著轉
function drawWindStep(ctx, e, p) {
    const W = WIND_STEP, k = e.stepGlow;
    if (k < 0.05 || !inView(p.pos)) return;
    const R = windStepR(), a0 = worldTime * W.spin;
    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);
    ctx.globalAlpha = 0.4 * k; ctx.strokeStyle = W.color; ctx.lineWidth = 2;
    ctx.setLineDash([5, 7]); ctx.lineDashOffset = -worldTime * 40;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = k; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let i = 0; i < W.blades; i++) {
        const a = a0 + i * Math.PI * 2 / W.blades, r = R * 0.8;
        bladeArcPath(ctx, r, a, W.arc, W.width, WIND_BLADE_PROFILE);
        ctx.fillStyle = W.color; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
        ctx.strokeStyle = W.core; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, r, a - W.arc * 0.7, a - W.arc * 0.12); ctx.stroke();
    }
    ctx.restore();
}

// 絆索：記住前幾次停在哪（最近的在前）；這次停的地方跟前 wireLinks() 次夠近的各拉一條
function stretchWire(e, pos) {
    const at = { x: pos.x, y: pos.y }, n = wireLinks(), L = TRIP_WIRE.reach;
    let made = false;
    for (const prev of e.stops.slice(0, n)) {
        if (distanceSq(prev, at) > L * L) continue;
        e.wires.push({ a: prev, b: at, life: TRIP_WIRE.life, hits: new Map(), twang: 0 });
        made = true;
    }
    e.stops.unshift(at);
    e.stops.length = Math.min(e.stops.length, n);
    if (made) introduceOnce('tripWire', '絆索', '停下來時拉一條絆索到上一次停的地方，跨過的怪被絆倒', SCHOOLS.trapper.color, 'tripWire');
}
function updateWires(e, dt) {
    const T = TRIP_WIRE, check = (e.wireT -= dt) <= 0;
    if (check) e.wireT = T.tick;
    for (let i = e.wires.length - 1; i >= 0; i--) {
        const w = e.wires[i];
        w.twang = Math.max(0, w.twang - dt);
        if ((w.life -= dt) <= 0) { e.wires.splice(i, 1); continue; }
        if (!check) continue;
        const c = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, half = Math.sqrt(distanceSq(w.a, w.b)) / 2;
        monsterGrid.forEachInRadius(c, half + T.hitW + 40, m => {
            if (!m.isAlive || m.stealthed || isFlying(m)) return;
            const r = T.hitW + m.radius;
            if (segmentDistSq(w.a.x, w.a.y, w.b.x, w.b.y, m.pos) > r * r || (w.hits.get(m) || 0) > worldTime) return;
            w.hits.set(m, worldTime + T.cd);
            m.takeDamage(T.damage);
            if (m.isAlive) m.stun(T.trip);
            w.twang = T.twang;
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y + m.radius * 0.5, T.rope, 4, 60, 0.3, 1.8);
        });
    }
}
// 絆索的樣子：地上一道淡影，兩頭各一根削尖的木樁（深色描邊、樁頂一圈淺色），中間一條麻繩（深褐描邊、米色繩身、麻花紋），
// 微微下垂；絆到怪時繩子抖一下
function drawWire(ctx, w) {
    const T = TRIP_WIRE, a = w.a, b = w.b;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!inView(a) && !inView(b) && !inView(mid)) return;
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const shake = w.twang > 0 ? Math.sin(worldTime * 70) * 5 * (w.twang / T.twang) : 0;
    const cx = mid.x + nx * shake, cy = mid.y + T.sag * 2 + ny * shake - T.lift;
    ctx.save();
    ctx.globalAlpha = Math.min(1, w.life / T.fade);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    const rope = () => { ctx.beginPath(); ctx.moveTo(a.x, a.y - T.lift); ctx.quadraticCurveTo(cx, cy, b.x, b.y - T.lift); };
    for (const [c, lw] of [[T.ropeDark, 4.6], [T.rope, 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; rope(); ctx.stroke(); }
    ctx.strokeStyle = T.ropeDark; ctx.lineWidth = 1; ctx.setLineDash([1.5, 4]); rope(); ctx.stroke(); ctx.setLineDash([]);
    for (const s of [a, b]) drawStake(ctx, s.x, s.y);
    ctx.restore();
}
function drawStake(ctx, x, y) {
    const T = TRIP_WIRE;
    ctx.fillStyle = T.stake; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x - 3, y - 12); ctx.lineTo(x + 3, y - 12); ctx.lineTo(x + 2.4, y); ctx.lineTo(x, y + 3.5); ctx.lineTo(x - 2.4, y); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = T.stakeTop;
    ctx.beginPath(); ctx.ellipse(x, y - 12, 3, 1.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = T.rope; ctx.beginPath(); ctx.arc(x, y - T.lift, 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

// 月刃：刃是沿著圈邊的一段弧（長 arc 弧度、寬 moonBladeW），用刃中心找附近的怪，再比角度與離圈心的距離
function updateMoonBlades(e, inside, R, dt) {
    const M = MOON_BLADE, W = moonBladeW(), dmg = MOON.spear * M.share;
    e.bladeA = (e.bladeA + dt * M.spin) % (Math.PI * 2);
    for (const o of inside) for (let i = 0; i < M.blades; i++) {
        const a = e.bladeA + i * Math.PI * 2 / M.blades, c = { x: o.x + Math.cos(a) * R, y: o.y + Math.sin(a) * R };
        monsterGrid.forEachInRadius(c, M.arc * R / 2 + W / 2 + 40, m => {
            if (!m.isAlive || m.stealthed || (e.bladeHit.get(m) || 0) > worldTime) return;
            const dx = m.pos.x - o.x, dy = m.pos.y - o.y, d = Math.hypot(dx, dy);
            if (Math.abs(d - R) > W / 2 + m.radius) return;
            const da = Math.atan2(dy, dx) - a, off = Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) * R;
            if (off > M.arc * R / 2 + m.radius) return;
            e.bladeHit.set(m, worldTime + M.cd);
            m.takeDamage(dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, MOON_SILVER, 3, 70, 0.3, 2);
        });
    }
    introduceOnce('moonBlade', '月刃', '站在月光圈裡時，圈邊轉著月刃，掃過的怪被割', MOON_SILVER, 'moonBlade');
}
// 月刃的樣子：圈邊三把兩頭尖、中間寬的銀色新月刃（深色描邊、外緣一道淡藍、刃口一條白線），站進圈裡才亮
function drawMoonBlades(ctx, e, o, R) {
    const M = MOON_BLADE, W = moonBladeW();
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.globalAlpha = o.glow; ctx.lineJoin = 'round';
    for (let i = 0; i < M.blades; i++) {
        const a = e.bladeA + i * Math.PI * 2 / M.blades + M.arc / 2;
        ctx.globalAlpha = o.glow * 0.35;
        bladeArcPath(ctx, R, a - M.arc * 0.3, M.arc * 0.9, W, MOON_BLADE_PROFILE);
        ctx.fillStyle = MOON_RIM; ctx.fill();
        ctx.globalAlpha = o.glow;
        bladeArcPath(ctx, R, a, M.arc, W, MOON_BLADE_PROFILE);
        ctx.fillStyle = MOON_SILVER; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, R + W * 0.36, a - M.arc * 0.7, a - M.arc * 0.3); ctx.stroke();
    }
    ctx.restore();
}

// 掃尾：靈狐身邊一圈的怪都挨這一口，尾巴從牠咬的那隻那一邊甩起
function foxTailSweep(fox) {
    const F = FOX_TAIL, R = foxTailR(), dmg = fox.attack * F.share, t = fox.target;
    monsterGrid.forEachTouching(fox.pos, R, m => { if (m.isAlive && !m.stealthed) m.takeDamage(dmg); });
    const a0 = t ? Math.atan2(t.pos.y - fox.pos.y, t.pos.x - fox.pos.x) : Math.random() * Math.PI * 2;
    gameState.visualEffects.push(new TailSweepEffect(fox.pos, R, a0));
}
// 一條蓬鬆的狐尾從靈狐身上甩一圈：尾根細、中段鼓、往甩的反方向彎、青色尾尖（深色描邊、幾道毛紋），後面拖一片淡青的扇形殘影
class TailSweepEffect extends TimedEffect {
    constructor(pos, R, a0) {
        super(pos, FOX_TAIL.time);
        this.R = R; this.a0 = a0;
        if (inView(pos)) spawnParticles(pos.x, pos.y, FOX_TAIL.furLight, 6, 90, 0.35, 2);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const F = FOX_TAIL, k = 1 - this.life / this.duration, L = this.R, a = this.a0 + F.sweep * k, back = Math.min(F.trail, F.sweep * k);
        ctx.save();
        ctx.translate(this.pos.x, this.pos.y);
        ctx.globalAlpha = 0.35 * (1 - k * 0.6);
        ctx.fillStyle = F.furLight;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, L * 0.95, a - back, a); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1 - Math.max(0, k - 0.75) * 4;
        ctx.rotate(a);
        ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.fillStyle = F.fur;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(L * 0.3, -L * 0.05, L * 0.5, -L * 0.25, L * 0.7, -L * 0.42);
        ctx.bezierCurveTo(L * 0.82, -L * 0.52, L * 1.0, -L * 0.45, L * 0.95, -L * 0.3);
        ctx.bezierCurveTo(L * 0.85, -L * 0.12, L * 0.5, L * 0.08, 0, 0);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = F.tip;
        ctx.beginPath();
        ctx.moveTo(L * 0.7, -L * 0.42);
        ctx.bezierCurveTo(L * 0.82, -L * 0.52, L * 1.0, -L * 0.45, L * 0.95, -L * 0.3);
        ctx.bezierCurveTo(L * 0.86, -L * 0.28, L * 0.76, -L * 0.32, L * 0.7, -L * 0.42);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = F.furLight; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
        for (const [x0, y0, x1, y1] of [[0.24, -0.02, 0.4, -0.1], [0.4, -0.04, 0.56, -0.14], [0.5, -0.22, 0.62, -0.32]]) {
            ctx.beginPath(); ctx.moveTo(L * x0, L * y0); ctx.lineTo(L * x1, L * y1); ctx.stroke();
        }
        ctx.restore();
    }
}

// ---------- 夥伴：靈狐（近戰、快）與鷹（俯衝、出手慢但痛）輪流 ----------
// ---- 落羽：鷹抓一下，羽毛往旁邊的怪射 ----
function shedFeathers(hawk, t) {
    const n = featherCount(), list = nearestMonsters(t.pos, FEATHER.reach, n + 1).filter(m => m !== t);
    if (!list.length) return;
    for (let i = 0; i < n; i++) gameState.visualEffects.push(new FeatherShot(hawk.pos, list[i % list.length], hawk.attack * FEATHER.share));
    if (inView(hawk.pos)) spawnParticles(hawk.pos.x, hawk.pos.y, '#D7CCC8', 4, 50, 0.4, 1.8);
}
// 羽毛：先往旁邊散開，再轉彎追目標；目標倒了就照原方向飛到沒力
class FeatherShot extends TimedEffect {
    constructor(from, target, dmg) {
        super({ x: from.x, y: from.y - 6 }, FEATHER.life);
        this.target = target; this.dmg = dmg;
        const a = Math.atan2(target.pos.y - from.y, target.pos.x - from.x) + randomInRange(-FEATHER.spread, FEATHER.spread);
        this.vx = Math.cos(a) * FEATHER.speed; this.vy = Math.sin(a) * FEATHER.speed;
    }
    update(dt) {
        super.update(dt);
        if (!this.isAlive) return;
        const t = this.target;
        if (t.isAlive) {
            const dx = t.pos.x - this.pos.x, dy = t.pos.y - this.pos.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, FEATHER.turn * dt);
            this.vx += (dx / d * FEATHER.speed - this.vx) * k; this.vy += (dy / d * FEATHER.speed - this.vy) * k;
        }
        this.pos.x += this.vx * dt; this.pos.y += this.vy * dt;
        if (!t.isAlive || distanceSq(this.pos, t.pos) > (FEATHER.hit + t.radius) ** 2) return;
        t.takeDamage(this.dmg);
        this.isAlive = false;
        if (inView(t.pos)) spawnParticles(t.pos.x, t.pos.y, '#EFEBE9', 4, 60, 0.3, 2);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const S = FEATHER.size;
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / 0.15);
        ctx.translate(this.pos.x, this.pos.y); ctx.rotate(Math.atan2(this.vy, this.vx));
        ctx.drawImage(elfSprite('feather', S, drawFeather), -S / 2, -S / 2, S, S);
        ctx.restore();
    }
}
// 鷹的羽毛（尖端朝 +x）：白色羽軸貫穿，上半片窄、淺褐，下半片寬、深褐、邊上裂一道缺口，橫著三道深色斑紋，
// 尖端一抹白，根部一撮白色絨毛
function drawFeather(g) {
    const O = SHAPE_OUTLINE;
    const vane = () => {
        g.beginPath(); g.moveTo(-6, 0); g.bezierCurveTo(-4, -3.4, 3, -3.8, 8.5, 0);
        g.bezierCurveTo(5, 4.6, 3, 5, 2, 4.6); g.lineTo(0.5, 2.4); g.lineTo(-0.5, 4.6); g.bezierCurveTo(-3, 4.4, -5, 3, -6, 0); g.closePath();
    };
    g.strokeStyle = O; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-6, 0); g.quadraticCurveTo(-8, -2.6, -10, -2.4); g.moveTo(-6, 0); g.quadraticCurveTo(-8, 2.8, -10.4, 2.4); g.moveTo(-6.5, 0.4); g.lineTo(-10.2, 0.8); g.stroke();
    g.strokeStyle = '#EFEBE9'; g.lineWidth = 1.1; g.stroke();
    g.save();
    vane(); g.clip();
    g.fillStyle = '#A1887F'; g.fillRect(-7, -5, 16, 5);
    g.fillStyle = '#8D6E63'; g.fillRect(-7, 0, 16, 5);
    g.strokeStyle = '#5D4037'; g.lineWidth = 1.3;
    for (const x of [-2.5, 1.5, 5]) { g.beginPath(); g.moveTo(x - 1, -5); g.lineTo(x + 1, 5); g.stroke(); }
    g.fillStyle = '#EFEBE9'; g.beginPath(); g.ellipse(7, 0, 2, 3, 0, 0, Math.PI * 2); g.fill();
    g.restore();
    // 羽軸只畫細淺的一條：描深色邊的話整根看起來像骨頭
    g.strokeStyle = '#D7CCC8'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-6, 0); g.lineTo(7.5, 0); g.stroke();
    vane(); g.strokeStyle = O; g.lineWidth = 1.1; g.stroke();
}

// ---------- 傳說：截彈箭、活夾、火藥夾、月晶、月蝕、同仇、巨狐、群鷹 ----------
function updateIntercept(e, p, moving, dt) {
    const I = INTERCEPT;
    e.interceptT = Math.max(0, e.interceptT - dt);
    if (!moving || e.interceptT > 0) return;
    let best = null, bestD = Infinity;
    for (const b of gameState.enemyBolts) {
        if (b.intercepted) continue;
        const dx = p.pos.x - b.pos.x, dy = p.pos.y - b.pos.y, d = Math.hypot(dx, dy);
        if (d < I.near || d > I.range || d >= bestD || (b.dir.x * dx + b.dir.y * dy) / d < I.aim) continue;
        best = b; bestD = d;
    }
    if (!best) return;
    best.intercepted = true;
    e.interceptT = 1 / I.perSec;
    gameState.visualEffects.push(new InterceptShot(p.pos, best));
}
// 截彈的那支箭：從主角手上直直追到子彈（子彈還在飛，每格對準牠現在的位置），到了子彈才碎
class InterceptShot extends TimedEffect {
    constructor(from, b) { super({ x: from.x, y: from.y - 8 }, INTERCEPT.shot); this.from = { x: from.x, y: from.y - 8 }; this.b = b; this.a = 0; }
    update(dt) {
        super.update(dt);
        const b = this.b, k = 1 - Math.max(0, this.life) / this.duration;
        this.a = Math.atan2(b.pos.y - this.from.y, b.pos.x - this.from.x);
        this.pos.x = this.from.x + (b.pos.x - this.from.x) * k; this.pos.y = this.from.y + (b.pos.y - this.from.y) * k;
        if (this.isAlive) return;
        // 從陣列拿掉：只把 travel 設到底的話，下一格子彈照樣先移動、先撞主角，最後才被濾掉
        const list = gameState.enemyBolts, i = list.indexOf(b);
        if (i < 0) return;
        list.splice(i, 1);
        if (!inView(b.pos)) return;
        const a = Math.random() * Math.PI;
        for (const d of [0, Math.PI]) addWorldFx({ kind: 'slash', x: b.pos.x, y: b.pos.y, r: INTERCEPT.cut, a: a + d, arc: INTERCEPT.arc, width: 4, color: INTERCEPT.color, life: INTERCEPT.life });
        spawnParticles(b.pos.x, b.pos.y, BOLT_STYLES[b.style].body, 8, 90, 0.3, 2.5);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        ctx.globalAlpha = 0.7;
        ctx.drawImage(getGlowSprite(INTERCEPT.color), this.pos.x - ARROW_GLOW_SIZE / 2, this.pos.y - ARROW_GLOW_SIZE / 2, ARROW_GLOW_SIZE, ARROW_GLOW_SIZE);
        ctx.globalAlpha = 1;
        drawShaped('arrowRun', this.pos.x, this.pos.y, this.a, 0);
    }
}
function crawlBear(t, dt) {
    const C = CRAWL_TRAP;
    if ((t.seekT = (t.seekT || 0) - dt) <= 0 || !t.prey?.isAlive) {
        t.seekT = C.retarget;
        t.prey = nearestMonsters(t, C.seek, Infinity).find(o => !isFlying(o)) || null;
    }
    t.crawl = false;
    if (!t.prey) return;
    const dx = t.prey.pos.x - t.x, dy = t.prey.pos.y - t.y, d = Math.hypot(dx, dy);
    if (d < 1) return;
    const v = Math.min(d, C.speed * dt);
    t.x += dx / d * v; t.y += dy / d * v;
    t.crawl = true; t.gait = (t.gait || 0) + v;
}
function crawlSprite(f) { return elfSprite('bearCrawl' + f, BEAR_TRAP.size * CRAWL_TRAP.sprite, g => { drawBearLegs(g, f); drawBearOpen(g); }); }
// 活夾的腳：底板上下兩側各三隻細鐵腳，像蜘蛛一樣往外張開（前後兩隻斜出去、中間那隻直的；膝蓋、腳尖各一顆鉚釘），兩格輪流：
// 一邊的前後腳和另一邊的中腳一組往前、另一組往後（昆蟲的三腳步）
function drawBearLegs(g, phase) {
    const O = SHAPE_OUTLINE;
    for (const sy of [-1, 1]) for (let k = 0; k < 3; k++) {
        const along = (k - 1) * 6.5, swing = ((k + (sy > 0 ? 1 : 0) + phase) % 2 ? 1 : -1) * 2.4;
        const pts = [[along * 0.5, sy * 4.5], [along * 2 + swing * 0.4, sy * 11], [along * 2.6 + swing, sy * 17.5]];
        g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); g.lineTo(pts[2][0], pts[2][1]);
        g.strokeStyle = O; g.lineWidth = 3; g.stroke();
        g.strokeStyle = '#90A4AE'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = '#546E7A'; g.strokeStyle = O; g.lineWidth = 0.9;
        g.beginPath(); g.arc(pts[1][0], pts[1][1], 1.3, 0, Math.PI * 2); g.fill(); g.stroke();
        g.beginPath(); g.arc(pts[2][0], pts[2][1], 1.1, 0, Math.PI * 2); g.fill(); g.stroke();
    }
}
function powderBlast(at) {
    const P = POWDER_TRAP;
    monsterGrid.forEachTouching(at, P.radius, m => { if (m.isAlive) m.takeDamage(P.damage); });
    if (!inView(at)) return;
    gameState.visualEffects.push(new PowderBlastEffect(at));
    addWorldFx({ kind: 'ring', x: at.x, y: at.y, r0: P.radius * 0.3, r1: P.radius, width: 6, color: P.color, life: 0.35 });
    spawnParticles(at.x, at.y, P.spark, 14, 170, 0.35, 2);
    spawnParticles(at.x, at.y, P.smoke, 8, 35, 0.9, 6);
    Sfx.play('explode');
}
// 火藥的火光：一團黃白的芯、外面一層琥珀色的光，一下撐開再縮掉（衝擊波是 worldFx 的 ring，煙和火星是粒子）
class PowderBlastEffect extends TimedEffect {
    constructor(at) { super(at, POWDER_TRAP.flash); }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const P = POWDER_TRAP, k = 1 - this.life / this.duration, r = P.radius * (0.7 + 0.5 * k), x = this.pos.x, y = this.pos.y;
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite(P.color), x - r, y - r, r * 2, r * 2);
        ctx.drawImage(getGlowSprite(P.core), x - r * 0.5, y - r * 0.5, r, r);
        ctx.globalAlpha = 1;
    }
}
function growCrystal(pos) { elfState().crystals.push({ x: pos.x, y: pos.y, t: 0 }); }
function updateCrystals(e, dt) {
    for (let i = e.crystals.length - 1; i >= 0; i--) {
        const c = e.crystals[i];
        if ((c.t += dt) < MOON_CRYSTAL.grow) continue;
        e.crystals.splice(i, 1);
        moonBurst(c, MOON_CRYSTAL.spears);
        if (inView(c)) {
            spawnParticles(c.x, c.y - 6, MOON_SILVER, 10, 120, 0.35, 2.5);
            addWorldFx({ kind: 'ring', x: c.x, y: c.y, r0: 6, r1: 30, width: 4, color: MOON_RIM, life: 0.3 });
        }
    }
}
// 月晶：從怪倒下的地方往上長（一開始小、很快長滿），越接近碎開光越亮
function drawCrystals(ctx, e) {
    if (!e.crystals.length) return;
    const S = MOON_CRYSTAL.size, img = elfSprite('moonCrystal', S, drawMoonCrystal), glow = getGlowSprite(MOON_RIM);
    for (const c of e.crystals) {
        if (!inView(c)) continue;
        const k = c.t / MOON_CRYSTAL.grow, s = S * (0.35 + 0.65 * Math.min(1, k * 2.5)), g = s * (1.3 + k);
        ctx.globalAlpha = 0.3 + 0.6 * k;
        ctx.drawImage(glow, c.x - g / 2, c.y - s * 0.4 - g / 2, g, g);
        ctx.globalAlpha = 1;
        ctx.drawImage(img, c.x - s / 2, c.y - s * 0.9, s, s);
    }
}
// 一叢月晶：中間一根高的六角柱、兩側各一根斜的短柱；左半面亮、右半面淡藍，柱脊一道深線、左邊一道白光；底下一小攤月光
function drawMoonCrystal(g) {
    const O = SHAPE_OUTLINE;
    g.fillStyle = 'rgba(179,229,252,0.6)'; g.beginPath(); g.ellipse(0, 11.5, 9, 2.4, 0, 0, Math.PI * 2); g.fill();
    const prism = (x, y, w, h, rot) => {
        g.save(); g.translate(x, y); g.rotate(rot);
        const tip = w * 1.1;
        g.strokeStyle = O; g.lineWidth = 1.1; g.fillStyle = '#81D4FA';
        g.beginPath(); g.moveTo(-w, 0); g.lineTo(-w, -h + tip); g.lineTo(0, -h); g.lineTo(w, -h + tip); g.lineTo(w, 0); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#E1F5FE';
        g.beginPath(); g.moveTo(-w + 0.5, -0.5); g.lineTo(-w + 0.5, -h + tip); g.lineTo(0, -h + 0.8); g.lineTo(0, -0.5); g.closePath(); g.fill();
        g.lineWidth = 0.9; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -h); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-w * 0.5, -2); g.lineTo(-w * 0.5, -h + tip + 1); g.stroke();
        g.restore();
    };
    prism(-5, 11, 3.2, 13, -0.5);
    prism(5.5, 11, 3, 11, 0.45);
    prism(0, 12, 4.2, 23, 0);
}
function updateEclipse(e, dt) {
    if (e.eclipseLeft > 0) {
        e.eclipseLeft = Math.max(0, e.eclipseLeft - dt);
        if ((e.eclipseTick -= dt) > 0) return;
        e.eclipseTick = MOON.tick;
        for (const m of gameState.monsters) {
            if (!m.isAlive || !inView(m.pos)) continue;
            m.takeDamage(MOON.burn);
            if (bl('moonScorch')) scorch(e, m, true);
            if (Math.random() < ECLIPSE.mote) spawnParticles(m.pos.x, m.pos.y, MOON_SILVER, 1, 25, 0.5, 2);
        }
    } else if ((e.eclipseT -= dt) <= 0) {
        e.eclipseT = ECLIPSE.every; e.eclipseLeft = ECLIPSE.time; e.eclipseTick = 0;
        const R = moonR();
        for (const o of e.moons) addWorldFx({ kind: 'ring', x: o.x, y: o.y, r0: R, r1: R * 2.5, width: 6, color: MOON_RIM, life: 0.6 });
        Sfx.play('pulse');
    }
}
// 月蝕的樣子：月光圈以外的地面整片暗下來（一次切掉每一圈：clip 一圈一圈疊上去就是「每一圈都不在裡面」），
// 圈邊一道白色的日冕、外面一層淡藍的光；畫在地面這層，怪、子彈、預警都在上面，不會被蓋暗
function drawEclipse(ctx, e) {
    if (e.eclipseLeft <= 0 || !e.moons.length || gameState.betweenWaves) return;
    const R = moonR(), k = Math.min(1, e.eclipseLeft / ECLIPSE.fade, (ECLIPSE.time - e.eclipseLeft) / ECLIPSE.fade);
    ctx.save();
    for (const o of e.moons) { ctx.beginPath(); ctx.rect(camera.x, camera.y, view.w, view.h); ctx.arc(o.x, o.y, R, 0, Math.PI * 2, true); ctx.clip(); }
    ctx.globalAlpha = k; ctx.fillStyle = ECLIPSE.shade; ctx.fillRect(camera.x, camera.y, view.w, view.h);
    ctx.restore();
    ctx.save();
    for (const o of e.moons) {
        ctx.beginPath(); ctx.arc(o.x, o.y, R, 0, Math.PI * 2);
        ctx.globalAlpha = k * 0.4; ctx.strokeStyle = MOON_RIM; ctx.lineWidth = 10; ctx.stroke();
        ctx.globalAlpha = k; ctx.strokeStyle = ECLIPSE.corona; ctx.lineWidth = 2.5; ctx.stroke();
    }
    ctx.restore();
}
function packPounce(src) {
    if (!src?.isAlive || !src.pos || typeof src.takeDamage !== 'function') return;
    for (const s of gameState.summons) if (s.isAlive && s instanceof Companion && !s.pounce) s.startPounce(src);
}
function keepGiantFox() {
    let first = null;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Companion) || s.kind !== 'fox') continue;
        if (s.giant) return;
        first = first || s;
    }
    if (first) first.makeGiant();
}
function giantBite(f, t) {
    const c = { x: t.pos.x, y: t.pos.y };
    monsterGrid.forEachTouching(c, GIANT_FOX.bite, m => { if (m !== t && m.isAlive) m.takeDamage(f.attack); });
    if (inView(c)) gameState.visualEffects.push(new GiantBiteEffect(c, GIANT_FOX.bite));
}
// 巨狐一口：上下兩排白牙（淡青的牙齦、深色描邊）從兩邊合起來，咬住一整圈再淡掉
class GiantBiteEffect extends TimedEffect {
    constructor(pos, r) { super(pos, GIANT_FOX.biteTime); this.r = r; }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const G = GIANT_FOX, k = 1 - this.life / this.duration, close = Math.min(1, k / 0.35), r = this.r, gap = r * 0.55 * (1 - close);
        ctx.save();
        ctx.globalAlpha = k < 0.35 ? 1 : 1 - (k - 0.35) / 0.65;
        ctx.translate(this.pos.x, this.pos.y);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        for (const s of [-1, 1]) {
            const base = x => s * (gap + r * 0.32 * (1 - (x / r) ** 2) + 3);
            ctx.beginPath();
            for (let i = 0; i <= 10; i++) { const x = -r + 2 * r * i / 10; if (i) ctx.lineTo(x, base(x)); else ctx.moveTo(x, base(x)); }
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 8; ctx.stroke();
            ctx.strokeStyle = G.gum; ctx.lineWidth = 4.5; ctx.stroke();
            ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
            ctx.beginPath();
            for (let i = 0; i < G.teeth; i++) {
                const x = -r * 0.85 + 1.7 * r * (i + 0.5) / G.teeth, y = base(x), w = r * 0.11, h = (i === 1 || i === G.teeth - 2 ? 0.34 : 0.22) * r;
                ctx.moveTo(x - w, y); ctx.lineTo(x, y - s * h); ctx.lineTo(x + w, y); ctx.closePath();
            }
            ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
function flockSpot(h, i) {
    const F = HAWK_FLOCK, a = worldTime * F.spin + i * Math.PI * 2 / F.n + h.flockSeed;
    return { x: h.pos.x + Math.cos(a) * F.orbit, y: h.pos.y - F.lift + Math.sin(a) * F.orbit * 0.5, back: Math.sin(a) < 0 };
}
// 小鷹繞著鷹飛（上下輕輕拍動），往右繞的那半圈臉朝右；撲出去的那隻不畫，等牠回來
function drawFlock(ctx, h) {
    if (!h.image) return;
    const F = HAWK_FLOCK, w = h.imageWidth * F.size, ht = h.imageHeight * F.size;
    for (let i = 0; i < F.n; i++) {
        if (h.flockAway[i] > worldTime) continue;
        const p = flockSpot(h, i), bob = Math.sin(worldTime * 9 + i * 2) * 1.5;
        ctx.drawImage(h.getCachedSprite(p.back), p.x - w / 2, p.y - ht / 2 + bob, w, ht);
    }
}
function flockStrike(h, t) {
    const F = HAWK_FLOCK, near = nearestMonsters(t.pos, F.spread, F.n + 1).filter(o => o !== t);
    for (let i = 0; i < F.n; i++) {
        if (h.flockAway[i] > worldTime) continue;
        h.flockAway[i] = worldTime + F.dive + F.back;
        gameState.visualEffects.push(new FlockDiveEffect(h, flockSpot(h, i), near[i] || t, h.attack * F.share));
    }
}
// 小鷹撲下去：從繞的位置直直衝到怪身上（後面拖一道淡淡的風痕），到了才打
class FlockDiveEffect extends TimedEffect {
    constructor(h, from, m, dmg) {
        super(from, HAWK_FLOCK.dive);
        this.h = h; this.from = { x: from.x, y: from.y }; this.m = m; this.dmg = dmg; this.to = { x: m.pos.x, y: m.pos.y };
    }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.to.x = this.m.pos.x; this.to.y = this.m.pos.y; }
        const k = 1 - Math.max(0, this.life) / this.duration;
        this.pos.x = this.from.x + (this.to.x - this.from.x) * k; this.pos.y = this.from.y + (this.to.y - this.from.y) * k;
        if (this.isAlive || !this.m.isAlive) return;
        // 小鷹是鷹的分身：鷹抓一下會帶的效果（鷹擊、落羽）小鷹撲到的那隻也帶
        this.m.takeDamage(this.dmg);
        if (bl('hawkDive') && this.m.isAlive) this.m.stun(hawkDiveTime());
        if (bl('hawkFeather')) shedFeathers({ pos: this.to, attack: this.dmg }, this.m);
        if (inView(this.to)) spawnParticles(this.to.x, this.to.y, '#D7CCC8', 4, 60, 0.3, 2);
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const h = this.h, F = HAWK_FLOCK, w = h.imageWidth * F.size, ht = h.imageHeight * F.size;
        const k = 1 - this.life / this.duration, t0 = Math.max(0, k - 0.5);
        ctx.globalAlpha = 0.5; ctx.strokeStyle = '#EFEBE9'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(this.from.x + (this.to.x - this.from.x) * t0, this.from.y + (this.to.y - this.from.y) * t0); ctx.lineTo(this.pos.x, this.pos.y); ctx.stroke();
        ctx.globalAlpha = 1;
        if (h.image) ctx.drawImage(h.getCachedSprite(this.to.x < this.from.x), this.pos.x - w / 2, this.pos.y - ht / 2, w, ht);
    }
}
class Companion extends SummonUnit {
    constructor(x, y, level, p) {
        super(x, y, CONFIG.companion, level, p);
        this.setKind(gameState.units.Companion.count % 2 ? 'hawk' : 'fox');
    }
    setKind(kind) {
        this.kind = kind;
        this.giant = false;
        this.flockAway = []; this.flockSeed = Math.random() * Math.PI * 2;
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
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const hits = 1 + (bl('foxDance') ? 1 : 0);
        for (let i = 0; i < hits && t.isAlive; i++) t.takeDamage(this.attack);
        this.healFromDamage(this.attack);
        if (this.kind === 'hawk') {
            spawnParticles(t.pos.x, t.pos.y, '#D7CCC8', 6, 70, 0.35, 2);
            if (bl('hawkDive') && t.isAlive) t.stun(hawkDiveTime());
            if (bl('greenSnake') && t.isAlive) coilSnake(t);
            if (bl('hawkSlam') && t.isAlive && (this.slamN = (this.slamN || 0) + 1) % HAWK_SLAM.every === 0) hawkSlam(t);
            if (bl('hawkFeather')) shedFeathers(this, t);
            if (bl('hawkFlock')) flockStrike(this, t);
        }
        else {
            if (bl('foxfire')) lightFoxfire(this);
            if (this.giant) giantBite(this, t);
            if (bl('foxTail') && (this.biteN = (this.biteN || 0) + 1) % FOX_TAIL.every === 0) foxTailSweep(this);
            if (bl('foxDart') && (this.dartN = (this.dartN || 0) + 1) % FOX_DART.every === 0) foxDart(this, t);
            if (bl('foxCubs') && (this.cubN = (this.cubN || 0) + 1) % FOX_CUBS.every === 0) spawnCub(this);
        }
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(this.pos, t.pos); gameState.visualEffects.push(fx); }
        const sync = elfMoving() ? 1 + blessVal('compSync') : 1;
        this.attackCooldown = 1 / (this.attackSpeed * sync);
    }
    makeGiant() {
        // 放大寫在 imageWidth 上、不用 drawScale：兵的貼圖照 imageWidth 的大小畫，用 drawScale 放大 2 倍會糊
        this.giant = true; this.radius = this.config.radius * GIANT_FOX.body;
        this.imageWidth *= GIANT_FOX.scale; this.imageHeight *= GIANT_FOX.scale;
        spawnParticles(this.pos.x, this.pos.y, GIANT_FOX.gum, 18, 100, 0.6, 3);
        addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y, r0: 10, r1: 50, width: 5, color: GIANT_FOX.gum, life: 0.45 });
    }
    // 同仇：從原地跳一道弧線撲到那隻怪面前，落地就咬；跳的時候不走一般的移動
    startPounce(m) { this.pounce = { fx: this.pos.x, fy: this.pos.y, t: 0, m }; }
    update(dt, ...rest) {
        // 獵號：獵物在找怪的範圍裡就改咬牠
        const prey = elfState().prey;
        if (prey && prey.m.isAlive && !this.pounce && this.target !== prey.m) {
            const R = summonSearchRadius(this.config);
            if (distanceSq(this.pos, prey.m.pos) <= R * R) this.target = prey.m;
        }
        if (!this.pounce) { super.update(dt, ...rest); return; }
        if (!this.isAlive) return;
        const P = this.pounce, m = P.m;
        P.t += dt;
        const k = Math.min(1, P.t / POUNCE.time), dx = m.pos.x - P.fx, dy = m.pos.y - P.fy, d = Math.hypot(dx, dy) || 1;
        const reach = Math.max(0, d - (m.radius + this.radius) * 0.8) * k, gx = P.fx + dx / d * reach, gy = P.fy + dy / d * reach;
        this.pos.x = gx; this.pos.y = gy - Math.sin(k * Math.PI) * POUNCE.hop;
        this.facingDirection = dx < 0 ? -1 : 1;
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, POUNCE.trail, 1, 20, 0.3, 2.5);
        if (k < 1) return;
        this.pounce = null; this.pos.y = gy;
        if (inView(this.pos)) spawnParticles(gx, gy + this.radius * 0.5, '#BCAAA4', 6, 50, 0.35, 2.5);
        if (m.isAlive) { this.target = m; this.attackTarget(); }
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
