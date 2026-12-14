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
import { postsToCreate, postsToReopen, postTitle, starterMessage } from './plan.ts';

const REQUIRED_ENV = ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_FORUM_ID'] as const;

async function main(): Promise<void> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`設定がありません: ${missing.join(', ')}`);
    process.exit(1);
  }
  const token = process.env.DISCORD_BOT_TOKEN!;
  const guildId = process.env.DISCORD_GUILD_ID!;
  const forumId = process.env.DISCORD_FORUM_ID!;
  const dryRun = process.env.INPUT_DRY_RUN === 'true';
  const now = new Date();

  const { events } = JSON.parse(await readFile(new URL('../shared/events.json', import.meta.url), 'utf8')) as { events: ScheduleEvent[] };
  const messages = checklistMessages(await readFile(new URL('./checklist.txt', import.meta.url), 'utf8'));

  const discord = new Discord(token);
  if (!dryRun) await discord.identify();
  const posts = await discord.listPosts(guildId, forumId);
  const toReopen = postsToReopen(events, posts, now);
  const toCreate = postsToCreate(events, posts, now);
  const label = dryRun ? '[確認だけ] ' : '';

  for (const id of toReopen) {
    console.log(`${label}開き直す: ${id}`);
    if (!dryRun) await discord.reopen(id);
  }
  for (const event of toCreate) {
    const title = postTitle(event);
    console.log(`${label}投稿を立てる: ${title}`);
    if (dryRun) {
      for (const message of messages) console.log(`  ${message}`);
      continue;
    }
    try {
      const threadId = await discord.createPost(forumId, title, starterMessage(event));
      for (const message of messages) await discord.send(threadId, message);
    } catch (e) {
      console.error(`「${title}」の途中で止まりました。欠けた投稿を消してから、もう一度実行してください。`);
      throw e;
    }
  }

  const summary = `${label}立てた投稿 ${toCreate.length}件 / 開き直した投稿 ${toReopen.length}件`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
