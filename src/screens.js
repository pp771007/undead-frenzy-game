// 畫面切換：標題／遊玩中、確認框、職業玩法介紹、選職業、永久強化、放逐、詛咒選單
import { SaveStore } from './storage.js';
import { iconHtml } from './icons.js';
import { CLASSES, META_GLOBAL } from './registry.js';
import { stageOf } from './config.js';
import { gameState, meta } from './state.js';
import { camera } from './view.js';
import { Sfx } from './sfx.js';
import { ensureMusicPlaying, isWorldFrozen, setLoopLastTime } from './app.js';
import { COMPATIBLE_SAVE_VERSIONS, SAVE_KEY, loadGameState, resetGame, restoreSummonsFromLoad, setupNewRun, togglePause } from './runlog.js';
import { startTutorialIfNeeded, updateUI } from './hud.js';
import { TIER_LABELS, blessingTier, openDraft, schoolBadgeHtml } from './draft.js';
import { closeLbCongrats, closeLeaderboard, lbPending } from './records.js';
import { CURSES, VICTORY_CRYSTALS, curseCrystalMult } from './rules.js';
import { DEFAULT_CLASS, UNIT_TYPES, classUnlocked, selectedClass } from './classes.js';
import { ARMY_SCHOOL, BLESSINGS, SCHOOLS, blessIcon } from './blessings.js';
import { CRYSTALS_PER_BOSS, CRYSTALS_PER_THIEF, CRYSTALS_PER_WAVE, META_UPGRADES, achievements, checkAchievements, metaScopes, metaVal, saveMeta, stats, upgradeCost, upgradeDefs, upgradeLevels, upgradeLv, upgradeSpent } from './meta.js';
import { resizeCanvas, uiElements } from './camera.js';

// ---------- 畫面切換：標題 / 遊玩中，以及疊在上面的視窗 ----------
export let appScreen = 'loading';
export function showScreen(el, show) {
    el.style.display = show ? 'flex' : 'none';
}

export let confirmAction = null;
export function setConfirmAction(value) { confirmAction = value; }
export function showConfirm(title, text, yesLabel, onYes) {
    uiElements.confirmTitle.textContent = title;
    uiElements.confirmText.textContent = text;
    uiElements.confirmYes.textContent = yesLabel;
    confirmAction = onYes;
    showScreen(uiElements.confirmDialog, true);
}

function peekSave() {
    try {
        const s = JSON.parse(SaveStore.get(SAVE_KEY));
        if (s && COMPATIBLE_SAVE_VERSIONS.includes(s.saveVersion)) return s;
    } catch { /* 存檔壞了就當沒有存檔 */ }
    return null;
}

export function refreshTitle() {
    const save = peekSave();
    uiElements.titleContinueBtn.classList.toggle('hidden', !save);
    if (save) uiElements.titleContinueBtn.innerHTML = `${iconHtml('play', 'icon btn-icon')}繼續 · 第 ${stageOf(save.currentWave + 1)} 波`;
    uiElements.titleStartBtn.classList.toggle('btn-gold', !save);
    uiElements.titleStartBtn.classList.toggle('btn-green', !!save);
    const curse = Math.min(meta.curseSelected || 0, meta.curseUnlocked || 0);
    // 選了幾級詛咒寫在開始遊戲旁邊的詛咒鈕上，按開始之前一眼看得到
    uiElements.titleCurseLabel.textContent = curse > 0 ? `詛咒 ${curse}` : '詛咒';
    uiElements.titleCurseBtn.classList.toggle('hidden', !(meta.curseUnlocked > 0));
    renderClassPicker();
    // 首頁不放名次、通關次數、最快紀錄：各職業的成績在排行榜裡看
    uiElements.titleCrystals.innerHTML = `${iconHtml('gold')}${meta.crystals}`;
    uiElements.titleMetaBtn.classList.toggle('can-upgrade', canBuyAnyMeta());
}

