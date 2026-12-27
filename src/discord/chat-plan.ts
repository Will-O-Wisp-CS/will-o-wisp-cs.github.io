/**
 * Discord ボットの会話：反応するかどうか・回数の制限・AI に渡す中身（純粋な関数）。
 * 常時接続と AI の呼び出しは chat.ts。
 */
import type { ContentBlockParam, MessageParam } from '@anthropic-ai/sdk/resources/messages';
import { formatEventDate, type ScheduleEvent } from '../shared/events.ts';

export const MODEL = 'claude-haiku-5-5';
/** 読む会話の件数（メンションされたメッセージを含む） */
export const HISTORY_LIMIT = 20;
/** AI に渡す画像の上限（新しい方から） */
export const MAX_IMAGES = 5;
/** Discord の1メッセージの文字数の上限 */
const DISCORD_MAX_LENGTH = 2000;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

export type ChatMessage = {
  id: string;
  authorId: string;
  authorName: string;
  isBot: boolean;
  /** Discord の生の本文（<@id> を含む） */
  content: string;
  /** 画像の添付 */
  imageUrls: string[];
  /** メンションされたユーザー ID */
  mentionIds: string[];
  /** メンションされたロールの ID（ボットのロールへのメンションを拾うため） */
  mentionRoleIds?: string[];
  /** 返信先の発言の送り主（返信でなければ null） */
  replyToAuthorId: string | null;
};

const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** AI が読める画像の形式か（HEIC などを渡すと返信ごと失敗するため） */
export function isSupportedImage(contentType: string | null | undefined): boolean {
  return SUPPORTED_IMAGE_TYPES.includes((contentType ?? '').split(';')[0].trim().toLowerCase());
}

/** ボットへのメンションか、ボットの発言への返信なら返す。送り主がボットなら返さない */
/** 反応するか：ボットへのメンション、ボットのロール（botRoleId）へのメンション、ボットの発言への返信 */
export function shouldReply(m: ChatMessage, botId: string, botRoleId?: string | null): boolean {
  if (m.isBot) return false;
  const roleMentioned = Boolean(botRoleId) && (m.mentionRoleIds ?? []).includes(botRoleId!);
  return m.mentionIds.includes(botId) || roleMentioned || m.replyToAuthorId === botId;
}

function jstDate(now: Date): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 回数の制限。1人あたり直近1分の回数と、全体の1日（JST）の回数 */
export class RateLimiter {
  private readonly perUserPerMinute: number;
  private readonly perDay: number;
  private readonly recent = new Map<string, number[]>();
  private day = '';
  private dayCount = 0;

  constructor(opts: { perUserPerMinute: number; perDay: number }) {
    this.perUserPerMinute = opts.perUserPerMinute;
    this.perDay = opts.perDay;
  }

  /** 許すときだけ数える */
  allow(userId: string, now: Date): boolean {
    const today = jstDate(now);
    if (today !== this.day) {
      this.day = today;
      this.dayCount = 0;
    }
    if (this.dayCount >= this.perDay) return false;
    const t = now.getTime();
    const times = (this.recent.get(userId) ?? []).filter((x) => t - x < 60_000);
    if (times.length >= this.perUserPerMinute) {
      this.recent.set(userId, times);
      return false;
    }
    times.push(t);
    this.recent.set(userId, times);
    this.dayCount++;
    return true;
  }
}

/** events.json（{ updatedAt, events: [...] }）の中身から大会の一覧を取り出す。形が違う・読めないときは空 */
export function parseEvents(text: string): ScheduleEvent[] {
  try {
    const data = JSON.parse(text) as { events?: unknown };
    return Array.isArray(data.events) ? (data.events as ScheduleEvent[]) : [];
  } catch {
    return [];
  }
}

/** 大会スケジュールの2つの写し（リポジトリの events.json とサーバーが自分で取った分）のうち、updatedAt が新しい方。読めないものは使わない */
export function newerSchedule(...texts: (string | null)[]): string | null {
  let best: { text: string; at: string } | null = null;
  for (const text of texts) {
    if (text === null) continue;
    try {
      const data = JSON.parse(text) as { updatedAt?: unknown; events?: unknown };
      if (!Array.isArray(data.events)) continue;
      const at = typeof data.updatedAt === 'string' ? data.updatedAt : '';
      if (!best || at > best.at) best = { text, at };
    } catch {
      continue;
    }
  }
  return best?.text ?? null;
}

/** AI へのシステムの指示：キャラ・今日の日付・今日以降の大会 */
export function buildSystem(persona: string, events: ScheduleEvent[], now: Date): string {
  const today = jstDate(now);
  const [y, m, d] = today.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const upcoming = events
    .filter((e) => e.date >= today)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .map((e) => `- ${formatEventDate(e.date)} ${e.venue} 開始 ${e.start} 定員 ${e.capacity}人 ${e.url}`);
  return [
    persona.trim(),
    '',
    `今日は ${today}（${weekday}）です。`,
    '',
    '鬼火CSの今後の大会スケジュール:',
    ...(upcoming.length > 0 ? upcoming : ['（予定なし）']),
  ].join('\n');
}

function plainText(content: string, names: Map<string, string>): string {
  return content.replace(/<@!?(\d+|[A-Za-z0-9_]+)>/g, (_, id: string) => `@${names.get(id) ?? 'だれか'}`).trim();
}

/** 会話を AI に渡すメッセージ（user 1件）にする。画像はその行の直後に、新しい方から MAX_IMAGES 枚まで */
export function buildMessages(history: ChatMessage[], target: ChatMessage, botId: string, names: Map<string, string>): MessageParam[] {
  const all = [...history, target];
  const images = all.flatMap((m, i) => m.imageUrls.map((url) => ({ i, url }))).slice(-MAX_IMAGES);
  const blocks: ContentBlockParam[] = [];
  let lines: string[] = [];
  const flush = () => {
    if (lines.length > 0) blocks.push({ type: 'text', text: lines.join('\n') });
    lines = [];
  };
  all.forEach((m, i) => {
    const name = m.authorId === botId ? `${m.authorName}（あなた）` : m.authorName;
    lines.push(`${name}: ${plainText(m.content, names)}`);
    const own = images.filter((img) => img.i === i);
    if (own.length > 0) {
      flush();
      for (const img of own) blocks.push({ type: 'image', source: { type: 'url', url: img.url } });
    }
  });
  lines.push(`↑ この発言（${target.authorName}）に返信してください`);
  flush();
  return [{ role: 'user', content: blocks }];
}

/** AI の返事を Discord に送れる形に。空なら null */
export function replyText(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  return trimmed.length > DISCORD_MAX_LENGTH ? `${trimmed.slice(0, DISCORD_MAX_LENGTH - 1)}…` : trimmed;
}
