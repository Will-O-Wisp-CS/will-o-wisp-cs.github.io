# Discord 大会投稿ボットの準備手順

「Discord に大会の投稿」（`.github/workflows/discord.yml`）を動かすために、主催者が一度だけ行う準備。料金はかからない。
設計は `2026-12-14-discord-checklist-design.md`。

## 1. ボットを作る（Discord Developer Portal）
Discord Developer Portal（Discord が開発者向けに用意している管理画面）https://discord.com/developers/applications を開き、Discord のアカウントでログインする。

1. 右上の **New Application** を押し、名前（例: `鬼火CS チェックリスト`）を入れて作る。この名前がボットの名前になる
2. 左の **Bot** を開き、**Reset Token** を押してトークン（ボットの合い言葉。人に見せない）を表示し、控える
   - トークンは一度しか表示されない。なくしたらもう一度 Reset Token で作り直す（古いものは使えなくなる）
3. 同じ画面の **Privileged Gateway Intents**（特別な権限）は、どれもオンにしなくてよい

## 2. ボットをサーバーに招待する
1. 左の **OAuth2** → **URL Generator** を開く
2. **SCOPES** で `bot` にチェック
3. 下に出る **BOT PERMISSIONS** で次の5つにチェック
   - View Channels（チャンネルを見る）
   - Send Messages（メッセージを送信。フォーラムでは「投稿を作成」の意味になる）
   - Send Messages in Threads（スレッドでメッセージを送信）
   - Read Message History（メッセージ履歴を読む）
   - Manage Threads（スレッドの管理。しまわれた投稿を開き直すため）
4. 一番下の **GENERATED URL** をコピーしてブラウザで開き、鬼火CSのサーバーを選んで認証する

## 3. フォーラムチャンネルを用意する
1. サーバーにフォーラムチャンネルを作る（例: `大会チェックリスト`）
   - チャンネルの種類に「フォーラム」が出ないときは、サーバー設定の「コミュニティ」を有効にする
2. フォーラムの設定で **「投稿にタグを必須にする」はオフ** にしておく（オンだとボットの投稿が失敗する）
3. フォーラムをボットに見せないように権限を絞っている場合は、ボット（またはボットのロール）に上の5つの権限を付ける

## 4. サーバーとフォーラムの ID を調べる
1. Discord の **ユーザー設定 → 詳細設定 → 開発者モード** をオンにする
2. サーバーのアイコンを右クリック（スマホは長押し）→ **サーバーIDをコピー**。これが `DISCORD_GUILD_ID`（guild はサーバーのこと）
3. フォーラムチャンネルを右クリック → **チャンネルIDをコピー**。これが `DISCORD_FORUM_ID`

## 5. GitHub に設定を入れる
リポジトリの **Settings → Secrets and variables → Actions** を開く。

| タブ | 名前 | 値 |
|---|---|---|
| Secrets（隠して保存） | `DISCORD_BOT_TOKEN` | 1-2 で控えたトークン |
| Variables（そのまま保存） | `DISCORD_GUILD_ID` | 4-2 のサーバー ID |
| Variables | `DISCORD_FORUM_ID` | 4-3 のフォーラムの ID |

## 6. 試す
1. リポジトリの **Actions → Discord に大会の投稿 → Run workflow** を、「確認だけ」にチェックを入れたまま実行する
   - ログに「[確認だけ] 投稿を立てる: …」と、立てる予定の投稿とチェックリストが出れば設定は正しい
2. 「確認だけ」のチェックを外してもう一度実行すると、本当に投稿される
3. 以後は毎日 0:30 に自動で動く（月末は翌月分をまとめて立てる）

## 困ったとき
- ログに `設定がありません` → 5 の名前の綴りを確認する
- `401` → トークンが違う。1-2 で作り直して Secrets を入れ直す
- `403` / `Missing Access` / `Missing Permissions` → 2 の権限か、3-3 のフォーラムの権限が足りない
- 投稿が途中で止まった → 欠けた投稿を Discord で消してから、Run workflow でもう一度実行する
