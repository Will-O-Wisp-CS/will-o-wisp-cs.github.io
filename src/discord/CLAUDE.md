# Discord のボット（src/discord/）

リポジトリ全体のルールは `.claude/CLAUDE.md`。ここはこのフォルダの決まりごと。

## ファイル

Discord の大会投稿（画面なし・Node 専用）: post.ts(手動実行の入口) / say.ts(指定のメッセージへの返信。「Discord で返信」から手動実行) / run.ts(1回分の実行。投稿を先に、開き直しはあと) / plan.ts(対象の大会・開き直し・文面) / discord.ts(Discord API) / checklist.ts + checklist.txt(チェックリストの項目) / judges.ts(ジャッジのスプレッドシートとメンションの文面) / reminder.ts(前日のリマインドの対象) / watch.ts(サーバーの見回りでフォーラムを読むか) / forums.json(年ごとのフォーラムの ID) / chat.ts(会話のボット。スレッドの作成・リマインドの見回りも。常時動かす) / chat-plan.ts(反応するか・回数制限・AI に渡す中身) / persona.txt(ボットのキャラ) / sugatool.ts(スガツールの判定・送る中身) / sugatool-run.ts(スガツールの大会ページ作成の入口。サーバーで毎日) / cover.py + cover-args.ts + key-visual.jpg + fonts/(カバー画像。フォントは Oswald・M PLUS 1p、OFL) / server/(サーバーの準備・systemd・毎日の更新)

## Discord の大会投稿（詳細は docs/superpowers/specs/2026-12-14-discord-checklist-design.md、準備は 2026-12-14-discord-setup.md）
- 大会スレッドはサーバーの会話のボット（`chat.ts`）が毎分の見回りで、開催7日前の 20:00 JST に立てる（2026-12-27 に変更。GitHub Actions の定時実行は数時間遅れるため。詳細は docs/superpowers/specs/2026-12-27-discord-thread-week-before-design.md）。`.github/workflows/discord.yml`（「Discord に大会の投稿」）は手動の試し用だけ（「確認だけ」が既定）
- 対象は `events.json` の開催日が今日（JST）から7日後までの大会（JST 20:00 前は6日後まで。20:00 を逃しても次の見回りで拾い、1週間を切ってから載った大会もすぐ立てる）。フォーラムを読むのは新しく対象に入った大会があるときと、20:00 以降の1日1回（開き直し）だけ（`watch.ts`）。大会1つにつきフォーラムに1投稿を立て、`checklist.txt` の見出し（■）と項目（・→ ⬜）を1行1メッセージで送る。チェックは人が ✅ のスタンプを押す
- 立てるフォーラムは開催日の年で決める：`forums.json`（年 → フォーラムの ID。2027 → 2027年用のフォーラム）にあればそこ、なければ `DISCORD_FORUM_ID`。立て済みの確認・開き直し・前日のリマインドは両方のフォーラムを見る。新しい年のフォーラムを作ったら `forums.json` に1行足す
- 投稿済みかどうかは最初のメッセージの大会詳細ページの URL で判定する。開催前にしまわれた投稿は1日1回開き直す（`auto_archive_duration` は 7日）
- 投稿のタイトルは `12/20(日) 集合 12:30 梅田`（集合＝受付開始の10分前、TSUTAYAレイクタウンだけ30分前（`plan.ts` の `GATHER_BEFORE_RECEPTION_BY_VENUE`）。大会名「鬼火CS in」は付けない）。最初のメッセージに集合・受付・開始・定員・大会詳細
- 手動実行の「この日の分だけ」（`only_date`）で、1日分だけ試しに立てられる（開き直しはしない）
- `checklist.txt` を直しても、立て済みの投稿は変えない
- `.github/workflows/discord-say.yml`（「Discord で返信」、手動のみ）で、メッセージ ID と文を入れるとボットがそのメッセージに返信する（チャンネル ID は空欄ならテキストチャンネルから探す）
- ジャッジへのメンション（詳細は docs/superpowers/specs/2026-12-26-discord-judge-mention-design.md）：割り当てはジャッジ専用の Google スプレッドシート（リンクを知っている全員が閲覧可。帳簿とは別）のタブ「割り当て」（開催日・会場・HJ・FJ…）「名前」（名前・Discord ID）「会場」（会場・集合場所）。スレッドを立てるとき、チェックリストのあとに担当・集合の日時と場所をメンションする。割り当てがなければ「ジャッジ未定」、シートが読めなければその旨で主催者（`DISCORD_ORGANIZER_ID`）を呼ぶ。通知は `allowed_mentions` で文面に出す人だけ
- ジャッジの割り当ては `judge-assign` スキルで、Discord のスクリーンショットから Google ドライブの「鬼火CS ジャッジ割り当て」に書き込む（シートの URL・ID はリポジトリに書かない）
- 前日のリマインドはサーバーの会話のボット（`chat.ts`）が JST 20:00〜23:59 に翌日の大会のスレッドへ1回送る。送り済みはスレッドのボットの「⏰ 明日の鬼火CS」で判定する
- 設定はサーバーの `/etc/onibi-chat.env`（`DISCORD_GUILD_ID`・`DISCORD_FORUM_ID`・`JUDGE_SHEET_URL`・`DISCORD_ORGANIZER_ID`）。手動実行用に GitHub の Secrets の `DISCORD_BOT_TOKEN`・`JUDGE_SHEET_URL`、Variables の `DISCORD_GUILD_ID`・`DISCORD_FORUM_ID`・`DISCORD_ORGANIZER_ID` にも同じ値。トークンとシートの URL はログに出さない

