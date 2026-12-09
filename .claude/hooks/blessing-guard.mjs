#!/usr/bin/env node
// 祝福卡守門（PreToolUse：Edit、Write、Bash、PowerShell）。專案 CLAUDE.md 規定改卡前先跑 tools/blessing-check.mjs、換卡前先跑
// tools/damage-source.mjs；這兩條寫在規則和記憶裡仍被跳過，所以由這支在動手的當下檢查：
//   1. 改到、新增、拿掉一張卡（src/*.js 裡「    代號: { school: …, max: …」那一段）之前，這場對話開始之後要跑完過 blessing-check：
//      那張卡、同派的某張卡，或 --school <那一派>
//   2. 新增或拿掉一張卡（換卡）之前，這場對話開始之後要跑完過 damage-source <職業> <那一派>
//   3. git commit 時，這次要收的每張改動的卡，要在那個檔最後一次存檔之後再跑完一次 blessing-check（對的是定稿的卡面），
//      commit 訊息（-m、heredoc、-F 檔）要寫到每一張的代號
//   4. 用 tools/bal.sh 量某一派（條件 m<局外>:<流派>）之前，這場對話開始之後要跑完過 death-probe <職業> <那一派>：
//      一派輸得多時先看清楚怎麼死的（卡太弱、挨打、機器人走錯）再決定動哪裡，不看就調數字、改卡的那幾輪全白量
// 「跑完過」看兩支工具成功跑完時留下的戳記檔（.scratch/blessing-check/、.scratch/damage/ 的 done_*）的時間，
// 不看指令怎麼寫（輸出導到哪、後面接什麼指令、結束碼是誰的都不影響）。
// 改檔的三種路都看：Edit（檔案是 CRLF 時照 Edit 工具的做法把換行對齊再比）、Write、cut-block（讀修改檔，照它的規則模擬套用）。
// 擋不住的：
//   - 只看卡片宣告那一段（卡面、張數、數字）。卡的效果寫在常數（SUTRA、BLAST_BOLT…）和效果函式裡，改那些不會被擋
//   - 稀有（rareFx）和招式卡（buildSkillBlessings 產生的）不是這種宣告，不在範圍
//   - git apply / git checkout 別的版本、自己寫腳本改檔；git commit <路徑>（直接 commit 某個檔）算不出要收哪些檔
//   - 看的是「有沒有跑完、訊息有沒有寫到卡名」，看不出跑完有沒有逐條對、結論寫得對不對
//   - 專案層的 hook：只在這個專案開的 session 有效
//   - 第 4 條只認指令裡直接寫的 tools/bal.sh；包在別的腳本裡跑（全職業驗收批 all_wt.sh）不看 —— 驗收批本來就不是在調一派
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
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
// 兩支工具成功跑完時寫的戳記（檔名格式寫在 tools/blessing-check.mjs、tools/damage-source.mjs 的結尾）
const CHECK_STAMPS = join(ROOT, '.scratch', 'blessing-check');
const DAMAGE_STAMPS = join(ROOT, '.scratch', 'damage');
const DEATH_STAMPS = join(ROOT, '.scratch', 'death');

const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\/([a-z])\//i, '$1:/').toLowerCase();
const SRC_DIR = norm(join(ROOT, 'src')) + '/';
const isSrc = p => { const n = norm(p); return n.startsWith(SRC_DIR) && /^[\w-]+\.js$/.test(n.slice(SRC_DIR.length)); };
const mtime = p => existsSync(p) ? statSync(p).mtimeMs : -Infinity;

