// 兵種與職業：兵種表、亡靈法師的定義（其他職業各自一個檔）、圖片載入
import { CONFIG } from './config.js';
import { CLASSES } from './registry.js';
import { gameState, inputState, meta, setGameState, setInputState } from './state.js';
import { normalizeVector, randomInRange } from './util.js';
import { camera, view } from './view.js';
import { emptyRunLog } from './runlog.js';
import { showMessage } from './hud.js';
import { useNova } from './skills.js';
import { EyeMonster, SkeletonWarrior, Wraith, mageVolleyCount } from './units.js';
import { Projectile, clearNecroEffects, drawEyeTears, drawLingerAuras, updateNecroEffects, blockWithBoneWard, saveBoneWard, loadBoneWard, drawBoneWard, drawBoneWardOrbit, drawNecroWorld, drawNovaRange, updateBoneWard, pyreOnKill, boneMail, drawSoulOrbit, drawThirdEye, drawAloftShadows, drawSkelGround, drawWraithGround, eyeStoneOnKill } from './necro-skills.js';
import { BLESSINGS, bl, pct } from './blessings.js';
import { leaveBonePile } from './corpse.js';
import { META_SUMMON_HP, emptyRunStats } from './meta.js';
import { ExplosionEffect, SlashEffect } from './effects.js';

