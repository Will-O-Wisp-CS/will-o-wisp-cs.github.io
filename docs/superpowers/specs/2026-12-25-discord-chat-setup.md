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
