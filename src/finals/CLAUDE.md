# 進出人数計算（src/finals/）

リポジトリ全体のルールは `.claude/CLAUDE.md`。ここはこのフォルダの決まりごと。

## ファイル

進出人数計算: index.html / main.ts(DOM) / input.ts / tournament.ts / swiss.ts / finals.ts / format.ts

## 進出人数計算（詳細は docs/superpowers/specs/2026-09-24-swiss-draw-calculator-design.md）
- 参加人数 25〜128 人。全試合勝率 50%、引き分け・両者敗北なしを前提に厳密計算
