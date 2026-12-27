#!/usr/bin/env bash
# スガツールのログインのしるし（トークン）を入れ直す。root で実行する。
# 使い方: curl -fsSL https://raw.githubusercontent.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io/main/src/discord/server/set-sugatool-token.sh | sudo bash
# トークンは PC のブラウザでスガツールにログインし、開発者ツールの Console で copy(localStorage.token) を実行してコピーする
set -euo pipefail
ENV_FILE=/etc/onibi-chat.env
if [ "$(id -u)" -ne 0 ]; then echo "sudo を付けて実行してください"; exit 1; fi
read -r -s -p "スガツールのトークン（入力した文字は画面に出ません）: " token < /dev/tty; echo
token="$(printf '%s' "$token" | tr -d '[:space:]"')"
[ -n "$token" ] || { echo "空なので何もしません"; exit 1; }
# 期限だけを表示する（トークン本体は出さない）
TOKEN="$token" node -e '
const p = process.env.TOKEN.split(".");
try { const j = JSON.parse(Buffer.from(p[0], "base64url").toString()); console.log("期限: " + new Date(j.exp * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })); }
catch { console.log("期限を読めませんでした（形式がちがうかもしれません。そのまま入れます）"); }'
umask 077
touch "$ENV_FILE"
grep -v '^SUGATOOL_TOKEN=' "$ENV_FILE" > "$ENV_FILE.tmp" || true
printf 'SUGATOOL_TOKEN=%s\n' "$token" >> "$ENV_FILE.tmp"
mv "$ENV_FILE.tmp" "$ENV_FILE"
chmod 600 "$ENV_FILE"
echo "入れました。次の 0:12 から使います。今すぐ試すなら: sudo systemctl start onibi-sugatool.service && sudo journalctl -u onibi-sugatool -n 20 --no-pager"
