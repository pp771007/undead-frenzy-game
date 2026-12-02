// 首領：登場、護甲與破防、三階段、地面預警、招式特效，以及五隻首領各自的招式
import { CONFIG } from './config.js';
import { gameState, worldTime } from './state.js';
import { distanceSq, normalizeVector, randomInRange } from './util.js';
import { ctx, inView } from './view.js';
import { summonGrid } from './spatial.js';
import { particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { BasicMeleeMonster, BloaterMonster, FastMeleeMonster, Monster } from './monsters.js';
import { ExplosionEffect } from './effects.js';
import { ACHV_BLITZ_SECONDS, ACHV_BOSS_CHALLENGE_WAVE, BOLT_STYLES, BOSS_ATK_PER_TIER, BOSS_HP_PER_TIER, BOSS_ROAR_COLORS, NovaEffect, POISON_LIGHT, REROLLS_PER_BOSS, RaisedSkeletonMonster, SHAPE_OUTLINE, addShake, classDef, getGlowSprite, getVisualEffectFromPool, images, metaVal, runMods, showBanner, startBossIntro, stats } from './game.js';
import { heroPenaltyScale, warnHero } from './units.js';

// ---------- 首領戰：登場、護甲、破防、三階段 ----------
// 原本首領只是血比較多的怪：後期火力成倍成長，第 10、20 波首領 4～15 秒、亡靈王 1 秒多就倒（自動遊玩量的），完全沒有打首領的感覺。
// 參考 Hades（護甲條打破才吃傷害、破了會硬直）、Halls of Torment／HoloCure（登場演出、畫面上方大血條、分階段）：
//   登場：小怪清光後從天而降（updateBossEntrance），落地後畫面上下壓黑邊、時間變慢、鏡頭帶到首領身上報名字，首領這段時間不動也不受傷
//   護甲：首領身上一圈金光，護甲在時完全不掉血；護甲每秒最多被削 armorMax / armorMinTime（火力再強也要打 armorMinTime 秒，大招一下打不穿）
//   破防：護甲打光 → 首領暈 breakTime 秒、受到的傷害 ×breakMult（放大招的時候）；沒趁機打到下一階段的話護甲長回 regrow
//   三階段：血打到 phases 的門檻就停住（破防再猛也一次只能打掉一階），換階段時怒吼震開大軍、叫出一批小怪、變強，護甲全長回來；
//           第二階段起多出新招（config.moves 裡 phase2: true 的）；每換一階段，出招、兩招之間的空檔、彈幕都照 BOSS_PHASE_PACE 加快
//   彈幕：兩招之間（走路、等下一招、收招站著）一直放自己的彈幕（config.barrage），只打主角、飛過大軍，所以不會跟大招疊在一起把大軍打光
// 弱的玩家也照樣打得完：護甲量跟著首領血量（armorFrac），破防時 ×1.5 傷害；只是要多打幾輪
export const BOSS_FIGHT = {
    armorFrac: 0.25, armorMinTime: 5, burstFrac: 0.3, breakTime: 5, breakMult: 1.5, regrow: 0.6,
    phases: [2 / 3, 1 / 3], transitionTime: 1.6, roarRadius: 170, roarPush: 70, adds: [6, 10], phaseBuff: 1.15,
    introTime: 2.6, introSlowmo: 0.2,
};
export const BOSS_ARMOR_COLOR = '#FFD54F';
export const BOSS_BREAK_COLOR = '#80DEEA';
const BOSS_PHASE_NAMES = ['', '第二階段', '最終階段'];
// 出招節奏：一次只出一招，每招都是「前搖（身上發光、地上畫預警）→ 出招 → 收招」，收招時站著不動，是反擊的空檔。
// 好幾招同時壓上來的話，看得到預警也閃不掉（各招各自計時時死靈法師的大軍在第 10 波首領被一口氣打光）
// 落地後第一招前先給幾秒看清楚牠；開場各招冷卻先走掉一部分，不會一落地就全部一起好
const BOSS_FIRST_MOVE_DELAY = 1.5;
const BOSS_FIRST_CD = 0.5;
// 打主角的比例照第幾隻首領打折：第一隻首領要讓第一次碰到的人學得會躲
const BOSS_TIER_HIT = [0.7, 0.85, 1];
const BOSS_AIM_LEN = 150;            // 彈幕前搖時畫出來的彈道線多長
const BOSS_FINAL_PHASE = 3;
// 第 1、2、3 階段的節奏倍率：招式冷卻、兩招之間的空檔、彈幕間隔都除以它
// 量過：1.3、1.6 加上彈幕，第 30 波首領打掉主角六成血（原本不到三成），波與波之間又不回血，之後幾波就被刺客收掉。
// 彈幕要的是「一直有東西要閃」，所以單發扣得少、數量多（config.barrage 的 hp）
const BOSS_PHASE_PACE = [1, 1.2, 1.4];
// 彈幕每多一階段，彈速再快這麼多
const BARRAGE_SPEED_PER_PHASE = 0.12;
export class BossMonster extends Monster {
    get isBoss() { return true; }
    constructor(x, y, waveNumber, config) {
        super(x, y, config, waveNumber, false);
        this.tier = Math.max(1, Math.floor(waveNumber / CONFIG.wave.bossEvery));
        this.maxHealth = this.currentHealth = Math.round(this.maxHealth * runMods().bossHpMult * (1 + BOSS_HP_PER_TIER * this.tier));
        this.attack *= 1 + BOSS_ATK_PER_TIER * this.tier;
        this.spawnedAt = worldTime;
        this.phase = 1;
        this.armorMax = this.maxHealth * BOSS_FIGHT.armorFrac;
        this.armor = this.armorMax;
        this.armorBudget = 0;
        this.breakT = 0;
        this.transT = 0;
        this.introPending = true;
        this.blockFxT = 0;
        this.cd = {};
        for (const id in config.moves) this.cd[id] = config.moves[id].cd * BOSS_FIRST_CD;
        this.gap = BOSS_FIRST_MOVE_DELAY;
        this.act = null;
        this.recover = 0;
        this.lastMove = null;
        this.lift = 0;       // 往上抬多高（跳起、起飛），地上留影子
        this.fade = 1;       // 透明度（遁入陰影）
        this.airborne = false;
    }
    // 飛在天上時誰都打不到、也不會被當成目標（格子不收潛行中的單位）
    get stealthed() { return this.airborne; }
    // 第二階段起多出新招；每一階段節奏都更快（換階段本身另外加攻擊與移速，見 nextPhase）
    get enraged() { return this.phase >= 2; }
    get pace() { return BOSS_PHASE_PACE[Math.min(this.phase, BOSS_PHASE_PACE.length) - 1]; }
    get armorRate() { return this.armorMax / BOSS_FIGHT.armorMinTime; }
    playerHit(ratio) { return ratio * BOSS_TIER_HIT[Math.min(this.tier, BOSS_TIER_HIT.length) - 1]; }
    playerWithin(p, r) { return p.isAlive && distanceSq(this.pos, p.pos) <= r * r; }
    playerBeyond(p, r) { return p.isAlive && distanceSq(this.pos, p.pos) >= r * r; }
    targetWithin(r) { return !!this.target && this.target.isAlive && distanceSq(this.pos, this.target.pos) <= r * r; }
    // 這隻首領的招式：id → { when(player) 現在能不能出、start(player) 回傳一段動作 }。id 對到 config.moves
    buildMoves() { return {}; }
    // 一段動作：dur 秒；tick(t, dt) 每格；done() 結束時（裡面再 startAct 就是連段，不收招）；
    // charge 秒數內身上的光越來越亮；aim 是前搖時畫出來的彈道角度；warn 瞄準主角（響預警音）；recover 是收招站著不動多久
    startAct(a) {
        this.act = { t: 0, recover: 0, charge: 0, ...a };
    }
    // 被破防暈住、換階段時，手上那一招直接中斷（已經畫出來的預警照樣落下）
    cancelAct() {
        this.act = null;
        this.recover = 0;
        this.lift = 0;
        this.fade = 1;
        this.drawScale = 1;
        this.airborne = false;
    }
    newCast() { return { hit: new Set(), wasIn: false, left: 0 }; }
    // 每格在 update 之前呼叫：回傳 true 時這格不動（登場、換階段、破防暈眩中）
    bossTick(deltaTime) {
        if (this.introPending) {
            this.introPending = false;
            startBossIntro(this);
        }
        if (gameState.bossIntro && gameState.bossIntro.boss === this) { this.tickFlash(deltaTime); return true; }
        this.armorBudget = Math.min(this.armorBudget + this.armorRate * deltaTime, this.armorRate * BOSS_FIGHT.burstFrac);
        this.blockFxT -= deltaTime;
        if (this.transT > 0) {
            this.transT -= deltaTime;
            this.tickFlash(deltaTime);
            if (this.transT <= 0) { this.armor = this.armorMax; this.armorBudget = 0; }
            return true;
        }
        if (this.breakT > 0) {
            this.breakT -= deltaTime;
            this.tickFlash(deltaTime);
            if (this.breakT <= 0) {
                this.armor = this.armorMax * BOSS_FIGHT.regrow;
                this.armorBudget = 0;
                spawnParticles(this.pos.x, this.pos.y, BOSS_ARMOR_COLOR, 18, 90, 0.5, 3);
                spawnFloatText(this.pos.x, this.pos.y - 50, '護甲恢復', BOSS_ARMOR_COLOR, 15, 1.1, 'bossArmor');
            }
            return true;
        }
        return false;
    }
    get invulnerable() { return this.airborne || this.transT > 0 || !!(gameState.bossIntro && gameState.bossIntro.boss === this); }
    takeDamage(amount) {
        if (!this.isAlive || this.invulnerable) return;
        if (this.armor > 0) {
            const a = Math.min(amount, this.armor, this.armorBudget);
            this.armor -= a;
            this.armorBudget -= a;
            if (this.blockFxT <= 0) {
                this.blockFxT = 0.12;
                spawnParticles(this.pos.x + randomInRange(-this.radius, this.radius), this.pos.y - this.radius * 0.5, BOSS_ARMOR_COLOR, 2, 70, 0.3, 2);
            }
            if (this.armor <= 0.5) this.breakArmor();
            return;
        }
        if (this.breakT > 0) amount *= BOSS_FIGHT.breakMult;
        // 一次只能打掉一階：打到門檻就停住、換階段
        const floor = this.phase <= BOSS_FIGHT.phases.length ? this.maxHealth * BOSS_FIGHT.phases[this.phase - 1] : 0;
        if (floor > 0 && this.currentHealth - amount * (1 + metaVal('might')) <= floor) {
            this.currentHealth = Math.round(floor);
            this.hitFlash = CONFIG.visuals.hitFlashDuration;
            this.nextPhase();
            return;
        }
        super.takeDamage(amount);
    }
    // 屍爆這類「直接削護甲」：不吃每秒上限（armorBudget）
    shredArmor(amount) {
        if (!this.isAlive || this.invulnerable || this.armor <= 0) return;
        this.armor -= amount;
        spawnParticles(this.pos.x, this.pos.y - this.radius * 0.5, BOSS_ARMOR_COLOR, 4, 90, 0.35, 2.5);
        if (this.armor <= 0.5) this.breakArmor();
    }
    breakArmor() {
        this.armor = 0;
        this.breakT = BOSS_FIGHT.breakTime;
        this.cancelAct();
        spawnParticles(this.pos.x, this.pos.y, BOSS_ARMOR_COLOR, 40, 220, 0.8, 4);
        spawnParticles(this.pos.x, this.pos.y, '#FFFFFF', 14, 140, 0.5, 3);
        spawnFloatText(this.pos.x, this.pos.y - 60, '破防！', BOSS_BREAK_COLOR, 24, 1.6, 'bossBreak');
        addShake(9);
        Sfx.play('armorBreak');
    }
    nextPhase() {
        this.phase++;
        this.breakT = 0;
        this.armor = 0;
        this.transT = BOSS_FIGHT.transitionTime;
        this.cancelAct();
        // 換完階段馬上出招：新招在這一階才解鎖，讓玩家一進新階段就看到
        this.gap = 0;
        for (const id in this.cd) if (this.config.moves[id].phase2) this.cd[id] = 0;
        this.attack *= BOSS_FIGHT.phaseBuff;
        this.baseMoveSpeed *= BOSS_FIGHT.phaseBuff;
        this.moveSpeed = this.baseMoveSpeed;
        // 怒吼：震開身邊的大軍
        const R = BOSS_FIGHT.roarRadius, rSq = R * R;
        for (const s of gameState.summons) {
            if (!s.isAlive) continue;
            const dx = s.pos.x - this.pos.x, dy = s.pos.y - this.pos.y, d = Math.hypot(dx, dy);
            if (d * d > rSq || d < 1) continue;
            const push = BOSS_FIGHT.roarPush * (1 - d / R);
            s.pos.x += dx / d * push; s.pos.y += dy / d * push;
        }
        gameState.visualEffects.push(new NovaEffect(this.pos, R, BOSS_ROAR_COLORS));
        addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y, r0: this.radius, r1: R, life: 0.7, color: this.auraColor, width: 9 });
        // 叫一批小怪
        const n = BOSS_FIGHT.adds[Math.min(this.phase - 2, BOSS_FIGHT.adds.length - 1)];
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2, r = this.radius * 2 + 20;
            const Cls = i % 3 === 2 ? FastMeleeMonster : BasicMeleeMonster;
            gameState.monsters.push(new Cls(this.pos.x + Math.cos(a) * r, this.pos.y + Math.sin(a) * r, this.waveNumber, false));
        }
        spawnParticles(this.pos.x, this.pos.y, '#E1BEE7', 40, 200, 0.8, 4);
        const name = BOSS_PHASE_NAMES[this.phase - 1] || '';
        showBanner({ text: name, sub: `${this.config.name}變強了`, color: this.phase >= 3 ? '#FF8A80' : '#E1BEE7', life: CONFIG.wave.bannerDuration * 0.9, icon: 'bossPhase' });
        addShake(12);
        Sfx.play('boss');
    }
    applySlow(amount, duration) {
        super.applySlow(amount * (1 - this.config.slowResist), duration);
    }
    get auraColor() { return this.config.color; }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (!this.moves) this.moves = this.buildMoves();
        const sp = this.pace;
        for (const id in this.cd) this.cd[id] -= deltaTime * sp;
        if (!this.act && player.isAlive) this.tickBarrage(deltaTime, player);
        if (this.act) {
            this.tickFlash(deltaTime);
            const a = this.act;
            a.t += deltaTime;
            if (a.tick) a.tick(a.t, deltaTime);
            if (a.t >= a.dur) {
                this.act = null;
                if (a.done) a.done();
                if (!this.act) this.startRecover(a.recover);
            }
            return;
        }
        if (this.recover > 0) { this.tickFlash(deltaTime); this.recover -= deltaTime; return; }
        this.gap -= deltaTime * sp;
        if (this.gap <= 0 && player.isAlive) {
            const id = this.pickMove(player);
            if (id) {
                this.cd[id] = this.config.moves[id].cd;
                this.lastMove = id;
                this.gap = this.config.moveGap;
                const before = gameState.bossMarks.length;
                this.startAct(this.moves[id].start(player));
                // 瞄準主角的招（彈幕、追著主角丟的）、或預警圈罩住主角時，響預警音：看別處也聽得到要閃
                const aimed = this.act && (this.act.aim || this.act.warn);
                if (aimed || gameState.bossMarks.slice(before).some(m => bossMarkHits(m, player.pos))) warnHero();
                return;
            }
        }
        super.update(deltaTime, player, summons);
    }
    // 兩招之間的彈幕（見 BOSS_FIGHT 上面的說明、config.barrage）
    tickBarrage(dt, player) {
        const B = this.config.barrage;
        if (!B) return;
        this.barrageT = (this.barrageT ?? B.every) - dt * this.pace;
        if (this.barrageT > 0) return;
        this.barrageT = B.every;
        const extra = this.phase - 1;
        let angles;
        if (B.kind === 'ring') {
            const n = B.count + 2 * extra;
            this.barrageSpin = (this.barrageSpin || 0) + Math.PI / n;
            angles = bossBoltAngles(n, this.barrageSpin);
        } else if (B.kind === 'spiral') {
            this.barrageSpin = (this.barrageSpin || 0) + B.turn;
            angles = bossBoltAngles(B.count + extra, this.barrageSpin);
        } else {
            const toP = Math.atan2(player.pos.y - this.pos.y, player.pos.x - this.pos.x), n = B.count + extra;
            angles = bossBoltAngles(n, toP, B.spread * (n > 1 ? 1 : 0) * (1 + 0.2 * extra));
        }
        fireBossBolts(this, angles, { speed: B.speed * (1 + BARRAGE_SPEED_PER_PHASE * extra), range: B.range, hp: B.hp, style: B.style });
        if (gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, BOLT_STYLES[B.style].body, 4, 60, 0.25, 2);
    }
    // 冷卻好了、條件也符合的招裡隨機挑一招；能換就不連出同一招
    pickMove(player) {
        const ready = [];
        for (const id in this.moves) {
            const M = this.config.moves[id];
            if (this.cd[id] > 0 || (M.phase2 && !this.enraged) || !this.moves[id].when(player)) continue;
            ready.push(id);
        }
        const pool = ready.length > 1 ? ready.filter(id => id !== this.lastMove) : ready;
        return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
    }
    startRecover(sec) {
        this.drawScale = 1;
        this.lift = 0;
        if (sec > 0) this.recover = sec;
    }
    faceTo(pos) { this.updateFacingDirection(pos.x - this.pos.x); }
    drawHealthBar() { }
    draw(ctx) {
        if (!this.isAlive) return;
        const a = this.act;
        // 前搖：身上的光越來越亮
        if (a && a.charge > 0 && a.t < a.charge) {
            const k = a.t / a.charge, g = this.imageWidth * (1.5 + 0.7 * k);
            ctx.globalAlpha = 0.25 + 0.55 * k;
            ctx.drawImage(getGlowSprite(this.auraColor), this.pos.x - g / 2, this.pos.y - this.lift - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        // 彈幕前搖：先把彈道畫出來，看得到空隙在哪
        if (a && a.aim && a.t < a.charge) {
            const k = a.t / a.charge;
            ctx.save();
            ctx.setLineDash([8, 7]);
            ctx.lineCap = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = BOSS_MARK_EDGE;
            ctx.globalAlpha = 0.25 + 0.6 * k;
            ctx.beginPath();
            for (const ang of a.aim) {
                ctx.moveTo(this.pos.x + Math.cos(ang) * this.radius, this.pos.y + Math.sin(ang) * this.radius);
                ctx.lineTo(this.pos.x + Math.cos(ang) * BOSS_AIM_LEN, this.pos.y + Math.sin(ang) * BOSS_AIM_LEN);
            }
            ctx.stroke();
            ctx.restore();
        }
        if (a && a.drawUnder) a.drawUnder(ctx, a.t);
        if (this.lift > 0) {
            const s = Math.max(0.4, 1 - this.lift / 260);
            ctx.fillStyle = BOSS_SHADOW;
            ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y + this.imageHeight * 0.35, this.radius * 1.6 * s, this.radius * 0.6 * s, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.save();
        if (this.fade < 1) ctx.globalAlpha = this.fade;
        if (this.lift) ctx.translate(0, -this.lift);
        super.draw(ctx);
        ctx.restore();
    }
    die() {
        super.die();
        gameState.bossKills[this.constructor.name] = true;
        stats().bosses++;
        if (classDef().onBossKill) classDef().onBossKill(this);
        if (gameState.currentWave >= ACHV_BOSS_CHALLENGE_WAVE && worldTime - this.spawnedAt <= ACHV_BLITZ_SECONDS) gameState.run.flags.bossBlitz = true;
        spawnParticles(this.pos.x, this.pos.y, '#E1BEE7', 50, 220, 1.0, 4);
        addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y, r0: this.radius, r1: 220, life: 0.9, color: '#E1BEE7', width: 10 });
        spawnFloatText(this.pos.x, this.pos.y - 30, '首領擊破！', '#E1BEE7', 20, 1.6);
        gameState.rerollsLeft += REROLLS_PER_BOSS;
        spawnFloatText(this.pos.x, this.pos.y + 14, `+${REROLLS_PER_BOSS}`, '#90CAF9', 17, 1.6, 'reroll');
        // 首領倒下時牠放出去還沒落下的預警一起消失：贏了就不該再被打
        gameState.bossMarks = gameState.bossMarks.filter(m => m.source !== this);
        addShake(14);
        Sfx.play('bossDie');
    }
}
export const BOSS_SHADOW = 'rgba(0, 0, 0, 0.35)';
function angleTo(from, to) { return Math.atan2(to.y - from.y, to.x - from.x); }

