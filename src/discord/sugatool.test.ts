import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import { parseJudgeSheet } from './judges';
import { createBody, decodeToken, operatorMembersBody, fetchSugaPages, judgeMemberIds, findPage, findTemplate, operatorIds, pageUrl, pagesToCreate, type SugaEvent, type SugaTemplate, tokenWarning } from './sugatool';

const ev = (date: string, venue = '晴れる屋3', url = `U-${date}`): ScheduleEvent => ({ date, venue, format: 'オリジナル', entryType: '個人', capacity: 104, start: '17:10', url });
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('decodeToken', () => {
  it('中身の uid と期限を読む', () => {
    expect(decodeToken(`${b64url({ uid: 'U1', iat: 1766823694, exp: 1774599694 })}.sig`)).toEqual({ uid: 'U1', exp: new Date(1774599694000) });
  });
  it('区切りなし・JSON でない・exp なしは null', () => {
    expect(decodeToken('abc')).toBeNull();
    expect(decodeToken('!!!.sig')).toBeNull();
    expect(decodeToken(`${b64url({ uid: 'U1' })}.sig`)).toBeNull();
  });
});

describe('tokenWarning', () => {
  const now = new Date('2027-03-01T00:12:00+09:00');
  const after = (h: number) => new Date(now.getTime() + h * 3600_000);
  it('20日先は null、14日以内は twoWeeks、1日以内は day、過ぎていれば expired', () => {
    expect(tokenWarning(after(20 * 24), now)).toBeNull();
    expect(tokenWarning(after(10 * 24), now)).toBe('twoWeeks');
    expect(tokenWarning(after(12), now)).toBe('day');
    expect(tokenWarning(after(-1), now)).toBe('expired');
  });
});

describe('findPage', () => {
  const page = (o: Partial<SugaEvent>): SugaEvent => ({ eventId: 'E', name: '鬼火CS in 晴れる屋3', eventDate: '2027-01-31', ...o });
  it('大会詳細の URL が同じページ', () => {
    expect(findPage(ev('2027-01-31'), [page({ eventUrl: 'U-2027-01-31', name: '別名' })])?.eventId).toBe('E');
  });
  it('手で作ったページ（URL なし）も同じ大会とみなす。空白の違いは無視', () => {
    const e = ev('2027-01-30', '竜星のPAO秋葉原ロケット無線店');
    expect(findPage(e, [page({ name: '鬼火CS in 竜星のPAO 秋葉原ロケット無線店', eventDate: '2027-01-30', eventUrl: null })])?.eventId).toBe('E');
  });
  it('日付だけ同じなら別の大会', () => {
    expect(findPage(ev('2027-01-31', 'フルコンプ千葉店'), [page({})])).toBeNull();
  });
});

describe('pagesToCreate', () => {
  it('開催が今日〜7日後でページのない大会を日付順に', () => {
    const now = new Date('2026-12-27T00:12:00+09:00');
    const events = [ev('2027-01-04'), ev('2027-01-03'), ev('2026-12-26'), ev('2026-12-29'), ev('2026-12-27')];
    const pages: SugaEvent[] = [{ eventId: 'X', name: '鬼火CS in 晴れる屋3', eventDate: '2026-12-27', eventUrl: 'U-2026-12-27' }];
    expect(pagesToCreate(events, pages, now).map((e) => e.date)).toEqual(['2026-12-29', '2027-01-03']);
  });
});

describe('findTemplate', () => {
  const t = (name: string): SugaTemplate => ({ templateId: name, name, settings: {}, entryFieldConfig: [] });
  it('会場名で1件だけ当たるテンプレート（空白は無視）', () => {
    const list = [t('鬼火CS in 竜星のPAO 秋葉原ロケット無線店'), t('鬼火CS in 晴れる屋3')];
    expect(findTemplate(list, '竜星のPAO秋葉原ロケット無線店')?.templateId).toBe('鬼火CS in 竜星のPAO 秋葉原ロケット無線店');
  });
  it('0件・2件なら null', () => {
    expect(findTemplate([t('鬼火CS in 晴れる屋3')], 'フルコンプ千葉店')).toBeNull();
    expect(findTemplate([t('鬼火CS in 晴れる屋3'), t('晴れる屋3 予備')], '晴れる屋3')).toBeNull();
  });
});

