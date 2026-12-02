// 三選一：什麼時候抽、抽哪些（流派權重、稀有度、放逐）、抽卡畫面與選了之後
import { iconHtml } from './icons.js';
import { CONFIG } from './config.js';
import { gameState } from './state.js';
import { distanceSq } from './util.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { saveGameState } from './runlog.js';
import { showScreen } from './screens.js';
import { updateUI } from './hud.js';
import { UNIT_TYPES, classDef, runClass } from './classes.js';
import { ARMY_SCHOOL, BLESSINGS, DUO_SCHOOL, SCHOOLS, ULT_CARD_WEIGHT, ULT_SCHOOL, UNIT_CARD_WEIGHT, UNIT_SCHOOL, bl, blessIcon, compoundTotal, hasUlt, rareLv, refreshRareTiers, schoolPoints, syncUnitLevels, unitCardId, unitGainText, unitOfSchool, unitStacks } from './blessings.js';
import { metaVal, stats } from './meta.js';
import { uiElements } from './camera.js';
import { BOOST_MAX_UNITS, BOOST_RIPPLE_SPEED, BoostEffect } from './effects.js';

// 平常的三選一靠升級（gainXp）；打完首領波另外送一次，固定有一張傳說
export function queueDraftIfDue() {
    const w = gameState.currentWave;
    if (w <= 0 || w % CONFIG.wave.bossEvery !== 0) return;
    if (gameState.pendingDraft) gameState.extraBossDrafts++;
    else queueDraft(true);
}

// 首領波：三張裡固定一張傳說（還有沒拿過的才給），放在隨機位置；一般升級不出傳說（金色要打贏首領、或寶棺轉到才有，才珍貴）。
// 每次再有 RARE_CHANCE 機率把一張換成稀有祝福（一局約 17 次三選一，平均看到四張稀有卡）。
// 偏向已經在走的流派：該流派每有 1 層，抽中的權重 +DRAFT_SCHOOL_WEIGHT（封頂 DRAFT_WEIGHT_MAX 倍），稀有卡也一樣。
// 完全隨機的話 27 張平均攤開，一局組不出一套打法
const RARE_CHANCE = 0.25;
const DRAFT_SCHOOL_WEIGHT = 0.4;
const DRAFT_WEIGHT_MAX = 3;
function draftWeight(id) {
    if (BLESSINGS[id].school === DUO_SCHOOL) return DRAFT_WEIGHT_MAX;
    if (BLESSINGS[id].school === UNIT_SCHOOL) return UNIT_CARD_WEIGHT;
    if (BLESSINGS[id].school === ULT_SCHOOL) return ULT_CARD_WEIGHT;
    return Math.min(DRAFT_WEIGHT_MAX, 1 + DRAFT_SCHOOL_WEIGHT * schoolPoints(BLESSINGS[id].school));
}
function weightedPick(ids, n) {
    const pool = ids.slice(), out = [];
    while (out.length < n && pool.length) {
        const w = pool.map(draftWeight);
        let r = Math.random() * w.reduce((a, b) => a + b, 0);
        let i = 0;
        while (i < pool.length - 1 && (r -= w[i]) > 0) i++;
        out.push(pool.splice(i, 1)[0]);
    }
    return out;
}
function draftOptionCount() {
    return CONFIG.draft.optionCount + metaVal('extraChoice');
}
// 這個職業抽得到的祝福：自己的流派，加上全軍通用的
function blessingInClass(id) {
    const s = BLESSINGS[id].school;
    if (s === UNIT_SCHOOL) return !classDef().cardGrowth && classDef().cards.includes(BLESSINGS[id].unitCard);
    if (s === ULT_SCHOOL) return BLESSINGS[id].ultCard === runClass();
    if (unitSchoolLocked(s)) return false;
    if (BLESSINGS[id].needsSummon && !classCanSummon()) return false;
    // needsUlt：只對大招有用的卡（化身時間…），拿到大招卡之前抽到等於空卡
    if ((BLESSINGS[id].needsUlt || s === classDef().ultSchool) && !hasUlt()) return false;
    if (s === DUO_SCHOOL) return BLESSINGS[id].duo.every(d => classDef().schools.includes(d) && rareLv(d) >= 1);
    return s === ARMY_SCHOOL || classDef().schools.includes(s);
}
// 兵種流派（骷髏、巨熊…）：那種兵的召喚卡還沒學，整條流派（祝福、稀有、傳說）都不出，抽到等於空卡。
// 雙流派傳說不用另外擋：它要兩邊的稀有祝福都拿到才出，稀有祝福已經被這裡擋住
// 成長全看卡片的職業不鎖：拿那個流派的卡就學會那種兵
function unitSchoolLocked(s) {
    if (classDef().cardGrowth) return false;
    const type = classDef().cards.find(t => UNIT_TYPES[t].school === s);
    return !!type && bl(unitCardId(type)) === 0;
}
// 這個職業有沒有「花錢召喚」的卡（全是修練卡的武僧沒有）
export function classCanSummon() { return classDef().cards.some(t => !UNIT_TYPES[t].upgradeOnly); }
// 三種稀有度：普通、稀有（藍）、傳說（金）
export function blessingTier(id) { const B = BLESSINGS[id]; return B.legendary ? 'legend' : B.rare ? 'rare' : 'common'; }
export function draftPool(tier) {
    return Object.keys(BLESSINGS).filter(id => bl(id) < BLESSINGS[id].max && blessingTier(id) === tier
        && blessingInClass(id) && !gameState.banished.includes(id));
}
// 寶棺轉到「傳說」「稀有」：整組都是那個稀有度，不夠湊滿時往下一階補
const TIER_ORDER = ['legend', 'rare', 'common'];
function tierDraftOptions(tier, count) {
    const out = [];
    for (const t of TIER_ORDER.slice(TIER_ORDER.indexOf(tier))) if (out.length < count) out.push(...weightedPick(draftPool(t), count - out.length));
    return out;
}
function rollDraftOptions(boss, tier) {
    const count = draftOptionCount();
    // 一種兵都還沒學：這一次三選一全是召喚卡（成長全看卡片的職業：每種兵的流派各出一張）
    if (noUnitLearned() && classDef().cardGrowth) return classDef().cards.map(unitTypeSchoolCard).filter(Boolean);
    if (noUnitLearned()) return weightedPick(draftPool('common').filter(id => BLESSINGS[id].unitCard), count);
    if (tier) return tierDraftOptions(tier, count);
    const legend = boss ? weightedPick(draftPool('legend'), 1)[0] : null;
    const rare = Math.random() < RARE_CHANCE ? weightedPick(draftPool('rare'), 1)[0] : null;
    const special = [legend, rare].filter(Boolean);
    const options = weightedPick(draftPool('common'), count - special.length);
    for (const id of special) options.splice(Math.floor(Math.random() * (options.length + 1)), 0, id);
    return options;
}

