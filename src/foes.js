// 各種怪：首領波的登場流程、竊賊、刺客、吐酸、血瞳、石像鬼、吞魂者、墓碑與墓狼、史萊姆、蝙蝠、巫醫、盾衛、屍蟲、墓地祭司、被拉起來的骷髏
import { CONFIG, designWave } from './config.js';
import { gameState, meta, worldTime } from './state.js';
import { distanceSq, normalizeVector, randomInRange } from './util.js';
import { ctx, inView, view } from './view.js';
import { monsterGrid, summonCoarseGrid, summonGrid } from './spatial.js';
import { particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { appScreen } from './screens.js';
import { NovaEffect } from './skills.js';
import { BOSS_CONFIG_OF, BOSS_MARK_EDGE, BOSS_MARK_FILL, BOSS_SHADOW, COLOSSUS_DUST, drawDangerMark } from './bosses.js';
import { POISON_LIGHT } from './hazards.js';
import { BasicMeleeMonster, Monster, SHIELD_WALL_FILL, SHIELD_WALL_RADIUS, SHIELD_WALL_STROKE, THIEF_JACKPOT_COLOR, drawDazeStars, monsterLook, monsterWalkCap } from './monsters.js';
import { BOLT_SPRITE_PX_PER_UNIT, BOLT_STYLES, BOLT_TAIL_LEN, SoulOrb, dropSouls, getWaveStatMultiplier } from './projectiles.js';
import { SummonUnit, heroPenaltyScale, warnHero } from './units.js';
import { onSummonDeath } from './corpse.js';
import { BOLT_DIRECTIONS, getBoltDirSprite } from './necro-skills.js';
import { addWorldFx } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { classDef, getVisualEffectFromPool, images } from './classes.js';
import { xpToNext } from './blessings.js';
import { classMeta } from './meta.js';
import { DeathFadeEffect, SlashEffect, TimedEffect } from './effects.js';
import { TEXT_OUTLINE, addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';

// ---------- 首領登場：首領波先清小怪，場上清光才登場 ----------
// 小怪和首領一起出的話，首領的預警淹在怪堆裡，玩家沒辦法專心看牠出招。
// 清光後：畫面四周轉暗、地上大紅圈倒數，最後從天而降，落地震波把身邊的人推開（不傷人）
const BOSS_ENTRANCE_TIME = 2.4;
const BOSS_DROP_TIME = 0.55;          // 最後這段看得到牠從天上掉下來
const BOSS_ENTRANCE_DIST = 220;       // 落點離主角多遠
const BOSS_LAND_RADIUS = 130;
const BOSS_DROP_HEIGHT = 420;
const BOSS_ENTRANCE_DARK = 0.85;      // 畫面四周最暗到多暗
const BOSS_LAND_FADE = 0.8;           // 落地後暗角花多久退掉
export function bossDisplayName(Cls) { return BOSS_CONFIG_OF.get(Cls)().name; }
export function updateBossEntrance(deltaTime) {
    if (gameState.betweenWaves) return;
    if (gameState.bossLandFade > 0) gameState.bossLandFade -= deltaTime;
    const e = gameState.bossEntrance;
    if (!e) {
        const p = gameState.player;
        if (!gameState.pendingBoss || gameState.spawnQueue.length || !p) return;
        for (const m of gameState.monsters) if (m.isAlive) return;
        const a = Math.random() * Math.PI * 2;
        const Cls = gameState.pendingBoss;
        gameState.pendingBoss = null;
        gameState.bossEntrance = { Cls, x: p.pos.x + Math.cos(a) * BOSS_ENTRANCE_DIST, y: p.pos.y + Math.sin(a) * BOSS_ENTRANCE_DIST, t: 0 };
        // 名字等落地後的登場演出再報（startBossIntro），這裡只用畫面轉暗、地上紅圈倒數
        gameState.banner = null;
        Sfx.play('boss');
        return;
    }
    e.t += deltaTime;
    if (e.t < BOSS_ENTRANCE_TIME) return;
    gameState.bossEntrance = null;
    landBoss(e);
}
function landBoss(e) {
    const b = new e.Cls(e.x, e.y, gameState.currentWave);
    gameState.monsters.push(b);
    // 怨氣沸騰從首領落地才開始算：前面清小怪的時間不算進首領戰
    gameState.overtimeFrom = worldTime;
    const push = (u) => {
        const dx = u.pos.x - e.x, dy = u.pos.y - e.y, d = Math.hypot(dx, dy) || 1;
        if (d < BOSS_LAND_RADIUS) { u.pos.x = e.x + dx / d * BOSS_LAND_RADIUS; u.pos.y = e.y + dy / d * BOSS_LAND_RADIUS; }
    };
    for (const s of gameState.summons) if (s.isAlive) push(s);
    if (gameState.player) push(gameState.player);
    addWorldFx({ kind: 'ring', x: e.x, y: e.y, r0: 20, r1: BOSS_LAND_RADIUS * 1.8, life: 0.7, color: b.auraColor, width: 12 });
    addWorldFx({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: BOSS_LAND_RADIUS, life: 0.5, color: '#FFFFFF', width: 6 });
    spawnParticles(e.x, e.y, COLOSSUS_DUST, 40, 220, 0.8, 4);
    gameState.bossLandFade = BOSS_LAND_FADE;
    addShake(16);
    Sfx.play('slam');
}
// 落點：大紅圈、轉動的符文圈；最後一段首領從天上掉下來，影子越來越大
export function drawBossEntrance() {
    const e = gameState.bossEntrance;
    if (!e) return;
    const k = e.t / BOSS_ENTRANCE_TIME, R = BOSS_LAND_RADIUS;
    ctx.save();
    ctx.fillStyle = `${BOSS_MARK_FILL}${(0.1 + 0.25 * k).toFixed(2)})`;
    ctx.beginPath(); ctx.arc(e.x, e.y, R * k, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(worldTime * (6 + 14 * k));
    ctx.strokeStyle = BOSS_MARK_EDGE;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(e.x, e.y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = -worldTime * 40;
    ctx.beginPath(); ctx.arc(e.x, e.y, R * 0.72, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    const left = BOSS_ENTRANCE_TIME - e.t;
    if (left > BOSS_DROP_TIME) return;
    const d = 1 - left / BOSS_DROP_TIME;
    const cfg = BOSS_CONFIG_OF.get(e.Cls)(), look = monsterLook(cfg), img = images[look.imageName];
    ctx.fillStyle = BOSS_SHADOW;
    ctx.beginPath(); ctx.ellipse(e.x, e.y + cfg.radius, cfg.radius * 1.8 * d, cfg.radius * 0.7 * d, 0, 0, Math.PI * 2); ctx.fill();
    if (!img) return;
    const w = cfg.radius * look.scale, h = img.naturalWidth ? w * img.naturalHeight / img.naturalWidth : w;
    ctx.drawImage(img, e.x - w / 2, e.y - h / 2 - (1 - d) * (1 - d) * BOSS_DROP_HEIGHT, w, h);
}
// 螢幕座標：等首領的那幾秒畫面四周轉暗、紅光跟著倒數脈動；落地後暗角退掉
export function drawBossEntranceOverlay() {
    if (appScreen !== 'playing') return;
    const W = view.cssW, H = view.cssH;
    const e = gameState.bossEntrance;
    if (e) {
        const k = Math.min(1, e.t / (BOSS_ENTRANCE_TIME * 0.5));
        drawEntranceVignette(W, H, BOSS_ENTRANCE_DARK * k * (0.8 + 0.2 * Math.sin(worldTime * 8)));
    }
    // 落地後暗角慢慢退掉。不閃白：畫面暗了好幾秒之後整片刷白，刺眼到看不清首領落在哪
    if (gameState.bossLandFade > 0) {
        const k = gameState.bossLandFade / BOSS_LAND_FADE;
        drawEntranceVignette(W, H, BOSS_ENTRANCE_DARK * k * k);
    }
}
function drawEntranceVignette(W, H, alpha) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.18, W / 2, H / 2, Math.max(W, H) * 0.6);
    g.addColorStop(0, 'rgba(20, 0, 5, 0)');
    g.addColorStop(0.5, 'rgba(30, 0, 8, 0.6)');
    g.addColorStop(1, 'rgba(40, 0, 10, 1)');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
}


const THIEF_VANISH_PUFF = 20;
// 金魂竊賊給多少經驗：目前升一級要的經驗的這個比例。三隻全抓也不到一級，大獎是金幣（CRYSTALS_PER_THIEF）
const THIEF_LEVEL_SHARE = 0.15;
// 被打中就踉蹌變慢一下：靠召喚物打的職業（亡靈法師、德魯伊）本人打不痛牠、牠又專躲召喚物，不這樣的話再會玩也抓不到（自動遊玩量的：全力追只抓到四成）。
// 摸到第一下之後大軍追得上，接下來看的是能不能在 lifetime 內把牠趕進大軍裡
const THIEF_STUMBLE = { slow: 0.5, time: 1, sparks: 4 };
export class ThiefMonster extends Monster {
    constructor(x, y, waveNumber) {
        super(x, y, CONFIG.thief, waveNumber, false);
        this.life = CONFIG.thief.lifetime;
        this.waveNumber = waveNumber;
    }
    soulValue() {
        return Math.max(this.config.soulDrop + this.config.soulPerWave * designWave(this.waveNumber), Math.round(xpToNext(gameState.heroLevel) * THIEF_LEVEL_SHARE));
    }
    takeDamage(amount) {
        super.takeDamage(amount);
        if (!this.isAlive) return;
        this.applySlow(THIEF_STUMBLE.slow, THIEF_STUMBLE.time);
        if (gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, THIEF_JACKPOT_COLOR, THIEF_STUMBLE.sparks, 120, 0.4, 2.5);
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        this.tickFlash(deltaTime);
        if (this.slowTimer > 0) { this.slowTimer -= deltaTime; if (this.slowTimer <= 0) { this.speedMultiplier = 1; this.slowTimer = 0; } }
        if (this.knockVel) {
            this.pos.x += this.knockVel.x * deltaTime; this.pos.y += this.knockVel.y * deltaTime;
            const f = Math.max(0, 1 - CONFIG.nova.knockbackFriction * deltaTime);
            this.knockVel.x *= f; this.knockVel.y *= f;
            if (Math.abs(this.knockVel.x) + Math.abs(this.knockVel.y) < 5) this.knockVel = null;
        }
        this.life -= deltaTime;
        const speed = this.baseMoveSpeed * this.speedMultiplier;
        let dir;
        const toPlayer = { x: player.pos.x - this.pos.x, y: player.pos.y - this.pos.y };
        const distToPlayer = Math.sqrt(toPlayer.x * toPlayer.x + toPlayer.y * toPlayer.y) || 1;
        if (this.life <= 0) {
            // 時間到就頭也不回地逃走，跑出畫面外夠遠就消失（不算擊殺、不掉靈魂）
            dir = { x: -toPlayer.x / distToPlayer, y: -toPlayer.y / distToPlayer };
            if (!inView(this.pos) && distToPlayer > Math.max(view.w, view.h)) { this.isAlive = false; return; }
            // 玩家一路跟著的話牠永遠在畫面裡、永遠消失不了，而波次要等牠消失才結束：逃一陣子就直接化成煙
            if (this.life <= -this.config.escapeTime) {
                this.isAlive = false;
                spawnParticles(this.pos.x, this.pos.y, this.config.color, THIEF_VANISH_PUFF, 90, 0.6, 3);
                return;
            }
        } else {
            // 只躲主角、不躲召喚物：把牠趕進自己的大軍（德魯伊是趕進守林地的野獸）就是抓牠的技巧。
            // 連召喚物都躲的話，大軍不跟著主角跑的德魯伊永遠碰不到牠（自動遊玩量的：怎麼追都只抓到七成）
            dir = normalizeVector({ x: -toPlayer.x, y: -toPlayer.y });
            // 地圖無限大，直線逃跑永遠追不到：離法師太遠就改成繞著法師兜圈子
            if (distToPlayer > this.config.leashRadius) {
                const tangent = { x: -toPlayer.y / distToPlayer, y: toPlayer.x / distToPlayer };
                const pull = Math.min(1, (distToPlayer - this.config.leashRadius) / this.config.leashRadius);
                dir = normalizeVector({
                    x: dir.x * (1 - pull) + (tangent.x + toPlayer.x / distToPlayer * 0.6) * pull,
                    y: dir.y * (1 - pull) + (tangent.y + toPlayer.y / distToPlayer * 0.6) * pull,
                });
            }
        }
        this.pos.x += dir.x * speed * deltaTime;
        this.pos.y += dir.y * speed * deltaTime;
        this.updateFacingDirection(dir.x);
    }
    attackTarget() { }
}

export class AssassinMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.assassin, waveNumber, isElite);
        this.blinkTimer = CONFIG.assassin.blinkCooldown * randomInRange(0.3, 0.8);
        this.windup = 0;
        this.mark = null;
        this.revealed = 0;
    }
    get stealthed() { return this.revealed <= 0; }
    findTarget(player) {
        this.target = player.isAlive ? player : null;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        const c = this.config;
        if (this.revealed > 0) this.revealed -= deltaTime;
        if (this.windup > 0) {
            this.tickFlash(deltaTime);
            this.windup -= deltaTime;
            if (this.windup <= 0) this.strike(player);
            return;
        }
        this.blinkTimer -= deltaTime;
        if (this.blinkTimer <= 0 && player.isAlive && distanceSq(this.pos, player.pos) < c.blinkRange * c.blinkRange) {
            this.windup = c.blinkWindup;
            this.mark = { x: player.pos.x, y: player.pos.y };
            // 蓄力時還隱身：現形的話大軍會在她出手前圍上去打死她，標記等於沒出現過。刺下去之後才現形（見 strike）
            warnHero();
            return;
        }
        super.update(deltaTime, player, summons);
    }
    attackTarget() { }
    strike(player) {
        const c = this.config;
        spawnParticles(this.pos.x, this.pos.y, '#7E57C2', 12, 80, 0.4, 3);
        this.pos.x = this.mark.x;
        this.pos.y = this.mark.y;
        spawnParticles(this.pos.x, this.pos.y, '#B39DDB', 16, 120, 0.4, 3);
        Sfx.play('dash');
        if (player.isAlive && distanceSq(player.pos, this.mark) <= c.strikeRadius * c.strikeRadius) {
            this.updateFacingDirection(player.pos.x - this.pos.x);
            const effect = getVisualEffectFromPool(SlashEffect);
            if (effect) { effect.init(this.pos, player.pos); gameState.visualEffects.push(effect); }
            player.takeDamage(player.maxHealth * c.strikeHpRatio * heroPenaltyScale(), this);
        } else {
            spawnFloatText(this.mark.x, this.mark.y - 20, '閃過', '#B3E5FC', 13);
        }
        this.mark = null;
        this.blinkTimer = c.blinkCooldown;
        this.revealed = c.revealTime;
    }
    // 標記另外畫在召喚物之上、法師之下：不然會被大軍蓋住，刺客本人在畫面外時也會漏畫
    drawMark(ctx) {
        {
            const c = this.config;
            const p = 1 - this.windup / c.blinkWindup;
            const r = c.strikeRadius;
            const { x, y } = this.mark;
            ctx.save();
            ctx.fillStyle = `rgba(229, 57, 53, ${(0.1 + 0.25 * p).toFixed(2)})`;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(255, 82, 82, 0.95)';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
            // 往內收的圈：收到判定圈時就是出手的瞬間
            ctx.globalAlpha = 0.8;
            ctx.beginPath(); ctx.arc(x, y, r * (2.2 - 1.2 * p), 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.moveTo(x - r * 0.45, y); ctx.lineTo(x + r * 0.45, y);
            ctx.moveTo(x, y - r * 0.45); ctx.lineTo(x, y + r * 0.45);
            ctx.stroke();
            ctx.restore();
        }
    }
    draw(ctx) {
        if (!this.isAlive) return;
        if (this.stealthed) ctx.globalAlpha = this.config.stealthAlpha;
        super.draw(ctx);
        ctx.globalAlpha = 1;
    }
}

export class SpitterMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.spitter, waveNumber, isElite);
        this.throwWindup = 0;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (this.throwWindup > 0) {
            // 丟之前先鼓起來、發綠光：看得出「這隻要丟東西了」
            this.tickFlash(deltaTime);
            this.throwWindup -= deltaTime;
            const k = 1 - this.throwWindup / this.config.throwWindup;
            this.drawScale = 1 + 0.25 * Math.sin(k * Math.PI);
            if (this.throwWindup <= 0) { this.drawScale = 1; this.throwGlob(); }
            return;
        }
        super.update(deltaTime, player, summons);
    }
    attackTarget() {
        if (!this.target || !this.target.isAlive) return;
        this.throwWindup = this.config.throwWindup;
        this.attackCooldown = 1.0 / this.attackSpeed;
    }
    throwGlob() {
        if (!this.target || !this.target.isAlive) return;
        const c = this.config;
        const spread = c.puddleRadius * 0.4;
        gameState.hazards.push({
            source: this, sx: this.pos.x, sy: this.pos.y - this.imageHeight * 0.2,
            x: this.target.pos.x + randomInRange(-spread, spread), y: this.target.pos.y + randomInRange(-spread, spread),
            r: c.puddleRadius * (this.isElite ? CONFIG.elite.sizeMult : 1),
            flight: c.lobTime, life: c.puddleLife, tick: 0, dmg: this.attack * c.puddleDamageMult,
        });
        spawnParticles(this.pos.x, this.pos.y - this.imageHeight * 0.2, POISON_LIGHT, 8, 60, 0.35, 3);
    }
    draw(ctx) {
        if (this.isAlive && this.throwWindup > 0) {
            const k = 1 - this.throwWindup / this.config.throwWindup;
            ctx.globalAlpha = 0.25 + 0.45 * k;
            const g = this.imageWidth * 1.6;
            if (poisonGlowSprite) ctx.drawImage(poisonGlowSprite, this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        super.draw(ctx);
    }
}

const BLOOD_EYE_GLOW = '#FF1744';
const BLOOD_EYE_GLOW_SCALE = 2.2;   // × 圖寬
export class BloodEyeMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.bloodEye, waveNumber, isElite);
        this.windup = 0;
        // 剛出場別馬上射，錯開同一批出生的
        this.attackCooldown = randomInRange(0.5, 1.5) / this.attackSpeed;
    }
    findTarget(player) {
        this.target = player.isAlive ? player : null;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (this.windup > 0) {
            this.tickFlash(deltaTime);
            this.windup -= deltaTime;
            const k = 1 - this.windup / this.config.windup;
            this.drawScale = 1 + 0.2 * Math.sin(k * Math.PI);
            if (this.windup <= 0) { this.drawScale = 1; this.fire(player); }
            return;
        }
        super.update(deltaTime, player, summons);
    }
    attackTarget() {
        this.windup = this.config.windup;
        this.attackCooldown = 1.0 / this.attackSpeed;
    }
    fire(player) {
        if (!player.isAlive) return;
        const dir = normalizeVector({ x: player.pos.x - this.pos.x, y: player.pos.y - this.pos.y });
        const c = this.config;
        gameState.enemyBolts.push({ pos: { x: this.pos.x, y: this.pos.y }, dir, travel: 0, source: this, speed: c.boltSpeed, range: c.boltRange, hpRatio: c.boltPlayerHpRatio, style: 'blood' });
        spawnParticles(this.pos.x, this.pos.y, BLOOD_EYE_GLOW, 6, 60, 0.3, 2.5);
        Sfx.play('enemyShot');
    }
    draw(ctx) {
        if (this.isAlive && this.windup > 0) {
            const k = 1 - this.windup / this.config.windup;
            const g = this.imageWidth * BLOOD_EYE_GLOW_SCALE;
            ctx.globalAlpha = 0.3 + 0.6 * k;
            ctx.drawImage(getGlowSprite(BLOOD_EYE_GLOW), this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        super.draw(ctx);
    }
}

const ENEMY_BOLT_RADIUS = 7;
const ENEMY_BOLT_HIT_SPARKS = 16;
const ENEMY_BOLT_DRAW_SCALE = 1.6;  // 比我方飛彈大一號：要躲的東西一眼就要看到

// 敵方飛彈（血瞳的血彈、首領的彈幕）：飛過大軍頭上、只打主角；速度、射程、傷害與顏色由射出的那一方帶進來
export function updateEnemyBolts(deltaTime) {
    const p = gameState.player;
    const cls = classDef();
    for (const b of gameState.enemyBolts) {
        const step = b.speed * deltaTime;
        b.pos.x += b.dir.x * step;
        b.pos.y += b.dir.y * step;
        b.travel += step;
        if (cls.blockBolt && cls.blockBolt(b)) {
            b.travel = Infinity;
            spawnParticles(b.pos.x, b.pos.y, '#CFD8DC', ENEMY_BOLT_HIT_SPARKS / 2, 90, 0.3, 3);
            continue;
        }
        if (p && p.isAlive) {
            const hit = p.radius + ENEMY_BOLT_RADIUS;
            if (distanceSq(b.pos, p.pos) <= hit * hit) {
                b.travel = Infinity;
                spawnParticles(b.pos.x, b.pos.y, BOLT_STYLES[b.style].body, ENEMY_BOLT_HIT_SPARKS, 110, 0.35, 3);
                p.takeDamage(p.maxHealth * b.hpRatio * heroPenaltyScale(), b.source);
            }
        }
    }
    gameState.enemyBolts = gameState.enemyBolts.filter(b => b.travel < b.range);
}

export function drawEnemyBolts() {
    const k = BOLT_SPRITE_PX_PER_UNIT;
    for (const b of gameState.enemyBolts) {
        if (!inView(b.pos)) continue;
        const idx = ((Math.round(Math.atan2(b.dir.y, b.dir.x) / (Math.PI * 2) * BOLT_DIRECTIONS) % BOLT_DIRECTIONS) + BOLT_DIRECTIONS) % BOLT_DIRECTIONS;
        const sp = getBoltDirSprite(b.style, idx);
        const w = sp.width / k * ENEMY_BOLT_DRAW_SCALE, h = sp.height / k * ENEMY_BOLT_DRAW_SCALE;
        const tail = BOLT_TAIL_LEN / 2 * ENEMY_BOLT_DRAW_SCALE;
        ctx.drawImage(sp, b.pos.x - b.dir.x * tail - w / 2, b.pos.y - b.dir.y * tail - h / 2, w, h);
    }
}

const GARGOYLE_SHADOW = 'rgba(0, 0, 0, 0.28)';
// 射程到這麼遠就算後排的遠程兵（近戰兵最長的是長槍兵 46）
const GARGOYLE_PREY_MIN_RANGE = 60;
// 俯衝：蓄力時身上的紅光；砸地的塵土、碎石顏色；砸地震動
const DIVE_GLOW = '#FF5252', DIVE_DUST = '#B0BEC5', DIVE_RUBBLE = '#78909C', DIVE_SHAKE = 4;
// 石像鬼：走路比主角慢，靠俯衝砸人。鎖定目標腳下畫紅圈（跟首領的紅圈同一種畫法）→ 飛高 → 最後一下砸進圈裡 → 卡在地上轉星星。
// 前搖照圈的半徑算（config 的 dive.windup），最慢的主角反應完也走得出圈外
export class GargoyleMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.gargoyle, waveNumber, isElite);
        this.flying = true;
        this.phase = Math.random() * Math.PI * 2;
        this.diveCd = this.config.dive.cd * randomInRange(0.4, 1);
        this.dive = null;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        const D = this.config.dive, s = this.dive;
        if (!s) {
            this.diveCd -= deltaTime;
            const t = this.target;
            if (this.diveCd <= 0 && t && t.isAlive && distanceSq(this.pos, t.pos) <= D.reach * D.reach) {
                this.dive = { state: 'windup', t: D.windup, sx: this.pos.x, sy: this.pos.y };
                this.mark = { shape: 'circle', x: t.pos.x, y: t.pos.y, r: D.radius };
                warnHero(this.mark, D.radius + player.radius);
                return;
            }
            super.update(deltaTime, player, summons);
            return;
        }
        this.tickStatus(deltaTime);
        s.t -= deltaTime;
        if (s.state === 'daze') {
            if (s.t > 0) return;
            this.dive = null;
            this.diveCd = D.cd / this.speedPressure();
            return;
        }
        // 最後 fall 秒從起飛點斜斜砸向圈中心
        if (s.t < D.fall) {
            const f = 1 - Math.max(0, s.t) / D.fall;
            this.pos.x = s.sx + (this.mark.x - s.sx) * f;
            this.pos.y = s.sy + (this.mark.y - s.sy) * f;
            this.updateFacingDirection(this.mark.x - s.sx);
        }
        if (s.t > 0) return;
        this.slam(player);
    }
    slam(player) {
        const D = this.config.dive, m = this.mark, rSq = D.radius * D.radius;
        summonGrid.forEachInRadius(m, D.radius, u => { if (u.isAlive && distanceSq(u.pos, m) <= rSq) u.takeDamage(this.attack * D.dmg); });
        if (player.isAlive && distanceSq(player.pos, m) <= rSq) player.takeDamage(player.maxHealth * D.hp * heroPenaltyScale(), this);
        addWorldFx({ kind: 'ring', x: m.x, y: m.y, r0: D.radius * 0.3, r1: D.radius * 1.3, life: 0.4, color: DIVE_DUST, width: 7 });
        spawnParticles(m.x, m.y, DIVE_DUST, 16, 120, 0.5, 3.5);
        spawnParticles(m.x, m.y, DIVE_RUBBLE, 8, 90, 0.6, 4);
        addShake(DIVE_SHAKE);
        Sfx.play('slam');
        this.mark = null;
        this.dive.state = 'daze';
        this.dive.t = D.recover;
    }
    // 飛多高：平常浮在半空上下晃；蓄力時往上升 rise，最後 fall 秒砸到地上；砸完卡在地上
    liftNow() {
        const c = this.config, D = c.dive, s = this.dive;
        const hover = c.hoverHeight + Math.sin(worldTime * c.hoverBobSpeed + this.phase) * c.hoverBob;
        if (!s) return hover;
        if (s.state === 'daze') return 0;
        const top = c.hoverHeight + D.rise;
        if (s.t < D.fall) return top * Math.max(0, s.t) / D.fall;
        const k = Math.min(1, (D.windup - s.t) / (D.windup - D.fall));
        return c.hoverHeight + D.rise * (1 - (1 - k) * (1 - k));
    }
    drawMark(ctx) {
        const D = this.config.dive;
        drawDangerMark(this.mark, 1 - this.dive.t / D.windup, this.dive.t);
    }
    // 先找附近的遠程兵（各職業都算：眼魔、弩手、精靈夥伴、射血彈的眷屬），沒有才照一般規則（主角或最近的召喚物）
    findTarget(player, summons) {
        const R = this.config.preySearchRadius;
        let best = null, bestSq = R * R;
        summonCoarseGrid.forEachInRadius(this.pos, R, s => {
            if (!s.isAlive || !(s.attackRange >= GARGOYLE_PREY_MIN_RANGE)) return;
            const d = distanceSq(this.pos, s.pos);
            if (d < bestSq) { bestSq = d; best = s; }
        });
        if (best) this.target = best;
        else super.findTarget(player, summons);
    }
    draw(ctx) {
        if (!this.isAlive) return;
        const c = this.config, s = this.dive, lift = this.liftNow();
        // 地上的影子留在原位、身體浮在上面：一眼看得出「在天上」。飛越高影子越小
        const shadow = Math.max(0.45, 1 - (lift - c.hoverHeight) / (c.dive.rise * 2));
        ctx.fillStyle = GARGOYLE_SHADOW;
        ctx.beginPath();
        ctx.ellipse(this.pos.x, this.pos.y + this.imageHeight * 0.35, this.radius * 1.1 * shadow, this.radius * 0.4 * shadow, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(0, -lift);
        if (s && s.state === 'windup') {
            // 蓄力：身上發紅光，越接近砸下越亮
            const k = 1 - s.t / c.dive.windup, g = this.imageWidth * (1.3 + 0.5 * k);
            ctx.globalAlpha = 0.3 + 0.6 * k;
            ctx.drawImage(getGlowSprite(DIVE_GLOW), this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        super.draw(ctx);
        ctx.restore();
        if (s && s.state === 'daze') drawDazeStars(ctx, this);
    }
}

export class SoulDevourerMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.soulDevourer, waveNumber, isElite);
        this.eaten = 0;
        this.birthHealth = this.maxHealth;
        this.baseRadius = this.radius;
    }
    // 附近地上有還沒被吸走的經驗就去吃，沒有才找人打；經驗球也有 pos / isAlive，直接當目標用
    findTarget(player, summons) {
        const R = this.config.orbSearchRadius;
        let best = null, bestSq = R * R;
        for (let i = 0; i < gameState.orbs.length; i++) {
            const o = gameState.orbs[i];
            if (!o.isAlive || o.attracted || o.inedible) continue;
            const d = distanceSq(this.pos, o.pos);
            if (d < bestSq) { bestSq = d; best = o; }
        }
        if (best) this.target = best;
        else super.findTarget(player, summons);
    }
    attackTarget() {
        const o = this.target;
        if (o instanceof SoulOrb) {
            if (o.isAlive && !o.attracted) this.eat(o);
            this.target = null;
            return;
        }
        super.attackTarget();
    }
    eat(o) {
        const c = this.config;
        o.isAlive = false;
        this.eaten += o.value;
        const gain = Math.max(0, Math.min(Math.round(this.birthHealth * c.hpPerSoul * o.value), Math.round(this.birthHealth * c.maxHpMult) - this.maxHealth));
        this.maxHealth += gain;
        this.currentHealth += gain;
        this.drawScale = 1 + Math.min(c.maxGrow, this.eaten * c.growPerSoul);
        this.radius = this.baseRadius * this.drawScale;
        spawnParticles(o.pos.x, o.pos.y, '#80DEEA', 6, 50, 0.35, 2.5);
        Sfx.play('bloat');
    }
    // 吃掉的經驗另外吐，不吃祝福加成，而且吐出來的別隻吞魂者不能吃：
    // 實測放任的話「死了吐 1.5 倍 → 隔壁那隻吃掉 → 死了再吐 1.5 倍」一路滾，一局多吐出好幾萬經驗
    die() {
        super.die();
        const refund = Math.floor(this.eaten * this.config.refundMult);
        if (refund <= 0) return;
        const from = gameState.orbs.length;
        dropSouls(this.pos.x, this.pos.y, refund);
        for (let i = from; i < gameState.orbs.length; i++) gameState.orbs[i].inedible = true;
    }
}