export function showTitle() {
    // 標題背景畫的是 gameState：不清掉的話上一局的怪會留在背景，
    // 震動值也只在遊戲更新時才衰減，離開那一下在震的話背景會一直抖。
    // 開新局（resetGame）與繼續（loadGameState）都會重建狀態，存檔不受影響
    setupNewRun();
    appScreen = 'title';
    gameState.isPaused = false;
    uiElements.hud.classList.add('hidden');
    [uiElements.gameOverScreen, uiElements.pauseMenu, uiElements.draftScreen, uiElements.victoryScreen].forEach(el => showScreen(el, false));
    showScreen(uiElements.titleScreen, true);
    refreshTitle();
    // 收掉遊戲中墊的那一筆歷史，標題畫面按返回才會照常離開
    if (history.state && history.state.inGame) history.back();
}

// 手機的返回鍵 / 返回手勢：遊戲中先墊一筆歷史，按返回只會觸發 popstate（拿來暫停），不會直接離開頁面
function armBackButton() {
    if (!(history.state && history.state.inGame)) history.pushState({ inGame: true }, '');
}
export function handleBackButton() {
    if (appScreen !== 'playing') return;
    armBackButton();
    // 結算上面疊的排行榜視窗：一次收一層，上榜恭喜收掉時照樣用預設名字登錄
    if (uiElements.classGuide.style.display === 'flex') { closeClassGuide(); return; }
    if (lbPending) { closeLbCongrats(); return; }
    if (uiElements.lbDetail.style.display === 'flex') { showScreen(uiElements.lbDetail, false); return; }
    if (uiElements.lbScreen.style.display === 'flex') { closeLeaderboard(); return; }
    if (gameState.gameOver) { showTitle(); return; }
    if (isWorldFrozen()) return;
    if (uiElements.confirmDialog.style.display === 'flex') { showScreen(uiElements.confirmDialog, false); return; }
    togglePause();
}

export function enterPlaying() {
    appScreen = 'playing';
    armBackButton();
    showScreen(uiElements.titleScreen, false);
    uiElements.hud.classList.remove('hidden');
    resizeCanvas();
    setLoopLastTime(performance.now());
    ensureMusicPlaying();
    startTutorialIfNeeded();
    updateUI();
    if (gameState.pendingDraft) openDraft();
}

export function startNewRun() {
    const id = selectedClass();
    const begin = () => {
        // 已經玩過的人（新手教學走完了）不補跳亡靈法師的介紹
        const seen = (meta.classGuideSeen || {})[id] || (id === DEFAULT_CLASS && meta.tutorialDone);
        if (!seen) {
            meta.classGuideSeen = { ...(meta.classGuideSeen || {}), [id]: true };
            saveMeta();
            openClassGuide(id, () => { resetGame(); enterPlaying(); });
            return;
        }
        resetGame(); enterPlaying();
    };
    const save = peekSave();
    if (save && save.currentWave > 0) showConfirm('開始新的一局？', `打到第 ${stageOf(save.currentWave + 1)} 波的進度會被覆蓋`, '開始', begin);
    else begin();
}

