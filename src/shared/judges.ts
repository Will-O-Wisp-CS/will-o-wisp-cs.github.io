/**
 * ジャッジ担当表（src/shared/judges.json）の突き合わせ・担当回数・検査。
 * cs-judges スキルの CLI から Node で直接実行されるので import は .ts 付き。
 */
import type { ScheduleEvent } from './events.ts';

/** 1開催分の担当。venue は ScheduleEvent.venue と同じ表記。judges の並びがそのまま表示順 */
export type JudgeAssignment = { date: string; venue: string; judges: string[] };
export type JudgeFile = { assignments: JudgeAssignment[] };
/** 月の表の1行。judges が空なら未定 */
export type JudgeRow = { event: ScheduleEvent; judges: string[] };
/** 名前ごとの担当回数。days は '12/05' や（同じ日に複数開催がある日は）'12/13 新宿' */
export type JudgeCount = { name: string; count: number; days: string[] };

const keyOf = (date: string, venue: string) => `${date} ${venue}`;

/** 指定月（'YYYY-MM'）の大会を開催日・開始時刻の順に並べ、担当を開催日・会場で突き合わせる */
export function monthRows(events: ScheduleEvent[], file: JudgeFile, month: string): JudgeRow[] {
  const byKey = new Map(file.assignments.map((a) => [keyOf(a.date, a.venue), a.judges]));
  return events
    .filter((e) => e.date.startsWith(`${month}-`))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .map((event) => ({ event, judges: byKey.get(keyOf(event.date, event.venue)) ?? [] }));
}

/** 会場の短い名前（'竜星の嵐新宿店' → '新宿'） */
export function shortVenue(venue: string): string {
  const short = venue.replace(/^(竜星の嵐|竜星のPAO|フルコンプ|TSUTAYA)/, '').replace(/店$/, '');
  return short || venue;
}

/** 名前ごとの担当回数と担当日。回数の多い順、同じなら最初の担当日の順 */
export function judgeCounts(rows: JudgeRow[]): JudgeCount[] {
  const perDay = new Map<string, number>();
  for (const r of rows) perDay.set(r.event.date, (perDay.get(r.event.date) ?? 0) + 1);

  const counts = new Map<string, JudgeCount & { first: string }>();
  for (const { event, judges } of rows) {
    const day = `${event.date.slice(5, 7)}/${event.date.slice(8, 10)}`;
    const label = (perDay.get(event.date) ?? 0) > 1 ? `${day} ${shortVenue(event.venue)}` : day;
    for (const name of judges) {
      const c = counts.get(name) ?? { name, count: 0, days: [], first: event.date + event.start };
      c.count += 1;
      c.days.push(label);
      counts.set(name, c);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.first.localeCompare(b.first))
    .map(({ name, count, days }) => ({ name, count, days }));
}

/** 担当表の問題を見つける。空なら問題なし。どのメッセージにも 'YYYY-MM-DD 会場' を含める */
export function checkAssignments(file: JudgeFile, events: ScheduleEvent[]): string[] {
  const eventCount = new Map<string, number>();
  for (const e of events) eventCount.set(keyOf(e.date, e.venue), (eventCount.get(keyOf(e.date, e.venue)) ?? 0) + 1);

  const problems: string[] = [];
  const seen = new Set<string>();
  for (const a of file.assignments) {
    const key = keyOf(a.date, a.venue);
    if (seen.has(key)) problems.push(`${key}: 同じ開催日・会場の行が2つあります`);
    seen.add(key);

    const n = eventCount.get(key) ?? 0;
    if (n === 0) problems.push(`${key}: 大会一覧にない開催日・会場です`);
    if (n > 1) problems.push(`${key}: 同じ開催日・会場の大会が${n}件あり、どれの担当か決まりません`);

    const names = new Set<string>();
    for (const name of a.judges) {
      if (name.trim() === '') problems.push(`${key}: 空の名前があります`);
      else if (name !== name.trim()) problems.push(`${key}: 名前「${name}」の前後に空白があります`);
      if (names.has(name)) problems.push(`${key}: 「${name}」が2回入っています`);
      names.add(name);
    }
  }
  return problems;
}
