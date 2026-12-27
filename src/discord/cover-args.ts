/** スガツールのカバー画像（cover.py）に渡す引数。曜日の色はサイトのマーカーと同じ（祝日優先） */
import { dayKind } from '../shared/calendar.ts';
import type { ScheduleEvent } from '../shared/events.ts';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const KIND = { saturday: 'sat', sunday: 'sun', holiday: 'holiday', weekday: 'weekday' } as const;

/** 受付開始＝開始の20分前 */
function reception(start: string): string {
  const [h, m] = start.split(':').map(Number);
  const t = h * 60 + m - 20;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export function coverArgs(e: ScheduleEvent): string[] {
  const [y, mo, d] = e.date.split('-').map(Number);
  const kind = dayKind(e.date);
  const weekday = kind === 'holiday' ? '祝' : WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return ['--date', `${mo}/${d}`, '--weekday', weekday, '--kind', KIND[kind], '--reception', reception(e.start), '--title', `鬼火CS in ${e.venue}`];
}
