# Discord ボットの会話 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** メンション（またはボットの発言への返信）に、直前20件の会話を読んだ Claude Haiku 5.5 が返信する常駐ボットを作り、Google Cloud の e2-micro で動かせるようにする。

**Architecture:** 純粋な判定・組み立ては `src/discord/chat-plan.ts`（テストあり）。`src/discord/chat.ts` が discord.js で常時接続し、Anthropic SDK を呼ぶ。サーバー用の systemd 設定とセットアップスクリプトは `src/discord/server/`。

**Tech Stack:** Node 22（型を取り除いて直接実行）、TypeScript、vitest、discord.js 14、@anthropic-ai/sdk 1.x。

**Spec:** docs/superpowers/specs/2026-12-25-discord-chat-design.md

## Global Constraints

- モデルは `claude-haiku-5-5`、`output_config: { effort: 'low' }`、`max_tokens: 1000`
- 直前 20 件（メンションされたメッセージを含む）を読む
- 回数制限：1人1分に3回、全体で1日（JST）200回。超えたら黙る
- ボット（自分を含む）の発言には反応しない
- `stop_reason === 'refusal'`・エラーのときは返信せず、ログに残す
- 返信は `allowedMentions: { parse: [], repliedUser: true }`（@everyone などで人を呼ばない）
- トークン・API キーはログに出さない。サーバーでは `/etc/onibi-chat.env`（root のみ読める）
- Node で直接実行するファイルからの import は `.ts` 拡張子付き
- UI 文言・テスト名・コメントは日本語、コミットは `feat:` などの英語

## Review Focus

- 本文がメンションだけ（`<@ボット>` のみ）→ 直前の会話を元に返す（Task 1 のテストで固定）
- 本文中の `<@123>` は読めないので `@名前` に置き換えて AI に渡す（Task 1）
- 写真が多すぎる → AI に渡す画像は新しい順に最大 5 枚（Task 1）
- AI の返事が 2000 文字（Discord の上限）を超える・空 → 切る / 返さない（Task 1）
- 日付をまたいだら1日の回数がリセットされる（JST 0 時）（Task 1）

---

### Task 1: 判定と AI に渡す中身（chat-plan.ts）

**Files:**
- Create: `src/discord/chat-plan.ts`, `src/discord/chat-plan.test.ts`, `src/discord/persona.txt`

**Interfaces:**
- Produces:
  ```ts
  export type ChatMessage = {
    id: string; authorId: string; authorName: string; isBot: boolean;
    content: string;            // Discord の生の本文（<@id> を含む）
    imageUrls: string[];        // 画像の添付（content_type が image/）
    mentionIds: string[];       // メンションされたユーザー ID
    replyToAuthorId: string | null;
  };
  export function shouldReply(m: ChatMessage, botId: string): boolean;
  export class RateLimiter {
    constructor(opts: { perUserPerMinute: number; perDay: number });
    allow(userId: string, now: Date): boolean;   // 許すときだけ数える
  }
  export function buildSystem(persona: string, events: ScheduleEvent[], now: Date): string;
  export function buildMessages(history: ChatMessage[], target: ChatMessage, botId: string, names: Map<string, string>): MessageParam[];
  export function replyText(text: string): string | null;
  export const MODEL = 'claude-haiku-5-5', HISTORY_LIMIT = 20, MAX_IMAGES = 5;
  ```
  `MessageParam` は `import type { MessageParam } from '@anthropic-ai/sdk/resources/messages'`。

- [ ] **Step 1: 依存を入れる**：`npm install -D discord.js@^14.29.0 @anthropic-ai/sdk@^1.25.0`（プロジェクトの慣習どおり devDependencies）
- [ ] **Step 2: 失敗するテストを書く**（`chat-plan.test.ts`）
  - `shouldReply`：メンションあり→true / ボットへの返信→true / どちらもなし→false / 送り主がボット（mentionIds にボットがあっても）→false
  - `RateLimiter({perUserPerMinute:3, perDay:200})`：同じ人の4回目（1分以内）→false、61秒後→true / 別の人は別に数える / 201回目→false / JST の翌日0時を過ぎたら→true
  - `buildSystem`：persona の文を含む / 「今日は 2026-12-25（金）」を含む（now=2026-12-25T10:00+09:00）/ 今日以降の大会だけ `12/26(土) 竜星の嵐新宿店 開始 11:00 定員 80人` の形で含み、昨日の大会は含まない
  - `buildMessages`：戻り値は user 1件。テキストは時系列の `名前: 本文` 行で、ボットの行は `名前（あなた）: 本文`。`<@123>` は names から `@さかえだ`（不明なら `@だれか`）に。最後の行は `↑ この発言（さかえだ）に返信してください`。本文がメンションだけでも行は出る（`さかえだ: @マジウザ・オ・トロン`）。画像は該当行の直後に `{type:'image', source:{type:'url', url}}` で入り、合計で新しい方から最大 5 枚
  - `replyText`：前後の空白を削る / 空なら null / 2000 文字を超えたら 1999 文字＋`…`
