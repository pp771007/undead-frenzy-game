// 刺客 · 阿拉穆特之影（規劃見 docs/characters.md 第 4 節）
// 核心是「暗殺目標」：場上最有威脅的那隻怪被標成目標（邊緣有箭頭指著）。飛刀一次射兩隻清身邊的雜兵、優先射目標；
// 殺掉目標時牠身邊的怪潰散逃跑，正在追刺客的怪追丟（轉去砍原地的殘影），下一把射向新目標的飛刀是伏擊 ×4。
// 成長全看卡片（同亡靈法師）：四個流派＝四種走法，每派的成長只在照那派的走法時才打得出來 ——
// 劇毒在怪群外圍繞圈（繞回自己的毒跡上才疊深）、刀舞鑽進怪群（身邊怪越多旋風越大）、袖箭停一停走一步（站著裝箭、邁步齊射）、
// 鎖鐮勾住一隻大怪拉開距離（鏈子越長越痛）。四種走法同一時間只做得到一種，亂選四派都拿也只吃得到當下那一派。
// 以前四派是同時在打的傷害（飛刀、毒、影子、煙中殺）直接相加：亂選打到後期四派各十幾張，加起來跟專心差不多，
// 砍傷害、砍血、禁卡都壓不下亂選（局外點滿亂選 11/24 過關）。
// 主角的位置只有玩家能動：任何招式都不位移刺客本人（鎖鐮拖的是怪）。
// 典故：十一世紀以阿拉穆特堡為據點的尼查里派「哈薩辛」，潛伏的菲達伊專門刺殺掌權者，以少擊眾。

import { getIconImage } from './icons.js';
import { CLASSES } from './registry.js';
import { gameState, worldTime } from './state.js';
import { Sfx } from './sfx.js';
import { spawnFloatText, spawnParticles } from './fx.js';
import { monsterGrid, touchesBand, touchesBlob, wavyEdge } from './spatial.js';
import { camera, drawImageAt, inView, spriteOnce, view } from './view.js';
import { distanceSq, randomInRange } from './util.js';
import { afterDelay, ringReach } from './skills.js';
import { BossMonster } from './bosses.js';
import { SHAPE_OUTLINE, SHAPE_SPRITES, drawShaped, traceBlob } from './projectiles.js';
import { addWorldFx } from './worldfx.js';
import { introduceOnce } from './relics.js';
import { OPTIONAL_ART, getMoveVector, getProjectileFromPool } from './classes.js';
import { BLESSINGS, DUO_SCHOOL, SCHOOLS, bl, blessVal, pct, schoolCardStacks, schoolLearned, secText, stepUp, timesText } from './blessings.js';
// 飲刃的卡面寫成「每割倒 BLADE_DRINK_TEXT_KILLS 隻回幾 %」：每隻回 0.3% 是小數，卡面不寫小數
const BLADE_DRINK_TEXT_KILLS = 10;
import { classMeta, heroStrike, stats } from './meta.js';
import { TimedEffect } from './effects.js';
import { CANVAS_FONT_FAMILY, TEXT_OUTLINE, addShake } from './canvas-text.js';
import { getGlowSprite, getSprite } from './sprites.js';

// 飛刀、毒、旋風、袖箭、鎖鐮都不跟著波數長：變強靠各派卡片的效果疊起來。
// 經驗跟別的職業一樣照怪掉。以前雜兵只給 0.8、刺殺目標再噴一筆賞金：經驗約 1.4 倍＝一局多抽好幾張卡（balance.md 第三節不做加張數），
// 總量拉回 1 倍的賞金不管怎麼分（0.8＋0.2、一半一半）玩起來都沒意思，整條拿掉
const ROGUE = {
    baseHealth: 36,
    moveSpeed: 108,
    // 飛刀：一次射最近的 count 隻（不優先射目標：被圍時刀飛去遠處的目標，玩家會覺得有一把刀沒在幫他）。天生的，不吃任何流派的成長：成長全在四派的招式上。
    // 只有前幾波（流派還沒幾張卡）份量重：0.95 時局外不點專心劇毒、刀舞、袖箭兩成倒在第 5 波以前，3 時 36 局倒 2 局，後期照樣幾乎沒份量。
    // 也不能太高（局外的全軍傷害一樣乘在飛刀上）：2.3 時局外點滿站著不動的刀舞撐到第 10 波
    knife: { interval: 0.6, range: 190, damage: 1.6, count: 2 },
    // 脫身：殺掉目標時原地留殘影，正在追你的怪追丟 slip 秒（去砍殘影），外圍的怪照樣看得到你。
    // 不做成「怪看不到你」：那樣幾乎整場怪都不理刺客，不用走位，局外不點也通關（自動遊玩量到七成多的時間怪看不到主角）。
    // 脫身中移速 +slipSpeed；伏擊＝下一把射向目標的飛刀 ×ambushMult（留著直到射出去）
    slip: 1.5, slipSpeed: 0.2, ambushMult: 4,
    // 處決：血量低於 execute 的怪被飛刀打中直接處決（首領護甲還在時砍不穿，同斬首）
    execute: 0.1,
    // 目標死時，身邊 fearRadius 內的怪逃跑 fearTime 秒；下一個目標隔 markDelay 秒才標
    fearRadius: 150, fearTime: 1.2, markDelay: 6,
    // 刺殺得手回最大血的 killHeal：刺客血最少、天生沒有回血，第 3 波起近戰怪一口就頂到 20% 上限，咬痕一路累積到下一波。
    // 回血綁在刺殺上：專心追目標的人才回得來；首領不是靠回血打死的，亂選照樣卡首領。
    // 局外不點兩批 24 局：9.3 → 11.0 波（加血 36→50、脫身 1.5→2.5 秒、飛刀 1.6→2.2 都在誤差內）
    killHeal: 0.08,
};

OPTIONAL_ART.rogue = 'rogue.webp';

// 暗殺標記、伏擊、處決用金色：紅色是警示色，敵人頭上掛紅圈會看成「這隻很危險」而不是「這是你的目標」
const ROGUE_MARK_COLOR = '#FFD740';
const STEALTH_COLOR = '#B39DDB', STEALTH_DARK = '#311B92', LOST_RADIUS = 280;
// 殘影：主角的身影留在原地慢慢淡掉；追丟的怪頭上一個上下浮動的問號
// 殘影是染成紫色的身影：照原色半透明的話壓在暗色地板上、半途就幾乎看不見。最後 fade 秒才淡掉
// 畫在怪上面：圍著砍它的怪會把畫在地上的殘影整個蓋住
const AFTERIMAGE_TINT = '#B39DDB', AFTERIMAGE_TINT_STRENGTH = 0.75, AFTERIMAGE_ALPHA = 0.75, AFTERIMAGE_FADE = 0.4;
const LOST_MARK_SIZE = 20, LOST_MARK_BOB = 3;

// ---------- 劇毒（在怪群外圍繞圈） ----------
// 毒：每層每秒傷害、一層持續幾秒、最多幾層。不跟著波數長：成長全看劇毒流派的卡
// 單隻怪身上的毒傷 = 層數 × dps，所以打首領的上限是毒層上限：成長放在劇毒的卡「毒深」上（專心才拿得滿），局外那項只補一點。
// 上限只放局外（每級 +3）時，局外不點的劇毒卡在 5 層（每秒 13），6/6 倒在第 10 波首領；卡上 +15、局外每級 +3 疊起來點滿 35 層，亂選撿滿毒深就通關。
// 毒深 +5×3、局外每級 +1：局外不點 13.3 波（兩批 6 局），點滿 6/6 通關
const POISON = { dps: 4.2, time: 3, maxStacks: 5, tick: 0.5 };
// 毒跡：每走 gap 留一點、留 life 秒、半寬 width；站在上面的怪每 tick 秒疊「那一段的層數」層。
// 繞回自己的毒跡上（離舊的一段不到 width、而且那段至少 relay 秒前留的），新的這段比舊的深一層，最多 maxLv 層：
// 劇毒的成長綁在「繞圈」這個走法上 —— 只是直直跑開的話每段都只有一層
const TRAIL = { gap: 10, life: 3, width: 18, maxLv: 3, relay: 0.6 };
// 毒沼（卡）：中毒的怪倒下時，原地冒出一灘毒沼（半徑 r，rise 秒冒滿），撐 time 秒（每張多 per 秒）；
// 踩在裡面的怪跟踩在一層的毒跡上一樣，每拍疊一層。倒在還沒乾的毒沼裡（merge 內）就讓那灘重新撐滿，不另外冒一灘。換掉「毒性」（毒傷 +%）
const VENOM_POOL = { r: 34, time: 2, per: 1, rise: 0.25, fade: 0.5, merge: 20 };
function venomPoolTime() { return VENOM_POOL.time + Math.max(0, bl('venomPool') - 1) * VENOM_POOL.per; }
// 毒爆：毒疊到 at 層的怪炸開（不扣層），radius 內的怪挨「牠身上的毒每秒傷害」的 mult 倍（每張多 per 倍）；同一隻 cd 秒內不再爆。
// 照身上的層數算：毒疊得越厚炸得越痛，跟毒層上限相乘 —— 這張是劇毒打首領的成長（專心才疊得到 5 張）
// 門檻固定、不是「疊滿」：毒層上限跟著劇毒的卡長，疊滿的話雜兵死前根本疊不到，毒爆只剩打首領。
// delay：一隻一隻接著爆（看得出是連鎖，也不會一格裡遞迴爆整片）
// 毒爆只炸傷害：原本還讓身邊的怪各疊 2 層（會連鎖），一張兩個效果，而且傳毒是「傳染」那張的事
// mults：第幾張是牠身上毒傷的幾倍。越後面加越多：每張加一樣多的話，拿 3～4 張＋毒深 2 張就有滿配的六成，
// 亂選只靠這 6 張打第 15 波首領跟專心劇毒一樣快（局外點滿亂選 24 局過 5 局，改後 2 局；專心劇毒不變）
// 一派 30 張時前五級不壓縮、多一級 27：壓成 [2,3,4,6,10,18]（拿滿一樣 18）專心劇毒 15/16 掉到 9/16 ——
// 一局只拿 24 張左右、分在六種卡上，毒爆常停在第 4、5 級，那兩級從 9、18 倍掉成 6、10 倍，這派八成的傷害跟著縮
// mults 每級加一樣多：翻倍長上去（2→40）的話整派火力綁在這一張，第 10 波前沒抽到毒爆的局幾乎全輸（vn7d 8/16，輸的 8 局裡 3 局 0 張）；
// 威力收回到毒本身（POISON.dps），毒爆、毒蛇、毒跡都跟著毒傷走，靠毒深疊層、傳染、毒泉搭出來
const TOXIC_BURST = { at: 5, radius: 55, mults: [3, 5, 7, 9, 11, 13, 15], cd: 2, delay: 0.12 };
// 傳染：毒死的怪把毒傳給身邊幾隻（每張 per 隻）
const SPREAD = { radius: 70, per: 2 };
// 腐蝕（稀有）：站在毒跡上的怪受到你的傷害乘這個
const CORRODE_TAKEN = 1.3;
// 畫地為牢（傳說）：毒跡繞回 close 以內、圈起來的面積夠大，圈裡的怪毒疊滿、定住 root 秒
const CAGE = { close: 26, minPoints: 14, minArea: 6000, root: 1.2, cd: 1.2 };
// 蛇窟（傳說）：毒跡裡每 every 秒鑽出一條毒蛇，咬一隻站在毒跡上的怪，每口打出牠身上毒層 poison 秒份的毒傷（毒層越多咬越痛，毒不會被咬掉）。
// 取代迷魂毒：發瘋是控制、首領不吃，單挑首領是空卡（第 16 條）；毒蛇咬首領照樣有傷害。
// time：蛇從鑽出到縮回的秒數；biteAt：第幾成時咬下去；again：同一隻 again 秒內先挑別隻（只影響咬誰，不影響幾條：毒跡上只有一隻就每條都咬牠）
const SNAKE = { every: 0.25, poison: 3, time: 0.6, biteAt: 0.4, again: 0.5 };

// ---------- 刀舞（鑽進怪群） ----------
// 旋風：每 tick 秒割一下半徑內的怪。半徑 r0 + grow × √(身邊 sense 內的怪數)：怪越多圈越大。用開根號、不設上限（上限玩家看不到）
// 刀痕：同一隻每被割一下疊一層（上限 scarCap，局外「刀痕層數」再加），每層多 scarPer 的傷害；沒被割每 fade 秒退一層，
// 不是一離開就歸零：閃開首領的大招再貼回去，刀痕接著疊
// damage、scarPer 的份量：整派 20 張在第 4 大波就拿得滿，之後怪的血量還要再漲三成，旋風一刀是飛旋、餘刃、千刃、風暴眼共用的底
const BLADE = { tick: 0.25, damage: 7, r0: 48, grow: 11, sense: 110, scarCap: 4, scarPer: 0.3, fade: 0.6 };
// 刀暴（稀有）：身邊同時有 at 隻以上的怪，旋風傷害 ×mult、刀光換成金色
const BLADE_STORM = { at: 8, mult: 2 };
// 刀幕：旋風每秒最多擋下 per 次攻擊（每張多 per 次）：碰到旋風的敵方子彈、旋風裡的怪咬過來的那一下都算
const BLADE_SCREEN_PER = 1;
// 飛旋：旋風每轉一圈（every 秒）往外甩 per 把刀（每張多一把），每把是旋風一刀的 mult 倍、貫穿 pierce 隻：打得到站在後面的巫醫
const BLADE_FLING = { every: 1, per: 1, mult: 2, speed: 380, range: 170, pierce: 2 };
// 餘刃：你移動時，旋風每離開上一圈殘影 gap 倍半徑，就在原地留下一圈一樣大的殘影刀光，撐 time 秒（每張多 per 秒）；
// 殘影跟旋風同一個節拍割圈裡的怪（旋風一刀的 share 倍，吃那隻身上的刀痕、不再疊）。站著不動不會留：不然等於旋風傷害加倍。
// 殘影每秒飄 drift 格追向 seek 內最近的怪，飄到中心離牠 stop 倍半徑內就停：首領一邊追你一邊出招，留在原地的殘影一下就罩不到牠
// （量過：撐 4.6 秒的殘影平均只疊兩圈在首領身上）。撐得越久，同時追著同一隻割的殘影越多 —— 這張是刀舞打首領的成長（專心才疊得到 5 張）
const BLADE_ECHO = { time: 0.6, per: 1, gap: 0.6, share: 1, alpha: 0.55, fade: 0.3, trail: 6, drift: 90, seek: 180, stop: 0.35 };
function bladeEchoTime() { return BLADE_ECHO.time + Math.max(0, bl('bladeEcho') - 1) * BLADE_ECHO.per; }
// 千刃（傳說）：刀痕疊滿的怪炸開，刀痕化成一圈飛刀（每層一把，每把是旋風一刀的 mult 倍）；刀痕留著，滿著的怪每 again 秒再炸一次。
// 炸完把刀痕清掉的話，單挑首領時刀痕永遠在半滿，拿了這張傳說打首領反而變慢
const THOUSAND = { mult: 1.5, speed: 420, range: 140, pierce: 2, again: 2 };
// 風暴眼（傳說）：每 every 秒旋風往外炸開一次，半徑是旋風的 reach 倍：推開身邊的怪、割一刀 mult 倍
const STORM_EYE = { every: 6, reach: 1.8, mult: 4, push: 260 };

// ---------- 袖箭（停一停、走一步） ----------
// 站著不動 still 秒後開始裝，fill 秒裝滿 cap 支（袖箭每張 +1 支；上限越多裝得越快，停多久都是 fill 秒，越後期停的時間不會越長）。
// 一邁步全部扇形齊射：射向射程內最近的怪（沒有就往走的方向），每支錯開 spread 度、最寬 maxSpread 度；
// 射中的怪往後推 push（首領推不動）。被打中掉一支：要找空檔才裝得起來，被圍住時是刀舞的場合
// 起步支數多、每支輕：袖箭是「支數 × 每支」，每支的傷害固定、只長支數 ——
// 起步 4 支時局外不點三成倒在第 5 波以前、運氣好的又一路通關。起步 10 支：前期強一截、後期（二十幾支）每支輕所以不會更強
const SLEEVE = { still: 0.12, fill: 1.1, cap: 10, damage: 13, range: 240, speed: 560, pierce: 1, spread: 9, maxSpread: 110, push: 150 };
// 火藥箭：每一輪齊射正中間那支綁著火藥，打中（打倒的那一下也算）在那隻身上炸開，radius（之後每張 +radiusPer）內每一隻挨袖箭傷害的 share。
// 不用撼退（推開＋暈）：只有控制，單挑首領是空卡（第 16 條）。也不用「裝滿之後再多站一下」當條件：裝滿之後還站著，正是怪圍上來、
// 該邁步的時候，第 7 條要觸發條件「被圍住、要停下來閃的那一刻也有效」，這個條件在那一刻剛好做不到。
// 火星：飛行中每 sparkEvery 秒從引信冒一點火星；炸過之後那支換回普通袖箭的樣子（後面穿透的照樣是一般袖箭）
const SLEEVE_POWDER = { radius: 40, radiusPer: 10, share: 1.5, sparkEvery: 0.04,
    fire: '#FFD54F', core: '#FFFDE7', soot: '#78909C', paper: '#6D4C41', paperLight: '#A1887F', paperDark: '#4E342E' };
function powderRadius() { return SLEEVE_POWDER.radius + SLEEVE_POWDER.radiusPer * Math.max(0, bl('sleevePowder') - 1); }
// 連發：邁步齊射之後，每隔 gap 秒再射一輪一樣的（每張多 per 輪；暴雨梨花那一圈只跟第一輪）。
// 這張是袖箭打首領的成長：專心疊滿是 6 輪，亂選拿一兩張是 2～3 輪
const SLEEVE_RAPID = { gap: 0.15, per: 1 };
// 暗箭：每張多回射幾支、好幾支時彼此隔幾度
const SLEEVE_RETORT = { per: 1, spread: 14 };
// 追魂（傳說）：每支箭各追一隻怪，每秒最多轉 HOMING_TURN 弧度。已經有足夠打倒牠的箭在追的怪讓給別支（去追下一隻），
// 飛不到的（比剩下的射程遠）不追。全部擠去追最近那一隻的話，牠一倒剩下的箭來不及轉彎全部落空：
// 量過拿了追魂的局十支有七支什麼都沒打到，清怪火力跟沒拿一樣
const HOMING_TURN = 12;
// 連環（傳說）：打倒怪時分裂成 split 支，各是原本的 mult 倍
const SPLIT_DART = { split: 2, mult: 0.7, range: 160 };

// ---------- 鎖鐮（勾住大怪，拉開距離） ----------
// 招式：冷卻 cooldown 秒，鐮刀甩向 reach 內的目標（沒有就精英、會幫別人的怪、血最多的），勾住了鐵鏈連到刺客手上，直到牠倒下或拉斷。
// 鏈子越長越痛：鏈子（半寬 width）一碰到怪就割一下，同一條鏈同一隻怪 tick 秒內不割第二下；被勾的那隻每 tick 秒挨 hookMult 倍；
// 傷害 × (距離 ÷ 鏈長 length)，貼著牠打幾乎沒傷害。
// 被勾住的小怪釘在原地（咬得到的照咬）：鏈子拉多長完全看玩家怎麼走。牠照常走向主角的話，主角只比怪快一點，
// 鏈子幾乎永遠是鬆的（量過：三張抖鏈整個第 2 大波一次都沒抖），「越長越痛」變成玩家管不到的條件
// 拉得比鏈長遠：小怪被拖著走（主角的位置只有玩家能動，動的是怪）；首領釘不住也拖不動，超過鏈長 snap 倍就拉斷收回
// damage 的份量：拉直的鏈子掃過去，第 1 大波的小怪兩下倒；之後靠多幾條鏈、抖鏈、收鐮跟上怪的血量
// cooldown 從丟出去那一刻算，勾著的時候不再丟：前期的小怪勾住半秒內就被割死，冷卻 4 秒時收回來要空等三秒多，
// 前兩大波只有 5～20% 的時間勾著（_scratch hook-probe，rg7a 種子；輸得最早的幾局 0～9%），整派的傷害都靠勾著、拉直。
// 後期勾的是大怪、首領，一勾很久，冷卻幾乎不影響（第 4、5 大波 75～85% 勾著）
// 鐵鏈：一節節橢圓環，平放的和側立的輪流（側立的畫成一條短粗線），沿著一條往下垂的弧線排；sag 是垂多深。
// 鏈環沿著鏈子轉，垂直鏈子那一邊的半寬 = ry＋描邊 outline 的一半；側立的那節線寬 side
const LINK = { gap: 9, rx: 5, ry: 2.8, outline: 3.6, side: 4.5 };
// width：鏈子的半寬，從鏈環算（拉直時的光也畫這麼寬），碰到鏈子的怪挨掃
const KUSARI = { cooldown: 1.5, reach: 240, length: 220, tick: 0.25, damage: 10, hookMult: 1.5, width: LINK.ry + LINK.outline / 2, snap: 1.6, flySpeed: 700, returnSpeed: 800, minPull: 0.15 };
// 奪命鐮（傳說）：甩出鐮刀時先繞刺客轉一整圈（time 秒），圈裡的怪各挨一刀 mult 倍
const REAPER = { time: 0.35, mult: 3 };
// 抖鏈：鐵鏈拉到 taut 成以上時每 every 秒抖一下，一道波從手上沿著鏈子衝到鐮刀（speed），碰到鏈子的怪挨 per 倍（每張多 per 倍，
// 一樣乘「拉出去多長」），被往鏈子兩邊彈開；被勾的那隻挨 hookMult 倍。換掉「重鐮」（鎖鐮傷害 +%）
const CHAIN_WAVE = { every: 1.5, per: 4, taut: 0.75, speed: 700, push: 170, hump: 13, len: 30 };
// 絆鏈：碰到鐵鏈的怪被絆住，time 秒內慢 per（每張多 per），腳邊纏著一截鏈子
const CHAIN_TRIP = { per: 0.15, time: 0.8 };
// 流星錘（傳說）：勾住的小怪被甩起來繞著刺客轉（每秒 spin 弧度、半徑是鏈長的 reach 倍），撞到的怪挨 mult 倍、同一隻 cd 秒一次
const FLAIL = { spin: 4, reach: 0.6, mult: 2, cd: 0.5, hit: 22 };

// ---- 四派的第六種卡：毒泉（劇毒）、落刃（刀舞）、倒鉤（袖箭）、旋鐮（鎖鐮） ----
// 毒泉（劇毒）：繞回毒跡、踩出最深那層（TRAIL.maxLv）的那一下，腳下湧出一道毒泉，濺到身邊 radius 內的怪各疊 stacks 層毒；cd 秒內最多一道。
// 綁在「繞圈」這個走法上：直直跑開永遠踩不出最深那層。首領追著你繞一樣被濺到。升級只加濺多遠（第 4 條）
// 濺得要比毒跡寬很多才有用：毒跡上的怪本來就一直在疊毒，濺 50 時（2 層、4 層都試過）跟拿掉這張比少 1～2 局；
// 濺 90、每張 15 才把毒跡外圍那圈怪也拉進毒爆（毒爆舊倍數下：拿掉 14/16、濺 90 是 13/16）
const VENOM_SPRING = { stacks: 2, radius: 90, radiusPer: 15, cd: 1, time: 0.6, jet: 58, width: 10, pool: 16, drops: 9 };
function springRadius() { return VENOM_SPRING.radius + VENOM_SPRING.radiusPer * Math.max(0, bl('venomSpring') - 1); }
// 落刃（刀舞）：旋風每 every 秒甩一把彎刀上天，fall 秒後落在身邊 BLADE.sense 內刀痕最深的怪身上，炸開 radius 一圈，
// 圈裡每隻挨旋風一刀的 mult 倍（吃各自的刀痕）。打首領時刀痕最深的就是首領。升級只加炸開多大（第 4 條）
const BLADE_DROP = { every: 2, mult: 4, radius: 30, radiusPer: 8, fall: 0.35, height: 150, spins: 2 };
function bladeDropR() { return BLADE_DROP.radius + BLADE_DROP.radiusPer * Math.max(0, bl('bladeDrop') - 1); }
// 倒鉤（袖箭）：袖箭射中的怪身上留一支倒鉤（time 秒、每張多 per 秒，再中一支就多一支、時間重算），
// 帶著倒鉤每被推、每走 every 格，每支倒鉤撕一下袖箭一支的 share 倍。齊射推開前排、首領追著你走都在撕。
// 升級只加留多久（第 4 條）
const BARB = { time: 2, per: 0.5, every: 100, share: 0.2, shown: 4, shaft: '#CFD8DC', fletch: '#80DEEA' };
function barbTime() { return BARB.time + BARB.per * Math.max(0, bl('barbDart') - 1); }
// 旋鐮（鎖鐮）：勾住怪的那把鐮刀每 every 秒繞牠轉一圈（time 秒），割到牠身邊 radius 內的怪（連牠自己）各一刀：鎖鐮一刀 × mult，不看鏈子拉多長。
// 鎖鐮其他卡（掃鏈、抖鏈、勾住那隻）都靠鏈子拉直，貼著首領、鏈子鬆的時候幾乎沒傷害；旋鐮補的是那一塊。
// 跟著鏈長算時（×2、×10 都試過）：拿掉這張 10/16、×2 是 5/16、×10 是 7/16，輸的多倒在最終首領 —— 打首領常貼近、鏈子是鬆的；
// 不看鏈長的 ×10 是 9/16。勾住首領時一樣繞著首領割。升級只加圈多大（第 4 條）
const SICKLE_SPIN = { every: 1.5, mult: 10, radius: 34, radiusPer: 8, time: 0.3 };
function sickleSpinR() { return SICKLE_SPIN.radius + SICKLE_SPIN.radiusPer * Math.max(0, bl('sickleSpin') - 1); }

const ROGUE_ACHV = { targets: 100, waveTargets: 5, whirl: 15 };
// 目標優先：首領 > 精英 > 這幾種會幫別人的怪 > 血最多的
const TARGET_PRIORITY = { WitchDoctor: 1, GravePriest: 1, Tombstone: 1, Assassin: 1 };

