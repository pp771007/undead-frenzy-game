// 主迴圈與 App：每一格的更新與繪製、自動降解析度、音樂與音效設定、安裝成 App、啟動（init）
import { SaveStore } from './storage.js';
import { ICON_SVGS, iconHtml, preloadIconImages } from './icons.js';
import { registerServiceWorker, showVersion } from './app-update.js';
import { gameState, meta } from './state.js';
import { camera, canvas, ctx, onSpritesRestored, view } from './view.js';
import { Sfx } from './sfx.js';
import { drawGame, measureHudTop, roundRect, setScreenTransform } from './render.js';
import { SAVE_KEY, copyRunLogs, leaveToTitleFromPause, renderRunLogBtn, resetGame, setupNewRun, showPauseTab, togglePause, updateGame } from './runlog.js';
import { appScreen, buyMeta, closeBan, closeClassGuide, closeMeta, confirmAction, continueRun, enterPlaying, handleBackButton, metaClassTab, openBan, openClassGuide, openMeta, pickClass, refreshTitle, refundMeta, renderBan, renderCurse, renderMeta, setBanTab, setConfirmAction, setMetaClassTab, showConfirm, showScreen, showTitle, startNewRun, stepCurse, toggleBan } from './screens.js';
import { endRunFromPause, handleCanvasPointerDown, handleCanvasPointerMove, handleCanvasPointerUp, tutorial, updateTutorial, updateUI } from './hud.js';
import { pickBlessing, rerollDraft } from './draft.js';
import { LB_ALL, closeLbCongrats, closeLeaderboard, continueEndless, endRunFromVictory, openLbDetail, openLeaderboard, renderLeaderboard, setLbTab } from './records.js';
import { heroDownActive } from './hero-down.js';
import { checkHeroSpeeds } from './monsters.js';
import { tapCoffinWheel } from './relics.js';
import { MOVE_KEYS, keysDown, loadAllImages, loadProgress, runClass, trackLoad } from './classes.js';
import { buildRareBlessings, buildSkillBlessings, buildSummonBlessings, checkBlessingIcons, checkBlessingText, checkSchoolSlots } from './blessings.js';
import { META_KEY, loadMeta, renderAchievements, saveMeta, setAchvClassTab, setAchvTab } from './meta.js';
import { resizeCanvas, uiElements } from './camera.js';
import { CANVAS_FONT_FAMILY, TEXT_OUTLINE, drawOutlinedText } from './canvas-text.js';
import { setAuraLayer } from './sprites.js';

