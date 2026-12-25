/**
 * 前日のジャッジへのリマインド（⑤）：いつ・どの大会に送るか（純粋な関数）。
 * 送るのは chat.ts（サーバーで常時動くボット）の毎分の見回り。
 */
import type { ScheduleEvent } from '../shared/events.ts';

/** リマインドの目印（送り済みかをスレッドのメッセージで見分ける） */
export const REMINDER_MARK = '⏰ 明日の鬼火CS';
/** 送る時刻（JST の時）。この時刻から日付が変わるまでの間に1回送る */
const REMINDER_HOUR_JST = 20;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** JST 20:00〜23:59 なら翌日の大会、それ以外は空 */
export function reminderTargets(events: ScheduleEvent[], now: Date): ScheduleEvent[] {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  if (jst.getUTCHours() < REMINDER_HOUR_JST) return [];
  const tomorrow = new Date(jst.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return events.filter((e) => e.date === tomorrow).sort((a, b) => a.start.localeCompare(b.start));
}

/** ボットがもうリマインドを送っていれば true */
export function alreadyReminded(messages: { authorId: string; content: string }[], botId: string): boolean {
  return messages.some((m) => m.authorId === botId && m.content.startsWith(REMINDER_MARK));
}
