// 德魯伊 · 橡樹賢者（規劃見 docs/characters.md 第 5 節）
// 核心是「紮根」：用靈魂在腳下種橡樹（不會動、會隨時間長大的據點），狼與熊的數量上限＝橡樹提供的林地；
// 野獸離最近的橡樹越遠越弱，所以要選一個地方打這一仗，換地方就得重新種樹。
// 每一波輪一個凱爾特節氣（Samhain、Imbolc、Beltane、Lughnasadh），給全軍不同效果。
// 典故：老普林尼《博物志》記載高盧德魯伊崇拜橡樹與槲寄生，以金鐮割下槲寄生。

import { ICON_OUTLINE, OAK_LEAF, getIconImage, oakLeafEdge } from './icons.js';
import { CLASSES } from './registry.js';
import { frameNo, gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { ambientEffectCap, spawnFloatText, spawnParticles } from './fx.js';
import { TARGET_SEARCH_FRAMES, monsterGrid, summonGrid } from './spatial.js';
import { drawImageAt, inView, spriteOnce } from './view.js';
import { distanceSq, formatNumberK, normalizeVector, randomInRange } from './util.js';
import { CONFIG, clearedText } from './config.js';
import { getSurvivedWaves, updateUI } from './hud.js';
import { afterDelay, ringReach } from './skills.js';
import { BossMonster, dangerExit } from './bosses.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped } from './projectiles.js';
import { SummonUnit } from './units.js';
import { onSummonDeath } from './corpse.js';
import { addWorldFx } from './worldfx.js';
import { RELIC_RADIUS, RELIC_TYPES, introduceOnce } from './relics.js';
import { OPTIONAL_ART, UNIT_TYPES, getMoveVector, getVisualEffectFromPool, images, setHeroImage } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, secText, stepUp, timesText } from './blessings.js';
// 樹蔭的卡面寫成「每 OAK_HEAL_TEXT_EVERY 秒回幾 %」：每秒 0.8% 是小數，卡面不寫小數
const OAK_HEAL_TEXT_EVERY = 5;
import { META_SUMMON_HP, classMeta, heroStrike, stats } from './meta.js';
import { SlashEffect, SweepEffect, TimedEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';
import { DOT_TICK, afflictMonster, exposeMonster, registerDot, segmentDistSq } from './monsters.js';

const DRUID = {
    // 比法師（50）厚一點：野獸不像骷髏那樣人海，怪比較容易漏到德魯伊身上
    baseHealth: 80,
    moveSpeed: 100,
    // 普攻「荊棘種子」：丟向射程內最近的怪，落地在 radius 內造成傷害、纏住小怪（緩速 root、rootTime 秒）
    // 成長全看卡片：種子傷害不跟著波數長，靠荒野的撒種、疾播、彈種、刺花疊起來（顆數 × 落地次數 × 刺）。彈種每一彈飛 bounceFlight 秒、拋 bounceArc 高
    seed: { interval: 1.1, range: 190, radius: 32, damage: 8, root: 0.85, rootTime: 1.0, flight: 0.45, arc: 40, bounceFlight: 0.3, bounceArc: 22 },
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
    // 開局腳下一棵樹苗（不佔聖林卡給的棵數）：野獸離橡樹越遠越弱，先走狼群或巨熊的人不能沒有林地。
    // 一棵都不剩的話，下一波開始時腳下再冒一棵
    startOak: true,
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
    baseHealth: 180, baseAttack: 0, treantAttack: 45, attackRange: 34, attackSpeed: 0.7, moveSpeed: 55, upgradeBonus: 0.3,
};
CONFIG.wolf = {
    ...BEAST_COMMON, type: 'Wolf', imageName: 'druid_wolf', color: '#90A4AE', radius: 10, imgScaleMultiplier: 3.3,
    baseHealth: 110, baseAttack: 24, attackRange: 24, attackSpeed: 1.3, moveSpeed: 125, upgradeBonus: 0.3,
};
CONFIG.bear = {
    ...BEAST_COMMON, type: 'Bear', imageName: 'druid_bear', color: '#795548', radius: 13, imgScaleMultiplier: 3.6,
    baseHealth: 200, baseAttack: 46, attackRange: 28, attackSpeed: 0.8, moveSpeed: 105, upgradeBonus: 0.35,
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

// 刺花：每顆種子落地（彈種彈出去的也算）開一朵刺花，朝四周平均射出 base 根刺（每多一張多 per 根），
// 每根飛 speed、最遠 range，扎中第一隻怪（種子傷害 × share；種子剛砸到的那幾隻不扎，刺是往外打旁邊的）。換掉「尖刺」（種子傷害 +%）
const THORN_BLOOM = { base: 4, per: 2, speed: 380, range: 100, hit: 6, share: 1, bloom: 0.4 };
function thornBloomCount() { return THORN_BLOOM.base + Math.max(0, bl('thornBloom') - 1) * THORN_BLOOM.per; }
// 聖林每張卡的成長照「紮根」給：橡樹自己長回血（林木自癒）、樹冠變大（橡實掉得更遠，停在林子外施法的首領也砸得到）、
// 站在橡樹旁的德魯伊受傷變少（樹皮護身）。專心的林子砍不倒、德魯伊守在林子裡撐得住，亂拿幾張的照樣被砍光。
// 沒有這些時點滿專心聖林 2/8：第 20 波以後整片林子被砍光或德魯伊（不加血的 400 血）被打死，要不然最終首領站在林子外一滴血都沒掉
const OAK_REGEN_LEAF = '#C5E1A5', OAK_REGEN_LEAF_CHANCE = 0.06;
const OAK_CANOPY = { radius: 26, cost: 0.03 };
const BARK_LEAF = '#9CCC65', BARK_LEAF_DARK = '#558B2F', BARK_LEAVES = 6, BARK_RING = 20, BARK_SPIN = 1.2;
function nearOak(p) { const rSq = OAK_HEAL_RADIUS * OAK_HEAL_RADIUS; return oaks().some(o => distanceSq(o.pos, p.pos) <= rSq); }
function barkTaken() { return bl('barkGuard') && nearOak(gameState.player) ? 1 - blessVal('barkGuard') : 1; }
// 樹皮護身：德魯伊腳下一圈慢慢轉的葉子（站在橡樹旁、護身生效時才有）
function drawBarkGuard(ctx, p) {
    if (!bl('barkGuard') || !nearOak(p)) return;
    const cy = p.pos.y + p.imageHeight * 0.35;
    ctx.save();
    for (let i = 0; i < BARK_LEAVES; i++) {
        const a = worldTime * BARK_SPIN + i / BARK_LEAVES * Math.PI * 2;
        ctx.save();
        ctx.translate(p.pos.x + Math.cos(a) * BARK_RING, cy + Math.sin(a) * BARK_RING * 0.45);
        ctx.rotate(a + Math.PI / 2);
        ctx.fillStyle = BARK_LEAF; ctx.strokeStyle = BARK_LEAF_DARK; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, -5); ctx.quadraticCurveTo(4, 0, 0, 5); ctx.quadraticCurveTo(-4, 0, 0, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, 4); ctx.stroke();
        ctx.restore();
    }
    ctx.restore();
}

// 綠人：每隻迸幾顆、種子傷害是普攻的幾成、迸多遠找目標；場上同時最多幾顆（一大群同時倒下時不要炸出幾百顆）
const GREEN_MAN_SEEDS = 3, GREEN_MAN_SHARE = 0.6, GREEN_MAN_REACH = 110, GREEN_MAN_MAX_LIVE = 24;
// 巨石陣：圈多大、圈裡節氣效果乘多少、幾顆石頭、立起來要多久
const HENGE_MULT = 3, HENGE_RADIUS = 85, HENGE_STONES = 8, HENGE_RISE = 0.6;
// 狼母生的小狼：體型比例、淡銀色的毛
const PUP_SCALE = 0.7, PUP_TINT = '#ECEFF1', PUP_TINT_STRENGTH = 0.35;
// 雙流派：荊棘狼（纏住幾秒）、狩獵之月（每次來幾隻小狼）
const THORN_WOLF_ROOT = 0.6, HUNT_MOON_PUPS = 2;
// 落橡：每棵橡樹每 every 秒朝樹冠底下（reach 內）的怪掉橡實，從 drop 高的樹冠落下、fall 秒落地，傷害是橡樹的攻擊力
const OAK_ACORN = { every: 1.2, reach: 160, drop: 70, fall: 0.4 };
// 橡樹天生就會掉一顆橡實（聖林的清怪火力就是它，不能要抽到「落橡」才有），落橡每張多一顆
function acornCount() { return 1 + bl('oakAcorn'); }
// 飛葉：每棵橡樹每 every 秒朝樹冠底下（OAK_ACORN.reach 內）最近的怪甩出一片飛葉，直直飛 len（每多一張 +lenPer）、速度 speed，
// 轉著的葉子掃過的寬度（LEAF_FX.drawW）碰到身體的怪各挨一次 橡樹攻擊 × mult（比例固定、升級只加多遠，balance.md 第 4 條）。只剩一隻（首領）時照樣朝牠甩
const LEAF_BLADE = { every: 2, len: 170, lenPer: 40, mult: 0.6, speed: 380 };
function leafBladeLen() { return LEAF_BLADE.len + LEAF_BLADE.lenPer * Math.max(0, bl('leafBlade') - 1); }
// 盤根：打橡樹的怪被樹根纏住（暈）base 秒，每多一張 +per；纏過的怪隔 immune 秒才會再被纏。
// 「在打這棵樹」＝目標是它、而且在自己的攻擊距離內（遠程怪站遠遠射也算，跟卡面「打橡樹的怪」一致）；reach：樹幹邊再往外多少也算搆得到
// per 0.22：5 張纏 1.68 秒，跟原本 4 張 × 0.3（1.7 秒）一樣；照 0.3 算 5 張纏 2 秒，比纏完後的免疫（1.5 秒）還長，打橡樹的怪幾乎一直不能動
const OAK_ROOTS = { base: 0.8, per: 0.22, immune: 1.5, reach: 16, scan: 0.2 };
// 撲咬：狼離還沒咬過的新目標 reach 內就撲過去（移速 ×speed），撲到的第一口加傷
const WOLF_POUNCE = { reach: 110, speed: 3 };
// 撲倒：每咬 bites 口（每多一張少一口）把小怪撲倒、暈 time 秒
// bites 7：5 張每 3 口撲倒，跟原本 4 張（6 口起、每張少 1 口）一樣；照 6 算 5 張每 2 口撲倒一次，小怪幾乎一直躺著
const WOLF_TRIP = { bites: 7, time: 0.8 };
// 獵物：種子砸中的怪當 time 秒獵物，reach 內的狼改咬牠
const WOLF_MARK = { time: 4, reach: 200 };
// 護主：站在遠處朝德魯伊射的怪（血瞳、投手、祭司⋯射程 ≥ minRange、目標是德魯伊），德魯伊身邊 reach 內就有一隻狼撲過去咬（一隻怪只派一隻）。
// 狼原本只守家，血瞳停在 190 外一直射：點滿專心狼群輸的局一半被血瞳射死（一局吃掉 2～3 條命的血彈）
const WOLF_GUARD = { reach: 320, minRange: 140, hold: 3, color: '#ECEFF1' };
// 爪痕（卡）：狼咬過的怪留下爪痕 time 秒，每秒掉「一口」的幾成（一口 = 狼的攻擊 × 林地、節氣加成，不含撲咬、獵物的加傷）。
// 換掉「撕扯」（狼的傷害 +%，docs/balance.md 第七節不放這種卡）。狼換目標時爪痕留在前一隻身上繼續扣，跟撲咬（專咬新目標）搭
const WOLF_CLAW = { time: 3 };
// 連撲（卡）：狼一口咬死怪，立刻撲向 reach 內最近的另一隻再咬一口；那口又咬死就再撲，最多連卡上的次數。
// 換掉「群獵」（身邊狼越多越痛：要看狼站在哪，玩家管不了）。撲過去那口算新目標，撲咬的加傷照算
const WOLF_CHAIN = { reach: 90 };
const WOLF_DODGE_MARGIN = 12;
// 舔傷（天生，看得到的動作）：血量掉到 leave 以下的狼退回家（德魯伊身邊）舔傷口，每秒回 regen，回到 back 再撲回去。
// 沒有這條時第 22 波以後的狼被野豬、史萊姆一隻一隻咬死（三波死 380 隻），補一隻死一隻，第 24 波場上一隻都不剩（點滿專心狼群 4/8 全卡在第 24 波）
const WOLF_LICK = { leave: 0.3, back: 0.9, regen: 0.06, near: 40, leaf: '#C5E1A5', leafChance: 0.05 };
// 熊抱：熊拍到的怪被按在地上（暈）base 秒，每多一張 +per
// per 0.15：5 張按住 1 秒，跟原本 4 張 × 0.2 一樣
const BEAR_HUG = { base: 0.4, per: 0.15 };
// 蜂蜜：熊打倒怪時回自己最大血量的幾成（卡的 per），身上冒出幾滴蜂蜜。熊拿卡不會變耐打，靠這張撐在怪堆裡
const HONEY_DROP = '#FFB300', HONEY_DROPS = 5;
// 冬眠：熊掉到 hp 以下倒頭睡 time 秒（不動、受傷 ×taken、睡完回滿），每隻熊每 every 秒（每多一張少 everyPer）一次
// everyPer 3.75：5 張每 15 秒一次，跟原本 4 張 × 5 秒一樣；照 5 秒算每 10 秒回滿一次，熊幾乎打不死
const BEAR_SLEEP = { hp: 0.3, time: 3, taken: 0.2, every: 30, everyPer: 3.75 };
// 熊衝：熊每 every 秒（每多一張少 per）朝 min～range 外最近的怪衝過去（速度 speed、衝過頭 overshoot），
// 沿路身邊 hit 內的怪各挨一掌（熊的一掌 × mult）。不推怪：往哪推都可能推向主角。換掉「蠻力」（熊的傷害 +%、熊變大）
const BEAR_CHARGE = { every: 6, per: 1, min: 70, range: 220, speed: 480, overshoot: 30, hit: 14, mult: 1, dust: '#A1887F', dustFrames: 2 };
function bearChargeEvery() { return BEAR_CHARGE.every - blessVal('bearCharge'); }
// 藤籬（聖林）：整片橡樹林外圍（離最近的橡樹 radius 遠的那一圈）長一圈荊棘籬，每 tick 秒扎一下碰到籬笆的怪（最近那棵橡實的 share）。
// 橡樹一棵 34 格擠成一叢，樹與樹之間的東西全被樹冠蓋住，所以籬笆長在林子外緣；怪要穿過籬笆才進得了林子，首領追進來一樣挨扎。
// 會飛的碰不到。升級只加籬笆往外圍多遠（第 4 條）
const VINE_HEDGE = { radius: 46, radiusPer: 10, tick: 0.5, share: 3, width: 10, step: 6, stem: '#689F38', stemDark: '#33691E', thorn: '#EFEBE9', amp: 3, waveLen: 28, thornGap: 13, leafGap: 34, sway: 1.5 };
function hedgeRadius() { return VINE_HEDGE.radius + VINE_HEDGE.radiusPer * Math.max(0, bl('vineHedge') - 1); }
// 撕裂（狼群）：每隻狼每咬 every 口，一爪撕穿那隻怪、連牠身後一排都挨這一口（share）；升級只加撕多長。單挑首領時就是每 every 口多一口
const WOLF_REND = { every: 4, len: 70, lenPer: 20, width: 12, share: 1, time: 0.32, gap: 9, fill: '#ECEFF1', core: '#FFFFFF' };
function wolfRendLen() { return WOLF_REND.len + WOLF_REND.lenPer * Math.max(0, bl('wolfRend') - 1); }
// 蜂群（巨熊）：每隻熊每拍中 every 下，蜂巢放出一群蜜蜂圍著那隻怪叮 time 秒（每 tick 秒叮一下範圍內的怪，熊那一掌的 share）；
// 牠倒下就飛去叮旁邊最近的一隻（hop 以內），同一隻怪身上只有一群（再放就重新計時）。升級只加蜂群叮的範圍
const BEAR_BEES = { every: 3, time: 4, tick: 0.5, share: 0.25, radius: 22, radiusPer: 8, hop: 90, fly: 260, bees: 6, body: '#FFD54F', stripe: '#3E2723' };
function beeRadius() { return BEAR_BEES.radius + BEAR_BEES.radiusPer * Math.max(0, bl('bearBees') - 1); }
// 毒菇（荒野）：每 every 顆種子落地長一朵蘑菇（留 life 秒），怪一碰到就噴出孢子，傷到一圈（那顆種子的 mult 倍）。
// 種子砸在首領身上，蘑菇就長在牠腳下、馬上被踩爆；會飛的踩不到。升級只加孢子範圍
const MUSHROOM = { every: 3, life: 8, grow: 0.35, touch: 10, radius: 36, radiusPer: 10, mult: 1.5, fade: 0.6, puff: 0.55,
    cap: '#9C6B48', capDark: '#5D4037', gill: '#D7CCC8', spot: '#FFF8E1', stem: '#EFEBE9', spore: '#DCE775', sporeDark: '#827717' };
function shroomRadius() { return MUSHROOM.radius + MUSHROOM.radiusPer * Math.max(0, bl('mushroom') - 1); }
// ---------- 四派的第七種卡：林鴞（聖林）、靈狼（狼群）、擲石（巨熊）、爬藤（荒野） ----------
// 林鴞：每棵橡樹每 every 秒放出 count 隻貓頭鷹（每張多 countPer 隻），飛去啄 reach 內的怪（挑不同隻、先挑遠的；只剩一隻就都啄牠），
// 飛 fly 秒、啄一下是橡樹攻擊的 mult 倍。橡實砸樹下、飛葉割一排、藤籬圍外圈；這張是林子搆到遠處的怪
const OAK_OWL = { every: 3, count: 1, countPer: 1, reach: 240, fly: 0.4, arc: 46, back: 0.35, stagger: 0.12, mult: 1.2 };
function owlCount() { return bl('oakOwl') ? OAK_OWL.count + (bl('oakOwl') - 1) * OAK_OWL.countPer : 0; }
// 靈狼：每隻狼每咬 every 口，身上撲出 count 隻靈狼（每張多 countPer 隻），撲向那隻狼 reach 內、離得比 min 遠的怪（挑不同隻；沒有就撲咬的那隻），
// 撲 time 秒、咬一口是這一口的 mult 倍。狼一口一隻、連撲要咬死才跳、撕裂撕身後一排；這張讓狼群搆到外圍的怪
const SPIRIT_WOLF = { every: 5, count: 1, countPer: 1, reach: 180, min: 60, time: 0.3, hop: 16, fade: 0.25, mult: 1.2, tint: '#E1F5FE', strength: 0.6, alpha: 0.65, trail: 2 };
function spiritCount() { return bl('spiritWolf') ? SPIRIT_WOLF.count + (bl('spiritWolf') - 1) * SPIRIT_WOLF.countPer : 0; }
// 擲石：每隻熊每拍中 every 下，搬起 count 塊大石頭（每張多 countPer 塊）丟向 reach 內、離熊比 min 遠的怪（挑不同隻；沒有就丟拍中的那隻），
// 飛 flight 秒落地，砸傷半徑 radius 內的怪，一下是那一掌的 mult 倍。熊拍眼前、熊衝撞一路、蜂群叮一隻；這張是熊砸遠處的一堆
const BEAR_BOULDER = { every: 4, count: 1, countPer: 1, reach: 240, min: 70, flight: 0.55, arc: 70, radius: 40, mult: 1.5, stagger: 0.1, settle: 0.4 };
function boulderCount() { return bl('bearBoulder') ? BEAR_BOULDER.count + (bl('bearBoulder') - 1) * BEAR_BOULDER.countPer : 0; }
// 爬藤：每 every 顆種子落地，從落點朝 reach 內最近、這顆種子沒砸到的 count 隻怪（每張多 countPer 隻；只剩砸到的就朝砸到的）各爬出一條藤，每秒長 speed，長到那隻怪身後 over 為止，
// 碰到的怪各被抽一下（那顆種子的 mult 倍，每條藤每隻只抽一次）。刺花朝四周射、毒菇等怪踩、彈種跳一隻；這張是一條爬過去的線（單挑首領照樣爬到牠身上，第 16 條）
// every 3、mult 0.7：每 2 顆、1 倍時（damage-source 第 3～5 大波）爬藤佔荒野 22～49%，蓋過種子本身，成了這派的主角
const CREEP_VINE = { every: 3, count: 1, countPer: 1, reach: 170, over: 30, speed: 320, half: 8, mult: 0.7, hold: 0.5, fade: 0.4,
    stem: '#689F38', stemDark: '#33691E', leaf: '#9CCC65', leafDark: '#558B2F', thorn: '#EFEBE9', amp: 4, waveLen: 26, step: 6, leafGap: 20 };
function vineCount() { return bl('creepVine') ? CREEP_VINE.count + (bl('creepVine') - 1) * CREEP_VINE.countPer : 0; }
// 林鴞、靈狼、擲石挑目標：from 身邊 reach 內、離 from 比 min 遠的怪，先挑遠的、不重複；不夠就從頭再輪（只剩一隻就都打牠），一隻都沒有就打 fallback
function pickFar(from, reach, min, n, fallback) {
    const far = [], rSq = reach * reach, mSq = min * min;
    monsterGrid.forEachInRadius(from, reach, m => {
        if (!m.isAlive || m.stealthed) return;
        const d = distanceSq(m.pos, from);
        if (d <= rSq && d >= mSq) far.push({ m, d });
    });
    far.sort((a, b) => b.d - a.d);
    if (!far.length) return fallback && fallback.isAlive ? Array(n).fill(fallback) : [];
    return Array.from({ length: n }, (_, i) => far[i % far.length].m);
}
// 彈種：種子落地後彈向 reach 內最近的另一隻怪，每多一張多彈一次
const SEED_BOUNCE_REACH = 110;
// 餓狼：狼咬到血量低於這個比例的怪直接咬死（首領只有最後一階段的血會低到門檻，護甲還在時咬不穿）
const HUNGRY_WOLF = 0.25;
// 稀有「狼王」：每幾隻狼出一隻、攻擊血量倍率、叫多遠的狼跟著咬、體型
const RES_KING_EVERY = 6, RES_KING_MULT = 2, RES_KING_RADIUS = 120, RES_KING_SCALE = 1.35;
// ---- 每派補到 4 張的傳說 ----
// 雷擊木（聖林）：每 every 秒最高（一樣高取最老）的那棵橡樹引下一道雷，電光從樹上連跳 hops 下（每下 = 橡樹攻擊力 × mult）：
// 第一跳找樹旁 first 內最近的怪，之後每跳找 reach 內還沒挨過的；旁邊沒有別隻（單挑首領）就再劈同一隻，跳數不縮水
const THUNDER_OAK = { every: 6, hops: 8, first: 200, reach: 140, mult: 2, gap: 0.05, linger: 0.35, sky: 300, jag: 10, glow: '#B3E5FC', core: '#FFFFFF', canopy: 0.62 };
// 哀嚎（狼群）：一隻狼倒下時，其他狼長嚎 time 秒，出手快 rate 倍
const MOURN_HOWL = { time: 5, rate: 2, color: '#E1F5FE', glow: 34, waves: 3, wave: 0.7 };
// 圍獵（狼群）：你走了 moveMin 秒以上再停下來，全部的狼各撲向你身邊 reach 內一隻怪（一隻分一隻，狼比怪多就輪著分），撲到咬一口 × mult；cd 秒一次
const PACK_HUNT = { moveMin: 0.5, cd: 4, reach: 260, mult: 2, ring: 70 };
// 熊衛（巨熊）：你挨打時，離打你的怪最近的熊（reach 內、沒在睡）撲過去一掌拍下（熊的攻擊力 × mult、碰到 radius 內的都挨、往外震 knock）；cd 秒一次
const BEAR_GUARD = { reach: 420, cd: 3, mult: 4, radius: 40, knock: 260, time: 0.5 };
// 大熊座（巨熊）：熊每拍中 hits 下（全部的熊合計），那隻熊頭上亮起北斗七星，七顆一顆接一顆砸向熊身邊 reach 內的怪（每顆 = 熊攻擊力 × mult、炸 radius）
const URSA = { hits: 12, mult: 2.5, radius: 40, reach: 200, show: 0.55, gap: 0.13, fall: 0.28, lift: 170, scale: 1.25, star: '#FFF59D', line: '#FFF8E1' };
// 北斗七星的位置（斗柄三顆、斗口四顆，以中心為原點）與連線順序
const DIPPER = [[-62, -14], [-40, -8], [-20, -2], [0, 4], [6, 24], [34, 28], [38, 6]], DIPPER_LINES = [0, 1, 2, 3, 4, 5, 6, 3];
// 巨籽（荒野）：每丟第 every 顆種子是一顆巨大的種子：範圍 × size、傷害 × mult，飛得高一點
const GIANT_SEED = { every: 5, size: 2.2, mult: 4, arc: 1.8, shake: 4 };
// 寄生（荒野）：種子砸中的怪身上發芽（一隻一株，場上最多 max 株），grow 秒後豆莢爆開：那隻怪挨一下（種子傷害 × mult），
// 再朝 reach 內最近的另一隻射一顆種子（旁邊沒別隻就射回牠自己），那顆砸到的怪又發芽 —— 寄生在怪群裡一路傳下去，株數上限壓著總量
const SPROUT = { grow: 2.5, mult: 1.5, reach: 170, max: 12, pop: 0.35, stem: '#7CB342', leaf: '#9CCC65', pod: '#C0CA33', podDark: '#827717', seed: '#F1EAD6' };
// 風滾草（荒野）：每 every 秒從你身邊朝最近的怪滾出一團荊棘風滾草，滾 dist 遠；碾過的怪各挨一下（種子傷害 × mult）、纏住 root 秒（首領不吃纏）
const TUMBLE = { every: 7, dist: 380, speed: 230, radius: 22, mult: 5, root: 1.2, hop: 7, hopRate: 9, spin: 6, fade: 0.3, dust: '#BCAAA4' };

// ---------- 四個流派：每派幾種、幾張照 blessings.js 的 SCHOOL_KINDS / SCHOOL_SLOTS / SCHOOL_RARES。圖示名稱 = 祝福 id（icons.js） ----------
// 四大節（每波輪一個節氣）是德魯伊本來就會的，不是一個流派：只走節氣的話沒有東西在打，是陷阱。
// 節氣的卡收進聖林（德魯伊在聖林裡過節）
Object.assign(SCHOOLS, {
    grove: { name: '聖林', img: 'sacred_oak.webp', color: '#AED581' },
    pack: { name: '狼群', img: 'druid_wolf.webp', color: '#B0BEC5' },
    bear: { name: '巨熊', img: 'druid_bear.webp', color: '#BCAAA4' },
    wild: { name: '荒野', icon: 'thorns', color: '#9CCC65' },
});
function oakRootTime() { return OAK_ROOTS.base + OAK_ROOTS.per * Math.max(0, bl('oakRoots') - 1); }
function wolfTripBites() { return WOLF_TRIP.bites - Math.max(0, bl('wolfTrip') - 1); }
function bearHugTime() { return BEAR_HUG.base + BEAR_HUG.per * Math.max(0, bl('bearHug') - 1); }
function bearSleepEvery() { return BEAR_SLEEP.every - BEAR_SLEEP.everyPer * Math.max(0, bl('bearSleep') - 1); }
// ---- 巨熊補到 14 種：傷害都是那隻熊攻擊力（含離林地的衰減）的倍數 ----
// 滾木：每隻熊每 every 秒朝最近的怪推出 steps 根圓木（扇形錯開 spread），滾 len 遠、碰到的怪各挨 mult 倍、往外推 knock
const BEAR_LOG = { every: 8, steps: [1, 2, 3, 4, 5, 6], len: 240, speed: 230, half: 18, r: 9, mult: 1.5, knock: 140, spread: 0.35, find: 220 };
// 咬住：熊每拍中 every 下（全部的熊一起數；那一掌打死了就留給下一掌）咬住那隻怪不放，每 gap 秒咬一口，共 steps 口（各 mult 倍）
const BEAR_MAUL = { every: 5, steps: [2, 3, 4, 5, 6, 7], gap: 0.3, mult: 0.6 };
// 磨爪：每隻熊每 every 秒磨一次爪，接下來 steps 掌傷害 mult 倍
const BEAR_WHET = { every: 10, steps: [2, 3, 4, 5, 6, 7], mult: 2 };
// 泥浴：每隻熊每 every 秒打個滾裹上泥巴，steps 秒內受傷 ×taken
const BEAR_MUD = { every: 12, steps: [2, 3, 4, 5, 6, 7], taken: 0.5 };
// 同心：化身時你每拍一下，每隻熊也拍身邊 r 內整圈（熊攻擊的 per 倍，每張多 perStep）
const BEAR_ECHO = { r: 44, per: 1, perStep: 0.5 };
function echoPer() { return BEAR_ECHO.per + BEAR_ECHO.perStep * Math.max(0, bl('bearEcho') - 1); }
// 掌印：種子砸中的怪留下熊掌印 time 秒；熊拍到有掌印的怪時炸開，r 內的怪各挨那一掌的 per 倍（每張多 perStep）
const PAW_MARK = { time: 6, r: 42, per: 1, perStep: 0.5 };
function pawPer() { return PAW_MARK.per + PAW_MARK.perStep * Math.max(0, bl('pawMark') - 1); }
// 撈魚：每 every 秒一隻熊撈起一條魚甩到你身邊 near 遠的地方（飛 flight 秒），撿起來回 steps 的血；魚在地上留 life 秒
const BEAR_SALMON = { every: 10, steps: [0.03, 0.05, 0.07, 0.09, 0.11, 0.13], near: 60, flight: 0.6, arc: 60, life: 12, pick: 24 };
// ---- 聖林補到 14 種：傷害都是那棵橡樹攻擊力（落橡、樹人用的那個）的倍數 ----
// 掃枝：每棵橡樹每 every 秒掄起樹枝掃一圈，r 內的怪挨 per 倍（每張多 perStep）、往外推 knock
const OAK_SWING = { every: 5, r: 58, per: 0.8, perStep: 0.4, knock: 220, time: 0.35 };
function swingPer() { return OAK_SWING.per + OAK_SWING.perStep * Math.max(0, bl('oakSwing') - 1); }
// 枯枝：橡樹每挨一下就掉 steps 根枯枝（第一根砸打它的那隻，其餘砸樹下 reach 內其他怪），每根砸 r 內 mult 倍。
// 怪多半追著你跑，橡樹一波只挨十來下，每幾下才掉一次的話一局看不到幾根
const DEADWOOD = { steps: [1, 2, 3, 4, 5, 6], reach: 90, r: 26, mult: 1.5, fall: 0.3 };
// 松鼠：每棵橡樹每 every 秒跳出一隻松鼠，在怪頭上連跳 steps 下（每下跳到 reach 內最近、上一下沒咬的怪，飛 hop 秒），每下咬 mult 倍
const SQUIRREL = { every: 8, steps: [3, 4, 5, 6, 7, 8], reach: 110, find: 200, hop: 0.2, arc: 22, mult: 0.6 };
// 鍬形蟲：每棵橡樹每 every 秒爬出 steps 隻鍬形蟲，朝 find 內的怪爬（speed），夾住 latch 秒、每 tick 秒夾一下 mult 倍
const STAG_BEETLE = { every: 8, steps: [1, 2, 3, 4, 5, 6], find: 200, speed: 120, latch: 4, tick: 0.5, mult: 0.35 };
// 林風：你站在橡樹旁（OAK_HEAL_RADIUS 內）時每 every 秒颳一陣林風，steps 內的怪挨最近那棵橡樹的 mult 倍、往外推 knock
const FOREST_WIND = { every: 4, steps: [70, 80, 90, 100, 110, 120], mult: 1, knock: 320 };
// 樹苗：每 every 秒你腳邊長出一棵樹苗（不佔林地），撐 steps 秒
const SAPLING = { every: 12, steps: [6, 8, 10, 12, 14, 16], offset: 18, blink: 2 };
// 林光：你站在橡樹旁時，種子落地 delay 秒後那裡照下一道陽光，r 內的怪挨最近那棵橡樹的 per 倍（每張多 perStep）
const FOREST_LIGHT = { delay: 0.12, r: 30, per: 0.6, perStep: 0.3, time: 0.4 };
function lightPer() { return FOREST_LIGHT.per + FOREST_LIGHT.perStep * Math.max(0, bl('forestLight') - 1); }
// 根脈（稀有）：每棵橡樹跟 reach 內最近的 links 棵連一條地下根，碰到根的怪每 tick 秒挨 mult 倍（兩棵裡攻擊高的那棵）
const ROOT_WEB = { reach: 220, links: 2, tick: 0.5, width: 8, mult: 0.5, refresh: 0.5 };
// 紮根（稀有）：你站定 still 秒就紮根成一棵第 3 階的橡樹（落橡、飛葉、林鴞、掃枝、松鼠、鍬形蟲都從你身上出），一走動就拔根
const ROOTED = { still: 1.2, crown: 0.55 };
// ---- 野性補到 14 種：傷害都是種子傷害（seedDamage）的倍數，纏住跟種子同一套（首領不吃） ----
// 蒲公英：你每走 walk 的路，腳邊冒出一朵蒲公英，吹出 steps 團絨毛飄向 reach 內最近的怪，各砸 mult 倍、纏住 root 秒
const DANDELION = { walk: 150, steps: [2, 3, 4, 5, 6, 7], reach: 220, mult: 0.8, root: 0.6, flight: 0.7, maxStep: 50 };
// 種雨：每 every 秒，天上落下 steps 顆種子砸你身邊（種子射程內）隨機的怪，跟丟出去的種子一樣
const SEED_RAIN = { every: 8, steps: [2, 3, 4, 5, 6, 7], lift: 260, gap: 0.08, retry: 0.5 };
// 常春藤：種子砸中的怪身上爬滿常春藤，steps 秒內每跳 tick 倍（再砸中重新計時，不疊）
const IVY = { steps: [2, 3, 4, 5, 6, 7], tick: 0.2 };
// 向日葵：你站著不動 still 秒，腳邊長出一朵向日葵，每 every 秒朝 reach 內最近的怪射 steps 顆瓜子（各 mult 倍）；你一走開就謝
const SUNFLOWER = { still: 1, every: 1.2, steps: [1, 2, 3, 4, 5, 6], reach: 260, mult: 0.7, side: 24, flight: 0.3, gap: 0.08, grow: 0.3 };
// 護身藤：你挨打時，腳下竄出 steps 條藤，先抽打你的那隻、再抽 reach 內最近的幾隻，各 mult 倍、纏住 root 秒
const SNARE_GUARD = { steps: [1, 2, 3, 4, 5, 6], reach: 170, mult: 1.2, root: 1 };
// 荊鞭：每丟第 every 次種子，同時朝最近的怪甩出一條荊棘鞭（長 len、寬 width），鞭到的怪都挨 per 倍（每張多 perStep）
const THORN_WHIP = { every: 4, len: 210, width: 14, per: 1, perStep: 0.5, time: 0.32 };
function whipPer() { return THORN_WHIP.per + THORN_WHIP.perStep * Math.max(0, bl('thornWhip') - 1); }
// 根矛：同一隻怪每挨 every 顆種子，地下竄出一根根矛刺牠（per 倍，每張多 perStep）
const ROOT_SPIKE = { every: 3, per: 1.5, perStep: 0.6, time: 0.45 };
function spikePer() { return ROOT_SPIKE.per + ROOT_SPIKE.perStep * Math.max(0, bl('rootSpike') - 1); }
// 刺環（稀有）：count 顆荊棘刺球繞著你轉（半徑 r、每秒 spin 弧度），碰到的怪挨 mult 倍、纏住 root 秒；同一隻怪 again 秒才會再被刺
const BURR_RING = { count: 6, r: 66, squash: 0.8, spin: 2.4, hit: 9, mult: 0.8, root: 0.6, again: 0.5 };
// 根海（稀有）：每 every 秒，畫面上每一隻怪腳下都竄出樹根，各挨 mult 倍、纏住 root 秒
const ROOT_SEA = { every: 14, mult: 1.5, root: 2, time: 0.6, retry: 1 };
// ---- 狼群補到 14 種：傷害都是那隻狼這一口（含林地衰減、篝火）的倍數 ----
// 反咬：狼挨打時反咬打牠的怪一口（per 倍，每張多 perStep）；同一隻狼每 cd 秒最多一次
const WOLF_RETORT = { per: 1, perStep: 0.5, cd: 0.8 };
function retortPer() { return WOLF_RETORT.per + WOLF_RETORT.perStep * Math.max(0, bl('wolfRetort') - 1); }
// 拖行：狼每咬 every 口（全部的狼一起數），叼住那隻怪往外（離開你的方向）甩 knock，time 秒後落地撞到 r 內的怪各挨 per 倍（每張多 perStep）
const WOLF_DRAG = { every: 6, knock: 380, time: 0.3, r: 34, per: 1, perStep: 0.5 };
function dragPer() { return WOLF_DRAG.per + WOLF_DRAG.perStep * Math.max(0, bl('wolfDrag') - 1); }
// 相依：受傷的狼退回你身邊舔傷時，也舔你一下，回 steps 的血
const WOLF_TEND = { steps: [0.02, 0.03, 0.04, 0.05, 0.06, 0.07] };
// 伏擊：每隻狼每 every 秒伏進草裡 hide 秒，再從那隻怪背後（離你遠的那一側）撲出來連咬 steps 口
const WOLF_AMBUSH = { every: 10, hide: 0.7, steps: [2, 3, 4, 5, 6, 7], gap: 0.12, behind: 14, reach: 220 };
// 碎甲：狼每咬 every 口（全部的狼一起數）咬碎那隻怪的甲，steps 秒內牠挨的每一下 ×mult
const WOLF_JAW = { every: 4, steps: [3, 4, 5, 6, 7, 8], mult: 1.5 };
// 守望：你挨打時，reach 內最近的狼撲到你身前替你擋下那一下；每 steps 秒一次
const WOLF_SENTINEL = { steps: [10, 9, 8, 7, 6, 5], reach: 260 };
// 銜種：狼每咬 every 口（全部的狼一起數）吐出 steps 顆荊棘種子，砸向那隻狼 reach 內的怪（跟你丟的種子一樣）
const WOLF_SEED = { every: 5, steps: [1, 2, 3, 4, 5, 6], reach: 120 };
// 狼潮（稀有）：每 every 秒 count 隻野狼從畫面一側奔過另一側（以你為中心、寬 band 的一條帶子，速度 speed），
// 碰到的怪各挨一口（狼的攻擊力 × mult，最強那隻狼）
const WOLF_TIDE = { every: 18, count: 9, band: 170, speed: 520, span: 560, r: 16, mult: 1.5 };
// 影狼（稀有）：每隻狼身後跟一隻影狼，狼咬一口，影狼 delay 秒後也咬同一隻（mult 倍）
const WOLF_SHADE = { mult: 0.6, delay: 0.12, back: 14, tint: '#263238', alpha: 0.6 };
// 巨熊（稀有）：長到第 3 階的熊體型 ×scale，拍一下打身邊 r 內整圈（熊攻擊的 mult 倍）
const BEAR_GIANT = { scale: 1.3, r: 56, mult: 1 };
// 荊甲（稀有）：打熊的怪被荊棘扎回，挨熊挨的那一下的 mult 倍
const BEAR_THORNS = { mult: 1 };
Object.assign(BLESSINGS, {
    // 稀有（只從寶棺出）；achvIcon：卡上的圖借成就裡的那張
    forestAwaken: { school: 'grove', name: '森林覺醒', rare: true, max: 1, achvIcon: 'druid_res_grove', desc: () => '第 3 階的橡樹拔根成為樹人，會走過去打' },
    wolfKing: { school: 'pack', name: '狼王', rare: true, max: 1, achvIcon: 'druid_res_pack', desc: () => `每 ${RES_KING_EVERY} 隻狼出一隻狼王（大一號、攻擊和血量${timesText(RES_KING_MULT)}）：狼王咬誰，身邊的狼都跟著咬` },
    bearHide: { school: 'bear', name: '熊皮', rare: true, max: 1, achvIcon: 'druid_res_bear', desc: () => '熊會嘲諷身邊的怪' },
    thornLand: { school: 'wild', name: '荊棘之地', rare: true, max: 1, achvIcon: 'druid_res_wild', desc: () => '種子落地留下一片荊棘，持續刺傷' },
    bearGiant: { school: 'bear', name: '巨熊', rare: true, max: 1, desc: () => '長到第 3 階的熊變成巨熊，一掌拍身邊整圈' },
    burrRing: { school: 'wild', name: '刺環', rare: true, max: 1, desc: () => '身邊繞著一圈荊棘刺球，碰到的怪被刺、被纏住' },
    rootSea: { school: 'wild', name: '根海', rare: true, max: 1, desc: () => `每${secText(ROOT_SEA.every)}畫面上每一隻怪腳下竄出樹根纏住牠` },
    wolfTide: { school: 'pack', name: '狼潮', rare: true, max: 1, desc: () => `每${secText(WOLF_TIDE.every)}一大群野狼奔過戰場，沿路咬過每一隻怪` },
    wolfShade: { school: 'pack', name: '影狼', rare: true, max: 1, desc: () => '每隻狼身後跟一隻影狼，狼咬一口牠也咬一口' },
    rootWeb: { school: 'grove', name: '根脈', rare: true, max: 1, desc: () => '相鄰的橡樹地下連起樹根，碰到根的怪持續挨扎' },
    rootedSage: { school: 'grove', name: '紮根', rare: true, max: 1, desc: () => '你站著不動就紮根成樹，橡樹的招你也會' },
    bearThorns: { school: 'bear', name: '荊甲', rare: true, max: 1, desc: () => '熊身上長滿荊棘，打熊的怪被扎回一樣痛' },
    dandelion: { school: 'wild', name: '蒲公英', max: 6, steps: DANDELION.steps, desc: () => bl('dandelion') ? `多吹 ${stepUp('dandelion')} 團絨毛` : `你每走一段路，蒲公英吹出 ${DANDELION.steps[0]} 團絨毛纏住怪`,
        totalDesc: () => `你每走一段路，蒲公英吹出 ${blessVal('dandelion')} 團絨毛纏住怪` },
    seedRain: { school: 'wild', name: '種雨', max: 6, steps: SEED_RAIN.steps, desc: () => bl('seedRain') ? `多落 ${stepUp('seedRain')} 顆` : `每${secText(SEED_RAIN.every)}天上落下 ${SEED_RAIN.steps[0]} 顆種子砸身邊的怪`,
        totalDesc: () => `每${secText(SEED_RAIN.every)}天上落下 ${blessVal('seedRain')} 顆種子砸身邊的怪` },
    ivy: { school: 'wild', name: '常春藤', max: 6, steps: IVY.steps, desc: () => bl('ivy') ? `多爬${secText(stepUp('ivy'))}` : `種子砸中的怪爬滿常春藤，${secText(IVY.steps[0]).trim()}內一直掉血`,
        totalDesc: () => `種子砸中的怪爬滿常春藤，${secText(blessVal('ivy')).trim()}內一直掉血` },
    sunflower: { school: 'wild', name: '向日葵', max: 6, steps: SUNFLOWER.steps, desc: () => bl('sunflower') ? `每次多射 ${stepUp('sunflower')} 顆瓜子` : '站著不動時腳邊長出向日葵，朝怪射瓜子',
        totalDesc: () => `站著不動時腳邊長出向日葵，每次射 ${blessVal('sunflower')} 顆瓜子` },
    snareGuard: { school: 'wild', name: '護身藤', max: 6, steps: SNARE_GUARD.steps, desc: () => bl('snareGuard') ? `多 ${stepUp('snareGuard')} 條藤` : '你挨打時，腳下竄出藤蔓抽打你的怪',
        totalDesc: () => `你挨打時，腳下竄出 ${blessVal('snareGuard')} 條藤抽向身邊的怪` },
    thornWhip: { school: 'wild', name: '荊鞭', max: 6, per: THORN_WHIP.perStep, desc: () => bl('thornWhip') ? '鞭得更痛' : `每丟 ${THORN_WHIP.every} 次種子，朝怪甩出一條荊棘鞭`,
        totalDesc: () => `每丟 ${THORN_WHIP.every} 次種子，朝怪甩出一條荊棘鞭` },
    rootSpike: { school: 'wild', name: '根矛', max: 6, per: ROOT_SPIKE.perStep, desc: () => bl('rootSpike') ? '根矛刺得更痛' : `同一隻怪每挨 ${ROOT_SPIKE.every} 顆種子，地下竄出根矛刺牠`,
        totalDesc: () => `同一隻怪每挨 ${ROOT_SPIKE.every} 顆種子，地下竄出根矛刺牠` },
    wolfRetort: { school: 'pack', name: '反咬', max: 6, per: WOLF_RETORT.perStep, desc: () => bl('wolfRetort') ? '反咬得更痛' : '狼挨打時，馬上反咬打牠的怪一口',
        totalDesc: () => '狼挨打時，馬上反咬打牠的怪一口' },
    wolfDrag: { school: 'pack', name: '拖行', max: 6, per: WOLF_DRAG.perStep, desc: () => bl('wolfDrag') ? '甩出去撞得更痛' : `狼每咬 ${WOLF_DRAG.every} 口，叼起那隻怪甩出去撞別的怪`,
        totalDesc: () => `狼每咬 ${WOLF_DRAG.every} 口，叼起那隻怪甩出去撞別的怪` },
    wolfTend: { school: 'pack', name: '相依', max: 6, steps: WOLF_TEND.steps, desc: () => bl('wolfTend') ? `多回 ${pct(stepUp('wolfTend'))} 血` : `受傷的狼回來舔傷時也舔你，回 ${pct(WOLF_TEND.steps[0])} 血`,
        totalDesc: () => `受傷的狼回來舔傷時也舔你，回 ${pct(blessVal('wolfTend'))} 血` },
    wolfAmbush: { school: 'pack', name: '伏擊', max: 6, steps: WOLF_AMBUSH.steps, desc: () => bl('wolfAmbush') ? `多咬 ${stepUp('wolfAmbush')} 口` : `狼每${secText(WOLF_AMBUSH.every)}伏進草裡，從怪背後撲出連咬 ${WOLF_AMBUSH.steps[0]} 口`,
        totalDesc: () => `狼每${secText(WOLF_AMBUSH.every)}伏進草裡，從怪背後撲出連咬 ${blessVal('wolfAmbush')} 口` },
    wolfJaw: { school: 'pack', name: '碎甲', max: 6, steps: WOLF_JAW.steps, desc: () => bl('wolfJaw') ? `碎甲多${secText(stepUp('wolfJaw'))}` : `狼每咬 ${WOLF_JAW.every} 口咬碎怪的甲，${secText(WOLF_JAW.steps[0]).trim()}內牠挨打更痛`,
        totalDesc: () => `狼每咬 ${WOLF_JAW.every} 口咬碎怪的甲，${secText(blessVal('wolfJaw')).trim()}內牠挨打更痛` },
    wolfSentinel: { school: 'pack', name: '守望', max: 6, steps: WOLF_SENTINEL.steps, desc: () => bl('wolfSentinel') ? `間隔少${secText(-stepUp('wolfSentinel'))}` : `你挨打時，最近的狼撲過來替你擋一下（每${secText(WOLF_SENTINEL.steps[0])}）`,
        totalDesc: () => `你挨打時，最近的狼撲過來替你擋一下（每${secText(blessVal('wolfSentinel'))}）` },
    wolfSeed: { school: 'pack', name: '銜種', max: 6, steps: WOLF_SEED.steps, desc: () => bl('wolfSeed') ? `多吐 ${stepUp('wolfSeed')} 顆` : `狼每咬 ${WOLF_SEED.every} 口，吐出 ${WOLF_SEED.steps[0]} 顆荊棘種子砸向身邊的怪`,
        totalDesc: () => `狼每咬 ${WOLF_SEED.every} 口，吐出 ${blessVal('wolfSeed')} 顆荊棘種子砸向身邊的怪` },
    oakSwing: { school: 'grove', name: '掃枝', max: 6, per: OAK_SWING.perStep, desc: () => bl('oakSwing') ? '掃得更痛' : `橡樹每${secText(OAK_SWING.every)}掄起樹枝，掃開樹下一圈怪`,
        totalDesc: () => `橡樹每${secText(OAK_SWING.every)}掄起樹枝，掃開樹下一圈怪` },
    deadwood: { school: 'grove', name: '枯枝', max: 6, steps: DEADWOOD.steps, desc: () => bl('deadwood') ? `多掉 ${stepUp('deadwood')} 根` : '橡樹挨打時，掉下枯枝砸打它的怪',
        totalDesc: () => `橡樹挨打時，掉下 ${blessVal('deadwood')} 根枯枝砸樹下的怪` },
    squirrel: { school: 'grove', name: '松鼠', max: 6, steps: SQUIRREL.steps, desc: () => bl('squirrel') ? `多跳 ${stepUp('squirrel')} 下` : `橡樹每${secText(SQUIRREL.every)}跳出一隻松鼠，在怪頭上連跳 ${SQUIRREL.steps[0]} 下`,
        totalDesc: () => `橡樹每${secText(SQUIRREL.every)}跳出一隻松鼠，在怪頭上連跳 ${blessVal('squirrel')} 下` },
    stagBeetle: { school: 'grove', name: '鍬形蟲', max: 6, steps: STAG_BEETLE.steps, desc: () => bl('stagBeetle') ? `多爬出 ${stepUp('stagBeetle')} 隻` : `橡樹每${secText(STAG_BEETLE.every)}爬出 ${STAG_BEETLE.steps[0]} 隻鍬形蟲，夾住怪不放`,
        totalDesc: () => `橡樹每${secText(STAG_BEETLE.every)}爬出 ${blessVal('stagBeetle')} 隻鍬形蟲，夾住怪不放` },
    forestWind: { school: 'grove', name: '林風', max: 6, steps: FOREST_WIND.steps, desc: () => bl('forestWind') ? '林風吹得更遠' : `站在橡樹旁時，每${secText(FOREST_WIND.every)}颳起林風吹開身邊的怪`,
        totalDesc: () => `站在橡樹旁時，每${secText(FOREST_WIND.every)}颳起林風吹開身邊的怪` },
    sapling: { school: 'grove', name: '樹苗', max: 6, steps: SAPLING.steps, desc: () => bl('sapling') ? `樹苗多撐${secText(stepUp('sapling'))}` : `每${secText(SAPLING.every)}你腳邊長出一棵樹苗，撐${secText(SAPLING.steps[0])}`,
        totalDesc: () => `每${secText(SAPLING.every)}你腳邊長出一棵樹苗，撐${secText(blessVal('sapling'))}` },
    forestLight: { school: 'grove', name: '林光', max: 6, per: FOREST_LIGHT.perStep, desc: () => bl('forestLight') ? '陽光照得更痛' : '站在橡樹旁時，種子落地處照下一道陽光',
        totalDesc: () => '站在橡樹旁時，種子落地處照下一道陽光' },
    oakAcorn: { school: 'grove', name: '落橡', max: 6, per: 1, desc: b => `每棵橡樹每次多掉 ${b.per} 顆橡實`,
        totalDesc: () => `橡樹朝樹下的怪掉 ${acornCount()} 顆橡實` },
    oakRoots: { school: 'grove', name: '盤根', max: 6, per: OAK_ROOTS.per, desc: () => bl('oakRoots') ? '纏得更久' : '打橡樹的怪被樹根纏住，不能動、不能打',
        totalDesc: () => '打橡樹的怪被樹根纏住，不能動、不能打' },
    // 樹皮：沒有它時林子在第 20 波後被砍光、四百血的德魯伊被打死（點滿專心聖林 2/8）
    // 每張 7%，第 6 張只補到 -39%：照 7% 加的話站在林子裡受傷少四成多，林子變成躲著不會死的地方
    barkGuard: { school: 'grove', name: '樹皮', max: 6, per: 0.07, steps: [0.07, 0.14, 0.21, 0.28, 0.35, 0.39], desc: () => bl('barkGuard') ? `站在橡樹旁受傷再 -${pct(stepUp('barkGuard'))}` : `站在橡樹旁時樹皮護住你，受傷 -${pct(stepUp('barkGuard'))}`,
        totalDesc: () => `站在橡樹旁受傷 -${pct(blessVal('barkGuard'))}` },
    // 每張每秒 0.8%，第 6 張只補到 4.4%：照 0.8% 加的話林子裡每秒回快 5%，站著不動幾乎打不死
    oakHeal: { school: 'grove', name: '樹蔭', max: 6, per: 0.008, steps: [0.008, 0.016, 0.024, 0.032, 0.04, 0.044], desc: () => `橡樹自己、橡樹身邊的你與野獸每 ${OAK_HEAL_TEXT_EVERY} 秒回 ${pct(stepUp('oakHeal') * OAK_HEAL_TEXT_EVERY)} 血`,
        totalDesc: () => `橡樹自己、橡樹身邊的你與野獸每 ${OAK_HEAL_TEXT_EVERY} 秒回 ${pct(blessVal('oakHeal') * OAK_HEAL_TEXT_EVERY)} 血` },
    leafBlade: { school: 'grove', name: '飛葉', max: 6, per: LEAF_BLADE.lenPer, desc: () => bl('leafBlade') ? '飛葉飛得更遠' : `每棵橡樹每 ${LEAF_BLADE.every} 秒甩出飛葉，割穿一整排怪`,
        totalDesc: () => `每棵橡樹每 ${LEAF_BLADE.every} 秒甩出飛葉，割穿一整排怪` },
    // 藤籬：林子不只是站的地方，外圍圍一圈荊棘籬笆 —— 怪要穿過籬笆才追得到站在林子裡的你；林子種得越大，籬笆圍得越長
    vineHedge: { school: 'grove', name: '藤籬', max: 6, per: VINE_HEDGE.radiusPer, desc: b => bl('vineHedge') ? `籬笆往外圍 +${b.per}` : '橡樹林外圍長出一圈荊棘籬，扎穿過的怪',
        totalDesc: () => `橡樹林外圍 ${hedgeRadius()} 長一圈荊棘籬，扎穿過的怪` },
    // 林鴞：橡樹只打得到樹冠底下，林子裡飛出貓頭鷹去啄外面的怪 —— 樹越多、飛出去的越多
    oakOwl: { school: 'grove', name: '林鴞', max: 6, per: OAK_OWL.countPer, desc: b => bl('oakOwl') ? `每棵樹多飛出 ${b.per} 隻` : `每棵橡樹每 ${OAK_OWL.every} 秒飛出一隻貓頭鷹，去啄遠處的怪`,
        totalDesc: () => `每棵橡樹每 ${OAK_OWL.every} 秒飛出 ${owlCount()} 隻貓頭鷹，去啄遠處的怪` },
    wolfChain: { school: 'pack', name: '連撲', max: 6, per: 1, desc: b => bl('wolfChain') ? `連撲多連 ${b.per} 次` : `狼咬死怪時立刻撲向旁邊一隻再咬一口（最多連 ${b.per} 次）`,
        totalDesc: () => `狼咬死怪時立刻撲向旁邊一隻再咬一口（最多連 ${bl('wolfChain')} 次）` },
    wolfPounce: { school: 'pack', name: '撲咬', max: 6, per: 0.5, desc: b => bl('wolfPounce') ? `撲到的第一口傷害再 +${pct(b.per)}` : `狼撲向附近還沒咬過的怪，第一口傷害 +${pct(b.per)}`,
        totalDesc: () => `狼撲向新目標，第一口傷害 +${pct(blessVal('wolfPounce'))}` },
    wolfClaw: { school: 'pack', name: '爪痕', max: 6, per: 0.5, desc: b => bl('wolfClaw') ? `爪痕每秒多掉一口的 ${pct(b.per)}` : `狼咬過的怪留下爪痕，${WOLF_CLAW.time} 秒內每秒掉一口的 ${pct(b.per)}`,
        totalDesc: () => `狼咬過的怪留下爪痕，${WOLF_CLAW.time} 秒內每秒掉一口的 ${pct(blessVal('wolfClaw'))}` },
    wolfTrip: { school: 'pack', name: '撲倒', max: 6, per: 1, desc: () => bl('wolfTrip') ? '撲倒要咬的口數少 1 口' : `狼每咬 ${WOLF_TRIP.bites} 口把怪撲倒在地`,
        totalDesc: () => `狼每咬 ${wolfTripBites()} 口把怪撲倒在地` },
    wolfMark: { school: 'pack', name: '獵物', max: 6, per: 0.2, desc: b => bl('wolfMark') ? `狼咬獵物的傷害再 +${pct(b.per)}` : `種子砸中的怪當 ${WOLF_MARK.time} 秒獵物：身邊的狼改咬牠，傷害 +${pct(b.per)}`,
        totalDesc: () => `種子砸中的怪當 ${WOLF_MARK.time} 秒獵物，狼咬牠傷害 +${pct(blessVal('wolfMark'))}` },
    // 撕裂：狼群從「一口一隻」多了「一爪一排」—— 狼越多、咬得越快（狼王帶著一起咬），撕開的線越多
    wolfRend: { school: 'pack', name: '撕裂', max: 6, per: WOLF_REND.lenPer, desc: () => bl('wolfRend') ? '撕得更長' : `狼每咬 ${WOLF_REND.every} 口一爪撕穿那隻怪，傷到牠身後一排`,
        totalDesc: () => `狼每咬 ${WOLF_REND.every} 口一爪撕穿那隻怪，傷到牠身後一排` },
    // 靈狼：狼咬一隻是一隻，外圍的怪要等狼走過去 —— 咬幾口就撲出一隻靈狼去咬外面的
    spiritWolf: { school: 'pack', name: '靈狼', max: 6, per: SPIRIT_WOLF.countPer, desc: b => bl('spiritWolf') ? `多撲出 ${b.per} 隻靈狼` : `狼每咬 ${SPIRIT_WOLF.every} 口，身上撲出一隻靈狼去咬遠一點的怪`,
        totalDesc: () => `狼每咬 ${SPIRIT_WOLF.every} 口，撲出 ${spiritCount()} 隻靈狼去咬遠一點的怪` },
    bearSwipe: { school: 'bear', name: '熊爪橫掃', max: 6, per: 0.3, desc: () => bl('bearSwipe') ? '波及的怪挨得更痛' : '熊的拍擊波及目標身邊的怪',
        totalDesc: () => '熊的拍擊波及目標身邊的怪' },
    // 第 2～5 張每張快 1 秒，第 6 張只快 0.5 秒（每 1.5 秒）：照 1 秒加的話熊每秒衝一次，一直在衝、沒在拍
    bearCharge: { school: 'bear', name: '熊衝', max: 6, per: BEAR_CHARGE.per, steps: [0, 1, 2, 3, 4, 4.5], desc: () => bl('bearCharge') ? `熊衝的間隔少${secText(stepUp('bearCharge'))}` : `熊每${secText(BEAR_CHARGE.every)}朝遠處的怪衝過去，沿路撞到的怪都挨一掌`,
        totalDesc: () => `熊每${secText(bearChargeEvery())}朝遠處的怪衝過去，沿路撞到的怪都挨一掌` },
    // 蜂蜜：換掉「碎甲」（只削首領護甲的卡）
    // 每張 8%：5 張 40%，跟原本 4 張 × 10% 一樣
    bearHoney: { school: 'bear', name: '蜂蜜', max: 6, per: 0.08, desc: b => `熊打倒怪時回 ${pct(b.per)} 血` },
    bearHug: { school: 'bear', name: '熊抱', max: 6, per: BEAR_HUG.per, desc: () => bl('bearHug') ? '按得更久' : '熊拍到的怪被按在地上一下',
        totalDesc: () => '熊拍到的怪被按在地上一下' },
    bearSleep: { school: 'bear', name: '冬眠', max: 6, per: BEAR_SLEEP.everyPer, desc: () => bl('bearSleep') ? '冬眠更頻繁'
        : `熊剩 ${pct(BEAR_SLEEP.hp)} 血時睡一覺，醒來回滿（每 ${BEAR_SLEEP.every} 秒一次）`,
        totalDesc: () => `熊掉到 ${pct(BEAR_SLEEP.hp)} 血時睡${secText(BEAR_SLEEP.time)}，醒來回滿` },
    // 蜂群：熊不只拍眼前那隻 —— 拍過的怪被蜂群追著叮，叮死了蜂群自己找下一隻；熊抱按住的怪站著挨叮
    bearBees: { school: 'bear', name: '蜂群', max: 6, per: BEAR_BEES.radiusPer, desc: () => bl('bearBees') ? '蜂群叮的範圍再大一圈' : `熊每拍中 ${BEAR_BEES.every} 下，放出一群蜜蜂圍著那隻怪叮`,
        totalDesc: () => `熊每拍中 ${BEAR_BEES.every} 下，放出一群蜜蜂圍著那隻怪叮` },
    // 擲石：熊只拍得到眼前那隻，遠處那堆要等牠衝過去 —— 拍幾下就搬石頭砸過去
    bearBoulder: { school: 'bear', name: '擲石', max: 6, per: BEAR_BOULDER.countPer, desc: b => bl('bearBoulder') ? `多丟 ${b.per} 塊石頭` : `熊每拍中 ${BEAR_BOULDER.every} 下，搬起大石頭砸向遠處的怪`,
        totalDesc: () => `熊每拍中 ${BEAR_BOULDER.every} 下，搬起 ${boulderCount()} 塊大石頭砸向遠處的怪` },
    bearLog: { school: 'bear', name: '滾木', max: 6, steps: BEAR_LOG.steps, desc: () => bl('bearLog') ? `多推 ${stepUp('bearLog')} 根` : `熊每${secText(BEAR_LOG.every)}推出 ${BEAR_LOG.steps[0]} 根圓木滾向怪群`,
        totalDesc: () => `熊每${secText(BEAR_LOG.every)}推出 ${blessVal('bearLog')} 根圓木滾向怪群` },
    bearMaul: { school: 'bear', name: '咬住', max: 6, steps: BEAR_MAUL.steps, desc: () => bl('bearMaul') ? `多咬 ${stepUp('bearMaul')} 口` : `熊每拍中 ${BEAR_MAUL.every} 下咬住那隻怪，連咬 ${BEAR_MAUL.steps[0]} 口`,
        totalDesc: () => `熊每拍中 ${BEAR_MAUL.every} 下咬住那隻怪，連咬 ${blessVal('bearMaul')} 口` },
    bearWhet: { school: 'bear', name: '磨爪', max: 6, steps: BEAR_WHET.steps, desc: () => bl('bearWhet') ? `多 ${stepUp('bearWhet')} 掌` : `熊每${secText(BEAR_WHET.every)}磨一次爪，接下來 ${BEAR_WHET.steps[0]} 掌傷害${timesText(BEAR_WHET.mult)}`,
        totalDesc: () => `熊每${secText(BEAR_WHET.every)}磨一次爪，接下來 ${blessVal('bearWhet')} 掌傷害${timesText(BEAR_WHET.mult)}` },
    bearMud: { school: 'bear', name: '泥浴', max: 6, steps: BEAR_MUD.steps, desc: () => bl('bearMud') ? `多裹${secText(stepUp('bearMud'))}` : `熊每${secText(BEAR_MUD.every)}打滾裹上泥巴，${secText(BEAR_MUD.steps[0]).trim()}內受傷減半`,
        totalDesc: () => `熊每${secText(BEAR_MUD.every)}打滾裹上泥巴，${secText(blessVal('bearMud')).trim()}內受傷減半` },
    bearEcho: { school: 'bear', name: '同心', max: 6, per: BEAR_ECHO.perStep, desc: () => bl('bearEcho') ? '熊拍得更痛' : '化身時你拍一下，每隻熊也跟著拍身邊一圈',
        totalDesc: () => '化身時你拍一下，每隻熊也跟著拍身邊一圈' },
    pawMark: { school: 'bear', name: '掌印', max: 6, per: PAW_MARK.perStep, desc: () => bl('pawMark') ? '炸得更痛' : '種子砸中的怪留下熊掌印，熊拍到就炸開',
        totalDesc: () => '種子砸中的怪留下熊掌印，熊拍到就炸開' },
    bearSalmon: { school: 'bear', name: '撈魚', max: 6, steps: BEAR_SALMON.steps, desc: () => bl('bearSalmon') ? `魚多回 ${pct(stepUp('bearSalmon'))} 血` : `熊每${secText(BEAR_SALMON.every)}撈一條魚甩到你身邊，撿起來回 ${pct(BEAR_SALMON.steps[0])} 血`,
        totalDesc: () => `熊每${secText(BEAR_SALMON.every)}撈一條魚甩到你身邊，撿起來回 ${pct(blessVal('bearSalmon'))} 血` },
    seedRoot: { school: 'wild', name: '纏根', max: 6, per: 0.3, desc: () => '種子纏住怪的時間更久' },
    seedCount: { school: 'wild', name: '撒種', max: 6, per: 1, desc: b => `每次多丟 ${b.per} 顆種子` },
    // 每張 8%，第 6 張只補到 -44%（照 8% 算間隔快砍半，種子量快翻倍）
    seedRate: { school: 'wild', name: '疾播', max: 6, per: 0.08, steps: [0.08, 0.16, 0.24, 0.32, 0.4, 0.44], desc: () => `丟種子的間隔 -${pct(stepUp('seedRate'))}`,
        totalDesc: () => `丟種子的間隔 -${pct(blessVal('seedRate'))}` },
    thornBloom: { school: 'wild', name: '刺花', max: 6, per: THORN_BLOOM.per, desc: b => bl('thornBloom') ? `刺花多射 ${b.per} 根刺` : `種子落地開一朵刺花，朝四周射出 ${THORN_BLOOM.base} 根刺`,
        totalDesc: () => `種子落地開一朵刺花，朝四周射出 ${thornBloomCount()} 根刺` },
    seedBounce: { school: 'wild', name: '彈種', max: 6, per: 1, desc: b => `種子落地後再彈向旁邊 ${b.per} 隻怪` },
    // 毒菇：種子落過的地方留下會爆的東西 —— 撒得越多（撒種、疾播、彈種）長得越多，纏根定住的怪就站在蘑菇上
    mushroom: { school: 'wild', name: '毒菇', max: 6, per: MUSHROOM.radiusPer, desc: () => bl('mushroom') ? '孢子噴得再大一圈' : `每 ${MUSHROOM.every} 顆種子落地長一朵蘑菇，怪碰到就噴孢子`,
        totalDesc: () => `每 ${MUSHROOM.every} 顆種子落地長一朵蘑菇，怪碰到就噴孢子` },
    // 爬藤：種子砸在哪就纏在哪，這張讓落點朝怪爬出藤去 —— 撒得越多（撒種、疾播）爬得越多
    creepVine: { school: 'wild', name: '爬藤', max: 6, per: CREEP_VINE.countPer, desc: b => bl('creepVine') ? `多爬出 ${b.per} 條藤` : `每 ${CREEP_VINE.every} 顆種子落地，朝最近的怪爬出一條藤抽過去`,
        totalDesc: () => `每 ${CREEP_VINE.every} 顆種子落地，朝最近的 ${vineCount()} 隻怪各爬出一條藤` },
    goldenSickle: { school: 'grove', name: '金鐮', legendary: true, max: 1, per: 0.1, desc: b => `每段怪海第 3 階的橡樹結出槲寄生，撿到回 ${pct(b.per)} 血、全軍狂暴` },
    yggdrasil: { school: 'grove', name: '世界樹', legendary: true, max: 1, per: 1, desc: () => '最老的那棵橡樹不會死：倒下時在你腳邊重新長成樹苗' },
    // 巨石陣：節氣原本整片地圖都吃，這張把它綁在一個位置上，跟德魯伊「選地方打這一仗」同一個方向
    stonehenge: { school: 'grove', name: '巨石陣', legendary: true, max: 1, per: HENGE_MULT, desc: b => `換節氣時在你腳下立起一圈巨石，站在圈裡節氣效果${timesText(b.per)}` },
    whiteBull: { school: 'bear', name: '白牛獻祭', legendary: true, max: 1, per: 3, desc: b => `熊倒下時，整片林地這一段怪海長大的速度${timesText(b.per)}` },
    bearQuake: { school: 'bear', name: '震地', legendary: true, max: 1, per: BEAR_SLAM_EVERY, desc: b => `熊每 ${b.per} 秒震地一次，把身邊的怪震飛` },
    // 狼母：狼群要「養大」才有回報，林地上限不再是狼數的天花板
    wolfMother: { school: 'pack', name: '狼母', legendary: true, max: 1, per: 1, desc: () => '狼長到第 3 階時生出一隻小狼，小狼不佔林地' },
    // 餓狼：殘血的怪不用慢慢磨，狼群越大清得越快
    hungryWolf: { school: 'pack', name: '餓狼', legendary: true, max: 1, per: HUNGRY_WOLF, desc: b => `狼把血量 ${pct(b.per)} 以下的怪一口咬死` },
    // 綠人：凱爾特的葉面人，死去之處長出新芽。被纏住的怪一倒，種子就往旁邊迸，一路連鎖
    greenMan: { school: 'wild', name: '綠人', legendary: true, max: 1, per: GREEN_MAN_SEEDS, desc: b => `被纏住的怪死掉時迸出 ${b.per} 顆種子，把旁邊的怪也纏住` },
    // 雷擊木：凱爾特的雷神塔拉尼斯與橡樹，最高的那棵最常被雷劈。林子長得越高，雷越常有樹可劈
    thunderOak: { school: 'grove', name: '雷擊木', legendary: true, max: 1, per: THUNDER_OAK.hops, desc: b => `每${secText(THUNDER_OAK.every)}最高的橡樹引下一道雷，電光在怪之間連跳 ${b.per} 下` },
    // 哀嚎：狼群越大，倒下的那一隻換來的反撲越多
    mournHowl: { school: 'pack', name: '哀嚎', legendary: true, max: 1, per: MOURN_HOWL.rate, desc: () => `一隻狼倒下時，其他狼仰天長嚎，${secText(MOURN_HOWL.time).trim()}內出手快一倍` },
    // 圍獵：狼群聽你號令 —— 走位閃完一停下，整群一起撲出去
    packHunt: { school: 'pack', name: '圍獵', legendary: true, max: 1, per: PACK_HUNT.mult, desc: () => '你走一段再停下腳步時，所有的狼同時撲向你身邊的怪' },
    // 熊衛：熊不只站在前面挨打，誰敢動你，熊就撲到誰身上
    bearGuard: { school: 'bear', name: '熊衛', legendary: true, max: 1, per: BEAR_GUARD.mult, desc: () => '你挨打時，最近的熊撲過去一掌拍飛打你的怪' },
    // 大熊座：熊拍得越多，天上的大熊越常把星星砸下來
    ursaMajor: { school: 'bear', name: '大熊座', legendary: true, max: 1, per: URSA.hits, desc: b => `熊每拍中 ${b.per} 下，北斗七星一顆顆砸向熊身邊的怪` },
    // 巨籽：撒得越多（撒種、疾播），巨籽來得越快
    giantSeed: { school: 'wild', name: '巨籽', legendary: true, max: 1, per: GIANT_SEED.every, desc: b => `每第 ${b.per} 顆種子是一顆巨大的種子，砸得又大又重` },
    // 寄生：種子砸過的怪自己變成下一顆種子的來處
    sprout: { school: 'wild', name: '寄生', legendary: true, max: 1, per: SPROUT.grow, desc: () => '種子砸中的怪身上發芽，結出豆莢爆開，再射出一顆種子' },
    // 風滾草：荒野的種子不只丟出去，整團荊棘自己滾過戰場
    tumbleweed: { school: 'wild', name: '風滾草', legendary: true, max: 1, per: TUMBLE.mult, desc: () => `每${secText(TUMBLE.every)}一團荊棘風滾草從你身邊滾出去，碾過的怪都被纏住` },
    // ---- 雙流派傳說 ----
    groveBears: { school: DUO_SCHOOL, duo: ['grove', 'bear'], name: '熊之林', legendary: true, max: 1, per: 1, desc: () => '橡樹倒下時，原地站起一隻熊（不佔林地）' },
    thornWolves: { school: DUO_SCHOOL, duo: ['pack', 'wild'], name: '荊棘狼', legendary: true, max: 1, per: THORN_WOLF_ROOT, desc: () => '狼咬到的怪被藤蔓纏住一下' },
    huntMoon: { school: DUO_SCHOOL, duo: ['grove', 'pack'], name: '狩獵之月', legendary: true, max: 1, per: HUNT_MOON_PUPS, desc: b => `每換一次節氣，${b.per} 隻小狼加入狼群（不佔林地）` },
});
const RES_BEARHIDE_RADIUS = 60, RES_BEARHIDE_EVERY = 0.5, RES_BEARHIDE_TIME = 1.2;
const BEAR_LEAVES = 16;   // 變身時捲起的落葉片數
const RES_THORNPATCH_TIME = 3, RES_THORNPATCH_TICK = 0.5, RES_THORNPATCH_SHARE = 0.25;
const RES_TREANT_LEASH = 200;
const SICKLE_PICK_RADIUS = 26, SICKLE_FRENZY = 6;
// 德魯伊專屬成就的門檻
const DRUID_ACHV = { oaks: 10, evergreenWaves: 4, kings: 5, loneOakWave: 8 };

Object.assign(UNIT_TYPES, {
    SacredOak: {
        school: 'grove', card: { cap: 2, capPer: 1, every: 10 }, measure: '棵',
        cfg: () => CONFIG.sacredOak, Cls: () => SacredOak, name: '橡樹', img: 'sacred_oak.webp', face: [50, 0, 130],
        // 長在林地裡（最老那棵旁邊，見 plantOak），玩家不選位置
        summon: (level) => plantOak(level),
    },
    // face：左邊兵種頭像對準頭（側身，頭在右上，見 UNIT_FACE_DEFAULT）
    // 每張 +2 隻時局外不點專心狼群平均撐到第 20 波（規範 12～14），局外點滿亂選 24 局贏 5 局、贏的全是二三十隻狼
    Wolf: { school: 'pack', card: { cap: 3, capPer: 1, every: 2.5 }, cfg: () => CONFIG.wolf, Cls: () => Wolf, name: '狼', img: 'druid_wolf.webp', face: [88, 4, 210] },
    Bear: { school: 'bear', card: { cap: 1, capPer: 1, every: 4.5 }, cfg: () => CONFIG.bear, Cls: () => Bear, name: '熊', img: 'druid_bear.webp', face: [88, 2, 230] },
});

CLASSES.druid = {
    name: '德魯伊', title: '橡樹賢者', portrait: 'druid.webp', tagline: '種下橡樹林，守著林地打這一仗',
    unlock: 'relics30',
    // 成長全看卡片（同亡靈法師）：開局只有腳下那棵樹苗和荊棘種子，開打前先選一張卡（見 resetGame）
    cardGrowth: true,
    startCards: [],
    // 化身（變成巨熊）是巨熊派的招式卡；巨熊第一張普通卡學會熊
    cards: ['SacredOak', 'Wolf', 'Bear'], schools: ['grove', 'pack', 'bear', 'wild', 'soul'], ultSchool: 'bear',
    metaUpgrades: {
        summonHp: META_SUMMON_HP,
        bearTime: { icon: 'bearTime', name: '巨熊化身時間', max: 3, per: 1, costBase: 35, desc: m => `巨熊化身 +${m.per} 秒`, total: (m, lv) => `+${m.per * lv} 秒` },
    },
    hero: { imageName: 'druid', baseHealth: DRUID.baseHealth, moveSpeed: DRUID.moveSpeed, mightPer: 0.8, strikeBase: DRUID.seed.damage },
    attack: (p, dt) => druidAttack(p, dt),
    update: (dt) => druidUpdate(dt),
    reset: () => { gameState.druid = newDruidState(); },
    onRunStart: () => { if (DRUID.startOak) { plantOak(0, true); gameState.totalSummons.SacredOak++; } },
    onWaveStart: () => druidWaveStart(),
    onMonsterKill: (m) => { if (bl('greenMan') && m.rootedUntil > worldTime) greenManBurst(m); },
    onHeroHurt: (frac, source) => { if (bl('bearGuard')) bearGuard(source); if (bl('snareGuard')) snareGuard(source); },
    blockHeroHit: (p, src) => bl('wolfSentinel') > 0 && wolfSentinel(p, src),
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
    heroDamageTakenMult: () => (druidState().bearT > 0 ? DRUID.bearForm.taken : 1) * barkTaken(),
    // 樹冠擋箭：射向德魯伊的血彈飛過橡樹的樹冠就被枝葉擋下（橡樹掉一點血）。躲在林子裡＝有掩護：
    // 沒有的話血瞳是德魯伊（巨熊、荒野）輸的局裡打掉最多血的怪，一局吃掉一條多的命
    blockBolt: (b) => {
        let oak = null;
        summonGrid.forEachInRadius(b.pos, OAK_CANOPY.radius, s => { if (!oak && s.isAlive && s instanceof SacredOak && distanceSq(s.pos, b.pos) <= OAK_CANOPY.radius * OAK_CANOPY.radius) oak = s; });
        if (!oak) return false;
        oak.takeDamage(oak.maxHealth * OAK_CANOPY.cost);
        if (inView(b.pos)) spawnParticles(b.pos.x, b.pos.y, OAK_REGEN_LEAF, 6, 70, 0.5, 3);
        introduceOnce('oakCanopy', '樹冠擋箭', '躲在橡樹後面，射來的血彈會被樹冠擋下', SCHOOLS.grove.color, 'grove');
        return true;
    },
    drawHero: (ctx, p) => { drawBarkGuard(ctx, p); drawRootedHero(ctx, p); drawDruidHud(ctx, p); },
    drawWorld: (ctx) => drawDruidWorld(ctx),
    // 平鋪在地上的荊棘先畫，立著的巨石疊在上面
    drawGround: (ctx) => { drawDruidGround(ctx); drawStonehenge(ctx); if (bl('wolfShade')) drawWolfShades(ctx); },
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
            oaks: gameState.summons.filter(s => s.isAlive && s instanceof SacredOak && !s.sapling).map(s => ({ x: Math.round(s.anchor.x), y: Math.round(s.anchor.y), age: Math.round(s.age) })),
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
            ['loneOak', '孤木', `只靠開局那棵橡樹，${clearedText(DRUID_ACHV.loneOakWave)}`, 60, () => getSurvivedWaves() >= DRUID_ACHV.loneOakWave && druidState().planted === 0],
        ],
    },
    ultimate: {
        name: '化身', icon: 'bearform', hint: '野性化身：變成巨熊橫掃身邊、野獸狂暴',
        use: () => useBearForm(),
    },
};