// 單一一條 rAF 迴圈一直跑，依目前畫面決定要更新什麼
export let animationFrameId = null;
let loopLastTime = 0;
export function setLoopLastTime(value) { loopLastTime = value; }
const TITLE_DRIFT_SPEED = 14;
// 120Hz 螢幕上 rAF 一秒叫 120 次；畫面 60 fps 就夠順，多出來那一半只是讓手機發燙
const TARGET_FRAME_MS = 1000 / 60;
// 標題畫面背景只是緩緩飄動、省電模式寧可少畫幾格：都用每秒 30 格
const SLOW_FRAME_MS = 1000 / 30;
function frameIntervalMs() {
    return appScreen === 'title' || meta.powerSaver ? SLOW_FRAME_MS : TARGET_FRAME_MS;
}
// rAF 的時間戳會抖，60Hz 螢幕偶爾 16.4ms 就來；不留餘裕的話會被當成太早而整格跳掉
const FRAME_EARLY_TOLERANCE_MS = 2;
let nextFrameAt = 0;
// 停住的那一格已經畫在畫布上了；改變畫布大小會清空畫布，要重畫
let frozenFrameDrawn = false;
export function setFrozenFrameDrawn(value) { frozenFrameDrawn = value; }
function gameLoop(currentTime) {
    animationFrameId = requestAnimationFrame(gameLoop);
    if (currentTime < nextFrameAt - FRAME_EARLY_TOLERANCE_MS) return;
    // 落後（慢手機跑不到 60）就從現在重新對齊，不連續補畫
    nextFrameAt = Math.max(nextFrameAt + frameIntervalMs(), currentTime);
    const elapsed = Math.max(0, (currentTime - loopLastTime) / 1000);
    const deltaTime = Math.min(0.1, elapsed);
    loopLastTime = currentTime;

    // 圖片載完後還在等字型時也要繼續畫，不然進度條會停在半途
    if (appScreen === 'loading') { drawLoading(); return; }
    if (appScreen === 'title') {
        camera.x += TITLE_DRIFT_SPEED * deltaTime;
        camera.y += TITLE_DRIFT_SPEED * 0.4 * deltaTime;
        drawGame();
        return;
    }
    document.body.classList.toggle('world-frozen', appScreen === 'playing' && (isWorldFrozen() || gameState.isPaused || gameState.gameOver));
    // 真的死了之後還要演完倒下才出結算（見 hero-down.js）
    if (appScreen !== 'playing' || gameState.isPaused || (gameState.gameOver && !heroDownActive())) { resetDynResWindow(); return; }

    const frozen = isWorldFrozen();
    const workStart = performance.now();
    if (!frozen) updateGame(deltaTime);
    updateTutorial();
    // 戰場停住時畫面一格都不會變（教學提示會動，所以有教學時照畫），畫一次留在畫布上就好
    if (!frozen || tutorial || !frozenFrameDrawn) drawGame();
    frozenFrameDrawn = frozen;
    updateUI();
    if (frozen) resetDynResWindow();
    else sampleDynRes(elapsed, performance.now() - workStart, currentTime);
}

// ---------- 自動降解析度 ----------
// 每 DYN_RES_WINDOW_S 秒看一次實際格數：太卡就把解析度降一階，順了再慢慢升回來。
// 只在遊戲程式本身沒吃滿時間時才降 —— 卡在遊戲邏輯的話，少畫幾個像素也不會變順
const DYN_RES_WINDOW_S = 2;
const DYN_RES_STEP = 0.1;
const DYN_RES_MIN = 0.6;
// 門檻跟著目標格數走：60 格時低於 45 降、55 以上升；省電模式 30 格時低於約 23 降
const DYN_RES_LOW_RATIO = 0.75;
const DYN_RES_HIGH_RATIO = 0.92;
// 一格的時間有七成以上花在遊戲程式裡 = 卡在邏輯，不是卡在畫圖
const DYN_RES_JS_BOUND = 0.7;
// 相隔這麼久以上的一格（切到背景、卡頓）不算進順暢度
const DYN_RES_MAX_GAP_S = 0.25;
// 升上去之後很快又降回來，下次升級要等的視窗數就加倍，免得在兩階之間來回跳
const DYN_RES_UP_WAIT_START = 2;
const DYN_RES_UP_WAIT_MAX = 30;
const DYN_RES_BOUNCE_MS = 25000;
export const dynRes = { scale: 1, t: 0, frames: 0, work: 0, good: 0, wait: DYN_RES_UP_WAIT_START, lastUp: -Infinity };
function resetDynResWindow() {
    dynRes.t = 0; dynRes.frames = 0; dynRes.work = 0;
}
function sampleDynRes(elapsedS, workMs, now) {
    if (elapsedS > DYN_RES_MAX_GAP_S) { resetDynResWindow(); return; }
    dynRes.t += elapsedS; dynRes.frames++; dynRes.work += workMs;
    if (dynRes.t < DYN_RES_WINDOW_S) return;
    const fps = dynRes.frames / dynRes.t;
    const jsShare = dynRes.work / 1000 / dynRes.t;
    resetDynResWindow();
    const target = 1000 / frameIntervalMs();
    if (fps < target * DYN_RES_LOW_RATIO && jsShare < DYN_RES_JS_BOUND && dynRes.scale > DYN_RES_MIN) {
        if (now - dynRes.lastUp < DYN_RES_BOUNCE_MS) dynRes.wait = Math.min(DYN_RES_UP_WAIT_MAX, dynRes.wait * 2);
        dynRes.good = 0;
        setDynResScale(dynRes.scale - DYN_RES_STEP);
    } else if (fps >= target * DYN_RES_HIGH_RATIO && dynRes.scale < 1) {
        if (++dynRes.good >= dynRes.wait) {
            dynRes.good = 0;
            dynRes.lastUp = now;
            setDynResScale(dynRes.scale + DYN_RES_STEP);
        }
    } else {
        dynRes.good = 0;
    }
}
function setDynResScale(s) {
    s = Math.round(Math.max(DYN_RES_MIN, Math.min(1, s)) * 100) / 100;
    if (s === dynRes.scale) return;
    dynRes.scale = s;
    resizeCanvas();
}

