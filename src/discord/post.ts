/**
 * Discord のフォーラムに大会ごとの投稿を立て、チェックリストを1行ずつ送る。開催前にしまわれた投稿は開き直す（Node 専用）。
 * 設定は環境変数: DISCORD_BOT_TOKEN（Secrets）、DISCORD_GUILD_ID・DISCORD_FORUM_ID（Variables）。
 * 確認だけ（INPUT_DRY_RUN が 'true'）のときは、投稿済みかを調べるだけで、立てる・送る・開き直すはしない。
 * 実行: npm run discord（.github/workflows/discord.yml）
 */
import { appendFile, readFile } from 'node:fs/promises';
import type { ScheduleEvent } from '../shared/events.ts';
import { checklistMessages } from './checklist.ts';
import { Discord } from './discord.ts';
import { parseForums } from './plan.ts';
import { fetchSugaPages } from './sugatool.ts';
import { fetchJudgeSheet, judgeNotice, type JudgeSheet } from './judges.ts';
import { run } from './run.ts';

const REQUIRED_ENV = ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_FORUM_ID'] as const;

/** 手動実行の「この日の分だけ」。'12/19'・'2026-12-19'・全角も受け付ける。空欄なら undefined */
function onlyDate(input: string | undefined): string | undefined {
  const text = (input ?? '').normalize('NFKC').trim();
  if (!text) return undefined;
  const full = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const short = text.match(/^(\d{1,2})[-/](\d{1,2})$/);
  if (!full && !short) throw new Error(`この日の分だけ: 「${text}」は日付として読めません（例: 12/19）`);
  const [y, m, d] = full ? [Number(full[1]), Number(full[2]), Number(full[3])] : [new Date(Date.now() + 9 * 3600_000).getUTCFullYear(), Number(short![1]), Number(short![2])];
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function main(): Promise<void> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`設定がありません: ${missing.join(', ')}`);
    process.exit(1);
  }
  const dryRun = process.env.INPUT_DRY_RUN === 'true';
  const { events } = JSON.parse(await readFile(new URL('../shared/events.json', import.meta.url), 'utf8')) as { events: ScheduleEvent[] };
  const messages = checklistMessages(await readFile(new URL('./checklist.txt', import.meta.url), 'utf8'));

  // ジャッジのスプレッドシート（設定がなければジャッジへの連絡はしない）。URL はログに出さない
  const sheetUrl = process.env.JUDGE_SHEET_URL;
  const organizerId = process.env.DISCORD_ORGANIZER_ID ?? '';
  let sheet: JudgeSheet | null = null;
  let sheetError: string | null = null;
  if (sheetUrl) {
    try {
      sheet = await fetchJudgeSheet(sheetUrl);
    } catch (e) {
      sheetError = e instanceof Error ? e.message : String(e);
    }
  }
  if (sheetUrl && !organizerId) console.error('DISCORD_ORGANIZER_ID がないので、未定・失敗のときに主催者を呼べません');

  const result = await run(
    new Discord(process.env.DISCORD_BOT_TOKEN!),
    {
      guildId: process.env.DISCORD_GUILD_ID!,
      forumId: process.env.DISCORD_FORUM_ID!,
      forumsByYear: parseForums(await readFile(new URL('./forums.json', import.meta.url), 'utf8')),
      dryRun,
      now: new Date(),
      log: (line) => console.log(line),
      onlyDate: onlyDate(process.env.INPUT_ONLY_DATE),
      notice: sheetUrl ? (e) => judgeNotice(sheet, e, organizerId) : undefined,
      sugatoolPages: (await fetchSugaPages()) ?? undefined,
      organizerId: organizerId || undefined,
    },
    events,
    messages,
  );

  const summary = `${dryRun ? '[確認だけ] ' : ''}立てた投稿 ${result.created}件 / 開き直した投稿 ${result.reopened}件`;
  console.log(summary);
  const errors = sheetError ? [sheetError, ...result.errors] : result.errors;
  for (const error of errors) console.error(error);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, [summary, ...errors].join('\n') + '\n');
  if (errors.length > 0) process.exit(1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
