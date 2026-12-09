// 對照核心設計的驗收表：讀 tools/bal.sh 跑出來的紀錄，照 docs/core-design.md 的條目一條一條列「條目原文＋量到的數字」。
// 用法：node tools/design-check.mjs <資料夾或 .scratch/bal 底下的名稱開頭...>      例：node tools/design-check.mjs d1 n4
//
// 量測工具印什麼，人就會去追什麼：印「平均倒在第幾段」的話，會一直把最低的流派往上補，
// 而文件要的（首領考專注、局外點滿要通關、不用搭就很強的要修）沒有人看。所以這裡只印文件有寫的東西，條目原文直接從文件讀。
// 只列數字、不替條目訂及格線：文件裡只有第 5、20 條是硬標準，其他是方向，及格線訂死了就變成另一把自己發明的尺。
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BAL = join(ROOT, '.scratch', 'bal');
// 少於這麼多局的比例不能當結論（一局一局的運氣差很多），照樣列出來但標「局數不足」
const MIN_RUNS = 8;
const FINAL_SEGMENT = 25, SEGMENTS_PER_WAVE = 5;
// 機器人量不到的條目：每次都列出來，免得「數字都好看」被當成整份設計都驗過了
const NEEDS_EYES = [7, 12, 14, 15];
// bal.sh 用 HOLDOUT=1 跑的那批在 seed.txt 開頭寫這個詞
const HOLDOUT_MARK = '驗收';

// ---- 條目原文：docs/core-design.md 裡「數字. 」開頭的那幾行，0 是「一句話」那一節 ----
function clauses() {
    // 文件在 Windows 上 checkout 出來可能是 CRLF（另開的 worktree 就是）：行尾的 CR 會讓條目對不上
    const doc = readFileSync(join(ROOT, 'docs', 'core-design.md'), 'utf-8').split(/\r?\n/);
    const out = {};
    for (const line of doc) { const m = line.match(/^(\d+)\. (.+)$/); if (m) out[m[1]] = m[2]; }
    const i = doc.findIndex(l => l.startsWith('## 一句話'));
    out[0] = doc.slice(i + 1, doc.findIndex((l, j) => j > i && l.startsWith('## '))).join(' ').replace(/\s+/g, ' ').trim();
    return out;
}
const CLAUSE = clauses();
const quote = n => `【${n === 0 ? '一句話' : `第 ${n} 條`}】${CLAUSE[n]}`;

// 給 bal.sh 用：印某一條的原文，沒有這一條就失敗
if (process.argv[2] === '--clause') {
    const n = process.argv[3];
    if (!(n in CLAUSE)) { console.error(`docs/core-design.md 沒有第 ${n} 條（有 0～${Object.keys(CLAUSE).length - 1}，0 是「一句話」那一節）`); process.exit(1); }
    console.log(quote(+n));
    process.exit(0);
}

// ---- 讀紀錄 ----
const dirs = [];
for (const a of process.argv.slice(2)) {
    if (existsSync(a) && statSync(a).isDirectory()) dirs.push(a);
    else if (existsSync(BAL)) for (const d of readdirSync(BAL)) if (d === a || d.startsWith(a + '_')) dirs.push(join(BAL, d));
}
if (!dirs.length) { console.error('usage: node tools/design-check.mjs <資料夾或 .scratch/bal 底下的名稱開頭...>'); process.exit(1); }

