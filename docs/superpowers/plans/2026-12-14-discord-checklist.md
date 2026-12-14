# Discord 大会チェックリスト Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 毎日の GitHub Actions で、承認済みの大会ごとに Discord のフォーラムへ投稿を立ててチェックリストを1行ずつ送り、開催前にしまわれた投稿を開き直す。

**Architecture:** 判定・文面は純粋関数（`checklist.ts`・`plan.ts`）、Discord API の呼び出しは `discord.ts`（`fetch` を注入してテスト）、`post.ts` が環境変数と `events.json` を読んでつなぐ。ボットは待ち受けせず、REST API（HTTP で投稿を作る窓口）だけを使う。

**Tech Stack:** TypeScript（strict）, Node 22（型を取り除いて直接実行、`fetch`・`WebSocket` は標準）, vitest, GitHub Actions

**Spec:** `docs/superpowers/specs/2026-12-14-discord-checklist-design.md`

## Global Constraints

- 置き場所は `src/discord/`。機能フォルダ同士は import しない。共通は `src/shared/events.ts`（`ScheduleEvent`, `formatEventDate`）を使う
- `post.ts` から import されるファイル内の import は `.ts` 拡張子付き（Node で直接実行するため）。テストファイルは既存どおり拡張子なしでよい
- 依存パッケージを増やさない
- テスト名・コメント・ログは日本語。コミットメッセージは `feat:` などの接頭辞付き英語
- 日付の判定は JST（UTC+9）
- 受付＝開始の20分前〜開始
- 自動アーカイブまでの時間は `auto_archive_duration: 10080`（7日）
- トークン（`DISCORD_BOT_TOKEN`）はログに出さない
- `events.json` は手で編集しない

## Review Focus

- 月末の判定が JST で行われる: 定時実行は UTC 15:30（＝JST 0:30）。`2026-12-30T15:30:00Z` は JST 12/31 なので翌月分も対象 → Task 2 のテスト
- 人が立てた投稿・最初のメッセージに大会詳細の URL がない投稿は「どの大会でもない」として扱い、壊れない（立て直しも開き直しもしない） → Task 2 のテスト
- `checklist.txt` を Windows のメモ帳で保存して CRLF・BOM・行末の空白が入っても、同じメッセージになる → Task 1 のテスト
- Discord が 429（送りすぎ）を返したら待って送り直し、投稿が欠けない → Task 3 のテスト
- アーカイブ済みの投稿が100件を超えても、さかのぼり期間内はすべて調べる（ページをたどる） → Task 3 のテスト

---

### Task 1: チェックリストの読み取り（checklist.ts）

**Files:**
- Create: `src/discord/checklist.txt`
- Create: `src/discord/checklist.ts`
- Test: `src/discord/checklist.test.ts`

**Interfaces:**
- Produces: `checklistMessages(text: string): string[]` — ファイルの中身から、送るメッセージを順に返す

- [ ] **Step 1: `checklist.txt` を作る** — 中身は設計書「チェックリストの項目」の最初の内容をそのまま（`■受付` 〜 `・最終結果csvファイルの送信`、末尾改行あり）

- [ ] **Step 2: 失敗するテストを書く**

```ts
describe('checklistMessages', () => {
  it('■ は太字の見出し、・ は ⬜ 付きの項目になる', () => {
    expect(checklistMessages('■受付\n・デッキリスト締切時刻の変更\n')).toEqual(['**■受付**', '⬜ デッキリスト締切時刻の変更']);
  });
  it('・ のない行も項目、空行は無視する', () => {
    expect(checklistMessages('ツイート\n\n')).toEqual(['⬜ ツイート']);
  });
  it('CRLF・BOM・前後の空白を無視する', () => {
    expect(checklistMessages('﻿■大会中\r\n ・抽選の実施 \r\n')).toEqual(['**■大会中**', '⬜ 抽選の実施']);
  });
  it('同梱の checklist.txt は見出し3つ・項目7つ', () => {
    const text = readFileSync(new URL('./checklist.txt', import.meta.url), 'utf8');
    const messages = checklistMessages(text);
    expect(messages.filter((m) => m.startsWith('**■'))).toHaveLength(3);
    expect(messages.filter((m) => m.startsWith('⬜ '))).toHaveLength(7);
  });
});
```

- [ ] **Step 3: 失敗を確認** — Run: `npx vitest run src/discord/checklist.test.ts` / Expected: FAIL（`checklistMessages` がない）

- [ ] **Step 4: `checklistMessages` を実装** — 行の先頭の `・` を1つ外したあとに空なら無視