// ---------- 首領的地面預警 ----------
// 紅色越填越滿、邊框越閃越快，滿了那一下打中範圍裡的召喚物與主角。放出去就不歸首領管：首領走開也照樣落下（看得到的預警都要算數）。
// shape 'circle'：x, y, r；'line'：從 (x, y) 往單位向量 (dx, dy) 延伸 len、半寬 w；'cone'：從 (x, y) 朝角度 a、半徑 range、半角 half。
// dmg 打召喚物；hp 打主角（主角最大生命的比例）。同一招（cast）的預警，同一個目標最多被打一次：
// 骨刺一串、火雨一片會重疊，各打各的話擠在一起的大軍會被同一招打好幾下。
// 落下時：fx 'spikes' 地面竄出骨刺、'ring' 震波、'beam' 光束殘影、'cone' 扇形火焰；fall 'meteor' 最後 fallTime 秒從天上掉下來；
// lob {sx, sy} 從那裡拋過來；after() 落下後再做的事（留毒池之類）
export const BOSS_MARK_FILL = 'rgba(229, 57, 53, ';
export const BOSS_MARK_EDGE = 'rgba(255, 82, 82, 0.9)';
const BOSS_MARK_HOT = 'rgba(255, 235, 238, 0.95)';   // 快落下時邊框變白熱
const BOSS_MARK_HOT_TIME = 0.25;
const BOSS_MARK_LINE_SPARK_STEP = 28;
const BOSS_FALL_HEIGHT = 300;
const BOSS_LOB_ARC = 110;
// 打召喚物打折：有護甲與三階段之後首領戰變長好幾倍，照「幾秒就倒」設計的傷害累積起來，
// 死靈法師的大軍在第 10 波首領被打光不只一輪（176 秒、損失 129%），輸出掉下來戰鬥更長，越拖越慘
const BOSS_SUMMON_HIT = 0.5;
const BOSS_DODGE_TEXT = '閃過！';
const BOSS_DODGE_COLOR = '#80DEEA';
function addBossMark(m, cast) {
    cast.left++;
    gameState.bossMarks.push({ ...m, cast, total: m.delay });
}
export function bossMarkHits(m, pos) {
    if (m.shape === 'circle') return distanceSq(m, pos) <= m.r * m.r;
    const tx = pos.x - m.x, ty = pos.y - m.y;
    if (m.shape === 'cone') {
        const dSq = tx * tx + ty * ty;
        if (dSq > m.range * m.range) return false;
        const d = Math.sqrt(dSq) || 1;
        return (tx * Math.cos(m.a) + ty * Math.sin(m.a)) / d >= Math.cos(m.half);
    }
    const along = tx * m.dx + ty * m.dy;
    if (along < 0 || along > m.len) return false;
    return Math.abs(tx * -m.dy + ty * m.dx) <= m.w;
}
function bossMarkReach(m) {
    if (m.shape === 'circle') return { c: m, r: m.r };
    if (m.shape === 'cone') return { c: m, r: m.range };
    return { c: { x: m.x + m.dx * m.len / 2, y: m.y + m.dy * m.len / 2 }, r: m.len / 2 + m.w };
}
function fireBossMark(m) {
    const cast = m.cast, { c, r } = bossMarkReach(m);
    summonGrid.forEachInRadius(c, r, s => {
        if (s.isAlive && !cast.hit.has(s) && bossMarkHits(m, s.pos)) { cast.hit.add(s); s.takeDamage(m.dmg * BOSS_SUMMON_HIT); }
    });
    const p = gameState.player;
    if (p && p.isAlive && !cast.hit.has(p) && bossMarkHits(m, p.pos)) { cast.hit.add(p); p.takeDamage(p.maxHealth * m.hp * heroPenaltyScale(), m.source); }
    const color = m.color;
    if (m.shape === 'line') {
        addWorldFx({ kind: 'beam', x: m.x, y: m.y, dx: m.dx, dy: m.dy, len: m.len, w: m.w, life: 0.35, color });
        for (let d = 0; d <= m.len; d += BOSS_MARK_LINE_SPARK_STEP) spawnParticles(m.x + m.dx * d, m.y + m.dy * d, color, 2, 80, 0.4, 3);
    } else if (m.shape === 'cone') {
        addWorldFx({ kind: 'cone', x: m.x, y: m.y, a: m.a, range: m.range, half: m.half, life: 0.4, color });
        for (let i = 0; i < 40; i++) {
            const ang = m.a + (Math.random() * 2 - 1) * m.half, rr = Math.random() * m.range;
            spawnParticles(m.x + Math.cos(ang) * rr, m.y + Math.sin(ang) * rr, color, 1, 50, 0.5, 4);
        }
    } else {
        const effect = getVisualEffectFromPool(ExplosionEffect);
        if (effect) { effect.init(m, m.r); gameState.visualEffects.push(effect); }
        spawnParticles(m.x, m.y, color, 12, 130, 0.5, 3);
        if (m.fx === 'ring' || m.fx === 'both') addWorldFx({ kind: 'ring', x: m.x, y: m.y, r0: m.r * 0.6, r1: m.r * 1.6, life: 0.45, color, width: 7 });
        if (m.fx === 'spikes' || m.fx === 'both') addWorldFx({ kind: 'spikes', x: m.x, y: m.y, r: m.r, life: 0.5, seed: Math.random() * 10 });
    }
    addShake(m.shake || 4);
    if (m.sfx) Sfx.play(m.sfx);
    if (m.after) m.after();
    // 這一招最後一個預警落下：主角站進去過、最後卻沒被打到 → 閃過
    if (--cast.left === 0 && cast.wasIn && p && p.isAlive && !cast.hit.has(p)) {
        spawnFloatText(p.pos.x, p.pos.y - 34, BOSS_DODGE_TEXT, BOSS_DODGE_COLOR, 16, 0.8);
    }
}
export function updateBossMarks(deltaTime) {
    if (!gameState.bossMarks.length) return;
    const p = gameState.player;
    for (const m of gameState.bossMarks) {
        m.delay -= deltaTime;
        if (p && p.isAlive && bossMarkHits(m, p.pos)) m.cast.wasIn = true;
        if (m.delay <= 0) fireBossMark(m);
    }
    gameState.bossMarks = gameState.bossMarks.filter(m => m.delay > 0);
}
// 畫在召喚物之上（同毒團預警）：大軍擠成一團時才不會被蓋住
export function drawBossMarks() {
    for (const m of gameState.bossMarks) {
        const k = 1 - m.delay / m.total;
        const hot = m.delay < BOSS_MARK_HOT_TIME;
        // 越接近落下閃得越快
        const blink = 0.65 + 0.35 * Math.sin(worldTime * (8 + 20 * k));
        ctx.save();
        ctx.fillStyle = `${BOSS_MARK_FILL}${(0.12 + 0.22 * k).toFixed(2)})`;
        ctx.strokeStyle = hot ? BOSS_MARK_HOT : BOSS_MARK_EDGE;
        ctx.lineWidth = hot ? 3 : 2;
        if (m.shape === 'circle') {
            if (inView(m)) {
                ctx.beginPath(); ctx.arc(m.x, m.y, m.r * k, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = blink;
                ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.stroke();
            }
        } else if (m.shape === 'cone') {
            ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, m.range * k, m.a - m.half, m.a + m.half); ctx.closePath(); ctx.fill();
            ctx.globalAlpha = blink;
            ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, m.range, m.a - m.half, m.a + m.half); ctx.closePath(); ctx.stroke();
        } else {
            // 整條淡紅帶越來越深，中間一條亮線從起點長到終點
            const ex = m.x + m.dx * m.len, ey = m.y + m.dy * m.len;
            ctx.lineCap = 'round';
            ctx.strokeStyle = `${BOSS_MARK_FILL}${(0.15 + 0.25 * k).toFixed(2)})`;
            ctx.lineWidth = m.w * 2;
            ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
            ctx.globalAlpha = blink;
            ctx.strokeStyle = hot ? BOSS_MARK_HOT : BOSS_MARK_EDGE;
            ctx.lineWidth = hot ? 3 : 2;
            ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.dx * m.len * k, m.y + m.dy * m.len * k); ctx.stroke();
        }
        ctx.restore();
        // 從天上掉下來的火球／拋過來的骨塊：影子在落點越來越大
        if (m.fall && m.delay < m.fallTime) drawFallingThing(m, 1 - m.delay / m.fallTime);
        if (m.lob) drawLobbedBone(m, k);
    }
}
const METEOR_CORE = '#F4FF81';
function drawFallingThing(m, k) {
    const y = m.y - (1 - k) * BOSS_FALL_HEIGHT, s = m.r * 0.55;
    ctx.fillStyle = BOSS_SHADOW;
    ctx.beginPath(); ctx.ellipse(m.x, m.y, m.r * 0.6 * k, m.r * 0.25 * k, 0, 0, Math.PI * 2); ctx.fill();
    const g = s * 4;
    ctx.globalAlpha = 0.8;
    ctx.drawImage(getGlowSprite(m.color), m.x - g / 2, y - g / 2 - s, g, g * 1.4);
    ctx.globalAlpha = 1;
    ctx.fillStyle = METEOR_CORE;
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(m.x, y, s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}
const BONE_FILL = '#EFEBE9', BONE_EDGE = '#4E342E';
function drawLobbedBone(m, k) {
    const x = m.lob.sx + (m.x - m.lob.sx) * k, y = m.lob.sy + (m.y - m.lob.sy) * k - Math.sin(k * Math.PI) * BOSS_LOB_ARC;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(k * Math.PI * 4);
    ctx.fillStyle = BONE_FILL;
    ctx.strokeStyle = BONE_EDGE;
    ctx.lineWidth = 2.5;
    // 一根兩頭圓的骨頭
    const L = m.r * 0.5, R = m.r * 0.18;
    ctx.beginPath();
    ctx.rect(-L, -R * 0.6, L * 2, R * 1.2);
    for (const sx of [-L, L]) for (const sy of [-R * 0.7, R * 0.7]) { ctx.moveTo(sx + R, sy); ctx.arc(sx, sy, R, 0, Math.PI * 2); }
    ctx.fill(); ctx.stroke();
    ctx.restore();
}

// ---------- 世界上的特效（不會傷人，只是好看）：首領招式、職業大招共用 ----------
// kind：ring 震波、spikes 骨刺、beam 光束殘影、cone 扇形火焰、slash 弧形刀光、leaves 落葉旋風、sprites 一群圖往外飛（蝙蝠之類）。
// delay：幾秒後才出現（連斬一刀接一刀）
export const WORLD_FX_RING_EASE = 2;   // ring 從 r0 擴到 r1 是二次方減速
export function addWorldFx(f) {
    gameState.worldFx.push({ delay: 0, ...f, max: f.life });
}
export function updateWorldFx(deltaTime) {
    if (!gameState.worldFx.length) return;
    for (const f of gameState.worldFx) {
        if (f.delay > 0) { f.delay -= deltaTime; continue; }
        f.life -= deltaTime;
    }
    gameState.worldFx = gameState.worldFx.filter(f => f.life > 0);
}
// 一叢幾根；每根的半寬（× 骨刺範圍半徑）：太細的話描邊蓋過骨白色，原尺寸看起來是一叢黑草
const SPIKE_COUNT = 5, SPIKE_HALF_WIDTH = 0.15;
const SPIKE_DIRT = 'rgba(62, 39, 35, 0.55)', SPIKE_SHADE = 'rgba(141, 110, 99, 0.5)';
const SPIKE_CRACK = 'rgba(20, 12, 10, 0.75)', SPIKE_STAIN = '#C8B89A';
// 地面裂開：從中心往外幾道折線裂縫，加一圈翻起的土
function drawGroundCracks(x, y, r, seed) {
    ctx.fillStyle = SPIKE_DIRT;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.75, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = SPIKE_CRACK; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
        const a = seed * 1.7 + i * 1.26, len = r * (0.7 + 0.35 * ((i * 0.61 + seed) % 1));
        ctx.lineWidth = 2.2 - i * 0.2;
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let j = 1; j <= 3; j++) {
            const t = j / 3, wob = (j % 2 ? 1 : -1) * 0.25;
            ctx.lineTo(x + Math.cos(a + wob) * len * t, y + Math.sin(a + wob) * len * t * 0.45);
        }
        ctx.stroke();
    }
}
// 一根骨刺 s：{ x, y 底部中心, h 高, w 半寬, lean 往旁邊彎多少（× 高）, barb 有沒有倒鉤, side 倒鉤長在哪一邊（1 右、-1 左） }
const SPIKE_SEGMENTS = 7, SPIKE_BARB_AT = 3;
function drawBoneSpike(s) {
    const tx = s.x + s.lean * s.h, ty = s.y - s.h;
    const at = (t) => ({ x: s.x + s.lean * s.h * t * t, y: s.y - s.h * t });
    const half = (t) => s.w * (1 - t) ** 0.8;
    // 外形：左右兩條邊從底部收到尖端，邊上有一點不規則（老骨頭不是光滑的錐）；倒鉤從柱身往外上方岔出一根短刺
    const barbPts = (x0, y0, dir) => [[x0, y0 + s.w * 0.5], [x0 + dir * s.w * 1.6, y0 - s.w * 1.8], [x0, y0 - s.w * 0.4]];
    const path = () => {
        ctx.beginPath();
        ctx.moveTo(s.x - s.w, s.y);
        for (let i = 1; i < SPIKE_SEGMENTS; i++) {
            const t = i / SPIKE_SEGMENTS, p = at(t), x = p.x - half(t) * (i % 2 ? 0.85 : 1.1);
            if (s.barb && s.side < 0 && i === SPIKE_BARB_AT) for (const [bx, by] of barbPts(x, p.y, -1)) ctx.lineTo(bx, by);
            else ctx.lineTo(x, p.y);
        }
        ctx.lineTo(tx, ty);
        for (let i = SPIKE_SEGMENTS - 1; i >= 1; i--) {
            const t = i / SPIKE_SEGMENTS, p = at(t), x = p.x + half(t) * (i % 2 ? 1.1 : 0.9);
            if (s.barb && s.side > 0 && i === SPIKE_BARB_AT) for (const [bx, by] of barbPts(x, p.y, 1).reverse()) ctx.lineTo(bx, by);
            else ctx.lineTo(x, p.y);
        }
        ctx.lineTo(s.x + s.w, s.y);
        ctx.closePath();
    };
    ctx.lineJoin = 'round';
    path();
    ctx.fillStyle = BONE_FILL; ctx.fill();
    // 背光那一半（右側）
    ctx.save(); ctx.clip();
    ctx.fillStyle = SPIKE_SHADE;
    ctx.beginPath(); ctx.moveTo(s.x + s.w * 0.1, s.y); ctx.quadraticCurveTo(s.x + s.lean * s.h * 0.3, s.y - s.h * 0.5, tx, ty); ctx.lineTo(s.x + s.w * 4, s.y - s.h); ctx.lineTo(s.x + s.w * 4, s.y); ctx.closePath(); ctx.fill();
    ctx.restore();
    path();
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4; ctx.stroke();
    // 縱向裂紋：順著柱身的兩道細線（不畫橫紋）
    ctx.strokeStyle = SPIKE_CRACK; ctx.lineWidth = 0.8;
    for (const [t0, t1, off] of [[0.12, 0.45, -0.25], [0.5, 0.72, 0.2]]) {
        const a = at(t0), b = at(t1);
        ctx.beginPath(); ctx.moveTo(a.x + off * half(t0), a.y); ctx.lineTo((a.x + b.x) / 2 + off * half(t0) * 0.3, (a.y + b.y) / 2); ctx.lineTo(b.x + off * half(t1), b.y); ctx.stroke();
    }
    // 根部幾片碎骨：骨頭從地裡頂出來時崩下來的
    ctx.fillStyle = SPIKE_STAIN; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
    for (const [dx, dy, sz, rot] of [[-1.5, 0.1, 0.55, 0.6], [1.4, 0.25, 0.45, -0.9], [0.3, 0.45, 0.4, 2.2]]) {
        const cx = s.x + dx * s.w, cy = s.y + dy * s.w, q = sz * s.w;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rot) * q * 1.4, cy + Math.sin(rot) * q * 0.7);
        ctx.lineTo(cx + Math.cos(rot + 2.2) * q, cy + Math.sin(rot + 2.2) * q * 0.7);
        ctx.lineTo(cx + Math.cos(rot + 4) * q * 0.9, cy + Math.sin(rot + 4) * q * 0.7);
        ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // 前面那一圈土蓋住骨頭的根部
    ctx.fillStyle = SPIKE_DIRT;
    ctx.beginPath(); ctx.ellipse(s.x, s.y + s.w * 0.15, s.w * 1.7, s.w * 0.5, 0, 0, Math.PI); ctx.fill();
}
const SHARD_GRAVITY = 420;
// 一團往外炸開的骨片（worldFx 'shards'）：n 根，速度 speed 左右，往上偏一點
export function boneShards(x, y, n, speed, life) {
    const list = [];
    for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = speed * (0.5 + Math.random() * 0.6);
        list.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - speed * 0.5, rot: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 18, len: 6 + Math.random() * 3 });
    }
    addWorldFx({ kind: 'shards', x, y, list, life });
}
const LEAF_FILL = '#9CCC65', LEAF_EDGE = '#33691E';
export function drawWorldFx() {
    for (const f of gameState.worldFx) {
        if (f.delay > 0) continue;
        const k = 1 - f.life / f.max;
        ctx.save();
        if (f.kind === 'slash') {
            // 弧形刀光：一刀從起點掃到終點，前端粗、尾端細，白芯＋顏色外框，掃完很快淡掉
            const sweep = Math.min(1, k * 3), fade = k < 0.35 ? 1 : 1 - (k - 0.35) / 0.65;
            const a0 = f.a - f.arc / 2, a1 = a0 + f.arc * sweep;
            ctx.globalAlpha = fade;
            ctx.lineCap = 'round';
            for (const [col, wid] of [[f.color, f.width], [BOSS_MARK_HOT, f.width * 0.4]]) {
                ctx.strokeStyle = col;
                const steps = 8;
                for (let i = 0; i < steps; i++) {
                    const s0 = a0 + (a1 - a0) * i / steps, s1 = a0 + (a1 - a0) * (i + 1) / steps;
                    ctx.lineWidth = wid * (0.25 + 0.75 * (i + 1) / steps);
                    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, s0, s1); ctx.stroke();
                }
            }
        } else if (f.kind === 'leaves') {
            // 落葉繞著中心轉、一邊往外飄
            ctx.globalAlpha = 1 - k * k;
            ctx.fillStyle = LEAF_FILL; ctx.strokeStyle = LEAF_EDGE; ctx.lineWidth = 1.5;
            for (let i = 0; i < f.count; i++) {
                const ang = f.seed + i * Math.PI * 2 / f.count + k * f.spin, rr = f.r * (0.3 + 0.7 * k) * (0.8 + 0.4 * ((i * 0.618) % 1));
                const lx = f.x + Math.cos(ang) * rr, ly = f.y + Math.sin(ang) * rr * 0.7 - k * 20;
                ctx.save(); ctx.translate(lx, ly); ctx.rotate(ang * 2);
                ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(0, -5, 6, 0); ctx.quadraticCurveTo(0, 5, -6, 0); ctx.fill(); ctx.stroke();
                ctx.restore();
            }
        } else if (f.kind === 'sprites') {
            const img = images[f.image];
            if (img) {
                ctx.globalAlpha = 1 - k;
                for (const s of f.list) {
                    const x = f.x + s.vx * k * f.max, y = f.y + s.vy * k * f.max - k * k * 40;
                    const w = f.size * (0.7 + 0.5 * k), h = img.naturalWidth ? w * img.naturalHeight / img.naturalWidth : w;
                    ctx.save(); ctx.translate(x, y); if (s.vx < 0) ctx.scale(-1, 1);
                    ctx.drawImage(img, -w / 2, -h / 2 + Math.sin(worldTime * 25 + s.vx) * 2, w, h);
                    ctx.restore();
                }
            }
        }
        if (f.kind === 'ring') {
            const r = f.r0 + (f.r1 - f.r0) * (1 - Math.pow(1 - k, WORLD_FX_RING_EASE));
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.color;
            ctx.lineWidth = f.width * (1 - k) + 1;
            ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = BOSS_MARK_HOT;
            ctx.lineWidth = Math.max(1, f.width * 0.3 * (1 - k));
            ctx.stroke();
        } else if (f.kind === 'spikes') {
            // 骨刺：地面裂開，竄出一叢細長的骨頭 —— 底部是骨頭關節的兩顆圓頭、柱身微彎帶一根倒鉤、縱向裂紋，再慢慢縮回地裡。
            // 不畫寬底圓錐加橫紋：那是竹筍的樣子。由後往前畫（y 小的先畫），前面的蓋住後面的
            const grow = Math.min(1, k * 5) * (1 - k * 0.6);
            ctx.globalAlpha = 1 - k * k;
            drawGroundCracks(f.x, f.y, f.r, f.seed);
            const spikes = [];
            for (let i = 0; i < SPIKE_COUNT; i++) {
                const ang = f.seed + i * 2.4, rr = f.r * 0.55 * ((i * 0.37 + f.seed) % 1);
                // 往外散開：離中心越遠的越往外彎，整叢像從一個點炸出來
                const out = Math.cos(ang) * ((i * 0.37 + f.seed) % 1) + (i % 2 ? 0.25 : -0.25);
                spikes.push({ x: f.x + Math.cos(ang) * rr, y: f.y + Math.sin(ang) * rr * 0.6, h: f.r * 1.5 * grow * (0.6 + 0.4 * ((i * 0.53) % 1)), lean: out * 0.55, w: f.r * SPIKE_HALF_WIDTH, barb: i % 3 !== 2, side: out >= 0 ? 1 : -1 });
            }
            spikes.sort((a, b) => a.y - b.y);
            for (const s of spikes) if (s.h >= 2) drawBoneSpike(s);
        } else if (f.kind === 'shards') {
            // 骨片四散：一根根小骨頭（兩頭骨節）邊轉邊往外飛，受重力落下再淡掉
            ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
            ctx.fillStyle = BONE_FILL; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
            const t = k * f.max;
            for (const s of f.list) {
                const x = f.x + s.vx * t, y = f.y + s.vy * t + SHARD_GRAVITY * t * t / 2;
                ctx.save(); ctx.translate(x, y); ctx.rotate(s.rot + s.spin * t);
                const L = s.len, R = s.len * 0.32;
                ctx.beginPath();
                ctx.rect(-L, -R * 0.55, L * 2, R * 1.1);
                for (const sx of [-L, L]) for (const sy of [-R * 0.6, R * 0.6]) { ctx.moveTo(sx + R, sy); ctx.arc(sx, sy, R, 0, Math.PI * 2); }
                ctx.fill(); ctx.stroke();
                ctx.restore();
            }
        } else if (f.kind === 'beam') {
            const ex = f.x + f.dx * f.len, ey = f.y + f.dy * f.len;
            ctx.lineCap = 'round';
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.color;
            ctx.lineWidth = f.w * 2 * (1 + k * 0.5);
            ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(ex, ey); ctx.stroke();
            ctx.strokeStyle = BOSS_MARK_HOT;
            ctx.lineWidth = f.w * 0.6 * (1 - k);
            ctx.stroke();
        } else if (f.kind === 'cone') {
            ctx.globalAlpha = 0.55 * (1 - k);
            ctx.fillStyle = f.color;
            ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.arc(f.x, f.y, f.range * (0.7 + 0.3 * k), f.a - f.half, f.a + f.half); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
    }
}
// 首領的彈幕（飛過大軍、只打主角，見 updateEnemyBolts）：給 spread 是朝 base 方向的扇形，沒給是一整圈
function bossBoltAngles(count, base, spread) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(spread === undefined ? base + i / count * Math.PI * 2 : base + (count === 1 ? 0 : (i / (count - 1) - 0.5) * spread));
    return out;
}
function fireBossBolts(src, angles, { speed, range, hp, style }) {
    for (const a of angles) gameState.enemyBolts.push({ pos: { x: src.pos.x, y: src.pos.y }, dir: { x: Math.cos(a), y: Math.sin(a) }, travel: 0, source: src, speed, range, hpRatio: src.playerHit(hp), style });
}

