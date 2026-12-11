// 首領：登場、護甲與破防、三階段、地面預警、招式特效，以及五隻首領各自的招式
import { BOSS_KINDS, BOSS_SKINS, CONFIG, FINAL_BOSS_ID, stageOf, telegraph } from './config.js';
import { devHooks, gameState, worldTime } from './state.js';
import { distanceSq, normalizeVector, randomInRange } from './util.js';
import { ctx, inView, view } from './view.js';
import { summonGrid } from './spatial.js';
import { particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { REROLLS_PER_BOSS } from './draft.js';
import { NovaEffect } from './skills.js';
import { RaisedSkeletonMonster } from './foes.js';
import { endDuel } from './arena.js';
import { POISON_LIGHT } from './hazards.js';
import { BasicMeleeMonster, BloaterMonster, FastMeleeMonster, Monster } from './monsters.js';
import { BOLT_STYLES } from './projectiles.js';
import { heroHit, warnHero } from './units.js';
import { BONE_EDGE, BONE_FILL, BOSS_MARK_HOT, addWorldFx } from './worldfx.js';
import { showBanner } from './relics.js';
import { classDef, getVisualEffectFromPool } from './classes.js';
import { ACHV_BLITZ_SECONDS, ACHV_BOSS_CHALLENGE_WAVE, BOSS_ATK_PER_TIER, stats } from './meta.js';
import { ExplosionEffect } from './effects.js';
import { addShake, drawOutlinedText } from './canvas-text.js';
import { getGlowSprite } from './sprites.js';

// ---------- 首領戰：登場、三階段 ----------
// 首領考專注、不考火力（docs/core-design.md）：沒有護甲、沒有限時扣血，最長打多久由場地塌陷決定（src/arena.js）
// 參考 Halls of Torment／HoloCure（登場演出、畫面上方大血條、分階段）：
//   登場：小怪清光後從天而降（updateBossEntrance），落地後畫面上下壓黑邊、時間變慢、鏡頭帶到首領身上報名字，首領這段時間不動也不受傷
//   三階段：血打到 phases 的門檻就停住（一次只能打掉一階），換階段時怒吼震開大軍、叫出一批小怪、變強；
//           第二階段起多出新招（config.moves 裡 phase2: true 的）；每換一階段，出招、兩招之間的空檔、彈幕都照 BOSS_PHASE_PACE 加快
//   彈幕：兩招之間（走路、等下一招、收招站著）一直放自己的彈幕（config.barrage），只打主角、飛過大軍，所以不會跟大招疊在一起把大軍打光
export const BOSS_FIGHT = {
    phases: [2 / 3, 1 / 3], transitionTime: 1.6, roarRadius: 170, roarPush: 70, adds: [6, 10], phaseBuff: 1.15,
    introTime: 2.6, introSlowmo: 0.2,
};
const BOSS_PHASE_NAMES = ['', '第二階段', '最終階段'];
// 出招節奏：一次只出一招，每招都是「前搖（身上發光、地上畫預警）→ 出招 → 收招」，收招時站著不動，是反擊的空檔。
// 好幾招同時壓上來的話，看得到預警也閃不掉（各招各自計時時死靈法師的大軍在第 10 波首領被一口氣打光）
// 落地後第一招前先給幾秒看清楚牠；開場各招冷卻先走掉一部分，不會一落地就全部一起好
const BOSS_FIRST_MOVE_DELAY = 1.5;
const BOSS_FIRST_CD = 0.5;
// 打主角的比例照第幾隻首領打折：第一隻首領要讓第一次碰到的人學得會躲
const BOSS_TIER_HIT = [0.7, 0.85, 1];
// 血量照第幾隻首領排（× 自己的基礎血量 × 那一段怪海的倍率 monsterScale）。
// 訂在「打單體最慢的流派專心走，也來得及在平台塌光前打完，還有餘裕」（docs/core-design.md 第 8 條）；火力強的幾秒打完，是搭配的回報。
// 倍率不能跟著怪海一路往上乘：靠身邊怪多才強的流派（刀舞、血魔法）、兵會被範圍招掃掉的流派（眼魔、弩兵），
// 對單獨一隻首領的火力從第 2 大波起幾乎不長，乘太多它們就是打到塌光掉下去，變成考火力。
// 第一隻拿來學怎麼打；最終首領自己的基礎血量是別隻的兩倍多、旁邊還有怪海，倍率不用比第 4 隻高
const BOSS_TIER_HP = [0.6, 2.4, 3.0, 3.6, 3.4];
// 換階段叫出來的小怪也照第幾隻首領打折：第一隻叫滿的話，局外不點的主角攻擊全打在小怪身上（首領血量砍半也一樣倒在第三階段，
// 每階段一半以上的時間首領一滴血都沒掉）
const BOSS_TIER_ADDS = [0.5, 1];
const BOSS_AIM_LEN = 150;            // 彈幕前搖時畫出來的彈道線多長
// 首領打主角的每一下都要先看得到（docs/core-design.md：專心的人可以無傷）：
//   普攻：不是走到身邊就扣血，而是在目標腳下畫一個預警圈、照 telegraph() 的時間落下。貼身打的職業看到圈就退一步
//   彈幕：發射前 BARRAGE_TELL 秒先把彈道畫出來、方向鎖定。貼著首領時子彈一出手就到，沒有這段的話反應不來
const BOSS_SWIPE = { radius: 44, hp: 0.08 };
const BARRAGE_TELL = 0.55;
const BOSS_FINAL_PHASE = 3;
// 第 1、2、3 階段的節奏倍率：招式冷卻、兩招之間的空檔、彈幕間隔都除以它
// 量過：1.3、1.6 加上彈幕，第 30 波首領打掉主角六成血（原本不到三成），波與波之間又不回血，之後幾波就被刺客收掉。
// 彈幕要的是「一直有東西要閃」，所以單發扣得少、數量多（config.barrage 的 hp）
const BOSS_PHASE_PACE = [1, 1.2, 1.4];
// 同一種首領每局可能排在第 1～4 大波的任何一波（見 getBossClass）：排得越後面出招越快
const BOSS_TIER_PACE = [0.85, 0.95, 1.05, 1.15];
// 這一招第幾階段才會用：config 寫 phase: n，或舊寫法 phase2: true
function moveMinPhase(M) { return M.phase || (M.phase2 ? 2 : 1); }
export function bossTierOf(wave) { return Math.max(1, Math.floor(wave / CONFIG.wave.bossEvery)); }
// 彈幕每多一階段，彈速再快這麼多
const BARRAGE_SPEED_PER_PHASE = 0.12;
// 首領不吃控制：暈（含定身、石化、熊抱）、擊退都沒用，頭上跳「免疫」（同一隻每 IMMUNE_FX_GAP 秒最多跳一次，不然一群兵每一下都跳）。
// 規則收在首領身上，卡片不寫「首領改成多挨傷害」這種另一套：一張祝福一個效果（docs/balance.md 第七節）
const IMMUNE_FX_GAP = 1.5, IMMUNE_COLOR = '#CFD8DC';
export class BossMonster extends Monster {
    get isBoss() { return true; }
    constructor(x, y, waveNumber, config) {
        super(x, y, config, waveNumber, false);
        this.tier = bossTierOf(waveNumber);
        this.maxHealth = this.currentHealth = Math.round(this.maxHealth * BOSS_TIER_HP[Math.min(this.tier, BOSS_TIER_HP.length) - 1]);
        this.fightT = 0;
        this.attack *= 1 + BOSS_ATK_PER_TIER * this.tier;
        this.spawnedAt = worldTime;
        this.phase = 1;
        this.transT = 0;
        this.introPending = true;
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
    stun() { this.showImmune(); return false; }
    taunt() { this.showImmune(); return false; }
    get knockVel() { return null; }
    set knockVel(v) { if (v) this.showImmune(); }
    showImmune() {
        if (worldTime < (this.immuneFxUntil || 0)) return;
        this.immuneFxUntil = worldTime + IMMUNE_FX_GAP;
        spawnFloatText(this.pos.x, this.pos.y - this.radius - 14, '免疫', IMMUNE_COLOR, 13, 0.8);
    }
    // 第二階段起多出新招；每一階段節奏都更快（換階段本身另外加攻擊與移速，見 nextPhase）
    get enraged() { return this.phase >= 2; }
    get pace() { return BOSS_PHASE_PACE[Math.min(this.phase, BOSS_PHASE_PACE.length) - 1] * BOSS_TIER_PACE[Math.min(this.tier, BOSS_TIER_PACE.length) - 1]; }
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
    // 換階段時，手上那一招直接中斷（已經畫出來的預警照樣落下）
    cancelAct() {
        this.act = null;
        this.recover = 0;
        this.lift = 0;
        this.fade = 1;
        this.drawScale = 1;
        this.airborne = false;
    }
    newCast() { return { hit: new Set(), wasIn: false, left: 0 }; }
    // 每格在 update 之前呼叫：回傳 true 時這格不動（登場、換階段中）
    bossTick(deltaTime) {
        if (this.introPending) {
            this.introPending = false;
            startBossIntro(this);
        }
        if (gameState.bossIntro && gameState.bossIntro.boss === this) { this.tickFlash(deltaTime); return true; }
        this.fightT += deltaTime;
        if (this.transT > 0) {
            this.transT -= deltaTime;
            this.tickFlash(deltaTime);
            return true;
        }
        return false;
    }
    get invulnerable() { return this.airborne || this.transT > 0 || !!(gameState.bossIntro && gameState.bossIntro.boss === this); }
    takeDamage(amount) {
        if (!this.isAlive || this.invulnerable) return;

        // 一次只能打掉一階：打到門檻就停住、換階段
        const floor = this.phase <= BOSS_FIGHT.phases.length ? this.maxHealth * BOSS_FIGHT.phases[this.phase - 1] : 0;
        if (floor > 0 && this.currentHealth - this.dealtDamage(amount) <= floor) {
            this.currentHealth = Math.round(floor);
            this.hitFlash = CONFIG.visuals.hitFlashDuration;
            this.nextPhase();
            return;
        }
        super.takeDamage(amount);
    }

    nextPhase() {
        this.phase++;
        this.transT = BOSS_FIGHT.transitionTime;
        this.cancelAct();
        // 換完階段馬上出招：新招在這一階才解鎖，讓玩家一進新階段就看到
        this.gap = 0;
        for (const id in this.cd) if (moveMinPhase(this.config.moves[id]) === this.phase) this.cd[id] = 0;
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
        const n = Math.round(BOSS_FIGHT.adds[Math.min(this.phase - 2, BOSS_FIGHT.adds.length - 1)] * BOSS_TIER_ADDS[Math.min(this.tier, BOSS_TIER_ADDS.length) - 1]);
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2, r = this.radius * 2 + 20;
            const Cls = i % 3 === 2 ? FastMeleeMonster : BasicMeleeMonster;
            gameState.monsters.push(new Cls(this.pos.x + Math.cos(a) * r, this.pos.y + Math.sin(a) * r, this.waveNumber, false));
        }
        spawnParticles(this.pos.x, this.pos.y, '#E1BEE7', 40, 200, 0.8, 4);
        const name = BOSS_PHASE_NAMES[this.phase - 1] || '';
        showBanner({ text: name, sub: `${this.config.name}變強了`, color: this.phase >= BOSS_FINAL_PHASE ? '#FF8A80' : '#E1BEE7', life: CONFIG.wave.bannerDuration * 0.9, icon: 'bossPhase' });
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
            // 出招時還沒射的那幾輪彈幕作廢：彈道線留在那裡等招式打完才射，看的人不知道它還算不算數
            if (this.barrageTells) this.barrageTells.length = 0;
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
    // 普攻（Monster.update 走到攻擊距離內時呼叫）：畫預警圈，不直接扣血
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const dx = t.pos.x - this.pos.x, dy = t.pos.y - this.pos.y, d = Math.hypot(dx, dy) || 1, R = BOSS_SWIPE.radius;
        const reach = Math.min(d, this.radius + R * 0.6), delay = telegraph(R);
        addBossMark({
            shape: 'circle', x: this.pos.x + dx / d * reach, y: this.pos.y + dy / d * reach, r: R, delay,
            dmg: this.attack, hp: this.playerHit(BOSS_SWIPE.hp), source: this, color: this.auraColor, fx: 'ring', sfx: 'slam', shake: 4,
        }, this.newCast());
        this.lastMove = 'melee';
        this.attackCooldown = 1 / this.attackSpeed + delay;
    }
    // 兩招之間的彈幕（見 BOSS_FIGHT 上面的說明、config.barrage）
    tickBarrage(dt, player) {
        const B = this.config.barrage;
        if (!B) return;
        // 已經亮出彈道的那幾輪：時間到才真的射
        const tells = this.barrageTells ||= [];
        for (const v of tells) v.t -= dt;
        while (tells.length && tells[0].t <= 0) {
            const v = tells.shift();
            fireBossBolts(this, v.angles, v.shot);
            if (gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, BOLT_STYLES[B.style].body, 4, 60, 0.25, 2);
        }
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
        tells.push({ angles, t: BARRAGE_TELL, shot: { speed: B.speed * (1 + BARRAGE_SPEED_PER_PHASE * extra), range: B.range, hp: B.hp, style: B.style } });
    }
    // 冷卻好了、條件也符合的招裡隨機挑一招；能換就不連出同一招
    pickMove(player) {
        const ready = [];
        for (const id in this.moves) {
            const M = this.config.moves[id];
            if (this.cd[id] > 0 || this.phase < moveMinPhase(M) || !this.moves[id].when(player)) continue;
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
        if (a && a.aim && a.t < a.charge) drawAimLines(ctx, this.pos, this.radius, a.aim, BOSS_AIM_LEN, a.t / a.charge);
        if (this.barrageTells) for (const v of this.barrageTells) drawAimLines(ctx, this.pos, this.radius, v.angles, BOSS_AIM_LEN, 1 - v.t / BARRAGE_TELL);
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
        gameState.bossKills[BOSS_ID_OF.get(this.constructor)] = true;
        stats().bosses++;
        if (classDef().onBossKill) classDef().onBossKill(this);
        if (gameState.currentWave >= ACHV_BOSS_CHALLENGE_WAVE && worldTime - this.spawnedAt <= ACHV_BLITZ_SECONDS) gameState.run.flags.bossBlitz = true;
        spawnParticles(this.pos.x, this.pos.y, '#E1BEE7', 50, 220, 1.0, 4);
        addWorldFx({ kind: 'ring', x: this.pos.x, y: this.pos.y, r0: this.radius, r1: 220, life: 0.9, color: '#E1BEE7', width: 10 });
        spawnFloatText(this.pos.x, this.pos.y - 30, '首領擊破！', '#E1BEE7', 20, 1.6);
        // 重抽在首領戰收場、還原之後才加（src/arena.js 的 leaveDuel）：這裡加的會被還原蓋掉
        spawnFloatText(this.pos.x, this.pos.y + 14, `+${REROLLS_PER_BOSS}`, '#90CAF9', 17, 1.6, 'reroll');
        // 首領倒下時牠放出去還沒落下的預警一起消失：贏了就不該再被打
        gameState.bossMarks = gameState.bossMarks.filter(m => m.source !== this);
        addShake(14);
        Sfx.play('bossDie');
        endDuel('won');
    }
}
export const BOSS_SHADOW = 'rgba(0, 0, 0, 0.35)';
function angleTo(from, to) { return Math.atan2(to.y - from.y, to.x - from.x); }

// ---------- 首領的地面預警 ----------
// 紅色越填越滿、邊框越閃越快，滿了那一下打中範圍裡的召喚物與主角。放出去就不歸首領管：首領走開也照樣落下（看得到的預警都要算數）。
// shape 'circle'：x, y, r；'line'：從 (x, y) 往單位向量 (dx, dy) 延伸 len、半寬 w；'cone'：從 (x, y) 朝角度 a、半徑 range、半角 half；
// 'donut'：以 (x, y) 為圓心、r0 到 r 之間的環（r0 以內安全）。
// dmg 打召喚物；hp 打主角（主角最大生命的比例）。同一招（cast）的預警，同一個目標最多被打一次：
// 骨刺一串、火雨一片會重疊，各打各的話擠在一起的大軍會被同一招打好幾下。
// 落下時：fx 'spikes' 地面竄出骨刺、'ring' 震波、'beam' 光束殘影、'cone' 扇形火焰；fall 'meteor' 最後 fallTime 秒從天上掉下來；
// lob {sx, sy} 從那裡拋過來；after() 落下後再做的事（留毒池之類）
export const BOSS_MARK_FILL = 'rgba(229, 57, 53, ';
export const BOSS_MARK_EDGE = 'rgba(255, 82, 82, 0.9)';
// 敵方飛彈射出前的彈道線（首領的彈幕、血瞳的血彈）：從射手身體邊緣 r 往每個角度畫一條紅色虛線到 len，k 從 0 到 1 越接近發射越亮
export function drawAimLines(c, from, r, angles, len, k) {
    c.save();
    c.setLineDash([8, 7]);
    c.lineCap = 'round';
    c.lineWidth = 3;
    c.strokeStyle = BOSS_MARK_EDGE;
    c.globalAlpha = 0.25 + 0.6 * k;
    c.beginPath();
    for (const ang of angles) {
        c.moveTo(from.x + Math.cos(ang) * r, from.y + Math.sin(ang) * r);
        c.lineTo(from.x + Math.cos(ang) * len, from.y + Math.sin(ang) * len);
    }
    c.stroke();
    c.restore();
}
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
// 站在 pos 的我方兵要走到哪裡才出得了危險：首領還沒炸的預警（打兵的才算）、地上的毒池與詛咒地面；都不在裡面回 null。
// 毒池也要躲：只躲預警的話，亡靈王丟在主角腳下的詛咒地面一局燒死弩手 16～27 隻（圍在主角身邊的陣型一直站在裡面）
export function dangerExit(pos, margin) {
    for (const m of gameState.bossMarks) {
        if (m.delay <= 0 || !(m.dmg > 0) || !bossMarkHits(m, pos)) continue;
        if (m.shape === 'line') {
            const side = (pos.x - m.x) * -m.dy + (pos.y - m.y) * m.dx >= 0 ? 1 : -1, off = m.w + margin;
            return { x: pos.x - m.dy * side * off, y: pos.y + m.dx * side * off };
        }
        const dx = pos.x - m.x, dy = pos.y - m.y, d = Math.hypot(dx, dy) || 1;
        // 環：離哪一邊近就往哪一邊出去（往圓心躲進安全圈，或往外走出去）
        const r = m.shape === 'donut' && d - m.r0 < m.r - d ? Math.max(0, m.r0 - margin) : (m.shape === 'cone' ? m.range : m.r) + margin;
        return { x: m.x + dx / d * r, y: m.y + dy / d * r };
    }
    // 地上的毒池、詛咒地面（還在飛的看落點預警）：從圓心往外走出去
    for (const h of gameState.hazards) {
        const dx = pos.x - h.x, dy = pos.y - h.y, dSq = dx * dx + dy * dy;
        if (dSq > h.r * h.r) continue;
        const d = Math.sqrt(dSq) || 1, r = h.r + margin;
        return { x: h.x + dx / d * r, y: h.y + dy / d * r };
    }
    return null;
}
export function bossMarkHits(m, pos) {
    if (m.shape === 'circle') return distanceSq(m, pos) <= m.r * m.r;
    if (m.shape === 'donut') { const dSq = distanceSq(m, pos); return dSq <= m.r * m.r && dSq >= m.r0 * m.r0; }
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
    if (m.shape === 'circle' || m.shape === 'donut') return { c: m, r: m.r };
    if (m.shape === 'cone') return { c: m, r: m.range };
    return { c: { x: m.x + m.dx * m.len / 2, y: m.y + m.dy * m.len / 2 }, r: m.len / 2 + m.w };
}
function fireBossMark(m) {
    const cast = m.cast, { c, r } = bossMarkReach(m);
    summonGrid.forEachInRadius(c, r, s => {
        if (s.isAlive && !cast.hit.has(s) && bossMarkHits(m, s.pos)) { cast.hit.add(s); s.takeDamage(m.dmg * BOSS_SUMMON_HIT); }
    });
    const p = gameState.player;
    if (p && p.isAlive && !cast.hit.has(p) && bossMarkHits(m, p.pos)) { cast.hit.add(p); p.takeDamage(heroHit(m.hp), m.source); }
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
        // 刀砍出來的扇形（死亡騎士）：再補一道弧形刀光
        if (m.fx === 'slash') addWorldFx({ kind: 'slash', x: m.x, y: m.y, r: m.range * 0.8, a: m.a, arc: m.half * 2, life: 0.3, color, width: 14 });
    } else if (m.shape === 'donut') {
        const mid = (m.r0 + m.r) / 2;
        // 劍圍：一整圈刀光；獻祭：整環竄火
        if (m.fx === 'slash') addWorldFx({ kind: 'slash', x: m.x, y: m.y, r: mid, a: Math.random() * Math.PI * 2, arc: Math.PI * 2, life: 0.45, color, width: m.r - m.r0 });
        if (m.fx === 'hellfire') addWorldFx({ kind: 'hellring', x: m.x, y: m.y, r0: m.r0, r: m.r, life: 0.7, seed: Math.random() * 10 });
        addWorldFx({ kind: 'ring', x: m.x, y: m.y, r0: m.r0, r1: m.r, life: 0.4, color, width: 6 });
        for (let i = 0; i < 28; i++) { const a = Math.random() * Math.PI * 2, rr = m.r0 + Math.random() * (m.r - m.r0); spawnParticles(m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, color, 1, 60, 0.5, 3); }
    } else {
        const effect = getVisualEffectFromPool(ExplosionEffect);
        if (effect) { effect.init(m, m.r); gameState.visualEffects.push(effect); }
        spawnParticles(m.x, m.y, color, 12, 130, 0.5, 3);
        if (m.fx === 'ring' || m.fx === 'both') addWorldFx({ kind: 'ring', x: m.x, y: m.y, r0: m.r * 0.6, r1: m.r * 1.6, life: 0.45, color, width: 7 });
        if (m.fx === 'spikes' || m.fx === 'both') addWorldFx({ kind: 'spikes', x: m.x, y: m.y, r: m.r, life: 0.5, seed: Math.random() * 10 });
        if (m.fx === 'hellfire') addWorldFx({ kind: 'hellfire', x: m.x, y: m.y, r: m.r, life: 0.8, seed: Math.random() * 10 });
        if (m.fx === 'frost') addWorldFx({ kind: 'frost', x: m.x, y: m.y, r: m.r, life: 0.9, seed: Math.random() * 10 });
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
        drawDangerMark(m, k, m.delay);
        // 從天上掉下來的火球／拋過來的骨塊：影子在落點越來越大
        if (m.fall && m.delay < m.fallTime) drawFallingThing(m, 1 - m.delay / m.fallTime);
        if (m.lob) drawLobbedBone(m, k);
    }
}
// 地上的危險預警（紅圈、紅線、扇形）：首領的招式、赤鷲的突進、石像鬼的俯衝共用同一種畫法，玩家只要認一種「紅的會打人」。
// k：預警走了幾成（0～1）；left：還剩幾秒（最後 BOSS_MARK_HOT_TIME 秒邊線變亮）
export function drawDangerMark(m, k, left) {
    const hot = left < BOSS_MARK_HOT_TIME;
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
    } else if (m.shape === 'donut') {
        // 環：從內緣往外填滿；內圈（安全的那一塊）留空，內外各一道邊
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r0 + (m.r - m.r0) * k, 0, Math.PI * 2); ctx.arc(m.x, m.y, m.r0, 0, Math.PI * 2, true); ctx.fill();
        ctx.globalAlpha = blink;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r0, 0, Math.PI * 2); ctx.stroke();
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
    constructor(x, y, waveNumber, config = CONFIG.boss) { super(x, y, waveNumber, config); }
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
    constructor(x, y, waveNumber, config = CONFIG.plagueBoss) { super(x, y, waveNumber, config); }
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
    constructor(x, y, waveNumber, config = CONFIG.hunterBoss) { super(x, y, waveNumber, config); }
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
    constructor(x, y, waveNumber, config = CONFIG.dragonBoss) { super(x, y, waveNumber, config); }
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