const TOMBSTONE_LIFE_RING = 'rgba(165, 214, 167, 0.85)';
const TOMBSTONE_FIRE = '#69F0AE';
export class TombstoneMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.tombstone, waveNumber, isElite);
        this.life = this.config.lifetime;
        this.spawnT = this.config.spawnInterval * 0.5;
        this.spawned = [];
        this.phase = Math.random() * Math.PI * 2;
    }
    soulValue() {
        return (this.config.soulDrop + this.config.soulPerWave * designWave(this.waveNumber)) * (this.isElite ? CONFIG.elite.soulMult : 1);
    }
    // 不會動、不攻擊：只冒怪、倒數
    update(deltaTime) {
        if (!this.isAlive) return;
        const c = this.config;
        this.tickFlash(deltaTime);
        this.life -= deltaTime;
        if (this.life <= 0) { this.crumble(); return; }
        this.spawnT -= deltaTime;
        if (this.spawnT > 0) return;
        this.spawnT = c.spawnInterval;
        this.spawned = this.spawned.filter(m => m.isAlive);
        const n = Math.min(c.spawnCount, c.maxSpawned - this.spawned.length);
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const m = new BasicMeleeMonster(this.pos.x + Math.cos(a) * 30, this.pos.y + Math.sin(a) * 30, this.waveNumber, false);
            m.noSouls = true;
            gameState.monsters.push(m);
            this.spawned.push(m);
            spawnParticles(m.pos.x, m.pos.y, TOMBSTONE_FIRE, 8, 60, 0.4, 2.5);
        }
        if (n > 0 && inView(this.pos)) Sfx.play('spawn');
    }
    // 被打倒：招魂反轉（牠招的狼全部被鎖鏈拖倒、化成經驗，墓碑翻成你的、替你招狼）
    die() {
        const wolves = this.spawned.filter(m => m.isAlive);
        super.die();
        claimTomb(this, wolves);
    }
    // 時間到自己垮掉：不算擊殺、不掉經驗
    crumble() {
        this.isAlive = false;
        spawnParticles(this.pos.x, this.pos.y, '#90A4AE', 22, 90, 0.6, 3);
        gameState.visualEffects.push(new DeathFadeEffect(this));
    }
    draw(ctx) {
        if (!this.isAlive) return;
        if (images.tombstone) super.draw(ctx);
        else { this.drawPlaceholder(ctx); this.drawHealthBar(ctx); }
        // 腳下一圈倒數：剩多少時間會自己垮掉
        const k = Math.max(0, this.life / this.config.lifetime);
        ctx.strokeStyle = TOMBSTONE_LIFE_RING;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(this.pos.x, this.pos.y + this.imageHeight * 0.4, this.radius * 1.6, this.radius * 0.6, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
        ctx.stroke();
    }
    drawPlaceholder(ctx) {
        const w = this.radius * 2, h = this.radius * 2.6;
        const x = this.pos.x - w / 2, y = this.pos.y - h * 0.6;
        ctx.fillStyle = this.hitFlash > 0 ? '#ECEFF1' : '#546E7A';
        ctx.strokeStyle = TEXT_OUTLINE;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x, y + h);
        ctx.lineTo(x, y + w / 2);
        ctx.arc(this.pos.x, y + w / 2, w / 2, Math.PI, 0);
        ctx.lineTo(x + w, y + h);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = TOMBSTONE_FIRE;
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(worldTime * 6 + this.phase);
        ctx.fillRect(this.pos.x - 2, y + h * 0.25, 4, h * 0.45);
        ctx.fillRect(this.pos.x - w * 0.25, y + h * 0.38, w * 0.5, 4);
        ctx.globalAlpha = 1;
    }
}

