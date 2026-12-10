// 三選一：什麼時候抽、抽哪些（稀有度、放逐）、抽卡畫面與選了之後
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
import { ARMY_SCHOOL, BLESSINGS, DUO_SCHOOL, SCHOOLS, UNIT_SCHOOL, bl, blessIcon, blessTotalText, hasUlt, isClassSchool, noSchoolLearned, refreshRareTiers, schoolLearned, schoolSkillPending, skillId, syncUnitLevels, unitCardId, unitGainText, unitOfSchool, unitStacks } from './blessings.js';
import { metaVal, stats, upgradeLv } from './meta.js';
import { uiElements } from './camera.js';
import { BOOST_MAX_UNITS, BOOST_RIPPLE_SPEED, BoostEffect } from './effects.js';

// 平常的三選一靠升級（gainXp）；打完首領波另外送一次，固定有一張傳說
export function queueDraftIfDue() {
    const w = gameState.currentWave;
    // 首領的獎勵只給打贏的（src/arena.js）
    if (w <= 0 || w % CONFIG.wave.bossEvery !== 0 || gameState.duelResult !== 'won') return;
    if (gameState.pendingDraft) gameState.extraBossDrafts++;
    else queueDraft(true);
}

// 傳說只有打贏首領才拿得到（docs/core-design.md）：那一次整組都是傳說，bossChoices 張選一張，重抽照樣能用；一般升級、寶棺都不出傳說。
// 稀有祝福不進一般三選一，只有寶棺轉到「稀有」才出（要走去開寶棺才拿得到）。
// 抽得到的卡每張機率一樣，不偏向已經在走的流派：組什麼打法由玩家自己選卡決定
function randomPick(ids, n) {
    const pool = ids.slice(), out = [];
    while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    return out;
}
function draftOptionCount() {
    return CONFIG.draft.optionCount + metaVal('extraChoice');
}
// 這個職業抽得到的祝福：自己的流派，加上全軍通用的
function blessingInClass(id) {
    const s = BLESSINGS[id].school;
    // only：只有這個職業抽得到（全軍的傳說「大軍無疆」只對亡靈法師的三種兵設計過）
    if (BLESSINGS[id].only && BLESSINGS[id].only !== runClass()) return false;
    if (lockedByMeta(id)) return false;
    if (s === UNIT_SCHOOL) return !classDef().cardGrowth && classDef().cards.includes(BLESSINGS[id].unitCard);
    // 傳說不看下面兩條：那一派還沒學的話，拿了連入門卡一起學會（見 legendBringsIn）
    const legend = !!BLESSINGS[id].legendary;
    if (unitSchoolLocked(s) && !legend) return false;
    // 有招式的流派：招式卡拿了才出這一派其他的卡（拿到「血沼」卻還沒有血爆等於空卡）
    if (!BLESSINGS[id].skill && !legend && schoolSkillPending(s)) return false;
    if (BLESSINGS[id].needsSummon && !classCanSummon()) return false;
    // needsUlt：只對招式有用的卡（化身時間…），學會之前抽到等於空卡
    if (BLESSINGS[id].needsUlt && !hasUlt()) return false;
    // 成長全看卡片的職業：兩個流派都拿過才出（一邊都沒有的話，那張是把一條沒走的路接到另一條上，拿了等於空卡）
    if (s === DUO_SCHOOL) return BLESSINGS[id].duo.every(d => classDef().schools.includes(d) && !unitSchoolLocked(d) && (!classDef().cardGrowth || schoolLearned(d)));
    return s === ARMY_SCHOOL || classDef().schools.includes(s);
}
// 兵種流派（骷髏、巨熊…）：那種兵的召喚卡還沒學，整條流派（祝福、稀有、傳說）都不出，抽到等於空卡；雙流派傳說兩邊各看一次
// 成長全看卡片的職業不鎖：拿那個流派的卡就學會那種兵
function unitSchoolLocked(s) {
    if (classDef().cardGrowth) return false;
    const type = classDef().cards.find(t => UNIT_TYPES[t].school === s);
    return !!type && bl(unitCardId(type)) === 0;
}
// 首領一定是傳說三選一，不做保底、不動機率（docs/core-design.md 第 16 條），所以傳說不因為「那一派還沒學」就不出：
// 那一派還沒學的話，拿了連那一派的入門卡一起學會（有招式的流派是招式卡，帶兵職業的兵種流派是召喚卡），卡上多一行寫出來。
// 不這樣做的話，只走一派的人首領能選的傳說只剩那一派的一兩張：精靈只走森林之友，第一隻首領 2 張、第三隻起 0 張，三選一湊不滿
export function legendBringsIn(id) {
    const B = BLESSINGS[id], s = B.school;
    if (!B.legendary || !isClassSchool(s)) return [];
    const out = [];
    if (unitSchoolLocked(s)) out.push(unitCardId(classDef().cards.find(t => UNIT_TYPES[t].school === s)));
    if (schoolSkillPending(s)) out.push(skillId(s));
    return out;
}
// 職業專精裡有「解鎖」這張卡的項目、而且還沒買
function lockedByMeta(id) {
    const defs = classDef().metaUpgrades || {};
    return Object.keys(defs).some(k => defs[k].unlock === id && upgradeLv(runClass(), k) === 0);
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
    for (const t of TIER_ORDER.slice(TIER_ORDER.indexOf(tier))) if (out.length < count) out.push(...randomPick(draftPool(t), count - out.length));
    return out;
}
function rollDraftOptions(boss, tier) {
    const count = draftOptionCount();
    if (needsFirstUnit()) return randomPick(draftPool('common').filter(id => BLESSINGS[id].unitCard), count);
    // 成長全看卡片的職業還沒走上任何一條路：這一次只出職業自己流派的卡（招式卡、帶兵的卡、荒野這類練主角的卡）。
    // 全部隨機的話三選一可能連四次都是通用卡（經驗收割、堅甲），手上只有普攻，局外不點第 3～4 波就倒
    if (noSchoolLearned()) return randomPick(draftPool('common').filter(id => isClassSchool(BLESSINGS[id].school)), count);
    // 傳說都拿過了、或手上的流派還開不出那麼多張：剩下的位置用稀有、普通補
    if (boss) return tierDraftOptions('legend', CONFIG.draft.bossChoices + metaVal('bossChoice'));
    if (tier) return tierDraftOptions(tier, count);
    return randomPick(draftPool('common'), count);
}