// ---------- 兵種與職業 ----------
// 兵種：職業的三種兵（召喚卡自動補的單位，或跟著主角升級的修練技能）。Cls 用函式包起來：類別宣告在後面
// 以下選填（職業檔裡用）：
//   upgradeOnly：修練類技能，沒有召喚卡，等級跟著主角走（武僧的拳、精靈的箭術）
//   card：召喚卡的數字（見 SUMMON_CARD_DEFAULT），卡上寫的上限就是全部，不另外疊卡片沒寫、玩家看不到的上限；
//   capMod(n)：把召喚卡給的上限再改一下（戰士的三百壯士減半），改了卡上的數字會跟著變
//   canSummon()：現在能不能召（吸血鬼的轉化要身邊有怪）；summon(level)：自訂的召喚（要自己把 count 加上去）
//   measure：量詞（沒寫是「隻」，橡樹是「棵」）
// 人海型的兵（骷髏、蝙蝠）打光了幾秒補滿（card.refill，見 summonEvery）：成長全看卡片的職業兵不升級，後段每秒被咬死三四隻，
// 固定每 0.5 秒補一隻的話第 5 大波場上只剩五到七成，卡下面寫的隻數補不回來
export const SWARM_REFILL = 15;
export const UNIT_TYPES = {
    // card：召喚卡的數字（見 SUMMON_CARD_DEFAULT）。骷髏是便宜的人海、眼魔中量、怨靈少而精
    // school：這種兵的流派，召喚卡學到之前那條流派的祝福不會出現（見 unitSchoolLocked）
    // face：左邊兵種頭像對準圖的哪裡、放多大（見 UNIT_FACE_DEFAULT）
    // 每張卡至少多一隻（capPer 1），越後面的卡給越多（capAccel）：亂選三派各幾張的兵加起來，不會跟專心一派一樣多
    SkeletonWarrior: { school: 'skel', card: { cap: 10, capPer: 1, capAccel: 0.1, every: 0.5, refill: SWARM_REFILL }, cfg: () => CONFIG.skeletonWarrior, Cls: () => SkeletonWarrior, name: '骷髏', img: 'skeleton_warrior.webp', face: [60, 0, 150] },
    // 怨靈第一張 3 隻：2 隻時只走怨靈的局外不點有一半倒在第 5 波首領（怨靈不攻擊，靠光環和陣亡爆炸）。
    // 之後每張 2 隻：一派 14 種卡時召喚卡抽到的次數約一半，每張 1 隻的話專心怨靈最大兵力中位 36（補卡前 62）、一局吃 3 條血（補卡前 0.9）
    Wraith: { school: 'wraith', card: { cap: 3, capPer: 2, every: 2 }, cfg: () => CONFIG.wraith, Cls: () => Wraith, name: '怨靈', img: 'wraith.webp', face: [50, 15, 130] },
    EyeMonster: { school: 'eye', card: { cap: 3, capPer: 1, every: 1.2 }, cfg: () => CONFIG.eyeMonster, Cls: () => EyeMonster, name: '眼魔', img: 'eye_monster.webp', face: [50, 25, 120] },
};
// 職業：這一局的三張卡是哪三種兵（或修練）、有哪幾個流派（祝福池跟著流派走）、主角的立繪與基本數值、普攻、大招。規劃見 docs/characters.md
//   hero：imageName（images 的鍵）、baseHealth、moveSpeed
//   attack(player, dt)：主角每格的普攻
//   ultimate：招式（學會之後冷卻一到就自動放，見 tryAutoUltimate）。use() 放出去回傳 true、自己設 gameState.ultCooldown；
//             hint 是「名字：效果」，卡片說明用
//   ultSchool：招式所屬的流派：那一派的招式卡就是這個招式（見 buildSkillBlessings、hasUlt）。每個職業都要有，載入時檢查（checkSchoolSlots）
// 以下選填（其他職業在自己的檔案裡定義，例如 warrior.js）：
//   name／title／portrait／tagline：標題畫面選職業時顯示；unlock：解鎖它的成就 id（沒有就是一開始就能玩）
//   startCards：開局就學會的召喚卡（沒寫就是第一張）；unitLevelPerHero：主角每升 1 級，兵種升幾級（沒寫照 UNIT_LEVEL_PER_HERO；
//               修練類職業的戰力全在技能等級上，要比召喚類高）；unitLevelMult()：再乘上的倍率（戰士的軍餉）
//   update(dt)：每格在主角與召喚物之前跑一次；reset()：開新局、讀檔時清掉職業自己的狀態
//   heroSpeedMult()／heroDamageTakenMult(source)：主角移速、受到的傷害倍率（source 是打這一下的怪，可能是 null）；onHeroHurt(lostFrac, source)：主角掉了幾成血、被誰打的（沒有就是 null）；onHeroOverheal(over)：回血補滿之後多出來的量
//   blockHeroHit(p, source)：回傳 true 就整下擋掉（亡靈法師的骨盾、刺客的刀幕）；drawHeroOver(ctx, p)：畫在主角上面的東西
//   drawHero(ctx, player)：畫在主角血條之後（怒氣條之類）
//   saveExtra()／loadExtra(data)：存檔時多存、讀檔重建召喚物後還原的東西
//   onRunStart()：開新局（不是讀檔）時跑一次，例如開局就帶的兵
//   blockBolt(bolt)：射向主角的血彈飛行途中每格問一次，回傳 true 就被擋下（戰士的盾兵）
//   boltSlow(bolt)：血彈這一格的速度倍率（精靈的月紗：飛進月光圈的子彈變慢）
//   onUpgrade(type)：兵種升一級之後（跟著主角等級、或寶棺開出來的）
//   onWaveStart()／onWaveEnd()：每一波開始時、清完時
//   onBossKill(boss)：打倒首領時；onRelic(relic)：遺跡讀條完成時，回傳 true 就取代預設效果
//   onOrbCollect(value)：撿到靈魂時（吸血鬼的血珠回血；經驗照算）
//   soulMult(monster)：這隻怪掉的靈魂倍率；onMonsterKill(monster)：怪死掉時
//   heroHidden()：主角這一格怪看不到（刺客隱身）；heroAlpha()：主角身體的透明度；drawHeroUnder(ctx, player)：畫在主角身體之前（腳下）
//   targetableSummons()：怪找目標時看得到的召喚物（沒有就是全部）；德魯伊離得太遠的橡樹會沉睡、怪不理
//   drawWorld(ctx)：世界座標、畫在特效之後；drawGround(ctx)：世界座標、畫在地面那一層（怪與召喚物之前）；drawScreen(ctx)：螢幕座標、畫在介面之前
//   currency：{ icon, glow: [r, g, b] }，錢包與掉落物長什麼樣（吸血鬼是血）；沒有就是靈魂
//   onSpring(relic, dt)：站在靈泉裡時取代回血（吸血鬼的聖水會燙）
//   preventDeath()：主角血量歸零時問一次，回傳 true 就不死（職業自己把血補回來）
//   relicChannelMult()：站在遺跡上讀條的速度倍率（刺客隱身時快三倍）
//   relicDist：[最近, 最遠]，遺跡離主角多遠冒出來（德魯伊守林地，冒在林地裡）
//   buffs()：[{ icon, t, color }]，職業自己的限時效果，跟狂暴一起排在狀態列底下顯示倒數
Object.assign(CLASSES, {
    necro: {
        name: '亡靈法師', title: '亡靈法師', portrait: 'player.webp', tagline: '召喚沒有上限的骷髏大軍',
        // 開局一隻兵都沒有：開打前先跳一次普通的三選一（見 resetGame），抽到兵種流派的卡就帶兵，抽到主角路線也能開局
        startCards: [],
        // 成長全看卡片：主角升級不幫兵種升級、法師與新星不跟著波數長，每張卡只強化卡上寫的東西；兵種流派的卡另外多召兵（見 unitGainText）
        cardGrowth: true,
        // 三條兵種路線＋一條不靠召喚的死靈術（魂彈、新星、屍爆都在這一派，第一張就學會新星）
        cards: ['SkeletonWarrior', 'Wraith', 'EyeMonster'], schools: ['skel', 'eye', 'wraith', 'mage', 'soul'], ultSchool: 'mage',
        // 屍爆：死掉的怪也留下骸骨（陣亡的兵在 onSummonDeath 留）
        onMonsterKill: m => { if (bl('corpseBlast')) leaveBonePile(m.pos); pyreOnKill(m); eyeStoneOnKill(m); },
        update: dt => updateNecroEffects(dt),
        reset: () => clearNecroEffects(),
        saveExtra: () => saveBoneWard(),
        loadExtra: (data) => loadBoneWard(data),
        hero: { imageName: 'player', baseHealth: CONFIG.player.baseHealth, moveSpeed: CONFIG.player.baseMoveSpeed, mightPer: 0.4, strikeBase: CONFIG.player.boltDamage },
        attack: (p, dt) => { p.shootBolt(dt); updateBoneWard(p, dt); },
        // 卡片下面那一行：死靈術每張卡多一顆魂彈（靈魂連射那張連它自己的一顆）
        schoolGain: (school, id) => school === 'mage' ? { name: '魂彈', measure: '顆', now: mageVolleyCount(), next: mageVolleyCount() + 1 + (id === 'soulVolley' ? BLESSINGS[id].per : 0) } : null,
        blockHeroHit: p => blockWithBoneWard(p),
        onHeroHurt: () => { if (bl('boneMail')) boneMail(); },
        // 凌空魔眼：飄在高空的眼魔，怪找目標時看不到
        targetableSummons: () => bl('eyeAloft') ? gameState.summons.filter(s => !(s instanceof EyeMonster)) : gameState.summons,
        drawHeroUnder: (ctx, p) => { drawBoneWardOrbit(ctx, p); drawBoneWard(ctx, p, false); drawSoulOrbit(ctx, p, false); },
        drawHeroOver: (ctx, p) => { drawBoneWard(ctx, p, true); drawSoulOrbit(ctx, p, true); drawThirdEye(ctx, p); },
        drawGround: (ctx) => { drawLingerAuras(ctx); drawEyeTears(ctx); drawSkelGround(ctx); drawWraithGround(ctx); drawNovaRange(ctx); drawAloftShadows(ctx); },
        drawWorld: (ctx) => drawNecroWorld(ctx),
        // 新星是死靈術的主力，冷卻畫成沿新星範圍圈燒的引信（見 drawNovaRange），不放左上角：眼睛本來就盯著主角
        ultimate: { name: '新星', icon: 'burst', hint: '新星：炸開身邊的怪', use: () => useNova(), onHero: true },
        metaUpgrades: {
            summonHp: META_SUMMON_HP,
            // 大軍源源不絕：陣亡的兵補得更快（見 summonEvery）。三種兵都吃得到，不會替玩家決定第一種兵挑哪個
            summonRefill: { icon: 'summonRefill', name: '補兵速度', max: 5, per: 0.05, costBase: 30, desc: m => `補兵間隔 -${pct(m.per)}`, total: (m, lv) => `-${pct(m.per * lv)}` },
            // 解鎖傳說（unlock）：最破格的幾張傳說要買了才會出現在卡池。玩越久、一局能湊出的搭配越多，金幣也有長期的用處；
            // 沒解鎖的也還有十七張傳說可抽（見 draft.js 的 blessingInClass）
            unlockArmyBoundless: { icon: 'armyBoundless', name: '大軍無疆', unlock: 'armyBoundless', max: 1, per: 1, costBase: 200, desc: () => '傳說「大軍無疆」加入卡池' },
            unlockSoulLeech: { icon: 'soulLeech', name: '噬魂', unlock: 'soulLeech', max: 1, per: 1, costBase: 150, desc: () => '傳說「噬魂」加入卡池' },
            unlockRaiseDead: { icon: 'raiseDead', name: '亡者復甦', unlock: 'raiseDead', max: 1, per: 1, costBase: 150, desc: () => '傳說「亡者復甦」加入卡池' },
        },
    },
});
export const DEFAULT_CLASS = 'necro';
export function runClass() { return gameState.classId || DEFAULT_CLASS; }
export function classDef() { return CLASSES[runClass()]; }
export function classUnlocked(id) { const c = CLASSES[id]; return !!c && (!c.unlock || !!meta.achv[c.unlock] || !!(c.unlockOld && meta.achv[c.unlockOld])); }
// 標題畫面選的職業（沒解鎖或不存在就退回亡靈法師）
export function selectedClass() { return classUnlocked(meta.classSel) ? meta.classSel : DEFAULT_CLASS; }
// 這種兵現在召不了：職業說現在不行（吸血鬼身邊沒有能轉化的怪）
export function summonBlocked(type) {
    const U = UNIT_TYPES[type];
    return !!U.canSummon && !U.canSummon();
}
// 換主角的立繪（德魯伊化身巨熊）：寬度照原本，高度照新圖比例
// 錢包的圖示（底部卡片的價格、上方的數字旁邊）
export function currencyIcon() { return (classDef().currency && classDef().currency.icon) || 'soul'; }
export function setHeroImage(p, name) {
    const img = images[name];
    if (!img || p.image === img) return;
    p.image = img;
    p.imageHeight = p.imageWidth * (img.naturalHeight / img.naturalWidth);
    p._spriteW = null;
    p._flashSprites = null;
}
// 每種兵在場上幾隻、幾級、下一級升級多少錢。所有兵種都有一格（祝福可能叫出不在卡片上的兵），新局歸零
export function emptyUnits() {
    const u = {};
    for (const type in UNIT_TYPES) u[type] = { count: 0, level: 0 };
    return u;
}

