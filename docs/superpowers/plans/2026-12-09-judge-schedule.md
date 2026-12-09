# ジャッジ担当表（チャットで管理）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ジャッジの担当の大本を `src/shared/judges.json` にし、チャット（スキル `cs-judges`）で確認・変更・画像化できるようにして、帳簿のジャッジタブを消す。

**Architecture:** 担当表は JSON 1ファイル。突き合わせ・担当回数・検査は `src/shared/judges.ts` の純粋関数（vitest でテスト。実データの検査もテストに入れて deploy で止まるようにする）。スキルの Node CLI がこれを呼んで Markdown の表・検査結果・PNG（HTML を playwright で撮る）を出す。

**Tech Stack:** TypeScript（strict）、vitest、Node 22（型を取り除いて直接実行）、playwright（既存の devDependency）

**Spec:** `docs/superpowers/specs/2026-12-09-judge-schedule-design.md`

## Global Constraints

- `venue` は `ScheduleEvent.venue`（dmp-ranking.com の「鬼火CS in ○○」の ○○）と完全一致の表記
- 大会一覧は `mergeEventLists(archive.events, current.events)`（`src/shared/events.ts`）
- HJ・FJ の区別はしない。`judges` 配列の並びがそのまま表示順
- 受付は「開始の20分前〜開始」（`src/schedule/schedule.ts` の `receptionWindow`）
- 曜日の色は祝日優先（`src/shared/calendar.ts` の `dayKind`。自分で祝日を判定しない）。土＝青 / 日＝赤 / 祝日＝黄 / 平日＝なし
- Node で直接実行されるファイル（CLI とそこから import される `src/shared/judges.ts`）の import は `.ts` 拡張子付き
- UI 文言・テスト名・コメントは日本語。コミットは `feat:` / `fix:` / `chore:` 付き英語
- 機能フォルダ同士は import しない（`src/shared/judges.ts` は `src/schedule/` を import しない。CLI は `.claude/` 側なので可）
- チャットからの担当変更は `check` を通してから `main` に直接コミット・push。メッセージ `chore: update judge assignments`

## Review Focus

1. 会場名の表記ゆれ（全角/半角、「店」の有無）で大会一覧と合わない担当 → `check` が「大会一覧にない」と出す（Task 1 のテスト）
2. 同じ開催の `judges` に同じ名前が2回、前後に空白のある名前 → `check` が出す（Task 1）
3. 同じ開催日・同じ会場の大会が一覧に2件（昼夜開催など）→ どちらの担当か決まらないので `check` が出す（Task 1）
4. 担当がまだない開催 → 表では「未定」、担当回数には数えない（Task 1）
5. 大会のない月・形式の違う月（`2026-1`、`12月`）→ `show`/`image` は分かる文言で止まり、空の画像は作らない（Task 2）

---

## ファイル

- Create: `src/shared/judges.json` — 担当表（12月の初期データ）
- Create: `src/shared/judges.ts`, `src/shared/judges.test.ts` — 突き合わせ・担当回数・検査
- Create: `.claude/skills/cs-judges/SKILL.md`, `.claude/skills/cs-judges/judges.ts`（CLI）
- Delete: `src/tax/view-judges.ts`, `src/tax/judges.ts`, `src/tax/judges.test.ts`
- Modify: `src/tax/{store.ts, store-drive.test.ts, main.ts, app.ts, ledger.ts, view-settings.ts, tax.css}`, `.claude/CLAUDE.md`

---

### Task 1: 担当表と純粋関数

**Files:**
- Create: `src/shared/judges.json`, `src/shared/judges.ts`, `src/shared/judges.test.ts`

**Interfaces:**
- Consumes: `ScheduleEvent`, `mergeEventLists` from `./events.ts`
- Produces（`src/shared/judges.ts`）:
  ```ts
  export type JudgeAssignment = { date: string; venue: string; judges: string[] };
  export type JudgeFile = { assignments: JudgeAssignment[] };
  export type JudgeRow = { event: ScheduleEvent; judges: string[] };          // judges が空 = 未定
  export type JudgeCount = { name: string; count: number; days: string[] };  // days 例 '12/05', '12/13 新宿'
  export function monthRows(events: ScheduleEvent[], file: JudgeFile, month: string /* 'YYYY-MM' */): JudgeRow[];
  export function judgeCounts(rows: JudgeRow[]): JudgeCount[];
  export function shortVenue(venue: string): string;
  export function checkAssignments(file: JudgeFile, events: ScheduleEvent[]): string[]; // 空 = 問題なし
  ```

