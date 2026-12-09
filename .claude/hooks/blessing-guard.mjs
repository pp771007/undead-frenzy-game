#!/usr/bin/env node
// 祝福卡守門（PreToolUse：Edit、Write、Bash、PowerShell）。專案 CLAUDE.md 規定改卡前先跑 tools/blessing-check.mjs，
// 這條同時寫在規則和記憶裡仍被跳過，所以改由這支在動手的當下檢查這場對話的紀錄：
//   1. 改到、新增、拿掉一張卡（src/*.js 裡「    代號: { school: …」那一段）之前，這場對話要先跑過 blessing-check，
//      參數裡有那張卡、同派的某張卡，或 --school <那一派>
//   2. 新增或拿掉一張卡（換卡）之前，還要先跑過 tools/damage-source.mjs <職業> <那一派>：先量火力從哪來，才決定換哪張、換成什麼
//   3. git commit 時，有改動的卡要在最後一次改那個檔之後再跑一次 blessing-check（對的是定稿的卡面），commit 訊息要寫到每一張改動的卡的代號（結論）
// 「跑過」= 這場對話裡有一次 node …/tools/blessing-check.mjs（或 damage-source.mjs）的指令，而且那次沒有失敗。
// 改檔的三種路都看：Edit、Write、cut-block（讀它的修改檔，照它的規則模擬套用）。
// 擋不住的：
//   - 只看卡片宣告那一段（卡面、張數、數字）。卡的效果寫在常數（SUTRA、BLAST_BOLT…）和效果函式裡，改那些不會被擋
//   - 稀有（rareFx）和招式卡（buildSkillBlessings 產生的）不是這種宣告，不在範圍
//   - git apply / git checkout 別的版本、自己寫腳本改檔
//   - 看的是「有沒有跑過、訊息有沒有寫到卡名」，看不出跑完有沒有逐條對、結論寫得對不對
//   - 專案層的 hook：只在這個專案開的 session 有效
import { readFileSync, existsSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = 'blessing-guard';
// 卡片宣告的開頭一行（有 max: 才是卡；classes.js 的兵種設定也是「代號: { school:」開頭但沒有 max）；同一張卡往下縮排 8 格的行是它的續行
const CARD_HEAD = /^    (\w+): \{ school: ([^,]+),.*\bmax: /;
const CARD_CONT = /^ {8}/;
const APPROVED = '#user-approved';
// 認得出是真的在跑那支工具的指令（不是 cat、grep 到它的名字）
const RUN_CHECK = /\bnode\s+(?:\S*\/)?tools\/blessing-check\.mjs([^;&|>\n]*)/g;
const RUN_DAMAGE = /\bnode\s+(?:\S*\/)?tools\/damage-source\.mjs([^;&|>\n]*)/g;

const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\/([a-z])\//i, '$1:/').toLowerCase();
const SRC_DIR = norm(join(ROOT, 'src')) + '/';
const isSrc = p => { const n = norm(p); return n.startsWith(SRC_DIR) && /^[\w-]+\.js$/.test(n.slice(SRC_DIR.length)); };

// 流派 → 職業：照各職業定義裡的 schools: [...]。職業代號是那個檔名，classes.js 裡的（亡靈法師）往上找「    代號: {」
function schoolClasses() {
    const map = {};
    for (const f of readdirSync(join(ROOT, 'src')).filter(x => x.endsWith('.js'))) {
        const L = readFileSync(join(ROOT, 'src', f), 'utf-8').split(/\r?\n/);
        L.forEach((l, i) => {
            const m = /\bcards: \[.*\bschools: \[([^\]]*)\]/.exec(l);
            if (!m) return;
            let cls = basename(f, '.js');
            for (let k = i; k >= 0; k--) { const h = /^    (\w+): \{$/.exec(L[k]); if (h) { cls = h[1]; break; } if (/^(export )?const /.test(L[k])) break; }
            for (const s of m[1].match(/'(\w+)'/g) || []) map[s.slice(1, -1)] ??= cls;
        });
    }
    return map;
}

function cards(text) {
    const out = new Map();
    let cur = null;
    for (const l of String(text).split(/\r?\n/)) {
        const m = CARD_HEAD.exec(l);
        if (m) { cur = { id: m[1], school: m[2].trim().replace(/^'(.*)'$/, '$1'), literal: /^'/.test(m[2].trim()), text: l }; out.set(cur.id, cur); continue; }
        if (cur && CARD_CONT.test(l)) cur.text += '\n' + l; else cur = null;
    }
    return out;
}

function cardDiff(before, after) {
    const a = cards(before), b = cards(after);
    const added = [...b.values()].filter(c => !a.has(c.id));
    const removed = [...a.values()].filter(c => !b.has(c.id));
    const changed = [...b.values()].filter(c => a.has(c.id) && a.get(c.id).text !== c.text);
    return { added, removed, changed, sameSchool: s => [...a.values(), ...b.values()].filter(c => c.school === s).map(c => c.id) };
}

// cut-block 的修改檔照它的規則套一次；套不上就當作沒改（cut-block 自己會失敗、一個檔都不寫）
function simulateCutBlock(modPath) {
    const p = norm(modPath).replace(/^~\//, norm(homedir()) + '/');
    if (!existsSync(p)) return [];
    const lines = readFileSync(p, 'utf-8').split(/\r?\n/);
    const sections = [];
    let sec = null;
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.startsWith('file: ')) { sec = { file: l.slice(6).trim(), ops: [], from: null, to: null }; sections.push(sec); continue; }
        if (!sec) continue;
        if (l.startsWith('from: ') && !sec.ops.length) { sec.from = l.slice(6); continue; }
        if (l.startsWith('to: ') && sec.from !== null && !sec.ops.length) { sec.to = l.slice(4); continue; }
        if (l === '@@@ old' || l === '@@@ new' || l === '@@@ move') {
            const kind = l.slice(4), body = [];
            while (++i < lines.length && !/^@@@ (new|end)$/.test(lines[i])) body.push(lines[i]);
            if (kind === 'old') { const op = { old: body.join('\n'), new: '' }; if (lines[i] === '@@@ new') { const nb = []; while (++i < lines.length && lines[i] !== '@@@ end') nb.push(lines[i]); op.new = nb.join('\n'); } sec.ops.push(op); }
            else if (kind === 'new') sec.cutNew = body.join('\n');
        }
    }
    const out = [];
    for (const s of sections) {
        if (!isSrc(s.file) || !existsSync(s.file)) continue;
        const before = readFileSync(s.file, 'utf-8');
        let after = before.replace(/\r\n/g, '\n');
        if (s.from !== null) {
            const L = after.split('\n');
            const f = L.findIndex(x => x.startsWith(s.from));
            const t = s.to === null ? L.length : L.findIndex((x, k) => k > f && x.startsWith(s.to));
            if (f < 0 || t < 0) continue;
            after = [...L.slice(0, f), ...(s.cutNew !== undefined ? s.cutNew.split('\n') : []), ...L.slice(t)].join('\n');
        }
        let ok = true;
        for (const op of s.ops) {
            if (after.split(op.old).length !== 2) { ok = false; break; }
            after = after.replace(op.old, () => op.new);
        }
        if (ok) out.push({ file: s.file, before, after });
    }
    return out;
}

// 對話紀錄一場可以到幾百 MB（一次讀成字串會超過 V8 的字串上限而丟例外），所以一塊一塊讀、一行一行切，
// 只解析含這幾個字的行：其他行不可能是要找的工具呼叫或 cut-block 的結果
const WANTED = ['blessing-check.mjs', 'damage-source.mjs', '"name":"Edit"', '"name":"Write"', 'cut-block.mjs', '✓'].map(s => Buffer.from(s));
const CHUNK = 1 << 24;
// keep(line) 決定要不要這一行（line 是 Buffer，還沒轉成字串）
function* linesOf(path, keep) {
    const fd = openSync(path, 'r');
    const buf = Buffer.alloc(CHUNK);
    let rest = Buffer.alloc(0), n;
    try {
        while ((n = readSync(fd, buf, 0, CHUNK, null)) > 0) {
            let data = Buffer.concat([rest, buf.subarray(0, n)]), at = 0, nl;
            while ((nl = data.indexOf(10, at)) >= 0) {
                const line = data.subarray(at, nl);
                if (keep(line)) yield line.toString('utf-8');
                at = nl + 1;
            }
            rest = Buffer.from(data.subarray(at));
        }
        if (rest.length && keep(rest)) yield rest.toString('utf-8');
    } finally { closeSync(fd); }
}
// 工具結果那一行不一定含上面那幾個字（blessing-check 的輸出就沒有），所以另外看它回覆的是不是要找的那幾次呼叫：
// 呼叫一定寫在結果前面，讀到結果時那次呼叫已經記下了
const RESULT_KEY = Buffer.from('"tool_use_id":"');
function resultFor(line, ids) {
    const i = line.indexOf(RESULT_KEY);
    if (i < 0) return false;
    const s = i + RESULT_KEY.length, e = line.indexOf(34, s);
    return e > s && ids.has(line.toString('utf-8', s, e));
}
function transcriptCalls(path) {
    const calls = [], results = new Map(), ids = new Set();
    if (!path || !existsSync(path)) return { calls, results };
    for (const line of linesOf(path, l => WANTED.some(w => l.includes(w)) || resultFor(l, ids))) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        const content = e.message?.content;
        if (!Array.isArray(content)) continue;
        for (const c of content) {
            if (c.type === 'tool_use') { calls.push({ id: c.id, name: c.name, input: c.input || {} }); ids.add(c.id); }
            if (c.type === 'tool_result') results.set(c.tool_use_id, { text: typeof c.content === 'string' ? c.content : JSON.stringify(c.content), error: !!c.is_error });
        }
    }
    return { calls, results };
}

const cmdOf = c => (c.name === 'Bash' || c.name === 'PowerShell') ? String(c.input.command || '') : '';
// 指令裡那支工具後面的參數（到下一個 shell 分隔符為止）
const argsOf = (cmd, re) => [...cmd.matchAll(re)].map(m => m[1].trim().split(/\s+/).filter(Boolean));
function checkedBy(args, card, siblings) {
    const i = args.indexOf('--school');
    if (i >= 0 && args[i + 1] === card.school) return true;
    return args.includes(card.id) || siblings.some(id => args.includes(id));
}

async function block(msg, what) {
    try { const { logBlock } = await import(pathToFileURL(join(homedir(), '.claude', 'hooks', 'hook-log.mjs')).href); logBlock({ hook: HOOK, what, ...(cmd.includes('#hook-verify') && { verify: true }) }); } catch { /* 別台機器沒有這個紀錄模組 */ }
    process.stderr.write(`[${HOOK}] ${msg}\n`);
    process.exit(2);
}

// 守門自己壞掉時：已經確定這次動到卡或要 commit 就擋下並講原因（exit 1 會被當成放行，壞了也沒人知道）；其他指令照常放行
let relevant = false;
process.on('uncaughtException', e => {
    process.stderr.write(`[${HOOK}] 守門程式出錯：${e.stack || e}\n修好 .claude/hooks/blessing-guard.mjs，或請使用者同意後在指令裡加 ${APPROVED}\n`);
    process.exit(relevant ? 2 : 0);
});
const input = JSON.parse(readFileSync(0, 'utf-8'));
const { tool_name: tool, tool_input: ti = {}, transcript_path } = input;
const cmd = (tool === 'Bash' || tool === 'PowerShell') ? String(ti.command || '') : '';
if (cmd.includes(APPROVED)) process.exit(0);

// ---- 這次要改哪些檔 ----
let edits = [];
if (tool === 'Edit' && isSrc(ti.file_path) && existsSync(ti.file_path)) {
    const before = readFileSync(ti.file_path, 'utf-8');
    if (before.includes(ti.old_string)) {
        const after = ti.replace_all ? before.split(ti.old_string).join(ti.new_string) : before.replace(ti.old_string, () => ti.new_string);
        edits.push({ file: ti.file_path, before, after });
    }
} else if (tool === 'Write' && isSrc(ti.file_path)) {
    edits.push({ file: ti.file_path, before: existsSync(ti.file_path) ? readFileSync(ti.file_path, 'utf-8') : '', after: ti.content || '' });
} else if (cmd.includes('cut-block.mjs')) {
    const m = /cut-block\.mjs\s+("[^"]+"|'[^']+'|\S+)/.exec(cmd);
    if (m) edits = simulateCutBlock(m[1].replace(/^["']|["']$/g, ''));
}

// 認指令時先挖掉引號裡的字（commit 訊息、echo 的字串裡出現「git commit」不算），heredoc 內文也挖掉
const bare = cmd.replace(/<<-?\s*'?(\w+)'?[\s\S]*?\n\1\b/g, ' ').replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, ' ');
const isCommit = /(^|[;&|(]|\bthen|\bdo)\s*git\s+(-C\s+\S+\s+)?commit\b/m.test(bare);
const diffs = edits.map(e => ({ ...e, d: cardDiff(e.before, e.after) })).filter(e => e.d.added.length || e.d.removed.length || e.d.changed.length);
if (!diffs.length && !isCommit) process.exit(0);
relevant = true;

const { calls, results } = transcriptCalls(transcript_path);
const ok = c => results.has(c.id) && !results.get(c.id).error;
const checkRuns = calls.map((c, k) => ({ k, ok: ok(c), list: argsOf(cmdOf(c), RUN_CHECK) })).filter(r => r.ok && r.list.length);
const damageRuns = calls.filter(ok).flatMap(c => argsOf(cmdOf(c), RUN_DAMAGE));
const classOf = diffs.some(e => e.d.added.length || e.d.removed.length) ? schoolClasses() : {};

// ---- 1、2：動手改卡之前 ----
for (const { file, d } of diffs) {
    const touched = [...d.added, ...d.removed, ...d.changed];
    for (const c of touched) {
        const sib = d.sameSchool(c.school);
        if (!checkRuns.some(r => r.list.some(a => checkedBy(a, c, sib))))
            await block(`這次要改到祝福卡「${c.id}」（${c.school}），但這場對話還沒跑過準則對照。先跑：\n  node tools/blessing-check.mjs ${d.removed.concat(d.changed)[0]?.id || '--school ' + c.school}\n逐條對過 docs/balance.md 第七節、寫得出每條的結論再改（專案 CLAUDE.md「新增或改一張祝福之前」）。`, `card ${c.id} without blessing-check`);
    }
    {
        for (const c of [...d.added, ...d.removed].filter(x => x.literal && classOf[x.school])) {
            const cls = classOf[c.school];
            if (!damageRuns.some(a => a[0] === cls && a[1] === c.school))
                await block(`這次要換掉／新增「${c.school}」的卡（${c.id}），但這場對話還沒量過這一派的傷害從哪來。先跑：\n  SEEDOFF=<這個職業的種子> node tools/damage-source.mjs ${cls} ${c.school}\n看火力是哪幾段程式打的、哪張卡沒有貢獻，再決定換哪張、新卡的觸發條件在怪海裡實際發生幾成。`, `swap ${c.id} without damage-source`);
        }
    }
}

// ---- 3：commit 之前 ----
if (isCommit) {
    // 這次 commit 會收的檔：已經 add 的照暫存區的版本；同一條指令裡 git add 的照工作目錄的版本（add 還沒執行）
    const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf-8', maxBuffer: 1 << 26 });
    const srcOnly = s => s.split('\n').map(x => x.trim()).filter(f => /^src\/[\w-]+\.js$/.test(f));
    const content = new Map();
    for (const f of srcOnly(git('diff', '--cached', '--name-only', '--', 'src'))) content.set(f, () => git('show', `:${f}`));
    const add = /\bgit\s+(?:-C\s+\S+\s+)?add\b([^;&|\n]*)/.exec(bare);
    if (add || /\bgit\s+(?:-C\s+\S+\s+)?commit\b[^;&|\n]*\s-(a|am)\b/.test(bare)) {
        const all = !add || /\s(-A|--all|\.|-u)(\s|$)/.test(add[1] + ' ');
        for (const f of srcOnly(git('diff', 'HEAD', '--name-only', '--', 'src')))
            if (all || add[1].split(/\s+/).some(a => a && norm(join(ROOT, a)) === norm(join(ROOT, f)))) content.set(f, () => readFileSync(join(ROOT, f), 'utf-8'));
    }
    const files = [...content.keys()];
    const lastEdit = file => {
        const n = norm(join(ROOT, file));
        let k = -1;
        calls.forEach((c, i) => {
            if ((c.name === 'Edit' || c.name === 'Write') && norm(c.input.file_path) === n) k = i;
            if (cmdOf(c).includes('cut-block.mjs') && (results.get(c.id)?.text || '').split('\n').some(l => l.startsWith('✓ ') && norm(l.slice(2).trim()) === n)) k = i;
        });
        return k;
    };
    const touchedIds = [];
    for (const f of files) {
        let head = '';
        try { head = git('show', `HEAD:${f}`); } catch { /* 新檔 */ }
        const d = cardDiff(head, content.get(f)());
        touchedIds.push(...[...d.added, ...d.removed, ...d.changed].map(c => c.id));
        const since = lastEdit(f);
        for (const c of [...d.added, ...d.changed]) {
            if (!checkRuns.some(r => r.k > since && r.list.some(a => checkedBy(a, c, []))))
                await block(`要 commit 的「${c.id}」（${f}）在最後一次改檔之後沒有再跑準則對照，對的不是定稿的卡面。先跑：\n  node tools/blessing-check.mjs ${c.id}`, `commit ${c.id} without final blessing-check`);
        }
    }
    const missing = touchedIds.filter(id => !new RegExp(`\\b${id}\\b`).test(cmd));
    if (missing.length)
        await block(`這次 commit 改到祝福卡 ${missing.join('、')}，commit 訊息要寫每一張的 blessing-check 結論（寫出卡的代號：換掉的為什麼不合哪幾條、新的逐條怎麼過），照專案 CLAUDE.md。`, 'commit cards without verdict');
}
process.exit(0);
