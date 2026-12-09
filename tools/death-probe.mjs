// 死法探針：局外點滿、專心走一派跑幾局，輸的那幾局印倒下前每一秒的處境（血、掉多少被誰打、回多少、身邊幾隻、在不在走、
// 在躲什麼、地上的經驗、武僧蓄氣）。一派輸得多時第一步跑這個，看清楚是怎麼死的（卡太弱、挨打、還是機器人走錯）再決定動哪裡；
// 不看就調數字的話，量出來沒用的那幾輪全白跑（.claude/hooks/blessing-guard.mjs 量一派的 bal.sh 之前會檢查跑過沒有）。
// 用法（開發伺服器要開著）：node tools/death-probe.mjs <職業> <流派> [局數，預設 6]
//   環境變數 SEEDOFF：第 i 局的種子 = (i + SEEDOFF) × 7919，跟 tools/bal.sh 同一套；ONLY=8,9：只跑這幾局；SHOW：印最後幾秒（預設 15）；PORT 預設 8765
// 每局紀錄寫在 .scratch/death/<職業>_<流派>_<i>.log
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [CLS, SCHOOL, RUNS_ARG] = process.argv.slice(2);
if (!CLS || !SCHOOL) { console.error('usage: node tools/death-probe.mjs <職業> <流派> [局數]'); process.exit(1); }
const RUNS = +(RUNS_ARG || 6);
// 同時最多 3 局：再多記憶體不夠，開發伺服器會被停掉（同 tools/bal.sh）
const PAR = 3;
const SEED_STEP = 7919;
const SEEDOFF = +(process.env.SEEDOFF || 0);
const SHOW = +(process.env.SHOW || 15);
const URL = `http://localhost:${process.env.PORT || 8765}/`;
const OUT = join(ROOT, '.scratch', 'death');
mkdirSync(OUT, { recursive: true });
const games = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : Array.from({ length: RUNS }, (_, k) => k + 1);

function runOne(i) {
    const log = join(OUT, `${CLS}_${SCHOOL}_${i}.log`);
    const fd = openSync(log, 'w');
    const env = { ...process.env, SEED: String((i + SEEDOFF) * SEED_STEP), META: 'max', PICK: 'smart', FOCUS: SCHOOL, PROBE: join(ROOT, 'tools', 'probes', 'death-probe.js') };
    return new Promise(res => {
        const p = spawn(process.execPath, [join(ROOT, 'tools', 'playtest.mjs'), URL, 'human', `death#${i}`, CLS], { env, stdio: ['ignore', fd, fd] });
        p.on('close', () => { closeSync(fd); res({ i, log }); });
    });
}

const queue = [...games];
const done = [];
await Promise.all(Array.from({ length: Math.min(PAR, queue.length) }, async () => {
    while (queue.length) done.push(await runOne(queue.shift()));
}));
done.sort((a, b) => a.i - b.i);

let measured = false;
const fmt = (k, v) => v === undefined || v === null ? '' : `${k}${v}`;
for (const { i, log } of done) {
    const txt = readFileSync(log, 'utf-8');
    const res = /^RESULT .*$/m.exec(txt)?.[0] || '';
    const pm = /^PROBE (.*)$/m.exec(txt);
    if (pm) measured = true;
    const won = /won=true/.test(res);
    console.log(`第 ${i} 局 ${/wave=\d+/.exec(res)?.[0] || ''} ${won ? '通關' : `輸 ${/killedBy=\S+/.exec(res)?.[0] || ''}`}`);
    if (!pm) continue;
    const probe = JSON.parse(pm[1]);
    // 每一波：掉多少（被誰打的前兩名）、回多少、波末剩多少血。贏的局也印：同一波贏的局掉多少，才看得出輸的局是哪裡不一樣
    console.log('  每波 ' + Object.entries(probe.waves).map(([w, r]) => {
        const by = Object.entries(r.by).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k}${v}`).join(',');
        return `w${w}:-${r.lost}${by ? `(${by})` : ''}+${r.heal}→${r.hp}`;
    }).join(' '));
    if (won) continue;
    // 倒下前每一秒：w 波、hp 秒初的血、-掉的（被誰打的前兩名）、+回的、近 60 內最多幾隻／250 內、走 幾秒在走、
    // 躲（預警 mk／危險圈 hz／前搖 wu）、經驗（地上幾顆、最近一顆多遠）、氣（武僧蓄氣秒數）
    for (const r of probe.tail.slice(-SHOW)) {
        const by = Object.entries(r.by).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k}${v}`).join(',');
        console.log(`  w${r.w} hp${r.hp} -${r.lost}${by ? `(${by})` : ''} +${r.heal} 近${r.near}/${r.around} 走${r.move} 躲${r.marks}/${r.haz}/${r.windup} 經驗${r.orbs}@${r.orbD}${fmt(' 氣', r.charge)}${r.dead ? ' ← 倒下' : ''}`);
    }
}
// 量到東西才留戳記：.claude/hooks/blessing-guard.mjs 看這個檔的時間判斷量一派之前有沒有看過死法
if (measured) writeFileSync(join(OUT, `done_${CLS}_${SCHOOL}`), new Date().toISOString());
else { console.error('一局都沒量到（紀錄裡沒有 PROBE 那一行），看 .scratch/death/ 的紀錄'); process.exit(1); }
