# Discord のジャッジへのメンション Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** スレッドを立てるときにジャッジ担当をメンションし（④）、前日 20:00 JST にサーバーからリマインドする（⑤）。割り当ては Google スプレッドシートから読む。

**Architecture:** シートの読み取りと文面は `src/discord/judges.ts`（純粋＋fetch を注入）。④は `run.ts` に `notice` を渡して送る。⑤は `src/discord/reminder.ts`（純粋）と `chat.ts` の毎分の見回り。Discord REST は既存の `Discord` クラスに足す。

**Tech Stack:** Node 22（型を取り除いて直接実行）、TypeScript、vitest。

**Spec:** docs/superpowers/specs/2026-12-26-discord-judge-mention-design.md

## Global Constraints

- シートは `https://docs.google.com/spreadsheets/d/<ID>/gviz/tq?tqx=out:csv&sheet=<タブ名>`、タブは「割り当て」「名前」「会場」
- メンションは `<@ID>`。通知は `allowed_mentions: { parse: [], users: [...] }` で文面に出す ID だけ
- ⑤ は JST の 20:00〜23:59 に、翌日の大会へ1回。目印は `⏰ 明日の鬼火CS`
- シートの URL はログに出さない
- `JUDGE_SHEET_URL` が未設定なら④⑤は何もしない（今までどおり動く）
- Node で直接実行するファイルの import は `.ts` 付き。テスト名・コメントは日本語

## Review Focus

- シートの日付が `12/26`・`2026/12/26`・全角 → 大会の日付と一致する（Task 1）
- 会場名の前後に空白 → 一致する（Task 1）
- CSV のセルに引用符・カンマ → 正しく読む（Task 1）
- ⑤ を 20:00 前に起動 → 送らない。23:59 まで → 送る（Task 2）
- ⑤ を送ったあと再起動 → スレッドの目印を見て送らない（Task 2）

---

### Task 1: シートの読み取りと④の文面（judges.ts）、run.ts・post.ts への組み込み

**Files:** Create `src/discord/judges.ts`, `src/discord/judges.test.ts` / Modify `src/discord/plan.ts`（`gatherTime` を export）, `src/discord/discord.ts`（`send` に `userIds?`）, `src/discord/run.ts`, `src/discord/post.ts`, `.github/workflows/discord.yml`, 各テスト

**Interfaces:**
```ts
export type Assignment = { date: string; venue: string; hj: string; fj: string[] };   // date は 'YYYY-MM-DD' か 'MM-DD'
export type JudgeSheet = { assignments: Assignment[]; ids: Map<string, string>; places: Map<string, string> };
export type Notice = { content: string; userIds: string[] };
export function parseCsv(text: string): string[][];
export function sheetCsvUrl(sheetUrl: string, tab: string): string;            // ID が取れなければ throw（URL は含めない）
export function parseJudgeSheet(tabs: { assignments: string; names: string; places: string }): JudgeSheet;
export async function fetchJudgeSheet(sheetUrl: string, fetchFn?: typeof fetch): Promise<JudgeSheet>;
export function findAssignment(sheet: JudgeSheet, e: ScheduleEvent): Assignment | null;
export function judgeNotice(sheet: JudgeSheet | null, e: ScheduleEvent, organizerId: string): Notice;     // ④
export function reminderNotice(sheet: JudgeSheet, e: ScheduleEvent, organizerId: string): Notice;          // ⑤（Task 2 で使う）
// plan.ts: export function gatherTime(e: ScheduleEvent): string
// discord.ts: send(threadId, content, userIds?: string[])  userIds があれば allowed_mentions { parse: [], users: userIds }
// run.ts: RunOptions に notice?: (e: ScheduleEvent) => Notice | null（チェックリストのあとに送る）
```

