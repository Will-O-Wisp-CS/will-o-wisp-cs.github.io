# Discord ボットの会話を動かす準備（主催者向け）

メンションされたボットが AI（Claude Haiku）で返信するための準備です。設計は 2026-12-25-discord-chat-design.md。

## 1. Discord：メッセージの中身を読む許可

1. https://discord.com/developers/applications でボットのアプリを開く
2. 左の「Bot」→「Privileged Gateway Intents」の **Message Content Intent** をオンにして保存

## 2. Anthropic：API キーと月の上限

1. https://platform.claude.com/ にログイン（アカウントがなければ作る）
2. 「Billing」でクレジットを買う（前払い）
3. 「Limits」で月の上限（目安 5ドル）を設定する
4. 「API Keys」でキーを作る。画面に一度しか出ないので、次の手順まで閉じない。**チャットには貼らない**

## 3. Google Cloud：無料のサーバーを1台作る

1. https://console.cloud.google.com/ に申し込む（クレジットカードの登録が必要）
2. 「Compute Engine」→「VM インスタンス」→「インスタンスを作成」
3. 次のように選ぶ（無料枠の条件。申し込み時に最新の条件も確認する）
   - リージョン：`us-west1`・`us-central1`・`us-east1` のどれか
   - マシンタイプ：`e2-micro`
   - ブートディスク：Debian、標準永続ディスク 30GB まで
4. 作成

## 4. サーバーでボットを動かす

1. VM インスタンスの一覧で「SSH」を押す（ブラウザに黒い画面が開く）
2. 次の1行を貼って Enter

   ```bash
   curl -fsSL https://raw.githubusercontent.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io/main/src/discord/server/setup.sh | sudo bash
   ```

3. 途中で Discord のボットのトークンと Anthropic の API キーを聞かれるので、貼って Enter（文字は画面に出ません）
4. 最後に `active (running)` と出れば動いています。Discord でボットにメンションして試す

## 動いているかの確認・止め方

- 状態：`sudo systemctl status onibi-chat`
- 記録（ログ）：`sudo journalctl -u onibi-chat -n 50`
- 止める：`sudo systemctl stop onibi-chat`（ずっと止めるなら `sudo systemctl disable --now onibi-chat`）
- トークン・キーを入れ直す：`sudo rm /etc/onibi-chat.env` のあと、4 の1行をもう一度

## 更新

- 毎日 4:17（日本時間）に GitHub の main を取ってきて、変わっていればボットを入れ替える
- キャラを変えるときは `src/discord/persona.txt` を直して main に入れる（翌朝から反映。すぐなら `sudo systemctl start onibi-chat-update`）

## 大会スレッドの作成とジャッジへのメンション（7日前の 20:00 に立てる、前日 20:00 にリマインド）

2026-12-27 から、大会スレッドはこのサーバーのボットが開催7日前の 20:00 に立てる（設計は 2026-12-27-discord-thread-week-before-design.md）。下の 3 のサーバーの設定（サーバー ID・フォーラム ID）がないと立たない。

設計は 2026-12-26-discord-judge-mention-design.md。

### 1. ジャッジ用のスプレッドシート

1. Google スプレッドシートを新しく作る（帳簿とは別）
2. 下のタブ名を正確に付け、1行目に見出しを入れる
   - **割り当て**：`開催日 | 会場 | HJ | FJ1 | FJ2 | FJ3`（開催日は `2026-12-26` か `12/26`。会場は大会スケジュールの表記と同じ）
   - **名前**：`名前 | Discord ID`（Discord ID は、開発者モードで相手を右クリック →「ユーザーIDをコピー」）
     - **Discord ID の列は先に「表示形式」→「数字」→「書式なしテキスト」にしてから貼る**。数字のままだと `1.23E+17` のように丸められ、その人はメンションされません
   - **会場**：`会場 | 集合場所`（例：`竜星のPAO千葉中央店 | 2F 入口前`）
3. 右上の「共有」→「一般的なアクセス」を **「リンクを知っている全員」（閲覧者）** にする
4. URL をコピーする。**リンクを知っていれば誰でも見られるので、人に渡さない**

### 2. GitHub（④ スレッドを立てるときの連絡）

リポジトリの Settings → Secrets and variables → Actions で
- Secrets に `JUDGE_SHEET_URL`（シートの URL）
- Variables に `DISCORD_ORGANIZER_ID`（自分の Discord ユーザー ID。ジャッジ未定・読めないときに呼ばれる）

### 3. サーバー（⑤ 前日のリマインド）

サーバーの黒い画面で、セットアップの1行をもう一度実行する。足りない項目だけ聞かれる。
- ジャッジのスプレッドシートの URL
- Discord のサーバー ID（サーバー名を右クリック →「サーバーIDをコピー」）
- 大会のフォーラムのチャンネル ID（フォーラムを右クリック →「チャンネルIDをコピー」）
- 主催者（あなた）の Discord ユーザー ID

ログに `ジャッジにリマインドしました` と出れば送れています。

## ボット用の大会スケジュールの取得（2026-12-27 追加）

サーバーが毎日 0:07 JST に dmp-ranking.com から大会スケジュールを取り、`/var/lib/onibi/events.json` に置く（`onibi-events.timer`）。ボットはリポジトリの `events.json` と新しい方を使う。GitHub Actions の取得が数時間遅れても、20:00 のスレッド作成は最新の大会で行える。

入れるには、サーバーでセットアップの1行（上の `curl … setup.sh | sudo bash`）をもう一度実行する（設定は入れ済みなので何も聞かれない）。確認は `systemctl list-timers onibi-events.timer` と `sudo journalctl -u onibi-events -n 20`。

## スガツールの大会ページの自動作成（2026-12-27 追加）

1. PC のブラウザでスガツールにログインし、開発者ツール（F12）の Console で `copy(localStorage.token)` を実行する（トークンがコピーされる。画面には出ない）
2. サーバーでセットアップの1行（上の `curl … setup.sh | sudo bash`）を実行する。カバー画像用の Python・フォントが入り、スガツールのトークンを聞かれるので貼る（入力は画面に出ない）
3. 試す：`cd /opt/onibi && sudo -u onibi env $(sudo cat /etc/onibi-chat.env | xargs) SCHEDULE_DIR=/var/lib/onibi node src/discord/sugatool-run.ts --dry-run`

トークンは90日で切れる。期限の14日前と前日にボットが DM で知らせるので、1. のあと `curl -fsSL https://raw.githubusercontent.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io/main/src/discord/server/set-sugatool-token.sh | sudo bash` で入れ直す。
