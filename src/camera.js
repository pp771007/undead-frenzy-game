// 畫布縮放與鏡頭跟隨：畫布鋪滿螢幕、解析度、鏡頭跟著主角並往前帶；介面元素表
import { gameState, meta } from './state.js';
import { camera, canvas, view } from './view.js';
import { dynRes, setFrozenFrameDrawn } from './app.js';
import { measureHudTop } from './render.js';
import { bossIntroPan } from './bosses.js';
import { setAuraLayer } from './sprites.js';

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