export const COLOSSUS_DUST = '#BCAAA4';
const COLOSSUS_GLOW = '#BA68C8';
const COLOSSUS_JUMP = 34;
export class ColossusBoss extends BossMonster {
    constructor(x, y, waveNumber) { super(x, y, waveNumber, CONFIG.boss); }
    get auraColor() { return COLOSSUS_GLOW; }
    buildMoves() {
        const M = this.config.moves;
        return {
            slam: { when: () => this.targetWithin(M.slam.reach), start: () => this.actSlam(M.slam) },
            fissure: { when: p => this.playerWithin(p, M.fissure.reach), start: p => this.actFissure(p, M.fissure) },
            throw: { when: p => this.playerBeyond(p, M.throw.minRange) && this.playerWithin(p, M.throw.reach), start: p => this.actThrow(p, M.throw) },
            quake: { when: p => this.playerWithin(p, M.quake.reach), start: () => this.actQuake(M.quake) },
        };
    }
    stompMark(cast, M, delay, shake) {
        addBossMark({ shape: 'circle', x: this.pos.x, y: this.pos.y, r: M.radius, delay, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: COLOSSUS_GLOW, fx: 'both', sfx: 'slam', shake }, cast);
    }
    // 從身邊 startDist 處往角度 a 一路竄出 count 根骨刺，一根接一根
    spikeLine(cast, M, a, count, startDist, delay, radius) {
        const dx = Math.cos(a), dy = Math.sin(a);
        for (let i = 0; i < count; i++) {
            const d = startDist + M.step * (i + 0.5);
            addBossMark({
                shape: 'circle', x: this.pos.x + dx * d, y: this.pos.y + dy * d, r: radius,
                delay: delay + i * M.stagger, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: COLOSSUS_DUST, fx: 'spikes', sfx: i === 0 ? 'slam' : null,
            }, cast);
        }
    }
    // 重踏：跳起來、腳下紅圈填滿時剛好落地
    actSlam(M) {
        this.stompMark(this.newCast(), M, M.windup, 10);
        return { dur: M.windup, charge: M.windup, recover: M.recover, tick: (t) => { this.lift = Math.sin(t / M.windup * Math.PI) * COLOSSUS_JUMP; } };
    }
    // 地裂：舉拳，地上先裂出一道往主角的裂痕，再一路竄出骨刺
    actFissure(p, M) {
        const a = angleTo(this.pos, p.pos), len = this.radius + M.step * M.count;
        this.faceTo(p.pos);
        this.spikeLine(this.newCast(), M, a, M.count, this.radius, M.windup, M.radius);
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            tick: (t) => { this.drawScale = 1 + 0.12 * Math.sin(t / M.windup * Math.PI); },
            drawUnder: (ctx, t) => {
                const k = Math.min(1, t / M.windup);
                ctx.save();
                ctx.strokeStyle = BONE_EDGE; ctx.lineWidth = 4; ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(this.pos.x, this.pos.y);
                // 鋸齒狀的裂痕往前長
                const steps = Math.max(1, Math.round(M.count * 2 * k));
                for (let i = 1; i <= steps; i++) {
                    const d = len * k * i / steps, j = (i % 2 ? 1 : -1) * 6;
                    ctx.lineTo(this.pos.x + Math.cos(a) * d - Math.sin(a) * j, this.pos.y + Math.sin(a) * d + Math.cos(a) * j);
                }
                ctx.stroke();
                ctx.restore();
            },
        };
    }
    // 擲骨：連丟三塊，每塊瞄準丟出那一刻主角的位置
    actThrow(p, M) {
        const cast = this.newCast();
        let thrown = 0;
        return {
            dur: M.every * M.count, charge: M.every, recover: M.recover, warn: true,
            tick: (t) => {
                const player = gameState.player;
                while (thrown < M.count && t >= M.every * (thrown + 0.5) && player) {
                    thrown++;
                    this.faceTo(player.pos);
                    const sx = this.pos.x, sy = this.pos.y - this.imageHeight * 0.4;
                    addBossMark({ shape: 'circle', x: player.pos.x, y: player.pos.y, r: M.radius, delay: M.flight, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: COLOSSUS_DUST, fx: 'both', sfx: 'slam', lob: { sx, sy } }, cast);
                    this.drawScale = 1.15;
                    Sfx.play('dash');
                }
                this.drawScale += (1 - this.drawScale) * 0.2;
            },
        };
    }
    // 震地連踏：踩三下，每下都往十字竄骨刺，一下正十字一下斜十字
    actQuake(M) {
        const cast = this.newCast();
        const base = Math.random() * Math.PI / 2;
        for (let i = 0; i < M.stomps; i++) {
            const at = M.windup + i * M.every;
            this.stompMark(cast, M, at, 8);
            for (let j = 0; j < 4; j++) this.spikeLine(cast, M, base + (i % 2) * Math.PI / 4 + j * Math.PI / 2, M.lineCount, M.radius, at + 0.1, M.lineRadius);
        }
        const dur = M.windup + (M.stomps - 1) * M.every;
        return {
            dur, charge: M.windup, recover: M.recover,
            tick: (t) => {
                // 每一下前都跳起來
                const ph = t < M.windup ? t / M.windup : ((t - M.windup) % M.every) / M.every;
                this.lift = Math.sin(ph * Math.PI) * COLOSSUS_JUMP * 0.8;
            },
        };
    }
}