export const projectilePool = [];
export const visualEffectPool = [];
const MAX_POOL_SIZE = 100;

export function getProjectileFromPool() {
    if (projectilePool.length > 0) {
        return projectilePool.pop();
    }
    return new Projectile(0, 0, null, {}, 0);
}

export function returnProjectileToPool(projectile) {
    if (projectilePool.length < MAX_POOL_SIZE) {
        projectile.target = null;
        projectilePool.push(projectile);
    }
}

export function getVisualEffectFromPool(EffectClass) {
    for (let i = visualEffectPool.length - 1; i >= 0; i--) {
        if (visualEffectPool[i] instanceof EffectClass) {
            return visualEffectPool.splice(i, 1)[0];
        }
    }
    if (EffectClass === SlashEffect) return new SlashEffect({ x: 0, y: 0 }, { x: 0, y: 0 });
    if (EffectClass === ExplosionEffect) return new ExplosionEffect({ x: 0, y: 0 }, 0);
    return null;
}

export function returnVisualEffectToPool(effect) {
    // 只有 getVisualEffectFromPool 會重建的類別才回收，其他的放進池子只會佔位
    if (!(effect instanceof SlashEffect) && !(effect instanceof ExplosionEffect)) return;
    if (visualEffectPool.length < MAX_POOL_SIZE) {
        effect.target = null;
        visualEffectPool.push(effect);
    }
}

