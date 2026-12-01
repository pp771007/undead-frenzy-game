// 進入點：載入主程式與各職業（各自登記進 CLASSES），全部到齊才啟動遊戲
import * as storage from './storage.js';
import * as icons from './icons.js';
import * as achievementIcons from './achievement-icons.js';
import * as game from './game.js';
import * as warrior from './warrior.js';
import * as druid from './druid.js';
import * as vampire from './vampire.js';
import * as elf from './elf.js';
import * as rogue from './rogue.js';
import * as monk from './monk.js';

// 開發工具（tools/playtest.mjs、tools/ui-check.mjs）在頁面裡直接讀寫遊戲狀態、呼叫遊戲函式。
// 模組裡的名字不在 window 上，開發伺服器下把每個模組匯出的名字掛上去（getter，讀到的永遠是當下的值）；正式版整段不存在
if (import.meta.env.DEV) {
    for (const mod of [storage, icons, achievementIcons, game, warrior, druid, vampire, elf, rogue, monk]) {
        for (const name of Object.keys(mod)) Object.defineProperty(window, name, { get: () => mod[name], configurable: true });
    }
}

game.boot();
