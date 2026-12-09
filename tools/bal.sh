#!/usr/bin/env bash
# 平衡量測（docs/balance.md 第六節）：固定種子跑一批自動遊玩，跑完印每個條件的結果。
#   CLS=rogue WHY='…' bash tools/bal.sh <tag> <每個條件幾局> <條件...>
# 條件：m<局外>:<派>（m1:venomschool、m0:skel、m0.5:pack）| m<局外>:<派>/t<第幾隻>（那隻首領故意輸掉、不拿獎勵，m1:phalanx/t3）
#       | random（局外點滿亂選）| still（站著不動）| zero（局外不點、不指定派）
#       | ban:<派或卡>（亂選、那一派／那張不出）| x<局外>/<局外項目>/<等級>/<派>（只把某一項局外設成某級）
# 第 i 局的種子 = (i + SEEDOFF) × 7919：程式沒改、種子沒換，重跑會得到一模一樣的結果
# 環境變數：CLS（職業，必填）、WHY（必填）、CLAUSE（必填，見下）、PORT（預設 8765）、PAR（同時幾局，最多 3）、SEEDOFF、HOLDOUT、PICKOV、BANOV
#   CLAUSE=<docs/core-design.md 的條目編號，0 是「一句話」那一節>：這批是為了哪一條跑的。對不上任何一條的實驗不是在做設計要的事
#   HOLDOUT=1：驗收用。種子換成這個 tag 專屬的一批（沒拿來調過的），要下結論的數字只能從這種批次來；
#             不加的是調整用的種子，同一批反覆看只能比改動前後
# 結果寫 .scratch/bal/<tag>/<條件>_<i>.log、why.txt、seed.txt；跑完印 tools/design-check.mjs 的驗收表（照設計條目列，不印「倒在第幾段」）
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
[ $# -lt 3 ] && { sed -n 2,8p "$0" >&2; exit 1; }
TAG=$1; RUNS=$2; shift 2
# 先寫這批要驗證什麼、預期結果、改動透過哪段程式碰到死因：寫不出機制的實驗不要跑
# （一次跑了三個實驗、兩個半小時全沒效：死因走的那段程式根本不吃那幾個數字，讀一分鐘程式就能排除）
[ -z "${WHY:-}" ] && { echo "bal.sh: 先設 WHY='驗證什麼／預期結果／透過哪段程式碰到死因' 再跑" >&2; exit 1; }
[ -z "${CLS:-}" ] && { echo "bal.sh: 先設 CLS=<職業>" >&2; exit 1; }
[ -z "${CLAUSE:-}" ] && { echo "bal.sh: 先設 CLAUSE=<docs/core-design.md 的條目編號>：這批是為了哪一條跑的（0 是「一句話」那一節）" >&2; exit 1; }
CLAUSE_TEXT=$(node "$ROOT/tools/design-check.mjs" --clause "$CLAUSE") || exit 1
echo "$CLAUSE_TEXT"
# 驗收批次的種子從 tag 算出來：換一個 tag 就是沒看過的一批，同一個 tag 重跑還是同一批
if [ "${HOLDOUT:-}" = 1 ]; then SEEDOFF=$((1000 + $(printf %s "$TAG" | cksum | cut -d' ' -f1) % 9000)); SEED_KIND=驗收; else SEED_KIND=調整用; fi
# 同時最多 3 局：6 局並行時系統記憶體不足，開發伺服器和量測全被停掉
PAR=${PAR:-3}
[ "$PAR" -gt 3 ] && { echo "bal.sh: PAR 最多 3" >&2; exit 1; }
OUT=$ROOT/.scratch/bal/$TAG
mkdir -p "$OUT"
printf '%s\n%s\n' "$CLAUSE_TEXT" "$WHY" > "$OUT/why.txt"
echo "${SEED_KIND}（SEEDOFF=${SEEDOFF:-0}）" > "$OUT/seed.txt"
# 跑的是哪一版程式：commit 加上還沒 commit 的改動。實驗改動還原了沒、這批量的是不是 commit 訊息說的那一版，事後才查得到
{ echo "版本 $(git -C "$ROOT" rev-parse --short HEAD)"; git -C "$ROOT" diff --stat HEAD -- src tools; } >> "$OUT/seed.txt"
jobs=()
for c in "$@"; do for i in $(seq 1 "$RUNS"); do jobs+=("$c#$i"); done; done
runone() {
  local c=${1%#*} i=${1#*#} meta=max pick=smart focus= policy=human ban= mset= throw=
  case $c in
    m*:*/t*) meta=${c%%:*}; meta=${meta#m}; focus=${c#*:}; throw=${focus#*/t}; focus=${focus%%/*};;
    m*:*) meta=${c%%:*}; meta=${meta#m}; focus=${c#*:};;
    x*) IFS=/ read -r meta mid mlv focus <<< "${c#x}"; mset="$mid:$mlv";;
    ban:*) ban=${c#ban:}; pick=random;;
    random) pick=random;;
    zero) meta=zero;;
    still) policy=still;;
    *) echo "bal.sh: 看不懂的條件 $c" >&2; return 1;;
  esac
  [ -n "${PICKOV:-}" ] && pick=$PICKOV
  [ -n "${BANOV:-}" ] && ban=$BANOV
  SEED=$(((i + ${SEEDOFF:-0}) * 7919)) META_SET=$mset BAN=$ban META=$meta PICK=$pick FOCUS=$focus THROW=$throw \
    node "$ROOT/tools/playtest.mjs" "http://localhost:${PORT:-8765}/" $policy "$c#$i" "$CLS" > "$OUT/$(echo "$c" | tr ':/' '__')_$i.log" 2>&1
}
for j in "${jobs[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$PAR" ]; do wait -n; done
  runone "$j" &
  sleep 3
done
wait
node "$ROOT/tools/design-check.mjs" "$OUT"
echo
echo "$CLAUSE_TEXT"
echo "WHY: $WHY"
echo "→ 結果跟預期不一樣、或這批白跑了：先寫下為什麼，再往下做"
