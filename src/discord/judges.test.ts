import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import { fetchJudgeSheet, findAssignment, judgeNotice, type JudgeSheet, parseCsv, parseJudgeSheet, reminderNotice, sheetCsvUrl } from './judges';

const event: ScheduleEvent = { date: '2026-12-26', venue: '梅田', format: '', entryType: '', capacity: 64, start: '11:00', url: 'U' };

const tabs = {
  assignments: '開催日,会場,HJ,FJ1,FJ2,FJ3\n12/26, 梅田 ,たなか,すずき,さとう,\n2026-12-27,梅田,たなか,,,',
  names: '名前,Discord ID\nたなか,100000000000000001\nすずき,100000000000000002',
  places: '会場,集合場所\n梅田,2F 入口前',
};

describe('parseCsv', () => {
  it('引用符・カンマ・二重引用符を読む', () => {
    expect(parseCsv('"a","b,c"\n"d ""e""",f\n')).toEqual([
      ['a', 'b,c'],
      ['d "e"', 'f'],
    ]);
  });
});

describe('sheetCsvUrl', () => {
  it('シートの URL から タブの CSV の URL を作る', () => {
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/ABC_1-x/edit#gid=0', '割り当て')).toBe(
      `https://docs.google.com/spreadsheets/d/ABC_1-x/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('割り当て')}`,
    );
  });
  it('ID が取れなければ、URL を含めずに失敗する', () => {
    expect(() => sheetCsvUrl('https://example.com/secret', '名前')).toThrow(/スプレッドシート/);
    expect(() => sheetCsvUrl('https://example.com/secret', '名前')).not.toThrow(/secret/);
  });
});

describe('findAssignment', () => {
  const cases = ['2026-12-26', '2026/12/26', '12/26', '１２/２６'];
  for (const date of cases) {
    it(`日付 ${date} と前後に空白のある会場で一致する`, () => {
      const sheet = parseJudgeSheet({ ...tabs, assignments: `開催日,会場,HJ,FJ1\n${date}, 梅田 ,たなか,すずき` });
      expect(findAssignment(sheet, event)).toEqual({ date: expect.any(String), venue: '梅田', hj: 'たなか', fj: ['すずき'] });
    });
  }
  it('違う日・違う会場は null', () => {
    const sheet = parseJudgeSheet(tabs);
    expect(findAssignment(sheet, { ...event, date: '2026-12-28' })).toBeNull();
    expect(findAssignment(sheet, { ...event, venue: '晴れる屋3' })).toBeNull();
  });
});

describe('judgeNotice', () => {
  const sheet: JudgeSheet = parseJudgeSheet(tabs);

  it('ジャッジをメンションし、集合の日時と場所を書く。ID のない人は名前だけ', () => {
    expect(judgeNotice(sheet, event, 'org')).toEqual({
      content: '📣 ジャッジ担当\nHJ：<@100000000000000001>　FJ：<@100000000000000002> さとう\n集合：12/26(土) 10:30 梅田 2F 入口前\nよろしくお願いします！',
      userIds: ['100000000000000001', '100000000000000002'],
    });
  });

  it('割り当てがなければ「ジャッジ未定」で主催者を呼ぶ', () => {
    const n = judgeNotice(sheet, { ...event, date: '2026-12-29' }, 'org');
    expect(n.content).toContain('📣 ジャッジ未定です <@org>');
    expect(n.userIds).toEqual(['org']);
  });

  it('シートが読めなければ主催者を呼ぶ', () => {
    const n = judgeNotice(null, event, 'org');
    expect(n.content).toContain('ジャッジの情報を読めませんでした <@org>');
    expect(n.userIds).toEqual(['org']);
  });
});

describe('reminderNotice', () => {
  it('前日のリマインドの文面', () => {
    expect(reminderNotice(parseJudgeSheet(tabs), event, 'org')).toEqual({
      content: '⏰ 明日の鬼火CS、よろしくお願いします！\nHJ：<@100000000000000001>　FJ：<@100000000000000002> さとう\n集合：10:30 梅田 2F 入口前',
      userIds: ['100000000000000001', '100000000000000002'],
    });
  });
});

describe('fetchJudgeSheet', () => {
  it('3つのタブを読む', async () => {
    const seen: string[] = [];
    const fetchFn = (async (url: string | URL | Request) => {
      const u = decodeURIComponent(String(url));
      seen.push(u);
      const body = u.endsWith('割り当て') ? tabs.assignments : u.endsWith('名前') ? tabs.names : tabs.places;
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    const sheet = await fetchJudgeSheet('https://docs.google.com/spreadsheets/d/ID/edit', fetchFn);
    expect(seen).toHaveLength(3);
    expect(sheet.ids.get('たなか')).toBe('100000000000000001');
    expect(sheet.places.get('梅田')).toBe('2F 入口前');
  });
  it('読めなければ URL を含めずに失敗する', async () => {
    const fetchFn = (async () => new Response('x', { status: 403 })) as unknown as typeof fetch;
    await expect(fetchJudgeSheet('https://docs.google.com/spreadsheets/d/SECRETID/edit', fetchFn)).rejects.toThrow(/403/);
    await expect(fetchJudgeSheet('https://docs.google.com/spreadsheets/d/SECRETID/edit', fetchFn)).rejects.not.toThrow(/SECRETID/);
  });
});

describe('parseJudgeSheet のまちがい対策', () => {
  it('タブ名がちがって別のタブが返ってきたら、どのタブかを書いて失敗する', () => {
    expect(() => parseJudgeSheet({ ...tabs, names: tabs.assignments })).toThrow(/名前/);
    expect(() => parseJudgeSheet({ ...tabs, places: tabs.names })).toThrow(/会場/);
    expect(() => parseJudgeSheet({ ...tabs, assignments: tabs.names })).toThrow(/割り当て/);
  });
  it('数字として丸められた Discord ID（1.23E+17 など）は使わず、名前だけ書く', () => {
    const sheet = parseJudgeSheet({ ...tabs, names: '名前,Discord ID\nたなか,1.23456789012346E+17\nすずき,123456789012345678' });
    expect(sheet.ids.has('たなか')).toBe(false);
    expect(sheet.ids.get('すずき')).toBe('123456789012345678');
  });

  it('「名前」タブの3列目をスガツールの名前として読む（空欄・見出しなしは入れない）', () => {
    const sheet = parseJudgeSheet({ ...tabs, names: '名前,Discord ID,スガツールの名前\nたか,100000000000000001,たか@鬼火\nやまつば,100000000000000002,' });
    expect(sheet.sugatoolNames.get('たか')).toBe('たか@鬼火');
    expect(sheet.sugatoolNames.has('やまつば')).toBe(false);
    expect(parseJudgeSheet(tabs).sugatoolNames.size).toBe(0);
  });
});
