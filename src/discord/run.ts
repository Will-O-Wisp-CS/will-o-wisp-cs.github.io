/**
 * 1回分の実行: 投稿済みを調べ、足りない投稿を立ててチェックリストを送り、そのあとしまわれた投稿を開き直す。
 * 投稿を先にするのは、開き直しの失敗（ロックされた投稿など）で新しい投稿まで止まらないようにするため。
 * 開き直しの失敗は集めて返し、投稿の途中の失敗はその場で投げる（欠けた投稿は人が消してから実行し直す）。
 */
import type { ScheduleEvent } from '../shared/events.ts';
import type { Discord } from './discord.ts';
import type { Notice } from './judges.ts';
import { findPage, pageUrl, type SugaEvent } from './sugatool.ts';
import { allForums, forumFor, type ForumsByYear, postsToCreate, postsToReopen, postTitle, starterMessage } from './plan.ts';

export type PostingClient = Pick<Discord, 'identify' | 'listPosts' | 'createPost' | 'send' | 'reopen'>;

export type RunOptions = {
  guildId: string;
  /** 年の対応がない大会を立てるフォーラム */
  forumId: string;
  /** 年ごとのフォーラム（forums.json） */
  forumsByYear?: ForumsByYear;
  dryRun: boolean;
  now: Date;
  log: (line: string) => void;
  /** 'YYYY-MM-DD' を入れると、その開催日の大会だけを立てる（試し用。開き直しはしない） */
  onlyDate?: string;
  /** スレッドを立てたあと、チェックリストのあとに送るジャッジへの連絡（なければ送らない） */
  notice?: (e: ScheduleEvent) => Notice | null;
  /** スガツールの団体のイベント一覧。渡すと最初のメッセージにページのリンク（なければ「未作成」で organizerId を呼ぶ） */
  sugatoolPages?: SugaEvent[];
  organizerId?: string;
};

export type RunResult = { created: number; reopened: number; errors: string[] };

export async function run(client: PostingClient, options: RunOptions, events: ScheduleEvent[], messages: string[]): Promise<RunResult> {
  const { guildId, forumId, dryRun, now, log, onlyDate, notice } = options;
  const byYear = options.forumsByYear ?? {};
  const label = dryRun ? '[確認だけ] ' : '';
  if (!dryRun) await client.identify();
  const posts = [];
  for (const forum of allForums(forumId, byYear)) posts.push(...(await client.listPosts(guildId, forum)));
  const toCreate = postsToCreate(events, posts, now).filter((e) => !onlyDate || e.date === onlyDate);
  const toReopen = onlyDate ? [] : postsToReopen(events, posts, now);
  if (onlyDate) {
    for (const event of events.filter((e) => e.date === onlyDate)) {
      const post = posts.find((p) => p.url === event.url);
      if (post) log(`立て済みのため立てません: ${postTitle(event)}（スレッド ${post.id}${post.archived ? '、しまわれています' : ''}）`);
    }
  }

  for (const event of toCreate) {
    const title = postTitle(event);
    log(`${label}投稿を立てる: ${title}`);
    const judge = notice?.(event) ?? null;
    if (dryRun) {
      for (const message of messages) log(`  ${message}`);
      if (judge) for (const line of judge.content.split('\n')) log(`  ${line}`);
      continue;
    }
    try {
      const page = options.sugatoolPages ? findPage(event, options.sugatoolPages) : undefined;
      const url = page === undefined ? undefined : page ? pageUrl(page.eventId) : null;
      const mention = url === null && options.organizerId ? [options.organizerId] : options.sugatoolPages ? [] : undefined;
      const threadId = await client.createPost(forumFor(event, forumId, byYear), title, starterMessage(event, url, options.organizerId), mention);
      for (const message of messages) await client.send(threadId, message);
      if (judge) await client.send(threadId, judge.content, judge.userIds);
    } catch (e) {
      log(`「${title}」の途中で止まりました。欠けた投稿を消してから、もう一度実行してください。`);
      throw e;
    }
  }

  const errors: string[] = [];
  let reopened = 0;
  for (const id of toReopen) {
    log(`${label}開き直す: ${id}`);
    if (dryRun) {
      reopened++;
      continue;
    }
    try {
      await client.reopen(id);
      reopened++;
    } catch (e) {
      errors.push(`開き直せませんでした（${id}）: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { created: toCreate.length, reopened, errors };
}
