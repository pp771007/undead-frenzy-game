// 波次：增益狀態圖示、這一局的規則（詛咒加成）、波次事件、出怪佇列與節奏、首領登場鏡頭、波次開始與結束
import { getIconImage } from './icons.js';
import { CONFIG, designWave, isStageEnd, progressOf, stageCount, stageOf } from './config.js';
import { gameState, worldTime } from './state.js';
import { randomInRange } from './util.js';
import { ctx, view } from './view.js';
import { Sfx } from './sfx.js';
import { hudTop } from './render.js';
import { saveGameState } from './runlog.js';
import { appScreen } from './screens.js';
import { updateUI } from './hud.js';
import { openDraft, queueDraftIfDue } from './draft.js';
import { showVictory } from './records.js';
import { BossMonster, LichBoss, getAliveBoss, getBossClass } from './bosses.js';
import { AssassinMonster, BatMonster, BloodEyeMonster, CorpseWormMonster, GargoyleMonster, GravePriestMonster, ShieldGuardMonster, SlimeMonster, SoulDevourerMonster, SpitterMonster, TOMB_ALLY, ThiefMonster, TombstoneMonster, WitchDoctorMonster, bossDisplayName } from './foes.js';
import { POISON_LIGHT } from './hazards.js';
import { ArmoredMeleeMonster, BasicMeleeMonster, BloaterMonster, FastMeleeMonster, monsterLook } from './monsters.js';
import { ORB_HINT_MIN } from './projectiles.js';
import { ALTAR_EFFECTS, introduceOnce, scheduleRelic, settleRelicsAtWaveEnd, showBanner } from './relics.js';
import { BATS_EARLY_WAVE, getWaveEvent, isFinalWave, runMods } from './rules.js';
import { classDef, currencyIcon, getRandomPositionOutsideView, returnProjectileToPool, returnVisualEffectToPool } from './classes.js';
import { rareLv } from './blessings.js';
import { ACHV_BOSS_CHALLENGE_WAVE, ACHV_LAST_STAND, ACHV_SPEED_SECONDS, ACHV_SPEED_WAVE, checkAchievements, saveMeta } from './meta.js';