// fest：這一波的節氣（FESTIVALS 的索引）；planted：玩家自己種了幾棵（不含開局那棵）；tripped／hugged：被撲倒、熊抱按住的怪（畫星星、熊掌用）
function newDruidState() {
    return { home: { pos: { x: 0, y: 0 } }, targetable: [], seedT: 0, bearT: 0, swipeT: 0, fest: -1, tauntT: 0, kingT: 0, hugged: [],
        patches: [], sickles: [], boostWave: -1, evergreen: 0, oakLostThisWave: false, planted: 0, oakSeq: 0, henge: null, greenLive: 0,
        hedgeT: 0, swarms: [], shrooms: [], seedN: 0, vines: [], vineN: 0, logs: [], fish: [], fishT: BEAR_SALMON.every, maulN: 0,
        squirrels: [], beetles: [], packN: 0, dandWalk: 0, lastX: 0, lastY: 0, rainT: SEED_RAIN.every, sun: null, sunStill: 0, burrA: 0, seaT: ROOT_SEA.every, whipN: 0, sentinelAt: -99, tideT: WOLF_TIDE.every, tide: null, windT: 0, saplingT: SAPLING.every, webT: 0, webs: [], webTick: 0, stillT: 0, heroOak: null,
        thunderT: 0, howlUntil: 0, walkT: 0, huntCd: 0, guardCd: 0, ursaN: 0, giantN: 0, sprouts: [], tumbleT: 0, tumbles: [] };
}
function druidState() { return gameState.druid || (gameState.druid = newDruidState()); }