// ---------- 招魂反轉：打倒招魂墓碑 → 牠招的狼全倒下噴經驗，墓碑翻成你的、替你招狼 ----------
// 拆墓碑原本只拿一點經驗、不拆 30 秒後也會自己垮，沒人想專程過去。現在：
//   1. 拆的那一刻，牠招出來還活著的狼被鎖鏈一條條拖倒，每隻噴 bountyShare × 墓碑的經驗（越拖越多狼、越危險，拆的時候噴得越多）
//   2. 墓碑翻成你的顏色，接下來 life 秒每 spawnInterval 秒替你招 spawnCount 隻狼（同時最多 maxAlive 隻），每隻活 wolfLife 秒
// 我方的顏色用天藍：敵方墓碑是灰石綠火、牠的狼是紅的；戰鬥畫面上紅色只留給敵人（見 CLAUDE.md）
const TOMB_CLAIM = { life: 15, spawnInterval: 2.5, spawnCount: 2, maxAlive: 8, wolfLife: 20, wolfHpMult: 4, wolfAtkMult: 2, bountyShare: 0.3, novaRadius: 130 };
export const TOMB_ALLY = '#4FC3F7';
const TOMB_ALLY_LIGHT = '#E1F5FE';
const TOMB_ALLY_TINT = 0.6;           // 狼與墓碑染天藍的強度：原圖是紅狼、灰石，要一眼看得出換邊了
const TOMB_CLAIM_COLORS = { fill: '79, 195, 247', stroke: '225, 245, 254' };
const TOMB_CHAIN_TIME = 0.55;         // 鎖鏈從墓碑射到每隻狼、狼化成經驗的這一段多長
const TOMB_CHAIN_STAGGER = 0.05;      // 每條鎖鏈之間錯開一點，看得出是一條一條拖過去的
CONFIG.tombWolf = {
    type: 'TombWolf', name: '招魂狼', baseHealth: CONFIG.basicMeleeMonster.baseHealth, baseAttack: CONFIG.basicMeleeMonster.baseAttack, radius: 11,
    imageName: 'basic_melee', imgScaleMultiplier: 4.6, attackRange: 22, attackSpeed: 1.1, moveSpeed: 95, color: TOMB_ALLY, upgradeBonus: 0,
    targetSearchRadius: 200, returnDistance: 60, avoidanceRadius: 14, avoidanceForce: 100, playerAvoidanceForce: 40,
    wanderRadius: 30, wanderSpeedFactor: 0.3, wanderIntervalMin: 2, wanderIntervalMax: 4,
};

