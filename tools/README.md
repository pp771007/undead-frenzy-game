# 開發工具

遊戲本身不需要這些，只在調平衡、加新圖時用。

## 自動遊玩（調難度用）

在無頭瀏覽器裡快轉打完整局，一局幾分鐘跑完。量出來的東西一律對照 `docs/core-design.md` 的條目看。

```sh
npm install                      # 第一次用才需要（Vite）；playwright 另外 npm i --no-save playwright
npm run dev                      # 另開一個終端機跑：開發伺服器在 8765
CLS=rogue CLAUSE=20 WHY='驗證什麼／預期結果／透過哪段程式碰到死因' bash tools/bal.sh r1 8 m1:venomschool m0:venomschool random
node tools/design-check.mjs r1 n4      # 之後要再看：把幾批紀錄合起來出一份驗收表
```

- **跑完印的是驗收表**（`tools/design-check.mjs`）：照設計條目一條一條列「條目原文＋量到的數字」——局外點滿通關幾成、停在怪海還是最終首領、
  亂選卡通關幾成、局外不點打不打得到第一隻首領、每隻首領打幾秒與怎麼輸的、輸掉首領之後還過不過得了、一局多長、升幾級。
  **不印「平均倒在第幾段」**：那個數字文件沒有要求，盯著它會變成一直把最低的流派往上補。機器人量不到的條目（每一招有沒有不扣血的走法、好不好玩）表尾每次都會列出來，那些要錄影看
- **沒寫 `CLAUSE` 不給跑**：這批是為了文件的哪一條（編號；0 是「一句話」那一節）。對不上任何一條的實驗，就不是在做設計要的事
- **沒寫 `WHY` 不給跑**：先想清楚這個改動透過哪段程式碰到死因，寫不出來的實驗多半白跑。寫之前先錄影看一局壞的（下面的 `VIDEO=`），不要用猜的
- **要下結論用 `HOLDOUT=1` 另跑一批**：種子換成這個 tag 專屬、沒拿來調過的一批。不加的是調整用的種子（第 i 局 = (i + `SEEDOFF`) × 7919），
  同一批反覆看只能比改動前後；驗收表開頭會標每批紀錄是哪一種。比例旁邊標「局數不足」的（少於 8 局）也不能當結論
- 條件寫法見 `tools/bal.sh` 檔頭；同時最多 3 局（再多記憶體不夠，開發伺服器會被停掉）；結果在 `.scratch/bal/<tag>/`
- 機器人花錢、選卡都比真人有效率，躲招卻不如專心的真人：通關率只能拿來比，首領戰的輸贏不能直接當成「真人過不過得了」
- 每局紀錄裡每一大波那一列的 `out=` 是清怪火力（每秒對小怪打出的血，首領不算），`left=` 是地上沒撿的經驗。
  某一派看起來弱時先看這兩個：`out` 跟別派差很多是火力問題；`left` 一路變大、等級不動，多半是機器人沒撿經驗，不是遊戲弱
- 看一局實際怎麼打：`VIDEO=輸出.mp4 VIDEO_WAVES=13,17 VIDEO_SECONDS=12 FOCUS=<派> META=max node tools/playtest.mjs http://localhost:8765 human <tag> <職業>`
  （`VIDEO_DUEL=1` 只錄首領戰）。這輪看起來弱的四派裡有兩派是機器人走位的毛病，只看數字猜不出來
- 量畫圖效能：`PERF_WAVES=`（指令和怎麼看在專案 `CLAUDE.md` 的「畫圖效能」）
- 指定打哪幾隻首領：`BOSSES=CerberusBoss,HydraBoss`（代號見 `src/config.js` 的 `BOSS_KINDS`、`BOSS_SKINS`）；`GOD=1` 主角不會死，拿來看首領的外觀與招式
- `STUCK` 代表某一波打了超過 240 秒，會列出場上剩下的怪，通常是 bug

## 怪海傷害來源（換卡之前跑）

```sh
SEEDOFF=8191 node tools/damage-source.mjs monk qigong 3   # 局外點滿、專心走那一派跑 3 局
```

