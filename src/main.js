// 進入點：照載入順序列出每個模組（分層見 docs/architecture.md），各職業各自登記進 CLASSES，全部到齊才啟動遊戲。
// 職業的順序就是選職業畫面上的順序
import * as registry from './registry.js';
import * as state from './state.js';
import * as view from './view.js';
import * as util from './util.js';
import * as spatial from './spatial.js';
import * as sfx from './sfx.js';
import * as fx from './fx.js';
import * as storage from './storage.js';
import * as icons from './icons.js';
import * as achievementIcons from './achievement-icons.js';
import * as config from './config.js';
import * as game from './game.js';
import * as warrior from './warrior.js';
import * as druid from './druid.js';
import * as vampire from './vampire.js';
import * as elf from './elf.js';
import * as rogue from './rogue.js';
import * as monk from './monk.js';

// 開發工具（tools/playtest.mjs、tools/ui-check.mjs）在頁面裡直接讀寫遊戲狀態、呼叫遊戲函式。
// 模組裡的名字不在 window 上，開發伺服器下把上面每個模組匯出的名字掛上去（getter，讀到的永遠是當下的值）；正式版整段不存在
if (import.meta.env.DEV) {
    for (const mod of [registry, state, view, util, spatial, sfx, fx, storage, icons, achievementIcons, config, game, warrior, druid, vampire, elf, rogue, monk]) {
        for (const name of Object.keys(mod)) Object.defineProperty(window, name, { get: () => mod[name], configurable: true });
    }
}

game.boot();