setGameState({
    player: null, summons: [], monsters: [],
    projectiles: [],
    visualEffects: [],
    orbs: [], particles: [], floatTexts: [],
    shake: 0, hurtFlash: 0, soulCarry: 0, killedBy: null,
    sfxVolume: meta.sfxVolume,
    xp: 0, heroLevel: 1, autoUnitLevels: 0, summonTimers: {},
    currentWave: 0,
    timeToNextWave: CONFIG.wave.betweenTime, betweenWaves: true,
    gameOver: false, lastTime: 0, messageTimeout: null,
    isPaused: false,
    units: emptyUnits(), classId: DEFAULT_CLASS,
    imagesLoaded: false,
    bgmVolume: meta.bgmVolume,
    musicStarted: false,
    totalSummons: emptySummonStats(),
    totalKills: emptyKillStats(),
    spawnQueue: [], spawnTimer: 0, banner: null,
    blessings: {}, pendingDraft: null, draftOpen: false, ultCooldown: 0, ultCooldownMax: 0, frenzyTimer: 0, bossIntro: null, ownedTombs: [], wardTimer: 0, altarSlowTimer: 0, altarSlowTick: 0, extraDrafts: 0, extraBossDrafts: 0,
    waveEvent: null, lastEventWave: 0,
    hazards: [], enemyBolts: [], bossMarks: [], worldFx: [], bonePiles: [], boneBlasts: [], turned: [], pendingBoss: null, bossEntrance: null, bossLandFade: 0, duel: null, duelResult: null, duelFlash: 0, bossForfeit: 0, bossOrder: null, bannerQueue: [], delayedHits: [], curse: 0, endless: false, victoryOpen: false,
    banished: [], rerollsLeft: 0,
    relics: [], relicTimer: 0, relicDrafts: 0, tierDrafts: [], wheelOpen: false, runLog: emptyRunLog(),
    bossKills: {}, achvCrystals: 0, achvCount: 0, run: emptyRunStats(), runTime: 0,
});

