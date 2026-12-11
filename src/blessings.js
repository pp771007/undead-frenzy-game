// 祝福與成長：祝福表、流派與稀有祝福、經驗與升級、召喚卡、大招卡
import { ICON_SVGS, IMG_ICON } from './icons.js';
import { ACHV_ICON_SVGS } from './achievement-icons.js';
import { CLASSES } from './registry.js';
import { gameState } from './state.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { Sfx } from './sfx.js';
import { levelUpUnit, spawnUnit } from './hud.js';
import { openDraft, queueDraft } from './draft.js';
import { UNIT_TYPES, classDef, summonBlocked } from './classes.js';
import { classMeta } from './meta.js';

// ---------- 祝福（每 3 波 / 首領波三選一，可疊層）；圖示名稱 = 祝福 id（icons.js） ----------
export const CLEAVE_RADIUS = 35;
// 選了就看得到的變化：橫掃第二層起每層刀光（波及範圍）大多少
const CLEAVE_RADIUS_PER = 8;
export function cleaveRadius() { return CLEAVE_RADIUS + CLEAVE_RADIUS_PER * Math.max(0, bl('cleave') - 1); }
// 擲骨（骷髏）：每砍幾刀擲一根骨頭（第一層），之後每層少砍一刀；只擲給至少 minDist 外、range 內的怪（貼身那隻刀就砍得到）；
// 骨頭是骷髏一刀的幾倍、飛幾秒、拋多高
// every 從 8 起：上限 7 張時第 7 張是每 2 刀擲一根（從 7 起的話第 7 張每一刀都擲）
export const BONE_THROW = { every: 8, range: 240, minDist: 70, mult: 3, flight: 0.45, arc: 46 };
export function boneThrowEvery() { return BONE_THROW.every - Math.max(0, bl('boneThrow') - 1); }
// 爆裂魔眼：炸開的一圈連打中的那隻一起炸，所以傷害比例固定、升級只加範圍——比例跟著張數長的話，單挑首領時就是「主攻擊 +X%」（第 4 條），跟爆裂箭、盾刃同一個做法
export const EYE_BLAST = { radius: 28, radiusPer: 8, share: 0.4 };
export function eyeBlastRadius() { return EYE_BLAST.radius + EYE_BLAST.radiusPer * Math.max(0, bl('eyeBlast') - 1); }
// 留魂（死靈術）：法師每走 step 距離，原地留下一個魂影，替法師射魂彈幾秒（第一層），之後每層多幾秒
export const SOUL_ECHO = { step: 110, time: 2 };
export function soulEchoTime() { return SOUL_ECHO.time + Math.max(0, bl('soulEcho') - 1) * BLESSINGS.soulEcho.per; }
// 傳說「噬魂」：魂彈每打中一隻回最大血量的幾成；「大軍無疆」：兵種數量上限乘幾倍
export const SOUL_LEECH_HP = 0.01, ARMY_BOUNDLESS_MULT = 2;
// 骨盾（死靈術）：碎掉的盾幾秒長回一面
export const BONE_WARD_REGROW = 5;
// 魂蝕（死靈術）：疊幾層炸開；炸開的傷害是幾發魂彈（第一層），之後每層多幾發
export const SOUL_ROT = { stacks: 5, base: 4, per: 2 };
export function soulRotMult() { return SOUL_ROT.base + SOUL_ROT.per * Math.max(0, bl('soulRot') - 1); }
// 寄生眼（眼魔）：被眼魔打中的怪身上睜開一隻眼幾秒（第一層），之後每層多幾秒；
// 那隻眼每幾秒朝 range 內最近的另一隻怪射一發（眼魔一發的幾成）
export const PARASITE_EYE = { time: 2, every: 0.9, range: 170, share: 0.6 };
export function parasiteEyeTime() { return PARASITE_EYE.time + Math.max(0, bl('parasiteEye') - 1) * BLESSINGS.parasiteEye.per; }
// 灼視（眼魔）：被眼魔打中的怪燒幾秒（第一層），之後每層多幾秒；每秒燒眼魔攻擊的幾成（燒傷本身見 monsters.js 的 afflictMonster）
// 第一張只燒 1 秒、之後每張多 1.5 秒（per）：每發各燒各的之後第一張就很痛，亂選拿一張就等於專心拿滿的一半
export const EYE_BURN = { time: 1, dps: 0.35 };
export function eyeBurnTime() { return EYE_BURN.time + Math.max(0, bl('eyeBurn') - 1) * BLESSINGS.eyeBurn.per; }
// 挑釁（骷髏）：砍中的怪幾秒內只追那隻骷髏（第一層），之後每層多幾秒。遠程怪也一樣：被挑釁的血瞳不再射法師
export const BONE_TAUNT = { base: 1, per: 0.5 };
export function boneTauntTime() { const lv = bl('boneTaunt'); return lv ? BONE_TAUNT.base + BONE_TAUNT.per * (lv - 1) : 0; }
// 邪淚（眼魔）：每隻眼魔每打中 every 發，在那隻怪腳下滴一灘腐蝕的淚（半徑 radius，每張 +radiusPer），留 life 秒，
// 每 tick 秒燙一下站在裡面的每一隻怪（那隻眼魔每秒攻擊的 dps 倍）。站著施法的首領照樣站在淚裡（第 16 條）
export const EYE_TEARS = { every: 4, radius: 22, radiusPer: 7, life: 3, tick: 0.5, dps: 0.4 };
export function eyeTearRadius() { return EYE_TEARS.radius + EYE_TEARS.radiusPer * Math.max(0, bl('eyeTears') - 1); }
// 索魂（怨靈）：光環每跳一次放出幾縷魂（每層一縷），各自飛向 range 內最近的不同的怪；一縷是怨靈爆炸的幾成
export const SOUL_SEEK = { range: 260, share: 0.4, speed: 240, turn: 7, life: 2 };
// 寒冥光環（怨靈）：怨靈的光環每跳一次替圈裡的怪結一層霜（殘魂留下的光環、怨骨的骷髏光環也算），每層讓那一跳多扣 per 血，最多幾層看卡的等級。
// 離開光環 grace 秒後開始化，每 melt 秒化一層。首領照樣結霜：把牠留在光環裡越久越痛，這一派打首領靠這張
export const FROST = { per: 2, grace: 1.5, melt: 0.4 };
export function frostCap() { return blessVal('frostAura'); }
// 殘魂（怨靈）：怨靈爆炸後光環在原地多留幾秒（第一層），之後每層多幾秒；照樣每秒緩速、扣光環的傷害
export const LINGER_AURA = { time: 2, tick: 1 };
export function lingerAuraTime() { return LINGER_AURA.time + Math.max(0, bl('lingerAura') - 1) * BLESSINGS.lingerAura.per; }
// 怨嚎（怨靈）：每幾秒尖嘯一次（第一層），之後每層少幾秒；光環裡每隻怪扣 base ＋ 身上每層霜 perFrost。
// 跟寒冥光環搭：霜疊滿（16 層）一聲 180，打首領時罩住牠的幾隻怨靈輪流叫。shard 是每幾層霜噴一片冰屑
// base 壓低：傷害要靠專心疊出來的霜（base 20 時沒拿寒冥光環的亂選也吃得到，亂選亡靈法師 3/12 → 8/12）。
// 怨靈打最終首領一半靠它，而它是三張卡相乘：叫多快（怨嚎）× 霜多厚（寒冥光環）× 幾隻怨靈圍著（召喚卡）。
// 一派 14 種卡時三張都只拿到補卡前一半的級數，乘起來只剩約八分之一（最終首領 80～95 秒，補卡前 12～38 秒），
// 所以三張每一級都給得比補卡前多：怨嚎前兩級縮得多（steps）、寒冥光環每級 8 層、怨靈召喚卡每張 2 隻
export const WRAITH_WAIL = { every: 4, base: 5, perFrost: 10, shard: 3, shardColor: '#B2EBF2' };
export function wraithWailEvery() { return WRAITH_WAIL.every - blessVal('wraithWail'); }
// 怨靈附身：附身幾秒、怨靈爆炸範圍的幾倍內找怪
export const POSSESS_TIME = 6, POSSESS_REACH = 1.2;
// 傳說「連環新星」：新星每炸死一隻怪，冷卻少幾秒
export const NOVA_CHAIN_PER_KILL = 0.5;
// 雙流派「怨骨」：骷髏身上的小光環是怨靈光環的幾成大、多久跳一次；「哀魂新星」傷害是新星的幾成
export const GRUDGE_BONES = { reach: 0.45, tick: 1 }, WAILING_NOVA_SHARE = 0.4;
// 傳說「反骨」（骷髏）：骷髏被打中時回砍一刀（照常砍的那一刀：擲骨、骨槍、橫掃、斬首都算）。
// 打牠的是有身體的怪就砍牠；首領的範圍招、地上的陷阱沒有「誰」，就砍 slack 內最近的那隻。回砍不動自己的攻擊冷卻
export const BONE_RIPOSTE = { slack: 24 };
// 傳說「天眼」（眼魔）：每 every 秒天上睜開巨眼（open 秒睜開），每隻眼魔正盯著的怪各挨一道光柱（眼魔一發的 mult 倍、算眼魔打中），
// 光柱一道接一道落下（間隔 stagger 秒），巨眼再看 linger 秒才閉上
export const SKY_EYE = { every: 12, open: 0.6, stagger: 0.08, linger: 0.7, mult: 4 };
// 傳說「凌空魔眼」（眼魔）：眼魔飄高 lift（上下飄 bob），怪打不到、也不用再退
export const EYE_ALOFT = { lift: 34, bob: 3, bobSpeed: 2.2 };
// 傳說「冥息」（怨靈）：每隻怨靈每 every 秒朝 reach 內最近的怪吐一口冥息（左右各 half 弧度的扇形），扣怨靈爆炸的 share
export const WRAITH_BREATH = { every: 2, reach: 130, half: 0.45, share: 0.6 };
// 傳說「殉魂」（怨靈）：每 every 秒，光環裡怪最多的那隻怨靈亮起來（fuse 秒），自爆，原地馬上再召一隻
export const WRAITH_MARTYR = { every: 10, fuse: 0.6 };
// 傳說「作祟」（怨靈）：一隻怨靈纏著畫面上最強的怪（血量上限最高的），飄在牠頭上（身高的 lift 成），追過去的速度 speed；每 pick 秒重挑一次
export const WRAITH_HAUNT = { speed: 260, lift: 0.45, pick: 0.5 };
// 傳說「魂環」（死靈術）：站著不動時，每輪魂彈改成繞著法師轉（最多 max 顆、半徑 orbit、每秒 spin 弧度），碰到怪（touch 內）就打下去；
// 一走動全部射出去。繞滿了就照常射
export const SOUL_ORBIT = { max: 12, orbit: 44, spin: 2.6, touch: 12 };
// 傳說「骨刺甲」（死靈術）：法師被打中時，身邊爆出 spikes 根骨刺（半徑 radius 內的怪挨魂彈的 mult 倍）；骨刺 out 秒後收回去，收回去之前不會再爆
export const BONE_MAIL = { radius: 70, mult: 3, out: 0.6, spikes: 12 };
// 破土（骷髏）：骷髏改從主角身邊 reach 內最近的怪腳下鑽出來（沒怪就照舊站在主角身邊），鑽出來那一下震傷一圈（那隻骷髏一刀的 mult 倍）；
// 升級只加範圍：打首領時一隻骷髏震一下的傷害不跟著張數長（第 4 條）
export const BONE_RISE = { reach: 220, mult: 3, radius: 34, radiusPer: 8 };
export function boneRiseRadius() { return BONE_RISE.radius + BONE_RISE.radiusPer * Math.max(0, bl('boneRise') - 1); }
// 觸手（眼魔）：每隻眼魔每打中 every 發，被打中的那隻身上伸出觸手，抽打 reach 內最近的幾隻（每張一隻）；每一下是眼魔一發的 share，
// 而且算眼魔打中（灼視、寄生眼、邪淚都吃：同派的卡互相放大，第 6 條）。身邊沒別隻就抽牠自己一下 —— 單挑首領不是空卡，也不會越疊越多下（第 4、16 條）
export const EYE_TENTACLE = { every: 3, reach: 110, share: 0.6 };
// 冥火（怨靈）：在光環裡（或離開光環 window 秒內）倒下的怪炸開冥火，傷害是怨靈爆炸的 share，範圍第一張 radius、每張 +radiusPer。
// 炸死的怪也在光環裡就接著炸，怪越密連得越長；寒冥光環、殘魂讓更多怪死在光環裡
export const WRAITH_PYRE = { share: 0.5, radius: 40, radiusPer: 10, window: 1.2 };
export function wraithPyreRadius() { return WRAITH_PYRE.radius + WRAITH_PYRE.radiusPer * Math.max(0, bl('wraithPyre') - 1); }
// 墓手（死靈術）：法師每射 every 輪魂彈，從法杖射程內最近的幾隻怪腳下伸出骷髏手（每張一隻），扣魂彈的 mult 倍、抓住 hold 秒。
// 首領不吃定身（跳免疫），照樣挨那一下；身邊只有首領時只伸一隻，不會越疊越多下（第 4、15、16 條）
export const GRAVE_HANDS = { every: 4, mult: 3, hold: 1 };
// 骨槍（骷髏）：每隻骷髏每砍 every 刀，朝砍的那隻刺出 count 根骨槍（每張多 countPer 根，扇形散開 fan），每根一條從骷髏往前長 reach、寬 half×2 的直線，
// 碰到的怪各挨那一刀的 mult 倍（砍的那隻也在線上：單挑首領照樣刺得到，第 16 條）。橫掃砍一圈、擲骨砸遠處單隻、破土震一圈；這張是刺穿後面一排
export const BONE_LANCE = { every: 4, count: 1, countPer: 1, fan: 0.4, reach: 90, half: 8, mult: 1 };
export function boneLanceCount() { return bl('boneLance') ? BONE_LANCE.count + (bl('boneLance') - 1) * BONE_LANCE.countPer : 0; }
// ---- 骷髏補到 14 種：每張給骷髏一種新的打法，傷害都是那隻骷髏一刀（attack）的 mult 倍 ----
// 擲顱：每砍 every 刀擲出一顆骷髏頭，在射程（reach）裡的怪之間彈跳，一共咬 steps 隻（不重複）
export const SKULL_TOSS = { every: 5, steps: [2, 3, 4, 5, 6, 7], reach: 140, speed: 360, mult: 0.8, size: 16 };
// 骨籠：每砍 every 刀，那隻怪腳下豎起肋骨籠，合上時扎一下（mult）、關住 hold 秒（每張多 per 秒；首領不吃，只挨扎）
// 骨錘：骷髏每砍 every 刀掄一錘（被打的挨 mult），把那隻怪打飛 dist（每張遠 per）；飛出去的怪撞到的怪各挨 share（每隻只撞一次）
export const SKEL_SMASH = { every: 5, dist: 60, per: 15, mult: 1.5, share: 0.8, size: 34, swing: 0.22 };
export function skelSmashDist() { return SKEL_SMASH.dist + SKEL_SMASH.per * Math.max(0, bl('skelSmash') - 1); }
// 衝鋒：每隻骷髏每 every 秒（每張快 per 秒），朝射程（reach）裡最近的怪衝 time 秒，路上碰到（half）的怪各挨 mult、被撞開 push 格
export const SKEL_CHARGE = { every: 6, per: 0.5, reach: 200, time: 0.3, half: 14, mult: 1, push: 50 };
export function skelChargeEvery() { return SKEL_CHARGE.every - SKEL_CHARGE.per * Math.max(0, bl('skelCharge') - 1); }
// 連斬：每砍 every 刀，回身多砍身邊（reach）的怪 steps 刀，每刀 mult（身邊沒別隻就砍原本那隻）
export const SKEL_FLURRY = { every: 4, steps: [1, 2, 3, 4, 5, 6], reach: 60, mult: 0.6, gap: 0.08 };
// 骨片：骷髏被打中時（每隻 cd 秒一次）迸出 steps 片骨片，飛向射程（reach）裡最近的怪，各挨 mult
export const BONE_SHRAPNEL = { steps: [1, 2, 3, 4, 5, 6], cd: 1, reach: 130, speed: 380, mult: 0.5, size: 12 };
// 墓碑：骷髏倒下的地方立一塊墓碑 life 秒（每張多 per 秒），碰到（hit）的怪每 cd 秒挨 mult、被頂開 push 格
export const GRAVE_STONE = { life: 4, per: 1, hit: 16, push: 40, mult: 1, cd: 0.6, size: 30, rise: 0.25 };
export function graveStoneLife() { return GRAVE_STONE.life + GRAVE_STONE.per * Math.max(0, bl('graveStone') - 1); }
// 怨吼：骷髏打倒怪時吼一聲，身邊（r，每張大 per）的怪挨 mult、往外退 push 格
export const SKEL_HOWL = { r: 56, per: 10, mult: 0.5, push: 70 };
export function skelHowlRadius() { return SKEL_HOWL.r + SKEL_HOWL.per * Math.max(0, bl('skelHowl') - 1); }
// 骨鏈（稀有）：每隻骷髏跟最近的另一隻（range 內）連一條骨鏈，每 tick 秒碰到鏈子（half）的怪挨鏈子兩頭骷髏一刀的 mult 倍
// 配對每 repair 秒重算；畫的鏈子每 link 格一節、高 stripH，最長畫到 range 的 stretch 倍
export const BONE_LINK = { range: 110, tick: 0.5, half: 7, mult: 0.5, link: 6, repair: 0.2, stripH: 8, stretch: 1.3, waist: 3 };
// 骨棘（稀有）：骷髏身上長滿骨棘，每 tick 秒貼著牠（身體外 reach 格內）的怪挨 mult
export const BONE_THORNS = { reach: 10, tick: 0.5, mult: 0.4, size: 48 };
// 掃視（眼魔）：每隻眼魔射出 count 道視線（每張多 countPer 道，平均分開），以每秒 spin 弧度繞著牠轉，長 reach、寬 half×2；
// 身邊 reach 內有怪才睜開，每 tick 秒掃到的怪挨眼魔攻擊的 share 倍。分裂凝視多射幾發、爆裂魔眼炸一圈、觸手抽身邊、邪淚滴地上；
// 這張是一直轉的光線，掃過貼近眼魔的怪堆（單挑首領時每轉一圈掃到牠幾次，第 16 條）
export const EYE_SWEEP = { count: 1, countPer: 1, spin: 1.6, reach: 120, half: 6, tick: 0.25, share: 0.3 };
export function eyeSweepCount() { return bl('eyeSweep') ? EYE_SWEEP.count + (bl('eyeSweep') - 1) * EYE_SWEEP.countPer : 0; }
// ---- 眼魔補到 14 種：每張給眼魔一種新打法，傷害都是那隻眼魔攻擊（attack）的 share 倍 ----
// 僵視：眼魔打中的怪慢 amount（首領照 slowResist 打折）time 秒，每張多 per 秒
export const EYE_SLOW = { amount: 0.4, time: 1, per: 0.5 };
export function eyeSlowTime() { return EYE_SLOW.time + EYE_SLOW.per * Math.max(0, bl('eyeSlow') - 1); }
// 眩光：每隻眼魔每攻擊 every 次，朝目標閃一道扇形強光（長 reach、每張長 per，半角 half 弧度），照到的怪挨 share、暈 stun 秒（首領不吃暈，照樣挨）
export const EYE_FLASH = { every: 5, reach: 90, per: 15, half: 0.55, stun: 0.5, share: 0.5 };
export function eyeFlashReach() { return EYE_FLASH.reach + EYE_FLASH.per * Math.max(0, bl('eyeFlash') - 1); }
// 光痕：眼魔的彈飛過的路留一道金光 life 秒（每張多 per），每 tick 秒燒碰到（half）的怪 share
export const EYE_TRAIL = { life: 1, per: 0.5, tick: 0.25, half: 6, share: 0.15 };
export function eyeTrailLife() { return EYE_TRAIL.life + EYE_TRAIL.per * Math.max(0, bl('eyeTrail') - 1); }
// 瞳裂：眼魔打倒的怪炸出 steps 顆碎瞳，飛向射程（reach）裡最近的怪，各挨 share
export const EYE_SPLINTER = { steps: [1, 2, 3, 4, 5, 6], reach: 120, speed: 380, share: 0.6, size: 12 };
// 瞬目：怪貼近（眼魔本來就會退的距離）時，眼魔一眨眼往遠離那隻怪的方向閃開 dist，原地炸一圈（r）share；每隻每 every 秒一次（每張快 per）
// 眼雷：每隻眼魔每攻擊 every 次，在原地留一顆眼雷 life 秒；怪走進 trigger 就炸開一圈（r，每張大 per）share
export const EYE_MINE = { every: 5, life: 8, trigger: 26, r: 44, per: 8, share: 1.5, size: 14 };
export function eyeMineRadius() { return EYE_MINE.r + EYE_MINE.per * Math.max(0, bl('eyeMine') - 1); }
// 繞瞳：每隻眼魔身邊繞 steps 顆小眼珠（半徑 r、每秒 spin 弧度），每 tick 秒看一次碰到（hit）的怪，同一隻眼魔的眼珠每 cd 秒撞同一隻怪一下 share
// 漩瞳：全部眼魔每打中 every 發，被打的怪身上開一個金色漩渦 life 秒，把半徑 r（每張大 per）裡的怪捲到中心，收攏時中心 core 內的怪挨 share
export const EYE_VORTEX = { every: 6, life: 0.8, r: 60, per: 10, core: 34, share: 1 };
export function eyeVortexRadius() { return EYE_VORTEX.r + EYE_VORTEX.per * Math.max(0, bl('eyeVortex') - 1); }
// 怒視：眼魔被怪打時瞪回去，打牠的那隻挨 steps 道視線（每道 share）、被頂開 push 格；每隻 cd 秒一次
// 怒視：有怪貼近法師（near 內）時，每隻眼魔每 cd 秒瞪最貼近的那隻一下：挨 steps 道視線（每道 share）、被頂開 push 格
export const EYE_GLARE = { steps: [1, 2, 3, 4, 5, 6], near: 70, share: 0.6, push: 40, cd: 1 };
// 孵眼（稀有）：全部眼魔每打中 every 發，被打的那隻怪身上孵出一隻小眼魔，飄 life 秒，每 rate 秒朝射程（range）裡最近的怪射一發 share（小眼魔的彈不再算打中，不會一直孵）
export const EYE_HATCH = { every: 12, life: 6, rate: 1, range: 140, share: 0.5, speed: 300, size: 18 };
// 石化凝視（稀有）：同一隻怪 window 秒內被眼魔打中 hits 發就石化 stone 秒（不能動）；石化的怪倒下時碎開，一圈（r）的怪挨 share。
// 首領石化不了（stun 回 false），石殼當場碎開、連首領一起炸（打首領不是空卡）
export const EYE_STONE = { hits: 3, window: 2, stone: 1.5, r: 50, share: 1 };
// ---- 怨靈補到 14 種：傷害都是那隻怨靈爆炸（explosionDamage）的 share 倍；沒有怨靈經手的（冥袍、鬼門）照怨靈現在的等級算 ----
// 纏身：光環每跳一次，裡面的怪被怨氣纏上 time 秒（每張多 per），每 tick 秒扣 share —— 走出光環也還在扣
export const WRAITH_CLING = { time: 1, per: 0.5, tick: 0.5, share: 0.12 };
export function wraithClingTime() { return WRAITH_CLING.time + WRAITH_CLING.per * Math.max(0, bl('wraithCling') - 1); }
// 冥霧：怨靈每走 step 格在腳下留一團霧（半徑 r），留 life 秒（每張多 per）；霧裡的怪每 tick 秒慢 slow、扣 share
export const WRAITH_MIST = { step: 18, r: 24, life: 2, per: 0.5, tick: 0.5, slow: 0.3, share: 0.1 };
export function wraithMistLife() { return WRAITH_MIST.life + WRAITH_MIST.per * Math.max(0, bl('wraithMist') - 1); }
// 勾魂：每隻怨靈每 every 秒（每張快 per），把光環外 reach 倍光環內最近的一隻怪勾進光環裡（勾到離怨靈 into 倍光環），挨 share
export const WRAITH_HOOK = { every: 5, per: 0.5, reach: 1.8, into: 0.4, share: 0.5 };
export function wraithHookEvery() { return WRAITH_HOOK.every - WRAITH_HOOK.per * Math.max(0, bl('wraithHook') - 1); }
// 鬼域交疊：怪 window 秒內被兩隻不同的怨靈光環跳到（站在兩圈光環重疊的地方），多挨 steps 下（每下 share）；同一隻怪 cd 秒最多一次
export const WRAITH_OVERLAP = { steps: [1, 2, 3, 4, 5, 6], share: 0.25, window: 1, cd: 0.9 };
// 鬼門衝出的小鬼魂：飛向 reach 內最近的怪，撞上炸一小圈（r）share
export const WRAITH_GHOST = { reach: 200, speed: 220, r: 34, share: 0.5, size: 16 };
// 怨咒：光環跳到的怪被下咒 time 秒；你的魂彈打中下了咒的怪就引爆，挨那隻怨靈爆炸傷害的 share（每張多 per）
export const WRAITH_CURSE = { time: 2, share: 0.5, per: 0.25, size: 14 };
export function wraithCurseShare() { return WRAITH_CURSE.share + WRAITH_CURSE.per * Math.max(0, bl('wraithCurse') - 1); }
// 冥袍：你身邊也罩一圈怨靈光環（半徑 r，每張大 per），每 tick 秒跟怨靈光環一樣減速、扣怨靈光環的傷害（霜、冥火都認）
export const WRAITH_MANTLE = { r: 50, per: 10, tick: 1, slow: 0.4 };
export function wraithMantleRadius() { return WRAITH_MANTLE.r + WRAITH_MANTLE.per * Math.max(0, bl('wraithMantle') - 1); }
// 驚魂：怪剛走進光環（上一跳不在任何光環裡）時嚇一跳，挨 steps 下（每下 share）
export const WRAITH_STARTLE = { steps: [1, 2, 3, 4, 5, 6], share: 0.3, gone: 1.2 };
// ---- 法師派（主角自己）補到 14 種：傷害照魂彈（mageBoltDamage）或新星（getNovaDamage）的倍數 ----
// 餘震：新星炸完 delay 秒，從同一個地方再滾出一圈 reach 倍（每張大 per）的餘震，挨新星的 share
export const NOVA_ECHO = { delay: 0.4, reach: 1.3, per: 0.15, share: 0.6 };
export function novaEchoReach() { return NOVA_ECHO.reach + NOVA_ECHO.per * Math.max(0, bl('novaEcho') - 1); }
// 死亡宣告：每 every 秒宣告你身邊 reach 內血最多的怪，time 秒後咬牠一口（魂彈的 mult 倍，每張多 per）
export const DOOM_MARK = { every: 8, reach: 220, time: 3, mult: 6, per: 2, size: 22 };
export function doomMult() { return DOOM_MARK.mult + DOOM_MARK.per * Math.max(0, bl('doomMark') - 1); }
// 魂珠：魂彈每打中 every 發，被打的怪掉一顆魂珠（留 life 秒）；你走過去撿到，往四周射 steps 顆魂彈
export const SOUL_MOTE = { every: 12, life: 8, pick: 24, steps: [3, 4, 5, 6, 7, 8], size: 20 };
// 落棺：每 every 秒，天上砸下 steps 口棺材到你身邊 reach 內的怪頭上，落地壓扁半徑 r 的怪（魂彈的 share 倍）
export const COFFIN_DROP = { every: 6, reach: 200, steps: [2, 3, 4, 5, 6, 7], fall: 0.5, r: 30, share: 1.5, size: 34 };
// 冥鎖：每 every 秒用鎖鏈鎖住你身邊 reach 內最近的 n 隻怪 time 秒（每張久 per），鎖上那下挨魂彈的 bind 倍；鎖著時一隻挨打，其他幾隻挨 share
export const SHACKLE = { every: 6, n: 3, reach: 160, time: 2, per: 0.5, bind: 1, share: 0.3 };
export function shackleTime() { return SHACKLE.time + SHACKLE.per * Math.max(0, bl('soulShackle') - 1); }
// 骨潮：每 every 秒往你身邊怪最擠的方向湧出一道扇形（arc 弧度）的骨潮，湧到 reach（每張遠 per）；碰到的怪挨魂彈的 share、被往外推 push
export const BONE_SURGE = { every: 7, reach: 140, per: 20, speed: 300, arc: 1.4, band: 16, share: 1.5, push: 40 };
export function boneSurgeReach() { return BONE_SURGE.reach + BONE_SURGE.per * Math.max(0, bl('boneSurge') - 1); }
// 冥紙：每 every 秒從你身上往四周灑出 steps 張燒著的冥紙，飄 life 秒；碰到的怪各挨魂彈的 share（每張紙每隻怪一次）
export const JOSS_PAPER = { every: 6, steps: [4, 5, 6, 7, 8, 9], life: 2.2, speed: 75, r: 12, share: 0.8, size: 18 };
// 骨蛇（稀有）：每 every 秒你身邊鑽出一條骨蛇 life 秒，往怪最擠的地方鑽；每 tick 秒蛇頭和身體碰到的怪挨魂彈的 share
export const BONE_SERPENT = { every: 12, life: 4, speed: 160, turn: 3.2, segs: 12, gap: 8, tick: 0.5, r: 13, share: 1.2, size: 22 };
// 死神降臨（稀有）：每 every 秒死神在你身邊現身 life 秒，每 swing 秒朝最近的怪揮一鐮（半徑 reach、arc 弧度），挨魂彈的 share
export const REAPER = { every: 15, life: 4, swing: 0.8, sweep: 0.25, reach: 80, arc: 2.4, share: 2.5, size: 60 };
// 鬼門（稀有）：每 every 秒在你身邊 reach 內怪最擠的地方開一道鬼門 life 秒，每 rate 秒衝出一隻小鬼魂撞最近的怪（同分魂的鬼魂）
export const WRAITH_GATE = { every: 10, life: 3, rate: 0.3, reach: 240 };
// 百鬼夜行（稀有）：每 every 秒全部怨靈一起衝向你身邊 reach 內怪最擠的地方（time 秒衝到），一到就跳一次光環
export const WRAITH_PARADE = { every: 8, reach: 220, time: 0.45, spread: 30 };
// 鬼火（怨靈）：每隻怨靈身邊繞 count 團鬼火（每張多 countPer 團），在光環 ring 倍的地方以每秒 spin 弧度繞，每 tick 秒燒半徑 r 內的怪，
// 一下是光環一跳的 mult 倍（燒到的怪算在光環裡：冥火認）。光環罩一圈、怨嚎叫一聲、索魂飛去撞最近的；這張是沿著光環邊轉、掃到誰燒誰
export const WRAITH_WISP = { count: 2, countPer: 1, ring: 0.8, spin: 2.2, r: 16, tick: 0.25, mult: 0.6 };
export function wraithWispCount() { return bl('wraithWisp') ? WRAITH_WISP.count + (bl('wraithWisp') - 1) * WRAITH_WISP.countPer : 0; }
// 穿魂（死靈術）：魂彈打中後穿過去，往前（跟飛行方向夾角 cos ≥ cone）reach 內最近、這顆還沒打過的怪飛，再打 count 隻（每張多 countPer 隻），
// 每穿一隻傷害 ×share；前面沒有怪（單挑首領）就回頭再咬打中的那隻一下（只一下：不會越疊越多，第 4、16 條）。每一下都算魂彈打中：魂蝕照疊
export const SOUL_PIERCE = { count: 1, countPer: 1, reach: 140, cone: 0.5, share: 0.7 };
export function soulPierceCount() { return bl('soulPierce') ? SOUL_PIERCE.count + (bl('soulPierce') - 1) * SOUL_PIERCE.countPer : 0; }
// 10% 以下留一位小數：四捨五入成整數的話 0.2% 寫成 0%、2.5% 寫成 3%，卡上的數字跟實際不一樣
const PCT_DECIMAL_BELOW = 10;
export const pct = (v) => { const x = v * 100; return `${Math.abs(x) < PCT_DECIMAL_BELOW ? +x.toFixed(1) : Math.round(x)}%`; };
// 卡面的秒數：整數照寫（前面帶空格）、半秒寫「半秒」、1.5 寫「1 秒半」。卡面不寫小數（docs/balance.md 第七節第 9 條），
// 其他的（0.25、1.4…）寫不成這樣就直接報錯：那張卡要改寫法（每秒幾下、白話），或把數字改成整數、半秒
export function secText(v) {
    const r = Math.round(v * 2) / 2;
    if (Math.abs(r - v) > 1e-6 || r <= 0) throw new Error(`卡面秒數 ${v} 寫不成整數或半秒`);
    return r === 0.5 ? '半秒' : Number.isInteger(r) ? ` ${r} 秒` : ` ${Math.floor(r)} 秒半`;
}
// 卡面的「幾倍」用中文寫（翻倍、三倍）：阿拉伯數字接「倍」一律不准上卡面（第 9 條），因為多半是「某個看不到的傷害的幾倍」
const TIMES_WORDS = { 2: '翻倍', 3: '三倍', 4: '四倍', 5: '五倍' };
export function timesText(n) {
    const w = TIMES_WORDS[n];
    if (!w) throw new Error(`卡面倍數 ${n} 沒有中文寫法`);
    return w;
}
// 全軍通用的祝福（骷髏、怨靈、眼魔都吃）：卡片標「全軍」、不算進任何流派。
// 堅甲、嗜魂不歸骷髏流派：說明寫的是「召喚物」，掛骷髏頭像會讓人以為只對骷髏有效
// 七個職業都抽得到的東西（全軍、靈魂流派、永久強化、成就）名字不要用亡靈法師的用語（骨、亡者、新星…）
export const ARMY_SCHOOL = 'army';
// 雙流派傳說：祝福寫 duo: [流派A, 流派B]，跟其他傳說一樣隨機出。不算進任何一個流派的層數
export const DUO_SCHOOL = 'duo';
// 通用的那派（經驗收割、牽引、魂震）：每個職業的 schools 都列了它，但它不是職業自己的路線
export const SOUL_SCHOOL = 'soul';
// 詛咒疊出來的整局乘數（見 runMods）
export const RUN_MOD_KEYS = ['soulMult', 'mageHpMult', 'hpMult', 'atkMult', 'speedMult', 'eliteMult', 'collapseMult'];
// school：所屬流派（見 SCHOOLS）；全軍都吃的寫 ARMY_SCHOOL，不算進任何流派
// 亡靈法師一局約 40 次三選一，抽卡不偏向任何流派。每個流派的普通卡加起來約 20 層：只走一條路剛好拿得到最後，
// 什麼都拿只會每條路都半吊子（專精才有爆發）。每一張都要選下去就看得到變化：數量、體型、範圍、頻率，不只是傷害數字。
// 移速、多射幾發這種疊多了會失控的，上限低一點
export const BLESSINGS = {
    // 擲骨：近戰的骷髏也搆得到後排，骷髏越多骨頭越多（不做「傷害 +X%」的卡，docs/balance.md 第七節）
    boneThrow: { school: 'skel', name: '擲骨', max: 7, per: 1, desc: b => bl('boneThrow') ? `少砍 ${b.per} 刀就擲一根` : `骷髏每砍 ${BONE_THROW.every} 刀，擲一根骨頭砸向遠處的怪`,
        totalDesc: () => `骷髏每砍 ${boneThrowEvery()} 刀擲一根骨頭` },
    // 每張 16%，第 7 張只補到 100%：刀光波及的傷害拿滿也不超過砍中那一刀
    cleave: { school: 'skel', name: '橫掃', max: 7, per: 0.16, steps: [0.16, 0.32, 0.48, 0.64, 0.8, 0.96, 1], desc: () => bl('cleave') ? '橫掃更痛，刀光變大' : '骷髏一刀砍到周圍的怪',
        totalDesc: () => '骷髏一刀砍到周圍的怪' },
    boneArmor: { school: ARMY_SCHOOL, name: '堅甲', needsSummon: true, max: 5, per: 0.3, desc: b => `召喚物血量 +${pct(b.per)}` },
    swiftBones: { school: 'skel', name: '疾骨', max: 5, per: 0.12, desc: b => `骷髏移速 +${pct(b.per)}` },
    // 舉盾：每隻骷髏補出來時帶著幾層盾，每層擋掉一次攻擊（盾掛在骷髏身上，看得到還剩沒剩）。
    // 「骨盾」這個名字給死靈術繞著主角的那張（亡靈法師的經典招式）
    boneShield: { school: 'skel', name: '舉盾', max: 5, per: 1, desc: b => `每隻骷髏多擋 ${b.per} 次攻擊` },
    // 挑釁：骷髏把怪從法師身上拉走（被挑釁的怪到那隻骷髏之間有一條骨白色的線）
    boneTaunt: { school: 'skel', name: '挑釁', max: 6, per: BONE_TAUNT.per, desc: b => bl('boneTaunt') ? `被挑釁的怪多追${secText(b.per)}` : `骷髏砍中的怪${secText(BONE_TAUNT.base)}內只追那隻骷髏`,
        totalDesc: () => `骷髏砍中的怪${secText(boneTauntTime())}內只追那隻骷髏` },
    // 破土：骷髏不再從法師身邊走過去，直接從前線的怪腳下冒出來 —— 補兵越快、陣亡越多，鑽出來震的次數越多
    boneRise: { school: 'skel', name: '破土', max: 6, per: BONE_RISE.radiusPer, desc: () => bl('boneRise') ? '震開的範圍再大一圈' : '骷髏從怪腳下鑽出來，震傷一圈',
        totalDesc: () => '骷髏從怪腳下鑽出來，震傷一圈' },
    // 骨槍：骷髏的刀搆不到後排，砍幾刀就刺穿一整排 —— 骷髏越多、砍得越快，骨槍越密
    boneLance: { school: 'skel', name: '骨槍', max: 6, per: BONE_LANCE.countPer, desc: b => bl('boneLance') ? `多刺 ${b.per} 根骨槍` : `骷髏每砍 ${BONE_LANCE.every} 刀，往前刺出一根骨槍，刺穿一整排的怪`,
        totalDesc: () => `骷髏每砍 ${BONE_LANCE.every} 刀，往前刺出 ${boneLanceCount()} 根骨槍` },
    skullToss: { school: 'skel', name: '擲顱', max: 6, steps: SKULL_TOSS.steps, desc: () => bl('skullToss') ? `多彈 ${stepUp('skullToss')} 隻` : `骷髏每砍 ${SKULL_TOSS.every} 刀擲出一顆骷髏頭，在怪之間彈跳咬 ${SKULL_TOSS.steps[0]} 隻`,
        totalDesc: () => `骷髏每砍 ${SKULL_TOSS.every} 刀擲出一顆骷髏頭，在怪之間彈跳咬 ${blessVal('skullToss')} 隻` },
    skelSmash: { school: 'skel', name: '骨錘', max: 6, per: SKEL_SMASH.per, desc: () => bl('skelSmash') ? '打得更遠' : `骷髏每砍 ${SKEL_SMASH.every} 刀掄一錘，把怪打飛、撞傷路上的怪`,
        totalDesc: () => `骷髏每砍 ${SKEL_SMASH.every} 刀掄一錘，把怪打飛、撞傷路上的怪` },
    skelCharge: { school: 'skel', name: '衝鋒', max: 6, per: SKEL_CHARGE.per, desc: () => bl('skelCharge') ? '衝得更勤' : `每${secText(SKEL_CHARGE.every)}骷髏朝怪衝過去，撞開路上的怪`,
        totalDesc: () => `每${secText(skelChargeEvery())}骷髏朝怪衝過去，撞開路上的怪` },
    skelFlurry: { school: 'skel', name: '連斬', max: 6, steps: SKEL_FLURRY.steps, desc: () => bl('skelFlurry') ? `多砍 ${stepUp('skelFlurry')} 刀` : `骷髏每砍 ${SKEL_FLURRY.every} 刀，回身多砍旁邊的怪 ${SKEL_FLURRY.steps[0]} 刀`,
        totalDesc: () => `骷髏每砍 ${SKEL_FLURRY.every} 刀，回身多砍旁邊的怪 ${blessVal('skelFlurry')} 刀` },
    boneShrapnel: { school: 'skel', name: '骨片', max: 6, steps: BONE_SHRAPNEL.steps, desc: () => bl('boneShrapnel') ? `多迸 ${stepUp('boneShrapnel')} 片` : `骷髏被打中時迸出 ${BONE_SHRAPNEL.steps[0]} 片骨片射向附近的怪`,
        totalDesc: () => `骷髏被打中時迸出 ${blessVal('boneShrapnel')} 片骨片射向附近的怪` },
    graveStone: { school: 'skel', name: '墓碑', max: 6, per: GRAVE_STONE.per, desc: b => bl('graveStone') ? `墓碑多立${secText(b.per)}` : `骷髏倒下的地方立起墓碑${secText(GRAVE_STONE.life)}，撞上的怪被扎、被頂開`,
        totalDesc: () => `骷髏倒下的地方立起墓碑${secText(graveStoneLife())}，撞上的怪被扎、被頂開` },
    skelHowl: { school: 'skel', name: '怨吼', max: 6, per: SKEL_HOWL.per, desc: () => bl('skelHowl') ? '吼得更遠' : '骷髏打倒怪時怨吼一聲，嚇退身邊的怪',
        totalDesc: () => '骷髏打倒怪時怨吼一聲，嚇退身邊的怪' },
    wraithCling: { school: 'wraith', name: '纏身', max: 6, per: WRAITH_CLING.per, desc: b => bl('wraithCling') ? `多纏${secText(b.per)}` : `光環裡的怪被怨氣纏上，走出光環還扣${secText(WRAITH_CLING.time)}`,
        totalDesc: () => `光環裡的怪被怨氣纏上，走出光環還扣${secText(wraithClingTime())}` },
    wraithMist: { school: 'wraith', name: '冥霧', max: 6, per: WRAITH_MIST.per, desc: b => bl('wraithMist') ? `霧多留${secText(b.per)}` : `怨靈走過的地方留下冥霧${secText(WRAITH_MIST.life)}，霧裡的怪變慢、扣血`,
        totalDesc: () => `怨靈走過的地方留下冥霧${secText(wraithMistLife())}，霧裡的怪變慢、扣血` },
    wraithHook: { school: 'wraith', name: '勾魂', max: 6, per: WRAITH_HOOK.per, desc: () => bl('wraithHook') ? '勾得更勤' : `每${secText(WRAITH_HOOK.every)}怨靈把光環外最近的怪勾進光環`,
        totalDesc: () => `每${secText(wraithHookEvery())}怨靈把光環外最近的怪勾進光環` },
    wraithOverlap: { school: 'wraith', name: '鬼域交疊', max: 6, steps: WRAITH_OVERLAP.steps, desc: () => bl('wraithOverlap') ? `多挨 ${stepUp('wraithOverlap')} 下` : `兩圈光環重疊處的怪，每跳一次多挨 ${WRAITH_OVERLAP.steps[0]} 下`,
        totalDesc: () => `兩圈光環重疊處的怪，每跳一次多挨 ${blessVal('wraithOverlap')} 下` },
    wraithCurse: { school: 'wraith', name: '怨咒', max: 6, per: WRAITH_CURSE.per, desc: () => bl('wraithCurse') ? '引爆更痛' : '光環裡的怪被下咒，你的魂彈打中就引爆',
        totalDesc: () => '光環裡的怪被下咒，你的魂彈打中就引爆' },
    wraithMantle: { school: 'wraith', name: '冥袍', max: 6, per: WRAITH_MANTLE.per, desc: () => bl('wraithMantle') ? '罩得更大' : '你身邊也罩一圈怨靈光環',
        totalDesc: () => '你身邊也罩一圈怨靈光環' },
    wraithStartle: { school: 'wraith', name: '驚魂', max: 6, steps: WRAITH_STARTLE.steps, desc: () => bl('wraithStartle') ? `多嚇 ${stepUp('wraithStartle')} 下` : `怪剛走進光環時嚇一跳，挨 ${WRAITH_STARTLE.steps[0]} 下`,
        totalDesc: () => `怪剛走進光環時嚇一跳，挨 ${blessVal('wraithStartle')} 下` },
    novaEcho: { school: 'mage', name: '餘震', max: 6, per: NOVA_ECHO.per, desc: () => bl('novaEcho') ? '震得更遠' : '新星炸完，再滾出一圈更大的餘震',
        totalDesc: () => '新星炸完，再滾出一圈更大的餘震' },
    doomMark: { school: 'mage', name: '死亡宣告', max: 6, per: DOOM_MARK.per, desc: () => bl('doomMark') ? '咬得更痛' : `每${secText(DOOM_MARK.every)}宣告身邊最硬的怪，${secText(DOOM_MARK.time).trim()}後咬牠一大口`,
        totalDesc: () => `每${secText(DOOM_MARK.every)}宣告身邊最硬的怪，${secText(DOOM_MARK.time).trim()}後咬牠一大口` },
    soulMote: { school: 'mage', name: '魂珠', max: 6, steps: SOUL_MOTE.steps, desc: () => bl('soulMote') ? `多射 ${stepUp('soulMote')} 顆` : `魂彈每中 ${SOUL_MOTE.every} 發掉魂珠，撿到就往四周射 ${SOUL_MOTE.steps[0]} 顆`,
        totalDesc: () => `魂彈每中 ${SOUL_MOTE.every} 發掉魂珠，撿到就往四周射 ${blessVal('soulMote')} 顆` },
    coffinDrop: { school: 'mage', name: '落棺', max: 6, steps: COFFIN_DROP.steps, desc: () => bl('coffinDrop') ? `多砸 ${stepUp('coffinDrop')} 口` : `每${secText(COFFIN_DROP.every)}天上砸下 ${COFFIN_DROP.steps[0]} 口棺材，壓扁身邊的怪`,
        totalDesc: () => `每${secText(COFFIN_DROP.every)}天上砸下 ${blessVal('coffinDrop')} 口棺材，壓扁身邊的怪` },
    soulShackle: { school: 'mage', name: '冥鎖', max: 6, per: SHACKLE.per, desc: () => bl('soulShackle') ? '鎖得更久' : `每${secText(SHACKLE.every)}鎖住身邊 ${SHACKLE.n} 隻怪${secText(SHACKLE.time)}，打一隻其他的也痛`,
        totalDesc: () => `每${secText(SHACKLE.every)}鎖住身邊 ${SHACKLE.n} 隻怪${secText(shackleTime())}，打一隻其他的也痛` },
    boneSurge: { school: 'mage', name: '骨潮', max: 6, per: BONE_SURGE.per, desc: () => bl('boneSurge') ? '湧得更遠' : `每${secText(BONE_SURGE.every)}往怪多的那邊湧出骨潮，撞開路上的怪`,
        totalDesc: () => `每${secText(BONE_SURGE.every)}往怪多的那邊湧出骨潮，撞開路上的怪` },
    jossPaper: { school: 'mage', name: '冥紙', max: 6, steps: JOSS_PAPER.steps, desc: () => bl('jossPaper') ? `多灑 ${stepUp('jossPaper')} 張` : `每${secText(JOSS_PAPER.every)}灑出 ${JOSS_PAPER.steps[0]} 張冥紙，飄過的怪被燒傷`,
        totalDesc: () => `每${secText(JOSS_PAPER.every)}灑出 ${blessVal('jossPaper')} 張冥紙，飄過的怪被燒傷` },
    lifesteal: { school: ARMY_SCHOOL, name: '嗜魂', needsSummon: true, max: 2, per: 0.15, desc: b => `召喚物造成傷害的 ${pct(b.per)} 回血` },
    splitGaze: { school: 'eye', name: '分裂凝視', max: 5, per: 1, desc: b => `眼魔每次多射 ${b.per} 發` },
    // 寄生眼：眼魔打到的怪變成替你開火的砲台，怪越密射得越多
    parasiteEye: { school: 'eye', name: '寄生眼', max: 7, per: 1, desc: b => bl('parasiteEye') ? `寄生眼多睜 ${b.per} 秒` : `被眼魔打中的怪身上睜開一隻眼 ${PARASITE_EYE.time} 秒，替你射牠身邊的怪`,
        totalDesc: () => `被眼魔打中的怪睜開寄生眼 ${parasiteEyeTime()} 秒` },
    eyeBlast: { school: 'eye', name: '爆裂魔眼', max: 7, per: EYE_BLAST.radiusPer, desc: () => bl('eyeBlast') ? '炸開的範圍再大一圈' : '眼魔的彈命中時炸開一圈',
        totalDesc: () => '眼魔的彈命中時炸開一圈' },
    // 灼視：換掉「破綻凝視」（骷髏打眼魔射過的怪更痛：要兩種兵剛好打同一隻，玩家管不了，docs/balance.md 第七節）
    eyeBurn: { school: 'eye', name: '灼視', max: 6, per: 1.5, desc: b => bl('eyeBurn') ? `每發多燒${secText(b.per)}` : `眼魔打中的怪燒起來，每發各燒${secText(EYE_BURN.time)}`,
        totalDesc: () => `眼魔打中的怪燒起來，每發各燒${secText(eyeBurnTime())}` },
    // 邪淚：眼魔流下的黃綠腐蝕淚滴在怪腳下，跟灼視（燒被打中的那隻）、爆裂魔眼（命中那一下炸一圈）不同：淚留在地上，後來走進去的也燙
    eyeTears: { school: 'eye', name: '邪淚', max: 5, per: EYE_TEARS.radiusPer, desc: () => bl('eyeTears') ? '淚灘再大一圈' : `眼魔每打中 ${EYE_TEARS.every} 發，在怪腳下滴一灘腐蝕淚`,
        totalDesc: () => `眼魔每打中 ${EYE_TEARS.every} 發，在怪腳下滴一灘腐蝕淚` },
    // 觸手：眼魔打中的怪變成鞭子的根，一發變好幾發 —— 每一鞭都算眼魔打中，灼視、寄生眼、邪淚跟著多出來
    eyeTentacle: { school: 'eye', name: '觸手', max: 6, per: 1, desc: b => bl('eyeTentacle') ? `觸手多抽 ${b.per} 隻` : `眼魔每打中 ${EYE_TENTACLE.every} 發，觸手抽打身邊的怪`,
        totalDesc: () => `眼魔每打中 ${EYE_TENTACLE.every} 發，觸手抽打身邊 ${bl('eyeTentacle')} 隻怪` },
    // 掃視：眼魔被怪貼近時不再只是退，睜開的視線一直轉、掃過貼身那圈
    eyeSweep: { school: 'eye', name: '掃視', max: 6, per: EYE_SWEEP.countPer, desc: () => bl('eyeSweep') ? '多一道視線' : '怪靠近時，眼魔射出一道視線繞著自己轉，掃傷碰到的怪',
        totalDesc: () => `怪靠近時，眼魔射出 ${eyeSweepCount()} 道視線繞著自己轉` },
    eyeSlow: { school: 'eye', name: '僵視', max: 6, per: EYE_SLOW.per, desc: b => bl('eyeSlow') ? `多慢${secText(b.per)}` : `眼魔打中的怪變慢${secText(EYE_SLOW.time)}`,
        totalDesc: () => `眼魔打中的怪變慢${secText(eyeSlowTime())}` },
    eyeFlash: { school: 'eye', name: '眩光', max: 6, per: EYE_FLASH.per, desc: () => bl('eyeFlash') ? '照得更遠' : `眼魔每攻擊 ${EYE_FLASH.every} 次閃一道強光，照到的怪暈一下`,
        totalDesc: () => `眼魔每攻擊 ${EYE_FLASH.every} 次閃一道強光，照到的怪暈一下` },
    eyeTrail: { school: 'eye', name: '光痕', max: 6, per: EYE_TRAIL.per, desc: b => bl('eyeTrail') ? `多留${secText(b.per)}` : `眼魔的彈飛過的路留下金光${secText(EYE_TRAIL.life)}，燒碰到的怪`,
        totalDesc: () => `眼魔的彈飛過的路留下金光${secText(eyeTrailLife())}，燒碰到的怪` },
    eyeSplinter: { school: 'eye', name: '瞳裂', max: 6, steps: EYE_SPLINTER.steps, desc: () => bl('eyeSplinter') ? `多 ${stepUp('eyeSplinter')} 顆` : `眼魔打倒的怪炸出 ${EYE_SPLINTER.steps[0]} 顆碎瞳，射向附近的怪`,
        totalDesc: () => `眼魔打倒的怪炸出 ${blessVal('eyeSplinter')} 顆碎瞳，射向附近的怪` },
    eyeMine: { school: 'eye', name: '眼雷', max: 6, per: EYE_MINE.per, desc: () => bl('eyeMine') ? '炸得更大' : `眼魔每攻擊 ${EYE_MINE.every} 次在原地留一顆眼雷，怪走近就炸開`,
        totalDesc: () => `眼魔每攻擊 ${EYE_MINE.every} 次在原地留一顆眼雷，怪走近就炸開` },
    eyeVortex: { school: 'eye', name: '漩瞳', max: 6, per: EYE_VORTEX.per, desc: () => bl('eyeVortex') ? '捲得更廣' : `眼魔每打中 ${EYE_VORTEX.every} 發，在怪身上開漩渦，把旁邊的怪捲過去`,
        totalDesc: () => `眼魔每打中 ${EYE_VORTEX.every} 發，在怪身上開漩渦，把旁邊的怪捲過去` },
    eyeGlare: { school: 'eye', name: '怒視', max: 6, steps: EYE_GLARE.steps, desc: () => bl('eyeGlare') ? `多瞪 ${stepUp('eyeGlare')} 道` : `怪貼近你時，眼魔一起瞪牠，每隻 ${EYE_GLARE.steps[0]} 道視線`,
        totalDesc: () => `怪貼近你時，眼魔一起瞪牠，每隻 ${blessVal('eyeGlare')} 道視線` },
    // 殘魂：怨靈死了光環還在，跟怨域（光環大小）、寒冥光環（留下的光環照樣結霜）疊在一起
    lingerAura: { school: 'wraith', name: '殘魂', max: 7, per: 1, desc: b => bl('lingerAura') ? `光環多留 ${b.per} 秒` : `怨靈爆炸後，光環在原地多留 ${LINGER_AURA.time} 秒`,
        totalDesc: () => `怨靈爆炸後光環多留 ${lingerAuraTime()} 秒` },
    // 怨域：光環範圍也是怨靈爆炸、冥鏈、怨嚎的範圍（見 Wraith 的 slowRadius）。換掉「輪迴」（陣亡時機率重生）：怨靈本來就會照補兵間隔補回來
    wraithReach: { school: 'wraith', name: '怨域', max: 6, per: 0.12, desc: b => `怨靈光環範圍 +${pct(b.per)}` },
    // 寒冥光環：怪在光環裡待越久扣越多（小怪走不到主角面前、首領要留在光環裡打）；怨域放大光環、殘魂多留光環、怨嚎把怪推回去重走，都讓霜疊得更滿
    frostAura: { school: 'wraith', name: '寒冥光環', max: 6, per: 8, desc: b => bl('frostAura') ? `霜多疊 ${b.per} 層` : `怨靈光環裡的怪越待越結霜，最多 ${b.per} 層，每層多扣 ${FROST.per} 血`,
        totalDesc: () => `光環裡的怪最多結 ${frostCap()} 層霜，每層多扣 ${FROST.per} 血` },
    // 索魂：換掉「冥界加持」（光環裡的骷髏、眼魔更痛：要兵剛好站進光環，玩家管不了，docs/balance.md 第七節）
    soulSeek: { school: 'wraith', name: '索魂', max: 6, per: 1, desc: b => bl('soulSeek') ? `多放 ${b.per} 縷魂` : '怨靈的光環每跳一次，放出一縷魂飛去撞最近的怪',
        totalDesc: () => `光環每跳一次放出 ${bl('soulSeek')} 縷魂` },
    // 怨嚎：換掉「冥渦」（把怪往怨靈拉：怨靈就在主角身邊，等於把怪拉向主角）。
    // 尖嘯不推怪：推的話首領不吃（打首領是空卡），小怪也被推出光環、霜疊不上去
    // 第 2～4 張每張快 0.75 秒（4 張叫到每 1.75 秒），第 5 張只快 0.35 秒（每 1.4 秒）：照 0.75 加的話第 5 張是每秒一聲。
    // steps 是「比 every 快幾秒」，第一張是學會（0）
    // 每層快多少取半秒的倍數，卡面才寫得成「快半秒」（原本 0.75、0.35，滿級 1.4 秒一次 → 1.5 秒一次）
    wraithWail: { school: 'wraith', name: '怨嚎', max: 5, per: 0.5, steps: [0, 1.5, 2, 2.5, 3], desc: () => bl('wraithWail') ? `尖嘯快${secText(stepUp('wraithWail'))}` : `怨靈每${secText(WRAITH_WAIL.every)}尖嘯一次，光環裡的怪霜越厚傷越重`,
        totalDesc: () => `怨靈每${secText(wraithWailEvery())}尖嘯一次` },
    // 冥火：光環從「讓怪變慢、扣血」多了「死在裡面就炸」—— 一隻倒下炸到旁邊的，旁邊的倒下再炸，怪海裡一路連下去
    wraithPyre: { school: 'wraith', name: '冥火', max: 6, per: WRAITH_PYRE.radiusPer, desc: () => bl('wraithPyre') ? '冥火再大一圈' : '光環裡的怪倒下時炸開冥火',
        totalDesc: () => '光環裡的怪倒下時炸開冥火' },
    // 鬼火：光環從「罩住一圈慢慢扣」多了一圈轉著燒的火，掃過誰燒誰
    wraithWisp: { school: 'wraith', name: '鬼火', max: 6, per: WRAITH_WISP.countPer, desc: b => bl('wraithWisp') ? `多繞 ${b.per} 團鬼火` : `怨靈身邊繞著 ${WRAITH_WISP.count} 團鬼火，沿光環邊轉、燒傷碰到的怪`,
        totalDesc: () => `怨靈身邊繞著 ${wraithWispCount()} 團鬼火` },
    // 死靈術：不靠召喚、法師自己打的那條路 —— 魂彈清怪、新星收割、屍爆把兩者接起來。魂彈與新星的傷害固定（不跟著波數長），變強靠效果疊效果
    // 留魂：換掉「靈魂之刃」（魂彈、新星傷害 +X%，docs/balance.md 第七節）。走位越多、魂影越多；魂影射的是同一輪魂彈（連射、魂蝕、魂彈分裂都有）
    soulEcho: { school: 'mage', name: '留魂', max: 7, per: 1, desc: b => bl('soulEcho') ? `魂影多留 ${b.per} 秒` : `法師每走一段路，原地留下魂影，替你射魂彈 ${SOUL_ECHO.time} 秒`,
        totalDesc: () => `魂影替你射魂彈 ${soulEchoTime()} 秒` },
    soulVolley: { school: 'mage', name: '靈魂連射', max: 6, per: 1, desc: b => `法師每次多射 ${b.per} 顆` },
    // 魂蝕：魂彈打首領這種硬怪的爆發。打同一隻越久越痛，連射越多疊得越快；
    // 不做射速（之後的弓箭手靠射速），也不做「受到的傷害變高」（兩種兵剛好打同一隻才有用，玩家管不了）
    soulRot: { school: 'mage', name: '魂蝕', max: 6, per: SOUL_ROT.per, desc: b => bl('soulRot') ? `魂蝕炸開的傷害多 ${b.per} 發魂彈` : `魂彈打中同一隻怪疊滿 ${SOUL_ROT.stacks} 層就炸開，打出 ${SOUL_ROT.base} 發魂彈的傷害`,
        totalDesc: () => `魂彈疊滿 ${SOUL_ROT.stacks} 層炸開，打出 ${soulRotMult()} 發魂彈的傷害` },
    // 骨盾：沒有大軍替你擋時的保命招。首領的招式扣的是最大血量的幾成，加血量擋不住；擋一下就是整下
    boneWard: { school: 'mage', name: '骨盾', max: 5, per: 1, desc: b => `身邊多 ${b.per} 面骨盾，擋一次傷害，碎了 ${BONE_WARD_REGROW} 秒長回來` },
    // 新星：死靈術的招式卡（見 buildSkillBlessings、hasUlt）。
    // 屍爆的第一層是學會、第二層起才加強：暫停選單的加總要扣掉第一層（照 blessTotalDesc 的 per × 層數會多算一層）。
    // 魂彈打死的怪越多、大軍陣亡越多，地上骸骨越多，下一發新星就越痛
    corpseBlast: { school: 'mage', icon: 'corpseBlast', name: '屍爆', compound: true, max: 6, per: 0.25, desc: b => bl('corpseBlast') ? `骸骨爆炸傷害 +${pct(b.per)}` : '死掉的怪和兵留下骸骨，新星把它們一起引爆',
        totalDesc: () => bl('corpseBlast') > 1 ? `新星引爆骸骨，傷害 +${pct((1 + BLESSINGS.corpseBlast.per) ** (bl('corpseBlast') - 1) - 1)}` : '新星引爆地上的骸骨' },
    // 墓手：法師自己有了控場 —— 抓住的怪站在原地挨魂彈、魂蝕疊得上去，被圍的那一刻也抓得到貼身的怪
    graveHands: { school: 'mage', name: '墓手', max: 6, per: 1, desc: b => bl('graveHands') ? `多伸 ${b.per} 隻手` : `每射 ${GRAVE_HANDS.every} 輪魂彈，地下伸手抓住身邊的怪`,
        totalDesc: () => `每射 ${GRAVE_HANDS.every} 輪魂彈，伸 ${bl('graveHands')} 隻手抓怪` },
    // 穿魂：魂彈一顆打一隻，怪排成一列時一顆打一串（連射越多、穿得越多，魂蝕疊得越快）
    soulPierce: { school: 'mage', name: '穿魂', max: 6, per: SOUL_PIERCE.countPer, desc: b => bl('soulPierce') ? `多穿 ${b.per} 隻` : '魂彈打中後穿過去，再打後面的一隻怪',
        totalDesc: () => `魂彈打中後穿過去，再打後面 ${soulPierceCount()} 隻怪` },
    soulHarvest: { school: SOUL_SCHOOL, name: '經驗收割', max: 4, per: 0.25, desc: b => `經驗 +${pct(b.per)}` },
    magnet: { school: SOUL_SCHOOL, name: '牽引', max: 2, per: 0.6, desc: b => `拾取範圍 +${pct(b.per)}` },
    // needsSummon：要有召喚卡的職業才有用（武僧三張都是修練，抽到等於空卡），見 classCanSummon
    // ---- 傳說：只在打完首領波的三選一（固定一張）與寶棺轉到「傳說」時出現，每種一局只能拿一次。
    // 要強到扭轉戰局、甚至打破規則（不受上限、吸血、無限彈），不只是加數字 ----
    // 亡者復甦刻意不看骷髏上限（見 monsters.js 的 die）：大軍越殺越多
    raiseDead: { school: 'skel', name: '亡者復甦', legendary: true, max: 1, per: 0.15, desc: b => `擊殺時 ${pct(b.per)} 復活成骷髏，不受骷髏上限` },
    boneBurst: { school: 'skel', name: '骸骨爆裂', legendary: true, max: 1, per: 3, desc: () => '骷髏陣亡時炸傷周圍的怪' },
    giantBones: { school: 'skel', name: '巨骨', legendary: true, max: 1, per: 8, desc: b => `每 ${b.per} 隻骷髏出一隻巨人` },
    // 普通卡的分裂凝視最多多射 3 發；這張是一發打穿一整群
    ricochet: { school: 'eye', name: '跳彈魔眼', legendary: true, max: 1, per: 8, desc: b => `眼魔的彈打中後再彈 ${b.per} 下（沒別隻就撞回來）` },
    // 連環新星：打破冷卻 —— 怪越多冷卻越快歸零，怪海裡一發接一發。打首領沒有加成（那是魂蝕的事）。
    // 不做「把怪吸過來」：吸到身邊只是讓主角被撞（試玩回報）
    novaChain: { school: 'mage', name: '連環新星', legendary: true, max: 1, per: NOVA_CHAIN_PER_KILL, desc: b => `新星每炸死一隻怪，冷卻少${secText(b.per)}` },
    // 怨靈附身：怨靈的死變成換來一個打手，怨靈流派從「爆一下」變成「搶一隻怪過來」
    possession: { school: 'wraith', name: '怨靈附身', legendary: true, max: 1, per: POSSESS_TIME, desc: b => `怨靈爆炸時附身身邊最強的一隻怪，牠替你打 ${b.per} 秒` },
    // 噬魂：死靈術的破格 —— 魂彈打中就回血，沒有大軍的法師也能站在怪堆裡打
    soulLeech: { school: 'mage', name: '噬魂', legendary: true, max: 1, per: SOUL_LEECH_HP, desc: b => `魂彈每打中一隻怪，法師回 ${pct(b.per)} 血` },
    // 反骨：骷髏挨打不再只是掉血 —— 被圍得越緊、砍回去越多，舉盾、斬首、骨槍跟著多出來；打首領時被首領掃到的那幾隻各回一刀
    boneRiposte: { school: 'skel', name: '反骨', legendary: true, max: 1, per: 1, desc: () => '骷髏被打中時，立刻回砍一刀' },
    // 第三隻眼：法師自己變成一隻眼魔 —— 眼魔流派的每張卡（分裂凝視、灼視、觸手、死光…）法師也吃得到，站在哪裡都有一隻眼在射
    thirdEye: { school: 'eye', name: '第三隻眼', legendary: true, max: 1, per: 1, desc: () => '法師額頭睜開一隻眼，跟眼魔一起射' },
    // 天眼：每隻眼魔盯著的那隻怪各挨一道光柱（算眼魔打中：灼視、寄生眼、邪淚、觸手都跟著來）；首領被所有眼魔盯著時一次挨好幾道
    skyEye: { school: 'eye', name: '天眼', legendary: true, max: 1, per: SKY_EYE.every, desc: b => `每${secText(b.per)}天上睜開巨眼，往眼魔盯著的怪落下光柱` },
    // 凌空魔眼：眼魔最大的弱點是怪一貼近就退、不射 —— 飄上高空之後怪打不到、也不用退，被圍住時照樣一直射
    eyeAloft: { school: 'eye', name: '凌空魔眼', legendary: true, max: 1, per: 1, desc: () => '眼魔飄上高空，怪打不到牠們，也不用再退' },
    // 冥息：怨靈本來不攻擊（只靠光環和陣亡爆炸），拿了之後每隻都會吐寒氣
    wraithBreath: { school: 'wraith', name: '冥息', legendary: true, max: 1, per: WRAITH_BREATH.every, desc: b => `怨靈每${secText(b.per)}朝最近的怪吐一口冥息` },
    // 殉魂：怨靈很少死（量過：爆炸只佔怨靈流派火力 0～1%），這張讓爆炸變成固定會來的大招，怨靈附身、殘魂也跟著觸發
    wraithMartyr: { school: 'wraith', name: '殉魂', legendary: true, max: 1, per: WRAITH_MARTYR.every, desc: b => `每${secText(b.per)}，怪最多的那隻怨靈自爆，馬上再召回來` },
    // 作祟：光環從「罩住大軍」變成「黏在最強的那隻身上」—— 首領走到哪光環跟到哪，寒冥光環的霜一直疊在牠身上
    wraithHaunt: { school: 'wraith', name: '作祟', legendary: true, max: 1, per: 1, desc: () => '一隻怨靈纏上畫面上最強的怪，光環跟著牠走' },
    // 魂環：站著蓄、走動放 —— 進場前先繞滿一圈，被圍住時繞著的魂彈撞到貼身的怪就打下去
    soulOrbit: { school: 'mage', name: '魂環', legendary: true, max: 1, per: SOUL_ORBIT.max, desc: b => `站著不動時魂彈繞著你轉，最多 ${b.per} 顆；一走動全部射出去` },
    // 骨刺甲：沒有大軍替你擋的法師，被貼身打的那一下就是反擊
    boneMail: { school: 'mage', name: '骨刺甲', legendary: true, max: 1, per: 1, desc: () => '你被打中時，身上爆出一圈骨刺' },
    // 大軍無疆：只有亡靈法師的三種兵吃得到（only），其他職業的卡池不放
    armyBoundless: { school: ARMY_SCHOOL, only: 'necro', name: '大軍無疆', legendary: true, max: 1, per: ARMY_BOUNDLESS_MULT, desc: b => `所有兵種的數量上限${timesText(b.per)}` },
    // ---- 雙流派傳說 ----
    // 怨骨：換掉「冥火骨兵」（怨靈光環裡的骷髏才有效：要兵剛好站在一起，玩家管不了）。整支骷髏大軍都帶著怨靈的光環，
    // 光環的緩速、傷害跟怨靈一樣（寒冥光環的結霜、怨域放大範圍都吃得到）
    grudgeBones: { school: DUO_SCHOOL, duo: ['skel', 'wraith'], name: '怨骨', legendary: true, max: 1, per: GRUDGE_BONES.reach, desc: () => '每隻骷髏身上都帶一圈怨靈的光環，讓怪變慢、扣血' },
    wailingNova: { school: DUO_SCHOOL, duo: ['wraith', 'mage'], name: '哀魂新星', legendary: true, max: 1, per: WAILING_NOVA_SHARE, desc: () => '放新星時，每隻怨靈也炸一圈' },
    // 不做「每次選祝福拿兩張」這類加張數的卡：一局拿幾張是流派張數（SCHOOL_SLOTS）的前提，
    // 拿卡翻倍時每派都塞得滿，亂選、局外不點也過得了（自動遊玩：局外不點贏的局全是靠它）
    soulShock: { school: SOUL_SCHOOL, name: '魂震', legendary: true, max: 1, per: 1, desc: () => `每撿 ${SOUL_SHOCK_EVERY} 顆經驗，震碎身邊的小怪` },
};
// 卡片、暫停選單、飄字的圖示：有寫 icon 的用它，其他就是祝福自己的 id
export function blessIcon(id) { return BLESSINGS[id].icon || id; }

