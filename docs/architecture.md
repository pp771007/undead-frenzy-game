# 架構：建置、模組、離線快取、部署

## 目錄

| 位置 | 放什麼 |
|---|---|
| `src/` | 程式（ES 模組），一個領域一個檔：每個檔開頭一行寫它管什麼，`main.js` 照載入順序列出全部。另有 `sw.js` 離線快取、`app-update.js` 版本與更新鈕、`styles.css` 樣式 |
| `public/` | 原樣複製到網站根目錄：圖片、音樂、`manifest.webmanifest`、平台圖示 |
| `tools/` | 開發工具（自動遊玩、介面檢查、去背），見 `tools/README.md` |
| `dist/` | `npm run build` 的輸出，不進 git |

## 開發

- `npm install` 一次，之後 `npm run dev`（8765）。改了存檔畫面自己更新。
- `tools/playtest.mjs`、`tools/ui-check.mjs` 要連開發伺服器：只有開發模式下，`main.js` 才把各模組匯出的名字掛到 `window` 給它們用。工具要碰的遊戲內部名稱必須是 `export` 的。
- 要看正式版的樣子：`npm run build` 再 `npm run preview`。離線快取只在正式版有作用，開發模式不註冊 Service Worker。

## 部署

推上 `main` → `.github/workflows/deploy.yml` 建置 → 部署到 GitHub Pages（repo 設定的 Pages 來源是「GitHub Actions」）。

標題下方的版本是「最後一次改到建置輸入的 commit 時間」（`vite.config.js` 的 `BUILD_INPUTS`），所以只改文件不會讓玩家看到「更新到新版」。新增一個會進建置結果的資料夾或設定檔，要加進 `BUILD_INPUTS`。

## 玩家只下載改過的檔

- 輸出的檔名固定、不帶內容雜湊；Service Worker 的清單記著每個檔的內容雜湊，發新版時只下載雜湊變了的檔。設定的理由寫在 `vite.config.js` 的 `build.rolldownOptions` 與 `dontCacheBustURLsMatching` 旁邊。
- 一發現新版，標題就出現「更新到新版」；新版在背景下載，全部到齊才裝好。玩家按了才切過去，還沒到齊就等到齊（`app-update.js`），切換前一律跑舊版那一整份。
- `public/` 新增一種副檔名，要加進 `vite.config.js` 的 `globPatterns`，不然那種檔離線時讀不到。單檔上限是 `PRECACHE_MAX_BYTES`。
- 背景音樂由 `src/sw.js` 另一條路由分段讀（`<audio>` 會要 Range）。

改了快取或建置設定，要用模擬部署驗收：
1. 建兩個版本，其中一個只改一個檔，而且要另外 commit，版本時間才會不同。
2. 用一個靜態伺服器輪流送這兩份，回應帶 `Cache-Control: max-age=600`（跟 GitHub Pages 一樣），並記下每個請求。
3. 看四件事：新版只抓了變動的檔；新版到齊前畫面還是舊版；按更新之後換成新版；離線時開得起來。

## 模組怎麼拆

目標是改一個東西，玩家只下載一個小檔。所以照「什麼會一起改」來拆：數值表、各職業、各種怪、首領、各個畫面，各自一個模組。

模組分兩群，順序都以 `main.js` 為準：

- **下層**（`registry` 登記表、`state` 共用狀態、`view`、`util`、`spatial`、`sfx`、`fx`、`config` 數值表……）：彼此單向依賴，**不 import 遊戲模組**，連只在函式裡用也不行。
- **遊戲模組**（`app` 起到 `entity`）：在函式裡互相呼叫。`main.js` 由上層（主迴圈、畫面）往下層（基礎類別 `entity`）排。

規則：

- **import 遊戲模組時照 `main.js` 的順序由上往下排**（上層的先 import）。互相引用的一群模組裡，最先被碰到的那個最後才跑完；先碰到上層，底層類別就先建好。排錯的症狀是開頁面時 `Cannot access 'X' before initialization`。
- **載入當下只用下層**：函式外面的程式碼都算「載入當下」，例如 `class X extends Y`、數值表裡直接放類別或呼叫函式。
- **首領用代號認，不用類別名字**：正式版會把類別名字壓短，拿 `constructor.name` 當鍵的紀錄在正式版全部對不上（eslint 會擋）。
  代號在 `src/config.js`：`BOSS_KINDS` 是招式組，`BOSS_SKINS` 是用同一套招式的其他怪（只換名字、立繪、代表色）。新增一隻外觀只要加一列 `BOSS_SKINS` 和一張圖
- **基礎類別不認子類別**：要分辨首領用 `m.isBoss`，不要 `instanceof BossMonster`（在怪物、召喚物、技能模組裡 import 首領會把它們繞進循環）。
- **改別的模組的變數**：在擁有那個變數的模組寫一個函式來改（`setGameState`、`setLbTab`……）。import 進來的名字是唯讀的。
- **下層要用上層的東西**：讓上層登記進 `src/registry.js` 的表（各職業登記進 `CLASSES`），或把數值表的欄位包成函式 `() => SomeMonster`（`UNIT_TYPES` 的 `Cls`）。
- **新增模組**：加進 `main.js` 的 import 和開發工具名單。職業的 import 順序就是選職業畫面上的順序。
- **畫布只能跟 `view.js` 拿**（事先畫好的圖用 `spriteCache()` / `spriteOnce()`）：原因寫在 `view.js` 的貼圖快取那段，自己建畫布的話 `npm run build` 會被 `eslint.config.js` 擋下。
- 引用了別的模組沒匯出的名字，`npm run build` 會直接失敗；載入順序排錯則是開頁面時報錯。改完跑 `npm run dev` 開一次，再跑自動遊玩。

## 素材

- 角色、怪物、地磚一律 WebP（品質 90），由 `tools/key-chroma.py` 直接輸出。只有 favicon、主畫面圖示、manifest 圖示用 PNG。
- 程式用檔名字串引用 `public/` 裡的圖（例如 `OPTIONAL_ART`），換檔名要連字串一起改。
