/**
 * サーバーのボットの毎分の見回りで、フォーラムを読みに行くかどうか（純粋な関数）。
 * 毎分 Discord に問い合わせないよう、確かめた大会（known）は覚えておき、
 * 新しく対象に入った大会があるとき、または 20:00 以降の1日1回（開き直し）だけ見る。
 */
import type { ScheduleEvent } from '../shared/events.ts';
import { jstDate, jstHour, POST_HOUR_JST, targetEvents } from './plan.ts';

export function postCheckDue(events: ScheduleEvent[], now: Date, known: Set<string>, dailyDoneOn: string | null): { due: boolean; today: string } {
  const today = jstDate(now.getTime());
  const fresh = targetEvents(events, now).some((e) => !known.has(e.url));
  const daily = jstHour(now) >= POST_HOUR_JST && dailyDoneOn !== today;
  return { due: fresh || daily, today };
}