// 流派 → 職業：照各職業定義裡的 schools: [...]。職業代號是那個檔名，classes.js 裡的（亡靈法師）往上找「    代號: {」
function schoolClasses() {
    const map = {};
    for (const f of readdirSync(join(ROOT, 'src')).filter(x => x.endsWith('.js'))) {
        const L = readFileSync(join(ROOT, 'src', f), 'utf-8').split(/\r?\n/);
        L.forEach((l, i) => {
            const m = /\bcards: \[.*\bschools: \[([^\]]*)\]/.exec(l);
            if (!m) return;
            let cls = basename(f, '.js');
            // CLASSES.代號 = { 開頭的檔（精靈、德魯伊…）用那個代號；只有 classes.js 是物件裡的「    代號: {」。
            // 往上找到 CLASSES. 那行就停：不然會越過它、撞到上面兵種表的「    Companion: {」（精靈的流派被認成 Companion）
            for (let k = i; k >= 0; k--) {
                const c = /^CLASSES\.(\w+) = \{/.exec(L[k]); if (c) { cls = c[1]; break; }
                const h = /^    (\w+): \{$/.exec(L[k]); if (h) { cls = h[1]; break; }
                if (/^(export )?const /.test(L[k])) break;
            }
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

// Edit 工具的 old_string 是 LF；檔案是 CRLF 時它自己會對齊換行再比，這裡照做，否則跨行的修改一律對不上而放行
function simulateEdit(file, oldS, newS, all) {
    const before = readFileSync(file, 'utf-8');
    const text = before.includes('\r\n') ? before.replace(/\r\n/g, '\n') : before;
    const o = oldS.replace(/\r\n/g, '\n'), n = newS.replace(/\r\n/g, '\n');
    if (!text.includes(o)) return null;
    return { file, before, after: all ? text.split(o).join(n) : text.replace(o, () => n) };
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
// 認指令時先挖掉 heredoc 內文和引號裡的字（commit 訊息、echo 的字串裡出現「git commit」不算）
const heredocs = [...cmd.matchAll(/<<-?\s*'?(\w+)'?[^\n]*\n([\s\S]*?)\n\1\b/g)].map(m => m[2]);
const bare = cmd.replace(/<<-?\s*'?(\w+)'?[^\n]*\n[\s\S]*?\n\1\b/g, ' ').replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, ' ');

// ---- 這次要改哪些檔 ----
let edits = [];
if (tool === 'Edit' && isSrc(ti.file_path) && existsSync(ti.file_path)) {
    const e = simulateEdit(ti.file_path, String(ti.old_string ?? ''), String(ti.new_string ?? ''), !!ti.replace_all);
    if (e) edits.push(e);
} else if (tool === 'Write' && isSrc(ti.file_path)) {
    edits.push({ file: ti.file_path, before: existsSync(ti.file_path) ? readFileSync(ti.file_path, 'utf-8') : '', after: ti.content || '' });
} else if (/cut-block\.mjs/.test(bare)) {
    const m = /cut-block\.mjs\s+("[^"]+"|'[^']+'|\S+)/.exec(cmd);
    if (m) edits = simulateCutBlock(m[1].replace(/^["']|["']$/g, ''));
}

const GIT = String.raw`git\b(?:\s+-[Cc](?:\s+\S+)?)*\s+`;
const isCommit = new RegExp(String.raw`(^|[;&|({]|\bthen|\bdo)\s*${GIT}commit\b`, 'm').test(bare);
const diffs = edits.map(e => ({ ...e, d: cardDiff(e.before, e.after) })).filter(e => e.d.added.length || e.d.removed.length || e.d.changed.length);
const balRun = /\btools\/bal\.sh\b/.test(bare);
if (!diffs.length && !isCommit && !balRun) process.exit(0);
relevant = true;

// 這場對話從什麼時候開始：對話紀錄檔建立的時間。之前的對話跑過的不算
const since = transcript_path && existsSync(transcript_path) ? statSync(transcript_path).birthtimeMs : 0;

// ---- 4：量一派之前 ----
if (balRun) {
    const cls = /\bCLS=(\w+)/.exec(bare)?.[1];
    const schools = [...new Set([...bare.matchAll(/\bm(?:max|\d+):(\w+)/g)].map(m => m[1]))];
    for (const s of cls ? schools : []) {
        if (mtime(join(DEATH_STAMPS, `done_${cls}_${s}`)) < since)
            await block(`這次要量「${cls} ${s}」，但這場對話還沒看過這一派是怎麼死的。先跑：\n  SEEDOFF=<這批的種子> node tools/death-probe.mjs ${cls} ${s}\n看輸的那幾局倒下前每一秒（被誰打、身邊幾隻、在不在走、有沒有回血），分清是卡、數值還是機器人，再決定量什麼（記憶 balance-method「一派輸得多，第一步一律跑死法探針」）。`, `bal ${cls} ${s} without death-probe`);
    }
}
if (!diffs.length && !isCommit) process.exit(0);
const checkedAt = c => Math.max(mtime(join(CHECK_STAMPS, c.id)), mtime(join(CHECK_STAMPS, `school_${c.school}`)));

// ---- 1、2：動手改卡之前 ----
const classOf = diffs.some(e => e.d.added.length || e.d.removed.length) ? schoolClasses() : {};
for (const { d } of diffs) {
    for (const c of [...d.added, ...d.removed, ...d.changed]) {
        const sib = d.sameSchool(c.school).map(id => ({ id, school: c.school }));
        if (Math.max(checkedAt(c), ...sib.map(checkedAt)) < since)
            await block(`這次要改到祝福卡「${c.id}」（${c.school}），但這場對話還沒跑完過準則對照。先跑：\n  node tools/blessing-check.mjs ${d.removed.concat(d.changed)[0]?.id || '--school ' + c.school}\n逐條對過 docs/balance.md 第七節、寫得出每條的結論再改（專案 CLAUDE.md「新增或改一張祝福之前」）。`, `card ${c.id} without blessing-check`);
    }
    for (const c of [...d.added, ...d.removed].filter(x => x.literal && classOf[x.school])) {
        const cls = classOf[c.school];
        if (mtime(join(DAMAGE_STAMPS, `done_${cls}_${c.school}`)) < since)
            await block(`這次要換掉／新增「${c.school}」的卡（${c.id}），但這場對話還沒量過這一派的傷害從哪來。先跑：\n  SEEDOFF=<這個職業的種子> node tools/damage-source.mjs ${cls} ${c.school}\n看火力是哪幾段程式打的、哪張卡沒有貢獻，再決定換哪張、新卡的觸發條件在怪海裡實際發生幾成。`, `swap ${c.id} without damage-source`);
    }
}

// ---- 3：commit 之前 ----
if (isCommit) {
    // 這次 commit 會收的檔：已經暫存的照暫存區的版本；同一條指令裡 git add 的、commit -a 的照工作目錄的版本（還沒執行）
    const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf-8', maxBuffer: 1 << 26 });
    const srcOnly = s => s.split('\n').map(x => x.trim()).filter(f => /^src\/[\w-]+\.js$/.test(f));
    const content = new Map();
    for (const f of srcOnly(git('diff', '--cached', '--name-only', '--', 'src'))) content.set(f, () => git('show', `:${f}`));
    const changedSrc = srcOnly(git('diff', 'HEAD', '--name-only', '--', 'src'));
    const fromDisk = f => content.set(f, () => readFileSync(join(ROOT, f), 'utf-8'));
    if (new RegExp(String.raw`${GIT}commit\b[^;&|\n]*\s(-a\w*|--all)\b`).test(bare)) changedSrc.forEach(fromDisk);
    for (const m of bare.matchAll(new RegExp(String.raw`${GIT}add\b([^;&|\n]*)`, 'g'))) {
        const args = m[1].split(/\s+/).filter(a => a && !a.startsWith('-'));
        if (/\s(-A|--all|-u)(\s|$)/.test(m[1] + ' ') || args.some(a => /[*?]/.test(a) || a === '.')) { changedSrc.forEach(fromDisk); continue; }
        for (const f of changedSrc) {
            const nf = norm(join(ROOT, f));
            if (args.some(a => { const na = norm(join(ROOT, a)); return nf === na || nf.startsWith(na.replace(/\/?$/, '/')); })) fromDisk(f);
        }
    }
    // commit 訊息：-m／-am 後面的字串、heredoc（-F -）、-F 檔
    const msgs = [...cmd.matchAll(/(?:^|\s)-a?m\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g)].map(m => m[1] ?? m[2]).concat(heredocs);
    for (const m of bare.matchAll(/(?:^|\s)-F\s+(\S+)/g)) if (m[1] !== '-' && existsSync(m[1])) msgs.push(readFileSync(m[1], 'utf-8'));
    const message = msgs.join('\n');
    const touchedIds = [];
    for (const [f, read] of content) {
        let head = '';
        try { head = git('show', `HEAD:${f}`); } catch { /* 新檔 */ }
        const d = cardDiff(head, read());
        touchedIds.push(...[...d.added, ...d.removed, ...d.changed].map(c => c.id));
        const saved = mtime(join(ROOT, f));
        for (const c of [...d.added, ...d.changed])
            if (checkedAt(c) < saved)
                await block(`要 commit 的「${c.id}」（${f}）在那個檔最後一次存檔之後沒有再跑完準則對照，對的不是定稿的卡面。先跑：\n  node tools/blessing-check.mjs ${c.id}`, `commit ${c.id} without final blessing-check`);
    }
    const missing = touchedIds.filter(id => !new RegExp(`\\b${id}\\b`).test(message));
    if (missing.length)
        await block(`這次 commit 改到祝福卡 ${missing.join('、')}，commit 訊息要寫每一張的 blessing-check 結論（寫出卡的代號：換掉的為什麼不合哪幾條、新的逐條怎麼過），照專案 CLAUDE.md。`, 'commit cards without verdict');
}
process.exit(0);