// 選祝福、寶棺轉盤、凱旋畫面打開時戰場停住，背景要看得到，但只畫停住的那一格；暫停與結束則連畫都停
export function isWorldFrozen() {
    return gameState.draftOpen || gameState.wheelOpen || gameState.victoryOpen;
}

function startGameLoop() {
    if (animationFrameId !== null) return;
    loopLastTime = performance.now();
    animationFrameId = requestAnimationFrame(gameLoop);
}

// 自動遊玩（tools/playtest.mjs）自己快轉 updateGame，先把畫面迴圈停掉；設成 -1，startGameLoop 就不會再把它開回來
export function stopGameLoop() {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = -1;
}


// 標題畫面背景緩緩飄升的靈魂光點：不存狀態，位置直接由時間算出來
const TITLE_WISP_COUNT = 36;
export function drawTitleWisps() {
    const t = performance.now() / 1000;
    const W = view.cssW, H = view.cssH;
    ctx.save();
    for (let i = 0; i < TITLE_WISP_COUNT; i++) {
        const h1 = (Math.sin(i * 12.9898) * 43758.5453) % 1, h2 = (Math.sin(i * 78.233) * 12543.123) % 1;
        const r1 = Math.abs(h1), r2 = Math.abs(h2);
        const speed = 12 + r2 * 26;
        const y = H + 20 - ((t * speed + r1 * (H + 40)) % (H + 40));
        const x = r1 * W + Math.sin(t * (0.4 + r2) + i) * 18;
        const size = 1.5 + r2 * 2.5;
        const alpha = 0.25 + 0.35 * Math.sin(t * (1 + r1) + i) ** 2;
        ctx.globalAlpha = alpha * 0.35;
        ctx.fillStyle = '#7ff0f0';
        ctx.beginPath(); ctx.arc(x, y, size * 3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#d6fbfb';
        ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}

function drawLoading() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#140f1c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setScreenTransform();
    const cx = view.cssW / 2, cy = view.cssH / 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawOutlinedText('載入中…', cx, cy - LOADING_BAR_GAP, 22, '#e9c46a');
    // 外框跟 Boss 血條同一套：深色粗框 + 暗金細框
    const w = Math.min(view.cssW * 0.6, LOADING_BAR_MAX_W), h = LOADING_BAR_H;
    const x = cx - w / 2, y = cy;
    ctx.fillStyle = TEXT_OUTLINE;
    roundRect(x - 3, y - 3, w + 6, h + 6, 8); ctx.fill();
    ctx.fillStyle = '#2a1636';
    roundRect(x, y, w, h, 6); ctx.fill();
    const ratio = loadProgress.total ? loadProgress.done / loadProgress.total : 0;
    if (ratio > 0) {
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, '#f4d58d'); g.addColorStop(1, '#c08a2e');
        ctx.fillStyle = g;
        roundRect(x, y, w * ratio, h, 6); ctx.fill();
    }
    ctx.strokeStyle = '#9c7a3c';
    ctx.lineWidth = 1.5;
    roundRect(x - 1, y - 1, w + 2, h + 2, 7); ctx.stroke();
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
}
const LOADING_BAR_MAX_W = 260;
const LOADING_BAR_H = 12;
const LOADING_BAR_GAP = 28;

