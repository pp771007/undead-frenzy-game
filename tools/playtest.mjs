// 自動遊玩：在無頭瀏覽器裡快轉打完整局（手動呼叫 updateGame，不等畫面），印出每一波的數據。
// 用法：node tools/playtest.mjs <遊戲網址> [human|still] [標籤] [職業 id，預設 necro] > logs/xxx.log
//   human：像真人 —— 地上的預警圈、首領蓄力、血彈要 REACT 秒後才反應，每 DECIDE 秒重新決定往哪走，打得正熱就放新星；
//          沒有要閃的東西時走去拿戰場遺跡（祭壇／靈泉／寶棺），再來才是撿靈魂
//   still：站著不動，只有被包圍才放新星（量「不會走位的玩家」撐到哪）
// 兩種都每 0.5 秒把錢花光（升級鈕發光就升級，否則隨機召喚），祝福挑自己在疊的流派、有傳說先拿傳說
// —— 花錢比真人快，但選卡、走位、召喚搭配都比真人粗糙得多：機器人打得到的地方，會玩的人只會更遠。
// 需要 playwright（npm i playwright）；遊戲要先用 npm run dev 跑起來（開發伺服器才會把模組匯出的名字掛到 window，見 src/main.js）。
// 直接讀寫遊戲的變數與函式（gameState、updateGame、trySummon…），遊戲裡改名的話這裡要跟著改。
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL = process.argv[2];
const POLICY = process.argv[3] || 'human';
const TAG = process.argv[4] || '-';
const CLASS = process.argv[5] || 'necro';
// 環境變數 PICK=smart|random|first：祝福怎麼挑（見迴圈裡的說明）；META=0～1 或 zero|half|max：開局的局外強化花掉全部點滿總價的幾成（見下面買的方式）
const PICK = process.env.PICK || 'smart';
const META = process.env.META || 'zero';
const META_SET = process.env.META_SET || '';
// FOCUS=流派 id：只走這個流派（量「每個流派單獨走能不能過」）。這個流派的卡（含傳說）先拿，沒有才照 smart 挑
const FOCUS = process.env.FOCUS || '';
// CURSE=數字：開局選的詛咒等級（量「後期再難一點，哪些打法還撐得住」）
const CURSE = +(process.env.CURSE || 0);
// ENDLESS=1：通關後接著打無盡模式到死。局外點滿時多數打法都過得了第 50 波，「過或不過」分不出強弱，撐到第幾波才分得出
const ENDLESS = process.env.ENDLESS === '1';
if (!URL) { console.error('usage: node tools/playtest.mjs <url> [human|still] [tag]'); process.exit(1); }

// 錄影：VIDEO=輸出的 mp4 路徑、VIDEO_WAVES=12,30,49（打到這幾波時各錄一段）、VIDEO_SECONDS=每段幾秒（預設 30）。
// 平常快轉不畫畫面；到了這幾波改成跟著畫面一格一格跑、照常畫，最後只把這幾段剪出來接在一起（要 ffmpeg）。
// 用來親眼看機器人怎麼打：只看數字的話，走位的毛病（被包圍站著不動、不去打遠程怪）看不出來
const VIDEO = process.env.VIDEO || '';
const VIDEO_WAVES = (process.env.VIDEO_WAVES || '').split(',').filter(Boolean).map(Number);
const VIDEO_SECONDS = +(process.env.VIDEO_SECONDS || 30);
// VIDEO_DUEL=1：那幾波等到首領戰開始才開錄（怪海那段不錄）
const VIDEO_DUEL = process.env.VIDEO_DUEL === '1';
const VIEW = { width: 420, height: 860 };
const browser = await chromium.launch({ headless: true });
const videoDir = VIDEO ? mkdtempSync(join(tmpdir(), 'playtest-video-')) : null;
const context = await browser.newContext({ viewport: VIEW, ...(VIDEO ? { recordVideo: { dir: videoDir, size: VIEW } } : {}) });
// SEED=整數：Math.random 換成固定種子的亂數。比兩種設定時用同一批種子（同樣的抽卡、同樣的怪），差別才看得出是改動造成的，
// 不然一局一局的運氣差太多（同一個設定撐到第 9 波到第 25 波都有），8 局分不出兩成的改動。快轉固定步長，同種子同設定會跑出同一局
if (process.env.SEED) await context.addInitScript((seed) => {
    let s = seed >>> 0;
    Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}, +process.env.SEED);
const page = await context.newPage();
const videoT0 = Date.now();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto(URL);
await page.waitForFunction(() => typeof appScreen !== 'undefined' && appScreen === 'title', null, { timeout: 30000 });

await page.evaluate(([policy, cls, pick, metaLvl, metaSet, focus, curse, endless]) => {
    stopGameLoop();
    meta.tutorialDone = true; Sfx.play = () => {};
    // 直接把那個職業的解鎖條件打開
    if (CLASSES[cls].unlock) meta.achv[CLASSES[cls].unlock] = true;
    meta.classSel = cls;
    const classDefs = CLASSES[cls].metaUpgrades || {};
    meta.classUpgrades[cls] = {};
    for (const id in META_UPGRADES) meta.upgrades[id] = 0;
    for (const id in classDefs) meta.classUpgrades[cls][id] = 0;
    // META=0～1：花掉「通用＋這個職業全部點滿的總價」的這個比例，像真人一樣每次買最便宜的下一級（價格用遊戲的 nextLevelCost、costUpTo）。
    // 量「點了多少撐得到第幾波」；zero = 0、max = 1
    const frac = { zero: 0, half: 0.5, max: 1 }[metaLvl] ?? +metaLvl;
    if (!(frac >= 0 && frac <= 1)) throw new Error(`META=${metaLvl} 要是 0～1 或 zero、half、max`);
    const slots = [...Object.entries(META_UPGRADES).map(([id, m]) => ({ lv: meta.upgrades, id, m })), ...Object.entries(classDefs).map(([id, m]) => ({ lv: meta.classUpgrades[cls], id, m }))];
    const fullCost = slots.reduce((a, s) => a + costUpTo(s.m.costBase, s.m.max), 0);
    const next = s => nextLevelCost(s.m.costBase, s.lv[s.id]);
    let budget = fullCost * frac + 1e-6;
    for (;;) {
        const open = slots.filter(s => s.lv[s.id] < s.m.max).sort((a, b) => next(a) - next(b));
        if (!open.length || next(open[0]) > budget) break;
        budget -= next(open[0]);
        open[0].lv[open[0].id]++;
    }
    // META_SET=id:級數,…：買完之後再指定某幾項的級數（max = 點滿）。量單項的價值：META=0 META_SET=might:max（只點這一項）、META=1 META_SET=might:0（只少這一項）
    for (const pair of metaSet.split(',').filter(Boolean)) {
        const [id, v] = pair.split(':'), s = slots.find(x => x.id === id);
        if (!s) throw new Error(`META_SET 的 ${id} 不是通用或這個職業的局外強化`);
        s.lv[id] = v === 'max' ? s.m.max : +v;
    }
    meta.curseUnlocked = meta.curseSelected = curse;
    // 買了放逐格就用：專心走一條路的話，放逐別的流派的普通卡（真人會把用不到的先放逐，讓自己的卡更常出現）
    const banSlots = meta.upgrades.banish || 0;
    if (banSlots && focus) {
        const common = id => !BLESSINGS[id].rare && !BLESSINGS[id].legendary && CLASSES[cls].schools.includes(BLESSINGS[id].school) && BLESSINGS[id].school !== focus;
        meta.banned = { ...(meta.banned || {}), [cls]: Object.keys(BLESSINGS).filter(common).slice(0, banSlots) };
    }
    resetGame(); enterPlaying();
    window.__bot = { t: 0, waves: [], cur: null, policy, pick, focus, endless, seen: new WeakMap(), decide: 0, src: {}, bladeSpin: 1, moonSpin: 1 };
    // 記每種怪一共掉了多少靈魂：經濟有沒有被哪隻怪放大（吞魂者第一版就是這樣抓到的）
    const B = window.__bot;
    const origDie = Monster.prototype.die;
    Monster.prototype.die = function () { window.__dying = this.config.type; try { origDie.call(this); } finally { window.__dying = null; } };
    // 每一大波對小怪打出多少血（首領不算）：除以怪海的秒數就是清怪火力，各派可以直接比
    B.dealt = 0; B.seaT = 0;
    const origMonsterHurt = Monster.prototype.takeDamage;
    Monster.prototype.takeDamage = function (amount) { const before = this.currentHealth; origMonsterHurt.call(this, amount); if (!this.isBoss) B.dealt += before - this.currentHealth; };
    // 每場首領戰的輸贏：第幾大波、贏或怎麼輸的、打了幾秒
    B.duels = [];
    devHooks.onDuel = (result, how, t) => B.duels.push(`${Math.ceil(gameState.currentWave / CONFIG.wave.bossEvery)}:${result === 'won' ? 'won' : how}@${Math.round(t)}s`);
    devHooks.onSouls = (a) => { const k = window.__dying || 'other'; B.src[k] = (B.src[k] || 0) + a; };
    // 主角每一下掉多少血、誰打的（佔最大生命的比例）：被秒殺時看是一隻怪一下很痛，還是好幾隻同時打中
    // 畫面上的字有沒有漏網的長小數（遊戲顯示前會被 tidyNumbers 修掉，這裡記原文）：看到就回頭補 formatNumberK
    B.decimals = {};
    devHooks.onTidy = (text) => { if (typeof text === 'string' && LONG_DECIMAL.test(text)) B.decimals[text] = (B.decimals[text] || 0) + 1; LONG_DECIMAL.lastIndex = 0; };
    B.hits = [];
    // 主角被擋掉幾下（骨盾、金鐘、刀幕、護主）：看擋的卡有沒有真的在擋
    B.blocks = 0;
    const cdef = CLASSES[cls];
    if (cdef.blockHeroHit) { const ob = cdef.blockHeroHit; cdef.blockHeroHit = (...a) => { const r = ob(...a); if (r) B.blocks++; return r; }; }
    const origHurt = Player.prototype.takeDamage;
    Player.prototype.takeDamage = function (amount, source) {
        const h0 = this.currentHealth;
        const ret = origHurt.call(this, amount, source);
        const lost = (h0 - this.currentHealth) / this.maxHealth;
        // 首領照最近出的那一招分開記（Boss:dash、Boss:knives…）：看是哪一招在磨主角
        const type = (source && source.config && source.config.type) || 'other';
        if (lost > 0) B.hits.push([B.t, type === 'Boss' ? `Boss:${source.lastMove || 'melee'}` : type, lost]);
        return ret;
    };
    // 索命倒數抽的血另外記成 Boss:reap：看得出是招式打死還是拖太久
    const origDrain = Player.prototype.drain;
    Player.prototype.drain = function (amount, source) {
        const h0 = this.currentHealth;
        const ret = origDrain.call(this, amount, source);
        const lost = (h0 - this.currentHealth) / this.maxHealth;
        if (lost > 0) B.hits.push([B.t, 'Boss:reap', lost]);
        return ret;
    };
}, [POLICY, CLASS, PICK, META, META_SET, FOCUS, CURSE, ENDLESS]);
console.log('META', JSON.stringify(await page.evaluate(() => ({ ...meta.upgrades, ...meta.classUpgrades[meta.classSel] }))));

// BAN=流派 id 或祝福 id（逗號分隔）：這個流派的卡（含稀有、傳說、牽涉它的雙流派）或這張卡整局都不出。量「亂選能過是不是靠某一派、某一張在撐」
// BOSSES=BaphometBoss,DeathKnightBoss,ColossusBoss,PlagueBoss：指定這一局首領的順序（src/config.js 的 BOSS_KINDS、BOSS_SKINS 的代號）
if (process.env.BOSSES) await page.evaluate((order) => { devHooks.bossOrder = order; }, process.env.BOSSES.split(','));
// THROW=3 或 2,4：這幾隻首領（第幾大波的）故意走出平台輸掉、不拿獎勵。量「少拿一張核心祝福還過不過得了」（docs/core-design.md 第 4 條）：
// 只看自然輸掉的局會跟流派強弱混在一起（強的流派根本不輸首領、輸的都是本來就弱的局）
const THROW = (process.env.THROW || '').split(',').filter(Boolean).map(Number);
await page.evaluate((list) => { window.__botThrow = list; }, THROW);
if (process.env.BAN) await page.evaluate((bans) => {
    for (const ban of bans.split(',')) gameState.banished.push(...Object.keys(BLESSINGS).filter(id => id === ban || BLESSINGS[id].school === ban || (BLESSINGS[id].duo || []).includes(ban)));
}, process.env.BAN);

