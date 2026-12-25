#!/usr/bin/env bash
# Discord ボットの会話を Google Cloud のサーバー（Debian）で動かす準備。root で実行する。何度実行してもよい。
# 使い方: curl -fsSL https://raw.githubusercontent.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io/main/src/discord/server/setup.sh | sudo bash
set -euo pipefail

REPO=https://github.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io.git
DIR=/opt/onibi
ENV_FILE=/etc/onibi-chat.env

if [ "$(id -u)" -ne 0 ]; then echo "sudo を付けて実行してください"; exit 1; fi

echo "== Node.js 22 と git を入れます"
if ! command -v node >/dev/null || ! node --version | grep -q '^v22\.'; then
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg git
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v git >/dev/null || apt-get install -y git

echo "== ボット用のユーザーとプログラムを用意します"
id onibi >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin onibi
if [ ! -d "$DIR/.git" ]; then
  git clone --depth 1 "$REPO" "$DIR"
else
  git -c safe.directory="$DIR" -C "$DIR" fetch --depth 1 origin main
  git -c safe.directory="$DIR" -C "$DIR" reset --hard origin/main
fi
chown -R onibi:onibi "$DIR"
sudo -u onibi bash -c "cd $DIR && npm ci --no-audit --no-fund"

if [ ! -s "$ENV_FILE" ]; then
  echo "== トークンとキーを入れます（入力した文字は画面に出ません）"
  read -r -s -p "Discord のボットのトークン: " DISCORD_BOT_TOKEN < /dev/tty; echo
  read -r -s -p "Anthropic の API キー: " ANTHROPIC_API_KEY < /dev/tty; echo
  umask 077
  printf 'DISCORD_BOT_TOKEN=%s\nANTHROPIC_API_KEY=%s\n' "$DISCORD_BOT_TOKEN" "$ANTHROPIC_API_KEY" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

echo "== 常時動かす設定をします"
cp "$DIR"/src/discord/server/onibi-chat.service "$DIR"/src/discord/server/onibi-chat-update.service "$DIR"/src/discord/server/onibi-chat-update.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now onibi-chat-update.timer
systemctl enable onibi-chat.service
systemctl restart onibi-chat.service
sleep 5
systemctl --no-pager status onibi-chat.service | head -5
echo "== 完了。ログは: sudo journalctl -u onibi-chat -n 50"
