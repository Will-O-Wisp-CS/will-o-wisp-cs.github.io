# リモートCSの申請 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Google ドキュメントの URL からリモートCSを申請する GitHub Actions を足す。

**Architecture:** 画面操作（ログイン〜申請）を `apply.ts` から `session.ts` に移して共用し、入力の中身だけを差し替える。ドキュメントの解釈と値の組み立ては純粋関数。

**Tech Stack:** Node（型を取り除いて直接実行）, Playwright, vitest。依存は増やさない。

**Spec:** docs/superpowers/specs/2026-12-23-remote-cs-apply-design.md

## Global Constraints
- 会場選択式の「大会を申請」の動きは変えない。Node で実行するファイル間の import は `.ts` 付き
- 「確認だけ」が既定。URL・メール・パスワードはログに出さない

## Review Focus
- 前月のドキュメントをコピーして日付を直し忘れている → 曜日・題名との不一致で止まる（Task 2）
- ドキュメントに新しい「■」項目が増えた → 黙って捨てずに止まる（Task 2）
- 「可」で「不可」を選ばない → 完全一致を優先する（Task 3）
- 全角の数字・コロン → 読める（Task 2）
- 画面に項目がない → 全部まとめて報告し、保存しない（Task 3）

### Task 1: 画面操作の共用
- [ ] `findMonthRow(html, year, month, today, kind = '')` が `【リモートデュエマ】` の行を選べるテストと実装（menu.ts）
- [ ] `session.ts` に `runRequests({ requests, targets, year, month, dryRun, kind, fill })` を切り出し、`apply.ts` から使う。既存テストが通る

### Task 2: ドキュメントの解釈（remote-doc.ts）
- [ ] `parseDocUrl(text)` / `htmlToText(html)` / `parseRemoteDoc(title, text)` のテストと実装

### Task 3: 値の組み立てと入力（remote-fields.ts, remote.ts）
- [ ] `buildRemoteFields(doc, mail)` / `pickOption(options, wanted)` のテストと実装
- [ ] `remote.ts`（入口）。偽の管理画面を相手に、確認だけ・本番・項目なしの3通りを動かす

### Task 4: ワークフローと説明
- [ ] `.github/workflows/apply-remote.yml` とその入力のテスト、package.json の `apply-remote`、CLAUDE.md
- [ ] `npm test` と `npm run build`