export function noUnitLearned() { return classCanSummon() && !classDef().cards.some(t => !UNIT_TYPES[t].upgradeOnly && unitStacks(t) > 0); }
function unitTypeSchoolCard(type) {
    if (UNIT_TYPES[type].upgradeOnly) return null;
    return weightedPick(draftPool('common').filter(id => BLESSINGS[id].school === UNIT_TYPES[type].school), 1)[0] || null;
}
// firstUnit：一種兵都還沒學，這一次全是召喚卡（標題改講「選第一種兵」、重抽沒意義不給按）
export function queueDraft(boss = false, tier = null) {
    const firstUnit = noUnitLearned();
    const options = rollDraftOptions(boss, tier);
    if (options.length > 0) gameState.pendingDraft = { options, boss, firstUnit, tier };
}
// 多給一次三選一：已經有一次在等就排隊（tier：整組都是那個稀有度）
export function grantDraft(tier) {
    if (!gameState.pendingDraft) { queueDraft(false, tier); return; }
    if (tier) gameState.tierDrafts.push(tier);
    else gameState.extraDrafts++;
}

// 重抽是整局共用的次數（同吸血鬼倖存者）：開局 REROLLS_PER_RUN 次＋永久強化「重抽次數」，每打倒一隻首領再補 REROLLS_PER_BOSS 次。
// 不用靈魂買：原本每次 20、40、60 魂而且下一次抽卡又從 20 起算，後期一波收入上千，等於想刷幾次就刷幾次，選卡沒有重量
export const REROLLS_PER_RUN = 2;
export const REROLLS_PER_BOSS = 1;

// 卡片上的流派標籤：頭像＋名字。不放流派進度點：跟名字下面「這張卡的等級」的點長得一樣、玩家看不懂；
// 卡片上的流派標籤：看一眼就知道這張跟自己在疊的流派合不合
export function schoolBadgeHtml(school) {
    const S = SCHOOLS[school];
    return S.img ? `<img class="school-img" src="${S.img}" alt="">` : iconHtml(S.icon, 'icon school-img');
}
export const TIER_LABELS = { rare: '稀有', legend: '傳說' };
function schoolChipHtml(id) {
    const school = BLESSINGS[id].school;
    if (school === ARMY_SCHOOL) return `<span class="school-chip">${iconHtml('summon', 'icon school-img')}<span>全軍</span></span>`;
    if (school === UNIT_SCHOOL) return `<span class="school-chip">${iconHtml('summon', 'icon school-img')}<span>召喚</span></span>`;
    if (school === ULT_SCHOOL) return '<span class="school-chip"><span>大招</span></span>';
    // 兩個流派的頭像並排就講完了，不另外取名字：玩家只要看到「這張跟我在疊的兩條路有關」
    if (school === DUO_SCHOOL) return `<span class="school-chip duo-chip">${BLESSINGS[id].duo.map(schoolBadgeHtml).join('')}</span>`;
    const S = SCHOOLS[school];
    return `<span class="school-chip" style="--school:${S.color}">${schoolBadgeHtml(school)}<span>${S.name}</span></span>`;
}

