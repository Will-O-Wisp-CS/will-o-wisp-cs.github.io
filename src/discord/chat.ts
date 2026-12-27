/**
 * Discord ボットの会話（Node 専用。サーバーで常時動かす）。
 * メンション、またはボットの発言への返信に、直前の会話を読んだ Claude Haiku が返信する。
 * 毎分の見回りで、開催7日前の 20:00 JST に大会スレッドを立て（チェックリスト・ジャッジへのメンション）、
 * 前日 20:00 JST には翌日の大会のスレッドでジャッジにリマインドする。しまわれたスレッドは1日1回開き直す。
 * 環境変数: DISCORD_BOT_TOKEN、ANTHROPIC_API_KEY（見回りは DISCORD_GUILD_ID・DISCORD_FORUM_ID、ジャッジは JUDGE_SHEET_URL・DISCORD_ORGANIZER_ID も）
 * 実行: npm run discord-chat（サーバーでは systemd の onibi-chat.service）
 */
import { readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { Client, Events, GatewayIntentBits, type Message } from 'discord.js';
import type { ScheduleEvent } from '../shared/events.ts';
import { Discord } from './discord.ts';
import { checklistMessages } from './checklist.ts';
import { fetchSugaPages } from './sugatool.ts';
import { fetchJudgeSheet, judgeNotice, type JudgeSheet, reminderNotice } from './judges.ts';
import { allForums, jstHour, parseForums, POST_HOUR_JST, targetEvents } from './plan.ts';
import { alreadyReminded, reminderTargets } from './reminder.ts';
import { run, type PostingClient } from './run.ts';
import { postCheckDue } from './watch.ts';
import { buildMessages, buildSystem, type ChatMessage, HISTORY_LIMIT, isSupportedImage, MODEL, newerSchedule, parseEvents, RateLimiter, replyText, shouldReply } from './chat-plan.ts';

const PERSONA_FILE = new URL('./persona.txt', import.meta.url);
const EVENTS_FILE = new URL('../shared/events.json', import.meta.url);
/** サーバーが毎日 0:07 に自分で取る大会スケジュール（onibi-events.timer）。SCHEDULE_DIR は systemd の設定 */
const SERVER_EVENTS_FILE = process.env.SCHEDULE_DIR ? `${process.env.SCHEDULE_DIR}/events.json` : null;
const CHECKLIST_FILE = new URL('./checklist.txt', import.meta.url);
const FORUMS_FILE = new URL('./forums.json', import.meta.url);

/** 年ごとのフォーラム（読めなければ空＝すべて DISCORD_FORUM_ID） */
async function readForums() {
  try {
    return parseForums(await readFile(FORUMS_FILE, 'utf8'));
  } catch {
    console.error('forums.json を読めませんでした');
    return {};
  }
}

function toChatMessage(m: Message): ChatMessage {
  return {
    id: m.id,
    authorId: m.author.id,
    authorName: m.member?.displayName ?? m.author.displayName ?? m.author.username,
    isBot: m.author.bot,
    content: m.content,
    imageUrls: [...m.attachments.values()].filter((a) => isSupportedImage(a.contentType)).map((a) => a.url),
    mentionIds: [...m.mentions.users.keys()],
    mentionRoleIds: [...m.mentions.roles.keys()],
    replyToAuthorId: m.mentions.repliedUser?.id ?? null,
  };
}

async function readEvents(): Promise<ScheduleEvent[]> {
  try {
    const read = (f: URL | string | null) => (f ? readFile(f, 'utf8').catch(() => null) : Promise.resolve(null));
    const text = newerSchedule(await read(EVENTS_FILE), await read(SERVER_EVENTS_FILE));
    if (text === null) throw new Error('なし');
    return parseEvents(text);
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

/**
 * 毎分の見回り：大会スレッドを立てる（7日前の 20:00）・開き直す（1日1回）・前日のリマインド（20:00）。
 * シートの URL はログに出さない。失敗はログに残し、次の分にやり直す。
 */
function startWatch(token: string, botId: string): void {
  const guildId = process.env.DISCORD_GUILD_ID;
  const forumId = process.env.DISCORD_FORUM_ID;
  const sheetUrl = process.env.JUDGE_SHEET_URL;
  const organizerId = process.env.DISCORD_ORGANIZER_ID;
  if (!guildId || !forumId) {
    console.log('サーバー・フォーラムの ID がないので、スレッドの作成とリマインドはしません');
    return;
  }
  const judges = Boolean(sheetUrl && organizerId);
  if (!judges) console.log('ジャッジのシートか主催者の ID がないので、ジャッジへの連絡はしません');
  const rest = new Discord(token);
  // サーバーでは discord.js が常につながっているので、Gateway への接続（identify）はしない
  const poster: PostingClient = {
    identify: async () => {},
    listPosts: (g, f) => rest.listPosts(g, f),
    createPost: (f, title, content) => rest.createPost(f, title, content),
    send: (t, content, userIds) => rest.send(t, content, userIds),
    reopen: (id) => rest.reopen(id),
  };
  const readSheet = async (): Promise<JudgeSheet | null> => {
    try {
      return await fetchJudgeSheet(sheetUrl!);
    } catch (e) {
      console.error(describe(e));
      return null;
    }
  };

  const known = new Set<string>();
  let dailyDoneOn: string | null = null;
  async function postStep(events: ScheduleEvent[], now: Date): Promise<void> {
    const { due, today } = postCheckDue(events, now, known, dailyDoneOn);
    if (!due) return;
    const messages = checklistMessages(await readFile(CHECKLIST_FILE, 'utf8'));
    const sheet = judges ? await readSheet() : null;
    const result = await run(
      poster,
      { guildId: guildId!, forumId: forumId!, forumsByYear: await readForums(), dryRun: false, now, log: (line) => console.log(line), notice: judges ? (e) => judgeNotice(sheet, e, organizerId!) : undefined, sugatoolPages: (await fetchSugaPages()) ?? undefined, organizerId },
      events,
      messages,
    );
    for (const e of targetEvents(events, now)) known.add(e.url);
    if (jstHour(now) >= POST_HOUR_JST) dailyDoneOn = today;
    for (const error of result.errors) console.error(error);
  }

  const reminded = new Set<string>();
  const missingLogged = new Set<string>();
  async function reminderStep(events: ScheduleEvent[], now: Date): Promise<void> {
    if (!judges) return;
    const targets = reminderTargets(events, now).filter((e) => !reminded.has(e.date + e.url));
    if (targets.length === 0) return;
    const posts = [];
    for (const forum of allForums(forumId!, await readForums())) posts.push(...(await rest.listPosts(guildId!, forum)));
    for (const e of targets) {
      const key = e.date + e.url;
      const post = posts.find((p) => p.url === e.url);
      if (!post) {
        if (!missingLogged.has(key)) console.error(`リマインド先のスレッドが見つかりません（${e.date} ${e.venue}）`);
        missingLogged.add(key);
        continue;
      }
      if (alreadyReminded(await rest.recentMessages(post.id, 50), botId)) {
        reminded.add(key);
        continue;
      }
      const sheet = await fetchJudgeSheet(sheetUrl!);
      const notice = reminderNotice(sheet, e, organizerId!);
      await rest.send(post.id, notice.content, notice.userIds);
      reminded.add(key);
      console.log(`ジャッジにリマインドしました（${e.date} ${e.venue}）`);
    }
  }

  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const events = await readEvents();
      const now = new Date();
      // スレッドを先に立てる（前日のリマインドが、立てたばかりのスレッドに届くように）
      try {
        await postStep(events, now);
      } catch (e) {
        console.error(`スレッドを立てられませんでした（次の分にもう一度）: ${describe(e)}`);
      }
      try {
        await reminderStep(events, now);
      } catch (e) {
        console.error(`リマインドできませんでした（次の分にもう一度）: ${describe(e)}`);
      }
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
    startWatch(process.env.DISCORD_BOT_TOKEN!, c.user.id);
  });

  client.on(Events.MessageCreate, async (message) => {
    const botId = client.user?.id;
    if (!botId || !message.inGuild()) return;
    const target = toChatMessage(message);
    // ボットを追加したときに Discord が作る同名のロールへのメンションにも反応する
    const botRoleId = message.guild.members.me?.roles.botRole?.id ?? null;
    if (!shouldReply(target, botId, botRoleId)) return;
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