// 巴風特：施法型，站在遠處不普攻。三招都是「地上的圖形」，看懂圖形站對位置
const BAPHOMET_FIRE = '#FF5722';
const BAPHOMET_SIGIL = 'rgba(255, 138, 101, 0.85)';
export class BaphometBoss extends BossMonster {
    constructor(x, y, waveNumber, config = CONFIG.baphometBoss) { super(x, y, waveNumber, config); }
    get auraColor() { return BAPHOMET_FIRE; }
    buildMoves() {
        const M = this.config.moves;
        return {
            pentagram: { when: p => this.playerWithin(p, M.pentagram.reach), start: p => this.actPentagram(p, M.pentagram) },
            wheel: { when: p => this.playerWithin(p, M.wheel.reach), start: p => this.actWheel(p, M.wheel) },
            sacrifice: { when: p => p.isAlive, start: p => this.actSacrifice(p, M.sacrifice) },
        };
    }
    attackTarget() { this.attackCooldown = 1.0 / this.attackSpeed; }
    // 五芒星：外面先畫一個法陣圓，五道線（每個頂點連到隔一個的頂點）一道接一道燒起來
    actPentagram(p, M) {
        const cast = this.newCast(), cx = p.pos.x, cy = p.pos.y, a0 = -Math.PI / 2 + (Math.random() - 0.5) * 0.6;
        const tip = (i) => ({ x: cx + Math.cos(a0 + i * Math.PI * 2 / 5) * M.size, y: cy + Math.sin(a0 + i * Math.PI * 2 / 5) * M.size });
        for (let i = 0; i < 5; i++) {
            const A = tip(i * 2), B = tip(i * 2 + 2), len = Math.hypot(B.x - A.x, B.y - A.y);
            addBossMark({ shape: 'line', x: A.x, y: A.y, dx: (B.x - A.x) / len, dy: (B.y - A.y) / len, len, w: M.width, delay: M.windup + i * M.stagger, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: BAPHOMET_FIRE, sfx: i === 0 ? 'nova' : null, shake: 4 }, cast);
        }
        const total = M.windup + 4 * M.stagger;
        this.faceTo(p.pos);
        return {
            dur: total, charge: M.windup, recover: M.recover,
            tick: (t) => { this.drawScale = 1 + 0.1 * Math.sin(Math.min(1, t / M.windup) * Math.PI); },
            // 法陣的外圈與五個頂點的小火：線還沒燒起來之前，先讓人看出這是一顆星
            drawUnder: (c, t) => {
                const k = Math.min(1, t / M.windup);
                c.save();
                c.strokeStyle = BAPHOMET_SIGIL; c.lineWidth = 3; c.globalAlpha = 0.35 + 0.5 * k;
                c.setLineDash([10, 7]); c.lineDashOffset = -t * 40;
                c.beginPath(); c.arc(cx, cy, M.size, 0, Math.PI * 2 * k); c.stroke();
                c.setLineDash([]);
                c.fillStyle = BAPHOMET_FIRE;
                for (let i = 0; i < 5; i++) { const T = tip(i), s = 5 + 3 * Math.sin(t * 12 + i); c.beginPath(); c.moveTo(T.x, T.y - s * 1.8); c.quadraticCurveTo(T.x + s, T.y - s * 0.3, T.x, T.y + s * 0.5); c.quadraticCurveTo(T.x - s, T.y - s * 0.3, T.x, T.y - s * 1.8); c.fill(); }
                c.restore();
            },
        };
    }
    // 獄火輪：一道道火線照順序掃一圈；半血後反方向、錯開半格再掃一圈
    actWheel(p, M) {
        const base = angleTo(this.pos, p.pos) + Math.PI, step = Math.PI * 2 / M.spokes, dir = Math.random() < 0.5 ? 1 : -1;
        // 一圈算一招：同一個目標一圈最多被燒一次
        const sweep = (from, d, t0) => {
            const cast = this.newCast();
            for (let i = 0; i < M.spokes; i++) {
                const a = from + d * i * step, dx = Math.cos(a), dy = Math.sin(a);
                addBossMark({ shape: 'line', x: this.pos.x + dx * this.radius, y: this.pos.y + dy * this.radius, dx, dy, len: M.length, w: M.width, delay: t0 + i * M.every, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: BAPHOMET_FIRE, sfx: i % 4 === 0 ? 'beam' : null, shake: 2 }, cast);
            }
        };
        const round = M.spokes * M.every;
        sweep(base, dir, M.windup);
        if (this.enraged) sweep(base + step / 2, -dir, M.windup + round + M.again);
        const total = M.windup + round + (this.enraged ? M.again + round : 0);
        return { dur: total, charge: M.windup, recover: M.recover, tick: (t) => { this.drawScale = 1 + 0.06 * Math.sin(t * 9); } };
    }
    // 獻祭：主角腳下三環，由外往內一環一環燒
    actSacrifice(p, M) {
        const cx = p.pos.x, cy = p.pos.y, R = M.radii;
        R.forEach((r, i) => addBossMark({
            shape: i === R.length - 1 ? 'circle' : 'donut', x: cx, y: cy, r, r0: R[i + 1] || 0, delay: M.windup + i * M.beat,
            dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: BAPHOMET_FIRE, fx: 'hellfire', sfx: 'nova', shake: 6,
        }, this.newCast()));
        const total = M.windup + (R.length - 1) * M.beat;
        return { dur: total, charge: M.windup, recover: M.recover, tick: (t) => { this.lift = Math.sin(Math.min(1, t / total) * Math.PI) * 14; } };
    }
}

