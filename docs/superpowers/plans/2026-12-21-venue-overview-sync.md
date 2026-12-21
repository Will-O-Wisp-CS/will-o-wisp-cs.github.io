# 大会概要アーティファクトと自動申請の同期 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `src/apply/venues.json` から大会概要アーティファクトの HTML を作り、スキルで変更→テスト→反映→公開し直しを1回で行えるようにする。

**Architecture:** 純粋関数 `overviewHtml` がひな形 `overview.html` に会場データ（JSON）を埋め込む。`export-overview.ts` が Node でファイルに書き出す。スキル `.claude/skills/venue-overview/SKILL.md` が手順とアーティファクトの slug を持つ。

**Tech Stack:** TypeScript（Node 22 の型除去で直接実行）、vitest

**Spec:** docs/superpowers/specs/2026-12-21-venue-overview-sync-design.md

## Global Constraints
- 対象は竜星の嵐新宿店（80人規模）と晴れる屋3（104人規模）だけ
- デッキ提出期間の終わり＝開催日の 23:59。参加表明受付＝開催日14日前 20:00〜受付開始の20分前
- 担当者メールアドレスはリポジトリに書かない（引数で渡す）
- Node で直接実行するファイルの import は `.ts` 拡張子付き。UI 文言・テスト名・コメントは日本語

## Review Focus
- 文面に `</script>` や `<` が入っても HTML が壊れない → JSON の `<` を `\u003c` にしてテスト
- 存在しない会場名 → エラーで止まる（テスト）
- 受付開始を変えたときスケジュールの時刻もずれる → 今のアーティファクトの JS をそのまま残す（変更なし）
- 晴れる屋3 のデッキ締切が翌日にならない → ひな形の締切計算を 23:59 に（テストでひな形の文字列を確認）
- 参加費は `common.entryFee` から「1,500円」と表示 → テスト

---

### Task 1: overviewHtml とひな形

**Files:**
- Create: `src/apply/overview.html`（今の嵐80のアーティファクトをもとに、会場データを `/*DATA*/` 1か所で受け取る形。デッキ締切は `at(date, 23*60+59)`）
- Create: `src/apply/overview.ts`, `src/apply/overview.test.ts`

**Interfaces:**
- Produces: `overviewHtml(template: string, file: VenueFile, venueName: string, mail: string): string` / `overviewTitle(venue: Venue): string`（`鬼火CS in ${name}（${capacity}人規模） 大会概要`）

- [ ] テスト: 嵐新宿店で title・大会名・「1,500円」「80名」・ジャッジ「06012」・メールが入る／`</script>` を含む賞品でも `</script>` が本文に1回しか出ない（閉じタグだけ）／知らない会場名で throw／ひな形に `6時間40分` 相当の `start + 400` がなく `23 * 60 + 59` がある
- [ ] 実装して `npx vitest run src/apply/overview.test.ts` が通る
- [ ] コミット

### Task 2: 書き出しスクリプトとスキル

**Files:**
- Create: `src/apply/export-overview.ts`（`node src/apply/export-overview.ts <会場名> <メール> <出力.html>`）
- Create: `.claude/skills/venue-overview/SKILL.md`（手順・slug 対応表）
- Modify: `.claude/CLAUDE.md`（フォルダ構成と自動申請のドメインルールに1行ずつ）

- [ ] 2会場を書き出し、Playwright で日付・受付を入れて表が出ることを確認
- [ ] `npm test` と `npm run build` が通る
- [ ] コミット・push

### Task 3: アーティファクトを公開し直す
- [ ] 2枚を書き出した HTML で `publish_files`（同じ slug）