// ---------- 流派與稀有祝福：每個流派一張稀有祝福，只有寶棺轉到「稀有」才出現 ----------
// 稀有、傳說都要是「玩法變了」：一張只講一件事、看得到；不是加數字，也不是把一般祝福或別張卡的效果拼在一起
// 專精一條路要有爆發點，不然 27 張各加一點數字，選哪張都差不多。爆發點做成「低機率出現的稀有卡」而不是「疊到幾層自動觸發」：
// 不用另外學一套計數規則，而且稀有卡常常不是自己在走的流派 —— 拿了就想把靈魂多花在那個兵種上，跟配兵直接連在一起
// 稀有祝福與傳說的實際數值（SCHOOLS、BLESSINGS 的說明文字跟著這裡寫）。
// 稀有、傳說都要是「玩法變了」：一張卡只講一件事，不拿一般祝福的數字或別張卡拼起來（見 SCHOOLS 上面的說明）
// 斬首（骷髏）：砍到血量剩這個比例以下的怪直接倒下
export const SKEL_EXECUTE_HP = 0.2;
// 魂彈分裂（法師）：分裂幾顆、每顆幾成傷害、找多遠內的怪
export const RES_SOUL_SPLIT = 3, RES_SOUL_SPLIT_SHARE = 0.5, RES_SOUL_SPLIT_RANGE = 140;
// 冥鏈（怨靈）：每隻怨靈連到最近的那隻（太遠不連）；鏈上的怪每秒吃怨靈爆炸傷害的幾成，每 WRAITH_CHAIN_TICK 秒結算一次
export const WRAITH_CHAIN_RANGE = 260, WRAITH_CHAIN_DPS = 0.6, WRAITH_CHAIN_TICK = 0.25, WRAITH_CHAIN_HALF_WIDTH = 8;
// 魂震（經驗的傳說）：每撿幾顆經驗炸一次、多大（見 necro-skills.js 的 soulShock）
export const SOUL_SHOCK_EVERY = 30, SOUL_SHOCK_RADIUS = 110;
// 眼魔的稀有祝福「死光」：每攻擊 EYE_RAY_EVERY 次多射一道直線光束，線上的怪每隻吃 EYE_RAY_DAMAGE 倍攻擊（見 fireDeathRay）。
// 眼魔流派已經有「多射一發」「彈射」「炸開」，貫穿一整條線是另一種形狀，不是把那幾張再拼一次
export const EYE_RAY_EVERY = 3, EYE_RAY_DAMAGE = 3, EYE_RAY_LENGTH = 320, EYE_RAY_HALF_WIDTH = 10;
export const SCHOOLS = {
    skel: { name: '骷髏', img: 'skeleton_warrior.webp', color: '#ECEFF1' },
    eye: { name: '眼魔', img: 'eye_monster.webp', color: '#FFD54F' },
    wraith: { name: '怨靈', img: 'wraith.webp', color: '#80CBC4' },
    mage: { name: '死靈術', img: 'player.webp', color: '#80DEEA' },
    soul: { name: '經驗', icon: 'soulSchool', color: '#B2EBF2' },
};
// 稀有祝福（只從寶棺出）；achvIcon：卡上的圖借那張稀有在成就裡的圖
Object.assign(BLESSINGS, {
    boneSerpent: { school: 'mage', name: '骨蛇', rare: true, max: 1, desc: () => `每${secText(BONE_SERPENT.every)}地下鑽出骨蛇，在怪群裡穿梭咬人` },
    reaperDescend: { school: 'mage', name: '死神降臨', rare: true, max: 1, desc: () => `每${secText(REAPER.every)}死神現身${secText(REAPER.life)}，揮鐮收割你身邊的怪` },
    wraithGate: { school: 'wraith', name: '鬼門', rare: true, max: 1, desc: () => `每${secText(WRAITH_GATE.every)}在怪最擠的地方開鬼門，衝出一群小鬼魂` },
    wraithParade: { school: 'wraith', name: '百鬼夜行', rare: true, max: 1, desc: () => `每${secText(WRAITH_PARADE.every)}怨靈一起衝進怪最擠的地方` },
    behead: { school: 'skel', name: '斬首', rare: true, max: 1, achvIcon: 'res_skel', desc: () => `骷髏砍到血量剩 ${pct(SKEL_EXECUTE_HP)} 以下的怪直接砍倒` },
    boneLink: { school: 'skel', name: '骨鏈', rare: true, max: 1, desc: () => '相鄰的骷髏之間連著骨鏈，碰到鏈子的怪被絞傷' },
    boneThorns: { school: 'skel', name: '骨棘', rare: true, max: 1, desc: () => '骷髏全身長出骨棘，貼著牠的怪一直被扎' },
    deathRay: { school: 'eye', name: '死光', rare: true, max: 1, achvIcon: 'res_eye', desc: () => `眼魔每攻擊 ${EYE_RAY_EVERY} 次多射一道死光，貫穿整條線上的怪` },
    eyeHatch: { school: 'eye', name: '孵眼', rare: true, max: 1, desc: () => `眼魔每打中 ${EYE_HATCH.every} 發，怪身上孵出小眼魔跟著射${secText(EYE_HATCH.life)}` },
    eyeStone: { school: 'eye', name: '石化凝視', rare: true, max: 1, desc: () => `怪${secText(EYE_STONE.window)}內被眼魔打中 ${EYE_STONE.hits} 發就石化，倒下時碎開炸一圈` },
    wraithChain: { school: 'wraith', name: '冥鏈', rare: true, max: 1, achvIcon: 'res_wraith', desc: () => '相鄰的怨靈之間連起冥鏈，碰到的怪持續受傷' },
    soulSplit: { school: 'mage', name: '魂彈分裂', rare: true, max: 1, achvIcon: 'res_mage', desc: () => `魂彈命中時分裂出 ${RES_SOUL_SPLIT} 顆小魂彈，射向附近的怪` },
    soulTide: { school: 'soul', name: '魂潮', rare: true, max: 1, achvIcon: 'res_soul', desc: () => '每段怪海結束時，地上的經驗全部飛到你身上' },
});
export function schoolPoints(school) {
    if (school === ARMY_SCHOOL || school === DUO_SCHOOL || school === UNIT_SCHOOL) return 0;
    let n = 0;
    for (const id in BLESSINGS) if (BLESSINGS[id].school === school) n += bl(id);
    return n;
}
// ---------- 經驗與升級：撿到的靈魂就是經驗值，集滿升一級、跳一次三選一 ----------
// 升下一級要 XP_SCALE × 等級^XP_POW：開局幾秒就第一次升級（馬上選到第一張卡），之後每一大波約 5 級，一局約 24 級。
// 一局的升級次數比一派的卡（20 張）多不了多少，三選一又不一定出自己那一派：一派拿不滿，每局才會長得不一樣（docs/core-design.md）。
// 想讓一派更拿不滿，可以改成補新的祝福把卡池加大，不一定要再壓升級次數。
// 指數照收入曲線配：一局的累積經驗大約跟大波數的 2.75 次方成正比，門檻用 1.75 次方，每一級花的時間才會差不多
const XP_SCALE = 5, XP_POW = 1.75, XP_MIN = 3;
export function xpToNext(level) { return Math.max(XP_MIN, Math.round(XP_SCALE * level ** XP_POW)); }
// 兵種（召喚物與修練類技能）的等級跟著主角走：主角每升 1 級，兵種升 UNIT_LEVEL_PER_HERO 級。
// 不再另外花錢升級，玩家只管選卡；等級只讓數值變強，新能力一律靠祝福（不會升到某一級自己冒出來）
const UNIT_LEVEL_PER_HERO = 0.4;
// 主角一局的等級數壓低過兩次（一局改成 25 段、一派不能拿滿）：兵種等級照這個倍數補回，同一段的兵才不會跟著變弱。
// 等這些職業照「升級不改數值」重做時，兵種就不再跟著主角等級升，這個倍數一起拿掉
const UNIT_LEVEL_PACE = 1.95;
export function gainXp(amount) {
    if (!gameState.player || gameState.gameOver) return;
    gameState.xp += amount;
    while (gameState.xp >= xpToNext(gameState.heroLevel)) {
        gameState.xp -= xpToNext(gameState.heroLevel);
        gameState.heroLevel++;
        onHeroLevelUp();
    }
}
function onHeroLevelUp() {
    syncUnitLevels();
    const p = gameState.player;
    spawnFloatText(p.pos.x, p.pos.y - 34, `Lv ${gameState.heroLevel}`, '#FFD54F', 18, 1.2);
    spawnParticles(p.pos.x, p.pos.y, '#FFD54F', 18, 110, 0.6, 3);
    Sfx.play('upgrade');
    if (gameState.pendingDraft) { gameState.extraDrafts++; return; }
    queueDraft(false);
    if (gameState.pendingDraft && !gameState.draftOpen && !gameState.victoryOpen) openDraft();
}
export function syncUnitLevels() {
    const c = classDef();
    if (c.cardGrowth) return;
    const want = Math.floor((gameState.heroLevel - 1) * (c.unitLevelPerHero ?? UNIT_LEVEL_PER_HERO) * UNIT_LEVEL_PACE * (c.unitLevelMult ? c.unitLevelMult() : 1));
    while (gameState.autoUnitLevels < want) {
        for (const t of classDef().cards) levelUpUnit(t);
        gameState.autoUnitLevels++;
    }
}

