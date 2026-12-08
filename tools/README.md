# 開發工具

遊戲本身不需要這些，只在調平衡、加新圖時用。

## 自動遊玩（調難度用）

在無頭瀏覽器裡快轉打完整局，一局幾分鐘跑完。改數值、加新怪之後，用它看勝率、法師在各階段被打中幾次、每種怪掉多少靈魂。

```sh
npm install                      # 第一次用才需要（Vite）；playwright 另外 npm i --no-save playwright
npm run dev                      # 另開一個終端機跑：開發伺服器在 8765
mkdir -p logs
for i in 1 2 3 4 5 6; do node tools/playtest.mjs http://localhost:8765/ human run$i > logs/run$i.log & done; wait
node tools/summarize.mjs logs
```

- `human`：像真人，看到預警 0.4 秒後才閃；`still`：站著不動，量「不會走位的玩家」撐到哪
- 機器人花錢、選卡都比真人有效率，**勝率會偏高**，拿來比較「改之前／改之後」，不是絕對難度
- 單局隨機性很大，至少跑 6 局再下結論
- `STUCK` 代表某一波打了超過 240 秒，會列出場上剩下的怪，通常是 bug

### 平衡量測（`docs/balance.md` 第六節的條件）

```sh
CLS=rogue WHY='驗證什麼／預期結果／透過哪段程式碰到死因' bash tools/bal.sh r1 8 m1:venomschool m0:venomschool random
```

- 固定種子（第 i 局 = (i + `SEEDOFF`) × 7919），改動前後跑同一批局面比；條件寫法見檔頭
- **沒寫 `WHY` 不給跑**：先想清楚這個改動透過哪段程式碰到死因，寫不出來的實驗多半白跑
- 同時最多 3 局（再多記憶體不夠，開發伺服器會被停掉）；結果在 `.scratch/bal/<tag>/`
- 每一大波那一列的 `out=` 是清怪火力（每秒對小怪打出的血，首領不算），`left=` 是地上沒撿的經驗。
  某一派看起來弱時先看這兩個：`out` 跟別派差很多是火力問題；`left` 一路變大、等級不動，多半是機器人沒撿經驗，不是遊戲弱
- 指定打哪幾隻首領：`BOSSES=CerberusBoss,HydraBoss`（代號見 `src/config.js` 的 `BOSS_KINDS`、`BOSS_SKINS`）；`GOD=1` 主角不會死，拿來看首領的外觀與招式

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