- [ ] **Step 5: 成功を確認** — Run: `npx vitest run src/discord/checklist.test.ts` / Expected: PASS

- [ ] **Step 6: Commit** — `git add src/discord/checklist.* && git commit -m "feat: add Discord checklist items"`

---

### Task 2: 対象の大会・文面・開き直しの判定（plan.ts）

**Files:**
- Create: `src/discord/plan.ts`
- Test: `src/discord/plan.test.ts`

**Interfaces:**
- Consumes: `ScheduleEvent`, `formatEventDate` from `../shared/events.ts`
- Produces:
  - `type ForumPost = { id: string; archived: boolean; url: string | null }` — `url` は最初のメッセージから取り出した大会詳細の URL（なければ null）
  - `targetEvents(events: ScheduleEvent[], now: Date): ScheduleEvent[]` — 投稿の対象。開催日が JST の今日以降、かつ今月の大会。今日が今月の最終日なら翌月の大会も（12月なら翌年1月）
  - `postsToCreate(events: ScheduleEvent[], posts: ForumPost[], now: Date): ScheduleEvent[]` — `targetEvents` のうち、`posts` に同じ `url` がないもの（日付・開始時刻順）
  - `postsToReopen(events: ScheduleEvent[], posts: ForumPost[], now: Date): string[]` — `archived` で、`url` が `events` の開催日が今日以降の大会に当たる投稿の id
  - `postTitle(e: ScheduleEvent): string` — `'12/20(土) 13:00 鬼火CS in 梅田'`
  - `starterMessage(e: ScheduleEvent): string` — 下のテストの5行
  - `eventUrlIn(text: string): string | null` — 本文中の最初の `https://www.dmp-ranking.com/event.asp?…`（空白・改行まで）

- [ ] **Step 1: 失敗するテストを書く**（`ev(date, start, venue, url)` の小さなヘルパーで `ScheduleEvent` を作る。`capacity: 64`）

```ts
const JST = (s: string) => new Date(`${s}+09:00`);

it('月の途中は今日以降の今月の大会だけ', () => {
  const r = targetEvents([ev('2026-12-13'), ev('2026-12-14'), ev('2026-12-31'), ev('2027-01-03')], JST('2026-12-14T00:30:00'));
  expect(r.map((e) => e.date)).toEqual(['2026-12-14', '2026-12-31']);
});
it('月末（JST）は翌月の大会も。UTC ではまだ 12/30 でも JST 12/31 なら対象', () => {
  const r = targetEvents([ev('2026-12-31'), ev('2027-01-03'), ev('2027-02-01')], new Date('2026-12-30T15:30:00Z'));
  expect(r.map((e) => e.date)).toEqual(['2026-12-31', '2027-01-03']);
});
it('立て済みの URL は立てない。人の投稿（url null）は無視', () => {
  const a = ev('2026-12-20', '13:00', '梅田', 'https://www.dmp-ranking.com/event.asp?A');
  const b = ev('2026-12-21', '10:30', '新宿', 'https://www.dmp-ranking.com/event.asp?B');
  const posts = [{ id: '1', archived: false, url: a.url }, { id: '2', archived: false, url: null }];
  expect(postsToCreate([b, a], posts, JST('2026-12-14T00:30:00'))).toEqual([b]);
});
it('開き直すのは、しまわれていて開催日が今日以降の大会の投稿だけ', () => {
  const past = ev('2026-12-13', '10:30', 'X', 'U1'), today = ev('2026-12-14', '10:30', 'Y', 'U2');
  const posts = [
    { id: 'p', archived: true, url: 'U1' }, { id: 't', archived: true, url: 'U2' },
    { id: 'open', archived: false, url: 'U2' }, { id: 'gone', archived: true, url: 'U9' }, { id: 'human', archived: true, url: null },
  ];
  expect(postsToReopen([past, today], posts, JST('2026-12-14T00:30:00'))).toEqual(['t']);
});
it('タイトルと最初のメッセージ', () => {
  const e = ev('2026-12-20', '13:00', '梅田', 'https://www.dmp-ranking.com/event.asp?ShopID=1&EventID=2&Seq=1');
  expect(postTitle(e)).toBe('12/20(日) 13:00 鬼火CS in 梅田');
  expect(starterMessage(e)).toBe([
    '📅 12/20(日) 鬼火CS in 梅田',
    '受付 12:40〜13:00 / 開始 13:00',
    '定員 64人',
    '大会詳細: https://www.dmp-ranking.com/event.asp?ShopID=1&EventID=2&Seq=1',
    '終わった項目に ✅ のスタンプを押してください',
  ].join('\n'));
  expect(eventUrlIn(starterMessage(e))).toBe(e.url);
});
it('受付が 0:00 をまたぐ開始時刻でも壊れない', () => {
  expect(starterMessage(ev('2026-12-20', '00:10', 'X', 'U'))).toContain('受付 23:50〜00:10');
});
it('URL のない本文は null', () => {
  expect(eventUrlIn('よろしくお願いします')).toBeNull();
});
```

