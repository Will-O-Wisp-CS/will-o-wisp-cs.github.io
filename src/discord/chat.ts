/**
 * Discord ボットの会話（Node 専用。サーバーで常時動かす）。
 * メンション、またはボットの発言への返信に、直前の会話を読んだ Claude Haiku が返信する。
 * 前日 20:00 JST には、翌日の大会のスレッドでジャッジにリマインドする（JUDGE_SHEET_URL などがそろっているときだけ）。
 * 環境変数: DISCORD_BOT_TOKEN、ANTHROPIC_API_KEY（リマインドは JUDGE_SHEET_URL・DISCORD_GUILD_ID・DISCORD_FORUM_ID・DISCORD_ORGANIZER_ID も）
 * 実行: npm run discord-chat（サーバーでは systemd の onibi-chat.service）
 */
import { readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { Client, Events, GatewayIntentBits, type Message } from 'discord.js';
import type { ScheduleEvent } from '../shared/events.ts';
import { Discord } from './discord.ts';
import { fetchJudgeSheet, reminderNotice } from './judges.ts';
import { alreadyReminded, reminderTargets } from './reminder.ts';
import { buildMessages, buildSystem, type ChatMessage, HISTORY_LIMIT, isSupportedImage, MODEL, parseEvents, RateLimiter, replyText, shouldReply } from './chat-plan.ts';

const PERSONA_FILE = new URL('./persona.txt', import.meta.url);
const EVENTS_FILE = new URL('../shared/events.json', import.meta.url);

function toChatMessage(m: Message): ChatMessage {
  return {
    id: m.id,
    authorId: m.author.id,
    authorName: m.member?.displayName ?? m.author.displayName ?? m.author.username,
    isBot: m.author.bot,
    content: m.content,
    imageUrls: [...m.attachments.values()].filter((a) => isSupportedImage(a.contentType)).map((a) => a.url),
    mentionIds: [...m.mentions.users.keys()],
    replyToAuthorId: m.mentions.repliedUser?.id ?? null,
  };
}

async function readEvents(): Promise<ScheduleEvent[]> {
  try {
    return parseEvents(await readFile(EVENTS_FILE, 'utf8'));
  } catch {
    console.error('events.json を読めませんでした（大会の情報なしで返します）');
    return [];
  }
}

/** 失敗の要約。トークン・キーは含めない */
function describe(e: unknown): string {
  if (e instanceof Anthropic.APIError) return `Claude API エラー ${e.status ?? ''}`.trim();
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

/** 毎分、前日のリマインドを送るべき大会がないか見る。シートの URL はログに出さない */
function startReminders(token: string, botId: string): void {
  const sheetUrl = process.env.JUDGE_SHEET_URL;
  const guildId = process.env.DISCORD_GUILD_ID;
  const forumId = process.env.DISCORD_FORUM_ID;
  const organizerId = process.env.DISCORD_ORGANIZER_ID;
  if (!sheetUrl || !guildId || !forumId || !organizerId) {
    console.log('ジャッジのリマインドの設定がないので、リマインドはしません');
    return;
  }
  const rest = new Discord(token);
  const done = new Set<string>();
  const missingLogged = new Set<string>();
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const targets = reminderTargets(await readEvents(), new Date()).filter((e) => !done.has(e.date + e.url));
      if (targets.length === 0) return;
      const posts = await rest.listPosts(guildId, forumId);
      for (const e of targets) {
        const key = e.date + e.url;
        const post = posts.find((p) => p.url === e.url);
        if (!post) {
          if (!missingLogged.has(key)) console.error(`リマインド先のスレッドが見つかりません（${e.date} ${e.venue}）`);
          missingLogged.add(key);
          continue;
        }
        if (alreadyReminded(await rest.recentMessages(post.id, 50), botId)) {
          done.add(key);
          continue;
        }
        const notice = reminderNotice(await fetchJudgeSheet(sheetUrl), e, organizerId);
        await rest.send(post.id, notice.content, notice.userIds);
        done.add(key);
        console.log(`ジャッジにリマインドしました（${e.date} ${e.venue}）`);
      }
    } catch (e) {
      console.error(`リマインドできませんでした（次の分にもう一度）: ${describe(e)}`);
    } finally {
      busy = false;
    }
  }, 60_000);
}

async function main(): Promise<void> {
  const missing = ['DISCORD_BOT_TOKEN', 'ANTHROPIC_API_KEY'].filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error(`設定がありません: ${missing.join(', ')}`);
    process.exit(1);
  }

  const persona = await readFile(PERSONA_FILE, 'utf8');
  const anthropic = new Anthropic();
  const limiter = new RateLimiter({ perUserPerMinute: 3, perDay: 200 });
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });

  client.once(Events.ClientReady, (c) => {
    console.log(`ログインしました: ${c.user.tag}`);
    startReminders(process.env.DISCORD_BOT_TOKEN!, c.user.id);
  });

  client.on(Events.MessageCreate, async (message) => {
    const botId = client.user?.id;
    if (!botId || !message.inGuild()) return;
    const target = toChatMessage(message);
    if (!shouldReply(target, botId)) return;
    if (!limiter.allow(target.authorId, new Date())) {
      console.log(`回数の上限のため返しません（${target.authorName}）`);
      return;
    }
    try {
      await message.channel.sendTyping();
      const fetched = await message.channel.messages.fetch({ limit: HISTORY_LIMIT - 1, before: message.id });
      const history = [...fetched.values()].reverse().map(toChatMessage);
      const names = new Map<string, string>();
      for (const m of [...fetched.values(), message]) {
        for (const [id, user] of m.mentions.users) names.set(id, m.mentions.members?.get(id)?.displayName ?? user.displayName);
        names.set(m.author.id, m.member?.displayName ?? m.author.displayName);
      }

      const response = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 1000,
        output_config: { effort: 'low' },
        system: buildSystem(persona, await readEvents(), new Date()),
        messages: buildMessages(history, target, botId, names),
      });
      if (response.stop_reason === 'refusal') {
        console.log(`AI が返答を断りました（${target.authorName}）`);
        return;
      }
      const text = replyText(response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''));
      if (!text) return;
      await message.reply({ content: text, allowedMentions: { parse: [], repliedUser: true } });
      console.log(`返信しました（${target.authorName}）`);
    } catch (e) {
      console.error(`返信できませんでした（${target.authorName}）: ${describe(e)}`);
    }
  });

  client.on(Events.Error, (e) => console.error(`Discord の接続エラー: ${describe(e)}`));
  await client.login(process.env.DISCORD_BOT_TOKEN);
}

main().catch((e: unknown) => {
  console.error(describe(e));
  process.exit(1);
});