// 死亡騎士：近身型，一刀一刀有拍子
const KNIGHT_FROST = '#82B1FF';
export class DeathKnightBoss extends BossMonster {
    constructor(x, y, waveNumber, config = CONFIG.deathKnightBoss) { super(x, y, waveNumber, config); }
    get auraColor() { return KNIGHT_FROST; }
    buildMoves() {
        const M = this.config.moves;
        return {
            combo: { when: () => this.targetWithin(M.combo.reach), start: () => this.actCombo(this.target, M.combo) },
            whirl: { when: p => this.playerWithin(p, M.whirl.reach), start: () => this.actWhirl(M.whirl) },
            charge: { when: p => this.playerBeyond(p, M.charge.minRange) && this.playerWithin(p, M.charge.reach), start: p => this.actCharge(p, M.charge) },
            graves: { when: p => p.isAlive, start: () => this.actGraves(M.graves) },
        };
    }
    // 三連斬：左一刀、右一刀、直劈。三下各算各的（同一個目標可以連中三刀，所以每一刀都要閃）
    actCombo(target, M) {
        const a = angleTo(this.pos, target.pos), dx = Math.cos(a), dy = Math.sin(a);
        const common = { dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: KNIGHT_FROST, fx: 'slash', sfx: 'dash', shake: 5 };
        this.faceTo(target.pos);
        [-1, 1].forEach((side, i) => addBossMark({ ...common, shape: 'cone', x: this.pos.x, y: this.pos.y, a: a + side * M.offset, range: M.range, half: M.angle / 2, delay: M.windup + i * M.beat }, this.newCast()));
        addBossMark({ ...common, shape: 'line', x: this.pos.x + dx * this.radius, y: this.pos.y + dy * this.radius, dx, dy, len: M.length, w: M.width, delay: M.windup + 2 * M.beat, shake: 8 }, this.newCast());
        const total = M.windup + 2 * M.beat;
        // 每一刀前身體往那一側扭一下
        return { dur: total, charge: M.windup, recover: M.recover, tick: (t) => { this.drawScale = 1 + 0.08 * Math.abs(Math.sin(Math.max(0, t - M.windup + M.beat) / M.beat * Math.PI)); } };
    }
    // 劍圍：外面一大圈都砍得到，貼在他身邊才安全
    actWhirl(M) {
        addBossMark({ shape: 'donut', x: this.pos.x, y: this.pos.y, r: M.radius, r0: M.safe, delay: M.windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: KNIGHT_FROST, fx: 'slash', sfx: 'slam', shake: 10 }, this.newCast());
        return { dur: M.windup, charge: M.windup, recover: M.recover, tick: (t) => { this.lift = Math.sin(Math.min(1, t / M.windup) * Math.PI) * 8; } };
    }
    // 死亡衝鋒：沿紅線衝過去，停下時劍插進地裡凍出一圈
    actCharge(p, M) {
        const dir = normalizeVector({ x: p.pos.x - this.pos.x, y: p.pos.y - this.pos.y });
        const from = { x: this.pos.x, y: this.pos.y }, end = { x: from.x + dir.x * M.length, y: from.y + dir.y * M.length };
        this.updateFacingDirection(dir.x);
        addBossMark({ shape: 'line', x: from.x, y: from.y, dx: dir.x, dy: dir.y, len: M.length, w: M.width, delay: M.windup, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: KNIGHT_FROST, sfx: 'dash', shake: 7 }, this.newCast());
        addBossMark({ shape: 'circle', x: end.x, y: end.y, r: M.burst, delay: M.windup + M.travel + M.burstDelay, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: KNIGHT_FROST, fx: 'frost', sfx: 'slam', shake: 8 }, this.newCast());
        return {
            dur: M.windup + M.travel + M.burstDelay, charge: M.windup, recover: M.recover,
            tick: (t) => {
                if (t < M.windup) return;
                const k = Math.min(1, (t - M.windup) / M.travel);
                this.pos.x = from.x + dir.x * M.length * k;
                this.pos.y = from.y + dir.y * M.length * k;
                if (k < 1 && gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, KNIGHT_FROST, 3, 40, 0.35, 3);
            },
        };
    }
    // 霜墓：一座接一座，每一座都落在主角當下站的位置
    actGraves(M) {
        const cast = this.newCast();
        let placed = 0;
        const total = M.windup + (M.count - 1) * M.every;
        return {
            dur: total, charge: M.windup, recover: M.recover,
            tick: (t) => {
                const p = gameState.player;
                this.drawScale = 1 + 0.06 * Math.sin(t * 10);
                while (placed < M.count && t >= placed * M.every) {
                    if (p && p.isAlive) addBossMark({ shape: 'circle', x: p.pos.x, y: p.pos.y, r: M.radius, delay: M.fuse, dmg: this.attack * M.dmg, hp: this.playerHit(M.hp), source: this, color: KNIGHT_FROST, fx: 'frost', sfx: placed === 0 ? 'nova' : null, shake: 3 }, cast);
                    placed++;
                }
            },
        };
    }
}