const PLAGUE_GREEN = '#9CCC65';
export class PlagueBoss extends BossMonster {
    constructor(x, y, waveNumber) { super(x, y, waveNumber, CONFIG.plagueBoss); }
    get auraColor() { return PLAGUE_GREEN; }
    buildMoves() {
        const M = this.config.moves;
        return {
            brood: { when: () => true, start: () => this.actBrood(M.brood) },
            rain: { when: p => p.isAlive, start: () => this.actRain(M.rain) },
            burst: { when: p => p.isAlive, start: () => this.actBurst(M.burst) },
            erupt: { when: () => true, start: () => this.actErupt(M.erupt) },
        };
    }
    // 鼓脹：整隻一脹一縮
    swell(t, dur, times) { this.drawScale = 1 + 0.16 * Math.abs(Math.sin(t / dur * Math.PI * times)); }
    actBrood(M) {
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            tick: (t) => this.swell(t, M.windup, 3),
            done: () => {
                const n = M.countBase + M.countPerTier * (this.tier - 1);
                for (let i = 0; i < n; i++) {
                    const a = (i / n) * Math.PI * 2;
                    const x = this.pos.x + Math.cos(a) * M.radius, y = this.pos.y + Math.sin(a) * M.radius;
                    gameState.monsters.push(new BloaterMonster(x, y, this.waveNumber, false));
                    spawnParticles(x, y, PLAGUE_GREEN, 8, 60, 0.5);
                }
                Sfx.play('spawn');
            },
        };
    }
    // 毒團的傷害、大小、持續時間都照瘟疫投手（同一種毒），只是一次丟一圈
    actRain(M) {
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            tick: (t) => this.swell(t, M.windup, 1),
            done: () => {
                const p = gameState.player, S = CONFIG.spitter;
                if (!p) return;
                const n = this.enraged ? M.countPhase2 : M.count;
                for (let i = 0; i < n; i++) {
                    const spread = i === 0 ? 0 : M.spread;
                    gameState.hazards.push({
                        source: this, sx: this.pos.x, sy: this.pos.y - this.imageHeight * 0.3,
                        x: p.pos.x + randomInRange(-spread, spread), y: p.pos.y + randomInRange(-spread, spread),
                        r: S.puddleRadius, flight: S.lobTime, life: S.puddleLife, tick: 0, dmg: this.attack * S.puddleDamageMult,
                    });
                }
                spawnParticles(this.pos.x, this.pos.y - this.imageHeight * 0.3, POISON_LIGHT, 18, 100, 0.4, 3);
                Sfx.play('splat');
            },
        };
    }
    actBurst(M) {
        const base = Math.random() * Math.PI * 2;
        const ring1 = bossBoltAngles(M.count, base), ring2 = bossBoltAngles(M.count, base + Math.PI / M.count);
        const twice = this.enraged;
        let fired = 0;
        return {
            dur: M.windup + (twice ? M.again : 0), charge: M.windup, recover: M.recover,
            aim: twice ? ring1.concat(ring2) : ring1,
            tick: (t) => {
                if (t < M.windup) { this.swell(t, M.windup, 2); return; }
                if (fired === 0) { fired = 1; this.burst(ring1, M); }
                if (twice && fired === 1 && t >= M.windup + M.again) { fired = 2; this.burst(ring2, M); }
            },
        };
    }
    burst(angles, M) {
        this.drawScale = 1;
        fireBossBolts(this, angles, { speed: M.speed, range: M.range, hp: M.hp, style: 'plague' });
        spawnParticles(this.pos.x, this.pos.y, PLAGUE_GREEN, 24, 150, 0.5, 3);
        addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y, r0: this.radius, r1: this.radius * 3, life: 0.4, color: PLAGUE_GREEN, width: 6 });
        addShake(5);
        Sfx.play('splat');
    }
    // 膿爆：身邊大紅圈，炸開後四周留一圈毒池
    actErupt(M) {
        const S = CONFIG.spitter;
        addBossMark({
            shape: 'circle', x: this.pos.x, y: this.pos.y, r: M.radius, delay: M.windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp),
            source: this, color: PLAGUE_GREEN, fx: 'ring', sfx: 'bloat', shake: 10,
            after: () => {
                for (let i = 0; i < M.pools; i++) {
                    const a = i / M.pools * Math.PI * 2;
                    gameState.hazards.push({
                        source: this, sx: this.pos.x, sy: this.pos.y, x: this.pos.x + Math.cos(a) * M.radius, y: this.pos.y + Math.sin(a) * M.radius,
                        r: S.puddleRadius, flight: S.lobTime * 0.3, life: S.puddleLife, tick: 0, dmg: this.attack * S.puddleDamageMult,
                    });
                }
            },
        }, this.newCast());
        return { dur: M.windup, charge: M.windup, recover: M.recover, tick: (t) => this.swell(t, M.windup, 4) };
    }
}

