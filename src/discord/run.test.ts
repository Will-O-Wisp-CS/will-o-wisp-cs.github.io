import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import type { ForumPost } from './plan';
import { run, type PostingClient } from './run';

const ev = (date: string, url: string): ScheduleEvent => ({
  date,
  venue: '梅田',
  format: 'オリジナル',
  entryType: '個人',
  capacity: 64,
  start: '13:00',
  url,
});

function fakeClient(posts: ForumPost[], failReopen = false) {
  const log: string[] = [];
  const contents: { content: string; userIds?: string[] }[] = [];
  const client: PostingClient = {
    identify: async () => void log.push('identify'),
    listPosts: async (_guild, forum) => (log.push(`list ${forum}`), posts),
    createPost: async (forum, title, content, userIds) => (log.push(forum === 'f' ? `create ${title}` : `create ${title} @${forum}`), contents.push({ content, userIds }), 'new'),
    send: async (_thread, content, userIds) => void log.push(`send ${content}${userIds ? ` [${userIds.join(',')}]` : ''}`),
    reopen: async (id) => {
      if (failReopen) throw new Error('Discord API PATCH /channels/x: 403');
      log.push(`reopen ${id}`);
    },
  };
  return { client, log, contents };
}

const now = new Date('2026-12-19T00:30:00+09:00');

describe('run', () => {
  it('開き直しに失敗しても投稿は立て、最後に失敗を返す', async () => {
    const { client, log } = fakeClient([{ id: 'old', archived: true, url: 'U1' }], true);
    const result = await run(client, { forumId: 'f', guildId: 'g', dryRun: false, now, log: () => {} }, [ev('2026-12-20', 'U1'), ev('2026-12-21', 'U2')], ['⬜ ツイート']);
    expect(log).toContain('create 12/21(月) 集合 12:30 梅田');
    expect(log).toContain('send ⬜ ツイート');
    expect(result.created).toBe(1);
    expect(result.errors).toHaveLength(1);
  });

  it('onlyDate を指定すると、その開催日の大会だけ立てる（開き直しはしない）', async () => {
    const { client, log } = fakeClient([{ id: 'old', archived: true, url: 'U1' }]);
    const result = await run(
      client,
      { forumId: 'f', guildId: 'g', dryRun: false, now, log: () => {}, onlyDate: '2026-12-21' },
      [ev('2026-12-20', 'U1'), ev('2026-12-21', 'U2'), ev('2026-12-22', 'U3')],
      ['⬜ ツイート'],
    );
    expect(log.filter((l) => l.startsWith('create'))).toEqual(['create 12/21(月) 集合 12:30 梅田']);
    expect(log.some((l) => l.startsWith('reopen'))).toBe(false);
    expect(result).toEqual({ created: 1, reopened: 0, errors: [] });
  });

  it('確認だけなら Gateway にもつながず、何も立てない・開き直さない', async () => {
    const { client, log } = fakeClient([{ id: 'old', archived: true, url: 'U1' }]);
    const result = await run(client, { forumId: 'f', guildId: 'g', dryRun: true, now, log: () => {} }, [ev('2026-12-20', 'U1'), ev('2026-12-21', 'U2')], ['⬜ ツイート']);
    expect(log.filter((l) => !l.startsWith('list'))).toEqual([]);
    expect(result).toEqual({ created: 1, reopened: 1, errors: [] });
  });

  it('notice を渡すと、チェックリストのあとにジャッジへのメンションを送る', async () => {
    const { client, log } = fakeClient([]);
    await run(
      client,
      { forumId: 'f', guildId: 'g', dryRun: false, now, log: () => {}, notice: () => ({ content: 'HJ：<@1>', userIds: ['1'] }) },
      [ev('2026-12-21', 'U2')],
      ['⬜ ツイート'],
    );
    expect(log.slice(-2)).toEqual(['send ⬜ ツイート', 'send HJ：<@1> [1]']);
  });

  it('確認だけなら、メンションの文面をログに出す', async () => {
    const { client } = fakeClient([]);
    const lines: string[] = [];
    await run(
      client,
      { forumId: 'f', guildId: 'g', dryRun: true, now, log: (l) => lines.push(l), notice: () => ({ content: 'HJ：<@1>', userIds: ['1'] }) },
      [ev('2026-12-21', 'U2')],
      ['⬜ ツイート'],
    );
    expect(lines).toContain('  HJ：<@1>');
  });

  it('2027年の大会は年のフォーラムに立て、立て済みの確認は両方のフォーラムを見る', async () => {
    const { client, log } = fakeClient([]);
    await run(client, { forumId: 'f', forumsByYear: { 2027: 'f27' }, guildId: 'g', dryRun: false, now: new Date('2026-12-27T20:00:00+09:00'), log: () => {} }, [ev('2026-12-29', 'U1'), ev('2027-01-03', 'U2')], ['⬜ ツイート']);
    expect(log.filter((l) => l.startsWith('list'))).toEqual(['list f', 'list f27']);
    expect(log).toContain('create 12/29(火) 集合 12:30 梅田');
    expect(log).toContain('create 01/03(日) 集合 12:30 梅田 @f27');
  });

  it('onlyDate の大会がもう立っていれば、そのスレッドの ID と状態をログに出す', async () => {
    const { client } = fakeClient([{ id: 'th1', archived: true, url: 'U2' }]);
    const lines: string[] = [];
    await run(client, { forumId: 'f', guildId: 'g', dryRun: false, now, log: (l) => lines.push(l), onlyDate: '2026-12-21' }, [ev('2026-12-21', 'U2')], ['⬜ ツイート']);
    expect(lines).toContain('立て済みのため立てません: 12/21(月) 集合 12:30 梅田（スレッド th1、しまわれています）');
  });

  it('スガツールのページを渡すと最初のメッセージにリンク、なければ未作成で主催者だけ通知', async () => {
    const { client, contents } = fakeClient([]);
    const pages = [{ eventId: 'abc', name: '鬼火CS in 梅田', eventDate: '2026-12-20', eventUrl: 'U1' }];
    await run(client, { forumId: 'f', guildId: 'g', dryRun: false, now, log: () => {}, sugatoolPages: pages, organizerId: 'ORG' }, [ev('2026-12-20', 'U1'), ev('2026-12-21', 'U2')], ['⬜ ツイート']);
    expect(contents[0].content).toContain('スガツール: https://sugatool.nojigikucs.com/events/abc');
    expect(contents[0].userIds).toEqual([]);
    expect(contents[1].content).toContain('スガツール: 未作成 <@ORG>');
    expect(contents[1].userIds).toEqual(['ORG']);
  });
});
