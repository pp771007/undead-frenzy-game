// 怪物：外觀、精英詞綴、移動與攻擊、死亡掉落；基本的近戰怪、會突進的赤鷲
import { CLASSES } from './registry.js';
import { ICON_OUTLINE } from './icons.js';
import { CONFIG, designWave } from './config.js';
import { frameNo, gameState, worldTime } from './state.js';
import { distanceSq, normalizeVector, randomInRange } from './util.js';
import { inView } from './view.js';
import { MONSTER_FAR_DIST, MONSTER_FAR_RETARGET_FRAMES, MONSTER_RETARGET_FRAMES, MONSTER_SEEK_MAX, monsterGrid, nextAvoidSlot, summonCoarseGrid } from './spatial.js';
import { particleCap, spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { heroHiddenNow } from './runlog.js';
import { updateUI } from './hud.js';
import { MONSTER_WEAKEN } from './skills.js';
import { drawDangerMark } from './bosses.js';
import { SHAPE_OUTLINE, dropSouls } from './projectiles.js';
import { MELEE_HERO_HIT_RATIO, SkeletonWarrior, heroHit, warnHero } from './units.js';
import { getWaveEvent, runMods, waveSoulBonus } from './rules.js';
import { classDef, getVisualEffectFromPool, images } from './classes.js';
import { blessVal } from './blessings.js';
import { CRYSTALS_PER_THIEF, monsterScale, stats } from './meta.js';
import { DeathFadeEffect, ExplosionEffect, SlashEffect } from './effects.js';
import { addShake } from './canvas-text.js';
import { getAffixOrbSprite, getEmberSprite, getGlowSprite } from './sprites.js';
import { GameObject } from './entity.js';

// 打倒時的大噴發：一大把經驗球噴得又遠又高（一般掉落最多 4 顆、只彈一點），停一下讓人看到滿地都是，再一起被吸過來；
// 頭上飄的是這一隻給的金幣（結算時入帳，見 getRunReward）
const THIEF_JACKPOT = { count: 36, speedMin: 170, speedMax: 430, liftMin: 160, liftMax: 330, hold: 0.8 };
export const THIEF_JACKPOT_COLOR = '#FFD54F', THIEF_JACKPOT_SPARKS = 44, THIEF_JACKPOT_SHAKE = 9;
export function thiefJackpot(pos, amount) {
    dropSouls(pos.x, pos.y, amount, THIEF_JACKPOT);
    spawnParticles(pos.x, pos.y, THIEF_JACKPOT_COLOR, THIEF_JACKPOT_SPARKS, 300, 0.9, 3.5);
    spawnParticles(pos.x, pos.y, '#FFFDE7', THIEF_JACKPOT_SPARKS / 2, 160, 0.6, 2.5);
    spawnFloatText(pos.x, pos.y - 30, `+${CRYSTALS_PER_THIEF}`, THIEF_JACKPOT_COLOR, 24, 1.6, 'gold');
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
// 撿到的靈魂（經驗）整局一律乘的加成：靈魂收割卡、波次事件、波次加成、詛咒。
// 怪物掉的、另外噴的靈魂都乘這個，加新的經驗加成只改這裡
export function soulGainMult() {
    const ev = getWaveEvent();
    return (1 + blessVal('soulHarvest')) * (ev && ev.soulMult ? ev.soulMult : 1) * (1 + waveSoulBonus()) * runMods().soulMult;
}
// 碎甲（德魯伊狼群）：這隻怪 time 秒內挨的每一下都乘上 mult；重複碎甲取久的那個
export function exposeMonster(m, mult, time) {
    m.exposedMult = mult;
    m.exposedUntil = Math.max(m.exposedUntil || 0, worldTime + time);
}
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

// 怪走路的速度上限：固定的數字，不看這一局是哪個職業 —— 怪是獨立的個體，每個職業看到的怪一樣快。
// 反過來由主角遷就怪：每個職業的基礎走速至少 HERO_MIN_MOVE_SPEED（比怪快一成），靠走位一定甩得掉（開頁面時 checkHeroSpeeds 檢查，太慢就報錯）。
// 波數、躁動、詛咒、精英暴走讓怪變快的部分，超過上限就不加在走路上；
// 會突進的怪（赤鷲、石像鬼）拿去縮短突進的冷卻（speedPressure），威脅變成「有預警、躲得掉的撲擊」，不是「跑不掉」
export const MONSTER_WALK_CAP = 90, HERO_MIN_MOVE_SPEED = 100;
export function checkHeroSpeeds() {
    for (const id in CLASSES) {
        const v = CLASSES[id].hero.moveSpeed;
        if (v < HERO_MIN_MOVE_SPEED) throw new Error(`${id} 的主角走速 ${v} 低於 HERO_MIN_MOVE_SPEED（${HERO_MIN_MOVE_SPEED}），甩不掉怪`);
    }
}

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
        // 這一格量到的移動速度（主迴圈量，給 leadPoint 預判瞄準用）
        this.lastX = x; this.lastY = y; this.velX = 0; this.velY = 0;
        this.id = `m_${Date.now()}_${Math.random()}`;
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
            if (designWave(waveNumber) >= CONFIG.eliteAffix.startWave && !this.isBoss) {
                const ids = Object.keys(CONFIG.eliteAffix.list);
                this.affix = ids[Math.floor(Math.random() * ids.length)];
                // 特效動畫的起始相位：好幾隻精英同時在場時不會整齊劃一地一起轉
                this.fxSeed = Math.random() * 10;
            }
        }
        const cm = runMods();
        this.maxHealth = Math.round(this.maxHealth * cm.hpMult);
        this.attack *= cm.atkMult;
        this.baseMoveSpeed *= cm.speedMult;
        this.moveSpeed = this.baseMoveSpeed;
        this.currentHealth = this.maxHealth;
        // 剛冒出來的怪要先過一次攻擊間隔才出手：史萊姆分裂、首領和死靈叫出來的骷髏是貼著主角生出來的，
        // 冷卻從 0 開始的話一出生就咬，沒有任何反應時間（量過：輸的局史萊姆打的血八成以上是分裂出來不到 0.5 秒的小史萊姆咬的）。
        // 從畫面外走進來的怪走到主角身邊早就過了這段，不受影響。放在最後：波次事件加快的攻速也算進去
        this.attackCooldown = 1.0 / this.attackSpeed;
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
        const fx = this.affix && this.isAlive;
        if (fx) this.drawAffix(ctx, true);
        super.draw(ctx);
        if (fx) this.drawAffix(ctx, false);
        if (this.dazeUntil > worldTime && this.isAlive) drawDazeStars(ctx, this);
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
        const scale = monsterScale(wave);
        this.maxHealth = Math.round(this.config.baseHealth * scale.hp);
        this.attack = this.config.baseAttack * scale.atk;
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

    // 受擊閃光、削弱、嘲諷、緩速、攻擊冷卻的計時；突進中的怪不走一般移動，也要照樣跑這些
    tickStatus(deltaTime) {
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
        this.moveSpeed = Math.min(this.baseMoveSpeed, MONSTER_WALK_CAP) * this.speedMultiplier;
        if (this.attackCooldown > 0) { this.attackCooldown -= deltaTime; }
    }
    // 想走多快 ÷ 走路上限（至少 1）：突進的怪拿它縮短冷卻，越後期、躁動、暴走時撲得越頻繁
    speedPressure() { return Math.max(1, this.baseMoveSpeed / MONSTER_WALK_CAP); }

    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        this.tickStatus(deltaTime);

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

        let moveDirection;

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


        const moveX = moveDirection.x * this.moveSpeed * deltaTime;
        const moveY = moveDirection.y * this.moveSpeed * deltaTime;

        if (Math.abs(moveX) > 0.01 || Math.abs(moveY) > 0.01) {
            this.pos.x += moveX;
            this.pos.y += moveY;
            this.updateFacingDirection(moveX);
        }

        // 被暈住的不能打
        if (this.target && this.target.isAlive && this.attackCooldown <= 0 && !(this.stunUntil > worldTime) && distanceSq(this.pos, this.target.pos) <= this.attackRangeSq) {
            if (this.target.pos.x > this.pos.x + 1) this.facingDirection = 1;
            else if (this.target.pos.x < this.pos.x - 1) this.facingDirection = -1;
            this.attackTarget();
        }
    }

    findTarget(player) {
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
        let dmg = this.attack * (this.weakenTimer > 0 ? 1 - MONSTER_WEAKEN : 1);
        if (this.target === gameState.player) dmg = Math.min(dmg, heroHit(MELEE_HERO_HIT_RATIO));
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

    // 我方打出 amount 時這隻怪實際扣多少（takeDamage 用；首領要先知道會不會打穿階段門檻也用這個）
    dealtDamage(amount, cut = shieldWallCut(this)) { return amount * (1 - cut) * (this.exposedUntil > worldTime ? this.exposedMult : 1); }
    takeDamage(amount) {
        if (!this.isAlive) return;
        // 打在怪身上的傷害都是我方造成的：局外的「全軍傷害」與骨盾衛兵的盾陣都在這裡統一算，主角、召喚物、大招、反傷都算
        const cut = shieldWallCut(this);
        if (cut > 0 && gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, SHIELD_WALL_SPARK, 2, 50, 0.2, 2);
        const dealt = this.dealtDamage(amount, cut);
        this.currentHealth -= dealt;
        // 冥鎖（亡靈法師）：鎖在一起的怪分著痛 —— 鎖鏈物件自己知道怎麼分，這裡只轉交
        if (this.shackle) this.shackle.pass(this, dealt);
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
        const cls = classDef();
        if (cls.onMonsterKill) cls.onMonsterKill(this);
        const souls = this.soulValue() * (cls.soulMult ? cls.soulMult(this) : 1) * soulGainMult() + gameState.soulCarry;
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
        // 吸乾（吸血鬼的傳說）自己畫乾屍，不再疊一層淡出
        if (!this.noDeathFade) gameState.visualEffects.push(new DeathFadeEffect(this));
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
    // 暈（武僧、戰士的暈、刺客的閃光、德魯伊的纏根）：不能動也不能打。
    // 只讓牠不能動（applySlow(1)）的話，貼在主角身上的怪頭上轉著星星照樣在咬人
    // 頭上的暈星星由怪自己畫（draw）；樹根纏住、熊抱這種有自己外觀的傳 stars: false。
    // 回傳有沒有暈到（首領不吃控制，回 false）：樹根這種外觀只在暈到時才畫
    stun(duration, { stars = true } = {}) {
        this.applySlow(1, duration);
        this.stunUntil = Math.max(this.stunUntil || 0, worldTime + duration);
        if (stars) this.dazeUntil = Math.max(this.dazeUntil || 0, worldTime + duration);
        return true;
    }
    // 引怪（嘲諷、殘影、稻草人、追丟、潰散逃跑）：time 秒內先去打 by。回傳有沒有引到（首領不吃控制，回 false）
    taunt(by, time) {
        this.tauntBy = by; this.tauntT = time; this.target = by;
        return true;
    }
}

export class BasicMeleeMonster extends Monster {
    constructor(x, y, waveNumber, isElite) { super(x, y, CONFIG.basicMeleeMonster, waveNumber, isElite); }
}
// 赤鷲：走路比主角慢，靠突進撲人。蹲低發紅光、地上亮紅線（mark，跟首領的紅線同一種畫法）→ 沿線衝刺 → 衝空就撞暈（頭上轉星星），
// 那是反打的時機。前搖照線寬算（config 的 lunge.windup），最慢的主角反應完也走得出線外：躲不躲得掉看技術，不看抽到什麼卡
const LUNGE_GLOW = '#FF5252', LUNGE_GHOSTS = 3, LUNGE_GHOST_GAP = 13, LUNGE_GHOST_ALPHA = 0.6, LUNGE_SHAKE = 1.6, LUNGE_TRAIL = '#FFAB91';
// 衝刺的速度線：[離中線幾個身體半徑, 長度, 粗細]
const LUNGE_STREAK = '#FFE0B2', LUNGE_STREAKS = [[0, 52, 3], [0.7, 38, 2], [-0.7, 40, 2], [1.3, 24, 1.5], [-1.3, 26, 1.5]];
const DAZE = { stars: 3, color: '#FFE082', glow: '#FFF59D', orbit: 0.5, spin: 6, size: 5.5 };
export class FastMeleeMonster extends Monster {
    constructor(x, y, waveNumber, isElite) {
        super(x, y, CONFIG.fastMeleeMonster, waveNumber, isElite);
        // 錯開同一批出生的：不會一群同時撲
        this.lungeCd = this.config.lunge.cd * randomInRange(0.4, 1);
        this.lunge = null;
    }
    update(deltaTime, player, summons) {
        if (!this.isAlive) return;
        const L = this.config.lunge, s = this.lunge;
        if (!s) {
            this.lungeCd -= deltaTime;
            const dSq = distanceSq(this.pos, player.pos);
            if (this.lungeCd <= 0 && this.target === player && player.isAlive && !heroHiddenNow && dSq <= L.reach * L.reach && dSq >= L.minReach * L.minReach) {
                const dir = normalizeVector({ x: player.pos.x - this.pos.x, y: player.pos.y - this.pos.y });
                this.lunge = { state: 'windup', t: L.windup, dx: dir.x, dy: dir.y, left: L.length, hit: false };
                this.mark = { shape: 'line', x: this.pos.x, y: this.pos.y, dx: dir.x, dy: dir.y, len: L.length, w: L.width };
                this.updateFacingDirection(dir.x);
                warnHero();
                return;
            }
            super.update(deltaTime, player, summons);
            return;
        }
        this.tickStatus(deltaTime);
        s.t -= deltaTime;
        if (s.state === 'windup') {
            if (s.t > 0) return;
            s.state = 'dash';
            this.mark = null;
            Sfx.play('dash');
        } else if (s.state === 'daze') {
            if (s.t > 0) return;
            this.lunge = null;
            this.lungeCd = L.cd / this.speedPressure();
            return;
        }
        // 衝刺：被緩速、暈眩（震波）時一樣會慢下來或停住
        const step = Math.min(s.left, L.speed * this.speedMultiplier * deltaTime);
        const x0 = this.pos.x, y0 = this.pos.y;
        this.pos.x += s.dx * step; this.pos.y += s.dy * step;
        s.left -= step;
        if (!s.hit && player.isAlive && segmentDistSq(x0, y0, this.pos.x, this.pos.y, player.pos) <= L.width * L.width) {
            s.hit = true;
            player.takeDamage(heroHit(L.hp), this);
            const effect = getVisualEffectFromPool(SlashEffect);
            if (effect) { effect.init(this.pos, player.pos); gameState.visualEffects.push(effect); }
        }
        if (gameState.particles.length < particleCap()) spawnParticles(this.pos.x, this.pos.y, LUNGE_TRAIL, 1, 40, 0.3, 2.5);
        if (s.left > 0) return;
        s.state = 'daze';
        s.t = s.hit ? L.hitRecover : L.recover;
        // 衝空：一團塵土，頭上開始轉星星
        if (!s.hit) spawnParticles(this.pos.x, this.pos.y, '#BCAAA4', 10, 70, 0.4, 3);
    }
    drawMark() {
        const L = this.config.lunge;
        drawDangerMark(this.mark, 1 - this.lunge.t / L.windup, this.lunge.t);
    }
    draw(ctx) {
        const s = this.isAlive && this.lunge;
        if (!s) { super.draw(ctx); return; }
        const L = this.config.lunge, { x, y } = this.pos;
        if (s.state === 'windup') {
            // 蹲低、發紅光、抖：看得出「這隻要撲了」
            const k = 1 - s.t / L.windup, g = this.imageWidth * (1.4 + 0.6 * k);
            ctx.globalAlpha = 0.3 + 0.6 * k;
            ctx.drawImage(getGlowSprite(LUNGE_GLOW), x - g / 2, y - g / 2, g, g);
            ctx.globalAlpha = 1;
            this.drawScale = 1 - 0.12 * k;
            this.pos.x = x + Math.sin(worldTime * 60) * LUNGE_SHAKE * k;
            super.draw(ctx);
            this.pos.x = x;
            this.drawScale = 1;
            return;
        }
        if (s.state === 'dash') {
            // 速度線：身後幾條錯開的亮線，衝得快的時候殘影會疊在一起，要靠線條講「在衝」
            ctx.save();
            ctx.lineCap = 'round';
            ctx.strokeStyle = LUNGE_STREAK;
            const px = -s.dy, py = s.dx;
            for (const [off, len, w] of LUNGE_STREAKS) {
                const bx = x + px * off * this.radius, by = y + py * off * this.radius;
                ctx.globalAlpha = 0.75;
                ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(bx - s.dx * this.radius * 0.6, by - s.dy * this.radius * 0.6); ctx.lineTo(bx - s.dx * len, by - s.dy * len); ctx.stroke();
            }
            ctx.restore();
            // 殘影：身後幾個越來越淡的自己
            for (let i = LUNGE_GHOSTS; i >= 1; i--) {
                this.pos.x = x - s.dx * LUNGE_GHOST_GAP * i; this.pos.y = y - s.dy * LUNGE_GHOST_GAP * i;
                ctx.globalAlpha = LUNGE_GHOST_ALPHA * (1 - i / (LUNGE_GHOSTS + 1));
                GameObject.prototype.draw.call(this, ctx);
            }
            this.pos.x = x; this.pos.y = y;
            ctx.globalAlpha = 1;
            super.draw(ctx);
            return;
        }
        super.draw(ctx);
        // 撞暈：頭上一圈轉的小星星（撲中只停一下，不畫）
        if (!s.hit) drawDazeStars(ctx, this);
    }
}
// ---------- 持續傷害：燒傷（眼魔的灼視、弩手的火矢）、爪痕（狼）……怪身上可以同時有好幾種，首領也吃 ----------
// 每 DOT_TICK 秒跳一次 tickDmg；同一種再上一次只把時間補滿、傷害換成這一次的，不疊。
// kind：哪一種（畫法照 DOT_DRAW[kind]；燒傷在這裡，其他的由職業用 registerDot 登記）；look：給畫法的顏色（各職業用自己的主色，我方特效不用紅）。
// 計時與畫都由主迴圈對全部的怪跑（見 runlog.js、render.js），哪個職業上的都一樣會扣、會畫
export const DOT_TICK = 0.5;
const DOT_DRAW = { burn: drawBurn };
export function registerDot(kind, draw) { DOT_DRAW[kind] = draw; }
// stack：每一下各燒各的（各自 time 秒後熄），同時燒著幾份就每跳扣幾份；沒寫是同一份重新計時（再多下也只燒一份）
export function afflictMonster(m, kind, tickDmg, time, look, stack = false) {
    const d = (m.dots ??= {})[kind] ??= { until: 0, t: 0 };
    if (!(d.until > worldTime)) { d.t = DOT_TICK; if (d.stacks) d.stacks.length = 0; }
    d.until = Math.max(d.until, worldTime + time);
    d.dmg = Math.max(1, Math.round(tickDmg));
    d.look = look;
    if (stack) (d.stacks ??= []).push(worldTime + time);
}
// 疊著的份數：先把熄掉的拿掉（每一份燒的秒數一樣，越早點的越早熄，熄掉的都在前面）
function dotStacks(d) {
    if (!d.stacks) return 1;
    let k = 0;
    while (k < d.stacks.length && d.stacks[k] <= worldTime) k++;
    if (k) d.stacks.splice(0, k);
    return d.stacks.length;
}
export function updateDots(dt) {
    for (const m of gameState.monsters) {
        if (!m.isAlive || !m.dots) continue;
        for (const k in m.dots) {
            const d = m.dots[k];
            if (!(d.until > worldTime) || (d.t -= dt) > 0) continue;
            d.t += DOT_TICK;
            m.takeDamage(d.dmg * dotStacks(d));
            if (!m.isAlive) break;
        }
    }
}
export function drawDots(ctx) {
    for (const m of gameState.monsters) {
        if (!m.isAlive || !m.dots || !inView(m.pos)) continue;
        for (const k in m.dots) { const d = m.dots[k]; if (d.until > worldTime) DOT_DRAW[k](ctx, m, d); }
    }
}
// 燒傷：三簇火苗沿著身體下半竄（高低、左右搖各自錯開），look = { fill 外焰, core 內焰 }，深色描邊；快燒完時變小
// 疊著燒的（火矢）份數越多火越大：每翻一倍大 grow，最多大到 1 + maxGrow 倍
const BURN_FLAME = { h: 11, w: 4.5, flicker: 14, spots: [[-0.4, 0.2, 0.8], [0.05, 0.3, 1], [0.38, 0.16, 0.85]], grow: 0.22, maxGrow: 1.3 };
function drawBurn(ctx, m, d) {
    const F = BURN_FLAME, L = d.look, n = d.stacks ? d.stacks.length : 1;
    const fade = Math.min(1, (d.until - worldTime) / 0.4) * (1 + Math.min(F.maxGrow, Math.log2(Math.max(1, n)) * F.grow));
    const bodyW = m.radius * 1.6, baseY = m.pos.y - m.imageHeight * 0.05;
    ctx.save();
    ctx.lineWidth = 1.5; ctx.strokeStyle = SHAPE_OUTLINE;
    F.spots.forEach(([dx, dy, s], i) => {
        const wob = Math.sin(worldTime * F.flicker + i * 2.1 + (m.flameSeed ??= Math.random() * Math.PI * 2)), h = F.h * s * fade * (1 + wob * 0.18), w = F.w * s * fade;
        const x = m.pos.x + dx * bodyW + wob * 1.2, y = baseY + dy * m.imageHeight;
        const flame = (hh, ww) => { ctx.beginPath(); ctx.moveTo(x, y - hh); ctx.quadraticCurveTo(x + ww * 1.3, y - hh * 0.35, x + ww * 0.8, y); ctx.quadraticCurveTo(x, y + ww * 0.6, x - ww * 0.8, y); ctx.quadraticCurveTo(x - ww * 1.3, y - hh * 0.35, x, y - hh); ctx.closePath(); };
        flame(h, w); ctx.fillStyle = L.fill; ctx.fill(); ctx.stroke();
        flame(h * 0.55, w * 0.5); ctx.fillStyle = L.core; ctx.fill();
    });
    ctx.restore();
}
// 撲空撞暈（赤鷲、石像鬼）：頭上一圈轉的小星星，看得出「現在打牠不會被打」
export function drawDazeStars(ctx, m) {
    const hy = m.pos.y - m.imageHeight * 0.55, R = m.imageWidth * DAZE.orbit, glow = getGlowSprite(DAZE.glow), g = DAZE.size * 4;
    ctx.strokeStyle = ICON_OUTLINE; ctx.lineWidth = 1.5;
    for (let i = 0; i < DAZE.stars; i++) {
        const a = worldTime * DAZE.spin + i * Math.PI * 2 / DAZE.stars;
        const sx = m.pos.x + Math.cos(a) * R, sy = hy + Math.sin(a) * R * 0.35;
        ctx.globalAlpha = 0.6;
        ctx.drawImage(glow, sx - g / 2, sy - g / 2, g, g);
        ctx.globalAlpha = 1;
        ctx.fillStyle = DAZE.color;
        drawStar(ctx, sx, sy, DAZE.size);
    }
}
function drawStar(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? r : r * 0.45, a = -Math.PI / 2 + i * Math.PI / 5;
        ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
}
// 點 p 到線段 (x0,y0)-(x1,y1) 的距離平方：衝刺一格可能跨過主角，只看終點會穿過去沒打到
export function segmentDistSq(x0, y0, x1, y1, p) {
    const vx = x1 - x0, vy = y1 - y0, len = vx * vx + vy * vy;
    const t = len > 0 ? Math.max(0, Math.min(1, ((p.x - x0) * vx + (p.y - y0) * vy) / len)) : 0;
    const dx = x0 + vx * t - p.x, dy = y0 + vy * t - p.y;
    return dx * dx + dy * dy;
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
