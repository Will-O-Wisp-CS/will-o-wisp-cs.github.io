# 鬼火CS 計算ツール

鬼火CS（デュエル・マスターズの大会）向けの静的サイト。GitHub Pages で公開。

公開URLは https://will-o-wisp-cs.github.io/ （リポジトリ名 `will-o-wisp-cs.github.io` のユーザーサイト）。

- `/` — メインページ（公式Xのプロフィールと各ページへのカード）
- `/finals/` — 決勝トーナメント進出人数計算（スイスドロー予選の確率計算）
- `/points/` — DMPランキングポイント計算（順位・参加人数・ジャッジ有無から獲得pt）
- `/schedule/` — 鬼火CS 大会スケジュール（dmp-ranking.com の大会日程から毎日自動取得）
- `/tax/` — 主催者用の帳簿（青色申告）。データは本人の Google ドライブに保存。メニュー・トップのカードには載せない

## 技術構成

Vite 8（rolldown）+ TypeScript（strict）+ vitest。フレームワーク・ランタイム依存なし。

```bash
npm run dev     # 開発サーバー（.claude/launch.json の vite-dev は port 5173）
npm test        # vitest
npm run build   # tsc + vite build → dist/
npm run fetch-schedule   # dmp-ranking.com から src/shared/events.json を更新（Node 専用）
npm run export-csv -- 2026-10 <出力先.csv>   # 指定月の大会を「開催日,開催地,定員,受付」の CSV に（Node 専用）
npm run apply   # 公認CSサポートの申請（Node 専用。普段は GitHub Actions の「大会を申請」から実行）
npm run apply-remote   # リモートCSの申請（Node 専用。GitHub Actions の「リモートCSを申請」から実行）
npm run discord # Discord のフォーラムに大会ごとの投稿とチェックリスト（Node 専用。GitHub Actions の「Discord に大会の投稿」から手動で試す。普段はサーバーの会話のボットが立てる）
npm run discord-chat   # メンションに AI（Claude Haiku）で返信し、大会スレッドの作成・前日のリマインドも行うボット（Node 専用。常時動かす。普段は Google Cloud のサーバーの systemd が実行）
```

`main` への push で `.github/workflows/deploy.yml` が test → build → Pages デプロイを行う。
同じワークフローが毎日 0:07 JST（予備で 3:07・6:07 にも。cron `7 15,18,21 * * *`。毎時0分は GitHub が混んで遅れるため）に `fetch-schedule` を実行し、`events.json` か `events-archive.json` が変わったときだけ bot がコミットしてデプロイする。

## フォルダ構成

```
.claude/     CLAUDE.md（このファイル）、launch.json（開発サーバー設定。git 管理外）、skills/cs-schedule-csv（月別大会一覧 CSV のスキル）、skills/cs-schedule-poster（月の開催スケジュール画像のスキル。month.ts・poster.py・key-visual.jpg 入り）、skills/venue-overview（大会概要の更新。venues.json とアーティファクトの同期）、skills/judge-assign（スクリーンショットからジャッジの割り当てをスプレッドシートに書き込む）
.github/     GitHub Actions（Pages デプロイ）
docs/superpowers/specs, plans   設計書と実装計画
src/         Vite の root。HTML・ソース・テストはすべてここ
  index.html メインページ。各ページの HTML は機能フォルダの index.html（すべて vite.config.ts の rolldownOptions.input に登録）
  home/      メインページ: main.ts(メニュー・参加表明リンク) / icon.jpg(公式Xのアイコン)
  finals/    進出人数計算: index.html / main.ts(DOM) / input.ts / tournament.ts / swiss.ts / finals.ts / format.ts
  points/    ポイント計算: index.html / main.ts(DOM) / input.ts / points.ts
  schedule/  大会スケジュール: index.html / main.ts(DOM) / parse.ts / schedule.ts / fetch.ts(Node専用の取得スクリプト) / archive.ts(大会の記録) / csv.ts + export-csv.ts(月別 CSV 出力)
  tax/       帳簿: index.html / main.ts(ログイン・タブ) / view-*.ts(各画面) / ui.ts(画面部品) / app.ts(画面間の型) / ledger.ts(型・勘定科目) / journal.ts(入力→仕訳) / travel.ts(旅費交通費のテンプレ・往復) / busy.ts(保存中の表示) / queue.ts(保存の順番待ち) / reminder.ts(開催の取り込み・リマインド) / report.ts(決算) / judges.ts + view-judges.ts(ジャッジの割り当て) / search.ts / csv.ts / receipt.ts / format.ts / drive.ts(Google 連携) / store.ts(帳簿の読み書き) / config.ts(OAuth クライアント ID)
  apply/     公認CSサポートの自動申請（画面なし・Node 専用）: apply.ts(会場のCSの入口) / remote.ts(リモートCSの入口) / session.ts(Playwright での画面操作。両方で共用) / remote-doc.ts(ドキュメントの解釈) / remote-fields.ts(画面の値) / remote-organizers.json(主催者の名前・住所・TEL) / remote-input.ts(URL の入力) / input.ts(Run workflow の入力) / fields.ts(会場のひな形→画面の値) / menu.ts(管理画面の読み取り) / plan.ts(枠の割り当て) / summary.ts(状態表) / venues.json(会場のひな形) / overview.ts + overview.html + export-overview.ts(大会概要アーティファクトの HTML)
  discord/   Discord の大会投稿（画面なし・Node 専用）: post.ts(手動実行の入口) / say.ts(指定のメッセージへの返信。「Discord で返信」から手動実行) / run.ts(1回分の実行。投稿を先に、開き直しはあと) / plan.ts(対象の大会・開き直し・文面) / discord.ts(Discord API) / checklist.ts + checklist.txt(チェックリストの項目) / judges.ts(ジャッジのスプレッドシートとメンションの文面) / reminder.ts(前日のリマインドの対象) / watch.ts(サーバーの見回りでフォーラムを読むか) / forums.json(年ごとのフォーラムの ID) / chat.ts(会話のボット。スレッドの作成・リマインドの見回りも。常時動かす) / chat-plan.ts(反応するか・回数制限・AI に渡す中身) / persona.txt(ボットのキャラ) / server/(サーバーの準備・systemd・毎日の更新)
  shared/    全ページ共通: dom.ts(el, card) / calendar.ts(祝日) / csv.ts(BOM 付き CSV) / menu.ts(ハンバーガーメニュー) / entryLink.ts / parse.ts(ParseResult) / events.ts(ScheduleEvent, 次の開催日) / events.json(大会スケジュールの取得結果) / events-archive.json(大会の記録。過去の月も含む) / style.css
ルート直下のファイル   package.json, package-lock.json, tsconfig.json, vite.config.ts, .gitignore のみ
```