export function emptySummonStats() { return Object.fromEntries(Object.keys(UNIT_TYPES).map(t => [t, 0])); }
export function emptyKillStats() { return { BasicMelee: 0, FastMelee: 0, Bloater: 0, ArmoredMelee: 0, Boss: 0 }; }


setInputState({
    isPointerDown: false, pointerStartPos: { x: 0, y: 0 },
    pointerCurrentPos: { x: 0, y: 0 }, movementVector: { x: 0, y: 0 },
    pointerId: null,
});
export const keysDown = new Set();
export const MOVE_KEYS = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export function getMoveVector() {
    let x = 0, y = 0;
    keysDown.forEach(code => { const v = MOVE_KEYS[code]; if (v) { x += v[0]; y += v[1]; } });
    if (x !== 0 || y !== 0) return normalizeVector({ x, y });
    return inputState.movementVector;
}

export const images = {};
// 載入畫面的進度條：每個要等的資源算一份
export const loadProgress = { done: 0, total: 0 };
export function trackLoad(promise) {
    loadProgress.total++;
    return promise.finally(() => { loadProgress.done++; });
}
// 手機網路斷一下就會有幾張圖沒抓到，不重抓的話整場都是破圖；
// 重抓時網址加上 ?retry=N，避開瀏覽器或 Service Worker 手上可能壞掉的那份
const IMG_RETRIES = 3;
const IMG_RETRY_DELAY_MS = 600;
function retryImageUrl(src, attempt) {
    return src + (src.includes('?') ? '&' : '?') + 'retry=' + attempt;
}
function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        let attempt = 0;
        img.onload = () => resolve(img);
        img.onerror = (err) => {
            if (attempt >= IMG_RETRIES) { reject(err); return; }
            attempt++;
            setTimeout(() => { img.src = retryImageUrl(src, attempt); }, IMG_RETRY_DELAY_MS * attempt);
        };
        img.src = src;
    });
}
// 畫面上的 <img>（卡片頭像、圖鑑、成就）也一樣重抓；error 不會冒泡，要在捕獲階段接
document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.src.startsWith('data:')) return;
    const attempt = Number(img.dataset.retry || 0);
    if (attempt >= IMG_RETRIES) return;
    img.dataset.retry = attempt + 1;
    const src = img.getAttribute('src').replace(/[?&]retry=\d+$/, '');
    setTimeout(() => { img.src = retryImageUrl(src, attempt + 1); }, IMG_RETRY_DELAY_MS * (attempt + 1));
}, true);