// BOSSBY=1：記最終首領被哪一段程式打掉多少血（呼叫 takeDamage 的那一層），局末印 BOSSBY。量「亂選靠什麼打得動首領」
// 加 BOSSBY_WAVE=15：改記那一波的首領（不只最終首領）
if (process.env.BOSSBY === '1') await page.evaluate((onlyWave) => {
    const Cls = onlyWave ? BossMonster : LichBoss;
    const by = window.__bossBy = {}, td = Cls.prototype.takeDamage;
    // 飛彈分得出是誰射的（魂彈 / 眼魔 / 弩兵⋯）：更新飛彈時記下現在是哪一顆
    let proj = null;
    const pu = Projectile.prototype.update;
    Projectile.prototype.update = function (...a) { proj = this; try { return pu.apply(this, a); } finally { proj = null; } };
    Cls.prototype.takeDamage = function (amt, ...rest) {
        if (onlyWave && gameState.currentWave !== onlyWave) return td.call(this, amt, ...rest);
        let fr = (new Error().stack.split('\n')[2] || '').trim().replace(/\?t=\d+/, '').replace(/^at /, '').replace(/https?:\/\/[^/]+\/src\//, '');
        if (proj && fr.startsWith('Projectile.update')) fr = 'proj:' + (proj.mage ? 'soulBolt' : proj.owner?.config?.type || '?');
        by[fr] = (by[fr] || 0) + amt;
        return td.call(this, amt, ...rest);
    };
    // 每 5 秒記一次那隻首領的狀態（血、護甲、階段、離主角多遠、打不打得到）：量「為什麼打不動」
    const tl = window.__bossTL = [], bt = Cls.prototype.bossTick;
    Cls.prototype.bossTick = function (dt) {
        if (!onlyWave || gameState.currentWave === onlyWave) {
            const k = Math.floor(this.fightT / 5);
            if (k !== this.__tlK) {
                this.__tlK = k;
                const p = gameState.player;
                tl.push(`${Math.round(this.fightT)}s hp${(this.currentHealth / this.maxHealth).toFixed(2)} ph${this.phase} d${p ? Math.round(Math.hypot(p.pos.x - this.pos.x, p.pos.y - this.pos.y)) : '-'}${this.invulnerable ? ' inv' : ''}${this.breakT > 0 ? ' brk' : ''} mons${gameState.monsters.filter(m => m.isAlive).length} sum${gameState.summons.filter(s => s.isAlive).length}`);
            }
        }
        return bt.call(this, dt);
    };
}, +(process.env.BOSSBY_WAVE || 0));

// PROBE=<檔案>：開局前在頁面裡跑那個檔（掛自己的計數器，結果放 window.__probe），局末印 PROBE。診斷用，跑完就丟的計數器不用寫進這支工具
if (process.env.PROBE) await page.evaluate(readFileSync(process.env.PROBE, 'utf8'));
// GOD=1：主角不會受傷。只拿來量「打完整局的收入、升級節奏」這種跟死不死無關的曲線，不能拿來判斷難度
if (process.env.GOD === '1') await page.evaluate(() => { Player.prototype.takeDamage = function () { return 0; }; Player.prototype.drain = function () { return 0; }; });
// 機器人每一格做的事（選卡、走位、updateGame、記數據），回傳 null 表示還沒結束。快轉時一次跑很多格；錄影時跟著畫面一格一格跑
await page.evaluate(() => {
    window.__botStep = (DT) => {
        const B = window.__bot, REACT = 0.4, DECIDE = 0.15, STUCK_SECONDS = 240, MAX_SECONDS = 3600;
        // 刺客照主修流派走（真人也是）：劇毒繞著身邊怪群的中心轉 BOT_VENOM_ORBIT 的圈（毒跡圍起來、繞回去疊深）；
        // 刀舞站在旋風邊上（最近的怪落在旋風半徑 × BOT_BLADE_EDGE 那一圈）；袖箭站著裝滿、裝滿了或最近的怪貼到 BOT_SLEEVE_NEAR 內（手上至少 BOT_SLEEVE_MIN 支）才邁一步（往遠離怪的那側）；
        // 鎖鐮勾住了就往反方向跑、把鐵鏈拉到 BOT_CHAIN_TAUT 倍長再繞著牠轉，勾著而身邊 KITE_R 內有怪就邊退邊繞、夠安全就回頭撿成堆的經驗（safePile／bestPile）；沒勾住時跟其他派一樣追目標、走到離牠 BOT_ROGUE_HUNT 內。
        const ROGUE_SCHOOLS = ['venomschool', 'bladedance', 'sleevebow', 'kusarigama'];
        // BOT_VENOM_PULL：繞圈方向的拉力，跟 kiteDir 的避怪分數比（一隻貼身的怪約 1.3）
        const BOT_ROGUE_HUNT = 150, BOT_VENOM_SEEK = 220, BOT_VENOM_ORBIT = 70, BOT_VENOM_PULL = 1;
        // 飛彈（血彈、首領彈幕）離彈道多近算會被打到、要往旁邊閃
        const BOT_BOLT_W = 30;
        const BOT_BLADE_SEEK = 220, BOT_BLADE_EDGE = 0.85, BOT_SLEEVE_NEAR = 60, BOT_SLEEVE_PILE_SAFE = 80, BOT_SLEEVE_MIN = 3, BOT_SLEEVE_CLOSE = 0.8, BOT_SLEEVE_STRIDE = 0.8, BOT_CHAIN_TAUT = 0.9;
        // 近戰職業：被貼身不退（要站在怪堆前打）；武僧血低於 BOT_MONK_REST、BOT_MONK_SAFE 內沒怪時入定
        const BOT_MELEE = { warrior: true, monk: true, vampire: true };
        const BOT_HARD_TANK = 8, BOT_ARHAT_CENTER = 20;
        const BOT_MONK_REST = 0.5, BOT_MONK_SAFE = 150, BOT_MONK_CROWD = 4, BOT_MONK_CROWD_R = 70;
        // 武僧照主修流派打（真人也是）：外功迎上去站在拳影射程內、硬功直接撞進怪堆（鐵牛要走著撞）、
        // 輕功繞著怪群一直跑（殘影靠走的距離生）、氣功站著蓄滿 BOT_QI_HOLD 秒再踏一步放出去
        const MONK_SCHOOLS = ['external', 'hardstyle', 'lightfoot', 'qigong'];
        // 兩兩互斥的武功（外功把怪打飛、硬功要怪貼身；輕功一直走、氣功站定）：專心一門的人不會去拿跟自己打架的那門
        // （錄影對照：局外點滿硬功練滿後副修外功，怪全被打飛、羅漢陣打空，第 17 波起一波打兩三分鐘，三局卡在第 23～25 波）
        const MONK_RIVAL = { external: 'hardstyle', hardstyle: 'external', lightfoot: 'qigong', qigong: 'lightfoot' };
        // BOT_LIGHT_R：繞圈的半徑，要比殘影出拳的距離（70）近，留下的殘影才打得到
        const BOT_QI_HOLD = 1.6, BOT_QI_STEP = 0.2, BOT_LIGHT_R = 55, BOT_QI_REACH = 180, BOT_LIGHT_HUNT = 320;
        // 走到離祭壇／寶棺／靈泉中心這麼近就站定（圈的半徑 RELIC_RADIUS 是 42）
        const BOT_RELIC_STAND = 24;
        // 被這麼多隻貼身（BOT_RELIC_SWARM_R 內）就先離開遺跡退開：真人身邊有幾隻照樣讀，被圍成一圈會先跑。
        // 不讓的話鎖鐮站在遺跡裡被 18～20 隻圍死（death-probe：倒下前那一秒「走 0、近 18」）
        const BOT_RELIC_SWARM = 6, BOT_RELIC_SWARM_R = 70;
        // 靈泉是補血的：血量低於這個比例才去（滿血站上去泉水用不完，會一直站著）
        const BOT_SPRING_HP = 0.6;
        // 首領場地：離邊緣多近就開始往中央走
        const BOT_ARENA_MARGIN = 70;
        // 戰士也照主修流派打：盾牆迎到 BOT_WALL_HOLD 就站定（龜甲陣、盾兵擋在前面）、長槍一路推進到 BOT_SPEAR_HOLD、
        // 弩陣跟最近的怪保持 BOT_BOW_NEAR～BOT_BOW_FAR（太近就往後退，陣型面向走的方向，弩手剛好在靠怪那一排）、狂戰衝進怪最密的地方
        const WAR_SCHOOLS = ['shieldwall', 'phalanx', 'crossbow', 'berserk'];
        // 吸血鬼主修月夜（撕咬只咬貼身的怪）、血魔法（血爆炸身邊）：血量夠、或血月中，就跟狂戰一樣迎上去打（首領看得比實際近）；
        // 不然照舊繞圈。只會繞一個定點轉的話，月夜派一場最終首領只咬得到幾口
        const VAMP_SCHOOLS = ['bloodmagic', 'kin', 'bats', 'night'], VAMP_DIVE = { night: () => bl('vwBite') > 0, bloodmagic: () => true }, BOT_VAMP_HOLD = 20;
        const BOT_BOW_BOSS = 160, BOT_BOW_PANIC = 70;
        // BOT_WALL_BOSS：最終首領戰盾牆推到離首領這麼近才站定（同沒龜甲陣時的 BOT_WALL_HOLD）
        const BOT_WALL_HOLD = 90, BOT_WALL_TURTLE = 240, BOT_WALL_BOSS = BOT_WALL_HOLD, BOT_SPEAR_HOLD = 60, BOT_BOW_NEAR = 110, BOT_BOW_FAR = 190, BOT_DIVE_R = 120, BOT_DIVE_HP = 0.6;
        // 近戰挑要迎上去的怪：最近的那隻；武僧把首領看得比實際近（×BOT_MONK_BOSS_BIAS），真人會去打首領，
        // 不會守著身邊一隻鑽地蟲、讓站在遠處的首領一直不掉血。吞魂者也一樣（真人會去打搶經驗的那隻；不追的話牠吃到五倍血，
        // 局外點滿的硬功三局都卡在第 25 波打不完）
        const BOT_MONK_BOSS_BIAS = 0.4;
        const meleePriority = m => m instanceof BossMonster || m.config.type === 'SoulDevourer';
        const meleeTarget = (p, maxD) => {
            let nm = null, nd = Infinity, real = maxD;
            for (const m of gameState.monsters) {
                if (!m.isAlive || m.stealthed) continue;
                const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
                if (d >= maxD) continue;
                const w = BOT_MELEE[runClass()] && meleePriority(m) ? d * BOT_MONK_BOSS_BIAS : d;
                if (w < nd) { nd = w; nm = m; real = d; }
            }
            return { nm, nd: real };
        };
        const nearestFoe = (p) => {
            let nd = Infinity;
            for (const m of gameState.monsters) if (m.isAlive && !m.stealthed) nd = Math.min(nd, Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y));
            return nd;
        };
        // 精靈：怪近到這麼近就往反方向退
        const BOT_ELF_KITE = 170, BOT_ELF_OUT = 0.4, BOT_ELF_CLOSE = 0.95;
        // 精靈陷阱：捕獸夾裝好了、射程內有怪就停下來放（放完再走，走一段又裝好）。
        // 精靈月光：離圈心超過月光半徑 × BOT_MOON_IN 就走回去；圈裡繞著圈心、半徑 × BOT_MOON_ORBIT 的小圈走（照樣是移動中的射速）
        const BOT_MOON_IN = 0.6, BOT_MOON_ORBIT = 0.35;
        // 收尾時走到離最後幾隻怪這麼近
        const BOT_FINISH_DIST = 110;
        // 德魯伊：沒有要閃的東西時，離林地（最近一棵橡樹）超過這麼遠就走回去
        const BOT_GROVE_RETURN = 110, BOT_GROVE_LURE = 15;
        // 守著一個地方打、或一直風箏的職業（精靈、德魯伊、吸血鬼）身邊 BOT_PILE_SAFE 內沒有怪時，去撿 BOT_PILE_SEEK 內最划算的一堆經驗
        // （那堆附近 BOT_PILE_CLUSTER 內的總經驗 ÷ 距離，值 BOT_PILE_WORTH 級以上、堆旁 BOT_PILE_CLEAR 內沒有怪）。休息只有 3 秒撿不完，真人會趁空檔走過去；
        // 不撿的話第 24 波只有 25～30 級（戰士、武僧 35 級以上）、地上留三千到七千經驗，吞魂者吃到五倍血（德魯伊狼群卡在第 23 波）
        // 刺客也要：袖箭整場站著裝箭、鎖鐮拉著鏈子繞，最後那行「沒事做就撿最近的經驗」輪不到，
        // 局外不點專心袖箭第 4 波地上躺著一百多點經驗沒撿、到第 5 波才 5 級
        const BOT_PILE_CLASS = { elf: true, druid: true, vampire: true, rogue: true }, BOT_PILE_SAFE = 130, BOT_PILE_SEEK = 400, BOT_PILE_CLUSTER = 80, BOT_PILE_CLEAR = 90, BOT_PILE_WORTH = 0.3;
        // 躲在大軍裡的職業：打仗時沒事做就在原地附近繞小圈（真人是 Z 字走位），一直在動但不走遠。
        // 刺客標的是出手前那一刻主角站的位置，站著不動就一定被刺中；繞圈的話出手時早就走開了，大軍也跟得上
        const BOT_ORBIT = { necro: true, vampire: true };
        const BOT_ORBIT_R = 55, BOT_ORBIT_RESET = 140;
        const noticed = (o) => { if (!B.seen.has(o)) B.seen.set(o, B.t); return B.t - B.seen.get(o) >= REACT; };
            if (gameState.gameOver) return { over: true };
            if (gameState.victoryOpen) { if (B.endless) { B.won = true; continueEndless(); return null; } endRunFromVictory(); return { over: true, won: true }; }
            // 寶棺轉盤：不等動畫，直接拿抽到的獎（接著跳出來的三選一下一圈照常挑）
            if (gameState.wheelOpen) { closeCoffinWheel(); return null; }
            if (gameState.draftOpen && gameState.pendingDraft) {
                // 像真人一樣挑：傳說先拿；稀有卡多加分（自己在疊的流派加更多）；否則挑自己已經在疊的流派，全軍通用的算中等。
                // 完全亂挑的話同一個設定兩局可以差三十波（有一局剛好疊成、有一局全是雜牌），拿來比較職業強弱全是雜訊
                // PICK=random：完全亂挑（像不懂搭配的新手）；PICK=first：永遠拿第一張。拿來量「選擇有沒有意義」
                const opts = gameState.pendingDraft.options;
                // 那個流派的兵種召喚卡也算（骷髏流派 = 骷髏的祝福＋骷髏召喚卡）
                const inFocus = (id) => BLESSINGS[id].school === B.focus || (BLESSINGS[id].unitCard && UNIT_TYPES[BLESSINGS[id].unitCard].school === B.focus);
                if (B.focus) {
                    const f = opts.find(id => inFocus(id) && BLESSINGS[id].legendary) || opts.find(inFocus);
                    if (f) { pickBlessing(f); return null; }
                    // 三張都不是自己在走的流派：有重抽就重抽（真人會這樣用）
                    if (gameState.rerollsLeft > 0 && !gameState.pendingDraft.firstUnit) { rerollDraft(); return null; }
                }
                if (B.pick === 'random') { pickBlessing(opts[Math.floor(Math.random() * opts.length)]); return null; }
                const rival = runClass() === 'monk' && B.focus ? MONK_RIVAL[B.focus] : null;
                const fits = opts.filter(id => BLESSINGS[id].school !== rival && !(BLESSINGS[id].duo || []).includes(rival));
                const pool = fits.length ? fits : opts;
                const leg = pool.find(id => BLESSINGS[id].legendary);
                if (B.pick === 'first') { pickBlessing(opts[0]); return null; }
                // 召喚卡：越少張越想拿（兵是戰力的底）
                const BOT_ARMY_SCORE = 1.5, BOT_RARE_SCORE = 3, BOT_JITTER = 0.5, BOT_UNIT_SCORE = 4, BOT_UNIT_DECAY = 0.4;
                const score = (id) => { const B = BLESSINGS[id]; if (B.unitCard) return BOT_UNIT_SCORE - BOT_UNIT_DECAY * bl(id) + Math.random() * BOT_JITTER; return (B.school === ARMY_SCHOOL ? BOT_ARMY_SCORE : schoolPoints(B.school)) + (B.rare ? BOT_RARE_SCORE : 0) + Math.random() * BOT_JITTER; };
                // 成長全看卡片的職業還沒學到任何流派（專心那派還沒抽到）：先拿一張流派招式卡，手上才有攻擊手段（真人也是）；
                // 沒有招式卡的（戰士：那派哪張卡都會帶兵）拿那個職業任何一派的卡。遊戲這時只出職業流派的卡（draft.js 的 noSchoolLearned）
                const firstSkill = noSchoolLearned() ? pool.find(id => id === `skill_${BLESSINGS[id].school}`) || pool.find(id => isClassSchool(BLESSINGS[id].school)) : null;
                pickBlessing(firstSkill || leg || pool.reduce((a, b) => score(b) > score(a) ? b : a)); return null;
            }
            const p = gameState.player;
            // lost：這一波陣亡的召喚物佔開戰時大軍的比例（開戰時的數量＋這一波召的－結束時還在的）。
            // 法師躲在大軍後面時主角幾乎不掉血，壓力全落在大軍身上，只看主角掉血會以為很輕鬆
            const summonedTotal = () => Object.values(gameState.totalSummons).reduce((a, b) => a + b, 0);
            // 首領波開打時手上的牌：亂選通關的局要看「打那隻首領當下」拿了哪派幾張，局末的牌組幾乎什麼都有、看不出來
            if (!gameState.betweenWaves && (!B.cur || B.cur.wave !== gameState.currentWave) && gameState.currentWave % CONFIG.wave.bossEvery === 0) (B.bossDecks = B.bossDecks || {})[gameState.currentWave] = { ...gameState.blessings };
            if (!gameState.betweenWaves && (!B.cur || B.cur.wave !== gameState.currentWave)) B.cur = { wave: gameState.currentWave, start: B.t, minHp: 1, dmg: 0, peak: 0, ev: gameState.waveEvent, army0: gameState.summons.length, summoned0: summonedTotal(), cards: Object.entries(gameState.blessings).map(([k, v]) => `${k}${v}`).join(',') };
            if (!gameState.betweenWaves && !gameState.duel) B.seaT += B.t - (B.lastT ?? B.t);
            B.lastT = B.t;
            if (gameState.betweenWaves && B.cur && !B.cur.end) {
                B.cur.out = Math.round(B.dealt / Math.max(1, B.seaT)); B.dealt = 0; B.seaT = 0;
                B.cur.end = B.t; B.cur.dur = +(B.cur.end - B.cur.start).toFixed(1); B.cur.summons = gameState.summons.length;
                // 到這一波結束為止總共拿了多少經驗、幾級：拿來對升級門檻（xpToNext）跟收入曲線
                let xpSum = gameState.xp; for (let l = 1; l < gameState.heroLevel; l++) xpSum += xpToNext(l);
                B.cur.xp = Math.round(xpSum); B.cur.lv = gameState.heroLevel;
                // 這一波結束時地上還沒撿的經驗：機器人有沒有像真人一樣撿
                B.cur.left = Math.round(gameState.orbs.reduce((a, o) => a + o.value, 0));
                const lost = B.cur.army0 + (summonedTotal() - B.cur.summoned0) - gameState.summons.length;
                B.cur.lost = Math.max(0, lost) / Math.max(1, B.cur.army0);
                B.waves.push(B.cur);
            }
            let near = 0, fight = 0;
            for (const m of gameState.monsters) { if (!m.isAlive) continue; const d = Math.hypot(p.pos.x - m.pos.x, p.pos.y - m.pos.y); if (d < 90) near++; if (d < 300) fight++; }
            if (B.policy === 'human') {
                B.decide -= DT;
                if (B.decide <= 0) {
                    B.decide = DECIDE;
                    let hx = 0, hy = 0;
                    // 還沒學會的流派不照它的走法打（局外不點時第一張卡要升級才拿到，第 1 波只有飛刀，衝進怪堆就倒）
                    const rogueFav = runClass() === 'rogue' ? (B.focus || ROGUE_SCHOOLS.reduce((a, s) => schoolPoints(s) > schoolPoints(a) ? s : a)) : null;
                    const rogueMain = rogueFav && schoolLearned(rogueFav) ? rogueFav : null;
                    // 刀舞要站在怪堆裡讓旋風割，跟近戰職業一樣被貼身不退
                    // 同刺客：還沒學會的流派不照它的走法打（局外不點時硬功還沒拿到就衝進怪堆，第 3 波就倒）；
                    // 武僧的拳影射程（95）比怪的手長：只有扛得住的時候才站著被貼 —— 硬功練到 BOT_HARD_TANK 張（銅皮、金鐘的份量看硬功張數，
                    // 兩三張時一層銅皮只少 2% 的傷；局外不點、硬功三張就迎上去，第 3 波就被咬死），氣功不管有沒有吐納都站定（蓄氣要站定；
                    // 被圍就退的話一直退、整局氣 0，身邊越積越多：t147 退開 1/16、站定 10/16；局外不點也站得住，照樣打到第一隻首領）。
                    // 外功、輕功、還沒學會的跟遠程職業一樣被貼身就退
                    // （錄影：局外不點硬功剛學會、只有羅漢陣就迎上去，第 2 波被三隻赤鷲咬掉六成血）
                    const monkFav = runClass() === 'monk' ? (B.focus || MONK_SCHOOLS.reduce((a, s) => schoolPoints(s) > schoolPoints(a) ? s : a)) : null;
                    const monkMain = monkFav && schoolLearned(monkFav) ? monkFav : null;
                    const monkTank = monkMain === 'hardstyle' && schoolPoints('hardstyle') >= BOT_HARD_TANK;
                    const qiHold = monkMain === 'qigong';
                    const melee = (BOT_MELEE[runClass()] && (runClass() !== 'monk' || monkTank || qiHold)) || rogueMain === 'bladedance';
                    // 邊退邊繞：挑一個方向，離近戰怪遠、順路有經驗球（ORB_R 內的球把方向往那邊拉，最近的怪越遠越敢去撿，SAFE_NEAR～SAFE_FAR 之間線性），
                    // 再偏好沿著上一次的方向，才會繞成弧線而不是左右抖。首領的危險度算 BOSS_W 倍。near 是 KITE_R 內的近戰怪 { m, d, w }
                    const KITE_R = 150, KITE_DIRS = 16, KITE_KEEP_DIR = 0.25, RANGED_FOE = 100, ORB_R = 160, ORB_W = 0.25, ORB_CAP = 3, BOSS_W = 2;
                    const SAFE_NEAR = 45, SAFE_FAR = 120, ORB_SAFE_MAX = 2.5, ORB_SEEK_R = 450, ORB_CLUSTER = 80, RANGED_NEAR = 230;
                    // pull：{ x, y, w } 往這個方向拉（單位向量 × 權重），沒有就不拉
                    const kiteDir = (near, pull) => {
                        const nearest = Math.min(...near.map(x => x.d));
                        const safety = Math.min(ORB_SAFE_MAX, Math.max(0.2, (nearest - SAFE_NEAR) / (SAFE_FAR - SAFE_NEAR)));
                        let best = null, bs = Infinity;
                        for (let k = 0; k < KITE_DIRS; k++) {
                            const a = k * Math.PI * 2 / KITE_DIRS, ux = Math.cos(a), uy = Math.sin(a);
                            let s = 0;
                            for (const { m, d, w } of near) { const c = (ux * (m.pos.x - p.pos.x) + uy * (m.pos.y - p.pos.y)) / (d || 1); if (c > -0.3) s += w * (c + 0.3) * (KITE_R - d) / KITE_R; }
                            let orb = 0;
                            for (const o of gameState.orbs) { const ox = o.pos.x - p.pos.x, oy = o.pos.y - p.pos.y, d = Math.hypot(ox, oy); if (d < ORB_R && d > 1) { const c = (ux * ox + uy * oy) / d; if (c > 0) orb += c * (1 - d / ORB_R); } }
                            s -= Math.min(ORB_CAP, ORB_W * safety * orb) + KITE_KEEP_DIR * (ux * (B.kdx || 0) + uy * (B.kdy || 0));
                            if (pull) s -= pull.w * (ux * pull.x + uy * pull.y);
                            if (s < bs) { bs = s; best = [ux, uy]; }
                        }
                        B.kdx = best[0]; B.kdy = best[1];
                        return best;
                    };
                    // 撿成堆的經驗（亡靈法師、勾著怪的鎖鐮共用：打倒的怪都在遠處，經驗不會自己掉在腳邊）
                    const PILE_R = 200, PILE_WORTH = 0.6, PILE_CLEAR = 60;
                    const pileValue = (o) => { let v = 0; for (const q of gameState.orbs) if (Math.abs(q.pos.x - o.pos.x) < ORB_CLUSTER && Math.abs(q.pos.y - o.pos.y) < ORB_CLUSTER) v += q.value; return v; };
                    // 身邊有近戰怪（near）：附近有一大堆經驗（值 PILE_WORTH 級以上）、那堆旁邊 PILE_CLEAR 內沒有近戰怪、自己沒被貼身，就衝過去撿（真人會這樣判斷）
                    const safePile = (near) => {
                        if (Math.min(...near.map(x => x.d)) <= SAFE_NEAR + 15) return null;
                        let pile = null, pv = 0;
                        for (const o of gameState.orbs) {
                            if (Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y) > PILE_R) continue;
                            const v = pileValue(o);
                            if (v > pv && !near.some(({ m }) => Math.hypot(m.pos.x - o.pos.x, m.pos.y - o.pos.y) < PILE_CLEAR)) { pv = v; pile = o; }
                        }
                        return pile && pv >= PILE_WORTH * xpToNext(gameState.heroLevel) ? pile : null;
                    };
                    // 身邊沒有近戰怪：ORB_SEEK_R 內最划算的一堆（附近的總經驗 ÷ 距離）
                    const bestPile = () => {
                        let pile = null, pv = 0;
                        for (const o of gameState.orbs) {
                            const d = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
                            if (d > ORB_SEEK_R) continue;
                            const v = pileValue(o) / (d + 40);
                            if (v > pv) { pv = v; pile = o; }
                        }
                        return pile;
                    };
                    // 精靈的陷阱、月光照那派的走法打（還沒學會的流派不照它走）
                    const elfFav = runClass() === 'elf' ? (B.focus || CLASSES.elf.schools.reduce((a, s) => schoolPoints(s) > schoolPoints(a) ? s : a)) : null;
                    const elfMain = elfFav && schoolLearned(elfFav) ? elfFav : null;
                    // 陷阱派佈得出陷阱時（上次停完又走了一段），被貼身也先頓一下把陷阱佈下去再退：陷阱只在停下來時佈。
                    // 怪一進 70 就退的話，大波怪海時一直有怪在 70 內，整波一個陷阱都沒佈，怪越堆越多（death-probe：倒下前每一秒都在走、場上 54→132 隻）。
                    // 真人玩陷阱被追近時會頓一下放陷阱再跑；閃預警、首領招式照樣優先（下面的閃避先算）
                    const trapStop = elfMain === 'trapper' && !gameState.betweenWaves && elfState().armed;
                    let crowded = false;
                    for (const m of gameState.monsters) {
                        if (!m.isAlive) continue;
                        const dx = p.pos.x - m.pos.x, dy = p.pos.y - m.pos.y, d = Math.hypot(dx, dy) || 1;
                        // 被貼身就退開（戰士不退：他要站在怪堆前砍；亡靈法師在下面整體算往哪繞，這裡先推一下會把那段蓋掉）
                        // 袖箭不走這條：它要站著裝箭，怪貼近時怎麼辦由下面袖箭那段決定（手上有箭就邁步齊射推開）。
                        // 走這條的話怪一進 70 就退、一退就裝不了箭，整局只有一成時間在裝箭齊射，第二大波每秒打 34（別派 150～200）
                        // 往哪退在閃避都算完之後決定（下面的 crowded）：直直往反方向退的話經驗球全留在身後，
                        // 風行第四大波一整波沒升級（拿到 1029、地上留 6492），真人會邊退邊繞回去撿
                        if (d < 70 && !melee && runClass() !== 'necro' && rogueMain !== 'sleevebow' && !trapStop && !m.stealthed) crowded = true;
                        // 怪自己的預警：赤鷲突進的紅線往垂直方向閃；刺客、屍蟲、石像鬼俯衝的紅圈往外走
                        if (m.mark && noticed(m.mark)) {
                            const mk = m.mark;
                            if (mk.shape === 'line') {
                                const tx = p.pos.x - mk.x, ty = p.pos.y - mk.y, along = tx * mk.dx + ty * mk.dy, perp = tx * -mk.dy + ty * mk.dx;
                                if (along > -15 && along < mk.len + 15 && Math.abs(perp) < mk.w + 15) { const s = perp >= 0 ? 1 : -1; hx += -mk.dy * s * 3; hy += mk.dx * s * 3; }
                            } else { const ex = p.pos.x - mk.x, ey = p.pos.y - mk.y, e = Math.hypot(ex, ey) || 1; if (e < (mk.r || 45) + 15) { hx += ex / e * 3; hy += ey / e * 3; } }
                        }
                        // 首領的招式全部走地面預警（gameState.bossMarks），在下面閃
                        if (m instanceof BossMonster) continue;
                        if (m.windup > 0 && !(m instanceof BloodEyeMonster) && noticed(m)) { const R = (m.config.novaRadius || m.config.slamRadius || 80) + 20; if (d < R) { hx += dx / d * 3; hy += dy / d * 3; } }
                    }
                    // 吸血鬼站進靈泉（聖水）會燙：當成地上的危險圈走出去
                    if (runClass() === 'vampire') for (const rl of gameState.relics) { if (rl.done || rl.kind !== 'spring') continue; const dx = p.pos.x - rl.x, dy = p.pos.y - rl.y, d = Math.hypot(dx, dy) || 1; if (d < RELIC_RADIUS + 12) { hx += dx / d * 3; hy += dy / d * 3; } }
                    for (const h of gameState.hazards) { if (!noticed(h)) continue; const dx = p.pos.x - h.x, dy = p.pos.y - h.y, d = Math.hypot(dx, dy) || 1; if (d < h.r + 12) { hx += dx / d * 3; hy += dy / d * 3; } }
                    // 首領的地面預警：紅圈往外走、紅線往垂直方向走、扇形往側邊走
                    for (const mk of gameState.bossMarks) {
                        if (!noticed(mk)) continue;
                        if (mk.shape === 'circle') { const dx = p.pos.x - mk.x, dy = p.pos.y - mk.y, d = Math.hypot(dx, dy) || 1; if (d < mk.r + 15) { hx += dx / d * 3; hy += dy / d * 3; } continue; }
                        // 環（內圈安全）：站在環裡就往近的那一邊出去（往圓心躲進去，或往外走出去）
                        if (mk.shape === 'donut') { const dx = p.pos.x - mk.x, dy = p.pos.y - mk.y, d = Math.hypot(dx, dy) || 1; if (d > mk.r0 - 12 && d < mk.r + 15) { const s = d - mk.r0 < mk.r - d ? -1 : 1; hx += dx / d * s * 3; hy += dy / d * s * 3; } continue; }
                        if (mk.shape === 'cone') { if (bossMarkHits(mk, p.pos)) { const cx = Math.cos(mk.a), cy = Math.sin(mk.a), tx = p.pos.x - mk.x, ty = p.pos.y - mk.y, s = (tx * -cy + ty * cx) >= 0 ? 1 : -1; hx += -cy * s * 4; hy += cx * s * 4; } continue; }
                        const tx = p.pos.x - mk.x, ty = p.pos.y - mk.y, along = tx * mk.dx + ty * mk.dy, perp = tx * -mk.dy + ty * mk.dx;
                        if (along > -15 && along < mk.len + 15 && Math.abs(perp) < mk.w + 15) { const s = perp >= 0 ? 1 : -1; hx += -mk.dy * s * 3; hy += mk.dx * s * 3; }
                    }
                    // 首領彈幕前搖畫出來的彈道虛線（act.aim）：站在線上就往旁邊兩條線中間走。
                    // 只閃飛出來的子彈的話，貼在首領身邊時一圈子彈一出來就打到，來不及閃（錄影：劇毒貼著疫病母巢轉圈被放射彈打死）
                    for (const m of gameState.monsters) {
                        const a = m.isAlive && m instanceof BossMonster ? m.act : null;
                        if (!a || !a.aim || a.t >= a.charge || !noticed(a)) continue;
                        const tx = p.pos.x - m.pos.x, ty = p.pos.y - m.pos.y, d = Math.hypot(tx, ty) || 1, at = Math.atan2(ty, tx);
                        let off = Math.PI;
                        for (const ang of a.aim) { const da = Math.atan2(Math.sin(at - ang), Math.cos(at - ang)); if (Math.abs(da) < Math.abs(off)) off = da; }
                        if (Math.abs(off) * d < BOT_BOLT_W) { const s = off >= 0 ? 1 : -1; hx += -ty / d * s * 3; hy += tx / d * s * 3; }
                    }
                    for (const bo of gameState.enemyBolts) { if (!noticed(bo)) continue; const tx = p.pos.x - bo.pos.x, ty = p.pos.y - bo.pos.y, along = tx * bo.dir.x + ty * bo.dir.y; if (along < 0) continue; const perp = tx * -bo.dir.y + ty * bo.dir.x; if (Math.abs(perp) < BOT_BOLT_W && along < 200) { const s = perp >= 0 ? 1 : -1; hx += -bo.dir.y * s * 3; hy += bo.dir.x * s * 3; } }
                    // 閃避（預警、首領招式、子彈）算完的方向：去遺跡只讓給閃避，不讓給各派的走法
                    const dodgeX = hx, dodgeY = hy;
                    if (crowded && Math.hypot(hx, hy) < 0.1) {
                        const near = [];
                        for (const m of gameState.monsters) { if (!m.isAlive || m.stealthed) continue; const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y); if (d < KITE_R) near.push({ m, d, w: m instanceof BossMonster ? BOSS_W : 1 }); }
                        [hx, hy] = kiteDir(near);
                        // 聖林被貼身時不離開林地：樹皮、樹蔭、橡實、樹根全靠站在橡樹旁，一路退出去等於空手站在怪海裡
                        // （錄影第三大波退到畫面上一棵樹都沒有，4 秒掉四分之三的血）。退到離最老那棵 BOT_GROVE_RETURN 就折回去，變成繞著林地退
                        const oak = runClass() === 'druid' && schoolLearned('grove') ? eldestOak() : null;
                        if (oak && distanceSq(oak.pos, p.pos) > BOT_GROVE_RETURN * BOT_GROVE_RETURN) { hx = oak.pos.x - p.pos.x; hy = oak.pos.y - p.pos.y; }
                    }
                    // 近戰（戰士照流派、武僧外功）：沒有要閃的東西時迎上去打（戰士陣型面向走的方向，逃跑等於把背後讓給怪），走到 BOT_WAR_HOLD 內就站定。
                    // 殘血也不撤：撤退會一路逃、整波拖到卡關，真人也不會這樣打
                    const BOT_WAR_HOLD = 55, BOT_WAR_SEEK = 400;
                    // 武僧殘血、身邊又沒怪：站著不動入定回血
                    const monkRest = runClass() === 'monk' && p.currentHealth < p.maxHealth * BOT_MONK_REST && !monsterGrid.anyWithin(p.pos, BOT_MONK_SAFE);
                    // 武僧被一群貼身時先退開找空隙（所有怪都衝著他來，站著被圍會一路掉血、連擊一直斷）；硬功不退，他就是要被圍；
                    // 氣功也不退：退開就放不出波（理由見上面 qiHold）
                    if (runClass() === 'monk' && !monkTank && !qiHold && Math.hypot(hx, hy) < 0.1) {
                        let n = 0, cx = 0, cy = 0;
                        monsterGrid.forEachInRadius(p.pos, BOT_MONK_CROWD_R, m => { if (m.isAlive && distanceSq(m.pos, p.pos) < BOT_MONK_CROWD_R * BOT_MONK_CROWD_R) { n++; cx += m.pos.x; cy += m.pos.y; } });
                        if (n >= BOT_MONK_CROWD) { hx = p.pos.x - cx / n; hy = p.pos.y - cy / n; }
                    }
                    // hold：這一格刻意站著不動（不要被下面「沒事就去撿經驗」拉走）
                    let hold = false;
                    // 硬功放羅漢陣（陣中無敵、陣裡圍越多越痛）：站回陣中間讓怪圍進來
                    const arhat = monkMain === 'hardstyle' && gameState.monk.arhatT > 0 ? gameState.monk.arhatPos : null;
                    if (arhat) {
                        const ax = arhat.x - p.pos.x, ay = arhat.y - p.pos.y, ad = Math.hypot(ax, ay);
                        if (ad > BOT_ARHAT_CENTER) { hx = ax / ad; hy = ay / ad; } else { hx = 0; hy = 0; hold = true; }
                    } else if (monkMain && !monkRest && !gameState.betweenWaves && Math.hypot(hx, hy) < 0.1 && (monkMain === 'qigong' || monkMain === 'lightfoot' || monkTank)) {
                        let { nm, nd } = meleeTarget(p, BOT_WAR_SEEK);
                        // 輕功：有血瞳在射你就繞著血瞳跑（殘影留在牠身邊才打得到牠）。只繞近戰怪的話血瞳站在遠處一直射，
                        // 是專心輕功挨最多的一種怪；真人會跑過去把殘影留在牠身上。
                        // 跟「優先衝過去清血瞳」不同（那個試過、血瞳傷害沒降）：繞圈是一邊閃一邊把殘影留在牠周圍
                        if (monkMain === 'lightfoot') {
                            for (const m of gameState.monsters) {
                                if (!m.isAlive || m.stealthed || !(m instanceof BloodEyeMonster) || m.target !== p) continue;
                                const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
                                if (d < BOT_LIGHT_HUNT && (!(nm instanceof BloodEyeMonster) || d < nd)) { nm = m; nd = d; }
                            }
                        }
                        if (nm) {
                            const ux = (nm.pos.x - p.pos.x) / (nd || 1), uy = (nm.pos.y - p.pos.y) / (nd || 1);
                            if (monkMain === 'hardstyle') { hx = ux; hy = uy; }
                            else if (monkMain === 'lightfoot') { const k = (nd - BOT_LIGHT_R) / BOT_LIGHT_R; hx = -uy + ux * k; hy = ux + uy * k; }
                            // 氣功：氣功波打得到的範圍裡一隻怪都沒有（吞魂者這種會退開的）才走近。看的是真的最近那隻，不是偏向首領、吞魂者的目標：
                            // 波自己瞄怪最多的方向，追不到吞魂者；身邊明明有怪還一路追牠的話整段沒蓄氣，追的路上被包死
                            // （探針：倒下前 7 秒一直在走、蓄氣 0，身邊 60 內的怪 2 → 24 隻，地上經驗一秒少十幾顆是吞魂者在吃）
                            else if (nearestFoe(p) > BOT_QI_REACH) { hx = ux; hy = uy; }
                            else {
                                B.qiT = (B.qiT || 0) + DECIDE;
                                if (B.qiT > BOT_QI_HOLD + BOT_QI_STEP) B.qiT = 0;
                                if (B.qiT > BOT_QI_HOLD) { hx = -ux; hy = -uy; } else hold = true;
                            }
                        }
                    }
                    // 只照已經學會的流派走（同武僧）：專心那派還沒抽到時照手上卡最多的那派打（拿了弩手就退在後面射），
                    // 一派都沒有就站在怪群邊上。沒有狂怒也往怪堆中心衝的話，局外不點第 1～4 波就被圍死
                    const warBest = WAR_SCHOOLS.reduce((a, s) => schoolPoints(s) > schoolPoints(a) ? s : a);
                    const warMain = runClass() !== 'warrior' ? null : B.focus && schoolLearned(B.focus) ? B.focus : schoolLearned(warBest) ? warBest : 'unlearned';
                    if (warMain && !gameState.betweenWaves && Math.hypot(hx, hy) < 0.1) {
                        if (warMain === 'crossbow') {
                            let nm = null, nd = Infinity;
                            for (const m of gameState.monsters) { if (!m.isAlive || m.stealthed) continue; const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y); if (d < nd) { nd = d; nm = m; } }
                            // 最終首領站在遠處一直叫怪：照最近的怪保持距離的話首領一直在弩手射程（200）外，撐到場地塌完首領還剩一到七成（實測）。
                            // 有首領時改成跟首領保持 BOT_BOW_NEAR～BOT_BOW_BOSS，只有怪貼到 BOT_BOW_PANIC 內才先退開
                            // 只在最終首領戰：單挑的首領戰本來就最近的就是首領，追著首領走反而會走到塌陷的邊上掉下去（4 局摔落，實測）
                            const boss = gameState.monsters.find(m => m.isAlive && m instanceof LichBoss);
                            const bd = boss ? Math.hypot(boss.pos.x - p.pos.x, boss.pos.y - p.pos.y) : Infinity;
                            const [tm, td] = boss && !(nm && nd < BOT_BOW_PANIC) ? [boss, bd] : [nm, nd];
                            const far = tm === boss ? BOT_BOW_BOSS : BOT_BOW_FAR;
                            if (tm && td < BOT_WAR_SEEK) {
                                const ux = (tm.pos.x - p.pos.x) / (td || 1), uy = (tm.pos.y - p.pos.y) / (td || 1);
                                if (td < BOT_BOW_NEAR) { hx = -ux; hy = -uy; } else if (td > far) { hx = ux; hy = uy; } else hold = true;
                            }
                        } else if (warMain === 'berserk' && (gameState.war.berserkT > 0 || (gameState.war.exhaustT <= 0 && p.currentHealth > p.maxHealth * BOT_DIVE_HP))) {
                            // 狂戰：狂怒中、或沒虛脫而且血還夠，就往身邊怪最多的那一團的中心走；虛脫或殘血時跟長槍一樣站在怪群邊上砍（真人也是）
                            let n = 0, cx = 0, cy = 0;
                            monsterGrid.forEachInRadius(p.pos, BOT_DIVE_R, m => { if (m.isAlive && !m.stealthed) { n++; cx += m.pos.x; cy += m.pos.y; } });
                            if (n > 0) { hx = cx / n - p.pos.x; hy = cy / n - p.pos.y; if (Math.hypot(hx, hy) < 8) hold = true; }
                            else { const { nm, nd } = meleeTarget(p, BOT_WAR_SEEK); if (nm) { hx = (nm.pos.x - p.pos.x) / (nd || 1); hy = (nm.pos.y - p.pos.y) / (nd || 1); } }
                        } else {
                            const { nm, nd } = meleeTarget(p, BOT_WAR_SEEK);
                            if (nm) {
                                const ux = (nm.pos.x - p.pos.x) / (nd || 1), uy = (nm.pos.y - p.pos.y) / (nd || 1);
                                // 盾牆有了龜甲陣（站定時盾兵圍成一圈）就讓怪自己走過來：迎上去的話一直在走、陣型面向前方，
                                // 背後追來的怪直接打到戰士（計數：挨的打全在走動時、站著時 0；迎到 90 才站定的話八成多的時間在走）
                                // 最終首領站在 200 多外一直叫怪：240 內永遠有東西，龜甲陣整場站在原地，首領只挨得到遠程的那幾下（h11 盾牆輸的 3 局首領剩 39～97% 血，
                                // BOSSBY 時間線首領前 40～70 秒離主角 200～300）。真人會把陣推到首領面前再站定 —— 最近的目標是首領（meleeTarget 已經偏向首領）時推到 BOT_WALL_BOSS
                                const wallHold = warMain === 'shieldwall' ? (nm instanceof LichBoss ? BOT_WALL_BOSS : bl('testudo') ? BOT_WALL_TURTLE : BOT_WALL_HOLD) : BOT_SPEAR_HOLD;
                                if (nd > wallHold) { hx = ux; hy = uy; } else hold = true;
                            }
                        }
                    }
                    // 袖箭手上有箭時不走這段（一路都在走就裝不了箭，裝滿邁步時在它自己那段順路撿）。剛齊射完手上沒箭、前排又被推開的那個空檔
                    // 才去撿一堆：只靠邁那一步撿的話，錄影第二、三大波滿地結晶、地上留兩三百經驗。怪海裡身邊 BOT_PILE_SAFE 內永遠有怪，
                    // 所以袖箭看的是沒有怪貼身（BOT_SLEEVE_PILE_SAFE）；怪再貼上來就照袖箭那段站定裝箭
                    const sleeveEmpty = rogueMain === 'sleevebow' && rogueState().loaded === 0;
                    const pileSafe = sleeveEmpty ? BOT_SLEEVE_PILE_SAFE : BOT_PILE_SAFE;
                    // 武僧只有氣功撿：站著蓄氣，錄影（_scratch/screenshots/qigong_death.mp4）第 12、13 波滿地沒撿的結晶，真人會趁空檔去撿（同種子 6/16 → 9/16）。
                    // 硬功、輕功一直在走、順路就撿到，也叫去撿的話硬功 14 → 12、輕功 12 → 10（硬功多死在第 2 大波：走去撿的路上被圍）
                    if ((BOT_PILE_CLASS[runClass()] || monkMain === 'qigong') && (rogueMain !== 'sleevebow' || sleeveEmpty) && !hold && Math.hypot(hx, hy) < 0.1 && gameState.orbs.length) {
                        const live = gameState.monsters.filter(m => m.isAlive && !m.stealthed);
                        if (!live.some(m => distanceSq(m.pos, p.pos) < pileSafe * pileSafe)) {
                            let pile = null, pv = 0, pw = 0;
                            for (const o of gameState.orbs) {
                                const d = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
                                if (d > BOT_PILE_SEEK) continue;
                                let v = 0;
                                for (const q of gameState.orbs) if (Math.abs(q.pos.x - o.pos.x) < BOT_PILE_CLUSTER && Math.abs(q.pos.y - o.pos.y) < BOT_PILE_CLUSTER) v += q.value;
                                if (v / (d + 40) > pv && !live.some(m => distanceSq(m.pos, o.pos) < BOT_PILE_CLEAR * BOT_PILE_CLEAR)) { pv = v / (d + 40); pw = v; pile = o; }
                            }
                            if (pile && pw >= BOT_PILE_WORTH * xpToNext(gameState.heroLevel)) { hx = pile.pos.x - p.pos.x; hy = pile.pos.y - p.pos.y; }
                        }
                    }
                    // 只照已經學會的流派走（同戰士、武僧）：專心夜族還沒抽到就往怪堆衝的話，局外不點第 4～6 波被圍死
                    const vampBest = VAMP_SCHOOLS.reduce((a, s) => schoolPoints(s) > schoolPoints(a) ? s : a);
                    const vampMain = runClass() !== 'vampire' ? null : B.focus && schoolLearned(B.focus) ? B.focus : schoolLearned(vampBest) ? vampBest : null;
                    // 月夜貼上去是為了撕咬：還沒拿到撕咬就站在飛刃射程外打（真人也是），沒有撕咬也往怪堆衝的話局外不點第 3～4 波一波挨兩條血
                    if (VAMP_DIVE[vampMain] && VAMP_DIVE[vampMain]() && !gameState.betweenWaves && Math.hypot(hx, hy) < 0.1 && (gameState.vamp.moonT > 0 || p.currentHealth > p.maxHealth * BOT_DIVE_HP)) {
                        const { nm, nd } = meleeTarget(p, BOT_WAR_SEEK);
                        if (nm) { if (nd > BOT_VAMP_HOLD + (nm.radius || 0)) { hx = (nm.pos.x - p.pos.x) / (nd || 1); hy = (nm.pos.y - p.pos.y) / (nd || 1); } else hold = true; }
                    }
                    if (runClass() === 'monk' && !monkRest && !hold && Math.hypot(hx, hy) < 0.1) {
                        const { nm, nd } = meleeTarget(p, BOT_WAR_SEEK);
                        if (nm) {
                            const ux = (nm.pos.x - p.pos.x) / (nd || 1), uy = (nm.pos.y - p.pos.y) / (nd || 1);
                            if (nd > BOT_WAR_HOLD) { hx = ux; hy = uy; } else { hx = ux * 0.05; hy = uy * 0.05; }
                        }
                    }
                    // 只剩最後幾隻（清場、首領）而且等了 BOT_GROVE_LURE 秒都不過來，就離開林地走過去打：橡樹不會走，停在遠處的首領
                    // （最終首領幾乎站著施法）永遠打不到，一直守著的話一整場首領一滴血都沒掉（點滿專心聖林輸的全是時間到）。
                    // 一剩下就走的話第一隻首領（會走過來）被德魯伊自己送上門，聖林前期只有橡樹，3/8 倒在第 5 波。真人會先在林地等牠過來
                    B.straggleSince = gameState.straggling ? B.straggleSince ?? B.t : null;
                    if (runClass() === 'druid' && !(B.t - (B.straggleSince ?? B.t) >= BOT_GROVE_LURE) && Math.hypot(hx, hy) < 0.1) {
                        let oak = null, od = Infinity;
                        // 守著最老那棵（林地中心）：種樹也只種在它旁邊
                        oak = eldestOak(); od = oak ? distanceSq(oak.pos, p.pos) : Infinity;
                        if (oak && od > BOT_GROVE_RETURN * BOT_GROVE_RETURN) { hx = oak.pos.x - p.pos.x; hy = oak.pos.y - p.pos.y; }
                    }
                    // 精靈：一直在動（停下來射速掉回原本）。怪靠近就往反方向退，夠遠就繞著怪群側移、稍微往外拉
                    // 只剩幾隻在射程內（清場、最終首領）也一樣：清場時的走法是走向怪，精靈很脆，走過去會被圍
                    if ((elfMain === 'trapper' || elfMain === 'moonlight') && !gameState.betweenWaves && Math.hypot(hx, hy) < 0.1) {
                        const e = elfState();
                        let nd = Infinity;
                        for (const m of gameState.monsters) { if (!m.isAlive || m.stealthed) continue; nd = Math.min(nd, distanceSq(m.pos, p.pos)); }
                        nd = Math.sqrt(nd);
                        if (elfMain === 'trapper' && nd < bowRange()) {
                            if (e.armed) hold = true;
                        } else if (elfMain === 'moonlight' && e.moons.length && !bl('moonFollow')) {
                            // 有追月時月光圈貼著主角走，照一般精靈邊退邊射就一直在圈裡；還繞小圈等於站著讓怪圍上來（後段每被碰一下一成血，實測）
                            const o = e.moons.reduce((a, b) => distanceSq(a, p.pos) < distanceSq(b, p.pos) ? a : b), R = moonR();
                            const dx = o.x - p.pos.x, dy = o.y - p.pos.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
                            if (d > R * BOT_MOON_IN) { hx = ux; hy = uy; }
                            else { const pull = (d - R * BOT_MOON_ORBIT) / (R * BOT_MOON_ORBIT); hx = -uy * B.moonSpin + ux * pull; hy = ux * B.moonSpin + uy * pull; }
                        }
                    }
                    if (runClass() === 'elf' && !hold && Math.hypot(hx, hy) < 0.1) {
                        let nm = null, nd = Infinity;
                        for (const m of gameState.monsters) { if (!m.isAlive || m.stealthed) continue; const d = distanceSq(m.pos, p.pos); if (d < nd) { nd = d; nm = m; } }
                        if (nm && (!gameState.straggling || nd < bowRange() * bowRange())) {
                            const d = Math.sqrt(nd) || 1, ax = (p.pos.x - nm.pos.x) / d, ay = (p.pos.y - nm.pos.y) / d;
                            const out = d > bowRange() * 0.8 ? -0.5 : BOT_ELF_OUT;
                            // 首領在射程外而身邊沒有貼上來的怪：往首領走。只看最近的怪的話，最終首領站在遠處叫骷髏，精靈一直繞著骷髏打，
                            // 首領只有一成多的時間在射程內（專心陷阱局外點滿 8 局全是最後一隻首領時間到，238 秒只扣三分之一）。真人會往首領那邊靠
                            const boss = gameState.monsters.find(m => m.isAlive && !m.stealthed && m instanceof BossMonster);
                            const bd = boss ? Math.hypot(boss.pos.x - p.pos.x, boss.pos.y - p.pos.y) || 1 : 0;
                            if (d < BOT_ELF_KITE) { hx = ax; hy = ay; }
                            else if (boss && bd > bowRange() * BOT_ELF_CLOSE) { hx = (boss.pos.x - p.pos.x) / bd; hy = (boss.pos.y - p.pos.y) / bd; }
                            // 最近的怪在射程外：直接走過去。只靠側移時的往內拉，跟會保持距離的怪（墓地祭司、繞著夥伴打的野豬）
                            // 會卡在射程邊上一起繞圈，整波一支箭都沒射出去、怪滿血卡到時間到（森林之友、打帶跑好幾局這樣輸）
                            else if (d > bowRange() * BOT_ELF_CLOSE) { hx = -ax; hy = -ay; }
                            else { B.strafe = B.strafe || 1; if (Math.random() < 0.01) B.strafe *= -1; hx = -ay * B.strafe + ax * out; hy = ax * B.strafe + ay * out; }
                        }
                    }
                    if (rogueMain && !gameState.betweenWaves && Math.hypot(hx, hy) < 0.1) {
                        const r = rogueState();
                        const hook = rogueMain === 'kusarigama' ? r.hooks.find(h => h.state === 'hooked' && h.m.isAlive) : null;
                        if (hook) {
                            const dx = p.pos.x - hook.m.pos.x, dy = p.pos.y - hook.m.pos.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
                            // 勾著的時候：身邊 KITE_R 內有怪就邊退邊繞（kiteDir：往怪最少的方向、偏好沿著上一格的方向繞成弧線、順路撿經驗），
                            // 夠安全就回頭衝去撿成堆的經驗；身邊沒怪先去撿經驗，再把鏈子拉直繞圈。
                            // 只繞著被勾的那隻轉的話不看身邊的怪，場上 30～70 隻時直接繞進怪堆被圍死（真人會拉著跑）；
                            // 鏈子打倒的怪都在一個鏈長外，經驗掉在那裡：只顧著退、只看 200 內最近一顆的話整大波撿不到
                            // （錄影：局外點滿專心鎖鐮第 4 大波每秒打倒 7 隻，卻連續 387 秒沒升級，地上留了 2700 點經驗）
                            const near = [];
                            for (const m of gameState.monsters) {
                                if (!m.isAlive || m.stealthed || m === hook.m || m instanceof BossMonster) continue;
                                const q = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
                                if (q < KITE_R) near.push({ m, d: q, w: 1 });
                            }
                            const pile = near.length ? safePile(near) : bestPile();
                            if (pile) { hx = pile.pos.x - p.pos.x; hy = pile.pos.y - p.pos.y; }
                            else if (near.length) [hx, hy] = kiteDir(near);
                            else if (d < chainLength() * BOT_CHAIN_TAUT) { hx = ux; hy = uy; } else { hx = -uy; hy = ux; }
                        } else if (rogueMain === 'bladedance') {
                            // 貼著怪群的邊繞圈：最近的怪落在旋風圈的外緣，一邊繞一邊讓追上來的怪撞進旋風。
                            // 站著不動的話四面的怪一起圍上來咬（局外不點第 4～5 波就倒）；走到怪群中心更快；
                            // 打首領站在正中間，重踏的紅圈出來走不出去
                            let nm = null, nd = Infinity, n = 0, cx = 0, cy = 0;
                            monsterGrid.forEachInRadius(p.pos, BOT_BLADE_SEEK, m => {
                                if (!m.isAlive || m.stealthed) return;
                                const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y) - m.radius * 0.5;
                                if (d < nd) { nd = d; nm = m; }
                                if (d < BOT_BLADE_SEEK * 0.5) { n++; cx += m.pos.x; cy += m.pos.y; }
                            });
                            // 首領在場就繞著首領轉，讓圍上來的小怪自己撞進旋風。只繞最近的怪的話，最終首領叫出來的怪海把人一路帶走，
                            // 首領大半時間不在旋風裡（錄影：局外點滿專心刀舞，最終首領 111 秒只打掉一半多）。真人會貼著首領打
                            const bladeBoss = gameState.monsters.find(m => m.isAlive && !m.stealthed && m instanceof BossMonster);
                            if (bladeBoss) { nm = bladeBoss; nd = Math.hypot(nm.pos.x - p.pos.x, nm.pos.y - p.pos.y) - nm.radius * 0.5; n = 0; }
                            if (nm) {
                                const edge = r.bladeR * BOT_BLADE_EDGE, d = Math.hypot(nm.pos.x - p.pos.x, nm.pos.y - p.pos.y) || 1;
                                // 往外：離開身邊怪群的中心（沒有就離開最近那隻）
                                let ox = p.pos.x - (n ? cx / n : nm.pos.x), oy = p.pos.y - (n ? cy / n : nm.pos.y);
                                const od = Math.hypot(ox, oy) || 1; ox /= od; oy /= od;
                                const tx = -oy * B.bladeSpin, ty = ox * B.bladeSpin;
                                if (nd < edge * BOT_BLADE_EDGE) { hx = ox + tx; hy = oy + ty; }
                                else if (nd > edge) { hx = (nm.pos.x - p.pos.x) / d; hy = (nm.pos.y - p.pos.y) / d; }
                                else { hx = tx; hy = ty; }
                            }
                        } else if (rogueMain === 'sleevebow') {
                            let nm = null, nd = Infinity;
                            for (const m of gameState.monsters) { if (!m.isAlive || m.stealthed) continue; const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y); if (d < nd) { nd = d; nm = m; } }
                            // 最近的怪在射程外：走過去再停下來裝。原本只會原地裝、裝滿往後退，射程外的怪（遠遠放紅光的血眼）
                            // 打不到也不靠過去，齊射往退的方向射空，局外不點第 4 波拖到一百多秒（真人會靠過去）
                            // 有標記的目標就往目標靠：齊射只射最近的怪，要走到目標變成最近的那隻。首領戰只往最近的怪靠的話，一路打首領生的腐屍、首領一直在畫面外，打到索命倒數
                            // 怪貼上來時手上有 BOT_SLEEVE_MIN 支以上才邁步齊射（順便推開前排），沒有就站著裝：貼近一律後退的話，
                            // 第 10 波首領的腐屍一直貼在身邊，整場裝箭數都是 0、一支沒射出去，首領 85 秒滿血（真人會站一下裝幾支再射）
                            // 怪海裡射程內還有怪就先打眼前的：為了遠處一隻標記的目標一路走過去的話，手上一直是 0 支（走著不能裝），穿過整群怪一箭沒射
                            const mark = r.targets.find(x => x.isAlive && !x.stealthed);
                            const goal = mark && (gameState.duel || nd > sleeveRange() * BOT_SLEEVE_CLOSE) ? mark : nm, gd = goal ? Math.hypot(goal.pos.x - p.pos.x, goal.pos.y - p.pos.y) || 1 : 0;
                            const away = () => { hx = (p.pos.x - nm.pos.x) / (nd || 1); hy = (p.pos.y - nm.pos.y) / (nd || 1); };
                            if (nm && nd < BOT_SLEEVE_NEAR) { if (r.loaded >= BOT_SLEEVE_MIN) away(); else hold = true; }
                            else if (goal && gd > sleeveRange() * BOT_SLEEVE_CLOSE && r.loaded === 0) { hx = (goal.pos.x - p.pos.x) / gd; hy = (goal.pos.y - p.pos.y) / gd; }
                            // 裝滿了要邁一步才射：怪還沒貼上來就往最近的結晶走（真人會順路撿）。一律往後退的話結晶全留在原地，
                            // 錄影看到滿地藍色結晶、第二大波才 6 級，看起來像袖箭清不動怪，其實是沒撿經驗
                            else if (nm && r.loaded >= sleeveCap()) {
                                let orb = null, od = BOT_PILE_SEEK * BOT_PILE_SEEK;
                                for (const o of gameState.orbs) { const q = distanceSq(o.pos, p.pos); if (q < od) { od = q; orb = o; } }
                                if (orb && od > 1) { const d = Math.sqrt(od); hx = (orb.pos.x - p.pos.x) / d; hy = (orb.pos.y - p.pos.y) / d; } else away();
                            }
                            else hold = true;
                        } else if (rogueMain === 'venomschool') {
                            let n = 0, cx = 0, cy = 0;
                            monsterGrid.forEachInRadius(p.pos, BOT_VENOM_SEEK, m => { if (m.isAlive && !m.stealthed) { n++; cx += m.pos.x; cy += m.pos.y; } });
                            if (n > 0) {
                                const dx = p.pos.x - cx / n, dy = p.pos.y - cy / n, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, pull = (BOT_VENOM_ORBIT - d) / BOT_VENOM_ORBIT;
                                hx = -uy + ux * pull; hy = ux + uy * pull;
                                // 繞圈的方向當成拉力交給 kiteDir，一樣避開擋在前面的怪：只照中心轉圈的話一路穿過怪群，
                                // 火力跟刀舞一樣（damage-source 每段每秒點數相當），一局被小怪打掉的血卻是別派的五倍（rg7b：中位 4.6 條 vs 0.8～1.2 條）
                                const near = [];
                                for (const m of gameState.monsters) {
                                    if (!m.isAlive || m.stealthed || m instanceof BossMonster) continue;
                                    const q = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
                                    if (q < KITE_R) near.push({ m, d: q, w: 1 });
                                }
                                if (near.length) { const l = Math.hypot(hx, hy) || 1; [hx, hy] = kiteDir(near, { x: hx / l, y: hy / l, w: BOT_VENOM_PULL }); }
                            }
                        } else {
                            // 鎖鐮沒勾住時：身邊 KITE_R 內有怪就照勾住時那樣邊退邊繞、順路撿經驗；沒有才去追標記的目標，走到飛刀射程內（鐮刀也優先勾牠）。
                            // 只追目標的話，目標在 BOT_ROGUE_HUNT 內就整格不動：第 6～9 波的小怪一勾就死、鐮刀等 4 秒冷卻，
                            // 這段站在原地讓整群怪圍上來（錄影：專心鎖鐮第 9 波站著被吞掉；ks7b 輸的 6 局都死在怪海，真人這時會繼續走）
                            const near = [];
                            for (const m of gameState.monsters) {
                                if (!m.isAlive || m.stealthed || m instanceof BossMonster) continue;
                                const q = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
                                if (q < KITE_R) near.push({ m, d: q, w: 1 });
                            }
                            const t = r.targets.find(x => x.isAlive);
                            const pile = near.length ? safePile(near) : null;
                            if (pile) { hx = pile.pos.x - p.pos.x; hy = pile.pos.y - p.pos.y; }
                            else if (near.length) [hx, hy] = kiteDir(near);
                            else if (t && distanceSq(t.pos, p.pos) > BOT_ROGUE_HUNT * BOT_ROGUE_HUNT) { hx = t.pos.x - p.pos.x; hy = t.pos.y - p.pos.y; }
                        }
                    }
                    // 只剩最後幾隻、而且沒有要閃的東西：走過去收尾。站在原地的話，停在射程外的遠程怪（血瞳 190）永遠打不到，這一波收不掉
                    // 剩下的怪都在遠處（例：兩隻巫醫互補血、站在大軍搆不到的地方，首領又等著場上清空才下來）也一樣走過去，真人會帶大軍過去
                    // 刻意站著（hold）的那一格不拉走：首領戰場上剩不到幾隻，袖箭每一格想站著裝箭都被拉去追最近的怪，整場首領戰一格都沒站定、一支箭都沒裝上
                    if ((gameState.straggling || (fight === 0 && !gameState.betweenWaves)) && !hold && Math.hypot(hx, hy) < 0.1) {
                        let nm = null, nd = Infinity;
                        for (const m of gameState.monsters) { if (!m.isAlive || m.stealthed) continue; const d = distanceSq(m.pos, p.pos); if (d < nd) { nd = d; nm = m; } }
                        if (nm && nd > BOT_FINISH_DIST * BOT_FINISH_DIST) { hx = nm.pos.x - p.pos.x; hy = nm.pos.y - p.pos.y; }
                    }
                    // 亡靈法師像真人一樣打：近戰怪靠過來就邊退邊繞（往近戰怪最少的方向走，被包圍也找得到缺口），
                    // 身邊清乾淨了才去打站在遠處射人的怪（血瞳、吐毒怪），走到魂彈搆得到為止。
                    // 只在貼身時才退的話，四面的推力互相抵消、被包圍時站著不動；不主動去打遠程怪的話，
                    // 沒有大軍的打法（只走法師、新星）會被牠們一直射到死
                    if (runClass() === 'necro' && !gameState.betweenWaves && Math.hypot(hx, hy) < 0.1) {
                        // 有近戰怪就邊退邊繞（kiteDir）。身邊沒有近戰怪時，先去撿 ORB_SEEK_R 內最划算的一堆（附近 ORB_CLUSTER 內的總經驗 ÷ 距離），
                        // 再去追遠程怪；遠程怪就在 RANGED_NEAR 內的話先打牠
                        // 主修怨靈（光環、結霜都要怪待在圈裡）：首領在場時把牠圈在怨靈的光環裡打，不把牠當成要退開的近戰怪。
                        // 只顧著退的話首領大半場在光環外（專心怨靈打最終首領的時間線：前 50 秒離首領 200～460，首領只掉 7% 血）。真人會貼著首領、看到預警再閃
                        const NECRO_SCHOOLS = ['skel', 'eye', 'wraith', 'mage'], BOT_WRAITH_HUG = 90, BOT_WRAITH_PULL = 1.2;
                        const wraithMain = gameState.units.Wraith.count > 0 && (B.focus || NECRO_SCHOOLS.reduce((a, s) => schoolPoints(s) > schoolPoints(a) ? s : a)) === 'wraith';
                        const hugBoss = wraithMain ? gameState.monsters.find(m => m.isAlive && !m.stealthed && m instanceof BossMonster) : null;
                        const hugD = hugBoss ? Math.hypot(hugBoss.pos.x - p.pos.x, hugBoss.pos.y - p.pos.y) || 1 : 0;
                        const hugPull = hugBoss && hugD > BOT_WRAITH_HUG ? { x: (hugBoss.pos.x - p.pos.x) / hugD, y: (hugBoss.pos.y - p.pos.y) / hugD, w: BOT_WRAITH_PULL } : null;
                        const melee = [];
                        let ranged = null, rd = Infinity;
                        for (const m of gameState.monsters) {
                            if (!m.isAlive || m.stealthed || m === hugBoss) continue;
                            const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
                            if ((m.config.attackRange || 0) >= RANGED_FOE && !(m instanceof BossMonster)) { if (d < rd) { rd = d; ranged = m; } }
                            else if (d < KITE_R) melee.push({ m, d, w: m instanceof BossMonster ? BOSS_W : 1 });
                        }
                        if (melee.length) {
                            // 每個方向的危險度：朝著哪隻近戰怪走、離牠多近；再偏好沿著上一次的方向，才會繞成弧線而不是左右抖
                            [hx, hy] = kiteDir(melee, hugPull);
                            const pile = safePile(melee);
                            if (pile) { hx = pile.pos.x - p.pos.x; hy = pile.pos.y - p.pos.y; }
                        } else if (hugPull) { hx = hugPull.x; hy = hugPull.y; }
                        else if (!hugBoss) {
                            const pile = bestPile();
                            const rangedFirst = ranged && rd < RANGED_NEAR && rd > mageBoltRange() * 0.85;
                            if (pile && !rangedFirst) { hx = pile.pos.x - p.pos.x; hy = pile.pos.y - p.pos.y; }
                            else if (ranged && rd > mageBoltRange() * 0.85) { hx = ranged.pos.x - p.pos.x; hy = ranged.pos.y - p.pos.y; }
                        }
                    }
                    // 吸血鬼不去聖水（靈泉會燙）；亡靈法師身邊有近戰怪時先打完再去
                    // 二選一時挑比較需要的那座：殘血先拿靈泉，其他先開寶棺（祝福），再來才是祭壇
                    const RELIC_PREF = { coffin: 0, altar: 1, spring: 2 };
                    const relicRank = (x) => x.kind === 'spring' && p.currentHealth < p.maxHealth * 0.5 ? -1 : RELIC_PREF[x.kind];
                    // 袖箭走著不能裝箭：射程內有怪時，只在剛齊射完那一小段（BOT_SLEEVE_STRIDE 秒，連發還在射）順路往遺跡走，接著照樣停下來裝。
                    // 一路直直走去遺跡的話十幾秒一箭沒射，怪從十幾隻圍到八十隻（量過：倒下前 10～15 秒手上都是 0 支）
                    if (rogueMain === 'sleevebow') { const ld = rogueState().loaded; if (B.sleevePrev > 0 && ld === 0) B.sleeveShotAt = B.t; B.sleevePrev = ld; }
                    const sleeveBusy = rogueMain === 'sleevebow' && !gameState.betweenWaves && B.t - (B.sleeveShotAt ?? -9) > BOT_SLEEVE_STRIDE && monsterGrid.anyWithin(p.pos, sleeveRange());
                    // 真人看到遺跡就去讀完（寶棺是一張祝福）：去遺跡蓋過各派的走法（繞圈、風箏、鑽怪堆、守林地），只讓給閃避。
                    // 只在「各派都沒有要走」的空檔才去的話，一直在走的派一局讀 0～0.3 座寶棺、站著的派（蝙蝠、盾牆、袖箭）讀 7～10 座，
                    // 一局差將近十張卡，量到的「一派拿滿 30 張」其實是機器人沒去讀遺跡。
                    // 靈泉只在殘血時去（滿血泉水用不完）；吸血鬼不去（聖水會燙）
                    let swarm = 0;
                    if (crowded) monsterGrid.forEachInRadius(p.pos, BOT_RELIC_SWARM_R, m => { if (m.isAlive && !m.stealthed) swarm++; });
                    const relic = Math.hypot(dodgeX, dodgeY) < 0.1 && !sleeveBusy && swarm < BOT_RELIC_SWARM && gameState.relics.filter(x => !x.done && noticed(x)
                        && !(x.kind === 'spring' && (runClass() === 'vampire' || p.currentHealth >= p.maxHealth * BOT_SPRING_HP))).sort((a, b) => relicRank(a) - relicRank(b))[0];
                    // 走進圈裡就站定等它啟動：一直往正中心擠的話，每格都算「在走」，武僧蓄不了氣、入定不了（量過：專心氣功受的傷大半是這樣挨的）
                    if (relic) { const dx = relic.x - p.pos.x, dy = relic.y - p.pos.y; if (Math.hypot(dx, dy) > BOT_RELIC_STAND) { hx = dx; hy = dy; } else { hx = 0; hy = 0; hold = true; } }
                    else if (BOT_ORBIT[runClass()] && !hold && !gameState.betweenWaves && fight > 0 && Math.hypot(hx, hy) < 0.1) {
                        // 繞著一個定點轉：切線方向＋把半徑拉回 BOT_ORBIT_R；被別的事拉走太遠就換個中心
                        if (!B.orbit || Math.hypot(p.pos.x - B.orbit.x, p.pos.y - B.orbit.y) > BOT_ORBIT_RESET) B.orbit = { x: p.pos.x - BOT_ORBIT_R, y: p.pos.y };
                        const dx = p.pos.x - B.orbit.x, dy = p.pos.y - B.orbit.y, d = Math.hypot(dx, dy) || 1, k = (BOT_ORBIT_R - d) / BOT_ORBIT_R;
                        hx = -dy / d + k * dx / d; hy = dx / d + k * dy / d;
                    }
                    else if (!hold && Math.hypot(hx, hy) < 0.1) { let best = null, bd = 1e9; for (const o of gameState.orbs) { const d = distanceSq(o.pos, p.pos); if (d < bd) { bd = d; best = o; } } if (best && (bd < 250 * 250 || gameState.betweenWaves)) { hx = (best.pos.x - p.pos.x) * 0.01; hy = (best.pos.y - p.pos.y) * 0.01; } }
                    // 首領場地：快到邊緣（含接下來幾秒會塌的那一圈）就往中央走，越靠邊拉得越用力；真人看得到裂開的那一圈
                    const duel = gameState.duel;
                    if (duel && !duel.result) {
                        const ex = p.pos.x - duel.cx, ey = p.pos.y - duel.cy, ed = Math.hypot(ex, ey) || 1;
                        const safe = Math.max(0, duel.r - BOT_ARENA_MARGIN);
                        if (window.__botThrow.includes(Math.ceil(gameState.currentWave / CONFIG.wave.bossEvery))) { hx = ed > 1 ? ex / ed : 1; hy = ed > 1 ? ey / ed : 0; }
                        else if (ed > safe) {
                            const m0 = Math.hypot(hx, hy) || 1, pull = Math.min(3, (ed - safe) / BOT_ARENA_MARGIN * 3);
                            hx = hx / m0 - ex / ed * pull; hy = hy / m0 - ey / ed * pull;
                        }
                    }
                    const mag = Math.hypot(hx, hy);
                    inputState.movementVector = mag > 0 ? { x: hx / mag * Math.min(1, mag), y: hy / mag * Math.min(1, mag) } : { x: 0, y: 0 };
                }
            } else {
                inputState.movementVector = { x: 0, y: 0 };
            }

            const h0 = p.currentHealth;
            updateGame(DT);
            B.t += DT;
            // 主角有多少時間怪看不到（刺客的隱身、煙）：太多的話怪都不打你，不點局外也過得了
            if (heroHiddenNow) B.hid = (B.hid || 0) + DT;
            if (B.cur && p.currentHealth < h0) B.cur.dmg += (h0 - p.currentHealth) / p.maxHealth;
            // 最近 BURST_SECONDS 秒的血量：死的時候看是不是「半血以上幾秒內就歸零」（被秒殺，玩家來不及反應）
            const BURST_SECONDS = 3;
            (B.hpHist ||= []).push([B.t, p.currentHealth / p.maxHealth]);
            while (B.hpHist.length && B.hpHist[0][0] < B.t - BURST_SECONDS) B.hpHist.shift();
            if (B.cur && !gameState.betweenWaves) { B.cur.minHp = Math.min(B.cur.minHp, p.currentHealth / p.maxHealth); B.cur.peak = Math.max(B.cur.peak, gameState.monsters.length); }
            // 首領在不在魂彈射程內（亡靈法師）：首領打很久時，分得出是火力不夠還是一直閃到打不到
            const boss = gameState.monsters.find(m => m.isAlive && m.isBoss);
            // 首領打了幾秒、剩多少血（bt、bhp）：首領有狂暴倒數，看得出各流派打首領多快、差倒數多少
            if (B.cur && boss) {
                B.cur.bossT = (B.cur.bossT || 0) + DT;
                B.cur.bossHp = boss.currentHealth / boss.maxHealth;
                if (typeof mageBoltRange === 'function' && Math.hypot(p.pos.x - boss.pos.x, p.pos.y - boss.pos.y) <= mageBoltRange() + boss.radius) B.cur.bossNear = (B.cur.bossNear || 0) + DT;
            }
            B.maxArmy = Math.max(B.maxArmy || 0, gameState.summons.length);
            // 每升一級記下時間：看升級節奏平不平均（有沒有一段很久不升、又一次連跳好幾級）
            if (gameState.heroLevel !== B.lastLv) { (B.levels ||= []).push(+B.t.toFixed(1)); B.lastLv = gameState.heroLevel; }
            // 一波打超過 STUCK_SECONDS 秒當成卡關：記下場上剩什麼、離法師多遠、在打誰
            if (B.cur && !gameState.betweenWaves && B.t - B.cur.start > STUCK_SECONDS) {
                // queue：還沒出場的怪（countRemainingMonsters 也算它們）；tgtD：牠跟牠的目標隔多遠；near：離牠最近的召喚物多遠、那隻在幹嘛
                B.stuck = {
                    wave: gameState.currentWave, summons: gameState.summons.length, level: gameState.heroLevel, heroHp: Math.round(p.currentHealth / p.maxHealth * 100), queue: gameState.spawnQueue.length, spawnTimer: gameState.spawnTimer, pendingBoss: !!gameState.pendingBoss, entrance: !!gameState.bossEntrance, straggling: gameState.straggling,
                    // 首領卡住時看牠停在哪個狀態（換階段、破防、登場、出招、無敵）、索命倒數有沒有在走，以及畫面是不是停在選卡
                    // fightT 很小＝首領才剛落地：卡的是落地前那段清小怪，不是首領本身
                    draft: !!gameState.draftOpen, intro: !!gameState.bossIntro,
                    boss: (b => b && { phase: b.phase, transT: +b.transT.toFixed(2), fightT: +b.fightT.toFixed(1), act: b.act ? (b.lastMove || 1) : null, recover: +(b.recover || 0).toFixed(2), inv: b.invulnerable, air: !!b.airborne })(gameState.monsters.find(m => m.isAlive && m.isBoss)),
                    mons: gameState.monsters.filter(m => m.isAlive).slice(0, 10).map(m => {
                        const s = summonGrid.nearest(m.pos, 2000);
                        return {
                            type: m.config.type, hp: Math.round(m.currentHealth), maxHp: Math.round(m.maxHealth), d: Math.round(Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y)), stealthed: !!m.stealthed, flying: !!m.flying,
                            tgt: m.target ? (m.target === p ? 'player' : (m.target.config?.type || 'orb')) : null, tgtD: m.target ? Math.round(Math.hypot(m.pos.x - m.target.pos.x, m.pos.y - m.target.pos.y)) : null,
                            near: s ? { type: s.config.type, d: Math.round(Math.hypot(m.pos.x - s.pos.x, m.pos.y - s.pos.y)), hasTarget: !!s.target, returning: !!s.isReturning, retreat: !!(s.isRetreatingFromMonster || s.isRetreatingToPlayer) } : null,
                        };
                    }),
                };
                return { over: true };
            }
            if (B.t > MAX_SECONDS) return { over: true };
        return null;
    };
});

