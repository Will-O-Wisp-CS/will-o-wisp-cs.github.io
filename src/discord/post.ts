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
import { run } from './run.ts';

const REQUIRED_ENV = ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_FORUM_ID'] as const;

async function main(): Promise<void> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`設定がありません: ${missing.join(', ')}`);
    process.exit(1);
  }
  const dryRun = process.env.INPUT_DRY_RUN === 'true';
  const { events } = JSON.parse(await readFile(new URL('../shared/events.json', import.meta.url), 'utf8')) as { events: ScheduleEvent[] };
  const messages = checklistMessages(await readFile(new URL('./checklist.txt', import.meta.url), 'utf8'));

  const result = await run(
    new Discord(process.env.DISCORD_BOT_TOKEN!),
    {
      guildId: process.env.DISCORD_GUILD_ID!,
      forumId: process.env.DISCORD_FORUM_ID!,
      dryRun,
      now: new Date(),
      log: (line) => console.log(line),
    },
    events,
    messages,
  );

  const summary = `${dryRun ? '[確認だけ] ' : ''}立てた投稿 ${result.created}件 / 開き直した投稿 ${result.reopened}件`;
  console.log(summary);
  for (const error of result.errors) console.error(error);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, [summary, ...result.errors].join('\n') + '\n');
  if (result.errors.length > 0) process.exit(1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