- ルート直下にはツールが要求する設定ファイル以外を置かない。フォルダも増やさない
- テストは対象ファイルの隣に `*.test.ts` として置く（例: `src/points/points.test.ts`）
- 各機能は `main.ts` だけが DOM を触り（帳簿は画面が多いので `main.ts`・`view-*.ts`・`ui.ts`）、計算・パースは純粋関数に分けてテストする
- 機能フォルダ同士は import しない。共通のものは `shared/` に置く
- ページを追加するときは `src/<名前>/index.html` を作り、`vite.config.ts` の input、`src/shared/menu.ts` の `SITE_PAGES`、メインページ（`src/index.html`）のカードに追加する。公開URLは `/<名前>/`
- ページ間の移動は上部の帯の右端のハンバーガーメニュー（`mountSiteMenu(ページID)` を各 `main.ts` で呼ぶ）
- `base` は `/`。ページ間のリンクは `/finals/` のような絶対パスで書く。各ページの見出し上の「← 鬼火CS トップ」でメインに戻る
- メインページのマッチングサイトのカードは https://sugatool.nojigikucs.com/orgs/will_o_wisp_cs へのリンク1枚。説明はその URL だけで、開催日・開催地は出さない
- メインページは見出し・公式Xのプロフィールの下にマッチングサイト、その下に「その他」として各ページへのカードを並べる
- メインページの見出し下は公式Xのプロフィール（`src/home/icon.jpg` のアイコン、@will_o_wisp_cs へのリンク、フォローボタン）。X の埋め込みタイムラインはログインしていない閲覧者に表示されないため使わない

## 規約

- UI 文言・テスト名・コメントは日本語
- 入力は全角数字を受け付ける（`normalize('NFKC')`）。パース結果は `ParseResult` 型で返す
- 色は `src/shared/style.css` の CSS 変数（ライトテーマ、赤/紫/オレンジのアクセント）を使う
- コミットメッセージは `feat:` / `fix:` / `chore:` などの接頭辞付き英語

## ドメインルール

### 進出人数計算（詳細は docs/superpowers/specs/2026-09-24-swiss-draw-calculator-design.md）
- 参加人数 25〜128 人。全試合勝率 50%、引き分け・両者敗北なしを前提に厳密計算

### ポイント計算（詳細は docs/superpowers/specs/2026-09-27-ranking-points-calculator-design.md）
- 獲得pt = floor(基礎pt × 人数倍率 × ジャッジ倍率)。対象順位外・参加25人未満は 0pt
- 倍率表は公式画像（下期 DMPランキングポイント倍率）の転記。`src/points/points.ts` の `TIERS` を式で生成しない
- 浮動小数誤差を避けるため倍率は ×10 の整数で計算する
- 小数点以下の切り捨ては公式未確定。ページの前提条件にその旨を表示している
- 129〜256位の基礎ポイント10ptは公式確定済み（2026-10-01）。前提条件には表示しない

