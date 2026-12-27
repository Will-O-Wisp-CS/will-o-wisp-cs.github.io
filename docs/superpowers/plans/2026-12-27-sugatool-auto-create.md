# スガツールの大会ページの自動作成 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 開催7日前の 0:12 に、サーバーがカバー画像を作り、会場のテンプレートからスガツールの大会ページを作り、20:00 の Discord スレッドにそのリンクを載せる。

**Architecture:** 判定・中身の計算は `src/discord/sugatool.ts`（純粋関数）、通信と DM は入口 `src/discord/sugatool-run.ts`、画像は `src/discord/cover.py`（Pillow）。サーバーの `onibi-sugatool.timer`（毎日 0:12 JST）が入口を動かす。スレッドのリンクは認証不要のイベント一覧から探す。

**Tech Stack:** Node 22（.ts を直接実行。import は `.ts` 付き）、vitest、Python 3 + Pillow、systemd、Discord REST v10。

**Spec:** `docs/superpowers/specs/2026-12-27-sugatool-auto-create-design.md`

## Global Constraints

- API ベース `https://boi0m28318.execute-api.ap-northeast-1.amazonaws.com/v1/prod`、団体 `will_o_wisp_cs`。要ログインの呼び出しは `Authorization: Bearer <SUGATOOL_TOKEN>`、本文か query に `userId`（トークンの uid）
- 呼び出し（2026-12-27 に画面のプログラムで確認）:
  - `GET /events?orgId=will_o_wisp_cs`（認証不要）→ イベントの配列（`eventId`・`name`・`eventDate`・`eventUrl`・`operatorMembers[{userId,name}]`・`createdBy`）
  - `GET /orgs/will_o_wisp_cs`（認証不要）→ `{ members: [{ userId, displayName, handleName }] }`
  - `GET /orgs/will_o_wisp_cs/event-templates?userId=<uid>` → `{ templates: [{ templateId, name, settings, entryFieldConfig, coverImageKey }] }`
  - `POST /events` 本文 `{ ...settings, entryFieldConfig, orgId, userId, eventDate, eventUrl, operatorMemberIds }` → `{ eventId, ... }`。作成者は自動で運営になるので `operatorMemberIds` に入れない
  - 操作テスト用は `visibility: 'limited', isTest: true`（料金の対象外）
  - `POST /events/<id>/cover-image-url` 本文 `{ filename, contentType, userId }` → `{ uploadUrl, key, contentType }`、`PUT uploadUrl`（ヘッダー `Content-Type`）、`PUT /events/<id>` 本文 `{ coverImageKey, userId }`
  - 運営メンバーの更新は `PUT /events/<id>` 本文 `{ operatorMemberIds, userId }`（Task 4 で操作テスト用のページに対して確かめる）
  - ページの URL は `https://sugatool.nojigikucs.com/events/<eventId>`
- トークンは `<base64url の JSON {uid, iat, exp}>.<署名>`。90日。リポジトリ・ログ・DM に出さない
- カバー画像は 1200×675、JPEG（品質 85）で送る（画面と同じ）
- 曜日の四角の色：土＝青 / 日＝赤 / 祝日・平日＝黄（祝日優先。`src/shared/calendar.ts`）。受付＝開始の20分前
- 会場名・大会名は空白を除いて比べる（`竜星のPAO 秋葉原ロケット無線店` と `竜星のPAO秋葉原ロケット無線店`）
- 料金の項目は送らない。テンプレートの中身は変えない。同じ大会のページがあれば作らない
- UI 文言・テスト名・コメントは日本語。コミットは `feat:` などの英語

## Review Focus

