// 這一局：對局紀錄、結算畫面、存檔與讀檔、開新局、暫停選單、每一格的戰場更新
import { SaveStore } from './storage.js';
import { iconHtml } from './icons.js';
import { CONFIG, progressText, stageOf } from './config.js';
import { CLASSES } from './registry.js';
import { advanceWorld, gameState, meta, setGameState, setInputState } from './state.js';
import { formatNumberK, randomInRange } from './util.js';
import { monsterGrid, rebuildEyeTargetCounts, summonCoarseGrid, summonGrid, wraithGrid } from './spatial.js';
import { ensureMusicPlaying, isWorldFrozen, pauseMusic, setLoopLastTime, syncSettingControls } from './app.js';
import { appScreen, bannedBlessings, canBuyAnyMeta, showConfirm, showScreen, showTitle } from './screens.js';
import { getRunReward, getSurvivedWaves, renderRewardDetail, setTutorial, showMessage, updateBanner, updateTimers, updateUI } from './hud.js';
import { REROLLS_PER_RUN, noUnitLearned, queueDraft, renderBlessingDetail, renderBlessingList } from './draft.js';
import { lbNextTargetHtml, lbRunNow, lbSubmit, openLbCongrats } from './records.js';
import { checkWaveEndCondition, countRemainingMonsters } from './waves.js';
import { BOSS_FIGHT, updateBossMarks } from './bosses.js';
import { GravePriestMonster, updateBossEntrance, updateEnemyBolts, updateOwnedTombs } from './foes.js';
import { duelFrozen, updateDuel, updateDuelFlash } from './arena.js';
import { heroDownActive, resetHeroDown, updateHeroDown } from './hero-down.js';
import { updateHazards } from './hazards.js';
import { monsterLook, updateDots } from './monsters.js';
import { Player, STRAGGLER_MAX } from './units.js';
import { updateBonePiles } from './corpse.js';
import { updateTurned, updateWraithChains } from './necro-skills.js';
import { updateWorldFx } from './worldfx.js';
import { RELIC_FIRST_DELAY_MAX, RELIC_FIRST_DELAY_MIN, RELIC_LIFE, updateRelics } from './relics.js';
import { invalidateRunMods } from './rules.js';
import { DEFAULT_CLASS, UNIT_TYPES, classDef, emptyKillStats, emptySummonStats, emptyUnits, getMoveVector, getRandomSpawnPosNearPlayer, images, projectilePool, returnProjectileToPool, returnVisualEffectToPool, runClass, selectedClass, visualEffectPool } from './classes.js';
import { BLESSINGS, refreshRareTiers, unitCardId, updateSummonProduction } from './blessings.js';
import { checkAchievements, emptyRunStats, heroHpGain, metaLv, metaScopes, metaVal, releaseAchvToasts, saveMeta, stats, upgradeLevels } from './meta.js';
import { snapCamera, uiElements, updateCamera } from './camera.js';
import { SPRITE_RES, getSprite } from './sprites.js';