const HUNTER_SHADOW = '#7E57C2';
const HUNTER_FADE = 0.3;
export class HunterBoss extends BossMonster {
    constructor(x, y, waveNumber) { super(x, y, waveNumber, CONFIG.hunterBoss); }
    get auraColor() { return HUNTER_SHADOW; }
    buildMoves() {
        const M = this.config.moves;
        return {
            dash: { when: () => this.targetWithin(M.dash.reach), start: () => this.actDash(this.target, M.dash, M.dash.windup, this.enraged ? M.dash.chain - 1 : 0) },
            knives: { when: p => this.playerBeyond(p, M.knives.minRange) && this.playerWithin(p, M.knives.reach), start: p => this.actKnives(p, M.knives) },
            cross: { when: p => this.playerWithin(p, M.cross.reach), start: p => this.actCross(p, M.cross) },
        };
    }
    // 衝刺：紅線預警，填滿時沿線衝過去（傷害由預警落下時結算，人只是看起來衝過去）；還有連段就接著瞄主角再衝
    actDash(target, M, windup, chainLeft) {
        const dir = normalizeVector({ x: target.pos.x - this.pos.x, y: target.pos.y - this.pos.y });
        const from = { x: this.pos.x, y: this.pos.y };
        this.updateFacingDirection(dir.x);
        addBossMark({ shape: 'line', x: from.x, y: from.y, dx: dir.x, dy: dir.y, len: M.length, w: M.width, delay: windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: HUNTER_SHADOW, sfx: 'dash', shake: 5 }, this.newCast());
        return {
            dur: windup + M.travel, charge: windup, recover: M.recover,
            tick: (t) => {
                if (t < windup) return;
                const k = Math.min(1, (t - windup) / M.travel);
                this.pos.x = from.x + dir.x * M.length * k;
                this.pos.y = from.y + dir.y * M.length * k;
                if (gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, HUNTER_SHADOW, 3, 40, 0.35, 3);
            },
            done: () => {
                const p = gameState.player;
                if (chainLeft > 0 && p && p.isAlive) this.startAct(this.actDash(p, M, M.chainWindup, chainLeft - 1));
            },
        };
    }
    // 影刃：先畫出扇形彈道再甩；半血後隔一下再朝主角甩第二排（錯開半格）
    actKnives(p, M) {
        const a = angleTo(this.pos, p.pos), step = M.spread / (M.count - 1);
        const fan1 = bossBoltAngles(M.count, a, M.spread);
        const twice = this.enraged;
        let fired = 0;
        this.faceTo(p.pos);
        return {
            dur: M.windup + (twice ? M.again : 0), charge: M.windup, recover: M.recover, aim: fan1,
            tick: (t) => {
                if (fired === 0 && t >= M.windup) { fired = 1; this.throwFan(fan1, M); }
                const pl = gameState.player;
                if (twice && fired === 1 && t >= M.windup + M.again && pl) {
                    fired = 2;
                    this.throwFan(bossBoltAngles(M.count + 1, angleTo(this.pos, pl.pos), M.spread + step), M);
                }
            },
        };
    }
    throwFan(angles, M) {
        fireBossBolts(this, angles, { speed: M.speed, range: M.range, hp: M.hp, style: 'shadow' });
        spawnParticles(this.pos.x, this.pos.y, HUNTER_SHADOW, 10, 90, 0.3, 3);
        Sfx.play('enemyShot');
    }
    // 影十字：遁入陰影（半透明），主角腳下交錯三道紅線；斬下後現身在交會處
    actCross(p, M) {
        const cast = this.newCast(), cx = p.pos.x, cy = p.pos.y;
        const base = Math.random() * Math.PI;
        for (let i = 0; i < M.lines; i++) {
            const a = base + i * Math.PI / M.lines, dx = Math.cos(a), dy = Math.sin(a);
            addBossMark({ shape: 'line', x: cx - dx * M.length / 2, y: cy - dy * M.length / 2, dx, dy, len: M.length, w: M.width, delay: M.windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: HUNTER_SHADOW, sfx: i === 0 ? 'dash' : null, shake: 6 }, cast);
        }
        spawnParticles(this.pos.x, this.pos.y, HUNTER_SHADOW, 20, 100, 0.5, 3);
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            tick: (t) => { this.fade = 1 - (1 - HUNTER_FADE) * Math.min(1, t / (M.windup * 0.4)); },
            done: () => {
                this.fade = 1;
                spawnParticles(this.pos.x, this.pos.y, HUNTER_SHADOW, 16, 90, 0.4, 3);
                this.pos.x = cx; this.pos.y = cy;
                spawnParticles(cx, cy, HUNTER_SHADOW, 24, 140, 0.5, 3);
                addWorldFx({ kind: 'ring', x: cx, y: cy, r0: 10, r1: 90, life: 0.4, color: HUNTER_SHADOW, width: 6 });
            },
        };
    }
}

