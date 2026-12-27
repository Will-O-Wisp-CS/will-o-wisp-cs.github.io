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
.claude/            CLAUDE.md（このファイル）、launch.json（開発サーバー設定。git 管理外）、skills/（下の表）
.github/workflows/  GitHub Actions: deploy.yml（公開・毎日のスケジュール取得）/ apply.yml・apply-remote.yml（申請）/ discord.yml・discord-say.yml（Discord の手動実行）
docs/superpowers/   specs（設計書）, plans（実装計画）
src/                Vite の root。HTML・ソース・テストはすべてここ
  index.html, home/ メインページ（main.ts: メニュー・参加表明リンク / icon.jpg: 公式Xのアイコン）。各ページの HTML は機能フォルダの index.html（すべて vite.config.ts の rolldownOptions.input に登録）
  finals/           進出人数計算のページ
  points/           ポイント計算のページ
  schedule/         大会スケジュールのページと取得（fetch.ts）・月別 CSV
  tax/              帳簿のページ
  apply/            公認CSサポートの自動申請（画面なし・Node 専用）
  discord/          Discord のボット（画面なし・Node 専用。サーバーで常時動く chat.ts と手動実行の post.ts・say.ts）
  shared/           全ページ共通: dom.ts(el, card) / calendar.ts(祝日) / csv.ts(BOM 付き CSV) / menu.ts(ハンバーガーメニュー) / entryLink.ts / parse.ts(ParseResult) / events.ts(ScheduleEvent, 次の開催日) / events.json(大会スケジュールの取得結果) / events-archive.json(大会の記録。過去の月も含む) / style.css
ルート直下のファイル   package.json, package-lock.json, tsconfig.json, vite.config.ts, .gitignore のみ
```

機能フォルダ（finals・points・schedule・tax・apply・discord）にはそれぞれ `CLAUDE.md` があり、ファイルの一覧とそのフォルダの決まりごとを書く。

| スキル（.claude/skills/） | 使うとき |
|---|---|
| cs-schedule-csv | 月別の大会一覧を CSV に |
| cs-schedule-poster | 月の開催スケジュール画像（month.ts・poster.py・key-visual.jpg 入り） |
| venue-overview | 大会概要（嵐新宿・晴れる屋3）の更新。venues.json とアーティファクトの同期 |
| judge-assign | スクリーンショットからジャッジの割り当てをスプレッドシートに書き込む |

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

## どこに何があるか（リポジトリの外も含む）

正本はこのリポジトリ。作業は PC でもスマホでも Claude Code でこのリポジトリを開いて行う。claude.ai のチャットで決めたことは、ここに持ってきて入れる。

| 場所 | 入っているもの | 触り方 |
|---|---|---|
| GitHub のリポジトリ（ここ） | サイト・ボットのコード、スキル、CLAUDE.md、設計書 | Claude Code |
| GitHub の Secrets・Variables | DMP のログイン情報、Discord のトークン、ジャッジのシートの URL、Discord の ID など | 主催者が GitHub の Settings で入れる（Claude からは読み書きできない） |
| GitHub Pages | 公開サイト https://will-o-wisp-cs.github.io/ | main への push で自動で公開 |
| Google Cloud のサーバー（e2-micro） | 常時動く Discord のボット（毎日 4:17 JST に main を取り込む）、ボット用の大会スケジュール（毎日 0:07 JST に自分で取得。`/var/lib/onibi`）、スガツールの大会ページの自動作成（毎日 0:12 JST）、`/etc/onibi-chat.env`（トークン類。スガツールのログインは90日ごとに入れ直す） | 主催者が SSH で操作 |
| Google ドライブ | 帳簿（「鬼火CS帳簿」フォルダ）、ジャッジのシート「鬼火CS ジャッジ割り当て」 | 帳簿のページ、Google の連携（judge-assign スキル） |
| claude.ai のアーティファクト | ボットの全体像のページ、大会概要（嵐新宿・晴れる屋3）のページ | Claude Code から更新（大会概要の正本は venues.json） |
| Discord | 大会スレッド、チェックリスト、ボットの会話 | ボット、「Discord で返信」 |
| スガツール（マッチングサイト） | 大会ページ（会場ごとのテンプレートから作る） | サーバーが7日前に自動で作る。テンプレートの変更は主催者がスガツールで |

## 規約

- UI 文言・テスト名・コメントは日本語
- 入力は全角数字を受け付ける（`normalize('NFKC')`）。パース結果は `ParseResult` 型で返す
- 色は `src/shared/style.css` の CSS 変数（ライトテーマ、赤/紫/オレンジのアクセント）を使う
- コミットメッセージは `feat:` / `fix:` / `chore:` などの接頭辞付き英語
- トークン・パスワード・ジャッジのシートの URL はリポジトリ・ログ・コミットに出さない
- `events.json`・`events-archive.json` は bot が更新する。手で編集しない

## 機能ごとのルール

各機能フォルダの `CLAUDE.md` に書く（そのフォルダのファイルを読むと読み込まれる）。ワークフロー（`.github/workflows/`）やスキルから触るときも、対象のフォルダの `CLAUDE.md` を先に読む。

| 機能 | ルール | 設計書 |
|---|---|---|
| 進出人数計算 | `src/finals/CLAUDE.md` | 2026-09-24-swiss-draw-calculator-design.md |
| ポイント計算 | `src/points/CLAUDE.md` | 2026-09-27-ranking-points-calculator-design.md |
| 大会スケジュール | `src/schedule/CLAUDE.md` | 2026-09-29-cs-schedule-design.md |
| 帳簿 | `src/tax/CLAUDE.md` | 2026-10-07-tax-ledger-design.md |
| 自動申請・リモートCSの申請 | `src/apply/CLAUDE.md` | 2026-11-17-dmp-apply-design.md, 2026-12-23-remote-cs-apply-design.md |
| Discord の大会投稿・会話のボット・スガツールの自動作成 | `src/discord/CLAUDE.md` | 2026-12-14-discord-checklist-design.md, 2026-12-25-discord-chat-design.md, 2026-12-27-sugatool-auto-create-design.md ほか |
