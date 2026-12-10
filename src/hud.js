// 介面：新手提示、計時器、狀態列與兵種頭像列的更新
import { iconHtml } from './icons.js';
import { gameState, inputState, meta } from './state.js';
import { distanceSq } from './util.js';
import { canvas, ctx, view } from './view.js';
import { spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { ensureMusicPlaying } from './app.js';
import { COUNTDOWN_SECONDS } from './render.js';
import { showGameOver } from './runlog.js';
import { showConfirm, showScreen } from './screens.js';
import { tryAutoUltimate, updateDelayedHits } from './skills.js';
import { countRemainingMonsters, startStage, updateSpawner, waveLabel } from './waves.js';
import { boneRise, boneRiseSpot } from './necro-skills.js';
import { updateAltarSlow } from './relics.js';
import { curseCrystalMult } from './rules.js';
import { DEFAULT_CLASS, UNIT_TYPES, classDef, runClass } from './classes.js';
import { BLESSINGS, bl, hasUlt, summonCap, summonEvery, unitStacks, xpToNext } from './blessings.js';
import { ACHV_CHECK_EVERY, CRYSTALS_PER_BOSS, CRYSTALS_PER_THIEF, CRYSTALS_PER_WAVE, checkAchievements, saveMeta, stats } from './meta.js';
import { uiElements } from './camera.js';
import { drawOutlinedText, tidyNumbers } from './canvas-text.js';

let achvCheckTimer = 0;
// ---------- 新手提示（只在第一局）：只教移動，走動一小段就收掉、第一波才開始倒數 ----------
// 召喚是自動的、選卡畫面自己看得懂；撿經驗在第一波結束時用橫幅講（見 ORB_HINT_MIN）
const TUTORIAL_MOVE_DIST = 60;
// 搖桿示意畫在畫面這個高度：主角站在正中間，畫高一點提示字會壓在主角身上
const TUTORIAL_HINT_Y = 0.76;
export let tutorial = null;
export function setTutorial(value) { tutorial = value; }
export function tutorialHolding() { return !!tutorial && gameState.currentWave === 0; }
export function startTutorialIfNeeded() {
    // 新手教學教的是亡靈法師（第一次玩一定是它，其他職業要解鎖）
    if (meta.tutorialDone || gameState.currentWave > 0 || !gameState.player || runClass() !== DEFAULT_CLASS) return;
    tutorial = { start: { ...gameState.player.pos } };
}
export function updateTutorial() {
    if (!tutorial || !gameState.player) return;
    if (distanceSq(gameState.player.pos, tutorial.start) > TUTORIAL_MOVE_DIST * TUTORIAL_MOVE_DIST) {
        tutorial = null;
        meta.tutorialDone = true;
        saveMeta();
    }
}

export function drawTutorial() {
    if (!tutorial) return;
    const t = performance.now() / 1000;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    {
        const cx = view.cssW / 2, cy = view.cssH * TUTORIAL_HINT_Y;
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = 'rgba(233, 196, 106, 0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy, JOYSTICK_RADIUS, 0, Math.PI * 2); ctx.stroke();
        const kx = cx + Math.sin(t * 2.2) * JOYSTICK_RADIUS * 0.7;
        ctx.fillStyle = 'rgba(233, 196, 106, 0.9)';
        ctx.beginPath(); ctx.arc(kx, cy, 18, 0, Math.PI * 2); ctx.fill();
        drawOutlinedText('按住畫面拖曳移動', cx, cy - JOYSTICK_RADIUS - 18, 20, '#f4ecd8');
    }
    ctx.restore();
}

// 戰場凍住時（首領戰倒下的收場）也要走：橫幅是畫面的一部分，不是戰場
export function updateBanner(deltaTime) {
    if (!gameState.banner) return;
    gameState.banner.life -= deltaTime;
    // 出場動畫照「出現了多久」算：橫幅長短不一，用 bannerDuration - life 推算的話長橫幅一開始會被放大好幾倍
    gameState.banner.age = (gameState.banner.age || 0) + deltaTime;
    if (gameState.banner.life <= 0) gameState.banner = gameState.bannerQueue.shift() || null;
}
export function updateTimers(deltaTime) {
    // 新手提示還沒走完前，第一波不開始倒數
    if (tutorialHolding()) return;
    updateSpawner(deltaTime);
    // 大招冷卻只在開戰中走：波與波之間沒有怪，冷卻在空檔裡跑完的話，開戰第一秒怪還在遠處就放掉了
    if (!gameState.betweenWaves) gameState.ultCooldown = Math.max(0, gameState.ultCooldown - deltaTime);
    tryAutoUltimate();
    updateDelayedHits(deltaTime);
    gameState.reviveShield = Math.max(0, (gameState.reviveShield || 0) - deltaTime);
    // 波與波之間沒有怪打，狂暴不扣時間：不會白白耗在空檔裡
    if (!gameState.betweenWaves) gameState.frenzyTimer = Math.max(0, gameState.frenzyTimer - deltaTime);
    if (!gameState.betweenWaves) gameState.wardTimer = Math.max(0, (gameState.wardTimer || 0) - deltaTime);
    updateAltarSlow(deltaTime);
    achvCheckTimer -= deltaTime;
    if (achvCheckTimer <= 0) { achvCheckTimer = ACHV_CHECK_EVERY; checkAchievements(); }
    updateBanner(deltaTime);
    if (gameState.betweenWaves && gameState.currentWave >= 0) {
        const before = Math.ceil(gameState.timeToNextWave);
        gameState.timeToNextWave -= deltaTime;
        const after = Math.ceil(gameState.timeToNextWave);
        if (after !== before && after >= 1 && after <= COUNTDOWN_SECONDS) Sfx.play('tick');
        if (gameState.timeToNextWave <= 0) {
            startStage();
        }
        gameState.timeToNextWave = Math.max(0, gameState.timeToNextWave);
    }
}

export function showMessage(msg, duration = 2000) {
    if (gameState.messageTimeout) { clearTimeout(gameState.messageTimeout); }
    uiElements.messageArea.textContent = msg;
    uiElements.messageArea.style.display = 'block';
    gameState.messageTimeout = setTimeout(() => {
        uiElements.messageArea.style.display = 'none';
        gameState.messageTimeout = null;
    }, duration);
}

// 生一隻兵：召喚卡的自動生產（updateSummonProduction）、開局就帶的兵都走這裡
export function spawnUnit(type) {
    const U = UNIT_TYPES[type], SummonClass = U.Cls(), unit = gameState.units[type];
    const level = unit.level;
    if (U.summon) {
        stats().summons++;
        U.summon(level);
        gameState.totalSummons[type]++;
        return;
    }
    {
        // 破土：骷髏從身邊最近的怪腳下鑽出來（附近沒怪就照舊）
        const rise = type === 'SkeletonWarrior' && bl('boneRise') ? boneRiseSpot(gameState.player) : null;
        const spawnPos = rise ? { x: rise.pos.x, y: rise.pos.y } : gameState.player.getSummonPosition();
        const summon = new SummonClass(spawnPos.x, spawnPos.y, level, gameState.player);
        // 傳說「巨骨」：骷髏每第 N 隻是巨人
        if (type === 'SkeletonWarrior' && bl('giantBones')) {
            gameState.giantTick = (gameState.giantTick || 0) + 1;
            if (gameState.giantTick % BLESSINGS.giantBones.per === 0) { summon.giant = true; summon.refreshStats(); }
        }
        gameState.summons.push(summon);
        stats().summons++;
        if (rise) boneRise(summon);
        else spawnParticles(spawnPos.x, spawnPos.y, '#7E57C2', 12, 70, 0.5);
        gameState.totalSummons[type]++;
        unit.count++;
    }
}
// 某個兵種升一級：跟著主角等級（syncUnitLevels）、或寶棺開出來的
export function levelUpUnit(type) {
    const unit = gameState.units[type];
    unit.level++;
    if (classDef().onUpgrade) classDef().onUpgrade(type);
    gameState.summons.forEach(s => {
        if (s.isAlive && s.config.type === type) {
            s.levelUp();
            spawnParticles(s.pos.x, s.pos.y, '#FFD54F', 5, 50, 0.4);
        }
    });
}


export function handleCanvasPointerDown(event) {
    if (gameState.isPaused || inputState.isPointerDown) return;
    if (event.target !== canvas) return;

    event.preventDefault();
    inputState.isPointerDown = true;
    inputState.pointerId = event.pointerId;
    canvas.setPointerCapture(event.pointerId);

    const pos = getPointerPosition(event);
    inputState.pointerStartPos = pos;
    inputState.pointerCurrentPos = pos;
    inputState.movementVector = { x: 0, y: 0 };
    ensureMusicPlaying();
}

export function handleCanvasPointerMove(event) {
    if (gameState.isPaused || !inputState.isPointerDown || event.pointerId !== inputState.pointerId) return;
    if (event.target !== canvas) return;


    const pos = getPointerPosition(event);
    inputState.pointerCurrentPos = pos;
    const deltaX = inputState.pointerCurrentPos.x - inputState.pointerStartPos.x;
    const deltaY = inputState.pointerCurrentPos.y - inputState.pointerStartPos.y;
    const len = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    if (len > JOYSTICK_RADIUS) {
        // 浮動搖桿：拉出半徑外時底座跟著手指拖過去。底座固定的話，手指拉遠之後要反方向走得先拉回原點，轉向慢半拍
        inputState.pointerStartPos = { x: pos.x - deltaX / len * JOYSTICK_RADIUS, y: pos.y - deltaY / len * JOYSTICK_RADIUS };
    }
    if (len > JOYSTICK_DEADZONE) {
        // 搖桿：拉越遠走越快，拉到半徑外就是全速
        const mag = Math.min(1, len / JOYSTICK_RADIUS);
        inputState.movementVector = { x: deltaX / len * mag, y: deltaY / len * mag };
    } else {
        inputState.movementVector = { x: 0, y: 0 };
    }
}

// 虛擬搖桿（CSS px）
const JOYSTICK_RADIUS = 50;
const JOYSTICK_DEADZONE = 6;
export function drawJoystick() {
    if (!inputState.isPointerDown) return;
    const s = inputState.pointerStartPos, c = inputState.pointerCurrentPos;
    const dx = c.x - s.x, dy = c.y - s.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const k = len > JOYSTICK_RADIUS ? JOYSTICK_RADIUS / len : 1;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(s.x, s.y, JOYSTICK_RADIUS, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = '#E1BEE7';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#CE93D8';
    ctx.beginPath(); ctx.arc(s.x + dx * k, s.y + dy * k, 20, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}

export function handleCanvasPointerUp(event) {
    if (!inputState.isPointerDown || event.pointerId !== inputState.pointerId) return;


    inputState.isPointerDown = false;
    inputState.movementVector = { x: 0, y: 0 };
    canvas.releasePointerCapture(event.pointerId);
    inputState.pointerId = null;
}

function getPointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    const clientX = event.clientX;
    const clientY = event.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
}


let lastShownLevel = 0;
export function updateUI() {
    const p = gameState.player;
    if (p) {
        // 持續回血、曬傷是一格一格的小數：顯示時進位（還沒歸零就不會顯示 0）
        setTextIfChanged(uiElements.playerHealthInfo, `${Math.ceil(p.currentHealth)}/${Math.round(p.maxHealth)}`);
        const ratio = p.maxHealth > 0 ? p.currentHealth / p.maxHealth : 0;
        setStyleIfChanged(uiElements.hpFill, 'width', `${Math.round(ratio * 100)}%`);
    }

    // 等級與經驗條：升級那一下跳一下
    const lv = gameState.heroLevel;
    setTextIfChanged(uiElements.levelInfo, `Lv ${lv}`);
    if (lv > lastShownLevel && lastShownLevel > 0 && !uiElements.levelInfo.classList.contains('bump')) uiElements.levelInfo.classList.add('bump');
    lastShownLevel = lv;
    setStyleIfChanged(uiElements.xpFill, 'width', `${Math.floor(Math.min(1, gameState.xp / xpToNext(lv)) * 100)}%`);
    updateUltChip();
    updateUnitRoster();

    // 波次之間顯示「即將來的那一波」，不是剛打完的那一波
    const holding = tutorialHolding();
    const secs = Math.ceil(gameState.timeToNextWave);
    if (gameState.betweenWaves) {
        setTextIfChanged(uiElements.waveInfo, waveLabel(gameState.currentWave + 1));
        setTextIfChanged(uiElements.timerInfo, holding ? '先熟悉操作' : `${secs} 秒後開戰`);
    } else {
        setTextIfChanged(uiElements.waveInfo, waveLabel(gameState.currentWave));
        setTextIfChanged(uiElements.timerInfo, `剩餘 ${countRemainingMonsters()}`);
    }
    uiElements.wavePlate.classList.toggle('urgent', gameState.betweenWaves && !holding && secs <= COUNTDOWN_SECONDS);

}

// updateUI 每格都跑。寫進 DOM 就算內容一模一樣，瀏覽器也要重新排版、重畫那一塊 ——
// 量過：每格無條件重寫介面，整個瀏覽器多吃約三成顆 CPU 核心，比畫整個戰場還多。所以一律變了才寫
// 左上角的大招冷卻圈：圈越滿越快放，最後 ULT_SOON 秒閃，放出去那一下彈一下。沒拿大招卡就不顯示；
// 冷卻畫在主角身上的職業（ultimate.onHero，亡靈法師的新星）也不顯示
const ULT_SOON = 1;
function updateUltChip() {
    const el = uiElements.ultChip, on = hasUlt() && !!gameState.player && !classDef().ultimate.onHero;
    el.classList.toggle('hidden', !on);
    if (!on) return;
    const U = classDef().ultimate;
    if (el.dataset.icon !== U.icon) { el.dataset.icon = U.icon; el.innerHTML = iconHtml(U.icon); }
    const cd = gameState.ultCooldown, max = gameState.ultCooldownMax || 1;
    const fill = String(Math.round((1 - Math.min(1, cd / max)) * 100));
    if (el.dataset.fill !== fill) { el.dataset.fill = fill; el.style.setProperty('--fill', `${fill}%`); }
    el.classList.toggle('soon', cd > 0 && cd <= ULT_SOON && !gameState.betweenWaves);
}
// 頭像對準圖的哪裡：[左右 %, 上下 %, 放大 %]（CSS background-position／size：左右加大 = 圖往左移、上下減小 = 圖往下移，可以超過 0～100）。每種兵在 UNIT_TYPES 的 face 各自寫（圖的構圖都不同：
// 站著的角色頭在上方正中、側身的四腳動物頭在右上、圖示整張放）；沒寫的照這組
const UNIT_FACE_DEFAULT = [50, 15, 125];
// 左邊的兵種頭像（只列學會的兵）：現在幾隻／最多幾隻；沒滿時頭像上的暗色像時鐘一樣轉回來，轉完補一隻，補到時彈一下
function updateUnitRoster() {
    const el = uiElements.unitRoster;
    const types = gameState.player ? classDef().cards.filter(t => !UNIT_TYPES[t].upgradeOnly && unitStacks(t) > 0) : [];
    const key = types.join(',');
    if (el.dataset.types !== key) {
        el.dataset.types = key;
        el.innerHTML = types.map(t => {
            const [x, y, zoom] = UNIT_TYPES[t].face || UNIT_FACE_DEFAULT;
            return `<div class="hud-chip unit-badge" data-type="${t}"><span class="unit-face"><span class="unit-pic" style="background-image:url(${UNIT_TYPES[t].img});background-position:${x}% ${y}%;background-size:${zoom}% auto"></span></span><span class="unit-count"></span></div>`;
        }).join('');
    }
    el.classList.toggle('hidden', !types.length);
    for (const b of el.children) {
        const t = b.dataset.type, n = unitStacks(t), cap = summonCap(t, n), count = gameState.units[t].count;
        setTextIfChanged(b.lastChild, `${count}/${cap}`);
        b.classList.toggle('full', count >= cap);
        b.classList.toggle('empty', count === 0);
        // 滿了、或職業說現在召不了（計時停在「隨時可以補」）就不蓋暗色
        const wait = count >= cap ? 0 : Math.round((1 - Math.min(1, (gameState.summonTimers[t] || 0) / summonEvery(t, n))) * 100);
        if (b.dataset.wait !== String(wait)) { b.dataset.wait = wait; b.firstChild.style.setProperty('--wait', `${wait}%`); }
        const last = +b.dataset.count;
        if (count > last) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
        b.dataset.count = count;
    }
}
export function flashUltChip() {
    const el = uiElements.ultChip;
    el.classList.remove('cast');
    void el.offsetWidth;
    el.classList.add('cast');
}
function setTextIfChanged(el, text) {
    text = tidyNumbers(text);
    if (el.textContent !== text) el.textContent = text;
}
function setStyleIfChanged(el, prop, value) {
    if (el.style[prop] !== value) el.style[prop] = value;
}

// 撐過的波數：波次之間代表這一波已經清完；打到一半就只算到上一波
export function getSurvivedWaves() {
    return Math.max(0, gameState.betweenWaves ? gameState.currentWave : gameState.currentWave - 1);
}
// 結算明細：結晶是怎麼算出來的（跟 getRunReward 同一套數字）
export function renderRewardDetail(survived) {
    const bosses = gameState.totalKills.Boss || 0, mult = curseCrystalMult();
    let html = `<span>${iconHtml('skull')}怪海 ${survived} 段 ×${CRYSTALS_PER_WAVE}<b>+${survived * CRYSTALS_PER_WAVE}</b></span>`;
    if (bosses > 0) html += `<span>${iconHtml('boss')}首領 ${bosses} 隻 ×${CRYSTALS_PER_BOSS}<b>+${bosses * CRYSTALS_PER_BOSS}</b></span>`;
    const thieves = gameState.totalKills.Thief || 0;
    if (thieves > 0) html += `<span>${iconHtml('sack')}竊賊 ${thieves} 隻 ×${CRYSTALS_PER_THIEF}<b>+${thieves * CRYSTALS_PER_THIEF}</b></span>`;
    if (mult > 1) html += `<span>${iconHtml('curse')}詛咒<b>×${mult.toFixed(1)}</b></span>`;
    // 成就的結晶達成當下就入帳了，這裡只是列出來，不算進 getRunReward
    if (gameState.achvCount > 0) html += `<span>${iconHtml('trophy')}成就 ${gameState.achvCount} 個<b>+${gameState.achvCrystals}</b></span>`;
    uiElements.finalRewardDetail.innerHTML = html;
}

export function getRunReward() {
    return Math.round((getSurvivedWaves() * CRYSTALS_PER_WAVE + (gameState.totalKills.Boss || 0) * CRYSTALS_PER_BOSS + (gameState.totalKills.Thief || 0) * CRYSTALS_PER_THIEF) * curseCrystalMult());
}

export function endRunFromPause() {
    showConfirm('結束這局？', `結算並獲得 ${getRunReward()} 金幣`, '結束', () => {
        showScreen(uiElements.pauseMenu, false);
        gameState.isPaused = false;
        gameState.gameOver = true;
        showGameOver('quit');
    });
}