## Discord ボットの会話（詳細は docs/superpowers/specs/2026-12-25-discord-chat-design.md、準備は 2026-12-25-discord-chat-setup.md）
- Google Cloud の e2-micro（無料枠）で `src/discord/chat.ts` を systemd（`onibi-chat.service`）で常時動かす。GitHub Actions では動かさない
- ボットへのメンション（ボットを追加したときに Discord が作る同名のロールへのメンションも）、またはボットの発言への返信に反応し、直前20件の会話と画像（新しい方から5枚まで）を読んで `claude-haiku-5-5`（effort low、max_tokens 1000）で返信する。ボットの発言には反応しない
- 大会スケジュール（`events.json` の今日以降）を AI に渡す。キャラは `persona.txt`
- 回数制限は1人1分3回・全体で1日200回（JST）。超えたら黙る。AI が断ったとき・エラーのときも返さずログだけ
- 返信で人を呼ばない（`allowedMentions: { parse: [], repliedUser: true }`）。会話は保存しない
- トークン・API キーはサーバーの `/etc/onibi-chat.env`（root のみ）。リポジトリ・ログに出さない
- サーバーは毎日 4:17 JST に main を取り込み、変わっていればボットを入れ替える（`onibi-chat-update.timer`）
- 大会スケジュールはサーバーも毎日 0:07 JST に dmp-ranking.com から自分で取る（`onibi-events.timer`。失敗したら15分おきに4回まで。`SCHEDULE_DIR=/var/lib/onibi` に書き、リポジトリのファイルには触れない）。ボットはリポジトリの `events.json` とこの写しのうち `updatedAt` が新しい方を使う（`newerSchedule`）。GitHub の取得が遅れても 20:00 のスレッド作成に間に合わせるため（2026-12-27）

## スガツールの大会ページの自動作成（詳細は docs/superpowers/specs/2026-12-27-sugatool-auto-create-design.md）
- サーバーの `onibi-sugatool.timer` が毎日 0:12 JST に `sugatool-run.ts` を動かす。開催が今日〜7日後でページのない大会を、会場のテンプレート（スガツールの「鬼火CS in <会場名>」。空白は無視して比べ、ちょうど1件のときだけ）から作り、大会URL（dmp-ranking の大会詳細）・カバー画像（`cover.py`。キービジュアル＋日付・曜日・受付・大会名、1200×675、JPEG で送る）・運営メンバーを入れる。テンプレートの中身は変えない。料金の項目は送らない
- 同じ大会のページ（大会詳細の URL が同じ、または URL なしで大会名と開催日が同じ）があれば作らない。手で作ったページも同じ
- 運営メンバー＝シートの担当（HJ・FJ）。「名前」タブの3列目「スガツールの名前」（空なら名前と同じ）で団体メンバーの表示名・ハンドルネームと結びつける。開催日まで毎日合わせ直す。足し引きするのは「名前」タブのジャッジだけで、ほかの運営は触らない
- 20:00 のスレッドの最初のメッセージに `スガツール: <ページの URL>`。ページがなければ `スガツール: 未作成 <@主催者>`。一覧が読めなければ行ごと省く
- 失敗（テンプレートなし・スガツールのエラー・運営にできない人）とログインの期限（14日前・前日、切れたら毎回）は主催者に DM。スガツールに届かないときは15分おきに4回まで取り直し、DM は1日1回
- スガツールの API は画面のプログラムから読んだ非公式のもの（ベースは `sugatool.ts` の `SUGA_API`）。ログインはトークン（`/etc/onibi-chat.env` の `SUGATOOL_TOKEN`、90日。中身は base64url の `{uid, iat, exp}`）。入れ直しは `server/set-sugatool-token.sh`。トークンはリポジトリ・ログ・DM に出さない
- 試し：サーバーで `--dry-run`（送らずに予定と画像）、`--test`（スガツールの操作テスト用。料金の対象外）、`--only YYYY-MM-DD`