function claimTomb(t, wolves) {
    const bounty = Math.max(1, Math.round(t.soulValue() * TOMB_CLAIM.bountyShare));
    wolves.forEach((w, i) => {
        gameState.visualEffects.push(new TombChainEffect(t.pos, w.pos, i * TOMB_CHAIN_STAGGER));
        w.noSouls = false;
        w.bounty = bounty;
        w.die();
        spawnParticles(w.pos.x, w.pos.y, TOMB_ALLY, 12, 90, 0.6, 3);
    });
    gameState.ownedTombs.push({
        x: t.pos.x, y: t.pos.y, life: TOMB_CLAIM.life, spawnT: 0.6, wolves: [], phase: Math.random() * Math.PI * 2,
        image: t.image, w: t.imageWidth * (t.drawScale || 1), h: t.imageHeight * (t.drawScale || 1),
    });
    gameState.visualEffects.push(new NovaEffect(t.pos, TOMB_CLAIM.novaRadius, TOMB_CLAIM_COLORS));
    spawnParticles(t.pos.x, t.pos.y, TOMB_ALLY, 36, 160, 0.8, 3.5);
    spawnParticles(t.pos.x, t.pos.y, TOMB_ALLY_LIGHT, 14, 80, 0.6, 2.5);
    // 第一次用橫幅講清楚規則；之後只在墓碑上飄字（同時出現會重複兩次「招魂反轉」）
    const first = !(meta.relicSeen && meta.relicSeen.tombClaim);
    introduceOnce('tombClaim', '招魂反轉', `墓碑歸你了，接下來 ${TOMB_CLAIM.life} 秒替你招狼`, TOMB_ALLY, 'tombClaim');
    if (!(first && gameState.banner && gameState.banner.icon === 'tombClaim')) spawnFloatText(t.pos.x, t.pos.y - 46, '招魂反轉！', TOMB_ALLY, 20, 1.5, 'tombClaim');
    if (wolves.length) spawnFloatText(t.pos.x, t.pos.y - 22, `${wolves.length} 隻化為經驗`, TOMB_ALLY_LIGHT, 13, 1.4);
    addShake(6);
    Sfx.play('tombClaim');
}