// 錄影時一次快轉短一點：每段快轉完才檢查要不要開錄，30 秒一段的話前幾波（一波十幾秒）還沒開錄就打完了
const SIM_SECONDS_PER_CALL = VIDEO ? 2 : 30;
const SIM_DT = 1 / 30;
// 錄到的每一段在整支原始影片裡的起訖秒數
const segments = [];
// 效能：打到這幾波（怪海裡）時，照真的遊戲迴圈一格一格跑 PERF_FRAMES 格（更新 → 畫畫面 → 更新介面），
// 分開量更新、畫圖各花幾毫秒，並用瀏覽器的效能分析器記下哪些函式最花時間（自己花的時間，不含它呼叫的）
// 無頭瀏覽器畫圖沒有顯示晶片幫忙，畫圖的毫秒數比手機上大；看的是哪幾段佔得多，不是絕對值
const PERF_WAVES = (process.env.PERF_WAVES || '').split(',').filter(Boolean).map(Number);
const PERF_FRAMES = +(process.env.PERF_FRAMES || 600);
const PERF_TOP = 30;
const PERF_CUT_FRAMES = 30;
const PERF_CUT_KEYS = ['monsters', 'summons', 'orbs', 'particles', 'visualEffects', 'floatTexts', 'projectiles'];
async function perfSample(wave) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
    const s = await page.evaluate((frames) => {
        const up = [], dr = [];
        let peak = { mon: 0, sum: 0, proj: 0, fx: 0, part: 0, orbs: 0 };
        for (let i = 0; i < frames; i++) {
            const t0 = performance.now();
            const x = window.__botStep(1 / 60);
            const t1 = performance.now();
            drawGame(); updateUI();
            // 讀 1 像素：逼瀏覽器把這格真的畫完。不讀的話畫布指令先記著、隔幾格才一次畫，畫的時間會算到別格去
            canvas.getContext('2d').getImageData(0, 0, 1, 1);
            const t2 = performance.now();
            up.push(t1 - t0); dr.push(t2 - t1);
            const n = { mon: gameState.monsters.length, sum: gameState.summons.length, proj: gameState.projectiles.length, fx: gameState.visualEffects.length, part: gameState.particles.length, orbs: gameState.orbs.length };
            for (const k in n) peak[k] = Math.max(peak[k], n[k]);
            if (x) break;
        }
        const stat = (a) => { const b = [...a].sort((p, q) => p - q); return { avg: +(a.reduce((p, q) => p + q, 0) / a.length).toFixed(2), p95: +b[Math.floor(b.length * 0.95)].toFixed(2), max: +b[b.length - 1].toFixed(2) }; };
        return { frames: up.length, update: stat(up), draw: stat(dr), peak };
    }, PERF_FRAMES);
    // 每一類東西各值多少：停在同一格，輪流把一類清空、各畫 PERF_CUT_FRAMES 次，跟全畫的差就是那一類的成本（含瀏覽器真的塗像素的時間，
    // 那段時間在效能分析器裡記在讀像素上、算不到哪支函式）。all＝全部清空，剩地板、介面這些每格固定的
    const cut = await page.evaluate(([n, keys]) => {
        const g = canvas.getContext('2d');
        const time = () => { const t0 = performance.now(); for (let i = 0; i < n; i++) { drawGame(); g.getImageData(0, 0, 1, 1); } return (performance.now() - t0) / n; };
        time();
        const full = time(), out = { full: +full.toFixed(2) };
        for (const k of [...keys, 'all']) {
            const ks = k === 'all' ? keys : [k], saved = ks.map(x => gameState[x]);
            ks.forEach(x => { gameState[x] = []; });
            out[k] = +(full - time()).toFixed(2);
            ks.forEach((x, i) => { gameState[x] = saved[i]; });
        }
        return out;
    }, [PERF_CUT_FRAMES, PERF_CUT_KEYS]);
    const { profile } = await cdp.send('Profiler.stop');
    await cdp.detach();
    // 每個節點的自己時間 = 取樣到它的次數 × 取樣間隔；同一個函式散在呼叫樹好幾處的加起來
    const dt = new Map();
    for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) || 0) + (profile.timeDeltas[i] || 0));
    const self = new Map();
    let total = 0;
    for (const n of profile.nodes) {
        const t = dt.get(n.id) || 0;
        total += t;
        const f = n.callFrame, key = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
        self.set(key, (self.get(key) || 0) + t);
    }
    // 畫布的原生呼叫（drawImage、fill…）沒有原始碼位置：時間記到呼叫它的那支遊戲函式上，才看得出是哪一段在畫
    const parent = new Map(), byId = new Map(profile.nodes.map(n => [n.id, n]));
    for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
    const owner = new Map();
    for (const n of profile.nodes) {
        let m = n;
        while (m && !m.callFrame.url.includes('/src/')) m = byId.get(parent.get(m.id));
        if (!m) continue;
        const f = m.callFrame, key = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
        owner.set(key, (owner.get(key) || 0) + (dt.get(n.id) || 0));
    }
    console.log(`PERF w${wave} frames=${s.frames} update avg=${s.update.avg} p95=${s.update.p95} max=${s.update.max} | draw avg=${s.draw.avg} p95=${s.draw.p95} max=${s.draw.max} | peak ${JSON.stringify(s.peak)}`);
    for (const [k, t] of [...self].sort((a, b) => b[1] - a[1]).slice(0, PERF_TOP)) console.log(`PERFTOP w${wave} ${(t / total * 100).toFixed(1)}% ${k}`);
    console.log(`PERFCUT w${wave} ${Object.entries(cut).map(([k, v]) => `${k}=${v}`).join(' ')}`);
    for (const [k, t] of [...owner].sort((a, b) => b[1] - a[1]).slice(0, PERF_TOP)) console.log(`PERFJS w${wave} ${(t / total * 100).toFixed(1)}% ${k}`);
}