- スガツールに手で作ったページがある大会（`eventUrl` が空で名前・日付だけ一致）→ 作らない（Task 2 のテスト `手で作ったページ（URL なし）も同じ大会とみなす`）
- 1週間を切ってから載った大会・サーバー停止で 7日前を逃した大会 → 次の実行で作る（Task 2 `開催が今日〜7日後でページのない大会`）
- ジャッジがスガツールの団体にいない・名前が違う → その人を除いて作り、DM で名前を知らせる（Task 2 `見つからない人は missing に入る`）
- トークンが期限切れ・壊れている → 何も送らず DM（Task 2 `decodeToken` の失敗、Task 4 の実行時チェック）
- 運営メンバーの合わせ直しでテンプレートの人・作成者を外さない（Task 2 `テンプレートの人と作成者は残す`）

---

### Task 1: 「名前」タブの「スガツールの名前」

**Files:**
- Modify: `src/discord/judges.ts`, `src/discord/judges.test.ts`

**Interfaces:**
- Produces: `JudgeSheet.sugatoolNames: Map<string, string>`（名前 → スガツールの名前。C列が空なら入れない）

- [ ] **Step 1: テスト**：`parseJudgeSheet` に「名前」タブ `名前,Discord ID,スガツールの名前` を渡し、`sugatoolNames.get('たか') === 'たか@鬼火'`、C列が空の人は `has('やまつば') === false`、C列の見出しがない古いシートでも読めて `size === 0`
- [ ] **Step 2: 失敗を確認**：`npx vitest run src/discord/judges.test.ts` → FAIL
- [ ] **Step 3: 実装**：「名前」タブの3列目を読む（見出しの確認は1・2列目のまま）
- [ ] **Step 4: 通る**：同じコマンドで PASS
- [ ] **Step 5: コミット** `feat: read sugatool names from the judge sheet`

### Task 2: スガツールの判定（純粋関数）

**Files:**
- Create: `src/discord/sugatool.ts`, `src/discord/sugatool.test.ts`

**Interfaces:**
- Consumes: `ScheduleEvent`（`shared/events.ts`）、`jstDate`（`plan.ts`）、`Assignment`・`JudgeSheet`・`findAssignment`（`judges.ts`）
- Produces:
  - 型 `SugaEvent = { eventId: string; name: string; eventDate: string; eventUrl?: string | null; operatorMembers?: { userId: string; name: string }[]; createdBy?: string }`、`SugaTemplate = { templateId: string; name: string; settings: Record<string, unknown>; entryFieldConfig: unknown }`、`SugaMember = { userId: string; displayName?: string; handleName?: string }`
  - `decodeToken(token: string): { uid: string; exp: Date } | null`
  - `tokenWarning(exp: Date, now: Date): 'expired' | 'day' | 'twoWeeks' | null`（期限切れ / 1日以内 / 14日以内）
  - `findPage(event: ScheduleEvent, pages: SugaEvent[]): SugaEvent | null`
  - `pagesToCreate(events: ScheduleEvent[], pages: SugaEvent[], now: Date): ScheduleEvent[]`
  - `findTemplate(templates: SugaTemplate[], venue: string): SugaTemplate | null`（ちょうど1件のときだけ）
  - `operatorIds(event: ScheduleEvent, sheet: JudgeSheet | null, members: SugaMember[], keep: string[]): { ids: string[]; missing: string[] }`
  - `createBody(template: SugaTemplate, event: ScheduleEvent, uid: string, operatorMemberIds: string[], test: boolean): Record<string, unknown>`
  - `pageUrl(eventId: string): string`
  - `const SUGA_ORG = 'will_o_wisp_cs'`

