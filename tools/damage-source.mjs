// 怪海傷害來源：局外點滿、專心走一派跑幾局，印每一大波清怪火力（每秒對小怪打出多少血）和這些血是哪一段程式打的。
// 換卡之前先跑這個：看這一派的火力從哪來、哪張卡沒有貢獻，再決定換哪張、換成什麼（.claude/hooks/blessing-guard.mjs 會檢查跑過沒有）。
// 用法（開發伺服器要開著）：node tools/damage-source.mjs <職業> <流派> [局數，預設 3]；流派寫 random 就是亂選卡（量「不用搭就很強」的火力從哪來）
//   環境變數 SEEDOFF：第 i 局的種子 = (i + SEEDOFF) × 7919，跟 tools/bal.sh 同一套；PORT 預設 8765
// 每局紀錄寫在 .scratch/damage/<職業>_<流派>_<i>.log；來源的「檔名:行號」換成那一行所在的函式名
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [CLS, SCHOOL, RUNS_ARG] = process.argv.slice(2);
if (!CLS || !SCHOOL) { console.error('usage: node tools/damage-source.mjs <職業> <流派> [局數]'); process.exit(1); }
const RUNS = +(RUNS_ARG || 3);
// 同時最多 3 局：再多記憶體不夠，開發伺服器會被停掉（同 tools/bal.sh）
const PAR = 3;
const SEED_STEP = 7919;
// 每大波列出前幾名來源
const TOP = 8;
const SEEDOFF = +(process.env.SEEDOFF || 0);
const URL = `http://localhost:${process.env.PORT || 8765}/`;
const OUT = join(ROOT, '.scratch', 'damage');
mkdirSync(OUT, { recursive: true });

function runOne(i) {
    const log = join(OUT, `${CLS}_${SCHOOL}_${i}.log`);
    const fd = openSync(log, 'w');
    const env = { ...process.env, SEED: String((i + SEEDOFF) * SEED_STEP), META: 'max', ...(SCHOOL === 'random' ? { PICK: 'random' } : { PICK: 'smart', FOCUS: SCHOOL }), PROBE: join(ROOT, 'tools', 'probes', 'damage-source.js') };
    return new Promise(res => {
        const p = spawn(process.execPath, [join(ROOT, 'tools', 'playtest.mjs'), URL, 'human', `dmg#${i}`, CLS], { env, stdio: ['ignore', fd, fd] });
        p.on('close', () => { closeSync(fd); res(log); });
    });
}

const queue = Array.from({ length: RUNS }, (_, k) => k + 1);
const logs = [];
await Promise.all(Array.from({ length: Math.min(PAR, RUNS) }, async () => {
    while (queue.length) logs.push(await runOne(queue.shift()));
}));
logs.sort();

const srcCache = {};
// 「檔名:行號」→ 往上找最近的函式或方法宣告
function fnOf(key) {
    const m = /^([\w-]+):(\d+)$/.exec(key);
    if (!m) return key;
    const lines = srcCache[m[1]] ||= readFileSync(join(ROOT, 'src', m[1] + '.js'), 'utf-8').split(/\r?\n/);
    for (let i = Math.min(+m[2], lines.length) - 1; i >= 0; i--) {
        const f = /^\s*(?:export )?(?:async )?function (\w+)|^    (\w+)\(.*\) \{$|^\s*(?:const|let) (\w+) = (?:\(.*\)|\w+) => \{$/.exec(lines[i]);
        if (f) return f[1] || f[2] || f[3];
    }
    return key;
}

let measured = 0;
for (const log of logs) {
    const s = readFileSync(log, 'utf-8');
    if (/^PROBE /m.test(s)) measured++;
    const r = /^RESULT .*wave=(\d+) .*won=(\w+)/m.exec(s);
    console.log(`${log.split(/[\\/]/).pop()}  ${r ? `到第 ${r[1]} 段 通關=${r[2]}` : '（沒有 RESULT，看紀錄）'}`);
    const pm = /^PROBE (.*)$/m.exec(s);
    if (!pm) continue;
    const P = JSON.parse(pm[1]);
    for (const st of Object.keys(P).sort((a, b) => a - b)) {
        const S = P[st];
        const dur = Math.max(1, S.t1 - S.t0);
        const by = {};
        for (const [k, v] of Object.entries(S.by)) { const n = fnOf(k); by[n] = (by[n] || 0) + v; }
        const tot = Object.values(by).reduce((a, b) => a + b, 0) || 1;
        const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, TOP);
        console.log(`  大波${st}: ${dur.toFixed(0)} 秒 每秒 ${(tot / dur).toFixed(0)} 點、打倒 ${(S.kills / dur).toFixed(1)} 隻 | ` + top.map(([k, v]) => `${k} ${(v / tot * 100).toFixed(0)}%`).join(' '));
    }
}
// 量到東西才留戳記：.claude/hooks/blessing-guard.mjs 看這個檔的時間判斷換卡前有沒有量過
if (measured) writeFileSync(join(OUT, `done_${CLS}_${SCHOOL}`), new Date().toISOString());
else { console.error('一局都沒量到（紀錄裡沒有 PROBE 那一行），看 .scratch/damage/ 的紀錄'); process.exit(1); }
