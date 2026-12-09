// 祝福準則對照：把卡面、同派其他的卡、docs/balance.md 第七節的條目一起印出來，設計或改一張卡時逐條對。
// 用法（開發伺服器要開著）：
//   node tools/blessing-check.mjs <卡的代號...>     這幾張卡各自的卡面、同派的卡、可疑的地方，最後印全部條目
//   node tools/blessing-check.mjs --school <流派>   那一派全部的卡
//   node tools/blessing-check.mjs --all             只掃全部卡片可疑的地方（不印條目）
// 卡面文字直接從頁面上的祝福表讀，跟玩家看到的一樣；條目原文直接從文件讀。
// 「可疑」是照關鍵字掃出來要人看的清單，不是結論；寫得成規則的幾條在 src/blessings.js 的 checkBlessingText，違反時開頁面就報錯。
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL = `http://localhost:${process.env.PORT || 8765}/`;
const TIER_NAMES = { common: '普通', rare: '稀有', legend: '傳說' };
// 說明超過這麼多字就列出來看（第 9 條「一行、十幾個字」；招式卡要交代整個招式，本來就長，不列）
const LONG_DESC = 30;
// [第幾條, 掃卡面的樣式, 提醒什麼]
const SUSPECTS = [
    [4, /傷害\s*[+＋×x]\s*\d|傷害(提高|增加|加倍|翻倍)|多\s*\d+%\s*傷害/, '有「傷害 +／×」：是帶條件的效果，還是純加傷害？'],
    [2, /(血量|移速|攻速|射程|範圍|間隔|冷卻|上限|速度|半徑|時間)\s*[+＋\-−]\s*\d/, '純加數字：選了看得出來嗎？同派要換卡時先換這種'],
    [3, /，並|；|，且|同時|，再|還會|，也|另外/, '可能是兩個效果'],
    [8, /身邊每|每多一隻|光環裡的(骷髏|眼魔|怨靈|狼|兵)/, '條件是不是看召喚物站在哪？'],
    [9, /每有一張|每拿一張|每多一張/, '數字看了別張卡'],
    [12, /你(衝|瞬|閃到|跳到)|瞬移|傳送/, '主角會被移動嗎？'],
    [13, /拉向你|吸向你|吸過來|拉到你|往你身邊/, '把怪往主角拉近？'],
    [14, /隱身|無敵|看不到你|不理你|追丟/, '主角安全：多久一次、一次多久？'],
    [15, /首領/, '卡面提到首領：是不是另一套算法？'],
];

function criteria() {
    const doc = readFileSync(join(ROOT, 'docs', 'balance.md'), 'utf-8').split(/\r?\n/);
    const from = doc.findIndex(l => l.startsWith('## 七'));
    const out = [];
    for (const l of doc.slice(from + 1)) { if (l.startsWith('## ')) break; const m = l.match(/^(\d+)\. (.+)$/); if (m) out.push([+m[1], m[2]]); }
    if (!out.length) throw new Error('docs/balance.md 第七節讀不到編號條目');
    return out;
}

const args = process.argv.slice(2);
if (!args.length) { console.error('usage: node tools/blessing-check.mjs <卡的代號...> | --school <流派> | --all'); process.exit(1); }

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));
await page.goto(URL);
try { await page.waitForFunction(() => typeof appScreen !== 'undefined' && appScreen === 'title', null, { timeout: 30000 }); }
catch { console.error(`頁面沒有開起來（${URL}）：${pageErrors.join('；') || '開發伺服器有開嗎？'}`); await browser.close(); process.exit(1); }
const cards = await page.evaluate(() => {
    const strip = h => String(h).replace(/<[^>]+>/g, '');
    return Object.keys(BLESSINGS).map(id => {
        const b = BLESSINGS[id];
        return { id, name: b.name, school: b.school, duo: b.duo || null, tier: blessingTier(id), skill: !!b.skill, max: b.max,
            cls: Object.keys(CLASSES).filter(c => CLASSES[c].schools.includes(b.school) || (b.duo || []).some(s => CLASSES[c].schools.includes(s))),
            desc: strip(b.desc(b)), gain: strip(unitGainText(id) || ''), icon: blessIcon(id) };
    });
});
await browser.close();

const line = c => `${(TIER_NAMES[c.tier] || c.tier).padEnd(2)} ×${c.max} ${c.id.padEnd(18)} ${c.name}｜${c.desc}${c.gain ? `  〔${c.gain}〕` : ''}`;
const suspects = c => [
    ...SUSPECTS.filter(([, re]) => re.test(c.desc)).map(([n, , why]) => `第 ${n} 條 ${why}`),
    ...(!c.skill && c.desc.length > LONG_DESC ? [`第 9 條 說明 ${c.desc.length} 個字`] : []),
];
const inSchool = (c, s) => c.school === s || (c.duo || []).includes(s);

if (args[0] === '--all') {
    for (const c of cards) { const s = suspects(c); if (s.length) console.log(`${(c.cls.join('/') || '-').padEnd(8)} ${c.school.padEnd(12)} ${line(c)}\n      → ${s.join('；')}`); }
    process.exit(0);
}
const wanted = args[0] === '--school' ? cards.filter(c => inSchool(c, args[1])) : args.map(id => cards.find(c => c.id === id) || id);
const missing = wanted.filter(c => typeof c === 'string');
if (missing.length || !wanted.length) { console.error(`祝福表裡沒有：${missing.join('、') || args[1]}`); process.exit(1); }

const shown = new Set();
for (const c of wanted) {
    console.log(`\n【${c.name}】${c.cls.join('/')} ${c.school}${c.duo ? `（雙流派 ${c.duo.join('＋')}）` : ''}`);
    console.log(`  ${line(c)}`);
    const s = suspects(c);
    console.log(s.length ? `  要看：${s.join('；')}` : '  關鍵字沒掃到可疑的地方（不代表每一條都過）');
    if (args[0] === '--school' || shown.has(c.school)) continue;
    shown.add(c.school);
    console.log(`  同派的卡（第 5、6、21 條拿來比）：`);
    for (const o of cards.filter(o => o.id !== c.id && inSchool(o, c.school))) console.log(`    ${line(o)}`);
}
console.log('\n逐條對（docs/balance.md 第七節）：每一條寫得出理由才算過');
for (const [n, text] of criteria()) console.log(`  ${String(n).padStart(2)}. ${text}`);
// 跑完的戳記：.claude/hooks/blessing-guard.mjs 看這些檔的時間判斷改卡前、commit 前有沒有對過（檔名是卡的代號，整派是 school_<流派>）
const STAMPS = join(ROOT, '.scratch', 'blessing-check');
mkdirSync(STAMPS, { recursive: true });
for (const name of args[0] === '--school' ? [`school_${args[1]}`] : wanted.map(c => c.id)) writeFileSync(join(STAMPS, name), new Date().toISOString());