- [ ] **Step 1: テスト**（それぞれ1つの `it`）
  - `decodeToken`：`{uid:'U1',iat:1766823694,exp:1774599694}` を base64url にした `<中身>.sig` → `{uid:'U1', exp: new Date(1774599694000)}`。区切りなし・JSON でない・exp なし → `null`
  - `tokenWarning`：期限まで20日 → null、10日 → 'twoWeeks'、12時間 → 'day'、過ぎている → 'expired'
  - `findPage`：`eventUrl` が同じ → そのページ。URL なしで `name` が「鬼火CS in 竜星のPAO 秋葉原ロケット無線店」、日付が同じ、大会の venue が「竜星のPAO秋葉原ロケット無線店」→ 見つかる（手で作ったページ（URL なし）も同じ大会とみなす）。日付だけ同じ → null
  - `pagesToCreate`：now = 2026-12-27T00:12+09:00。開催 12/27〜1/3 でページのない大会だけ、日付順。1/4 は入らない。12/26 は入らない。ページのある大会は入らない（開催が今日〜7日後でページのない大会）
  - `findTemplate`：「鬼火CS in 竜星のPAO 秋葉原ロケット無線店」と venue「竜星のPAO秋葉原ロケット無線店」が一致。0件・2件 → null
  - `operatorIds`：割り当て HJ たか・FJ やまつば、`sugatoolNames` たか→「たか」、members に displayName「たか」だけ → `{ids: [keep..., たかの userId], missing: ['やまつば']}`（見つからない人は missing に入る）。displayName がなく handleName が一致しても見つかる。`keep` の人は重複せず先頭に残る（テンプレートの人と作成者は残す）。sheet が null・割り当てなし → `{ids: keep, missing: []}`
  - `createBody`：template.settings `{name:'鬼火CS in 晴れる屋3', maxParticipants:104, visibility:'public'}` → 本文に settings の値、`entryFieldConfig`、`orgId:'will_o_wisp_cs'`、`userId`、`eventDate:'2027-01-31'`、`eventUrl`（大会の url）、`operatorMemberIds`。`test: true` なら `visibility:'limited'`・`isTest:true`、false なら settings の visibility のまま・`isTest:false`
  - `pageUrl('abc')` → `'https://sugatool.nojigikucs.com/events/abc'`
- [ ] **Step 2: 失敗を確認**：`npx vitest run src/discord/sugatool.test.ts` → FAIL
- [ ] **Step 3: 実装**：比較用の正規化は `s.normalize('NFKC').replace(/\s/g, '')`。`operatorIds` の名前 → 人は、sheet の `sugatoolNames.get(名前) ?? 名前` を members の `displayName`、なければ `handleName` と正規化して比べる。作成者は `operatorMemberIds` に入れない（呼び出し側で `keep` から作成者を除く）
- [ ] **Step 4: 通る**
- [ ] **Step 5: コミット** `feat: add sugatool planning functions`

### Task 3: カバー画像

**Files:**
- Create: `src/discord/cover.py`, `src/discord/cover-args.ts`, `src/discord/cover-args.test.ts`, `src/discord/key-visual.jpg`（`.claude/skills/cs-schedule-poster/key-visual.jpg` をコピー）

**Interfaces:**
- Produces: `coverArgs(e: ScheduleEvent): string[]`（`cover.py` に渡す引数。`--date 12/27 --weekday 日 --kind sun --reception 12:00 --title "鬼火CS in フルコンプ千葉店"`。kind は `sat|sun|holiday|weekday`、`dayKind` から）。`cover.py --out <path> <引数>` が 1200×675 の PNG を書く

- [ ] **Step 1: テスト**：`coverArgs` に 2026-12-27（日）開始 12:20 フルコンプ千葉店 → 上の配列。2027-01-11（祝）→ `--kind holiday`。2027-01-30（土）→ `sat`
- [ ] **Step 2: 失敗を確認** → **Step 3: 実装** `coverArgs`（受付＝開始の20分前、曜日・kind は `shared/calendar.ts`）→ **Step 4: 通る**
- [ ] **Step 5: `cover.py` を書く**：背景は `key-visual.jpg` を幅 1200 に縮め上寄せで切り、下 45% を黒の半透明（上 0 → 下 0.85）で暗くする。左下に日付（数字・大）、曜日の四角（土 `#1E5BD8` / 日 `#D9262C` / 祝・平日 `#F2C200`、文字は白。黄のときは黒）、「受付」（小）と時刻＋`~`（中）、その下に大会名（中）。フォントは `/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc`（`fonts-noto-cjk`）。数字も同じフォント（見本を主催者に見せて決める）
- [ ] **Step 6: 見本**：`python3 src/discord/cover.py --out /tmp/…/sample.png $(node -e …coverArgs…)` で 12/27 フルコンプ千葉店を作り、今のサムネ（12/27 の画像）と並べて主催者に見せる。直す点があれば直す
- [ ] **Step 7: コミット** `feat: generate sugatool cover images`