let r;
for (;;) {
    r = await page.evaluate(([steps, dt]) => {
        for (let i = 0; i < steps; i++) { const x = window.__botStep(dt); if (x) return x; }
        return { over: false, wave: gameState.currentWave, between: gameState.betweenWaves, duel: !!gameState.duel };
    }, [SIM_SECONDS_PER_CALL / SIM_DT, SIM_DT]);
    if (r.over) break;
    const perfDue = PERF_WAVES.find(w => r.wave >= w && !r.between);
    if (perfDue !== undefined) {
        PERF_WAVES.splice(PERF_WAVES.indexOf(perfDue), 1);
        await perfSample(perfDue);
    }
    const due = VIDEO ? VIDEO_WAVES.find(w => r.wave >= w && !r.between && (!VIDEO_DUEL || r.duel)) : undefined;
    if (due === undefined) continue;
    VIDEO_WAVES.splice(VIDEO_WAVES.indexOf(due), 1);
    const s0 = (Date.now() - videoT0) / 1000;
    // 跟真的遊戲迴圈一樣：每一格 updateGame（在 __botStep 裡）→ 畫畫面 → 更新介面
    r = await page.evaluate((sec) => new Promise(res => {
        let last = performance.now();
        const t0 = last;
        const frame = (now) => {
            const x = window.__botStep(Math.min(0.1, (now - last) / 1000));
            last = now;
            drawGame(); updateUI();
            if (x || now - t0 > sec * 1000) { res(x || { over: false }); return; }
            requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    }), VIDEO_SECONDS);
    segments.push([s0, (Date.now() - videoT0) / 1000]);
    if (r.over) break;
}

const out = await page.evaluate(() => ({
    waves: window.__bot.waves, bossEvery: CONFIG.wave.bossEvery, t: window.__bot.t, wonEndless: !!window.__bot.won, wave: gameState.currentWave, stuck: window.__bot.stuck,
    killedBy: gameState.killedBy && gameState.killedBy.config && gameState.killedBy.config.type,
    // 倒在首領波時：那隻首領打了幾秒、剩幾成血（打完的波在每波那行的 bt、bhp）
    bossEnd: window.__bot.cur && window.__bot.cur.bossT ? { wave: window.__bot.cur.wave, bt: +window.__bot.cur.bossT.toFixed(1), bhp: +window.__bot.cur.bossHp.toFixed(2), barmor: +(window.__bot.cur.bossArmor || 0).toFixed(2) } : null,
    levels: window.__bot.levels || [], souls: window.__bot.src, blessings: gameState.blessings, bossDecks: window.__bot.bossDecks || {}, relics: stats().relics /* 生涯統計；每局開一個全新的瀏覽器，等於這一局 */,
    // 每一派這局拿了幾張普通卡（招式卡、稀有、傳說不算）：docs/core-design.md 第 17 條「一派的卡一局拿不滿」看專心那派拿了幾張
    fill: Object.entries(gameState.blessings).reduce((o, [id, n]) => { const B = BLESSINGS[id]; if (B && !B.skill && blessingTier(id) === 'common') o[B.school] = (o[B.school] || 0) + n; return o; }, {}), slots: SCHOOL_SLOTS,
    achv: Object.keys(meta.achv), maxArmy: window.__bot.maxArmy, kills: meta.stats.kills,
    units: Object.fromEntries(Object.entries(gameState.units).filter(([, u]) => u.count || u.level).map(([t, u]) => [t, `${u.count}@L${u.level}`])),
    hero: Math.round(gameState.player.maxHealth),
    // 刺客這局刺殺了幾個目標（每次刺殺都脫身一次）：看脫身多久觸發一次
    rogueTargets: stats().rogueTargets || 0,
    hidden: +((window.__bot.hid || 0) / Math.max(1, window.__bot.t)).toFixed(2),
    // 這一局主力是哪個流派（層數最多的；全軍通用與契約不算）
    build: Object.keys(SCHOOLS).map(s => [s, schoolPoints(s)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0]?.[0] || 'none',
    burst: !gameState.player.isAlive && (window.__bot.hpHist || []).some(([, f]) => f >= 0.5),
    // 死前 3 秒：每種來源打掉幾成血、打了幾下、單下最多幾成
    lastHits: (() => {
        const B = window.__bot, BURST_SECONDS = 3, agg = {};
        for (const [t, k, f] of B.hits) if (t >= B.t - BURST_SECONDS) { const a = agg[k] ||= { f: 0, n: 0, max: 0 }; a.f += f; a.n++; a.max = Math.max(a.max, f); }
        return Object.fromEntries(Object.entries(agg).map(([k, a]) => [k, { f: +a.f.toFixed(2), n: a.n, max: +a.max.toFixed(2) }]));
    })(),
    // 整局主角被誰打掉最多血（佔最大生命的比例加總）
    hurt: Object.fromEntries(Object.entries(window.__bot.hits.reduce((o, [, k, f]) => (o[k] = (o[k] || 0) + f, o), {})).map(([k, f]) => [k, +f.toFixed(2)])),
    decimals: Object.keys(window.__bot.decimals).slice(0, 10),
    blocks: window.__bot.blocks,
    duels: window.__bot.duels,
}));
if (process.env.PROBE) console.log('PROBE', await page.evaluate(() => JSON.stringify(window.__probe)));
if (process.env.BOSSBY === '1') console.log('BOSSTL', await page.evaluate(() => window.__bossTL.join(' | ')));
if (process.env.BOSSBY === '1') console.log('BOSSBY', await page.evaluate(() => { const by = window.__bossBy, tot = Object.values(by).reduce((a, b) => a + b, 0) || 1; return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${Math.round(v / tot * 100)}%`).join(' | ') + ` | total ${Math.round(tot)}`; }));
if (out.stuck) console.log('STUCK', JSON.stringify(out.stuck));
// 最後一波是首領波就印：倒下的局看首領還剩多少血，通關的局看最後一隻打了幾秒（每波那張表沒有最後一波）
console.log('DUELS', out.duels.join(' '));
if (out.bossEnd) console.log('BOSSEND', `wave=${out.bossEnd.wave} bt=${out.bossEnd.bt} bhp=${r.won ? 0 : out.bossEnd.bhp}`);
if (out.decimals.length) console.log('DECIMAL', JSON.stringify(out.decimals));
console.log(`RESULT ${TAG} policy=${POLICY} pick=${PICK} meta=${META} class=${CLASS} focus=${FOCUS || '-'} wave=${out.wave} t=${(out.t / 60).toFixed(1)}min won=${!!r.won || out.wonEndless} killedBy=${out.killedBy} hidden=${out.hidden} throw=${THROW.join(',') || '-'}`);
console.log('BUILD', out.build);
if (!r.won) console.log('BURST', out.burst, JSON.stringify(out.lastHits));
console.log('HURT', JSON.stringify(out.hurt), 'blocks', out.blocks);
console.log('SOULS', JSON.stringify(out.souls));
// 升級節奏：每一級花幾秒；最長的空窗、同一秒內連升幾級
{
    const gaps = out.levels.slice(1).map((t, i) => +(t - out.levels[i]).toFixed(1));
    const burst = Math.max(0, ...out.levels.map(t => out.levels.filter(u => Math.abs(u - t) < 1).length));
    console.log('LEVELS', `n=${out.levels.length} avgGap=${(gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length)).toFixed(1)}s maxGap=${Math.max(0, ...gaps)}s maxBurst=${burst}`, JSON.stringify(gaps));
}
console.log('UNITS', JSON.stringify(out.units), 'heroMaxHp', out.hero);
if (CLASS === 'rogue') console.log('ROGUE', `targets=${out.rogueTargets}`, `perMin=${(out.rogueTargets / (out.t / 60)).toFixed(1)}`);
console.log('RELICS', JSON.stringify(out.relics), 'blessings', Object.values(out.blessings).reduce((a, b) => a + b, 0));
console.log('ACHV', out.achv.length, out.achv.join(' '), 'maxArmy', out.maxArmy);
// 每種怪一局打倒幾隻：圖鑑成就的門檻照這個定
console.log('KILLS', JSON.stringify(out.kills));
console.log('BLESSINGS', JSON.stringify(out.blessings));
for (const [w, d] of Object.entries(out.bossDecks)) console.log(`DECK w${w}`, JSON.stringify(d));
console.log(`FILL slots=${out.slots}`, JSON.stringify(out.fill));
console.log('wave\tdur\tminHp\tdmg\tpeakMon\tsummons\tlost\tevent');
for (const w of out.waves) console.log([w.wave, w.dur, w.minHp.toFixed(2), w.dmg.toFixed(2), w.peak, w.summons, w.lost.toFixed(2), w.ev || '', `xp=${w.xp} lv=${w.lv} left=${w.left} out=${w.out}`, ...(w.wave % out.bossEvery === 0 ? [`inRange=${Math.round((w.bossNear || 0) / Math.max(1e-6, w.bossT || 0) * 100)}%`, `cards=${w.cards}`, `bt=${(w.bossT || 0).toFixed(1)}`, `bhp=${(w.bossHp ?? 1).toFixed(2)}`] : [])].join('\t'));
// 遊戲自己記的對局紀錄（玩家在設定畫面複製出來的就是這一份）：拿來跟真人的局逐欄對照
console.log('RUNLOG');
// 倒下後遊戲先演倒地（hero-down.js），演完才出結算、寫對局紀錄；機器人看到 gameOver 就不再推時間，這裡把演出推完再讀
await page.evaluate((dt) => { for (let i = 0; i < 600 && heroDownActive(); i++) updateGame(dt); }, SIM_DT);
console.log(await page.evaluate(() => formatRunLog(gameState.gameOver ? loadRunLogs().slice(-1)[0] : finishRunLog('quit'))));
if (VIDEO) {
    const raw = await page.video().path();
    await context.close();
    if (segments.length) {
        const cuts = segments.map(([a, b], i) => `[0:v]trim=start=${a.toFixed(2)}:end=${b.toFixed(2)},setpts=PTS-STARTPTS[v${i}]`);
        const filter = `${cuts.join(';')};${segments.map((_, i) => `[v${i}]`).join('')}concat=n=${segments.length}:v=1:a=0[v]`;
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-filter_complex', filter, '-map', '[v]', '-pix_fmt', 'yuv420p', VIDEO]);
        console.log('VIDEO', VIDEO, segments.map(([a, b]) => `${(b - a).toFixed(0)}s`).join(' + '));
    }
    rmSync(videoDir, { recursive: true, force: true });
}
await browser.close();
