// 屍爆（亡靈法師）：死掉的怪與陣亡的召喚物留下骸骨，新星引爆；骸骨爆裂；召喚物陣亡時先讓墓地祭司復活
import { gameState, worldTime } from './state.js';
import { distanceSq, randomInRange } from './util.js';
import { ctx, inView, spriteCache } from './view.js';
import { monsterGrid } from './spatial.js';
import { spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { afterDelay, ringReach } from './skills.js';
import { SHAPE_OUTLINE } from './projectiles.js';
import { WORLD_FX_RING_EASE, addWorldFx, boneShards } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { runClass } from './classes.js';
import { BLESSINGS, BONE_BURST_RADIUS, bl, hasUlt } from './blessings.js';
import { getNovaDamage, novaRadius } from './meta.js';
import { addShake } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';
import { NOVA_FUSE_START, novaFuseProgress } from './necro-skills.js';

// 傳說「骸骨爆裂」：骷髏陣亡時炸一圈
export function boneBurst(s) {
    const dmg = s.attack * BLESSINGS.boneBurst.per;
    const rSq = BONE_BURST_RADIUS * BONE_BURST_RADIUS;
    monsterGrid.forEachInRadius(s.pos, BONE_BURST_RADIUS, m => {
        if (m.isAlive && distanceSq(s.pos, m.pos) <= rSq) m.takeDamage(dmg);
    });
    spawnParticles(s.pos.x, s.pos.y, '#FFE0B2', 8, 140, 0.35, 3);
    Sfx.play('explode');
}

// 召喚物陣亡時：附近的墓地祭司把它復活成敵方骷髏
export function onSummonDeath(summon) {
    const ps = gameState.priests;
    if (ps) for (let i = 0; i < ps.length; i++) if (ps[i].isAlive && ps[i].tryRaise(summon)) return;
    // 被墓地祭司拉起來變敵人的不留骸骨（屍體已經被拿走了）；沒學屍爆的話骸骨引爆不了，不留
    if (runClass() === 'necro' && bl('corpseBlast')) leaveBonePile(summon.pos);
}

// ---------- 屍爆（亡靈法師）：死掉的怪與陣亡的召喚物留下一堆骸骨，新星把範圍內的骸骨全部引爆 ----------
// 魂彈清掉的怪、首領殺掉的兵都變成下一發新星的火藥：清怪和收割接在一起，大軍被打光也不再只是輸。
// 要把首領引到骨堆上、算準時機才放新星。炸了就沒了，不會再爬起來（使用者定的：只要屍爆，不要復活）。
// 打首領時直接削護甲、不吃護甲的每秒上限：首領戰會把大軍磨光，不然法師一個人打不穿護甲。
// 削多少看那一下爆炸的傷害（跟著靈魂之刃與死靈術的成長走）：固定削最大護甲 8% 時拿一張屍爆就是滿效果，
// 亂選帶著三支一直陣亡的大軍，骨堆源源不絕，十幾堆就破防；禁掉屍爆亂選 0/6，不禁 3/6。
// 改成看傷害之後亂選 6/18（原本約七成），專心死靈術、骷髏照樣過
const BONE_PILE = {
    life: 15, fade: 3, max: 80,       // 留幾秒、最後幾秒淡掉、最多同時幾堆（超過丟最舊的）
    reachMult: 1.5,                   // 新星半徑的幾倍內的骸骨會被引爆
    radius: 46, dmgMult: 0.6,         // 每堆炸多大、傷害是新星的幾倍
    armorShred: 5,                    // 對首領護甲是爆炸傷害的幾倍：專心死靈術一堆約削 1.5 萬（最終首領護甲 20 萬），亂選的只有幾百
    chainDelay: 0.004,                // 每離主角 1 單位晚幾秒炸：從主角往外一圈一圈炸開
};
const BONE_PILE_GLOW = '#B39DDB', BONE_BLAST_LIGHT = '#EDE7F6', BONE_BLAST_SHARDS = 7;
const BONE_BLAST_RING_R0 = 8, BONE_BLAST_RING_GROW = 1.2, BONE_BLAST_RING_LIFE = 0.35;
function boneReach() { return novaRadius() * BONE_PILE.reachMult; }
export function leaveBonePile(pos) {
    const piles = gameState.bonePiles;
    if (piles.length >= BONE_PILE.max) piles.shift();
    piles.push({ x: pos.x + randomInRange(-4, 4), y: pos.y + randomInRange(-4, 4), life: BONE_PILE.life, look: Math.floor(Math.random() * BONE_PILE_LOOKS) });
    introduceOnce('corpseBlast', '屍爆', '新星會引爆附近的骸骨', '#D1C4E9', 'corpseBlast');
}
// 新星施放時呼叫：範圍內的骸骨排進引爆佇列，離主角越遠炸得越晚
export function detonateBonePiles(center) {
    const R = boneReach(), rSq = R * R, keep = [];
    for (const b of gameState.bonePiles) {
        const dSq = distanceSq(b, center);
        if (dSq > rSq) { keep.push(b); continue; }
        gameState.boneBlasts.push({ x: b.x, y: b.y, delay: Math.sqrt(dSq) * BONE_PILE.chainDelay });
    }
    gameState.bonePiles = keep;
}
export function updateBonePiles(deltaTime) {
    if (gameState.bonePiles.length) {
        for (const b of gameState.bonePiles) b.life -= deltaTime;
        gameState.bonePiles = gameState.bonePiles.filter(b => b.life > 0);
    }
    if (!gameState.boneBlasts.length) return;
    for (const e of gameState.boneBlasts) {
        e.delay -= deltaTime;
        if (e.delay <= 0) explodeBonePile(e);
    }
    gameState.boneBlasts = gameState.boneBlasts.filter(e => e.delay > 0);
}
function explodeBonePile(e) {
    // 屍爆第 1 級是學會，之後每級加傷害
    const R = BONE_PILE.radius, rSq = R * R, dmg = getNovaDamage() * BONE_PILE.dmgMult * (1 + BLESSINGS.corpseBlast.per) ** Math.max(0, bl('corpseBlast') - 1);
    // 圈擴到牠那裡才挨打（worldFx 的 ring：r0 → r1、二次方減速）
    monsterGrid.forEachInRadius(e, R, m => {
        const dSq = distanceSq(m.pos, e);
        if (!m.isAlive || dSq > rSq) return;
        afterDelay(ringReach(Math.sqrt(dSq), R, BONE_BLAST_RING_LIFE, WORLD_FX_RING_EASE, BONE_BLAST_RING_R0 / R, BONE_BLAST_RING_GROW), () => {
            if (!m.isAlive) return;
            if (m.isBoss) m.shredArmor(dmg * BONE_PILE.armorShred);
            m.takeDamage(dmg);
        });
    });
    addWorldFx({ kind: 'ring', x: e.x, y: e.y, r0: BONE_BLAST_RING_R0, r1: R * BONE_BLAST_RING_GROW, life: BONE_BLAST_RING_LIFE, color: BONE_PILE_GLOW, width: 6 });
    boneShards(e.x, e.y, BONE_BLAST_SHARDS, 170, 0.6);
    spawnParticles(e.x, e.y, BONE_BLAST_LIGHT, 8, 140, 0.45, 3);
    spawnParticles(e.x, e.y, BONE_PILE_GLOW, 6, 90, 0.4, 3);
    addShake(2);
    Sfx.play('explode');
}
// 一堆骸骨：兩三根交叉的骨頭加一顆小骷髏，事先畫好幾種長相
const BONE_PILE_LOOKS = 3, BONE_PILE_PX = 3, BONE_PILE_SIZE = 22;
const bonePileSprites = spriteCache();
function bonePileSprite(look) {
    return bonePileSprites.get(look) || bonePileSprites.canvas(look, BONE_PILE_SIZE * BONE_PILE_PX, BONE_PILE_SIZE * BONE_PILE_PX, (g, c) => drawBonePile(g, c, look));
}
function drawBonePile(g, c, look) {
    g.translate(c.width / 2, c.height / 2); g.scale(BONE_PILE_PX, BONE_PILE_PX);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.fillStyle = '#EFEBE9'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.3;
    const bone = (ang, len, ox, oy) => {
        g.save(); g.translate(ox, oy); g.rotate(ang);
        g.beginPath(); g.rect(-len, -1, len * 2, 2);
        for (const sx of [-len, len]) for (const sy of [-1.2, 1.2]) { g.moveTo(sx + 1.5, sy); g.arc(sx, sy, 1.5, 0, Math.PI * 2); }
        g.fill(); g.stroke(); g.restore();
    };
    const angs = [[0.5, -0.6], [0.2, 2.6], [-0.4, 1.4]][look];
    bone(angs[0], 6, -1, 3); bone(angs[1], 5, 2, 2);
    // 小骷髏
    g.beginPath(); g.arc(1 + angs[0] * 2, -2, 3.8, Math.PI, 0); g.lineTo(4.8 + angs[0] * 2, 0.5); g.lineTo(-2.8 + angs[0] * 2, 0.5); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE;
    g.beginPath(); g.arc(-0.4 + angs[0] * 2, -2, 0.9, 0, Math.PI * 2); g.arc(2.4 + angs[0] * 2, -2, 0.9, 0, Math.PI * 2); g.fill();
}
// 骸骨本身畫在地上（怪與召喚物底下）
export function drawBonePiles() {
    for (const b of gameState.bonePiles) {
        if (!inView(b)) continue;
        const s = BONE_PILE_SIZE;
        ctx.globalAlpha = Math.min(1, b.life / BONE_PILE.fade) * 0.9;
        ctx.drawImage(bonePileSprite(b.look), b.x - s / 2, b.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
}
// 新星蓄力：冷卻剩最後 NOVA_CHARGE_TIME 秒，沿新星範圍燒的引信（drawNovaRange）變亮、前端火花變大，燒滿一圈的那一刻新星炸開；
// 圈內鋪一層淡紫、越閃越急，點亮的那段圈往上冒光點。
// 腳下一團光暈越來越強、冒出一圈往上的細光柱（正在施法）。範圍裡的骸骨跟著發光、往上冒光點（這一發會引爆它們）。
// 蓄力畫面裡不准出現半徑會變的圈：往內收的光環會被眼睛當成範圍，看不出新星到底打得到多遠。
// 畫在最上層：骷髏多半死在首領腳下，骸骨被首領的身體蓋住，光要透出來才看得出來；
// 圈後半（主角身後）的光柱畫淡一點，不然會像插在主角身上
// 腳下光柱圍成的橢圓：多寬、多扁、從主角中心往下多少（主角圖高的幾成）
const NOVA_FEET = { rx: 27, ry: 10, drop: 0.36 };
const NOVA_CHARGE_TIME = 1, NOVA_CHARGE_PILLARS = 14, NOVA_PILLAR_H = 48, NOVA_PILLAR_BACK_ALPHA = 0.35;
const NOVA_CHARGE_GLOW = '#CE93D8', NOVA_CHARGE_LIGHT = '255, 255, 255', NOVA_CHARGE_HALO = '206, 147, 216';
// 引信：火花多大；圈內閃爍從每秒 FLASH_START 次加速到 FLASH_START + 2 × FLASH_ACCEL 次；點亮那段往上冒的光點幾顆、多大、飄多高
const NOVA_FUSE_SPARK = 30, NOVA_FLASH_START = 2, NOVA_FLASH_ACCEL = 4;
const NOVA_RISE_MOTES = 24, NOVA_RISE_MOTE_SIZE = 16, NOVA_RISE_H = 30, NOVA_RISE_MOTE = '#F3E5F5';
const BONE_MOTES = 3, BONE_MOTE_RISE = 26;
export function drawNovaCharge() {
    const p = gameState.player, cd = gameState.ultCooldown;
    if (runClass() !== 'necro' || !hasUlt() || !p || !p.isAlive || gameState.betweenWaves || cd <= 0 || cd > NOVA_CHARGE_TIME) return;
    const k = 1 - cd / NOVA_CHARGE_TIME, G = NOVA_FEET;
    const cx = p.pos.x, cy = p.pos.y + p.imageHeight * G.drop;
    ctx.save();
    // 腳下的光暈：壓扁成跟光柱一樣的橢圓
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, G.ry / G.rx);
    const gs = G.rx * (1.6 + 0.6 * k);
    ctx.globalAlpha = 0.5 + 0.5 * k;
    ctx.drawImage(getGlowSprite(NOVA_CHARGE_GLOW), -gs, -gs, gs * 2, gs * 2);
    ctx.restore();
    // 圈內淡紫：只鋪在新星範圍裡，閃爍越來越急（相位是頻率的積分，才不會一加速就跳一下）
    const R = novaRadius(), px = p.pos.x, py = p.pos.y;
    const flash = 0.5 + 0.5 * Math.sin(Math.PI * 2 * (NOVA_FLASH_START * k + NOVA_FLASH_ACCEL * k * k));
    ctx.globalAlpha = 0.06 + 0.1 * k + 0.1 * k * flash;
    ctx.fillStyle = NOVA_CHARGE_GLOW;
    ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.fill();
    // 引信：drawNovaRange 已經燒到這裡，最後一秒在上面再疊一層亮的
    const a0 = NOVA_FUSE_START, fuse = novaFuseProgress(), head = a0 + Math.PI * 2 * fuse;
    ctx.lineCap = 'round';
    ctx.globalAlpha = k;
    ctx.strokeStyle = `rgba(${NOVA_CHARGE_HALO}, 0.75)`; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.arc(px, py, R, a0, head); ctx.stroke();
    ctx.strokeStyle = `rgba(${NOVA_CHARGE_LIGHT}, 1)`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, py, R, a0, head); ctx.stroke();
    const spark = NOVA_FUSE_SPARK * (0.5 + 0.5 * k) * (0.85 + 0.3 * flash);
    ctx.globalAlpha = 1;
    ctx.drawImage(getGlowSprite(NOVA_RISE_MOTE), px + Math.cos(head) * R - spark / 2, py + Math.sin(head) * R - spark / 2, spark, spark);
    // 點亮的那段圈往上冒光點：只往上飄、不往內外跑，圈的大小才不會被帶偏
    const mote = getGlowSprite(NOVA_RISE_MOTE);
    for (let i = 0; i < NOVA_RISE_MOTES; i++) {
        const t = i / NOVA_RISE_MOTES;
        if (t > fuse) break;
        const a = a0 + Math.PI * 2 * t, ph = (worldTime * 1.8 + ((i * 7) % 11) / 11) % 1;
        const s = NOVA_RISE_MOTE_SIZE * (1 - 0.5 * ph);
        ctx.globalAlpha = (1 - ph) * 0.85 * k;
        ctx.drawImage(mote, px + Math.cos(a) * R - s / 2, py + Math.sin(a) * R - ph * NOVA_RISE_H - s / 2, s, s);
    }
    // 光柱：圈上等距的點往上冒，越接近放出越高越亮，高低錯開一點。外面一層紫色光暈、中間一條白芯
    ctx.lineCap = 'round';
    for (let i = 0; i < NOVA_CHARGE_PILLARS; i++) {
        const a = i / NOVA_CHARGE_PILLARS * Math.PI * 2 + worldTime * 0.8;
        const x = cx + Math.cos(a) * G.rx, y = cy + Math.sin(a) * G.ry;
        const h = NOVA_PILLAR_H * (0.25 + 0.75 * k) * (0.6 + 0.4 * ((i * 7) % 5) / 4);
        ctx.globalAlpha = Math.sin(a) < 0 ? NOVA_PILLAR_BACK_ALPHA : 1;
        for (const [color, width, alpha] of [[NOVA_CHARGE_HALO, 7 + 3 * k, 0.45], [NOVA_CHARGE_LIGHT, 2 + 1.5 * k, 1]]) {
            const grad = ctx.createLinearGradient(x, y, x, y - h);
            grad.addColorStop(0, `rgba(${color}, ${(alpha * (0.5 + 0.5 * k)).toFixed(2)})`);
            grad.addColorStop(1, `rgba(${color}, 0)`);
            ctx.strokeStyle = grad; ctx.lineWidth = width;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
        }
    }
    const reach = boneReach(), rSq = reach * reach, pulse = 0.5 + 0.5 * Math.sin(worldTime * 12);
    ctx.fillStyle = BONE_BLAST_LIGHT;
    for (const b of bl('corpseBlast') ? gameState.bonePiles : []) {
        if (!inView(b) || distanceSq(b, p.pos) > rSq) continue;
        const alpha = Math.min(1, b.life / BONE_PILE.fade), s = BONE_PILE_SIZE;
        ctx.globalAlpha = alpha * (0.3 + 0.4 * k + 0.2 * pulse);
        ctx.drawImage(getGlowSprite(BONE_PILE_GLOW), b.x - s, b.y - s, s * 2, s * 2);
        for (let i = 0; i < BONE_MOTES; i++) {
            const ph = (worldTime * 1.6 + i / BONE_MOTES + b.look * 0.21) % 1;
            ctx.globalAlpha = alpha * (1 - ph) * 0.9;
            ctx.beginPath(); ctx.arc(b.x + (i - 1) * 5, b.y - ph * BONE_MOTE_RISE, 1.8, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.restore();
}

