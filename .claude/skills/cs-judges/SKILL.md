---
name: cs-judges
description: 鬼火CSの各開催のジャッジ担当表（src/shared/judges.json）を見せる・変える・画像にする。「12月のジャッジ見せて」「来月の担当は？」「12/12 のべっかをジャイロに」「12/26 千葉中央にやまつば追加」「ジャッジ一覧の画像作って」「誰が何回入ってる？」など、鬼火CSのジャッジの担当・割り当て・担当回数の話は必ずこのスキルを使う。帳簿（/tax/）にはもうジャッジの画面はない。
---

# 鬼火CS ジャッジ担当表

担当の大本はリポジトリの `src/shared/judges.json` だけ。1行＝1開催（開催日・会場・ジャッジの名前の並び）。HJ・FJ の区別はしない。並びがそのまま表示順。

```json
{"date": "2026-12-12", "venue": "竜星のPAO秋葉原ロケット無線店", "judges": ["3can", "ペルソナ", "ジャイロ"]}
```

コマンドはすべてリポジトリのルートで実行する。月は `2026-12` の形（「来月」などは日本時間の今日から年月にする）。

## 見せる

```bash
node .claude/skills/cs-judges/judges.ts show 2026-12
```

出力の表（開催日・会場・受付・ジャッジ）と担当回数をそのまま返す。担当のない開催は「未定」。

## 変える

1. `show` で対象の開催の行を確かめる。**会場名は `show` の表記をそのまま使う**（dmp-ranking.com の「鬼火CS in ○○」の ○○）。
2. `src/shared/judges.json` を編集する。
   - 担当を足す・変える・消す: その開催の行の `judges` を直す。全員消すなら行ごと消す（「未定」になる）
   - まだ行のない開催: 開催日・会場の順になる位置に行を足す
   - 大会一覧にない開催（dmp-ranking にまだ登録されていない）は足さない。登録されれば毎日 0:00 の自動取得で入るので、その後にやると伝える
   - 「たか」はジャッジとして入る日だけ書く
3. 検査とテストを通す。
   ```bash
   node .claude/skills/cs-judges/judges.ts check
   npx vitest run src/shared/judges.test.ts
   ```
   問題が出たら直してからやり直す。
4. `main` にコミットして push する（スマホと PC で中身をそろえるため。push で公開サイトのデプロイも走る）。
   ```bash
   git add src/shared/judges.json
   git commit -m "chore: update judge assignments"
   git push origin HEAD:main
   ```
   push が弾かれたら `git pull --rebase origin main` してからもう一度 push する。作業ブランチが `main` でないときも push 先は `main`。
5. 変えた月を `show` で見せて終わる。

## 画像にする

```bash
node .claude/skills/cs-judges/judges.ts image 2026-12 <出力先>.png
```

- 出力先はクラウドならスクラッチ用のフォルダ、主催者の PC なら `output/12月イベント画像/12月ジャッジ一覧.png`（`output/` は git 管理外）
- 見出し「12月 ジャッジ一覧」、1行＝開催日・曜日の丸（土＝青 / 日＝赤 / 祝日＝黄 / 平日＝灰）・開催地・受付（開始の20分前〜開始）・ジャッジの札。下に担当回数
- できた画像は自分で開いて、行数と担当が `show` と合っているか、文字の欠け（豆腐）やはみ出しがないかを確かめてから渡す

## うまくいかないとき

- **「〜の大会はまだ登録されていません」**: その月の大会が `events.json` / `events-archive.json` にまだない
- **「大会一覧にない開催日・会場です」**: 会場名の表記ゆれ（空白・「店」の有無など）か日付の間違い。`show` の表記に合わせる
- **「Chromium を起動できません」**: `npx playwright install chromium` を実行してからやり直す
- **「日本語フォントがありません」**: Noto Sans JP などの日本語フォントを入れる（Windows・Mac なら標準で入っている）