// 佔領的墓碑：只在打的時候倒數、招狼（波與波之間停住）
export function updateOwnedTombs(deltaTime) {
    const list = gameState.ownedTombs;
    if (!list || !list.length || !gameState.player) return;
    const C = TOMB_CLAIM;
    for (const o of list) {
        if (gameState.betweenWaves) continue;
        o.life -= deltaTime;
        if (Math.random() < deltaTime * 6) spawnParticles(o.x + randomInRange(-10, 10), o.y - o.h * 0.35, TOMB_ALLY, 1, 25, 0.7, 2.5);
        if (o.life <= 0) {
            spawnParticles(o.x, o.y, '#B0BEC5', 22, 90, 0.6, 3);
            spawnParticles(o.x, o.y, TOMB_ALLY, 12, 70, 0.5, 2.5);
            continue;
        }
        o.spawnT -= deltaTime;
        if (o.spawnT > 0) continue;
        o.spawnT = C.spawnInterval;
        o.wolves = o.wolves.filter(w => w.isAlive);
        const n = Math.min(C.spawnCount, C.maxAlive - o.wolves.length);
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const w = new TombWolf(o.x + Math.cos(a) * 26, o.y + Math.sin(a) * 26, gameState.currentWave, gameState.player);
            gameState.summons.push(w);
            o.wolves.push(w);
            spawnParticles(w.pos.x, w.pos.y, TOMB_ALLY, 10, 70, 0.45, 2.5);
        }
        if (n > 0 && inView(o)) Sfx.play('raise');
    }
    gameState.ownedTombs = list.filter(o => o.life > 0);
}

