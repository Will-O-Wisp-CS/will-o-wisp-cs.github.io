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
echo "== カバー画像用の Python・フォントを入れます"
dpkg -s python3-pil fonts-noto-cjk >/dev/null 2>&1 || { apt-get update -y; apt-get install -y python3-pil fonts-noto-cjk; }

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

# 設定ファイルにない項目だけ聞いて足す（入れ済みの値は変えない）。空のまま Enter なら飛ばす
umask 077
touch "$ENV_FILE"
chmod 600 "$ENV_FILE"
ask() {
  local key="$1" label="$2" secret="$3" value
  grep -q "^${key}=" "$ENV_FILE" && return 0
  if [ "$secret" = yes ]; then
    read -r -s -p "${label}（入力した文字は画面に出ません）: " value < /dev/tty; echo
  else
    read -r -p "${label}: " value < /dev/tty
  fi
  value="$(printf '%s' "$value" | tr -d '[:space:]')"
  [ -n "$value" ] && printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  return 0
}
echo "== 設定を入れます（入れ済みの項目は聞きません）"
ask DISCORD_BOT_TOKEN "Discord のボットのトークン" yes
ask ANTHROPIC_API_KEY "Anthropic の API キー" yes
echo "-- ここからはジャッジのリマインド用（まだなら空のまま Enter）"
ask JUDGE_SHEET_URL "ジャッジのスプレッドシートの URL" yes
ask DISCORD_GUILD_ID "Discord のサーバー ID" no
ask DISCORD_FORUM_ID "大会のフォーラムのチャンネル ID" no
ask DISCORD_ORGANIZER_ID "主催者（あなた）の Discord ユーザー ID" no
echo "-- スガツールの大会ページの自動作成用（まだなら空のまま Enter。あとで set-sugatool-token.sh でも入れられます）"
ask SUGATOOL_TOKEN "スガツールのトークン（ブラウザの開発者ツールの Console で copy(localStorage.token) してコピー）" yes

echo "== 常時動かす設定をします"
cp "$DIR"/src/discord/server/*.service "$DIR"/src/discord/server/*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now onibi-chat-update.timer
systemctl enable --now onibi-events.timer
systemctl enable --now onibi-sugatool.timer
# ボット用の大会スケジュールを今すぐ一度取る
systemctl start onibi-events.service || echo "大会スケジュールの取得に失敗しました（ログ: sudo journalctl -u onibi-events -n 20）"
systemctl enable onibi-chat.service
systemctl restart onibi-chat.service
sleep 5
systemctl --no-pager status onibi-chat.service | head -5
echo "== 完了。ログは: sudo journalctl -u onibi-chat -n 50"
