import { describe, expect, it, vi } from 'vitest';
import { Discord } from './discord';

type Call = { method: string; url: string; body: unknown };
type Reply = { status: number; body: unknown };

/** 要求を記録し、route が返す応答を返す fetch のスタブ */
function stub(route: (call: Call, index: number) => Reply) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { method: init?.method ?? 'GET', url: String(input), body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    const reply = route(call, calls.length - 1);
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof globalThis.fetch;
  const discord = new Discord('SECRET-TOKEN', {
    fetch,
    sleep: async (ms) => void sleeps.push(ms),
    now: () => new Date('2026-12-14T00:00:00Z'),
  });
  return { discord, calls, sleeps };
}

const URL_A = 'https://www.dmp-ranking.com/event.asp?A';
const thread = (id: string, parent = 'f', archiveTimestamp = '2026-12-10T00:00:00Z') => ({
  id,
  parent_id: parent,
  thread_metadata: { archived: false, archive_timestamp: archiveTimestamp },
});

describe('Discord', () => {
  it('429 が返ったら retry_after だけ待って送り直す', async () => {
    const { discord, calls, sleeps } = stub((_, i) => (i === 0 ? { status: 429, body: { retry_after: 1.5 } } : { status: 200, body: {} }));
    await discord.send('t1', '⬜ ツイート');
    expect(calls.filter((c) => c.url.endsWith('/channels/t1/messages'))).toHaveLength(2);
    expect(sleeps).toContain(1500);
    expect(calls[1].body).toEqual({ content: '⬜ ツイート' });
  });

  it('アーカイブ済みはページをたどり、40日より古いところで打ち切る', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => thread(`a${i}`, 'f', i === 99 ? '2026-12-01T00:00:00Z' : '2026-12-10T00:00:00Z'));
    const page2 = [thread('b1', 'f', '2026-11-20T00:00:00Z'), thread('b2', 'f', '2026-10-01T00:00:00Z')];
    const { discord, calls } = stub(({ url }) => {
      if (url.endsWith('/guilds/g/threads/active')) return { status: 200, body: { threads: [] } };
      if (url.includes('/threads/archived/public')) {
        return url.includes('before=') ? { status: 200, body: { threads: page2, has_more: true } } : { status: 200, body: { threads: page1, has_more: true } };
      }
      return { status: 200, body: { content: '' } };
    });
    const posts = await discord.listPosts('g', 'f');
    expect(posts).toHaveLength(101);
    expect(posts.every((p) => p.archived)).toBe(true);
    expect(calls.some((c) => c.url.includes('before=2026-12-01'))).toBe(true);
    expect(calls.filter((c) => c.url.includes('/threads/archived/public'))).toHaveLength(2);
    expect(calls.some((c) => c.url.includes('/channels/b2/'))).toBe(false);
  });

  it('進行中は指定のフォーラムの分だけ、最初のメッセージから url を取る。404 は null', async () => {
    const { discord } = stub(({ url }) => {
      if (url.endsWith('/guilds/g/threads/active')) return { status: 200, body: { threads: [thread('t1'), thread('t2'), thread('x', 'other')] } };
      if (url.includes('/threads/archived/public')) return { status: 200, body: { threads: [], has_more: false } };
      if (url.endsWith('/channels/t1/messages/t1')) return { status: 200, body: { content: `📅 …\n大会詳細: ${URL_A}\n…` } };
      return { status: 404, body: { message: 'Unknown Message' } };
    });
    expect(await discord.listPosts('g', 'f')).toEqual([
      { id: 't1', archived: false, url: URL_A },
      { id: 't2', archived: false, url: null },
    ]);
  });

  it('投稿は name・auto_archive_duration 10080・message.content を送りスレッド ID を返す', async () => {
    const { discord, calls } = stub(() => ({ status: 201, body: { id: 'new' } }));
    expect(await discord.createPost('f', 'タイトル', '本文')).toBe('new');
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://discord.com/api/v10/channels/f/threads' });
    expect(calls[0].body).toEqual({ name: 'タイトル', auto_archive_duration: 10080, message: { content: '本文' } });
  });

  it('開き直しは archived: false と auto_archive_duration 10080', async () => {
    const { discord, calls } = stub(() => ({ status: 200, body: {} }));
    await discord.reopen('t9');
    expect(calls[0]).toMatchObject({ method: 'PATCH', url: 'https://discord.com/api/v10/channels/t9' });
    expect(calls[0].body).toEqual({ archived: false, auto_archive_duration: 10080 });
  });

  it('Gateway がトークン違い（4004）で切ったら、15秒待たずにトークンの警告を出して終わる', async () => {
    const warnings: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation((m: string) => void warnings.push(m));
    const listeners = new Map<string, (event: { data?: unknown; code?: number }) => void>();
    const socket = {
      send: () => listeners.get('close')?.({ code: 4004 }),
      close: () => {},
      addEventListener: (type: string, fn: (event: { data?: unknown; code?: number }) => void) => void listeners.set(type, fn),
    };
    const discord = new Discord('SECRET-TOKEN', { webSocket: () => socket });
    const done = discord.identify();
    listeners.get('message')?.({ data: JSON.stringify({ op: 10 }) });
    await done;
    warn.mockRestore();
    expect(warnings.join()).toContain('トークン');
    expect(warnings.join()).not.toContain('SECRET-TOKEN');
  });

  it('エラーの文言にトークンを含めない', async () => {
    const { discord } = stub(() => ({ status: 403, body: { message: 'Missing Access' } }));
    const error = await discord.send('t1', 'x').catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('403');
    expect((error as Error).message).not.toContain('SECRET-TOKEN');
  });

  it('メッセージ ID から、そのメッセージがあるテキストチャンネルを探す', async () => {
    const { discord } = stub(({ url }) => {
      if (url.endsWith('/guilds/g/channels'))
        return { status: 200, body: [{ id: 'voice', type: 2 }, { id: 'c1', type: 0 }, { id: 'c2', type: 0 }, { id: 'news', type: 5 }] };
      if (url.endsWith('/channels/c2/messages/m1')) return { status: 200, body: { id: 'm1' } };
      return { status: 404, body: { message: 'Unknown Message' } };
    });
    expect(await discord.findMessageChannel('g', 'm1')).toBe('c2');
  });

  it('見つからなければ null', async () => {
    const { discord } = stub(({ url }) =>
      url.endsWith('/guilds/g/channels') ? { status: 200, body: [{ id: 'c1', type: 0 }] } : { status: 404, body: {} },
    );
    expect(await discord.findMessageChannel('g', 'm1')).toBeNull();
  });

  it('返信は message_reference 付きで送る', async () => {
    const { discord, calls } = stub(() => ({ status: 200, body: {} }));
    await discord.reply('c2', 'm1', 'ええ');
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://discord.com/api/v10/channels/c2/messages' });
    expect(calls[0].body).toEqual({ content: 'ええ', message_reference: { message_id: 'm1' } });
  });

  it('userIds を渡すと、その人だけ通知する', async () => {
    const { discord, calls } = stub(() => ({ status: 200, body: {} }));
    await discord.send('t1', 'HJ：<@1>', ['1']);
    await discord.send('t1', '⬜ ツイート');
    expect(calls[0].body).toEqual({ content: 'HJ：<@1>', allowed_mentions: { parse: [], users: ['1'] } });
    expect(calls[1].body).toEqual({ content: '⬜ ツイート' });
  });

  it('直近のメッセージを、送り主と本文にして返す', async () => {
    const { discord, calls } = stub(() => ({ status: 200, body: [{ author: { id: 'bot' }, content: 'やあ' }] }));
    expect(await discord.recentMessages('c', 50)).toEqual([{ authorId: 'bot', content: 'やあ' }]);
    expect(calls[0]).toMatchObject({ method: 'GET', url: 'https://discord.com/api/v10/channels/c/messages?limit=50' });
  });
});