// ---------- 對局紀錄：每一波最低剩幾成血、挨了多少、被誰打、最後怎麼死 ----------
// 欄位跟自動試玩（tools/playtest.mjs）的報表一樣，自動試玩也印這一份：拿真人的局去校正機器人。
// 機器人打得比人粗糙，不校正就拿它調難度，會把「機器人覺得難」當成「夠難了」。
// 只存在這台裝置，設定畫面的「複製對局紀錄」把最近幾局整份複製成文字
const RUNLOG_KEY = 'undead-frenzy-runlog';
const RUNLOG_KEEP = 20;
// 死的時候看最後這幾秒被誰打：一隻怪一下很痛，還是好幾隻同時打中
const RUNLOG_BURST_SECONDS = 3;
export function emptyRunLog() { return { t: 0, waves: [], cur: null, hurt: {}, hits: [] }; }
// 打主角的是誰：首領照最近出的那一招分開記（Boss:dash…），看是哪一招在磨主角
function runLogSource(source) {
    const type = source && source.config && source.config.type;
    if (!type) return 'other';
    return type === 'Boss' ? `Boss:${source.lastMove || 'melee'}` : type;
}
// hpLeft：挨完這一下剩幾成血。在這裡就記進最低血量：致命那一下之後遊戲停了，每格的 updateRunLog 不會再跑
export function recordHeroHit(frac, source, hpLeft) {
    const L = gameState.runLog, k = runLogSource(source);
    L.hurt[k] = (L.hurt[k] || 0) + frac;
    if (L.cur && !L.cur.dur) { L.cur.dmg += frac; L.cur.minHp = Math.min(L.cur.minHp, hpLeft); }
    L.hits.push([L.t, k, frac]);
    while (L.hits.length && L.hits[0][0] < L.t - RUNLOG_BURST_SECONDS) L.hits.shift();
}
function totalSummoned() { return Object.values(gameState.totalSummons).reduce((a, b) => a + b, 0); }
// lost：這一波陣亡的召喚物佔開戰時大軍的比例。主角躲在大軍後面時幾乎不掉血，壓力落在大軍身上
function closeRunLogWave() {
    const c = gameState.runLog.cur;
    c.dur = Math.max(0.1, gameState.runLog.t - c.start);
    c.summons = gameState.summons.length;
    c.lost = Math.max(0, c.army0 + totalSummoned() - c.summoned0 - c.summons) / Math.max(1, c.army0);
    gameState.runLog.waves.push(c);
}
function updateRunLog(dt) {
    const L = gameState.runLog, p = gameState.player;
    if (!p) return;
    L.t += dt;
    const fighting = !gameState.betweenWaves;
    if (fighting && (!L.cur || L.cur.wave !== gameState.currentWave)) {
        L.cur = { wave: gameState.currentWave, start: L.t, minHp: 1, dmg: 0, peak: 0, ev: gameState.waveEvent || '', army0: gameState.summons.length, summoned0: totalSummoned() };
    }
    if (!L.cur || L.cur.dur) return;
    if (fighting) {
        L.cur.minHp = Math.min(L.cur.minHp, p.currentHealth / p.maxHealth);
        L.cur.peak = Math.max(L.cur.peak, gameState.monsters.length);
    } else closeRunLogWave();
}
export function loadRunLogs() {
    try { return JSON.parse(SaveStore.get(RUNLOG_KEY)) || []; } catch { return []; }
}
function metaLevelsSpent() {
    return metaScopes().reduce((sum, s) => sum + Object.values(upgradeLevels(s)).reduce((a, b) => a + b, 0), 0);
}
export function finishRunLog(reason) {
    const L = gameState.runLog;
    if (L.cur && !L.cur.dur) closeRunLogWave();
    const burst = {};
    if (reason === 'died') for (const [, k, f] of L.hits) { const a = burst[k] || (burst[k] = { f: 0, n: 0 }); a.f += f; a.n++; }
    const round2 = v => Math.round(v * 100) / 100;
    const rec = {
        date: Date.now(), cls: runClass(), curse: gameState.curse, meta: metaLevelsSpent(),
        wave: getSurvivedWaves(), won: reason === 'victory' || !!gameState.endless, reason,
        time: Math.round(L.t), killedBy: reason === 'died' ? runLogSource(gameState.killedBy) : null,
        level: gameState.heroLevel, blessings: Object.values(gameState.blessings).reduce((a, b) => a + b, 0),
        hurt: Object.fromEntries(Object.entries(L.hurt).map(([k, v]) => [k, round2(v)])),
        burst: Object.fromEntries(Object.entries(burst).map(([k, a]) => [k, { f: round2(a.f), n: a.n }])),
        waves: L.waves.map(w => [w.wave, Math.round(w.dur), round2(w.minHp), round2(w.dmg), w.peak, w.summons, round2(w.lost), w.ev]),
    };
    const all = loadRunLogs();
    all.push(rec);
    try { SaveStore.set(RUNLOG_KEY, JSON.stringify(all.slice(-RUNLOG_KEEP))); } catch { /* 紀錄存不進去就算了，不影響遊戲 */ }
    return rec;
}
export function formatRunLog(r) {
    const d = new Date(r.date), pad = n => String(n).padStart(2, '0');
    const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const lines = [
        `RUN ${when} class=${r.cls} curse=${r.curse} meta=${r.meta} wave=${r.wave} won=${r.won} end=${r.reason} t=${(r.time / 60).toFixed(1)}min killedBy=${r.killedBy} level=${r.level} blessings=${r.blessings}`,
        `HURT ${JSON.stringify(r.hurt)}`,
    ];
    if (r.reason === 'died') lines.push(`BURST ${JSON.stringify(r.burst)}`);
    lines.push('wave\tdur\tminHp\tdmg\tpeakMon\tsummons\tlost\tevent');
    for (const w of r.waves) lines.push(w.join('\t'));
    return lines.join('\n');
}
function formatRunLogs(runs) { return runs.map(formatRunLog).join('\n\n'); }
// 複製：手機上剪貼簿 API 不能用時（非 https、舊瀏覽器）退回選取文字再複製
const RUNLOG_COPIED_MS = 1500;
export async function copyRunLogs() {
    const text = formatRunLogs(loadRunLogs());
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } catch { /* 舊方法也不行：ok 維持 false，按鈕顯示複製失敗 */ }
        ta.remove();
    }
    renderRunLogBtn(ok ? '已複製' : '複製失敗');
    setTimeout(() => renderRunLogBtn(), RUNLOG_COPIED_MS);
}
export function renderRunLogBtn(done) {
    const n = loadRunLogs().length, btn = uiElements.runlogBtn;
    btn.innerHTML = `${iconHtml('runLog', 'icon btn-icon')}${done || '複製對局紀錄'}${done ? '' : `<span class="price">×${n}</span>`}`;
    btn.disabled = n === 0;
}