export const OPTIONAL_ART = {
    ground: 'ground_tile.webp',
    boss_colossus: 'boss_colossus.webp',
    boss_plague: 'boss_plague.webp',
    boss_hunter: 'boss_hunter.webp',
    boss_deathknight: 'boss_deathknight.webp',
    boss_stitched: 'boss_stitched.webp',
    boss_baphomet: 'boss_baphomet.webp',
    boss_cerberus: 'boss_cerberus.webp',
    boss_hydra: 'boss_hydra.webp',
    boss_wendigo: 'boss_wendigo.webp',
    boss_toad: 'boss_toad.webp',
    boss_ratking: 'boss_ratking.webp',
    boss_spider: 'boss_spider.webp',
    boss_batfiend: 'boss_batfiend.webp',
    boss_behemoth: 'boss_behemoth.webp',
    bloater: 'bloater.webp',
    thief: 'thief.webp',
    assassin: 'assassin.webp',
    blood_eye: 'blood_eye.webp',
    slime: 'slime.webp',
    spitter: 'spitter.webp',
    bat: 'bat.webp',
    witch_doctor: 'witch_doctor.webp',
    shield_guard: 'shield_guard.webp',
    corpse_worm: 'corpse_worm.webp',
    grave_priest: 'grave_priest.webp',
    lich_king: 'lich_king.webp',
    gargoyle: 'gargoyle.webp',
    soul_devourer: 'soul_devourer.webp',
    tombstone: 'tombstone.webp',
    grave_ghoul: 'grave_ghoul.webp',
    boss_dragon: 'boss_dragon.webp',
    relic_altar: 'relic_altar.webp',
    relic_spring: 'relic_spring.webp',
    relic_coffin: 'relic_coffin.webp',
};

export async function loadAllImages() {
    const imageSources = {
        player: 'player.webp',
        skeleton_warrior: 'skeleton_warrior.webp',
        bone_giant: 'bone_giant.webp',
        tomb_knight: 'tomb_knight.webp',
        eye_monster: 'eye_monster.webp',
        wraith: 'wraith.webp',
        basic_melee: 'basic_melee.webp',
        fast_melee: 'fast_melee.webp',
        armored_melee: 'armored_melee.webp',
    };

    const promises = Object.entries(imageSources).map(([name, src]) =>
        trackLoad(loadImage(src)).then(img => { images[name] = img; })
    );
    // 新美術圖：有放檔案就用，沒有就沿用舊圖上色，不算載入失敗
    Object.entries(OPTIONAL_ART).forEach(([name, src]) => {
        promises.push(trackLoad(loadImage(src)).then(img => { images[name] = img; }).catch(() => { }));
    });

    try {
        await Promise.all(promises);
        gameState.imagesLoaded = true;
    } catch {
        showMessage("部分圖片載入失敗，遊戲可能無法正常顯示！", 5000);
        gameState.imagesLoaded = true;
    }
}


// 怪物從目前畫面外圍一圈生出來
const SPAWN_MARGIN = 40;
export function getRandomPositionOutsideView() {
    const side = Math.floor(Math.random() * 4);
    const left = camera.x - SPAWN_MARGIN, right = camera.x + view.w + SPAWN_MARGIN;
    const top = camera.y - SPAWN_MARGIN, bottom = camera.y + view.h + SPAWN_MARGIN;
    switch (side) {
        case 0: return { x: randomInRange(left, right), y: top };
        case 1: return { x: right, y: randomInRange(top, bottom) };
        case 2: return { x: randomInRange(left, right), y: bottom };
        default: return { x: left, y: randomInRange(top, bottom) };
    }
}
export function getRandomSpawnPosNearPlayer(radius = 30) {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.random() * radius;
    const c = gameState.player ? gameState.player.pos : { x: 0, y: 0 };
    return { x: c.x + Math.cos(angle) * distance, y: c.y + Math.sin(angle) * distance };
}