// ---------- 四個流派：四種走法 ----------
Object.assign(SCHOOLS, {
    venomschool: { name: '劇毒', icon: 'venomschool', color: '#AED581' },
    bladedance: { name: '刀舞', icon: 'bladedance', color: '#E0E0E0' },
    sleevebow: { name: '袖箭', icon: 'sleevebow', color: '#80DEEA' },
    kusarigama: { name: '鎖鐮', icon: 'kusarigama', color: '#B0BEC5' },
});
// 黏毒：中毒的怪腳被毒液黏住、走得慢（每跳一次毒補一次緩速，毒退了就不慢）；首領照 applySlow 的抗性減半。
// 劇毒是繞著怪群走的派、沒有回血：輸的局是整局被近戰一口口磨掉（death-probe），怪追不上就少挨咬
const STICKY = { per: 0.07, goo: '#9CCC65', gooDark: '#33691E', strands: 3 };
// 刀氣：旋風每割 every 刀，往你走的方向（站著就往最近的怪）劈出一道月牙刀氣，一路貫穿；一次割夠好幾份就扇形劈好幾道
const BLADE_WAVE = { every: 20, per: 4, speed: 460, range: 300, hitR: 26, fan: 0.2 };
// 迴箭：每輪齊射有幾支飛到盡頭（或穿透用完）就折回主角手上，回程照樣穿透，同一隻可以再被打到；回程不再折返
const RETURN_DART = { per: 1, near: 20 };
// 猛扯：鐵鏈拉到夠直時每 every 秒猛扯一下，被勾的那隻挨 per 倍（只打被勾的那隻：勾大怪、打單獨一隻首領都有用）
const CHAIN_YANK = { every: 2, taut: 0.75, per: 8, time: 0.25 };
// 甩鏈：被怪打中時（cd 秒內最多一次），手上的鐵鏈繞身甩一圈（time 秒），radius 內最近的 count 隻怪（每張多 countPer 隻）各挨鎖鐮一刀 × mult、
// 被甩開 push（首領照規矩跳「免疫」，照樣挨那一刀）。鎖鐮一直在跑、拉鏈子，被追上的那一下沒有別的卡擋得住（刀舞有刀幕、飲刃，袖箭有推開、暗箭）；
// 甩到圈外的怪正好落在鏈子拉直的距離。換掉「絞殺」（前三大波 0～1%，最後才 5～6%）。
// 觸發條件量過（_scratch hit-probe，rg7a 種子）：贏的局每分鐘被打 2～15 下，輸的那一波 25～37 下
const CHAIN_FLING = { cd: 1.5, count: 3, countPer: 1, radius: 70, push: 260, mult: 2, time: 0.3 };
// ---- 鎖鐮補到 14 種：每張都打得到被勾的那隻（首領戰身邊沒別隻，只打鏈上小怪的卡單挑時是空卡，第 16 條） ----
// 分銅：鐵鏈另一頭的分銅，每 every 秒砸 reach 內最近的一隻，落點半徑 r 裡的怪各挨鏈子割一下的 blessVal 倍。
// 要震一圈：新補的卡多半只打被勾的那隻，小怪被勾不到 0.2 秒就倒，鎖鐮清怪群的升級被稀釋（pool14-rogue 鎖鐮 1/4，同種子補卡前 4/4，
// 輸的都是前三大波清不完、被追上的怪群咬死）；分銅砸的是追到身邊最近的那隻，震開的就是那一群。
// time 是甩出去再收回來；quake 是落地之後地上震痕擴到 r、淡掉的時間
const CHAIN_WEIGHT = { every: 1, reach: 90, r: 55, per: 4, time: 0.3, quake: 0.35 };
// 繃鏈：剛勾上的鏈子是鬆的，或鬆到離被勾的怪不到鏈長 slack 成，再拉到 taut 成以上，猛地一繃
// （只算「鬆到 slack 成再拉直」的話，一局只繃 3 次：機器人勾上就拉直、小怪撐不到第二次鬆開）：被勾的那隻挨 blessVal×hookMult 倍、鏈上的怪各挨 blessVal 倍
const CHAIN_SNAP = { slack: 0.5, taut: 0.75, per: 6, time: 0.3 };
// 碎骨：被勾的那隻每挨 every 下鐮刀割，那一下多挨 blessVal 倍
const CHAIN_CRACK = { every: 4, per: 4, time: 0.45 };
// 撕扯：被勾的怪每被拖動或自己走 dist，鐮刀撕牠一下（blessVal 倍）
const CHAIN_TEAR = { dist: 40, per: 2, time: 0.35, shreds: 4 };
// 抽鐮：鐮刀都勾著怪時按甩鐮，每把鐮刀抽出來重砍一次（blessVal×hookMult 倍），冷卻照算
const SICKLE_RECUT = { per: 6, time: 0.35 };
// 擰鐮：跑的方向跟 ref 秒內最早那一刻比轉了 turn 以上（急轉彎），每把勾住的鐮刀在傷口裡擰一下（blessVal 倍），cd 秒最多一次
const SICKLE_TWIST = { turn: 1.75, ref: 0.25, cd: 0.4, per: 4, time: 0.3 };
// 繞斬：繞著被勾的怪跑，鏈子每繞過半圈砍牠一刀（blessVal×hookMult 倍）
const CHAIN_CIRCLE = { per: 6, time: 0.35 };
// 絞索（稀有）：繞滿一整圈，鏈子收成圈套往被勾的怪收緊（time 秒收到 shrink 成），圈裡的怪各挨鏈子一下的 mult 倍、被勾的那隻再乘 hookMult
const CHAIN_NOOSE = { mult: 12, time: 0.5, shrink: 0.85 };
function flingCount() { return CHAIN_FLING.count + CHAIN_FLING.countPer * Math.max(0, bl('chainFling') - 1); }
// ---- 每派補到 4 張的傳說：百足、毒影（劇毒）、反刃、輪刃（刀舞）、機關匣、刺王箭（袖箭）、天網、碎鏈（鎖鐮） ----
// 百足（劇毒）：每 every 秒，毒跡最舊的那一端鑽出一條巨大的蜈蚣，照你走過的順序順著毒跡爬到最新的那一端、再鑽回地裡；
// 頭碰到的怪各咬一口：牠身上毒每秒傷害的 mult 倍（沒中毒的算一層）。毒跡不到 minPts 點（站著沒走）就隔 retry 秒再看。
// 外觀：深褐甲殼、背上一點毒綠的一節節身體（segs 節、每節隔 gap），每節兩對腳一前一後划，頭上一對淡黃大顎
const CENTI = { every: 8, retry: 1, minPts: 12, speed: 380, r: 24, mult: 8, segs: 14, gap: 10, w: 22, h: 18 };
// 毒影（劇毒）：一道毒綠的影子晚 delay 秒走你走過的路，一樣留下毒跡（只有你自己的毒跡算畫地為牢的圈）。
// 影子踩的是你 delay 秒前留的毒跡，所以牠留的那段天生深一層：直直跑開也踩得出第二層
// ---- 劇毒補到 14 種 ----
// 毒軟：中毒的怪打你時，牠身上每 per 層毒讓這一下輕 steps（連乘：層數再多也打不到零，主角不會無敵）。
// 30 層、6 張時剩 0.92^10 ≈ 四成：首領疊滿毒照樣要躲
const VENOM_WEAK = { per: 3, steps: [0.03, 0.04, 0.05, 0.06, 0.07, 0.08] };
// 毒彈：飛刀打中中毒的怪，彈去 reach 內最近的另一隻中毒的怪，一共彈 steps 下；每下打出那隻身上毒層 sec 秒份的毒傷
const VENOM_RICOCHET = { steps: [1, 2, 3, 4, 5, 6], reach: 170, sec: 1.5, speed: 460 };
// 毒步：踩在自己的毒跡上時走得快 steps（繞圈的時候跑得比追你的怪快，圈繞得更圓）
const VENOM_STRIDE = { steps: [0.06, 0.09, 0.12, 0.15, 0.18, 0.21], near: 6 };
// 毒息：每 every 秒往你走的方向（站著就是面向）噴一口毒霧，扇形 range、半角 half 裡的怪疊 steps 層
const VENOM_BREATH = { every: 2, steps: [2, 3, 4, 5, 6, 7], range: 130, half: 0.55, time: 0.5 };
// 毒瓶：每 every 秒朝刺殺目標丟一瓶毒（飛 flight 秒），碎在牠身上，radius 內的怪疊 steps 層；目標不在 reach 內就不丟
const VENOM_FLASK = { every: 3, steps: [2, 3, 4, 5, 6, 7], radius: 70, reach: 420, flight: 0.5, arc: 60 };
// 毒蛻：脫身時，被殘影騙走的怪（頭上冒問號的那些）都沾上毒皮，各疊 steps 層。
// 不做成「砍殘影的怪才中毒」：殘影只留 slip 秒，被騙的怪大多還沒走到就恢復了（量到 60 秒騙走 94 隻、真的砍到殘影的 0 隻）
const VENOM_MOLT = { steps: [3, 4, 5, 6, 7, 8] };
// 毒涎：毒疊到 at 層的怪邊走邊滴毒，每走 gap 滴一灘（跟一層毒跡一樣），留 steps 秒
const VENOM_DROOL = { at: 5, gap: 22, steps: [1, 1.5, 2, 2.5, 3, 3.5], r: 12 };
// 毒鏢（稀有）：飛刀飛過的路留下一道一層的毒跡（每 gap 一點，留 TRAIL.life 秒）
const KNIFE_TRAIL = { gap: 14 };
// 蠱母（稀有）：刺殺目標身上有毒時，牠變成蠱母：每 every 秒把 stacks 層毒傳給 radius 內每一隻怪
const VENOM_GU = { every: 0.5, stacks: 1, radius: 110, worms: 6 };
const SHADE = { delay: 1.5, tint: '#1B5E20', strength: 0.55, alpha: 0.85, glow: '#76FF03', glowAlpha: 0.35, near: 30 };
// 反刃（刀舞）：旋風裡的怪咬你一口（被刀幕格開的也算），旋風回砍牠一刀：旋風一刀的 mult 倍，吃牠身上的刀痕。
// 被圍得越緊回砍越多（刀舞就是鑽進怪群的那一派）；首領咬你一樣回砍
const RIPOSTE = { mult: 12, time: 0.28 };
// 輪刃（刀舞）：旋風外圈 n 個刀輪繞著你轉（離你旋風半徑的 dist 倍、每秒轉 spin 弧度），跟旋風同一個節拍割碰到（半徑 r）的怪：
// 旋風一刀的 share 倍，吃刀痕。外觀：銀色的環刃（六個刃齒、金色握環）邊繞邊自轉
const WHEEL = { n: 3, dist: 1.45, spin: 2.6, r: 20, share: 1.5, size: 30, self: 14 };
// ---- 刀舞補到 14 種 ----
// 連舞：旋風每連續割到怪 1 秒快 rate，最多快 steps（卡上寫的上限）；idle 秒沒割到怪就歸零
const BLADE_COMBO = { rate: 0.1, steps: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7], idle: 1 };
// 穿梭：你走動時，擦過身邊（碰到身體再 reach）的怪各挨一刀：旋風一刀的 per 倍（每張多 perStep），同一隻 cd 秒一次
const BLADE_WEAVE = { reach: 14, per: 3, perStep: 1.5, cd: 0.8 };
function weavePer() { return BLADE_WEAVE.per + BLADE_WEAVE.perStep * Math.max(0, bl('bladeWeave') - 1); }
// 刻痕：飛刀打中的怪也疊 steps 層刀痕
const KNIFE_SCAR = { steps: [1, 2, 3, 4, 5, 6] };
// 破陣：怪剛走進旋風的那一下，多割 steps 刀（離開旋風 gap 秒以上再進來才算新的一次）
const BLADE_BREACH = { steps: [1, 2, 3, 4, 5, 6], gap: 0.6 };
// 嵌刃：刀痕疊滿的怪身上插滿刀片，每 every 秒割碰到牠的怪：旋風一刀的 per 倍（每張多 perStep）
const BLADE_SHARD = { every: 0.5, touch: 10, per: 1, perStep: 0.5 };
function shardPer() { return BLADE_SHARD.per + BLADE_SHARD.perStep * Math.max(0, bl('bladeShard') - 1); }
// 頓刀：走動中停下腳步的那一刻，旋風裡的怪各多 steps 層刀痕；cd 秒一次
const BLADE_HALT = { steps: [1, 2, 3, 4, 5, 6], cd: 1, time: 0.3 };
// 拾刃：刀痕疊滿的怪被旋風割倒時掉一把刀（留 life 秒），你走過去撿起來，旋風立刻多割 steps 刀
const BLADE_PICKUP = { steps: [1, 2, 3, 4, 5, 6], life: 6, reach: 30 };
// 承痕（稀有）：旋風割倒的怪，牠的刀痕留給旋風裡刀痕最淺的那隻
const SCAR_INHERIT = { time: 0.25 };
// 脫手（稀有）：每 every 秒，旋風脫手飛去 reach 內刀痕最深的怪（飛 fly 秒），黏在牠身上轉 spin 秒再飛回來；
// 這段時間你身邊沒有旋風（刀幕格不了、餘刃不留）
const BLADE_LOOSE = { every: 6, reach: 320, fly: 0.35, spin: 2, retry: 1 };
// 機關匣（袖箭）：邁步齊射時原地留下一個機關匣（life 秒，arm 秒後才會觸發），怪走進 trigger 內就炸開，
// 往四面八方射出一整圈袖箭，支數＝那一輪齊射的支數。怪是追著你來的：你剛剛站的地方就是牠們等一下會經過的地方
// ---- 袖箭補到 14 種 ----
// 撿箭：被打中掉的那支留在地上 life 秒，走過去撿起來，手腕裝回 steps 支（不超過上限）
const SLEEVE_RECOVER = { life: 5, reach: 30, steps: [1, 2, 3, 4, 5, 6] };
// 退射：邁步的方向背對射擊方向（往後退著射，夾角 back 以上）時，這輪多射 steps 支
const SLEEVE_RETREAT = { back: 0.3, steps: [2, 3, 4, 5, 6, 7] };
// 攢心：同一輪齊射接連打中同一隻，第 2 支起每支多 steps（打單獨一隻首領時整把扇子都落在牠身上）。
// 試過「撞擊」（被推開的怪撞到別隻，兩隻都受傷）沒留：首領不吃推、身邊沒別隻時撞不起來，打單獨一隻首領是空卡（第 16 條）
const SLEEVE_FOCUS = { steps: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7] };
// 殘箭：脫身時，殘影朝最近的怪射一輪 steps 支袖箭
const SLEEVE_GHOST = { steps: [3, 4, 5, 6, 7, 8], spread: 12 };
// 滿弦：裝滿之後還站著，每 every 秒自己朝最近的怪射 steps 支（不用掉手腕上的）
const SLEEVE_OVERFLOW = { every: 0.5, steps: [1, 2, 3, 4, 5, 6] };
// 破空：齊射的袖箭飛得越遠越痛，飛到射程盡頭多 steps
const SLEEVE_FAR = { steps: [0.5, 0.75, 1, 1.25, 1.5, 1.75], glowFrom: 0.4 };
// 絆索：每輪齊射最外側兩支之間拉一條細索，跟著箭一起飛，碰到的怪各挨袖箭一支的 per 倍（每張多 perStep）。
// 箭停下了（打中怪或飛到盡頭），索就綁在那一點，整條索撐到 life 秒：箭飛的那段割得到的大多已經被箭射中，
// 索要靠「留在地上、怪走過去」才有份量（只在箭飛行時才有索：30 秒 17 輪只割到 6 隻）
const SLEEVE_WIRE = { per: 1, perStep: 0.5, life: 1.5 };
function wirePer() { return SLEEVE_WIRE.per + SLEEVE_WIRE.perStep * Math.max(0, bl('sleeveWire') - 1); }
// 行裝（稀有）：走路時也會裝箭，慢 slow 倍，一裝好就朝最近的怪射出去
const SLEEVE_WALK = { slow: 3 };
// 千鈞（稀有）：整輪袖箭合成一支巨箭：傷害是支數 × 一支，穿透全部、越多支越粗（hitR 每支加 grow）
const SLEEVE_MERGE = { hitR: 14, grow: 1.2, drawGrow: 0.07 };
const DART_BOX = { life: 8, arm: 0.3, trigger: 46, size: 24, burst: 0.4 };
// 刺王箭（袖箭）：每輪齊射（連發那幾輪不算）多射一支金箭，不管多遠都直取刺殺目標（路上的怪不擋、每秒最多轉 turn 弧度），
// 傷害是袖箭一支的 share 倍 × 那一輪的支數：袖箭越多支，這一箭越重。沒有目標就不射
const REGICIDE = { share: 0.6, speed: 820, turn: 14, range: 4000 };
// 天網（鎖鐮）：勾著怪時每 every 秒，在被勾的那隻頭上撒開一張鐵網（fall 秒落下、罩 time 秒、半徑 r，跟著牠走），
// 網裡的怪跟鎖鐮同一個節拍各挨一刀：鎖鐮一刀的 mult 倍（不看鏈子拉多長：貼著首領也打得到）
const NET = { every: 7, r: 80, fall: 0.25, time: 2.5, mult: 4, rings: 3, spokes: 10, fade: 0.3 };
// 碎鏈（鎖鐮）：鐵鏈拉到 taut 成以上時，每 every 秒從鏈子上崩出一節鏈環，飛向那一點 seek 內最近的怪（被勾的那隻也算）：
// 鎖鐮一刀 × 拉出去多長 × mult。鏈子越長，崩出來的鏈環罩得越廣
const SHATTER = { every: 0.3, taut: 0.75, seek: 130, mult: 3, speed: 520 };
// 每派幾種卡、上限合計幾張照 blessings.js 的 SCHOOL_KINDS / SCHOOL_SLOTS（開頁面時檢查）。
// 疊多會壞的給 3 張（毒深跟局外的毒層上限相加、絆鏈緩速疊到怪走不動；刀幕擋子彈疊到首領的彈幕沒用；穿心疊太多只剩秒殺），核心傷害卡、數量型的補足
Object.assign(BLESSINGS, {
    // 稀有（只從寶棺出）；achvIcon：卡上的圖借成就裡的那張
    corrode: { school: 'venomschool', name: '腐蝕', rare: true, max: 1, achvIcon: 'rogue_res_venomschool', desc: () => `站在毒跡上的怪被腐蝕：受到你的傷害多 ${pct(CORRODE_TAKEN - 1)}` },
    bladeTempest: { school: 'bladedance', name: '刀暴', rare: true, max: 1, achvIcon: 'rogue_res_bladedance', desc: () => `身邊同時有 ${BLADE_STORM.at} 隻以上的怪時，旋風變成金色刀暴：傷害${timesText(BLADE_STORM.mult)}` },
    pearRain: { school: 'sleevebow', name: '暴雨梨花', rare: true, max: 1, achvIcon: 'rogue_res_sleevebow', desc: () => '袖箭裝滿時邁步，扇形齊射之外再往四面八方射一整圈，支數是扇形的四分之三' },
    endlessChain: { school: 'kusarigama', name: '無盡鏈', rare: true, max: 1, desc: () => '鐵鏈沒有盡頭：跑多遠拉多長，越遠越痛' },
    chainNoose: { school: 'kusarigama', name: '絞索', rare: true, max: 1, desc: () => '繞著被勾的怪跑滿一圈，鐵鏈收成圈套絞緊，圈裡的怪全部重傷' },
    sleeveWalkLoad: { school: 'sleevebow', name: '行裝', rare: true, max: 1, desc: () => '走路時也會慢慢裝箭，一裝好就射出去' },
    sleeveMerge: { school: 'sleevebow', name: '千鈞', rare: true, max: 1, desc: () => '整輪袖箭合成一支貫穿的巨箭，支數越多越粗越痛' },
    scarInherit: { school: 'bladedance', name: '承痕', rare: true, max: 1, desc: () => '旋風割倒的怪，牠的刀痕留給旋風裡刀痕最淺的那隻' },
    bladeLoose: { school: 'bladedance', name: '脫手', rare: true, max: 1, desc: () => `每${secText(BLADE_LOOSE.every)}，旋風脫手飛去刀痕最深的怪身上轉，再飛回來` },
    knifeTrail: { school: 'venomschool', name: '毒鏢', rare: true, max: 1, desc: () => '飛刀飛過的地方也留下一道毒跡' },
    venomGu: { school: 'venomschool', name: '蠱母', rare: true, max: 1, desc: () => '刺殺目標中毒時變成蠱母，不停把毒傳給身邊的怪' },
    returnSickle: { school: 'kusarigama', name: '迴旋鐮', rare: true, max: 1, achvIcon: 'rogue_res_kusarigama', desc: () => '被勾的怪倒下時，鐮刀不收回，直接甩向下一隻' },
    // ---- 劇毒：在怪群外圍繞圈（招式卡是毒跡） ----
    venomKnife: { school: 'venomschool', name: '淬毒', max: 6, per: 1, desc: b => bl('venomKnife') ? `飛刀多疊 ${b.per} 層` : `飛刀命中疊 ${b.per} 層毒`,
        totalDesc: () => `飛刀命中疊 ${bl('venomKnife')} 層毒` },
    // 毒沼：毒死一隻，地上多一塊毒（劇毒繞圈時，圈裡越死越毒）
    venomPool: { school: 'venomschool', name: '毒沼', max: 6, per: VENOM_POOL.per, desc: b => bl('venomPool') ? `毒沼多撐 ${b.per} 秒` : `中毒的怪倒下時原地冒出一灘毒沼（${VENOM_POOL.time} 秒），踩進去的怪中毒`,
        totalDesc: () => `毒沼撐 ${venomPoolTime()} 秒` },
    // 毒深：毒層上限（同局外那項的概念，用同一張圖示）
    poisonDeep: { school: 'venomschool', name: '毒深', icon: 'poisonStacks', max: 5, per: 4, desc: b => `毒層上限 +${b.per}` },
    poisonSpread: { school: 'venomschool', name: '傳染', max: 6, per: SPREAD.per, desc: b => `毒死的怪把毒傳給身邊 ${b.per} 隻` },
    toxicBurst: { school: 'venomschool', name: '毒爆', max: TOXIC_BURST.mults.length, per: 1, desc: () => bl('toxicBurst') ? '毒爆更痛' : `毒疊到 ${TOXIC_BURST.at} 層的怪炸開，炸傷身邊的怪`,
        totalDesc: () => `毒疊到 ${TOXIC_BURST.at} 層的怪炸開，炸傷身邊的怪` },
    // 毒泉：繞圈繞得越好（踩出最深那層）越常湧，一湧就是身邊一片同時疊毒，接著毒爆
    venomSpring: { school: 'venomschool', name: '毒泉', max: 6, per: VENOM_SPRING.radiusPer, desc: () => bl('venomSpring') ? '毒泉濺得更遠' : `踩出最深那層毒跡時湧出毒泉，身邊的怪疊 ${VENOM_SPRING.stacks} 層毒`,
        totalDesc: () => `踩出最深那層毒跡時湧出毒泉，身邊的怪疊 ${VENOM_SPRING.stacks} 層毒` },
    venomWeak: { school: 'venomschool', name: '毒軟', max: 6, steps: VENOM_WEAK.steps, desc: () => bl('venomWeak') ? `每 ${VENOM_WEAK.per} 層再輕 ${pct(stepUp('venomWeak'))}` : `中毒的怪咬你時，牠身上每 ${VENOM_WEAK.per} 層毒讓這一下輕 ${pct(VENOM_WEAK.steps[0])}`,
        totalDesc: () => `中毒的怪咬你時，牠身上每 ${VENOM_WEAK.per} 層毒讓這一下輕 ${pct(blessVal('venomWeak'))}` },
    venomRicochet: { school: 'venomschool', name: '毒彈', max: 6, steps: VENOM_RICOCHET.steps, desc: () => bl('venomRicochet') ? `多彈 ${stepUp('venomRicochet')} 下` : '飛刀打中中毒的怪，彈去下一隻中毒的怪',
        totalDesc: () => `飛刀打中中毒的怪，在中毒的怪之間彈 ${blessVal('venomRicochet')} 下` },
    venomStride: { school: 'venomschool', name: '毒步', max: 6, steps: VENOM_STRIDE.steps, desc: () => bl('venomStride') ? `再快 ${pct(stepUp('venomStride'))}` : `踩在自己的毒跡上時，走得快 ${pct(VENOM_STRIDE.steps[0])}`,
        totalDesc: () => `踩在自己的毒跡上時，走得快 ${pct(blessVal('venomStride'))}` },
    venomBreath: { school: 'venomschool', name: '毒息', max: 6, steps: VENOM_BREATH.steps, desc: () => bl('venomBreath') ? `多疊 ${stepUp('venomBreath')} 層` : `每${secText(VENOM_BREATH.every)}，往你走的方向噴一口毒霧`,
        totalDesc: () => `每${secText(VENOM_BREATH.every)}，往你走的方向噴一口毒霧，疊 ${blessVal('venomBreath')} 層` },
    venomFlask: { school: 'venomschool', name: '毒瓶', max: 6, steps: VENOM_FLASK.steps, desc: () => bl('venomFlask') ? `多疊 ${stepUp('venomFlask')} 層` : `每${secText(VENOM_FLASK.every)}，朝刺殺目標丟一瓶毒`,
        totalDesc: () => `每${secText(VENOM_FLASK.every)}，朝刺殺目標丟一瓶毒，濺到的疊 ${blessVal('venomFlask')} 層` },
    venomMolt: { school: 'venomschool', name: '毒蛻', max: 6, steps: VENOM_MOLT.steps, desc: () => bl('venomMolt') ? `多疊 ${stepUp('venomMolt')} 層` : `脫身時，被殘影騙走的怪沾上毒皮，疊 ${VENOM_MOLT.steps[0]} 層毒`,
        totalDesc: () => `脫身時，被殘影騙走的怪沾上毒皮，疊 ${blessVal('venomMolt')} 層毒` },
    venomDrool: { school: 'venomschool', name: '毒涎', max: 6, steps: VENOM_DROOL.steps, desc: () => bl('venomDrool') ? `毒涎多留${secText(stepUp('venomDrool'))}` : `毒疊到 ${VENOM_DROOL.at} 層的怪邊走邊滴毒`,
        totalDesc: () => `毒疊到 ${VENOM_DROOL.at} 層的怪邊走邊滴毒，留${secText(blessVal('venomDrool'))}` },
    stickyVenom: { school: 'venomschool', name: '黏毒', max: 6, per: STICKY.per, desc: b => bl('stickyVenom') ? `中毒的怪再慢 ${pct(b.per)}` : `中毒的怪腳被毒液黏住，變慢 ${pct(b.per)}`,
        totalDesc: () => `中毒的怪變慢 ${pct(blessVal('stickyVenom'))}` },
    // ---- 刀舞：鑽進怪群（招式卡是刀舞） ----
    // 刀幕：刀舞的防禦是刀光把攻擊整下格開（看得到「鏘」一聲火花），不是減傷（減傷這種看不到的特性做成卡也一樣看不到）
    bladeScreen: { school: 'bladedance', name: '刀幕', max: 5, per: BLADE_SCREEN_PER, desc: b => bl('bladeScreen') ? `每秒多擋 ${b.per} 次` : `旋風每秒擋下 ${b.per} 次攻擊：子彈、貼身咬過來的怪都格得開`,
        totalDesc: () => `旋風每秒擋下 ${blessVal('bladeScreen')} 次攻擊` },
    bladeDrink: { school: 'bladedance', name: '飲刃', max: 5, per: 0.003, desc: b => bl('bladeDrink') ? `每 ${BLADE_DRINK_TEXT_KILLS} 隻再多回 ${pct(b.per * BLADE_DRINK_TEXT_KILLS)} 血` : `旋風每割倒 ${BLADE_DRINK_TEXT_KILLS} 隻怪，回 ${pct(b.per * BLADE_DRINK_TEXT_KILLS)} 血`,
        totalDesc: () => `旋風每割倒 ${BLADE_DRINK_TEXT_KILLS} 隻怪，回 ${pct(blessVal('bladeDrink') * BLADE_DRINK_TEXT_KILLS)} 血` },
    bladeReach: { school: 'bladedance', name: '迴旋', max: 6, per: 0.08, desc: b => `旋風範圍 +${pct(b.per)}` },
    // 餘刃：鑽過怪群的路上留下一串還在轉的刀光（刀舞＝鑽進怪群，穿過去再回頭）
    bladeEcho: { school: 'bladedance', name: '餘刃', max: 7, per: BLADE_ECHO.per, desc: b => bl('bladeEcho') ? `殘影多撐${secText(b.per)}` : '你移動時，旋風在走過的地方留下殘影刀光，飄向最近的怪繼續割',
        totalDesc: () => '你移動時，旋風在走過的地方留下殘影刀光，飄向最近的怪繼續割' },
    bladeFling: { school: 'bladedance', name: '飛旋', max: 7, per: BLADE_FLING.per, desc: b => bl('bladeFling') ? `多甩 ${b.per} 把` : `旋風每轉一圈往外甩出 ${b.per} 把飛刀（貫穿）`,
        totalDesc: () => `旋風每轉一圈甩出 ${blessVal('bladeFling')} 把飛刀` },
    // 落刃：刀痕疊得越深的那隻越會被砸，打首領時就是首領；落下來炸一圈，鑽在怪群裡一砸一片
    bladeDrop: { school: 'bladedance', name: '落刃', max: 6, per: BLADE_DROP.radiusPer, desc: () => bl('bladeDrop') ? '落刃炸開的範圍再大一圈' : `旋風每 ${BLADE_DROP.every} 秒甩一把刀上天，砸在刀痕最深的怪身上`,
        totalDesc: () => `旋風每 ${BLADE_DROP.every} 秒甩一把刀上天，砸在刀痕最深的怪身上` },
    bladeCombo: { school: 'bladedance', name: '連舞', max: 6, steps: BLADE_COMBO.steps, desc: () => bl('bladeCombo') ? `最多再快 ${pct(stepUp('bladeCombo'))}` : `旋風一直割到怪就越轉越快，最多快 ${pct(BLADE_COMBO.steps[0])}`,
        totalDesc: () => `旋風一直割到怪就越轉越快，最多快 ${pct(blessVal('bladeCombo'))}` },
    bladeWeave: { school: 'bladedance', name: '穿梭', max: 6, per: BLADE_WEAVE.perStep, desc: () => bl('bladeWeave') ? '擦身那刀更痛' : '你走動時，擦身而過的怪各挨一刀',
        totalDesc: () => '你走動時，擦身而過的怪各挨一刀' },
    knifeScar: { school: 'bladedance', name: '刻痕', max: 6, steps: KNIFE_SCAR.steps, desc: () => bl('knifeScar') ? `多刻 ${stepUp('knifeScar')} 層` : `飛刀打中的怪也刻上 ${KNIFE_SCAR.steps[0]} 層刀痕`,
        totalDesc: () => `飛刀打中的怪也刻上 ${blessVal('knifeScar')} 層刀痕` },
    bladeBreach: { school: 'bladedance', name: '破陣', max: 6, steps: BLADE_BREACH.steps, desc: () => bl('bladeBreach') ? `多割 ${stepUp('bladeBreach')} 刀` : `怪一走進旋風，先多挨 ${BLADE_BREACH.steps[0]} 刀`,
        totalDesc: () => `怪一走進旋風，先多挨 ${blessVal('bladeBreach')} 刀` },
    bladeShard: { school: 'bladedance', name: '嵌刃', max: 6, per: BLADE_SHARD.perStep, desc: () => bl('bladeShard') ? '嵌刃割得更痛' : '刀痕疊滿的怪插滿刀片，割傷碰到牠的怪',
        totalDesc: () => '刀痕疊滿的怪插滿刀片，割傷碰到牠的怪' },
    bladeHalt: { school: 'bladedance', name: '頓刀', max: 6, steps: BLADE_HALT.steps, desc: () => bl('bladeHalt') ? `多刻 ${stepUp('bladeHalt')} 層` : `停下腳步那一刻，旋風裡的怪多 ${BLADE_HALT.steps[0]} 層刀痕`,
        totalDesc: () => `停下腳步那一刻，旋風裡的怪多 ${blessVal('bladeHalt')} 層刀痕` },
    bladePickup: { school: 'bladedance', name: '拾刃', max: 6, steps: BLADE_PICKUP.steps, desc: () => bl('bladePickup') ? `多割 ${stepUp('bladePickup')} 刀` : '刀痕疊滿的怪倒下時掉一把刀，撿起來旋風多割一刀',
        totalDesc: () => `刀痕疊滿的怪倒下時掉一把刀，撿起來旋風多割 ${blessVal('bladePickup')} 刀` },
    bladeWave: { school: 'bladedance', name: '刀氣', max: 6, per: BLADE_WAVE.per, desc: () => bl('bladeWave') ? '刀氣更痛' : `旋風每割 ${BLADE_WAVE.every} 刀，往你走的方向劈出一道刀氣`,
        totalDesc: () => `旋風每割 ${BLADE_WAVE.every} 刀，往你走的方向劈出一道刀氣` },
    // ---- 袖箭：停一停、走一步（招式卡是袖箭） ----
    // 連發：一邁步咻咻咻連射好幾輪（袖箭＝停一停、走一步）
    sleeveRapid: { school: 'sleevebow', name: '連發', max: 7, per: SLEEVE_RAPID.per, desc: b => bl('sleeveRapid') ? `多射 ${b.per} 輪` : `邁步齊射之後，緊接著再射 ${b.per} 輪`,
        totalDesc: () => `齊射之後再射 ${blessVal('sleeveRapid')} 輪` },
    sleevePierce: { school: 'sleevebow', name: '強弩', max: 6, per: 1, desc: b => `袖箭多穿透 ${b.per} 隻` },
    sleevePowder: { school: 'sleevebow', name: '火藥箭', max: 5, per: SLEEVE_POWDER.radiusPer, desc: () => bl('sleevePowder') ? '火藥箭炸開的範圍再大一圈' : '每輪齊射正中間那支是火藥箭，打中炸開',
        totalDesc: () => '每輪齊射正中間那支是火藥箭，打中炸開' },
    sleeveQuick: { school: 'sleevebow', name: '快手', max: 7, per: 0.1, desc: b => `裝箭快 ${pct(b.per)}` },
    // 暗箭：這一派唯一的保命卡，把「被打中掉一支」的那一刻變成反擊（回射的箭照樣推開、吃強弩），被圍得越緊回射越多
    sleeveRetort: { school: 'sleevebow', name: '暗箭', max: 5, per: SLEEVE_RETORT.per, desc: b => bl('sleeveRetort') ? `多射 ${b.per} 支` : `被打中時，袖裡彈出 ${b.per} 支箭射向打你的怪`,
        totalDesc: () => `被打中時回射 ${blessVal('sleeveRetort')} 支袖箭` },
    // 倒鉤：射中之後還在痛 —— 被齊射推開的那一下、追過來的每一步都在撕，首領身上插越多支撕越兇
    barbDart: { school: 'sleevebow', name: '倒鉤', max: 6, per: BARB.per, desc: b => bl('barbDart') ? `倒鉤多留${secText(b.per)}` : '袖箭射中的怪留下倒鉤，牠一走動就被撕傷',
        totalDesc: () => `袖箭射中的怪留下倒鉤${secText(barbTime())}，牠一走動就被撕傷` },
    sleeveRecover: { school: 'sleevebow', name: '撿箭', max: 6, steps: SLEEVE_RECOVER.steps, desc: () => bl('sleeveRecover') ? `撿一次多裝 ${stepUp('sleeveRecover')} 支` : '被打掉的袖箭留在地上，撿回來直接裝上',
        totalDesc: () => `被打掉的袖箭留在地上，撿回來裝 ${blessVal('sleeveRecover')} 支` },
    sleeveRetreat: { school: 'sleevebow', name: '退射', max: 6, steps: SLEEVE_RETREAT.steps, desc: () => bl('sleeveRetreat') ? `多射 ${stepUp('sleeveRetreat')} 支` : `往後退著邁步時，這輪多射 ${SLEEVE_RETREAT.steps[0]} 支`,
        totalDesc: () => `往後退著邁步時，這輪多射 ${blessVal('sleeveRetreat')} 支` },
    sleeveFocus: { school: 'sleevebow', name: '攢心', max: 6, steps: SLEEVE_FOCUS.steps, desc: () => bl('sleeveFocus') ? `再痛 ${pct(stepUp('sleeveFocus'))}` : `同一輪齊射接連打中同一隻，第二支起每支多 ${pct(SLEEVE_FOCUS.steps[0])}`,
        totalDesc: () => `同一輪齊射接連打中同一隻，第二支起每支多 ${pct(blessVal('sleeveFocus'))}` },
    sleeveGhost: { school: 'sleevebow', name: '殘箭', max: 6, steps: SLEEVE_GHOST.steps, desc: () => bl('sleeveGhost') ? `多射 ${stepUp('sleeveGhost')} 支` : `脫身時，殘影也射出 ${SLEEVE_GHOST.steps[0]} 支袖箭`,
        totalDesc: () => `脫身時，殘影也射出 ${blessVal('sleeveGhost')} 支袖箭` },
    sleeveOverflow: { school: 'sleevebow', name: '滿弦', max: 6, steps: SLEEVE_OVERFLOW.steps, desc: () => bl('sleeveOverflow') ? `多射 ${stepUp('sleeveOverflow')} 支` : '裝滿之後還站著，袖箭會自己一支支射出去',
        totalDesc: () => `裝滿之後還站著，每${secText(SLEEVE_OVERFLOW.every)}自己射出 ${blessVal('sleeveOverflow')} 支` },
    sleeveFar: { school: 'sleevebow', name: '破空', max: 6, steps: SLEEVE_FAR.steps, desc: () => bl('sleeveFar') ? `盡頭再痛 ${pct(stepUp('sleeveFar'))}` : `袖箭飛得越遠越痛，飛到盡頭多 ${pct(SLEEVE_FAR.steps[0])}`,
        totalDesc: () => `袖箭飛得越遠越痛，飛到盡頭多 ${pct(blessVal('sleeveFar'))}` },
    sleeveWire: { school: 'sleevebow', name: '絆索', max: 6, per: SLEEVE_WIRE.perStep, desc: () => bl('sleeveWire') ? '絆索割得更痛' : '齊射最外側兩支之間拉一條細索，割過路的怪',
        totalDesc: () => '齊射最外側兩支之間拉一條細索，割過路的怪' },
    returnDart: { school: 'sleevebow', name: '迴箭', max: 6, per: RETURN_DART.per, desc: b => bl('returnDart') ? `多 ${b.per} 支折返` : `每輪齊射有 ${b.per} 支袖箭折返，回程再打一次`,
        totalDesc: () => `每輪齊射有 ${blessVal('returnDart')} 支袖箭折返` },
    // ---- 鎖鐮：勾住大怪拉開距離（招式卡是鎖鐮） ----
    chainTrip: { school: 'kusarigama', name: '絆鏈', max: 5, per: CHAIN_TRIP.per, desc: b => bl('chainTrip') ? `絆住的怪再慢 ${pct(b.per)}` : `碰到鐵鏈的怪被絆住，變慢 ${pct(b.per)}`,
        totalDesc: () => `碰到鐵鏈的怪變慢 ${pct(blessVal('chainTrip'))}` },
    // 抖鏈：跑遠把鏈子拉直，鏈子自己會甩（鎖鐮＝勾住大怪、拉開距離）
    chainWave: { school: 'kusarigama', name: '抖鏈', max: 7, per: CHAIN_WAVE.per, desc: () => bl('chainWave') ? '抖鏈更痛' : `鐵鏈拉直時每${secText(CHAIN_WAVE.every)}抖一下，波沿著鏈子衝出去，打傷、彈開碰到的怪`,
        totalDesc: () => `鐵鏈拉直時每${secText(CHAIN_WAVE.every)}抖一下，波沿著鏈子衝出去，打傷、彈開碰到的怪` },
    chainTwin: { school: 'kusarigama', name: '鐮陣', max: 6, per: 2, desc: b => bl('chainTwin') ? `再多 ${b.per} 把鐮刀` : `多 ${b.per} 把鐮刀：同時甩出 ${1 + b.per} 把，大怪、小怪輪流勾`,
        totalDesc: () => `同時甩出 ${hookSlots()} 把鐮刀` },
    chainReturn: { school: 'kusarigama', name: '收鐮', max: 7, per: 2, desc: () => bl('chainReturn') ? '收鐮更痛' : '被勾的怪倒下時，鐮刀飛走的路上割一刀',
        totalDesc: () => '被勾的怪倒下時，鐮刀飛走的路上割一刀' },
    chainFling: { school: 'kusarigama', name: '甩鏈', max: 5, per: CHAIN_FLING.countPer, desc: b => bl('chainFling') ? `多甩開 ${b.per} 隻` : `被打中時鐵鏈繞身一甩，割開最近 ${CHAIN_FLING.count} 隻怪`,
        totalDesc: () => `被打中時鐵鏈繞身一甩，割開最近 ${flingCount()} 隻怪` },
    // 旋鐮：勾住的那隻變成一個圓心，牠身邊擠著的怪跟著挨；鏈子鬆著、貼近時也割得到
    sickleSpin: { school: 'kusarigama', name: '旋鐮', max: 6, per: SICKLE_SPIN.radiusPer, desc: () => bl('sickleSpin') ? '旋鐮圈再大一圈' : `勾住怪的鐮刀每${secText(SICKLE_SPIN.every)}繞牠轉一圈，割牠身邊的怪`,
        totalDesc: () => `勾住怪的鐮刀每${secText(SICKLE_SPIN.every)}繞牠轉一圈，割牠身邊的怪` },
    chainWeight: { school: 'kusarigama', name: '分銅', max: 6, per: CHAIN_WEIGHT.per, desc: () => bl('chainWeight') ? '分銅砸得更痛' : `鐵鏈另一頭的分銅每${secText(CHAIN_WEIGHT.every)}甩出去，砸爛你身邊最近的一群`,
        totalDesc: () => `鐵鏈另一頭的分銅每${secText(CHAIN_WEIGHT.every)}甩出去，砸爛你身邊最近的一群` },
    chainSnap: { school: 'kusarigama', name: '繃鏈', max: 6, per: CHAIN_SNAP.per, desc: () => bl('chainSnap') ? '繃鏈更痛' : '把鬆著的鐵鏈一口氣拉直，鏈子猛地一繃，重傷被勾的怪和鏈上的怪',
        totalDesc: () => '把鬆著的鐵鏈一口氣拉直，鏈子猛地一繃，重傷被勾的怪和鏈上的怪' },
    chainCrack: { school: 'kusarigama', name: '碎骨', max: 6, per: CHAIN_CRACK.per, desc: () => bl('chainCrack') ? '碎骨更痛' : `鐮刀每割被勾的怪 ${CHAIN_CRACK.every} 下，那一下砍碎骨頭、重傷一次`,
        totalDesc: () => `鐮刀每割被勾的怪 ${CHAIN_CRACK.every} 下，那一下砍碎骨頭、重傷一次` },
    chainTear: { school: 'kusarigama', name: '撕扯', max: 6, per: CHAIN_TEAR.per, desc: () => bl('chainTear') ? '撕得更痛' : '被勾的怪每被拖動或自己走一段，鐮刀撕牠一下',
        totalDesc: () => '被勾的怪每被拖動或自己走一段，鐮刀撕牠一下' },
    sickleRecut: { school: 'kusarigama', name: '抽鐮', max: 6, per: SICKLE_RECUT.per, desc: () => bl('sickleRecut') ? '抽鐮更痛' : '鐮刀都勾著怪時再甩鐮，每把鐮刀抽出來重砍一次',
        totalDesc: () => '鐮刀都勾著怪時再甩鐮，每把鐮刀抽出來重砍一次' },
    sickleTwist: { school: 'kusarigama', name: '擰鐮', max: 6, per: SICKLE_TWIST.per, desc: () => bl('sickleTwist') ? '擰得更痛' : '急轉彎時，勾住的鐮刀在傷口裡一擰，重傷被勾的怪',
        totalDesc: () => '急轉彎時，勾住的鐮刀在傷口裡一擰，重傷被勾的怪' },
    chainCircle: { school: 'kusarigama', name: '繞斬', max: 6, per: CHAIN_CIRCLE.per, desc: () => bl('chainCircle') ? '繞斬更痛' : '繞著被勾的怪跑，每繞半圈鐮刀砍牠一刀',
        totalDesc: () => '繞著被勾的怪跑，每繞半圈鐮刀砍牠一刀' },
    chainYank: { school: 'kusarigama', name: '猛扯', max: 6, per: CHAIN_YANK.per, desc: () => bl('chainYank') ? '猛扯更痛' : `鐵鏈拉直時每 ${CHAIN_YANK.every} 秒猛扯一下，重傷被勾的怪`,
        totalDesc: () => `鐵鏈拉直時每 ${CHAIN_YANK.every} 秒猛扯一下，重傷被勾的怪` },
    // ---- 傳說 ----
    // 蛇窟：毒跡從「踩到才疊毒」變成會咬人的地，毒疊得越深咬得越痛（毒深、毒爆、淬毒都在幫牠疊）
    snakeNest: { school: 'venomschool', name: '蛇窟', legendary: true, max: 1, per: SNAKE.poison, desc: b => `毒跡上每秒 ${1 / SNAKE.every} 條蛇咬怪，每口打出 ${b.per} 秒毒傷` },
    // 畫地為牢：繞圈的走法推到底 —— 毒跡把怪群圈起來，圈裡整片毒滿、定住
    cage: { school: 'venomschool', name: '畫地為牢', legendary: true, max: 1, per: CAGE.root, desc: () => '毒跡繞成一圈時，圈裡的怪毒疊滿、定住' },
    thousandBlades: { school: 'bladedance', name: '千刃', legendary: true, max: 1, per: 1, desc: () => `刀痕疊滿的怪每 ${THOUSAND.again} 秒炸出一圈飛刀，每層一把` },
    stormEye: { school: 'bladedance', name: '風暴眼', legendary: true, max: 1, per: STORM_EYE.mult, desc: () => `每 ${STORM_EYE.every} 秒旋風往外炸開一次：推開身邊的怪、狠狠割一刀` },
    homingDarts: { school: 'sleevebow', name: '追魂', legendary: true, max: 1, per: 1, desc: () => '袖箭飛出去會轉彎，每支各追一隻怪' },
    splitDarts: { school: 'sleevebow', name: '連環', legendary: true, max: 1, per: SPLIT_DART.split, desc: b => `袖箭打倒怪時分裂成 ${b.per} 支，射向身邊的怪` },
    reaperSpin: { school: 'kusarigama', name: '奪命鐮', legendary: true, max: 1, per: REAPER.mult, desc: () => '甩出鐮刀時先繞你轉一整圈，圈裡的怪各挨一刀' },
    meteorFlail: { school: 'kusarigama', name: '流星錘', legendary: true, max: 1, per: FLAIL.mult, desc: () => '勾住的小怪被你甩起來繞著轉，撞到的怪一起挨打' },
    centipede: { school: 'venomschool', name: '百足', legendary: true, max: 1, per: CENTI.mult, desc: () => `每${secText(CENTI.every)}一條巨大的蜈蚣順著毒跡爬一遍，咬過路上每一隻` },
    venomShade: { school: 'venomschool', name: '毒影', legendary: true, max: 1, per: 1, desc: () => `一道毒影晚${secText(SHADE.delay)}走你走過的路，也留下毒跡` },
    riposte: { school: 'bladedance', name: '反刃', legendary: true, max: 1, per: RIPOSTE.mult, desc: () => '旋風裡的怪咬你一口，旋風就回砍牠一刀' },
    wheelBlades: { school: 'bladedance', name: '輪刃', legendary: true, max: 1, per: WHEEL.n, desc: b => `旋風外圈 ${b.per} 個刀輪繞著你轉，割碰到的怪` },
    dartBox: { school: 'sleevebow', name: '機關匣', legendary: true, max: 1, per: 1, desc: () => '邁步齊射時原地留下機關匣，怪走近就炸出一圈袖箭' },
    regicide: { school: 'sleevebow', name: '刺王箭', legendary: true, max: 1, per: REGICIDE.share, desc: () => '每輪齊射多一支金箭，不管多遠都直取刺殺目標' },
    heavenNet: { school: 'kusarigama', name: '天網', legendary: true, max: 1, per: NET.mult, desc: () => `勾著怪時每${secText(NET.every)}撒一張鐵網罩住牠，網裡的怪一直挨割` },
    shatterLinks: { school: 'kusarigama', name: '碎鏈', legendary: true, max: 1, per: SHATTER.mult, desc: () => '鐵鏈拉直時，鏈環一節節崩出去打身邊的怪' },
    // ---- 雙流派傳說（兩派都學會才出） ----
    venomWhirl: { school: DUO_SCHOOL, duo: ['bladedance', 'venomschool'], name: '毒刃', legendary: true, max: 1, per: 1, desc: () => '旋風每割一下，疊一層毒' },
    venomChain: { school: DUO_SCHOOL, duo: ['kusarigama', 'venomschool'], name: '毒鏈', legendary: true, max: 1, per: 1, desc: () => '拉直的鐵鏈滴毒：割到的怪疊一層毒' },
    hookDarts: { school: DUO_SCHOOL, duo: ['sleevebow', 'kusarigama'], name: '鉤箭', legendary: true, max: 1, per: 1, desc: () => '袖箭射中的怪被扯向你勾住的那隻，撞成一團' },
});
function toxicBurstMult() { return TOXIC_BURST.mults[bl('toxicBurst') - 1] || 0; }

