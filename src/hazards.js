// 地面危險區：吐酸怪的毒池、亡靈王的詛咒地面，飛行中的毒團與落點預警；毒的顏色
import { getIconImage } from './icons.js';
import { CONFIG } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq } from './util.js';
import { ctx, inView } from './view.js';
import { summonGrid } from './spatial.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { heroPenaltyScale } from './units.js';
import { buildPoisonGlow, poisonGlowSprite } from './foes.js';

// 毒的顏色一律用綠色（大家一看就懂是毒），投手本體是紫色，兩者靠那條拋物線連在一起
const POISON_DARK = '#33691E';
const POISON_MID = '#7CB342';
export const POISON_LIGHT = '#C5E1A5';
// 毒池：先飛（地上有預警圈）、落地後持續傷害圈內的召喚物與法師
export function updateHazards(deltaTime) {
    const c = CONFIG.spitter;
    const p = gameState.player;
    for (const h of gameState.hazards) {
        if (h.flight > 0) {
            h.flight -= deltaTime;
            if (h.flight <= 0) {
                spawnParticles(h.x, h.y, hazardStyle(h).mid, 14, 90, 0.4, 3);
                Sfx.play('splat');
            }
            continue;
        }
        h.life -= deltaTime;
        h.tick -= deltaTime;
        if (h.tick > 0) continue;
        h.tick = c.puddleTick;
        const rSq = h.r * h.r;
        summonGrid.forEachInRadius(h, h.r, s => { if (s.isAlive && distanceSq(h, s.pos) <= rSq) s.takeDamage(h.dmg); });
        if (p && p.isAlive && distanceSq(h, p.pos) <= rSq) {
            p.takeDamage(p.maxHealth * c.puddlePlayerHpRatio * heroPenaltyScale(), h.source);
            spawnFloatText(p.pos.x, p.pos.y - 30, hazardStyle(h).hurtText, hazardStyle(h).light, 13, 0.6);
        }
    }
    gameState.hazards = gameState.hazards.filter(h => h.life > 0);
}

// 拋物線上的一點：k = 0 在投手手上，1 在落點
function lobPoint(h, k) {
    return { x: h.sx + (h.x - h.sx) * k, y: h.sy + (h.y - h.sy) * k - Math.sin(k * Math.PI) * LOB_ARC_HEIGHT };
}
const LOB_ARC_HEIGHT = 70;
// 投手的毒是綠色、亡靈王的詛咒地面是紫色；其他畫法一樣
const HAZARD_STYLES = {
    poison: { fill: 'rgba(124, 179, 66, 0.42)', dark: POISON_DARK, mid: POISON_MID, light: POISON_LIGHT, hurtText: '中毒' },
    curse: { fill: 'rgba(123, 31, 162, 0.45)', dark: '#4A148C', mid: '#AB47BC', light: '#E1BEE7', hurtText: '詛咒' },
};
function hazardStyle(h) {
    return HAZARD_STYLES[h.kind || 'poison'];
}
const LOB_PATH_DOTS = 12;

export function drawHazards() {
    if (!poisonGlowSprite) buildPoisonGlow();
    const t = worldTime;
    const poisonMark = getIconImage('poisonPool');
    for (const h of gameState.hazards) {
        if (h.flight > 0 || !inView(h)) continue;
        const fade = Math.min(1, h.life * 2);
        const st = hazardStyle(h);
        ctx.globalAlpha = fade;
        ctx.fillStyle = st.fill;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = st.dark;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = st.mid;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r - 3, 0, Math.PI * 2); ctx.stroke();
        // 冒泡＋往上飄的毒煙
        for (let i = 0; i < 5; i++) {
            const ph = (t * 0.8 + i * 0.37) % 1;
            const a = i * 1.7, rr = h.r * (0.2 + 0.13 * i);
            const bx = h.x + Math.cos(a) * rr, by = h.y + Math.sin(a) * rr * 0.6;
            ctx.globalAlpha = fade * (1 - ph) * 0.8;
            ctx.fillStyle = st.light;
            ctx.beginPath(); ctx.arc(bx, by - ph * 26, 2.5 + ph * 4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = fade * 0.9;
        if (poisonMark) ctx.drawImage(poisonMark, h.x - 11, h.y - 11, 22, 22);
        ctx.globalAlpha = 1;
    }
}

// 飛行中的毒團與落點預警畫在召喚物之上：大軍擠在一起時才不會被蓋住
export function drawLobs() {
    if (!gameState.hazards.length) return;
    if (!poisonGlowSprite) buildPoisonGlow();
    const lob = CONFIG.spitter.lobTime;
    const poisonMark = getIconImage('poisonPool');
    for (const h of gameState.hazards) {
        if (h.flight <= 0) continue;
        const k = 1 - h.flight / lob;
        // 落點：跟巨像重擊同一套「紅圈越填越滿，滿了就落下」
        if (inView(h)) {
            ctx.fillStyle = `rgba(229, 57, 53, ${(0.12 + 0.2 * k).toFixed(2)})`;
            ctx.beginPath(); ctx.arc(h.x, h.y, h.r * k, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(255, 82, 82, 0.9)';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.stroke();
            if (poisonMark) { ctx.globalAlpha = 0.85; ctx.drawImage(poisonMark, h.x - 10, h.y - 10, 20, 20); ctx.globalAlpha = 1; }
        }
        // 剩下要飛的那段拋物線畫成虛線：看得出是哪一隻丟的、會掉在哪
        ctx.beginPath();
        for (let i = 0; i <= LOB_PATH_DOTS; i++) {
            const pt = lobPoint(h, k + (1 - k) * (i / LOB_PATH_DOTS));
            if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
        }
        ctx.lineCap = 'round';
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = 'rgba(14, 10, 20, 0.6)';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = hazardStyle(h).light;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.setLineDash([]);
        const g = lobPoint(h, k);
        ctx.drawImage(poisonGlowSprite, g.x - 14, g.y - 14, 28, 28);
        ctx.fillStyle = hazardStyle(h).mid;
        ctx.strokeStyle = hazardStyle(h).dark;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(g.x, g.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
}