function blessingPips(id, highlightNext) {
    const cur = bl(id), max = BLESSINGS[id].max;
    let html = '';
    for (let i = 0; i < max; i++) {
        const cls = i < cur ? 'pip on' : (highlightNext && i === cur ? 'pip next' : 'pip');
        html += `<span class="${cls}"></span>`;
    }
    return html;
}

export function renderDraftCards() {
    const box = uiElements.draftCards;
    box.innerHTML = '';
    box.classList.toggle('four', gameState.pendingDraft.options.length === 4);
    gameState.pendingDraft.options.forEach(id => {
        const b = BLESSINGS[id];
        const card = document.createElement('button');
        const tier = blessingTier(id);
        card.className = `draft-card panel${tier === 'common' ? '' : ` tier-${tier}`}`;
        const tierTag = tier === 'common' ? '' : `<span class="card-tier">${TIER_LABELS[tier]}</span>`;
        card.innerHTML = `${tierTag}${schoolChipHtml(id)}${iconHtml(blessIcon(id), 'icon card-icon')}<span class="draft-name">${b.name}</span><span class="pips">${blessingPips(id, true)}</span><span class="draft-desc">${b.desc(b)}${unitGainText(id) ? `<span class="unit-gain">${unitGainText(id)}</span>` : ''}</span>`;
        // 用 pointerup 不用 click：另一隻手指還按著搖桿時瀏覽器不會合成 click。
        // 不用 pointerdown，是因為祝福選了收不回來，按下去還能滑開反悔
        // 觸控的 pointerup 一定回到按下的那張卡（隱式捕捉），所以要自己看放開時手指還在不在卡上
        card.addEventListener('pointerup', (e) => {
            const r = card.getBoundingClientRect();
            if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) pickBlessing(id);
        });
        box.appendChild(card);
    });
    uiElements.rerollBtn.innerHTML = `${iconHtml('reroll', 'icon btn-icon')}重抽<span class="price">×${gameState.rerollsLeft}</span>`;
    uiElements.rerollBtn.disabled = gameState.rerollsLeft <= 0 || !!gameState.pendingDraft.firstUnit;
    uiElements.draftTitle.textContent = gameState.pendingDraft.firstUnit ? '選第一種兵' : '選擇祝福';
}

export function openDraft() {
    if (!gameState.pendingDraft) return;
    gameState.draftOpen = true;
    renderDraftCards();
    showScreen(uiElements.draftScreen, true);
    Sfx.play('draft');
    updateUI();
}

export function rerollDraft() {
    if (!gameState.pendingDraft || gameState.rerollsLeft <= 0 || gameState.pendingDraft.firstUnit) return;
    gameState.rerollsLeft--;
    gameState.pendingDraft.options = rollDraftOptions(gameState.pendingDraft.boss, gameState.pendingDraft.tier);
    renderDraftCards();
    Sfx.play('draft');
    updateUI();
}