// 地上：天藍光暈、倒數圈、染成天藍的墓碑（畫在召喚物底下，狼從牠身邊跑出來）
export function drawOwnedTombs() {
    const list = gameState.ownedTombs;
    if (!list || !list.length) return;
    const t = worldTime;
    for (const o of list) {
        if (!inView(o)) continue;
        const pulse = 0.75 + 0.25 * Math.sin(t * 4 + o.phase);
        const g = o.w * 2.6 * pulse;
        ctx.globalAlpha = 0.55;
        ctx.drawImage(getGlowSprite(TOMB_ALLY), o.x - g / 2, o.y - g / 2, g, g);
        ctx.globalAlpha = 1;
        const rx = Math.max(26, o.w * 0.55), ry = rx * 0.38, gy = o.y + o.h * 0.4;
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(14, 10, 20, 0.7)';
        ctx.beginPath(); ctx.ellipse(o.x, gy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = TOMB_ALLY;
        const k = Math.max(0, o.life / TOMB_CLAIM.life);
        ctx.globalAlpha = o.life < 3 ? 0.45 + 0.55 * Math.abs(Math.sin(t * 6)) : 1;
        ctx.beginPath(); ctx.ellipse(o.x, gy, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
        ctx.globalAlpha = 1;
        if (o.image) ctx.drawImage(getSprite(o.image, o.w, o.h, TOMB_ALLY, 0.35), o.x - o.w / 2, o.y - o.h / 2, o.w, o.h);
    }
}

// 我方的招魂狼：跟敵方的血狼同一張圖、染成天藍，腳下一圈天藍；不算進任何兵種（不是卡片帶的兵）、時間到自己散掉
class TombWolf extends SummonUnit {
    constructor(x, y, wave, p) {
        super(x, y, CONFIG.tombWolf, 0, p);
        this.wave = wave;
        this.life = TOMB_CLAIM.wolfLife;
        this.refreshStats();
        this.currentHealth = this.maxHealth;
    }
    // 數值自己算：牠不是卡片帶的兵，SummonUnit 的算法會去查牠的卡片（查不到）
    computeStats() {
        const C = CONFIG.tombWolf, k = getWaveStatMultiplier(Math.max(1, this.wave || gameState.currentWave));
        this.maxHealth = Math.round(C.baseHealth * TOMB_CLAIM.wolfHpMult * k * (1 + classMeta('summonHp')));
        this.attack = C.baseAttack * TOMB_CLAIM.wolfAtkMult * k;
        this.attackSpeed = C.attackSpeed;
        this.moveSpeed = C.moveSpeed;
        this.attackRange = C.attackRange;
        this.attackRangeSq = C.attackRange * C.attackRange;
        this.slowRadius = 0; this.slowAmount = 0; this.buffRadius = 0; this.buffRadiusSq = 0;
        this.tint = TOMB_ALLY; this.tintStrength = TOMB_ALLY_TINT; this.drawScale = 1;
    }
    update(deltaTime, ...rest) {
        if (!this.isAlive) return;
        if (!gameState.betweenWaves) {
            this.life -= deltaTime;
            if (this.life <= 0) { this.fade(); return; }
        }
        super.update(deltaTime, ...rest);
    }
    attackTarget() {
        const t = this.target;
        if (!t || !t.isAlive) return;
        const dmg = Math.round(this.attack * (this.auraDamageMult || 1));
        t.takeDamage(dmg);
        this.healFromDamage(dmg);
        const fx = getVisualEffectFromPool(SlashEffect);
        if (fx) { fx.init(this.pos, t.pos); gameState.visualEffects.push(fx); }
        this.attackCooldown = 1 / this.attackSpeed;
    }
    // 時間到：化成一縷天藍散掉（不算陣亡、祭司也拉不起來）
    fade() {
        this.isAlive = false;
        spawnParticles(this.pos.x, this.pos.y, TOMB_ALLY, 8, 50, 0.5, 2.5);
    }
    die() {
        this.isAlive = false;
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, TOMB_ALLY, 10, 70, 0.45);
    }
    drawHealthBar(ctx) {
        ctx.strokeStyle = 'rgba(79, 195, 247, 0.8)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y + this.imageHeight * 0.38, this.radius * 1.1, this.radius * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
        super.drawHealthBar(ctx);
    }
}

// 鎖鏈：從墓碑射向牠招的每一隻狼，一節一節的天藍光，打到的那一刻狼那邊炸一圈
class TombChainEffect extends TimedEffect {
    constructor(from, to, delay) {
        super(from, TOMB_CHAIN_TIME + delay);
        this.to = { ...to };
        this.delay = delay;
        this.seed = Math.random() * 10;
    }
    draw(ctx) {
        const age = this.duration - this.life - this.delay;
        if (age < 0) return;
        const k = Math.min(1, age / (TOMB_CHAIN_TIME * 0.35));          // 射出去的進度
        const fade = 1 - Math.max(0, (age - TOMB_CHAIN_TIME * 0.35) / (TOMB_CHAIN_TIME * 0.65));
        const x0 = this.pos.x, y0 = this.pos.y - 10, x1 = x0 + (this.to.x - x0) * k, y1 = y0 + (this.to.y - y0) * k;
        const nx = -(y1 - y0), ny = x1 - x0, len = Math.hypot(nx, ny) || 1;
        const SEG = 7;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [w, col, a] of [[9, TOMB_ALLY, 0.35], [3.5, TOMB_ALLY, 0.9], [1.5, TOMB_ALLY_LIGHT, 1]]) {
            ctx.globalAlpha = a * fade;
            ctx.strokeStyle = col; ctx.lineWidth = w;
            ctx.beginPath();
            for (let i = 0; i <= SEG; i++) {
                const f = i / SEG, wob = (i === 0 || i === SEG) ? 0 : Math.sin(f * 9 + this.seed + worldTime * 20) * 5;
                const x = x0 + (x1 - x0) * f + nx / len * wob, y = y0 + (y1 - y0) * f + ny / len * wob;
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
        if (k >= 1) {
            const r = 6 + 22 * (1 - fade);
            ctx.globalAlpha = fade;
            ctx.strokeStyle = TOMB_ALLY_LIGHT; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(this.to.x, this.to.y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
    }
}

export let poisonGlowSprite = null;
export function buildPoisonGlow() {
    const S = 64, r = S / 2;
    poisonGlowSprite = document.createElement('canvas');
    poisonGlowSprite.width = poisonGlowSprite.height = S;
    const g = poisonGlowSprite.getContext('2d');
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(197, 225, 165, 0.9)');
    grad.addColorStop(0.5, 'rgba(124, 179, 66, 0.4)');
    grad.addColorStop(1, 'rgba(124, 179, 66, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
}

export class SlimeMonster extends Monster {
    constructor(x, y, waveNumber, isElite, gen = 0) {
        super(x, y, CONFIG.slime, waveNumber, isElite);
        this.gen = gen;
        if (gen > 0) {
            const c = this.config;
            const s = Math.pow(c.childScale, gen);
            this.radius *= s; this.imageWidth *= s; this.imageHeight *= s;
            this.maxHealth = this.currentHealth = Math.max(1, Math.round(this.maxHealth * Math.pow(c.childHpMult, gen)));
            this.baseMoveSpeed *= Math.pow(c.childSpeedMult, gen);
            this.moveSpeed = this.baseMoveSpeed;
        }
    }
    die() {
        super.die();
        const c = this.config;
        if (this.gen >= c.generations) return;
        for (let i = 0; i < c.splitCount; i++) {
            const a = Math.random() * Math.PI * 2;
            gameState.monsters.push(new SlimeMonster(this.pos.x + Math.cos(a) * 10, this.pos.y + Math.sin(a) * 10, this.waveNumber, false, this.gen + 1));
        }
        spawnParticles(this.pos.x, this.pos.y, '#D4E157', 10, 80, 0.4, 3);
    }
}

export class BatMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.bat, waveNumber, isElite);
        this.phase = Math.random() * Math.PI * 2;
    }
    findTarget(player) {
        this.target = player.isAlive ? player : summonGrid.nearest(this.pos);
    }
    attackTarget() {
        // 打帶跑：咬一口就往外飛開，過一下再繞回來（見 config 的 fleeTime）
        this.fleeT = this.config.fleeTime / this.speedPressure();
        if (this.target !== gameState.player) { super.attackTarget(); return; }
        this.target.takeDamage(this.target.maxHealth * this.config.playerHpRatio * heroPenaltyScale(), this);
        this.attackCooldown = 1.0 / this.attackSpeed;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (this.fleeT > 0 && this.target && this.target.isAlive) {
            this.tickStatus(deltaTime);
            this.fleeT -= deltaTime;
            const away = normalizeVector({ x: this.pos.x - this.target.pos.x, y: this.pos.y - this.target.pos.y });
            const v = monsterWalkCap() * this.config.fleeSpeed * this.speedMultiplier * deltaTime;
            this.pos.x += away.x * v; this.pos.y += away.y * v;
            this.updateFacingDirection(away.x);
            return;
        }
        super.update(deltaTime, player, summons);
        // 左右擺動的飛行路線：一群一起飛時不會疊成一隻
        if (!this.target) return;
        this.phase += deltaTime * 8;
        const d = normalizeVector({ x: this.target.pos.x - this.pos.x, y: this.target.pos.y - this.pos.y });
        const w = Math.sin(this.phase) * this.moveSpeed * this.config.wobble * deltaTime;
        this.pos.x += -d.y * w;
        this.pos.y += d.x * w;
    }
}

export class WitchDoctorMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.witchDoctor, waveNumber, isElite);
        this.healPulse = 0;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (this.healPulse > 0) this.healPulse -= deltaTime;
        super.update(deltaTime, player, summons);
    }
    attackTarget() {
        const c = this.config;
        const rSq = c.healRadius * c.healRadius;
        monsterGrid.forEachInRadius(this.pos, c.healRadius, m => {
            // 巫醫不補巫醫：兩三隻互補的話，傷害打不贏補血就永遠殺不死，整波卡住打不完（自動遊玩量到的卡關多半是這樣）；
            // 不互補的話，先殺巫醫一定殺得掉，也就是說明文字講的「先殺牠」
            if (m === this || m instanceof WitchDoctorMonster || !m.isAlive || m.currentHealth >= m.maxHealth || distanceSq(this.pos, m.pos) > rSq) return;
            m.currentHealth = Math.min(m.maxHealth, Math.round(m.currentHealth + m.maxHealth * c.healRatio));
            if (gameState.particles.length < particleCap()) spawnParticles(m.pos.x, m.pos.y, '#AED581', 4, 40, 0.5, 3);
        });
        this.healPulse = HEAL_PULSE_TIME;
        this.attackCooldown = 1.0 / this.attackSpeed;
        Sfx.play('heal');
    }
    draw(ctx) {
        if (this.isAlive) {
            const r = this.config.healRadius;
            // 補血範圍常駐淡綠圈；施法時一圈綠光往外擴
            ctx.strokeStyle = 'rgba(174, 213, 129, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2); ctx.stroke();
            if (this.healPulse > 0) {
                const k = 1 - this.healPulse / HEAL_PULSE_TIME;
                ctx.fillStyle = `rgba(174, 213, 129, ${(0.3 * (1 - k)).toFixed(2)})`;
                ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, r * k, 0, Math.PI * 2); ctx.fill();
            }
        }
        super.draw(ctx);
    }
}
const HEAL_PULSE_TIME = 0.5;