export function noUnitLearned() { return classCanSummon() && !classDef().cards.some(t => !UNIT_TYPES[t].upgradeOnly && unitStacks(t) > 0); }
// 靠召喚卡帶兵的職業，一種兵都還沒學時這一次全是召喚卡（標題改講「選第一種兵」、重抽沒意義不給按）。
// 成長全看卡片的職業（cardGrowth）不走這條：每張卡都是正常隨機抽，兵種流派的卡自己會帶兵，選主角路線開局也行
function needsFirstUnit() { return !classDef().cardGrowth && noUnitLearned(); }
export function queueDraft(boss = false, tier = null) {
    const firstUnit = needsFirstUnit();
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
    // 兩個流派的頭像並排就講完了，不另外取名字：玩家只要看到「這張跟我在疊的兩條路有關」
    if (school === DUO_SCHOOL) return `<span class="school-chip duo-chip">${BLESSINGS[id].duo.map(schoolBadgeHtml).join('')}</span>`;
    const S = SCHOOLS[school];
    return `<span class="school-chip" style="--school:${S.color}">${schoolBadgeHtml(school)}<span>${S.name}</span></span>`;
}

// 層數：一律畫成進度條＋「3/6」。上限 3 層跟 15 層都放得下，同一個畫面不會一張是點、一張是條。
// highlightNext：三選一的卡上，選了會亮起來的那一格在閃
function levelHtml(cur, max, highlightNext) {
    const next = highlightNext && cur < max ? `<span class="lv-next" style="left:${cur / max * 100}%;width:${100 / max}%"></span>` : '';
    return `<span class="lv"><span class="lv-bar"><span class="lv-fill" style="width:${cur / max * 100}%"></span>${next}</span><span class="lv-num">${cur}/${max}</span></span>`;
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
        const gains = [...legendBringsIn(id).map(x => `連同學會「${BLESSINGS[x].name}」`), unitGainText(id)].filter(Boolean);
        card.innerHTML = `${tierTag}${schoolChipHtml(id)}${iconHtml(blessIcon(id), 'icon card-icon')}<span class="draft-name">${b.name}</span>${levelHtml(bl(id), b.max, true)}<span class="draft-desc">${b.desc(b)}${gains.map(g => `<span class="unit-gain">${g}</span>`).join('')}</span>`;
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
    uiElements.rerollBtn.disabled = !canReroll();
    const boss = !!gameState.pendingDraft.boss;
    uiElements.draftTitle.textContent = gameState.pendingDraft.firstUnit ? '選第一種兵' : boss ? '首領的傳說' : '選擇祝福';
    uiElements.draftScreen.classList.toggle('boss-reward', boss);
}
function canReroll() {
    return gameState.rerollsLeft > 0 && !gameState.pendingDraft.firstUnit;
}