// 放逐：這張整局不再出現，原位換一張同稀有度的新卡
export function pickBlessing(id) {
    if (!gameState.pendingDraft || !gameState.pendingDraft.options.includes(id)) return;
    gameState.blessings[id] = bl(id) + 1;
    gameState.run.picks++;
    // 新學會的兵種：下一格就生第一隻，不用等一整個間隔
    if (BLESSINGS[id].unitCard && bl(id) === 1) gameState.summonTimers[BLESSINGS[id].unitCard] = Infinity;
    const learned = classDef().cardGrowth && unitOfSchool(BLESSINGS[id].school);
    if (learned && unitStacks(learned) === 1) gameState.summonTimers[learned] = Infinity;
    // 有些祝福讓兵種跟著主角升得更快（戰士的軍餉）：拿到當下就補上該有的等級
    syncUnitLevels();
    const picks = stats().picks[runClass()] || (stats().picks[runClass()] = {});
    picks[id] = (picks[id] || 0) + 1;
    if (BLESSINGS[id].legendary) stats().legends[id] = true;
    refreshRareTiers();
    if (id === 'vitality' && gameState.player) {
        gameState.player.maxHealth += BLESSINGS.vitality.per;
        gameState.player.currentHealth = gameState.player.maxHealth;
    }
    gameState.summons.forEach(s => { if (s.isAlive) s.refreshStats(); });
    if (gameState.player) showPickFeedback(id);
    closeDraft();
}
// 這張卡強化到誰：召喚卡與兵種流派的卡 → 那種兵；全軍 → 全部召喚物；雙流派 → 兩邊的兵；其他（法師、新星、大招…）→ 主角。
// 場上沒有那種兵（都陣亡了）也落回主角，名字一定飄得出來
function boostTargets(id) {
    const B = BLESSINGS[id], cards = classDef().cards;
    const types = B.unitCard ? [B.unitCard]
        : B.school === ARMY_SCHOOL ? cards
        : B.school === DUO_SCHOOL ? cards.filter(t => B.duo.includes(UNIT_TYPES[t].school))
        : cards.filter(t => UNIT_TYPES[t].school === B.school);
    const want = new Set(types.filter(t => !UNIT_TYPES[t].upgradeOnly));
    const units = gameState.summons.filter(s => s.isAlive && want.has(s.config.type));
    return units.length ? units : [gameState.player];
}
const BOOST_DEFAULT_COLOR = '#FFD54F';
function boostColor(id) {
    const B = BLESSINGS[id], s = B.unitCard ? UNIT_TYPES[B.unitCard].school : B.school;
    return (SCHOOLS[s] && SCHOOLS[s].color) || BOOST_DEFAULT_COLOR;
}
function showPickFeedback(id) {
    const p = gameState.player, color = boostColor(id);
    const targets = boostTargets(id).sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos)).slice(0, BOOST_MAX_UNITS);
    let cx = 0, cy = 0;
    for (const t of targets) {
        gameState.visualEffects.push(new BoostEffect(t, color, Math.sqrt(distanceSq(t.pos, p.pos)) / BOOST_RIPPLE_SPEED));
        cx += t.pos.x; cy += t.pos.y;
    }
    cx /= targets.length; cy /= targets.length;
    spawnParticles(cx, cy, color, 24, 120, 0.7, 3);
    spawnFloatText(cx, cy - 26, BLESSINGS[id].name, color, 16, 1.4, blessIcon(id));
}
// 選了或跳過之後：收起畫面，還有排隊的祝福就接著開
function closeDraft() {
    gameState.pendingDraft = null;
    gameState.draftOpen = false;
    showScreen(uiElements.draftScreen, false);
    // 還有排隊的：首領波那一次（有傳說）先，寶棺開出的整組稀有度再來，升級累積的接著
    if (gameState.extraBossDrafts > 0) {
        gameState.extraBossDrafts--;
        queueDraft(true);
    } else if (gameState.tierDrafts.length > 0) {
        queueDraft(false, gameState.tierDrafts.shift());
    } else if (gameState.extraDrafts > 0) {
        gameState.extraDrafts--;
        queueDraft();
    }
    Sfx.play('pick');
    saveGameState();
    updateUI();
    if (gameState.pendingDraft) openDraft();
}

// 暫停選單：每個祝福疊了幾層、加起來的實際效果
function blessTotalDesc(id) {
    const B = BLESSINGS[id], lv = bl(id);
    const cdPer = B.compound ? 1 - (1 - (B.cdPer || 0)) ** lv : (B.cdPer || 0) * lv;
    return (B.totalDesc || B.desc)({ ...B, per: compoundTotal(B, lv), cdPer });
}
export function renderBlessingDetail(container) {
    const ids = Object.keys(BLESSINGS).filter(id => bl(id) > 0);
    container.innerHTML = ids.length === 0 ? '<span class="empty-note">還沒有祝福</span>' : ids.map(id => {
        const B = BLESSINGS[id], lv = bl(id);
        const pips = Array.from({ length: B.max }, (_, i) => `<span class="pip ${i < lv ? 'on' : ''}"></span>`).join('');
        // 層數格子固定在名字下面一行（同永久強化）：跟名字擠一行的話，名字長、格子多的會被擠下去，每列長得不一樣
        const tier = blessingTier(id);
        return `<div class="bless-row${tier === 'common' ? '' : ` tier-${tier}`}">${iconHtml(blessIcon(id))}<div class="bless-text"><div class="bless-name">${B.name}</div><div class="pips">${pips}</div><div class="bless-effect">${blessTotalDesc(id)}</div></div></div>`;
    }).join('');
}

export function renderBlessingList(container) {
    container.innerHTML = blessingChipsHtml(gameState.blessings);
}
// levels：{ 祝福 id: 層數 }（這一局的，或排行榜上存下來的）
export function blessingChipsHtml(levels) {
    const ids = Object.keys(BLESSINGS).filter(id => levels[id] > 0);
    return ids.length === 0 ? '<span class="empty-note">還沒有祝福</span>' : ids.map(id =>
        `<span class="bless-chip">${iconHtml(blessIcon(id))}${BLESSINGS[id].name}${levels[id] > 1 ? `<b>${levels[id]}</b>` : ''}</span>`).join('');
}

