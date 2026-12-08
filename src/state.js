// 共用狀態：遊戲各處都會讀寫的資料，放在最底層讓每個模組都能用、不必 import 上層。
// 初始內容要用到上層的東西（兵種表、強化表），由 meta.js（meta）、classes.js（gameState、inputState）載入時填進來；
// 要整個換一份就用這裡的 set 函式（import 進來的名字是唯讀的）

// 跨局保留的資料（強化、成就、設定）：開場先填預設值，存檔庫讀完再蓋上存的內容（src/app.js 的 boot）
export const meta = {};

// 這一局的狀態：開新局（resetGame）整個換一份
export let gameState = null;
export function setGameState(state) { gameState = state; }

// 觸控搖桿與滑鼠的輸入：開新局整個換一份
export let inputState = null;
export function setInputState(state) { inputState = state; }

// frameNo：戰場更新到第幾格（召喚物錯開重算推開方向用）。
// worldTime：戰場動畫（閃爍、冒泡、脈動）用的時鐘：只在戰場更新時前進，暫停／選祝福時畫面才會整個停住
export let frameNo = 0;
export let worldTime = 0;
export function advanceWorld(dt) {
    frameNo++;
    worldTime += dt;
}

// 開發工具統計用的掛鉤（tools/playtest.mjs 記每種怪掉多少靈魂、哪些字被修掉長小數）；遊戲本身不掛任何東西
// bossOrder：指定這一局的首領順序（config.js 的 BOSS_KINDS、BOSS_SKINS 的代號），給自動遊玩錄某一隻首領用
export const devHooks = { onSouls: null, onTidy: null, onDuel: null, bossOrder: null };