// ---------- 職業玩法介紹 ----------
// 標題的「玩法介紹」、暫停選單的「職業玩法」、第一次用某個職業開局時自動跳出來。
// 只講「這個職業跟別人哪裡不一樣」：怎麼變強、要注意什麼；三張卡各一句、大招一句。重點字用 <b>
// 沒有兵的職業（武僧）寫 schools：每個流派一句，圖示用流派的圖示
const CLASS_GUIDES = {
    necro: {
        rules: ['拿到骷髏、眼魔、怨靈流派的卡，就<b>學會那種兵、自己一直補</b>；同一種拿越多，兵越多越強', '每張卡只強化卡上寫的那種兵：<b>專心養一兩種兵</b>', '法師很脆，<b>躲在大軍後面、邊走邊打</b>'],
        schools: {
            skel: '近戰主力，便宜又耐打',
            eye: '遠程射擊，躲在後排輸出',
            wraith: '光環讓身邊的怪變慢，陣亡時爆炸',
            mage: '魂彈和新星，不靠兵：<b>邊走邊打</b>',
        },
    },
    warrior: {
        rules: ['士兵跟著你<b>排成陣型</b>，面向你移動的方向；背後挨打傷害加倍', '士兵越打越老練：<b>保住老兵比補新兵重要</b>', '四個流派四種走法，<b>先帶兵或先學招式</b>'],
        schools: {
            shieldwall: '擋血彈、拉仇恨：<b>站定</b>',
            phalanx: '越過盾牌刺擊：<b>迎上去推進</b>',
            crossbow: '射程長：<b>邊退邊射</b>',
            berserk: '練你自己的大劍，怒氣滿了狂怒：<b>衝進怪堆</b>',
        },
    },
    druid: {
        rules: ['學了聖林的卡，林地裡就會<b>定時長出新的橡樹</b>', '野獸守著最近的橡樹，離林地越遠越弱：<b>待在林地附近打</b>', '橡樹和野獸活得越久長得越大（最多 3 階）'],
        schools: {
            grove: '林地裡定時長出會長大的橡樹：<b>守著林地</b>',
            pack: '快，成群包圍',
            bear: '慢但血厚，擋在最前面；學會野性化身',
            wild: '練你自己的荊棘種子，纏住小怪：<b>邊走邊撒</b>',
        },
    },
    vampire: {
        rules: ['怪掉的是<b>血珠</b>：撿到就補血，也算經驗', '打倒的怪有機會<b>站起來變成眷屬</b>，保留原本的能力', '<b>白天會被曬傷</b>、眷屬變弱；<b>入夜</b>轉化變多、眷屬變強', '靈泉是聖水，<b>別站進去</b>'],
        schools: {
            bloodmagic: '定時花一點自己的血炸開身邊：<b>站在怪堆裡</b>',
            kin: '打倒的怪站起來跟你打：<b>遇到什麼怪就帶什麼兵</b>',
            bats: '一大群吸血蝙蝠，吸到的血回給你',
            night: '學會血月，立刻入夜、全軍狂暴：<b>等天黑</b>',
        },
    },
    elf: {
        rules: ['<b>移動中射速 +60%</b>，停下來就沒了', '射程全職業最遠，但很脆：<b>別讓怪圍住</b>'],
        schools: {
            windrunner: '跑著射出的青箭越射越痛，學會箭雨：<b>一直跑</b>',
            trapper: '停下來就往怪腳下彈捕獸夾：<b>停一下、再走</b>',
            moonlight: '地上漂著一圈月光，站進去灼燒怪、射出月光矛：<b>站進月光</b>',
            wildfriends: '靈狐、鷹輪流加入，數量少但很強',
        },
    },
    rogue: {
        rules: ['飛刀<b>一次射兩隻</b>；血量低於一成的怪被打中<b>直接處決</b>', '金色準星是<b>目標</b>：殺掉時追你的怪<b>追丟</b>，下一刀<b>伏擊 ×4</b>', '四個流派四種走法，<b>先學那一派的招式</b>'],
        schools: {
            venomschool: '走過的路留下毒跡，繞回去毒跡變深：<b>繞著怪群轉圈</b>',
            bladedance: '身邊一圈刀光旋風，怪越多圈越大：<b>鑽進怪群</b>',
            sleevebow: '站著裝袖箭，一邁步扇形齊射：<b>停一停、走一步</b>',
            kusarigama: '鐮刀勾住大怪，跑遠拉直鐵鏈割怪：<b>勾住了拉開距離</b>',
        },
    },
    monk: {
        rules: ['<b>沒有手下</b>：拳影自動打向身邊的怪，你只管走位', '每打中一下連擊 +1，越高越痛；<b>被打中連擊歸零</b>', '四個流派四種走法，<b>先學那一派的招式</b>', '身邊沒怪時站著不動會<b>入定</b>回血'],
        schools: {
            external: '拳影把怪打飛去撞別的怪：<b>往怪堆裡打</b>',
            lightfoot: '走過的路留下會出拳的殘影：<b>一直走</b>',
            hardstyle: '學會十八羅漢陣，練到後來<b>直接走進怪群</b>',
            qigong: '站定蓄氣，一走動就轟出去：<b>停一下再走</b>',
        },
    },
};
let classGuideThen = null;
export function openClassGuide(id = selectedClass(), then = null) {
    const C = CLASSES[id], G = CLASS_GUIDES[id];
    if (!C || !G) { if (then) then(); return; }
    classGuideThen = then;
    uiElements.cgPortrait.src = C.portrait;
    uiElements.cgName.textContent = C.title === C.name ? C.name : `${C.name} · ${C.title}`;
    uiElements.cgTagline.textContent = C.tagline;
    uiElements.cgRules.innerHTML = G.rules.map(r => `<li>${r}</li>`).join('');
    // 照職業的流派順序列：帶兵的派顯示那種兵的圖，練主角的派顯示流派圖示
    uiElements.cgCards.innerHTML = C.schools.filter(s => G.schools[s]).map(s => {
        const unit = C.cards.find(t => UNIT_TYPES[t].school === s);
        const img = unit ? UNIT_TYPES[unit].img : SCHOOLS[s].img;
        const pic = img ? `<img src="${img}" alt="">` : iconHtml(SCHOOLS[s].icon);
        return `<div class="cg-card">${pic}<div><b>${SCHOOLS[s].name}</b><span>${G.schools[s]}</span></div></div>`;
    }).join('');
    uiElements.cgOkBtn.textContent = then ? '開始' : '知道了';
    showScreen(uiElements.classGuide, true);
}
export function closeClassGuide() {
    showScreen(uiElements.classGuide, false);
    const then = classGuideThen;
    classGuideThen = null;
    if (then) then();
}