const GAMEOVER_TITLES = { died: '陣亡', quit: '本局結束', victory: '凱旋' };
// 陣亡畫面上的兇手：頭像跟場上長得一樣（同一套 monsterLook，要染色的就染），精英怪名字前加「精英」
const KILLER_PORTRAIT_PX = 96;
function renderKiller(m) {
    const box = uiElements.finalKiller;
    box.classList.toggle('hidden', !m);
    if (!m) return;
    const look = monsterLook(m.config);
    const img = images[look.imageName];
    const k = KILLER_PORTRAIT_PX / Math.max(img.width, img.height);
    const sprite = getSprite(img, img.width * k / SPRITE_RES, img.height * k / SPRITE_RES, look.tint, look.tintStrength || 0.45);
    box.querySelector('img').src = sprite.toDataURL();
    box.querySelector('b').textContent = `${m.isElite ? '精英' : ''}${m.config.name}`;
}

export function showGameOver(reason = 'died') {
    if (!gameState.gameOver || uiElements.gameOverScreen.style.display === 'flex') return;
    // 通關後在無盡模式陣亡也算凱旋：這一局是贏的
    const title = reason === 'died' && gameState.endless ? 'victory' : reason;
    uiElements.gameoverTitle.textContent = GAMEOVER_TITLES[title];
    uiElements.gameoverTitle.classList.toggle('victory', title === 'victory');
    renderKiller(reason === 'died' ? gameState.killedBy : null);
    const survived = getSurvivedWaves();
    uiElements.finalWaveText.textContent = title === 'victory' ? '通關' : progressText(survived);
    const kills = Object.values(gameState.totalKills).reduce((a, b) => a + b, 0);
    const summons = Object.values(gameState.totalSummons).reduce((a, b) => a + b, 0);
    uiElements.finalKills.textContent = formatNumberK(kills);
    uiElements.finalSummons.textContent = formatNumberK(summons);
    checkAchievements();
    releaseAchvToasts();
    const ranked = lbSubmit(reason);
    const reward = getRunReward();
    meta.crystals += reward;
    renderRewardDetail(survived);
    saveMeta();
    uiElements.finalReward.innerHTML = `${iconHtml('gold')}+${reward + gameState.achvCrystals}`;
    uiElements.gameoverMetaBtn.classList.toggle('can-upgrade', canBuyAnyMeta());
    renderBlessingList(uiElements.finalBlessings);
    uiElements.hud.classList.add('hidden');
    showScreen(uiElements.gameOverScreen, true);
    finishRunLog(reason === 'died' && gameState.endless ? 'victory' : reason);
    SaveStore.remove(SAVE_KEY);
    pauseMusic();
    const target = lbNextTargetHtml(ranked ? ranked.entry : lbRunNow());
    uiElements.finalTarget.classList.toggle('hidden', !target);
    uiElements.finalTarget.innerHTML = target;
    if (ranked) openLbCongrats(ranked);
}

export const SAVE_KEY = 'necromancerGameState_v16_stats_audio';
// 跟存檔分開放：遊戲結束會刪存檔，紀錄要留著
// v19 起是卡片化（靈魂變經驗、召喚卡自動補兵）：之前的存檔沒學過召喚卡、沒有經驗值，讀進來兵補不回來，只能從頭開
const SAVE_VERSION = 20;
export const COMPATIBLE_SAVE_VERSIONS = [20];