- [ ] **Step 3: 実行して失敗を確認**：`npx vitest run src/discord/chat-plan.test.ts` → 関数がないので FAIL
- [ ] **Step 4: 実装する**。`persona.txt` は spec の「私の判断」のキャラ（生意気でノリがよく、2〜3文で短く、方言なし、鬼火CS（デュエル・マスターズの大会）のサーバーのボットであること、分からないことは分からないと言う、大会のことはスケジュールの情報だけで答える）
- [ ] **Step 5: テストと型が通るのを確認**：`npm test` と `npx tsc --noEmit` が成功
- [ ] **Step 6: コミット**（`feat: add pure helpers for Discord chat replies`）

### Task 2: 常駐ボット（chat.ts）

**Files:**
- Create: `src/discord/chat.ts`
- Modify: `package.json`（`"discord-chat": "node src/discord/chat.ts"`）

**Interfaces:**
- Consumes: Task 1 のすべて
- Produces: `npm run discord-chat`。環境変数 `DISCORD_BOT_TOKEN`・`ANTHROPIC_API_KEY`（なければ「設定がありません: …」で終了コード 1）

- [ ] **Step 1: 実装する**
  - discord.js の `Client`（intents: `Guilds`, `GuildMessages`, `MessageContent`）。`messageCreate` で `ChatMessage` に変換し `shouldReply` → `RateLimiter.allow`
  - `channel.messages.fetch({ limit: HISTORY_LIMIT, before: message.id })` に対象を足して古い順に。名前はサーバーでの表示名（`member?.displayName ?? author.username`）。メンションの名前は `message.mentions.users` から names を作る
  - `channel.sendTyping()` してから `new Anthropic().messages.create({ model: MODEL, max_tokens: 1000, output_config: { effort: 'low' }, system, messages })`
  - `stop_reason` が `refusal` ならログだけ。テキストブロックを繋いで `replyText` → `message.reply({ content, allowedMentions: { parse: [], repliedUser: true } })`
  - persona は起動時に `persona.txt` を読む。`events.json` は返信のたびに読む（サーバーが1日1回更新するため）
  - エラーは `console.error` に要約だけ（トークン・キーを含めない）。処理中の例外でプロセスを落とさない
  - `ready` で「ログインしました: ボット名」を出す
- [ ] **Step 2: 確認**：`npx tsc --noEmit` が成功。`env -u DISCORD_BOT_TOKEN npm run discord-chat` が「設定がありません」で終わる
- [ ] **Step 3: コミット**（`feat: add always-on Discord chat bot`）

### Task 3: サーバーの準備と説明

**Files:**
- Create: `src/discord/server/setup.sh`, `src/discord/server/onibi-chat.service`, `src/discord/server/onibi-chat-update.service`, `src/discord/server/onibi-chat-update.timer`, `src/discord/server/update.sh`, `docs/superpowers/specs/2026-12-25-discord-chat-setup.md`
- Modify: `.claude/CLAUDE.md`

- [ ] **Step 1: スクリプトと設定を書く**
  - `setup.sh`（root で実行・何度実行しても同じ結果）：Node 22（NodeSource）と git を入れる → ユーザー `onibi` を作る → `/opt/onibi` に main を clone → `npm ci` → `/etc/onibi-chat.env` がなければトークンとキーを `read -s` で聞いて作る（chmod 600）→ systemd の4ファイルを `/etc/systemd/system` に置き、`onibi-chat.service` と timer を有効化して起動
  - `onibi-chat.service`：`User=onibi`、`WorkingDirectory=/opt/onibi`、`EnvironmentFile=/etc/onibi-chat.env`、`ExecStart=/usr/bin/node src/discord/chat.ts`、`Restart=always`、`RestartSec=10`
  - `update.sh` と timer：毎日 4:17 JST に `git fetch` し、main が進んでいれば `git reset --hard origin/main && npm ci` してボットを再起動
- [ ] **Step 2: 確認**：`bash -n src/discord/server/*.sh` が成功
- [ ] **Step 3: 主催者向けの手順書を書く**（setup.md）：Message Content Intent / Anthropic の API キーと月の上限 / Google Cloud の申し込みと e2-micro（us-west1・us-central1・us-east1、標準ディスク 30GB、Debian）/ ブラウザの SSH で `curl -fsSL https://raw.githubusercontent.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io/main/src/discord/server/setup.sh | sudo bash` / 動いているかの確認（`systemctl status onibi-chat`、`journalctl -u onibi-chat -n 50`）/ 止め方
- [ ] **Step 4: CLAUDE.md**：コマンド `npm run discord-chat`、discord/ のファイル一覧に chat.ts・chat-plan.ts・persona.txt・server/、ドメインルールに「会話」の節（spec の決まったことの要約）
- [ ] **Step 5: 全体の確認**：`npm test`、`npm run build` が成功
- [ ] **Step 6: コミット**（`feat: add server setup for the Discord chat bot`）
