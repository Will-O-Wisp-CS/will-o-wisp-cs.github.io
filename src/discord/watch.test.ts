import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import { postCheckDue } from './watch';

const ev = (date: string): ScheduleEvent => ({ date, venue: '梅田', format: '', entryType: '', capacity: 64, start: '11:00', url: `U${date}` });
const JST = (s: string) => new Date(`${s}+09:00`);
const events = [ev('2027-01-03')];

describe('postCheckDue', () => {
  it('新しく対象に入った大会があれば見る', () => {
    expect(postCheckDue(events, JST('2026-12-27T20:00:00'), new Set(), '2026-12-27')).toEqual({ due: true, today: '2026-12-27' });
  });
  it('対象の大会を確かめ済みで、今日の分も済んでいれば見ない', () => {
    expect(postCheckDue(events, JST('2026-12-27T20:05:00'), new Set(['U2027-01-03']), '2026-12-27').due).toBe(false);
  });
  it('20:00 を過ぎて今日の見回り（開き直し）がまだなら見る', () => {
    expect(postCheckDue(events, JST('2026-12-28T20:00:00'), new Set(['U2027-01-03']), '2026-12-27').due).toBe(true);
  });
  it('20:00 前は、新しい大会がなければ見ない', () => {
    expect(postCheckDue(events, JST('2026-12-28T19:59:00'), new Set(['U2027-01-03']), '2026-12-27').due).toBe(false);
  });
});
