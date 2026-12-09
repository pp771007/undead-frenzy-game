#!/usr/bin/env node
// 祝福卡守門（PreToolUse：Edit、Write、Bash、PowerShell）。專案 CLAUDE.md 規定改卡前先跑 tools/blessing-check.mjs，
// 這條同時寫在規則和記憶裡仍被跳過，所以改由這支在動手的當下檢查這場對話的紀錄：
//   1. 改到、新增、拿掉一張卡（src/*.js 裡「    代號: { school: …」那一段）之前，這場對話要先跑過 blessing-check，
//      參數裡有那張卡、同派的某張卡，或 --school <那一派>
//   2. 新增或拿掉一張卡（換卡）之前，還要先跑過 tools/damage-source.mjs <職業> <那一派>：先量火力從哪來，才決定換哪張、換成什麼
//   3. git commit 時，有改動的卡要在最後一次改那個檔之後再跑一次 blessing-check（對的是定稿的卡面），commit 訊息要寫 blessing-check 的結論
// 改檔的三種路都看：Edit、Write、cut-block（讀它的修改檔，照它的規則模擬套用）。
// 擋不住的路：git apply / git checkout 別的版本、自己寫腳本改檔；這支只看「有沒有跑過」，看不出跑完有沒有逐條對。
import { readFileSync, existsSync, openSync, readSync, closeSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = 'blessing-guard';
// 卡片宣告的開頭一行；同一張卡往下縮排 8 格的行是它的續行
const CARD_HEAD = /^    (\w+): \{ school: ([^,]+),/;
const CARD_CONT = /^ {8}/;
// 共用卡放的檔，不屬於任何一個職業，不要求量傷害來源
const SHARED_FILES = new Set(['blessings', 'classes']);
const APPROVED = '#user-approved';

const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\/([a-z])\//i, '$1:/').toLowerCase();
const SRC_DIR = norm(join(ROOT, 'src')) + '/';
const isSrc = p => { const n = norm(p); return n.startsWith(SRC_DIR) && /^[\w-]+\.js$/.test(n.slice(SRC_DIR.length)); };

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
function* wantedLines(path) {
    const fd = openSync(path, 'r');
    const buf = Buffer.alloc(CHUNK);
    let rest = Buffer.alloc(0), n;
    try {
        while ((n = readSync(fd, buf, 0, CHUNK, null)) > 0) {
            let data = Buffer.concat([rest, buf.subarray(0, n)]), at = 0, nl;
            while ((nl = data.indexOf(10, at)) >= 0) {
                const line = data.subarray(at, nl);
                if (WANTED.some(w => line.includes(w))) yield line.toString('utf-8');
                at = nl + 1;
            }
            rest = Buffer.from(data.subarray(at));
        }
        if (rest.length && WANTED.some(w => rest.includes(w))) yield rest.toString('utf-8');
    } finally { closeSync(fd); }
}
function transcriptCalls(path) {
    const calls = [], results = new Map();
    if (!path || !existsSync(path)) return { calls, results };
    for (const line of wantedLines(path)) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        const content = e.message?.content;
        if (!Array.isArray(content)) continue;
        for (const c of content) {
            if (c.type === 'tool_use') calls.push({ id: c.id, name: c.name, input: c.input || {} });
            if (c.type === 'tool_result') results.set(c.tool_use_id, typeof c.content === 'string' ? c.content : JSON.stringify(c.content));
        }
    }
    return { calls, results };
}

const cmdOf = c => (c.name === 'Bash' || c.name === 'PowerShell') ? String(c.input.command || '') : '';
// 指令裡某支工具後面的參數（到下一個 shell 分隔符為止）
function argsAfter(cmd, tool) {
    const out = [];
    const re = new RegExp(tool.replace('.', '\\.') + '([^;&|>\\n]*)', 'g');
    let m;
    while ((m = re.exec(cmd))) out.push(m[1].trim().split(/\s+/).filter(Boolean));
    return out;
}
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

const isCommit = /\bgit\b[^;&|\n]*\bcommit\b/.test(cmd);
const diffs = edits.map(e => ({ ...e, d: cardDiff(e.before, e.after) })).filter(e => e.d.added.length || e.d.removed.length || e.d.changed.length);
if (!diffs.length && !isCommit) process.exit(0);
relevant = true;

const { calls, results } = transcriptCalls(transcript_path);
const checkRuns = calls.map((c, k) => ({ k, list: argsAfter(cmdOf(c), 'blessing-check.mjs') })).filter(r => r.list.length);
const damageRuns = calls.flatMap(c => argsAfter(cmdOf(c), 'damage-source.mjs'));

// ---- 1、2：動手改卡之前 ----
for (const { file, d } of diffs) {
    const touched = [...d.added, ...d.removed, ...d.changed];
    const cls = basename(file, '.js');
    for (const c of touched) {
        const sib = d.sameSchool(c.school);
        if (!checkRuns.some(r => r.list.some(a => checkedBy(a, c, sib))))
            await block(`這次要改到祝福卡「${c.id}」（${c.school}），但這場對話還沒跑過準則對照。先跑：\n  node tools/blessing-check.mjs ${d.removed.concat(d.changed)[0]?.id || '--school ' + c.school}\n逐條對過 docs/balance.md 第七節、寫得出每條的結論再改（專案 CLAUDE.md「新增或改一張祝福之前」）。`, `card ${c.id} without blessing-check`);
    }
    if ((d.added.length || d.removed.length) && !SHARED_FILES.has(cls)) {
        for (const c of [...d.added, ...d.removed].filter(x => x.literal)) {
            if (!damageRuns.some(a => a[0] === cls && a[1] === c.school))
                await block(`這次要換掉／新增「${c.school}」的卡（${c.id}），但這場對話還沒量過這一派的傷害從哪來。先跑：\n  SEEDOFF=<這個職業的種子> node tools/damage-source.mjs ${cls} ${c.school}\n看火力是哪幾段程式打的、哪張卡沒有貢獻，再決定換哪張、新卡的觸發條件在怪海裡實際發生幾成。`, `swap ${c.id} without damage-source`);
        }
    }
}

// ---- 3：commit 之前 ----
if (isCommit) {
    let files = [];
    try { files = execFileSync('git', ['-C', ROOT, 'diff', 'HEAD', '--name-only', '--', 'src'], { encoding: 'utf-8' }).split('\n').filter(f => /^src\/[\w-]+\.js$/.test(f)); } catch { process.exit(0); }
    const lastEdit = file => {
        const n = norm(join(ROOT, file));
        let k = -1;
        calls.forEach((c, i) => {
            if ((c.name === 'Edit' || c.name === 'Write') && norm(c.input.file_path) === n) k = i;
            if (cmdOf(c).includes('cut-block.mjs') && (results.get(c.id) || '').split('\n').some(l => l.startsWith('✓ ') && norm(l.slice(2).trim()) === n)) k = i;
        });
        return k;
    };
    let anyCard = false;
    for (const f of files) {
        let head = '';
        try { head = execFileSync('git', ['-C', ROOT, 'show', `HEAD:${f}`], { encoding: 'utf-8', maxBuffer: 1 << 26 }); } catch { /* 新檔 */ }
        const d = cardDiff(head, readFileSync(join(ROOT, f), 'utf-8'));
        if (d.added.length || d.removed.length || d.changed.length) anyCard = true;
        const since = lastEdit(f);
        for (const c of [...d.added, ...d.changed]) {
            if (!checkRuns.some(r => r.k > since && r.list.some(a => checkedBy(a, c, []))))
                await block(`要 commit 的「${c.id}」（${f}）在最後一次改檔之後沒有再跑準則對照，對的不是定稿的卡面。先跑：\n  node tools/blessing-check.mjs ${c.id}`, `commit ${c.id} without final blessing-check`);
        }
    }
    if (anyCard && !cmd.includes('blessing-check'))
        await block('這次 commit 改到祝福卡，commit 訊息要寫 blessing-check 的結論（換掉的卡為什麼不合哪幾條、新卡逐條怎麼過），照專案 CLAUDE.md。', 'commit cards without verdict');
}
process.exit(0);