- 每局印每一大波「幾秒、每秒打多少血、每秒打倒幾隻」和這些血是哪幾個函式打的（前 8 名），首領與首領戰不算。紀錄在 `.scratch/damage/`
- 計數器在 `tools/probes/damage-source.js`，經 playtest 的 `PROBE=` 掛進頁面

## 祝福準則對照（設計或改祝福之前跑）

```sh
node tools/blessing-check.mjs sleeveHeart frostAura   # 這幾張卡：卡面、同派其他的卡、關鍵字掃到要看的地方，最後印全部條目
node tools/blessing-check.mjs --school wraith         # 那一派全部的卡
node tools/blessing-check.mjs --all                   # 只列全部卡片裡關鍵字掃到要看的
```

- 卡面文字從頁面上的祝福表讀（跟玩家看到的一樣），條目原文從 `docs/balance.md` 第七節讀。新卡先在程式裡寫好卡面再跑，逐條寫得出理由才算過
- 「要看」是照關鍵字掃的提醒，不是結論：沒掃到不代表每一條都過（好不好玩、看不看得到變化、名字有沒有畫出來，工具看不出來）
- 寫得成規則的幾條在 `src/blessings.js` 的 `checkBlessingText`，違反時開頁面就報錯

## 介面檢查（改了任何畫面都要跑）

用最嚴的條件截出所有畫面：**可用畫面 360×620**、**系統字型放大 1.8 倍**。這裡過了，比它寬或高的手機都會過，不用再測別的尺寸。
寬 360 是版面的下限（比這窄的手機，`index.html` 開頭會把版面撐成 360 再整頁縮小）；高 620 是開了「網頁縮放 150%」的手機換算過來的高度。

```sh
node tools/ui-check.mjs http://localhost:8765/ logs/ui           # 預設就是上面的條件
FIX=0 node tools/ui-check.mjs http://localhost:8765/ logs/ui-raw # 看不補償字型放大時的樣子
```

LINE 內建瀏覽器的「字型大小」會把字放大、框不變，而且不理會 `text-size-adjust`；遊戲啟動時用 `cancelTextZoom()`（`src/app.js`）量出倍率、把字級除回去。所以介面裡的字級請一律寫在 CSS 樣式表、用 px —— 寫在 JS 的行內樣式裡就不會被補償到。

## 出新圖

1. **提示詞＋參考圖**：英文提示詞寫清楚造型、指定純色背景（見下表）；參考圖帶既有立繪當畫風（`public/gargoyle.webp`、`public/soul_devourer.webp` 最準）。
   標著「不要長得像」的圖和要被換掉的舊圖不要給模型，它會照著畫。
2. **生圖**：Gemini，或內網 Spark（`172.16.8.19:8008`）上的 ComfyUI 跑 Qwen-Image 2.1。後者吃得進參考圖，畫風對得最準。
   Spark 是共用機，ComfyUI 是同事架的，用之前先確認沒人在跑重的工作。
3. **去背**：見下一節。

## 純色去背（加新圖用）

生圖模型不給透明背景，請它畫在一種純色背景上，再用這支去背（背景色自動從四個角判斷）：

```sh
pip install pillow               # 第一次用才需要
python tools/key-chroma.py 生好的圖.jpg public/新怪.webp        # 角色朝右
python tools/key-chroma.py 生好的圖.jpg public/新怪.webp flip   # 角色朝左時翻成朝右
```

**背景挑跟角色顏色差最遠的那一種**，撞色的部分會被一起扣掉：

| 角色主色 | 背景 |
|---|---|
| 紫、紅、粉、黑紅 | 綠 `#00FF00` |
| 綠、黃、褐 | 洋紅 `#FF00FF` |
| 藍、青、白光 | 黃 `#FFFF00` 或洋紅 |
| 紫＋毒綠（兩個都有） | 青 `#00FFFF` |

輸出後加進 `src/classes.js` 的 `OPTIONAL_ART`，並在怪物設定寫 `art` 與 `artScale`。
