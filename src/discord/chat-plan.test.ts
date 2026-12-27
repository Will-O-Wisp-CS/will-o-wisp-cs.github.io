import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events.ts';
import { buildMessages, buildSystem, type ChatMessage, isSupportedImage, MAX_IMAGES, newerSchedule, parseEvents, RateLimiter, replyText, shouldReply } from './chat-plan.ts';

const BOT = 'bot';

function msg(over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    authorId: 'u1',
    authorName: 'さかえだ',
    isBot: false,
    content: 'こんにちは',
    imageUrls: [],
    mentionIds: [],
    replyToAuthorId: null,
    ...over,
  };
}

const at = (iso: string) => new Date(iso);

describe('shouldReply', () => {
  it('ボットのロール（ボット追加時に Discord が作る同名のロール）へのメンションにも反応する', () => {
    expect(shouldReply(msg({ mentionRoleIds: ['R-bot'] }), BOT, 'R-bot')).toBe(true);
    expect(shouldReply(msg({ mentionRoleIds: ['R-other'] }), BOT, 'R-bot')).toBe(false);
    expect(shouldReply(msg({ mentionRoleIds: ['R-bot'] }), BOT, null)).toBe(false);
  });
  it('ボットへのメンションがあれば返す', () => {
    expect(shouldReply(msg({ mentionIds: [BOT] }), BOT)).toBe(true);
  });
  it('ボットの発言への返信なら返す', () => {
    expect(shouldReply(msg({ replyToAuthorId: BOT }), BOT)).toBe(true);
  });
  it('どちらもなければ返さない', () => {
    expect(shouldReply(msg({ mentionIds: ['other'] }), BOT)).toBe(false);
  });
  it('送り主がボットなら、メンションがあっても返さない', () => {
    expect(shouldReply(msg({ isBot: true, mentionIds: [BOT] }), BOT)).toBe(false);
  });
});

describe('RateLimiter', () => {
  it('同じ人は1分に3回まで。61秒たてばまた許す', () => {
    const limiter = new RateLimiter({ perUserPerMinute: 3, perDay: 200 });
    const t = at('2026-12-25T10:00:00+09:00');
    expect([1, 2, 3].map(() => limiter.allow('u1', t))).toEqual([true, true, true]);
    expect(limiter.allow('u1', t)).toBe(false);
    expect(limiter.allow('u2', t)).toBe(true);
    expect(limiter.allow('u1', new Date(t.getTime() + 61_000))).toBe(true);
  });

  it('全体で1日200回まで。JST の翌日0時を過ぎたらまた許す', () => {
    const limiter = new RateLimiter({ perUserPerMinute: 3, perDay: 200 });
    const t = at('2026-12-25T23:00:00+09:00');
    for (let i = 0; i < 200; i++) expect(limiter.allow(`u${i}`, t)).toBe(true);
    expect(limiter.allow('x', t)).toBe(false);
    expect(limiter.allow('x', at('2026-12-26T00:00:01+09:00'))).toBe(true);
  });
});

describe('buildSystem', () => {
  const event = (date: string, venue: string): ScheduleEvent => ({
    date, venue, format: '', entryType: '', capacity: 80, start: '11:00', url: `https://example.com/${date}`,
  });

  it('キャラ・今日の日付・今日以降の大会を入れる', () => {
    const text = buildSystem('生意気なボット', [event('2026-12-24', '梅田'), event('2026-12-26', '竜星の嵐新宿店')], at('2026-12-25T10:00:00+09:00'));
    expect(text).toContain('生意気なボット');
    expect(text).toContain('今日は 2026-12-25（金）');
    expect(text).toContain('12/26(土) 竜星の嵐新宿店 開始 11:00 定員 80人');
    expect(text).not.toContain('梅田');
  });
});