export function ensureMusicPlaying() {
    Sfx.unlock();
    if (document.hidden || gameState.isPaused || gameState.gameOver) return;
    if (!gameState.musicStarted && uiElements.bgm) {
        uiElements.bgm.play().then(() => {
            gameState.musicStarted = true;
        }).catch(() => {
            gameState.musicStarted = false;
        });
    } else if (gameState.musicStarted && uiElements.bgm && uiElements.bgm.paused) {
        uiElements.bgm.play().catch(() => { });
    }
}

export function pauseMusic() {
    if (uiElements.bgm) {
        uiElements.bgm.pause();
    }
}

function setMusicVolume(volume) {
    gameState.bgmVolume = Math.max(0, Math.min(1, volume));
    meta.bgmVolume = gameState.bgmVolume;
    if (uiElements.bgm) {
        uiElements.bgm.volume = gameState.bgmVolume;
    }
}

function setSfxVolume(volume) {
    gameState.sfxVolume = Math.max(0, Math.min(1, volume));
    meta.sfxVolume = gameState.sfxVolume;
    Sfx.setVolume(gameState.sfxVolume);
}

// 標題的設定頁與暫停選單各有一組控制項，數值同一份（存在永久資料裡）
export function syncSettingControls() {
    uiElements.volumeSlider.value = uiElements.pauseVolumeSlider.value = meta.bgmVolume;
    uiElements.sfxSlider.value = uiElements.pauseSfxSlider.value = meta.sfxVolume;
    uiElements.saverToggle.checked = uiElements.pauseSaverToggle.checked = !!meta.powerSaver;
    uiElements.shakeToggle.checked = uiElements.pauseShakeToggle.checked = !!meta.reduceShake;
}
function bindShakeToggles() {
    [uiElements.shakeToggle, uiElements.pauseShakeToggle].forEach(t => {
        t.addEventListener('change', e => {
            meta.reduceShake = e.target.checked;
            saveMeta();
            syncSettingControls();
        });
    });
}
function bindSaverToggles() {
    [uiElements.saverToggle, uiElements.pauseSaverToggle].forEach(t => {
        t.addEventListener('change', e => {
            meta.powerSaver = e.target.checked;
            saveMeta();
            syncSettingControls();
            resetDynResWindow();
            nextFrameAt = 0;
            resizeCanvas();
            // 暫停中迴圈不畫圖，改了解析度畫布會被清空，背後的戰場要補畫一次
            if (appScreen === 'playing') drawGame();
        });
    });
}
function bindVolumeSliders() {
    [uiElements.volumeSlider, uiElements.pauseVolumeSlider].forEach(s => {
        s.addEventListener('input', e => { setMusicVolume(parseFloat(e.target.value)); syncSettingControls(); });
        s.addEventListener('change', saveMeta);
    });
    [uiElements.sfxSlider, uiElements.pauseSfxSlider].forEach(s => {
        s.addEventListener('input', e => {
            setSfxVolume(parseFloat(e.target.value));
            syncSettingControls();
            Sfx.unlock();
            Sfx.play('orb');
        });
        s.addEventListener('change', saveMeta);
    });
}

// iPhone 的 Safari 不支援網頁全螢幕（要加到主畫面才行），已經用全螢幕 App 開著也用不到，這兩種情況不顯示開關
function bindFullscreenToggles() {
    const toggles = [uiElements.fullscreenToggle, uiElements.pauseFullscreenToggle];
    if (!document.fullscreenEnabled || matchMedia('(display-mode: fullscreen)').matches) {
        toggles.forEach(t => t.closest('.setting-row').classList.add('hidden'));
        return;
    }
    const sync = () => toggles.forEach(t => { t.checked = !!document.fullscreenElement; });
    toggles.forEach(t => t.addEventListener('change', e => {
        const req = e.target.checked ? document.documentElement.requestFullscreen() : document.exitFullscreen();
        req.catch(sync);
    }));
    // 全螢幕中按返回鍵 / Esc 會被瀏覽器拿去退出全螢幕，遊戲收不到 popstate / keydown；畫面一縮怪照打，所以退出時直接暫停
    document.addEventListener('fullscreenchange', () => {
        sync();
        if (!document.fullscreenElement && appScreen === 'playing' && !gameState.isPaused && !gameState.gameOver && !isWorldFrozen()) {
            togglePause();
        }
    });
    sync();
}

