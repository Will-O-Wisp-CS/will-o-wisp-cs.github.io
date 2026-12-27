# 大会スケジュール（src/schedule/）

リポジトリ全体のルールは `.claude/CLAUDE.md`。ここはこのフォルダの決まりごと。

## ファイル

大会スケジュール: index.html / main.ts(DOM) / parse.ts / schedule.ts / fetch.ts(Node専用の取得スクリプト) / archive.ts(大会の記録) / csv.ts + export-csv.ts(月別 CSV 出力)

## 大会スケジュール（詳細は docs/superpowers/specs/2026-09-29-cs-schedule-design.md）
- 取得元は `schedule.asp` を大会名「鬼火」、開始日＝JSTの当月1日で検索した結果（Shift_JIS）
- 承認（◎ / 未 など）に関係なくすべて載せる（2026-12-19 に変更。未承認の大会も反映したいため）。開催地は大会名「鬼火CS in ○○」の ○○。受付は開始の20分前〜開始
- 開催日は黒文字＋マーカー（土＝青 / 日＝赤 / 祝日＝黄 / 平日＝なし、祝日優先）。祝日は外部データを使わず `shared/calendar.ts` で計算する
- 参加表明は開催日14日前の20:00 JST〜大会開始時刻。ページを開いた時点で判定する
- 大会がすべて開催済みになった月は表示しない
- `fetch.ts`・`export-csv.ts` は Node で型を取り除いて直接実行するため、これらから import されるファイル内の import は `.ts` 拡張子付きで書く
- 月別 CSV は BOM 付き UTF-8・CRLF（Excel 向け）。承認に関係なくすべて。検索は `EventFrom`〜`EventTo` で月を指定するので過去の月も出せる
- `events.json`・`events-archive.json` は bot が更新する。手で編集しない
- 大会の記録（`events-archive.json`）は帳簿用。`fetch-schedule` が毎回の取得結果を足し（消さない）、記録にない 2026-01〜先月の月は月ごとに取りに行く（取得済みの月は `months` に持ち二度は取らない）
- `fetch.ts` は `SCHEDULE_DIR` があればそのフォルダに書く（Discord のボットのサーバーが毎日 0:07 にボット用の写しを作る。詳細は `src/discord/CLAUDE.md`）
