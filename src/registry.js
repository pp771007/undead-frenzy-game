// 登記表：各模組把自己的東西登記進來（亡靈法師在 classes.js、其他職業在各自的檔）。
// 放在最底層、不 import 任何東西，數值表這類先載入的模組才能直接用，不會反過來依賴上層。
// 登記的先後就是選職業畫面上的順序（main.js 的 import 順序）

// 職業：id → 定義（能掛的鉤子見 classes.js 亡靈法師登記處上方的說明）
export const CLASSES = {};

// 永久強化的範圍（scope）：'g' 是全職業通用，其他是職業 id（CLASSES 的鍵）
export const META_GLOBAL = 'g';