// 這個節氣現在的強度（0 = 沒生效）
function festivalStrength(id) {
    const d = druidState();
    const i = FEST_INDEX[id];
    if (d.fest !== i) return 0;
    return inHenge() ? HENGE_MULT : 1;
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
    const oak = new SacredOak(spot.x, spot.y, level, p);
    gameState.summons.push(oak);
    const x = spot.x, y = spot.y;
    // 開局（和一棵都不剩時）腳下那棵不佔聖林卡給的棵數：卡上寫幾棵就再多幾棵
    oak.free = free;
    if (!free) { gameState.units.SacredOak.count++; d.planted++; }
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
    return (bl('whiteBull') && d.boostWave === gameState.currentWave ? BLESSINGS.whiteBull.per : 1);
}

function druidWaveStart() {
    const d = druidState(), p = gameState.player;
    d.fest = (gameState.currentWave - 1) % FESTIVALS.length;
    if (DRUID.startOak && !oaks().length) {
        plantOak(0, true);
        spawnFloatText(p.pos.x, p.pos.y - 30, '新芽', '#C5E1A5', 14, 1.2, 'oakGrowth');
    }
    const F = FESTIVALS[d.fest];
    spawnFloatText(p.pos.x, p.pos.y - 46, `${F.name}：${F.desc}`, F.color, 14, 2.2, F.icon);
    if (bl('huntMoon')) for (let i = 0; i < HUNT_MOON_PUPS; i++) spawnPup(p.pos, i === 0 ? '狩獵之月' : null);
    if (bl('stonehenge')) {
        d.henge = { x: p.pos.x, y: p.pos.y, t: 0 };
        spawnParticles(p.pos.x, p.pos.y, '#BCAAA4', 26, HENGE_RADIUS * 1.6, 0.7, 4);
        addShake(4);
    }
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
    if (imbolc > 0) p.heal(p.maxHealth * FEST_IMBOLC_HERO * imbolc * dt);
    // 樹蔭：站在任何一棵橡樹旁邊就回血（好幾棵不疊）
    const shade = blessVal('oakHeal');
    if (shade > 0 && oaks().some(o => distanceSq(o.pos, p.pos) <= OAK_HEAL_RADIUS * OAK_HEAL_RADIUS)) p.heal(p.maxHealth * shade * dt);
    // 撲倒、熊抱：暈完就不畫
    for (let i = d.hugged.length - 1; i >= 0; i--) if (!d.hugged[i].m.isAlive || d.hugged[i].until <= worldTime) d.hugged.splice(i, 1);
    // 狼王：每秒重排一次（照加入順序，前面那幾隻當王）
    d.kingT -= dt;
    if (d.kingT <= 0) {
        d.kingT = 1;
        const wolves = gameState.summons.filter(s => s.isAlive && s instanceof Wolf).sort((a, b) => a.uid - b.uid);
        const kings = bl('wolfKing') ? Math.floor(wolves.length / RES_KING_EVERY) : 0;
        wolves.forEach((w, i) => { const k = i < kings; if (w.king !== k) { w.king = k; w.refreshStats(); } });
        // 狼母：長到第 3 階的成狼各生一隻小狼（小狼自己不會再生）
        if (bl('wolfMother')) for (const w of wolves) if (w.stage >= DRUID.maxStage && !w.pup && !w.birthed) birthPup(w);
    }
    // 熊皮：熊嘲諷身邊的怪
    d.tauntT -= dt;
    const taunt = bl('bearHide') && d.tauntT <= 0;
    if (taunt) d.tauntT = RES_BEARHIDE_EVERY;
    const springs = gameState.relics.filter(r => r.kind === 'spring' && !r.done);
    for (const s of gameState.summons) {
        if (!s.isAlive) continue;
        if (imbolc > 0 && (s instanceof Beast || s instanceof SacredOak)) s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * FEST_IMBOLC_BEAST * imbolc * dt);
        if (taunt && s instanceof Bear) monsterGrid.forEachInRadius(s.pos, RES_BEARHIDE_RADIUS, m => { if (m.isAlive) m.taunt(s, RES_BEARHIDE_TIME); });
        if (s instanceof SacredOak) {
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
            monsterGrid.forEachTouching(t, t.r, m => { if (m.isAlive) m.takeDamage(t.dmg); });
        }
        if (t.life <= 0) d.patches.splice(i, 1);
    }
    updateHedge(dt, d);
    updateBearExtras(dt, d, p);
    updateGroveExtras(dt, d, p);
    if (bl('wolfTide') && p.isAlive) updateWolfTide(dt, d, p);
    updateWildExtras(dt, d, p);
    if (bl('thunderOak')) updateThunderOak(dt, d);
    if (bl('packHunt')) updatePackHunt(dt, d, p);
    if (d.sprouts.length) updateSprouts(dt, d);
    if (bl('tumbleweed')) updateTumbles(dt, d, p);
    updateSwarms(dt, d);
    updateShrooms(dt, d);
    if (d.vines.length) updateVines(dt, d);
    // 槲寄生：走過去撿
    for (let i = d.sickles.length - 1; i >= 0; i--) {
        const k = d.sickles[i];
        if (distanceSq(k, p.pos) > SICKLE_PICK_RADIUS * SICKLE_PICK_RADIUS) continue;
        d.sickles.splice(i, 1);
        const heal = Math.round(p.maxHealth * BLESSINGS.goldenSickle.per);
        p.heal(heal);
        gameState.frenzyTimer = Math.max(gameState.frenzyTimer, SICKLE_FRENZY);
        spawnFloatText(p.pos.x, p.pos.y - 30, `槲寄生 +${formatNumberK(heal)}`, '#C5E1A5', 14, 1.2, 'goldenSickle');
        spawnParticles(k.x, k.y, '#FFF59D', 16, 90, 0.6, 3);
        Sfx.play('pick');
    }
}

// ---------- 普攻：荊棘種子；化身時改成拍擊 ----------
function seedDamage() { return heroStrike(DRUID.seed.damage); }
function seedRadius() { return DRUID.seed.radius; }
const seedTargets = [];
function druidAttack(p, dt) {
    const d = druidState();
    if (d.bearT > 0) { bearSwipe(p, dt); return; }
    d.seedT -= dt;
    if (d.seedT > 0) return;
    const S = DRUID.seed, range = S.range, rSq = range * range;
    seedTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, range, m => { if (m.isAlive && !m.stealthed) { const dd = distanceSq(m.pos, p.pos); if (dd <= rSq) seedTargets.push({ m, dd }); } });
    if (!seedTargets.length) return;
    seedTargets.sort((a, b) => a.dd - b.dd);
    d.seedT = S.interval * (1 - blessVal('seedRate'));
    const n = 1 + bl('seedCount');
    const dmg = seedDamage(), radius = seedRadius();
    // 只剩一隻（首領）時每顆都砸牠：多丟的種子不會因為目標少就白丟
    for (let i = 0; i < n; i++) {
        const t = seedTargets[Math.min(i * 2, seedTargets.length - 1)].m;
        const giant = bl('giantSeed') && ++d.giantN % GIANT_SEED.every === 0;
        const fx = new SeedEffect(p.pos, { x: t.pos.x, y: t.pos.y }, giant ? dmg * GIANT_SEED.mult : dmg, giant ? radius * GIANT_SEED.size : radius, bl('seedBounce'));
        if (giant) { fx.giant = true; fx.arc *= GIANT_SEED.arc; }
        gameState.visualEffects.push(fx);
    }
    if (bl('thornWhip') && ++d.whipN % THORN_WHIP.every === 0) thornWhip(p, seedTargets[0].m);
    Sfx.play('mageBolt');
}
// 荊棘種子：一顆帶米白彎刺的橄欖綠種球，發著淡綠光，邊飛邊轉（同荒野卡圖示的 burrAt；橡樹掉的是橡實，兩個分得開）
const BURR_SPIKES = 9;
SHAPE_SPRITES.thornSeed = {
    len: 13, wid: 13, spin: 2.2, glow: '#9CCC65',
    draw(g) {
        g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9; g.fillStyle = BRAMBLE_THORN;
        for (let i = 0; i < BURR_SPIKES; i++) {
            const a = i * Math.PI * 2 / BURR_SPIKES, c = Math.cos(a), n = Math.sin(a);
            g.beginPath();
            g.moveTo(c * 3.4 - n * 1.3, n * 3.4 + c * 1.3);
            g.quadraticCurveTo(c * 5 + n * 0.3, n * 5 - c * 0.3, c * 6.3 + n * 1, n * 6.3 - c * 1);
            g.lineTo(c * 3.4 + n * 1.3, n * 3.4 - c * 1.3);
            g.closePath(); g.fill(); g.stroke();
        }
        g.lineWidth = 1.2; g.fillStyle = BRAMBLE_VINE;
        g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = BRAMBLE_VINE_DARK;
        g.beginPath(); g.arc(0, 0, 3.4, Math.PI * 0.15, Math.PI * 0.85); g.closePath(); g.fill();
        g.strokeStyle = BRAMBLE_VINE_LIGHT; g.lineWidth = 0.8;
        g.beginPath(); g.arc(0, 0, 2.6, Math.PI * 1.1, Math.PI * 1.55); g.stroke();
    },
};
const SEED_LAND_TIME = 0.35;
class SeedEffect extends TimedEffect {
    // bounces：落地後還要彈幾次（彈種）；彈出去的那顆飛得快、拋得低
    constructor(from, to, dmg, radius, bounces = 0, bounced = false) {
        const S = DRUID.seed, flight = bounced ? S.bounceFlight : S.flight;
        super(from, flight + SEED_LAND_TIME);
        this.from = { ...from }; this.to = to; this.dmg = dmg; this.radius = radius; this.landed = false;
        this.bounces = bounces; this.flight = flight; this.arc = bounced ? S.bounceArc : S.arc;
    }
    update(dt) {
        super.update(dt);
        if (this.landed || this.duration - this.life < this.flight) return;
        this.landed = true;
        const S = DRUID.seed, rootTime = S.rootTime + blessVal('seedRoot'), prey = bl('wolfMark') > 0;
        if (this.green) druidState().greenLive--;
        // hit：這一下砸到的（碰到身體就算），彈跳挑「沒砸到的」、刺花跳過「砸到的」都讀這一份
        let first = null;
        const hit = new Set();
        monsterGrid.forEachTouching(this.to, this.radius, m => {
            if (!m.isAlive) return;
            hit.add(m);
            m.takeDamage(this.dmg);
            if (!m.isAlive) return;
            first = first || m;
            if (prey) m.preyUntil = worldTime + WOLF_MARK.time;
            if (!(m instanceof BossMonster)) { m.applySlow(S.root, rootTime); m.rootedUntil = worldTime + rootTime; }
        });
        if (bl('ivy') || bl('rootSpike')) for (const m of hit) if (m.isAlive) seedHitExtras(m);
        if (this.bounces > 0) this.bounce(first, hit);
        // 寄生：砸到的怪裡挑一隻還沒發芽的（種子常連砸最近那隻，只認第一隻的話一直長在同一隻身上）
        if (bl('sprout')) for (const m of hit) if (m.isAlive && !m.sprouted) { plantSprout(m, this.dmg); break; }
        if (this.giant) { addShake(GIANT_SEED.shake); spawnParticles(this.to.x, this.to.y, '#7CB342', 16, 110, 0.5, 3); spawnParticles(this.to.x, this.to.y, BRAMBLE_CLOD, 10, 90, 0.5, 3); }
        if (bl('thornBloom')) gameState.visualEffects.push(new ThornBloomEffect(this.to, this.dmg * THORN_BLOOM.share, hit));
        if (bl('mushroom') && ++druidState().seedN % MUSHROOM.every === 0) growShroom(this.to, this.dmg);
        if (bl('creepVine') && ++druidState().vineN % CREEP_VINE.every === 0) growVines(this.to, this.dmg, hit);
        if (bl('thornLand')) druidState().patches.push({ x: this.to.x, y: this.to.y, r: this.radius, life: RES_THORNPATCH_TIME, tick: 0, dmg: this.dmg * RES_THORNPATCH_SHARE, spin: Math.random() * Math.PI * 2 });
        if (bl('pawMark')) for (const m of hit) if (m.isAlive) m.pawMark = worldTime + PAW_MARK.time;
        if (bl('forestLight') && nearOak(gameState.player)) forestLight(this.to);
        spawnParticles(this.to.x, this.to.y, '#9CCC65', 6, 50, 0.4, 2);
    }
    // 彈向落點旁邊最近、這一下沒砸到的怪；旁邊沒別隻（單挑首領）就再砸一次剛砸到的那隻
    bounce(first, hit) {
        let best = null, bd = Infinity;
        monsterGrid.forEachInRadius(this.to, SEED_BOUNCE_REACH, m => {
            if (!m.isAlive || m.stealthed || hit.has(m)) return;
            const dd = distanceSq(m.pos, this.to);
            if (dd < bd) { bd = dd; best = m; }
        });
        const t = best || first;
        if (!t) return;
        gameState.visualEffects.push(new SeedEffect(this.to, { x: t.pos.x, y: t.pos.y }, this.dmg, this.radius, this.bounces - 1, true));
    }
    draw(ctx) {
        const t = this.duration - this.life, k = Math.min(1, t / this.flight);
        if (!this.landed) {
            const x = this.from.x + (this.to.x - this.from.x) * k, y = this.from.y + (this.to.y - this.from.y) * k - Math.sin(k * Math.PI) * this.arc;
            // 落點先冒出一圈淡綠，看得出要落在哪
            ctx.save();
            ctx.globalAlpha = 0.25 + 0.35 * k;
            ctx.strokeStyle = '#9CCC65'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(this.to.x, this.to.y, this.radius * k, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
            // 巨籽：同一顆種球放大畫（一次只有一兩顆，直接縮放）
            if (this.giant) { ctx.save(); ctx.translate(x, y); ctx.scale(GIANT_SEED.size, GIANT_SEED.size); drawShaped('thornSeed', 0, 0, 0, this.from.x); ctx.restore(); }
            else drawShaped('thornSeed', x, y, 0, this.from.x);
            return;
        }
        // 落地：藤蔓從地面竄出來再縮回去（竄到 radius 的正圓，就是砸得到的範圍）
        const g = 1 - (this.life / SEED_LAND_TIME);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - g);
        ctx.strokeStyle = '#7CB342'; ctx.lineWidth = this.giant ? 6 : 3; ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2, r = this.radius * (0.4 + 0.6 * Math.min(1, g * 2));
            ctx.beginPath();
            ctx.moveTo(this.to.x, this.to.y);
            ctx.quadraticCurveTo(this.to.x + Math.cos(a + 0.6) * r * 0.6, this.to.y + Math.sin(a + 0.6) * r * 0.6 - 6, this.to.x + Math.cos(a) * r, this.to.y + Math.sin(a) * r);
            ctx.stroke();
        }
        ctx.restore();
    }
}

// 刺花：落點綻開一朵五瓣淡綠的花（花心是帶刺的種球），同時一圈米白的彎刺往外飛，各自扎中第一隻碰到的怪
SHAPE_SPRITES.bloomThorn = {
    len: 12, wid: 6,
    draw(g) {
        g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
        g.fillStyle = BRAMBLE_THORN;
        g.beginPath(); g.moveTo(6, 0); g.quadraticCurveTo(0, -1.2, -5, -2.6); g.quadraticCurveTo(-3.6, 0.4, -5, 2.4); g.quadraticCurveTo(0, 1.4, 6, 0); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = BRAMBLE_VINE;
        g.beginPath(); g.ellipse(-4.4, 0, 1.6, 2.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    },
};
const BLOOM_PETAL = '#C5E1A5', BLOOM_PETAL_EDGE = '#8BC34A', BLOOM_PETALS = 5, BLOOM_SIZE = 16;
class ThornBloomEffect extends TimedEffect {
    // skip：種子這一下已經砸到的那幾隻，彎刺不再扎
    constructor(pos, dmg, skip) {
        const T = THORN_BLOOM;
        super(pos, Math.max(T.bloom, T.range / T.speed));
        const n = thornBloomCount(), spin = Math.random() * Math.PI * 2;
        this.dmg = dmg; this.spin = spin;
        this.skip = skip;
        this.thorns = Array.from({ length: n }, (_, i) => { const a = spin + i / n * Math.PI * 2; return { x: pos.x, y: pos.y, dx: Math.cos(a), dy: Math.sin(a), a, live: true }; });
    }
    update(dt) {
        super.update(dt);
        const T = THORN_BLOOM, step = T.speed * dt, flown = (this.duration - this.life) * T.speed;
        for (const t of this.thorns) {
            if (!t.live) continue;
            t.x += t.dx * step; t.y += t.dy * step;
            if (flown > T.range) { t.live = false; continue; }
            let hit = null;
            monsterGrid.forEachTouching(t, T.hit, m => { if (!hit && m.isAlive && !m.stealthed && !this.skip.has(m)) hit = m; });
            if (!hit) continue;
            hit.takeDamage(this.dmg);
            t.live = false;
            if (inView(t)) spawnParticles(t.x, t.y, BRAMBLE_THORN, 2, 40, 0.2, 1.5);
        }
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const age = this.duration - this.life, open = Math.min(1, age / (THORN_BLOOM.bloom * 0.4)), fade = Math.min(1, this.life / (this.duration * 0.4));
        const { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.lineWidth = 1.3; ctx.strokeStyle = SHAPE_OUTLINE;
        for (let i = 0; i < BLOOM_PETALS; i++) {
            const a = this.spin + i / BLOOM_PETALS * Math.PI * 2, r = BLOOM_SIZE * open;
            ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(1, 0.62);
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(r * 0.6, -r * 0.55, r, 0); ctx.quadraticCurveTo(r * 0.6, r * 0.55, 0, 0);
            ctx.fillStyle = BLOOM_PETAL; ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(r * 0.2, 0); ctx.lineTo(r * 0.75, 0); ctx.strokeStyle = BLOOM_PETAL_EDGE; ctx.lineWidth = 1; ctx.stroke();
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.3;
            ctx.restore();
        }
        ctx.globalAlpha = 1;
        drawShaped('thornSeed', x, y, 0, x);
        for (const t of this.thorns) if (t.live) drawShaped('bloomThorn', t.x, t.y, t.a, x);
        ctx.restore();
    }
}

function bearSwipe(p, dt) {
    const d = druidState(), B = DRUID.bearForm;
    d.swipeT -= dt;
    if (d.swipeT > 0) return;
    // 化身就是德魯伊自己變成熊：拍擊不跟著波數長
    const R = bearFormRadius();
    const dmg = B.damage;
    let any = false;
    monsterGrid.forEachTouching(p.pos, R, m => {
        if (!m.isAlive) return;
        any = true;
        m.takeDamage(dmg);
        if (!m.isAlive) return;
        const dir = normalizeVector({ x: m.pos.x - p.pos.x, y: m.pos.y - p.pos.y });
        m.knockVel = { x: dir.x * B.knock, y: dir.y * B.knock };
    });
    if (!any) return;
    d.swipeT = B.interval;
    const fx = getVisualEffectFromPool(SweepEffect) || new SweepEffect();
    fx.init(p.pos, 0, Math.PI, R, false);
    gameState.visualEffects.push(fx);
    if (bl('bearEcho')) bearEcho();
    addShake(3);
    Sfx.play('hit');
}
function bearFormRadius() { return DRUID.bearForm.radius; }

function useBearForm() {
    const d = druidState(), p = gameState.player, B = DRUID.bearForm;
    d.bearT = B.duration + classMeta('bearTime');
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
const getBrambleSprite = spriteOnce(BRAMBLE_W * BRAMBLE_RES, BRAMBLE_H * BRAMBLE_RES, g => {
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
});
// 左右翻過來的那張也先畫好：一片荊棘地六叢、每叢每格都 save → 翻轉 → restore 太貴，直接貼
const getBrambleFlipped = spriteOnce(BRAMBLE_W * BRAMBLE_RES, BRAMBLE_H * BRAMBLE_RES, g => {
    g.translate(BRAMBLE_W * BRAMBLE_RES, 0); g.scale(-1, 1);
    g.drawImage(getBrambleSprite(), 0, 0);
});
// 根在 (x, y)；寬照 s 縮放、高照 sy（冒出來、刺一下時只拉高）
function drawBramble(ctx, img, x, y, s, sy) {
    ctx.drawImage(img, x - BRAMBLE_W / 2 * s, y - BRAMBLE_BASE_Y * sy, BRAMBLE_W * s, BRAMBLE_H * sy);
}
// 荊棘之地每片擺幾叢：[離中心多遠（× 半徑）, 角度, 大小]，中間一叢大的、外圍一圈
const THORN_CLUMPS = [[0, 0, 1.35], [0.72, 0, 1.05], [0.72, 1.26, 0.95], [0.72, 2.51, 1.1], [0.72, 3.77, 0.95], [0.72, 5.03, 1.05]];
// 冒出來的時間、最後縮回土裡的時間；每刺一下（傷害那一格）藤往上竄多少
const THORN_GROW_TIME = 0.18, THORN_SINK_TIME = 0.45, THORN_STAB = 0.14, THORN_STAB_TIME = 0.1;
function drawThornPatches(ctx, patches) {
    // 原圖先取：翻過來那張是從它貼的，貼圖重畫時照取用的先後順序
    const imgs = [getBrambleSprite(), getBrambleFlipped()];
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
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = Math.min(1, sink * 1.5);
        const spin = t.spin || 0;
        const clumps = THORN_CLUMPS.map(([dist, a, s], i) => ({ x: t.x + Math.cos(a + spin) * dist * t.r, y: t.y + Math.sin(a + spin) * dist * t.r, s, img: imgs[i % 2] }));
        clumps.sort((a, b) => a.y - b.y);
        for (const c of clumps) drawBramble(ctx, c.img, c.x, c.y, c.s, c.s * grow * sink * stab);
        ctx.restore();
    }
}
function drawDruidGround(ctx) {
    const d = druidState();
    if (d.howlUntil > worldTime) drawHowlGlow(ctx, d);
    if (d.patches.length) drawThornPatches(ctx, d.patches);
    if (bl('vineHedge')) drawHedge(ctx);
    if (d.shrooms.length) drawShrooms(ctx, d.shrooms);
    if (d.vines.length) drawVines(ctx, d.vines);
    if (d.logs.length) drawLogs(ctx, d.logs);
    if (d.webs.length && bl('rootWeb')) drawRootWebs(ctx, d.webs);
    if (d.fish.length) drawFish(ctx, d.fish);
}

// ---------- 第七種卡的效果（規則在檔頭 OAK_OWL 那一段） ----------
// 林鴞的樣子：正面的貓頭鷹（褐色羽翼拍動、羽尖一根根分開、淺色心形臉盤、黃眼黑瞳、橘色鉤喙、兩撮耳羽、肚子上幾點斑紋），
// 從樹冠沿弧線俯衝過去，啄完往上飛走淡掉
const OWL_FX = { size: 0.95, flapRate: 18, rise: 40, wing: '#6D4C41', wingLight: '#8D6E63', body: '#A1887F', face: '#EFEBE9', eye: '#FFCA28', beak: '#FFA000', speck: '#5D4037' };
class OwlSwoopEffect extends TimedEffect {
    constructor(from, m, dmg, delay) {
        super({ x: from.x, y: from.y }, delay + OAK_OWL.fly + OAK_OWL.back);
        this.from = { x: from.x, y: from.y }; this.m = m; this.to = { x: m.pos.x, y: m.pos.y - m.imageHeight * 0.4 }; this.dmg = dmg; this.delay = delay; this.hit = false;
    }
    update(dt) {
        super.update(dt);
        const t = this.duration - this.life - this.delay;
        if (!this.hit && this.m.isAlive) { this.to.x = this.m.pos.x; this.to.y = this.m.pos.y - this.m.imageHeight * 0.4; }
        if (this.hit || t < OAK_OWL.fly) return;
        this.hit = true;
        if (this.m.isAlive) this.m.takeDamage(this.dmg);
        if (inView(this.to)) spawnParticles(this.to.x, this.to.y, OWL_FX.wingLight, 5, 60, 0.35, 2);
    }
    draw(ctx) {
        const t = this.duration - this.life - this.delay;
        if (t < 0) return;
        let x, y, a = 1, flap;
        if (t < OAK_OWL.fly) {
            const k = t / OAK_OWL.fly;
            x = this.from.x + (this.to.x - this.from.x) * k; y = this.from.y + (this.to.y - this.from.y) * k - Math.sin(k * Math.PI) * OAK_OWL.arc;
            flap = k > 0.6 ? -0.8 : Math.sin(t * OWL_FX.flapRate);
        } else {
            const k = (t - OAK_OWL.fly) / OAK_OWL.back;
            x = this.to.x; y = this.to.y - k * OWL_FX.rise; a = 1 - k; flap = Math.sin(t * OWL_FX.flapRate);
        }
        if (!inView({ x, y })) return;
        ctx.save(); ctx.globalAlpha = a;
        drawOwl(ctx, x, y, OWL_FX.size, flap);
        ctx.restore();
    }
}
function drawOwl(ctx, x, y, s, flap) {
    const F = OWL_FX;
    ctx.save();
    ctx.translate(x, y); ctx.scale(s, s);
    ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
    for (const sd of [-1, 1]) {
        const up = flap * 6;
        ctx.fillStyle = F.wing;
        ctx.beginPath();
        ctx.moveTo(sd * 3, -3);
        ctx.quadraticCurveTo(sd * 10, -8 - up, sd * 16, -4 - up);
        ctx.lineTo(sd * 14, -1 - up * 0.6); ctx.lineTo(sd * 15, 1 - up * 0.5); ctx.lineTo(sd * 12, 1.5 - up * 0.4); ctx.lineTo(sd * 12.5, 4 - up * 0.3); ctx.lineTo(sd * 9, 3.5 - up * 0.2);
        ctx.quadraticCurveTo(sd * 5, 5, sd * 3, 3);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = F.wingLight; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(sd * 5, -3 - up * 0.3); ctx.quadraticCurveTo(sd * 10, -5 - up * 0.8, sd * 14, -3 - up); ctx.stroke();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
    }
    ctx.fillStyle = F.body;
    ctx.beginPath(); ctx.ellipse(0, 1, 5.5, 7.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-5, -5); ctx.lineTo(-4.5, -10); ctx.lineTo(-2, -6.5); ctx.moveTo(5, -5); ctx.lineTo(4.5, -10); ctx.lineTo(2, -6.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = F.speck;
    for (const [sx, sy] of [[-2, 3], [1.5, 4], [-0.5, 6], [2.5, 1.5]]) { ctx.beginPath(); ctx.arc(sx, sy, 0.7, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = F.face; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(-2.3, -3, 2.8, 0, Math.PI * 2); ctx.arc(2.3, -3, 2.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = F.eye;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 2.3, -3.2, 1.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = SHAPE_OUTLINE;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 2.3, -3.2, 0.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = F.beak;
    ctx.beginPath(); ctx.moveTo(-1, -1.6); ctx.lineTo(1, -1.6); ctx.lineTo(0, 0.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
}
// 靈狼的樣子：那隻狼的立繪染成淡藍白、半透明，從狼身上一跳撲過去（身後兩道越來越淡的殘影），咬中時迸一圈白光，咬完淡掉
class SpiritWolfEffect extends TimedEffect {
    constructor(w, m, dmg) {
        super({ x: w.pos.x, y: w.pos.y }, SPIRIT_WOLF.time + SPIRIT_WOLF.fade);
        this.from = { x: w.pos.x, y: w.pos.y }; this.m = m; this.to = { x: m.pos.x, y: m.pos.y }; this.dmg = dmg; this.hit = false;
        this.img = w.image; this.w = w.imageWidth; this.h = w.imageHeight;
    }
    update(dt) {
        super.update(dt);
        if (!this.hit && this.m.isAlive) { this.to.x = this.m.pos.x; this.to.y = this.m.pos.y; }
        if (this.hit || this.duration - this.life < SPIRIT_WOLF.time) return;
        this.hit = true;
        if (this.m.isAlive) this.m.takeDamage(this.dmg);
        if (inView(this.to)) spawnParticles(this.to.x, this.to.y - this.h * 0.3, SPIRIT_WOLF.tint, 6, 70, 0.3, 2.5);
    }
    draw(ctx) {
        const S = SPIRIT_WOLF, t = this.duration - this.life;
        if (!this.img || !inView(this.to)) return;
        const flip = this.to.x < this.from.x, spr = getSprite(this.img, this.w, this.h, S.tint, S.strength, flip);
        const at = k => ({ x: this.from.x + (this.to.x - this.from.x) * k, y: this.from.y + (this.to.y - this.from.y) * k - Math.sin(k * Math.PI) * S.hop });
        ctx.save();
        if (t < S.time) {
            const k = t / S.time;
            for (let j = S.trail; j >= 0; j--) {
                const p = at(Math.max(0, k - j * 0.18));
                ctx.globalAlpha = S.alpha * (j ? 0.35 / j : 1);
                ctx.drawImage(spr, p.x - this.w / 2, p.y - this.h, this.w, this.h);
            }
        } else {
            const k = (t - S.time) / S.fade;
            ctx.globalAlpha = S.alpha * (1 - k);
            ctx.drawImage(spr, this.to.x - this.w / 2, this.to.y - this.h, this.w, this.h);
        }
        ctx.restore();
    }
}
// 擲石的樣子：一塊不規則的灰色大石頭（深色描邊、暗面、亮邊、幾道裂紋、兩塊青苔）邊轉邊拋過去，地上跟著一個影子；
// 落地震起一圈塵土、碎石往外噴，石頭在原地停一下再淡掉
const BOULDER_FX = { lift: 0.7, size: 13, spin: 7, stone: '#9E9E9E', dark: '#616161', light: '#E0E0E0', moss: '#7CB342', crack: '#424242', dust: '#BCAAA4', chips: 7, shadow: 'rgba(0, 0, 0, 0.3)' };
const BOULDER_SHAPE = [[1, 0], [0.75, 0.62], [0.12, 0.95], [-0.55, 0.8], [-1, 0.2], [-0.85, -0.55], [-0.25, -0.98], [0.5, -0.82]];
class BoulderEffect extends TimedEffect {
    constructor(from, to, dmg, delay) {
        super({ x: to.x, y: to.y }, delay + BEAR_BOULDER.flight + BEAR_BOULDER.settle);
        this.from = { x: from.x, y: from.y }; this.to = { x: to.x, y: to.y }; this.dmg = dmg; this.delay = delay; this.hit = false; this.spin = Math.random() * Math.PI * 2;
    }
    update(dt) {
        super.update(dt);
        if (this.hit || this.duration - this.life - this.delay < BEAR_BOULDER.flight) return;
        this.hit = true;
        monsterGrid.forEachTouching(this.to, BEAR_BOULDER.radius, m => { if (m.isAlive) m.takeDamage(this.dmg); });
        if (!inView(this.to)) return;
        addWorldFx({ kind: 'ring', x: this.to.x, y: this.to.y, r: BEAR_BOULDER.radius, life: 0.35, color: BOULDER_FX.dust });
        spawnParticles(this.to.x, this.to.y, BOULDER_FX.stone, BOULDER_FX.chips, 110, 0.4, 2.5);
        spawnParticles(this.to.x, this.to.y, BOULDER_FX.dust, BOULDER_FX.chips, 60, 0.5, 4);
        addShake(1.5);
    }
    draw(ctx) {
        const B = BEAR_BOULDER, F = BOULDER_FX, t = this.duration - this.life - this.delay;
        if (t < 0 || !inView(this.to)) return;
        const k = Math.min(1, t / B.flight), gx = this.from.x + (this.to.x - this.from.x) * k, gy = this.from.y + (this.to.y - this.from.y) * k;
        const y = gy - Math.sin(k * Math.PI) * B.arc, a = t < B.flight ? 1 : 1 - (t - B.flight) / B.settle;
        ctx.save();
        ctx.globalAlpha = a;
        if (t < B.flight) { ctx.fillStyle = F.shadow; ctx.beginPath(); ctx.ellipse(gx, gy + 4, F.size * 0.9, F.size * 0.35, 0, 0, Math.PI * 2); ctx.fill(); }
        ctx.translate(gx, y - F.size * 0.6); ctx.rotate(this.spin + Math.min(t, B.flight) * F.spin);
        const r = F.size, path = () => { ctx.beginPath(); BOULDER_SHAPE.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, px * r, py * r)); ctx.closePath(); };
        ctx.lineJoin = 'round';
        ctx.fillStyle = F.stone; path(); ctx.fill();
        ctx.fillStyle = F.dark; ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(0.75 * r, 0.62 * r); ctx.lineTo(0.12 * r, 0.95 * r); ctx.lineTo(-0.55 * r, 0.8 * r); ctx.lineTo(-r, 0.2 * r); ctx.quadraticCurveTo(0, -0.05 * r, r, 0); ctx.fill();
        ctx.strokeStyle = F.light; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-0.85 * r, -0.4 * r); ctx.lineTo(-0.25 * r, -0.85 * r); ctx.lineTo(0.45 * r, -0.72 * r); ctx.stroke();
        ctx.fillStyle = F.moss; ctx.beginPath(); ctx.ellipse(-0.4 * r, -0.2 * r, 0.25 * r, 0.16 * r, 0.4, 0, Math.PI * 2); ctx.ellipse(0.3 * r, 0.35 * r, 0.18 * r, 0.12 * r, -0.3, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = F.crack; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(0.1 * r, -0.5 * r); ctx.lineTo(0.25 * r, -0.05 * r); ctx.lineTo(0.05 * r, 0.25 * r); ctx.moveTo(0.25 * r, -0.05 * r); ctx.lineTo(0.6 * r, 0.1 * r); ctx.stroke();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2; path(); ctx.stroke();
        ctx.restore();
    }
}
// 爬藤：從落點朝目標爬，長出來的那一段碰到的怪各抽一下（規則見 CREEP_VINE）
function growVines(from, dmg, hit) {
    const C = CREEP_VINE, rSq = C.reach * C.reach;
    let near = [];
    monsterGrid.forEachInRadius(from, C.reach, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, from); if (d <= rSq) near.push({ m, d }); } });
    if (near.some(e => !hit.has(e.m))) near = near.filter(e => !hit.has(e.m));
    if (!near.length) return;
    near.sort((a, b) => a.d - b.d);
    for (let i = 0, n = vineCount(); i < n; i++) {
        const m = near[i % near.length].m, dx = m.pos.x - from.x, dy = m.pos.y - from.y, d = Math.hypot(dx, dy) || 1;
        druidState().vines.push({ x: from.x, y: from.y, ux: dx / d, uy: dy / d, len: d + C.over, grown: 0, t: 0, hit: new Set(), dmg: dmg * C.mult, phase: Math.random() * Math.PI * 2 });
    }
}
function updateVines(dt, d) {
    const C = CREEP_VINE;
    for (const v of d.vines) {
        if (v.grown >= v.len) { v.t += dt; continue; }
        const g0 = v.grown, g1 = Math.min(v.len, g0 + C.speed * dt);
        v.grown = g1;
        const x0 = v.x + v.ux * g0, y0 = v.y + v.uy * g0, x1 = v.x + v.ux * g1, y1 = v.y + v.uy * g1;
        monsterGrid.forEachTouching({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, (g1 - g0) / 2 + C.half, m => {
            if (!m.isAlive || v.hit.has(m)) return;
            const r = C.half + m.radius;
            if (segmentDistSq(x0, y0, x1, y1, m.pos) > r * r) return;
            v.hit.add(m);
            m.takeDamage(v.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, C.leaf, 4, 60, 0.3, 2);
        });
    }
    d.vines = d.vines.filter(v => v.t < C.hold + C.fade);
}
// 爬藤的樣子：一條彎彎曲曲貼地爬的綠藤（深色描邊、暗綠底、亮綠面），兩邊交錯長出葉子、幾根白刺，正在長的那一頭捲成一個小芽；長完停一下淡掉
function drawVines(ctx, vines) {
    const C = CREEP_VINE;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const v of vines) {
        const tipX = v.x + v.ux * v.grown, tipY = v.y + v.uy * v.grown;
        if (!inView(v) && !inView({ x: tipX, y: tipY })) continue;
        ctx.globalAlpha = v.t > C.hold ? 1 - (v.t - C.hold) / C.fade : 1;
        const nx = -v.uy, ny = v.ux, pt = s => { const o = Math.sin(s / C.waveLen * Math.PI * 2 + v.phase) * C.amp * Math.min(1, s / C.waveLen); return [v.x + v.ux * s + nx * o, v.y + v.uy * s + ny * o]; };
        const pts = [];
        for (let s = 0; s < v.grown; s += C.step) pts.push(pt(s));
        pts.push(pt(v.grown));
        for (const [col, w] of [[SHAPE_OUTLINE, 6], [C.stemDark, 4.4], [C.stem, 2.4]]) {
            ctx.strokeStyle = col; ctx.lineWidth = w;
            ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x, y)); ctx.stroke();
        }
        const a = Math.atan2(v.uy, v.ux), base = ctx.getTransform(), leaf = getVineLeaf(), L = VINE_LEAF_BOX, T = VINE_THORN_BOX;
        for (let s = C.leafGap * 0.6, i = 0; s < v.grown - 4; s += C.leafGap, i++) {
            const [x, y] = pt(s), sd = i % 2 ? 1 : -1;
            drawImageAt(ctx, base, leaf, x, y, a + sd * 0.9, 1, L.x0, L.y0, L.w, L.h);
            const [tx, ty] = pt(s + C.leafGap / 2);
            // 刺長在葉子的另一側：往 -sd 那邊戳
            drawImageAt(ctx, base, sd > 0 ? getVineThornUp() : getVineThornDown(), tx, ty, a, 1, T.x0, sd > 0 ? T.y0 : -T.y0 - T.h, T.w, T.h);
        }
        ctx.setTransform(base);
        if (v.grown < v.len) {
            const [x, y] = pt(v.grown);
            ctx.strokeStyle = C.stem; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x + nx * 3, y + ny * 3, 3, a, a + Math.PI * 1.5); ctx.stroke();
        }
    }
    ctx.restore();
}

