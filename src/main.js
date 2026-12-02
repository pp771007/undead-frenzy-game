// 進入點：照載入順序列出每個模組（分層見 docs/architecture.md），各職業各自登記進 CLASSES，全部到齊才啟動遊戲。
// game.js 之前的是下層（不 import game.js）；之後的是跟 game.js 互相呼叫的同層模組，一定要排在 game.js 後面，
// 由上層往下層排（跟每個檔裡 import 同層模組的順序一樣）。職業的順序就是選職業畫面上的順序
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
import * as app from './app.js';
import * as render from './render.js';
import * as runlog from './runlog.js';
import * as screens from './screens.js';
import * as hud from './hud.js';
import * as draft from './draft.js';
import * as records from './records.js';
import * as skills from './skills.js';
import * as waves from './waves.js';
import * as bosses from './bosses.js';
import * as foes from './foes.js';
import * as hazards from './hazards.js';
import * as monsters from './monsters.js';
import * as projectiles from './projectiles.js';
import * as units from './units.js';
import * as corpse from './corpse.js';
import * as necroSkills from './necro-skills.js';
import * as worldfx from './worldfx.js';
import * as relics from './relics.js';
import * as rules from './rules.js';
import * as effects from './effects.js';
import * as canvasText from './canvas-text.js';
import * as sprites from './sprites.js';
import * as entity from './entity.js';
import * as warrior from './warrior.js';
import * as druid from './druid.js';
import * as vampire from './vampire.js';
import * as elf from './elf.js';
import * as rogue from './rogue.js';
import * as monk from './monk.js';

// 開發工具（tools/playtest.mjs、tools/ui-check.mjs）在頁面裡直接讀寫遊戲狀態、呼叫遊戲函式。
// 模組裡的名字不在 window 上，開發伺服器下把上面每個模組匯出的名字掛上去（getter，讀到的永遠是當下的值）；正式版整段不存在
if (import.meta.env.DEV) {
    const all = [registry, state, view, util, spatial, sfx, fx, storage, icons, achievementIcons, config, game,
        app, render, runlog, screens, hud, draft, records, skills, waves, bosses, foes, hazards, monsters, projectiles, units,
        corpse, necroSkills, worldfx, relics, rules, effects, canvasText, sprites, entity,
        warrior, druid, vampire, elf, rogue, monk];
    for (const mod of all) {
        for (const name of Object.keys(mod)) Object.defineProperty(window, name, { get: () => mod[name], configurable: true });
    }
}

app.boot();