export function openDraft() {
    if (!gameState.pendingDraft) return;
    gameState.draftOpen = true;
    renderDraftCards();
    showScreen(uiElements.draftScreen, true);
    Sfx.play(gameState.pendingDraft.boss ? 'comboMilestone' : 'draft');
    updateUI();
}

export function rerollDraft() {
    if (!gameState.pendingDraft || !canReroll()) return;
    gameState.rerollsLeft--;
    gameState.pendingDraft.options = rollDraftOptions(gameState.pendingDraft.boss, gameState.pendingDraft.tier);
    renderDraftCards();
    Sfx.play('draft');
    updateUI();
}

// 放逐：這張整局不再出現，原位換一張同稀有度的新卡
export function pickBlessing(id) {
    if (!gameState.pendingDraft || !gameState.pendingDraft.options.includes(id)) return;
    for (const x of [...legendBringsIn(id), id]) {
        gameState.blessings[x] = bl(x) + 1;
        // 新學會的兵種：下一格就生第一隻，不用等一整個間隔
        if (BLESSINGS[x].unitCard && bl(x) === 1) gameState.summonTimers[BLESSINGS[x].unitCard] = Infinity;
    }
    gameState.run.picks++;
    const learned = classDef().cardGrowth && unitOfSchool(BLESSINGS[id].school);
    if (learned && unitStacks(learned) === 1) gameState.summonTimers[learned] = Infinity;
    // 有些祝福讓兵種跟著主角升得更快（戰士的軍餉）：拿到當下就補上該有的等級
    syncUnitLevels();
    const picks = stats().picks[runClass()] || (stats().picks[runClass()] = {});
    picks[id] = (picks[id] || 0) + 1;
    if (BLESSINGS[id].legendary) stats().legends[id] = true;
    refreshRareTiers();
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
    // 還有排隊的：打贏首領那一次（整組傳說）先，寶棺開出的整組稀有度再來，升級累積的接著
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
function blessTotalDesc(id) { return blessTotalText(id, bl(id)); }
export function renderBlessingDetail(container) {
    const ids = Object.keys(BLESSINGS).filter(id => bl(id) > 0);
    container.innerHTML = ids.length === 0 ? '<span class="empty-note">還沒有祝福</span>' : ids.map(id => {
        const B = BLESSINGS[id], lv = bl(id);
        // 層數固定在名字下面一行（同永久強化）：跟名字擠一行的話，名字長、格子多的會被擠下去，每列長得不一樣
        const tier = blessingTier(id);
        return `<div class="bless-row${tier === 'common' ? '' : ` tier-${tier}`}">${iconHtml(blessIcon(id))}<div class="bless-text"><div class="bless-name">${B.name}</div><div class="bless-lv">${levelHtml(lv, B.max, false)}</div><div class="bless-effect">${blessTotalDesc(id)}</div></div></div>`;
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