// 藤上的葉子與刺先畫成小圖（沿著藤的方向 = +x）：一條藤十幾片葉子、每片三四條路徑，每格重畫太貴
const VINE_SPRITE_RES = 3;
const VINE_LEAF_BOX = { x0: -1.5, y0: -3, w: 12, h: 6 };
// 刺往 -y 戳的那張（另一側的上下翻過來）
const VINE_THORN_BOX = { x0: -1.5, y0: -7, w: 5.5, h: 8.5 };
const getVineLeaf = spriteOnce(VINE_LEAF_BOX.w * VINE_SPRITE_RES, VINE_LEAF_BOX.h * VINE_SPRITE_RES, g => {
    const C = CREEP_VINE;
    g.scale(VINE_SPRITE_RES, VINE_SPRITE_RES); g.translate(-VINE_LEAF_BOX.x0, -VINE_LEAF_BOX.y0);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.fillStyle = C.leaf; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(4, -3.2, 9, 0); g.quadraticCurveTo(4, 3.2, 0, 0); g.fill(); g.stroke();
    g.strokeStyle = C.leafDark; g.lineWidth = 0.8; g.beginPath(); g.moveTo(1, 0); g.lineTo(7.5, 0); g.stroke();
});
function paintVineThorn(g, side) {
    g.scale(VINE_SPRITE_RES, VINE_SPRITE_RES);
    g.translate(-VINE_THORN_BOX.x0, side < 0 ? -VINE_THORN_BOX.y0 : VINE_THORN_BOX.y0 + VINE_THORN_BOX.h);
    g.lineJoin = 'round';
    g.fillStyle = CREEP_VINE.thorn; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(0, 2 * side); g.lineTo(1.5, 5.5 * side); g.lineTo(2.5, 0); g.closePath(); g.fill(); g.stroke();
}
const getVineThornUp = spriteOnce(VINE_THORN_BOX.w * VINE_SPRITE_RES, VINE_THORN_BOX.h * VINE_SPRITE_RES, g => paintVineThorn(g, -1));
const getVineThornDown = spriteOnce(VINE_THORN_BOX.w * VINE_SPRITE_RES, VINE_THORN_BOX.h * VINE_SPRITE_RES, g => paintVineThorn(g, 1));

// ---------- 四派的第六種卡：藤籬（聖林）、撕裂（狼群）、蜂群（巨熊）、毒菇（荒野） ----------
// 藤籬：怪離最近的橡樹的距離落在籬笆那一圈上（碰到身體就算）就扎；林子裡面、外面都不扎
function nearestOakDist(p, os) {
    let best = Infinity;
    for (const o of os) best = Math.min(best, distanceSq(o.pos, p));
    return Math.sqrt(best);
}
function updateHedge(dt, d) {
    if (!bl('vineHedge') || (d.hedgeT -= dt) > 0) return;
    const V = VINE_HEDGE, os = oaks(), R = hedgeRadius();
    d.hedgeT = V.tick;
    if (!os.length) return;
    const seen = new Set();
    for (const o of os) {
        monsterGrid.forEachInRadius(o.pos, R + V.width + 40, m => {
            if (seen.has(m) || !m.isAlive || m.stealthed || m.flying) return;
            seen.add(m);
            if (Math.abs(nearestOakDist(m.pos, os) - R) > V.width + m.radius) return;
            let near = os[0], nd = Infinity;
            for (const q of os) { const dd = distanceSq(q.pos, m.pos); if (dd < nd) { nd = dd; near = q; } }
            m.takeDamage(near.attack * V.share);
            if (inView(m.pos) && Math.random() < 0.4) spawnParticles(m.pos.x, m.pos.y + m.radius * 0.5, V.thorn, 2, 50, 0.25, 1.8);
        });
    }
    introduceOnce('vineHedge', '藤籬', '橡樹林外圍長出荊棘籬，穿過的怪被扎', SCHOOLS.grove.color, 'vineHedge');
}
// 籬笆的形狀：每棵橡樹外 R 的那一圈，扣掉被別棵的圈蓋住的部分（＝整片林子的外緣），切成一段一段的弧
function hedgeArcs(os, R) {
    const V = VINE_HEDGE, arcs = [], n = Math.max(12, Math.ceil(Math.PI * 2 * R / V.step));
    for (const o of os) {
        const ok = [];
        for (let i = 0; i < n; i++) {
            const a = i * Math.PI * 2 / n, q = { x: o.pos.x + Math.cos(a) * R, y: o.pos.y + Math.sin(a) * R };
            ok.push(os.every(p => p === o || distanceSq(p.pos, q) >= (R - 0.5) * (R - 0.5)) ? { ...q, a, cx: o.pos.x, cy: o.pos.y } : null);
        }
        // 從一個缺口開始繞，接起來的才是同一段（整圈都沒被蓋住就是一整圈）
        const start = ok.findIndex(q => !q);
        if (start < 0) { arcs.push([...ok, ok[0]]); continue; }
        let run = [];
        for (let k = 1; k <= n; k++) {
            const q = ok[(start + k) % n];
            if (q) run.push(q); else if (run.length) { arcs.push(run); run = []; }
        }
        if (run.length) arcs.push(run);
    }
    return arcs;
}
// 一段籬笆：兩股藤莖沿著弧互相纏繞（往內外各晃一點、跟著時間輕輕擺），每隔一段長一根白刺（內外輪流）、再隔一段一片葉子
function drawHedge(ctx) {
    const V = VINE_HEDGE, os = oaks(), R = hedgeRadius();
    if (!os.length || !os.some(o => inView(o.pos))) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const arc of hedgeArcs(os, R)) {
        if (arc.length < 2) continue;
        const at = (q, s, phase) => {
            const off = Math.sin(s / V.waveLen * Math.PI * 2 + phase + worldTime * V.sway) * V.amp, ux = (q.x - q.cx) / R, uy = (q.y - q.cy) / R;
            return { x: q.x + ux * off, y: q.y + uy * off, ux, uy };
        };
        const len = arc.map((q, i) => i ? Math.hypot(q.x - arc[i - 1].x, q.y - arc[i - 1].y) : 0).reduce((acc, d, i) => (acc.push((acc[i - 1] || 0) + d), acc), []);
        for (const [phase, col, w] of [[0, V.stemDark, 3.2], [Math.PI, V.stem, 2.6]]) {
            const pts = arc.map((q, i) => at(q, len[i], phase));
            for (const [c, lw] of [[SHAPE_OUTLINE, w + 2.4], [col, w]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw;
                ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke();
            }
        }
        ctx.fillStyle = V.thorn; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        let nextThorn = V.thornGap * 0.5, nextLeaf = V.leafGap * 0.5, k = 0;
        for (let i = 1; i < arc.length; i++) {
            const q = at(arc[i], len[i], 0), tx = -q.uy, ty = q.ux;
            if (len[i] >= nextThorn) {
                nextThorn += V.thornGap;
                const side = k++ % 2 ? 1 : -1, nx = q.ux * side, ny = q.uy * side;
                ctx.beginPath();
                ctx.moveTo(q.x - tx * 2.2, q.y - ty * 2.2); ctx.lineTo(q.x + nx * 5, q.y + ny * 5); ctx.lineTo(q.x + tx * 2.2, q.y + ty * 2.2);
                ctx.closePath(); ctx.fill(); ctx.stroke();
            }
            if (len[i] >= nextLeaf) {
                nextLeaf += V.leafGap;
                drawLeaf(ctx, q.x + q.ux * 4, q.y + q.uy * 4, Math.atan2(ty, tx) + 0.8, 0.9);
                ctx.fillStyle = V.thorn; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
            }
        }
    }
    ctx.restore();
}

// 撕裂：從被咬的那隻往狼撲的方向撕出三道爪痕，撕到的每一隻都挨這一口
function wolfRend(w, t, dmg) {
    const R = WOLF_REND, dx = t.pos.x - w.pos.x, dy = t.pos.y - w.pos.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const from = { x: t.pos.x - ux * t.radius, y: t.pos.y - uy * t.radius }, L = wolfRendLen() + t.radius * 2;
    const to = { x: from.x + ux * L, y: from.y + uy * L };
    monsterGrid.forEachInRadius({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, L / 2 + R.width + 20, m => {
        if (!m.isAlive || m.stealthed) return;
        const r = R.width + m.radius;
        if (segmentDistSq(from.x, from.y, to.x, to.y, m.pos) <= r * r) m.takeDamage(dmg * R.share);
    });
    if (inView(t.pos)) gameState.visualEffects.push(new RendEffect(from, ux, uy, L, t.imageHeight * 0.3));
}
// 三道銀白的爪痕從那隻怪身上往後劃出去（兩頭尖、中間寬，深色描邊、中間一道亮白），劃完淡掉
class RendEffect extends TimedEffect {
    constructor(from, ux, uy, L, lift) { super(from, WOLF_REND.time); this.ux = ux; this.uy = uy; this.L = L; this.lift = lift; }
    draw(ctx) {
        const R = WOLF_REND, k = 1 - this.life / this.duration, grow = Math.min(1, k * 3), { ux, uy } = this;
        const nx = -uy, ny = ux, x0 = this.pos.x, y0 = this.pos.y - this.lift;
        ctx.save();
        ctx.globalAlpha = k < 0.5 ? 1 : 1 - (k - 0.5) * 2;
        ctx.lineJoin = 'round';
        for (let i = -1; i <= 1; i++) {
            const L = this.L * grow * (i ? 0.82 : 1), ox = x0 + nx * i * R.gap + ux * (i ? 4 : 0), oy = y0 + ny * i * R.gap + uy * (i ? 4 : 0);
            const ex = ox + ux * L, ey = oy + uy * L, mx = ox + ux * L * 0.4, my = oy + uy * L * 0.4, W = 6;
            ctx.beginPath(); ctx.moveTo(ox, oy);
            ctx.quadraticCurveTo(mx + nx * W, my + ny * W, ex, ey);
            ctx.quadraticCurveTo(mx - nx * W, my - ny * W, ox, oy);
            ctx.closePath();
            ctx.fillStyle = R.fill; ctx.fill();
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5; ctx.stroke();
            ctx.strokeStyle = R.core; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(ox + ux * L * 0.15, oy + uy * L * 0.15); ctx.lineTo(ox + ux * L * 0.7, oy + uy * L * 0.7); ctx.stroke();
        }
        ctx.restore();
    }
}

// 蜂群：跟著那隻怪飛，每 tick 叮一下範圍內的怪；牠倒了就飛去最近的一隻，附近沒有就散掉
function releaseBees(m, dmg) {
    const d = druidState(), old = d.swarms.find(s => s.m === m);
    if (old) { old.life = BEAR_BEES.time; old.dmg = Math.max(old.dmg, dmg); return; }
    d.swarms.push({ m, x: m.pos.x, y: m.pos.y, life: BEAR_BEES.time, tickT: BEAR_BEES.tick, dmg, phase: Math.random() * Math.PI * 2 });
    introduceOnce('bearBees', '蜂群', '熊拍中的怪被蜂群圍著叮，叮死了飛去下一隻', HONEY_DROP, 'bearBees');
}
function updateSwarms(dt, d) {
    const B = BEAR_BEES;
    for (let i = d.swarms.length - 1; i >= 0; i--) {
        const s = d.swarms[i];
        if ((s.life -= dt) <= 0) { d.swarms.splice(i, 1); continue; }
        if (!s.m.isAlive) {
            let best = null, bd = B.hop * B.hop;
            monsterGrid.forEachInRadius(s, B.hop, m => { if (m.isAlive && !m.stealthed) { const dd = distanceSq(m.pos, s); if (dd < bd) { bd = dd; best = m; } } });
            if (!best) { d.swarms.splice(i, 1); continue; }
            s.m = best;
        }
        const dx = s.m.pos.x - s.x, dy = s.m.pos.y - s.y, dist = Math.hypot(dx, dy), step = B.fly * dt;
        if (dist <= step) { s.x = s.m.pos.x; s.y = s.m.pos.y; } else { s.x += dx / dist * step; s.y += dy / dist * step; }
        if ((s.tickT -= dt) > 0 || dist > step) continue;
        s.tickT = B.tick;
        monsterGrid.forEachTouching(s, beeRadius(), m => { if (m.isAlive && !m.stealthed) m.takeDamage(s.dmg); });
    }
}
// 一隻蜜蜂：金黃身體兩道深色條紋、尾巴一根小刺、背上兩片拍動的透明翅膀
function drawBee(ctx, x, y, a, flap) {
    const B = BEAR_BEES;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 0.7;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(-0.5, sd * 2.4 * flap, 2.2, 1.3 * flap + 0.3, sd * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-3.4, 0); ctx.lineTo(-5, 0); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = B.body; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 0, 3.6, 2.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = B.stripe; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-1.2, -2.1); ctx.lineTo(-1.2, 2.1); ctx.moveTo(0.9, -2.3); ctx.lineTo(0.9, 2.3); ctx.stroke();
    ctx.restore();
}
function drawSwarms(ctx, swarms) {
    const B = BEAR_BEES, R = beeRadius();
    for (const s of swarms) {
        if (!inView(s)) continue;
        const cy = s.y - (s.m.isAlive ? s.m.imageHeight * 0.35 : 0);
        for (let i = 0; i < B.bees; i++) {
            const a = s.phase + worldTime * (4 + (i % 3)) + i * Math.PI * 2 / B.bees, rr = R * (0.55 + 0.35 * Math.sin(worldTime * 3 + i));
            const x = s.x + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.6 + Math.sin(worldTime * 9 + i) * 2;
            drawBee(ctx, x, y, a + Math.PI / 2, Math.abs(Math.sin(worldTime * 40 + i)));
        }
    }
}