// 一局裡「玩家手上有什麼」：等級、血、兵、祝福、欠著的選卡、重抽、遺跡。
// 存檔和首領戰的快照（src/arena.js）都存這一份、用同一支還原：兩邊各寫各的話，新加的欄位一定有一邊漏掉
export function captureLoadout() {
    return {
        xp: gameState.xp, heroLevel: gameState.heroLevel, autoUnitLevels: gameState.autoUnitLevels,
        playerCurrentHealth: gameState.player.currentHealth,
        playerMaxHealth: gameState.player.maxHealth,
        units: gameState.units,
        blessings: gameState.blessings,
        pendingDraft: gameState.pendingDraft,
        extraDrafts: gameState.extraDrafts, extraBossDrafts: gameState.extraBossDrafts,
        banished: gameState.banished,
        revivesLeft: gameState.revivesLeft,
        rerollsLeft: gameState.rerollsLeft,
        classExtra: classDef().saveExtra ? classDef().saveExtra() : null,
        relics: gameState.relics.filter(r => !r.done),
        relicTimer: gameState.relicTimer,
        tierDrafts: gameState.tierDrafts,
    };
}
// 還原成 s 記的樣子，主角站在 pos。兵要另外呼叫 restoreSummonsFromLoad() 生回來（要等進到戰鬥畫面之後）
export function applyLoadout(s, pos = { x: 0, y: 0 }) {
    gameState.xp = s.xp ?? 0;
    gameState.heroLevel = s.heroLevel ?? 1;
    gameState.autoUnitLevels = s.autoUnitLevels ?? 0;
    if (classDef().reset) classDef().reset();
    gameState.pendingClassExtra = s.classExtra ?? null;
    gameState.units = emptyUnits();
    for (const type in s.units) if (gameState.units[type]) Object.assign(gameState.units[type], s.units[type]);
    // 拿掉或改名的祝福丟掉：舊存檔裡的 id 在新版找不到，留著會在顯示祝福的地方出錯
    gameState.blessings = Object.fromEntries(Object.entries(s.blessings ?? {}).filter(([id]) => BLESSINGS[id]));
    refreshRareTiers();
    gameState.banished = s.banished ?? [];
    gameState.revivesLeft = s.revivesLeft ?? metaVal('revive');
    gameState.rerollsLeft = s.rerollsLeft ?? REROLLS_PER_RUN + metaVal('freeReroll');
    // 等著選的那組也一樣：拿掉的祝福留在選項裡，抽卡畫面一畫就出錯
    const draft = s.pendingDraft ?? null;
    if (draft) draft.options = draft.options.filter(id => BLESSINGS[id]);
    gameState.pendingDraft = draft && draft.options.length ? draft : null;
    gameState.extraDrafts = s.extraDrafts ?? 0;
    gameState.extraBossDrafts = s.extraBossDrafts ?? 0;
    gameState.tierDrafts = s.tierDrafts ?? [];
    gameState.relics = (s.relics || []).map(r => ({ ...r, life: r.life ?? RELIC_LIFE, pair: r.pair || 0 }));
    gameState.relicTimer = s.relicTimer ?? randomInRange(RELIC_FIRST_DELAY_MIN, RELIC_FIRST_DELAY_MAX);

    gameState.player = new Player(pos.x, pos.y);
    gameState.player.maxHealth = s.playerMaxHealth ?? classDef().hero.baseHealth;
    gameState.player.currentHealth = s.playerCurrentHealth ?? gameState.player.maxHealth;
    gameState.player.maxHealth = Math.max(1, Math.round(gameState.player.maxHealth));
    gameState.player.currentHealth = Math.min(gameState.player.maxHealth, Math.max(0, Math.round(gameState.player.currentHealth)));
}

