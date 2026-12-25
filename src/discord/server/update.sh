#!/usr/bin/env bash
# GitHub の main が進んでいれば取り込んでボットを入れ替える（onibi-chat-update.timer から毎日実行）
set -euo pipefail
DIR=/opt/onibi
git -c safe.directory="$DIR" -C "$DIR" fetch --depth 1 origin main
if [ "$(git -c safe.directory="$DIR" -C "$DIR" rev-parse HEAD)" = "$(git -c safe.directory="$DIR" -C "$DIR" rev-parse origin/main)" ]; then
  echo "変更なし"
  exit 0
fi
git -c safe.directory="$DIR" -C "$DIR" reset --hard origin/main
chown -R onibi:onibi "$DIR"
sudo -u onibi bash -c "cd $DIR && npm ci --no-audit --no-fund"
cp "$DIR"/src/discord/server/onibi-chat.service "$DIR"/src/discord/server/onibi-chat-update.service "$DIR"/src/discord/server/onibi-chat-update.timer /etc/systemd/system/
systemctl daemon-reload
systemctl restart onibi-chat.service
echo "更新しました: $(git -c safe.directory="$DIR" -C "$DIR" log --oneline -1)"