// ---------- 標題畫面選職業：一排頭像，選中的金框；還沒解鎖的暗下來壓一個鎖，點了說怎麼解鎖 ----------
function renderClassPicker() {
    const sel = selectedClass();
    uiElements.titleHero.src = CLASSES[sel].portrait;
    const ids = Object.keys(CLASSES);
    uiElements.classPicker.classList.toggle('hidden', ids.length < 2);
    uiElements.classPicker.innerHTML = ids.map(id => {
        const ok = classUnlocked(id);
        return `<button class="class-pick${id === sel ? ' on' : ''}${ok ? '' : ' locked'}" data-class="${id}" aria-label="${CLASSES[id].name}"><img src="${CLASSES[id].portrait}" alt="">${ok ? '' : iconHtml('lock')}</button>`;
    }).join('');
    showClassInfo(sel);
}
// 職業名＋一句話；還沒解鎖的換成鎖＋解鎖條件，玩法介紹鈕藏起來（那顆開的是目前選的職業，不是這個）
function showClassInfo(id) {
    const ok = classUnlocked(id);
    const a = ok ? null : achievements().find(x => x.id === CLASSES[id].unlock);
    uiElements.className.innerHTML = `${ok ? '' : iconHtml('lock')}${CLASSES[id].title}`;
    uiElements.classInfo.textContent = ok ? CLASSES[id].tagline : `解鎖：${a ? a.desc : ''}`;
    uiElements.classGuideBtn.classList.toggle('hidden', !ok);
}
export function pickClass(id) {
    if (!CLASSES[id]) return;
    if (!classUnlocked(id)) {
        showClassInfo(id);
        Sfx.play('deny');
        return;
    }
    meta.classSel = id;
    saveMeta();
    Sfx.play('click');
    // 標題背景也是一局：換成新職業的樣子。鏡頭留在原地繼續飄，不然開新局會把它拉回原點、整片地面跳一下
    const camX = camera.x, camY = camera.y;
    setupNewRun();
    camera.x = camX; camera.y = camY;
    refreshTitle();
}