CLASSES.rogue = {
    name: '刺客', title: '阿拉穆特之影', portrait: 'rogue.webp', tagline: '潛進怪堆，刺殺標記的目標',
    unlock: 'elite500',
    // 成長全看卡片（同亡靈法師）：主角升級不加數值、飛刀與四派的招式不跟著波數長，每張卡只強化卡上寫的東西
    cardGrowth: true,
    startCards: [],
    cards: [], schools: ['venomschool', 'bladedance', 'sleevebow', 'kusarigama', 'soul'], ultSchool: 'kusarigama',
    schoolLearn: {
        venomschool: { name: '毒跡', icon: 'venomTrail', text: `走過的地方留下一條毒，踩到的怪一層層中毒；繞回自己的毒跡上，那段變深一層（最多 ${TRAIL.maxLv} 層）` },
        bladedance: { name: '刀舞', icon: 'bladedance', text: '身邊一圈刀光旋風：身邊的怪越多轉得越大；一直割同一隻，刀痕越疊越深' },
        sleevebow: { name: '袖箭', icon: 'sleevebow', text: '站著不動時手腕裝上袖箭，一邁步全部扇形齊射、推開前排；被打中會掉一支' },
    },
    metaUpgrades: {
        // 一派一項：毒層上限（劇毒）、刀痕上限（刀舞）、袖箭支數（袖箭）、鐵鏈長（鎖鐮）
        poisonStacks: { icon: 'poisonStacks', name: '毒層上限', max: 5, per: 1, costBase: 35, desc: m => `毒層上限 +${m.per}`, total: (m, lv) => `+${m.per * lv}` },
        scarStacks: { icon: 'scarStacks', name: '刀痕上限', max: 5, per: 3, costBase: 35, desc: m => `刀痕上限 +${m.per}`, total: (m, lv) => `+${m.per * lv}` },
        sleeveStock: { icon: 'sleeveStock', name: '袖箭支數', max: 5, per: 1, costBase: 35, desc: m => `袖箭 +${m.per} 支`, total: (m, lv) => `+${m.per * lv} 支` },
        chainReach: { icon: 'chainReach', name: '鐵鏈長', max: 5, per: 0.14, costBase: 35, desc: m => `鐵鏈長 +${pct(m.per)}`, total: (m, lv) => `+${pct(m.per * lv)}` },
        // 解鎖傳說（unlock）：最破格的幾張要買了才會出現在卡池（同亡靈法師）
        unlockThousandBlades: { icon: 'thousandBlades', name: '千刃', unlock: 'thousandBlades', max: 1, per: 1, costBase: 200, desc: () => '傳說「千刃」加入卡池' },
        unlockSplitDarts: { icon: 'splitDarts', name: '連環', unlock: 'splitDarts', max: 1, per: 1, costBase: 150, desc: () => '傳說「連環」加入卡池' },
        unlockMeteorFlail: { icon: 'meteorFlail', name: '流星錘', unlock: 'meteorFlail', max: 1, per: 1, costBase: 150, desc: () => '傳說「流星錘」加入卡池' },
    },
    hero: { imageName: 'rogue', baseHealth: ROGUE.baseHealth, moveSpeed: ROGUE.moveSpeed, mightPer: 0.2, strikeBase: ROGUE.knife.damage },
    attack: (p, dt) => rogueKnives(p, dt),
    // 卡片下面那一行：袖箭每張卡多裝一支
    schoolGain: school => school === 'sleevebow' && schoolLearned(school) ? { name: '袖箭', measure: '支', now: sleeveCap(), next: sleeveCap() + 1 } : null,
    update: (dt) => rogueUpdate(dt),
    reset: () => { gameState.rogue = newRogueState(); },
    heroSpeedMult: () => (slipping() ? 1 + ROGUE.slipSpeed : 1) * (rogueState().onOwnTrail ? 1 + blessVal('venomStride') : 1),
    heroDamageTakenMult: (src) => venomWeakMult(src),
    drawHeroUnder: (ctx, p) => drawRogueHeroUnder(ctx, p),
    // 袖箭被打中掉一支（看得到一支袖箭從手腕掉到地上）
    onHeroHurt: (lostFrac, source) => { riposte(source); retortDarts(source); flingChain(source); dropDart(); },
    onMonsterKill: (m) => { if (rogueState().targets.includes(m)) targetDown(m); },
    onWaveStart: () => { const r = rogueState(); r.markT = 0; r.waveTargets = 0; },
    relicChannelMult: () => slipping() ? RELIC_SLIP_CHANNEL : 1,
    blockBolt: (b) => bladeBlock(b),
    blockHeroHit: (p, src) => bladeParry(p, src),
    drawHero: (ctx, p) => drawRogueHud(ctx, p),
    drawGround: (ctx) => drawRogueGround(ctx),
    drawWorld: (ctx) => { drawRogueWorld(ctx); drawVenomExtras(ctx); },
    drawScreen: (ctx) => drawTargetPointers(ctx),
    achv: {
        win: '山中之王', speed: ['無聲', '暗流', '一瞬'],
        feats: [
            ['targets', '百人斬首', `累計刺殺 ${ROGUE_ACHV.targets} 個目標`, 60, () => (stats().rogueTargets || 0) >= ROGUE_ACHV.targets],
            ['executeElite', '處刑人', '處決一隻精英怪', 30, () => !!gameState.run.flags.rogueExecElite],
            ['oneShot', '一擊必殺', '一刀打倒滿血的目標', 50, () => !!gameState.run.flags.rogueOneShot],
            ['ghost', '來無影', `一波內刺殺 ${ROGUE_ACHV.waveTargets} 個目標`, 40, () => rogueState().waveTargets >= ROGUE_ACHV.waveTargets],
            ['whirl', '刀山', `刀舞的旋風一下割到 ${ROGUE_ACHV.whirl} 隻怪`, 50, () => !!gameState.run.flags.rogueWhirl],
        ],
    },
    ultimate: {
        name: '鎖鐮', icon: 'kusarigama', hint: '鎖鐮：甩出鐮刀把怪釘在原地，跑遠拉直鐵鏈割怪',
        use: () => useKusari(),
    },
};
// 脫身中站上遺跡，讀條快幾倍
const RELIC_SLIP_CHANNEL = 3;

// targets：目前標記的目標；markT：下一次標記還要等幾秒；trail：毒跡的點；flyBlades：直線飛的刀和袖箭（飛旋、千刃、齊射、收鐮）；
// scarred：身上有刀痕的怪；hooks：鎖鐮（每把一筆：飛出去、勾住、收回）；loaded：手腕上裝了幾支袖箭
function newRogueState() {
    return { targets: [], markT: 0, knifeT: 0, slipT: 0, slipMax: 1, afterimages: [], lost: [], ambush: false, waveTargets: 0,
        poisoned: [], poisonT: 0, trail: [], trailDist: 0, lastPos: null, cageCd: 0, trailTick: 0, pools: [], chainFlingAt: -Infinity,
        groundDarts: [], wires: [], overT: 0, walkT: 0,
        comboT: 0, comboIdle: 0, shardT: 0, haltCd: 0, wasMoving: false, halts: [], blades: [], loose: null, looseT: BLADE_LOOSE.every, inherits: [],
        flyBlades: [], scarred: [], bladeT: 0, bladeR: 0, bladeN: 0, bladeSpin: 0, flingT: 0, eyeT: STORM_EYE.every, screenLeft: 0, screenT: 0, cuts: [], echoes: [], echoAt: null,
        loaded: 0, loadT: 0, stillT: 0, wasStill: false, dropped: [],
        weightT: 0, twistHist: [], twistAt: -9,
        hooks: [], hookTick: 0, sickles: [], tripped: [], snakeT: 0, snakes: [],
        springCd: 0, dropT: BLADE_DROP.every, barbed: [],
        knifeTrail: [], drool: [], onOwnTrail: false, breathT: VENOM_BREATH.every, breathAng: 0, flaskT: VENOM_FLASK.every, flasks: [], guT: 0,
        shadeTrail: [], shadeHist: [], shadeAt: null, shadeFace: 1, shadeDist: 0, centiT: CENTI.every, centis: [], wheelSpin: 0, boxes: [], nets: [], netT: 0 };
}
export function rogueState() { return gameState.rogue || (gameState.rogue = newRogueState()); }
function isBoss(m) { return m instanceof BossMonster; }
function knifeDamage() { return heroStrike(ROGUE.knife.damage); }
function ambushMult() { return ROGUE.ambushMult; }
function onTrail(m) { return m.onTrailUntil > worldTime; }
// 刺客這邊的傷害打在怪身上前乘的：腐蝕（劇毒的稀有）
function hitMult(m) { return bl('corrode') && onTrail(m) ? CORRODE_TAKEN : 1; }
function slipping() { return rogueState().slipT > 0; }
// 正在追你的怪追丟 t 秒：頭上冒問號，轉去打 decoy（殘影）
function loseChasers(t, decoy) {
    const r = rogueState(), p = gameState.player;
    monsterGrid.forEachInRadius(p.pos, LOST_RADIUS, m => {
        // 正在逃（潰散）的不蓋掉
        if (!m.isAlive || m.target !== p || m.tauntT > 0 || !m.taunt(decoy, t)) return;
        const cur = r.lost.find(l => l.m === m);
        if (cur) cur.until = Math.max(cur.until, worldTime + t);
        else r.lost.push({ m, until: worldTime + t });
    });
}
// 刺殺得手：脫身。原地留一個殘影，正在追你的怪追丟、轉去砍它；外圍的怪照樣看得到你
function slipAway(dur) {
    const r = rogueState(), p = gameState.player;
    r.slipT = Math.max(r.slipT, dur);
    r.slipMax = r.slipT;
    const img = { isAlive: true, pos: { x: p.pos.x, y: p.pos.y }, life: dur, max: dur, face: p.facingDirection, takeDamage() {}, radius: p.radius };
    r.afterimages.push(img);
    loseChasers(dur, img);
    if (bl('venomMolt')) venomMolt(img);
    if (bl('sleeveGhost')) aimedDarts(img.pos, blessVal('sleeveGhost'), SLEEVE_GHOST.spread);
    r.ambush = true;
    spawnParticles(p.pos.x, p.pos.y, '#7E57C2', 22, 110, 0.6, 4);
    spawnParticles(p.pos.x, p.pos.y, '#B0BEC5', 10, 60, 0.8, 5);
    spawnFloatText(p.pos.x, p.pos.y - 44, '脫身', STEALTH_COLOR, 15, 1.1, 'ambush');
    Sfx.play('vanish');
}

// ---------- 每格：目標、殘影、毒、四派 ----------
function rogueUpdate(dt) {
    const r = rogueState(), p = gameState.player;
    if (!p) return;
    if (r.cageCd > 0) r.cageCd -= dt;
    if (r.springCd > 0) r.springCd -= dt;
    if (r.slipT > 0) r.slipT = Math.max(0, r.slipT - dt);
    for (let i = r.afterimages.length - 1; i >= 0; i--) {
        const a = r.afterimages[i];
        a.life -= dt;
        if (a.life <= 0) { a.isAlive = false; spawnParticles(a.pos.x, a.pos.y, STEALTH_COLOR, 8, 50, 0.5, 3); r.afterimages.splice(i, 1); }
    }
    // 追丟的怪：時間到、死了、或被別的東西引走（逃跑）就不再冒問號
    r.lost = r.lost.filter(l => l.m.isAlive && l.until > worldTime && (!l.m.tauntBy || !(l.m.tauntT > 0) || r.afterimages.includes(l.m.tauntBy)));
    // 目標：死了或不見了就清掉，隔一下再標新的
    r.targets = r.targets.filter(t => t.isAlive);
    if (!gameState.betweenWaves && r.targets.length < 1) {
        r.markT -= dt;
        if (r.markT <= 0) markTarget();
    }
    r.poisonT -= dt;
    if (r.poisonT <= 0) { r.poisonT = POISON.tick; r.trailTick++; trailPoisonTick(); tickPoison(); }
    if (bl('snakeNest')) { r.snakeT -= dt; while (r.snakeT <= 0) { r.snakeT += SNAKE.every; snakeStrike(r); } }
    if (r.snakes.length) { for (const s of r.snakes) s.update(dt); r.snakes = r.snakes.filter(s => s.isAlive); }
    if (r.pools.length) { for (const o of r.pools) o.t -= dt; r.pools = r.pools.filter(o => o.t > 0); }
    if (schoolLearned('venomschool')) updateTrail(p);
    else { r.trail.length = 0; r.shadeTrail.length = 0; r.shadeAt = null; }
    updateVenomExtras(dt, r, p);
    updateBlade(dt, p);
    updateSleeve(dt, p);
    updateHooks(dt, p);
    if (bl('heavenNet')) heavenNetTick(dt, r);
    if (r.nets.length) updateNets(dt, r);
    if (bl('centipede') || r.centis.length) updateCentipede(dt, r);
    if (r.boxes.length) updateBoxes(dt, r);
    updateFlyBlades(dt);
    updateScars(dt);
    if (r.barbed.length) updateBarbs(r);
}

function markTarget() {
    const r = rogueState();
    let best = null, bestScore = -1;
    for (const m of gameState.monsters) {
        if (!m.isAlive || m.stealthed || r.targets.includes(m)) continue;
        const score = (isBoss(m) ? 1e6 : 0) + (m.isElite ? 1e4 : 0) + (TARGET_PRIORITY[m.config.type] ? 5e3 : 0) + m.maxHealth;
        if (score > bestScore) { bestScore = score; best = m; }
    }
    if (!best) return;
    r.targets.push(best);
    best.markedFullHp = best.currentHealth >= best.maxHealth;
    r.markT = ROGUE.markDelay;
    spawnFloatText(best.pos.x, best.pos.y - 30, '目標', ROGUE_MARK_COLOR, 14, 1.2, 'rogueMark');
    Sfx.play('mark');
}
function targetDown(m) {
    const r = rogueState();
    spawnFloatText(m.pos.x, m.pos.y - 34, '刺殺', '#FFD54F', 16, 1.6, 'rogueTarget');
    stats().rogueTargets = (stats().rogueTargets || 0) + 1;
    r.waveTargets++;
    if (m.markedFullHp && m.lastHitWasOneShot) gameState.run.flags.rogueOneShot = true;
    // 身邊的怪潰散逃跑
    monsterGrid.forEachInRadius(m.pos, ROGUE.fearRadius, o => {
        if (!o.isAlive || o === m) return;
        const dx = o.pos.x - m.pos.x, dy = o.pos.y - m.pos.y, d = Math.hypot(dx, dy) || 1;
        if (!o.taunt({ isAlive: true, pos: { x: o.pos.x + dx / d * 400, y: o.pos.y + dy / d * 400 }, takeDamage() {} }, ROGUE.fearTime)) return;
    });
    addShake(5);
    Sfx.play('boss');
    // 刺殺得手：脫身；伏擊留給下一個目標
    slipAway(ROGUE.slip);
    const p = gameState.player, healed = p.heal(p.maxHealth * ROGUE.killHeal);
    if (healed > 0) {
        spawnFloatText(p.pos.x, p.pos.y - 60, `+${Math.round(healed)}`, DRINK_COLOR, 14, 1);
        spawnParticles(p.pos.x, p.pos.y - 6, DRINK_COLOR, 10, 50, 0.5, 3);
    }
}

// ---------- 飛刀：一次射最近的兩隻；伏擊只用在射向目標的那一把（走近目標、讓牠變成最近的，那一刀就是伏擊） ----------
const ROGUE_KNIFE = { projectileSpeed: 520, projectileRadius: 3, projectileColor: '#CFD8DC', boltStyle: 'knife' };
// 飛刀：銀色刀身、皮繩纏的刀柄、尾端一個環，邊飛邊轉
SHAPE_SPRITES.knife = {
    len: 22, wid: 8, spin: 4, streak: 12,
    draw(g) {
        g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE;
        g.fillStyle = '#4E342E';
        g.beginPath(); g.rect(-8, -1.6, 6, 3.2); g.fill(); g.stroke();
        g.strokeStyle = '#A1887F'; g.lineWidth = 0.9;
        for (const x of [-6.5, -4.8, -3.1]) { g.beginPath(); g.moveTo(x, -1.6); g.lineTo(x + 0.8, 1.6); g.stroke(); }
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
        g.beginPath(); g.arc(-9.6, 0, 1.8, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#90A4AE';
        g.beginPath(); g.rect(-2.4, -3.2, 1.6, 6.4); g.fill(); g.stroke();
        g.fillStyle = '#ECEFF1';
        g.beginPath(); g.moveTo(-0.8, -2.4); g.lineTo(8, -2.4); g.lineTo(11, 0); g.lineTo(8, 2.4); g.lineTo(-0.8, 2.4); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, -0.9); g.lineTo(8.5, -0.9); g.stroke();
    },
};

const rogueTargets = [];
const KNIFE_SPREAD = 7;
function rogueKnives(p, dt) {
    const r = rogueState(), K = ROGUE.knife;
    r.knifeT -= dt;
    if (r.knifeT > 0) return;
    const range = K.range, rSq = range * range;
    rogueTargets.length = 0;
    monsterGrid.forEachInRadius(p.pos, range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, p.pos); if (d <= rSq) rogueTargets.push({ m, d }); } });
    if (!rogueTargets.length) return;
    rogueTargets.sort((a, b) => a.d - b.d);
    r.knifeT = K.interval;
    // 一隻分一把，怪比刀少時剩下的刀再從頭分（只剩首領時整輪都射牠）
    const len = rogueTargets.length;
    for (let i = 0; i < K.count; i++) {
        const t = rogueTargets[i % len].m, isTarget = r.targets.includes(t), lap = Math.floor(i / len);
        let dmg = knifeDamage();
        // 伏擊：刺殺得手換來的那一刀，留給目標
        if (r.ambush && isTarget) {
            const mult = ambushMult();
            dmg *= mult;
            r.ambush = false;
            spawnFloatText(t.pos.x, t.pos.y - (t.imageHeight || 30) * 0.5 - 10, `伏擊 ×${+mult.toFixed(1)}`, ROGUE_MARK_COLOR, 16, 1.0, 'ambush');
            spawnParticles(t.pos.x, t.pos.y, ROGUE_MARK_COLOR, 6, 60, 0.3, 2);
            Sfx.play('ambush');
        }
        const mult = hitMult(t);
        t.lastHitWasOneShot = t.currentHealth >= t.maxHealth && dmg * mult >= t.currentHealth;
        dmg *= mult;
        const pr = getProjectileFromPool();
        // 同一隻分到第二把以上：出手點往兩側錯開，看得出是好幾把
        const side = lap ? (lap % 2 ? 1 : -1) * Math.ceil(lap / 2) * KNIFE_SPREAD : 0, ang = Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x);
        pr.init(p.pos.x - Math.sin(ang) * side, p.pos.y - 6 + Math.cos(ang) * side, t, ROGUE_KNIFE, dmg, knifeOwner, 0, false);
        gameState.projectiles.push(pr);
        if (bl('knifeTrail')) knifeTrailLine(r, p.pos, t.pos);
    }
    Sfx.play('mageBolt');
}
const knifeOwner = { healFromDamage() {}, onHit: (m) => knifeHit(m) };
// 飛刀打中之後：處決、上毒（淬毒）
function knifeHit(m) {
    if (m.isAlive && m.currentHealth < m.maxHealth * ROGUE.execute) {
        if (m.isElite) gameState.run.flags.rogueExecElite = true;
        const x = m.pos.x, y = m.pos.y;
        m.takeDamage(m.currentHealth * 10 + 1);
        spawnFloatText(x, y - 20, '處決', '#FFE57F', 12, 0.8);
    }
    if (!m.isAlive) return;
    if (bl('knifeScar')) addScar(m, blessVal('knifeScar'));
    if (bl('venomRicochet') && m.poisonStacks > 0) ricochet(m, blessVal('venomRicochet'));
    const stacks = bl('venomKnife');
    if (stacks > 0) {
        addPoison(m, stacks);
        spawnParticles(m.pos.x, m.pos.y - 4, POISON_GREEN, POISON_HIT_SPARKS, 50, 0.3, 2);
    }
}

// ---------- 直線飛的刀與袖箭：飛旋、千刃、收鐮甩出的刀，袖箭齊射。貫穿，同一把每隻只打一次 ----------
const FLY_HIT_R = 12;
function updateFlyBlades(dt) {
    const r = rogueState(), claimed = new Map();
    for (let i = r.flyBlades.length - 1; i >= 0; i--) {
        const k = r.flyBlades[i];
        if (k.homing) steerDart(k, dt, claimed);
        if (k.chase) chaseDart(k, dt);
        const step = Math.hypot(k.vx, k.vy) * dt;
        k.x += k.vx * dt; k.y += k.vy * dt;
        k.left -= step;
        if (k.powder && (k.sparkT = (k.sparkT || 0) - dt) <= 0) {
            k.sparkT = SLEEVE_POWDER.sparkEvery;
            const s = Math.hypot(k.vx, k.vy) || 1;
            if (inView(k)) spawnParticles(k.x - k.vx / s * POWDER_FUSE_BACK, k.y - k.vy / s * POWDER_FUSE_BACK, SLEEVE_POWDER.fire, 1, 30, 0.25, 2);
        }
        if (k.left <= 0) { r.flyBlades.splice(i, 1); if (k.back) returnDart(k); continue; }
        let done = false;
        const hr = k.hitR || FLY_HIT_R;
        monsterGrid.forEachTouching(k, hr, m => {
            if (done || !m.isAlive || m.stealthed || k.hit.has(m) || (k.only && m !== k.only)) return;
            const rr = hr + m.radius;
            if (distanceSq(m.pos, k) > rr * rr) return;
            k.hit.add(m);
            k.onHit(m, k);
            if (--k.pierce <= 0) done = true;
        });
        if (done) { r.flyBlades.splice(i, 1); if (k.back) returnDart(k); }
    }
}
// claimed：這一格裡每隻怪已經被幾點傷害的箭追著（每格重算，不用跟著箭的生滅記帳）
function steerDart(k, dt, claimed) {
    let best = null, bd = Infinity, spare = null, sd = Infinity;
    monsterGrid.forEachTouching(k, k.left + FLY_HIT_R, m => {
        if (!m.isAlive || m.stealthed || k.hit.has(m)) return;
        const d = distanceSq(m.pos, k);
        if (d > (k.left + FLY_HIT_R + m.radius) ** 2) return;
        if ((claimed.get(m) || 0) < m.currentHealth) { if (d < bd) { bd = d; best = m; } }
        else if (d < sd) { sd = d; spare = m; }
    });
    best = best || spare;
    if (!best) return;
    claimed.set(best, (claimed.get(best) || 0) + k.dmg * hitMult(best));
    const sp = Math.hypot(k.vx, k.vy), a = Math.atan2(k.vy, k.vx), want = Math.atan2(best.pos.y - k.y, best.pos.x - k.x);
    let diff = want - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const na = a + Math.max(-HOMING_TURN * dt, Math.min(HOMING_TURN * dt, diff));
    k.vx = Math.cos(na) * sp; k.vy = Math.sin(na) * sp;
}
// 從 (x, y) 朝 a 方向甩一把直線飛的刀
function flyBlade(x, y, a, speed, range, dmg, pierce, sprite, onHit, extra) {
    rogueState().flyBlades.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, left: range, dmg, pierce, hit: new Set(), sprite, seed: Math.random() * 6, onHit, ...extra });
}
const plainBladeHit = (m, k) => { m.takeDamage(k.dmg * hitMult(m)); spawnParticles(m.pos.x, m.pos.y, '#ECEFF1', 3, 60, 0.25, 2); };