describe('operatorIds', () => {
  const sheet = parseJudgeSheet({
    assignments: '開催日,会場,HJ,FJ1,FJ2,FJ3\n2027-01-31,晴れる屋3,たか,やまつば,れとん,',
    names: '名前,Discord ID,スガツールの名前\nたか,100000000000000001,たか@鬼火\nやまつば,100000000000000002,\nれとん,100000000000000003,',
    places: '会場,集合場所',
  });
  const members = [
    { userId: 'M-taka', displayName: 'たか@鬼火' },
    { userId: 'M-reton', handleName: 'れとん' },
    { userId: 'M-keep', displayName: '主催' },
  ];
  it('担当をスガツールの名前で探し、見つからない人は missing に入る', () => {
    expect(operatorIds(ev('2027-01-31'), sheet, members, [])).toEqual({ ids: ['M-taka', 'M-reton'], missing: ['やまつば'] });
  });
  it('テンプレートの人と作成者は残す（重複しない）', () => {
    expect(operatorIds(ev('2027-01-31'), sheet, members, ['M-keep', 'M-taka']).ids).toEqual(['M-keep', 'M-taka', 'M-reton']);
  });
  it('シートなし・割り当てなしは keep だけ', () => {
    expect(operatorIds(ev('2027-01-31'), null, members, ['M-keep'])).toEqual({ ids: ['M-keep'], missing: [] });
    expect(operatorIds(ev('2027-01-30'), sheet, members, [])).toEqual({ ids: [], missing: [] });
  });
});

describe('judgeMemberIds', () => {
  it('名前タブのジャッジのうち、団体にいる人の userId', () => {
    const sheet = parseJudgeSheet({ assignments: '開催日,会場,HJ', names: '名前,Discord ID,スガツールの名前\nたか,100000000000000001,たか@鬼火\nれとん,100000000000000003,\nやまつば,100000000000000002,', places: '会場,集合場所' });
    const members = [{ userId: 'M-taka', displayName: 'たか@鬼火' }, { userId: 'M-reton', handleName: 'れとん' }, { userId: 'M-other', displayName: '主催' }];
    expect([...judgeMemberIds(sheet, members)].sort()).toEqual(['M-reton', 'M-taka']);
  });
});

describe('createBody', () => {
  const template: SugaTemplate = { templateId: 'T', name: '鬼火CS in 晴れる屋3', settings: { name: '鬼火CS in 晴れる屋3', maxParticipants: 104, visibility: 'public' }, entryFieldConfig: [{ key: 'playerName' }] };
  it('テンプレートの値に開催日・大会詳細・運営を足す', () => {
    expect(createBody(template, ev('2027-01-31'), 'U1', ['M1'], false)).toEqual({
      name: '鬼火CS in 晴れる屋3',
      maxParticipants: 104,
      visibility: 'public',
      isTest: false,
      entryFieldConfig: [{ key: 'playerName' }],
      orgId: 'will_o_wisp_cs',
      userId: 'U1',
      eventDate: '2027-01-31',
      eventUrl: 'U-2027-01-31',
      operatorMemberIds: ['M1'],
    });
  });
  it('操作テスト用は限定公開・isTest', () => {
    expect(createBody(template, ev('2027-01-31'), 'U1', [], true)).toMatchObject({ visibility: 'limited', isTest: true });
  });
});

describe('pageUrl', () => {
  it('大会ページの URL', () => {
    expect(pageUrl('abc')).toBe('https://sugatool.nojigikucs.com/events/abc');
  });
});

describe('fetchSugaPages', () => {
  it('配列なら返し、エラー・通信失敗は null', async () => {
    const ok = (async () => new Response(JSON.stringify([{ eventId: 'a' }]))) as typeof fetch;
    const ng = (async () => new Response('x', { status: 500 })) as typeof fetch;
    const boom = (async () => { throw new Error('net'); }) as typeof fetch;
    expect(await fetchSugaPages(ok)).toEqual([{ eventId: 'a' }]);
    expect(await fetchSugaPages(ng)).toBeNull();
    expect(await fetchSugaPages(boom)).toBeNull();
  });
});

describe('operatorMembersBody', () => {
  it('作成者を先頭に、userId と名前の一覧（画面の設定と同じ形）', () => {
    const page: SugaEvent = { eventId: 'e', name: 'n', eventDate: '2026-12-29', createdBy: 'C', operatorMembers: [{ userId: 'C', name: 'たか' }, { userId: 'X', name: '前の人' }] };
    const members = [{ userId: 'Y', displayName: 'やまつば' }, { userId: 'H', handleName: '覇武助' }];
    expect(operatorMembersBody(page, ['Y', 'H', 'X'], members)).toEqual([
      { userId: 'C', name: 'たか' },
      { userId: 'Y', name: 'やまつば' },
      { userId: 'H', name: '覇武助' },
      { userId: 'X', name: '前の人' },
    ]);
  });
});
