// 怪物：外觀、精英詞綴、移動與攻擊、死亡掉落；基本的近戰怪
import { CONFIG } from './config.js';
import { frameNo, gameState, worldTime } from './state.js';
import { distanceSq, formatNumberK, normalizeVector } from './util.js';
import { MONSTER_FAR_DIST, MONSTER_FAR_RETARGET_FRAMES, MONSTER_RETARGET_FRAMES, MONSTER_SEEK_MAX, monsterGrid, nextAvoidSlot, summonCoarseGrid } from './spatial.js';
import { particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { heroHiddenNow } from './runlog.js';
import { updateUI } from './hud.js';
import { MONSTER_WEAKEN } from './skills.js';
import { dropSouls, getWaveStatMultiplier } from './projectiles.js';
import { HERO_HIT_CAP_MAX, MELEE_HERO_HIT_RATIO, OVERTIME_COLOR, OVERTIME_GLOW_ALPHA, OVERTIME_GLOW_SCALE, SkeletonWarrior, heroHitCap, overtimeBeat, overtimeMult } from './units.js';
import { getWaveEvent, runMods, waveSoulBonus } from './rules.js';
import { classDef, currencyIcon, getVisualEffectFromPool, images } from './classes.js';
import { bl, blessVal } from './blessings.js';
import { MONSTER_ATK_RAMP, MONSTER_HP_RAMP, metaVal, monsterRamp, stats } from './meta.js';
import { DeathFadeEffect, ExplosionEffect, SlashEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getAffixOrbSprite, getEmberSprite, getGlowSprite } from './sprites.js';
import { GameObject } from './entity.js';

// 打倒時的大噴發：一大把經驗球噴得又遠又高（一般掉落最多 4 顆、只彈一點），停一下讓人看到滿地都是，再一起被吸過來
const THIEF_JACKPOT = { count: 36, speedMin: 170, speedMax: 430, liftMin: 160, liftMax: 330, hold: 0.8 };
export const THIEF_JACKPOT_COLOR = '#FFD54F', THIEF_JACKPOT_SPARKS = 44, THIEF_JACKPOT_SHAKE = 9;
export function thiefJackpot(pos, amount) {
    dropSouls(pos.x, pos.y, amount, THIEF_JACKPOT);
    spawnParticles(pos.x, pos.y, THIEF_JACKPOT_COLOR, THIEF_JACKPOT_SPARKS, 300, 0.9, 3.5);
    spawnParticles(pos.x, pos.y, '#FFFDE7', THIEF_JACKPOT_SPARKS / 2, 160, 0.6, 2.5);
    spawnFloatText(pos.x, pos.y - 30, `+${formatNumberK(amount)}`, THIEF_JACKPOT_COLOR, 24, 1.6, currencyIcon());
    addShake(THIEF_JACKPOT_SHAKE);
    Sfx.play('fwBurst');
}
// 骨盾衛兵的盾陣：身邊這麼大一圈的其他怪受到的傷害打折
export const SHIELD_WALL_RADIUS = 55;
export const SHIELD_WALL_FILL = 'rgba(144, 164, 174, 0.12)';
export const SHIELD_WALL_STROKE = 'rgba(176, 190, 197, 0.55)';
// 打在盾陣裡的怪身上冒的灰色火花：看得出「這下被擋掉一半」
export const SHIELD_WALL_SPARK = '#CFD8DC';
let shieldCheckFrame = -1, anyShieldGuard = false;
// m 這一格少吃多少傷害（0 = 不在任何盾陣裡）。大軍一格打上千下，同一隻怪同一格只查一次
export function shieldWallCut(m) {
    // 場上沒有盾衛時（大部分時間）直接略過，不用每一下都查格子
    if (shieldCheckFrame !== frameNo) {
        shieldCheckFrame = frameNo;
        anyShieldGuard = gameState.monsters.some(g => g.isAlive && g.config.wallDamageCut);
    }
    if (!anyShieldGuard) return 0;
    if (m.wallFrame === frameNo) return m.wallCut;
    let cut = 0;
    const rSq = SHIELD_WALL_RADIUS * SHIELD_WALL_RADIUS;
    monsterGrid.forEachInRadius(m.pos, SHIELD_WALL_RADIUS, g => {
        if (g !== m && g.isAlive && g.config.wallDamageCut && distanceSq(g.pos, m.pos) <= rSq) cut = g.config.wallDamageCut;
    });
    m.wallFrame = frameNo;
    m.wallCut = cut;
    return cut;
}

// 怪物長什麼樣子：有專屬新圖就用新圖、不再上色；沒有就用舊圖上色代替。
// 場上的怪物和新威脅橫幅都照這裡挑圖，兩邊才不會一個是新圖、一個是染色的舊圖
export function monsterLook(config) {
    const art = config.art && images[config.art] ? config.art : null;
    return {
        imageName: art || config.imageName,
        // 新圖的留白和舊圖不同，各自有一個縮放
        scale: art && config.artScale ? config.artScale : config.imgScaleMultiplier,
        tint: art ? null : config.tint,
        tintStrength: art ? 0 : config.tintStrength,
    };
}

// 精英詞綴特效（世界單位、每秒）
const SPLIT_ORBIT_RADIUS = 0.6;   // × 圖寬
const SPLIT_ORBIT_SPEED = 2.4;
const SPLIT_ORBIT_TILT = 0.35;    // 軌道壓扁成橢圓，看起來是斜著的一圈
const SPLIT_ORB_R = 4.5;
const FRENZY_AURA_SCALE = 1.4;    // × 圖寬
const FRENZY_PULSE_SPEED = 6;
const FRENZY_ENRAGED_BOOST = 1.5; // 發狂後光暈變大、火星變快
const FRENZY_EMBERS = 6;
const FRENZY_EMBERS_ENRAGED = 11;
const FRENZY_EMBER_SIZE = 4;
const FRENZY_EMBER_RATE = 0.9;
const FRENZY_BURST_SPARKS = 24;

export class Monster extends GameObject {
    // 首領（BossMonster）覆寫成 true：首領不加精英詞綴、倒下也不會被「亡者再起」拉起來
    get isBoss() { return false; }
    constructor(x, y, config, waveNumber, isElite = false) {
        const E = CONFIG.elite;
        const look = monsterLook(config);
        super(x, y, config.radius * (isElite ? E.sizeMult : 1), config.color, look.imageName, look.scale);
        this.config = config;
        this.isElite = isElite;
        this.tint = isElite ? E.tint : look.tint;
        this.tintStrength = isElite ? E.tintStrength : look.tintStrength;
        this.waveNumber = waveNumber;
        this.id = `m_${Date.now()}_${Math.random()}`;
        this.attackCooldown = 0;
        this.target = null;
        this.speedMultiplier = 1.0;
        this.slowTimer = 0;
        this.applyWaveScaling(waveNumber);
        const ev = getWaveEvent();
        if (ev && ev.speedMult) {
            this.baseMoveSpeed *= ev.speedMult;
            this.moveSpeed = this.baseMoveSpeed;
            this.attackSpeed *= ev.atkSpeedMult;
        }
        if (isElite) {
            this.maxHealth = Math.round(this.maxHealth * E.hpMult);
            this.attack *= E.atkMult;
            if (waveNumber >= CONFIG.eliteAffix.startWave && !this.isBoss) {
                const ids = Object.keys(CONFIG.eliteAffix.list);
                this.affix = ids[Math.floor(Math.random() * ids.length)];
                // 特效動畫的起始相位：好幾隻精英同時在場時不會整齊劃一地一起轉
                this.fxSeed = Math.random() * 10;
            }
        }
        const cm = runMods();
        this.maxHealth = Math.round(this.maxHealth * cm.hpMult * monsterRamp(waveNumber, MONSTER_HP_RAMP) * (classDef().monsterHpMult || 1));
        this.attack *= cm.atkMult * monsterRamp(waveNumber, MONSTER_ATK_RAMP) * (classDef().monsterAtkMult || 1);
        this.baseMoveSpeed *= cm.speedMult;
        this.moveSpeed = this.baseMoveSpeed;
        this.currentHealth = this.maxHealth;
    }

    soulValue() {
        // noSouls：招魂墓碑叫出來的血狼；bounty：墓碑被拆時被鎖鏈拖倒的那幾隻（見 claimTomb）
        if (this.noSouls) return 0;
        if (this.bounty) return this.bounty;
        return this.config.soulDrop * (this.isElite ? CONFIG.elite.soulMult : 1);
    }

    draw(ctx) {
        if (this.isElite && this.isAlive) {
            ctx.save();
            ctx.strokeStyle = this.affix ? CONFIG.eliteAffix.list[this.affix].color : 'rgba(255, 213, 79, 0.85)';
            ctx.lineWidth = this.enraged ? 4 : 2;
            ctx.beginPath();
            ctx.ellipse(this.pos.x, this.pos.y + this.imageHeight * 0.38, this.radius * 1.3, this.radius * 0.5, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
        // 怨氣沸騰（一波拖太久）：背後一團紅光跟著心跳脈動，越沸騰越亮
        const ot = this.isAlive ? overtimeMult() : 1;
        if (ot > 1) {
            const g = this.imageWidth * OVERTIME_GLOW_SCALE;
            ctx.globalAlpha = Math.min(1, OVERTIME_GLOW_ALPHA + (ot - 1) * 0.3) * (0.75 + 0.25 * overtimeBeat());
            ctx.drawImage(getGlowSprite(OVERTIME_COLOR), this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        const fx = this.affix && this.isAlive;
        if (fx) this.drawAffix(ctx, true);
        super.draw(ctx);
        if (fx) this.drawAffix(ctx, false);
    }

    // 詞綴用特效講，不寫字：分裂＝身邊繞著「之後會變成的那幾隻」小光球；狂暴＝腳下冒火，發狂後燒得更兇。
    // behind = 畫在身體後面的那一半（光暈、繞到後方的光球）
    drawAffix(ctx, behind) {
        const A = CONFIG.eliteAffix.list[this.affix];
        const t = worldTime + this.fxSeed;
        const { x, y } = this.pos;
        if (this.affix === 'split') {
            // 照圖的寬度算：圖比碰撞半徑大很多，照半徑繞的話整圈都躲在身體後面
            const R = this.imageWidth * SPLIT_ORBIT_RADIUS;
            for (let i = 0; i < A.count; i++) {
                const a = t * SPLIT_ORBIT_SPEED + i * Math.PI * 2 / A.count;
                const depth = Math.sin(a);
                if ((depth < 0) !== behind) continue;
                const ox = x + Math.cos(a) * R, oy = y + depth * R * SPLIT_ORBIT_TILT;
                // 繞到前面的大一點、後面的小一點，看起來是一圈在轉
                const s = SPLIT_ORB_R * (1 + depth * 0.2);
                ctx.drawImage(getAffixOrbSprite(A.color), ox - s * 3, oy - s * 3, s * 6, s * 6);
            }
            return;
        }
        // frenzy
        const hot = this.enraged ? FRENZY_ENRAGED_BOOST : 1;
        const feetY = y + this.imageHeight * 0.3;
        if (behind) {
            const pulse = 1 + 0.15 * Math.sin(t * FRENZY_PULSE_SPEED * hot);
            const s = this.imageWidth * FRENZY_AURA_SCALE * hot * pulse;
            ctx.drawImage(getGlowSprite(A.color), x - s / 2, feetY - s * 0.6, s, s);
            return;
        }
        // 火星往上飄：位置直接由時間算，不存狀態
        const n = this.enraged ? FRENZY_EMBERS_ENRAGED : FRENZY_EMBERS;
        // 精英怪本身染成橘金色，火星要亮黃＋紅光才不會融進身體；飄到頭頂以上，在深色地面上最明顯
        const rise = this.imageHeight * 1.2;
        const ember = getEmberSprite(A.color);
        for (let i = 0; i < n; i++) {
            const ph = (t * FRENZY_EMBER_RATE * hot + i / n) % 1;
            ctx.globalAlpha = 1 - ph;
            const ex = x + Math.sin(i * 7.31 + t * 2) * this.imageWidth * 0.35;
            const ey = feetY - ph * rise;
            const es = FRENZY_EMBER_SIZE * (1 - ph * 0.5);
            ctx.drawImage(ember, ex - es * 2, ey - es * 2, es * 4, es * 4);
        }
        ctx.globalAlpha = 1;
    }

    applyWaveScaling(wave) {
        const baseStatMultiplier = getWaveStatMultiplier(wave);
        this.maxHealth = Math.round(this.config.baseHealth * baseStatMultiplier);
        this.attack = this.config.baseAttack * baseStatMultiplier;
        this.attackRange = this.config.attackRange;
        this.attackRangeSq = this.attackRange * this.attackRange;
        this.attackSpeed = this.config.attackSpeed;

        const speedIncreaseFactor = this.config.waveSpeedIncreaseFactor || 0;
        const speedMultiplierCap = 2.0;
        const waveSpeedMultiplier = Math.min(speedMultiplierCap, 1 + (wave * speedIncreaseFactor));
        this.baseMoveSpeed = this.config.moveSpeed * waveSpeedMultiplier;

        this.moveSpeed = this.baseMoveSpeed * this.speedMultiplier;
        this.maxHealth = Math.round(this.maxHealth);
    }

    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        this.tickFlash(deltaTime);

        if (this.weakenTimer > 0) this.weakenTimer -= deltaTime;
        if (this.tauntT > 0) this.tauntT -= deltaTime;
        if (this.slowTimer > 0) {
            this.slowTimer -= deltaTime;
            if (this.slowTimer <= 0) {
                this.speedMultiplier = 1.0;
                this.slowTimer = 0;
            }
        }
        this.moveSpeed = this.baseMoveSpeed * this.speedMultiplier * overtimeMult();

        if (this.attackCooldown > 0) { this.attackCooldown -= deltaTime; }

        if (this.knockVel) {
            this.pos.x += this.knockVel.x * deltaTime;
            this.pos.y += this.knockVel.y * deltaTime;
            const f = Math.max(0, 1 - CONFIG.nova.knockbackFriction * deltaTime);
            this.knockVel.x *= f; this.knockVel.y *= f;
            if (Math.abs(this.knockVel.x) + Math.abs(this.knockVel.y) < 5) this.knockVel = null;
        }

        // 每 MONSTER_RETARGET_FRAMES 格重找一次最近目標（各自錯開）；離目標還很遠的話隔久一點再找（反正都是往大軍走）；目標死了立刻重找
        if (this.retargetSlot === undefined) this.retargetSlot = nextAvoidSlot() % MONSTER_FAR_RETARGET_FRAMES;
        const far = this.target && distanceSq(this.pos, this.target.pos) > MONSTER_FAR_DIST * MONSTER_FAR_DIST;
        const every = far ? MONSTER_FAR_RETARGET_FRAMES : MONSTER_RETARGET_FRAMES;
        if (!this.target || !this.target.isAlive || (frameNo + this.retargetSlot) % every === 0) {
            this.findTarget(player, summons);
        }

        let moveDirection = { x: 0, y: 0 };
        let moveX = 0;
        let moveY = 0;

        if (this.target) {
            const distSqToTarget = distanceSq(this.pos, this.target.pos);
            if (distSqToTarget > this.attackRangeSq * 0.9) {
                moveDirection = normalizeVector({ x: this.target.pos.x - this.pos.x, y: this.target.pos.y - this.pos.y });
            }
            else {
                moveDirection = { x: 0, y: 0 };
            }
        } else {
            moveDirection = { x: 0, y: 0 };
        }


        moveX = moveDirection.x * this.moveSpeed * deltaTime;
        moveY = moveDirection.y * this.moveSpeed * deltaTime;

        if (Math.abs(moveX) > 0.01 || Math.abs(moveY) > 0.01) {
            this.pos.x += moveX;
            this.pos.y += moveY;
            this.updateFacingDirection(moveX);
        }

        if (this.target && this.target.isAlive && this.attackCooldown <= 0 && distanceSq(this.pos, this.target.pos) <= this.attackRangeSq) {
            if (this.target.pos.x > this.pos.x + 1) this.facingDirection = 1;
            else if (this.target.pos.x < this.pos.x - 1) this.facingDirection = -1;
            this.attackTarget();
        }
    }

    findTarget(player, summons) {
        // 被嘲諷（戰士的重盾兵）：這段時間只打那一隻
        if (this.tauntT > 0 && this.tauntBy && this.tauntBy.isAlive) { this.target = this.tauntBy; return; }
        let closestTarget = null;
        let minDistanceSq = Infinity;

        if (player.isAlive && !heroHiddenNow) {
            minDistanceSq = distanceSq(this.pos, player.pos);
            closestTarget = player;
        }
        // 只需要找比法師近的召喚物：搜尋半徑就是到法師的距離（沒有上限的話，離大軍很遠的怪要一圈圈查上千格）
        const nearestSummon = summonCoarseGrid.nearest(this.pos, Math.min(Math.sqrt(minDistanceSq), MONSTER_SEEK_MAX));
        if (this.target === player && heroHiddenNow) this.target = null;
        if (nearestSummon && distanceSq(this.pos, nearestSummon.pos) < minDistanceSq) closestTarget = nearestSummon;
        this.target = closestTarget;
    }


    attackTarget() {
        if (!this.target || !this.target.isAlive) return;
        let dmg = this.attack * (this.weakenTimer > 0 ? 1 - MONSTER_WEAKEN : 1) * overtimeMult();
        if (this.target === gameState.player) dmg = Math.min(dmg, this.target.maxHealth * heroHitCap(MELEE_HERO_HIT_RATIO, HERO_HIT_CAP_MAX.melee));
        this.target.takeDamage(dmg, this);

        if (this.attackRange <= CONFIG.basicMeleeMonster.attackRange * 1.2) {
            const effect = getVisualEffectFromPool(SlashEffect);
            if (effect) {
                effect.init(this.pos, this.target.pos);
                gameState.visualEffects.push(effect);
            }
        }


        this.attackCooldown = 1.0 / this.attackSpeed;
    }

    takeDamage(amount) {
        if (!this.isAlive) return;
        // 打在怪身上的傷害都是我方造成的：局外的「全軍傷害」與骨盾衛兵的盾陣都在這裡統一算，主角、召喚物、大招、反傷都算
        const cut = shieldWallCut(this);
        if (cut > 0 && gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, SHIELD_WALL_SPARK, 2, 50, 0.2, 2);
        this.currentHealth -= amount * (1 + metaVal('might')) * (1 - cut);
        this.currentHealth = Math.max(0, Math.round(this.currentHealth));
        this.hitFlash = CONFIG.visuals.hitFlashDuration;
        Sfx.play('hit');

        if (this.currentHealth <= 0) { this.die(); return; }
        if (this.affix === 'frenzy' && !this.enraged) {
            const F = CONFIG.eliteAffix.list.frenzy;
            if (this.currentHealth < this.maxHealth * F.threshold) {
                this.enraged = true;
                this.baseMoveSpeed *= F.speedMult;
                this.attackSpeed *= F.atkSpeedMult;
                // 發狂那一下用一大團火花講，之後腳下的火也會變大
                spawnParticles(this.pos.x, this.pos.y, F.color, FRENZY_BURST_SPARKS, 130, 0.6, 3);
            }
        }
    }

    die() {
        this.isAlive = false;
        const st = stats(), type = this.config.type;
        st.kills[type] = (st.kills[type] || 0) + 1;
        st.totalKills++;
        if (this.isElite) st.elites++;
        gameState.run.waveKills++;
        gameState.run.maxWaveKills = Math.max(gameState.run.maxWaveKills, gameState.run.waveKills);
        if (type === 'Thief') gameState.run.thieves++;
        const ev = getWaveEvent();
        const cls = classDef();
        if (cls.onMonsterKill) cls.onMonsterKill(this);
        const souls = this.soulValue() * (cls.soulMult ? cls.soulMult(this) : 1) * (1 + blessVal('soulHarvest')) * (1 + metaVal('soulAffinity')) * (ev && ev.soulMult ? ev.soulMult : 1) * (1 + waveSoulBonus()) * runMods().soulMult
            + gameState.soulCarry;
        const whole = Math.floor(souls);
        gameState.soulCarry = souls - whole;
        if (type === 'Thief') thiefJackpot(this.pos, whole);
        else dropSouls(this.pos.x, this.pos.y, whole);
        // 亡者復甦刻意不看骷髏的上限：這張卡就是讓大軍越殺越多，被上限壓住就沒有意義（後期疊到幾百隻是預期的）
        if (!this.isBoss && Math.random() < blessVal('raiseDead') && gameState.player) {
            gameState.summons.push(new SkeletonWarrior(this.pos.x, this.pos.y, gameState.units.SkeletonWarrior.level, gameState.player));
            gameState.units.SkeletonWarrior.count++;
            gameState.totalSummons.SkeletonWarrior++;
            spawnParticles(this.pos.x, this.pos.y, '#B39DDB', 14, 90, 0.6);
            spawnFloatText(this.pos.x, this.pos.y - 16, '復甦', '#B39DDB', 13);
            Sfx.play('raise');
        }
        spawnParticles(this.pos.x, this.pos.y, '#CE93D8', 8, 60, 0.6);
        if (this.isElite) {
            spawnParticles(this.pos.x, this.pos.y, '#FFD54F', 16, 120, 0.7, 3);
            spawnFloatText(this.pos.x, this.pos.y - 18, '精英擊破', '#FFD54F', 13);
            // 傳說「精英獵手」：新星馬上又能放
            if (bl('eliteHunter') && gameState.ultCooldown > 0) {
                gameState.ultCooldown = 0;
                if (gameState.player) spawnParticles(gameState.player.pos.x, gameState.player.pos.y, '#CE93D8', 16, 90, 0.5, 3);
            }
            Sfx.play('elite');
        }
        if (this.affix === 'split') {
            const S = CONFIG.eliteAffix.list.split;
            for (let i = 0; i < S.count; i++) {
                const a = (i / S.count) * Math.PI * 2;
                const m = new this.constructor(this.pos.x + Math.cos(a) * 14, this.pos.y + Math.sin(a) * 14, this.waveNumber, false);
                m.maxHealth = m.currentHealth = Math.max(1, Math.round(m.maxHealth * S.hpMult));
                gameState.monsters.push(m);
            }
            spawnParticles(this.pos.x, this.pos.y, S.color, 18, 110, 0.5, 3);
        }
        gameState.visualEffects.push(new DeathFadeEffect(this));
        Sfx.play('kill');
        // 每種怪都記：結算的「擊殺」是全部加總，只記固定幾種的話新怪物會被漏算
        gameState.totalKills[this.config.type] = (gameState.totalKills[this.config.type] || 0) + 1;
        updateUI();
    }

    applySlow(amount, duration) {
        const newSpeedMultiplier = 1.0 - amount;
        if (newSpeedMultiplier < this.speedMultiplier) {
            this.speedMultiplier = newSpeedMultiplier;
        }
        this.slowTimer = Math.max(this.slowTimer, duration);
    }
}

export class BasicMeleeMonster extends Monster {
    constructor(x, y, waveNumber, isElite) { super(x, y, CONFIG.basicMeleeMonster, waveNumber, isElite); }
}
export class FastMeleeMonster extends Monster {
    constructor(x, y, waveNumber, isElite) { super(x, y, CONFIG.fastMeleeMonster, waveNumber, isElite); }
}
export class ArmoredMeleeMonster extends Monster {
    constructor(x, y, waveNumber, isElite) { super(x, y, CONFIG.armoredMeleeMonster, waveNumber, isElite); }
}

export class BloaterMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.bloaterMonster, waveNumber, isElite);
        this.fuse = 0;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        if (this.fuse > 0) {
            this.tickFlash(deltaTime);
            this.fuse -= deltaTime;
            const p = 1 - this.fuse / this.config.fuseTime;
            this.drawScale = 1 + p * 0.45 + Math.sin(p * 30) * 0.05;
            if (this.fuse <= 0) this.explode(player, summons);
            return;
        }
        super.update(deltaTime, player, summons);
    }
    attackTarget() {
        this.fuse = this.config.fuseTime;
    }
    explode(player, summons) {
        const r = this.config.blastRadius * (this.isElite ? CONFIG.elite.sizeMult : 1);
        const rSq = r * r;
        for (let i = 0; i < summons.length; i++) {
            const s = summons[i];
            if (s.isAlive && distanceSq(this.pos, s.pos) <= rSq) s.takeDamage(this.attack);
        }
        if (player.isAlive && distanceSq(this.pos, player.pos) <= rSq) player.takeDamage(this.attack, this);
        const effect = getVisualEffectFromPool(ExplosionEffect);
        if (effect) { effect.init(this.pos, r); gameState.visualEffects.push(effect); }
        spawnParticles(this.pos.x, this.pos.y, '#9CCC65', 22, 140, 0.55, 3);
        addShake(5);
        Sfx.play('bloat');
        // 自爆不算擊殺、不掉靈魂：要在它膨脹時先打掉才有獎勵
        this.isAlive = false;
    }
}