### Task 4: 入口（作成・合わせ直し・DM）

**Files:**
- Create: `src/discord/sugatool-run.ts`
- Modify: `src/discord/discord.ts`（`dm(userId: string, content: string): Promise<void>`：`POST /users/@me/channels {recipient_id}` → `send`）、`package.json`（`"sugatool": "node src/discord/sugatool-run.ts"`）

**Interfaces:**
- Consumes: Task 1〜3 のすべて、`fetchJudgeSheet`、`newerSchedule`・`parseEvents`（`chat-plan.ts`）
- Produces: コマンド `node src/discord/sugatool-run.ts [--dry-run] [--test] [--only YYYY-MM-DD]`。環境変数 `SUGATOOL_TOKEN`・`DISCORD_BOT_TOKEN`・`DISCORD_ORGANIZER_ID`・`JUDGE_SHEET_URL`・`SCHEDULE_DIR`

- [ ] **Step 1: 実装**（通信のため自動テストなし）
  1. 大会：リポジトリと `SCHEDULE_DIR` の `events.json` の新しい方
  2. トークン：`decodeToken` が null または `tokenWarning` が 'expired' → DM「スガツールのログインが切れています」＋入れ直しの手順。ページの処理はしない。'day'・'twoWeeks' → その日の最初の実行で DM（日付をログに出し、同じ日の再実行では送らない：`/var/lib/onibi/sugatool-warned` に日付を書く）
  3. 一覧・団体メンバー・テンプレート・シート（失敗は null として続ける）を読む
  4. `pagesToCreate` の各大会：テンプレートなし → DM。あれば `operatorIds`（keep＝テンプレートの settings に運営が入っていればその人。作成者＝uid は除く）→ `createBody` → `POST /events` → `cover.py` で PNG → JPEG（品質 85）に変換 → アップロード → `coverImageKey` を更新。missing があれば DM
  5. 合わせ直し：今日〜開催日のページ（一覧で `findPage`）ごとに `operatorIds`（keep＝そのページの作成者以外で、テンプレートに入っている人）を計算し、今の `operatorMembers`（作成者を除く）と違えば `PUT /events/<id> {operatorMemberIds, userId}`
  6. `--dry-run`：送らずに「作る：大会・テンプレート名・運営メンバー（名前）・画像のパス」「合わせ直す：…」を表示し、画像は作る。`--test`：`createBody(..., test: true)`
  7. ログにトークン・シートの URL を出さない。スガツールのエラーは本文の `message` を出す
- [ ] **Step 2: 型チェック**：`npx tsc --noEmit` が通る
- [ ] **Step 3: コミット** `feat: create sugatool events from templates on the server`

### Task 5: スレッドにリンク

**Files:**
- Modify: `src/discord/plan.ts`, `src/discord/plan.test.ts`, `src/discord/run.ts`, `src/discord/run.test.ts`, `src/discord/chat.ts`, `src/discord/post.ts`

**Interfaces:**
- Consumes: `findPage`・`pageUrl`（Task 2）
- Produces: `starterMessage(e: ScheduleEvent, sugatoolUrl: string | null, organizerId?: string): string`。`RunOptions.sugatoolPages?: SugaEvent[]`