### 大会スケジュール（詳細は docs/superpowers/specs/2026-09-29-cs-schedule-design.md）
- 取得元は `schedule.asp` を大会名「鬼火」、開始日＝JSTの当月1日で検索した結果（Shift_JIS）
- 承認（◎ / 未 など）に関係なくすべて載せる（2026-12-19 に変更。未承認の大会も反映したいため）。開催地は大会名「鬼火CS in ○○」の ○○。受付は開始の20分前〜開始
- 開催日は黒文字＋マーカー（土＝青 / 日＝赤 / 祝日＝黄 / 平日＝なし、祝日優先）。祝日は外部データを使わず `shared/calendar.ts` で計算する
- 参加表明は開催日14日前の20:00 JST〜大会開始時刻。ページを開いた時点で判定する
- 大会がすべて開催済みになった月は表示しない
- `fetch.ts`・`export-csv.ts` は Node で型を取り除いて直接実行するため、これらから import されるファイル内の import は `.ts` 拡張子付きで書く
- 月別 CSV は BOM 付き UTF-8・CRLF（Excel 向け）。承認に関係なくすべて。検索は `EventFrom`〜`EventTo` で月を指定するので過去の月も出せる
- `events.json`・`events-archive.json` は bot が更新する。手で編集しない
- 大会の記録（`events-archive.json`）は帳簿用。`fetch-schedule` が毎回の取得結果を足し（消さない）、記録にない 2026-01〜先月の月は月ごとに取りに行く（取得済みの月は `months` に持ち二度は取らない）

### 帳簿（詳細は docs/superpowers/specs/2026-10-07-tax-ledger-design.md）
- 帳簿・領収書は本人の Google ドライブの「鬼火CS帳簿」フォルダにだけ保存する。リポジトリや localStorage に入れない
- OAuth スコープは `drive.file` のみ。同意画面は「テスト」のまま、テストユーザーは本人だけ。ページ内での ID・パスワード照合はしない
- 1取引＝1仕訳。金額は整数（円）。会場費＝地代家賃、賞品代＝広告宣伝費、外注費（ジャッジ・スタッフへの報酬）＝外注工賃
- 科目を足したら、保存済みの設定の並び（`expenseOrder`）にない科目は `expenseOrderOf` で最後に足して表示する
- 経費の支払方法は 現金 / 普通預金 / 個人のお金 / クレカ / PayPay / 交通系IC。クレカ・PayPay・交通系IC は個人のもの（事業主借）として記帳し、どれで払ったかを `payment` に残す
- 経費の入力欄は 開催 → 日付 → 科目 → 金額 → 支払方法 → 取引先 → メモ → 領収書。旅費交通費を選ぶと支払方法の初期値は交通系IC。設定の `travelTemplates`（区間・片道運賃）から金額を選べ、往復は同じ内容で2件保存する（領収書は1件目だけ）
- 一覧の開催ごとの収支は 売上 / 広告宣伝費 / 外注工賃 / 旅費交通費 / 差額（ほかの経費を付けた開催だけ「その他」も）。差額はひも付いた経費をすべて引く
- ログイン・読み込み・帳簿の作成・保存の間は、画面の前面にスピナーと文言（「ログインしています…」「読み込んでいます…」「保存しています…」など。`busy.ts`）を出してほかの操作を止める。売上のついでの参加費の初期値の更新は裏で行い出さない。帳簿の保存に成功したらページ上部に戻って「保存しました」を出す
- 開催の ID は大会詳細ページの URL。帳簿は `events-archive.json` と `events.json` を合わせて取り込む。どちらから消えた開催も帳簿には残す
- 保存前にドライブ上の中身の `rev`（保存ごとに +1）を比べ、違えば保存しない（他の端末での更新）。ドライブのファイルの version は勝手に増えるので使わない
- ジャッジタブは開催ごとの HJ・FJ を `judges.json`（帳簿とは別ファイル。`rev` の比較は同じ、バックアップなし）に保存する。表は今月以降の開催を月ごとに出し、受付開始は開始の20分前。プルダウンの候補は設定の `judgeNames`、会場名の色は設定の `venueColors`（選んでいない会場は `judges.ts` の初期値の色）。手入力した名前は候補に足さない（詳細は docs/superpowers/specs/2026-11-03-judge-assignments-design.md）
- `backup/` に直前の版を残すのは、ページを開いて最初の保存とその後1時間ごと（年ごとに30件）。保存のたびに取ると遅いため。領収書は同時にアップロードし、フォルダはログイン後に先読みする