const DRAGON_FIRE = '#76FF03';
export class DragonBoss extends BossMonster {
    constructor(x, y, waveNumber) { super(x, y, waveNumber, CONFIG.dragonBoss); }
    get auraColor() { return DRAGON_FIRE; }
    buildMoves() {
        const M = this.config.moves;
        return {
            breath: { when: p => this.playerWithin(p, M.breath.reach), start: p => this.actBreath(p, M.breath) },
            fly: { when: p => p.isAlive, start: p => this.actFly(p, M.fly) },
            meteors: { when: p => p.isAlive, start: p => this.actMeteors(p, M.meteors) },
        };
    }
    // 吐息：扇形預警；半血後連噴三口（中、左、右），一口接一口
    actBreath(p, M) {
        const a = angleTo(this.pos, p.pos), cast = this.newCast();
        const angles = this.enraged ? [a, a - M.sweep, a + M.sweep] : [a];
        this.faceTo(p.pos);
        angles.forEach((ang, i) => addBossMark({ shape: 'cone', x: this.pos.x, y: this.pos.y, a: ang, range: M.range, half: M.angle / 2, delay: M.windup + i * M.sweepEvery, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: DRAGON_FIRE, sfx: 'nova', shake: 8 }, cast));
        return { dur: M.windup + (angles.length - 1) * M.sweepEvery, charge: M.windup, recover: M.recover, tick: (t) => { this.drawScale = t < M.windup ? 1 + 0.1 * t / M.windup : 1.05; } };
    }
    // 飛撲：飛上天（打不到），地上紅圈標出主角起飛時站的位置，影子一路滑過去，砸下來
    actFly(p, M) {
        const from = { x: this.pos.x, y: this.pos.y }, land = { x: p.pos.x, y: p.pos.y };
        addBossMark({ shape: 'circle', x: land.x, y: land.y, r: M.radius, delay: M.flight, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: COLOSSUS_DUST, fx: 'both', sfx: 'slam', shake: 12 }, this.newCast());
        this.airborne = true;
        this.updateFacingDirection(land.x - from.x);
        spawnParticles(this.pos.x, this.pos.y, '#B0BEC5', 20, 120, 0.5, 3);
        Sfx.play('dash');
        return {
            dur: M.flight, recover: M.recover,
            tick: (t) => {
                const k = Math.min(1, t / M.flight);
                this.pos.x = from.x + (land.x - from.x) * k;
                this.pos.y = from.y + (land.y - from.y) * k;
                this.lift = Math.sin(k * Math.PI) * M.height;
            },
            done: () => { this.airborne = false; this.lift = 0; },
        };
    }
    // 骨火雨：仰天一吼，火球一顆接一顆砸在主角身邊
    actMeteors(p, M) {
        const cast = this.newCast(), n = this.enraged ? M.countPhase2 : M.count;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : Math.sqrt(Math.random()) * M.spread;
            addBossMark({ shape: 'circle', x: p.pos.x + Math.cos(a) * r, y: p.pos.y + Math.sin(a) * r, r: M.radius, delay: M.windup + M.delay + i * M.stagger, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: DRAGON_FIRE, fx: 'ring', sfx: 'slam', fall: 'meteor', fallTime: M.fall }, cast);
        }
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            tick: (t) => { this.drawScale = 1 + 0.15 * Math.sin(Math.min(1, t / M.windup) * Math.PI); },
            done: () => { spawnParticles(this.pos.x, this.pos.y - this.imageHeight * 0.3, DRAGON_FIRE, 24, 140, 0.5, 3); Sfx.play('boss'); },
        };
    }
}