export function continueRun() {
    if (!loadGameState()) { refreshTitle(); return; }
    restoreSummonsFromLoad();
    enterPlaying();
}

let metaReturnTo = 'title';
export function openMeta(returnTo) {
    metaReturnTo = returnTo;
    metaClassTab = META_GLOBAL;
    renderMeta();
    showScreen(uiElements.metaScreen, true);
}
export function closeMeta() {
    showScreen(uiElements.metaScreen, false);
    if (metaReturnTo === 'title') refreshTitle();
    uiElements.gameoverMetaBtn.classList.toggle('can-upgrade', canBuyAnyMeta());
}
// 「有東西買得起」的提示只看通用與選定職業：沒在玩的職業買得起不算（不然幾乎永遠在發光）
export function canBuyAnyMeta() {
    return [META_GLOBAL, selectedClass()].some(scope => Object.keys(upgradeDefs(scope)).some(id => upgradeLv(scope, id) < upgradeDefs(scope)[id].max && meta.crystals >= upgradeCost(scope, id)));
}
// 全部退還（同吸血鬼倖存者）：通用與每個職業的專精一起，結晶全數退回，可以換一套搭配再試
function metaRefundTotal() {
    let back = 0;
    for (const scope of metaScopes()) for (const id of Object.keys(upgradeDefs(scope))) back += upgradeSpent(scope, id);
    return back;
}
export function refundMeta() {
    const back = metaRefundTotal();
    if (back <= 0) return;
    meta.crystals += back;
    meta.upgrades = {};
    meta.classUpgrades = {};
    saveMeta();
    Sfx.play('pick');
    renderMeta();
}