### 自動申請（詳細は docs/superpowers/specs/2026-11-17-dmp-apply-design.md）
- `.github/workflows/apply.yml`（「大会を申請」、手動実行のみ）で、6枠（A①〜C②。3アカウント×月2回）に会場と日付を指定して「公認CSサポートYYYY年M月開催申請」を出す。全部「なし」で実行すると状態の一覧だけ
- 枠ごとに受付開始を入れると、元の受付との差だけ開始時刻・参加表明締切・タイムスケジュールの文面の時刻をずらす（`fields.ts` の `shiftVenue`）。空欄なら会場のひな形の時刻。日をまたぐなら止める
- 「確認だけ」（既定）は入力まで。〔更新保存〕だけでは申請にならず、〔上記内容で申請する〕まで押して初めて申請になる
- ログイン情報・担当者メールアドレスは Secrets（`DMP_A_ID` / `DMP_A_PASSWORD` 〜 C、`DMP_CONTACT_MAIL`）。ログ・状態表・リポジトリに出さない。スクリーンショットはメール欄を隠し、artifact は1日で消す
- 参加表明・デッキ提出の開始＝開催日14日前 20:00、参加表明締切＝受付開始の20分前、デッキ提出締切＝開催日 23:59。ジャッジは毎回 06012
- 会場を足すときは `venues.json` と `apply.yml` の6つの会場の選択肢をそろえる（ずれるとテストが落ちる）
- 竜星の嵐新宿店（80人規模）・晴れる屋3（104人規模）の大会概要アーティファクトは `venues.json` から作る（正本は `venues.json`。アーティファクトを直接直さない）。変えるときは `venue-overview` スキルで venues.json → テスト → main → アーティファクトの公開し直しまで行う。デッキ提出締切は申請と同じ開催日 23:59（詳細は docs/superpowers/specs/2026-12-21-venue-overview-sync-design.md）
- アカウントの空き枠が足りない・保存のみ（未申請）の開催がある月は、勝手に選ばずそのアカウントの指定をすべて飛ばす

### リモートCSの申請（詳細は docs/superpowers/specs/2026-12-23-remote-cs-apply-design.md）
- `.github/workflows/apply-remote.yml`（「リモートCSを申請」、手動実行のみ）で、枠ごとに Google ドキュメントの URL を貼ると、その内容のまま「公認CSサポートYYYY年M月開催申請【リモートデュエマ】」を出す。「確認だけ」が既定
- 会場のCSのひな形（`venues.json`）は使わない。日付・時刻・期間・文面・ジャッジはすべてドキュメントの値。担当者メールだけ Secrets（かどげブイ！は `DMP_KADOGE_MAIL`、登録のない主催者は `DMP_CONTACT_MAIL`）
- ドキュメントは「リンクを知っている全員が閲覧可」が必要。項目の不足・知らない「■」項目・曜日や締切の日付の食い違いがあれば、どれも申請しない
- ドキュメントの URL はログに出さない（実行イベントのファイルから読む）
- 詳細画面の項目は 2026-12-23 に「確認だけ」で確かめた。`Venue` は「主催者名」、`Pref`・`Jusho` は「主催者住所」で、店舗の情報が初めから入っている。ドキュメントの「主催者」が `remote-organizers.json` にあればその名前・住所・TEL を入れ、なければ消さずに残す。リモート使用アプリは `OnlineApp`（名前）と `OnlineURL`

### Discord の大会投稿（詳細は docs/superpowers/specs/2026-12-14-discord-checklist-design.md、準備は 2026-12-14-discord-setup.md）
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

### Discord ボットの会話（詳細は docs/superpowers/specs/2026-12-25-discord-chat-design.md、準備は 2026-12-25-discord-chat-setup.md）
- Google Cloud の e2-micro（無料枠）で `src/discord/chat.ts` を systemd（`onibi-chat.service`）で常時動かす。GitHub Actions では動かさない
- ボットへのメンション、またはボットの発言への返信に反応し、直前20件の会話と画像（新しい方から5枚まで）を読んで `claude-haiku-5-5`（effort low、max_tokens 1000）で返信する。ボットの発言には反応しない
- 大会スケジュール（`events.json` の今日以降）を AI に渡す。キャラは `persona.txt`
- 回数制限は1人1分3回・全体で1日200回（JST）。超えたら黙る。AI が断ったとき・エラーのときも返さずログだけ
- 返信で人を呼ばない（`allowedMentions: { parse: [], repliedUser: true }`）。会話は保存しない
- トークン・API キーはサーバーの `/etc/onibi-chat.env`（root のみ）。リポジトリ・ログに出さない
- サーバーは毎日 4:17 JST に main を取り込み、変わっていればボットを入れ替える（`onibi-chat-update.timer`）
