# 大会スレッドを1週間前の 20:00 にサーバーから立てる Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** スレッドを開催7日前の 20:00 JST にサーバーのボットが立てる（チェックリスト・ジャッジへのメンション込み）。GitHub の定時実行はやめる。

**Spec:** docs/superpowers/specs/2026-12-27-discord-thread-week-before-design.md

### Task 1: 対象の決め方（plan.ts）と見回りの判定（watch.ts）

- `targetEvents(events, now)`：開催日が今日〜今日+7日（JST 20:00 前は +6日）
- `src/discord/watch.ts`：`postCheckDue(events, now, known: Set<string>, dailyDoneOn: string | null): { due: boolean; today: string }`。対象の URL に `known` にないものがある、または JST 20:00 以降で `dailyDoneOn !== today` なら due
- テストを先に書き、失敗を確かめてから実装

### Task 2: サーバーの見回り（chat.ts）と GitHub の定時実行の停止

- `chat.ts`：毎分、`postCheckDue` が true なら `run()`（identify は不要なので何もしない関数に差し替え。notice はシートを読んで `judgeNotice`）。成功したら対象の URL を `known` に足し、20:00 以降なら `dailyDoneOn = today`。失敗はログ（URL なし）で次の分に再試行。リマインドと同じ `busy` で重ならないようにする
- `discord.yml`：`schedule` をやめ、先頭の説明を直す
- CLAUDE.md・手順書・全体像のページを直す
- `npm test`・`npx tsc --noEmit`・`npm run build` → コミット → main