- [ ] **Step 1: `src/shared/judges.json` を書く**

`{ "assignments": [...] }`。設計書「12月の初期データ」の14行を、開催日・会場の順にそのまま（会場は `events.json` と同じ表記、ジャッジは表の「・」区切りの順）。例: `{ "date": "2026-12-13", "venue": "竜星の嵐新宿店", "judges": ["ペルソナ", "たか"] }`。2行で1開催ずつ、末尾改行あり、インデント2。

- [ ] **Step 2: 失敗するテストを書く（`src/shared/judges.test.ts`）**

テスト用の大会は `ev(date, venue, start)` で作る小さなヘルパー（`url` は `date+venue+start` から作る）。

```ts
describe('monthRows', () => {
  it('指定月の大会を開催日・開始時刻の順に並べ、担当を開催日・会場で突き合わせる', () => {
    // 12/13 フルコンプ千葉店 12:20, 12/13 竜星の嵐新宿店 10:30, 11/30 別の月 を渡す
    // → 12/13 新宿(10:30) → 12/13 千葉(12:20) の2行。新宿の judges は ['ペルソナ','たか']
  });
  it('担当のない開催は judges が空', () => { /* expect(rows[i].judges).toEqual([]) */ });
});
describe('judgeCounts', () => {
  it('回数の多い順、同じなら最初の担当日の順', () => {
    // たか 3回（12/01,12/06,12/08）, 3can 2回（12/05,12/12）, ペルソナ 2回（12/06,12/12）
    // → ['たか','3can','ペルソナ']
  });
  it('同じ日に開催が複数ある日だけ会場の短い名前を添える', () => {
    // 12/13 に新宿と千葉 → days に '12/13 新宿'。12/05 だけの日 → '12/05'
  });
  it('未定の開催は数えない', () => {});
});
describe('shortVenue', () => {
  it.each([
    ['竜星の嵐新宿店', '新宿'], ['フルコンプ千葉店', '千葉'], ['TSUTAYAレイクタウン', 'レイクタウン'],
    ['竜星のPAO秋葉原ロケット無線店', '秋葉原ロケット無線'], ['晴れる屋3', '晴れる屋3'],
  ])('%s → %s', (v, s) => expect(shortVenue(v)).toBe(s));
});
describe('checkAssignments', () => {
  it('問題がなければ空', () => {});
  it('大会一覧にない開催日・会場を見つける', () => {
    // venue '竜星の嵐 新宿店'（空白入り）→ 結果に '2026-12-13 竜星の嵐 新宿店' を含む1件
  });
  it('同じ開催日・会場が2行あるのを見つける', () => {});
  it('空の名前・前後に空白のある名前・同じ開催での名前の重複を見つける', () => {
    // judges: ['', ' たか', 'ペルソナ', 'ペルソナ'] → 3件
  });
  it('同じ開催日・会場の大会が一覧に2件あると、どちらの担当か決まらないので出す', () => {});
  it('リポジトリの judges.json は大会一覧と合っている', () => {
    // judges.json・events.json・events-archive.json を import し、
    // checkAssignments(file, mergeEventLists(archive.events, current.events)) が [] であること
  });
});
```

メッセージの文言は自由だが、どれも `YYYY-MM-DD 会場` を含めること（チャットでそのまま伝えるため）。

- [ ] **Step 3: 落ちるのを確かめる**

Run: `npx vitest run src/shared/judges.test.ts`
Expected: FAIL（`./judges` が見つからない）

- [ ] **Step 4: `src/shared/judges.ts` を実装する**

- 突き合わせのキーは `${date} ${venue}`。`monthRows` は `events` を `date.startsWith(month + '-')` で絞り、`date+start` 順
- `shortVenue`: 先頭の `竜星の嵐` / `竜星のPAO` / `フルコンプ` / `TSUTAYA` を外し、末尾の `店` を外す。空になったら元の名前
- `judgeCounts` の `days`: `MM/DD`。その日の行（`rows` 内）が2件以上なら `MM/DD ${shortVenue}`
- import は `./events.ts`（拡張子付き）

- [ ] **Step 5: 通るのを確かめる**

Run: `npx vitest run src/shared/judges.test.ts` → PASS。`npm test` と `npx tsc --noEmit` も通ること。