// 安裝：Chrome / Edge / Android Chrome 會給 beforeinstallprompt，按鈕直接叫出安裝視窗；
// 其他瀏覽器網頁叫不出來（Safari、Samsung、App 內建瀏覽器），按鈕改成打開這個裝置的步驟教學
let installPrompt = null;
function isInstalledApp() {
    return matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;
}
function installEnv() {
    const ua = navigator.userAgent;
    if (/ Line\//i.test(ua)) return 'line';
    if (/FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|Barcelona/i.test(ua)) return 'inapp';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return 'macSafari';
    return null;
}
// [圖示, 動作, 補充]；補充只放「找不到時怎麼辦」
const INSTALL_GUIDES = {
    ios: { steps: [['share', '點「分享」', '找不到就先點「⋯」'], ['addHome', '選「加入主畫面」']], note: '主畫面的 App 存檔另外算，目前的進度不會帶過去' },
    android: { steps: [['menuDots', '點瀏覽器的選單'], ['addHome', '選「安裝」或「加到主畫面」']] },
    macSafari: { steps: [['share', '點「分享」'], ['addHome', '選「加入 Dock」']] },
    line: { steps: [], hint: '開啟後再到設定安裝', openExternal: true },
    inapp: { steps: [['menuDots', '點右上角的選單'], ['browser', '選「用瀏覽器開啟」', '開啟後再到設定安裝']] },
};
function refreshInstallButton() {
    uiElements.installBtn.classList.toggle('hidden', isInstalledApp() || (!installPrompt && !installEnv()));
}
function showInstallGuide() {
    const guide = INSTALL_GUIDES[installEnv()];
    uiElements.installSteps.innerHTML = guide.steps.map(([icon, text, hint], i) =>
        `<li><span class="step-no">${i + 1}</span>${iconHtml(icon)}<span class="step-text">${text}${hint ? `<span class="step-hint">${hint}</span>` : ''}</span></li>`).join('');
    uiElements.installSteps.classList.toggle('hidden', !guide.steps.length);
    uiElements.installNote.textContent = guide.note || guide.hint || '';
    uiElements.installNote.classList.toggle('warn', !!guide.note);
    uiElements.installNote.classList.toggle('hidden', !guide.note && !guide.hint);
    uiElements.installOpenBtn.classList.toggle('hidden', !guide.openExternal);
    showScreen(uiElements.installScreen, true);
}
window.addEventListener('beforeinstallprompt', e => {
    installPrompt = e;
    refreshInstallButton();
});
window.addEventListener('appinstalled', () => {
    installPrompt = null;
    refreshInstallButton();
});
// LINE 的參數：網址帶 openExternalBrowser=1 會改用手機預設的瀏覽器開
const LINE_EXTERNAL_PARAM = 'openExternalBrowser';
function bindInstallButton() {
    uiElements.installBtn.addEventListener('click', () => {
        if (!installPrompt) { showInstallGuide(); return; }
        installPrompt.prompt();
        installPrompt.userChoice.then(() => {
            installPrompt = null;
            refreshInstallButton();
        });
    });
    uiElements.installOpenBtn.addEventListener('click', () => {
        const url = new URL(location.href);
        url.hash = '';
        url.searchParams.set(LINE_EXTERNAL_PARAM, '1');
        location.href = url.toString();
    });
    uiElements.installCloseBtn.addEventListener('click', () => showScreen(uiElements.installScreen, false));
    refreshInstallButton();
}

function handleVisibilityChange() {
    // 切到別的 App / 回桌面：自動暫停，回來時停在暫停選單，不會一回來就被圍死
    if (document.hidden && appScreen === 'playing' && !gameState.isPaused && !gameState.gameOver && !isWorldFrozen()) {
        togglePause();
        return;
    }
    if (document.hidden) {
        if (gameState.musicStarted && !gameState.isPaused && !gameState.gameOver) {
            pauseMusic();
        }
    } else {
        if (gameState.musicStarted && !gameState.isPaused && !gameState.gameOver) {
            ensureMusicPlaying();
        }
    }
}

// 顯示晶片重置、貼圖都重畫好之後（見 view.js 的貼圖快取）：暫停中、選祝福時迴圈不會自己重畫，補畫一次。
// 光環圖層是隔幾格才重畫，停住時格數不前進，也要丟掉重建
function handleSpritesRestored() {
    setAuraLayer(null);
    frozenFrameDrawn = false;
    if (appScreen === 'playing') drawGame();
}

function hydrateIcons() {
    document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = ICON_SVGS[el.dataset.icon] || ''; });
}