// 首領輪替：第 10 / 20 / 30 / 40 波依序出場，無盡模式之後重複（等級隨波數提高）
const BOSS_ROTATION = [ColossusBoss, PlagueBoss, HunterBoss, DragonBoss];
export function getBossClass(wave) {
    const tier = Math.max(1, Math.floor(wave / CONFIG.wave.bossEvery));
    return BOSS_ROTATION[(tier - 1) % BOSS_ROTATION.length];
}
// 最終首領：施法型，站在遠處不普攻
const LICH_GLOW = '#E040FB';
export class LichBoss extends BossMonster {
    constructor(x, y, waveNumber) { super(x, y, waveNumber, CONFIG.lichBoss); }
    get auraColor() { return LICH_GLOW; }
    buildMoves() {
        const M = this.config.moves;
        return {
            raise: { when: () => true, start: () => this.actRaise(M.raise) },
            nova: { when: p => this.playerWithin(p, M.nova.reach) || this.targetWithin(M.nova.radius), start: () => this.actNova(M.nova) },
            curse: { when: p => p.isAlive, start: () => this.actCurse(M.curse) },
            beams: { when: p => p.isAlive, start: p => this.actBeams(p, M.beams) },
            spiral: { when: p => p.isAlive, start: () => this.actSpiral(M.spiral) },
        };
    }
    attackTarget() { this.attackCooldown = 1.0 / this.attackSpeed; }
    actRaise(M) {
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            done: () => {
                for (let i = 0; i < M.count; i++) {
                    const a = (i / M.count) * Math.PI * 2;
                    const x = this.pos.x + Math.cos(a) * M.radius, y = this.pos.y + Math.sin(a) * M.radius;
                    gameState.monsters.push(new RaisedSkeletonMonster(x, y, this.waveNumber, false));
                    spawnParticles(x, y, '#E53935', 8, 60, 0.5, 3);
                }
                Sfx.play('spawn');
            },
        };
    }
    actNova(M) {
        addBossMark({ shape: 'circle', x: this.pos.x, y: this.pos.y, r: M.radius, delay: M.windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: LICH_GLOW, fx: 'ring', sfx: 'nova', shake: 10 }, this.newCast());
        return { dur: M.windup, charge: M.windup, recover: M.recover };
    }
    actCurse(M) {
        return {
            dur: M.windup, charge: M.windup, recover: M.recover,
            done: () => {
                const p = gameState.player;
                if (!p) return;
                for (let i = 0; i < M.count; i++) {
                    const off = i === 0 ? 0 : M.spread;
                    gameState.hazards.push({
                        kind: 'curse', source: this, sx: this.pos.x, sy: this.pos.y - this.imageHeight * 0.3,
                        x: p.pos.x + randomInRange(-off, off), y: p.pos.y + randomInRange(-off, off),
                        r: CURSE_POOL_RADIUS, flight: CONFIG.spitter.lobTime, life: CURSE_POOL_LIFE, tick: 0, dmg: this.attack * CURSE_POOL_DAMAGE_MULT,
                    });
                }
            },
        };
    }
    // 死亡光束：從身上往外射幾道、平均分開，其中一道對準主角；亡靈王站定到光束射完
    actBeams(p, M) {
        const cast = this.newCast(), base = angleTo(this.pos, p.pos), n = this.enraged ? M.countPhase2 : M.count;
        for (let i = 0; i < n; i++) {
            const a = base + i * Math.PI * 2 / n, dx = Math.cos(a), dy = Math.sin(a);
            addBossMark({ shape: 'line', x: this.pos.x + dx * this.radius, y: this.pos.y + dy * this.radius, dx, dy, len: M.length, w: M.width, delay: M.windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: LICH_GLOW, sfx: i === 0 ? 'nova' : null, shake: 8 }, cast);
        }
        return { dur: M.windup, charge: M.windup, recover: M.recover };
    }
    // 靈魂螺旋：先畫出第一圈彈道，再一圈一圈噴，每圈轉一點
    actSpiral(M) {
        const base = Math.random() * Math.PI * 2;
        let fired = 0;
        return {
            dur: M.windup + (M.waves - 1) * M.every, charge: M.windup, recover: M.recover, aim: bossBoltAngles(M.count, base),
            tick: (t) => {
                while (fired < M.waves && t >= M.windup + fired * M.every) {
                    fireBossBolts(this, bossBoltAngles(M.count, base + fired * M.turn), { speed: M.speed, range: M.range, hp: M.hp, style: 'lich' });
                    spawnParticles(this.pos.x, this.pos.y, LICH_GLOW, 10, 100, 0.35, 3);
                    Sfx.play('enemyShot');
                    fired++;
                }
            },
        };
    }
}
const CURSE_POOL_RADIUS = 46;
const CURSE_POOL_LIFE = 4;
const CURSE_POOL_DAMAGE_MULT = 0.5;

