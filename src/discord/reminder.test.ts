import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import { alreadyReminded, REMINDER_MARK, reminderTargets } from './reminder';

const ev = (date: string): ScheduleEvent => ({ date, venue: '梅田', format: '', entryType: '', capacity: 64, start: '11:00', url: `U${date}` });
const events = [ev('2026-12-26'), ev('2026-12-27')];
const at = (iso: string) => new Date(iso);

describe('reminderTargets', () => {
  it('JST 20:00 前は送らない', () => {
    expect(reminderTargets(events, at('2026-12-25T19:59:00+09:00'))).toEqual([]);
  });
  it('JST 20:00〜23:59 は翌日の大会', () => {
    expect(reminderTargets(events, at('2026-12-25T20:00:00+09:00')).map((e) => e.date)).toEqual(['2026-12-26']);
    expect(reminderTargets(events, at('2026-12-25T23:59:00+09:00')).map((e) => e.date)).toEqual(['2026-12-26']);
  });
  it('日付が変わったら、その日の 20:00 まで送らない', () => {
    expect(reminderTargets(events, at('2026-12-26T00:00:00+09:00'))).toEqual([]);
  });
});

describe('alreadyReminded', () => {
  it('ボットの目印付きのメッセージがあれば送り済み', () => {
    expect(alreadyReminded([{ authorId: 'bot', content: `${REMINDER_MARK}、よろしくお願いします！` }], 'bot')).toBe(true);
  });
  it('他の人の同じ文や、目印のないメッセージなら未送信', () => {
    expect(alreadyReminded([{ authorId: 'u1', content: REMINDER_MARK }, { authorId: 'bot', content: '⬜ ツイート' }], 'bot')).toBe(false);
  });
});