// 只在大波之間存：怪海打到一半離開，回來從這一大波的開頭重打（場上的怪、子彈不進存檔，半途存了讀回來會是一個空的戰場）
export function saveGameState() {
    if (!gameState.player || gameState.gameOver || !gameState.betweenWaves) return;

    const stateToSave = {
        saveVersion: SAVE_VERSION,
        ...captureLoadout(),
        currentWave: gameState.currentWave,
        timeToNextWave: gameState.timeToNextWave,
        betweenWaves: gameState.betweenWaves,
        classId: gameState.classId,
        totalSummons: gameState.totalSummons,
        totalKills: gameState.totalKills,
        runLog: gameState.runLog,
        achvCrystals: gameState.achvCrystals,
        run: gameState.run,
        achvCount: gameState.achvCount,
        runTime: gameState.runTime,
        curse: gameState.curse,
        endless: gameState.endless,
        bossOrder: gameState.bossOrder,
    };

    try {
        const savedString = JSON.stringify(stateToSave);
        SaveStore.set(SAVE_KEY, savedString);
    } catch {
        showMessage("儲存失敗!", 1500);
    }
}

// 首領一進場就在存檔上記一筆：打到一半關掉重開，這一大波的首領算輸、不能重打（src/arena.js 的 enterDuel）
export function markBossEntered() {
    const saved = SaveStore.get(SAVE_KEY);
    if (!saved) return;
    SaveStore.set(SAVE_KEY, JSON.stringify({ ...JSON.parse(saved), bossEntered: stageOf(gameState.currentWave) }));
}

export function loadGameState() {
    const savedString = SaveStore.get(SAVE_KEY);
    if (savedString) {
        let loadedState;
        try { loadedState = JSON.parse(savedString); }
        catch {
            SaveStore.remove(SAVE_KEY); return false;
        }

        if (!COMPATIBLE_SAVE_VERSIONS.includes(loadedState.saveVersion)) {
            SaveStore.remove(SAVE_KEY); return false;
        }

        resetGameInternalState(false);

        gameState.currentWave = loadedState.currentWave ?? 0;
        gameState.timeToNextWave = loadedState.timeToNextWave ?? CONFIG.wave.betweenTime;
        gameState.betweenWaves = loadedState.betweenWaves ?? true;
        gameState.classId = CLASSES[loadedState.classId] ? loadedState.classId : DEFAULT_CLASS;
        applyLoadout(loadedState);
        snapCamera();

        gameState.totalSummons = { ...emptySummonStats(), ...loadedState.totalSummons };
        gameState.totalKills = { ...emptyKillStats(), ...loadedState.totalKills };
        gameState.runLog = loadedState.runLog ?? emptyRunLog();
        gameState.achvCrystals = loadedState.achvCrystals ?? 0;
        gameState.achvCount = loadedState.achvCount ?? 0;
        gameState.runTime = loadedState.runTime ?? 0;
        gameState.run = { ...emptyRunStats(), ...(loadedState.run || {}) };
        gameState.curse = loadedState.curse ?? 0;
        gameState.bossForfeit = loadedState.bossEntered ?? 0;
        gameState.bossOrder = loadedState.bossOrder ?? null;
        invalidateRunMods();
        // 已經過了最終波的舊存檔直接算進無盡模式，不會再跳一次通關
        gameState.endless = loadedState.endless ?? (gameState.currentWave >= CONFIG.wave.finalWave);

        return true;

    }
    return false;
}

export function restoreSummonsFromLoad() {
    if (!gameState.player) return;
    gameState.summons = [];

    for (const type in gameState.units) {
        const unit = gameState.units[type], Cls = UNIT_TYPES[type].Cls();
        for (let i = 0; i < unit.count; i++) {
            const spawnPos = getRandomSpawnPosNearPlayer(40);
            gameState.summons.push(new Cls(spawnPos.x, spawnPos.y, unit.level, gameState.player));
        }
    }
    if (classDef().loadExtra && gameState.pendingClassExtra) classDef().loadExtra(gameState.pendingClassExtra);
    gameState.pendingClassExtra = null;
}