const metaKind = m => (m === 'max' || +m === 1) ? 'full' : (m === 'zero' || +m === 0) ? 'none' : 'part';
const runs = [];
const sources = [];
let tuningOnly = false;
for (const d of dirs) {
    // 第一行是種子；後面幾行是程式版本（bal.sh 寫的）
    const seed = existsSync(join(d, 'seed.txt')) ? readFileSync(join(d, 'seed.txt'), 'utf-8').split(/\r?\n/)[0].trim() : '沒記錄';
    if (!seed.startsWith(HOLDOUT_MARK)) tuningOnly = true;
    let n = 0;
    for (const f of readdirSync(d).filter(x => x.endsWith('.log'))) {
        const s = readFileSync(join(d, f), 'utf-8');
        const r = s.match(/^RESULT .*pick=(\S+) meta=(\S+) class=(\S+) focus=(\S+) wave=(\d+) t=([\d.]+)min won=(\w+) killedBy=(\S+)/m);
        if (!r) continue;
        const duels = (s.match(/^DUELS (.*)$/m)?.[1] || '').split(' ').map(x => x.match(/^(\d):(won|down|fall)@(\d+)s$/)).filter(Boolean)
            .map(m => ({ i: +m[1], won: m[2] === 'won', how: m[2], sec: +m[3] }));
        // 最終首領那一場：這局結束時打了幾秒、首領還剩幾成血（沒有這一行＝最終首領還沒落地這局就結束了）
        const end = s.match(/^BOSSEND wave=(\d+) bt=([\d.]+) bhp=([\d.]+)/m);
        runs.push({ pick: r[1], meta: metaKind(r[2]), cls: r[3], focus: r[4] === '-' ? null : r[4], wave: +r[5], min: +r[6], won: r[7] === 'true', killedBy: r[8],
            duels, final: end && +end[1] >= FINAL_SEGMENT ? { sec: +end[2], left: +end[3] } : null,
            thrown: (s.match(/^RESULT .* throw=([\d,]+)/m)?.[1] || '').split(',').filter(Boolean).map(Number),
            levels: +(s.match(/^LEVELS n=(\d+)/m)?.[1] || 0), error: s.includes('PAGEERROR'),
            fill: (m => m ? { slots: +m[1], by: JSON.parse(m[2]) } : null)(s.match(/^FILL slots=(\d+) (\{.*\})$/m)) });
        n++;
    }
    sources.push(`${d.replace(/\\/g, '/').split('/').pop()}（${n} 局，種子：${seed}）`);
}