const FONT_LOAD_TIMEOUT_MS = 2500;
function waitForFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    const load = Promise.all([
        document.fonts.load(`900 20px ${CANVAS_FONT_FAMILY}`),
        document.fonts.load(`700 20px ${CANVAS_FONT_FAMILY}`),
    ]).catch(() => { });
    return Promise.race([load, new Promise(r => setTimeout(r, FONT_LOAD_TIMEOUT_MS))]);
}

// 手機系統的「字型大小」：LINE 這類 App 的內建瀏覽器會把字整體放大、框維持原尺寸，而且不理會 text-size-adjust
// （實機截圖：字放大約 1.5～1.8 倍，血量數字超出血條、「召喚」被擠成直排，桌機與一般瀏覽器完全看不到）。
// 量探針實際畫多高得到倍率，把樣式表裡每一條 px 字級除回去：畫出來就是設計的大小，以後新增的介面也自動適用。
// 畫布上的字不受影響（ctx.font 不會被放大），不用處理
const TZ_PROBE_PX = 100;
const TZ_MIN_ZOOM = 1.05;   // 小於這個當成沒放大（量測誤差）
// 只能補一次：量的是不受補償的 #tz-probe，第二次呼叫會量到同樣的倍率、把字級再除一次（介面檢查工具也會呼叫它）
let textZoomCancelled = null;
export function cancelTextZoom() {
    if (textZoomCancelled !== null) return textZoomCancelled;
    const probe = document.getElementById('tz-probe');
    if (!probe) return 1;
    const k = probe.getBoundingClientRect().height / TZ_PROBE_PX;
    textZoomCancelled = k > TZ_MIN_ZOOM ? k : 1;
    if (!(k > TZ_MIN_ZOOM)) return 1;
    for (const sheet of document.styleSheets) {
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }   // 跨網域的樣式表（Google Fonts）讀不到，也沒有字級
        for (const rule of rules) {
            if (!rule.style || rule.selectorText === '#tz-probe') continue;
            const m = /^([\d.]+)px$/.exec(rule.style.fontSize);
            if (m) rule.style.fontSize = `${(parseFloat(m[1]) / k).toFixed(2)}px`;
        }
    }
    return k;
}