- [ ] **Step 6: Commit**

```bash
git add src/shared/judges.json src/shared/judges.ts src/shared/judges.test.ts
git commit -m "feat: add judge assignments table in repository"
```

---

### Task 2: スキル `cs-judges`（CLI と SKILL.md）

**Files:**
- Create: `.claude/skills/cs-judges/judges.ts`, `.claude/skills/cs-judges/SKILL.md`

**Interfaces:**
- Consumes: Task 1 の `monthRows`, `judgeCounts`, `checkAssignments`, `JudgeFile`；`mergeEventLists`, `formatEventDate`（`src/shared/events.ts`）；`dayKind`（`src/shared/calendar.ts`）；`receptionWindow`（`src/schedule/schedule.ts`）；`parseMonth`（`src/schedule/csv.ts`）
- Produces: `node .claude/skills/cs-judges/judges.ts show <YYYY-MM>` / `check` / `image <YYYY-MM> <出力先.png>`

- [ ] **Step 1: CLI の `show` と `check` を書く**

JSON は `readFile` + `JSON.parse`（リポジトリのルートから実行する前提で `src/shared/...` を読む）。

- `show`: 見出し `## 2026年12月 ジャッジ担当`、表 `| 開催日 | 会場 | 受付 | ジャッジ |`（開催日は `formatEventDate`、受付は `receptionWindow(start)`、ジャッジは `・` 区切り、空は `未定`）、続けて `### 担当回数` に `- たか 5回（12/01, 12/06 新宿, …）`。大会0件なら `2026年12月の大会はまだ登録されていません` を出して終了コード0
- `check`: 問題なしなら `問題ありません（N件）`・終了コード0。あれば1行ずつ出して終了コード1
- 月の形式が違えば `parseMonth` のメッセージで終了コード1。使い方が違えば使い方を出して終了コード1

- [ ] **Step 2: 動かして確かめる**

Run: `node .claude/skills/cs-judges/judges.ts show 2026-12`
Expected: 14行、12/12 秋葉原が `3can・ペルソナ・ジャイロ`、受付が `10:20〜10:40`。
Run: `node .claude/skills/cs-judges/judges.ts check` → `問題ありません（14件）`
Run: `node .claude/skills/cs-judges/judges.ts show 2027-08` → 未登録の文言。`show 12月` → 形式エラー。

- [ ] **Step 3: `image` を書く**

HTML 文字列を作り `playwright` の `chromium.launch()` → `page.setContent` → 要素のスクリーンショット（`deviceScaleFactor: 2`、幅 1080px、高さは内容なり）。デザインは主催者の「12月 ジャッジ一覧」に寄せる:
- 見出し「12月 ジャッジ一覧」（サイトのアクセント色：赤/紫/オレンジ系）
- 1行 = 開催日（`12/13`）＋曜日の丸（`dayKind` で 土＝青 / 日＝赤 / 祝日＝黄 / 平日＝灰）・開催地・`受付 10:10〜10:30`・ジャッジの札（角丸のラベルを横に並べる。未定は薄い「未定」札）。同じ日の2行目以降は日付と丸を出さない
- 下に担当回数（`たか 5回` と日付の一覧）
- フォント: `"Noto Sans JP","Yu Gothic","Meiryo","Hiragino Sans","WenQuanYi Zen Hei",sans-serif`。`document.fonts.check('16px "…"')` で上の候補がどれも無ければ「日本語フォントがありません」で止める
- 大会0件なら画像を作らず `show` と同じ文言で止める。Chromium が起動できなければそのエラーを伝えて終了コード1

- [ ] **Step 4: 画像を作って自分で見る**

Run: `node .claude/skills/cs-judges/judges.ts image 2026-12 <scratchpad>/judges-2026-12.png`
Read で画像を開き、14行・各行の担当・担当回数が `show` と一致、文字化け（豆腐）なし、札がはみ出していないことを確認。

- [ ] **Step 5: `SKILL.md` を書く**