// 進行中的限時效果：圖示＋倒數圈，排在狀態列底下左邊。效果在身上時一直看得到，不只開頭那一下飄字
const BUFF_CHIP_R = 15;
const BUFF_CHIP_GAP = 8;
const BUFF_CHIP_LEFT = 14;
const BUFF_CHIP_TOP = 26;
// 左上角由上往下排：波次事件的名字 → 狀態圖示。正中間那排（首領血條）有的時候，狀態圖示排到它底下。
// 數字是各自離狀態列底多遠（看 drawEventOverlay、drawBossBar 畫在哪）
export const EVENT_LABEL_Y = 20, EVENT_ROW_BOTTOM = 36, BOSS_BAR_BOTTOM = 84;
function buffChipsY() {
    let top = hudTop + BUFF_CHIP_TOP - BUFF_CHIP_R;
    if (getWaveEvent()) top = Math.max(top, hudTop + EVENT_ROW_BOTTOM);
    if (getAliveBoss() && !gameState.bossIntro) top = Math.max(top, hudTop + BOSS_BAR_BOTTOM);
    return top + BUFF_CHIP_R;
}
const FRENZY_CHIP_COLOR = '#E1BEE7';
// 每種效果的起始長度：計時器往上跳（又拿到一次）時重記，倒數圈才畫得出「剩幾成」
const buffPeak = {};
function activeBuffs() {
    const list = [];
    if (gameState.frenzyTimer > 0) list.push({ icon: 'armyFrenzy', t: gameState.frenzyTimer, color: FRENZY_CHIP_COLOR });
    if (gameState.wardTimer > 0) list.push({ icon: 'altarWard', t: gameState.wardTimer, color: ALTAR_EFFECTS.ward.color });
    if (gameState.altarSlowTimer > 0) list.push({ icon: 'altarSlow', t: gameState.altarSlowTimer, color: ALTAR_EFFECTS.slow.color });
    const owned = gameState.ownedTombs;
    if (owned && owned.length) list.push({ icon: 'tombClaim', t: Math.max(...owned.map(o => o.life)), color: TOMB_ALLY });
    const cls = classDef();
    if (cls.buffs) list.push(...cls.buffs());
    return list;
}
export function drawBuffChips() {
    if (appScreen !== 'playing' || !gameState.player) return;
    const list = activeBuffs();
    for (const k in buffPeak) if (!list.some(b => b.icon === k)) delete buffPeak[k];
    let x = BUFF_CHIP_LEFT + BUFF_CHIP_R;
    const y = buffChipsY();
    for (const b of list) {
        const peak = buffPeak[b.icon];
        if (!peak || b.t > peak.last + 0.01) buffPeak[b.icon] = { max: b.t, last: b.t };
        else peak.last = b.t;
        const k = b.t / buffPeak[b.icon].max;
        ctx.fillStyle = 'rgba(14, 10, 20, 0.85)';
        ctx.beginPath(); ctx.arc(x, y, BUFF_CHIP_R, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.strokeStyle = b.color;
        ctx.beginPath(); ctx.arc(x, y, BUFF_CHIP_R + 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
        ctx.lineCap = 'butt';
        const icon = getIconImage(b.icon);
        if (icon) ctx.drawImage(icon, x - 10, y - 10, 20, 20);
        x += BUFF_CHIP_R * 2 + BUFF_CHIP_GAP;
    }
}


function rollWaveEvent(wave) {
    const W = CONFIG.waveEvents;
    const isBossWave = wave % CONFIG.wave.bossEvery === 0;
    if (designWave(wave) < W.startWave || isBossWave) return null;
    const between = ([lo, hi]) => lo + Math.floor(Math.random() * (hi - lo + 1));
    if (gameState.nextTreasureWave === undefined) gameState.nextTreasureWave = firstTreasureWave();
    if (wave >= gameState.nextTreasureWave) {
        gameState.nextTreasureWave = wave + between(W.treasureEvery);
        return 'treasure';
    }
    if (gameState.lastEventWave === wave - 1) return null;
    if (Math.random() >= W.chance) return null;
    const ids = Object.keys(W.list).filter(id => !W.list[id].scheduled);
    return ids[Math.floor(Math.random() * ids.length)];
}
// 竊賊第一次來也是在介紹一種新怪：挑 treasureFirst 這段裡沒有新怪登場的波；整段都有就排到之後第一個空的波
function firstTreasureWave() {
    const busy = new Set(monsterDebuts().values());
    const free = (w) => !busy.has(w) && w % CONFIG.wave.bossEvery !== 0;
    const [lo, hi] = CONFIG.waveEvents.treasureFirst;
    const opts = [];
    for (let w = lo; w <= hi; w++) if (free(w)) opts.push(w);
    if (opts.length) return opts[Math.floor(Math.random() * opts.length)];
    let w = hi + 1;
    while (!free(w)) w++;
    return w;
}

function getEliteChance(wave) {
    const E = CONFIG.elite, d = designWave(wave);
    if (d < E.startWave) return 0;
    return Math.min(E.chanceMax, E.chanceBase + E.chancePerWave * (d - E.startWave));
}

const MONSTER_TYPES = [[CONFIG.fastMeleeMonster, FastMeleeMonster], [CONFIG.bloaterMonster, BloaterMonster], [CONFIG.armoredMeleeMonster, ArmoredMeleeMonster],
[CONFIG.assassin, AssassinMonster], [CONFIG.spitter, SpitterMonster], [CONFIG.bloodEye, BloodEyeMonster],
[CONFIG.gargoyle, GargoyleMonster], [CONFIG.soulDevourer, SoulDevourerMonster], [CONFIG.tombstone, TombstoneMonster], [CONFIG.slime, SlimeMonster], [CONFIG.bat, BatMonster],
[CONFIG.witchDoctor, WitchDoctorMonster], [CONFIG.shieldGuard, ShieldGuardMonster], [CONFIG.corpseWorm, CorpseWormMonster],
[CONFIG.gravePriest, GravePriestMonster]];
const MONSTER_CFG = new Map(MONSTER_TYPES.map(([cfg, Cls]) => [Cls, cfg]));
const ELITE_AFFIX_DEBUT = 'eliteAffix';
// 每種怪第一次出現在哪一波（鍵是怪的類別；精英詞綴是 ELITE_AFFIX_DEBUT）。一波只介紹一種新東西，同時冒兩種新怪玩家記不住誰是誰：
// 撞到同一波的往後延到下一個沒有新東西、也不是首領波的波。精英詞綴先佔位（掛詞綴的程式直接看 startWave），
// 蝠潮詛咒的蝙蝠也先佔（詛咒寫明提早），被擠到的往後延。怪的 minWave 與精英詞綴的 startWave 是設計波數，換成畫面上的波數再排
function monsterDebuts() {
    const toWave = (d) => Math.ceil(d / CONFIG.wave.pace);
    const fixed = [[ELITE_AFFIX_DEBUT, toWave(CONFIG.eliteAffix.startWave)]];
    if (runMods().batsEarly) fixed.push([BatMonster, BATS_EARLY_WAVE]);
    const out = new Map(fixed), taken = new Set(fixed.map(([, w]) => w));
    const rest = MONSTER_TYPES.filter(([, Cls]) => !out.has(Cls)).sort((a, b) => a[0].minWave - b[0].minWave);
    for (const [cfg, Cls] of rest) {
        let w = toWave(cfg.minWave);
        while (taken.has(w) || w % CONFIG.wave.bossEvery === 0) w++;
        taken.add(w);
        out.set(Cls, w);
    }
    return out;
}

function buildWaveQueue(wave) {
    const W = CONFIG.wave;
    const isBossWave = wave % W.bossEvery === 0;
    const ev = getWaveEvent();
    const cm = runMods();
    // 第一輪前面沒有首領，不打「首領後喘息」的折扣（不然第 1、2 波只剩一半）
    const cycleFactor = W.cycleCountFactors[wave % W.bossEvery];
    const cycle = isBossWave ? W.bossWaveCountFactor : (wave < W.bossEvery ? Math.max(1, cycleFactor) : cycleFactor);
    const factor = cycle * (ev && ev.countMult ? ev.countMult : 1);
    const classes = [];
    const add = (Cls, n) => { for (let i = 0; i < n; i++) classes.push(Cls); };
    const d = designWave(wave);
    add(BasicMeleeMonster, Math.round((W.basicBase + d * W.basicPerWave) * factor));
    const debuts = monsterDebuts();
    MONSTER_TYPES.forEach(([cfg, Cls]) => {
        const debut = debuts.get(Cls);
        if (wave < debut) return;
        const early = Cls === BatMonster && cm.batsEarly;
        const typeMult = (Cls === BloaterMonster && ev && ev.bloaterMult ? ev.bloaterMult : 1) * (early ? 2 : 1) * (cfg.flockSize || 1);
        add(Cls, Math.max(1, Math.round((1 + Math.floor((d - designWave(debut)) / cfg.waveInterval)) * factor * typeMult)));
    });
    for (let i = classes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [classes[i], classes[j]] = [classes[j], classes[i]];
    }
    // 竊賊排最前面、一起出場（見 updateSpawner）：混在怪群裡各自從不同方向冒出來時，追一隻另外兩隻就時間到跑掉，再會玩也抓不齊
    if (ev && ev.thieves) classes.unshift(...Array(ev.thieves).fill(ThiefMonster));
    let eliteChance = getEliteChance(wave) * cm.eliteMult;
    if (ev && ev.eliteMult) eliteChance = Math.min(ev.eliteMax, Math.max(CONFIG.elite.chanceBase, eliteChance) * ev.eliteMult);
    // 首領不在佇列裡：小怪清光後才登場（見 updateBossEntrance）；墓碑不當精英：分裂詞綴會裂成三座墓碑
    return classes.map(Cls => ({ Cls, wave, elite: Cls !== ThiefMonster && Cls !== TombstoneMonster && Math.random() < eliteChance }));
}
function bossClassOf(wave) {
    if (isFinalWave(wave)) return LichBoss;
    return wave % CONFIG.wave.bossEvery === 0 ? getBossClass(wave) : null;
}

function getSpawnInterval(wave) {
    const W = CONFIG.wave;
    return Math.max(W.spawnIntervalMin, W.spawnIntervalBase - W.spawnIntervalPerWave * designWave(wave));
}

// 被甩遠的怪搬回主角周圍。主角走得比怪快（MONSTER_WALK_CAP），一直往同一邊跑的話整群怪都留在背後：
// 越堆越多卻碰不到人，清不動怪的搭配反而最安全（量過：場上一千多隻、主角 5 級，照樣跑到最後一波）。
// 倖存者類遊戲的做法是離畫面太遠的怪重新放到畫面外一圈，怪海永遠圍著主角，清不動就真的被淹沒。
// 不搬：首領、盜寶賊（本來就是要逃的）；首領戰裡不搬（平台有邊界，跑不遠）
const RECYCLE_EVERY = 0.5;
const RECYCLE_DIAGONALS = 1.6;   // 離主角超過「畫面中心到角落」的幾倍才搬：剛從畫面外出生的怪不會被算進去
let recycleTimer = 0;
function recycleFarMonsters(deltaTime) {
    const p = gameState.player;
    if (!p || gameState.duel) return;
    recycleTimer -= deltaTime;
    if (recycleTimer > 0) return;
    recycleTimer = RECYCLE_EVERY;
    const far = Math.hypot(view.w, view.h) / 2 * RECYCLE_DIAGONALS, farSq = far * far, spread = CONFIG.wave.packSpread;
    for (const m of gameState.monsters) {
        if (!m.isAlive || m instanceof BossMonster || m instanceof ThiefMonster) continue;
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y;
        if (dx * dx + dy * dy <= farSq) continue;
        const o = getRandomPositionOutsideView();
        m.pos.x = o.x + randomInRange(-spread, spread);
        m.pos.y = o.y + randomInRange(-spread, spread);
    }
}
export function updateSpawner(deltaTime) {
    if (gameState.betweenWaves) return;
    recycleFarMonsters(deltaTime);
    if (gameState.spawnQueue.length === 0) return;
    gameState.spawnTimer -= deltaTime;
    if (gameState.spawnTimer > 0) return;
    const W = CONFIG.wave;
    let wave = gameState.currentWave;
    gameState.spawnTimer = getSpawnInterval(wave);
    const head = gameState.spawnQueue[0];
    wave = head.wave;
    const packMax = W.packMax + Math.floor(designWave(wave) / W.packGrowEvery);
    const packSize = head.Cls.prototype instanceof BossMonster ? 1
        : head.Cls === ThiefMonster ? gameState.spawnQueue.filter(q => q.Cls === ThiefMonster).length
            : W.packMin + Math.floor(Math.random() * (packMax - W.packMin + 1));
    const origin = getRandomPositionOutsideView();
    for (let i = 0; i < packSize && gameState.spawnQueue.length > 0; i++) {
        const { Cls, elite } = gameState.spawnQueue.shift();
        const x = origin.x + randomInRange(-W.packSpread, W.packSpread);
        const y = origin.y + randomInRange(-W.packSpread, W.packSpread);
        gameState.monsters.push(new Cls(x, y, wave, elite));
    }
    if (gameState.spawnQueue.length === 0) gameState.seaDrainedAt = worldTime;
}

// 新威脅第一次出現的那一波，開戰前的倒數改成介紹它：一句「看到什麼就做什麼」
function getNewcomer(wave) {
    const debuts = monsterDebuts();
    // key：怪的類別，名字與橫幅上的立繪從牠的設定拿；精英詞綴不是一種怪，自己給名字、只用圖示
    const list = [
        { key: FastMeleeMonster, hint: '地上亮紅線就往旁邊閃', color: '#FFAB91' },
        { key: AssassinMonster, hint: '腳下出現紅圈就快走開', color: '#EF9A9A' },
        { key: BloodEyeMonster, hint: '朝你射血彈，走動就躲得掉', color: '#FF8A80' },
        { key: SoulDevourerMonster, hint: '會吃地上的經驗變大，快去撿走', color: '#80DEEA' },
        { key: GargoyleMonster, hint: '紅圈出現就走開，牠會砸下來', color: '#B0BEC5' },
        { key: TombstoneMonster, hint: '一直冒屍鬼，拆掉牠就換你招騎士', color: '#A5D6A7' },
        { key: SlimeMonster, hint: '打死會分裂', color: '#E6EE9C' },
        { key: WitchDoctorMonster, hint: '會幫怪物補血，先殺牠', color: '#AED581' },
        { key: BatMonster, hint: '繞過大軍直撲你，邊走邊打', color: '#BCAAA4' },
        { key: ShieldGuardMonster, hint: '保護身邊的怪，先殺牠', color: '#B0BEC5' },
        { key: SpitterMonster, hint: '別站進綠色毒池', color: POISON_LIGHT },
        { key: ELITE_AFFIX_DEBUT, name: '精英詞綴', hint: '綠光環繞的會分裂、冒火的會暴走', icon: 'eliteAffix', color: '#FFD54F' },
        { key: CorpseWormMonster, hint: '會從地底鑽出，紅圈出現就走開', color: '#BCAAA4' },
        { key: GravePriestMonster, hint: '會把陣亡的手下變成敵人，先殺牠', color: '#69F0AE' },
    ];
    const hit = list.find(n => debuts.get(n.key) === wave);
    if (!hit) return null;
    const cfg = MONSTER_CFG.get(hit.key);
    return { name: cfg ? cfg.name : hit.name, hint: hit.hint, icon: hit.icon, color: hit.color, look: cfg ? monsterLook(cfg) : null };
}

// 通關前顯示離終點還有多遠；通關後是無盡模式。wave 是段，畫面上講的是大波
export function waveLabel(wave) {
    // 後面的百分比是這一大波的怪海走到哪（每段 20%），跟結算畫面「第 3 波 60%」同一種講法
    const pct = gameState.betweenWaves ? '' : ` ${progressOf(wave - 1).pct}%`;
    return gameState.endless ? `無盡 ${stageOf(wave)}${pct}` : `第 ${stageOf(wave)}/${stageCount()} 波${pct}`;
}

// 一大波開始：場上清乾淨，第一段怪海開始出
export function startStage() {
    gameState.betweenWaves = false;
    gameState.monsters = [];
    gameState.hazards = [];
    gameState.enemyBolts = [];
    gameState.bossMarks = [];
    gameState.worldFx = [];
    gameState.bonePiles = [];
    gameState.boneBlasts = [];
    gameState.turned = [];
    gameState.bossEntrance = null;
    gameState.duelResult = null;
    gameState.projectiles.forEach(returnProjectileToPool);
    gameState.projectiles = [];
    gameState.visualEffects.forEach(returnVisualEffectToPool);
    gameState.visualEffects = [];
    gameState.spawnQueue = [];
    gameState.spawnTimer = CONFIG.wave.firstSpawnDelay;
    startSegment();
}

// 下一段怪海接著出：場上的怪、子彈、地上的東西都留著
function startSegment() {
    const waveNum = ++gameState.currentWave;
    const first = waveNum % CONFIG.wave.bossEvery === 1;
    gameState.waveEvent = rollWaveEvent(waveNum);
    if (gameState.waveEvent) gameState.lastEventWave = waveNum;
    gameState.spawnQueue.push(...buildWaveQueue(waveNum));
    gameState.seaDrainedAt = null;
    gameState.run.waveKills = 0;
    if (classDef().onWaveStart) classDef().onWaveStart();
    gameState.run.flags.waveHit = false;
    gameState.waveStartAt = worldTime;
    gameState.pendingBoss = bossClassOf(waveNum);
    scheduleRelic(waveNum);
    const ev = getWaveEvent();
    // 新威脅：一大波的第一段在開戰前的倒數就介紹過了（見 checkWaveEndCondition）；怪海中途登場的，出場時講
    const next = first ? null : getNewcomer(waveNum);
    // 最後一段：先講「清光小怪首領才會出來」（名字等首領落地的登場演出再報）
    if (gameState.pendingBoss) {
        showBanner({ text: '首領要來了', sub: `清光小怪，${bossDisplayName(gameState.pendingBoss)}就會登場`, color: '#E1BEE7', life: CONFIG.wave.bannerDuration, icon: 'boss' });
    } else if (ev) {
        showBanner({ text: ev.name, sub: ev.desc, color: ev.color, life: CONFIG.wave.bannerDuration * 1.3, icon: ev.icon });
    } else if (next) {
        showBanner({ text: next.name, sub: `新威脅 · ${next.hint}`, color: next.color, life: CONFIG.wave.bannerDuration * 1.6, icon: next.icon, look: next.look });
    } else if (first && !gameState.banner) {
        // 只是報波數：正在播別的橫幅（排隊等著的）就不搶
        showBanner({ text: `第 ${stageOf(waveNum)} 波`, sub: '', color: '#FFFFFF', life: CONFIG.wave.bannerDuration });
    }
    if (first || gameState.pendingBoss || ev) Sfx.play(gameState.pendingBoss || ev ? 'boss' : 'wave');

    updateUI();
}

export function countRemainingMonsters() {
    let alive = 0;
    for (let i = 0; i < gameState.monsters.length; i++) {
        if (gameState.monsters[i].isAlive) alive++;
    }
    return alive + gameState.spawnQueue.length + (gameState.pendingBoss || gameState.bossEntrance ? 1 : 0);
}

// 這一段的怪都出場了，而且場上剩沒幾隻或等夠久了：下一段接著出（見 CONFIG.wave.seaGrace）
function seaMovesOn() {
    if (gameState.spawnQueue.length > 0 || gameState.seaDrainedAt === null) return false;
    let alive = 0;
    for (const m of gameState.monsters) if (m.isAlive) alive++;
    return alive <= CONFIG.wave.seaStragglers || worldTime - gameState.seaDrainedAt >= CONFIG.wave.seaGrace;
}
// 一段打完要記的事（成就、各職業的每段結算、遺跡欠的選卡）
function settleSegment() {
    const p = gameState.player, run = gameState.run;
    if (p && p.isAlive && p.currentHealth < p.maxHealth * ACHV_LAST_STAND) run.flags.lastStand = true;
    if (gameState.currentWave >= ACHV_SPEED_WAVE && worldTime - gameState.waveStartAt <= ACHV_SPEED_SECONDS) run.flags.speedClear = true;
    if (gameState.currentWave >= ACHV_BOSS_CHALLENGE_WAVE && isStageEnd(gameState.currentWave) && !run.flags.waveHit) run.flags.bossNoHit = true;
    if (classDef().onWaveEnd) classDef().onWaveEnd();
    // 稀有祝福「魂潮」：每段怪海結束（畫面上的波數 % 跳一次）地上的經驗全部飛過來。
    // 掛在大波結束的話一局只有 5 次、而且都在首領打完之後，拿了好幾分鐘看不到它發生
    if (rareLv('soul') >= 1) for (const o of gameState.orbs) o.attracted = true;
    checkAchievements();
    queueDraftIfDue();
    settleRelicsAtWaveEnd();
}

export function checkWaveEndCondition() {
    if (gameState.betweenWaves) return;
    if (!isStageEnd(gameState.currentWave)) {
        if (!seaMovesOn()) return;
        settleSegment();
        startSegment();
        if (gameState.pendingDraft && !gameState.draftOpen) openDraft();
        return;
    }
    if (countRemainingMonsters() === 0 && !gameState.duel) {
        gameState.betweenWaves = true;
        gameState.timeToNextWave = CONFIG.wave.betweenTime;
        gameState.waveEvent = null;
        // 下一大波一開始就有新威脅：在開戰前這段倒數介紹，開戰時橫幅剛好收掉。等開戰才講的話，怪已經衝過來了橫幅還擋在畫面中間
        const next = getNewcomer(gameState.currentWave + 1);
        if (next) showBanner({ text: next.name, sub: `新威脅 · ${next.hint}`, color: next.color, life: CONFIG.wave.betweenTime, icon: next.icon, look: next.look, hold: true });
        // 經驗不會自動收回：第一次打完一大波、地上還留著經驗時講一次（新威脅的橫幅在的話，等之後再講）
        if (gameState.orbs.length >= ORB_HINT_MIN) introduceOnce('orbPickup', '撿經驗', '經驗留在地上，走過去才撿得到', '#80DEEA', currencyIcon());
        // 大波之間誰都不回血：法師被咬掉的一路帶到下一大波（回血靠靈泉、不死之軀、吸魂之軀這類祝福），
        // 選祝福時不給「補滿血」：每次都能補滿的話血量等於一直重置，壓力只剩單一大波之內
        // 召喚物的殘血也帶著走（靠嗜魂、升級時多出來的血），打得越吃力的局越要拿資源去補
        settleSegment();
        saveMeta();
        gameState.projectiles.forEach(returnProjectileToPool);
        gameState.projectiles = [];
        gameState.visualEffects.forEach(returnVisualEffectToPool);
        gameState.visualEffects = [];
        gameState.hazards = [];
        gameState.enemyBolts = [];
        gameState.bossMarks = [];
        gameState.worldFx = [];
        const won = isFinalWave(gameState.currentWave) && !gameState.endless;
        if (won) gameState.endless = true;
        saveGameState();
        updateUI();
        if (won) showVictory();
        else if (gameState.pendingDraft) openDraft();
    }
}