注: 2026-12-20 は日曜。`formatEventDate` が曜日を出すので期待値はそれに合わせる。

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run src/discord/plan.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — JST の今日は `new Date(now.getTime() + 9h).toISOString().slice(0, 10)`（`shared/events.ts` の `nextEventDay` と同じやり方）。月の最終日は翌日の月が変わるかで判定

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run src/discord/plan.test.ts` / Expected: PASS

- [ ] **Step 5: Commit** — `git commit -m "feat: decide which Discord posts to create and reopen"`

---

### Task 3: Discord API（discord.ts）

**Files:**
- Create: `src/discord/discord.ts`
- Test: `src/discord/discord.test.ts`

**Interfaces:**
- Consumes: `ForumPost`, `eventUrlIn` from `./plan.ts`
- Produces: `class Discord`
  - `constructor(token: string, options?: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => Date })`
  - `identify(): Promise<void>` — Gateway に一度つないで識別し切る（下記）
  - `listPosts(guildId: string, forumId: string): Promise<ForumPost[]>` — 進行中＋さかのぼり期間内のアーカイブ済み。各投稿の最初のメッセージを読み `url` を入れる
  - `createPost(forumId: string, title: string, content: string): Promise<string>` — 返り値はスレッド ID
  - `send(threadId: string, content: string): Promise<void>`
  - `reopen(threadId: string): Promise<void>`

API（ベース `https://discord.com/api/v10`、ヘッダー `Authorization: Bot <token>`、`Content-Type: application/json`）:
- 進行中: `GET /guilds/{guild}/threads/active` → `{ threads }` のうち `parent_id === forumId`
- アーカイブ済み: `GET /channels/{forum}/threads/archived/public?limit=100[&before=<ISO>]` → `{ threads, has_more }`。`before` は前のページの最後の `thread_metadata.archive_timestamp`。`archive_timestamp` が `now − 40日` より古いスレッドが出たらそこで打ち切る（`ARCHIVED_LOOKBACK_DAYS = 40`。開催前の投稿は立ててから32日以内で、しまわれても毎日開き直されるので、これより古いものは調べなくてよい）
- 最初のメッセージ: `GET /channels/{thread}/messages/{thread}`。404 なら `url: null`
- 投稿: `POST /channels/{forum}/threads` `{ name, auto_archive_duration: 10080, message: { content } }` → `.id`
- 送信: `POST /channels/{thread}/messages` `{ content }`。送信の後に 500ms 待つ
- 開き直し: `PATCH /channels/{thread}` `{ archived: false, auto_archive_duration: 10080 }`
- 429: 本文の `retry_after`（秒）だけ待って同じ要求を送り直す（5回まで）。それ以外の 2xx 以外は `Error('Discord API <method> <path>: <status> <本文>')`（トークンを含めない）
- Gateway: `new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json')`。op 10 を受けたら op 2 `{ token, intents: 0, properties: { os: 'linux', browser: 'will-o-wisp-cs', device: 'will-o-wisp-cs' } }` を送り、`t === 'READY'` で閉じて終わる。15秒で来なければ閉じて警告ログだけ出し、処理は続ける（一度でも接続済みなら送信には不要なため）

- [ ] **Step 1: 失敗するテストを書く**（`fetch` は URL と method を記録し、決めた応答を順に返すスタブ。`sleep` は待ち時間を記録するだけ）

```ts
it('429 が返ったら retry_after だけ待って送り直す', async () => {
  // 1回目 429 { retry_after: 1.5 }、2回目 200
  await discord.send('t1', '⬜ ツイート');
  expect(calls.filter((c) => c.url.endsWith('/channels/t1/messages'))).toHaveLength(2);
  expect(sleeps).toContain(1500);
});
it('アーカイブ済みはページをたどり、40日より古いところで打ち切る', async () => {
  // now = 2026-12-14。1ページ目 100件（has_more: true、最後の archive_timestamp 2026-12-01）、
  // 2ページ目に 2026-11-20 と 2026-10-01 の2件（has_more: true）→ 3ページ目は取らない
  const posts = await discord.listPosts('g', 'f');
  expect(posts).toHaveLength(101);  // 進行中0件＋1ページ目100＋2ページ目の 11-20 の1件（10-01 は 40日より古い）
  expect(calls.some((c) => c.url.includes('before=2026-12-01'))).toBe(true);
});
it('進行中は指定のフォーラムの分だけ、最初のメッセージから url を取る。404 は null', async () => { /* parent_id 違いは除外 */ });
it('投稿は name・auto_archive_duration 10080・message.content を送りスレッド ID を返す', async () => { /* body を検査 */ });
it('エラーの文言にトークンを含めない', async () => { /* 403 → rejects、message に token を含まない */ });
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run src/discord/discord.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装**（`identify` は単体テストしない。Task 4 の手動実行で確かめる）

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run src/discord/discord.test.ts` / Expected: PASS

