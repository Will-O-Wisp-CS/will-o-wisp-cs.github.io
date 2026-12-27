import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '../shared/events';
import { coverArgs } from './cover-args';

const ev = (date: string, venue: string, start: string): ScheduleEvent => ({ date, venue, format: '', entryType: '', capacity: 64, start, url: 'U' });

describe('coverArgs', () => {
  it('日付・曜日・受付（開始の20分前）・大会名', () => {
    expect(coverArgs(ev('2026-12-27', 'フルコンプ千葉店', '12:20'))).toEqual(['--date', '12/27', '--weekday', '日', '--kind', 'sun', '--reception', '12:00', '--title', '鬼火CS in フルコンプ千葉店']);
  });
  it('祝日は「祝」の黄、土曜は青', () => {
    expect(coverArgs(ev('2027-01-11', '竜星の嵐新宿店', '10:30')).slice(2, 6)).toEqual(['--weekday', '祝', '--kind', 'holiday']);
    expect(coverArgs(ev('2027-01-30', '竜星の嵐新宿店', '10:30')).slice(2, 6)).toEqual(['--weekday', '土', '--kind', 'sat']);
    expect(coverArgs(ev('2027-01-19', '竜星の嵐新宿店', '17:40')).slice(2, 8)).toEqual(['--weekday', '火', '--kind', 'weekday', '--reception', '17:20']);
  });
});
