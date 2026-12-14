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
  const client: PostingClient = {
    identify: async () => void log.push('identify'),
    listPosts: async () => posts,
    createPost: async (_forum, title) => (log.push(`create ${title}`), 'new'),
    send: async (_thread, content) => void log.push(`send ${content}`),
    reopen: async (id) => {
      if (failReopen) throw new Error('Discord API PATCH /channels/x: 403');
      log.push(`reopen ${id}`);
    },
  };
  return { client, log };
}

const now = new Date('2026-12-14T00:30:00+09:00');

describe('run', () => {
  it('開き直しに失敗しても投稿は立て、最後に失敗を返す', async () => {
    const { client, log } = fakeClient([{ id: 'old', archived: true, url: 'U1' }], true);
    const result = await run(client, { forumId: 'f', guildId: 'g', dryRun: false, now, log: () => {} }, [ev('2026-12-20', 'U1'), ev('2026-12-21', 'U2')], ['⬜ ツイート']);
    expect(log).toContain('create 12/21(月) 13:00 鬼火CS in 梅田');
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
    expect(log.filter((l) => l.startsWith('create'))).toEqual(['create 12/21(月) 13:00 鬼火CS in 梅田']);
    expect(log.some((l) => l.startsWith('reopen'))).toBe(false);
    expect(result).toEqual({ created: 1, reopened: 0, errors: [] });
  });

  it('確認だけなら Gateway にもつながず、何も立てない・開き直さない', async () => {
    const { client, log } = fakeClient([{ id: 'old', archived: true, url: 'U1' }]);
    const result = await run(client, { forumId: 'f', guildId: 'g', dryRun: true, now, log: () => {} }, [ev('2026-12-20', 'U1'), ev('2026-12-21', 'U2')], ['⬜ ツイート']);
    expect(log).toEqual([]);
    expect(result).toEqual({ created: 1, reopened: 1, errors: [] });
  });
});