function resetGameInternalState() {
    if (gameState.messageTimeout) clearTimeout(gameState.messageTimeout);

    projectilePool.length = 0;
    visualEffectPool.length = 0;
    setTutorial(null);
    heroHiddenNow = false;
    // 倒下的演出演到一半就離開（死了按返回回標題）：不然下一局一開場戰場就停住、躺著一個主角
    resetHeroDown();

    const musicWasStarted = gameState.musicStarted;

    setGameState({
        player: null,
        summons: [], monsters: [], projectiles: [], visualEffects: [],
        orbs: [], particles: [], floatTexts: [],
        shake: 0, hurtFlash: 0, soulCarry: 0, killedBy: null,
        sfxVolume: meta.sfxVolume,
        xp: 0, heroLevel: 1, autoUnitLevels: 0, summonTimers: {},
        currentWave: 0,
        timeToNextWave: CONFIG.wave.betweenTime, betweenWaves: true,
        gameOver: false, isPaused: false,
        messageTimeout: null,
        units: emptyUnits(), classId: DEFAULT_CLASS,
        imagesLoaded: gameState.imagesLoaded,
        bgmVolume: meta.bgmVolume,
        musicStarted: musicWasStarted,
        totalSummons: emptySummonStats(),
        totalKills: emptyKillStats(),
        spawnQueue: [], spawnTimer: 0, banner: null,
        blessings: {}, pendingDraft: null, draftOpen: false, ultCooldown: 0, ultCooldownMax: 0, frenzyTimer: 0, bossIntro: null, ownedTombs: [], wardTimer: 0, altarSlowTimer: 0, altarSlowTick: 0, extraDrafts: 0, extraBossDrafts: 0,
        waveEvent: null, lastEventWave: 0,
        hazards: [], enemyBolts: [], bossMarks: [], worldFx: [], bonePiles: [], boneBlasts: [], turned: [], pendingBoss: null, bossEntrance: null, bossLandFade: 0, duel: null, duelResult: null, duelFlash: 0, bossForfeit: 0, bossOrder: null, bannerQueue: [], delayedHits: [], curse: 0, endless: false, victoryOpen: false,
        rareTiers: {}, banished: [], rerollsLeft: 0,
        relics: [], relicTimer: 0, relicDrafts: 0, tierDrafts: [], wheelOpen: false, runLog: emptyRunLog(),
        bossKills: {}, achvCrystals: 0, achvCount: 0, run: emptyRunStats(), runTime: 0,
    });
    setInputState({ isPointerDown: false, pointerStartPos: { x: 0, y: 0 }, pointerCurrentPos: { x: 0, y: 0 }, movementVector: { x: 0, y: 0 }, pointerId: null });
}

// 新的一局（不碰存檔）：永久強化在這裡套用
export function setupNewRun() {
    resetGameInternalState();
    gameState.classId = selectedClass();
    if (classDef().reset) classDef().reset();
    gameState.curse = Math.min(meta.curseSelected || 0, meta.curseUnlocked || 0);
    invalidateRunMods();
    gameState.player = new Player(0, 0);
    gameState.player.maxHealth = heroHpGain(classDef().hero.baseHealth);
    gameState.player.currentHealth = gameState.player.maxHealth;
    // 開局就會的兵種：職業的 startCards，沒寫就是第一張召喚卡（沒有召喚卡的職業靠自己打）
    const firstSummon = classDef().cards.find(t => !UNIT_TYPES[t].upgradeOnly);
    for (const t of classDef().startCards || (firstSummon ? [firstSummon] : [])) gameState.blessings[unitCardId(t)] = 1;
    gameState.banished = bannedBlessings(gameState.classId);
    gameState.rerollsLeft = REROLLS_PER_RUN + metaVal('freeReroll');
    gameState.revivesLeft = metaVal('revive');
    gameState.reviveShield = 0;
    snapCamera();
    [uiElements.gameOverScreen, uiElements.pauseMenu, uiElements.draftScreen].forEach(el => showScreen(el, false));
}

export function resetGame() {
    SaveStore.remove(SAVE_KEY);
    setupNewRun();
    if (classDef().onRunStart) classDef().onRunStart();
    stats().runs++;
    saveMeta();
    // 開局一種兵都還沒學的職業（亡靈法師）：開打前先送一次三選一，第一張卡就決定這局往哪走
    if (noUnitLearned()) queueDraft();
    if (metaLv('headStart') > 0) { if (gameState.pendingDraft) gameState.extraDrafts++; else queueDraft(); }
    updateUI();
}

function updatePauseMenuStats() {
    // 修練類（武僧的拳、精靈的箭術…）沒有召喚數，不列；一種召喚兵都沒有的職業整區不顯示
    const summonTypes = classDef().cards.filter(t => !UNIT_TYPES[t].upgradeOnly);
    uiElements.pauseSummonWrap.classList.toggle('hidden', summonTypes.length === 0);
    uiElements.pauseSummonStats.innerHTML = summonTypes.map(type =>
        `<div class="stat-cell"><img src="${UNIT_TYPES[type].img}" alt=""><b>${formatNumberK(gameState.totalSummons[type])}</b></div>`).join('');
    renderBlessingDetail(uiElements.pauseBlessings);
    uiElements.pauseReward.innerHTML = `結束可得 ${iconHtml('gold')}+${getRunReward()}`;
}

