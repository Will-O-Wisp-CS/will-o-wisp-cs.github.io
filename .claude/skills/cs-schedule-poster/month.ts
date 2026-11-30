/**
 * 指定した月の鬼火CSを dmp-ranking.com から取得し、スケジュール画像用の CSV と告知ツイートの本文を書き出す（Node 専用）。
 * 実行: node .claude/skills/cs-schedule-poster/month.ts <月 例: 2026-12> <出力フォルダ>
 *   → <出力フォルダ>/schedule.csv（開催日,開催地,受付,URL。poster.py が読む）
 *   → <出力フォルダ>/tweet.txt（大会ごとに「日付　開催地　受付時刻」と大会ページの URL）
 * 承認「◎」の大会だけ（サイト・export-csv と同じ基準）。
 * 受付時刻は大会ページの「受付開始時刻」を使う。「開始の20分前」と違う大会があるため（例: 秋葉原は30分前）。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { entrySearchUrl } from '../../../src/shared/entryLink.ts';
import type { ScheduleEvent } from '../../../src/shared/events.ts';
import { toCsv } from '../../../src/shared/csv.ts';
import { monthRange, parseMonth } from '../../../src/schedule/csv.ts';
import { parseSchedule } from '../../../src/schedule/parse.ts';
import { groupByMonth, receptionWindow } from '../../../src/schedule/schedule.ts';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (onibi-cs-schedule)' };

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`取得に失敗しました: HTTP ${res.status} ${url}`);
  return new TextDecoder('shift_jis').decode(await res.arrayBuffer());
}

/** 大会ページの「受付開始時刻」。読めなければ開始の20分前 */
async function receptionOf(event: ScheduleEvent): Promise<string> {
  const text = (await getText(event.url)).replace(/<[^>]+>/g, ' ');
  const found = text.match(/受付開始時刻：\s*(\d{1,2}:\d{2})/);
  if (found) return found[1].padStart(5, '0');
  console.warn(`受付開始時刻が読めないので開始の20分前にしました: ${event.url}`);
  return receptionWindow(event.start).split('〜')[0];
}

async function main(): Promise<void> {
  const [monthText, outDir] = process.argv.slice(2);
  if (!monthText || !outDir) throw new Error('使い方: node .claude/skills/cs-schedule-poster/month.ts <月 例: 2026-12> <出力フォルダ>');
  const parsed = parseMonth(monthText);
  if (!parsed.ok) throw new Error(parsed.message);

  const { from, to } = monthRange(parsed.year, parsed.month);
  const prefix = `${parsed.year}-${String(parsed.month).padStart(2, '0')}-`;
  const found = parseSchedule(await getText(entrySearchUrl(from, to))).filter((e) => e.date.startsWith(prefix));
  const events = groupByMonth(found).flatMap((g) => g.events);

  const rows: string[][] = [['開催日', '開催地', '受付', 'URL']];
  const tweets: string[] = [];
  for (const e of events) {
    const [y, m, d] = e.date.split('-').map(Number);
    const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    const reception = await receptionOf(e);
    rows.push([`${e.date.replaceAll('-', '/')}(${weekday})`, e.venue, `${reception}〜`, e.url]);
    tweets.push(`${m}/${d}(${weekday})　${e.venue}　受付${reception}〜\n${e.url}`);
  }

  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'schedule.csv'), toCsv(rows));
  await writeFile(join(outDir, 'tweet.txt'), tweets.join('\n\n') + '\n');
  console.log(`${parsed.year}年${parsed.month}月: ${events.length}件 → ${outDir}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