- [ ] テスト（失敗を確認してから実装）
  - `parseCsv`：`"a","b,c"\n"d ""e""",f` → `[['a','b,c'],['d "e"','f']]`
  - `sheetCsvUrl('https://docs.google.com/spreadsheets/d/ABC_1-x/edit#gid=0','割り当て')` → `…/d/ABC_1-x/gviz/tq?tqx=out:csv&sheet=%E5%89%B2…`、ID なしは throw
  - `findAssignment`：`2026-12-26`・`2026/12/26`・`12/26`・`１２/２６` と会場 ` 梅田 ` が、大会 2026-12-26 梅田に一致。違う日・違う会場は null
  - `judgeNotice`：HJ たなか（ID 1）、FJ すずき（ID 2）・さとう（ID なし）、集合場所「2F 入口前」、開始 11:00 → 本文 `📣 ジャッジ担当\nHJ：<@1>　FJ：<@2> さとう\n集合：12/26(土) 10:30 梅田 2F 入口前\nよろしくお願いします！`、userIds `['1','2']`
  - `judgeNotice`：割り当てなし → `📣 ジャッジ未定です <@org>` を含み userIds `['org']`。sheet が null → `ジャッジの情報を読めませんでした <@org>`
  - `reminderNotice`：`⏰ 明日の鬼火CS、よろしくお願いします！\nHJ：<@1>　FJ：<@2> さとう\n集合：10:30 梅田 2F 入口前`
  - `Discord.send(…, ['1'])` の body に `allowed_mentions: { parse: [], users: ['1'] }`、userIds なしなら付けない
  - `run`：`notice` を渡すとチェックリストのあとにその本文と userIds で送る。確認だけならログに出す
- [ ] `post.ts`：`JUDGE_SHEET_URL` があれば `fetchJudgeSheet`。失敗したら sheet=null で続け、最後に終了コード 1（URL はログに出さない）。`DISCORD_ORGANIZER_ID` を使う。workflow に `JUDGE_SHEET_URL: ${{ secrets.JUDGE_SHEET_URL }}`・`DISCORD_ORGANIZER_ID: ${{ vars.DISCORD_ORGANIZER_ID }}`
- [ ] `npm test`・`npx tsc --noEmit` 成功 → コミット `feat: mention judges when creating tournament threads`

### Task 2: 前日リマインド（reminder.ts と chat.ts）、サーバー設定、説明

**Files:** Create `src/discord/reminder.ts`, `src/discord/reminder.test.ts` / Modify `src/discord/discord.ts`（`recentMessages`）, `src/discord/chat.ts`, `src/discord/server/setup.sh`, `docs/superpowers/specs/2026-12-25-discord-chat-setup.md`, `.claude/CLAUDE.md`

**Interfaces:**
```ts
export const REMINDER_MARK = '⏰ 明日の鬼火CS';
export function reminderTargets(events: ScheduleEvent[], now: Date): ScheduleEvent[];   // JST 20:00〜23:59 なら翌日の大会、それ以外は []
export function alreadyReminded(messages: { authorId: string; content: string }[], botId: string): boolean;
// discord.ts: recentMessages(channelId: string, limit: number): Promise<{ authorId: string; content: string }[]>
```

- [ ] テスト：`reminderTargets` は 2026-12-25 19:59 JST → []、20:00 → 12/26 の大会、23:59 → 12/26 の大会、12/26 00:00 → []（12/27 の大会があっても 20:00 前なので []）。`alreadyReminded` はボットの目印付きで true、他人の同じ文や目印なしで false。`recentMessages` は `GET /channels/c/messages?limit=50` を読んで `{authorId, content}` にする
- [ ] `chat.ts`：`JUDGE_SHEET_URL`・`DISCORD_GUILD_ID`・`DISCORD_FORUM_ID`・`DISCORD_ORGANIZER_ID` がそろえば、ログイン後に毎分見回る。対象ごとに、その日に済んだ URL を覚えて飛ばす → `listPosts` で URL が一致するスレッドを探す → `alreadyReminded` なら済み扱い → `fetchJudgeSheet` → `reminderNotice` を `send(thread, content, userIds)`。失敗はログ（URL なし）で、次の分に再試行
- [ ] `setup.sh`：既存の env に足りない項目だけ聞いて追記（トークン・キー・シート URL は非表示入力、ID は表示入力、空なら飛ばす）。再実行で既存の値は変えない
- [ ] 手順書にシートの作り方・GitHub の設定・セットアップの再実行を追記。CLAUDE.md の Discord の節に④⑤とファイル（judges.ts・reminder.ts）を追記
- [ ] `npm test`・`npx tsc --noEmit`・`npm run build`・`bash -n` 成功 → コミット `feat: remind judges the day before from the server`