// 毒菇：長出來之後怪一碰就爆，沒被碰到就在時間到時枯掉
function growShroom(pos, seedDmg) {
    druidState().shrooms.push({ x: pos.x, y: pos.y, age: 0, dmg: seedDmg * MUSHROOM.mult, tilt: randomInRange(-0.2, 0.2) });
    introduceOnce('mushroom', '毒菇', '種子落地長出蘑菇，怪碰到就噴孢子', MUSHROOM.spore, 'mushroom');
}
function updateShrooms(dt, d) {
    const M = MUSHROOM;
    for (let i = d.shrooms.length - 1; i >= 0; i--) {
        const s = d.shrooms[i];
        if ((s.age += dt) >= M.life) { d.shrooms.splice(i, 1); continue; }
        if (s.age < M.grow) continue;
        let touched = false;
        monsterGrid.forEachTouching(s, M.touch, m => { if (m.isAlive && !m.stealthed && !m.flying) touched = true; });
        if (!touched) continue;
        d.shrooms.splice(i, 1);
        const R = shroomRadius();
        monsterGrid.forEachTouching(s, R, m => { if (m.isAlive && !m.stealthed) m.takeDamage(s.dmg); });
        if (inView(s)) gameState.visualEffects.push(new SporeEffect(s, R));
    }
}
// 一朵蘑菇：奶白的菇柄、棕色圓菇傘（底下一圈淺色菌褶、傘上三顆奶白斑點、一點亮光），長出來時先冒過頭再縮回；快枯時淡掉
// 先畫成一張小圖（菇柄底部在原點），地上每朵只貼一次：一朵十幾條路徑，一片蘑菇田每格重畫太貴
const SHROOM_RES = 3;
const SHROOM_BOX = { x0: -10, y0: -15, w: 20, h: 19 };
const getShroomSprite = spriteOnce(SHROOM_BOX.w * SHROOM_RES, SHROOM_BOX.h * SHROOM_RES, ctx => {
    const M = MUSHROOM;
    ctx.scale(SHROOM_RES, SHROOM_RES); ctx.translate(-SHROOM_BOX.x0, -SHROOM_BOX.y0);
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'; ctx.beginPath(); ctx.ellipse(0, 1, 7, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = M.stem;
    ctx.beginPath(); ctx.moveTo(-2.6, 1); ctx.quadraticCurveTo(-3.2, -3, -2.2, -6); ctx.lineTo(2.2, -6); ctx.quadraticCurveTo(3.2, -3, 2.6, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = M.gill; ctx.beginPath(); ctx.ellipse(0, -6, 7.5, 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = M.cap;
    ctx.beginPath(); ctx.moveTo(-8.5, -6); ctx.bezierCurveTo(-8.5, -14, 8.5, -14, 8.5, -6); ctx.quadraticCurveTo(0, -4.2, -8.5, -6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = M.capDark; ctx.globalAlpha = 0.45;
    ctx.beginPath(); ctx.moveTo(-8.5, -6); ctx.quadraticCurveTo(0, -4.2, 8.5, -6); ctx.quadraticCurveTo(0, -7.6, -8.5, -6); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = M.spot; ctx.lineWidth = 0.8;
    for (const [sx, sy, r] of [[-3.5, -9.5, 1.5], [2, -11, 1.2], [4.8, -8, 1]]) { ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
});
function drawShrooms(ctx, shrooms) {
    const M = MUSHROOM, B = SHROOM_BOX, img = getShroomSprite(), base = ctx.getTransform();
    for (const s of shrooms) {
        if (!inView(s)) continue;
        const g = Math.min(1, s.age / M.grow), pop = g < 1 ? g * (1 + 0.25 * Math.sin(g * Math.PI)) : 1;
        ctx.globalAlpha = Math.min(1, (M.life - s.age) / M.fade);
        drawImageAt(ctx, base, img, s.x, s.y, s.tilt, pop, B.x0, B.y0, B.w, B.h);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(base);
}
// 孢子：一團黃綠的孢子雲從蘑菇的位置往外鼓（幾團圓圓的煙互相疊著、深色細描邊），飄起一些小孢子點，散開淡掉
class SporeEffect extends TimedEffect {
    constructor(pos, r) {
        super(pos, MUSHROOM.puff);
        this.r = r;
        this.blobs = Array.from({ length: 9 }, (_, i) => ({ a: i * Math.PI * 2 / 9 + randomInRange(-0.3, 0.3), d: randomInRange(0.45, 0.8), s: randomInRange(0.3, 0.45) }));
        spawnParticles(pos.x, pos.y - 4, MUSHROOM.spore, 10, 70, 0.6, 2);
    }
    draw(ctx) {
        const M = MUSHROOM, k = 1 - this.life / this.duration, e = 1 - (1 - k) * (1 - k), { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 0.85 * (1 - k);
        for (const pass of [0, 1]) {
            ctx.fillStyle = pass ? M.spore : M.sporeDark;
            for (const b of this.blobs) {
                const bx = x + Math.cos(b.a) * this.r * b.d * e, by = y - 6 + Math.sin(b.a) * this.r * b.d * e * 0.6, br = this.r * b.s * (0.5 + 0.5 * e) - (pass ? 1.2 : 0);
                ctx.beginPath(); ctx.arc(bx, by, Math.max(1, br), 0, Math.PI * 2); ctx.fill();
            }
        }
        ctx.fillStyle = '#F9FBE7';
        for (const b of this.blobs) {
            const bx = x + Math.cos(b.a) * this.r * b.d * e * 0.8, by = y - 6 + Math.sin(b.a) * this.r * b.d * e * 0.5 - 6 * k;
            ctx.beginPath(); ctx.arc(bx - 2, by - 2, 1.4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }
}
// 爪痕的樣子：身上三道斜斜的銀灰刮痕（兩頭尖、中間寬，深色描邊），每扣一次血亮一下；快消失時淡掉
const CLAW_DRAW = { fill: '#ECEFF1', flash: '#FFFFFF', len: 1.3, gap: 0.42, w: 2.6, fade: 0.5 };
registerDot('claw', (ctx, m, d) => {
    const C = CLAW_DRAW, L = m.radius * C.len, cx = m.pos.x, cy = m.pos.y - m.imageHeight * 0.3;
    const flash = d.t > DOT_TICK * 0.75;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (d.until - worldTime) / C.fade);
    ctx.lineWidth = 1.4; ctx.strokeStyle = SHAPE_OUTLINE; ctx.fillStyle = flash ? C.flash : C.fill;
    for (let i = -1; i <= 1; i++) {
        const ox = cx + i * m.radius * C.gap, x1 = ox - L * 0.3, y1 = cy - L * 0.5, x2 = ox + L * 0.3, y2 = cy + L * 0.5;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, nx = -(y2 - y1) / L, ny = (x2 - x1) / L;
        ctx.beginPath(); ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx + nx * C.w * 2, my + ny * C.w * 2, x2, y2);
        ctx.quadraticCurveTo(mx - nx * C.w * 0.4, my - ny * C.w * 0.4, x1, y1);
        ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
});
// 熊衝的樣子：熊身後拖三條長短不一的速度線（深色描邊、淺棕）
const CHARGE_LINES = { color: '#D7CCC8', len: [1.6, 2.2, 1.4], side: [-0.5, 0, 0.5], back: 0.8 };
function drawChargeLines(ctx, s) {
    const L = CHARGE_LINES, d = s.charging.dir, nx = -d.y, ny = d.x, R = s.radius;
    ctx.save();
    ctx.lineCap = 'round';
    for (const pass of [[SHAPE_OUTLINE, 4.5], [L.color, 2.2]]) {
        ctx.strokeStyle = pass[0]; ctx.lineWidth = pass[1];
        ctx.beginPath();
        L.side.forEach((k, i) => {
            const x = s.pos.x - d.x * R * L.back + nx * R * k, y = s.pos.y - d.y * R * L.back + ny * R * k;
            ctx.moveTo(x, y); ctx.lineTo(x - d.x * R * L.len[i], y - d.y * R * L.len[i]);
        });
        ctx.stroke();
    }
    ctx.restore();
}
function drawDruidWorld(ctx) {
    const d = druidState();
    if (d.tumbles.length) drawTumbles(ctx, d.tumbles);
    if (d.sprouts.length) drawSprouts(ctx, d.sprouts);
    for (const s of d.hugged) if (inView(s.m.pos)) drawHugPaw(ctx, s);
    if (d.swarms.length) drawSwarms(ctx, d.swarms);
    if (bl('wolfMark')) for (const m of gameState.monsters) if (m.isAlive && m.preyUntil > worldTime && inView(m.pos)) drawPreyMark(ctx, m);
    for (const s of gameState.summons) if (s.isAlive && inView(s.pos)) { if (s.sleepT > 0) drawSleepZ(ctx, s); if (s.charging) drawChargeLines(ctx, s); if (s instanceof Bear) drawBearExtras(ctx, s); }
    if (bl('pawMark')) for (const m of gameState.monsters) if (m.isAlive && m.pawMark > worldTime && inView(m.pos)) drawPawMark(ctx, m);
    if (bl('wolfJaw')) for (const m of gameState.monsters) if (m.isAlive && m.exposedUntil > worldTime && inView(m.pos)) drawExposed(ctx, m);
    if (d.beetles.length) drawBeetles(ctx, d.beetles);
    if (d.tide) drawWolfTide(ctx, d.tide);
    if (d.sun) drawSunflower(ctx, d.sun);
    if (bl('burrRing') && gameState.player.isAlive) drawBurrRing(ctx, d, gameState.player);
    if (bl('wolfAmbush')) for (const s of gameState.summons) if (s.isAlive && s.ambushT > 0 && inView(s.pos)) drawAmbushGrass(ctx, s);
    if (d.squirrels.length) drawSquirrels(ctx, d.squirrels);
    const mist = getIconImage('goldenSickle');
    for (const k of d.sickles) {
        if (!inView(k) || !mist) continue;
        const bob = Math.sin(worldTime * 4 + k.x) * 2;
        ctx.drawImage(getGlowSprite('#FFF59D'), k.x - 16, k.y - 16 + bob, 32, 32);
        ctx.drawImage(mist, k.x - 9, k.y - 9 + bob, 18, 18);
    }
}

// ---------- 傳說「雷擊木」：最高的橡樹引雷，電光在怪之間連跳 ----------
function updateThunderOak(dt, d) {
    if ((d.thunderT -= dt) > 0) return;
    const T = THUNDER_OAK;
    let oak = null;
    for (const o of oaks()) if (!oak || o.stage > oak.stage || (o.stage === oak.stage && o.seq < oak.seq)) oak = o;
    if (!oak || !monsterGrid.nearest(oak.pos, T.first)) { d.thunderT = 0.5; return; }
    d.thunderT = T.every;
    const top = { x: oak.pos.x, y: oak.pos.y - oak.imageHeight * T.canopy };
    const pts = [top], hit = new Set();
    let from = oak.pos, cur = null;
    for (let i = 0; i < T.hops; i++) {
        const R = i ? T.reach : T.first;
        let best = null, bd = R * R;
        monsterGrid.forEachInRadius(from, R, m => {
            if (!m.isAlive || m.stealthed || hit.has(m)) return;
            const dd = distanceSq(m.pos, from);
            if (dd < bd) { bd = dd; best = m; }
        });
        const t = best || (cur && cur.isAlive ? cur : null);
        if (!t) break;
        hit.add(t); cur = t; from = t.pos;
        pts.push({ x: t.pos.x, y: t.pos.y - t.imageHeight * 0.3, m: t });
    }
    gameState.visualEffects.push(new ThunderOakEffect(top, pts, oak.attack * T.mult));
    addShake(3);
    Sfx.play('nova');
}
// 一條鋸齒閃電的折點（每次畫都重抖，看起來在劈啪閃）
function jagLine(ctx, a, b, jag) {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, n = Math.max(2, Math.round(len / 18)), nx = -dy / len, ny = dx / len;
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < n; i++) { const k = i / n, o = (Math.random() * 2 - 1) * jag; ctx.lineTo(a.x + dx * k + nx * o, a.y + dy * k + ny * o); }
    ctx.lineTo(b.x, b.y);
}
// 雷擊木的樣子：天上一道粗的白芯淡藍閃電劈進樹冠，樹冠一團白光；接著電光從樹上一跳一跳接到每隻怪身上，每跳到一隻那裡炸一團光，整條電鏈閃著淡掉
class ThunderOakEffect extends TimedEffect {
    constructor(top, pts, dmg) {
        const T = THUNDER_OAK;
        super(top, (pts.length - 1) * T.gap + T.linger);
        this.pts = pts; this.dmg = dmg; this.done = 1;
        this.sky = { x: top.x + randomInRange(-30, 30), y: top.y - T.sky };
        spawnParticles(top.x, top.y, '#C5E1A5', 12, 90, 0.6, 3);
        spawnParticles(top.x, top.y, T.glow, 10, 120, 0.4, 2);
    }
    update(dt) {
        super.update(dt);
        const T = THUNDER_OAK, age = this.duration - this.life;
        while (this.done < this.pts.length && age >= this.done * T.gap) {
            const q = this.pts[this.done++];
            if (q.m.isAlive) { q.x = q.m.pos.x; q.y = q.m.pos.y - q.m.imageHeight * 0.3; q.m.takeDamage(this.dmg); }
            if (inView(q)) spawnParticles(q.x, q.y, T.glow, 4, 70, 0.3, 2);
        }
    }
    draw(ctx) {
        const T = THUNDER_OAK, age = this.duration - this.life, fade = Math.min(1, this.life / T.linger), top = this.pts[0];
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.globalAlpha = fade;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(getGlowSprite(T.glow), top.x - 40, top.y - 40, 80, 80);
        for (let i = 1; i < this.done; i++) { const q = this.pts[i]; ctx.drawImage(getGlowSprite(T.glow), q.x - 22, q.y - 22, 44, 44); }
        ctx.globalCompositeOperation = 'source-over';
        // 天上劈下來那道（前半段最亮），再畫電鏈
        const strokes = [[this.sky, top, T.jag * 1.6, 1.6]];
        for (let i = 1; i < this.done; i++) strokes.push([this.pts[i - 1], this.pts[i], T.jag, 1]);
        for (const [a, b, jag, w] of strokes) {
            ctx.beginPath(); jagLine(ctx, a, b, jag);
            ctx.strokeStyle = '#0D47A1'; ctx.lineWidth = 6 * w; ctx.globalAlpha = fade * 0.5; ctx.stroke();
            ctx.strokeStyle = T.glow; ctx.lineWidth = 4 * w; ctx.globalAlpha = fade; ctx.stroke();
            ctx.strokeStyle = T.core; ctx.lineWidth = 1.6 * w; ctx.stroke();
        }
        if (age < 0.08) { ctx.globalAlpha = 0.35 * (1 - age / 0.08); ctx.fillStyle = T.core; ctx.beginPath(); ctx.arc(top.x, top.y, 60, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }
}

// ---------- 傳說「哀嚎」：一隻狼倒下，其他狼長嚎、出手快一倍 ----------
function mournHowl(dead) {
    const d = druidState();
    d.howlUntil = worldTime + MOURN_HOWL.time;
    for (const s of gameState.summons) if (s.isAlive && s instanceof Wolf && inView(s.pos)) gameState.visualEffects.push(new HowlEffect(s));
    if (inView(dead.pos)) spawnFloatText(dead.pos.x, dead.pos.y - 24, '哀嚎', MOURN_HOWL.color, 13, 1.2, 'mournHowl');
}
// 長嚎的樣子：每隻狼頭上往上冒三道彎彎的聲波（淡月白、深色描邊），一道接一道往外擴、淡掉
class HowlEffect extends TimedEffect {
    constructor(w) { super(w.pos, MOURN_HOWL.wave + 0.3); this.w = w; }
    draw(ctx) {
        const H = MOURN_HOWL, w = this.w, age = this.duration - this.life;
        const x = w.pos.x + w.facingDirection * w.radius * 0.6, y = w.pos.y - w.imageHeight * 0.45;
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < H.waves; i++) {
            const k = (age - i * 0.12) / H.wave;
            if (k <= 0 || k >= 1) continue;
            const r = 6 + 20 * k;
            ctx.globalAlpha = 1 - k;
            for (const [col, lw] of [[SHAPE_OUTLINE, 4.5], [H.color, 2.2]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2 - 0.9, -Math.PI / 2 + 0.9); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 長嚎期間：每隻狼腳下一團一明一暗的月白光
function drawHowlGlow(ctx, d) {
    const H = MOURN_HOWL, img = getGlowSprite(H.color), left = d.howlUntil - worldTime;
    ctx.save();
    ctx.globalAlpha = Math.min(1, left / 0.5) * (0.65 + 0.25 * Math.sin(worldTime * 10));
    for (const s of gameState.summons) if (s.isAlive && s instanceof Wolf && inView(s.pos)) ctx.drawImage(img, s.pos.x - H.glow, s.pos.y - H.glow * 0.6, H.glow * 2, H.glow * 1.4);
    ctx.restore();
}

// ---------- 傳說「圍獵」：走一段再停下，整群狼一起撲出去 ----------
function updatePackHunt(dt, d, p) {
    const mv = getMoveVector();
    d.huntCd -= dt;
    if (Math.hypot(mv.x, mv.y) > 0.1) { d.walkT += dt; return; }
    const walked = d.walkT;
    d.walkT = 0;
    if (walked < PACK_HUNT.moveMin || d.huntCd > 0) return;
    const wolves = gameState.summons.filter(s => s.isAlive && s instanceof Wolf && !s.licking);
    if (!wolves.length) return;
    const ms = [], rSq = PACK_HUNT.reach * PACK_HUNT.reach;
    monsterGrid.forEachInRadius(p.pos, PACK_HUNT.reach, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, p.pos) <= rSq) ms.push(m); });
    if (!ms.length) return;
    d.huntCd = PACK_HUNT.cd;
    ms.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    wolves.forEach((w, i) => {
        const m = ms[i % ms.length], from = { x: w.pos.x, y: w.pos.y };
        const dir = normalizeVector({ x: from.x - m.pos.x, y: from.y - m.pos.y }), gap = m.radius + w.radius;
        w.pos.x = m.pos.x + dir.x * gap; w.pos.y = m.pos.y + dir.y * gap;
        w.facingDirection = m.pos.x < w.pos.x ? -1 : 1;
        w.target = m; w.isReturning = false; w.isWandering = false;
        if (inView(from) || inView(w.pos)) gameState.visualEffects.push(new LeapEffect(w, from, w.pos));
        w.huntBite = true; w.attackTarget(); w.huntBite = false;
    });
    addWorldFx({ kind: 'ring', x: p.pos.x, y: p.pos.y, r0: 10, r1: PACK_HUNT.ring, life: 0.4, color: SCHOOLS.pack.color, width: 4 });
    spawnFloatText(p.pos.x, p.pos.y - 34, '圍獵！', '#ECEFF1', 14, 1.0, 'packHunt');
    Sfx.play('hit');
}

// ---------- 傳說「熊衛」：你挨打，最近的熊撲到打你的怪身上一掌拍下 ----------
function bearGuard(src) {
    const d = druidState(), p = gameState.player;
    if (d.guardCd > worldTime || !p) return;
    const m = src && src.isAlive && src.pos && gameState.monsters.includes(src) ? src : monsterGrid.nearest(p.pos, BEAR_GUARD.reach);
    if (!m) return;
    let bear = null, bd = BEAR_GUARD.reach * BEAR_GUARD.reach;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Bear) || s.sleepT > 0) continue;
        const dd = distanceSq(s.pos, m.pos);
        if (dd < bd) { bd = dd; bear = s; }
    }
    if (!bear) return;
    d.guardCd = worldTime + BEAR_GUARD.cd;
    const from = { x: bear.pos.x, y: bear.pos.y }, dir = normalizeVector({ x: from.x - m.pos.x, y: from.y - m.pos.y }), gap = m.radius + bear.radius;
    bear.pos.x = m.pos.x + dir.x * gap; bear.pos.y = m.pos.y + dir.y * gap;
    bear.facingDirection = m.pos.x < bear.pos.x ? -1 : 1;
    bear.target = m; bear.charging = null; bear.isReturning = false; bear.isWandering = false;
    if (inView(from) || inView(bear.pos)) gameState.visualEffects.push(new LeapEffect(bear, from, bear.pos));
    const c = { x: m.pos.x, y: m.pos.y }, dmg = bear.attack * groveMult(bear.pos) * BEAR_GUARD.mult;
    afterDelay(LEAP_DRAW.time * 0.7, () => {
        monsterGrid.forEachTouching(c, BEAR_GUARD.radius, o => {
            if (!o.isAlive) return;
            o.takeDamage(dmg);
            if (!o.isAlive) return;
            const k = normalizeVector({ x: o.pos.x - p.pos.x, y: o.pos.y - p.pos.y });
            o.knockVel = { x: k.x * BEAR_GUARD.knock, y: k.y * BEAR_GUARD.knock };
        });
        gameState.visualEffects.push(new BearGuardEffect(c));
        addShake(4);
        Sfx.play('slam');
    });
}
// 熊衛那一掌：一隻大熊掌從上往下蓋下來（棕色肉墊、四個趾墊、米白爪尖），蓋到地上揚起一圈土、裂開幾道短縫，掌印留一下再淡掉
const GUARD_PAW = { size: 1.9, drop: 34, press: 0.14, dust: '#A1887F', pad: '#8D6E63', padLight: '#D7CCC8', claw: '#F1EAD6' };
const getGuardPaw = spriteOnce(60, 64, g => {
    const P = GUARD_PAW;
    g.translate(30, 36); g.scale(1.5, 1.5);
    g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    for (const [tx, ty, a] of [[-12, -9, -0.5], [-4.5, -14, -0.15], [4.5, -14, 0.15], [12, -9, 0.5]]) {
        g.save(); g.translate(tx, ty); g.rotate(a);
        g.fillStyle = P.claw; g.beginPath(); g.moveTo(-1.6, -3.5); g.quadraticCurveTo(0, -9, 1.6, -3.5); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = P.pad; g.beginPath(); g.ellipse(0, 0, 3.8, 4.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.restore();
    }
    g.fillStyle = P.pad; g.beginPath(); g.ellipse(0, 4, 11, 8.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = P.padLight; g.beginPath(); g.ellipse(0, 5, 6, 4.2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.35)'; g.beginPath(); g.ellipse(-4, 0.5, 3, 1.6, -0.4, 0, Math.PI * 2); g.fill();
});
class BearGuardEffect extends TimedEffect {
    constructor(at) {
        super({ x: at.x, y: at.y }, BEAR_GUARD.time);
        this.cracks = Array.from({ length: 5 }, (_, i) => ({ a: i / 5 * Math.PI * 2 + Math.random() * 0.6, l: randomInRange(14, 24) }));
        spawnParticles(at.x, at.y + 6, GUARD_PAW.dust, 14, 110, 0.5, 4);
    }
    draw(ctx) {
        const P = GUARD_PAW, age = this.duration - this.life, k = Math.min(1, age / P.press), { x, y } = this.pos;
        const fade = Math.min(1, this.life / (this.duration * 0.5));
        ctx.save();
        ctx.globalAlpha = fade;
        if (k >= 1) {
            ctx.lineCap = 'round';
            for (const c of this.cracks) {
                ctx.beginPath(); ctx.moveTo(x + Math.cos(c.a) * 12, y + Math.sin(c.a) * 6); ctx.lineTo(x + Math.cos(c.a) * (12 + c.l), y + Math.sin(c.a) * (6 + c.l * 0.5));
                ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3; ctx.stroke();
            }
            ctx.strokeStyle = P.dust; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.ellipse(x, y, BEAR_GUARD.radius * (0.6 + 0.6 * Math.min(1, (age - P.press) / 0.2)), BEAR_GUARD.radius * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        }
        const s = P.size * (1.25 - 0.25 * k), w = 60 * s * 0.5, h = 64 * s * 0.5;
        ctx.drawImage(getGuardPaw(), x - w / 2, y - h * 0.65 - P.drop * (1 - k), w, h);
        ctx.restore();
    }
}

// ---------- 傳說「大熊座」：北斗七星一顆顆砸向熊身邊的怪 ----------
function castUrsa(bear, t) {
    const ms = [], rSq = URSA.reach * URSA.reach;
    monsterGrid.forEachInRadius(bear.pos, URSA.reach, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, bear.pos) <= rSq) ms.push(m); });
    ms.sort((a, b) => distanceSq(a.pos, bear.pos) - distanceSq(b.pos, bear.pos));
    if (!ms.length) ms.push(t);
    gameState.visualEffects.push(new UrsaEffect({ x: bear.pos.x, y: bear.pos.y - URSA.lift }, DIPPER.map((_, i) => ms[i % ms.length]), bear.attack * URSA.mult));
}
// 大熊座的樣子：熊頭上浮現北斗七星（淡金的星、細細的連線），停一下，七顆星照斗柄到斗口的順序一顆接一顆拖著光尾砸下去，落地炸一圈金白的光
class UrsaEffect extends TimedEffect {
    constructor(c, targets, dmg) {
        super(c, URSA.show + DIPPER.length * URSA.gap + URSA.fall + 0.3);
        this.dmg = dmg;
        this.stars = DIPPER.map(([dx, dy], i) => ({ x: c.x + dx * URSA.scale, y: c.y + dy * URSA.scale, m: targets[i], to: null, landed: false, at: URSA.show + i * URSA.gap }));
    }
    update(dt) {
        super.update(dt);
        const U = URSA, age = this.duration - this.life;
        for (const s of this.stars) {
            if (!s.to && age >= s.at) s.to = { x: s.m.pos.x, y: s.m.pos.y };
            if (s.landed || age < s.at + U.fall) continue;
            s.landed = true;
            monsterGrid.forEachTouching(s.to, U.radius, m => { if (m.isAlive) m.takeDamage(this.dmg); });
            addWorldFx({ kind: 'ring', x: s.to.x, y: s.to.y, r0: 6, r1: U.radius, life: 0.35, color: U.star, width: 5 });
            if (inView(s.to)) spawnParticles(s.to.x, s.to.y, U.star, 8, 90, 0.4, 2.5);
        }
    }
    draw(ctx) {
        const U = URSA, age = this.duration - this.life, show = Math.min(1, age / (U.show * 0.6)), glow = getGlowSprite(U.star);
        ctx.save();
        ctx.lineCap = 'round';
        // 還掛在天上的星之間的連線
        ctx.globalAlpha = show * 0.7;
        ctx.strokeStyle = U.line; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let i = 1; i < DIPPER_LINES.length; i++) {
            const a = this.stars[DIPPER_LINES[i - 1]], b = this.stars[DIPPER_LINES[i]];
            if (a.to || b.to) continue;
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        }
        ctx.stroke(); ctx.setLineDash([]);
        for (const s of this.stars) {
            if (s.landed) continue;
            let x = s.x, y = s.y;
            if (s.to) {
                const k = Math.min(1, (age - s.at) / U.fall), e = k * k;
                x = s.x + (s.to.x - s.x) * e; y = s.y + (s.to.y - s.y) * e;
                ctx.globalAlpha = 0.8;
                ctx.strokeStyle = U.line; ctx.lineWidth = 5;
                ctx.beginPath(); ctx.moveTo(s.x + (s.to.x - s.x) * Math.max(0, e - 0.35), s.y + (s.to.y - s.y) * Math.max(0, e - 0.35)); ctx.lineTo(x, y); ctx.stroke();
            }
            ctx.globalAlpha = show;
            ctx.drawImage(glow, x - 16, y - 16, 32, 32);
            drawStar(ctx, x, y, 7, U.star);
        }
        ctx.restore();
    }
}
// 五角星（深色描邊、淡金填色、中間一點白）
function drawStar(ctx, x, y, r, fill) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(x, y, r * 0.25, 0, Math.PI * 2); ctx.fill();
}

// ---------- 傳說「寄生」：怪身上發芽、結豆莢，爆開再射一顆種子 ----------
function plantSprout(m, dmg) {
    const d = druidState();
    if (m.sprouted || d.sprouts.length >= SPROUT.max) return;
    m.sprouted = true;
    d.sprouts.push({ m, t: 0, dmg, tilt: randomInRange(-0.35, 0.35) });
}
function updateSprouts(dt, d) {
    for (let i = d.sprouts.length - 1; i >= 0; i--) {
        const s = d.sprouts[i], m = s.m;
        if (!m.isAlive) { d.sprouts.splice(i, 1); m.sprouted = false; continue; }
        if ((s.t += dt) < SPROUT.grow) continue;
        d.sprouts.splice(i, 1);
        m.sprouted = false;
        const at = { x: m.pos.x, y: m.pos.y - m.imageHeight * 0.5 };
        m.takeDamage(s.dmg * SPROUT.mult);
        let best = null, bd = SPROUT.reach * SPROUT.reach;
        monsterGrid.forEachInRadius(m.pos, SPROUT.reach, o => {
            if (o === m || !o.isAlive || o.stealthed) return;
            const dd = distanceSq(o.pos, m.pos);
            if (dd < bd) { bd = dd; best = o; }
        });
        const t = best || (m.isAlive ? m : null);
        if (t) gameState.visualEffects.push(new SeedEffect(at, { x: t.pos.x, y: t.pos.y }, s.dmg, seedRadius()));
        if (inView(at)) gameState.visualEffects.push(new SproutPopEffect(at));
    }
}
// 寄生芽：從怪頭頂冒出來的一根綠莖、兩片葉子，莖頂一顆黃綠豆莢（深色描邊、縫線、亮部）；長大時整株從小放大，快爆時豆莢鼓脹抖動
const SPROUT_BOX = { x0: -9, y0: -24, w: 18, h: 25 }, SPROUT_RES = 3;
const getSproutSprite = spriteOnce(SPROUT_BOX.w * SPROUT_RES, SPROUT_BOX.h * SPROUT_RES, g => {
    const S = SPROUT;
    g.scale(SPROUT_RES, SPROUT_RES); g.translate(-SPROUT_BOX.x0, -SPROUT_BOX.y0);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE;
    g.lineWidth = 3.2; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-2, -6, 0, -12); g.stroke();
    g.strokeStyle = S.stem; g.lineWidth = 1.6; g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1;
    for (const side of [-1, 1]) {
        g.fillStyle = S.leaf;
        g.beginPath(); g.moveTo(0, -6); g.quadraticCurveTo(side * 5, -11, side * 8, -6); g.quadraticCurveTo(side * 4, -4, 0, -6); g.closePath(); g.fill(); g.stroke();
    }
    g.fillStyle = S.pod;
    g.beginPath(); g.moveTo(0, -11); g.bezierCurveTo(5, -13, 5, -21, 0, -23); g.bezierCurveTo(-5, -21, -5, -13, 0, -11); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = S.podDark; g.globalAlpha = 0.45;
    g.beginPath(); g.moveTo(0, -11); g.bezierCurveTo(5, -13, 5, -21, 0, -23); g.bezierCurveTo(2, -19, 2, -14, 0, -11); g.fill();
    g.globalAlpha = 1; g.strokeStyle = S.podDark; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, -12.5); g.lineTo(0, -21.5); g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 0.5)'; g.beginPath(); g.ellipse(-2, -18, 1, 2, 0.2, 0, Math.PI * 2); g.fill();
});
function drawSprouts(ctx, sprouts) {
    const B = SPROUT_BOX, img = getSproutSprite(), base = ctx.getTransform();
    for (const s of sprouts) {
        const m = s.m;
        if (!inView(m.pos)) continue;
        const k = s.t / SPROUT.grow, grow = Math.min(1, k * 2.5), shake = k > 0.75 ? Math.sin(worldTime * 50) * 0.12 * (k - 0.75) * 4 : 0;
        const sc = (0.5 + 0.7 * grow) * (k > 0.75 ? 1 + 0.25 * (k - 0.75) * 4 : 1);
        drawImageAt(ctx, base, img, m.pos.x, m.pos.y - m.imageHeight * 0.42, s.tilt + shake, sc, B.x0, B.y0, B.w, B.h);
    }
    ctx.setTransform(base);
}
// 豆莢爆開：兩半豆莢殼往兩邊翻飛、幾顆米白種籽散開、一圈淡綠的爆光
class SproutPopEffect extends TimedEffect {
    constructor(at) {
        super({ x: at.x, y: at.y - 14 }, SPROUT.pop);
        spawnParticles(at.x, at.y - 14, SPROUT.seed, 6, 80, 0.4, 2);
        spawnParticles(at.x, at.y - 14, SPROUT.leaf, 5, 60, 0.5, 2.5);
    }
    draw(ctx) {
        const S = SPROUT, k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
        for (const side of [-1, 1]) {
            ctx.save(); ctx.translate(x + side * 14 * k, y - 6 * k + 18 * k * k); ctx.rotate(side * (0.4 + 3 * k));
            ctx.fillStyle = S.pod;
            ctx.beginPath(); ctx.moveTo(0, 5); ctx.bezierCurveTo(side * 5, 3, side * 5, -4, 0, -6); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        ctx.strokeStyle = S.leaf; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, 6 + 18 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}

// ---------- 傳說「風滾草」：一團荊棘滾過戰場 ----------
function updateTumbles(dt, d, p) {
    const T = TUMBLE;
    if ((d.tumbleT -= dt) <= 0) {
        const m = monsterGrid.nearest(p.pos, T.dist);
        if (!m) d.tumbleT = 0.5;
        else {
            d.tumbleT = T.every;
            const dir = normalizeVector({ x: m.pos.x - p.pos.x, y: m.pos.y - p.pos.y });
            d.tumbles.push({ x: p.pos.x - dir.x * 10, y: p.pos.y - dir.y * 10, dx: dir.x, dy: dir.y, left: T.dist, hit: new Set(), rot: 0, t: 0, out: 0 });
        }
    }
    const dmg = seedDamage() * T.mult, S = DRUID.seed;
    for (let i = d.tumbles.length - 1; i >= 0; i--) {
        const w = d.tumbles[i];
        w.t += dt;
        if (w.left <= 0) { if ((w.out += dt) >= T.fade) d.tumbles.splice(i, 1); continue; }
        const step = Math.min(w.left, T.speed * dt);
        w.x += w.dx * step; w.y += w.dy * step; w.left -= step;
        w.rot += (w.dx < 0 ? -1 : 1) * T.spin * dt;
        monsterGrid.forEachTouching(w, T.radius, m => {
            if (!m.isAlive || w.hit.has(m)) return;
            w.hit.add(m);
            m.takeDamage(dmg);
            if (!m.isAlive || m instanceof BossMonster) return;
            m.applySlow(S.root, T.root); m.rootedUntil = worldTime + T.root;
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, BRAMBLE_THORN, 3, 50, 0.3, 2);
        });
        if (inView(w) && (frameNo + i) % 3 === 0) spawnParticles(w.x - w.dx * T.radius, w.y + T.radius * 0.6, T.dust, 1, 30, 0.4, 3);
    }
}
// 風滾草：一團乾枯的荊棘糾成一顆球（褐色枯枝、幾根綠藤、米白尖刺、深色描邊），邊滾邊轉、一蹦一蹦，地上一片影子
const TUMBLE_PX = 56, TUMBLE_RES = 2;
const getTumbleSprite = spriteOnce(TUMBLE_PX * TUMBLE_RES, TUMBLE_PX * TUMBLE_RES, g => {
    g.scale(TUMBLE_RES, TUMBLE_RES); g.translate(TUMBLE_PX / 2, TUMBLE_PX / 2);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const R = TUMBLE.radius, loops = [];
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; loops.push([a, R * (0.55 + 0.4 * ((i * 7) % 5) / 4)]); }
    g.fillStyle = 'rgba(93, 64, 55, 0.55)'; g.beginPath(); g.arc(0, 0, R * 0.85, 0, Math.PI * 2); g.fill();
    for (const [col, lw] of [[SHAPE_OUTLINE, 4], ['#8D6E63', 2.2]]) {
        g.strokeStyle = col; g.lineWidth = lw;
        for (const [a, r] of loops) { g.beginPath(); g.ellipse(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2, r, r * 0.45, a, 0, Math.PI * 2); g.stroke(); }
    }
    for (const [col, lw] of [[SHAPE_OUTLINE, 3.4], [BRAMBLE_VINE, 1.8]]) {
        g.strokeStyle = col; g.lineWidth = lw;
        for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; g.beginPath(); g.arc(0, 0, R * (0.5 + i * 0.15), a, a + 2.2); g.stroke(); }
    }
    g.fillStyle = BRAMBLE_THORN; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2 + 0.2, r = R * 0.92, c = Math.cos(a), n = Math.sin(a);
        g.beginPath(); g.moveTo(c * r - n * 2, n * r + c * 2); g.lineTo(c * (r + 6), n * (r + 6)); g.lineTo(c * r + n * 2, n * r - c * 2); g.closePath(); g.fill(); g.stroke();
    }
    g.fillStyle = 'rgba(255, 255, 255, 0.25)'; g.beginPath(); g.ellipse(-R * 0.35, -R * 0.4, R * 0.3, R * 0.16, -0.5, 0, Math.PI * 2); g.fill();
});
function drawTumbles(ctx, tumbles) {
    const T = TUMBLE, img = getTumbleSprite(), base = ctx.getTransform(), h = TUMBLE_PX / 2;
    for (const w of tumbles) {
        if (!inView(w)) continue;
        const hop = Math.abs(Math.sin(w.t * T.hopRate)) * T.hop;
        ctx.globalAlpha = 1 - w.out / T.fade;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath(); ctx.ellipse(w.x, w.y + T.radius * 0.8, T.radius * (1 - hop / 30), T.radius * 0.3, 0, 0, Math.PI * 2); ctx.fill();
        drawImageAt(ctx, base, img, w.x, w.y - hop, w.rot, 1, -h, -h, TUMBLE_PX, TUMBLE_PX);
        ctx.setTransform(base);
    }
    ctx.globalAlpha = 1;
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
    const dmg = seedDamage() * GREEN_MAN_SHARE, radius = seedRadius();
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
// 震波環是以熊為圓心的正圓（跟判定同一個圓；壓扁畫、照圓打的話上下的怪環還沒到就挨打）
const QUAKE_TIME = 0.55, QUAKE_EASE = 2;
// 環擴到碰到這隻怪的身體要幾秒
function quakeReach(m, c, R) {
    return ringReach(c, m, R, QUAKE_TIME, QUAKE_EASE);
}
class BearQuakeEffect extends TimedEffect {
    constructor(pos, radius) {
        super({ x: pos.x, y: pos.y }, QUAKE_TIME);
        this.radius = radius;
        this.cracks = Array.from({ length: QUAKE_CRACKS }, (_, i) => ({ a: i / QUAKE_CRACKS * Math.PI * 2 + Math.random() * 0.4, len: 0.6 + Math.random() * 0.35, bend: (Math.random() - 0.5) * 0.5 }));
        spawnParticles(pos.x, pos.y, QUAKE_DUST, 14, 120, 0.5, 3);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.radius, fade = 1 - k;
        ctx.save();
        // 地上的裂縫：先竄出去、再淡掉
        ctx.lineCap = 'round';
        const reach = Math.min(1, k * 3);
        for (const c of this.cracks) {
            const r = R * c.len * reach, mx = Math.cos(c.a + c.bend) * r * 0.5, my = Math.sin(c.a + c.bend) * r * 0.5;
            ctx.globalAlpha = fade;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + mx, y + my); ctx.lineTo(x + Math.cos(c.a) * r, y + Math.sin(c.a) * r);
            ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.5; ctx.stroke();
            ctx.strokeStyle = '#5D4037'; ctx.lineWidth = 1.6; ctx.stroke();
        }
        // 震波：土黃色的環
        const r = R * (1 - Math.pow(1 - k, QUAKE_EASE));
        ctx.globalAlpha = 0.85 * fade;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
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
// ---------- 熊抱：暈（Monster.stun）但不畫星星，記一份清單畫按在頭上的熊掌 ----------
function hugMonster(m, t) {
    if (!m.stun(t, { stars: false })) return;
    const list = druidState().hugged, cur = list.find(s => s.m === m);
    if (cur) cur.until = Math.max(cur.until, worldTime + t);
    else list.push({ m, until: worldTime + t, t0: worldTime });
}
// 熊抱：一隻熊掌從上面拍下來按住怪的頭（壓下去時怪被壓扁一點看不出來，用掌往下沉的那一下表現）
// 掌寬照怪的碰撞半徑（size 倍）算、最多 maxW：照圖寬算的話大隻的野豬頭上壓著一隻比牠還大的掌
const HUG_PAW = { size: 1.6, maxW: 26, drop: 14, pressTime: 0.12 };
function drawHugPaw(ctx, s) {
    const m = s.m, img = getHugPawSprite(), k = Math.min(1, (worldTime - s.t0) / HUG_PAW.pressTime);
    const w = Math.min(HUG_PAW.maxW, m.radius * HUG_PAW.size), h = w * HUG_PAW_H / HUG_PAW_W;
    const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.45 - HUG_PAW.drop * (1 - k);
    ctx.drawImage(img, x - w / 2, y - h * 0.75, w, h);
}
// 熊掌（掌心朝下壓）：棕色掌背、四顆腳趾、彎爪往下勾
const HUG_PAW_W = 40, HUG_PAW_H = 36, HUG_PAW_RES = 3;
const getHugPawSprite = spriteOnce(HUG_PAW_W * HUG_PAW_RES, HUG_PAW_H * HUG_PAW_RES, g => {
    g.scale(HUG_PAW_RES, HUG_PAW_RES);
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = ICON_OUTLINE;
    // 爪子先畫：從腳趾底下伸出來、往下勾
    g.fillStyle = BEAR_CLAW;
    for (const cx of [9, 16, 24, 31]) {
        g.beginPath(); g.moveTo(cx - 2.2, 25); g.quadraticCurveTo(cx - 1, 33, cx + 1.5, 34); g.quadraticCurveTo(cx + 1, 30, cx + 2.2, 25); g.closePath();
        g.lineWidth = 1.4; g.fill(); g.stroke();
    }
    g.lineWidth = 2;
    g.fillStyle = BEAR_FUR;
    g.beginPath(); g.ellipse(20, 15, 15, 11, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const [cx, cy] of [[8, 22], [15.5, 24.5], [24.5, 24.5], [32, 22]]) { g.beginPath(); g.ellipse(cx, cy, 4.4, 3.8, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    // 毛的暗面、亮面
    g.fillStyle = BEAR_FUR_DARK;
    g.beginPath(); g.ellipse(20, 19, 12, 5, 0, 0, Math.PI); g.fill();
    g.strokeStyle = BEAR_FUR_LIGHT; g.lineWidth = 1.4;
    g.beginPath(); g.arc(17, 12, 7, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
    for (const [cx, cy] of [[8, 21], [15.5, 23.5], [24.5, 23.5], [32, 21]]) { g.beginPath(); g.arc(cx - 0.8, cy - 0.6, 2, Math.PI * 1.1, Math.PI * 1.7); g.stroke(); }
});
const BEAR_FUR = '#8D6E63', BEAR_FUR_DARK = '#6D4C41', BEAR_FUR_LIGHT = '#BCAAA4', BEAR_CLAW = '#F5F0E6';
// 獵物：怪頭上一顆淡金色的狼爪印，慢慢呼吸（我方標記不用紅）
const PREY_MARK = { size: 13, lift: 10, color: '#FFE082', dark: '#C79A2E' };
function drawPreyMark(ctx, m) {
    const s = PREY_MARK.size * (1 + 0.08 * Math.sin(worldTime * 6 + m.pos.x)), x = m.pos.x, y = m.pos.y - m.imageHeight * 0.5 - PREY_MARK.lift;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (m.preyUntil - worldTime) * 2);
    ctx.drawImage(getGlowSprite(PREY_MARK.color), x - s, y - s, s * 2, s * 2);
    ctx.strokeStyle = ICON_OUTLINE; ctx.lineWidth = 1.5; ctx.fillStyle = PREY_MARK.color;
    ctx.beginPath(); ctx.ellipse(x, y + s * 0.2, s * 0.32, s * 0.27, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (const [dx, dy] of [[-0.36, -0.2], [-0.13, -0.4], [0.13, -0.4], [0.36, -0.2]]) { ctx.beginPath(); ctx.ellipse(x + dx * s, y + dy * s, s * 0.11, s * 0.14, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = PREY_MARK.dark;
    ctx.beginPath(); ctx.ellipse(x, y + s * 0.28, s * 0.16, s * 0.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
// 冬眠：睡著的熊頭上冒出一串越飄越大的 Z
const SLEEP_TINT = '#7986CB', SLEEP_Z = { count: 3, rise: 26, period: 1.6, size: 9, color: '#E8EAF6' };
function drawSleepZ(ctx, s) {
    ctx.save();
    ctx.font = `bold ${SLEEP_Z.size}px sans-serif`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    for (let i = 0; i < SLEEP_Z.count; i++) {
        const k = ((worldTime / SLEEP_Z.period) + i / SLEEP_Z.count) % 1, sz = 0.7 + k * 0.8;
        const x = s.pos.x + 8 + k * 12 + Math.sin(k * 6) * 3, y = s.pos.y - s.imageHeight * 0.4 - k * SLEEP_Z.rise;
        ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
        ctx.save(); ctx.translate(x, y); ctx.scale(sz, sz);
        ctx.lineWidth = 3; ctx.strokeStyle = ICON_OUTLINE; ctx.strokeText('Z', 0, 0);
        ctx.fillStyle = SLEEP_Z.color; ctx.fillText('Z', 0, 0);
        ctx.restore();
    }
    ctx.restore();
}
// 餓狼：一口咬下去，上下兩排白牙在怪身上合起來
class DevourEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, DEVOUR_TIME); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, close = Math.min(1, k / 0.4), { x, y } = this.pos, w = 16, gap = 9 * (1 - close);
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        ctx.strokeStyle = ICON_OUTLINE; ctx.lineWidth = 1.6; ctx.fillStyle = DEVOUR_TOOTH;
        for (const side of [-1, 1]) {
            const by = y + side * (gap + 2);
            ctx.beginPath(); ctx.moveTo(x - w, by); ctx.quadraticCurveTo(x, by + side * 7, x + w, by);
            ctx.lineWidth = 4; ctx.strokeStyle = ICON_OUTLINE; ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = DEVOUR_JAW; ctx.stroke();
            ctx.lineWidth = 1.4; ctx.strokeStyle = ICON_OUTLINE;
            for (let i = 0; i < 5; i++) {
                const tx = x - w * 0.8 + i * w * 0.4, ty = by + side * 2.5 * (1 - Math.abs(i - 2) / 3);
                ctx.beginPath(); ctx.moveTo(tx - 2.6, ty); ctx.lineTo(tx, ty - side * 6); ctx.lineTo(tx + 2.6, ty); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
const DEVOUR_TIME = 0.4, DEVOUR_TOOTH = '#FAFAFA', DEVOUR_JAW = '#90A4AE';
// 撲咬時腳下揚起的塵土：每隻狼每幾格噴一下
const POUNCE_DUST_FRAMES = 3;
// 落橡：一顆大橡實從樹冠掉下來砸在怪頭上（跟著怪走），落地彈一下、揚起一圈木屑
const ACORN_STAGGER = 0.12, ACORN_BOUNCE = 0.18;
class AcornDropEffect extends TimedEffect {
    constructor(m, dmg, delay) {
        super({ x: m.pos.x, y: m.pos.y }, delay + OAK_ACORN.fall + ACORN_BOUNCE);
        this.m = m; this.dmg = dmg; this.delay = delay; this.hit = false; this.spin = Math.random() * Math.PI * 2;
    }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.pos.x = this.m.pos.x; this.pos.y = this.m.pos.y; }
        const t = this.duration - this.life - this.delay;
        if (this.hit || t < OAK_ACORN.fall) return;
        this.hit = true;
        if (this.m.isAlive) this.m.takeDamage(this.dmg);
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y - this.m.imageHeight * 0.3, ACORN_CHIP, 5, 60, 0.35, 2);
    }
    draw(ctx) {
        const t = this.duration - this.life - this.delay;
        if (t < 0) return;
        const head = this.pos.y - this.m.imageHeight * 0.4;
        let y, a;
        if (t < OAK_ACORN.fall) { const k = t / OAK_ACORN.fall; y = head - OAK_ACORN.drop * (1 - k * k); a = this.spin + k * 3; }
        else { const k = (t - OAK_ACORN.fall) / ACORN_BOUNCE; y = head - Math.sin(k * Math.PI) * 10; a = this.spin + 3 + k * 2; ctx.globalAlpha = 1 - k; }
        // 地上先有一塊影子，越掉越近越深
        ctx.save();
        ctx.globalAlpha *= 0.3;
        ctx.fillStyle = ICON_OUTLINE;
        ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y + this.m.radius * 0.5, 6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        const img = getOakAcornSprite(), s = OAK_ACORN_SIZE;
        ctx.save();
        ctx.translate(this.pos.x, y); ctx.rotate(Math.sin(a) * 0.5);
        ctx.drawImage(img, -s / 2, -s / 2, s, s);
        ctx.restore();
        ctx.globalAlpha = 1;
    }
}
const ACORN_CHIP = '#A1887F', OAK_ACORN_SIZE = 18, OAK_ACORN_RES = 4;
// 飛葉的畫法：從樹冠 launch 倍圖高的地方甩出；橡葉（getBladeLeafSprite，w×h，畫在 drawW 寬）每秒轉 spin 圈；
// 身後拖一道割過去的光痕（trail 長、根部 trailW 粗、越後面越細越淡）；外面一層 glow 大的淡綠光；打中的怪噴 chips 片碎葉
const LEAF_FX = { launch: 0.55, w: 24, h: 14, res: 4, drawW: 26, spin: 2.5, trail: 46, trailW: 5, trailCore: 0.45, trailAlpha: 0.75, glow: 34, glowAlpha: 0.45, chips: 4, fade: 0.12 };
const BLADE_LEAF_DARK = '#558B2F', BLADE_LEAF_VEIN = '#DCEDC8', BLADE_LEAF_STEM = '#6D4C41', BLADE_TRAIL = '#E6EE9C';
// 橡葉：形狀照 icons.js 的 oakLeafEdge（圖示同一份），下半邊暗一階、中脈和側脈、葉柄、一點亮部
// 貼圖座標（w×h）裡的畫法：葉柄長 stem、葉尖留 tip、上下留 pad，邊緣切 N 段；各線寬；亮部在葉長 shineAt、往上半寬 shineUp 處
const LEAF_SPRITE = { stem: 4, tip: 1.5, pad: 1.2, N: 48, stemOutline: 2.2, stemW: 1, outlineW: 1.1, midribW: 0.8, veinW: 0.55,
    shineAt: 0.4, shineUp: 0.45, shineRx: 2.6, shineRy: 0.9, shineTilt: -0.1 };
const getBladeLeafSprite = spriteOnce(LEAF_FX.w * LEAF_FX.res, LEAF_FX.h * LEAF_FX.res, g => {
    const S = LEAF_SPRITE, { w, h } = LEAF_FX, cy = h / 2, x0 = S.stem, x1 = w - S.tip, half = h / 2 - S.pad, N = S.N;
    g.scale(LEAF_FX.res, LEAF_FX.res);
    g.lineJoin = 'round'; g.lineCap = 'round';
    const edge = t => half * oakLeafEdge(t);
    const outline = () => {
        g.beginPath(); g.moveTo(x0, cy);
        for (let i = 1; i <= N; i++) { const t = i / N; g.lineTo(x0 + (x1 - x0) * t, cy - edge(t)); }
        for (let i = N - 1; i >= 0; i--) { const t = i / N; g.lineTo(x0 + (x1 - x0) * t, cy + edge(t)); }
        g.closePath();
    };
    // 葉柄
    g.strokeStyle = ICON_OUTLINE; g.lineWidth = S.stemOutline; g.beginPath(); g.moveTo(0.8, cy + 0.6); g.lineTo(x0 + 1, cy); g.stroke();
    g.strokeStyle = BLADE_LEAF_STEM; g.lineWidth = S.stemW; g.beginPath(); g.moveTo(0.8, cy + 0.6); g.lineTo(x0 + 1, cy); g.stroke();
    outline(); g.fillStyle = LEAF_GREEN; g.fill();
    g.save(); outline(); g.clip(); g.fillStyle = BLADE_LEAF_DARK; g.fillRect(0, cy, w, h); g.restore();
    outline(); g.strokeStyle = ICON_OUTLINE; g.lineWidth = S.outlineW; g.stroke();
    // 中脈、側脈（朝葉尖斜出去）
    g.strokeStyle = BLADE_LEAF_VEIN; g.lineWidth = S.midribW;
    g.beginPath(); g.moveTo(x0 + 0.5, cy); g.lineTo(x1 - 1.5, cy); g.stroke();
    g.lineWidth = S.veinW;
    for (let i = 1; i <= OAK_LEAF.lobes; i++) {
        const t = (i - 0.5) / OAK_LEAF.lobes, x = x0 + (x1 - x0) * t * OAK_LEAF.veinSpread, e = edge(t) * OAK_LEAF.veinIn;
        g.beginPath(); g.moveTo(x, cy); g.lineTo(x + e * OAK_LEAF.veinLean, cy - e); g.moveTo(x, cy); g.lineTo(x + e * OAK_LEAF.veinLean, cy + e); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath(); g.ellipse(x0 + (x1 - x0) * S.shineAt, cy - half * S.shineUp, S.shineRx, S.shineRy, S.shineTilt, 0, Math.PI * 2); g.fill();
});
class LeafBladeEffect extends TimedEffect {
    constructor(from, dir, len, dmg) {
        super(from, len / LEAF_BLADE.speed);
        this.dir = dir; this.dmg = dmg; this.hit = new Set(); this.from = { x: from.x, y: from.y }; this.spin = Math.random() * Math.PI * 2;
    }
    update(dt) {
        const x0 = this.pos.x, y0 = this.pos.y;
        super.update(dt);
        const step = LEAF_BLADE.speed * dt;
        this.pos.x += this.dir.x * step; this.pos.y += this.dir.y * step;
        // 這一格飛過的那一段：轉著的葉子（半徑 drawW / 2）碰到身體的怪各挨一次
        const cx = (x0 + this.pos.x) / 2, cy = (y0 + this.pos.y) / 2, w = LEAF_FX.drawW / 2;
        monsterGrid.forEachTouching({ x: cx, y: cy }, step / 2 + w, m => {
            if (!m.isAlive || m.stealthed || this.hit.has(m)) return;
            const ax = m.pos.x - x0, ay = m.pos.y - y0, along = Math.max(0, Math.min(step, ax * this.dir.x + ay * this.dir.y));
            const px = x0 + this.dir.x * along - m.pos.x, py = y0 + this.dir.y * along - m.pos.y;
            if (px * px + py * py > (w + m.radius) ** 2) return;
            this.hit.add(m);
            m.takeDamage(this.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - m.imageHeight * 0.3, LEAF_GREEN, LEAF_FX.chips, 70, 0.35, 2);
        });
    }
    draw(ctx) {
        const F = LEAF_FX, age = this.duration - this.life, { x, y } = this.pos, d = this.dir;
        if (!inView(this.pos)) return;
        ctx.save();
        const base = Math.min(1, this.life / F.fade);
        // 割過去的光痕：從葉子往回拉一道楔形（根部粗、尾巴尖），外層淡黃綠、裡面一條白芯
        const len = Math.min(F.trail, age * LEAF_BLADE.speed), nx = -d.y, ny = d.x, tx = x - d.x * len, ty = y - d.y * len;
        for (const [col, wk, al] of [[BLADE_TRAIL, 1, F.trailAlpha], ['#FFFFFF', F.trailCore, F.trailAlpha]]) {
            const hw = F.trailW * wk / 2;
            ctx.globalAlpha = base * al; ctx.fillStyle = col;
            ctx.beginPath(); ctx.moveTo(x + nx * hw, y + ny * hw); ctx.lineTo(tx, ty); ctx.lineTo(x - nx * hw, y - ny * hw); ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = base * F.glowAlpha;
        ctx.drawImage(getGlowSprite(LEAF_LIGHT), x - F.glow / 2, y - F.glow / 2, F.glow, F.glow);
        ctx.globalAlpha = base;
        const dw = F.drawW, dh = dw * F.h / F.w;
        ctx.translate(x, y); ctx.rotate(this.spin + age * F.spin * Math.PI * 2);
        ctx.drawImage(getBladeLeafSprite(), -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
    }
}
// 橡實：飽滿的褐色堅果、格紋的殼斗、一截果梗和一片葉子（荊棘種子是帶刺的綠色種球，兩個分得開）
const getOakAcornSprite = spriteOnce(OAK_ACORN_SIZE * OAK_ACORN_RES, OAK_ACORN_SIZE * OAK_ACORN_RES, g => {
    g.scale(OAK_ACORN_RES, OAK_ACORN_RES);
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = ICON_OUTLINE; g.lineWidth = 1.2;
    // 堅果
    g.fillStyle = '#B07A4A';
    g.beginPath(); g.moveTo(3.5, 8); g.bezierCurveTo(3.5, 14, 7, 17, 9, 17.2); g.bezierCurveTo(11, 17, 14.5, 14, 14.5, 8); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#8A5A33';
    g.beginPath(); g.moveTo(11.5, 8.5); g.bezierCurveTo(13.5, 12, 12, 15.5, 9.5, 16.6); g.bezierCurveTo(11, 14, 11.5, 11, 11.5, 8.5); g.fill();
    g.strokeStyle = '#E8C9A0'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(5.8, 10); g.quadraticCurveTo(5.8, 13.5, 7.6, 15); g.stroke();
    // 殼斗：深褐色帽子＋交叉格紋
    g.strokeStyle = ICON_OUTLINE; g.lineWidth = 1.2; g.fillStyle = '#5D4037';
    g.beginPath(); g.moveTo(2.4, 8.6); g.bezierCurveTo(2.4, 3.6, 15.6, 3.6, 15.6, 8.6); g.quadraticCurveTo(9, 10, 2.4, 8.6); g.closePath(); g.fill(); g.stroke();
    g.save(); g.clip();
    g.strokeStyle = '#8D6E63'; g.lineWidth = 0.6;
    for (let i = -3; i <= 4; i++) { g.beginPath(); g.moveTo(2 + i * 2.4, 3); g.lineTo(6 + i * 2.4, 10); g.stroke(); g.beginPath(); g.moveTo(6 + i * 2.4, 3); g.lineTo(2 + i * 2.4, 10); g.stroke(); }
    g.restore();
    // 果梗、葉子
    g.strokeStyle = ICON_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(9, 5); g.quadraticCurveTo(9.5, 2.5, 11, 1.6); g.stroke();
    g.fillStyle = '#7CB342'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(10.5, 2.4); g.quadraticCurveTo(14.5, 0, 16.6, 3.2); g.quadraticCurveTo(13.5, 4.4, 10.5, 2.4); g.closePath(); g.fill(); g.stroke();
});
// 熊之林：倒下的橡樹原地站起一隻不佔林地的熊
function groveBear(at) {
    const p = gameState.player;
    if (!p) return;
    const b = new Bear(at.x, at.y, gameState.units.Bear.level, p);
    b.pup = true;
    b.refreshStats();
    b.currentHealth = b.maxHealth;
    gameState.summons.push(b);
    if (!inView(at)) return;
    addWorldFx({ kind: 'leaves', x: at.x, y: at.y, r: 40, count: 10, spin: Math.PI * 2, seed: Math.random() * 6, life: 0.7 });
    spawnFloatText(at.x, at.y - 26, '熊之林', '#D7CCC8', 12, 1.0, 'groveBears');
}
// ---------- 雙流派「荊棘狼」：狼咬到的怪被藤蔓纏住（首領不吃控制） ----------
function thornSnare(m) {
    if (!m.isAlive) return;
    if (m instanceof BossMonster) { m.showImmune(); return; }
    const fresh = !(m.rootedUntil > worldTime);
    m.applySlow(DRUID.seed.root, THORN_WOLF_ROOT);
    m.rootedUntil = Math.max(m.rootedUntil || 0, worldTime + THORN_WOLF_ROOT);
    if (fresh) showVines(m, THORN_WOLF_ROOT);
}
function showVines(m, t) {
    if (inView(m.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new VineSnareEffect(m, t));
}
// 藤蔓從怪腳下竄出來綁住牠（荊棘狼、盤根）
class VineSnareEffect extends TimedEffect {
    constructor(m, t) { super(m.pos, t); this.m = m; }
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
        this.acornT = Math.random() * OAK_ACORN.every;
        this.leafT = Math.random() * LEAF_BLADE.every;
        this.rootT = 0;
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
    get treant() { return bl('forestAwaken') && this.stage >= DRUID.maxStage; }
    computeStats() {
        super.computeStats();
        const k = 1 + (this.stage || 0) * DRUID.stageBonus;
        this.maxHealth = Math.round(this.maxHealth * k);
        // 橡樹本身不打人（baseAttack 0）：這是落橡、樹人用的攻擊力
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
        // 祝福「樹蔭」：橡樹自己回血（沒有時林子在第 20 波後被砍光），身邊的野獸也回
        const heal = blessVal('oakHeal');
        if (heal > 0 && this.currentHealth < this.maxHealth) {
            this.currentHealth = Math.min(this.maxHealth, this.currentHealth + this.maxHealth * heal * dt);
            // 回血中的樹冠飄出幾片新葉
            if (Math.random() < OAK_REGEN_LEAF_CHANCE && inView(this.pos)) spawnParticles(this.pos.x + randomInRange(-1, 1) * this.radius, this.pos.y - this.imageHeight * 0.6, OAK_REGEN_LEAF, 1, 25, 0.8, 3);
        }
        if (heal > 0) {
            const rSq = OAK_HEAL_RADIUS * OAK_HEAL_RADIUS;
            summonGrid.forEachInRadius(this.pos, OAK_HEAL_RADIUS, s => { if (s.isAlive && s instanceof Beast && distanceSq(s.pos, this.pos) <= rSq) s.currentHealth = Math.min(s.maxHealth, s.currentHealth + s.maxHealth * heal * dt); });
        }
        this.dropAcorns(dt);
        if (bl('leafBlade')) this.throwLeaf(dt);
        if (bl('oakOwl')) this.sendOwls(dt);
        if (bl('oakRoots')) this.grabAttackers(dt);
        this.groveTimers(dt);
        if (this.sapling && (this.life -= dt) <= 0) { this.wither(); return; }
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
    // 落橡：樹冠底下最近的幾隻怪各掉一顆
    dropAcorns(dt) {
        this.acornT -= dt;
        if (this.acornT > 0) return;
        const reach = OAK_ACORN.reach, reachSq = reach * reach, near = [];
        monsterGrid.forEachInRadius(this.pos, reach, m => { if (m.isAlive && !m.stealthed) { const dd = distanceSq(m.pos, this.pos); if (dd <= reachSq) near.push({ m, dd }); } });
        if (!near.length) { this.acornT = 0; return; }
        this.acornT = OAK_ACORN.every;
        near.sort((a, b) => a.dd - b.dd);
        // 只剩一隻（首領）時每顆都砸牠
        for (let i = 0, n = acornCount(); i < n; i++) gameState.visualEffects.push(new AcornDropEffect(near[i % near.length].m, this.attack, i * ACORN_STAGGER));
    }
    // 林鴞：規則見 OAK_OWL；沒有怪就等，有怪馬上飛
    sendOwls(dt) {
        if ((this.owlT = (this.owlT || 0) - dt) > 0) return;
        const from = { x: this.pos.x, y: this.pos.y - this.imageHeight * LEAF_FX.launch }, ms = pickFar(this.pos, OAK_OWL.reach, 0, owlCount(), null);
        if (!ms.length) { this.owlT = 0; return; }
        this.owlT = OAK_OWL.every;
        ms.forEach((m, i) => gameState.visualEffects.push(new OwlSwoopEffect(from, m, this.attack * OAK_OWL.mult, i * OAK_OWL.stagger)));
    }
    // 飛葉：樹冠底下最近的那隻，朝牠甩一片；沒有怪就等，有怪馬上甩
    throwLeaf(dt) {
        this.leafT -= dt;
        if (this.leafT > 0) return;
        const m = monsterGrid.nearest(this.pos, OAK_ACORN.reach);
        if (!m) { this.leafT = 0; return; }
        this.leafT = LEAF_BLADE.every;
        const from = { x: this.pos.x, y: this.pos.y - this.imageHeight * LEAF_FX.launch };
        gameState.visualEffects.push(new LeafBladeEffect(from, normalizeVector({ x: m.pos.x - from.x, y: m.pos.y - from.y }), leafBladeLen(), this.attack * LEAF_BLADE.mult));
        introduceOnce('leafBlade', '飛葉', '橡樹甩出飛葉，割穿一整排怪', SCHOOLS.grove.color, 'leafBlade');
    }
    // 盤根：正在打這棵樹的怪被樹根纏住。直接看「目標是不是這棵樹」逐隻找，不用格子：遠程怪的攻擊距離到 190，搜尋半徑要夠大才找得到
    grabAttackers(dt) {
        this.rootT -= dt;
        if (this.rootT > 0) return;
        this.rootT = OAK_ROOTS.scan;
        const t = oakRootTime(), reach = this.radius + OAK_ROOTS.reach;
        for (const m of gameState.monsters) {
            if (!m.isAlive || m.target !== this || m instanceof BossMonster || m.oakRootFree > worldTime) continue;
            if (distanceSq(m.pos, this.pos) > (reach + m.radius + Math.sqrt(m.attackRangeSq)) ** 2) continue;
            m.stun(t, { stars: false });
            m.oakRootFree = worldTime + t + OAK_ROOTS.immune;
            showVines(m, t);
        }
    }
    // 掃枝、松鼠、鍬形蟲的計時（紮根的你也走這裡）
    groveTimers(dt) {
        if (bl('oakSwing') && (this.swingT = (this.swingT ?? Math.random() * OAK_SWING.every) - dt) <= 0) {
            if (monsterGrid.nearest(this.pos, OAK_SWING.r + 20)) { this.swingT = OAK_SWING.every; oakSwing(this); } else this.swingT = 0.3;
        }
        if (bl('squirrel') && (this.squirrelT = (this.squirrelT ?? Math.random() * SQUIRREL.every) - dt) <= 0) {
            const m = monsterGrid.nearest(this.pos, SQUIRREL.find);
            if (m) { this.squirrelT = SQUIRREL.every; releaseSquirrel(this, m); } else this.squirrelT = 0.5;
        }
        if (bl('stagBeetle') && (this.beetleT = (this.beetleT ?? Math.random() * STAG_BEETLE.every) - dt) <= 0) {
            if (monsterGrid.nearest(this.pos, STAG_BEETLE.find)) { this.beetleT = STAG_BEETLE.every; releaseBeetles(this); } else this.beetleT = 0.5;
        }
    }
    // 樹苗撐完：縮回土裡，不算橡樹倒下（不觸發熊之林、不斷四季常青）
    wither() {
        this.isAlive = false;
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, '#AED581', 10, 60, 0.5, 3);
    }
    takeDamage(amount, src) {
        if (!this.isAlive) return;
        this.attackedT = DRUID.attackedTime;
        if (bl('deadwood') && src && src.isAlive) dropDeadwood(this, src);
        // 世界樹：最老的那棵不會死，在德魯伊腳邊重新長成樹苗（原地不死的話，怪會圍著它啃到這一波永遠打不完）
        if (bl('yggdrasil') && this.currentHealth - amount <= 0 && this === eldestOak() && gameState.player) {
            spawnParticles(this.pos.x, this.pos.y, '#C5E1A5', 20, 90, 0.7, 3);
            const p = gameState.player;
            this.anchor = { x: p.pos.x, y: p.pos.y }; this.pos.x = p.pos.x; this.pos.y = p.pos.y;
            this.age = 0; this.syncStage(); this.currentHealth = this.maxHealth;
            this.target = null;
            spawnFloatText(this.pos.x, this.pos.y - 30, '世界樹', '#C5E1A5', 13, 1.2, 'yggdrasil');
            return;
        }
        super.takeDamage(amount);
    }
    die() {
        if (!this.isAlive) return;
        if (this.sapling) { this.wither(); return; }
        this.isAlive = false;
        if (!this.free) gameState.units.SacredOak.count--;
        druidState().oakLostThisWave = true;
        onSummonDeath(this);
        if (bl('groveBears')) groveBear(this.pos);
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
    constructor(x, y, config, level) {
        // 跟隨、回防、傳送都以「家」為準（見 DRUID.homeRadius）
        super(x, y, config, level, druidState().home);
        this.uid = ++beastSeq;
        this.age = 0;
        this.stage = 0;
        this.slamT = BEAR_SLAM_EVERY;
        this.chargeT = BEAR_CHARGE.every * Math.random();
        this.charging = null;
        this.lastTarget = null;
        this.bites = 0;
        this.sleepT = 0;
        this.sleepReady = 0;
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
        const k = (1 + (this.stage || 0) * DRUID.stageBonus) * (this.king ? RES_KING_MULT : 1);
        this.maxHealth = Math.round(this.maxHealth * k);
        this.attack *= k;
        this.drawScale = (0.85 + 0.08 * (this.stage || 0)) * (this.king ? RES_KING_SCALE : 1) * (this.pup ? PUP_SCALE : 1) * (this.bigBear ? BEAR_GIANT.scale : 1);
        if (this.pup) { this.tint = PUP_TINT; this.tintStrength = PUP_TINT_STRENGTH; }
        if (this.king) { this.tint = '#FFD54F'; this.tintStrength = 0.35; }
        if (this.spirited) { this.tint = '#B388FF'; this.tintStrength = 0.5; }
        if (this.sleepT > 0) { this.tint = SLEEP_TINT; this.tintStrength = 0.4; }
    }
    update(dt, monsters, summons, player) {
        if (!this.isAlive) return;
        if (this.stage < DRUID.maxStage) {
            const before = Math.floor(this.age / DRUID.growEvery);
            this.age += dt * growthRate();
            if (Math.floor(this.age / DRUID.growEvery) !== before) this.syncStage();
        }
        // 冬眠：原地睡著慢慢回滿，醒來前不動不打
        if (this.sleepT > 0) {
            this.tickFlash(dt);
            this.currentHealth = Math.min(this.maxHealth, this.currentHealth + this.maxHealth * (1 - BEAR_SLEEP.hp) / BEAR_SLEEP.time * dt);
            this.sleepT -= dt;
            if (this.sleepT <= 0) { this.currentHealth = this.maxHealth; this.refreshStats(); }
            return;
        }
        if (this.config.type === 'Bear') this.bearTimers(dt);
        if (this.config.type === 'Bear' && bl('bearCharge') && this.charge(dt)) return;
        if (this.config.type === 'Wolf' && this.ambush(dt)) return;
        // 狼的本能：看到首領的預警、地上的毒池與詛咒地面就先跳出圈外，炸完再撲回去（同長槍兵）。動作看得到，不用寫在卡上（docs/balance.md 第七節第 11 條）。
        // 不躲的話最後兩波首領的範圍招一下炸光整群狼，補一隻死一隻，點滿專心狼群打最終首領時場上一隻狼都沒有
        if (this.config.type === 'Wolf' && this.lick(dt)) return;
        if (this.config.type === 'Wolf') {
            const out = dangerExit(this.pos, WOLF_DODGE_MARGIN);
            if (out) {
                const dx = out.x - this.pos.x, dy = out.y - this.pos.y, d = Math.hypot(dx, dy) || 1, step = Math.min(d, this.moveSpeed * WOLF_POUNCE.speed * dt);
                this.pos.x += dx / d * step; this.pos.y += dy / d * step;
                if (Math.abs(dx) > 0.5) this.facingDirection = dx > 0 ? 1 : -1;
                return;
            }
            this.guardHero(); this.huntPrey();
        }
        // 撲咬：還沒咬過的新目標在撲擊距離內就撲過去
        const pounce = this.config.type === 'Wolf' && bl('wolfPounce') && this.target && this.target.isAlive && this.target !== this.lastTarget
            && distanceSq(this.pos, this.target.pos) <= WOLF_POUNCE.reach * WOLF_POUNCE.reach;
        if (!pounce) { super.update(dt, monsters, summons, player); return; }
        const speed = this.moveSpeed;
        this.moveSpeed *= WOLF_POUNCE.speed;
        super.update(dt, monsters, summons, player);
        this.moveSpeed = speed;
        if (inView(this.pos) && (frameNo + this.uid) % POUNCE_DUST_FRAMES === 0) spawnParticles(this.pos.x, this.pos.y + this.radius * 0.6, WOLF_POUNCE_COLOR, 2, 30, 0.25, 2);
    }
    // 熊衝：衝的途中一直往前跑、撞到誰拍誰（一隻只拍一次），跑完才回去照常打；回傳這一格是不是在衝
    charge(dt) {
        const C = BEAR_CHARGE;
        if (!this.charging) {
            if ((this.chargeT -= dt) > 0) return false;
            let best = null, bd = C.range * C.range;
            monsterGrid.forEachInRadius(this.pos, C.range, m => {
                if (!m.isAlive || m.stealthed) return;
                const dd = distanceSq(m.pos, this.pos);
                if (dd >= C.min * C.min && dd < bd) { bd = dd; best = m; }
            });
            if (!best) { this.chargeT = 0.5; return false; }
            this.chargeT = bearChargeEvery();
            const dir = normalizeVector({ x: best.pos.x - this.pos.x, y: best.pos.y - this.pos.y });
            this.charging = { dir, left: Math.sqrt(bd) + C.overshoot, hit: new Set() };
            this.facingDirection = dir.x < 0 ? -1 : 1;
        }
        const c = this.charging, step = Math.min(c.left, C.speed * dt), r = this.radius + C.hit, dmg = this.attack * C.mult * groveMult(this.pos);
        this.pos.x += c.dir.x * step; this.pos.y += c.dir.y * step; c.left -= step;
        monsterGrid.forEachTouching(this.pos, r, m => {
            if (!m.isAlive || c.hit.has(m)) return;
            c.hit.add(m);
            m.takeDamage(dmg);
            this.healFromDamage(dmg);
            if (inView(m.pos)) { const fx = getVisualEffectFromPool(SlashEffect); if (fx) { fx.init(this.pos, m.pos); gameState.visualEffects.push(fx); } }
        });
        if (inView(this.pos) && (frameNo + this.uid) % C.dustFrames === 0) spawnParticles(this.pos.x - c.dir.x * this.radius, this.pos.y + this.radius * 0.6, C.dust, 2, 40, 0.35, 3);
        if (c.left <= 0) this.charging = null;
        this.tickFlash(dt);
        return true;
    }
    lick(dt) {
        if (!this.licking) {
            if (this.currentHealth >= this.maxHealth * WOLF_LICK.leave) return false;
            this.licking = true;
            this.tendPending = bl('wolfTend') > 0;
            introduceOnce('wolfLick', '舔傷', '受重傷的狼會退回你身邊舔傷口，好了再撲回去', SCHOOLS.pack.color, 'pack');
        }
        this.currentHealth = Math.min(this.maxHealth, this.currentHealth + this.maxHealth * WOLF_LICK.regen * dt);
        if (this.currentHealth >= this.maxHealth * WOLF_LICK.back) { this.licking = false; return false; }
        this.target = null; this.tickFlash(dt);
        const home = this.playerTransform.pos, dx = home.x - this.pos.x, dy = home.y - this.pos.y, d = Math.hypot(dx, dy) || 1;
        if (this.tendPending && d <= WOLF_LICK.near * 1.5) wolfTend(this);
        if (d > WOLF_LICK.near) {
            const step = Math.min(d - WOLF_LICK.near, this.moveSpeed * dt);
            this.pos.x += dx / d * step; this.pos.y += dy / d * step;
            if (Math.abs(dx) > 0.5) this.facingDirection = dx > 0 ? 1 : -1;
        }
        if (Math.random() < WOLF_LICK.leafChance && inView(this.pos)) spawnParticles(this.pos.x, this.pos.y - this.radius, WOLF_LICK.leaf, 1, 20, 0.6, 2);
        return true;
    }
    guardHero() {
        const p = gameState.player;
        if (!p || !p.isAlive) return;
        // 追著的那隻每格重設成目標：一般的找怪範圍（targetSearchRadius）比血瞳停的距離短，不重設的話跑到一半就被放掉
        const g = this.guarding;
        if (g && g.isAlive && g.wolfGuard === this && g.target === p && distanceSq(g.pos, p.pos) <= WOLF_GUARD.reach * WOLF_GUARD.reach) {
            g.wolfGuardUntil = worldTime + WOLF_GUARD.hold;
            this.target = g; this.isReturning = false; this.isWandering = false;
            return;
        }
        this.guarding = null;
        if ((frameNo + this.uid) % TARGET_SEARCH_FRAMES) return;
        let best = null, bd = WOLF_GUARD.reach * WOLF_GUARD.reach;
        monsterGrid.forEachInRadius(p.pos, WOLF_GUARD.reach, m => {
            if (!m.isAlive || m.target !== p || (m.config.attackRange || 0) < WOLF_GUARD.minRange) return;
            if (m.wolfGuard && m.wolfGuard.isAlive && m.wolfGuardUntil > worldTime) return;
            const dd = distanceSq(m.pos, p.pos);
            if (dd < bd) { bd = dd; best = m; }
        });
        if (!best) return;
        best.wolfGuard = this; best.wolfGuardUntil = worldTime + WOLF_GUARD.hold; this.guarding = best;
        this.target = best; this.isReturning = false; this.isWandering = false;
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y - this.radius, WOLF_GUARD.color, 5, 60, 0.3, 2);
        introduceOnce('wolfGuard', '護主', '朝你射擊的怪會被狼撲過去咬', SCHOOLS.pack.color, 'pack');
    }
    // 獵物：身邊有獵物、手上咬的不是獵物，就改咬最近的獵物
    huntPrey() {
        if (!bl('wolfMark') || (this.target && this.target.preyUntil > worldTime) || (frameNo + this.uid) % TARGET_SEARCH_FRAMES) return;
        let best = null, bd = WOLF_MARK.reach * WOLF_MARK.reach;
        monsterGrid.forEachInRadius(this.pos, WOLF_MARK.reach, m => {
            if (!m.isAlive || !(m.preyUntil > worldTime)) return;
            const dd = distanceSq(m.pos, this.pos);
            if (dd < bd) { bd = dd; best = m; }
        });
        if (best) { this.target = best; this.isReturning = false; this.isWandering = false; }
    }
    // chain：這是連撲的第幾口（一般攻擊是 0）
    attackTarget(chain = 0) {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const type = this.config.type;
        let dmg = this.attack * groveMult(this.pos) * (1 + festivalStrength('beltane') * FEST_BELTANE_DMG);
        if (type === 'Wolf') {
            if (bl('wolfClaw')) afflictMonster(t, 'claw', dmg * blessVal('wolfClaw') * DOT_TICK, WOLF_CLAW.time);
            if (bl('wolfPounce') && t !== this.lastTarget) {
                dmg *= 1 + blessVal('wolfPounce');
                if (inView(t.pos)) spawnParticles(t.pos.x, t.pos.y, WOLF_POUNCE_COLOR, 6, 80, 0.3, 2);
            }
            if (bl('wolfMark') && t.preyUntil > worldTime) dmg *= 1 + blessVal('wolfMark');
            if (this.huntBite) dmg *= PACK_HUNT.mult;
            if (bl('thornWolves')) thornSnare(t);
        }
        if (type === 'Bear' && this.whetLeft > 0) {
            dmg *= BEAR_WHET.mult;
            this.whetLeft--;
            if (inView(t.pos)) gameState.visualEffects.push(new ClawRakeEffect(t, this.facingDirection));
        }
        this.lastTarget = t;
        // 餓狼：殘血的一口咬死
        if (type === 'Wolf' && bl('hungryWolf') && t.currentHealth - dmg <= t.maxHealth * HUNGRY_WOLF) {
            dmg = t.currentHealth;
            if (inView(t.pos)) gameState.visualEffects.push(new DevourEffect(t.pos));
        }
        t.takeDamage(dmg);
        this.healFromDamage(dmg);
        if (type === 'Bear' && bl('bearHoney') && !t.isAlive) {
            this.currentHealth = Math.min(this.maxHealth, this.currentHealth + this.maxHealth * blessVal('bearHoney'));
            if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y - this.radius, HONEY_DROP, HONEY_DROPS, 50, 0.6, 3);
        }
        if (type === 'Wolf' && !t.isAlive && chain < bl('wolfChain') && this.chainLeap(t)) { this.attackTarget(chain + 1); return; }
        if (type === 'Wolf') {
            this.bites++;
            if (bl('wolfRend') && this.bites % WOLF_REND.every === 0) wolfRend(this, t, dmg);
            if (bl('spiritWolf') && this.bites % SPIRIT_WOLF.every === 0) {
                for (const m of pickFar(this.pos, SPIRIT_WOLF.reach, SPIRIT_WOLF.min, spiritCount(), t)) gameState.visualEffects.push(new SpiritWolfEffect(this, m, dmg * SPIRIT_WOLF.mult));
            }
            // 撲倒：每咬幾口撲倒一次
            if (bl('wolfTrip') && t.isAlive && this.bites % wolfTripBites() === 0) t.stun(WOLF_TRIP.time);
            this.packBiteExtras(t, dmg);
            // 狼王咬誰，身邊的狼都跟著咬
            if (this.king) summonGrid.forEachInRadius(this.pos, RES_KING_RADIUS, s => { if (s !== this && s.isAlive && s instanceof Wolf && !s.king && s.target !== t && t.isAlive) s.target = t; });
        }
        if (type === 'Bear' && bl('bearHug') && t.isAlive) hugMonster(t, bearHugTime());
        if (type === 'Bear' && bl('bearSwipe')) {
            const share = blessVal('bearSwipe');
            monsterGrid.forEachTouching(t.pos, BEAR_CLEAVE_RADIUS, m => { if (m !== t && m.isAlive) m.takeDamage(dmg * share); });
            if (inView(t.pos)) gameState.visualEffects.push(new BearSwipeEffect(t.pos, this.facingDirection));
        }
        if (type === 'Bear' && bl('bearBees') && (this.beeN = (this.beeN || 0) + 1) % BEAR_BEES.every === 0) releaseBees(t, dmg * BEAR_BEES.share);
        if (type === 'Bear' && bl('ursaMajor') && ++druidState().ursaN % URSA.hits === 0) castUrsa(this, t);
        if (type === 'Bear') this.bearHitExtras(t, dmg);
        if (type === 'Bear' && bl('bearBoulder') && (this.rockN = (this.rockN || 0) + 1) % BEAR_BOULDER.every === 0) {
            const from = { x: this.pos.x, y: this.pos.y - this.imageHeight * BOULDER_FX.lift };
            pickFar(this.pos, BEAR_BOULDER.reach, BEAR_BOULDER.min, boulderCount(), t).forEach((m, i) => gameState.visualEffects.push(new BoulderEffect(from, m.pos, dmg * BEAR_BOULDER.mult, i * BEAR_BOULDER.stagger)));
        }
        if (festivalStrength('beltane') > 0 && Math.random() < 0.3) spawnParticles(t.pos.x, t.pos.y, '#FF7043', 3, 40, 0.35, 2);
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(this.pos, t.pos); gameState.visualEffects.push(fx); }
        this.attackCooldown = 1 / this.attackSpeed / (type === 'Wolf' && druidState().howlUntil > worldTime ? MOURN_HOWL.rate : 1);
        // 傳說「震地」：熊定時震一下，把身邊的怪震飛（首領只推一點）
        if (type === 'Bear' && bl('bearQuake')) {
            this.slamT -= 1 / this.attackSpeed;
            if (this.slamT <= 0) {
                this.slamT = BEAR_SLAM_EVERY;
                const c = { x: this.pos.x, y: this.pos.y }, slamDmg = dmg * BEAR_SLAM_MULT;
                // 震波環推到碰到牠的身體才挨打、被震飛
                monsterGrid.forEachTouching(c, BEAR_SLAM_RADIUS, m => {
                    if (!m.isAlive) return;
                    afterDelay(quakeReach(m, c, BEAR_SLAM_RADIUS), () => {
                        if (!m.isAlive) return;
                        m.takeDamage(slamDmg);
                        if (!m.isAlive) return;
                        const dir = normalizeVector({ x: m.pos.x - c.x, y: m.pos.y - c.y });
                        m.knockVel = { x: dir.x * BEAR_SLAM_KNOCK, y: dir.y * BEAR_SLAM_KNOCK };
                    });
                });
                gameState.visualEffects.push(new BearQuakeEffect(this.pos, BEAR_SLAM_RADIUS));
                addShake(3);
            }
        }
    }
    takeDamage(amount, src) {
        if (!this.isAlive) return;
        if (this.mudUntil > worldTime) amount *= BEAR_MUD.taken;
        if (src && src.isAlive && this.config.type === 'Wolf' && bl('wolfRetort') && !(this.retortAt > worldTime - WOLF_RETORT.cd)) {
            this.retortAt = worldTime;
            const bite = this.attack * groveMult(this.pos) * retortPer();
            src.takeDamage(bite);
            if (inView(src.pos)) gameState.visualEffects.push(new MaulEffect(src, WOLF_JAW_FX));
        }
        if (src && src.isAlive && this.config.type === 'Bear' && bl('bearThorns')) thornsBack(this, src, amount);
        if (this.sleepT > 0) { super.takeDamage(amount * BEAR_SLEEP.taken); return; }
        super.takeDamage(amount);
        // 冬眠：掉到門檻以下倒頭就睡（每隻有自己的冷卻）
        if (this.isAlive && this.config.type === 'Bear' && bl('bearSleep') && this.currentHealth <= this.maxHealth * BEAR_SLEEP.hp && worldTime >= this.sleepReady) {
            this.sleepT = BEAR_SLEEP.time;
            this.sleepReady = worldTime + bearSleepEvery();
            this.target = null;
            this.refreshStats();
        }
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
        if (this.config.type === 'Wolf' && bl('mournHowl')) mournHowl(this);
        if (this.config.type === 'Bear' && bl('whiteBull') && druidState().boostWave !== gameState.currentWave) {
            druidState().boostWave = gameState.currentWave;
            spawnFloatText(this.pos.x, this.pos.y - 24, '白牛獻祭', '#FFF8E1', 14, 1.4, 'whiteBull');
        }
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#8D6E63', 10, 70, 0.45);
        updateUI();
    }
}
class Wolf extends Beast {
    constructor(x, y, level, p) { super(x, y, CONFIG.wolf, level, p); this.ambushCd = WOLF_AMBUSH.every * Math.random(); this.ambushT = 0; }
    // 伏擊：伏進草裡一下（不動不打），再從目標背後撲出來連咬；回傳這一格是不是伏著
    ambush(dt) {
        if (!bl('wolfAmbush')) return false;
        if (this.ambushT > 0) {
            this.ambushT -= dt;
            this.tickFlash(dt);
            if (this.ambushT > 0) return true;
            // 伏著的時候原本那隻被別人打死了，就撲身邊最近的
            const t = this.ambushPrey && this.ambushPrey.isAlive ? this.ambushPrey : monsterGrid.nearest(this.pos, WOLF_AMBUSH.reach);
            if (!t) return false;
            const p = gameState.player, dir = normalizeVector({ x: t.pos.x - p.pos.x, y: t.pos.y - p.pos.y }), from = { x: this.pos.x, y: this.pos.y }, gap = t.radius + this.radius + WOLF_AMBUSH.behind;
            this.pos.x = t.pos.x + dir.x * gap; this.pos.y = t.pos.y + dir.y * gap;
            this.facingDirection = t.pos.x < this.pos.x ? -1 : 1;
            this.target = t;
            if (inView(from) || inView(this.pos)) { gameState.visualEffects.push(new LeapEffect(this, from, this.pos)); spawnParticles(this.pos.x, this.pos.y, '#AED581', 8, 70, 0.4, 2.5); }
            const dmg = this.attack * groveMult(this.pos), n = blessVal('wolfAmbush');
            for (let i = 0; i < n; i++) afterDelay(i * WOLF_AMBUSH.gap, () => { if (this.isAlive && t.isAlive) { t.takeDamage(dmg); if (inView(t.pos)) gameState.visualEffects.push(new MaulEffect(t, WOLF_JAW_FX)); } });
            return false;
        }
        if ((this.ambushCd -= dt) > 0 || this.licking || !this.target || !this.target.isAlive) return false;
        this.ambushCd = WOLF_AMBUSH.every;
        this.ambushT = WOLF_AMBUSH.hide;
        this.ambushPrey = this.target;
        if (inView(this.pos)) spawnParticles(this.pos.x, this.pos.y + 6, '#7CB342', 6, 50, 0.4, 2.5);
        return true;
    }
    // 這一口咬完之後：拖行、碎甲、銜種、影狼（三張「每咬幾口」都是全部的狼一起數）
    packBiteExtras(t, dmg) {
        const d = druidState(), n = ++d.packN;
        if (bl('wolfJaw') && n % WOLF_JAW.every === 0 && t.isAlive) {
            exposeMonster(t, WOLF_JAW.mult, blessVal('wolfJaw'));
            if (inView(t.pos)) gameState.visualEffects.push(new ArmorCrackEffect(t));
        }
        if (bl('wolfSeed') && n % WOLF_SEED.every === 0) wolfSpitSeeds(this);
        if (bl('wolfDrag') && n % WOLF_DRAG.every === 0 && t.isAlive) wolfDrag(this, t, dmg);
        if (bl('wolfShade') && t.isAlive) afterDelay(WOLF_SHADE.delay, () => {
            if (!t.isAlive || !this.isAlive) return;
            t.takeDamage(dmg * WOLF_SHADE.mult);
            if (inView(t.pos)) gameState.visualEffects.push(new MaulEffect(t, SHADE_JAW_FX));
        });
    }
    // 連撲：從剛咬死的那隻撲到最近的另一隻身邊（落在牠靠這邊的那一側），回傳有沒有撲到
    chainLeap(dead) {
        let best = null, bd = WOLF_CHAIN.reach * WOLF_CHAIN.reach;
        monsterGrid.forEachInRadius(dead.pos, WOLF_CHAIN.reach, m => {
            if (m === dead || !m.isAlive || m.stealthed) return;
            const dd = distanceSq(m.pos, dead.pos);
            if (dd < bd) { bd = dd; best = m; }
        });
        if (!best) return false;
        const from = { x: this.pos.x, y: this.pos.y }, dir = normalizeVector({ x: from.x - best.pos.x, y: from.y - best.pos.y }), gap = best.radius + this.radius;
        this.pos.x = best.pos.x + dir.x * gap; this.pos.y = best.pos.y + dir.y * gap;
        this.facingDirection = best.pos.x < this.pos.x ? -1 : 1;
        this.target = best;
        if (inView(from) || inView(this.pos)) gameState.visualEffects.push(new LeapEffect(this, from, this.pos));
        return true;
    }
}
// 連撲的樣子：沿著往上拱的弧（狼跳過去的路線）留下三個淡淡的狼殘影和一條銀灰虛線，從起點那頭先消失；落地揚一小撮灰毛
const LEAP_DRAW = { time: 0.35, arc: 0.35, ghosts: [0.3, 0.55, 0.8], ghostAlpha: 0.6, line: '#ECEFF1', dash: [4, 4], fur: '#CFD8DC' };
class LeapEffect extends TimedEffect {
    constructor(wolf, from, to) {
        super(from, LEAP_DRAW.time);
        this.to = { x: to.x, y: to.y };
        this.sprite = wolf.getCachedSprite(wolf.facingDirection < 0);
        this.w = wolf.imageWidth * (wolf.drawScale || 1); this.h = wolf.imageHeight * (wolf.drawScale || 1);
        spawnParticles(to.x, to.y, LEAP_DRAW.fur, 4, 60, 0.3, 2.5);
    }
    draw(ctx) {
        const L = LEAP_DRAW, a = this.pos, b = this.to, k = 1 - this.life / this.duration;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2 - len * L.arc;
        const at = t => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * b.y });
        ctx.save();
        ctx.lineCap = 'round'; ctx.setLineDash(L.dash);
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) { const p = at(k + (1 - k) * i / 12); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 3.4; ctx.stroke();
        ctx.strokeStyle = L.line; ctx.lineWidth = 1.6; ctx.stroke();
        for (const t of L.ghosts) {
            if (t <= k) continue;
            const p = at(t);
            ctx.globalAlpha = L.ghostAlpha * (0.4 + 0.6 * t) * (1 - k);
            if (this.sprite) ctx.drawImage(this.sprite, p.x - this.w / 2, p.y - this.h / 2, this.w, this.h);
        }
        ctx.restore();
    }
}
class Bear extends Beast {
    constructor(x, y, level, p) {
        super(x, y, CONFIG.bear, level, p);
        this.logT = BEAR_LOG.every * Math.random(); this.whetT = BEAR_WHET.every * Math.random(); this.mudT = BEAR_MUD.every * Math.random();
        this.whetLeft = 0; this.mudUntil = 0;
    }
    // 滾木、磨爪、泥浴的計時；巨熊長到第 3 階時換大一號
    bearTimers(dt) {
        const giant = bl('bearGiant') > 0 && this.stage >= DRUID.maxStage;
        if (giant !== !!this.bigBear) { this.bigBear = giant; this.refreshStats(); if (giant && inView(this.pos)) spawnParticles(this.pos.x, this.pos.y, '#BCAAA4', 18, 90, 0.6, 3); }
        if (bl('bearLog') && (this.logT -= dt) <= 0) {
            const m = monsterGrid.nearest(this.pos, BEAR_LOG.find);
            if (m) { this.logT = BEAR_LOG.every; rollLogs(this, m); } else this.logT = 0.5;
        }
        if (bl('bearWhet') && (this.whetT -= dt) <= 0) {
            this.whetT = BEAR_WHET.every;
            this.whetLeft = blessVal('bearWhet');
            if (inView(this.pos)) { spawnParticles(this.pos.x + this.facingDirection * this.radius, this.pos.y - 4, '#FFF8E1', 10, 90, 0.35, 2); gameState.visualEffects.push(new WhetEffect(this)); }
        }
        if (bl('bearMud') && (this.mudT -= dt) <= 0) {
            this.mudT = BEAR_MUD.every;
            this.mudUntil = worldTime + blessVal('bearMud');
            if (inView(this.pos)) { addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y + this.radius * 0.6, r0: 8, r1: 40, life: 0.4, color: MUD.dark, width: 6 }); spawnParticles(this.pos.x, this.pos.y + 4, MUD.wet, 14, 90, 0.5, 3.5); }
        }
    }
    // 這一掌拍完之後：咬住、掌印、巨熊整圈
    bearHitExtras(t, dmg) {
        if (bl('pawMark') && t.pawMark > worldTime) pawBurst(t, dmg * pawPer());
        const d = druidState();
        if (bl('bearMaul') && ++d.maulN >= BEAR_MAUL.every && t.isAlive) { d.maulN = 0; maulBites(this, t, dmg * BEAR_MAUL.mult); }
        if (this.bigBear) {
            const R = BEAR_GIANT.r, hd = dmg * BEAR_GIANT.mult;
            monsterGrid.forEachTouching(this.pos, R, m => { if (m !== t && m.isAlive && distanceSq(m.pos, this.pos) <= (R + m.radius) ** 2) m.takeDamage(hd); });
            if (inView(this.pos)) {
                const fx = getVisualEffectFromPool(SweepEffect) || new SweepEffect();
                fx.init(this.pos, 0, Math.PI, R, false);
                gameState.visualEffects.push(fx);
                addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y + this.radius * 0.5, r0: 12, r1: R, life: 0.3, color: '#A1887F', width: 5 });
            }
        }
    }
}


// ---------- 野性補的卡（規則在 DANDELION 那一段） ----------
function wildRoot(m, time) {
    if (m instanceof BossMonster) return;
    m.applySlow(DRUID.seed.root, time);
    m.rootedUntil = Math.max(m.rootedUntil || 0, worldTime + time);
}
const wildPt = { x: 0, y: 0 };
function updateWildExtras(dt, d, p) {
    if (!p.isAlive) return;
    const mv = getMoveVector(), moving = Math.hypot(mv.x, mv.y) > 0.1;
    // 蒲公英量的是真的走了多遠（被擋住原地踏步不算），一格最多算 maxStep（傳送、換關不算一大段路）
    const step = Math.min(DANDELION.maxStep, Math.hypot(p.pos.x - d.lastX, p.pos.y - d.lastY));
    d.lastX = p.pos.x; d.lastY = p.pos.y;
    if (bl('dandelion') && (d.dandWalk += step) >= DANDELION.walk) { d.dandWalk -= DANDELION.walk; blowDandelion(p); }
    if (bl('seedRain') && (d.rainT -= dt) <= 0) seedRain(d, p);
    if (bl('sunflower')) updateSunflower(dt, d, p, moving);
    if (bl('burrRing')) {
        const B = BURR_RING, dmg = seedDamage() * B.mult;
        d.burrA += B.spin * dt;
        for (let i = 0; i < B.count; i++) {
            const a = d.burrA + i * Math.PI * 2 / B.count;
            wildPt.x = p.pos.x + Math.cos(a) * B.r; wildPt.y = p.pos.y + Math.sin(a) * B.r * B.squash;
            monsterGrid.forEachTouching(wildPt, B.hit, m => {
                if (!m.isAlive || m.burrAt > worldTime - B.again || distanceSq(m.pos, wildPt) > (B.hit + m.radius) ** 2) return;
                m.burrAt = worldTime;
                m.takeDamage(dmg);
                if (m.isAlive) wildRoot(m, B.root);
                if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, BRAMBLE_THORN, 3, 60, 0.25, 2);
            });
        }
    }
    if (bl('rootSea') && (d.seaT -= dt) <= 0) rootSea(d, p);
}
function blowDandelion(p) {
    const D = DANDELION, at = { x: p.pos.x, y: p.pos.y + 8 }, list = [];
    gameState.visualEffects.push(new DandelionPopEffect(at));
    monsterGrid.forEachInRadius(at, D.reach, m => { if (m.isAlive && !m.stealthed) list.push(m); });
    if (!list.length) return;
    list.sort((a, b) => distanceSq(a.pos, at) - distanceSq(b.pos, at));
    // 只剩一隻（首領）時每團都飄向牠
    const n = blessVal('dandelion'), dmg = seedDamage() * D.mult;
    for (let i = 0; i < n; i++) gameState.visualEffects.push(new FluffEffect(at, list[i % list.length], dmg, i));
}
function seedRain(d, p) {
    const R = SEED_RAIN, list = [];
    monsterGrid.forEachInRadius(p.pos, DRUID.seed.range, m => { if (m.isAlive && !m.stealthed) list.push(m); });
    if (!list.length) { d.rainT = R.retry; return; }
    d.rainT = R.every;
    const n = blessVal('seedRain'), dmg = seedDamage(), radius = seedRadius();
    for (let i = 0; i < n; i++) afterDelay(i * R.gap, () => {
        const m = list[Math.floor(Math.random() * list.length)], to = { x: m.pos.x, y: m.pos.y };
        const fx = new SeedEffect({ x: to.x + randomInRange(-30, 30), y: to.y - R.lift }, to, dmg, radius, bl('seedBounce'));
        fx.arc = 0;
        gameState.visualEffects.push(fx);
    });
}
function seedHitExtras(m) {
    if (bl('ivy')) afflictMonster(m, 'ivy', seedDamage() * IVY.tick, blessVal('ivy'), null);
    if (bl('rootSpike') && (m.spikeN = (m.spikeN || 0) + 1) % ROOT_SPIKE.every === 0) {
        m.takeDamage(seedDamage() * spikePer());
        if (inView(m.pos)) gameState.visualEffects.push(new RootSpikeEffect(m.pos));
    }
}
function updateSunflower(dt, d, p, moving) {
    const S = SUNFLOWER;
    d.sunStill = moving ? 0 : d.sunStill + dt;
    if (d.sun && moving) { gameState.visualEffects.push(new SunWiltEffect(d.sun)); d.sun = null; }
    if (!d.sun && d.sunStill >= S.still) d.sun = { x: p.pos.x - S.side, y: p.pos.y + 6, t: 0, shotT: S.grow, nod: 0 };
    const s = d.sun;
    if (!s) return;
    s.t += dt; s.nod = Math.max(0, s.nod - dt);
    if ((s.shotT -= dt) > 0) return;
    const m = monsterGrid.nearest(s, S.reach);
    if (!m) { s.shotT = S.grow; return; }
    s.shotT = S.every; s.nod = 0.2;
    const n = blessVal('sunflower'), dmg = seedDamage() * S.mult, head = { x: s.x, y: s.y - 30 };
    for (let i = 0; i < n; i++) afterDelay(i * S.gap, () => { if (m.isAlive) gameState.visualEffects.push(new SunSeedEffect(head, m, dmg)); });
}
function snareGuard(src) {
    const p = gameState.player, S = SNARE_GUARD, first = src && src.isAlive && src.pos && gameState.monsters.includes(src) ? src : null, rest = [];
    monsterGrid.forEachInRadius(p.pos, S.reach, m => { if (m.isAlive && m !== first && !m.stealthed) rest.push(m); });
    rest.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    const list = first ? [first, ...rest] : rest, n = Math.min(list.length, blessVal('snareGuard')), dmg = seedDamage() * S.mult;
    for (let i = 0; i < n; i++) {
        const m = list[i];
        gameState.visualEffects.push(new VineLashEffect(p.pos, m.pos, i));
        m.takeDamage(dmg);
        if (m.isAlive) wildRoot(m, S.root);
    }
}
function thornWhip(p, t) {
    const W = THORN_WHIP, dir = normalizeVector({ x: t.pos.x - p.pos.x, y: t.pos.y - p.pos.y }), dmg = seedDamage() * whipPer(), from = { x: p.pos.x, y: p.pos.y };
    monsterGrid.forEachTouching({ x: from.x + dir.x * W.len / 2, y: from.y + dir.y * W.len / 2 }, W.len / 2 + W.width, m => {
        if (m.isAlive && touchesSeg(from, dir.x, dir.y, W.len, W.width, m)) m.takeDamage(dmg);
    });
    gameState.visualEffects.push(new ThornWhipEffect(from, dir));
}
function rootSea(d, p) {
    const R = ROOT_SEA, dmg = seedDamage() * R.mult;
    let n = 0;
    for (const m of gameState.monsters) {
        if (!m.isAlive || !inView(m.pos)) continue;
        n++;
        gameState.visualEffects.push(new RootBurstEffect(m.pos, m.radius));
        m.takeDamage(dmg);
        if (m.isAlive) wildRoot(m, R.root);
    }
    if (!n) { d.seaT = R.retry; return; }
    d.seaT = R.every;
    addShake(4);
    spawnFloatText(p.pos.x, p.pos.y - 46, '根海', '#C5E1A5', 16, 1.0, 'rootSea');
    Sfx.play('boss');
}
// 蒲公英：細莖頂著一顆白絨球（一根根放射的白絲、中心淡黃），兩片鋸齒葉貼地
const dandelionSpr = spriteOnce(26 * 3, 40 * 3, g => {
    g.scale(3, 3); g.translate(13, 38);
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const s of [-1, 1]) {
        g.fillStyle = '#7CB342'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(s * 4, -3); g.lineTo(s * 5, -1.5); g.lineTo(s * 8, -4); g.lineTo(s * 9, -2); g.lineTo(s * 12, -3.5); g.quadraticCurveTo(s * 8, 1, 0, 0); g.closePath(); g.fill(); g.stroke();
    }
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(1.5, -12, 0, -24); g.stroke();
    g.strokeStyle = '#9CCC65'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 0.35)'; g.beginPath(); g.arc(0, -28, 9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.6;
    for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 2, -28 + Math.sin(a) * 2); g.lineTo(Math.cos(a) * 8.5, -28 + Math.sin(a) * 8.5); g.stroke(); g.beginPath(); g.arc(Math.cos(a) * 8.5, -28 + Math.sin(a) * 8.5, 0.7, 0, Math.PI * 2); g.fillStyle = '#FFFFFF'; g.fill(); }
    g.fillStyle = '#FFF59D'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.7; g.beginPath(); g.arc(0, -28, 2.2, 0, Math.PI * 2); g.fill(); g.stroke();
});
class DandelionPopEffect extends TimedEffect {
    constructor(at) { super(at, 0.6); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, grow = Math.min(1, k * 5);
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        ctx.drawImage(dandelionSpr(), this.pos.x - 13 * grow, this.pos.y - 38 * grow, 26 * grow, 40 * grow);
        ctx.globalAlpha = 1;
    }
}
// 絨毛：一顆褐色小種子，上面一根細梗撐開一把白絲傘（降落傘那樣），一路晃著飄過去
const fluffSpr = spriteOnce(16 * 3, 18 * 3, g => {
    g.scale(3, 3); g.translate(8, 15);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255, 255, 255, 0.9)'; g.lineWidth = 0.6;
    for (let i = 0; i < 11; i++) { const a = Math.PI + i / 10 * Math.PI; g.beginPath(); g.moveTo(0, -8); g.lineTo(Math.cos(a) * 7, -8 + Math.sin(a) * 5); g.stroke(); }
    g.fillStyle = 'rgba(255, 255, 255, 0.4)'; g.beginPath(); g.ellipse(0, -10, 7, 4, 0, Math.PI, 0); g.fill();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4; g.beginPath(); g.moveTo(0, -8); g.lineTo(0, 0); g.stroke();
    g.strokeStyle = '#EFEBE9'; g.lineWidth = 0.6; g.stroke();
    g.fillStyle = '#8D6E63'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8; g.beginPath(); g.ellipse(0, 1, 1.4, 2.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
});
class FluffEffect extends TimedEffect {
    constructor(from, m, dmg, i) { super(from, DANDELION.flight + i * 0.05); this.from = { ...from }; this.m = m; this.dmg = dmg; this.last = { x: m.pos.x, y: m.pos.y }; this.ph = Math.random() * 6; }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.last.x = this.m.pos.x; this.last.y = this.m.pos.y; }
        if (this.life > 0 || this.done) return;
        this.done = true;
        if (this.m.isAlive) { this.m.takeDamage(this.dmg); if (this.m.isAlive) wildRoot(this.m, DANDELION.root); }
        if (inView(this.last)) spawnParticles(this.last.x, this.last.y - 6, '#FFFFFF', 5, 40, 0.4, 2);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, x = this.from.x + (this.last.x - this.from.x) * k + Math.sin(k * 9 + this.ph) * 8, y = this.from.y + (this.last.y - this.from.y) * k - Math.sin(k * Math.PI) * 50;
        ctx.drawImage(fluffSpr(), x - 8, y - 15, 16, 18);
    }
}
// 常春藤：怪身上纏一圈深綠的藤，掛著幾片三角心形的常春藤葉（同時會有很多隻，畫成貼圖）
const ivyCoat = spriteOnce(32 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(16, 11);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-14, 2); g.bezierCurveTo(-6, 9, 6, -7, 14, 0); g.stroke();
    g.strokeStyle = '#33691E'; g.lineWidth = 1.3; g.stroke();
    for (const [x, y, a] of [[-11, 4, 2.4], [-4, 3, -0.6], [3, -1, 2.8], [10, -1, -0.3], [-7, -2, -2.4], [7, 4, 0.6]]) {
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = '#2E7D32'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-3.6, 0.6, -3.2, 3); g.lineTo(-1.2, 2.4); g.lineTo(0, 5); g.lineTo(1.2, 2.4); g.lineTo(3.2, 3); g.quadraticCurveTo(3.6, 0.6, 0, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#A5D6A7'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(0, 0.6); g.lineTo(0, 3.6); g.stroke();
        g.restore();
    }
});
registerDot('ivy', (ctx, m, d) => {
    const w = Math.max(22, Math.min(40, m.radius * 2.4)), h = w * 22 / 32;
    ctx.globalAlpha = Math.min(1, (d.until - worldTime) / 0.4);
    ctx.drawImage(ivyCoat(), m.pos.x - w / 2, m.pos.y - h / 2 + m.radius * 0.2, w, h);
    ctx.globalAlpha = 1;
});
// 根矛：怪腳下裂開一道縫，一根尖尖的褐色樹根往上戳（底部粗、上緣淺色、尖端米白），戳到頂再縮回去
const rootSpear = spriteOnce(16 * 3, 40 * 3, g => {
    g.scale(3, 3); g.translate(8, 38);
    g.lineJoin = 'round';
    g.fillStyle = '#3E2723'; g.beginPath(); g.ellipse(0, 0, 7, 2.2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6D4C41'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-5, 0); g.quadraticCurveTo(-3, -18, 0, -36); g.quadraticCurveTo(2.4, -18, 5, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#A1887F'; g.beginPath(); g.moveTo(-1.6, -4); g.quadraticCurveTo(-1, -18, 0, -30); g.quadraticCurveTo(-0.2, -16, 0.4, -4); g.closePath(); g.fill();
    g.fillStyle = '#F1EAD6'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-1.6, -27); g.lineTo(0, -36); g.lineTo(1.6, -27); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#4E342E'; g.lineWidth = 0.8; for (const y of [-8, -15, -21]) { g.beginPath(); g.moveTo(-3 + y * -0.05, y); g.lineTo(2 + y * 0.03, y - 1.5); g.stroke(); }
});
class RootSpikeEffect extends TimedEffect {
    constructor(at) { super({ x: at.x, y: at.y }, ROOT_SPIKE.time); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, up = k < 0.25 ? k / 0.25 : k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3, h = 40 * up;
        if (h < 1) return;
        ctx.drawImage(rootSpear(), 0, 0, 48, 120 * up, this.pos.x - 8, this.pos.y + 10 - h, 16, h);
    }
}
// 向日葵：綠莖兩片大葉，頂著一朵黃花（兩圈尖花瓣、深褐花盤上一格格瓜子紋）
const sunflowerSpr = spriteOnce(30 * 3, 46 * 3, g => {
    g.scale(3, 3); g.translate(15, 44);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-1.5, -14, 0, -28); g.stroke();
    g.strokeStyle = '#7CB342'; g.lineWidth = 1.6; g.stroke();
    for (const [s, y] of [[-1, -10], [1, -16]]) {
        g.fillStyle = '#689F38'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(s * 6, y - 6, s * 11, y - 2); g.quadraticCurveTo(s * 6, y + 3, 0, y); g.closePath(); g.fill(); g.stroke();
    }
    const cy = -32;
    for (const [n, r, off, c] of [[12, 12, 0, '#F9A825'], [12, 10, Math.PI / 12, '#FDD835']]) {
        for (let i = 0; i < n; i++) {
            const a = off + i / n * Math.PI * 2, c1 = Math.cos(a), s1 = Math.sin(a);
            g.fillStyle = c; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.7;
            g.beginPath(); g.moveTo(c1 * 4 - s1 * 2, cy + s1 * 4 + c1 * 2); g.lineTo(c1 * r, cy + s1 * r); g.lineTo(c1 * 4 + s1 * 2, cy + s1 * 4 - c1 * 2); g.closePath(); g.fill(); g.stroke();
        }
    }
    g.fillStyle = '#5D4037'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1; g.beginPath(); g.arc(0, cy, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#8D6E63'; g.lineWidth = 0.5;
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * 2 - 3, cy - 4); g.lineTo(i * 2 + 3, cy + 4); g.stroke(); g.beginPath(); g.moveTo(i * 2 + 3, cy - 4); g.lineTo(i * 2 - 3, cy + 4); g.stroke(); }
});
function drawSunflower(ctx, s) {
    const k = Math.min(1, s.t / SUNFLOWER.grow), sway = Math.sin(worldTime * 2) * 1.2 + (s.nod > 0 ? 2 : 0);
    ctx.drawImage(sunflowerSpr(), s.x - 15 * k + sway, s.y - 46 * k, 30 * k, 46 * k);
}
class SunWiltEffect extends TimedEffect {
    constructor(s) { super({ x: s.x, y: s.y }, 0.4); this.k0 = Math.min(1, s.t / SUNFLOWER.grow); }
    draw(ctx) {
        const k = this.k0 * (this.life / this.duration);
        ctx.globalAlpha = this.life / this.duration;
        ctx.drawImage(sunflowerSpr(), this.pos.x - 15 * k, this.pos.y - 46 * k, 30 * k, 46 * k);
        ctx.globalAlpha = 1;
    }
}
// 瓜子：一顆黑底白條紋的葵花子，尖頭朝前、一路轉著飛
const sunSeedSpr = spriteOnce(12 * 3, 8 * 3, g => {
    g.scale(3, 3); g.translate(6, 4);
    g.fillStyle = '#263238'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(5.5, 0); g.quadraticCurveTo(0, -3.6, -5, -1.2); g.quadraticCurveTo(-6, 0, -5, 1.2); g.quadraticCurveTo(0, 3.6, 5.5, 0); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#ECEFF1'; g.lineWidth = 0.7; for (const y of [-1.2, 0, 1.2]) { g.beginPath(); g.moveTo(-4, y * 0.8); g.lineTo(3.6, y * 0.4); g.stroke(); }
});
class SunSeedEffect extends TimedEffect {
    constructor(from, m, dmg) { super(from, SUNFLOWER.flight); this.from = { ...from }; this.m = m; this.dmg = dmg; this.last = { x: m.pos.x, y: m.pos.y }; }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.last.x = this.m.pos.x; this.last.y = this.m.pos.y; }
        if (this.life > 0 || this.done) return;
        this.done = true;
        if (this.m.isAlive) this.m.takeDamage(this.dmg);
        if (inView(this.last)) spawnParticles(this.last.x, this.last.y, '#FDD835', 3, 50, 0.25, 2);
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, x = this.from.x + (this.last.x - this.from.x) * k, y = this.from.y + (this.last.y - this.from.y) * k - Math.sin(k * Math.PI) * 14;
        const base = ctx.getTransform();
        drawImageAt(ctx, base, sunSeedSpr(), x, y, Math.atan2(this.last.y - this.from.y, this.last.x - this.from.x), 1, -6, -4, 12, 8);
        ctx.setTransform(base);
    }
}
// 護身藤：從你腳下一條帶刺的綠藤彎彎地抽向那隻怪（深色描邊、綠藤、米白刺），抽到之後縮回去
class VineLashEffect extends TimedEffect {
    constructor(from, to, i) { super({ x: from.x, y: from.y }, 0.4); this.from = { x: from.x, y: from.y + 10 }; this.to = { x: to.x, y: to.y }; this.bend = (i % 2 ? 1 : -1) * (14 + i * 4); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, reach = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65 * 0.9, a = this.from, b = this.to;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, cx = a.x + dx / 2 + nx * this.bend, cy = a.y + dy / 2 + ny * this.bend;
        const pt = t => { const u = 1 - t; return [u * u * a.x + 2 * u * t * cx + t * t * b.x, u * u * a.y + 2 * u * t * cy + t * t * b.y]; };
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 6], [BRAMBLE_VINE, 3.4]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a.x, a.y);
            for (let i = 1; i <= 12; i++) { const [x, y] = pt(i / 12 * reach); ctx.lineTo(x, y); }
            ctx.stroke();
        }
        ctx.fillStyle = BRAMBLE_THORN; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 0.8;
        for (let i = 1; i < 6; i++) {
            const t = i / 6 * reach, [x, y] = pt(t), s = i % 2 ? 1 : -1;
            ctx.beginPath(); ctx.moveTo(x - 2, y); ctx.lineTo(x + nx * s * 6, y + ny * s * 6); ctx.lineTo(x + 2, y); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 荊鞭：一條帶刺的粗藤從你身前甩出去，像鞭子一樣甩成一道 S 形再抽直，鞭梢一團碎葉
class ThornWhipEffect extends TimedEffect {
    constructor(from, dir) { super(from, THORN_WHIP.time); this.from = { ...from }; this.dir = dir; }
    draw(ctx) {
        const W = THORN_WHIP, k = 1 - this.life / this.duration, ext = Math.min(1, k / 0.45), wave = (1 - ext) * 22, d = this.dir, nx = -d.y, ny = d.x;
        const pt = t => { const s = t * W.len * ext, off = Math.sin(t * Math.PI * 2) * wave * t; return [this.from.x + d.x * s + nx * off, this.from.y + d.y * s + ny * off]; };
        ctx.save();
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [c, w0] of [[SHAPE_OUTLINE, 9], [BRAMBLE_VINE_DARK, 6], [BRAMBLE_VINE, 3]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w0; ctx.beginPath();
            for (let i = 0; i <= 16; i++) { const [x, y] = pt(i / 16); ctx[i ? 'lineTo' : 'moveTo'](x, y); }
            ctx.stroke();
        }
        ctx.fillStyle = BRAMBLE_THORN; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 0.9;
        for (let i = 1; i < 10; i++) {
            const [x, y] = pt(i / 10), s = i % 2 ? 1 : -1;
            ctx.beginPath(); ctx.moveTo(x - d.x * 3, y - d.y * 3); ctx.lineTo(x + nx * s * 8 + d.x * 2, y + ny * s * 8 + d.y * 2); ctx.lineTo(x + d.x * 3, y + d.y * 3); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 刺環：六顆荊棘種球（同丟出去的種子）繞著你轉，地上一圈淡綠的虛線軌道
function drawBurrRing(ctx, d, p) {
    const B = BURR_RING;
    ctx.save();
    ctx.globalAlpha = 0.35; ctx.strokeStyle = '#C5E1A5'; ctx.lineWidth = 2; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.ellipse(p.pos.x, p.pos.y, B.r, B.r * B.squash, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < B.count; i++) {
        const a = d.burrA + i * Math.PI * 2 / B.count;
        drawShaped('thornSeed', p.pos.x + Math.cos(a) * B.r, p.pos.y + Math.sin(a) * B.r * B.squash, 0, i * 7);
    }
}
// 根海：每隻怪腳下的地面裂開，五根尖樹根往上竄（畫成一張貼圖，一次幾十份）
const rootBurstSpr = spriteOnce(40 * 3, 34 * 3, g => {
    g.scale(3, 3); g.translate(20, 30);
    g.lineJoin = 'round';
    g.fillStyle = '#3E2723'; g.beginPath(); g.ellipse(0, 0, 16, 4, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1B0F0B'; g.lineWidth = 1; g.beginPath(); g.moveTo(-14, 0); g.lineTo(-7, 1); g.lineTo(-2, -1); g.lineTo(5, 1.5); g.lineTo(13, -0.5); g.stroke();
    for (const [x, h, lean] of [[-11, 14, -4], [-5, 22, -2], [1, 28, 0.5], [7, 20, 2.5], [12, 12, 4]]) {
        g.fillStyle = '#6D4C41'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(x - 2.6, 0); g.quadraticCurveTo(x - 1.6 + lean * 0.3, -h * 0.5, x + lean, -h); g.quadraticCurveTo(x + 1.6 + lean * 0.3, -h * 0.5, x + 2.6, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#A1887F'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x - 0.8, -2); g.quadraticCurveTo(x - 0.6 + lean * 0.3, -h * 0.5, x + lean * 0.9, -h * 0.85); g.stroke();
    }
});
class RootBurstEffect extends TimedEffect {
    constructor(at, r) { super({ x: at.x, y: at.y }, ROOT_SEA.time); this.s = Math.max(1, Math.min(2, r / 14)); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, up = k < 0.2 ? k / 0.2 : k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4, w = 40 * this.s, h = 34 * this.s * up;
        if (h < 1) return;
        ctx.drawImage(rootBurstSpr(), 0, 0, 120, 102 * up, this.pos.x - w / 2, this.pos.y + 8 * this.s - h, w, h);
    }
}
// ---------- 狼群補的卡（規則在 WOLF_RETORT 那一段） ----------
function wolfTend(w) {
    w.tendPending = false;
    const p = gameState.player;
    if (!p.isAlive) return;
    const heal = Math.round(p.maxHealth * blessVal('wolfTend'));
    p.heal(heal);
    spawnFloatText(p.pos.x, p.pos.y - 30, `+${formatNumberK(heal)}`, '#C5E1A5', 12, 0.8, 'wolfTend');
    if (inView(p.pos)) gameState.visualEffects.push(new TendEffect(w, p));
}
function wolfSentinel(p, src) {
    const d = druidState();
    if (worldTime - d.sentinelAt < blessVal('wolfSentinel')) return false;
    let best = null, bd = WOLF_SENTINEL.reach * WOLF_SENTINEL.reach;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Wolf) || s.ambushT > 0) continue;
        const dd = distanceSq(s.pos, p.pos);
        if (dd < bd) { bd = dd; best = s; }
    }
    if (!best) return false;
    d.sentinelAt = worldTime;
    const from = { x: best.pos.x, y: best.pos.y }, dir = src ? normalizeVector({ x: src.pos.x - p.pos.x, y: src.pos.y - p.pos.y }) : { x: best.facingDirection, y: 0 }, gap = p.radius + best.radius;
    best.pos.x = p.pos.x + dir.x * gap; best.pos.y = p.pos.y + dir.y * gap;
    best.facingDirection = dir.x < 0 ? -1 : 1;
    if (src && src.isAlive) best.target = src;
    gameState.visualEffects.push(new LeapEffect(best, from, best.pos));
    gameState.visualEffects.push(new SentinelBlockEffect(best.pos));
    Sfx.play('hit');
    return true;
}
function wolfSpitSeeds(w) {
    const n = blessVal('wolfSeed'), list = [];
    monsterGrid.forEachInRadius(w.pos, WOLF_SEED.reach, m => { if (m.isAlive && !m.stealthed) list.push(m); });
    if (!list.length) return;
    const from = { x: w.pos.x, y: w.pos.y - w.imageHeight * 0.2 };
    for (let i = 0; i < n; i++) {
        const m = list[Math.floor(Math.random() * list.length)];
        gameState.visualEffects.push(new SeedEffect(from, { x: m.pos.x, y: m.pos.y }, seedDamage(), seedRadius(), bl('seedBounce'), true));
    }
}
function wolfDrag(w, t, dmg) {
    const p = gameState.player, D = WOLF_DRAG, hit = dmg * dragPer();
    t.takeDamage(hit);
    if (!t.isAlive) return;
    const boss = t instanceof BossMonster;
    if (!boss) { const dir = normalizeVector({ x: t.pos.x - p.pos.x, y: t.pos.y - p.pos.y }); t.knockVel = { x: dir.x * D.knock, y: dir.y * D.knock }; }
    if (inView(t.pos)) gameState.visualEffects.push(new DragEffect(t));
    afterDelay(D.time, () => {
        const at = { x: t.pos.x, y: t.pos.y };
        monsterGrid.forEachTouching(at, D.r, m => { if (m !== t && m.isAlive && distanceSq(m.pos, at) <= (D.r + m.radius) ** 2) m.takeDamage(hit); });
        if (inView(at)) { addWorldFx({ kind: 'ring', x: at.x, y: at.y + 4, r0: 6, r1: D.r, life: 0.3, color: '#B0BEC5', width: 4 }); spawnParticles(at.x, at.y, '#BCAAA4', 8, 80, 0.35, 2.5); }
    });
}
function updateWolfTide(dt, d, p) {
    const T = WOLF_TIDE;
    if (!d.tide && (d.tideT -= dt) <= 0) {
        if (!monsterGrid.nearest(p.pos, T.span * 0.6)) { d.tideT = 1; return; }
        d.tideT = T.every;
        let atk = 0;
        for (const s of gameState.summons) if (s.isAlive && s instanceof Wolf) atk = Math.max(atk, s.attack);
        atk = atk || CONFIG.wolf.baseAttack;
        const dir = Math.random() < 0.5 ? 1 : -1;
        d.tide = { dir, x0: p.pos.x - dir * T.span, y0: p.pos.y, t: 0, dmg: atk * T.mult, hit: new Set(),
            wolves: Array.from({ length: T.count }, (_, i) => ({ dy: (i / (T.count - 1) - 0.5) * T.band + randomInRange(-10, 10), dx: randomInRange(-60, 0), bob: Math.random() * 6 })) };
        spawnFloatText(p.pos.x, p.pos.y - 46, '狼潮', '#ECEFF1', 16, 1.0, 'wolfTide');
        Sfx.play('boss');
    }
    const tide = d.tide;
    if (!tide) return;
    tide.t += dt;
    const lead = tide.t * T.speed;
    for (const w of tide.wolves) {
        w.x = tide.x0 + tide.dir * (lead + w.dx); w.y = tide.y0 + w.dy;
        monsterGrid.forEachTouching(w, T.r, m => {
            if (!m.isAlive || tide.hit.has(m) || distanceSq(m.pos, w) > (T.r + m.radius) ** 2) return;
            tide.hit.add(m);
            m.takeDamage(tide.dmg);
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, '#ECEFF1', 4, 70, 0.3, 2);
        });
        if (inView(w) && Math.random() < 0.2) spawnParticles(w.x - tide.dir * 10, w.y + 8, '#BCAAA4', 1, 30, 0.4, 3);
    }
    if (lead > T.span * 2 + 60) d.tide = null;
}
// 狼咬的嘴（灰色）、影狼的嘴（深灰藍、半透明）：跟熊嘴同一個畫法換顏色
const WOLF_JAW_FX = { jaw: '#78909C', alpha: 1 };
const SHADE_JAW_FX = { jaw: '#37474F', alpha: 0.65 };
// 相依：狼舔你一下，從狼到你一道淡綠的弧、你身上冒幾片嫩葉
class TendEffect extends TimedEffect {
    constructor(w, p) { super(p.pos, 0.5); this.w = w; this.p = p; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = this.w.pos, b = this.p.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#C5E1A5'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y - 6); ctx.quadraticCurveTo((a.x + b.x) / 2, Math.min(a.y, b.y) - 26, b.x, b.y - 10); ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 3; i++) {
            const ang = i * 2.1 + k * 3, x = b.x + Math.cos(ang) * 14, y = b.y - 10 - k * 22 + Math.sin(ang) * 5;
            ctx.fillStyle = '#AED581'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.ellipse(x, y, 4.5, 2.4, ang, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 守望：狼擋下那一下，狼身前一面銀白的半月擋光、幾道往外的亮線
class SentinelBlockEffect extends TimedEffect {
    constructor(at) { super({ x: at.x, y: at.y }, 0.35); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, R = 16 + 10 * k;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 6], ['#ECEFF1', 3]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y - 6, R, -Math.PI * 0.85, -Math.PI * 0.15); ctx.stroke(); }
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) { const a = -Math.PI * (0.2 + i * 0.15); ctx.beginPath(); ctx.moveTo(this.pos.x + Math.cos(a) * (R + 3), this.pos.y - 6 + Math.sin(a) * (R + 3)); ctx.lineTo(this.pos.x + Math.cos(a) * (R + 10), this.pos.y - 6 + Math.sin(a) * (R + 10)); ctx.stroke(); }
        ctx.restore();
    }
}
// 碎甲：怪身上幾道銀白的裂紋往外裂開，掉下兩三片碎甲
class ArmorCrackEffect extends TimedEffect {
    constructor(m) { super(m.pos, 0.45); this.m = m; this.seed = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, m = this.m, x = m.pos.x, y = m.pos.y - m.imageHeight * 0.2, s = Math.max(12, Math.min(22, m.radius * 1.4)), grow = Math.min(1, k * 4);
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 4], ['#ECEFF1', 2]]) {
            ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
            for (let i = 0; i < 4; i++) { const a = this.seed + i * 1.6; ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * s * 0.5 * grow, y + Math.sin(a) * s * 0.5 * grow); ctx.lineTo(x + Math.cos(a + 0.4) * s * grow, y + Math.sin(a + 0.4) * s * grow); }
            ctx.stroke();
        }
        ctx.fillStyle = '#B0BEC5'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (let i = 0; i < 3; i++) { const px = x + (i - 1) * s * 0.6, py = y + s * 0.4 + k * 18; ctx.beginPath(); ctx.moveTo(px - 3, py); ctx.lineTo(px, py - 3); ctx.lineTo(px + 3, py + 1); ctx.lineTo(px, py + 3); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}