describe('buildMessages', () => {
  const names = new Map([[BOT, 'マジウザ・オ・トロン'], ['u1', 'さかえだ']]);

  it('会話を「名前: 本文」で並べ、ボットの行と返信先を示す', () => {
    const history = [
      msg({ id: 'a', authorId: BOT, authorName: 'マジウザ・オ・トロン', isBot: true, content: 'ええ' }),
      msg({ id: 'b', authorId: 'u2', authorName: 'たろう', content: '<@u1> どう？ <@999>' }),
    ];
    const target = msg({ id: 'c', content: `<@${BOT}>`, mentionIds: [BOT] });
    const result = buildMessages(history, target, BOT, names);
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('user');
    const content = result[0].content as { type: string; text?: string }[];
    expect(content).toHaveLength(1);
    expect(content[0].text).toBe(
      [
        'マジウザ・オ・トロン（あなた）: ええ',
        'たろう: @さかえだ どう？ @だれか',
        'さかえだ: @マジウザ・オ・トロン',
        '↑ この発言（さかえだ）に返信してください',
      ].join('\n'),
    );
  });

  it('画像はその行の直後に入れ、新しい方から最大5枚', () => {
    const history = [
      msg({ id: 'a', content: '古い写真', imageUrls: ['https://cdn/1.png', 'https://cdn/2.png'] }),
      msg({ id: 'b', content: '新しい写真', imageUrls: ['https://cdn/3.png', 'https://cdn/4.png', 'https://cdn/5.png'] }),
    ];
    const target = msg({ id: 'c', content: `<@${BOT}> これは？`, mentionIds: [BOT], imageUrls: ['https://cdn/6.png'] });
    const content = buildMessages(history, target, BOT, names)[0].content as {
      type: string; text?: string; source?: { url: string };
    }[];
    const urls = content.filter((b) => b.type === 'image').map((b) => b.source!.url);
    expect(urls).toHaveLength(MAX_IMAGES);
    expect(urls).toEqual(['https://cdn/2.png', 'https://cdn/3.png', 'https://cdn/4.png', 'https://cdn/5.png', 'https://cdn/6.png']);
    expect(content.map((b) => b.type)).toEqual(['text', 'image', 'text', 'image', 'image', 'image', 'text', 'image', 'text']);
    expect(content[0].text).toBe('さかえだ: 古い写真');
    expect(content.at(-1)!.text).toBe('↑ この発言（さかえだ）に返信してください');
  });
});

describe('replyText', () => {
  it('前後の空白を削る', () => {
    expect(replyText('  ええ \n')).toBe('ええ');
  });
  it('空なら null', () => {
    expect(replyText(' \n ')).toBeNull();
  });
  it('2000文字を超えたら 1999文字＋…', () => {
    const text = replyText('あ'.repeat(2500))!;
    expect(text).toHaveLength(2000);
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('isSupportedImage', () => {
  it('AI が読める形式（JPEG・PNG・GIF・WebP）だけ', () => {
    expect(['image/jpeg', 'image/png', 'image/gif', 'image/webp'].map(isSupportedImage)).toEqual([true, true, true, true]);
    expect(isSupportedImage('image/heic')).toBe(false);
    expect(isSupportedImage('video/mp4')).toBe(false);
    expect(isSupportedImage(null)).toBe(false);
  });
});

describe('parseEvents', () => {
  it('events.json の { events: [...] } から大会の一覧を取り出す', () => {
    const text = JSON.stringify({ updatedAt: '2026-12-24T20:34:02.612Z', events: [{ date: '2026-12-26', venue: '梅田' }] });
    expect(parseEvents(text)).toEqual([{ date: '2026-12-26', venue: '梅田' }]);
  });
  it('形が違う・読めないときは空', () => {
    expect(parseEvents('{"updatedAt":"x"}')).toEqual([]);
    expect(parseEvents('こわれた')).toEqual([]);
  });
});

describe('newerSchedule', () => {
  const repo = JSON.stringify({ updatedAt: '2026-12-27T15:10:00.000Z', events: [{ date: '2027-01-02', venue: 'リポジトリ' }] });
  const server = JSON.stringify({ updatedAt: '2026-12-27T15:07:30.000Z', events: [{ date: '2027-01-02', venue: 'サーバー' }] });
  it('updatedAt が新しい方を使う', () => {
    expect(newerSchedule(repo, server)).toBe(repo);
    expect(newerSchedule(server, repo)).toBe(repo);
  });
  it('片方がない・壊れていればもう片方', () => {
    expect(newerSchedule(null, server)).toBe(server);
    expect(newerSchedule(repo, '{')).toBe(repo);
    expect(newerSchedule(null, null)).toBeNull();
  });
});
