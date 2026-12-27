# ポイント計算（src/points/）

リポジトリ全体のルールは `.claude/CLAUDE.md`。ここはこのフォルダの決まりごと。

## ファイル

ポイント計算: index.html / main.ts(DOM) / input.ts / points.ts

## ポイント計算（詳細は docs/superpowers/specs/2026-09-27-ranking-points-calculator-design.md）
- 獲得pt = floor(基礎pt × 人数倍率 × ジャッジ倍率)。対象順位外・参加25人未満は 0pt
- 倍率表は公式画像（下期 DMPランキングポイント倍率）の転記。`src/points/points.ts` の `TIERS` を式で生成しない
- 浮動小数誤差を避けるため倍率は ×10 の整数で計算する
- 小数点以下の切り捨ては公式未確定。ページの前提条件にその旨を表示している
- 129〜256位の基礎ポイント10ptは公式確定済み（2026-10-01）。前提条件には表示しない
