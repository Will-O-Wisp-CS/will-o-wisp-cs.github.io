/**
 * ジャッジ担当表（src/shared/judges.json）を見る・検査する・画像にする（Node 専用）。リポジトリのルートで実行する。
 *   node .claude/skills/cs-judges/judges.ts show <月 例: 2026-12>              … Markdown の表と担当回数
 *   node .claude/skills/cs-judges/judges.ts check                             … 検査（問題があれば終了コード 1）
 *   node .claude/skills/cs-judges/judges.ts image <月 例: 2026-12> <出力先.png>  … 「12月 ジャッジ一覧」の画像
 * 大会一覧は events-archive.json と events.json をまとめたもの。受付は開始の20分前〜開始。
 */
import { readFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { dayKind, type DayKind } from '../../../src/shared/calendar.ts';
import { formatEventDate, mergeEventLists, type ScheduleEvent } from '../../../src/shared/events.ts';
import { checkAssignments, judgeCounts, monthRows, type JudgeCount, type JudgeFile, type JudgeRow } from '../../../src/shared/judges.ts';
import { parseMonth } from '../../../src/schedule/csv.ts';
import { receptionWindow } from '../../../src/schedule/schedule.ts';

const USAGE = [
  '使い方:',
  '  node .claude/skills/cs-judges/judges.ts show <月 例: 2026-12>',
  '  node .claude/skills/cs-judges/judges.ts check',
  '  node .claude/skills/cs-judges/judges.ts image <月 例: 2026-12> <出力先.png>',
].join('\n');

class UserError extends Error {}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

async function loadAll(): Promise<{ events: ScheduleEvent[]; file: JudgeFile }> {
  const archive = await readJson<{ events: ScheduleEvent[] }>('src/shared/events-archive.json');
  const current = await readJson<{ events: ScheduleEvent[] }>('src/shared/events.json');
  const file = await readJson<JudgeFile>('src/shared/judges.json');
  return { events: mergeEventLists(archive.events, current.events), file };
}

type Month = { year: number; month: number; key: string };

function monthOf(text: string | undefined): Month {
  if (!text) throw new UserError(USAGE);
  const parsed = parseMonth(text);
  if (!parsed.ok) throw new UserError(parsed.message);
  return { year: parsed.year, month: parsed.month, key: `${parsed.year}-${String(parsed.month).padStart(2, '0')}` };
}

async function rowsOf(m: Month): Promise<{ rows: JudgeRow[]; counts: JudgeCount[] }> {
  const { events, file } = await loadAll();
  const rows = monthRows(events, file, m.key);
  return { rows, counts: judgeCounts(rows) };
}

const noEvents = (m: Month) => `${m.year}年${m.month}月の大会はまだ登録されていません`;

async function show(m: Month): Promise<void> {
  const { rows, counts } = await rowsOf(m);
  if (rows.length === 0) {
    console.log(noEvents(m));
    return;
  }
  const lines = [
    `## ${m.year}年${m.month}月 ジャッジ担当`,
    '',
    '| 開催日 | 会場 | 受付 | ジャッジ |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${formatEventDate(r.event.date)} | ${r.event.venue} | ${receptionWindow(r.event.start)} | ${r.judges.join('・') || '未定'} |`),
    '',
    '### 担当回数',
    ...counts.map((c) => `- ${c.name} ${c.count}回（${c.days.join(', ')}）`),
  ];
  const undecided = rows.filter((r) => r.judges.length === 0).length;
  if (undecided > 0) lines.push('', `未定: ${undecided}件`);
  // dmp-ranking 側で会場名・日付が変わると担当が表から消えるので、その月の問題も出す
  const { events, file } = await loadAll();
  const problems = checkAssignments(file, events).filter((p) => p.startsWith(`${m.key}-`));
  if (problems.length > 0) lines.push('', '### 担当表の問題（judges.json を直す）', ...problems.map((p) => `- ${p}`));
  console.log(lines.join('\n'));
}

async function check(): Promise<number> {
  const { events, file } = await loadAll();
  const problems = checkAssignments(file, events);
  if (problems.length === 0) {
    console.log(`問題ありません（${file.assignments.length}件）`);
    return 0;
  }
  for (const p of problems) console.log(p);
  return 1;
}

// ---- 画像 ----

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const DAY_COLORS: Record<DayKind, string> = { saturday: '#2563eb', sunday: '#dc2626', holiday: '#eab308', weekday: '#9a93a8' };
const FONTS = ['Noto Sans JP', 'Zen Kaku Gothic New', 'Yu Gothic', 'Meiryo', 'Hiragino Sans', 'WenQuanYi Zen Hei'];

function html(m: Month, rows: JudgeRow[], counts: JudgeCount[]): string {
  let lastDate = '';
  const body = rows
    .map((r) => {
      const [y, mo, d] = r.event.date.split('-').map(Number);
      const first = r.event.date !== lastDate;
      lastDate = r.event.date;
      const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
      const day = first
        ? `<div class="date">${mo}/${String(d).padStart(2, '0')}</div><div class="dow" style="background:${DAY_COLORS[dayKind(r.event.date)]}">${weekday}</div>`
        : '<div class="date"></div><div></div>';
      const tags = r.judges.length ? r.judges.map((j) => `<span class="tag">${esc(j)}</span>`).join('') : '<span class="tag none">未定</span>';
      return `<div class="row${first ? ' first' : ''}">${day}<div class="venue${r.event.venue.length > 12 ? ' long' : ''}">${esc(r.event.venue)}</div><div class="recep"><small>受付</small>${receptionWindow(r.event.start)}</div><div class="tags">${tags}</div></div>`;
    })
    .join('');
  const countList = counts
    .map((c) => `<div class="count"><span class="tag">${esc(c.name)}</span><b>${c.count}回</b><span class="days">${esc(c.days.join('・'))}</span></div>`)
    .join('');
  const font = FONTS.map((f) => `"${f}"`).join(',');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { font-family: ${font}, sans-serif; color: #1c1826; background: #fcfbfd; }
  #card { width: 1080px; padding: 48px 48px 40px; background: #fcfbfd; }
  h1 { font-size: 52px; font-weight: 800; letter-spacing: .04em; margin-bottom: 28px;
       background: linear-gradient(120deg, #7c3aed, #dc2626 55%, #ea580c); -webkit-background-clip: text; color: transparent; }
  h1 span { font-size: 64px; }
  .list { border-top: 3px solid #1c1826; }
  .row { display: grid; grid-template-columns: 96px 44px minmax(0, 1fr) 210px 270px; align-items: center; gap: 12px; padding: 12px 4px; border-bottom: 1px solid #ece7f1; }
  .row.first { border-top: 1px solid #d9d0e4; }
  .date { font-size: 34px; font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }
  .dow { width: 40px; height: 40px; border-radius: 50%; color: #fff; font-size: 22px; font-weight: 700; display: grid; place-items: center; }
  .venue { font-size: 26px; font-weight: 700; white-space: nowrap; }
  .venue.long { font-size: 18px; letter-spacing: -0.02em; }
  .recep { font-size: 22px; font-weight: 700; color: #625b70; white-space: nowrap; }
  .recep small { font-size: 16px; border: 1px solid #9a93a8; border-radius: 4px; padding: 1px 6px; margin-right: 8px; vertical-align: 2px; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .tag { display: inline-block; white-space: nowrap; flex-shrink: 0; padding: 4px 14px; border-radius: 999px; background: #7c3aed; color: #fff; font-size: 20px; font-weight: 700; }
  .tag.none { background: #ece7f1; color: #9a93a8; }
  h2 { font-size: 26px; margin: 32px 0 12px; }
  .counts { display: grid; gap: 10px; }
  .count { display: flex; align-items: center; gap: 10px; font-size: 18px; }
  .count b { font-size: 22px; white-space: nowrap; min-width: 48px; }
  .count .days { color: #625b70; }
</style></head><body><div id="card">
  <h1><span>${m.month}</span>月 ジャッジ一覧</h1>
  <div class="list">${body}</div>
  <h2>担当回数</h2>
  <div class="counts">${countList}</div>
</div></body></html>`;
}

async function image(m: Month, out: string | undefined): Promise<void> {
  if (!out) throw new UserError(USAGE);
  const { rows, counts } = await rowsOf(m);
  if (rows.length === 0) throw new UserError(noEvents(m));
  const { chromium } = await import('playwright');
  // クラウドのセッションは playwright の版と違う Chromium が /opt/pw-browsers/chromium にあるので、既定で起動できなければそれを使う
  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }))
    .catch((error: unknown) => {
    throw new UserError(`Chromium を起動できません（playwright のブラウザがない可能性があります）: ${error instanceof Error ? error.message : error}`);
  });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1080, height: 800 } });
    await page.setContent(html(m, rows, counts));
    await page.evaluate(() => document.fonts.ready);
    // 日本語が描けるか: 「鬼」と、どのフォントにもない私用領域の文字（豆腐）を描いて同じなら日本語フォントがない
    const hasJapanese = await page.evaluate(() => {
      const draw = (text: string) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 40;
        const ctx = canvas.getContext('2d')!;
        ctx.font = `32px ${getComputedStyle(document.body).fontFamily}`;
        ctx.fillText(text, 2, 34);
        return ctx.getImageData(0, 0, 40, 40).data.join(',');
      };
      return draw('鬼') !== draw('\uE000');
    });
    if (!hasJapanese) throw new UserError(`日本語フォントがありません（${FONTS.join(' / ')} のどれかを入れてください）`);
    await mkdir(dirname(out), { recursive: true });
    await page.locator('#card').screenshot({ path: out });
    console.log(`${m.year}年${m.month}月: ${rows.length}件 → ${out}`);
  } finally {
    await browser.close();
  }
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'show') await show(monthOf(args[0]));
  else if (command === 'check') return check();
  else if (command === 'image') await image(monthOf(args[0]), args[1]);
  else throw new UserError(USAGE);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