export class ShieldGuardMonster extends Monster {
    constructor(x, y, waveNumber, isElite) { super(x, y, CONFIG.shieldGuard, waveNumber, isElite); }
    // 腳下畫出盾陣範圍：圈裡的其他怪少吃傷害
    draw(ctx) {
        if (this.isAlive) {
            ctx.fillStyle = SHIELD_WALL_FILL;
            ctx.strokeStyle = SHIELD_WALL_STROKE;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(this.pos.x, this.pos.y + this.imageHeight * 0.3, SHIELD_WALL_RADIUS, SHIELD_WALL_RADIUS * 0.55, 0, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
        }
        super.draw(ctx);
    }
}

export class CorpseWormMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.corpseWorm, waveNumber, isElite);
        this.state = 'burrow';
        this.stateT = this.config.burrowTime * randomInRange(0.6, 1);
        this.mark = null;
    }
    // 在地底與預警時召喚物看不到、也打不到
    get stealthed() { return this.state !== 'surface'; }
    takeDamage(amount) {
        if (this.stealthed) return;
        super.takeDamage(amount);
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        const c = this.config;
        this.tickFlash(deltaTime);
        if (this.slowTimer > 0) { this.slowTimer -= deltaTime; if (this.slowTimer <= 0) { this.speedMultiplier = 1; this.slowTimer = 0; } }
        this.stateT -= deltaTime;
        if (this.state === 'burrow') {
            // 鑽到大軍裡最靠近法師的那隻底下；沒有召喚物就鑽到法師腳下
            const s = summonGrid.nearest(player.pos, WORM_SEEK_RADIUS);
            const tgt = s ? s.pos : player.pos;
            const dx = tgt.x - this.pos.x, dy = tgt.y - this.pos.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const step = Math.min(dist, this.baseMoveSpeed * this.speedMultiplier * deltaTime);
            this.pos.x += dx / dist * step;
            this.pos.y += dy / dist * step;
            if (dist < WORM_ARRIVE_DIST || this.stateT <= 0) {
                this.state = 'warn';
                this.stateT = c.warnTime;
                this.mark = { x: this.pos.x, y: this.pos.y };
                Sfx.play('rumble');
                warnHero(this.mark, c.eruptRadius + 25);
            }
            return;
        }
        if (this.state === 'warn') {
            if (this.stateT <= 0) this.erupt(player);
            return;
        }
        this.drawScale = Math.min(1, 0.4 + (c.surfaceTime - this.stateT) * 3);
        if (this.stateT <= 0) {
            this.state = 'burrow';
            this.stateT = c.burrowTime;
            this.drawScale = 1;
            spawnParticles(this.pos.x, this.pos.y, '#795548', 10, 70, 0.4, 3);
        }
    }
    erupt(player) {
        const c = this.config;
        this.state = 'surface';
        this.stateT = c.surfaceTime;
        this.mark = null;
        const r = c.eruptRadius, rSq = r * r, dmg = this.attack * c.eruptDamageMult;
        summonGrid.forEachInRadius(this.pos, r, s => { if (s.isAlive && distanceSq(this.pos, s.pos) <= rSq) s.takeDamage(dmg); });
        if (player.isAlive && distanceSq(this.pos, player.pos) <= rSq) player.takeDamage(player.maxHealth * c.eruptPlayerHpRatio * heroPenaltyScale(), this);
        spawnParticles(this.pos.x, this.pos.y, '#8D6E63', 26, 160, 0.6, 4);
        addShake(6);
        Sfx.play('slam');
    }
    drawMark(ctx) {
        const c = this.config;
        const p = 1 - this.stateT / c.warnTime;
        const r = c.eruptRadius;
        const { x, y } = this.mark;
        ctx.save();
        ctx.fillStyle = `rgba(229, 57, 53, ${(0.12 + 0.22 * p).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(x, y, r * p, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255, 82, 82, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        // 地面裂縫
        ctx.strokeStyle = '#3E2723';
        ctx.lineWidth = 3;
        for (let i = 0; i < 6; i++) {
            const a = i * 1.05 + 0.3;
            const len = r * (0.35 + 0.5 * p) * (0.7 + 0.3 * ((i * 37) % 10) / 10);
            ctx.beginPath(); ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(a) * len * 0.5 + Math.sin(a) * 5, y + Math.sin(a) * len * 0.5 - Math.cos(a) * 5);
            ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
            ctx.stroke();
        }
        ctx.restore();
    }
    draw(ctx) {
        if (!this.isAlive) return;
        if (this.stealthed) {
            // 地底移動中只看得到一團隆起的土
            const t = worldTime;
            ctx.fillStyle = '#4E342E';
            ctx.beginPath(); ctx.ellipse(this.pos.x, this.pos.y, 16, 8, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#6D4C41';
            for (let i = 0; i < 4; i++) {
                const a = i * 1.6 + t * 6;
                ctx.beginPath(); ctx.arc(this.pos.x + Math.cos(a) * 9, this.pos.y - 3 + Math.sin(a * 2) * 2, 3, 0, Math.PI * 2); ctx.fill();
            }
            return;
        }
        super.draw(ctx);
    }
}
const WORM_SEEK_RADIUS = 220;
const WORM_ARRIVE_DIST = 12;

export class GravePriestMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.gravePriest, waveNumber, isElite);
        this.raiseCd = 0;
        this.raised = 0;
        this.beams = [];
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (this.raiseCd > 0) this.raiseCd -= deltaTime;
        for (const b of this.beams) b.life -= deltaTime;
        this.beams = this.beams.filter(b => b.life > 0);
        super.update(deltaTime, player, summons);
    }
    attackTarget() { this.attackCooldown = 1.0 / this.attackSpeed; }
    tryRaise(summon) {
        const c = this.config;
        if (this.raiseCd > 0 || this.raised >= c.maxRaised || distanceSq(this.pos, summon.pos) > c.raiseRadius * c.raiseRadius) return false;
        gameState.monsters.push(new RaisedSkeletonMonster(summon.pos.x, summon.pos.y, this.waveNumber, false));
        this.raised++;
        this.raiseCd = c.raiseCooldown;
        this.beams.push({ x: summon.pos.x, y: summon.pos.y, life: PRIEST_BEAM_TIME });
        spawnParticles(summon.pos.x, summon.pos.y, '#69F0AE', 10, 60, 0.5, 3);
        Sfx.play('raise');
        return true;
    }
    draw(ctx) {
        if (this.isAlive) {
            ctx.strokeStyle = 'rgba(105, 240, 174, 0.3)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 6]);
            ctx.beginPath(); ctx.arc(this.pos.x, this.pos.y, this.config.raiseRadius, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            for (const b of this.beams) {
                ctx.strokeStyle = `rgba(105, 240, 174, ${(b.life / PRIEST_BEAM_TIME).toFixed(2)})`;
                ctx.lineWidth = 3;
                ctx.beginPath(); ctx.moveTo(this.pos.x, this.pos.y - this.imageHeight * 0.2); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
        }
        super.draw(ctx);
    }
}
const PRIEST_BEAM_TIME = 0.5;

export class RaisedSkeletonMonster extends Monster {
    constructor(x, y, waveNumber, isElite) { super(x, y, CONFIG.raisedSkeleton, waveNumber, isElite); }
}