- [ ] **Step 5: Commit** — `git commit -m "feat: add Discord REST client for forum posts"`

---

### Task 4: 入口・ワークフロー・ドキュメント（post.ts）

**Files:**
- Create: `src/discord/post.ts`
- Create: `.github/workflows/discord.yml`
- Modify: `package.json`（scripts に `"discord": "node src/discord/post.ts"`）
- Modify: `.claude/CLAUDE.md`（フォルダ構成に `discord/`、コマンドに `npm run discord`、ドメインルールに「Discord の大会投稿」の節。設計書のパスと要点：投稿済みは URL で判定・開催前は毎日開き直す・項目は `checklist.txt`・項目の変更は新しい投稿から）
- Create: `docs/superpowers/specs/2026-12-14-discord-setup.md` — 主催者向けの準備手順（設計書「準備」の4項目を、Developer Portal の画面の言葉で順に。略語には元の名前を添える）

**Interfaces:**
- Consumes: Task 1〜3 のすべて
- Produces: なし

`post.ts` の流れ:
1. `DISCORD_BOT_TOKEN`・`DISCORD_GUILD_ID`・`DISCORD_FORUM_ID` がなければ、足りない名前を出して exit 1
2. `dryRun = process.env.INPUT_DRY_RUN === 'true'`（定時実行は空なので本当に投稿する）
3. `src/shared/events.json` と `checklist.txt` を `readFile` で読む
4. `identify()` → `listPosts()` → `postsToCreate` と `postsToReopen`
5. 開き直し → 立てる（`createPost(postTitle, starterMessage)` の後、`checklistMessages` を順に `send`）。dry run は各操作を `[確認だけ] …` とログに出すだけ（Gateway にもつながない）
6. 最後に「立てた n件 / 開き直した m件」をログと `GITHUB_STEP_SUMMARY`（あれば）に出す。途中のエラーはそのまま投げて exit 1（どの投稿の途中かをログに出す）

`discord.yml`:
- `name: Discord に大会の投稿`、`on: schedule: cron '30 15 * * *'` と `workflow_dispatch`（入力 `dry_run`: boolean、既定 true、説明「確認だけ（投稿しない）」）
- `concurrency: discord`、`permissions: contents: read`
- 手順: `actions/checkout@v4` → `actions/setup-node@v4`（node 22）→ `npm run discord`（`npm ci` は不要。依存を使わない）
- env: `DISCORD_BOT_TOKEN: ${{ secrets.DISCORD_BOT_TOKEN }}`、`DISCORD_GUILD_ID: ${{ vars.DISCORD_GUILD_ID }}`、`DISCORD_FORUM_ID: ${{ vars.DISCORD_FORUM_ID }}`、`INPUT_DRY_RUN: ${{ inputs.dry_run }}`
- 冒頭のコメントに: 投稿済みは最初のメッセージの URL で判定するので、最初のメッセージを消す・書き換えると二重に立つ

- [ ] **Step 1: `post.ts`・`package.json`・`discord.yml` を書く**

- [ ] **Step 2: 型と全テスト** — Run: `npm test && npx tsc --noEmit` / Expected: すべて PASS、型エラーなし

- [ ] **Step 3: 環境変数なしの動作** — Run: `npm run discord` / Expected: 足りない3つの名前を出して exit 1。トークンは出ない

- [ ] **Step 4: dry run は手元では試さない** — dry run でも投稿済みかを調べるため `listPosts` で API を呼ぶ（本物のトークンが要る）。確認は主催者がボットを用意した後、下の「本番前の確認」で行う

- [ ] **Step 5: CLAUDE.md と準備手順を書く**

- [ ] **Step 6: Commit** — `git commit -m "feat: post Discord checklist threads from GitHub Actions"`

## 本番前の確認（主催者と一緒に）
- テスト用のフォーラムで本実行し、投稿・見出し・⬜ の並び、✅ を押せること、しまわれた投稿にスタンプを押せるかを確かめる
- 2回続けて実行し、二重に立たないことを確かめる
