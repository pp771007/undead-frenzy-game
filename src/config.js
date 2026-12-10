// 平衡數值：主角、召喚物、怪物、波次、掉落。調難度改這裡
// 地上的預警（首領的紅圈、紅線、扇形，屍蟲鑽出的圈）要亮多久：看到預警到開始走的反應時間，加上走出範圍要的時間。
// 不要憑手感調秒數：手感會越調越短（重踏紅圈半徑 85、前搖 1.0 秒時，德魯伊站在圈中心反應完只剩 0.5 秒、只走得了 44，被玩家反映太快），
// 照這條算的話範圍改大，前搖自動跟著變長。走出範圍的速度是固定的數字、不看職業（每個職業看到的招一樣快）：
// 比主角的最低走速（monsters.js 的 HERO_MIN_MOVE_SPEED）慢一點，移速強化與祝福都只是餘裕
const TELEGRAPH_REACT = 0.5, TELEGRAPH_ESCAPE_SPEED = 88;
export function telegraph(escape) {
    return TELEGRAPH_REACT + escape / TELEGRAPH_ESCAPE_SPEED;
}

export const CONFIG = {
    player: {
        // 怪走路不會比主角快（見 monsters.js 的 MONSTER_WALK_CAP），走位一定甩得開；快的怪靠有預警的突進撲人
        baseHealth: 50, baseMoveSpeed: 110, radius: 12, color: '#03A9F4',
        imageName: 'player', imgScaleMultiplier: 4,
        // 法師自己會打：每 boltInterval 秒對 boltRange 內最近的怪射一顆靈魂彈。只靠死靈術的卡長（亡靈法師不跟著波數長）。
        // 走兵種路線時只是補刀；走死靈術時是主武器。4.5（3.5 時第一隻首領要打兩三分鐘）。
        // 6.5 量過不要：首領沒有變快打，倒是局外沒點的人從第 5 波撐到第 20 波（局外就沒分量了）
        // 射程要比血瞳停下來射法師的距離（bloodEye 的 attackRange 190）遠：只走死靈術的人沒有大軍替他擋，打不到血瞳就只能挨打
        boltDamage: 3.9, boltInterval: 0.65, boltRange: 200,
        // 魂火骷髏：從法杖頂端扇形射出、彎過去追目標（見 Projectile 的 homing），飛行中加速
        bolt: { projectileRadius: 5, projectileColor: '#7FF0F0', projectileSpeed: 240, boltStyle: 'soul' },
        avoidanceRadius: 15,
        magnetRadius: 75,
    },
    skeletonWarrior: {
        // 兵的強度量過（docs/balance.md）：36 血 5 攻時局外不點平均撐到第 17 波、點一半幾乎全破關，比曲線高四、五波；
        // 27 血 2.8 攻時還是第 16 波、點一半全破關、亂選點滿 8 局全過（那時每張卡還會讓兵變壯）。
        // 兵不再跟著卡變壯之後 2.1 攻太低：專心骷髏打第三隻首領時 25 隻骷髏合計每秒 41，比法師自己的魂彈還少，局外不點平均倒在第 6.7 波
        type: 'SkeletonWarrior', baseHealth: 23, baseAttack: 8, radius: 10,
        imageName: 'skeleton_warrior', imgScaleMultiplier: 2.8,
        // 傳說「巨骨」的巨人用自己的圖（骨巨人），再照 GIANT_SCALE_MULT 放大
        giantImageName: 'bone_giant', giantImgScale: 2.8,
        attackRange: 25, attackSpeed: 1.0, moveSpeed: 80, color: '#FFFFFF',
        upgradeBonus: 0.10,
        targetSearchRadius: 150, returnDistance: 50,
        avoidanceRadius: 18, avoidanceForce: 130, idleSpacing: 36,
        playerAvoidanceForce: 60,
        wanderRadius: 20, wanderSpeedFactor: 0.3, wanderIntervalMin: 1.5, wanderIntervalMax: 3.0,
        wraithBuffMoveSpeedMultiplier: 2.0,
    },
    eyeMonster: {
        type: 'EyeMonster', baseHealth: 11.5, baseAttack: 8.5, radius: 11,
        imageName: 'eye_monster', imgScaleMultiplier: 2.8,
        attackRange: 150,
        attackRangeUpgrade: 3,
        attackSpeed: 0.8, moveSpeed: 60, color: '#A1887F',
        upgradeBonus: 0.10,
        targetSearchRadius: 180, returnDistance: 30,
        avoidanceRadius: 16, avoidanceForce: 120, idleSpacing: 40,
        playerAvoidanceForce: 50,
        wanderRadius: 15, wanderSpeedFactor: 0.3, wanderIntervalMin: 1.8, wanderIntervalMax: 3.5,
        projectileColor: '#FFC400', boltStyle: 'eye',
        projectileSpeed: 300,
        projectileRadius: 3,
        retreatCheckDistance: 40,
        retreatSpeedFactor: 1.1,
        wraithBuffAttackSpeedMultiplier: 2.0,
    },
    wraith: {
        type: 'Wraith', baseHealth: 9.5, baseAttack: 0, radius: 11,
        imageName: 'wraith', imgScaleMultiplier: 2.4,
        attackRange: 0,
        slowRadiusBase: 110,
        slowRadiusUpgrade: 5,
        // 單隻怨靈的光環封頂：不封的話一隻高等怨靈就蓋滿全圖、怪物定身，挑戰直接消失
        slowRadiusMax: 150,
        slowAmountMax: 0.7,
        slowAmountBase: 0.6,
        slowAmountUpgrade: 0.025,
        // auraDamage：光環每次（attackSpeed 每秒一次）對裡面每隻怪的傷害，寒冥光環的霜再往上加（units.js 的 frostBite）
        slowDuration: 1.5, attackSpeed: 1.0, moveSpeed: 55, color: '#4DB6AC', auraDamage: 2.3,
        upgradeBonus: 0.15,
        targetSearchRadius: 200, returnDistance: 40,
        avoidanceRadius: 25, idleSpacing: 38,
        avoidanceForce: 160,
        // 怨靈跟怨靈之間隔多遠（見 avoidOverlap）：約一個光環半徑，領域才展得開
        wraithSpacing: 110,
        playerAvoidanceForce: 70,
        retreatSpeedFactor: 0.4,
        wanderRadius: 35, wanderSpeedFactor: 0.25, wanderIntervalMin: 2.0, wanderIntervalMax: 4.0,
        buffRadiusProperty: 'slowRadius',
        auraColor: '#4DB6AC',
        explosionBaseDamage: 24,
    },
    basicMeleeMonster: {
        type: 'BasicMelee', name: '血狼', baseHealth: 7, baseAttack: 4, radius: 12,
        imageName: 'basic_melee', imgScaleMultiplier: 5,
        attackRange: 20, attackSpeed: 1.0, moveSpeed: 50, color: '#EF5350',
        soulDrop: 1, waveSpeedIncreaseFactor: 0.01,
    },
    fastMeleeMonster: {
        type: 'FastMelee', name: '赤鷲', baseHealth: 14, baseAttack: 6, radius: 11,
        imageName: 'fast_melee', imgScaleMultiplier: 3.8,
        attackRange: 18, attackSpeed: 1.2, moveSpeed: 95, color: '#FF7043',
        soulDrop: 2, waveSpeedIncreaseFactor: 0.012,
        minWave: 3, waveInterval: 1.3,
        // 突進（只撲主角）：離主角 minReach～reach 之間、冷卻好了就蹲低（已經貼身就照常咬，不從腳邊衝出去），地上亮一條半寬 width 的紅線，沿線衝 length。
        // 撞到主角扣最大生命的 hp；衝空撞暈 recover 秒（反打的時機），撲中只停 hitRecover 秒。
        // 前搖照線寬算，最慢的主角反應完也走得出線外。冷卻會被 speedPressure 縮短（後期、躁動、暴走撲得更頻繁）
        lunge: { minReach: 60, reach: 170, length: 210, width: 18, speed: 480, cd: 3.2, hp: 0.06, recover: 0.9, hitRecover: 0.4, get windup() { return telegraph(this.width); } },
    },
    bloaterMonster: {
        type: 'Bloater', name: '腐屍', baseHealth: 18, baseAttack: 14, radius: 12,
        imageName: 'basic_melee', art: 'bloater', imgScaleMultiplier: 5.5, artScale: 4, tint: '#7CB342', tintStrength: 0.55,
        attackRange: 22, attackSpeed: 1.0, moveSpeed: 62, color: '#7CB342',
        soulDrop: 2, waveSpeedIncreaseFactor: 0.01,
        minWave: 6, waveInterval: 3,
        // 貼上目標後先膨脹一下才爆，給召喚物一個把它打掉的空檔
        fuseTime: 0.6, blastRadius: 42,
    },
    armoredMeleeMonster: {
        type: 'ArmoredMelee', name: '血牙野豬', baseHealth: 90, baseAttack: 18, radius: 15,
        imageName: 'armored_melee', imgScaleMultiplier: 6.4,
        attackRange: 22, attackSpeed: 0.8, moveSpeed: 30, color: '#B71C1C',
        soulDrop: 5, waveSpeedIncreaseFactor: 0.008,
        minWave: 9, waveInterval: 4,
    },
    // 首領的招式（見 BossMonster 的出招節奏）：一次只出一招，每招「前搖預警 → 出招 → 收招」。
    // 有預警圈的招，前搖（或飛行時間）用 telegraph() 照範圍算，見 TELEGRAPH_REACT
    // cd 冷卻秒數、windup 前搖、dmg 打召喚物（× 首領攻擊）、hp 打主角（× 主角最大生命，再乘 BOSS_TIER_HIT）、recover 收招後站著不動幾秒；
    // reach／minRange 是主角（或首領當下的目標）要在多遠內／外才出這招；phase2: true 的招第二階段起才會出。
    // moveGap 兩招之間等幾秒；barrage 是兩招之間一直在放的彈幕（見 BossMonster.tickBarrage）：
    //   kind 'fan' 朝主角的扇形（spread 弧度）、'ring' 一整圈（每輪轉半格，空隙換位置）、'spiral' 每輪轉 turn 弧度的螺旋；
    //   every 每幾秒一輪、count 幾發（每多一階段多一發，ring 多兩發）、speed／range 彈速與射程、hp 打主角（× 主角最大生命）
    boss: {
        type: 'Boss', name: '骸骨巨像', baseHealth: 500, baseAttack: 22, radius: 26,
        imageName: 'armored_melee', art: 'boss_colossus', imgScaleMultiplier: 4.5, tint: '#AB47BC', tintStrength: 0.5,
        attackRange: 32, attackSpeed: 0.6, moveSpeed: 30, color: '#AB47BC',
        soulDrop: 40, waveSpeedIncreaseFactor: 0.004,
        // 首領只吃一半的緩速，不然一隻怨靈就能把它定在原地
        slowResist: 0.5,
        moveGap: 1.0,
        // 碎骨：朝主角甩一扇骨片
        barrage: { kind: 'fan', every: 1.6, count: 3, spread: 0.5, speed: 110, range: 380, hp: 0.018, style: 'bone' },
        moves: {
            // 重踏：跳起來，腳下紅圈填滿時砸下，震波往外擴散
            slam: { cd: 5, reach: 150, get windup() { return telegraph(this.radius); }, radius: 85, dmg: 1.0, hp: 0.18, recover: 1.0 },
            // 地裂：朝主角一路竄出骨刺，一根接一根（往旁邊閃）
            fissure: { cd: 7, reach: 320, get windup() { return telegraph(this.radius); }, count: 7, step: 40, radius: 30, stagger: 0.09, dmg: 1.0, hp: 0.15, recover: 0.6 },
            // 擲骨：主角站遠時連丟三塊骨頭，每塊瞄準丟出那一刻主角站的位置（一直走就閃得掉）
            throw: { cd: 7, minRange: 200, reach: 600, count: 3, every: 0.35, get flight() { return telegraph(this.radius); }, radius: 44, dmg: 1.2, hp: 0.14, recover: 0.5 },
            // 震地連踏：連踩三下，每下都往十字竄骨刺（一下正十字一下斜十字）
            quake: { cd: 12, phase2: true, reach: 260, stomps: 3, get windup() { return telegraph(this.radius); }, every: 0.75, radius: 85, lineCount: 5, step: 40, lineRadius: 28, stagger: 0.07, dmg: 0.8, hp: 0.14, recover: 1.5 },
        },
    },
    plagueBoss: {
        type: 'Boss', name: '疫病母巢', baseHealth: 600, baseAttack: 18, radius: 24,
        imageName: 'basic_melee', art: 'boss_plague', imgScaleMultiplier: 6.5, artScale: 5, tint: '#33691E', tintStrength: 0.6,
        attackRange: 30, attackSpeed: 0.8, moveSpeed: 26, color: '#33691E',
        soulDrop: 45, waveSpeedIncreaseFactor: 0.004,
        slowResist: 0.5,
        moveGap: 1.0,
        // 毒泡：慢慢往外飄的一整圈毒泡，每輪轉半格，空隙換位置
        barrage: { kind: 'ring', every: 1.8, count: 8, speed: 80, range: 340, hp: 0.015, style: 'plague' },
        moves: {
            // 孕育：鼓脹幾下，身邊冒出一圈自爆怪
            brood: { cd: 8, windup: 0.8, countBase: 3, countPerTier: 1, radius: 40, recover: 0.4 },
            // 毒雨：朝天噴一口，毒團落在主角身邊（同瘟疫投手的毒，飛行中地上有預警），第一團落在主角腳下
            // 毒池會留在地上，加上膿爆留的一圈，第二階段地上很快被鋪滿：毒雨團數、膿爆與彈幕的扣血都比其他首領保守
            rain: { cd: 7, windup: 0.6, count: 5, countPhase2: 6, spread: 90, recover: 0.4 },
            // 膿包爆裂：先畫出彈道，鼓起來後噴一整圈毒彈（飛過大軍、只打主角），從空隙鑽過去；半血後錯開半格再噴一圈
            burst: { cd: 8, windup: 1.0, count: 12, speed: 120, range: 360, hp: 0.06, again: 0.45, recover: 0.9 },
            // 膿爆：身邊一大圈紅圈，炸開後四周留下一圈毒池
            erupt: { cd: 11, phase2: true, get windup() { return telegraph(this.radius); }, radius: 110, dmg: 1.5, hp: 0.15, pools: 6, recover: 1.3 },
        },
    },
    hunterBoss: {
        type: 'Boss', name: '暗影獵手', baseHealth: 450, baseAttack: 26, radius: 20,
        imageName: 'fast_melee', art: 'boss_hunter', imgScaleMultiplier: 4.2, artScale: 5, tint: '#311B92', tintStrength: 0.6,
        attackRange: 26, attackSpeed: 1.2, moveSpeed: 55, color: '#311B92',
        soulDrop: 45, waveSpeedIncreaseFactor: 0.006,
        slowResist: 0.5,
        moveGap: 0.8,
        // 暗器：快、但一次一把（每多一階段多一把）
        barrage: { kind: 'fan', every: 0.9, count: 1, spread: 0.35, speed: 210, range: 420, hp: 0.015, style: 'shadow' },
        moves: {
            // 疾影衝刺：紅線預警，沿線衝過去；半血後衝完立刻轉向主角再衝，一輪三次（後兩次預警短）
            // 主角扣血比其他首領輕：獵手一輪招最密（連衝＋兩排飛刀＋影十字），照一般首領的比例算，第 30 波幾乎每個職業都掉到兩成血以下
            dash: { cd: 4.5, reach: 300, get windup() { return telegraph(this.width); }, get chainWindup() { return telegraph(this.width); }, chain: 3, length: 260, width: 28, travel: 0.15, dmg: 1.5, hp: 0.12, recover: 0.7 },
            // 影刃：先畫出扇形彈道，再甩一排飛刀（只打主角）；半血後連甩兩排
            knives: { cd: 5, minRange: 120, reach: 420, windup: 0.55, count: 5, spread: 0.6, speed: 230, range: 420, hp: 0.05, again: 0.4, recover: 0.3 },
            // 影十字：遁入陰影，主角腳下交錯三道紅線，斬下後現身在交會處
            cross: { cd: 9, reach: 420, windup: 1.1, lines: 3, length: 440, width: 20, dmg: 1.3, hp: 0.14, recover: 1.0 },
        },
    },
    dragonBoss: {
        type: 'Boss', name: '腐朽骨龍', baseHealth: 650, baseAttack: 24, radius: 26,
        // 專屬圖載不到時退回骸骨巨像的圖染綠
        imageName: 'boss_colossus', art: 'boss_dragon', imgScaleMultiplier: 4.5, artScale: 5, tint: '#2E7D32', tintStrength: 0.55,
        attackRange: 34, attackSpeed: 0.7, moveSpeed: 34, color: '#2E7D32',
        soulDrop: 50, waveSpeedIncreaseFactor: 0.004, slowResist: 0.5,
        moveGap: 1.0,
        // 骨火：朝主角噴一大片散開的火星
        barrage: { kind: 'fan', every: 1.5, count: 5, spread: 1.0, speed: 120, range: 360, hp: 0.018, style: 'ember' },
        moves: {
            // 吐息：朝主角畫一塊扇形預警，蓄力後整塊噴下去（大軍擠在前面會被燒一大片，主角要閃出扇形）；半血後連噴三口、左右掃
            // 扇形往側邊閃：最遠要走到扇形邊緣的那段（射程 × sin 半角）
            breath: { cd: 6, reach: 280, get windup() { return telegraph(this.range * Math.sin(this.angle / 2)); }, range: 240, angle: Math.PI / 3.5, dmg: 2.5, hp: 0.17, sweep: 0.9, sweepEvery: 0.4, recover: 0.8 },
            // 飛撲：飛上天（打不到）、地上紅圈標出主角起飛時站的位置，砸下來
            fly: { cd: 11, get flight() { return telegraph(this.radius); }, height: 120, radius: 100, dmg: 2, hp: 0.25, recover: 1.2 },
            // 骨火雨：仰天一吼，火球一顆接一顆砸在主角身邊（第一顆砸在主角腳下）
            meteors: { cd: 9, windup: 0.7, count: 6, countPhase2: 10, spread: 150, radius: 38, delay: 0.9, stagger: 0.22, fall: 0.5, dmg: 1.5, hp: 0.12, recover: 0.3 },
        },
    },
    thief: {
        type: 'Thief', name: '金魂竊賊', baseHealth: 30, baseAttack: 0, radius: 11,
        imageName: 'fast_melee', art: 'thief', imgScaleMultiplier: 3, artScale: 4.5, tint: '#FFC107', tintStrength: 0.55,
        // 要比法師和骷髏慢，帶著大軍追得上才有意思。不隨波數變快：主角不會越來越快，最慢的德魯伊（88）到後期只比牠快一點點，追不上
        attackRange: 0, attackSpeed: 1, moveSpeed: 60, color: '#FFC107',
        soulDrop: 20, soulPerWave: 2, waveSpeedIncreaseFactor: 0,
        // lifetime 秒後掉頭逃跑；逃 escapeTime 秒還沒跑出畫面就原地化成煙（不掉靈魂）
        lifetime: 20, escapeTime: 5, leashRadius: 260,
    },
    assassin: {
        type: 'Assassin', name: '暗影刺客', baseHealth: 40, baseAttack: 0, radius: 11,
        imageName: 'fast_melee', art: 'assassin', imgScaleMultiplier: 3, artScale: 4.2, tint: '#5E35B1', tintStrength: 0.6,
        // attackRange 只用來決定她在法師身邊多遠停下來等瞬移，她本身不普攻
        attackRange: 90, attackSpeed: 1, moveSpeed: 68, color: '#5E35B1',
        soulDrop: 6, waveSpeedIncreaseFactor: 0.006,
        minWave: 11, waveInterval: 7,
        // 潛行時召喚物看不到她（見 SpatialGrid.rebuild）；蓄力時也還隱身，刺完才現形 revealTime 秒，這段時間會被大軍圍毆，所以每隻都會出手一次。
        // 不理召喚物、只找法師：靠近後在法師腳下標記，蓄力完瞬移過去刺一刀。
        // 傷害是主角最大生命的固定比例、不隨波數變大。蓄力 1.1 秒：聽到預警音、看到紅圈後約 0.45 秒才開始走，剩 0.65 秒，最慢的德魯伊（88）也走得出半徑 34 的圈；
        // 0.75 秒時站著不動的人反應正常也閃不掉（剩 0.3 秒只走得了 26～33）。戰士虛脫（移速減半）時還是閃不太掉，那是虛脫的代價
        blinkRange: 200, blinkCooldown: 4.5, blinkWindup: 1.1, strikeRadius: 34, strikeHpRatio: 0.3,
        // 平常半透明（潛行），蓄力到瞬移後這段時間現形
        stealthAlpha: 0.5, revealTime: 2.2,
    },
    spitter: {
        type: 'Spitter', name: '瘟疫投手', baseHealth: 30, baseAttack: 5, radius: 12,
        imageName: 'basic_melee', art: 'spitter', imgScaleMultiplier: 5, artScale: 3.2, tint: '#8E24AA', tintStrength: 0.5,
        // attackRange = 站在多遠外丟毒（不貼身），attackSpeed = 每秒丟幾次
        attackRange: 170, attackSpeed: 0.28, moveSpeed: 45, color: '#8E24AA',
        soulDrop: 3, waveSpeedIncreaseFactor: 0.006,
        minWave: 17, waveInterval: 4,
        // 往目標丟一團毒：落點先出現預警圈，飛行 lobTime 秒後變成毒池，持續 puddleLife 秒，每 puddleTick 秒對圈內的召喚物與法師造成傷害。
        // 懲罰大軍擠成一團、法師站著不動。
        // 對法師的傷害是最大生命的固定比例：照怪物攻擊算的話第 30 波站進去 1.5 秒就死，完全來不及反應
        throwWindup: 0.45, lobTime: 1.0, puddleRadius: 40, puddleLife: 3, puddleTick: 0.5, puddleDamageMult: 0.4, puddlePlayerHpRatio: 0.06,
    },
    bloodEye: {
        type: 'BloodEye', name: '血瞳', baseHealth: 22, baseAttack: 0, radius: 11,
        // 專屬圖載不到時退回眼魔的圖染成血紅（跟敵方骷髏同一套「我方兵種染紅＝敵人」的做法）
        imageName: 'eye_monster', art: 'blood_eye', imgScaleMultiplier: 3, artScale: 3.3, tint: '#D50000', tintStrength: 0.6,
        // attackRange = 停在離法師多遠的地方射，attackSpeed = 每秒射幾發
        attackRange: 190, attackSpeed: 0.4, moveSpeed: 48, color: '#D50000',
        soulDrop: 3, waveSpeedIncreaseFactor: 0.006,
        minWave: 4, waveInterval: 3,
        // 大軍圍在法師身邊，其他怪幾乎碰不到法師，走位前中期沒有意義。血瞳只盯法師：蓄力 windup 秒後朝法師「當下的位置」射一顆慢速血彈，
        // 飛過大軍頭上、只打法師。有在走就躲得掉（飛 190 要 1.2 秒，法師走得了一百多），站著不動才會一直中。
        // 傷害是法師最大生命的固定比例（同刺客、投手），不隨波數變大
        windup: 0.55, boltSpeed: 160, boltRange: 380, boltRadius: 7, boltPlayerHpRatio: 0.08,
    },
    gargoyle: {
        type: 'Gargoyle', name: '腐翼石像鬼', baseHealth: 30, baseAttack: 7, radius: 12,
        // 專屬圖載不到時退回赤鷲的圖染成石頭灰
        imageName: 'fast_melee', art: 'gargoyle', imgScaleMultiplier: 3.2, artScale: 4.8, tint: '#78909C', tintStrength: 0.65,
        attackRange: 18, attackSpeed: 1.1, moveSpeed: 100, color: '#78909C',
        soulDrop: 3, waveSpeedIncreaseFactor: 0.006,
        minWave: 12, waveInterval: 4,
        // 浮在半空（地上留影子），專撲後排：先找附近的遠程兵（射程 ≥ GARGOYLE_PREY_MIN_RANGE），沒有才照一般規則找目標。
        // 不要做成「近戰打不到」這種兵種克制：召喚卡靠抽，還沒抽到遠程兵的人碰到牠只能等死
        flying: true, preySearchRadius: 320, hoverHeight: 16, hoverBob: 3, hoverBobSpeed: 5,
        // 俯衝：目標（遠程兵或主角）在 reach 內、冷卻好了就鎖定牠腳下畫一個半徑 radius 的紅圈，飛高、最後 fall 秒砸下來。
        // 圈裡的召喚物吃 dmg 倍攻擊、主角扣最大生命的 hp；砸完卡在地上 recover 秒（石頭身體，近戰打得到）。
        // 前搖照半徑算；冷卻會被 speedPressure 縮短
        dive: { reach: 220, radius: 36, cd: 4.5, dmg: 1.5, hp: 0.07, recover: 1.2, rise: 46, fall: 0.28, get windup() { return telegraph(this.radius); } },
    },
    soulDevourer: {
        type: 'SoulDevourer', name: '吞魂者', baseHealth: 60, baseAttack: 6, radius: 14,
        imageName: 'basic_melee', art: 'soul_devourer', imgScaleMultiplier: 5, artScale: 3.2, tint: '#33691E', tintStrength: 0.6,
        attackRange: 20, attackSpeed: 0.8, moveSpeed: 58, color: '#33691E',
        soulDrop: 4, waveSpeedIncreaseFactor: 0.006,
        minWave: 14, waveInterval: 5,
        // 去吃地上還沒被吸走的經驗：每吃 1 點，血量 +出生血量的 hpPerSoul、體型 +growPerSoul（封頂 +maxGrow）；
        // 打死原數吐回吃掉的。跟玩家搶經驗：牠吃得越多越硬、越難打回來，要嘛走過去撿、要嘛放大招一口氣打掉。
        // 不多吐：吐 1.5 倍時牠變成收入放大器（大軍腳下滿地經驗都被牠吃、殺掉多拿五成）
        // 血量最多長到出生的 maxHpMult 倍（跟體型同時到頂：0.12 × 33 顆 ≈ +400%）：不封頂的話後期大軍腳下滿地經驗，
        // 一隻吃到一百多萬血、大軍打不死，波次永遠結束不了（自動遊玩死靈法師、精靈各卡過一次）。到頂之後照樣吃、照樣吐回來
        orbSearchRadius: 260, hpPerSoul: 0.12, growPerSoul: 0.03, maxGrow: 1.0, maxHpMult: 5, refundMult: 1,
    },
    tombstone: {
        type: 'Tombstone', name: '招魂墓碑', baseHealth: 260, baseAttack: 0, radius: 18,
        // 專屬圖載不到時用畫的（見 TombstoneMonster.drawPlaceholder）；imageName 只是讓載入流程有圖可用
        imageName: 'armored_melee', art: 'tombstone', imgScaleMultiplier: 4, artScale: 3.5,
        attackRange: 0, attackSpeed: 1, moveSpeed: 0, color: '#607D8B',
        // 牠叫出來的墓穴屍鬼不掉經驗（見 noSouls）：不然墓碑是一台刷經驗的機器
        soulDrop: 15, soulPerWave: 1, waveSpeedIncreaseFactor: 0,
        minWave: 19, waveInterval: 10,
        // 出現在畫面外不會動，每 spawnInterval 秒冒 spawnCount 隻墓穴屍鬼（牠叫出來的最多同時 maxSpawned 隻），lifetime 秒後自己崩塌、不掉經驗。
        // 帶大軍去拆才拿得到那一大筆經驗；不理牠就是多吃一陣子小怪。畫面邊緣一直有箭頭指著牠
        spawnInterval: 3.5, spawnCount: 2, maxSpawned: 8, lifetime: 30,
    },
    slime: {
        type: 'Slime', name: '瘟膿史萊姆', baseHealth: 24, baseAttack: 4, radius: 13,
        imageName: 'basic_melee', art: 'slime', imgScaleMultiplier: 4, artScale: 3.3, tint: '#C0CA33', tintStrength: 0.6,
        attackRange: 20, attackSpeed: 1, moveSpeed: 42, color: '#C0CA33',
        soulDrop: 1, waveSpeedIncreaseFactor: 0.008,
        minWave: 5, waveInterval: 3,
        // 打死分裂成 splitCount 隻小的，最多分 generations 代；小的血少、體型小、跑比較快
        splitCount: 2, generations: 2, childHpMult: 0.45, childScale: 0.72, childSpeedMult: 1.2,
    },
    bat: {
        type: 'Bat', name: '吸血蝙蝠群', baseHealth: 7, baseAttack: 2, radius: 8,
        imageName: 'fast_melee', art: 'bat', imgScaleMultiplier: 3, artScale: 4.2, tint: '#5D4037', tintStrength: 0.6,
        attackRange: 16, attackSpeed: 1.2, moveSpeed: 115, color: '#5D4037',
        soulDrop: 1, waveSpeedIncreaseFactor: 0.004,
        // 一單位 = 一群 flockSize 隻；不理召喚物、直撲法師。
        // 咬法師扣固定比例：照攻擊力算的話第 40 波一群一秒就咬死法師。
        // 繞過大軍直撲主角、一口很小、一大群看得到：躲在大軍後面的職業主要的危險來源，所以出得比其他怪頻繁。
        // 打帶跑：咬一口就往外飛 fleeTime 秒（走路上限的 fleeSpeed 倍，往外飛不危險）再繞回來，不會黏在主角身上一直咬；
        // fleeTime 會被 speedPressure 縮短（後期、躁動時回來得快）
        minWave: 7, waveInterval: 2.5, flockSize: 6, wobble: 0.6, playerHpRatio: 0.03, fleeTime: 1.1, fleeSpeed: 1.3,
    },
    witchDoctor: {
        type: 'WitchDoctor', name: '腐骨巫醫', baseHealth: 35, baseAttack: 0, radius: 12,
        imageName: 'basic_melee', art: 'witch_doctor', imgScaleMultiplier: 5, artScale: 3.8, tint: '#689F38', tintStrength: 0.5,
        // attackRange = 站在多遠外施法，attackSpeed = 每秒補幾次血
        attackRange: 150, attackSpeed: 0.25, moveSpeed: 40, color: '#689F38',
        soulDrop: 4, waveSpeedIncreaseFactor: 0.006,
        minWave: 13, waveInterval: 6, healRadius: 100, healRatio: 0.25,
    },
    shieldGuard: {
        type: 'ShieldGuard', name: '骨盾衛兵', baseHealth: 60, baseAttack: 8, radius: 14,
        imageName: 'armored_melee', art: 'shield_guard', imgScaleMultiplier: 6, artScale: 3.4, tint: '#607D8B', tintStrength: 0.5,
        attackRange: 22, attackSpeed: 0.8, moveSpeed: 34, color: '#607D8B',
        soulDrop: 4, waveSpeedIncreaseFactor: 0.006,
        // 盾陣：身邊的其他怪受到的傷害少 wallDamageCut，盾衛自己不受保護 → 跟巫醫一樣是「先殺牠」的目標（見 shieldWallCut）。
        // 不分招式與兵種：只擋飛彈或只擋近戰的話，就變成兵種克制，還沒抽到另一種兵的人打不動
        minWave: 15, waveInterval: 5, wallDamageCut: 0.5,
    },
    corpseWorm: {
        type: 'CorpseWorm', name: '屍蟲', baseHealth: 70, baseAttack: 10, radius: 16,
        imageName: 'armored_melee', art: 'corpse_worm', imgScaleMultiplier: 6, artScale: 4.5, tint: '#9E9E9E', tintStrength: 0.5,
        attackRange: 0, attackSpeed: 1, moveSpeed: 75, color: '#9E9E9E',
        soulDrop: 6, waveSpeedIncreaseFactor: 0.004,
        // 地底移動 burrowTime 秒（打不到）→ 地面預警 warnTime 秒 → 竄出傷害一圈 → 露在地面 surfaceTime 秒（這時才打得到）→ 再鑽下去
        minWave: 23, waveInterval: 6,
        burrowTime: 3.5, get warnTime() { return telegraph(this.eruptRadius); }, eruptRadius: 55, eruptDamageMult: 2.5, eruptPlayerHpRatio: 0.25, surfaceTime: 3,
    },
    gravePriest: {
        type: 'GravePriest', name: '墓地祭司', baseHealth: 45, baseAttack: 0, radius: 12,
        imageName: 'wraith', art: 'grave_priest', imgScaleMultiplier: 3, artScale: 3.6, tint: '#1B5E20', tintStrength: 0.5,
        attackRange: 150, attackSpeed: 0.2, moveSpeed: 38, color: '#1B5E20',
        soulDrop: 5, waveSpeedIncreaseFactor: 0.006,
        // 身邊陣亡的召喚物會被牠復活成敵方骷髏（亡靈法師的招式反過來用）
        minWave: 26, waveInterval: 6, raiseRadius: 130, raiseCooldown: 1.2, maxRaised: 6,
    },
    raisedSkeleton: {
        type: 'RaisedSkeleton', name: '敵方骷髏', baseHealth: 18, baseAttack: 6, radius: 11,
        imageName: 'skeleton_warrior', imgScaleMultiplier: 2.8, tint: '#E53935', tintStrength: 0.55,
        attackRange: 22, attackSpeed: 1, moveSpeed: 70, color: '#E53935',
        soulDrop: 1, waveSpeedIncreaseFactor: 0.006,
    },
    // 巴風特：施法型，站在遠處不普攻。考的是「看懂圖形站對位置」：五芒星站線和線之間、獄火輪站輻條之間、獻祭照拍子往外走
    baphometBoss: {
        type: 'Boss', name: '巴風特', baseHealth: 520, baseAttack: 24, radius: 24,
        // 專屬圖載不到時退回骸骨巨像的圖染暗紅
        imageName: 'boss_colossus', art: 'boss_baphomet', imgScaleMultiplier: 4.5, artScale: 5.6, tint: '#BF360C', tintStrength: 0.55,
        attackRange: 150, attackSpeed: 0.5, moveSpeed: 36, color: '#BF360C',
        soulDrop: 50, waveSpeedIncreaseFactor: 0.004, slowResist: 0.5,
        moveGap: 0.9,
        // 獄火：三顆一排朝主角丟
        barrage: { kind: 'fan', every: 1.3, count: 3, spread: 0.5, speed: 140, range: 380, hp: 0.016, style: 'hellfire' },
        moves: {
            // 五芒星：主角腳下畫一顆五芒星，五道線一道接一道燒起來（站在線和線之間的空格）
            pentagram: { cd: 7, reach: 420, windup: 1.0, stagger: 0.18, size: 150, width: 14, dmg: 1.4, hp: 0.13, recover: 0.8 },
            // 獄火輪：以自己為圓心，一道道火線像時鐘一樣掃一整圈（離遠一點、站在兩道之間）；半血後反方向錯開半格再掃一圈
            wheel: { cd: 9, reach: 320, windup: 0.9, spokes: 12, every: 0.16, length: 300, width: 16, again: 0.5, dmg: 1.5, hp: 0.13, recover: 1.0 },
            // 獻祭：主角腳下三環由外往內一環一環燒（外環、中環、最後是圓心）：先待在裡面，中環燒完馬上往外走
            sacrifice: { cd: 11, phase2: true, windup: 1.1, get beat() { return telegraph(this.radii[2] * 0.5); }, radii: [240, 160, 80], dmg: 1.4, hp: 0.13, recover: 1.0 },
        },
    },
    // 死亡騎士：近身型，一刀一刀有拍子。考的是「看刀的方向和距離」：三連斬繞到側面、劍圍要貼上去、衝鋒往旁邊閃
    deathKnightBoss: {
        type: 'Boss', name: '死亡騎士', baseHealth: 600, baseAttack: 30, radius: 22,
        imageName: 'armored_melee', art: 'boss_deathknight', imgScaleMultiplier: 4.5, artScale: 6.2, tint: '#283593', tintStrength: 0.6,
        attackRange: 30, attackSpeed: 0.8, moveSpeed: 46, color: '#283593',
        soulDrop: 50, waveSpeedIncreaseFactor: 0.005, slowResist: 0.5,
        moveGap: 0.8,
        // 劍氣：兩道冰藍的劍氣
        barrage: { kind: 'fan', every: 1.6, count: 2, spread: 0.25, speed: 170, range: 400, hp: 0.016, style: 'frost' },
        moves: {
            // 三連斬：面前左一刀、右一刀（扇形），最後一記直劈（一條線），一拍一刀
            combo: { cd: 5, reach: 150, windup: 0.7, beat: 0.45, range: 130, angle: Math.PI / 2.2, offset: 0.55, length: 260, width: 18, dmg: 1.6, hp: 0.12, recover: 0.8 },
            // 劍圍：舉劍轉一整圈，外面一大圈都砍得到，只有貼在他身邊才安全
            whirl: { cd: 8, reach: 260, get windup() { return telegraph(this.radius - this.safe) * 0.7; }, radius: 230, safe: 70, dmg: 1.8, hp: 0.16, recover: 1.0 },
            // 死亡衝鋒：舉盾沿紅線衝過去，停下時把劍插進地裡，凍出一圈冰
            charge: { cd: 9, minRange: 140, reach: 420, get windup() { return telegraph(this.width); }, length: 300, width: 30, travel: 0.25, burst: 90, get burstDelay() { return telegraph(this.burst) * 0.6; }, dmg: 1.6, hp: 0.14, recover: 0.9 },
            // 霜墓：半血後，主角腳下一座接一座冒出冰墓（每一座都落在主角當下站的位置，不能停）
            graves: { cd: 10, phase2: true, windup: 0.5, count: 5, every: 0.55, radius: 46, get fuse() { return telegraph(this.radius); }, dmg: 1.2, hp: 0.1, recover: 0.6 },
        },
    },
    lichBoss: {
        type: 'Boss', name: '墮落亡靈王', baseHealth: 1400, baseAttack: 24, radius: 28,
        imageName: 'armored_melee', art: 'lich_king', imgScaleMultiplier: 4.5, artScale: 4.2, tint: '#B71C1C', tintStrength: 0.6,
        // 施法型：站在遠處，不普攻
        attackRange: 170, attackSpeed: 0.5, moveSpeed: 32, color: '#B71C1C',
        soulDrop: 120, waveSpeedIncreaseFactor: 0.004, slowResist: 0.5,
        moveGap: 0.9,
        // 魂流：兩股轉不停的螺旋，一直噴（彈慢，跟著螺旋的空隙走）
        barrage: { kind: 'spiral', every: 0.35, count: 2, turn: 0.45, speed: 95, range: 380, hp: 0.012, style: 'lich' },
        moves: {
            // 喚骨：舉杖，身邊爬出一圈敵方骷髏
            raise: { cd: 7, windup: 0.8, count: 5, radius: 45, recover: 0.3 },
            // 死亡新星：身邊大紅圈，填滿時炸開（身邊有主角或大軍才放）
            nova: { cd: 7, reach: 220, get windup() { return telegraph(this.radius); }, radius: 120, dmg: 2, hp: 0.3, recover: 1.0 },
            // 詛咒：往主角腳下丟幾團紫色詛咒地面（同毒池，飛行中地上有預警）
            curse: { cd: 9, windup: 0.5, count: 3, spread: 70, recover: 0.3 },
            // 死亡光束：從身上射出幾道紅線（其中一道對準主角），蓄力完一起發射；半血後變六道
            beams: { cd: 10, windup: 1.2, count: 4, countPhase2: 6, length: 520, width: 22, dmg: 2, hp: 0.2, recover: 0.9 },
            // 靈魂螺旋：先畫出第一圈彈道，再連噴幾圈、每圈轉一點，排成螺旋
            spiral: { cd: 8, phase2: true, windup: 0.6, waves: 3, every: 0.3, count: 10, turn: 0.2, speed: 130, range: 400, hp: 0.07, recover: 0.8 },
        },
    },
    eliteAffix: {
        // 這一波起精英怪會帶一個詞綴，牠腳下的圈換顏色（設計波數，見 CONFIG.wave.pace）
        startWave: 21,
        list: {
            // 外觀見 Monster.drawAffix：分裂是繞身的光球，狂暴是腳下的火
            split: { color: '#9CCC65', count: 3, hpMult: 0.35 },
            frenzy: { color: '#FF7043', threshold: 0.5, speedMult: 1.6, atkSpeedMult: 1.5 },
        },
    },
    waveEvents: {
        // startWave 是設計波數（見 CONFIG.wave.pace）；treasureFirst、treasureEvery 是畫面上的波數
        startWave: 6, chance: 0.3,
        // 金魂竊賊不抽：抽的話每波只有 6%，一局可能來四次也可能一次都沒有。改成排程：第一次在 treasureFirst 波之間挑一波沒有新怪登場的（見 firstTreasureWave），
        // 之後每隔 treasureEvery 波（碰到首領波就延到下一波）；其他事件照 chance 抽
        treasureFirst: [3, 5], treasureEvery: [4, 5],
        list: {
            bloodMoon: { icon: 'hordeNight', name: '百鬼夜行', desc: '怪物 ×1.6、經驗 ×2', countMult: 1.6, soulMult: 2, overlay: 'rgba(183, 28, 28, 0.13)', color: '#EF9A9A' },
            eliteTide: { icon: 'evEliteTide', name: '精英潮', desc: '精英怪大量出現', eliteMult: 4, eliteMax: 0.6, color: '#FFD54F' },
            frenzy: { icon: 'claws', name: '躁動', desc: '怪物更快、經驗 ×1.5', speedMult: 1.35, atkSpeedMult: 1.3, soulMult: 1.5, overlay: 'rgba(255, 111, 0, 0.08)', color: '#FFAB91' },
            plague: { icon: 'plague', name: '腐屍狂潮', desc: '腐屍 ×3', bloaterMult: 3, color: '#AED581' },
            treasure: { icon: 'sack', name: '金魂竊賊', desc: '打倒逃跑的竊賊拿大量經驗', thieves: 3, color: '#FFE082', scheduled: true },
        },
    },
    // startWave、chancePerWave 是設計波數（見 CONFIG.wave.pace）
    elite: {
        startWave: 5, chanceBase: 0.03, chancePerWave: 0.004, chanceMax: 0.15,
        hpMult: 3, atkMult: 1.5, sizeMult: 1.25, soulMult: 4,
        tint: '#FFD54F', tintStrength: 0.35,
    },
    wave: {
        // 等於開戰前的大字倒數（COUNTDOWN_SECONDS）：波間沒事做，5 秒 × 50 波 = 一局四分多鐘在等
        betweenTime: 3,
        // 一局 25 波、約 15 分鐘：每一波等於原本 50 波設計裡的 pace 波。怪物強度、數量、精英機率、新怪登場、
        // 生怪間隔都拿 designWave(第幾波) 去查下面這些照 50 波調好的數字，所以這些「第幾波」都是設計波數，不是畫面上的波數。
        // 一波的怪物量等於原本那一波，總量剩一半，一局的時間就剩一半
        pace: 2,
        // 一局的目標：第 finalWave 波最終首領墮落亡靈王出場，打贏算通關（約 15 分鐘）。這兩個是畫面上的波數。
        // 之後可以選擇繼續無盡模式，每波再多乘 endlessGrowth，通常幾波內結束，不會變成一小時的慢慢輸
        finalWave: 25, endlessGrowth: 1.1,
        // 狼群是「看得到的壓力」：普攻打主角有上限（MELEE_HERO_HIT_RATIO），威脅靠數量堆，畫面上怪越多就越危險。
        // 狼與赤鷲的血量配合數量調低，一整波的總血量不變：一箭射一隻的職業（精靈）才不會一波打兩分鐘。
        // 再多、再弱反而變簡單（大軍一刀砍一片、靈魂掉更多），每波 3 隻、狼 5 血時沒強化一半以上通關。
        // 底數給高一點是為了開場：第 1 波只有 2～4 隻時，前幾波畫面上幾乎沒東西可打
        basicBase: 8, basicPerWave: 2.0,
        // 首領的大招都有預警、閃得掉，首領波只靠首領本身沒有壓力（量過：首領波常常比旁邊的波輕鬆）；
        // 帶多一點小怪，變成「一邊閃首領一邊頂住怪群」
        bossEvery: 5, bossWaveCountFactor: 0.8,
        // 每 5 波一輪的怪物數量（索引 = 波數 % 5，0 是首領波另外算）：
        // 首領剛打完那一波明顯變少，讓大軍爽割一輪，再一路加壓到下一隻首領（鋸齒形難度）
        cycleCountFactors: [1, 0.65, 0.92, 1.08, 1.25],
        spawnIntervalBase: 0.9, spawnIntervalPerWave: 0.01, spawnIntervalMin: 0.35,
        firstSpawnDelay: 0.8, packMin: 1, packMax: 4, packSpread: 25,
        // 每 packGrowEvery 波，每一撮最多再多 1 隻：後期一波上百隻，一小撮一小撮慢慢走進上千隻的大軍裡，
        // 畫面上同時只有二三十隻、一波拖到一分鐘。成撮湧進來才有大群對撞的場面
        packGrowEvery: 6,
        bannerDuration: 1.8,
        // 一大波裡的怪海不停頓：這一段的怪都出場之後，場上剩不到 seaStragglers 隻、或過了 seaGrace 秒，下一段就接著出。
        // 清得快的人一路割過去；清得慢的人怪越積越多，被淹沒（docs/core-design.md）
        seaGrace: 10, seaStragglers: 6,
        // 最後一段的怪都出場後，首領最多等這麼久（清光了就馬上來）；沒清完的怪跟著上平台，見 updateBossEntrance
        bossWait: 30,
    },
    // 首領場地（src/arena.js）：平台半徑；首領報完名字後撐 holdTime 秒，再用 collapseTime 秒由外往內塌光（一場最長兩個相加）
    // warnTime：接下來幾秒會塌的那一圈先亮出來；edgeGrace：踩出邊緣多少才算掉下去；depth：岩台側面畫多厚
    arena: {
        radius: 430, holdTime: 12, collapseTime: 78, warnTime: 3, edgeGrace: 6, depth: 46,
        outroTime: 1.3, flashTime: 0.5, chunkEvery: 0.07, chunkLife: 1.1, chunkFall: 170,
        // 最終首領：塌得慢一點（整場更長），而且怪海不停：每 seaEvery 秒從平台邊緣爬上來一批，每過 seaGrowEvery 秒多一隻
        final: { holdTime: 20, collapseTime: 130, seaEvery: 9, seaCount: 5, seaGrowEvery: 25 },
    },
    visuals: {
        slashEffectDuration: 0.15,
        slashEffectColor: 'rgba(255, 255, 255, 0.8)',
        slashEffectWidth: 2,
        slashEffectArcRadius: 15,
        slashEffectArcAngle: Math.PI / 3,
        explosionEffectDuration: 0.35,
        explosionEffectColor: 'rgba(255, 165, 0, 0.8)',
        hitFlashDuration: 0.12,
        deathFadeDuration: 0.3,
        maxParticles: 400,
        shakeDecayPerSec: 30,
        hurtFlashDuration: 0.35,
    },
    orbs: {
        maxOrbsPerDrop: 4,
        popSpeedMin: 40, popSpeedMax: 110,
        popLiftMin: 70, popLiftMax: 130, gravity: 520, bounce: 0.35, bounceStop: 25,
        friction: 4,
        // 剛掉出來的一小段時間不吸，讓「噴出來」看得見
        attractDelay: 0.25,
        attractSpeed: 380, attractAccel: 600,
        // 被吸時的側向弧度與它消失的速度（每秒）
        swirl: 0.9, swirlDecay: 2.5,
        pickupPadding: 8,
        // 數值大的才飄字，避免一大群小怪死掉時滿畫面 +1
        floatTextMinValue: 5,
    },
    nova: {
        // 新星是整個流派的核心（拿第一張就學會），不是偶爾放一下的大招：冷卻再久的話只走新星的人兩次之間撐不住。
        // 傷害照法師流派的輸出對齊：練滿時一發要抵得上法師一個冷卻時間的魂彈（35 時只有四分之一，首領打不動）
        radius: 110, baseDamage: 60, cooldown: 10,
        knockbackFriction: 8,
        effectDuration: 0.4,
        // 大軍狂暴（新星流派「狂潮」卡、戰鼓祭壇）：frenzyDuration 秒內攻擊冷卻走 frenzyAttackRate 倍快
        frenzyDuration: 4, frenzyAttackRate: 1.6,
        frenzyVignette: 'rgba(186, 104, 200, 0.7)',
    },
    draft: {
        optionCount: 3,
        // 打贏首領那一次給幾張傳說選
        bossChoices: 3,
    },
    audio: {
        initialVolume: 0.3,
        initialSfxVolume: 0.5,
    }
};
// 畫面上的第幾波，換成 50 波設計裡的第幾波（見 CONFIG.wave.pace）
export function designWave(wave) { return wave * CONFIG.wave.pace; }
// 一局是 stageCount() 大波，每一大波是 bossEvery 段怪海、最後一段清光後打首領（docs/core-design.md）。
// 程式裡的 wave（gameState.currentWave、怪身上的 wave）數的是「段」：怪的強度、新怪登場、事件都照段排；
// 畫面、紀錄上講的「第幾波」一律是大波，用下面幾支換算，不要自己除
export function stageOf(wave) { return Math.max(1, Math.ceil(wave / CONFIG.wave.bossEvery)); }
export function stageCount() { return CONFIG.wave.finalWave / CONFIG.wave.bossEvery; }
export function isStageEnd(wave) { return wave > 0 && wave % CONFIG.wave.bossEvery === 0; }
// 撐過 cleared 段的進度：第幾大波、那一大波走了幾成。整大波打完算在下一大波的 0%（通關時就是「全部打完」，呼叫端另外講）
export function progressOf(cleared) {
    const n = CONFIG.wave.bossEvery;
    return { stage: Math.floor(cleared / n) + 1, pct: Math.round((cleared % n) / n * 100) };
}
// 門檻的講法（成就、上榜條件）：「打完第 2 波」「打到第 2 波 60%」。cleared 是打完幾段
export function clearedText(cleared) {
    const n = CONFIG.wave.bossEvery;
    if (cleared % n === 0) return `打完第 ${cleared / n} 波`;
    const { stage, pct } = progressOf(cleared);
    return `打到第 ${stage} 波 ${pct}%`;
}
// 每套首領行為（招式）的代號 → 它在 CONFIG 裡的設定名。代號是討伐紀錄（gameState.bossKills）和成就的鍵，
// 一律明寫在這裡：正式建置會把類別名稱壓成一個字母，不能拿類別的 name 當鍵
export const BOSS_KINDS = {
    ColossusBoss: 'boss', PlagueBoss: 'plagueBoss', HunterBoss: 'hunterBoss', DragonBoss: 'dragonBoss',
    BaphometBoss: 'baphometBoss', DeathKnightBoss: 'deathKnightBoss', LichBoss: 'lichBoss',
};
export const FINAL_BOSS_ID = 'LichBoss';
// 首領的外觀：同一套招式（base 是 BOSS_KINDS 的代號）由好幾隻不同的怪來用，每隻只換名字、立繪、代表色。
// 鍵是那隻首領自己的代號。招式、血量、彈幕都照 base 那套
export const BOSS_SKINS = {
    StitchedBoss: { base: 'ColossusBoss', name: '縫合巨人', art: 'boss_stitched', artScale: 5, color: '#7CB342' },
    CerberusBoss: { base: 'DragonBoss', name: '地獄三頭犬', art: 'boss_cerberus', artScale: 5.4, color: '#FF7043' },
    HydraBoss: { base: 'DragonBoss', name: '多頭骨蛇', art: 'boss_hydra', artScale: 5.4, color: '#4FC3F7' },
    WendigoBoss: { base: 'BaphometBoss', name: '鹿角骸獸', art: 'boss_wendigo', artScale: 5.4, color: '#BCAAA4' },
    ToadBoss: { base: 'PlagueBoss', name: '沼澤蟾蜍王', art: 'boss_toad', artScale: 5.2, color: '#C0CA33' },
    RatKingBoss: { base: 'PlagueBoss', name: '瘟疫鼠王', art: 'boss_ratking', artScale: 5.2, color: '#9CCC65' },
    SpiderBoss: { base: 'HunterBoss', name: '骨蜘蛛女王', art: 'boss_spider', artScale: 5.6, color: '#B388FF' },
    BatFiendBoss: { base: 'HunterBoss', name: '巨蝠魔', art: 'boss_batfiend', artScale: 5.2, color: '#FFAB40' },
    BehemothBoss: { base: 'ColossusBoss', name: '骨甲巨獸', art: 'boss_behemoth', artScale: 5.2, color: '#B0BEC5' },
};
export function progressText(cleared) {
    const { stage, pct } = progressOf(cleared);
    return `第 ${stage} 波 ${pct}%`;
}

