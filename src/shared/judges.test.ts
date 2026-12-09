import { describe, expect, it } from 'vitest';
import archive from './events-archive.json';
import current from './events.json';
import { mergeEventLists, type ScheduleEvent } from './events.ts';
import file from './judges.json';
import { checkAssignments, judgeCounts, monthRows, shortVenue, type JudgeFile } from './judges.ts';

function ev(date: string, venue: string, start = '10:30'): ScheduleEvent {
  return { date, venue, format: 'オリジナル', entryType: '先着', capacity: 32, start, url: `https://example.com/${date}/${venue}/${start}` };
}

const chiba = ev('2026-12-13', 'フルコンプ千葉店', '12:20');
const shinjuku = ev('2026-12-13', '竜星の嵐新宿店', '10:30');
const other = ev('2026-11-30', '竜星の嵐新宿店', '10:30');

describe('monthRows', () => {
  const judges: JudgeFile = { assignments: [{ date: '2026-12-13', venue: '竜星の嵐新宿店', judges: ['ペルソナ', 'たか'] }] };

  it('指定月の大会を開催日・開始時刻の順に並べ、担当を開催日・会場で突き合わせる', () => {
    const rows = monthRows([chiba, shinjuku, other], judges, '2026-12');
    expect(rows.map((r) => r.event)).toEqual([shinjuku, chiba]);
    expect(rows[0].judges).toEqual(['ペルソナ', 'たか']);
  });

  it('担当のない開催は judges が空', () => {
    const rows = monthRows([chiba, shinjuku], judges, '2026-12');
    expect(rows[1].judges).toEqual([]);
  });
});

describe('judgeCounts', () => {
  it('回数の多い順、同じなら最初の担当日の順', () => {
    const rows = [
      { event: ev('2026-12-01', 'A'), judges: ['たか'] },
      { event: ev('2026-12-05', 'B'), judges: ['3can'] },
      { event: ev('2026-12-06', 'A'), judges: ['ペルソナ', 'たか'] },
      { event: ev('2026-12-08', 'A'), judges: ['たか'] },
      { event: ev('2026-12-12', 'C'), judges: ['ペルソナ', '3can'] },
    ];
    const counts = judgeCounts(rows);
    expect(counts.map((c) => [c.name, c.count])).toEqual([
      ['たか', 3],
      ['3can', 2],
      ['ペルソナ', 2],
    ]);
    expect(counts[0].days).toEqual(['12/01', '12/06', '12/08']);
  });

  it('同じ日に開催が複数ある日だけ会場の短い名前を添える', () => {
    const rows = [
      { event: ev('2026-12-05', '竜星のPAO千葉中央店'), judges: ['3can'] },
      { event: shinjuku, judges: ['ペルソナ'] },
      { event: chiba, judges: ['3can'] },
    ];
    expect(judgeCounts(rows).find((c) => c.name === '3can')!.days).toEqual(['12/05', '12/13 千葉']);
    expect(judgeCounts(rows).find((c) => c.name === 'ペルソナ')!.days).toEqual(['12/13 新宿']);
  });

  it('未定の開催は数えない', () => {
    expect(judgeCounts([{ event: shinjuku, judges: [] }])).toEqual([]);
  });
});

describe('shortVenue', () => {
  it.each([
    ['竜星の嵐新宿店', '新宿'],
    ['フルコンプ千葉店', '千葉'],
    ['TSUTAYAレイクタウン', 'レイクタウン'],
    ['竜星のPAO秋葉原ロケット無線店', '秋葉原ロケット無線'],
    ['晴れる屋3', '晴れる屋3'],
  ])('%s → %s', (venue, short) => expect(shortVenue(venue)).toBe(short));
});

describe('checkAssignments', () => {
  const ok = (date: string, venue: string, judges = ['たか']) => ({ date, venue, judges });

  it('問題がなければ空', () => {
    expect(checkAssignments({ assignments: [ok('2026-12-13', '竜星の嵐新宿店')] }, [shinjuku, chiba])).toEqual([]);
  });

  it('大会一覧にない開催日・会場を見つける', () => {
    const problems = checkAssignments({ assignments: [ok('2026-12-13', '竜星の嵐 新宿店')] }, [shinjuku]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('2026-12-13 竜星の嵐 新宿店');
  });

  it('同じ開催日・会場が2行あるのを見つける', () => {
    const problems = checkAssignments({ assignments: [ok('2026-12-13', '竜星の嵐新宿店'), ok('2026-12-13', '竜星の嵐新宿店')] }, [shinjuku]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('2026-12-13 竜星の嵐新宿店');
  });

  it('空の名前・前後に空白のある名前・同じ開催での名前の重複を見つける', () => {
    const problems = checkAssignments({ assignments: [ok('2026-12-13', '竜星の嵐新宿店', ['', ' たか', 'ペルソナ', 'ペルソナ'])] }, [shinjuku]);
    expect(problems).toHaveLength(3);
    for (const p of problems) expect(p).toContain('2026-12-13 竜星の嵐新宿店');
  });

  it('同じ開催日・会場の大会が一覧に2件あると、どちらの担当か決まらないので出す', () => {
    const night = ev('2026-12-13', '竜星の嵐新宿店', '17:50');
    const problems = checkAssignments({ assignments: [ok('2026-12-13', '竜星の嵐新宿店')] }, [shinjuku, night]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('2026-12-13 竜星の嵐新宿店');
  });

  it('リポジトリの judges.json は大会一覧と合っている', () => {
    const events = mergeEventLists(archive.events as ScheduleEvent[], current.events as ScheduleEvent[]);
    expect(checkAssignments(file as JudgeFile, events)).toEqual([]);
  });
});