export function togglePause() {
    if (appScreen !== 'playing' || gameState.gameOver || isWorldFrozen()) return;
    gameState.isPaused = !gameState.isPaused;
    if (gameState.isPaused) {
        syncSettingControls();
        updatePauseMenuStats();
        showPauseTab('run');
        showScreen(uiElements.pauseMenu, true);
        pauseMusic();
    } else {
        showScreen(uiElements.pauseMenu, false);
        setLoopLastTime(performance.now());
        ensureMusicPlaying();
    }
    updateUI();
}

export function showPauseTab(tab) {
    for (const b of uiElements.pauseTabs.querySelectorAll('[data-pause-tab]')) b.classList.toggle('on', b.dataset.pauseTab === tab);
    for (const pg of uiElements.pauseMenu.querySelectorAll('[data-pause-page]')) pg.classList.toggle('hidden', pg.dataset.pausePage !== tab);
}

export function leaveToTitleFromPause() {
    const go = () => { showScreen(uiElements.pauseMenu, false); showTitle(); };
    if (gameState.betweenWaves) go();
    else showConfirm('回到標題？', '這一波的進度不會保留', '回標題', go);
}


// 這一格主角是不是隱身（怪找目標時每隻都要問，所以每格算一次存起來）
export let heroHiddenNow = false;
let realDeltaTime = 0;
export function updateGame(deltaTime) {
    realDeltaTime = deltaTime;
    // 主角倒下的演出（首領戰輸了、真的死了）：戰場整個停住（同遊戲引擎把世界的時間倍率設 0、畫面照真實時間走），
    // 只跑演出、粒子、橫幅。停住的怪和兵不會再打出任何一下，首領也不會在收場時被打死
    if (heroDownActive()) {
        // 被打中的白光、受傷的紅框照常淡掉：它們是畫面的一部分，停住的話倒下的身體一直是白的、四周一直是紅的
        if (gameState.player) gameState.player.tickFlash(deltaTime);
        gameState.hurtFlash = Math.max(0, gameState.hurtFlash - deltaTime);
        updateHeroDown(deltaTime);
        // 只有首領戰輸了的收場要跑（掉下去的碎塊）；最終首領戰裡真的死了，首領戰本身不能再往下打
        if (duelFrozen()) updateDuel(deltaTime);
        updateDuelFlash(deltaTime);
        updateParticlesAndTexts(deltaTime);
        updateBanner(deltaTime);
        return;
    }
    if (gameState.bossIntro) {
        const I = gameState.bossIntro;
        I.t += deltaTime;
        if (I.t >= I.dur || !I.boss.isAlive) gameState.bossIntro = null;
        else deltaTime *= BOSS_FIGHT.introSlowmo;
    }
    advanceWorld(deltaTime);
    if (appScreen === 'playing' && !gameState.endless) gameState.runTime += deltaTime;
    updateTimers(deltaTime);

    const wraiths = [];
    let wraithBuffRadius = 0;
    for (let i = 0; i < gameState.summons.length; i++) {
        const s = gameState.summons[i];
        if (s.isAlive && s.config.type === 'Wraith') {
            wraiths.push(s);
            wraithBuffRadius = Math.max(wraithBuffRadius, s.buffRadius);
        }
    }
    gameState.wraithBuffRadius = wraithBuffRadius;
    wraithGrid.rebuild(wraiths);
    updateWraithChains(wraiths, deltaTime);
    summonGrid.rebuild(gameState.summons);
    const targetable = classDef().targetableSummons;
    summonCoarseGrid.rebuild(targetable ? targetable() : gameState.summons);
    monsterGrid.rebuild(gameState.monsters);
    rebuildEyeTargetCounts(gameState.summons);
    gameState.priests = gameState.monsters.filter(m => m.isAlive && m instanceof GravePriestMonster);
    gameState.straggling = !gameState.betweenWaves && countRemainingMonsters() <= STRAGGLER_MAX;
    updateRunLog(deltaTime);

    const cls = classDef();
    if (cls.update && gameState.player) cls.update(deltaTime);
    updateDots(deltaTime);
    if (gameState.player) updateSummonProduction(deltaTime);
    heroHiddenNow = !!(cls.heroHidden && cls.heroHidden());
    const moveVec = getMoveVector();
    if (gameState.player) gameState.player.update(deltaTime, moveVec);
    updateCamera(realDeltaTime, moveVec);

    for (let i = 0; i < gameState.summons.length; i++) {
        if (gameState.summons[i].isAlive) gameState.summons[i].update(deltaTime, gameState.monsters, gameState.summons, gameState.player);
    }
    // 量上一格每隻怪實際移動了多少（走路、被推、被擊退都算），給 leadPoint 預判瞄準
    if (deltaTime > 0) for (const m of gameState.monsters) {
        m.velX = (m.pos.x - m.lastX) / deltaTime; m.velY = (m.pos.y - m.lastY) / deltaTime;
        m.lastX = m.pos.x; m.lastY = m.pos.y;
    }
    for (let i = 0; i < gameState.monsters.length; i++) {
        const m = gameState.monsters[i];
        if (m.isAlive && !(m.bossTick && m.bossTick(deltaTime))) m.update(deltaTime, gameState.player, gameState.summons);
    }
    updateHazards(deltaTime);
    updateBonePiles(deltaTime);
    if (gameState.turned.length) updateTurned(deltaTime);
    updateBossMarks(deltaTime);
    updateWorldFx(deltaTime);
    updateBossEntrance(deltaTime);
    updateDuel(deltaTime);
    updateDuelFlash(deltaTime);
    // 倒下演完、回到怪海之後的「從黑淡入」在這裡倒數（戰場已經不停了）
    updateHeroDown(deltaTime);
    updateRelics(deltaTime);
    updateOwnedTombs(deltaTime);
    updateEnemyBolts(deltaTime);
    for (let i = 0; i < gameState.projectiles.length; i++) {
        if (gameState.projectiles[i].isAlive) gameState.projectiles[i].update(deltaTime);
    }
    for (let i = 0; i < gameState.visualEffects.length; i++) {
        if (gameState.visualEffects[i].isAlive) gameState.visualEffects[i].update(deltaTime);
    }
    if (gameState.player) {
        for (let i = 0; i < gameState.orbs.length; i++) gameState.orbs[i].update(deltaTime, gameState.player);
        gameState.orbs = gameState.orbs.filter(o => o.isAlive);
    }
    updateParticlesAndTexts(deltaTime);


    const liveSummons = [];
    for (let i = 0; i < gameState.summons.length; i++) {
        if (gameState.summons[i].isAlive) liveSummons.push(gameState.summons[i]);
    }
    gameState.summons = liveSummons;

    const liveMonsters = [];
    for (let i = 0; i < gameState.monsters.length; i++) {
        if (gameState.monsters[i].isAlive) liveMonsters.push(gameState.monsters[i]);
    }
    gameState.monsters = liveMonsters;

    const liveProjectiles = [];
    for (let i = 0; i < gameState.projectiles.length; i++) {
        if (gameState.projectiles[i].isAlive) liveProjectiles.push(gameState.projectiles[i]);
        else returnProjectileToPool(gameState.projectiles[i]);
    }
    gameState.projectiles = liveProjectiles;

    const liveEffects = [];
    for (let i = 0; i < gameState.visualEffects.length; i++) {
        if (gameState.visualEffects[i].isAlive) liveEffects.push(gameState.visualEffects[i]);
        else returnVisualEffectToPool(gameState.visualEffects[i]);
    }
    gameState.visualEffects = liveEffects;


    checkWaveEndCondition();
}

function updateParticlesAndTexts(deltaTime) {
    const ps = gameState.particles;
    for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.life -= deltaTime;
        p.x += p.vx * deltaTime; p.y += p.vy * deltaTime;
        p.vx *= 0.94; p.vy *= 0.94;
    }
    gameState.particles = ps.filter(p => p.life > 0);
    const ft = gameState.floatTexts;
    for (let i = 0; i < ft.length; i++) { ft[i].life -= deltaTime; ft[i].y -= 28 * deltaTime; }
    gameState.floatTexts = ft.filter(t => t.life > 0);
    gameState.shake = Math.max(0, gameState.shake - CONFIG.visuals.shakeDecayPerSec * deltaTime);
    gameState.hurtFlash = Math.max(0, gameState.hurtFlash - deltaTime);
}

