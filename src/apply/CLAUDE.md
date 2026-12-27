# 自動申請（src/apply/）

リポジトリ全体のルールは `.claude/CLAUDE.md`。ここはこのフォルダの決まりごと。

## ファイル

公認CSサポートの自動申請（画面なし・Node 専用）: apply.ts(会場のCSの入口) / remote.ts(リモートCSの入口) / session.ts(Playwright での画面操作。両方で共用) / remote-doc.ts(ドキュメントの解釈) / remote-fields.ts(画面の値) / remote-organizers.json(主催者の名前・住所・TEL) / remote-input.ts(URL の入力) / input.ts(Run workflow の入力) / fields.ts(会場のひな形→画面の値) / menu.ts(管理画面の読み取り) / plan.ts(枠の割り当て) / summary.ts(状態表) / venues.json(会場のひな形) / overview.ts + overview.html + export-overview.ts(大会概要アーティファクトの HTML)

## 自動申請（詳細は docs/superpowers/specs/2026-11-17-dmp-apply-design.md）
- `.github/workflows/apply.yml`（「大会を申請」、手動実行のみ）で、6枠（A①〜C②。3アカウント×月2回）に会場と日付を指定して「公認CSサポートYYYY年M月開催申請」を出す。全部「なし」で実行すると状態の一覧だけ
- 枠ごとに受付開始を入れると、元の受付との差だけ開始時刻・参加表明締切・タイムスケジュールの文面の時刻をずらす（`fields.ts` の `shiftVenue`）。空欄なら会場のひな形の時刻。日をまたぐなら止める
- 「確認だけ」（既定）は入力まで。〔更新保存〕だけでは申請にならず、〔上記内容で申請する〕まで押して初めて申請になる
- ログイン情報・担当者メールアドレスは Secrets（`DMP_A_ID` / `DMP_A_PASSWORD` 〜 C、`DMP_CONTACT_MAIL`）。ログ・状態表・リポジトリに出さない。スクリーンショットはメール欄を隠し、artifact は1日で消す
- 参加表明・デッキ提出の開始＝開催日14日前 20:00、参加表明締切＝受付開始の20分前、デッキ提出締切＝開催日 23:59。ジャッジは毎回 06012
- 会場を足すときは `venues.json` と `apply.yml` の6つの会場の選択肢をそろえる（ずれるとテストが落ちる）
- 竜星の嵐新宿店（80人規模）・晴れる屋3（104人規模）の大会概要アーティファクトは `venues.json` から作る（正本は `venues.json`。アーティファクトを直接直さない）。変えるときは `venue-overview` スキルで venues.json → テスト → main → アーティファクトの公開し直しまで行う。デッキ提出締切は申請と同じ開催日 23:59（詳細は docs/superpowers/specs/2026-12-21-venue-overview-sync-design.md）
- アカウントの空き枠が足りない・保存のみ（未申請）の開催がある月は、勝手に選ばずそのアカウントの指定をすべて飛ばす

## リモートCSの申請（詳細は docs/superpowers/specs/2026-12-23-remote-cs-apply-design.md）
- `.github/workflows/apply-remote.yml`（「リモートCSを申請」、手動実行のみ）で、枠ごとに Google ドキュメントの URL を貼ると、その内容のまま「公認CSサポートYYYY年M月開催申請【リモートデュエマ】」を出す。「確認だけ」が既定
- 会場のCSのひな形（`venues.json`）は使わない。日付・時刻・期間・文面・ジャッジはすべてドキュメントの値。担当者メールだけ Secrets（かどげブイ！は `DMP_KADOGE_MAIL`、登録のない主催者は `DMP_CONTACT_MAIL`）
- ドキュメントは「リンクを知っている全員が閲覧可」が必要。項目の不足・知らない「■」項目・曜日や締切の日付の食い違いがあれば、どれも申請しない
- ドキュメントの URL はログに出さない（実行イベントのファイルから読む）
- 詳細画面の項目は 2026-12-23 に「確認だけ」で確かめた。`Venue` は「主催者名」、`Pref`・`Jusho` は「主催者住所」で、店舗の情報が初めから入っている。ドキュメントの「主催者」が `remote-organizers.json` にあればその名前・住所・TEL を入れ、なければ消さずに残す。リモート使用アプリは `OnlineApp`（名前）と `OnlineURL`
