// 主角與召喚物：主角的移動、受傷、射擊；召喚物的跟隨、找目標、推開、攻擊；亡靈法師的骷髏、眼魔、怨靈
import { CONFIG, designWave } from './config.js';
import { frameNo, gameState, worldTime } from './state.js';
import { distanceSq, normalizeVector, randomInRange } from './util.js';
import { ctx, inView, view } from './view.js';
import { AVOID_RECALC_FRAMES, GRID_CELL, MAX_AVOID_NEIGHBORS, TARGET_SEARCH_FRAMES, eyeTargetCounts, monsterGrid, nextAvoidSlot, summonGrid, wraithGrid } from './spatial.js';
import { particleCap, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { hudTop, roundRect } from './render.js';
import { recordHeroHit, showGameOver } from './runlog.js';
import { appScreen } from './screens.js';
import { updateUI } from './hud.js';
import { EXECUTE_COLORS, EXECUTE_SHARDS, ExecuteEffect, NovaEffect, ThrownBone, REVIVE_EFFECT_COLORS, afterDelay, fireDeathRay, ringReach } from './skills.js';
import { TOMB_ALLY, TOMB_ALLY_TINT, TOMB_CLAIM } from './foes.js';
import { duelCatchesDeath, duelSettling } from './arena.js';
import { getOrbGlow } from './projectiles.js';
import { boneBurst, onSummonDeath } from './corpse.js';
import { CAST_GLOW_DECAY, CAST_GLOW_SIZE, MAGE_STAFF_TIP_X, MAGE_STAFF_TIP_Y, SOUL_BOLT_FAN, SOUL_BOLT_GLOW, SOUL_BOLT_WOBBLE, igniteEye, infestEye, leaveLingerAura, releaseSoulWisps, wraithWail, mageBoltDamage, mageBoltRange, possessNear, soulSplitOwner } from './necro-skills.js';
import { ALTAR_EFFECTS, showBanner } from './relics.js';
import { runMods } from './rules.js';
import { classDef, getMoveVector, getProjectileFromPool, getRandomSpawnPosNearPlayer, getVisualEffectFromPool } from './classes.js';
import { BLESSINGS, BONE_THROW, SOUL_SEEK, EYE_RAY_DAMAGE, boneThrowEvery, cleaveRadius, EYE_RAY_EVERY, GRUDGE_BONES, GIANT_SCALE_MULT, GIANT_STAT_MULT, POSSESS_REACH, SKEL_EXECUTE_HP, STONE_GAZE, WRAITH_CHAIN_RANGE, bl, wraithWailEvery, blessVal, boneTauntTime, rareLv, stoneGazeHits } from './blessings.js';
import { META_UPGRADES, monsterScale, REVIVE_HP, REVIVE_PUSH_DIST, REVIVE_PUSH_RADIUS, REVIVE_SHIELD_SECONDS, classMeta, metaVal } from './meta.js';
import { ExplosionEffect, SlashEffect } from './effects.js';
import { addShake, drawIconLabel } from './canvas-text.js';
import { getAuraSprite, getGlowSprite } from './sprites.js';
import { GameObject } from './entity.js';

// 扣血後白色殘影每秒縮短的比例；低於這個比例血條閃紅
const PLAYER_HP_TRAIL_SPEED = 0.6;
const PLAYER_HP_LOW = 0.3;
const PLAYER_MAX_HIT_RATIO = 0.4;
// 沒有預警的普攻（狼、疾行屍、石像鬼…）打主角，一下最多扣最大生命的這個比例：危險要來自「看得到一群怪圍上來」，
// 不是一隻怪咬一口就掉四成。量過：沒強化的機器人被秒殺的局，死前 3 秒多半是一兩隻疾行屍／狼一下打滿 PLAYER_MAX_HIT_RATIO。
// 後期怪物攻擊照樣變高（大軍一樣會被磨），只是主角要被一群同時咬才會倒；有預警的招式（首領、刺客、地刺）不受這個限制。
// 這個上限是一大塊難度：0.1～0.15 時躲在大軍後面的職業（亡靈法師、刺客、精靈）沒強化也常常通關，
// 而加怪物攻擊、血量補不回來（只會磨大軍，碰不到主角）。
// 上限是固定血量（職業基礎血量 × 這個比例，見 heroHit），不是最大血量的比例：局外不點是被咬五下倒，
// 局外買的血每一點都多撐一口（局外管後期容錯，docs/core-design.md）。照最大血量算的話買再多血都是五下
export const MELEE_HERO_HIT_RATIO = 0.2;
// 詛咒的「怪物攻擊 +X%」「主角血量 -X%」也要作用在上面兩個上限上：
// 上限固定時，後期怪物攻擊早就超過上限，+30% 乘上去還是被壓回 20%；主角血量少三成，上限（最大血量的 20%）也跟著小三成，
// 一樣被咬 5 下才倒 —— 兩種代價後期都等於沒有。所以上限 × 怪物攻擊倍率 ÷ 主角血量倍率（例：血債 20% → 26%，約 4 下倒）。
// 疊太多時封頂在 HERO_HIT_CAP_MAX，不會一下就倒
export const HERO_HIT_CAP_MAX = { any: 0.6 };
// 招式瞄準主角時響預警音：pos/radius 給了就只在主角站在範圍裡時響（打大軍不吵）
export function warnHero(pos = null, radius = 0) {
    const p = gameState.player;
    if (!p || !p.isAlive) return;
    if (pos && distanceSq(p.pos, pos) > radius * radius) return;
    Sfx.play('aimWarn');
}
export function heroPenaltyScale() {
    const m = runMods();
    return m.atkMult / m.mageHpMult;
}
// 「追得到人的」那些（首領招式、血瞳的血彈、刺客紅圈、蝙蝠、屍蟲、毒池）對主角扣固定血量：職業的基礎血量 × ratio，
// 局外不點時跟扣最大血量的 ratio 一樣，局外的主角血量、流派加的血擋得住它們。
// 以前扣的是最大血量的 ratio，局外血量對它們完全沒用：帶兵、放風箏的主角只會被這些打到，局外點滿跟不點只差復活一次，
// 怪物後段加壓提早、兵綁在主角身邊、追人的怪加三倍，量出來都只壓到局外點滿（2026-12-06）
export function heroHit(ratio) { return classDef().hero.baseHealth * ratio * runMods().atkMult * heroHitRamp(); }
// 隨波數變大：畫面第 16 波起每波 +8%，第 25 波約 ×1.7 —— 後段局外點滿的血（×4.9）才不會讓這些招式變成搔癢。
// from、per 是設計波數（一畫面波 = CONFIG.wave.pace 個設計波）：照畫面波數填會從第 8 波就加、每波加兩倍（第 25 波 ×3.7）
const HERO_HIT_RAMP = { from: 32, per: 0.04 };
function heroHitRamp() { return 1 + HERO_HIT_RAMP.per * Math.max(0, designWave(gameState.currentWave) - HERO_HIT_RAMP.from); }
export function heroHitCap(ratio, max) {
    return Math.min(max, ratio * heroPenaltyScale());
}
// 吸到靈魂時法師身上的光暈：每吸一顆加一點，每秒淡掉這麼多
export const ABSORB_GLOW_PER_ORB = 0.35;
const ABSORB_GLOW_DECAY = 2.5;

const boltTargets = [];
// 一輪魂彈：挑 center 附近最近的幾隻，從 tip 射出去；沒有怪就不射（回傳 false）。法師自己和留魂的魂影共用
export function castSoulVolley(center, tip) {
    const P = CONFIG.player;
    // 一次射幾顆就挑最近的幾隻，各打一隻（靈魂連射）；怪比魂彈少時多的照順序再打一輪 —— 卡上寫多射幾顆就真的多射，
    // 只剩首領一隻時也一樣（只打不同的怪的話，打首領時連射等於沒拿）
    const n = 1 + blessVal('soulVolley');
    const range = mageBoltRange(), rSq = range * range;
    boltTargets.length = 0;
    monsterGrid.forEachInRadius(center, range, m => {
        if (!m.isAlive) return;
        const d = distanceSq(center, m.pos);
        if (d <= rSq) boltTargets.push({ m, d });
    });
    if (!boltTargets.length) return false;
    if (boltTargets.length > n) boltTargets.sort((a, b) => a.d - b.d);
    const dmg = mageBoltDamage();
    for (let i = 0; i < n; i++) {
        const pr = getProjectileFromPool();
        pr.init(tip.x, tip.y, boltTargets[i % boltTargets.length].m, P.bolt, dmg, rareLv('mage') >= 1 ? soulSplitOwner : null);
        // 多發時扇形散開、一發時隨機偏一點，再由追蹤彎回目標：看起來是「放出去的魂」而不是直線射擊
        const spread = n > 1 ? (i / (n - 1) - 0.5) * SOUL_BOLT_FAN * 2 : randomInRange(-SOUL_BOLT_WOBBLE, SOUL_BOLT_WOBBLE);
        const c = Math.cos(spread), s = Math.sin(spread), d = pr.direction;
        pr.direction = { x: d.x * c - d.y * s, y: d.x * s + d.y * c };
        pr.homing = true;
        pr.mage = true;
        gameState.projectiles.push(pr);
    }
    spawnParticles(tip.x, tip.y, SOUL_BOLT_GLOW, 5, 70, 0.3, 2.5);
    return true;
}
// 給「主角在不在都可能呼叫」的地方（吸血、回血類的祝福）；主角在時就是 gameState.player.heal
export function healHero(amount) { return gameState.player ? gameState.player.heal(amount) : 0; }
export class Player extends GameObject {
    constructor(x, y) {
        const config = CONFIG.player, H = classDef().hero;
        super(x, y, config.radius, config.color, H.imageName, config.imgScaleMultiplier);
        this.maxHealth = H.baseHealth;
        this.currentHealth = this.maxHealth;
        this.moveSpeed = H.moveSpeed;
        this.hpTrail = 1;
        this.absorbGlow = 0;
        this.boltT = 0;
        this.castGlow = 0;
    }
    // 法杖頂端（世界座標）：靈魂彈從這裡射出、施法時這裡閃光。圖朝右時杖在右手邊，朝左就鏡像
    staffTip() {
        return { x: this.pos.x + this.facingDirection * this.imageWidth * MAGE_STAFF_TIP_X, y: this.pos.y - this.imageHeight * MAGE_STAFF_TIP_Y };
    }
    shootBolt(deltaTime) {
        this.boltT -= deltaTime;
        if (this.boltT > 0) return;
        if (!castSoulVolley(this.pos, this.staffTip())) return;
        this.boltT = CONFIG.player.boltInterval;
        this.castGlow = 1;
        Sfx.play('mageBolt');
    }
    update(deltaTime, moveVec) {
        if (!this.isAlive) return;
        this.tickFlash(deltaTime);
        const ratio = this.currentHealth / this.maxHealth;
        this.hpTrail = ratio > this.hpTrail ? ratio : Math.max(ratio, this.hpTrail - PLAYER_HP_TRAIL_SPEED * deltaTime);
        this.absorbGlow = Math.max(0, this.absorbGlow - ABSORB_GLOW_DECAY * deltaTime);
        const cls = classDef();
        this.moveSpeed = cls.hero.moveSpeed * (1 + metaVal('moveSpeed')) * (cls.heroSpeedMult ? cls.heroSpeedMult() : 1);
        this.castGlow = Math.max(0, this.castGlow - CAST_GLOW_DECAY * deltaTime);
        const moveX = moveVec.x * this.moveSpeed * deltaTime;
        const moveY = moveVec.y * this.moveSpeed * deltaTime;
        this.pos.x += moveX;
        this.pos.y += moveY;

        this.updateFacingDirection(moveVec.x);
        classDef().attack(this, deltaTime);
    }
    // 主角回血一律走這裡（受傷走 takeDamage）：補不超過最大血量；補滿以上的部分交給職業的 onHeroOverheal（吸血鬼伯爵夫人）。
    // 回傳實際補了多少
    heal(amount) {
        if (!this.isAlive || amount <= 0) return 0;
        const room = this.maxHealth - this.currentHealth;
        const healed = Math.min(room, amount);
        this.currentHealth += healed;
        const cls = classDef();
        if (amount > room && cls.onHeroOverheal) cls.onHeroOverheal(amount - room);
        return healed;
    }
    // source：打這一下的怪（毒池則是丟毒的那隻），陣亡畫面要寫是誰殺的
    takeDamage(amount, source = null) {
        if (!this.isAlive || gameState.reviveShield > 0 || duelSettling()) return;
        // 單一下傷害封頂：滿血不會被一下秒掉（後期精英腐屍一爆就超過法師血量），死亡要來自看得到的壓力
        const cls = classDef();
        if (cls.blockHeroHit && cls.blockHeroHit(this, source)) return;
        if (cls.heroDamageTakenMult) amount *= cls.heroDamageTakenMult();
        if (gameState.wardTimer > 0) amount *= ALTAR_EFFECTS.ward.mult;
        this.loseHealth(amount, source, true);
    }
    // 抽血（首領的索命倒數）：不是被打中，閃避、減傷、金鐘、復活後的護身都擋不住，也不觸發被打中的反應（斷連擊、借力）。
    // 擋得住的話，減傷疊得夠厚的打法（硬功、吸血）可以一直拖下去，倒數就沒有意義
    drain(amount, source) {
        if (this.isAlive) this.loseHealth(amount, source, false);
    }
    loseHealth(amount, source, hit) {
        const cls = classDef();
        const lost = Math.min(amount, this.maxHealth * heroHitCap(PLAYER_MAX_HIT_RATIO, HERO_HIT_CAP_MAX.any), this.currentHealth);
        this.currentHealth -= lost;
        if (hit && cls.onHeroHurt && lost > 0) cls.onHeroHurt(lost / this.maxHealth, source);
        this.currentHealth = Math.max(0, Math.round(this.currentHealth));
        if (lost > 0) recordHeroHit(lost / this.maxHealth, source, this.currentHealth / this.maxHealth);
        const run = gameState.run;
        if (hit) { run.hits++; run.flags.waveHit = true; }
        run.minHp = Math.min(run.minHp, this.currentHealth / this.maxHealth);
        this.hitFlash = CONFIG.visuals.hitFlashDuration;
        gameState.hurtFlash = CONFIG.visuals.hurtFlashDuration;
        addShake(4);
        Sfx.play('hurt');
        // 首領戰裡倒下不是真的死（最終首領除外）：算這場輸，不動用復活
        if (this.currentHealth <= 0 && !(cls.preventDeath && cls.preventDeath()) && !duelCatchesDeath() && !this.revive()) {
            gameState.killedBy = source;
            this.die();
        }
        updateUI();
    }
    // 局外的「倒下復活」：倒下時用掉一次，血回一半、把身邊的怪推開，幾秒內不會再受傷
    revive() {
        if (!(gameState.revivesLeft > 0)) return false;
        gameState.revivesLeft--;
        this.currentHealth = Math.round(this.maxHealth * REVIVE_HP);
        gameState.reviveShield = REVIVE_SHIELD_SECONDS;
        for (const m of gameState.monsters) {
            const dx = m.pos.x - this.pos.x, dy = m.pos.y - this.pos.y, d = Math.hypot(dx, dy);
            if (!m.isAlive || d > REVIVE_PUSH_RADIUS || d === 0) continue;
            m.pos.x += dx / d * REVIVE_PUSH_DIST;
            m.pos.y += dy / d * REVIVE_PUSH_DIST;
        }
        gameState.visualEffects.push(new NovaEffect({ x: this.pos.x, y: this.pos.y }, REVIVE_PUSH_RADIUS, REVIVE_EFFECT_COLORS));
        showBanner({ text: META_UPGRADES.revive.name, sub: '倒下了，又站了起來', color: '#FFE082', life: CONFIG.wave.bannerDuration, icon: 'revive' });
        addShake(10);
        Sfx.play('victory');
        return true;
    }
    draw(ctx) {
        const cls = classDef();
        if (this.isAlive && cls.drawHeroUnder) cls.drawHeroUnder(ctx, this);
        if (this.isAlive && this.absorbGlow > 0) {
            const g = 70 + this.absorbGlow * 20;
            ctx.globalAlpha = Math.min(1, this.absorbGlow) * 0.75;
            ctx.drawImage(getOrbGlow(),this.pos.x - g / 2, this.pos.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
        const alpha = this.isAlive && cls.heroAlpha ? cls.heroAlpha() : 1;
        if (alpha < 1) ctx.globalAlpha = alpha;
        super.draw(ctx);
        ctx.globalAlpha = 1;
        if (this.isAlive && cls.drawHeroOver) cls.drawHeroOver(ctx, this);
        // 施法瞬間杖頭亮一下
        if (this.isAlive && this.castGlow > 0) {
            const tip = this.staffTip(), g = CAST_GLOW_SIZE * (0.6 + 0.4 * this.castGlow);
            ctx.globalAlpha = this.castGlow;
            ctx.drawImage(getGlowSprite(SOUL_BOLT_GLOW), tip.x - g / 2, tip.y - g / 2, g, g);
            ctx.globalAlpha = 1;
        }
    }
    // 法師的血條一直貼在腳下：眼睛本來就盯著法師，不用另外去看角落
    drawHealthBar(ctx) {
        if (!this.isAlive) return;
        ctx.globalAlpha = 1;
        const w = 38, h = 6;
        const x = this.pos.x - w / 2, y = this.pos.y + this.imageHeight * 0.5 + 1;
        const ratio = Math.max(0, this.currentHealth / this.maxHealth);
        ctx.fillStyle = 'rgba(14, 10, 20, 0.85)';
        roundRect(x - 1.5, y - 1.5, w + 3, h + 3, 3);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        if (this.hpTrail > ratio) ctx.fillRect(x, y, w * this.hpTrail, h);
        const low = ratio <= PLAYER_HP_LOW;
        ctx.fillStyle = ratio > 0.5 ? '#66BB6A' : (low ? '#EF5350' : '#FFCA28');
        if (low) ctx.globalAlpha = 0.6 + 0.4 * Math.sin(worldTime * 1000 / 90);
        ctx.fillRect(x, y, w * ratio, h);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.fillRect(x, y, w * ratio, h * 0.4);
        const cls = classDef();
        if (cls.drawHero) cls.drawHero(ctx, this);
    }
    die() {
        this.isAlive = false;
        gameState.gameOver = true;
        Sfx.play('gameover');
        showGameOver();
    }
    getSummonPosition() {
        const direction = normalizeVector(getMoveVector());
        const spawnDist = (this.imageWidth ? this.imageWidth / 2 : this.radius) + 15;
        let spawnX, spawnY;
        if (direction.x !== 0 || direction.y !== 0) {
            spawnX = this.pos.x - direction.x * spawnDist;
            spawnY = this.pos.y - direction.y * spawnDist;
        } else {
            spawnX = this.pos.x - this.facingDirection * spawnDist;
            spawnY = this.pos.y;
        }

        return { x: spawnX + randomInRange(-SUMMON_SPAWN_JITTER, SUMMON_SPAWN_JITTER), y: spawnY + randomInRange(-SUMMON_SPAWN_JITTER, SUMMON_SPAWN_JITTER) };
    }
}

export class SummonUnit extends GameObject {
    constructor(x, y, config, level, playerTransform) {
        super(x, y, config.radius, config.color, config.imageName, config.imgScaleMultiplier);
        this.config = config;
        this.playerTransform = playerTransform;
        this.level = level;
        this.attackCooldown = 0;
        this.target = null;
        this.isReturning = false;
        this.applyLevelStats();
        this.currentHealth = this.maxHealth;
        this.wanderTimer = randomInRange(config.wanderIntervalMin * 0.5, config.wanderIntervalMax * 0.5);
        this.wanderTargetPos = { ...this.pos };
        this.isWandering = false;
        this.buffedMoveSpeedMultiplier = 1.0;
        this.buffedAttackSpeedMultiplier = 1.0;

        if (this.config.type === 'Wraith') {
            this.isRetreatingToPlayer = false;
        }
        if (this.config.type === 'EyeMonster') {
            this.isRetreatingFromMonster = false;
        }
    }

    // 拿到祝福時重算數值，血量照比例保留
    refreshStats() {
        const ratio = this.maxHealth > 0 ? this.currentHealth / this.maxHealth : 1;
        this.computeStats();
        this.currentHealth = Math.max(1, Math.round(this.maxHealth * ratio));
    }

    applyLevelStats() {
        this.computeStats();
        this.applyLevelHealthGain();
    }

    computeStats() {
        const type = this.config.type;
        const multiplier = 1 + this.level * this.config.upgradeBonus;
        this.maxHealth = Math.round(this.config.baseHealth * multiplier * (1 + blessVal('boneArmor')) * (1 + classMeta('summonHp')));
        let attack = (this.config.baseAttack > 0) ? (this.config.baseAttack * multiplier) : 0;
        this.attack = attack;
        this.attackSpeed = this.config.attackSpeed;
        this.moveSpeed = this.config.moveSpeed * (type === 'SkeletonWarrior' ? 1 + blessVal('swiftBones') : 1);

        if (this.config.type === 'EyeMonster') {
            this.attackRange = this.config.attackRange + this.level * this.config.attackRangeUpgrade;
        } else {
            this.attackRange = this.config.attackRange;
        }
        this.attackRangeSq = this.attackRange * this.attackRange;

        if (this.config.type === 'Wraith') {
            this.slowRadius = Math.min(this.config.slowRadiusMax, this.config.slowRadiusBase + (this.level * this.config.slowRadiusUpgrade)) * (1 + blessVal('wraithReach'));
            this.slowAmount = this.config.slowAmountBase + (this.level * this.config.slowAmountUpgrade);
            this.slowAmount = Math.min(this.slowAmount, this.config.slowAmountMax);
            this.slowRadiusSq = this.slowRadius * this.slowRadius;
            this.buffRadius = this.slowRadius;
            this.buffRadiusSq = this.slowRadiusSq;
        } else {
            this.slowRadius = 0;
            this.slowAmount = 0;
            this.buffRadius = 0;
            this.buffRadiusSq = 0;
        }

        this.tint = null;
        this.tintStrength = 0;
        this.drawScale = 1;
        // 傳說「巨骨」召出來的巨人：算在數值裡，選別的祝福重算時才不會被洗掉
        if (this.giant) {
            this.maxHealth *= GIANT_STAT_MULT;
            this.attack *= GIANT_STAT_MULT;
            this.drawScale *= GIANT_SCALE_MULT;
        }

        this.maxHealth = Math.round(this.maxHealth);
    }

    applyLevelHealthGain() {
        if (this.currentHealth > 0 && this.level > 0 && this.config.upgradeBonus > 0) {
            const healthGainPerLevel = Math.round(this.config.baseHealth * this.config.upgradeBonus);
            if (healthGainPerLevel > 0) {
                this.currentHealth += healthGainPerLevel;
            }
        }
        this.currentHealth = Math.round(Math.min(this.currentHealth, this.maxHealth));
    }

    healFromDamage(dealt) {
        const ls = blessVal('lifesteal');
        if (ls > 0 && this.isAlive) this.currentHealth = Math.min(this.maxHealth, this.currentHealth + dealt * ls);
    }

    update(deltaTime, monsters, otherSummons, player) {
        if (!this.isAlive) return;
        this.tickFlash(deltaTime);

        this.applyWraithBuff();

        if (this.attackCooldown > 0) { this.attackCooldown -= deltaTime * (gameState.frenzyTimer > 0 ? CONFIG.nova.frenzyAttackRate : 1); }

        if (this.config.type === 'EyeMonster') {
            this.isRetreatingFromMonster = monsterGrid.anyWithin(this.pos, this.config.retreatCheckDistance);
        } else {
            this.isRetreatingFromMonster = false;
        }

        if (this.config.type === 'Wraith') {
            // 只退回大軍的範圍裡：一路退到法師身邊的話，光環全縮在中間，外圈打架的骷髏都罩不到
            const r = armyRadius();
            this.isRetreatingToPlayer = distanceSq(this.pos, this.playerTransform.pos) > r * r && monsterGrid.anyWithinShared(this.pos, this.slowRadius);
            if (this.isRetreatingToPlayer) {
                this.target = null;
                this.isReturning = false;
            }
        }

        const searchR = summonSearchRadius(this.config);
        if (this.target && (!this.target.isAlive || distanceSq(this.pos, this.target.pos) > searchR * searchR * 1.5)) {
            this.target = null;
        }

        // 附近沒怪時不用每格重找（閒著的大軍每格掃一次很貴），每 TARGET_SEARCH_FRAMES 格找一次
        if (this.searchSlot === undefined) this.searchSlot = nextAvoidSlot() % TARGET_SEARCH_FRAMES;
        const searchThisFrame = (frameNo + this.searchSlot) % TARGET_SEARCH_FRAMES === 0;
        if (!this.target && searchThisFrame && !this.isRetreatingFromMonster && !this.isRetreatingToPlayer) {
            if (this.config.type === 'EyeMonster') {
                this.target = this.findBestTarget(monsters, otherSummons);
                if (this.target) eyeTargetCounts.set(this.target, (eyeTargetCounts.get(this.target) || 0) + 1);
            } else if (this.config.type !== 'Wraith') {
                this.target = this.findNearestMonster();
            }
            if (this.target) {
                this.isReturning = false;
                this.isWandering = false;
            }
        }

        if (!this.target && !this.isRetreatingFromMonster && !this.isRetreatingToPlayer) {
            const distToPlayerSq = distanceSq(this.pos, this.playerTransform.pos);
            const returnDist = this.idleReturnDist();
            const returnDistSq = returnDist * returnDist;
            if (distToPlayerSq > returnDistSq * 1.5) {
                this.isReturning = true;
                this.isWandering = false;
            }
            else if (this.isReturning && distToPlayerSq < returnDistSq * 0.8) {
                this.isReturning = false;
            }
        } else if (this.target || this.isRetreatingFromMonster || this.isRetreatingToPlayer) {
            this.isReturning = false;
        }

        let moveDirection = { x: 0, y: 0 };
        let currentMoveSpeed = this.moveSpeed * this.buffedMoveSpeedMultiplier;
        // 地圖無限大、法師比多數召喚物快：離太遠就加速追上，遠到出了畫面就直接傳送回身邊，
        // 不然法師一路往前走，大軍會被甩在後面、法師一個人被圍
        const distToPlayerSq = distanceSq(this.pos, this.playerTransform.pos);
        if (distToPlayerSq > SUMMON_TELEPORT_DIST * SUMMON_TELEPORT_DIST && !inView(this.pos)) {
            const p = getRandomSpawnPosNearPlayer(SUMMON_TELEPORT_SCATTER);
            this.pos.x = p.x; this.pos.y = p.y;
            this.target = null;
            if (gameState.particles.length < particleCap()) spawnParticles(p.x, p.y, '#7E57C2', 4, 50, 0.4);
        } else if (distToPlayerSq > SUMMON_CATCHUP_DIST * SUMMON_CATCHUP_DIST && !this.target) {
            currentMoveSpeed *= SUMMON_CATCHUP_MULT;
        }
        let isIdle = true;
        let moveX, moveY;


        if (this.isRetreatingFromMonster && this.config.type === 'EyeMonster') {
            isIdle = false;
            const directionToPlayer = normalizeVector({ x: this.playerTransform.pos.x - this.pos.x, y: this.playerTransform.pos.y - this.pos.y });
            moveDirection = directionToPlayer;
            currentMoveSpeed *= this.config.retreatSpeedFactor;
            this.target = null;
        } else if (this.isRetreatingToPlayer && this.config.type === 'Wraith') {
            isIdle = false;
            const directionToPlayer = normalizeVector({ x: this.playerTransform.pos.x - this.pos.x, y: this.playerTransform.pos.y - this.pos.y });
            moveDirection = directionToPlayer;
            currentMoveSpeed *= this.config.retreatSpeedFactor;
        }
        else if (this.target) {
            isIdle = false;
            const targetDistSq = distanceSq(this.pos, this.target.pos);
            const engageRangeSq = this.attackRangeSq;
            if (targetDistSq > engageRangeSq * 0.95) {
                moveDirection = normalizeVector({ x: this.target.pos.x - this.pos.x, y: this.target.pos.y - this.pos.y });
            } else {
                moveDirection = { x: 0, y: 0 };
            }
        }
        else if (this.isReturning) {
            isIdle = false;
            const playerPos = this.playerTransform.pos;
            const distToPlayerSq = distanceSq(this.pos, playerPos);
            const returnDist = this.idleReturnDist();
            const returnThresholdSq = returnDist * returnDist;
            if (distToPlayerSq > returnThresholdSq * 0.5) {
                moveDirection = normalizeVector({ x: playerPos.x - this.pos.x, y: playerPos.y - this.pos.y });
            } else {
                this.isReturning = false;
                moveDirection = { x: 0, y: 0 };
            }
        }

        const avoidanceVector = this.cachedAvoidance(player);

        let finalMove = { x: moveDirection.x * currentMoveSpeed, y: moveDirection.y * currentMoveSpeed };

        const isActivelyMoving = this.target || this.isRetreatingFromMonster || this.isRetreatingToPlayer;
        if (!isActivelyMoving && (this.isReturning || this.isWandering)) {
            finalMove.x = finalMove.x * 0.5 + avoidanceVector.x;
            finalMove.y = finalMove.y * 0.5 + avoidanceVector.y;
        } else {
            finalMove.x += avoidanceVector.x;
            finalMove.y += avoidanceVector.y;
        }
        // 閒著時一直輕輕往法師拉、再被彼此推開：大軍以法師為中心散成一圈。
        // 不拉的話法師走一段之後兵全拖在後面，前方空著 —— 怪挑最近的打，迎面來的就全打法師。
        // 分層（見 eyeZoneRadius）：骷髏在眼魔區裡就往外走，眼魔在眼魔區外就加速往內走
        if (this.config.idleSpacing && !isActivelyMoving) {
            const pp = this.playerTransform.pos, dx = pp.x - this.pos.x, dy = pp.y - this.pos.y, d = Math.hypot(dx, dy);
            if (d > 1) {
                const type = this.config.type, inEyeZone = d < eyeZoneRadius();
                const pull = type === 'SkeletonWarrior' && inEyeZone ? -SKEL_LEAVE_EYE_ZONE_SPEED
                    : type === 'EyeMonster' && !inEyeZone ? EYE_GATHER_SPEED : IDLE_PULL_SPEED;
                finalMove.x += dx / d * pull; finalMove.y += dy / d * pull;
            }
        }


        moveX = finalMove.x * deltaTime;
        moveY = finalMove.y * deltaTime;

        if (Math.abs(moveX) > 0.01 || Math.abs(moveY) > 0.01) {
            this.pos.x += moveX;
            this.pos.y += moveY;
            isIdle = false;
            this.updateFacingDirection(moveX);
        }


        if (isIdle && !this.isReturning) {
            this.wanderTimer -= deltaTime;
            if (this.wanderTimer <= 0) {
                this.isWandering = true;
                const angle = Math.random() * Math.PI * 2;
                const distance = Math.random() * this.config.wanderRadius;
                this.wanderTargetPos.x = this.pos.x + Math.cos(angle) * distance;
                this.wanderTargetPos.y = this.pos.y + Math.sin(angle) * distance;
                this.wanderTimer = randomInRange(this.config.wanderIntervalMin, this.config.wanderIntervalMax);
            }
            if (this.isWandering) {
                const distToWanderTargetSq = distanceSq(this.pos, this.wanderTargetPos);
                if (distToWanderTargetSq > 5 * 5) {
                    const wanderDir = normalizeVector({ x: this.wanderTargetPos.x - this.pos.x, y: this.wanderTargetPos.y - this.pos.y });
                    const wanderSpeed = this.moveSpeed * this.config.wanderSpeedFactor * this.buffedMoveSpeedMultiplier;
                    const wanderAvoidance = this.cachedAvoidance(player);
                    const wanderMoveX = (wanderDir.x * wanderSpeed + wanderAvoidance.x * 0.5) * deltaTime;
                    const wanderMoveY = (wanderDir.y * wanderSpeed + wanderAvoidance.y * 0.5) * deltaTime;
                    this.pos.x += wanderMoveX;
                    this.pos.y += wanderMoveY;
                    this.updateFacingDirection(wanderMoveX);
                } else {
                    this.isWandering = false;
                }
            }
        } else {
            this.isWandering = false;
        }

        if (this.attackCooldown <= 0 && !this.isRetreatingFromMonster) {
            if (this.config.type === 'Wraith') {
                if (monsterGrid.anyWithinShared(this.pos, this.slowRadius)) {
                    this.applySlowAura();
                    this.attackCooldown = 1.0 / this.attackSpeed;
                }
            }
            else if (this.target) {
                const targetDistSq = distanceSq(this.pos, this.target.pos);
                if (targetDistSq <= this.attackRangeSq) {
                    if (this.target.pos.x > this.pos.x + 1) this.facingDirection = 1;
                    else if (this.target.pos.x < this.pos.x - 1) this.facingDirection = -1;
                    this.attackTarget();
                }
            }
        }
    }

    // 閒著時離法師多遠就要走回來（見 eyeZoneRadius）：眼魔只能待在眼魔區，骷髏、怨靈是整支大軍的範圍
    idleReturnDist() {
        if (!this.config.idleSpacing) return this.config.returnDistance;
        return Math.max(this.config.returnDistance, this.config.type === 'EyeMonster' ? eyeZoneRadius() : armyRadius());
    }
    // 這一刻要跟別人保持的距離：閒著時用 idleSpacing（見 IDLE_SPREAD_PER_UNIT）
    avoidRadius() {
        return !this.target && this.config.idleSpacing ? Math.max(this.config.avoidanceRadius, this.config.idleSpacing) : this.config.avoidanceRadius;
    }

    cachedAvoidance(player) {
        if (this.avoidSlot === undefined) this.avoidSlot = nextAvoidSlot() % AVOID_RECALC_FRAMES;
        if (!this.avoidCache || (frameNo + this.avoidSlot) % AVOID_RECALC_FRAMES === 0) {
            this.avoidCache = this.avoidOverlap(player);
        }
        return this.avoidCache;
    }

    avoidOverlap(player) {
        let totalPushX = 0;
        let totalPushY = 0;
        const myAvoidanceRadius = this.avoidRadius();
        const myAvoidanceForce = this.config.avoidanceForce * (!this.target && this.config.idleSpacing ? IDLE_AVOID_FORCE_MULT : 1);

        let neighbors = 0;
        const eyeSlipsPast = this.config.type === 'EyeMonster' && !this.target && this.config.idleSpacing;
        summonGrid.forEachNearCenterFirst(this.pos, other => {
            if (other !== this && other.isAlive) {
                // 怨靈跟怨靈在下面另外推
                if (this.config.wraithSpacing && other.config.wraithSpacing) return false;
                // 閒著的眼魔不被骷髏擋：才穿得過外圈的骷髏回到中間（骷髏那邊照樣會被眼魔推開）
                if (eyeSlipsPast && other.config.type === 'SkeletonWarrior') return false;
                const currentAvoidanceRadius = Math.max(myAvoidanceRadius, other.config.avoidanceRadius);

                // 只看周圍 3×3 格，超過一格邊長的鄰居會時有時無（推一下、停一下地抖）
                const combinedAvoidanceRadius = Math.min(currentAvoidanceRadius, GRID_CELL);
                const combinedAvoidanceRadiusSq = combinedAvoidanceRadius * combinedAvoidanceRadius;

                const dSq = distanceSq(this.pos, other.pos);
                if (dSq < combinedAvoidanceRadiusSq && dSq > 0.01) {
                    const distance = Math.sqrt(dSq);
                    const pushDirectionX = (this.pos.x - other.pos.x) / distance;
                    const pushDirectionY = (this.pos.y - other.pos.y) / distance;
                    const pushStrength = (1.0 - (distance / combinedAvoidanceRadius)) * (1.0 - (distance / combinedAvoidanceRadius));
                    totalPushX += pushDirectionX * pushStrength * myAvoidanceForce;
                    totalPushY += pushDirectionY * pushStrength * myAvoidanceForce;
                    if (++neighbors >= MAX_AVOID_NEIGHBORS) return true;
                }
            }
            return false;
        });
        // 怨靈之間隔得比別的兵遠：光環各自展開、蓋住大軍四周，不會全疊在同一塊。
        // 這個距離比一格邊長大，從只放怨靈的格子找（怨靈少，找得起）
        const ws = this.config.wraithSpacing && wraithSpread(this.config.wraithSpacing, this.slowRadius);
        if (ws) wraithGrid.forEachInRadius(this.pos, ws, other => {
            if (other === this || !other.isAlive) return false;
            const dSq = distanceSq(this.pos, other.pos);
            if (dSq < ws * ws && dSq > 0.01) {
                const distance = Math.sqrt(dSq), k = (1 - distance / ws) ** 2;
                totalPushX += (this.pos.x - other.pos.x) / distance * k * myAvoidanceForce;
                totalPushY += (this.pos.y - other.pos.y) / distance * k * myAvoidanceForce;
            }
            return false;
        });

        if (player && player.isAlive && this.config.playerAvoidanceForce) {
            const combinedAvoidanceRadius = myAvoidanceRadius + CONFIG.player.avoidanceRadius;
            const playerAvoidanceRadiusSq = combinedAvoidanceRadius * combinedAvoidanceRadius;
            const dSqPlayer = distanceSq(this.pos, player.pos);

            if (dSqPlayer < playerAvoidanceRadiusSq && dSqPlayer > 0.01) {
                const distancePlayer = Math.sqrt(dSqPlayer);
                const pushDirectionXPlayer = (this.pos.x - player.pos.x) / distancePlayer;
                const pushDirectionYPlayer = (this.pos.y - player.pos.y) / distancePlayer;
                const pushStrengthPlayer = (1.0 - (distancePlayer / combinedAvoidanceRadius)) * (1.0 - (distancePlayer / combinedAvoidanceRadius));
                totalPushX += pushDirectionXPlayer * pushStrengthPlayer * this.config.playerAvoidanceForce;
                totalPushY += pushDirectionYPlayer * pushStrengthPlayer * this.config.playerAvoidanceForce;
            }
        }

        const maxAvoidanceSpeed = 180;
        const avoidanceMagSq = totalPushX * totalPushX + totalPushY * totalPushY;
        if (avoidanceMagSq > maxAvoidanceSpeed * maxAvoidanceSpeed) {
            const scale = maxAvoidanceSpeed / Math.sqrt(avoidanceMagSq);
            totalPushX *= scale;
            totalPushY *= scale;
        }

        return { x: totalPushX, y: totalPushY };
    }


    findNearestMonster() {
        return monsterGrid.nearestShared(this.pos, summonSearchRadius(this.config));
    }

    // 腳下的光環有多大（0 = 沒有）：怨靈的光環，或拿了「怨骨」的骷髏身上那圈。光環圖層照這個畫（見 sprites.js 的 renderAuraLayer）
    auraRadius() { return 0; }
    drawAura(g, scale, offsetX, offsetY) {
        const r = this.auraRadius();
        if (!this.isAlive || !r) return;
        if (!inView(this.pos) && !inView({ x: this.pos.x + r, y: this.pos.y }) && !inView({ x: this.pos.x - r, y: this.pos.y })) return;
        const d = r * 2 * scale;
        g.drawImage(getAuraSprite(CONFIG.wraith.auraColor, r * scale, this.radius * 0.5 * scale), (this.pos.x - r - offsetX) * scale, (this.pos.y - r - offsetY) * scale, d, d);
    }

    // 怨靈附近的骷髏移速加倍、眼魔攻速加倍
    applyWraithBuff() {
        this.buffedMoveSpeedMultiplier = 1.0;
        this.buffedAttackSpeedMultiplier = 1.0;
        const type = this.config.type;
        if (type === 'Wraith') return;
        const buffed = wraithGrid.forEachInRadius(this.pos, gameState.wraithBuffRadius, w =>
            w.isAlive && distanceSq(this.pos, w.pos) <= w.buffRadiusSq);
        if (!buffed) return;
        if (type === 'SkeletonWarrior') this.buffedMoveSpeedMultiplier = this.config.wraithBuffMoveSpeedMultiplier;
        else if (type === 'EyeMonster') this.buffedAttackSpeedMultiplier = this.config.wraithBuffAttackSpeedMultiplier;
    }

    findBestTarget() {
        let potentialTargets = [];
        monsterGrid.forEachInRadius(this.pos, this.attackRange, m => {
            if (m.isAlive && distanceSq(this.pos, m.pos) <= this.attackRangeSq) potentialTargets.push(m);
        });


        if (potentialTargets.length === 0) {
            return this.findNearestMonster();
        }

        let targetCounts = {};
        potentialTargets.forEach(pt => targetCounts[pt.id] = eyeTargetCounts.get(pt) || 0);

        let minCount = Infinity;
        potentialTargets.forEach(pt => {
            minCount = Math.min(minCount, targetCounts[pt.id]);
        });

        let bestCandidates = potentialTargets.filter(pt => targetCounts[pt.id] === minCount);

        if (bestCandidates.length === 1) {
            return bestCandidates[0];
        }

        if (bestCandidates.length > 1) {
            let closestTarget = null;
            let minDistSq = Infinity;
            bestCandidates.forEach(candidate => {
                const dSq = distanceSq(this.pos, candidate.pos);
                if (dSq < minDistSq) {
                    minDistSq = dSq;
                    closestTarget = candidate;
                }
            });
            return closestTarget;
        }

        return potentialTargets[0] || null;
    }

    attackTarget() {
        if (!this.target || !this.target.isAlive) return;

        const currentAttackDamage = Math.round(this.attack);

        if (this.config.type === 'EyeMonster') {
            const targets = [this.target];
            const extra = blessVal('splitGaze');
            if (extra > 0) {
                const others = [];
                monsterGrid.forEachInRadius(this.pos, this.attackRange, m => {
                    if (m.isAlive && m !== this.target && distanceSq(this.pos, m.pos) <= this.attackRangeSq) others.push(m);
                });
                others.sort((a, b) => distanceSq(this.pos, a.pos) - distanceSq(this.pos, b.pos));
                for (let i = 0; i < extra; i++) targets.push(others[i] || this.target);
            }
            const bounces = bl('ricochet') ? BLESSINGS.ricochet.per : 0;
            const blast = bl('eyeBlast') > 0;
            targets.forEach(t => {
                const projectile = getProjectileFromPool();
                projectile.init(this.pos.x, this.pos.y, t, this.config, currentAttackDamage, this, bounces, blast);
                gameState.projectiles.push(projectile);
            });
            if (rareLv('eye') >= 1) {
                // 每隻從隨機的計數起跳：同時補出來的幾隻才不會三道光束一起射
                this.rayCount = (this.rayCount ?? Math.floor(Math.random() * EYE_RAY_EVERY)) + 1;
                if (this.rayCount % EYE_RAY_EVERY === 0) fireDeathRay(this, this.target, currentAttackDamage * EYE_RAY_DAMAGE);
            }
        } else if (this.config.type === 'SkeletonWarrior') {
            const mainTarget = this.target;
            let dmg = currentAttackDamage;
            mainTarget.takeDamage(dmg);
            this.healFromDamage(dmg);
            // 挑釁：還沒被別人嘲諷的才搶得過來（戰士重盾兵、刺客殘影那些不會被骷髏蓋掉）
            if (bl('boneTaunt') && mainTarget.isAlive && !(mainTarget.tauntT > 0)) mainTarget.taunt(this, boneTauntTime());
            // 稀有祝福「斬首」：砍完還剩一點血的直接倒下（直接倒，不經過受傷減免：骨盾衛兵的盾陣也擋不住）。
            // 首領也砍得倒（只有最後一階段的血會低到門檻），但護甲還在時砍不穿
            if (rareLv('skel') >= 1 && mainTarget.isAlive && mainTarget.currentHealth <= mainTarget.maxHealth * SKEL_EXECUTE_HP) {
                gameState.visualEffects.push(new ExecuteEffect(mainTarget.pos, mainTarget.pos.x >= this.pos.x ? 1 : -1));
                spawnParticles(mainTarget.pos.x, mainTarget.pos.y, EXECUTE_COLORS.shard, EXECUTE_SHARDS, 120, 0.45, 3);
                mainTarget.currentHealth = 0;
                mainTarget.die();
            }
            if (bl('boneThrow') && (this.boneSwings = (this.boneSwings || 0) + 1) >= boneThrowEvery()) this.throwBone(currentAttackDamage);
            const splash = blessVal('cleave');
            if (splash > 0) {
                const splashDmg = Math.round(dmg * splash);
                const R = cleaveRadius(), rSq = R * R;
                monsterGrid.forEachInRadius(mainTarget.pos, R, m => {
                    if (m !== mainTarget && m.isAlive && distanceSq(mainTarget.pos, m.pos) <= rSq) m.takeDamage(splashDmg);
                });
            }
            const effect = getVisualEffectFromPool(SlashEffect);
            if (effect) {
                // 有橫掃時刀光跟著波及範圍變大
                effect.init(this.pos, this.target.pos, splash > 0 ? cleaveRadius() * CLEAVE_ARC_SHARE : undefined);
                gameState.visualEffects.push(effect);
            }
        }
        let cooldownDuration = 1.0 / this.attackSpeed;
        if (this.config.type === 'EyeMonster') {
            cooldownDuration /= this.buffedAttackSpeedMultiplier;
        }
        this.attackCooldown = cooldownDuration;
    }

    // 擲骨：挑 minDist 外最近的一隻（貼身的刀就砍得到）；遠處沒有怪就砸眼前這隻（只剩一隻首領時這張卡才不會整張沒用）
    throwBone(dmg) {
        const B = BONE_THROW, minSq = B.minDist * B.minDist, maxSq = B.range * B.range;
        let best = null, bd = Infinity;
        monsterGrid.forEachInRadius(this.pos, B.range, m => {
            const d = distanceSq(this.pos, m.pos);
            if (m.isAlive && d >= minSq && d <= maxSq && d < bd) { best = m; bd = d; }
        });
        if (!best) best = this.target && this.target.isAlive ? this.target : null;
        if (!best) return;
        this.boneSwings = 0;
        gameState.visualEffects.push(new ThrownBone(this.pos, best, Math.round(dmg * B.mult), B.flight, B.arc));
    }

    applySlowAura() {
        if (this.config.type !== 'Wraith') return;
        const frostDmg = this.auraDamage();
        monsterGrid.forEachInRadius(this.pos, this.slowRadius, monster => {
            if (monster.isAlive && distanceSq(this.pos, monster.pos) <= this.slowRadiusSq) {
                monster.applySlow(this.slowAmount, this.config.slowDuration);
                if (frostDmg) monster.takeDamage(frostDmg);
            }
        });
        if (bl('soulSeek')) releaseSoulWisps(this, Math.round(this.explosionDamage() * SOUL_SEEK.share));
    }


    takeDamage(amount) {
        if (!this.isAlive) return;
        // 舉盾：還有盾就整下擋掉
        if (this.shield > 0) {
            this.shield--;
            spawnParticles(this.pos.x, this.pos.y - this.imageHeight * 0.2, BONE_SHIELD_SPARK, 6, 70, 0.3, 2.5);
            return;
        }
        this.currentHealth -= amount;
        this.currentHealth = Math.max(0, Math.round(this.currentHealth));
        this.hitFlash = CONFIG.visuals.hitFlashDuration;
        if (this.currentHealth <= 0) {
            this.die();
        }
    }

    levelUp() {
        this.level++;
        this.applyLevelStats();
        updateUI();
    }

    die() {
        if (!this.isAlive) return;
        this.isAlive = false;
        onSummonDeath(this);
        spawnParticles(this.pos.x, this.pos.y, '#B0BEC5', 10, 70, 0.45);
        if (this.config.type === 'SkeletonWarrior' && bl('boneBurst')) boneBurst(this);
        switch (this.config.type) {
            case 'SkeletonWarrior': gameState.units.SkeletonWarrior.count--; break;
            case 'EyeMonster': gameState.units.EyeMonster.count--; break;
            case 'Wraith': break;
        }
        if (this.config.type !== 'Wraith') {
            updateUI();
        }
    }
}

// 一波打超過 OVERTIME_START 秒，場上的怪開始狂暴：之後每 OVERTIME_STEP 秒移動與攻擊再多 OVERTIME_GAIN。
// 沒有大軍的主角跑得比硬怪快、自己又磨不死牠時，會被追著繞圈好幾分鐘，不會死也打不完。
// 狂暴讓這種局一定分出結果；正常一波 20～90 秒，碰不到
const OVERTIME_START = 120;
const OVERTIME_STEP = 10;
const OVERTIME_GAIN = 0.1;
// 叫「怨氣沸騰」不叫狂暴：精英詞綴（腳下冒火）和大招的大軍狂暴（紫框）已經叫狂暴了。顏色也跟那兩個分開（深紅）
export const OVERTIME_NAME = '怨氣沸騰';
export const OVERTIME_COLOR = '#FF1744';
const OVERTIME_TEXT = '#FF8A80';      // 字用淺紅：深紅字在昏暗的戰場上讀不清楚
const OVERTIME_DEEP = 'rgba(120, 0, 20, 0.85)';
// 開始前幾秒在畫面上方倒數，最後 OVERTIME_BLINK 秒閃：讓玩家來得及收尾，不是突然變強
const OVERTIME_WARN = 15;
const OVERTIME_BLINK = 5;
const OVERTIME_HUD_Y = 58;            // 倒數／倍率那一行離狀態列頂多遠（避開首領血條）
const OVERTIME_BEAT_HZ = 1.3;         // 四周紅光跟著心跳脈動
const OVERTIME_VIGNETTE_MIN = 0.65;   // 剛開始的濃度，越沸騰越濃
// 怪背後紅光 × 圖寬、濃度：怪擠成一團時一隻隻的紅光會疊成一顆大紅球、看不清怪，所以小而淡
export const OVERTIME_GLOW_SCALE = 1.5;
export const OVERTIME_GLOW_ALPHA = 0.4;
const OVERTIME_EMBER_CHANCE = 0.05;   // 每隻畫面內的怪每格冒火星的機率
export const OVERTIME_SHAKE = 8;
export function overtimeMult() {
    // 首領戰打多久由場地塌陷管，不另外加壓
    if (gameState.betweenWaves || gameState.duel) return 1;
    const t = worldTime - gameState.overtimeFrom - OVERTIME_START;
    return t > 0 ? 1 + OVERTIME_GAIN * t / OVERTIME_STEP : 1;
}
// 心跳：一下重一下輕（0～1）
export function overtimeBeat() {
    const ph = (worldTime * OVERTIME_BEAT_HZ) % 1;
    const bump = (c, w) => Math.max(0, 1 - Math.abs(ph - c) / w);
    return Math.max(bump(0.1, 0.1), bump(0.32, 0.1) * 0.6);
}
// 怨氣沸騰的倒數／倍率那一行現在有沒有畫出來（左上角的狀態圖示要排到它下面）
export function overtimeShowing() {
    return appScreen === 'playing' && !gameState.betweenWaves && !!gameState.player && OVERTIME_START - (worldTime - gameState.overtimeFrom) <= OVERTIME_WARN;
}
export function drawOvertimeOverlay() {
    if (appScreen !== 'playing' || gameState.betweenWaves || !gameState.player) return;
    if (!overtimeShowing()) return;
    const left = OVERTIME_START - (worldTime - gameState.overtimeFrom);
    const W = view.cssW, y = hudTop + OVERTIME_HUD_Y;
    ctx.save();
    if (left > 0) {
        const blink = left < OVERTIME_BLINK ? 0.55 + 0.45 * Math.cos(worldTime * Math.PI * 4) : 1;
        ctx.globalAlpha = blink;
        drawIconLabel('overtime', `${OVERTIME_NAME} ${Math.ceil(left)}`, W / 2, y, 18, OVERTIME_TEXT);
        ctx.restore();
        return;
    }
    const lv = overtimeMult(), beat = overtimeBeat();
    const H = view.cssH;
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.62);
    g.addColorStop(0, 'rgba(120, 0, 20, 0)');
    g.addColorStop(1, OVERTIME_DEEP);
    ctx.globalAlpha = Math.min(1, OVERTIME_VIGNETTE_MIN + (lv - 1) * 0.6) * (0.7 + 0.3 * beat);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    // 橫幅（含剛跳出來的「怨氣沸騰」）還在的時候不畫倍率，兩行字會疊在一起
    if (gameState.banner) { ctx.restore(); return; }
    // 倍率跟著心跳微微放大：一直在漲，不是一次性的提示
    ctx.translate(W / 2, y);
    ctx.scale(1 + 0.08 * beat, 1 + 0.08 * beat);
    drawIconLabel('overtime', `怪物 ×${lv.toFixed(1)}`, 0, 0, 18, OVERTIME_TEXT);
    ctx.restore();
}
// 沸騰中，畫面內的怪往上冒火星
const OVERTIME_EMBER_RISE = 110;
const OVERTIME_EMBER_LIFE = 0.8;
const OVERTIME_EMBER_SIZE = 3;
export function spawnOvertimeEmbers() {
    if (overtimeMult() <= 1) return;
    const ps = gameState.particles;
    for (const m of gameState.monsters) {
        if (ps.length >= particleCap()) return;
        if (!m.isAlive || Math.random() > OVERTIME_EMBER_CHANCE || !inView(m.pos)) continue;
        ps.push({
            x: m.pos.x + randomInRange(-m.radius, m.radius), y: m.pos.y - m.imageHeight * 0.2,
            vx: randomInRange(-15, 15), vy: -OVERTIME_EMBER_RISE * (0.6 + Math.random() * 0.4),
            life: OVERTIME_EMBER_LIFE, maxLife: OVERTIME_EMBER_LIFE, color: Math.random() < 0.5 ? OVERTIME_COLOR : '#FFAB40', size: OVERTIME_EMBER_SIZE * (0.6 + Math.random() * 0.6),
        });
    }
}

// 這一波的怪出完、場上只剩最後幾隻時，整支大軍放大索敵範圍去追。
// 不然最後一隻停在所有召喚物的索敵範圍外（實測：墓地祭司隔著一隻怨靈站在法師 270 外，骷髏 150、眼魔 180、法師 150 都搆不到），波次永遠打不完
export const STRAGGLER_MAX = 3;
// 要小於 SUMMON_TELEPORT_DIST：追出去的召喚物不能被當成「落後太遠」傳送回法師身邊
export const STRAGGLER_SEARCH_RADIUS = 400;
function summonSearchRadius(config) {
    return gameState.straggling ? STRAGGLER_SEARCH_RADIUS : config.targetSearchRadius;
}
const SUMMON_CATCHUP_DIST = 140;
// 回到法師身邊的移動本來會再乘 0.5（見 update 的 isReturning 分支），所以倍率要夠大，最慢的怨靈才追得上法師
const SUMMON_CATCHUP_MULT = 3.2;
export const SUMMON_TELEPORT_DIST = 520;
const SUMMON_TELEPORT_SCATTER = 70;
// 兵種設定寫了 idleSpacing 的（亡靈法師的大軍）：沒有目標時兵跟兵、兵跟法師至少隔這麼遠，看起來是一支散開的隊伍、不是黏成一團。
// 只在閒著時放大：打架時照 avoidanceRadius 擠在怪身邊，不然近戰圍不住目標、打首領的輸出會掉。
// 可以待的範圍也跟著兵數放大：圓裡塞 N 隻、彼此隔 s，半徑約 s × √N × 這個係數（緊密排列約 0.53，留一點鬆）
const IDLE_SPREAD_PER_UNIT = 0.6;
// 閒著時往法師拉的速度（px/秒）：要比互相推開的力道小很多，兵之間的空隙才撐得住
const IDLE_PULL_SPEED = 18;
// 閒著時互相推開的力道再乘這個：被往法師拉的時候空隙才不會被擠掉（拉力小一點的話，走一段之後兵又會拖在後面）
const IDLE_AVOID_FORCE_MULT = 2;
// 閒著時三種兵分層站：眼魔最脆又打遠程，躲在最裡面；骷髏圍在眼魔外面擋怪；怨靈散開，光環罩住整支大軍。
// 眼魔區的半徑照眼魔隻數算（同上面的 √N 估法），骷髏排在它外面的環上，兩塊面積加起來就是整支大軍的半徑
const EYE_ZONE_PAD = 20;                 // 眼魔區外多留的空隙，骷髏不會貼著眼魔
const SKEL_LEAVE_EYE_ZONE_SPEED = 60;    // 骷髏站在眼魔區裡時往外走的速度（px/秒）
const EYE_GATHER_SPEED = 60;             // 眼魔在眼魔區外時往內走的速度（px/秒），要比 IDLE_PULL_SPEED 快才擠得回去
function eyeZoneRadius() {
    return CONFIG.eyeMonster.idleSpacing * Math.sqrt(gameState.units.EyeMonster.count) * IDLE_SPREAD_PER_UNIT + EYE_ZONE_PAD;
}
function armyRadius() {
    const ring = CONFIG.skeletonWarrior.idleSpacing * Math.sqrt(gameState.units.SkeletonWarrior.count) * IDLE_SPREAD_PER_UNIT;
    return Math.hypot(eyeZoneRadius(), ring);
}
// 怨靈彼此要隔多遠：N 隻平均鋪滿整支大軍的圓；最少 minSpacing，
// 最多兩個光環半徑（再遠光環之間就有空洞），也不超過冥鏈連得到的距離（鎖鏈才不會因為散開就斷掉）
function wraithSpread(minSpacing, auraRadius) {
    const fill = armyRadius() / (Math.sqrt(Math.max(1, gameState.units.Wraith.count)) * IDLE_SPREAD_PER_UNIT);
    return Math.min(Math.max(minSpacing, fill), auraRadius * 2, WRAITH_CHAIN_RANGE);
}
// 冒出來的位置加一點亂數：完全疊在同一點的兩隻推不開（推開的方向是兩點連線，距離 0 就沒有方向）
const SUMMON_SPAWN_JITTER = 6;

export class SkeletonWarrior extends SummonUnit {
    constructor(x, y, level, playerTransform) {
        super(x, y, CONFIG.skeletonWarrior, level, playerTransform);
        this.shield = bl('boneShield');
    }
    auraRadius() { return bl('grudgeBones') ? grudgeBonesRadius() : 0; }
    update(deltaTime, monsters, otherSummons, player) {
        super.update(deltaTime, monsters, otherSummons, player);
        // 怨骨：每隻的計時從亂數起跳，大軍不會同一格一起跳
        if (!this.isAlive || !bl('grudgeBones')) return;
        this.grudgeT = (this.grudgeT ?? Math.random() * GRUDGE_BONES.tick) - deltaTime;
        if (this.grudgeT > 0) return;
        this.grudgeT += GRUDGE_BONES.tick;
        const r = grudgeBonesRadius(), rSq = r * r, dmg = wraithAuraDamage(this.level), W = CONFIG.wraith;
        monsterGrid.forEachInRadius(this.pos, r, m => {
            if (!m.isAlive || distanceSq(this.pos, m.pos) > rSq) return;
            m.applySlow(W.slowAmountBase, W.slowDuration);
            if (dmg) m.takeDamage(dmg);
        });
    }
}
// 雙流派「怨骨」：骷髏身上的光環跟著怨域放大
function grudgeBonesRadius() { return CONFIG.wraith.slowRadiusBase * (1 + blessVal('wraithReach')) * GRUDGE_BONES.reach; }
// 橫掃的刀光半徑是波及範圍的幾成（整個範圍畫滿的話，大軍一刀一個大圈，畫面全是白線）；舉盾擋下時迸出的骨屑
const CLEAVE_ARC_SHARE = 0.6;
const BONE_SHIELD_SPARK = '#F1EAD6';
// 石化那一下迸出的石屑
const STONE_DUST = '#B0BEC5';

export class EyeMonster extends SummonUnit {
    constructor(x, y, level, playerTransform) {
        super(x, y, CONFIG.eyeMonster, level, playerTransform);
    }
    // 眼魔的彈打中時由 Projectile 呼叫
    onHit(m) {
        if (!m.isAlive) return;
        if (bl('eyeBurn')) igniteEye(m, this.attack);
        if (bl('parasiteEye')) infestEye(m, this.attack);
        if (bl('stoneGaze') && !(m.stoneImmuneUntil > worldTime) && (m.stoneHits = (m.stoneHits || 0) + 1) >= stoneGazeHits()) {
            m.stoneHits = 0;
            spawnParticles(m.pos.x, m.pos.y - m.imageHeight * 0.3, STONE_DUST, 8, 60, 0.4, 2.5);
            if (!m.stun(STONE_GAZE.time, { stars: false })) return;
            m.stoneUntil = worldTime + STONE_GAZE.time;
            m.stoneImmuneUntil = m.stoneUntil + STONE_GAZE.immune;
        }
    }
}

// 我方的招魂狼（招魂反轉，見 foes.js 的招魂墓碑）：跟敵方的血狼同一張圖、染成天藍，腳下一圈天藍；
// 不算進任何兵種（不是卡片帶的兵）、時間到自己散掉。
// 放這裡不放 foes.js：class 在載入當下就要 SummonUnit，而從 projectiles 先碰到這個檔時，foes.js 會在這個檔跑完之前先跑
export class TombWolf extends SummonUnit {
    constructor(x, y, wave, p) {
        super(x, y, CONFIG.tombWolf, 0, p);
        this.wave = wave;
        this.life = TOMB_CLAIM.wolfLife;
        this.refreshStats();
        this.currentHealth = this.maxHealth;
    }
    // 數值自己算：牠不是卡片帶的兵，SummonUnit 的算法會去查牠的卡片（查不到）
    computeStats() {
        const C = CONFIG.tombWolf, k = monsterScale(Math.max(1, this.wave || gameState.currentWave));
        this.maxHealth = Math.round(C.baseHealth * TOMB_CLAIM.wolfHpMult * k.hp * (1 + classMeta('summonHp')));
        this.attack = C.baseAttack * TOMB_CLAIM.wolfAtkMult * k.atk;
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
        const dmg = Math.round(this.attack);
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

// 怨靈光環每跳一次的傷害（寒冥光環再加）：怨靈不會攻擊，沒有這一點的話只學怨靈打不破首領的護甲。怨骨的骷髏光環也用這個
export function wraithAuraDamage(level) { const W = CONFIG.wraith; return Math.round((W.auraDamage + blessVal('frostAura')) * (1 + level * W.upgradeBonus)); }
export class Wraith extends SummonUnit {
    constructor(x, y, level, playerTransform) {
        super(x, y, CONFIG.wraith, level, playerTransform);
    }

    auraRadius() { return this.slowRadius; }

    attackTarget() { }

    auraDamage() { return wraithAuraDamage(this.level); }

    explosionDamage() {
        const explosionDamageMultiplier = 1 + this.level * this.config.upgradeBonus;
        return Math.round(CONFIG.wraith.explosionBaseDamage * explosionDamageMultiplier);
    }

    update(deltaTime, monsters, otherSummons, player) {
        super.update(deltaTime, monsters, otherSummons, player);
        // 怨嚎：計時從亂數起跳，二十隻怨靈才不會同一格一起叫；光環裡沒怪就先不叫（留著下一格）
        if (this.isAlive && bl('wraithWail')) {
            this.wailT = (this.wailT ?? Math.random() * wraithWailEvery()) - deltaTime;
            if (this.wailT <= 0 && monsterGrid.anyWithinShared(this.pos, this.slowRadius)) { this.wailT = wraithWailEvery(); wraithWail(this); }
        }
    }

    die() {
        if (!this.isAlive) return;

        const explosionDamage = this.explosionDamage();
        const radius = this.slowRadius;
        const explosionRadiusSq = radius * radius;

        // 爆炸圈等速擴開（ExplosionEffect），擴到牠那裡才挨打
        monsterGrid.forEachInRadius(this.pos, radius, monster => {
            const dSq = distanceSq(this.pos, monster.pos);
            if (monster.isAlive && dSq <= explosionRadiusSq) {
                afterDelay(ringReach(Math.sqrt(dSq), radius, CONFIG.visuals.explosionEffectDuration), () => { if (monster.isAlive) monster.takeDamage(explosionDamage); });
            }
        });

        const effect = getVisualEffectFromPool(ExplosionEffect);
        if (effect) {
            effect.init(this.pos, radius);
            gameState.visualEffects.push(effect);
        }
        spawnParticles(this.pos.x, this.pos.y, '#FFB74D', 24, 160, 0.5, 3);
        addShake(6);
        Sfx.play('explode');

        if (bl('possession')) possessNear(this.pos, radius * POSSESS_REACH);
        if (bl('lingerAura')) leaveLingerAura(this);

        this.isAlive = false;
        gameState.units.Wraith.count--;
        onSummonDeath(this);
        updateUI();
    }
}

