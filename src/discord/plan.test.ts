import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import { eventUrlIn, postsToCreate, postsToReopen, postTitle, starterMessage, targetEvents } from './plan';

const ev = (date: string, start = '10:30', venue = '梅田', url = `U-${date}`): ScheduleEvent => ({
  date,
  venue,
  format: 'オリジナル',
  entryType: '個人',
  capacity: 64,
  start,
  url,
});
const JST = (s: string) => new Date(`${s}+09:00`);

describe('targetEvents', () => {
  it('開催日が今日から2日後までの大会だけ（2日前に立てる）', () => {
    const r = targetEvents([ev('2026-12-13'), ev('2026-12-14'), ev('2026-12-16'), ev('2026-12-17')], JST('2026-12-14T00:30:00'));
    expect(r.map((e) => e.date)).toEqual(['2026-12-14', '2026-12-16']);
  });

  it('月をまたいでも2日後まで。UTC ではまだ 12/30 でも JST 12/31 なら 1/2 まで', () => {
    const r = targetEvents([ev('2026-12-31'), ev('2027-01-02'), ev('2027-01-03')], new Date('2026-12-30T15:30:00Z'));
    expect(r.map((e) => e.date)).toEqual(['2026-12-31', '2027-01-02']);
  });

  it('UTC 12/30 の昼（JST 12/30）は 1/1 まで', () => {
    const r = targetEvents([ev('2026-12-31'), ev('2027-01-01'), ev('2027-01-02')], new Date('2026-12-30T05:00:00Z'));
    expect(r.map((e) => e.date)).toEqual(['2026-12-31', '2027-01-01']);
  });
});

describe('postsToCreate', () => {
  it('立て済みの URL は立てない。人の投稿（url null）は無視', () => {
    const a = ev('2026-12-20', '13:00', '梅田', 'https://www.dmp-ranking.com/event.asp?A');
    const b = ev('2026-12-21', '10:30', '新宿', 'https://www.dmp-ranking.com/event.asp?B');
    const posts = [
      { id: '1', archived: false, url: a.url },
      { id: '2', archived: false, url: null },
    ];
    expect(postsToCreate([b, a], posts, JST('2026-12-19T00:30:00'))).toEqual([b]);
  });

  it('日付・開始時刻の順に並べる', () => {
    const late = ev('2026-12-20', '13:00', 'A', 'U1');
    const early = ev('2026-12-20', '10:30', 'B', 'U2');
    expect(postsToCreate([late, early], [], JST('2026-12-19T00:30:00'))).toEqual([early, late]);
  });
});

describe('postsToReopen', () => {
  it('開き直すのは、しまわれていて開催日が今日以降の大会の投稿だけ', () => {
    const past = ev('2026-12-13', '10:30', 'X', 'U1');
    const today = ev('2026-12-14', '10:30', 'Y', 'U2');
    const posts = [
      { id: 'p', archived: true, url: 'U1' },
      { id: 't', archived: true, url: 'U2' },
      { id: 'open', archived: false, url: 'U2' },
      { id: 'gone', archived: true, url: 'U9' },
      { id: 'human', archived: true, url: null },
    ];
    expect(postsToReopen([past, today], posts, JST('2026-12-14T00:30:00'))).toEqual(['t']);
  });
});

describe('文面', () => {
  it('タイトルと最初のメッセージ', () => {
    const e = ev('2026-12-20', '13:00', '梅田', 'https://www.dmp-ranking.com/event.asp?ShopID=1&EventID=2&Seq=1');
    expect(postTitle(e)).toBe('12/20(日) 集合 12:30 梅田');
    expect(starterMessage(e)).toBe(
      [
        '📅 12/20(日) 梅田',
        '集合 12:30 / 受付 12:40〜13:00 / 開始 13:00',
        '定員 64人',
        '大会詳細: https://www.dmp-ranking.com/event.asp?ShopID=1&EventID=2&Seq=1',
        '終わった項目に ✅ のスタンプを押してください',
      ].join('\n'),
    );
    expect(eventUrlIn(starterMessage(e))).toBe(e.url);
  });

  it('受付が 0:00 をまたぐ開始時刻でも壊れない', () => {
    expect(starterMessage(ev('2026-12-20', '00:10', 'X', 'U'))).toContain('集合 23:40 / 受付 23:50〜00:10');
  });

  it('TSUTAYAレイクタウンは集合が受付開始の30分前', () => {
    const e = ev('2026-12-29', '12:20', 'TSUTAYAレイクタウン', 'U');
    expect(postTitle(e)).toBe('12/29(火) 集合 11:30 TSUTAYAレイクタウン');
    expect(starterMessage(e)).toContain('集合 11:30 / 受付 12:00〜12:20 / 開始 12:20');
  });

  it('URL のない本文は null', () => {
    expect(eventUrlIn('よろしくお願いします')).toBeNull();
  });
});