// 強化畫面現在看哪一組：通用（打開時）或某個職業
export let metaClassTab = META_GLOBAL;
export function setMetaClassTab(value) { metaClassTab = value; }
// 名字講「是什麼」（全軍傷害），下面那行講「多少」：還沒買寫每級多少，買了寫「目前 → 下一級」，買滿寫目前的總量。
// 只有一級的（復活、多一張卡…）沒有數字可比，照寫一句說明
function metaRowHtml(scope, id, m) {
    const lv = upgradeLv(scope, id), maxed = lv >= m.max, cost = upgradeCost(scope, id);
    const pips = Array.from({ length: m.max }, (_, i) => `<span class="pip ${i < lv ? 'on' : ''}"></span>`).join('');
    const btn = maxed
        ? '<button class="btn btn-dark" disabled>已滿</button>'
        : `<button class="btn btn-gold" data-meta="${scope}:${id}" ${meta.crystals < cost ? 'disabled' : ''}><span class="price">${iconHtml('gold')}${cost}</span></button>`;
    const amount = m.max <= 1 || !m.total ? m.desc(m)
        : lv === 0 ? `每級 ${m.total(m, 1)}`
            : maxed ? `<b>${m.total(m, lv)}</b>`
                : `<b>${m.total(m, lv)}</b><span class="meta-next">→ ${m.total(m, lv + 1)}</span>`;
    // 等級格子固定在名字下面自己一行：跟名字擠同一行的話，名字長、格子多的那幾列會被擠到下一行，每列長得不一樣
    return `<div class="meta-row">${iconHtml(m.icon)}<div class="meta-info"><div class="meta-name">${m.name}</div><div class="pips meta-pips">${pips}</div><div class="meta-desc">${amount}</div></div>${btn}</div>`;
}
// 這一組現在買得起幾個（分頁上的紅色數字：一眼看到哪裡有東西可買）
function affordableCount(scope) {
    const defs = upgradeDefs(scope);
    return Object.keys(defs).filter(id => upgradeLv(scope, id) < defs[id].max && meta.crystals >= upgradeCost(scope, id)).length;
}
const META_GROUPS = [['power', '變強'], ['tools', '選卡與保命']];
export function renderMeta() {
    uiElements.metaCrystals.innerHTML = `${iconHtml('gold')}${meta.crystals}`;
    uiElements.metaEarn.innerHTML = `<span>${iconHtml('skull')}每打完一段怪海 +${CRYSTALS_PER_WAVE}</span><span>${iconHtml('boss')}首領 +${CRYSTALS_PER_BOSS}</span><span>${iconHtml('sack')}竊賊 +${CRYSTALS_PER_THIEF}</span><span>${iconHtml('crown')}通關 +${VICTORY_CRYSTALS}</span>`;
    uiElements.metaRefundBtn.disabled = metaRefundTotal() <= 0;
    // 一排分頁：通用＋每個職業（頭像＋名字，沒解鎖的上鎖、點不了），只列選中那一組
    const badge = scope => { const n = affordableCount(scope); return n ? `<b class="meta-tab-count">${n}</b>` : ''; };
    const tabs = `<button class="achv-tab achv-subtab meta-tab-all${metaClassTab === META_GLOBAL ? ' on' : ''}" data-meta-cls="${META_GLOBAL}">${iconHtml('metaShared', 'icon tab-icon')}<div>通用</div>${badge(META_GLOBAL)}</button>` +
        Object.keys(CLASSES).map(cls => {
            const ok = classUnlocked(cls), C = CLASSES[cls];
            return `<button class="achv-tab achv-subtab${cls === metaClassTab ? ' on' : ''}" data-meta-cls="${cls}" ${ok ? '' : 'disabled'}><img src="${C.portrait}" alt="">${ok ? '' : iconHtml('lock', 'icon tab-lock')}<div>${C.name}</div>${ok ? badge(cls) : ''}</button>`;
        }).join('');
    const defs = Object.entries(upgradeDefs(metaClassTab));
    // 通用分兩區：直接加數值的「變強」，跟改變怎麼選卡、會不會倒的「選卡與保命」；職業分頁只有一區，最後接放逐
    const body = metaClassTab === META_GLOBAL
        ? META_GROUPS.map(([g, title]) => `<div class="meta-group meta-group-${g}">${title}</div>` + defs.filter(([, m]) => m.group === g).map(([id, m]) => metaRowHtml(metaClassTab, id, m)).join('')).join('')
        : defs.map(([id, m]) => metaRowHtml(metaClassTab, id, m)).join('') + metaBanHtml(metaClassTab);
    uiElements.metaList.innerHTML = `<div class="meta-class-tabs">${tabs}</div>` + body;
    // 選中的分頁捲到看得見的地方（職業多，一排放不下）
    const bar = uiElements.metaList.querySelector('.meta-class-tabs'), on = bar.querySelector('.on');
    if (on) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
}
// ---------- 放逐：局外先選好，這個職業每局都不會抽到那幾張（張數 = 通用的「放逐格」等級） ----------
// 傳說不能放逐：每種一局只出一次、首領波固定一張，是要期待的東西，不是要排除的雜訊
// 畫面：上面一排放逐格（已經放逐的卡，點一下取消；還沒買的格子上鎖）→ 流派分頁 → 一列列祝福（圖示、名字、效果、這個職業拿過幾次）。
// 只有圖示和名字的話根本不知道該放逐哪張；「拿過幾次」讓人一眼找到自己從來不拿的那幾張
const BAN_ALL = 'all';
let banCls = null, banTab = BAN_ALL;
export function setBanTab(value) { banTab = value; }
function banSlots() { return metaVal('banish'); }
export function bannedBlessings(cls) { return ((meta.banned || {})[cls] || []).filter(id => BLESSINGS[id]).slice(0, banSlots()); }
export function banCandidates(cls) {
    const C = CLASSES[cls], canSummon = C.cards.some(t => !UNIT_TYPES[t].upgradeOnly);
    return Object.keys(BLESSINGS).filter(id => {
        const B = BLESSINGS[id];
        return !B.legendary && !(B.needsSummon && !canSummon) && (B.school === ARMY_SCHOOL || C.schools.includes(B.school));
    });
}
function banSchoolsOf(cls) { return [...CLASSES[cls].schools, ARMY_SCHOOL]; }
function banSchoolLabel(s) {
    return s === ARMY_SCHOOL ? `${iconHtml('summon', 'icon school-img')}<span>全軍</span>` : `${schoolBadgeHtml(s)}<span>${SCHOOLS[s].name}</span>`;
}
function blessPickCount(cls, id) { return ((stats().picks || {})[cls] || {})[id] || 0; }
// 強化畫面職業分頁裡的入口：已經放逐的卡縮成小圖排在說明裡，沒買「放逐格」時講怎麼拿到
function metaBanHtml(cls) {
    const n = banSlots(), list = bannedBlessings(cls);
    if (n <= 0) return `<div class="meta-row ban-entry locked">${iconHtml('banish')}<div class="meta-info"><div class="meta-name">放逐</div><div class="meta-desc">在「通用」買「放逐格」，就能讓不想要的祝福不再出現</div></div></div>`;
    const preview = list.length ? `<span class="ban-preview">${list.map(id => iconHtml(blessIcon(id))).join('')}</span>` : '還沒放逐任何祝福';
    return `<div class="meta-row ban-entry">${iconHtml('banish')}<div class="meta-info"><div class="meta-name">放逐</div><div class="meta-desc">${preview}</div></div>` +
        `<button class="btn btn-gold" data-ban-open>選擇<span class="price">${list.length}/${n}</span></button></div>`;
}
export function openBan(cls) {
    banCls = cls;
    banTab = BAN_ALL;
    renderBan();
    // 換頁不疊頁：強化畫面先收起來，按完成再回去
    showScreen(uiElements.metaScreen, false);
    showScreen(uiElements.banScreen, true);
}
export function closeBan() {
    showScreen(uiElements.banScreen, false);
    renderMeta();
    showScreen(uiElements.metaScreen, true);
}
function banRowHtml(id, list, full) {
    const B = BLESSINGS[id], on = list.includes(id), tier = blessingTier(id), picks = blessPickCount(banCls, id);
    const tag = tier === 'common' ? '' : `<span class="ban-tier">${TIER_LABELS[tier]}</span>`;
    return `<button class="meta-row ban-row${on ? ' banned' : ''}${tier === 'rare' ? ' rare' : ''}" data-ban="${id}" ${!on && full ? 'disabled' : ''}>${iconHtml(blessIcon(id))}` +
        `<div class="meta-info"><div class="meta-name"><span class="nm">${B.name}</span>${tag}</div><div class="meta-desc">${B.desc(B)}</div></div>` +
        `<span class="ban-picks${picks ? '' : ' never'}">${picks ? `拿過<b>${picks}</b>次` : '沒拿過'}</span>${on ? iconHtml('banish', 'icon ban-mark') : ''}</button>`;
}
export function renderBan() {
    const cls = banCls, n = banSlots(), max = META_UPGRADES.banish.max, list = bannedBlessings(cls), full = list.length >= n;
    uiElements.banClass.innerHTML = `<img src="${CLASSES[cls].portrait}" alt="">${CLASSES[cls].name}`;
    let slots = '';
    for (let i = 0; i < max; i++) {
        if (i < list.length) slots += `<button class="ban-slot filled" data-unban="${list[i]}">${iconHtml(blessIcon(list[i]))}<span class="ban-slot-name">${BLESSINGS[list[i]].name}</span><span class="ban-x">✕</span></button>`;
        else if (i < n) slots += '<div class="ban-slot empty"><span class="ban-slot-name">空格</span></div>';
        else slots += `<div class="ban-slot locked">${iconHtml('lock')}<span class="ban-slot-name">買第 ${i + 1} 格</span></div>`;
    }
    uiElements.banSlots.innerHTML = `<div class="ban-slot-row">${slots}</div>` +
        `<div class="ban-slot-note${full ? ' full' : ''}">${full ? '放滿了：點上面的格子可以取消' : '點下面的祝福放進格子'}</div>`;
    const ids = banCandidates(cls);
    const tabs = [BAN_ALL, ...banSchoolsOf(cls)].map(s => {
        const count = s === BAN_ALL ? 0 : list.filter(id => BLESSINGS[id].school === s).length;
        const label = s === BAN_ALL ? '<span>全部</span>' : banSchoolLabel(s);
        return `<button class="achv-tab ban-tab${s === banTab ? ' on' : ''}" data-ban-tab="${s}">${label}${count ? `<b class="ban-tab-count">${count}</b>` : ''}</button>`;
    }).join('');
    uiElements.banTabs.innerHTML = tabs;
    // 同一個流派裡普通的在前、稀有的在後；「全部」分頁每個流派一個小標題
    const order = id => blessingTier(id) === 'rare' ? 1 : 0;
    const shown = banTab === BAN_ALL ? banSchoolsOf(cls) : [banTab];
    uiElements.banList.innerHTML = shown.map(s => {
        const rows = ids.filter(id => BLESSINGS[id].school === s).sort((a, b) => order(a) - order(b)).map(id => banRowHtml(id, list, full)).join('');
        if (!rows) return '';
        return (banTab === BAN_ALL ? `<div class="ban-group-title">${banSchoolLabel(s)}</div>` : '') + rows;
    }).join('');
}
export function toggleBan(id) {
    const list = bannedBlessings(banCls);
    const next = list.includes(id) ? list.filter(x => x !== id) : list.length < banSlots() ? [...list, id] : list;
    meta.banned = { ...meta.banned, [banCls]: next };
    saveMeta();
    Sfx.play('click');
    renderBan();
}
export function buyMeta(key) {
    const [scope, id] = key.split(':');
    const m = upgradeDefs(scope)[id];
    if (!m || upgradeLv(scope, id) >= m.max) return;
    const cost = upgradeCost(scope, id);
    if (meta.crystals < cost) return;
    meta.crystals -= cost;
    upgradeLevels(scope)[id] = upgradeLv(scope, id) + 1;
    saveMeta();
    checkAchievements(true);
    Sfx.unlock();
    Sfx.play('upgrade');
    renderMeta();
}

// ---------- 詛咒選單 ----------
export function renderCurse() {
    const unlocked = meta.curseUnlocked || 0;
    const sel = Math.min(meta.curseSelected || 0, unlocked);
    uiElements.curseLevel.textContent = sel;
    uiElements.curseMult.innerHTML = `${iconHtml('gold')}×${curseCrystalMult(sel).toFixed(1)}`;
    uiElements.curseMinus.disabled = sel <= 0;
    uiElements.cursePlus.disabled = sel >= unlocked;
    uiElements.curseList.innerHTML = CURSES.map((c, i) => {
        const locked = i >= unlocked;
        const cls = locked ? 'locked' : (i < sel ? 'on' : '');
        return `<div class="curse-row ${cls}"><span class="lv">${i + 1}</span>${iconHtml(locked ? 'lock' : c.icon)}<div class="meta-desc">${c.desc}</div></div>`;
    }).join('');
}
export function stepCurse(d) {
    meta.curseSelected = Math.max(0, Math.min(meta.curseUnlocked || 0, (meta.curseSelected || 0) + d));
    saveMeta();
    renderCurse();
}

