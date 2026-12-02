import { SaveStore } from './storage.js';
import { GHOST_PATH, ICON_SVGS, IMG_ICON, getIconImage, iconHtml, preloadIconImages } from './icons.js';
import { ACHV_ICON_SVGS, legendAchvIcon } from './achievement-icons.js';
import { registerServiceWorker, showVersion } from './app-update.js';
import { CONFIG } from './config.js';
import { CLASSES, META_GLOBAL } from './registry.js';
import { advanceWorld, frameNo, gameState, inputState, meta, setGameState, setInputState, worldTime } from './state.js';
import { distanceSq, formatNumberK, normalizeVector, randomInRange } from './util.js';
import { CULL_MARGIN, camera, canvas, ctx, inView, view } from './view.js';
import { AVOID_RECALC_FRAMES, GRID_CELL, GRID_KEY_STRIDE, MAX_AVOID_NEIGHBORS, MONSTER_FAR_DIST, MONSTER_FAR_RETARGET_FRAMES, MONSTER_RETARGET_FRAMES, MONSTER_SEEK_MAX, TARGET_SEARCH_FRAMES, eyeTargetCounts, monsterGrid, nextAvoidSlot, rebuildEyeTargetCounts, summonCoarseGrid, summonGrid, wraithGrid } from './spatial.js';
import { SPARK_DRAW_SCALE, SPARK_END_SIZE, ambientEffectCap, getSparkSprite, particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { drawTitleWisps, dynRes, ensureMusicPlaying, isWorldFrozen, pauseMusic, setFrozenFrameDrawn, setLoopLastTime, syncSettingControls } from './app.js';
import { measureHudTop } from './render.js';
import { COMPATIBLE_SAVE_VERSIONS, SAVE_KEY, emptyRunLog, loadGameState, resetGame, restoreSummonsFromLoad, saveGameState, setupNewRun, showGameOver, togglePause } from './runlog.js';
import { appScreen, showConfirm, showScreen } from './screens.js';
import { drawJoystick, drawTutorial, getSurvivedWaves, levelUpUnit, showMessage, spawnUnit, tutorialHolding } from './hud.js';
import { classCanSummon, openDraft, queueDraft } from './draft.js';
import { migrateLbNames, seedLeaderboard } from './records.js';
import { tryAutoUltimate, updateDelayedHits, updateNovaPending, useNova } from './skills.js';
import { EVENT_LABEL_Y, checkWaveEndCondition, countRemainingMonsters, drawBuffChips, prepareNextWave, updateSpawner, waveLabel } from './waves.js';
import { BOSS_ARMOR_COLOR, BOSS_BREAK_COLOR, BOSS_FIGHT, BOSS_MARK_EDGE, BOSS_MARK_FILL, BOSS_SHADOW, BossMonster, COLOSSUS_DUST, ColossusBoss, DragonBoss, HunterBoss, LichBoss, PlagueBoss, drawBossMarks, getBossClass, updateBossMarks } from './bosses.js';
import { bossIntroPan, drawBossIntro, getAliveBoss } from './bosses.js';
import { AssassinMonster, BatMonster, BloodEyeMonster, CorpseWormMonster, GargoyleMonster, GravePriestMonster, ShieldGuardMonster, SlimeMonster, SoulDevourerMonster, SpitterMonster, TOMB_ALLY, ThiefMonster, TombstoneMonster, WitchDoctorMonster, bossDisplayName, drawBossEntrance, drawBossEntranceOverlay, drawEnemyBolts, drawOwnedTombs, updateBossEntrance, updateEnemyBolts, updateOwnedTombs } from './foes.js';
import { POISON_LIGHT, drawHazards, drawLobs, updateHazards } from './hazards.js';
import { ArmoredMeleeMonster, BasicMeleeMonster, BloaterMonster, FastMeleeMonster, Monster, monsterLook } from './monsters.js';
import { SHIELD_WALL_FILL, SHIELD_WALL_RADIUS, SHIELD_WALL_STROKE, THIEF_JACKPOT_COLOR } from './monsters.js';
import { BOLT_DRAW_SIZE, BOLT_HIT_SPARKS, BOLT_SPRITE_PX_PER_UNIT, BOLT_TAIL_LEN, SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped, getBoltSprite } from './projectiles.js';
import { ABSORB_GLOW_PER_ORB, EyeMonster, OVERTIME_COLOR, OVERTIME_NAME, OVERTIME_SHAKE, Player, STRAGGLER_MAX, SkeletonWarrior, SummonUnit, Wraith, drawOvertimeOverlay, heroPenaltyScale, overtimeMult, overtimeShowing, spawnOvertimeEmbers, warnHero } from './units.js';
import { detonateBonePiles, drawBonePiles, drawNovaCharge, onSummonDeath, updateBonePiles } from './corpse.js';
import { Projectile, drawNecroWorld, drawProjectilesBatched, rallyArmy, updateTurned, updateWraithChains, wailingNova } from './necro-skills.js';
import { WORLD_FX_RING_EASE, addWorldFx, boneShards, drawWorldFx, updateWorldFx } from './worldfx.js';
import { RELIC_FIRST_DELAY_MAX, RELIC_FIRST_DELAY_MIN, RELIC_LIFE, RELIC_TYPES, drawRelicsGround, drawRelicsTop, relicLook, showBanner, tapCoffinWheel, updateAltarSlow, updateRelics } from './relics.js';
import { isFinalWave } from './rules.js';
import { CURSES, VICTORY_CRYSTALS, curseCrystalMult, getWaveEvent, invalidateRunMods, runMods } from './rules.js';
import { BOOST_MAX_UNITS, BOOST_RIPPLE_SPEED, BoostEffect, DeathFadeEffect, ExplosionEffect, SlashEffect, TimedEffect } from './effects.js';
import { CANVAS_FONT_FAMILY, TEXT_OUTLINE, addShake, drawIconLabel, drawOutlinedText, tidyNumbers } from './canvas-text.js';
import { FRENZY_EMBER_COLOR } from './sprites.js';
import { SPRITE_RES, drawAuraLayer, drawOffset, getGlowSprite, getSprite, setAuraLayer } from './sprites.js';
import { GameObject } from './entity.js';


// ---------- 畫面與鏡頭：畫布鋪滿整個螢幕，鏡頭跟著法師，地圖無限延伸 ----------
// 不管手機直拿還是電腦橫放，畫面裡看得到的世界面積都差不多是 VIEW_AREA（世界單位²），
// 單位大小不會因為螢幕形狀忽大忽小
const VIEW_AREA = 600 * 400 * 1.5;
// 解析度上限 1.5 倍，不開到 2 倍。
// 手機顯示晶片卡在要填的像素數，1.5 倍只要填 2 倍時的 56%，肉眼幾乎看不出差別
const MAX_DPR = 1.5;
// 省電模式：解析度 1 倍＋每秒 30 格（見 SLOW_FRAME_MS）
const SAVER_DPR = 1;
const CAMERA_FOLLOW = 6;
// 鏡頭往移動方向多帶 CAMERA_LEAD 世界單位：只跟著法師的話，走起來法師反而偏到前進那一側，前面看得比後面少
const CAMERA_LEAD = 70;
const CAMERA_LEAD_FOLLOW = 2.5;
const cameraLead = { x: 0, y: 0 };
export function resizeCanvas() {
    const vv = window.visualViewport;
    const cssW = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    const cssH = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
    const dpr = Math.min(meta.powerSaver ? SAVER_DPR : MAX_DPR, window.devicePixelRatio || 1) * dynRes.scale;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const unitPx = Math.sqrt(cssW * cssH / VIEW_AREA);
    Object.assign(view, { cssW, cssH, dpr, unitPx, zoom: unitPx * dpr, w: cssW / unitPx, h: cssH / unitPx });
    setAuraLayer(null);
    setFrozenFrameDrawn(false);
    measureHudTop();
    if (gameState && gameState.player) snapCamera();
}
export function snapCamera() {
    const p = gameState.player;
    if (!p) return;
    cameraLead.x = 0; cameraLead.y = 0;
    camera.x = p.pos.x - view.w / 2;
    camera.y = p.pos.y - view.h / 2;
}
export function updateCamera(deltaTime, moveVec) {
    const p = gameState.player;
    if (!p) return;
    const lk = Math.min(1, deltaTime * CAMERA_LEAD_FOLLOW);
    cameraLead.x += (moveVec.x * CAMERA_LEAD - cameraLead.x) * lk;
    cameraLead.y += (moveVec.y * CAMERA_LEAD - cameraLead.y) * lk;
    const k = Math.min(1, deltaTime * CAMERA_FOLLOW);
    let tx = p.pos.x + cameraLead.x, ty = p.pos.y + cameraLead.y;
    // 首領登場：鏡頭帶到首領身上再拉回來
    const pan = bossIntroPan();
    if (pan > 0) {
        const b = gameState.bossIntro.boss.pos;
        tx += (b.x - tx) * pan; ty += (b.y - ty) * pan;
        camera.x = tx - view.w / 2 + (camera.x - (tx - view.w / 2)) * 0.8;
        camera.y = ty - view.h / 2 + (camera.y - (ty - view.h / 2)) * 0.8;
        return;
    }
    camera.x += (tx - view.w / 2 - camera.x) * k;
    camera.y += (ty - view.h / 2 - camera.y) * k;
}

const $id = (id) => document.getElementById(id);
export const uiElements = {
    hud: $id('hud'),
    hudTop: $id('hud-top'),
    waveInfo: $id('wave-info'),
    timerInfo: $id('timer-info'),
    wavePlate: $id('wave-plate'),
    victoryScreen: $id('victory-screen'), victoryReward: $id('victory-reward'), victoryUnlock: $id('victory-unlock'), victoryTime: $id('victory-time'),
    victoryContinueBtn: $id('victory-continue-btn'), victoryEndBtn: $id('victory-end-btn'),
    titleCurseBtn: $id('title-curse-btn'), curseScreen: $id('curse-screen'), curseList: $id('curse-list'),
    curseLevel: $id('curse-level'), curseMult: $id('curse-mult'), curseMinus: $id('curse-minus'), cursePlus: $id('curse-plus'),
    curseCloseBtn: $id('curse-close-btn'),
    banScreen: $id('ban-screen'), banClass: $id('ban-class'), banSlots: $id('ban-slots'), banTabs: $id('ban-tabs'), banList: $id('ban-list'), banCloseBtn: $id('ban-close-btn'),
    titleAchvBtn: $id('title-achv-btn'), achvScreen: $id('achv-screen'), achvList: $id('achv-list'), achvCount: $id('achv-count'), achvTabs: $id('achv-tabs'), achvSubtabs: $id('achv-subtabs'),
    achvCloseBtn: $id('achv-close-btn'), achvToast: $id('achv-toast'),
    titleLbBtn: $id('title-lb-btn'), gameoverLbBtn: $id('gameover-lb-btn'), finalTarget: $id('final-target'),
    lbScreen: $id('lb-screen'), lbWins: $id('lb-wins'), lbTabs: $id('lb-tabs'), lbList: $id('lb-list'), lbCloseBtn: $id('lb-close-btn'),
    lbDetail: $id('lb-detail'), lbDetailBody: $id('lb-detail-body'), lbDetailCloseBtn: $id('lb-detail-close-btn'),
    classGuide: $id('class-guide'), classGuideBtn: $id('class-guide-btn'), pauseGuideBtn: $id('pause-guide-btn'), cgOkBtn: $id('cg-ok-btn'),
    cgPortrait: $id('cg-portrait'), cgName: $id('cg-name'), cgTagline: $id('cg-tagline'), cgRules: $id('cg-rules'), cgCards: $id('cg-cards'), cgUlt: $id('cg-ult'),
    lbCongrats: $id('lb-congrats'), lbCongratsTitle: $id('lb-congrats-title'), lbCongratsCheer: $id('lb-congrats-cheer'), lbCongratsRanks: $id('lb-congrats-ranks'), lbCongratsResult: $id('lb-congrats-result'), lbNameInput: $id('lb-name-input'),
    lbCongratsOkBtn: $id('lb-congrats-ok-btn'), lbCongratsCloseBtn: $id('lb-congrats-close-btn'),
    pauseReward: $id('pause-reward'),
    gameoverTitle: $id('gameover-title'),
    levelInfo: $id('level-info'), xpFill: $id('xp-fill'),
    playerHealthInfo: $id('player-health-info'),
    hpFill: $id('hp-fill'),
    pauseResumeBtn: $id('pause-resume-btn'),
    finalKiller: $id('final-killer'),
    messageArea: $id('message-area'),
    titleScreen: $id('title-screen'), buildTime: $id('build-time'), updateBtn: $id('update-btn'),
    titleContinueBtn: $id('title-continue-btn'),
    titleStartBtn: $id('title-start-btn'),
    titleHero: $id('title-hero'), classPicker: $id('class-picker'), className: $id('class-name'), classInfo: $id('class-info'),
    titleMetaBtn: $id('title-meta-btn'), titleCrystals: $id('title-crystals'), titleCurseLabel: $id('title-curse-label'),
    titleSettingsBtn: $id('title-settings-btn'),
    metaScreen: $id('meta-screen'),
    metaList: $id('meta-list'),
    metaCrystals: $id('meta-crystals'),
    metaCloseBtn: $id('meta-close-btn'),
    metaRefundBtn: $id('meta-refund-btn'),
    metaEarn: $id('meta-earn'),
    settingsScreen: $id('settings-screen'),
    settingsCloseBtn: $id('settings-close-btn'),
    runlogBtn: $id('runlog-btn'),
    volumeSlider: $id('volume-slider'),
    sfxSlider: $id('sfx-slider'),
    pauseVolumeSlider: $id('pause-volume-slider'),
    pauseSfxSlider: $id('pause-sfx-slider'),
    saverToggle: $id('saver-toggle'),
    pauseSaverToggle: $id('pause-saver-toggle'),
    shakeToggle: $id('shake-toggle'),
    pauseShakeToggle: $id('pause-shake-toggle'),
    fullscreenToggle: $id('fullscreen-toggle'),
    pauseFullscreenToggle: $id('pause-fullscreen-toggle'),
    installBtn: $id('install-btn'),
    installScreen: $id('install-screen'),
    installSteps: $id('install-steps'),
    installNote: $id('install-note'),
    installOpenBtn: $id('install-open-btn'),
    installCloseBtn: $id('install-close-btn'),
    draftScreen: $id('draft-screen'),
    coffinWheel: $id('coffin-wheel'),
    wheelSvg: $id('wheel-svg'),
    wheelResult: $id('wheel-result'),
    draftCards: $id('draft-cards'),
    rerollBtn: $id('reroll-btn'), draftTitle: $id('draft-title'),
    pauseMenu: $id('pause-menu'),
    pauseBlessings: $id('pause-blessings'),
    resumeGameBtn: $id('resume-game-btn'),
    pauseTitleBtn: $id('pause-title-btn'),
    restartGameBtn: $id('restart-game-btn'),
    pauseSummonStats: $id('pause-summon-stats'),
    pauseSummonWrap: $id('pause-summon-wrap'),
    pauseTabs: $id('pause-tabs'),
    ultChip: $id('ult-chip'),
    unitRoster: $id('unit-roster'),
    gameOverScreen: $id('game-over-screen'),
    finalWaveText: $id('final-wave-text'),
    finalKills: $id('final-kills'),
    finalSummons: $id('final-summons'),
    finalReward: $id('final-reward'),
    finalRewardDetail: $id('final-reward-detail'),
    finalBlessings: $id('final-blessings'),
    restartButton: $id('restart-button'),
    gameoverTitleBtn: $id('gameover-title-btn'),
    gameoverMetaBtn: $id('gameover-meta-btn'),
    confirmDialog: $id('confirm-dialog'),
    confirmTitle: $id('confirm-title'),
    confirmText: $id('confirm-text'),
    confirmYes: $id('confirm-yes'),
    confirmNo: $id('confirm-no'),
    bgm: $id('bgm'),
};

// ---------- 祝福（每 3 波 / 首領波三選一，可疊層）；圖示名稱 = 祝福 id（icons.js） ----------
export const CLEAVE_RADIUS = 35;
// 破綻凝視：被眼魔打中後幾秒內骷髏打牠比較痛
export const WEAK_GAZE_TIME = 3;
// 怨靈附身：附身幾秒、怨靈爆炸範圍的幾倍內找怪
export const POSSESS_TIME = 6, POSSESS_REACH = 1.2;
// 傳說「黑洞新星」：吸多遠的怪（× 新星範圍）、吸的速度、吸完幾秒後才炸
export const BLACK_HOLE_REACH = 1.8, BLACK_HOLE_PULL = 420, BLACK_HOLE_DELAY = 0.45;
// 雙流派「冥火骨兵」：冥火範圍、傷害是那一擊的幾成；「靈視」機率；「哀魂新星」傷害是新星的幾成
export const GHOSTFIRE_RADIUS = 30, GHOSTFIRE_SHARE = 0.5, SOUL_GAZE_CHANCE = 0.25, WAILING_NOVA_SHARE = 0.4;
export const pct = (v) => `${Math.round(v * 100)}%`;
// 全軍通用的祝福（骷髏、怨靈、眼魔都吃）：卡片標「全軍」、不算進任何流派、抽卡不加權。
// 堅甲、嗜魂不歸骷髏流派：說明寫的是「召喚物」，掛骷髏頭像會讓人以為只對骷髏有效
// 七個職業都抽得到的東西（全軍、靈魂流派、永久強化、成就）名字不要用亡靈法師的用語（骨、亡者、新星…）
export const ARMY_SCHOOL = 'army';
// 雙流派傳說：祝福寫 duo: [流派A, 流派B]，兩個流派的稀有祝福都拿到了才會出現。
// 不算進任何一個流派的層數；抽傳說時權重拉滿，湊到兩條路的人首領波幾乎一定看得到
export const DUO_SCHOOL = 'duo';
// 詛咒疊出來的整局乘數（見 runMods）
export const RUN_MOD_KEYS = ['soulMult', 'mageHpMult', 'hpMult', 'atkMult', 'speedMult', 'eliteMult', 'bossHpMult'];
// school：所屬流派（見 SCHOOLS），同流派疊越多、抽卡越偏向它；全軍都吃的寫 ARMY_SCHOOL，不算進任何流派
export const BLESSINGS = {
    boneBlade: { school: 'skel', name: '骨刃', compound: true, max: 5, per: 0.35, desc: b => `骷髏傷害 +${pct(b.per)}` },
    cleave: { school: 'skel', name: '橫掃', max: 3, per: 0.3, desc: b => `骷髏攻擊波及周圍 ${pct(b.per)}` },
    boneArmor: { school: ARMY_SCHOOL, name: '堅甲', needsSummon: true, max: 5, per: 0.3, desc: b => `召喚物血量 +${pct(b.per)}` },
    raiseDead: { school: 'skel', name: '亡者復甦', max: 4, per: 0.05, desc: b => `擊殺時 ${pct(b.per)} 復活成骷髏` },
    swiftBones: { school: 'skel', name: '疾骨', max: 3, per: 0.2, desc: b => `骷髏移速 +${pct(b.per)}` },
    lifesteal: { school: ARMY_SCHOOL, name: '嗜魂', needsSummon: true, max: 2, per: 0.15, desc: b => `召喚物造成傷害的 ${pct(b.per)} 回血` },
    splitGaze: { school: 'eye', name: '分裂凝視', max: 3, per: 1, desc: b => `眼魔每次多射 ${b.per} 發` },
    frenzyEye: { school: 'eye', name: '狂熱之眼', compound: true, max: 4, per: 0.3, desc: b => `眼魔攻速 +${pct(b.per)}` },
    eyeBlast: { school: 'eye', name: '爆裂魔眼', compound: true, max: 3, per: 0.4, desc: b => `眼魔的彈命中時炸開，波及旁邊的怪（+${pct(b.per)} 爆炸傷害）` },
    // 破綻凝視：眼魔替骷髏標靶，兩個流派一起養有加成
    weakGaze: { school: 'eye', name: '破綻凝視', max: 3, per: 0.15, desc: b => `被眼魔打中的怪 ${WEAK_GAZE_TIME} 秒內受到的骷髏傷害 +${pct(b.per)}` },
    wraithBlast: { school: 'wraith', name: '怨念爆裂', compound: true, max: 4, per: 0.6, desc: b => `怨靈爆炸傷害 +${pct(b.per)}` },
    rebirth: { school: 'wraith', name: '輪迴', max: 2, per: 0.4, desc: b => `怨靈陣亡時 ${pct(b.per)} 重生` },
    frostAura: { school: 'wraith', name: '寒冥光環', max: 3, per: 5, desc: b => `怨靈光環持續傷害 ${b.per}（跟著怨靈的卡變強）` },
    auraMight: { school: 'wraith', name: '冥界加持', max: 3, per: 0.2, desc: b => `怨靈光環裡的骷髏、眼魔傷害 +${pct(b.per)}` },
    // totalDesc：暫停選單顯示累積效果時用（「並回滿」只在選的當下成立）
    // 每層血量：法師流派不加軍隊，首領把大軍打光後只剩法師自己撐（自動遊玩只走法師時多半倒在第 30 波首領，血 25／層時兩成勝率）
    vitality: { school: 'mage', name: '不死之軀', max: 5, per: 40, desc: b => `法師血量 +${b.per} 並回滿`, totalDesc: b => `法師血量 +${b.per}` },
    // 魂彈只靠這張長（不跟著波數長）：層數要夠多，練滿才跟得上最後幾波的怪
    soulBlade: { school: 'mage', name: '靈魂之刃', compound: true, max: 8, per: 0.6, desc: b => `法師靈魂彈傷害 +${pct(b.per)}` },
    soulVolley: { school: 'mage', name: '靈魂連射', max: 2, per: 1, desc: b => `法師每次多射 ${b.per} 顆` },
    shadowStep: { school: 'mage', name: '幽影步', max: 3, per: 0.12, desc: b => `法師移速 +${pct(b.per)}` },
    // 新星流派：新星卡本身只是一圈傷害，其他效果各是一張卡（拿到新星卡才出現），每張第 1 級學會、再拿變強。
    // 大軍越被磨光，地上骨頭越多，屍爆這一派就越能翻盤
    // 新星只靠這張長（不跟著波數長），同魂彈
    novaPower: { school: 'nova', name: '新星強化', compound: true, max: 8, per: 0.6, cdPer: 0.15, desc: b => `新星傷害 +${pct(b.per)}、冷卻 -${pct(b.cdPer)}` },
    // 屍爆、狂潮的第一層是學會、第二層起才加強：暫停選單的加總要扣掉第一層（照 blessTotalDesc 的 per × 層數會多算一層）
    corpseBlast: { school: 'nova', icon: 'corpseBlast', name: '屍爆', compound: true, max: 3, per: 0.4, desc: b => bl('corpseBlast') ? `骸骨爆炸傷害 +${pct(b.per)}` : '陣亡的兵留下骸骨，新星把它們一起引爆',
        totalDesc: () => bl('corpseBlast') > 1 ? `新星引爆骸骨，傷害 +${pct((1 + BLESSINGS.corpseBlast.per) ** (bl('corpseBlast') - 1) - 1)}` : '新星引爆陣亡的兵留下的骸骨' },
    novaFrenzy: { school: 'nova', icon: 'frenzyTime', name: '狂潮', max: 3, per: 1.5, desc: b => bl('novaFrenzy') ? `大軍狂暴多 ${b.per} 秒` : `新星讓大軍狂暴 ${CONFIG.nova.frenzyDuration} 秒`,
        totalDesc: () => `新星讓大軍狂暴 ${CONFIG.nova.frenzyDuration + BLESSINGS.novaFrenzy.per * (bl('novaFrenzy') - 1)} 秒` },
    novaPush: { school: 'nova', name: '震波', max: 3, per: 0.4, desc: b => bl('novaPush') ? `暈住的時間多 ${b.per} 秒` : `新星把怪震飛，並暈住 ${b.per} 秒` },
    soulHarvest: { school: 'soul', name: '經驗收割', max: 4, per: 0.25, desc: b => `經驗 +${pct(b.per)}` },
    magnet: { school: 'soul', name: '牽引', max: 2, per: 0.6, desc: b => `拾取範圍 +${pct(b.per)}` },
    // needsSummon：要有召喚卡的職業才有用（武僧三張都是修練，抽到等於空卡），見 classCanSummon
    // ---- 傳說：只在打完首領波的三選一（固定一張）與寶棺轉到「傳說」時出現，每種一局只能拿一次；改變打法，不只是加數字 ----
    boneBurst: { school: 'skel', name: '骸骨爆裂', legendary: true, max: 1, per: 3, desc: () => '骷髏陣亡時炸傷周圍的怪' },
    giantBones: { school: 'skel', name: '巨骨', legendary: true, max: 1, per: 8, desc: b => `每 ${b.per} 隻骷髏出一隻巨人` },
    ricochet: { school: 'eye', name: '跳彈魔眼', legendary: true, max: 1, per: 2, desc: b => `眼魔的彈多彈射 ${b.per} 次` },
    soulfire: { school: 'mage', name: '魂火', legendary: true, max: 1, per: 0.6, desc: () => '法師的靈魂彈命中時爆炸' },
    blackHole: { school: 'nova', name: '黑洞新星', legendary: true, max: 1, per: BLACK_HOLE_REACH, desc: () => '新星炸開前，先把周圍的怪吸到你身邊' },
    eliteHunter: { school: 'nova', name: '精英獵手', legendary: true, max: 1, per: 1, desc: () => '擊殺精英怪時新星冷卻歸零' },
    // 怨靈附身：怨靈的死變成換來一個打手，怨靈流派從「爆一下」變成「搶一隻怪過來」
    possession: { school: 'wraith', name: '怨靈附身', legendary: true, max: 1, per: POSSESS_TIME, desc: b => `怨靈爆炸時附身身邊最強的一隻怪，牠替你打 ${b.per} 秒（首領不會）` },
    // ---- 雙流派傳說（兩個流派都到 3 層才出現）----
    ghostfireBones: { school: DUO_SCHOOL, duo: ['skel', 'wraith'], name: '冥火骨兵', legendary: true, max: 1, per: GHOSTFIRE_SHARE, desc: () => '怨靈光環裡的骷髏，每一擊都炸出冥火' },
    soulGaze: { school: DUO_SCHOOL, duo: ['eye', 'mage'], name: '靈視', legendary: true, max: 1, per: SOUL_GAZE_CHANCE, desc: b => `眼魔每次射擊有 ${pct(b.per)} 機率多射出一發法師的魂彈` },
    wailingNova: { school: DUO_SCHOOL, duo: ['wraith', 'nova'], name: '哀魂新星', legendary: true, max: 1, per: WAILING_NOVA_SHARE, desc: b => `放新星時，每隻怨靈也炸一圈（${pct(b.per)} 傷害）` },
    soulSiphon: { school: 'mage', name: '吸魂之軀', legendary: true, max: 1, per: 1, desc: b => `每撿一顆經驗，法師回 ${b.per} 血` },
    levelRally: { school: 'soul', name: '魂之號召', legendary: true, needsSummon: true, max: 1, per: 1, desc: () => '每升一級，所有兵種當場補滿' },
    soulShock: { school: 'soul', name: '魂震', legendary: true, max: 1, per: 1, desc: () => `每撿 ${SOUL_SHOCK_EVERY} 顆經驗，身邊炸一圈靈魂衝擊，削掉怪 ${pct(SOUL_SHOCK_HP)} 血（首領 ${pct(SOUL_SHOCK_BOSS_HP)}）` },
};
// 卡片、暫停選單、飄字的圖示：有寫 icon 的用它，其他就是祝福自己的 id
export function blessIcon(id) { return BLESSINGS[id].icon || id; }

// ---------- 流派與稀有祝福：每個流派一張稀有祝福，三選一時偶爾出現 ----------
// 稀有、傳說都要是「玩法變了」：一張只講一件事、看得到；不是加數字，也不是把一般祝福或別張卡的效果拼在一起
// 專精一條路要有爆發點，不然 27 張各加一點數字，選哪張都差不多。爆發點做成「低機率出現的稀有卡」而不是「疊到幾層自動觸發」：
// 不用另外學一套計數規則，而且稀有卡常常不是自己在走的流派 —— 拿了就想把靈魂多花在那個兵種上，跟配兵直接連在一起
// 稀有祝福與傳說的實際數值（SCHOOLS、BLESSINGS 的說明文字跟著這裡寫）。
// 稀有、傳說都要是「玩法變了」：一張卡只講一件事，不拿一般祝福的數字或別張卡拼起來（見 SCHOOLS 上面的說明）
// 斬首（骷髏）：砍到血量剩這個比例以下的怪直接倒下
export const SKEL_EXECUTE_HP = 0.2;
// 魂彈分裂（法師）：分裂幾顆、每顆幾成傷害、找多遠內的怪
export const RES_SOUL_SPLIT = 3, RES_SOUL_SPLIT_SHARE = 0.5, RES_SOUL_SPLIT_RANGE = 140;
// 冥鏈（怨靈）：每隻怨靈連到最近的那隻（太遠不連）；鏈上的怪每秒吃怨靈爆炸傷害的幾成，每 WRAITH_CHAIN_TICK 秒結算一次
export const WRAITH_CHAIN_RANGE = 260, WRAITH_CHAIN_DPS = 0.6, WRAITH_CHAIN_TICK = 0.25, WRAITH_CHAIN_HALF_WIDTH = 8;
// 魂震（經驗的傳說）：每撿幾顆經驗炸一次、多大、削掉怪最大血量的幾成（首領只削這麼多）。
// 用血量比例不用固定傷害：經驗流派每個職業都拿得到，各職業的傷害數字差很多
export const SOUL_SHOCK_EVERY = 30, SOUL_SHOCK_RADIUS = 110, SOUL_SHOCK_HP = 0.25, SOUL_SHOCK_BOSS_HP = 0.03;
// 眼魔的稀有祝福「死光」：每攻擊 EYE_RAY_EVERY 次多射一道直線光束，線上的怪每隻吃 EYE_RAY_DAMAGE 倍攻擊（見 fireDeathRay）。
// 眼魔流派已經有「多射一發」「彈射」「炸開」，貫穿一整條線是另一種形狀，不是把那幾張再拼一次
export const EYE_RAY_EVERY = 3, EYE_RAY_DAMAGE = 3, EYE_RAY_LENGTH = 320, EYE_RAY_HALF_WIDTH = 10;
export const SCHOOLS = {
    skel: { name: '骷髏', img: 'skeleton_warrior.webp', color: '#ECEFF1', rareFx: [{ name: '斬首', desc: `骷髏砍到血量剩 ${pct(SKEL_EXECUTE_HP)} 以下的怪直接砍倒（首領不會）` }] },
    eye: { name: '眼魔', img: 'eye_monster.webp', color: '#FFD54F', rareFx: [{ name: '死光', desc: `眼魔每攻擊 ${EYE_RAY_EVERY} 次多射一道死光，貫穿整條線上的怪` }] },
    wraith: { name: '怨靈', img: 'wraith.webp', color: '#80CBC4', rareFx: [{ name: '冥鏈', desc: '相鄰的怨靈之間連起冥鏈，碰到的怪持續受傷' }] },
    mage: { name: '法師', img: 'player.webp', color: '#80DEEA', rareFx: [{ name: '魂彈分裂', desc: `魂彈命中時分裂出 ${RES_SOUL_SPLIT} 顆小魂彈，射向附近的怪` }] },
    nova: { name: '新星', icon: 'burst', color: '#CE93D8', rareFx: [{ name: '餘震', desc: '新星放完 1 秒後，原地再炸一次（一半傷害）' }] },
    soul: { name: '經驗', icon: 'soulSchool', color: '#B2EBF2', rareFx: [{ name: '魂潮', desc: '每一波打完，地上的經驗全部飛到你身上' }] },
};
// 餘震：新星放完幾秒後再炸、傷害是新星的幾成
export const RES_AFTERSHOCK_DELAY = 1, RES_AFTERSHOCK_SHARE = 0.5;
export function schoolPoints(school) {
    if (school === ARMY_SCHOOL || school === DUO_SCHOOL || school === UNIT_SCHOOL) return 0;
    let n = 0;
    for (const id in BLESSINGS) if (BLESSINGS[id].school === school) n += bl(id);
    return n;
}
// rareLv(流派)：那個流派的稀有祝福效果開到第幾段（SCHOOLS[流派].rareFx 的兩段；只有一個效果的流派只看 >= 1）。拿到稀有卡就兩段全開（效果程式裡寫的是 rareLv(s) >= 1、>= 2）。
// 熱路徑（每隻召喚物算數值、每發飛彈）直接查快取，祝福變動時才重算
export const RARE_TIERS = 2;
function rareId(school) { return `rare_${school}`; }
export function rareLv(school) { return gameState.rareTiers[school] || 0; }
export function refreshRareTiers() {
    const r = {};
    for (const s in SCHOOLS) r[s] = bl(rareId(s)) > 0 ? RARE_TIERS : 0;
    gameState.rareTiers = r;
}
// 各職業的流派都登記完才建得出來（init 一開始呼叫）。圖示借那個流派在成就裡的圖：畫的就是這個效果
// ---------- 經驗與升級：撿到的靈魂就是經驗值，集滿升一級、跳一次三選一 ----------
// 升下一級要 XP_SCALE × 等級^XP_POW：開局幾秒就第一次升級（馬上選到第一張卡），之後大約一波一級，第 50 波約 55 級。
// 次方要夠陡：兵越強殺越快、靈魂越多，平緩的曲線會越滾越快（實測 1.55 次方時一局收入 4～20 萬，升到一百多級、兵種 Lv60）
const XP_SCALE = 3.2, XP_POW = 1.8, XP_MIN = 3;
export function xpToNext(level) { return Math.max(XP_MIN, Math.round(XP_SCALE * level ** XP_POW)); }
// 兵種（召喚物與修練類技能）的等級跟著主角走：主角每升 1 級，兵種升 UNIT_LEVEL_PER_HERO 級。
// 不再另外花錢升級，玩家只管選卡；等級只讓數值變強，新能力一律靠祝福（不會升到某一級自己冒出來）
const UNIT_LEVEL_PER_HERO = 0.4;
export function gainXp(amount) {
    if (!gameState.player || gameState.gameOver) return;
    gameState.xp += amount;
    while (gameState.xp >= xpToNext(gameState.heroLevel)) {
        gameState.xp -= xpToNext(gameState.heroLevel);
        gameState.heroLevel++;
        onHeroLevelUp();
    }
}
function onHeroLevelUp() {
    syncUnitLevels();
    if (bl('levelRally')) rallyArmy();
    const p = gameState.player;
    spawnFloatText(p.pos.x, p.pos.y - 34, `Lv ${gameState.heroLevel}`, '#FFD54F', 18, 1.2);
    spawnParticles(p.pos.x, p.pos.y, '#FFD54F', 18, 110, 0.6, 3);
    Sfx.play('upgrade');
    if (gameState.pendingDraft) { gameState.extraDrafts++; return; }
    queueDraft(false);
    if (gameState.pendingDraft && !gameState.draftOpen && !gameState.victoryOpen) openDraft();
}
export function syncUnitLevels() {
    const c = classDef();
    if (c.cardGrowth) return;
    const want = Math.floor((gameState.heroLevel - 1) * (c.unitLevelPerHero ?? UNIT_LEVEL_PER_HERO) * (c.unitLevelMult ? c.unitLevelMult() : 1));
    while (gameState.autoUnitLevels < want) {
        for (const t of classDef().cards) levelUpUnit(t);
        gameState.autoUnitLevels++;
    }
}

// ---------- 召喚卡：選一次就自動生產，之後每多一張，隻數上限變大、補得更快 ----------
// 兵陣亡了會自己補回來：玩家不用盯著補兵，專心走位與選卡。一定要有上限：只有「每幾秒生一隻」的話，疊到後期兵無限多、畫面卡、怪也追不上。
// 各兵種的數字寫在 UNIT_TYPES 的 card（沒寫照 SUMMON_CARD_DEFAULT）：cap 第一張的上限、capPer 之後每張多幾隻、every 第一張每幾秒補一隻
export const UNIT_SCHOOL = 'unit';
const SUMMON_CARD_DEFAULT = { cap: 3, capPer: 2, every: 4 };
const SUMMON_EVERY_STACK = 0.88;   // 每多一張，補兵間隔乘這個
const SUMMON_CARD_MAX = 8;
// 召喚卡在三選一裡比一般祝福常出現：兵是戰力的底，一局前段要湊得到
export const UNIT_CARD_WEIGHT = 2.5;
export function unitCardId(type) { return `unit_${type}`; }
// 兵種疊了幾層：成長全看卡片的職業（cardGrowth）沒有召喚卡，那種兵流派的卡每拿一張就是一層（第一張就學會那種兵）；
// 其他職業是召喚卡的張數
export function unitStacks(type) {
    return classDef().cardGrowth ? schoolPoints(UNIT_TYPES[type].school) : bl(unitCardId(type));
}
// 這個流派帶的兵（骷髏流派 → 骷髏）；修練類與不帶兵的流派是 null
export function unitOfSchool(s) {
    return classDef().cards.find(t => UNIT_TYPES[t].school === s && !UNIT_TYPES[t].upgradeOnly) || null;
}
function summonCardDef(type) { return { ...SUMMON_CARD_DEFAULT, ...(UNIT_TYPES[type].card || {}) }; }
export function summonCap(type, n) {
    const d = summonCardDef(type), c = d.cap + d.capPer * (n - 1), mod = UNIT_TYPES[type].capMod;
    return mod ? mod(c) : c;
}
// 成長全看卡片的職業一個流派會疊到十幾層（召喚卡最多 8 張），補兵間隔每層縮得少一點
const SCHOOL_EVERY_STACK = 0.95;
export function summonEvery(type, n) { return summonCardDef(type).every * (classDef().cardGrowth ? SCHOOL_EVERY_STACK : SUMMON_EVERY_STACK) ** (n - 1) * (1 - classMeta('summonRefill')); }
// 成長全看卡片的職業（cardGrowth）：那種兵流派的卡第二張起，每多一張，那種兵的攻擊、血量再乘 1 + SUMMON_STAT_STEP（寫在卡上）
const SUMMON_STAT_STEP = 0.2;
export function unitCardMult(type) {
    const n = unitStacks(type);
    return classDef().cardGrowth && n > 1 ? (1 + SUMMON_STAT_STEP) ** (n - 1) : 1;
}
// 流派卡順便帶的兵，寫在卡片說明的第二行：還沒學就是「學會」，學過了就是多幾隻、強多少
export function unitGainText(id) {
    if (!classDef().cardGrowth) return '';
    const type = unitOfSchool(BLESSINGS[id].school);
    if (!type) return '';
    const U = UNIT_TYPES[type], n = unitStacks(type);
    if (n === 0) return `學會${U.name}，最多 ${summonCap(type, 1)} 隻`;
    const what = U.cfg().baseAttack > 0 ? '攻擊血量' : '爆炸血量';
    return `${U.name} ${summonCap(type, n)}→${summonCap(type, n + 1)} 隻、${what} +${pct(SUMMON_STAT_STEP)}`;
}
const oneDecimal = x => Math.round(x * 10) / 10;
function summonCardDesc(type) {
    const n = bl(unitCardId(type)), next = Math.min(n + 1, SUMMON_CARD_MAX), every = oneDecimal(summonEvery(type, next));
    if (n === 0) return `每 ${every} 秒補 1 隻，最多 ${summonCap(type, 1)} 隻`;
    const more = `最多 ${summonCap(type, n)} → ${summonCap(type, next)} 隻，每 ${every} 秒補 1 隻`;
    if (!classDef().cardGrowth) return more;
    // 怨靈不打人，變強的是陣亡時的爆炸
    const what = UNIT_TYPES[type].cfg().baseAttack > 0 ? '攻擊、血量' : '爆炸、血量';
    return `${more}<br>${what} +${pct(SUMMON_STAT_STEP)}`;
}
// ---------- 大招卡：每個職業的大招是一張祝福卡，抽到之後冷卻好、身邊有怪就自己放（見 tryAutoUltimate） ----------
// 沒有按鈕：玩家只專心走位與選卡
export const ULT_SCHOOL = 'ult';
export const ULT_CARD_WEIGHT = 2;
function ultCardId(cls = runClass()) { return `ult_${cls}`; }
export function hasUlt() { return bl(ultCardId()) > 0; }
// 大招的 hint 寫成「名字：效果」，卡片和職業介紹只要冒號後面那段
export function ultEffectText(U) { return U.hint.includes('：') ? U.hint.slice(U.hint.indexOf('：') + 1) : U.hint; }
export function buildUltBlessings() {
    for (const [cid, c] of Object.entries(CLASSES)) {
        const id = ultCardId(cid);
        if (!c.ultimate || BLESSINGS[id]) continue;
        BLESSINGS[id] = { school: ULT_SCHOOL, ultCard: cid, icon: c.ultimate.icon, name: c.ultimate.name, max: 1, desc: () => `自動施放：${ultEffectText(c.ultimate)}` };
    }
}
// 各職業的兵種都登記完才建得出來（init 一開始呼叫）。修練類（武僧的拳、精靈的箭術…）沒有卡：等級跟著主角自己長
export function buildSummonBlessings() {
    for (const c of Object.values(CLASSES)) for (const type of c.cards) {
        const U = UNIT_TYPES[type], id = unitCardId(type);
        if (U.upgradeOnly || BLESSINGS[id]) continue;
        BLESSINGS[id] = { school: UNIT_SCHOOL, unitCard: type, icon: `${IMG_ICON}${U.img}`, name: U.name, max: SUMMON_CARD_MAX, desc: () => summonCardDesc(type) };
    }
}
export function updateSummonProduction(dt) {
    for (const type of classDef().cards) {
        const n = unitStacks(type);
        if (!n || UNIT_TYPES[type].upgradeOnly) continue;
        const every = summonEvery(type, n);
        const t = (gameState.summonTimers[type] || 0) + dt;
        // 滿了就停在「隨時可以補」：有兵陣亡下一格就補上
        if (t < every || gameState.units[type].count >= summonCap(type, n) || summonBlocked(type)) { gameState.summonTimers[type] = Math.min(t, every); continue; }
        gameState.summonTimers[type] = 0;
        spawnUnit(type);
    }
}

export function buildRareBlessings() {
    for (const [cid, c] of Object.entries(CLASSES)) for (const s of c.schools) {
        const id = rareId(s);
        if (BLESSINGS[id]) continue;
        const S = SCHOOLS[s];
        ICON_SVGS[id] = ACHV_ICON_SVGS[`${cid}_res_${s}`] || ACHV_ICON_SVGS[`res_${s}`];
        BLESSINGS[id] = { school: s, rare: true, name: S.rareFx[S.rareFx.length - 1].name, max: 1, desc: () => S.rareFx.map(r => r.desc).join('<br>') };
    }
}
// 傳說的細部數值（說明文字只講會影響選擇的那一個數）
export const GIANT_STAT_MULT = 3;
export const GIANT_SCALE_MULT = 1.6;
// 一般波次的三選一也有這個機率出一張傳說（首領波則是保證一張）
export const BONE_BURST_RADIUS = 40;


export function bl(id) { return (gameState.blessings && gameState.blessings[id]) || 0; }
// compound：每一層乘上去（+35% 疊五層是 ×4.5，不是 +175%）。成長全靠卡片的職業，練滿一條路要跟得上怪物的指數成長
export function blessVal(id) { return compoundTotal(BLESSINGS[id], bl(id)); }
export function compoundTotal(B, lv) { return B.compound ? (1 + B.per) ** lv - 1 : B.per * lv; }

// ---------- 永久強化（跨局保留）：每局結束依撐過的波數與擊敗的首領拿靈魂結晶 ----------
export const META_KEY = 'undeadFrenzy_meta';
// 局外成長的目標：沒買任何強化打不過亡靈王，
// 一局一局買上去會明顯變強，大約買到一半以上才通關。怪物的基本強度（MONSTER_BASE_*）跟這張表是一起調的：
// 沒強化時被怪物壓過，戰鬥類全滿時比怪物強。數值類每一項全滿約 +30%～+80%，七個職業都吃得到；
// 再穿插幾個一次買斷、改變玩法的（復活、多一張祝福、開局祝福），體感變強主要靠這幾個。
// 價格：第 n 級是 costBase × n，第一級一局就買得起
// total(m, lv)：買了 lv 級時合計的效果，強化畫面寫「目前 …」
export const META_UPGRADES = {
    might: { icon: 'might', name: '全軍傷害', group: 'power', max: 8, per: 0.1, costBase: 40, desc: m => `全軍傷害 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    mageHp: { icon: 'heart', name: '主角血量', group: 'power', max: 6, per: 0.1, costBase: 30, desc: m => `主角血量 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    // 移速跟其他倖存者遊戲一樣給得很少（寶可夢倖存者全滿 +12%、吸血鬼倖存者 +10%）：閃招是這個遊戲的核心，
    // 給多了首領的預警圈、蝙蝠都追不上，閃避就沒有意思。首領前搖照「最慢的主角、沒有加成」算，這裡加的只是餘裕
    moveSpeed: { icon: 'swift', name: '移動速度', group: 'power', max: 5, per: 0.02, costBase: 35, desc: m => `主角移速 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    ultMastery: { icon: 'ultMastery', name: '大招冷卻', group: 'power', max: 5, per: 0.06, costBase: 40, desc: m => `大招冷卻 -${pct(m.per)}`, total: (m, lv) => `-${pct(m.per * lv)}` },
    soulAffinity: { icon: 'soulAffinity', name: '經驗加成', group: 'power', max: 5, per: 0.08, costBase: 40, desc: m => `經驗 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    // 經驗不會自動收回，拾取範圍直接決定一局撿得到多少（同吸血鬼倖存者的「磁鐵」）
    pickupRange: { icon: 'magnet', name: '拾取範圍', group: 'power', max: 5, per: 0.12, costBase: 25, desc: m => `拾取範圍 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
    revive: { icon: 'revive', name: '倒下復活', group: 'tools', max: 1, per: 1, costBase: 500, desc: () => '每局倒下一次時復活，血量回一半' },
    freeReroll: { icon: 'reroll', name: '重抽次數', group: 'tools', max: 3, per: 1, costBase: 80, desc: m => `每局重抽次數 +${m.per}`, total: (m, lv) => `+${lv}` },
    // 改變「怎麼選」的解鎖，不只是加數字：放逐讓一局更容易成型、多一張讓每次都有得挑。
    // 放逐在局外選好（強化畫面的職業分頁），戰鬥中的三選一就不用再多一顆按鈕、多想一件事
    banish: { icon: 'banish', name: '放逐格', group: 'tools', max: 3, per: 1, costBase: 60, desc: m => `多放逐 ${m.per} 張祝福，每局都不出現（到職業分頁選）`, total: (m, lv) => `${lv} 張` },
    extraChoice: { icon: 'extraChoice', name: '多一張卡', group: 'tools', max: 1, per: 1, costBase: 250, desc: () => '祝福多一張可選' },
    headStart: { icon: 'draft', name: '開局祝福', group: 'tools', max: 1, per: 1, costBase: 150, desc: () => '開局先選一次祝福' },
};
// 強化表換過兩次，舊存檔買過、新表沒有的都照當時的價錢退還結晶：
// v2 數值類改成百分比、加了傷害與復活（整張表重買）；v3「軍團體魄」移到各職業的專精（只退那一項）；
// v4、v5 拿掉職業專精裡加召喚上限的那幾項（數量只看召喚卡），v6 拿掉亡靈法師的開局骷髏與通用的開局經驗（見 REMOVED_*_UPGRADES）
const META_TABLE_VERSION = 6;
const META_V1_COST_BASE = { startSouls: 30, mageHp: 30, novaMastery: 40, boneMarrow: 50, soulAffinity: 50, freeReroll: 80, banish: 60, extraChoice: 250, headStart: 150 };
const META_V2_BONE_MARROW_COST = 35;
// 拿掉的職業專精：從哪一版起沒有、當時的 costBase
const REMOVED_CLASS_UPGRADES = [
    { since: 4, cls: 'warrior', id: 'troopCap', costBase: 40 },
    { since: 5, cls: 'druid', id: 'groveSize', costBase: 60 },
    // 開局就送骷髏：第一種兵改成自己挑之後，挑骷髏時送的被上限吃掉、挑別的又多一批沒選的兵
    { since: 6, cls: 'necro', id: 'vanguard', costBase: 40 },
];
// 拿掉的通用強化（v2 以後的表）
const REMOVED_GLOBAL_UPGRADES = [
    // 開局經驗：第一顆經驗球一撿就連升好幾級、連跳好幾次三選一；開局想先拿一張祝福的是「開局祝福」
    { since: 6, id: 'startSouls', costBase: 25 },
];
function migrateMetaTable(m) {
    let v = m.metaTable || 1, crystals = m.crystals || 0, upgrades = { ...(m.upgrades || {}) };
    const classUpgrades = { ...(m.classUpgrades || {}) };
    for (const r of REMOVED_CLASS_UPGRADES) {
        const lv = v < r.since && classUpgrades[r.cls] ? classUpgrades[r.cls][r.id] || 0 : 0;
        if (!lv) continue;
        crystals += r.costBase * lv * (lv + 1) / 2;
        classUpgrades[r.cls] = { ...classUpgrades[r.cls] };
        delete classUpgrades[r.cls][r.id];
    }
    if (v < 2) {
        for (const [id, lv] of Object.entries(upgrades)) crystals += (META_V1_COST_BASE[id] || 0) * lv * (lv + 1) / 2;
        upgrades = {};
        v = 2;
    }
    if (v < 3) {
        const lv = upgrades.boneMarrow || 0;
        crystals += META_V2_BONE_MARROW_COST * lv * (lv + 1) / 2;
        delete upgrades.boneMarrow;
    }
    for (const r of REMOVED_GLOBAL_UPGRADES) {
        const lv = v < r.since ? upgrades[r.id] || 0 : 0;
        if (!lv) continue;
        crystals += r.costBase * lv * (lv + 1) / 2;
        delete upgrades[r.id];
    }
    return { ...m, crystals, upgrades, classUpgrades, metaTable: META_TABLE_VERSION };
}
// 怪物的基本強度（見 META_UPGRADES 的說明）。量過的曲線（機器人、沒強化）：前 30 波幾乎沒有壓力、首領波不比旁邊的波難，
// 難度全擠在 35 波以後（波數成長 expGrowth 是指數），所以前半局很空、後面一口氣斷崖。
// 改成從前幾波就慢慢加（MONSTER_ATK_RAMP、MONSTER_HP_RAMP），同時把 expGrowth 調小：前中期有壓力、後期一樣難但不再斷崖。
// 整局一律加的話前期就被壓垮（死靈法師第 9 波就倒），只加後期的話斷崖更陡，兩種都試過。
// 詛咒的倍率另外疊在上面
// 攻擊與血量分開加：攻擊早點加（玩家第三到五分鐘就該第一次掉到半血，才有挑戰），血量晚點加、拉長
// （血量一口氣加滿的話，加滿那幾波死亡率從 0 跳到四成，是斷崖；而且血量灌太多只會拖棚）。
// 從第 1 波就加的話，沒有大軍的職業（武僧）傷害一路累積、第 10 波首領就倒
// 血量 ×2.8 時後期常常卡住打不完（整支軍隊沒了打不動），所以血量少一點、攻擊多一點：危險但不拖棚
// 加滿的波數決定新手倒在哪：加滿在第 20／30 波時，亂挑祝福、沒強化的機器人多半撐到第 30～40 波，
// 比其他倖存者遊戲的新手（一局一半左右，約第 22～27 波）晚太多，失敗一局要花十幾分鐘，循環太慢
// 加滿在第 15／25 波、攻擊 ×2.4 時又太早太硬（會挑祝福的機器人沒強化 0/7 通關、有人第 9 波就倒）；
// 第 18／28 波、×2.3／×2.1 時亂挑祝福也有 4/14 通關。取兩者中間，再細的差距已經小於機器人一局一局的雜訊
export const MONSTER_ATK_RAMP = { from: 3, full: 16, mult: 2.35 };
export const MONSTER_HP_RAMP = { from: 5, full: 26, mult: 2.25 };
// 首領要是每 10 波那一輪的高峰：量過的首領波反而比旁邊的波輕鬆（大軍幾秒就把首領磨掉）。
// 照第幾隻首領加：第一隻只加一點（第一局要打得過它），越後面加越多
export const BOSS_HP_PER_TIER = 0.25;
export const BOSS_ATK_PER_TIER = 0.1;
// 職業的 monsterPressure 乘在加成幅度上：同一套加成下，主角能長到兩千血的職業（武僧、戰士）沒強化照樣通關，
// 靠大軍的死靈法師卻在中期整支軍隊被磨光，同一條曲線對不同職業差太多。用機器人（會挑同流派的祝福）一個職業一個職業量出來
// 回傳這一波怪物的倍率（1 = 不加）
export function monsterRamp(wave, ramp) {
    const t = Math.min(1, Math.max(0, (wave - ramp.from) / (ramp.full - ramp.from)));
    return 1 + (ramp.mult - 1) * t * (classDef().monsterPressure || 1);
}
// 倒下復活：復活時血量回幾成、身邊的怪推多遠、之後幾秒不會受傷
export const REVIVE_HP = 0.5;
export const REVIVE_PUSH_RADIUS = 160;
export const REVIVE_PUSH_DIST = 140;
export const REVIVE_SHIELD_SECONDS = 2.5;
// 前幾局就要買得起有感的強化（第一局倒在二十幾波大約拿 100 多），不要農很久才有戰力
export const CRYSTALS_PER_WAVE = 4;
export const CRYSTALS_PER_BOSS = 15;
function defaultMeta() {
    return { crystals: 0, upgrades: {}, classUpgrades: {}, metaTable: META_TABLE_VERSION, relicSeen: {}, achv: {}, stats: defaultStats(), bestClear: {}, leaderboard: [], lbName: '', tutorialDone: false, wins: 0, curseUnlocked: 0, curseSelected: 0, bgmVolume: CONFIG.audio.initialVolume, sfxVolume: CONFIG.audio.initialSfxVolume, powerSaver: false, reduceShake: false, banned: {} };
}
export function loadMeta() {
    try {
        const saved = JSON.parse(SaveStore.get(META_KEY));
        const m = saved && migrateMetaTable(saved);
        if (m) return { ...defaultMeta(), ...m, upgrades: { ...(m.upgrades || {}) }, classUpgrades: { ...(m.classUpgrades || {}) }, stats: { ...defaultStats(), ...(m.stats || {}) }, leaderboard: m.leaderboard ? migrateLbNames(m.leaderboard) : seedLeaderboard(m.bestClear) };
    } catch (e) { }
    return defaultMeta();
}
export function saveMeta() {
    try { SaveStore.set(META_KEY, JSON.stringify(meta)); } catch (e) { }
}
// 存檔庫是非同步開的，開場（boot）讀完才把存的內容填進來
Object.assign(meta, defaultMeta());
export function metaLv(id) { return meta.upgrades[id] || 0; }
export function metaVal(id) { return META_UPGRADES[id].per * metaLv(id); }

// ---------- 職業專精：每個職業自己的永久強化，等級各職業分開記，結晶跟通用強化共用 ----------
// 同類遊戲（靈石倖存者）也是「共用天賦＋每個角色一小塊專屬」：強化的是那個職業自己的特色，
// 而且換職業不用從頭存結晶。比通用強化便宜，練一個新職業的門檻低。
// 各職業在 CLASSES[id].metaUpgrades 登記（格式同 META_UPGRADES），職業的程式用 classMeta(id) 讀「這一局職業」那一項的效果
// 「召喚物血量」是同一個概念，有召喚物的職業共用這一份（名字、圖示都一樣）
export const META_SUMMON_HP = { icon: 'boneMarrow', name: '召喚物血量', max: 5, per: 0.1, costBase: 25, desc: m => `召喚物血量 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` };
export function upgradeDefs(scope) { return scope === META_GLOBAL ? META_UPGRADES : (CLASSES[scope].metaUpgrades || {}); }
export function upgradeLevels(scope) {
    if (scope === META_GLOBAL) return meta.upgrades;
    return meta.classUpgrades[scope] || (meta.classUpgrades[scope] = {});
}
export function upgradeLv(scope, id) { return upgradeLevels(scope)[id] || 0; }
export function upgradeCost(scope, id) { return upgradeDefs(scope)[id].costBase * (upgradeLv(scope, id) + 1); }
export function upgradeSpent(scope, id) { const lv = upgradeLv(scope, id); return upgradeDefs(scope)[id].costBase * lv * (lv + 1) / 2; }
export function metaScopes() { return [META_GLOBAL, ...Object.keys(CLASSES)]; }
export function classMeta(id) {
    const d = upgradeDefs(runClass())[id];
    return d ? d.per * upgradeLv(runClass(), id) : 0;
}

// ---------- 成就：第一次達成就給結晶（跨局保留） ----------
// 每一類成就都有「近的」與「遠的」目標，每一局都至少有幾個摸得到。
// 條件都看目前狀態或跨局統計（meta.stats），不需要每格算；圖示見 achievement-icons.js（圖鑑那一類直接用那隻怪的立繪）。
// 清單裡會用到稍後才宣告的 CURSES，所以第一次用到時才建（achievements()）
const ACHV_CATEGORIES = [
    { id: 'journey', name: '征途' }, { id: 'endless', name: '無盡' }, { id: 'curse', name: '詛咒' }, { id: 'boss', name: '首領' },
    { id: 'bestiary', name: '圖鑑' }, { id: 'army', name: '大軍' }, { id: 'rare', name: '稀有' }, { id: 'legend', name: '傳說' },
    { id: 'relic', name: '遺跡' },
    { id: 'career', name: '生涯' }, { id: 'challenge', name: '挑戰' }, { id: 'class', name: '職業' }, { id: 'legacy', name: '傳承' },
];
const ACHV_JOURNEY = [[5, 'wave5', '破曉', 10], [10, 'wave10', '初陣', 15], [15, 'wave15', '老兵', 20], [20, 'wave20', '百戰', 25], [25, 'wave25', '過半', 30],
    [30, 'wave30', '屍山', 35], [35, 'wave35', '血海', 40], [40, 'wave40', '龍門', 45], [45, 'wave45', '最後的長夜', 50]];
// 通關時間：自動遊玩（一路搶開戰、不停下來）約 25 分鐘，真人多半更久
const ACHV_SPEED = [[28, 'speed28', '急行軍', 40], [24, 'speed24', '閃擊戰', 80], [20, 'speed20', '神速', 150]];
const ACHV_ENDLESS = [[55, 'endless55', '無盡伊始', 60], [60, 'endless', '無盡深淵', 80], [70, 'endless70', '深淵凝視', 100], [80, 'endless80', '虛空行者', 140], [100, 'endless100', '永恆', 250]];
// 詛咒幾級以上通關：沿用舊的 id（curseMid = 4 級、curseMax = 全開），其他級補上
const ACHV_CURSE_IDS = ['curse1', 'curse2', 'curse3', 'curseMid', 'curse5', 'curse6', 'curse7', 'curseMax'];
const ACHV_CURSE_NAMES = ['初嚐詛咒', '雙重枷鎖', '三重苦難', '受詛者', '五毒俱全', '六道輪迴', '七宗罪', '萬咒之王'];
const ACHV_BOSSES = [['ColossusBoss', 'boss'], ['PlagueBoss', 'plagueBoss'], ['HunterBoss', 'hunterBoss'], ['DragonBoss', 'dragonBoss'], ['LichBoss', 'lichBoss']];
// 圖鑑：各種怪累計打倒幾隻。自動遊玩打完一整局（50 波）每種大約打倒：血狼 2600、赤鷲 740、血牙野豬 300、腐屍 400、史萊姆 3150、
// 蝙蝠 1900、投手 200、石像鬼 250、巫醫 180、盾衛 180、屍蟲 100、祭司 85、竊賊 3。
// 門檻約是三局的量：一局拿不完、玩幾局會陸續解開
const ACHV_BESTIARY = [
    ['BasicMelee', 'basicMeleeMonster', 8000], ['FastMelee', 'fastMeleeMonster', 2000], ['ArmoredMelee', 'armoredMeleeMonster', 1000],
    ['Bloater', 'bloaterMonster', 1200], ['Slime', 'slime', 10000], ['Bat', 'bat', 6000], ['Assassin', 'assassin', 500], ['Spitter', 'spitter', 600],
    ['BloodEye', 'bloodEye', 1500], ['Gargoyle', 'gargoyle', 800], ['SoulDevourer', 'soulDevourer', 700], ['WitchDoctor', 'witchDoctor', 500],
    ['ShieldGuard', 'shieldGuard', 500], ['CorpseWorm', 'corpseWorm', 300], ['GravePriest', 'gravePriest', 250], ['Tombstone', 'tombstone', 100], ['Thief', 'thief', 15],
];
// 召喚費用隨數量變貴（SUMMON_COST_STEP）之後，自動遊玩一局的大軍最多 150～480 隻
const ACHV_ARMY = [[50, 'army50', '一支軍隊', 10], [150, 'army150', '浩浩蕩蕩', 30], [300, 'army300', '千軍萬馬', 50], [450, 'army450', '萬軍壓境', 80], [600, 'army600', '遮天蔽日', 150]];
const ACHV_UNITS = ['SkeletonWarrior', 'EyeMonster', 'Wraith'];
// 那種兵流派的卡拿到幾張（骷髏流派全部約 18 張）
const ACHV_UNIT_CARDS = [3, 8, 15];
const ACHV_CAREER = [
    ['kills10k', '萬骨枯', '累計打倒 1 萬隻怪', 20, s => s.totalKills >= 1e4],
    ['kills100k', '十萬亡魂', '累計打倒 10 萬隻怪', 60, s => s.totalKills >= 1e5],
    ['kills1m', '百萬屠夫', '累計打倒 100 萬隻怪', 200, s => s.totalKills >= 1e6],
    ['summons1k', '統領', '累計召喚 1000 隻', 15, s => s.summons >= 1e3],
    ['summons10k', '萬軍之主', '累計召喚 1 萬隻', 50, s => s.summons >= 1e4],
    ['summons100k', '無盡之師', '累計召喚 10 萬隻', 150, s => s.summons >= 1e5],
    ['souls100k', '積少成多', '累計收集 10 萬經驗', 20, s => s.souls >= 1e5],
    ['souls1m', '經驗老到', '累計收集 100 萬經驗', 60, s => s.souls >= 1e6],
    ['souls10m', '吞天', '累計收集 1000 萬經驗', 200, s => s.souls >= 1e7],
    ['runs10', '常客', '玩 10 局', 20, s => s.runs >= 10],
    ['runs50', '不死之心', '玩 50 局', 60, s => s.runs >= 50],
    ['runs100', '輪迴百世', '玩 100 局', 150, s => s.runs >= 100],
    ['novas100', '新星信徒', '累計放 100 次新星', 20, s => s.novas >= 100],
    ['novas1000', '星爆千回', '累計放 1000 次新星', 80, s => s.novas >= 1000],
];
const ACHV_RELICS = [
    ['coffin1', '開棺', '打開第一座封印寶棺', 10, s => (s.relics.coffin || 0) >= 1],
    ['coffins', '盜墓者', '累計打開 10 座封印寶棺', 30, s => (s.relics.coffin || 0) >= 10],
    ['coffin50', '盜墓之王', '累計打開 50 座封印寶棺', 80, s => (s.relics.coffin || 0) >= 50],
    ['altar10', '戰鼓手', '累計敲響 10 座戰鼓祭壇', 25, s => (s.relics.altar || 0) >= 10],
    ['altar50', '戰神之鼓', '累計敲響 50 座戰鼓祭壇', 70, s => (s.relics.altar || 0) >= 50],
    ['spring10', '泉水常客', '累計喝乾 10 座靈泉', 30, s => (s.relics.spring || 0) >= 10],
    ['relics30', '巡禮者', '累計啟動 30 座戰場遺跡', 40, s => Object.values(s.relics).reduce((a, b) => a + b, 0) >= 30],
];
export const ACHV_SPEED_WAVE = 20, ACHV_SPEED_SECONDS = 10;
const ACHV_MASSACRE = 1000;
const ACHV_NOVA_BLAST = 50;
const ACHV_THIEVES = 5;
export const ACHV_LAST_STAND = 0.1;
const ACHV_STEADY = 0.5;
const ACHV_FLAWLESS_WAVE = 20;
// 首領戰有登場、護甲（每階至少 5 秒）、換階段，最快也要二十幾秒：「閃電戰」以 40 秒為準
export const ACHV_BLITZ_SECONDS = 40;
// 前兩隻首領自動遊玩都能無傷、20 秒內打倒：這兩個挑戰從這一波的首領起才算
export const ACHV_BOSS_CHALLENGE_WAVE = 30;
const ACHV_LEGENDS = 3;
const ACHV_BOSS_TOTAL = 25;
// 精英潮一波就是幾十隻精英，一局打完會超過一千隻
const ACHV_ELITES = [[500, 'elite500', '精英剋星', 30], [5000, 'elite5000', '王者殺手', 90]];

function defaultStats() {
    // picks：各職業每張祝福拿過幾次（放逐畫面用來找出自己從來不拿的卡）
    return { kills: {}, totalKills: 0, elites: 0, summons: 0, souls: 0, runs: 0, novas: 0, bosses: 0, relics: {}, legends: {}, picks: {} };
}
export function stats() { return meta.stats; }
// 這一局的紀錄（挑戰類成就用）：開新局時歸零，存檔一起存
export function emptyRunStats() {
    return { novas: 0, picks: 0, hits: 0, minHp: 1, waveKills: 0, maxWaveKills: 0, thieves: 0, novaBest: 0, relics: {}, flags: {} };
}
function runUnitsUsed() { return Object.keys(gameState.totalSummons).filter(k => gameState.totalSummons[k] > 0); }
function wonOnlyWith(type) { const u = runUnitsUsed(); return gameState.endless && u.length === 1 && u[0] === type; }
function countTaken(pred) { return Object.keys(gameState.blessings).filter(id => BLESSINGS[id] && pred(BLESSINGS[id]) && gameState.blessings[id] > 0).length; }

let ACHIEVEMENTS = null;
export function achievements() { return ACHIEVEMENTS || (ACHIEVEMENTS = buildAchievements()); }
function buildAchievements() {
    const L = [];
    const add = (cat, id, name, desc, reward, test, look, cls) => L.push({ cat, id, name, desc, reward, test, look, cls });
    const necro = () => runClass() === DEFAULT_CLASS;
    const S = stats;
    for (const [w, id, name, r] of ACHV_JOURNEY) add('journey', id, name, `撐過第 ${w} 波`, r, () => getSurvivedWaves() >= w);
    add('journey', 'win', '凱旋', '打倒墮落亡靈王', 60, () => gameState.endless);
    for (const [min, id, name, r] of ACHV_SPEED) add('journey', id, name, `${min} 分鐘內通關`, r, () => gameState.endless && gameState.run.clearTime > 0 && gameState.run.clearTime <= min * 60);
    for (const [w, id, name, r] of ACHV_ENDLESS) add('endless', id, name, `無盡模式撐到第 ${w} 波`, r, () => gameState.endless && getSurvivedWaves() >= w);
    ACHV_CURSE_IDS.forEach((id, i) => add('curse', id, ACHV_CURSE_NAMES[i], `詛咒 ${i + 1} 以上通關（${CURSES[i].name}）`, 40 + i * 25, () => gameState.endless && gameState.curse >= i + 1));
    for (const [cls, cfgKey] of ACHV_BOSSES) add('boss', `boss_${cls}`, `討伐${CONFIG[cfgKey].name}`, `打倒${CONFIG[cfgKey].name}`, cls === 'LichBoss' ? 60 : 20, () => !!gameState.bossKills[cls]);
    add('boss', 'bossNoHit', '毫髮無傷', `第 ${ACHV_BOSS_CHALLENGE_WAVE} 波以後的首領波，一下都沒被打中`, 50, () => !!gameState.run.flags.bossNoHit);
    add('boss', 'bossBlitz', '閃電戰', `第 ${ACHV_BOSS_CHALLENGE_WAVE} 波以後的首領，出場 ${ACHV_BLITZ_SECONDS} 秒內打倒`, 50, () => !!gameState.run.flags.bossBlitz);
    add('boss', 'bossTotal', '首領屠夫', `累計打倒 ${ACHV_BOSS_TOTAL} 隻首領`, 60, () => S().bosses >= ACHV_BOSS_TOTAL);
    for (const [type, cfgKey, n] of ACHV_BESTIARY) add('bestiary', `kill_${type}`, CONFIG[cfgKey].name, `累計打倒 ${n} 隻${CONFIG[cfgKey].name}`, 20, () => (S().kills[type] || 0) >= n, CONFIG[cfgKey]);
    for (const [n, id, name, r] of ACHV_ELITES) add('bestiary', id, name, `累計打倒 ${n} 隻精英怪`, r, () => S().elites >= n);
    for (const [n, id, name, r] of ACHV_ARMY) add('army', id, name, `同時有 ${n} 隻召喚物`, r, () => gameState.summons.length >= n);
    // id 沿用進化時代的 evo_*：拿過的人不會被收回、也不會重拿一次
    for (const type of ACHV_UNITS) ACHV_UNIT_CARDS.forEach((n, t) => {
        const name = `${UNIT_TYPES[type].name} ×${n}`;
        add('army', `evo_${type}_${t + 1}`, name, `${UNIT_TYPES[type].name}的卡拿到 ${n} 張`, 15 + t * 20, () => unitStacks(type) >= n);
    });
    for (const s of CLASSES.necro.schools) add('rare', `res_${s}`, BLESSINGS[rareId(s)].name, `拿到稀有祝福「${BLESSINGS[rareId(s)].name}」`, 40, () => bl(rareId(s)) > 0);
    for (const id of Object.keys(BLESSINGS).filter(b => BLESSINGS[b].legendary && legendAchvIcon(b))) add('legend', `leg_${id}`, BLESSINGS[id].name, `拿到傳說祝福「${BLESSINGS[id].name}」`, 15, () => !!S().legends[id]);
    add('legend', 'legends', '傳說加身', `一局拿到 ${ACHV_LEGENDS} 張傳說祝福`, 40, () => countTaken(b => b.legendary) >= ACHV_LEGENDS);
    add('legend', 'legendAll', '萬古傳說', '每一張傳說祝福都拿過', 120, () => Object.keys(BLESSINGS).filter(b => BLESSINGS[b].legendary).every(b => S().legends[b]));
    for (const [id, name, desc, r, t] of ACHV_RELICS) add('relic', id, name, desc, r, () => t(S()));
    add('relic', 'relicTrio', '朝聖者', '一局內三種遺跡都用過', 40, () => Object.keys(RELIC_TYPES).every(k => gameState.run.relics[k]));
    for (const [id, name, desc, r, t] of ACHV_CAREER) add('career', id, name, desc, r, () => t(S()));
    add('challenge', 'noNova', '不靠新星', '一次新星都不放，通關', 100, () => necro() && gameState.endless && gameState.run.novas === 0);
    add('challenge', 'onlySkel', '純骨之軍', '只召喚骷髏，通關', 80, () => wonOnlyWith('SkeletonWarrior'));
    add('challenge', 'onlyEye', '千目之主', '只召喚眼魔，通關', 80, () => wonOnlyWith('EyeMonster'));
    add('challenge', 'onlyWraith', '怨魂之王', '只召喚怨靈，通關', 120, () => wonOnlyWith('Wraith'));
    add('challenge', 'noUpgrade', '人海戰術', '整局只養一種兵，撐過第 30 波', 80, () => getSurvivedWaves() >= 30 && classCanSummon() && classDef().cards.filter(t => !UNIT_TYPES[t].upgradeOnly && unitStacks(t) > 0).length === 1);
    // 兵種的卡：召喚卡，或帶兵的流派（骷髏、眼魔…）的卡
    add('challenge', 'ascetic', '苦行者', '只拿兵種的卡，撐過第 30 波', 100, () => getSurvivedWaves() >= 30 && Object.keys(gameState.blessings).every(id => !BLESSINGS[id] || BLESSINGS[id].unitCard || !!unitOfSchool(BLESSINGS[id].school)));
    add('challenge', 'flawless', '完美防禦', `撐過第 ${ACHV_FLAWLESS_WAVE} 波，一下都沒被打中`, 80, () => getSurvivedWaves() >= ACHV_FLAWLESS_WAVE && gameState.run.hits === 0);
    add('challenge', 'steady', '從容', `通關，血量從沒低於 ${pct(ACHV_STEADY)}`, 80, () => gameState.endless && gameState.run.minHp >= ACHV_STEADY);
    add('challenge', 'lastStand', '背水一戰', `血量低於 ${pct(ACHV_LAST_STAND)} 時撐完那一波`, 40, () => !!gameState.run.flags.lastStand);
    add('challenge', 'massacre', '屠城', `一波內打倒 ${ACHV_MASSACRE} 隻怪`, 40, () => gameState.run.maxWaveKills >= ACHV_MASSACRE);
    add('challenge', 'novaBlast', '星爆', `一次新星打倒 ${ACHV_NOVA_BLAST} 隻怪`, 40, () => necro() && gameState.run.novaBest >= ACHV_NOVA_BLAST);
    add('challenge', 'speedClear', '秒殺', `第 ${ACHV_SPEED_WAVE} 波以後，${ACHV_SPEED_SECONDS} 秒內清完一波`, 40, () => !!gameState.run.flags.speedClear);
    add('challenge', 'thiefChase', '追財', `一局打倒 ${ACHV_THIEVES} 隻金魂竊賊`, 40, () => gameState.run.thieves >= ACHV_THIEVES);
    // 職業：亡靈法師以外的每個職業一組——通關、三檔速通、五個流派各疊滿、再加職業自己定義的 feats
    for (const [cid, c] of Object.entries(CLASSES)) {
        if (!c.achv) continue;
        const mine = () => runClass() === cid, A = c.achv;
        add('class', `${cid}_win`, A.win, `以${c.name}通關`, ACHV_CLASS_WIN, () => mine() && gameState.endless, null, cid);
        ACHV_SPEED.forEach(([min, , , r], i) => add('class', `${cid}_speed${min}`, A.speed[i], `以${c.name}在 ${min} 分鐘內通關`, r,
            () => mine() && gameState.endless && gameState.run.clearTime > 0 && gameState.run.clearTime <= min * 60, null, cid));
        for (const s of c.schools) if (s !== 'soul') add('class', `${cid}_res_${s}`, BLESSINGS[rareId(s)].name, `以${c.name}拿到稀有祝福「${BLESSINGS[rareId(s)].name}」`, ACHV_CLASS_RES, () => mine() && bl(rareId(s)) > 0, null, cid);
        for (const [id, name, desc, r, test] of A.feats) add('class', `${cid}_${id}`, name, desc, r, () => mine() && test(), null, cid);
    }
    add('legacy', 'metaFirst', '傳承之始', '買下第一個永久強化', 10, () => Object.values(meta.upgrades).some(v => v > 0));
    add('legacy', 'metaMax', '登峰造極', '任一永久強化升滿', 30, () => Object.keys(META_UPGRADES).some(id => metaLv(id) >= META_UPGRADES[id].max));
    add('legacy', 'metaAll', '大圓滿', '全部永久強化升滿', 150, () => Object.keys(META_UPGRADES).every(id => metaLv(id) >= META_UPGRADES[id].max));
    return L;
}
const ACHV_CLASS_WIN = 80, ACHV_CLASS_RES = 40;
export const ACHV_CHECK_EVERY = 0.5;
const ACHV_TOAST_MS = 2600;
const achvToastQueue = [];
let achvToastBusy = false;
function achvDone(id) { return !!meta.achv[id]; }
// anywhere：傳承類在標題畫面買強化時也要能達成；其他只在遊戲中檢查（標題背景也是一局 gameState）
export function checkAchievements(anywhere = false) {
    if (!anywhere && (appScreen !== 'playing' || !gameState.player)) return;
    for (const a of achievements()) {
        if (achvDone(a.id) || (anywhere && a.cat !== 'legacy') || !a.test()) continue;
        meta.achv[a.id] = true;
        meta.crystals += a.reward;
        if (!anywhere) { gameState.achvCrystals += a.reward; gameState.achvCount++; }
        saveMeta();
        achvToastQueue.push(a);
        if (anywhere) releaseAchvToasts();
    }
}
// 戰鬥中達成的成就先存著，結算時才一個個跳出來：打到一半跳出來會蓋住戰場、搶走注意力
export function releaseAchvToasts() {
    if (!achvToastBusy) showNextAchvToast();
}
// 成就圖示：圖鑑用那隻怪的立繪（跟場上一樣染色），其他用 achievement-icons.js 裡各自的向量圖
const ACHV_PORTRAIT_PX = 64;
const achvPortraitCache = {};
function achvIconHtml(a) {
    if (!a.look) return `<span class="icon achv-icon">${ACHV_ICON_SVGS[a.id] || ''}</span>`;
    if (!achvPortraitCache[a.id]) {
        const look = monsterLook(a.look), img = images[look.imageName];
        if (!img) return '<span class="icon achv-icon"></span>';
        const k = ACHV_PORTRAIT_PX / Math.max(img.width, img.height);
        achvPortraitCache[a.id] = getSprite(img, img.width * k / SPRITE_RES, img.height * k / SPRITE_RES, look.tint, look.tintStrength || 0.45).toDataURL();
    }
    return `<span class="icon achv-icon"><img src="${achvPortraitCache[a.id]}" alt=""></span>`;
}
function showNextAchvToast() {
    const a = achvToastQueue.shift();
    const el = uiElements.achvToast;
    if (!a) { achvToastBusy = false; el.classList.remove('show'); return; }
    achvToastBusy = true;
    el.innerHTML = `${achvIconHtml(a)}<div class="achv-toast-text"><b>${a.name}</b><span>${a.desc}</span></div><span class="crystal-count">${iconHtml('gold')}+${a.reward}</span>`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    Sfx.play('comboMilestone');
    setTimeout(showNextAchvToast, ACHV_TOAST_MS);
}
let achvTab = ACHV_CATEGORIES[0].id;
export function setAchvTab(value) { achvTab = value; }
let achvClassTab = null;
export function setAchvClassTab(value) { achvClassTab = value; }
export function renderAchievements() {
    const all = achievements();
    const done = all.filter(a => achvDone(a.id)).length;
    uiElements.achvCount.textContent = `${done}/${all.length}`;
    uiElements.achvTabs.innerHTML = ACHV_CATEGORIES.map(c => {
        const list = all.filter(a => a.cat === c.id), n = list.filter(a => achvDone(a.id)).length;
        return `<button class="achv-tab${c.id === achvTab ? ' on' : ''}${n === list.length ? ' full' : ''}" data-tab="${c.id}">${c.name}<span>${n}/${list.length}</span></button>`;
    }).join('');
    // 職業分頁底下再分一排職業；第一次打開停在標題畫面選的那個職業
    const byClass = achvTab === 'class';
    const classIds = Object.keys(CLASSES).filter(id => all.some(a => a.cls === id));
    if (!classIds.includes(achvClassTab)) achvClassTab = classIds.includes(selectedClass()) ? selectedClass() : classIds[0];
    uiElements.achvSubtabs.classList.toggle('hidden', !byClass);
    if (byClass) uiElements.achvSubtabs.innerHTML = classIds.map(id => {
        const list = all.filter(a => a.cls === id), n = list.filter(a => achvDone(a.id)).length;
        return `<button class="achv-tab achv-subtab${id === achvClassTab ? ' on' : ''}${n === list.length ? ' full' : ''}" data-cls="${id}"><img src="${CLASSES[id].portrait}" alt=""><div>${CLASSES[id].name}<span>${n}/${list.length}</span></div></button>`;
    }).join('');
    uiElements.achvList.innerHTML = all.filter(a => a.cat === achvTab && (!byClass || a.cls === achvClassTab)).map(a => {
        const ok = achvDone(a.id);
        return `<div class="meta-row achv-row ${ok ? 'done' : ''}">${achvIconHtml(a)}<div class="meta-info"><div class="meta-name">${a.name}</div><div class="meta-desc">${a.desc}</div></div><span class="crystal-count">${iconHtml('gold')}${a.reward}</span></div>`;
    }).join('');
}

export function getMagnetRadius() {
    return CONFIG.player.magnetRadius * (1 + blessVal('magnet') + metaVal('pickupRange'));
}
export function novaRadius() { return CONFIG.nova.radius; }
export function getNovaCooldown() {
    return CONFIG.nova.cooldown * (1 - BLESSINGS.novaPower.cdPer) ** bl('novaPower');
}
export function getNovaDamage() {
    return Math.round(CONFIG.nova.baseDamage * (1 + blessVal('novaPower')));
}

// ---------- 兵種與職業 ----------
// 兵種：職業的三種兵（召喚卡自動補的單位，或跟著主角升級的修練技能）。Cls 用函式包起來：類別宣告在後面
// 以下選填（職業檔裡用）：
//   upgradeOnly：修練類技能，沒有召喚卡，等級跟著主角走（武僧的拳、精靈的箭術）
//   card：召喚卡的數字（見 SUMMON_CARD_DEFAULT），卡上寫的上限就是全部，不另外疊卡片沒寫、玩家看不到的上限；
//   capMod(n)：把召喚卡給的上限再改一下（戰士的三百壯士減半），改了卡上的數字會跟著變
//   canSummon()：現在能不能召（吸血鬼的轉化要身邊有怪）；summon(level)：自訂的召喚（要自己把 count 加上去）
export const UNIT_TYPES = {
    // card：召喚卡的數字（見 SUMMON_CARD_DEFAULT）。骷髏是便宜的人海、眼魔中量、怨靈少而精
    // school：這種兵的流派，召喚卡學到之前那條流派的祝福不會出現（見 unitSchoolLocked）
    // face：左邊兵種頭像對準圖的哪裡、放多大（見 UNIT_FACE_DEFAULT）
    SkeletonWarrior: { school: 'skel', card: { cap: 6, capPer: 2, every: 1.5 }, cfg: () => CONFIG.skeletonWarrior, Cls: () => SkeletonWarrior, name: '骷髏', img: 'skeleton_warrior.webp', face: [60, 0, 150] },
    Wraith: { school: 'wraith', card: { cap: 2, capPer: 1, every: 4 }, cfg: () => CONFIG.wraith, Cls: () => Wraith, name: '怨靈', img: 'wraith.webp', face: [50, 15, 130] },
    EyeMonster: { school: 'eye', card: { cap: 3, capPer: 1, every: 2.5 }, cfg: () => CONFIG.eyeMonster, Cls: () => EyeMonster, name: '眼魔', img: 'eye_monster.webp', face: [50, 25, 120] },
};
// 職業：這一局的三張卡是哪三種兵（或修練）、有哪幾個流派（祝福池跟著流派走）、主角的立繪與基本數值、普攻、大招。規劃見 docs/characters.md
//   hero：imageName（images 的鍵）、baseHealth、moveSpeed
//   attack(player, dt)：主角每格的普攻
//   ultimate：大招卡（抽到之後冷卻一到就自動放，見 tryAutoUltimate）。use() 放出去回傳 true、自己設 gameState.ultCooldown；
//             hint 是「名字：效果」，卡片與職業介紹用
//   ultSchool：選填，整個流派都繞著大招打轉（亡靈法師的新星），拿到大招卡之前這個流派的卡不會出現
// 以下選填（其他職業在自己的檔案裡定義，例如 warrior.js）：
//   name／title／portrait／tagline：標題畫面選職業時顯示；unlock：解鎖它的成就 id（沒有就是一開始就能玩）
//   startCards：開局就學會的召喚卡（沒寫就是第一張）；unitLevelPerHero：主角每升 1 級，兵種升幾級（沒寫照 UNIT_LEVEL_PER_HERO；
//               修練類職業的戰力全在技能等級上，要比召喚類高）；unitLevelMult()：再乘上的倍率（戰士的軍餉）
//   update(dt)：每格在主角與召喚物之前跑一次；reset()：開新局、讀檔時清掉職業自己的狀態
//   heroSpeedMult()／heroDamageTakenMult()：主角移速、受到的傷害倍率；onHeroHurt(lostFrac)：主角掉了幾成血
//   drawHero(ctx, player)：畫在主角血條之後（怒氣條之類）
//   saveExtra()／loadExtra(data)：存檔時多存、讀檔重建召喚物後還原的東西
//   onRunStart()：開新局（不是讀檔）時跑一次，例如開局就帶的兵
//   blockBolt(bolt)：射向主角的血彈飛行途中每格問一次，回傳 true 就被擋下（戰士的盾兵）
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
//   monsterPressure：怪物隨波數加強的幅度倍率（預設 1，見 monsterRamp），用來讓各職業沒強化時的難度曲線差不多
//   monsterHpMult／monsterAtkMult：怪物血量、攻擊整體再乘幾倍（每一波都乘，後期也有效；monsterPressure 只管前中期）
Object.assign(CLASSES, {
    necro: {
        name: '亡靈法師', title: '亡靈法師', portrait: 'player.webp', tagline: '召喚沒有上限的骷髏大軍',
        // 整支大軍被磨光之後法師自己打不動硬怪，對怪物血量最敏感
        monsterPressure: 0.7,
        // 開局不送召喚卡：開打前先跳一次三選一，三張都是兵，第一種兵自己挑（見 resetGame、rollDraftOptions）
        startCards: [],
        // 成長全看卡片：主角升級不幫兵種升級、法師與新星不跟著波數長，每張卡只強化卡上寫的東西（見 unitCardMult、compound）
        cardGrowth: true,
        // 每張流派卡都帶兵，整體比別的職業強：怪物血量、攻擊整體再乘這個，讓「局外點滿＋專心養兵＋會閃」才剛好過得去。
        // 機器人幾乎都是主角被打死（不是兵打不完），只加血量幾乎沒差，攻擊才是真正的難度
        monsterHpMult: 1.5, monsterAtkMult: 1.6,
        cards: ['SkeletonWarrior', 'Wraith', 'EyeMonster'], schools: ['skel', 'eye', 'wraith', 'mage', 'nova', 'soul'], ultSchool: 'nova',
        hero: { imageName: 'player', baseHealth: CONFIG.player.baseHealth, moveSpeed: CONFIG.player.baseMoveSpeed },
        attack: (p, dt) => p.shootBolt(dt),
        drawWorld: (ctx) => drawNecroWorld(ctx),
        ultimate: { name: '新星', icon: 'burst', hint: '新星：炸開身邊的怪', use: () => useNova() },
        metaUpgrades: {
            summonHp: META_SUMMON_HP,
            // 大軍源源不絕：陣亡的兵補得更快（見 summonEvery）。三種兵都吃得到，不會替玩家決定第一種兵挑哪個
            summonRefill: { icon: 'summonRefill', name: '補兵速度', max: 5, per: 0.05, costBase: 30, desc: m => `補兵間隔 -${pct(m.per)}`, total: (m, lv) => `-${pct(m.per * lv)}` },
            frenzyTime: { icon: 'frenzyTime', name: '大軍狂暴時間', max: 4, per: 0.5, costBase: 30, desc: m => `新星的大軍狂暴 +${m.per} 秒`, total: (m, lv) => `+${m.per * lv} 秒` },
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
    hazards: [], enemyBolts: [], bossMarks: [], worldFx: [], bonePiles: [], boneBlasts: [], turned: [], pendingBoss: null, bossEntrance: null, overtimeFrom: 0, bossLandFade: 0, bannerQueue: [], novaPending: [], delayedHits: [], curse: 0, endless: false, victoryOpen: false,
    rareTiers: {}, banished: [], rerollsLeft: 0,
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
    boss_dragon: 'boss_dragon.webp',
    relic_altar: 'relic_altar.webp',
    relic_spring: 'relic_spring.webp',
    relic_coffin: 'relic_coffin.webp',
};

export async function loadAllImages() {
    const imageSources = {
        player: 'player.webp',
        skeleton_warrior: 'skeleton_warrior.webp',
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
    } catch (error) {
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