// 最終首領：施法型，站在遠處不普攻。前四隻首領的招牌招各借一招（docs/core-design.md）：第二階段多出地裂、毒雨，最終階段再多影襲、流星
// 借來的招數值照原本那隻（LICH_BORROWED 的 from），函式直接掛到亡靈王身上（見類別後面那段），畫法也一樣：玩家前面學過怎麼躲，這裡一起考
const LICH_GLOW = '#E040FB';
const LICH_BORROWED = {
    fissure: { from: () => CONFIG.boss.moves.fissure, phase: 2 },
    rain: { from: () => CONFIG.plagueBoss.moves.rain, phase: 2 },
    cross: { from: () => CONFIG.hunterBoss.moves.cross, phase: 3 },
    meteors: { from: () => CONFIG.dragonBoss.moves.meteors, phase: 3 },
};
let lichConfigMemo = null;
function lichConfig() {
    if (lichConfigMemo) return lichConfigMemo;
    const moves = { ...CONFIG.lichBoss.moves };
    for (const id in LICH_BORROWED) moves[id] = { ...LICH_BORROWED[id].from(), phase2: false, phase: LICH_BORROWED[id].phase };
    return (lichConfigMemo = { ...CONFIG.lichBoss, moves });
}
export class LichBoss extends BossMonster {
    constructor(x, y, waveNumber) { super(x, y, waveNumber, lichConfig()); }
    get auraColor() { return LICH_GLOW; }
    buildMoves() {
        const M = this.config.moves;
        return {
            fissure: { when: p => this.playerWithin(p, M.fissure.reach), start: p => this.actFissure(p, M.fissure) },
            rain: { when: p => p.isAlive, start: () => this.actRain(M.rain) },
            cross: { when: p => this.playerWithin(p, M.cross.reach), start: p => this.actCross(p, M.cross) },
            meteors: { when: p => p.isAlive, start: p => this.actMeteors(p, M.meteors) },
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
for (const [Cls, names] of [[ColossusBoss, ['actFissure', 'spikeLine']], [PlagueBoss, ['actRain', 'swell']], [HunterBoss, ['actCross']], [DragonBoss, ['actMeteors']]]) {
    for (const n of names) LichBoss.prototype[n] = Cls.prototype[n];
}
// 每套行為（BOSS_KINDS 的代號）的類別。這裡的鍵是寫死的字串，建置壓縮不會動到
const BOSS_CLASSES = { ColossusBoss, PlagueBoss, HunterBoss, DragonBoss, BaphometBoss, DeathKnightBoss, LichBoss };
// BOSS_CONFIG_BY_ID：首領代號 → 設定。外觀的設定不在 CONFIG 的第一層（接在那套行為後面），要找某隻首領的設定只能用代號
export const BOSS_CONFIG_OF = new Map(), BOSS_ID_OF = new Map(), BOSS_CONFIG_BY_ID = new Map();
// 前四大波輪替的首領：每套行為一格，裡面是用這套招式的每一隻（第一隻是原本那隻，其餘是外觀）
const BOSS_ROSTER = {};
for (const [id, key] of Object.entries(BOSS_KINDS)) {
    const Cls = BOSS_CLASSES[id];
    if (!Cls) throw new Error(`BOSS_KINDS 的 ${id} 在 bosses.js 沒有類別`);
    BOSS_CONFIG_OF.set(Cls, () => CONFIG[key]);
    BOSS_CONFIG_BY_ID.set(id, () => CONFIG[key]);
    BOSS_ID_OF.set(Cls, id);
    if (id !== FINAL_BOSS_ID) BOSS_ROSTER[id] = [Cls];
}
// 外觀（BOSS_SKINS）：每個外觀是那套行為的子類別，設定接在那套行為的設定後面、只蓋掉外觀欄位，
// 所以登場、血條、討伐紀錄這些「看類別」的地方都不用知道有外觀這回事
for (const [id, { base, ...look }] of Object.entries(BOSS_SKINS)) {
    let config = null;
    const getConfig = () => config || (config = Object.assign(Object.create(CONFIG[BOSS_KINDS[base]]), look));
    const Cls = class extends BOSS_CLASSES[base] { constructor(x, y, waveNumber) { super(x, y, waveNumber, getConfig()); } };
    BOSS_CONFIG_OF.set(Cls, getConfig);
    BOSS_CONFIG_BY_ID.set(id, getConfig);
    BOSS_ID_OF.set(Cls, id);
    BOSS_ROSTER[base].push(Cls);
}
const BOSS_LIST = Object.values(BOSS_ROSTER).flat();
// 前四大波的首領：每局把幾套行為洗一次順序、每套抽一隻外觀（gameState.bossOrder 存的是 BOSS_LIST 的索引，跟著存檔走），
// 所以一局裡不會連著遇到同一套招式。無盡模式照同一個順序接下去（等級隨波數提高）
function shuffled(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}
export function getBossClass(wave) {
    if (!gameState.bossOrder && devHooks.bossOrder) gameState.bossOrder = devHooks.bossOrder.map(id => BOSS_LIST.findIndex(Cls => BOSS_ID_OF.get(Cls) === id));
    if (!gameState.bossOrder) gameState.bossOrder = shuffled(Object.values(BOSS_ROSTER)).map(skins => BOSS_LIST.indexOf(skins[Math.floor(Math.random() * skins.length)]));
    return BOSS_LIST[gameState.bossOrder[(bossTierOf(wave) - 1) % gameState.bossOrder.length]];
}

export const BOSS_ROAR_COLORS = { fill: '206, 147, 216', stroke: '243, 229, 245' };
export function startBossIntro(boss) {
    gameState.bossIntro = { boss, t: 0, dur: BOSS_FIGHT.introTime };
    addShake(6);
    Sfx.play('bossIntro');
}
// 鏡頭帶到首領身上的比例：前 25% 推過去、中間停住、最後 25% 拉回來
export function bossIntroPan() {
    const I = gameState.bossIntro;
    if (!I) return 0;
    const k = I.t / I.dur;
    const ease = (x) => x * x * (3 - 2 * x);
    return k < 0.25 ? ease(k / 0.25) : k > 0.75 ? ease((1 - k) / 0.25) : 1;
}
export function drawBossIntro() {
    const I = gameState.bossIntro;
    if (!I) return;
    const k = I.t / I.dur;
    const inK = Math.min(1, I.t / 0.3), outK = Math.min(1, (I.dur - I.t) / 0.3), a = Math.min(inK, outK);
    const barH = view.cssH * 0.12 * a;
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, view.cssW, barH);
    ctx.fillRect(0, view.cssH - barH, view.cssW, barH);
    const boss = I.boss, final = boss instanceof LichBoss;
    const y = view.cssH * 0.68;
    const slide = (1 - Math.min(1, I.t / 0.45)) * 40;
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    drawOutlinedText(final ? '最終決戰' : `第 ${stageOf(gameState.currentWave)} 波首領`, view.cssW / 2, y - 34, 15, final ? '#FF8A65' : '#E1BEE7');
    drawOutlinedText(boss.config.name, view.cssW / 2 + slide, y, 34, '#FFF3E0');
    const w = Math.min(view.cssW * 0.6, 240) * Math.min(1, k * 3);
    ctx.fillStyle = final ? '#FF8A65' : '#CE93D8';
    ctx.fillRect(view.cssW / 2 - w / 2, y + 14, w, 3);
    ctx.restore();
}

export function getAliveBoss() {
    for (let i = 0; i < gameState.monsters.length; i++) {
        const m = gameState.monsters[i];
        if (m.isAlive && m instanceof BossMonster) return m;
    }
    return null;
}