const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const rate = (list, ok = r => r.won) => `${list.filter(ok).length}/${list.length}${list.length < MIN_RUNS ? '（局數不足）' : ''}`;
const group = (list, key) => { const g = new Map(); for (const r of list) { const k = key(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return g; };
// 這局停在哪：通關、最終首領那一段、或第幾大波的怪海
const endedAt = r => r.won ? '通關' : r.final ? '最終首領' : `第 ${Math.ceil(Math.min(r.wave, FINAL_SEGMENT - 1) / SEGMENTS_PER_WAVE)} 大波怪海`;
const tally = list => [...group(list, endedAt)].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant')).map(([k, v]) => `${k} ${v.length}`).join('、');

const P = console.log;
const full = runs.filter(r => r.meta === 'full'), none = runs.filter(r => r.meta === 'none');
const focused = full.filter(r => r.focus), random = full.filter(r => r.pick === 'random' && !r.focus);

P(`核心設計驗收表（docs/core-design.md）  共 ${runs.length} 局`);
P(`讀的紀錄：${sources.join('、')}`);
if (tuningOnly) P('⚠ 有紀錄不是用驗收種子跑的：反覆調整時看的那批種子只能拿來比改動前後，要下結論得另外用 HOLDOUT=1 跑一批');
if (runs.some(r => r.error)) P(`⚠ ${runs.filter(r => r.error).length} 局有頁面錯誤（PAGEERROR），先看那幾局`);

P(`\n${quote(20)}`);
if (!focused.length && !random.length) P('  沒有局外點滿的局');
for (const [cls, list] of group(focused, r => r.cls)) {
    P(`  ${cls} 專心一派：通關 ${rate(list)}；停在：${tally(list)}`);
    for (const [school, l] of group(list, r => r.focus)) P(`      ${school.padEnd(12)} 通關 ${rate(l)}  停在：${tally(l)}`);
}

P(`\n${quote(0)}`);
P('  「不用搭就很強」看亂選卡通關幾成；「怎麼搭都強不起來」看專心走也不通關的流派（上面那一段）');
for (const [cls, list] of group(random, r => r.cls)) {
    const f = focused.filter(r => r.cls === cls);
    P(`  ${cls} 亂選：通關 ${rate(list)}（專心一派 ${f.length ? rate(f) : '沒跑'}）；停在：${tally(list)}`);
}
if (!random.length) P('  沒有亂選卡的局');

P(`\n${quote(5)}`);
P(none.length ? `  局外不點：打到第一隻首領 ${rate(none, r => r.duels.some(d => d.i === 1))}；整局停在：${tally(none)}` : '  沒有局外不點的局');

P(`\n${quote(7)}`);
P(quote(8));
for (const [label, list] of [['局外點滿', full], ['局外不點', none]]) {
    if (!list.length) continue;
    P(`  ${label}：`);
    for (let i = 1; i < SEGMENTS_PER_WAVE; i++) {
        const d = list.flatMap(r => r.duels.filter(x => x.i === i));
        if (!d.length) continue;
        const w = d.filter(x => x.won).map(x => x.sec);
        P(`      第 ${i} 隻：${d.length} 場，贏 ${w.length}、被打死 ${d.filter(x => x.how === 'down').length}、掉下去 ${d.filter(x => x.how === 'fall').length}；贏的那幾場打了 ${median(w)} 秒（中位；最短 ${Math.min(...w)}、最長 ${Math.max(...w)}）`);
    }
}

P(`\n${quote(13)}`);
for (const [label, list] of [['局外點滿', full], ['局外不點', none]]) {
    const f = list.filter(r => r.final);
    if (!f.length) continue;
    const w = f.filter(r => r.won).map(r => r.final.sec), lost = f.filter(r => !r.won);
    P(`  ${label}：打到最終首領 ${f.length} 場，贏 ${w.length}${w.length ? `（打了 ${median(w)} 秒，中位；最短 ${Math.min(...w)}、最長 ${Math.max(...w)}）` : ''}`
        + (lost.length ? `；輸 ${lost.length}（結束時打了 ${median(lost.map(r => r.final.sec))} 秒、首領還剩 ${Math.round(median(lost.map(r => r.final.left)) * 100)}% 血，中位）` : ''));
    for (const [k, l] of group(lost, r => `${r.cls} ${r.focus || '亂選'}`))
        P(`      ${k.padEnd(20)} 輸 ${l.length} 場：${l.map(r => `${Math.round(r.final.sec)} 秒剩 ${Math.round(r.final.left * 100)}%`).join('、')}`);
}

P(`\n${quote(4)}`);
// 故意輸掉的局（bal.sh 的 /t<第幾隻>）另外列：同一派、同一批種子，差別只有少拿那一張
const natural = full.filter(r => !r.thrown.length);
for (const [lost, list] of [...group(natural, r => Math.min(2, r.duels.filter(d => !d.won).length))].sort((a, b) => a[0] - b[0]))
    P(`  局外點滿、前四隻首領輸 ${lost === 2 ? '2 隻以上' : `${lost} 隻`}：通關 ${rate(list)}`);
for (const [k, list] of group(full.filter(r => r.thrown.length), r => `${r.cls} ${r.focus || '亂選'}`)) {
    const same = natural.filter(r => `${r.cls} ${r.focus || '亂選'}` === k);
    P(`  ${k}：首領都打（${same.length ? `通關 ${rate(same)}` : '沒跑'}）`);
    for (const [t, l] of [...group(list, r => r.thrown.join('、'))].sort()) P(`      故意輸掉第 ${t} 隻：通關 ${rate(l)}；停在：${tally(l)}`);
}

const wins = runs.filter(r => r.won);
P('\n【一局的樣子】一局在動的時間約十五分鐘');
P(wins.length ? `  通關的 ${wins.length} 局：${median(wins.map(r => r.min))} 分鐘（中位；${Math.min(...wins.map(r => r.min))}～${Math.max(...wins.map(r => r.min))}）` : '  沒有通關的局');
P(`\n${quote(17)}`);
if (wins.length) P(`  通關的局升級 ${median(wins.map(r => r.levels))} 次（中位；${Math.min(...wins.map(r => r.levels))}～${Math.max(...wins.map(r => r.levels))}）`);
// 專心的局：那一派的普通卡拿了幾張（滿是 slots）；亂選的局：拿最多的那一派幾張
{
    const filled = runs.filter(r => r.fill && r.meta === 'full');
    const groups = {};
    for (const r of filled) {
        const key = r.focus ? `${r.cls} ${r.focus}` : `${r.cls} 亂選（拿最多的那派）`;
        const n = r.focus ? (r.fill.by[r.focus] || 0) : Math.max(0, ...Object.values(r.fill.by));
        (groups[key] ||= { slots: r.fill.slots, ns: [] }).ns.push(n);
    }
    for (const [k, g] of Object.entries(groups)) P(`  ${k}：一局拿 ${median(g.ns)} 張（中位；${Math.min(...g.ns)}～${Math.max(...g.ns)}），拿滿 ${g.slots} 張的 ${g.ns.filter(n => n >= g.slots).length}/${g.ns.length} 局`);
}

P('\n這份表沒有驗、機器人也量不到的條目（要錄影逐招看或真人玩）：');
for (const n of NEEDS_EYES) P(`  ${quote(n)}`);