// 碎甲中的怪：身上一直留著兩道銀白裂紋，看得出「這隻現在挨打更痛」（同時會有很多隻，畫成貼圖）
const crackMark = spriteOnce(20 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(10, 10);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [c, w] of [[SHAPE_OUTLINE, 3.4], ['#ECEFF1', 1.6]]) {
        g.strokeStyle = c; g.lineWidth = w; g.beginPath();
        g.moveTo(-6, -6); g.lineTo(-1.5, -0.5); g.lineTo(-4, 6); g.moveTo(-1.5, -0.5); g.lineTo(-7, 1.5);
        g.moveTo(6, -7); g.lineTo(1.5, -1); g.lineTo(6.5, 4.5); g.moveTo(1.5, -1); g.lineTo(3, -7.5);
        g.stroke();
    }
});
function drawExposed(ctx, m) {
    const s = Math.max(12, Math.min(22, m.radius * 1.4)), left = m.exposedUntil - worldTime;
    ctx.globalAlpha = left < 0.5 ? left * 2 : 1;
    ctx.drawImage(crackMark(), m.pos.x - s / 2, m.pos.y - m.imageHeight * 0.2 - s / 2, s, s);
    ctx.globalAlpha = 1;
}
// 拖行：被甩出去的怪後面拖一道灰白的塵土線
class DragEffect extends TimedEffect {
    constructor(m) { super(m.pos, WOLF_DRAG.time); this.m = m; this.trail = []; }
    update(dt) { super.update(dt); this.trail.push({ x: this.m.pos.x, y: this.m.pos.y }); }
    draw(ctx) {
        if (this.trail.length < 2) return;
        const k = 1 - this.life / this.duration;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [c, w, al] of [['#8D6E63', 10, 0.35], ['#D7CCC8', 4, 0.8]]) {
            ctx.globalAlpha = al * (1 - k * 0.6); ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); this.trail.forEach((q, i) => ctx[i ? 'lineTo' : 'moveTo'](q.x, q.y + 6)); ctx.stroke();
        }
        ctx.restore();
    }
}
// 伏擊：狼伏下去的地方冒出一叢搖晃的長草把牠蓋住
const grassTuft = spriteOnce(40 * 3, 26 * 3, g => {
    g.scale(3, 3); g.translate(20, 24);
    g.lineJoin = 'round';
    for (const [x, h, a, c] of [[-14, 14, -0.4, '#558B2F'], [-9, 20, -0.2, '#689F38'], [-3, 23, -0.05, '#7CB342'], [3, 22, 0.08, '#689F38'], [9, 19, 0.25, '#7CB342'], [14, 13, 0.45, '#558B2F'], [-6, 16, 0.15, '#8BC34A'], [6, 15, -0.15, '#8BC34A']]) {
        g.fillStyle = c; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x - 2.4, 0); g.quadraticCurveTo(x + Math.sin(a) * h * 0.5 - 1, -h * 0.6, x + Math.sin(a) * h, -h); g.quadraticCurveTo(x + Math.sin(a) * h * 0.5 + 1, -h * 0.5, x + 2.4, 0); g.closePath(); g.fill(); g.stroke();
    }
});
function drawAmbushGrass(ctx, w) {
    const sway = Math.sin(worldTime * 18 + w.uid) * 2;
    ctx.drawImage(grassTuft(), w.pos.x - 22 + sway, w.pos.y - 14, 44, 29);
}
// 影狼：每隻狼身後一隻深灰藍、半透明的影子狼，跟著狼的面向
function drawWolfShades(ctx) {
    ctx.globalAlpha = WOLF_SHADE.alpha;
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Wolf) || !s.image || s.ambushT > 0 || !inView(s.pos)) continue;
        const k = s.drawScale || 1, w = s.imageWidth * k, h = s.imageHeight * k, flip = s.facingDirection < 0, x = s.pos.x - s.facingDirection * WOLF_SHADE.back;
        ctx.drawImage(getSprite(s.image, s.imageWidth, s.imageHeight, WOLF_SHADE.tint, 0.85, flip), x - w / 2, s.pos.y - 4 - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
}
// 狼潮：一群灰白的野狼（狼的圖、淡銀色）排成一條帶子從畫面一側奔到另一側，一上一下地跑
function drawWolfTide(ctx, tide) {
    const img = images.druid_wolf;
    if (!img) return;
    const w = CONFIG.wolf.radius * CONFIG.wolf.imgScaleMultiplier, h = w * img.naturalHeight / img.naturalWidth, spr = getSprite(img, w, h, '#ECEFF1', 0.45, tide.dir < 0);
    for (const q of tide.wolves) {
        if (!inView(q)) continue;
        const bob = Math.abs(Math.sin(tide.t * 14 + q.bob)) * 5;
        ctx.globalAlpha = 0.35; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(q.x, q.y + h * 0.4, w * 0.35, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.drawImage(spr, q.x - w / 2, q.y - h / 2 - bob, w, h);
    }
}
// ---------- 聖林補的卡（規則在 OAK_SWING 那一段） ----------
function oakTop(o) { return { x: o.pos.x, y: o.pos.y - o.imageHeight * (o.drawScale || 1) * LEAF_FX.launch }; }
function nearestOak(pos) {
    let best = null, bd = Infinity;
    for (const o of oaks()) { const dd = distanceSq(o.pos, pos); if (dd < bd) { bd = dd; best = o; } }
    return best;
}
function oakSwing(o) {
    const S = OAK_SWING, dmg = o.attack * swingPer();
    monsterGrid.forEachTouching(o.pos, S.r, m => {
        if (!m.isAlive || distanceSq(m.pos, o.pos) > (S.r + m.radius) ** 2) return;
        m.takeDamage(dmg);
        if (m.isAlive && !(m instanceof BossMonster)) { const dir = normalizeVector({ x: m.pos.x - o.pos.x, y: m.pos.y - o.pos.y }); m.knockVel = { x: dir.x * S.knock, y: dir.y * S.knock }; }
    });
    if (inView(o.pos)) gameState.visualEffects.push(new BranchSweepEffect(o.pos));
}
function dropDeadwood(o, src) {
    const D = DEADWOOD, n = blessVal('deadwood'), list = [src];
    if (n > 1) {
        const near = [];
        monsterGrid.forEachInRadius(o.pos, D.reach, m => { if (m !== src && m.isAlive && !m.stealthed) near.push(m); });
        near.sort(() => Math.random() - 0.5);
        for (let i = 0; i < n - 1; i++) list.push(near.length ? near[i % near.length] : src);
    }
    const top = oakTop(o);
    list.forEach((m, i) => gameState.visualEffects.push(new DeadwoodEffect(top, m, o.attack * D.mult, i * 0.08)));
}
function releaseSquirrel(o, m) {
    const top = oakTop(o);
    druidState().squirrels.push({ x: top.x, y: top.y, from: top, to: m, t: 0, left: blessVal('squirrel'), last: null, dmg: o.attack * SQUIRREL.mult, face: 1 });
}
function releaseBeetles(o) {
    const n = blessVal('stagBeetle');
    for (let i = 0; i < n; i++) druidState().beetles.push({ x: o.pos.x + randomInRange(-10, 10), y: o.pos.y + 6, m: null, latch: 0, tick: 0, dmg: o.attack * STAG_BEETLE.mult, ang: Math.random() * Math.PI * 2, seed: Math.random() * 6 });
}
function forestLight(at) {
    const o = nearestOak(gameState.player.pos);
    if (!o) return;
    const dmg = o.attack * lightPer(), pos = { x: at.x, y: at.y };
    gameState.visualEffects.push(new SunbeamEffect(pos));
    afterDelay(FOREST_LIGHT.delay, () => monsterGrid.forEachTouching(pos, FOREST_LIGHT.r, m => { if (m.isAlive && distanceSq(m.pos, pos) <= (FOREST_LIGHT.r + m.radius) ** 2) m.takeDamage(dmg); }));
}
function updateGroveExtras(dt, d, p) {
    // 林風
    if (bl('forestWind') && p.isAlive && (d.windT -= dt) <= 0) {
        const o = nearOak(p) ? nearestOak(p.pos) : null;
        if (o && monsterGrid.nearest(p.pos, blessVal('forestWind'))) {
            d.windT = FOREST_WIND.every;
            const R = blessVal('forestWind'), dmg = o.attack * FOREST_WIND.mult;
            monsterGrid.forEachTouching(p.pos, R, m => {
                if (!m.isAlive || distanceSq(m.pos, p.pos) > (R + m.radius) ** 2) return;
                m.takeDamage(dmg);
                if (m.isAlive && !(m instanceof BossMonster)) { const dir = normalizeVector({ x: m.pos.x - p.pos.x, y: m.pos.y - p.pos.y }); m.knockVel = { x: dir.x * FOREST_WIND.knock, y: dir.y * FOREST_WIND.knock }; }
            });
            gameState.visualEffects.push(new ForestWindEffect(p, R));
            addWorldFx({ kind: 'leaves', x: p.pos.x, y: p.pos.y, r: R, count: 12, spin: Math.PI * 2, seed: Math.random() * 6, life: 0.6 });
        } else d.windT = 0.3;
    }
    // 樹苗
    if (bl('sapling') && p.isAlive && (d.saplingT -= dt) <= 0) {
        d.saplingT = SAPLING.every;
        const a = Math.random() * Math.PI * 2, src = eldestOak();
        const o = new SacredOak(p.pos.x + Math.cos(a) * SAPLING.offset, p.pos.y + Math.sin(a) * SAPLING.offset * 0.6, src ? src.level : 0, p);
        o.free = true; o.sapling = true; o.life = blessVal('sapling');
        gameState.summons.push(o);
        spawnParticles(o.pos.x, o.pos.y, '#C5E1A5', 14, 70, 0.5, 3);
    }
    // 松鼠：一下一下跳到怪頭上咬
    const S = SQUIRREL;
    for (let i = d.squirrels.length - 1; i >= 0; i--) {
        const q = d.squirrels[i];
        q.t += dt;
        if (q.to && !q.to.isAlive) q.to = nextSquirrelHop(q);
        if (!q.to) { if (inView(q)) spawnParticles(q.x, q.y, '#BCAAA4', 4, 50, 0.3, 2); d.squirrels.splice(i, 1); continue; }
        const k = Math.min(1, q.t / S.hop), tx = q.to.pos.x, ty = q.to.pos.y - q.to.imageHeight * 0.35;
        q.x = q.from.x + (tx - q.from.x) * k; q.y = q.from.y + (ty - q.from.y) * k - Math.sin(k * Math.PI) * S.arc;
        q.face = tx < q.from.x ? -1 : 1;
        if (k < 1) continue;
        q.to.takeDamage(q.dmg);
        if (inView(q)) spawnParticles(tx, ty, '#FFE0B2', 3, 50, 0.25, 2);
        q.last = q.to; q.left--; q.from = { x: tx, y: ty }; q.t = 0;
        q.to = q.left > 0 ? nextSquirrelHop(q) : null;
    }
    // 鍬形蟲：爬過去夾住
    const B = STAG_BEETLE;
    for (let i = d.beetles.length - 1; i >= 0; i--) {
        const b = d.beetles[i];
        if (!b.m || !b.m.isAlive) {
            if (b.latch > 0) { d.beetles.splice(i, 1); continue; }
            b.m = monsterGrid.nearest(b, B.find);
            if (!b.m) { d.beetles.splice(i, 1); continue; }
        }
        if (b.latch > 0) {
            b.x = b.m.pos.x + Math.cos(b.ang) * b.m.radius * 0.7; b.y = b.m.pos.y + Math.sin(b.ang) * b.m.radius * 0.4;
            b.latch -= dt; b.tick -= dt;
            if (b.tick <= 0) { b.tick = B.tick; b.m.takeDamage(b.dmg); }
            if (b.latch <= 0) d.beetles.splice(i, 1);
            continue;
        }
        const dx = b.m.pos.x - b.x, dy = b.m.pos.y - b.y, dist = Math.hypot(dx, dy) || 1;
        b.ang = Math.atan2(dy, dx);
        if (dist <= b.m.radius + 4) { b.latch = B.latch; b.tick = 0; b.ang = Math.atan2(-dy, -dx); continue; }
        const step = Math.min(dist, B.speed * dt);
        b.x += dx / dist * step; b.y += dy / dist * step;
    }
    // 根脈：每隔一下重算哪幾棵連在一起，碰到根的怪定時挨扎
    if (bl('rootWeb')) {
        if ((d.webT -= dt) <= 0) { d.webT = ROOT_WEB.refresh; d.webs = linkOaks(); }
        if ((d.webTick -= dt) <= 0) {
            d.webTick = ROOT_WEB.tick;
            for (const w of d.webs) {
                if (!w.a.isAlive || !w.b.isAlive) continue;
                const ax = w.a.pos.x, ay = w.a.pos.y, dx = w.b.pos.x - ax, dy = w.b.pos.y - ay, len = Math.hypot(dx, dy) || 1, dmg = Math.max(w.a.attack, w.b.attack) * ROOT_WEB.mult;
                monsterGrid.forEachTouching({ x: ax + dx / 2, y: ay + dy / 2 }, len / 2 + ROOT_WEB.width, m => {
                    if (m.isAlive && touchesSeg(w.a.pos, dx / len, dy / len, len, ROOT_WEB.width, m)) { m.takeDamage(dmg); if (inView(m.pos) && Math.random() < 0.3) spawnParticles(m.pos.x, m.pos.y + 6, BRAMBLE_THORN, 2, 50, 0.25, 2); }
                });
            }
        }
    } else d.webs.length = 0;
    // 紮根：站定就長成一棵樹（不放進 summons：怪不會去啃、不算林地），走動就拔起來
    const moving = Math.hypot(getMoveVector().x, getMoveVector().y) > 0.1;
    d.stillT = moving || !p.isAlive ? 0 : d.stillT + dt;
    if (bl('rootedSage') && d.stillT >= ROOTED.still) {
        if (!d.heroOak) {
            const src = eldestOak();
            d.heroOak = new SacredOak(p.pos.x, p.pos.y, src ? src.level : 0, p);
            d.heroOak.grow(DRUID.maxStage);
            d.heroOak.rootedAt = worldTime;
            spawnParticles(p.pos.x, p.pos.y + 10, '#8D6E63', 14, 70, 0.5, 3);
            spawnParticles(p.pos.x, p.pos.y - 30, '#AED581', 14, 70, 0.5, 3);
        }
        const o = d.heroOak;
        o.pos.x = o.anchor.x = p.pos.x; o.pos.y = o.anchor.y = p.pos.y;
        o.dropAcorns(dt);
        if (bl('leafBlade')) o.throwLeaf(dt);
        if (bl('oakOwl')) o.sendOwls(dt);
        o.groveTimers(dt);
    } else if (d.heroOak) {
        if (p.isAlive) spawnParticles(p.pos.x, p.pos.y + 12, '#8D6E63', 8, 60, 0.4, 2.5);
        d.heroOak = null;
    }
}
function nextSquirrelHop(q) {
    let best = null, bd = SQUIRREL.reach * SQUIRREL.reach;
    monsterGrid.forEachInRadius(q, SQUIRREL.reach, m => {
        if (!m.isAlive || m.stealthed || m === q.last) return;
        const dd = distanceSq(m.pos, q);
        if (dd < bd) { bd = dd; best = m; }
    });
    return best || (q.last && q.last.isAlive ? q.last : null);
}
// 每棵橡樹連到 reach 內最近的 links 棵（重複的那條只留一條）
function linkOaks() {
    const list = oaks(), out = [], seen = new Set();
    for (const a of list) {
        const near = list.filter(b => b !== a && distanceSq(a.pos, b.pos) <= ROOT_WEB.reach * ROOT_WEB.reach).sort((x, y) => distanceSq(a.pos, x.pos) - distanceSq(a.pos, y.pos)).slice(0, ROOT_WEB.links);
        for (const b of near) {
            const key = a.seq < b.seq ? `${a.seq}-${b.seq}` : `${b.seq}-${a.seq}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ a, b, seed: (a.seq * 7 + b.seq * 13) % 10 });
        }
    }
    return out;
}
// 掃枝：一根長著葉子的粗樹枝繞著橡樹掃一整圈，後面拖一道淡綠的掃痕
const branchSprite = spriteOnce(60 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(2, 11);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [c, w] of [[SHAPE_OUTLINE, 6], ['#6D4C41', 3.6]]) {
        g.strokeStyle = c; g.lineWidth = w;
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(26, -3, 54, 1); g.stroke();
        g.lineWidth = w * 0.65; g.beginPath(); g.moveTo(24, -1); g.lineTo(34, -8); g.moveTo(38, 0); g.lineTo(46, 7); g.stroke();
    }
    for (const [x, y, a] of [[33, -9, -0.6], [46, 8, 0.6], [54, 1, 0], [44, -4, -0.3], [20, 3, 0.5]]) {
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = '#7CB342'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(-1, 0); g.quadraticCurveTo(4, -5, 9, 0); g.quadraticCurveTo(4, 5, -1, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#C5E1A5'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(7, 0); g.stroke();
        g.restore();
    }
});
class BranchSweepEffect extends TimedEffect {
    constructor(pos) { super({ x: pos.x, y: pos.y }, OAK_SWING.time); this.a0 = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, R = OAK_SWING.r, a = this.a0 + k * Math.PI * 2, base = ctx.getTransform(), cy = this.pos.y - 10;
        ctx.save();
        ctx.globalAlpha = 0.55 * (1 - k * 0.5); ctx.strokeStyle = '#C5E1A5'; ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.ellipse(this.pos.x, cy, R * 0.85, R * 0.5, 0, a - 1.6, a); ctx.stroke();
        ctx.restore();
        drawImageAt(ctx, base, branchSprite(), this.pos.x, cy, a, 1, 0, -11 * R / 60, R, 22 * R / 60);
        ctx.setTransform(base);
    }
}
// 枯枝：一根灰褐色、斷口發白、帶小分岔的枯枝從樹冠掉下來（邊掉邊轉），砸在怪身上碎成木屑
const deadBranch = spriteOnce(40 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(4, 8);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [c, w] of [[SHAPE_OUTLINE, 5], ['#8D7B6B', 3]]) {
        g.strokeStyle = c; g.lineWidth = w;
        g.beginPath(); g.moveTo(0, 1); g.lineTo(14, -1); g.lineTo(31, 2); g.stroke();
        g.lineWidth = w * 0.6; g.beginPath(); g.moveTo(12, -1); g.lineTo(18, -6); g.moveTo(22, 0); g.lineTo(27, 5); g.stroke();
    }
    g.fillStyle = '#EFEBE9'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    g.beginPath(); g.ellipse(31.5, 2, 1.4, 2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#5D4037'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(4, 0.5); g.lineTo(10, 0); g.moveTo(17, -0.4); g.lineTo(24, 0.8); g.stroke();
});
class DeadwoodEffect extends TimedEffect {
    constructor(top, m, dmg, delay) { super({ x: m.pos.x, y: m.pos.y }, delay + DEADWOOD.fall + 0.25); this.from = top; this.m = m; this.dmg = dmg; this.delay = delay; this.hit = false; this.spin = Math.random() * 6; }
    update(dt) {
        super.update(dt);
        if (this.m.isAlive) { this.pos.x = this.m.pos.x; this.pos.y = this.m.pos.y; }
        if (this.hit || this.duration - this.life - this.delay < DEADWOOD.fall) return;
        this.hit = true;
        const at = this.pos, R = DEADWOOD.r;
        monsterGrid.forEachTouching(at, R, o => { if (o.isAlive && distanceSq(o.pos, at) <= (R + o.radius) ** 2) o.takeDamage(this.dmg); });
        if (inView(at)) { spawnParticles(at.x, at.y - 6, '#8D7B6B', 8, 90, 0.35, 2.5); spawnParticles(at.x, at.y - 6, '#EFEBE9', 4, 70, 0.3, 2); }
    }
    draw(ctx) {
        const t = this.duration - this.life - this.delay;
        if (t < 0 || !inView(this.pos)) return;
        const base = ctx.getTransform(), k = Math.min(1, t / DEADWOOD.fall), tx = this.pos.x, ty = this.pos.y - 10;
        const x = this.from.x + (tx - this.from.x) * k, y = this.from.y + (ty - this.from.y) * k * k, a = t < DEADWOOD.fall ? this.spin + k * 5 : this.spin + 5;
        ctx.globalAlpha = t < DEADWOOD.fall ? 1 : 1 - (t - DEADWOOD.fall) / 0.25;
        drawImageAt(ctx, base, deadBranch(), x, y, a, 1, -16, -6.5, 32, 13);
        ctx.setTransform(base);
        ctx.globalAlpha = 1;
    }
}
// 松鼠：橘褐色的松鼠（米白肚子、大蓬鬆捲尾、尖耳、黑眼），在怪頭上一下一下跳
const squirrelSprite = spriteOnce(28 * 3, 26 * 3, g => {
    g.scale(3, 3); g.translate(14, 14);
    g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.3;
    g.fillStyle = '#A1663A';
    g.beginPath(); g.moveTo(-4, 6); g.bezierCurveTo(-16, 6, -16, -14, -6, -12); g.bezierCurveTo(-1, -11, -3, -5, -7, -6); g.bezierCurveTo(-10, -2, -8, 3, -2, 3); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#C4894F'; g.beginPath(); g.moveTo(-10, -9); g.bezierCurveTo(-13, -4, -12, 2, -6, 4); g.quadraticCurveTo(-10, -2, -8, -8); g.closePath(); g.fill();
    g.fillStyle = '#B8743F';
    g.beginPath(); g.ellipse(2, 3, 6.5, 5.5, -0.2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(7, -3, 4.6, 4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(5, -6); g.lineTo(5.5, -10.5); g.lineTo(8, -6.5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFF3E0'; g.beginPath(); g.ellipse(3.5, 4.5, 3.4, 3.4, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(9.5, -1.5, 1.8, 1.4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#212121'; g.beginPath(); g.arc(8, -4, 1, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(11.4, -2.2, 0.7, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#B8743F'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
    g.beginPath(); g.ellipse(6, 7.5, 2.6, 1.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
});
const squirrelFlip = spriteOnce(28 * 3, 26 * 3, g => { g.translate(28 * 3, 0); g.scale(-1, 1); g.drawImage(squirrelSprite(), 0, 0); });
function drawSquirrels(ctx, list) {
    for (const q of list) if (inView(q)) ctx.drawImage(q.face < 0 ? squirrelFlip() : squirrelSprite(), q.x - 11, q.y - 11, 22, 20);
}
// 鍬形蟲：深褐近黑的亮殼（左右兩片鞘翅、中間一道縫、亮點），頭前一對大大的鹿角形大顎，六隻細腳；夾住時大顎一開一合
const beetleFrames = [0, 1].map(f => spriteOnce(24 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(10, 10);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (const s of [-1, 1]) for (const x of [-4, 0, 4]) { g.beginPath(); g.moveTo(x, s * 3); g.lineTo(x - 1.5, s * 7); g.lineTo(x - 3, s * 8); g.stroke(); }
    const open = f ? 0.35 : 0;
    for (const s of [-1, 1]) {
        g.save(); g.translate(6, s * 1.5); g.rotate(s * (0.2 + open));
        g.fillStyle = '#A1887F'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, -1); g.quadraticCurveTo(7, -s * 1 - 1, 11, -s * 3.5); g.lineTo(9.5, -s * 2.2); g.lineTo(8, -s * 3.2); g.quadraticCurveTo(5, s * 0.5, 0, 1.2); g.closePath(); g.fill(); g.stroke();
        g.restore();
    }
    g.fillStyle = '#4E342E'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(5, 0, 2.8, 2.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#3E2723'; g.beginPath(); g.ellipse(-3, 0, 6.5, 4.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#1B0F0B'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(3, 0); g.lineTo(-9, 0); g.stroke();
    g.fillStyle = '#8D6E63'; g.beginPath(); g.ellipse(-2, -2, 2.4, 0.9, -0.2, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(-2, 2, 2.4, 0.9, 0.2, 0, Math.PI * 2); g.fill();
}));
function drawBeetles(ctx, list) {
    const base = ctx.getTransform();
    for (const b of list) {
        if (!inView(b)) continue;
        const f = b.latch > 0 ? Math.floor((worldTime + b.seed) * 8) % 2 : 0, a = b.latch > 0 ? b.ang + Math.PI : b.ang;
        drawImageAt(ctx, base, beetleFrames[f](), b.x, b.y - 2, a, 1, -13, -12.5, 30, 25);
        ctx.setTransform(base);
    }
}
// 林風：三道淡綠白的風痕繞著你往外旋開（風痕尾巴細、頭粗），跟著一陣落葉
class ForestWindEffect extends TimedEffect {
    constructor(p, R) { super({ x: p.pos.x, y: p.pos.y }, 0.45); this.R = R; this.a0 = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, R = this.R * (0.35 + 0.65 * k);
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const a = this.a0 + i * Math.PI * 2 / 3 + k * 2.4;
            for (const [c, w, al] of [['#F1F8E9', 7, 0.35], ['#DCEDC8', 3.4, 0.9]]) {
                ctx.globalAlpha = al * (1 - k); ctx.strokeStyle = c; ctx.lineWidth = w * (1 - k * 0.5);
                ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y, R, R * 0.6, 0, a, a + 1.4); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 林光：一道從天上照下來的金白色光柱（外層淡金、內芯白，邊緣幾片樹葉的影子飄過），落點一圈光暈
class SunbeamEffect extends TimedEffect {
    constructor(at) { super(at, FOREST_LIGHT.time); this.leaves = [Math.random(), Math.random()]; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, a = k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75, R = FOREST_LIGHT.r, x = this.pos.x, y = this.pos.y, top = y - 230;
        ctx.save();
        for (const [c, w, al] of [['#FFF59D', R * 1.4, 0.25], ['#FFF9C4', R * 0.8, 0.45], ['#FFFFFF', R * 0.3, 0.8]]) {
            ctx.globalAlpha = al * a; ctx.fillStyle = c;
            ctx.beginPath(); ctx.moveTo(x - w * 0.35, top); ctx.lineTo(x + w * 0.35, top); ctx.lineTo(x + w / 2, y); ctx.lineTo(x - w / 2, y); ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = a; ctx.fillStyle = '#FFF9C4';
        ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = a * 0.7; ctx.fillStyle = '#7CB342';
        for (const s of this.leaves) { const ly = top + (y - top) * ((s + k) % 1), lx = x + Math.sin((s + k) * 9) * R * 0.3; ctx.beginPath(); ctx.ellipse(lx, ly, 4, 2, s * 6, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }
}
// 根脈：兩棵橡樹之間地面上隆起一條彎彎曲曲的褐色樹根（深色描邊、淺色背脊、每隔一段冒一根米白小刺）
function drawRootWebs(ctx, webs) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const w of webs) {
        if (!w.a.isAlive || !w.b.isAlive || (!inView(w.a.pos) && !inView(w.b.pos))) continue;
        const ax = w.a.pos.x, ay = w.a.pos.y + 6, bx = w.b.pos.x, by = w.b.pos.y + 6, dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, bend = (w.seed - 5) * 2.4;
        const c1x = ax + dx * 0.33 + nx * bend * 2, c1y = ay + dy * 0.33 + ny * bend * 2, c2x = ax + dx * 0.66 - nx * bend * 1.5, c2y = ay + dy * 0.66 - ny * bend * 1.5;
        for (const [c, lw] of [[SHAPE_OUTLINE, 8], ['#6D4C41', 5], ['#A1887F', 1.6]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, bx, by); ctx.stroke();
        }
        ctx.fillStyle = BRAMBLE_THORN; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 0.9;
        const n = Math.floor(len / 26);
        for (let i = 1; i < n; i++) {
            const t = i / n, u = 1 - t, px = u * u * u * ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * bx, py = u * u * u * ay + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * by, s = i % 2 ? 1 : -1;
            ctx.beginPath(); ctx.moveTo(px - dx / len * 2, py - dy / len * 2); ctx.lineTo(px + nx * s * 6, py + ny * s * 6 - 2); ctx.lineTo(px + dx / len * 2, py + dy / len * 2); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
    }
    ctx.restore();
}
// 紮根：你腳下往四周伸出一圈褐色樹根（扎進土裡），頭頂冒出一團橡樹葉冠；剛紮下去時長出來
// 根：從腳底往外伸、越伸越細的彎根（深褐、上緣一道淺色、末端分岔扎進土裡），壓扁成透視的地面
const ROOT_LINES = [[-26, 4, -14, 9], [26, 4, 14, 9], [-18, 11, -8, 6], [18, 11, 8, 6], [-4, 12, -2, 7], [9, 12, 5, 7], [-28, -2, -14, 1], [28, -1, 14, 1]];
const rootFeet = spriteOnce(64 * 3, 28 * 3, g => {
    g.scale(3, 3); g.translate(32, 10);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.fillStyle = 'rgba(62, 39, 35, 0.55)'; g.beginPath(); g.ellipse(0, 4, 26, 7, 0, 0, Math.PI * 2); g.fill();
    for (const [x1, y1, cx, cy] of ROOT_LINES) {
        const len = Math.hypot(x1, y1) || 1, nx = -y1 / len, ny = x1 / len, w0 = 2.6;
        g.fillStyle = '#5D4037'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(nx * w0, ny * w0); g.quadraticCurveTo(cx + nx * 1.2, cy + ny * 1.2, x1, y1); g.quadraticCurveTo(cx - nx * 1.2, cy - ny * 1.2, -nx * w0, -ny * w0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#8D6E63'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(nx * w0 * 0.5, ny * w0 * 0.5); g.quadraticCurveTo(cx + nx * 0.6, cy + ny * 0.6, x1 * 0.85, y1 * 0.85); g.stroke();
        g.strokeStyle = '#4E342E'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x1 * 0.8, y1 * 0.8); g.lineTo(x1 * 0.8 + nx * 3, y1 * 0.8 + ny * 3 + 1.5); g.stroke();
    }
    g.fillStyle = '#4E342E'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1; g.beginPath(); g.ellipse(0, 0, 8, 3.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
});

function drawRootedHero(ctx, p) {
    const o = druidState().heroOak;
    if (!o || !bl('rootedSage')) return;
    const k = Math.min(1, (worldTime - o.rootedAt) / 0.3), w = 64 * k;
    ctx.drawImage(rootFeet(), p.pos.x - w / 2, p.pos.y + p.imageHeight * 0.36 - 10 * k, w, 28 * k);
    // 頭頂長出的樹冠直接取橡樹圖的上半截（跟林地裡的橡樹同一個畫風）
    const img = images.sacred_oak;
    if (!img || !img.naturalWidth) return;
    const cw = 54 * k, ch = cw * img.naturalHeight * ROOTED.crown / img.naturalWidth, sway = Math.sin(worldTime * 2) * 1.5;
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight * ROOTED.crown, p.pos.x - cw / 2 + sway, p.pos.y - p.imageHeight * 0.5 - ch, cw, ch);
}
// ---------- 巨熊補的卡（規則在 BEAR_LOG 那一段） ----------
function rollLogs(bear, m) {
    const L = BEAR_LOG, n = blessVal('bearLog'), a0 = Math.atan2(m.pos.y - bear.pos.y, m.pos.x - bear.pos.x), dmg = bear.attack * L.mult * groveMult(bear.pos);
    for (let i = 0; i < n; i++) {
        const a = a0 + (i - (n - 1) / 2) * L.spread;
        druidState().logs.push({ x: bear.pos.x + Math.cos(a) * bear.radius, y: bear.pos.y + Math.sin(a) * bear.radius, ux: Math.cos(a), uy: Math.sin(a), left: L.len, roll: 0, dmg, hit: new Set() });
    }
    bear.facingDirection = Math.cos(a0) < 0 ? -1 : 1;
}
function maulBites(bear, t, dmg) {
    const n = blessVal('bearMaul');
    for (let i = 0; i < n; i++) afterDelay(i * BEAR_MAUL.gap, () => {
        if (!bear.isAlive || !t.isAlive || distanceSq(bear.pos, t.pos) > (bear.attackRange + bear.radius + t.radius) ** 2) return;
        t.takeDamage(dmg);
        if (inView(t.pos)) gameState.visualEffects.push(new MaulEffect(t));
    });
}
function pawBurst(m, dmg) {
    const R = PAW_MARK.r, at = { x: m.pos.x, y: m.pos.y };
    m.pawMark = 0;
    monsterGrid.forEachTouching(at, R, o => { if (o.isAlive && distanceSq(o.pos, at) <= (R + o.radius) ** 2) o.takeDamage(dmg); });
    if (inView(at)) { gameState.visualEffects.push(new PawBurstEffect(at)); spawnParticles(at.x, at.y, MUD.dry, 10, 100, 0.45, 3); }
}
function bearEcho() {
    for (const s of gameState.summons) {
        if (!s.isAlive || !(s instanceof Bear) || s.sleepT > 0) continue;
        const R = BEAR_ECHO.r, dmg = s.attack * echoPer() * groveMult(s.pos);
        monsterGrid.forEachTouching(s.pos, R, m => { if (m.isAlive && distanceSq(m.pos, s.pos) <= (R + m.radius) ** 2) m.takeDamage(dmg); });
        if (inView(s.pos)) gameState.visualEffects.push(new EchoSwipeEffect(s));
    }
}
function thornsBack(bear, src, amount) {
    src.takeDamage(amount * BEAR_THORNS.mult);
    if (inView(bear.pos) && gameState.visualEffects.length < ambientEffectCap()) gameState.visualEffects.push(new ThornPrickEffect(bear, src));
}
function updateBearExtras(dt, d, p) {
    const L = BEAR_LOG;
    for (let i = d.logs.length - 1; i >= 0; i--) {
        const g = d.logs[i], step = Math.min(g.left, L.speed * dt);
        g.x += g.ux * step; g.y += g.uy * step; g.left -= step; g.roll += step / L.r;
        const from = { x: g.x - g.uy * L.half, y: g.y + g.ux * L.half };
        monsterGrid.forEachTouching(g, L.half + L.r, m => {
            if (!m.isAlive || g.hit.has(m) || !touchesSeg(from, -g.uy, g.ux, L.half * 2, L.r, m)) return;
            g.hit.add(m);
            m.takeDamage(g.dmg);
            if (m.isAlive && !(m instanceof BossMonster)) m.knockVel = { x: g.ux * L.knock, y: g.uy * L.knock };
            if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, MUD.dry, 4, 70, 0.3, 2.5);
        });
        if (g.left <= 0) { if (inView(g)) spawnParticles(g.x, g.y, LOG_FX.bark, 8, 70, 0.4, 3); d.logs.splice(i, 1); }
    }
    if (bl('bearSalmon') && p.isAlive && (d.fishT -= dt) <= 0) {
        const bears = gameState.summons.filter(s => s.isAlive && s instanceof Bear && s.sleepT <= 0);
        if (bears.length) {
            d.fishT = BEAR_SALMON.every;
            const b = bears[Math.floor(Math.random() * bears.length)], a = Math.random() * Math.PI * 2;
            d.fish.push({ from: { x: b.pos.x, y: b.pos.y - b.imageHeight * 0.3 }, x: p.pos.x + Math.cos(a) * BEAR_SALMON.near, y: p.pos.y + Math.sin(a) * BEAR_SALMON.near * 0.7, t: 0, seed: Math.random() * 6 });
            if (inView(b.pos)) spawnParticles(b.pos.x, b.pos.y, '#81D4FA', 10, 80, 0.4, 2.5);
        } else d.fishT = 1;
    }
    for (let i = d.fish.length - 1; i >= 0; i--) {
        const f = d.fish[i];
        f.t += dt;
        if (f.t > BEAR_SALMON.flight + BEAR_SALMON.life) { d.fish.splice(i, 1); continue; }
        if (f.t < BEAR_SALMON.flight || !p.isAlive || distanceSq(f, p.pos) > (BEAR_SALMON.pick + p.radius) ** 2) continue;
        d.fish.splice(i, 1);
        const heal = Math.round(p.maxHealth * blessVal('bearSalmon'));
        p.heal(heal);
        spawnFloatText(p.pos.x, p.pos.y - 30, `+${formatNumberK(heal)}`, '#C5E1A5', 13, 0.9, 'bearSalmon');
        spawnParticles(f.x, f.y, '#81D4FA', 12, 80, 0.4, 2.5);
        Sfx.play('pick');
    }
}
// 線段（from 起、方向 ux,uy、長 len、半寬 w）碰不碰得到怪的身體
function touchesSeg(from, ux, uy, len, w, m) {
    const px = m.pos.x - from.x, py = m.pos.y - from.y, t = Math.max(0, Math.min(len, px * ux + py * uy));
    const dx = px - ux * t, dy = py - uy * t, r = w + m.radius;
    return dx * dx + dy * dy <= r * r;
}
// 泥巴的顏色：濕的深褐、乾的土黃
const MUD = { wet: '#5D4037', dark: '#4E342E', dry: '#A1887F', shine: '#8D6E63' };
// 滾木：一根帶樹皮的圓木（側面看得到一圈圈年輪），橫著往前滾，樹皮紋路跟著滾動轉
const LOG_FX = { bark: '#6D4C41', barkDark: '#4E342E', groove: '#3E2723', end: '#D7B98E', ring: '#A1887F', frames: 4 };
const logFrames = Array.from({ length: LOG_FX.frames }, (_, f) => spriteOnce(44 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(22, 10);
    g.lineJoin = 'round';
    g.fillStyle = LOG_FX.bark; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.rect(-17, -7, 34, 14); g.fill(); g.stroke();
    g.save(); g.beginPath(); g.rect(-17, -7, 34, 14); g.clip();
    g.strokeStyle = LOG_FX.groove; g.lineWidth = 1.2;
    for (let i = -2; i < 4; i++) { const y = -7 + ((i * 5 + f * 5 / LOG_FX.frames) % 15 + 15) % 15; g.beginPath(); g.moveTo(-17, y); g.bezierCurveTo(-6, y - 1.5, 6, y + 1.5, 17, y); g.stroke(); }
    g.fillStyle = LOG_FX.barkDark; g.fillRect(-17, 3, 34, 4);
    g.restore();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6; g.beginPath(); g.rect(-17, -7, 34, 14); g.stroke();
    for (const s of [-1, 1]) {
        g.fillStyle = LOG_FX.end; g.beginPath(); g.ellipse(s * 17, 0, 3.6, 7, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = LOG_FX.ring; g.lineWidth = 0.8; g.beginPath(); g.ellipse(s * 17, 0, 2, 4.2, 0, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.ellipse(s * 17, 0, 0.8, 1.8, 0, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    }
}));
function drawLogs(ctx, logs) {
    const base = ctx.getTransform();
    for (const g of logs) {
        if (!inView(g)) continue;
        const img = logFrames[Math.floor(g.roll * 2) % LOG_FX.frames](), a = Math.atan2(g.uy, g.ux) + Math.PI / 2;
        ctx.globalAlpha = 0.35; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(g.x, g.y + 6, 20, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
        drawImageAt(ctx, base, img, g.x, g.y - 4, a, 1, -22, -10, 44, 20);
        ctx.setTransform(base);
    }
}
// 撈魚：一條銀色的魚（藍綠的背、白肚、尾鰭、背鰭、圓眼），飛過來時翻著轉，落地後在地上一下一下拍尾巴
const fishSprite = spriteOnce(34 * 3, 18 * 3, g => {
    g.scale(3, 3); g.translate(17, 9);
    g.lineJoin = 'round'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
    g.fillStyle = '#4DB6AC'; g.beginPath(); g.moveTo(-15, -6); g.lineTo(-9, 0); g.lineTo(-15, 6); g.quadraticCurveTo(-13, 0, -15, -6); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-3, -5); g.quadraticCurveTo(0, -9, 4, -6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#CFD8DC'; g.beginPath(); g.moveTo(-10, 0); g.bezierCurveTo(-6, -7, 8, -7, 13, 0); g.bezierCurveTo(8, 6, -6, 6, -10, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#26A69A'; g.beginPath(); g.moveTo(-9, -1); g.bezierCurveTo(-5, -6, 7, -6, 12, -1); g.quadraticCurveTo(2, -2, -9, -1); g.closePath(); g.fill();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.ellipse(2, 2.5, 6, 1.4, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#90A4AE'; g.lineWidth = 0.8; g.beginPath(); g.arc(6, 0, 3, -1.2, 1.2); g.stroke();
    g.fillStyle = '#FFFFFF'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9; g.beginPath(); g.arc(9, -1.2, 1.6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#212121'; g.beginPath(); g.arc(9.4, -1.2, 0.8, 0, Math.PI * 2); g.fill();
});
function drawFish(ctx, list) {
    const S = BEAR_SALMON, base = ctx.getTransform(), img = fishSprite();
    for (const f of list) {
        let x = f.x, y = f.y, a;
        if (f.t < S.flight) {
            const k = f.t / S.flight;
            x = f.from.x + (f.x - f.from.x) * k; y = f.from.y + (f.y - f.from.y) * k - Math.sin(k * Math.PI) * S.arc;
            a = k * Math.PI * 4;
        } else {
            const flop = Math.max(0, Math.sin((f.t + f.seed) * 7)) ** 4;
            a = Math.sin((f.t + f.seed) * 7) * 0.4; y -= flop * 6;
            const blink = f.t > S.flight + S.life - 2 && Math.floor(f.t * 6) % 2;
            if (blink) continue;
            ctx.drawImage(getGlowSprite('#B2EBF2'), f.x - 20, f.y - 20, 40, 40);
        }
        if (!inView({ x, y })) continue;
        drawImageAt(ctx, base, img, x, y - 4, a, 1, -14, -7.5, 28, 15);
        ctx.setTransform(base);
    }
}
const BEAR_JAW_FX = { jaw: '#5D4037', alpha: 1 };
// 咬住：一張熊嘴（深褐的上下顎、一排白牙、兩顆大犬齒）在怪身上咬合
class MaulEffect extends TimedEffect {
    constructor(t, look = BEAR_JAW_FX) { super({ x: t.pos.x, y: t.pos.y - t.imageHeight * 0.2 }, 0.24); this.s = Math.max(14, Math.min(24, t.radius * 1.6)); this.look = look; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, close = k < 0.45 ? k / 0.45 : 1, open = (1 - close) * this.s * 0.55, s = this.s, x = this.pos.x, y = this.pos.y;
        ctx.save();
        ctx.globalAlpha = (k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3) * this.look.alpha;
        ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
        for (const dir of [-1, 1]) {
            const jy = y + dir * (open + 2);
            ctx.fillStyle = this.look.jaw;
            ctx.beginPath(); ctx.moveTo(x - s, jy); ctx.quadraticCurveTo(x, jy + dir * s * 0.75, x + s, jy); ctx.lineTo(x + s * 0.85, jy + dir * 3); ctx.quadraticCurveTo(x, jy + dir * s * 0.55, x - s * 0.85, jy + dir * 3); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#FFF8E1';
            for (let i = 0; i < 5; i++) {
                const tx = x - s * 0.7 + i * s * 0.35, big = i === 0 || i === 4, h = big ? s * 0.45 : s * 0.25;
                ctx.beginPath(); ctx.moveTo(tx - 2.6, jy); ctx.lineTo(tx, jy - dir * h); ctx.lineTo(tx + 2.6, jy); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 磨爪：熊身前三道往下刮的白亮爪痕（磨的那一下），之後蓄著的掌由 drawBearExtras 在熊掌上畫三根發亮的爪
class WhetEffect extends TimedEffect {
    constructor(b) { super(b.pos, 0.35); this.b = b; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, b = this.b, x = b.pos.x + b.facingDirection * b.radius * 1.4, y = b.pos.y - b.imageHeight * 0.15;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const ox = (i - 1) * 5, len = 16 * Math.min(1, k * 3);
            for (const [c, w] of [[SHAPE_OUTLINE, 4], ['#FFF8E1', 2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x + ox, y - 8); ctx.quadraticCurveTo(x + ox + 3, y, x + ox, y - 8 + len); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 磨過的爪拍下去：三道金白色的大爪痕斜斜劃過怪的身體
class ClawRakeEffect extends TimedEffect {
    constructor(t, dir) { super({ x: t.pos.x, y: t.pos.y - t.imageHeight * 0.2 }, 0.3); this.dir = dir; this.s = Math.max(16, Math.min(30, t.radius * 2)); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, s = this.s, x = this.pos.x, y = this.pos.y, d = this.dir, grow = Math.min(1, k * 4);
        ctx.save();
        ctx.globalAlpha = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const o = (i - 1) * s * 0.32, x0 = x - d * s * 0.6 + o, y0 = y - s * 0.6, x1 = x0 + d * s * 1.2 * grow, y1 = y0 + s * 1.2 * grow;
            for (const [c, w] of [[SHAPE_OUTLINE, 6], ['#FFE082', 3.6], ['#FFFFFF', 1.4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 掌印：怪身上印著一個深褐色的熊掌印（掌心＋四顆趾頭）；種子砸到時掌印變大炸開成一圈土
const pawPrint = spriteOnce(20 * 3, 20 * 3, g => {
    g.scale(3, 3); g.translate(10, 11);
    g.fillStyle = '#6D4C41'; g.strokeStyle = '#FFE0B2'; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 3, 5.5, 4.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    for (const [x, y] of [[-6, -3], [-2.2, -6.5], [2.2, -6.5], [6, -3]]) { g.beginPath(); g.ellipse(x, y, 2, 2.6, x * 0.08, 0, Math.PI * 2); g.fill(); g.stroke(); }
});
function drawPawMark(ctx, m) {
    const s = Math.min(18, Math.max(11, m.radius * 1.3)), left = m.pawMark - worldTime;
    ctx.globalAlpha = left < 1 ? left : 0.9;
    ctx.drawImage(pawPrint(), m.pos.x - s / 2, m.pos.y - m.imageHeight * 0.15 - s / 2, s, s);
    ctx.globalAlpha = 1;
}
class PawBurstEffect extends TimedEffect {
    constructor(at) { super(at, 0.4); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, R = PAW_MARK.r, s = 16 + R * 1.6 * k;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(pawPrint(), this.pos.x - s / 2, this.pos.y - 6 - s / 2, s, s);
        ctx.strokeStyle = '#A1887F'; ctx.lineWidth = 4 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y, R * (0.4 + 0.6 * k), R * (0.4 + 0.6 * k) * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
}
// 同心：熊跟著你拍，熊身上一個金色熊掌一閃、身邊一圈淡金的拍擊弧
class EchoSwipeEffect extends TimedEffect {
    constructor(b) { super(b.pos, 0.28); this.b = b; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, b = this.b, R = BEAR_ECHO.r * (0.5 + 0.5 * k);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#FFE082'; ctx.lineWidth = 5 * (1 - k) + 1.5;
        ctx.beginPath(); ctx.ellipse(b.pos.x, b.pos.y + 4, R, R * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
        const s = 22 + 8 * k;
        ctx.drawImage(getGlowSprite('#FFE082'), b.pos.x - s, b.pos.y - b.imageHeight * 0.55 - s, s * 2, s * 2);
        ctx.drawImage(pawPrint(), b.pos.x - s / 2, b.pos.y - b.imageHeight * 0.55 - s / 2, s, s);
        ctx.restore();
    }
}
// 荊甲：熊扎回打牠的怪，幾根米白色的刺從熊身上射向那隻怪
class ThornPrickEffect extends TimedEffect {
    constructor(b, m) { super({ x: b.pos.x, y: b.pos.y - 6 }, 0.2); this.to = { x: m.pos.x, y: m.pos.y - 6 }; this.seed = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, dx = this.to.x - this.pos.x, dy = this.to.y - this.pos.y, a = Math.atan2(dy, dx);
        ctx.save();
        ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1; ctx.fillStyle = BRAMBLE_THORN;
        for (let i = 0; i < 3; i++) {
            const kk = Math.min(1, k * 1.3 + i * 0.08), o = (i - 1) * 5, x = this.pos.x + dx * kk - Math.sin(a) * o, y = this.pos.y + dy * kk + Math.cos(a) * o;
            ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6); ctx.lineTo(x - Math.sin(a) * 2, y + Math.cos(a) * 2); ctx.lineTo(x + Math.sin(a) * 2, y - Math.cos(a) * 2); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 熊身上的東西：泥浴裹著的泥巴、磨過的爪（還有幾掌就亮幾根）、荊甲的荊棘
const mudCoat = spriteOnce(40 * 3, 30 * 3, g => {
    g.scale(3, 3); g.translate(20, 15);
    g.fillStyle = MUD.wet; g.strokeStyle = MUD.dark; g.lineWidth = 0.8;
    for (const [x, y, rx, ry] of [[-10, -4, 5, 3.5], [2, -7, 6, 3], [11, -2, 4.5, 4], [-4, 5, 7, 3.5], [8, 7, 4, 2.5], [-14, 6, 3, 2.5]]) { g.beginPath(); g.ellipse(x, y, rx, ry, 0.2, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = MUD.shine;
    for (const [x, y] of [[-11, -5.5], [1, -8.5], [-5, 3.5]]) { g.beginPath(); g.ellipse(x, y, 2, 0.9, 0.2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = MUD.wet;
    for (const [x, y] of [[-4, 9], [6, 10]]) { g.beginPath(); g.moveTo(x - 1.5, y - 2); g.quadraticCurveTo(x, y + 4, x + 1.5, y - 2); g.fill(); }
});
const thornCoat = spriteOnce(44 * 3, 34 * 3, g => {
    g.scale(3, 3); g.translate(22, 17);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 3.4; g.beginPath(); g.arc(0, 6, 17, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.strokeStyle = BRAMBLE_VINE; g.lineWidth = 2; g.stroke();
    g.fillStyle = BRAMBLE_THORN; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (let i = 0; i < 9; i++) {
        const a = Math.PI * (1.08 + i * 0.105), c = Math.cos(a), s = Math.sin(a), x = c * 17, y = 6 + s * 17;
        g.beginPath(); g.moveTo(x - s * 1.6, y + c * 1.6); g.lineTo(x + c * 6, y + s * 6); g.lineTo(x + s * 1.6, y - c * 1.6); g.closePath(); g.fill(); g.stroke();
    }
    g.fillStyle = BRAMBLE_VINE_LIGHT;
    for (const a of [1.25, 1.5, 1.75]) { const x = Math.cos(Math.PI * a) * 17, y = 6 + Math.sin(Math.PI * a) * 17; g.beginPath(); g.ellipse(x, y, 2.4, 1.2, a * 2, 0, Math.PI * 2); g.fill(); }
});
// 磨過的爪：三根彎鉤狀的長爪（根部粗、尖端細、往下勾），米白帶一道亮邊
const whetClaw = spriteOnce(18 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(9, 2);
    g.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 5;
        g.fillStyle = '#FFF8E1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(x - 2, 0); g.quadraticCurveTo(x + 3.5, 3, x + 2.5, 13); g.quadraticCurveTo(x + 1, 5, x + 1.6, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x, 1); g.quadraticCurveTo(x + 2.4, 4, x + 2.2, 9); g.stroke();
    }
});
function drawBearExtras(ctx, b) {
    const sc = b.drawScale || 1, w = b.imageWidth * sc, h = b.imageHeight * sc;
    if (bl('bearThorns')) ctx.drawImage(thornCoat(), b.pos.x - w * 0.45, b.pos.y - h * 0.42, w * 0.9, w * 0.7);
    if (b.mudUntil > worldTime) {
        const left = b.mudUntil - worldTime;
        ctx.globalAlpha = Math.min(1, left * 2) * 0.9;
        ctx.fillStyle = MUD.dark; ctx.strokeStyle = MUD.shine; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(b.pos.x, b.pos.y + h * 0.4, w * 0.5, w * 0.16, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.drawImage(mudCoat(), b.pos.x - w * 0.42, b.pos.y - h * 0.2, w * 0.84, w * 0.63);
        ctx.globalAlpha = 1;
        if (Math.random() < 0.08) spawnParticles(b.pos.x + randomInRange(-w * 0.3, w * 0.3), b.pos.y + h * 0.2, MUD.wet, 1, 15, 0.5, 2.5);
    }
    if (b.whetLeft > 0) {
        const x = b.pos.x + b.facingDirection * w * 0.32, y = b.pos.y + h * 0.18;
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(worldTime * 10);
        ctx.drawImage(getGlowSprite('#FFF8E1'), x - 14, y - 10, 28, 28);
        ctx.globalAlpha = 1;
        ctx.drawImage(whetClaw(), x - 9, y - 4, 18, 16);
    }
}