function init() {
    checkHeroSpeeds();
    buildRareBlessings();
    buildSkillBlessings();
    checkSchoolSlots();
    buildSummonBlessings();
    checkBlessingIcons();
    checkBlessingText();
    new ResizeObserver(measureHudTop).observe(uiElements.hudTop);
    cancelTextZoom();
    hydrateIcons();
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeCanvas);
    setMusicVolume(meta.bgmVolume);
    setSfxVolume(meta.sfxVolume);
    syncSettingControls();
    bindVolumeSliders();
    bindSaverToggles();
    bindShakeToggles();
    bindFullscreenToggles();
    bindInstallButton();

    canvas.addEventListener('pointerdown', handleCanvasPointerDown);
    canvas.addEventListener('pointermove', handleCanvasPointerMove);
    canvas.addEventListener('pointerup', handleCanvasPointerUp);
    canvas.addEventListener('pointercancel', handleCanvasPointerUp);
    canvas.addEventListener('pointerleave', handleCanvasPointerUp);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    onSpritesRestored(handleSpritesRestored);
    window.addEventListener('popstate', handleBackButton);

    // 按鍵音統一在這裡：任何按鈕一按下就響（按下不是放開，手感才即時）；停用的鈕放「不行」
    document.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        Sfx.unlock();
        Sfx.play(btn.disabled ? 'deny' : 'click');
    }, true);
    // 觸控的 pointerdown 不算使用者手勢，第一次解鎖音效要等到 click
    const onTap = (el, fn) => el.addEventListener('click', () => { Sfx.unlock(); fn(); });
    onTap(uiElements.titleStartBtn, startNewRun);
    onTap(uiElements.classGuideBtn, () => openClassGuide());
    onTap(uiElements.pauseGuideBtn, () => openClassGuide(runClass()));
    onTap(uiElements.cgOkBtn, closeClassGuide);
    uiElements.classPicker.addEventListener('click', (e) => { const b = e.target.closest('[data-class]'); if (b) pickClass(b.dataset.class); });
    onTap(uiElements.titleContinueBtn, continueRun);
    onTap(uiElements.titleMetaBtn, () => openMeta('title'));
    onTap(uiElements.titleSettingsBtn, () => { syncSettingControls(); renderRunLogBtn(); showScreen(uiElements.settingsScreen, true); });
    onTap(uiElements.runlogBtn, copyRunLogs);
    onTap(uiElements.settingsCloseBtn, () => { saveMeta(); showScreen(uiElements.settingsScreen, false); });
    onTap(uiElements.metaCloseBtn, closeMeta);
    onTap(uiElements.metaRefundBtn, () => showConfirm('全部退還？', '金幣全數退回，可以重新分配', '退還', refundMeta));
    onTap(uiElements.titleCurseBtn, () => { renderCurse(); showScreen(uiElements.curseScreen, true); });
    onTap(uiElements.curseCloseBtn, () => { showScreen(uiElements.curseScreen, false); refreshTitle(); });
    onTap(uiElements.titleAchvBtn, () => { renderAchievements(); showScreen(uiElements.achvScreen, true); });
    onTap(uiElements.achvCloseBtn, () => showScreen(uiElements.achvScreen, false));
    onTap(uiElements.banCloseBtn, closeBan);
    uiElements.banScreen.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-ban-tab]');
        if (tab) { setBanTab(tab.dataset.banTab); Sfx.play('click'); renderBan(); return; }
        const b = e.target.closest('[data-ban], [data-unban]');
        if (b && !b.disabled) toggleBan(b.dataset.ban || b.dataset.unban);
    });
    uiElements.achvTabs.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { setAchvTab(b.dataset.tab); renderAchievements(); } });
    uiElements.achvSubtabs.addEventListener('click', (e) => { const b = e.target.closest('[data-cls]'); if (b) { setAchvClassTab(b.dataset.cls); renderAchievements(); } });
    onTap(uiElements.titleLbBtn, () => openLeaderboard());
    onTap(uiElements.gameoverLbBtn, () => openLeaderboard());
    onTap(uiElements.finalTarget, () => openLeaderboard(LB_ALL));
    onTap(uiElements.lbCloseBtn, closeLeaderboard);
    uiElements.lbTabs.addEventListener('click', (e) => { const b = e.target.closest('[data-lb-tab]'); if (b) { setLbTab(b.dataset.lbTab); renderLeaderboard(); } });
    uiElements.lbList.addEventListener('click', (e) => { const b = e.target.closest('[data-lb]'); if (b) openLbDetail(b.dataset.lb); });
    onTap(uiElements.lbDetailCloseBtn, () => showScreen(uiElements.lbDetail, false));
    onTap(uiElements.lbCongratsOkBtn, closeLbCongrats);
    onTap(uiElements.lbCongratsCloseBtn, closeLbCongrats);
    uiElements.lbNameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') closeLbCongrats(); });
    onTap(uiElements.curseMinus, () => stepCurse(-1));
    onTap(uiElements.cursePlus, () => stepCurse(1));
    onTap(uiElements.victoryContinueBtn, continueEndless);
    onTap(uiElements.victoryEndBtn, endRunFromVictory);
    uiElements.metaList.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-meta-cls]');
        if (tab && !tab.disabled) { setMetaClassTab(tab.dataset.metaCls); Sfx.play('click'); renderMeta(); return; }
        if (e.target.closest('[data-ban-open]')) { openBan(metaClassTab); return; }
        const b = e.target.closest('[data-meta]');
        if (b && !b.disabled) buyMeta(b.dataset.meta);
    });
    // 戰鬥中的暫停鈕跟開戰鈕一樣在 pointerdown 觸發：移動中另一隻手按也要有效
    uiElements.pauseResumeBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        togglePause();
    });
    onTap(uiElements.resumeGameBtn, togglePause);
    uiElements.pauseTabs.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pause-tab]');
        if (b) showPauseTab(b.dataset.pauseTab);
    });
    onTap(uiElements.pauseTitleBtn, leaveToTitleFromPause);
    onTap(uiElements.restartGameBtn, endRunFromPause);
    onTap(uiElements.restartButton, () => { resetGame(); enterPlaying(); });
    onTap(uiElements.gameoverTitleBtn, showTitle);
    onTap(uiElements.gameoverMetaBtn, () => openMeta('gameover'));
    onTap(uiElements.rerollBtn, rerollDraft);
    // 用 pointerup：按下就收的話，同一下的放開會落在接著跳出來的祝福卡上，等於替玩家選了一張
    uiElements.coffinWheel.addEventListener('pointerup', tapCoffinWheel);
    onTap(uiElements.confirmNo, () => showScreen(uiElements.confirmDialog, false));
    onTap(uiElements.confirmYes, () => {
        showScreen(uiElements.confirmDialog, false);
        const action = confirmAction;
        setConfirmAction(null);
        if (action) action();
    });
    uiElements.levelInfo.addEventListener('animationend', () => uiElements.levelInfo.classList.remove('bump'));

    window.addEventListener('keydown', (e) => {
        // 在輸入框打字（排行榜留名字）時，按鍵不能變成移動、召喚、暫停
        if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
        if (gameState.wheelOpen) {
            if (e.code === 'Space' || e.code === 'Enter') tapCoffinWheel();
            return;
        }
        if (gameState.draftOpen) {
            const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
            if (idx >= 0 && gameState.pendingDraft && gameState.pendingDraft.options[idx]) pickBlessing(gameState.pendingDraft.options[idx]);
            return;
        }
        if (appScreen !== 'playing') return;
        if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); return; }
        if (gameState.isPaused || gameState.gameOver) return;
        if (MOVE_KEYS[e.code]) { keysDown.add(e.code); e.preventDefault(); ensureMusicPlaying(); return; }
    });
    window.addEventListener('keyup', (e) => keysDown.delete(e.code));
    window.addEventListener('blur', () => keysDown.clear());

    startGameLoop();
    Promise.all([loadAllImages(), trackLoad(preloadIconImages()), trackLoad(waitForFonts())]).then(() => {
        setupNewRun();
        showTitle();
        showVersion(uiElements.buildTime);
        registerServiceWorker(uiElements.updateBtn);
    });
}

export async function boot() {
    await SaveStore.ready;
    await SaveStore.adopt([META_KEY, SAVE_KEY]);
    Object.assign(meta, loadMeta());
    // 裝成 App 的才要求「不要自動清掉」：一般分頁要求的話 Firefox 會跳出詢問
    if (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches && navigator.storage && navigator.storage.persist) {
        navigator.storage.persist();
    }
    init();
}