// ---------- 召喚卡：選一次就自動生產，之後每多一張，隻數上限變大、補得更快 ----------
// 兵陣亡了會自己補回來：玩家不用盯著補兵，專心走位與選卡。一定要有上限：只有「每幾秒生一隻」的話，疊到後期兵無限多、畫面卡、怪也追不上。
// 各兵種的數字寫在 UNIT_TYPES 的 card（沒寫照 SUMMON_CARD_DEFAULT）：cap 第一張的上限、capPer 之後每張多幾隻、every 第一張每幾秒補一隻。
// capAccel：每多一張，「每張多幾隻」再加這麼多（越後面的卡給越多隻）。亡靈法師三種兵一路平均給的話，
// 亂選三派各 9 張的兵數加起來跟專心一派 20 張一樣多，兵牆一樣厚：亂選過關 6/12，改成越後面給越多後 2/12（專心三種兵 9/9）。
// 前期不能因此變少：骷髏第一張給 10 隻（平均給時第 1～5 張是 6～14 隻，越後面給越多時是 10～13 隻）
export const UNIT_SCHOOL = 'unit';
const SUMMON_CARD_DEFAULT = { cap: 3, capPer: 2, every: 4 };
const SUMMON_EVERY_STACK = 0.88;   // 每多一張，補兵間隔乘這個
const SUMMON_CARD_MAX = 8;
export function unitCardId(type) { return `unit_${type}`; }
// 兵種疊了幾層：成長全看卡片的職業（cardGrowth）沒有召喚卡，那種兵流派的卡每拿一張就是一層（第一張就學會那種兵）；
// 其他職業是召喚卡的張數
export function unitStacks(type) {
    return classDef().cardGrowth ? schoolCardStacks(UNIT_TYPES[type].school) : bl(unitCardId(type));
}
// 這個流派帶的兵（骷髏流派 → 骷髏）；修練類與不帶兵的流派是 null
export function unitOfSchool(s) {
    return classDef().cards.find(t => UNIT_TYPES[t].school === s && !UNIT_TYPES[t].upgradeOnly) || null;
}
const CAP_EPS = 1e-9;   // capPer、capAccel 是小數，加總剛好是整數時別被浮點誤差少算一隻
function summonCardDef(type) { return { ...SUMMON_CARD_DEFAULT, ...(UNIT_TYPES[type].card || {}) }; }
// 還沒學（n = 0）就是 0 隻：照公式算是 cap - capPer（眷屬 4 - 2 = 2），吸血鬼沒拿眷屬卡也有兩隻打倒的怪站起來
export function summonCap(type, n) {
    if (n <= 0) return 0;
    const d = summonCardDef(type), k = n - 1, c = Math.floor(d.cap + d.capPer * k + (d.capAccel || 0) * k * (k - 1) / 2 + CAP_EPS), mod = UNIT_TYPES[type].capMod;
    return (mod ? mod(c) : c) * (bl('armyBoundless') ? ARMY_BOUNDLESS_MULT : 1);
}
// 成長全看卡片的職業（cardGrowth）：那種兵流派的卡每張只多召兵（卡下面寫的那行），補兵間隔、兵的攻擊血量都不跟著卡長 ——
// 卡下面不寫能力值、兵要變強只靠祝福的效果（docs/balance.md 第七節）
// refill：從一隻都沒有補到上限要幾秒（上限越多補得越快，卡下面寫的隻數打仗時補得回來）；every 是最慢多久補一隻
export function summonEvery(type, n) {
    const d = summonCardDef(type), base = d.refill ? Math.min(d.every, d.refill / Math.max(1, summonCap(type, n))) : d.every;
    return base * (classDef().cardGrowth ? 1 : SUMMON_EVERY_STACK ** (n - 1)) * (1 - classMeta('summonRefill'));
}
// 每個流派的普通卡（傳說、稀有另計）：SCHOOL_KINDS 種、上限合計 SCHOOL_SLOTS 張，全職業一樣（開頁面時 checkSchoolSlots 檢查）。
// docs/core-design.md 第 17 條：一派的卡一局拿不滿。照 draft.js 的抽法模擬（局外點滿 4 選 1、重抽 2＋3＋每隻首領 1、放逐 3 張別派的卡），
// 選卡次數 = 升級＋寶棺（轉盤開三選一、兩次三選一）。真人會把遺跡讀完，一局開十座上下的寶棺：
// 通關的局普通卡一共選 28～42 次（中位 33；機器人會讀遺跡之後量的，刺客四派 16 局×4）。一派 30 張時專心的局 7～9 成拿滿；
// 一派 14 種：7 種時專心一派每局拿到 6.8/7 種、兩局重疊 94%（每局都一樣）；14 種×6 級拿到 11.3/14、重疊 68%，拿滿 0.1 種（第 17 條拿不滿）。
// 舊的 7 種等級不動、新的 7 種各 6 級，所以每選一次加的量不變，只是分散到不同的卡（抽卡模擬，種類 Jaccard）
export const SCHOOL_KINDS = 14, SCHOOL_SLOTS = 84;
// 每派稀有 3 張：1 張的時候寶棺開出的稀有每局都是同一張
export const SCHOOL_RARES = 3;
// 每個流派的傳說張數（雙流派、全軍、經驗另計），全職業一樣。一局打四隻首領、每隻 3～4 選 1，傳說決定這局走向（docs/core-design.md 第 16 條）：
// 照首領的抽法模擬，一個職業能抽的傳說 8 張時兩局拿到的 4 張重疊約 31%，16 張時約 16%。所以一派 4 張、一個職業 16 張。
export const SCHOOL_LEGENDS = 4;
export function checkSchoolSlots() {
    for (const id in BLESSINGS) if (BLESSINGS[id].steps && BLESSINGS[id].steps.length !== BLESSINGS[id].max) throw new Error(`${id} 的 steps 要剛好 ${BLESSINGS[id].max} 個（一級一個）`);
    for (const cls in CLASSES) {
        if (!CLASSES[cls].schools.includes(CLASSES[cls].ultSchool)) throw new Error(`${cls} 的 ultSchool（學會招式的流派）要是它自己的流派之一`);
        for (const s of CLASSES[cls].schools) {
            // 好幾個職業共用的流派（靈魂）是雜項，不算
            if (Object.values(CLASSES).filter(c => c.schools.includes(s)).length > 1) continue;
            const ids = Object.keys(BLESSINGS).filter(id => BLESSINGS[id].school === s && !BLESSINGS[id].legendary && !BLESSINGS[id].rare && !BLESSINGS[id].skill);
            const slots = ids.reduce((a, id) => a + BLESSINGS[id].max, 0);
            if (ids.length !== SCHOOL_KINDS || slots !== SCHOOL_SLOTS) throw new Error(`${cls} 的 ${s} 派有 ${ids.length} 種卡、合計 ${slots} 張，要 ${SCHOOL_KINDS} 種、${SCHOOL_SLOTS} 張`);
            const rares = Object.keys(BLESSINGS).filter(id => BLESSINGS[id].school === s && BLESSINGS[id].rare).length;
            if (rares !== SCHOOL_RARES) throw new Error(`${cls} 的 ${s} 派有 ${rares} 張稀有，要 ${SCHOOL_RARES} 張`);
            const legends = Object.keys(BLESSINGS).filter(id => BLESSINGS[id].school === s && BLESSINGS[id].legendary).length;
            if (legends !== SCHOOL_LEGENDS) throw new Error(`${cls} 的 ${s} 派有 ${legends} 張傳說，要 ${SCHOOL_LEGENDS} 張`);
        }
    }
}
// 每張祝福都要有圖示（blessIcon）：漏畫的卡在選卡畫面只是一個空格、不會報錯，所以開頁面時就檢查（init 在所有祝福建好之後呼叫）
export function checkBlessingIcons() {
    const miss = Object.keys(BLESSINGS).filter(id => { const n = blessIcon(id); return !n.startsWith(IMG_ICON) && !ICON_SVGS[n]; });
    if (miss.length) throw new Error(`這些祝福沒有圖示（icons.js）：${miss.join('、')}`);
}
// 卡面文字裡寫得成規則的準則（docs/balance.md 第七節的編號）：違反的卡在遊戲裡不會報錯、只是悄悄跑偏，所以開頁面時就檢查（init 在所有祝福建好之後呼叫）。
// 第一次拿到的說明只看那一句（FIRST_ONLY）；看得懂的數字（NUMBER_RULES）每一級的卡面、暫停畫面的總說明都看。
// 其餘的準則（有不有趣、看不看得到、名字有沒有畫出來）要逐條對：node tools/blessing-check.mjs <卡的代號>
const FIRST_ONLY = [
    [4, /^[^，：:（(；]*傷害\s*[+＋]\s*\d+(\.\d+)?%?$/, '整張卡只是「傷害 +X」：做成一個效果，數值不夠就調效果本身的數字'],
    [9, /每(有|拿|多)\s*(一|1)\s*張/, '數字看別張卡的張數：只看這張自己的等級'],
    [13, /(拉|吸|扯|拖)(向|到|往)(你|主角)(?!勾|的)/, '把怪拉向主角：玩家躲不掉，做成往外推或拉向別的東西'],
    [15, /(對|遇到|打)首領.{0,8}(改|則|另|加倍)|首領(改成|則)/, '對首領另一套規則：效果寫成對誰都一樣'],
];
const NUMBER_RULES = [
    [9, /\d+\.\d+/, '小數：改寫成整數（每秒 4 箭、每 5 秒回 4%），秒數用 secText'],
    [9, /\d+\s*格|\d+\s*以內|半徑\s*[+＋]?\d|範圍\s*[+＋]?\d+(?![\d%])|（[+＋]\d+）/, '距離：寫「一圈、再大一圈、更遠」'],
    [9, /\d\s*倍|×\s*\d|\d+%\s*的?傷害|（\d+%）/, '傷害倍數：寫「更痛」，整數倍用 timesText'],
];
function plain(s) { return String(s).replace(/<[^>]+>/g, ''); }
// 暫停畫面「已拿的祝福」那一行：有 totalDesc 用它，沒有就用卡面、per 換成累積到 lv 級的總量
export function blessTotalText(id, lv) {
    const B = BLESSINGS[id];
    const cdPer = B.compound ? 1 - (1 - (B.cdPer || 0)) ** lv : (B.cdPer || 0) * lv;
    return (B.totalDesc || B.desc)({ ...B, per: compoundTotal(B, lv), cdPer });
}
export function checkBlessingText() {
    const bad = [];
    const flag = (id, b, text, rules) => { for (const [n, rule, why] of rules) if (rule.test(text)) bad.push(`${id}「${b.name}｜${text}」不合第 ${n} 條（${why}）`); };
    const saved = gameState.blessings;
    gameState.blessings = {};
    try {
        for (const [id, b] of Object.entries(BLESSINGS)) {
            for (let lv = 0; lv <= b.max; lv++) {
                gameState.blessings[id] = lv;
                if (lv < b.max) flag(id, b, plain(b.desc(b)), lv === 0 ? [...FIRST_ONLY, ...NUMBER_RULES] : NUMBER_RULES);
                if (lv > 0) flag(id, b, plain(blessTotalText(id, lv)), NUMBER_RULES);
            }
            delete gameState.blessings[id];
        }
        for (const s of Object.values(SCHOOLS)) {
            if (s.text) flag(s.name, s, plain(s.text), NUMBER_RULES);
        }
    } finally { gameState.blessings = saved; }
    if (bad.length) throw new Error(`祝福的卡面文字不合 docs/balance.md 第七節：\n${bad.join('\n')}`);
}
// ---------- 招式卡：流派的招式（職業的大招 ultimate、schoolLearn）自己是一張祝福 ----------
// 不附在同派別張卡下面那行：那行只寫兵的數量和一點數值，機制寫在那裡會跟祝福本身混在一起（docs/balance.md 第七節第 10 條）。
// 有招式的流派，其他卡（含稀有、傳說）要等招式卡拿了才抽得到（draft.js 的 blessingInClass），不會拿到「血沼」卻還沒有血爆
export function skillId(school) { return `skill_${school}`; }
function hasSkill(school) { return !!BLESSINGS[skillId(school)]; }
// 各職業都登記完才建得出來（init 呼叫，要在 checkSchoolSlots 之前）
export function buildSkillBlessings() {
    for (const c of Object.values(CLASSES)) for (const s of c.schools) {
        const learn = c.schoolLearn && c.schoolLearn[s], ult = s === c.ultSchool ? c.ultimate : null;
        if (!learn && !ult) continue;
        if (learn && ult) throw new Error(`${s} 派同時有大招和 schoolLearn：一張招式卡只講一個招式`);
        if (learn && !learn.icon) throw new Error(`${s} 派的 schoolLearn 要有 icon（招式卡的圖示）`);
        BLESSINGS[skillId(s)] = ult
            ? { school: s, skill: true, name: ult.name, icon: ult.icon, max: 1, desc: () => ultEffectText(ult) }
            : { school: s, skill: true, name: learn.name, icon: learn.icon, max: 1, desc: () => learn.text };
    }
}
// 帶兵的流派每張普通卡多一層兵（招式卡不算）
export function schoolCardStacks(school) {
    return schoolPoints(school) - (hasSkill(school) ? bl(skillId(school)) : 0);
}
// 學會這一派了：有招式的流派看招式卡，沒有的看拿過任何一張
export function schoolLearned(school) { return hasSkill(school) ? bl(skillId(school)) > 0 : schoolPoints(school) > 0; }
// 這一派有招式、但招式卡還沒拿：其他卡先不出
export function schoolSkillPending(school) { return hasSkill(school) && !bl(skillId(school)); }
// 職業自己的流派（不算全軍、通用、雙流派）
export function isClassSchool(s) { return s !== ARMY_SCHOOL && s !== SOUL_SCHOOL && classDef().schools.includes(s); }
// 成長全看卡片的職業還沒走上任何一條路（手上只有普攻）
export function noSchoolLearned() { return !!classDef().cardGrowth && !classDef().schools.some(s => isClassSchool(s) && schoolLearned(s)); }
// 流派卡順便帶的兵，寫在卡片說明的第二行：還沒學就是「學會」，學過了就是多幾隻（卡下面只寫兵的數量，不寫能力值：docs/balance.md 第七節）
export function unitGainText(id) {
    if (!classDef().cardGrowth) return '';
    if (BLESSINGS[id].skill) return '';
    const type = unitOfSchool(BLESSINGS[id].school);
    if (!type) {
        // 不帶兵的流派也可以每張卡多一樣東西（亡靈法師的死靈術：魂彈），職業自己說是什麼
        const g = classDef().schoolGain && classDef().schoolGain(BLESSINGS[id].school, id);
        return g ? `${g.name} ${g.now}→${g.next} ${g.measure}` : '';
    }
    if (!unitStacks(type)) return `學會${UNIT_TYPES[type].name}，最多 ${summonCap(type, 1)} ${unitMeasure(type)}`;
    const n = unitStacks(type), now = summonCap(type, n), next = summonCap(type, n + 1);
    return now !== next ? `${UNIT_TYPES[type].name} ${now}→${next} ${unitMeasure(type)}` : '';
}
const UNIT_MEASURE = '隻';
function unitMeasure(type) { return UNIT_TYPES[type].measure || UNIT_MEASURE; }
// 卡面只寫數量（第 10 條）：補兵的間隔是小數又會跟著上限變（人海型打光了幾秒補滿），寫上去只是一個看不懂的數字
function summonCardDesc(type) {
    const n = bl(unitCardId(type)), next = Math.min(n + 1, SUMMON_CARD_MAX);
    const m = unitMeasure(type);
    if (n === 0) return `最多 ${summonCap(type, 1)} ${m}，倒下了會自己補`;
    return `最多 ${summonCap(type, n)} → ${summonCap(type, next)} ${m}`;
}
// ---------- 招式：每個職業的招式是某一派的招式卡，冷卻好、身邊有怪就自己放（見 tryAutoUltimate） ----------
// 沒有按鈕：玩家只專心走位與選卡
export function hasUlt() { return schoolLearned(classDef().ultSchool); }
// 招式的 hint 寫成「名字：效果」，卡片說明只要冒號後面那段
export function ultEffectText(U) { return U.hint.includes('：') ? U.hint.slice(U.hint.indexOf('：') + 1) : U.hint; }
// 各職業的兵種都登記完才建得出來（init 一開始呼叫）。修練類（武僧的拳、精靈的箭術…）沒有卡：等級跟著主角自己長
export function buildSummonBlessings() {
    for (const c of Object.values(CLASSES)) for (const type of c.cards) {
        const U = UNIT_TYPES[type], id = unitCardId(type);
        if (U.upgradeOnly || BLESSINGS[id]) continue;
        BLESSINGS[id] = { school: UNIT_SCHOOL, unitCard: type, icon: `${IMG_ICON}${U.img}`, name: U.name, max: SUMMON_CARD_MAX, desc: () => summonCardDesc(type) };
    }
}
export function updateSummonProduction(dt) {
    for (const type of classDef().cards) {
        const n = unitStacks(type);
        if (!n || UNIT_TYPES[type].upgradeOnly) continue;
        const every = summonEvery(type, n);
        const t = (gameState.summonTimers[type] || 0) + dt;
        // 滿了就停在「隨時可以補」：有兵陣亡下一格就補上
        if (t < every || gameState.units[type].count >= summonCap(type, n) || summonBlocked(type)) { gameState.summonTimers[type] = Math.min(t, every); continue; }
        gameState.summonTimers[type] = 0;
        spawnUnit(type);
    }
}

// 原本那張稀有的卡圖借它在成就裡的圖（畫的就是這個效果）；成就圖是另一個模組建的，所以 init 時才搬
export function adoptAchvIcons() {
    for (const id in BLESSINGS) if (BLESSINGS[id].achvIcon) ICON_SVGS[id] = ACHV_ICON_SVGS[BLESSINGS[id].achvIcon];
}
// 傳說的細部數值（說明文字只講會影響選擇的那一個數）
export const GIANT_STAT_MULT = 3;
export const GIANT_SCALE_MULT = 1.6;
// 一般波次的三選一也有這個機率出一張傳說（首領波則是保證一張）
export const BONE_BURST_RADIUS = 40;


export function bl(id) { return (gameState.blessings && gameState.blessings[id]) || 0; }
// compound：每一層乘上去（+35% 疊五層是 ×4.5，不是 +175%）。成長全靠卡片的職業，練滿一條路要跟得上怪物的指數成長
export function blessVal(id) { return compoundTotal(BLESSINGS[id], bl(id)); }
// steps：每一級的累計值直接列出來（開頁面時 checkSchoolSlots 檢查長度 = max）。卡上「這一張加多少」用 stepUp 寫。
// 每一級加的要差不多：一派本來就拿不滿，把大的那一段壓在最後幾級等於沒有人吃得到（docs/core-design.md）
export function compoundTotal(B, lv) { return B.steps ? (lv > 0 ? B.steps[lv - 1] : 0) : B.compound ? (1 + B.per) ** lv - 1 : B.per * lv; }
export function stepUp(id) { const S = BLESSINGS[id].steps, lv = Math.min(bl(id), S.length - 1); return +(S[lv] - (lv ? S[lv - 1] : 0)).toFixed(4); }