// ---------- 毒 ----------
const POISON_GREEN = '#76FF03', POISON_BUBBLE = '#CCFF90', POISON_BUBBLE_EDGE = '#1B5E20';
const POISON_GLOW_BASE = 0.35, POISON_GLOW_PER_STACK = 0.07, POISON_GLOW_MAX = 0.75, POISON_GLOW_SIZE = 1.4;  // 大小 × 圖寬
const POISON_BUBBLES = 3, POISON_BUBBLE_RISE = 22, POISON_BUBBLE_SPEED = 0.9;
const POISON_HIT_SPARKS = 3, POISON_DEATH_PUFF = 10;
// 黏毒：腳下一灘黏稠的綠毒液，幾條毒絲從液面黏到怪身上、一伸一縮
function drawSticky(ctx, m) {
    const fy = m.pos.y + (m.imageHeight || 30) * 0.4, w = (m.imageWidth || 30) * 0.42, H = m.imageHeight || 30;
    ctx.fillStyle = STICKY.goo; ctx.strokeStyle = STICKY.gooDark; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(m.pos.x, fy, w, w * 0.32, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (let i = 0; i < STICKY.strands; i++) {
        const o = i - (STICKY.strands - 1) / 2, x = m.pos.x + o * w * 0.55, h = H * (0.32 + 0.08 * Math.sin(worldTime * 5 + i * 2 + m.pos.x));
        for (const [c, lw] of [[STICKY.gooDark, 4], [STICKY.goo, 2]]) {
            ctx.strokeStyle = c; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(x, fy); ctx.quadraticCurveTo(x + o * 4, fy - h * 0.5, x + o * 2, fy - h); ctx.stroke();
        }
    }
}
function poisonCap() { return POISON.maxStacks + classMeta('poisonStacks') + blessVal('poisonDeep'); }
function poisonDps() { return POISON.dps; }
function addPoison(m, stacks) {
    if (!m.isAlive) return;
    const r = rogueState();
    if (!m.poisonStacks) { m.poisonStacks = 0; r.poisoned.push(m); }
    m.poisonStacks = Math.min(poisonCap(), m.poisonStacks + stacks);
    m.poisonTime = POISON.time;
    if (bl('toxicBurst') && m.poisonStacks >= TOXIC_BURST.at && !(m.burstCd > worldTime)) {
        m.burstCd = worldTime + TOXIC_BURST.cd;
        afterDelay(TOXIC_BURST.delay, () => toxicBurst(m));
    }
    introduceOnce('venom', '中毒', `一層層疊上去，最多 ${poisonCap()} 層`, '#AED581', 'venomschool');
}
function tickPoison() {
    const r = rogueState();
    if (!r.poisoned.length) return;
    const per = poisonDps() * POISON.tick, slow = blessVal('stickyVenom');
    const live = [];
    for (const m of r.poisoned) {
        if (!m.isAlive) { if (m.poisonStacks > 0) poisonDeath(m); m.poisonStacks = 0; continue; }
        m.poisonTime -= POISON.tick;
        if (m.poisonTime <= 0) { m.poisonStacks = 0; continue; }
        const dmg = per * m.poisonStacks * hitMult(m);
        m.takeDamage(dmg);
        if (!m.isAlive) { poisonDeath(m); m.poisonStacks = 0; continue; }
        if (slow) m.applySlow(slow, POISON.tick * 2);
        live.push(m);
    }
    r.poisoned = live;
}
// 毒死的怪：傳染（綠色毒液一道道甩到身邊的怪身上）
function poisonDeath(m) {
    const stacks = m.poisonStacks;
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, POISON_GREEN, POISON_DEATH_PUFF, 70, 0.5, 3);
    if (bl('venomPool')) spawnVenomPool(m.pos);
    if (!bl('poisonSpread')) return;
    let left = blessVal('poisonSpread');
    monsterGrid.forEachInRadius(m.pos, SPREAD.radius, o => {
        if (left <= 0 || !o.isAlive || o === m) return;
        left--;
        addPoison(o, stacks);
        if (inView(o.pos)) gameState.visualEffects.push(new VenomArcEffect(m.pos, o.pos));
    });
}
function spawnVenomPool(pos) {
    const pools = rogueState().pools, life = venomPoolTime(), near = pools.find(o => distanceSq(o, pos) < VENOM_POOL.merge * VENOM_POOL.merge);
    if (near) { near.t = Math.max(near.t, life); near.life = Math.max(near.life, near.t); return; }
    pools.push({ x: pos.x, y: pos.y, t: life, life, seed: Math.random() * 10 });
}
// ---------- 劇毒補的卡（規則在 VENOM_WEAK 那一段） ----------
function venomWeakMult(src) {
    if (!bl('venomWeak') || !src || !(src.poisonStacks >= VENOM_WEAK.per) || !src.isAlive) return 1;
    const mult = (1 - blessVal('venomWeak')) ** Math.floor(src.poisonStacks / VENOM_WEAK.per);
    if (inView(src.pos)) gameState.visualEffects.push(new WiltEffect(src));
    return mult;
}
function ricochet(from, left) {
    let best = null, bd = VENOM_RICOCHET.reach ** 2;
    monsterGrid.forEachInRadius(from.pos, VENOM_RICOCHET.reach, o => {
        if (o === from || !o.isAlive || !(o.poisonStacks > 0) || o.stealthed) return;
        const d = distanceSq(o.pos, from.pos);
        if (d < bd) { bd = d; best = o; }
    });
    if (!best) return;
   
    const a = Math.atan2(best.pos.y - from.pos.y, best.pos.x - from.pos.x);
    flyBlade(from.pos.x, from.pos.y - 6, a, VENOM_RICOCHET.speed, Math.sqrt(bd) + 30, 0, 1, 'venomKnife', ricochetHit, { only: best, bounces: left - 1 });
}
function ricochetHit(m, k) {
    m.takeDamage(poisonDps() * m.poisonStacks * VENOM_RICOCHET.sec * hitMult(m));
    spawnParticles(m.pos.x, m.pos.y - 4, POISON_GREEN, POISON_HIT_SPARKS, 60, 0.3, 2);
    if (k.bounces > 0) ricochet(m, k.bounces);
}
function knifeTrailLine(r, a, b) {
    const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.floor(d / KNIFE_TRAIL.gap));
    for (let i = 1; i <= n; i++) r.knifeTrail.push({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n + 10, t: worldTime, lv: 1 });
}
function venomMolt(img) {
    const n = blessVal('venomMolt');
    for (const l of rogueState().lost) {
        if (l.m.tauntBy !== img || !l.m.isAlive) continue;
        addPoison(l.m, n);
        if (inView(l.m.pos)) gameState.visualEffects.push(new VenomArcEffect(img.pos, l.m.pos));
    }
}
function updateVenomExtras(dt, r, p) {
    const fighting = !gameState.betweenWaves && p.isAlive;
    // 毒鏢、毒涎的毒跡：過期就收掉
    while (r.knifeTrail.length && worldTime - r.knifeTrail[0].t > trailLife()) r.knifeTrail.shift();
    if (r.drool.length) r.drool = r.drool.filter(q => q.until > worldTime);
    // 毒步：腳下有自己的毒跡（剛留下的不算，要繞回來踩的那種）
    r.onOwnTrail = false;
    if (bl('venomStride')) for (const q of r.trail) {
        if (worldTime - q.t < TRAIL.relay) continue;
        const rr = trailHalf(q.lv) + VENOM_STRIDE.near;
        if (Math.abs(q.x - p.pos.x) < rr && Math.abs(q.y - p.pos.y - 10) < rr && distanceSq(q, { x: p.pos.x, y: p.pos.y + 10 }) < rr * rr) { r.onOwnTrail = true; break; }
    }
    if (r.onOwnTrail && inView(p.pos) && Math.random() < dt * 14) spawnParticles(p.pos.x + randomInRange(-8, 8), p.pos.y + p.imageHeight * 0.4, POISON_GREEN, 1, 40, 0.35, 2);
    // 毒息：往走的方向噴
    const mv = getMoveVector();
    if (mv && (mv.x || mv.y)) r.breathAng = Math.atan2(mv.y, mv.x);
    else if (!r.breathMoved) r.breathAng = p.facingDirection < 0 ? Math.PI : 0;
    if (mv && (mv.x || mv.y)) r.breathMoved = true;
    if (bl('venomBreath') && fighting && (r.breathT -= dt) <= 0) {
        r.breathT = VENOM_BREATH.every;
        const B = VENOM_BREATH, n = blessVal('venomBreath'), a0 = r.breathAng;
        monsterGrid.forEachInRadius(p.pos, B.range, m => {
            if (!m.isAlive) return;
            let da = Math.atan2(m.pos.y - p.pos.y, m.pos.x - p.pos.x) - a0;
            while (da > Math.PI) da -= Math.PI * 2;
            while (da < -Math.PI) da += Math.PI * 2;
            if (Math.abs(da) <= B.half || distanceSq(m.pos, p.pos) < (m.radius + 16) ** 2) addPoison(m, n);
        });
        gameState.visualEffects.push(new BreathEffect(p, a0));
    }
    // 毒瓶：丟向刺殺目標
    const t = r.targets[0];
    if (bl('venomFlask') && fighting && (r.flaskT -= dt) <= 0 && t && t.isAlive && distanceSq(t.pos, p.pos) <= VENOM_FLASK.reach ** 2) {
        r.flaskT = VENOM_FLASK.every;
        r.flasks.push({ t: 0, x0: p.pos.x, y0: p.pos.y - 14, m: t, x: t.pos.x, y: t.pos.y, n: blessVal('venomFlask') });
    }
    for (let i = r.flasks.length - 1; i >= 0; i--) {
        const f = r.flasks[i];
        f.t += dt;
        if (f.m.isAlive) { f.x = f.m.pos.x; f.y = f.m.pos.y; }
        if (f.t < VENOM_FLASK.flight) continue;
        r.flasks.splice(i, 1);
        monsterGrid.forEachTouching(f, VENOM_FLASK.radius, m => { if (m.isAlive && distanceSq(m.pos, f) <= (VENOM_FLASK.radius + m.radius) ** 2) addPoison(m, f.n); });
        if (inView(f)) gameState.visualEffects.push(new FlaskSplashEffect(f));
    }
    // 毒涎：毒深的怪走一段滴一灘
    if (bl('venomDrool') && fighting) {
        const life = blessVal('venomDrool'), G = VENOM_DROOL.gap;
        for (const m of r.poisoned) {
            if (!m.isAlive || m.poisonStacks < VENOM_DROOL.at) continue;
            if (!m.droolAt) { m.droolAt = { x: m.pos.x, y: m.pos.y }; continue; }
            if (Math.abs(m.pos.x - m.droolAt.x) + Math.abs(m.pos.y - m.droolAt.y) < G) continue;
            m.droolAt.x = m.pos.x; m.droolAt.y = m.pos.y;
            r.drool.push({ x: m.pos.x, y: m.pos.y + (m.imageHeight || 30) * 0.35, until: worldTime + life, life, seed: Math.random() * 6 });
        }
    }
    // 蠱母：中毒的刺殺目標一直把毒傳出去
    if (bl('venomGu') && fighting && t && t.isAlive && t.poisonStacks > 0 && (r.guT -= dt) <= 0) {
        r.guT = VENOM_GU.every;
        monsterGrid.forEachInRadius(t.pos, VENOM_GU.radius, m => {
            if (m === t || !m.isAlive || distanceSq(m.pos, t.pos) > VENOM_GU.radius ** 2) return;
            addPoison(m, VENOM_GU.stacks);
            if (inView(m.pos) && Math.random() < 0.25) gameState.visualEffects.push(new GuWormEffect(t.pos, m.pos));
        });
    }
}
// 毒軟：咬你的那隻嘴邊冒一團軟趴趴往下垂的綠泡，頭上一道往下彎的弧（洩了氣）
class WiltEffect extends TimedEffect {
    constructor(m) { super({ x: m.pos.x, y: m.pos.y - (m.imageHeight || 30) * 0.45 }, 0.5); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (const [c, w] of [[POISON_BUBBLE_EDGE, 4], [POISON_BUBBLE, 2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y + k * 6, 9, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
        ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.2;
        for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(x - 6 + i * 6, y + 4 + k * 10 + i * 2, 2.4, 3.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}
// 毒息：一片往前推開的綠色毒霧（一團團霧球從嘴邊往扇形外緣推出去、變大、淡掉）
class BreathEffect extends TimedEffect {
    constructor(p, a) { super({ x: p.pos.x, y: p.pos.y - 14 }, VENOM_BREATH.time); this.a = a; this.p = p; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, B = VENOM_BREATH, x = this.p.pos.x, y = this.p.pos.y - 14, R = B.range * (0.35 + 0.65 * Math.sqrt(k));
        ctx.save();
        ctx.globalAlpha = 0.35 * (1 - k);
        ctx.fillStyle = '#558B2F';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, this.a - B.half, this.a + B.half); ctx.closePath(); ctx.fill();
        const glow = getGlowSprite(POISON_GREEN);
        for (let i = 0; i < 9; i++) {
            const da = (i % 3 - 1) * B.half * 0.7, d = R * (0.45 + 0.18 * Math.floor(i / 3)), s = 18 + 14 * k + (i % 2) * 6;
            ctx.globalAlpha = 0.7 * (1 - k);
            ctx.drawImage(glow, x + Math.cos(this.a + da) * d - s / 2, y + Math.sin(this.a + da) * d - s / 2, s, s);
        }
        ctx.restore();
    }
}
// 毒瓶碎開：玻璃碎片往外噴、一圈綠毒液濺開、地上一灘
class FlaskSplashEffect extends TimedEffect {
    constructor(f) { super({ x: f.x, y: f.y }, 0.45); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = VENOM_FLASK.radius * (0.4 + 0.6 * Math.sqrt(k));
        ctx.save();
        ctx.globalAlpha = 0.55 * (1 - k); ctx.fillStyle = POOL_FILL;
        ctx.beginPath(); ctx.ellipse(x, y + 6, R, R * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(x, y + 6, R, R * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#B2EBF2'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2 + 0.3, d = 8 + k * 30, sx = x + Math.cos(a) * d, sy = y - 10 + Math.sin(a) * d * 0.6 - Math.sin(k * Math.PI) * 14;
            ctx.beginPath(); ctx.moveTo(sx, sy - 3); ctx.lineTo(sx + 3, sy + 2); ctx.lineTo(sx - 2, sy + 3); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}
// 蠱母：一條綠色的小蠱蟲從目標身上爬出去，一拱一拱爬到旁邊那隻身上
class GuWormEffect extends TimedEffect {
    constructor(a, b) { super({ x: a.x, y: a.y }, 0.5); this.b = { x: b.x, y: b.y }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, b = this.b, hx = x + (b.x - x) * k, hy = y + (b.y - y) * k - 6;
        const a = Math.atan2(b.y - y, b.x - x), base = ctx.getTransform();
        drawImageAt(ctx, base, guWormSpr(), hx, hy + Math.sin(k * 18) * 1.5, a, 1, -10, -5, 20, 10);
        ctx.setTransform(base);
    }
}
// 蠱蟲：一條一節一節的綠色肥蟲（深綠描邊、亮綠的背、兩顆小黑眼、一對小鉗）
const guWormSpr = spriteOnce(20 * 3, 10 * 3, g => {
    g.scale(3, 3); g.translate(10, 5);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 0.9;
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#7CB342' : '#9CCC65'; g.beginPath(); g.ellipse(-6 + i * 3.4, 0, 2.6 + i * 0.2, 2.8, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = '#C5E1A5'; g.beginPath(); g.ellipse(6.4, 0, 3, 3, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#1B1B1B'; g.beginPath(); g.arc(7.4, -1.2, 0.6, 0, Math.PI * 2); g.arc(7.4, 1.2, 0.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#33691E'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(9, -1); g.lineTo(10, -2); g.moveTo(9, 1); g.lineTo(10, 2); g.stroke();
});
// 毒瓶：圓肚玻璃瓶（淡青玻璃、裡面半瓶亮綠毒液、白色反光）、細瓶頸、褐色軟木塞
const flaskSpr = spriteOnce(18 * 3, 22 * 3, g => {
    g.scale(3, 3); g.translate(9, 13);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.fillStyle = 'rgba(178, 235, 242, 0.9)'; g.beginPath(); g.arc(0, 2, 7, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#76FF03'; g.beginPath(); g.arc(0, 2, 6.2, 0.1, Math.PI - 0.1); g.closePath(); g.fill();
    g.fillStyle = 'rgba(178, 235, 242, 0.9)'; g.beginPath(); g.rect(-2.2, -9, 4.4, 5.4); g.fill(); g.stroke();
    g.fillStyle = '#8D6E63'; g.beginPath(); g.rect(-2.6, -12, 5.2, 3.4); g.fill(); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 1; g.beginPath(); g.arc(0, 2, 4.6, Math.PI * 1.1, Math.PI * 1.45); g.stroke();
});
// 毒涎：一小灘不規則的亮綠黏液（深綠描邊、一點反光），同時會有很多灘：畫成貼圖
const droolSpr = spriteOnce(26 * 2, 14 * 2, g => {
    g.scale(2, 2); g.translate(13, 7);
    g.fillStyle = 'rgba(100, 221, 23, 0.75)'; g.strokeStyle = 'rgba(27, 94, 32, 0.9)'; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 0, 11, 5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(-8, 2.5, 3, 2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(204, 255, 144, 0.9)'; g.beginPath(); g.ellipse(-3, -1.5, 3.5, 1.3, 0, 0, Math.PI * 2); g.fill();
});
// 毒彈的飛刀：刀身是淬了毒的亮綠色，滴著毒
SHAPE_SPRITES.venomKnife = {
    len: 22, wid: 8, spin: 4, streak: 12,
    draw(g) {
        SHAPE_SPRITES.knife.draw(g);
        g.fillStyle = '#76FF03'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(-0.8, -2.4); g.lineTo(8, -2.4); g.lineTo(11, 0); g.lineTo(8, 2.4); g.lineTo(-0.8, 2.4); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#CCFF90'; g.beginPath(); g.arc(4, 3.6, 1.2, 0, Math.PI * 2); g.fill();
    },
};
function drawVenomExtras(ctx) {
    const r = rogueState(), p = gameState.player;
    // 毒瓶：拋物線飛過去，邊飛邊轉
    if (r.flasks.length) {
        const base = ctx.getTransform();
        for (const f of r.flasks) {
            const k = Math.min(1, f.t / VENOM_FLASK.flight), x = f.x0 + (f.x - f.x0) * k, y = f.y0 + (f.y - 10 - f.y0) * k - Math.sin(k * Math.PI) * VENOM_FLASK.arc;
            drawImageAt(ctx, base, flaskSpr(), x, y, k * 9, 1, -9, -13, 18, 22);
        }
        ctx.setTransform(base);
    }
    // 蠱母：目標腳下一圈綠色的蠱蟲繞著爬
    const t = r.targets[0];
    if (bl('venomGu') && t && t.isAlive && t.poisonStacks > 0 && inView(t.pos)) {
        const base = ctx.getTransform(), R = Math.max(18, t.imageWidth * 0.5);
        for (let i = 0; i < VENOM_GU.worms; i++) {
            const a = worldTime * 1.6 + i * Math.PI * 2 / VENOM_GU.worms;
            drawImageAt(ctx, base, guWormSpr(), t.pos.x + Math.cos(a) * R, t.pos.y + Math.sin(a) * R * 0.5 + 6, a + Math.PI / 2, 1, -10, -5, 20, 10);
        }
        ctx.setTransform(base);
    }
    // 毒蛻：殘影身上一層剝落的綠色毒皮
    if (bl('venomMolt') && p) for (const a of r.afterimages) {
        if (!inView(a.pos)) continue;
        ctx.save();
        ctx.globalAlpha = 0.8 * Math.min(1, a.life / AFTERIMAGE_FADE);
        ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.ellipse(a.pos.x, a.pos.y, p.imageWidth * 0.42, p.imageHeight * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1;
        for (let i = 0; i < 4; i++) { const ph = (worldTime * 1.2 + i / 4) % 1; ctx.beginPath(); ctx.ellipse(a.pos.x - 10 + i * 7, a.pos.y + ph * 18, 2, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}
function drawVenomGround(ctx) {
    const r = rogueState();
    if (r.knifeTrail.length) drawTrailPts(ctx, r.knifeTrail);
    for (const q of r.drool) {
        if (!inView(q)) continue;
        ctx.globalAlpha = Math.min(1, (q.until - worldTime) / 0.4);
        ctx.drawImage(droolSpr(), q.x - 13, q.y - 7, 26, 14);
    }
    ctx.globalAlpha = 1;
}
// 毒爆：疊到門檻的那隻鼓起來炸開
function toxicBurst(m) {
    if (!m.isAlive) return;
    const R = TOXIC_BURST.radius, dmg = poisonDps() * m.poisonStacks * toxicBurstMult(), c = { x: m.pos.x, y: m.pos.y };
    // 先鼓起來 TOXIC_FX.swell 秒，炸開的圈推到碰到身體才挨（ToxicBurstEffect 同一條曲線）
    monsterGrid.forEachTouching(c, R, o => {
        if (!o.isAlive) return;
        afterDelay(TOXIC_FX.time * TOXIC_FX.swell + ringReach(c, o, R, TOXIC_FX.time * (1 - TOXIC_FX.swell), TOXIC_FX.ease), () => { if (o.isAlive) o.takeDamage(dmg * hitMult(o)); });
    });
    if (inView(c)) gameState.visualEffects.push(new ToxicBurstEffect(c, R));
}

// 毒跡：每走 gap 留一點；站在上面的怪每 tick 疊「那一段的層數」層（同一 tick 一隻只算碰到最深的那段）
function trailLife() { return TRAIL.life; }
function updateTrail(p) {
    const r = rogueState(), life = trailLife();
    while (r.trail.length && worldTime - r.trail[0].t > life) r.trail.shift();
    if (!r.lastPos) r.lastPos = { x: p.pos.x, y: p.pos.y };
    r.trailDist += Math.hypot(p.pos.x - r.lastPos.x, p.pos.y - r.lastPos.y);
    r.lastPos.x = p.pos.x; r.lastPos.y = p.pos.y;
    while (r.shadeTrail.length && worldTime - r.shadeTrail[0].t > life) r.shadeTrail.shift();
    if (r.trailDist >= TRAIL.gap) {
        r.trailDist = 0;
        layTrail(r, r.trail, p.pos.x, p.pos.y);
        if (bl('cage') && r.cageCd <= 0) tryCage();
    }
    if (bl('venomShade')) walkShade(r, p);
    else r.shadeAt = null;
}
// 留一點毒跡（主角或毒影）：繞回毒跡上（自己的、毒影的都算；夠舊的才算，剛走過的不算），比碰到的那段深一層
function layTrail(r, list, x, y) {
    const pt = { x, y: y + 10, t: worldTime, lv: 1 }, W = TRAIL.width;
    for (const T of [r.trail, r.shadeTrail]) for (const q of T) if (worldTime - q.t >= TRAIL.relay && distanceSq(q, pt) < W * W) pt.lv = Math.max(pt.lv, Math.min(TRAIL.maxLv, q.lv + 1));
    list.push(pt);
    if (pt.lv > 1) introduceOnce('trailDeep', '毒跡變深', `繞回自己的毒跡上，那段變深一層，毒疊得更快（最多 ${TRAIL.maxLv} 層）`, '#AED581', 'venomTrail');
    if (bl('venomSpring') && pt.lv === TRAIL.maxLv && r.springCd <= 0) { r.springCd = VENOM_SPRING.cd; venomSpring(pt); }
}
// 毒影：記著主角每一格的位置，影子站在 delay 秒前的那一點；每走 gap 留一點毒跡
function walkShade(r, p) {
    const H = r.shadeHist, since = worldTime - SHADE.delay;
    H.push({ x: p.pos.x, y: p.pos.y, t: worldTime });
    while (H.length > 1 && H[1].t <= since) H.shift();
    if (H[0].t > since) return;
    const at = H[0];
    if (!r.shadeAt) { r.shadeAt = { x: at.x, y: at.y }; return; }
    const dx = at.x - r.shadeAt.x;
    if (Math.abs(dx) > 0.5) r.shadeFace = dx < 0 ? -1 : 1;
    r.shadeDist += Math.hypot(dx, at.y - r.shadeAt.y);
    r.shadeAt.x = at.x; r.shadeAt.y = at.y;
    if (r.shadeDist < TRAIL.gap) return;
    r.shadeDist = 0;
    layTrail(r, r.shadeTrail, at.x, at.y);
    introduceOnce('venomShade', '毒影', '毒影走你走過的路，踩在你的毒跡上，留下的那段天生深一層', '#AED581', 'venomShade');
}
// 毒跡疊毒跟毒傷同一個節拍（tickPoison 前呼叫，trailTick 是這一拍的編號），一隻怪一拍只疊一層
const trailHits = new Map();
function trailPoisonTick() {
    const r = rogueState();
    if (!r.trail.length && !r.shadeTrail.length && !r.pools.length && !r.knifeTrail.length && !r.drool.length) return;
    trailHits.clear();
    for (const q of r.drool) {
        const R = VENOM_DROOL.r;
        monsterGrid.forEachTouching(q, R, m => { if (m.isAlive && !trailHits.get(m) && distanceSq(m.pos, q) <= (R + m.radius) ** 2) trailHits.set(m, 1); });
    }
    for (const o of r.pools) {
        const R = poolRadius(o), edge = poolEdge(o);
        monsterGrid.forEachTouching(o, R, m => { if (m.isAlive && !trailHits.get(m) && touchesBlob(o, R, edge, m)) trailHits.set(m, 1); });
    }
    for (const T of [r.trail, r.shadeTrail, r.knifeTrail]) for (let i = 0; i < T.length; i += 2) {
        const pt = T[i], half = trailHalf(pt.lv);
        monsterGrid.forEachTouching(pt, half, m => {
            if (!m.isAlive) return;
            const rr = half + m.radius;
            if (distanceSq(m.pos, pt) > rr * rr) return;
            if ((trailHits.get(m) || 0) < pt.lv) trailHits.set(m, pt.lv);
        });
    }
    for (const [m, lv] of trailHits) {
        m.onTrailUntil = worldTime + POISON.tick * 1.6;
        addPoison(m, lv);
    }
    trailHits.clear();
}
// 畫地為牢：剛放下的點碰到夠舊的一點、中間圈起來的面積夠大 → 圈裡的怪毒滿、定住，用掉這一圈
function tryCage() {
    const r = rogueState(), T = r.trail, last = T[T.length - 1], C = CAGE;
    for (let i = 0; i < T.length - C.minPoints; i++) {
        if (distanceSq(T[i], last) > C.close * C.close) continue;
        const poly = T.slice(i).map(q => ({ x: q.x, y: q.y }));
        let area = 0;
        for (let j = 0; j < poly.length; j++) { const a = poly[j], b = poly[(j + 1) % poly.length]; area += a.x * b.y - b.x * a.y; }
        if (Math.abs(area) / 2 < C.minArea) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const q of poly) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, R = Math.hypot(maxX - minX, maxY - minY) / 2;
        let caught = 0;
        monsterGrid.forEachTouching({ x: cx, y: cy }, R, m => {
            if (!m.isAlive || !touchesPoly(m, poly)) return;
            caught++;
            addPoison(m, poisonCap());
            m.applySlow(1, C.root);
        });
        gameState.visualEffects.push(new CageEffect(poly));
        if (caught) spawnFloatText(cx, cy - 20, '畫地為牢', POISON_BUBBLE, 16, 1.2, 'cage');
        Sfx.play('nova');
        addShake(4);
        r.trail.splice(0, T.length - 1);
        r.cageCd = C.cd;
        return;
    }
}
// 圈起來的那一塊碰到牠的身體：中心在圈裡，或離圈的邊（毒跡）不到牠的半徑
function touchesPoly(m, poly) {
    if (insidePoly(m.pos, poly)) return true;
    const rr = m.radius * m.radius;
    for (let i = 0; i < poly.length; i++) if (segmentDistSq(m.pos, poly[i], poly[(i + 1) % poly.length]) <= rr) return true;
    return false;
}
function insidePoly(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

// ---------- 傳說「蛇窟」：毒跡裡鑽出毒蛇，咬站在毒跡上的怪，每口打出牠身上毒層幾秒份的毒傷 ----------
// 挑哪一隻：毒跡上、這陣子沒被咬過的怪隨便一隻（中毒名單裡找，毒跡上的怪一定在裡面）；都剛被咬過就照樣咬（單挑首領每秒照卡上的條數）；毒跡上沒怪就不鑽
function snakeStrike(r) {
    const on = r.poisoned.filter(m => m.isAlive && onTrail(m));
    if (!on.length) return;
    const fresh = on.filter(m => !(m.snakeAt > worldTime)), pool = fresh.length ? fresh : on;
    const m = pool[Math.floor(Math.random() * pool.length)];
    m.snakeAt = worldTime + SNAKE.again;
    if (inView(m.pos)) r.snakes.push(new SnakeBiteEffect(m));
    afterDelay(SNAKE.time * SNAKE.biteAt, () => snakeBite(m));
    introduceOnce('snakeNest', '蛇窟', '毒跡裡鑽出毒蛇咬怪，怪身上的毒越多咬得越痛', '#AED581', 'snakeNest');
}
function snakeBite(m) {
    if (!m.isAlive || !(m.poisonStacks > 0)) return;
    m.takeDamage(m.poisonStacks * poisonDps() * SNAKE.poison * hitMult(m));
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 6, POISON_GREEN, 5, 60, 0.35, 2.5);
}
// 毒蛇：從怪腳邊的地洞鑽出來（先往上直起身）、彎身撲向怪咬住、再縮回洞裡。
// 身體是一條由粗到細的彎曲長條（深色描邊、深青灰色、淺黃腹線、背上一排毒綠斑紋），頭是三角形、張嘴露出兩根白毒牙、黃眼豎瞳。
// 身體用深色不用綠：毒跡、中毒的怪全是亮綠，綠蛇在上面看不見
// 分段（占 time 的幾成）：rise 前直起身、biteAt 前撲過去（嘴張開）、hold 前咬住（嘴閉上、抖一下）、之後縮回洞
// holeArc：洞開在正下方往左右偏 holeArc～2×holeArc 弧度；lean：咬的位置從怪中心往洞那側偏幾成；headUp：咬在怪身高的幾成高；shakeHz：咬住時抖的快慢；archLean、archOut、archUp：身體拱起的點從洞口往頭偏幾成、往外側、往上拱幾格
const SNAKE_FX = { rise: 0.25, hold: 0.55, up: 34, gap: 16, seg: 14, w0: 10, w1: 6, head: 11, jaw: 0.6, fang: 3.5, eye: 2.4, spot: 2, holeW: 12, holeH: 4.5, shake: 1.8,
    holeArc: 0.6, lean: 0.25, headUp: 0.15, shakeHz: 90, archLean: 0.15, archOut: 12, archUp: 8 };
const SNAKE_BODY = '#37474F', SNAKE_DARK = '#1C262B', SNAKE_BELLY = '#F0F4C3', SNAKE_SPOT = '#C6FF00', SNAKE_EYE = '#FFEB3B', SNAKE_HOLE = '#10180A', SNAKE_RIM = '#33691E';
class SnakeBiteEffect extends TimedEffect {
    constructor(m) {
        // 洞開在怪的下半邊（地上），左右隨機一側
        const side = Math.random() < 0.5 ? -1 : 1, a = Math.PI / 2 + side * SNAKE_FX.holeArc * (1 + Math.random()), d = m.radius + SNAKE_FX.gap;
        super({ x: m.pos.x + Math.cos(a) * d, y: m.pos.y + Math.sin(a) * d }, SNAKE.time);
        this.m = m; this.side = side;
    }
    draw(ctx) {
        const F = SNAKE_FX, k = 1 - this.life / this.duration, b = this.pos, m = this.m;
        const up = { x: b.x, y: b.y - F.up };
        const to = { x: m.pos.x - (m.pos.x - b.x) * F.lean, y: m.pos.y - (m.imageHeight || 30) * F.headUp };
        const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        let h, open = 0, grow = 1;
        if (k < F.rise) { const t = k / F.rise; h = lerp(b, up, 1 - (1 - t) * (1 - t)); grow = t; }
        else if (k < SNAKE.biteAt) { const t = (k - F.rise) / (SNAKE.biteAt - F.rise); h = lerp(up, to, t * t); open = t; }
        else if (k < F.hold) { h = { x: to.x + Math.sin(k * F.shakeHz) * F.shake, y: to.y }; }
        else { const t = (k - F.hold) / (1 - F.hold); h = lerp(to, b, t * t); grow = 1 - t; }
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // 地洞：一圈深色的洞、外圈毒綠的土
        ctx.globalAlpha = Math.min(1, (1 - k) * 4);
        ctx.fillStyle = SNAKE_RIM; ctx.beginPath(); ctx.ellipse(b.x, b.y, F.holeW + 3, F.holeH + 2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = SNAKE_HOLE; ctx.beginPath(); ctx.ellipse(b.x, b.y, F.holeW, F.holeH, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        if (grow > 0.02) {
            // 身體：從洞口彎上去接到頭，控制點往外側拱
            const c = { x: b.x + (h.x - b.x) * F.archLean - this.side * F.archOut, y: Math.min(b.y, h.y) - F.archUp };
            const pts = [];
            for (let i = 0; i <= F.seg; i++) {
                const t = i / F.seg, u = 1 - t;
                pts.push({ x: u * u * b.x + 2 * u * t * c.x + t * t * h.x, y: u * u * b.y + 2 * u * t * c.y + t * t * h.y, w: F.w0 + (F.w1 - F.w0) * t });
            }
            for (const [col, add] of [[SHAPE_OUTLINE, 3], [SNAKE_BODY, 0]]) {
                ctx.strokeStyle = col;
                for (let i = 0; i < F.seg; i++) { ctx.lineWidth = pts[i].w + add; ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[i + 1].x, pts[i + 1].y); ctx.stroke(); }
            }
            // 腹線（靠洞那側一道淺色）與背上的暗斑
            ctx.strokeStyle = SNAKE_BELLY; ctx.lineWidth = 1.4;
            ctx.beginPath();
            for (let i = 1; i < F.seg; i++) { const p = pts[i], o = p.w * 0.28 * this.side; i > 1 ? ctx.lineTo(p.x + o, p.y + o * 0.3) : ctx.moveTo(p.x + o, p.y + o * 0.3); }
            ctx.stroke();
            ctx.fillStyle = SNAKE_SPOT;
            for (let i = 2; i < F.seg; i += 2) { const p = pts[i]; ctx.beginPath(); ctx.arc(p.x - this.side * p.w * 0.15, p.y, F.spot, 0, Math.PI * 2); ctx.fill(); }
            // 頭：朝身體最後一段的方向，張嘴時上下顎分開
            const q = pts[F.seg - 1], a = Math.atan2(h.y - q.y, h.x - q.x), L = F.head, jaw = open * F.jaw;
            ctx.translate(h.x, h.y); ctx.rotate(a);
            for (const s of [-1, 1]) {
                ctx.save(); ctx.rotate(s * jaw / 2);
                ctx.beginPath(); ctx.moveTo(-L * 0.5, 0); ctx.quadraticCurveTo(-L * 0.3, s * L * 0.75, L * 0.35, s * L * 0.5); ctx.lineTo(L, s * L * 0.08); ctx.lineTo(-L * 0.5, 0); ctx.closePath();
                ctx.fillStyle = s < 0 ? SNAKE_BODY : SNAKE_DARK; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6; ctx.stroke();
                if (jaw > 0.05) {
                    // 毒牙：顎尖往內一根白色小尖牙
                    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.moveTo(L * 0.8, s * L * 0.12); ctx.lineTo(L * 0.62, -s * F.fang * 0.2); ctx.lineTo(L * 0.6, s * L * 0.2); ctx.closePath(); ctx.fill();
                }
                ctx.restore();
            }
            // 眼：上顎靠後一顆黃眼、黑色豎瞳
            ctx.rotate(-jaw / 2);
            ctx.fillStyle = SNAKE_EYE; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(0, -L * 0.32, F.eye, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = SHAPE_OUTLINE; ctx.fillRect(-0.35, -L * 0.32 - F.eye * 0.8, 0.7, F.eye * 1.6);
        }
        ctx.restore();
    }
}

// ---------- 刀舞：身邊一圈刀光旋風，身邊的怪越多轉得越大；一直割同一隻，刀痕越疊越深 ----------
function bladeDamage() { return BLADE.damage; }
function scarCap() { return BLADE.scarCap + classMeta('scarStacks'); }
function scarPer() { return BLADE.scarPer; }
function bladeRadius(n) { return (BLADE.r0 + BLADE.grow * Math.sqrt(n)) * (1 + blessVal('bladeReach')); }
function bladeStorm() { return bl('bladeTempest') && rogueState().bladeN >= BLADE_STORM.at; }
// 旋風的轉速：基本 spin、身邊每多一隻快 spinPer（看得出「被圍越多轉越兇」）；圈長大、縮小時跟過去而不是一格跳到
const BLADE_SPIN = { base: 6, per: 0.5, ease: 6 };
// 每一下最多畫幾道刀光（一圈幾十隻怪每隻都畫會蓋滿畫面）
const BLADE_CUT_FX = 6;
function updateBlade(dt, p) {
    const r = rogueState();
    if (!schoolLearned('bladedance')) { r.bladeR = 0; r.echoes.length = 0; return; }
    updateLoose(dt, p, r);
    const h = whirlHost(p);
    let n = 0;
    const S = BLADE.sense;
    monsterGrid.forEachInRadius(h.pos, S, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, h.pos) <= S * S) n++; });
    r.bladeN = n;
    r.bladeR += (bladeRadius(n) - r.bladeR) * Math.min(1, dt * BLADE_SPIN.ease);
    const fast = 1 + comboBonus(r);
    r.bladeSpin += dt * (BLADE_SPIN.base + BLADE_SPIN.per * n) * fast;
    updateBladeExtras(dt, p, r);
    if (bl('wheelBlades')) r.wheelSpin += dt * WHEEL.spin;
    if (bl('bladeScreen')) {
        r.screenT -= dt;
        if (r.screenT <= 0) { r.screenT = 1; r.screenLeft = blessVal('bladeScreen'); }
    }
    for (let i = r.cuts.length - 1; i >= 0; i--) { r.cuts[i].life -= dt; if (r.cuts[i].life <= 0) r.cuts.splice(i, 1); }
    if (bl('bladeEcho') && !r.loose) dropBladeEcho(p, r);
    for (const o of r.echoes) { o.t -= dt; o.spin += dt * BLADE_SPIN.base; driftEcho(o, dt); }
    if (r.echoes.length) r.echoes = r.echoes.filter(o => o.t > 0);
    r.bladeT -= dt;
    if (r.bladeT <= 0) { r.bladeT = BLADE.tick / fast; bladeCut(h, r); echoCut(r); if (bl('wheelBlades')) wheelCut(p, r); }
    if (bl('bladeFling')) { r.flingT -= dt; if (r.flingT <= 0) { r.flingT = BLADE_FLING.every; bladeFling(h, r); } }
    if (bl('stormEye')) { r.eyeT -= dt; if (r.eyeT <= 0) { r.eyeT = STORM_EYE.every; stormEye(h, r); } }
    if (bl('bladeDrop') && r.bladeR > 0) { r.dropT -= dt; if (r.dropT <= 0) { r.dropT = BLADE_DROP.every; bladeDrop(p); } }
}
function bladeCut(p, r) {
    const R = r.bladeR, base = bladeDamage() * (bladeStorm() ? BLADE_STORM.mult : 1), cap = scarCap(), per = scarPer();
    let hits = 0;
    monsterGrid.forEachTouching(p.pos, R, m => {
        if (!m.isAlive || m.stealthed) return;
        const rr = R + m.radius;
        if (distanceSq(m.pos, p.pos) > rr * rr) return;
        hits++;
        const fresh = !(m.whirlSeen > worldTime - BLADE_BREACH.gap);
        m.whirlSeen = worldTime;
        const extra = fresh && bl('bladeBreach') ? blessVal('bladeBreach') : 0;
        m.takeDamage(base * (1 + extra) * (1 + per * (m.scar || 0)) * hitMult(m));
        if (extra && inView(m.pos)) gameState.visualEffects.push(new BreachEffect(m, extra));
        if (hits <= BLADE_CUT_FX && inView(m.pos)) r.cuts.push({ m, a: Math.random() * Math.PI, life: BLADE_CUT_LIFE });
        if (!m.isAlive) { bladeKill(); whirlKilled(m, p, r, cap); return; }
        if (bl('venomWhirl')) addPoison(m, 1);
        if (!m.scarListed) { m.scarListed = true; m.scar = 0; r.scarred.push(m); }
        m.scarFade = BLADE.fade;
        if (m.scar < cap) m.scar++;
        else if (bl('thousandBlades') && !(m.thousandT > worldTime)) { m.thousandT = worldTime + THOUSAND.again; thousandBlades(m); }
    });
    if (hits) { r.comboIdle = 0; }
    if (hits && bl('bladeWave')) {
        r.waveCuts = (r.waveCuts || 0) + hits;
        const n = Math.floor(r.waveCuts / BLADE_WAVE.every);
        if (n) { r.waveCuts -= n * BLADE_WAVE.every; bladeWave(p, n); }
    }
    if (hits) introduceOnce('scar', '刀痕', `旋風一直割同一隻，刀痕一層層疊上去，每層多一截傷害（最多 ${cap} 層）`, '#E0E0E0', 'bladedance');
    if (hits >= ROGUE_ACHV.whirl) gameState.run.flags.rogueWhirl = true;
}
const BLADE_CUT_LIFE = 0.22;
// 刀氣：往走的方向劈；站著不動就劈向最近的怪
function bladeWave(p, n) {
    const mv = getMoveVector();
    let a;
    if (Math.hypot(mv.x, mv.y) > 0.1) a = Math.atan2(mv.y, mv.x);
    else { const m = monsterGrid.nearest(p.pos, BLADE_WAVE.range); a = m ? Math.atan2(m.pos.y - p.pos.y, m.pos.x - p.pos.x) : Math.random() * Math.PI * 2; }
    const dmg = bladeDamage() * blessVal('bladeWave');
    for (let i = 0; i < n; i++) flyBlade(p.pos.x, p.pos.y - 6, a + (i - (n - 1) / 2) * BLADE_WAVE.fan, BLADE_WAVE.speed, BLADE_WAVE.range, dmg, Infinity, 'bladeWave', plainBladeHit, { hitR: BLADE_WAVE.hitR });
    introduceOnce('bladeWave', '刀氣', `旋風每割 ${BLADE_WAVE.every} 刀，往你走的方向劈出一道刀氣`, SCHOOLS.bladedance.color, 'bladeWave');
}
// 餘刃：離上一圈殘影夠遠才留新的一圈（站著不動不留）
function dropBladeEcho(p, r) {
    if (r.bladeR <= 0) return;
    const gap = r.bladeR * BLADE_ECHO.gap;
    if (r.echoAt && distanceSq(r.echoAt, p.pos) < gap * gap) return;
    r.echoAt = { x: p.pos.x, y: p.pos.y };
    const life = bladeEchoTime();
    r.echoes.push({ x: p.pos.x, y: p.pos.y, R: r.bladeR, t: life, life, spin: r.bladeSpin });
}
function driftEcho(o, dt) {
    const E = BLADE_ECHO;
    if (!o.m || !o.m.isAlive || o.m.stealthed) o.m = monsterGrid.nearest(o, E.seek);
    if (!o.m || o.m.stealthed) return;
    const dx = o.m.pos.x - o.x, dy = o.m.pos.y - o.y, d = Math.hypot(dx, dy);
    if (d <= o.R * E.stop) return;
    const step = Math.min(d - o.R * E.stop, E.drift * dt);
    o.x += dx / d * step; o.y += dy / d * step;
}
function echoCut(r) {
    if (!r.echoes.length) return;
    const dmg = bladeDamage() * BLADE_ECHO.share, per = scarPer();
    for (const o of r.echoes) monsterGrid.forEachTouching(o, o.R, m => {
        if (!m.isAlive || m.stealthed) return;
        const rr = o.R + m.radius;
        if (distanceSq(m.pos, o) > rr * rr) return;
        m.takeDamage(dmg * (1 + per * (m.scar || 0)) * hitMult(m));
        if (inView(m.pos) && Math.random() < 0.3) r.cuts.push({ m, a: Math.random() * Math.PI, life: BLADE_CUT_LIFE });
    });
}
// ---------- 刀舞補的卡（規則在 BLADE_COMBO 那一段） ----------
// 旋風現在在哪：平常在你身上；脫手時在飛出去的那個位置
const looseHost = { pos: { x: 0, y: 0 } };
function whirlHost(p) {
    const L = rogueState().loose;
    if (!L) return p;
    looseHost.pos.x = L.x; looseHost.pos.y = L.y; looseHost.imageHeight = p.imageHeight; looseHost.imageWidth = p.imageWidth; looseHost.radius = p.radius;
    return looseHost;
}
function comboBonus(r) { return bl('bladeCombo') ? Math.min(blessVal('bladeCombo'), r.comboT * BLADE_COMBO.rate) : 0; }
function addScar(m, n) {
    const r = rogueState();
    if (!m.isAlive) return;
    if (!m.scarListed) { m.scarListed = true; m.scar = 0; r.scarred.push(m); }
    m.scarFade = BLADE.fade;
    m.scar = Math.min(scarCap(), m.scar + n);
}
// 旋風割倒一隻：拾刃掉刀、承痕把刀痕傳下去
function whirlKilled(m, p, r, cap) {
    if (bl('bladePickup') && m.scar >= cap) r.blades.push({ x: m.pos.x, y: m.pos.y, t: worldTime, a: Math.random() * 0.6 - 0.3 });
    if (bl('scarInherit') && m.scar > 0) {
        const h = whirlHost(p), R = r.bladeR;
        let best = null;
        monsterGrid.forEachTouching(h.pos, R, o => {
            if (o === m || !o.isAlive || o.stealthed || distanceSq(o.pos, h.pos) > (R + o.radius) ** 2) return;
            if (!best || (o.scar || 0) < (best.scar || 0)) best = o;
        });
        if (best)
        if (best) { addScar(best, m.scar); if (inView(best.pos)) r.inherits.push({ x: m.pos.x, y: m.pos.y, m: best, t: 0 }); }
    }
}
function updateBladeExtras(dt, p, r) {
    const fighting = !gameState.betweenWaves && p.isAlive;
    // 連舞：一直割到怪就累積，斷了 idle 秒歸零
    r.comboIdle += dt;
    if (r.comboIdle > BLADE_COMBO.idle) r.comboT = 0;
    else r.comboT += dt;
    const mv = getMoveVector(), moving = Math.hypot(mv.x, mv.y) > 0.1;
    // 穿梭：走動中擦身而過的怪
    if (bl('bladeWeave') && fighting && moving) {
        const dmg = bladeDamage() * weavePer(), R = p.radius + BLADE_WEAVE.reach, per = scarPer();
        monsterGrid.forEachTouching(p.pos, R, m => {
            if (!m.isAlive || m.stealthed || m.weaveCd > worldTime || distanceSq(m.pos, p.pos) > (R + m.radius) ** 2) return;
            m.weaveCd = worldTime + BLADE_WEAVE.cd;
            m.takeDamage(dmg * (1 + per * (m.scar || 0)) * hitMult(m));
            if (inView(m.pos)) addWorldFx({ kind: 'slash', x: m.pos.x, y: m.pos.y - 6, a: Math.atan2(mv.y, mv.x), arc: Math.PI * 0.5, r: 18, width: 5, life: 0.22, color: '#ECEFF1' });
        });
    }
    // 頓刀：走著走著停下來
    if (r.haltCd > 0) r.haltCd -= dt;
    if (bl('bladeHalt') && fighting && r.wasMoving && !moving && r.haltCd <= 0 && r.bladeR > 0 && !r.loose) {
        r.haltCd = BLADE_HALT.cd;
        const n = blessVal('bladeHalt'), R = r.bladeR;
        monsterGrid.forEachTouching(p.pos, R, m => { if (m.isAlive && !m.stealthed && distanceSq(m.pos, p.pos) <= (R + m.radius) ** 2) addScar(m, n); });
        r.halts.push({ x: p.pos.x, y: p.pos.y, R, t: 0 });
    }
    r.wasMoving = moving;
    for (const o of r.halts) o.t += dt;
    if (r.halts.length) r.halts = r.halts.filter(o => o.t < BLADE_HALT.time);
    // 嵌刃：刀痕疊滿的怪割碰到牠的怪
    if (bl('bladeShard') && fighting && (r.shardT -= dt) <= 0) {
        r.shardT = BLADE_SHARD.every;
        const cap = scarCap(), dmg = bladeDamage() * shardPer();
        for (const s of r.scarred) {
            if (!s.isAlive || s.scar < cap) continue;
            const R = s.radius + BLADE_SHARD.touch;
            monsterGrid.forEachTouching(s.pos, R, o => {
                if (o === s || !o.isAlive || distanceSq(o.pos, s.pos) > (R + o.radius) ** 2) return;
                o.takeDamage(dmg * hitMult(o));
                if (inView(o.pos) && Math.random() < 0.3) spawnParticles(o.pos.x, o.pos.y - 6, '#ECEFF1', 2, 60, 0.2, 2);
            });
        }
    }
    // 拾刃：走過去撿
    if (r.blades.length) {
        const RR = BLADE_PICKUP.reach * BLADE_PICKUP.reach;
        for (let i = r.blades.length - 1; i >= 0; i--) {
            const b = r.blades[i];
            if (worldTime - b.t > BLADE_PICKUP.life) { r.blades.splice(i, 1); continue; }
            if (!fighting || distanceSq(b, { x: p.pos.x, y: p.pos.y + 10 }) > RR) continue;
            r.blades.splice(i, 1);
            const h = whirlHost(p);
            for (let k = 0; k < blessVal('bladePickup'); k++) bladeCut(h, r);
            spawnParticles(b.x, b.y, '#ECEFF1', 8, 90, 0.3, 2);
            Sfx.play('hit');
        }
    }
    for (const o of r.inherits) o.t += dt;
    if (r.inherits.length) r.inherits = r.inherits.filter(o => o.t < SCAR_INHERIT.time && o.m.isAlive);
}
// 脫手：飛出去、黏著轉、飛回來（out → spin → back），旋風的中心跟著走
function updateLoose(dt, p, r) {
    const B = BLADE_LOOSE;
    if (!r.loose) {
        if (!bl('bladeLoose') || gameState.betweenWaves || (r.looseT -= dt) > 0) return;
        let best = null;
        for (const m of r.scarred) if (m.isAlive && !m.stealthed && m.scar > 0 && distanceSq(m.pos, p.pos) <= B.reach * B.reach && (!best || m.scar > best.scar)) best = m;
        if (!best) { r.looseT = B.retry; return; }
        r.looseT = B.every;
        r.loose = { m: best, t: 0, x: p.pos.x, y: p.pos.y, fx: p.pos.x, fy: p.pos.y };
        return;
    }
    const L = r.loose;
    L.t += dt;
    if (L.m.isAlive) { L.tx = L.m.pos.x; L.ty = L.m.pos.y; }
    else if (L.tx === undefined) { L.tx = L.x; L.ty = L.y; }
    if (L.t < B.fly) { const k = L.t / B.fly; L.x = L.fx + (L.tx - L.fx) * k; L.y = L.fy + (L.ty - L.fy) * k; }
    else if (L.t < B.fly + B.spin && L.m.isAlive) { L.x = L.tx; L.y = L.ty; L.bx = L.x; L.by = L.y; }
    else {
        if (L.backAt === undefined) { L.backAt = L.t; L.bx = L.x; L.by = L.y; }
        const k = Math.min(1, (L.t - L.backAt) / B.fly);
        L.x = L.bx + (p.pos.x - L.bx) * k; L.y = L.by + (p.pos.y - L.by) * k;
        if (k >= 1) r.loose = null;
    }
}
// 破陣：怪剛進旋風那一下，身上一個銀白的 X（多割幾刀就多幾道）
class BreachEffect extends TimedEffect {
    constructor(m, n) { super({ x: m.pos.x, y: m.pos.y - (m.imageHeight || 30) * 0.15 }, 0.3); this.n = Math.min(n, 4); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, L = 10 + k * 6;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineCap = 'round';
        for (let i = 0; i < this.n + 1; i++) {
            const a = Math.PI / 4 + i * Math.PI / (this.n + 1);
            for (const [c, w] of [[SHAPE_OUTLINE, 5], ['#FFFFFF', 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * L, y - Math.sin(a) * L); ctx.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 拾刃：插在地上的一把彎刀（刀尖朝下，刀柄纏布），一閃一閃提醒去撿
const groundBladeSpr = spriteOnce(20 * 3, 30 * 3, g => {
    g.scale(3, 3); g.translate(10, 4);
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.fillStyle = '#ECEFF1'; g.beginPath(); g.moveTo(-3, 8); g.quadraticCurveTo(-4, 18, 0, 25); g.quadraticCurveTo(3, 18, 3, 8); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-1.4, 10); g.quadraticCurveTo(-2, 17, 0, 22); g.stroke();
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.2;
    g.fillStyle = '#FFCA28'; g.beginPath(); g.rect(-5, 6, 10, 2.4); g.fill(); g.stroke();
    g.fillStyle = '#4E342E'; g.beginPath(); g.rect(-1.6, -1, 3.2, 7); g.fill(); g.stroke();
    g.strokeStyle = '#A1887F'; g.lineWidth = 0.7; for (const y of [0.5, 2.5, 4.5]) { g.beginPath(); g.moveTo(-1.6, y); g.lineTo(1.6, y + 1); g.stroke(); }
});
// 嵌刃：刀痕疊滿的怪身上斜插三片小刀片
const shardSpr = spriteOnce(24 * 3, 16 * 3, g => {
    g.scale(3, 3); g.translate(12, 8);
    for (const [x, a] of [[-6, -0.5], [0, 0.1], [6, 0.6]]) {
        g.save(); g.translate(x, 0); g.rotate(a);
        g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(-1.6, 3); g.lineTo(0, -6); g.lineTo(1.6, 3); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#5D4037'; g.beginPath(); g.rect(-1.8, 3, 3.6, 2.2); g.fill(); g.stroke();
        g.restore();
    }
});
function drawBladeGround(ctx, r) {
    // 拾刃：地上插著的刀，下面一圈淡淡的白光
    for (const b of r.blades) {
        if (!inView(b)) continue;
        const left = BLADE_PICKUP.life - (worldTime - b.t), blink = left < 1.5 ? 0.5 + 0.5 * Math.sin(worldTime * 20) : 1;
        ctx.globalAlpha = 0.5 * blink;
        ctx.drawImage(getGlowSprite('#ECEFF1'), b.x - 18, b.y - 4, 36, 20);
        ctx.globalAlpha = blink;
        ctx.drawImage(groundBladeSpr(), b.x - 10, b.y - 22, 20, 30);
    }
    ctx.globalAlpha = 1;
}
function drawBladeExtras(ctx, p, r) {
    // 嵌刃：疊滿的怪背上插著刀片
    if (bl('bladeShard')) {
        const cap = scarCap();
        for (const m of r.scarred) if (m.isAlive && m.scar >= cap && inView(m.pos)) ctx.drawImage(shardSpr(), m.pos.x - 12, m.pos.y - (m.imageHeight || 30) * 0.5 - 6, 24, 16);
    }
    // 頓刀：旋風往內一縮，一圈刀光收緊
    for (const o of r.halts) {
        const k = o.t / BLADE_HALT.time, R = o.R * (1 - 0.35 * k);
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineWidth = 5 * (1 - k) + 1.5;
        ctx.strokeStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(o.x, o.y, R, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(o.x, o.y, R + 4, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
    // 承痕：一道銀白的刀痕光從倒下的那隻飛到接手的那隻身上
    for (const o of r.inherits) {
        const k = o.t / SCAR_INHERIT.time, x = o.x + (o.m.pos.x - o.x) * k, y = o.y + (o.m.pos.y - o.y) * k - 8;
        ctx.save(); ctx.lineCap = 'round';
        for (const [c, w] of [[SHAPE_OUTLINE, 5], ['#ECEFF1', 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(o.x, o.y - 8); ctx.lineTo(x, y); ctx.stroke(); }
        ctx.drawImage(getGlowSprite('#FFFFFF'), x - 10, y - 10, 20, 20);
        ctx.restore();
    }
    // 脫手：旋風離開時，你跟旋風之間一條淡淡的虛線（看得出它是你的、會回來）
    if (r.loose) {
        ctx.save();
        ctx.globalAlpha = 0.5; ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(p.pos.x, p.pos.y); ctx.lineTo(r.loose.x, r.loose.y); ctx.stroke();
        ctx.restore();
    }
}
// 飲刃：割倒一隻回一點血，一縷綠光飄回身上（回血用綠，我方不用紅）。
// 回的是主角：旋風脫手時割怪的那一圈是 whirlHost（只有位置和大小的替身），不能拿它回血
const DRINK_COLOR = '#A5D6A7';
function bladeKill() {
    if (!bl('bladeDrink')) return;
    const p = gameState.player;
    p.heal(p.maxHealth * blessVal('bladeDrink'));
    if (inView(p.pos)) spawnParticles(p.pos.x, p.pos.y - 6, DRINK_COLOR, 2, 40, 0.35, 2);
}
// 刀痕沒被割就慢慢退
function updateScars(dt) {
    const r = rogueState();
    for (let i = r.scarred.length - 1; i >= 0; i--) {
        const m = r.scarred[i];
        if (m.isAlive && m.scar > 0) {
            m.scarFade -= dt;
            if (m.scarFade > 0) continue;
            m.scar--;
            m.scarFade = BLADE.fade;
            if (m.scar > 0) continue;
        }
        m.scar = 0; m.scarListed = false;
        r.scarred.splice(i, 1);
    }
}
// 刀幕：敵方子彈碰到旋風就被劈碎（這一秒還砍得動的話）
function bladeBlock(b) {
    const r = rogueState(), p = gameState.player;
    if (!bl('bladeScreen') || r.screenLeft <= 0 || !p || r.bladeR <= 0 || r.loose) return false;
    if (distanceSq(b.pos, p.pos) > r.bladeR * r.bladeR) return false;
    r.screenLeft--;
    addWorldFx({ kind: 'slash', x: b.pos.x, y: b.pos.y, a: Math.atan2(b.dir.y, b.dir.x) + Math.PI / 2, arc: Math.PI * 0.7, r: 12, width: 5, life: 0.22, color: '#ECEFF1' });
    return true;
}
// 刀幕格開近身的一擊：刀光在主角跟那隻怪中間「鏘」一下，白色火花
function bladeParry(p, src) {
    const r = rogueState();
    if (!bl('bladeScreen') || r.screenLeft <= 0 || r.bladeR <= 0 || r.loose || !src || !src.pos) return false;
    const reach = r.bladeR + (src.radius || 0);
    if (distanceSq(src.pos, p.pos) > reach * reach) return false;
    r.screenLeft--;
    const a = Math.atan2(src.pos.y - p.pos.y, src.pos.x - p.pos.x), x = p.pos.x + Math.cos(a) * 16, y = p.pos.y + Math.sin(a) * 16;
    addWorldFx({ kind: 'slash', x, y, a: a + Math.PI / 2, arc: Math.PI * 0.8, r: 14, width: 6, life: 0.25, color: '#FFFFFF' });
    spawnParticles(x, y, '#FFF9C4', 6, 120, 0.25, 2);
    Sfx.play('hit');
    riposte(src);
    return true;
}
// 飛旋：旋風往外甩出飛刀，從刀尖現在指的方向開始平均分
function bladeFling(p, r) {
    const n = blessVal('bladeFling'), F = BLADE_FLING, dmg = bladeDamage() * F.mult;
    for (let i = 0; i < n; i++) flyBlade(p.pos.x, p.pos.y - 4, r.bladeSpin + i * Math.PI * 2 / n, F.speed, F.range, dmg, F.pierce, 'knife', plainBladeHit);
}
// 千刃：刀痕疊滿的那隻炸開，每層刀痕一把刀往外射，刀痕留著
function thousandBlades(m) {
    const n = m.scar, T = THOUSAND, dmg = bladeDamage() * T.mult, a0 = Math.random() * Math.PI;
    for (let i = 0; i < n; i++) flyBlade(m.pos.x, m.pos.y, a0 + i * Math.PI * 2 / n, T.speed, T.range, dmg, T.pierce, 'knife', plainBladeHit, { from: m });
    if (inView(m.pos)) gameState.visualEffects.push(new ThousandBladesEffect(m.pos, Math.max(18, (m.imageWidth || 30) * 0.6)));
}
// 風暴眼：旋風往外炸開，推開身邊的怪、割一刀
function stormEye(p, r) {
    const R = Math.max(r.bladeR, BLADE.r0) * STORM_EYE.reach, dmg = bladeDamage() * STORM_EYE.mult, per = scarPer();
    monsterGrid.forEachTouching(p.pos, R, m => {
        if (!m.isAlive || m.stealthed) return;
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1;
        if (d > R + m.radius) return;
        m.takeDamage(dmg * (1 + per * (m.scar || 0)) * hitMult(m));
        if (m.isAlive) m.knockVel = { x: dx / d * STORM_EYE.push, y: dy / d * STORM_EYE.push };
    });
    gameState.visualEffects.push(new StormEyeEffect(p.pos, R));
    addShake(4);
    Sfx.play('nova');
}

// ---------- 袖箭：站著裝箭，一邁步扇形齊射 ----------
// 袖箭不帶兵，它的「兵」就是箭：每張袖箭的卡多裝一支（跟亡靈法師死靈術每張卡多一顆魂彈一樣）
export function sleeveCap() { return SLEEVE.cap + classMeta('sleeveStock') + schoolCardStacks('sleevebow'); }
export function sleeveRange() { return SLEEVE.range; }
function dartDamage() { return SLEEVE.damage; }
function updateSleeve(dt, p) {
    const r = rogueState();
    for (let i = r.dropped.length - 1; i >= 0; i--) { r.dropped[i].life -= dt; if (r.dropped[i].life <= 0) r.dropped.splice(i, 1); }
    if (!schoolLearned('sleevebow')) { r.loaded = 0; return; }
    updateSleeveExtras(dt, p, r);
    const mv = getMoveVector(), moving = Math.hypot(mv.x, mv.y) > 0.1;
    const cap = sleeveCap(), every = SLEEVE.fill / cap / (1 + blessVal('sleeveQuick'));
    if (moving) {
        if (r.loaded > 0) fireVolley(p, mv, r);
        r.stillT = 0; r.loadT = 0; r.overT = 0;
        // 行裝：走著也裝，慢幾倍，裝好一支就射
        if (bl('sleeveWalkLoad') && !gameState.betweenWaves && (r.walkT += dt) >= every * SLEEVE_WALK.slow) { r.walkT = 0; aimedDarts(p.pos, 1, 0); }
        return;
    }
    r.stillT += dt;
    if (r.stillT < SLEEVE.still || gameState.betweenWaves) return;
    if (r.loaded >= cap) {
        r.loadT = 0;
        // 滿弦：裝滿還站著，自己往外射
        if (bl('sleeveOverflow') && (r.overT += dt) >= SLEEVE_OVERFLOW.every) { r.overT = 0; aimedDarts(p.pos, blessVal('sleeveOverflow'), 6); }
        return;
    }
    r.loadT += dt;
    while (r.loadT >= every && r.loaded < cap) {
        r.loadT -= every;
        r.loaded++;
        if (r.loaded === cap) { spawnParticles(p.pos.x + 10, p.pos.y - 4, SLEEVE_COLOR, 6, 40, 0.3, 2); Sfx.play('click'); }
    }
}
const SLEEVE_COLOR = '#80DEEA';
// 齊射：射程內最近的怪 > 走的方向（不優先射目標：整把扇子飛去遠處的首領、身邊的怪一支都沒打到，玩家會困惑）；裝滿時拿到暴雨梨花，扇形之外再射一整圈。
// 一整圈是「另外多射」不是「改成一圈」：把扇形攤成一圈的話支數少時大半往沒怪的方向飛，
// 局外不點拿到它的局一半倒在第 5 波以前（禁掉這張 12 局只倒 1 局）。
// 那一圈是扇形支數的 RAIN_RING_SHARE：一樣多支時配上追魂（袖箭轉彎追怪）一圈全部打中＝傷害翻倍，局外不點 12 局通關 2 局
const RAIN_RING_SHARE = 0.75;
function fireVolley(p, mv, r) {
    let n = r.loaded;
    const ring = bl('pearRain') && n >= sleeveCap();
    r.loaded = 0;
    if (bl('sleeveRetreat')) {
        const m = monsterGrid.nearest(p.pos, SLEEVE.range);
        if (m && m.isAlive) {
            const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1, ml = Math.hypot(mv.x, mv.y) || 1;
            if ((dx * mv.x + dy * mv.y) / (d * ml) < -SLEEVE_RETREAT.back) {
                n += blessVal('sleeveRetreat');
                spawnFloatText(p.pos.x, p.pos.y - 40, '退射', SLEEVE_COLOR, 12, 0.7, 'sleeveRetreat');
            }
        }
    }
    shootVolley(p, mv, r, n, ring);
    if (bl('dartBox')) placeDartBox(p, r, n);
    if (bl('regicide')) regicideDart(p, r, n);
    for (let k = 1; k <= blessVal('sleeveRapid'); k++) afterDelay(k * SLEEVE_RAPID.gap, () => { if (p.isAlive) shootVolley(p, mv, r, n, false); });
}
// 一輪齊射：每一輪重新挑方向（連發那幾輪射的是當下射程內最近的怪）
function shootVolley(p, mv, r, n, ring) {
    let aim = null, bd = SLEEVE.range * SLEEVE.range;
    monsterGrid.forEachInRadius(p.pos, SLEEVE.range, m => { if (m.isAlive && !m.stealthed) { const d = distanceSq(m.pos, p.pos); if (d < bd) { bd = d; aim = m; } } });
    const a0 = aim ? Math.atan2(aim.pos.y - p.pos.y, aim.pos.x - p.pos.x) : Math.atan2(mv.y, mv.x);
    const total = Math.min(SLEEVE.maxSpread, SLEEVE.spread * (n - 1)) * Math.PI / 180;
    const step = n > 1 ? total / (n - 1) : 0, start = a0 - total / 2;
    const dmg = dartDamage(), pierce = SLEEVE.pierce + blessVal('sleevePierce'), homing = bl('homingDarts') > 0;
    const mid = bl('sleevePowder') ? Math.floor((n - 1) / 2) : -1;
    const back = blessVal('returnDart'), lo = Math.floor((n - back) / 2);
    if (bl('sleeveMerge')) flyBlade(p.pos.x, p.pos.y - 6, a0, SLEEVE.speed, SLEEVE.range, dmg * n, Infinity, 'sleeveBolt', dartHit, { homing, powder: mid >= 0, far: true, hitR: SLEEVE_MERGE.hitR + SLEEVE_MERGE.grow * n, bolt: n });
    else {
        const first = r.flyBlades.length, vol = new Map();
        for (let i = 0; i < n; i++) flyBlade(p.pos.x, p.pos.y - 6, start + i * step, SLEEVE.speed, SLEEVE.range, dmg, pierce, i === mid ? 'powderDart' : 'sleeveDart', dartHit, { homing, powder: i === mid, back: i >= lo && i < lo + back, far: true, vol });
        if (bl('sleeveWire') && n >= 2) r.wires.push({ a: r.flyBlades[first], b: r.flyBlades[first + n - 1], hit: new Set(), dmg: dmg * wirePer(), t: worldTime });
    }
    const nRing = ring ? Math.ceil(n * RAIN_RING_SHARE) : 0;
    for (let i = 0; i < nRing; i++) flyBlade(p.pos.x, p.pos.y - 6, a0 + (i + 0.5) * Math.PI * 2 / nRing, SLEEVE.speed, SLEEVE.range, dmg, pierce, 'sleeveDart', dartHit, { homing });
    gameState.visualEffects.push(new VolleyFlashEffect({ x: p.pos.x, y: p.pos.y - 6 }, a0, ring ? Math.PI : Math.max(total / 2, 0.2)));
    if (ring) spawnFloatText(p.pos.x, p.pos.y - 46, '暴雨梨花', SLEEVE_COLOR, 15, 1.0, 'sleevebow');
    Sfx.play('ambush');
}
function dartHit(m, k) {
    const r = rogueState();
    m.takeDamage(k.dmg * hitMult(m) * (k.far && bl('sleeveFar') ? 1 + blessVal('sleeveFar') * Math.max(0, 1 - k.left / SLEEVE.range) : 1) * focusMult(m, k));
    spawnParticles(m.pos.x, m.pos.y, SLEEVE_COLOR, 3, 60, 0.25, 2);
    if (bl('barbDart') && m.isAlive) hookBarb(r, m);
    // 火藥箭只炸一次：穿透過去打到的第二隻不再炸，也換回普通袖箭的樣子
    if (k.powder) { k.powder = false; k.sprite = 'sleeveDart'; powderBlast(m.pos, k.dmg * SLEEVE_POWDER.share); }
    if (!m.isAlive) {
        // 連環：打倒的那隻身上分裂出兩支，射向身邊的怪（分出來的不再分）
        if (bl('splitDarts') && !k.child) {
            const near = [];
            monsterGrid.forEachInRadius(m.pos, SPLIT_DART.range, o => { if (o.isAlive && o !== m && !o.stealthed && !k.hit.has(o)) near.push(o); });
            near.sort((a, b) => distanceSq(a.pos, m.pos) - distanceSq(b.pos, m.pos));
            for (let i = 0; i < SPLIT_DART.split; i++) {
                const o = near[i], a = o ? Math.atan2(o.pos.y - m.pos.y, o.pos.x - m.pos.x) : Math.atan2(k.vy, k.vx) + (i ? 0.5 : -0.5);
                flyBlade(m.pos.x, m.pos.y, a, SLEEVE.speed, SPLIT_DART.range, k.dmg * SPLIT_DART.mult, 1, 'sleeveDart', dartHit, { child: true, hit: new Set([m]) });
            }
        }
        return;
    }
    // 推開：往箭飛的方向推；鉤箭：改成扯向勾住的那隻（首領不吃控制，跳「免疫」）
    const hook = bl('hookDarts') ? r.hooks.find(h => h.state === 'hooked' && h.m.isAlive && h.m !== m) : null;
    let ux = k.vx, uy = k.vy;
    if (hook) { ux = hook.m.pos.x - m.pos.x; uy = hook.m.pos.y - m.pos.y; }
    const d = Math.hypot(ux, uy) || 1;
    m.knockVel = { x: ux / d * SLEEVE.push, y: uy / d * SLEEVE.push };
}
// 火藥箭炸開：被射中那隻的身上，radius 內每一隻（含牠）挨一下
function powderBlast(at, dmg) {
    const R = powderRadius();
    monsterGrid.forEachTouching(at, R, o => {
        if (!o.isAlive) return;
        o.takeDamage(dmg * hitMult(o));
    });
    if (inView(at)) gameState.visualEffects.push(new PowderBlastEffect(at, R));
    introduceOnce('sleevePowder', '火藥箭', '每輪齊射正中間那支綁著火藥，打中就炸開', SLEEVE_POWDER.fire, 'sleevePowder');
}
// 火藥箭的爆炸（黑火藥炸開：火球、煙塵環、紙片、火星、黑煙）：
// 火球：spikes 個長短不一的尖角（外描邊、金色、白芯），前 open 段炸到全開再縮掉，尖角長度在 spikeMin～1 之間亂數
// 煙塵環：從 ring0 倍長到 radius（打得到的範圍，正圓），描邊加灰
// 紙片：chips 片火藥管的碎紙，亂數方向、邊飛邊轉、拋起又落下（toss 高）
// 火星：sparks 道短線往外射，比紙片快
// 黑煙：puffs 團，亂數位置，越變越大、往上飄 rise 倍半徑
// 火星、紙片、黑煙飛得最遠的地方都收在打得到的範圍（煙塵環）裡：飛出圈外的話，玩家看到的爆炸比實際打到的大
// （火星最遠 sparkFly×1.1、紙片 chipFly×1.1×1.3、煙團淡掉前 puffMax×(1+puffSpread)+puffSize×(1+puffGrow)+rise，都不超過 1）
const POWDER_FX = { time: 0.45, open: 0.35, spikes: 11, spikeMin: 0.55, spikeIn: 0.5, core: 0.4, coreTime: 0.3, ring0: 0.35,
    ringOutline: 5, ringLine: 2.6, flameOutline: 2.4, chips: 6, chipW: 4, chipH: 2.6, chipSpin: 9, toss: 10, chipFly: 0.65,
    sparks: 8, sparkLen: 0.3, sparkFly: 0.9, sparkOutline: 3.2, sparkLine: 1.6, puffs: 4, puffMin: 0.15, puffMax: 0.35, puffSpread: 0.5, puffSize: 0.18, puffGrow: 0.5, puffAlpha: 0.6, rise: 0.2 };
// 引信在針尾後面多遠（冒火星的位置）
const POWDER_FUSE_BACK = 10;
class PowderBlastEffect extends TimedEffect {
    constructor(at, r) {
        super(at, POWDER_FX.time);
        const F = POWDER_FX;
        this.r = r;
        this.spikes = Array.from({ length: F.spikes }, (_, i) => ({ a: (i + randomInRange(-0.3, 0.3)) * Math.PI * 2 / F.spikes, l: randomInRange(F.spikeMin, 1) }));
        this.chips = Array.from({ length: F.chips }, () => ({ a: Math.random() * Math.PI * 2, s: randomInRange(0.6, 1.1), spin: randomInRange(-F.chipSpin, F.chipSpin) }));
        this.sparks = Array.from({ length: F.sparks }, () => ({ a: Math.random() * Math.PI * 2, s: randomInRange(0.7, 1.1) }));
        this.puffs = Array.from({ length: F.puffs }, () => ({ a: Math.random() * Math.PI * 2, d: randomInRange(F.puffMin, F.puffMax) }));
    }
    draw(ctx) {
        const F = POWDER_FX, S = SLEEVE_POWDER, k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.r;
        ctx.save();
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        // 黑煙：越變越大、往上飄、慢慢淡掉
        ctx.fillStyle = S.soot; ctx.globalAlpha = F.puffAlpha * (1 - k);
        for (const p of this.puffs) {
            const d = R * p.d * (1 + F.puffSpread * k), pr = R * F.puffSize * (1 + F.puffGrow * k);
            ctx.beginPath(); ctx.arc(x + Math.cos(p.a) * d, y + Math.sin(p.a) * d - k * R * F.rise, pr, 0, Math.PI * 2); ctx.fill();
        }
        // 煙塵環：打得到的範圍
        ctx.globalAlpha = 1 - k;
        const ringR = R * (F.ring0 + (1 - F.ring0) * Math.min(1, k / F.open));
        for (const [col, lw] of [[SHAPE_OUTLINE, F.ringOutline], [S.soot, F.ringLine]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, ringR, 0, Math.PI * 2); ctx.stroke(); }
        // 火球：長短不一的尖角，炸開再縮回
        const open = k < F.open ? k / F.open : 1 - (k - F.open) / (1 - F.open);
        if (open > 0) {
            ctx.globalAlpha = 1;
            const star = (sc) => {
                ctx.beginPath();
                for (const sp of this.spikes) {
                    const a2 = sp.a + Math.PI / F.spikes;
                    ctx.lineTo(x + Math.cos(sp.a) * R * sp.l * sc * open, y + Math.sin(sp.a) * R * sp.l * sc * open);
                    ctx.lineTo(x + Math.cos(a2) * R * F.spikeIn * sc * open, y + Math.sin(a2) * R * F.spikeIn * sc * open);
                }
                ctx.closePath();
            };
            star(1); ctx.fillStyle = S.fire; ctx.fill(); ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = F.flameOutline; ctx.stroke();
            star(F.spikeIn); ctx.fillStyle = S.core; ctx.fill();
        }
        // 芯：剛炸開最亮
        if (k < F.coreTime) { ctx.globalAlpha = 1 - k / F.coreTime; ctx.fillStyle = S.core; ctx.beginPath(); ctx.arc(x, y, R * F.core, 0, Math.PI * 2); ctx.fill(); }
        // 火星：短線往外射
        ctx.globalAlpha = 1 - k;
        for (const sp of this.sparks) {
            const d0 = R * sp.s * F.sparkFly * k, d1 = d0 + R * F.sparkLen * (1 - k);
            for (const [col, lw] of [[SHAPE_OUTLINE, F.sparkOutline], [S.fire, F.sparkLine]]) {
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.moveTo(x + Math.cos(sp.a) * d0, y + Math.sin(sp.a) * d0); ctx.lineTo(x + Math.cos(sp.a) * d1, y + Math.sin(sp.a) * d1); ctx.stroke();
            }
        }
        // 紙片：火藥管炸碎，邊飛邊轉、拋起又落下
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1; ctx.fillStyle = S.paper;
        for (const c of this.chips) {
            const d = R * c.s * F.chipFly * (0.3 + k), cx = x + Math.cos(c.a) * d, cy = y + Math.sin(c.a) * d - Math.sin(k * Math.PI) * F.toss * c.s;
            ctx.save(); ctx.translate(cx, cy); ctx.rotate(c.a + c.spin * k);
            ctx.beginPath(); ctx.rect(-F.chipW / 2, -F.chipH / 2, F.chipW, F.chipH); ctx.fill(); ctx.stroke(); ctx.restore();
        }
        ctx.restore();
    }
}
// 暗箭：朝打你的那隻回射（踩到地上的毒這類沒有來源的不射）
function retortDarts(source) {
    const n = blessVal('sleeveRetort'), p = gameState.player;
    if (!n || !p || !source || !source.isAlive) return;
    const a0 = Math.atan2(source.pos.y - p.pos.y, source.pos.x - p.pos.x), step = SLEEVE_RETORT.spread * Math.PI / 180;
    const pierce = SLEEVE.pierce + blessVal('sleevePierce'), homing = bl('homingDarts') > 0;
    for (let i = 0; i < n; i++) flyBlade(p.pos.x, p.pos.y - 6, a0 + (i - (n - 1) / 2) * step, SLEEVE.speed, SLEEVE.range, dartDamage(), pierce, 'sleeveDart', dartHit, { homing });
    gameState.visualEffects.push(new VolleyFlashEffect({ x: p.pos.x, y: p.pos.y - 6 }, a0, 0.25));
    Sfx.play('click');
}
// 迴箭：在停下來的地方掉頭，朝主角當下的位置飛回來（回程不追怪、不再折返）
function returnDart(k) {
    const p = gameState.player;
    if (!p || !p.isAlive) return;
    const dx = p.pos.x - k.x, dy = p.pos.y - 6 - k.y, d = Math.hypot(dx, dy);
    if (d < RETURN_DART.near) return;
    flyBlade(k.x, k.y, Math.atan2(dy, dx), SLEEVE.speed, d, k.dmg, SLEEVE.pierce + blessVal('sleevePierce'), 'returnDart', dartHit, {});
    if (inView(k)) spawnParticles(k.x, k.y, SLEEVE_COLOR, 4, 50, 0.25, 2);
    introduceOnce('returnDart', '迴箭', '袖箭飛到盡頭折返，回程再打一次', SLEEVE_COLOR, 'returnDart');
}
// ---------- 袖箭補的卡（規則在 SLEEVE_RECOVER 那一段） ----------
// 從 at 朝射程內最近的怪射 n 支（錯開 spread 度）；沒有怪就不射
function aimedDarts(at, n, spread) {
    const m = monsterGrid.nearest(at, SLEEVE.range);
    if (!m || !m.isAlive) return;
    const a0 = Math.atan2(m.pos.y - at.y, m.pos.x - at.x), step = spread * Math.PI / 180, pierce = SLEEVE.pierce + blessVal('sleevePierce'), homing = bl('homingDarts') > 0;
    for (let i = 0; i < n; i++) flyBlade(at.x, at.y - 6, a0 + (i - (n - 1) / 2) * step, SLEEVE.speed, SLEEVE.range, dartDamage(), pierce, 'sleeveDart', dartHit, { homing, far: true });
    if (inView(at)) gameState.visualEffects.push(new VolleyFlashEffect({ x: at.x, y: at.y - 6 }, a0, Math.max(0.15, (n - 1) * step / 2)));
}
function distToSeg(px, py, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / L));
    return Math.hypot(px - a.x - vx * t, py - a.y - vy * t);
}
function updateSleeveExtras(dt, p, r) {
    // 撿箭
    if (r.groundDarts.length) {
        const RR = SLEEVE_RECOVER.reach ** 2, cap = sleeveCap();
        for (let i = r.groundDarts.length - 1; i >= 0; i--) {
            const g = r.groundDarts[i];
            if (worldTime - g.t > SLEEVE_RECOVER.life) { r.groundDarts.splice(i, 1); continue; }
            if (!p.isAlive || distanceSq(g, { x: p.pos.x, y: p.pos.y + 16 }) > RR) continue;
            r.groundDarts.splice(i, 1);
            r.loaded = Math.min(cap, r.loaded + blessVal('sleeveRecover'));
            spawnParticles(g.x, g.y - 6, SLEEVE_COLOR, 6, 60, 0.3, 2);
            Sfx.play('click');
        }
    }
    // 絆索：撐 life 秒（停下的那一端留在停下的地方）
    for (let i = r.wires.length - 1; i >= 0; i--) {
        const w = r.wires[i];
        if (worldTime - w.t > SLEEVE_WIRE.life) { r.wires.splice(i, 1); continue; }
        const cx = (w.a.x + w.b.x) / 2, cy = (w.a.y + w.b.y) / 2, half = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 2;
        monsterGrid.forEachTouching({ x: cx, y: cy }, half + 4, m => {
            if (!m.isAlive || w.hit.has(m) || distToSeg(m.pos.x, m.pos.y, w.a, w.b) > m.radius + 3) return;
            w.hit.add(m);
            m.takeDamage(w.dmg * hitMult(m));
            if (inView(m.pos) && Math.random() < 0.5) spawnParticles(m.pos.x, m.pos.y - 6, '#E0F7FA', 2, 50, 0.2, 2);
        });
    }
}
// 攢心：這一輪的第幾支打中這隻（k.vol 是同一輪齊射共用的表），第二支起多 blessVal
function focusMult(m, k) {
    if (!k.vol || !bl('sleeveFocus')) return 1;
    const c = (k.vol.get(m) || 0) + 1;
    k.vol.set(m, c);
    if (c < 2) return 1;
    if (inView(m.pos)) gameState.visualEffects.push(new FocusEffect({ x: m.pos.x, y: m.pos.y - 6 }, Math.atan2(k.vy, k.vx), c));
    return 1 + blessVal('sleeveFocus');
}
// 攢心：命中點上一個收緊的準心環（四個往內指的箭頭），疊越多支環越大越亮
class FocusEffect extends TimedEffect {
    constructor(at, a, c) { super(at, 0.28); this.a = a; this.c = Math.min(c, 6); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = (10 + this.c * 3) * (1.3 - 0.6 * k);
        ctx.save();
        ctx.globalAlpha = 1 - k * k; ctx.lineJoin = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 4], [SLEEVE_COLOR, 2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = '#E0F7FA'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        for (let i = 0; i < 4; i++) {
            const a = this.a + i * Math.PI / 2, ox = x + Math.cos(a) * (R + 7), oy = y + Math.sin(a) * (R + 7), ux = -Math.cos(a), uy = -Math.sin(a);
            ctx.beginPath(); ctx.moveTo(ox + ux * 7, oy + uy * 7); ctx.lineTo(ox - uy * 4, oy + ux * 4); ctx.lineTo(ox + uy * 4, oy - ux * 4); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(x, y, 3 + this.c * 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}
// 千鈞的巨箭：粗鐵桿、三片大青羽、黃銅箍、寬菱形箭頭
SHAPE_SPRITES.sleeveBolt = {
    len: 44, wid: 14, spin: 0, streak: 30, streakColor: SLEEVE_COLOR,
    draw(g) {
        g.lineWidth = 1.8; g.strokeStyle = SHAPE_OUTLINE; g.lineJoin = 'round';
        g.fillStyle = '#4DD0E1';
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-10, 0); g.lineTo(-20, s * 6.5); g.lineTo(-22, s * 5.5); g.lineTo(-16, 0); g.closePath(); g.fill(); g.stroke(); }
        g.fillStyle = '#78909C'; g.beginPath(); g.rect(-20, -1.8, 30, 3.6); g.fill(); g.stroke();
        g.fillStyle = '#FFCA28'; for (const x of [-12, 4]) { g.beginPath(); g.rect(x, -2.6, 2.6, 5.2); g.fill(); g.stroke(); }
        g.fillStyle = '#ECEFF1'; g.beginPath(); g.moveTo(9, -5.5); g.lineTo(22, 0); g.lineTo(9, 5.5); g.lineTo(11.5, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 1; g.beginPath(); g.moveTo(12, -2.4); g.lineTo(19, -0.4); g.stroke();
    },
};
// 撿箭：插在地上的袖箭（斜插、流蘇朝上），下面一圈青光、快消失時閃
function drawSleeveExtras(ctx, r) {
    for (const g of r.groundDarts) {
        if (!inView(g)) continue;
        const left = SLEEVE_RECOVER.life - (worldTime - g.t);
        ctx.globalAlpha = left < 1.2 ? 0.5 + 0.5 * Math.sin(worldTime * 20) : 1;
        ctx.drawImage(getGlowSprite(SLEEVE_COLOR), g.x - 14, g.y - 6, 28, 14);
        drawShaped('sleeveDart', g.x, g.y - 9, Math.PI / 2 + g.a, 0);
    }
    ctx.globalAlpha = 1;
    // 絆索：兩支箭之間一條繃緊的細索（深色描邊、淡青的芯）
    if (r.wires.length) {
        ctx.save(); ctx.lineCap = 'round';
        for (const w of r.wires) for (const [c, lw] of [[SHAPE_OUTLINE, 3], ['#B2EBF2', 1.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(w.a.x, w.a.y); ctx.lineTo(w.b.x, w.b.y); ctx.stroke(); }
        ctx.restore();
    }
    // 破空：飛過射程一半以上的袖箭身上多一團青光，越遠越亮
    if (bl('sleeveFar')) for (const k of r.flyBlades) {
        if (!k.far || !inView(k)) continue;
        const f = 1 - k.left / SLEEVE.range;
        if (f < SLEEVE_FAR.glowFrom) continue;
        ctx.globalAlpha = (f - SLEEVE_FAR.glowFrom) / (1 - SLEEVE_FAR.glowFrom);
        const s = 16 + 10 * f;
        ctx.drawImage(getGlowSprite('#E0F7FA'), k.x - s / 2, k.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
}
// 被打中掉一支：一支袖箭從手腕掉到地上
const DROP_LIFE = 0.6;
function dropDart() {
    const r = rogueState(), p = gameState.player;
    if (r.loaded <= 0 || !p) return;
    r.loaded--;
    const vx = randomInRange(-30, 30);
    r.dropped.push({ x: p.pos.x + 12, y: p.pos.y - 4, vx, spin: randomInRange(-8, 8), life: DROP_LIFE });
    if (bl('sleeveRecover')) r.groundDarts.push({ x: p.pos.x + 12 + vx, y: p.pos.y + 22, t: worldTime, a: randomInRange(-0.5, 0.5) });
}

// ---------- 鎖鐮（招式）：勾住大怪，跑遠拉直鐵鏈割怪 ----------
export function chainLength() { return KUSARI.length * (1 + classMeta('chainReach')); }
function chainDamage() { return KUSARI.damage; }
function hookSlots() { return 1 + blessVal('chainTwin'); }
function hookCount(m) { return rogueState().hooks.filter(h => h.m === m).length; }
// 同一隻身上的第幾把鐮刀勾在哪：第一把勾正中間，之後的繞著牠錯開，看得出是好幾條鏈
const HOOK_SPREAD = { turn: 2.4, r: 1 };
// 勾誰：大怪（目標 > 首領 > 精英 > 會幫別人的怪）和小怪輪流勾。大怪身上的鏈不比小怪身上的多就勾大怪（好幾隻大怪先分給鏈少的），
// 不然勾一隻還沒被勾的小怪（血最多的）；那一邊沒得勾就勾另一邊，全場只剩一隻就好幾條鏈一起割牠。
// 全勾大怪的話，打最終首領時沒有一條鏈在清怪海；一隻怪只勾一條的話，首領身上永遠只有一條鏈、打不完
function hookRank(m) { return rogueState().targets.includes(m) ? 4 : isBoss(m) ? 3 : m.isElite ? 2 : TARGET_PRIORITY[m.config.type] ? 1 : 0; }
const HOOK_SCORE = { hooked: 1e9, rank: 1e7 };
function hookCandidate(from) {
    let big = null, bigScore = -Infinity, small = null, smallScore = -Infinity;
    monsterGrid.forEachInRadius(from, KUSARI.reach, m => {
        if (!m.isAlive || m.stealthed || distanceSq(m.pos, from) > KUSARI.reach * KUSARI.reach) return;
        const rank = hookRank(m), score = -hookCount(m) * HOOK_SCORE.hooked + rank * HOOK_SCORE.rank + m.maxHealth;
        if (rank) { if (score > bigScore) { bigScore = score; big = m; } }
        else if (score > smallScore) { smallScore = score; small = m; }
    });
    const held = rogueState().hooks.filter(h => h.m.isAlive), onBig = held.filter(h => hookRank(h.m)).length;
    const wantBig = big && (onBig <= held.length - onBig || !small || hookCount(small) > 0);
    return wantBig ? big : small || big;
}
function useKusari() {
    const r = rogueState(), p = gameState.player;
    if (!p) return false;
    let cast = 0;
    for (let free = hookSlots() - r.hooks.length; free > 0; free--) {
        const m = hookCandidate(p.pos);
        if (!m) break;
        r.hooks.push({ m, slot: hookCount(m), state: 'fly', x: p.pos.x, y: p.pos.y - 6, spin: 0, hit: new Set(), cutAt: new WeakMap(), ang: 0, waveT: CHAIN_WAVE.every });
        cast++;
    }
    if (!cast) return bl('sickleRecut') && recutSickles(r);
    if (bl('reaperSpin')) reaperSpin(p);
    gameState.ultCooldown = KUSARI.cooldown;
    gameState.run.novas++;
    stats().novas++;
    Sfx.play('mageBolt');
    return true;
}
function updateHooks(dt, p) {
    const r = rogueState(), L = chainLength();
    updateKusariExtras(dt, p, r);
    for (let i = r.tripped.length - 1; i >= 0; i--) {
        const o = r.tripped[i];
        if (o.isAlive && o.tripUntil > worldTime) continue;
        o.tripListed = false;
        r.tripped.splice(i, 1);
    }
    for (let i = r.hooks.length - 1; i >= 0; i--) {
        const h = r.hooks[i], m = h.m;
        h.spin += dt * 14;
        if (h.state === 'fly') {
            if (!m.isAlive) { h.state = 'back'; continue; }
            if (h.slash) sickleSlash(h);
            if (moveToward(h, m.pos, KUSARI.flySpeed * dt)) {
                h.state = 'hooked'; h.slash = false; h.ang = Math.atan2(m.pos.y - p.pos.y, m.pos.x - p.pos.x);
                spawnParticles(m.pos.x, m.pos.y, '#ECEFF1', 8, 80, 0.3, 2);
                Sfx.play('hit');
                introduceOnce('kusari', '鎖鐮', '勾住的怪被釘在原地。跑遠把鐵鏈拉直：鏈子越長越痛，掃到的怪都挨一下', '#B0BEC5', 'kusarigama');
            }
        } else if (h.state === 'hooked') {
            if (!m.isAlive) { releaseHook(h, p); continue; }
            // 流星錘：同一隻身上好幾條鏈時由第一條甩，其他幾條跟著牠走
            if (bl('meteorFlail') && !isBoss(m)) { if (!h.slot) swingFlail(h, p, L, dt); }
            else {
                const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1;
                if (d > L && !bl('endlessChain')) {
                    // 首領拖不動：拉太遠就斷；小怪被拖著走（無盡鏈：鏈子沒有盡頭，不拖也不斷）
                    if (isBoss(m)) { if (d > L * KUSARI.snap) { h.state = 'back'; spawnFloatText(m.pos.x, m.pos.y - 40, '拉斷', '#B0BEC5', 13, 0.8, 'kusarigama'); } }
                    else { m.pos.x = p.pos.x + dx / d * L; m.pos.y = p.pos.y + dy / d * L; }
                }
            }
            if (h.state !== 'hooked') continue;
            const off = h.slot ? (m.radius || 12) * HOOK_SPREAD.r : 0, oa = (h.slot || 0) * HOOK_SPREAD.turn;
            h.x = m.pos.x + Math.cos(oa) * off; h.y = m.pos.y - (m.imageHeight || 30) * 0.15 + Math.sin(oa) * off;
            if (!isBoss(m)) m.applySlow(1, HOOK_PIN);
            if (bl('chainWave') && (h.waveT -= dt) <= 0 && chainPull(p, m, L) >= CHAIN_WAVE.taut) { h.waveT = CHAIN_WAVE.every; chainWave(p, h, L); }
            if (bl('chainYank') && (h.yankT = (h.yankT ?? 0) - dt) <= 0 && chainPull(p, m, L) >= CHAIN_YANK.taut) { h.yankT = CHAIN_YANK.every; chainYank(p, h); }
            if (bl('sickleSpin') && m.isAlive && (h.spinT = (h.spinT ?? SICKLE_SPIN.every) - dt) <= 0) { h.spinT = SICKLE_SPIN.every; sickleSpin(h); }
            if (bl('shatterLinks') && m.isAlive && (h.shatterT = (h.shatterT ?? 0) - dt) <= 0 && chainPull(p, m, L) >= SHATTER.taut) { h.shatterT = SHATTER.every; shatterLink(p, h, L); }
            if (m.isAlive) hookExtras(p, h, L);
            if (m.isAlive) chainSweep(p, h, L);
        } else {
            // 收回：飛回手上
            sickleSlash(h);
            if (moveToward(h, { x: p.pos.x, y: p.pos.y - 6 }, KUSARI.returnSpeed * dt)) r.hooks.splice(i, 1);
        }
    }
    r.hookTick -= dt;
    if (r.hookTick > 0) return;
    r.hookTick = KUSARI.tick;
    for (const h of r.hooks) if (h.state === 'hooked' && h.m.isAlive) chainCut(p, h, L);
}
// 收鐮：被勾的怪倒下之後鐮刀飛的那一趟（收回手上，或迴旋鐮直接甩向下一隻），路上碰到的怪各挨一刀。
// 兩種飛法都算：只算收回的話，拿了稀有「迴旋鐮」鐮刀就不收回，收鐮五張卡等於白拿
// 收鐮飛回來的鐮刀碰到怪的距離（鐮刀身的半徑）
const SICKLE_HIT_R = 14;
function sickleSlash(h) {
    if (!bl('chainReturn')) return;
    const dmg = chainDamage() * blessVal('chainReturn');
    monsterGrid.forEachTouching(h, SICKLE_HIT_R, o => {
        if (!o.isAlive || h.hit.has(o)) return;
        h.hit.add(o);
        o.takeDamage(dmg * hitMult(o));
        addWorldFx({ kind: 'slash', x: o.pos.x, y: o.pos.y, a: Math.random() * Math.PI, arc: Math.PI * 0.8, r: 14, width: 5, life: 0.25, color: '#ECEFF1' });
    });
}
function moveToward(o, to, step) {
    const dx = to.x - o.x, dy = to.y - o.y, d = Math.hypot(dx, dy);
    if (d <= step + 2) { o.x = to.x; o.y = to.y; return true; }
    o.x += dx / d * step; o.y += dy / d * step;
    return false;
}
// 被勾住的小怪每一格補 HOOK_PIN 秒的定身（走不動、照樣能咬）
const HOOK_PIN = 0.3;
// 鏈子越長越痛：照「拉出去多長」算（拉直到鏈長為止），不是照「拉了幾成」—— 鐵鏈每長一截，拉直時就痛一截
function chainPull(p, m, L) {
    const d = Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y);
    return Math.max(KUSARI.minPull, (bl('endlessChain') ? d : Math.min(L, d)) / KUSARI.length);
}
// 鏈子垂多少：拉到鏈長以上（局外放長、無盡鏈）就是直的，不會往上拱
function chainSag(pull) { return CHAIN_SAG * Math.max(0, 1 - pull); }
// 被勾的那隻：每 tick 秒挨 hookMult 倍
function chainCut(p, h, L) {
    const m = h.m;
    m.takeDamage(chainDamage() * chainPull(p, m, L) * KUSARI.hookMult * hitMult(m));
    if (bl('venomChain') && m.isAlive) addPoison(m, 1);
    // 碎骨：每 every 下那一下砍碎骨頭
    if (bl('chainCrack') && m.isAlive && (h.crackN = (h.crackN || 0) + 1) % CHAIN_CRACK.every === 0) {
        m.takeDamage(chainDamage() * blessVal('chainCrack') * hitMult(m));
        if (inView(m.pos)) gameState.visualEffects.push(new BoneCrackEffect(m));
    }
}
// 鏈子掃到的怪：每一格都看誰碰到鏈子，碰到就割（h.cutAt 記這條鏈下次能再割牠的時間）。
// 每 tick 秒才看一次的話，鏈子掃得快時（跑動中、流星錘一秒轉大半圈）怪在兩次之間穿過去，整下沒割到
// 掃鏈：照畫出來的那條垂著的鏈子（手到鐮刀、垂 CHAIN_SAG × 鬆的程度）切成幾段，碰到任一段的怪挨一下
const CHAIN_HIT_SEGS = 6;
function chainSweep(p, h, L) {
    const m = h.m, pull = chainPull(p, m, L), dmg = chainDamage() * pull, trip = blessVal('chainTrip'), W = KUSARI.width;
    const x0 = p.pos.x + CHAIN_HAND.x, y0 = p.pos.y + CHAIN_HAND.y, sag = chainSag(pull);
    const at = chainCurve(x0, y0, h.x, h.y, sag), pts = Array.from({ length: CHAIN_HIT_SEGS + 1 }, (_, i) => at(i / CHAIN_HIT_SEGS));
    monsterGrid.forEachTouching(at(0.5), Math.hypot(h.x - x0, h.y - y0) / 2 + sag + W, o => {
        if (!o.isAlive || o === m || o.stealthed) return;
        let near = Infinity;
        for (let i = 1; i < pts.length; i++) near = Math.min(near, segmentDistSq(o.pos, pts[i - 1], pts[i]));
        if (near > (W + o.radius) ** 2) return;
        if (trip) tripFoe(o, trip);
        if (h.cutAt.get(o) > worldTime) return;
        h.cutAt.set(o, worldTime + KUSARI.tick);
        o.takeDamage(dmg * hitMult(o));
        if (bl('venomChain') && o.isAlive) addPoison(o, 1);
        if (inView(o.pos) && Math.random() < 0.5) spawnParticles(o.pos.x, o.pos.y, '#ECEFF1', 2, 50, 0.2, 2);
    });
}
// 絆鏈：碰到鐵鏈的怪慢下來（首領照自己的抗性打折），r.tripped 記著誰腳邊要畫鏈子
function tripFoe(o, amount) {
    o.applySlow(amount, CHAIN_TRIP.time);
    o.tripUntil = worldTime + CHAIN_TRIP.time;
    if (o.tripListed) return;
    o.tripListed = true;
    rogueState().tripped.push(o);
}
// 抖鏈：波走到哪割到哪（照離手多遠延後），鏈子兩邊的怪各往自己那一邊彈開。
// 抖起來的鏈子是拉直的（taut 以上才抖），波兩邊鼓起 hump 高（ChainWaveEffect）：碰到手到鐮刀、兩邊各 hump 寬的那條帶子就算
function chainWave(p, h, L) {
    const m = h.m, W = CHAIN_WAVE, dmg = chainDamage() * chainPull(p, m, L) * blessVal('chainWave');
    const x0 = p.pos.x + CHAIN_HAND.x, y0 = p.pos.y + CHAIN_HAND.y, dx = h.x - x0, dy = h.y - y0, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, hand = { x: x0, y: y0 };
    monsterGrid.forEachTouching({ x: x0 + dx / 2, y: y0 + dy / 2 }, d / 2 + W.hump, o => {
        if (!o.isAlive || o === m || o.stealthed || !touchesBand(hand, ux, uy, d, W.hump, o)) return;
        const rx = o.pos.x - x0, ry = o.pos.y - y0, along = rx * ux + ry * uy, side = rx * uy - ry * ux;
        afterDelay(Math.max(0, along) / W.speed, () => {
            if (!o.isAlive) return;
            o.takeDamage(dmg * hitMult(o));
            const s = side < 0 ? -1 : 1;
            if (o.isAlive && !isBoss(o)) o.knockVel = { x: uy * s * W.push, y: -ux * s * W.push };
            if (inView(o.pos)) spawnParticles(o.pos.x, o.pos.y, '#ECEFF1', 4, 90, 0.25, 2);
        });
    });
    afterDelay(d / W.speed, () => {
        if (!m.isAlive) return;
        m.takeDamage(dmg * KUSARI.hookMult * hitMult(m));
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, '#FFFFFF', 7, 110, 0.3, 2);
    });
    if (inView(p.pos) || inView(m.pos)) gameState.visualEffects.push(new ChainWaveEffect(p, h, d / W.speed));
    Sfx.play('click');
}
// ---------- 鎖鐮補的卡（規則在 CHAIN_WEIGHT 那一段） ----------
function hookedList(r) { return r.hooks.filter(h => h.state === 'hooked' && h.m.isAlive); }
// 分銅、擰鐮：跟哪一把鐮刀無關、看主角的
function updateKusariExtras(dt, p, r) {
    if (bl('chainWeight') && (r.weightT -= dt) <= 0) {
        const m = monsterGrid.nearest(p.pos, CHAIN_WEIGHT.reach);
        if (m && !m.stealthed) {
            r.weightT = CHAIN_WEIGHT.every;
            const dmg = chainDamage() * blessVal('chainWeight'), at = { x: m.pos.x, y: m.pos.y };
            monsterGrid.forEachTouching(at, CHAIN_WEIGHT.r, o => { if (o.isAlive && !o.stealthed) o.takeDamage(dmg * hitMult(o)); });
            gameState.visualEffects.push(new WeightEffect(p, at));
            Sfx.play('hit');
        }
    }
    if (!bl('sickleTwist')) return;
    const mv = getMoveVector();
    if (Math.hypot(mv.x, mv.y) <= 0.1) { r.twistHist.length = 0; return; }
    const a = Math.atan2(mv.y, mv.x);
    r.twistHist.push({ t: worldTime, a });
    while (worldTime - r.twistHist[0].t > SICKLE_TWIST.ref) r.twistHist.shift();
    let da = Math.abs(a - r.twistHist[0].a) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    if (da < SICKLE_TWIST.turn || worldTime - r.twistAt < SICKLE_TWIST.cd) return;
    const held = hookedList(r);
    if (!held.length) return;
    r.twistAt = worldTime; r.twistHist.length = 0;
    for (const h of held) {
        h.m.takeDamage(chainDamage() * blessVal('sickleTwist') * hitMult(h.m));
        if (inView(h)) gameState.visualEffects.push(new TwistEffect(h));
    }
    Sfx.play('click');
}
// 繃鏈、撕扯、繞斬、絞索：每一把勾住的鐮刀自己記（換勾了一隻就重算）
function hookExtras(p, h, L) {
    const m = h.m, dx = p.pos.x - m.pos.x, dy = p.pos.y - m.pos.y, d = Math.hypot(dx, dy);
    if (h.exM !== m) { h.exM = m; h.slack = true; h.tearX = m.pos.x; h.tearY = m.pos.y; h.tearD = 0; h.circA = Math.atan2(dy, dx); h.circSum = 0; h.nooseSum = 0; }
    if (bl('chainSnap')) {
        if (d < L * CHAIN_SNAP.slack) h.slack = true;
        else if (h.slack && d >= L * CHAIN_SNAP.taut) { h.slack = false; chainSnap(p, h); }
    }
    if (bl('chainTear')) {
        h.tearD += Math.hypot(m.pos.x - h.tearX, m.pos.y - h.tearY); h.tearX = m.pos.x; h.tearY = m.pos.y;
        while (h.tearD >= CHAIN_TEAR.dist && m.isAlive) {
            h.tearD -= CHAIN_TEAR.dist;
            m.takeDamage(chainDamage() * blessVal('chainTear') * hitMult(m));
            if (inView(m.pos)) gameState.visualEffects.push(new TearEffect(h, Math.atan2(-dy, -dx)));
        }
    }
    if (!bl('chainCircle') && !bl('chainNoose')) return;
    // 鏈子繞著被勾的怪轉過的角度（帶正負：來回晃不算）
    const a = Math.atan2(dy, dx), da = (a - h.circA + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    h.circA = a; h.circSum += da; h.nooseSum += da;
    if (bl('chainCircle') && Math.abs(h.circSum) >= Math.PI && m.isAlive) {
        m.takeDamage(chainDamage() * blessVal('chainCircle') * KUSARI.hookMult * hitMult(m));
        if (inView(m.pos)) gameState.visualEffects.push(new CircleSlashEffect(m, a, Math.sign(h.circSum)));
        h.circSum = 0;
    }
    if (bl('chainNoose') && Math.abs(h.nooseSum) >= Math.PI * 2 && m.isAlive) { h.nooseSum = 0; chainNoose(m, Math.min(d, L)); }
}
function chainSnap(p, h) {
    const m = h.m, dmg = chainDamage() * blessVal('chainSnap');
    const x0 = p.pos.x + CHAIN_HAND.x, y0 = p.pos.y + CHAIN_HAND.y, dx = h.x - x0, dy = h.y - y0, d = Math.hypot(dx, dy) || 1, hand = { x: x0, y: y0 };
    monsterGrid.forEachTouching({ x: x0 + dx / 2, y: y0 + dy / 2 }, d / 2 + KUSARI.width, o => {
        if (!o.isAlive || o === m || o.stealthed || !touchesBand(hand, dx / d, dy / d, d, KUSARI.width, o)) return;
        o.takeDamage(dmg * hitMult(o));
    });
    m.takeDamage(dmg * KUSARI.hookMult * hitMult(m));
    if (inView(p.pos) || inView(m.pos)) gameState.visualEffects.push(new SnapEffect(p, h));
    Sfx.play('hit');
}
function recutSickles(r) {
    const held = hookedList(r);
    if (!held.length) return false;
    for (const h of held) {
        h.m.takeDamage(chainDamage() * blessVal('sickleRecut') * KUSARI.hookMult * hitMult(h.m));
        if (inView(h)) gameState.visualEffects.push(new RecutEffect(h));
    }
    gameState.ultCooldown = KUSARI.cooldown;
    Sfx.play('hit');
    return true;
}
// 絞索：圈套從 R0 收緊到 R0×(1-shrink)，收過誰就割誰；被勾的那隻在收到最緊時挨
function chainNoose(m, R0) {
    const N = CHAIN_NOOSE, dmg = chainDamage() * N.mult, at = { x: m.pos.x, y: m.pos.y };
    monsterGrid.forEachTouching(at, R0, o => {
        if (!o.isAlive || o === m || o.stealthed) return;
        const k = Math.max(0, Math.min(1, (R0 - Math.hypot(o.pos.x - at.x, o.pos.y - at.y)) / (R0 * N.shrink)));
        afterDelay(k * N.time, () => { if (o.isAlive) o.takeDamage(dmg * hitMult(o)); });
    });
    afterDelay(N.time, () => {
        if (!m.isAlive) return;
        m.takeDamage(dmg * KUSARI.hookMult * hitMult(m));
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 8, '#ECEFF1', 10, 120, 0.3, 3);
    });
    gameState.visualEffects.push(new NooseEffect(m, R0));
    spawnFloatText(m.pos.x, m.pos.y - 46, '絞索', '#ECEFF1', 14, 0.9, 'chainNoose');
    Sfx.play('click');
}
// 分銅：六角鐵錘（暗鐵色、上緣亮邊、頂上一個吊環）
function drawWeight(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
    ctx.fillStyle = '#B0BEC5'; ctx.beginPath(); ctx.arc(0, -s * 1.05, s * 0.35, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#546E7A';
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; i ? ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s * 1.1) : ctx.moveTo(Math.cos(a) * s, Math.sin(a) * s * 1.1); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#90A4AE'; ctx.beginPath(); ctx.moveTo(-s * 0.85, -s * 0.5); ctx.lineTo(0, -s * 1.05); ctx.lineTo(s * 0.85, -s * 0.5); ctx.lineTo(0, -s * 0.2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-s * 0.4, -s * 0.75); ctx.lineTo(s * 0.1, -s * 0.95); ctx.stroke();
    ctx.restore();
}
// 分銅落地的震痕：地上一圈土色衝擊環擴到 R（挨打的範圍）、幾道裂紋從落點往外裂、碎石往外噴。一秒最多一個，照畫路徑
const QUAKE_CRACKS = 7;
function drawWeightQuake(ctx, at, R, g, seed) {
    const ease = 1 - (1 - g) * (1 - g), rr = R * (0.35 + 0.65 * ease), fade = 1 - g;
    ctx.save();
    ctx.translate(at.x, at.y); ctx.scale(1, 0.55);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.globalAlpha = 0.35 * fade; ctx.fillStyle = '#6D5A44';
    ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9 * fade;
    ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#D7CCC8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    // 裂紋：每道兩折，長到震痕的七成
    ctx.strokeStyle = '#3E2F23'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < QUAKE_CRACKS; i++) {
        const a = seed + i * Math.PI * 2 / QUAKE_CRACKS, bend = (i % 2 ? 0.35 : -0.35), L = rr * 0.75;
        ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
        ctx.lineTo(Math.cos(a + bend) * L * 0.5, Math.sin(a + bend) * L * 0.5);
        ctx.lineTo(Math.cos(a - bend * 0.5) * L, Math.sin(a - bend * 0.5) * L);
    }
    ctx.stroke();
    ctx.restore();
    // 碎石：小塊有描邊的石頭沿著裂紋往外飛、往上拋再落下
    for (let i = 0; i < QUAKE_CRACKS; i++) {
        const a = seed + (i + 0.5) * Math.PI * 2 / QUAKE_CRACKS, d = R * (0.3 + 0.8 * ease), up = Math.sin(g * Math.PI) * 14;
        const x = at.x + Math.cos(a) * d, y = at.y + Math.sin(a) * d * 0.55 - up, s = 2.6 + (i % 3);
        ctx.save(); ctx.globalAlpha = fade; ctx.translate(x, y); ctx.rotate(a + g * 4);
        ctx.fillStyle = i % 2 ? '#8D6E63' : '#A1887F'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-s, -s * 0.6); ctx.lineTo(s * 0.4, -s); ctx.lineTo(s, s * 0.3); ctx.lineTo(-s * 0.3, s); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 分銅：從手上甩出去砸到那隻、再收回來，砸中的那一刻一顆白星，地上震開一圈（drawWeightQuake）
class WeightEffect extends TimedEffect {
    constructor(p, at) {
        super(at, CHAIN_WEIGHT.time + CHAIN_WEIGHT.quake);
        this.p = p; this.ground = { x: at.x, y: at.y }; this.at = { x: at.x, y: at.y - 8 }; this.seed = Math.random() * Math.PI;
    }
    draw(ctx) {
        const t = this.duration - this.life, hit = CHAIN_WEIGHT.time / 2;
        // 分銅在 time 的一半砸到地上，震痕從那一刻起跑 quake 秒
        if (t >= hit) {
            const g = Math.min(1, (t - hit) / CHAIN_WEIGHT.quake);
            if (g < 1 && inView(this.ground)) drawWeightQuake(ctx, this.ground, CHAIN_WEIGHT.r, g, this.seed);
        }
        if (t >= CHAIN_WEIGHT.time) return;
        const p = this.p, k = t / CHAIN_WEIGHT.time, out = k < 0.5 ? k / 0.5 : 1 - (k - 0.5) / 0.5;
        const hx = p.pos.x - CHAIN_HAND.x, hy = p.pos.y + CHAIN_HAND.y, x = hx + (this.at.x - hx) * out, y = hy + (this.at.y - hy) * out;
        if (!inView({ x, y })) return;
        drawChain(ctx, hx, hy, x, y, 4, 0);
        drawWeight(ctx, x, y, 10);
        if (k > 0.4 && k < 0.75) {
            const R = 8 + (k - 0.4) * 40;
            ctx.save(); ctx.globalAlpha = 1 - (k - 0.4) / 0.35;
            ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.6;
            ctx.beginPath();
            for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, rr = i % 2 ? R * 0.45 : R; i ? ctx.lineTo(this.at.x + Math.cos(a) * rr, this.at.y + Math.sin(a) * rr) : ctx.moveTo(this.at.x + rr, this.at.y); }
            ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
        }
    }
}
// 碎骨：怪頭上一根白骨頭，先裂一道縫，再斷成兩截往兩邊翻落
class BoneCrackEffect extends TimedEffect {
    constructor(m) { super(m.pos, CHAIN_CRACK.time); this.m = m; this.at = { x: m.pos.x, y: m.pos.y - (m.imageHeight || 30) * 0.5 - 10 }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, split = Math.max(0, (k - 0.3) / 0.7), x = 0, y = 0;
        ctx.save();
        ctx.translate(this.at.x, this.at.y); ctx.scale(1.5, 1.5);
        ctx.globalAlpha = 1 - split * split; ctx.lineJoin = 'round';
        for (const s of [-1, 1]) {
            ctx.save();
            ctx.translate(x + s * (2 + split * 10), y + split * split * 14);
            ctx.rotate(s * split * 0.9);
            // 半截骨頭：骨幹＋末端兩顆骨節，斷口是鋸齒
            ctx.fillStyle = '#FFF8E1'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(0, -2.6); ctx.lineTo(s * 9, -2.6);
            ctx.arc(s * 11, -3.4, 3, Math.PI * (s > 0 ? 1.2 : -0.2), Math.PI * (s > 0 ? 0.4 : 0.6), s < 0);
            ctx.arc(s * 11, 3.4, 3, Math.PI * (s > 0 ? -0.4 : 1.4), Math.PI * (s > 0 ? 0.8 : 0.2), s < 0);
            ctx.lineTo(0, 2.6); ctx.lineTo(s * 2, 1); ctx.lineTo(0, -0.6); ctx.lineTo(s * 2, -1.8);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        // 裂開那一刻的白線
        if (k < 0.45) {
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.lineCap = 'round';
            for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.5, r0 = 6, r1 = 6 + k * 30; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 撕扯：鐮刀咬住的地方往拖動的反方向噴出幾條灰色碎布，邊飛邊轉
class TearEffect extends TimedEffect {
    constructor(h, a) {
        super({ x: h.x, y: h.y }, CHAIN_TEAR.time);
        this.bits = Array.from({ length: CHAIN_TEAR.shreds }, () => ({ a: a + randomInRange(-0.7, 0.7), s: randomInRange(18, 34), spin: randomInRange(-10, 10), w: randomInRange(5, 8) }));
    }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.lineJoin = 'round'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        for (const b of this.bits) {
            ctx.save();
            ctx.translate(x + Math.cos(b.a) * b.s * k, y + Math.sin(b.a) * b.s * k + k * k * 8);
            ctx.rotate(b.a + b.spin * k);
            ctx.fillStyle = '#9E9E9E';
            ctx.beginPath(); ctx.moveTo(-b.w / 2, -1.6); ctx.lineTo(b.w / 2, -2.2); ctx.lineTo(b.w / 2 - 1.5, 0); ctx.lineTo(b.w / 2, 2); ctx.lineTo(-b.w / 2, 1.6); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        // 撕開的那一道：一條白色的鋸齒
        if (k < 0.5) {
            ctx.globalAlpha = 1 - k * 2; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x - 7, y - 4); ctx.lineTo(x - 2, y + 2); ctx.lineTo(x + 2, y - 3); ctx.lineTo(x + 7, y + 3); ctx.stroke();
        }
        ctx.restore();
    }
}
// 擰鐮：鐮刀咬住的地方三道白弧繞著轉、越轉越緊
class TwistEffect extends TimedEffect {
    constructor(h) { super(h, SICKLE_TWIST.time); this.h = h; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, h = this.h, R = 18 * (1 - 0.6 * k), rot = k * Math.PI * 2.5;
        ctx.save();
        ctx.globalAlpha = 1 - k * 0.8; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
            const a = rot + i * Math.PI * 2 / 3;
            for (const [c, lw] of [[SHAPE_OUTLINE, 4.5], ['#FFFFFF', 2.2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(h.x, h.y, R, a, a + 1.4); ctx.stroke(); }
        }
        drawShaped('sickle', h.x, h.y, rot, 0);
        ctx.restore();
    }
}
// 繃鏈：鏈子一瞬間拉成一直線、整條發亮，兩邊炸出一道道白色裂紋，兩頭各一圈震波
class SnapEffect extends TimedEffect {
    constructor(p, h) { super(h, CHAIN_SNAP.time); this.p = p; this.h = h; this.seed = Math.random() * 100; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, p = this.p, h = this.h;
        const x0 = p.pos.x + CHAIN_HAND.x, y0 = p.pos.y + CHAIN_HAND.y, dx = h.x - x0, dy = h.y - y0, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        drawChain(ctx, x0, y0, h.x, h.y, 0, 1);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const n = Math.floor(d / 24);
        for (let i = 1; i < n; i++) {
            const t = i / n, s = (i % 2 ? 1 : -1) * (12 + 14 * k) * (0.6 + 0.4 * Math.sin(this.seed + i * 2.1)), cx = x0 + dx * t, cy = y0 + dy * t;
            for (const [c, lw] of [[SHAPE_OUTLINE, 4], ['#FFFFFF', 2]]) {
                ctx.strokeStyle = c; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.moveTo(cx - uy * 3 * Math.sign(s), cy + ux * 3 * Math.sign(s)); ctx.lineTo(cx - uy * s + ux * 4, cy + ux * s + uy * 4); ctx.lineTo(cx - uy * s * 1.4 - ux * 2, cy + ux * s * 1.4 - uy * 2); ctx.stroke();
            }
        }
        for (const [x, y] of [[x0, y0], [h.x, h.y]]) for (const [c, lw] of [[SHAPE_OUTLINE, 4], ['#ECEFF1', 2]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, 8 + k * 22, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
}
// 抽鐮：鐮刀拔出來舉高（放大），一刀往下劈，身後拖一道白色月牙
class RecutEffect extends TimedEffect {
    constructor(h) { super({ x: h.x, y: h.y }, SICKLE_RECUT.time); this.h = h; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, h = this.h, x = h.x, y = h.y, R = 30;
        const lift = k < 0.35 ? k / 0.35 : 1, chop = k < 0.35 ? 0 : Math.min(1, (k - 0.35) / 0.35);
        const a = -Math.PI * 0.85 + chop * Math.PI * 0.95;
        const sx = x + Math.cos(a) * R * lift, sy = y - 6 + Math.sin(a) * R * lift;
        ctx.save();
        if (chop > 0) {
            ctx.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3; ctx.lineCap = 'round';
            for (const [c, lw] of [[SHAPE_OUTLINE, 9], ['#FFFFFF', 5]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y - 6, R, -Math.PI * 0.85, a); ctx.stroke(); }
        }
        ctx.globalAlpha = 1 - Math.max(0, k - 0.75) / 0.25;
        ctx.translate(sx, sy); ctx.scale(1.6, 1.6);
        drawShaped('sickle', 0, 0, a + Math.PI / 2, 0);
        ctx.restore();
    }
}
// 繞斬：被勾的怪身邊半圈白色刀光（照你繞的方向掃過去），掃完牠身上兩道交叉的斬痕
class CircleSlashEffect extends TimedEffect {
    constructor(m, a, dir) { super(m.pos, CHAIN_CIRCLE.time); this.m = m; this.at = { x: m.pos.x, y: m.pos.y - 8 }; this.a0 = a - dir * Math.PI; this.dir = dir; this.R = (m.radius || 14) + 18; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.at, sweep = Math.min(1, k / 0.5), a1 = this.a0 + this.dir * Math.PI * sweep, tail = Math.max(0, sweep - 0.6);
        ctx.save();
        ctx.lineCap = 'round'; ctx.globalAlpha = 1 - Math.max(0, k - 0.5) / 0.5;
        const from = this.a0 + this.dir * Math.PI * tail;
        for (const [c, lw] of [[SHAPE_OUTLINE, 8], ['#FFFFFF', 4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, this.R, Math.min(from, a1), Math.max(from, a1)); ctx.stroke(); }
        if (k > 0.45) {
            const s = 12 * Math.min(1, (k - 0.45) / 0.15);
            for (const [c, lw] of [[SHAPE_OUTLINE, 5], ['#FFFFFF', 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 絞索：一圈鐵鏈套住被勾的怪往裡收，收到最緊時一圈白光
class NooseEffect extends TimedEffect {
    constructor(m, R0) { super(m.pos, CHAIN_NOOSE.time + 0.2); this.at = { x: m.pos.x, y: m.pos.y - 6 }; this.R0 = R0; }
    draw(ctx) {
        const N = CHAIN_NOOSE, t = Math.min(1, (this.duration - this.life) / N.time), { x, y } = this.at, R = this.R0 * (1 - N.shrink * t * t);
        ctx.save();
        if (t >= 1) ctx.globalAlpha = this.life / 0.2;
        const n = Math.max(8, Math.floor(Math.PI * 2 * R / LINK.gap)), spin = t * 1.5;
        for (let i = 0; i < n; i++) { const a = spin + i * Math.PI * 2 / n; drawLink(ctx, x + Math.cos(a) * R, y + Math.sin(a) * R, a + Math.PI / 2, i % 2, t > 0.7); }
        if (t >= 1) for (const [c, lw] of [[SHAPE_OUTLINE, 5], ['#FFFFFF', 2.5]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R + (1 - this.life / 0.2) * 16, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
    }
}
// 被勾的倒下：收回（迴旋鐮：直接甩向下一隻，不用等冷卻）
function releaseHook(h, p) {
    if (bl('returnSickle')) {
        const next = hookCandidate(p.pos);
        if (next) { h.slot = hookCount(next); h.m = next; h.state = 'fly'; h.slash = true; h.hit = new Set(); h.x = h.x || p.pos.x; spawnFloatText(h.x, h.y - 20, '迴旋鐮', '#B0BEC5', 12, 0.7, 'kusarigama'); return; }
    }
    h.state = 'back';
    h.hit = new Set();
}
// 甩鏈：被怪打中（踩到地上的毒這類沒有來源的不算），手上的鐵鏈繞身甩一圈，甩開最近的幾隻
function flingChain(source) {
    const p = gameState.player, r = rogueState(), C = CHAIN_FLING;
    if (!bl('chainFling') || !p || !source || worldTime - r.chainFlingAt < C.cd) return;
    r.chainFlingAt = worldTime;
    introduceOnce('chainFling', '甩鏈', '被打中時鐵鏈繞身甩一圈，把最近的怪甩開', SCHOOLS.kusarigama.color, 'chainFling');
    const near = [];
    monsterGrid.forEachTouching(p.pos, C.radius, m => { if (m.isAlive && !m.stealthed) near.push(m); });
    near.sort((a, b) => distanceSq(a.pos, p.pos) - distanceSq(b.pos, p.pos));
    const a0 = Math.random() * Math.PI * 2, dmg = chainDamage() * C.mult;
    for (const m of near.slice(0, flingCount())) {
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1;
        const turn = ((Math.atan2(dy, dx) - a0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        afterDelay(turn / (Math.PI * 2) * C.time, () => {
            if (!m.isAlive) return;
            m.takeDamage(dmg * hitMult(m));
            m.knockVel = { x: dx / d * C.push, y: dy / d * C.push };
        });
    }
    gameState.visualEffects.push(new ChainFlingEffect(p, a0));
    Sfx.play('click');
}
// 奪命鐮：鐮刀先繞刺客轉一整圈，轉到哪割到哪
function reaperSpin(p) {
    const R = chainLength(), dmg = chainDamage() * REAPER.mult, a0 = Math.random() * Math.PI * 2;
    monsterGrid.forEachTouching(p.pos, R, m => {
        if (!m.isAlive || m.stealthed) return;
        const dx = m.pos.x - p.pos.x, dy = m.pos.y - p.pos.y;
        const turn = ((Math.atan2(dy, dx) - a0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        afterDelay(turn / (Math.PI * 2) * REAPER.time, () => { if (m.isAlive) m.takeDamage(dmg * hitMult(m)); });
    });
    gameState.visualEffects.push(new ReaperSpinEffect(p, R, a0));
}
// 流星錘：被勾住的小怪甩起來繞著刺客轉，撞到的怪挨打
function swingFlail(h, p, L, dt) {
    const m = h.m, R = L * FLAIL.reach;
    h.ang += FLAIL.spin * dt;
    m.pos.x = p.pos.x + Math.cos(h.ang) * R; m.pos.y = p.pos.y + Math.sin(h.ang) * R;
    m.knockVel = null;
    const dmg = chainDamage() * FLAIL.mult;
    monsterGrid.forEachTouching(m.pos, FLAIL.hit, o => {
        if (!o.isAlive || o === m || o.stealthed || o.flailT > worldTime) return;
        o.flailT = worldTime + FLAIL.cd;
        o.takeDamage(dmg * hitMult(o));
        m.takeDamage(dmg * 0.5 * hitMult(m));
        const dx = o.pos.x - m.pos.x, dy = o.pos.y - m.pos.y, d = Math.hypot(dx, dy) || 1;
        o.knockVel = { x: dx / d * 180, y: dy / d * 180 };
        if (inView(o.pos)) spawnParticles(o.pos.x, o.pos.y, '#ECEFF1', 5, 90, 0.3, 3);
    });
}

// ---------- 飛行物的樣子 ----------
// 袖箭：細長的鋼針、菱形針頭，尾巴綁一小撮青色流蘇（我方不用紅），飛的時候拖一道青光
SHAPE_SPRITES.sleeveDart = {
    len: 20, wid: 7, spin: 0, streak: 14, streakColor: SLEEVE_COLOR,
    draw(g) {
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE; g.lineJoin = 'round';
        // 流蘇：三縷往後散開
        g.fillStyle = '#4DD0E1';
        g.beginPath(); g.moveTo(-5, 0); g.quadraticCurveTo(-9, -4, -12, -3.2); g.lineTo(-10.5, -0.6); g.quadraticCurveTo(-12.5, 0.8, -12, 3.2); g.quadraticCurveTo(-9, 4, -5, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#E0F7FA'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(-6, -0.4); g.lineTo(-10.5, -1.8); g.stroke();
        // 針身與尾端的銅環
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
        g.fillStyle = '#B0BEC5';
        g.beginPath(); g.rect(-5, -1, 10, 2); g.fill(); g.stroke();
        g.fillStyle = '#FFCA28';
        g.beginPath(); g.rect(-5.8, -1.8, 2, 3.6); g.fill(); g.stroke();
        // 菱形針頭，上緣一道亮
        g.fillStyle = '#ECEFF1';
        g.beginPath(); g.moveTo(4, -2.4); g.lineTo(11, 0); g.lineTo(4, 2.4); g.lineTo(5.2, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(5.5, -1); g.lineTo(9.5, -0.2); g.stroke();
    },
};
// 迴箭：同一支袖箭，針身外繞一圈青白的迴旋風痕、拖一道白光（一眼看得出是飛回來的那支）
SHAPE_SPRITES.returnDart = {
    len: 24, wid: 12, spin: 0, streak: 18, streakColor: '#E0F7FA',
    draw(g) {
        SHAPE_SPRITES.sleeveDart.draw(g);
        for (const [c, lw] of [[SHAPE_OUTLINE, 2.6], ['#E0F7FA', 1.3]]) {
            g.strokeStyle = c; g.lineWidth = lw;
            g.beginPath(); g.ellipse(-2, 0, 4, 5, 0, -Math.PI * 0.85, Math.PI * 0.85); g.stroke();
        }
    },
};
// 刀氣：一道往前凸的銀白月牙，刃口一條亮白、內緣一道淡青風痕，身後兩條短風線
SHAPE_SPRITES.bladeWave = {
    len: 34, wid: 60, spin: 0, streak: 0,
    draw(g) {
        g.lineJoin = 'round'; g.lineCap = 'round';
        for (const [c, lw, off] of [[SHAPE_OUTLINE, 2.6, 0], ['rgba(178,235,242,0.85)', 1.6, 0]]) {
            g.strokeStyle = c; g.lineWidth = lw;
            for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-15 + off, s * 9); g.lineTo(-9, s * 7); g.stroke(); }
        }
        g.fillStyle = '#CFD8DC'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(-8, -27); g.quadraticCurveTo(24, 0, -8, 27); g.quadraticCurveTo(4, 0, -8, -27); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(-4, -21); g.quadraticCurveTo(17, 0, -4, 21); g.stroke();
        g.strokeStyle = 'rgba(178,235,242,0.9)'; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(-6, -15); g.quadraticCurveTo(4, 0, -6, 15); g.stroke();
    },
};
// 火藥箭：袖箭的針身上綁一管深褐紙包的火藥、兩道金色紮線，尾端一根冒火星的引信
SHAPE_SPRITES.powderDart = {
    len: 22, wid: 10, spin: 0, streak: 14, streakColor: SLEEVE_POWDER.fire,
    draw(g) {
        SHAPE_SPRITES.sleeveDart.draw(g);
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE; g.lineJoin = 'round';
        // 火藥管：圓筒，上半亮、下半暗、兩端圓蓋
        g.fillStyle = SLEEVE_POWDER.paper;
        g.beginPath(); g.roundRect(-4, -3.2, 7, 6.4, 1.6); g.fill();
        g.fillStyle = SLEEVE_POWDER.paperLight; g.fillRect(-3.4, -2.6, 5.8, 1.6);
        g.fillStyle = SLEEVE_POWDER.paperDark; g.fillRect(-3.4, 1.2, 5.8, 1.4);
        g.beginPath(); g.roundRect(-4, -3.2, 7, 6.4, 1.6); g.stroke();
        g.strokeStyle = SLEEVE_POWDER.fire; g.lineWidth = 1;
        g.beginPath(); g.moveTo(-1.5, -3.2); g.lineTo(-1.5, 3.2); g.moveTo(1, -3.2); g.lineTo(1, 3.2); g.stroke();
        // 引信：從管尾彎出去，尾端燒著（火星另外每格冒，見 updateFlyBlades）
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(-4, -2); g.quadraticCurveTo(-7, -5, -9, -4.5); g.stroke();
        g.strokeStyle = SLEEVE_POWDER.paperLight; g.lineWidth = 1;
        g.beginPath(); g.moveTo(-4, -2); g.quadraticCurveTo(-7, -5, -9, -4.5); g.stroke();
        g.fillStyle = SLEEVE_POWDER.fire; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, rr = i % 2 ? 1.2 : 2.6; g.lineTo(-9 + Math.cos(a) * rr, -4.5 + Math.sin(a) * rr); }
        g.closePath(); g.fill(); g.stroke();
    },
};
// 鐮刀：木柄、銅箍，柄頭橫著一片彎刃（刃背厚、刃口一道亮線），柄尾一個鐵環連鐵鏈
SHAPE_SPRITES.sickle = {
    len: 26, wid: 22, spin: 0, streak: 0,
    draw(g) {
        g.lineWidth = 1.6; g.strokeStyle = SHAPE_OUTLINE; g.lineJoin = 'round';
        g.beginPath(); g.arc(-11, 0, 2.2, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#8D6E63';
        g.beginPath(); g.rect(-9, -1.8, 15, 3.6); g.fill(); g.stroke();
        g.strokeStyle = '#BCAAA4'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(-8, -0.8); g.lineTo(5, -0.8); g.stroke();
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
        g.fillStyle = '#FFCA28';
        g.beginPath(); g.rect(4, -2.6, 2.6, 5.2); g.fill(); g.stroke();
        g.fillStyle = '#CFD8DC';
        g.beginPath(); g.moveTo(6, -2); g.bezierCurveTo(10, -6, 10, -11, 4, -12.5); g.bezierCurveTo(8, -9, 7, -5.5, 3.5, -2); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(4.8, -11.2); g.bezierCurveTo(7.6, -8.6, 7.2, -5.6, 4.6, -3); g.stroke();
    },
};

// ---------- 特效 ----------
// 千刃：那隻身上一道道刀痕同時亮起來，炸成一圈銀光往外擴
class ThousandBladesEffect extends TimedEffect {
    constructor(pos, r) { super(pos, 0.35); this.r = r; this.a0 = Math.random() * Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.r * (0.6 + 1.6 * k);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(getGlowSprite('#ECEFF1'), x - R, y - R, R * 2, R * 2);
        ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            const a = this.a0 + i * Math.PI / 3, r0 = this.r * 0.3 * (1 - k), r1 = R;
            for (const [col, w] of [[SHAPE_OUTLINE, 5], ['#FFFFFF', 2.2]]) {
                ctx.strokeStyle = col; ctx.lineWidth = w;
                ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 風暴眼：旋風往外炸開 —— 一圈銀白的旋流往外擴，十二道彎刀光沿著圈甩出去
const STORM_EYE_ARCS = 12;
class StormEyeEffect extends TimedEffect {
    constructor(pos, r) { super(pos, 0.45); this.r = r; this.a0 = Math.random() * Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.r * (0.3 + 0.7 * (1 - (1 - k) ** 2));
        ctx.save();
        ctx.globalAlpha = 0.5 * (1 - k);
        ctx.fillStyle = '#ECEFF1';
        ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1 - k;
        ctx.lineCap = 'round';
        for (let i = 0; i < STORM_EYE_ARCS; i++) {
            const a = this.a0 + i * Math.PI * 2 / STORM_EYE_ARCS + k * 1.5;
            for (const [col, w] of [[SHAPE_OUTLINE, 6], ['#FFFFFF', 2.5]]) {
                ctx.strokeStyle = col; ctx.lineWidth = w;
                ctx.beginPath(); ctx.arc(x, y, R, a, a + 0.32); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 齊射：手腕前一道扇形青光（袖箭從機括彈出去的那一下）
class VolleyFlashEffect extends TimedEffect {
    constructor(pos, a, half) { super(pos, 0.16); this.a = a; this.half = half; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 26 + 30 * k;
        ctx.save();
        ctx.globalAlpha = 0.55 * (1 - k);
        ctx.fillStyle = SLEEVE_COLOR;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, this.a - this.half, this.a + this.half); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#E0F7FA'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, R, this.a - this.half, this.a + this.half); ctx.stroke();
        ctx.restore();
    }
}
// 甩鏈：手上的鐵鏈從腳邊往外甩成一圈（鏈頭繞一整圈、圈越甩越大），鏈頭後面拖一道淡銀的弧光，甩完散掉
const FLING_FX = { start: 16, trail: 2.2, glow: '#ECEFF1', glowW: 10, glowAlpha: 0.35, fade: 0.12 };
class ChainFlingEffect extends TimedEffect {
    constructor(owner, a0) { super(owner.pos, CHAIN_FLING.time + FLING_FX.fade); this.owner = owner; this.a0 = a0; }
    draw(ctx) {
        const C = CHAIN_FLING, F = FLING_FX, t = Math.min(1, (this.duration - this.life) / C.time), fade = this.life < F.fade ? this.life / F.fade : 1;
        const { x, y } = this.owner.pos, R = F.start + (C.radius - F.start) * Math.sqrt(t), a = this.a0 + t * Math.PI * 2;
        const from = Math.max(this.a0, a - F.trail - t * Math.PI * 2 * 0.4);
        ctx.save();
        ctx.globalAlpha = F.glowAlpha * fade;
        ctx.lineCap = 'round'; ctx.strokeStyle = F.glow; ctx.lineWidth = F.glowW;
        ctx.beginPath(); ctx.arc(x, y, R, from, a); ctx.stroke();
        ctx.globalAlpha = fade;
        drawLinkArc(ctx, x, y, R, from, a);
        ctx.restore();
    }
}
// 奪命鐮：鐮刀繞刺客飛一整圈，身後拖一道銀色的弧光
class ReaperSpinEffect extends TimedEffect {
    constructor(owner, r, a0) { super(owner.pos, REAPER.time + 0.15); this.owner = owner; this.r = r; this.a0 = a0; }
    draw(ctx) {
        const t = Math.min(1, (this.duration - this.life) / REAPER.time), fade = this.life < 0.15 ? this.life / 0.15 : 1;
        const { x, y } = this.owner.pos, a = this.a0 + t * Math.PI * 2;
        ctx.save();
        ctx.globalAlpha = 0.45 * fade;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 14;
        ctx.beginPath(); ctx.arc(x, y, this.r, Math.max(this.a0, a - 1.6), a); ctx.stroke();
        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, this.r, Math.max(this.a0, a - 0.8), a); ctx.stroke();
        drawChain(ctx, x, y - 6, x + Math.cos(a) * this.r, y + Math.sin(a) * this.r, 0);
        drawShaped('sickle', x + Math.cos(a) * this.r, y + Math.sin(a) * this.r, a + Math.PI / 2, 0);
        ctx.restore();
    }
}

// 抖鏈：鐵鏈上一個鼓起來的白色波峰從手上衝向鐮刀（端點跟著主角和鐮刀走），波峰前後拖兩道速度線
class ChainWaveEffect extends TimedEffect {
    constructor(p, h, travel) { super(p.pos, travel); this.p = p; this.h = h; }
    draw(ctx) {
        const W = CHAIN_WAVE, x0 = this.p.pos.x + CHAIN_HAND.x, y0 = this.p.pos.y + CHAIN_HAND.y, dx = this.h.x - x0, dy = this.h.y - y0, d = Math.hypot(dx, dy) || 1;
        const ux = dx / d, uy = dy / d, nx = -uy, ny = ux, s = (1 - this.life / this.duration) * d, N = 12;
        const side = o => {
            const pts = [];
            for (let i = 0; i <= N; i++) {
                const u = s - W.len + (i / N) * W.len * 2;
                if (u < 0 || u > d) continue;
                const k = Math.sin(Math.PI * i / N) * W.hump * o;
                pts.push([x0 + ux * u + nx * k, y0 + uy * u + ny * k]);
            }
            return pts;
        };
        const arcs = [side(1), side(-1)];
        if (arcs[0].length < 2) return;
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.globalAlpha = 0.7;
        ctx.drawImage(getGlowSprite('#ECEFF1'), x0 + ux * s - 22, y0 + uy * s - 22, 44, 44);
        ctx.globalAlpha = 1;
        for (const [col, lw] of [[SHAPE_OUTLINE, 7], ['#FFFFFF', 3.5]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            for (const pts of arcs) {
                ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
                for (const q of pts.slice(1)) ctx.lineTo(q[0], q[1]);
                ctx.stroke();
            }
        }
        ctx.strokeStyle = '#ECEFF1'; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.8;
        for (const o of [-1, 1]) {
            const bx = x0 + ux * (s - W.len * 1.2) + nx * o * W.hump * 1.4, by = y0 + uy * (s - W.len * 1.2) + ny * o * W.hump * 1.4;
            ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - ux * 14, by - uy * 14); ctx.stroke();
        }
        ctx.restore();
    }
}
// 傳染：一團綠毒液沿著拋物線甩到身邊那隻身上，後面拖一條細線
class VenomArcEffect extends TimedEffect {
    constructor(a, b) { super(a, 0.35); this.b = { ...b }; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, { b } = this, h = 26;
        const at = t => [x + (b.x - x) * t, y + (b.y - y) * t - Math.sin(t * Math.PI) * h];
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) { const [px, py] = at(Math.max(0, k - 0.4) + Math.min(k, 0.4) * i / 10); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.stroke();
        ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 2;
        ctx.stroke();
        const [hx, hy] = at(k);
        ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 毒爆：那隻身上的毒鼓成一顆綠泡泡，破掉時毒液往外噴成一圈水滴、地上留一圈毒漬
const TOXIC_DROPS = 9;
// 毒爆的樣子：先鼓起來（前 swell 比例的時間），再炸成一圈正圓往外推到半徑（ease 次方的減速曲線）；判定照同一條曲線延後
const TOXIC_FX = { time: 0.5, swell: 0.3, ease: 2 };
class ToxicBurstEffect extends TimedEffect {
    constructor(pos, R) { super(pos, TOXIC_FX.time); this.R = R; this.spin = Math.random() * 6; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = this.R, S = TOXIC_FX.swell;
        ctx.save();
        if (k < S) {
            const s = 8 + 14 * (k / S);
            ctx.fillStyle = PLAGUE_MID; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(x, y - 6, s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.beginPath(); ctx.ellipse(x - s * 0.35, y - 6 - s * 0.4, s * 0.3, s * 0.16, -0.5, 0, Math.PI * 2); ctx.fill();
        } else {
            const t = (k - S) / (1 - S), r = R * (1 - Math.pow(1 - t, TOXIC_FX.ease));
            ctx.globalAlpha = 1 - t;
            ctx.fillStyle = 'rgba(85, 139, 47, 0.35)';
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.5;
            for (let i = 0; i < TOXIC_DROPS; i++) {
                const a = this.spin + i / TOXIC_DROPS * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
                const px = x + dx * r, py = y + dy * r - Math.sin(t * Math.PI) * 14;
                // 水滴：圓圓的頭朝外飛，尖尾巴拖在後面
                const hr = 4, a0 = Math.atan2(dy, dx);
                ctx.fillStyle = i % 2 ? POISON_GREEN : POISON_BUBBLE;
                ctx.beginPath(); ctx.moveTo(px - dx * 10, py - dy * 10); ctx.arc(px, py, hr, a0 - Math.PI * 0.6, a0 + Math.PI * 0.6); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }
}
// 畫地為牢：圈起來的那片地閃一下綠光，沿著圈長出一根根毒綠柵欄、頂上一條橫桿，像一座牢籠
const CAGE_BAR_EVERY = 3, CAGE_BAR_H = 34;
const PLAGUE_MID = '#9CCC65', PLAGUE_LIGHT = '#DCEDC8';
class CageEffect extends TimedEffect {
    constructor(poly) { super(poly[0], 1); this.poly = poly; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, P = this.poly, rise = Math.min(1, k / 0.25), h = CAGE_BAR_H * (1 - (1 - rise) ** 2);
        ctx.save();
        ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
        ctx.fillStyle = `rgba(118, 255, 3, ${0.3 * (1 - k)})`;
        ctx.beginPath(); P.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.fill();
        ctx.lineCap = 'round';
        const bars = P.filter((_, i) => i % CAGE_BAR_EVERY === 0);
        // 柵欄：深綠描邊、亮綠桿身；頂上一條橫桿把它們連起來
        for (const [col, lw] of [[SHAPE_OUTLINE, 7], [PLAGUE_MID, 3.5]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            for (const q of bars) { ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - h); ctx.stroke(); }
            ctx.beginPath(); bars.forEach((q, i) => i ? ctx.lineTo(q.x, q.y - h) : ctx.moveTo(q.x, q.y - h)); ctx.closePath(); ctx.stroke();
        }
        ctx.fillStyle = PLAGUE_LIGHT; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        for (const q of bars) { ctx.beginPath(); ctx.arc(q.x, q.y - h, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        ctx.restore();
    }
}

// ---------- 畫面：脫身、伏擊、袖箭、旋風、鎖鐮、毒跡 ----------
// 腳下：脫身時一圈淡紫的倒數環（怪還要多久才找回你，一眼看得到）。畫在主角身體之前
function drawRogueHeroUnder(ctx, p) {
    const r = rogueState();
    if (!slipping()) return;
    const x = p.pos.x, y = p.pos.y + p.imageHeight * 0.32, R = 24;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = 'rgba(20, 10, 40, 0.8)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = STEALTH_COLOR; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const k = Math.max(0, Math.min(1, r.slipT / r.slipMax));
    ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.45, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
    ctx.restore();
}
// 身體畫完之後：手腕上裝好的袖箭排成一把扇子插在背後（裝滿時亮起來）；伏擊備好時頭上一把金匕首、金色虛線指向目標
// 袖箭扇：從 FAN_FROM 到 FAN_TO 弧度（頭頂上方的半圈），支數多時擠密一點
const DART_FAN = { from: -Math.PI * 0.85, to: -Math.PI * 0.15, r: 24, max: 0.32 };
function drawRogueHud(ctx, p) {
    const r = rogueState();
    if (r.loaded > 0 || (schoolLearned('sleevebow') && r.loadT > 0)) drawDartFan(ctx, p, r);
    if (!r.ambush) return;
    const t = r.targets.find(m => m.isAlive);
    if (slipping() && t) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = ROGUE_MARK_COLOR; ctx.lineWidth = 2; ctx.setLineDash([6, 7]); ctx.lineDashOffset = -worldTime * 30;
        const dx = t.pos.x - p.pos.x, dy = t.pos.y - p.pos.y, d = Math.hypot(dx, dy) || 1, end = Math.max(0, d - Math.max(16, t.imageWidth * 0.45));
        ctx.beginPath(); ctx.moveTo(p.pos.x + dx / d * 20, p.pos.y + dy / d * 20); ctx.lineTo(p.pos.x + dx / d * end, p.pos.y + dy / d * end); ctx.stroke();
        ctx.restore();
    }
    const icon = getIconImage('ambush');
    if (icon) {
        const s = 26 + 2 * Math.sin(worldTime * 6), top = p.pos.y - p.imageHeight * 0.5 - s - (r.loaded > 0 ? 14 : 0);
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.drawImage(getGlowSprite(ROGUE_MARK_COLOR), p.pos.x - s, top - s / 2, s * 2, s * 2);
        ctx.globalAlpha = 1;
        ctx.drawImage(icon, p.pos.x - s / 2, top, s, s);
        ctx.restore();
    }
}
function drawDartFan(ctx, p, r) {
    const cap = sleeveCap(), x = p.pos.x, y = p.pos.y - p.imageHeight * 0.18, F = DART_FAN;
    const span = F.to - F.from, gap = Math.min(F.max, span / Math.max(1, cap - 1)), from = (F.from + F.to) / 2 - gap * (cap - 1) / 2;
    const full = r.loaded >= cap;
    ctx.save();
    if (full) {
        ctx.globalAlpha = 0.45 + 0.15 * Math.sin(worldTime * 10);
        ctx.drawImage(getGlowSprite(SLEEVE_COLOR), x - 34, y - 46, 68, 52);
    }
    for (let i = 0; i < cap; i++) {
        const a = from + i * gap, have = i < r.loaded;
        if (!have && i > r.loaded) continue;
        // 正在裝的那一支：半透明、慢慢浮現
        ctx.globalAlpha = have ? 1 : 0.35;
        drawShaped('sleeveDart', x + Math.cos(a) * F.r, y + Math.sin(a) * F.r, a, 0);
    }
    ctx.restore();
}
// 毒跡：一條深綠描邊、亮綠芯的毒液帶，越舊越淡；繞回去疊深的那段更粗、顏色更濃。上面冒幾顆毒泡
const TRAIL_BUBBLE_EVERY = 4;
// 毒跡的半寬（畫的外緣就是碰得到的範圍）：第 1 層 TRAIL.width，疊深一層粗一截；TRAIL_CORE 是亮綠芯占的寬度
const TRAIL_LV_WIDTH = [0, 1, 1.2, 1.4], TRAIL_CORE = 0.37;
function trailHalf(lv) { return TRAIL.width * TRAIL_LV_WIDTH[lv]; }
const TRAIL_LV_CORE = [null, 'rgba(156, 204, 101, ', 'rgba(118, 255, 3, ', 'rgba(204, 255, 144, '];
function drawTrail(ctx) {
    const r = rogueState();
    drawTrailPts(ctx, r.trail);
    drawTrailPts(ctx, r.shadeTrail);
}
function drawTrailPts(ctx, T) {
    const life = trailLife();
    if (T.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < T.length; i++) {
            const a = T[i - 1], b = T[i];
            if (Math.hypot(b.x - a.x, b.y - a.y) > TRAIL.gap * 3) continue;
            const fade = Math.max(0, 1 - (worldTime - b.t) / life), lv = b.lv;
            ctx.lineWidth = trailHalf(lv) * 2 * (pass ? TRAIL_CORE : 1);
            ctx.strokeStyle = pass ? TRAIL_LV_CORE[lv] + (0.35 * fade * (0.8 + 0.2 * lv)).toFixed(3) + ')' : 'rgba(27, 94, 32, ' + (0.45 * fade * (0.8 + 0.2 * lv)).toFixed(3) + ')';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
    }
    ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.2;
    for (let i = 0; i < T.length; i += Math.max(1, TRAIL_BUBBLE_EVERY - T[i].lv + 1)) {
        const q = T[i], ph = (worldTime * 0.8 + i * 0.37) % 1, age = (worldTime - q.t) / life;
        ctx.globalAlpha = Math.max(0, 1 - age) * (1 - ph);
        ctx.beginPath(); ctx.arc(q.x + Math.sin(i) * 6, q.y - ph * 14, 2 + ph * 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
// 毒沼：一灘不規則的深綠毒液（深色描邊、亮綠的芯、一道白色反光），上面的毒泡鼓起來再破成一圈；剛冒出來時從小漲大，快乾時淡掉
// 一灘毒沼現在多大：冒出來的 rise 秒從 POOL_FROM 倍漲到 r；邊緣的起伏 POOL_WAVES（畫的輪廓和碰得到的範圍都讀這兩個）
const POOL_BUBBLES = 3, POOL_FROM = 0.3, POOL_WAVES = [[3, 0.2], [5, 0.1]], POOL_FILL = 'rgba(46, 125, 50, 0.6)', POOL_CORE = 'rgba(118, 255, 3, 0.35)';
function poolRadius(o) { return VENOM_POOL.r * (POOL_FROM + (1 - POOL_FROM) * Math.min(1, (o.life - o.t) / VENOM_POOL.rise)); }
function poolEdge(o) { return wavyEdge(o.seed, POOL_WAVES); }
function drawVenomPools(ctx) {
    const P = VENOM_POOL;
    for (const o of rogueState().pools) {
        if (!inView(o)) continue;
        const R = poolRadius(o), edge = poolEdge(o);
        ctx.save();
        ctx.globalAlpha = Math.min(1, o.t / P.fade);
        traceBlob(ctx, o, R, edge); ctx.fillStyle = POOL_FILL; ctx.fill(); ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 2; ctx.stroke();
        traceBlob(ctx, o, R, edge, 0.62); ctx.fillStyle = POOL_CORE; ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(o.x - R * 0.3, o.y - R * 0.18, R * 0.3, R * 0.1, -0.2, Math.PI * 1.1, Math.PI * 1.8); ctx.stroke();
        for (let i = 0; i < POOL_BUBBLES; i++) {
            const ph = (worldTime * 1.1 + i / POOL_BUBBLES + o.seed) % 1, bx = o.x + Math.cos(o.seed + i * 2.1) * R * 0.5, by = o.y + Math.sin(o.seed + i * 2.1) * R * 0.5;
            ctx.lineWidth = 1.2; ctx.strokeStyle = POISON_BUBBLE_EDGE;
            if (ph < 0.8) { ctx.fillStyle = POISON_BUBBLE; ctx.beginPath(); ctx.arc(bx, by, 1.5 + ph * 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
            else { ctx.strokeStyle = POISON_BUBBLE; ctx.beginPath(); ctx.arc(bx, by, 5 + (ph - 0.8) * 25, 0, Math.PI * 2); ctx.stroke(); }
        }
        ctx.restore();
    }
}
// 腐蝕（稀有）：站在毒跡上的怪身上往下滴綠色毒液
function drawCorrode(ctx, m) {
    const x = m.pos.x, y = m.pos.y, w = (m.imageWidth || 30) * 0.35;
    ctx.save();
    ctx.fillStyle = POISON_GREEN; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
        const ph = (worldTime * 1.4 + i / 3 + (m.pos.x % 1)) % 1, dx = (i - 1) * w * 0.7, dy = -m.imageHeight * 0.2 + ph * m.imageHeight * 0.5;
        ctx.globalAlpha = 1 - ph * 0.6;
        ctx.beginPath(); ctx.moveTo(x + dx, y + dy - 4); ctx.quadraticCurveTo(x + dx + 3, y + dy + 1, x + dx, y + dy + 3); ctx.quadraticCurveTo(x + dx - 3, y + dy + 1, x + dx, y + dy - 4); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}
// 旋風的範圍：地上一圈慢慢轉的淡色虛線（看得出圈多大、跟著怪數長大）
function drawWhirlGround(ctx, p, r) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = bladeStorm() ? '#FFD54F' : '#ECEFF1'; ctx.lineWidth = 2;
    ctx.setLineDash([10, 9]); ctx.lineDashOffset = -r.bladeSpin * 12;
    ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, r.bladeR, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
}
// 地上：毒跡、旋風的範圍（怪和刺客畫在它們上面）
function drawRogueGround(ctx) {
    const r = rogueState(), p = gameState.player;
    drawTrail(ctx);
    drawVenomGround(ctx);
    drawVenomPools(ctx);
    if (r.boxes.length) drawBoxes(ctx, r);
    if (p && r.shadeAt) drawShade(ctx, p, r);
    if (p && r.bladeR > 0) drawWhirlGround(ctx, whirlHost(p), r);
    if (p) drawBladeGround(ctx, r);
}
// 殘影：刺客的身影留在原地，腳下一圈紫光、身上往上飄紫煙，慢慢淡掉（追丟的怪在砍它）
function drawAfterimage(ctx, a) {
    const p = gameState.player, k = Math.max(0, Math.min(1, a.life / AFTERIMAGE_FADE)), w = p.imageWidth, h = p.imageHeight;
    ctx.save();
    ctx.globalAlpha = 0.6 * k;
    ctx.drawImage(getGlowSprite(STEALTH_DARK), a.pos.x - w * 0.8, a.pos.y - h * 0.2, w * 1.6, h * 0.8);
    ctx.globalAlpha = 0.45 * k;
    ctx.drawImage(getGlowSprite(STEALTH_COLOR), a.pos.x - w * 0.6, a.pos.y - h * 0.6, w * 1.2, h * 1.2);
    // 身影一閃一閃（像訊號不穩），每閃一次往旁邊偏一點
    const flick = 0.85 + 0.15 * Math.sin(worldTime * 18), jitter = Math.sin(worldTime * 23) * 1.5;
    ctx.globalAlpha = AFTERIMAGE_ALPHA * k * flick;
    ctx.drawImage(getSprite(p.image, w, h, AFTERIMAGE_TINT, AFTERIMAGE_TINT_STRENGTH, a.face < 0), a.pos.x - w / 2 + jitter, a.pos.y - h / 2, w, h);
    // 身上往上飄、往外散的紫煙（每縷錯開時間）
    ctx.fillStyle = STEALTH_COLOR;
    for (let i = 0; i < 5; i++) {
        const ph = (worldTime * 0.9 + i / 5) % 1;
        ctx.globalAlpha = k * 0.55 * (1 - ph);
        ctx.beginPath(); ctx.arc(a.pos.x + Math.sin(i * 2.4 + worldTime) * w * 0.25, a.pos.y + h * 0.2 - ph * h * 0.8, 3 + ph * 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}
// 追丟的怪頭上：淡紫色問號，深色描邊，上下浮動
function drawLostMark(ctx, m) {
    const x = m.pos.x, y = m.pos.y - m.imageHeight * 0.55 - 6 + Math.sin(worldTime * 6 + m.pos.x) * LOST_MARK_BOB;
    ctx.font = `900 ${LOST_MARK_SIZE}px ${CANVAS_FONT_FAMILY}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 5; ctx.strokeStyle = TEXT_OUTLINE;
    ctx.strokeText('?', x, y);
    ctx.fillStyle = STEALTH_COLOR;
    ctx.fillText('?', x, y);
}
// 彎刀：刀柄（纏布、銅護手）連一片往後彎的寬刃，刃背厚、刃口一道亮線；朝 +x 畫，刃彎向 -y
function drawScimitar(ctx, x, y, a, gold) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.lineWidth = 2; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineJoin = 'round';
    ctx.fillStyle = '#4E342E';
    ctx.beginPath(); ctx.rect(-13, -2, 7, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFCA28';
    ctx.beginPath(); ctx.rect(-6.5, -4.5, 2.5, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = gold ? '#FFE57F' : '#ECEFF1';
    ctx.beginPath(); ctx.moveTo(-4, -2.5); ctx.bezierCurveTo(4, -3, 11, -6, 15, -12); ctx.bezierCurveTo(14, -4, 8, 2.5, -4, 2.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = gold ? '#FFF8E1' : '#90A4AE'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-3, 0.5); ctx.bezierCurveTo(5, 0, 10, -3, 13.5, -9); ctx.stroke();
    ctx.restore();
}
// 旋風：兩把彎刀繞著刺客轉，身後各拖一道越來越淡的弧光（刀暴時換成金色）
const WHIRL_TRAIL = { segs: 10, seg: 0.17, width: 9, alpha: 0.4 };
function drawWhirl(ctx, p, r) {
    const R = r.bladeR, gold = bladeStorm(), col = gold ? '#FFD54F' : '#ECEFF1', x = p.pos.x, y = p.pos.y;
    ctx.save();
    ctx.lineCap = 'round';
    for (let b = 0; b < 2; b++) {
        const a = r.bladeSpin + b * Math.PI;
        for (let i = 0; i < WHIRL_TRAIL.segs; i++) {
            const k = i / WHIRL_TRAIL.segs;
            ctx.globalAlpha = WHIRL_TRAIL.alpha * (1 - k);
            ctx.strokeStyle = col; ctx.lineWidth = WHIRL_TRAIL.width * (1 - k * 0.7);
            ctx.beginPath(); ctx.arc(x, y, R, a - (i + 1) * WHIRL_TRAIL.seg, a - i * WHIRL_TRAIL.seg); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        drawScimitar(ctx, x + Math.cos(a) * R, y + Math.sin(a) * R, a + Math.PI / 2, gold);
    }
    ctx.restore();
}
// 餘刃的殘影：一把半透明的彎刀在原地繼續轉，身後一道淡藍灰的弧光，地上一圈虛線標出割得到的範圍；快沒時淡掉
const ECHO_COLOR = '#B0BEC5';
function drawBladeEchoes(ctx, r) {
    const E = BLADE_ECHO;
    for (const o of r.echoes) {
        if (!inView(o)) continue;
        const a = o.spin, fade = E.alpha * Math.min(1, o.t / E.fade);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.globalAlpha = fade * 0.6;
        ctx.strokeStyle = ECHO_COLOR; ctx.lineWidth = 1.5; ctx.setLineDash([4, 6]);
        ctx.beginPath(); ctx.arc(o.x, o.y, o.R, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < E.trail; i++) {
            const k = i / E.trail;
            ctx.globalAlpha = fade * 0.7 * (1 - k);
            ctx.strokeStyle = ECHO_COLOR; ctx.lineWidth = WHIRL_TRAIL.width * (1 - k * 0.7);
            ctx.beginPath(); ctx.arc(o.x, o.y, o.R, a - (i + 1) * WHIRL_TRAIL.seg, a - i * WHIRL_TRAIL.seg); ctx.stroke();
        }
        ctx.globalAlpha = fade;
        drawScimitar(ctx, o.x + Math.cos(a) * o.R, o.y + Math.sin(a) * o.R, a + Math.PI / 2, false);
        ctx.restore();
    }
}
// 刀痕：身上一道道交錯的刀口（白芯深色描邊，最多畫 SCAR_DRAW 道），疊滿時刀口變金、發光
const SCAR_DRAW = 6;
function drawScars(ctx, m, cap) {
    const n = Math.min(m.scar, SCAR_DRAW), w = (m.imageWidth || 30) * 0.32, cy = m.pos.y - (m.imageHeight || 30) * 0.1, full = m.scar >= cap;
    ctx.save();
    if (full) {
        ctx.globalAlpha = 0.6;
        ctx.drawImage(getGlowSprite('#FFD54F'), m.pos.x - w * 1.6, cy - w * 1.6, w * 3.2, w * 3.2);
        ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
        const ox = (i - (n - 1) / 2) * w * 0.38, oy = (i % 2 ? 1 : -1) * w * 0.12, tilt = i % 2 ? 0.8 : -0.8, L = w * 0.42;
        const dx = Math.cos(tilt) * L, dy = Math.sin(tilt) * L;
        for (const [col, lw] of [[SHAPE_OUTLINE, 4], [full ? '#FFE57F' : '#FFFFFF', 1.8]]) {
            ctx.strokeStyle = col; ctx.lineWidth = lw;
            ctx.beginPath(); ctx.moveTo(m.pos.x + ox - dx, cy + oy - dy); ctx.lineTo(m.pos.x + ox + dx, cy + oy + dy); ctx.stroke();
        }
    }
    ctx.restore();
}
// 旋風割到的那一下：怪身上閃一道短弧刀光
function drawCut(ctx, c) {
    const m = c.m, k = 1 - c.life / BLADE_CUT_LIFE, R = Math.max(12, (m.imageWidth || 30) * 0.4);
    ctx.save();
    ctx.globalAlpha = 1 - k;
    ctx.lineCap = 'round';
    for (const [col, lw] of [[SHAPE_OUTLINE, 5], ['#FFFFFF', 2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(m.pos.x, m.pos.y, R, c.a, c.a + 1.2 * Math.min(1, k * 3 + 0.3)); ctx.stroke();
    }
    ctx.restore();
}
// 鐵鏈的形狀：手到鐮刀一條往下垂 sag 的二次曲線（畫法和掃鏈的判定共用）
function chainCurve(x0, y0, x1, y1, sag) {
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + sag;
    return t => ({ x: (1 - t) ** 2 * x0 + 2 * (1 - t) * t * mx + t * t * x1, y: (1 - t) ** 2 * y0 + 2 * (1 - t) * t * my + t * t * y1 });
}
function segmentDistSq(q, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y, len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.y - a.y) * vy) / len)) : 0;
    return (q.x - a.x - vx * t) ** 2 + (q.y - a.y - vy * t) ** 2;
}
function drawChain(ctx, x0, y0, x1, y1, sag, glow = 0) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
    if (d < 4) return;
    const n = Math.max(2, Math.floor(d / LINK.gap)), mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + sag, at = chainCurve(x0, y0, x1, y1, sag);
    ctx.save();
    if (glow > 0) {
        ctx.globalAlpha = 0.35 * glow;
        ctx.strokeStyle = '#E0F7FA'; ctx.lineWidth = KUSARI.width * 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1); ctx.stroke();
        ctx.globalAlpha = 1;
    }
    for (let i = 0; i <= n; i++) {
        const q = at(i / n), q2 = at(Math.min(1, (i + 0.5) / n));
        drawLink(ctx, q.x, q.y, Math.atan2(q2.y - q.y, q2.x - q.x), i % 2, glow > 0.5);
    }
    ctx.restore();
}
// 一節鏈環：平放的（橢圓）和側立的（短粗線）輪流
function drawLink(ctx, x, y, a, side, bright) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    if (side) {
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = LINK.side; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-LINK.rx, 0); ctx.lineTo(LINK.rx, 0); ctx.stroke();
        ctx.strokeStyle = '#90A4AE'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-LINK.rx + 1, 0); ctx.lineTo(LINK.rx - 1, 0); ctx.stroke();
    } else {
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = LINK.outline;
        ctx.beginPath(); ctx.ellipse(0, 0, LINK.rx, LINK.ry, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = bright ? '#ECEFF1' : '#B0BEC5'; ctx.lineWidth = 1.6;
        ctx.stroke();
    }
    ctx.restore();
}
// 沿著圓弧（圓心 x,y、半徑 r、從 a0 到 a1）排一串鏈環
function drawLinkArc(ctx, x, y, r, a0, a1) {
    const n = Math.max(2, Math.floor((a1 - a0) * r / LINK.gap));
    for (let i = 0; i <= n; i++) {
        const a = a0 + (a1 - a0) * i / n;
        drawLink(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r, a + Math.PI / 2, i % 2, true);
    }
}
// 絆鏈：被絆住的怪腳邊橫著一截垂下來的鐵鏈
function drawTrip(ctx, m) {
    const w = Math.max(11, (m.imageWidth || 30) * 0.34), y = m.pos.y + (m.radius || 10) * 0.7;
    drawChain(ctx, m.pos.x - w, y, m.pos.x + w, y, 6);
}
// 鎖鐮：手（CHAIN_HAND，相對主角腳下中心）到鐮刀一條鐵鏈；勾住時鐮刀插在怪身上，鏈子越拉直越亮、垂得越少
const CHAIN_SAG = 26, CHAIN_GLOW_FROM = 0.75, CHAIN_HAND = { x: 8, y: -6 };
function drawHooks(ctx, p, r) {
    const L = chainLength(), hx = p.pos.x + CHAIN_HAND.x, hy = p.pos.y + CHAIN_HAND.y;
    for (const h of r.hooks) {
        if (h.state === 'hooked' && h.m.isAlive) {
            const pull = chainPull(p, h.m, L), glow = Math.max(0, (pull - CHAIN_GLOW_FROM) / (1 - CHAIN_GLOW_FROM));
            drawChain(ctx, hx, hy, h.x, h.y, chainSag(pull), Math.min(1, glow));
            drawShaped('sickle', h.x, h.y, Math.atan2(h.y - hy, h.x - hx) - Math.PI / 2, 0);
        } else {
            drawChain(ctx, hx, hy, h.x, h.y, 4, 0);
            drawShaped('sickle', h.x, h.y, h.spin, 0);
        }
    }
}
// 被打掉的袖箭：從手腕往下掉、邊轉邊淡
function drawDropped(ctx, r) {
    ctx.save();
    for (const d of r.dropped) {
        const t = 1 - d.life / DROP_LIFE;
        ctx.globalAlpha = 1 - t;
        drawShaped('sleeveDart', d.x + d.vx * t, d.y + 26 * t * t, -Math.PI / 2 + d.spin * t, 0);
    }
    ctx.restore();
}
function drawRogueWorld(ctx) {
    const r = rogueState(), p = gameState.player;
    // 目標頭上的金色準星
    for (const t of r.targets) {
        if (!t.isAlive || !inView(t.pos)) continue;
        const RR = Math.max(16, t.imageWidth * 0.45), a = worldTime * 2;
        ctx.save();
        ctx.strokeStyle = ROGUE_MARK_COLOR; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(t.pos.x, t.pos.y, RR, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 4; i++) {
            const b = a + i * Math.PI / 2;
            ctx.beginPath(); ctx.moveTo(t.pos.x + Math.cos(b) * (RR - 6), t.pos.y + Math.sin(b) * (RR - 6)); ctx.lineTo(t.pos.x + Math.cos(b) * (RR + 6), t.pos.y + Math.sin(b) * (RR + 6)); ctx.stroke();
        }
        ctx.restore();
    }
    // 中毒的怪：身上一層綠光（層數越多越濃），頭上一串往上飄的毒泡（層數越多越多顆）；腐蝕中的往下滴毒
    const glow = getGlowSprite(POISON_GREEN), corrode = bl('corrode'), sticky = bl('stickyVenom') > 0;
    for (const m of r.poisoned) {
        if (!m.isAlive || !(m.poisonStacks > 0) || !inView(m.pos)) continue;
        const g = m.imageWidth * POISON_GLOW_SIZE;
        ctx.globalAlpha = Math.min(POISON_GLOW_MAX, POISON_GLOW_BASE + POISON_GLOW_PER_STACK * m.poisonStacks);
        ctx.drawImage(glow, m.pos.x - g / 2, m.pos.y - g / 2, g, g);
        const top = m.pos.y - m.imageHeight * 0.45, n = Math.min(POISON_BUBBLES, m.poisonStacks);
        ctx.fillStyle = POISON_BUBBLE;
        ctx.strokeStyle = POISON_BUBBLE_EDGE;
        ctx.lineWidth = 1.5;
        for (let i = 0; i < n; i++) {
            const ph = (worldTime * POISON_BUBBLE_SPEED + i / n + (m.pos.x % 1)) % 1;
            ctx.globalAlpha = 1 - ph * 0.8;
            ctx.beginPath(); ctx.arc(m.pos.x + (i - (n - 1) / 2) * 7, top - ph * POISON_BUBBLE_RISE, 3 + ph * 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (sticky) drawSticky(ctx, m);
        if (corrode && onTrail(m)) drawCorrode(ctx, m);
    }
    ctx.globalAlpha = 1;
    // 毒蛇畫在中毒的綠光上面：牠是咬中毒的怪，畫在下面會被那團綠光蓋掉
    for (const s of r.snakes) s.draw(ctx);
    // 刀痕、旋風割到的刀光
    if (r.scarred.length) {
        const cap = scarCap();
        for (const m of r.scarred) if (m.isAlive && m.scar > 0 && inView(m.pos)) drawScars(ctx, m, cap);
    }
    for (const o of r.tripped) if (o.isAlive && inView(o.pos)) drawTrip(ctx, o);
    for (const m of r.barbed) if (m.isAlive && m.barbs > 0 && inView(m.pos)) drawBarbs(ctx, m);
    for (const c of r.cuts) if (c.m.isAlive) drawCut(ctx, c);
    for (const a of r.afterimages) if (inView(a.pos)) drawAfterimage(ctx, a);
    for (const l of r.lost) if (inView(l.m.pos)) drawLostMark(ctx, l.m);
    if (p) {
        if (r.hooks.length) drawHooks(ctx, p, r);
        if (r.bladeR > 0) drawWhirl(ctx, whirlHost(p), r);
        drawBladeExtras(ctx, p, r);
        if (r.bladeR > 0 && bl('wheelBlades')) drawWheels(ctx, p, r);
    }
    if (r.centis.length) drawCentipedes(ctx, r);
    for (const n of r.nets) if (inView(n)) drawNet(ctx, n);
    if (r.echoes.length) drawBladeEchoes(ctx, r);
    drawDropped(ctx, r);
    drawSleeveExtras(ctx, r);
    // 直線飛的刀、袖箭
    for (const k of r.flyBlades) {
        if (!inView(k)) continue;
        // 千鈞的巨箭照合了幾支放大（同時只有一兩支，不用畫成貼圖）
        if (k.bolt) { const s = 1 + k.bolt * SLEEVE_MERGE.drawGrow; ctx.save(); ctx.translate(k.x, k.y); ctx.scale(s, s); drawShaped(k.sprite, 0, 0, Math.atan2(k.vy, k.vx), k.seed); ctx.restore(); }
        else drawShaped(k.sprite, k.x, k.y, Math.atan2(k.vy, k.vx), k.seed);
    }
}
// ---------- 四派的第六種卡：毒泉、落刃、倒鉤、旋鐮 ----------
function venomSpring(at) {
    const V = VENOM_SPRING, R = springRadius(), c = { x: at.x, y: at.y };
    monsterGrid.forEachTouching(c, R, m => {
        if (m.isAlive) afterDelay(ringReach(c, m, R, V.time * 0.5, 1, 0.2), () => { if (m.isAlive) addPoison(m, V.stacks); });
    });
    gameState.visualEffects.push(new VenomSpringEffect(c, R));
    introduceOnce('venomSpring', '毒泉', '繞回毒跡、踩出最深那層時湧出毒泉，濺到身邊的怪', SCHOOLS.venomschool.color, 'venomSpring');
}
// 毒泉：腳下一灘冒泡的毒水，正中間噴起一柱綠色毒水（柱頂鼓成一團、往四周甩出毒滴），毒滴沿拋物線落到濺得到的那一圈
class VenomSpringEffect extends TimedEffect {
    constructor(pos, R) {
        super(pos, VENOM_SPRING.time);
        this.R = R; this.a0 = Math.random() * Math.PI * 2;
    }
    draw(ctx) {
        if (!inView(this.pos)) return;
        const V = VENOM_SPRING, k = 1 - this.life / this.duration, x = this.pos.x, y = this.pos.y, R = this.R;
        const up = Math.sin(Math.min(1, k / 0.5) * Math.PI / 2), down = Math.max(0, (k - 0.5) / 0.5), h = V.jet * up * (1 - down * 0.7);
        ctx.save();
        ctx.lineJoin = 'round';
        // 濺出去的那圈：一道往外擴的細綠環（不填滿，免得蓋掉地上的毒跡和怪）
        ctx.globalAlpha = 0.8 * (1 - k);
        ctx.strokeStyle = POISON_GREEN; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(x, y, R * (0.3 + 0.7 * k), R * (0.3 + 0.7 * k) * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1 - down;
        ctx.fillStyle = POISON_GREEN; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y, V.pool, V.pool * 0.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        const w = V.width * (1 - down * 0.5);
        ctx.fillStyle = POISON_BUBBLE; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - w, y); ctx.bezierCurveTo(x - w * 0.6, y - h * 0.5, x - w * 1.2, y - h * 0.9, x - w * 1.4, y - h);
        ctx.bezierCurveTo(x - w * 0.8, y - h - w * 1.3, x + w * 0.8, y - h - w * 1.3, x + w * 1.4, y - h);
        ctx.bezierCurveTo(x + w * 1.2, y - h * 0.9, x + w * 0.6, y - h * 0.5, x + w, y);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x - w * 0.3, y - 3); ctx.quadraticCurveTo(x - w * 0.5, y - h * 0.6, x - w * 0.7, y - h * 0.95); ctx.stroke();
        // 毒滴：從柱頂甩出去，落在 R 那一圈上
        ctx.fillStyle = POISON_GREEN; ctx.strokeStyle = POISON_BUBBLE_EDGE; ctx.lineWidth = 1.2;
        ctx.globalAlpha = 1 - Math.max(0, k - 0.8) * 5;
        for (let i = 0; i < V.drops; i++) {
            const a = this.a0 + i * Math.PI * 2 / V.drops, t = Math.min(1, k / 0.8), dx = Math.cos(a) * R * t, dy = Math.sin(a) * R * 0.45 * t;
            const lift = (V.jet + 10) * (t < 0.5 ? up : 1) * 4 * t * (1 - t);
            ctx.beginPath(); ctx.arc(x + dx, y + dy - lift, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
}

// 落刃：刀痕最深的那隻（一樣深挑近的），沒有被割過的就不甩
function bladeDrop(p) {
    let best = null, bs = 0, bd = Infinity;
    const S = BLADE.sense;
    monsterGrid.forEachInRadius(p.pos, S, m => {
        if (!m.isAlive || m.stealthed || !(m.scar > 0)) return;
        const d = distanceSq(m.pos, p.pos);
        if (d > S * S) return;
        if (m.scar > bs || (m.scar === bs && d < bd)) { best = m; bs = m.scar; bd = d; }
    });
    if (!best) return;
    const t = best;
    gameState.visualEffects.push(new BladeDropEffect(t));
    afterDelay(BLADE_DROP.fall, () => {
        const c = { x: t.pos.x, y: t.pos.y }, R = bladeDropR(), base = bladeDamage() * BLADE_DROP.mult, per = scarPer();
        monsterGrid.forEachTouching(c, R, m => { if (m.isAlive && !m.stealthed) m.takeDamage(base * (1 + per * (m.scar || 0)) * hitMult(m)); });
        addWorldFx({ kind: 'ring', x: c.x, y: c.y, r0: R * 0.3, r1: R, width: 4, color: '#ECEFF1', life: 0.3 });
        for (const a of [0.6, 2.2]) addWorldFx({ kind: 'slash', x: c.x, y: c.y, a, arc: Math.PI * 0.6, r: R * 0.7, width: 5, life: 0.25, color: '#FFFFFF' });
        if (inView(c)) { spawnParticles(c.x, c.y, '#ECEFF1', 8, 110, 0.3, 2); addShake(2); }
    });
    introduceOnce('bladeDrop', '落刃', '旋風甩一把刀上天，砸在刀痕最深的怪身上炸開', SCHOOLS.bladedance.color, 'bladeDrop');
}
// 落刃：旋風的彎刀從天上邊轉邊砸下來，後面拖一道白色殘光，地上的影子越縮越小
class BladeDropEffect extends TimedEffect {
    constructor(target) { super(target.pos, BLADE_DROP.fall); this.t = target; }
    draw(ctx) {
        const D = BLADE_DROP, m = this.t, x = m.isAlive ? m.pos.x : this.pos.x, gy = m.isAlive ? m.pos.y : this.pos.y;
        if (!inView({ x, y: gy })) return;
        const k = 1 - this.life / this.duration, y = gy - D.height * (1 - k) * (1 - k);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.ellipse(x, gy + 6, 4 + 8 * k, 2 + 3 * k, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineCap = 'round';
        ctx.globalAlpha = 0.5; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(x, y - 34); ctx.lineTo(x, y); ctx.stroke();
        ctx.globalAlpha = 1;
        drawScimitar(ctx, x, y, k * Math.PI * 2 * D.spins, false);
        ctx.restore();
    }
}

// 倒鉤：再中一支就多一支、時間重算；記住上一格的位置算牠走了多遠
function hookBarb(r, m) {
    if (!m.barbListed) { m.barbListed = true; m.barbs = 0; m.barbAt = { x: m.pos.x, y: m.pos.y }; m.barbWalk = 0; r.barbed.push(m); }
    m.barbs++;
    m.barbUntil = worldTime + barbTime();
}
function updateBarbs(r) {
    const per = dartDamage() * BARB.share / BARB.every;
    for (let i = r.barbed.length - 1; i >= 0; i--) {
        const m = r.barbed[i];
        if (!m.isAlive || m.barbUntil <= worldTime) { m.barbListed = false; m.barbs = 0; r.barbed.splice(i, 1); continue; }
        const moved = Math.hypot(m.pos.x - m.barbAt.x, m.pos.y - m.barbAt.y);
        m.barbAt.x = m.pos.x; m.barbAt.y = m.pos.y;
        if (moved <= 0) continue;
        m.takeDamage(per * moved * m.barbs * hitMult(m));
        if ((m.barbWalk += moved) >= BARB.every * 0.3) { m.barbWalk = 0; if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y, BARB.shaft, 2, 50, 0.25, 1.6); }
    }
    if (r.barbed.length) introduceOnce('barbDart', '倒鉤', '袖箭射中的怪身上留下倒鉤，牠一走動就被撕傷', SCHOOLS.sleevebow.color, 'barbDart');
}
// 倒鉤的樣子：怪身上插著幾支短箭（鋼色箭桿、尾巴一撮青羽，箭頭那端藏在身體裡），最多畫 shown 支
function drawBarbs(ctx, m) {
    const B = BARB, n = Math.min(B.shown, m.barbs), R = m.radius || 12;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.7 + (m.pos.x % 1), x = m.pos.x + Math.cos(a) * R * 0.5, y = m.pos.y + Math.sin(a) * R * 0.5;
        const tx = x + Math.cos(a) * 9, ty = y + Math.sin(a) * 9;
        ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.strokeStyle = B.shaft; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.fillStyle = B.fletch; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.2;
        const px = -Math.sin(a), py = Math.cos(a);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + Math.cos(a) * 4 + px * 3, ty + Math.sin(a) * 4 + py * 3); ctx.lineTo(tx + Math.cos(a) * 5, ty + Math.sin(a) * 5);
        ctx.lineTo(tx + Math.cos(a) * 4 - px * 3, ty + Math.sin(a) * 4 - py * 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
}

// 旋鐮：繞被勾的那隻轉一圈，圈裡的怪（連牠）各一刀
function sickleSpin(h) {
    const m = h.m, R = sickleSpinR(), dmg = chainDamage() * SICKLE_SPIN.mult;
    monsterGrid.forEachTouching(m.pos, R, o => { if (o.isAlive && !o.stealthed) o.takeDamage(dmg * hitMult(o)); });
    gameState.visualEffects.push(new SickleSpinEffect(m, R));
    introduceOnce('sickleSpin', '旋鐮', '勾住怪的鐮刀繞著牠轉一圈，割牠身邊的怪', SCHOOLS.kusarigama.color, 'sickleSpin');
}
// 旋鐮：鐮刀繞著被勾的那隻轉一整圈，身後拖一道越來越淡的白色弧光
class SickleSpinEffect extends TimedEffect {
    constructor(m, R) { super(m.pos, SICKLE_SPIN.time); this.m = m; this.R = R; this.a0 = Math.random() * Math.PI * 2; }
    draw(ctx) {
        const m = this.m, x = m.isAlive ? m.pos.x : this.pos.x, y = m.isAlive ? m.pos.y : this.pos.y;
        if (!inView({ x, y })) return;
        const k = 1 - this.life / this.duration, a = this.a0 + k * Math.PI * 2, R = this.R;
        ctx.save();
        ctx.lineCap = 'round';
        for (const [c, w, al] of [[SHAPE_OUTLINE, 8, 0.35], ['#ECEFF1', 5, 0.7]]) {
            ctx.globalAlpha = al * (1 - k * 0.5); ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(x, y, R, Math.max(this.a0, a - Math.PI * 1.2), a); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        drawShaped('sickle', x + Math.cos(a) * R, y + Math.sin(a) * R, a + Math.PI / 2, 0);
        ctx.restore();
    }
}

// 猛扯：被勾的那隻挨一下
function chainYank(p, h) {
    const m = h.m;
    m.takeDamage(chainDamage() * blessVal('chainYank') * hitMult(m));
    gameState.visualEffects.push(new ChainYankEffect(p, m));
    if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 8, '#ECEFF1', 10, 120, 0.3, 3);
    introduceOnce('chainYank', '猛扯', '鐵鏈拉直時猛扯一下，被勾的怪重重挨一下', SCHOOLS.kusarigama.color, 'chainYank');
}
// 猛扯：鐵鏈一瞬間繃成一直線、整條發白光，鐮刀咬進去的地方炸開一顆白星
class ChainYankEffect extends TimedEffect {
    constructor(p, m) { super(m.pos, CHAIN_YANK.time); this.p = p; this.m = m; this.at = { x: m.pos.x, y: m.pos.y }; }
    draw(ctx) {
        const p = this.p, m = this.m, x = m.isAlive ? m.pos.x : this.at.x, y = (m.isAlive ? m.pos.y : this.at.y) - 8;
        if (!inView({ x, y })) return;
        const k = 1 - this.life / this.duration, R = 9 + k * 15;
        ctx.save();
        ctx.globalAlpha = 1 - k * 0.7;
        drawChain(ctx, p.pos.x + CHAIN_HAND.x, p.pos.y + CHAIN_HAND.y, x, y, 0, 1);
        ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, rr = i % 2 ? R * 0.4 : R; if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + rr, y); }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}
// 目標在畫面外時，邊緣一個金箭頭指著牠
function drawTargetPointers(ctx) {
    const r = rogueState(), W = view.cssW, H = view.cssH, z = view.zoom, pad = 30;
    for (const t of r.targets) {
        if (!t.isAlive || inView(t.pos)) continue;
        const sx = (t.pos.x - camera.x) * z, sy = (t.pos.y - camera.y) * z;
        const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
        const k = Math.min((W / 2 - pad) / Math.abs(dx || 1), (H / 2 - pad) / Math.abs(dy || 1));
        const x = cx + dx * k, y = cy + dy * k, a = Math.atan2(dy, dx);
        ctx.save();
        ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = ROGUE_MARK_COLOR; ctx.strokeStyle = '#1b1424'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -9); ctx.lineTo(-4, 0); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}

// ---------- 傳說「百足」：一條巨大的蜈蚣從毒跡最舊的那端鑽出來，照你走過的順序爬到最新的那端 ----------
const CENTI_SHELL = '#5D4037', CENTI_DARK = '#3E2723', CENTI_LEG = '#FFCC80', CENTI_FANG = '#FFF59D', CENTI_SHINE = 'rgba(255, 255, 255, 0.5)', CENTI_DIRT = '#8D6E63';
function updateCentipede(dt, r) {
    if (bl('centipede')) {
        r.centiT -= dt;
        if (r.centiT <= 0) {
            if (r.trail.length >= CENTI.minPts) { r.centiT = CENTI.every; r.centis.push(newCentipede(r.trail)); }
            else r.centiT = CENTI.retry;
        }
    }
    for (const c of r.centis) moveCentipede(c, dt);
    if (r.centis.length) r.centis = r.centis.filter(c => c.s - CENTI.segs * CENTI.gap < c.len);
}
// 路線是那一刻的毒跡（之後毒跡怎麼變都不影響這一趟）
function newCentipede(trail) {
    const path = trail.map(q => ({ x: q.x, y: q.y })), cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
    if (inView(path[0])) spawnParticles(path[0].x, path[0].y, CENTI_DIRT, 12, 80, 0.5, 3);
    introduceOnce('centipede', '百足', '巨大的蜈蚣順著毒跡爬一遍，咬過路上每一隻；怪身上的毒越多咬越痛', '#AED581', 'centipede');
    return { path, cum, len: cum[cum.length - 1], s: 0, hit: new Set(), out: false };
}
// 路線上走了 s 的那一點，和那一段的方向
function centiAt(c, s) {
    const { path, cum } = c;
    s = Math.max(0, Math.min(c.len, s));
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const a = path[i - 1], b = path[i], t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: Math.atan2(b.y - a.y, b.x - a.x) };
}
// 毒跡畫在腳下，怪的位置在身體中間：咬的判定往上挪到怪的高度
const CENTI_BITE_UP = 10;
function moveCentipede(c, dt) {
    c.s += CENTI.speed * dt;
    if (c.s > c.len) {
        if (!c.out) { c.out = true; const e = c.path[c.path.length - 1]; if (inView(e)) spawnParticles(e.x, e.y, CENTI_DIRT, 12, 80, 0.5, 3); }
        return;
    }
    const h = centiAt(c, c.s), at = { x: h.x, y: h.y - CENTI_BITE_UP };
    monsterGrid.forEachTouching(at, CENTI.r, m => {
        if (!m.isAlive || m.stealthed || c.hit.has(m)) return;
        if (distanceSq(m.pos, at) > (CENTI.r + m.radius) ** 2) return;
        c.hit.add(m);
        m.takeDamage(Math.max(1, m.poisonStacks || 0) * poisonDps() * CENTI.mult * hitMult(m));
        if (inView(m.pos)) spawnParticles(m.pos.x, m.pos.y - 6, POISON_GREEN, 6, 70, 0.35, 2.5);
    });
}
function drawCentipedes(ctx, r) {
    const base = ctx.getTransform(), C = CENTI, legs = Math.floor(worldTime * 14) % 2;
    for (const c of r.centis) {
        for (let i = C.segs - 1; i >= 0; i--) {
            const s = c.s - i * C.gap;
            if (s < 0 || s > c.len) continue;
            const q = centiAt(c, s);
            if (!inView(q)) continue;
            const img = i === 0 ? getCentiHead() : i === C.segs - 1 ? getCentiTail() : CENTI_BODY[(i + legs) % 2]();
            drawImageAt(ctx, base, img, q.x, q.y, q.a, 1, -C.w / 2, -C.h / 2, C.w, C.h);
        }
    }
    ctx.setTransform(base);
}
// 一節身體（朝 +x）：深褐甲殼、中間一道深色接縫、一點毒綠，兩對淡橙色的腳（phase 決定往前還往後划）
function paintCentiBody(g, phase) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const side of [-1, 1]) for (const lx of [-3, 3]) {
        const sw = (phase ? 1 : -1) * (lx > 0 ? 1 : -1) * 2.5;
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.6;
        g.beginPath(); g.moveTo(lx, side * 5); g.lineTo(lx + sw, side * 8.6); g.stroke();
        g.strokeStyle = CENTI_LEG; g.lineWidth = 1.3; g.stroke();
    }
    g.fillStyle = CENTI_SHELL; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, 0, 6.5, 6.8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = CENTI_DARK; g.beginPath(); g.ellipse(-2.6, 0, 2, 6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = POISON_GREEN; g.beginPath(); g.ellipse(1.2, 0, 1.6, 2.2, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = CENTI_SHINE; g.lineWidth = 1; g.beginPath(); g.arc(0.5, 0, 4.8, -2.2, -1.2); g.stroke();
}
// 頭：一對往前彎的淡黃大顎、兩根觸角、兩點毒綠的眼
function paintCentiHead(g) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const s of [-1, 1]) {
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2; g.beginPath(); g.moveTo(3, s * 3); g.quadraticCurveTo(7, s * 7.5, 10, s * 8); g.stroke();
        g.strokeStyle = CENTI_LEG; g.lineWidth = 0.9; g.stroke();
        g.fillStyle = CENTI_FANG; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(4, s * 2.8); g.quadraticCurveTo(11, s * 4.6, 10.4, s * 0.6); g.quadraticCurveTo(8, s * 2.6, 4.6, s * 0.8); g.closePath(); g.fill(); g.stroke();
    }
    g.fillStyle = CENTI_SHELL; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, 0, 6, 6.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = POISON_GREEN; for (const s of [-1, 1]) { g.beginPath(); g.arc(2.6, s * 2.8, 1.3, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = CENTI_SHINE; g.lineWidth = 1; g.beginPath(); g.arc(-0.5, 0, 4.2, -2.3, -1.2); g.stroke();
}
// 尾：小一圈的一節，後面兩根尾鉤
function paintCentiTail(g) {
    g.lineCap = 'round';
    for (const s of [-1, 1]) {
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-3, s * 2); g.quadraticCurveTo(-8, s * 4, -10.5, s * 6.5); g.stroke();
        g.strokeStyle = CENTI_LEG; g.lineWidth = 1.2; g.stroke();
    }
    g.fillStyle = CENTI_SHELL; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, 0, 5, 5.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
}
// 每格要貼十幾節：先畫成圖（3 倍解析度），貼的時候只旋轉
const CENTI_RES = 3;
const centiSprite = paint => spriteOnce(Math.ceil(CENTI.w * CENTI_RES), Math.ceil(CENTI.h * CENTI_RES), g => { g.scale(CENTI_RES, CENTI_RES); g.translate(CENTI.w / 2, CENTI.h / 2); paint(g); });
const getCentiHead = centiSprite(paintCentiHead), getCentiTail = centiSprite(paintCentiTail);
const CENTI_BODY = [centiSprite(g => paintCentiBody(g, 0)), centiSprite(g => paintCentiBody(g, 1))];

// ---------- 傳說「毒影」：主角染成深綠的半透明身影，外面一圈毒綠光；跟主角疊在一起時淡掉 ----------
function drawShade(ctx, p, r) {
    const a = r.shadeAt, w = p.imageWidth, h = p.imageHeight;
    const k = Math.min(1, Math.hypot(a.x - p.pos.x, a.y - p.pos.y) / SHADE.near);
    if (k <= 0.05 || !inView(a)) return;
    ctx.globalAlpha = SHADE.glowAlpha * k;
    ctx.drawImage(getGlowSprite(SHADE.glow), a.x - w * 0.7, a.y - h * 0.5, w * 1.4, h);
    ctx.globalAlpha = SHADE.alpha * k;
    ctx.drawImage(getSprite(p.image, w, h, SHADE.tint, SHADE.strength, r.shadeFace < 0), a.x - w / 2, a.y - h / 2, w, h);
    ctx.globalAlpha = 1;
}

// ---------- 傳說「反刃」：旋風裡的怪咬你，旋風回砍牠一刀 ----------
function riposte(src) {
    const r = rogueState(), p = gameState.player;
    if (!bl('riposte') || !p || r.bladeR <= 0 || !src || !src.isAlive || !src.takeDamage || !src.pos) return;
    const reach = r.bladeR + (src.radius || 0);
    if (distanceSq(src.pos, p.pos) > reach * reach) return;
    src.takeDamage(bladeDamage() * RIPOSTE.mult * (1 + scarPer() * (src.scar || 0)) * hitMult(src));
    if (inView(src.pos)) gameState.visualEffects.push(new RiposteEffect(src.pos, Math.atan2(src.pos.y - p.pos.y, src.pos.x - p.pos.x)));
    introduceOnce('riposte', '反刃', '旋風裡的怪咬你一口，旋風就回砍牠一刀', SCHOOLS.bladedance.color, 'riposte');
}
// 一道從你這側掃過去的銀白彎刀光（深色描邊、白芯），刀尖迸出一顆金色火花（鏘）
class RiposteEffect extends TimedEffect {
    constructor(pos, a) { super({ x: pos.x, y: pos.y - 8 }, RIPOSTE.time); this.a = a + Math.PI; }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos, R = 22 + 10 * k, sweep = Math.PI * 1.1 * Math.min(1, k * 2.5), a0 = this.a - Math.PI * 0.55;
        ctx.save();
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        ctx.lineCap = 'round';
        for (const [c, lw] of [[SHAPE_OUTLINE, 9], ['#B0BEC5', 6], ['#FFFFFF', 2.4]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, R, a0, a0 + sweep); ctx.stroke(); }
        const tx = x + Math.cos(a0 + sweep) * R, ty = y + Math.sin(a0 + sweep) * R, s = 7 * (1 - k * 0.5);
        ctx.fillStyle = '#FFF59D'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) { const b = i * Math.PI / 4, rr = i % 2 ? s * 0.35 : s; ctx.lineTo(tx + Math.cos(b) * rr, ty + Math.sin(b) * rr); }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}

// ---------- 傳說「輪刃」：旋風外圈的刀輪繞著你轉 ----------
function wheelAt(p, r, i) {
    const a = r.wheelSpin + i * Math.PI * 2 / WHEEL.n, R = r.bladeR * WHEEL.dist;
    return { x: p.pos.x + Math.cos(a) * R, y: p.pos.y + Math.sin(a) * R };
}
function wheelCut(p, r) {
    const base = bladeDamage() * WHEEL.share, per = scarPer();
    for (let i = 0; i < WHEEL.n; i++) {
        const w = wheelAt(p, r, i);
        monsterGrid.forEachTouching(w, WHEEL.r, m => {
            if (!m.isAlive || m.stealthed || distanceSq(m.pos, w) > (WHEEL.r + m.radius) ** 2) return;
            m.takeDamage(base * (1 + per * (m.scar || 0)) * hitMult(m));
            if (inView(m.pos) && Math.random() < 0.4) r.cuts.push({ m, a: Math.random() * Math.PI, life: BLADE_CUT_LIFE });
        });
    }
}
function drawWheels(ctx, p, r) {
    const base = ctx.getTransform(), img = getWheelSprite(), S = WHEEL.size;
    for (let i = 0; i < WHEEL.n; i++) {
        const w = wheelAt(p, r, i);
        if (inView(w)) drawImageAt(ctx, base, img, w.x, w.y - 4, worldTime * WHEEL.self + i, 1, -S / 2, -S / 2, S, S);
    }
    ctx.setTransform(base);
}
// 環刃：六個往同一個方向彎的銀刃齒（刃口一道亮線），中間金色握環挖空
const WHEEL_RES = 3;
const getWheelSprite = spriteOnce(WHEEL.size * WHEEL_RES, WHEEL.size * WHEEL_RES, g => {
    g.scale(WHEEL_RES, WHEEL_RES); g.translate(WHEEL.size / 2, WHEEL.size / 2);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3, b = a + Math.PI / 3;
        g.lineTo(Math.cos(a) * 9.5, Math.sin(a) * 9.5);
        g.quadraticCurveTo(Math.cos(a + 0.35) * 14.6, Math.sin(a + 0.35) * 14.6, Math.cos(a + 0.62) * 13.6, Math.sin(a + 0.62) * 13.6);
        g.lineTo(Math.cos(b) * 9.5, Math.sin(b) * 9.5);
    }
    g.closePath();
    g.fillStyle = '#CFD8DC'; g.fill(); g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.6; g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.9;
    for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        g.beginPath(); g.moveTo(Math.cos(a + 0.12) * 11, Math.sin(a + 0.12) * 11);
        g.quadraticCurveTo(Math.cos(a + 0.36) * 13.6, Math.sin(a + 0.36) * 13.6, Math.cos(a + 0.55) * 12.8, Math.sin(a + 0.55) * 12.8); g.stroke();
    }
    g.fillStyle = '#FFCA28'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.arc(0, 0, 4, 0, Math.PI * 2, true); g.fill('evenodd'); g.stroke();
    g.strokeStyle = '#FFF8E1'; g.lineWidth = 0.9; g.beginPath(); g.arc(0, 0, 5.6, -2.4, -1.1); g.stroke();
});

// ---------- 傳說「機關匣」：齊射時原地留一個匣子，怪走近就炸出一圈袖箭 ----------
const BOX_WOOD = '#8D6E63';
function placeDartBox(p, r, n) {
    r.boxes.push({ x: p.pos.x, y: p.pos.y + 6, n, t: 0 });
    introduceOnce('dartBox', '機關匣', '齊射時原地留下機關匣，怪走近就炸出一圈袖箭', SLEEVE_COLOR, 'dartBox');
}
function updateBoxes(dt, r) {
    const B = DART_BOX;
    for (let i = r.boxes.length - 1; i >= 0; i--) {
        const b = r.boxes[i];
        b.t += dt;
        if (b.t >= B.life) { r.boxes.splice(i, 1); if (inView(b)) spawnParticles(b.x, b.y, BOX_WOOD, 6, 40, 0.4, 2.5); continue; }
        if (b.t < B.arm) continue;
        let near = false;
        monsterGrid.forEachTouching(b, B.trigger, m => { if (!near && m.isAlive && !m.stealthed && distanceSq(m.pos, b) <= (B.trigger + m.radius) ** 2) near = true; });
        if (!near) continue;
        r.boxes.splice(i, 1);
        burstDartBox(b);
    }
}
function burstDartBox(b) {
    const pierce = SLEEVE.pierce + blessVal('sleevePierce'), homing = bl('homingDarts') > 0, a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < b.n; i++) flyBlade(b.x, b.y - 8, a0 + i * Math.PI * 2 / b.n, SLEEVE.speed, SLEEVE.range, dartDamage(), pierce, 'sleeveDart', dartHit, { homing });
    if (inView(b)) { gameState.visualEffects.push(new BoxBurstEffect(b)); spawnParticles(b.x, b.y - 6, BOX_WOOD, 10, 120, 0.45, 3); }
    Sfx.play('ambush');
}
function drawBoxes(ctx, r) {
    const img = getBoxSprite(), S = DART_BOX.size;
    for (const b of r.boxes) {
        if (!inView(b)) continue;
        // 剛放下時從上面掉下來（arm 秒），最後一秒一閃一閃
        const drop = Math.max(0, 1 - b.t / DART_BOX.arm) * 14, left = DART_BOX.life - b.t;
        ctx.globalAlpha = left < 1 ? 0.5 + 0.5 * Math.abs(Math.sin(left * 12)) : 1;
        ctx.drawImage(img, b.x - S / 2, b.y - S * 0.85 - drop, S, S);
    }
    ctx.globalAlpha = 1;
}
// 機關匣：深褐木匣（正面、頂面、側面三色），金色包角，正面一道深色箭槽，頂上探出三支袖箭針
const BOX_RES = 3;
const getBoxSprite = spriteOnce(DART_BOX.size * BOX_RES, DART_BOX.size * BOX_RES, g => {
    g.scale(BOX_RES, BOX_RES); g.lineJoin = 'round'; g.lineCap = 'round';
    g.fillStyle = 'rgba(0, 0, 0, 0.3)'; g.beginPath(); g.ellipse(12.5, 21.5, 10, 2.4, 0, 0, Math.PI * 2); g.fill();
    for (const x of [8, 12.5, 17]) {
        g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x, 8); g.lineTo(x + 1, 2.4); g.stroke();
        g.strokeStyle = '#ECEFF1'; g.lineWidth = 1; g.stroke();
        g.fillStyle = '#ECEFF1'; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x + 1, 0.4); g.lineTo(x + 2.2, 2.4); g.lineTo(x + 1, 4); g.lineTo(x - 0.2, 2.4); g.closePath(); g.fill(); g.stroke();
    }
    g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1.5;
    g.fillStyle = '#5D4037'; g.beginPath(); g.moveTo(19, 10); g.lineTo(23, 6); g.lineTo(23, 17); g.lineTo(19, 21); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#795548'; g.beginPath(); g.rect(3, 10, 16, 11); g.fill(); g.stroke();
    g.fillStyle = '#A1887F'; g.beginPath(); g.moveTo(3, 10); g.lineTo(7, 6); g.lineTo(23, 6); g.lineTo(19, 10); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#FFCA28'; g.beginPath(); g.rect(3, 10, 2.2, 11); g.rect(16.8, 10, 2.2, 11); g.fill(); g.stroke();
    g.fillStyle = SHAPE_OUTLINE; g.fillRect(7, 14, 8, 1.8);
    g.fillStyle = SLEEVE_COLOR; g.strokeStyle = SHAPE_OUTLINE; g.lineWidth = 1; g.beginPath(); g.arc(11, 18.2, 1.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(8.5, 7.5); g.lineTo(18, 7.5); g.stroke();
});
// 炸開：一圈青光往外擴，匣蓋往上彈、邊飛邊轉
class BoxBurstEffect extends TimedEffect {
    constructor(b) { super({ x: b.x, y: b.y }, DART_BOX.burst); this.spin = randomInRange(-9, 9); }
    draw(ctx) {
        const k = 1 - this.life / this.duration, { x, y } = this.pos;
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = SLEEVE_COLOR; ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(x, y - 8, 10 + 50 * k, 0, Math.PI * 2); ctx.stroke();
        ctx.translate(x + 10 * k, y - 16 - 46 * k + 60 * k * k);
        ctx.rotate(this.spin * k);
        ctx.fillStyle = '#A1887F'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.rect(-9, -2.5, 18, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FFCA28'; ctx.fillRect(-9, -2.5, 2.5, 5); ctx.fillRect(6.5, -2.5, 2.5, 5);
        ctx.restore();
    }
}

// ---------- 傳說「刺王箭」：每輪齊射多一支金箭直取刺殺目標 ----------
function regicideDart(p, r, n) {
    const t = r.targets.find(m => m.isAlive && !m.stealthed);
    if (!t) return;
    flyBlade(p.pos.x, p.pos.y - 10, Math.atan2(t.pos.y - p.pos.y, t.pos.x - p.pos.x), REGICIDE.speed, REGICIDE.range, dartDamage() * n * REGICIDE.share, 1, 'regicideDart', regicideHit, { only: t, chase: t });
    introduceOnce('regicide', '刺王箭', '每輪齊射多一支金箭，直取刺殺目標', ROGUE_MARK_COLOR, 'regicide');
}
// 追著目標轉彎；目標先死了就直直飛到盡頭（只打得到牠，所以不會誤中別隻）
function chaseDart(k, dt) {
    const t = k.chase;
    if (!t.isAlive) { k.chase = null; return; }
    const sp = Math.hypot(k.vx, k.vy), a = Math.atan2(k.vy, k.vx);
    let diff = Math.atan2(t.pos.y - k.y, t.pos.x - k.x) - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const na = a + Math.max(-REGICIDE.turn * dt, Math.min(REGICIDE.turn * dt, diff));
    k.vx = Math.cos(na) * sp; k.vy = Math.sin(na) * sp;
}
function regicideHit(m, k) {
    m.takeDamage(k.dmg * hitMult(m));
    if (!inView(m.pos)) return;
    spawnParticles(m.pos.x, m.pos.y, ROGUE_MARK_COLOR, 10, 110, 0.35, 2.5);
    addWorldFx({ kind: 'slash', x: m.pos.x, y: m.pos.y, a: Math.atan2(k.vy, k.vx) + Math.PI / 2, arc: Math.PI * 0.6, r: 18, width: 6, life: 0.3, color: ROGUE_MARK_COLOR });
}
// 金箭：袖箭的樣子換成金針、金色流蘇，外面一層金光、拖一道長金線（金色＝刺殺目標的顏色）
SHAPE_SPRITES.regicideDart = {
    len: 26, wid: 9, spin: 0, streak: 26, streakColor: ROGUE_MARK_COLOR, glow: ROGUE_MARK_COLOR,
    draw(g) {
        g.lineWidth = 1.5; g.strokeStyle = SHAPE_OUTLINE; g.lineJoin = 'round';
        g.fillStyle = '#FFB300';
        g.beginPath(); g.moveTo(-6, 0); g.quadraticCurveTo(-10, -5, -13, -4); g.lineTo(-11.5, -0.6); g.quadraticCurveTo(-13.5, 1, -13, 4); g.quadraticCurveTo(-10, 5, -6, 0); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#FFD740'; g.beginPath(); g.rect(-6, -1.2, 12, 2.4); g.fill(); g.stroke();
        g.fillStyle = '#FFF8E1'; g.beginPath(); g.moveTo(5, -3); g.lineTo(13, 0); g.lineTo(5, 3); g.lineTo(6.4, 0); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(6.5, -1.2); g.lineTo(11, -0.2); g.stroke();
    },
};

// ---------- 傳說「天網」：勾著怪時在牠頭上撒一張鐵網，網裡的怪一直挨割 ----------
function heavenNetTick(dt, r) {
    if ((r.netT -= dt) > 0) return;
    const h = r.hooks.find(o => o.state === 'hooked' && o.m.isAlive);
    if (!h) { r.netT = 0; return; }
    r.netT = NET.every;
    r.nets.push({ m: h.m, x: h.m.pos.x, y: h.m.pos.y, t: 0, tick: 0, rot: Math.random() * Math.PI, landed: false });
    introduceOnce('heavenNet', '天網', '勾著怪時撒一張鐵網罩住牠，網裡的怪一直挨割', SCHOOLS.kusarigama.color, 'heavenNet');
    Sfx.play('click');
}
function updateNets(dt, r) {
    for (let i = r.nets.length - 1; i >= 0; i--) {
        const n = r.nets[i];
        n.t += dt;
        if (n.m.isAlive) { n.x = n.m.pos.x; n.y = n.m.pos.y; }
        if (n.t >= NET.fall + NET.time) { r.nets.splice(i, 1); continue; }
        if (n.t < NET.fall) continue;
        if (!n.landed) { n.landed = true; addShake(2); if (inView(n)) spawnParticles(n.x, n.y, '#B0BEC5', 12, 90, 0.35, 2.5); }
        if ((n.tick -= dt) > 0) continue;
        n.tick = KUSARI.tick;
        const dmg = chainDamage() * NET.mult;
        monsterGrid.forEachTouching(n, NET.r, m => {
            if (!m.isAlive || m.stealthed || distanceSq(m.pos, n) > (NET.r + m.radius) ** 2) return;
            m.takeDamage(dmg * hitMult(m));
            if (inView(m.pos) && Math.random() < 0.3) spawnParticles(m.pos.x, m.pos.y, '#ECEFF1', 2, 50, 0.2, 2);
        });
    }
}
// 鐵網：幾圈同心的鐵索、從中心放射出去的索，邊上一圈鉛墜；從上面撒下來（大、淡）落到罩住的大小，最後 fade 秒淡掉
function drawNet(ctx, n) {
    const N = NET, k = Math.min(1, n.t / N.fall), left = N.fall + N.time - n.t;
    const R = N.r * (1.5 - 0.5 * k), cx = n.x, cy = n.y - (1 - k) * 60;
    ctx.save();
    ctx.globalAlpha = Math.min(1, left / N.fade) * (0.5 + 0.5 * k);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [c, lw] of [[SHAPE_OUTLINE, 4], ['#90A4AE', 2.2], ['#ECEFF1', 0.8]]) {
        ctx.strokeStyle = c; ctx.lineWidth = lw;
        ctx.beginPath();
        for (let j = 1; j <= N.rings; j++) {
            const rr = R * j / N.rings;
            for (let i = 0; i <= N.spokes; i++) { const a = n.rot + i * Math.PI * 2 / N.spokes, x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        }
        for (let i = 0; i < N.spokes; i++) { const a = n.rot + i * Math.PI * 2 / N.spokes; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
        ctx.stroke();
    }
    ctx.fillStyle = '#546E7A'; ctx.strokeStyle = SHAPE_OUTLINE; ctx.lineWidth = 1.4;
    for (let i = 0; i < N.spokes; i++) { const a = n.rot + i * Math.PI * 2 / N.spokes; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
}

// ---------- 傳說「碎鏈」：拉直的鐵鏈崩出一節節鏈環打身邊的怪 ----------
function shatterLink(p, h, L) {
    const pull = chainPull(p, h.m, L), x0 = p.pos.x + CHAIN_HAND.x, y0 = p.pos.y + CHAIN_HAND.y;
    const at = chainCurve(x0, y0, h.x, h.y, CHAIN_SAG * (1 - pull))(randomInRange(0.25, 0.9));
    const t = monsterGrid.nearest(at, SHATTER.seek);
    if (!t || t.stealthed) return;
    flyBlade(at.x, at.y, Math.atan2(t.pos.y - at.y, t.pos.x - at.x), SHATTER.speed, SHATTER.seek + 40, chainDamage() * pull * SHATTER.mult, 1, 'chainLink', plainBladeHit);
    if (inView(at)) spawnParticles(at.x, at.y, '#ECEFF1', 3, 60, 0.2, 2);
    introduceOnce('shatterLinks', '碎鏈', '鐵鏈拉直時，鏈環一節節崩出去打身邊的怪', SCHOOLS.kusarigama.color, 'shatterLinks');
}
// 崩出來的鏈環：一節鐵灰色的橢圓環（深色描邊、一道亮），邊飛邊翻
SHAPE_SPRITES.chainLink = {
    len: 17, wid: 11, spin: 3, streak: 12, streakColor: '#ECEFF1',
    draw(g) {
        for (const [c, lw] of [[SHAPE_OUTLINE, 4.2], ['#B0BEC5', 2.4]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.ellipse(0, 0, 6.4, 3.6, 0, 0, Math.PI * 2); g.stroke(); }
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 0.9; g.beginPath(); g.ellipse(0, 0, 6.4, 3.6, 0, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
    },
};