- [ ] **Step 1: テスト**：URL あり → 最後の行が `スガツール：https://sugatool.nojigikucs.com/events/abc`。null と organizerId → `スガツール：未作成 <@ORG>`。organizerId なし → `スガツール：未作成`。`run` に `sugatoolPages` を渡すと、立てる投稿の最初のメッセージにその大会のリンク
- [ ] **Step 2: 失敗を確認** → **Step 3: 実装**（`run` は `createPost` の最初のメッセージで、未作成のときだけ `allowed_mentions` に主催者。`chat.ts` の postStep と `post.ts` は `GET /events?orgId=…` を読んで渡す。読めなければ空の配列）→ **Step 4: 通る**
- [ ] **Step 5: コミット** `feat: link the sugatool page in the tournament thread`

### Task 6: サーバー・手順・ドキュメント

**Files:**
- Create: `src/discord/server/onibi-sugatool.service`, `src/discord/server/onibi-sugatool.timer`, `src/discord/server/set-sugatool-token.sh`
- Modify: `src/discord/server/setup.sh`, `src/discord/server/update.sh`, `src/discord/CLAUDE.md`, `.claude/CLAUDE.md`, `docs/superpowers/specs/2026-12-25-discord-chat-setup.md`, `docs/superpowers/specs/2026-10-04-sugatool-create-events-design.md`（冒頭に「2026-12-27 の設計で置き換え」）

- [ ] **Step 1: ユニット**：service は `Type=oneshot`、`User=onibi`、`WorkingDirectory=/opt/onibi`、`EnvironmentFile=/etc/onibi-chat.env`、`Environment=SCHEDULE_DIR=/var/lib/onibi`、`StateDirectory=onibi`、`ExecStart=/usr/bin/node src/discord/sugatool-run.ts`、`Restart=on-failure`・`RestartSec=15min`・`StartLimitBurst=4`・`StartLimitIntervalSec=2h`。timer は `OnCalendar=*-*-* 00:12:00 Asia/Tokyo`、`Persistent=true`
- [ ] **Step 2: setup.sh**：`apt-get install -y python3-pil fonts-noto-cjk`、`ask SUGATOOL_TOKEN "スガツールのログインのしるし（ブラウザの開発者ツールで localStorage.token）" yes`、`systemctl enable --now onibi-sugatool.timer`。update.sh も `enable --now onibi-sugatool.timer`
- [ ] **Step 3: set-sugatool-token.sh**：トークンを隠して聞き、`/etc/onibi-chat.env` の `SUGATOOL_TOKEN=` 行を差し替える（なければ足す）。`decodeToken` 相当で期限を表示（トークン本体は出さない）。使い方：`curl -fsSL …/set-sugatool-token.sh | sudo bash`
- [ ] **Step 4: 確認**：`bash -n` が通る、`npm test`・`npm run build` が通る
- [ ] **Step 5: ドキュメント**：`src/discord/CLAUDE.md` にスガツールの節（設計書の要点・ファイル）、`.claude/CLAUDE.md` の表（サーバーの行に「スガツールのページ作成（0:12）」、設定に `SUGATOOL_TOKEN`）、手順書に入れ方・入れ直し方
- [ ] **Step 6: コミット・main へ** `feat: run sugatool creation on the server daily`

### Task 7: 本番での確認（主催者と）

- [ ] **Step 1**：主催者がサーバーで `set-sugatool-token.sh`（または setup.sh）を実行してトークンを入れる
- [ ] **Step 2**：サーバーで `sudo -u onibi … node src/discord/sugatool-run.ts --dry-run` を実行し、作る予定と画像を確かめる
- [ ] **Step 3**：`--test --only <日付>` で操作テスト用のページを1件作り、主催者が中身（テンプレートの値・URL・画像・運営メンバー）を確かめる。運営メンバーの合わせ直し（`PUT operatorMemberIds`）もこのページで確かめる
- [ ] **Step 4**：問題なければ本番（タイマーに任せる）