frontmatter の `description` に発火例を入れる（「12月のジャッジ見せて」「12/12 のべっかをジャイロに」「ジャッジ一覧の画像作って」「誰が何回入ってる？」）。手順:
1. 見せる: `show`
2. 変える: `src/shared/judges.json` を編集 → `check` → `npm test -- src/shared/judges.test.ts` → `git add src/shared/judges.json && git commit -m "chore: update judge assignments"` → `git push origin HEAD:main`（push 先は `main`。失敗したら `git pull --rebase origin main` してやり直す）→ 変更後の行を `show` で見せる
3. 画像: `image`（出力先は scratchpad または `output/<月>月イベント画像/<月>月ジャッジ一覧.png`）→ 自分で見て確かめてから渡す
- 会場名は `show` の表記をそのまま使う。大会一覧にない開催は追加しない（まだ dmp-ranking に登録されていなければ、登録後の自動取得を待つよう伝える）
- 「たか」はジャッジとして入る日だけ書く

- [ ] **Step 6: Commit**

```bash
git add .claude/skills/cs-judges
git commit -m "feat: add cs-judges skill to show, edit and render judge assignments"
```

---

### Task 3: 帳簿のジャッジタブを消す

**Files:**
- Delete: `src/tax/view-judges.ts`, `src/tax/judges.ts`, `src/tax/judges.test.ts`
- Modify: `src/tax/store.ts`（`JUDGES` 定数・`loadJudges`・`saveJudges`・`Judges` の import）、`src/tax/store-drive.test.ts`（judges.json の describe 一式）、`src/tax/main.ts`（import・`Tab` の `'judges'`・タブ定義・`loadJudges` と `judges:`・`saveJudges`・`views` の `judges`）、`src/tax/app.ts`（`judges`・`saveJudges`・`Judges` import）、`src/tax/ledger.ts`（`judgeNames`・`venueColors`・`JudgeAssignment`・`Judges`・`VENUE_COLORS`・`VenueColor`）、`src/tax/view-settings.ts`（`judgeNamesCard`・`venueColorsCard`・`VENUE_COLOR_LABELS`・関連 import）、`src/tax/tax.css`（`.tax-judges*`, `.tax-judge-*`。**`.tax-travel fieldset.judge` は旅費入力の別物なので残す**。`view-input.ts` も触らない）

**Interfaces:** なし（削除のみ。`settings.json` に残る `judgeNames`・`venueColors` は読まなくなるだけ。保存時の `{...s}` でそのまま残ってよい）

- [ ] **Step 1: 上のとおり削除する**

- [ ] **Step 2: 残りがないことを確かめる**

Run: `grep -rn -i "judges\|judgeNames\|venueColor\|VENUE_COLOR\|tax-judge" src/tax`
Expected: ヒットなし（`fieldset.judge` / `'judge'` クラスの旅費関連だけは残る）

- [ ] **Step 3: テスト・型・ビルド**

Run: `npm test && npm run build` → すべて PASS、ビルド成功。

- [ ] **Step 4: 画面で確かめる**

`npm run dev` を立て、playwright で `/tax/` を開きコンソールエラーがないこと（ログイン前の画面まで。タブ一覧はログイン後なので、`main.ts` の `TABS` に `judges` がないことはコードで確認）。

- [ ] **Step 5: Commit**

```bash
git add -A src/tax
git commit -m "chore: remove judge tab from tax ledger"
```

---

### Task 4: CLAUDE.md を更新して push

**Files:**
- Modify: `.claude/CLAUDE.md`

- [ ] **Step 1: 書き換える**

- フォルダ構成: `.claude/` の行に `skills/cs-judges（ジャッジ担当表の表示・変更・画像。judges.ts 入り）` を足す。`tax/` の行から `judges.ts + view-judges.ts(ジャッジの割り当て)` を消す。`shared/` の行に `judges.json(ジャッジ担当表) / judges.ts(担当表の突き合わせ・検査)` を足す
- ドメインルール: 帳簿の「ジャッジタブは…」の行を消し、新しい節「### ジャッジ担当表（詳細は docs/superpowers/specs/2026-12-09-judge-schedule-design.md）」を足す。中身は Global Constraints の venue 表記・HJ/FJ なし・大会一覧にない開催は入れない・変更は check を通して main に直接コミット（`chore: update judge assignments`）・リポジトリ公開を了承済み

- [ ] **Step 2: 最終確認**

Run: `npm test && npm run build && node .claude/skills/cs-judges/judges.ts check` → すべて成功。

- [ ] **Step 3: Commit と push**

```bash
git add .claude/CLAUDE.md
git commit -m "chore: document judge assignments table"
git push -u origin main-ufgn3p
```

（このクラウドセッションの作業ブランチは `main-ufgn3p`。`main` へ入れるかは主催者に確認する。スキルの「変えたら main に push」は main に入った後の運用。）
